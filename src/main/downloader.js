'use strict';

const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');

/** Controls a running download from the outside. */
class DownloadControl {
  constructor() {
    this.paused = false;
    this.cancelled = false;
    this._abort = null;
  }

  pause() {
    this.paused = true;
    this._kick();
  }

  cancel() {
    this.cancelled = true;
    this._kick();
  }

  _kick() {
    if (typeof this._abort === 'function') {
      const fn = this._abort;
      this._abort = null;
      try {
        fn();
      } catch {
        /* ignore */
      }
    }
  }
}

class DownloadError extends Error {}

function describeNetworkError(err) {
  const code = err && err.code;
  switch (code) {
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return 'Не удалось найти сервер (проверьте подключение к интернету)';
    case 'ECONNREFUSED':
      return 'Сервер отклонил подключение';
    case 'ECONNRESET':
    case 'EPIPE':
      return 'Соединение прервано — нажмите «Повторить»';
    case 'ETIMEDOUT':
      return 'Сервер не отвечает';
    default:
      if (err && /timed? ?out/i.test(err.message || '')) return 'Сервер не отвечает';
      return err && err.message ? err.message : 'Ошибка сети';
  }
}

/**
 * Issue a GET request and follow redirects (max `maxRedirects`).
 * Resolves with the final IncomingMessage.
 */
function requestFollowing(urlStr, headers, maxRedirects, timeoutMs) {
  return new Promise((resolve, reject) => {
    let hops = 0;

    const go = (target) => {
      let u;
      try {
        u = new URL(target);
      } catch {
        reject(new DownloadError('Некорректная ссылка на файл'));
        return;
      }
      if (u.protocol !== 'http:' && u.protocol !== 'https:') {
        reject(new DownloadError('Поддерживаются только прямые http(s)-ссылки'));
        return;
      }
      const lib = u.protocol === 'https:' ? https : http;
      const req = lib.request(
        u,
        {
          method: 'GET',
          headers: {
            'User-Agent': 'OrbitLauncher/2.0 (+https://github.com/vercel-labs/skills)',
            Accept: '*/*',
            ...headers,
          },
        },
        (res) => {
          const status = res.statusCode || 0;
          if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
            res.resume();
            if (hops >= maxRedirects) {
              reject(new DownloadError('Слишком много перенаправлений (redirect)'));
              return;
            }
            hops += 1;
            let next;
            try {
              next = new URL(res.headers.location, target).toString();
            } catch {
              reject(new DownloadError('Сервер вернул некорректное перенаправление'));
              return;
            }
            go(next);
            return;
          }
          resolve({ res, req, finalUrl: target });
        }
      );
      req.setTimeout(timeoutMs, () => {
        req.destroy(Object.assign(new Error('Сервер не отвечает'), { code: 'ETIMEDOUT' }));
      });
      req.on('error', (err) => reject(new DownloadError(describeNetworkError(err))));
      req.end();
    };

    go(urlStr);
  });
}

function parseContentRange(value) {
  const m = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(String(value || '').trim());
  if (!m) return null;
  return {
    start: Number(m[1]),
    end: Number(m[2]),
    total: m[3] === '*' ? 0 : Number(m[3]),
  };
}

function fileSize(filePath) {
  try {
    return fs.statSync(filePath).size;
  } catch {
    return 0;
  }
}

function removeFile(filePath) {
  try {
    fs.rmSync(filePath, { force: true });
  } catch {
    /* ignore */
  }
}

/**
 * Download `url` into `destPath` (resumable via Range, pause/cancel aware).
 *
 * Resolves with `{ status: 'done' | 'paused' | 'cancelled', downloaded, total }`
 * and rejects with DownloadError on HTTP/network failures.
 */
