import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {Privacy} from '../../server/privacy';
import {authorize,Denied,transaction} from '../identity/access';
import {support} from '../knowledge/psychology';

type Message={role:'user'|'assistant',content:string};
export type Provider={key:string,model:string};
const context=(ownerId:string,recordId:string)=>({ownerId,recordId,field:'message' as const});
async function history(db:PoolClient,userId:string,privacy:Privacy){
  const {rows:[owner]}=await db.query('SELECT sealed_name FROM pilot.passwords WHERE user_id=$1',[userId]);
  const name=owner.sealed_name?await privacy.open({ownerId:userId,recordId:userId,field:'name'},owner.sealed_name):'';
  const {rows}=await db.query("SELECT id,sealed FROM pilot.turns WHERE user_id=$1 AND status='complete' ORDER BY started_at DESC LIMIT 25",[userId]);
  const messages:Message[]=[];
  for(const row of rows.reverse()){
    const pair=JSON.parse(await privacy.open(context(userId,row.id),row.sealed));
    messages.push({role:'user',content:pair.question},{role:'assistant',content:pair.reply});
  }
  return {name,messages};
}
export function clean(message:string,name:string){
  if(typeof message!=='string'||!message.trim()||message.length>1000||
    /@|https?:|www\.|(?:\d[\s().+-]*){5}|pza_|[\u0000-\u0008\u000b-\u001f]|паспорт|снилс|меня зовут|мой адрес|дата рождения/iu.test(message))throw new Denied(422);
  let result=message.trim();
  for(const part of name.split(/\s+/).filter(Boolean)){
    const escaped=part.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    result=result.replace(new RegExp('(?<![\\p{L}\\p{N}])'+escaped+'(?![\\p{L}\\p{N}])','giu'),'[имя]');
  }
  return result;
}
export async function ask(provider:Provider,messages:Message[],send=fetch){
  const instruction='Ты ассистент Хилинга. Говори по-русски кратко и тепло, без давления. Помогай выстроить привычки и распорядок дня. '+
    'Предлагай один маленький шаг или уточни предпочтения. Не ставь диагнозы, не определяй психотип, не интерпретируй анализы, не назначай лекарства, диету или нагрузки. '+
    'При срочной опасности предложи немедленно обратиться в экстренную службу и к человеку рядом. Ты не меняешь план и не видишь файлы, анкету или имя. Не запрашивай личные данные. '+
    'Примеры подхода: '+[support.first.choice,support.anchor.steps,support.rest.why].join(' ');
  try{
    const response=await send('https://polza.ai/api/v1/chat/completions',{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+provider.key},
      body:JSON.stringify({model:provider.model,max_tokens:480,stream:false,messages:[{role:'system',content:instruction},...messages]})});
    if(!response.ok)throw new Denied(response.status===429?429:502);
    const data=await response.json(),choice=data?.choices?.[0],reply=choice?.message?.content;
    if(data?.model!==provider.model||choice?.finish_reason!=='stop'||typeof reply!=='string'||!reply.trim()||
      reply.length>4000||choice.message.tool_calls?.length||choice.message.refusal)throw new Denied(502);
    const cost=data.usage?.cost_rub;
    return {reply:reply.trim(),cost:Number.isFinite(cost)&&cost>=0?cost:null};
  }catch(error){throw error instanceof Denied?error:new Denied(502);}
}
export async function chat(sid:string,privacy:Privacy,provider:Provider|undefined,body?:Record<string,unknown>){
  const state=await transaction(async db=>{
    const {userId}=await authorize(db,sid,true,true);
    const prior=await history(db,userId,privacy);
    if(!body)return {prior};
    if(!provider)throw new Denied(503);
    if(Object.keys(body).length!==1||typeof body.message!=='string')throw new Denied(422);
    const question=clean(body.message,prior.name);
    const {rows:[usage]}=await db.query(`SELECT count(*)::int attempts,
      bool_or(status='pending' AND started_at>now()-interval '30 seconds') busy
      FROM pilot.turns WHERE user_id=$1 AND started_at>now()-interval '1 minute'`,[userId]);
    if(usage.busy)throw new Denied(409);
    if(usage.attempts>=8)throw new Denied(429);
    const id=randomUUID();
    await db.query("INSERT INTO pilot.turns(id,user_id,status) VALUES ($1,$2,'pending')",[id,userId]);
    return {prior,job:{id,userId,question,provider}};
  });
  if(!state.job)return {...state.prior,available:Boolean(provider)};
  const {id,userId,question}=state.job;
  try{
    // Do not hold an open transaction while waiting for the external service.
    const {reply,cost}=await ask(state.job.provider,[...state.prior.messages.slice(-6),{role:'user',content:question}]);
    return await transaction(async db=>{
      const actor=await authorize(db,sid,true,true);
      if(actor.userId!==userId)throw new Denied(403);
      const sealed=await privacy.seal(context(userId,id),JSON.stringify({question,reply}));
      await db.query("UPDATE pilot.turns SET status='complete',sealed=$3,cost=$4 WHERE user_id=$1 AND id=$2",[userId,id,sealed,cost]);
      return {...await history(db,userId,privacy),available:true};
    });
  }catch(error){
    await transaction(db=>db.query("UPDATE pilot.turns SET status='failed' WHERE user_id=$1 AND id=$2 AND status='pending'",[userId,id]));
    throw error;
  }
}
