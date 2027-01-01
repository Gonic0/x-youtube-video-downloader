// YouTube serves audio and video separately: yt-dlp does the download on the Mac through the
// native host (see install.sh).
const IDLE = '⬇ MP4';
const btn = createButton(IDLE, TEXT.downloadYoutube, {
  inset: 'auto 24px 24px auto', margin: '0',
  padding: '10px 16px', borderRadius: '20px', whiteSpace: 'nowrap',
  background: 'rgba(0,0,0,.75)', font: '600 14px system-ui',
});
// YouTube leaves <html> and <body> with zero height, which pushed a plain position:fixed button
// off screen. A popover lives in the top layer and is positioned against the window.
btn.popover = 'manual';

// Running or just finished downloads: YouTube switches videos without reloading the page, so each
// one keeps its own state.
const states = new Map(); // id -> { text, title, active }

const videoId = ({ pathname, search } = location) => {
  if (pathname === '/watch') return new URLSearchParams(search).get('v');
  return pathname.match(/^\/(?:shorts|live)\/([^/]+)/)?.[1] || null;
};

const update = () => {
  const id = videoId();
  const st = states.get(id);
  setButton(btn, st?.text || IDLE, st?.title || TEXT.downloadYoutube);
  const open = btn.matches(':popover-open');
  try {
    if (id && !open) btn.showPopover();
    else if (!id && open) btn.hidePopover();
  } catch {}
};

const label = (ev) => {
  if (ev.stage === 'merge') return TEXT.merging;
  return (ev.stage > 1 ? TEXT.audio + ' ' : '⬇ ') + ev.pct + '%';
};

function start(url) {
  const id = videoId(new URL(url));
  if (!id || states.get(id)?.active) return;
  // A video chosen from a link has no button on this page.
  const elsewhere = id !== videoId();
  const set = (text, title, active = true) => {
    const st = { text, title, active };
    states.set(id, st);
    update();
    if (elsewhere && !active) toast(title || text);
    if (!active) setTimeout(() => { if (states.get(id) === st) { states.delete(id); update(); } }, 3000);
  };
  set(TEXT.starting);
  if (elsewhere) toast(TEXT.starting);
  const port = connect('youtube-download');
  if (!port) return set('↻ ' + TEXT.reloadPage, TEXT.extensionUpdated, false);
  port.onMessage.addListener((ev) => {
    if (!ev.error && !ev.done) return set(label(ev));
    if (ev.error) set('✕ ' + ev.error.slice(0, 40), ev.error, false);
    else set('✓ ' + TEXT.done, undefined, false);
    port.disconnect();
  });
  port.onDisconnect.addListener(() => {
    if (states.get(id)?.active) set('✕ ' + TEXT.connectionLost, TEXT.mayContinue, false);
  });
  port.postMessage({ url });
}

btn.addEventListener('click', () => start(location.href));
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'download') start(msg.url || location.href);
});

// Besides YouTube's events, check every second: some navigations (playlists, autoplay, layout
// changes) do not fire them or replace the body.
const ensure = () => {
  if (!btn.isConnected && document.body) document.body.appendChild(btn);
  update();
};
ensure();
document.addEventListener('yt-navigate-finish', ensure);
window.addEventListener('popstate', ensure);
setInterval(ensure, 1000);