async function downloadFile(url, destPath, options = {}) {
  const {
    expectedTotal = 0,
    onProgress = null,
    control = new DownloadControl(),
    timeoutMs = 30000,
    maxRedirects = 8,
    maxRestarts = 2,
  } = options;

  fs.mkdirSync(path.dirname(destPath), { recursive: true });

  let restarts = 0;
  for (;;) {
    if (control.cancelled) return { status: 'cancelled', downloaded: 0, total: 0 };
    if (control.paused) return { status: 'paused', downloaded: fileSize(destPath), total: expectedTotal || 0 };

    let existing = fileSize(destPath);
    const totalHint = Number(expectedTotal) > 0 ? Number(expectedTotal) : 0;
    if (totalHint && existing > totalHint) {
      removeFile(destPath);
      existing = 0;
    }
    if (totalHint && existing === totalHint && existing > 0) {
      if (onProgress) onProgress({ downloaded: existing, total: totalHint, speed: 0 });
      return { status: 'done', downloaded: existing, total: totalHint };
    }

    const headers = {};
    if (existing > 0) headers.Range = `bytes=${existing}-`;

    let response;
    try {
      response = await requestFollowing(url, headers, maxRedirects, timeoutMs);
    } catch (err) {
      if (control.cancelled) return { status: 'cancelled', downloaded: 0, total: 0 };
      if (control.paused) return { status: 'paused', downloaded: existing, total: totalHint };
      throw err instanceof DownloadError ? err : new DownloadError(describeNetworkError(err));
    }

    const { res, req } = response;
    const status = res.statusCode || 0;

    if (status === 416) {
      res.resume();
      if (totalHint && existing >= totalHint) {
        if (onProgress) onProgress({ downloaded: existing, total: totalHint, speed: 0 });
        return { status: 'done', downloaded: existing, total: totalHint };
      }
      removeFile(destPath);
      restarts += 1;
      if (restarts > maxRestarts) throw new DownloadError('Сервер отклонил запрос диапазона (HTTP 416)');
      continue;
    }

    if (status !== 200 && status !== 206) {
      res.resume();
      let hint = '';
      if (status === 404 || status === 410) hint = ' — файл не найден на сервере';
      else if (status === 401 || status === 403) hint = ' — доступ запрещён';
      else if (status >= 500) hint = ' — ошибка на стороне сервера';
      throw new DownloadError(`Сервер вернул HTTP ${status}${hint}`);
    }

    let start = 0;
    let total = totalHint;
    let flags = 'w';
    const len = Number(res.headers['content-length']);
    if (status === 206) {
      const range = parseContentRange(res.headers['content-range']);
      if (range && existing > 0 && range.start === existing) {
        start = existing;
        flags = 'a';
        total = range.total || totalHint || range.end + 1;
      } else {
        // Unexpected partial response: restart from scratch.
        res.resume();
        removeFile(destPath);
        restarts += 1;
        if (restarts > maxRestarts) throw new DownloadError('Сервер вернул некорректный фрагмент файла');
        continue;
      }
    } else {
      // Server ignored Range (or it was not sent): write from the beginning.
      start = 0;
      flags = 'w';
      total = Number.isFinite(len) && len > 0 ? len : totalHint;
    }
    if (!total && Number.isFinite(len) && len > 0 && status === 200) total = len;

    const out = fs.createWriteStream(destPath, { flags });
    let downloaded = start;
    let finished = false;
    let lastEmitTime = Date.now();
    let lastEmitBytes = downloaded;
    let lastEmitAt = Date.now();

    const emit = (force = false, speedOverride = null) => {
      if (!onProgress) return;
      const now = Date.now();
      if (!force && now - lastEmitTime < 120) return;
      let speed = speedOverride;
      if (speed === null) {
        const dt = (now - lastEmitAt) / 1000;
        speed = dt > 0.05 ? Math.max(0, (downloaded - lastEmitBytes) / dt) : 0;
        lastEmitAt = now;
        lastEmitBytes = downloaded;
      }
      lastEmitTime = now;
      onProgress({ downloaded, total: total || 0, speed });
    };

    const result = await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (value, isError = false) => {
        if (settled) return;
        settled = true;
        control._abort = null;
        // Flush buffered writes before resolving: the caller hashes/renames the
        // file immediately after downloadFile resolves, and a resume may open
        // the same path again. Resolving before 'close' causes truncated files.
        let finalized = false;
        const finalize = () => {
          if (finalized) return;
          finalized = true;
          if (isError) reject(value);
          else resolve(value);
        };
        if (out.closed) {
          finalize();
          return;
        }
        out.once('close', finalize);
        try {
          out.end();
        } catch {
          finalize();
        }
      };

      control._abort = () => {
        control._abortedInFlight = true;
        res.destroy();
        req.destroy();
      };

      out.on('error', (err) => finish(new DownloadError(`Не удалось записать файл: ${err.message}`), true));

      res.on('data', (chunk) => {
        if (control.cancelled || control.paused) {
          control._abort && control._abort();
          return;
        }
        downloaded += chunk.length;
        const ok = out.write(chunk);
        if (!ok) {
          res.pause();
          out.once('drain', () => res.resume());
        }
        emit(false);
      });

      res.on('end', () => {
        if (control.cancelled) {
          finish({ status: 'cancelled', downloaded, total: total || 0 });
        } else if (control.paused) {
          finish({ status: 'paused', downloaded, total: total || 0 });
        } else if (!res.complete) {
          finish(new DownloadError('Соединение прервано — нажмите «Повторить»'), true);
        } else {
          finish({ status: 'done', downloaded, total: total || downloaded });
        }
      });

      res.on('aborted', () => {
        if (control.cancelled) finish({ status: 'cancelled', downloaded, total: total || 0 });
        else if (control.paused) finish({ status: 'paused', downloaded, total: total || 0 });
        else finish(new DownloadError('Соединение прервано — нажмите «Повторить»'), true);
      });

      res.on('error', (err) => {
        if (control.cancelled) finish({ status: 'cancelled', downloaded, total: total || 0 });
        else if (control.paused) finish({ status: 'paused', downloaded, total: total || 0 });
        else finish(new DownloadError(describeNetworkError(err)), true);
      });

      req.on('error', (err) => {
        if (control.cancelled) finish({ status: 'cancelled', downloaded, total: total || 0 });
        else if (control.paused) finish({ status: 'paused', downloaded, total: total || 0 });
        else if (!settled) finish(new DownloadError(describeNetworkError(err)), true);
      });

      // Handle the race where pause/cancel was requested between request and listeners.
      if (control.cancelled) finish({ status: 'cancelled', downloaded: start, total: total || 0 });
      else if (control.paused) finish({ status: 'paused', downloaded: start, total: total || 0 });
    });

    if (result.status === 'done') emit(true, 0);
    return result;
  }
}

module.exports = { downloadFile, DownloadControl, DownloadError, parseContentRange };
