import { createHash, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { Privacy } from '../../server/privacy';
import { Denied, ageAt, uuid } from '../identity/access';
import { readCurrent } from '../interview';

type Vault = Pick<Privacy, 'seal' | 'open'>;
type Actor = { userId: string; zone: string | null };
type Operation = 'get' | 'propose' | 'decision';
type Version = {
  id: string; plan_id: string; revision: number; profile_revision: number;
  status: string; starts_on: string; ends_on: string; plan_status: string;
  reason: string; author_id: string | null; analysis_id: string | null;
};
type Item = { id: string; weekday: number; position: number; action: 'checkIn'; target: 1; habitId: string | null };
type View = {
  id: string; revision: number; profileRevision: number; baseVersion: number | null;
  startsOn: string; endsOn: string; items: Item[];
};

function positive(n: unknown) {
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= 2147483647;
}

function validate(operation: Operation, body: Record<string, unknown>) {
  const expected = operation === 'get' ? [] : ['profileRevision', 'baseVersion',
    ...(operation === 'propose' ? ['requestId', 'action'] : ['proposalId', 'revision', 'decision'])];
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== expected.length ||
    expected.some(key => !Object.hasOwn(body, key))) throw new Denied(422);
  if (operation === 'get') return;
  if (!positive(body.profileRevision) || !(body.baseVersion === null || positive(body.baseVersion))) throw new Denied(422);
  if (operation === 'propose' && typeof body.requestId === 'string' && uuid.test(body.requestId) && body.action === 'checkIn') return;
  if (operation === 'decision' && typeof body.proposalId === 'string' && uuid.test(body.proposalId) &&
    positive(body.revision) && (body.decision === 'accept' || body.decision === 'reject')) return;
  throw new Denied(422);
}

// Scope request deduplication to this owner. An untrusted request UUID is not a database ID.
function proposalId(userId: string, requestId: string) {
  const hex = createHash('sha256').update('plan/check-in/v1:' + userId + ':' + requestId.toLowerCase()).digest('hex');
  return [hex.slice(0, 8), hex.slice(8, 12), '8' + hex.slice(13, 16), 'a' + hex.slice(17, 20), hex.slice(20, 32)].join('-');
}

// No free text, advice, trainer or catalog entries enter this path. Whitelist
// the sole participant-requested action and verify every encrypted row again.
async function view(db: PoolClient, userId: string, zone: string, v: Version, privacy: Vault): Promise<View> {
  if (v.author_id !== userId || v.analysis_id || v.reason !== 'self-checkin' ||
      v.plan_status !== (v.status === 'active' ? 'active' : 'draft')) throw new Denied(409);
  const { rows } = await db.query(
    'SELECT i.*, h.id AS habit_id FROM health.plan_items i LEFT JOIN activity.habits h ' +
    'ON h.item_id=i.id AND h.user_id=i.user_id AND h.archived_on IS NULL ' +
    'WHERE i.user_id=$1 AND i.version_id=$2 ORDER BY i.weekday LIMIT 8', [userId, v.id]);
  if (rows.length !== 7) throw new Denied(409);
  const decoded = await Promise.all(rows.map(async (row, index) => {
    if (row.weekday !== index + 1 || row.position !== 0 || row.section !== 'lifestyle' ||
        row.exercise_id || row.practice_id || Boolean(row.habit_id) !== (v.status === 'active')) throw new Denied(409);
    const text = await privacy.open({ ownerId: userId, recordId: row.id, field: 'plan' }, row.sealed.toString('utf8'));
    let data;
    try { data = JSON.parse(text); } catch { throw new Denied(409); }
    if (data?.action !== 'checkIn' || data.versionId !== v.id || data.profileRevision !== v.profile_revision ||
        data.zone !== zone || data.weekday !== row.weekday || data.position !== row.position ||
        data.startsOn !== v.starts_on || data.endsOn !== v.ends_on || data.revision !== v.revision ||
        !(data.baseVersion === null || positive(data.baseVersion))) throw new Denied(409);
    const item: Item = { id: row.id, weekday: row.weekday, position: 0, habitId: row.habit_id, action: 'checkIn', target: 1 };
    return { base: data.baseVersion as number | null, item };
  }));
  const baseVersion = decoded[0]!.base;
  if (decoded.some(row => row.base !== baseVersion)) throw new Denied(409);
  return { id: v.id, revision: v.revision, baseVersion, profileRevision: v.profile_revision,
    startsOn: v.starts_on, endsOn: v.ends_on, items: decoded.map(d => d.item) };
}

