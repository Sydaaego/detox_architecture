import type {Pool,PoolClient} from 'pg';
import {Denied,uuid} from '../identity/access';

type Channel = 'push'|'telegram';
type Actor = {userId:string,zone:string|null};
type Input = {id:string,habitId:string,targetId:string,day:string,time:string,zone:string,replaceId?:string};
type Target = {channel:Channel,targetId:string,eventId:string};
type Outcome = 'delivered'|'accepted'|'unknown'|'rejected';
export const notification = Object.freeze({title:'Хилинг',body:'Откройте приложение'});
export interface Provider {
  // Check channel permission and current safety restrictions; never rely on a queued snapshot.
  permitted(target:Target, habitId:string):Promise<boolean>;
  send(target:Target, message:typeof notification):Promise<Outcome>;
  status(eventId:string):Promise<Outcome>;
}

// A local minute in an IANA zone may map to zero or two instants on a clock change.
// Sample offsets on both sides, then require exactly one round trip.
export function localInstant(day:string,time:string,zone:string):Date {
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)
      || (zone!=='UTC' && !/^[A-Za-z_]+\/[A-Za-z0-9_+/-]+$/.test(zone))) throw new Denied(422);
  const local = Date.parse(day+'T'+time+':00Z');
  if (!Number.isFinite(local) || new Date(local).toISOString().slice(0,10)!==day) throw new Denied(422);
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',
      day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  } catch { throw new Denied(422); }
  const wall = (ms:number)=>Date.parse(fmt.format(ms).replace(' ','T')+':00Z');
  const offsets = new Set([-36,0,36].map(h=>{
    const instant = local+h*3600000;
    return wall(instant)-instant;
  }));
  const candidates = [...offsets].map(o=>local-o).filter(t=>wall(t)===local);
  if (candidates.length!==1) throw new Denied(409);
  return new Date(candidates[0]!);
}

// These commands require the same transaction and locked user as authorize(db,key,true).
export async function cancel(db:PoolClient,actor:Actor,id:string) {
  if (!uuid.test(id)) throw new Denied(422);
  const result = await db.query(`UPDATE activity.reminders SET disabled_at=coalesce(disabled_at,now())
    WHERE id=$1 AND user_id=$2`,[id,actor.userId]);
  if (!result.rowCount) throw new Denied(404);
}

export async function disableChannel(db:PoolClient,actor:Actor,channel:Channel) {
  if (!['push','telegram'].includes(channel)) throw new Denied(422);
  await db.query(`WITH revoked AS (
    UPDATE comms.push_targets SET revoked_at=coalesce(revoked_at,now())
    WHERE user_id=$1 AND channel=$2 RETURNING id
  ) UPDATE activity.reminders SET disabled_at=now() WHERE user_id=$1
    AND target_id IN (SELECT id FROM revoked) AND disabled_at IS NULL`,[actor.userId,channel]);
}

