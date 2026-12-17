import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { isLinkedLabVisit, labsKey, linkedLabAccount, readLabPlan } from "./2026-12-16/lab-connection.js";
import { firstDayKey } from "./2026-12-16/first-day/coach-bridge.js";
import { readLabProducts } from "./2026-12-16/admin-catalog.js";

const html = await readFile(new URL("./labs.html", import.meta.url), "utf8");
const script = html.match(/<script type="module">([\s\S]+)<\/script>/)[1];
const code = script.slice(0, script.indexOf('document.addEventListener("click",')).replace(/^import .+;$/gm, "");

function demo() {
  const values = new Map();
  const context = vm.createContext({
    crypto: globalThis.crypto,
    TextDecoder,
    isLinkedLabVisit,
    labsKey,
    linkedLabAccount,
    readLabProducts,
    document: {
      querySelector: () => ({ addEventListener() {} }),
      createElement: () => ({ setAttribute() {} })
    },
    location: { hash: "#upload" },
    navigator: { onLine: true },
    localStorage: {
      getItem: key => values.get(key),
      setItem: (key, value) => values.set(key, value)
    }
  });
  vm.runInContext(code, context);
  return (source, bindings = {}) => {
    Object.assign(context, bindings);
    return vm.runInContext(source, context);
  };
}

function fileOf(text) {
  return new Blob([text], { type: "application/pdf" });
}

test("the connected plan projects only the accepted report from the current local profile", () => {
  const account = "12345678-1234-1234-1234-123456789abc";
  const access = { verified: true, consent: true, age: 28 };
  const records = new Map([
    [firstDayKey, JSON.stringify({ access, profile: { id: account, confirmed: true }, plan: { status: "accepted" } })],
    [labsKey(account), JSON.stringify({
      activePlan: "accepted",
      uploads: [
        { id: "accepted", status: "done", planStatus: "applied", completedAt: 1, appliedInstruction: "Сохранить бланк." },
        { id: "declined", status: "done", planStatus: "rejected", completedAt: 2 }
      ]
    })]
  ]);
  const storage = { getItem: key => records.get(key) };
  assert.equal(linkedLabAccount(storage), account);
  assert.equal(readLabPlan(account, storage)?.reportId, "accepted");
  assert.equal(readLabPlan("other-profile", storage), null);
  assert.equal(isLinkedLabVisit("?from=first-day-unknown"), false);
  records.set(firstDayKey, JSON.stringify({ access: { ...access, verified: false } }));
  assert.equal(linkedLabAccount(storage), null);
});

test("booking waits for the partner response before showing a code", () => {
  const run = demo();
  assert.equal(run(`
    state.settings.fail = "timeout";
    saveBooking(products[0], offices[0], tomorrow(), "09:00")
  `), true);
  assert.match(run("booking()"), /data-state="loading"/);
  assert.doesNotMatch(run("booking()"), /Тестовый штрихкод/);
  run("update(Date.now()+1000)");
  assert.match(run("booking()"), /data-action="reconcile"/);
  const initialRequest = run("state.booking.request");
  run('saveBooking(products[0], offices[0], tomorrow(), "10:30")');
  assert.equal(run("state.booking.request"), initialRequest);
  assert.doesNotMatch(run("booking()"), /Тестовый штрихкод/);
});

test("occupied slot can be replaced by a confirmed slot", () => {
  const run = demo();
  run(`
    state.settings.fail = "taken";
    saveBooking(products[0], offices[0], tomorrow(), "09:00");
    update(Date.now()+1000);
  `);
  assert.match(run("booking()"), /Время занято/);
  assert.equal(run(`
    state.settings.fail = "none";
    saveBooking(products[0], offices[0], tomorrow(), "10:30");
    update(Date.now()+1000);
    load().booking.time;
  `), "10:30");
  assert.match(run("booking()"), /Тестовый штрихкод/);
});

test("unreadable PDF is rejected before the mock OCR starts", async () => {
  const run = demo();
  let inlineError;
  const form = {
    elements: { file: { files: [fileOf("%PDF-1.4\nbroken")] } },
    querySelector: () => null,
    isConnected: true,
    prepend: node => { inlineError = node; }
  };
  await run("checkFile(testForm)", { testForm: form });
  assert.match(inlineError.textContent, /PDF повреждён/);
  assert.equal(run("state.uploads.length"), 0);
});

