// Сквозная проверка в настоящем Chrome без окна: node tests/run.mjs. В сеть не ходит.
// Снимки: LUPA_OUT=папка. Одна часть: LUPA_PART=1…4.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { launch, sleep } from "./cdp.mjs";

// Части независимы и идут одновременно, у каждой свой Chrome и свой сервер
if (!process.env.LUPA_PART) {
  const res = await Promise.all([1, 2, 3, 4].map((n) => new Promise((r) => {
    const c = spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, LUPA_PART: String(n) } });
    let out = "";
    for (const st of [c.stdout, c.stderr]) st.on("data", (d) => (out += d));
    c.on("exit", (code) => (console.log(out.trim()), r(code)));
  })));
  process.exit(res.some(Boolean) ? 1 : 0);
}
const PART = +process.env.LUPA_PART;
const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = process.env.LUPA_OUT;
if (OUT) mkdirSync(OUT, { recursive: true });

// — картинки: PNG нужного размера и цвета
const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
function png(w, h, [r, g, b]) {
  const row = Buffer.alloc(1 + w * 3);
  const raw = Buffer.concat(Array.from({ length: h }, (_, y) => { for (let x = 0; x < w; x++) { const k = ((x >> 5) + (y >> 5)) & 1 ? 1 : 0.7; row[1 + x * 3] = r * k; row[2 + x * 3] = g * k; row[3 + x * 3] = b * k; } return Buffer.from(row); }));
  const chunk = (t, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length); o.write(t, 4); d.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + d.length)), 8 + d.length); return o; };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const cache = {};
// адрес: /i/300x200-c84.png (цвет hex-цифрами), ?slow=мс, ?ref=узел — отдать только ему
const image = (p) => { const m = /^\/i\/(\d+)x(\d+)-(\w)(\w)(\w)\.png$/.exec(p); return m && (cache[p] ||= png(+m[1], +m[2], m.slice(3).map((c) => parseInt(c, 16) * 17))); };

