import { expect, it } from 'vitest';
import { applyPatch, nextStep, type Draft } from '../src/modules/interview/answers';

const empty: Draft = { revision: 0, facts: {}, unresolved: [] };
const known = (value: unknown) => ({ state: 'known', value });
const declined = { state: 'declined' };
const goal = known({category:'routine', text:'Установить режим'});

it('preserves answers from different turns and resumes at the first unanswered step', () => {
  const draft = applyPatch(empty, { goal, availableDays: known([1, 4]) });
  expect(nextStep(draft)).toBe('I02');
  const next = applyPatch(draft, { urgent: known(false), medication: declined });
  expect(nextStep(next)).toBe('I03');
  expect(next.facts.goal).toMatchObject(goal);
  expect(next.facts.availableDays).toMatchObject({value:[1, 4], revision:1});
  expect(next.facts.medication).toMatchObject({state:'declined', revision:2});
  expect(draft.facts.medication).toBeUndefined();
});

it('keeps reported safety signals even after changed answers', () => {
  const first = applyPatch(empty, { injury: known(true), pregnancy: known(['postpartum']) });
  const corrected = applyPatch(first, { injury: known(false), pregnancy: known(['none']) });
  expect(corrected.unresolved.sort()).toEqual(['injury', 'pregnancy']);
  expect(applyPatch(empty,{urgent:known(true)}).unresolved).toContain('urgent');
});
it('does not ask about weight after a declined risk question', () => {
  const draft = applyPatch(empty, { goal, urgent:known(false), exertionSymptoms:declined,
    condition:declined, medication:declined, injury:declined, pregnancy:declined,
    cycleImpact:{state:'notApplicable'}, foodAllergy:declined, dietRestriction:declined, eatingConcern:declined });
  expect(nextStep(draft)).toBe('I11');
});

it.each([
  {}, { safety:known('none') }, { consent:known(true) }, { urgent:known('false') },
  { urgent:{...known(false), source:'admin'} }, { injury:{state:'declined', value:false} },
  { eatingConcern:{state:'notApplicable'} }, { activityDays:known(8) },
  { activityDays:known(1), activityMinutes:known(1500) }, { sleepHours:known(25) },
  { pregnancy:known(['none','pregnant']) }, { goal:known('move') },
  { availableDays:known([1,1]) }, { heightCm:known(170) }, { weightKg:known(-3) },
  { activityIntensity:known('none'),activityDays:known(2) },
  { availableMinutes:known(0.5) }, { goal:known({category:'move',text:'  '}) },
  { foodAllergy:known(false), foodAllergyDetails:known({ingredients:['x'],traces:'avoid',preparation:[]}) },
  JSON.parse('{"__proto__":{"state":"unknown"}}')
])('rejects invalid facts %#', patch => {
  expect(() => applyPatch(empty, patch)).toThrow('Request refused');
});

// Real isolated PostgreSQL and Privacy. Only KMS is replaced with an in-memory
// test keyring. The HTTP session and consent gates are tested at the API boundary.
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import { Pool } from 'pg';
import { Privacy } from '../src/server/privacy';
import { interview } from '../src/modules/interview';

it('Q02 locks the owner, checks the review, retries after rollback and reads the sealed confirmed revision', async () => {
  const keys = new Map<string, Buffer>();
  const privacy = new Privacy({
    keyId:'test', indexes:[{version:'test',key:randomBytes(32)}],
    kms:{
      async generate(keyId) {
        const ciphertext=randomBytes(48).toString('base64');
        const key=randomBytes(32);
        keys.set(ciphertext,Buffer.from(key));
        return {key,wrapped:{keyId,versionId:'one',ciphertext}};
      },
      async decrypt(wrapped) {return Buffer.from(keys.get(wrapped.ciphertext)!);}
    }
  });
  const net=createServer().listen(0,'127.0.0.1');
  await once(net,'listening');
  const address=net.address();
  if (!address || typeof address==='string') throw Error('Missing local port');
  const {port}=address;
  await new Promise<void>(ok=>net.close(()=>ok()));
  const password=randomUUID();
  const databaseDir=await mkdtemp(join(tmpdir(),'hiling-interview-'));
  const pg=new EmbeddedPostgres({databaseDir,port,user:'postgres',password,persistent:false,
    authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1','-k',databaseDir],
    onLog:()=>{},onError:()=>{}});
  await pg.initialise();
  await pg.start();
  const pool=new Pool({host:'127.0.0.1',port,user:'postgres',password,database:'postgres'});
  try {
    for (const migration of (await readdir('prisma/migrations')).filter(f=>/^\d+_/.test(f)).sort()) {
      await pool.query(await readFile(join('prisma/migrations',migration,'migration.sql'),'utf8'));
    }
    const actor={userId:randomUUID(),age:28};
    const other={userId:randomUUID(),age:36};
    await pool.query('INSERT INTO identity.users(id) VALUES ($1),($2)',[actor.userId,other.userId]);
    async function run(op:'get'|'patch'|'confirm',body:Record<string,unknown>={},owner=actor) {
      const db=await pool.connect();
      try {
        await db.query('BEGIN');
        await db.query('SELECT id FROM identity.users WHERE id=$1 FOR UPDATE',[owner.userId]);
        const result=await interview(db,owner,op,body,privacy);
        await db.query('COMMIT');
        return result;
      } catch(error) {
        await db.query('ROLLBACK');
        throw error;
      } finally {db.release();}
    }
    const patch={revision:0,facts:{goal}};
    await expect(run('patch',patch,{...actor,age:17})).rejects.toMatchObject({status:403});
    const draft=await run('patch',patch);
    expect(draft.step).toBe('I02');
    expect(await run('patch',patch)).toEqual(draft);
    expect(await run('get',{},other)).toMatchObject({revision:0,facts:{}});
    const corrected=await run('patch',{revision:1,facts:{urgent:known(false)}});
    expect(await run('get')).toEqual(corrected);
    expect(corrected.facts.goal).toEqual(draft.facts.goal);
    await expect(run('confirm',{revision:1,summaryToken:draft.summaryToken})).rejects.toMatchObject({status:409});
    await expect(run('confirm',{revision:2,summaryToken:draft.summaryToken})).rejects.toMatchObject({status:409});
    const command={revision:2,summaryToken:corrected.summaryToken};
    await pool.query(`ALTER TABLE public."Outbox" ADD CONSTRAINT forced_failure CHECK (false)`);
    await expect(run('confirm',command)).rejects.toMatchObject({code:'23514'});
    expect(await run('get')).toEqual(corrected);
    await pool.query(`ALTER TABLE public."Outbox" DROP CONSTRAINT forced_failure`);
    const [a,b]=await Promise.all([run('confirm',command),run('confirm',command)]);
    expect(a.confirmed).toBe(true);
    expect(b).toEqual(a);
    expect(await run('get')).toEqual(a);
    const outbox=await pool.query('SELECT topic,"entityId",revision FROM public."Outbox"');
    expect(outbox.rows).toEqual([{topic:'profile.confirmed',entityId:a.versionId,revision:2}]);
    const records=await pool.query('SELECT * FROM health.profile_facts');
    expect(records.rows).toHaveLength(3);
    for(const row of records.rows) expect(row.sealed.toString()).not.toContain('Установить режим');
    await pool.query("UPDATE health.profile_facts SET sealed='broken' WHERE id=$1",[a.versionId]);
    await expect(run('get')).rejects.toMatchObject({status:503});
  } finally { await pool.end(); await pg.stop(); }
},30000);
