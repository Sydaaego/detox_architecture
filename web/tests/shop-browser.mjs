// node web/tests/shop-browser.mjs — МАГ-1–4, только интерактивный макет.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';

const root = fileURLToPath(new URL('../../', import.meta.url));
const directory = '/design-input/2026-12-16/';
const output = join(root, directory, 'evidence/shop-2026-12-18');
await mkdir(output, { recursive: true });
const report = { scope: 'Макет. Без аккаунтов, реального ИИ, цен и запросов к продавцам.',
  started: new Date(), files: {}, runs: [] };
const types = { '.js':'text/javascript', '.css':'text/css', '.html':'text/html',
  '.woff2':'font/woff2', '.webp':'image/webp', '.png':'image/png', '.svg':'image/svg+xml' };
const allowed = [
  /^\/design-input\/2026-12-16\/(?:(?:shop|app)\.(?:html|css)|(?:shop|shop-catalog|admin-catalog)\.js|(?:app|shop|landing)-assets\/[\w-]+\.\w+)$/,
  /^\/design-input\/img\/logo-mark\.webp$/,
  /^\/local-preview\/public\/vendor\/[a-f0-9]{20}\.woff2$/,
  /^\/local-preview\/public\/(?:vendor\/react(?:-dom)?\.production\.min\.js|september\/(?:support\.js|img\/preview-products\/p\d+\.webp))$/
];
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://127.0.0.1').pathname;
  const type = types[extname(path)];
  if (req.method !== 'GET' || !type || !allowed.some(pattern => pattern.test(path))) {
    res.writeHead(404).end();
    return;
  }
  try {
    const data = await readFile(join(root, path));
    report.files[path] = createHash('sha256').update(data).digest('hex');
    res.writeHead(200, { 'Content-Type': type }).end(data);
  } catch {
    res.writeHead(404).end();
  }
}).listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
const base = origin + directory;
const shop = base + 'shop.html';
const ids = locator => locator.evaluateAll(cards => cards.map(c => c.dataset.product));
const scrollY = page => page.evaluate(() => window.scrollY);
const photo = async locator => locator.evaluate(async img => {
  await img.decode();
  return new URL(img.currentSrc).pathname;
});
const exact = [
  'https://www.ozon.ru/product/now-foods-b-100-100-rastitelnyh-kapsul-3284112951/',
  'https://market.yandex.ru/card/now-b-100-kompleks-vitaminov-gruppy-b-100-kapsul/103257902750'
];

