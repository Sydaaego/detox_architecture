import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { coaches, linkedClientId } from "./2026-12-16/first-day/coach-bridge.js";

const html = await readFile(new URL("./trainer.html", import.meta.url), "utf8");
const script = html.match(/<script type="module">([\s\S]+)<\/script>/)[1];
const body = script.replace(/^import .+;$/gm, "");
const model = body.slice(0, body.indexOf("const portraits ="));

function run(code) {
  return vm.runInNewContext(model + "\n" + code, { coaches, linkedClientId });
}

test("program compiles and uses the existing brand asset", async () => {
  assert.doesNotThrow(() => new vm.Script(body));
  const tag = html.match(/<img class="brand-mark"[^>]+>/)?.[0];
  assert.match(tag, /width="112" height="53"/);
  assert.match(tag, /data-source="site3\/img\/logo-mark\.png"/);
  const bytes = tag.match(/data:image\/webp;base64,([A-Za-z0-9+/=]+)/)?.[1];
  const brand = await readFile(new URL("./img/logo-mark.webp", import.meta.url));
  assert.deepEqual(Buffer.from(bytes, "base64"), brand);
});

test("roster orders attention before a plan review and counts the same rows", () => {
  assert.equal(run(`
    listFor(fresh(),defaultActor())
      .map(row=>[row.client.id,row.priority,row.done,row.count].join(":")).join("|")
  `), "dmitry:2:3:7|olga:1:5:7|alexey:0:6:7");
  assert.equal(run('listFor(fresh(),{role:"coach",id:"empty"}).length'), 0);
});

test("a day off and a queued check-in are treated separately from missed days", () => {
  assert.equal(run(`
    const client=fresh().clients.dmitry;
    client.week=["done","rest","done","missed","queued","today","future"];
    const {done,count,priority,reason}=metrics(client);
    [done,count,priority,reason].join("|")
  `), "2|6|0|Ждём синхронизации");
  assert.equal(run(`
    const client=fresh().clients.dmitry;
    markToday(client,false) && client.week[5]==="queued" && !markToday(client,true)
  `), true);
});

test("an invitation is idempotent and a second coach cannot replace the existing one", () => {
  assert.equal(run(`
    const state=fresh();
    const first=claimInvite(state,"empty");
    const repeated=claimInvite(state,"empty");
    first===repeated && claimInvite(state,"guest")===null &&
    claimInvite(state,"unknown")===null &&
    listFor(state,{role:"coach",id:"empty"}).length===1
  `), true);
});

test("another coach and a revoked coach cannot open a client by their ID", () => {
  assert.equal(run(`
    const state=fresh();
    const denied=clientFor(state,{role:"coach",id:"guest"},"olga")===null;
    const client=clientFor(state,defaultActor(),"olga");
    client.revoked=true;
    denied && clientFor(state,defaultActor(),"olga")===null &&
    clientFor(state,{role:"client",id:"olga"},"olga")===client &&
    listFor(state,defaultActor()).length===2
  `), true);
});

test("a plan update needs a reason and the client decides which version takes effect", () => {
  assert.equal(run(`
    const client=fresh().clients.olga;
    const items={...starterPlan,meals:"Завтрак подготовлен заранее."};
    const rejectedWithoutReason=!offerPlan(client,items,"");
    const rejectedUnchanged=!offerPlan(client,{...starterPlan},"Без изменений");
    const staged=offerPlan(client,items,"Обсудили завтрак.");
    const activeWhilePending=activePlan(client).number;
    const blockedDuplicate=!offerPlan(client,items,"Повтор.");
    const wrongVersion=!answerPlan(client,99,"accepted");
    const accepted=answerPlan(client,2,"accepted");
    const another=offerPlan(client,{...items,advice:"Отдых в пятницу."},"Поменяли график.");
    const rejected=answerPlan(client,3,"rejected");
    rejectedWithoutReason&&rejectedUnchanged&&staged&&activeWhilePending===1&&blockedDuplicate&&wrongVersion&&
    accepted&&another&&rejected&&activePlan(client).number===2&&client.versions[2].status==="rejected"&&!client.needsReview
  `), true);
});

test("the linked client's schedule offers a valid new time through the same revision flow", () => {
  assert.equal(run(`
    const client = {
      id: linkedClientId,
      versions: [{number:1,items:{walkTime:"10:00"},status:"accepted"}]
    };
    const invalid = !offerPlan(client,{walkTime:"27:00"},"Новая договорённость");
    const same = !offerPlan(client,{walkTime:"10:00"},"Новая договорённость");
    const proposed = offerPlan(client,{walkTime:"17:30"},"Новая договорённость");
    const unchanged = activePlan(client).items.walkTime === "10:00";
    invalid && same && proposed && unchanged && pendingPlan(client).items.walkTime === "17:30"
  `), true);
});
