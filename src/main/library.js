'use strict';

const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { parseVdf, getCI, collectLibraryPaths } = require('./vdf');
const { shortHash, sanitizeDirname } = require('./util');

const STEAM_CDN = 'https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps';

const GAME_WORDS = [
  'beamng', 'gta', 'grand theft', 'forza', 'red dead', 'cyberpunk', 'witcher', 'euro truck', 'american truck',
  'assetto', 'counter-strike', 'counter strike', 'cs2', 'csgo', 'dota', 'minecraft', 'roblox', 'valorant',
  'league of legends', 'fortnite', 'pubg', 'apex', 'genshin', 'fallout', 'skyrim', 'elden', 'dark souls',
  'batman', 'spider-man', 'spiderman', 'fifa', 'ea sports', 'call of duty', 'warzone', 'tarkov', 'world of tanks',
  'war thunder', 'crossout', 'stalker', 's.t.a.l.k.e.r', 'metro', 'hitman', 'tomb raider', 'resident evil',
  'god of war', 'horizon', 'sims', 'cities', 'civilization', 'age of empires', 'starfield', 'hogwarts', 'baldur',
  'palworld', 'helldivers', 'lethal company', 'phasmophobia', 'among us', 'rust', 'ark', 'terraria', 'stardew',
  'hollow knight', 'hades', 'cuphead', 'undertale', 'doom', 'quake', 'portal', 'half-life', 'team fortress',
  'hearthstone', 'overwatch', 'diablo', 'warcraft', 'starcraft', 'ghost of tsushima', 'days gone', 'detroit',
  'death stranding', 'uncharted', 'last of us', 'ratchet', 'returnal', 'sackboy', 'far cry', 'watch dogs',
  'division', 'destiny', 'borderlands', 'bioshock', 'dishonored', 'mafia', 'saints row', 'just cause', 'control',
  'alan wake', 'quantum break', 'ori and', 'nioh', 'sekiro', 'bloodborne', 'monster hunter', 'street fighter',
  'tekken', 'mortal kombat', 'need for speed', 'dirt', 'f1 ', 'rally', 'snowrunner', 'euro fishing', 'russian fishing',
  'my summer car', 'garry', 'half sword', 'schedule i', 'repo', 'content warning', 'peak', 'buckshot', 'inscryption',
];

const EXCLUDE_EXE = /(unins|setup|install|redist|dxsetup|vcredist|crash|report|updater|update|patcher|server|dedicated|editor|sdk|tool|benchmark|config|register|support\.exe|dxdiag|helper|overlay|eac|battleye|easyanticheat)/i;

const EXCLUDE_SHORTCUT = /(uninstall|remove|удал|деинст|readme|прочитать|help|справк|website|сайт|support|поддержк|documentation|документац|manual|руководств|activate|активац|repair|восстанов|updater|обновлен)/i;

function depthOf(root, file) {
  return path.relative(root, file).split(path.sep).length - 1;
}

/** Collect candidate executables under `root` up to `maxDepth`. */
function listExecutables(root, maxDepth = 3, limit = 600) {
  const out = [];
  let visited = 0;
  const walk = (dir, depth) => {
    if (depth > maxDepth || out.length >= limit) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (out.length >= limit || visited > 20000) return;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (['_commonredist', 'redist', 'redistributables', 'directx', 'support', 'tools', 'docs', 'locales', 'localization', 'mods', 'content', 'data'].includes(entry.name.toLowerCase())) continue;
        walk(full, depth + 1);
      } else if (entry.isFile() && /\.exe$/i.test(entry.name)) {
        visited += 1;
        out.push(full);
      }
    }
  };
  walk(root, 0);
  return out;
}

function scoreExecutable(root, exePath, hints = [], title = '') {
  const base = path.basename(exePath).toLowerCase();
  const depth = depthOf(root, exePath);
  let score = 100 - depth * 12;
  if (EXCLUDE_EXE.test(base)) score -= 120;
  for (const hint of hints || []) {
    if (base === String(hint).toLowerCase()) score += 140;
    else if (base.includes(String(hint).toLowerCase().replace(/\.exe$/, ''))) score += 90;
  }
  for (const token of String(title || '').toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 3)) {
    if (base.includes(token)) score += 35;
  }
  if (base.length <= 24) score += 4;
  return score;
}

