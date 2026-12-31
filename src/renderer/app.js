/* Orbit Launcher — renderer application (vanilla JS, no bundler). */
(function () {
  'use strict';

  const Art = window.OrbitArt;
  const api = window.orbit;

  // ------------------------------------------------------------------ helpers
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const G = {
    download: '\uE896', play: '\uE768', pause: '\uE769', close: '\uE711', check: '\uE73E',
    warning: '\uE7BA', error: '\uE783', info: '\uE946', refresh: '\uE72C', add: '\uE710',
    folder: '\uE8B7', folderOpen: '\uE838', globe: '\uE774', star: '\uE735', clock: '\uE823',
    link: '\uE71B', trash: '\uE74D', search: '\uE721', chevron: '\uE76C', storage: '\uE7F1',
    completed: '\uE930', settings: '\uE713', shield: '\uE83D', bolt: '\uE945', edit: '\uE70F',
    more: '\uE712', person: '\uE77B', apps: '\uE71D', stop: '\uE71A', starOutline: '\uE734',
    friends: '\uE8FA', send: '\uE724',
    wifi: '\uE701', bluetooth: '\uE702', volume: '\uE767', mic: '\uE720', monitor: '\uE7F4',
    gamepad: '\uE7FC', devices: '\uE772', camera: '\uE722', printer: '\uE749', phone: '\uE717',
    usb: '\uE88E', ethernet: '\uE839', palette: '\uE790', speaker: '\uE995',
  };

  // Спокойные приглушённые дуотоны для сгенерированных обложек.
  const FALLBACK_PALETTES = [
    { from: '#233832', to: '#0F1715', accent: '#D9B26A' },
    { from: '#3A2A24', to: '#140E0C', accent: '#E2602C' },
    { from: '#2C3340', to: '#10141A', accent: '#A9BED4' },
    { from: '#3C3324', to: '#15110D', accent: '#D9A441' },
    { from: '#352A3A', to: '#130F15', accent: '#BFA8D6' },
    { from: '#2F3B44', to: '#101519', accent: '#8FB8C9' },
    { from: '#40312E', to: '#160F0E', accent: '#D98A7A' },
    { from: '#2E3A2A', to: '#10140E', accent: '#A8C686' },
    { from: '#3A3630', to: '#141210', accent: '#CFC6B4' },
    { from: '#243A3A', to: '#0C1515', accent: '#7DB5AD' },
  ];

  // Приглушённые акценты: терракота по умолчанию, остальные — земляные и пыльные.
  const ACCENTS = [
    { name: 'Терракота', value: '#E2602C' },
    { name: 'Охра', value: '#D9A441' },
    { name: 'Шалфей', value: '#7DB58F' },
    { name: 'Туман', value: '#6FA3B8' },
    { name: 'Роза', value: '#D98A9A' },
    { name: 'Лаванда', value: '#9E93C9' },
  ];

  // Четыре отделки корпуса. Поверхности остаются нейтральными, оттенок задаёт только характер тёмного.
  // Значения совпадают с CSS-переменными тем и превью в настройках.
  const THEMES = [
    { id: 'midnight', name: 'Полночь', desc: 'Тёплый тёмный корпус', bg: '#161513', side: '#12110F', panel: '#1C1A18', raised: '#262421', tint: '#E2602C' },
    { id: 'obsidian', name: 'Графит', desc: 'Нейтральный графит', bg: '#141415', side: '#0F0F10', panel: '#19191B', raised: '#232325', tint: '#C9C4B8' },
    { id: 'aurora', name: 'Хвоя', desc: 'Прохладный тёмный', bg: '#0E1413', side: '#0B0F0E', panel: '#131B19', raised: '#1C2724', tint: '#7DB58F' },
    { id: 'sunset', name: 'Умбра', desc: 'Глубокий тёплый', bg: '#1A1410', side: '#15100D', panel: '#211A15', raised: '#2C231C', tint: '#D98A5C' },
  ];

  // Разделы страницы «Настройки».
  const SETTINGS_TABS = [
    { id: 'devices', label: 'Устройства', sub: 'Сеть, Bluetooth, звук', icon: '\uE772' },
    { id: 'gamepad', label: 'Геймпад', sub: 'Управление и подсказки', icon: '\uE7FC' },
    { id: 'look', label: 'Оформление', sub: 'Темы, цвета, звуки', icon: '\uE790' },
    { id: 'games', label: 'Игры и загрузки', sub: 'Папка, очередь, библиотека', icon: '\uE896' },
    { id: 'about', label: 'О системе', sub: 'Версия и данные', icon: '\uE946' },
  ];

  // Плашки аватара: приглушённые эмали. Должны совпадать с renderer CSS.
  const AVATARS = [
    { name: 'Терракота', a: '#B9542E', b: '#8F3F22' },
    { name: 'Шалфей', a: '#5E8069', b: '#476352' },
    { name: 'Туман', a: '#4E7485', b: '#3B5A68' },
    { name: 'Охра', a: '#9C7A3C', b: '#7C5F2D' },
    { name: 'Роза', a: '#96606B', b: '#764954' },
    { name: 'Графит', a: '#4B4F52', b: '#383B3D' },
  ];

  const state = {
    version: '2.0.0',
    settings: { installDir: '', maxConcurrent: 2, autoScanSteam: true, scanShortcuts: true, minimizeOnLaunch: false, sounds: true, accent: '#E2602C', theme: 'midnight', gamepadEnabled: true, gamepadHints: true, gamepadVibration: true, gamepadDeadzone: 0.2 },
    profile: { name: 'Игрок', status: '', avatar: 0, accent: '#E2602C', friends: [] },
    profileDraft: null,
    sources: [],
    catalog: [],
    jobs: [],
    library: [],
    scanning: false,
    loading: true,
    fatal: '',
    view: 'library',
    query: '',
    libSort: 'recent',
    libFilter: 'all',
    settingsTab: 'devices',
    devices: { data: null, loading: false, loaded: false, error: '', fetchedAt: 0 },
    catalogSource: 'all',
    catalogGenre: 'all',
    catalogGamepad: 'all',
    cardMenu: null,
    apps: { query: '', loading: false, loaded: false, apps: [], total: 0, error: '', seq: 0 },
    sug: { open: false, query: '', apps: [], loading: false, seq: 0, loaded: false, error: '' },
    modal: null,
    focusModal: false,
    info: null,
    window: { maximized: false },
    toasts: [],
  };

  // Контроллер геймпада из gamepad.js (инициализируется в boot).
  let gpApi = null;

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function safeUrl(value) {
    const v = String(value || '').trim();
    if (/^https?:\/\//i.test(v)) return v;
    if (/^data:image\/(png|jpeg|webp|gif|svg\+xml);/i.test(v)) return v;
    if (/^assets\/[a-z0-9._/-]+$/i.test(v) && !v.includes('..')) return v;
    return '';
  }

  function hexOr(value, fallback) {
    const v = String(value || '').trim();
    return /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback;
  }

  function hashStr(str) {
    let h = 2166136261;
    const s = String(str || 'orbit');
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function palette(theme, seed) {
    const base = FALLBACK_PALETTES[hashStr(seed || 'orbit') % FALLBACK_PALETTES.length];
    const src = theme && typeof theme === 'object' ? theme : {};
    return {
      from: hexOr(src.from, base.from),
      to: hexOr(src.to, base.to),
      accent: hexOr(src.accent, base.accent),
    };
  }

  function fmtBytes(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return '0 Б';
    const units = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'];
    const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
    const num = n / 1024 ** i;
    const digits = i === 0 ? 0 : num >= 100 ? 0 : num >= 10 ? 1 : 2;
    return `${num.toFixed(digits).replace('.', ',')} ${units[i]}`;
  }

  function fmtSpeed(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return '';
    return `${fmtBytes(n)}/с`;
  }

  function fmtDuration(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    if (s < 60) return `${s} с`;
    const m = Math.floor(s / 60);
    if (m < 60) return `${m} мин`;
    const h = Math.floor(m / 60);
    return `${h} ч ${m % 60} мин`;
  }

  function fmtPlaytime(seconds) {
    const s = Number(seconds) || 0;
    if (s < 60) return 'меньше минуты';
    if (s < 3600) return `${Math.round(s / 60)} мин`;
    return `${Math.floor(s / 3600)} ч ${Math.round((s % 3600) / 60)} мин`;
  }

  function fmtDate(ts) {
    if (!ts) return '';
    try {
      return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long' }).format(new Date(ts));
    } catch {
      return '';
    }
  }

  function fmtClock(ts) {
    if (!ts) return '';
    try {
      return new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
    } catch {
      return '';
    }
  }

  /** Живой счётчик времени: «1 ч 05 мин 12 с» или «12 мин 05 с». */
  function fmtLive(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const two = (n) => String(n).padStart(2, '0');
    if (h > 0) return `${h} ч ${two(m)} мин ${two(sec)} с`;
    if (m > 0) return `${m} мин ${two(sec)} с`;
    return `${sec} с`;
  }

  /** Часы с одним знаком после запятой: «0,0 ч», «12,5 ч». */
  function fmtHours(seconds) {
    const h = Math.max(0, Number(seconds) || 0) / 3600;
    if (h > 0 && h < 0.05) return '< 0,1 ч';
    return `${h.toFixed(1).replace('.', ',')} ч`;
  }

  function clampNum(v, min, max) {
    const n = Math.round(Number(v) || 0);
    return Math.min(max, Math.max(min, n));
  }

  function avatarVars(index) {
    const a = AVATARS[clampNum(index, 0, AVATARS.length - 1)] || AVATARS[0];
    return `--av-a:${a.a};--av-b:${a.b}`;
  }

  function avatarLetter(name) {
    const chars = Array.from(String(name || '').trim());
    return (chars[0] || 'И').toUpperCase();
  }

  function avatarHtml(index, name, extraClass = '') {
    return `<span class="avatar ${extraClass}" style="${avatarVars(index)}" aria-hidden="true">${esc(avatarLetter(name))}</span>`;
  }

  /** Наигранное время с учётом идущей прямо сейчас сессии. */
  function livePlaySec(entry) {
    const base = Math.max(0, Number(entry && entry.playTimeSec) || 0);
    if (entry && entry._running && entry.playStartedAt) {
      return base + Math.max(0, (Date.now() - Number(entry.playStartedAt)) / 1000);
    }
    return base;
  }

  function friendTone(status) {
    const s = String(status || '');
    if (/В игре/.test(s)) return 'game';
    if (/Недавно/.test(s)) return 'away';
    if (/В сети/.test(s)) return 'online';
    return 'offline';
  }

  /** Сводка по библиотеке для профиля: часы, запуски, любимый жанр, топ игр. */
  function profileStats() {
    const entries = state.library || [];
    let totalSec = 0;
    let launches = 0;
    const genres = new Map();
    const played = [];
    for (const e of entries) {
      const sec = livePlaySec(e);
      totalSec += sec;
      launches += Number(e.playCount) || 0;
      if (sec >= 1) {
        played.push({ entry: e, sec });
        const g = String(e.genre || 'Игра');
        genres.set(g, (genres.get(g) || 0) + sec);
      }
    }
    const top = played.sort((a, b) => b.sec - a.sec).slice(0, 4);
    const favGenre = [...genres.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    return { totalSec, launches, top, favGenre, playedCount: played.length };
  }

  function plural(n, forms) {
    const n10 = Math.abs(n) % 10;
    const n100 = Math.abs(n) % 100;
    if (n10 === 1 && n100 !== 11) return forms[0];
    if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return forms[1];
    return forms[2];
  }

  function gameTheme(game) {
    return palette(game && game.theme, (game && (game.themeSeed || game.key || game.title)) || 'orbit');
  }

  function statusPill(kind, text, extra = '') {
    return `<span class="pill pill-${kind} ${extra}">${esc(text)}</span>`;
  }

  function latestJob(key) {
    return state.jobs.find((j) => j.key === key) || null;
  }

  function jobIsActive(job) {
    return job && ['queued', 'downloading', 'verifying', 'installing', 'paused', 'error'].includes(job.status);
  }

  function installedEntry(key) {
    return state.library.find((e) => e.key === key) || null;
  }

  function catalogItem(key) {
    return state.catalog.find((it) => it.key === key) || null;
  }

  // ------------------------------------------------------------------ audio (subtle UI clicks)
  let audioCtx = null;
  function playBlip(kind = 'click') {
    if (!state.settings.sounds) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      const freq = kind === 'success' ? 880 : kind === 'error' ? 220 : 620;
      osc.frequency.setValueAtTime(freq, now);
      if (kind === 'success') osc.frequency.exponentialRampToValueAtTime(1320, now + 0.09);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.035, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + (kind === 'success' ? 0.16 : 0.08));
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.2);
    } catch {
      /* audio is optional */
    }
  }

  // ------------------------------------------------------------------ toasts
  function pushToast(payload) {
    const toast = {
      id: payload.id || `${Date.now()}-${Math.random()}`,
      message: String(payload.message || ''),
      tone: payload.tone || 'info',
    };
    state.toasts.push(toast);
    if (state.toasts.length > 4) state.toasts.shift();
    renderToasts();
    if (toast.tone === 'success') playBlip('success');
    else if (toast.tone === 'error') playBlip('error');
    setTimeout(() => {
      state.toasts = state.toasts.filter((t) => t.id !== toast.id);
      renderToasts();
    }, toast.tone === 'error' ? 6500 : 4600);
  }

  function renderToasts() {
    const host = $('#toasts');
    if (!host) return;
    const iconFor = { success: G.check, error: G.error, warning: G.warning, info: G.info };
    host.innerHTML = state.toasts.map((t) => `
      <div class="toast toast-${esc(t.tone)}" data-toast-id="${esc(t.id)}">
        <span class="toast-icon mi" aria-hidden="true">${iconFor[t.tone] || G.info}</span>
        <span class="toast-text">${esc(t.message)}</span>
        <button type="button" class="toast-close" data-action="dismiss-toast" data-id="${esc(t.id)}" aria-label="Скрыть уведомление">
          <span class="mi" aria-hidden="true">${G.close}</span>
        </button>
      </div>`).join('');
  }

  // ------------------------------------------------------------------ chrome (sidebar, topbar)
  function applyAppearance() {
    const theme = THEMES.some((t) => t.id === state.settings.theme) ? state.settings.theme : 'midnight';
    document.documentElement.dataset.theme = theme;
    const accent = hexOr(state.settings.accent, '#E2602C');
    document.documentElement.style.setProperty('--accent', accent);
  }

  function updateNav() {
    $$('#nav .nav-item').forEach((btn) => {
      const active = btn.dataset.view === state.view;
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    const libCount = $('#nav-count-library');
    if (libCount) libCount.textContent = state.library.length ? String(state.library.length) : '';
    const activeJobs = state.jobs.filter((j) => j.status !== 'done').length;
    const dl = $('#nav-count-downloads');
    if (dl) {
      dl.textContent = activeJobs ? String(activeJobs) : '';
      dl.hidden = !activeJobs;
    }
  }

  const VIEW_META = {
    library: { title: 'Библиотека', search: 'Поиск в библиотеке' },
    catalog: { title: 'Магазин', search: 'Поиск в магазине' },
    downloads: { title: 'Загрузки', search: '' },
    profile: { title: 'Профиль', search: '' },
    settings: { title: 'Настройки', search: '' },
  };

  /** Сайдбар: аватар, имя и занятое играми место на диске. */
  function updateSidebarProfile() {
    const p = state.profile || {};
    const av = $('#profile-avatar');
    if (av) {
      av.textContent = avatarLetter(p.name);
      av.setAttribute('style', avatarVars(p.avatar));
    }
    const name = $('#profile-name');
    if (name) name.textContent = p.name || 'Игрок';
    const sub = $('#profile-sub');
    if (sub) {
      const total = state.library.reduce((sum, e) => sum + (Number(e.sizeOnDisk) || 0), 0);
      sub.textContent = total > 0 ? `${fmtBytes(total)} занято` : '0 ГБ занято';
    }
  }

  function settingsSubtitle() {
    switch (state.settingsTab) {
      case 'devices': return 'Сеть, Bluetooth, звук и дисплей';
      case 'gamepad': return 'Геймпад, подсказки и экранная клавиатура';
      case 'look': return 'Темы, акцентный цвет и звуки';
      case 'games': return 'Папка установки, очередь и библиотека';
      default: return 'Версия, данные и оформление';
    }
  }

  /** Обновляет все живые счётчики времени игры на открытом экране (раз в секунду). */
  function updateLiveClocks() {
    const entries = state.library;
    if (!entries.length) {
      $$('[data-live-total]').forEach((el) => { el.textContent = fmtLive(0); });
      $$('[data-live-hours]').forEach((el) => { el.textContent = fmtHours(0); });
      return;
    }
    $$('[data-live-key]').forEach((el) => {
      const entry = entries.find((e) => e.key === el.dataset.liveKey);
      if (entry) el.textContent = fmtLive(livePlaySec(entry));
    });
    const total = entries.reduce((sum, e) => sum + livePlaySec(e), 0);
    $$('[data-live-total]').forEach((el) => { el.textContent = fmtLive(total); });
    $$('[data-live-hours]').forEach((el) => { el.textContent = fmtHours(total); });
  }

  function updateTopbar() {
    const meta = VIEW_META[state.view] || VIEW_META.library;
    document.body.dataset.view = state.view;
    $('#page-title').textContent = meta.title;

    let sub = '';
    if (state.view === 'library') {
      if (state.scanning) sub = 'Идёт сканирование';
      else if (state.library.length) sub = `${state.library.length} ${plural(state.library.length, ['игра', 'игры', 'игр'])}`;
      else sub = 'Установленные игры и ярлыки';
    } else if (state.view === 'catalog') {
      sub = `${state.catalog.length} ${plural(state.catalog.length, ['игра', 'игры', 'игр'])} для установки`;
    } else if (state.view === 'downloads') {
      const active = state.jobs.filter((j) => j.status !== 'done');
      const speed = active.reduce((sum, j) => sum + (Number(j.speed) || 0), 0);
      sub = active.length
        ? `${active.length} ${plural(active.length, ['загрузка', 'загрузки', 'загрузок'])}${speed ? `, ${fmtSpeed(speed)}` : ''}`
        : 'Очередь и завершённые установки';
    } else if (state.view === 'profile') {
      const st = profileStats();
      const fr = (state.profile.friends || []).length;
      sub = `${fmtHours(st.totalSec)} в играх${fr ? `, ${fr} ${plural(fr, ['друг', 'друга', 'друзей'])}` : ''}`;
    } else {
      sub = settingsSubtitle();
    }
    $('#page-sub').textContent = sub;

    const search = $('#search');
    const searchHost = search.closest('.search-wrap') || search.closest('.search');
    if (meta.search) {
      searchHost.hidden = false;
      if (search.placeholder !== meta.search) search.placeholder = meta.search;
    } else {
      searchHost.hidden = true;
      closeSuggestions();
    }
    if (search.value !== state.query) search.value = state.query;
    $('#search-clear').hidden = !state.query;

    const actions = $('#topbar-actions');
    if (state.view === 'library') {
      actions.innerHTML = `
        <button type="button" class="btn btn-soft btn-md" data-action="open-apps-modal" title="Найти установленные программы и добавить их в библиотеку">
          <span class="mi" aria-hidden="true">${G.apps}</span><span>Приложения</span>
        </button>
        <button type="button" class="btn btn-soft btn-md" data-action="scan" ${state.scanning ? 'disabled' : ''}>
          <span class="mi ${state.scanning ? 'spin' : ''}" aria-hidden="true">${G.refresh}</span>
          <span>${state.scanning ? 'Сканируем' : 'Найти игры'}</span>
        </button>`;
    } else if (state.view === 'catalog') {
      actions.innerHTML = `
        <button type="button" class="btn btn-soft btn-md btn-icon-md" data-action="refresh-all" aria-label="Обновить магазин" title="Обновить магазин">
          <span class="mi" aria-hidden="true">${G.refresh}</span>
        </button>
        <button type="button" class="btn btn-primary btn-md" data-action="open-manual-modal">
          <span class="mi" aria-hidden="true">${G.add}</span><span>Добавить игру</span>
        </button>`;
    } else if (state.view === 'downloads') {
      const hasDone = state.jobs.some((j) => j.status === 'done');
      actions.innerHTML = hasDone
        ? `<button type="button" class="btn btn-soft btn-md" data-action="clear-finished"><span class="mi" aria-hidden="true">${G.trash}</span><span>Очистить завершённые</span></button>`
        : '';
    } else if (state.view === 'profile') {
      actions.innerHTML = `<button type="button" class="btn btn-soft btn-md" data-action="open-apps-modal"><span class="mi" aria-hidden="true">${G.apps}</span><span>Приложения</span></button>`;
    } else {
      actions.innerHTML = '';
    }
  }

  function updateWinGlyph() {
    const glyph = $('#win-max-glyph');
    const btn = glyph?.closest('button');
    if (!glyph || !btn) return;
    glyph.textContent = state.window.maximized ? '\uE923' : '\uE922';
    btn.setAttribute('aria-label', state.window.maximized ? 'Восстановить окно' : 'Развернуть окно');
    btn.title = state.window.maximized ? 'Восстановить' : 'Развернуть';
  }

  // ------------------------------------------------------------------ умный поиск: подсказки в строке поиска
  let sugTimer = null;

  function closeSuggestions() {
    if (sugTimer) { clearTimeout(sugTimer); sugTimer = null; }
    if (!state.sug.open && !state.sug.apps.length) {
      const hiddenBox = $('#search-suggest');
      if (hiddenBox) hiddenBox.hidden = true;
      return;
    }
    state.sug.open = false;
    state.sug.apps = [];
    state.sug.loading = false;
    state.sug.loaded = false;
    state.sug.index = -1;
    const box = $('#search-suggest');
    if (box) {
      box.hidden = true;
      box.innerHTML = '';
      const input = $('#search');
      if (input) input.setAttribute('aria-expanded', 'false');
    }
  }

  function sugTile(game) {
    const theme = gameTheme(game);
    const icon = safeUrl(game.icon || (game.artwork && game.artwork.icon) || '');
    return `<span class="sug-tile" style="--s-from:${theme.from};--s-to:${theme.to}" aria-hidden="true">${icon ? `<img src="${esc(icon)}" alt="" data-fallback="hide" />` : ''}<span class="sug-tile-letter">${esc(Art.monogram(game.title || 'И'))}</span></span>`;
  }

  function renderSuggestBox() {
    const box = $('#search-suggest');
    if (!box) return;
    const q = state.query.trim();
    const searchable = state.view === 'library' || state.view === 'catalog';
    const searchInput = $('#search');
    if (searchInput) searchInput.setAttribute('aria-expanded', String(Boolean(state.sug.open && q && searchable)));
    if (!state.sug.open || !q || !searchable) {
      box.hidden = true;
      return;
    }
    const lib = state.library.filter((e) => matchesQuery(e, q)).slice(0, 4);
    const cat = state.catalog.filter((it) => matchesQuery(it, q)).slice(0, 4);
    const apps = state.sug.apps.slice(0, 4);
    let html = '';
    if (lib.length) {
      html += `<div class="sug-group"><span class="sug-title">Библиотека</span>${lib.map((e) => `
        <button type="button" class="sug-item" role="option" data-action="sug-open" data-key="${esc(e.key)}">
          ${sugTile(e)}
          <span class="sug-text"><span class="sug-name">${esc(e.title)}</span><span class="sug-meta">${esc(e.genre || 'Игра')}${e._running ? '  Сейчас запущена' : (Number(e.playTimeSec) > 0 ? `  ${esc(fmtPlaytime(e.playTimeSec))}` : '')}</span></span>
          <span class="sug-tag">${e._running ? 'Идёт игра' : 'Открыть'}</span>
        </button>`).join('')}</div>`;
    }
    if (cat.length) {
      html += `<div class="sug-group"><span class="sug-title">Магазин</span>${cat.map((it) => {
        const inLib = Boolean(installedEntry(it.key));
        return `
        <button type="button" class="sug-item" role="option" data-action="sug-open" data-key="${esc(it.key)}">
          ${sugTile(it)}
          <span class="sug-text"><span class="sug-name">${esc(it.title)}</span><span class="sug-meta">${esc(it.genre || 'Игра')}${Number(it.rating) > 0 ? `  ★ ${Number(it.rating).toFixed(1)}` : ''}</span></span>
          <span class="sug-tag">${inLib ? 'В библиотеке' : 'В магазине'}</span>
        </button>`;
      }).join('')}</div>`;
    }
    if (q.length >= 2) {
      let body = '';
      if (apps.length) {
        body = apps.map((a) => `
          <div class="sug-item sug-app" role="option">
            <span class="sug-tile sug-tile-app" aria-hidden="true"><span class="mi">${G.apps}</span></span>
            <span class="sug-text"><span class="sug-name">${esc(a.name)}</span><span class="sug-meta">${esc(a.desc || a.dir || 'Программа на компьютере')}</span></span>
            ${a.inLibrary
              ? `<span class="sug-done"><span class="mi" aria-hidden="true">${G.check}</span>В библиотеке</span>`
              : `<button type="button" class="btn btn-primary btn-sm sug-add" data-action="sug-add-app" data-id="${esc(a.id)}" aria-label="Добавить ${esc(a.name)} в библиотеку"><span class="mi" aria-hidden="true">${G.add}</span><span>Добавить</span></button>`}
          </div>`).join('');
      } else if (state.sug.loading) {
        body = `<div class="sug-note"><span class="spinner spinner-sm" aria-hidden="true"></span><span>Ищем среди установленных программ…</span></div>`;
      } else if (state.sug.error) {
        body = '<div class="sug-note">Не удалось проверить установленные программы</div>';
      } else if (state.sug.loaded) {
        body = '<div class="sug-note">Среди установленных программ совпадений нет</div>';
      } else {
        body = '<div class="sug-note">Проверяем установленные программы…</div>';
      }
      html += `<div class="sug-group"><span class="sug-title">Приложения на компьютере</span>${body}</div>`;
    } else if (!lib.length && !cat.length) {
      html += '<div class="sug-note sug-note-solo">Введите хотя бы 2 символа, чтобы поискать ещё и среди установленных программ.</div>';
    }
    html += '<div class="sug-foot"><span><kbd>Enter</kbd> открыть выбранное</span><span><kbd>Esc</kbd> закрыть</span></div>';
    box.innerHTML = html;
    box.hidden = false;
    state.sug.index = -1;
  }

  function requestAppSuggestions(q) {
    const term = q.trim();
    if (sugTimer) { clearTimeout(sugTimer); sugTimer = null; }
    if (term.length < 2) {
      state.sug.apps = [];
      state.sug.loading = false;
      state.sug.loaded = false;
      state.sug.error = '';
      state.sug.seq += 1;
      return;
    }
    const seq = ++state.sug.seq;
    state.sug.loading = true;
    state.sug.loaded = false;
    state.sug.error = '';
    sugTimer = setTimeout(async () => {
      sugTimer = null;
      try {
        const res = await api.call('apps:search', term);
        if (seq !== state.sug.seq) return;
        state.sug.apps = Array.isArray(res && res.apps) ? res.apps : [];
        state.sug.error = '';
      } catch (err) {
        if (seq !== state.sug.seq) return;
        state.sug.apps = [];
        state.sug.error = (err && err.message) || 'Ошибка';
      }
      state.sug.loading = false;
      state.sug.loaded = true;
      if (state.sug.open) renderSuggestBox();
    }, 220);
  }

  function openSuggestionsForCurrentQuery() {
    if (state.view !== 'library' && state.view !== 'catalog') return;
    const q = state.query.trim();
    if (!q) { closeSuggestions(); return; }
    state.sug.open = true;
    state.sug.loaded = state.sug.loaded && state.sug.query === q;
    if (state.sug.query !== q) {
      state.sug.query = q;
      state.sug.loaded = false;
      state.sug.apps = [];
      requestAppSuggestions(q);
    }
    renderSuggestBox();
  }

  function moveSuggestion(delta) {
    const box = $('#search-suggest');
    if (!box || box.hidden) return;
    const items = $$('.sug-item', box).filter((el) => el.matches('button') || el.querySelector('.sug-add'));
    if (!items.length) return;
    let idx = Number.isInteger(state.sug.index) ? state.sug.index : -1;
    idx = (idx + delta + items.length) % items.length;
    state.sug.index = idx;
    items.forEach((el, i) => el.classList.toggle('is-active', i === idx));
    items[idx].scrollIntoView({ block: 'nearest' });
  }

  // ------------------------------------------------------------------ covers / art markup
  function coverMarkup(game, options = {}) {
    const theme = gameTheme(game);
    const icon = safeUrl(game.icon || (game.artwork && game.artwork.icon) || '');
    const photo = safeUrl((game.artwork && game.artwork.cover) || '');
    const title = String(game.title || 'Игра');
    const clean = options.clean === true;
    const sizeClass = options.small ? 'cover cover-sm' : 'cover';
    const showTitle = !clean && options.showTitle !== false && !photo;
    return `
      <div class="${sizeClass} ${clean ? 'cover-clean' : ''}" style="--c-from:${theme.from};--c-to:${theme.to};--c-accent:${theme.accent}">
        ${Art.coverRings()}
        ${photo ? `<img class="cover-photo" src="${esc(photo)}" alt="" loading="lazy" data-fallback="hide" />` : ''}
        ${photo ? '' : `
          <div class="cover-icon ${icon ? '' : 'is-mono'}" data-mono-host>
            ${icon ? `<img src="${esc(icon)}" alt="" loading="lazy" data-fallback="mono" />` : ''}
            <span class="mono" aria-hidden="true">${esc(Art.monogram(title))}</span>
          </div>`}
        <div class="cover-shade" aria-hidden="true"></div>
        ${showTitle ? `<div class="cover-title">${esc(title)}</div>` : ''}
      </div>`;
  }

  /** Единый расчёт прогресса загрузки для магазина, загрузок и карточки игры. */
  function jobStats(job) {
    if (!job) return null;
    const total = Number(job.total) || Number(job.size) || 0;
    const downloaded = Number(job.downloaded) || 0;
    const pct = total > 0
      ? Math.min(100, Math.max(0, Math.round((downloaded / total) * 100)))
      : (['verifying', 'installing', 'done'].includes(job.status) ? 100 : 0);
    const speed = Number(job.speed) || 0;
    const ip = job.installProgress;
    const installPct = ip && ip.total > 0 ? Math.min(100, Math.round((ip.entries / ip.total) * 100)) : 0;
    let label = '';
    if (job.status === 'downloading') label = speed > 0 ? fmtSpeed(speed) : 'Соединение…';
    else if (job.status === 'queued') label = 'В очереди';
    else if (job.status === 'paused') label = 'Пауза';
    else if (job.status === 'verifying') label = 'Проверка файла';
    else if (job.status === 'installing') label = 'Установка';
    else if (job.status === 'error') label = 'Ошибка загрузки';
    return { total, downloaded, pct, speed, label, installPct };
  }

  /** Быстрое действие в магазине: установить, играть, пауза, продолжить, повторить. */
  function quickActionHtml(item, options = {}) {
    const key = item.key;
    const entry = installedEntry(key);
    const job = latestJob(key);
    const active = job && job.status !== 'done';
    const cls = options.cls || 'btn btn-primary btn-md';
    const iconOnly = options.iconOnly === true;
    const label = (icon, text, extra = '') => (iconOnly
      ? `<span class="mi" aria-hidden="true">${icon}</span>`
      : `<span class="mi" aria-hidden="true">${icon}</span><span>${text}</span>${extra}`);

    if (entry) {
      if (options.silentWhenInstalled) return '';
      const running = Boolean(entry._running);
      return running
        ? `<button type="button" class="${cls}" data-action="stop" data-key="${esc(key)}" aria-label="Остановить ${esc(item.title)}">${label(G.stop, 'Остановить')}</button>`
        : `<button type="button" class="${cls}" data-action="play" data-key="${esc(key)}" aria-label="Играть в ${esc(item.title)}">${label(G.play, 'Играть')}</button>`;
    }
    if (active) {
      if (job.status === 'downloading') {
        const st = jobStats(job);
        return `<button type="button" class="${cls} ${options.softWhileBusy ? 'btn-soft' : ''}" data-action="pause" data-key="${esc(key)}" aria-label="Пауза ${esc(item.title)}">${label(G.pause, 'Пауза', iconOnly ? '' : ` ${st.pct}%`)}</button>`;
      }
      if (job.status === 'paused') {
        return `<button type="button" class="${cls}" data-action="resume" data-key="${esc(key)}" aria-label="Продолжить загрузку ${esc(item.title)}">${label(G.play, 'Продолжить')}</button>`;
      }
      if (job.status === 'error') {
        return `<button type="button" class="${cls}" data-action="retry" data-key="${esc(key)}" aria-label="Повторить загрузку ${esc(item.title)}">${label(G.refresh, 'Повторить')}</button>`;
      }
      if (job.status === 'queued') {
        return `<button type="button" class="${cls} btn-soft" data-action="nav" data-view="downloads" aria-label="Очередь загрузок">${label(G.clock, 'В очереди')}</button>`;
      }
      const st = jobStats(job);
      const txt = job.status === 'installing' ? `Установка ${st.installPct}%` : job.status === 'verifying' ? 'Проверка' : 'Загрузка';
      return `<button type="button" class="${cls}" data-action="nav" data-view="downloads" aria-label="${txt}">${label(G.download, txt)}</button>`;
    }
    const sizeText = !iconOnly && item.size ? ` ${fmtBytes(item.size)}` : '';
    return `<button type="button" class="${cls}" data-action="install" data-key="${esc(key)}" aria-label="Установить ${esc(item.title)}">${iconOnly ? `<span class="mi" aria-hidden="true">${G.download}</span>` : `<span class="mi" aria-hidden="true">${G.download}</span><span>Установить</span>${sizeText ? `<span class="quick-size">${esc(sizeText.trim())}</span>` : ''}`}</button>`;
  }

  // ------------------------------------------------------------------ hero
  function renderHero(game, kind) {
    const theme = gameTheme(game);
    const heroImg = safeUrl((game.artwork && (game.artwork.hero || game.artwork.cover)) || '');
    const title = String(game.title || 'Игра');
    const entry = installedEntry(game.key);
    const job = latestJob(game.key);
    const running = Boolean(entry && entry._running);
    const tagline = game.tagline || (game.description ? String(game.description).slice(0, 140) : '');
    const isLibrary = kind === 'library';
    const liveSec = entry ? livePlaySec(entry) : 0;
    const context = isLibrary ? (running ? 'Сейчас в игре' : 'Продолжить игру') : 'Из магазина';

    // Короткая спецификация под заголовком: ярлык и значение, без «пилюль».
    const facts = [];
    if (running) facts.push(['Идёт сейчас', `<span class="hero-live" data-live-key="${esc(game.key)}">${esc(fmtLive(liveSec))}</span>`]);
    if (game.genre) facts.push(['Жанр', esc(game.genre)]);
    if (isLibrary) {
      if (liveSec >= 60) facts.push(['Наиграно', esc(fmtPlaytime(liveSec))]);
      if (entry && entry.favorite) facts.push(['Полка', 'В избранном']);
      if (game.sizeOnDisk) facts.push(['На диске', esc(fmtBytes(game.sizeOnDisk))]);
    } else {
      if (Number(game.rating) > 0) facts.push(['Оценка', `${Number(game.rating).toFixed(1).replace('.', ',')} из 5`]);
      if (game.size) facts.push(['Загрузка', esc(fmtBytes(game.size))]);
      if (game.version) facts.push(['Версия', esc(game.version)]);
    }

    const moreBtn = `<button type="button" class="btn btn-glass btn-lg" data-action="open-game" data-key="${esc(game.key)}" data-kind="${kind}"><span class="mi" aria-hidden="true">${G.info}</span><span>Подробнее</span></button>`;
    let actions = '';
    let progress = '';
    if (isLibrary) {
      actions = running
        ? `<button type="button" class="btn btn-primary btn-lg" data-action="stop" data-key="${esc(game.key)}"><span class="mi" aria-hidden="true">${G.stop}</span><span>Остановить</span></button>${moreBtn}`
        : `<button type="button" class="btn btn-primary btn-lg" data-action="play" data-key="${esc(game.key)}"><span class="mi" aria-hidden="true">${G.play}</span><span>Играть</span></button>${moreBtn}`;
    } else {
      const active = job && job.status !== 'done';
      if (active) {
        const st = jobStats(job);
        const barCls = job.status === 'error' ? 'progress-bar is-error' : job.status === 'paused' ? 'progress-bar is-paused' : 'progress-bar';
        const line = job.status === 'downloading'
          ? `${fmtBytes(st.downloaded)} из ${fmtBytes(st.total)}${st.speed ? `, ${fmtSpeed(st.speed)}` : ''}`
          : job.status === 'paused' ? `Пауза, ${fmtBytes(st.downloaded)} из ${fmtBytes(st.total)}`
          : job.status === 'queued' ? 'Ожидает очереди'
          : job.status === 'verifying' ? 'Проверка файла'
          : job.status === 'installing' ? `Установка, ${st.installPct}%`
          : (job.error || 'Ошибка загрузки');
        progress = `
          <div class="hero-progress">
            <div class="progress" role="progressbar" aria-label="Загрузка ${esc(title)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${st.pct}"><div class="${barCls}" style="width:${st.pct}%"></div></div>
            <div class="hero-progress-meta"><span>${esc(line)}</span><span>${job.status === 'error' ? '' : `${st.pct}%`}</span></div>
          </div>`;
      }
      actions = `${quickActionHtml(game, { cls: 'btn btn-primary btn-lg' })}${moreBtn}`;
    }

    return `
      <section class="hero" style="--art-a:${theme.from};--art-b:${theme.to};--art-c:${theme.accent}" aria-label="${esc(title)}">
        <div class="hero-copy">
          <p class="hero-context"><span class="hero-indicator" aria-hidden="true"></span>${esc(context)}</p>
          <h2 class="hero-title">${esc(title)}</h2>
          ${tagline ? `<p class="hero-sub">${esc(tagline)}</p>` : ''}
          ${facts.length ? `<dl class="hero-facts">${facts.slice(0, 3).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>` : ''}
          ${progress}
          <div class="hero-actions">${actions}</div>
        </div>
        <div class="hero-art">
          <div class="hero-art-fallback">${coverMarkup(game, { clean: true })}</div>
          ${heroImg ? `<img class="hero-photo" src="${esc(heroImg)}" alt="" data-fallback="hide" />` : ''}
        </div>
      </section>`;
  }

  // ------------------------------------------------------------------ empty states
  function emptyState(kind) {
    const cfg = {
      library: {
        title: 'В библиотеке пока пусто',
        text: 'Установите игру из магазина или найдите уже установленные на компьютере.',
        actions: `<button type="button" class="btn btn-primary btn-lg" data-action="nav" data-view="catalog"><span class="mi" aria-hidden="true">${G.star}</span><span>Открыть магазин</span></button>
          <button type="button" class="btn btn-soft btn-lg" data-action="scan"><span class="mi" aria-hidden="true">${G.search}</span><span>Найти игры</span></button>
          <button type="button" class="btn btn-soft btn-lg" data-action="open-apps-modal"><span class="mi" aria-hidden="true">${G.apps}</span><span>Найти приложения</span></button>`,
      },
      catalog: {
        title: 'Ничего не найдено',
        text: 'Измените запрос или выберите другой источник либо жанр.',
        actions: `<button type="button" class="btn btn-soft btn-lg" data-action="reset-catalog-filters"><span class="mi" aria-hidden="true">${G.refresh}</span><span>Сбросить фильтры</span></button>`,
      },
      downloads: {
        title: 'Активных загрузок нет',
        text: 'Выберите игру в магазине и нажмите «Установить». Загрузку можно поставить на паузу и продолжить с того же места.',
        actions: `<button type="button" class="btn btn-primary btn-lg" data-action="nav" data-view="catalog"><span class="mi" aria-hidden="true">${G.star}</span><span>Открыть магазин</span></button>`,
      },
      search: {
        title: 'Ничего не найдено',
        text: 'В библиотеке нет игр по этому запросу. Измените запрос или очистите поиск.',
        actions: `<button type="button" class="btn btn-soft btn-lg" data-action="clear-search"><span class="mi" aria-hidden="true">${G.close}</span><span>Очистить поиск</span></button>`,
      },
    }[kind];
    return `
      <section class="empty">
        <div class="empty-art-wrap">${Art.emptyArt(kind === 'library' ? 'library' : kind === 'downloads' ? 'downloads' : kind === 'search' ? 'search' : 'library')}</div>
        <h2 class="empty-title">${esc(cfg.title)}</h2>
        <p class="empty-text">${esc(cfg.text)}</p>
        <div class="empty-actions">${cfg.actions}</div>
      </section>`;
  }

  // ------------------------------------------------------------------ library view
  function matchesQuery(game, q) {
    if (!q) return true;
    const hay = [game.title, game.genre, game.publisher, game.tagline, game.description, ...(Array.isArray(game.tags) ? game.tags : [])]
      .join(' ').toLowerCase();
    return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
  }

  const LIB_SORTS = [
    { id: 'recent', label: 'Недавние' },
    { id: 'name', label: 'По названию' },
    { id: 'time', label: 'По времени в игре' },
    { id: 'size', label: 'По размеру' },
  ];

  function sortLibrary(entries) {
    const list = [...entries];
    const byRecent = (a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) || (b.installedAt || 0) - (a.installedAt || 0);
    if (state.libSort === 'name') return list.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'ru'));
    if (state.libSort === 'time') return list.sort((a, b) => livePlaySec(b) - livePlaySec(a) || byRecent(a, b));
    if (state.libSort === 'size') return list.sort((a, b) => (Number(b.sizeOnDisk) || 0) - (Number(a.sizeOnDisk) || 0) || byRecent(a, b));
    return list.sort(byRecent);
  }

  function renderLibrary() {
    if (!state.library.length) return emptyState('library');
    const entries = state.library;
    const byRecent = (a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) || (b.installedAt || 0) - (a.installedAt || 0);
    // В герое: запущенная игра, иначе самая свежая или избранная.
    const heroEntry = [...entries].sort((a, b) => Number(Boolean(b._running)) - Number(Boolean(a._running)) || byRecent(a, b))[0];
    const q = state.query.trim();
    const favorites = entries.filter((e) => e.favorite).length;
    const playing = entries.filter((e) => e._running).length;
    if (state.libFilter === 'fav' && !favorites) state.libFilter = 'all';
    if (state.libFilter === 'playing' && !playing) state.libFilter = 'all';
    const visible = sortLibrary(entries.filter((e) => {
      if (state.libFilter === 'fav' && !e.favorite) return false;
      if (state.libFilter === 'playing' && !e._running) return false;
      return matchesQuery(e, q);
    }));

    const filterChip = (id, label, count) => `<button type="button" class="chip chip-sm ${state.libFilter === id ? 'is-active' : ''}" data-action="lib-filter" data-filter="${id}" aria-pressed="${state.libFilter === id}">${esc(label)}${count ? ` <span class="chip-count">${count}</span>` : ''}</button>`;

    let grid = '';
    if (visible.length) {
      grid = `<div class="grid">${visible.map(libraryCard).join('')}</div>`;
    } else if (q) {
      grid = emptyState('search');
    } else if (state.libFilter === 'fav') {
      grid = `<div class="inline-empty"><p>В избранном пока пусто. Нажмите на звёздочку на обложке игры, чтобы добавить её сюда.</p></div>`;
    } else {
      grid = `<div class="inline-empty"><p>Сейчас нет запущенных игр.</p></div>`;
    }

    return `
      ${renderHero(heroEntry, 'library')}
      <section class="section" aria-label="Мои игры">
        <div class="section-head section-head-lib">
          <div class="section-heading">
            <h2 class="section-title">Мои игры</h2>
            <p class="section-sub">${state.library.length} ${plural(state.library.length, ['игра', 'игры', 'игр'])} в библиотеке${favorites ? `, ${favorites} в избранном` : ''}</p>
          </div>
          <div class="lib-controls">
            <div class="chip-row" role="group" aria-label="Фильтр библиотеки">
              ${filterChip('all', 'Все', entries.length)}
              ${filterChip('fav', 'Избранное', favorites)}
              ${filterChip('playing', 'Запущенные', playing)}
            </div>
            <div class="chip-row lib-sort" role="group" aria-label="Сортировка библиотеки">
              ${LIB_SORTS.map((s) => `<button type="button" class="chip chip-sm ${state.libSort === s.id ? 'is-active' : ''}" data-action="lib-sort" data-sort="${s.id}" aria-pressed="${state.libSort === s.id}">${esc(s.label)}</button>`).join('')}
            </div>
          </div>
        </div>
        ${grid}
      </section>`;
  }

  function libraryCard(entry) {
    const running = Boolean(entry._running);
    const fav = Boolean(entry.favorite);
    const key = esc(entry.key);
    const title = esc(entry.title);
    const playSec = livePlaySec(entry);
    let sub = '';
    if (running) sub = `<span class="card-sub card-sub-live"><span class="live-dot" aria-hidden="true"></span><span>В игре</span><span data-live-key="${key}">${esc(fmtLive(playSec))}</span></span>`;
    else if (playSec >= 60) sub = `<span class="card-sub">${esc(fmtPlaytime(playSec))}</span>`;
    else sub = `<span class="card-sub">${esc(entry.genre || 'Игра')}</span>`;
    return `
      <article class="game-card ${running ? 'is-running' : ''}" data-game-key="${key}">
        <div class="cover-wrap">
          <button type="button" class="cover-btn" data-action="open-game" data-key="${key}" aria-label="${title}">
            ${coverMarkup(entry, { clean: true })}
          </button>
          <button type="button" class="card-fav ${fav ? 'is-fav' : ''}" data-action="toggle-favorite" data-key="${key}" aria-pressed="${fav}" aria-label="${fav ? `Убрать ${title} из избранного` : `Добавить ${title} в избранное`}" title="${fav ? 'Убрать из избранного' : 'В избранное'}">
            <span class="mi" aria-hidden="true">${fav ? G.star : G.starOutline}</span>
          </button>
          ${running
            ? `<button type="button" class="card-play is-stop" data-action="stop" data-key="${key}" aria-label="Остановить ${title}" title="Остановить игру"><span class="mi" aria-hidden="true">${G.stop}</span></button>`
            : `<button type="button" class="card-play" data-action="play" data-key="${key}" aria-label="Играть в ${title}" title="Играть"><span class="mi" aria-hidden="true">${G.play}</span></button>`}
        </div>
        <button type="button" class="card-info" data-action="open-game" data-key="${key}">
          <span class="card-title">${title}</span>
          ${sub}
        </button>
      </article>`;
  }

  // ------------------------------------------------------------------ store view
  function recommendScore(item, libraryGenres) {
    const entry = installedEntry(item.key);
    const job = latestJob(item.key);
    const active = job && job.status !== 'done';
    let score = Number(item.rating) || 0;
    if (entry) score -= 100;
    else if (active && job.status !== 'error') score -= 40;
    if (libraryGenres.has(String(item.genre || ''))) score += 2.5;
    if (Number(item.rating) >= 4.7) score += 1;
    return score;
  }

  function recommendReason(item, libraryGenres) {
    if (libraryGenres.has(String(item.genre || ''))) return 'Похоже на ваши игры';
    if (Number(item.rating) >= 4.7) return 'Выбор игроков';
    return 'Стоит попробовать';
  }

  function recCard(item, libraryGenres) {
    const title = esc(item.title);
    const key = esc(item.key);
    const job = latestJob(item.key);
    const active = job && job.status !== 'done';
    let progress = '';
    if (active) {
      const st = jobStats(job);
      const barCls = job.status === 'error' ? 'progress-bar is-error' : job.status === 'paused' ? 'progress-bar is-paused' : job.status === 'downloading' ? 'progress-bar is-animated' : 'progress-bar';
      const line = job.status === 'downloading'
        ? `${st.pct}%, ${fmtBytes(st.downloaded)} из ${fmtBytes(st.total)}${st.speed ? `, ${fmtSpeed(st.speed)}` : ''}`
        : job.status === 'paused' ? `Пауза, ${st.pct}%, ${fmtBytes(st.downloaded)} из ${fmtBytes(st.total)}`
        : job.status === 'queued' ? 'Ожидает очереди'
        : job.status === 'verifying' ? 'Проверка файла'
        : job.status === 'installing' ? `Установка, ${st.installPct}%`
        : (job.error || 'Ошибка загрузки');
      progress = `
        <div class="rec-progress">
          <div class="progress" role="progressbar" aria-label="Загрузка ${title}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${st.pct}"><div class="${barCls}" style="width:${st.pct}%"></div></div>
          <span class="rec-progress-text">${esc(line)}</span>
        </div>`;
    }
    return `
      <article class="rec-card">
        <button type="button" class="rec-cover" data-action="open-game" data-key="${key}" aria-label="${title}">
          ${coverMarkup(item, { small: true, clean: true })}
        </button>
        <div class="rec-main">
          <span class="rec-reason">${esc(recommendReason(item, libraryGenres))}</span>
          <button type="button" class="rec-title-btn" data-action="open-game" data-key="${key}"><span class="rec-title">${title}</span></button>
          <span class="rec-meta">
            <span>${esc(item.genre || 'Игра')}</span>
            ${Number(item.rating) > 0 ? `<span>${Number(item.rating).toFixed(1).replace('.', ',')} из 5</span>` : ''}
            ${item.size ? `<span>${esc(fmtBytes(item.size))}</span>` : ''}
          </span>
          ${progress}
        </div>
        <div class="rec-action">
          ${quickActionHtml(item, { cls: 'btn btn-primary btn-md rec-cta' })}
        </div>
      </article>`;
  }

  function renderCatalog() {
    const q = state.query.trim();
    const sourcesWithItems = state.sources.filter((s) => s.count > 0);
    const genres = [...new Set(state.catalog.map((it) => String(it.genre || 'Игра')))].sort((a, b) => a.localeCompare(b, 'ru'));
    const gamepadCount = state.catalog.filter((it) => it.gamepad).length;
    if (state.catalogSource !== 'all' && !state.sources.some((s) => s.id === state.catalogSource)) state.catalogSource = 'all';
    if (state.catalogGenre !== 'all' && !genres.includes(state.catalogGenre)) state.catalogGenre = 'all';
    if (state.catalogGamepad !== 'all' && !gamepadCount) state.catalogGamepad = 'all';

    const filtered = state.catalog.filter((it) => {
      if (state.catalogSource !== 'all' && it.sourceId !== state.catalogSource) return false;
      if (state.catalogGenre !== 'all' && (it.genre || 'Игра') !== state.catalogGenre) return false;
      if (state.catalogGamepad === 'true' && !it.gamepad) return false;
      return matchesQuery(it, q);
    });

    const sourceChips = [
      `<button type="button" class="chip ${state.catalogSource === 'all' ? 'is-active' : ''}" data-action="catalog-source" data-source="all" aria-pressed="${state.catalogSource === 'all'}">Все игры <span class="chip-count">${state.catalog.length}</span></button>`,
      ...sourcesWithItems.map((s) => `<button type="button" class="chip ${state.catalogSource === s.id ? 'is-active' : ''}" data-action="catalog-source" data-source="${esc(s.id)}" aria-pressed="${state.catalogSource === s.id}">${esc(s.name)} <span class="chip-count">${s.count}</span></button>`),
    ].join('');

    const genreChips = genres.length > 1
      ? `<div class="chip-row chip-row-genres" role="group" aria-label="Жанр">
          <button type="button" class="chip chip-sm ${state.catalogGenre === 'all' ? 'is-active' : ''}" data-action="catalog-genre" data-genre="all" aria-pressed="${state.catalogGenre === 'all'}">Все жанры</button>
          ${genres.map((g) => `<button type="button" class="chip chip-sm ${state.catalogGenre === g ? 'is-active' : ''}" data-action="catalog-genre" data-genre="${esc(g)}" aria-pressed="${state.catalogGenre === g}">${esc(g)}</button>`).join('')}
        </div>`
      : '';

    const gamepadChips = gamepadCount > 0
      ? `<div class="chip-row chip-row-gamepad" role="group" aria-label="Поддержка геймпада">
          <button type="button" class="chip chip-sm ${state.catalogGamepad === 'all' ? 'is-active' : ''}" data-action="catalog-gamepad" data-gamepad="all" aria-pressed="${state.catalogGamepad === 'all'}">Все игры</button>
          <button type="button" class="chip chip-sm ${state.catalogGamepad === 'true' ? 'is-active' : ''}" data-action="catalog-gamepad" data-gamepad="true" aria-pressed="${state.catalogGamepad === 'true'}">С геймпадом <span class="chip-count">${gamepadCount}</span></button>
        </div>`
      : '';

    const errors = state.sources.filter((s) => s.error).map((s) => `
      <div class="notice notice-warn" role="status">
        <span class="mi" aria-hidden="true">${G.warning}</span>
        <span>Источник «${esc(s.name)}» недоступен: ${esc(s.error)}</span>
        <button type="button" class="btn btn-glass btn-sm" data-action="refresh-source" data-source="${esc(s.id)}"><span class="mi" aria-hidden="true">${G.refresh}</span><span>Повторить</span></button>
      </div>`).join('');

    let content = '';
    if (filtered.length) {
      const libraryGenres = new Set(state.library.map((e) => String(e.genre || '')).filter(Boolean));
      const candidates = filtered.filter((it) => !installedEntry(it.key));
      const pool = candidates.length ? candidates : filtered;
      const ranked = [...pool].sort((a, b) => recommendScore(b, libraryGenres) - recommendScore(a, libraryGenres));
      const heroItem = ranked[0];
      const recs = candidates.filter((it) => it.key !== heroItem.key).slice(0, 3);
      content = `
        ${renderHero(heroItem, 'catalog')}
        ${recs.length ? `
        <section class="section" aria-label="Рекомендации">
          <div class="section-head">
            <div class="section-heading">
              <h2 class="section-title">Рекомендации</h2>
              <p class="section-sub">По оценкам игроков и жанрам вашей библиотеки</p>
            </div>
          </div>
          <div class="rec-grid">${recs.map((it) => recCard(it, libraryGenres)).join('')}</div>
        </section>` : ''}
        <section class="section" aria-label="Все игры магазина">
          <div class="section-head">
            <div class="section-heading">
              <h2 class="section-title">Все игры</h2>
              <p class="section-sub">${filtered.length} ${plural(filtered.length, ['игра', 'игры', 'игр'])}${q ? ` по запросу «${esc(q)}»` : ''}</p>
            </div>
          </div>
          <div class="grid">${filtered.map(catalogCard).join('')}</div>
        </section>`;
    } else {
      content = emptyState('catalog');
    }

    return `
      <section class="catalog-top" aria-label="Фильтры магазина">
        <div class="bar-row">
          <div class="chip-row" role="group" aria-label="Подборка">${sourceChips}</div>
        </div>
        ${genreChips}
        ${gamepadChips}
        ${errors}
      </section>
      ${content}`;
  }

  function catalogCard(item) {
    const title = esc(item.title);
    const key = esc(item.key);
    const entry = installedEntry(item.key);
    const job = latestJob(item.key);
    const active = job && job.status !== 'done';
    let ctaIcon = G.download;
    let ctaAction = 'install';
    let ctaLabel = `Установить ${item.title}`;
    let ctaClass = '';
    let sub = item.genre || '';
    if (item.gamepad) sub = sub ? `${sub} · геймпад` : 'Геймпад';
    let progressHtml = '';
    if (entry) {
      ctaIcon = G.play;
      ctaAction = 'play';
      ctaLabel = `Играть в ${item.title}`;
      ctaClass = 'is-done';
    } else if (active) {
      const st = jobStats(job);
      const barCls = job.status === 'error' ? 'progress-bar is-error' : job.status === 'paused' ? 'progress-bar is-paused' : 'progress-bar';
      progressHtml = `<span class="card-progress" aria-hidden="true"><span class="progress"><span class="${barCls}" style="width:${st.pct}%"></span></span></span>`;
      if (job.status === 'downloading') {
        ctaIcon = G.pause; ctaAction = 'pause'; ctaClass = 'is-active'; ctaLabel = `Пауза ${item.title}`;
        sub = `${st.pct}%, ${fmtBytes(st.downloaded)} из ${fmtBytes(st.total)}${st.speed ? `, ${fmtSpeed(st.speed)}` : ''}`;
      } else if (job.status === 'paused') {
        ctaIcon = G.play; ctaAction = 'resume'; ctaClass = 'is-paused'; ctaLabel = `Продолжить загрузку ${item.title}`;
        sub = `Пауза, ${st.pct}%, ${fmtBytes(st.downloaded)} из ${fmtBytes(st.total)}`;
      } else if (job.status === 'error') {
        ctaIcon = G.refresh; ctaAction = 'retry'; ctaClass = 'is-error'; ctaLabel = `Повторить загрузку ${item.title}`;
        sub = 'Ошибка загрузки';
      } else if (job.status === 'queued') {
        ctaIcon = G.clock; ctaAction = 'pause'; ctaLabel = `Отложить ${item.title}`;
        sub = 'В очереди';
      } else if (job.status === 'verifying') {
        ctaIcon = G.download; ctaAction = 'nav-downloads'; ctaLabel = `Проверка файла ${item.title}`;
        sub = 'Проверка файла';
      } else {
        ctaIcon = G.download; ctaAction = 'nav-downloads'; ctaLabel = `Установка ${item.title}`;
        sub = `Установка, ${st.installPct}%`;
      }
    }
    const ctaAttrs = ctaAction === 'nav-downloads'
      ? 'data-action="nav" data-view="downloads"'
      : `data-action="${ctaAction}" data-key="${key}"`;
    return `
      <article class="game-card">
        <div class="cover-wrap">
          <button type="button" class="cover-btn" data-action="open-game" data-key="${key}" aria-label="${title}">
            ${coverMarkup(item, { clean: true })}
          </button>
          <button type="button" class="card-cta ${ctaClass}" ${ctaAttrs} aria-label="${esc(ctaLabel)}">
            <span class="mi" aria-hidden="true">${ctaIcon}</span>
          </button>
        </div>
        <button type="button" class="card-info" data-action="open-game" data-key="${key}">
          <span class="card-title">${title}</span>
          ${progressHtml}
          ${sub ? `<span class="card-sub">${esc(sub)}</span>` : ''}
        </button>
      </article>`;
  }

  // ------------------------------------------------------------------ downloads view
  const JOB_STATUS_TEXT = {
    queued: 'В очереди',
    downloading: 'Загрузка',
    verifying: 'Проверка SHA-256',
    installing: 'Установка',
    paused: 'Пауза',
    error: 'Ошибка',
    done: 'Готово',
  };

  function jobStatusPill(job) {
    const tone = job.status === 'error' ? 'error' : job.status === 'paused' ? 'paused' : job.status === 'done' ? 'installed' : 'busy';
    return statusPill(tone, JOB_STATUS_TEXT[job.status] || job.status);
  }

  function renderDownloads() {
    const active = state.jobs.filter((j) => j.status !== 'done');
    const done = state.jobs.filter((j) => j.status === 'done');
    let html = '';
    if (!state.jobs.length) {
      html += emptyState('downloads');
    } else {
      if (!active.length) {
        html += `<section class="empty empty-compact"><div class="empty-art-wrap">${Art.emptyArt('downloads')}</div><h2 class="empty-title">Активных загрузок нет</h2><p class="empty-text">Все игры загружены. Выберите новую игру в магазине.</p><div class="empty-actions"><button type="button" class="btn btn-primary btn-lg" data-action="nav" data-view="catalog"><span class="mi" aria-hidden="true">${G.star}</span><span>Открыть магазин</span></button></div></section>`;
      } else {
        html += `
          <section class="section" aria-label="Активные загрузки">
            <div class="section-head">
              <div class="section-heading">
                <h2 class="section-title">Активные</h2>
                <p class="section-sub">Одновременно скачивается до ${state.settings.maxConcurrent} ${plural(state.settings.maxConcurrent, ['игры', 'игр', 'игр'])}</p>
              </div>
            </div>
            <div class="dl-list">${active.map(downloadRow).join('')}</div>
          </section>`;
      }
      if (done.length) {
        html += `
          <section class="section" aria-label="Завершённые загрузки">
            <div class="section-head">
              <div class="section-heading">
                <h2 class="section-title section-title-sm">Завершённые</h2>
                <p class="section-sub">${done.length} ${plural(done.length, ['игра', 'игры', 'игр'])} готовы к запуску</p>
              </div>
              <button type="button" class="btn btn-soft btn-sm" data-action="clear-finished"><span class="mi" aria-hidden="true">${G.trash}</span><span>Очистить список</span></button>
            </div>
            <div class="dl-list dl-list-done">${done.map(doneRow).join('')}</div>
          </section>`;
      }
    }
    return html;
  }

  function jobGame(job) {
    return catalogItem(job.key) || installedEntry(job.key) || { key: job.key, title: job.title, genre: 'Игра', version: job.version };
  }

  function downloadRow(job) {
    const game = jobGame(job);
    const total = Number(job.total) || Number(job.size) || 0;
    const downloaded = Number(job.downloaded) || 0;
    const pct = total > 0 ? Math.min(100, Math.max(0, Math.round((downloaded / total) * 100))) : (job.status === 'verifying' || job.status === 'installing' ? 100 : 0);
    const speed = Number(job.speed) || 0;
    let line = '';
    let statsLeft = '';
    let statsRight = '';
    if (job.status === 'downloading') {
      line = total ? `${fmtBytes(downloaded)} из ${fmtBytes(total)}` : fmtBytes(downloaded);
      statsRight = speed > 0 ? `${fmtSpeed(speed)}${total > downloaded ? `, осталось ~ ${fmtDuration((total - downloaded) / speed)}` : ''}` : 'Соединение';
    } else if (job.status === 'queued') {
      line = 'Ожидает свободного слота загрузки';
      statsRight = total ? fmtBytes(total) : '';
    } else if (job.status === 'paused') {
      line = `Приостановлено, ${total ? `${fmtBytes(downloaded)} из ${fmtBytes(total)}` : fmtBytes(downloaded)}`;
      statsRight = total && downloaded ? `Готово ${Math.min(100, Math.round((downloaded / total) * 100))}%` : '';
    } else if (job.status === 'verifying') {
      line = 'Проверяем контрольную сумму SHA-256';
    } else if (job.status === 'installing') {
      const ip = job.installProgress;
      const isZip = ip && ip.total > 0 && ip.total > 1;
      line = isZip ? 'Распаковываем архив' : 'Распаковываем архив и ищем исполняемый файл';
      statsLeft = isZip ? `${ip.entries} из ${ip.total} файлов` : '';
    } else if (job.status === 'error') {
      line = job.error || 'Не удалось загрузить игру';
    }

    let actionBtns = '';
    if (job.status === 'downloading') {
      actionBtns = `<button type="button" class="btn btn-soft btn-sm" data-action="pause" data-key="${esc(job.key)}"><span class="mi" aria-hidden="true">${G.pause}</span><span>Пауза</span></button>`;
    } else if (job.status === 'paused' || job.status === 'error') {
      actionBtns = `<button type="button" class="btn btn-primary btn-sm" data-action="${job.status === 'error' ? 'retry' : 'resume'}" data-key="${esc(job.key)}"><span class="mi" aria-hidden="true">${job.status === 'error' ? G.refresh : G.play}</span><span>${job.status === 'error' ? 'Повторить' : 'Продолжить'}</span></button>`;
    } else if (job.status === 'queued') {
      actionBtns = `<button type="button" class="btn btn-soft btn-sm" data-action="pause" data-key="${esc(job.key)}"><span class="mi" aria-hidden="true">${G.pause}</span><span>Отложить</span></button>`;
    }
    if (job.status !== 'done') {
      actionBtns += `<button type="button" class="btn btn-ghost-danger btn-sm" data-action="cancel" data-key="${esc(job.key)}"><span class="mi" aria-hidden="true">${G.close}</span><span>Отмена</span></button>`;
    }

    const barClass = job.status === 'error' ? 'progress-bar is-error' : job.status === 'paused' ? 'progress-bar is-paused' : 'progress-bar';
    return `
      <article class="dl-card dl-card-${esc(job.status)}">
        <div class="dl-cover">${coverMarkup(game, { small: true, clean: true })}</div>
        <div class="dl-main">
          <div class="dl-head">
            <div class="dl-title-wrap">
              <h3 class="dl-title">${esc(job.title)}</h3>
              <span class="dl-sub">${esc(job.version ? `Версия ${job.version}` : '')}</span>
            </div>
            ${jobStatusPill(job)}
          </div>
          <div class="dl-line ${job.status === 'error' ? 'is-error' : ''}">${esc(line)}</div>
          <div class="progress" role="progressbar" aria-label="Загрузка ${esc(job.title)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><div class="${barClass}" style="width:${pct}%"></div></div>
          <div class="dl-stats"><span>${esc(statsLeft)}</span><span>${esc(statsRight)}</span></div>
        </div>
        <div class="dl-side">
          ${job.status === 'error' ? '' : `<span class="dl-pct ${job.status === 'queued' ? 'is-muted' : ''}" aria-hidden="true">${pct}<small>%</small></span>`}
          <div class="dl-actions">${actionBtns}</div>
        </div>
      </article>`;
  }

  function doneRow(job) {
    const game = jobGame(job);
    const entry = installedEntry(job.key);
    const installedMeta = [job.installedAt ? `Установлена ${fmtDate(job.installedAt)}` : 'Установлена', job.total ? fmtBytes(job.total) : ''].filter(Boolean).join(', ');
    return `
      <article class="dl-card dl-card-done">
        <div class="dl-cover">${coverMarkup(game, { small: true, clean: true })}</div>
        <div class="dl-main">
          <div class="dl-head">
            <div class="dl-title-wrap">
              <h3 class="dl-title">${esc(job.title)}</h3>
              <span class="dl-sub">${esc(installedMeta)}</span>
            </div>
            ${statusPill('installed', 'Готово')}
          </div>
          <div class="dl-line">Игра добавлена в библиотеку</div>
        </div>
        <div class="dl-side dl-side-done">
          <span class="dl-done-mark mi" aria-hidden="true">${G.check}</span>
          <div class="dl-actions">
            ${entry ? `<button type="button" class="btn btn-primary btn-sm" data-action="play" data-key="${esc(job.key)}"><span class="mi" aria-hidden="true">${G.play}</span><span>Играть</span></button>` : ''}
            <button type="button" class="btn btn-soft btn-sm" data-action="nav" data-view="library"><span class="mi" aria-hidden="true">${G.folder}</span><span>В библиотеку</span></button>
          </div>
        </div>
      </article>`;
  }

  // ------------------------------------------------------------------ profile view
  const FRIEND_SUGGESTIONS = ['NeonFox', 'Mira_Play', 'KosmoKot', 'PixelDiver', 'Vega_Rus', 'Lumen_88'];

  function renderProfile() {
    const p = state.profile || {};
    const friends = Array.isArray(p.friends) ? p.friends : [];
    const st = profileStats();
    const totalSize = state.library.reduce((sum, e) => sum + (Number(e.sizeOnDisk) || 0), 0);
    const online = friends.filter((f) => friendTone(f.status) !== 'offline').length;
    const draft = state.profileDraft || {};
    const nameVal = draft.name !== undefined ? draft.name : (p.name || '');
    const statusVal = draft.status !== undefined ? draft.status : (p.status || '');
    const pAccent = hexOr(p.accent, '#E2602C');
    const avatarIndex = clampNum(p.avatar, 0, AVATARS.length - 1);
    const initial = avatarLetter(p.name);
    const suggestions = FRIEND_SUGGESTIONS
      .filter((n) => !friends.some((f) => f.name.toLowerCase() === n.toLowerCase()) && n.toLowerCase() !== String(p.name || '').toLowerCase())
      .slice(0, 4);
    const top = st.top;
    const maxTop = top.length ? Math.max(1, top[0].sec) : 1;

    const topHtml = top.length
      ? `<ol class="top-list">${top.map(({ entry, sec }) => {
        const pct = Math.max(5, Math.round((sec / maxTop) * 100));
        const key = esc(entry.key);
        const time = entry._running
          ? `<span data-live-key="${key}">${esc(fmtLive(sec))}</span>`
          : esc(fmtPlaytime(sec));
        return `
          <li class="top-item">
            <button type="button" class="top-cover" data-action="open-game" data-key="${key}" aria-label="${esc(entry.title)}">${coverMarkup(entry, { small: true, clean: true })}</button>
            <span class="top-main">
              <button type="button" class="top-name" data-action="open-game" data-key="${key}">${esc(entry.title)}</button>
              <span class="top-bar" aria-hidden="true"><span class="top-bar-fill" style="width:${pct}%"></span></span>
            </span>
            <span class="top-time">${time}</span>
          </li>`;
      }).join('')}</ol>`
      : '<div class="inline-empty"><p>Статистика появится, когда вы впервые запустите игру из лаунчера.</p></div>';

    const friendsHtml = friends.length
      ? `<div class="friends-list">${friends.map((f) => {
        const tone = friendTone(f.status);
        return `
          <article class="friend-card">
            <span class="avatar" style="${avatarVars(f.avatar)}" aria-hidden="true">${esc(avatarLetter(f.name))}</span>
            <div class="friend-info">
              <span class="friend-name">${esc(f.name)}</span>
              <span class="friend-status"><span class="status-dot status-${tone}" aria-hidden="true"></span>${esc(f.status)}</span>
              <span class="friend-since">В друзьях с ${esc(fmtDate(f.since) || 'сегодня')}</span>
            </div>
            <button type="button" class="icon-btn friend-remove" data-action="remove-friend" data-id="${esc(f.id)}" aria-label="Удалить ${esc(f.name)} из друзей" title="Удалить из друзей"><span class="mi" aria-hidden="true">${G.trash}</span></button>
          </article>`;
      }).join('')}</div>`
      : '<div class="inline-empty friend-empty"><p>Пока нет друзей. Введите ник в поле выше или выберите кого-то из списка «Возможно, вы знакомы».</p></div>';

    return `
      <section class="profile-hero" style="--p-accent:${pAccent}" aria-label="Профиль игрока">
        <div class="profile-id">
          <span class="avatar avatar-xl" style="${avatarVars(p.avatar)}" aria-hidden="true">${esc(initial)}</span>
          <div class="profile-hero-text">
            <h2 class="profile-hero-name">${esc(p.name || 'Игрок')}</h2>
            <p class="profile-hero-status">${esc(p.status || 'Статус не указан')}</p>
            <p class="profile-meta">
              <span>${state.library.length} ${plural(state.library.length, ['игра', 'игры', 'игр'])} в библиотеке</span>
              <span>${esc(fmtBytes(totalSize))} на диске</span>
              <span>${friends.length} ${plural(friends.length, ['друг', 'друга', 'друзей'])}${online ? `, ${online} в сети` : ''}</span>
            </p>
          </div>
        </div>
        <div class="profile-hero-side">
          <span class="profile-big-label">Всего в играх</span>
          <span class="profile-big" data-live-hours>${esc(fmtHours(st.totalSec))}</span>
          <span class="profile-big-sub" data-live-total>${esc(fmtLive(st.totalSec))}</span>
        </div>
      </section>

      <div class="profile-grid">
        <section class="panel" aria-labelledby="prof-look">
          <div class="panel-head"><span class="panel-icon mi" aria-hidden="true">${G.edit}</span><div><h2 class="panel-title" id="prof-look">Внешний вид профиля</h2><p class="panel-sub">Имя, статус, аватар и цвет</p></div></div>
          <form id="form-profile" class="form profile-form" novalidate>
            <div class="form-grid">
              <label class="field">
                <span class="field-label">Имя в профиле</span>
                <input class="input" type="text" name="name" maxlength="24" value="${esc(nameVal)}" placeholder="Игрок" autocomplete="off" spellcheck="false" />
              </label>
              <label class="field">
                <span class="field-label">Статус</span>
                <input class="input" type="text" name="status" maxlength="70" value="${esc(statusVal)}" placeholder="Играю по вечерам" autocomplete="off" />
              </label>
            </div>
            <div class="setting-block">
              <div class="setting-text"><span class="setting-name">Аватар</span><span class="setting-desc">Оттенок плашки и первая буква имени</span></div>
              <div class="avatar-picker" role="group" aria-label="Стиль аватара">
                ${AVATARS.map((a, i) => `<button type="button" class="avatar-choice ${avatarIndex === i ? 'is-active' : ''}" style="${avatarVars(i)}" data-action="set-avatar" data-value="${i}" aria-pressed="${avatarIndex === i}" aria-label="Аватар ${esc(a.name)}" title="${esc(a.name)}"><span class="avatar-choice-face" aria-hidden="true">${esc(initial)}</span></button>`).join('')}
              </div>
            </div>
            <div class="setting-block">
              <div class="setting-text"><span class="setting-name">Цвет профиля</span><span class="setting-desc">Акцент в оформлении профиля</span></div>
              <div class="swatches" role="group" aria-label="Цвет профиля">
                ${ACCENTS.map((a) => `<button type="button" class="swatch ${pAccent === a.value ? 'is-active' : ''}" style="--sw:${a.value}" data-action="set-profile-accent" data-value="${a.value}" aria-pressed="${pAccent === a.value}" aria-label="${esc(a.name)}" title="${esc(a.name)}"><span></span></button>`).join('')}
              </div>
            </div>
            <p class="form-error" id="form-profile-error" role="alert" hidden></p>
            <div class="profile-form-actions">
              <button type="submit" class="btn btn-primary btn-md"><span class="mi" aria-hidden="true">${G.check}</span><span>Сохранить</span></button>
              <span class="panel-inline-stat">Профиль хранится локально на этом компьютере</span>
            </div>
          </form>
        </section>

        <section class="panel profile-stats" style="--p-accent:${pAccent}" aria-labelledby="prof-stats">
          <div class="panel-head"><span class="panel-icon mi" aria-hidden="true">${G.clock}</span><div><h2 class="panel-title" id="prof-stats">Статистика игр</h2><p class="panel-sub">Время идёт, пока игра запущена из лаунчера</p></div></div>
          <div class="stat-grid">
            <div class="stat-card"><span class="stat-label">Всего в играх</span><span class="stat-value" data-live-hours>${esc(fmtHours(st.totalSec))}</span></div>
            <div class="stat-card"><span class="stat-label">Запусков игр</span><span class="stat-value">${st.launches}</span></div>
            <div class="stat-card"><span class="stat-label">Любимый жанр</span><span class="stat-value stat-value-sm">${esc(st.favGenre || 'Пока нет')}</span></div>
            <div class="stat-card"><span class="stat-label">Друзей</span><span class="stat-value">${friends.length}</span></div>
          </div>
          <div class="top-games">
            <div class="top-games-head"><span class="setting-name">Любимые игры</span><span class="panel-inline-stat">По времени в игре</span></div>
            ${topHtml}
          </div>
        </section>

        <section class="panel panel-wide" aria-labelledby="prof-friends">
          <div class="panel-head">
            <span class="panel-icon mi" aria-hidden="true">${G.friends}</span>
            <div><h2 class="panel-title" id="prof-friends">Друзья</h2><p class="panel-sub">Ник добавляет друга в список и в профиль</p></div>
            ${friends.length ? `<span class="panel-inline-stat friends-count">${friends.length} ${plural(friends.length, ['друг', 'друга', 'друзей'])}${online ? `, ${online} в сети` : ''}</span>` : ''}
          </div>
          <form id="form-friend" class="friend-add" novalidate>
            <label class="friend-add-field" for="friend-name-input">
              <span class="mi" aria-hidden="true">${G.person}</span>
              <input class="input" id="friend-name-input" type="text" name="name" maxlength="24" placeholder="Ник друга" value="${esc(state.friendDraft || '')}" autocomplete="off" spellcheck="false" aria-label="Ник друга" />
            </label>
            <button type="submit" class="btn btn-primary btn-md"><span class="mi" aria-hidden="true">${G.add}</span><span>Добавить в друзья</span></button>
          </form>
          <p class="form-error" id="form-friend-error" role="alert" hidden></p>
          ${suggestions.length ? `
          <div class="friend-suggest">
            <span class="friend-suggest-label">Возможно, вы знакомы</span>
            <div class="friend-suggest-list">
              ${suggestions.map((n) => `<button type="button" class="friend-chip" data-action="add-friend" data-name="${esc(n)}"><span class="avatar avatar-xs" style="${avatarVars(hashStr(n) % AVATARS.length)}" aria-hidden="true">${esc(avatarLetter(n))}</span><span class="friend-chip-name">${esc(n)}</span><span class="friend-chip-plus mi" aria-hidden="true">${G.add}</span></button>`).join('')}
            </div>
          </div>` : ''}
          ${friendsHtml}
        </section>
      </div>`;
  }

  // ------------------------------------------------------------------ settings view
  function toggleRow(key, title, desc) {
    const on = Boolean(state.settings[key]);
    return `
      <div class="setting-row">
        <div class="setting-text">
          <span class="setting-name">${esc(title)}</span>
          <span class="setting-desc">${esc(desc)}</span>
        </div>
        <button type="button" class="switch ${on ? 'is-on' : ''}" role="switch" aria-checked="${on}" aria-label="${esc(title)}" data-action="toggle-setting" data-key="${esc(key)}"><span class="switch-thumb"></span></button>
      </div>`;
  }

  function themeCard(t, current) {
    const active = t.id === current;
    return `
      <button type="button" class="theme-card ${active ? 'is-active' : ''}" data-action="set-theme" data-theme="${esc(t.id)}" aria-pressed="${active}" aria-label="Тема ${esc(t.name)}">
        <span class="theme-preview" style="--t-bg:${t.bg};--t-side:${t.side};--t-panel:${t.panel};--t-tint:${t.tint}" aria-hidden="true">
          <span class="tp-side"><i></i><i></i><i></i></span>
          <span class="tp-main">
            <i class="tp-title"></i>
            <i class="tp-row"></i>
            <i class="tp-row tp-row-2"></i>
            <i class="tp-btn"></i>
          </span>
        </span>
        <span class="theme-info">
          <span class="theme-name">${esc(t.name)}</span>
          <span class="theme-desc">${esc(t.desc)}</span>
        </span>
        <span class="theme-check mi" aria-hidden="true">${G.check}</span>
      </button>`;
  }

  function renderSettings() {
    const active = SETTINGS_TABS.some((t) => t.id === state.settingsTab) ? state.settingsTab : 'devices';
    let pane = '';
    if (active === 'devices') pane = renderDevicesTab();
    else if (active === 'gamepad') pane = renderGamepadTab();
    else if (active === 'look') pane = renderLookTab();
    else if (active === 'games') pane = renderGamesTab();
    else pane = renderAboutTab();
    return `
      <div class="settings-shell">
        <div class="settings-tabs" role="tablist" aria-label="Разделы настроек">
          ${SETTINGS_TABS.map((t) => {
            const on = t.id === active;
            return `<button type="button" class="settings-tab ${on ? 'is-active' : ''}" id="settings-tab-${t.id}" role="tab" aria-selected="${on}" aria-controls="settings-panel-${t.id}" tabindex="${on ? '0' : '-1'}" data-action="set-settings-tab" data-tab="${t.id}">
              <span class="settings-tab-icon mi" aria-hidden="true">${t.icon}</span>
              <span class="settings-tab-text"><span class="settings-tab-label">${esc(t.label)}</span><span class="settings-tab-sub">${esc(t.sub)}</span></span>
            </button>`;
          }).join('')}
        </div>
        <div class="settings-pane" id="settings-panel-${active}" role="tabpanel" aria-labelledby="settings-tab-${active}">${pane}</div>
      </div>`;
  }

  function gamepadStatusHtml() {
    if (gpApi && typeof gpApi.statusCardHtml === 'function') {
      try {
        const html = gpApi.statusCardHtml();
        if (html) return html;
      } catch { /* показываем запасной вариант */ }
    }
    return `<div class="gp-pad-empty">
      <div><strong>Геймпад пока не подключён</strong><p>Подключите контроллер по USB или Bluetooth и нажмите любую кнопку — статус обновится сам. Проверить раскладку можно в справке (кнопка Start).</p></div>
    </div>`;
  }

  function renderGamepadTab() {
    const s = state.settings;
    const dz = Math.min(0.6, Math.max(0.05, Number(s.gamepadDeadzone) || 0.2));
    const zones = [
      { value: 0.1, label: '10%' },
      { value: 0.2, label: '20%' },
      { value: 0.3, label: '30%' },
      { value: 0.4, label: '40%' },
    ];
    const activeZone = zones.reduce((best, z) => (Math.abs(z.value - dz) < Math.abs(best.value - dz) ? z : best), zones[0]);
    return `
      <div class="settings-grid">
        <section class="panel panel-wide" aria-labelledby="set-gamepad">
          <div class="panel-head">
            <span class="panel-icon mi" aria-hidden="true">${G.gamepad}</span>
            <div><h2 class="panel-title" id="set-gamepad">Геймпад</h2><p class="panel-sub">Подключённые контроллеры и проверка кнопок в реальном времени</p></div>
            <button type="button" class="btn btn-soft btn-md" data-action="gamepad-help"><span class="mi" aria-hidden="true">${G.info}</span><span>Справка по кнопкам</span></button>
          </div>
          <div id="gp-status-card" class="gp-status-card" aria-live="polite">${gamepadStatusHtml()}</div>
          <p class="panel-note">Подключите геймпад по USB или Bluetooth и нажмите любую кнопку. В лаунчере работают крестовина и левый стик, кнопки A/B/X/Y, LB/RB, LT/RT, View и Start. Экранная клавиатура открывается кнопкой Y или A в поле ввода.</p>
        </section>

        <section class="panel panel-2" aria-labelledby="set-gamepad-controls">
          <div class="panel-head"><span class="panel-icon mi" aria-hidden="true">${G.settings}</span><div><h2 class="panel-title" id="set-gamepad-controls">Управление</h2><p class="panel-sub">Включение, подсказки и отклик</p></div></div>
          ${toggleRow('gamepadEnabled', 'Управление геймпадом', 'Крестовина, стики и кнопки геймпада работают в интерфейсе лаунчера')}
          ${toggleRow('gamepadHints', 'Подсказки кнопок', 'Нижняя панель с назначением кнопок, пока геймпад подключён')}
          ${toggleRow('gamepadVibration', 'Вибрация', 'Короткий отклик при переходе по элементам и нажатиях')}
        </section>

        <section class="panel" aria-labelledby="set-gamepad-zone">
          <div class="panel-head"><span class="panel-icon mi" aria-hidden="true">${G.bolt}</span><div><h2 class="panel-title" id="set-gamepad-zone">Мёртвая зона</h2><p class="panel-sub">Порог наклона стика</p></div></div>
          <div class="setting-block">
            <div class="setting-text"><span class="setting-name">Порог срабатывания</span><span class="setting-desc">Чем выше значение, тем сильнее нужно отклонить стик, чтобы сдвинуть фокус</span></div>
            <div class="segmented" role="group" aria-label="Мёртвая зона стика">
              ${zones.map((z) => `<button type="button" class="seg-btn ${activeZone.value === z.value ? 'is-active' : ''}" data-action="set-gamepad-deadzone" data-value="${z.value}" aria-pressed="${activeZone.value === z.value}">${z.label}</button>`).join('')}
            </div>
          </div>
          <div class="hint-box"><span class="mi" aria-hidden="true">${G.info}</span><span>Сейчас порог ${Math.round(dz * 100)}%. Изменение применяется сразу и сохраняется в настройках.</span></div>
        </section>
      </div>`;
  }

  function renderLookTab() {
    const s = state.settings;
    const currentTheme = THEMES.some((t) => t.id === s.theme) ? s.theme : 'midnight';
    return `
      <div class="settings-grid">
        <section class="panel panel-wide" aria-labelledby="set-look">
          <div class="panel-head"><span class="panel-icon mi" aria-hidden="true">${G.star}</span><div><h2 class="panel-title" id="set-look">Оформление</h2><p class="panel-sub">Тема, акцентный цвет и поведение лаунчера</p></div></div>
          <div class="setting-block">
            <div class="setting-text"><span class="setting-name">Тема интерфейса</span><span class="setting-desc">Цветовая атмосфера фона, панелей и карточек</span></div>
            <div class="theme-grid" role="group" aria-label="Тема интерфейса">
              ${THEMES.map((t) => themeCard(t, currentTheme)).join('')}
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-text"><span class="setting-name">Акцентный цвет</span><span class="setting-desc">Кнопки, фокус и активные элементы</span></div>
            <div class="swatches" role="group" aria-label="Акцентный цвет">
              ${ACCENTS.map((a) => `<button type="button" class="swatch ${String(s.accent).toUpperCase() === a.value ? 'is-active' : ''}" style="--sw:${a.value}" data-action="set-accent" data-value="${a.value}" aria-pressed="${String(s.accent).toUpperCase() === a.value}" aria-label="${esc(a.name)}" title="${esc(a.name)}"><span></span></button>`).join('')}
            </div>
          </div>
          ${toggleRow('sounds', 'Звуки интерфейса', 'Короткие сигналы при нажатиях и уведомлениях')}
          ${toggleRow('minimizeOnLaunch', 'Сворачивать при запуске игры', 'Лаунчер уходит в панель задач после старта игры')}
        </section>
      </div>`;
  }

  function renderGamesTab() {
    const s = state.settings;
    const conc = [1, 2, 3, 4, 5, 6];
    const totalSize = state.library.reduce((sum, e) => sum + (Number(e.sizeOnDisk) || 0), 0);
    const libStat = state.library.length
      ? `В библиотеке ${state.library.length} ${plural(state.library.length, ['игра', 'игры', 'игр'])}, ${fmtBytes(totalSize)} на диске`
      : 'Библиотека пуста';
    const installPath = s.installDir || 'Путь не выбран';
    return `
      <div class="settings-grid">
        <section class="panel panel-wide" aria-labelledby="set-install">
          <div class="panel-head"><span class="panel-icon mi" aria-hidden="true">${G.folderOpen}</span><div><h2 class="panel-title" id="set-install">Папка установки</h2><p class="panel-sub">Куда скачиваются и устанавливаются новые игры</p></div></div>
          <div class="install-row">
            <div class="path-box"><span class="mi" aria-hidden="true">${G.storage}</span><code>${esc(installPath)}</code></div>
            <div class="panel-actions">
              <button type="button" class="btn btn-primary btn-md" data-action="choose-dir"><span class="mi" aria-hidden="true">${G.edit}</span><span>Изменить папку</span></button>
              <button type="button" class="btn btn-soft btn-md" data-action="open-dir"><span class="mi" aria-hidden="true">${G.folderOpen}</span><span>Открыть папку</span></button>
            </div>
          </div>
          <p class="panel-note">Уже установленные игры остаются на прежних местах.</p>
        </section>

        <section class="panel panel-2" aria-labelledby="set-downloads">
          <div class="panel-head"><span class="panel-icon mi" aria-hidden="true">${G.download}</span><div><h2 class="panel-title" id="set-downloads">Загрузки</h2><p class="panel-sub">Очередь и одновременные скачивания</p></div></div>
          <div class="setting-row">
            <div class="setting-text">
              <span class="setting-name">Одновременных загрузок</span>
              <span class="setting-desc">Остальные игры ждут в очереди и начинаются сами</span>
            </div>
            <div class="segmented" role="group" aria-label="Одновременных загрузок">
              ${conc.map((n) => `<button type="button" class="seg-btn ${Number(s.maxConcurrent) === n ? 'is-active' : ''}" data-action="set-concurrency" data-value="${n}" aria-pressed="${Number(s.maxConcurrent) === n}">${n}</button>`).join('')}
            </div>
          </div>
          <div class="hint-box"><span class="mi" aria-hidden="true">${G.bolt}</span><span>Загрузку можно поставить на паузу и продолжить с того же места. После перезапуска незавершённые загрузки встают на паузу.</span></div>
        </section>

        <section class="panel" aria-labelledby="set-library">
          <div class="panel-head"><span class="panel-icon mi" aria-hidden="true">${G.completed}</span><div><h2 class="panel-title" id="set-library">Библиотека</h2><p class="panel-sub">Игры, установленные на этом компьютере</p></div></div>
          ${toggleRow('autoScanSteam', 'Находить игры Steam', 'Добавляет игры из установленной библиотеки Steam')}
          ${toggleRow('scanShortcuts', 'Находить игры по ярлыкам', 'Проверяет ярлыки рабочего стола и меню «Пуск»')}
          <div class="panel-actions">
            <button type="button" class="btn btn-primary btn-md" data-action="scan" ${state.scanning ? 'disabled' : ''}><span class="mi ${state.scanning ? 'spin' : ''}" aria-hidden="true">${G.refresh}</span><span>${state.scanning ? 'Сканирование…' : 'Найти игры сейчас'}</span></button>
            <span class="panel-inline-stat">${esc(libStat)}</span>
          </div>
        </section>
      </div>`;
  }

  function renderAboutTab() {
    const info = state.info;
    return `
      <div class="settings-grid">
        <section class="panel panel-wide" aria-labelledby="set-about">
          <div class="panel-head"><span class="panel-icon mi" aria-hidden="true">${G.info}</span><div><h2 class="panel-title" id="set-about">О приложении</h2><p class="panel-sub">Orbit Launcher ${esc(state.version)}</p></div></div>
          <dl class="facts facts-tight">
            <div><dt>Версия</dt><dd>${esc(state.version)}</dd></div>
            <div><dt>Electron</dt><dd>${esc(info?.electron || 'нет данных')}</dd></div>
            <div><dt>Chromium</dt><dd>${esc(info?.chrome || 'нет данных')}</dd></div>
            <div><dt>Node.js</dt><dd>${esc(info?.node || 'нет данных')}</dd></div>
          </dl>
          <p class="panel-note">В магазине только свободные игры с открытым исходным кодом. Свои игры добавляются по прямым ссылкам на ZIP-архивы и EXE-файлы. Торренты и магнит-ссылки не поддерживаются.</p>
          <div class="about-row">
            <button type="button" class="btn btn-soft btn-md" data-action="open-data-dir"><span class="mi" aria-hidden="true">${G.folderOpen}</span><span>Папка данных</span></button>
            <div class="about-links">
              <span class="about-links-title">Как сделан интерфейс</span>
              <div class="link-list">
                <button type="button" class="link-item" data-action="open-url" data-url="https://github.com/heydamir/unslop"><span class="mi" aria-hidden="true">${G.link}</span><span class="link-text"><strong>unslop</strong><span>Метод Дамира Соколовского: воздух, цвет, типографика и детали без ИИ-штампов. CC BY 4.0</span></span></button>
                <button type="button" class="link-item" data-action="open-url" data-url="https://github.com/vercel-labs/web-interface-guidelines"><span class="mi" aria-hidden="true">${G.link}</span><span class="link-text"><strong>Web Interface Guidelines</strong><span>Доступность, фокус и анимации</span></span></button>
              </div>
            </div>
          </div>
        </section>
      </div>`;
  }

  // ------------------------------------------------------------------ devices hub
  async function loadDevices(force = false) {
    const d = state.devices;
    if (d.loading) return;
    const onDevices = state.view === 'settings' && state.settingsTab === 'devices';
    const hadFocus = Boolean(document.activeElement && document.activeElement.dataset && document.activeElement.dataset.action === 'devices-refresh');
    d.loading = true;
    d.error = '';
    if (onDevices) renderView();
    try {
      const data = await api.call('devices:info', force);
      d.data = data;
      d.loaded = true;
      d.fetchedAt = Date.now();
    } catch (err) {
      d.error = err && err.message ? err.message : 'Не удалось получить сведения об устройствах';
      d.loaded = true;
    } finally {
      d.loading = false;
    }
    if (state.view === 'settings' && state.settingsTab === 'devices') {
      renderView();
      if (hadFocus) {
        const btn = $('[data-action="devices-refresh"]');
        if (btn && !btn.disabled) btn.focus();
      }
    }
  }

  function ensureDevices(force = false) {
    const d = state.devices;
    if (d.loading) return;
    if (!force && d.data && d.fetchedAt && Date.now() - d.fetchedAt < 20000) return;
    loadDevices(force);
  }

  function devBadge(tone, text) {
    return `<span class="dev-badge dev-badge-${tone}"><i aria-hidden="true"></i>${esc(text)}</span>`;
  }

  function signalBars(count) {
    const n = Math.max(0, Math.min(4, Number(count) || 0));
    return `<span class="signal-bars" aria-hidden="true">${[1, 2, 3, 4].map((i) => `<i class="${i <= n ? 'is-on' : ''}"></i>`).join('')}</span>`;
  }

  function devListRow(opts) {
    const o = opts || {};
    const dot = o.tone ? `is-${esc(o.tone)}` : '';
    return `
      <div class="dev-row ${dot}">
        ${o.icon ? `<span class="dev-row-ico mi" aria-hidden="true">${o.icon}</span>` : '<span class="dev-row-dot" aria-hidden="true"></span>'}
        <span class="dev-row-text"><span class="dev-row-name">${esc(o.name || '')}</span>${o.sub ? `<span class="dev-row-sub">${esc(o.sub)}</span>` : ''}</span>
        ${o.meta ? `<span class="dev-row-meta">${esc(o.meta)}</span>` : ''}
      </div>`;
  }

  function btDeviceIcon(kind) {
    if (kind === 'audio') return G.speaker;
    if (kind === 'input') return G.gamepad;
    if (kind === 'phone') return G.phone;
    return G.bluetooth;
  }

  function btDeviceKindLabel(kind) {
    if (kind === 'audio') return 'Аудиоустройство';
    if (kind === 'input') return 'Устройство ввода';
    if (kind === 'phone') return 'Телефон';
    return 'Bluetooth-устройство';
  }

  function devTile(tone, icon, label, value) {
    return `
      <div class="dev-tile dev-tile-${tone}">
        <span class="dev-tile-ico mi" aria-hidden="true">${icon}</span>
        <span class="dev-tile-text"><span class="dev-tile-label">${esc(label)}</span><span class="dev-tile-val" title="${esc(value)}">${esc(value)}</span></span>
      </div>`;
  }

  function wifiNote(wifi, hasWired) {
    if (wifi.state === 'none') {
      const off = wifi.service && !/^running$/i.test(wifi.service);
      if (hasWired) return off ? 'Служба WLAN не запущена, подключение идёт по Ethernet.' : 'Подключение идёт по Ethernet.';
      return off ? 'Служба WLAN не запущена, беспроводной адаптер не найден.' : 'Беспроводной адаптер не найден.';
    }
    if (wifi.state === 'disabled') return 'Адаптер отключён в параметрах Windows';
    if (wifi.service && !/^running$/i.test(wifi.service)) return 'Служба WLAN не запущена';
    return 'Выберите сеть в параметрах Wi-Fi';
  }

  function devicesHero(info) {
    const d = state.devices;
    const conn = info.network.connection;
    const wifi = info.network.wifi;
    const bt = info.bluetooth;
    const outCount = info.audio.outputs.length;
    const disp = info.display.primary;
    const pads = info.peripherals.controllers;

    let netTile;
    if (conn.kind === 'none') netTile = devTile('off', G.globe, 'Сеть', 'Нет подключения');
    else if (conn.kind === 'wifi') netTile = devTile('ok', G.wifi, 'Сеть', `Wi-Fi, ${conn.name}`);
    else netTile = devTile(conn.internet ? 'ok' : 'warn', G.ethernet, 'Сеть', `${conn.name}${conn.speed ? `, ${conn.speed}` : ''}`);

    const wifiTile = wifi.state === 'connected'
      ? devTile('ok', G.wifi, 'Wi-Fi', `${wifi.ssid}${wifi.signal ? `, ${wifi.signal}%` : ''}`)
      : wifi.state === 'none'
        ? devTile('off', G.wifi, 'Wi-Fi', 'Нет адаптера')
        : devTile(wifi.state === 'disabled' ? 'warn' : 'info', G.wifi, 'Wi-Fi', wifi.label);

    const btTile = !bt.supported
      ? devTile('off', G.bluetooth, 'Bluetooth', 'Не найден')
      : bt.enabled
        ? devTile('ok', G.bluetooth, 'Bluetooth', bt.devices.length ? `Активен, ${bt.devices.length} ${plural(bt.devices.length, ['устройство', 'устройства', 'устройств'])}` : 'Активен')
        : devTile('warn', G.bluetooth, 'Bluetooth', 'Отключён');

    const audioTile = outCount
      ? devTile('ok', G.volume, 'Звук', `${outCount} ${plural(outCount, ['устройство', 'устройства', 'устройств'])} вывода`)
      : devTile('off', G.volume, 'Звук', 'Нет устройств вывода');

    const dispTile = disp && disp.width && disp.height
      ? devTile('ok', G.monitor, 'Дисплей', `${disp.width} × ${disp.height}${disp.refresh ? `, ${disp.refresh} Гц` : ''}`)
      : devTile('off', G.monitor, 'Дисплей', 'Нет данных');

    const padTile = pads.length
      ? devTile('info', G.gamepad, 'Геймпады', `${pads.length} ${plural(pads.length, ['контроллер', 'контроллера', 'контроллеров'])}`)
      : devTile('off', G.gamepad, 'Геймпады', 'Не найдены');

    const updated = d.loading ? 'Опрашиваем устройства…' : d.fetchedAt ? `Обновлено в ${fmtClock(d.fetchedAt)}` : '';
    return `
      <section class="dev-hero" aria-labelledby="dev-title">
        <div class="dev-hero-main">
          <h2 class="dev-hero-title" id="dev-title">Подключённые устройства</h2>
          <p class="dev-hero-sub">Сеть, Bluetooth, звук, дисплей и контроллеры этого компьютера</p>
          <div class="dev-tiles">${netTile}${wifiTile}${btTile}${audioTile}${dispTile}${padTile}</div>
        </div>
        <div class="dev-hero-side">
          <button type="button" class="btn btn-primary btn-md" data-action="devices-refresh" ${d.loading ? 'disabled' : ''}>
            <span class="mi ${d.loading ? 'spin' : ''}" aria-hidden="true">${G.refresh}</span><span>${d.loading ? 'Обновление…' : 'Обновить'}</span>
          </button>
          <span class="dev-updated" aria-live="polite">${esc(updated)}</span>
        </div>
      </section>`;
  }

  function netCard(info) {
    const net = info.network;
    const wifi = net.wifi;
    const eth = net.ethernet.adapters;
    const wiredOn = net.ethernet.connected;
    const wifiTone = wifi.state === 'connected' ? 'ok' : wifi.state === 'none' ? 'off' : 'warn';
    const ethLabel = wiredOn ? 'Подключено' : eth.length ? 'Кабель не подключён' : 'Нет адаптера';

    let wifiBody = '';
    if (wifi.state === 'connected') {
      const wa = wifi.adapters.find((a) => a.state === 'connected') || wifi.adapters[0] || null;
      wifiBody = `
        <div class="net-ssid">
          <div class="net-ssid-main">
            <span class="net-ssid-name">${esc(wifi.ssid)}</span>
            <span class="net-ssid-sub">${esc(wifi.adapter || 'Беспроводной адаптер')}${wifi.radio ? `, ${esc(wifi.radio)}` : ''}${wifi.auth ? `, ${esc(wifi.auth)}` : ''}</span>
          </div>
          <div class="net-signal" title="Уровень сигнала ${wifi.signal}%">
            ${wifi.signal ? `<span class="net-signal-val">${wifi.signal}%</span>` : ''}${signalBars(wifi.signalBars)}
          </div>
        </div>
        ${wa && (wa.ip || wa.speed || wa.network || wa.internet) ? `<div class="dev-tags">
          ${wa.ip ? `<span class="dev-tag"><span class="mi" aria-hidden="true">${G.globe}</span>${esc(wa.ip)}${wa.prefix ? `/${wa.prefix}` : ''}</span>` : ''}
          ${wa.speed ? `<span class="dev-tag">${esc(wa.speed)}</span>` : ''}
          ${wa.network ? `<span class="dev-tag">${esc(wa.network)}</span>` : ''}
          ${wa.internet ? `<span class="dev-tag dev-tag-ok"><span class="mi" aria-hidden="true">${G.check}</span>Интернет</span>` : ''}
        </div>` : ''}`;
    } else {
      wifiBody = `
        <div class="dev-empty dev-empty-sm">
          <span class="dev-empty-ico mi" aria-hidden="true">${G.wifi}</span>
          <span class="dev-empty-title">${wifi.state === 'none' ? 'Wi-Fi-адаптер не найден' : wifi.state === 'disabled' ? 'Wi-Fi-адаптер отключён' : 'Нет подключения к Wi-Fi'}</span>
          <span class="dev-empty-sub">${esc(wifiNote(wifi, wiredOn))}</span>
        </div>
        ${wifi.adapters.length ? `<div class="dev-rows">${wifi.adapters.map((a) => devListRow({ name: a.name, sub: a.description, meta: a.label, tone: a.state })).join('')}</div>` : ''}`;
    }

    let ethBody = '';
    if (eth.length) {
      ethBody = `<div class="dev-rows">${eth.map((a) => `
        <div class="dev-item">
          ${devListRow({ icon: G.ethernet, name: a.name, sub: a.description, meta: a.label, tone: a.state })}
          ${a.state === 'connected' && (a.ip || a.speed || a.network || a.internet) ? `<div class="dev-tags">
            ${a.ip ? `<span class="dev-tag"><span class="mi" aria-hidden="true">${G.globe}</span>${esc(a.ip)}${a.prefix ? `/${a.prefix}` : ''}</span>` : ''}
            ${a.speed ? `<span class="dev-tag">${esc(a.speed)}</span>` : ''}
            ${a.network ? `<span class="dev-tag">${esc(a.network)}</span>` : ''}
            ${a.internet ? `<span class="dev-tag dev-tag-ok"><span class="mi" aria-hidden="true">${G.check}</span>Интернет</span>` : ''}
          </div>` : ''}
        </div>`).join('')}</div>`;
    } else {
      ethBody = `
        <div class="dev-empty dev-empty-sm">
          <span class="dev-empty-ico mi" aria-hidden="true">${G.ethernet}</span>
          <span class="dev-empty-title">Ethernet-адаптер не найден</span>
          <span class="dev-empty-sub">Проводное подключение недоступно</span>
        </div>`;
    }

    return `
      <section class="panel panel-2 dev-card" aria-labelledby="dev-net-title">
        <div class="panel-head">
          <span class="panel-icon tint-cyan mi" aria-hidden="true">${G.globe}</span>
          <div class="panel-head-text"><h2 class="panel-title" id="dev-net-title">Сеть</h2><p class="panel-sub">Wi-Fi и проводное подключение</p></div>
          ${devBadge(net.connection.kind === 'none' ? 'off' : (net.connection.internet ? 'ok' : 'warn'), net.connection.kind === 'none' ? 'Не в сети' : (net.connection.internet ? 'В сети' : 'Без интернета'))}
        </div>
        <div class="net-cols">
          <div class="net-col">
            <div class="net-col-head">
              <span class="net-col-ico mi ${wifi.state === 'connected' ? 'is-on' : ''}" aria-hidden="true">${G.wifi}</span>
              <div class="net-col-title"><span class="net-col-name">Wi-Fi</span><span class="net-col-sub">Беспроводная сеть</span></div>
              ${devBadge(wifiTone, wifi.label)}
            </div>
            ${wifiBody}
            <button type="button" class="btn btn-soft btn-sm dev-col-btn" data-action="device-settings" data-page="wifi"><span class="mi" aria-hidden="true">${G.wifi}</span><span>Настройки Wi-Fi</span></button>
          </div>
          <div class="net-col">
            <div class="net-col-head">
              <span class="net-col-ico mi ${wiredOn ? 'is-on' : ''}" aria-hidden="true">${G.ethernet}</span>
              <div class="net-col-title"><span class="net-col-name">Ethernet</span><span class="net-col-sub">Проводная сеть</span></div>
              ${devBadge(wiredOn ? 'ok' : 'off', ethLabel)}
            </div>
            ${ethBody}
            <button type="button" class="btn btn-soft btn-sm dev-col-btn" data-action="device-settings" data-page="network"><span class="mi" aria-hidden="true">${G.settings}</span><span>Параметры сети</span></button>
          </div>
        </div>
      </section>`;
  }

  function btCard(info) {
    const bt = info.bluetooth;
    const devices = bt.devices;
    let body = '';
    if (!bt.supported) {
      body = `
        <div class="dev-empty">
          <span class="dev-empty-ico mi" aria-hidden="true">${G.bluetooth}</span>
          <span class="dev-empty-title">Bluetooth-адаптер не найден</span>
          <span class="dev-empty-sub">Подключите USB-адаптер Bluetooth, чтобы работать с беспроводными устройствами</span>
        </div>`;
    } else {
      const list = devices.slice(0, 4).map((dev) => devListRow({
        icon: btDeviceIcon(dev.kind),
        name: dev.name,
        sub: btDeviceKindLabel(dev.kind),
        meta: dev.connected ? 'Подключено' : 'Не в сети',
        tone: dev.connected ? 'connected' : 'disconnected',
      })).join('');
      body = `
        <div class="dev-status">
          <span class="dev-status-ico mi" aria-hidden="true">${G.bluetooth}</span>
          <span class="dev-status-text"><span class="dev-status-name">${esc(bt.adapter || 'Bluetooth-адаптер')}</span><span class="dev-status-sub">${bt.radios.length > 1 ? `Радиомодулей: ${bt.radios.length}` : 'Радиомодуль Bluetooth'}</span></span>
          ${devBadge(bt.enabled ? 'ok' : 'warn', bt.enabled ? 'Активен' : 'Отключён')}
        </div>
        <span class="dev-group-label">Подключённые устройства</span>
        ${devices.length
          ? `<div class="dev-rows">${list}</div>${devices.length > 4 ? `<span class="dev-more">Ещё ${devices.length - 4} ${plural(devices.length - 4, ['устройство', 'устройства', 'устройств'])}</span>` : ''}`
          : `<div class="dev-empty dev-empty-sm">
              <span class="dev-empty-ico mi" aria-hidden="true">${G.bluetooth}</span>
              <span class="dev-empty-title">Нет подключённых устройств</span>
              <span class="dev-empty-sub">Наушники, геймпады и колонки подключаются в параметрах Bluetooth Windows</span>
            </div>`}`;
    }
    return `
      <section class="panel dev-card" aria-labelledby="dev-bt-title">
        <div class="panel-head">
          <span class="panel-icon tint-blue mi" aria-hidden="true">${G.bluetooth}</span>
          <div class="panel-head-text"><h2 class="panel-title" id="dev-bt-title">Bluetooth</h2><p class="panel-sub">Беспроводные аксессуары</p></div>
        </div>
        ${body}
        <div class="dev-actions">
          <button type="button" class="btn btn-primary btn-md dev-action-full" data-action="device-settings" data-page="bluetooth"><span class="mi" aria-hidden="true">${G.bluetooth}</span><span>Управление Bluetooth</span></button>
        </div>
      </section>`;
  }

  function audioCard(info) {
    const a = info.audio;
    const group = (items, glyph, emptyText) => {
      if (!items.length) {
        return `<div class="dev-empty dev-empty-sm"><span class="dev-empty-sub">${esc(emptyText)}</span></div>`;
      }
      const rows = items.slice(0, 4).map((name) => devListRow({ icon: glyph, name })).join('');
      return `<div class="dev-rows">${rows}</div>${items.length > 4 ? `<span class="dev-more">Ещё ${items.length - 4}</span>` : ''}`;
    };
    return `
      <section class="panel dev-card" aria-labelledby="dev-audio-title">
        <div class="panel-head">
          <span class="panel-icon mi" aria-hidden="true">${G.volume}</span>
          <div class="panel-head-text"><h2 class="panel-title" id="dev-audio-title">Звук</h2><p class="panel-sub">Воспроизведение и запись</p></div>
        </div>
        <span class="dev-group-label">Воспроизведение</span>
        ${group(a.outputs, G.speaker, 'Устройства воспроизведения не найдены')}
        <span class="dev-group-label">Запись</span>
        ${group(a.inputs, G.mic, 'Микрофоны не найдены')}
        <div class="dev-actions">
          <button type="button" class="btn btn-soft btn-md dev-action-full" data-action="device-settings" data-page="sound"><span class="mi" aria-hidden="true">${G.volume}</span><span>Настройки звука</span></button>
        </div>
      </section>`;
  }

  function displayCard(info) {
    const d = info.display;
    const p = d.primary;
    const hero = p && p.width && p.height
      ? `<div class="display-hero">
          <div class="display-main">
            <span class="display-res">${p.width} × ${p.height}</span>
            <span class="display-gpu">${esc(p.name)}</span>
          </div>
          ${p.refresh ? `<span class="display-hz">${p.refresh} Гц</span>` : ''}
        </div>`
      : `<div class="dev-empty dev-empty-sm">
          <span class="dev-empty-ico mi" aria-hidden="true">${G.monitor}</span>
          <span class="dev-empty-title">Нет данных о дисплее</span>
        </div>`;
    const monitors = d.monitors.length
      ? `<span class="dev-group-label">Мониторы</span><div class="dev-pills">${d.monitors.map((name) => `<span class="dev-pill"><span class="mi" aria-hidden="true">${G.monitor}</span>${esc(name)}</span>`).join('')}</div>`
      : '';
    const extraGpu = d.gpus.length > 1 ? `<span class="dev-more">Видеоадаптеров: ${d.gpus.length}</span>` : '';
    return `
      <section class="panel dev-card" aria-labelledby="dev-display-title">
        <div class="panel-head">
          <span class="panel-icon tint-cyan mi" aria-hidden="true">${G.monitor}</span>
          <div class="panel-head-text"><h2 class="panel-title" id="dev-display-title">Дисплей</h2><p class="panel-sub">Экран и видеокарта</p></div>
        </div>
        ${hero}
        ${monitors}
        ${extraGpu}
        <div class="dev-actions">
          <button type="button" class="btn btn-soft btn-md dev-action-full" data-action="device-settings" data-page="display"><span class="mi" aria-hidden="true">${G.monitor}</span><span>Параметры экрана</span></button>
        </div>
      </section>`;
  }

  function extraCard(info) {
    const p = info.peripherals;
    const pads = p.controllers;
    const chips = [
      ...p.cameras.map((name) => ({ icon: G.camera, name })),
      ...p.printers.map((name) => ({ icon: G.printer, name })),
      ...p.phones.map((name) => ({ icon: G.phone, name })),
    ];
    const padsBlock = pads.length
      ? `<div class="dev-rows">${pads.slice(0, 3).map((name) => devListRow({ icon: G.gamepad, name, tone: 'connected' })).join('')}</div>${pads.length > 3 ? `<span class="dev-more">Ещё ${pads.length - 3}</span>` : ''}`
      : `<div class="dev-empty dev-empty-sm">
          <span class="dev-empty-ico mi" aria-hidden="true">${G.gamepad}</span>
          <span class="dev-empty-title">Геймпады не найдены</span>
          <span class="dev-empty-sub">Подключите контроллер по USB или Bluetooth — он появится здесь</span>
        </div>`;
    return `
      <section class="panel dev-card" aria-labelledby="dev-extra-title">
        <div class="panel-head">
          <span class="panel-icon mi" aria-hidden="true">${G.gamepad}</span>
          <div class="panel-head-text"><h2 class="panel-title" id="dev-extra-title">Геймпады и USB</h2><p class="panel-sub">Контроллеры и периферия</p></div>
        </div>
        <span class="dev-group-label">Контроллеры</span>
        ${padsBlock}
        ${chips.length ? `<span class="dev-group-label">Другие устройства</span><div class="dev-pills">${chips.slice(0, 6).map((c) => `<span class="dev-pill"><span class="mi" aria-hidden="true">${c.icon}</span>${esc(c.name)}</span>`).join('')}</div>${chips.length > 6 ? `<span class="dev-more">Ещё ${chips.length - 6}</span>` : ''}` : ''}
        <div class="dev-inline-stat"><span class="mi" aria-hidden="true">${G.usb}</span><span>USB-устройств подключено: <strong>${p.usbCount}</strong></span></div>
        <div class="dev-actions">
          <button type="button" class="btn btn-soft btn-md dev-action-full" data-action="device-settings" data-page="connected"><span class="mi" aria-hidden="true">${G.devices}</span><span>Устройства Windows</span></button>
        </div>
      </section>`;
  }

  function devicesSkeletonHtml() {
    return `
      <div class="dev-skeleton" aria-busy="true">
        <div class="sk sk-hero"></div>
        <div class="sk-grid">
          <div class="sk sk-card sk-span2"></div>
          <div class="sk sk-card"></div>
          <div class="sk sk-card"></div>
          <div class="sk sk-card"></div>
          <div class="sk sk-card"></div>
        </div>
        <p class="dev-loading-note"><span class="spinner" aria-hidden="true"></span><span>Определяем подключённые устройства…</span></p>
      </div>`;
  }

  function renderDevicesTab() {
    const d = state.devices;
    if (!d.data && d.loading) return devicesSkeletonHtml();
    if (!d.data) {
      return `
        <section class="panel panel-wide dev-state-card">
          <div class="dev-empty">
            <span class="dev-empty-ico mi" aria-hidden="true">${G.devices}</span>
            <span class="dev-empty-title">Не удалось получить сведения об устройствах</span>
            <span class="dev-empty-sub">${esc(d.error || 'Попробуйте обновить данные')}</span>
            <button type="button" class="btn btn-primary btn-md" data-action="devices-refresh"><span class="mi" aria-hidden="true">${G.refresh}</span><span>Повторить</span></button>
          </div>
        </section>`;
    }
    const info = d.data;
    if (info.available === false) {
      return `
        <section class="panel panel-wide dev-state-card">
          <div class="dev-empty">
            <span class="dev-empty-ico mi" aria-hidden="true">${G.devices}</span>
            <span class="dev-empty-title">Устройства недоступны</span>
            <span class="dev-empty-sub">${esc(info.error || 'Определение устройств доступно только в Windows')}</span>
            <button type="button" class="btn btn-primary btn-md" data-action="devices-refresh"><span class="mi" aria-hidden="true">${G.refresh}</span><span>Повторить</span></button>
          </div>
        </section>`;
    }
    const stale = d.error
      ? `<div class="hint-box dev-stale"><span class="mi" aria-hidden="true">${G.warning}</span><span>Не удалось обновить данные: ${esc(d.error)}. Показаны предыдущие результаты.</span></div>`
      : '';
    return `${devicesHero(info)}${stale}<div class="settings-grid dev-grid">${netCard(info)}${btCard(info)}${audioCard(info)}${displayCard(info)}${extraCard(info)}</div>`;
  }

  // ------------------------------------------------------------------ view dispatcher
  function renderView() {
    const view = $('#view');
    if (!view) return;
    let html = '';
    if (state.loading) {
      html = `<div class="loading"><span class="spinner" aria-hidden="true"></span><p>Запуск Orbit Launcher…</p></div>`;
    } else if (state.fatal) {
      html = `<div class="empty"><h2 class="empty-title">Не удалось запустить приложение</h2><p class="empty-text">${esc(state.fatal)}</p></div>`;
    } else if (state.view === 'library') html = renderLibrary();
    else if (state.view === 'catalog') html = renderCatalog();
    else if (state.view === 'downloads') html = renderDownloads();
    else if (state.view === 'profile') html = renderProfile();
    else html = renderSettings();
    view.innerHTML = html;
    if (state.view === 'settings' && !state.info && !state.infoLoading) loadInfo();
    if (state.view === 'profile' && state.focusFriend) {
      state.focusFriend = false;
      const input = $('#friend-name-input');
      if (input) input.focus();
    }
  }

  async function loadInfo() {
    state.infoLoading = true;
    try {
      state.info = await api.call('app:info');
    } catch {
      state.info = null;
    }
    state.infoLoading = false;
    if (state.view === 'settings') renderView();
  }

  function goTo(view) {
    if (!VIEW_META[view] || state.view === view) return;
    state.view = view;
    state.query = '';
    state.focusModal = false;
    state.profileDraft = null;
    state.friendDraft = '';
    state.focusFriend = false;
    closeSuggestions();
    updateNav();
    updateTopbar();
    renderView();
    $('#view').scrollTop = 0;
    if (view === 'settings' && state.settingsTab === 'devices') ensureDevices();
  }

  // ------------------------------------------------------------------ modals
  function openModal(modal) {
    state.modal = modal;
    state.focusModal = true;
    renderModal();
  }

  function closeModal() {
    if (!state.modal) return;
    state.modal = null;
    renderModal();
  }

  function renderModal() {
    const root = $('#modal-root');
    if (!root) return;
    if (!state.modal) {
      root.innerHTML = '';
      document.body.classList.remove('modal-open');
      return;
    }
    document.body.classList.add('modal-open');
    const { type, key } = state.modal;
    let html = '';
    let wide = '';
    if (type === 'game') {
      const res = gameModalHtml(key);
      html = res.html;
      wide = res.wide || '';
    } else if (type === 'source') html = sourceModalHtml();
    else if (type === 'manual') html = manualModalHtml();
    else if (type === 'confirm') html = confirmModalHtml();
    else if (type === 'apps') {
      html = appsModalHtml();
      wide = 'modal-apps';
    }
    if (!html) {
      state.modal = null;
      root.innerHTML = '';
      document.body.classList.remove('modal-open');
      return;
    }
    const active = document.activeElement;
    const activeId = active && active.id ? active.id : '';
    root.innerHTML = `<div class="modal-backdrop" data-action="modal-backdrop"><div class="modal ${wide}" role="dialog" aria-modal="true" aria-labelledby="modal-title" tabindex="-1">${html}</div></div>`;
    if (state.focusModal) {
      state.focusModal = false;
      const target = root.querySelector('[data-autofocus]') || root.querySelector('.modal-close') || root.querySelector('.modal');
      if (target) target.focus();
    } else if (activeId) {
      const again = root.querySelector(`#${CSS.escape(activeId)}`);
      if (again) again.focus();
    }
  }

  function gameModalHtml(key) {
    const entry = installedEntry(key);
    const item = catalogItem(key);
    const job = latestJob(key);
    const game = entry || item || (job ? { ...jobGame(job) } : null);
    if (!game) return { html: '' };
    const theme = gameTheme(game);
    const icon = safeUrl(game.icon || (game.artwork && game.artwork.icon) || '');
    const heroImg = safeUrl((game.artwork && (game.artwork.hero || game.artwork.cover)) || '');
    const running = Boolean(entry && entry._running);
    const title = game.title || 'Игра';
    const desc = game.description || 'Описание пока не добавлено.';
    const tags = Array.isArray(game.tags) ? game.tags : [];
    const facts = [];
    const liveSec = entry ? livePlaySec(entry) : 0;
    if (game.version) facts.push(['Версия', game.version]);
    if (game.genre) facts.push(['Жанр', game.genre]);
    if (game.gamepad) facts.push(['Геймпад', 'Поддерживается']);
    if (game.publisher) facts.push(['Разработчик', game.publisher]);
    if (game.license) facts.push(['Лицензия', game.license]);
    if (entry) {
      if (entry.sizeOnDisk) facts.push(['На диске', fmtBytes(entry.sizeOnDisk)]);
      if (entry.installedAt) facts.push(['Установлена', fmtDate(entry.installedAt)]);
      if (liveSec >= 1) facts.push(['Наиграно', fmtPlaytime(liveSec)]);
      if (entry.playCount) facts.push(['Запусков', String(entry.playCount)]);
      if (entry.favorite) facts.push(['Избранное', 'Да']);
    } else if (game.size) {
      facts.push(['Размер загрузки', fmtBytes(game.size)]);
    }
    if (item && item.sha256) facts.push(['SHA-256', `${item.sha256.slice(0, 12)}…${item.sha256.slice(-8)}`]);

    let progressHtml = '';
    let actionsHtml = '';
    const moreActions = [];
    if (entry) {
      moreActions.push(`<button type="button" class="btn btn-soft btn-md gm-fav ${entry.favorite ? 'is-fav' : ''}" data-action="toggle-favorite" data-key="${esc(key)}" aria-pressed="${Boolean(entry.favorite)}"><span class="mi" aria-hidden="true">${entry.favorite ? G.star : G.starOutline}</span><span>${entry.favorite ? 'В избранном' : 'В избранное'}</span></button>`);
    }
    if (game.website) moreActions.push(`<button type="button" class="btn btn-soft btn-md" data-action="open-url" data-url="${esc(game.website)}"><span class="mi" aria-hidden="true">${G.globe}</span><span>Страница игры</span></button>`);

    if (entry) {
      actionsHtml = running
        ? `
        <button type="button" class="btn btn-primary btn-lg" data-action="stop" data-key="${esc(key)}">
          <span class="mi" aria-hidden="true">${G.stop}</span><span>Остановить игру</span>
        </button>
        <button type="button" class="btn btn-soft btn-lg" data-action="reveal" data-key="${esc(key)}"><span class="mi" aria-hidden="true">${G.folderOpen}</span><span>Открыть папку</span></button>`
        : `
        <button type="button" class="btn btn-primary btn-lg" data-action="play" data-key="${esc(key)}">
          <span class="mi" aria-hidden="true">${G.play}</span><span>Играть</span>
        </button>
        <button type="button" class="btn btn-soft btn-lg" data-action="reveal" data-key="${esc(key)}"><span class="mi" aria-hidden="true">${G.folderOpen}</span><span>Открыть папку</span></button>`;
    } else if (jobIsActive(job)) {
      const total = Number(job.total) || Number(job.size) || 0;
      const downloaded = Number(job.downloaded) || 0;
      const pct = total > 0 ? Math.min(100, Math.round((downloaded / total) * 100)) : (['verifying', 'installing'].includes(job.status) ? 100 : 0);
      const line = job.status === 'error' ? (job.error || 'Ошибка загрузки')
        : job.status === 'paused' ? `Загрузка на паузе, ${fmtBytes(downloaded)} из ${fmtBytes(total)}`
        : job.status === 'queued' ? 'В очереди на загрузку'
        : job.status === 'verifying' ? 'Проверка контрольной суммы SHA-256'
        : job.status === 'installing' ? 'Распаковка архива'
        : `${fmtBytes(downloaded)} из ${fmtBytes(total)}${job.speed ? `, ${fmtSpeed(job.speed)}` : ''}`;
      progressHtml = `
        <div class="gm-progress">
          <div class="gm-progress-head"><span class="${job.status === 'error' ? 'is-error' : ''}">${esc(line)}</span><span>${pct}%</span></div>
          <div class="progress" role="progressbar" aria-label="Загрузка ${esc(title)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><div class="progress-bar ${job.status === 'downloading' ? 'is-animated' : job.status === 'error' ? 'is-error' : ''}" style="width:${pct}%"></div></div>
        </div>`;
      if (job.status === 'error') actionsHtml += `<button type="button" class="btn btn-primary btn-lg" data-action="retry" data-key="${esc(key)}"><span class="mi" aria-hidden="true">${G.refresh}</span><span>Повторить</span></button>`;
      else if (job.status === 'paused') actionsHtml += `<button type="button" class="btn btn-primary btn-lg" data-action="resume" data-key="${esc(key)}"><span class="mi" aria-hidden="true">${G.play}</span><span>Продолжить</span></button>`;
      else if (job.status === 'downloading') actionsHtml += `<button type="button" class="btn btn-soft btn-lg" data-action="pause" data-key="${esc(key)}"><span class="mi" aria-hidden="true">${G.pause}</span><span>Пауза</span></button>`;
      actionsHtml += `<button type="button" class="btn btn-ghost-danger btn-lg" data-action="cancel" data-key="${esc(key)}"><span class="mi" aria-hidden="true">${G.close}</span><span>Отменить загрузку</span></button>`;
    } else if (item) {
      actionsHtml = `
        <button type="button" class="btn btn-primary btn-lg" data-action="install" data-key="${esc(key)}">
          <span class="mi" aria-hidden="true">${G.download}</span><span>Установить</span>${item.size ? `<span class="quick-size">${esc(fmtBytes(item.size))}</span>` : ''}
        </button>`;
    }

    let dangerHtml = '';
    if (entry) {
      dangerHtml = `<button type="button" class="btn btn-ghost-danger btn-lg gm-danger" data-action="ask-uninstall" data-key="${esc(key)}">
        <span class="mi" aria-hidden="true">${G.trash}</span><span>${entry.origin === 'orbit' ? 'Удалить игру' : 'Убрать из библиотеки'}</span></button>`;
    }

    const badgeBits = [];
    if (Number(game.rating) > 0) badgeBits.push(`<span class="gm-rating"><span class="star" aria-hidden="true">★</span> ${Number(game.rating).toFixed(1)}</span>`);
    if (running) badgeBits.push(`<span class="gm-running"><span class="live-dot" aria-hidden="true"></span><span>В игре</span><span class="gm-live" data-live-key="${esc(key)}">${esc(fmtLive(liveSec))}</span></span>`);

    const html = `
      <div class="gm-hero" style="--g-from:${theme.from};--g-to:${theme.to};--g-accent:${theme.accent}">
        ${heroImg ? `<img class="gm-hero-img" src="${esc(heroImg)}" alt="" data-fallback="hide" />` : ''}
        <button type="button" class="icon-btn gm-close" data-action="close-modal" aria-label="Закрыть окно игры"><span class="mi" aria-hidden="true">${G.close}</span></button>
        <div class="gm-hero-inner">
          <div class="gm-emblem ${icon ? '' : 'is-mono'}" data-mono-host>
            ${icon ? `<img src="${esc(icon)}" alt="" data-fallback="mono" />` : ''}
            <span class="mono" aria-hidden="true">${esc(Art.monogram(title))}</span>
          </div>
          <div class="gm-hero-text">
            <h2 class="gm-title" id="modal-title">${esc(title)}</h2>
            ${game.tagline ? `<p class="gm-tagline">${esc(game.tagline)}</p>` : ''}
          </div>
        </div>
      </div>
      <div class="gm-body">
        ${badgeBits.length ? `<div class="gm-badges">${badgeBits.join('')}</div>` : ''}
        ${tags.length ? `<div class="tag-row">${tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
        <p class="gm-desc">${esc(desc)}</p>
        ${progressHtml}
        ${facts.length ? `<dl class="facts">${facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''}
        <div class="gm-actions">
          <div class="gm-actions-main">${actionsHtml}${moreActions.join('')}</div>
          <div class="gm-actions-end">${dangerHtml}</div>
        </div>
      </div>`;
    return { html, wide: 'modal-game' };
  }

  function sourceModalHtml() {
    return `
      <div class="modal-head">
        <h2 class="modal-title" id="modal-title">Добавить подборку</h2>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="Закрыть"><span class="mi" aria-hidden="true">${G.close}</span></button>
      </div>
      <form id="form-source" class="form" novalidate>
        <label class="field">
          <span class="field-label">Ссылка на JSON-каталог</span>
          <input class="input" type="url" name="url" placeholder="https://example.com/catalog.json" autocomplete="off" spellcheck="false" required data-autofocus />
          <span class="field-hint">Прямая ссылка http:// или https:// на JSON-файл. Игры внутри тоже должны ссылаться на прямые адреса ZIP-архивов или EXE-файлов.</span>
        </label>
        <details class="schema-details">
          <summary>Формат каталога</summary>
          <pre class="code-block">{
  "name": "Мой каталог",
  "games": [{
    "id": "my-game",
    "title": "Моя игра",
    "tagline": "Короткое описание",
    "description": "Полное описание игры",
    "version": "1.0.0",
    "genre": "Аркада",
    "size": 1048576,
    "url": "https://example.com/my-game.zip",
    "sha256": "необязательно: 64 hex-символа",
    "executable": "необязательно: MyGame.exe",
    "theme": { "from": "#233832", "to": "#0F1715", "accent": "#D9B26A" }
  }]
}</pre>
        </details>
        <p class="form-error" id="form-source-error" role="alert" hidden></p>
        <div class="modal-actions">
          <button type="button" class="btn btn-soft btn-lg" data-action="close-modal">Отмена</button>
          <button type="submit" class="btn btn-primary btn-lg" data-submit><span class="mi" aria-hidden="true">${G.add}</span><span>Добавить подборку</span></button>
        </div>
      </form>`;
  }

  function manualModalHtml() {
    return `
      <div class="modal-head">
        <h2 class="modal-title" id="modal-title">Добавить игру по ссылке</h2>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="Закрыть"><span class="mi" aria-hidden="true">${G.close}</span></button>
      </div>
      <form id="form-manual" class="form" novalidate>
        <div class="form-grid">
          <label class="field field-wide">
            <span class="field-label">Название игры <span class="req">*</span></span>
            <input class="input" type="text" name="title" maxlength="120" placeholder="Например, Моя космическая аркада" autocomplete="off" required data-autofocus />
          </label>
          <label class="field field-wide">
            <span class="field-label">Прямая ссылка на файл <span class="req">*</span></span>
            <input class="input" type="url" name="url" placeholder="https://example.com/game.zip или https://example.com/Game.exe" autocomplete="off" spellcheck="false" required />
            <span class="field-hint">ZIP-архив или EXE-файл по прямой ссылке http:// или https://.</span>
          </label>
          <label class="field">
            <span class="field-label">SHA-256 <span class="field-optional">необязательно</span></span>
            <input class="input input-mono" type="text" name="sha256" maxlength="64" placeholder="64 шестнадцатеричных символа" autocomplete="off" spellcheck="false" />
          </label>
          <label class="field">
            <span class="field-label">Исполняемый файл <span class="field-optional">необязательно</span></span>
            <input class="input input-mono" type="text" name="executable" maxlength="200" placeholder="Game.exe или bin/Game.exe" autocomplete="off" spellcheck="false" />
          </label>
          <label class="field">
            <span class="field-label">Жанр</span>
            <input class="input" type="text" name="genre" maxlength="40" placeholder="Аркада" autocomplete="off" />
          </label>
          <label class="field">
            <span class="field-label">Версия</span>
            <input class="input" type="text" name="version" maxlength="32" placeholder="1.0.0" autocomplete="off" />
          </label>
          <label class="field field-wide">
            <span class="field-label">Описание <span class="field-optional">необязательно</span></span>
            <textarea class="input textarea" name="description" rows="3" maxlength="2000" placeholder="Чем интересна игра"></textarea>
          </label>
          <label class="field field-wide">
            <span class="field-label">Обложка <span class="field-optional">необязательно</span></span>
            <input class="input" type="url" name="cover" maxlength="500" placeholder="https://example.com/cover.jpg" autocomplete="off" spellcheck="false" />
            <span class="field-hint">Прямая ссылка http:// или https:// на картинку. Если не указать, обложка будет сгенерирована автоматически.</span>
          </label>
        </div>
        <p class="form-hint"><span class="mi" aria-hidden="true">${G.shield}</span><span>Добавляйте только игры, которые вы вправе распространять или скачивать. Если исполняемый файл не указан, лаунчер найдёт подходящий EXE в архиве сам.</span></p>
        <p class="form-error" id="form-manual-error" role="alert" hidden></p>
        <div class="modal-actions">
          <button type="button" class="btn btn-soft btn-lg" data-action="close-modal">Отмена</button>
          <button type="submit" class="btn btn-primary btn-lg" data-submit><span class="mi" aria-hidden="true">${G.add}</span><span>Добавить в магазин</span></button>
        </div>
      </form>`;
  }

  // ------------------------------------------------------------------ умный поиск приложений
  let appsTimer = null;

  function appsResultsHtml() {
    const a = state.apps;
    if (a.loading && !a.apps.length) {
      return `<div class="apps-state"><span class="spinner" aria-hidden="true"></span><span>Смотрим установленные программы…</span></div>`;
    }
    if (a.error) {
      return `<div class="apps-state apps-state-error"><span class="mi" aria-hidden="true">${G.warning}</span><span>${esc(a.error)}</span><button type="button" class="btn btn-soft btn-sm" data-action="apps-search-again"><span class="mi" aria-hidden="true">${G.refresh}</span><span>Повторить</span></button></div>`;
    }
    if (!a.apps.length) {
      const q = a.query.trim();
      return `<div class="apps-state">${q ? `Среди установленных программ нет совпадений по запросу «${esc(q)}».` : 'Установленные программы не найдены.'}</div>`;
    }
    return `<div class="apps-list">${a.apps.map((app) => `
      <div class="app-row ${app.inLibrary ? 'is-added' : ''}">
        <span class="app-ico" aria-hidden="true">${esc(avatarLetter(app.name))}</span>
        <span class="app-info">
          <span class="app-name">${esc(app.name)}</span>
          <span class="app-desc" title="${esc(app.dir || '')}">${esc(app.desc || app.dir || 'Программа на компьютере')}</span>
        </span>
        ${app.inLibrary
          ? `<span class="app-added"><span class="mi" aria-hidden="true">${G.check}</span>В библиотеке</span>`
          : `<button type="button" class="btn btn-primary btn-sm" data-action="app-add" data-id="${esc(app.id)}"><span class="mi" aria-hidden="true">${G.add}</span><span>Добавить</span></button>`}
      </div>`).join('')}</div>`;
  }

  function appsModalHtml() {
    return `
      <div class="modal-head">
        <h2 class="modal-title" id="modal-title">Приложения на компьютере</h2>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="Закрыть"><span class="mi" aria-hidden="true">${G.close}</span></button>
      </div>
      <label class="apps-search" for="apps-search-input">
        <span class="mi" aria-hidden="true">${G.search}</span>
        <input id="apps-search-input" type="search" autocomplete="off" spellcheck="false" placeholder="Например, браузер, блокнот или Steam" value="${esc(state.apps.query)}" data-autofocus aria-label="Поиск приложений" />
        <button type="button" class="search-clear" id="apps-clear" data-action="apps-clear" aria-label="Очистить поиск" ${state.apps.query ? '' : 'hidden'}><span class="mi" aria-hidden="true">${G.close}</span></button>
      </label>
      <p class="apps-hint">Ищем по установленным программам и ярлыкам Windows. Понимает запросы с пропущенными буквами и в любом порядке слов. Добавленное приложение появится в библиотеке и запустится как обычная игра.</p>
      <div class="apps-results" id="apps-results">${appsResultsHtml()}</div>`;
  }

  async function runAppsSearch(query) {
    const q = String(query ?? state.apps.query ?? '');
    state.apps.query = q;
    const seq = ++state.apps.seq;
    state.apps.loading = true;
    state.apps.error = '';
    const host = $('#apps-results');
    if (host) host.innerHTML = appsResultsHtml();
    try {
      const res = await api.call('apps:search', q);
      if (seq !== state.apps.seq) return;
      state.apps.apps = Array.isArray(res && res.apps) ? res.apps : [];
      state.apps.total = Number(res && res.total) || state.apps.apps.length;
      state.apps.error = '';
    } catch (err) {
      if (seq !== state.apps.seq) return;
      state.apps.apps = [];
      state.apps.error = (err && err.message) || 'Не удалось получить список программ';
    }
    state.apps.loading = false;
    state.apps.loaded = true;
    const host2 = $('#apps-results');
    if (host2 && state.modal && state.modal.type === 'apps') host2.innerHTML = appsResultsHtml();
  }

  function scheduleAppsSearch(query) {
    state.apps.query = String(query || '');
    const clear = $('#apps-clear');
    if (clear) clear.hidden = !state.apps.query;
    if (appsTimer) clearTimeout(appsTimer);
    state.apps.loading = true;
    const host = $('#apps-results');
    if (host) host.innerHTML = appsResultsHtml();
    appsTimer = setTimeout(() => {
      appsTimer = null;
      runAppsSearch(state.apps.query);
    }, 160);
  }

  function confirmModalHtml() {
    const key = state.modal.key || '';
    const entry = installedEntry(key);
    const title = entry ? entry.title : 'игру';
    const own = entry && entry.origin === 'orbit';
    return `
      <div class="modal-head">
        <h2 class="modal-title" id="modal-title">${own ? `Удалить «${esc(title)}»?` : `Убрать «${esc(title)}» из библиотеки?`}</h2>
        <button type="button" class="icon-btn" data-action="close-modal" aria-label="Закрыть"><span class="mi" aria-hidden="true">${G.close}</span></button>
      </div>
      <div class="confirm-body">
        <div class="confirm-icon ${own ? 'is-danger' : ''}"><span class="mi" aria-hidden="true">${own ? G.trash : G.info}</span></div>
        <p class="confirm-text">${own
          ? `Файлы игры будут удалены из папки установки${entry && entry.dir ? ` <code>${esc(entry.dir)}</code>` : ''} без возможности восстановления. Сохранения внутри папки игры тоже будут удалены.`
          : 'Файлы игры останутся на компьютере нетронутыми, игра просто исчезнет из списка библиотеки. Вернуть её можно, установив заново или добавив ярлык.'}</p>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-soft btn-lg" data-action="close-modal" data-autofocus>Отмена</button>
        <button type="button" class="btn ${own ? 'btn-danger' : 'btn-primary'} btn-lg" data-action="confirm-uninstall" data-key="${esc(key)}">
          <span class="mi" aria-hidden="true">${own ? G.trash : G.check}</span><span>${own ? 'Удалить игру' : 'Убрать из библиотеки'}</span>
        </button>
      </div>`;
  }

  // ------------------------------------------------------------------ async UI actions
  async function withBusy(btn, fn) {
    if (btn && btn.dataset.busy === '1') return;
    if (btn) {
      btn.dataset.busy = '1';
      btn.disabled = true;
      btn.classList.add('is-busy');
    }
    try {
      return await fn();
    } finally {
      if (btn) {
        delete btn.dataset.busy;
        btn.disabled = false;
        btn.classList.remove('is-busy');
      }
    }
  }

  function showFormError(form, message) {
    const err = form.querySelector('.form-error');
    if (!err) return;
    err.textContent = message;
    err.hidden = !message;
  }

  async function handleAction(action, el, event) {
    switch (action) {
      case 'nav':
        goTo(el.dataset.view);
        break;
      case 'win-min':
        api.call('window:minimize');
        break;
      case 'win-max':
        api.call('window:toggleMaximize').then((max) => {
          state.window.maximized = Boolean(max);
          updateWinGlyph();
        }).catch(() => {});
        break;
      case 'win-close':
        api.call('window:close');
        break;
      case 'clear-search':
        state.query = '';
        $('#search').value = '';
        closeSuggestions();
        updateTopbar();
        renderView();
        $('#search').focus();
        break;
      case 'dismiss-toast':
        state.toasts = state.toasts.filter((t) => t.id !== el.dataset.id);
        renderToasts();
        break;
      case 'open-game':
        openModal({ type: 'game', key: el.dataset.key });
        break;
      case 'close-modal':
        closeModal();
        break;
      case 'modal-backdrop':
        if (event.target === el) closeModal();
        break;
      case 'open-source-modal':
        openModal({ type: 'source' });
        break;
      case 'open-manual-modal':
        openModal({ type: 'manual' });
        break;
      case 'ask-uninstall':
        openModal({ type: 'confirm', key: el.dataset.key });
        break;
      case 'confirm-uninstall': {
        const key = el.dataset.key;
        await withBusy(el, async () => {
          try {
            await api.call('library:uninstall', key);
            state.modal = null;
            renderModal();
          } catch (err) {
            showInlineToastError(err.message);
          }
        });
        break;
      }
      case 'scan':
        if (state.scanning) break;
        try {
          await api.call('library:scan');
        } catch (err) {
          pushLocalToast(err.message, 'error');
        }
        break;
      case 'catalog-source':
        state.catalogSource = el.dataset.source;
        renderView();
        break;
      case 'catalog-genre':
        state.catalogGenre = el.dataset.genre;
        renderView();
        break;
      case 'catalog-gamepad':
        state.catalogGamepad = el.dataset.gamepad === 'true' ? 'true' : 'all';
        renderView();
        break;
      case 'reset-catalog-filters':
        state.query = '';
        state.catalogSource = 'all';
        state.catalogGenre = 'all';
        state.catalogGamepad = 'all';
        $('#search').value = '';
        closeSuggestions();
        updateTopbar();
        renderView();
        break;
      case 'refresh-all':
        await withBusy(el, refreshAllSources);
        break;
      case 'refresh-source':
        await withBusy(el, async () => {
          try {
            await api.call('catalog:refreshSource', el.dataset.source);
          } catch {
            /* the service reports the error via toast and source state */
          }
        });
        break;
      case 'remove-source':
        await withBusy(el, async () => {
          try {
            await api.call('catalog:removeSource', el.dataset.source);
          } catch (err) {
            pushLocalToast(err.message, 'error');
          }
        });
        break;
      case 'install': {
        const key = el.dataset.key;
        await withBusy(el, async () => {
          try {
            await api.call('install:start', key);
            if (state.modal && state.modal.type === 'game') renderModal();
          } catch (err) {
            pushLocalToast(err.message, 'error');
          }
        });
        break;
      }
      case 'play': {
        const key = el.dataset.key;
        await withBusy(el, async () => {
          try {
            await api.call('library:launch', key);
            if (state.modal && state.modal.type === 'game') renderModal();
            updateLiveClocks();
          } catch (err) {
            /* service already sent a detailed toast for launch failures */
          }
        });
        break;
      }
      case 'stop': {
        const key = el.dataset.key;
        await withBusy(el, async () => {
          try {
            await api.call('library:stop', key);
            if (state.modal && state.modal.type === 'game') renderModal();
          } catch (err) {
            pushLocalToast(err.message, 'error');
          }
        });
        break;
      }
      case 'toggle-favorite': {
        const entry = installedEntry(el.dataset.key);
        if (!entry) break;
        try {
          await api.call('library:setFavorite', el.dataset.key, !entry.favorite);
          if (state.modal && state.modal.type === 'game') renderModal();
        } catch (err) {
          pushLocalToast(err.message, 'error');
        }
        break;
      }
      case 'lib-filter':
        state.libFilter = el.dataset.filter;
        renderView();
        break;
      case 'lib-sort':
        state.libSort = el.dataset.sort;
        renderView();
        break;
      case 'open-apps-modal': {
        state.apps.query = '';
        state.apps.error = '';
        openModal({ type: 'apps' });
        runAppsSearch('');
        break;
      }
      case 'apps-search-again':
        runAppsSearch(state.apps.query || '');
        break;
      case 'apps-clear': {
        const input = $('#apps-search-input');
        if (input) {
          input.value = '';
          input.focus();
        }
        scheduleAppsSearch('');
        break;
      }
      case 'app-add': {
        const id = el.dataset.id;
        await withBusy(el, async () => {
          try {
            await api.call('apps:add', id);
            const app = state.apps.apps.find((a) => a.id === id);
            if (app) app.inLibrary = true;
            const host = $('#apps-results');
            if (host && state.modal && state.modal.type === 'apps') host.innerHTML = appsResultsHtml();
            if (state.sug.open) openSuggestionsForCurrentQuery();
          } catch (err) {
            pushLocalToast(err.message, 'error');
          }
        });
        break;
      }
      case 'sug-open': {
        const key = el.dataset.key;
        closeSuggestions();
        if (key) openModal({ type: 'game', key });
        break;
      }
      case 'sug-add-app': {
        const id = el.dataset.id;
        await withBusy(el, async () => {
          try {
            await api.call('apps:add', id);
            const app = state.sug.apps.find((a) => a.id === id);
            if (app) app.inLibrary = true;
            renderSuggestBox();
          } catch (err) {
            pushLocalToast(err.message, 'error');
          }
        });
        break;
      }
      case 'set-avatar':
        try { await api.call('profile:update', { avatar: Number(el.dataset.value) }); } catch (err) { pushLocalToast(err.message, 'error'); }
        break;
      case 'set-profile-accent':
        try { await api.call('profile:update', { accent: el.dataset.value }); } catch (err) { pushLocalToast(err.message, 'error'); }
        break;
      case 'add-friend': {
        const name = el.dataset.name;
        try {
          await api.call('profile:addFriend', name);
          const errEl = $('#form-friend-error');
          if (errEl) errEl.hidden = true;
        } catch (err) {
          const errEl = $('#form-friend-error');
          if (errEl) { errEl.textContent = err.message || 'Не удалось добавить друга'; errEl.hidden = false; }
          else pushLocalToast(err.message, 'error');
        }
        break;
      }
      case 'remove-friend':
        try { await api.call('profile:removeFriend', el.dataset.id); } catch (err) { pushLocalToast(err.message, 'error'); }
        break;
      case 'pause':
        try { await api.call('install:pause', el.dataset.key); } catch (err) { pushLocalToast(err.message, 'error'); }
        break;
      case 'resume':
        try { await api.call('install:resume', el.dataset.key); } catch (err) { pushLocalToast(err.message, 'error'); }
        break;
      case 'retry':
        try { await api.call('install:retry', el.dataset.key); } catch (err) { pushLocalToast(err.message, 'error'); }
        break;
      case 'cancel':
        try { await api.call('install:cancel', el.dataset.key); } catch (err) { pushLocalToast(err.message, 'error'); }
        break;
      case 'clear-finished':
        try { await api.call('install:clearFinished'); } catch (err) { pushLocalToast(err.message, 'error'); }
        break;
      case 'reveal':
        try { await api.call('library:reveal', el.dataset.key); } catch (err) { pushLocalToast(err.message, 'error'); }
        break;
      case 'open-url':
        try { await api.call('shell:openExternal', el.dataset.url); } catch (err) { pushLocalToast(err.message, 'error'); }
        break;
      case 'choose-dir':
        await withBusy(el, async () => {
          try {
            const dir = await api.call('dialog:chooseDir', state.settings.installDir);
            if (dir && dir !== state.settings.installDir) {
              await api.call('settings:update', { installDir: dir });
            }
          } catch (err) {
            pushLocalToast(err.message, 'error');
          }
        });
        break;
      case 'open-dir':
        try { await api.call('shell:openPath', state.settings.installDir); } catch (err) { pushLocalToast(err.message, 'error'); }
        break;
      case 'set-settings-tab': {
        const tab = el.dataset.tab;
        if (!tab || tab === state.settingsTab || !SETTINGS_TABS.some((t) => t.id === tab)) break;
        const hadFocus = document.activeElement === el;
        state.settingsTab = tab;
        if (state.view === 'settings') {
          renderView();
          const view = $('#view');
          if (view) view.scrollTop = 0;
          updateTopbar();
          if (hadFocus) {
            const next = $(`#settings-tab-${CSS.escape(tab)}`);
            if (next) next.focus();
          }
        }
        if (tab === 'devices') ensureDevices();
        break;
      }
      case 'devices-refresh':
        loadDevices(true);
        break;
      case 'device-settings':
        try { await api.call('devices:openSettings', el.dataset.page); } catch (err) { pushLocalToast(err.message, 'error'); }
        break;
      case 'open-data-dir':
        try { await api.call('app:openDataDir'); } catch (err) { pushLocalToast(err.message, 'error'); }
        break;
      case 'toggle-setting': {
        const key = el.dataset.key;
        const next = !state.settings[key];
        try {
          await api.call('settings:update', { [key]: next });
        } catch (err) {
          pushLocalToast(err.message, 'error');
        }
        break;
      }
      case 'set-concurrency':
        try { await api.call('settings:update', { maxConcurrent: Number(el.dataset.value) }); } catch (err) { pushLocalToast(err.message, 'error'); }
        break;
      case 'set-gamepad-deadzone':
        try { await api.call('settings:update', { gamepadDeadzone: Number(el.dataset.value) }); } catch (err) { pushLocalToast(err.message, 'error'); }
        break;
      case 'gamepad-help':
        if (gpApi && typeof gpApi.openHelp === 'function') gpApi.openHelp();
        else pushLocalToast('Модуль геймпада не загружен', 'error');
        break;
      case 'set-accent':
        try { await api.call('settings:update', { accent: el.dataset.value }); } catch (err) { pushLocalToast(err.message, 'error'); }
        break;
      case 'set-theme':
        if (state.settings.theme !== el.dataset.theme) {
          try { await api.call('settings:update', { theme: el.dataset.theme }); } catch (err) { pushLocalToast(err.message, 'error'); }
        }
        break;
      default:
        break;
    }
  }

  function pushLocalToast(message, tone = 'info') {
    pushToast({ message, tone, id: `${Date.now()}-${Math.random()}` });
  }

  function showInlineToastError(message) {
    pushLocalToast(message || 'Не удалось выполнить действие', 'error');
  }

  async function refreshAllSources() {
    state.sources.forEach((s) => { if (s.id !== 'orbit-open' && s.id !== 'manual') s.error = ''; });
    const remote = state.sources.filter((s) => s.kind === 'remote');
    if (!remote.length) {
      pushLocalToast('Новые игры магазина уже доступны', 'info');
      return;
    }
    const results = await Promise.allSettled(remote.map((s) => api.call('catalog:refreshSource', s.id)));
    const failed = results.filter((r) => r.status === 'rejected').length;
    if (failed) pushLocalToast(`Не удалось обновить подборок: ${failed}`, 'error');
    else pushLocalToast('Магазин обновлён', 'success');
  }

  // ------------------------------------------------------------------ forms
  async function handleSubmit(event) {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    if (form.id === 'form-profile') {
      event.preventDefault();
      const name = String(form.elements.name.value || '').replace(/\s+/g, ' ').trim();
      const status = String(form.elements.status.value || '').replace(/\s+/g, ' ').trim();
      if (!name) {
        showFormError(form, 'Укажите имя профиля');
        form.elements.name.focus();
        return;
      }
      showFormError(form, '');
      const btn = form.querySelector('[type="submit"]');
      await withBusy(btn, async () => {
        try {
          await api.call('profile:update', { name, status });
          state.profileDraft = null;
          if (state.view === 'profile') renderView();
        } catch (err) {
          showFormError(form, err.message || 'Не удалось сохранить профиль');
        }
      });
      return;
    }
    if (form.id === 'form-friend') {
      event.preventDefault();
      const input = form.elements.name;
      const name = String(input.value || '').replace(/\s+/g, ' ').trim();
      const errEl = $('#form-friend-error');
      if (!name) {
        if (errEl) { errEl.textContent = 'Введите имя или ник друга'; errEl.hidden = false; }
        input.focus();
        return;
      }
      if (errEl) errEl.hidden = true;
      const btn = form.querySelector('[type="submit"]');
      await withBusy(btn, async () => {
        try {
          await api.call('profile:addFriend', name);
          state.friendDraft = '';
          if (state.view === 'profile') renderView();
          const again = $('#friend-name-input');
          if (again && state.view === 'profile') again.focus();
        } catch (err) {
          const current = $('#form-friend-error');
          if (current) { current.textContent = err.message || 'Не удалось добавить друга'; current.hidden = false; }
          else pushLocalToast(err.message, 'error');
        }
      });
      return;
    }
    if (form.id === 'form-source') {
      event.preventDefault();
      const url = String(form.elements.url.value || '').trim();
      if (!/^https?:\/\//i.test(url)) {
        showFormError(form, 'Ссылка должна начинаться с http:// или https://');
        form.elements.url.focus();
        return;
      }
      showFormError(form, '');
      const btn = form.querySelector('[data-submit]');
      await withBusy(btn, async () => {
        try {
          const res = await api.call('catalog:addSource', url);
          closeModal();
          if (res && res.id) {
            state.catalogSource = res.id;
            if (state.view === 'catalog') renderView();
          }
        } catch (err) {
          showFormError(form, err.message || 'Не удалось добавить подборку');
        }
      });
    } else if (form.id === 'form-manual') {
      event.preventDefault();
      const data = {
        title: String(form.elements.title.value || '').trim(),
        url: String(form.elements.url.value || '').trim(),
        sha256: String(form.elements.sha256.value || '').trim(),
        executable: String(form.elements.executable.value || '').trim(),
        genre: String(form.elements.genre.value || '').trim(),
        version: String(form.elements.version.value || '').trim(),
        description: String(form.elements.description.value || '').trim(),
        cover: String(form.elements.cover.value || '').trim(),
      };
      if (!data.title) {
        showFormError(form, 'Укажите название игры');
        form.elements.title.focus();
        return;
      }
      if (!/^https?:\/\//i.test(data.url)) {
        showFormError(form, 'Ссылка должна начинаться с http:// или https://');
        form.elements.url.focus();
        return;
      }
      if (data.cover && !/^https?:\/\//i.test(data.cover)) {
        showFormError(form, 'Ссылка на обложку должна начинаться с http:// или https://');
        form.elements.cover.focus();
        return;
      }
      if (data.sha256 && !/^[0-9a-fA-F]{64}$/.test(data.sha256)) {
        showFormError(form, 'SHA-256 должен состоять ровно из 64 шестнадцатеричных символов');
        form.elements.sha256.focus();
        return;
      }
      showFormError(form, '');
      const btn = form.querySelector('[data-submit]');
      await withBusy(btn, async () => {
        try {
          const res = await api.call('catalog:addManual', data);
          closeModal();
          if (res && res.key && state.view !== 'catalog') goTo('catalog');
          else if (state.view === 'catalog') renderView();
        } catch (err) {
          showFormError(form, err.message || 'Не удалось добавить игру');
        }
      });
    }
  }

  // ------------------------------------------------------------------ global listeners
  function bindEvents() {
    document.addEventListener('click', (event) => {
      const el = event.target.closest('[data-action]');
      if (!el) return;
      if (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button') {
        if (!el.disabled) playBlip('click');
      }
      handleAction(el.dataset.action, el, event);
    });

    document.addEventListener('submit', handleSubmit);

    // Image fallbacks (error events do not bubble — use capture phase).
    document.addEventListener('error', (event) => {
      const el = event.target;
      if (!(el instanceof HTMLImageElement)) return;
      const mode = el.dataset.fallback;
      if (!mode) return;
      if (mode === 'mono') {
        const host = el.closest('[data-mono-host]');
        if (host) host.classList.add('is-mono');
        el.remove();
      } else if (mode === 'hide') {
        el.remove();
      }
    }, true);

    const search = $('#search');
    search.addEventListener('input', () => {
      state.query = search.value;
      $('#search-clear').hidden = !state.query;
      renderView();
      state.sug.query = '';
      openSuggestionsForCurrentQuery();
    });
    search.addEventListener('focus', () => {
      if (state.query.trim()) openSuggestionsForCurrentQuery();
    });
    search.addEventListener('keydown', (event) => {
      const box = $('#search-suggest');
      const open = box && !box.hidden;
      if (event.key === 'ArrowDown' && open) {
        event.preventDefault();
        moveSuggestion(1);
        return;
      }
      if (event.key === 'ArrowUp' && open) {
        event.preventDefault();
        moveSuggestion(-1);
        return;
      }
      if (event.key === 'Enter' && open) {
        const items = $$('.sug-item', box);
        const idx = Number.isInteger(state.sug.index) ? state.sug.index : 0;
        const pick = items[idx] || items[0];
        if (pick) {
          event.preventDefault();
          if (pick.matches('button[data-action]')) pick.click();
          else {
            const add = pick.querySelector('.sug-add');
            if (add) add.click();
          }
          return;
        }
      }
      if (event.key === 'Escape') {
        if (open) {
          event.preventDefault();
          closeSuggestions();
          return;
        }
        if (state.query) {
          event.preventDefault();
          state.query = '';
          search.value = '';
          $('#search-clear').hidden = true;
          closeSuggestions();
          updateTopbar();
          renderView();
        }
      }
    });
    document.addEventListener('mousedown', (event) => {
      if (!state.sug.open) return;
      const wrap = $('#search-wrap');
      if (wrap && !wrap.contains(event.target)) closeSuggestions();
    });
    search.addEventListener('blur', () => {
      // Даём клику по подсказке сработать до закрытия списка.
      setTimeout(() => {
        if (!state.sug.open) return;
        const active = document.activeElement;
        const wrap = $('#search-wrap');
        if (wrap && active && wrap.contains(active)) return;
        closeSuggestions();
      }, 140);
    });

    // Умный поиск приложений: поле внутри модального окна.
    document.addEventListener('input', (event) => {
      const el = event.target;
      if (!(el instanceof HTMLInputElement)) return;
      if (el.id === 'apps-search-input') scheduleAppsSearch(el.value);
      else if (el.id === 'friend-name-input') state.friendDraft = el.value;
      else if (state.view === 'profile' && el.form && el.form.id === 'form-profile' && el.name) {
        // Черновик формы профиля переживает перерисовку по событиям.
        state.profileDraft = state.profileDraft || {};
        state.profileDraft[el.name] = el.value;
      }
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && state.modal) {
        event.preventDefault();
        closeModal();
        return;
      }
      if (event.key === 'F5' && !event.ctrlKey) {
        event.preventDefault();
        // Soft refresh of local data is handled by the main process only in dev mode.
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === 'f' || key === 'k') {
          if ($('.search') && !$('.search').hidden) {
            event.preventDefault();
            $('#search').focus();
            $('#search').select();
          }
        } else if (key === '1') { event.preventDefault(); goTo('library'); }
        else if (key === '2') { event.preventDefault(); goTo('catalog'); }
        else if (key === '3') { event.preventDefault(); goTo('downloads'); }
        else if (key === '4') { event.preventDefault(); goTo('profile'); }
        else if (key === '5') { event.preventDefault(); goTo('settings'); }
        else if (key === ',') { event.preventDefault(); goTo('settings'); }
      }
    });

    // Стрелки влево/вправо переключают вкладки настроек.
    document.addEventListener('keydown', (event) => {
      const target = event.target instanceof Element ? event.target.closest('.settings-tab') : null;
      if (!target) return;
      if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
      const tabs = $$('.settings-tab');
      const idx = tabs.indexOf(target);
      if (idx < 0) return;
      event.preventDefault();
      let next = idx;
      if (event.key === 'ArrowRight') next = (idx + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') next = 0;
      else next = tabs.length - 1;
      tabs[next].focus();
      tabs[next].click();
    });

    // Focus trap inside modal: keep Tab cycling within the dialog.
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Tab' || !state.modal) return;
      const modal = document.querySelector('.modal');
      if (!modal) return;
      const focusable = $$('button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])', modal)
        .filter((n) => n.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
  }

  // ------------------------------------------------------------------ service events
  function onEvent(ev) {
    if (!ev || !ev.type) return;
    const { type, payload } = ev;
    if (type === 'toast') {
      pushToast(payload || {});
      return;
    }
    if (type === 'settings') {
      state.settings = { ...state.settings, ...(payload || {}) };
      applyAppearance();
      updateNav();
      updateTopbar();
      if (state.view === 'settings') renderView();
      return;
    }
    if (type === 'library') {
      const prevScanning = state.scanning;
      state.library = Array.isArray(payload?.entries) ? payload.entries : (Array.isArray(payload) ? payload : state.library);
      state.scanning = Boolean(payload && payload.scanning);
      updateNav();
      updateTopbar();
      updateSidebarProfile();
      if (state.view === 'library') renderView();
      else if (state.view === 'catalog') renderView();
      else if (state.view === 'downloads') renderView();
      else if (state.view === 'profile') renderView();
      else if (state.view === 'settings' && (prevScanning !== state.scanning || state.library.length !== state._lastSettingsLibCount)) {
        state._lastSettingsLibCount = state.library.length;
        if (prevScanning !== state.scanning) renderView();
      }
      if (state.modal && state.modal.type === 'game') renderModal();
      if (state.sug.open) renderSuggestBox();
      updateLiveClocks();
      return;
    }
    if (type === 'profile') {
      state.profile = payload && typeof payload === 'object' ? payload : state.profile;
      updateSidebarProfile();
      if (state.view === 'profile') {
        // Если пользователь печатает в форме, после перерисовки возвращаем фокус и каретку на место.
        const active = document.activeElement;
        const isFriend = Boolean(active && active.id === 'friend-name-input');
        const field = active && active.form && active.form.id === 'form-profile' ? active.name : '';
        const caret = active && typeof active.selectionStart === 'number' ? active.selectionStart : null;
        renderView();
        updateTopbar();
        const target = isFriend ? $('#friend-name-input') : field ? $(`#form-profile [name="${field}"]`) : null;
        if (target) {
          target.focus();
          if (caret !== null) { try { target.setSelectionRange(caret, caret); } catch { /* ignore */ } }
        }
      }
      if (state.modal && state.modal.type === 'game') renderModal();
      return;
    }
    if (type === 'catalog') {
      state.catalog = Array.isArray(payload?.items) ? payload.items : [];
      state.sources = Array.isArray(payload?.sources) ? payload.sources : state.sources;
      updateNav();
      updateTopbar();
      if (state.view === 'catalog') renderView();
      else if (state.view === 'library') renderView();
      if (state.modal && state.modal.type === 'game') renderModal();
      return;
    }
    if (type === 'jobs') {
      state.jobs = Array.isArray(payload) ? payload : state.jobs;
      updateNav();
      updateTopbar();
      if (state.view === 'downloads') renderView();
      else if (state.view === 'catalog') renderView();
      if (state.modal && state.modal.type === 'game') renderModal();
      return;
    }
    if (type === 'launched') {
      return;
    }
  }

  // ------------------------------------------------------------------ gamepad
  function initGamepad() {
    if (gpApi) return gpApi;
    const GP = window.OrbitGamepad;
    if (!GP || typeof GP.initBrowser !== 'function') return null;
    gpApi = GP.initBrowser({
      getState: () => state,
      goTo,
      closeModal,
      closeSuggestions,
      openAppsModal: () => openModal({ type: 'apps' }),
      setSettingsTabDirect(tab) {
        if (!tab || !SETTINGS_TABS.some((t) => t.id === tab)) return;
        state.settingsTab = tab;
        if (state.view !== 'settings') {
          goTo('settings');
        } else {
          renderView();
          updateTopbar();
        }
        if (tab === 'devices') ensureDevices();
      },
    });
    return gpApi;
  }

  // ------------------------------------------------------------------ boot
  async function boot() {
    const mark = $('#brand-mark');
    if (mark) mark.innerHTML = Art.logoSvg(38);
    bindEvents();
    updateWinGlyph();
    api.onWindowState((ws) => {
      state.window = { ...state.window, ...ws };
      updateWinGlyph();
    });
    api.onEvent(onEvent);
    try {
      const data = await api.call('bootstrap');
      state.version = data.version || state.version;
      state.settings = { ...state.settings, ...(data.settings || {}) };
      state.profile = { name: 'Игрок', status: '', avatar: 0, accent: '#E2602C', friends: [], ...(data.profile || {}) };
      $$('#nav .nav-item').forEach((btn) => {
        const icon = btn.querySelector('.nav-icon');
        if (icon) icon.outerHTML = Art.navIcon(btn.dataset.view);
      });
      state.sources = data.sources || [];
      state.catalog = data.catalog || [];
      state.jobs = data.jobs || [];
      state.library = data.library || [];
      state.scanning = Boolean(data.scanning);
      state.loading = false;
      state._lastSettingsLibCount = state.library.length;
    } catch (err) {
      state.loading = false;
      state.fatal = err && err.message ? err.message : String(err);
    }
    applyAppearance();
    updateNav();
    updateSidebarProfile();
    updateTopbar();
    renderView();
    initGamepad();
    // Живые счётчики наигранного времени обновляются раз в секунду, пока запущена хотя бы одна игра.
    setInterval(() => {
      if (state.library.some((e) => e && e._running)) updateLiveClocks();
    }, 1000);
    // Прогреваем сведения об устройствах в фоне, чтобы раздел «Устройства» открывался сразу.
    setTimeout(() => {
      if (!state.devices.data && !state.devices.loading) loadDevices(false);
    }, 1800);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
