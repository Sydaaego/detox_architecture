import { dateFormat, dateFromKey, dateKey } from './routine.js';

export const accountRoutes = new Set(['devices', 'privacy', 'billing', 'tariffs']);
const deviceLimit = 3;
const exampleDevices = { phone: 'Телефон', tablet: 'Планшет' };
const tiers = {
  free: { name: 'Бесплатный', price: 0, items: ['Свой план тренировок', 'Трекер привычек и серии', 'Напоминания трекера'] },
  plus: { name: 'С ассистентом', price: 300, items: ['Всё из бесплатного', 'План от ИИ и ассистент', 'Расшифровка анализов', 'Разговор с ИИ-психологом при старте и раз в неделю'] },
  max: { name: 'Максимум', price: 500, items: ['Всё из тарифа «С ассистентом»', 'Поддержка ИИ-психолога', 'Личные push и лёгкие практики', 'Браслет и премиальная поддержка'] }
};

function accountPage(title, content, parent = 'profile', back = 'К профилю') {
  return `<section class="stack daily-view account-view" aria-labelledby="account-title">
    <header class="daily-heading"><h1 class="view-title" id="account-title">${title}</h1><a class="text-action" href="#${parent}">${back}</a></header>
    ${content}
  </section>`;
}

function actionButton(action, label, style = 'secondary', attributes = '') {
  return `<button type="button" class="button ${style}" data-action="account:${action}"${attributes}>${label}</button>`;
}

function confirmation(title, description, confirm) {
  return `<dialog class="card stack account-dialog" aria-labelledby="account-dialog-title">
    <h2 id="account-dialog-title">${title}</h2><p>${description}</p>
    <p class="error" role="status" hidden></p>
    <div class="actions">${confirm}${actionButton('close', 'Отмена', 'secondary', ' autofocus')}</div>
  </dialog>`;
}

export function deviceCount(state) {
  return 1 + Object.keys(exampleDevices).filter(id => state.account.devices.includes(id)).length;
}

function renderDevices(state) {
  const count = deviceCount(state);
  const rows = Object.entries(exampleDevices).filter(([id]) => state.account.devices.includes(id));
  return accountPage('Устройства', `
    <section class="card stack account-list">
      <header><h2>Активные сеансы</h2><strong>${count} из ${deviceLimit}</strong></header>
      <ul class="account-devices">
        <li><div><strong>Этот браузер</strong><span>Текущий сеанс</span></div><button class="button secondary" type="button" data-action="flow:signout">Выйти</button></li>
        ${rows.map(([id, name]) => `<li><div><strong>${name}</strong><span>Тестовый сеанс</span></div>${actionButton('revoke', 'Завершить', 'secondary', ` data-id="${id}" aria-label="Завершить сеанс · ${name}" aria-haspopup="dialog"`)}</li>`).join('')}
      </ul>
      <p class="hint">${count === deviceLimit ? 'Лимит достигнут. Завершите один из сеансов, чтобы освободить место.' : 'Тестовые сеансы показывают, как работает лимит устройств.'}</p>
      ${actionButton('add-device', 'Добавить тестовый сеанс', 'secondary', count >= deviceLimit ? ' disabled' : '')}
    </section>
    ${confirmation('Завершить сеанс?', 'Это освободит одно место для входа.', actionButton('confirm-revoke', 'Завершить сеанс', 'primary'))}`);
}

function renderPrivacy() {
  return accountPage('Управление данными', `<section class="card stack account-list account-privacy">
    <h2>Удаление аккаунта</h2><p>Удалятся данные текущего демопрофиля в этом браузере, включая анкету, план, журнал, связанные анализы и переписку с тренером.</p>
    ${actionButton('delete', 'Удалить аккаунт', 'secondary account-danger', ' aria-haspopup="dialog"')}
  </section>${confirmation('Удалить аккаунт?', 'Для повторного входа потребуется заполнить анкету заново.', actionButton('confirm-delete', 'Удалить аккаунт', 'primary account-destructive'))}`);
}

function remainingTrialDays(state, today) {
  const start = dateFromKey(state.access.registeredOn || state.plan.startedOn || today);
  if (!Number.isFinite(start.getTime())) return 0;
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return Math.min(7, Math.max(0, Math.round((end - dateFromKey(today)) / 86400000)));
}

