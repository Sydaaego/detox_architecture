import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { Privacy } from '../../server/privacy';
import { Denied, uuid } from '../identity/access';

type Vault = Pick<Privacy, 'seal' | 'open'>;
type Actor = { userId: string };
const columns = ['label', 'value', 'unit', 'method', 'reference'] as const;
export type LabFields = Record<typeof columns[number], string>;
type Source = { uploadId: string; lineNo: number; digest: string };
type Status = 'confirmed' | 'review' | 'ambiguous' | 'unitConflict' | 'unmapped' | 'unclear';
type Match = { id: string; revision: number; unit: string; alias_id: string | null; alias_revision: number | null };
type Result = Source & { revision: number; fields: LabFields; match: Match | null };

function shape(input: unknown, keys: readonly string[]): input is Record<string, unknown> {
  return !!input && typeof input === 'object' && !Array.isArray(input) &&
    Object.keys(input).length === keys.length && keys.every(k => Object.hasOwn(input, k));
}

function fields(input: unknown): LabFields {
  if (!shape(input, columns)) throw new Denied(422);
  const out = {} as LabFields;
  for (const key of columns) {
    const text = input[key];
    if (typeof text !== 'string' || text.length > 256 || /\p{C}/u.test(text)) throw new Denied(422);
    out[key] = text;
  }
  return out;
}

// Keep the exact source string in the authenticated record. Never use a JS
// float, guess a unit conversion or treat an inequality as an exact reading.
export function reading(raw: string) {
  const match = /^(<=|>=|≤|≥|<|>|=)? *([+-]?\d{1,16}(?:[.,]\d{1,8})?)$/.exec(raw.trim());
  if (!match) return null;
  return { comparator: match[1] ?? '=', decimal: match[2]!.replace(',', '.') };
}

async function lookup(db: PoolClient, data: LabFields): Promise<{ status: Status; match: Match | null }> {
  if (!reading(data.value) || columns.some(key => !data[key].trim() || data[key].includes('?')))
    return { status: 'unclear', match: null };
  // Only global aliases are usable until an authenticated lab ID is known.
  // Ignore older dictionary revisions even if the latest was withdrawn.
  const { rows } = await db.query<Match>(`
    WITH current_marker AS (
      SELECT DISTINCT ON (source,source_key) * FROM health.biomarkers ORDER BY source,source_key,revision DESC
    ), current_alias AS (
      SELECT DISTINCT ON (source,source_key) * FROM health.biomarker_aliases ORDER BY source,source_key,revision DESC
    )
    SELECT DISTINCT ON (m.id) m.id,m.revision,m.unit,a.id AS alias_id,a.revision AS alias_revision
    FROM current_marker m LEFT JOIN current_alias a ON a.biomarker_id=m.id AND a.alias=$1
      AND a.lab_id IS NULL AND a.unit=m.unit AND a.reviewed_at<=now() AND a.withdrawn_at IS NULL
    WHERE (m.label=$1 OR a.id IS NOT NULL) AND m.reviewed_at<=now() AND m.withdrawn_at IS NULL
    ORDER BY m.id,a.id LIMIT 2`, [data.label.trim()]);
  if (!rows.length) return { status: 'unmapped', match: null };
  if (new Set(rows.map(r => r.id)).size !== 1) return { status: 'ambiguous', match: null };
  const match = rows.find(row => row.unit === data.unit.trim());
  return match ? { status: 'review', match } : { status: 'unitConflict', match: null };
}

async function lock(db: PoolClient, actor: Actor, input: Record<string, unknown>): Promise<Source> {
  const { uploadId, lineNo } = input;
  if (typeof uploadId !== 'string' || !uuid.test(uploadId) || typeof lineNo !== 'number' ||
      !Number.isInteger(lineNo) || lineNo < 1 || lineNo > 2147483647) throw new Denied(422);
  const { rows: [upload] } = await db.query(
    'SELECT l.id,l.digest,l.status FROM health.lab_uploads l JOIN identity.users u ON u.id=l.user_id ' +
    "WHERE l.id=$1 AND l.user_id=$2 AND u.role='participant' AND u.status='active' FOR UPDATE OF l",
    [uploadId, actor.userId]);
  if (!upload) throw new Denied(404);
  if (!['uploaded', 'extracted'].includes(upload.status) || !/^[a-f0-9]{64}$/.test(upload.digest)) throw new Denied(409);
  return { uploadId: upload.id, lineNo, digest: upload.digest };
}

