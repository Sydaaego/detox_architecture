import {trainer} from '../modules/coach/pilot';
import {ageAt,authorize,Denied,token,transaction,uuid} from '../modules/identity/access';
import {challenge,keys,verify,type Delivery} from '../modules/identity/proof';
import {randomUUID} from 'node:crypto';
import {passwordLogin,displayName} from '../modules/identity/password';
import {guidance} from '../modules/knowledge';
import {interview,readCurrent} from '../modules/interview';
import {week} from '../modules/plan/week';
import {catalog,favorite} from '../modules/shop';
import {check} from '../modules/tracker';
import {sleepJournal} from '../modules/tracker/sleep';
import {readLabUpload,storeLabUpload,manualLabLine} from '../modules/labs/upload';
import {reviewLab} from '../modules/labs';
import {chat,type Provider} from '../modules/ai/pilot';
import {readPilotLab,storePilotLab,listPilotLabs,openPilotLab,deletePilotLab} from '../modules/labs/pilot';
import type {Privacy} from './privacy';

export type Services={origin:string,ip?:string,delivery?:Delivery,privacy?:Privacy,labDirectory?:string,pilot?:Buffer,provider?:Provider};

const cookie=(name:string,value:string,age:number)=>
  name+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+age;

export async function api(req:Request,services:Services){
  const SID=services.pilot?'__Host-hiling-pilot':'__Host-hiling';
  const FLOW=services.pilot?'__Host-flow-pilot':'__Host-flow';
  const headers=new Headers({'Cache-Control':'private, no-store','Vary':'Cookie'});
  const send=(data:unknown,status=200)=>Response.json(data,{headers,status});
  try{
    const url=new URL(req.url);
    const route=url.pathname.slice('/api/v1'.length);
    const method=req.method;
    const command=method+' '+route;
    const cookies=new Map((req.headers.get('cookie')||'').split(';').map(pair=>{
      const [k,v]=pair.trim().split('=');return [k,v];
    }));
    const sid=cookies.get(SID)||'';
    const client=cookies.get(FLOW)||'';
    if(url.search||!url.pathname.startsWith('/api/v1/'))throw new Denied(422);
    if(command==='GET /auth/flow'){
      const csrf=/^[A-Za-z0-9_-]{43}$/.test(client)?client:token();
      headers.append('Set-Cookie',cookie(FLOW,csrf,3600));
      return send({csrf,available:Boolean(services.delivery||services.pilot),...(services.pilot?{pilot:true}:{})});
    }
    if(services.pilot && (route.startsWith('/consents')||
      route.startsWith('/onboarding/')||route==='/auth/challenges'||route==='/auth/verify'))throw new Denied(403);
    let body:Record<string,unknown>={};
    if(method!=='GET'){
      if(!services.origin||req.headers.get('origin')!==services.origin||!client||client!==req.headers.get('x-csrf-token')
        )throw new Denied(403);
      if(command==='POST /labs/uploads'){
        const privacy=services.privacy;
        if(services.pilot&&privacy){
          await transaction(db=>authorize(db,sid,true,true));
          const file=await readPilotLab(req);
          return send(await transaction(async db=>storePilotLab(db,await authorize(db,sid,true,true),file,privacy)));
        }
        if(!privacy||!services.labDirectory)throw new Denied(503);
        await transaction(db=>authorize(db,sid));
        const file=await readLabUpload(req);
        return send(await transaction(async db=>storeLabUpload(db,await authorize(db,sid),file,privacy,services.labDirectory)));
      }
      if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))throw new Denied(403);
      if(Number(req.headers.get('content-length'))>65536)throw new Denied(413);
      const reader=req.body?.getReader();
      if(!reader)throw new Denied(422);
      const parts:Uint8Array[]=[];
      let size=0;
      for(;;){
        const {done,value}=await reader.read();
        if(done)break;
        size+=value.length;
        if(size>65536){await reader.cancel();throw new Denied(413);}
        parts.push(value);
      }
      try{body=JSON.parse(Buffer.concat(parts).toString());}catch{throw new Denied(422);}
      if(!body||typeof body!=='object'||Array.isArray(body))throw new Denied(422);
    }
    if(command==='POST /auth/password'){
      if(!services.pilot||!services.ip||!services.privacy)throw new Denied(503);
      const session=await passwordLogin(body,services.ip,services.pilot,services.privacy);
      headers.append('Set-Cookie',cookie(SID,session,86400));
      return send({verified:true});
    }
    if(services.pilot&&services.privacy){
      const privacy=services.privacy;
      if(command==='GET /chat'||command==='POST /chat')
        return send(await chat(sid,privacy,services.provider,method==='POST'?body:undefined));
      if(route.startsWith('/labs/')){
        const match=route.match(/^\/labs\/uploads\/([^/]+)$/);
        if(command==='GET /labs/uploads')
          return send(await transaction(async db=>listPilotLabs(db,await authorize(db,sid,true,true))));
        if(match&&method==='DELETE'){
          keys(body);
          return send(await transaction(async db=>deletePilotLab(db,await authorize(db,sid,true,true),match[1]!)));
        }
        if(match&&method==='GET'){
          const {mime,bytes}=await transaction(async db=>openPilotLab(db,await authorize(db,sid,true,true),match[1]!,privacy));
          const ext=mime==='application/pdf'?'pdf':mime==='image/png'?'png':'jpg';
          headers.set('Content-Type',mime);
          headers.set('Content-Disposition','attachment; filename="lab.'+ext+'"');
          headers.set('X-Content-Type-Options','nosniff');
          return new Response(new Uint8Array(bytes),{headers});
        }
        throw new Denied(403);
      }
    }
    if(['POST /auth/challenges','POST /auth/verify','POST /consents'].includes(command)){
      if(!services.delivery||!services.ip)throw new Denied(503);
      if(route==='/auth/challenges')return send(await challenge(services.delivery,client,services.ip,sid,body));
      const result=await verify(services.delivery,client,sid,body,route==='/consents');
      if(result.session){
        headers.append('Set-Cookie',cookie(SID,result.session,86400));
        return send({verified:true});
      }
      return send(result.consent);
    }
    const result=await transaction(async db=>{
      const limited=['GET /sessions','POST /logout','PUT /onboarding/birth','GET /consents'].includes(command)
        ||/^DELETE \/sessions\/[^/]+$|^POST \/consents\/[^/]+\/revoke$/.test(command);
      const actor=await authorize(db,sid,!limited,Boolean(services.pilot));
      const {userId,sessionId}=actor;
      if(command==='GET /sessions'){
        const {rows}=await db.query(`SELECT id,slot,id=$2 AS current,expires_at FROM identity.sessions WHERE user_id=$1
          AND revoked_at IS NULL AND expires_at>now() AND last_seen>now()-interval '30 minutes' ORDER BY slot`,[userId,sessionId]);
        return {devices:rows,revision:actor.revision,age:actor.age,zone:actor.zone};
      }
      if(command==='POST /logout'||(method==='DELETE'&&limited)){
        keys(body);
        const id=method==='POST'?sessionId:route.split('/')[2]!;
        if(!uuid.test(id))throw new Denied(422);
        const changed=await db.query('UPDATE identity.sessions SET revoked_at=now() WHERE user_id=$1 AND id=$2 RETURNING id',[userId,id]);
        if(!changed.rowCount)throw new Denied(404);
        if(id===sessionId)headers.append('Set-Cookie',cookie(SID,'',0));
        return {revoked:true};
      }
      if(command==='PUT /onboarding/birth'){
        keys(body,'birth','zone','revision');
        if(typeof body.birth!=='string'||typeof body.zone!=='string')throw new Denied(422);
        const age=ageAt(body.birth,body.zone);
        if(actor.revision!==body.revision||actor.age!==null)throw new Denied(409);
        await db.query('UPDATE identity.users SET birth_date=$2,zone=$3,revision=revision+1 WHERE id=$1',[userId,body.birth,body.zone]);
        return {age,route:age<14?'blocked':age<18?'guardian':'consents'};
      }
      if(command==='GET /consents'){
        const documents=(await db.query(`SELECT d.purpose,d.version,d.body,d.digest,
          (SELECT c.id FROM identity.consents c WHERE c.user_id=$1 AND c.signer_id=$1
          AND c.purpose=d.purpose AND c.version=d.version AND c.digest=d.digest AND c.revoked_at IS NULL
          ORDER BY signed_at DESC LIMIT 1) AS signed FROM identity.documents d WHERE d.published_at<=now() ORDER BY d.purpose`,[userId])).rows;
        return {documents};
      }
      if(limited&&route.startsWith('/consents/')){
        keys(body,'revision');
        const id=route.split('/')[2]!;
        if(!uuid.test(id))throw new Denied(422);
        const {rows:[consent]}=await db.query('SELECT purpose,revoked_at FROM identity.consents WHERE id=$1 AND user_id=$2',[id,userId]);
        if(!consent)throw new Denied(404);
        if(consent.revoked_at)return {revoked:true};
        if(body.revision!==actor.revision)throw new Denied(409);
        await db.query('UPDATE identity.consents SET revoked_at=now() WHERE purpose=$1 AND user_id=$2 AND revoked_at IS NULL',[consent.purpose,userId]);
        await db.query("UPDATE identity.users SET revision=revision+1,status=CASE WHEN $2='marketing' THEN status ELSE 'pending' END WHERE id=$1",[userId,consent.purpose]);
        return {revoked:true};
      }
      if(services.pilot&&route==='/pilot/favorites'){
        if(method==='PUT'){
          keys(body,'product','favorite');
          const {product,favorite}=body;
          if(typeof product!=='string'||!/^p([1-9]|1[0-2])$/.test(product)||typeof favorite!=='boolean')throw new Denied(422);
          await db.query(favorite?
            'INSERT INTO pilot.shop_favorites(user_id,product) VALUES ($1,$2) ON CONFLICT DO NOTHING':
            'DELETE FROM pilot.shop_favorites WHERE user_id=$1 AND product=$2',[userId,product]);
        }else if(method!=='GET')throw new Denied(404);
        const {rows}=await db.query('SELECT product FROM pilot.shop_favorites WHERE user_id=$1 ORDER BY product',[userId]);
        return {products:rows.map(row=>row.product)};
      }
      if(command==='GET /shop')return catalog(db,userId);
      const like=command.match(/^PUT \/shop\/favorites\/([^/]+)$/);
      if(like){
        keys(body,'favorite');
        return favorite(db,userId,like[1]!,body.favorite);
      }
      const privacy=services.privacy;
      if(!privacy)throw new Denied(503);
      if(services.pilot&&route==='/pilot/trainer'&&['GET','POST'].includes(method)){
        return trainer(db,userId,privacy,method==='POST'?body:undefined);
      }
      if(services.pilot&&(command==='GET /profile/sleep'||command==='PUT /profile/sleep'))
        return sleepJournal(db,actor,privacy,method==='PUT'?body:undefined);
      if(services.pilot&&command==='PUT /profile/name'){
        keys(body,'name');
        const name=displayName(body.name);
        const sealed=await privacy.seal({ownerId:userId,recordId:userId,field:'name'},name);
        await db.query('UPDATE pilot.passwords SET sealed_name=$2 WHERE user_id=$1',[userId,sealed]);
        return {name};
      }
      if(services.pilot&&(command==='GET /guidance'||command==='PUT /guidance'||command==='PUT /guidance/day')){
        const {active}=await week(db,actor,'get',{},privacy);
        if(!active)throw new Denied(409);
        const context={ownerId:userId,recordId:active.id,field:'profile' as const};
        let preferences:Record<string,unknown>={style:'choice',stress:'usual'};
        if(command!=='PUT /guidance'){
          const {rows:[saved]}=await db.query('SELECT sealed FROM pilot.preferences WHERE user_id=$1 AND version_id=$2',[userId,active.id]);
          if(saved)preferences=JSON.parse(await privacy.open(context,saved.sealed));
        }else preferences=body;
        keys(preferences,'style','stress');
        const {style,stress}=preferences;
        if((style!=='choice'&&style!=='steps'&&style!=='why')||(stress!=='usual'&&stress!=='high'))throw new Denied(422);
        if(command==='PUT /guidance'){
          const sealed=await privacy.seal(context,JSON.stringify({style,stress}));
          await db.query(`INSERT INTO pilot.preferences(user_id,version_id,sealed) VALUES ($1,$2,$3)
            ON CONFLICT (user_id,version_id) DO UPDATE SET sealed=EXCLUDED.sealed`,[userId,active.id,sealed]);
        }
        const profile=await readCurrent(db,actor,privacy);
        const guide=guidance(profile,{style,stress});
        const choiceContext=(recordId:string)=>({ownerId:userId,recordId,field:'plan' as const});
        if(command==='PUT /guidance/day'){
          keys(body,'version','weekday','exercise');
          const {weekday,exercise}=body;
          if(body.version!==active.id)throw new Denied(409);
          if(typeof weekday!=='number'||!guide.days.includes(weekday)||
            (exercise!==null&&!guide.exercises.some(e=>e.id===exercise)))throw new Denied(422);
          const day=new Intl.DateTimeFormat('sv-SE',{timeZone:actor.zone!}).format(new Date());
          const offset=(weekday-(new Date(active.startsOn+'T12:00:00Z').getUTCDay()||7)+7)%7;
          const scheduled=new Date(Date.parse(active.startsOn)+offset*86400000).toISOString().slice(0,10);
          if(scheduled<day)throw new Denied(409);
          await db.query('DELETE FROM pilot.day_choices WHERE user_id=$1 AND version_id=$2 AND weekday=$3',[userId,active.id,weekday]);
          if(exercise!==null){
            const id=randomUUID();
            const sealed=await privacy.seal(choiceContext(id),JSON.stringify({exercise,weekday,version:active.id}));
            await db.query('INSERT INTO pilot.day_choices(user_id,version_id,weekday,id,sealed) VALUES($1,$2,$3,$4,$5)',
              [userId,active.id,weekday,id,sealed]);
          }
        }
        const {rows}=await db.query('SELECT id,weekday,sealed FROM pilot.day_choices WHERE user_id=$1 AND version_id=$2',[userId,active.id]);
        const choices:Record<number,string>={};
        for(const row of rows){
          const item=JSON.parse(await privacy.open(choiceContext(row.id),row.sealed));
          if(item.version!==active.id||item.weekday!==row.weekday)throw new Denied(409);
          if(guide.days.includes(item.weekday)&&guide.exercises.some(e=>e.id===item.exercise))choices[item.weekday]=item.exercise;
          else if(command==='PUT /guidance')await db.query('DELETE FROM pilot.day_choices WHERE user_id=$1 AND id=$2',[userId,row.id]);
        }
        return {style,stress,...guide,choices};
      }
      if(command==='POST /labs/manual')return manualLabLine(db,actor,body,privacy,services.labDirectory);
      if(command==='POST /labs/confirm')return reviewLab(db,actor,'confirm',body,privacy);
      const lab=command.match(/^GET \/labs\/uploads\/([^/]+)\/lines\/(\d+)$/);
      if(lab)return reviewLab(db,actor,'get',{uploadId:lab[1],lineNo:Number(lab[2])},privacy);
      if(['GET /interview','PATCH /interview','POST /interview/confirm'].includes(command))
        return interview(db,actor,method==='GET'?'get':method==='PATCH'?'patch':'confirm',body,privacy);
      const decision=command.match(/^POST \/plan\/proposals\/([^/]+)\/decision$/);
      if(command==='GET /plan'||command==='POST /plan/proposals'||decision){
        if(decision){
          if('proposalId' in body)throw new Denied(422);
          body.proposalId=decision[1];
        }
        const state=await week(db,actor,decision?'decision':method==='GET'?'get':'propose',body,privacy);
        const checks=state.active?(await db.query(`SELECT habit_id AS id,value::int AS count,revision FROM activity.habit_checks
          WHERE user_id=$1 AND version_id=$2 AND cancelled_at IS NULL`,[userId,state.active.id])).rows:[];
        return {...state,checks};
      }
      const mark=command.match(/^PUT \/checks\/([^/]+)$/);
      if(mark){
        const state=await week(db,actor,'get',{},privacy);
        if(!state.active)throw new Denied(409);
        return check(db,actor,mark[1]!,req.headers.get('idempotency-key')||'',body);
      }
      throw new Denied(404);
    });
    return send(result);
  }catch(e){
    if(process.env.NODE_ENV==='test'&&!(e instanceof Denied))console.error('API dependency failure', (e as {code?:string})?.code?.match(/^[0-9A-Z]{5}$/)?.[0]||'unknown');
    return send({error:'request_failed'},e instanceof Denied?e.status:503);
  }
}