function nextCharge(startedOn, today) {
  const start = dateFromKey(startedOn);
  const now = dateFromKey(today);
  let months = Math.max(1, (now.getFullYear() - start.getFullYear()) * 12 + now.getMonth() - start.getMonth());
  const boundary = offset => {
    const date = new Date(start.getFullYear(), start.getMonth() + offset, 1, 12);
    const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    date.setDate(Math.min(start.getDate(), last));
    return dateKey(date);
  };
  if (boundary(months) <= today) months++;
  return boundary(months);
}

function subscription(state) {
  const today = dateKey(new Date());
  const { billing } = state.account;
  if (!billing) {
    const days = remainingTrialDays(state, today);
    return { type: days ? 'trial' : 'free', days };
  }
  if (billing.id === 'free' || (!billing.renew && billing.until <= today)) return { type: 'free' };
  return { type: 'paid', tier: tiers[billing.id], id: billing.id, renew: billing.renew, until: billing.renew ? nextCharge(billing.startedOn, today) : billing.until };
}

function trialRing(days) {
  return `<div class="account-ring" aria-hidden="true"><svg viewBox="0 0 80 80" fill="none"><circle class="account-ring-track" cx="40" cy="40" r="34"/><circle class="account-ring-progress" cx="40" cy="40" r="34" pathLength="7" stroke-dasharray="${days} 7" transform="rotate(-90 40 40)"/></svg><span>${days}<small>из 7</small></span></div>`;
}

function renderBilling() {
  return accountPage('Тарифы', `<section class="card stack account-hero account-list">
    <h2>Доступ мини-беты</h2><p>В мини-бете у всех открыт тариф «Максимум».</p>
    <a class="button secondary" href="#tariffs">Посмотреть тарифы запуска</a>
  </section>`);
}

function renderTariffs(state) {
  const current = subscription(state);
  const date = current.type === 'paid' ? dateFormat.format(dateFromKey(current.until)) : '';
  const plural = new Intl.PluralRules('ru');
  const heading = { trial: 'Пробная неделя', paid: current.tier?.name, free: 'Бесплатный доступ' }[current.type];
  const detail = {
    trial: `Осталось ${current.days} ${({ one: 'день', few: 'дня' })[plural.select(current.days)] || 'дней'} из 7. До конца недели открыт «Максимум».`,
    paid: current.renew ? `Следующее продление ${date}.` : `Доступ до ${date}, затем бесплатный тариф.`,
    free: 'Можно вести свои тренировки, привычки и серии.'
  }[current.type];
  return accountPage('Тарифы запуска', `
    <section class="card account-hero account-current"><div class="stack"><h2>${heading}</h2><p>${detail}</p>
      ${current.type === 'paid' && current.renew ? actionButton('renew-off', 'Отменить продление', 'secondary', ' aria-haspopup="dialog"') : ''}</div>
      ${current.type === 'trial' ? trialRing(current.days) : ''}
    </section>
    <p class="hint">Сценарий запуска. Все операции с оплатой здесь тестовые.</p>
    <div class="account-tiers">${Object.entries(tiers).map(([id, tier]) => {
      const selected = id === current.id || (id === 'free' && current.type === 'free');
      const label = id === 'free' ? 'Перейти на бесплатный' : `Выбрать за ${tier.price} ₽`;
      return `<section class="card account-tier${id === 'max' ? ' account-tier-max' : ''}">
        <h2>${tier.name}</h2><p class="account-price">${tier.price}<span> ₽ / мес.</span></p>
        <ul>${tier.items.map(item => `<li>${item}</li>`).join('')}</ul>
        ${selected ? '<p class="account-tier-state">Текущий тариф</p>' : current.type === 'paid' ? '<p class="account-tier-state">Доступен после окончания подписки</p>' : actionButton('choose', label, id === 'max' ? 'primary' : 'secondary', ` data-id="${id}" aria-haspopup="dialog"`)}
      </section>`;
    }).join('')}</div>
    <p class="hint">Если вы пришли от тренера, связь с ним сохраняется на любом тарифе.</p>
    ${confirmation('', '', actionButton('confirm-tier', 'Подтвердить', 'primary'))}
  `, 'billing', 'К доступу мини-беты');
}

