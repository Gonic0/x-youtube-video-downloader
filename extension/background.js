const t = chrome.i18n.getMessage;

// The tab may be gone; the download continues regardless.
const send = (tab, ev) => { try { tab.postMessage(ev); } catch {} };

// Right-click menu. The content script of the tab does the rest, as if its button had been clicked.
const YOUTUBE_VIDEOS = ['watch*', 'shorts/*', 'live/*'].map((path) => 'https://*.youtube.com/' + path);

chrome.runtime.onInstalled.addListener(() => {
  const title = t('menuDownload');
  chrome.contextMenus.create({
    id: 'x', title, contexts: ['page', 'video', 'image', 'link'],
    documentUrlPatterns: ['https://x.com/*', 'https://twitter.com/*'],
  });
  chrome.contextMenus.create({
    id: 'youtube-page', title, contexts: ['page', 'video'], documentUrlPatterns: YOUTUBE_VIDEOS,
  });
  chrome.contextMenus.create({
    id: 'youtube-link', title, contexts: ['link'],
    documentUrlPatterns: ['https://*.youtube.com/*'], targetUrlPatterns: YOUTUBE_VIDEOS,
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const url = info.menuItemId === 'youtube-link' ? info.linkUrl : undefined;
  // Fails only in tabs opened before the extension was loaded: they have no content script.
  chrome.tabs.sendMessage(tab.id, { type: 'download', url }).catch(() => {});
});

// X: Chrome does the download. Its state is polled until the end so that a failed download is not
// reported as done; each call also keeps the service worker alive.
async function downloadX({ url, filename }) {
  if (!/^https:\/\/video\.twimg\.com\//.test(url)) throw new Error(t('unsupportedUrl'));
  const id = await chrome.downloads.download({ url, filename, conflictAction: 'uniquify', saveAs: false });
  for (;;) {
    const [item] = await chrome.downloads.search({ id });
    if (!item) throw new Error(t('removed'));
    if (item.state === 'complete') return;
    if (item.state === 'interrupted') throw new Error(t('interrupted', item.error));
    await new Promise((r) => setTimeout(r, 500));
  }
}

chrome.runtime.onConnect.addListener((tab) => {
  if (tab.name !== 'x-download') return;
  tab.onMessage.addListener(async (msg) => {
    let ev = { done: true };
    try { await downloadX(msg); } catch (e) { ev = { error: e.message }; }
    send(tab, ev);
  });
});

// YouTube: bridge between the button in the tab and the native host, which streams progress.
chrome.runtime.onConnect.addListener((tab) => {
  if (tab.name !== 'youtube-download') return;
  tab.onMessage.addListener(({ url }) => {
    const host = chrome.runtime.connectNative('com.gonic0.video_downloader');
    let finished = false;
    host.onMessage.addListener((ev) => {
      if (ev.done || ev.error) finished = true;
      send(tab, ev);
    });
    host.onDisconnect.addListener(() => {
      if (finished) return;
      send(tab, { error: chrome.runtime.lastError?.message || t('hostClosed') });
    });
    host.postMessage({ url, lang: chrome.i18n.getUILanguage() });
  });
});
