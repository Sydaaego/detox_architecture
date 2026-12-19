import {createCipheriv,createDecipheriv,createHash,randomBytes,randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {Privacy} from '../../server/privacy';
import {Denied,uuid} from '../identity/access';
import {readLabUpload} from './upload';

type Actor={userId:string};
type Vault=Pick<Privacy,'seal'|'open'>;
type Upload=Awaited<ReturnType<typeof readLabUpload>>;
const validated=new WeakMap<Upload,Buffer>();
const hash=(scope:string,file:Upload)=>createHash('sha256').update(scope).update(file.mime).update(file.bytes).digest();
const context=(ownerId:string,recordId:string)=>({ownerId,recordId,field:'labResult' as const});
const binding=(owner:string,id:string,mime:string)=>Buffer.from(JSON.stringify(['pilot/labs/v1',owner,id,mime]));

export async function readPilotLab(req:Request){
  const file=await readLabUpload(req);
  validated.set(file,hash('',file));
  return file;
}

// Run only in the same transaction that authorized the pilot and locked the owner.
export async function listPilotLabs(db:PoolClient,{userId}:Actor){
  const {rows}=await db.query('SELECT id,mime,octet_length(payload)-28 AS size,created_at AS "createdAt" '+
    'FROM pilot.lab_files WHERE user_id=$1 ORDER BY created_at DESC,id',[userId]);
  return {files:rows};
}

export async function openPilotLab(db:PoolClient,{userId}:Actor,id:string,privacy:Vault){
  if(!uuid.test(id))throw new Denied(422);
  const {rows:[row]}=await db.query('SELECT id,mime,wrapped,payload,digest FROM pilot.lab_files WHERE user_id=$1 AND id=$2',[userId,id]);
  if(!row)throw new Denied(404);
  let key:Buffer|undefined,bytes:Buffer|undefined;
  try{
    key=Buffer.from(await privacy.open(context(userId,row.id),row.wrapped),'base64');
    const data:Buffer=row.payload;
    const decrypt=createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
    decrypt.setAAD(binding(userId,row.id,row.mime));
    decrypt.setAuthTag(data.subarray(12,28));
    bytes=decrypt.update(data.subarray(28));
    decrypt.final();
    if(!hash(userId,{mime:row.mime,bytes}).equals(row.digest))throw new Denied(503);
    return {mime:row.mime as string,bytes};
  }catch{bytes?.fill(0);throw new Denied(503);}
  finally{key?.fill(0);}
}

export async function storePilotLab(db:PoolClient,actor:Actor,file:Upload,privacy:Vault){
  const {userId}=actor;
  if(!validated.get(file)?.equals(hash('',file)))throw new Denied(422);
  const {mime}=file;
  const digest=hash(userId,file);
  const {rows}=await db.query('SELECT slot,id,digest=$2 AS duplicate FROM pilot.lab_files WHERE user_id=$1',[userId,digest]);
  const prior=rows.find(row=>row.duplicate);
  if(prior){
    const checked=await openPilotLab(db,actor,prior.id,privacy);
    checked.bytes.fill(0);
    return {...await listPilotLabs(db,actor),duplicate:true};
  }
  const slot=[1,2,3,4,5].find(i=>rows.every(row=>row.slot!==i));
  if(!slot)throw new Denied(409);
  if(!validated.get(file)?.equals(hash('',file))||mime!==file.mime)throw new Denied(422);
  const id=randomUUID(),key=randomBytes(32),nonce=randomBytes(12);
  try{
    const cipher=createCipheriv('aes-256-gcm',key,nonce);
    cipher.setAAD(binding(userId,id,mime));
    const encrypted=cipher.update(file.bytes);
    cipher.final();
    const payload=Buffer.concat([nonce,cipher.getAuthTag(),encrypted]);
    const wrapped=await privacy.seal(context(userId,id),key.toString('base64'));
    await db.query('INSERT INTO pilot.lab_files (id,user_id,slot,mime,digest,wrapped,payload) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [id,userId,slot,mime,digest,wrapped,payload]);
    return {...await listPilotLabs(db,actor),duplicate:false};
  }finally{key.fill(0);}
}

export async function deletePilotLab(db:PoolClient,actor:Actor,id:string){
  if(!uuid.test(id))throw new Denied(422);
  const result=await db.query('DELETE FROM pilot.lab_files WHERE user_id=$1 AND id=$2',[actor.userId,id]);
  if(!result.rowCount)throw new Denied(404);
  return listPilotLabs(db,actor);
}
