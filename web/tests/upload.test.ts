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
import { readLabUpload, storeLabUpload, manualLabLine } from '../src/modules/labs/upload';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { mkdtempDisposable, chmod, writeFile, stat, symlink } from 'node:fs/promises';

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

// Test-only KMS peer. Exercise real envelope encryption through the lab module.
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

let temp: Awaited<ReturnType<typeof mkdtempDisposable>>;
let jpeg: Buffer;
let png: Buffer;
async function pdf(mode: 'normal' | 'empty' | 'script' = 'normal') {
  const document = await PDFDocument.create();
  const page = document.addPage();
  if (mode !== 'empty') page.drawText('Synthetic Marker   < 12,7 mg/L   M1   0,5-14,0');
  if (mode === 'script') document.addJavaScript('sample', 'void 0;');
  return Buffer.from(await document.save());
}

beforeAll(async () => {
  temp = await mkdtempDisposable(join(tmpdir(), 'hiling-synthetic-'));
  const image = sharp({ create: { width: 60, height: 70, channels: 3, background: '#FFEEDD' } });
  jpeg = await image.jpeg().toBuffer();
  png = await image.png().toBuffer();
});
afterAll(async () => { await temp?.remove(); });

const upload = (bytes: Buffer, mime = 'application/pdf', headers = {}) =>
  readLabUpload(new Request('https://test.invalid/', { method: 'POST',
    headers: { 'Content-Type': mime, ...headers }, body: Uint8Array.from(bytes) }));
const fieldData = { label: 'Synthetic Marker', value: '< 12,7', unit: 'mg/L', method: 'M1', reference: '0,5-14,0' };

async function fixture() {
  const actor = { userId: randomUUID() };
  const path = await mkdtemp(join(temp.path, 'case-'));
  await pool.query("INSERT INTO identity.users(id,status) VALUES($1,'active')", [actor.userId]);
  const send = (file: Awaited<ReturnType<typeof upload>>, directory = path) =>
    transaction(db => storeLabUpload(db, actor, file, privacy, directory));
  const manual = (uploadId: string, user = actor) =>
    transaction(db => manualLabLine(db, user, { uploadId, lineNo: 1, fields: fieldData }, privacy, path));
  return { actor, path, send, manual };
}

it('stores a closed PDF once across two parallel connections and a lost response, with manual review only', async () => {
  const { actor, path, send, manual } = await fixture();
  const file = await upload(await pdf());
  const [first, second] = await Promise.all([send(file), send(file)]);
  expect([first.duplicate, second.duplicate].sort()).toEqual([false, true]);
  expect(first.uploadId).toBe(second.uploadId);
  expect(await send(file)).toEqual({ uploadId: first.uploadId, status: 'manualReview', duplicate: true });
  const names = await readdir(path);
  expect(names).toHaveLength(1);
  expect(names[0]).toMatch(/^[a-f0-9]{64}$/);
  const object = join(path, names[0]!);
  expect((await stat(object)).mode & 0o777).toBe(0o600);
  expect((await readFile(object)).includes(Buffer.from('%PDF-'))).toBe(false);
  const { rows } = await pool.query('SELECT * FROM health.lab_uploads WHERE user_id=$1', [actor.userId]);
  expect(rows).toHaveLength(1);
  expect(rows[0].object_key).not.toContain(names[0]);
  expect(rows[0].object_key).not.toContain(path);
  expect(rows[0].object_key).not.toContain('application/pdf');
  expect((await pool.query('SELECT FROM health.lab_results WHERE upload_id=$1', [first.uploadId])).rowCount).toBe(0);
  const entered = await manual(first.uploadId);
  expect(entered).toMatchObject({ fields: fieldData, status: 'unmapped', revision: 1, trendAllowed: false });
  expect(await manual(first.uploadId)).toEqual(entered);
  const other = await fixture();
  await expect(manual(first.uploadId, other.actor)).rejects.toMatchObject({ status: 404 });
  expect((await other.send(file, path)).uploadId).not.toBe(first.uploadId);
  await pool.query("UPDATE health.lab_uploads SET status='revoked' WHERE id=$1", [first.uploadId]);
  await expect(manual(first.uploadId)).rejects.toMatchObject({ status: 409 });
  await expect(send(file)).rejects.toMatchObject({ status: 409 });
});

