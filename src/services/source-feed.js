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

const ORG = 'mobingi-widgets';
const FEEDS_REPO = 'feeds';
const MAX_FEED = 1 << 20;
const ID = /^[a-z0-9][a-z0-9-]{1,40}$/;

// create({ cacheFile, net (net.js), publicKey?, test? (the base URL net.js was given), electron? (the host's) })
function create({ cacheFile, net, publicKey, test = null, electron = process.versions.electron }) {
  const url = (repo, rest) => (test ? `${test.replace(/\/?$/, '/')}${repo}/${rest}` : `https://github.com/${ORG}/${repo}/releases/${rest}`);
  let cache = null;
  try { cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch { /* first run */ }
  let lastError = null;

  async function signed(repo, rest, name) {
    const data = await net.download(url(repo, `${rest}${name}`), MAX_FEED);
    const sig = await net.download(url(repo, `${rest}${name}.minisig`), 65536);
    minisig.verify(data, sig.toString('utf8'), name, publicKey);
    return JSON.parse(data.toString('utf8'));
  }

  // one listed app -> its entry (as catalog.js validates it), from its signed latest.json
  async function entryOf(id, rec) {
    const m = rec.addon || {};
    const base = { id, repo: rec.repo, name: m.name, summary: m.summary || '', main: m.main, min_host: m.min_host, permissions: m.permissions || [], hosts: m.hosts || [] };
    try {
      const j = await signed(rec.repo, 'latest/download/', 'latest.json');
      if (j.schema !== 1 || j.app !== id || !catalog.parse(j.version)) throw new Error('피드 내용이 이 앱 것이 아님');
      const a = j.assets && j.assets.app;
      if (!a || a.name !== `${id}-${j.version}-app.zip` || !(a.size > 0) || !/^[0-9a-f]{64}$/i.test(a.sha256 || '')) throw new Error('코드 zip 정보가 이상함');
      const notice = j.notice && Number.isInteger(j.notice.version) ? { version: j.notice.version, name: j.notice.name } : null;
      return { ...base, version: j.version, notes: String(j.notes || ''), runtime: j.runtime || {}, notice,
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

module.exports = { create, ORG, FEEDS_REPO };
