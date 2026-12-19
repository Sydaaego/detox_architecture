import type {PoolClient} from 'pg';
import {Denied,hash,uuid} from '../identity/access';

type Body = Record<string,unknown>;
type Actor = {userId:string,zone:string|null};
type Result = {
  occurrenceId:string, revision:number, count:number, target:number,
  localDay:string, zone:string, versionId:string, streak:number
};

export function parseMark(body:Body, target:number) {
  const {revision,zone,occurredAt,status} = body;
  const hasCount = Object.hasOwn(body,'count');
  if (Object.keys(body).some(k=>!['revision','zone','occurredAt','count','status'].includes(k))
      || hasCount===Object.hasOwn(body,'status')
      || typeof revision!=='number' || !Number.isSafeInteger(revision) || revision<0 || revision>=2147483647
      || typeof zone!=='string' || (zone!=='UTC' && !Intl.supportedValuesOf('timeZone').includes(zone))
      || typeof occurredAt!=='string'
      || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?Z$/.test(occurredAt))
    throw new Denied(422);
  const event = new Date(occurredAt);
  const count = hasCount ? body.count : status==='done' ? target : status==='undone' ? 0 : null;
  if (!Number.isFinite(event.valueOf()) || event.toISOString().slice(0,10)!==occurredAt.slice(0,10)
      || typeof count!=='number' || !Number.isInteger(count) || count<0 || count>target)
    throw new Denied(422);
  return {count,localDay:new Intl.DateTimeFormat('sv-SE',{timeZone:zone}).format(event)};
}

// The caller starts the transaction and revalidates the session, invite and consents
// via authorize(db, key, true). Never open an independent transaction for receipts.
export async function check(db:PoolClient, actor:Actor, occurrenceId:string,
                            idempotencyKey:string, body:Body):Promise<Result> {
  if (!uuid.test(occurrenceId) || !uuid.test(idempotencyKey) ||
      !body || typeof body!=='object' || Array.isArray(body)) throw new Denied(422);
  const {userId,zone} = actor;
  const owner = await db.query(`SELECT id FROM identity.users WHERE id=$1 AND role='participant'
    AND status IN ('pending','active') AND zone=$2 FOR UPDATE`,[userId,zone]);
  if (!owner.rowCount || !zone) throw new Denied(403);
  const {rows:[habit]} = await db.query(`
    SELECT h.target, h.archived_on, i.weekday, v.id AS version_id,
           v.status AS version_status, v.accepted_at, p.status AS plan_status,
           p.starts_on::text AS first, p.ends_on::text AS last
      FROM activity.habits h
      JOIN health.plan_items i ON (i.id,i.user_id)=(h.item_id,h.user_id)
      JOIN health.plan_versions v ON (v.id,v.user_id)=(i.version_id,i.user_id)
      JOIN health.plans p ON (p.id,p.user_id)=(v.plan_id,v.user_id)
     WHERE h.id=$1 AND h.user_id=$2 FOR SHARE OF v,p`,[occurrenceId,userId]);
  if (!habit) throw new Denied(404);
  if (habit.archived_on || habit.version_status!=='active' || !habit.accepted_at ||
      habit.plan_status!=='active') throw new Denied(409);

  // The accepted body contains only scalars, so sorting its keys is canonical.
  const digest = hash(JSON.stringify([occurrenceId.toLowerCase(),Object.keys(body).sort().map(k=>[k,body[k]])]));
  const {rows:[receipt]} = await db.query(`SELECT digest,result FROM activity.check_receipts
    WHERE user_id=$1 AND request_id=$2`,[userId,idempotencyKey]);
  if (receipt) {
    if (receipt.digest!==digest || receipt.result.versionId!==habit.version_id) throw new Denied(409);
    return receipt.result;
  }
  const {count,localDay} = parseMark(body,habit.target);
  const weekday = new Date(localDay+'T00:00:00Z').getUTCDay() || 7;
  if (body.zone!==zone || localDay<habit.first || localDay>habit.last || weekday!==habit.weekday)
    throw new Denied(409);
  const valid = await db.query('SELECT 1 WHERE $1::timestamptz <= clock_timestamp()', [body.occurredAt]);
  if (!valid.rowCount) throw new Denied(422);
  const {rows:[existing]} = await db.query(`SELECT revision,version_id FROM activity.habit_checks
    WHERE user_id=$1 AND habit_id=$2 AND local_day=$3 AND occurrence=1 FOR UPDATE`,
    [userId,occurrenceId,localDay]);
  if ((existing?.revision ?? 0)!==body.revision ||
      (existing && existing.version_id!==habit.version_id)) throw new Denied(409);

  const {rows:[saved]} = await db.query(`INSERT INTO activity.habit_checks
    (user_id,habit_id,local_day,value,request_id,zone,occurred_at,version_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
    ON CONFLICT (habit_id,local_day,occurrence) DO UPDATE SET
      value=excluded.value, request_id=excluded.request_id, zone=excluded.zone,
      occurred_at=excluded.occurred_at, revision=habit_checks.revision+1
    WHERE habit_checks.user_id=excluded.user_id AND habit_checks.version_id=excluded.version_id
      AND habit_checks.revision=$9
    RETURNING id, revision`,
    [userId,occurrenceId,localDay,count,idempotencyKey,zone,body.occurredAt,habit.version_id,body.revision]);
  if (!saved) throw new Denied(409);
  // Only scheduled days participate. An intervening day without tasks is a rest day.
  const {rows:[series]} = await db.query(`WITH scheduled AS (
    SELECT h.id,h.target,h.archived_on,i.weekday FROM activity.habits h
    JOIN health.plan_items i ON (i.id,i.user_id)=(h.item_id,h.user_id)
    WHERE h.user_id=$1 AND i.version_id=$2
  ), days AS (
    SELECT $3::date-offset_day AS day FROM generate_series(0,$3::date-$4::date) offset_day
  ), progress AS (
    SELECT d.day, bool_and(coalesce(c.value>=s.target,false)) AS complete
    FROM days d JOIN scheduled s ON extract(isodow FROM d.day)=s.weekday
      AND (s.archived_on IS NULL OR s.archived_on>d.day)
    LEFT JOIN activity.habit_checks c ON c.user_id=$1 AND c.version_id=$2 AND c.habit_id=s.id
      AND c.local_day=d.day AND c.occurrence=1 AND c.cancelled_at IS NULL GROUP BY d.day
  ) SELECT count(*)::int AS streak FROM progress
    WHERE day > coalesce((SELECT max(day) FROM progress WHERE NOT complete),'-infinity'::date)`,
    [userId,habit.version_id,localDay,habit.first]);
  const result:Result = {occurrenceId:occurrenceId.toLowerCase(), revision:saved.revision, count,
    target:habit.target, localDay, zone, versionId:habit.version_id, streak:series.streak};
  await db.query(`INSERT INTO activity.check_receipts(user_id,request_id,check_id,digest,result)
    VALUES ($1,$2,$3,$4,$5)`,[userId,idempotencyKey,saved.id,digest,result]);
  await db.query(`INSERT INTO public."Outbox"(id,topic,"entityId",revision)
    VALUES (gen_random_uuid(),'habit.checked',$1,$2)`,[saved.id,saved.revision]);
  return result;
}
