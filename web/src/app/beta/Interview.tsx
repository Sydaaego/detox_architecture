'use client';

import {useEffect, useRef, useState} from 'react';
import type {readCurrent} from '../../modules/interview';
import './interview.css';

type View = Awaited<ReturnType<typeof readCurrent>>;
type Fact = View['facts'][string];
type Option = [string, unknown, string?];
type Question = [number, string, string, string, Option[]];
type Props = {
  api:(method:string,path:string,body?:Record<string,unknown>)=>Promise<any>;
  onPlan:()=>void;
  pilot?:boolean;
};
const yesNo:Option[] = [['Нет',false],['Да',true]];
const baseQuestions: Question[] = [
  [1,'goal','Цель','С чего хочется начать?',[
    ['Найти время для себя',{category:'routine',text:'Найти время для себя'}],
    ['Чаще двигаться',{category:'move',text:'Чаще двигаться'}],
    ['Наладить режим питания',{category:'food',text:'Наладить режим питания'}]
  ]],
  [2,'urgent','Самочувствие сейчас','Есть ли сейчас сильная боль в груди, выраженная нехватка воздуха или отёк горла?',yesNo],
  [3,'exertionSymptoms','При нагрузке','Бывали ли в последнее время обморок, боль в груди, сильное головокружение или необычная одышка?',yesNo],
  [4,'condition','Ограничения','Есть ли заболевания или ограничения врача, которые важно учесть?',yesNo],
  [5,'medication','Лекарства','Принимаете ли сейчас лекарства, даже время от времени?',yesNo],
  [6,'injury','Движение','Мешают ли сейчас движениям боль, травма или восстановление после операции?',yesNo],
  [7,'pregnancy','Особые периоды','Актуальны ли беременность, восстановление после родов или кормление грудью?',[
    ['Нет',['none']],['Беременность',['pregnant']],['После родов',['postpartum']],
    ['Кормление грудью',['breastfeeding']],['После родов и кормление',['postpartum','breastfeeding']]
  ]],
  [7,'cycleImpact','Цикл','Бывают ли из-за цикла дни, когда хочется снизить нагрузку?',yesNo],
  [8,'foodAllergy','Аллергия','Есть ли пищевая аллергия или подозрение на неё?',yesNo],
  [8,'foodAllergyDetails','Детали аллергии','Какой пример описывает ограничение?',[
    ['Молоко, включая следы. Готовить отдельно',{ingredients:['Молоко'],traces:'avoid',preparation:['Раздельное приготовление']}],
    ['Орехи, условия пока неизвестны',{ingredients:['Орехи'],traces:'unresolved',preparation:[]}]
  ]],
  [8,'dietRestriction','Питание','Нужны ли ограничения в еде по состоянию здоровья?',yesNo],
  [9,'eatingConcern','Отношения с едой','Беспокоят ли строгие ограничения в еде, потеря контроля или желание компенсировать еду тренировкой?',yesNo],
  [10,'sex','Пол','Какой пол учитывать в этом примере?', [['Женский','female'],['Мужской','male'],['Другой','other']]],
  [10,'heightCm','Рост','Какой рост у героя примера?', [['170 см',170,'cm'],['182 см',182,'cm']]],
  [10,'weightKg','Вес','Какой вес указать в примере?', [['70 кг',70,'kg'],['82 кг',82,'kg']]],
  [11,'sleepHours','Сон','Сколько часов в сутки в среднем удавалось спать за последние семь дней?',[
    ['8 часов',8,'h'],['6 часов',6,'h'],['9 часов',9,'h']
  ]],
  [11,'fatigue','Восстановление','Как сегодня с силами?',[
    ['Хорошо отдохнулось','rested'],['Есть усталость','tired'],['Сил почти нет','exhausted']
  ]],
  [12,'activityDays','Дни активности','В скольких из последних семи дней было заметное движение, включая дорогу и работу?',[
    ['3 дня',3,'days'],['Каждый день',7,'days'],['Ни одного',0,'days']
  ]],
  [12,'activityMinutes','Время движения','Сколько минут движения набралось за всю неделю?',[
    ['45 минут',45,'min'],['120 минут',120,'min'],['210 минут',210,'min']
  ]],
  [12,'activityIntensity','Темп','Какой была нагрузка за эту неделю?',[
    ['Лёгкая','light'],['Умеренная','moderate'],['Высокая','vigorous'],['Разная','mixed']
  ]],
  [13,'availableDays','Удобные дни','В какие дни можно выделить время на движение?',[
    ['Во вторник и четверг',[2,4]],['В выходные',[6,7]],['Пока нет свободных дней',[]]
  ]],
  [13,'availableMinutes','Свободное время','Сколько времени есть за один раз с учётом подготовки?',[
    ['15 минут',15,'min'],['30 минут',30,'min'],['Пока нет времени',0,'min']
  ]]
];

