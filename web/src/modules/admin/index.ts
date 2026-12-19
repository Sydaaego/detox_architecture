import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {Privacy} from '../../server/privacy';
import {Denied,hash,uuid} from '../identity/access';

// All methods run inside the caller's transaction. No generic resource or SQL
// selector. Staff have no read operation on conversations, messages or profiles.
async function staff(db:PoolClient,key:string,allowEditor=false) {
  if(typeof key!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(key)) throw new Denied(401);
  const {rows:[actor]}=await db.query(`SELECT u.id,u.role FROM identity.sessions s
    JOIN identity.users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.revoked_at IS NULL
      AND s.expires_at>clock_timestamp() AND s.last_seen>clock_timestamp()-interval '30 minutes'
      AND u.status='active' FOR SHARE OF s,u`,[hash(key)]);
  if(!actor) throw new Denied(401);
  if(actor.role!=='admin' && !(allowEditor && actor.role==='editor')) throw new Denied(403);
  return actor as {id:string;role:string};
}
function validId(id:unknown):id is string {
  return typeof id==='string' && uuid.test(id) && id.toLowerCase()===id;
}
function exact(input:object,keys:string[]) {
  if(!input || Object.keys(input).length!==keys.length || keys.some(k=>!Object.hasOwn(input,k))) throw new Denied(422);
}

// Allowlist is an actor → package policy from the server, never the request.
// An absent policy grants no write, including for administrators.
export async function changePrice(db:PoolClient,key:string,
  body:{priceId:string;revision:number;rubles:number;requestId:string},
  grants:ReadonlyMap<string,ReadonlySet<string>> = new Map()) {
  const actor=await staff(db,key,true);
  exact(body,['priceId','revision','rubles','requestId']);
  const {priceId,revision,rubles,requestId}=body;
  if(!validId(priceId)||!validId(requestId)||!Number.isSafeInteger(revision)||revision<1||revision>=2147483647||
    !Number.isSafeInteger(rubles)||rubles<=0||!Number.isSafeInteger(rubles*100)) throw new Denied(422);
  if(!grants.get(actor.id)?.size) throw new Denied(403);
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',[requestId]);
  const {rows:[old]}=await db.query(`SELECT p.package_id,p.source,p.source_key,p.revision,p.valid_until,p.amount_minor,
    (p.valid_from<clock_timestamp() AND (p.valid_until IS NULL OR p.valid_until>clock_timestamp())) AS available
    FROM catalog.lab_prices p JOIN catalog.lab_packages b ON b.id=p.package_id
    JOIN catalog.labs l ON l.id=b.lab_id
    WHERE p.id=$1 AND p.currency='RUB' AND p.reviewed_at IS NOT NULL AND p.withdrawn_at IS NULL
    AND b.reviewed_at IS NOT NULL AND b.withdrawn_at IS NULL AND l.reviewed_at IS NOT NULL AND l.withdrawn_at IS NULL
    FOR UPDATE OF p FOR SHARE OF b,l`,[priceId]);
  if(!old||!grants.get(actor.id)?.has(old.package_id)) throw new Denied(403);
  if(old.revision!==revision) throw new Denied(409);
  const {rows:[prior]}=await db.query(`SELECT a.actor_ref,a.action,p.* FROM audit.admin_actions a
    LEFT JOIN catalog.lab_prices p ON p.id=a.target_ref WHERE a.request_id=$1`,[requestId]);
  const amount=String(rubles*100);
  if(prior) {
    if(prior.actor_ref!==actor.id||prior.action!=='lab.price.changed'||prior.source!==old.source||
      prior.source_key!==old.source_key||prior.revision!==revision+1||prior.amount_minor!==amount) throw new Denied(409);
    return {priceId:String(prior.id),revision:revision+1,rubles};
  }
  if(!old.available||old.amount_minor===amount) throw new Denied(409);
  // Expire only this version. Existing bookings keep their original price.
  const next=await db.query(`WITH original AS (
      SELECT * FROM catalog.lab_prices p WHERE id=$1 AND NOT EXISTS
      (SELECT FROM catalog.lab_prices n WHERE n.source=p.source AND n.source_key=p.source_key AND n.revision>p.revision)
    ), closed AS (
      UPDATE catalog.lab_prices SET valid_until=statement_timestamp()
        WHERE id IN (SELECT id FROM original)
          AND valid_from<statement_timestamp() AND (valid_until IS NULL OR valid_until>statement_timestamp())
        RETURNING id
    ) INSERT INTO catalog.lab_prices(package_id,amount_minor,currency,valid_from,valid_until,source,source_key,
      revision,provenance,license,reviewed_at)
      SELECT package_id,$2,currency,statement_timestamp(),valid_until,source,source_key,
        revision+1,provenance,license,statement_timestamp() FROM original JOIN closed USING(id)
      RETURNING id`,[priceId,amount]);
  if(!next.rowCount) throw new Denied(409);
  const id:string=next.rows[0].id;
  await db.query(`INSERT INTO audit.admin_actions(actor_ref,role,action,target_ref,request_id)
    VALUES($1,$2,'lab.price.changed',$3,$4)`,[actor.id,actor.role,id,requestId]);
  return {priceId:id,revision:revision+1,rubles};
}

