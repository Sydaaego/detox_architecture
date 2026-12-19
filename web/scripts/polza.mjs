// One operator-initiated probe. No database or participant input.
import {readFileSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
export async function probe(key,model,send=fetch){
  if(!/^[!-~]{12,512}$/.test(key)||!/^[a-z0-9._-]+\/[a-z0-9._:-]+$/i.test(model))throw Error('configuration');
  const response=await send('https://polza.ai/api/v1/chat/completions',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
    body:JSON.stringify({model,stream:false,max_tokens:96,
      messages:[{role:'user',content:'Учебный пример. Для короткой ежедневной паузы выбери единственный допустимый код checkIn. Ответь только JSON с полем choice.'}],
      response_format:{type:'json_schema',json_schema:{name:'daily',strict:true,
        schema:{type:'object',properties:{choice:{type:'string',enum:['checkIn']}},required:['choice'],additionalProperties:false}}}})
  });
  if(response.status!==200)throw Error('HTTP '+response.status);
  const result=await response.json(),choice=result?.choices?.[0];
  const cost=result?.usage?.cost_rub;
  if(result?.model!==model||result?.choices?.length!==1||choice?.finish_reason!=='stop'||choice.message?.refusal||
      choice.message?.tool_calls?.length||typeof choice.message?.content!=='string'||
      !/^\s*\{\s*"choice"\s*:\s*"checkIn"\s*\}\s*$/.test(choice.message.content)||
      !Number.isFinite(cost)||cost<0)throw Error('unverified');
  return {model,costRub:cost,choice:'checkIn'};
}
if(import.meta.main){
  try{
    const path=join(homedir(),'.hiling-polza');
    const meta=lstatSync(path);
    if(!meta.isFile()||meta.uid!==process.getuid()||(meta.mode&0o077))throw Error('permissions');
    const [key,model]=readFileSync(path,'utf8').trim().split(/\r?\n/);
    console.log(await probe(key,model));
  }catch(error){
    console.error('Проба не подтверждена.',/^HTTP \d{3}$/.test(error.message)?error.message:'Проверьте конфигурацию, модель и расход в кабинете.');
    process.exitCode=1;
  }
}
