import {
  activeCoachPlan, addCoachMessage, coaches, createCoachLink, editCoachLink, invitedCoach, readCoachLink,
} from './coach-bridge.js';
import { dateKey, startingWalkTime } from './routine.js';

const timestamp = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' });
const statusName = { accepted: 'Принята', pending: 'Ждёт ответа', rejected: 'Отклонена', withdrawn: 'Отозвана' };

export function renderCoachEntry(state) {
  const link = readCoachLink(state.profile.id);
  const coachId = link?.coach || invitedCoach(state.access.invitation);
  if (!coachId) return '';
  const pending = link?.versions.some(version => version.status === 'pending');
  const label = link?.revoked ? 'Доступ отозван' : pending ? 'Предложение по плану' : link ? 'Переписка и план' : 'Приглашение';
  return `<a class="coach-entry" href="#coach">
    <strong>Тренер ${coaches[coachId].name}</strong><span>${label}</span><span class="coach-arrow" aria-hidden="true">→</span>
  </a>`;
}

function renderInvitation(coachId) {
  const coach = coaches[coachId];
  return `<section class="coach-invitation card" aria-labelledby="coach-title">
    <div class="stack">
      <h1 class="view-title" id="coach-title">Приглашение от тренера</h1>
      <p><strong>${coach.name}</strong> сможет видеть ваш план и отметки и писать вам в общем чате.</p>
      <div class="actions"><button type="button" class="button primary" data-action="coach:join">Подтвердить связь</button></div>
      <p id="coach-error" class="error" role="status" hidden></p>
    </div>
    <img class="coach-art" src="../../img/coach-birds.webp" width="900" height="600" alt="">
  </section>`;
}

function renderProposal(pending, active, esc) {
  if (!pending) return '';
  return `<section class="card coach-proposal stack" aria-labelledby="proposal-title">
    <h2 id="proposal-title">Предложение по плану</h2>
    <p>${esc(pending.reason)}</p>
    <dl class="coach-time-change"><div><dt>Сейчас</dt><dd>${esc(active.items.walkTime)}</dd></div><div><dt>Предложено</dt><dd>${esc(pending.items.walkTime)}</dd></div></dl>
    <div class="actions">
      <button class="button primary" type="button" data-action="coach:accept" data-version="${pending.number}">Принять изменение</button>
      <button class="button secondary" type="button" data-action="coach:reject" data-version="${pending.number}">Оставить текущее</button>
    </div>
  </section>`;
}

function renderHistory(link, esc) {
  return `<section class="card stack coach-history" aria-labelledby="coach-history-title">
    <h2 id="coach-history-title">История плана</h2>
    <ol>${[...link.versions].reverse().map(version => `<li>
      <strong>Версия ${version.number}</strong><span class="coach-version" data-version-status="${version.status}">${statusName[version.status]}</span>
      <p>${esc(version.reason)}</p>
    </li>`).join('')}</ol>
  </section>`;
}

function renderThread(link, coach, esc) {
  return `<section class="card stack coach-thread" aria-labelledby="thread-title">
    <h2 id="thread-title">Переписка</h2>
    <ol class="coach-messages" aria-label="Сообщения">${link.messages.map(message => `<li class="coach-message${message.sender === 'client' ? ' mine' : ''}" data-message="${esc(message.id)}">
      <div><strong>${message.sender === 'client' ? 'Вы' : coach.name}</strong><time datetime="${esc(message.at)}">${timestamp.format(new Date(message.at))}</time></div>
      <p>${esc(message.text)}</p>
    </li>`).join('')}</ol>
    ${link.messages.length ? '' : '<p class="hint">Чат пока пуст. Можно написать, как прошёл первый день.</p>'}
    <form class="coach-composer stack" data-action="coach:send">
      <label class="field">Сообщение<textarea name="message" rows="2" maxlength="800" required></textarea></label>
      <div class="actions"><button class="button primary" type="submit">Отправить</button></div>
    </form>
  </section>`;
}

