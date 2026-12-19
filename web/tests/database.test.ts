import {afterAll,beforeAll,expect,it} from "vitest";
import {readFileSync} from 'node:fs';
import {mkdtemp} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createServer} from "node:net";
import {execFileSync} from "node:child_process";
import EmbeddedPostgres from "embedded-postgres";
import {database, schemaReady, serializable} from "../src/server/db";
import {PrismaPg} from '@prisma/adapter-pg';
import {PrismaClient} from '../src/generated/prisma/client';

let pg:EmbeddedPostgres;
let running=false;
const record = () => ({id:crypto.randomUUID(),topic:"test.change",entityId:crypto.randomUUID(),revision:1});
function migrate(){
  execFileSync('node_modules/.bin/prisma',['migrate','deploy'],{stdio:'pipe'});
}
beforeAll(async () => {
  const net = createServer();
  await new Promise<void>((ok,fail) => net.on('error',fail).listen(0,'127.0.0.1',ok));
  const address = net.address();
  if (!address || typeof address === 'string') throw Error('No TCP port');
  const {port} = address;
  await new Promise<void>(ok=>net.close(()=>ok()));
  const password = crypto.randomUUID();
  const databaseDir=await mkdtemp(join(tmpdir(),'hiling-m0-'));
  pg = new EmbeddedPostgres({databaseDir,port,user:'postgres',password,persistent:false,
    authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1','-k',databaseDir],
    onLog:()=>{},onError:console.error});
  await pg.initialise();
  await pg.start();
  running=true;
  process.env.DATABASE_URL='postgresql://postgres:'+password+'@127.0.0.1:'+port+'/postgres';
},30000);
afterAll(async () => {
  if (running) {
    try { await connections().end(); await database().$disconnect(); } finally {await pg.stop();}
  }
},15000);

it('declines empty DB, migrates, replays migrations and rejects drift',async () => {
  await expect(schemaReady()).rejects.toThrow();
  migrate();
  migrate();
  expect(await schemaReady()).toBe(true);
  await database().$executeRaw`ALTER TABLE "Outbox" RENAME TO "Drift"`;
  expect(await schemaReady()).toBe(false);
  await database().$executeRaw`ALTER TABLE "Drift" RENAME TO "Outbox"`;
  expect(await schemaReady()).toBe(true);
},30000);
it('refuses a renamed required column until the write contract is restored', async () => {
  migrate();
  await database().$executeRaw`ALTER TABLE "Outbox" RENAME COLUMN "topic" TO "wrong"`;
  try {
    await expect(database().outbox.create({data:record()})).rejects.toMatchObject({code:'P2022'});
    expect(await schemaReady()).toBe(false);
  } finally {
    await database().$executeRaw`ALTER TABLE "Outbox" RENAME COLUMN "wrong" TO "topic"`;
  }
  expect(await schemaReady()).toBe(true);
  const event=record();
  await expect(database().outbox.create({data:event})).resolves.toMatchObject(event);
},30000);

