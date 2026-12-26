// Настоящие сайты, без входа: node tests/live.mjs [часть названия]. Что открылось под каждой точкой, печатает таблицей.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { launch, sleep } from "./cdp.mjs";

const SITES = {
  shiki: "https://shikimori.io/animes/52991-sousou-no-frieren",
  shikilist: "https://shikimori.io/animes",
  pixiv: "https://www.pixiv.net/ranking.php?mode=daily&content=illust",
  pixivart: "https://www.pixiv.net/en/artworks/59580629",
  google: "https://www.google.com/search?q=red+panda&udm=2&hl=ru",
  youtube: "https://www.youtube.com/@BlenderOfficial/videos",
  watch: "https://www.youtube.com/watch?v=aqz-KE-bpKQ",
  telegram: "https://t.me/s/durov",
  wiki: "https://ru.wikipedia.org/wiki/Малая_панда",
  habr: "https://habr.com/ru/articles/",
  unsplash: "https://unsplash.com/",
};
const only = process.argv.slice(2);
const OUT = process.env.LUPA_OUT;
if (OUT) mkdirSync(OUT, { recursive: true });
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const b = await launch({ online: true });
const { id } = await b.send("Extensions.loadUnpacked", { path: SRC });
const STATE = `(()=>{const h=document.querySelector('[aria-label="Просмотр картинки"]')||[...document.querySelectorAll('dialog')].map(d=>d.querySelector('[aria-label="Просмотр картинки"]')).find(Boolean);if(!h)return null;const p=chrome.dom.openOrClosedShadowRoot(h).querySelector('.pic'),e=p.lastElementChild,r=p.getBoundingClientRect();return {mode:LupaView.mode,kind:e?.localName||'-',nat:(e?.naturalWidth||e?.width||0)+'x'+(e?.naturalHeight||e?.height||0),box:Math.round(r.width)+'x'+Math.round(r.height),src:(e?.src||'').slice(0,110)}})()`;
await Promise.all(Object.entries(SITES).filter(([n]) => !only.length || only.includes(n)).map(async ([name, url]) => {
  const out = [];
  const say = (...a) => out.push(a.join(" "));
  try {
    const { targetId } = await b.send("Target.createTarget", { url: "about:blank", newWindow: true, width: 1400, height: 900 });
    const { sessionId: sid } = await b.send("Target.attachToTarget", { targetId, flatten: true });
    let world = null;
    const errs = [];
    b.on((m) => {
      if (m.sessionId !== sid) return;
      if (m.method === "Runtime.executionContextCreated" && m.params.context.name === "Лупа" && m.params.context.auxData.frameId === targetId) world = m.params.context.id;
      if (m.method === "Runtime.exceptionThrown" && JSON.stringify(m.params).includes(id)) errs.push(m.params.exceptionDetails.exception?.description);
    });
    await b.send("Runtime.enable", {}, sid);
    await b.send("Emulation.setFocusEmulationEnabled", { enabled: true }, sid);
    await b.send("Network.enable", {}, sid);
    await b.send("Network.setUserAgentOverride", { userAgent: b.version.userAgent.replace("Headless", ""), acceptLanguage: "ru,en" }, sid);
    const ev = async (expression) => { const r = await b.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, contextId: world }, sid); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
    await b.send("Page.navigate", { url }, sid);
    await sleep(9000);
    await ev(`document.querySelectorAll('video').forEach(v=>{v.muted=true;v.pause()});scrollTo(0,${name==='watch'?0:250})`);
    await sleep(1200);
    // картинки Pixiv через VPN идут долго
    for (let i = 0; i < 80 && /^pixiv/.test(name); i++) {
      if (await ev("[...document.images].filter(i=>i.src.includes('i.pximg.net')&&i.naturalWidth>90&&i.getBoundingClientRect().top<innerHeight).length>2")) break;
      await sleep(500);
    }
    say(`== ${name}: ${await ev("document.title")}`);
    const points = await ev(`(()=>{const out=[];const add=(e,t)=>{const r=e.getBoundingClientRect();const x=r.left+r.width/2,y=r.top+r.height*.4;if(r.width<36||r.height<30||x<0||y<0||x>innerWidth||y>innerHeight||out.some(o=>Math.hypot(o.x-x,o.y-y)<60))return;out.push({x,y,s:r.width*r.height,t:t+' '+Math.round(r.width)+'x'+Math.round(r.height)})};document.querySelectorAll('img').forEach(e=>add(e,'img'));document.querySelectorAll('body *').forEach(e=>{if(getComputedStyle(e).backgroundImage.includes('url('))add(e,'bg')});return out.sort((a,b)=>b.s-a.s).slice(0,6).concat([...document.querySelectorAll('#movie_player video')].map(v=>{const r=v.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/3,t:'сам ролик'}}),[{x:innerWidth-30,y:innerHeight-30,t:'край'}])})()`);
    let n = 0;
    for (const p of points) {
      const mv = (x, y) => b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }, sid);
      const key = (type, k = {}) => b.send("Input.dispatchKeyEvent", { type, key: "я", code: "KeyZ", windowsVirtualKeyCode: 90, ...k }, sid);
      await mv(p.x - 4, p.y); await mv(p.x, p.y); await sleep(150);
      await key("rawKeyDown"); const first = await ev(STATE); await key("keyUp");
      await sleep(/^pixiv/.test(name) ? 5000 : 1800);
      const s = await ev(STATE);
      say(`${p.t.padEnd(14)} сразу: ${first ? first.kind + " " + first.nat + " → " + first.box : "—"} | потом: ${s ? `${s.kind} ${s.nat} → ${s.box} ${s.src}` : "—"}`);
      if (!s && p.t !== "край") {
        say("   под точкой: " + (await ev(`document.elementsFromPoint(${p.x},${p.y}).slice(0,6).map(e=>e.localName+'.'+String(e.className?.baseVal??e.className).slice(0,30)+' '+getComputedStyle(e).backgroundColor).join(' > ')`)));
        if (OUT && !out.miss) (out.miss = 1), writeFileSync(join(OUT, `live-${name}-miss.png`), Buffer.from((await b.send("Page.captureScreenshot", { format: "png" }, sid)).data, "base64"));
      }
      if (s && OUT && n++ < 2) writeFileSync(join(OUT, `live-${name}-${n}.png`), Buffer.from((await b.send("Page.captureScreenshot", { format: "png" }, sid)).data, "base64"));
      for (const type of ["rawKeyDown", "keyUp"]) await key(type, { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
      await sleep(400);
      if (await ev(STATE)) say("  НЕ ЗАКРЫЛАСЬ");
    }
    if (points.length < 2 && OUT) writeFileSync(join(OUT, `live-${name}.png`), Buffer.from((await b.send("Page.captureScreenshot", { format: "png" }, sid)).data, "base64"));
    say(errs.length ? "ОШИБКИ " + errs.join("; ") : "ошибок нет");
    await b.send("Target.closeTarget", { targetId });
  } catch (e) {
    say(`${name}: ${e.message}`);
  }
  console.log(out.join("\n") + "\n");
}));
await b.close();
