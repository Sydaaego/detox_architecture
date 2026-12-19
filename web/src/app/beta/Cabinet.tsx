'use client';
import {useState,useEffect,useRef} from 'react';
import Chat from './Chat';
import Interview from './Interview';
import Labs from './Labs';
import Store from './Store';
import Guidance from './Guidance';
import type {Week} from './page';
import type {readCurrent} from '../../modules/interview';
import './cabinet.css';

const links={today:'Сегодня',week:'План',chat:'Ассистент',labs:'Анализы',store:'Магазин'};
const paths={
 today:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 week:'M3 5h18v16H3z M7 3v4m10-4v4M3 10h18m-13 5 3 3 5-5',
 chat:'M12 4v16M4 12h16',labs:'M9 3h6m-5 0v8L5 19q-1 2 2 2h10q3 0 2-2l-5-8V3M8 15h8',
 store:'M4 8h16l1 13H3z M8 8V6a4 4 0 0 1 8 0v2'
};
type Tab=keyof typeof links|'profile'|'questions';
type Props={view?:View,api:(method:string,path:string,body?:Record<string,unknown>|File)=>Promise<any>,plan?:Week,today:string,
  refresh:()=>Promise<void>,busy:boolean,logout:()=>void,pending:boolean,check:()=>void,submit:(choice:'accept'|'reject'|'create')=>void};
