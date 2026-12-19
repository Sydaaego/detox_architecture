import {createHmac,randomInt,randomUUID,timingSafeEqual} from 'node:crypto';
import type {PoolClient} from 'pg';
import {authorize,connections,Denied,hash,login,transaction,uuid} from './access';

export type Delivery={
  secret:Buffer;
  contact:(phone:string)=>string;
  captcha:(proof:string)=>Promise<boolean>;
  send:(phone:string,code:string)=>Promise<void>;
};
type Fields=Record<string,unknown>;
export function keys(body:Fields,...allowed:string[]){
  if(Object.keys(body).some(k=>!allowed.includes(k)))throw new Denied(422);
}
function mac(channel:Delivery,data:string){
  if(channel.secret.length<32)throw new Denied(503);
  return createHmac('sha256',channel.secret).update(data).digest('hex');
}
async function quota(db:PoolClient,key:string,limit:number,seconds:number){
  const res=await db.query(`INSERT INTO identity.quota(bucket,used) VALUES ($1,1)
    ON CONFLICT(bucket) DO UPDATE SET
      used=CASE WHEN quota.started_at<=now()-make_interval(secs=>$2) THEN 1 ELSE quota.used+1 END,
      started_at=CASE WHEN quota.started_at<=now()-make_interval(secs=>$2) THEN now() ELSE quota.started_at END
    WHERE quota.started_at<=now()-make_interval(secs=>$2) OR quota.used<$3 RETURNING used`,[key,seconds,limit]);
  if(!res.rowCount)throw new Denied(429);
}
export async function challenge(channel:Delivery,client:string,ip:string,session:string,body:Fields){
  keys(body,'phone','captcha','invite','purpose','digest');
  const {phone,captcha,invite,purpose,digest}=body;
  if(!ip||typeof phone!=='string'||!/^\+[1-9]\d{7,14}$/.test(phone)||typeof captcha!=='string'||
    !captcha||!['login','health','terms','marketing'].includes(String(purpose))||typeof purpose!=='string'||
    (purpose==='login'?digest!==undefined:typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest)||invite!==undefined)||
    (invite!==undefined&&(typeof invite!=='string'||!/^[a-zA-Z0-9_-]{43}$/.test(invite))))throw new Denied(422);
  if(!await channel.captcha(captcha))throw new Denied(403);
  const subject=channel.contact(phone);
  const id=randomUUID();
  const code=randomInt(1000000).toString().padStart(6,'0');
  await transaction(async db=>{
    const binding=hash(client);
    await quota(db,'global',30,3600);
    await quota(db,mac(channel,'address:'+ip),15,3600);
    await quota(db,'client:'+binding,8,3600);
    await quota(db,'number:'+subject,5,3600);
    await quota(db,'retry:'+subject,1,60);
    let intent=purpose;
    let inviteId=null;
    if(invite){
      const result=await db.query('SELECT id FROM identity.beta_invites WHERE token_hash=$1 AND revoked_at IS NULL AND claimed_at IS NULL AND claim_before>now()',[hash(invite)]);
      if(!result.rowCount)throw new Denied(403);
      inviteId=result.rows[0].id;
    }else if(purpose==='login'){
      const linked=await db.query(`SELECT 1 FROM identity.logins l JOIN identity.beta_invites b USING(user_id)
        WHERE l.provider='phone' AND l.subject_hash=$1 AND l.revoked_at IS NULL AND b.revoked_at IS NULL AND b.expires_at>now()`,[subject]);
      if(!linked.rowCount)return;
    }else{
      const actor=await authorize(db,session,false);
      const doc=await db.query(`SELECT 1 FROM identity.documents d,identity.logins l WHERE d.purpose=$1
        AND d.digest=$2 AND d.published_at<=now() AND l.user_id=$3 AND l.provider='phone' AND l.revoked_at IS NULL AND l.subject_hash=$4`,
      [purpose,digest,actor.userId,subject]);
      if(!doc.rowCount||actor.age===null||actor.age<18)throw new Denied(403);
      intent=[purpose,digest,actor.sessionId].join('.');
    }
    await db.query('UPDATE identity.otp SET consumed_at=now() WHERE (client_hash=$1 OR contact_hash=$2) AND consumed_at IS NULL',[binding,subject]);
    await db.query(`INSERT INTO identity.otp(id,client_hash,contact_hash,purpose,code_hash,invite_id,expires_at)
      VALUES ($1,$2,$3,$4,$5,$6,now()+interval '5 minutes')`,[id,binding,subject,intent,mac(channel,id+':'+code),inviteId]);
  });
  const queued=await connections().query('SELECT 1 FROM identity.otp WHERE id=$1 AND consumed_at IS NULL',[id]);
  if(queued.rowCount){
    await channel.send(phone,code);
    await connections().query('UPDATE identity.otp SET delivered=true WHERE id=$1',[id]);
  }
  return {id,expiresIn:300,retryIn:60};
}

export async function verify(channel:Delivery,client:string,session:string,body:Fields,sign:boolean){
  keys(body,'id','code',...(sign?['purpose','digest']:['replace']));
  const {id,code,purpose,digest,replace}=body;
  if(typeof id!=='string'||!uuid.test(id)||typeof code!=='string'||!/^\d{6}$/.test(code)||
    (replace!==undefined&&(typeof replace!=='string'||!uuid.test(replace))))throw new Denied(422);
  const outcome=await transaction(async db=>{
    const actor=sign?await authorize(db,session,false):null;
    if(actor&&(typeof purpose!=='string'||!['terms','health','marketing'].includes(purpose)||typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest)))throw new Denied(422);
    const intent=actor?[purpose,digest,actor.sessionId].join('.'):'login';
    const {rows:[proof]}=await db.query(`UPDATE identity.otp SET attempts=attempts+1 WHERE id=$1
      AND client_hash=$2 AND purpose=$3 AND consumed_at IS NULL AND delivered AND attempts<5
      AND expires_at>clock_timestamp() RETURNING code_hash,contact_hash,invite_id`,[id,hash(client),intent]);
    if(!proof||!timingSafeEqual(Buffer.from(proof.code_hash),Buffer.from(mac(channel,id+':'+code))))return null;
    await db.query('UPDATE identity.otp SET consumed_at=now() WHERE id=$1',[id]);
    if(!actor)return {session:await login(db,proof.contact_hash,proof.invite_id,replace)};
    if(actor.age===null||actor.age<18)throw new Denied(403);
    const signed=await db.query(`INSERT INTO identity.consents(user_id,signer_id,proof_id,purpose,version,digest)
      SELECT $1,$1,$2,purpose,version,digest FROM identity.documents WHERE purpose=$3 AND digest=$4
      AND published_at<=now() RETURNING id,purpose,version`,[actor.userId,id,purpose,digest]);
    if(!signed.rowCount)throw new Denied(409);
    await db.query(`UPDATE identity.users SET status='active' WHERE id=$1 AND status='pending'
      AND (SELECT count(DISTINCT purpose) FROM identity.documents d JOIN identity.consents c USING(purpose,version,digest)
      WHERE c.user_id=$1 AND c.signer_id=$1 AND c.revoked_at IS NULL AND d.published_at<=now() AND purpose IN ('health','terms'))=2`,[actor.userId]);
    return {consent:signed.rows[0]};
  });
  if(!outcome)throw new Denied(403);
  return outcome;
}
