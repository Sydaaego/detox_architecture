import assert from 'node:assert/strict';
import {spawn,spawnSync,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {cp,mkdtemp,mkdir} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {Client} from 'pg';
import EmbeddedPostgres from 'embedded-postgres';
import {chromium} from '@playwright/test';

async function freePort(){
  const server = createServer().listen(0,'127.0.0.1');
  await once(server,'listening');
  const port = server.address().port;
  await new Promise(resolve=>server.close(resolve));
  return port;
}

const databaseDir=await mkdtemp(join(tmpdir(),'hiling-smoke-'));
const password=crypto.randomUUID();
const port=await freePort();
const pg=new EmbeddedPostgres({databaseDir,port,user:'postgres',password,persistent:false,
  authMethod:'scram-sha-256',postgresFlags:['-h','127.0.0.1','-k',databaseDir],onLog:()=>{}});
let server,browser,started=false;
try{
  await pg.initialise();
  await pg.start();
  started=true;
  const httpPort=await freePort();
  const origin='http://127.0.0.1:'+httpPort;
  const env={...process.env,PORT:String(httpPort),HOSTNAME:'127.0.0.1',
    HILING_BUILD:'m0-smoke',DATABASE_URL:'postgresql://postgres:'+password+'@127.0.0.1:'+port+'/postgres'};
  await cp('public','.next/standalone/public',{recursive:true});
  await cp('.next/static','.next/standalone/.next/static',{recursive:true});
  for(const key of ['HILING_BUILD','DATABASE_URL']){
    const invalid={...env};
    delete invalid[key];
    const failed=spawnSync(process.execPath,['.next/standalone/server.js'],
      {env:invalid,encoding:'utf8',timeout:8000});
    assert.ok(failed.status!==null && failed.status!==0,'Expected failure without '+key);
    assert.ok(failed.stderr.includes(key),'Missing diagnostic for '+key);
    assert.ok(!(failed.stderr+failed.stdout).includes(password),'Credential leak');
  }
  server=spawn(process.execPath,['.next/standalone/server.js'],{env,stdio:'inherit'});
  for(let i=0;i<100;i++){
    if(server.exitCode!==null) throw Error('Standalone startup failed');
    if(await fetch(origin+'/api/health').then(r=>r.ok).catch(()=>false)) break;
    await delay(100);
  }
  function probe(mode){
    execFileSync(process.execPath,['--test','--test-reporter=dot','../plans/health.test.mjs'],
    {env:{...process.env,HILING_TEST_ORIGIN:origin,HILING_EXPECT_READY:mode,HILING_EXPECT_BUILD:env.HILING_BUILD},stdio:'inherit'});
  }
  probe('no');
  browser=await chromium.launch(process.platform==='darwin'?{channel:'chrome'}:{});
  const ctx=await browser.newContext({viewport:{width:360,height:740}});
  const page=await ctx.newPage();
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.setDefaultTimeout(8000);
  await page.goto(origin);
  const title=text=>page.getByRole('heading',{name:text,exact:true}).waitFor();
  await title('Сервис временно недоступен');
  await page.keyboard.press('Tab');
  assert.equal(await page.locator('button').evaluate(el=>el===document.activeElement),true);
  execFileSync('node_modules/.bin/prisma',['migrate','deploy'],{env,stdio:'pipe'});
  probe('yes');
  execFileSync('node_modules/.bin/prisma',['migrate','deploy'],{env,stdio:'pipe'});
  probe('yes');
  // Only the disposable cluster created by this smoke test is used here.
  const client=new Client({connectionString:env.DATABASE_URL});
  await client.connect();
  try {
    await client.query('ALTER TABLE "Outbox" RENAME COLUMN "topic" TO "wrong"');
    try {
      probe('no');
    } finally {
      await client.query('ALTER TABLE "Outbox" RENAME COLUMN "wrong" TO "topic"');
    }
    probe('yes');
    assert.equal((await client.query('SELECT count(*) FROM "Outbox"')).rows[0].count,'0');
  } finally {await client.end();}
  await page.keyboard.press('Enter');
  await title('Связь установлена');
  await page.waitForFunction(()=>navigator.serviceWorker.controller!==null);
  const js=await page.evaluate(()=>performance.getEntriesByType('resource').filter(r=>new URL(r.name).pathname.endsWith('.js')).reduce((n,r)=>n+r.encodedBodySize,0));
  assert.ok(js>0 && js<=250000,'JS budget: '+js);
  console.log('Initial JS (encoded bytes)',js);
  await mkdir('test-results',{recursive:true});
  for(const width of [360,820,1440]){
    await page.setViewportSize({width,height:780});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    await page.getByRole('button').click();
    await title('Связь установлена');
    await page.screenshot({path:'test-results/m0-'+width+'.png'});
  }
  const cached=await page.evaluate(async()=> {
    const urls=[];
    for(const key of await caches.keys()) for(const req of await (await caches.open(key)).keys()) urls.push(new URL(req.url).pathname);
    return urls.sort();
  });
  assert.deepEqual(cached,['/icon-192.png','/icon-512.png','/offline.html','/onest.woff2']);
  await ctx.setOffline(true);
  await title('Нет связи с сервером');
  await page.reload();
  await title('Нет связи с сервером');
  await ctx.setOffline(false);
  await page.getByRole('link',{name:'Повторить проверку'}).click();
  await title('Связь установлена');
  assert.deepEqual(errors,[]);
  console.log('Validated offline fallback and recovery, keyboard, cache and viewports');
}finally{
  await browser?.close();
  if(server && server.exitCode===null){
    const done=once(server,'exit');
    server.kill('SIGTERM');
    await done;
  }
  if(started) await pg.stop();
}