type View=Awaited<ReturnType<typeof readCurrent>>;
const dayNames=['Вс','Пн','Вт','Ср','Чт','Пт','Сб'];
export default function Cabinet({view,api,plan,today,refresh,busy,logout,pending,check,submit}:Props){
  const [tab,set]=useState<Tab>('today');

  const [name,greet]=useState('');
  const [error,warn]=useState(false);
  const [day,pick]=useState(today);
  const returnTo=useRef<Tab>('today');
  const main=useRef<HTMLDivElement>(null);
  function go(next:Tab){
    if(next==='chat'||next==='labs')returnTo.current=['chat','labs'].includes(tab)?returnTo.current:tab;
    if(next==='today')pick(today);
    if(tab==='questions'&&next!=='questions')void refresh();
    set(next);window.scrollTo(0,0);main.current?.focus({preventScroll:true});
  }
  useEffect(()=>{

    let live=true;
    api('GET','/chat').then(c=>{
      if(live){greet(c.name);warn(false)}
    }).catch(()=>{if(live)warn(true)});
    return ()=>{live=false};
  },[api]);
  const active=view?.confirmed?plan?.active:undefined,proposal=view?.confirmed?plan?.proposal:undefined;
  const goal=view?.facts.goal?.value as {text?:string,category?:string}|undefined;
  const food=goal?.category==='food';
  const date=new Date(today+'T12:00Z');
  const format=(d:Date)=>d.toLocaleDateString('ru',{day:'numeric',month:'long',timeZone:'UTC'});
  const dates=active?Array.from({length:7},(_,i)=>new Date(Date.parse(active.startsOn.slice(0,10)) + i*86400000)):[];
  const done=(d:Date)=>!!plan?.checks.some(c=>c.count&&c.id===active?.items.find(i=>i.weekday===(d.getUTCDay()||7))?.habitId);
  const checked=done(date);
  const count=plan?.checks.filter(c=>c.count).length||0;
  const foodSteps=['Вспомните, когда было удобно поесть','Выберите время для спокойного завтрака','Подумайте, что мешает сделать перерыв','Запланируйте паузу в середине дня','Запишите, что помогло поесть без спешки','Выберите удобное время на завтра','Вспомните самый удобный день недели'];
  const task=food?foodSteps[Math.max(0,dates.findIndex(d=>d.toISOString().slice(0,10)===day))]:'Минута для себя';
  const interview=<button onClick={()=>go('questions')}>{view?.confirmed?'Мои ответы':view?.revision?'Продолжить анкету':'Начать анкету'}</button>;
  const mark=<button disabled={busy} onClick={check}>{pending?'Повторить отправку':checked?'Снять отметку':'Отметить паузу'}</button>;
  return <div className="garden">
    <header><span className="brand">Хилинг</span><button aria-pressed={tab==='profile'} onClick={()=>go('profile')}>Профиль</button></header>
    <nav aria-label="Разделы">{(Object.keys(links) as (keyof typeof links)[]).map(k=>
      <button key={k} aria-current={tab===k?'page':undefined} onClick={()=>go(k)}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={paths[k]}/></svg>{links[k]}</button>)}</nav>
    <div tabIndex={-1} ref={main} className="room">
    {error&&<p role="alert">Не удалось обновить профиль. Проверьте соединение и обновите страницу.</p>}
    {pending&&<p role="status">Отметка ждёт отправки. Оставьте страницу открытой.</p>}
    {tab==='profile'&&<><h1>Профиль</h1><section className="bio beta-card"><h2>{name}</h2>
      <p>{goal?.text||'Цель пока не выбрана'}</p>{interview}</section>
      <section className="beta-card"><h2>Закрытая бета</h2><p>Доступ на семь суток. Используйте вымышленные ответы и учебные файлы.</p>
      <button onClick={logout}>Выйти</button></section></>}
    <div hidden={tab!=='store'}><Store/></div>
    <Chat api={api} visible={tab==='chat'} back={()=>go(returnTo.current)} goal={goal?.category} mark={active?mark:null}/>
    {tab==='labs'&&<Labs api={api} pilot back={()=>go(returnTo.current)}/>}
    {tab==='questions'&&<Interview api={api} pilot onPlan={()=>go('week')}/>}
    {(tab==='today'||tab==='week')&&<>
      <p className="date">{tab==='today'?date.toLocaleDateString('ru',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}):goal?.text}</p>
      <h1>{tab==='today'?'Сегодня':'План на неделю'}</h1>
      {busy&&!pending&&!active?<p role="status">Обновляем неделю…</p>:<>
      {!active?<><section className="welcome">
        <h2>{tab==='today'?(name?'Привет, '+name:'Добро пожаловать'):'Первая неделя'}</h2>
        <p>{!plan&&view?.confirmed?'Проверьте сводку анкеты. Подбор недели доступен после уточнения ограничений.':!plan?'Начните с анкеты, чтобы подобрать первые шаги. К чату и анализам можно перейти сразу.':
          proposal?'Каждый день — короткая пауза для самонаблюдения. Подтвердите неделю, чтобы начать.':'Ответы сохранены. Соберите неделю и проверьте её перед стартом.'}</p>
        {!plan?interview:proposal?<><strong>{format(new Date(proposal.startsOn))} — {format(new Date(proposal.endsOn))}</strong><br/>
          <button disabled={busy} onClick={()=>submit('accept')}>Принять неделю</button>
          <button disabled={busy} onClick={()=>submit('reject')}>Отклонить</button></>:<button disabled={busy} onClick={()=>submit('create')}>Составить неделю</button>}
      </section><div className="shortcuts"><button onClick={()=>go('chat')}>Обсудить цель <span>↗</span></button>
        <button onClick={()=>go('labs')}>Загрузить файл <span>↗</span></button></div>
      <p className="beta-test">Проверяйте сервис на вымышленных данных.</p></>:<>
      <section className="progress"><div><h2>{count} из 7 дней</h2><p>{checked?'Пауза за сегодня отмечена':'Продолжайте в удобном темпе'}</p></div>
        <b style={{background:'conic-gradient(#57dfaa '+count/7*100+'%,#ffffff30 0)'}}><span>{count}/7</span></b></section>
      {tab==='week'&&<div className="calendar">{dates.map(d=>{
        const iso=d.toISOString().slice(0,10);
        return <button key={iso} aria-pressed={day===iso} onClick={()=>pick(iso)}>{dayNames[d.getUTCDay()]}<strong>{d.getUTCDate()}</strong>{done(d)?'✓':'·'}</button>
      })}</div>}
      <section className="beta-card checkin"><h2>{task}</h2>
        {day===today?mark:<p>{format(new Date(day))} · {done(new Date(day))?'Сделано':day>today?'Впереди':'Без отметки'}</p>}</section>
      <Guidance api={api} weekday={new Date(day).getUTCDay()||7}/>
      </>}</>}
    </>}
    </div>
  </div>
}
