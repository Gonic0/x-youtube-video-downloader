// Runs in the page's MAIN world: reads X's internal API responses (MV3 webRequest cannot read
// bodies) and hands the MP4 URLs to x-button.js.
(() => {
  const seen = new Set(); // videos already sent
  const post = (items) => window.postMessage({ source: 'video-downloader', items }, location.origin);

  const best = (variants) => {
    const mp4 = (variants || []).filter((v) => v && v.content_type === 'video/mp4' && v.url);
    mp4.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
    return mp4[0]?.url || null;
  };

  const screenName = (tweet) => {
    const u = tweet.core?.user_results?.result;
    return u?.core?.screen_name || u?.legacy?.screen_name || null;
  };

  function walk(node, ctx, out) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const n of node) walk(n, ctx, out); return; }
    if (node.rest_id && node.legacy && typeof node.legacy === 'object') {
      ctx = { tweetId: node.rest_id, user: screenName(node) || ctx.user };
    }
    if (node.video_info && node.media_url_https) {
      const url = best(node.video_info.variants);
      if (url) out.push({ thumb: node.media_url_https, url, tweetId: ctx.tweetId, user: ctx.user });
    }
    for (const k in node) if (k !== 'video_info') walk(node[k], ctx, out);
  }

  function handle(json) {
    const out = [];
    walk(json, {}, out);
    const fresh = out.filter((it) => {
      const k = it.thumb + '|' + it.tweetId;
      return !seen.has(k) && seen.add(k);
    });
    if (fresh.length) post(fresh);
  }

  const isApi = (url) => /\/graphql\/|\/i\/api\/|api\.(x|twitter)\.com/.test(String(url || ''));

  const urls = new WeakMap(); // XHR -> URL
  const XHR = window.XMLHttpRequest.prototype;
  const open = XHR.open, send = XHR.send;
  XHR.open = function (method, url) { urls.set(this, url); return open.apply(this, arguments); };
  XHR.send = function () {
    if (isApi(urls.get(this))) {
      this.addEventListener('load', () => {
        try {
          const t = this.responseType;
          if (t === 'json') handle(this.response);
          else if (t === '' || t === 'text') handle(JSON.parse(this.responseText));
        } catch {}
      });
    }
    return send.apply(this, arguments);
  };

  const origFetch = window.fetch;
  window.fetch = async function (input) {
    const res = await origFetch.apply(this, arguments);
    const url = typeof input === 'string' ? input : input?.url;
    if (isApi(url)) res.clone().json().then(handle).catch(() => {});
    return res;
  };

  // When a post is opened directly, some of the data may be embedded in the HTML.
  const scanInitial = () => { try { if (window.__INITIAL_STATE__) handle(window.__INITIAL_STATE__); } catch {} };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scanInitial);
  else scanInitial();
})();
