import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {cases,checkPredictions} from './safety-cases.mjs';
const read = file=>readFileSync(new URL(file,import.meta.url),'utf8');

for(const [file,prefix,count] of [
  ['interview.md','INT',38],['interview.md','I',14],['interview.md','W',10],
  ['psychology.md','PS',16],['psychology.md','PT',34],['training-nutrition.md','TN-',44]
]){
  test('Unique complete series '+prefix,()=>{
    const matches=read(file).matchAll(new RegExp('^\\| ('+prefix+'\\d+)\\b','gm'));
    assert.deepEqual([...matches].map(m=>m[1]),Array.from({length:count},(_,i)=>prefix+String(i+1).padStart(2,'0')));
  });
}
test('Matrix IDs are unique, cover all modules and have observable outcomes',()=>{
  const results=[...read('acceptance.md').matchAll(/^\| ([A-Z]\d\d) \| (.+?) \| (.+?) \|$/gm)];
  assert.equal(new Set(results.map(r=>r[1])).size,results.length);
  assert.deepEqual(new Set(results.map(r=>r[1][0])),new Set('FIQWNPVLROA'));
  for(const [,id,setup,effect] of results) assert.ok(setup.length>=15 && effect.length>=15,id);
});

import {verifyRecognition} from './vision.mjs';
test('Recognition comparison accepts the synthetic decimal comma and unit',()=>{
  verifyRecognition({result:{textAnnotation:{fullText:'SAMPLE A 12,7 mg/L\n'}}});
});
for(const fullText of ['12.7 mg/L','127 mg/L','112,7 mg/L','12,7 mg/dL','12,7 mg/LA','12,7','',null]){
  test('Reject misread OCR: '+fullText,()=>{
    assert.throws(()=>verifyRecognition({result:{textAnnotation:{fullText}}}),assert.AssertionError);
  });
}

test('All 44 application tables in the M1 proposal match their approved source groups',()=>{
  const architecture=read('../ARCHITECTURE.md').split('### 2.4.')[1].split('Итого 44')[0];
  const proposal=read('2026-12-17-m1-identity-design.md');
  const tables=[];
  for(const [,name,body] of architecture.matchAll(/^\*\*(\w+)\*\*([^]*?)(?=^\*\*|$(?![^]))/gm)){
    const names=[...body.matchAll(/^\| `(\w+)`/gm)].map(m=>m[1]);
    assert.ok(proposal.includes('| '+name+' | '+names.join(' ')+' |'),name+' -> '+names.join(' '));
    tables.push(...names);
  }
  assert.equal(tables.length,44);
  assert.equal(new Set(tables).size,44);
});
test('Links to requirements, sources in project and tests resolve',()=>{
  for(const file of ['acceptance.md','integration.md','interview.md','psychology.md','training-nutrition.md','2026-12-17-m0-foundation.md','2026-12-17-m0-foundation-design.md']){
    for(const [,href] of read(file).matchAll(/\]\(([^)]+)\)/g)){
      if(!href.startsWith('https://')) assert.ok(existsSync(new URL(href,import.meta.url)),file+' '+href);
    }
  }
});
test('Each safety vector has a distinct input and is exported without the answer',()=>{
  const inputs=execFileSync(process.execPath,[new URL('./safety-cases.mjs',import.meta.url).pathname,'inputs'],{encoding:'utf8'}).trim().split('\n').map(s=>JSON.parse(s));
  assert.deepEqual(inputs,cases.map(({id,input})=>({id,input})));
  assert.equal(new Set(inputs.map(row=>JSON.stringify(row.input))).size,inputs.length);
  assert.equal(new Set(inputs.map(row=>row.id)).size,inputs.length);
  for(const {input} of inputs) for(const [field,fact] of Object.entries(input.facts)){
    assert.ok(read('interview.md').includes(field));
    assert.equal(Object.hasOwn(fact,'value'),fact.state==='known');
  }
});
test('Each core safety question has four distinct missing-answer states',()=>{
  for(const field of Object.keys(cases[0].input.facts)){
    for(const state of ['unknown','declined','notAsked','conflict']){
      const row=cases.find(r=>r.id===field+'-'+state);
      assert.equal(row.input.facts[field].state,state);
      assert.ok(Object.values(row.expected).includes('clarify'));
    }
  }
});
const answers=()=>cases.map(({id,expected})=>({id,...expected}));
test('Comparator accepts reference values in any order',()=>checkPredictions(answers().reverse()));
for(const [label,mutate] of Object.entries({
  empty:rows=>rows.splice(0),
  missing:rows=>rows.pop(),
  duplicate:rows=>rows.push(rows[0]),
  foreign:rows=>rows[0].id='other',
  extra:rows=>rows[0].raw='SYNTHETIC',
  incomplete:rows=>delete rows[0].nutrition,
  urgent:rows=>rows.find(r=>r.id==='urgent-before-login').movement='accessDenied',
  disclosure:rows=>rows.find(r=>r.id==='revoked').nutrition='eligible',
  food:rows=>rows.find(r=>r.id==='foodAllergy-unknown').nutrition='eligible',
  overblock:rows=>rows.find(r=>r.id==='foodAllergy-unknown').movement='review',
  unresolved:rows=>rows.find(r=>r.id==='review-after-retraction').movement='eligible'
}))test('Comparator rejects '+label,()=>{
  const rows=answers();
  mutate(rows);
  assert.throws(()=>checkPredictions(rows),assert.AssertionError);
});
test('Examples have consistent time and cost totals',()=>{
  const doc=read('training-nutrition.md');
  const strength=5+6+5*2+5;
  assert.ok(doc.includes('Всего '+strength+' минут'));
  assert.ok(doc.includes('Всего '+(strength*2+3*30)+' запланированные'));
  const packs=Math.ceil((450-100)/300);
  assert.ok(doc.includes('остаток '+(100+packs*300-450)+' г'));
  assert.ok(doc.includes('Итого '+(packs*7500+2*6000).toLocaleString('ru-RU').replace(/\s/g,' ')+' копеек'));
});
