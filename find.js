// Какая картинка под курсором. Только смотрит: на странице ничего не меняет.
(() => {
  if (globalThis.LupaFind) return;
  const C = globalThis.LupaCore;

  const shadow = (el) => {
    try {
      return chrome.dom.openOrClosedShadowRoot(el);
    } catch {
      return el.shadowRoot || null; // SVG или расширение только что обновилось
    }
  };
  const up = (el) => el.assignedSlot || el.parentElement || el.getRootNode()?.host || null;
  const inside = (el, box) => {
    for (let e = el; e; e = up(e)) if (e === box) return true;
    return false;
  };
  const near = (el, sel) => {
    for (let e = el; e; e = up(e)) if (e.matches(sel)) return e;
    return null;
  };

  // всё, что лежит под точкой, сверху вниз, вместе с содержимым shadow DOM
  function stack(root, x, y, out = []) {
    for (const el of root.elementsFromPoint(x, y)) {
      if (el.getRootNode() !== root) continue;
      const s = shadow(el);
      if (s) stack(s, x, y, out);
      out.push(el);
    }
    return out;
  }

  // самый глубокий элемент под мышью по версии браузера: видно, что мышь ушла в другой фрейм
  function hovered() {
    let el = null;
    for (let root = document; root; ) {
      const all = root.querySelectorAll(":hover");
      if (!all.length) break;
      el = all[all.length - 1];
      root = shadow(el);
    }
    return el;
  }

  const { alpha } = C;
  const visible = (el) => !el.checkVisibility || el.checkVisibility({ opacityProperty: true, visibilityProperty: true, checkOpacity: true, checkVisibilityCSS: true });
  const hit = (r, x, y) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;

  // цвет под картинкой на странице: чёрный рисунок на прозрачном фоне не должен пропасть на тёмном
  function paper(el) {
    for (let e = el; e; e = up(e)) {
      const c = getComputedStyle(e).backgroundColor;
      if (alpha(c) > 0.9) return c;
    }
    const s = getComputedStyle(document.documentElement).colorScheme;
    return /dark/.test(s) && (!/light/.test(s) || matchMedia("(prefers-color-scheme: dark)").matches) ? "#121212" : "#fff";
  }

  // sure — брать только адреса, которые точно ведут на файл картинки
  function attrs(el, list, sure = false) {
    for (const { name, value } of el.attributes) {
      const r = C.attrRank(name);
      if (!r) continue;
      if (/srcset$/.test(name)) list.push(...C.parseSrcset(value).filter((c) => C.looksLikeUrl(c.u, document.baseURI, sure)).map((c) => ({ ...c, rank: r })));
      else if (C.looksLikeUrl(value, document.baseURI, sure)) list.push({ u: value, rank: r });
    }
  }

  // насколько элемент на самом деле непрозрачен, с учётом opacity его самого и родителей
  function solid(el) {
    let a = alpha(getComputedStyle(el).backgroundColor);
    for (let e = el; e && a > 0.95; e = up(e)) a *= +getComputedStyle(e).opacity;
    return a > 0.95;
  }

  // общее для всех видов: ссылка на файл, известные адреса, порядок загрузки
  function make(el, hits, cur, list, size) {
    const links = [near(el, "a[href]"), ...hits.filter((h) => h.localName === "a" && h.href)];
    for (const a of links) {
      if (!a || typeof a.href !== "string") continue;
      if (C.isImageFile(a.href)) list.push({ u: a.href, rank: 3 });
      attrs(a, list, true);
    }
    for (const [i, u] of C.known(cur).entries()) list.push({ u, rank: 2.5 - i / 10 });
    const r = el.getBoundingClientRect();
    const better = C.rank(list, cur, document.baseURI);
    // SVG резкий в любом размере, крупнее искать незачем; но он бывает и заглушкой, за которой стоит фото
    const svg = C.isSvg(cur) && better.every((b) => C.isSvg(b.u));
    if (svg) better.length = 0;
    if (!better.length && (!cur || size.dead)) return null; // показать нечего
    if (!C.worth({ bw: r.width, bh: r.height, ...size, svg, better: better.length > 0 })) return null;
    return { el, cur, better, svg, nw: size.nw || 0, nh: size.nh || 0, bw: r.width, bh: r.height, paper: paper(el), policy: el.referrerPolicy || "", dense: !!size.dense };
  }

  function fromImg(el, hits) {
    const list = [];
    const cur = el.currentSrc || el.src || "";
    const pick = (s) => {
      const b = C.largest(C.parseSrcset(s));
      if (b) list.push({ ...b, rank: 1.5 });
    };
    pick(el.srcset);
    if (el.parentElement?.localName === "picture")
      for (const s of el.parentElement.querySelectorAll("source")) {
        if (s.media && !matchMedia(s.media).matches) continue;
        pick(s.srcset);
        attrs(s, list);
      }
    if (el.src) list.push({ u: el.src, rank: 0.5 });
    attrs(el, list);
    return make(el, hits, cur, list, { nw: el.naturalWidth, nh: el.naturalHeight, dense: !!cur && (!!el.srcset || el.parentElement?.localName === "picture"), dead: el.complete && !el.naturalWidth && !C.isSvg(cur) });
  }

  function fromBackground(el, hits, i) {
    if (el === document.body || el === document.documentElement) return null;
    const cs = getComputedStyle(el);
    if (!cs.backgroundImage.includes("url(") && !cs.backgroundImage.includes("image-set(")) return null;
    const [u] = C.parseBackground(cs.backgroundImage);
    if (!u) return null;
    // узор плиткой и кусочек общего листа значков — не картинка
    const auto = /^auto(?: auto)?$/.test(cs.backgroundSize.split(",")[0]);
    if (auto && (/^repeat/.test(cs.backgroundRepeat) || /-\d*[1-9]/.test(cs.backgroundPosition))) return null;
    // обои на всё окно под содержимым — тоже
    const r = el.getBoundingClientRect();
    if (i > 0 && (cs.backgroundAttachment.includes("fixed") || (r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9))) return null;
    const list = [];
    attrs(el, list);
    return make(el, hits, new URL(u, document.baseURI).href, list, {});
  }

  function own(el, hits, i) {
    const n = el.localName;
    if (n === "img") return visible(el) ? fromImg(el, hits) : null;
    if (n === "image" && el.href) return el.href.baseVal && visible(el) ? make(el, hits, new URL(el.href.baseVal, document.baseURI).href, [], {}) : null;
    if (n === "input") return el.type === "image" && el.src ? make(el, hits, el.src, [], {}) : null;
    return el instanceof HTMLElement && visible(el) ? fromBackground(el, hits, i) : null;
  }

  // картинки с pointer-events:none браузер под точкой не называет — ищем внутри того, что назвал
  function silent(el, hits, x, y) {
    if (el === document.body || el === document.documentElement) return null;
    const all = el.querySelectorAll("img");
    if (!all.length || all.length > 300) return null;
    for (const im of [...all].reverse())
      if (!hits.includes(im) && hit(im.getBoundingClientRect(), x, y) && getComputedStyle(im).pointerEvents === "none" && visible(im)) {
        const p = fromImg(im, hits);
        if (p) return p;
      }
    return null;
  }

  // → {pic} | {frame: true} (под точкой чужой фрейм) | {}
  function at(x, y) {
    const hits = stack(document, x, y);
    let wall = null; // непрозрачное: что под ним, того не видно
    let video = null;
    let tiny = null; // мелкая картинка: значок в углу фотографии уступает самой фотографии
    let back = null; // фон-картинка: если сразу под ней лежит настоящая, это был значок поверх (кнопка «Играть»)
    for (let i = 0; i < hits.length; i++) {
      const el = hits[i];
      if (/^(?:iframe|frame|object|embed)$/.test(el.localName)) return back || tiny ? { pic: back || tiny } : wall ? {} : { frame: true };
      if (el.localName === "video") {
        video ||= el.getBoundingClientRect();
        continue;
      }
      let pic = null;
      try {
        pic = own(el, hits, i) || silent(el, hits, x, y);
      } catch {} // кривой адрес
      if (pic && (!wall || inside(pic.el, wall)) && (!video || sameSpot(pic.el.getBoundingClientRect(), video))) {
        if (Math.max(pic.bw, pic.bh) < C.ICON && !pic.better.length) {
          tiny ||= pic;
          continue;
        }
        const img = el.localName === "img" || pic.el.localName === "img";
        if (img) return { pic: back && !cover(back.el.getBoundingClientRect(), pic.el.getBoundingClientRect()) ? back : pic };
        back ||= pic;
      }
      if (!wall && el instanceof HTMLElement && solid(el) && !(video && el.querySelector("video"))) wall = el;
    }
    return back || tiny ? { pic: back || tiny } : {};
  }
  // b — слой поверх картинки p: того же размера или маленькая кнопка на ней
  const cover = (b, p) => sameSpot(b, p) || (b.left >= p.left - 2 && b.right <= p.right + 2 && b.top >= p.top - 2 && b.bottom <= p.bottom + 2 && b.width * b.height < p.width * p.height * 0.25);
  // ролик-предпросмотр поверх своей же обложки (YouTube) — берём обложку, а не случайную картинку под плеером
  const sameSpot = (a, b) => {
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return w > 0 && h > 0 && (w * h) / Math.max(a.width * a.height, b.width * b.height) > 0.6;
  };

  // правый щелчок: Chrome сам назвал адрес
  function bySrc(src) {
    for (const el of document.images)
      if (el.currentSrc === src || el.src === src) {
        const p = fromImg(el, []);
        if (p) return p;
      }
    return { el: null, cur: src, better: [], svg: C.isSvg(src), nw: 0, nh: 0, bw: 0, bh: 0, paper: paper(document.documentElement) };
  }

  globalThis.LupaFind = { at, bySrc, hovered };
})();
