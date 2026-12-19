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
import { reading, stageLabLine, reviewLab, type LabFields } from "../src/modules/labs";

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
  const databaseDir = await mkdtemp(join(tmpdir(), 'hiling-labs-'));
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

// Test-only KMS peer. Exercise real envelope encryption through the lab module.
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

const fields: LabFields = { label: 'Synthetic marker', value: '< 12,70', unit: 'mg/L',
  method: 'Synthetic method', reference: '0,5–14,0' };

async function fixture() {
  const actor = { userId: randomUUID() };
  const uploadId = randomUUID();
  const digest = randomBytes(32).toString('hex');
  const label = 'Synthetic-' + randomUUID();
  const data = { ...fields, label };
  const location = { uploadId, lineNo: 1 };
  await pool.query("INSERT INTO identity.users(id,status) VALUES($1,'active')", [actor.userId]);
  await pool.query("INSERT INTO health.lab_uploads(id,user_id,object_key,digest,status) VALUES($1,$2,$3,$4,'uploaded')",
    [uploadId, actor.userId, randomUUID(), digest]);
  const addMarker = () => pool.query("INSERT INTO health.biomarkers(label,unit,source,source_key,revision,provenance,license,reviewed_at) " +
    "VALUES($1,'mg/L','synthetic',$2,1,'test','test',now()) RETURNING id", [label, randomUUID()]);
  const marker = (await addMarker()).rows[0].id;
  const stage = (source = digest) => transaction(db => stageLabLine(db, actor, { ...location, digest: source, fields: data }, privacy));
  const get = (user = actor) => transaction(db => reviewLab(db, user, 'get', location, privacy));
  const confirm = (revision: number, patch: Partial<LabFields> = {}, checked = true) => transaction(db =>
    reviewLab(db, actor, 'confirm', { ...location, revision, checked, fields: { ...data, ...patch } }, privacy));
  return { actor, uploadId, marker, stage, get, confirm, addMarker, data };
}

it.each([
  ['12,7', '=', '12.7'], ['< 12,70', '<', '12.70'], ['≥ 0.00000001', '≥', '0.00000001'],
  ['<= -33', '<=', '-33'], ['+1.00', '=', '+1.00']
])('preserves the comparison and exact decimal for %s', (value, comparator, decimal) => {
  expect(reading(value)).toEqual({ comparator, decimal });
});

it.each(['', '12,7 mg/L', '12,7.0', '1e10', '1,123456789', '12345678901234567', '1O', '0–14'])
('does not silently coerce %s', value => expect(reading(value)).toBeNull());

it('binds a manually checked line to owner, digest and dictionary and handles retries', async () => {
  const { stage, confirm, get, data, uploadId } = await fixture();
  await expect(stage('0'.repeat(64))).rejects.toMatchObject({ status: 409 });
  await Promise.all([stage(), stage()]);
  await expect(get({ userId: randomUUID() })).rejects.toMatchObject({ status: 404 });
  expect(await get()).toMatchObject({ revision: 1, fields: data, status: 'review', comparator: '<', trendAllowed: false });
  await expect(confirm(1, {}, false)).rejects.toMatchObject({ status: 422 });
  const result = await confirm(1);
  expect(result).toMatchObject({ status: 'confirmed', revision: 2, fields: data });
  expect(await confirm(1)).toEqual(result);
  await stage();
  expect(await get()).toEqual(result);
  const { rows } = await pool.query('SELECT * FROM health.lab_results WHERE upload_id=$1 ORDER BY revision', [uploadId]);
  expect(rows).toHaveLength(2);
  expect(rows[0].value).toBeNull();
  expect(rows[1].value).toBe('12.70000000');
  expect(rows[1].original.toString()).not.toContain('12,70');
  await pool.query("UPDATE health.lab_uploads SET status='revoked' WHERE id=$1", [uploadId]);
  await expect(get()).rejects.toMatchObject({ status: 409 });
});

