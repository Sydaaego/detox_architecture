import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { isAbsolute, join, sep } from 'node:path';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFStream, type PDFObject } from 'pdf-lib';
import sharp from 'sharp';
import type { PoolClient } from 'pg';
import type { Privacy } from '../../server/privacy';
import { Denied, uuid } from '../identity/access';
import { reviewLab, stageLabLine, type LabFields } from './index';

type Actor = { userId: string };
type Vault = Pick<Privacy, 'seal' | 'open'>;
type FileInput = { mime: string; bytes: Buffer };
type Upload = { id: string; digest: string; object_key: string; status: string };
const maxBytes = 10 * 1024 * 1024;
const allowed = new Set(['image/jpeg', 'image/png', 'application/pdf']);
const digestOf = (value: Buffer) => createHash('sha256').update(value).digest('hex');
const validated = new WeakMap<FileInput, { digest: string; mime: string }>();

// Only inert synthetic sheets. Reject interactive content even in nested
// dictionaries and compressed PDF objects. This is not a malware scanner.
const unsafeNames = new Set(['OpenAction','AA','JavaScript','JS','Launch','Action','URI','GoToR',
  'GoToE','EmbeddedFile','EmbeddedFiles','Filespec','RichMedia','AcroForm','XFA','SubmitForm','ImportData']);
function inspect(object: PDFObject, depth = 0): void {
  if (depth > 32) throw new Denied(415);
  if (object instanceof PDFName && unsafeNames.has(object.decodeText())) throw new Denied(415);
  if (object instanceof PDFStream) inspect(object.dict, depth + 1);
  if (object instanceof PDFDict) {
    for (const [key, value] of object.entries()) {
      inspect(key, depth + 1);
      inspect(value, depth + 1);
    }
  }
  if (object instanceof PDFArray)
    for (const value of object.asArray()) inspect(value, depth + 1);
}

async function validateFile({ bytes, mime }: FileInput) {
  if (mime === 'application/pdf') {
    if (!/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(bytes.subarray(0, 10).toString('latin1')) ||
        !/startxref\s+\d+\s+%%EOF\s*$/.test(bytes.subarray(-128).toString('latin1'))) throw new Denied(415);
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
    const objects = pdf.context.enumerateIndirectObjects();
    if (objects.length > 2000) throw new Denied(415);
    for (const [, object] of objects) inspect(object);
    const pages = pdf.getPages();
    if (pages.length < 1 || pages.length > 20 || pages.some(p => !p.node.Contents() ||
      !(p.getWidth() > 0 && p.getWidth() <= 14400 && p.getHeight() > 0 && p.getHeight() <= 14400)))
      throw new Denied(415);
    return;
  }
  const png = mime === 'image/png';
  const header = Buffer.from(png ? '89504e470d0a1a0a' : 'ffd8ff', 'hex');
  const trailer = Buffer.from(png ? '0000000049454e44ae426082' : 'ffd9', 'hex');
  if (!bytes.subarray(0, header.length).equals(header) || !bytes.subarray(-trailer.length).equals(trailer))
    throw new Denied(415);
  const image = sharp(bytes, { limitInputPixels: 24_000_000, failOn: 'warning' });
  const info = await image.metadata();
  if (info.format !== (png ? 'png' : 'jpeg') || (info.pages ?? 1) !== 1) throw new Denied(415);
  await image.resize(64, 64, { fit: 'inside' }).raw().toBuffer();
}

/** Call after CSRF and origin checks. Read raw bytes, never accept a client path or filename. */
export async function readLabUpload(req: Request): Promise<FileInput> {
  const mime = req.headers.get('content-type')?.toLowerCase() ?? '';
  if (!allowed.has(mime) || req.headers.has('content-encoding')) throw new Denied(415);
  const length = req.headers.get('content-length');
  if (length !== null && !/^\d+$/.test(length)) throw new Denied(422);
  if (Number(length) > maxBytes) throw new Denied(413);
  const reader = req.body?.getReader();
  if (!reader) throw new Denied(422);
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Denied(413);
      }
      chunks.push(value);
    }
  } catch (error) {
    throw error instanceof Denied ? error : new Denied(422);
  } finally { reader.releaseLock(); }
  if (!total || (length !== null && total !== Number(length))) throw new Denied(422);
  const file = { mime, bytes: Buffer.concat(chunks) };
  try { await validateFile(file); } catch { throw new Denied(415); }
  validated.set(file, { mime, digest: digestOf(file.bytes) });
  return file;
}

// The service operator provides a pre-created, private directory outside the
// application. The DB holds the only wrapped key. A failed DB commit leaves
// at most an orphaned encrypted blob, never a recoverable public document.
async function privatePath(directory: string | undefined, key: string) {
  if (!directory || !isAbsolute(directory) || !/^[0-9a-f]{64}$/.test(key)) throw new Denied(503);
  const info = await lstat(directory);
  const root = await realpath(directory);
  const cwd = await realpath(process.cwd());
  if (!info.isDirectory() || (info.mode & 0o777) !== 0o700 || info.uid !== process.getuid?.() ||
      root === cwd || root.startsWith(cwd + sep) || root.split(sep).includes('public')) throw new Denied(503);
  return join(root, key);
}

