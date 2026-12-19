// From project root: node web/tests/landing-browser.mjs [--compare ee19db2]
// Static design QA only. No filesystem server, external requests or participant accounts.
import {chromium, expect} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,dirname,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const base='design-input/2026-12-16/';
const landing='http://127.0.0.1/'+base+'landing.html';
const compare=process.argv[2]==='--compare' ? process.argv[3] : null;
if (compare!==null) assert.match(compare,/^[0-9a-f]{7,40}$/);
const path=relative=>resolve(root,relative);
const evidence=path(base+'evidence/2026-12-18');
await mkdir(evidence,{recursive:true});
const browser=await chromium.launch(process.platform==='darwin'?{channel:'chrome'}:{});
const results={scope:'static landing, synthetic referral, intercepted local files',
  browser:browser.version(),compare,files:{},before:[],after:[],routes:[],links:{},errors:[]};
const viewportSizes=[360,390,768,820,1024,1440];
const originFiles=['landing.html','landing.js','landing.css','landing-hero.css'];
const nav='nav[aria-label="Основная навигация"]';
const demo='.hiling-button';
async function screenshot(locator,name) {
  await locator.screenshot({path:resolve(evidence,name+'.jpg'),quality:86,type:'jpeg',animations:'disabled'});
}
const contentTypes={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript'};
async function open(width,{before=false,noPhoto=false,motion='reduce'}={}) {
  const page=await browser.newPage({viewport:{width,height:width<600?844:940},
    reducedMotion:motion,hasTouch:true,locale:'ru-RU',serviceWorkers:'block'});
  page.setDefaultTimeout(5000);
  page.on('pageerror',error=>results.errors.push(error.message));
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    const rel=url.pathname.slice(1)+(url.pathname.endsWith('/')?'index.html':'');
    if(url.origin!=='http://127.0.0.1' || !/^(?:design-input|local-preview\/public)\//.test(rel)){
      results.errors.push('Unexpected request outside local assets');
      return route.abort();
    }
    if(noPhoto && rel.includes('jungle-')) return route.abort();
    if(before && originFiles.includes(rel.slice(base.length)) && rel.startsWith(base)){
      return route.fulfill({contentType:contentTypes[extname(rel)],body:execFileSync('git',['show',compare+':'+rel],{cwd:root})});
    }
    try {await route.fulfill({path:path(rel)});}
    catch (error) {
      if(!page.isClosed() && error.code==='ENOENT') {
        results.errors.push('Missing: '+rel);
        await route.abort();
      } else if(!page.isClosed()) throw error;
    }
  });
  return page;
}
async function load(page,query=''){
  await page.goto(landing+query);
  await page.evaluate(()=>document.fonts.ready);
  await page.locator('#hero-clay').evaluate(img=>img.decode());
}
function contrast(a,b) {
  const l=color=>color.match(/\d+/g).slice(0,3).map(v=>Number(v)/255)
    .map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
    .reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0)+.05;
  return Number((Math.max(l(a),l(b))/Math.min(l(a),l(b))).toFixed(2));
}
async function measure(page,width,before) {
  const variant=before?'before':'after';
  await load(page);
  await expect(page.getByText('Листайте',{exact:true})).toHaveCount(0);
  await expect(page.locator(nav+' img')).toBeVisible();
  await expect(page.locator(nav+' a')).toHaveCount(2);
  const links=await page.locator(nav+' a').evaluateAll(as=>as.map(a=>{
    const {x,y,width,height}=a.getBoundingClientRect();
    const {color,backgroundColor}=getComputedStyle(a);
    return {text:a.textContent.trim(),x,y,width,height,color,backgroundColor,href:a.getAttribute('href')};
  }));
  const cta=links[1];
  const info={width,links,contrastStart:contrast(cta.color,cta.backgroundColor),
    scrollWidth:await page.evaluate(()=>document.documentElement.scrollWidth)};
  assert.equal(info.scrollWidth,width);
  assert.ok(info.contrastStart>=4.5);
  if(!before){
    for(const a of links) assert.ok(a.height>=44 && a.width>=44 && a.x>=0 && a.x+a.width<=width);
    const old=results.before.find(row=>row.width===width);
    if(old) assert.deepEqual({...cta,href:null},{...old.links[1],href:null});
    const accent=await page.getByText('перезагрузка',{exact:true}).evaluate(el=>getComputedStyle(el).color);
    info.heroAccent={accent,contrastOnWhite:contrast(accent,'rgb(255,255,255)')};
    assert.equal(await page.evaluate(()=>document.getAnimations().filter(a=>a.playState==='running').length),0);
    const sizes=await page.locator('.hiling-actions a, .hiling-steps a, .hiling-answers summary, .hiling-tasks label, footer a').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().height));
    info.minimumOtherTarget=Math.min(...sizes);
    assert.ok(info.minimumOtherTarget>=44);
  }
  await screenshot(page,variant+'-'+width);
  const title=page.getByRole('heading',{name:'ХИЛИНГ',exact:true});
  await title.scrollIntoViewIfNeeded();
  await expect(title).toHaveAttribute('data-loaded','');
  await expect(title).toHaveCSS('background-clip','text');
  info.photo=await title.getAttribute('data-photo');
  const img=page.locator('.hiling-close-photo img');
  if(width===360 || width===1440){
    await screenshot(page.locator('#video-text'),variant+'-word-'+width);
    await img.scrollIntoViewIfNeeded();
    await img.evaluate(el=>el.decode());
    await screenshot(page.locator('.hiling-close-panel'),variant+'-close-'+width);
  }
  results[variant].push(info);
}
async function attempt(page,query,keyboard=false,before=false){
  await load(page,query);
  const start=page.locator('.landing-hero-start');
  if(keyboard){
    for(const link of [page.locator('.dm-skip'),page.locator(nav+' a').first(),start]){
      await page.keyboard.press('Tab');
      await expect(link).toBeFocused();
      await expect(link).toHaveCSS('outline-style','solid');
    }
    await page.keyboard.press('Enter');
  } else await start.tap();
  await page.waitForURL(url=>!url.pathname.endsWith('/landing.html'));
  const url=new URL(page.url());
  const ref=new URLSearchParams(query).get('ref');
  if(!before){
    assert.equal(url.pathname,'/'+base+'first-day/');
    assert.equal(url.searchParams.get('ref'),ref);
    await expect(page.getByRole('heading',{name:'Войти в Хилинг'})).toBeVisible();
    if(ref){
      await expect(page.getByText(/Вы открыли приглашение тренера/)).toBeVisible();
      await page.goto(new URL('/'+base+'first-day/',landing).href);
      await expect(page.getByText(/Вы открыли приглашение тренера/)).toBeVisible();
    }
  }
  results.routes.push({before,query,keyboard,destination:url.pathname+url.search,
    heading:(await page.getByRole('heading').first().innerText()).trim()});
}
async function navigation(page,method){
  const links=results.links[method]=[];
  async function activate(link){
    if(method==='tap') return link.tap();
    await link.focus();
    await expect(link).toBeFocused();
    await page.keyboard.press('Enter');
  }
  await load(page,'?flow=first-day&v=4&ref=demo-trainer');
  const expected=[
    [nav+' a:first-child','#top'],['.dm-skip','#intro'],['.hiling-actions .hiling-text-link','#work'],
    ['footer .hiling-footer-brand','#top'],['footer a[href="#pricing"]','#pricing'],['footer a[href="#faq"]','#faq'],['footer a[href="#work"]','#work']
  ];
  for(const [selector,hash] of expected){
    const link=page.locator(selector);
    if(selector==='.dm-skip') await link.focus();
    await activate(link);
    await expect(page).toHaveURL(new RegExp(hash+'$'));
    await expect(page.locator(hash)).toBeInViewport();
    links.push(hash);
  }
  for(const summary of await page.locator('.hiling-answers summary').all()){
    await activate(summary);
    await expect(summary.locator('+ p')).toBeVisible();
    if(method==='tap') await summary.tap();
    else await page.keyboard.press('Space');
    await expect(summary.locator('+ p')).toBeHidden();
  }
  results.faq=await page.locator('.hiling-answers summary').count();
  assert.ok(results.faq>0);
  await page.locator('label[for="sample-rest"]').tap();
  await expect(page.locator('#demo-count')).toHaveText('Выполнено 2 из 3');
  await page.reload();
  await expect(page.locator('#demo-ratio')).toHaveText('2/3');
  await page.locator('#sample-rest').focus();
  await page.keyboard.press('Space');
  await expect(page.locator('#demo-ratio')).toHaveText('1/3');
  results.sample='1 → 2 → reload → 2 → 1';
  const destinations=[
    [demo,0,base+'app.html?screen=overview&ref=demo-trainer'],
    [demo,1,base+'app.html?screen=overview&ref=demo-trainer'],
    ['.hiling-steps a',0,'design-input/labs.html?from=landing'],
    ['.hiling-steps a',1,base+'app.html?screen=plan&ref=demo-trainer'],
    ['footer a[href="shop.html"]',0,base+'shop.html'],
    ['footer a[href="../trainer.html#clients"]',0,'design-input/trainer.html#clients']
  ];
  for(const [selector,n,expected] of destinations){
    const link=page.locator(selector).nth(n);
    const target=new URL('/'+expected,landing);
    await expect(link).toHaveJSProperty('href',target.href);
    await activate(link);
    await page.waitForURL(url=>url.pathname===target.pathname);
    assert.equal(new URL(page.url()).pathname,target.pathname);
    const heading=page.getByRole('heading').first();
    await expect(heading).toBeVisible();
    links.push({expected,heading:await heading.innerText()});
    await page.goBack();
    await expect(page.locator(nav)).toBeVisible();
  }
}
async function storageAndOffline(){
  const page=await open(360);
  const ref='test-'.repeat(100);
  await load(page,'?ref='+ref);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),360);
  assert.equal(new URL(await page.locator('.landing-hero-start').getAttribute('href')).searchParams.get('ref'),ref);
  await page.evaluate(()=>localStorage.setItem('hiling-landing-sample-tasks','{bad data'));
  await page.reload();
  await expect(page.locator('#demo-ratio')).toHaveText('1/3');
  await page.context().setOffline(true);
  assert.equal(await page.evaluate(()=>navigator.onLine),false);
  await page.locator('label[for="sample-walk"]').tap();
  await expect(page.locator('#demo-ratio')).toHaveText('0/3');
  for(const label of await page.locator('.hiling-tasks label').all()) await label.tap();
  await expect(page.locator('#demo-ratio')).toHaveText('3/3');
  await page.context().setOffline(false);
  await page.reload();
  await expect(page.locator('#demo-ratio')).toHaveText('3/3');
  results.sampleEdgeCases='500-char ref, corrupt storage → 1, offline after load → 0 → 3, online reload → 3';
  await page.close();
}
try {
  for(const file of [...originFiles,'landing-assets/jungle-amazon-compact.webp','landing-assets/jungle-bali-compact.webp']){
    const data=await readFile(path(base+file));
    results.files[file]={bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')};
    if(file.endsWith('.webp'))assert.ok(data.length<=150000);
  }
  for(const before of compare?[true,false]:[false]){
    for(const width of viewportSizes){
      const page=await open(width,{before});
      await measure(page,width,before);
      if(before && width===360)await attempt(page,'',false,true);
      await page.close();
    }
  }
  for(const query of ['','?v=3','?flow=first-day&v=4','?ref=demo-trainer','?flow=first-day&v=4&ref=demo-trainer']){
    const page=await open(query===''?1440:390);
    await attempt(page,query,query===''||query==='?v=3');
    await page.close();
  }
  for(const width of [360,1440]){
    const page=await open(width,{noPhoto:true});
    await load(page);
    const heading=page.getByRole('heading',{name:'ХИЛИНГ',exact:true});
    const failed=page.waitForEvent('requestfailed',{predicate:r=>r.url().includes('jungle-bali')});
    await heading.scrollIntoViewIfNeeded();
    await failed;
    await expect(heading).toHaveCSS('color','rgb(23, 60, 42)');
    results.fallbackContrast=contrast(await heading.evaluate(el=>getComputedStyle(el).color),
      await page.locator('#video-text').evaluate(el=>getComputedStyle(el).backgroundColor));
    assert.ok(results.fallbackContrast>=4.5);
    await screenshot(page.locator('#video-text'),'fallback-'+width);
    await page.close();
  }
  const motion=await open(390,{motion:'no-preference'});
  await load(motion);
  assert.ok(await motion.evaluate(()=>document.getAnimations().length>0));
  await motion.close();
  await storageAndOffline();
  for(const [width,method] of [[390,'tap'],[1440,'keyboard']]){
    const linksPage=await open(width);
    await navigation(linksPage,method);
    await linksPage.close();
  }
  assert.deepEqual(results.errors,[]);
  await writeFile(resolve(evidence,'landing-results.json'),JSON.stringify(results,null,2)+'\n');
  console.log('Passed landing mock checks',results.browser,results.after.map(a=>a.width),results.routes.length,results.links.tap.length,results.faq);
  if(results.after.some(row=>row.heroAccent.contrastOnWhite<4.5)) console.warn('Open issue: green hero accent below 4.5:1 on pale background.');
} finally { await browser.close(); }