/** Find the most likely game executable in an install directory. */
function findExecutable(root, { hints = [], title = '' } = {}) {
  const exes = listExecutables(root, 4);
  if (!exes.length) return '';
  let best = null;
  for (const exe of exes) {
    const score = scoreExecutable(root, exe, hints, title);
    if (!best || score > best.score) best = { exe, score };
  }
  if (!best || best.score < 0) return '';
  // Never launch obviously non-game binaries.
  if (EXCLUDE_EXE.test(path.basename(best.exe)) && best.score < 60) return '';
  return best.exe;
}

/** Detect Steam root folders from registry and common locations. */
function detectSteamRoots() {
  const roots = new Set();
  const candidates = [
    'C:\\Program Files (x86)\\Steam',
    'C:\\Program Files\\Steam',
    'C:\\Steam',
    'C:\\SteamLibrary',
  ];
  try {
    const reg = require('node:child_process').execFileSync(
      'reg.exe',
      ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'],
      { encoding: 'utf8', windowsHide: true, timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] }
    );
    const m = /SteamPath\s+REG_\w+\s+(.+)/i.exec(reg);
    if (m && m[1]) candidates.push(m[1].trim().replace(/\//g, '\\'));
  } catch {
    /* registry key may not exist */
  }
  try {
    const reg = require('node:child_process').execFileSync(
      'reg.exe',
      ['query', 'HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', '/v', 'InstallPath'],
      { encoding: 'utf8', windowsHide: true, timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] }
    );
    const m = /InstallPath\s+REG_\w+\s+(.+)/i.exec(reg);
    if (m && m[1]) candidates.push(m[1].trim().replace(/\//g, '\\'));
  } catch {
    /* ignore */
  }
  for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
    candidates.push(`${letter}:\\SteamLibrary`, `${letter}:\\Steam`, `${letter}:\\Games\\SteamLibrary`, `${letter}:\\SteamLibrary\\Steam`);
  }
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) roots.add(path.resolve(candidate));
    } catch {
      /* ignore */
    }
  }
  return [...roots];
}

function manifestSizeThumb(appid) {
  return {
    cover: `${STEAM_CDN}/${appid}/library_600x900_2x.jpg`,
    hero: `${STEAM_CDN}/${appid}/library_hero.jpg`,
    logo: `${STEAM_CDN}/${appid}/logo.png`,
  };
}

/** Read all installed Steam games from every discovered library. */
function detectSteamGames() {
  const results = [];
  const seen = new Set();
  const roots = detectSteamRoots();
  const steamappsDirs = new Set();
  for (const root of roots) {
    const direct = path.join(root, 'steamapps');
    if (fs.existsSync(direct)) steamappsDirs.add(direct);
    const vdfPath = path.join(direct, 'libraryfolders.vdf');
    if (fs.existsSync(vdfPath)) {
      try {
        const parsed = parseVdf(fs.readFileSync(vdfPath, 'utf8'));
        for (const lib of collectLibraryPaths(parsed)) {
          const apps = path.join(lib, 'steamapps');
          if (fs.existsSync(apps)) steamappsDirs.add(apps);
        }
      } catch {
        /* ignore broken vdf */
      }
    }
  }
  for (const appsDir of steamappsDirs) {
    let files = [];
    try {
      files = fs.readdirSync(appsDir).filter((f) => /^appmanifest_\d+\.acf$/i.test(f));
    } catch {
      continue;
    }
    for (const file of files) {
      let parsed;
      try {
        parsed = parseVdf(fs.readFileSync(path.join(appsDir, file), 'utf8'));
      } catch {
        continue;
      }
      const state = parsed && parsed.AppState ? parsed.AppState : parsed;
      if (!state || typeof state !== 'object') continue;
      const appid = String(getCI(state, 'appid') || (file.match(/\d+/) || [''])[0]);
      const name = String(getCI(state, 'name') || '').trim();
      const installdir = String(getCI(state, 'installdir') || '').trim();
      const flags = Number(getCI(state, 'StateFlags') || 0);
      if (!appid || !name || !installdir) continue;
      if ((flags & 4) === 0) continue; // not fully installed
      const dir = path.join(appsDir, 'common', installdir);
      if (!fs.existsSync(dir)) continue;
      const key = `steam:${appid}`;
      if (seen.has(key)) continue;
      const exe = findExecutable(dir, { hints: [`${name}.exe`], title: name });
      if (!exe) continue;
      const exeBase = path.basename(exe).toLowerCase();
      if (EXCLUDE_EXE.test(exeBase)) continue;
      seen.add(key);
      let size = Number(getCI(state, 'SizeOnDisk') || 0);
      if (!Number.isFinite(size) || size <= 0) size = 0;
      const lastPlayedSec = Number(getCI(state, 'LastPlayed') || 0);
      results.push({
        key,
        origin: 'steam',
        appid,
        gameId: `steam-${appid}`,
        sourceId: 'steam',
        title: name,
        exe,
        args: [],
        dir: path.dirname(exe),
        sizeOnDisk: size,
        lastPlayed: lastPlayedSec > 0 ? lastPlayedSec * 1000 : 0,
        genre: 'Steam',
        tagline: 'Установленная игра из библиотеки Steam',
        description: `Игра обнаружена в библиотеке Steam (AppID ${appid}). Запускается напрямую, без клиента Steam.`,
        artwork: manifestSizeThumb(appid),
        themeSeed: `${name}-steam-${appid}`,
      });
    }
  }
  return results;
}

