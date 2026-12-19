// Run only against a fresh synthetic review. Consumes the single fixture invite.
import {createRequire} from 'node:module';
import {readFileSync,mkdirSync} from 'node:fs';
import assert from 'node:assert/strict';
const require=createRequire(new URL('../../web/package.json',import.meta.url));
const {PDFDocument}=require('pdf-lib');
const {chromium}=require('@playwright/test');
const origin='http://127.0.0.1:45831',phone='+12025550123';
const evidence='web/test-results/vps';
mkdirSync(evidence,{recursive:true});
const key=readFileSync(evidence+'/open.html','utf8').match(/operator#([0-9a-f]{64})"/)?.[1];
assert.ok(key);
const browser=await chromium.launch(process.platform==='darwin'?{channel:'chrome'}:{});
let page;
try{
  const ctx=await browser.newContext({viewport:{width:360,height:800},timezoneId:'Asia/Yekaterinburg'});
  page=await ctx.newPage();page.setDefaultTimeout(25000);
  page.on('response',r=>{if(r.status()>=400)console.log('HTTP',r.status());});
  page.on('pageerror',e=>console.error(e.name));
  const shot=async label=>{
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:evidence+'/'+label+'.png',fullPage:true});
  };
  const button=name=>page.getByRole('button',{name,exact:true});
  const current=async()=>{
    const r=await ctx.request.get(origin+'/channel',{headers:{'X-Review':key}});
    assert.equal(r.status(),200);
    return r.json();
  };
  assert.equal((await ctx.request.get(origin+'/channel')).status(),403);
  assert.equal((await ctx.request.get(origin+'/api/v1/plan')).status(),401);
  assert.equal((await ctx.request.get(origin+'/api/ready')).status(),200);
  const invite={token:(await current()).invite};
  assert.ok(invite.token);
  const submit=async()=>{
    const {code}=await current();
    await page.getByLabel('Код').fill(code);
    await button('Подтвердить').click();
  };
  await page.goto(origin+'/beta#invite='+invite.token);
  await button('Получить код').waitFor();
  assert.equal(page.url(),origin+'/beta');
  await shot('entry-360');
  await page.getByLabel('Тестовый телефон').fill(phone);
  await button('Получить код').click();
  await page.getByLabel('Код').waitFor();
  const {code}=await current();
  await page.getByLabel('Код').fill(code==='000000'?'111111':'000000');
  await button('Подтвердить').click();
  await page.getByRole('alert').waitFor();
  assert.equal((await ctx.request.get(origin+'/api/v1/interview')).status(),401);
  await submit();
  await page.getByLabel('Дата рождения').fill('1998-06-11');
  await button('Подтвердить дату и пояс').click();
  for(let i=0;i<2;i++){
    await button('Запросить код для подписи').waitFor();
    await button('Запросить код для подписи').click();
    await page.getByLabel('Код').waitFor();await submit();
  }
  assert.equal((await current()).number,3);
  const iv=page.locator('.beta-interview');
  await page.locator('.iv-choices button').first().waitFor();
  await shot('question-360');console.log('PASS sign-in, two signatures, private interview');
  for(let i=0;i<30;i++){
    if(await button('Подтвердить профиль').isVisible())break;
    const before=await iv.getAttribute('data-revision');
    await page.locator('.iv-choices button').first().click();
    await page.locator('.beta-interview:not([data-revision="'+before+'"])[aria-busy=false]').waitFor();
    if(i===2){await page.reload();await page.locator('.beta-interview[data-revision="3"]').waitFor();}
  }
  console.log('PASS synthetic interview and resumption');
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
  await button('Вернуться в план').click();
  await button('Снять отметку').waitFor();
  console.log('PASS synthetic PDF, manual review, exact inequality and unit, duplicate and return');
  const state=await (await ctx.request.get(origin+'/api/v1/plan')).json();
  assert.equal(state.checks.length,1);assert.equal(state.checks[0].count,1);
  const previous=await ctx.storageState();
  await button('Выйти').click();await button('Получить код').waitFor();
  const revoked=await browser.newContext({storageState:previous});
  assert.equal((await revoked.request.get(origin+'/api/v1/plan')).status(),401);
  console.log('PASS accepted week, offline recovery, one mark, CSRF, logout and 401');
} catch(error) {
  console.error(error.name,String(error.message).split('\n')[0].replace(/[a-zA-Z0-9_-]{32,}/g,'[redacted]'));
  process.exitCode=1;
} finally {await browser.close();}
