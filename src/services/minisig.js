// minisig.js - the host's minisign check: the overlays' own (shared/updater.js verifyMinisig - algorithm ED, the key
// picked from the trusted list by the signature's key id, both signatures, the trusted comment naming exactly the file
// asked for). Since the key list (user 2026-12-05) the shared function takes the keys as a parameter, so the host no
// longer keeps a copy of the check: by default the shared PUBLIC_KEYS (the key in use + two offline spares); the tests
// pass a test key of their own - the real secret keys never leave .credentials (test/unit/feed.test.js).
'use strict';

const crypto = require('crypto');
const { blake2b } = require('../shared/blake2b');
const { verifyMinisig, PUBLIC_KEY, PUBLIC_KEYS } = require('../shared/updater');

// Electron's BoringSSL has no BLAKE2b-512 (shared/updater.js): the plain-JS one then
function blake2b512(data) {
  try { return crypto.createHash('blake2b512').update(data).digest(); } catch { return blake2b(data, 64); }
}

// -> the trusted comment; throws (e.tampered for a signature that does not hold). keys: a key line or a list.
function verify(data, sigText, expectName, keys = PUBLIC_KEYS) {
  return verifyMinisig(data, sigText, expectName, keys);
}

module.exports = { verify, blake2b512, PUBLIC_KEY, PUBLIC_KEYS };