// Internal event producers pass the already authorized subject and a stable
// operation ID. The client cannot choose their identity, origin or stage.
const stages=['arrival','profile','plan','checked'] as const;
const origins=['direct','trainer','unknown'] as const;
type Stage=typeof stages[number];
type Origin=typeof origins[number];
async function participant(db:PoolClient,userId:string) {
  if(!validId(userId)) throw new Denied(403);
  const person=await db.query("SELECT FROM identity.users WHERE id=$1 AND role='participant' AND status='active' FOR SHARE",[userId]);
  if(!person.rowCount) throw new Denied(403);
}
export async function recordStage(db:PoolClient,userId:string,
    event:{eventKey:string;stage:Stage;source:Origin}) {
  await participant(db,userId);
  exact(event,['eventKey','stage','source']);
  const {eventKey,stage,source}=event;
  if(!validId(eventKey)||!stages.includes(stage)||!origins.includes(source)) throw new Denied(422);
  const args=[eventKey,userId,stage,source];
  const saved=await db.query(`INSERT INTO audit.events(event_key,subject_ref,event_type,source)
    VALUES ($1,$2,$3,$4) ON CONFLICT(event_key) DO NOTHING`,args);
  if(!saved.rowCount) {
    const replay=await db.query(`SELECT FROM audit.events WHERE event_key=$1 AND subject_ref=$2
      AND event_type=$3 AND source=$4`,args);
    if(!replay.rowCount) throw new Denied(409);
  }
}

// Coverage comes only from the verified ingestion stream. A missing watermark
// or incomplete period must remain explicit even if the table has rows.
export async function overview(db:PoolClient,key:string,days:number,coverage?:{from:Date;through:Date}) {
  const actor=await staff(db,key);
  if(![1,7,30].includes(days)) throw new Denied(422);
  const {rows:[period]}=await db.query(`SELECT date_trunc('milliseconds',clock_timestamp()) AS stop`);
  const stop:Date=period.stop;
  const start=new Date(stop.valueOf()-days*86400000);
  const complete=!!coverage && coverage.from<=start && coverage.through>=stop;
  const {rows}=await db.query(`WITH window_events AS (
      SELECT subject_ref,event_type,source,created_at FROM audit.events
      WHERE created_at>=$1 AND created_at<$2 AND subject_ref IS NOT NULL
    ), arrivals AS (
      SELECT DISTINCT ON(subject_ref) subject_ref,source,created_at FROM window_events
      WHERE event_type='arrival' AND source=ANY($3::text[]) ORDER BY subject_ref,created_at,source
    ), steps AS (
      SELECT a.source,p.at AS profile,w.at AS plan,c.at AS checked FROM arrivals a
      CROSS JOIN LATERAL (SELECT min(created_at) AS at FROM window_events WHERE subject_ref=a.subject_ref
        AND event_type='profile' AND created_at>=a.created_at) p
      CROSS JOIN LATERAL (SELECT min(created_at) AS at FROM window_events WHERE subject_ref=a.subject_ref
        AND event_type='plan' AND created_at>=p.at) w
      CROSS JOIN LATERAL (SELECT min(created_at) AS at FROM window_events WHERE subject_ref=a.subject_ref
        AND event_type='checked' AND created_at>=w.at) c
    ) SELECT source,count(*)::int AS arrival,count(profile)::int AS profile,count(plan)::int AS plan,
      count(checked)::int AS checked FROM steps GROUP BY source`,[start,stop,origins]);
  const funnel=Object.fromEntries(origins.map(source=>[source,{arrival:0,profile:0,plan:0,checked:0}]));
  for(const {source,...counts} of rows) funnel[source]=counts;
  const {rows:[cost]}=await db.query(`SELECT count(*)::int AS requests,
    count(*) FILTER(WHERE confirmed_at IS NULL OR cost_micros IS NULL)::int AS unknown,
    (sum(cost_micros) FILTER(WHERE confirmed_at IS NOT NULL))::text AS "knownMicros"
    FROM billing.ai_usage WHERE created_at>=$1 AND created_at<$2`,[start,stop]);
  const {rows:[feedback]}=await db.query(`SELECT count(*)::int AS n FROM comms.feedback
    WHERE status='new' AND created_at>=$1 AND created_at<$2`,[start,stop]);
  await db.query(`INSERT INTO audit.admin_actions(actor_ref,role,action,target_ref,request_id)
    VALUES($1,$2,'overview.read',$1,gen_random_uuid())`,[actor.id,actor.role]);
  return {start,stop,complete,funnel,newFeedback:Number(feedback.n),
    cost:{...cost,totalMicros:complete&&!cost.unknown ? cost.knownMicros : null}};
}

// Explicit feedback only. Never copy a chat transcript into an admin report.
export async function submitFeedback(db:PoolClient,userId:string,
    body:{requestId:string;text:string;confirmed:boolean},privacy:Pick<Privacy,'open'|'seal'>) {
  await participant(db,userId);
  exact(body,['requestId','text','confirmed']);
  const {requestId,text,confirmed}=body;
  if(!validId(requestId)||confirmed!==true||typeof text!=='string'||!text.trim()||text.length>3000) throw new Denied(422);
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',[requestId]);
  const ctx={ownerId:userId,recordId:requestId,field:'message' as const};
  const {rows:[prior]}=await db.query('SELECT sealed FROM comms.feedback WHERE id=$1 AND user_id=$2',[requestId,userId]);
  if(prior) {
    if(await privacy.open(ctx,prior.sealed.toString())!==text) throw new Denied(409);
    return {received:true};
  }
  const sealed=await privacy.seal(ctx,text);
  const saved=await db.query(`INSERT INTO comms.feedback(id,user_id,sealed) VALUES ($1,$2,$3)
    ON CONFLICT(id) DO NOTHING`,[requestId,userId,Buffer.from(sealed)]);
  if(!saved.rowCount) throw new Denied(409);
  await db.query(`INSERT INTO public."Outbox"(id,topic,"entityId",revision)
    VALUES(gen_random_uuid(),'feedback.received',$1,1)`,[requestId]);
  return {received:true};
}
