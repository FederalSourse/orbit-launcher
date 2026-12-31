'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const RESERVED_WIN = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  ...Array.from({ length: 9 }, (_, i) => `COM${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `LPT${i + 1}`),
]);

/** Format bytes as a short Russian label: «1,4 ГБ». */
function formatBytes(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '0 Б';
  const units = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  const num = n / 1024 ** i;
  const digits = i === 0 ? 0 : num >= 100 ? 0 : num >= 10 ? 1 : 2;
  return `${num.toFixed(digits).replace('.', ',')} ${units[i]}`;
}

function formatSpeed(bytesPerSec) {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '—';
  return `${formatBytes(bytesPerSec)}/с`;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/** Make a title safe to use as a Windows folder name. */
function sanitizeDirname(input, fallback = 'game') {
  let name = String(input ?? '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');
  name = Array.from(name).slice(0, 64).join('');
  if (!name) name = fallback;
  if (RESERVED_WIN.has(name.toUpperCase())) name = `${name}_game`;
  return name || fallback;
}

function isHttpUrl(value) {
  try {
    const u = new URL(String(value).trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Resolve a relative reference against an http(s) base and enforce http(s). */
function resolveHttpUrl(value, baseUrl) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  let u;
  try {
    u = baseUrl ? new URL(raw, baseUrl) : new URL(raw);
  } catch {
    return '';
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
  return u.toString();
}

/** Normalise a path relative to an archive/install root, rejecting traversal. */
function safeRelativePath(value) {
  const raw = String(value ?? '').trim().replace(/\\/g, '/');
  if (!raw) return '';
  if (raw.startsWith('/') || /^[a-zA-Z]:/.test(raw)) return '';
  const parts = [];
  for (const part of raw.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') return '';
    parts.push(part);
  }
  if (!parts.length) return '';
  return parts.join('/');
}

/** True when `target` is inside `base` (and not equal to it). */
function isInside(base, target) {
  const rel = path.relative(path.resolve(base), path.resolve(target));
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function sha256Text(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex');
}

function shortHash(text, length = 8) {
  return sha256Text(text).slice(0, length);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function safeJsonParse(text, fallback = null) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

/** Atomic JSON write (temp file in the same folder + rename). */
function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

function errorMessage(err) {
  if (!err) return 'Неизвестная ошибка';
  const msg = err.message || String(err);
  return msg.replace(/^Error:\s*/i, '');
}

module.exports = {
  formatBytes,
  formatSpeed,
  clamp,
  sanitizeDirname,
  isHttpUrl,
  resolveHttpUrl,
  safeRelativePath,
  isInside,
  sha256File,
  sha256Text,
  shortHash,
  sleep,
  safeJsonParse,
  writeJsonAtomic,
  errorMessage,
};
