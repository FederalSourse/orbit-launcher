'use strict';

const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');
const zlib = require('node:zlib');

const { BUILTIN_CATALOG } = require('./builtin-catalog');
const {
  BUILTIN_SOURCE_ID,
  BUILTIN_SOURCE_NAME,
  CatalogError,
  parseCatalogPayload,
  makeManualItem,
} = require('./catalog');
const { downloadFile, DownloadControl } = require('./downloader');
const { extractZip, isZipFile } = require('./archive');
const { findExecutable, detectSteamGames, detectShortcutGames, detectInstalledApps } = require('./library');
const {
  clamp,
  errorMessage,
  formatBytes,
  isHttpUrl,
  isInside,
  resolveHttpUrl,
  safeJsonParse,
  sanitizeDirname,
  sha256File,
  shortHash,
  writeJsonAtomic,
} = require('./util');

const MANUAL_SOURCE = { id: 'manual', name: 'Ручные игры', kind: 'manual', builtin: false, enabled: true };
const APP_SOURCE = { id: BUILTIN_SOURCE_ID, name: BUILTIN_SOURCE_NAME, kind: 'builtin', builtin: true, enabled: true };
const ACTIVE_STATUSES = new Set(['queued', 'downloading', 'verifying', 'installing', 'paused', 'error']);
const DEFAULT_SETTINGS = {
  installDir: '',
  maxConcurrent: 2,
  autoScanSteam: true,
  scanShortcuts: true,
  minimizeOnLaunch: false,
  sounds: true,
  accent: '#E2602C',
  theme: 'midnight',
  gamepadEnabled: true,
  gamepadHints: true,
  gamepadVibration: true,
  gamepadDeadzone: 0.2,
};
const THEMES = ['midnight', 'obsidian', 'aurora', 'sunset'];
const PROFILE_AVATARS = 6;
const DEFAULT_PROFILE = {
  name: 'Игрок',
  status: 'Готов к новым приключениям',
  avatar: 0,
  accent: '#E2602C',
  friends: [],
};
const FRIEND_STATUSES = ['В сети', 'В сети', 'Недавно в сети', 'В игре', 'Не в сети'];

/** Мягкое совпадение: все символы запроса встречаются по порядку (терпимость к пропускам букв). */
function isSubsequence(needle, haystack) {
  if (!needle) return true;
  let pos = 0;
  for (let i = 0; i < haystack.length && pos < needle.length; i += 1) {
    if (haystack[i] === needle[pos]) pos += 1;
  }
  return pos === needle.length;
}

function normalizeProfile(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const name = String(src.name ?? DEFAULT_PROFILE.name).replace(/\s+/g, ' ').trim().slice(0, 24) || DEFAULT_PROFILE.name;
  const status = String(src.status ?? DEFAULT_PROFILE.status).replace(/\s+/g, ' ').trim().slice(0, 70);
  const avatar = clamp(Math.round(Number(src.avatar) || 0), 0, PROFILE_AVATARS - 1);
  const accent = /^#[0-9a-fA-F]{6}$/.test(String(src.accent || '')) ? String(src.accent).toUpperCase() : DEFAULT_PROFILE.accent;
  const friends = (Array.isArray(src.friends) ? src.friends : [])
    .filter((f) => f && typeof f === 'object' && String(f.name || '').trim())
    .slice(0, 50)
    .map((f) => ({
      id: String(f.id || `f-${shortHash(String(f.name), 8)}`),
      name: String(f.name).replace(/\s+/g, ' ').trim().slice(0, 24),
      status: String(f.status || 'В сети').slice(0, 40),
      avatar: clamp(Math.round(Number(f.avatar) || 0), 0, PROFILE_AVATARS - 1),
      since: Number(f.since) || Date.now(),
    }));
  return { name, status, avatar, accent, friends };
}

function readJson(filePath, fallback) {
  try {
    const parsed = safeJsonParse(fs.readFileSync(filePath, 'utf8'), null);
    return parsed === null ? fallback : parsed;
  } catch {
    return fallback;
  }
}

function removeFile(filePath) {
  try {
    fs.rmSync(filePath, { force: true });
  } catch {
    /* ignore */
  }
}

function dirSize(root) {
  let total = 0;
  const stack = [root];
  let guard = 0;
  while (stack.length && guard < 30000) {
    guard += 1;
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) {
        try {
          total += fs.statSync(full).size;
        } catch {
          /* ignore */
        }
      }
    }
  }
  return total;
}

