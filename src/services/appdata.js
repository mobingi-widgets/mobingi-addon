// The real user's APPDATA for a host process. The host points process.env.APPDATA at the add-ons' folder (<data>\appdata)
// for everything it starts - its own updater too (shared/updater.js -> apply-update.ps1 -> Start-Process), so a host the
// updater restarted found that folder in its env and took it for the real one (update.apply 1.5.0 -> 1.6.0, 2026-12-03):
// the agent endpoint written under it (the CLI: not running), the standalone apps looked for under it. So the env counts
// only when it is not the add-ons' folder nor inside the host's data; else `known` (Electron's own appData - the known
// folder; Electron does not read the APPDATA env).
'use strict';
const path = require('path');

function realAppData({ env, addonAppData, dataDir, known }) {
  const norm = (p) => path.resolve(String(p)).replace(/[\\/]+$/, '').toLowerCase();
  if (env) {
    const e = norm(env);
    const d = norm(dataDir);
    if (e !== norm(addonAppData) && e !== d && !e.startsWith(d + path.sep)) return env;
  }
  return known;
}

module.exports = { realAppData };
