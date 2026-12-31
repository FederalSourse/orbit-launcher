'use strict';

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Build a real (stored, uncompressed) ZIP archive from [{name, data}] entries. */
function makeZip(entries, { deflate = false } = {}) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data), 'utf8');
    const method = deflate ? 8 : 0;
    const data = deflate ? zlib.deflateRawSync(raw) : raw;
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function makeTmpDir(prefix = 'orbit-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rmDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch {
    /* best effort on Windows */
  }
}

function waitFor(predicate, { timeout = 8000, interval = 30 } = {}) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = async () => {
      let value;
      try {
        value = await predicate();
      } catch (err) {
        reject(err);
        return;
      }
      if (value) {
        resolve(value);
        return;
      }
      if (Date.now() - started > timeout) {
        reject(new Error('waitFor: timeout'));
        return;
      }
      setTimeout(tick, interval);
    };
    tick();
  });
}

/**
 * Tiny HTTP file server with Range support and optional throttling.
 * routes: { '/path': Buffer | string | { data, status?, delayMs?, throttle? } }
 */
function startServer(routes) {
  const stats = { requests: [] };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    stats.requests.push({ url: url.pathname, range: req.headers.range || '' });
    const route = routes[url.pathname];
    if (route === undefined) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('not found');
      return;
    }
    const opts = Buffer.isBuffer(route) || typeof route === 'string' ? { data: route } : route;
    if (opts.status && opts.status >= 300 && opts.status < 400) {
      res.writeHead(opts.status, { Location: opts.location });
      res.end();
      return;
    }
    if (opts.status && opts.status >= 400) {
      res.writeHead(opts.status, { 'Content-Type': 'text/plain' });
      res.end('error');
      return;
    }
    const data = Buffer.isBuffer(opts.data) ? opts.data : Buffer.from(String(opts.data), 'utf8');
    let start = 0;
    let end = data.length - 1;
    let status = 200;
    const headers = { 'Content-Type': opts.contentType || 'application/octet-stream', 'Accept-Ranges': 'bytes' };
    if (req.headers.range && opts.ranges !== false) {
      const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range);
      if (m) {
        start = Number(m[1]);
        if (m[2]) end = Math.min(end, Number(m[2]));
        if (start >= data.length) {
          res.writeHead(416, { 'Content-Range': `bytes */${data.length}` });
          res.end();
          return;
        }
        status = 206;
        headers['Content-Range'] = `bytes ${start}-${end}/${data.length}`;
      }
    }
    const body = data.subarray(start, end + 1);
    headers['Content-Length'] = body.length;
    res.writeHead(status, headers);
    if (opts.delayMs) {
      setTimeout(() => res.end(body), opts.delayMs);
      return;
    }
    if (opts.throttle) {
      // Send the body in chunks with pauses so pause/resume can be tested.
      const chunk = opts.chunkSize || 8192;
      const interval = opts.throttle;
      let pos = 0;
      const pump = () => {
        if (res.destroyed) return;
        if (pos >= body.length) {
          res.end();
          return;
        }
        const next = Math.min(body.length, pos + chunk);
        const ok = res.write(body.subarray(pos, next));
        pos = next;
        if (ok) setTimeout(pump, interval);
        else res.once('drain', () => setTimeout(pump, interval));
      };
      pump();
      return;
    }
    res.end(body);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, port, base: `http://127.0.0.1:${port}`, stats, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }) });
    });
  });
}

module.exports = { makeZip, crc32, makeTmpDir, rmDir, waitFor, startServer };
