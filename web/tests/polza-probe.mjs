import test from 'node:test';
import assert from 'node:assert/strict';
import {probe} from '../scripts/polza.mjs';
const model='test/example',key='test-fixture-only';
const choice={message:{content:'{"choice":"checkIn"}'},finish_reason:'stop'};
const good={model,choices:[choice],usage:{cost_rub:0.01}};
test('one synthetic request, fixed destination and strict result',async()=>{
  let calls=0;
  const result=await probe(key,model,async(url,request)=>{
    calls++;
    assert.equal(url,'https://polza.ai/api/v1/chat/completions');
    assert.equal(request.redirect,'error');
    assert(!request.body.includes(key));
    assert.equal(JSON.parse(request.body).messages.length,1);
    return Response.json(good);
  });
  assert.equal(calls,1);
  assert.equal(result.costRub,0.01);
});
for(const [name,patch] of Object.entries({
  cost:{usage:{}},model:{model:'other'},partial:{choices:[{...choice,finish_reason:'length'}]},
  duplicate:{choices:[{...choice,message:{content:'{"choice":"x","choice":"checkIn"}'}}]},
  injection:{choices:[{...choice,message:{content:'{"choice":"checkIn","advice":"x"}'}}]},
  tool:{choices:[{...choice,message:{...choice.message,tool_calls:[{}]}}]}
}))test(name,()=>assert.rejects(probe(key,model,async()=>Response.json({...good,...patch}))));
for(const status of [401,403,429,500])test(String(status),async()=>{
  let calls=0;
  await assert.rejects(probe(key,model,async()=>{calls++;return new Response(null,{status});}));
  assert.equal(calls,1);
});
