import {randomBytes,randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {Privacy} from '../../server/privacy';
import {ageAt,Denied,hash,uuid} from '../identity/access';
import {keys} from '../identity/proof';
import {readCurrent} from '../interview';

type Link={id:string; trainer_id:string; member_id:string};
type Fields=Record<string,unknown>;
const validTime=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
function text(value:unknown,limit:number){
  if(typeof value!=='string'||!value.trim()||value.length>limit||/[\p{Cf}\p{Cs}]/u.test(value))throw new Denied(422);
  return value.trim();
}
const context=(ownerId:string,recordId:string,field:'message'|'plan'|'name')=>({ownerId,recordId,field});

async function account(db:PoolClient,id:string){
  const {rows:[row]}=await db.query(`SELECT u.birth_date::text AS birth,u.zone,p.sealed_name
    FROM identity.users u JOIN pilot.passwords p ON p.user_id=u.id
    JOIN identity.beta_invites b ON b.user_id=u.id JOIN identity.logins l ON l.user_id=u.id
    WHERE u.id=$1 AND u.status='active' AND u.role='participant'
    AND l.provider='email' AND l.revoked_at IS NULL AND b.revoked_at IS NULL
    AND b.expires_at>clock_timestamp()`,[id]);
  if(!row?.birth||!row.zone)return null;
  const age=ageAt(row.birth,row.zone);
  return age<18?null:{userId:id,age,zone:row.zone,name:row.sealed_name};
}

// Read only the aggregate. Never send answers, conditions or raw check records to a trainer.
async function schedule(db:PoolClient,member:NonNullable<Awaited<ReturnType<typeof account>>>,privacy:Privacy){
  const view=await readCurrent(db,member,privacy);
  if(!view.confirmed||!view.versionId)return {status:'draft',active:null};
  if(view.unresolved.length||view.eligibility.movement!=='eligible'||view.eligibility.nutrition!=='eligible')
    return {status:'review',active:null};
  const {rows:[plan]}=await db.query(`SELECT v.id,p.starts_on::text AS start,p.ends_on::text AS finish,
    (clock_timestamp() AT TIME ZONE $3)::date::text AS today
    FROM health.plan_versions v JOIN health.plans p ON p.id=v.plan_id AND p.user_id=v.user_id
    WHERE v.user_id=$1 AND v.profile_revision=$2 AND v.status='active' AND p.status='active'
    AND v.accepted_at IS NOT NULL AND v.reason='self-checkin' AND v.author_id=$1 AND v.analysis_id IS NULL
    AND (clock_timestamp() AT TIME ZONE $3)::date BETWEEN p.starts_on AND p.ends_on`,
    [member.userId,view.revision,member.zone]);
  if(!plan)return {status:'ready',active:null};
  const {rows}=await db.query(`SELECT DISTINCT local_day::text AS day FROM activity.habit_checks
    WHERE version_id=$1 AND user_id=$2 AND value>=1 AND cancelled_at IS NULL`,[plan.id,member.userId]);
  return {status:'active',active:{...plan,done:rows.map(r=>r.day)}};
}

async function change(db:PoolClient,actor:string,link:Link,body:Fields,base:string|null,privacy:Privacy){
  const {op,id}=body,coach=actor===link.trainer_id;
  if(op==='revoke'&&!coach){
    keys(body,'op','link');
    await db.query('UPDATE pilot.trainer_links SET revoked_at=now() WHERE id=$1',[link.id]);
    return {revoked:true};
  }
  if(typeof id!=='string'||!uuid.test(id))throw new Denied(422);
  if(op==='message'){
    keys(body,'op','link','id','message');
    const message=text(body.message,800);
    const ctx=context(link.member_id,id,'message');
    const existing=(await db.query('SELECT sealed FROM pilot.trainer_messages WHERE id=$1 AND link_id=$2 AND author_id=$3',
      [id,link.id,actor])).rows[0];
    if(existing){
      if(await privacy.open(ctx,existing.sealed)!==message)throw new Denied(409);
      return {sent:true};
    }
    const result=await db.query(`INSERT INTO pilot.trainer_messages(id,link_id,author_id,sealed)
      VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,[id,link.id,actor,await privacy.seal(ctx,message)]);
    if(!result.rowCount)throw new Denied(409);
    return {sent:true};
  }
  if(!base||body.base!==base)throw new Denied(409);
  if(op==='propose'&&coach){
    keys(body,'op','link','id','base','time','reason');
    const time=text(body.time,5),reason=text(body.reason,180);
    if(!validTime.test(time))throw new Denied(422);
    const sealed=await privacy.seal(context(link.member_id,id,'plan'),JSON.stringify({time,reason}));
    await db.query("UPDATE pilot.trainer_proposals SET state='superseded' WHERE link_id=$1 AND state='pending' AND base_id<>$2",[link.id,base]);
    const created=await db.query(`INSERT INTO pilot.trainer_proposals(id,link_id,base_id,sealed)
      VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,[id,link.id,base,sealed]);
    if(!created.rowCount)throw new Denied(409);
    return {sent:true};
  }
  if((op==='accept'||op==='reject')&&!coach){
    keys(body,'op','link','id','base');
    const result=await db.query(`UPDATE pilot.trainer_proposals SET state=$4
      WHERE link_id=$1 AND id=$2 AND base_id=$3 AND state='pending'`,
      [link.id,id,base,op==='accept'?'accepted':'rejected']);
    if(!result.rowCount)throw new Denied(409);
    return {saved:true};
  }
  throw new Denied(403);
}

// Requires authorize(db, session, true, true) in the same transaction. Local synthetic pilot only.
export async function trainer(db:PoolClient,actor:string,privacy:Privacy,body?:Fields){
  const coach=Boolean((await db.query('SELECT 1 FROM pilot.trainer_roles WHERE user_id=$1',[actor])).rowCount);
  if(body?.op==='invite'&&coach){
    keys(body,'op');
    const code=randomBytes(18).toString('base64url');
    await db.query("INSERT INTO pilot.trainer_codes(digest,trainer_id,expires_at) VALUES($1,$2,now()+interval '1 day')",[hash(code),actor]);
    return {code};
  }
  if(body?.op==='join'&&!coach){
    keys(body,'op','code');
    const {rows:[ticket]}=await db.query(`UPDATE pilot.trainer_codes SET used_at=now()
      WHERE digest=$1 AND expires_at>clock_timestamp() AND used_at IS NULL AND trainer_id<>$2 RETURNING trainer_id`,
      [hash(text(body.code,24)),actor]);
    if(!ticket||!await account(db,ticket.trainer_id))throw new Denied(404);
    const result=await db.query('INSERT INTO pilot.trainer_links(trainer_id,member_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
      [ticket.trainer_id,actor]);
    if(!result.rowCount)throw new Denied(409);
    return {connected:true};
  }
  if(body&&(typeof body.link!=='string'||!uuid.test(body.link)))throw new Denied(422);
  const {rows}=await db.query<Link>(`SELECT id,trainer_id,member_id FROM pilot.trainer_links
    WHERE revoked_at IS NULL AND ($2::uuid IS NULL OR id=$2)
    AND (($3 AND trainer_id=$1) OR (NOT $3 AND member_id=$1)) ORDER BY id FOR UPDATE`,[actor,body?.link??null,coach]);
  const entries=[];
  for(const link of rows){
    const member=await account(db,link.member_id);
    const trainer=await account(db,link.trainer_id);
    if(!member||!trainer)continue;
    const peer=coach?member:trainer;
    const plan=await schedule(db,member,privacy);
    if(body)return change(db,actor,link,body,plan.active?.id??null,privacy);
    const {rows:messages}=await db.query(`SELECT id,sealed,author_id=$2 AS mine FROM pilot.trainer_messages
      WHERE link_id=$1 ORDER BY created_at DESC,id LIMIT 100`,[link.id,actor]);
    const {rows:history}=await db.query(`SELECT id,sealed,state FROM pilot.trainer_proposals
      WHERE link_id=$1 AND base_id=$2 ORDER BY created_at DESC,id`,[link.id,plan.active?.id??null]);
    entries.push({id:link.id,name:await privacy.open(context(peer.userId,peer.userId,'name'),peer.name),...plan,
      messages:await Promise.all(messages.reverse().map(async row=>({mine:row.mine,
        text:await privacy.open(context(member.userId,row.id,'message'),row.sealed)}))),
      history:await Promise.all(history.map(async row=>{
        const {time,reason}=JSON.parse(await privacy.open(context(member.userId,row.id,'plan'),row.sealed));
        if(!validTime.test(time))throw new Denied(503);
        return {id:row.id,state:row.state,time,reason};
      }))});
  }
  if(body)throw new Denied(404);
  return {coach,entries};
}
