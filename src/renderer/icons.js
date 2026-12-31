/* Procedural inline SVG artwork for Orbit Launcher (no external assets). */
(function () {
  let uid = 0;

  /* Фирменный знак: планета на орбите. Наследует цвет текста, планета — акцент. */
  function logoSvg(size = 38) {
    return `
<svg width="${size}" height="${size}" viewBox="0 0 48 48" fill="none" aria-hidden="true" focusable="false">
  <ellipse cx="24" cy="24" rx="20.5" ry="7.8" transform="rotate(-24 24 24)" stroke="currentColor" stroke-width="2.4"/>
  <circle cx="24" cy="24" r="10.4" fill="var(--accent, #E9491D)"/>
  <path d="M15.2 29.6c5.2 4.2 12 3.6 17.4-1.2" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
  <circle cx="40.6" cy="11.2" r="2.8" fill="currentColor"/>
</svg>`;
  }

  /* Линейные иконки навигации: 24×24, штрих 1.7. */
  const NAV_PATHS = {
    library: '<rect x="4" y="5.5" width="16" height="13" rx="1.5"/><path d="M8.5 5.5v13"/><path d="M12 10.5h4.5"/><path d="M12 14h3"/>',
    catalog: '<path d="M5 8.5h14l-1.2 10.5H6.2L5 8.5z"/><path d="M9 8.5V7a3 3 0 0 1 6 0v1.5"/>',
    downloads: '<path d="M12 4v11"/><path d="M7.5 10.5 12 15l4.5-4.5"/><path d="M4.5 19.5h15"/>',
    profile: '<circle cx="12" cy="8.5" r="3.5"/><path d="M4.5 19.5c1.2-3.6 4-5.2 7.5-5.2s6.3 1.6 7.5 5.2"/>',
    settings: '<path d="M4 7.5h9"/><path d="M17 7.5h3"/><circle cx="15" cy="7.5" r="2"/><path d="M4 16.5h3"/><path d="M11 16.5h9"/><circle cx="9" cy="16.5" r="2"/>',
  };

  function navIcon(name) {
    const paths = NAV_PATHS[name] || NAV_PATHS.library;
    return `<svg class="nav-svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
  }

  /* Технический чертёж орбиты для тёмных плашек (hero, профиль). */
  function heroRings() {
    return `
<svg class="hero-rings" viewBox="0 0 760 420" fill="none" aria-hidden="true" focusable="false">
  <g stroke="currentColor" stroke-width="1.2">
    <circle cx="560" cy="210" r="150" opacity=".45"/>
    <circle cx="560" cy="210" r="106" opacity=".3" stroke-dasharray="2 9"/>
    <ellipse cx="560" cy="210" rx="286" ry="86" transform="rotate(-18 560 210)" opacity=".5"/>
    <ellipse cx="560" cy="210" rx="326" ry="122" transform="rotate(20 560 210)" opacity=".22"/>
    <path d="M410 118h16M410 118v16M710 302h-16M710 302v-16" opacity=".7"/>
    <path d="M560 60v-18M560 360v18M410 210h-18M710 210h18" opacity=".5"/>
  </g>
  <circle cx="560" cy="210" r="9" fill="var(--accent, #E9491D)"/>
  <circle cx="300" cy="306" r="4" fill="currentColor" opacity=".85"/>
  <circle cx="738" cy="128" r="3" fill="currentColor" opacity=".6"/>
  <circle cx="474" cy="86" r="2.4" fill="currentColor" opacity=".5"/>
  <path d="M560 210 300 306" stroke="currentColor" stroke-width="1" stroke-dasharray="2 7" opacity=".45"/>
</svg>`;
  }

  /* Кольца-орбиты на сгенерированных обложках. */
  function coverRings() {
    return `
<svg class="cover-rings" viewBox="0 0 220 300" fill="none" aria-hidden="true" focusable="false" preserveAspectRatio="xMidYMid slice">
  <g stroke="currentColor" stroke-width="1.2" opacity=".55">
    <circle cx="110" cy="128" r="78"/>
    <ellipse cx="110" cy="128" rx="104" ry="32" transform="rotate(-22 110 128)"/>
    <circle cx="110" cy="128" r="112" stroke-dasharray="2 8" opacity=".6"/>
  </g>
  <circle cx="196" cy="86" r="4" fill="currentColor" opacity=".8"/>
</svg>`;
  }

  /* Линейная иллюстрация для пустых состояний: картридж на чертежной сетке. */
  function emptyArt(kind = 'library') {
    const mark = kind === 'downloads'
      ? '<path d="M206 88v28M195 105l11 11 11-11" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>'
      : kind === 'search'
        ? '<circle cx="204" cy="104" r="10" stroke="currentColor" stroke-width="2.2"/><path d="M211.5 111.5 220 120" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'
        : '<circle cx="206" cy="112" r="12" fill="var(--accent, #E9491D)"/><ellipse cx="206" cy="112" rx="21" ry="6.8" transform="rotate(-24 206 112)" stroke="currentColor" stroke-width="1.8"/><circle cx="224.6" cy="103.8" r="2.6" fill="currentColor"/>';
    return `
<svg class="empty-art" viewBox="0 0 420 220" fill="none" aria-hidden="true" focusable="false">
  <g stroke="currentColor" stroke-width="1.3">
    <path d="M30 196h360" opacity=".3"/>
    <path d="M30 190v12M60 193v6M90 190v12M120 193v6M150 190v12M180 193v6M210 190v12M240 193v6M270 190v12M300 193v6M330 190v12M360 193v6M390 190v12" opacity=".35"/>
    <path d="M52 40h12M52 40v12M368 40h-12M368 40v12" opacity=".6"/>
    <ellipse cx="208" cy="108" rx="162" ry="52" transform="rotate(-14 208 108)" opacity=".42"/>
    <ellipse cx="208" cy="108" rx="122" ry="84" transform="rotate(24 208 108)" opacity=".2" stroke-dasharray="2 8"/>
  </g>
  <circle cx="356" cy="52" r="5" fill="var(--accent, #E9491D)"/>
  <circle cx="44" cy="124" r="2.6" fill="currentColor" opacity=".6"/>
  <g transform="rotate(-5 206 110)">
    <rect x="164" y="44" width="84" height="132" rx="9" stroke="currentColor" stroke-width="1.8" fill="var(--panel)"/>
    <path d="M164 64c0-11 9-20 20-20h44c11 0 20 9 20 20v9h-84z" fill="currentColor" opacity=".9"/>
    <rect x="176" y="86" width="60" height="54" rx="3" stroke="currentColor" stroke-width="1.4" opacity=".65"/>
    ${mark}
    <path d="M180 158h52M180 166h34" stroke="currentColor" stroke-width="1.6" opacity=".4" stroke-linecap="round"/>
  </g>
</svg>`;
  }

  /* Совместимость со старыми вызовами. */
  function ringsSvg(maxWidth = 520) {
    return `
<svg viewBox="0 0 520 360" width="${maxWidth}" fill="none" aria-hidden="true" focusable="false">
  <circle cx="340" cy="170" r="150" stroke="currentColor" stroke-opacity=".3" stroke-width="1.2"/>
  <circle cx="340" cy="170" r="112" stroke="currentColor" stroke-opacity=".15" stroke-width="1" stroke-dasharray="2 9"/>
  <ellipse cx="340" cy="170" rx="228" ry="74" stroke="currentColor" stroke-opacity=".25" stroke-width="1.2" transform="rotate(-18 340 170)"/>
</svg>`;
  }

  function planetSvg(size = 120) {
    const a = `pl${++uid}`;
    return `
<svg width="${size}" height="${size}" viewBox="0 0 160 160" fill="none" aria-hidden="true">
  <defs><linearGradient id="${a}" x1="30" y1="24" x2="136" y2="140" gradientUnits="userSpaceOnUse"><stop stop-color="#FF7A45"/><stop offset="1" stop-color="#E9491D"/></linearGradient></defs>
  <circle cx="80" cy="80" r="41" fill="url(#${a})"/>
  <ellipse cx="80" cy="80" rx="74" ry="22" stroke="currentColor" stroke-width="3" transform="rotate(-22 80 80)"/>
  <circle cx="146" cy="45" r="5" fill="currentColor"/>
</svg>`;
  }

  function monogram(title) {
    const words = String(title || '?').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return '?';
    if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
    return (words[0][0] + words[1][0]).toUpperCase();
  }

  window.OrbitArt = { logoSvg, navIcon, ringsSvg, planetSvg, emptyArt, coverRings, heroRings, monogram };
})();
