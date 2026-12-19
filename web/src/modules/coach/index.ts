import type {Pool,PoolClient} from 'pg';
import type {Privacy} from '../../server/privacy';
import {Denied,hash,uuid} from '../identity/access';

type Scope='link'|'chat'|'proposal'|'plan';
type Link={owner:string,trainer:string,coach:string,thread:string};
type Entry={id:string,link:string,author:string,kind:'message'|'proposal',text:string,base?:string,reason?:string};

// No public entry point issues grants. A verified signature must already exist for
// each purpose, scoped to this trainer and single-use proof. The policy comes from
// the server's approved document registry, never from a client-supplied digest.
export class Coach {
  constructor(private pool:Pool,private privacy:Privacy,
    private policy:Readonly<{version:string,digest:string}>) {}

  private async tx<T>(key:string,link:string,work:(db:PoolClient,actor:string)=>Promise<T>) {
    if (!uuid.test(link)) throw new Denied(422);
    if (!/^[\w-]{43}$/.test(key)) throw new Denied(401);
    const db=await this.pool.connect();
    try {
      await db.query('BEGIN');
      const {rows:[session]}=await db.query(`SELECT u.id FROM identity.users u
        JOIN identity.sessions s ON s.user_id=u.id JOIN identity.beta_invites b ON b.user_id=u.id
        WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()
        AND s.last_seen>clock_timestamp()-interval '30 minutes' AND s.created_at>=b.claimed_at
        AND b.revoked_at IS NULL AND b.expires_at>clock_timestamp() AND u.status='active'
        AND u.role IN ('participant','trainer') FOR SHARE OF u,b,s`,[hash(key)]);
      if (!session) throw new Denied(401);
      const result=await work(db,session.id);
      await db.query('COMMIT');
      return result;
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    } finally { db.release(); }
  }

  private async grants(db:PoolClient,link:string,pair:Link,scopes:Scope[]) {
    if (!this.policy?.version || !/^[0-9a-f]{64}$/.test(this.policy.digest)) throw new Denied(403);
    const adults=await db.query(`SELECT u.id FROM identity.users u
      JOIN identity.beta_invites b ON b.user_id=u.id
      WHERE ((u.id=$1 AND u.role='participant') OR (u.id=$2 AND u.role='trainer'))
      AND b.revoked_at IS NULL AND b.expires_at>clock_timestamp() AND u.status='active'
      AND u.birth_date<=((now() AT TIME ZONE u.zone)::date-interval '18 years')::date
      FOR SHARE OF u,b`,[pair.owner,pair.coach]);
    if (adults.rowCount!==2) throw new Denied(403);
    const signed=await db.query(`SELECT c.user_id,c.purpose FROM identity.consents c
      JOIN identity.documents d USING(purpose,version,digest)
      WHERE ((c.user_id=$1 AND c.purpose IN ('terms','health')) OR (c.user_id=$2 AND c.purpose='terms'))
      AND c.user_id=c.signer_id AND c.revoked_at IS NULL AND c.signed_at<=now() AND d.published_at<=now()
      FOR SHARE OF c,d`,[pair.owner,pair.coach]);
    if (new Set(signed.rows.map(r=>r.user_id+r.purpose)).size!==3) throw new Denied(403);
    const required=[...new Set(['link',...scopes])].map(s=>'coach:'+pair.trainer+':'+s);
    const approvals=await db.query(`SELECT purpose FROM identity.consents
      WHERE user_id=$1 AND signer_id=$1 AND proof_id=$2 AND purpose=ANY($3)
      AND version=$4 AND digest=$5 AND signed_at<=now() AND revoked_at IS NULL FOR SHARE`,
      [pair.owner,link,required,this.policy.version,this.policy.digest]);
    if (approvals.rowCount!==required.length) throw new Denied(403);
  }

