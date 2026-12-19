'use client';

import {useState, type FormEvent} from 'react';

type Props = {
  invited:boolean;
  signIn:(email:string,password:string,name?:string)=>Promise<void>;
};

function failure(status:number|undefined,register:boolean) {
  switch(status) {
    case 401:
    case 403: return register
      ? 'Проверьте приглашение. Если уже создали аккаунт, войдите с паролем.'
      : 'Проверьте почту и пароль. Если данные верны, уточните срок доступа у организатора.';
    case 409: return 'Вы уже вошли на трёх устройствах. Выйдите на одном из них и попробуйте снова.';
    case 422: return register?'Проверьте имя, почту и пароль. Для регистрации откройте ссылку из приглашения.':'Проверьте адрес почты и пароль.';
    case 429: return 'Слишком много попыток. Попробуйте через пять минут.';
    default: return 'Не удалось связаться с сервером. Проверьте соединение и попробуйте снова.';
  }
}

export default function Password({invited,signIn}:Props) {
  const [register,setRegister]=useState(invited);
  const [error,setError]=useState('');
  const [waiting,setWaiting]=useState(false);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(waiting)return;
    const form=new FormData(event.currentTarget);
    const name=String(form.get('name')??'').trim();
    if(register&&(!name||Array.from(name).length>40||/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(name))){
      setError('Введите имя или псевдоним от 1 до 40 символов.');
      return;
    }
    const email=String(form.get('email')).trim();
    const password=String(form.get('password'));
    const length=Array.from(password).length;
    if(length<15||length>128||!password.trim()){
      setError('Введите от 15 до 128 символов. Пароль не может состоять только из пробелов.');
      return;
    }
    setWaiting(true);setError('');
    try{await signIn(email,password,register?name:undefined);}
    catch(e){setError(failure((e as {status?:number}).status,register));}
    finally{setWaiting(false);}
  }
  return <form className="pilot-login form stack" method="post" onSubmit={submit} aria-busy={waiting}>
    <h1 className="view-title" id="access-title">{register?'Создать профиль':'Войти в Хилинг'}</h1>
    <p>{register?'Сохраните почту и пароль для повторного входа. Для проверки используйте вымышленные данные.'
      :'Используйте почту и пароль, которые выбрали при первом входе.'}</p>
    {register&&<label className="field">Имя или псевдоним
      <input type="text" name="name" required autoComplete="off" aria-describedby="alias-hint" readOnly={waiting}/>
    </label>}
    {register&&<small className="hint" id="alias-hint">До 40 символов. Можно использовать вымышленное имя.</small>}
    <label className="field">Электронная почта
      <input type="email" name="email" required autoComplete="username" autoCapitalize="none"
        spellCheck={false} maxLength={254} readOnly={waiting} placeholder="name@example.org"/>
    </label>
    <label className="field">Пароль
      <input key={String(register)} type="password" name="password" required readOnly={waiting}
        autoComplete={register?'new-password':'current-password'} aria-describedby="password-length"/>
    </label>
    <small className="hint" id="password-length">От 15 до 128 символов</small>
    {error&&<p role="alert" className="error">{error}</p>}
    <div className="actions"><button className="button primary" disabled={waiting} type="submit">{waiting?'Проверяем…':register?'Создать аккаунт':'Войти'}</button>
    {invited&&<button className="button secondary" type="button" disabled={waiting} onClick={()=>{setError('');setRegister(!register);}}>
      {register?'Уже есть аккаунт':'Создать аккаунт по приглашению'}
    </button>}</div>
  </form>;
}
