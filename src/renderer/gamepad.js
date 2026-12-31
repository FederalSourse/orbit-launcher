/* Orbit Launcher — управление геймпадом (Gamepad API, стандартная раскладка). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OrbitGamepad = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Стандартная раскладка Gamepad API (Xbox / PlayStation / совместимые).
  const BTN = {
    A: 0, B: 1, X: 2, Y: 3,
    LB: 4, RB: 5, LT: 6, RT: 7,
    BACK: 8, START: 9, L3: 10, R3: 11,
    UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15, HOME: 16,
  };

  const MAIN_VIEWS = ['library', 'catalog', 'downloads', 'profile', 'settings'];
  const SETTINGS_TABS = ['devices', 'gamepad', 'look', 'games', 'about'];

  const KEY_LAYOUTS = {
    ru: {
      label: 'Рус',
      rows: [
        ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
        ['й', 'ц', 'у', 'к', 'е', 'н', 'г', 'ш', 'щ', 'з', 'х', 'ъ'],
        ['ф', 'ы', 'в', 'а', 'п', 'р', 'о', 'л', 'д', 'ж', 'э', 'ё'],
        ['я', 'ч', 'с', 'м', 'и', 'т', 'ь', 'б', 'ю'],
      ],
    },
    en: {
      label: 'Eng',
      rows: [
        ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
        ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
        ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
        ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
      ],
    },
    sym: {
      label: 'Симв',
      rows: [
        ['!', '@', '#', '$', '%', '^', '&', '*', '(', ')'],
        ['-', '_', '+', '=', '/', '\\', '|', '[', ']', '{', '}'],
        [':', ';', ',', '.', '?', '~', '<', '>', '"', "'"],
      ],
    },
  };

  const FOCUSABLE_SELECTOR = [
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'textarea:not([disabled])',
    'select:not([disabled])',
    'summary',
    'a[href]',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',');

  // ------------------------------------------------------------------ pure math (unit-testable)

  function normalizeRect(r) {
    if (!r) return null;
    const left = typeof r.left === 'number' ? r.left : Number(r.x) || 0;
    const top = typeof r.top === 'number' ? r.top : Number(r.y) || 0;
    const width = typeof r.width === 'number' ? r.width : Math.max(0, (Number(r.right) || 0) - left);
    const height = typeof r.height === 'number' ? r.height : Math.max(0, (Number(r.bottom) || 0) - top);
    return { left, top, right: left + width, bottom: top + height, width, height, x: left + width / 2, y: top + height / 2 };
  }

  /**
   * Choose the best element to focus when moving in `dir` ('left'|'right'|'up'|'down').
   * Items: array of { rect } (extra properties are returned untouched) or plain rects.
   * Returns the chosen item or null when nothing lies in that direction.
   */
  function pickDirectionalTarget(items, currentRect, dir) {
    const cur = normalizeRect(currentRect);
    if (!cur || !Array.isArray(items)) return null;
    const isX = dir === 'left' || dir === 'right';
    const sign = (dir === 'right' || dir === 'down') ? 1 : -1;
    let best = null;
    let bestScore = Infinity;
    for (const item of items) {
      const r = normalizeRect(item && item.rect ? item.rect : item);
      if (!r || r.width <= 0 || r.height <= 0) continue;
      const primaryDelta = (isX ? r.x - cur.x : r.y - cur.y) * sign;
      // Must be meaningfully in the requested direction.
      if (primaryDelta <= Math.max(3, (isX ? cur.width : cur.height) * 0.15)) continue;
      // Reject items whose body lies entirely behind us along the primary axis.
      if (isX && sign > 0 && r.right <= cur.left + 1) continue;
      if (isX && sign < 0 && r.left >= cur.right - 1) continue;
      if (!isX && sign > 0 && r.bottom <= cur.top + 1) continue;
      if (!isX && sign < 0 && r.top >= cur.bottom - 1) continue;

      const orthDelta = Math.abs(isX ? r.y - cur.y : r.x - cur.x);
      const overlap = isX
        ? Math.min(r.bottom, cur.bottom) - Math.max(r.top, cur.top)
        : Math.min(r.right, cur.right) - Math.max(r.left, cur.left);
      const orthWeight = overlap > 0 ? 0.45 : 2.6;
      const score = primaryDelta + orthDelta * orthWeight;
      if (score < bestScore - 0.001) {
        bestScore = score;
        best = item;
      }
    }
    return best;
  }

  function normalizeStick(x, y, deadzone) {
    const dz = Number.isFinite(deadzone) ? Math.min(0.9, Math.max(0, deadzone)) : 0.2;
    const nx = Number(x) || 0;
    const ny = Number(y) || 0;
    const mag = Math.hypot(nx, ny);
    if (mag < dz) return { x: 0, y: 0, magnitude: 0 };
    const scaled = (mag - dz) / (1 - dz);
    return { x: (nx / mag) * scaled, y: (ny / mag) * scaled, magnitude: scaled };
  }

  function stickDirection(nx, ny, threshold = 0.5) {
    if (Math.abs(nx) < threshold && Math.abs(ny) < threshold) return null;
    if (Math.abs(nx) >= Math.abs(ny)) return nx > 0 ? 'right' : 'left';
    return ny > 0 ? 'down' : 'up';
  }

  function cycleIndex(list, current, delta) {
    const idx = list.indexOf(current);
    const base = idx < 0 ? 0 : idx;
    return list[(base + delta % list.length + list.length) % list.length];
  }

  function shortPadName(id) {
    const raw = String(id || 'Геймпад').replace(/\s*\([^)]*\)\s*/g, ' ').replace(/controller/gi, '').replace(/\s+/g, ' ').trim();
    if (/xbox|xinput/i.test(id)) return `Xbox (${raw.slice(0, 28) || 'Wireless Controller'})`;
    if (/054c|dualshock|dualsense|playstation|wireless controller/i.test(id)) return `PlayStation (${raw.slice(0, 26) || 'Controller'})`;
    return raw.slice(0, 40) || 'Геймпад';
  }

  // ------------------------------------------------------------------ browser controller

  function initBrowser(deps) {
    if (typeof window === 'undefined' || !navigator.getGamepads) return null;

    const state = deps.getState;
    const $ = (sel, r = document) => r.querySelector(sel);
    const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    let gpMode = false;
    let activePadIndex = null;
    let prevPressed = new Array(17).fill(false);
    let heldDir = null;
    let repeatAt = 0;
    let lastFrameTime = 0;
    let lastFocusSyncAt = 0;
    let lastStatusHtml = '';
    let lastView = state().view;
    const viewHistory = [];
    let lastFocusedInputKey = null;

    // On-screen keyboard state
    const osk = { open: false, layout: 'ru', shift: false, targetSel: null, targetEl: null, lastKey: 'п', hasSubmit: false };

    // DOM overlays (outside #view and #modal-root so re-renders never destroy them)
    const bar = document.createElement('div');
    bar.className = 'gp-bar';
    bar.id = 'gp-bar';
    bar.hidden = true;
    bar.setAttribute('aria-hidden', 'true');

    const oskRoot = document.createElement('div');
    oskRoot.className = 'gp-osk';
    oskRoot.id = 'gp-osk';
    oskRoot.hidden = true;
    oskRoot.setAttribute('role', 'dialog');
    oskRoot.setAttribute('aria-modal', 'true');
    oskRoot.setAttribute('aria-label', 'Экранная клавиатура');

    const helpRoot = document.createElement('div');
    helpRoot.className = 'gp-help-backdrop';
    helpRoot.id = 'gp-help';
    helpRoot.hidden = true;

    document.body.append(bar, oskRoot, helpRoot);

    // ---------------------------------------------------------------- helpers
    function isVisible(el) {
      if (!el || !el.getClientRects || el.getClientRects().length === 0) return false;
      if (el.closest('[hidden]')) return false;
      const cs = window.getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') return false;
      const r = el.getBoundingClientRect();
      return r.width >= 4 && r.height >= 4;
    }

    function isTextInput(el) {
      if (!el || !el.tagName) return false;
      if (el.tagName === 'TEXTAREA') return true;
      if (el.tagName !== 'INPUT') return false;
      return !['checkbox', 'radio', 'button', 'submit', 'range', 'color', 'file'].includes(String(el.type || '').toLowerCase());
    }

    function isHelpOpen() { return !helpRoot.hidden; }
    function isOskOpen() { return osk.open && !oskRoot.hidden; }

    function getScope() {
      if (isHelpOpen()) return $('.gp-help-panel', helpRoot) || helpRoot;
      if (isOskOpen()) return oskRoot;
      const st = state();
      if (st.modal) return $('.modal') || document.body;
      return document.body;
    }

    function listCandidates(scope) {
      const host = scope || getScope();
      const out = [];
      for (const el of host.querySelectorAll(FOCUSABLE_SELECTOR)) {
        if (el.tabIndex < 0 || !isVisible(el)) continue;
        // When scoped to document body, never leak into overlays (handled by scope anyway).
        if (host === document.body && (el.closest('#gp-osk') || el.closest('#gp-help'))) continue;
        out.push(el);
      }
      return out;
    }

    function clearGpFocus() {
      for (const el of document.querySelectorAll('.gp-focus')) el.classList.remove('gp-focus');
    }

    function focusEl(el, withScroll = true) {
      if (!el) return;
      clearGpFocus();
      try { el.focus({ preventScroll: true }); } catch { try { el.focus(); } catch { /* ignore */ } }
      el.classList.add('gp-focus');
      if (withScroll && typeof el.scrollIntoView === 'function') {
        try { el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }); } catch { el.scrollIntoView(false); }
      }
      updateBar();
    }

    function rumble(strong = 0.05, duration = 35) {
      const s = state().settings || {};
      if (!s.gamepadVibration) return;
      const pad = currentPad();
      const actuator = pad && pad.vibrationActuator;
      if (actuator && typeof actuator.playEffect === 'function') {
        try {
          actuator.playEffect('dual-rumble', { startDelay: 0, duration, weakMagnitude: strong, strongMagnitude: strong * 0.6 }).catch(() => {});
        } catch { /* ignore */ }
      }
    }

    function setGpMode(on) {
      if (gpMode === on) return;
      gpMode = on;
      document.body.classList.toggle('gp-active', on);
      if (!on) clearGpFocus();
      updateBar();
    }

    document.addEventListener('mousedown', () => setGpMode(false), true);
    document.addEventListener('keydown', (event) => {
      // Synthetic Escape we dispatch ourselves carries __gp flag.
      if (event.__gp) return;
      setGpMode(false);
    }, true);

    // ---------------------------------------------------------------- active gamepad polling
    function allPads() {
      try { return Array.from(navigator.getGamepads() || []).filter(Boolean); } catch { return []; }
    }

    function currentPad() {
      const pads = allPads();
      if (!pads.length) return null;
      if (activePadIndex !== null) {
        const found = pads.find((p) => p.index === activePadIndex && p.connected);
        if (found) return found;
      }
      return pads[0];
    }

    function triggerValue(pad, idx) {
      const b = pad.buttons[idx];
      if (!b) return 0;
      return typeof b === 'object' ? (b.pressed ? 1 : b.value || 0) : Number(b) || 0;
    }

    // ---------------------------------------------------------------- directional navigation
    function moveFocus(dir) {
      const scope = getScope();
      const candidates = listCandidates(scope);
      if (!candidates.length) return false;
      const active = document.activeElement;
      if (!active || !candidates.includes(active)) {
        const preferred = scope.querySelector('#nav .nav-item.is-active') || scope.querySelector('[data-autofocus]') || candidates[0];
        focusEl(isVisible(preferred) ? preferred : candidates[0]);
        return true;
      }
      const curRect = active.getBoundingClientRect();
      const items = candidates.filter((el) => el !== active).map((el) => ({ el, rect: el.getBoundingClientRect() }));
      const winner = pickDirectionalTarget(items, curRect, dir);
      if (winner) {
        focusEl(winner.el);
        rumble(0.04, 22);
        return true;
      }
      return false;
    }

    function activeScrollContainer() {
      if (isHelpOpen()) return $('.gp-help-body', helpRoot) || $('.gp-help-panel', helpRoot);
      if (isOskOpen()) return $('.gp-osk-body', oskRoot) || oskRoot;
      if (state().modal) return $('.modal') || $('.modal-backdrop');
      return $('#view');
    }

    function scrollPage(dirSign) {
      const box = activeScrollContainer();
      if (!box) return;
      box.scrollBy({ top: dirSign * Math.max(160, box.clientHeight * 0.7), behavior: 'smooth' });
    }

    // ---------------------------------------------------------------- on-screen keyboard
    function findInputKey(el) {
      if (!el) return '';
      if (el.id) return `#${el.id}`;
      if (el.name && el.form && el.form.id) return `#${CSS.escape(el.form.id)} [name="${CSS.escape(el.name)}"]`;
      if (el.name) return `[name="${CSS.escape(el.name)}"]`;
      return '';
    }

    function resolveOskTarget() {
      if (osk.targetEl && osk.targetEl.isConnected) return osk.targetEl;
      if (osk.targetSel) {
        try {
          const found = document.querySelector(osk.targetSel);
          if (found) { osk.targetEl = found; return found; }
        } catch { /* ignore */ }
      }
      return null;
    }

    function oskTargetLabel(el) {
      if (!el) return 'Поле ввода';
      if (el.id === 'search') return 'Поиск игр и приложений';
      if (el.id === 'apps-search-input') return 'Поиск приложений на компьютере';
      const lab = el.closest('label')?.querySelector('.field-label');
      if (lab) return lab.textContent.replace('*', '').replace('необязательно', '').trim();
      return el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.name || 'Поле ввода';
    }

    function dispatchInput(el) {
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function oskInsertChar(ch) {
      const el = resolveOskTarget();
      if (!el) return;
      const start = typeof el.selectionStart === 'number' ? el.selectionStart : el.value.length;
      const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : el.value.length;
      el.value = el.value.slice(0, start) + ch + el.value.slice(end);
      const caret = start + ch.length;
      try { el.setSelectionRange(caret, caret); } catch { /* ignore */ }
      dispatchInput(el);
      // The input handler may have rebuilt #view (live search) — target is re-resolved on next action.
      refreshOskPreview();
      updateOskKeysActive();
    }

    function oskBackspace() {
      const el = resolveOskTarget();
      if (!el) return;
      const start = typeof el.selectionStart === 'number' ? el.selectionStart : el.value.length;
      const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : el.value.length;
      if (start === end && start > 0) {
        el.value = el.value.slice(0, start - 1) + el.value.slice(end);
        try { el.setSelectionRange(start - 1, start - 1); } catch { /* ignore */ }
      } else if (start !== end) {
        el.value = el.value.slice(0, start) + el.value.slice(end);
        try { el.setSelectionRange(start, start); } catch { /* ignore */ }
      } else {
        return;
      }
      dispatchInput(el);
      refreshOskPreview();
    }

    function oskMoveCaret(delta) {
      const el = resolveOskTarget();
      if (!el || typeof el.selectionStart !== 'number') return;
      const pos = Math.max(0, Math.min(el.value.length, el.selectionStart + delta));
      try { el.setSelectionRange(pos, pos); } catch { /* ignore */ }
      refreshOskPreview();
    }

    function oskClear() {
      const el = resolveOskTarget();
      if (!el) return;
      el.value = '';
      try { el.setSelectionRange(0, 0); } catch { /* ignore */ }
      dispatchInput(el);
      refreshOskPreview();
    }

    function oskSubmit() {
      const el = resolveOskTarget();
      closeOsk();
      if (el) {
        el.focus();
        if (el.form && typeof el.form.requestSubmit === 'function') {
          el.form.requestSubmit();
        } else if (el.id === 'search') {
          // Pick active search suggestion if the dropdown is open.
          const box = $('#search-suggest');
          const pick = box && !box.hidden ? $('.sug-item.is-active, .sug-item', box) : null;
          if (pick) pick.click();
        }
      }
    }

    function refreshOskPreview() {
      const el = resolveOskTarget();
      const prev = $('.gp-osk-preview-text', oskRoot);
      if (!prev || !el) return;
      const pos = typeof el.selectionStart === 'number' ? el.selectionStart : el.value.length;
      const before = esc(el.value.slice(0, pos));
      const after = esc(el.value.slice(pos));
      prev.innerHTML = `${before}<span class="gp-caret" aria-hidden="true"></span>${after || '<span class="gp-osk-placeholder">' + esc(el.getAttribute('placeholder') || '') + '</span>'}`;
    }

    function updateOskKeysActive() {
      const shiftBtn = $('[data-gp-k="shift"]', oskRoot);
      if (shiftBtn) shiftBtn.classList.toggle('is-on', osk.shift);
      const layoutBtn = $('[data-gp-k="layout"]', oskRoot);
      if (layoutBtn) layoutBtn.textContent = KEY_LAYOUTS[osk.layout].label;
    }

    function renderOskKeys(focusKey) {
      const host = $('.gp-osk-keys', oskRoot);
      if (!host) return;
      const layout = KEY_LAYOUTS[osk.layout] || KEY_LAYOUTS.ru;
      const isLetter = (k) => /[a-zа-яё]/i.test(k);
      let html = '';
      html += layout.rows.map((row) => `<div class="gp-osk-row">${row.map((ch) => {
        const out = osk.shift && isLetter(ch) ? ch.toUpperCase() : ch;
        return `<button type="button" class="gp-key" data-gp-k="char:${esc(ch)}" tabindex="-1">${esc(out)}</button>`;
      }).join('')}</div>`).join('');
      html += `
        <div class="gp-osk-row gp-osk-row-actions">
          <button type="button" class="gp-key gp-key-sm ${osk.shift ? 'is-on' : ''}" data-gp-k="shift" tabindex="-1">⇧ <span>Регистр</span></button>
          <button type="button" class="gp-key gp-key-sm" data-gp-k="layout" tabindex="-1">${KEY_LAYOUTS[osk.layout].label}</button>
          <button type="button" class="gp-key gp-key-sm" data-gp-k="left" tabindex="-1" aria-label="Курсор влево">←</button>
          <button type="button" class="gp-key gp-key-sm" data-gp-k="right" tabindex="-1" aria-label="Курсор вправо">→</button>
          <button type="button" class="gp-key gp-key-space" data-gp-k="space" tabindex="-1">Пробел</button>
          <button type="button" class="gp-key gp-key-sm" data-gp-k="backspace" tabindex="-1" aria-label="Стереть">⌫</button>
          <button type="button" class="gp-key gp-key-sm" data-gp-k="clear" tabindex="-1">Очистить</button>
          <button type="button" class="gp-key gp-key-sm gp-key-primary" data-gp-k="done" tabindex="-1">Готово</button>
        </div>`;
      if (osk.hasSubmit) {
        html += `<div class="gp-osk-row gp-osk-row-submit"><button type="button" class="gp-key gp-key-submit" data-gp-k="submit" tabindex="-1">Ввод (отправить форму) ⏎</button></div>`;
      }
      host.innerHTML = html;
      refreshOskPreview();
      if (focusKey) {
        const btn = $(`[data-gp-k="${CSS.escape(focusKey)}"]`, host);
        if (btn) focusEl(btn, true);
      }
    }

    oskRoot.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-gp-k]');
      if (!btn) return;
      const k = btn.dataset.gpK;
      if (k.startsWith('char:')) {
        let ch = k.slice(5);
        if (osk.shift && /[a-zа-яё]/i.test(ch)) ch = ch.toUpperCase();
        oskInsertChar(ch);
        if (osk.shift) { osk.shift = false; renderOskKeys(`char:${k.slice(5)}`); }
      } else if (k === 'space') oskInsertChar(' ');
      else if (k === 'backspace') oskBackspace();
      else if (k === 'clear') oskClear();
      else if (k === 'left') oskMoveCaret(-1);
      else if (k === 'right') oskMoveCaret(1);
      else if (k === 'shift') {
        osk.shift = !osk.shift;
        const activeKey = document.activeElement?.dataset?.gpK;
        renderOskKeys(activeKey || 'shift');
      } else if (k === 'layout') {
        osk.layout = cycleIndex(['ru', 'en', 'sym'], osk.layout, 1);
        renderOskKeys('layout');
      } else if (k === 'done') {
        closeOsk();
      } else if (k === 'submit') {
        oskSubmit();
      }
    });

    oskRoot.addEventListener('mousedown', (e) => e.preventDefault(), true);

    function openOsk(inputEl) {
      if (!inputEl || !isTextInput(inputEl)) return;
      osk.targetEl = inputEl;
      osk.targetSel = findInputKey(inputEl);
      osk.open = true;
      osk.hasSubmit = Boolean(inputEl.form && inputEl.form.querySelector('[type="submit"], [data-submit]'));
      lastFocusedInputKey = osk.targetSel;
      oskRoot.hidden = false;
      oskRoot.innerHTML = `
        <div class="gp-osk-head">
          <div class="gp-osk-title">
            <span class="gp-osk-badge">ABC</span>
            <div><strong>Экранная клавиатура</strong><span class="gp-osk-target">${esc(oskTargetLabel(inputEl))}</span></div>
          </div>
          <button type="button" class="gp-key gp-key-sm" data-gp-k="done" tabindex="-1">Закрыть</button>
        </div>
        <div class="gp-osk-preview"><div class="gp-osk-preview-text"></div></div>
        <div class="gp-osk-body"><div class="gp-osk-keys"></div></div>
        <div class="gp-osk-legend">
          <span><kbd>A</kbd> Ввести</span><span><kbd>B</kbd> Закрыть</span><span><kbd>LB</kbd>/<kbd>RB</kbd> Язык</span>
          <span><kbd>LT</kbd> Регистр</span><span><kbd>RT</kbd> ⌫</span><span><kbd>Стик</kbd>/<kbd>Крест</kbd> По клавишам</span>
        </div>`;
      document.body.classList.add('gp-osk-open');
      updateBar();
      const preferred = $(`[data-gp-k="char:${CSS.escape(osk.lastKey)}"]`, oskRoot) ? osk.lastKey : (KEY_LAYOUTS[osk.layout].rows[2] || KEY_LAYOUTS[osk.layout].rows[1])[4];
      renderOskKeys(`char:${preferred || 'a'}`);
    }

    function closeOsk() {
      if (!osk.open) return;
      const target = resolveOskTarget();
      osk.open = false;
      oskRoot.hidden = true;
      oskRoot.innerHTML = '';
      document.body.classList.remove('gp-osk-open');
      const targetStill = target && target.isConnected;
      if (targetStill) focusEl(target, true);
      else if (lastFocusedInputKey) {
        const again = document.querySelector(lastFocusedInputKey);
        if (again) focusEl(again, true);
      }
      updateBar();
    }

    // ---------------------------------------------------------------- help overlay
    function renderHelp() {
      helpRoot.innerHTML = `
        <div class="gp-help-panel" role="dialog" aria-modal="true" aria-labelledby="gp-help-title" tabindex="-1">
          <div class="gp-help-head">
            <div>
              <h2 id="gp-help-title">Управление геймпадом</h2>
              <p class="gp-help-sub" id="gp-help-pad-name">${esc(currentPad() ? shortPadName(currentPad().id) : 'Геймпад не подключён, подключите USB или Bluetooth и нажмите любую кнопку')}</p>
            </div>
            <button type="button" class="btn btn-soft btn-md" data-gp-help-close>Закрыть (B)</button>
          </div>
          <div class="gp-help-body">
            <div class="gp-bind-grid">
              <div class="gp-bind"><span class="gp-keys"><kbd class="gp-c-a">A</kbd></span><div><strong>Выбрать / нажать</strong><span>Нажимает кнопку, открывает игру; в текстовом поле открывает клавиатуру</span></div></div>
              <div class="gp-bind"><span class="gp-keys"><kbd class="gp-c-b">B</kbd></span><div><strong>Назад / закрыть</strong><span>Закрывает окно, подсказки поиска, клавиатуру или возвращает в предыдущий раздел</span></div></div>
              <div class="gp-bind"><span class="gp-keys"><kbd class="gp-c-x">X</kbd></span><div><strong>Поиск</strong><span>Открывает поиск игр и сразу включает клавиатуру (или окно «Приложения»)</span></div></div>
              <div class="gp-bind"><span class="gp-keys"><kbd class="gp-c-y">Y</kbd></span><div><strong>Клавиатура</strong><span>Включает экранную клавиатуру для выбранного поля ввода</span></div></div>
              <div class="gp-bind"><span class="gp-keys"><kbd>LB</kbd><kbd>RB</kbd></span><div><strong>Переключение разделов</strong><span>Меняет раздел лаунчера; в «Настройках» переключает вкладки; в клавиатуре, язык</span></div></div>
              <div class="gp-bind"><span class="gp-keys"><kbd>LT</kbd><kbd>RT</kbd></span><div><strong>Прокрутка страницы</strong><span>Листает страницу или модальное окно вверх и вниз</span></div></div>
              <div class="gp-bind"><span class="gp-keys"><kbd>Стик</kbd><kbd>Крест</kbd></span><div><strong>Перемещение фокуса</strong><span>Ходит по всем кнопкам, карточкам, чипам, переключателям и полям (левый стик)</span></div></div>
              <div class="gp-bind"><span class="gp-keys"><kbd>R-Стик</kbd></span><div><strong>Плавная прокрутка</strong><span>Правый стик плавно листает текущий список, пока вы его наклоняете</span></div></div>
              <div class="gp-bind"><span class="gp-keys"><kbd>View</kbd></span><div><strong>Приложения</strong><span>Открывает окно поиска приложений Windows (или закрывает текущее окно)</span></div></div>
              <div class="gp-bind"><span class="gp-keys"><kbd>Start</kbd></span><div><strong>Эта справка</strong><span>Показывает или скрывает шпаргалку по кнопкам геймпада</span></div></div>
              <div class="gp-bind"><span class="gp-keys"><kbd>L3</kbd></span><div><strong>В начало списка</strong><span>Фокус на первый элемент текущего окна или списка</span></div></div>
              <div class="gp-bind"><span class="gp-keys"><kbd>R3</kbd></span><div><strong>Клавиатура</strong><span>Быстрый вызов экранной клавиатуры для текущего поля</span></div></div>
            </div>
            <div class="gp-quick-title">Быстрый переход</div>
            <div class="gp-quick-row">
              <button type="button" class="btn btn-soft btn-md" data-gp-go="library">Библиотека</button>
              <button type="button" class="btn btn-soft btn-md" data-gp-go="catalog">Магазин</button>
              <button type="button" class="btn btn-soft btn-md" data-gp-go="downloads">Загрузки</button>
              <button type="button" class="btn btn-soft btn-md" data-gp-go="profile">Профиль</button>
              <button type="button" class="btn btn-soft btn-md" data-gp-go="gp-settings">Настройки геймпада</button>
            </div>
          </div>
        </div>`;
    }

    helpRoot.addEventListener('click', (event) => {
      if (event.target === helpRoot || event.target.closest('[data-gp-help-close]')) {
        closeHelp();
        return;
      }
      const go = event.target.closest('[data-gp-go]');
      if (go) {
        const dest = go.dataset.gpGo;
        closeHelp();
        if (dest === 'gp-settings') {
          goSettingsTab('gamepad');
        } else {
          deps.goTo(dest);
          focusSidebarFor(dest);
        }
      }
    });
    helpRoot.addEventListener('mousedown', (e) => e.preventDefault(), true);

    function openHelp() {
      renderHelp();
      helpRoot.hidden = false;
      focusEl($('.gp-help-panel [data-gp-help-close]', helpRoot) || $('.gp-help-panel', helpRoot));
      updateBar();
    }

    function closeHelp() {
      helpRoot.hidden = true;
      helpRoot.innerHTML = '';
      updateBar();
      if (state().modal) {
        const modal = $('.modal');
        if (modal) {
          const first = $('.modal [data-autofocus]', modal) || $('.modal button:not([disabled])', modal);
          if (first) focusEl(first, false);
        }
      }
    }

    // ---------------------------------------------------------------- bar
    let lastBarSig = '';
    function updateBar() {
      const st = state();
      const s = st.settings || {};
      const pad = currentPad();
      const show = Boolean(s.gamepadEnabled !== false && s.gamepadHints !== false && pad && !isOskOpen());
      let html = '';
      if (show) {
        let hints;
        if (isHelpOpen()) {
          hints = [['A', 'a', 'Выбрать'], ['B', 'b', 'Закрыть справку']];
        } else if (st.modal) {
          hints = [['A', 'a', 'Выбрать'], ['B', 'b', 'Закрыть окно'], ['X', 'x', 'Поиск / клавиатура'], ['Стик', '', 'Прокрутка'], ['Start', '', 'Справка']];
        } else if (isTextInput(document.activeElement)) {
          hints = [['A', 'a', 'Ввести текст'], ['Y', 'y', 'Клавиатура'], ['B', 'b', 'Снять фокус'], ['LB/RB', '', st.view === 'settings' ? 'Вкладки' : 'Разделы']];
        } else {
          hints = [
            ['A', 'a', 'Выбрать'], ['B', 'b', 'Назад'], ['X', 'x', 'Поиск'], ['Y', 'y', 'Клавиатура'],
            ['LB/RB', '', st.view === 'settings' ? 'Вкладки' : 'Разделы'], ['Start', '', 'Справка'],
          ];
        }
        html = hints.map(([k, cls, label]) => `<span class="gp-hint"><kbd class="gp-kbd${cls ? ' gp-c-' + cls : ''}">${esc(k)}</kbd><span>${esc(label)}</span></span>`).join('');
      }
      const sig = show ? html : '';
      if (sig === lastBarSig) return;
      lastBarSig = sig;
      bar.hidden = !show;
      document.documentElement.style.setProperty('--gp-bar-h', show ? '58px' : '0px');
      if (!show) return;
      bar.innerHTML = html;
      bar.dataset.sig = html;
    }

    // ---------------------------------------------------------------- navigation helpers
    function focusSidebarFor(view) {
      const btn = $(`#nav .nav-item[data-view="${CSS.escape(view)}"]`);
      if (btn) focusEl(btn, false);
    }

    function goSettingsTab(tab) {
      if (state().view !== 'settings') deps.goTo('settings');
      const btn = $(`[data-action="set-settings-tab"][data-tab="${CSS.escape(tab)}"]`);
      if (btn) {
        focusEl(btn, false);
        btn.click();
      } else if (state().settingsTab !== tab) {
        deps.setSettingsTabDirect(tab);
      }
    }

    function switchBumper(delta) {
      const st = state();
      if (st.modal) return;
      if (st.view === 'settings') {
        const next = cycleIndex(SETTINGS_TABS, st.settingsTab, delta);
        goSettingsTab(next);
        rumble(0.06, 30);
      } else {
        const next = cycleIndex(MAIN_VIEWS, st.view, delta);
        deps.goTo(next);
        focusSidebarFor(next);
        rumble(0.06, 30);
      }
    }

    function goBack() {
      if (isHelpOpen()) { closeHelp(); return; }
      if (isOskOpen()) { closeOsk(); return; }
      if (state().sug && state().sug.open && deps.closeSuggestions) { deps.closeSuggestions(); return; }
      if (state().modal) { deps.closeModal(); return; }
      const active = document.activeElement;
      if (isTextInput(active)) {
        active.blur();
        focusSidebarFor(state().view);
        return;
      }
      if (viewHistory.length) {
        const prev = viewHistory.pop();
        deps.goTo(prev);
        focusSidebarFor(prev);
      } else if (state().view !== 'library') {
        deps.goTo('library');
        focusSidebarFor('library');
      } else {
        focusSidebarFor('library');
      }
    }

    function pressA() {
      const active = document.activeElement;
      const scope = getScope();
      if (isTextInput(active)) {
        openOsk(active);
        rumble(0.08, 40);
        return;
      }
      const candidates = listCandidates(scope);
      if (active && candidates.includes(active)) {
        active.click();
        rumble(0.08, 35);
      } else {
        moveFocus('down');
      }
    }

    function openSearchWithKeyboard() {
      if (state().modal) {
        const inModal = $('.modal #apps-search-input');
        if (inModal) openOsk(inModal);
        return;
      }
      const wrap = $('#search-wrap');
      const input = $('#search');
      if (input && wrap && isVisible(input) && !wrap.hidden) {
        focusEl(input);
        openOsk(input);
      } else if (deps.openAppsModal) {
        deps.openAppsModal();
        setTimeout(() => {
          const ai = $('#apps-search-input');
          if (ai) openOsk(ai);
        }, 80);
      }
    }

    function openKeyboardSmart() {
      const active = document.activeElement;
      if (isTextInput(active)) { openOsk(active); return; }
      const scope = getScope();
      const first = Array.from(scope.querySelectorAll('input, textarea')).find((el) => isTextInput(el) && isVisible(el));
      if (first) { focusEl(first); openOsk(first); }
      else openSearchWithKeyboard();
    }

    // ---------------------------------------------------------------- per-button dispatch
    function handleButtonDown(index) {
      setGpMode(true);
      if (index === BTN.START) {
        if (isHelpOpen()) closeHelp();
        else if (isOskOpen()) closeOsk();
        else openHelp();
        rumble(0.1, 45);
        return;
      }
      if (isHelpOpen()) {
        if (index === BTN.A) pressA();
        else if (index === BTN.B || index === BTN.BACK) closeHelp();
        return;
      }
      if (isOskOpen()) {
        if (index === BTN.A) {
          const active = document.activeElement;
          if (active && active.dataset && active.dataset.gpK) active.click();
        } else if (index === BTN.B || index === BTN.BACK || index === BTN.Y) closeOsk();
        else if (index === BTN.LB) { osk.layout = cycleIndex(['ru', 'en', 'sym'], osk.layout, -1); renderOskKeys('layout'); }
        else if (index === BTN.RB) { osk.layout = cycleIndex(['ru', 'en', 'sym'], osk.layout, 1); renderOskKeys('layout'); }
        else if (index === BTN.LT) { osk.shift = !osk.shift; renderOskKeys('shift'); }
        else if (index === BTN.RT) oskBackspace();
        return;
      }

      if (index === BTN.A) pressA();
      else if (index === BTN.B) goBack();
      else if (index === BTN.X) openSearchWithKeyboard();
      else if (index === BTN.Y) openKeyboardSmart();
      else if (index === BTN.LB) switchBumper(-1);
      else if (index === BTN.RB) switchBumper(1);
      else if (index === BTN.LT) scrollPage(-1);
      else if (index === BTN.RT) scrollPage(1);
      else if (index === BTN.BACK) {
        if (state().modal) deps.closeModal();
        else if (deps.openAppsModal) deps.openAppsModal();
      } else if (index === BTN.L3) {
        const scope = getScope();
        const inView = state().modal ? $('.modal button:not([disabled])') : $('#view button:not([disabled])');
        focusEl(inView || listCandidates(scope)[0]);
      } else if (index === BTN.R3) {
        openKeyboardSmart();
      }
    }

    // ---------------------------------------------------------------- settings live status card
    const STATUS_BTN_LABELS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Start', 'L3', 'R3', '↑', '↓', '←', '→', 'Home'];
    function statusCardHtml(pads) {
      if (!pads.length) {
        return `<div class="gp-pad-empty">
          <div><strong>Геймпад пока не подключён</strong><p>Подключите контроллер по USB или Bluetooth и нажмите любую кнопку, статус обновится сам. Проверить раскладку можно в справке (кнопка Start).</p></div>
        </div>`;
      }
      return pads.map((pad) => {
        const axes = Array.from(pad.axes || []).slice(0, 4);
        const btns = Array.from(pad.buttons || []).slice(0, 17);
        return `<div class="gp-pad-card">
          <div class="gp-pad-card-head">
            <span class="gp-pad-dot"></span>
            <div><strong>${esc(shortPadName(pad.id))}</strong><span>Индекс ${pad.index}, ${esc(pad.mapping === 'standard' ? 'стандартная раскладка' : 'пользовательская раскладка')}, кнопок: ${btns.length}, осей: ${(pad.axes || []).length}</span></div>
          </div>
          <div class="gp-pad-btns">${STATUS_BTN_LABELS.map((label, i) => {
            const on = btns[i] && (btns[i].pressed || btns[i].value > 0.5);
            return `<span class="gp-pad-btn ${on ? 'is-pressed' : ''}">${label}</span>`;
          }).join('')}</div>
          <div class="gp-pad-axes">${['X', 'Y', 'RX', 'RY'].map((axisLabel, i) => {
            const val = axes[i] || 0;
            const pct = Math.round(((val + 1) / 2) * 100);
            return `<div class="gp-pad-axis"><span>${axisLabel}</span><div class="gp-axis-bar"><i style="left:${pct}%"></i></div></div>`;
          }).join('')}</div>
        </div>`;
      }).join('');
    }

    // ---------------------------------------------------------------- main loop
    function loop(now) {
      try {
        step(now);
      } catch (err) {
        if (window.console && console.error) console.error('[gamepad]', err);
      }
      requestAnimationFrame(loop);
    }

    function step(now) {
      const dt = lastFrameTime ? Math.min(0.1, (now - lastFrameTime) / 1000) : 0.016;
      lastFrameTime = now;
      const st = state();
      const s = st.settings || {};

      // Track view transitions for B = back
      if (st.view !== lastView) {
        if (lastView && viewHistory[viewHistory.length - 1] !== lastView) viewHistory.push(lastView);
        if (viewHistory.length > 30) viewHistory.shift();
        lastView = st.view;
      }

      const pads = allPads();
      updateBar();
      const pad = currentPad();
      if (!pad) {
        prevPressed.fill(false);
        heldDir = null;
        if (isOskOpen() && !document.activeElement?.isConnected) { /* keep OSK */ }
        updateBar();
        return;
      }

      // Update live card in Settings -> Геймпад (non-focusable DOM only)
      if (st.view === 'settings' && st.settingsTab === 'gamepad') {
        const card = $('#gp-status-card');
        if (card) {
          const html = statusCardHtml(pads);
          if (html !== lastStatusHtml) {
            card.innerHTML = html;
            lastStatusHtml = html;
          }
        }
        const helpSub = isHelpOpen() ? $('#gp-help-pad-name') : null;
        if (helpSub) helpSub.textContent = shortPadName(pad.id);
      }

      if (s.gamepadEnabled === false) return;

      // Active pad tracking: a different pad pressing a button takes over
      for (const p of pads) {
        const anyBtn = Array.from(p.buttons || []).some((b) => (typeof b === 'object' ? b.pressed || b.value > 0.5 : b > 0.5));
        if (anyBtn && activePadIndex !== p.index) {
          activePadIndex = p.index;
          prevPressed.fill(false);
          updateBar();
          break;
        }
      }
      const padNow = currentPad() || pad;

      const pressed = padNow.buttons.map((b) => Boolean(typeof b === 'object' ? b.pressed || b.value > 0.5 : b > 0.5));
      const just = (i) => Boolean(pressed[i] && !prevPressed[i]);

      // Compute navigation direction from D-pad or left stick
      const dz = Number(s.gamepadDeadzone) || 0.2;
      const stick = normalizeStick(padNow.axes[0], padNow.axes[1], dz);
      let dir = null;
      if (pressed[BTN.UP]) dir = 'up';
      else if (pressed[BTN.DOWN]) dir = 'down';
      else if (pressed[BTN.LEFT]) dir = 'left';
      else if (pressed[BTN.RIGHT]) dir = 'right';
      else dir = stickDirection(stick.x, stick.y, 0.5);

      if (dir !== heldDir) {
        heldDir = dir;
        if (dir) {
          setGpMode(true);
          moveFocus(dir);
          repeatAt = now + 340;
        }
      } else if (dir && now >= repeatAt) {
        moveFocus(dir);
        repeatAt = now + 115;
      }

      // Right stick smooth scrolling
      const rStick = normalizeStick(padNow.axes[2], padNow.axes[3], Math.max(0.12, dz * 0.8));
      if (Math.abs(rStick.y) > 0.1) {
        const box = activeScrollContainer();
        if (box) {
          box.scrollTop += rStick.y * 1200 * dt;
          if (!gpMode) setGpMode(true);
        }
      }

      // Digital button edges (LT/RT also trigger on analog value)
      if (padNow.buttons[BTN.LT] && triggerValue(padNow, BTN.LT) > 0.6) pressed[BTN.LT] = true;
      if (padNow.buttons[BTN.RT] && triggerValue(padNow, BTN.RT) > 0.6) pressed[BTN.RT] = true;

      for (let i = 0; i <= BTN.HOME; i++) {
        if (pressed[i] && !prevPressed[i]) handleButtonDown(i);
      }
      prevPressed = pressed;

      // Keep .gp-focus attached to the live active element after re-renders
      if (gpMode && now - lastFocusSyncAt > 250) {
        lastFocusSyncAt = now;
        const active = document.activeElement;
        if (active && active.classList && !active.classList.contains('gp-focus') && !isTextInput(active) && active !== document.body) {
          if (getScope().contains(active)) focusEl(active, false);
        }
        updateBar();
      }
    }

    window.addEventListener('gamepadconnected', (ev) => {
      if (ev.gamepad) activePadIndex = ev.gamepad.index;
      updateBar();
    });
    window.addEventListener('gamepaddisconnected', () => {
      if (!currentPad()) {
        activePadIndex = null;
        heldDir = null;
        prevPressed.fill(false);
      }
      updateBar();
    });

    // Expose hooks for tests and live settings UI
    const api = {
      openOskFor: openOsk,
      openHelp,
      closeHelp,
      openOskForSelector(sel) {
        const el = document.querySelector(sel);
        if (el) openOsk(el);
      },
      statusCardHtml() { return statusCardHtml(allPads()); },
      isOskOpen,
      isHelpOpen,
      moveFocus,
      handleButtonDown,
    };

    requestAnimationFrame(loop);
    return api;
  }

  return {
    BTN,
    MAIN_VIEWS,
    SETTINGS_TABS,
    KEY_LAYOUTS,
    FOCUSABLE_SELECTOR,
    normalizeRect,
    pickDirectionalTarget,
    normalizeStick,
    stickDirection,
    cycleIndex,
    shortPadName,
    initBrowser,
  };
});
