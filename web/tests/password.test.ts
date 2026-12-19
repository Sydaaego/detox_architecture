import {randomBytes,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,readFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import {Pool} from 'pg';
import {afterAll,beforeAll,beforeEach,expect,it,vi} from 'vitest';
import {administer} from '../scripts/beta.mjs';
import {authorize,connections,token,transaction} from '../src/modules/identity/access';
import {passwordLogin} from '../src/modules/identity/password';

import {pilotServices} from '../src/server/privacy/pilot';

let pg:EmbeddedPostgres,admin:Pool;
let started=false,configured=false;
const {privacy,pilot:secret}=pilotServices(randomBytes(32),'http://127.0.0.1:45832');
const account={email:'pilot@example.test',password:randomUUID()};
const registration={...account,name:'Ветер'};
const sign=(body:unknown,ip='127.0.0.1')=>passwordLogin(body,ip,secret,privacy);
const owner=(session:string)=>transaction(db=>authorize(db,session,true,true));
async function issue(){
  const db=await admin.connect();
  try{return (await administer(db,'issue',undefined)).token as string;}
  finally{db.release();}
}

beforeAll(async()=>{
  const server=createServer().listen(0,'127.0.0.1');
  await once(server,'listening');
  const address=server.address();
  if(!address||typeof address==='string')throw Error('Missing local port');
  const {port}=address;
  await new Promise<void>(resolve=>server.close(()=>resolve()));
  const password=randomUUID(),runtime=randomUUID();
  const databaseDir=await mkdtemp(join(tmpdir(),'hiling-pw-'));
  pg=new EmbeddedPostgres({databaseDir,port,user:'postgres',password,persistent:false,
    authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1','-k',databaseDir],
    onLog:()=>{},onError:()=>{}});
  await pg.initialise();
  await pg.start();
  started=true;
  const target='@127.0.0.1:'+port+'/postgres';
  const databaseURL='postgresql://postgres:'+password+target;
  admin=new Pool({connectionString:databaseURL});
  execFileSync('node_modules/.bin/prisma',['migrate','deploy'],{stdio:'pipe',env:{...process.env,DATABASE_URL:databaseURL}});
  await admin.query("CREATE ROLE hiling_web LOGIN PASSWORD '"+runtime+"'");
  await admin.query(await readFile('../deploy/grants.sql','utf8'));
  const pilot=await readFile('../ops/pilot/account.sql','utf8');
  await admin.query(pilot);
  await admin.query(pilot);
  vi.stubEnv('DATABASE_URL','postgresql://hiling_web:'+runtime+target);
  configured=true;
},30000);

afterAll(async()=>{
  try{
    if(configured)await connections().end();
    await admin?.end();
  }finally{
    vi.unstubAllEnvs();
    if(started)await pg.stop();
  }
},15000);

beforeEach(async()=>{
  await admin.query('TRUNCATE identity.users,identity.beta_invites,identity.quota CASCADE');
});

it('redeems once, reopens the same isolated account and never creates consent',async()=>{
  const invite=await issue();
  const first=await sign({...registration,invite});
  const actor=await owner(first);
  await expect(transaction(db=>authorize(db,first))).rejects.toMatchObject({status:403});
  expect((await admin.query('SELECT * FROM identity.consents')).rowCount).toBe(0);
  const next=await sign({...account,email:'  PILOT@Example.test '});
  expect(next).not.toBe(first);
  expect((await owner(next)).userId).toBe(actor.userId);
  const {rows:[membership]}=await admin.query("SELECT expires_at-claimed_at=interval '168 hours' AS weekly FROM identity.beta_invites");
  expect(membership.weekly).toBe(true);
  await expect(sign({...registration,invite})).rejects.toMatchObject({status:403});
  await expect(sign({...account,password:randomUUID()})).rejects.toMatchObject({status:403});
  await expect(passwordLogin(account,'127.0.0.1',randomBytes(32),privacy)).rejects.toMatchObject({status:403});
  await expect(sign({...account,email:'unknown@example.test'})).rejects.toMatchObject({status:403});
  expect((await admin.query('SELECT * FROM identity.sessions')).rowCount).toBe(2);
});

it('does not rebind an alias or disclose the supplied credentials in the stored columns',async()=>{
  const a=await sign({...registration,invite:await issue()});
  const invite=await issue();
  await expect(sign({...registration,invite,password:randomUUID()})).rejects.toMatchObject({status:403});
  const b=await sign({...registration,email:'other@example.test',invite});
  expect((await owner(a)).userId).not.toBe((await owner(b)).userId);
  const {rows}=await admin.query('SELECT * FROM identity.logins JOIN pilot.passwords USING(user_id)');
  expect(rows).toHaveLength(2);
  expect(rows[0].salt).not.toEqual(rows[1].salt);
  expect(rows[0].verifier).not.toEqual(rows[1].verifier);
  const saved=JSON.stringify([rows,(await admin.query('SELECT * FROM identity.quota')).rows]);
  for(const field of [account.email,account.password,invite,'127.0.0.1'])expect(saved).not.toContain(field);
  await expect(connections().query('DELETE FROM pilot.passwords')).rejects.toMatchObject({code:'42501'});
  await expect(connections().query('UPDATE pilot.passwords SET salt=salt')).rejects.toMatchObject({code:'42501'});
});

it('reserves an invitation for one account even with two simultaneous registrations',async()=>{
  const invite=await issue();
  const results=await Promise.allSettled([sign({...registration,invite}),sign({...registration,email:'b@example.test',invite})]);
  expect(results.filter(x=>x.status==='fulfilled')).toHaveLength(1);
  expect(results.find(x=>x.status==='rejected')?.reason).toMatchObject({status:403});
  expect((await admin.query('SELECT * FROM pilot.passwords')).rowCount).toBe(1);
});

it('allows just one registration per alias and leaves the other invitation usable',async()=>{
  const first=await issue(),second=await issue();
  const results=await Promise.allSettled([sign({...registration,invite:first}),
    sign({...registration,email:account.email.toUpperCase(),invite:second,password:randomUUID()})]);
  expect(results.filter(x=>x.status==='fulfilled')).toHaveLength(1);
  expect(results.find(x=>x.status==='rejected')?.reason).toMatchObject({status:403});
  const remaining=results[0]?.status==='rejected'?first:second;
  await owner(await sign({...registration,email:'next@example.test',invite:remaining}));
  expect((await admin.query('SELECT * FROM pilot.passwords')).rowCount).toBe(2);
});

it('caps concurrent sessions and enforces the membership deadline on every request',async()=>{
  const key=await sign({...registration,invite:await issue()});
  await sign(account);
  await sign(account);
  await expect(sign(account)).rejects.toMatchObject({status:409});
  await admin.query("UPDATE identity.beta_invites SET issued_at=now()-interval '10 days',"+
    "claimed_at=now()-interval '8 days',expires_at=now()-interval '1 day'");
  await expect(owner(key)).rejects.toMatchObject({status:401});
  await expect(sign(account)).rejects.toMatchObject({status:403});
});

it('rolls back user, session and invitation on failed password persistence',async()=>{
  const invite=await issue();
  await admin.query('ALTER TABLE pilot.passwords ADD CONSTRAINT block_write CHECK(false)');
  try{await expect(sign({...registration,invite})).rejects.toMatchObject({code:'23514'});}
  finally{await admin.query('ALTER TABLE pilot.passwords DROP CONSTRAINT block_write');}
  expect((await admin.query('SELECT * FROM identity.users')).rowCount).toBe(0);
  expect((await admin.query('SELECT * FROM identity.sessions')).rowCount).toBe(0);
  expect((await admin.query('SELECT * FROM identity.beta_invites WHERE claimed_at IS NULL')).rowCount).toBe(1);
  await owner(await sign({...registration,invite}));
});

it('rejects unknown and expired invitations and closes revoked access immediately',async()=>{
  await expect(sign({...registration,invite:token()})).rejects.toMatchObject({status:403});
  const invite=await issue();
  await admin.query("UPDATE identity.beta_invites SET issued_at=now()-interval '2 weeks',claim_before=now()-interval '1 day'");
  await expect(sign({...registration,invite})).rejects.toMatchObject({status:403});
  const key=await sign({...registration,invite:await issue()});
  await admin.query('UPDATE identity.beta_invites SET revoked_at=now() WHERE claimed_at IS NOT NULL');
  await expect(owner(key)).rejects.toMatchObject({status:401});
  await expect(sign(account)).rejects.toMatchObject({status:403});
});

it('limits attempts across addresses and recovers when the window expires',async()=>{
  await sign({...registration,invite:await issue()});
  for(let i=1;i<=7;i++)await expect(sign({...account,password:randomUUID()},'127.0.0.'+i)).rejects.toMatchObject({status:403});
  await expect(sign(account)).rejects.toMatchObject({status:429});
  await admin.query("UPDATE identity.quota SET started_at=now()-interval '6 minutes'");
  await owner(await sign(account));
});

it('validates exact fields and Unicode lengths before database writes',async()=>{
  for(const invalid of [null,[],{...account,role:'admin'},{...registration,invite:''},{...registration,invite:null},
    ...['','@','a@b','a..b@test.io','x@example..org','a'.repeat(65)+'@test.ru'].map(email=>({...account,email})),
    ...[null,1,'🐱'.repeat(14),' '.repeat(15),'x'.repeat(129),'x'.repeat(15)+'\ud800'].map(password=>({...account,password}))]){
    await expect(sign(invalid)).rejects.toMatchObject({status:422});
  }
  await expect(passwordLogin(account,'',secret,privacy)).rejects.toMatchObject({status:503});
  await expect(passwordLogin(account,'localhost',randomBytes(31),privacy)).rejects.toMatchObject({status:503});
  expect((await admin.query('SELECT * FROM identity.quota')).rowCount).toBe(0);
  for(const n of [15,128])await owner(await sign({name:'Я',email:n+'@test.ru',password:'🐱'.repeat(n),invite:await issue()}));
});

it('requires a single-line name only for registration and binds the trimmed name to its owner',async()=>{
  const invite=await issue();
  await expect(sign({...account,invite})).rejects.toMatchObject({status:422});
  for(const name of [null,1,'','  ','\nЯ','Я\r','Я\tЯ','Я\u2028Я','Я\u2029Я','A\u202eB','\ud800','🐱'.repeat(41)])
    await expect(sign({...account,invite,name})).rejects.toMatchObject({status:422});
  const name='Я'.repeat(39)+'🐱';
  const actor=await owner(await sign({...account,invite,name:'  '+name+'  '}));
  const {rows:[row]}=await admin.query('SELECT sealed_name FROM pilot.passwords WHERE user_id=$1',[actor.userId]);
  expect(row.sealed_name).not.toContain(name);
  const ctx={ownerId:actor.userId,recordId:actor.userId,field:'name' as const};
  await expect(privacy.open(ctx,row.sealed_name)).resolves.toBe(name);
  await expect(privacy.open({...ctx,ownerId:randomUUID()},row.sealed_name)).rejects.toThrow();
  await expect(sign({...account,name:'Подмена'})).rejects.toMatchObject({status:422});
  await admin.query('UPDATE pilot.passwords SET sealed_name=NULL');
  expect((await owner(await sign(account))).userId).toBe(actor.userId);
});

it('preserves the invitation when name encryption fails',async()=>{
  const invite=await issue();
  const seal=vi.spyOn(privacy,'seal').mockRejectedValueOnce(Error('test interruption'));
  try{await expect(sign({...registration,invite})).rejects.toThrow('test interruption');}
  finally{seal.mockRestore();}
  expect((await admin.query('SELECT * FROM identity.users')).rowCount).toBe(0);
  await owner(await sign({...registration,invite}));
});
