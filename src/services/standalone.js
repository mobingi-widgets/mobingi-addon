// standalone.js - is the standalone copy of an add-on running? (user 2026-12-01: switching one on while the installed
// app - a separately installed 망호 스캐너 / 숙제도우미 - runs is refused, with why: two of the same overlay, their places and
// single-instance locks at odds.) An Electron app holds a message window titled with its settings folder for as long
// as it runs (standalone.ps1 lists them); the standalone app's folder is %APPDATA%\<its app name> - the real APPDATA,
// read before the host points the add-ons' APPDATA into its own data (main.js passes it).
'use strict';

const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');

// add-on id -> the standalone app's settings folder name (package.json name; the widget's is its own)
const FOLDER = { 'mangho-scanner': 'mangho-scanner', 'homework-helper': 'homework-helper', 'scroll-widget': 'mobingi-scroll-widget' };
const norm = (p) => path.normalize(String(p).replace(/[\\/]+$/, '')).toLowerCase();

// create({ appData (the real one), titles? () -> Promise<string[]> (tests) })
function create({ appData, titles }) {
  const list = titles || (() => new Promise((resolve) => {
    const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    execFile(fs.existsSync(ps) ? ps : 'powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, '..', 'standalone.ps1')],
      { windowsHide: true, timeout: 15000, encoding: 'utf8' }, (err, out) => {
        if (err) { resolve(null); return; }
        try { resolve(JSON.parse(String(out).trim() || '[]')); } catch { resolve(null); }
      });
  }));
  // -> true | false | null (could not tell - not refused for that)
  async function running(id) {
    const folder = FOLDER[id] || id;
    const t = await list();
    if (!Array.isArray(t)) return null;
    const want = norm(path.join(appData, folder));
    return t.some((x) => norm(x) === want);
  }
  return { running, FOLDER };
}

module.exports = { create, FOLDER };
