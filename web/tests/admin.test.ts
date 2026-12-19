import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import { Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Privacy } from '../src/server/privacy';

let pg: EmbeddedPostgres;
let pool: Pool;
let started = false;
beforeAll(async () => {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Missing local port');
  const { port } = address;
  await new Promise<void>(resolve => server.close(() => resolve()));
  const password = randomUUID();
  const databaseDir = await mkdtemp(join(tmpdir(), 'hiling-admin-'));
  pg = new EmbeddedPostgres({ databaseDir, port, user: 'postgres', password, persistent: false,
    authMethod: 'scram-sha-256', postgresFlags: ['-h', '127.0.0.1', '-k', databaseDir],
    onLog: () => {}, onError: () => {} });
  await pg.initialise();
  await pg.start();
  started = true;
  pool = new Pool({ host: '127.0.0.1', port, user: 'postgres', password, database: 'postgres' });
  for (const migration of (await readdir('prisma/migrations')).filter(f => /^\d+_/.test(f)).sort()) {
    await pool.query(await readFile(join('prisma/migrations', migration, 'migration.sql'), 'utf8'));
  }
}, 30000);

afterAll(async () => {
  try { await pool?.end(); } finally { if (started) await pg.stop(); }
}, 15000);

async function transaction<T>(fn: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const result = await fn(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally { db.release(); }
}

// Test-only KMS peer. Exercise real envelope encryption through both modules.
const keys = new Map<string, Buffer>();
const privacy = new Privacy({
  keyId: 'local', indexes: [{ version: 'test', key: randomBytes(32) }],
  kms: {
    async generate(keyId) {
      const ciphertext = randomBytes(48).toString('base64');
      const key = randomBytes(32);
      keys.set(ciphertext, Buffer.from(key));
      return { key, wrapped: { keyId, versionId: 'one', ciphertext } };
    },
    async decrypt(wrapped) { return Buffer.from(keys.get(wrapped.ciphertext)!); }
  }
});
import { hash,token } from '../src/modules/identity/access';
import { overview, changePrice, recordStage, submitFeedback } from '../src/modules/admin';

async function user(role='participant') {
  const id=randomUUID(), key=token();
  await pool.query("INSERT INTO identity.users(id,status,role) VALUES($1,'active',$2)",[id,role]);
  await pool.query(`INSERT INTO identity.sessions(user_id,token_hash,expires_at,slot)
    VALUES($1,$2,now()+interval '30 minutes',1)`,[id,hash(key)]);
  return {id,key};
}

it('O01 current session role and explicit grant are both mandatory, chat cannot be selected', async()=>{
  for(const role of ['trainer','guardian','editor','participant']){
    const actor=await user(role);
    await expect(transaction(db=>overview(db,actor.key,7))).rejects.toMatchObject({status:403});
  }
  const admin=await user('admin');
  await expect(transaction(db=>overview(db,admin.key,'messages' as unknown as number))).rejects.toMatchObject({status:422});
  await pool.query('UPDATE identity.sessions SET revoked_at=now() WHERE user_id=$1',[admin.id]);
  await expect(transaction(db=>overview(db,admin.key,7))).rejects.toMatchObject({status:401});
});

it('O01 a price is versioned only by an authorized editor and audit is atomic',async()=>{
  const editor=await user('editor'), participant=await user();
  const [{lab,pkg,price}]=(await pool.query('SELECT gen_random_uuid() lab,gen_random_uuid() pkg,gen_random_uuid() price')).rows;
  await pool.query(`INSERT INTO catalog.labs(id,label,source,source_key,revision,provenance,license,reviewed_at)
    VALUES ($1,'Test','synthetic','lab',1,'test','test',now())`,[lab]);
  await pool.query(`INSERT INTO catalog.lab_packages(id,lab_id,label,source,source_key,revision,provenance,license,reviewed_at)
    VALUES ($1,$2,'Test','synthetic','pkg',1,'test','test',now())`,[pkg,lab]);
  await pool.query(`INSERT INTO catalog.lab_prices(id,package_id,amount_minor,valid_from,source,source_key,revision,provenance,license,reviewed_at)
    VALUES ($1,$2,10000,now()-interval '1 day','synthetic','price',1,'test','test',now())`,[price,pkg]);
  const command={priceId:price,revision:1,rubles:230,requestId:randomUUID()};
  const update=(body=command,key=editor.key,allow=true)=>transaction(db=>changePrice(db,key,body,
    allow ? new Map([[editor.id,new Set<string>([pkg])]]) : new Map()));
  await expect(update(command,participant.key)).rejects.toMatchObject({status:403});
  await expect(update(command,editor.key,false)).rejects.toMatchObject({status:403});
  await expect(update({...command,rubles:-1})).rejects.toMatchObject({status:422});
  await pool.query('ALTER TABLE audit.admin_actions ADD CONSTRAINT block_write CHECK(false)');
  await expect(update()).rejects.toMatchObject({code:'23514'});
  await pool.query('ALTER TABLE audit.admin_actions DROP CONSTRAINT block_write');
  const result=await update();
  expect(await update()).toEqual(result);
  expect(result).toMatchObject({revision:2,rubles:230});
  await expect(update({...command,rubles:250})).rejects.toMatchObject({status:409});
  await expect(update({...command,requestId:randomUUID()})).rejects.toMatchObject({status:409});
  const actions=await pool.query('SELECT actor_ref,role,target_ref,action FROM audit.admin_actions');
  expect(actions.rows).toEqual([{actor_ref:editor.id,role:'editor',target_ref:result.priceId,action:'lab.price.changed'}]);
  const prices=await pool.query('SELECT amount_minor,valid_until IS NULL AS current FROM catalog.lab_prices ORDER BY revision');
  expect(prices.rows).toEqual([{amount_minor:'10000',current:false},{amount_minor:'23000',current:true}]);
  await pool.query("UPDATE identity.users SET role='participant' WHERE id=$1",[editor.id]);
  await expect(update()).rejects.toMatchObject({status:403});
});

it('O02 counts each participant once, omits private data and preserves incompleteness',async()=>{
  const admin=await user('admin'), participant=await user();
  const event={eventKey:randomUUID(),stage:'arrival' as const,source:'trainer' as const};
  const add=(e:Parameters<typeof recordStage>[2])=>transaction(db=>recordStage(db,participant.id,e));
  await Promise.all([add(event),add(event)]);
  await add({...event,eventKey:randomUUID()});
  await expect(add({...event,stage:'profile'})).rejects.toMatchObject({status:409});
  await add({...event,eventKey:randomUUID(),stage:'profile'});
  await pool.query(`INSERT INTO billing.ai_usage(user_id,request_id,provider,model,cost_micros,input_tokens,output_tokens,confirmed_at)
    VALUES($1,gen_random_uuid(),'test','test',120,5,8,now()), ($1,gen_random_uuid(),'test','test',NULL,NULL,NULL,NULL)`,[participant.id]);
  const requestId=randomUUID();
  const feedback=(text:string)=>transaction(db=>submitFeedback(db,participant.id,{requestId,text,confirmed:true},privacy));
  await Promise.all([feedback('Тестовый отзыв'),feedback('Тестовый отзыв')]);
  await expect(feedback('Другой текст')).rejects.toMatchObject({status:409});
  const report=await transaction(db=>overview(db,admin.key,7));
  expect(report.funnel.trainer).toEqual({arrival:1,profile:1,plan:0,checked:0});
  expect(report.complete).toBe(false);
  expect(report.cost).toEqual({requests:2,unknown:1,knownMicros:'120',totalMicros:null});
  expect(report.newFeedback).toBe(1);
  const audit=await pool.query('SELECT * FROM audit.events');
  expect(audit.rowCount).toBe(3);
  const logs=await pool.query('SELECT * FROM public."Outbox" WHERE topic=$1',['feedback.received']);
  expect(logs.rowCount).toBe(1);
  expect(JSON.stringify(report)).not.toContain(participant.id);
  expect(JSON.stringify([report,audit.rows,logs.rows])).not.toContain('Тестовый отзыв');
  expect((await pool.query('SELECT sealed FROM comms.feedback')).rows[0].sealed.toString()).not.toContain('Тестовый отзыв');
});
