'use client';
import {useEffect,useState} from 'react';

const titles = {
  pending:'Проверяем связь…',
  ready:'Связь установлена',
  offline:'Нет связи с сервером',
  unavailable:'Сервис временно недоступен'
};
type State=keyof typeof titles;

export default function Connection(){
  const [state,setState]=useState<State>('pending');
  const [run,setRun]=useState(0);
  useEffect(()=>{
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(()=>console.warn('Offline page unavailable'));
    }
    function refresh(){setRun(n=>n+1);}
    window.addEventListener('online',refresh);
    window.addEventListener('offline',refresh);
    return ()=>{
      window.removeEventListener('online',refresh);
      window.removeEventListener('offline',refresh);
    };
  },[]);
  useEffect(()=>{
    const controller=new AbortController();
    setState('pending');
    fetch('/api/ready',{cache:'no-store',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(4500)])})
      .then(async response=>{
        const ready=response.ok && (await response.json()).status==='ready';
        if(!controller.signal.aborted) setState(ready?'ready':'unavailable');
      })
      .catch(()=>{if(!controller.signal.aborted) setState('offline');});
    return ()=>controller.abort();
  },[run]);
  return <main className="min-h-svh grid place-content-center px-6 text-center">
    <div className="brand">Хилинг</div>
    <div role="status" aria-live="polite">
      <h1>{titles[state]}</h1>
      <p>{state==='ready'?'Сервер и база данных отвечают.':
        state==='offline'?'Проверьте интернет и попробуйте ещё раз.':
        state==='unavailable'?'Повторите проверку чуть позже.':'Связываемся с сервером и базой данных.'}</p>
    </div>
    <button type="button" disabled={state==='pending'} onClick={()=>setRun(n=>n+1)}>
      {state==='ready'?'Проверить ещё раз':'Повторить проверку'}
    </button>
  </main>;
}
