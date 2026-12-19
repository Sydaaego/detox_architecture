// Run on the owner's Mac. Private invitation files must never go in the public build.
import {readFileSync,writeFileSync,mkdirSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
process.umask(0o077);
const source=process.argv[2];
const out='web/test-results/pilot';
mkdirSync(out,{mode:0o700,recursive:true});
if(!lstatSync(out).isDirectory()||(lstatSync(out).mode & 0o077))throw Error('Use a private directory');
const base='https://129.101.114.225/beta';
const links=Array.from({length:5},(_,i)=>{
  const raw=readFileSync(join(source,'seat-'+(i+1)+'.html'),'utf8');
  const link=raw.match(/href="([^"]+)"/)?.[1];
  if(!link?.startsWith(base+'#invite=')||!/^[a-zA-Z0-9_-]{43}$/.test(link.slice((base+'#invite=').length)))throw Error('Invalid link');
  return link;
});
if(new Set(links).size!==5)throw Error('Duplicate links');
const sheet=`<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Хилинг · Пять приглашений</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;background:radial-gradient(ellipse at 0 0,#bbebcf,transparent 58%),radial-gradient(ellipse at 100% 0,#ffdabb,transparent 56%),#fff6ea;color:#10271d;font:16px/1.45 system-ui,sans-serif}
main{width:min(100%,740px);padding:36px 16px;margin:auto}h1{font-size:clamp(34px,6vw,50px);margin:10px 0;letter-spacing:-.05em;line-height:1.04}
p{margin:8px 0 20px}strong{font-size:20px;letter-spacing:-.04em}article{display:flex;align-items:center;gap:14px;background:#fffdf9;border:1px solid white;padding:14px 18px;margin:10px 0;border-radius:22px;flex-wrap:wrap}
label{flex:1;min-width:145px;font-weight:700}input{display:block;width:100%;margin-top:5px;border:none;background:none;color:#40584b;font:14px system-ui}
button{border:none;background:#006740;color:white;border-radius:24px;padding:13px 18px;cursor:pointer;font-weight:700;font-size:15px}
button:focus-visible,input:focus-visible{outline:3px solid #096;outline-offset:3px}aside{background:#12352a;color:white;padding:18px;border-radius:20px;margin-top:18px}aside p{margin:6px 0}#state{min-height:24px;color:#005638;font-weight:650}small{display:block;margin:14px 0;color:#415549}
</style></head><body><main>
<strong>Хилинг</strong><h1>Пять приглашений</h1>
<p>Эта страница только для вас. Скопируйте каждому человеку отдельную ссылку. Не отправляйте весь файл или снимок экрана.</p>
<div id="state" role="status">Каждое приглашение сработает один раз.</div>
${links.map((link,i)=>`<article><label>Участник ${i+1}<input readonly value="${link}" aria-label="Ссылка ${i+1}"></label><button>Скопировать ссылку</button></article>`).join('')}
<aside><strong>Как объяснить участникам</strong><p>Открой личную ссылку, выбери имя или псевдоним, почту и пароль от 15 символов. Почту подтверждать не нужно. Сохрани данные для входа. На проверку есть семь суток с регистрации.</p>
<p>Пройди анкету на вымышленном примере, прими неделю и поставь отметку. Можно написать ассистенту и попробовать загрузку тестового PDF или фото без личных данных. Сообщения обрабатываются через Polza. Файлы хранятся отдельно.</p></aside>
<small>Повторный вход — ${base}. Страница не отслеживает регистрацию. Подпись «Скопировано» означает только копирование ссылки.</small>
<script>
document.querySelectorAll('article').forEach((row,i)=>{
  const button=row.querySelector('button'),input=row.querySelector('input');
  input.onclick=()=>input.select();
  button.onclick=async()=>{
    let copied=false;
    try{await navigator.clipboard.writeText(input.value);copied=true}catch{input.focus();input.select();copied=document.execCommand('copy')}
    if(copied)button.textContent='Скопировано';
    document.querySelector('#state').textContent=copied?'Ссылка для участника '+(i+1)+' скопирована.':'Скопируйте выделенную ссылку вручную.';
  };
});
</script></main></body></html>`;
writeFileSync(join(out,'invites.html'),sheet,{mode:0o600,flag:'wx'});
console.log('Prepared 5 unique private invitations');
