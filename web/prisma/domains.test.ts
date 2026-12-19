import {readFileSync, readdirSync} from 'node:fs';
import {expect, it} from 'vitest';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {execFileSync} from 'node:child_process';
import EmbeddedPostgres from 'embedded-postgres';
import {Pool} from 'pg';
import {check} from '../src/modules/tracker';

// Keep the architecture and the deployed SQL independent of the Prisma model list.
const architecture = readFileSync('../ARCHITECTURE.md', 'utf8').split('### 2.4.')[1]!.split('Итого 44')[0]!;
const expected = [...architecture.matchAll(/^\*\*(\w+)\*\*[^\n]*\n((?:\|.*\n)+)/gm)]
  .flatMap(([, schema, table]) => [...table!.matchAll(/^\| `(\w+)` \|/gm)].map(([,name]) => schema+'.'+name));

it('covers every domain of §2.4 without counting Outbox or technical records', () => {
  expect(new Set(expected).size).toBe(44);
  const actual = readdirSync('prisma/migrations').filter(x => x.endsWith('_domains'))
    .flatMap(x => [...readFileSync('prisma/migrations/'+x+'/migration.sql', 'utf8')
      .matchAll(/CREATE TABLE "(\w+)"\."(\w+)"/g)].map(([,s,t]) => s+'.'+t))
    .filter(name => name !== 'health._PackageBiomarkers'); // generated many-to-many join
  expect(actual.sort()).toEqual(expected.sort());
});

