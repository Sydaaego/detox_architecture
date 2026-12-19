import {api,esc} from '../api.js';
import {navigation,icon,renderToday,renderWeek,renderAssistant,renderSleep,readableDuration,renderHero,profileLink,heading,dateFromKey,shiftedDay,dateKey,dateFormat} from './templates.js';

const target=document.querySelector('#view');
const dock=document.querySelector('#dock');
const section=()=>['week','assistant','profile','devices','sleep'].includes(location.hash.slice(1))?location.hash.slice(1):'today';
const state={daily:{messages:[]},tasks:{},selected:0};
let trainer,session,profile,week,chat,guide,busy=false,draft='',retry;
const dayKey=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:session.zone}).format(new Date());
const days=['Вс','Пн','Вт','Ср','Чт','Пт','Сб'];
const food=['Вспомнить, когда удалось спокойно поесть','Выбрать время для завтрака','Подумать, что мешает сделать перерыв','Запланировать паузу в середине дня','Записать, что помогло поесть без спешки','Выбрать удобное время на завтра','Вспомнить самый удобный день недели'];
function hydrate(){
  state.today=dayKey();
  state.tasks={};
  state.daily.messages=chat.messages.map(m=>({by:m.role==='user'?'you':'assistant',text:m.content}));
  const active=week.active;
  const connected=!trainer?.coach&&trainer?.entries[0];
  const time=active&&connected&&connected.active?.id===active.id&&connected?.history.find(v=>v.state==='accepted')?.time;
  if(!active)return;
  state.plan={startedOn:active.startsOn,checks:{}};
  for(let i=0;i<7;i++){
    const date=shiftedDay(dateFromKey(active.startsOn),i);
    const key=dateKey(date);
    const item=active.items.find(row=>row.weekday===(date.getDay()||7));
    const chosen=guide?.exercises.find(e=>e.id===guide.choices?.[item.weekday]);
    const meal=profile.facts.goal?.value?.category==='food';
    state.tasks[key]=[{id:'pause',exercise:chosen,title:(chosen?esc(chosen.name):meal?food[i]:'Минута для себя')+(time?' · '+esc(time):''),section:chosen?'Тренировки':meal?'Питание':'Образ жизни',habit:item.habitId}];
    state.plan.checks[key+':pause']=week.checks.find(c=>c.id===item.habitId)?.count||0;
  }
}
function controls(){
  const review=profile.confirmed;
  const label=review?'Мои ответы':profile.revision?'Продолжить анкету':'Начать анкету';
  const link='<a class="button secondary" href="/beta?section=questions">'+label+'</a>';
  if(!review||profile.unresolved.length||
     profile.eligibility.movement!=='eligible'||profile.eligibility.nutrition!=='eligible')
    return '<p>'+(review?'Для подбора недели проверьте ограничения в анкете.':'Анкета поможет подобрать первые шаги. Используйте вымышленные ответы.')+'</p>'+link;
  const p=week.proposal;
  return p?'<p>'+dateFormat.format(dateFromKey(p.startsOn))+' – '+dateFormat.format(dateFromKey(p.endsOn))+'. Ежедневная пауза для самонаблюдения.</p><div class="actions"><button class="button primary" data-action="accept">Принять неделю</button><button class="button secondary" data-action="reject">Отклонить</button></div>':
    '<button class="button primary" data-action="create">Составить неделю</button>'+link;
}
function startView(route){
  const hero=renderHero({view:route,title:route==='week'?'План':'Сегодня',accent:'Первая неделя',
    caption:dateFormat.format(dateFromKey(state.today)),panel:'<div><h2>'+esc(chat.name||'Хилинг')+'</h2><p>'+esc(profile.facts.goal?.value?.text||'С чего хочется начать?')+'</p></div>'});
  return '<section class="stack routine-view">'+hero+'<div class="stack routine-content"><section class="card stack">'+controls()+'</section><a class="button secondary" href="#assistant">Обсудить цель</a></div></section>';
}
function guidance(){
  if(!guide)return '';
  const d=shiftedDay(dateFromKey(week.active.startsOn),section()==='week'?state.selected:Math.max(0,Object.keys(state.tasks).indexOf(state.today)));
  const weekday=d.getDay()||7;
  const on=guide.days.includes(weekday)&&dateKey(d)>=state.today;
  const chosen=guide.choices?.[weekday];
  const tags=guide.days.map(n=>days[n%7]).join(', ');
  return `<section class="card stack pilot-result"><h2>${esc(guide.title)}</h2>
    ${tags?'<strong>'+esc(tags)+(on?' · Выберите одно движение':' · Варианты на дни движения')+'</strong>':''}
    <p>${esc(guide.reason)}</p><p>${esc(guide.load)}</p>
    ${guide.exercises.map(x=>'<details><summary>'+esc(x.name)+'</summary><p>'+esc(x.technique)+'</p>'+(on?'<button type="button" class="button secondary" data-action="exercise" data-day="'+weekday+'" data-id="'+esc(x.id)+'">'+(chosen===x.id?'Убрать из паузы':'Выбрать для паузы')+'</button>':'')+'</details>').join('')}
    <p>${esc(guide.support)}</p>
    <form class="stack" data-action="preferences">
    ${[['style','Как лучше подсказать?', {choice:'Дать выбор',steps:'По шагам',why:'Объяснить зачем'}],['stress','Уровень стресса',{usual:'Обычный',high:'Высокий'}]].map(([key,title,values])=>
    '<fieldset><legend>'+title+'</legend>'+Object.entries(values).map(([v,label])=>'<label class="choice"><input type="radio" name="'+key+'" value="'+v+'" '+(guide[key]===v?'checked':'')+'>'+label+'</label>').join('')+'</fieldset>').join('')}
    <button class="button secondary">Сохранить выбор</button></form></section>`;
}
function profileView(){
  const summary=profile.confirmed?'Подтверждена':'Продолжить';
  const end=week.active?.endsOn;
  const recent=state.sleep.nights[0];
  return `<section class="stack daily-view profile-view">${heading('Профиль')}
    <div class="daily-split profile-split">
      <nav class="card daily-profile-menu" aria-labelledby="profile-settings"><h2 id="profile-settings">Настройки</h2>
      ${profileLink('questions','Анкета',summary,esc).replace('#questions','/beta?section=questions')}
      ${trainer?profileLink('trainer',trainer.coach?'Клиенты':'Тренер',trainer.coach?'Кабинет тренера':trainer.entries[0]?.name||'Ввести код',esc).replace('#trainer','../trainer.html'):''}
      ${profileLink('sleep','Журнал сна',recent?readableDuration(recent.minutes):'Пока нет записей',esc)}
      ${profileLink('devices','Устройства','Активные сеансы · '+session.devices.length+' из 3',esc)}
      ${profileLink('labs','Анализы','Мои файлы',esc).replace('#labs','/beta?section=labs&back=profile')}
      </nav><div class="stack"><a class="card profile-period" href="#week"><strong>Периоды плана</strong>
      <span>${end?'До '+dateFormat.format(dateFromKey(end)):'Первая неделя'}</span><span class="daily-arrow" aria-hidden="true">→</span></a>
      <details class="card daily-profile-summary"><summary>${esc(chat.name)}</summary><form class="stack" data-action="name"><label class="field">Имя или псевдоним<input name="name" required value="${esc(chat.name)}"></label><button class="button secondary">Сохранить имя</button></form><p>${esc(profile.facts.goal?.value?.text||'Цель пока не выбрана')}</p></details></div>
    </div></section>`;
}
function render(){
  const route=section();
  document.body.dataset.route=route;
  document.querySelector('#content').toggleAttribute('data-botanical-margins',route!=='profile');
  dock.hidden=false;
  dock.innerHTML=navigation.map(([key,label,svg],i)=>{
    const href=i===3?'/beta?section=labs&back='+route:i===4?'../shop.html?from=first-day-'+(['week','assistant'].includes(route)?route:'today'):'#'+key;
    return `<a href="${href}" aria-label="${label}" ${key===route?'aria-current="page"':''} ${i===2?'class="dock-main"':''}>${icon(svg)}<span>${label}</span></a>`;
  }).join('');
  const peer=!trainer?.coach&&trainer?.entries[0];
  const coaching=peer?'<a class="button secondary" href="../trainer.html">'+(peer.history.some(v=>v.state==='pending')?'Посмотреть изменения тренера':'План с тренером')+'</a>':'';
  const context={state,esc,renderCoachEntry:()=>coaching+(route==='week'?guidance():'')};
  if(route==='profile')target.innerHTML=profileView();
  else if(route==='sleep')target.innerHTML=renderSleep(context);
  else if(route==='devices')target.innerHTML=heading('Устройства','<a class="text-action" href="#profile">Назад</a>')+
    session.devices.map(d=>'<section class="card stack"><strong>Сеанс '+esc(d.slot)+'</strong>'+(d.current?'Это устройство':'<button class="button secondary" data-action="revoke" data-id="'+esc(d.id)+'">Завершить сеанс</button>')+'</section>').join('');
  else if(route==='assistant'){
    target.innerHTML=renderAssistant(context);
    const area=target.querySelector('textarea');
    area.value=draft;
    const thread=target.querySelector('.daily-thread');
    thread.scrollTop=thread.scrollHeight;
    if(profile.facts.goal?.value?.category)target.querySelector('.assistant-shortcuts').insertAdjacentHTML('beforeend','<button class="assistant-quick" data-action="goal">Вставить вопрос о моей цели</button>');
    const find=document.createElement('button');
    find.type='button';find.className='assistant-quick';find.dataset.action='find';
    find.textContent='Найти товар по сообщению';
    target.querySelector('.assistant-shortcuts').append(find);
    if(!chat.available){
      target.querySelector('form button').disabled=true;
      notice('Ассистент сейчас недоступен.');
    }
  }else if(!week.active)target.innerHTML=startView(route)+coaching;
  else target.innerHTML=route==='week'?renderWeek(context):renderToday(context);
}
function notice(text){
  let node=target.querySelector('[data-feedback]');
  if(!node){node=document.createElement('p');node.dataset.feedback='';node.className='notice';node.role='status';target.prepend(node)}
  node.textContent=text;node.scrollIntoView({block:'nearest'});
}
async function load(){
  const [nextSession,nextProfile,nextWeek,nextChat,sleep]=await Promise.all(
    ['/sessions','/interview','/plan','/chat','/profile/sleep'].map(path=>api(path)));
  trainer=await api('/pilot/trainer');
  session=nextSession;profile=nextProfile;week=nextWeek;chat=nextChat;state.sleep=sleep;
  guide=week.active?await api('/guidance'):null;
  hydrate();
  state.selected=Math.max(0,Object.keys(state.tasks).indexOf(state.today));
  retry=null;
  if(week.active){
    const queued=pendingKey();
    try{
      const item=JSON.parse(localStorage.getItem(queued));
      if(item?.path==='/checks/'+state.tasks[state.today]?.[0].habit&&item?.body?.zone===session.zone&&typeof item.key==='string')retry=item;
      else localStorage.removeItem(queued);
    }catch{}
  }
  render();
  if(retry)noticeRetry();
}
function pendingKey(){return 'hiling-check:'+week.active.id}
function noticeRetry(){
  notice('Отметка ещё не подтверждена сервером.');
  const feedback=target.querySelector('[data-feedback]');
  feedback.insertAdjacentHTML('beforeend',' <button class="text-action" data-action="retry">Повторить</button>');
}
async function change(action,node){
  if(action==='retry')action='routine:toggle';
  if(action==='logout'){sessionStorage.removeItem('catalogQuery');sessionStorage.removeItem('shopDraft');await api('/logout','POST',{});location.replace('/beta');return}
  if(action==='revoke'){await api('/sessions/'+node.dataset.id,'DELETE',{});await load();return}
  if(action==='name'){
    const saved=await api('/profile/name','PUT',{name:new FormData(node).get('name')});
    chat.name=saved.name;render();notice('Имя сохранено.');return;
  }
  if(action==='exercise'){
    const weekday=Number(node.dataset.day);
    const exercise=guide.choices?.[weekday]===node.dataset.id?null:node.dataset.id;
    guide=await api('/guidance/day','PUT',{weekday,exercise,version:week.active.id});
    hydrate();render();notice(exercise?'Движение добавлено к паузе.':'Движение убрано.');return;
  }
  if(action==='daily:night'){
    const {bed,wake}=Object.fromEntries(new FormData(node));
    state.sleep=await api('/profile/sleep','PUT',{day:state.sleep.day,bed,wake});
    render();notice('Запись сохранена.');return;
  }
  if(action==='create'){
    week=await api('/plan/proposals','POST',{action:'checkIn',requestId:crypto.randomUUID(),baseVersion:null,profileRevision:profile.revision});
  }else if(action==='accept'||action==='reject'){
    const {id,baseVersion,revision,profileRevision}=week.proposal;
    await api('/plan/proposals/'+id+'/decision','POST',{decision:action,baseVersion,revision,profileRevision});
    await load();return;
  }else if(action==='routine:day'){
    state.selected=Number(node.dataset.day);render();target.querySelector('[aria-pressed=true].routine-day')?.focus();return;
  }else if(action==='routine:details'){
    const dialog=target.querySelector('dialog');
    const key=section()==='week'?Object.keys(state.tasks)[state.selected]:state.today;
    dialog.innerHTML='<h2 id="routine-dialog-title">'+esc(state.tasks[key][0].title)+'</h2><p>'+esc(state.tasks[key][0].exercise?.technique||'Остановитесь на минуту и обратите внимание на самочувствие.')+'</p><form method="dialog"><button class="button primary">Закрыть</button></form>';
    dialog.addEventListener('close',()=>node.focus({preventScroll:true}),{once:true});
    dialog.showModal();return;
  }else if(action==='routine:toggle'||action==='daily:confirm'){
    if(dayKey()!==state.today){await load();notice('Начался новый день. Проверьте отметку.');return}
    const id=state.tasks[state.today][0].habit;
    const c=week.checks.find(row=>row.id===id);
    if(action==='daily:confirm'&&c?.count)return;
    retry??={path:'/checks/'+id,body:{revision:c?.revision||0,count:c?.count?0:1,zone:session.zone,occurredAt:new Date().toISOString()},key:crypto.randomUUID()};
    try{localStorage.setItem(pendingKey(),JSON.stringify(retry))}catch{}
    await api(retry.path,'PUT',retry.body,retry.key);
    try{localStorage.removeItem(pendingKey())}catch{}
    retry=null;
    week=await api('/plan');
    state.daily.proposal=null;
  }else if(action==='daily:suggest'){
    state.daily.proposal={title:'Отметить паузу за сегодня?',day:state.today,status:'pending',id:'pause'};
  }else if(action==='daily:cancel')state.daily.proposal=null;
  else if(action==='find'){
    const area=target.querySelector('textarea');
    const query=area.value.trim();
    if(!query||query.length>160){notice('Введите название товара до 160 символов.');area.focus();return}
    sessionStorage.setItem('catalogQuery',query);
    location.assign('../shop.html?from=first-day-assistant');
    return;
  }else if(action==='goal'){
    const area=target.querySelector('textarea');
    const goals={move:'чаще двигаться',routine:'найти время для себя',balance:'чередовать движение и отдых',food:'наладить режим питания'};
    if(!area.value.trim())area.value=draft='Моя цель — '+goals[profile.facts.goal.value.category]+'. Какой первый шаг можно попробовать сегодня?';
    area.focus();return;
  }else if(action==='daily:message'){
    const message=new FormData(node).get('message').trim();
    if(!message)return;
    if(/^отметь паузу[.!]?$/i.test(message)&&week.active&&!state.plan.checks[state.today+':pause']){
      state.daily.proposal={title:'Отметить паузу за сегодня?',day:state.today,status:'pending',id:'pause'};
    }else chat=await api('/chat','POST',{message});
    draft='';
  }else if(action==='preferences'){
    guide=await api('/guidance','PUT',Object.fromEntries(new FormData(node)));
    hydrate();render();notice('Выбор сохранён');return;
  }else return;
  hydrate();render();
  if(action==='routine:toggle')target.querySelector('.routine-check')?.focus({preventScroll:true});
  if(action==='daily:confirm')notice('Дело отмечено в «Сегодня».');
}
async function run(fn){
  if(busy)return;
  busy=true;
  target.setAttribute('aria-busy','true');
  try{await fn()}catch(err){
    if(err.status===409){if(retry&&week.active)try{localStorage.removeItem(pendingKey())}catch{}retry=null;await load().catch(()=>{});}
    notice(err.status===409?'Данные изменились. Проверьте текущий экран.':err.status===422?'Проверьте введённые данные.':err.status===429?'Слишком много попыток. Попробуйте позже.':'Не удалось подтвердить действие. Проверьте подключение и повторите.');
  }finally{busy=false;target.removeAttribute('aria-busy')}
}
document.addEventListener('click',e=>{
  const node=e.target.closest('button[data-action]');
  if(node){e.preventDefault();void run(()=>change(node.dataset.action,node))}
});
document.addEventListener('submit',e=>{
  if(!e.target.dataset.action)return;
  e.preventDefault();void run(()=>change(e.target.dataset.action,e.target));
});
target.addEventListener('input',e=>{if(e.target.name==='message')draft=e.target.value});
window.addEventListener('hashchange',()=>{if(session&&profile&&week&&chat){render();window.scrollTo(0,0);const title=target.querySelector('h1'); if(title){title.tabIndex=-1;title.focus({preventScroll:true})}}});
if(section()==='assistant'){draft=sessionStorage.getItem('shopDraft')||'';sessionStorage.removeItem('shopDraft')}
window.addEventListener('online',()=>{if(retry)void run(()=>change('retry'))});
void run(load);