// One immutable reminder per local date. A move requires a new id and explicit confirmation
// of the destination time and zone. The durable event carries only UUID and YYYYMMDD.
export async function schedule(db:PoolClient,actor:Actor,input:Input) {
  const {id,habitId,targetId,day,time,zone,replaceId} = input;
  if (![id,habitId,targetId].every(v=>uuid.test(v)) || id===replaceId) throw new Denied(422);
  if (zone!==actor.zone) throw new Denied(409);
  const due = localInstant(day,time,zone);
  const revision = Number(day.replaceAll('-',''));
  const {rows:[current]} = await db.query(`SELECT o.id FROM activity.reminders r
    JOIN public."Outbox" o ON o."entityId"=r.id AND o.topic='reminder.due'
    WHERE r.id=$1 AND r.user_id=$2 AND r.habit_id=$3 AND r.target_id=$4
    AND r.zone=$5 AND r.local_time=$6 AND o.revision=$7 AND r.disabled_at IS NULL`,
    [id,actor.userId,habitId,targetId,zone,time,revision]);
  if (current) return {eventId:current.id as string,due};
  const match = await db.query(`SELECT FROM activity.habits h
    JOIN health.plan_items i ON (i.id,i.user_id)=(h.item_id,h.user_id)
    JOIN health.plan_versions v ON (v.id,v.user_id)=(i.version_id,i.user_id)
    JOIN health.plans p ON (p.id,p.user_id)=(v.plan_id,v.user_id)
    JOIN comms.push_targets t ON t.user_id=h.user_id
    WHERE h.id=$1 AND h.user_id=$2 AND t.id=$3 AND t.revoked_at IS NULL
      AND t.channel IN ('push','telegram') AND h.archived_on IS NULL
      AND p.status='active' AND v.status='active' AND v.accepted_at IS NOT NULL
      AND $4::date BETWEEN p.starts_on AND p.ends_on AND extract(isodow FROM $4::date)=i.weekday
      AND $5::timestamptz>clock_timestamp()`,[habitId,actor.userId,targetId,day,due]);
  if (!match.rowCount) throw new Denied(409);
  if (replaceId) await cancel(db,actor,replaceId);
  const created = await db.query(`INSERT INTO activity.reminders(id,user_id,habit_id,target_id,local_time,zone)
    VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,[id,actor.userId,habitId,targetId,time,zone]);
  if (!created.rowCount) throw new Denied(409);
  const {rows:[event]} = await db.query(`INSERT INTO public."Outbox"(id,topic,"entityId",revision)
    VALUES(gen_random_uuid(),'reminder.due',$1,$2) RETURNING id`,[id,revision]);
  return {eventId:event.id as string,due};
}

export async function attemptDelivery(provider:Provider,target:Target,attempted:boolean):Promise<Outcome> {
  try {
    return attempted ? await provider.status(target.eventId) : await provider.send(target,notification);
  } catch { return 'unknown'; }
}

async function transaction<T>(pool:Pool,work:(db:PoolClient)=>Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const result = await work(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally { db.release(); }
}

// A committed attempt marker survives a lost provider response or worker crash. A second
// worker may query status by the original event id but cannot send the message again.
export async function deliver(pool:Pool,eventId:string,provider:Provider) {
  if (!uuid.test(eventId)) throw new Denied(422);
  const claimed = await transaction(pool, async db=>{
    const {rows:[row]} = await db.query(`SELECT o.id, ((to_date(o.revision::text,'YYYYMMDD') + r.local_time)
      AT TIME ZONE r.zone) <= clock_timestamp() AS due FROM public."Outbox" o
      JOIN activity.reminders r ON r.id=o."entityId" WHERE o.id=$1 AND o.topic='reminder.due'
      AND o."dispatchedAt" IS NULL FOR UPDATE OF o`,[eventId]);
    if (!row) return 'closed';
    if (!row.due) return 'early';
    const claim = await db.query(`INSERT INTO public."Outbox"(id,topic,"entityId",revision,"dispatchedAt")
      VALUES(gen_random_uuid(),'reminder.attempt',$1,1,now()) ON CONFLICT DO NOTHING`,[eventId]);
    return claim.rowCount ? 'first' : 'retry';
  });
  if (claimed==='closed'||claimed==='early') return claimed;
  return transaction(pool,async db=>{
    const state = await db.query(`SELECT FROM public."Outbox" WHERE id=$1 AND "dispatchedAt" IS NULL FOR UPDATE`,[eventId]);
    if (!state.rowCount) return 'closed';
    const {rows:[live]} = await db.query(`SELECT t.channel,t.id AS target_id,h.id AS habit_id
      FROM public."Outbox" o JOIN activity.reminders r ON r.id=o."entityId"
      JOIN identity.users u ON u.id=r.user_id JOIN identity.beta_invites b ON b.user_id=u.id
      JOIN comms.push_targets t ON (t.id,t.user_id)=(r.target_id,u.id)
      JOIN activity.habits h ON (h.id,h.user_id)=(r.habit_id,u.id)
      JOIN health.plan_items i ON (i.id,i.user_id)=(h.item_id,u.id)
      JOIN health.plan_versions v ON (v.id,v.user_id)=(i.version_id,u.id)
      JOIN health.plans p ON (p.id,p.user_id)=(v.plan_id,u.id)
      CROSS JOIN LATERAL (SELECT to_date(o.revision::text,'YYYYMMDD') AS day) d
      WHERE o.id=$1 AND r.disabled_at IS NULL AND u.zone=r.zone
        AND u.status IN ('pending','active') AND u.role='participant'
        AND b.revoked_at IS NULL AND b.expires_at>clock_timestamp()
        AND u.birth_date <= (d.day - interval '18 years')::date
        AND (SELECT count(DISTINCT doc.purpose) FROM identity.documents doc JOIN identity.consents c
          USING(purpose,version,digest) WHERE c.user_id=u.id AND c.signer_id=u.id AND c.revoked_at IS NULL
          AND doc.purpose IN ('terms','health') AND doc.published_at<=now())=2
        AND t.revoked_at IS NULL AND t.channel IN ('push','telegram')
        AND h.archived_on IS NULL AND v.status='active' AND v.accepted_at IS NOT NULL AND p.status='active'
        AND d.day BETWEEN p.starts_on AND p.ends_on AND extract(isodow FROM d.day)=i.weekday
        AND d.day=(clock_timestamp() AT TIME ZONE r.zone)::date
        AND NOT EXISTS (SELECT FROM activity.habit_checks c WHERE c.user_id=u.id AND c.habit_id=h.id
          AND c.local_day=d.day AND c.cancelled_at IS NULL AND c.value>=h.target)
      FOR UPDATE OF b,u FOR SHARE OF v,p`,[eventId]);
    let outcome:Outcome|'cancelled' = 'cancelled';
    if (live) {
      const target:Target = {eventId,targetId:live.target_id,channel:live.channel};
      if (await provider.permitted(target,live.habit_id))
        outcome = await attemptDelivery(provider,target,claimed==='retry');
    }
    if (outcome==='delivered'||outcome==='cancelled'||outcome==='rejected') {
      await db.query(`UPDATE public."Outbox" SET "dispatchedAt"=now() WHERE id=$1`,[eventId]);
    }
    return outcome;
  });
}
