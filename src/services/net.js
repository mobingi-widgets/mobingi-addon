// net.js - downloads for the host (the feed, add-on zips). The overlays' updater rules (shared/updater.js download):
// HTTPS only, every redirect hop on the GitHub release hosts, a size cap checked against Content-Length and while the
// body arrives, a time limit. Tests point the host at a local server instead (MOBINGI_ADDON_FEED_BASE=http://127.0.0.1:…/):
// then http to that one loopback host and port is allowed too, and nothing else.
'use strict';

// (api.github.com: the release list, for 베타 받기 - the overlays' updater reads it the same way)
const HOSTS = new Set(['github.com', 'api.github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']);
const UA = 'mobingi-addon';

// create({ fetch (the process's real one - main.js puts a stand-in on globalThis.fetch for the add-ons), test: base URL })
function create({ fetch: fetchImpl = globalThis.fetch, test = null } = {}) {
  const testOrigin = test ? new URL(test).origin : null;
  if (testOrigin && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(testOrigin)) throw new Error('시험 주소는 이 PC(127.0.0.1)만');
  const allowed = (u) => (u.protocol === 'https:' && HOSTS.has(u.hostname)) || (testOrigin && u.origin === testOrigin);

  // -> Buffer; onProgress(received, total|0). Throws: e.notFound on 404, e.cut when the body stops short
  async function download(url, maxBytes, onProgress, accept = 'application/octet-stream') {
    for (let hop = 0; hop < 8; hop += 1) {
      const u = new URL(url);
      if (!allowed(u)) throw new Error(`허용되지 않은 주소: ${u.protocol}//${u.host}`);
      const res = await fetchImpl(u, { redirect: 'manual', headers: { 'User-Agent': UA, Accept: accept }, signal: AbortSignal.timeout(10 * 60000) });
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const loc = res.headers.get('location');
        if (!loc) throw new Error(`리다이렉트에 주소 없음 (HTTP ${res.status})`);
        url = new URL(loc, u).toString();
        continue;
      }
      if (res.status === 404) throw Object.assign(new Error('없음 (404)'), { notFound: true });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const total = Number(res.headers.get('content-length') || 0);
      if (total > maxBytes) throw new Error(`파일이 너무 큼 (${total} B)`);
      const parts = [];
      let received = 0;
      try {
        const reader = res.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          received += value.length;
          if (received > maxBytes) { reader.cancel().catch(() => {}); throw new Error(`파일이 너무 큼 (${received} B 넘음)`); }
          parts.push(Buffer.from(value));
          if (onProgress) onProgress(received, total);
        }
      } catch (e) {
        if (/너무 큼/.test(e.message)) throw e;
        throw Object.assign(new Error(`받는 중 끊김 (${received} B)`), { cut: true });
      }
      if (total && received !== total) throw Object.assign(new Error(`받는 중 끊김 (${received} / ${total} B)`), { cut: true });
      return Buffer.concat(parts);
    }
    throw new Error('리다이렉트가 너무 많음');
  }
  return { download, test: !!testOrigin };
}

module.exports = { create, HOSTS };
