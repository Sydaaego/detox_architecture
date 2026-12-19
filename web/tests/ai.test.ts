import {it,expect,vi} from 'vitest';
import {TrialGateway,type Policy} from '../src/modules/ai/trial';

const policy:Policy={approved:true,region:'RU',processor:'fixture',model:'synthetic-1',revision:'a',budget:10};
const request={role:'daily',candidates:['checkIn']};
const ok=async()=>({status:200,complete:true,cost:8,body:'{"choice":"checkIn"}'});
const permitted=()=>true;
it.each([{approved:false},{region:'US'},{processor:''},{model:''},{revision:''}])('makes no request after policy change %j',async p=>{
  const send=vi.fn(ok);
  const gate=new TrialGateway(()=>({...policy,...p}),policy,send);
  expect(await gate.run('x',10,request,permitted)).toBe('off');
  expect(send).not.toHaveBeenCalled();
});
it.each([{...request,document:'SECRET-77'},{...request,candidates:['SECRET-77']},{role:'daily',chat:'SECRET-77'}])('never sends free text',async data=>{
  const send=vi.fn(ok);
  expect(await new TrialGateway(()=>policy,policy,send).run('a',10,data,permitted)).toBe('invalid');
  expect(send).not.toHaveBeenCalled();
});
it.each(['{','{}','{"choice":"unknown"}','{"choice":"checkIn","text":"x"}','{"choice":"checkIn","choice":"checkIn"}'])('withholds invalid output %s',async body=>{
  const gate=new TrialGateway(()=>policy,policy,async()=>({...await ok(),body}));
  expect(await gate.run('a',10,request,permitted)).toBe('invalid');
});
it.each([401,403,429,500,503])('handles provider status %i once',async status=>{
  const send=vi.fn(async()=>({...await ok(),status}));
  const gate=new TrialGateway(()=>policy,policy,send);
  expect(await gate.run('a',10,request,permitted)).toBe('http'+status);
  await gate.run('a',10,request,permitted);
  expect(send).toHaveBeenCalledTimes(1);
});
it('serializes competing reserves, checks consent on return and retains uncertain cost',async()=>{
  let enabled=true;
  const send=vi.fn(async()=>{await Promise.resolve();enabled=false;return ok();});
  const gate=new TrialGateway(()=>policy,policy,send);
  expect(await Promise.all(['a','b'].map(id=>gate.run(id,10,request,()=>enabled)))).toEqual(['revoked','budget']);
  expect(gate.remaining).toBe(2);
  expect(send).toHaveBeenCalledOnce();
  const slow=new TrialGateway(()=>policy,policy,()=>new Promise(()=>{}),10);
  expect(await slow.run('y',10,request,permitted)).toBe('uncertain');
  expect(slow.remaining).toBe(0);
});
it('allows only complete choices and does not include the local operation id',async()=>{
  const send=vi.fn(ok);
  const gate=new TrialGateway(()=>policy,policy,send);
  expect(await gate.run('PRIVATE-ID',10,request,permitted)).toBe('checkIn');
  expect(JSON.stringify(send.mock.calls)).not.toContain('PRIVATE-ID');
  expect(await gate.run('PRIVATE-ID',10,request,permitted)).toBe('duplicate');
  const cut=new TrialGateway(()=>policy,policy,async()=>({...await ok(),complete:false}));
  expect(await cut.run('x',10,request,permitted)).toBe('invalid');
});
