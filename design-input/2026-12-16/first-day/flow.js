import { renderAccess, handleAccess } from './access.js';
import { renderInterview, handleInterview } from './interview.js';
import { renderRoutine, handleRoutine, planExpired } from './routine.js';
import { renderCoach, renderCoachEntry, handleCoach } from './coach.js';
import { firstDayKey as storageKey, coachLinkKey, clearCoachLink, readCoachLink } from './coach-bridge.js';
import { dailyRoutes, renderDaily, handleDaily } from './daily.js';
import { accountRoutes, renderAccount, handleAccount } from './account.js';
import { labsKey, verifiedClient } from '../lab-connection.js';
import { favoriteKey } from '../shop-catalog.js';

const search = new URLSearchParams(location.search);
let shopDraft = (search.get('shopQuery') || '').trim().slice(0, 160);
const parentToken = search.get('parent') || '';
const parentView = /^[0-9a-f-]{36}$/.test(parentToken);
const accessStages = new Set(['entry', 'phone', 'code', 'birth', 'consent', 'consent-code', 'parent-contact', 'parent-wait', 'underage']);
const interviewStages = new Set(['interview', 'summary']);
const routineStages = new Set(['plan-preview', 'today', 'week']);
const planRoutes = new Set(['today', 'week', 'coach', ...dailyRoutes, ...accountRoutes]);
const target = document.querySelector('#view');
const progress = document.querySelector('#step-progress');
const dock = document.querySelector('#dock');
const status = document.querySelector('#announcement');
const signoutButton = document.querySelector('[data-action="flow:signout"]');
const restartButton = document.querySelector('[data-action="flow:restart"]');
const restartDialog = document.querySelector('#restart-dialog');
const footer = document.querySelector('#demo-footer');
const profileLink = document.querySelector('#profile-link');
const demoLabel = document.querySelector('.demo-mode');
let storageReady = true;
let revision = 0;
let prepareTimer;

