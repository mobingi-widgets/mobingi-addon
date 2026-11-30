// fakerelease.js - "publish" made-up add-on releases to the local feed server (feedserver.js), signed with a test key
// (testsign.js): the same files build_dist.py --release makes for the overlays - <id>-<v>-app.zip (resources\app: package
// .json + src/), latest.json {schema 1, app, version, runtime, notice, assets}, each with its .minisig - and the feeds
// repo's apps.json. The zip is made with Windows' tar.exe (the host unpacks with it too).
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const TAR = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

function create({ server, key, tmp }) {
  const put = (p, data, signedName) => {
    server.put(p, data);
    if (signedName) server.put(`${p}.minisig`, key.sign(server.files.get(p), signedName));
  };
  // an app's code zip: package.json + src/main.js (main = what the add-on runs when started)
  // (iconFile: bytes put in as assets/icon.png - an app's own icon, as its build ships it)
  function zip(id, version, main = `// ${id} ${version}\n`, iconFile = null, pkgName = id) {
    const dir = fs.mkdtempSync(path.join(tmp || os.tmpdir(), `rel-${id}-`));
    fs.mkdirSync(path.join(dir, 'src'));
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: pkgName, version, main: 'src/main.js' }));
    fs.writeFileSync(path.join(dir, 'src', 'main.js'), main);
    const parts = ['package.json', 'src'];
    if (iconFile) {
      fs.mkdirSync(path.join(dir, 'assets'));
      fs.writeFileSync(path.join(dir, 'assets', 'icon.png'), iconFile);
      parts.push('assets');
    }
    const out = path.join(dir, `${id}-${version}-app.zip`);
    execFileSync(fs.existsSync(TAR) ? TAR : 'tar', ['-a', '-cf', out, '-C', dir, ...parts], { windowsHide: true });
    return fs.readFileSync(out);
  }
  // publish(id, version, { electron, main, zipBytes (to tamper), size (to lie), icon (latest.json's "icon"), iconFile,
//   pkgName (its package.json name, when not the id), prerelease })
  //   -> its latest.json
  function publish(id, version, o = {}) {
    const z = o.zipBytes || zip(id, version, o.main, o.iconFile, o.pkgName || id);
    const name = `${id}-${version}-app.zip`;
    const feed = { schema: 1, app: id, version, pub_date: new Date().toISOString(), notes: `${id} ${version}`,
      runtime: { electron: o.electron || process.versions.electron || '45.3.1' },
      assets: { app: { name, size: o.size || z.length, sha256: o.sha256 || sha256(z) } } };
    if (o.icon !== undefined) feed.icon = o.icon;
    put(`/${id}/download/v${version}/${name}`, z, name);
    // (prerelease: GitHub's latest never shows one - its latest.json only under its own tag)
    put(o.prerelease ? `/${id}/download/v${version}/latest.json` : `/${id}/latest/download/latest.json`, feed, 'latest.json');
    return feed;
  }
  // the feeds repo's apps.json: { id: addonManifest | null (listed for updaters only, not as an add-on) }
  function directory(apps) {
    const j = { v: 1, apps: {} };
    for (const [id, m] of Object.entries(apps)) j.apps[id] = m ? { repo: id, addon: m } : { repo: id };
    put('/feeds/latest/download/apps.json', j, 'apps.json');
    return j;
  }
  return { zip, publish, directory, sha256 };
}

module.exports = { create };