test("an accepted sample PDF starts OCR without persisting file contents", async () => {
  const run = demo();
  run("navigate = () => {}");
  await run("checkFile(testForm)", {
    testForm: {
      elements: { file: { files: [fileOf("%PDF-1.4\n%%EOF\n")] } },
      querySelector: () => null,
      isConnected: true
    }
  });
  assert.equal(run("state.uploads[0].status"), "ocr");
  assert.doesNotMatch(run("JSON.stringify(load())"), /%PDF/);
  run("update(Date.now()+1500)");
  assert.equal(run("state.uploads[0].status"), "review");
  assert.equal(run("state.uploads[0].rows.length"), 3);
});

test("comparison only includes matching measurements and units", () => {
  const run = demo();
  const result = run(`
    state.uploads.push({status:"done",completedAt:1,rows:[...seedResults]});
    historyComparison({completedAt:2,rows:[
      {...seedResults[1],value:"32,5"},
      {...seedResults[0],value:"13,2",unit:"г/дл"}
    ]});
  `);
  assert.match(result, /27 → 32,5 мкг\/л/);
  assert.doesNotMatch(result, /Гемоглобин/);
});

test("the header uses the shared Hiling mark at its original proportions", async () => {
  const logo = await readFile(new URL("./img/logo-mark.webp", import.meta.url));
  const tag = html.match(/<img class="brand-mark"[^>]+>/)?.[0];
  assert.ok(tag, "the brand mark must come from the project asset");
  assert.match(tag, /width="112" height="53"/);
  assert.match(tag, /data-source="site3\/img\/logo-mark\.png"/);
  const bytes = tag.match(/data:image\/webp;base64,([A-Za-z0-9+/=]+)/)?.[1];
  assert.deepEqual(Buffer.from(bytes ?? "", "base64"), logo);
  assert.doesNotMatch(html, /icon\("leaf"\)/);
});

test("the illustration is transparent exactly at its left boundary", () => {
  const rule = html.match(/\.hero::before\{([^}]+)\}/)?.[1] ?? "";
  assert.match(rule, /mask-image:linear-gradient\(90deg,transparent 0%,var\(--white\) 72%\)/);
  assert.doesNotMatch(rule, /background:\s*linear-gradient/);
});

test("section titles stand alone and interface copy uses no decorative punctuation", () => {
  const run = demo();
  for (const screen of ["home()", "catalog()", "history()", "plan()"]) {
    const rendered = run(screen);
    assert.doesNotMatch(rendered, /<\/h1><p>/);
  }
  assert.doesNotMatch(html, /[\u00b7\u2022\u2014]/u);
});

test("saved bookings display the address without old decorative punctuation", () => {
  const run = demo();
  run(`
    state.booking = {status:"taken",productId:"baseline",product:"Демо",office:"Демо-офис",
      address:"Тестовый адрес \u00b7 Центральная, 12",day:tomorrow(),time:"09:00",price:690};
    save();
    state = load();
  `);
  const rendered = run("booking()");
  assert.match(rendered, /Центральная, 12/);
  assert.doesNotMatch(rendered, /[\u00b7\u2022\u2014]/u);
});

