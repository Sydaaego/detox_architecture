// Run from web/. This database is dedicated to educational profiles.
import {createHash,createHmac,hkdfSync,randomBytes} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,existsSync,lstatSync,readdirSync,cpSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {execFileSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import {Client} from 'pg';
import EmbeddedPostgres from 'embedded-postgres';
import {administer} from './beta.mjs';

process.umask(0o077);
const [,,operation,arg]=process.argv;
const dir=resolve(process.env.HILING_STATE||'');
const base=Number(process.env.HILING_PORT||45832);
const origin=process.env.HILING_ORIGIN||'http://127.0.0.1:'+base;
if(origin!=='http://127.0.0.1:'+base&&origin!=='https://129.101.114.225')throw Error('Invalid origin');
const file=join(dir,'seed'), cluster=join(dir,'pg');
const creating=operation==='init';
const read=path=>readFileSync(path,'utf8');
if(!process.env.HILING_STATE||!Number.isInteger(base)||base<1024||base>65534||!process.getuid())
  throw Error('Use an unprivileged user, HILING_STATE and a local port');
if(creating)mkdirSync(dir,{recursive:true,mode:0o700});
function privatePath(path,folder=false){
  const stat=lstatSync(path);
  if(stat.uid!==process.getuid()||(stat.mode&0o077)||!(folder?stat.isDirectory():stat.isFile()))
    throw Error('Private pilot storage required');
}
privatePath(dir,true);
if(creating){
  if(readdirSync(dir).length)throw Error('Pilot already exists. Refusing to overwrite.');
  writeFileSync(file,randomBytes(32),{flag:'wx',mode:0o600});
}else{
  privatePath(cluster,true);
  if(read(join(cluster,'PG_VERSION')).trim()!=='18')throw Error('Expected PostgreSQL 18');
}
privatePath(file);
const seed=readFileSync(file);
if(seed.length!==32)throw Error('Invalid seed');
const derive=purpose=>Buffer.from(hkdfSync('sha256',seed,'pilot/storage/v1',purpose,32)).toString('hex');
const password=derive('operator'),role=derive('web'),key=derive('privacy');
const fingerprint=createHash('sha256').update(key).digest('hex');
const url=(user,pass)=>'postgresql://'+user+':'+pass+'@127.0.0.1:'+(base+1)+'/postgres';
const operator=url('postgres',password);
const db=new Client({connectionString:operator,connectionTimeoutMillis:3000});
const pg=new EmbeddedPostgres({databaseDir:cluster,port:base+1,user:'postgres',password,persistent:true,
  authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1','-k','','-c','shared_buffers=32MB','-c','max_connections=30'],
  onLog:()=>{},onError:()=>{}});
async function migrate(){
  for(const sql of ['account','preferences','chat','labs','favorites','sleep','trainer'])await db.query(read('../ops/pilot/'+sql+'.sql'));
}
function polza(){
  const path=process.env.HILING_POLZA_FILE;
  if(!path)return {};
  privatePath(path);
  const [key,model]=read(path).trim().split(/\r?\n/);
  if(!key||!model)throw Error('Missing configuration');
  return {POLZA_API_KEY:key,POLZA_MODEL:model};
}
let started=false,connected=false,child;
async function connect(){
  await db.connect();connected=true;
  if(!creating){
    const {rows}=await db.query('SELECT fingerprint FROM pilot.installation');
    if(rows.length!==1||rows[0].fingerprint!==fingerprint)throw Error('Pilot storage mismatch');
  }
}
try{
  if(creating||operation==='serve'){
    if(creating)await pg.initialise();
    await pg.start();started=true;
    if(creating){
      execFileSync('node_modules/.bin/prisma',['migrate','deploy'],{env:{...process.env,DATABASE_URL:operator},stdio:'ignore'});
      await connect();
      await db.query("CREATE ROLE hiling_web LOGIN PASSWORD '"+role+"'");
      await db.query(read('../deploy/grants.sql'));await migrate();
      await db.query('CREATE TABLE pilot.installation(fingerprint text PRIMARY KEY)');
      await db.query('INSERT INTO pilot.installation VALUES ($1)',[fingerprint]);
      console.log('Pilot initialized');
    }else{
      await connect();
      await migrate();
      await db.end();connected=false;
      child=spawn(process.execPath,['.next/standalone/server.js'],{stdio:'inherit',env:{
        ...polza(),PATH:process.env.PATH,HOME:process.env.HOME,NEXT_TELEMETRY_DISABLED:'1',
        HOSTNAME:'127.0.0.1',PORT:String(base),HILING_BUILD:'pilot-week-1',
        HILING_ORIGIN:origin,HILING_PILOT_KEY:key,DATABASE_URL:url('hiling_web',role)
      }});
      // embedded-postgres handles shutdown signals for PostgreSQL.
      for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>child.kill('SIGTERM'));
      process.on('message',message=>{if(message==='stop')child.kill('SIGTERM');});
      const [code,signal]=await once(child,'exit');
      if(process.connected)process.disconnect();
      if(code!==0&&!(child.killed&&(signal==='SIGTERM'||code===143)))throw Error('Next stopped');
    }
  }else if(operation==='backup'){
    if(!arg||existsSync(arg)||existsSync(join(cluster,'postmaster.pid')))throw Error('Stop service and use a new backup path');
    cpSync(dir,resolve(arg),{recursive:true,force:false,errorOnExist:true});
    console.log('Cold copy created. Protect like the original.');
  }else if(operation==='connect-trainer'){
    if(origin!=='https://129.101.114.225'&&!origin.startsWith('http://127.0.0.1:'))throw Error('Educational database only');
    const [trainerEmail,memberEmail]=[arg,process.argv[4]];
    if(!trainerEmail||!memberEmail||trainerEmail.trim().toLowerCase()===memberEmail.trim().toLowerCase())throw Error('Use two different pilot accounts');
    await connect();
    const id=async email=>{
      const subject=createHmac('sha256',Buffer.from(hkdfSync('sha256',Buffer.from(key,'hex'),'hiling/pilot/v1','login',32))).update('pilot:email:'+email.trim().toLowerCase()).digest('hex');
      const {rows:[account]}=await db.query('SELECT p.user_id FROM pilot.passwords p JOIN identity.logins l USING(user_id) '+
        "JOIN identity.beta_invites b USING(user_id) WHERE l.provider='email' AND l.subject_hash=$1 AND l.revoked_at IS NULL "+
        'AND b.revoked_at IS NULL AND b.expires_at>now()',[subject]);
      if(!account)throw Error('Active pilot account required');
      return account.user_id;
    };
    const [trainer,member]=[await id(trainerEmail),await id(memberEmail)];
    await db.query('BEGIN');
    try{
      await db.query('INSERT INTO pilot.trainer_roles(user_id) VALUES ($1) ON CONFLICT DO NOTHING',[trainer]);
      const {rows:[existing]}=await db.query('SELECT trainer_id FROM pilot.trainer_links WHERE member_id=$1 AND revoked_at IS NULL FOR UPDATE',[member]);
      if(existing&&existing.trainer_id!==trainer)throw Error('Revoke the existing trainer before connecting another');
      if(!existing)await db.query('INSERT INTO pilot.trainer_links(trainer_id,member_id) VALUES ($1,$2)',[trainer,member]);
      await db.query('COMMIT');
      console.log('Educational trainer connected');
    }catch(error){await db.query('ROLLBACK');throw error;}
  }else if(['issue','list','revoke'].includes(operation)){
    await connect();
    if(operation==='issue'){
      if(!arg||existsSync(arg))throw Error('Choose a new private file');
      privatePath(resolve(arg,'..'),true);
      const ticket=await administer(db,'issue');
      try{
        const link=origin+'/beta#invite='+ticket.token;
        writeFileSync(arg,'<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer">'+
          '<title>Хилинг · Неделя</title><p><a href="'+link+'">Создать аккаунт по приглашению</a></p>'+
          '<p><a href="'+origin+'/beta">Войти повторно</a></p><p>Учебный профиль. Используйте вымышленные ответы.</p>',
          {mode:0o600,flag:'wx'});
        console.log('Issued',ticket.id,'claim by',ticket.claim_before.toISOString());
      }catch(error){await administer(db,'revoke',ticket.id);throw error;}
    }else console.log(await administer(db,operation,arg));
  }else throw Error('Unknown operation');
}catch(error){
  console.error('Pilot operation failed:',error?.code||error?.name||'database unavailable');
  process.exitCode=1;
}finally{
  if(connected)await db.end();
  if(started)await pg.stop();
}
