import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';

const src = (f) => fs.readFileSync(new URL(`../extension/${f}`, import.meta.url), 'utf8');
const locale = (l) => JSON.parse(src(`_locales/${l}/messages.json`));
const i18n = { getMessage: (k) => locale('en')[k].message, getUILanguage: () => 'en' };
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

async function parse(data) {
  const posted = [];
  class XHR { open() {} send() {} }
  const w = {
    XMLHttpRequest: XHR, location: { origin: 'https://x.com' }, addEventListener() {},
    postMessage: (m) => posted.push(m), fetch: async () => ({ clone: () => ({ json: async () => data }) }),
  };
  vm.runInNewContext(src('x-interceptor.js'), { window: w, location: w.location, document: { readyState: 'complete' }, URL });
  await w.fetch('https://x.com/i/api/graphql/a/B');
  await tick();
  return posted.flatMap((m) => m.items);
}
const media = (id, extra = {}) => ({
  id_str: id, media_url_https: `https://pbs.twimg.com/amplify_video_thumb/${id}/img/a.jpg`,
  video_info: { variants: [
    { content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/a.m3u8' },
    { content_type: 'video/mp4', bitrate: 1, url: `https://video.twimg.com/${id}-lo.mp4` },
    { content_type: 'video/mp4', bitrate: 9, url: `https://video.twimg.com/${id}-hi.mp4` },
  ] }, ...extra,
});
const tweet = (id, user, list) => ({
  rest_id: id, core: { user_results: { result: { core: { screen_name: user } } } },
  legacy: { extended_entities: { media: list } },
});

test('picks the highest-bitrate MP4', async () => {
  const [it] = await parse(tweet('1', 'ana', [media('10')]));
  assert.match(it.url, /10-hi\.mp4$/);
});

test('a reused video keeps the user and ID of each post', async () => {
  const items = await parse([tweet('1', 'ana', [media('10')]), tweet('2', 'beto', [media('10', { source_status_id_str: '1' })])]);
  for (const [id, user] of [['1', 'ana'], ['2', 'beto']]) {
    const it = items.find((i) => i.tweetId === id);
    assert.deepEqual([it.tweetId, it.user], [id, user]);
  }
});

test('the X button uses the visible post and tells several videos apart', async () => {
  const items = await parse([
    tweet('1', 'ana', [media('10')]), tweet('2', 'beto', [media('10')]), tweet('3', 'caro', [media('30'), media('31')]),
  ]);
  let onMessage;
  const window = { addEventListener: (type, f) => { if (type === 'message') onMessage = f; } };
  const ctx = vm.createContext({
    window, URL, location: { pathname: '/' }, document: {}, chrome: { i18n, runtime: { onMessage: { addListener() {} } } }, MutationObserver: class { observe() {} },
  });
  vm.runInContext(src('shared.js') + src('x-button.js'), ctx);
  onMessage({ source: window, data: { source: 'video-downloader', items } });
  const video = (id, tweetId) => ({
    poster: id && `https://pbs.twimg.com/amplify_video_thumb/${id}/img/a.jpg?name=small`,
    closest: () => ({ querySelector: () => ({ closest: () => ({ getAttribute: () => `/u/status/${tweetId}` }) }) }),
  });
  assert.equal(ctx.resolve(video('10', '1')).user, 'ana');
  assert.equal(ctx.resolve(video('10', '2')).user, 'beto');
  assert.match(ctx.resolve(video('31', '3')).url, /31-hi/);
  assert.match(ctx.resolve(video(null, '3')).url, /30-hi/);
});

async function download(item) {
  let onConnect, onMessage;
  const sent = [];
  const listeners = [];
  vm.runInNewContext(src('background.js'), {
    setTimeout, chrome: {
      i18n: { getMessage: (k, v) => i18n.getMessage(k) + (v || '') },
      runtime: { onConnect: { addListener: (f) => listeners.push(f) }, onInstalled: { addListener() {} } },
      contextMenus: { onClicked: { addListener() {} } },
      downloads: { download: async () => 7, search: async () => [item] },
    },
  });
  onConnect = (p) => listeners.forEach((f) => f(p));
  onConnect({ name: 'x-download', onMessage: { addListener: (f) => (onMessage = f) }, postMessage: (m) => sent.push(m) });
  await onMessage({ url: 'https://video.twimg.com/a.mp4', filename: 'X/a.mp4' });
  return sent[0];
}

test('X reports a download interrupted by Chrome', async () => {
  assert.equal((await download({ state: 'complete' })).done, true);
  assert.match((await download({ state: 'interrupted', error: 'NETWORK_FAILED' })).error, /NETWORK_FAILED/);
});

test('YouTube ignores double clicks and recognizes /live/', () => {
  let click, connects = 0;
  const btn = { style: {}, matches: () => false, showPopover() { this.shown = true; }, addEventListener: (_, f) => (click = f) };
  const ev = { addListener() {} };
  vm.runInNewContext(src('shared.js') + src('youtube-button.js'), {
    document: { createElement: () => btn, body: { appendChild() {} }, addEventListener() {} },
    window: { addEventListener() {} }, setInterval() {}, setTimeout, URL, URLSearchParams,
    location: { pathname: '/live/abc', search: '', href: 'https://www.youtube.com/live/abc' },
    chrome: { i18n, runtime: { onMessage: ev, connect: () => (connects++, { onMessage: ev, onDisconnect: ev, postMessage() {} }) } },
  });
  assert.equal(btn.shown, true);
  click(); click();
  assert.equal(connects, 1);
  assert.equal(btn.textContent, 'Starting…');
});

test('locales match and cover every message in use', () => {
  const keys = Object.keys(locale('en')).sort();
  assert.deepEqual(Object.keys(locale('es')).sort(), keys);
  const code = ['shared.js', 'x-button.js', 'youtube-button.js', 'background.js'].map(src).join('');
  const used = [...code.matchAll(/TEXT\.(\w+)|\bt\('(\w+)'/g)].map((m) => m[1] || m[2]);
  assert.deepEqual(used.filter((k) => !keys.includes(k)), []);
  assert.deepEqual(keys.filter((k) => k !== 'extDescription' && !used.includes(k)), []);
});

test('every file in the manifest exists', () => {
  const m = JSON.parse(src('manifest.json'));
  const files = [m.background.service_worker, ...Object.values(m.icons), ...m.content_scripts.flatMap((c) => c.js)];
  for (const f of files) assert.ok(fs.existsSync(new URL(`../extension/${f}`, import.meta.url)), f);
});
