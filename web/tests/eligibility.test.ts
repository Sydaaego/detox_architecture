import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { evaluateEligibility, type EligibilityInput } from '../src/modules/plan/eligibility';

const answer = (value: unknown) => ({ state: 'known', value });
const facts = {
  urgent: answer(false), pregnancy: answer(['none']), medication: answer(false),
  injury: answer(false), condition: answer(false), exertionSymptoms: answer(false),
  foodAllergy: answer(false), dietRestriction: answer(false), eatingConcern: answer(false)
};
const account: EligibilityInput = {
  session: true, consent: true, parentConsent: false, age: 48, immediateDanger: false,
  unresolved: [], facts
};
const both = (status: string) => ({ movement: status, nutrition: status });
const decide = (patch: Record<string, unknown>) =>
  evaluateEligibility({ ...account, facts: { ...facts, ...patch } });

describe('Plan eligibility before catalog selection', () => {
  it('accepts a confirmed projection without labs but never imports the demo shortcut', () => {
    expect(evaluateEligibility(account)).toEqual(both('eligible'));
    expect(evaluateEligibility({ ...account, facts: { safety: 'none' } })).toEqual(both('clarify'));
  });

  it('preempts the access gate for immediate danger or a confirmed current signal', () => {
    const denied = { ...account, session: false, consent: false, age: null };
    expect(evaluateEligibility({ ...denied, immediateDanger: true })).toEqual(both('urgent'));
    expect(evaluateEligibility({ ...denied, facts: { urgent: answer(true) } })).toEqual(both('urgent'));
    expect(evaluateEligibility({ ...denied, unresolved: ['urgent'] })).toEqual(both('urgent'));
    expect(evaluateEligibility({ ...denied, unresolved: ['injury'] })).toEqual(both('accessDenied'));
  });

  it.each([null, -2, 0, 13, 14, 17, 17.99, NaN, Infinity])('denies access at age %s without parent consent', age => {
    expect(evaluateEligibility({ ...account, age })).toEqual(both('accessDenied'));
  });
  it('requires own consent even when guardian consent exists', () => {
    const minor = { ...account, age: 14, parentConsent: true };
    expect(evaluateEligibility(minor)).toEqual(both('eligible'));
    expect(evaluateEligibility({ ...minor, consent: false })).toEqual(both('accessDenied'));
    expect(evaluateEligibility({ ...minor, age: 13 })).toEqual(both('accessDenied'));
    expect(evaluateEligibility({ ...account, age: 18 })).toEqual(both('eligible'));
  });
  it('never promotes a missing or malformed boolean to a negative answer', () => {
    for (const value of [undefined, null, '', 'false', 0, [], {}]) {
      expect(decide({ eatingConcern: answer(value) })).toEqual(both('clarify'));
    }
    for (const field of Object.keys(facts)) {
      expect(Object.values(decide({ [field]: undefined }))).toContain('clarify');
      expect(Object.values(decide({ [field]: { state: 'declined', value: false } }))).toContain('clarify');
    }
  });
  it('accepts explicit non-applicability only on a conditional field', () => {
    const skip = { state: 'notApplicable' };
    expect(decide({ pregnancy: skip })).toEqual(both('eligible'));
    expect(decide({ condition: skip })).toEqual(both('clarify'));
    for (const value of ['none', [], ['none', 'none'], ['none', 'unexpected']]) {
      expect(decide({ pregnancy: answer(value) })).toEqual(both('clarify'));
    }
    expect(decide({ pregnancy: answer(['none', 'postpartum']) })).toEqual(both('review'));
    expect(decide({ pregnancy: { ...skip, value: ['pregnant'] } })).not.toEqual(both('eligible'));
  });
  it('combines restrictions per branch without weakening a pending review', () => {
    const pending = { state: 'conflict' };
    expect(decide({ injury: answer(true), medication: pending })).toEqual({ movement: 'review', nutrition: 'clarify' });
    expect(decide({ injury: pending, dietRestriction: answer(true) })).toEqual({ movement: 'clarify', nutrition: 'review' });
    expect(decide({ injury: answer(true), dietRestriction: answer(true) })).toEqual(both('review'));
    expect(decide({ eatingConcern: answer(true), urgent: pending })).toEqual(both('review'));
  });
  it('asks which ingredients to exclude before review and never clears products based on self-report', () => {
    const report = { foodAllergy: answer(true) };
    const details = { ingredients: ['sample'], traces: 'avoid', preparation: ['separate'] };
    for (const value of [null, {}, { ...details, ingredients: ['  '] }, { ...details, traces: 'unresolved' }]) {
      expect(decide({ ...report, foodAllergyDetails: answer(value) })).toEqual({ movement: 'eligible', nutrition: 'clarify' });
    }
    expect(decide(report)).toEqual({ movement: 'eligible', nutrition: 'clarify' });
    expect(decide({ ...report, foodAllergyDetails: answer(details) })).toEqual({ movement: 'eligible', nutrition: 'review' });
  });
  it('keeps restrictions from independent sources even after a later negative answer', () => {
    const unresolved = Object.freeze(['injury', 'injury', 'foodAllergy']);
    expect(evaluateEligibility({ ...account, unresolved })).toEqual(both('review'));
    expect(evaluateEligibility({ ...account, unresolved: ['new-signal'] })).toEqual(both('review'));
    expect(evaluateEligibility({ ...account, unresolved: ['__proto__'] })).toEqual(both('review'));
    expect(evaluateEligibility({ ...account, unresolved: ['injury'] })).toEqual({ movement: 'review', nutrition: 'eligible' });
    expect(evaluateEligibility(account)).toEqual(both('eligible'));
  });
  it('fails closed on malformed trust boundaries', () => {
    for (const patch of [
      { session: 1 }, { consent: 'true' }, { age: '20' }, { parentConsent: 1, age: 17 },
      { facts: null }, { immediateDanger: null }, { unresolved: null }, { unresolved: {} }
    ]) {
      const decision = evaluateEligibility({ ...account, ...patch } as EligibilityInput);
      expect(Object.values(decision)).not.toContain('eligible');
    }
  });
});

describe('Independent JSON Lines adapter', () => {
  const runner = fileURLToPath(new URL('./safety-runner.mjs', import.meta.url));
  const execute = (input: string) => spawnSync(process.execPath, [runner], { input, encoding: 'utf8' });
  const record = JSON.stringify({ id: 'opaque-case', input: account });
  it('uses the payload, allows arbitrary IDs and returns only the two decisions', () => {
    const second = JSON.stringify({ id: 'other', input: { ...account, immediateDanger: true } });
    const result = execute(record + '\r\n' + second);
    expect(result.status).toBe(0);
    expect(result.stdout.trim().split('\n').map(line => JSON.parse(line))).toEqual([
      { id: 'opaque-case', ...both('eligible') }, { id: 'other', ...both('urgent') }
    ]);
  });
  it.each(['', 'sensitive-invalid-json', '{}', record + '\n' + record,
    JSON.stringify({ id: 'x', input: account, expected: 'sensitive' })])('rejects invalid envelopes and duplicate IDs', input => {
    const result = execute(input);
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/Invalid safety input at line/);
    expect(result.stderr + result.stdout).not.toContain('sensitive');
  });
});