it('declines read-only access and detects revoked permissions without writing a probe',async()=>{
  const db=database();
  const pass=crypto.randomUUID();
  await db.$executeRawUnsafe("CREATE ROLE limited_m0 LOGIN PASSWORD '"+pass+"'");
  await db.$executeRaw`GRANT SELECT ON "_prisma_migrations", "Outbox" TO limited_m0`;
  const url = new URL(process.env.DATABASE_URL!);
  url.username='limited_m0';
  url.password=pass;
  const runtime = new PrismaClient({adapter:new PrismaPg({connectionString:url.href})});
  const previous = await db.outbox.count();
  try {
    await expect(runtime.outbox.create({data:record()})).rejects.toThrow();
    expect(await schemaReady(runtime)).toBe(false);
    for(const command of readFileSync('../deploy/grants.sql','utf8').replaceAll('hiling_web','limited_m0').split(';')){
      if(command.trim())await db.$executeRawUnsafe(command);
    }
    expect(await schemaReady(runtime)).toBe(true);
    await db.$executeRaw`REVOKE UPDATE ON "Outbox" FROM limited_m0`;
    expect(await schemaReady(runtime)).toBe(false);
    expect(await db.outbox.count()).toBe(previous);
  } finally {await runtime.$disconnect();}
});
it.each([
  'SET TRANSACTION READ ONLY',
  'ALTER TABLE "Outbox" ALTER COLUMN "topic" TYPE varchar(59)',
  'ALTER TABLE "Outbox" ALTER COLUMN "createdAt" DROP DEFAULT',
  'ALTER TABLE "Outbox" ADD COLUMN required text NOT NULL DEFAULT $$value$$',
  'UPDATE "_prisma_migrations" SET finished_at = NULL',
  'DROP INDEX "Outbox_topic_entityId_revision_key"',
  'ALTER TABLE "Outbox" ALTER COLUMN "dispatchedAt" SET NOT NULL'
])('rejects drift in a reversible transaction: %s',async sql=>{
  await expect(database().$transaction(async tx=>{
    if(sql.includes('dispatchedAt')) await tx.outbox.updateMany({data:{dispatchedAt:new Date()}});
    await tx.$executeRawUnsafe(sql);
    expect(await schemaReady(tx)).toBe(false);
    throw Error('revert this test');
  })).rejects.toThrow('revert this test');
  expect(await schemaReady()).toBe(true);
});
it('rolls back both writes on failure', async () => {
  const event=record();
  await expect(serializable(async tx=>{
    await tx.outbox.create({data:event});
    await tx.outbox.create({data:{...event,id:crypto.randomUUID()}});
  })).rejects.toMatchObject({code:'P2002'});
  expect(await database().outbox.count({where:{entityId:event.entityId}})).toBe(0);
});

it('commits the pg-boss pointer and event together, even across a lost reply', async () => {
  const {PgBoss}=await import('pg-boss');
  const {enqueue}=await import('../src/server/db/outbox');
  const boss=new PgBoss({connectionString:process.env.DATABASE_URL!});
  await boss.start();
  try{
    const event=record();
    await boss.createQueue(event.topic);
    await expect(serializable(async tx=>{
      await enqueue(tx,boss,event);
      throw new Error('forced rollback');
    })).rejects.toThrow('forced rollback');
    expect(await boss.getJobById(event.topic,event.id)).toBeNull();
    expect(await database().outbox.count({where:{id:event.id}})).toBe(0);
    const first=await serializable(tx=>enqueue(tx,boss,event));
    const repeat=await serializable(tx=>enqueue(tx,boss,{...event,id:crypto.randomUUID()}));
    expect(first).toBe(event.id);
    expect(repeat).toBe(first);
    const jobs=await boss.fetch(event.topic,{batchSize:2});
    expect(jobs.map(job=>job.data)).toEqual([{eventId:first}]);
    expect(jobs[0]?.id).toBe(first);
  } finally {await boss.stop();}
},30000);
it('stores a repeated effect once across simultaneous connections',async () => {
  const event=record();
  const counts=await Promise.all([0,1].map(()=>database().outbox.createMany({
    data:[{...event,id:crypto.randomUUID()}],skipDuplicates:true
  })));
  expect(counts[0]!.count+counts[1]!.count).toBe(1);
});
it('retries a real serializable write conflict', async () => {
  const {id}=await database().outbox.create({data:record()});
  let attempts=0;
  await serializable(async tx=>{
    attempts++;
    await tx.outbox.findUniqueOrThrow({where:{id}});
    if(attempts===1) await database().outbox.update({where:{id},data:{revision:2}});
    await tx.outbox.update({where:{id},data:{revision:{increment:1}}});
  });
  expect(attempts).toBe(2);
  expect((await database().outbox.findUniqueOrThrow({where:{id}})).revision).toBe(3);
});

it('requires identity and the complete migration chain',async()=>{
  const db=database();
  const [present]=await db.$queryRaw<{ok:boolean}[]>`SELECT to_regclass('identity.beta_invites') IS NOT NULL AS ok`;
  expect(present?.ok).toBe(true);
  await expect(db.$transaction(async tx=>{
    await tx.$executeRaw`DELETE FROM "_prisma_migrations" WHERE migration_name='202612180001_domains'`;
    expect(await schemaReady(tx)).toBe(false);
    throw Error('revert this test');
  })).rejects.toThrow('revert this test');
});

import {administer} from '../scripts/beta.mjs';
import {connections,transaction,login,authorize,ageAt,hash,token} from '../src/modules/identity/access';