export function renderAccount({ state, route }) {
  return { devices: renderDevices, privacy: renderPrivacy, billing: renderBilling, tariffs: renderTariffs }[route](state);
}

function dialogError(dialog, message) {
  const error = dialog.querySelector('.error');
  error.textContent = message;
  error.hidden = false;
  return false;
}

export async function handleAccount({ state, route, save, announce, deleteAccount }, action, button) {
  const section = button.closest('.account-view');
  if (!section || !action.startsWith('account:')) return false;
  const dialog = section.querySelector('.account-dialog');
  const id = button.dataset.id;
  const open = () => {
    dialog.querySelector('.error').hidden = true;
    dialog.showModal();
    return false;
  };
  if (action === 'account:close') {
    dialog.close();
    return false;
  }
  if (route === 'privacy') {
    if (action === 'account:delete') return open();
    if (action !== 'account:confirm-delete' || !dialog.open) return false;
    button.disabled = true;
    try {
      if (!await deleteAccount()) return dialogError(dialog, 'Не удалось очистить данные. Попробуйте ещё раз.');
    } finally { button.disabled = false; }
    return false;
  }
  if (route === 'devices') {
    const previous = state.account.devices;
    if (action === 'account:add-device' && deviceCount(state) < deviceLimit) {
      const next = Object.keys(exampleDevices).find(device => !previous.includes(device));
      state.account.devices = [...previous, next];
    } else if (action === 'account:revoke' && previous.includes(id)) {
      dialog.querySelector('[data-action="account:confirm-revoke"]').dataset.id = id;
      return open();
    } else if (action === 'account:confirm-revoke' && dialog.open && previous.includes(id)) {
      state.account.devices = previous.filter(device => device !== id);
    } else return false;
    if (!save()) {
      state.account.devices = previous;
      if (dialog.open) return dialogError(dialog, 'Не удалось сохранить изменение. Попробуйте ещё раз.');
      announce('Не удалось добавить сеанс.');
      return true;
    }
    announce(dialog.open ? 'Тестовый сеанс завершён.' : 'Тестовый сеанс добавлен.');
    if (dialog.open) dialog.close();
    return true;
  }
  if (route !== 'tariffs') return false;
  const current = subscription(state);
  const confirm = dialog.querySelector('[data-action="account:confirm-tier"]');
  if (action === 'account:choose' || action === 'account:renew-off') {
    const cancel = action === 'account:renew-off';
    if (cancel && (current.type !== 'paid' || !current.renew)) return false;
    if (!cancel && (!Object.hasOwn(tiers, id) || current.type === 'paid')) return false;
    const free = id === 'free';
    dialog.querySelector('h2').textContent = cancel ? 'Отменить продление?' : free ? 'Перейти на бесплатный тариф?' : `Подключить «${tiers[id].name}»?`;
    dialog.querySelector('h2 + p').textContent = cancel ? `Доступ сохранится до ${dateFormat.format(dateFromKey(current.until))}.` : free ? 'Пробная неделя завершится сразу.' : `${tiers[id].price} ₽ в месяц с автопродлением. Это демооплата ЮKassa. Данные карты не нужны.`;
    confirm.textContent = cancel ? 'Отменить продление' : free ? 'Перейти' : 'Подтвердить демооплату';
    confirm.dataset.id = cancel ? 'stop' : id;
    return open();
  }
  if (action !== 'account:confirm-tier' || !dialog.open) return false;
  const previous = state.account.billing;
  const today = dateKey(new Date());
  if (id === 'stop' && current.type === 'paid' && current.renew) {
    state.account.billing = { ...previous, renew: false, until: current.until };
  } else if (Object.hasOwn(tiers, id) && current.type !== 'paid') {
    if (id !== 'free' && !navigator.onLine) return dialogError(dialog, 'Нет сети. Восстановите подключение и повторите демооплату.');
    state.account.billing = id === 'free' ? { id } : { id, startedOn: today, renew: true, until: nextCharge(today, today) };
  } else return false;
  if (!save()) {
    state.account.billing = previous;
    return dialogError(dialog, 'Не удалось сохранить изменение. Попробуйте ещё раз.');
  }
  dialog.close();
  announce(id === 'stop' ? 'Продление отменено.' : id === 'free' ? 'Бесплатный тариф подключён.' : 'Демооплата подтверждена.');
  return true;
}
