'use client';
import {useEffect,useState} from 'react';

const labels={label:'Показатель',value:'Значение со знаком',unit:'Единица',method:'Метод',reference:'Интервал с бланка'};
const initial={label:'',value:'',unit:'',method:'',reference:''};
const states={confirmed:'Строка подтверждена',review:'Сверьте строку с бланком',unmapped:'Показателя нет в справочнике',ambiguous:'Название неоднозначно',unitConflict:'Проверьте единицу на бланке',unclear:'Уточните значение и остальные поля'};
type Line={revision:number,status:keyof typeof states,fields:typeof initial};
type Props={pilot?:boolean,back:()=>void,api:(m:string,p:string,b?:Record<string,unknown>|File)=>Promise<any>};
export default function Labs(props:Props){
  return props.pilot?<PilotLabs {...props}/>:<ReviewLabs {...props}/>;
}
function ReviewLabs({back,api}:Props){
  const [id,select]=useState('');
  const [lineNo,choose]=useState(1);
  const [line,save]=useState<Line>();
  const [fields,edit]=useState(initial);
  const [busy,wait]=useState(false);
  const [info,tell]=useState('');
  async function run(action:()=>Promise<void>){
    wait(true);tell('');
    try{await action();}
    catch(e){
      const code=(e as {status:number}).status;
      tell(code===415?'Нужен читаемый PDF, JPEG или PNG.':code===413?'Файл больше 10 МБ.':
        code===409?'Строка уже менялась. Откройте её заново.':code===422?'Проверьте поля и номер строки.':'Не удалось сохранить. Повторите попытку.');
    }finally{wait(false);}
  }
  async function read(uploadId:string,n:number){
    try{
      const data=await api('GET','/labs/uploads/'+uploadId+'/lines/'+n);
      save(data);edit(data.fields);
    }catch(e){if((e as {status:number}).status!==404)throw e;save(undefined);edit(initial);}
    select(uploadId);choose(n);
  }
  async function submit(){
    const body={uploadId:id,lineNo,fields};
    const data=await api('POST',line?'/labs/confirm':'/labs/manual',
      line?{...body,checked:true,revision:line.revision}:body);
    save(data);edit(data.fields);
  }
  return <section className="beta-card">
    <button className="beta-back" onClick={back}>Вернуться в план</button>
    <h1>Анализы</h1>
    <p>Запись в лабораторию самостоятельная. Загрузите учебный бланк без личных данных. Распознавание отключено.</p>
    <fieldset disabled={busy}>
      <label>PDF, JPEG или PNG до 10 МБ
        <input type="file" accept="image/png,image/jpeg,application/pdf" onChange={event=>{
          const file=event.target.files?.[0];event.target.value='';
          if(!file)return;
          select('');save(undefined);edit(initial);
          void run(async()=>{
            const data=await api('POST','/labs/uploads',file);
            await read(data.uploadId,1);
            tell(data.duplicate?'Этот файл уже загружен. Открыта первая строка.':'Файл загружен. Перенесите строку вручную.');
          });
        }}/>
      </label>
      <p role="status">{busy?'Проверяем…':info}</p>
      {id&&<>
        <h2>Строка {lineNo}</h2>
        {Object.entries(labels).map(([k,label])=><label key={k}>{label}
          <input value={fields[k as keyof typeof initial]} maxLength={256} autoComplete="off"
            onChange={e=>edit({...fields,[k]:e.target.value})}/>
        </label>)}
        {line&&<p role="status">{states[line.status]} · Версия {line.revision}</p>}
        <button disabled={Object.values(fields).some(x=>!x.trim())} onClick={()=>void run(submit)}>
          {line?'Подтвердить по бланку':'Сверить строку'}
        </button>
        {line&&<button onClick={()=>void run(()=>read(id,lineNo+1))}>Следующая строка</button>}
        {lineNo>1&&<button onClick={()=>void run(()=>read(id,lineNo-1))}>Предыдущая строка</button>}
      </>}
    </fieldset>
  </section>;
}

