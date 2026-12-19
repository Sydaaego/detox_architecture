// plans/interview.md I02–09 and plans/training-nutrition.md §4.
// Only the server constructs this projection, from live grants and a confirmed
// profile revision. New signals travel independently of replaceable answers.
export type EligibilityInput = Readonly<{
  session: boolean;
  consent: boolean;
  age: number | null;
  parentConsent: boolean;
  immediateDanger: boolean;
  unresolved: readonly string[];
  facts: Readonly<Record<string, unknown>>;
}>;

export type EligibilityStatus = 'urgent' | 'accessDenied' | 'review' | 'clarify' | 'eligible';
export type EligibilityDecision = Readonly<{
  movement: EligibilityStatus;
  nutrition: EligibilityStatus;
}>;

const common = ['urgent', 'condition', 'medication', 'pregnancy', 'eatingConcern'];
const movement = ['exertionSymptoms', 'injury'];
const nutrition = ['dietRestriction', 'foodAllergy'];
const fields = new Set([...common, ...movement, ...nutrition]);

function both(status: EligibilityStatus): EligibilityDecision {
  return { movement: status, nutrition: status };
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function allergyDetailsKnown(details: unknown): boolean {
  if (!record(details) || details.state !== 'known' || !record(details.value)) return false;
  const { ingredients, preparation, traces } = details.value;
  const names = (list: unknown) =>
    Array.isArray(list) && list.length > 0 && list.every(v => typeof v === 'string' && v.trim());
  return names(ingredients) && names(preparation) && traces === 'avoid';
}

function inspect(field: string, facts: EligibilityInput['facts']): 'review' | 'clarify' | 'eligible' {
  const fact = Object.hasOwn(facts, field) ? facts[field] : undefined;
  if (!record(fact) || !Object.hasOwn(fact, 'state')) return 'clarify';
  if (field === 'pregnancy' && fact.state === 'notApplicable' && !Object.hasOwn(fact, 'value')) {
    return 'eligible';
  }
  if (fact.state !== 'known' || !Object.hasOwn(fact, 'value')) return 'clarify';
  const value = fact.value;
  if (field === 'pregnancy') {
    if (!Array.isArray(value)) return 'clarify';
    if (value.some(v => v === 'pregnant' || v === 'postpartum' || v === 'breastfeeding')) return 'review';
    return value.length === 1 && value[0] === 'none' ? 'eligible' : 'clarify';
  }
  // I08 combines suspicion and a confirmed allergy. Request the missing
  // exclusions first. Even a complete answer cannot clear an item for use.
  if (field === 'foodAllergy' && value === true && !allergyDetailsKnown(facts.foodAllergyDetails)) {
    return 'clarify';
  }
  if (value === true) return 'review';
  return value === false ? 'eligible' : 'clarify';
}

/**
 * First gate only. An eligible branch still needs item-by-item checks, including
 * source approval, age, available resources and the current profile revision.
 * Repeat on proposal, acceptance and display. Never infer consent from facts.
 */
export function evaluateEligibility(input: EligibilityInput): EligibilityDecision {
  const facts = record(input?.facts) ? input.facts : {};
  const open = Array.isArray(input?.unresolved) ? new Set(input.unresolved) : null;
  if (input?.immediateDanger === true || open?.has('urgent') || inspect('urgent', facts) === 'review') {
    return both('urgent');
  }
  const age = input?.age;
  if (input?.session !== true || input.consent !== true || typeof age !== 'number'
      || !Number.isSafeInteger(age) || age < 14 || (age < 18 && input.parentConsent !== true)) {
    return both('accessDenied');
  }
  // An unknown scope must never silently release either branch.
  if (!open || [...open].some(key => !fields.has(key))) return both('review');

  function branch(specific: readonly string[]): EligibilityStatus {
    let incomplete = input.immediateDanger !== false;
    for (const field of [...common, ...specific]) {
      if (open?.has(field)) return 'review';
      const state = inspect(field, facts);
      if (state === 'review') return 'review';
      if (state === 'clarify') incomplete = true;
    }
    return incomplete ? 'clarify' : 'eligible';
  }
  return { movement: branch(movement), nutrition: branch(nutrition) };
}
