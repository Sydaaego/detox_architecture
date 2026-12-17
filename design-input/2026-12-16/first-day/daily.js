import { renderCoachEntry } from './coach.js';
import { INTERVIEW_QUESTIONS } from './interview.js';
import { confirmDailyMark, cycleTotals, dateFormat, dateFromKey, dateKey, isTaskComplete, planEnd, planExpired, todayTasks } from './routine.js';
import { matchProducts, productById } from '../shop-catalog.js';
import { deviceCount } from './account.js';

export const dailyRoutes = new Set(['assistant', 'sleep', 'profile', 'reminders', 'cycle']);
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const formatDate = key => dateFormat.format(dateFromKey(key));
const reminderDefaults = { morning: '09:00', evening: '20:00', morningOn: false, eveningOn: false, push: false, telegram: false };
const wordsForTasks = [['walk', /прогулк/], ['pauses', /пауз/], ['notice', /ужин/], ['journal', /запис|итог|практик/]];
const sleepPhoto = { file: 'amazon-sleep.webp', name: 'Полог тропического леса', author: 'Madeline Hogan', photo: 'looking-up-into-the-canopy-of-a-tropical-forest-AycIWyyCuVo', width:580, height:870 };

function photoPanel({ file, name, author, photo, width, height }) {
  return `<figure class="daily-photo"><img src="../app-assets/${file}" alt="${name}" width="${width}" height="${height}" decoding="async">
    <figcaption>Амазония, Перу <a href="https://unsplash.com/photos/${photo}" target="_blank" rel="noopener">${author}</a></figcaption></figure>`;
}

function heading(title, back) {
  return `<header class="daily-heading"><h1 class="view-title" id="daily-title">${title}</h1>${back || ''}</header>`;
}

const backTo = (route, label) => `<a class="text-action" href="#${route}">${label}</a>`;

function readableDuration(minutes) {
  const hours = Math.floor(minutes / 60);
  const fraction = minutes % 60;
  return [hours ? `${hours} ч` : '', fraction ? `${fraction} мин` : ''].filter(Boolean).join(' ');
}

export function elapsedNight(bed, wake) {
  if (!timePattern.test(bed) || !timePattern.test(wake)) return 0;
  const minutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
  return (minutes(wake) + 1440 - minutes(bed)) % 1440;
}

