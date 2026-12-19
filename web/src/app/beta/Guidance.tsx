'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import type {Guidance as GuidanceResult} from '../../modules/knowledge';

const styles={choice:'Дать выбор',steps:'По шагам',why:'Объяснить зачем'};
const stressLevels={usual:'Обычный',high:'Высокий'};
const weekdays=['','Пн','Вт','Ср','Чт','Пт','Сб','Вс'];
type Preferences={style:keyof typeof styles,stress:keyof typeof stressLevels};
type Sample=Preferences & GuidanceResult;
type Props={weekday?:number,api:(method:string,path:string,body?:Record<string,unknown>)=>Promise<Sample>};

export default function Guidance({api,weekday}:Props){
  const [sample,display]=useState<Sample>();
  const [draft,edit]=useState<Preferences>();
  const [busy,wait]=useState(true);
  const [error,warn]=useState('');
  const [saved,confirm]=useState(false);
  const sequence=useRef(0);
  const request=useCallback(async(preferences?:Preferences)=>{
    const id=++sequence.current;
    wait(true);warn('');confirm(false);
    try{
      const data=await api(preferences?'PUT':'GET','/guidance',preferences);
      if(sequence.current!==id)return;
      display(data);edit({style:data.style,stress:data.stress});confirm(!!preferences);
    }catch(e){
      if(sequence.current!==id)return;
      const status=(e as {status?:number}).status;
      warn(status===403||status===409
        ?'Откройте «Мои ответы» и проверьте анкету.'
        :preferences?'Не удалось подтвердить выбор. Проверьте связь и сохраните ещё раз.'
        :'Не удалось получить пример. Проверьте соединение и попробуйте снова.');
    }finally{
      if(sequence.current===id)wait(false);
    }
  },[api]);
  useEffect(()=>{void request();return ()=>{sequence.current++;};},[request]);

  function select(next:Preferences){
    confirm(false);warn('');edit(next);
  }
  const dirty=sample?.style!==draft?.style||sample?.stress!==draft?.stress;
  return <section className="beta-card pilot-guidance" aria-busy={busy} aria-labelledby="guidance-heading">
    <h2 id="guidance-heading">{sample?.title??"Подбор по анкете"}</h2>
    {!sample&&busy&&<p role="status">Подбираем пример по анкете…</p>}
    {draft&&<form onSubmit={event=>{event.preventDefault();if(!busy&&dirty)void request(draft);}}>
      <fieldset disabled={busy}>
        <legend>Как лучше подсказать?</legend>
        <div className="pilot-options">{(Object.keys(styles) as (keyof typeof styles)[]).map(style=>
          <label key={style}><input type="radio" name="style" value={style} checked={draft.style===style}
            onChange={()=>select({...draft,style})}/>{styles[style]}</label>)}</div>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Уровень стресса в примере</legend>
        <div className="pilot-options">{(Object.keys(stressLevels) as (keyof typeof stressLevels)[]).map(stress=>
          <label key={stress}><input type="radio" name="stress" value={stress} checked={draft.stress===stress}
            onChange={()=>select({...draft,stress})}/>{stressLevels[stress]}</label>)}</div>
      </fieldset>
      {dirty&&<button type="submit" disabled={busy}>{busy?'Сохраняем…':'Сохранить выбор'}</button>}
    </form>}
    {error&&<p role="alert">{error}</p>}
    {error&&!sample&&<button type="button" onClick={()=>void request()}>Попробовать снова</button>}
    <div role="status">{saved&&<p className="pilot-confirmation">Выбор сохранён</p>}</div>
    {sample&&!dirty&&!error&&<div className="pilot-result">
      <h3>{sample.status==='sample'&&weekday?(sample.days.includes(weekday)?'На выбранный день · выберите одно движение':'В этот день по плану пауза. Варианты на дни движения') : null}</h3>
      <p>{sample.reason}</p>
      {sample.status==='sample'&&<>
        {sample.days.length>0&&<p className="pilot-days">{sample.days.map(day=>weekdays[day]).join(', ')}</p>}
        {sample.load&&<p>{sample.load}</p>}
        {sample.exercises.map(exercise=><details key={exercise.id}>
          <summary>{exercise.name}</summary>
          <p>{exercise.technique}</p>
        </details>)}
      </>}
      {sample.support&&<p className="pilot-support">{sample.support}</p>}
    </div>}
  </section>;
}
