import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import { Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Privacy } from '../src/server/privacy';
import { interview } from '../src/modules/interview';
import { week } from '../src/modules/plan/week';

let pg: EmbeddedPostgres;
let pool: Pool;
let started = false;
beforeAll(async () => {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Missing local port');
  const { port } = address;
  await new Promise<void>(resolve => server.close(() => resolve()));
  const password = randomUUID();
  const databaseDir = await mkdtemp(join(tmpdir(), 'hiling-week-'));
  pg = new EmbeddedPostgres({ databaseDir, port, user: 'postgres', password, persistent: false,
    authMethod: 'scram-sha-256', postgresFlags: ['-h', '127.0.0.1', '-k', databaseDir],
    onLog: () => {}, onError: () => {} });
  await pg.initialise();
  await pg.start();
  started = true;
  pool = new Pool({ host: '127.0.0.1', port, user: 'postgres', password, database: 'postgres' });
  for (const migration of (await readdir('prisma/migrations')).filter(f => /^\d+_/.test(f)).sort()) {
    await pool.query(await readFile(join('prisma/migrations', migration, 'migration.sql'), 'utf8'));
  }
}, 30000);

afterAll(async () => {
  try { await pool?.end(); } finally { if (started) await pg.stop(); }
}, 15000);

async function transaction<T>(fn: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const result = await fn(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally { db.release(); }
}

// Test-only KMS peer. Exercise real envelope encryption through both modules.
const keys = new Map<string, Buffer>();
const privacy = new Privacy({
  keyId: 'local', indexes: [{ version: 'test', key: randomBytes(32) }],
  kms: {
    async generate(keyId) {
      const ciphertext = randomBytes(48).toString('base64');
      const key = randomBytes(32);
      keys.set(ciphertext, Buffer.from(key));
      return { key, wrapped: { keyId, versionId: 'one', ciphertext } };
    },
    async decrypt(wrapped) { return Buffer.from(keys.get(wrapped.ciphertext)!); }
  }
});
const no = { state: 'known', value: false };
const facts = { urgent: no, exertionSymptoms: no, condition: no, medication: no, injury: no,
  pregnancy: { state: 'known', value: ['none'] }, eatingConcern: no, dietRestriction: no, foodAllergy: no };

async function participant(confirmed = true) {
  const actor = { userId: randomUUID(), age: 26, zone: 'Asia/Yekaterinburg' };
  await pool.query("INSERT INTO identity.users(id,status,birth_date,zone) VALUES($1,'active','2000-01-01',$2)",
    [actor.userId, actor.zone]);
  const draft = await transaction(db => interview(db, actor, 'patch', { revision: 0, facts }, privacy));
  if (confirmed) await transaction(db => interview(db, actor, 'confirm',
    { revision: draft.revision, summaryToken: draft.summaryToken }, privacy));
  const request = { requestId: randomUUID(), profileRevision: draft.revision, action: 'checkIn', baseVersion: null };
  const invoke = (op: Parameters<typeof week>[2], data: Record<string, unknown> = {}) =>
    transaction(db => week(db, actor, op, data, privacy));
  return { actor, request, invoke };
}
type Proposal = NonNullable<Awaited<ReturnType<typeof week>>['proposal']>;
const decide = (v: Proposal, decision = 'accept') => ({ proposalId: v.id, decision, revision: v.revision,
  profileRevision: v.profileRevision, baseVersion: v.baseVersion });

it('creates a week only on request, never commits changes before explicit confirmation, and deduplicates retries', async () => {
  const { actor, request, invoke } = await participant();
  expect(await invoke('get')).toEqual({ active: null, proposal: null, blocked: false });
  const state = await invoke('propose', request);
  expect(state.active).toBeNull();
  expect(state.proposal!.items).toHaveLength(7);
  expect(state.proposal!.items.every(i => i.habitId === null)).toBe(true);
  expect(await invoke('propose', request)).toEqual(state);
  expect(await invoke('get')).toEqual(state);
  const command = decide(state.proposal!);
  const accepted = await invoke('decision', command);
  expect(accepted.proposal).toBeNull();
  expect(await invoke('decision', command)).toEqual(accepted);
  expect(await invoke('get')).toEqual(accepted);
  const active = accepted.active!;
  expect(active.items.map(i => i.weekday)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(new Set(active.items.map(i => i.habitId)).size).toBe(7);
  expect(Date.parse(active.endsOn) - Date.parse(active.startsOn)).toBe(6 * 86400000);
  const habits = await pool.query('SELECT * FROM activity.habits WHERE user_id=$1', [actor.userId]);
  expect(habits.rowCount).toBe(7);
  for (const habit of habits.rows) {
    const value = await privacy.open({ ownerId: actor.userId, recordId: habit.id, field: 'plan' }, habit.sealed.toString());
    expect(JSON.parse(value)).toEqual({ action: 'checkIn', itemId: habit.item_id, target: 1 });
    expect(habit.sealed.toString()).not.toContain('checkIn');
  }
  const outbox = await pool.query('SELECT * FROM "Outbox" WHERE "entityId"=$1', [active.id]);
  expect(outbox.rowCount).toBe(1);
});

it('V01: two real connections racing to accept and reject produce exactly one committed result', async () => {
  const { invoke, request, actor } = await participant();
  const { proposal } = await invoke('propose', request);
  const outcomes = await Promise.allSettled(['accept', 'reject'].map(d => invoke('decision', decide(proposal!, d))));
  expect(outcomes.filter(o => o.status === 'fulfilled')).toHaveLength(1);
  expect(outcomes.find(o => o.status === 'rejected')).toMatchObject({ reason: { status: 409 } });
  const state = await invoke('get');
  expect(state.proposal).toBeNull();
  expect(Boolean(state.active)).toBe(outcomes[0]?.status === 'fulfilled');
  expect((await pool.query('SELECT FROM activity.habits WHERE user_id=$1', [actor.userId])).rowCount)
    .toBe(state.active ? 7 : 0);
});

it('rejecting an update retains the existing week, acceptance archives only the previous check-ins', async () => {
  const { invoke, request, actor } = await participant();
  const initial = await invoke('propose', request);
  const { active } = await invoke('decision', decide(initial.proposal!));
  const change = { ...request, requestId: randomUUID(), baseVersion: active!.revision };
  const { proposal } = await invoke('propose', change);
  const reject = decide(proposal!, 'reject');
  expect((await invoke('decision', reject)).active).toEqual(active);
  expect((await invoke('decision', reject)).active).toEqual(active);
  await expect(invoke('decision', decide(proposal!))).rejects.toMatchObject({ status: 409 });
  const next = await invoke('propose', { ...change, requestId: randomUUID() });
  const after = await invoke('decision', decide(next.proposal!));
  expect(after.active!.id).toBe(next.proposal!.id);
  const habits = await pool.query('SELECT archived_on FROM activity.habits WHERE user_id=$1', [actor.userId]);
  expect(habits.rows.filter(h => h.archived_on)).toHaveLength(7);
  expect(habits.rows.filter(h => !h.archived_on)).toHaveLength(7);
});

it('refuses another owner, role, untrusted recommendations and stale revisions', async () => {
  const { invoke, request, actor } = await participant();
  const other = await participant();
  await expect(invoke('propose', { ...request, action: 'movement' })).rejects.toMatchObject({ status: 422 });
  await expect(invoke('propose', { ...request, userId: other.actor.userId })).rejects.toMatchObject({ status: 422 });
  const { proposal } = await invoke('propose', request);
  const command = decide(proposal!);
  await expect(other.invoke('decision', command)).rejects.toMatchObject({ status: 404 });
  expect((await other.invoke('get')).proposal).toBeNull();
  for (const changes of [{ profileRevision: 9 }, { baseVersion: 3 }, { revision: 5 }]) {
    await expect(invoke('decision', { ...command, ...changes })).rejects.toMatchObject({ status: 409 });
  }
  await pool.query("UPDATE identity.users SET role='trainer' WHERE id=$1", [actor.userId]);
  await expect(invoke('get')).rejects.toMatchObject({ status: 403 });
});

it('blocks unconfirmed and newly restricted profiles before displaying or accepting any item', async () => {
  const pending = await participant(false);
  await expect(pending.invoke('propose', pending.request)).rejects.toMatchObject({ status: 403 });
  const { actor, invoke, request } = await participant();
  const { proposal } = await invoke('propose', request);
  await transaction(db => interview(db, actor, 'patch', { revision: 1,
    facts: { injury: { state: 'known', value: true } } }, privacy));
  expect(await invoke('get')).toEqual({ active: null, proposal: null, blocked: true });
  await expect(invoke('decision', decide(proposal!))).rejects.toMatchObject({ status: 403 });
});

it('rolls back on KMS failure and refuses a tampered item even with a matching version ID', async () => {
  const { actor, invoke, request } = await participant();
  const original = await invoke('propose', request);
  const command = decide(original.proposal!);
  await expect(transaction(db => week(db, actor, 'decision', command, {
    open: privacy.open.bind(privacy), seal: async () => { throw Error('isolated outage'); }
  }))).rejects.toThrow('isolated outage');
  expect(await invoke('get')).toEqual(original);
  await pool.query("UPDATE health.plan_items SET section='nutrition' WHERE id=$1", [original.proposal!.items[0]!.id]);
  await expect(invoke('decision', command)).rejects.toMatchObject({ status: 409 });
  expect((await pool.query('SELECT FROM activity.habits WHERE user_id=$1', [actor.userId])).rowCount).toBe(0);
});
