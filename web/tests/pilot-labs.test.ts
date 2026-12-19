import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import { Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {pilotServices} from '../src/server/privacy/pilot';
import {readPilotLab,storePilotLab,listPilotLabs,openPilotLab,deletePilotLab} from '../src/modules/labs/pilot';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';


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
  const databaseDir = await mkdtemp(join(tmpdir(), 'hiling-files-'));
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
  await pool.query('CREATE ROLE hiling_web');
  for(const sql of ['account','labs','labs'])await pool.query(await readFile('../ops/pilot/'+sql+'.sql','utf8'));
  for(const user of [a,b]){
    await pool.query('INSERT INTO identity.users(id) VALUES ($1)',[user.userId]);
    await pool.query('INSERT INTO pilot.passwords(user_id,salt,verifier) VALUES ($1,$2,$3)',[user.userId,randomBytes(16),randomBytes(32)]);
  }
}, 30000);

afterAll(async () => {
  try { await pool?.end(); } finally { if (started) await pg.stop(); }
}, 15000);

async function transaction<T>(fn: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SET LOCAL ROLE hiling_web');
    const result = await fn(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally { db.release(); }
}

const a={userId:randomUUID()},b={userId:randomUUID()};
const {privacy}=pilotServices(randomBytes(32),'http://127.0.0.1:45832');
async function file(mime='application/pdf'){
  const pdf=await PDFDocument.create();
  pdf.addPage().drawText('Example '+randomUUID());
  const image=sharp({create:{width:24,height:24,channels:3,background:'blue'}});
  const data=mime==='application/pdf'?await pdf.save():await image.toFormat(mime==='image/png'?'png':'jpeg').toBuffer();
  return readPilotLab(new Request('https://example.test',{method:'POST',headers:{'content-type':mime},body:new Uint8Array(data)}));
}

for(const mime of ['application/pdf','image/jpeg','image/png'])it('stores and opens '+mime+' only for its owner',async()=>{
  const example=await file(mime);
  const added=await transaction(db=>storePilotLab(db,a,example,privacy));
  expect(added.files).toHaveLength(1);
  const {id}=added.files[0];
  const {rows:[row]}=await pool.query('SELECT payload FROM pilot.lab_files WHERE id=$1',[id]);
  expect(row.payload.includes(example.bytes)).toBe(false);
  expect((await transaction(db=>storePilotLab(db,a,example,privacy))).duplicate).toBe(true);
  expect((await transaction(db=>listPilotLabs(db,b))).files).toEqual([]);
  await expect(transaction(db=>openPilotLab(db,b,id,privacy))).rejects.toMatchObject({status:404});
  await expect(transaction(db=>deletePilotLab(db,b,id))).rejects.toMatchObject({status:404});
  const restored=await transaction(db=>openPilotLab(db,a,id,privacy));
  expect(restored.mime).toBe(mime);
  expect(restored.bytes.equals(example.bytes)).toBe(true);
  await pool.query('UPDATE pilot.lab_files SET payload=set_byte(payload,4,get_byte(payload,4)#1) WHERE id=$1',[id]);
  await expect(transaction(db=>openPilotLab(db,a,id,privacy))).rejects.toMatchObject({status:503});
  expect((await transaction(db=>deletePilotLab(db,a,id))).files).toHaveLength(0);
  await expect(transaction(db=>openPilotLab(db,a,id,privacy))).rejects.toMatchObject({status:404});
});
it('refuses unvalidated and changed bytes',async()=>{
  const example=await file();
  await expect(transaction(db=>storePilotLab(db,a,{...example},privacy))).rejects.toMatchObject({status:422});
  example.bytes[0]=0;
  await expect(transaction(db=>storePilotLab(db,a,example,privacy))).rejects.toMatchObject({status:422});
});
it('enforces quota per owner, tolerates duplicates and frees a slot',async()=>{
  const data=await Promise.all(Array.from({length:6},()=>file()));
  for(const entry of data.slice(0,5))await transaction(db=>storePilotLab(db,a,entry,privacy));
  await expect(transaction(db=>storePilotLab(db,a,data[5]!,privacy))).rejects.toMatchObject({status:409});
  const listed=await transaction(db=>storePilotLab(db,a,data[1]!,privacy));
  expect(listed.duplicate).toBe(true);
  expect((await transaction(db=>storePilotLab(db,b,data[1]!,privacy))).files).toHaveLength(1);
  await transaction(db=>deletePilotLab(db,a,listed.files[0].id));
  expect((await transaction(db=>storePilotLab(db,a,data[5]!,privacy))).files).toHaveLength(5);
});
