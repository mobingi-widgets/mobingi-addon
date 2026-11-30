// source (real) - the add-on list from the signed feed (user 2026-12-01: real downloads). The feeds repo's apps.json,
// signed like every release file (shared/updater.js reads the same file to find a moved app):
//   { "v": 1, "apps": { "<id>": { "repo": "<repository>", "addon": { name, summary, main, min_host, permissions, hosts } } } }
// Only an app with an "addon" manifest is listed (user 2026-11-30: an app not public as an add-on - 주간 납품 위젯 - stays
// off the list; no private channel). The overlays' updaters read only "repo" and leave "addon" alone.
// For each listed one, its own signed latest.json (the release the overlays update from) gives the version, the code zip
// (name · size · sha256), the notice and the Electron it was built for. Everything is checked the updater's way
// (minisig.js); an entry that fails is kept with why (greyed), never dropped silently.
// list() is the last good list (cached on disk - a host started offline still shows what it knew); refresh() reads the
// feed again (at start and every 30 minutes - main.js).
'use strict';

const fs = require('fs');
const path = require('path');
const catalog = require('../catalog');
const minisig = require('./minisig');
const { pickBeta, newer } = require('../shared/updater');

const ORG = 'mobingi-widgets';
const FEEDS_REPO = 'feeds';
const MAX_FEED = 1 << 20;
const ID = /^[a-z0-9][a-z0-9-]{1,40}$/;

// an add-on's icon as a feed gives it -> "data:image/png;base64,…" or null: a PNG (its 8-byte signature), at most ICON_MAX
// bytes (build_dist.py makes 64 x 64, refuses over 8 KB) - the same checks for an installed one's assets/icon.png (pngData)
const ICON_MAX = 8192;
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const isPng = (b, max) => Buffer.isBuffer(b) && b.length > PNG_SIG.length && b.length <= max && b.subarray(0, 8).equals(PNG_SIG);
function iconOf(v) {
  const m = typeof v === 'string' && /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(v);
  if (!m || m[1].length > Math.ceil(ICON_MAX / 3) * 4) return null;
  const b = Buffer.from(m[1], 'base64');
  return isPng(b, ICON_MAX) ? v : null;
}
// a PNG file's bytes -> its data URI, or null (not a PNG, or over max)
function pngData(b, max = 64 * 1024) { return isPng(b, max) ? `data:image/png;base64,${b.toString('base64')}` : null; }

