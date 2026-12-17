const SAMPLE_PHONE = '+7 900 000-00-01';
const PARENT_PHONE = '+7 900 000-00-02';
const SAMPLE_CODE = '246810';
const CODE_LIFETIME = 5 * 60 * 1000;
const PARENT_LIFETIME = 24 * 60 * 60 * 1000;
const PROVIDERS = { yandex: 'Яндекс ID', vk: 'VK ID' };

function button(label, action, style = 'secondary', attributes = '') {
  return `<button class="button ${style}" type="button" data-action="access:${action}" ${attributes}>${label}</button>`;
}

function step(title, content, description = '') {
  return `<section class="card stack" data-component="AccessStep" aria-labelledby="access-title">
    <h1 class="view-title" id="access-title">${title}</h1>
    ${description ? `<p>${description}</p>` : ''}
    ${content}
  </section>`;
}

function submitForm(action, label, content, ending = '') {
  return `<form class="form stack" data-action="access:${action}">
    ${content}
    <div class="actions"><button class="button primary" type="submit">${label}</button>${ending}</div>
  </form>`;
}

function errorMessage(context) {
  const message = context.state.access.error;
  return message ? `<p class="error" id="access-error" role="alert">${context.esc(message)}</p>` : '';
}

function digits(value) {
  return String(value ?? '').replace(/\D/g, '');
}

function phoneInput(context, number, fieldLabel) {
  return `<label class="field" for="access-phone">${fieldLabel}
    <input id="access-phone" name="phone" type="tel" inputmode="tel" autocomplete="off" value="${number}" maxlength="24" aria-describedby="access-phone-hint${context.state.access.error ? ' access-error' : ''}"${context.state.access.error ? ' aria-invalid="true"' : ''} required>
  </label>
  <p class="hint" id="access-phone-hint">Тестовый номер ${number}. Сообщения и звонки в макете не отправляются.</p>
  ${errorMessage(context)}`;
}

function codeInput(context, label = 'Код из шести цифр') {
  return `<label class="field" for="access-code">${label}
    <input id="access-code" name="code" type="text" inputmode="numeric" autocomplete="off" pattern="[0-9]{6}" maxlength="6" aria-describedby="access-code-hint${context.state.access.error ? ' access-error' : ''}"${context.state.access.error ? ' aria-invalid="true"' : ''} required>
  </label>
  <p class="hint" id="access-code-hint">Тестовый код <strong>${SAMPLE_CODE}</strong></p>`;
}

function notice(text) {
  return `<p class="notice">${text}</p>`;
}

function ageAt(value, today = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day || date > today) return null;
  const birthdayPending = today.getMonth() < date.getMonth() ||
    (today.getMonth() === date.getMonth() && today.getDate() < date.getDate());
  const age = today.getFullYear() - year - Number(birthdayPending);
  return age <= 120 ? age : null;
}