export function renderCoach({ state, esc }) {
  const link = readCoachLink(state.profile.id);
  const coachId = link?.coach || invitedCoach(state.access.invitation);
  if (!coachId) return '<section class="card stack"><h1 class="view-title">Тренер</h1><p>Чтобы связаться с тренером, откройте его приглашение.</p><a class="text-action" href="#today">К делам на сегодня</a></section>';
  if (!link) return `<div class="stack">${renderInvitation(coachId)}<a class="text-action" href="#today">К делам на сегодня</a></div>`;
  const coach = coaches[coachId];
  const active = activeCoachPlan(link);
  const pending = link.versions.find(version => version.status === 'pending');
  return `<section class="stack coach-room" aria-labelledby="coach-title">
    <header class="coach-heading">
      <div class="coach-initial" aria-hidden="true">${coach.name[0]}</div>
      <div><p class="hint">Тренер</p><h1 class="view-title" id="coach-title">${coach.name}</h1></div>
      <a class="button secondary" href="#week">Открыть план</a>
    </header>
    ${link.revoked ? '<p class="notice">Доступ тренера отозван. Ваш план и отметки сохранены.</p>' : ''}
    ${navigator.onLine || link.revoked ? '' : '<p class="notice" role="status">Нет сети. Вернитесь к переписке, когда связь восстановится.</p>'}
    <p id="coach-error" class="error" role="status" hidden></p>
    <div class="coach-workspace">
      ${pending ? renderProposal(pending, active, esc) : ''}
      ${link.revoked ? '' : renderThread(link, coach, esc)}
      <aside class="stack coach-sidebar">
        <section class="card stack"><h2>Прогулка по плану</h2><p class="coach-current-time">${esc(active.items.walkTime)}</p></section>
        ${renderHistory(link, esc)}
        ${link.revoked ? '' : '<button type="button" class="text-action coach-revoke" data-action="coach:revoke">Отозвать доступ тренера</button>'}
      </aside>
    </div>
    <dialog class="card stack" id="coach-revoke-dialog" aria-labelledby="coach-revoke-title">
      <h2 id="coach-revoke-title">Отозвать доступ?</h2>
      <p>Тренер потеряет доступ к отметкам, плану и чату.</p>
      <p class="error" id="coach-revoke-error" role="status" hidden></p>
      <div class="actions"><button class="button primary" type="button" data-action="coach:confirm-revoke">Отозвать доступ</button>
      <button class="button secondary" type="button" data-action="coach:cancel-revoke" autofocus>Отмена</button></div>
    </dialog>
  </section>`;
}

export async function handleCoach(context, action, formData, button) {
  const { state, save, announce, refreshCoach } = context;
  const dialog = document.querySelector('#coach-revoke-dialog');
  if (action === 'coach:revoke') return dialog.showModal();
  if (action === 'coach:cancel-revoke') return dialog.close();
  const fail = text => {
    const error = document.querySelector(dialog?.open ? '#coach-revoke-error' : '#coach-error');
    if (!error) return announce(text);
    error.textContent = text;
    error.hidden = false;
  };
  if (!navigator.onLine) return fail('Нет сети. Повторите действие, когда связь восстановится.');
  if (action === 'coach:join') {
    const coach = invitedCoach(state.access.invitation);
    if (!coach) return;
    state.profile.id ||= crypto.randomUUID();
    if (!save() || !await createCoachLink(state.profile.id, coach, startingWalkTime(state))) {
      if (!readCoachLink(state.profile.id)) return fail('Связь не подтверждена. Проверьте приглашение и попробуйте ещё раз.');
    }
    refreshCoach('#coach-title');
    return announce('Связь с тренером подтверждена.');
  }
  const changed = await editCoachLink(state.profile.id, link => {
    if (action === 'coach:send') return addCoachMessage(link, 'client', String(formData.get('message') || '').trim());
    if (action === 'coach:confirm-revoke') {
      link.revoked = true;
      const pending = link.versions.find(version => version.status === 'pending');
      if (pending) pending.status = 'withdrawn';
      return true;
    }
    const version = link.versions.find(candidate => candidate.status === 'pending' && candidate.number === Number(button.dataset.version));
    if (!version || !['coach:accept', 'coach:reject'].includes(action)) return false;
    version.status = action === 'coach:accept' ? 'accepted' : 'rejected';
    if (version.status === 'accepted') version.effectiveOn = dateKey(new Date());
    return true;
  });
  if (!changed) return fail('Не удалось сохранить действие. Проверьте связь с тренером и повторите.');
  if (dialog?.open) dialog.close();
  if (action === 'coach:send') {
    const input = document.querySelector('.coach-composer textarea');
    if (input) input.value = '';
    refreshCoach('.coach-composer textarea');
    return announce('Сообщение отправлено.');
  }
  refreshCoach('#coach-title');
  return announce(action === 'coach:accept' ? 'Время прогулки обновлено.' : action === 'coach:reject' ? 'Прежнее время прогулки сохранено.' : 'Доступ тренера отозван.');
}
