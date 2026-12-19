import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { Privacy } from '../../server/privacy';
import { Denied, hash } from '../identity/access';
import { evaluateEligibility } from '../plan/eligibility';
import { applyPatch, nextStep, type Draft } from './answers';

type Actor = { userId: string; age: number | null };
type Cipher = Pick<Privacy, 'seal' | 'open'>;
type Snapshot = Draft & { schemaVersion: 1; patchHash: string };
const draftKey = 'interview.draft';
const confirmedKey = 'interview.confirmed';
const context = (ownerId: string, recordId: string) => ({ ownerId, recordId, field: 'profile' as const });

// Called within the transaction that ran authorize(privateData=true), while
// holding its owner lock. Neither authority nor owner comes from the form.
function present(draft: Snapshot, actor: Actor, recordId: string | null, versionId: string | null) {
  const { revision, facts, unresolved, schemaVersion } = draft;
  const eligibility = evaluateEligibility({
    session:true, consent:true, parentConsent:false, age:actor.age,
    facts, unresolved, immediateDanger:unresolved.includes('urgent')
  });
  const step = nextStep(draft);
  // Bind the review to this immutable draft and the status seen by the owner.
  // This token is for detecting stale views, never an authorization credential.
  const summaryToken = hash(JSON.stringify([schemaVersion, recordId, actor.userId, actor.age,
    revision, facts, unresolved, eligibility, step]));
  return { schemaVersion, revision, facts, unresolved, step, summaryToken,
    eligibility, confirmed:versionId !== null, versionId };
}

async function load(db:PoolClient, actor:Actor, privacy:Cipher) {
  if (actor.age === null || !Number.isSafeInteger(actor.age) || actor.age < 18) throw new Denied(403);
  const { rows:[row] } = await db.query(
    `SELECT d.id,coalesce(c.sealed,d.sealed) AS sealed,d.revision,c.id AS version_id FROM health.profile_facts d
     LEFT JOIN health.profile_facts c ON c.user_id=d.user_id AND c.revision=d.revision
       AND c.fact_key=$3 AND c.confirmed_at IS NOT NULL
     WHERE d.user_id=$1 AND d.fact_key=$2 ORDER BY d.revision DESC LIMIT 1`,
    [actor.userId,draftKey,confirmedKey]);
  const initial: Snapshot = { schemaVersion:1, revision:0, facts:{}, unresolved:[], patchHash:'' };
  if (!row) return { draft:initial, view:present(initial,actor,null,null) };
  let draft: Snapshot;
  try {
    // Once confirmed, only the immutable confirmed record may drive the plan.
    const text = await privacy.open(context(actor.userId,row.version_id ?? row.id),row.sealed.toString('utf8'));
    const snapshot = JSON.parse(text);
    if (snapshot.key !== (row.version_id ? confirmedKey : draftKey) || snapshot.data?.schemaVersion !== 1 ||
        snapshot.data.revision !== row.revision) throw new Denied(503);
    draft = snapshot.data;
  } catch { throw new Denied(503); }
  return { draft, view:present(draft,actor,row.id,row.version_id) };
}

export async function readCurrent(db:PoolClient, actor:Actor, privacy:Cipher) {
  return (await load(db,actor,privacy)).view;
}

async function append(db:PoolClient, owner:string, key:string, data:Snapshot, privacy:Cipher) {
  const id = randomUUID();
  let sealed: string;
  try {
    sealed = await privacy.seal(context(owner,id), JSON.stringify({ key, data }));
  } catch { throw new Denied(503); }
  await db.query(`INSERT INTO health.profile_facts
    (id,user_id,fact_key,revision,source,sealed,confirmed_at)
    VALUES ($1,$2,$3,$4,'participant',$5,CASE WHEN $6 THEN now() END)`,
    [id,owner,key,data.revision,Buffer.from(sealed),key === confirmedKey]);
  return id;
}

export async function interview(db:PoolClient, actor:Actor,
    operation:'get'|'patch'|'confirm', body:Record<string,unknown>, privacy:Cipher) {
  const { draft,view } = await load(db,actor,privacy);
  if (operation === 'get') return view;
  if (Object.keys(body).length !== 2 || !Number.isSafeInteger(body.revision) ||
      typeof body.revision !== 'number' || body.revision < 0) throw new Denied(422);

  if (operation === 'patch') {
    if (!Object.hasOwn(body,'facts')) throw new Denied(422);
    const patchHash = hash(JSON.stringify([body.revision,body.facts]));
    if (body.revision !== draft.revision) {
      if (draft.patchHash === patchHash) return view;
      throw new Denied(409);
    }
    const next: Snapshot = { ...applyPatch(draft,body.facts), schemaVersion:1, patchHash };
    const id = await append(db,actor.userId,draftKey,next,privacy);
    return present(next,actor,id,null);
  }
  if (operation !== 'confirm' || typeof body.summaryToken !== 'string') throw new Denied(422);
  if (!draft.revision || body.revision !== draft.revision || body.summaryToken !== view.summaryToken) {
    throw new Denied(409);
  }
  if (view.confirmed) return view;
  if (view.eligibility.movement === 'urgent') throw new Denied(409);
  const versionId = await append(db,actor.userId,confirmedKey,draft,privacy);
  // A single durable event, no answers or contact data in the outbox.
  await db.query(`INSERT INTO public."Outbox" (id,topic,"entityId",revision)
    VALUES ($1,'profile.confirmed',$2,$3)`,[randomUUID(),versionId,draft.revision]);
  return { ...view, confirmed:true, versionId };
}
