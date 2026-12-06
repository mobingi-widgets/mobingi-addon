// shared/clicard.js check() (the 커넥터 위치 card's box, user 2026-12-07): the exe or its folder (the name added), quotes
// and spaces around it fine; why not, in the approved words. A stand-in file system - nothing real is read.
'use strict';
const t = require('../lib/check')();
const { check, MSG } = require('../../src/shared/clicard');

const FILES = new Set(['Q:\\Games\\MabinogiMobile\\MabinogiMobile_CLI.exe', 'Q:\\Games\\MabinogiMobile\\MabinogiMobile.exe']);
const DIRS = new Set(['Q:\\Games\\MabinogiMobile', 'Q:\\Games\\Empty', 'Q:\\Games\\MabinogiMobile\\']);
const stat = (p) => {
  if (FILES.has(p)) return { isDirectory: () => false, isFile: () => true };
  if (DIRS.has(p)) return { isDirectory: () => true, isFile: () => false };
  throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
};
const c = (x) => check(x, { stat });
const CLI = 'Q:\\Games\\MabinogiMobile\\MabinogiMobile_CLI.exe';

t.check('the approved words', MSG.folder === '그 폴더에 MabinogiMobile_CLI.exe가 없습니다' && MSG.name === 'MabinogiMobile_CLI.exe 파일이 아닙니다'
  && MSG.gone === '그 경로가 없습니다');
t.check('empty or spaces: nothing to say, nothing to save', JSON.stringify(c('')) === '{}' && JSON.stringify(c('   ')) === '{}' && JSON.stringify(c(null)) === '{}');
t.check('the exe: { path }', c(CLI).path === CLI);
t.check('...in quotes, with spaces around (a pasted "Copy as path")', c(`  "${CLI}" `).path === CLI);
t.check('its folder: the exe\'s name added', c('Q:\\Games\\MabinogiMobile').path === CLI, JSON.stringify(c('Q:\\Games\\MabinogiMobile')));
t.check('...with a trailing backslash', c('Q:\\Games\\MabinogiMobile\\').path === CLI);
t.check('a folder without it: "그 폴더에 … 없습니다"', c('Q:\\Games\\Empty').msg === MSG.folder);
t.check('another file: "… 파일이 아닙니다"', c('Q:\\Games\\MabinogiMobile\\MabinogiMobile.exe').msg === MSG.name);
t.check('not there: "그 경로가 없습니다"', c('Q:\\Nowhere\\MabinogiMobile_CLI.exe').msg === MSG.gone);
t.check('a relative path is not taken (it would be read against the app\'s folder)', c('MabinogiMobile_CLI.exe').msg === MSG.gone);
process.exit(t.done() ? 0 : 1);
