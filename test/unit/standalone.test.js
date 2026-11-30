// standalone.js - is the separately installed app running? (an Electron app's message window is titled with its
// settings folder, %APPDATA%\<app name>): the add-on id -> that folder (the widget's is mobingi-scroll-widget), case and
// a trailing slash ignored, another app's folder or the host's own sandbox not taken for it; could not list -> null
// (not refused for that). And the real list (standalone.ps1) runs and gives an array.
'use strict';

const path = require('path');
const t = require('../lib/check')();
const standalone = require('../../src/services/standalone');

(async () => {
  try {
    const appData = 'X:\\profile\\AppData\\Roaming';          // (a made-up APPDATA)
    const titles = [path.join(appData, 'Mangho-Scanner') + '\\', path.join(appData, 'mobingi-scroll-widget'), path.join(appData, 'mobingi-addon', 'appdata', 'homework-helper')];
    const s = standalone.create({ appData, titles: async () => titles });
    t.check('the scanner runs (case, trailing slash ignored)', (await s.running('mangho-scanner')) === true);
    t.check('the widget: its own folder name', (await s.running('scroll-widget')) === true);
    t.check('homework-helper: only the host\'s sandbox copy has that name -> not the standalone one', (await s.running('homework-helper')) === false);
    t.check('could not list -> null', (await standalone.create({ appData, titles: async () => null }).running('mangho-scanner')) === null);
    const real = await new Promise((resolve) => {
      const { execFile } = require('child_process');
      execFile('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, '..', '..', 'src', 'standalone.ps1')],
        { windowsHide: true, timeout: 20000, encoding: 'utf8' }, (err, out) => { try { resolve(err ? err.message : JSON.parse(String(out).trim() || '[]')); } catch (e) { resolve(String(out)); } });
    });
    t.check('standalone.ps1 runs and lists message windows (an array of strings)', Array.isArray(real) && real.every((x) => typeof x === 'string'), JSON.stringify(real).slice(0, 200));
  } catch (e) {
    t.fail('exception', e);
  }
  process.exit(t.done() ? 0 : 1);
})();
