// Просмотр: тёмный фон и картинка, больше ничего. Появляется только по команде и убирается целиком.
(() => {
  if (globalThis.LupaView) return;
  const C = globalThis.LupaCore;

  const CSS = `
    :host{color-scheme:only light}
    .bg{position:absolute;inset:0;background:rgb(13 15 20/.88)}
    .pic{position:absolute;left:50%;top:50%;box-shadow:0 12px 48px rgb(0 0 0/.5)}
    .pic>*{position:absolute;inset:0;width:100%;height:100%;display:block;-webkit-user-drag:none;user-select:none}
    @media(prefers-reduced-motion:no-preference){
      .bg,.pic{animation:in .1s ease-out}
      .grow{transition:width .16s ease-out,height .16s ease-out,transform .16s ease-out}
    }
    @keyframes in{from{opacity:0}}`;

  let v = null; // открытый просмотр
  let onEnd = () => {};
  let bytesOf = null; // спросить байты у фрейма, где лежит картинка

  // окно без полосы прокрутки; если страницу увеличили щипком — видимая её часть
  const area = () => {
    const a = globalThis.visualViewport;
    return a ? { x: a.offsetLeft, y: a.offsetTop, w: a.width, h: a.height } : { x: 0, y: 0, w: innerWidth, h: innerHeight };
  };

  function build(mode) {
    const host = document.createElement("div");
    const st = (k, val) => host.style.setProperty(k, val, "important");
    // стили сайта до просмотра не достают: всё сброшено, внутри закрытый shadow root
    for (const [k, val] of Object.entries({ all: "initial", position: "fixed", display: "block", margin: "0", padding: "0", border: "0", "max-width": "none", "max-height": "none", overflow: "hidden", "z-index": "2147483647", background: "none", "touch-action": "none", "overscroll-behavior": "contain", contain: "strict" })) st(k, val);
    host.setAttribute("role", "dialog");
    host.setAttribute("aria-label", "Просмотр картинки");
    const root = host.attachShadow({ mode: "closed" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    root.adoptedStyleSheets = [sheet];
    const bg = document.createElement("div");
    bg.className = "bg";
    const pic = document.createElement("div");
    pic.className = "pic";
    pic.style.display = "none";
    root.append(bg, pic);
    v = { host, st, pic, mode, p: { s: 1, x: 0, y: 0 }, w: 0, h: 0, touched: false, drag: null, loads: new Set() };
    // модальное окно сайта делает всё снаружи неживым, поэтому встаём внутрь него
    const modal = [...document.querySelectorAll("dialog:modal")].at(-1);
    (modal || document.documentElement).append(host);
    // верхний слой: выше полного экрана, окон и меню сайта
    try {
      host.popover = "manual";
      host.showPopover();
    } catch {}
    setMode(mode);
    place();
  }

  function setMode(mode) {
    v.mode = mode;
    // пока держат клавишу, страница под просмотром не замечает, что мышь ушла: её подсказки и меню на месте
    v.st("pointer-events", mode === "hold" && !v.far ? "none" : "auto");
  }

  function place(grow) {
    const a = area();
    v.st("left", a.x + "px");
    v.st("top", a.y + "px");
    v.st("width", a.w + "px");
    v.st("height", a.h + "px");
    if (!v.w) return;
    v.f = C.fit(v.w, v.h, a.w, a.h, { svg: v.svg, page: v.bw / v.w });
    v.p = v.touched ? C.clampPan(v.p, v.w, v.h, a.w, a.h) : { s: v.f, x: 0, y: 0 };
    const w = v.w * v.p.s;
    const h = v.h * v.p.s;
    v.pic.classList.toggle("grow", !!grow);
    v.pic.style.width = w + "px";
    v.pic.style.height = h + "px";
    v.pic.style.transform = `translate(${v.p.x - w / 2}px,${v.p.y - h / 2}px)`;
  }

  // новые размеры картинки; то, что человек уже приблизил, на экране не прыгает
  function size(w, h) {
    const first = !v.w;
    if (!first && v.touched) v.p.s *= v.w / w;
    v.w = w;
    v.h = h;
    place(!first && !v.touched);
    v.pic.style.display = "block";
  }

  function put(el, w, h) {
    const old = [...v.pic.children];
    v.pic.append(el);
    size(w, h);
    for (const o of old) o.remove();
  }

  function load(u, me, policy) {
    return new Promise((done) => {
      const im = new Image();
      const end = (r) => {
        clearTimeout(t);
        me.loads.delete(im);
        im.onload = im.onerror = null;
        if (!r) im.removeAttribute("src"); // не качать дальше
        done(r);
      };
      const t = setTimeout(end, 30000, null);
      me.loads.add(im);
      im.stop = () => end(null);
      if (policy) im.referrerPolicy = policy; // как у картинки на странице
      im.decoding = "async";
      im.draggable = false;
      im.alt = "";
      im.onerror = () => end(null);
      im.onload = () => im.decode().then(() => end(im), () => end(im));
      im.src = u;
    });
  }

  // уже загруженное на странице рисуем сразу: без сети, даже если адрес больше не открывается
  function snapshot(el, svg) {
    if (svg || el?.localName !== "img" || !el.complete || !el.naturalWidth) return null;
    try {
      const k = Math.min(1, 4096 / Math.max(el.naturalWidth, el.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(el.naturalWidth * k));
      c.height = Math.max(1, Math.round(el.naturalHeight * k));
      c.getContext("2d").drawImage(el, 0, 0, c.width, c.height);
      return c;
    } catch {
      return null;
    }
  }

  const dims = (im, pic) => {
    // у SVG без размеров берём пропорции со страницы
    if (im.naturalWidth && im.naturalHeight) return [im.naturalWidth, im.naturalHeight];
    return [pic.bw || 300, pic.bh || 300];
  };

  async function show(pic, mode) {
    if (v) close();
    build(mode);
    const me = v;
    me.svg = pic.svg;
    me.bw = pic.bw || 0;
    me.far = pic.from !== undefined;
    setMode(mode);
    me.pic.style.background = pic.paper || "#fff";
    let have = 0;
    const c = snapshot(pic.el, pic.svg);
    if (c) {
      put(c, pic.nw, pic.nh);
      have = pic.nw * pic.nh;
    }
    const swap = (im, more) => {
      const [w, h] = dims(im, pic);
      if (w * h < have * more) return false;
      if (!have && !pic.svg && Math.max(w, h) < 40) return false; // вместо картинки пришла заглушка
      have = w * h;
      put(im, w, h);
      return true;
    };
    const first = async () => {
      let im = pic.cur && (await load(pic.cur, me, pic.policy));
      if (!im && v === me && pic.from !== undefined && bytesOf) {
        const data = await bytesOf(pic).catch(() => null);
        if (data && v === me) im = await load(data, me);
      }
      return v === me && !!im && swap(im, 1);
    };
    // у srcset браузер сообщает не размер файла, а размер места под него: настоящий узнаём, загрузив файл (он в кэше)
    const real = (!c || pic.dense) && (await first());
    let sharp = false;
    for (const b of pic.better) {
      if (v !== me || sharp) break;
      const im = await load(b.u, me, pic.policy);
      if (v === me && im) sharp = swap(im, 1.05);
    }
    // снимок — неподвижный: если крупнее ничего нет, ставим сам файл (в нём может быть анимация)
    if (v === me && c && !sharp && !real) await first();
    if (have) return "shown";
    if (v !== me) return "closed";
    close(); // показать нечего — молча убираемся
    return "empty";
  }

  function close() {
    if (!v) return;
    const me = v;
    v = null;
    for (const im of [...me.loads]) im.stop();
    me.host.remove();
    onEnd(me);
  }

  const mid = (e) => {
    const a = area();
    return [e.clientX - a.x - a.w / 2, e.clientY - a.y - a.h / 2];
  };
  function wheel(e) {
    if (!v?.w || !e.deltaY) return;
    v.touched = true;
    v.p = C.zoomAt(v.p, C.wheelFactor(e), ...mid(e), v.f);
    if (v.p.s <= v.f * 1.001 && !v.p.x && !v.p.y) v.touched = false;
    place();
  }
  function down(e) {
    if (!v || e.button !== 0) return;
    const [x, y] = mid(e);
    const w = (v.w * v.p.s) / 2;
    const h = (v.h * v.p.s) / 2;
    v.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, p: { ...v.p }, moved: false, out: Math.abs(x - v.p.x) > w || Math.abs(y - v.p.y) > h };
    try {
      if (v.mode === "stay") v.host.setPointerCapture(e.pointerId);
    } catch {}
  }
  function move(e) {
    const d = v?.drag;
    if (!d || e.pointerId !== d.id || !v.w) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    if (!d.moved) v.st("cursor", "grabbing");
    d.moved = v.touched = true;
    v.p = { s: v.p.s, x: d.p.x + dx, y: d.p.y + dy };
    place();
  }
  // → true, если это был щелчок мимо картинки
  function upAt(e) {
    const d = v?.drag;
    if (!d || e.pointerId !== d.id) return false;
    v.drag = null;
    v.st("cursor", "default");
    return !d.moved && d.out && e.type === "pointerup";
  }

  globalThis.LupaView = {
    show,
    close,
    wheel,
    down,
    move,
    up: upAt,
    place: () => v && place(),
    stay: () => v && setMode("stay"),
    get mode() {
      return v ? v.mode : "";
    },
    get alive() {
      return !!v?.host.isConnected && v.host.checkVisibility();
    },
    set onEnd(f) {
      onEnd = f;
    },
    set bytesOf(f) {
      bytesOf = f;
    },
  };
})();
