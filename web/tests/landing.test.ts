import {runInNewContext} from 'node:vm';
import {readFileSync} from 'node:fs';
import {expect, it} from 'vitest';

it('routes Start to onboarding without a query flag and keeps the separate previews', () => {
  const html=readFileSync('../design-input/2026-12-16/landing.html','utf8');
  const anchors=[...html.matchAll(/<a\b([^>]*)>([^<]*)<\/a>/g)];
  const targets=(text:string)=>anchors.filter(m=>m[2]===text).map(m=>m[1]?.match(/href="([^"]+)"/)?.[1]);
  expect(targets('Начать')).toEqual(['first-day/']);
  expect(targets('Открыть демо')).toEqual(['app.html?screen=overview','app.html?screen=overview']);
  expect(targets('Посмотреть пример плана')).toEqual(['app.html?screen=plan']);
});


it.each(['?v=3','?flow=first-day&v=4','?word=closing&v=3'])('keeps ref and plan links on %s', search => {
  const dir='../design-input/2026-12-16/';
  const location=new URL('https://example.test/landing.html'+search+'&ref=demo-trainer');
  const links=[...readFileSync(dir+'landing.html','utf8').matchAll(/<a\b([^>]*data-demo[^>]*)>([^<]*)<\/a>/g)]
    .map(([,attrs,text])=>({
      href:new URL(attrs!.match(/href="([^"]+)"/)![1]!,location).href,
      classList:{contains:(c:string)=>attrs!.match(/class="([^"]+)"/)![1]!.split(' ').includes(c)},
      text
    }));
  const document={querySelectorAll:()=>links};
  const source=readFileSync(dir+'landing.js','utf8').split('const feedback =')[0]!;
  runInNewContext(source,{location,URL,URLSearchParams,document});
  expect(links.find(link=>link.text==='Начать')?.href).toBe('https://example.test/first-day/?ref=demo-trainer');
  expect(links.filter(link=>link.text==='Открыть демо').map(link=>link.href)).toEqual([
    'https://example.test/app.html?screen=overview&ref=demo-trainer',
    'https://example.test/app.html?screen=overview&ref=demo-trainer'
  ]);
  expect(links.find(link=>link.text==='Посмотреть пример плана')?.href).toBe('https://example.test/app.html?screen=plan&ref=demo-trainer');
});

it('reserves the contract minimum tap height for the top brand link', () => {
  const html=readFileSync('../design-input/2026-12-16/landing.html','utf8');
  const brand=html.match(/<a href="#top" style="([^"]+)"/)?.[1];
  expect(brand).toMatch(/min-height:\s*44px/);
});