async function readLine(db: PoolClient, ownerId: string, source: Source, privacy: Vault, first = false) {
  const { rows: [line] } = await db.query(
    'SELECT id,original,revision,confirmed_at,biomarker_id FROM health.lab_results WHERE user_id=$1 AND upload_id=$2 AND line_no=$3 ' +
    (first ? 'ORDER BY revision ASC LIMIT 1' : 'ORDER BY revision DESC LIMIT 1'),
    [ownerId, source.uploadId, source.lineNo]);
  if (!line) return null;
  try {
    const text = await privacy.open({ ownerId, recordId: line.id, field: 'labResult' }, line.original.toString('utf8'));
    const data: Result = JSON.parse(text);
    if (data.digest !== source.digest || data.uploadId !== source.uploadId || data.lineNo !== source.lineNo ||
        data.revision !== line.revision || Boolean(data.match) !== Boolean(line.confirmed_at) ||
        (data.match?.id ?? null) !== line.biomarker_id) throw new Denied(409);
    return { ...data, fields: fields(data.fields) };
  } catch (error) {
    if (error instanceof Denied) throw error;
    throw new Denied(503);
  }
}

async function append(db: PoolClient, ownerId: string, data: Result, privacy: Vault) {
  const id = randomUUID();
  let sealed;
  try {
    sealed = await privacy.seal({ ownerId, recordId: id, field: 'labResult' }, JSON.stringify(data));
  } catch { throw new Denied(503); }
  await db.query('INSERT INTO health.lab_results(id,user_id,upload_id,line_no,revision,original,biomarker_id,value,unit,confirmed_at) ' +
    'VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,CASE WHEN $7::uuid IS NOT NULL THEN now() END)',
    [id, ownerId, data.uploadId, data.lineNo, data.revision, Buffer.from(sealed), data.match?.id ?? null,
      data.match ? reading(data.fields.value)!.decimal : null, data.match?.unit ?? null]);
}

/** Internal importer only, after current authorization and private file digest verification. */
export async function stageLabLine(db: PoolClient, actor: Actor, input: Source & { fields: LabFields }, privacy: Vault) {
  const source = await lock(db, actor, input);
  if (source.digest !== input.digest) throw new Denied(409);
  const data = fields(input.fields);
  const existing = await readLine(db, actor.userId, source, privacy, true);
  if (existing) {
    if (JSON.stringify(existing.fields) !== JSON.stringify(data)) throw new Denied(409);
    return;
  }
  await append(db, actor.userId, { ...source, revision: 1, fields: data, match: null }, privacy);
}

/** Within authorize(db, session, true)'s transaction. No plan, OCR, LLM or booking call. */
export async function reviewLab(db: PoolClient, actor: Actor, operation: 'get' | 'confirm',
  body: Record<string, unknown>, privacy: Vault) {
  const get = operation === 'get';
  if (!shape(body, get ? ['uploadId', 'lineNo'] : ['uploadId', 'lineNo', 'revision', 'fields', 'checked']) ||
      (!get && (operation !== 'confirm' || body.checked !== true || !Number.isSafeInteger(body.revision) ||
        typeof body.revision !== 'number' || body.revision < 1))) throw new Denied(422);
  const source = await lock(db, actor, body);
  const line = await readLine(db, actor.userId, source, privacy);
  if (!line) throw new Denied(404);
  const data = get ? line.fields : fields(body.fields);
  const { match, status } = await lookup(db, data);
  const same = JSON.stringify(data) === JSON.stringify(line.fields) && JSON.stringify(match) === JSON.stringify(line.match);
  const extract = reading(data.value);
  const response = { uploadId: source.uploadId, lineNo: source.lineNo, revision: line.revision,
    fields: data, comparator: extract?.comparator ?? null, trendAllowed: false,
    status: (same && match ? 'confirmed' : status) as Status };
  if (get) return response;
  if (body.revision !== line.revision) {
    if (same && Number(body.revision) === line.revision - 1) return response;
    throw new Denied(409);
  }
  if (same) return response;
  // A correction with an unresolved unit is a new, unconfirmed revision. It
  // still invalidates dependent proposals. Active plans remain untouched.
  const revision = line.revision + 1;
  await append(db, actor.userId, { ...source, revision, fields: data, match }, privacy);
  await db.query("UPDATE health.plan_versions v SET status='stale' FROM health.analyses a " +
    "WHERE v.analysis_id=a.id AND v.user_id=a.user_id AND v.status='proposed' AND a.upload_id=$1 AND a.user_id=$2",
    [source.uploadId, actor.userId]);
  return { ...response, revision, status: (match ? 'confirmed' : status) as Status };
}
