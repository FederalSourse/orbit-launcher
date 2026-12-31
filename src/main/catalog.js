'use strict';

const { resolveHttpUrl, safeRelativePath, shortHash, sha256Text } = require('./util');

const BUILTIN_SOURCE_ID = 'orbit-open';
const BUILTIN_SOURCE_NAME = 'Открытые игры Orbit';

const ID_RE = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

const PALETTES = [
  { from: '#7C5CFF', to: '#22D3EE', accent: '#FFD166' },
  { from: '#FF6B6B', to: '#FFB86B', accent: '#FFE29A' },
  { from: '#00C9A7', to: '#1B9AAA', accent: '#D4FF70' },
  { from: '#F857A6', to: '#FF5858', accent: '#FFD1DC' },
  { from: '#4776E6', to: '#8E54E9', accent: '#7DE2FF' },
  { from: '#11998E', to: '#38EF7D', accent: '#E8FF9B' },
  { from: '#F7971E', to: '#FFD200', accent: '#FF7A45' },
  { from: '#654EA3', to: '#EAAFC8', accent: '#FFE7F2' },
  { from: '#0F2027', to: '#2C5364', accent: '#3EE6C4' },
  { from: '#CB356B', to: '#BD3F32', accent: '#FFD08A' },
];

class CatalogValidationError extends Error {}

class CatalogError extends Error {}

function pickPalette(seed) {
  const hex = sha256Text(String(seed || 'orbit'));
  return { ...PALETTES[parseInt(hex.slice(0, 8), 16) % PALETTES.length] };
}

function hexOr(value, fallback) {
  return typeof value === 'string' && HEX_RE.test(value.trim()) ? value.trim().toLowerCase() : fallback;
}

function normalizeTheme(raw, seed) {
  const base = pickPalette(seed);
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    from: hexOr(src.from, base.from),
    to: hexOr(src.to, base.to),
    accent: hexOr(src.accent, base.accent),
  };
}

function cleanText(value, max = 1200) {
  return String(value ?? '').replace(/\r\n?/g, '\n').trim().slice(0, max);
}

/** Лаунчер не скачивает торрент-файлы: ссылки на .torrent отклоняются. */
function isTorrentUrl(url) {
  const re = /\.torrent(?:[?#&/]|$)/i;
  try {
    const u = new URL(String(url));
    let decoded = '';
    try { decoded = decodeURIComponent(`${u.pathname}${u.search}${u.hash}`); } catch { decoded = `${u.pathname}${u.search}${u.hash}`; }
    return re.test(decoded);
  } catch {
    return re.test(String(url || ''));
  }
}

function normalizeTags(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const tag of raw) {
    const text = String(tag ?? '').trim();
    if (text && !out.includes(text)) out.push(text.slice(0, 24));
    if (out.length >= 6) break;
  }
  return out;
}

function normalizeArtwork(raw, { baseUrl = '', assetPrefix = '', builtin = false } = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const key of ['cover', 'hero', 'logo', 'icon']) {
    const value = cleanText(src[key], 500);
    if (!value) continue;
    if (builtin) {
      const rel = safeRelativePath(value);
      if (!rel) continue;
      out[key] = `${assetPrefix}/${rel}`;
    } else if (baseUrl) {
      const resolved = resolveHttpUrl(value, baseUrl);
      if (resolved) out[key] = resolved;
    } else {
      const resolved = resolveHttpUrl(value, undefined);
      if (resolved) out[key] = resolved;
    }
  }
  return out;
}

/**
 * Validate and normalise a catalog entry.
 * Throws CatalogValidationError with a Russian, user-readable message.
 */
function normalizeCatalogItem(raw, opts = {}) {
  const { sourceId = '', sourceName = '', baseUrl = '', builtin = false, assetPrefix = '' } = opts;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new CatalogValidationError('Запись каталога должна быть объектом');
  }
  const id = String(raw.id ?? '').trim().toLowerCase();
  if (!ID_RE.test(id)) {
    throw new CatalogValidationError('Некорректный id (латиница, цифры, точка, дефис; 2–64 символа)');
  }
  const title = cleanText(raw.title, 120);
  if (!title) throw new CatalogValidationError('Не указано название игры');

  const rawUrl = cleanText(raw.url, 2000);
  if (!rawUrl) throw new CatalogValidationError('Не указана ссылка на файл игры');
  const url = baseUrl ? resolveHttpUrl(rawUrl, baseUrl) : resolveHttpUrl(rawUrl, undefined);
  if (!url) throw new CatalogValidationError('Ссылка должна начинаться с http:// или https://');
  if (isTorrentUrl(url)) {
    throw new CatalogValidationError('Ссылки на .torrent не поддерживаются: нужна прямая ссылка на ZIP-архив или EXE-файл');
  }

  let sha256 = cleanText(raw.sha256, 64).toLowerCase();
  if (sha256 && !/^[0-9a-f]{64}$/.test(sha256)) {
    throw new CatalogValidationError('SHA-256 должен состоять из 64 шестнадцатеричных символов');
  }
  const executableRaw = cleanText(raw.executable, 260);
  let executable = '';
  if (executableRaw) {
    executable = safeRelativePath(executableRaw);
    if (!executable) throw new CatalogValidationError('Путь к исполняемому файлу должен быть относительным и без «..»');
  }
  const args = Array.isArray(raw.args) ? raw.args.slice(0, 20).map((a) => String(a).slice(0, 300)) : [];
  let size = Number(raw.size);
  if (!Number.isFinite(size) || size < 0) size = 0;
  size = Math.round(size);
  let rating = Number(raw.rating);
  if (!Number.isFinite(rating) || rating <= 0) rating = 0;
  rating = Math.min(5, Math.max(0, rating));

  const theme = normalizeTheme(raw.theme || raw.cover, `${id}|${title}`);
  const artwork = normalizeArtwork(raw.artwork, { baseUrl, assetPrefix, builtin });

  return {
    id,
    title,
    tagline: cleanText(raw.tagline, 160),
    description: cleanText(raw.description, 2000),
    version: cleanText(raw.version, 32) || '1.0.0',
    genre: cleanText(raw.genre, 40) || 'Игра',
    publisher: cleanText(raw.publisher, 60) || sourceName || 'Сообщество',
    rating,
    tags: normalizeTags(raw.tags),
    gamepad: Boolean(raw.gamepad === true || normalizeTags(raw.tags).some((t) => /^(геймпад|джойстик|gamepad|controller support)$/i.test(t))),
    size,
    url,
    sha256,
    executable,
    args,
    exeHints: Array.isArray(raw.exeHints) ? raw.exeHints.slice(0, 8).map((x) => String(x).slice(0, 80)) : [],
    website: resolveHttpUrl(cleanText(raw.website, 500), undefined) || '',
    license: cleanText(raw.license, 80),
    theme,
    artwork,
    sourceId,
    sourceName,
    manual: Boolean(opts.manual),
  };
}