const PORT = { v: 0 };
const H = (h) => `http://${h}.test:${PORT.v}`;
const LOG = `<script>window.keys=[];for(const t of ['keydown','keyup'])addEventListener(t,e=>keys.push(t+':'+e.code+(e.repeat?':r':'')));window.clicks=0;addEventListener('click',()=>clicks++);window.wheels=0;addEventListener('wheel',()=>wheels++,{passive:true})</script>`;
const page = (body, head = "") => `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>Стенд</title>${LOG}${head}<style>body{margin:0;padding:40px;font:16px system-ui;height:3000px;background:#f4f1ea}img{display:block}</style></head><body>${body}</body></html>`;
const S = 'src="/i/300x200-c84.png" width="300" height="200"';
const PAGES = {
  "/plain": () => page(`<img id="a" ${S}><input id="t" style="margin-top:20px"><div id="ce" contenteditable>текст</div><p id="p">Просто текст без картинок</p>`),
  "/srcset": () => page(`<img id="a" ${S} srcset="/i/300x200-c84.png 300w, /i/1500x1000-4a8.png?slow=400 1500w" sizes="300px">`),
  "/link": () => page(`<a href="/i/1200x1200-48c.png"><img id="a" ${S}></a>`),
  "/broken": () => page(`<a href="/none.jpg"><img id="a" ${S} data-large="/none2.jpg"></a>`),
  "/cover": () => page(`<div style="position:relative;width:300px;height:200px"><img id="a" ${S}><a href="#go" style="position:absolute;inset:0;background:linear-gradient(transparent,rgb(0 0 0/.5))"></a></div>`),
  "/silent": () => page(`<div style="width:300px;height:200px;background:#fff"><img id="a" ${S} style="pointer-events:none"></div>`),
  "/bg": () => page(`<div id="a" style="width:300px;height:200px;background:url(/i/900x600-84c.png) center/cover"></div>`),
  "/bgbad": () => page(`<div id="a" style="width:300px;height:200px;background:url(/none.png) center/cover"></div>`),
  "/play": () => page(`<div style="position:relative;width:300px;height:200px"><img id="a" ${S}><i style="position:absolute;inset:0;background:url(/i/64x64-fff.png) center no-repeat"></i></div>`),
  "/playbtn": () => page(`<div style="position:relative;width:300px;height:200px"><img id="a" ${S}><i style="position:absolute;left:75px;top:50px;width:68px;height:48px;background:url(/i/64x64-fff.png) center no-repeat"></i></div>`),
  "/dim": () => page(`<div style="position:relative;width:300px;height:200px"><img id="a" ${S}><i style="position:absolute;inset:0;background:oklab(0 0 0 / .3)"></i><i style="position:absolute;inset:0;background:#000;opacity:.4"></i></div>`),
  "/svglazy": () => page(`<img id="a" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='3' height='2'/%3E" data-src="/i/900x600-2a6.png" width="300" height="200">`),
  "/dense": () => page(`<img id="a" src="/i/400x267-c84.png" srcset="/i/400x267-c84.png 400w, /i/800x533-4a8.png 800w" sizes="300px" width="300" height="200" title="x" data-original-title="Фото. Автор" data-zoom="1.5" data-url="/story.html">`),
  "/dead": () => page(`<img id="a" src="/none.png" width="300" height="200" style="background:#ccc">`),
  "/tile": () => page(`<div id="a" style="width:300px;height:200px;background:url(/i/64x64-84c.png)"></div>`),
  "/wall": () => page(`<img id="a" ${S}><div style="position:fixed;left:0;top:0;width:600px;height:500px;background:#fff">Окно сайта</div>`),
  "/icon": () => page(`<img id="a" src="/i/48x48-c84.png" width="24" height="24" style="position:absolute;left:138px;top:108px">`),
  "/ava": () => page(`<button style="border:0;padding:0;position:absolute;left:138px;top:108px"><img id="a" src="/i/88x88-c84.png" width="24" height="24" style="border-radius:50%"></button>`),
  "/badge": () => page(`<div style="position:relative;width:300px;height:200px"><img id="a" ${S}><img src="/i/88x88-fff.png" width="24" height="24" style="position:absolute;left:138px;top:88px"></div>`),
  "/spacer": () => page(`<img id="a" src="/i/1x1-c84.png" width="300" height="200">`),
  "/lazy": () => page(`<img id="a" src="/i/1x1-c84.png" data-src="/i/900x600-2a6.png" width="300" height="200">`),
  "/shadow": () => page(`<x-a></x-a><script>customElements.define('x-a',class extends HTMLElement{connectedCallback(){this.attachShadow({mode:'closed'}).innerHTML='<div><img ${S}></div>'}})</script>`),
  "/svg": () => page(`<svg width="300" height="200" style="display:block"><image href="/i/900x600-84c.png" width="300" height="200"/></svg>`),
  "/svgimg": () => page(`<img id="a" src="/v.svg" width="150" height="100">`),
  "/picture": () => page(`<picture><source media="(max-width:10px)" srcset="/i/2000x500-f00.png"><source srcset="/i/300x200-c84.png, /i/600x400-0a0.png 2x"><img id="a" ${S}></picture>`),
  "/csp": () => page(`<a href="${H("b")}/i/1200x800-48c.png"><img id="a" ${S}></a>`),
  "/blob": () => page(`<img id="a" width="300" height="200"><script>fetch('/i/600x400-c84.png').then(r=>r.blob()).then(b=>{a.src=URL.createObjectURL(b);a.onload=()=>{URL.revokeObjectURL(a.src);window.ready=1}})</script>`),
  "/ref": () => page(`<img id="a" src="${H("b")}/i/300x200-c84.png?ref=a" width="300" height="200">`),
  "/hostile": () => page(`<img id="a" ${S}>`, `<style>div{display:none!important;transform:scale(.1)!important}*{filter:invert(1);opacity:.5!important;max-width:120px!important;border:5px solid red}html{transform:translateZ(0)}</style>`),
  "/dialog": () => page(`<dialog id="d"><img id="a" ${S}></dialog><script>d.showModal();d.onclick=()=>d.close()</script>`),
  "/full": () => page(`<div id="f" style="background:#222"><img id="a" ${S}></div>`),
  "/frame": () => page(`<input id="t"><iframe id="fr" src="${H("b")}/inner" style="display:block;width:220px;height:160px;border:0"></iframe><img id="a" ${S}>`),
  "/frameref": () => page(`<iframe id="fr" src="${H("b")}/innerref" style="display:block;width:220px;height:160px;border:0"></iframe>`),
  "/frameblob": () => page(`<iframe id="fr" src="${H("b")}/innerblob" style="display:block;width:220px;height:160px;border:0"></iframe>`),
  "/inner": () => page(`<img src="/i/200x140-c84.png" srcset="/i/200x140-c84.png, /i/1400x980-2a6.png 3x" width="200" height="140">`).replace("padding:40px", "padding:0"),
  "/innerref": () => page(`<img src="/i/200x140-c84.png?ref=b" width="200" height="140">`).replace("padding:40px", "padding:0"),
  "/innerblob": () => page(`<img id="a" width="200" height="140"><script>fetch('/i/800x560-c84.png').then(r=>r.blob()).then(b=>{a.src=URL.createObjectURL(b)})</script>`).replace("padding:40px", "padding:0"),
};
const asked = [];
const server = createServer(async (q, s) => {
  const u = new URL(q.url, "http://x");
  const im = image(u.pathname);
  asked.push({ path: q.url, ref: q.headers.referer || "" });
  if (im) {
    const ref = u.searchParams.get("ref");
    if (ref && !(q.headers.referer || "").startsWith(H(ref))) return s.writeHead(403).end();
    await sleep(+u.searchParams.get("slow") || 0);
    return s.writeHead(200, { "content-type": "image/png", "cache-control": ref ? "no-store" : "max-age=600" }).end(im);
  }
  if (u.pathname === "/v.svg") return s.writeHead(200, { "content-type": "image/svg+xml" }).end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 20"><rect width="30" height="20" fill="#258"/></svg>');
  const p = PAGES[u.pathname];
  if (!p) return s.writeHead(404, { "content-type": "text/html" }).end("нет");
  s.writeHead(200, { "content-type": "text/html; charset=utf-8", ...(u.pathname === "/csp" ? { "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; require-trusted-types-for 'script'" } : {}) }).end(p());
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
PORT.v = server.address().port;

// копия: проверка обновления меняет версию в manifest.json
const EXT = mkdtempSync(join(tmpdir(), "lupa-ext-"));
for (const f of ["manifest.json", "background.js", "core.js", "find.js", "view.js", "page.js", "popup", "icons"]) cpSync(join(SRC, f), join(EXT, f), { recursive: true });

// подставной щелчок не даёт права на вкладку (activeTab), как даёт настоящий, поэтому в копии оно есть сразу
const manifest = (o) => writeFileSync(join(EXT, "manifest.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(SRC, "manifest.json"), "utf8")), host_permissions: ["<all_urls>"], ...o }));
manifest({});

const b = await launch();
let failed = 0;
const ok = (name, cond, extra = "") => {
  if (!cond) failed++;
  console.log(`${cond ? "ok  " : "FAIL"} ${name}${cond ? "" : " " + JSON.stringify(extra)}`);
};
const targets = new Map();
const worlds = new Map();
const errors = [];
b.on((m) => {
  if (m.method === "Target.attachedToTarget") {
    const { sessionId, targetInfo } = m.params;
    targets.set(sessionId, targetInfo);
    b.send("Runtime.enable", {}, sessionId).catch(() => {});
    b.send("Log.enable", {}, sessionId).catch(() => {});
    if (targetInfo.type === "page") b.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sessionId).catch(() => {});
  } else if (m.method === "Target.detachedFromTarget") targets.delete(m.params.sessionId);
  else if (m.method === "Runtime.executionContextCreated" && m.params.context.name === "Лупа") worlds.set(m.sessionId, m.params.context.id);
  else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
});
const ev = async (sid, expression, contextId) => {
  const r = await b.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true, ...(contextId ? { contextId } : {}) }, sid);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v || Date.now() > end) return v;
    await sleep(40);
  }
};
const find = (pred) => until(async () => { for (const [sid, t] of [...targets].reverse()) if (pred(t)) return sid; });
const shot = async (sid, name) => {
  if (!OUT) return;
  await sleep(250);
  const { data } = await b.send("Page.captureScreenshot", { format: "png" }, sid);
  writeFileSync(join(OUT, name + ".png"), Buffer.from(data, "base64"));
};
// что сейчас в просмотре: null — закрыт
const STATE = `(()=>{const h=[...document.querySelectorAll('[aria-label="Просмотр картинки"]')].at(-1);if(!h)return null;const p=chrome.dom.openOrClosedShadowRoot(h).querySelector('.pic');const e=p.lastElementChild,r=p.getBoundingClientRect();return {mode:LupaView.mode,kind:e?.localName||'',nat:e?.naturalWidth||e?.width||0,src:e?.src||'',w:Math.round(r.width),h:Math.round(r.height),x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2),W:document.documentElement.clientWidth,seen:h.checkVisibility({opacityProperty:true}),top:h.matches(':popover-open')}})()`;
const see = (sid) => ev(sid, STATE, worlds.get(sid));
const key = (sid, type, o = {}) => b.send("Input.dispatchKeyEvent", { type, key: "z", code: "KeyZ", windowsVirtualKeyCode: 90, ...(type === "keyDown" ? { text: o.key || "z" } : {}), ...o }, sid);
const tap = async (sid, o = {}) => { await key(sid, "keyDown", o); await sleep(60); await key(sid, "keyUp", o); };
const ESC = { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, text: "" };
const mouse = (sid, type, x, y, o = {}) => b.send("Input.dispatchMouseEvent", { type, x, y, ...o }, sid);
const move = (sid, x, y) => mouse(sid, "mouseMoved", x, y);
const press = async (sid, x, y, n = 1) => { for (const t of ["mousePressed", "mouseReleased"]) await mouse(sid, t, x, y, { button: "left", clickCount: n }); };
const wheel = (sid, x, y, dy, o = {}) => mouse(sid, "mouseWheel", x, y, { deltaX: 0, deltaY: dy, ...o });
const big = (sid, w) => until(async () => { const s = await see(sid); return s && s.kind === "img" && s.nat === w && s; });
const gone = (sid) => until(async () => !(await see(sid)));

