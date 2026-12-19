'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import Labs from './Labs';
import Interview from './Interview';
import Password from './Password';

import MemberHeader from './MemberHeader';
import './beta.css';

type Stage='loading'|'closed'|'login'|'code'|'birth'|'consents'|'minor'|'interview'|'plan'|'labs';
type Doc={purpose:string,body:string,digest:string,version:string,signed:string|null};
type Version={id:string,revision:number,profileRevision:number,baseVersion:number|null,startsOn:string,endsOn:string,
  items:{habitId:string|null,weekday:number}[]};
export type Week={proposal:Version|null,active:Version|null,checks:{id:string,revision:number,count:number}[]};
type Pending={path:string,body:Record<string,unknown>,key:string};

export default function Beta(){
  const [stage,set]=useState<Stage>('loading');
  const [message,tell]=useState('');
  const [busy,wait]=useState(false);
  const [pilot,setPilot]=useState(false);
  const [invited,setInvited]=useState(false);
  const [phone,number]=useState('');
  const [code,enter]=useState('');
  const [birth,date]=useState('');
  const [docs,show]=useState<Doc[]>([]);
  const [section,visit]=useState('');
  const [plan,display]=useState<Week>();
  const [pending,enqueue]=useState<Pending>();
  const flow=useRef(''), invite=useRef(''), proof=useRef(''), documentToSign=useRef<Doc|null>(null);
  const revision=useRef(0),zone=useRef('UTC');
  const refreshAt=useRef(Infinity);
  const api=useCallback(async(method:string,path:string,body?:Record<string,unknown>|File,key?:string)=>{
    if(method!=='GET'&&Date.now()>=refreshAt.current){
      const fresh=await fetch('/api/v1/auth/flow',{cache:'no-store',credentials:'same-origin'});
      if(!fresh.ok)throw new Error('Не удалось обновить доступ');
      const data=await fresh.json();
      if(!data.pilot||!data.csrf)throw new Error('Проверка доступа не пройдена');
      flow.current=data.csrf;
      refreshAt.current=Date.now()+50*60*1000;
    }
    const res=await fetch('/api/v1'+path,{method,cache:'no-store',credentials:'same-origin',
      headers:{'Content-Type':body instanceof File?body.type:'application/json','X-CSRF-Token':flow.current,...(key?{'Idempotency-Key':key}:{})},
      body:body instanceof File?body:body?JSON.stringify(body):undefined});
    if(!res.ok){
      if(res.status===401){display(undefined);visit('');enqueue(undefined);show([]);set('login');}
      throw Object.assign(new Error('Ошибка запроса'),{status:res.status});
    }
    return res.json();
  },[]);
  const run=useCallback(async(action:()=>Promise<void>)=>{
    wait(true);tell('');
    try{await action();}
    catch(error){
      const status=(error as {status?:number}).status;
      tell(status===403?'Проверьте код и срок приглашения. Доступ пока закрыт.':
        status===409?'Данные изменились. Обновите страницу.':status===429?'Слишком много попыток. Попробуйте позже.':
        status===422?'Проверьте введённые данные.':status===401?'Войдите снова.':'Связь прервалась. Попробуйте ещё раз.');
    }finally{wait(false);}
  },[]);
  const resume=useCallback(async(isPilot=false)=>{
    const session=await api('GET','/sessions');
    revision.current=session.revision;
    zone.current=session.zone||Intl.DateTimeFormat().resolvedOptions().timeZone;
    if(session.age===null)return set('birth');
    if(session.age<18)return set('minor');
    if(isPilot){
      const route=new URLSearchParams(location.search).get('section');
      if(route==='week'||route==='shop'){
        location.replace(route==='week'?'/member/first-day/index.html#week':'/member/shop.html?from=first-day-today');return;
      }
      if(route==='trainer'){location.replace('/member/trainer.html');return;}
      if(route==='questions'||route==='labs'){visit(route);return set('interview');}
      location.replace('/member/first-day/index.html#today');
      return;
    }
    if(!isPilot){
      const {documents}=await api('GET','/consents');
      show(documents);
      if(!['health','terms'].every(name=>documents.some((d:Doc)=>d.purpose===name&&d.signed)))return set('consents');
    }
    const view=await api('GET','/interview');

    if(view.confirmed&&view.eligibility.movement==='eligible'&&view.eligibility.nutrition==='eligible'){
      display(await api('GET','/plan'));set('plan');
    }else {display(undefined);set('interview');}
  },[api]);
  const start=useCallback(async()=>{
    const f=await api('GET','/auth/flow');flow.current=f.csrf;
    setPilot(f.pilot===true);
    if(!f.available)return set('closed');
    if(f.pilot){
      setInvited(!!invite.current);
      refreshAt.current=Date.now()+50*60*1000;
    }
    try{
      await resume(f.pilot===true);
      if(f.pilot){invite.current='';setInvited(false);}
    }catch(e){if((e as {status?:number}).status!==401)throw e;}
  },[api,resume]);
  useEffect(()=>{
    if(location.hash){
      invite.current=new URLSearchParams(location.hash.slice(1)).get('invite')||'';
      history.replaceState(null,'',location.pathname);
    }
    void run(start);
    const restore=(e:PageTransitionEvent)=>{if(e.persisted)location.reload();};
    const reopen=()=>{if(location.hash.startsWith('#invite='))location.reload();};
    window.addEventListener('pageshow',restore);
    window.addEventListener('hashchange',reopen);
    return ()=>{
      window.removeEventListener('pageshow',restore);
      window.removeEventListener('hashchange',reopen);
    };
  },[run,start]);
  async function signIn(email:string,password:string,name?:string){
    tell('');
    await api('POST','/auth/password',{email,password,...(name?{invite:invite.current,name}:{})});
    invite.current='';setInvited(false);set('loading');
    await run(()=>resume(true));
  }
  async function ask(doc?:Doc){
    const data=await api('POST','/auth/challenges',{phone,captcha:flow.current,purpose:doc?.purpose||'login',
      digest:doc?.digest,invite:doc?undefined:invite.current||undefined});
    proof.current=data.id;documentToSign.current=doc||null;enter('');set('code');
  }
  async function verify(){
    const doc=documentToSign.current;
    await api('POST',doc?'/consents':'/auth/verify',{id:proof.current,code,purpose:doc?.purpose,digest:doc?.digest});
    enter('');invite.current='';documentToSign.current=null;await resume();
  }
  const sync=useCallback(async(task:Pending)=>{
    await api('PUT',task.path,task.body,task.key);
    enqueue(undefined);display(await api('GET','/plan'));
  },[api]);
  useEffect(()=>{
    if(!pending)return;
    const online=()=>void run(()=>sync(pending));
    window.addEventListener('online',online);
    return ()=>window.removeEventListener('online',online);
  },[pending,sync,run]);
  const active=plan?.active,proposal=plan?.proposal;
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:zone.current}).format(new Date());
  const habit=active?.items.find(i=>i.weekday===(new Date(today+'T00:00:00Z').getUTCDay()||7))?.habitId;
  const checked=plan?.checks.find(c=>c.id===habit);
  const doc=docs.find(d=>!d.signed&&d.purpose!=='marketing');
  const logged=['birth','minor','consents','interview','plan','labs'].includes(stage)||!!documentToSign.current;
  const tools=pilot&&(stage==='interview'||stage==='plan');
  if(tools){
    const back=new URLSearchParams(location.search).get('back');
    const home=(route:string)=>location.assign('/member/first-day/index.html#'+route);
    if(section==='labs')return <Labs api={api} pilot back={()=>home(back&&['week','assistant','profile'].includes(back)?back:'today')}/>;
    return <div className="member-questionnaire">
      <link rel="stylesheet" href="/member/first-day/first-day.css"/>
      <MemberHeader/>
      <main>
        {message&&<p role="alert">{message}</p>}
        <a className="text-action" href="/member/first-day/index.html#today">Вернуться в «Сегодня»</a>
        <Interview api={api} pilot onPlan={()=>home('week')}/>
      </main>
    </div>;
  }
  const action=(title:string,fn:()=>Promise<void>)=><button type="button" disabled={busy} onClick={()=>void run(fn)}>{title}</button>;
  if(pilot&&stage==='login')return <div className="member-questionnaire">
    <link rel="stylesheet" href="/member/first-day/first-day.css"/>
    <MemberHeader showProfile={false}/>
    <main>
      <section className="card stack" data-component="AccessStep" aria-labelledby="access-title">
        <Password invited={invited} signIn={signIn}/>
        {message&&<p role="alert" className="error">{message}</p>}
      </section>
    </main>
  </div>;
  return <main className="beta-shell">
    <header><span className="brand">Хилинг</span>{logged&&action('Выйти',async()=>{
      await api('POST','/logout',{});location.replace('/beta');
    })}</header>
    <p className="beta-test">{pilot?'Закрытая бета · 7 дней. Используйте вымышленные данные.':'Внутренняя проверка. Только вымышленные данные.'}</p>
    {message&&<p role="alert">{message}</p>}
    <div>{!pilot&&<ol>{['Вход','Анкета','План'].map((name,i)=><li key={name} aria-current={i===((stage==='plan'||stage==='labs')?2:stage==='interview'?1:0)?'step':undefined}>{name}</li>)}</ol>}
    {stage==='labs'?<Labs api={api} back={()=>void run(resume)}/>:stage==='interview'?<Interview pilot={pilot} api={api} onPlan={()=>void run(()=>resume(pilot))}/>:<section className="beta-card" aria-busy={busy}>
      {stage==='loading'&&(message?action('Повторить проверку',start):<p>Проверяем доступ…</p>)}
      {stage==='closed'&&<><h1>Вход в бету закрыт</h1><p>Проверка приглашений пока недоступна. Данные не запрашиваем.</p>
        <a href="/">Проверить подключение</a></>}
      {stage==='login'&&pilot&&<Password invited={invited} signIn={signIn}/>}
      {stage==='login'&&!pilot&&<><h1>Войти в Хилинг</h1><label>Тестовый телефон<input type="tel" value={phone} autoComplete="off" onChange={e=>number(e.target.value)}/></label>
        {action('Получить код',()=>ask())}</>}
      {stage==='code'&&<><h1>Введите код</h1><p>Код из тестового канала действует пять минут.</p>
        <input aria-label="Код" inputMode="numeric" maxLength={6} value={code} onChange={e=>enter(e.target.value)}/>
        {action('Подтвердить',verify)}{action('Назад',async()=>{set(documentToSign.current?'consents':'login');documentToSign.current=null;})}</>}
      {stage==='birth'&&<><h1>Дата рождения</h1><input type="date" aria-label="Дата рождения" value={birth} onChange={e=>date(e.target.value)}/>
        <p>Часовой пояс — {zone.current}</p>{action('Подтвердить дату и пояс',async()=>{
          await api('PUT','/onboarding/birth',{birth,zone:zone.current,revision:revision.current});await resume();
        })}</>}
      {stage==='minor'&&<><h1>Доступ ограничен</h1><p>Внутренняя проверка доступна только для вымышленных взрослых профилей.</p></>}
      {stage==='consents'&&<><h1>{doc?.purpose==='health'?'Данные о здоровье':'Условия участия'}</h1>
        {doc?<><p>{doc.body}</p><small>Версия {doc.version}</small>
          {!phone&&<label>Тестовый телефон<input type="tel" onChange={e=>number(e.target.value)}/></label>}
          {action('Запросить код для подписи',()=>ask(doc))}</>:<p>Документы ещё не утверждены.</p>}</>}
      {stage==='plan'&&<><h1>{active?'Сегодня':'План на неделю'}</h1>
        {!active&&!proposal&&<><p>Можно начать с одной отметки в день. В течение недели отмечайте, когда нашли минуту прислушаться к себе.</p>
          {action('Составить неделю',async()=>{
            const view=await api('GET','/interview');
            display(await api('POST','/plan/proposals',{action:'checkIn',requestId:crypto.randomUUID(),baseVersion:null,profileRevision:view.revision}));
          })}</>}
        {proposal&&<><p>С {proposal.startsOn} по {proposal.endsOn}. Каждый день — короткая пауза для самонаблюдения.</p>
          {['accept','reject'].map(d=><div key={d}>{action(d==='accept'?'Принять неделю':'Отклонить',async()=>{
            const {baseVersion,revision,profileRevision}=proposal;
            display(await api('POST','/plan/proposals/'+proposal.id+'/decision',{decision:d,baseVersion,revision,profileRevision}));
          })}</div>)}</>}
        {active&&<><div className="beta-day"><strong>{checked?.count?'Пауза сделана':'Минута для себя'}</strong>
          <span>{plan.checks.filter(c=>c.count).length} из 7 дней</span></div>
          {pending?<><p role="status">Ждём связи. Пока не закрывайте вкладку.</p>{action('Повторить отправку',()=>sync(pending))}</>:
          habit&&action(checked?.count?'Снять отметку':'Отметить паузу',async()=>{
            const item={path:'/checks/'+habit,key:crypto.randomUUID(),body:{count:checked?.count?0:1,revision:checked?.revision||0,zone:zone.current,occurredAt:new Date().toISOString()}};
            enqueue(item);if(navigator.onLine)await sync(item);
          })}</>}
        {!pilot&&!pending&&action('Анализы',async()=>set('labs'))}
        {action('Мои ответы',async()=>set('interview'))}</>}
    </section>}

    </div>
  </main>;
}
