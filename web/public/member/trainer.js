import {api} from './api.js';
const shapes = {
  people:'<circle cx="8" cy="7" r="3"/><path d="M2 20v-2a6 6 0 0 1 12 0v2m2-16a3 3 0 0 1 0 6m6 10v-2a6 6 0 0 0-5-6"/>',
  invite:'<circle cx="9" cy="6" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m4-13v8m-4-4h8"/>',
  chat:'<path d="M4 20v-4a2 2 0 0 1-2-2V6a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H8z"/><path d="M7 10h.1m4.9 0h.1m4.9 0h.1" stroke-width="2.6"/>',
  plus:'<path d="M12 4v16M4 12h16"/>',
  graph:'<rect x="3" y="13" width="4" height="8" rx="1"/><rect x="10" y="8" width="4" height="13" rx="1"/><rect x="17" y="3" width="4" height="18" rx="1"/>',
  bag:'<path d="M7 9V7a5 5 0 0 1 10 0v2M5 8h14l2 11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  bell:'<path d="M5 15V9a7 7 0 0 1 14 0v6l2 3H3zm5 6a2 2 0 0 0 4 0"/>',
  back:'<path d="M19 12H5m6-6-6 6 6 6"/>',
  x:'<path d="m6 6 12 12M18 6 6 18"/>'
};
const mark = symbol => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+shapes[symbol]+'</svg>';
const safe = value => String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const btn = (label,url,tone="",symbol="",access="") => '<a class="button '+tone+'" href="#'+url+'"'+(access?' aria-label="'+safe(access)+'"':"")+'>'+(symbol?mark(symbol):"")+label+'</a>';
const action = (label,key,tone="",symbol="")=>'<button class="button '+tone+'" type="button" data-action="'+key+'">'+(symbol?mark(symbol):"")+label+'</button>';
const heading = (title,controls="")=>'<div class="title-row"><h1 tabindex="-1">'+title+'</h1>'+controls+'</div>';
const back = (label,page)=>'<a class="back" href="#'+page+'">'+mark("back")+label+'</a>';
const card = (title,body,extra="")=>'<section class="card section '+extra+'"><h2>'+title+'</h2>'+body+'</section>';
const notice = (text,tone="")=>'<p class="notice '+tone+'">'+text+'</p>';
const empty = (title,body,controls="")=>heading(title)+'<section class="card section"><p>'+body+'</p><div>'+controls+'</div></section>';
const formField = (label,name,current,max=260)=>'<label class="field">'+label+'<textarea name="'+name+'" required maxlength="'+max+'">'+safe(current)+'</textarea></label>';
const root=document.querySelector('#app');
const dialog=document.querySelector('dialog');
const path='/pilot/trainer';
const labels={active:'Неделя принята',draft:'Анкета не подтверждена',review:'Подбор приостановлен',ready:'Неделя ещё не принята'};
const versions={pending:'Ждёт ответа',accepted:'Принято',rejected:'Отклонено'};
const pending=row=>row.history.find(p=>p.state==='pending');
const accepted=row=>row.history.find(p=>p.state==='accepted');
const needs=row=>row.status!=='active'||pending(row);
let data,busy=false,onlyAttention=false;
function week(row){
  const plan=row.active;
  if(!plan)return '<p>'+labels[row.status]+'</p>';
  const list=Array.from({length:7},(_,i)=>{
    const date=new Date(Date.parse(plan.start)+i*86400000).toISOString().slice(0,10);
    const status=plan.done.includes(date)?'done':date<plan.today?'missed':date===plan.today?'today':'future';
    const title=date+' '+({done:'выполнено',missed:'нет отметки',today:'сегодня',future:'впереди'})[status];
    return '<li class="day '+status+'" aria-label="'+title+'" title="'+title+'">'+(status==='done'?'✓':'')+'</li>';
  });
  return '<div class="week"><ol class="days">'+list.join('')+'</ol><strong>'+plan.done.length+' из 7</strong></div>';
}
function roster(list,threads=false){
  const count=list.filter(needs).length;
  const rows=list.filter(r=>threads||!onlyAttention||needs(r)).map(row=>{
    const reason=threads?row.messages.at(-1)?.text||'Переписка ещё не началась':pending(row)?'Ждём ответ клиента':labels[row.status];
    return '<li class="client-row '+(needs(row)?'review':'')+'"><div class="person"><span class="portrait" aria-hidden="true">'+safe(Array.from(row.name)[0])+'</span><div><a href="#'+(threads?'chat':'client')+'/'+row.id+'">'+safe(row.name)+'</a><p class="reason">'+safe(reason)+'</p></div></div>'+
      (threads?'':week(row))+btn('Написать','chat/'+row.id,'mint','chat','Написать '+row.name)+'</li>';
  });
  return heading(threads?'Сообщения':'Клиенты',threads?'':action('Пригласить','invite','','invite'))+
    (threads?'':'<section class="hero"><div class="hero-content"><small>Кабинет тренера</small><h2>'+(count?'Требуют внимания · '+count:list.length?'Все недели приняты':'Пригласите первого клиента')+'</h2></div></section>'+
    '<div class="seg"><button data-action="all" aria-pressed="'+!onlyAttention+'">Все</button><button data-action="attention" aria-pressed="'+onlyAttention+'">Требуют внимания</button></div>')+
    (rows.length?'<ul class="roster">'+rows.join('')+'</ul>':notice(list.length?'Нет клиентов с таким статусом.':'Здесь появятся подключённые клиенты.'));
}
function detail(row){
  const p=pending(row),current=accepted(row);
  return (data.coach?back('Клиенты','clients'):'')+heading(data.coach?safe(row.name):'Мой план',btn(data.coach?'Написать':'Чат с тренером','chat/'+row.id,'mint','chat'))+
    '<div class="grid">'+(p?card(data.coach?'Ожидаем ответ':'Тренер предложил изменения','<strong>Ежедневная пауза · '+safe(p.time)+'</strong><p>'+safe(p.reason)+'</p>'+
      (data.coach?'':'<div class="actions">'+action('Принять версию','accept','primary')+action('Оставить текущую','reject')+'</div>'),'wide'):'')+
    card('Эта неделя',week(row)+(row.active?'<p>'+safe(row.active.start)+' — '+safe(row.active.finish)+'</p>':''))+
    card(data.coach?'План':'Тренер · '+safe(row.name),(row.active?'<p>Ежедневная пауза · '+safe(current?.time||'В удобное время')+'</p>':'<p>Для изменения расписания нужна принятая неделя.</p>')+
      (data.coach?row.active&&!p?btn('Предложить изменения','edit/'+row.id,'primary'):'':'<a class="button primary" href="first-day/index.html#week">Открыть план</a>'))+
    (row.history.length?card('История изменений','<ul class="revision-list">'+row.history.map(v=>'<li><strong>'+safe(v.time)+' · '+versions[v.state]+'</strong><p>'+safe(v.reason)+'</p></li>').join('')+'</ul>','wide'):'')+
    '</div>'+(data.coach?'':'<div>'+action('Отозвать доступ тренера','confirm','danger')+'</div>');
}
function view(){
  const {coach,entries}=data;
  const [route,id]=location.hash.slice(1).split('/');
  const row=entries.find(r=>r.id===id)||(!coach&&!id?entries[0]:undefined);
  const tabs=coach?[['clients','Клиенты','people'],['chats','Сообщения','chat'],['stats','Сводка','graph']]:
    [['my','Мой план','people'],...(entries.length?[['chat/'+entries[0].id,'Чат','chat']]:[])];
  const selected=route==='chat'?(coach?'chats':'chat'):['stats','chats'].includes(route)?route:tabs[0][0];
  for(const size of ['desktop','mobile']){
    document.querySelector('#'+size+'-nav').innerHTML='<nav class="dock '+size+'-dock" aria-label="Навигация">'+
      tabs.map(([url,label,icon])=>'<a class="nav-link" href="#'+url+'" aria-label="'+label+'" '+(selected===url.split('/')[0]?'aria-current="page"':'')+'>'+mark(icon)+'<span>'+label+'</span></a>').join('')+'</nav>';
  }
  if(id&&!row)return empty('Связь недоступна','Проверьте доступ.',btn('Вернуться',coach?'clients':'my'));
  if(route==='chat'&&row)return back(coach?'Карточка клиента':'Мой план',coach?'client/'+row.id:'my')+heading(safe(row.name))+
    (row.messages.length?'<ol class="messages">'+row.messages.map(m=>'<li class="'+(m.mine?'mine':'')+'"><small>'+(m.mine?'Вы':safe(row.name))+'</small><p>'+safe(m.text)+'</p></li>').join('')+'</ol>':notice('Переписка ещё не началась.'))+
    '<form class="card fields" data-op="message">'+formField('Сообщение','message','',800)+'<div><button class="button primary">Отправить</button></div></form>';
  if(!coach)return row?detail(row):heading('Тренер')+'<form class="card fields" data-op="join"><label class="field">Код от тренера<input name="code" required maxlength="24" autocomplete="off"></label><p>Тренер увидит ваше имя, статус недели, отметки и сообщения в этом чате. Ответы анкеты и файлы останутся личными.</p><div><button class="button primary">Подключить тренера</button></div></form>';
  if(route==='stats')return heading('Сводка')+card('Принятые недели','<strong>'+entries.filter(r=>r.active).length+' из '+entries.length+'</strong>')+card('Отметки за действующие недели','<strong>'+entries.reduce((n,r)=>n+(r.active?.done.length||0),0)+'</strong>');
  if(route==='edit'&&row?.active&&!pending(row))return back('Карточка клиента','client/'+row.id)+heading('Время паузы')+
    '<form class="card fields" data-op="propose"><label class="field">Время паузы<input type="time" name="time" required value="'+safe(accepted(row)?.time)+'"></label>'+formField('Причина','reason','',180)+'<div><button class="button primary">Отправить клиенту</button></div></form>';
  return row?detail(row):roster(entries,route==='chats');
}
function draw(){
  root.innerHTML=view();
  root.querySelector('h1')?.focus({preventScroll:true});
  if(location.hash.startsWith('#chat/'))root.querySelector('form')?.scrollIntoView({block:'nearest'});
}
async function run(fn){
  if(busy)return;
  busy=true;
  root.setAttribute('aria-busy','true');
  try{await fn()}catch(err){
    const stale=[401,403,404,409].includes(err.status);
    const msg=err.status===409?'Данные изменились. Обновите список.':err.status===404?'Код или связь уже недоступны.':err.status===422?'Проверьте заполненные поля.':'Действие не подтверждено. Проверьте соединение.';
    if(stale||!data){data=null;root.innerHTML=empty('Проверьте доступ',msg,action('Обновить','reload'))}
    else {root.querySelector('[role=alert]')?.remove();root.insertAdjacentHTML('beforeend','<p class="notice" role="alert">'+msg+'</p>')}
  }finally{busy=false;root.removeAttribute('aria-busy')}
}
async function load(){
  data=await api(path);
  draw();
}
async function operate(op,form){
  if(op==='reload')return load();
  if(op==='all'||op==='attention'){onlyAttention=op==='attention';draw();return}
  if(op==='confirm'||op==='invite'){
    const invite=op==='invite';
    const code=invite?(await api(path,'POST',{op})).code:null;
    dialog.innerHTML='<h2 id="sheet-title">'+(invite?'Код для клиента':'Отозвать доступ?')+'</h2>'+
      (invite?'<p>Код действует сутки для одного участника. Введите его в профиле в разделе «Тренер».</p><label class="field">Код<input readonly value="'+safe(code)+'"></label>':'<p>Тренер потеряет доступ к отметкам и чату.</p>'+action('Отозвать','revoke','danger'))+
      '<form method="dialog"><button class="button">Закрыть</button></form>';
    dialog.showModal();return;
  }
  const row=data.entries.find(r=>r.id===location.hash.split('/')[1])||(!data.coach?data.entries[0]:null);
  const body={op,...(form?Object.fromEntries(new FormData(form)):{})};
  if(op!=='join')body.link=row.id;
  if(['propose','message'].includes(op))body.id=form.dataset.key??=crypto.randomUUID();
  if(['accept','reject'].includes(op))body.id=pending(row).id;
  if(['accept','reject','propose'].includes(op))body.base=row.active.id;
  dialog.close();
  await api(path,'POST',body);
  if(op==='propose'||op==='revoke')history.replaceState(null,'',op==='revoke'?'#my':'#client/'+row.id);
  await load();
}
document.addEventListener('click',e=>{
  const action=e.target.closest('[data-action]')?.dataset.action;
  if(action)void run(()=>operate(action));
});
root.addEventListener('submit',e=>{e.preventDefault();void run(()=>operate(e.target.dataset.op,e.target))});
root.addEventListener('input',e=>{if(e.target.form)delete e.target.form.dataset.key});
window.addEventListener('hashchange',()=>{window.scrollTo(0,0);void run(load)});
window.addEventListener('focus',()=>{if(!root.querySelector('form')&&!dialog.open)void run(load)});
void run(load);
