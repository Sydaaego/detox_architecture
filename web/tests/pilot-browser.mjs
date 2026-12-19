import {chromium} from '@playwright/test';
import {fork,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,readFileSync,mkdirSync,renameSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';

process.umask(0o077);
const work=mkdtempSync(join(tmpdir(),'hiling-pilot-'));
const state=join(work,'original'),backup=join(work,'copy');
const base=Number(process.env.TEST_PILOT_PORT||45836);
const origin='http://127.0.0.1:'+base;
const script='scripts/pilot.mjs';
let env={...process.env,HILING_STATE:state,HILING_PORT:String(base)};
const results='test-results/pilot-check';
mkdirSync(results,{recursive:true});
const run=(args,ok=true)=>{
  const command=spawnSync(process.execPath,[script,...args],{env,encoding:'utf8',timeout:45000});
  if(ok)assert.equal(command.status,0,args[0]+' '+command.stderr.slice(-250));
  else assert.notEqual(command.status,0);
  return command.stdout;
};
let server,browser,page;
async function start(){
  server=fork(script,['serve'],{env,stdio:['ignore','inherit','inherit','ipc']});
  for(let i=0;i<100&&server.exitCode===null;i++){
    if(await fetch(origin+'/api/ready').then(r=>r.ok).catch(()=>false))return;
    await delay(120);
  }
  throw Error('Pilot startup failed');
}
async function stop(){
  if(!server||server.exitCode!==null)return;
  // Close keep-alive and download sockets before waiting for Next to drain.
  for(const ctx of browser?.contexts()??[])await ctx.close();
  const closed=once(server,'exit');
  server.send('stop');
  const [code]=await closed;
  server=undefined;
  assert.equal(code,0);
}
const secret=randomBytes(24).toString('hex');
const button=name=>name==='План'?page.locator('#dock').getByRole('link',{name,exact:true}):page.getByRole(['Сегодня','План','Магазин','Ассистент','Анализы','Профиль','Начать анкету'].includes(name)?'link':'button',{name,exact:true});
const radio=name=>page.getByRole('radio',{name,exact:true});
const endpoint=async path=>page.evaluate(async p=>{
  const r=await fetch('/api/v1'+p);
  return {status:r.status,...await r.json()};
},path);
async function shot(name){
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow');
  const {width,height}=page.viewportSize();
  const full=await page.evaluate(()=>document.documentElement.scrollHeight);
  await page.setViewportSize({width,height:full});
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:results+'/'+name+'.png'});
  await page.setViewportSize({width,height});
}
async function enter(email,password=secret){
  if(await page.getByLabel('Имя или псевдоним').count())await page.getByLabel('Имя или псевдоним').fill('Лис');
  await page.getByLabel('Электронная почта').fill(email);
  const input=page.locator('input[type=password]');
  await input.fill(password);
  await input.press('Enter');
}
async function open(invitation){
  const ctx=await browser.newContext({viewport:{width:360,height:800},timezoneId:'Asia/Yekaterinburg'});
  page=await ctx.newPage();page.setDefaultTimeout(6000);page.on('pageerror',err=>console.error(err.name,err.message.slice(0,100)));
  const url=invitation?readFileSync(invitation,'utf8').match(/href="([^"]+)"/)[1]:origin+'/beta';
  await page.goto(url);
  await button(invitation?'Создать аккаунт':'Войти').waitFor();
  assert(!page.url().includes('#'));
}
async function restored(){
  await open();await enter('pilot-a@example.org');
  await page.locator('.routine-check[aria-pressed=true]').waitFor();
  assert.equal((await endpoint('/pilot/favorites')).products.length,1);
  await button('План').click();
  await page.locator('.pilot-result').waitFor();
  assert(await radio('По шагам').isChecked()&&await radio('Высокий').isChecked());
  assert.equal((await endpoint('/plan')).checks.length,1);
  assert.equal((await endpoint('/guidance')).style,'steps');
  assert.equal((await endpoint('/profile/sleep')).nights[0].minutes,450);
  if(process.env.HILING_POLZA_FILE)assert.equal((await endpoint('/chat')).messages.length,2);
}
try{
  run(['init']);run(['init'],false);
  await start();
  run(['backup',backup],false);
  const invites=Array.from({length:5},(_,i)=>join(work,'link-'+i+'.html'));
  const ids=invites.map(file=>run(['issue',file]).split(' ')[1]);
  run(['issue',join(work,'extra.html')],false);
  browser=await chromium.launch(process.platform==='darwin'?{channel:'chrome'}:{});
  page=await browser.newPage();
  await page.goto(origin+'/member/landing.html');
  await page.getByRole('link',{name:'Начать',exact:true}).first().press('Enter');
  await button('Войти').waitFor();
  await page.close();
  await open(invites[0]);await shot('create');
  await enter('pilot-a@example.org','short');
  await page.locator('form [role=alert]').waitFor();
  await enter('pilot-a@example.org');
  await button('Начать анкету').waitFor();
  await shot('today');
  await button('Магазин').press('Enter');
  await page.locator('.favorite-toggle').first().waitFor();
  await page.getByRole('searchbox').fill('неттакоготовара');
  await page.locator('[data-action=reset]').first().click();
  await shot('shop');
  await page.locator('.favorite-toggle').first().click();
  await page.locator('.favorite-toggle[aria-pressed=true]').first().waitFor();
  await page.reload();
  await page.locator('.favorite-toggle[aria-pressed=true]').first().waitFor();
  await button('Избранное').click();
  await page.locator('#other-view .product-card__name').first().click();
  await page.locator('#other-view [data-action=buy]').first().waitFor();
  await button('Сегодня').click();
  await button('Начать анкету').click();await page.locator('.iv-choices button').first().waitFor();
  await shot('interview');
  assert.equal((await endpoint('/guidance')).status,409);
  assert.equal((await endpoint('/consents')).status,403);
  const iv=page.locator('.beta-interview');
  for(let i=0;i<30;i++){
    if(await button('Подтвердить профиль').isVisible())break;
    const before=await iv.getAttribute('data-revision');
    await page.locator('.iv-choices button').nth(i===0?1:0).click();
    await page.locator('.beta-interview:not([data-revision="'+before+'"])[aria-busy=false]').waitFor();
    if(i===2){await page.reload();await page.locator('.beta-interview[data-revision="3"]').waitFor();}
  }
  for(const name of ['Подтвердить профиль','Перейти к плану','Составить неделю','Принять неделю' ])await button(name).click();
  await page.locator('.routine-week').waitFor();
  await button('Сегодня').click();
  await page.locator('.routine-check').click();
  await page.locator('.routine-check[aria-pressed=true]').waitFor();
  await shot('today-active');
  await button('План').click();
  await page.locator('.pilot-result summary').first().press('Enter');
  await shot('exercises');
  assert.equal(await page.locator('.pilot-result details[open]').count(),1);
  const first=await endpoint('/guidance');
  assert.equal(first.status,'sample');assert(first.exercises.length>=2);
  const startDay=new Date((await endpoint('/plan')).active.startsOn+'T12:00:00Z').getUTCDay()||7;
  const slot=(first.days[0]-startDay+7)%7;
  await page.locator('.routine-day[data-day="'+slot+'"]').click();
  await page.locator('.pilot-result summary').first().click();
  await page.locator('button[data-action=exercise]').first().click();
  await page.getByText('Движение добавлено к паузе.').waitFor();
  await page.reload();
  await page.locator('.routine-day[data-day="'+slot+'"]').click();
  await page.locator('.routine-detail-link').filter({hasText:first.exercises[0].name}).waitFor();
  await button('Сегодня').click();
  const failCheck='**/api/v1/checks/*';
  await page.route(failCheck, route=>route.abort('failed'), {times:1});
  await page.locator('.routine-check').click();
  await page.getByText('Не удалось подтвердить действие. Проверьте подключение и повторите.').waitFor();
  assert.equal(await page.locator('.routine-check').getAttribute('aria-pressed'),'true');
  assert.equal((await endpoint('/plan')).checks[0].count,1);
  await page.reload();
  await button('Повторить').click();
  await page.locator('.routine-check[aria-pressed=false]').waitFor();
  await button('Ассистент').click();
  await page.locator('textarea').fill('Магний');
  await button('Найти товар по сообщению').click();
  await page.getByRole('searchbox').waitFor();
  assert.equal(await page.getByRole('searchbox').inputValue(),'Магний');
  await page.getByRole('link',{name:'Вернуться к ассистенту'}).click();
  await button('Отметить паузу').click();
  await button('Да, отметить').click();
  await page.getByText('Дело отмечено в «Сегодня».').waitFor();
  if(process.env.HILING_POLZA_FILE){
    await button('Вставить вопрос о моей цели').click();
  assert.match(await page.locator('textarea').inputValue(),/чаще двигаться/);
    await page.locator('textarea').fill('');
  }
  assert.equal((await endpoint('/chat')).name,'Лис');
  if(process.env.HILING_POLZA_FILE){
    await page.locator('textarea').fill('Как сделать паузу в работе регулярной привычкой?');
    await button('Отправить').click();
    await page.locator('.daily-thread .daily-bubble.mine').waitFor({timeout:26000});
    assert.equal((await endpoint('/chat')).messages.length,2);
    await shot('chat');
  }
  await button('Анализы').click();
  const pdf='../plans/evidence/2026-12-18/synthetic-lab.pdf';
  await page.locator('input[type=file]').setInputFiles(pdf);
  await button('Сохранить файл').click();
  await page.getByText('Файл сохранён.').waitFor();
  const download=page.waitForEvent('download');
  await page.getByRole('link',{name:'Скачать файл 1'}).click();
  assert(readFileSync(await (await download).path()).equals(readFileSync(pdf)));
  await shot('files');
  await button('Удалить').click();await button('Подтвердить удаление').click();
  await page.getByText('Сохранено 0 из 5').waitFor();
  await button('Назад').click();
  await page.locator('.assistant-view').waitFor();
  await button('План').click();await page.locator('.routine-week').waitFor();
  for(const width of [360,390,768,820,1024,1440]){
    await page.setViewportSize({width,height:900});await shot('plan-'+width);
  }
  await button('Сегодня').click();
  await page.locator('.routine-week').waitFor({state:'hidden'});
  await button('План').click();
  await page.locator('.routine-week button').nth(1).click();
  await page.locator('.routine-day[data-day="1"][aria-pressed=true]').waitFor();
  await page.locator('.routine-week button').first().click();
  await page.locator('.routine-day[aria-pressed=true]').waitFor();
  await radio('По шагам').check();await radio('Высокий').check();
  await button('Сохранить выбор').click();
  await page.getByText('Выбор сохранён').waitFor();
  const after=await endpoint('/guidance');
  assert.notEqual(after.support,first.support);
  assert.equal(after.exercises.length,1);
  await shot('light');
  await button('Профиль').click();await page.locator('.profile-view').waitFor();await shot('profile');
  await page.getByRole('link',{name:/Журнал сна/}).click();
  await page.setViewportSize({width:390,height:850});
  await page.getByLabel('Легли').fill('23:30');
  await page.getByLabel('Встали').fill('07:00');
  await button('Записать сон').click();
  await page.getByText('Запись сохранена.').waitFor();
  assert.equal((await endpoint('/profile/sleep')).nights[0].minutes,450);
  await shot('sleep');
  await button('Выйти').click();await button('Войти').waitFor();
  assert.equal((await endpoint('/guidance')).status,401);
  await open(invites[0]);await enter('reuse@example.org');await page.locator('form [role=alert]').waitFor();
  await open(invites[1]);await enter('pilot-b@example.org');
  await button('Начать анкету').click();await page.locator('.iv-choices button').first().waitFor();
  assert.deepEqual((await endpoint('/pilot/favorites')).products,[]);
  assert.deepEqual((await endpoint('/profile/sleep')).nights,[]);
  assert.equal((await endpoint('/chat')).messages.length,0);
  assert.equal((await endpoint('/interview')).revision,0);
  assert.equal((await endpoint('/guidance')).status,409);
  for(let i=0;i<30;i++){
    if(await button('Подтвердить профиль').isVisible())break;
    const before=await page.locator('.beta-interview').getAttribute('data-revision');
    const choices=page.locator('.iv-choices button');
    const labels=await choices.allTextContents();
    const pick=labels.findIndex(l=>['Чередовать движение и отдых','Ни одного','Стена и стул'].includes(l));
    await choices.nth(Math.max(pick,0)).click();
    await page.locator('.beta-interview:not([data-revision="'+before+'"])[aria-busy=false]').waitFor();
  }
  for(const name of ['Подтвердить профиль','Перейти к плану','Составить неделю','Принять неделю'])await button(name).click();
  await page.locator('.pilot-result').waitFor();
  const second=await endpoint('/guidance');
  assert.equal(second.ruleId,'sample-v1/balance/start/choice/base');
  assert.equal(second.exercises[0].id,'twist');
  assert.equal((await endpoint('/plan')).checks.length,0);
  // Two independent sessions. The third account cannot see or change this link.
  const outsider=page;
  await open(invites[2]);await enter('trainer@example.org');
  await button('Начать анкету').waitFor();
  const coach=page;
  run(['connect-trainer','trainer@example.org','pilot-a@example.org']);
  run(['connect-trainer','trainer@example.org','pilot-a@example.org']);
  run(['connect-trainer','trainer@example.org','trainer@example.org'],false);
  await coach.goto(origin+'/beta?section=trainer');
  await coach.getByRole('link',{name:'Лис',exact:true}).waitFor();
  const roster=await endpoint('/pilot/trainer');
  assert.equal(roster.entries.length,1);
  const link=roster.entries[0].id,baseId=roster.entries[0].active.id;
  assert.equal(roster.entries[0].active.done.length,1);
  assert(!JSON.stringify(roster).includes('eligibility'));
  const post=(tab,body)=>tab.evaluate(async payload=>{
    const {api}=await import('/member/api.js');
    try{await api('/pilot/trainer','POST',payload);return 200}catch(e){return e.status}
  },body);
  const msg={op:'message',id:crypto.randomUUID(),link,message:'Давайте обсудим время паузы.'};
  assert.equal(await post(outsider,msg),404);
  assert.equal(await post(coach,msg),200);
  assert.equal(await post(coach,msg),200);
  assert.equal(await post(coach,{...msg,message:'другой текст'}),409);
  assert.equal((await endpoint('/pilot/trainer')).entries[0].messages.length,1);
  for(const width of [360,820,1440]){
    await page.setViewportSize({width,height:860});
    await shot('clients-'+width);
  }
  await coach.getByRole('link',{name:'Лис',exact:true}).press('Enter');
  await coach.getByText('Предложить изменения').waitFor();await shot('client');
  async function propose(hour){
    await coach.getByText('Предложить изменения').click();
    await coach.locator('input[type=time]').fill(hour);
    await coach.getByLabel('Причина').fill('Так удобнее сделать паузу после встречи.');
    await shot('coach-edit');
    await coach.getByText('Отправить клиенту').click();
    await coach.getByText('Ожидаем ответ').waitFor();
  }
  await propose('14:35');await shot('coach-sent');
  const offer=(await endpoint('/pilot/trainer')).entries[0].history[0];
  const decision={op:'accept',id:offer.id,link,base:baseId};
  assert.equal(await post(coach,decision),403);
  await open();await enter('pilot-a@example.org');
  const member=page;
  await member.getByText('Посмотреть изменения тренера').click();
  await member.getByText('Принять версию').waitFor();await shot('member-review');
  assert.equal(await post(member,{...decision,base:crypto.randomUUID()}),409);
  await member.getByText('Оставить текущую').click();
  await member.getByText(/Отклонено/).waitFor();
  assert.equal(await post(member,decision),409);
  page=coach;await coach.reload();await propose('16:40');
  page=member;await member.reload();await member.getByText('Принять версию').click();
  await member.getByText(/16:40 · Принято/).waitFor();await shot('member-accepted');
  await member.getByText('Чат с тренером').click();
  await member.getByText(msg.message).waitFor();
  await member.locator('textarea').fill('Согласовано. Спасибо!');
  await member.getByText('Отправить',{exact:true}).click();
  await member.getByText('Согласовано. Спасибо!').waitFor();
  await coach.reload();await coach.getByText('Написать',{exact:true}).click();
  await coach.getByText('Согласовано. Спасибо!').waitFor();
  await member.goto(origin+'/member/first-day/index.html#today');
  await member.locator('.routine-task-title').filter({hasText:'16:40'}).waitFor();
  await button('План').click();
  await member.locator('.routine-detail-link').filter({hasText:'16:40'}).waitFor();
  await shot('member-week-time');
  await button('Профиль').click();
  await member.locator('.daily-profile-summary summary').click();
  await member.getByLabel('Имя или псевдоним').fill('Виктор · учебный');
  await button('Сохранить имя').click();await member.getByText('Имя сохранено.').waitFor();
  await coach.goto(origin+'/member/trainer.html');
  await coach.getByText('Виктор · учебный',{exact:true}).waitFor();
  await member.locator('a[href="../trainer.html"]').click();
  await member.getByText('Отозвать доступ тренера').click();
  await member.getByText('Отозвать',{exact:true}).click();
  await member.getByText('Подключить тренера').waitFor();
  assert.equal(await post(coach,msg),404);
  page=coach;
  assert.equal((await endpoint('/pilot/trainer')).entries.length,0);
  await coach.reload();await coach.getByText('Пригласить',{exact:true}).click();
  const code=await coach.locator('dialog input').inputValue();
  await member.locator('input[name=code]').fill(code);
  await member.getByText('Подключить тренера').click();
  await member.getByText('Чат с тренером').waitFor();
  assert.equal(await post(outsider,{op:'join',code}),404);
  assert.equal((await endpoint('/pilot/trainer')).entries[0].messages.length,0);
  assert.equal((await endpoint('/pilot/trainer')).entries[0].history.length,0);
  console.log('PASS roster, encrypted chat, duplicate, foreign user, decision roles, stale version, decline, accept, rename, revoke, rejoin');
  await stop();
  run(['backup',backup]);
  renameSync(join(state,'seed'),join(state,'held'));
  run(['serve'],false);
  renameSync(join(state,'held'),join(state,'seed'));
  await start();await open();
  await enter('pilot-a@example.org',secret+'wrong');await page.locator('form [role=alert]').waitFor();
  await restored();await stop();
  env={...env,HILING_STATE:backup};
  await start();await restored();
  run(['revoke',ids[0]]);
  assert.equal((await endpoint('/plan')).status,401);
  console.log('PASS five slots, registration, resume, exercise selection, preferences, isolation, restart, missing key, restored copy, revocation');
} catch(error){
  if(page)await shot('failure').catch(()=>{});
  console.error(error.name,String(error.message).replace(/[A-Za-z0-9_-]{40,}/g,'[redacted]').slice(0,320),error.stack?.split('\n').find(line=>line.includes('pilot-browser.mjs:')));
  process.exitCode=1;
} finally {
  await browser?.close();
  await stop();
  if(!process.exitCode)rmSync(work,{recursive:true,force:true});
}