function runPowerShell(script, timeout = 25000) {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout) => {
        if (err) {
          resolve('');
          return;
        }
        resolve(String(stdout || ''));
      }
    );
  });
}

function isGameLikeShortcut(sc) {
  const label = `${sc.name} ${sc.desc || ''}`.toLowerCase();
  const target = String(sc.target || '').toLowerCase().replace(/\//g, '\\');
  if (!/\.(exe|bat|cmd)$/i.test(target)) return false;
  if (EXCLUDE_SHORTCUT.test(label)) return false;
  if (EXCLUDE_EXE.test(path.basename(target))) return false;
  // Ignore Windows / system utilities.
  if (/^c:\\windows\\/.test(target) || target.includes('\\windowsapps\\')) return false;
  return GAME_WORDS.some((word) => label.includes(word) || target.includes(word.replace(/\s+/g, '')) || target.includes(word));
}

/** Read desktop / start-menu shortcuts and keep ones that look like games. */
async function detectShortcutGames() {
  const script = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ws = New-Object -ComObject WScript.Shell
$dirs = @("$env:USERPROFILE\\Desktop", "$env:PUBLIC\\Desktop", "$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs", "$env:ProgramData\\Microsoft\\Windows\\Start Menu\\Programs")
$seen = @{}
$out = New-Object System.Collections.ArrayList
foreach ($d in $dirs) {
  if (Test-Path -LiteralPath $d) {
    Get-ChildItem -LiteralPath $d -Recurse -Filter *.lnk -ErrorAction SilentlyContinue | ForEach-Object {
      try {
        $l = $ws.CreateShortcut($_.FullName)
        $t = $l.TargetPath
        if ($t -and $t -match '\\.(exe|bat|cmd)$' -and -not $seen.ContainsKey($t.ToLower())) {
          $seen[$t.ToLower()] = $true
          [void]$out.Add([pscustomobject]@{ name = $_.BaseName; target = $t; args = $l.Arguments; workdir = $l.WorkingDirectory; desc = $l.Description })
        }
      } catch {}
    }
  }
}
ConvertTo-Json -InputObject @($out) -Compress -Depth 3
`;
  const raw = await runPowerShell(script);
  const text = raw.trim();
  if (!text) return [];
  let list;
  try {
    list = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(list)) list = list ? [list] : [];
  const out = [];
  const seen = new Set();
  for (const sc of list) {
    if (!sc || !sc.target) continue;
    if (!isGameLikeShortcut(sc)) continue;
    let dir = sc.target;
    let args = [];
    try {
      const st = fs.statSync(sc.target);
      if (!st.isFile()) continue;
      const workdir = sc.workdir && fs.existsSync(sc.workdir) ? sc.workdir : path.dirname(sc.target);
      dir = workdir;
    } catch {
      continue;
    }
    const key = `shortcut:${shortHash(String(sc.target).toLowerCase())}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (sc.args) {
      args = String(sc.args).trim().split(/\s+/).filter(Boolean).slice(0, 20);
    }
    const title = String(sc.name || path.basename(sc.target, path.extname(sc.target))).trim().slice(0, 80);
    const target = String(sc.target);
    const isScript = /\.(bat|cmd)$/i.test(target);
    out.push({
      key,
      origin: 'shortcut',
      gameId: key.replace(':', '-'),
      sourceId: 'shortcuts',
      title,
      exe: target,
      args,
      dir,
      sizeOnDisk: 0,
      lastPlayed: 0,
      genre: 'Установленная игра',
      tagline: 'Ярлык с рабочего стола или меню «Пуск»',
      description: `Игра найдена по ярлыку «${title}». Запуск выполняется напрямую.${isScript ? ' Это командный файл.' : ''}`,
      artwork: {},
      themeSeed: `${title}-shortcut-${target}`,
    });
  }
  return out;
}

