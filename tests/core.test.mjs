// node --test tests/core.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import "../core.js";
const C = globalThis.LupaCore;

test("srcset: запятые в адресах, data:, без размеров", () => {
  assert.deepEqual(C.parseSrcset("a.jpg 1x,b.jpg 2x").map((x) => [x.u, x.x]), [["a.jpg", 1], ["b.jpg", 2]]);
  assert.deepEqual(C.parseSrcset("https://c.test/w_300,h_200/a.jpg 300w, https://c.test/w_900,h_600/a.jpg 900w").map((x) => [x.u, x.w]), [["https://c.test/w_300,h_200/a.jpg", 300], ["https://c.test/w_900,h_600/a.jpg", 900]]);
  assert.equal(C.largest(C.parseSrcset("s.jpg, m.jpg 1.5x, l.jpg 3x")).u, "l.jpg");
  assert.equal(C.largest(C.parseSrcset("l.jpg 1200w,\n s.jpg 300w,")).u, "l.jpg");
  assert.equal(C.parseSrcset("data:image/png;base64,AA 1x, b.png 2x")[0].u, "data:image/png;base64,AA");
  assert.deepEqual(C.parseSrcset(""), []);
  assert.equal(C.largest([]), null);
});
test("background-image: слои, кавычки, image-set", () => {
  assert.deepEqual(C.parseBackground('linear-gradient(rgb(0, 0, 0), rgba(0, 0, 0, 0)), url("https://a.test/x(1).jpg")'), ["https://a.test/x(1).jpg"]);
  assert.deepEqual(C.parseBackground('image-set(url("a.png") 1x, url("b.png") 2dppx)'), ["b.png"]);
  assert.deepEqual(C.parseBackground("none"), []);
  assert.deepEqual(C.parseBackground('url("#id")'), []);
});
test("ссылка на файл картинки", () => {
  for (const u of ["https://a.test/b/c.JPG", "https://a.test/c.webp?x=1", "http://a.test/a.png#z"]) assert.ok(C.isImageFile(u), u);
  for (const u of ["https://ru.wikipedia.org/wiki/Файл:Кот.jpg", "https://ru.wikipedia.org/wiki/%D0%A4%3ACat.jpg", "https://a.test/jpg", "javascript:void 0", "", "https://a.test/?u=b.jpg"]) assert.ok(!C.isImageFile(u), u);
});
test("data-атрибуты", () => {
  for (const n of ["data-full", "data-large-src", "data-original", "data-zoom-image", "data-hires"]) assert.equal(C.attrRank(n), 2, n);
  for (const n of ["data-src", "data-lazy-src", "data-srcset", "data-bg"]) assert.equal(C.attrRank(n), 1, n);
  for (const n of ["data-thumb", "data-hover-src", "data-id", "src", "data-src-placeholder", "data-full-width", "data-original-height", "data-original-title", "data-full-name", "data-raw-price", "data-url"]) assert.equal(C.attrRank(n), 0, n);
});
test("известные адреса", () => {
  assert.deepEqual(C.known("https://i.pximg.net/c/250x250_80_a2/img-master/img/2024/01/02/03/04/05/123_p0_square1200.jpg"), ["https://i.pximg.net/img-master/img/2024/01/02/03/04/05/123_p0_master1200.jpg"]);
  assert.deepEqual(C.known("https://i.pximg.net/c/250x250_80_a2/custom-thumb/img/2024/01/02/03/04/05/123_p0_custom1200.jpg"), ["https://i.pximg.net/img-master/img/2024/01/02/03/04/05/123_p0_master1200.jpg"]);
  assert.deepEqual(C.known("https://i.ytimg.com/vi/abcdefghijk/hq720.jpg?sqp=xx&rs=yy"), ["https://i.ytimg.com/vi/abcdefghijk/maxresdefault.jpg", "https://i.ytimg.com/vi/abcdefghijk/hq720.jpg"]);
  assert.equal(C.known("https://i.ytimg.com/an_webp/abcdefghijk/mqdefault_6s.webp?du=3000&sqp=a")[0], "https://i.ytimg.com/vi/abcdefghijk/maxresdefault.jpg");
  assert.deepEqual(C.known("https://i.ytimg.com/an/SMOQeBJ2RAnuFungnQOxLg/featured_channel.jpg"), []);
  assert.deepEqual(C.known("https://yt3.ggpht.com/abc-DE=s88-c-k-c0x00ffffff-no-rj"), ["https://yt3.ggpht.com/abc-DE=s1600"]);
  assert.deepEqual(C.known("https://pbs.twimg.com/media/X?format=jpg&name=small"), ["https://pbs.twimg.com/media/X?format=jpg&name=large"]);
  assert.deepEqual(C.known("https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/C.jpg/330px-C.jpg"), ["https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/C.jpg/1280px-C.jpg"]);
  assert.deepEqual(C.known("https://example.org/a.jpg"), []);
  assert.deepEqual(C.known("data:image/png;base64,AA"), []);
});
test("порядок загрузки: лучшее первым, без повторов и чужих схем", () => {
  const r = C.rank([{ u: "s.jpg", rank: 0.5 }, { u: "m.jpg", w: 900, rank: 1.5 }, { u: "/full.jpg", rank: 3 }, { u: "javascript:1", rank: 9 }, { u: "cur.jpg", rank: 5 }], "https://a.test/cur.jpg", "https://a.test/");
  assert.deepEqual(r.map((x) => x.u), ["https://a.test/full.jpg", "https://a.test/m.jpg", "https://a.test/s.jpg"]);
});
test("значки и заглушки пропускаются", () => {
  assert.ok(!C.worth({ bw: 24, bh: 24, nw: 48, nh: 48 }));
  assert.ok(!C.worth({ bw: 32, bh: 32, nw: 64, nh: 64 }));
  assert.ok(!C.worth({ bw: 16, bh: 16, nw: 128, nh: 128 })); // смайлик в тексте
  assert.ok(!C.worth({ bw: 24, bh: 24 }));
  assert.ok(C.worth({ bw: 24, bh: 24, nw: 88, nh: 88 })); // аватарка в ответах YouTube
  assert.ok(C.worth({ bw: 24, bh: 24, nw: 24, nh: 24, better: true }));
  assert.ok(!C.worth({ bw: 300, bh: 200, nw: 1, nh: 1 }));
  assert.ok(!C.worth({ bw: 300, bh: 6, nw: 300, nh: 6 }));
  assert.ok(!C.worth({ bw: 48, bh: 48, svg: true }));
  assert.ok(C.worth({ bw: 300, bh: 200, nw: 1, nh: 1, better: true }));
  assert.ok(C.worth({ bw: 40, bh: 40, nw: 88, nh: 88 }));
  assert.ok(C.worth({ bw: 300, bh: 200 }));
});
test("размер: вписать, но мелкое не растягивать", () => {
  assert.equal(C.fit(100, 100, 1000, 800), 2);
  assert.equal(C.fit(100, 100, 1000, 800, { page: 4 }), 4);
  assert.ok(Math.abs(C.fit(4000, 1000, 1000, 800) - 952 / 4000) < 1e-9);
  assert.ok(C.fit(100, 100, 1000, 800, { svg: true }) > 7);
});
test("приближение держит точку под курсором", () => {
  const f = 0.5;
  const p = C.zoomAt({ s: f, x: 0, y: 0 }, 2, 100, -50, f);
  assert.equal(p.s, 1);
  assert.deepEqual([(100 - p.x) / p.s, (-50 - p.y) / p.s], [200, -100]);
  assert.equal(C.zoomAt(p, 1e9, 0, 0, f).s, C.limits(f).max);
  assert.deepEqual(C.zoomAt(p, 0.01, 40, 40, f), { s: f, x: 0, y: 0 });
});
test("картинку нельзя унести за край", () => {
  const p = C.clampPan({ s: 1, x: 9999, y: -9999 }, 400, 300, 1000, 800);
  assert.deepEqual(p, { s: 1, x: 620, y: -470 });
});
test("колесо и щипок", () => {
  const m = C.wheelFactor({ deltaY: -100, deltaMode: 0 });
  assert.ok(m > 1.15 && m < 1.25, m);
  assert.ok(C.wheelFactor({ deltaY: 5, deltaMode: 0, ctrlKey: true }) < 0.96);
  assert.ok(C.wheelFactor({ deltaY: -3, deltaMode: 1 }) > 1.15);
});
test("клавиша", () => {
  for (const k of ["KeyZ", "Digit1", "Backquote", "Slash"]) assert.ok(C.goodKey(k));
  for (const k of ["Escape", "Enter", "Space", "Tab", "ShiftLeft", "F5", "ArrowUp", ""]) assert.ok(!C.goodKey(k));
  assert.equal(C.ruName("KeyZ"), "Я");
  assert.equal(C.keyName("Backquote"), "`");
  assert.deepEqual(C.settings({ key: "Escape", off: ["a", 1] }), { key: "KeyZ", off: ["a"] });
  assert.deepEqual(C.settings(undefined), { key: "KeyZ", off: [] });
});
test("в адрес не превращаются подписи и числа", () => {
  const B = "https://a.test/p/";
  for (const v of ["Photo by J. Smith", "1.5", "a/b", "{\"u\":1}", "", "/article"]) assert.ok(!C.looksLikeUrl(v, B), v);
  for (const v of ["big.jpg", "/x/big.webp?v=1", "//c.test/i/123", "https://c.test/i/123"]) assert.ok(C.looksLikeUrl(v, B), v);
  assert.ok(!C.looksLikeUrl("https://c.test/article", B, true));
});
test("прозрачность цвета в любой записи", () => {
  for (const [c, a] of [["rgba(0, 0, 0, 0)", 0], ["rgba(0, 0, 0, 0.3)", 0.3], ["rgb(1, 2, 3)", 1], ["oklab(0 0 0 / 0.2)", 0.2], ["color(srgb 0 0 0 / 0)", 0], ["rgb(0 0 0 / 50%)", 0.5], ["oklch(0.5 0.1 20)", 1], ["transparent", 0]]) assert.equal(C.alpha(c), a, c);
});