function renderSleep({ state, esc }) {
  const key = dateKey(new Date());
  const nights = state.daily.nights;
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

function savedReminderLabel(settings) {
  const times = [settings.morningOn ? settings.morning : '', settings.eveningOn ? settings.evening : ''].filter(Boolean);
  return times.length ? times.join(' и ') : 'Выключены';
}

function renderReminders({ state, esc }) {
  const settings = { ...reminderDefaults, ...state.daily.reminders };
  const enabled = settings.morningOn || settings.eveningOn;
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const row = (key, title) => `<div class="reminder-row">
    <label class="reminder-choice"><input type="checkbox" name="${key}On" ${settings[`${key}On`] ? 'checked' : ''}>${title}</label>
    <label class="field"><span class="sr-only">Время ${key === 'morning' ? 'утром' : 'вечером'}</span><input type="time" name="${key}" value="${esc(settings[key])}" required></label>
  </div>`;
  return `<section class="stack daily-view" aria-labelledby="daily-title">
    ${heading('Напоминания', backTo('profile', 'К профилю'))}
    <form class="card stack reminders-form" data-action="daily:reminders">
      <h2>Расписание</h2><p class="hint">Часовой пояс ${esc(timezone)}</p>
      ${row('morning', 'Утром')}${row('evening', 'Вечером')}
      <fieldset class="reminder-channels"><legend>Каналы доставки</legend>
        <label class="reminder-choice"><input type="checkbox" name="push" ${settings.push ? 'checked' : ''}>Push</label>
        <label class="reminder-choice"><input type="checkbox" name="telegram" ${settings.telegram ? 'checked' : ''}>Telegram</label>
      </fieldset>
      <p class="error" role="status" hidden></p>
      <button class="button primary" type="submit">Сохранить расписание</button>
    </form>
    <section class="card stack reminder-preview"><h2>Сохранённое расписание</h2><p class="reminder-time">${esc(savedReminderLabel(settings))}</p>
      ${enabled ? '<details><summary>Посмотреть пример</summary><p>Загляните в «Сегодня», когда будет удобно.</p></details>' : ''}
      <p class="hint">${settings.push || settings.telegram ? `Каналы ${[settings.push && 'Push', settings.telegram && 'Telegram'].filter(Boolean).join(' и ')}.` : 'Каналы доставки выключены.'} В демо сохраняется выбор каналов.</p>
    </section>
  </section>`;
}

function profileLink(route, label, value, esc) {
  return `<a class="daily-profile-link" href="#${route}"><strong>${label}</strong><span>${esc(value)}</span><span class="daily-arrow" aria-hidden="true">→</span></a>`;
}

function renderProfile({ state, esc }) {
  const settings = { ...reminderDefaults, ...state.daily.reminders };
  const end = planEnd(state.plan);
  const period = planExpired(state.plan) ? 'Срок завершён' : end ? `До ${dateFormat.format(end)}` : 'Без даты окончания';
  const recentNight = Object.entries(state.daily.nights).sort(([a],[b]) => b.localeCompare(a))[0];
  const answers = INTERVIEW_QUESTIONS.map(question => {
    const option = question.options.find(([id]) => id === state.profile.answers[question.key]);
    return option ? `<div class="profile-answer"><dt>${esc(question.label)}</dt><dd>${esc(option[1])}</dd></div>` : '';
  }).join('');
  return `<section class="stack daily-view profile-view" aria-labelledby="daily-title">
    ${heading('Профиль')}
    <div class="daily-split profile-split">
      <nav class="card daily-profile-menu" aria-labelledby="profile-settings">
        <h2 id="profile-settings">Настройки</h2>
        ${profileLink('reminders', 'Напоминания', savedReminderLabel(settings), esc)}
        ${profileLink('sleep', 'Журнал сна', recentNight ? readableDuration(recentNight[1].minutes) : 'Пока нет записей', esc)}
        ${profileLink('devices', 'Устройства', `Активные сеансы · ${deviceCount(state)} из 3`, esc)}
        ${profileLink('billing', 'Тарифы', 'Доступ мини-беты', esc)}
      </nav>
      <div class="stack">
        <a class="card profile-period" href="#cycle">
          <strong>Периоды плана</strong><span>${esc(period)}</span><span class="daily-arrow" aria-hidden="true">→</span>
        </a>
        <details class="card daily-profile-summary"><summary>Анкета</summary><dl>${answers}</dl></details>
      </div>
    </div>
    ${renderCoachEntry(state)}
    <a class="text-action profile-privacy-link" href="#privacy">Управление данными</a>
  </section>`;
}

function renderCycle({ state }) {
  const finished = planExpired(state.plan);
  const active = finished ? cycleTotals(state) : null;
  const archive = state.plan.archive || [];
  const end = planEnd(state.plan);
  return `<section class="stack daily-view" aria-labelledby="daily-title">
    ${heading(finished ? 'План завершён' : 'Периоды плана', backTo('week', 'Вернуться к плану'))}
    ${active ? `<section class="card stack cycle-current">
      <p><time datetime="${active.start}">${formatDate(active.start)}</time> – <time datetime="${active.end}">${formatDate(active.end)}</time></p>
      <h2>${active.done} из ${active.total} выполнено</h2>
      <button type="button" class="button primary" data-action="daily:renew">Подготовить новый план</button>
    </section>` : `<section class="card stack"><h2>Текущий период</h2><p>${end ? `До ${dateFormat.format(end)}` : 'Без даты окончания'}</p></section>`}
    <section class="card stack sleep-history"><h2>Прошлые периоды</h2>
      ${archive.length ? `<ol>${[...archive].reverse().map(item => `<li><span>${formatDate(item.start)} – ${formatDate(item.end)}</span><strong>${item.done} из ${item.total}</strong></li>`).join('')}</ol>`
      : '<p class="hint">Более ранних периодов пока нет.</p>'}
    </section>
  </section>`;
}

function renderAssistant({ state, esc }) {
  const day = dateKey(new Date());
  const currentTask = todayTasks(state).find(task => task.id === 'walk' && !isTaskComplete(state, day, task));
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
            : '<p class="daily-bubble">Что хотите сделать? Могу отметить дело или найти товар.</p>'}
        </div>
        ${pending ? `<section class="assistant-proposal stack" aria-label="Подтверждение дела">
          <strong>${esc(pending.title)}</strong>
          ${pending.status === 'pending' && pendingToday ? `<div class="actions">
            <button type="button" class="button primary" data-action="daily:confirm" data-id="${esc(pending.id)}">Да, отметить</button>
            <button type="button" class="button secondary" data-action="daily:cancel" data-id="${esc(pending.id)}">Отмена</button></div>`
          : `<p class="hint" data-result="${esc(pending.status)}">${statuses[pending.status] || statuses.stale}</p>`}
        </section>` : ''}
        ${navigator.onLine ? '' : '<p class="notice" role="status">Нет сети. Отметки в этом демо сохраняются в браузере.</p>'}
        <form class="stack assistant-composer" data-action="daily:message">
          <label class="field">Сообщение<textarea name="message" rows="2" maxlength="400" required placeholder="Например, отметь прогулку"></textarea></label>
          <button type="submit" class="button primary">Отправить</button>
        </form>
      </section>
      <nav class="assistant-shortcuts" aria-labelledby="assistant-actions">
        <h2 id="assistant-actions">Быстрые действия</h2>
        ${currentTask ? '<button type="button" class="assistant-quick" data-action="daily:suggest">Отметить прогулку</button>' : ''}
        <a class="assistant-quick" href="#sleep">Журнал сна</a>
        <a class="assistant-quick" href="../../labs.html?from=first-day-assistant#upload/assistant">Загрузить анализы</a>
        <a class="assistant-quick" href="../shop.html?from=first-day-assistant">Открыть магазин</a>
      </nav>
    </div>
  </section>`;
}

export function renderDaily(context) {
  return { sleep: renderSleep, reminders: renderReminders, profile: renderProfile, cycle: renderCycle, assistant: renderAssistant }[context.route](context);
}

function formError(button, message) {
  const feedback = button.form.querySelector('.error');
  feedback.textContent = message;
  feedback.hidden = false;
  return false;
}

function recordNight(context, data, button) {
  const bed = data.get('bed');
  const wake = data.get('wake');
  const minutes = elapsedNight(bed, wake);
  if (!minutes) return formError(button, 'Укажите разное время для сна и подъёма.');
  context.state.daily.nights[dateKey(new Date())] = { bed, wake, minutes };
  return 'Запись о сне сохранена.';
}

function recordReminders(context, data, button) {
  const morning = data.get('morning');
  const evening = data.get('evening');
  if (!timePattern.test(morning) || !timePattern.test(evening)) return formError(button,'Проверьте время напоминаний.');
  context.state.daily.reminders = { morning, evening, morningOn: data.has('morningOn'), eveningOn: data.has('eveningOn'), push: data.has('push'), telegram: data.has('telegram') };
  return 'Расписание напоминаний сохранено.';
}

function prepareAction(context, message) {
  const { state, go, save } = context;
  const normalized = message.toLowerCase();
  if (/^(удалить|удали)\s+(мой\s+)?аккаунт[.!?\s]*$/.test(normalized)) {
    go('privacy');
    return false;
  }
  if (/^отмен(ить|и)\s+продление[.!?\s]*$/.test(normalized)) {
    go('tariffs');
    return false;
  }
  if (/^(сон|журнал сна|записать сон|запиши сон)[.!?\s]*$/.test(normalized)) {
    go('sleep');
    return false;
  }
  if (/^(анализы|загрузить анализы|прикрепить анализы)[.!?\s]*$/.test(normalized)) {
    location.assign('../../labs.html?from=first-day-assistant#upload/assistant');
    return false;
  }
  const taskId = /^(отметь|отметить)\s/.test(normalized) && wordsForTasks.find(([, match]) => match.test(normalized))?.[0];
  const task = todayTasks(state).find(item => item.id === taskId);
  const day = dateKey(new Date());
  let reply = 'В этом демо доступны отметки дел и переходы из «Быстрых действий».';
  let matches;
  const search = /^(?:найди|найти|покажи|открой)\s+(?:(?:товар|карточку)\s+)?(.+)$/i.exec(message);
  if (search) {
    matches = matchProducts(search[1]).slice(0, 4);
    reply = matches.length ? 'Подходящие позиции в каталоге' : 'В каталоге нет совпадений. Попробуйте другое название.';
  } else if (task && !isTaskComplete(state, day, task)) {
    state.daily.proposal = { id: crypto.randomUUID(), title: task.title, task: task.id, day, status: 'pending' };
    reply = 'Подтвердите отметку.';
  } else if (task) reply = 'Это дело уже отмечено.';
  else if (taskId) reply = 'Этого дела сегодня нет в плане.';
  const response = {by:'assistant',text:reply};
  if (matches?.length) response.products = matches.map(product => product.id);
  state.daily.messages = [...state.daily.messages, {by:'you',text:message}, response].slice(-30);
  save();
  return reply;
}

export function handleDaily(context, action, data, button) {
  const { state, save, announce, go, route } = context;
  let result;
  if (route === 'sleep' && action === 'daily:night') result = recordNight(context, data, button);
  if (route === 'reminders' && action === 'daily:reminders') result = recordReminders(context, data, button);
  if (route === 'assistant' && (action === 'daily:message' || action === 'daily:suggest')) {
    const message = action === 'daily:suggest' ? 'Отметь прогулку' : String(data.get('message') || '').trim();
    if (!message || message.length > 400) return false;
    const reply = prepareAction(context, message);
    if (!reply) return false;
    announce(reply);
    return true;
  }
  if (route === 'assistant' && (action === 'daily:confirm' || action === 'daily:cancel')) {
    const proposal = state.daily.proposal;
    if (!proposal || proposal.id !== button.dataset.id || proposal.status !== 'pending') return false;
    if (action === 'daily:cancel') {
      proposal.status = 'cancelled';
      result = 'Предложение отменено.';
    } else {
      const completed = confirmDailyMark(context, proposal.day, proposal.task);
      proposal.status = completed ? 'done' : 'stale';
      result = completed ? 'Дело отмечено в «Сегодня».' : 'Это предложение больше не действует.';
    }
  }
  if (route === 'cycle' && action === 'daily:renew' && planExpired(state.plan)) {
    state.plan.archive = [...(state.plan.archive || []), cycleTotals(state)];
    state.plan.status = 'none';
    save();
    go('plan-preview');
    return false;
  }
  if (!result) return false;
  save();
  announce(result);
  return true;
}
