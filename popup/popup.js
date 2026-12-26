const { goodKey, keyName, ruName, settings } = LupaCore;
const $ = (id) => document.getElementById(id);
let conf = settings();
let host = "";
let wait = false;

function draw(note = "") {
  $("key").textContent = wait ? "Нажмите клавишу" : keyName(conf.key);
  $("key").classList.toggle("wait", wait);
  $("key").setAttribute("aria-label", wait ? "Нажмите новую клавишу" : `Сменить клавишу, сейчас ${keyName(conf.key)}`);
  const ru = ruName(conf.key);
  $("ru").textContent = wait ? "Отмена: Esc" : ru ? `В русской раскладке это ${ru}` : "";
  $("note").textContent = note;
  $("site").hidden = !host;
  $("none").hidden = !!host;
  $("host").textContent = host;
  $("on").checked = !conf.off.includes(host);
}
const save = () => chrome.storage.local.set(conf);

$("key").onclick = () => {
  wait = !wait;
  draw();
};
$("key").onblur = () => wait && ((wait = false), draw());
addEventListener("keydown", (e) => {
  if (!wait || e.isComposing) return;
  if (/^(?:Control|Shift|Alt|AltGraph|Meta)$/.test(e.key)) return;
  e.preventDefault();
  if (e.key === "Escape") {
    wait = false;
    return draw();
  }
  if (e.ctrlKey || e.altKey || e.metaKey || !goodKey(e.code)) return draw("Подойдёт буква, цифра или знак, без Ctrl и Alt.");
  wait = false;
  conf.key = e.code;
  void save();
  draw();
});
$("on").onchange = () => {
  conf.off = conf.off.filter((h) => h !== host);
  if (!$("on").checked) conf.off.push(host);
  void save();
};

(async () => {
  conf = settings(await chrome.storage.local.get(["key", "off"]));
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
  try {
    const u = new URL(tab.url);
    if (/^https?:$/.test(u.protocol) && !/^(?:chromewebstore\.google\.com)$/.test(u.hostname)) host = u.hostname;
  } catch {}
  // адрес вкладки Chrome даёт после щелчка по значку, а если не дал — его знает страница
  if (!host && tab) host = (await chrome.tabs.sendMessage(tab.id, { t: "site" }, { frameId: 0 }).catch(() => "")) || "";
  draw();
  // страница открыта раньше, чем поставили расширение: включаем его в ней прямо сейчас
  if (host) void chrome.runtime.sendMessage({ t: "wake", tab: tab.id }).catch(() => {});
})();
