import {randomBytes,randomUUID} from 'node:crypto';
import {createServer} from 'node:net';
import {mkdtemp} from 'node:fs/promises';
import {readFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import {Pool} from 'pg';
import {it,expect} from 'vitest';
import {Privacy} from '../src/server/privacy';
import {hash,token} from '../src/modules/identity/access';
import {Coach} from '../src/modules/coach';

it('R01–R02 · only the consenting participant and designated trainer may share a scoped thread',async()=>{
  const net=createServer();
  await new Promise<void>((ok,fail)=>net.on('error',fail).listen(0,'127.0.0.1',ok));
  const address=net.address();
  if (!address || typeof address==='string') throw Error('No TCP port');
  const {port}=address;
  await new Promise<void>(ok=>net.close(()=>ok()));
  const password=randomUUID();
  const databaseDir=await mkdtemp(join(tmpdir(),'hiling-coach-'));
  const server=new EmbeddedPostgres({databaseDir,port,user:'postgres',password,persistent:false,
    authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1','-k',databaseDir],
    onLog:()=>{},onError:console.error});
  await server.initialise();
  await server.start();
  const pool=new Pool({host:'127.0.0.1',user:'postgres',password,port,database:'postgres'});
  try {
    for(const dir of readdirSync('prisma/migrations').filter(x=>/^\d+_/.test(x)).sort())
      await pool.query(readFileSync('prisma/migrations/'+dir+'/migration.sql','utf8'));
    const key=randomBytes(32);
    const privacy=new Privacy({keyId:'isolated',indexes:[{version:'1',key:randomBytes(32)}],kms:{
      generate:async keyId=>({key:Buffer.from(key),wrapped:{keyId,versionId:'v1',ciphertext:randomBytes(48).toString('base64')}}),
      decrypt:async()=>Buffer.from(key)
    }});
    const policy={version:'test',digest:hash('test grant')};
    const service=new Coach(pool,privacy,policy);
    await pool.query(`INSERT INTO identity.documents(purpose,version,body,digest)
      SELECT purpose,'1','sample',encode(sha256(convert_to('sample','UTF8')),'hex')
      FROM unnest(ARRAY['health','terms']) purpose`);
    const accounts=[];
    for (const slot of [1,2,3,4]) {
      const session=token(),id=randomUUID(),trainerId=randomUUID(),referral=token();
      accounts.push({session,id,trainerId,referral});
      await pool.query(`INSERT INTO identity.users(id,birth_date,zone,role,status)
        VALUES ($1,'1990-01-01','UTC',$2,'active')`,[id,slot<=2?'participant':'trainer']);
      await pool.query(`INSERT INTO identity.beta_invites(slot,token_hash,user_id,claimed_at,expires_at)
        VALUES ($1,$2,$3,now(),now()+interval '168 hours')`,[slot,hash(token()),id]);
      await pool.query(`INSERT INTO identity.sessions(user_id,token_hash,slot,expires_at)
        VALUES($1,$2,1,now()+interval '1 hour')`,[id,hash(session)]);
      await pool.query(`INSERT INTO identity.consents(user_id,signer_id,purpose,version,digest,proof_id)
        SELECT $1,$1,purpose,version,digest,gen_random_uuid() FROM identity.documents`,[id]);
      if (slot>2) await pool.query('INSERT INTO identity.trainers(id,user_id,referral_code) VALUES($1,$2,$3)',[trainerId,id,referral]);
    }
    const a=accounts[0]!, b=accounts[1]!, t=accounts[2]!, t2=accounts[3]!;
    const link=randomUUID();
    const grant=(scope:string)=>pool.query(`INSERT INTO identity.consents(user_id,signer_id,purpose,version,digest,proof_id)
      VALUES($1,$1,$2,$3,$4,$5)`,[a.id,'coach:'+t.trainerId+':'+scope,policy.version,policy.digest,link]);
    await expect(service.activate(a.session,t.referral,link)).rejects.toMatchObject({status:403});
    await grant('link');
    const attempts=await Promise.allSettled([a,b,a].map(owner=>service.activate(owner.session,t.referral,link)));
    expect(attempts.map(x=>x.status)).toEqual(['fulfilled','rejected','fulfilled']);
    expect((await pool.query('SELECT FROM identity.trainer_clients')).rowCount).toBe(1);
    expect((await pool.query(`SELECT FROM public."Outbox" WHERE topic='coach.linked'`)).rowCount).toBe(1);
    await expect(service.card(t.session,link)).rejects.toMatchObject({status:403});
    for (const scope of ['plan','chat','proposal']) await grant(scope);
    const base=randomUUID();
    await pool.query(`WITH p AS (INSERT INTO health.plans(user_id,starts_on,ends_on,status)
      VALUES ($1,current_date-1,current_date+6,'active') RETURNING id)
      INSERT INTO health.plan_versions(id,plan_id,user_id,revision,profile_revision,reason,status,accepted_at)
      SELECT $2,id,$1,1,1,'private','active',now() FROM p`,[a.id,base]);
    await pool.query("INSERT INTO comms.conversations(user_id,kind) VALUES($1,'psych')",[a.id]);
    expect(await service.card(t.session,link)).toEqual({versionId:base,revision:1,items:[]});
    for (const outsider of [t2,b]) {
      await expect(service.card(outsider.session,link)).rejects.toMatchObject({status:404});
      await expect(service.history(outsider.session,link)).rejects.toMatchObject({status:404});
    }
    await expect(service.propose(t.session,link,randomUUID(),base,'Изменить время',' ')).rejects.toMatchObject({status:422});
    const proposal=randomUUID();
    await service.propose(t.session,link,proposal,base,'Изменить время','По просьбе участника');
    expect((await service.history(a.session,link))[0]).toMatchObject({reason:'По просьбе участника',base});
    expect((await pool.query("SELECT FROM health.plan_versions WHERE status='active' AND id=$1",[base])).rowCount).toBe(1);
    const msg=randomUUID();
    await service.send(t.session,link,msg,'Проверка');
    await service.send(t.session,link,msg,'Проверка');
    await expect(service.send(t.session,link,msg,'Изменено')).rejects.toMatchObject({status:409});
    expect((await service.history(a.session,link))).toHaveLength(2);
    expect((await pool.query('SELECT sealed FROM comms.messages')).rows.every(m=>!m.sealed.toString().includes('Проверка'))).toBe(true);
    await expect(service.revoke(b.session,link)).rejects.toMatchObject({status:404});
    await service.revoke(a.session,link);
    await service.revoke(a.session,link);
    await expect(service.history(t.session,link)).rejects.toMatchObject({status:404});
    await expect(service.send(t.session,link,msg,'Проверка')).rejects.toMatchObject({status:404});
    await expect(service.activate(a.session,t.referral,link)).rejects.toMatchObject({status:403});
    expect((await pool.query("SELECT FROM comms.conversations WHERE kind='trainer' AND closed_at IS NULL")).rowCount).toBe(0);
    expect((await pool.query("SELECT FROM comms.conversations WHERE kind='psych' AND closed_at IS NULL")).rowCount).toBe(1);
  } finally { await pool.end(); await server.stop(); }
},30000);