function emptyState() {
  return {
    access: { method: '', verified: false, age: null, consent: false, parent: 'none', stage: 'entry', invitation: '' },
    profile: { answers: {}, confirmed: false },
    plan: { status: 'none', length: '1', checks: {} },
    daily: { nights: {}, reminders: {}, messages: [], proposal: null },
    account: { devices: ['phone'], billing: null }
  };
}
function readState() {
  const defaults = emptyState();
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey));
    if (!stored) return defaults;
    const access = { ...defaults.access, ...stored.access };
    if (access.consent && !access.registeredOn) access.registeredOn = stored.plan?.archive?.[0]?.start || stored.plan?.startedOn;
    return {
      access,
      profile: { ...defaults.profile, ...stored.profile, answers: { ...stored.profile?.answers } },
      plan: { ...defaults.plan, ...stored.plan, checks: { ...stored.plan?.checks } },
      daily: { ...defaults.daily, ...stored.daily },
      account: { ...defaults.account, ...stored.account }
    };
  } catch {
    storageReady = false;
    return defaults;
  }
}
let state = readState();
if (!parentView && !state.profile.id && state.plan.status === 'accepted' && canEnter()) {
  state.profile.id = crypto.randomUUID();
  save();
}
const invitation = search.get('ref') || '';
if (!parentView && !state.access.invitation && /^[\w.-]{1,60}$/.test(invitation)) {
  state.access.invitation = invitation;
  save();
}

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
    storageReady = true;
    return true;
  } catch {
    storageReady = false;
    return false;
  }
}
function announce(text) { status.textContent = text; }
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, symbol => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[symbol]);
}
function canEnter() {
  return verifiedClient(state.access);
}
function resolveRoute(requested) {
  if (parentView) return 'parent';
  if (requested === 'entry') return 'entry';
  if (!canEnter()) {
    const stage = state.access.stage;
    return accessStages.has(stage) ? stage : 'entry';
  }
  if (!state.profile.confirmed) return requested === 'summary' ? 'summary' : 'interview';
  if (state.plan.status !== 'accepted') return 'plan-preview';
  const route = planRoutes.has(requested) ? requested : 'today';
  return route === 'today' && planExpired(state.plan) ? 'cycle' : route;
}
function linkTo(route) { return route === 'entry' ? location.pathname + location.search : '#' + route; }
function go(destination) {
  const route = resolveRoute(destination);
  if ((location.hash.slice(1) || 'entry') !== route) history.pushState(null, '', linkTo(route));
  render(true);
}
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
function renderDock(route) {
  const active = planRoutes.has(route);
  dock.hidden = !active;
  if (!active) return;
  dock.innerHTML = navigation.map(([destination, label, drawing]) => {
    const local = planRoutes.has(destination);
    let link = local ? '#' + destination : destination;
    if (destination === '../../labs.html') link += `?from=first-day-${accountRoutes.has(route) ? 'profile' : route}`;
    if (destination === '../shop.html') {
      const source = route === 'week' || route === 'assistant' ? route : 'today';
      link += `?from=first-day-${source}`;
    }
    const attributes = local ? ` data-action="flow:nav" data-route="${destination}"` : '';
    const selected = route === destination ? ' aria-current="page"' : '';
    const className = destination === 'assistant' ? ' class="dock-main"' : '';
    return `<a href="${link}" aria-label="${label}"${attributes}${selected}${className}>${icon(drawing)}<span>${label}</span></a>`;
  }).join('');
}
function renderProgress(route) {
  const activeStep = interviewStages.has(route) ? 1 : route === 'plan-preview' ? 2 : 0;
  progress.hidden = parentView || planRoutes.has(route) || route === 'underage';
  if (progress.hidden) return;
  progress.innerHTML = `<ol class="journey" aria-label="Этапы первого входа">${['Вход', 'Анкета', 'План'].map((label, index) => `<li${index === activeStep ? ' aria-current="step"' : ''}${index < activeStep ? ' data-complete' : ''}>${label}</li>`).join('')}</ol>`;
}
function schedulePlanPreview(route) {
  clearTimeout(prepareTimer);
  if (route !== 'plan-preview') return;
  if (state.plan.status === 'none') {
    state.plan.status = 'preparing';
    state.plan.readyAt = Date.now() + 600;
    save();
  }
  if (state.plan.status !== 'preparing') return;
  prepareTimer = setTimeout(() => {
    if (state.plan.status !== 'preparing') return;
    state.plan.status = navigator.onLine ? 'preview' : 'failed';
    delete state.plan.readyAt;
    save();
    render(true);
    announce(state.plan.status === 'preview' ? 'Стартовый план готов.' : 'Подготовка плана прервалась. Можно повторить.');
  }, Math.max(0, state.plan.readyAt - Date.now()));
}
function render(focus = false, dailyAction = '') {
  revision++;
  const requested = location.hash.slice(1) || 'entry';
  const route = resolveRoute(requested);
  if (route !== requested) history.replaceState(null, '', linkTo(route));
  const sameCoachView = document.body.dataset.route === 'coach' && route === 'coach';
  const sameAssistant = document.body.dataset.route === 'assistant' && route === 'assistant';
  const draft = (sameCoachView || (sameAssistant && dailyAction !== 'daily:message')) ? target.querySelector('textarea[name="message"]') : null;
  const draftDisplayed = document.activeElement === draft;
  const thread = sameCoachView ? target.querySelector('.coach-messages') : null;
  const lastMessage = thread?.lastElementChild?.dataset.message;
  document.body.dataset.route = route;
  document.body.toggleAttribute('data-account-route', accountRoutes.has(route));
  document.querySelector('#content').toggleAttribute('data-botanical-margins', route !== 'profile' && !accountRoutes.has(route));
  schedulePlanPreview(route);
  const context = { state, route, go, save, esc, announce, parentToken, renderCoachEntry };
  const module = accountRoutes.has(route) ? renderAccount : dailyRoutes.has(route) ? renderDaily : route === 'coach' ? renderCoach : interviewStages.has(route) ? renderInterview : routineStages.has(route) ? renderRoutine : renderAccess;
  target.innerHTML = module(context);
  if (draft) {
    const replacement = target.querySelector('textarea[name="message"]');
    if (replacement) {
      replacement.value = draft.value;
      if (draftDisplayed && !focus) {
        replacement.focus({ preventScroll: true });
        replacement.setSelectionRange(draft.selectionStart, draft.selectionEnd);
      }
    }
  }
  if (route === 'assistant' && shopDraft) {
    const composer = target.querySelector('.assistant-composer textarea');
    if (composer && !composer.value) composer.value = `Найди ${shopDraft}`;
    shopDraft = '';
    const url = new URL(location.href);
    url.searchParams.delete('shopQuery');
    history.replaceState(null, '', url);
  }
  const newThread = target.querySelector('.coach-messages');
  if (newThread && thread) {
    const last = newThread.lastElementChild;
    if (last && last.dataset.message !== lastMessage) {
      last.dataset.arrived = '';
      newThread.scrollTop = newThread.scrollHeight;
    } else newThread.scrollTop = thread.scrollTop;
  } else if (newThread) newThread.scrollTop = newThread.scrollHeight;
  const assistantThread = target.querySelector('.daily-thread');
  if (assistantThread) assistantThread.scrollTop = assistantThread.scrollHeight;
  if (dailyAction === 'daily:confirm') target.querySelector('[data-result="done"]')?.setAttribute('data-arrived', '');
  if (!storageReady) target.insertAdjacentHTML('afterbegin', '<p class="notice" role="status">Браузер ограничил хранение. Прогресс доступен пока открыта вкладка.</p>');
  renderProgress(route);
  renderDock(route);
  const started = state.access.stage !== 'entry' || state.access.verified || state.profile.confirmed;
  restartButton.hidden = parentView || !started;
  signoutButton.hidden = !planRoutes.has(route);
  profileLink.hidden = !planRoutes.has(route);
  demoLabel.hidden = !profileLink.hidden;
  footer.hidden = parentView;
  if (!focus) return;
  const next = target.querySelector('[data-focus]') || target.querySelector('h1') || document.querySelector('#content');
  if (!next.hasAttribute('tabindex')) next.tabIndex = -1;
  next.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: 'instant' });
}