const balance='Чередовать движение и отдых';
const pilotQuestions:Question[] = [
  ...baseQuestions.map(([step,key,title,prompt,options]):Question=>{
    if(key==='goal')return [step,key,title,prompt,[...options,[balance,{category:'balance',text:balance}]]];
    return [step,key,title,prompt,options];
  }),
  [14,'equipment','Инвентарь','Что есть под рукой?',[
    ['Без инвентаря',[]],['Стена',['wall']],['Устойчивый стул без колёс',['chair']],['Стена и стул',['wall','chair']]
  ]]
];

const statuses = {
  eligible:'Первичная проверка пройдена', clarify:'Нужно уточнение', review:'Нужна проверка ограничений',
  accessDenied:'Нет доступа', urgent:'Остановлено'
};
const answers = {
  declined:'Отказ от ответа', unknown:'Пока неизвестно', conflict:'Есть противоречие',
  notApplicable:'Не относится', notAsked:'На потом'
};
function label(q:Question,fact:Fact) {
  if (fact.state !== 'known') return answers[fact.state];
  const choice = q[4].find(([,v])=>JSON.stringify(v)===JSON.stringify(fact.value));
  if (choice) return choice[0];
  if (q[1]==='activityIntensity' && fact.value==='none') return 'Не было';
  if(q[1]==='availableDays'&&Array.isArray(fact.value))return fact.value.map(d=>['','Пн','Вт','Ср','Чт','Пт','Сб','Вс'][d]).join(', ');
  return [JSON.stringify(fact.value),ranges[q[1]]?.[3]??fact.unit].filter(Boolean).join(' ');
}

const ranges:Record<string,[number,number,string,string]>={
  heightCm:[50,250,'cm','см'],weightKg:[15,400,'kg','кг'],sleepHours:[0,24,'h','часов'],
  activityDays:[0,7,'days','дней'],activityMinutes:[1,10080,'min','минут'],availableMinutes:[0,1440,'min','минут']
};
function CustomAnswer({question,choose,days}:{question:Question,choose:(answer:Record<string,unknown>)=>void,days:unknown}){
  const key=question[1],range=ranges[key];
  const [picked,setPicked]=useState<number[]>([]);
  if(key==='availableDays')return <details className="iv-custom"><summary>Выбрать свои дни</summary>
    <div>{['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map((day,i)=>
      <button type="button" key={day} aria-pressed={picked.includes(i+1)} onClick={()=>setPicked(picked.includes(i+1)
        ?picked.filter(x=>x!==i+1):[...picked,i+1])}>{day}</button>)}</div>
    <button type="button" disabled={!picked.length} onClick={()=>choose({state:'known',value:[...picked].sort()})}>Сохранить дни</button></details>;
  if(!range)return null;
  const [min,limit,unit,label]=range;
  const max=key==='activityMinutes'&&typeof days==='number'?days*1440:limit;
  return <details className="iv-custom"><summary>Свой вариант</summary>
    <form onSubmit={event=>{event.preventDefault();const input=event.currentTarget.elements.namedItem('amount') as HTMLInputElement;
      if(input.validity.valid)choose({state:'known',value:input.valueAsNumber,unit});}}>
      <label>{question[2]}, {label}<input type="number" name="amount" required min={min} max={max}
        step={['heightCm','weightKg','sleepHours'].includes(key)?0.1:1}/></label>
      <button type="submit">Сохранить</button>
    </form></details>;
}

