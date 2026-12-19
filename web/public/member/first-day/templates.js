// Markup from design-input/2026-12-16/first-day. Data adapters below replace demo fixtures.
import {inventory} from '../catalog.js';const productById=id=>inventory.find(p=>p.id===id);
const planEnd=plan=>shiftedDay(dateFromKey(plan.startedOn),7);
const isPlanDay=(plan,key)=>key>=plan.startedOn&&key<dateKey(planEnd(plan));
const todayTasks=state=>state.tasks[state.today]||[];
const scheduledTasks=(state,date)=>state.tasks[dateKey(date)]||[];
const daySummary=(_,tasks)=>tasks.length+' дел';
function icon(path) {
  return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}
const navigation = [
  ['today', 'Сегодня', '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>'],
  ['week', 'План', '<rect x="4" y="5" width="16" height="16" rx="3"/><path d="M4 10h16M8 3v4m8-4v4m-7 9 2 2 4-5"/>'],
  ['assistant', 'Ассистент', '<path d="M12 5v14M5 12h14"/>'],
  ['../../labs.html', 'Анализы', '<path d="M9 3h6m-5 0v7l-4 7a2 2 0 0 0 2 3h8a2 2 0 0 0 2-3l-4-7V3M8 14h8"/>'],
  ['../shop.html', 'Магазин', '<path d="M5 8h14l1 12H4L5 8Zm4 0V6a3 3 0 0 1 6 0v2"/>']
];
export const dateFormat = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });
const weekdayFormat = new Intl.DateTimeFormat('ru', { weekday: 'short' });
const dateHeading = new Intl.DateTimeFormat('ru', { weekday: 'long', day: 'numeric', month: 'long' });
const sections = ['Тренировки', 'Питание', 'Образ жизни', 'Практики'];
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