async function deleteAccount() {
  const id = state.profile.id;
  if (!id) return false;
  try {
    if (readCoachLink(id) && !await clearCoachLink(id)) return false;
    if (state.profile.id !== id) return false;
    localStorage.removeItem(labsKey(id));
    localStorage.removeItem(storageKey);
  } catch {
    return false;
  }
  state = emptyState();
  go('entry');
  announce('Демоаккаунт удалён.');
  return true;
}

async function dispatch(action, button, formData = new FormData()) {
  if (!action) return;
  if (action === 'flow:nav') { go(button.dataset.route); return; }
  if (action === 'flow:restart') { restartDialog.showModal(); return; }
  if (action === 'flow:cancel-restart') { restartDialog.close(); return; }
  if (action === 'flow:signout') {
    Object.assign(state.access, { verified: false, stage: 'entry', error: '' });
    save();
    go('entry');
    return;
  }
  if (action === 'flow:confirm-restart') {
    if (readCoachLink(state.profile.id) && !await clearCoachLink(state.profile.id)) {
      restartDialog.querySelector('.notice').hidden = false;
      return;
    }
    restartDialog.close();
    state = emptyState();
    if (/^[\w.-]{1,60}$/.test(invitation)) state.access.invitation = invitation;
    save();
    go('entry');
    return;
  }
  const route = resolveRoute(location.hash.slice(1) || 'entry');
  if (accountRoutes.has(route)) {
    const changed = await handleAccount({ state, route, save, announce, deleteAccount }, action, button);
    if (changed && document.body.dataset.route === route) {
      render();
      const replacement = target.querySelector(`[data-action="${action}"]:not(:disabled)`) || target.querySelector('h1');
      if (replacement.matches('h1')) replacement.tabIndex = -1;
      replacement.focus({ preventScroll: true });
    }
    return;
  }
  if (dailyRoutes.has(route)) {
    const changed = handleDaily({ state, route, go, save, esc, announce }, action, formData, button);
    if (changed) {
      render(false, action);
      const active = route === 'assistant' ? target.querySelector('textarea') : target.querySelector('form button[type="submit"]');
      active?.focus({ preventScroll: true });
    }
    return;
  }
  if (route === 'coach') {
    const refreshCoach = selector => {
      if (resolveRoute(location.hash.slice(1)) !== 'coach') return;
      render();
      const element = target.querySelector(selector);
      if (element?.matches('h1')) element.tabIndex = -1;
      element?.focus({ preventScroll: true });
    };
    button.disabled = true;
    try { await handleCoach({ state, save, announce, refreshCoach }, action, formData, button); }
    finally { button.disabled = false; }
    return;
  }
  const handler = accessStages.has(route) || route === 'parent' ? handleAccess : interviewStages.has(route) ? handleInterview : handleRoutine;
  const before = revision;
  const focusKey = ['action', 'id', 'day', 'key', 'answer'].map(key => [key, button?.dataset?.[key]]);
  const result = handler({ state, route, go, save, esc, announce, parentToken }, action, formData, button);
  if (result === false || revision !== before) return;
  if (action.startsWith('routine:')) {
    render();
    const replacement = [...target.querySelectorAll('[data-action]')].find(el => focusKey.every(([key, value]) => el.dataset[key] === value));
    const focusTarget = (replacement && !replacement.disabled) ? replacement : target.querySelector('[data-focus]:not(:disabled), h1');
    if (focusTarget && !focusTarget.matches('button, a, input, select, [tabindex]')) focusTarget.tabIndex = -1;
    focusTarget?.focus({ preventScroll: true });
  } else {
    render(true);
  }
}
document.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (!button || button.matches('form, [type="submit"]') || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  dispatch(button.dataset.action, button);
});
document.addEventListener('submit', event => {
  const action = event.submitter?.dataset.action || event.target.dataset.action;
  if (!action) return;
  event.preventDefault();
  dispatch(action, event.submitter || event.target, new FormData(event.target, event.submitter));
});
window.addEventListener('hashchange', () => { if (location.hash !== '#content') render(true); });
window.addEventListener('popstate', () => { if (location.hash !== '#content') render(true); });
window.addEventListener('storage', event => {
  if (event.key === storageKey) {
    state = readState();
    render();
  } else if (event.key === coachLinkKey && ['coach','week','today'].includes(document.body.dataset.route)) {
    if (!document.querySelector('#coach-revoke-dialog[open]')) render();
  } else if (document.body.dataset.route === 'week' && (event.key === favoriteKey ||
    (state.profile.id && event.key === labsKey(state.profile.id)))) {
    if (!document.querySelector('.routine-dialog[open]')) render();
  }
});
for (const event of ['online','offline']) window.addEventListener(event, () => {
  if (event === 'online' && state.plan.queued) {
    state = readState();
    delete state.plan.queued;
    save();
  }
  const route = document.body.dataset.route;
  if ((routineStages.has(route) || route === 'coach' || route === 'assistant') && !document.querySelector('main dialog[open]')) render();
});
if (navigator.onLine && state.plan.queued) {
  delete state.plan.queued;
  save();
}
render();
