import {PDFDocument} from 'pdf-lib';
import {createJiti} from 'jiti';
import {createServer,request} from 'node:http';
import {mkdtemp,cp,mkdir,writeFile,rename,unlink} from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync,spawn} from 'node:child_process';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import {Client} from 'pg';
import {chromium} from '@playwright/test';
import {administer} from '../scripts/beta.mjs';

const load=createJiti(import.meta.url);
const {api}=await load.import('../src/server/api.ts');
const {Privacy}=await load.import('../src/server/privacy/index.ts');
const {connections,hash}=await load.import('../src/modules/identity/access.ts');
async function port(){
  const s=createServer().listen(0,'127.0.0.1');await once(s,'listening');
  const n=s.address().port;await new Promise(r=>s.close(r));return n;
}
const dir=await mkdtemp(join(tmpdir(),'hiling-beta-'));
const password=randomBytes(24).toString('hex');
const pgPort=await port();
const pg=new EmbeddedPostgres({databaseDir:dir,port:pgPort,user:'postgres',password,persistent:false,
  authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1','-k',dir],onLog:()=>{}});
let next,browser,server,db,page,started=false;
const manual=process.argv.includes('--preview');
const panel='test-results/beta/open-local.html';
const evidence='test-results/beta';
await mkdir(evidence,{recursive:true});
try{
  await pg.initialise();await pg.start();started=true;
  const pgURL='postgresql://postgres:'+password+'@127.0.0.1:'+pgPort+'/postgres';
  execFileSync('node_modules/.bin/prisma',['migrate','deploy'],{env:{...process.env,DATABASE_URL:pgURL}});
  db=new Client({connectionString:pgURL});await db.connect();
  const pass=randomBytes(24).toString('hex');
  await db.query("CREATE ROLE hiling_web LOGIN PASSWORD '"+pass+"'");
  await db.query(readFileSync('../deploy/grants.sql','utf8'));
  process.env.DATABASE_URL='postgresql://hiling_web:'+pass+'@127.0.0.1:'+pgPort+'/postgres';
  for(const [purpose,body] of [['terms','Вымышленный участник проверяет вход и восстановление доступа.'],['health','Тестовая анкета содержит только вымышленные ответы. Данные удалятся при остановке теста.']]){
    await db.query("INSERT INTO identity.documents(purpose,body,version,digest) VALUES ($1,$2,'test-1',$3)",[purpose,body,hash(body)]);
  }
  const invite=await administer(db,'issue');
  const nextPort=await port(),origin='http://127.0.0.1:'+await port();
  await cp('public','.next/standalone/public',{recursive:true});
  await cp('.next/static','.next/standalone/.next/static',{recursive:true});
  next=spawn(process.execPath,['.next/standalone/server.js'],{env:{...process.env,PORT:String(nextPort),HOSTNAME:'127.0.0.1',HILING_BUILD:'beta-browser',HILING_ORIGIN:origin},stdio:'inherit'});
  const root='http://127.0.0.1:'+nextPort;
  for(let i=0;i<80;i++){
    if(await fetch(root+'/api/ready').then(r=>r.ok).catch(()=>false))break;
    await delay(100);
  }
  assert.equal((await fetch(root+'/api/ready')).status,200);
  assert.equal((await (await fetch(root+'/api/v1/auth/flow')).json()).available,false);
  assert.equal((await fetch(root+'/api/v1/plan')).status,401);
  const localKeys=new Map();
  const privacy=new Privacy({keyId:'fixture',indexes:[{version:'test',key:randomBytes(32)}],kms:{
    async generate(keyId,ctx){
      const key=randomBytes(32), ciphertext=randomBytes(32).toString('base64');
      localKeys.set(ciphertext,{key:Buffer.from(key),ctx});
      return {key,wrapped:{keyId,versionId:'v1',ciphertext}};
    },
    async decrypt({ciphertext},ctx){
      const k=localKeys.get(ciphertext);assert(k.ctx.equals(ctx));return Buffer.from(k.key);
    }
  }});
  let code,deliveries=0;
  const phone='+12025550123';
  const reviewKey=randomBytes(32).toString('hex');
  const example=await PDFDocument.create();
  example.addPage().drawText('Synthetic Marker   < 12,7 mg/L   M1   0,5-14,0');
  const sample=Buffer.from(await example.save());
  await writeFile(evidence+'/synthetic-lab.pdf',sample);
  let expires=0;
  // Test replacements are bound here only. No test provider ships in the Next runtime.
  const labDirectory=join(dir,'private-files');
  await mkdir(labDirectory,{mode:0o700});
  await db.query("INSERT INTO health.biomarkers(label,unit,source,source_key,revision,provenance,license,reviewed_at) VALUES ('Synthetic Marker','mg/L','test','synthetic',1,'test','test',now())");
  const services={origin,privacy,labDirectory,ip:'127.0.0.1',delivery:{
    secret:randomBytes(32),contact:p=>privacy.contactIndexes('phone',p)[0],
    captcha:async s=>s.length===43,
    async send(p,value){assert.equal(p,phone);deliveries++;code=value;expires=Date.now()+300000;}
  }};
  server=createServer(async(req,res)=>{
    if(req.headers.host!==new URL(origin).host){res.writeHead(403).end();return;}
    if(manual&&req.url==='/operator'){
      res.writeHead(200,{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'});
      res.end(`<!doctype html><html lang="ru"><meta charset="utf-8"><title>Хилинг · Проверка</title>
      <style>body{max-width:620px;margin:6vh auto;padding:24px;color:#0f271e;background:#fff6ea;font:18px/1.5 system-ui}a{color:#006640}strong{font-size:30px}</style>
      <h1>Проверка Хилинга</h1><p>Только вымышленные ответы. Оставьте это окно открытым для получения кодов.</p>
      <p><a id="open" target="_blank" rel="noopener">Открыть приглашение</a></p>
      <p>Тестовый телефон +12025550123<br>Дата рождения 11 июня 1998 года</p>
      <strong id="code"></strong><p>После каждого запроса новый код появится здесь. Для каждого согласия нужен отдельный код.</p>
      <p>В анкете выбирайте первый вариант для проверки обычной недели.</p>
      <a href="/example.pdf" download="synthetic-lab.pdf">Скачать учебный бланк</a>
      <script>
      const key=location.hash.slice(1);history.replaceState(null,'','/operator');
      async function refresh(){
        const r=await fetch('/channel',{headers:{'X-Review':key}});
        if(!r.ok){document.querySelector('#code').textContent='Откройте локальный файл доступа заново';return;}
        const state=await r.json();
        document.querySelector('#code').textContent=state.code?'Код №'+state.number+' — '+state.code:'Ожидаем запрос';
        document.querySelector('#open').href='/beta'+(state.invite?'#invite='+state.invite:'');
      }
      refresh();setInterval(refresh,2000);
      </script></html>`);return;
    }
    if(manual&&req.url==='/example.pdf'){res.writeHead(200,{'Content-Type':'application/pdf','Cache-Control':'no-store'});res.end(sample);return;}
    if(manual&&req.url==='/channel'){
      if(req.headers['x-review']!==reviewKey){res.writeHead(403).end();return;}
      const claimed=(await db.query('SELECT claimed_at FROM identity.beta_invites WHERE id=$1',[invite.id])).rows[0].claimed_at;
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
      res.end(JSON.stringify({code:expires>Date.now()?code:null,number:deliveries,invite:claimed?null:invite.token}));return;
    }
    if(!req.url.startsWith('/api/v1/')){
      const proxy=request({hostname:'127.0.0.1',port:nextPort,path:req.url,headers:req.headers,method:req.method},up=>{
        res.writeHead(up.statusCode,up.headers);up.pipe(res);
      });
      proxy.on('error',()=>res.writeHead(502).end());
      req.pipe(proxy);return;
    }
    if(!['GET','POST','PUT','PATCH','DELETE'].includes(req.method)){res.writeHead(405).end();return;}
    const chunks=[];let total=0;
    for await(const chunk of req){
      total+=chunk.length;
      if(total>10*1024*1024){res.writeHead(413).end();return;}
      chunks.push(chunk);
    }
    if(manual&&req.url==='/api/v1/auth/challenges'){
      // Advance the resend timer only in this throwaway fixture, like the automated test.
      await db.query("UPDATE identity.quota SET started_at=now()-interval '61 seconds' WHERE bucket LIKE 'retry:%'");
    }
    const r=await api(new Request(origin+req.url,{method:req.method,headers:req.headers,
      body:req.method==='GET'?undefined:Buffer.concat(chunks)}),services);
    res.writeHead(r.status,{...Object.fromEntries(r.headers),'set-cookie':r.headers.getSetCookie()});
    res.end(Buffer.from(await r.arrayBuffer()));
  });
  server.listen(Number(new URL(origin).port),'127.0.0.1');await once(server,'listening');
  if(manual){
    const target=origin+'/operator#'+reviewKey;
    await writeFile(panel+'.new','<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><a href="'+target+'">Открыть локальную проверку Хилинга</a>',{mode:0o600,flag:'wx'});
    await rename(panel+'.new',panel);
    console.log('Local synthetic review ready on '+origin+' · open '+panel+' · expires in two hours');
    await new Promise(done=>{
      const timer=setTimeout(done,7200000);
      function stop(){clearTimeout(timer);done();}
      process.once('SIGINT',stop);process.once('SIGTERM',stop);
    });
    await unlink(panel);
  }else{
  browser=await chromium.launch(process.platform==='darwin'?{channel:'chrome'}:{});
  const ctx=await browser.newContext({viewport:{width:360,height:800},timezoneId:'Asia/Yekaterinburg'});
  page=await ctx.newPage();page.setDefaultTimeout(4500);
  page.on('response',r=>{if(r.status()>=400)console.log('HTTP',r.status());});
  page.on('pageerror',e=>console.error(e.name));
  const shot=async label=>{
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:evidence+'/'+label+'.png',fullPage:true});
  };
  const button=name=>page.getByRole('button',{name,exact:true});
  const submit=async()=>{
    await page.getByLabel('Код').fill(code);
    await button('Подтвердить').click();
  };
  await page.goto(origin+'/beta#invite='+invite.token);
  await button('Получить код').waitFor();
  assert.equal(page.url(),origin+'/beta');
  await shot('entry-360');
  await page.getByLabel('Тестовый телефон').fill(phone);
  await button('Получить код').click();
  await page.getByLabel('Код').fill(code==='000000'?'111111':'000000');
  await button('Подтвердить').click();
  await page.locator('main [role=alert]').waitFor();
  assert.equal((await ctx.request.get(origin+'/api/v1/interview')).status(),401);
  await submit();
  await page.getByLabel('Дата рождения').fill('1998-06-11');
  await button('Подтвердить дату и пояс').click();
  for(let i=0;i<2;i++){
    await button('Запросить код для подписи').waitFor();
    await db.query("UPDATE identity.quota SET started_at=now()-interval '61 seconds' WHERE bucket LIKE 'retry:%'");
    await button('Запросить код для подписи').click();
    await page.getByLabel('Код').waitFor();await submit();
  }
  assert.equal(deliveries,3);
  const iv=page.locator('.beta-interview');
  await page.locator('.iv-choices button').first().waitFor();
  await shot('question-360');
  for(let i=0;i<30;i++){
    if(await button('Подтвердить профиль').isVisible())break;
    const before=await iv.getAttribute('data-revision');
    await page.locator('.iv-choices button').first().click();
    await page.locator('.beta-interview:not([data-revision="'+before+'"])[aria-busy=false]').waitFor();
    if(i===2){await page.reload();await page.locator('.beta-interview[data-revision="3"]').waitFor();}
  }
  await button('Подтвердить профиль').click();
  await button('Перейти к плану').click();
  await button('Составить неделю').click();
  await button('Принять неделю').click();
  await button('Отметить паузу').waitFor();
  await ctx.setOffline(true);
  await button('Отметить паузу').click();
  await button('Повторить отправку').waitFor();
  await shot('offline-360');
  await ctx.setOffline(false);
  await button('Снять отметку').waitFor();
  for(const width of [360,820,1440]){
    await page.setViewportSize({width,height:820});await page.reload();
    await button('Снять отметку').waitFor();await shot('done-'+width);
  }
  for(const [table,count] of [['identity.users',1],['identity.consents',2],['health.plan_items',7],['activity.habit_checks',1],['activity.check_receipts',1]]){
    assert.equal((await db.query('SELECT count(*)::int AS n FROM '+table)).rows[0].n,count);
  }
  assert.equal((await ctx.request.post(origin+'/api/v1/logout',{data:{},headers:{Origin:origin}})).status(),403);
  const pdf=await PDFDocument.create();
  pdf.addPage().drawText('Synthetic Marker   < 12,7 mg/L   M1   0,5-14,0');
  const buffer=Buffer.from(await pdf.save());
  const file={name:'synthetic-lab.pdf',mimeType:'application/pdf',buffer};
  await page.setViewportSize({width:360,height:800});
  await button('Анализы').click();
  await page.locator('input[type=file]').setInputFiles(file);
  const fields=['Synthetic Marker','< 12,7','mg/L','M1','0,5-14,0'];
  for(const [i,v] of fields.entries())await page.locator('fieldset input:not([type=file])').nth(i).fill(v);
  await button('Сверить строку').click();
  await button('Подтвердить по бланку').click();
  await page.getByText('Строка подтверждена',{exact:false}).waitFor();
  await shot('labs-360');
  await page.locator('input[type=file]').setInputFiles(file);
  await page.getByText('Этот файл уже загружен.',{exact:false}).waitFor();
  assert.equal(await page.getByLabel('Значение со знаком').inputValue(),'< 12,7');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM health.lab_uploads')).rows[0].n,1);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM health.lab_results WHERE confirmed_at IS NOT NULL AND value=12.7')).rows[0].n,1);
  await button('Вернуться в план').click();
  await button('Снять отметку').waitFor();
  console.log('PASS synthetic PDF, manual review, exact inequality and unit, duplicate and return');
  const previous=await ctx.storageState();
  await button('Выйти').click();await button('Получить код').waitFor();
  const revoked=await browser.newContext({storageState:previous});
  assert.equal((await revoked.request.get(origin+'/api/v1/plan')).status(),401);
  console.log('PASS synthetic browser flow, 3 random proofs, profile, accepted week, offline recovery, one receipt, CSRF, logout');
  }
}catch(e){
  if(page)console.error((await page.locator('body').innerText()).slice(0,320));
  throw e;
}finally{
  await browser?.close();server?.close();next?.kill();
  if(db){await connections().end();await db.end();}
  if(started)await pg.stop();
}
