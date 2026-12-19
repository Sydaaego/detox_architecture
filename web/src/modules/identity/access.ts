import {createHash,randomBytes} from 'node:crypto';
import {Pool, type PoolClient} from 'pg';

export const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
export const token=()=>randomBytes(32).toString('base64url');
export const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export class Denied extends Error {
  status:number;
  constructor(status:number){super('Request refused');this.status=status;}
}
let pool:Pool|undefined;
export function connections(){
  if(!process.env.DATABASE_URL)throw new Denied(503);
  return pool??=new Pool({connectionString:process.env.DATABASE_URL,max:5,
    connectionTimeoutMillis:1500,statement_timeout:2500,idle_in_transaction_session_timeout:5000});
}
export async function transaction<T>(fn:(db:PoolClient)=>Promise<T>){
  const db=await connections().connect();
  try{
    await db.query('BEGIN');
    const result=await fn(db);
    await db.query('COMMIT');
    return result;
  }catch(error){await db.query('ROLLBACK');throw error;}
  finally{db.release();}
}

export function ageAt(birth:string,zone:string,now=new Date()){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(birth)||!(zone==='UTC'||Intl.supportedValuesOf('timeZone').includes(zone))) throw new Denied(422);
  const date=new Date(birth+'T00:00:00Z');
  if(!Number.isFinite(date.valueOf())||date.toISOString().slice(0,10)!==birth)throw new Denied(422);
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:zone}).format(now);
  if(today<birth)throw new Denied(422);
  return Number(today.slice(0,4))-Number(birth.slice(0,4))-Number(today.slice(5)<birth.slice(5));
}

// Called only inside the same transaction as the verified one-time proof.
export async function login(db:PoolClient,subject:string,inviteId:string|null,replace?:string,provider:'phone'|'email'='phone'){
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',[subject]);
  const login=(await db.query("SELECT user_id,revoked_at FROM identity.logins WHERE provider=$2 AND subject_hash=$1",[subject,provider])).rows[0];
  if(login?.revoked_at)throw new Denied(403);
  let user=login?.user_id as string|undefined;
  if(inviteId){
    const invitation=await db.query(`SELECT id FROM identity.beta_invites WHERE id=$1 AND user_id IS NULL
      AND revoked_at IS NULL AND claim_before>clock_timestamp() FOR UPDATE`,[inviteId]);
    if(!invitation.rowCount)throw new Denied(403);
    if(!user){
      user=(await db.query(provider==='email'
        // This is the fixed adult character of the isolated educational pilot.
        ? "INSERT INTO identity.users(birth_date,status,zone) VALUES ('1998-06-11','active','Asia/Yekaterinburg') RETURNING id"
        : 'INSERT INTO identity.users DEFAULT VALUES RETURNING id')).rows[0].id;
      await db.query("INSERT INTO identity.logins(user_id,provider,subject_hash) VALUES ($1,$3,$2)",[user,subject,provider]);
    }
    const previous=await db.query('SELECT id FROM identity.beta_invites WHERE user_id=$1 AND revoked_at IS NULL',[user]);
    if(previous.rowCount)throw new Denied(409);
    await db.query(`UPDATE identity.beta_invites SET user_id=$2,claimed_at=now(),
        expires_at=now()+interval '168 hours' WHERE id=$1`,[inviteId,user]);
  }
  if(!user)throw new Denied(403);
  const member=await db.query(`SELECT b.expires_at FROM identity.beta_invites b JOIN identity.users u ON b.user_id=u.id
    WHERE b.user_id=$1 AND b.revoked_at IS NULL AND b.expires_at>clock_timestamp()
    AND u.role='participant' AND u.status IN ('pending','active') FOR UPDATE OF b,u`,[user]);
  if(!member.rowCount)throw new Denied(403);
  await db.query(`UPDATE identity.sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL
    AND (expires_at<=now() OR last_seen<=now()-interval '30 minutes')`,[user]);
  if(replace){
    const removed=await db.query('UPDATE identity.sessions SET revoked_at=now() WHERE user_id=$1 AND id=$2 AND revoked_at IS NULL',[user,replace]);
    if(!removed.rowCount)throw new Denied(409);
  }
  const key=token();
  const added=await db.query(`INSERT INTO identity.sessions(user_id,slot,token_hash,expires_at)
    SELECT $1,s,$2,least($3::timestamptz,now()+interval '24 hours') FROM generate_series(1,3) s
    WHERE NOT EXISTS (SELECT FROM identity.sessions WHERE user_id=$1 AND slot=s AND revoked_at IS NULL)
    ORDER BY s LIMIT 1 RETURNING id`,[user,hash(key),member.rows[0].expires_at]);
  if(!added.rowCount)throw new Denied(409);
  return key;
}

export async function authorize(db:PoolClient,key:string,privateData=true,pilot=false){
  if(!/^[A-Za-z0-9_-]{43}$/.test(key))throw new Denied(401);
  const {rows:[owner]}=await db.query(`SELECT u.id,u.birth_date::text AS birth,u.zone,u.revision,s.id AS session
    FROM identity.beta_invites b JOIN identity.users u ON u.id=b.user_id JOIN identity.sessions s ON s.user_id=u.id
    WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
    AND s.last_seen>clock_timestamp()-interval '30 minutes' AND s.created_at>=b.claimed_at
    AND u.role='participant' AND u.status IN ('pending','active')
    AND b.revoked_at IS NULL AND b.expires_at>clock_timestamp() FOR UPDATE OF b,u,s`,[hash(key)]);
  if(!owner)throw new Denied(401);
  await db.query('UPDATE identity.sessions SET last_seen=now() WHERE id=$1',[owner.session]);
  const age=owner.birth?ageAt(owner.birth,owner.zone):null;
  // No guardian verification process has been approved.
  if(pilot){
    const account=await db.query(`SELECT 1 FROM pilot.passwords p JOIN identity.logins l USING(user_id)
      JOIN identity.users u ON u.id=p.user_id WHERE p.user_id=$1 AND l.provider='email'
      AND l.revoked_at IS NULL AND u.status='active'`,[owner.id]);
    if(!account.rowCount||age===null||age<18)throw new Denied(403);
  }else if(privateData){
    if(age===null||age<18)throw new Denied(403);
    const valid=await db.query(`SELECT DISTINCT d.purpose FROM identity.documents d JOIN identity.consents c
      USING(purpose,version,digest) WHERE c.user_id=$1 AND c.signer_id=$1 AND c.revoked_at IS NULL
      AND d.purpose IN ('terms','health') AND d.published_at<=now()`,[owner.id]);
    if(valid.rowCount!==2)throw new Denied(403);
  }
  return {userId:owner.id as string,sessionId:owner.session as string,age,revision:owner.revision as number,zone:owner.zone as string|null};
}