// create({ cacheFile, net (net.js), publicKey?, test? (the base URL net.js was given), electron? (the host's) })
// beta() -> the host's 베타 받기 is on (user 2026-12-01: with it, the add-ons' pre-releases too - the overlays' own rule,
// shared/updater.js pickBeta: the newest vX.Y.Z with a latest.json; a pre-release newer than the stable one -> its own
// signed latest.json under its tag, its version the tag's; the release list (unsigned, it only points) failing -> stable)
function create({ cacheFile, net, publicKey, test = null, electron = process.versions.electron, beta = () => false }) {
  const url = (repo, rest) => (test ? `${test.replace(/\/?$/, '/')}${repo}/${rest}` : `https://github.com/${ORG}/${repo}/releases/${rest}`);
  let cache = null;
  try { cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch { /* first run */ }
  let lastError = null;

  const releasesUrl = (repo) => (test ? `${test.replace(/\/?$/, '/')}api/${repo}/releases` : `https://api.github.com/repos/${ORG}/${repo}/releases?per_page=20`);
  // an add-on's latest.json: the stable one, or with 베타 받기 a newer pre-release -> { j, beta }
  async function latestOf(rec) {
    let stable = null;
    let stableErr = null;
    try { stable = await signed(rec.repo, 'latest/download/', 'latest.json'); } catch (e) { stableErr = e; }
    if (beta()) {
      let best = null;
      try { best = pickBeta(JSON.parse((await net.download(releasesUrl(rec.repo), MAX_FEED, null, 'application/vnd.github+json')).toString('utf8'))); } catch { /* no list: the stable one */ }
      if (best && best.prerelease && (!stable || newer(best.version, stable.version))) {
        const j = await signed(rec.repo, `download/${best.tag}/`, 'latest.json');
        if (j.version !== best.version) throw new Error('베타 피드의 버전이 태그와 다름');
        return { j, beta: true };
      }
    }
    if (!stable) throw stableErr;
    return { j: stable, beta: false };
  }

  async function signed(repo, rest, name) {
    const data = await net.download(url(repo, `${rest}${name}`), MAX_FEED);
    const sig = await net.download(url(repo, `${rest}${name}.minisig`), 65536);
    minisig.verify(data, sig.toString('utf8'), name, publicKey);
    return JSON.parse(data.toString('utf8'));
  }

  // one listed app -> its entry (as catalog.js validates it), from its signed latest.json
  async function entryOf(id, rec) {
    const m = rec.addon || {};
    // (package: its package.json name when it is not the id - 주간 납품 위젯 keeps mobingi-scroll-widget, the name its own
    // install's settings folder goes by; early: an early-access app - listed only with ☰ 얼리 액세스 앱 체험하기, user 2026-12-01)
    const base = { id, repo: rec.repo, name: m.name, summary: m.summary || '', main: m.main, min_host: m.min_host, permissions: m.permissions || [], hosts: m.hosts || [],
      package: typeof m.package === 'string' ? m.package : null, early: m.early === true };
    try {
      const { j, beta: isBeta } = await latestOf(rec);
      if (j.schema !== 1 || j.app !== id || !catalog.parse(j.version)) throw new Error('피드 내용이 이 앱 것이 아님');
      const a = j.assets && j.assets.app;
      if (!a || a.name !== `${id}-${j.version}-app.zip` || !(a.size > 0) || !/^[0-9a-f]{64}$/i.test(a.sha256 || '')) throw new Error('코드 zip 정보가 이상함');
      const notice = j.notice && Number.isInteger(j.notice.version) ? { version: j.notice.version, name: j.notice.name } : null;
      // its icon (user 2026-12-01: in the signed latest.json, from its own repository - build_dist.py feed_icon): kept
      // only a PNG within the size cap; anything else = none (the row draws a letter tile)
      const icon = iconOf(j.icon);
      return { ...base, version: j.version, beta: isBeta, notes: String(j.notes || ''), runtime: j.runtime || {}, notice, icon,
        asset: { name: a.name, size: a.size, sha256: a.sha256.toLowerCase(), url: url(rec.repo, `download/v${j.version}/${a.name}`) },
        digest: a.sha256.toLowerCase() };
    } catch (e) {
      return { ...base, version: null, feedError: e.message };
    }
  }

  async function refresh() {
    try {
      const dir = await signed(FEEDS_REPO, 'latest/download/', 'apps.json');
      if (!dir || dir.v !== 1 || !dir.apps || typeof dir.apps !== 'object') throw new Error('목록 형식이 아님');
      const listed = Object.entries(dir.apps).filter(([id, r]) => ID.test(id) && r && typeof r.repo === 'string' && r.addon && typeof r.addon === 'object');
      const apps = [];
      for (const [id, rec] of listed) apps.push(await entryOf(id, rec));
      cache = { at: new Date().toISOString(), apps };
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(cache, null, 1));
      lastError = null;
      return { ok: true, count: apps.length };
    } catch (e) {
      lastError = `목록을 못 읽음: ${e.message}`;
      return { ok: false, why: lastError };
    }
  }

  // -> { apps: [entry + {ok, why}], updated, error } - the services/index.js source shape
  function list({ host } = {}) {
    const apps = ((cache && cache.apps) || []).map((e) => {
      const a = { ...e, ok: true, why: null };
      const bad = e.feedError ? [] : catalog.problems(e);
      if (e.feedError) Object.assign(a, { ok: false, why: `피드를 못 읽음: ${e.feedError}` });
      else if (bad.length) Object.assign(a, { ok: false, why: `목록 항목이 잘못됨 (${bad.join(', ')})` });
      else if (e.min_host && host && catalog.compare(host, e.min_host) < 0) Object.assign(a, { ok: false, why: `호스트 ${e.min_host} 이상이 필요함 (지금 ${host})` });
      else if (e.runtime && e.runtime.electron && e.runtime.electron !== electron) Object.assign(a, { ok: false, why: `호환 안 됨 — Electron ${e.runtime.electron}용 (호스트는 ${electron})` });
      return a;
    });
    return { apps, updated: cache ? cache.at : null, error: lastError || (cache ? null : '아직 목록을 읽지 못함') };
  }

  return { list, refresh, url };
}

module.exports = { create, ORG, FEEDS_REPO, iconOf, pngData, ICON_MAX };
