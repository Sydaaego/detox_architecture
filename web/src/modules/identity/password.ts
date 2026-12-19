import {argon2,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {Denied,hash,login,transaction} from './access';
import {keys} from './proof';
import type {Privacy} from '../../server/privacy';

// An unverified, case-insensitive pilot alias. Never use as a recovery channel.
function alias(value:unknown){
  if(typeof value!=='string')throw new Denied(422);
  const email=value.trim();
  const [name,domain,...extra]=email.split('@');
  if(email.length>254||!name||name.length>64||!domain||extra.length||
    !/^[a-zA-Z0-9.!#$%&'*+/=?^_{|}~-]+$/.test(name)||name.startsWith('.')||
    name.endsWith('.')||name.includes('..')||!domain.includes('.')||
    domain.split('.').some(s=>!/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(s)))throw new Denied(422);
  return email.toLowerCase();
}

function derive(message:string,nonce:Buffer,secret:Buffer,subject:string){
  return new Promise<Buffer>((resolve,reject)=>{
    argon2('argon2id',{message,nonce,secret,associatedData:subject,
      memory:32768,passes:3,parallelism:1,tagLength:32},
    (error,result)=>error?reject(error):resolve(result));
  });
}

// Commit quotas separately so rejected passwords and transaction rollbacks count.
async function throttle(subject:string,address:string){
  await transaction(async db=>{
    for(const [bucket,limit] of [['pilot:all',80],['pilot:ip:'+address,40],['pilot:alias:'+subject,8]]){
      const changed=await db.query(
        "INSERT INTO identity.quota(bucket,used) VALUES ($1,1) ON CONFLICT(bucket) DO UPDATE SET "+
        "used=CASE WHEN quota.started_at<=now()-interval '5 minutes' THEN 1 ELSE quota.used+1 END, "+
        "started_at=CASE WHEN quota.started_at<=now()-interval '5 minutes' THEN now() ELSE quota.started_at END "+
        "WHERE quota.used<$2 OR quota.started_at<=now()-interval '5 minutes'",[bucket,limit]);
      if(!changed.rowCount)throw new Denied(429);
    }
  });
}

export function displayName(value:unknown){
  if(typeof value!=='string'||/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value))throw new Denied(422);
  const name=value.trim();
  if(!name||Array.from(name).length>40)throw new Denied(422);
  return name;
}

export async function passwordLogin(body:unknown,ip:string,secret:Buffer,privacy:Privacy):Promise<string>{
  if(!ip||!Buffer.isBuffer(secret)||secret.length<32)throw new Denied(503);
  if(!body||typeof body!=='object'||Array.isArray(body))throw new Denied(422);
  const fields=body as Record<string,unknown>;
  const {password,invite}=fields;
  keys(fields,'email','password','invite',...(invite===undefined?[]:['name']));
  const name=invite===undefined?null:displayName(fields.name);
  if(typeof password!=='string'||!password.trim()||Array.from(password).length<15||
    Array.from(password).length>128||/\p{Surrogate}/u.test(password)||
    (invite!==undefined&&(typeof invite!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(invite))))throw new Denied(422);

  const mac=(value:string)=>createHmac('sha256',secret).update(value).digest();
  const subject=mac('pilot:email:'+alias(fields.email)).toString('hex');
  await throttle(subject,mac('pilot:address:'+ip).toString('hex'));
  return transaction(async db=>{
    // Same lock as login(). Two registrations for an alias cannot rebind it.
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',[subject]);
    const {rows:[account]}=await db.query(
      "SELECT p.salt,p.verifier FROM identity.logins l LEFT JOIN pilot.passwords p USING(user_id) "+
      "WHERE l.provider='email' AND l.subject_hash=$1",[subject]);
    // Do the same expensive work for unknown aliases and rejected registrations.
    const salt=account?.salt??randomBytes(16);
    const digest=await derive(password,salt,mac('pilot:pepper'),subject);
    if(!invite||name===null){
      if(!account?.verifier||!timingSafeEqual(account.verifier,digest))throw new Denied(403);
      return login(db,subject,null,undefined,'email');
    }
    const {rows:[ticket]}=await db.query('SELECT id FROM identity.beta_invites WHERE token_hash=$1',[hash(invite)]);
    if(account||!ticket)throw new Denied(403);
    const session=await login(db,subject,ticket.id,undefined,'email');
    const {rows:[owner]}=await db.query(
      "SELECT user_id FROM identity.logins WHERE provider='email' AND subject_hash=$1 AND revoked_at IS NULL",[subject]);
    if(!owner)throw new Denied(503);
    const sealed=await privacy.seal({ownerId:owner.user_id,recordId:owner.user_id,field:'name'},name);
    await db.query("INSERT INTO pilot.passwords(user_id,salt,verifier,sealed_name) VALUES($1,$2,$3,$4)",
      [owner.user_id,salt,digest,sealed]);
    return session;
  });
}
