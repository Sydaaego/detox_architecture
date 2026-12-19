// Run from the repository root. This test never uses a provisioned DB or network provider.
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {administer} from '../web/scripts/beta.mjs';

const require=createRequire(new URL('../web/package.json',import.meta.url));
const {Client}=require('pg');
const loader=require('jiti').createJiti(import.meta.url);
const {default:EmbeddedPostgres}=await import(require.resolve('embedded-postgres'));
const {api}=await loader.import('../web/src/server/api.ts');
const {token,hash,connections}=await loader.import('../web/src/modules/identity/access.ts');
const net=createServer().listen(0,'127.0.0.1');
await once(net,'listening');
const port=net.address().port;
await new Promise(r=>net.close(r));
const databaseDir=await mkdtemp(join(tmpdir(),'hiling-access-'));
const password=token();
const server=new EmbeddedPostgres({databaseDir,port,user:'postgres',password,persistent:false,
  authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1','-k',databaseDir],onLog:()=>{}});
await server.initialise();
await server.start();
const db=new Client({user:'postgres',password,host:'127.0.0.1',database:'postgres',port});
try{
  await db.connect();
  execFileSync('node_modules/.bin/prisma',['migrate','deploy'],{cwd:'web',env:{...process.env,
    DATABASE_URL:'postgresql://postgres:'+password+'@127.0.0.1:'+port+'/postgres'}});
  const pass=token();
  await db.query("CREATE ROLE hiling_web LOGIN PASSWORD '"+pass+"'");
  await db.query(await readFile('deploy/grants.sql','utf8'));
  process.env.DATABASE_URL='postgresql://hiling_web:'+pass+'@127.0.0.1:'+port+'/postgres';
  const origin='https://synthetic.invalid';
  const invite=await administer(db,'issue');
  const flow=token(),phone='+12025550123';
  let code,calls=0,sid='';
  const services={origin,ip:'127.0.0.1',delivery:{
    secret:randomBytes(32),captcha:async proof=>proof==='valid',contact:hash,
    async send(p,c){assert.equal(p,phone);calls++;code=c;}
  }};
  function call(method,path,body,browser=flow,source=origin){
    const headers={'Content-Type':'application/json','Origin':source,'X-CSRF-Token':browser,
      Cookie:'__Host-flow='+browser+'; __Host-hiling='+sid};
    return api(new Request(origin+'/api/v1'+path,{method,headers,body:JSON.stringify(body)}),services);
  }
  const input={phone,captcha:'valid',purpose:'login',invite:invite.token};
  const begin=async()=>{
    const r=await call('POST','/auth/challenges',input);
    assert.equal(r.status,200);
    return {id:(await r.json()).id,code};
  };
  const advance=()=>db.query("UPDATE identity.quota SET started_at=now()-interval '61 seconds' WHERE bucket LIKE 'retry:%'");
  assert.equal((await call('POST','/auth/challenges',input,flow,'https://different.invalid')).status,403);
  assert.equal((await call('POST','/auth/challenges',{...input,captcha:'invalid'})).status,403);
  assert.equal((await call('POST','/auth/challenges',{...input,userId:token()})).status,422);
  assert.equal(calls,0);
  const old=await begin();
  assert.equal((await call('POST','/auth/challenges',input,token())).status,429);
  assert.equal(calls,1);
  await db.query("UPDATE identity.otp SET expires_at=now()-interval '1 second'");
  assert.equal((await call('POST','/auth/verify',old)).status,403);
  await advance();
  const locked=await begin();
  const wrong={...locked,code:locked.code==='111111'?'222222':'111111'};
  for(let n=0;n<5;n++)assert.equal((await call('POST','/auth/verify',wrong)).status,403);
  assert.equal((await call('POST','/auth/verify',locked)).status,403);
  await advance();
  const proof=await begin();
  assert.equal((await call('POST','/auth/verify',proof,token())).status,403);
  assert.equal((await call('POST','/consents',proof)).status,401);
  const results=await Promise.all([0,1].map(()=>call('POST','/auth/verify',proof)));
  assert.deepEqual(results.map(r=>r.status).sort(),[200,403]);
  const cookie=results.find(r=>r.ok).headers.get('set-cookie');
  for(const attr of ['Secure','HttpOnly','SameSite=Strict','Path=/'])assert.ok(cookie.includes(attr));
  sid=cookie.split(';')[0].split('=')[1];
  assert.equal((await call('GET','/sessions')).status,200);
  assert.equal((await call('GET','/interview')).status,403);
  assert.equal((await call('PUT','/onboarding/birth',{birth:'2000-01-01',zone:'UTC',revision:1,userId:token()})).status,422);
  assert.equal((await call('PUT','/onboarding/birth',{birth:'2000-01-01',zone:'UTC',revision:1})).status,200);
  assert.equal((await call('GET','/interview')).status,403);
  delete input.invite;
  for(let i=0;i<2;i++){await advance();await begin();}
  await advance();
  assert.equal((await call('POST','/auth/challenges',input,token())).status,429);
  assert.equal(calls,5);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM identity.sessions')).rows[0].n,1);
  await administer(db,'revoke',invite.id);
  assert.equal((await call('GET','/sessions')).status,401);
  assert.equal((await call('GET','/plan')).status,401);
  console.log('PASS I01 race 200/403, expiry, 5 wrong attempts, I02 cross-device retry and 5/hour, I06 unknown owner 422, I08 origin, revoke 401');
}finally{
  if(process.env.DATABASE_URL?.includes('@127.0.0.1:'+port+'/'))await connections().end();
  await db.end();await server.stop();
}
