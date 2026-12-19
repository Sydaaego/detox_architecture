import {expect, it} from 'vitest';
import {localInstant, notification, attemptDelivery, cancel, deliver, disableChannel, schedule} from '../src/modules/notifications';
import {createServer} from 'node:net';
import {mkdtemp} from 'node:fs/promises';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import EmbeddedPostgres from 'embedded-postgres';
import {Pool} from 'pg';

it.each([
  ['2026-12-01','08:15','Asia/Yekaterinburg','2026-12-01T03:15:00.000Z'],
  ['2026-01-01','00:01','Asia/Kathmandu','2025-12-31T18:16:00.000Z'],
  ['2026-03-29','03:01','Europe/Berlin','2026-03-29T01:01:00.000Z'],
])('resolves %s %s in %s', (day,time,zone,expected) => {
  expect(localInstant(day,time,zone).toISOString()).toBe(expected);
});
it.each([
  ['2026-03-29','02:30','Europe/Berlin'],
  ['2026-10-25','02:30','Europe/Berlin'],
  ['2026-02-29','12:00','UTC'],
  ['2026-02-01','24:00','UTC'],
  ['2026-02-01','03:30','bad'],
])('rejects invalid or ambiguous %s %s in %s', (day,time,zone)=>{
  expect(()=>localInstant(day,time,zone)).toThrow('Request refused');
});
it('does not disclose content in the lock-screen payload',()=>{
  expect(notification).toEqual({title:'Хилинг',body:'Откройте приложение'});
});
it('never sends again after an uncertain attempt',async()=>{
  let sends=0;
  let lookups=0;
  const provider={
    permitted:async()=>true,
    send:async()=>{sends++; throw Error('lost response');},
    status:async()=>{lookups++; return 'delivered' as const;}
  };
  const target={channel:'push' as const,targetId:crypto.randomUUID(),eventId:crypto.randomUUID()};
  expect(await attemptDelivery(provider,target,false)).toBe('unknown');
  expect(await attemptDelivery(provider,target,true)).toBe('delivered');
  expect({sends,lookups}).toEqual({sends:1,lookups:1});
});

it('commits one delivery intent and rechecks live permission, plan and cancellation before sending',async()=>{
  const net=createServer();
  await new Promise<void>((ok,fail)=>net.on('error',fail).listen(0,'127.0.0.1',ok));
  const address=net.address();
  if (!address || typeof address==='string') throw Error('No TCP port');
  const {port}=address;
  await new Promise<void>(ok=>net.close(()=>ok()));
  const password=crypto.randomUUID();
  const databaseDir=await mkdtemp(join(tmpdir(),'hiling-notices-'));
  const server=new EmbeddedPostgres({databaseDir,port,user:'postgres',password,persistent:false,
    authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1','-k',databaseDir],
    onLog:()=>{},onError:console.error});
  await server.initialise();
  await server.start();
  const pool=new Pool({host:'127.0.0.1',user:'postgres',password,port,database:'postgres'});
  try {
    for(const dir of readdirSync('prisma/migrations').filter(x=>/^\d+_/.test(x)).sort())
      await pool.query(readFileSync('prisma/migrations/'+dir+'/migration.sql','utf8'));
    const zone=new Date().getUTCHours()<12?'Asia/Yekaterinburg':'America/New_York';
    const day=new Intl.DateTimeFormat('sv-SE',{timeZone:zone}).format(new Date());
    const userId=crypto.randomUUID(),targetId=crypto.randomUUID(),habitId=crypto.randomUUID();
    const actor={userId,zone};
    await pool.query("INSERT INTO identity.users(id,birth_date,zone) VALUES ($1,'1990-01-01',$2)",[userId,zone]);
    await pool.query(`INSERT INTO identity.beta_invites(slot,token_hash,user_id,claimed_at,expires_at)
      VALUES (1,repeat('a',64),$1,now(),now()+interval '168 hours')`,[userId]);
    await pool.query(`INSERT INTO identity.documents(purpose,version,body,digest)
      SELECT purpose,'1','sample',encode(sha256(convert_to('sample','UTF8')),'hex')
      FROM unnest(ARRAY['health','terms']) purpose`);
    await pool.query(`INSERT INTO identity.consents(user_id,signer_id,purpose,version,digest,proof_id)
      SELECT $1,$1,purpose,version,digest,gen_random_uuid() FROM identity.documents`,[userId]);
    await pool.query(`INSERT INTO comms.push_targets(id,user_id,channel,sealed,key_version,target_hash)
      VALUES ($1,$2,'push','x','1','test')`,[targetId,userId]);
    await pool.query(`WITH p AS (
      INSERT INTO health.plans(user_id,starts_on,ends_on,status)
      VALUES ($1,$2,$2,'active') RETURNING id
    ), v AS (
      INSERT INTO health.plan_versions(user_id,plan_id,revision,profile_revision,reason,status,accepted_at)
      SELECT $1,id,1,1,'test','active',now() FROM p RETURNING id
    ), item AS (
      INSERT INTO health.plan_items(user_id,version_id,weekday,position,section,sealed)
      SELECT $1,id,extract(isodow FROM $2::date),0,'lifestyle','x' FROM v RETURNING id
    ) INSERT INTO activity.habits(id,user_id,item_id,sealed) SELECT $3,$1,id,'x' FROM item`,[userId,day,habitId]);
    const client=await pool.connect();
    const enqueue=async(replaceId?:string)=>{
      const input={id:crypto.randomUUID(),habitId,targetId,day,time:'23:55',zone,replaceId};
      const {eventId}=await schedule(client,actor,input);
      expect((await schedule(client,actor,input)).eventId).toBe(eventId);
      return {id:input.id,eventId};
    };
    let sends=0;
    const provider={
      permitted:async()=>true,
      send:async()=>{sends++; return 'delivered' as const;},
      status:async()=>'unknown' as const
    };
    try {
      const first=await enqueue();
      expect(await deliver(pool,first.eventId,provider)).toBe('early');
      const moved=await enqueue(first.id);
      const cancelled=await enqueue();
      await cancel(client,actor,cancelled.id);
      const blocked=await enqueue(), oldPlan=await enqueue(), forbidden=await enqueue();
      // Advance the scheduled wall clock in this disposable database only.
      await pool.query("UPDATE activity.reminders SET local_time='00:00'");
      expect(await deliver(pool,first.eventId,provider)).toBe('cancelled');
      expect(await deliver(pool,cancelled.eventId,provider)).toBe('cancelled');
      expect(await deliver(pool,blocked.eventId,{...provider,permitted:async()=>false})).toBe('cancelled');
      await Promise.all([deliver(pool,moved.eventId,provider),deliver(pool,moved.eventId,provider)]);
      expect(sends).toBe(1);
      expect(await deliver(pool,moved.eventId,provider)).toBe('closed');
      await pool.query("UPDATE health.plan_versions SET status='archived'");
      expect(await deliver(pool,oldPlan.eventId,provider)).toBe('cancelled');
      await pool.query("UPDATE health.plan_versions SET status='active'");
      await disableChannel(client,actor,'push');
      expect(await deliver(pool,forbidden.eventId,provider)).toBe('cancelled');
      expect(sends).toBe(1);
    } finally { client.release(); }
  } finally { await pool.end(); await server.stop(); }
},30000);