it('evaluates age by local calendar, including the instant of midnight',()=>{
  const now=new Date('2026-12-17T19:00:00Z');
  for(const years of [13,14,17,18]){
    const birth=(2026-years)+'-12-18';
    expect(ageAt(birth,'Asia/Yekaterinburg',now)).toBe(years);
    expect(ageAt(birth,'UTC',now)).toBe(years-1);
  }
  for(const birth of ['2026-02-29','2026-12-19','2026-13-01',''])expect(()=>ageAt(birth,'UTC',now)).toThrow();
  expect(()=>ageAt('2000-01-01','Wrong',now)).toThrow();
});
async function admin(command:string,id?:string){
  const db=await connections().connect();
  try{return await administer(db,command,id);}finally{db.release();}
}
it('serializes five seats, one claimant, three sessions and immediate revocation',async()=>{
  const issued=await Promise.allSettled(Array.from({length:6},()=>admin('issue')));
  expect(issued.filter(v=>v.status==='fulfilled')).toHaveLength(5);
  const invites=await admin('list');
  expect(invites).toHaveLength(5);
  const invite=invites[0].id;
  const subjects=[hash(token()),hash(token())];
  const claim=async(subject:string,id:string|null)=>transaction(db=>login(db,subject,id));
  const results=await Promise.allSettled(subjects.map(subject=>claim(subject,invite)));
  const won=results.findIndex(r=>r.status==='fulfilled');
  expect(results.filter(v=>v.status==='fulfilled')).toHaveLength(1);
  const first=(results[won] as PromiseFulfilledResult<string>).value;
  const subject=subjects[won]!;
  const read=(key:string,full=false)=>transaction(db=>authorize(db,key,full));
  const actor=await read(first);
  await expect(read(first,true)).rejects.toMatchObject({status:403});
  await claim(subject,null);
  await claim(subject,null);
  const fourth=await Promise.allSettled([claim(subject,null),claim(subject,null)]);
  expect(fourth.every(r=>r.status==='rejected')).toBe(true);
  const next=await transaction(db=>login(db,subject,null,actor.sessionId));
  await expect(read(first)).rejects.toMatchObject({status:401});
  expect((await read(next)).userId).toBe(actor.userId);
  await admin('revoke',invite);
  await expect(read(next)).rejects.toMatchObject({status:401});
  await expect(claim(subject,null)).rejects.toMatchObject({status:403});
  const second=await claim(subjects[1-won]!,invites[1].id);
  await connections().query("UPDATE identity.beta_invites SET claimed_at=now()-interval '168 hours',expires_at=now() WHERE id=$1",[invites[1].id]);
  await expect(read(second)).rejects.toMatchObject({status:401});
  for(const row of invites.slice(1))await admin('revoke',row.id);
});

import {catalog,favorite,sellerURL} from '../src/modules/shop';
it('isolates shop favorites, suppresses stale offers and withdraws old product revisions',async()=>{
  const {rows:[a,b]}=await connections().query("INSERT INTO identity.users(status) VALUES ('pending'),('pending') RETURNING id");
  const add=async(revision:number)=>connections().query(`INSERT INTO catalog.products(label,category,source,source_key,revision,provenance,license,reviewed_at,withdrawn_at)
    VALUES ('Синтетический товар','test','test','p7',$1,'test','test',now(),CASE WHEN $1=1 THEN NULL ELSE now() END) RETURNING id`,[revision]);
  const id=(await add(1)).rows[0].id;
  for(let i=0;i<2;i++)await transaction(db=>favorite(db,a.id,id,true));
  const read=async(user:string)=>(await transaction(db=>catalog(db,user))).products;
  expect(await read(a.id)).toMatchObject([{id,favorite:true,offers:[]}]);
  expect(await read(b.id)).toMatchObject([{id,favorite:false,offers:[]}]);
  await add(2);
  expect(await read(a.id)).toEqual([]);
  await expect(transaction(db=>favorite(db,a.id,id,true))).rejects.toMatchObject({status:404});
  expect(sellerURL('ozon','https://www.ozon.ru/product/a-123/')).toBeTruthy();
  for(const url of ['https://ozon.ru.evil.invalid/product/a-123/','https://ozon.ru/?q=abc','http://ozon.ru/product/1','javascript:alert(1)']){
    expect(sellerURL('ozon',url)).toBeNull();
  }
});
