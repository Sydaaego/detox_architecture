const query = new URLSearchParams(location.search);
const referral = query.get('ref');
const firstDay = query.get('flow') === 'first-day';
for (const link of document.querySelectorAll('[data-demo]')) {
  const opensDemo = link.classList.contains('landing-hero-start') || link.classList.contains('hiling-button');
  if (!referral && !(firstDay && opensDemo)) continue;
  const destination = new URL(firstDay && opensDemo ? 'first-day/' : link.href, location.href);
  if (referral) destination.searchParams.set('ref', referral);
  link.href = destination.href;
}

const feedback = document.querySelector('#voices');
function revealFeedback() {
  if (location.hash === '#voices') feedback.open = true;
}
window.addEventListener('hashchange', revealFeedback);
revealFeedback();

const wordSection = document.querySelector('#video-text');
const word = wordSection.querySelector('[data-photo]');
if (query.get('word') === 'closing') document.querySelector('#cta').before(wordSection);
function loadWordPhoto() {
  const photo = new Image();
  photo.onload = () => {
    word.style.setProperty('--jungle-photo', `url("${photo.src}")`);
    word.setAttribute('data-loaded', '');
  };
  photo.src = word.dataset.photo;
}
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    loadWordPhoto();
  }, { rootMargin: '220px' });
  observer.observe(wordSection);
} else {
  window.addEventListener('load', loadWordPhoto, { once: true });
}

const tasks = [...document.querySelectorAll('.hiling-tasks input')];
const counter = document.querySelector('#demo-count');
const ratio = document.querySelector('#demo-ratio');
const ring = document.querySelector('.hiling-ring');
const demoStorageKey = 'hiling-landing-sample-tasks';
try {
  const saved = JSON.parse(localStorage.getItem(demoStorageKey));
  if (Array.isArray(saved) && saved.length === tasks.length && saved.every(value => typeof value === 'boolean')) {
    tasks.forEach((task, index) => { task.checked = saved[index]; });
  }
} catch { /* The example still works when storage is disabled. */ }

function updateChecklist() {
  const complete = tasks.filter(task => task.checked).length;
  counter.textContent = `Выполнено ${complete} из ${tasks.length}`;
  ratio.textContent = `${complete}/${tasks.length}`;
  ring.style.setProperty('--share', `${complete / tasks.length * 100}%`);
}
for (const task of tasks) {
  task.addEventListener('change', () => {
    updateChecklist();
    try {
      localStorage.setItem(demoStorageKey, JSON.stringify(tasks.map(item => item.checked)));
    } catch { /* Keep the current example usable when storage is disabled. */ }
  });
}
updateChecklist();
