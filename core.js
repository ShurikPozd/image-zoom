// Правила без страницы: адреса крупных версий, размеры, клавиша. Проверяются в tests/core.test.mjs.
(() => {
  if (globalThis.LupaCore) return;

  const HOLD = 300; // мс: дольше держали клавишу — «посмотреть», короче — «открыть»
  const MARGIN = 24; // поле вокруг картинки: всегда есть, куда щёлкнуть мимо
  const ICON = 36; // меньше — обычно значок
  const SMALL = 20; // ещё меньше — смайлик в тексте
  const SOFT = 2; // во столько раз растягиваем маленькую картинку сами, дальше только колесом

  // srcset: адреса с запятыми внутри и data: разбираются как в стандарте
  function parseSrcset(s) {
    const out = [];
    for (const m of String(s || "").matchAll(/\s*,*\s*([^\s,]\S*[^\s,]|[^\s,])(?:\s+([^,]+))?\s*(?:,|$)/g)) {
      const d = /([\d.]+)([wx])/.exec(m[2] || "");
      out.push({ u: m[1], w: d?.[2] === "w" ? +d[1] : 0, x: d?.[2] === "x" ? +d[1] : d ? 0 : 1 });
    }
    return out;
  }
  const largest = (list) => list.reduce((a, b) => (!a || b.w > a.w || (b.w === a.w && b.x > a.x) ? b : a), null);

  // background-image: слои с адресами, из image-set — самый чёткий
  function parseBackground(s) {
    const out = [];
    const set = /image-set\(((?:[^()]|\((?:[^()"]|"[^"]*")*\))*)\)/g;
    const url = /url\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^)\s]*))\s*\)(?:\s+([\d.]+)(?:x|dppx))?/g;
    const urls = (t) => [...t.matchAll(url)].map((m) => ({ u: (m[1] ?? m[2] ?? m[3]).replace(/\\(.)/g, "$1"), w: 0, x: +(m[4] || 1) }));
    const rest = String(s || "").replace(set, (_, t) => {
      const b = largest(urls(t));
      if (b) out.push(b.u);
      return "";
    });
    return [...out, ...urls(rest).map((x) => x.u)].filter((u) => u && !u.startsWith("#"));
  }

  const FILE = /\.(?:jpe?g|jfif|png|webp|gif|avif|bmp|svg)$/i;
  // ссылка ведёт на сам файл картинки (а не на страницу «Файл:Кот.jpg»)
  function isImageFile(u) {
    try {
      const { protocol, pathname } = new URL(u);
      return /^https?:$/.test(protocol) && FILE.test(pathname) && !/(?::|%3a)[^/]*$/i.test(pathname);
    } catch {
      return false;
    }
  }
  const isSvg = (u) => /^data:image\/svg/i.test(u) || /\.svg(?:$|[?#])/i.test(u);

  // data-атрибуты: 2 — прямо названа большая версия, 1 — отложенная загрузка, 0 — не наше
  function attrRank(name) {
    if (!name.startsWith("data-")) return 0;
    const n = name.slice(5);
    if (/thumb|small|preview|placeholder|blur|lqip|hover|width|height|size|title|name|alt|caption|date|price|href|page|id$/.test(n)) return 0;
    if (/^(?:full|large|orig|zoom|hi-?res|high-?res|big|max|raw)/.test(n)) return 2;
    if (/^(?:lazy-?|defer-?|bg-?)?(?:src|srcset|image)$|^bg$|^lazy$/.test(n)) return 1;
    return 0;
  }

  // Похоже на адрес картинки, а не на подпись или число: лишних запросов быть не должно
  const looksLikeUrl = (v, base, sure) => {
    const s = String(v || "").trim();
    if (!s || s.length > 4000 || /[\s{}<>]/.test(s)) return false;
    if (/^data:image\//.test(s)) return true;
    try {
      return isImageFile(new URL(s, base).href) || (!sure && /^(?:https?:)?\/\//.test(s));
    } catch {
      return false;
    }
  };

  // Непрозрачность цвета в любой записи: rgba(…, .2), rgb(… / 20%), oklab(… / 0.2)
  function alpha(c) {
    const s = String(c || "").trim();
    if (!s || s === "transparent") return 0;
    const m = /\/\s*([\d.]+)(%?)\s*\)$/.exec(s) || /^(?:rgba|hsla)\([^/]*,\s*([\d.]+)(%?)\s*\)$/.exec(s);
    return m ? +m[1] / (m[2] ? 100 : 1) : 1;
  }

  // Несколько больших сайтов отдают миниатюру, а рядом по известному адресу лежит крупная.
  // Адреса может не быть — тогда останется то, что уже видно.
  function known(u) {
    let h;
    let r;
    try {
      h = new URL(u).hostname;
    } catch {
      return [];
    }
    if (h === "i.pximg.net") r = u.replace(/\/c\/[^/]+\//, "/").replace(/\/(?:custom-thumb|img-master)\//, "/img-master/").replace(/_(?:square|custom)1200\./, "_master1200.");
    else if (/^i\d*\.ytimg\.com$/.test(h)) {
      // у обычной обложки, и у той, что оживает под мышью, одни и те же большие файлы; самого большого может не быть
      const id = /\/(?:vi|vi_webp|an|an_webp)\/([\w-]{11})\//.exec(u)?.[1];
      if (id) return ["maxresdefault", "hq720"].map((n) => `https://i.ytimg.com/vi/${id}/${n}.jpg`).filter((x) => x !== u);
    } else if (/(?:^|\.)(?:ggpht|googleusercontent)\.com$/.test(h)) r = u.replace(/=[swh]\d+(?=-|$)[^/]*$/, "=s1600");
    else if (h === "pbs.twimg.com") r = u.replace(/([?&]name=)[^&]+/, "$1large");
    else if (h === "upload.wikimedia.org") r = u.replace(/\/\d+px-([^/]+)$/, "/1280px-$1");
    return r && r !== u ? [r] : [];
  }

  // Что грузить, лучшее первым. list: [{u, w, rank}]; cur — то, что уже на экране.
  function rank(list, cur, base) {
    const seen = new Set([cur]);
    const out = [];
    for (const c of list.filter((c) => c && c.u).sort((a, b) => b.rank - a.rank || (b.w || 0) - (a.w || 0))) {
      let u;
      try {
        u = new URL(c.u, base).href;
      } catch {
        continue;
      }
      if (!/^(?:https?|data|blob|file):/.test(u) || seen.has(u)) continue;
      seen.add(u);
      out.push({ u, w: c.w || 0 });
    }
    return out.slice(0, 5);
  }

  // Стоит ли считать это картинкой: значки, распорки и полоски — нет
  function worth({ bw, bh, nw = 0, nh = 0, svg = false, better = false }) {
    const big = Math.max(bw, bh);
    if (big < (svg ? 64 : SMALL) || Math.min(bw, bh) < 16) return false;
    // мельче значка — только если на самом деле картинка заметно крупнее: аватарка в ответах YouTube 24×24
    if (big < ICON && !better && !(Math.max(nw, nh) >= 64 && Math.max(nw, nh) >= big * 2.5)) return false;
    if (svg || !nw || !nh) return true;
    return better || (Math.max(nw, nh) >= 40 && Math.min(nw, nh) >= 8);
  }

  // Масштаб «вписать»: w×h картинки, W×H окна, page — во сколько раз она уже растянута на странице
  function fit(w, h, W, H, { svg = false, page = 0 } = {}) {
    const m = Math.min(MARGIN, W * 0.04, H * 0.04);
    const s = Math.min((W - 2 * m) / w, (H - 2 * m) / h);
    return svg ? s : Math.min(s, Math.max(SOFT, page));
  }
  const limits = (f) => ({ min: f, max: Math.max(8, f * 8) });

  // Приблизить так, чтобы точка под курсором осталась на месте. p: {s, x, y}, x/y — сдвиг от середины окна
  function zoomAt(p, k, px, py, f) {
    const { min, max } = limits(f);
    const s = Math.min(max, Math.max(min, p.s * k));
    if (s <= f * 1.001 && k < 1) return { s, x: 0, y: 0 }; // отдалили до конца — снова посередине
    const r = s / p.s;
    return { s, x: px - (px - p.x) * r, y: py - (py - p.y) * r };
  }
  // Унести картинку за край нельзя: хотя бы кусочек остаётся в окне
  function clampPan(p, w, h, W, H, keep = 80) {
    const lim = (size, win) => Math.max(0, (size + win) / 2 - Math.min(keep, size));
    const X = lim(w * p.s, W);
    const Y = lim(h * p.s, H);
    return { s: p.s, x: Math.min(X, Math.max(-X, p.x)), y: Math.min(Y, Math.max(-Y, p.y)) };
  }
  // Колесо: щелчок мыши — примерно на пятую часть; щипок на тачпаде приходит как wheel с ctrlKey
  function wheelFactor({ deltaY, deltaMode, ctrlKey }) {
    const d = deltaY * (deltaMode === 1 ? 33 : deltaMode === 2 ? 400 : 1);
    return Math.exp(-Math.max(-240, Math.min(240, d)) * (ctrlKey && Math.abs(d) < 50 ? 0.01 : 0.0018));
  }

  const KEYS = /^(?:Key[A-Z]|Digit\d|Numpad(?:\d|Add|Subtract|Multiply|Divide|Decimal)|Backquote|Minus|Equal|Bracket(?:Left|Right)|Semicolon|Quote|Comma|Period|Slash|Backslash|IntlBackslash)$/;
  const goodKey = (code) => KEYS.test(code || "");
  const SIGNS = { Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Backslash: "\\", IntlBackslash: "\\", NumpadAdd: "Num +", NumpadSubtract: "Num -", NumpadMultiply: "Num *", NumpadDivide: "Num /", NumpadDecimal: "Num ." };
  const keyName = (code) => SIGNS[code] || String(code).replace(/^Key|^Digit/, "").replace(/^Numpad/, "Num ");
  const RU = { Q: "Й", W: "Ц", E: "У", R: "К", T: "Е", Y: "Н", U: "Г", I: "Ш", O: "Щ", P: "З", A: "Ф", S: "Ы", D: "В", F: "А", G: "П", H: "Р", J: "О", K: "Л", L: "Д", Z: "Я", X: "Ч", C: "С", V: "М", B: "И", N: "Т", M: "Ь" };
  const ruName = (code) => RU[/^Key([A-Z])$/.exec(code)?.[1]] || "";

  const settings = (o) => ({ key: goodKey(o?.key) ? o.key : "KeyZ", off: Array.isArray(o?.off) ? o.off.filter((h) => typeof h === "string") : [] });

  globalThis.LupaCore = { HOLD, parseSrcset, largest, parseBackground, isImageFile, isSvg, attrRank, looksLikeUrl, alpha, known, rank, worth, fit, limits, ICON, zoomAt, clampPan, wheelFactor, goodKey, keyName, ruName, settings };
})();