async function propose(db: PoolClient, userId: string, zone: string, id: string, profileRevision: number,
  baseVersion: number | null, today: string, privacy: Vault): Promise<View> {
  const { rows: [plan] } = await db.query(
    'INSERT INTO health.plans(user_id,starts_on,ends_on) VALUES($1,$2::date,$2::date+6) RETURNING id,ends_on::text',
    [userId, today]);
  const { rows: [v] } = await db.query(
    'INSERT INTO health.plan_versions(id,plan_id,user_id,revision,profile_revision,reason,author_id,status) ' +
    "SELECT $1,$2,$3,coalesce(max(revision),0)+1,$4,'self-checkin',$3,'proposed' FROM health.plan_versions " +
    'WHERE user_id=$3 RETURNING revision', [id, plan.id, userId, profileRevision]);
  const items = await Promise.all(Array.from({ length: 7 }, async (_, i) => {
    const item: Item = { id: randomUUID(), weekday: i + 1, position: 0, action: 'checkIn', target: 1, habitId: null };
    const data = { versionId: id, profileRevision, baseVersion, zone, weekday: item.weekday, position: 0,
      action: item.action, startsOn: today, endsOn: plan.ends_on, revision: v.revision };
    const sealed = await privacy.seal({ ownerId: userId, recordId: item.id, field: 'plan' }, JSON.stringify(data));
    return { item, sealed: Buffer.from(sealed) };
  }));
  await db.query('INSERT INTO health.plan_items(id,user_id,version_id,weekday,position,section,sealed) ' +
    "SELECT id,$1,$2,day,0,'lifestyle',sealed FROM unnest($3::uuid[],$4::integer[],$5::bytea[]) AS t(id,day,sealed)",
    [userId, id, items.map(i => i.item.id), items.map(i => i.item.weekday), items.map(i => i.sealed)]);
  return { id, revision: v.revision, profileRevision, baseVersion, startsOn: today, endsOn: plan.ends_on,
    items: items.map(i => i.item) };
}

async function accept(db: PoolClient, userId: string, v: Version, proposed: View, privacy: Vault): Promise<View> {
  const habits = await Promise.all(proposed.items.map(async item => {
    const id = randomUUID();
    const data = { action: item.action, target: item.target, itemId: item.id };
    const sealed = await privacy.seal({ ownerId: userId, recordId: id, field: 'plan' }, JSON.stringify(data));
    return { item: { ...item, habitId: id }, sealed: Buffer.from(sealed) };
  }));
  await db.query('UPDATE activity.habits h SET archived_on=$2 FROM health.plan_items i JOIN health.plan_versions v ' +
    "ON v.id=i.version_id AND v.user_id=i.user_id WHERE h.user_id=$1 AND h.item_id=i.id AND i.user_id=$1 AND v.status='active' " +
    'AND h.archived_on IS NULL', [userId, proposed.startsOn]);
  await db.query("UPDATE health.plan_versions SET status='superseded' WHERE user_id=$1 AND status='active'", [userId]);
  await db.query("UPDATE health.plans SET status='superseded' WHERE user_id=$1 AND status='active'", [userId]);
  const activated = await db.query("UPDATE health.plan_versions SET status='active',accepted_at=now() " +
    "WHERE id=$1 AND user_id=$2 AND status='proposed'", [v.id, userId]);
  const plan = await db.query("UPDATE health.plans SET status='active' WHERE id=$1 AND user_id=$2 AND status='draft'", [v.plan_id, userId]);
  if (!activated.rowCount || !plan.rowCount) throw new Denied(409);
  await db.query('INSERT INTO activity.habits(id,user_id,item_id,sealed) ' +
    'SELECT id,$1,item,sealed FROM unnest($2::uuid[],$3::uuid[],$4::bytea[]) AS t(id,item,sealed)',
    [userId, habits.map(h => h.item.habitId), habits.map(h => h.item.id), habits.map(h => h.sealed)]);
  await db.query('INSERT INTO "Outbox"(id,topic,"entityId",revision) VALUES($1,$2,$3,$4)',
    [randomUUID(), 'plan.accepted', v.id, v.revision]);
  return { ...proposed, items: habits.map(h => h.item) };
}