it.each(['image/png', 'image/jpeg'])('decodes and deduplicates a real %s', async mime => {
  const { send, manual } = await fixture();
  const file = await upload(mime === 'image/png' ? png : jpeg, mime);
  const result = await send(file);
  expect(result.duplicate).toBe(false);
  expect((await send(file)).duplicate).toBe(true);
  expect((await manual(result.uploadId)).fields).toEqual(fieldData);
});

it('rejects spoofed MIME types, truncated images, corrupt bodies and trailing mixed content', async () => {
  for (const [bytes, mime] of [
    [png, 'image/jpeg'], [jpeg, 'image/png'], [jpeg, 'application/pdf'], [png, 'application/zip'],
    [png.subarray(0, -4), 'image/png'], [Buffer.concat([jpeg, png]), 'image/jpeg'],
    [Buffer.concat([png.subarray(0, 8), png.subarray(-12)]), 'image/png'],
    [Buffer.from('ffd8ff000000ffd9', 'hex'), 'image/jpeg'],
    [Buffer.from('%PDF-1.7\nfake\n%%EOF'), 'application/pdf'],
    [Buffer.concat([await pdf(), Buffer.from('not-pdf')]), 'application/pdf']
  ] as const) await expect(upload(bytes, mime)).rejects.toMatchObject({ status: 415 });
});

it.each(['script', 'empty'] as const)('rejects a PDF with %s content before writing files', async mode => {
  await expect(upload(await pdf(mode))).rejects.toMatchObject({ status: 415 });
});

it('enforces input bounds on both declared and actual bytes, including incomplete requests', async () => {
  const cap = 10 * 1024 * 1024;
  await expect(upload(Buffer.alloc(0))).rejects.toMatchObject({ status: 422 });
  await expect(upload(png, 'image/png', { 'content-length': String(cap + 1) })).rejects.toMatchObject({ status: 413 });
  await expect(upload(Buffer.alloc(cap + 1))).rejects.toMatchObject({ status: 413 });
  await expect(upload(Buffer.alloc(cap))).rejects.toMatchObject({ status: 415 });
  await expect(upload(png, 'image/png', { 'content-length': '1' })).rejects.toMatchObject({ status: 422 });
  await expect(upload(jpeg, 'image/jpeg', { 'content-encoding': 'gzip' })).rejects.toMatchObject({ status: 415 });
  const interrupted = new ReadableStream({ start(controller) { controller.error(new Error('interrupted')); } });
  const init = { method: 'POST', body: interrupted, headers: { 'content-type': 'image/png' }, duplex: 'half' };
  await expect(readLabUpload(new Request('https://test.invalid/', init))).rejects.toMatchObject({ status: 422 });
});

it('detects a tampered blob before reuse, and refuses to attach a result', async () => {
  const { path, send, manual } = await fixture();
  const file = await upload(png, 'image/png');
  const { uploadId } = await send(file);
  const blob = join(path, (await readdir(path))[0]!);
  const bytes = await readFile(blob);
  bytes[31] = bytes[31]! ^ 1;
  await writeFile(blob, bytes);
  await expect(send(file)).rejects.toMatchObject({ status: 503 });
  await expect(manual(uploadId)).rejects.toMatchObject({ status: 503 });
  expect((await pool.query('SELECT FROM health.lab_results WHERE upload_id=$1', [uploadId])).rowCount).toBe(0);
});

it('refuses symlinks, public permissions, bypassed validation and unavailable encryption', async () => {
  const { path, send, actor } = await fixture();
  const file = await upload(jpeg, 'image/jpeg');
  const link = join(temp.path, randomUUID());
  await symlink(path, link);
  await expect(send(file, link)).rejects.toMatchObject({ status: 503 });
  await expect(send(file, 'relative')).rejects.toMatchObject({ status: 503 });
  await chmod(path, 0o755);
  await expect(send(file)).rejects.toMatchObject({ status: 503 });
  await chmod(path, 0o700);
  await expect(transaction(db => storeLabUpload(db, actor, file, {
    seal: async () => { throw Error('unavailable'); }, open: privacy.open.bind(privacy)
  }, path))).rejects.toMatchObject({ status: 503 });
  await expect(send({ ...file })).rejects.toMatchObject({ status: 422 });
  file.bytes.fill(0);
  await expect(send(file)).rejects.toMatchObject({ status: 422 });
  expect(await readdir(path)).toHaveLength(0);
  expect((await pool.query('SELECT FROM health.lab_uploads WHERE user_id=$1', [actor.userId])).rowCount).toBe(0);
});