  async activate(key:string,referral:string,proof:string) {
    return this.tx(key,proof,async(db,actor)=>{
      if (!referral || referral.length>256) throw new Denied(403);
      const {rows:[trainer]}=await db.query('SELECT id,user_id FROM identity.trainers WHERE referral_code=$1 FOR SHARE',[referral]);
      if (!trainer) throw new Denied(403);
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,1))',[proof.toLowerCase()]);
      await this.grants(db,proof,{owner:actor,trainer:trainer.id,coach:trainer.user_id,thread:''},[]);
      const result=await db.query(`INSERT INTO identity.trainer_clients(id,user_id,trainer_id)
        VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,[proof,actor,trainer.id]);
      if (result.rowCount) {
        await db.query("INSERT INTO comms.conversations(user_id,kind,link_id) VALUES($1,'trainer',$2)",[actor,proof]);
        await db.query(`INSERT INTO public."Outbox"(id,topic,"entityId",revision)
          VALUES(gen_random_uuid(),'coach.linked',$1,1)`,[proof]);
      } else {
        const same=await db.query(`SELECT FROM identity.trainer_clients WHERE id=$1 AND user_id=$2
          AND trainer_id=$3 AND revoked_at IS NULL FOR UPDATE`,[proof,actor,trainer.id]);
        if (!same.rowCount) throw new Denied(409);
      }
      return {linkId:proof};
    });
  }

  private async access(db:PoolClient,actor:string,link:string,scopes:Scope[],trainerOnly=false):Promise<Link> {
    const {rows}=await db.query<Link>(`SELECT l.user_id AS owner,t.user_id AS coach,t.id AS trainer,c.id AS thread
      FROM identity.trainer_clients l JOIN identity.trainers t ON t.id=l.trainer_id
      JOIN comms.conversations c ON c.user_id=l.user_id AND c.link_id=l.id
      WHERE l.id=$1 AND l.revoked_at IS NULL AND l.since<=clock_timestamp()
      AND c.kind='trainer' AND c.closed_at IS NULL AND (t.user_id=$2 OR (NOT $3 AND l.user_id=$2))
      FOR UPDATE OF l`,[link,actor,trainerOnly]);
    if (rows.length!==1) throw new Denied(404);
    const pair=rows[0]!;
    await this.grants(db,link,pair,scopes);
    await db.query(`INSERT INTO audit.access_log(actor_ref,subject_ref,role,purpose,resource,decision)
      VALUES($1,$2,$3,'coach',$4,'allow')`,[actor,pair.owner,actor===pair.coach?'trainer':'participant',scopes.join('+')]);
    return pair;
  }

  private async active(db:PoolClient,owner:string) {
    const {rows:[version]}=await db.query(`SELECT v.id,v.revision FROM health.plan_versions v
      JOIN health.plans p ON p.id=v.plan_id AND p.user_id=v.user_id
      JOIN identity.users u ON u.id=p.user_id WHERE v.user_id=$1 AND v.status='active'
      AND v.accepted_at IS NOT NULL AND p.status='active'
      AND (now() AT TIME ZONE u.zone)::date BETWEEN p.starts_on AND p.ends_on FOR SHARE OF v,p`,[owner]);
    if (!version) throw new Denied(409);
    return version;
  }

  async card(key:string,link:string) {
    return this.tx(key,link,async(db,actor)=>{
      const {owner}=await this.access(db,actor,link,['plan'],true);
      const version=await this.active(db,owner);
      const items=await db.query(`SELECT weekday,position,section FROM health.plan_items
        WHERE user_id=$1 AND version_id=$2 AND section IN ('training','nutrition','lifestyle','practice')
        ORDER BY weekday,position`,[owner,version.id]);
      return {versionId:version.id as string,revision:version.revision as number,items:items.rows};
    });
  }

  send(key:string,link:string,id:string,text:string) {
    return this.write(key,link,id,text);
  }

  propose(key:string,link:string,id:string,base:string,text:string,reason:string) {
    if (!uuid.test(base) || typeof reason!=='string' || !reason.trim() || reason.length>1000)
      return Promise.reject(new Denied(422));
    return this.write(key,link,id,text,{base,reason});
  }

  private async write(key:string,link:string,id:string,text:string,proposal?:{base:string,reason:string}) {
    if (!uuid.test(id) || typeof text!=='string' || !text.trim() || text.length>4000) throw new Denied(422);
    return this.tx(key,link,async(db,actor)=>{
      const pair=await this.access(db,actor,link,proposal?['plan','chat','proposal']:['chat'],!!proposal);
      if (proposal && (await this.active(db,pair.owner)).id!==proposal.base) throw new Denied(409);
      const entry:Entry={id,link,author:actor,kind:proposal?'proposal':'message',text,...proposal};
      const {rows:[existing]}=await db.query(`SELECT id,sealed,conversation_id FROM comms.messages
        WHERE user_id=$1 AND request_id=$2`,[pair.owner,id]);
      const recordId=existing?.id ?? crypto.randomUUID();
      const context={recordId,ownerId:pair.owner,field:'message' as const};
      if (existing) {
        if (existing.conversation_id!==pair.thread ||
            await this.privacy.open(context,existing.sealed.toString())!==JSON.stringify(entry)) throw new Denied(409);
        return {id};
      }
      const sealed=await this.privacy.seal(context,JSON.stringify(entry));
      await db.query(`INSERT INTO comms.messages(id,user_id,conversation_id,sender,sealed,key_version,request_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7)`,[recordId,pair.owner,pair.thread,actor===pair.coach?'trainer':'participant',
          Buffer.from(sealed),JSON.parse(sealed)[2],id]);
      return {id};
    });
  }

  async history(key:string,link:string) {
    return this.tx(key,link,async(db,actor)=>{
      const pair=await this.access(db,actor,link,['chat']);
      const {rows}=await db.query(`SELECT id,sealed FROM comms.messages
        WHERE conversation_id=$1 AND user_id=$2 ORDER BY created_at DESC,id DESC LIMIT 25`,[pair.thread,pair.owner]);
      const entries:Entry[]=[];
      for (const row of rows.reverse()) {
        const json=await this.privacy.open({ownerId:pair.owner,recordId:row.id,field:'message'},row.sealed.toString());
        const entry:Entry=JSON.parse(json);
        if (entry.link!==link || ![pair.coach,pair.owner].includes(entry.author)) throw new Denied(403);
        if (entry.kind==='proposal') await this.grants(db,link,pair,['plan','proposal']);
        entries.push(entry);
      }
      return entries;
    });
  }

  async revoke(key:string,link:string) {
    return this.tx(key,link,async(db,actor)=>{
      const found=await db.query(`SELECT trainer_id,revoked_at FROM identity.trainer_clients
        WHERE id=$1 AND user_id=$2 FOR UPDATE`,[link,actor]);
      if (!found.rowCount) throw new Denied(404);
      if (found.rows[0].revoked_at) return;
      await db.query('UPDATE identity.trainer_clients SET revoked_at=now() WHERE id=$1',[link]);
      await db.query(`UPDATE identity.consents SET revoked_at=now() WHERE proof_id=$1 AND user_id=$2
        AND purpose LIKE $3 AND revoked_at IS NULL`,[link,actor,'coach:'+found.rows[0].trainer_id+':%']);
      await db.query(`UPDATE comms.conversations SET closed_at=now()
        WHERE link_id=$1 AND user_id=$2 AND kind='trainer' AND closed_at IS NULL`,[link,actor]);
      await db.query("SELECT pg_notify('coach_closed',$1)",[link]);
    });
  }
}