/** Call inside the same transaction as authorize(db, session, true). */
export async function week(db: PoolClient, actor: Actor, operation: Operation, body: Record<string, unknown>, privacy: Vault) {
  validate(operation, body);
  const { userId, zone } = actor;
  if (!zone) throw new Denied(403);
  const { rows: [user] } = await db.query("SELECT birth_date::text, (clock_timestamp() AT TIME ZONE zone)::date::text AS today " +
    "FROM identity.users WHERE id=$1 AND zone=$2 AND role='participant' AND status='active' FOR UPDATE", [userId, zone]);
  if (!user?.birth_date || ageAt(user.birth_date, zone) < 18) throw new Denied(403);
  const profile = await readCurrent(db, { userId, age: ageAt(user.birth_date, zone) }, privacy);
  if (!profile.confirmed || !profile.versionId || profile.eligibility.movement !== 'eligible' ||
      profile.eligibility.nutrition !== 'eligible' || profile.unresolved.length) {
    if (operation !== 'get') throw new Denied(403);
    return { active: null, proposal: null, blocked: true };
  }
  if (operation !== 'get' && profile.revision !== body.profileRevision) throw new Denied(409);
  const id = operation === 'propose' ? proposalId(userId, body.requestId as string)
    : operation === 'decision' ? (body.proposalId as string).toLowerCase() : null;
  const { rows } = await db.query<Version>(
    'SELECT v.*,p.starts_on::text,p.ends_on::text,p.status AS plan_status FROM health.plan_versions v ' +
    'JOIN health.plans p ON p.id=v.plan_id AND p.user_id=v.user_id WHERE v.user_id=$1 ' +
    "AND (v.status IN ('active','proposed') OR v.id=$2) ORDER BY v.revision DESC FOR UPDATE OF p,v", [userId, id ?? null]);
  const target = rows.find(v => v.id === id);
  if (operation === 'decision' && !target) throw new Denied(404);
  if (rows.some(v => v.reason !== 'self-checkin' || v.author_id !== userId || v.analysis_id)) throw new Denied(409);
  const current = (v: Version) => v.starts_on <= user.today && user.today <= v.ends_on && v.profile_revision === profile.revision;
  const prior = rows.find(v => v.status === 'active');
  const active = prior && current(prior) ? await view(db, userId, zone, prior, privacy) : null;
  const base = active?.revision ?? null;
  const pending = rows.filter(v => v.status === 'proposed' && current(v));
  if (pending.length > 1) throw new Denied(409);
  const proposed = pending[0];
  const proposal = proposed ? await view(db, userId, zone, proposed, privacy) : null;
  if (proposal && proposal.baseVersion !== base) throw new Denied(409);
  const state = { active, proposal, blocked: Boolean(prior && !active) };
  if (operation === 'get') return state;
  if (operation === 'propose') {
    if (body.baseVersion !== base) throw new Denied(409);
    if (target || proposal) {
      if (proposal?.id === id) return state;
      throw new Denied(409);
    }
    await db.query("UPDATE health.plan_versions SET status='stale' WHERE user_id=$1 AND status='proposed'", [userId]);
    return { ...state, proposal: await propose(db, userId, zone, id as string, profile.revision, base, user.today, privacy) };
  }
  if (!target || target.revision !== body.revision || !current(target)) throw new Denied(409);
  if (target.status === 'active' && body.decision === 'accept' && active?.baseVersion === body.baseVersion) return state;
  if (target.status === 'rejected' && body.decision === 'reject' && base === body.baseVersion &&
      (await view(db, userId, zone, target, privacy)).baseVersion === base) return state;
  if (!proposal || !proposed || proposed.id !== id || body.baseVersion !== base) throw new Denied(409);
  if (body.decision === 'reject') {
    await db.query("UPDATE health.plan_versions SET status='rejected' WHERE id=$1 AND user_id=$2", [id, userId]);
    return { ...state, proposal: null };
  }
  return { active: await accept(db, userId, proposed, proposal, privacy), proposal: null, blocked: false };
}