it('keeps the original and marks only dependent proposals stale after a conflicting correction', async () => {
  const { actor, stage, confirm, uploadId, get } = await fixture();
  await stage();
  await confirm(1);
  const original = () => pool.query('SELECT original FROM health.lab_results WHERE upload_id=$1 AND revision=1', [uploadId]);
  const before = (await original()).rows[0].original;
  const analysis = await pool.query('INSERT INTO health.analyses(user_id,upload_id,revision,sealed) VALUES($1,$2,1,$3) RETURNING id',
    [actor.userId, uploadId, randomBytes(32)]);
  const plan = await pool.query('INSERT INTO health.plans(user_id,starts_on,ends_on) VALUES($1,current_date,current_date+6) RETURNING id',
    [actor.userId]);
  await pool.query('INSERT INTO health.plan_versions(user_id,plan_id,revision,profile_revision,reason,analysis_id,status) ' +
    "VALUES($1,$2,1,1,'test',$3,'active'),($1,$2,2,1,'test',$3,'proposed'),($1,$2,3,1,'test',null,'proposed')",
    [actor.userId, plan.rows[0].id, analysis.rows[0].id]);
  const corrected = await confirm(2, { unit: 'mg/dL' });
  expect(corrected).toMatchObject({ status: 'unitConflict', revision: 3, trendAllowed: false });
  expect(await get()).toEqual(corrected);
  await expect(confirm(2, { method: 'other' })).rejects.toMatchObject({ status: 409 });
  expect((await original()).rows[0].original).toEqual(before);
  const versions = await pool.query('SELECT status FROM health.plan_versions WHERE user_id=$1 ORDER BY revision', [actor.userId]);
  expect(versions.rows.map(r => r.status)).toEqual(['active', 'stale', 'proposed']);
});

it('refuses uncertain OCR, unknown aliases, duplicate and withdrawn dictionary matches', async () => {
  const { stage, confirm, marker, addMarker, get } = await fixture();
  await stage();
  expect(await confirm(1, { value: '1?,7' })).toMatchObject({ status: 'unclear' });
  expect(await confirm(2, { label: 'unmapped' })).toMatchObject({ status: 'unmapped' });
  await confirm(3);
  const extra = (await addMarker()).rows[0].id;
  expect(await get()).toMatchObject({ status: 'ambiguous' });
  await pool.query('UPDATE health.biomarkers SET withdrawn_at=now() WHERE id=ANY($1::uuid[])', [[marker, extra]]);
  expect(await get()).toMatchObject({ status: 'unmapped' });
});

it('does not rebind a processed result to a substituted file or lose a concurrent correction', async () => {
  const { stage, confirm, uploadId, get } = await fixture();
  await stage();
  const results = await Promise.allSettled([
    confirm(1, { value: '< 2,10' }), confirm(1, { value: '≥ 3,30' })
  ]);
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  expect(results.find(r => r.status === 'rejected')).toMatchObject({ reason: { status: 409 } });
  expect(await get()).toMatchObject({ revision: 2, status: 'confirmed', trendAllowed: false });
  await pool.query('UPDATE health.lab_uploads SET digest=$1 WHERE id=$2', [randomBytes(32).toString('hex'), uploadId]);
  await expect(get()).rejects.toMatchObject({ status: 409 });
});

it('does not resurrect a retired marker from a prior approved revision', async () => {
  const { stage, confirm, marker, get } = await fixture();
  await stage();
  expect(await confirm(1)).toMatchObject({ status: 'confirmed' });
  await pool.query('INSERT INTO health.biomarkers(label,unit,source,source_key,revision,provenance,license,withdrawn_at) ' +
    'SELECT label,unit,source,source_key,revision+1,provenance,license,now() FROM health.biomarkers WHERE id=$1', [marker]);
  expect(await get()).toMatchObject({ status: 'unmapped' });
});