/** Parse a catalog JSON payload. Invalid entries are skipped and reported. */
function parseCatalogPayload(payload, opts = {}) {
  const { sourceId = '', sourceName = '', baseUrl = '', builtin = false, assetPrefix = '', manual = false } = opts;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new CatalogError('Каталог должен быть JSON-объектом');
  }
  if (!Array.isArray(payload.games)) {
    throw new CatalogError('В каталоге нет списка «games»');
  }
  const name = cleanText(payload.name, 80) || sourceName || 'Каталог';
  const items = [];
  const skipped = [];
  const seen = new Set();
  for (const raw of payload.games) {
    try {
      const item = normalizeCatalogItem(raw, { sourceId, sourceName: name, baseUrl, builtin, assetPrefix, manual });
      if (seen.has(item.id)) {
        skipped.push({ id: item.id, reason: 'Повторяющийся id' });
        continue;
      }
      seen.add(item.id);
      items.push(item);
    } catch (err) {
      const id = raw && typeof raw === 'object' ? String(raw.id ?? '?') : '?';
      skipped.push({ id, reason: err.message });
    }
  }
  if (!items.length) {
    throw new CatalogError('В каталоге нет подходящих игр (проверьте формат и прямые HTTP(S)-ссылки)');
  }
  return { name, items, skipped };
}

/** Build a manual catalog entry from the "add game by link" dialog. */
function makeManualItem(input = {}, now = Date.now()) {
  const title = cleanText(input.title, 120);
  if (!title) throw new CatalogValidationError('Укажите название игры');
  const url = cleanText(input.url, 2000);
  if (!url) throw new CatalogValidationError('Укажите прямую ссылку на .zip или .exe (http:// или https://)');
  if (!resolveHttpUrl(url, undefined)) {
    throw new CatalogValidationError('Ссылка должна начинаться с http:// или https:// (magnet и торренты не поддерживаются)');
  }
  if (isTorrentUrl(url)) {
    throw new CatalogValidationError('Ссылки на .torrent не поддерживаются: укажите прямую ссылку на ZIP-архив или EXE-файл');
  }
  const sha256 = cleanText(input.sha256, 64).toLowerCase();
  if (sha256 && !/^[0-9a-f]{64}$/.test(sha256)) {
    throw new CatalogValidationError('SHA-256 должен состоять из 64 шестнадцатеричных символов');
  }
  const executableRaw = cleanText(input.executable, 260);
  let executable = '';
  if (executableRaw) {
    executable = safeRelativePath(executableRaw);
    if (!executable) throw new CatalogValidationError('Путь к .exe должен быть относительным, например Game.exe или bin/game.exe');
  }
  const coverRaw = cleanText(input.cover, 500);
  let cover = '';
  if (coverRaw) {
    cover = resolveHttpUrl(coverRaw, undefined);
    if (!cover) throw new CatalogValidationError('Ссылка на обложку должна начинаться с http:// или https://');
  }
  const id = 'manual-' + shortHash(`${title}|${url}|${now}|${Math.random()}`);
  return normalizeCatalogItem(
    {
      id,
      title,
      url,
      sha256: sha256 || undefined,
      executable: executable || undefined,
      version: cleanText(input.version, 32) || '1.0.0',
      genre: cleanText(input.genre, 40) || 'Игра',
      description: cleanText(input.description, 2000),
      tagline: cleanText(input.tagline, 160),
      artwork: cover ? { cover } : undefined,
      publisher: 'Ручное добавление',
      size: Number(input.size) || 0,
      gamepad: Boolean(input.gamepad),
    },
    { sourceId: 'manual', sourceName: 'Ручные игры', manual: true }
  );
}

module.exports = {
  BUILTIN_SOURCE_ID,
  BUILTIN_SOURCE_NAME,
  PALETTES,
  CatalogError,
  CatalogValidationError,
  pickPalette,
  normalizeTheme,
  normalizeCatalogItem,
  parseCatalogPayload,
  makeManualItem,
};
