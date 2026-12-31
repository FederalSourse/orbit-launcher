'use strict';

/**
 * Встроенный каталог «Открытые игры Orbit».
 * Только свободно распространяемые open-source игры с прямыми HTTPS-ссылками
 * на официальные релизы GitHub. Контрольные суммы SHA-256 взяты из digest
 * релизов GitHub, где они опубликованы авторами.
 */
const BUILTIN_CATALOG = {
  name: 'Открытые игры Orbit',
  games: [
    {
      id: 'luanti',
      title: 'Luanti',
      tagline: 'Бесконечный мир из блоков — строй, копай, исследуй',
      description:
        'Luanti (ранее Minetest) — открытая воксельная песочница. Исследуйте процедурные миры, стройте из блоков, добывайте ресурсы и играйте по сети. В комплекте уже есть несколько игр и модов, а сообщество создаёт тысячи дополнений.',
      version: '5.18.1',
      genre: 'Песочница',
      publisher: 'Luanti Team',
      gamepad: true,
      rating: 4.7,
      tags: ['Песочница', 'Выживание', 'Кооператив', 'Геймпад'],
      size: 17822232,
      url: 'https://github.com/luanti-org/luanti/releases/download/5.18.1/luanti-5.18.1-win64.zip',
      sha256: 'f83e985f3cad0ea69bc121086a15f2fdb726f282ff5e429fe998df91fa33d2fc',
      exeHints: ['luanti.exe'],
      website: 'https://www.luanti.org/',
      license: 'LGPL-2.1+',
      theme: { from: '#2E7D32', to: '#0B3D2E', accent: '#A5D6A7' },
      artwork: { icon: 'luanti.png' },
    },
    {
      id: 'openttd',
      title: 'OpenTTD',
      tagline: 'Легендарный транспортный магнат — постройте свою империю',
      description:
        'OpenTTD — свободная реализация Transport Tycoon Deluxe. Стройте железные дороги, аэропорты, порты и автобусные сети, управляйте экономикой и конкурируйте с ИИ-компаниями. Поддерживает огромные карты, мультиплеер и сотни дополнений.',
      version: '15.2',
      genre: 'Стратегия',
      publisher: 'OpenTTD Team',
      rating: 4.8,
      tags: ['Экономика', 'Стратегия', 'Пиксель-арт', 'Мультиплеер'],
      size: 11248569,
      url: 'https://cdn.openttd.org/openttd-releases/15.2/openttd-15.2-windows-win64.zip',
      exeHints: ['openttd.exe'],
      website: 'https://www.openttd.org/',
      license: 'GPL-2.0',
      theme: { from: '#F97316', to: '#7C2D12', accent: '#FDE68A' },
      artwork: { icon: 'openttd.png' },
    },
    {
      id: 'supertux',
      title: 'SuperTux',
      tagline: 'Классический платформер о приключениях пингвина Такса',
      description:
        'SuperTux — яркий двухмерный платформер в духе Super Mario. Прыгайте по платформам, собирайте монеты, побеждайте врагов и спасайте подругу Такса Пенни от злодея Нолика. Десятки уровней, боссы и редактор уровней.',
      version: '0.7.0.1',
      genre: 'Платформер',
      publisher: 'SuperTux Team',
      gamepad: true,
      rating: 4.5,
      tags: ['Платформер', 'Ретро', 'Для детей', 'Геймпад'],
      size: 317316958,
      url: 'https://github.com/SuperTux/supertux/releases/download/v0.7.0.1/SuperTux-v0.7.0.1-win64-portable.zip',
      sha256: '0c13027f052d8978715c81bb131c33364309eec94179a408388c5bf4ed995fc9',
      exeHints: ['supertux.exe', 'supertux2.exe'],
      website: 'https://www.supertux.org/',
      license: 'GPL-3.0',
      theme: { from: '#38BDF8', to: '#1E3A8A', accent: '#FDE047' },
      artwork: { icon: 'supertux.png' },
    },
    {
      id: 'endless-sky',
      title: 'Endless Sky',
      tagline: 'Космическая сага: торговля, исследования и звёздные битвы',
      description:
        'Endless Sky — атмосферная космическая RPG и симулятор. Начните с небольшого корабля, зарабатывайте на грузоперевозках и пассажирах, исследуйте галактику, улучшайте флот и участвуйте в масштабных сражениях. Открытый мир и десятки сюжетных линий.',
      version: '0.11.4',
      genre: 'Космос',
      publisher: 'Endless Sky Team',
      rating: 4.8,
      tags: ['Космос', 'RPG', 'Открытый мир', 'Торговля'],
      size: 370965835,
      url: 'https://github.com/endless-sky/endless-sky/releases/download/v0.11.4/EndlessSky-win64-v0.11.4.zip',
      sha256: 'd795bf08472089ade412fa3d1167bb6f0ee0cb553025a930328d635de6364ccc',
      exeHints: ['endless sky.exe'],
      website: 'https://endless-sky.github.io/',
      license: 'GPL-3.0',
      theme: { from: '#6366F1', to: '#1E1B4B', accent: '#F472B6' },
      artwork: { icon: 'endless-sky.png' },
    },
    {
      id: 'openra',
      title: 'OpenRA',
      tagline: 'Стратегия в реальном времени в духе Command & Conquer',
      description:
        'OpenRA — современный открытый движок для классических RTS: Red Alert, Tiberian Dawn и Dune 2000. Стройте базы, командуйте армиями, сражайтесь с ИИ или живыми игроками по сети. Поддерживает современные разрешения и модификации.',
      version: '20250330',
      genre: 'Стратегия',
      publisher: 'OpenRA Team',
      rating: 4.6,
      tags: ['RTS', 'Стратегия', 'Мультиплеер', 'Ретро'],
      size: 73079233,
      url: 'https://github.com/OpenRA/OpenRA/releases/download/release-20250330/OpenRA-release-20250330-x64-winportable.zip',
      exeHints: ['openra.exe'],
      website: 'https://www.openra.net/',
      license: 'GPL-3.0',
      theme: { from: '#DC2626', to: '#450A0A', accent: '#FBBF24' },
      artwork: { icon: 'openra.png' },
    },
  ],
};

module.exports = { BUILTIN_CATALOG };
