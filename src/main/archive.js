'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const yauzl = require('yauzl');

// Code page 437 (upper half) for ZIP file names without the UTF-8 flag.
const CP437_HIGH =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0';

function decodeCp437(buffer) {
  let out = '';
  for (const byte of buffer) {
    out += byte < 0x80 ? String.fromCharCode(byte) : CP437_HIGH[byte - 0x80] || '?';
  }
  return out;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32Update(crc, buffer) {
  let c = crc;
  for (let i = 0; i < buffer.length; i += 1) c = CRC32_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return c;
}

function zipCrc32(buffer) {
  return (crc32Update(0xffffffff, buffer) ^ 0xffffffff) >>> 0;
}

/**
 * Decode a ZIP entry name ourselves. yauzl rejects entries like `../evil`
 * with a stream error before we can skip them, so we disable its decoding and
 * sanitise every name in this extractor instead.
 */
function decodeEntryName(entry) {
  const raw = Buffer.isBuffer(entry.fileNameRaw) ? entry.fileNameRaw : Buffer.from(String(entry.fileName || ''), 'utf8');

  // Info-ZIP Unicode Path Extra Field (0x7075).
  try {
    const extraFields = yauzl.parseExtraFields(entry.extraFieldRaw || Buffer.alloc(0));
    for (const field of extraFields) {
      if (field.id !== 0x7075 || !Buffer.isBuffer(field.data) || field.data.length < 5) continue;
      if (field.data[0] !== 1) continue;
      if (field.data.readUInt32LE(1) !== zipCrc32(raw)) continue;
      return field.data.subarray(5).toString('utf8');
    }
  } catch {
    /* fall through to heuristic decoding */
  }

  if (entry.generalPurposeBitFlag & 0x800) return raw.toString('utf8');
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(raw);
  } catch {
    return decodeCp437(raw);
  }
}

/** Readable over a raw byte range of an open file descriptor. */
function createRangeStream(fd, start, size, signal) {
  let pos = start;
  let remaining = size;
  return new Readable({
    highWaterMark: 256 * 1024,
    read() {
      if (signal && signal.cancelled) {
        this.destroy(new Error('Установка отменена'));
        return;
      }
      if (remaining <= 0) {
        this.push(null);
        return;
      }
      const length = Math.min(256 * 1024, remaining);
      const buffer = Buffer.allocUnsafe(length);
      fs.read(fd, buffer, 0, length, pos, (err, bytesRead) => {
        if (this.destroyed) return;
        if (err) {
          this.destroy(err);
          return;
        }
        if (bytesRead <= 0) {
          this.destroy(new Error('Архив неожиданно закончился'));
          return;
        }
        pos += bytesRead;
        remaining -= bytesRead;
        this.push(bytesRead === length ? buffer : buffer.subarray(0, bytesRead));
        if (remaining === 0) this.push(null);
      });
    },
  });
}

/** Transform that enforces the declared uncompressed size and CRC-32. */
function createVerifier(expectedCrc, expectedSize) {
  let size = 0;
  let crc = 0xffffffff;
  return new Transform({
    transform(chunk, _enc, callback) {
      size += chunk.length;
      if (size > expectedSize) {
        callback(new Error('Размер файла в архиве превышает заявленный'));
        return;
      }
      crc = crc32Update(crc, chunk);
      callback(null, chunk);
    },
    flush(callback) {
      if (size !== expectedSize) {
        callback(new Error('Размер файла в архиве не совпадает с заявленным'));
        return;
      }
      const actual = (crc ^ 0xffffffff) >>> 0;
      if (expectedCrc !== 0 && actual !== expectedCrc) {
        callback(new Error('Контрольная сумма файла в архиве не совпала (CRC-32)'));
        return;
      }
      callback();
    },
  });
}

/**
 * Extract a single entry using raw range reads instead of yauzl's fd-slicer
 * streams (which can stall on Node 26 when piped from an HTTP-resumed file).
 */
async function extractEntry(fd, zipFileSize, entry, target, signal) {
  if (entry.generalPurposeBitFlag & 0x1) {
    throw new Error('Архив защищён паролем — такие архивы не поддерживаются');
  }
  const method = entry.compressionMethod;
  if (method !== 0 && method !== 8) {
    throw new Error(`Метод сжатия ${method} не поддерживается (поддерживаются только ZIP и ZIP deflate)`);
  }
  const header = Buffer.alloc(30);
  const headerRead = fs.readSync(fd, header, 0, 30, entry.relativeOffsetOfLocalHeader);
  if (headerRead < 30 || header.readUInt32LE(0) !== 0x04034b50) {
    throw new Error('Повреждён локальный заголовок файла в архиве');
  }
  const nameLength = header.readUInt16LE(26);
  const extraLength = header.readUInt16LE(28);
  const dataStart = entry.relativeOffsetOfLocalHeader + 30 + nameLength + extraLength;
  const compressedSize = Number(entry.compressedSize) || 0;
  const uncompressedSize = Number(entry.uncompressedSize) || 0;
  if (dataStart + compressedSize > zipFileSize) {
    throw new Error('Данные файла выходят за границы архива');
  }

  const controller = new AbortController();
  let timer = null;
  if (signal) {
    timer = setInterval(() => {
      if (signal.cancelled) controller.abort();
    }, 100);
    if (typeof timer.unref === 'function') timer.unref();
  }

  const source = createRangeStream(fd, dataStart, compressedSize, signal);
  const output = fs.createWriteStream(target);
  const streams = [source];
  if (method === 8) streams.push(zlib.createInflateRaw());
  streams.push(createVerifier(entry.crc32, uncompressedSize), output);
  try {
    await pipeline(...streams, { signal: controller.signal });
    if (signal && signal.cancelled) throw new Error('Установка отменена');
  } catch (err) {
    try { output.destroy(); } catch { /* ignore */ }
    try { fs.rmSync(target, { force: true }); } catch { /* ignore */ }
    if (signal && signal.cancelled) throw new Error('Установка отменена');
    const message = err && err.code === 'Z_DATA_ERROR' || err && err.code === 'Z_BUF_ERROR'
      ? 'повреждённые данные deflate'
      : (err && err.message) || 'неизвестная ошибка';
    throw new Error(message);
  } finally {
    if (timer) clearInterval(timer);
  }
}