const APP_SKIP = /(uninstall|deinstall|удал(ить|ение)|деинсталл|readme|прочти|справка|справка$|website|посетить сайт|^help\b|руководство)/i;

/** Read Start Menu / Desktop shortcuts for every launchable app (not only games). Used by smart app search. */
async function detectInstalledApps() {
  const script = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ws = New-Object -ComObject WScript.Shell
$dirs = @("$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs", "$env:ProgramData\\Microsoft\\Windows\\Start Menu\\Programs", "$env:USERPROFILE\\Desktop", "$env:PUBLIC\\Desktop")
$seen = @{}
$out = New-Object System.Collections.ArrayList
foreach ($d in $dirs) {
  if (Test-Path -LiteralPath $d) {
    Get-ChildItem -LiteralPath $d -Recurse -Filter *.lnk -ErrorAction SilentlyContinue | ForEach-Object {
      try {
        $l = $ws.CreateShortcut($_.FullName)
        $t = $l.TargetPath
        if ($t -and $t -match '\\.(exe|bat|cmd)$' -and -not $seen.ContainsKey($t.ToLower())) {
          $seen[$t.ToLower()] = $true
          [void]$out.Add([pscustomobject]@{ name = $_.BaseName; target = $t; args = $l.Arguments; workdir = $l.WorkingDirectory; desc = $l.Description; lnk = $_.FullName })
        }
      } catch {}
    }
  }
}
ConvertTo-Json -InputObject @($out) -Compress -Depth 3
`;
  const raw = await runPowerShell(script);
  const text = raw.trim();
  if (!text) return [];
  let list;
  try {
    list = JSON.parse(text);
  } catch {
    return [];
  }
  if (!Array.isArray(list)) list = list ? [list] : [];
  const out = [];
  for (const sc of list) {
    if (!sc || !sc.target) continue;
    const target = String(sc.target);
    if (!/\.(exe|bat|cmd)$/i.test(target)) continue;
    if (/\\windows\\installer\\/i.test(target)) continue;
    const name = String(sc.name || path.basename(target, path.extname(target))).replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!name || APP_SKIP.test(name)) continue;
    try {
      const st = fs.statSync(target);
      if (!st.isFile()) continue;
    } catch {
      continue;
    }
    let workdir = sc.workdir && String(sc.workdir).trim();
    if (!workdir || !fs.existsSync(workdir)) workdir = path.dirname(target);
    const args = sc.args ? String(sc.args).trim().split(/\s+/).filter(Boolean).slice(0, 20) : [];
    out.push({
      name,
      target,
      args,
      workdir,
      desc: String(sc.desc || '').trim().slice(0, 140),
      lnk: String(sc.lnk || ''),
    });
  }
  return out;
}

module.exports = {
  STEAM_CDN,
  GAME_WORDS,
  findExecutable,
  listExecutables,
  detectSteamRoots,
  detectSteamGames,
  detectShortcutGames,
  detectInstalledApps,
  isGameLikeShortcut,
};