function planDay(state, offset) {
  const acceptedStart = state.plan.startedOn;
  const start = acceptedStart ? dateFromKey(acceptedStart) : new Date();
  return shiftedDay(start, offset);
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

const taskKey = (day, task) => `${day}:${task.id}`;

function skippedTask(state, day, task) {
  return Boolean(state.plan.skips?.[taskKey(day, task)]);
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
  const date = dateFromKey(state.today);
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
      ${navigator.onLine ? '' : '<p class="notice" role="status">Для сохранения отметки нужно подключение.</p>'}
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

function renderWeek({ state, esc, renderCoachEntry }) {
  const selected = {week:0,day:state.selected,finalWeek:0};
  const labReport = null;
  const link = null;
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
  const length = '7 дней';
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
      
      <section class="card stack" aria-labelledby="date-title">
        <h2 id="date-title">${dateHeading.format(date)}</h2>
        ${!tasks.length ? '<p>День отдыха входит в неделю. На этот день дел нет.</p>' : `<ul class="routine-sections">${sections.filter(section => tasks.some(task => task.section === section)).map(section => `<li>
          <h3>${section}</h3>
          <ul>${tasks.filter(task => task.section === section).map(task => `<li><button type="button" class="routine-detail-link" data-action="routine:details" data-id="${task.id}" aria-haspopup="dialog">${task.title}${skippedTask(state,key,task) ? '<small>Пропущено</small>' : isTaskComplete(state,key,task) ? '<small>Выполнено</small>' : ''}</button></li>`).join('')}</ul>
        </li>`).join('')}</ul>`}
      </section>
      
      
      <details class="card routine-done"><summary>История плана</summary><p>Текущий план принят ${dateFormat.format(planDay(state, 0))}.</p>
        ${lastCycle ? `<a class="text-action" href="#cycle">Прошлые периоды</a>` : ''}</details>
      ${renderCoachEntry(state)}
    </div>
    <dialog class="routine-dialog card stack" id="routine-details" aria-labelledby="routine-dialog-title"></dialog>
  </section>`;
}
function heading(title, back) {
  return `<header class="daily-heading"><h1 class="view-title" id="daily-title">${title}</h1>${back || ''}</header>`;
}
function profileLink(route, label, value, esc) {
  return `<a class="daily-profile-link" href="#${route}"><strong>${label}</strong><span>${esc(value)}</span><span class="daily-arrow" aria-hidden="true">→</span></a>`;
}
function renderAssistant({ state, esc }) {
  const day = state.today;
  const currentTask = todayTasks(state).find(task => task.id === 'pause' && !isTaskComplete(state, day, task));
  const threads = state.daily.messages;
  const pending = state.daily.proposal;
  const pendingToday = pending?.day === day;
  const statuses = { done: 'Дело отмечено в «Сегодня».', cancelled: 'Дело осталось без изменений.', stale: 'Это предложение больше не действует.' };
  const message = row => {
    const products = row.products?.map(productById).filter(Boolean);
    return `<div class="daily-bubble ${row.by === 'you' ? 'mine' : ''}"><p>${esc(row.text)}</p>
      ${products?.length ? `<ul class="assistant-products">${products.map(product => `<li><a href="../shop.html?product=${product.id}&amp;from=first-day-assistant">${esc(product.name)}<span aria-hidden="true">→</span></a></li>`).join('')}</ul>` : ''}</div>`;
  };
  return `<section class="stack daily-view assistant-view" aria-labelledby="daily-title">
    ${heading('Ассистент')}
    <div class="daily-split assistant-split">
      <section class="card stack daily-conversation">
        <div class="daily-thread" aria-label="Переписка">
          ${threads.length ? threads.map(message).join('')
            : '<p class="daily-bubble">Что хотите сделать? Обсудим привычки? Через Polza отправляются вопрос и до трёх последних пар сообщений. Используйте вымышленные данные.</p>'}
        </div>
        ${pending ? `<section class="assistant-proposal stack" aria-label="Подтверждение дела">
          <strong>${esc(pending.title)}</strong>
          ${pending.status === 'pending' && pendingToday ? `<div class="actions">
            <button type="button" class="button primary" data-action="daily:confirm" data-id="${esc(pending.id)}">Да, отметить</button>
            <button type="button" class="button secondary" data-action="daily:cancel" data-id="${esc(pending.id)}">Отмена</button></div>`
          : `<p class="hint" data-result="${esc(pending.status)}">${statuses[pending.status] || statuses.stale}</p>`}
        </section>` : ''}
        ${navigator.onLine ? '' : '<p class="notice" role="status">Нет сети. Повторите отправку после подключения.</p>'}
        <form class="stack assistant-composer" data-action="daily:message">
          <label class="field">Сообщение<textarea name="message" rows="2" maxlength="400" required placeholder="Например, отметь паузу"></textarea></label>
          <button type="submit" class="button primary">Отправить</button>
        </form>
      </section>
      <nav class="assistant-shortcuts" aria-labelledby="assistant-actions">
        <h2 id="assistant-actions">Быстрые действия</h2>
        ${currentTask ? '<button type="button" class="assistant-quick" data-action="daily:suggest">Отметить паузу</button>' : ''}
        <a class="assistant-quick" href="#sleep">Журнал сна</a>
        <a class="assistant-quick" href="/beta?section=labs&back=assistant">Загрузить анализы</a>
        <a class="assistant-quick" href="../shop.html?from=first-day-assistant">Открыть магазин</a>
      </nav>
    </div>
  </section>`;
}


const formatDate=key=>dateFormat.format(dateFromKey(key));
const sleepPhoto = { file: 'amazon-sleep.webp', name: 'Полог тропического леса', author: 'Madeline Hogan', photo: 'looking-up-into-the-canopy-of-a-tropical-forest-AycIWyyCuVo', width:580, height:870 };

function photoPanel({ file, name, author, photo, width, height }) {
  return `<figure class="daily-photo"><img src="/garden/${file}" alt="${name}" width="${width}" height="${height}" decoding="async">
    <figcaption>Амазония, Перу <a href="https://unsplash.com/photos/${photo}" target="_blank" rel="noopener">${author}</a></figcaption></figure>`;
}

function readableDuration(minutes) {
  const hours = Math.floor(minutes / 60);
  const fraction = minutes % 60;
  return [hours ? `${hours} ч` : '', fraction ? `${fraction} мин` : ''].filter(Boolean).join(' ');
}

function renderSleep({ state, esc }) {
  const key = state.sleep.day;
  const nights = Object.fromEntries(state.sleep.nights.map(night=>[night.day,night]));
  const tonight = nights[key];
  const recent = Object.entries(nights).sort(([a],[b]) => b.localeCompare(a)).slice(0, 7);
  return `<section class="stack daily-view sleep-view" aria-labelledby="daily-title">
    ${heading('Журнал сна')}
    <div class="daily-split sleep-split">
      <form class="card stack sleep-form" data-action="daily:night">
        <p class="hint"><time datetime="${key}">${formatDate(key)}</time></p>
        <h2>Прошлая ночь</h2>
        ${tonight ? `<p class="sleep-total">${readableDuration(tonight.minutes)}</p>` : ''}
        <div class="sleep-inputs">
          <label class="field">Легли<input type="time" name="bed" value="${esc(tonight?.bed)}" required></label>
          <label class="field">Встали<input type="time" name="wake" value="${esc(tonight?.wake)}" required></label>
        </div>
        <p class="error" role="status" hidden></p>
        <button class="button primary" type="submit">${tonight ? 'Обновить запись' : 'Записать сон'}</button>
      </form>
      ${photoPanel(sleepPhoto)}
      <section class="card stack sleep-history"><h2>Последние записи</h2>
        ${recent.length ? `<ol>${recent.map(([day, night]) => `<li><time datetime="${esc(day)}">${formatDate(day)}</time><span>${esc(night.bed)} – ${esc(night.wake)}</span><strong>${readableDuration(night.minutes)}</strong></li>`).join('')}</ol>`
        : '<p class="hint">Здесь появится первая сохранённая ночь.</p>'}
      </section>
    </div>
  </section>`;
}


export {renderSleep,readableDuration,navigation,icon,renderToday,renderWeek,renderAssistant,renderHero,profileLink,heading,shiftedDay};
