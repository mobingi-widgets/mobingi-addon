// feedserver.js - a local stand-in for the GitHub releases the host reads (127.0.0.1 only, a free port): files laid out
// as source-feed.js asks for them in test mode - <base>/<repo>/latest/download/<file> and
// <base>/<repo>/download/v<version>/<file>. A path can be told to fail: cut (half the body, then the connection
// dropped - a download broken off) or 404.
'use strict';

const http = require('http');

function start() {
  const files = new Map();       // path -> Buffer
  const faults = new Map();      // path -> 'cut' | '404'
  const hits = [];
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split('?')[0]);
    hits.push(p);
    const f = faults.get(p);
    const data = files.get(p);
    if (f === '404' || !data) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Length': data.length, 'Content-Type': 'application/octet-stream' });
    if (f === 'cut') {
      res.write(data.subarray(0, Math.floor(data.length / 2)));
      setTimeout(() => res.destroy(), 30);
      return;
    }
    res.end(data);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    const base = `http://127.0.0.1:${server.address().port}/`;
    resolve({
      base, files, faults, hits,
      put: (p, data) => files.set(p, Buffer.isBuffer(data) ? data : Buffer.from(typeof data === 'string' ? data : JSON.stringify(data))),
      close: () => new Promise((r) => server.close(r)),
    });
  }));
}

module.exports = { start };