async function exercise(browser, viewport) {
  const run = { viewport, errors: [], cases: {} };
  report.runs.push(run);
  const context = await browser.newContext({ viewport, locale: 'ru-RU', serviceWorkers: 'block' });
  await context.route('**/*', route => new URL(route.request().url()).origin === origin
    ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(4000);
  page.on('pageerror', err => run.errors.push(err.message));
  page.on('response', r => { if (!r.ok()) run.errors.push(r.status() + ' ' + new URL(r.url()).pathname); });
  const $ = selector => page.locator(selector);
  const results = $('#results [data-product]');
  const other = $('#other-view [data-product]');
  const detailPhoto = $('.detail-photo-frame img');
  const buy = $('.detail-info [data-action=buy]');
  const dialog = $('#shop-dialog');
  const sellers = dialog.locator('.seller-link');
  const back = $('.detail-nav [data-action=back]');
  async function capture(name) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 1, name + ' overflow ' + overflow);
    if ([390, 1440].includes(viewport.width)) {
      await page.screenshot({ path: join(output, viewport.width + '-' + name + '.png'), animations: 'disabled' });
    }
  }
  async function check(name, test) {
    const facts = run.cases[name] = {};
    try {
      await test(facts);
      facts.ok = true;
    } catch (error) {
      facts.ok = false;
      facts.error = error.message.slice(0, 650);
      console.error(viewport.width, name, facts.error);
      process.exitCode = 1;
    }
  }
  try {
    await check('МАГ-1', async facts => {
      const plan = base + 'app.html?screen=plan';
      await page.goto(plan);
      const link = $('.hiling-plan-link[href*="product=p1"]');
      await link.click();
      await expect($('#page-title')).toHaveText('Железо хелат с витамином C');
      await expect($('.detail-context p')).toHaveText('Железо в плане');
      facts.p1 = await photo(detailPhoto);
      assert.match(facts.p1, /\/p1\.webp$/);
      await capture('p1');
      await $('.detail-context [data-action=plan]').click();
      await expect($('#page-title')).toHaveText('Из вашего плана');
      facts.selection = await ids(other);
      assert.equal(await photo($('#other-view [data-product=p1] img')), facts.p1);
      await expect($('#other-view [data-product=p1] .product-card__name')).toHaveText('Железо хелат с витамином C');
      await $('#other-view [data-product=p2] .product-card__name').click();
      await expect($('#page-title')).toHaveText('Витамин D3');
      facts.p2 = await photo(detailPhoto);
      assert.match(facts.p2, /\/p2\.webp$/);
      await back.click();
      await expect($('#page-title')).toHaveText('Из вашего плана');
      await page.goBack();
      await $('.detail-nav a[href$="screen=plan"]').click();
      await expect(page).toHaveURL(plan);
      await expect(link).toBeVisible();
    });
    await check('МАГ-1 без плана', async () => {
      await page.goto(shop + '?plan=off');
      await expect(results).toHaveCount(12);
      await expect($('#plan-feature')).toBeHidden();
      await expect($('#collection-preview')).toBeHidden();
      await expect($('.product-card__plan')).toHaveCount(0);
    });
    await check('МАГ-2', async facts => {
      await page.goto(shop);
      const input = $('#search-input');
      await expect(results).toHaveCount(12);
      await capture('catalog');
      await input.fill('магний');
      facts.products = await ids(results);
      assert.deepEqual(facts.products, ['p5', 'p11']);
      await input.fill('неттакоготовараххх');
      await expect(results).toHaveCount(0);
      await expect($('#results')).toContainText('Ничего не найдено');
      await capture('empty-search');
      await $('[data-action=reset]').click();
      await expect(input).toHaveValue('');
      await expect(input).toBeFocused();
      await expect(results).toHaveCount(12);
      await input.fill('магний');
      await $('.search-submit').click();
      const message = page.getByLabel('Сообщение ассистенту');
      await expect(message).toHaveValue('магний');
      await message.press('Enter');
      await $('a[href*="product=p5"][href*="from=assistant"]').click();
      await expect($('#page-title')).toHaveText('Магний бисглицинат + B6');
      await expect($('.detail-nav a')).toHaveText('Вернуться в чат');
    });
    await check('МАГ-3 фильтр', async facts => {
      await page.goto(shop);
      await $('[data-action=filter]').click();
      await $('#filters select[name=category]').selectOption('rest');
      await $('#filters [type=submit]').click();
      await expect(results).toHaveCount(4);
      facts.filtered = await ids(results);
      const card = $('#results [data-product=p5] .product-card__name');
      await page.mouse.wheel(0, 150);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      facts.before = await scrollY(page);
      facts.max = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      if (facts.max > 0) assert.ok(facts.before > 0);
      await card.click();
      await buy.click();
      await expect(dialog).toBeVisible();
      await expect(sellers.locator('small')).toHaveText(Array(2).fill('Открыть поиск по названию'));
      for (const link of await sellers.all()) assert.match(await link.getAttribute('href'), /\/search\/?\?text=/);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(buy).toBeFocused();
      await back.click();
      await expect($('#categories [data-id=rest]')).toHaveAttribute('aria-pressed', 'true');
      assert.deepEqual(await ids(results), facts.filtered);
      await expect.poll(() => scrollY(page)).toBe(facts.before);
      facts.after = await scrollY(page);
      facts.cardFocused = await card.evaluate(el => document.activeElement === el);
      assert.equal(facts.cardFocused, true);
    });
    await check('МАГ-3 p7', async facts => {
      await page.goto(shop + '?product=p7');
      await expect(buy).toBeVisible();
      assert.match(await photo(detailPhoto), /\/p7\.webp$/);
      await buy.click();
      await expect(sellers.locator('small')).toHaveText(Array(2).fill('Открыть карточку товара'));
      facts.links = await sellers.evaluateAll(nodes => nodes.map(node => node.href));
      assert.deepEqual(facts.links, exact);
      for (const link of await sellers.all()) {
        await expect(link).toHaveAttribute('target', '_blank');
        await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      }
      await expect(dialog).toContainText('Цену и наличие уточняйте у продавца');
      await capture('p7-sellers');
      await page.keyboard.press('Escape');
      await expect(buy).toBeFocused();
    });
    await check('МАГ-3 p12', async facts => {
      await page.goto(shop + '?product=p12');
      await buy.click();
      facts.action = await buy.innerText();
      await expect(dialog).toContainText('Для этой позиции пока нет предложений.');
      await expect(dialog.locator('a')).toHaveCount(0);
      await capture('p12');
      await page.keyboard.press('Escape');
    });
    await check('МАГ-4', async facts => {
      await page.goto(shop + '?product=p1');
      const favorite = $('.detail-photo-frame .favorite-toggle');
      await favorite.click();
      await expect(favorite).toHaveAttribute('aria-pressed', 'true');
      await $('.favorites-link').click();
      await expect(other).toHaveCount(1);
      await page.reload();
      await expect(other).toHaveCount(1);
      await expect(other).toHaveAttribute('data-product', 'p1');
      const tab = await context.newPage();
      await tab.goto(page.url());
      await expect(tab.locator('#other-view [data-product]')).toHaveCount(1);
      facts.sameOriginSecondTab = await ids(tab.locator('#other-view [data-product]'));
      await tab.close();
      await other.locator('.favorite-toggle').click();
      await expect(other).toHaveCount(0);
      await expect($('#other-view')).toContainText('Пока ничего не сохранено');
      await capture('empty-favorites');
      await $('#other-view .empty-state [data-action=catalog]').click();
      await expect(results).toHaveCount(12);
      await expect($('#catalog-view')).toBeVisible();
    });
    await check('МАГ-3 демонстрационная устаревшая цена', async () => {
      await page.goto(shop);
      await page.evaluate(() => localStorage.setItem('hiling-demo-catalog-v1:shop:p7',
        JSON.stringify({ price: 98765, updatedAt: '2021-01-01' })));
      await page.goto(shop + '?product=p7');
      await buy.click();
      await expect(dialog).toContainText('Цену и наличие уточняйте у продавца');
      await expect($('body')).not.toContainText(/98\s*765/);
      await page.keyboard.press('Escape');
    });
    await check('МАГ-3 скрытый товар', async () => {
      await page.goto(shop);
      await page.evaluate(() => localStorage.setItem('hiling-demo-catalog-v1:shop:p7', '{"hidden":true}'));
      await page.reload();
      await expect(results).toHaveCount(11);
      await expect($('#results [data-product=p7]')).toHaveCount(0);
      await page.goto(shop + '?product=p7');
      await expect($('#other-view')).toContainText('Товар недоступен');
      await expect(buy).toHaveCount(0);
    });
    if (run.errors.length) {
      console.error(viewport.width, run.errors);
      process.exitCode = 1;
    }
    console.log(viewport.width, Object.values(run.cases).filter(test => test.ok).length, '/', Object.keys(run.cases).length);
  } finally {
    await context.close();
  }
}

let browser;
try {
  browser = await chromium.launch({ channel: 'chrome' });
  report.browser = browser.version();
  for (const [width, height] of [[390,844],[1440,900],[360,740],[768,1024],[820,1180],[1024,768]]) {
    await exercise(browser, { width, height });
  }
} finally {
  await browser?.close();
  server.close();
  await writeFile(join(output, 'checks.json'), JSON.stringify(report, null, 2) + '\n');
}
