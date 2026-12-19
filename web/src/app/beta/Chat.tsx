'use client';

import {useCallback,useEffect,useRef,useState} from 'react';

type Conversation = {
  name:string;
  available:boolean;
  messages:{role:'user'|'assistant',content:string}[];
};
type Props = {
  api:(method:string,path:string,body?:Record<string,unknown>)=>Promise<Conversation>;
  visible:boolean;goal?:string;mark?:React.ReactNode;
  back:()=>void;
};

function failure(status:number|undefined) {
  switch(status){
    case 403:return 'Доступ к чату закрыт. Проверьте срок приглашения.';
    case 409:return 'Сообщение уже обрабатывается. Обновите переписку через минуту.';
    case 422:return 'Уберите имена, контакты и личные данные. Оставьте только вопрос о привычках.';
    case 429:return 'Достигнут лимит запросов. Попробуйте позже.';
    case 502:
    case 503:return 'Ассистент временно недоступен. Попробуйте позже.';
    default:return 'Связь прервалась. Обновите переписку, прежде чем отправлять повторно.';
  }
}

export default function Chat({api,visible,back,goal,mark}:Props){
  const [chat,setChat]=useState<Conversation>();
  const [draft,setDraft]=useState('');
  const [busy,setBusy]=useState<'load'|'send'>();
  const [error,setError]=useState('');
  const inFlight=useRef(false);
  const history=useRef<HTMLDivElement>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  const composer=useRef<HTMLTextAreaElement>(null);

  const request=useCallback(async(message?:string)=>{
    if(inFlight.current)return;
    inFlight.current=true;
    setBusy(message?'send':'load');
    setError('');
    try{
      const data=await api(message?'POST':'GET','/chat',message?{message}:undefined);
      setChat(data);
      if(message)setDraft('');
    }catch(e){
      setError(failure((e as {status?:number}).status));
    }finally{
      inFlight.current=false;
      setBusy(undefined);
      if(message)composer.current?.focus({preventScroll:true});
    }
  },[api]);

  useEffect(()=>{
    if(visible){heading.current?.focus({preventScroll:true});void request();}
  },[visible,request]);
  useEffect(()=>{
    if(history.current)history.current.scrollTop=history.current.scrollHeight;
  },[chat,visible]);

  if(!visible)return null;
  const message=draft.trim();
  const length=Array.from(draft).length;
  const canSend=!!chat?.available&&!busy&&!!message&&length<=1000;
  return <section className="beta-card pilot-chat" aria-labelledby="chat-title">
    <button className="beta-back" type="button" onClick={back}>Назад</button>
    <h1 id="chat-title" tabIndex={-1} ref={heading}>Ассистент</h1>
    <p id="chat-warning">ИИ помогает с привычками и не заменяет врача. Через Polza отправляются ваш вопрос и до трёх последних пар сообщений.
      Не указывайте имена, результаты анализов и личные данные.</p>
    {mark&&<div className="chat-action">Сегодня {mark}</div>}
    {chat&&<>
      {chat.messages.length?<div className="pilot-history" ref={history} role="log" tabIndex={0} aria-label="Переписка">
        {chat.messages.map(({role,content},index)=><div key={index} data-author={role}>
          <strong>{role==='user'?'Вы':'Ассистент'}</strong>
          <p>{content}</p>
        </div>)}
      </div>:<p className="pilot-greeting">{chat.name?chat.name+', с':'С'} какой привычки хочется начать?</p>}
      {!chat.available&&<p role="status">Ассистент пока не подключён. Отправка недоступна.</p>}
    </>}
    {busy&&<p role="status">{busy==='send'?'Ждём ответ…':'Обновляем переписку…'}</p>}
    {error&&<p role="alert">{error}</p>}
    {!busy&&(error||chat&&!chat.available)&&<button type="button" onClick={()=>void request()}>Обновить переписку</button>}
    {chat?.available&&<form onSubmit={event=>{event.preventDefault();if(canSend)void request(message);}}>
      {goal&&!draft&&<button type="button" className="beta-back" onClick={()=>{setDraft('Моя цель — '+(goal==='move'?'чаще двигаться':goal==='food'?'наладить режим питания':goal==='balance'?'чередовать движение и отдых':'находить время для себя')+'. Какой первый шаг можно попробовать сегодня?');composer.current?.focus()}}>Вставить вопрос о моей цели</button>}
      <label htmlFor="chat-text">Сообщение</label>
      <textarea id="chat-text" rows={3} ref={composer} value={draft} readOnly={busy==='send'}
        aria-describedby="chat-warning chat-count" aria-invalid={length>1000}
        onChange={event=>setDraft(event.target.value)} onKeyDown={event=>{
          if(event.key==='Enter'&&!event.shiftKey&&!event.nativeEvent.isComposing&&
             (event.ctrlKey||event.metaKey||window.matchMedia('(pointer:fine)').matches)){
            event.preventDefault();
            if(canSend)void request(message);
          }
        }}/>
      <div className="pilot-compose">
        <small id="chat-count">{length} из 1000</small>
        <button type="submit" disabled={!canSend}>Отправить</button>
      </div>
    </form>}
  </section>;
}
