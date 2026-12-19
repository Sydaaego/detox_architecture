import {chromium} from '@playwright/test';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'chrome',...(process.env.PILOT_TEST_PROXY?{proxy:{server:process.env.PILOT_TEST_PROXY}}:{})});
try{
  const owner=await browser.newPage({viewport:{width:375,height:880}});
  await owner.goto(pathToFileURL('test-results/pilot/invites.html').href);
  assert.equal(await owner.locator('article').count(),5);
  assert(await owner.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  // Do not touch the user's clipboard. Capture a copy operation in an isolated browser.
  await owner.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text;}}}));
  const links=new Set();
  for(let i=0;i<5;i++){
    const row=owner.locator('article').nth(i);
    await row.locator('button').click();
    const url=await row.locator('input').inputValue();
    assert(await owner.evaluate(text=>window.copied===text,url));
    assert(url.startsWith('https://129.101.114.225/beta#invite='));
    links.add(url);
    const page=await browser.newPage({viewport:{width:360,height:800}});
    await page.goto(url);
    await page.getByRole('button',{name:'Создать аккаунт',exact:true}).waitFor({timeout:12000});
    assert(page.url()==='https://129.101.114.225/beta');
    assert(await page.evaluate(()=>isSecureContext&&document.documentElement.scrollWidth<=innerWidth));
    await page.close();
  }
  assert.equal(links.size,5);
  console.log('PASS 5 distinct link buttons, HTTPS signup, invite fragments removed, no activations');
}catch(e){
  console.error(e.name,e.stack?.split('\n').find(l=>l.includes('pilot-links.mjs:')));
  process.exitCode=1;
}finally{await browser.close();}
