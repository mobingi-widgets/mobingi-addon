// services/ - the host's seams (docs/DESIGN.md §3). The settings window and main.js talk to three services only;
// test/unit/contract.test.js holds every implementation to the same contract.
//
//   source     list({ host }) -> { apps:[entry + {ok, why}], updated, error }      refresh() -> Promise (the real one)
//   installer  installed() -> { id: { version, at, enabled } }
//              install(entry, { onStep }) -> Promise<{ ok, version?, why? }>   (an update is an install of a newer one)
//                steps: download -> verify -> unpack -> register   ({ step, n, of, text })
//              remove(id, { onStep, purge }) -> Promise<{ ok, why? }>          steps: files -> register
//              setEnabled(id, on) -> boolean
//   runtime    start(entry, { onStep }) -> Promise<{ ok, why? }>   steps: load -> windows
//              stop(id) -> Promise<{ ok, left }>,  state(id) -> { running, windows, … },  stopAll()
//
// Which one (MOBINGI_ADDON_IMPL):
//   feed (default, user 2026-12-01: real)  the signed feed (source-feed.js) · signed release zips (installer-feed.js) ·
//                                           the add-on's main.js in this process (runtime-inprocess.js)
//   stub                                    the stand-ins - nothing downloaded, started or removed (the settings window
//                                           shows "시연"); for showing the flow without touching anything
//   local                                   a local app folder copied (installer-local.js) - development only
// Tests: MOBINGI_ADDON_FEED_BASE=http://127.0.0.1:<port>/ and MOBINGI_ADDON_PUBKEY (a test key) - never the real key.
'use strict';

const path = require('path');

function create({ dataDir, feedFile, impl = process.env.MOBINGI_ADDON_IMPL || 'feed', delay, fetch, test = process.env.MOBINGI_ADDON_FEED_BASE || null,
  publicKey = process.env.MOBINGI_ADDON_PUBKEY || undefined, electron = process.versions.electron, beta = () => false }) {
  const dataOf = (id) => path.join(dataDir, 'addon-data', id);
  if (impl === 'stub') {
    const source = require('./source-local').create({ file: feedFile });
    const installer = require('./installer-stub').create({ dataDir, delay });
    const runtime = require('./runtime-stub').create({ delay, installed: () => installer.installed() });
    return { impl: 'stub', source, installer, runtime };
  }
  // 개발 모드: the workspace's app folders linked (dev-link.js) - never in a packaged build (it throws there)
  if (impl === 'dev') {
    const packaged = !!(require('electron').app || {}).isPackaged;
    const link = require('./dev-link');
    const source = link.source({ packaged });
    const installer = link.linker({ dataDir, packaged });
    const runtime = require('./runtime-inprocess').create({ dirOf: installer.dirOf, dataOf });
    return { impl, source, installer, runtime };
  }
  if (impl === 'local') {
    const source = require('./source-local').create({ file: feedFile });
    const installer = require('./installer-local').create({ dataDir });
    const runtime = require('./runtime-inprocess').create({ dirOf: installer.dirOf, dataOf });
    return { impl, source, installer, runtime };
  }
  // a test key only together with a test server (the real feed is only ever checked with the real key)
  if (publicKey && !test) throw new Error('MOBINGI_ADDON_PUBKEY는 시험 서버(MOBINGI_ADDON_FEED_BASE)와 함께만');
  const net = require('./net').create({ fetch, test });
  const source = require('./source-feed').create({ cacheFile: path.join(dataDir, 'feed-cache.json'), net, publicKey, test, electron, beta });
  const installer = require('./installer-feed').create({ dataDir, net, publicKey });
  const runtime = require('./runtime-inprocess').create({ dirOf: installer.dirOf, dataOf });
  return { impl: 'feed', source, installer, runtime };
}

module.exports = { create };
