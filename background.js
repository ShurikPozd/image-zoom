// Пункт меню и связь между фреймами одной вкладки. В сеть не ходит.
const FILES = chrome.runtime.getManifest().content_scripts[0].js;

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => chrome.contextMenus.create({ id: "zoom", title: "Увеличить картинку", contexts: ["image"] }));
});

const tell = (tab, m, frameId) => chrome.tabs.sendMessage(tab, m, frameId === undefined ? {} : { frameId }).catch(() => null);

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "zoom" || !info.srcUrl || !(tab?.id >= 0)) return;
  const frame = info.frameId || 0;
  const m = { t: "menu", src: info.srcUrl };
  if (await tell(tab.id, m, frame)) return;
  await wake(tab.id, frame ? [0, frame] : [0]);
  if ((await tell(tab.id, m, frame)) || !frame) return;
  await tell(tab.id, m, 0); // в чужой фрейм старой вкладки не пускают — откроет страница, по адресу
});

// страница открыта раньше, чем поставили или обновили расширение: скрипта в ней ещё нет
async function wake(tabId, frameIds) {
  const run = (target) => chrome.scripting.executeScript({ target: { tabId, ...target }, files: FILES, injectImmediately: true }).then(() => true, () => false);
  if (frameIds) return Promise.all(frameIds.map((f) => run({ frameIds: [f] })));
  return run({ allFrames: true });
}

chrome.runtime.onMessage.addListener((m, from, reply) => {
  const tab = from.tab?.id;
  let r;
  if (m?.t === "wake" && !from.tab) r = tell(m.tab, { t: "state", mode: "" }, 0).then((ok) => ok || wake(m.tab));
  else if (tab === undefined) return;
  else if (m?.t === "ask") r = tell(tab, { t: "find" });
  else if (m?.t === "top") r = tell(tab, m.m, 0);
  else if (m?.t === "all") r = tell(tab, m.m);
  else return;
  r.then(reply, () => reply(null));
  return true;
});

// Расширение из папки: новая версия на диске подхватывается сама
async function fresh() {
  try {
    const mine = chrome.runtime.getManifest();
    if (mine.update_url) return;
    if (!(await chrome.alarms.get("fresh"))) await chrome.alarms.create("fresh", { periodInMinutes: 1 });
    const disk = await (await fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" })).json();
    if (disk?.version && disk.version !== mine.version) chrome.runtime.reload();
  } catch {}
}
chrome.alarms.onAlarm.addListener(fresh);
void fresh();