function uniqueDir(base) {
  if (!fs.existsSync(base)) return base;
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${base} (${i})`;
    if (!fs.existsSync(candidate)) return candidate;
  }
  return `${base} (${Date.now()})`;
}

function fetchJsonFollowing(urlStr, maxRedirects = 6, timeoutMs = 25000, maxBytes = 3 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let hops = 0;
    const go = (target) => {
      let u;
      try {
        u = new URL(target);
      } catch {
        reject(new CatalogError('Некорректная ссылка на каталог'));
        return;
      }
      if (!isHttpUrl(u.toString())) {
        reject(new CatalogError('Поддерживаются только http(s)-ссылки'));
        return;
      }
      const lib = u.protocol === 'https:' ? https : http;
      const req = lib.get(
        u,
        {
          headers: {
            'User-Agent': 'OrbitLauncher/2.0',
            Accept: 'application/json, text/plain, */*',
            'Accept-Encoding': 'gzip, deflate, br',
          },
        },
        (res) => {
          const status = res.statusCode || 0;
          if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
            res.resume();
            if (hops >= maxRedirects) {
              reject(new CatalogError('Слишком много перенаправлений при загрузке каталога'));
              return;
            }
            hops += 1;
            let next;
            try {
              next = new URL(res.headers.location, target).toString();
            } catch {
              reject(new CatalogError('Сервер вернул некорректное перенаправление'));
              return;
            }
            go(next);
            return;
          }
          if (status < 200 || status >= 300) {
            res.resume();
            reject(new CatalogError(`Сервер каталога ответил HTTP ${status}`));
            return;
          }
          let stream = res;
          const enc = String(res.headers['content-encoding'] || '').toLowerCase();
          if (enc === 'gzip') stream = res.pipe(zlib.createGunzip());
          else if (enc === 'deflate') stream = res.pipe(zlib.createInflate());
          else if (enc === 'br') stream = res.pipe(zlib.createBrotliDecompress());
          const chunks = [];
          let size = 0;
          stream.on('data', (chunk) => {
            size += chunk.length;
            if (size > maxBytes) {
              req.destroy();
              reject(new CatalogError('Файл каталога слишком большой (более 3 МБ)'));
              return;
            }
            chunks.push(chunk);
          });
          stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
          stream.on('error', (err) => reject(new CatalogError(`Ошибка чтения каталога: ${err.message}`)));
        }
      );
      req.setTimeout(timeoutMs, () => {
        req.destroy(new Error('Сервер не отвечает'));
      });
      req.on('error', (err) => {
        if (err instanceof CatalogError) reject(err);
        else if (err.code === 'ENOTFOUND' || err.code === 'EAI_AGAIN') reject(new CatalogError('Не удалось найти сервер каталога (проверьте интернет)'));
        else reject(new CatalogError(err.message || 'Ошибка сети'));
      });
    };
    go(urlStr);
  });
}

class LauncherService extends EventEmitter {
  constructor(options = {}) {
    super();
    this.dataDir = options.dataDir;
    this.defaultInstallDir = options.defaultInstallDir || path.join(this.dataDir, 'Games');
    this.version = options.version || '2.0.0';
    this.iconProvider = options.iconProvider || (async () => null);
    fs.mkdirSync(this.dataDir, { recursive: true });

    this._file = {
      settings: path.join(this.dataDir, 'settings.json'),
      sources: path.join(this.dataDir, 'sources.json'),
      manual: path.join(this.dataDir, 'manual.json'),
      library: path.join(this.dataDir, 'library.json'),
      jobs: path.join(this.dataDir, 'jobs.json'),
      profile: path.join(this.dataDir, 'profile.json'),
    };

    // --- settings
    const saved = readJson(this._file.settings, {}) || {};
    this.settings = { ...DEFAULT_SETTINGS, ...saved };
    if (!THEMES.includes(this.settings.theme)) this.settings.theme = DEFAULT_SETTINGS.theme;
    if (!/^#[0-9a-fA-F]{6}$/.test(String(this.settings.accent || ''))) this.settings.accent = DEFAULT_SETTINGS.accent;
    this.settings.maxConcurrent = clamp(Number(this.settings.maxConcurrent) || 2, 1, 6);
    this.settings.gamepadEnabled = this.settings.gamepadEnabled !== false;
    this.settings.gamepadHints = this.settings.gamepadHints !== false;
    this.settings.gamepadVibration = this.settings.gamepadVibration !== false;
    this.settings.gamepadDeadzone = clamp(Number(this.settings.gamepadDeadzone) || 0.2, 0.05, 0.6);
    if (!this.settings.installDir || typeof this.settings.installDir !== 'string') {
      this.settings.installDir = this.defaultInstallDir;
    }
    try {
      fs.mkdirSync(this.settings.installDir, { recursive: true });
    } catch {
      this.settings.installDir = this.defaultInstallDir;
      try { fs.mkdirSync(this.settings.installDir, { recursive: true }); } catch { /* ignore */ }
    }

    // --- sources / catalog
    this._customSources = (readJson(this._file.sources, []) || []).filter((s) => s && s.url && s.id);
    this._manualItems = readJson(this._file.manual, []) || [];
    this._sourceItems = new Map(); // sourceId -> normalized items
    this._sourceErrors = new Map();
    this._catalog = [];
    this._catalogLoaded = false;

    // --- library
    const lib = readJson(this._file.library, {}) || {};
    this._library = Array.isArray(lib.entries) ? lib.entries : [];
    // Runtime-only flags must never survive a restart.
    for (const entry of this._library) {
      delete entry._running;
      delete entry._pid;
      delete entry._startedAt;
      delete entry._basePlaySec;
      delete entry._sessionId;
      delete entry.playStartedAt;
      if (!Number.isFinite(Number(entry.playTimeSec))) entry.playTimeSec = 0;
      entry.playTimeSec = Math.max(0, Number(entry.playTimeSec) || 0);
    }
    this._hidden = new Set(Array.isArray(lib.hidden) ? lib.hidden : []);
    this._scanning = false;

    // --- profile
    this.profile = normalizeProfile(readJson(this._file.profile, {}) || {});
    this._appIndex = null;

    // --- jobs
    this._jobs = [];
    const savedJobs = readJson(this._file.jobs, []) || [];
    for (const raw of Array.isArray(savedJobs) ? savedJobs : []) {
      if (!raw || !raw.key) continue;
      const job = { ...raw };
      if (['downloading', 'verifying', 'installing'].includes(job.status)) {
        job.status = 'paused';
        job.speed = 0;
      }
      job.speed = 0;
      this._jobs.push(job);
    }
    this._controls = new Map();
    this._installSignals = new Map();
    this._cancelled = new Set();
    this._running = 0;
    this._emitTimers = new Map();
    this._playTimers = new Map();
    this._closed = false;
    this._buildCatalog();
    this._catalogLoaded = true;
    this._partitionJobs();
  }

  // ------------------------------------------------------------------ events
  _emitEvent(type, payload) {
    if (this._closed) return;
    this.emit('event', { type, payload });
  }

  _toast(message, tone = 'info') {
    this._emitEvent('toast', { message, tone, id: `${Date.now()}-${Math.random().toString(16).slice(2, 6)}` });
  }

  _emitJobs(immediate = false) {
    const key = '__jobs__';
    if (immediate) {
      if (this._emitTimers.has(key)) {
        clearTimeout(this._emitTimers.get(key));
        this._emitTimers.delete(key);
      }
      this._emitEvent('jobs', this._jobs);
      return;
    }
    if (this._emitTimers.has(key)) return;
    const timer = setTimeout(() => {
      this._emitTimers.delete(key);
      this._emitEvent('jobs', this._jobs);
    }, 180);
    this._emitTimers.set(key, timer);
  }

  _emitLibrary() {
    this._emitEvent('library', { entries: this._library, scanning: this._scanning });
  }

  _emitCatalog() {
    this._emitEvent('catalog', {
      items: this._catalog,
      sources: this._sourcesList(),
    });
  }

  _emitSettings() {
    this._emitEvent('settings', this.settings);
  }

  _emitProfile() {
    this._emitEvent('profile', this.profile);
  }

  _saveProfile() {
    writeJsonAtomic(this._file.profile, this.profile);
  }

  _saveSettings() {
    writeJsonAtomic(this._file.settings, this.settings);
  }

  _saveJobs() {
    writeJsonAtomic(this._file.jobs, this._jobs);
  }

  _saveLibrary() {
    writeJsonAtomic(this._file.library, { entries: this._library, hidden: [...this._hidden] });
  }

  _saveSources() {
    writeJsonAtomic(this._file.sources, this._customSources);
  }

  _saveManual() {
    writeJsonAtomic(this._file.manual, this._manualItems);
  }

  // ------------------------------------------------------------------ catalogs.json (конфиг для ручного редактирования)
  /**
   * Читает dataDir/catalogs.json и добавляет перечисленные там JSON-каталоги.
   * Формат: { "catalogs": [ "https://..." ] } или { "catalogs": [{ "name": "...", "url": "https://..." }] }.
   * Допустимы только http(s)-ссылки; торренты, magnet и локальные пути игнорируются.
   */
  _syncCatalogConfig() {
    const file = path.join(this.dataDir, 'catalogs.json');
    if (!fs.existsSync(file)) {
      try {
        writeJsonAtomic(file, {
          hint: 'Добавьте в catalogs ссылки на JSON-каталоги игр: [{"name": "Название", "url": "https://..."}]. Внутри каталога у игр должны быть прямые http(s)-ссылки на ZIP или EXE; magnet и торренты не поддерживаются.',
          catalogs: [],
        });
      } catch {
        /* ignore */
      }
      return;
    }
    const raw = readJson(file, null);
    const list = Array.isArray(raw) ? raw : raw && Array.isArray(raw.catalogs) ? raw.catalogs : [];
    let changed = false;
    for (const entry of list) {
      const url = typeof entry === 'string' ? entry.trim() : String((entry && entry.url) || '').trim();
      if (!isHttpUrl(url)) continue;
      if (this._customSources.some((s) => s.url === url)) continue;
      const id = `src-${shortHash(url, 10)}`;
      if (this._customSources.some((s) => s.id === id)) continue;
      let name = typeof entry === 'object' && entry ? String(entry.name || '').trim().slice(0, 80) : '';
      if (!name) {
        try { name = new URL(url).hostname; } catch { name = 'Каталог'; }
      }
      this._customSources.push({ id, name, url, addedAt: Date.now() });
      changed = true;
    }
    if (changed) this._saveSources();
  }

  /** Убирает ссылку из catalogs.json, чтобы удалённый в интерфейсе источник не вернулся после перезапуска. */
  _dropFromCatalogConfig(url) {
    const file = path.join(this.dataDir, 'catalogs.json');
    const raw = readJson(file, null);
    if (!raw) return;
    const list = Array.isArray(raw) ? raw : Array.isArray(raw.catalogs) ? raw.catalogs : null;
    if (!list) return;
    const entryUrl = (entry) => (typeof entry === 'string' ? entry.trim() : String((entry && entry.url) || '').trim());
    const next = list.filter((entry) => entryUrl(entry) !== url);
    if (next.length === list.length) return;
    try {
      writeJsonAtomic(file, Array.isArray(raw) ? next : { ...raw, catalogs: next });
    } catch {
      /* ignore */
    }
  }

  // ------------------------------------------------------------------ catalog
  _sourcesList() {
    const status = (s) => {
      const err = this._sourceErrors.get(s.id);
      return {
        ...s,
        count: this._countForSource(s.id),
        error: err || '',
      };
    };
    return [status(APP_SOURCE), ...this._customSources.map((s) => status({ ...s, kind: 'remote', builtin: false, enabled: true })), status(MANUAL_SOURCE)];
  }

  _countForSource(sourceId) {
    if (sourceId === BUILTIN_SOURCE_ID) return (this._sourceItems.get(sourceId) || []).length;
    if (sourceId === 'manual') return (this._sourceItems.get('manual') || []).length;
    return (this._sourceItems.get(sourceId) || []).length;
  }

  _buildCatalog() {
    const items = [];
    // Built-in
    try {
      const parsed = parseCatalogPayload(BUILTIN_CATALOG, {
        sourceId: BUILTIN_SOURCE_ID,
        sourceName: BUILTIN_SOURCE_NAME,
        baseUrl: '',
        builtin: true,
        assetPrefix: 'assets/catalog',
      });
      const builtinItems = parsed.items.map((it) => ({ ...it, key: `${BUILTIN_SOURCE_ID}:${it.id}` }));
      this._sourceItems.set(BUILTIN_SOURCE_ID, builtinItems);
    } catch (err) {
      this._sourceErrors.set(BUILTIN_SOURCE_ID, errorMessage(err));
      this._sourceItems.set(BUILTIN_SOURCE_ID, []);
    }
    for (const source of this._customSources) {
      items.push(...(this._sourceItems.get(source.id) || []));
    }
    // Manual items (rebuild from persisted data each time)
    const manualItems = [];
    for (const raw of this._manualItems) {
      try {
        const parsed = parseCatalogPayload({ name: MANUAL_SOURCE.name, games: [raw] }, {
          sourceId: 'manual',
          sourceName: MANUAL_SOURCE.name,
          baseUrl: '',
          manual: true,
        });
        manualItems.push({ ...parsed.items[0], key: `manual:${parsed.items[0].id}` });
      } catch {
        /* skip broken manual entry */
      }
    }
    this._sourceItems.set('manual', manualItems);
    this._catalog = [...(this._sourceItems.get(BUILTIN_SOURCE_ID) || []), ...items, ...manualItems];
  }

  _findItem(key) {
    return this._catalog.find((it) => it.key === key) || null;
  }

  getCatalogItem(key) {
    return this._findItem(key);
  }

  async refreshSource(sourceId, { silent = false } = {}) {
    if (sourceId === BUILTIN_SOURCE_ID || sourceId === 'manual') {
      this._buildCatalog();
      this._emitCatalog();
      return { ok: true };
    }
    const source = this._customSources.find((s) => s.id === sourceId);
    if (!source) throw new CatalogError('Источник не найден');
    try {
      const text = await fetchJsonFollowing(source.url);
      let payload;
      try {
        payload = JSON.parse(text);
      } catch {
        throw new CatalogError('Сервер вернул не JSON, проверьте ссылку на каталог');
      }
      const parsed = parseCatalogPayload(payload, {
        sourceId: source.id,
        sourceName: source.name,
        baseUrl: source.url,
      });
      const items = parsed.items.map((it) => ({ ...it, key: `${source.id}:${it.id}` }));
      this._sourceItems.set(source.id, items);
      this._sourceErrors.delete(source.id);
      source.name = parsed.name || source.name;
      source.updatedAt = Date.now();
      this._saveSources();
      this._buildCatalog();
      this._emitCatalog();
      if (!silent) this._toast(`Подборка «${source.name}» обновлена. Игр: ${items.length}`, 'success');
      return { ok: true, count: items.length };
    } catch (err) {
      const message = errorMessage(err);
      this._sourceErrors.set(source.id, message);
      this._buildCatalog();
      this._emitCatalog();
      if (!silent) this._toast(`Не удалось обновить «${source.name}»: ${message}`, 'error');
      throw err;
    }
  }

  async addSource(rawUrl) {
    const value = String(rawUrl || '').trim();
    if (!isHttpUrl(value)) throw new CatalogError('Ссылка должна начинаться с http:// или https://');
    if (this._customSources.some((s) => s.url === value) || value === '') throw new CatalogError('Этот источник уже добавлен');
    let payload;
    try {
      const text = await fetchJsonFollowing(value);
      payload = JSON.parse(text);
    } catch (err) {
      if (err instanceof SyntaxError) throw new CatalogError('Сервер вернул не JSON, проверьте ссылку на каталог');
      throw err;
    }
    const id = `src-${shortHash(value, 10)}`;
    const source = { id, name: String(payload?.name || new URL(value).hostname).slice(0, 80), url: value, addedAt: Date.now() };
    const parsed = parseCatalogPayload(payload, { sourceId: id, sourceName: source.name, baseUrl: value });
    source.name = parsed.name;
    const items = parsed.items.map((it) => ({ ...it, key: `${id}:${it.id}` }));
    this._customSources.push(source);
    this._sourceItems.set(id, items);
    this._sourceErrors.delete(id);
    this._saveSources();
    this._buildCatalog();
    this._emitCatalog();
    this._toast(`Подборка «${source.name}» добавлена. Игр: ${items.length}`, 'success');
    return { id, name: source.name, count: items.length, skipped: parsed.skipped.length };
  }

  removeSource(sourceId) {
    if (sourceId === BUILTIN_SOURCE_ID || sourceId === 'manual') throw new CatalogError('Встроенный источник нельзя удалить');
    const idx = this._customSources.findIndex((s) => s.id === sourceId);
    if (idx < 0) throw new CatalogError('Источник не найден');
    const [removed] = this._customSources.splice(idx, 1);
    this._sourceItems.delete(sourceId);
    this._sourceErrors.delete(sourceId);
    this._dropFromCatalogConfig(removed.url);
    this._saveSources();
    this._buildCatalog();
    this._emitCatalog();
    this._toast(`Подборка «${removed.name}» удалена`);
    return { ok: true };
  }

  addManualGame(input) {
    const item = makeManualItem(input || {});
    const stored = { ...item, sourceId: 'manual', sourceName: MANUAL_SOURCE.name, key: `manual:${item.id}` };
    // Persist the raw normalized fields; `makeManualItem` also adds key of its own, strip it.
    delete stored.key;
    this._manualItems.push(stored);
    this._saveManual();
    this._buildCatalog();
    this._emitCatalog();
    this._toast(`Игра «${item.title}» добавлена в магазин`, 'success');
    return { ok: true, key: `manual:${item.id}` };
  }

  removeManualGame(gameId) {
    const idx = this._manualItems.findIndex((it) => it.id === gameId);
    if (idx < 0) throw new CatalogError('Ручная игра не найдена');
    const key = `manual:${gameId}`;
    const job = this._jobs.find((j) => j.key === key && j.status !== 'done');
    if (job) throw new CatalogError('Сначала отмените загрузку этой игры');
    const [removed] = this._manualItems.splice(idx, 1);
    this._saveManual();
    this._buildCatalog();
    this._emitCatalog();
    this._toast(`Игра «${removed.title}» удалена из магазина`);
    return { ok: true };
  }

  // ------------------------------------------------------------------ settings
  updateSettings(patch = {}) {
    const next = { ...this.settings };
    if (patch.installDir !== undefined) {
      const dir = String(patch.installDir || '').trim();
      if (!dir || !path.isAbsolute(dir)) throw new Error('Укажите абсолютный путь для папки установки');
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.accessSync(dir, fs.constants.W_OK);
      } catch {
        throw new Error('Нет доступа для записи в выбранную папку');
      }
      next.installDir = path.resolve(dir);
    }
    if (patch.maxConcurrent !== undefined) next.maxConcurrent = clamp(Number(patch.maxConcurrent) || 2, 1, 6);
    for (const flag of ['autoScanSteam', 'scanShortcuts', 'minimizeOnLaunch', 'sounds', 'gamepadEnabled', 'gamepadHints', 'gamepadVibration']) {
      if (patch[flag] !== undefined) next[flag] = Boolean(patch[flag]);
    }
    if (patch.gamepadDeadzone !== undefined) {
      next.gamepadDeadzone = clamp(Number(patch.gamepadDeadzone) || 0.2, 0.05, 0.6);
    }
    if (patch.accent !== undefined && /^#[0-9a-fA-F]{6}$/.test(String(patch.accent))) {
      next.accent = String(patch.accent).toUpperCase();
    }
    if (patch.theme !== undefined && THEMES.includes(patch.theme)) {
      next.theme = patch.theme;
    }
    const installDirChanged = next.installDir !== this.settings.installDir;
    const concurrencyChanged = next.maxConcurrent !== this.settings.maxConcurrent;
    this.settings = next;
    this._saveSettings();
    this._emitSettings();
    this._toast('Настройки сохранены', 'success');
    if (concurrencyChanged) this._pump();
    if (installDirChanged) {
      // Cache lives inside install dir; active jobs keep their partial files in the old cache,
      // so only move finished state — running jobs are unaffected until restart.
      this._emitJobs(true);
    }
    return { settings: this.settings };
  }

  // ------------------------------------------------------------------ profile
  getProfile() {
    return this.profile;
  }

  updateProfile(patch = {}) {
    const src = patch && typeof patch === 'object' ? patch : {};
    if (src.name !== undefined) {
      const raw = String(src.name || '').replace(/\s+/g, ' ').trim();
      if (!raw) throw new Error('Укажите имя профиля');
      if (raw.length > 24) throw new Error('Имя профиля не длиннее 24 символов');
    }
    if (src.status !== undefined && String(src.status || '').length > 70) {
      throw new Error('Статус не длиннее 70 символов');
    }
    const textChanged = src.name !== undefined || src.status !== undefined;
    this.profile = normalizeProfile({ ...this.profile, ...src });
    this._saveProfile();
    this._emitProfile();
    if (textChanged) this._toast('Профиль сохранён', 'success');
    return this.profile;
  }

  addFriend(rawName) {
    const name = String(rawName || '').replace(/\s+/g, ' ').trim().slice(0, 24);
    if (!name) throw new Error('Введите имя или ник друга');
    if (this.profile.friends.some((f) => f.name.toLowerCase() === name.toLowerCase())) {
      throw new Error(`«${name}» уже у вас в друзьях`);
    }
    if (this.profile.friends.length >= 50) throw new Error('Достигнут лимит друзей');
    const seed = parseInt(shortHash(name, 8), 16) || Date.now();
    this.profile.friends.push({
      id: `f-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      status: FRIEND_STATUSES[seed % FRIEND_STATUSES.length],
      avatar: seed % PROFILE_AVATARS,
      since: Date.now(),
    });
    this._saveProfile();
    this._emitProfile();
    this._toast(`«${name}» добавлен в друзья`, 'success');
    return this.profile;
  }

  removeFriend(id) {
    const before = this.profile.friends.length;
    this.profile.friends = this.profile.friends.filter((f) => f.id !== id);
    if (this.profile.friends.length === before) throw new Error('Друг не найден');
    this._saveProfile();
    this._emitProfile();
    return this.profile;
  }

  // ------------------------------------------------------------------ installed apps (умный поиск)
  async _ensureAppIndex() {
    if (this._appIndex) return this._appIndex;
    let list = [];
    try {
      list = await detectInstalledApps();
    } catch {
      list = [];
    }
    this._appIndex = list.map((app) => ({
      ...app,
      id: `app-${shortHash(String(app.lnk || app.target).toLowerCase(), 12)}`,
      key: `shortcut:${shortHash(String(app.target).toLowerCase())}`,
      workdir: app.workdir || path.dirname(app.target),
    }));
    return this._appIndex;
  }

  async searchApps(query = '') {
    const index = await this._ensureAppIndex();
    const q = String(query || '').trim().toLowerCase().replace(/ё/g, 'е');
    const tokens = q.split(/\s+/).filter(Boolean);
    const scored = [];
    const boundary = /[\s\-_.,:()/\\[\]]/;
    for (const app of index) {
      const name = String(app.name || '').toLowerCase().replace(/ё/g, 'е');
      const desc = String(app.desc || '').toLowerCase().replace(/ё/g, 'е');
      const hay = `${name} ${desc}`;
      let score = 0;
      let ok = true;
      for (const token of tokens) {
        const nameIdx = name.indexOf(token);
        const descIdx = desc.indexOf(token);
        if (nameIdx === 0) score += 10;
        else if (nameIdx > 0) score += boundary.test(name[nameIdx - 1]) ? 7 : 4;
        else if (token.length >= 3 && descIdx >= 0) score += descIdx === 0 || boundary.test(desc[descIdx - 1]) ? 2 : 1;
        // Пропущенные буквы ищем только в названии и только с трёх символов:
        // иначе короткий запрос цепляет почти любое описание или название.
        else if (token.length >= 3 && isSubsequence(token, name)) score += 0.8;
        else { ok = false; break; }
      }
      if (!ok) continue;
      scored.push({ app, score: score + Math.min(2, hay.length / 200) });
    }
    scored.sort((a, b) => b.score - a.score || a.app.name.localeCompare(b.app.name, 'ru'));
    return {
      apps: scored.slice(0, 60).map(({ app }) => ({
        id: app.id,
        name: app.name,
        dir: app.workdir,
        desc: app.desc || '',
        inLibrary: this._library.some((e) => e.key === app.key),
      })),
      total: scored.length,
    };
  }

  async addApp(id) {
    const index = await this._ensureAppIndex();
    const app = index.find((a) => a.id === id);
    if (!app) throw new Error('Приложение не найдено, обновите поиск');
    if (this._library.some((e) => e.key === app.key)) {
      this._toast(`«${app.name}» уже в библиотеке`, 'info');
      return { ok: true, key: app.key, existing: true };
    }
    if (!fs.existsSync(app.target)) throw new Error('Файл приложения не найден');
    let icon = '';
    try {
      icon = (await this.iconProvider(app.target)) || '';
    } catch {
      icon = '';
    }
    const entry = {
      key: app.key,
      origin: 'shortcut',
      gameId: app.key.replace(':', '-'),
      sourceId: 'shortcuts',
      title: String(app.name || path.basename(app.target, path.extname(app.target))).slice(0, 80),
      tagline: 'Приложение с этого компьютера',
      description: app.desc || `Приложение «${app.name}» добавлено в библиотеку через умный поиск.`,
      version: '',
      genre: 'Приложение',
      publisher: '',
      rating: 0,
      tags: ['Приложение'],
      license: '',
      website: '',
      themeSeed: `${app.name}-app-${app.target}`,
      artwork: {},
      icon,
      dir: app.workdir,
      exe: app.target,
      args: Array.isArray(app.args) ? app.args : [],
      sizeOnDisk: 0,
      installedAt: Date.now(),
      lastPlayed: 0,
      playCount: 0,
      playTimeSec: 0,
    };
    this._hidden.delete(entry.key);
    this._library = [entry, ...this._library.filter((e) => e.key !== entry.key)];
    this._saveLibrary();
    this._emitLibrary();
    this._toast(`«${entry.title}» добавлено в библиотеку`, 'success');
    return { ok: true, key: entry.key };
  }

  // ------------------------------------------------------------------ jobs
  _cacheDir() {
    const dir = path.join(this.settings.installDir, '.orbit-cache');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  _partPath(key) {
    return path.join(this._cacheDir(), `${shortHash(key, 14)}.part`);
  }

  _partitionJobs() {
    // Keep list ordered: active first (newest on top is handled by UI), then done.
    this._emitJobs(true);
  }

  _findJob(key) {
    return this._jobs.find((j) => j.key === key) || null;
  }

  _queueJob(job) {
    const now = Date.now();
    return {
      key: job.key,
      sourceId: job.sourceId,
      gameId: job.gameId,
      title: job.title,
      version: job.version || '',
      size: job.size || 0,
      status: 'queued',
      downloaded: 0,
      total: job.size || 0,
      speed: 0,
      error: '',
      installProgress: null,
      createdAt: now,
      updatedAt: now,
    };
  }

  startInstall(key) {
    const item = this._findItem(key);
    if (!item) throw new Error('Игра не найдена в магазине, обновите магазин');
    if (this._library.some((e) => e.key === key)) {
      this._toast(`«${item.title}» уже установлена`, 'info');
      return { ok: true, alreadyInstalled: true };
    }
    const existing = this._jobForInstall(key);
    if (existing) {
      if (existing.status === 'paused') {
        this.resumeJob(key);
      } else {
        this._toast(`«${item.title}» уже скачивается`, 'info');
      }
      return { ok: true, jobKey: existing.key };
    }
    const job = this._queueJob({ ...item, key });
    this._jobs.unshift(job);
    this._saveJobs();
    this._emitJobs(true);
    this._pump();
    return { ok: true, jobKey: key };
  }

  _jobForInstall(key) {
    const active = this._jobs.find((j) => j.key === key && ACTIVE_STATUSES.has(j.status));
    if (active) return active;
    const done = this._jobs.find((j) => j.key === key && j.status === 'done');
    if (done) {
      // A finished job without a library entry is stale — reuse it.
      this._jobs = this._jobs.filter((j) => j !== done);
    }
    return null;
  }

  pauseJob(key) {
    const job = this._findJob(key);
    if (!job) return { ok: false };
    if (job.status === 'queued') {
      job.status = 'paused';
      job.speed = 0;
      job.updatedAt = Date.now();
      this._saveJobs();
      this._emitJobs(true);
    } else if (job.status === 'downloading') {
      const control = this._controls.get(key);
      if (control) control.pause();
    }
    return { ok: true };
  }

  resumeJob(key) {
    const job = this._findJob(key);
    if (!job) return { ok: false };
    if (job.status === 'paused') {
      job.status = 'queued';
      job.error = '';
      job.updatedAt = Date.now();
      this._saveJobs();
      this._emitJobs(true);
      this._pump();
    } else if (job.status === 'error') {
      this.retryJob(key);
    }
    return { ok: true };
  }

  retryJob(key) {
    const job = this._findJob(key);
    if (!job) return { ok: false };
    if (job.status !== 'error' && job.status !== 'paused') return { ok: false };
    const item = this._findItem(key);
    if (!item) {
      this._toast('Игра больше не доступна в магазине', 'error');
      return { ok: false };
    }
    job.status = 'queued';
    job.error = '';
    job.speed = 0;
    job.updatedAt = Date.now();
    const part = this._partPath(key);
    try {
      job.downloaded = fs.existsSync(part) ? fs.statSync(part).size : 0;
    } catch {
      job.downloaded = 0;
    }
    if (job.total && job.downloaded > job.total) job.downloaded = 0;
    this._saveJobs();
    this._emitJobs(true);
    this._pump();
    return { ok: true };
  }

  cancelJob(key) {
    const job = this._findJob(key);
    if (!job) return { ok: false };
    if (job.status === 'downloading' || job.status === 'verifying' || job.status === 'installing') {
      this._cancelled.add(key);
      const control = this._controls.get(key);
      if (control) control.cancel();
      const signal = this._installSignals.get(key);
      if (signal) signal.cancelled = true;
      return { ok: true, pending: true };
    }
    // queued, paused, error or done
    this._jobs = this._jobs.filter((j) => j !== job);
    removeFile(this._partPath(key));
    if (job.status !== 'done') this._cleanupStaging(key);
    this._saveJobs();
    this._emitJobs(true);
    if (job.status !== 'done') this._toast(`Загрузка «${job.title}» отменена`);
    return { ok: true };
  }

  clearFinishedJobs() {
    this._jobs = this._jobs.filter((j) => j.status !== 'done');
    this._saveJobs();
    this._emitJobs(true);
    return { ok: true };
  }

  _cleanupStaging(key) {
    try {
      const staging = path.join(this._cacheDir(), `${shortHash(key, 14)}.staging`);
      fs.rmSync(staging, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }

  _pump() {
    if (this._closed) return;
    while (this._running < this.settings.maxConcurrent) {
      const next = [...this._jobs].reverse().find((j) => j.status === 'queued' && !this._controls.has(j.key) && !this._installSignals.has(j.key));
      if (!next) break;
      this._running += 1;
      this._runJob(next).catch((err) => {
        // _runJob handles its own errors; this is a last-resort guard.
        next.status = 'error';
        next.error = errorMessage(err);
        this._emitJobs(true);
      }).finally(() => {
        this._running = Math.max(0, this._running - 1);
        this._pump();
      });
    }
  }

  async _runJob(job) {
    const key = job.key;
    const item = this._findItem(key);
    const itemForJob = item || {
      ...job,
      id: job.gameId,
      url: '',
    };
    if (!item) {
      job.status = 'error';
      job.error = 'Игра больше не доступна в магазине';
      job.speed = 0;
      this._jobs = this._jobs.filter((j) => j !== job);
      this._saveJobs();
      this._emitJobs(true);
      return;
    }
    const cache = this._cacheDir();
    const hash = shortHash(key, 14);
    const part = path.join(cache, `${hash}.part`);

    const control = new DownloadControl();
    this._controls.set(key, control);
    job.status = 'downloading';
    job.error = '';
    job.speed = 0;
    job.updatedAt = Date.now();
    this._emitJobs(true);

    let result;
    try {
      result = await downloadFile(item.url, part, {
        expectedTotal: item.size || job.total || 0,
        control,
        onProgress: (p) => {
          job.downloaded = p.downloaded;
          if (p.total) job.total = p.total;
          job.speed = p.speed;
          job.updatedAt = Date.now();
          this._emitJobs();
        },
      });
    } catch (err) {
      this._controls.delete(key);
      if (this._cancelled.has(key)) {
        removeFile(part);
        this._finishCancel(job);
        return;
      }
      job.status = 'error';
      job.speed = 0;
      job.error = errorMessage(err);
      job.updatedAt = Date.now();
      this._saveJobs();
      this._emitJobs(true);
      this._toast(`Ошибка загрузки «${job.title}»: ${job.error}`, 'error');
      return;
    }
    this._controls.delete(key);

    if (result.status === 'paused' && !this._cancelled.has(key)) {
      job.status = 'paused';
      job.speed = 0;
      job.downloaded = result.downloaded || job.downloaded;
      if (result.total) job.total = result.total;
      job.updatedAt = Date.now();
      this._saveJobs();
      this._emitJobs(true);
      return;
    }
    if (result.status === 'cancelled' || this._cancelled.has(key)) {
      removeFile(part);
      this._finishCancel(job);
      return;
    }

    job.status = 'verifying';
    job.speed = 0;
    job.downloaded = result.downloaded || job.downloaded;
    job.total = result.total || job.total || job.downloaded;
    job.updatedAt = Date.now();
    this._emitJobs(true);

    const signal = { cancelled: false };
    this._installSignals.set(key, signal);
    try {
      if (item.sha256) {
        const actual = (await sha256File(part)).toLowerCase();
        if (this._cancelled.has(key)) {
          removeFile(part);
          this._finishCancel(job);
          return;
        }
        if (actual !== item.sha256.toLowerCase()) {
          removeFile(part);
          throw new Error('Контрольная сумма SHA-256 не совпала: файл повреждён или подменён');
        }
      }
      job.status = 'installing';
      job.installProgress = { entries: 0, total: 1, bytes: 0 };
      job.updatedAt = Date.now();
      this._emitJobs(true);

      const installed = await this._installArtifact(item, job, part, hash, signal);
      removeFile(part);
      this._cleanupStaging(key);
      this._installSignals.delete(key);

      let icon = item.artwork?.icon || '';
      if (!icon) {
        try {
          icon = (await this.iconProvider(installed.exe)) || '';
        } catch {
          icon = '';
        }
      }
      const entry = {
        key,
        origin: 'orbit',
        gameId: item.id,
        sourceId: item.sourceId,
        sourceName: item.sourceName,
        title: item.title,
        tagline: item.tagline,
        description: item.description,
        version: item.version,
        genre: item.genre,
        publisher: item.publisher,
        rating: item.rating,
        tags: item.tags,
        license: item.license || '',
        website: item.website || '',
        theme: item.theme,
        artwork: item.artwork || {},
        icon,
        dir: installed.dir,
        exe: installed.exe,
        args: item.args || [],
        sizeOnDisk: dirSize(installed.dir),
        installedAt: Date.now(),
        lastPlayed: 0,
        playCount: 0,
        playTimeSec: 0,
      };
      this._library = this._library.filter((e) => e.key !== key);
      this._library.unshift(entry);
      this._hidden.delete(key);
      this._saveLibrary();
      this._emitLibrary();

      job.status = 'done';
      job.downloaded = job.total || job.downloaded;
      job.speed = 0;
      job.error = '';
      job.installProgress = null;
      job.installedAt = Date.now();
      job.installedPath = installed.dir;
      job.updatedAt = Date.now();
      this._saveJobs();
      this._emitJobs(true);
      this._toast(`Игра «${item.title}» установлена и добавлена в библиотеку`, 'success');
    } catch (err) {
      this._installSignals.delete(key);
      if (this._cancelled.has(key)) {
        removeFile(part);
        this._cleanupStaging(key);
        this._finishCancel(job);
        return;
      }
      job.status = 'error';
      job.speed = 0;
      job.installProgress = null;
      job.error = errorMessage(err);
      job.updatedAt = Date.now();
      this._saveJobs();
      this._emitJobs(true);
      this._toast(`Не удалось установить «${job.title}»: ${job.error}`, 'error');
    }
  }

  _finishCancel(job) {
    this._cancelled.delete(job.key);
    this._cleanupStaging(job.key);
    const existed = this._jobs.includes(job);
    this._jobs = this._jobs.filter((j) => j !== job);
    this._saveJobs();
    if (existed) this._toast(`Загрузка «${job.title}» отменена`);
    this._emitJobs(true);
  }

  async _installArtifact(item, job, partPath, hash, signal) {
    const cache = this._cacheDir();
    const staging = path.join(cache, `${hash}.staging`);
    fs.rmSync(staging, { recursive: true, force: true });
    const base = sanitizeDirname(item.title, 'game');
    let targetDir;
    let exe;

    if (isZipFile(partPath)) {
      fs.mkdirSync(staging, { recursive: true });
      await extractZip(partPath, staging, {
        signal,
        onProgress: (p) => {
          job.installProgress = p;
          job.updatedAt = Date.now();
          this._emitJobs();
        },
      });
      if (signal.cancelled) throw new Error('Установка отменена');
      const roots = fs.readdirSync(staging, { withFileTypes: true });
      let sourceRoot = staging;
      if (roots.length === 1 && roots[0].isDirectory()) sourceRoot = path.join(staging, roots[0].name);
      targetDir = uniqueDir(path.join(this.settings.installDir, base));
      fs.mkdirSync(path.dirname(targetDir), { recursive: true });
      try {
        fs.renameSync(sourceRoot, targetDir);
      } catch (err) {
        if (err && err.code === 'EXDEV') {
          fs.cpSync(sourceRoot, targetDir, { recursive: true });
          fs.rmSync(sourceRoot, { recursive: true, force: true });
        } else {
          throw new Error(`Не удалось переместить файлы игры: ${err.message}`);
        }
      }
      if (signal.cancelled) {
        fs.rmSync(targetDir, { recursive: true, force: true });
        throw new Error('Установка отменена');
      }
      if (item.executable) {
        const candidate = path.join(targetDir, ...item.executable.split('/'));
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) exe = candidate;
      }
      if (!exe) exe = findExecutable(targetDir, { hints: item.exeHints || [], title: item.title });
      if (!exe) {
        fs.rmSync(targetDir, { recursive: true, force: true });
        throw new Error('В архиве не найден исполняемый файл (.exe), установка отменена');
      }
    } else {
      let fileName = base;
      try {
        fileName = decodeURIComponent(new URL(item.url).pathname.split('/').filter(Boolean).pop() || base);
      } catch {
        fileName = base;
      }
      fileName = fileName.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').trim().slice(0, 120) || `${base}.exe`;
      if (!/\.[a-z0-9]{2,4}$/i.test(fileName)) fileName = `${fileName}.exe`;
      targetDir = uniqueDir(path.join(this.settings.installDir, base));
      fs.mkdirSync(targetDir, { recursive: true });
      const dest = path.join(targetDir, fileName);
      try {
        fs.renameSync(partPath, dest);
      } catch (err) {
        if (err && err.code === 'EXDEV') fs.copyFileSync(partPath, dest);
        else throw new Error(`Не удалось сохранить файл игры: ${err.message}`);
      }
      exe = dest;
    }

    try {
      writeJsonAtomic(path.join(targetDir, '.orbit.json'), {
        launcher: 'Orbit Launcher',
        key: item.key,
        gameId: item.id,
        sourceId: item.sourceId,
        title: item.title,
        version: item.version,
        installedAt: Date.now(),
        executable: path.relative(targetDir, exe),
      });
    } catch {
      /* manifest is informational only */
    }
    return { dir: targetDir, exe };
  }

  // ------------------------------------------------------------------ library
  async scanInstalled({ silent = false } = {}) {
    if (this._scanning) return { ok: true, scanning: true };
    this._scanning = true;
    this._emitLibrary();
    let added = 0;
    try {
      const existingKeys = new Set(this._library.map((e) => e.key));
      const existingExe = new Set(this._library.map((e) => String(e.exe || '').toLowerCase()));
      const candidates = [];
      if (this.settings.autoScanSteam) {
        try {
          candidates.push(...detectSteamGames());
        } catch {
          /* ignore steam errors */
        }
      }
      if (this.settings.scanShortcuts) {
        try {
          candidates.push(...(await detectShortcutGames()));
        } catch {
          /* ignore shortcut errors */
        }
      }
      const addedEntries = [];
      for (const cand of candidates) {
        if (existingKeys.has(cand.key) || this._hidden.has(cand.key)) continue;
        const exeLower = String(cand.exe || '').toLowerCase();
        if (!exeLower || existingExe.has(exeLower)) continue;
        existingKeys.add(cand.key);
        existingExe.add(exeLower);
        let icon = '';
        try {
          icon = (await this.iconProvider(cand.exe)) || '';
        } catch {
          icon = '';
        }
        const entry = {
          key: cand.key,
          origin: cand.origin,
          gameId: cand.gameId,
          sourceId: cand.sourceId,
          sourceName: cand.origin === 'steam' ? 'Steam' : 'Ярлыки Windows',
          title: cand.title,
          tagline: cand.tagline || '',
          description: cand.description || '',
          version: '',
          genre: cand.genre || 'Игра',
          publisher: cand.origin === 'steam' ? 'Steam' : '',
          rating: 0,
          tags: [cand.origin === 'steam' ? 'Steam' : 'Ярлык'],
          license: '',
          website: '',
          appid: cand.appid || '',
          themeSeed: cand.themeSeed || cand.title,
          artwork: cand.artwork || {},
          icon,
          dir: cand.dir,
          exe: cand.exe,
          args: cand.args || [],
          sizeOnDisk: cand.sizeOnDisk || 0,
          installedAt: Date.now(),
          lastPlayed: cand.lastPlayed || 0,
          playCount: 0,
          playTimeSec: 0,
        };
        addedEntries.push(entry);
      }
      // Merge discovered entries at the top (newest first), keeping own installs.
      this._library = [...addedEntries, ...this._library];
      added = addedEntries.length;
      if (added) this._saveLibrary();
    } finally {
      this._scanning = false;
      this._emitLibrary();
    }
    if (added && !silent) this._toast(`Найдено установленных игр: ${added}`, 'success');
    else if (!silent && !added) this._toast('Новых установленных игр не найдено', 'info');
    return { ok: true, added };
  }

  _isGameRunning(entry) {
    return Boolean(entry && entry._running);
  }

  async launch(key) {
    const entry = this._library.find((e) => e.key === key);
    if (!entry) throw new Error('Игра не найдена в библиотеке');
    if (entry._running) {
      this._toast(`«${entry.title}» уже запущена`, 'info');
      return { ok: true, alreadyRunning: true };
    }
    const exe = String(entry.exe || '');
    if (!exe || !fs.existsSync(exe)) {
      this._toast(`Не удалось запустить «${entry.title}»: исполняемый файл не найден. Возможно, игра была удалена или диск отключён.`, 'error');
      throw new Error('Исполняемый файл не найден');
    }
    const { spawn } = require('node:child_process');
    const cwd = entry.dir && fs.existsSync(entry.dir) ? entry.dir : path.dirname(exe);
    const args = Array.isArray(entry.args) ? entry.args.map(String) : [];
    const isScript = /\.(bat|cmd)$/i.test(exe);
    const startedAt = Date.now();
    let child;
    try {
      if (isScript) {
        child = spawn('cmd.exe', ['/d', '/c', exe, ...args], { cwd, detached: true, stdio: 'ignore', windowsHide: true });
      } else {
        child = spawn(exe, args, { cwd, detached: true, stdio: 'ignore' });
      }
    } catch (err) {
      this._toast(`Не удалось запустить «${entry.title}»: ${errorMessage(err)}`, 'error');
      throw err;
    }
    await new Promise((resolve, reject) => {
      let settled = false;
      child.once('error', (err) => {
        if (settled) return;
        settled = true;
        const message = err && err.code === 'ENOENT' ? 'исполняемый файл не найден' : errorMessage(err);
        this._toast(`Не удалось запустить «${entry.title}»: ${message}`, 'error');
        reject(new Error(message));
      });
      child.once('spawn', () => {
        if (settled) return;
        settled = true;
        resolve();
      });
    });
    child.unref();
    const sessionId = `${startedAt}-${Math.random().toString(36).slice(2, 8)}`;
    entry._running = true;
    entry._pid = child.pid || 0;
    entry._startedAt = startedAt;
    entry._sessionId = sessionId;
    entry._basePlaySec = Math.max(0, Number(entry.playTimeSec) || 0);
    entry.playStartedAt = startedAt;
    entry.lastPlayed = startedAt;
    entry.playCount = (entry.playCount || 0) + 1;
    this._saveLibrary();
    this._emitLibrary();
    this._toast(`Запуск: ${entry.title}`, 'success');
    this._emitEvent('launched', { key: entry.key, title: entry.title });
    // Периодически сохраняем наигранное время, чтобы оно не потерялось при аварийном закрытии лаунчера.
    this._clearPlayTimer(entry.key);
    const timer = setInterval(() => this._checkpointPlay(entry, true), 20000);
    if (typeof timer.unref === 'function') timer.unref();
    this._playTimers.set(entry.key, timer);
    let finalized = false;
    const finalize = (countPlayed) => {
      if (finalized) return;
      finalized = true;
      if (entry._sessionId !== sessionId) return;
      this._finalizePlay(entry, { countPlayed, emit: true });
    };
    child.once('exit', () => finalize(true));
    child.once('error', () => finalize(false));
    return { ok: true };
  }

  /** Завершает сессию игры: фиксирует остаток времени и снимает флаги запуска. */
  _finalizePlay(entry, { countPlayed = true, emit = true } = {}) {
    if (!entry) return;
    this._clearPlayTimer(entry.key);
    const startedAt = Number(entry._startedAt) || Date.now();
    const seconds = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
    entry.playTimeSec = (Number(entry._basePlaySec) || 0) + seconds;
    delete entry._running;
    delete entry._pid;
    delete entry._startedAt;
    delete entry._basePlaySec;
    delete entry.playStartedAt;
    delete entry._sessionId;
    if (countPlayed && seconds > 0) entry.lastPlayed = Date.now();
    this._saveLibrary();
    if (emit) this._emitLibrary();
  }

  _clearPlayTimer(key) {
    const timer = this._playTimers.get(key);
    if (timer) {
      clearInterval(timer);
      this._playTimers.delete(key);
    }
  }

  /** Сдвигает контрольную точку учёта времени: накопленные секунды попадают в playTimeSec. */
  _checkpointPlay(entry, save) {
    if (!entry || !entry._running) return;
    const now = Date.now();
    const seconds = Math.max(0, Math.round((now - (Number(entry._startedAt) || now)) / 1000));
    entry.playTimeSec = (Number(entry._basePlaySec) || 0) + seconds;
    entry._basePlaySec = entry.playTimeSec;
    entry._startedAt = now;
    entry.playStartedAt = now;
    if (save) this._saveLibrary();
  }

  /** Добавить или убрать игру из избранного. */
  setFavorite(key, value) {
    const entry = this._library.find((e) => e.key === key);
    if (!entry) throw new Error('Игра не найдена в библиотеке');
    entry.favorite = Boolean(value);
    this._saveLibrary();
    this._emitLibrary();
    this._toast(entry.favorite ? `«${entry.title}» в избранном` : `«${entry.title}» убрана из избранного`, entry.favorite ? 'success' : 'info');
    return { ok: true, favorite: entry.favorite };
  }

  /** Остановить запущенную игру (завершает процесс и фиксирует наигранное время). */
  stop(key) {
    const entry = this._library.find((e) => e.key === key);
    if (!entry) throw new Error('Игра не найдена в библиотеке');
    if (!entry._running) return { ok: true, alreadyStopped: true };
    const pid = Number(entry._pid) || 0;
    let killed = false;
    if (pid > 0) {
      try {
        const { spawnSync } = require('node:child_process');
        const res = spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        killed = res && res.status === 0;
      } catch {
        /* the exit handler updates the state when the process ends */
      }
    }
    if (killed && entry._running) {
      // Some launchers detach their real process quickly; make sure the UI is not stuck in "running".
      const sessionId = entry._sessionId;
      const timer = setTimeout(() => {
        if (entry._running && entry._sessionId === sessionId) this._finalizePlay(entry, { countPlayed: true, emit: true });
      }, 1500);
      if (typeof timer.unref === 'function') timer.unref();
    }
    this._toast(`Игра «${entry.title}» остановлена`);
    return { ok: true };
  }

  async uninstall(key) {
    const entry = this._library.find((e) => e.key === key);
    if (!entry) throw new Error('Игра не найдена');
    if (entry._running) throw new Error('Игра запущена, закройте её перед удалением');
    this._clearPlayTimer(key);
    if (entry.origin === 'orbit') {
      const dir = path.resolve(String(entry.dir || ''));
      const root = path.resolve(this.settings.installDir);
      if (!isInside(root, dir)) throw new Error('Папка игры находится вне папки установки, удаление отменено');
      try {
        if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
      } catch (err) {
        throw new Error(`Не удалось удалить файлы игры: ${err.message}`);
      }
      this._library = this._library.filter((e) => e.key !== key);
      this._jobs = this._jobs.filter((j) => !(j.key === key && j.status === 'done'));
      this._hidden.delete(key);
      this._saveLibrary();
      this._saveJobs();
      this._emitLibrary();
      this._emitJobs(true);
      this._toast(`Игра «${entry.title}» удалена`, 'success');
      return { ok: true, removed: true };
    }
    // Discovered games (Steam / shortcuts): hide from the library without touching files.
    this._library = this._library.filter((e) => e.key !== key);
    this._hidden.add(key);
    this._saveLibrary();
    this._emitLibrary();
    this._toast(`«${entry.title}» убрана из библиотеки (файлы игры не изменены)`);
    return { ok: true, removed: false };
  }

  // ------------------------------------------------------------------ bootstrap / lifecycle
  getBootstrap() {
    return {
      version: this.version,
      dataDir: this.dataDir,
      settings: this.settings,
      sources: this._sourcesList(),
      catalog: this._catalog,
      jobs: this._jobs,
      library: this._library,
      scanning: this._scanning,
      profile: this.profile,
    };
  }

  async initialize() {
    this._emitJobs(true);
    this._syncCatalogConfig();
    // Refresh remote sources in the background (non-blocking).
    (async () => {
      for (const source of [...this._customSources]) {
        try {
          await this.refreshSource(source.id, { silent: true });
        } catch {
          /* error is recorded in _sourceErrors and shown in UI */
        }
      }
    })();
    this._pump();
  }

  shutdown() {
    this._closed = true;
    for (const timer of this._emitTimers.values()) clearTimeout(timer);
    this._emitTimers.clear();
    for (const control of this._controls.values()) {
      try { control.cancel(); } catch { /* ignore */ }
    }
    for (const signal of this._installSignals.values()) {
      try { signal.cancelled = true; } catch { /* ignore */ }
    }
    // Фиксируем наигранное время запущенных игр, не закрывая сами игры.
    for (const entry of this._library) {
      if (entry && entry._running) this._finalizePlay(entry, { countPlayed: true, emit: false });
    }
    for (const timer of this._playTimers.values()) clearInterval(timer);
    this._playTimers.clear();
    this._saveJobs();
  }
}

module.exports = { LauncherService, DEFAULT_SETTINGS, fetchJsonFollowing };
