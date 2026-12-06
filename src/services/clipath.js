// 커넥터 위치 (user 2026-12-06): one place for every add-on's MabinogiMobile_CLI.exe. The host keeps the path the user
// picked and only hands it on - it never runs or reads the game for this. The add-ons run in the host's process, so:
// - globalThis.__mobingiHost (contract 1) = "in the host": cli.path() -> the kept path | null (an add-on reads it at
//   every lookup - a change applies at once, no restart), cli.pick() -> Promise<{ picked, path }> (the host's 커넥터 위치
//   card - shared/clicard.js, user 2026-12-07 - when it closes: picked = the path changed; an add-on's own ☰ →
//   커넥터 위치 지정… calls it - its own setting is not used in the host)
// - env MOBINGI_HOST_CLI = the same path, so what an add-on starts (a child process) inherits it
// An add-on's order: MOBINGI_CLI -> this -> registry -> a running game -> the default paths -> PATH.
// A file that went away is still handed on: the add-on skips it quietly and looks further.
'use strict';
const path = require('path');

const CLI_FILE = 'MabinogiMobile_CLI.exe';
const CONTRACT = 1;
const HOOK = '__mobingiHost';
const ENV = 'MOBINGI_HOST_CLI';
const isCliFile = (file) => typeof file === 'string' && path.basename(file).toLowerCase() === CLI_FILE.toLowerCase();

// create({ get() -> the kept path, save(path | undefined), open() -> Promise<{ changed }> (the card), log(level, msg, detail),
//          env = process.env, global = globalThis })
function create(o) {
  const env = o.env || process.env;
  const g = o.global || globalThis;
  const current = () => o.get() || null;
  function publish() {
    if (current()) env[ENV] = current();
    else delete env[ENV];
  }
  function set(file, by) {
    o.save(file || undefined);
    publish();
    o.log('info', file ? '커넥터 위치 지정' : '커넥터 위치 지정 해제', `${file || ''}${by ? ` (${by})` : ''}`);
  }
  let picking = null;              // one card at a time: a second ask gets the same answer
  function pick() {
    if (picking) return picking;
    picking = (async () => {
      try {
        const r = await o.open();
        return { picked: !!(r && r.changed), path: current() };
      } catch (e) {
        o.log('warn', '커넥터 위치 지정 실패', String((e && e.message) || e));
        return { picked: false, path: current() };
      } finally {
        picking = null;
      }
    })();
    return picking;
  }
  function install() {
    publish();
    g[HOOK] = { contract: CONTRACT, cli: { path: () => current(), pick: () => pick() } };
  }
  return { path: current, pick, set, publish, install };
}

module.exports = { create, isCliFile, CLI_FILE, CONTRACT, HOOK, ENV };