/**
 * Safely extract a ZIP archive into `destDir`.
 * Entries with absolute paths, `..` traversal or symlink mode are skipped.
 * Resolves with `{ entries, bytes }`.
 */
function extractZip(zipPath, destDir, options = {}) {
  const { onProgress = null, signal = null } = options;
  return new Promise((resolve, reject) => {
    // decodeStrings:false — we decode names in decodeEntryName() and skip
    // unsafe entries instead of failing the whole archive on a single entry.
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true, decodeStrings: false, strictFileNames: false }, (err, zip) => {
      if (err) {
        reject(new Error('Не удалось открыть архив: файл повреждён или это не ZIP'));
        return;
      }
      const root = path.resolve(destDir);
      fs.mkdirSync(root, { recursive: true });
      let fd;
      try {
        fd = fs.openSync(zipPath, 'r');
      } catch (openErr) {
        try { zip.close(); } catch { /* ignore */ }
        reject(new Error(`Не удалось открыть архив: ${openErr.message}`));
        return;
      }
      const fileSize = fs.fstatSync(fd).size;
      let entries = 0;
      let bytes = 0;
      let settled = false;
      const total = zip.entryCount || 1;

      const finishClose = () => {
        if (fd !== undefined) {
          try { fs.closeSync(fd); } catch { /* ignore */ }
          fd = undefined;
        }
      };
      const fail = (error) => {
        if (settled) return;
        settled = true;
        finishClose();
        try { zip.close(); } catch { /* ignore */ }
        reject(error);
      };
      const skip = () => {
        if (!settled) zip.readEntry();
      };

      zip.on('error', (e) => fail(new Error(`Ошибка чтения архива: ${e.message}`)));
      zip.on('end', () => {
        if (settled) return;
        settled = true;
        finishClose();
        resolve({ entries, bytes });
      });

      async function handleEntry(entry) {
        if (settled) return;
        if (signal && signal.cancelled) {
          fail(new Error('Установка отменена'));
          return;
        }
        const rawName = decodeEntryName(entry).replace(/\\/g, '/');
        const isDir = /\/$/.test(rawName) || ((entry.externalFileAttributes & 0x10) !== 0 && !rawName.includes('.'));
        const parts = rawName.split('/').filter((p) => p && p !== '.');
        const unsafe = !parts.length
          || rawName.startsWith('/')
          || /^[a-zA-Z]:/.test(rawName)
          || parts.some((p) => p === '..');
        if (unsafe) {
          skip();
          return;
        }
        // Skip unix symlinks (mode S_IFLNK) — they can escape the destination.
        const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
        if (mode === 0o120000) {
          skip();
          return;
        }
        const target = path.join(root, ...parts);
        const rel = path.relative(root, target);
        if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
          skip();
          return;
        }
        if (isDir) {
          try {
            fs.mkdirSync(target, { recursive: true });
          } catch (e) {
            fail(new Error(`Не удалось создать папку: ${e.message}`));
            return;
          }
          skip();
          return;
        }
        try {
          fs.mkdirSync(path.dirname(target), { recursive: true });
        } catch (e) {
          fail(new Error(`Не удалось создать папку: ${e.message}`));
          return;
        }

        try {
          await extractEntry(fd, fileSize, entry, target, signal);
        } catch (error) {
          if (signal && signal.cancelled) fail(new Error('Установка отменена'));
          else fail(new Error(`Ошибка распаковки «${path.basename(target)}»: ${error.message}`));
          return;
        }
        if (settled) return;
        if (signal && signal.cancelled) {
          fail(new Error('Установка отменена'));
          return;
        }
        entries += 1;
        bytes += Number(entry.uncompressedSize) || 0;
        if (onProgress) onProgress({ entries, total, bytes });
        skip();
      }

      zip.on('entry', (entry) => {
        handleEntry(entry).catch((e) => fail(e instanceof Error ? e : new Error(String(e))));
      });

      zip.readEntry();
    });
  });
}

/** Detect ZIP by magic bytes. */
function isZipFile(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(4);
    const n = fs.readSync(fd, buf, 0, 4, 0);
    if (n < 4) return false;
    return buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07);
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
  }
}

module.exports = { extractZip, isZipFile, decodeEntryName, crc32Update, zipCrc32 };
