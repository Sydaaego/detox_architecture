import { activeCoachPlan, readCoachLink } from './coach-bridge.js';
import { readLabPlan } from '../lab-connection.js';
import { productById, readFavorites } from '../shop-catalog.js';

const lengths = {
  '1': '1 месяц',
  '3': '3 месяца',
  '6': '6 месяцев',
  ongoing: 'Постоянно',
};

export const dateFormat = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });
const weekdayFormat = new Intl.DateTimeFormat('ru', { weekday: 'short' });
const dateHeading = new Intl.DateTimeFormat('ru', { weekday: 'long', day: 'numeric', month: 'long' });
const sections = ['Тренировки', 'Питание', 'Образ жизни', 'Практики'];
const restDay = 6;
const goals = {
  balance: 'Найти баланс в расписании',
  move: 'Найти время для движения',
  routine: 'Наладить повседневный режим',
};
const timeBudgets = ['5', '10', '20'];

export function dateKey(date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function dateFromKey(key) {
  return new Date(`${key}T12:00:00`);
}

function shiftedDay(date, days) {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

function daysBetween(start, end) {
  const toUTC = value => Date.UTC(value.getFullYear(), value.getMonth(), value.getDate());
  return Math.round((toUTC(end) - toUTC(start)) / 86400000);
}

export function planEnd(plan) {
  if (!plan.startedOn || !['1', '3', '6'].includes(plan.length)) return null;
  const start = dateFromKey(plan.startedOn);
  if (Number.isNaN(start.getTime())) return null;
  const end = new Date(start.getFullYear(), start.getMonth() + Number(plan.length), 1, 12);
  const last = new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate();
  end.setDate(Math.min(start.getDate(), last));
  return end;
}

export function planExpired(plan, day = dateKey(new Date())) {
  const end = planEnd(plan);
  return Boolean(end && day >= dateKey(end));
}

function isPlanDay(plan, day) {
  return (!plan.startedOn || day >= plan.startedOn) && !planExpired(plan, day);
}

function timeSlots(answers) {
  if (answers.rhythm === 'evening') return ['17:30', '18:30', '20:30'];
  return ['10:00', '14:00', '19:00'];
}

function tasksFor(answers, day, walkTime) {
  if (day === restDay) return [];
  const [first, second, last] = timeSlots(answers);
  const notice = {
    id: 'notice', title: 'Отметить время ужина', time: last, section: 'Питание',
    details: 'Посмотрите, как устроен вечер. Запишите удобное время ужина и вернитесь к задаче, чтобы поставить отметку.',
  };
  const pauses = {
    id: 'pauses', title: 'Выбрать время для двух пауз', time: second, section: 'Образ жизни', target: 2,
    details: 'Отметьте, сколько пауз удалось вписать в расписание. Можно сохранить одну и вернуться позже.',
  };
  if (day === 0 || day === 2 || day === 4) {
    return [
      { id: 'walk', title: 'Найти время для прогулки', time: walkTime || first, section: 'Тренировки', details: 'Откройте расписание дня и выберите удобное окно для прогулки.' },
      pauses,
      notice,
    ];
  }
  return [
    { id: 'journal', title: 'Записать, что получилось сегодня', time: last, section: 'Практики', details: 'Вспомните один момент, когда запланированное дело получилось.' },
    pauses,
  ].sort((a, b) => a.time.localeCompare(b.time));
}

function planDay(state, offset) {
  const acceptedStart = state.plan.startedOn;
  const start = acceptedStart ? dateFromKey(acceptedStart) : new Date();
  return shiftedDay(start, offset);
}

function firstPlan({ state }) {
  if (state.plan.status === 'preparing' || state.plan.status === 'failed') {
    const failed = state.plan.status === 'failed';
    return `<section class="card stack" aria-labelledby="plan-status-title">
      <h1 class="view-title" id="plan-status-title">${failed ? 'План пока не готов' : 'Готовим стартовый план'}</h1>
      <p role="status">${failed ? 'Ответы анкеты сохранены. Повторите подготовку плана.' : 'Собираем пример недели по ответам анкеты.'}</p>
      ${failed ? '<div class="actions"><button class="button primary" type="button" data-action="routine:retry">Повторить</button></div>' : ''}
    </section>`;
  }
  const { answers } = state.profile;
  const [first] = timeSlots(answers);
  const previewTasks = tasksFor(answers, 0);
  const goal = goals[answers.goal] || goals.routine;
  const dailyTime = timeBudgets.includes(answers.time) ? `По анкете вам удобно выделять ${answers.time} минут в день.` : 'В первый день три простых дела.';
  const schedule = answers.rhythm === 'variable' ? `Время можно подстроить под день. В примере первое дело в ${first}.` : `Первое дело в ${first}. На седьмой день запланирован отдых.`;
  const safetyNote = answers.safety === 'discuss' ? '<p class="notice">В анкете вы выбрали «Сначала обсудить с врачом». Задания в примере касаются только расписания.</p>' : '';
  return `<section class="stack routine-view" aria-labelledby="plan-preview-title">
    <header class="stack routine-top">
      <h1 class="view-title" id="plan-preview-title">Стартовый план</h1>
      <p class="hint">Черновик по пробной анкете</p>
    </header>
    <section class="card stack" aria-labelledby="plan-summary-title">
      <h2 id="plan-summary-title">Что учтено</h2>
      <ul class="routine-takeaways">
        <li>${goal}.</li>
        <li>${dailyTime}</li>
        <li>${schedule}</li>
      </ul>
      ${safetyNote}
    </section>
    <section class="card stack" aria-labelledby="plan-items-title">
      <h2 id="plan-items-title">Первый день</h2>
      <ul class="routine-task-list">${previewTasks.map(task => `<li class="routine-task routine-task-preview">
        <span class="routine-task-title">${task.title}</span><time class="routine-task-time" datetime="${task.time}">${task.time}</time>
      </li>`).join('')}</ul>
    </section>
    <form class="card form stack" data-action="routine:accept">
      <fieldset class="stack">
        <legend>Срок плана</legend>
        <div class="choice-list routine-duration">
          ${Object.entries(lengths).map(([id, title]) => `<label class="field"><input type="radio" name="length" value="${id}" ${state.plan.length === id ? 'checked' : ''}><span>${title}</span></label>`).join('')}
        </div>
      </fieldset>
      <div class="actions"><button class="button primary" type="submit">Принять план</button></div>
    </form>
    <details class="card routine-done"><summary>Проверить сбой подготовки</summary>
      <button class="button secondary" type="button" data-action="routine:simulate-failure">Имитировать сбой</button>
    </details>
  </section>`;
}

function progressValue(state, date, task) {
  return Number(state.plan.checks[`${date}:${task.id}`]) || 0;
}

function completionMark(task) {
  return task.target || 1;
}

export function isTaskComplete(state, day, task) {
  return progressValue(state, day, task) >= completionMark(task);
}

export function startingWalkTime(state) {
  return timeSlots(state.profile.answers)[0];
}

function scheduledTasks(state, date, index, link) {
  const key = dateKey(date);
  if (!isPlanDay(state.plan, key)) return [];
  const version = activeCoachPlan(link, key);
  return tasksFor(state.profile.answers, index % 7, version?.items.walkTime)
    .sort((a, b) => a.time.localeCompare(b.time));
}

export function todayTasks(state, date = new Date()) {
  const index = Math.max(0, daysBetween(planDay(state, 0), date));
  return scheduledTasks(state, date, index, readCoachLink(state.profile.id));
}

function weekSelection(state, date = new Date()) {
  const first = planDay(state, 0);
  const elapsed = Math.max(0, daysBetween(first, date));
  const current = Math.floor(elapsed / 7);
  const end = planEnd(state.plan);
  const finalWeek = end ? Math.floor((daysBetween(first, end) - 1) / 7) : Infinity;
  const week = Math.max(0, Math.min(Number.isInteger(state.plan.weekIndex) ? state.plan.weekIndex : current, finalWeek));
  const firstDay = planDay(state, week * 7);
  const lastDay = end ? Math.min(6, daysBetween(firstDay, end) - 1) : 6;
  const day = Math.max(0, Math.min(Number.isInteger(state.plan.weekDay) ? state.plan.weekDay : elapsed - week * 7, lastDay));
  return { week, finalWeek, day };
}

const taskKey = (day, task) => `${day}:${task.id}`;

function skippedTask(state, day, task) {
  return Boolean(state.plan.skips?.[taskKey(day, task)]);
}

export function cycleTotals(state) {
  const end = planEnd(state.plan);
  if (!end) return null;
  const days = daysBetween(planDay(state, 0), end);
  let done = 0;
  let total = 0;
  for (let offset = 0; offset < days; offset++) {
    const key = dateKey(planDay(state, offset));
    const tasks = tasksFor(state.profile.answers, offset % 7);
    done += tasks.filter(task => progressValue(state, key, task) >= completionMark(task)).length;
    total += tasks.length;
  }
  return { start: state.plan.startedOn, end: dateKey(shiftedDay(end, -1)), done, total };
}

export function confirmDailyMark(context, day, id) {
  if (day !== dateKey(new Date())) return false;
  const task = todayTasks(context.state).find(item => item.id === id);
  if (!task || isTaskComplete(context.state, day, task)) return false;
  writeProgress(context.state, day, task, completionMark(task));
  return true;
}

export function firstWeekProgress(state, date = new Date()) {
  const now = dateKey(date);
  return Array.from({ length: 7 }, (_, index) => {
    const day = planDay(state, index);
    const key = dateKey(day);
    const tasks = tasksFor(state.profile.answers, index);
    const done = tasks.filter(task => isTaskComplete(state, key, task)).length;
    const total = tasks.length;
    let status = 'missed';
    if (!total) status = 'rest';
    else if (key > now) status = 'future';
    else if (state.plan.queued?.[key]) status = 'queued';
    else if (done === total) status = 'done';
    else if (tasks.some(task => progressValue(state, key, task) > 0)) status = 'partial';
    else if (key === now) status = 'today';
    return { day: key, done, total, status };
  });
}

function renderTask(state, day, task) {
  const value = progressValue(state, day, task);
  const checked = isTaskComplete(state, day, task);
  const subline = task.target ? `${value} из ${task.target}` : task.section;
  return `<li class="routine-task" data-task="${task.id}" data-complete="${checked}">
    <button class="routine-check" type="button" data-action="routine:toggle" data-id="${task.id}" data-focus="check-${task.id}" aria-pressed="${checked}" aria-label="Отметка выполнения ${task.title}">
      <span class="routine-check-circle" aria-hidden="true">${checked ? '✓' : ''}</span>
    </button>
    <button class="routine-task-title" type="button" data-action="routine:details" data-id="${task.id}" aria-haspopup="dialog">
      <strong>${task.title}</strong><small>${subline}</small>
    </button>
    <time class="routine-task-time" datetime="${task.time}">${task.time}</time>
  </li>`;
}

function renderRing(done, count) {
  const percentage = Math.round(done / count * 100);
  return `<div class="routine-ring" aria-hidden="true">
    <svg viewBox="0 0 64 64" width="64" height="64" fill="none">
      <circle cx="32" cy="32" r="27" stroke="rgba(255,255,255,.2)" stroke-width="5"/>
      <circle cx="32" cy="32" r="27" stroke="#4fe0a0" stroke-width="5" stroke-linecap="round" pathLength="100" stroke-dasharray="${percentage} 100" transform="rotate(-90 32 32)"${percentage ? '' : ' visibility="hidden"'}/>
    </svg>
    <span class="routine-ring-value">${done}/${count}</span>
  </div>`;
}

function renderHero({ view, title, caption, accent, panel }) {
  return `<header class="routine-hero">
    <div class="routine-hero-heading">
      ${caption ? `<p class="routine-hero-caption">${caption}</p>` : ''}
      <h1 class="view-title" id="${view}-title">${title}</h1>
      <p class="routine-hero-accent">${accent}</p>
    </div>
    <div class="routine-hero-panel">${panel}</div>
  </header>`;
}

function renderToday({ state, renderCoachEntry }) {
  const date = new Date();
  const day = dateKey(date);
  const tasks = todayTasks(state, date);
  const done = tasks.filter(task => isTaskComplete(state, day, task));
  const skipped = tasks.filter(task => skippedTask(state, day, task));
  const remaining = tasks.filter(task => !done.includes(task) && !skipped.includes(task));
  const headline = tasks.length === 0 ? 'Сегодня день отдыха' : `${done.length} из ${tasks.length} выполнено`;
  const firstDay = state.plan.startedOn === day;
  const dateLabel = dateHeading.format(date);
  const hero = renderHero({
    view: 'today',
    title: 'Сегодня',
    caption: firstDay ? dateLabel : '',
    accent: firstDay ? 'Первый день' : dateLabel,
    panel: `<div><h2>${headline}</h2>${tasks.length && done.length === 0 ? '<p>Отмечайте выполненное кружком.</p>' : ''}</div>
      ${tasks.length ? renderRing(done.length, tasks.length) : ''}`
  });
  return `<section class="stack routine-view" aria-labelledby="today-title">
    ${hero}
    <div class="stack routine-content">
      ${navigator.onLine ? '' : '<p class="notice" role="status">Нет сети. Отметки сохраняются в этом браузере.</p>'}
      ${remaining.length ? `<ul class="card routine-task-list" aria-label="Дела на сегодня">${remaining.map(task => renderTask(state, day, task)).join('')}</ul>` : ''}
      ${done.length ? `<details class="card routine-done"${remaining.length === 0 ? ' open' : ''}>
        <summary data-focus="done">Сделано (${done.length})</summary><ul class="routine-task-list">${done.map(task => renderTask(state, day, task)).join('')}</ul>
      </details>` : ''}
      ${skipped.length ? `<details class="card routine-done" open><summary data-focus="skipped">Пропущено (${skipped.length})</summary><ul class="routine-task-list skip-list">${skipped.map(task => `<li><strong>${task.title}</strong><button class="text-action" type="button" data-action="routine:restore" data-id="${task.id}">Вернуть в дела</button></li>`).join('')}</ul></details>` : ''}
      ${tasks.length === 0 ? '<a class="button secondary" href="#week">Посмотреть неделю</a>' : ''}
      ${renderCoachEntry(state)}
    </div>
    <dialog class="routine-dialog card stack" id="routine-details" aria-labelledby="routine-dialog-title"></dialog>
  </section>`;
}

function daySummary(index, tasks) {
  if (tasks.length === 0 && index % 7 !== restDay) return 'Вне срока плана';
  if (index % 7 === restDay) return 'День отдыха';
  if (tasks.length === 2) return 'Два дела';
  return 'Три дела';
}

function renderPlanReport(result, esc) {
  if (result) return `<section class="plan-report plan-report-linked" aria-labelledby="plan-after-labs">
    <a class="card" href="../../labs.html?from=first-day-week#report/${encodeURIComponent(result.reportId)}" aria-label="Открыть связанный отчёт" aria-describedby="plan-lab-instruction">
      <div class="plan-report-copy"><h2 id="plan-after-labs">После анализов</h2><span id="plan-lab-instruction">${esc(result.instruction)}</span></div>
      <span aria-hidden="true">→</span>
    </a>
  </section>`;
  return `<section class="card plan-report stack" aria-labelledby="plan-after-labs">
    <h2 id="plan-after-labs">После анализов</h2>
    <a class="text-action" href="../../labs.html?from=first-day-week">Открыть анализы</a>
  </section>`;
}

function renderPlanShop(esc) {
  const saved = [...readFavorites()].map(productById);
  return `<details class="card routine-done plan-products"${saved.length ? ' open' : ''}><summary>Витрина</summary>
    ${saved.length ? `<h3>Сохранённые товары</h3><ul class="assistant-products">${saved.slice(0, 3).map(product => `<li><a href="../shop.html?product=${product.id}&amp;from=first-day-week">${esc(product.name)}<span aria-hidden="true">→</span></a></li>`).join('')}</ul>` : ''}
    ${saved.length > 3 ? '<a class="text-action" href="../shop.html?view=favorites&amp;from=first-day-week">Всё избранное</a>' : '<a class="text-action" href="../shop.html?from=first-day-week">Открыть каталог</a>'}
  </details>`;
}

function renderWeek({ state, esc, renderCoachEntry }) {
  const selected = weekSelection(state);
  const labReport = readLabPlan(state.profile.id);
  const link = readCoachLink(state.profile.id);
  const days = Array.from({ length: 7 }, (_, index) => {
    const offset = selected.week * 7 + index;
    const date = planDay(state, offset);
    const key = dateKey(date);
    const available = isPlanDay(state.plan, key);
    const tasks = scheduledTasks(state, date, offset, link);
    const complete = tasks.filter(task => isTaskComplete(state, key, task)).length;
    return { date, key, available, tasks, index, offset, complete };
  });
  const { date, key, tasks, index } = days[selected.day];
  const last = days.findLast(day => day.available).date;
  const lastCycle = state.plan.archive?.at(-1);
  const end = planEnd(state.plan);
  const length = lengths[state.plan.length] || lengths['1'];
  const duration = state.plan.length === 'ongoing' ? 'Постоянный план' : `Срок ${length.toLowerCase()}`;
  const hero = renderHero({
    view: 'week',
    title: 'План',
    accent: selected.week === 0 ? 'Первая неделя' : `Неделя ${selected.week + 1}`,
    panel: `<div><h2>${duration}</h2>${end ? `<p>Последний день ${dateFormat.format(shiftedDay(end, -1))}</p>` : ''}</div>`
  });
  return `<section class="stack routine-view" aria-labelledby="week-title">
    ${hero}
    <div class="stack routine-content">
      <div class="routine-week-nav">
        <button type="button" class="button secondary" data-action="routine:week" data-day="-1" aria-label="Предыдущая неделя" ${selected.week === 0 ? 'disabled' : ''}>←</button>
        <span>${dateFormat.format(days[0].date)} – ${dateFormat.format(last)}</span>
        <button type="button" class="button secondary" data-action="routine:week" data-day="1" aria-label="Следующая неделя" ${selected.week >= selected.finalWeek ? 'disabled' : ''}>→</button>
      </div>
      <div class="card routine-week" role="group" aria-label="Дни недели">
        ${days.map(day => `<button class="routine-day" type="button" data-action="routine:day" data-day="${day.index}" data-focus="day-${day.index}" data-done="${day.tasks.length > 0 && day.complete === day.tasks.length}" aria-pressed="${day.index === index}" aria-label="${dateHeading.format(day.date)}. ${daySummary(day.offset, day.tasks)}${day.complete ? `. Выполнено ${day.complete} из ${day.tasks.length}` : ''}" ${day.available ? '' : 'disabled'}>
          <span>${weekdayFormat.format(day.date)}</span><strong>${day.date.getDate()}</strong><span class="routine-day-bar" aria-hidden="true" style="--day-level:${day.tasks.length * 100 / 3}%"></span>
        </button>`).join('')}
      </div>
      ${labReport ? renderPlanReport(labReport, esc) : ''}
      <section class="card stack" aria-labelledby="date-title">
        <h2 id="date-title">${dateHeading.format(date)}</h2>
        ${!tasks.length ? '<p>День отдыха входит в неделю. На этот день дел нет.</p>' : `<ul class="routine-sections">${sections.filter(section => tasks.some(task => task.section === section)).map(section => `<li>
          <h3>${section}</h3>
          <ul>${tasks.filter(task => task.section === section).map(task => `<li><time datetime="${task.time}">${task.time}</time><button type="button" class="routine-detail-link" data-action="routine:details" data-id="${task.id}" aria-haspopup="dialog">${task.title}${skippedTask(state,key,task) ? '<small>Пропущено</small>' : isTaskComplete(state,key,task) ? '<small>Выполнено</small>' : ''}</button></li>`).join('')}</ul>
        </li>`).join('')}</ul>`}
      </section>
      ${labReport ? '' : renderPlanReport(null, esc)}
      ${renderPlanShop(esc)}
      <details class="card routine-done"><summary>История плана</summary><p>Текущий план принят ${dateFormat.format(planDay(state, 0))}.</p>
        ${lastCycle ? `<a class="text-action" href="#cycle">Прошлые периоды</a>` : ''}</details>
      ${renderCoachEntry(state)}
    </div>
    <dialog class="routine-dialog card stack" id="routine-details" aria-labelledby="routine-dialog-title"></dialog>
  </section>`;
}

export function renderRoutine(context) {
  if (context.route === 'today') return renderToday(context);
  if (context.route === 'week') return renderWeek(context);
  return firstPlan(context);
}

function showDetails(context, task, canChange) {
  const dialog = document.querySelector('#routine-details');
  const value = progressValue(context.state, dateKey(new Date()), task);
  dialog.innerHTML = `<h2 id="routine-dialog-title">${task.title}</h2><p>${task.details}</p><p class="hint">${task.section} <time datetime="${task.time}">${task.time}</time></p>
  ${canChange && task.target ? `<form data-action="routine:quantity" class="form stack">
    <input type="hidden" name="id" value="${task.id}">
    <label class="field">Сколько запланировали<input type="number" inputmode="numeric" name="count" min="0" max="${task.target}" step="1" required value="${value}"></label>
    <div class="actions"><button class="button primary" type="submit">Сохранить</button></div>
  </form>` : ''}<div class="actions"><form method="dialog"><button class="button secondary" type="submit">Закрыть</button></form>
  ${canChange && value < completionMark(task) ? `<button type="button" class="text-action" data-action="routine:skip" data-id="${task.id}">Пропустить сегодня</button>` : ''}</div>`;
  dialog.showModal();
}

function writeProgress(state, day, task, value) {
  state.plan.checks[taskKey(day, task)] = value;
  if (state.plan.skips) delete state.plan.skips[taskKey(day, task)];
  if (!navigator.onLine) {
    state.plan.queued ??= {};
    state.plan.queued[day] = true;
  }
}

function setProgress(context, day, task, value) {
  writeProgress(context.state, day, task, value);
  context.save();
  const checked = value >= completionMark(task);
  context.announce(checked ? `${task.title}. Выполнено.` : value ? `Сохранено ${value} из ${task.target}.` : `${task.title}. Отметка снята.`);
  requestAnimationFrame(() => {
    const selector = checked ? '[data-focus="done"]' : `[data-focus="check-${task.id}"]`;
    document.querySelector(selector)?.focus();
  });
}

export function handleRoutine(context, action, formData, button) {
  const { state, route } = context;
  if (route === 'plan-preview' && action === 'routine:simulate-failure' && state.plan.status === 'preview') {
    state.plan.status = 'failed';
    context.save();
    context.go(route);
    return false;
  }
  if (route === 'plan-preview' && action === 'routine:retry' && state.plan.status === 'failed') {
    state.plan.status = 'none';
    context.go(route);
    return false;
  }
  if (action === 'routine:accept' && route === 'plan-preview' && state.profile.confirmed && state.plan.status === 'preview') {
    const duration = formData?.get('length');
    if (!Object.hasOwn(lengths, duration)) return false;
    state.plan.length = duration;
    state.plan.startedOn = dateKey(new Date());
    state.profile.id ||= crypto.randomUUID();
    delete state.plan.weekDay;
    delete state.plan.weekIndex;
    state.plan.status = 'accepted';
    context.save();
    context.go('today');
    return false;
  }
  if (route === 'week') {
    const selected = weekSelection(state);
    const day = Number(button?.dataset.day);
    if (action === 'routine:week' && [-1, 1].includes(day) && selected.week + day >= 0 && selected.week + day <= selected.finalWeek) {
      state.plan.weekIndex = selected.week + day;
      state.plan.weekDay = 0;
      context.save();
      return;
    }
    if (action === 'routine:day' && Number.isInteger(day) && day >= 0 && day <= 6 && isPlanDay(state.plan, dateKey(planDay(state, selected.week * 7 + day)))) {
      state.plan.weekIndex = selected.week;
      state.plan.weekDay = day;
      context.save();
      return;
    }
    if (action === 'routine:details') {
      const offset = selected.week * 7 + selected.day;
      const task = scheduledTasks(state, planDay(state, offset), offset, readCoachLink(state.profile.id)).find(item => item.id === button.dataset.id);
      if (task) showDetails(context, task, false);
    }
    return false;
  }
  if (route !== 'today' || state.plan.status !== 'accepted') return false;
  const date = new Date();
  const day = dateKey(date);
  const id = action === 'routine:quantity' ? formData?.get('id') : button?.dataset.id;
  const task = todayTasks(state, date).find(candidate => candidate.id === id);
  if (!task) return false;
  if (action === 'routine:details') {
    showDetails(context, task, true);
    return false;
  }
  if (action === 'routine:skip' && progressValue(state, day, task) < completionMark(task)) {
    document.querySelector('#routine-details')?.close();
    state.plan.skips ??= {};
    state.plan.skips[taskKey(day, task)] = true;
    context.save();
    context.announce('Дело перемещено в «Пропущено».');
    requestAnimationFrame(() => document.querySelector('[data-focus="skipped"]')?.focus());
    return;
  }
  if (action === 'routine:restore' && skippedTask(state, day, task)) {
    delete state.plan.skips[taskKey(day, task)];
    context.save();
    context.announce('Дело вернулось в список.');
    requestAnimationFrame(() => document.querySelector(`[data-focus="check-${task.id}"]`)?.focus());
    return;
  }
  if (action === 'routine:toggle') {
    const mark = completionMark(task);
    const checked = progressValue(state, day, task) >= mark;
    setProgress(context, day, task, checked ? 0 : mark);
    return;
  }
  if (action === 'routine:quantity' && task.target) {
    const value = Number(formData.get('count'));
    if (!Number.isInteger(value) || value < 0 || value > task.target) return false;
    document.querySelector('#routine-details')?.close();
    setProgress(context, day, task, value);
    return;
  }
  return false;
}