export default function Interview({api,onPlan,pilot=false}:Props) {
  const questions=pilot?pilotQuestions:baseQuestions;
  const [view,setView] = useState<View>();
  const [editing,setEditing] = useState<string>();
  const [summary,setSummary] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [danger,setDanger] = useState(false);
  const [last,setLast] = useState<string>();
  const heading = useRef<HTMLHeadingElement>(null);
  const perform = useRef(api);
  const sequence = useRef(0);
  useEffect(()=>{perform.current=api;},[api]);

  async function send(method:string, body?:Record<string,unknown>) {
    const request = ++sequence.current;
    setBusy(true);
    setError('');
    try {
      const current:View = await perform.current(method,method==='POST'?'/interview/confirm':'/interview',body);
      if (request!==sequence.current) return;
      setView(current);
      setEditing(undefined);
      setSummary(method==='POST' || !!editing || current.confirmed);
      setLast(method==='PATCH' ? question?.[1] : undefined);
    } catch (e) {
      if (request!==sequence.current) return;
      const status = (e as {status?:number})?.status;
      if (status===403 || status===401) {
        setView(undefined);
        setLast(undefined);
        setEditing(undefined);
        setDanger(false);
      }
      setError(status===409 ? 'Ответы изменились. Обновите сводку и проверьте её ещё раз.'
        : status===422 ? 'Эти ответы не согласуются. Проверьте предыдущий выбор.'
        : status===403 || status===401 ? (pilot?'Доступ закрыт. Войдите заново.':'Доступ закрыт. Войдите заново и проверьте согласия.')
        : 'Не удалось получить подтверждение от сервера. Проверьте соединение и обновите ответы.');
    } finally {if (request===sequence.current) setBusy(false);}
  }
  useEffect(()=>{void send('GET'); return ()=>{ sequence.current++; };},[]);
  const question = questions.find(([n,key])=>editing ? key===editing :
    n===Number(view?.step.slice(1)) && (!view?.facts[key] || view.facts[key].state==='notAsked') &&
    (key!=='foodAllergyDetails' || view?.facts.foodAllergy?.value===true));
  const review = summary || !question || (!!view?.confirmed && !editing);
  const previous = questions.find(q=>q[1]===last);
  const urgent = danger || view?.eligibility.movement==='urgent';
  useEffect(()=>{heading.current?.focus();},[view?.revision,review,view?.confirmed,editing,urgent]);

  function choose(answer:Record<string,unknown>) {
    if (!question || !view || busy) return;
    const key = question[1];
    if (key==='urgent' && answer.value===true) setDanger(true);
    const facts:Record<string,unknown> = {[key]:answer};
    if (key==='foodAllergy' && answer.value!==true && view.facts.foodAllergyDetails) {
      facts.foodAllergyDetails={state:'notAsked'};
    }
    if (key==='activityDays') {
      if (answer.value===0) {
        facts.activityMinutes={state:'known',value:0,unit:'min'};
        facts.activityIntensity={state:'known',value:'none'};
      } else if (view.facts.activityDays?.value===0) {
        facts.activityMinutes={state:'notAsked'};
        facts.activityIntensity={state:'notAsked'};
      }
    }
    void send('PATCH',{revision:view.revision,facts});
  }
  const eligible = view?.eligibility.movement==='eligible' && view.eligibility.nutrition==='eligible' && !view.unresolved.length;
  return <section className={pilot?"beta-interview stack interview":"beta-interview"} data-revision={view?.revision} aria-busy={busy}>
    <h1 className={pilot?"view-title":undefined} tabIndex={-1} ref={heading}>{urgent?'Анкета остановлена':!view?'Знакомство':review?
      view.confirmed?'Профиль подтверждён':'Проверьте ответы':'Знакомство'}</h1>
    <p className="iv-note">Пробный профиль. Выбирайте ответы за вымышленного участника.</p>
    {error && <div role="alert" className="iv-error">{error}
      <button disabled={busy} onClick={()=>void send('GET')}>Обновить ответы</button></div>}
    {!view && !error && <p role="status">Загружаем ответы…</p>}
    {urgent ? <div role="alert" className="iv-sheet">
      Срочная помощь доступна независимо от анкеты. Если опасность реальна, обратитесь в местную экстренную службу.
    </div> : view && <fieldset className={pilot?"iv-sheet card stack interview-thread":"iv-sheet"} disabled={busy}>
      {!review && question ? <>
        {!editing && previous && view.facts[previous[1]] &&
          <div className="iv-history interview-turn"><p className="interview-bubble">{previous[3]}</p><strong className="interview-bubble user">{label(previous,view.facts[previous[1]]!)}</strong></div>}
        <div className="interview-turn"><p className="step iv-step">{editing?'Изменение ответа':'Шаг '+question[0]+' из 14'}</p>
        <h2 className="interview-bubble" id="interview-question" aria-live="polite">{question[3]}</h2></div>
        <div className="iv-choices choice-list interview-choices" role="group" aria-labelledby="interview-question">
          {question[4].map(([title,value,unit])=><button className="button secondary" key={title}
            aria-pressed={editing?labelIfAnswered(view,question)===title:undefined}
            onClick={()=>choose({state:'known',value,...(unit?{unit}:{})})}>{title}</button>)}
          {['pregnancy','cycleImpact'].includes(question[1]) &&
            <button className="button secondary" onClick={()=>choose({state:'notApplicable'})}>Не относится</button>}
        </div>
        {pilot&&<CustomAnswer key={question[1]} question={question} choose={choose} days={view.facts.activityDays?.value}/>}
        <div className="iv-tools">
          <button onClick={()=>choose({state:'unknown'})}>Не знаю</button>
          <button onClick={()=>choose({state:'declined'})}>Не хочу отвечать</button>
        </div>
        {view.revision>0 && <button className="iv-link" onClick={()=>{setEditing(undefined);setSummary(true);}}>
          {editing?'Отменить правку':'Посмотреть ответы'}</button>}
      </> : <>
        <div className="iv-state" role="status">
          <p>Движение <strong>{statuses[view.eligibility.movement]}</strong></p>
          <p>Питание <strong>{statuses[view.eligibility.nutrition]}</strong></p>
        </div>
        {!!view.unresolved.length && <p className="iv-note">Ранее отмечено ограничение по теме «{view.unresolved.map(key=>questions.find(q=>q[1]===key)?.[2]||'Самочувствие').join('», «')}». Изменение ответа не снимает ранее отмеченное ограничение. Тренер не может выдать медицинский допуск. В учебной версии такая проверка недоступна. Чат и файлы остаются доступны.</p>}
        {view.confirmed && eligible && <button className="iv-primary" onClick={onPlan}>Перейти к плану</button>}
        <ul>{questions.map(q=>{
          const fact=view.facts[q[1]];
          if (!fact || fact.state==='notAsked') return null;
          if (pilot && view.facts.activityDays?.value===0 && ['activityMinutes','activityIntensity'].includes(q[1])) {
            return <li key={q[1]}><span>{q[2]}<strong>{q[1]==='activityMinutes'?'0 минут':'Нет нагрузки'}</strong></span></li>;
          }
          return <li key={q[1]}><span>{q[2]}<strong>{label(q,fact)}</strong></span>
            <button aria-label={'Изменить ответ — '+q[2]} onClick={()=>{setEditing(q[1]);setSummary(false);}}>Изменить</button>
          </li>;
        })}</ul>
        {question && !view.confirmed && <button className="iv-primary" onClick={()=>setSummary(false)}>Продолжить анкету</button>}
        {!view.confirmed && !question && <button className="iv-primary" disabled={!!error}
          onClick={()=>void send('POST',{revision:view.revision,summaryToken:view.summaryToken})}>Подтвердить профиль</button>}
      </>}
    </fieldset>}
  </section>;
}

function labelIfAnswered(view:View,q:Question) {
  const fact=view.facts[q[1]];
  return fact ? label(q,fact) : undefined;
}
