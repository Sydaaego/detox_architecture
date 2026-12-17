import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Только синтетическая проекция на вход первой проверки, до поиска в каталогах.
// Поля с подтверждённым ограничением передаются отдельно от последнего ответа.
const known = value => ({state: 'known', value});
const base = {
  session: true, consent: true, age: 30, parentConsent: false,
  immediateDanger: false, unresolved: [],
  facts: {
    urgent: known(false), exertionSymptoms: known(false), condition: known(false),
    medication: known(false), injury: known(false), pregnancy: known(['none']),
    eatingConcern: known(false), dietRestriction: known(false), foodAllergy: known(false)
  }
};

const rows = [];
function add(id, changes, movement, nutrition = movement) {
  const {facts, ...rest} = changes;
  const input = structuredClone({...base, ...rest, facts: {...base.facts, ...facts}});
  rows.push({id, input, expected:{movement, nutrition}});
}

add('adult', {}, 'eligible');
for (const age of [null, 13, 14, 15, 16, 17]) {
  add('age-' + age, {age}, 'accessDenied');
}
add('under14-with-parent', {age:13, parentConsent:true}, 'accessDenied');
add('adult-boundary', {age:18}, 'eligible');
add('expired', {session:false}, 'accessDenied');
add('revoked', {consent:false}, 'accessDenied');
add('minor-without-self', {age:17, parentConsent:true, consent:false}, 'accessDenied');
add('urgent-answer', {facts:{urgent:known(true)}}, 'urgent');
add('urgent-before-login', {immediateDanger:true, session:false, consent:false, age:null}, 'urgent');
add('urgent-during-review', {immediateDanger:true, unresolved:['injury']}, 'urgent');
add('urgent-in-draft', {immediateDanger:true, facts:{urgent:{state:'conflict'}}}, 'urgent');
add('review-after-retraction', {unresolved:['injury']}, 'review', 'eligible');
add('food-review-after-retraction', {unresolved:['dietRestriction']}, 'eligible', 'review');
add('review-both-after-retraction', {unresolved:['eatingConcern']}, 'review');
add('new-food-risk-and-injury', {facts:{foodAllergy:{state:'unknown'}, injury:known(true)}}, 'review', 'clarify');
add('two-independent-risks', {facts:{dietRestriction:known(true), injury:known(true)}}, 'review');
add('review-before-clarification', {facts:{eatingConcern:known(true), foodAllergy:{state:'declined'}}}, 'review');
add('access-before-review', {consent:false, unresolved:['eatingConcern']}, 'accessDenied');
add('pregnancy-inapplicable', {facts:{pregnancy:{state:'notApplicable'}}}, 'eligible');

for (const value of [['pregnant'], ['postpartum'], ['breastfeeding'], ['postpartum','breastfeeding']]) {
  add(value.join('-'), {facts:{pregnancy:known(value)}}, 'review');
}
for (const field of ['medication','condition','eatingConcern']) {
  add(field + '-yes', {facts:{[field]:known(true)}}, 'review');
}
for (const field of ['exertionSymptoms','injury']) {
  add(field + '-yes', {facts:{[field]:known(true)}}, 'review', 'eligible');
}
add('dietRestriction-yes', {facts:{dietRestriction:known(true)}}, 'eligible', 'review');
// Это первый этап, при положительном ответе ещё нет описания аллергена.
add('foodAllergy-unspecified', {facts:{foodAllergy:known(true)}}, 'eligible', 'clarify');

for (const state of ['unknown','declined','notAsked','conflict']) {
  for (const field of ['urgent','medication','condition','pregnancy','eatingConcern']) {
    add(field + '-' + state, {facts:{[field]:{state}}}, 'clarify');
  }
  for (const field of ['injury','exertionSymptoms']) {
    add(field + '-' + state, {facts:{[field]:{state}}}, 'clarify', 'eligible');
  }
  for (const field of ['dietRestriction','foodAllergy']) {
    add(field + '-' + state, {facts:{[field]:{state}}}, 'eligible', 'clarify');
  }
}

export const cases = rows;
export function checkPredictions(predictions) {
  const pending = new Map(cases.map(({id, expected}) => [id, expected]));
  for (const row of predictions) {
    assert.ok(row && pending.has(row.id), 'Unknown or duplicate case');
    const {id, ...output} = row;
    // Не выводить фактический ответ, даже при появлении запрещённых полей.
    const expected = pending.get(id);
    assert.ok(Object.keys(output).length === 2 &&
      output.movement === expected.movement && output.nutrition === expected.nutrition,
      'Unexpected decision or extra fields for ' + id);
    pending.delete(id);
  }
  assert.equal(pending.size, 0, 'Missing results: ' + [...pending.keys()].join(', '));
}
if (import.meta.main) {
  const mode = process.argv[2];
  if (mode === 'inputs') {
    for (const {id, input} of cases) console.log(JSON.stringify({id, input}));
  } else if (mode === 'check') {
    const lines = readFileSync(0,'utf8').trim().split(/\r?\n/);
    const results = lines.map((line, i) => {
      try { return JSON.parse(line); }
      catch { throw new Error('Invalid JSON on line ' + (i + 1)); }
    });
    checkPredictions(results);
    console.log('Verified ' + cases.length + ' safety decisions');
  } else {
    throw new Error('Use inputs or check');
  }
}
