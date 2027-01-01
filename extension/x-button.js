const byKey = new Map();

const thumbKey = (url) => {
  try { return 'thumb:' + new URL(url).pathname.replace(/\.\w+$/, ''); } catch { return null; }
};

window.addEventListener('message', (e) => {
  if (e.source !== window || e.data?.source !== 'video-downloader') return;
  for (const it of e.data.items) {
    // tweet:<id> points to the first video of the post; later ones do not overwrite it.
    for (const k of [thumbKey(it.thumb), it.tweetId && 'tweet:' + it.tweetId]) {
      if (k && !byKey.has(k)) byKey.set(k, it);
    }
  }
});

function tweetIdOf(el) {
  const art = el.closest('article');
  const link = art?.querySelector('a[href*="/status/"] time')?.closest('a') || art?.querySelector('a[href*="/status/"]');
  const href = link?.getAttribute('href') || location.pathname;
  return href.match(/\/status\/(\d+)/)?.[1] || null;
}

function resolve(video) {
  const fromPoster = video.poster && byKey.get(thumbKey(video.poster));
  const id = tweetIdOf(video);
  const fromTweet = id && byKey.get('tweet:' + id);
  // Several posts can share one video: if it is the same one, the visible post wins.
  if (fromPoster) return fromTweet?.url === fromPoster.url ? fromTweet : fromPoster;
  if (fromTweet) return fromTweet;
  // GIFs: X plays them as a direct MP4.
  if (/^https:\/\/video\.twimg\.com\/.+\.mp4/.test(video.currentSrc || video.src)) {
    return { url: video.currentSrc || video.src, tweetId: id, user: null };
  }
  return null;
}

function addButton(video) {
  const box = video.closest('[data-testid="videoPlayer"]') || video.parentElement;
  if (!box || box.querySelector('.video-downloader-button')) return;
  if (getComputedStyle(box).position === 'static') box.style.position = 'relative';

  const btn = createButton('⬇', TEXT.download, {
    position: 'absolute', top: '8px', left: '8px', zIndex: 9999,
    width: '34px', height: '34px', borderRadius: '50%',
    background: 'rgba(0,0,0,.65)', font: '600 16px system-ui',
  });
  btn.className = 'video-downloader-button';
  const stop = (e) => { e.stopPropagation(); e.preventDefault(); };
  for (const ev of ['pointerdown', 'mousedown', 'mouseup', 'pointerup']) btn.addEventListener(ev, stop, true);
  let busy = false;
  let timer;
  const show = (text, title = TEXT.download) => {
    clearTimeout(timer);
    setButton(btn, text, title);
  };
  // Errors keep their reason in the tooltip after the symbol goes back to normal.
  const flash = (text, title) => {
    show(text, title);
    timer = setTimeout(() => show('⬇', title), 1500);
  };
  btn.addEventListener('click', (e) => {
    stop(e);
    if (busy) return;
    const it = resolve(video);
    if (!it) return flash('✕', TEXT.noMp4);
    const name = ['x', it.user, it.tweetId || Date.now()].filter(Boolean).join('-').replace(/[^\w.-]/g, '_');
    const port = connect('x-download');
    if (!port) return flash('↻', TEXT.extensionUpdated);
    busy = true;
    show('…', TEXT.starting);
    const finish = (error) => {
      if (!busy) return;
      busy = false;
      if (error) flash('✕', error);
      else flash('✓');
    };
    port.onMessage.addListener((ev) => { finish(ev.error); port.disconnect(); });
    port.onDisconnect.addListener(() => finish(TEXT.connectionLost));
    port.postMessage({ url: it.url, filename: `X/${name}.mp4` });
  }, true);
  box.appendChild(btn);
}

let queued = false;
const scan = () => {
  queued = false;
  document.querySelectorAll('article video, [data-testid="videoPlayer"] video').forEach(addButton);
};
new MutationObserver(() => {
  if (!queued) { queued = true; requestAnimationFrame(scan); }
}).observe(document.documentElement, { childList: true, subtree: true });
