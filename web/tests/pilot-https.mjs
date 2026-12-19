// One dedicated owner-issued test seat. No invitation, cookie or password in console or screenshots.
import {chromium} from '@playwright/test';
import {readFileSync,mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import {join} from 'node:path';

process.umask(0o077);
const origin='https://129.101.114.225';
const dir=process.env.PILOT_TEST_DIR;
if(!dir)throw Error('Use a private test directory');
const evidence='test-results/pilot-https';
mkdirSync(evidence,{recursive:true});
const identity=join(dir,'synthetic.json');
if(!existsSync(identity))writeFileSync(identity,JSON.stringify({email:'trial-'+randomBytes(8).toString('hex')+'@example.org',password:randomBytes(24).toString('hex')}),{mode:0o600,flag:'wx'});
const {email,password}=JSON.parse(readFileSync(identity));
const browser=await chromium.launch({channel:'chrome',...(process.env.PILOT_TEST_PROXY?{proxy:{server:process.env.PILOT_TEST_PROXY}}:{})});
let page;
const button=name=>page.getByRole('button',{name,exact:true});
const shot=async label=>{
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:evidence+'/'+label+'.png',fullPage:true});
};
const get=path=>page.evaluate(async p=>{const r=await fetch('/api/v1'+p);return {http:r.status,...await r.json()};},path);
async function enter(register){
  page=await browser.newPage({viewport:{width:register?390:1320,height:900},timezoneId:'Asia/Yekaterinburg'});
  page.setDefaultTimeout(18000);
  page.on('response',r=>{if(r.status()>=400)console.log(r.status(),new URL(r.url()).pathname.split('/').slice(0,5).join('/'));});
  const url=register?readFileSync(join(dir,'trial.html'),'utf8').match(/href="([^"]+)"/)[1]:origin+'/beta';
  assert(url.startsWith(origin+'/beta'));
  await page.goto(url);
  await button(register?'Создать аккаунт':'Войти').waitFor();
  assert.equal(page.url(),origin+'/beta');
  assert(await page.evaluate(()=>isSecureContext));
  if(register){
    await shot('signup');
    await page.getByLabel('Имя или псевдоним').fill('Лис');
  }
  await page.getByLabel('Электронная почта').fill(email);
  await page.locator('input[type=password]').fill(password);
  await button(register?'Создать аккаунт':'Войти').click();
}
try{
  const mode=process.argv[2]||'start';
  await enter(mode==='start');
  if(mode==='revoked'){
    await page.locator('.pilot-login [role=alert]').waitFor();
    assert.equal((await get('/sessions')).http,401);
    console.log('PASS revoked');
  }else if(mode==='resume'){
    await button('Снять отметку').waitFor();
    assert.equal((await get('/chat')).messages.length,2);
    assert.equal((await get('/labs/uploads')).files.length,1);
    await button('Анализы').click();
    await button('Удалить').click();await button('Подтвердить удаление').click();
    await page.getByText('Сохранено 0 из 5').waitFor();
    await button('Назад').click();await button('Снять отметку').waitFor();
    await shot('returned');await button('Профиль').click();await button('Выйти').click();await button('Войти').waitFor();
    console.log('PASS fresh device, persistent marks, chat and file, delete and return');
  }else{
    await button('Начать анкету').click();await page.locator('.iv-choices button').first().waitFor();
    console.log('PASS HTTPS registration');
    const iv=page.locator('.beta-interview');
    for(let i=0;i<32;i++){
      if(await button('Подтвердить профиль').isVisible())break;
      const before=await iv.getAttribute('data-revision');
      const q=await iv.locator('h2').innerText();
      if(q.includes('рост')){
        await iv.locator('summary').click();
        await iv.locator('input[type=number]').fill('177');
        await button('Сохранить').click();
      }else if(q.includes('В какие дни')){
        await iv.locator('summary').click();
        await button('Пн').click();await button('Ср').click();
        await button('Сохранить дни').click();
      }else await page.locator('.iv-choices button').nth(i===0?1:0).click();
      await page.locator('.beta-interview:not([data-revision="'+before+'"])[aria-busy=false]').waitFor();
    }
    await button('Подтвердить профиль').click();
    await button('Перейти к плану').click();
    for(const name of ['Составить неделю','Принять неделю','Отметить паузу'])await button(name).click();
    await button('Снять отметку').waitFor();
    await page.locator('.pilot-result summary').first().press('Enter');
    assert.deepEqual((await get('/guidance')).days,[1,3]);
    await shot('plan');
    console.log('PASS questionnaire, plan, custom days and check-in');
    await button('Ассистент').click();
    await page.locator('textarea').fill('Как сделать короткий перерыв за работой привычкой? Предложи один шаг.');
    await button('Отправить').click();
    await page.locator('[data-author=assistant]').waitFor({timeout:26000});
    await shot('chat');await button('Назад').click();
    console.log('PASS live assistant');
    await button('Анализы').click();
    const pdf='../plans/evidence/2026-12-18/synthetic-lab.pdf';
    await page.locator('input[type=file]').setInputFiles(pdf);
    await button('Сохранить файл').click();
    await page.getByText('Файл сохранён.').waitFor();
    const download=page.waitForEvent('download');
    await page.getByRole('link',{name:'Скачать файл 1'}).click();
    assert(readFileSync(await (await download).path()).equals(readFileSync(pdf)));
    await shot('file');await button('Назад').click();await button('Снять отметку').waitFor();
    console.log('PASS file round trip and return');
  }
}catch(e){
  console.error(e.name,e.stack?.split('\n').find(l=>l.includes('pilot-https.mjs:')),e.message.replace(/[A-Za-z0-9_-]{30,}/g,'[hidden]').slice(0,210));
  process.exitCode=1;
}finally{await browser.close();}