test("the catalog and study pages share distinct lab icons and retain their routes", () => {
  const run = demo();
  const expected = [
    ["baseline", "tube-rack"],
    ["cbc", "microscope"],
    ["ferritin", "lab-flask"]
  ];
  for (const screen of ["home()", "catalog()"]) {
    const offers = [...run(screen).matchAll(/<li class="offer card"[^>]*>.*?<\/li>/g)];
    assert.equal(offers.length, expected.length);
    for (const [index, [id, symbol]] of expected.entries()) {
      const card = offers[index][0];
      assert.match(card, new RegExp(`data-icon="${symbol}"[^>]+aria-hidden="true"`));
      assert.match(card, new RegExp(`href="#study/${id}"`));
      assert.match(card, /aria-label="Открыть «[^»]+»".*<\/svg>Открыть<\/a>/);
      assert.match(run(`study("${id}")`), new RegExp(`data-icon="${symbol}"`));
    }
  }
  for (const mobile of [false, true]) {
    assert.match(run(`nav(${mobile})`), /href="#catalog" aria-label="Исследования"[^>]*><svg data-icon="tube-rack"/);
  }
  assert.doesNotMatch(html, /\b(?:drop|pulse|layers)(?=:|")/);
  assert.match(run('study("baseline")'), /<h2>Что входит<\/h2>/);
  assert.doesNotMatch(run('study("cbc")'), /<h2>Что входит<\/h2>/);
  assert.doesNotMatch(run('study("ferritin")'), /<h2>Что входит<\/h2>/);
});

test("report summaries stay readable without decorative pictograms", () => {
  const run = demo();
  const rendered = run('report({id:"test",status:"done",planStatus:"pending",completedAt:1,rows:[...seedResults]})');
  const summaries = rendered.match(/<ul class="insights"[^>]*>(.*?)<\/ul>/)?.[1];
  assert.ok(summaries);
  assert.equal((summaries.match(/<h3>/g) ?? []).length, 3);
  assert.doesNotMatch(summaries, /<svg/);
  assert.match(summaries, /Ферритин/);
  assert.match(rendered, /href="#plan\/test"/);
});

test("the recommendation opens its exact study and the laboratory picker has both modes", () => {
  const run = demo();
  assert.match(run("recommendation()"), /Пример рекомендации.*href="#study\/baseline"/);
  assert.match(run('study("baseline")'), /data-action="lab\/baseline"/);
  run("let dialogMarkup; showDialog = (title, body) => {dialogMarkup = title + body;}");
  assert.match(run('labSheet("cbc"); dialogMarkup'), /КДЛ.*690.*Тестовая цена.*Самостоятельная запись/);
  assert.match(run('officeSheet("cbc"); dialogMarkup'), /https:\/\/kdl\.ru\//);
  run('state.settings.mode = "api"');
  assert.match(run('labSheet("cbc"); dialogMarkup'), /Отделение и время/);
  assert.match(run('officeSheet("cbc"); dialogMarkup'), /День сдачи.*Проверить запись/);
});

test("date validation rejects impossible dates before saving a slot", () => {
  const run = demo();
  assert.equal(run("validDay(tomorrow())"), true);
  assert.equal(run('validDay("2099-02-31")'), false);
  assert.equal(run('saveBooking(products[0],offices[0],"2099-02-31","09:00")'), false);
  assert.equal(run("state.booking"), null);
});

test("the report avoids rendering an invalid range and shows fields that need review", () => {
  const run = demo();
  const invalid = run('measure({...seedResults[0],min:null,max:null})');
  assert.match(invalid, /Сравнение с диапазоном недоступно/);
  assert.doesNotMatch(invalid, /class="range"|NaN/);
  const output = run('report({id:"one",status:"done",planStatus:"pending",completedAt:1,rows:[...seedResults]})');
  assert.match(output, /2 из 3 в диапазоне/);
  assert.match(output, /Ферритин \(ниже диапазона\)/);
});

test("the active plan contains the change only after acceptance", () => {
  const run = demo();
  run('state.uploads=[{id:"one",status:"done",planStatus:"pending",completedAt:1,rows:[...seedResults]}]');
  const draft = run('plan("one")');
  assert.equal(draft.split("записать вопросы").length, 2);
  assert.match(draft, /Принять новую версию/);
  run('state.activePlan="one";state.uploads[0].planStatus="applied";save();state=load()');
  const accepted = run('plan("one")');
  assert.equal(accepted.split("записать вопросы").length, 3);
  assert.doesNotMatch(accepted, /Принять новую версию/);
});

test("the photo form validates a PNG and starts a fixture without retaining the file", async () => {
  const run = demo();
  const pngSignature = Uint8Array.of(137,80,78,71,13,10,26,10);
  const file = new Blob([pngSignature], { type: "image/png" });
  let closed = false;
  run("navigate = () => {}");
  await run("checkFile(testForm)", {
    createImageBitmap: async input => {
      assert.equal(input, file);
      return { close() { closed = true; } };
    },
    testForm: {
      elements: { file: { files: [file] } },
      querySelector: () => null,
      isConnected: true
    }
  });
  assert.equal(closed, true);
  assert.equal(run("state.uploads[0].filename"), "Проверочное фото");
  assert.doesNotMatch(run("JSON.stringify(load())"), /image\/png/);
});

test("the index appears after a completed report with one consistent seven-day series", () => {
  const run = demo();
  assert.doesNotMatch(run("home()"), /data-field="healthIndex"/);
  run('state.uploads=[{id:"sample",status:"done",completedAt:Date.UTC(2026,11,15,12)}]');
  const render = run("home()");
  const index = render.match(/<section class="health-index"[\s\S]+?<\/section>/)?.[0];
  assert.ok(index);
  assert.match(index, /pathLength="100" stroke-dasharray="82 100"/);
  assert.match(index, /<strong>82<\/strong><span>из 100<\/span>/);
  assert.match(index, /\+6 баллов/);
  const values = [...index.matchAll(/<li><span>[^<]+<\/span><strong>(\d+)<\/strong><\/li>/g)]
    .map(match => Number(match[1]));
  assert.deepEqual(values, [76,77,76,79,80,79,82]);
  assert.match(index, /aria-label="Индекс по дням"/);
  assert.doesNotMatch(index, /NaN|<script/);
});
