import {afterAll,beforeAll,expect,it} from "vitest";
import {mkdtemp} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createServer} from "node:net";
import {execFileSync} from "node:child_process";
import EmbeddedPostgres from "embedded-postgres";
import {database, schemaReady, serializable} from "../src/server/db";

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
    try { await database().$disconnect(); } finally {await pg.stop();}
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