function dateValue(date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

function renderEntry(context) {
  const { access, profile, plan } = context.state;
  const invitation = access.invitation ? notice('Вы открыли приглашение тренера. Оно сохранится при продолжении.') : '';
  if ((access.stage && access.stage !== 'entry') || (access.verified && access.consent)) {
    const title = plan.status === 'accepted' ? 'Снова в Хилинге' : 'Продолжить вход';
    const label = plan.status === 'accepted' ? 'Открыть «Сегодня»' : profile.confirmed ? 'Открыть план' : 'Продолжить';
    return step(title, `${invitation}
      <div class="actions">${button(label, 'resume', 'primary')}</div>
      <p class="hint">Шаг сохранён в этом браузере.</p>`);
  }
  return step('Войти в Хилинг', `${invitation}${access.consent ? notice('Ваш план и отметки сохранены. Войдите, чтобы продолжить.') : ''}
    <div class="choice-list stack">
      ${button('По телефону', 'phone', 'primary')}
      ${button('Через Яндекс ID', 'provider', 'secondary', 'data-value="yandex"')}
      ${button('Через VK ID', 'provider', 'secondary', 'data-value="vk"')}
    </div>
    ${errorMessage(context)}
    <p class="hint">Демонстрационный вход. Используйте данные из подсказок.</p>`);
}

function renderCode(context, forConsent) {
  const access = context.state.access;
  const expired = Date.now() >= (access.expiresAt || 0);
  const title = forConsent ? 'Подпись согласия' : 'Код входа';
  const channel = !forConsent && access.channel === 'call' ? 'звонком' : 'по SMS';
  const description = expired ? 'Время действия кода истекло.' : `В рабочей версии код придёт ${channel}. В макете используйте тестовый код.`;
  const resend = button(expired ? 'Получить новый код' : 'Запросить код повторно', 'resend', expired ? 'primary' : 'secondary');
  const content = expired ? `<div class="actions">${resend}</div>${errorMessage(context)}` :
    `${submitForm(forConsent ? 'confirm-consent' : 'confirm-code', forConsent ? 'Подписать' : 'Подтвердить код', `${codeInput(context)}${errorMessage(context)}`)}
     <div class="actions">${resend}${forConsent ? button('Назад к согласию', 'edit-consent') : button('Изменить способ', 'phone')}</div>
     <details><summary>Проверить истечение кода</summary>${button('Имитировать истечение', 'expire-code')}</details>`;
  return step(title, content, description);
}

function renderBirthDate(context) {
  return step('Дата рождения', submitForm('birth', 'Продолжить', `
    <label class="field" for="access-birth">Когда вы родились?
      <input id="access-birth" name="birth" type="date" min="1900-01-01" max="${dateValue(new Date())}" autocomplete="off" required>
    </label>
    ${errorMessage(context)}
    <details><summary>Тестовые даты</summary>
      <div class="actions">
        ${button('28 лет', 'sample-age', 'secondary', 'data-value="28"')}
        ${button('16 лет', 'sample-age', 'secondary', 'data-value="16"')}
        ${button('12 лет', 'sample-age', 'secondary', 'data-value="12"')}
      </div>
    </details>`), 'Возраст определяет порядок подтверждения доступа.');
}

function renderConsent(context) {
  const signed = context.state.access.consentDraft || {};
  return step('Согласие и условия', submitForm('sign', 'Получить код для подписи', `
    <p>В закрытой мини-бете доступен максимальный тариф без оплаты.</p>
    <details><summary>Для чего нужны данные о здоровье</summary>
      <p>Для анкеты, разбора анализов и составления плана. Если вы подключите тренера, ему будут доступны сведения, предусмотренные согласием.</p>
    </details>
    <details><summary>Соглашение и политика</summary>
      <p>В макете показан порядок ознакомления. Рабочие документы и подпись используются после подключения сервиса.</p>
    </details>
    <label class="field access-checkbox"><input type="checkbox" name="health"${signed.health ? ' checked' : ''} required> Даю согласие на обработку данных о здоровье</label>
    <label class="field access-checkbox"><input type="checkbox" name="terms"${signed.terms ? ' checked' : ''} required> Принимаю пользовательское соглашение и ознакомился с политикой</label>
    <label class="field access-checkbox"><input type="checkbox" name="mailing"${signed.mailing ? ' checked' : ''}> Хочу получать новости о Хилинге</label>
    ${errorMessage(context)}`));
}

function renderWaiting(context) {
  const access = context.state.access;
  if (access.parent === 'approved') {
    return step('Родитель подтвердил доступ', `<div class="actions">${button('Продолжить к согласию', 'parent-continue', 'primary')}</div>`);
  }
  const expired = access.parent === 'expired' || (access.parent === 'waiting' && (!access.parentToken || Date.now() >= (access.parentUntil || 0)));
  if (expired || access.parent === 'denied') {
    const title = expired ? 'Ссылка истекла' : 'Доступ пока закрыт';
    const description = expired ? 'Запросите новую ссылку для родителя.' : 'Родитель отклонил запрос. Если решение изменится, предложите подтвердить доступ снова.';
    return step(title, `<div class="actions">${button('Запросить новую ссылку', 'parent-contact', 'primary')}</div>`, description);
  }
  return step('Ждём подтверждения родителя', `
    <p>Доступ откроется после подтверждения. В полной версии родитель получит ссылку в SMS.</p>
    <div class="actions"><a class="button primary" href="?parent=${context.esc(access.parentToken)}#parent" target="_blank" rel="noopener">Открыть страницу родителя</a></div>
    <p class="hint">Для проверки откройте ссылку в другой вкладке этого браузера.</p>
    ${errorMessage(context)}
    <details><summary>Повторить запрос</summary><div class="actions">
      ${button('Указать тестовый номер снова', 'parent-contact')}
      ${button('Имитировать истечение ссылки', 'expire-parent')}
    </div></details>`);
}

function renderParent(context) {
  const access = context.state.access;
  if (context.parentToken !== access.parentToken) return step('Ссылка больше не действует', '<p>Попросите подростка открыть Хилинг и запросить новую ссылку.</p>');
  if (access.parent === 'approved') return step('Доступ подтверждён', '<p>Подросток может продолжить в своей вкладке.</p>');
  if (access.parent === 'denied') return step('Запрос отклонён', '<p>Аккаунт подростка закрыт.</p>');
  if (access.parent !== 'waiting' || Date.now() >= (access.parentUntil || 0)) {
    return step('Ссылка больше не действует', '<p>Попросите подростка открыть Хилинг и запросить новую ссылку.</p>');
  }
  return step('Подтверждение родителя', submitForm('parent-submit', 'Подтвердить доступ', `
    <p>Хилинг помогает составить личный план привычек и отмечать выполнение. В полной версии подросток сможет оформлять подписку.</p>
    <label class="field access-checkbox"><input type="checkbox" name="approval"${access.parentApprovalDraft ? ' checked' : ''} required> Подтверждаю доступ подростка и согласен с условиями обработки данных</label>
    ${codeInput(context, 'Код подтверждения')}
    ${errorMessage(context)}`, button('Отказать', 'parent-deny')));
}

export function renderAccess(context) {
  switch (context.route) {
    case 'entry': return renderEntry(context);
    case 'phone': return step('Номер телефона', submitForm('phone-submit', 'Получить код', `
      ${phoneInput(context, SAMPLE_PHONE, 'Телефон участника')}
      <label class="field" for="access-channel">Как получить код
        <select id="access-channel" name="channel">
          <option value="sms">В SMS</option>
          <option value="call"${context.state.access.channel === 'call' ? ' selected' : ''}>Звонком</option>
        </select>
      </label>`, button('Другой способ', 'entry')));
    case 'code': return renderCode(context, false);
    case 'birth': return renderBirthDate(context);
    case 'consent': return renderConsent(context);
    case 'consent-code': return renderCode(context, true);
    case 'parent-contact': return step('Номер родителя', submitForm('parent-contact-submit', 'Подготовить ссылку', phoneInput(context, PARENT_PHONE, 'Телефон родителя')), 'Для входа в 14–17 лет нужно подтверждение родителя.');
    case 'parent-wait': return renderWaiting(context);
    case 'parent': return renderParent(context);
    case 'underage': return step('Хилинг доступен с 14 лет', `<p>Пока вход закрыт.</p><div class="actions">${button('Исправить дату рождения', 'edit-birth')}</div>`);
    default: return '';
  }
}

function navigate(context, route, announcement = '') {
  const access = context.state.access;
  access.error = '';
  access.stage = route;
  context.save();
  context.go(route);
  if (announcement) context.announce(announcement);
}

function reportError(context, message) {
  context.state.access.error = message;
  context.save();
  context.go(context.route);
  context.announce(message);
}

function requireConnection(context) {
  if (navigator.onLine !== false) return true;
  reportError(context, 'Нет сети. Подключитесь и повторите действие.');
  return false;
}

function issueCode(context, route) {
  context.state.access.expiresAt = Date.now() + CODE_LIFETIME;
  navigate(context, route, 'Новый тестовый код доступен.');
}

function hasWorkingCode(context, formData) {
  if (!requireConnection(context)) return false;
  if (Date.now() >= (context.state.access.expiresAt || 0)) {
    reportError(context, 'Код истёк. Запросите новый.');
    return false;
  }
  if (formData?.get('code') !== SAMPLE_CODE) {
    reportError(context, 'Код не совпадает. Введите тестовый код из подсказки.');
    return false;
  }
  return true;
}

function allowedToConsent(access) {
  return access.verified && (access.age >= 18 || (access.age >= 14 && access.parent === 'approved'));
}

function formInput(button, name) {
  return button?.closest('form')?.elements.namedItem(name) || document.querySelector(`[name="${name}"]`);
}

function finishVerification(context) {
  const { access, profile, plan } = context.state;
  access.verified = true;
  if (access.consent && allowedToConsent(access)) {
    navigate(context, plan.status === 'accepted' ? 'today' : profile.confirmed ? 'plan-preview' : 'interview');
    return;
  }
  navigate(context, 'birth');
}

export function handleAccess(context, action, formData, trigger) {
  if (!action.startsWith('access:')) return false;
  const access = context.state.access;
  const key = action.slice(7);
  switch (key) {
    case 'entry': navigate(context, 'entry'); break;
    case 'resume': {
      const { plan, profile } = context.state;
      const route = plan.status === 'accepted' ? 'today' : profile.confirmed ? 'plan-preview' : access.stage;
      context.go(route);
      break;
    }
    case 'phone': navigate(context, 'phone'); break;
    case 'provider': {
      const provider = trigger?.dataset.value;
      if (!Object.hasOwn(PROVIDERS, provider) || !requireConnection(context)) break;
      access.method = provider;
      finishVerification(context);
      context.announce(`Демо-вход через ${PROVIDERS[provider]} подтверждён.`);
      break;
    }
    case 'phone-submit':
      if (digits(formData?.get('phone')) !== digits(SAMPLE_PHONE)) {
        reportError(context, 'Используйте тестовый номер участника из подсказки.');
        break;
      }
      if (!requireConnection(context)) break;
      Object.assign(access, { method: 'phone', channel: formData?.get('channel') === 'call' ? 'call' : 'sms' });
      issueCode(context, 'code');
      break;
    case 'confirm-code':
      if (hasWorkingCode(context, formData)) finishVerification(context);
      break;
    case 'resend': if (requireConnection(context)) issueCode(context, context.route); break;
    case 'expire-code':
      access.expiresAt = Date.now() - 1;
      navigate(context, context.route, 'Тестовый код истёк.');
      break;
    case 'sample-age': {
      const age = Number(trigger?.dataset.value);
      const sample = new Date();
      sample.setFullYear(sample.getFullYear() - age);
      const input = formInput(trigger, 'birth');
      if (input && [12, 16, 28].includes(age)) {
        input.value = dateValue(sample);
        input.focus();
      }
      return false;
    }
    case 'birth': {
      if (!access.verified) break;
      const age = ageAt(String(formData?.get('birth') ?? ''));
      if (age === null) {
        reportError(context, 'Проверьте дату рождения.');
        break;
      }
      Object.assign(access, { age, consent: false, parent: 'none', consentDraft: null });
      navigate(context, age < 14 ? 'underage' : age < 18 ? 'parent-contact' : 'consent');
      break;
    }
    case 'edit-birth': navigate(context, 'birth'); break;
    case 'edit-consent': if (allowedToConsent(access)) navigate(context, 'consent'); break;
    case 'sign':
      if (!allowedToConsent(access)) break;
      if (!formData?.has('health') || !formData.has('terms')) {
        reportError(context, 'Подтвердите согласие и соглашение для продолжения.');
        break;
      }
      if (!requireConnection(context)) break;
      access.consentDraft = { health: true, terms: true, mailing: formData.has('mailing') };
      issueCode(context, 'consent-code');
      break;
    case 'confirm-consent':
      if (allowedToConsent(access) && access.consentDraft?.health && access.consentDraft.terms && hasWorkingCode(context, formData)) {
        access.consent = true;
        access.registeredOn ||= dateValue(new Date());
        access.mailing = access.consentDraft.mailing;
        delete access.consentDraft;
        navigate(context, 'interview', 'Согласие подтверждено.');
      }
      break;
    case 'parent-contact': navigate(context, 'parent-contact'); break;
    case 'parent-contact-submit':
      if (!access.verified || access.age < 14 || access.age >= 18) break;
      if (digits(formData?.get('phone')) !== digits(PARENT_PHONE)) {
        reportError(context, 'Используйте тестовый номер родителя из подсказки.');
        break;
      }
      if (requireConnection(context)) {
        access.parent = 'waiting';
        access.parentToken = crypto.randomUUID();
        delete access.parentApprovalDraft;
        access.parentUntil = Date.now() + PARENT_LIFETIME;
        navigate(context, 'parent-wait', 'Тестовая ссылка для родителя готова.');
      }
      break;
    case 'expire-parent':
      if (access.parent === 'waiting') {
        access.parent = 'expired';
        navigate(context, 'parent-wait', 'Тестовая ссылка истекла.');
      }
      break;
    case 'parent-submit':
    case 'parent-deny': {
      if (context.route !== 'parent' || context.parentToken !== access.parentToken || access.parent !== 'waiting' || Date.now() >= access.parentUntil || !requireConnection(context)) break;
      const approves = key === 'parent-submit';
      if (approves && (!formData?.has('approval') || formData.get('code') !== SAMPLE_CODE)) {
        access.parentApprovalDraft = formData?.has('approval');
        reportError(context, 'Подтвердите согласие и проверьте тестовый код.');
        break;
      }
      Object.assign(access, { error: '', parent: approves ? 'approved' : 'denied', stage: 'parent-wait' });
      delete access.parentApprovalDraft;
      context.save();
      context.go('parent');
      context.announce(approves ? 'Доступ подтверждён.' : 'Запрос отклонён.');
      break;
    }
    case 'parent-continue': if (allowedToConsent(access)) navigate(context, 'consent'); break;
    default: return false;
  }
  return true;
}
