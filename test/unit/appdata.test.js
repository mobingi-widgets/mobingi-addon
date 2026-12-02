// The host's real APPDATA (services/appdata.js): a host its own updater restarted inherits the add-ons' APPDATA
// (<data>\appdata) - that is never taken for the real one (2026-12-03: the agent endpoint landed under it after
// update.apply, the CLI said not running).
'use strict';
const t = require('../lib/check')();
const { realAppData } = require('../../src/services/appdata');

const REAL = 'C:\\Users\\u\\AppData\\Roaming';
const DATA = `${REAL}\\mobingi-addon`;
const ADDON = `${DATA}\\appdata`;
const base = { addonAppData: ADDON, dataDir: DATA, known: REAL };

t.check('a normal start (the real APPDATA in the env): taken', realAppData({ ...base, env: REAL }) === REAL);
t.check('a test start (another APPDATA in the env): taken', realAppData({ ...base, env: 'D:\\tmp\\x' }) === 'D:\\tmp\\x');
t.check('restarted by its updater (the add-ons\' APPDATA in the env): the known folder', realAppData({ ...base, env: ADDON }) === REAL);
t.check('...other case and a trailing slash: the known folder', realAppData({ ...base, env: `${ADDON.toUpperCase()}\\` }) === REAL);
t.check('...anything inside the host\'s data: the known folder', realAppData({ ...base, env: `${DATA}\\host` }) === REAL);
t.check('...the host\'s data itself: the known folder', realAppData({ ...base, env: DATA }) === REAL);
t.check('a folder that only starts with the data name: taken', realAppData({ ...base, env: `${DATA}-dev` }) === `${DATA}-dev`);
t.check('no APPDATA in the env: the known folder', realAppData({ ...base, env: undefined }) === REAL);
process.exit(t.done() ? 0 : 1);
