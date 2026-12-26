// Клавиша и мышь. Работает в каждом фрейме, просмотр показывает верхний.
// Пока клавишу не нажали, скрипт только помнит, где мышь.
(() => {
  if (globalThis.__lupa?.()) return; // уже работает в этом фрейме
  const { HOLD, settings } = globalThis.LupaCore;
  const { at, bySrc, hovered } = globalThis.LupaFind;
  const V = globalThis.LupaView;

  const TOP = window === window.top;
  // после обновления расширения старый скрипт остаётся на странице: связи у него нет, но Z здесь работает
  const alive = () => {
    try {
      return !!chrome.runtime?.id;
    } catch {
      return false;
    }
  };
  globalThis.__lupa = alive;
  const send = async (m) => {
    if (!alive()) return null;
    try {
      return (await chrome.runtime.sendMessage(m)) ?? null;
    } catch {
      return null;
    }
  };

  const off = new AbortController();
  const on = (types, f, o = {}, target = window) => {
    for (const t of types.split(" ")) target.addEventListener(t, f, { capture: true, signal: off.signal, ...o });
  };
  // вместо старого скрипта пришёл новый
  const HELLO = "lupa-new-script";
  window.dispatchEvent(new Event(HELLO));
  on(HELLO, () => {
    V.close();
    off.abort();
  });

  let conf = settings();
  const load = (o) => (conf = settings(o));
  try {
    chrome.storage.local.get(["key", "off"]).then(load, () => {});
    chrome.storage.onChanged.addListener((ch, area) => area === "local" && alive() && chrome.storage.local.get(["key", "off"]).then(load, () => {}));
  } catch {}
  const site = () => {
    try {
      const a = location.ancestorOrigins;
      return new URL(a?.length ? a[a.length - 1] : location.href).hostname;
    } catch {
      return "";
    }
  };

  // — где мышь
  let mouse = null;
  let here = false; // мышь не уходила из этого фрейма
  let menuAt = null; // последний правый щелчок
  on("pointermove pointerover pointerdown", (e) => {
    mouse = { x: e.clientX, y: e.clientY };
    here = true;
  }, { passive: true });
  on("pointerout", (e) => e.relatedTarget || (here = false), { passive: true });
  on("contextmenu", (e) => (menuAt = { x: e.clientX, y: e.clientY, t: Date.now() }), { passive: true });

  // {pic} — картинка в этом фрейме, {frame} — мышь в другом, {} — под мышью ничего
  function look() {
    const h = hovered();
    // сразу после закрытия просмотра, или когда сайт заменил элемент под мышью, браузер ещё не знает, над чем она
    if (!h) return here ? at(mouse.x, mouse.y) : { frame: true };
    if (/^(?:iframe|frame|object|embed)$/.test(h.localName)) return { frame: true };
    return mouse ? at(mouse.x, mouse.y) : {};
  }

  // — состояние
  let press = null; // клавишу держат: {code, t, up: "" | "tap" | "long"}
  let away = ""; // во вложенном фрейме: что сейчас открыто наверху, "hold" | "stay"
  let mine = null; // просмотр, который начали отсюда: {id, how, over}
  let id = 0; // номер просмотра, открытого здесь
  const eaten = new Set(); // нажатия, которых сайт не видел: отпускание ему тоже не нужно
  const mode = () => {
    if (V.mode && !V.alive) V.close(); // сайт убрал наш просмотр вместе со своим окном
    return V.mode || (!TOP && alive() ? away : "");
  };
  const eat = (e) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  const plain = ({ el, ...p }) => p; // элемент через сообщение не передать
  const ME = Math.random(); // примета фрейма: по ней верхний попросит файл именно у нас

  async function show(pic, how) {
    const me = (mine = { id: Math.random(), how });
    if (TOP || !alive()) return void openHere(pic, how, me.id);
    away = how;
    const r = await send({ t: "top", m: { t: "show", id: me.id, pic: { ...plain(pic), from: pic.from ?? ME }, mode: how } });
    // наверху нельзя (там нет нашего скрипта) или файл туда не отдают — показываем прямо в этом фрейме
    if (r === "shown" || r === "closed" || mine !== me) return;
    away = "";
    if (pic.el) void openHere(pic, me.how, me.id);
    else mine = null;
  }
  function openHere(pic, how, n) {
    const r = V.show(pic, how);
    id = n;
    listen();
    tellFrames(how);
    return r;
  }
  const tellFrames = (how) => TOP && void send({ t: "all", m: { t: "state", mode: how, id } });
  function stay() {
    if (mine) mine.how = "stay";
    if (V.mode) {
      V.stay();
      tellFrames("stay");
    } else if (away) {
      away = "stay";
      void send({ t: "top", m: { t: "stay" } });
    }
  }
  function close() {
    press = mine = null;
    if (V.mode) V.close();
    else if (away) {
      away = "";
      void send({ t: "top", m: { t: "close" } });
    }
  }
  V.onEnd = () => {
    linger();
    tellFrames("");
  };
  V.bytesOf = (pic) => send({ t: "all", m: { t: "bytes", from: pic.from, u: pic.cur } });

  // — клавиши
  // где печатают, Z — это буква
  function typing(e) {
    let el = e.composedPath()[0];
    if (!(el instanceof Element)) el = document.activeElement;
    for (let s; el; el = s.activeElement) {
      if (el.isContentEditable || /^(?:textarea|select)$/.test(el.localName) || /^(?:textbox|searchbox|combobox)$/.test(el.getAttribute("role") || "")) return true;
      if (el.localName === "input" && !/^(?:button|checkbox|radio|range|color|file|image|reset|submit)$/.test(el.type)) return true;
      try {
        s = chrome.dom.openOrClosedShadowRoot(el);
      } catch {
        s = el.shadowRoot;
      }
      if (!s?.activeElement) break;
    }
    return document.designMode === "on";
  }

  function start(e) {
    if (e.code !== conf.key || e.repeat || e.isComposing || e.keyCode === 229 || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    if (typing(e) || conf.off.includes(site())) return;
    const { pic, frame } = look();
    if (pic) {
      eat(e);
      eaten.add(e.code);
      press = { code: e.code, t: e.timeStamp, up: "" };
      void show(pic, "hold");
    } else if (frame) void ask(e);
  }
  // мышь в другом фрейме: спросить можно только сообщением, поэтому само нажатие сайту остаётся
  async function ask(e) {
    const me = (press = { code: e.code, t: e.timeStamp, up: "" });
    const r = await send({ t: "ask" });
    if (press !== me) return;
    if (!r?.pic || me.up === "long") return void (press = null);
    void show(r.pic, me.up ? "stay" : "hold");
    if (me.up) press = null;
  }

  on("keydown", (e) => {
    if (!e.isTrusted) return;
    const m = mode();
    if (!m) return e.repeat && eaten.has(e.code) ? eat(e) : start(e); // клавишу ещё не отпустили
    if (e.key === "Meta" && m === "hold") return close(); // на Mac отпускание при зажатой ⌘ не приходит
    if (e.ctrlKey || e.metaKey || e.altKey || /^(?:F\d+|Control|Shift|Alt|AltGraph|Meta|CapsLock|Audio.*|Media.*|PrintScreen)$/.test(e.key)) return;
    eat(e);
    if (e.repeat) return; // клавишу зажали ещё до просмотра: её отпускание сайту нужно
    eaten.add(e.code);
    if (e.key === "Escape" || e.code === conf.key) close(); // новое нажатие при удержании — значит, отпускание потерялось
  });
  on("keyup", (e) => {
    if (!e.isTrusted) return;
    if (press && e.code === press.code) {
      const long = e.timeStamp - press.t > HOLD;
      if (!mode()) press.up = long ? "long" : "tap"; // картинку ещё ищут в другом фрейме
      else if (long) close();
      else {
        press = null;
        stay();
      }
    }
    if (eaten.delete(e.code)) eat(e);
  });
  // отпускание могло прийтись на другое окно или вкладку — картинка не должна залипнуть
  const lost = () => {
    eaten.clear();
    if (mode() === "hold") close();
    press = null;
  };
  on("blur", (e) => e.target === window && lost());
  on("pagehide", () => (lost(), V.close()));
  on("visibilitychange", () => document.hidden && lost(), {}, document);

  // — мышь в просмотре. Слушатели стоят с начала страницы, иначе сайт успел бы раньше, но пока
  // просмотр закрыт, ничего не делают. Колесо и касания слушаем, только пока он открыт: иначе страдает прокрутка
  let ctl = null;
  let wheelAt = -1e9;
  let held = false;
  let out = false;
  const guard = (types, f) =>
    on(types, (e) => {
      if (!ctl || !e.isTrusted) return; // щелчки, которые делает сам сайт, — его дело
      mode(); // сайт мог убрать просмотр вместе со своим окном
      f(e);
    });
  guard("pointerdown", (e) => {
    held = true;
    out = false;
    e.stopImmediatePropagation();
    V.down(e);
  });
  guard("pointermove", (e) => {
    if (V.mode === "stay" || held) e.stopImmediatePropagation();
    V.move(e);
  });
  guard("mousemove", (e) => (V.mode === "stay" || held) && e.stopImmediatePropagation());
  guard("pointerup pointercancel", (e) => {
    held = false;
    e.stopImmediatePropagation();
    out = V.up(e);
  });
  guard("click", (e) => {
    eat(e);
    if (out && V.mode) close();
    out = false;
  });
  guard("mousedown mouseup dblclick auxclick dragstart selectstart", eat);
  guard("contextmenu", (e) => e.stopImmediatePropagation()); // «Сохранить картинку как…» остаётся

  function listen() {
    ctl?.abort();
    ctl = new AbortController();
    const add = (types, f, target = window) => {
      for (const t of types.split(" ")) target?.addEventListener(t, f, { capture: true, passive: false, signal: ctl.signal });
    };
    add("wheel", (e) => {
      if (!e.isTrusted || (!mode() && e.timeStamp - wheelAt > 150)) return; // просмотр закрыт, инерция колеса кончилась
      wheelAt = e.timeStamp;
      eat(e);
      V.wheel(e);
    });
    add("touchstart touchmove touchend", (e) => e.stopImmediatePropagation());
    add("scroll resize", () => V.place());
    add("resize scroll", () => V.place(), globalThis.visualViewport);
    add("fullscreenchange", () => close(), document);
  }
  // закрыли — ещё мгновение придерживаем хвосты: второй щелчок двойного, инерцию колеса, нажатую кнопку мыши
  function linger() {
    const mine = ctl;
    const from = performance.now();
    const check = () => {
      if (mine !== ctl || V.mode) return;
      const now = performance.now();
      if (now - from < 350 || (held && now - from < 5000) || now - wheelAt < 150) return void setTimeout(check, 60);
      mine?.abort();
      ctl = null;
      held = false;
    };
    setTimeout(check, 60);
  }

  // — сообщения от фона (страница их подделать не может)
  async function bytes(u) {
    const blob = await fetch(u).then((r) => (r.ok ? r.blob() : null)).catch(() => null) || (await redraw(u));
    if (!blob || blob.size > 3e7 || !/^image\//.test(blob.type)) return null;
    return new Promise((ok) => {
      const r = new FileReader();
      r.onloadend = () => ok(r.result || null);
      r.readAsDataURL(blob);
    });
  }
  async function redraw(u) {
    const im = [...document.images].find((i) => i.currentSrc === u && i.naturalWidth);
    if (!im) return null;
    try {
      const c = new OffscreenCanvas(im.naturalWidth, im.naturalHeight);
      c.getContext("2d").drawImage(im, 0, 0);
      return await c.convertToBlob();
    } catch {
      return null; // чужая картинка: байты читать нельзя
    }
  }
  const HANDLE = {
    find: () => {
      if (!mouse || (!hovered() && !here)) return undefined;
      const { pic } = look();
      return pic && { pic: { ...plain(pic), from: ME } };
    },
    bytes: (m) => (m.from === ME ? bytes(m.u) : undefined),
    menu: (m) => {
      if (mode()) return true; // щёлкнули по картинке в самом просмотре
      const near = menuAt && Date.now() - menuAt.t < 60000 ? at(menuAt.x, menuAt.y).pic : null;
      const same = near && (near.cur === m.src || near.el?.src === m.src);
      press = null;
      void show(same ? near : bySrc(m.src), "stay");
      return true;
    },
    site: () => TOP && site(),
    show: (m) => TOP && openHere(m.pic, m.mode, m.id),
    stay: () => TOP && (stay(), true),
    close: () => TOP && (close(), true),
    state: (m) => {
      if (TOP) return true;
      if (mine?.id === m.id) {
        if (!m.mode) (away = ""), (mine.over = true);
      } else if (!mine || mine.over) away = m.mode; // иначе это весть о прошлом просмотре
      return true;
    },
  };
  try {
    chrome.runtime.onMessage.addListener((m, _, reply) => {
      if (off.signal.aborted) return;
      const r = HANDLE[m?.t]?.(m);
      if (r === undefined || r === false) return; // не наш случай: пусть ответит другой фрейм
      if (!(r instanceof Promise)) return void reply(r);
      r.then(reply, () => reply(null));
      return true;
    });
  } catch {}
})();
