// minisig.js - a minisign signature check with the key as a parameter: the same rules as the overlays' updater
// (shared/updater.js verifyMinisig - algorithm ED, the key id pinned, both signatures, the trusted comment naming exactly
// the file asked for), the key the shared copy pins by default. The shared function takes no key (the overlays only ever
// trust one), and the shared copy is not changed for the host: the tests sign with a test key of their own - the real
// key never leaves .credentials (test/unit/feed.test.js; the scanner's signed fixtures check this agrees with the
// shared function on real signatures).
'use strict';

const crypto = require('crypto');
const { blake2b } = require('../shared/blake2b');
const { PUBLIC_KEY } = require('../shared/updater');

const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');

// Electron's BoringSSL has no BLAKE2b-512 (shared/updater.js): the plain-JS one then
function blake2b512(data) {
  try { return crypto.createHash('blake2b512').update(data).digest(); } catch { return blake2b(data, 64); }
}
const tampered = (msg) => Object.assign(new Error(msg), { tampered: true });

// -> the trusted comment; throws (e.tampered for a signature that does not hold)
function verify(data, sigText, expectName, publicKey = PUBLIC_KEY) {
  const lines = String(sigText).split(/\r?\n/);
  if (lines.length < 4 || !lines[2].startsWith('trusted comment: ')) throw new Error('서명 파일 형식이 아님');
  const blob = Buffer.from(lines[1].trim(), 'base64');
  const pub = Buffer.from(publicKey, 'base64');
  if (blob.length !== 74 || pub.length !== 42 || pub.subarray(0, 2).toString('latin1') !== 'Ed') throw new Error('서명·공개키 길이가 맞지 않음');
  if (blob.subarray(0, 2).toString('latin1') !== 'ED') throw new Error('지원하지 않는 서명 방식');
  if (!blob.subarray(2, 10).equals(pub.subarray(2, 10))) throw tampered('다른 키로 서명됨');
  const key = crypto.createPublicKey({ key: Buffer.concat([SPKI_ED25519, pub.subarray(10)]), format: 'der', type: 'spki' });
  const sig = blob.subarray(10);
  if (!crypto.verify(null, blake2b512(data), key, sig)) throw tampered('서명이 맞지 않음');
  const trusted = lines[2].slice('trusted comment: '.length);
  const global = Buffer.from(lines[3].trim(), 'base64');
  if (!crypto.verify(null, Buffer.concat([sig, Buffer.from(trusted, 'utf8')]), key, global)) throw tampered('trusted comment 서명이 맞지 않음');
  const file = trusted.split('\t').find((p) => p.startsWith('file:'));
  if (!file || file.slice(5) !== expectName) throw tampered(`서명된 파일 이름이 다름 (${file ? file.slice(5) : '없음'} ≠ ${expectName})`);
  return trusted;
}

module.exports = { verify, blake2b512, PUBLIC_KEY };
