// testsign.js - minisign signatures with a throwaway key, for the tests' local feed (never the real key: it stays in
// .credentials, which nothing here reads). The format minisig.js / shared/updater.js check: algorithm ED (Ed25519 over
// the file's BLAKE2b-512), a key id, a trusted comment naming the file, the global signature over both.
'use strict';

const crypto = require('crypto');
const { blake2b512 } = require('../../src/services/minisig');

function keypair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  const keyId = crypto.randomBytes(8);
  return {
    publicKey: Buffer.concat([Buffer.from('Ed', 'latin1'), keyId, raw]).toString('base64'),
    // sign(data, fileName) -> the .minisig text
    sign(data, file) {
      const sig = crypto.sign(null, blake2b512(data), privateKey);
      const trusted = `timestamp:${Math.floor(Date.now() / 1000)}\tfile:${file}`;
      const global = crypto.sign(null, Buffer.concat([sig, Buffer.from(trusted, 'utf8')]), privateKey);
      return `untrusted comment: test key\n${Buffer.concat([Buffer.from('ED', 'latin1'), keyId, sig]).toString('base64')}\ntrusted comment: ${trusted}\n${global.toString('base64')}\n`;
    },
  };
}

module.exports = { keypair };