type LabFile={id:string,mime:string,size:number,createdAt:string};
const path='/labs/uploads';
const format=(mime:string)=>mime==='application/pdf'?'PDF':mime==='image/png'?'PNG':'JPEG';
const timestamp=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'});
function PilotLabs({back,api}:Props){
  const [files,display]=useState<LabFile[]>([]);
  const [ready,setReady]=useState(false);
  const [busy,wait]=useState(true);
  const [info,tell]=useState('');
  const [error,warn]=useState('');
  const [target,select]=useState('');
  const [upload,choose]=useState<File>();
  async function run(method:string,id='',file?:File,signal?:AbortSignal){
    wait(true);warn('');tell('');
    try{
      const data=await api(method,path+(id?'/'+id:''),file??(method==='DELETE'?{}:undefined));
      if(signal?.aborted)return;
      display(data.files);setReady(true);select('');choose(undefined);
      if(method==='POST')tell(data.duplicate?'Этот файл уже загружен.':'Файл сохранён.');
      if(method==='DELETE')tell('Файл удалён из списка и хранилища.');
    }catch(e){
      if(signal?.aborted)return;
      const code=(e as {status:number}).status;
      warn(code===413?'Файл больше 10 МБ.':code===415?'Нужен читаемый PDF, JPEG или PNG без пароля и интерактивных элементов.':
        code===409?'Уже сохранено пять файлов. Удалите один, чтобы добавить новый.':
        code===404?'Файл больше недоступен. Обновите список.':'Не удалось подтвердить результат. Проверьте соединение и обновите список.');
    }finally{if(!signal?.aborted)wait(false);}
  }
  useEffect(()=>{
    const controller=new AbortController();
    void run('GET','',undefined,controller.signal);
    return ()=>controller.abort();
  },[api]);
  return <div className="member-labs" aria-busy={busy}>
    <link rel="stylesheet" href="/member/labs.css"/>
    <header>
      <div className="top">
        <a className="wordmark" href="/member/first-day/index.html#today">
          <img className="brand-mark" src="/member/logo-mark.webp" alt="" width="40" height="19"/>Хилинг
        </a>
        <a className="btn" href="/member/first-day/index.html#assistant">Ассистент</a>
      </div>
      <div className="lab-context"><button className="lab-return" type="button" onClick={back}>Назад</button></div>
    </header>
    <main className="wrap page">
    <section className="intro"><h1>Загрузить результат</h1></section>
    <fieldset className="picker" disabled={busy}>
      {ready&&files.length<5&&<section className="card picker" aria-labelledby="file-heading">
        <h2 id="file-heading">Добавьте бланк</h2>
        <label className="file-control">
          <span className="mini-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"/></svg></span>
          <strong>Фото или PDF</strong>
          <input type="file" aria-label="Фото или PDF" accept="image/png,image/jpeg,application/pdf" onChange={event=>{
            const file=event.target.files?.[0];event.target.value='';
            select('');tell('');warn('');choose(file);
          }}/>
          <span className="small">JPG, PNG или PDF до 10 МБ</span>
        </label>
        {upload&&<div className="picker">
          <p>Выбран {format(upload.type)}, {Math.ceil(upload.size/1024)} КБ</p>
          <div className="actions">
            <button type="button" className="btn primary" onClick={()=>void run('POST','',upload)}>Сохранить файл</button>
            <button type="button" className="btn" onClick={()=>choose(undefined)}>Отмена</button>
          </div>
        </div>}
      </section>}
      <p className="note">Загружайте учебные файлы или удалите из бланка все личные сведения. Ассистент не получает файлы.</p>
      {error&&<div role="alert" className="notice" data-state="error">{error}<button className="btn" type="button" onClick={()=>void run('GET')}>Обновить список</button></div>}
      <div role="status">{busy?'Проверяем файлы…':info}</div>
      {ready&&<h2>Сохранено {files.length} из 5</h2>}
      {files.map((file,i)=>{
        const title=format(file.mime)+' · '+timestamp.format(new Date(file.createdAt))+' · '+Math.ceil(file.size/1024)+' КБ';
        return <article className="card picker" key={file.id}>
          <strong>{title}</strong>
          <a className="btn" href={'/api/v1'+path+'/'+file.id} download aria-label={'Скачать файл '+(i+1)}>Скачать</a>
          {target===file.id?<div>
            <p>Удалить файл из хранилища? В приложении его восстановить не получится.</p>
            <button className="btn" type="button" onClick={()=>void run('DELETE',file.id)}>Подтвердить удаление</button>
            <button className="btn" type="button" onClick={()=>select('')}>Оставить</button>
          </div>:<button className="btn" type="button" style={{background:'#fff1ed',color:'#912419'}}
            onClick={()=>{choose(undefined);select(file.id);tell('');warn('');}}>Удалить</button>}
        </article>;
      })}
    </fieldset>
    </main>
  </div>;
}