const context = (ownerId: string, recordId: string) => ({ ownerId, recordId, field: 'labResult' as const });
const aad = (userId: string, id: string, digest: string) => Buffer.from(JSON.stringify(['lab-upload/v1', userId, id, digest]));

async function verifyFile(row: Upload, actor: Actor, privacy: Vault, directory?: string) {
  if (!['uploaded', 'extracted'].includes(row.status)) throw new Denied(409);
  let key: Buffer | undefined;
  let plaintext: Buffer | undefined;
  try {
    const meta = JSON.parse(await privacy.open(context(actor.userId, row.id), row.object_key));
    if (meta.purpose !== 'lab-upload/v1' || meta.digest !== row.digest || !allowed.has(meta.mime)) throw new Denied(503);
    key = Buffer.from(meta.key, 'base64');
    const path = await privatePath(directory, meta.name);
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const info = await handle.stat();
      if (!info.isFile() || info.nlink !== 1 || (info.mode & 0o777) !== 0o600 ||
          info.size < 29 || info.size > maxBytes + 28) throw new Denied(503);
      const bytes = await handle.readFile();
      const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12), { authTagLength: 16 });
      cipher.setAAD(aad(actor.userId, row.id, row.digest));
      cipher.setAuthTag(bytes.subarray(12, 28));
      plaintext = cipher.update(bytes.subarray(28));
      cipher.final();
      if (digestOf(plaintext) !== row.digest) throw new Denied(503);
    } finally { await handle.close(); }
  } catch { throw new Denied(503); }
  finally {
    key?.fill(0);
    plaintext?.fill(0);
  }
}

/** Both write operations require the transaction that called authorize(db,sid,true). */
export async function storeLabUpload(db: PoolClient, actor: Actor, file: FileInput, privacy: Vault, directory?: string) {
  const check = validated.get(file);
  if (!check || check.mime !== file.mime || check.digest !== digestOf(file.bytes)) throw new Denied(422);
  const { digest } = check;
  const { userId } = actor;
  const owner = await db.query("SELECT id FROM identity.users WHERE id=$1 AND role='participant' AND status='active' FOR UPDATE", [userId]);
  if (!owner.rowCount) throw new Denied(403);
  const { rows } = await db.query<Upload>('SELECT id,object_key,digest,status FROM health.lab_uploads WHERE user_id=$1 AND digest=$2 FOR UPDATE',
    [userId, digest]);
  if (rows.length > 1) throw new Denied(409);
  const existing = rows[0];
  if (existing) {
    await verifyFile(existing, actor, privacy, directory);
    return { uploadId: existing.id, status: 'manualReview', duplicate: true };
  }
  const id = randomUUID();
  const name = randomBytes(32).toString('hex');
  const key = randomBytes(32);
  try {
    const path = await privatePath(directory, name);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
    cipher.setAAD(aad(userId, id, digest));
    if (check.digest !== digestOf(file.bytes)) throw new Denied(422);
    const payload = Buffer.concat([cipher.update(file.bytes), cipher.final()]);
    const objectKey = await privacy.seal(context(userId, id), JSON.stringify({
      purpose: 'lab-upload/v1', mime: check.mime, name, key: key.toString('base64'), digest
    }));
    await db.query("INSERT INTO health.lab_uploads(id,user_id,object_key,digest,status) VALUES($1,$2,$3,$4,'uploaded')",
      [id, userId, objectKey, digest]);
    const handle = await open(path, 'wx', 0o600);
    try {
      await handle.writeFile(Buffer.concat([iv, cipher.getAuthTag(), payload]));
      await handle.sync();
    } finally { await handle.close(); }
    return { uploadId: id, status: 'manualReview', duplicate: false };
  } catch (error) { throw error instanceof Denied ? error : new Denied(503); }
  finally { key.fill(0); }
}

/** Explicit human transcription. Never infer that a participant entered OCR-verified data. */
export async function manualLabLine(db: PoolClient, actor: Actor, body: Record<string, unknown>, privacy: Vault, directory?: string) {
  if (!body || Object.keys(body).length !== 3 || !['uploadId', 'lineNo', 'fields'].every(k => Object.hasOwn(body, k)) ||
      typeof body.uploadId !== 'string' || !uuid.test(body.uploadId) || typeof body.lineNo !== 'number' ||
      !Number.isInteger(body.lineNo) || body.lineNo < 1 || body.lineNo > 2147483647) throw new Denied(422);
  const { rows: [row] } = await db.query<Upload>(
    'SELECT id,digest,object_key,status FROM health.lab_uploads WHERE user_id=$1 AND id=$2 FOR UPDATE',
    [actor.userId, body.uploadId]);
  if (!row) throw new Denied(404);
  await verifyFile(row, actor, privacy, directory);
  const source = { uploadId: row.id, lineNo: body.lineNo };
  await stageLabLine(db, actor, { ...source, digest: row.digest, fields: body.fields as LabFields }, privacy);
  return reviewLab(db, actor, 'get', source, privacy);
}
