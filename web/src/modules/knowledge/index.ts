import type { readCurrent } from '../interview';
import { exercises, type ExerciseId } from './catalog';
import { styles, support, type Style } from './psychology';

type Profile = Awaited<ReturnType<typeof readCurrent>>;
type Options = { style?: Style; stress?: 'usual'|'high' };
export type Guidance = {
  status:'sample'|'pause'|'clarify'|'review'|'urgent';
  title:string; reason:string; support:string; load:string;
  days:number[]; exercises:{id:string; name:string; technique:string}[]; ruleId:string|null;
};

type Goal = 'move'|'routine'|'balance';
type History = 'start'|'recent';
type Rule = { title:string; options:ExerciseId[]; message:keyof typeof support };
const rules: Record<Goal,Record<History,Rule>> = {
  move: {
    start:{title:'Первое знакомое движение', options:['seated','walk','march'], message:'first'},
    recent:{title:'Движение в привычном ритме', options:['walk','push','stand','march'], message:'familiar'},
  },
  routine: {
    start:{title:'Пауза в расписании', options:['ankle','shoulder','march'], message:'anchor'},
    recent:{title:'Перерыв между делами', options:['calf','stretch','march','heel'], message:'anchor'},
  },
  balance: {
    start:{title:'Спокойное начало', options:['twist','bend','walk'], message:'reflect'},
    recent:{title:'Время для себя', options:['stretch','seated','shoulder','walk'], message:'reflect'},
  },
};

function stop(status:Exclude<Guidance['status'],'sample'>, title:string, reason:string, message=''): Guidance {
  return { status, title, reason, support:message, load:'', days:[], exercises:[], ruleId:null };
}

function integer(v:unknown, max:number): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;
}

// Only for the educational pilot, after authorization and readCurrent in the same transaction.
// The server's eligibility result is necessary. A missing fact never inherits a previous clearance.
export function guidance(profile:Profile, options:Options = {}): Guidance {
  const { facts, unresolved, eligibility } = profile;
  const known = (key:string) => facts[key]?.state === 'known' ? facts[key]?.value : undefined;
  const clarify = () => stop('clarify','Нужно уточнение','Проверьте ответы о самочувствии, активности и свободном времени.');
  if (eligibility?.movement === 'urgent' || unresolved?.includes('urgent') || known('urgent') === true) {
    return stop('urgent','Подбор остановлен','При непосредственной опасности обратитесь за экстренной помощью.');
  }
  if (!profile.confirmed || !profile.versionId || !Array.isArray(unresolved) || !eligibility) return clarify();
  const review = () => stop('review','Сначала проверка ограничений','Обсудите ограничения со специалистом до выбора движения.');
  if (eligibility.movement === 'review' || unresolved.length) return review();
  if (eligibility.movement !== 'eligible') return clarify();
  for (const key of ['urgent','exertionSymptoms','condition','medication','injury','eatingConcern']) {
    if (known(key) === true) return review();
    if (known(key) !== false) return clarify();
  }
  const pregnancy = known('pregnancy');
  if (facts.pregnancy?.state !== 'notApplicable' &&
      !(Array.isArray(pregnancy) && pregnancy.length === 1 && pregnancy[0] === 'none')) return clarify();
  const style = options.style ?? 'choice';
  if (!styles.includes(style) || (options.stress !== undefined &&
      options.stress !== 'usual' && options.stress !== 'high')) return clarify();
  const goal = (known('goal') as {category?:unknown} | undefined)?.category;
  if (goal === 'food' && eligibility.nutrition === 'eligible') {
    return stop('pause','Режим питания','Для этой цели движение не требуется.',support.food[style]);
  }
  if (goal !== 'routine' && goal !== 'move' && goal !== 'balance') {
    return stop('clarify','Уточните цель','Для подбора примера нужна цель, связанная с движением или режимом дня.');
  }

  const days = known('availableDays'), minutes = known('availableMinutes');
  const active = known('activityDays'), total = known('activityMinutes'), intensity = known('activityIntensity');
  const sleep = known('sleepHours'), fatigue = known('fatigue'), cycle = known('cycleImpact');
  if (!Array.isArray(days) || !days.every(d => integer(d,7) && d > 0) || new Set(days).size !== days.length ||
      !integer(minutes,1440) || !integer(active,7) || !integer(total,active * 1440) ||
      (active === 0) !== (total === 0) || (active === 0 ? intensity !== 'none'
        : typeof intensity !== 'string' || !['light','moderate','vigorous','mixed'].includes(intensity)) ||
      typeof sleep !== 'number' || !Number.isFinite(sleep) || sleep < 0 || sleep > 24 ||
      (fatigue !== 'rested' && fatigue !== 'tired' && fatigue !== 'exhausted') ||
      (typeof cycle !== 'boolean' && facts.cycleImpact?.state !== 'notApplicable')) return clarify();
  if (fatigue === 'exhausted' || sleep === 0) {
    return stop('pause','Время восстановиться','При сильной усталости подбор отложен.',support.rest[style]);
  }
  if (!days.length || minutes < 5) {
    return stop('pause','Пока нет времени','Для примера нужно свободное окно хотя бы в пять минут.',support.rest[style]);
  }
  const history = active === 0 ? 'start' : 'recent';
  const rule = rules[goal][history];
  const constraints = [
    sleep < 7 && 'короткий сон', fatigue === 'tired' && 'усталость',
    cycle === true && 'желание снизить нагрузку', options.stress === 'high' && 'высокий стресс',
    minutes < 10 && 'короткий перерыв'
  ].filter(Boolean);
  const light = constraints.length > 0;
  const resources = known('equipment');
  const has = (resource:'wall'|'chair'|null) => resource === null ||
    (Array.isArray(resources) && resources.some(item => typeof item === 'string' &&
      (resource === 'wall' ? ['стена','wall'] : ['устойчивый стул без колёс','chair']).includes(item.trim().toLowerCase())));
  const candidates:ExerciseId[] = light ? ['ankle','walk'] : rule.options;
  const cards = candidates.filter(id => has(exercises[id].equipment)).slice(0, light ? 1 : 2);
  return {
    status:'sample', title:light ? 'Спокойная пауза' : rule.title,
    reason:light ? 'Учитываем ' + constraints.join(', ') + '. Оставлен один лёгкий вариант.'
      : active ? 'На прошлой неделе уже было движение. Можно выбрать один знакомый вариант без увеличения нагрузки.'
        : 'На прошлой неделе активности не было. Для начала можно выбрать одно знакомое движение.',
    support:support[light ? 'rest' : rule.message][style],
    load:'Учебный пример. Усилие по шкале от 0 до 10 — ' + (light || !active ? '1–2' : '2–3') +
      '. 0 — покой, 10 — максимум. При боли, головокружении или необычной одышке остановитесь.',
    days:[...days].sort((a,b) => a-b).slice(0, light || !active ? 1 : Math.min(active,2)),
    exercises:cards.map(id => ({ id, name:exercises[id].name, technique:exercises[id].technique })),
    ruleId:['sample-v1',goal,history,style,light ? 'light' : 'base'].join('/'),
  };
}
