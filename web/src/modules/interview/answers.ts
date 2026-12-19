import { Denied } from '../identity/access';

type Fact = {
  state: 'known'|'unknown'|'declined'|'notAsked'|'notApplicable'|'conflict';
  value?: unknown;
  unit?: string;
  approximate?: boolean;
  revision: number;
  source: 'participant';
  observedAt: string;
};
export type Draft = { revision: number; facts: Record<string, Fact>; unresolved: string[] };
const steps = [
  ['goal'], ['urgent'], ['exertionSymptoms'], ['condition'], ['medication'], ['injury'],
  ['pregnancy','cycleImpact'], ['foodAllergy','dietRestriction'], ['eatingConcern'],
  ['sex','heightCm','weightKg'], ['sleepHours','fatigue'], ['activityDays','activityMinutes','activityIntensity'],
  ['availableDays','availableMinutes']
];

export function nextStep({ facts }: Draft) {
  const unknown = (key: string) => !facts[key] || facts[key].state === 'notAsked';
  for (const [i, keys] of steps.entries()) {
    if (i === 9 && facts.eatingConcern?.value !== false) continue;
    if (keys.some(unknown) || (i === 7 && facts.foodAllergy?.value === true && unknown('foodAllergyDetails'))) {
      return 'I' + String(i + 1).padStart(2, '0');
    }
  }
  return 'I14';
}

export function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function requireValid(value: unknown): asserts value {
  if (!value) throw new Denied(422);
}
const only = (item: Record<string,unknown>, keys: string[]) => Object.keys(item).every(k => keys.includes(k));
const text = (value: unknown) => typeof value === 'string' && value.length <= 500 && Boolean(value.trim()) && !/[\p{C}]/u.test(value);
const oneOf = (...values: string[]) => (value: unknown) => typeof value === 'string' && values.includes(value);
const integer = (max: number, min=0) => (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const positive = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;
const unique = (v: unknown, valid: (v: unknown) => boolean) => Array.isArray(v)
  && v.length <= 100 && v.every(valid) && new Set(v).size === v.length;
const goal = (v: unknown) => record(v) && only(v,['category','text','indicator']) &&
  oneOf('move','routine','balance','food','other')(v.category) && text(v.text) &&
  (v.indicator === undefined || text(v.indicator));
const boolean = (value: unknown) => typeof value === 'boolean';
const validators: Record<string, (v: unknown) => boolean> = {
  goal, secondaryGoal:goal, urgent:boolean, exertionSymptoms:boolean, condition:boolean,
  medication:boolean, injury:boolean, cycleImpact:boolean, eatingConcern:boolean,
  foodAllergy:boolean, dietRestriction:boolean,
  pregnancy: v => Array.isArray(v) && v.length > 0 &&
    (v.length === 1 && v[0] === 'none' || unique(v, oneOf('pregnant','postpartum','breastfeeding'))),
  foodAllergyDetails: v => record(v) && only(v,['ingredients','preparation','traces']) &&
    unique(v.ingredients,text) && unique(v.preparation,text) && oneOf('avoid','unresolved')(v.traces),
  sex:oneOf('male','female','other'), heightCm:positive, weightKg:positive,
  sleepHours:v => typeof v === 'number' && v >= 0 && v <= 24,
  fatigue:oneOf('rested','tired','exhausted'), activityDays:integer(7), activityMinutes:integer(7*1440),
  activityIntensity:oneOf('none','light','moderate','vigorous','mixed'),
  availableDays:v => unique(v, integer(7,1)), availableMinutes:integer(1440),
  foodIntolerance:v => unique(v,text), foodExclusions:v => unique(v,text),
  availableFoods:v => unique(v,text), equipment:v => unique(v,text)
};
const units: Record<string, string> = {
  heightCm:'cm', weightKg:'kg', sleepHours:'h', activityMinutes:'min', availableMinutes:'min', activityDays:'days'
};

function validate(key: string, value: unknown) {
  requireValid(Object.hasOwn(validators,key) && record(value));
  requireValid(only(value,['state','value','unit','approximate']));
  requireValid(oneOf('known','declined','notAsked','conflict','unknown','notApplicable')(value.state));
  if (value.state !== 'known') {
    requireValid(Object.keys(value).length === 1);
    requireValid(value.state !== 'notApplicable' || ['pregnancy','cycleImpact'].includes(key));
    return;
  }
  requireValid(validators[key]!(value.value));
  if (key === 'heightCm' || key === 'weightKg' || value.unit !== undefined) requireValid(value.unit === units[key]);
  if (value.approximate !== undefined) requireValid(typeof value.value === 'number' && boolean(value.approximate));
}

function validateCombined(facts: Draft['facts']) {
  const days = facts.activityDays?.value;
  const minutes = facts.activityMinutes?.value;
  const intensity = facts.activityIntensity?.value;
  if (typeof days === 'number' && typeof minutes === 'number') {
    requireValid(minutes <= days * 1440 && (days === 0) === (minutes === 0));
  }
  if (intensity) {
    for (const n of [days, minutes]) if (typeof n === 'number') requireValid((n === 0) === (intensity === 'none'));
  }
  if (facts.foodAllergyDetails?.state === 'known') requireValid(facts.foodAllergy?.value === true);
}

const signals = new Set(['urgent','exertionSymptoms','condition','medication','injury','pregnancy','foodAllergy','dietRestriction','eatingConcern']);
export function applyPatch(draft: Draft, patch: unknown): Draft {
  requireValid(record(patch) && Object.keys(patch).length > 0);
  const revision = draft.revision + 1;
  const facts = { ...draft.facts };
  const open = new Set(draft.unresolved);
  const observedAt = new Date().toISOString();
  for (const [key, value] of Object.entries(patch)) {
    validate(key, value);
    const fact: Fact = { ...value as Fact, source:'participant', observedAt, revision };
    facts[key] = fact;
    if (signals.has(key) && (fact.value === true || (key === 'pregnancy' &&
      Array.isArray(fact.value) && !fact.value.includes('none')))) open.add(key);
  }
  validateCombined(facts);
  return { revision, facts, unresolved: [...open] };
}