it('upgrades a populated M0 database, checks ownership and rejects cross-owner writes', async () => {
  const net = createServer();
  await new Promise<void>((ok, fail) => net.on('error', fail).listen(0, '127.0.0.1', ok));
  const address = net.address();
  if (!address || typeof address === 'string') throw Error('No TCP port');
  const {port} = address;
  await new Promise<void>(ok => net.close(() => ok()));
  const password = crypto.randomUUID();
  const databaseDir = await mkdtemp(join(tmpdir(), 'hiling-m1-'));
  const server = new EmbeddedPostgres({
    databaseDir, port, user: 'postgres', password, persistent: false, authMethod: 'scram-sha-256',
    postgresFlags: ['-h', '127.0.0.1', '-k', databaseDir], onLog: () => {}, onError: console.error
  });
  await server.initialise();
  await server.start();
  try {
    const db = server.getPgClient('postgres', '127.0.0.1');
    await db.connect();
    try {
      const first = '202612170001_foundation';
      await db.query(readFileSync('prisma/migrations/'+first+'/migration.sql', 'utf8'));
      await db.query(`INSERT INTO public."Outbox" (id, topic, "entityId", revision)
                      VALUES (gen_random_uuid(), 'preserved', gen_random_uuid(), 1)`);
      const env = {...process.env, DATABASE_URL: 'postgresql://postgres:'+password+'@127.0.0.1:'+port+'/postgres'};
      const migrate = (...args:string[]) => execFileSync('node_modules/.bin/prisma', ['migrate', ...args], {env, stdio: 'pipe'});
      // Only for this disposable fixture. Never resolve a failed migration on a live DB.
      migrate('resolve', '--applied', first);
      migrate('deploy');
      migrate('deploy');
      expect((await db.query('SELECT topic FROM public."Outbox"')).rows).toEqual([{topic: 'preserved'}]);
      const rows = await db.query(`SELECT n.nspname||'.'||c.relname AS name,
        c.relowner=n.nspowner AND pg_get_userbyid(c.relowner)=current_user AS owned,
        EXISTS(SELECT FROM pg_index i WHERE i.indrelid=c.oid AND i.indisprimary) AS pk
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE c.relkind='r' AND n.nspname||'.'||c.relname=ANY($1)`, [expected]);
      expect(rows.rows).toHaveLength(44);
      expect(rows.rows.every(r => r.owned && r.pk)).toBe(true);
      const [a,b] = (await db.query("INSERT INTO identity.users(zone) VALUES ('UTC'),('UTC') RETURNING id")).rows;
      const {rows:[habit]} = await db.query(`WITH p AS (
        INSERT INTO health.plans(user_id,starts_on,ends_on,status)
        VALUES ($1,'2024-01-01','2024-01-31','active') RETURNING id
      ), v AS (
        INSERT INTO health.plan_versions(user_id,plan_id,revision,profile_revision,reason,status,accepted_at)
        SELECT $1,id,1,1,'test','active','2024-01-01' FROM p RETURNING id
      ), item AS (
        INSERT INTO health.plan_items(user_id,version_id,weekday,position,section,sealed)
        SELECT $1,id,1,0,'lifestyle','x' FROM v RETURNING id
      ) INSERT INTO activity.habits(user_id,item_id,sealed,target)
        SELECT $1,id,'x',3 FROM item RETURNING id`,[a.id]);
      await expect(db.query(`INSERT INTO activity.habits(user_id,item_id,sealed)
        SELECT $1,item_id,'x' FROM activity.habits WHERE id=$2`,[b.id,habit.id])).rejects.toMatchObject({code:'23503'});
      await db.query('CREATE ROLE hiling_web NOLOGIN');
      await db.query(readFileSync('../deploy/grants.sql','utf8'));
      const pool = new Pool({connectionString:env.DATABASE_URL,max:2});
      const body = {zone:'UTC',occurredAt:'2024-01-01T22:00:00Z',revision:0,count:2};
      const key = crypto.randomUUID();
      const run = async (id:string,k:string,event:typeof body) => {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          await client.query('SET LOCAL ROLE hiling_web');
          const result = await check(client,{userId:id,zone:'UTC'},habit.id,k,event);
          await client.query('COMMIT');
          return result;
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally { client.release(); }
      };
      try {
        const [first,repeat] = await Promise.all([run(a.id,key,body),run(a.id,key,body)]);
        expect(first).toMatchObject({count:2,target:3,revision:1,localDay:'2024-01-01'});
        expect(repeat).toEqual(first);
        await expect(run(b.id,key,body)).rejects.toMatchObject({status:404});
        await expect(run(a.id,key,{...body,count:1})).rejects.toMatchObject({status:409});
        await expect(run(a.id,crypto.randomUUID(),body)).rejects.toMatchObject({status:409});
        const changes = await Promise.allSettled([1,1].map(count=>
          run(a.id,crypto.randomUUID(),{...body,count,revision:1})));
        expect(changes.filter(x=>x.status==='fulfilled')).toHaveLength(1);
        expect(await run(a.id,key,body)).toEqual(first);
        expect((await db.query('SELECT value::int,revision FROM activity.habit_checks')).rows)
          .toEqual([{value:1,revision:2}]);
        expect((await db.query(`SELECT FROM public."Outbox" WHERE topic='habit.checked'`)).rowCount).toBe(2);
        const complete = {...body,count:3,revision:2};
        expect((await run(a.id,crypto.randomUUID(),complete)).streak).toBe(1);
        const next = {...body,count:3,occurredAt:'2024-01-08T00:00:00Z'};
        expect((await run(a.id,crypto.randomUUID(),next)).streak).toBe(2);
        const skipped = {...next,occurredAt:'2024-01-22T00:00:00Z'};
        expect((await run(a.id,crypto.randomUUID(),skipped)).streak).toBe(1);
        await expect(run(a.id,crypto.randomUUID(),{...next,occurredAt:'2024-02-05T00:00:00Z'}))
          .rejects.toMatchObject({status:409});
        await db.query("UPDATE health.plan_versions SET status='archived'");
        await expect(run(a.id,key,body)).rejects.toMatchObject({status:409});
      } finally { await pool.end(); }
      const session = (slot:number) => db.query(`INSERT INTO identity.sessions(user_id,token_hash,expires_at,slot)
        VALUES ($1,gen_random_uuid()::text,now()+interval '1 hour',$2)`,[a.id,slot]);
      for (const slot of [1,2,3]) await session(slot);
      await expect(session(4)).rejects.toMatchObject({code:'23514'});
      await expect(session(1)).rejects.toMatchObject({code:'23505'});
      await db.query('UPDATE identity.sessions SET revoked_at=now() WHERE slot=1');
      await session(1);
      await db.query(`INSERT INTO identity.consents(user_id,signer_id,proof_id,purpose,version,digest)
                      VALUES ($1,$1,gen_random_uuid(),'terms','1','test')`,[a.id]);
      await expect(db.query("UPDATE identity.consents SET version='2'")).rejects.toMatchObject({code:'23514'});
      await db.query('UPDATE identity.consents SET revoked_at=now()');
      await expect(db.query('UPDATE identity.consents SET revoked_at=NULL')).rejects.toMatchObject({code:'23514'});
      await db.query("INSERT INTO audit.events(event_type,source,event_key) VALUES('entered','direct',gen_random_uuid())");
      for (const sql of ['DELETE FROM audit.events', 'TRUNCATE audit.events', "UPDATE audit.events SET source='x'"]) {
        await expect(db.query(sql)).rejects.toMatchObject({code:'42501'});
      }
    } finally { await db.end(); }
  } finally { await server.stop(); }
}, 60000);