let ext, sw;
const open = async (path, { x = 150, y = 120, host = "a" } = {}) => {
  const { targetId } = await b.send("Target.createTarget", { url: `http://${host}.test:${PORT.v}${path}`, newWindow: true, width: 1200, height: 800 });
  const sid = await find((t) => t.targetId === targetId);
  await until(() => worlds.get(sid));
  await until(() => ev(sid, "document.readyState==='complete'"));
  await move(sid, x - 5, y);
  await move(sid, x, y);
  await sleep(120);
  return { sid, close: async () => { await b.send("Target.closeTarget", { targetId }); await sleep(60); } };
};
// одна страница — один щелчок: что открылось
const one = async (path, o = {}) => {
  const p = await open(path, o);
  if (o.ready) await until(() => ev(p.sid, "window.ready"));
  await tap(p.sid);
  return p;
};

try {
  ext = (await b.send("Extensions.loadUnpacked", { path: EXT })).id;
  await b.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  await b.send("Target.setDiscoverTargets", { discover: true });
  // без режима разработчика перезапущенное расширение из папки остаётся выключенным
  const cx = await b.send("Target.createTarget", { url: "chrome://extensions" });
  const cs = await find((t) => t.targetId === cx.targetId);
  await until(() => ev(cs, "!!chrome.developerPrivate").catch(() => false));
  await ev(cs, "chrome.developerPrivate.updateProfileConfiguration({inDeveloperMode:true}).then(()=>1)");
  await b.send("Target.closeTarget", { targetId: cx.targetId });
  sw = await find((t) => t.type === "service_worker" && t.url.includes(ext));
  await sleep(300);
  let p, s, t;

  if (PART === 1) {
    console.log("— пока не нажали, ничего нет");
    p = await open("/plain", { x: 20, y: 700 });
    await ev(p.sid, "window.html=document.documentElement.outerHTML;window.muts=0;new MutationObserver(m=>muts+=m.length).observe(document,{subtree:true,childList:true,attributes:true});1");
    for (let i = 0; i < 12; i++) await move(p.sid, 20 + i * 25, 40 + i * 20);
    await move(p.sid, 150, 120); await sleep(200);
    ok("мышь над картинкой: страница не изменилась", await ev(p.sid, "muts===0&&html===document.documentElement.outerHTML"));

    console.log("— удержание");
    await ev(p.sid, "scrollTo(0,30)"); await sleep(150);
    await key(p.sid, "keyDown"); s = await see(p.sid);
    ok("видна сразу на нажатии", s?.mode === "hold" && s.w > 0 && s.seen && s.top, s);
    for (let i = 0; i < 12; i++) { await key(p.sid, "keyDown", { autoRepeat: true }); await sleep(35); }
    s = await see(p.sid);
    ok("автоповтор ничего не меняет", s?.mode === "hold" && s.w === 600 && s.h === 400, s);
    await shot(p.sid, "hold");
    ok("под курсором по-прежнему картинка сайта", await ev(p.sid, "a.matches(':hover')"));
    await key(p.sid, "keyUp");
    ok("отпустили — исчезла", !(await see(p.sid)));
    t = await ev(p.sid, "({k:keys,y:scrollY})");
    ok("сайт нажатия не видел, прокрутка на месте", t.k.length === 0 && t.y === 30, t);
    await sleep(400);
    ok("следов на странице нет", await ev(p.sid, "html===document.documentElement.outerHTML"));

    console.log("— короткое нажатие и русская раскладка");
    await tap(p.sid, { key: "я" }); s = await see(p.sid);
    ok("осталась открытой", s?.mode === "stay", s);
    await key(p.sid, "keyDown", { ...ESC }); await key(p.sid, "keyUp", { ...ESC });
    ok("Esc закрывает, сайту не достаётся", !(await see(p.sid)) && (await ev(p.sid, "keys.length")) === 0, await ev(p.sid, "keys"));
    await key(p.sid, "keyDown", { ...ESC }); await key(p.sid, "keyUp", { ...ESC });
    ok("следующий Esc — сайту", (await ev(p.sid, "keys.join()")) === "keydown:Escape,keyup:Escape", await ev(p.sid, "keys"));
    await tap(p.sid);
    ok("Z сразу после закрытия открывает снова", (await see(p.sid))?.mode === "stay");
    await tap(p.sid);
    ok("повторная Z закрывает", !(await see(p.sid)));
    await tap(p.sid); await key(p.sid, "keyDown"); for (let i = 0; i < 5; i++) await key(p.sid, "keyDown", { autoRepeat: true });
    ok("удержание при закрытии не открывает снова", !(await see(p.sid))); await key(p.sid, "keyUp");

    console.log("— колесо, щипок, перетаскивание, щелчок");
    await sleep(450); await tap(p.sid); await until(async () => (await see(p.sid))?.kind === "img"); await sleep(200);
    const s0 = await see(p.sid);
    const px = s0.x + 200, py = s0.y - 100;
    await wheel(p.sid, px, py, -100); await sleep(80); s = await see(p.sid);
    const rel = (v) => [(px - v.x) / v.w, (py - v.y) / v.h];
    ok("колесо приближает к точке под курсором", s.w > s0.w * 1.15 && Math.abs(rel(s)[0] - rel(s0)[0]) < 0.01 && Math.abs(rel(s)[1] - rel(s0)[1]) < 0.01, [s0, s]);
    await wheel(p.sid, px, py, -8, { modifiers: 2 }); await sleep(80); t = await see(p.sid);
    ok("щипок приближает, страница не масштабируется", t.w > s.w && (await ev(p.sid, "visualViewport.scale")) === 1, [s, t]);
    await mouse(p.sid, "mousePressed", t.x, t.y, { button: "left", clickCount: 1 });
    await mouse(p.sid, "mouseMoved", t.x + 60, t.y + 40, { button: "left", buttons: 1 }); await mouse(p.sid, "mouseReleased", t.x + 60, t.y + 40, { button: "left", clickCount: 1 });
    s = await see(p.sid);
    ok("перетаскивание двигает и не закрывает", s && Math.abs(s.x - t.x - 60) <= 1 && Math.abs(s.y - t.y - 40) <= 1, [t, s]);
    await press(p.sid, s.x, s.y); await sleep(50);
    ok("щелчок по картинке её не закрывает", !!(await see(p.sid)));
    for (let i = 0; i < 8; i++) await wheel(p.sid, 600, 400, 120);
    await sleep(80); s = await see(p.sid);
    ok("отдалили — вписана и посередине", s.w === s0.w && s.x === s0.x, s);
    await press(p.sid, 6, 400); await press(p.sid, 6, 400, 2); await sleep(50);
    t = await ev(p.sid, "({c:clicks,w:wheels,y:scrollY})");
    ok("щелчок мимо закрывает; щелчки и колесо сайту не достались", !(await see(p.sid)) && t.c === 0 && t.w === 0 && t.y === 30, t);
    await sleep(500); await press(p.sid, 400, 600); await wheel(p.sid, 400, 600, 100); await sleep(200);
    t = await ev(p.sid, "({c:clicks,w:wheels,y:scrollY})");
    ok("после закрытия мышь снова у сайта", t.c === 1 && t.w === 1 && t.y > 30, t);
    await ev(p.sid, "scrollTo(0,0);keys.length=0");

    await sleep(200); await move(p.sid, 150, 120); await sleep(80); await key(p.sid, "keyDown"); await key(p.sid, "keyDown", ESC); await key(p.sid, "keyUp", ESC);
    await key(p.sid, "keyDown", { autoRepeat: true }); await key(p.sid, "keyUp");
    ok("Esc при удержании закрывает, остаток нажатия сайту не достаётся", !(await see(p.sid)) && (await ev(p.sid, "keys.length")) === 0, await ev(p.sid, "keys")); await sleep(450);

    console.log("— действия самого сайта");
    await ev(p.sid, "window.mm=0;addEventListener('mousemove',()=>mm++,true);window.cc=0;document.addEventListener('click',()=>cc++);window.w0=window.clicks;1");
    await tap(p.sid); await until(() => see(p.sid)); await ev(p.sid, "mm=0;document.body.click()");
    await move(p.sid, 300, 300); await move(p.sid, 320, 300);
    t = await ev(p.sid, "({mm,cc})"); ok("щелчок из кода сайта проходит, движения мыши до сайта не доходят", t.cc === 1 && t.mm === 0, t);
    await ev(p.sid, "document.querySelector('[aria-label=\"Просмотр картинки\"]').remove()"); await sleep(50);
    await wheel(p.sid, 300, 300, 40); await sleep(450); const y0 = await ev(p.sid, "scrollY"); await wheel(p.sid, 300, 300, 60); await sleep(250);
    ok("сайт сам убрал просмотр — колесо снова работает", (await ev(p.sid, "scrollY")) > y0, y0); await ev(p.sid, "scrollTo(0,0);keys.length=0"); await sleep(300);

    console.log("— Z там, где она не наша");
    await sleep(200); await move(p.sid, 150, 120); await ev(p.sid, "t.focus()"); await tap(p.sid);
    ok("в поле ввода печатается", !(await see(p.sid)) && (await ev(p.sid, "t.value")) === "z");
    await ev(p.sid, "ce.focus()"); await tap(p.sid);
    ok("в contenteditable печатается", !(await see(p.sid)) && /z/.test(await ev(p.sid, "ce.textContent")));
    await ev(p.sid, "document.activeElement.blur();keys.length=0");
    for (const m of [1, 2, 4, 8]) { await key(p.sid, "rawKeyDown", { modifiers: m, text: undefined }); await key(p.sid, "keyUp", { modifiers: m }); }
    ok("с Ctrl, Alt, Shift, ⌘ не срабатывает", !(await see(p.sid)) && (await ev(p.sid, "keys.length")) === 8, await ev(p.sid, "keys"));
    await ev(p.sid, "keys.length=0"); await move(p.sid, 900, 500); await sleep(80); await tap(p.sid);
    ok("картинки нет — Z достаётся сайту", !(await see(p.sid)) && (await ev(p.sid, "keys.join()")) === "keydown:KeyZ,keyup:KeyZ", await ev(p.sid, "keys"));

    console.log("— не залипает");
    await move(p.sid, 150, 120); await sleep(80); await key(p.sid, "keyDown");
    await ev(p.sid, "window.dispatchEvent(new Event('blur'))");
    ok("окно потеряло фокус — исчезла", !(await see(p.sid)));
    await key(p.sid, "keyUp"); await sleep(450);
    await key(p.sid, "keyDown");
    await key(p.sid, "keyDown", { key: "Meta", code: "MetaLeft", windowsVirtualKeyCode: 91, text: "", modifiers: 4 });
    ok("⌘ во время удержания — исчезла", !(await see(p.sid)));
    await key(p.sid, "keyUp"); await sleep(450);
    await move(p.sid, 150, 120); await key(p.sid, "keyDown");
    const q = await b.send("Target.createTarget", { url: "about:blank" }); // новая вкладка поверх
    await b.send("Target.activateTarget", { targetId: q.targetId }); await until(async () => !(await see(p.sid)), 2000);
    ok("переключили вкладку — исчезла", !(await see(p.sid)));
    await b.send("Target.closeTarget", { targetId: q.targetId });
    await p.close();
  }

  if (PART === 2) {
    console.log("— какая картинка");
    const cases = [
      ["крупная из srcset", "/srcset", 1500],
      ["ссылка на файл", "/link", 1200],
      ["под прозрачной ссылкой", "/cover", 300],
      ["pointer-events: none", "/silent", 300],
      ["фон-картинка", "/bg", 900],
      ["отложенная загрузка", "/lazy", 900],
      ["под значком «Играть»", "/play", 300],
      ["аватарка 24×24, сама 88×88", "/ava", 88],
      ["под мелким значком-картинкой", "/badge", 300],
      ["под маленькой кнопкой «Играть»", "/playbtn", 300],
      ["под полупрозрачным затемнением", "/dim", 300],
      ["заглушка SVG, за ней фото", "/svglazy", 900],
      ["закрытый shadow DOM", "/shadow", 300],
      ["SVG image", "/svg", 900],
      ["picture: крупная из подходящего source", "/picture", 600],
      ["строгая CSP и Trusted Types, крупная с другого сайта", "/csp", 1200],
      ["файл отдают только своему сайту (Referer)", "/ref", 300],
    ];
    for (const [name, path, w] of cases) { p = await one(path); s = await big(p.sid, w); ok(name, s?.mode === "stay" && s.seen, s || (await see(p.sid))); await p.close(); }
    p = await open("/dense"); await b.send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 800, deviceScaleFactor: 2, mobile: false }, p.sid); await ev(p.sid, "location.reload()"); await sleep(700); worlds.get(p.sid);
    await move(p.sid, 149, 120); await move(p.sid, 150, 120); await sleep(120); asked.length = 0; await tap(p.sid); s = await big(p.sid, 800); await sleep(300); s = await see(p.sid);
    ok("экран 2×: уже загруженная крупная не меняется на мелкую, лишних запросов нет", s?.nat === 800 && !asked.some((x) => !x.path.startsWith("/i/")), [s, asked]); await p.close();
    p = await one("/svgimg"); s = await until(async () => { const v = await see(p.sid); return v?.kind === "img" && v; });
    ok("SVG растягивается на всё окно", s?.h > 600 && Math.abs(s.w / s.h - 1.5) < 0.02, s); await p.close();
    p = await open("/srcset"); await key(p.sid, "keyDown"); s = await see(p.sid);
    ok("сначала то, что уже загружено", s?.kind === "canvas" && s.nat === 300 && s.w === 600, s);
    s = await big(p.sid, 1500); await sleep(250); s = await see(p.sid);
    ok("потом крупная, вписана в окно", s?.w > 900 && s.h < 760, s);
    await wheel(p.sid, 500, 300, -100); await sleep(60); await key(p.sid, "keyUp"); await sleep(400);
    await p.close();
    p = await open("/srcset?2"); await tap(p.sid); await wheel(p.sid, 500, 300, -200); await sleep(50); t = await see(p.sid); await big(p.sid, 1500); s = await see(p.sid);
    ok("пока приближали, подмена размер не меняет", t && s && Math.abs(t.w - s.w) <= 1 && t.x === s.x, [t, s]); await p.close();
    p = await one("/broken"); await sleep(500); s = await see(p.sid);
    ok("крупная не загрузилась — остаётся исходная", s?.nat === 300 && s.w === 600 && s.mode === "stay", s); await p.close();
    p = await one("/blob", { ready: 1 }); await sleep(300); s = await see(p.sid);
    ok("адрес картинки уже не открывается — показана со страницы", s?.kind === "canvas" && s.nat === 600, s); await p.close();
    p = await one("/bgbad"); await gone(p.sid);
    ok("фон не загрузился — просмотр сам убрался", !(await see(p.sid))); await p.close();
    for (const [name, path] of [["картинка под непрозрачным окном сайта", "/wall"], ["мелкий значок", "/icon"], ["пустая распорка", "/spacer"], ["узор плиткой", "/tile"], ["битая картинка", "/dead"]]) {
      p = await open(path, path === "/icon" ? { x: 50, y: 50 } : {}); await tap(p.sid); await sleep(80);
      ok(`${name} — ничего, Z у сайта`, !(await see(p.sid)) && (await ev(p.sid, "keys.length")) === 2, await see(p.sid)); await p.close();
    }
  }

  if (PART === 3) {
    console.log("— фреймы");
    const inner = () => find((x) => x.type === "iframe");
    p = await open("/frame", { x: 120, y: 120 }); let f = await inner(); await until(() => worlds.get(f)); await sleep(200);
    await ev(p.sid, "t.blur();a.tabIndex=0;a.focus()");
    await move(p.sid, 118, 130); await sleep(100);
    await tap(p.sid); s = await big(p.sid, 1400); await sleep(250); s &&= await see(p.sid);
    ok("мышь во фрейме, клавиши у страницы: на всё окно", s?.mode === "stay" && s.w > 700, s || (await see(p.sid)));
    await tap(p.sid); ok("закрылась", !(await see(p.sid))); await sleep(500);
    await move(p.sid, 120, 128); await sleep(100); await key(p.sid, "keyDown"); s = await until(() => see(p.sid)); await sleep(350);
    ok("удержание через фрейм", s?.mode === "hold", s); await key(p.sid, "keyUp"); await gone(p.sid);
    ok("отпустили — исчезла", !(await see(p.sid))); await sleep(500);
    await press(p.sid, 120, 128); await sleep(200); // фокус во фрейме
    await key(f, "keyDown"); s = await until(() => see(p.sid)); await sleep(350);
    ok("клавиши у фрейма: на всё окно", s?.mode === "hold" && s.W > 1000, s);
    await key(f, "keyUp"); await gone(p.sid);
    ok("отпустили во фрейме — исчезла", !(await see(p.sid))); await sleep(500);
    await tap(f); s = await until(async () => { const v = await see(p.sid); return v?.mode === "stay" && v; });
    ok("короткое нажатие во фрейме", !!s, await see(p.sid));
    await sleep(150); await key(f, "keyDown", ESC); await key(f, "keyUp", ESC); await gone(p.sid);
    ok("Esc из фрейма закрывает и сайту не достаётся", !(await see(p.sid)) && !(await ev(f, "keys.join()")).includes("Escape"), await ev(f, "keys")); await sleep(500);
    await tap(f); await until(() => see(p.sid)); await press(p.sid, 5, 400); await gone(p.sid); await sleep(500);
    await tap(f); s = await until(async () => { const v = await see(p.sid); return v?.mode === "stay" && v; });
    ok("закрыли мышью — следующая Z во фрейме открывает снова", !!s); await tap(f); await gone(p.sid); await sleep(500);
    // настоящая мышь, уходя из фрейма, сообщает ему об этом, а подставная — нет
    const leave = () => move(f, -9, -9);
    await leave(); await move(p.sid, 150, 300); await sleep(120); await tap(f); s = await until(() => see(p.sid));
    ok("мышь на странице, клавиши у фрейма", s?.w === 600, s); await tap(f); await gone(p.sid);
    ok("и закрывается", !(await see(p.sid)));
    await move(p.sid, 900, 600); await leave(); await sleep(120); await tap(f); await sleep(300);
    ok("нигде нет картинки — ничего", !(await see(p.sid)));
    await p.close();
    p = await open("/frameblob", { x: 120, y: 120 }); await inner(); await sleep(500); await move(p.sid, 118, 130); await sleep(100); await tap(p.sid); await big(p.sid, 800); await sleep(250); s = await see(p.sid);
    ok("blob-картинка из чужого фрейма", s?.w > 700, s || (await see(p.sid))); await p.close();
    p = await open("/frameref", { x: 120, y: 120 }); await inner(); await sleep(500); await move(p.sid, 118, 130); await sleep(100); await tap(p.sid); s = await big(p.sid, 200);
    ok("картинка, которую отдают только фрейму", !!s, s || (await see(p.sid))); await p.close();

    console.log("— верхний слой и чужие стили");
    p = await one("/hostile"); s = await see(p.sid);
    ok("стили сайта не ломают просмотр", s?.seen && s.w === 600 && Math.abs(s.x - s.W / 2) <= 1, s); await shot(p.sid, "hostile"); await p.close();
    p = await open("/dialog", { x: 600, y: 400 }); await tap(p.sid); s = await see(p.sid);
    ok("поверх модального окна сайта", s?.top && s.w === 600, s);
    await wheel(p.sid, 600, 400, -100); await sleep(80); t = await see(p.sid); ok("в нём работает колесо", t.w > s.w, t);
    await press(p.sid, 5, 5); await sleep(80); ok("щелчок закрыл просмотр, а не окно сайта", !(await see(p.sid)) && (await ev(p.sid, "d.open"))); await p.close();
    p = await open("/full"); await ev(p.sid, "f.requestFullscreen()"); await sleep(400);
    t = await ev(p.sid, "(()=>{const r=a.getBoundingClientRect();return [r.left+50,r.top+50]})()"); await move(p.sid, ...t); await sleep(100); await tap(p.sid); s = await see(p.sid);
    ok("поверх полного экрана", s?.top && s.w === 600 && (await ev(p.sid, "!!document.fullscreenElement")), s);
    await ev(p.sid, "document.exitFullscreen()"); await gone(p.sid); ok("вышли из полного экрана — закрылась", !(await see(p.sid))); await p.close();
  }

  if (PART === 4) {
    console.log("— правый щелчок");
    const click = (src, frameId = 0) => ev(sw, `chrome.tabs.query({active:true,lastFocusedWindow:true}).then(([t])=>chrome.contextMenus.onClicked.dispatch({menuItemId:'zoom',srcUrl:${JSON.stringify(src)},frameId:${frameId}},t))`);
    p = await open("/srcset"); await mouse(p.sid, "mousePressed", 150, 120, { button: "right", clickCount: 1 }); await mouse(p.sid, "mouseReleased", 150, 120, { button: "right", clickCount: 1 });
    await b.send("Target.activateTarget", { targetId: targets.get(p.sid).targetId });
    await click(`${H("a")}/i/300x200-c84.png`); s = await big(p.sid, 1500);
    ok("пункт меню открывает крупную", s?.mode === "stay", s || (await see(p.sid)));
    await press(p.sid, 5, 400); await gone(p.sid); await sleep(500);
    await click(`${H("a")}/i/640x400-111.png`); s = await big(p.sid, 640);
    ok("картинки на странице уже нет — открывается по адресу", !!s, s); await p.close();

    console.log("— окошко настроек");
    p = await open("/plain");
    await b.send("Target.activateTarget", { targetId: targets.get(p.sid).targetId });
    await ev(sw, "chrome.action.openPopup()");
    const box = await until(async () => (await b.send("Target.getTargets")).targetInfos.find((x) => x.type === "page" && x.url.endsWith("/popup/popup.html")));
    let q = (await b.send("Target.attachToTarget", { targetId: box.targetId, flatten: true })).sessionId;
    await sleep(500);
    t = await ev(q, "({w:innerWidth,b:document.body.offsetWidth,key:document.querySelector('#key').textContent,host:document.querySelector('#host').textContent,over:document.documentElement.scrollWidth>innerWidth})");
    ok("ширина 360, клавиша и сайт", t.b === 360 && t.w >= 360 && t.key === "Z" && t.host === "a.test" && !t.over, t);
    await b.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] }, q); await shot(q, "popup-light");
    await b.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] }, q); await shot(q, "popup-dark");
    await b.send("Emulation.setEmulatedMedia", { features: [] }, q);
    await ev(q, "document.querySelector('#key').click()"); await shot(q, "popup-wait");
    const k = (o) => key(q, "keyDown", o).then(() => key(q, "keyUp", o));
    await ev(q, "document.querySelector('#key').focus()"); await k({ key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "" }); 
    ok("неподходящая клавиша — подсказка", /Подойдёт/.test(await ev(q, "document.querySelector('#note').textContent")));
    await shot(q, "popup-bad");
    await k({ key: "й", code: "KeyQ", windowsVirtualKeyCode: 81 });
    ok("клавиша сменилась", (await ev(q, "document.querySelector('#key').textContent+document.querySelector('#ru').textContent")) === "QВ русской раскладке это Й", await ev(q, "document.body.innerText"));
    await ev(q, "document.querySelector('#on').click()"); await sleep(200);
    t = await ev(sw, "chrome.storage.local.get(null)");
    ok("сохранено: клавиша и сайт", t.key === "KeyQ" && t.off.join() === "a.test", t);
    await b.send("Target.closeTarget", { targetId: box.targetId }).catch(() => {}); await sleep(200);
    const Q = { key: "q", code: "KeyQ", windowsVirtualKeyCode: 81 };
    await tap(p.sid, Q); ok("на выключенном сайте не срабатывает", !(await see(p.sid)));
    await ev(sw, "chrome.storage.local.set({off:[]})"); await sleep(200);
    await tap(p.sid); ok("старая клавиша больше не наша", !(await see(p.sid)));
    await tap(p.sid, Q); ok("новая работает без перезагрузки страницы", !!(await see(p.sid))); await tap(p.sid, Q);
    await ev(sw, "chrome.storage.local.clear()"); await p.close();

    console.log("— обновление при открытой странице");
    p = await open("/plain"); const old = worlds.get(p.sid); errors.length = 0;
    manifest({ version: "9.9.9" });
    await ev(sw, "fresh()").catch(() => {});
    sw = await until(async () => { for (const [sid, x] of targets) if (x.type === "service_worker" && sid !== sw && (await ev(sid, "chrome.runtime.getManifest().version").catch(() => "")) === "9.9.9") return sid; }, 8000);
    ok("новая версия подхватилась сама", !!sw); await sleep(300);
    await tap(p.sid); s = await ev(p.sid, STATE, old).catch((e) => e.message); t = await ev(p.sid, "document.querySelectorAll('[aria-label=\"Просмотр картинки\"]').length");
    ok("старая страница: Z работает", t === 1, s); await tap(p.sid);
    await b.send("Target.activateTarget", { targetId: targets.get(p.sid).targetId });
    await mouse(p.sid, "mousePressed", 150, 120, { button: "right", clickCount: 1 }); await mouse(p.sid, "mouseReleased", 150, 120, { button: "right", clickCount: 1 });
    await click(`${H("a")}/i/300x200-c84.png`); await sleep(500);
    const count = () => ev(p.sid, "document.querySelectorAll('[aria-label=\"Просмотр картинки\"]').length");
    ok("пункт меню на старой странице: скрипт обновился, просмотр открыт", (await count()) === 1 && worlds.get(p.sid) !== old && (await see(p.sid))?.mode === "stay", [await count(), await see(p.sid)]);
    await tap(p.sid); t = await count(); await sleep(450); await tap(p.sid);
    ok("Z слушает только новый скрипт", t === 0 && (await count()) === 1, [t, await count()]);
    ok("ошибок на странице нет", errors.length === 0, errors);
    await p.close();
  }
  ok("ошибок в расширении и на страницах нет", errors.length === 0, errors);
} catch (e) {
  failed++;
  console.log("FAIL часть " + PART + ": " + e.stack);
} finally {
  await b.close();
  server.close();
  rmSync(EXT, { recursive: true, force: true });
}
console.log(failed ? `часть ${PART}: не прошло ${failed}` : `часть ${PART}: всё прошло`);
process.exit(failed ? 1 : 0);
