export const INTERVIEW_QUESTIONS = [
  {
    key: 'goal',
    label: 'Цель',
    prompt: 'С чего хочется начать?',
    options: [
      ['balance', 'Мягко начать заботиться о себе'],
      ['move', 'Больше двигаться'],
      ['routine', 'Наладить режим дня']
    ]
  },
  {
    key: 'rhythm',
    label: 'Распорядок',
    prompt: 'Как обычно устроен ваш день?',
    options: [
      ['steady', 'Распорядок обычно предсказуем'],
      ['variable', 'График часто меняется'],
      ['evening', 'Свободное время обычно вечером']
    ]
  },
  {
    key: 'sleep',
    label: 'Сон',
    prompt: 'Как обстоят дела со сном в этом примере?',
    options: [
      ['regular', 'Ложусь примерно в одно время'],
      ['irregular', 'Время сна часто меняется'],
      ['skip', 'Обсудим позже']
    ]
  },
  {
    key: 'time',
    label: 'Время на себя',
    prompt: 'Сколько времени удобно уделять себе в обычный день?',
    options: [
      ['5', '5 минут'],
      ['10', '10 минут'],
      ['20', '20 минут']
    ]
  },
  {
    key: 'safety',
    label: 'Что учесть',
    prompt: 'Нужно ли обсудить ограничения перед началом?',
    options: [
      ['none', 'В этом примере ограничений нет'],
      ['discuss', 'Сначала обсудить с врачом']
    ]
  }
];

function selectedLabel(question, answers) {
  return question.options.find(([id]) => id === answers[question.key])?.[1];
}

function unanswered(answers) {
  return INTERVIEW_QUESTIONS.find(question => !selectedLabel(question, answers));
}

function summary({ esc, state }) {
  const { answers } = state.profile;
  const rows = INTERVIEW_QUESTIONS.map(question => `<div class="summary-row">
    <div><dt>${esc(question.label)}</dt><dd>${esc(selectedLabel(question, answers))}</dd></div>
    <button class="button secondary" type="button" data-action="interview:edit" data-key="${question.key}" aria-label="Изменить: ${esc(question.label)}">Изменить</button>
  </div>`).join('');
  return `<section class="stack interview-summary" aria-labelledby="interview-title">
    <h1 class="view-title" id="interview-title" tabindex="-1">Вот что я понял</h1>
    <p class="hint">Проверьте ответы. После подтверждения откроется пример стартового плана.</p>
    <div class="card stack">
      <dl class="summary-list">${rows}</dl>
      <button class="button primary" type="button" data-action="interview:confirm">Всё верно</button>
    </div>
  </section>`;
}

export function renderInterview(context) {
  const { esc, state } = context;
  const { answers, editing } = state.profile;
  const editQuestion = INTERVIEW_QUESTIONS.find(question => question.key === editing);
  const next = unanswered(answers);
  if (!editQuestion && !next) return summary(context);

  const question = editQuestion || next;
  const index = INTERVIEW_QUESTIONS.indexOf(question);
  const previous = !editQuestion && INTERVIEW_QUESTIONS[index - 1];
  const previousLabel = previous && selectedLabel(previous, answers);
  const conversation = previousLabel ? `<div class="interview-turn">
    <p class="interview-bubble">${esc(previous.prompt)}</p>
    <p class="interview-bubble user">${esc(previousLabel)}</p>
  </div>` : '';
  const choices = question.options.map(([id, label]) => `<button class="button secondary" type="button"
    data-action="interview:answer" data-answer="${id}"${editQuestion ? ` aria-pressed="${answers[question.key] === id}"` : ''}>${esc(label)}</button>`).join('');
  const introduction = !editQuestion && index === 0
    ? '<p class="hint">Выбирайте готовые ответы. Анкета использует только демонстрационные данные.</p>' : '';
  return `<section class="stack interview" aria-labelledby="interview-title">
    <h1 class="view-title" id="interview-title" tabindex="-1">${editQuestion ? 'Изменить ответ' : 'Знакомство'}</h1>
    ${introduction}
    <div class="card stack interview-thread">
      ${conversation}
      <div class="interview-turn">
        <p class="step">${editQuestion ? esc(question.label) : `Вопрос ${index + 1} из ${INTERVIEW_QUESTIONS.length}`}</p>
        <h2 class="interview-bubble" id="interview-question" tabindex="-1" data-focus>${esc(question.prompt)}</h2>
      </div>
      <div class="choice-list interview-choices" role="group" aria-labelledby="interview-question">${choices}</div>
      ${editQuestion ? '<button class="button secondary" type="button" data-action="interview:summary">Отменить правку</button>' : ''}
    </div>
  </section>`;
}

export function handleInterview(context, action, formData, button) {
  const { profile } = context.state;
  if (action === 'interview:answer') {
    const edit = INTERVIEW_QUESTIONS.find(question => question.key === profile.editing);
    const question = edit || unanswered(profile.answers);
    const answer = button?.dataset.answer;
    if (!question?.options.some(([id]) => id === answer)) return;
    if (profile.answers[question.key] !== answer) profile.confirmed = false;
    profile.answers[question.key] = answer;
    delete profile.editing;
    context.save();
    context.go(edit || !unanswered(profile.answers) ? 'summary' : 'interview');
    context.announce('Ответ сохранён.');
  } else if (action === 'interview:edit' && !unanswered(profile.answers)) {
    const key = button?.dataset.key;
    if (!INTERVIEW_QUESTIONS.some(question => question.key === key)) return;
    profile.editing = key;
    context.save();
    context.go('interview');
  } else if (action === 'interview:summary') {
    delete profile.editing;
    context.save();
    context.go('summary');
  } else if (action === 'interview:confirm') {
    if (profile.editing || unanswered(profile.answers)) return;
    profile.confirmed = true;
    context.save();
    context.go('plan-preview');
    context.announce('Анкета подтверждена.');
  }
}
