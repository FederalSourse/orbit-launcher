'use strict';

/**
 * Сведения о подключённых устройствах Windows: сеть (Wi-Fi/Ethernet),
 * Bluetooth, звук, дисплей, контроллеры и периферия.
 *
 * Данные собирает один вызов PowerShell (только чтение, без прав администратора).
 * Здесь же — нормализация «сырого» ответа в удобную для интерфейса структуру.
 */

const { execFile } = require('node:child_process');

// Страницы «Параметры Windows», которые разрешено открывать из лаунчера.
const DEVICE_SETTINGS_PAGES = Object.freeze({
  bluetooth: 'ms-settings:bluetooth',
  wifi: 'ms-settings:network-wifi',
  network: 'ms-settings:network-status',
  sound: 'ms-settings:sound',
  display: 'ms-settings:display',
  connected: 'ms-settings:connecteddevices',
  printers: 'ms-settings:printers',
});

const PROBE_TIMEOUT_MS = 20000;
const CACHE_TTL_MS = 15000;

// Скрипт только из ASCII-символов, чтобы корректно передаваться в -EncodedCommand.
const PROBE_SCRIPT = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'
$adapters = @(Get-NetAdapter -Physical | Where-Object { $_.Status -ne 'Not Present' } | ForEach-Object { @{ name = [string]$_.Name; description = [string]$_.InterfaceDescription; status = [string]$_.Status; speed = [string]$_.LinkSpeed; mac = [string]$_.MacAddress; virtual = [bool]$_.Virtual; medium = [int]$_.NdisPhysicalMedium } })
$ipv4 = @(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '169.254.*' -and $_.InterfaceAlias -notlike 'Loopback*' } | ForEach-Object { @{ alias = [string]$_.InterfaceAlias; ip = [string]$_.IPAddress; prefix = [int]$_.PrefixLength } })
$profiles = @(Get-NetConnectionProfile | ForEach-Object { @{ name = [string]$_.Name; alias = [string]$_.InterfaceAlias; category = [string]$_.NetworkCategory; ipv4 = [string]$_.IPv4Connectivity } })
$wlanSvc = [string](Get-Service wlansvc).Status
$wlanRaw = [string](netsh wlan show interfaces 2>$null | Out-String)
$pnp = @(Get-PnpDevice -PresentOnly | Where-Object { $_.Class -in @('Bluetooth','AudioEndpoint','HIDClass','Monitor','Camera','Image','WPD','USB') -or $_.InstanceId -like 'BTHENUM*' -or $_.InstanceId -like 'BTHLE*' } | ForEach-Object { @{ name = [string]$_.FriendlyName; cls = [string]$_.Class; status = [string]$_.Status; id = [string]$_.InstanceId } })
$video = @(Get-CimInstance Win32_VideoController | ForEach-Object { @{ name = [string]$_.Name; width = [int]$_.CurrentHorizontalResolution; height = [int]$_.CurrentVerticalResolution; refresh = [int]$_.CurrentRefreshRate; status = [string]$_.Status } })
$printers = @(Get-CimInstance Win32_Printer | ForEach-Object { @{ name = [string]$_.Name; default = [bool]$_.Default } })
@{
  adapters = $adapters; ipv4 = $ipv4; profiles = $profiles; wlanSvc = $wlanSvc; wlanRaw = $wlanRaw
  pnp = $pnp; video = $video; printers = $printers
} | ConvertTo-Json -Depth 6 -Compress
`;

/** Разрешённый URI страницы параметров Windows по ключу или точному значению. */
function resolveDeviceSettingsUri(page) {
  const raw = String(page ?? '').trim();
  if (!raw) return '';
  const allowed = Object.values(DEVICE_SETTINGS_PAGES);
  if (allowed.includes(raw)) return raw;
  return DEVICE_SETTINGS_PAGES[raw] || '';
}

function asList(value) {
  if (Array.isArray(value)) return value;
  if (value === null || value === undefined || value === '') return [];
  return [value];
}

function clean(value, max = 220) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function uniqueStrings(list, keyFn = (v) => v.toLowerCase()) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    const value = clean(item);
    if (!value) continue;
    const key = keyFn(value);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

/** «1 Gbps» → «1 Гбит/с», «866.7 Mbps» → «867 Мбит/с». */
function formatLinkSpeed(raw) {
  const text = clean(raw);
  if (!text) return '';
  const m = /([\d.,]+)\s*([kmg]?)(?:bps|b\/s)/i.exec(text);
  if (!m) return text;
  const num = Number(m[1].replace(',', '.'));
  if (!Number.isFinite(num) || num <= 0) return '';
  const unit = m[2].toLowerCase();
  const format = (n) => {
    const rounded = n >= 100 ? Math.round(n) : Math.round(n * 10) / 10;
    return String(rounded).replace('.', ',');
  };
  if (unit === 'g') return `${format(num)} Гбит/с`;
  if (unit === 'k') return `${format(num / 1000)} Мбит/с`;
  return `${format(num)} Мбит/с`;
}

const WLAN_KEYS = [
  ['name', /^\s*(?:Name|Имя)\s*:\s*(.+?)\s*$/i],
  ['description', /^\s*(?:Description|Описание)\s*:\s*(.+?)\s*$/i],
  ['state', /^\s*(?:State|Состояние)\s*:\s*(.+?)\s*$/i],
  ['ssid', /^\s*SSID\s*:\s*(.+?)\s*$/i],
  ['bssid', /^\s*BSSID\s*:\s*(.+?)\s*$/i],
  ['radio', /^\s*(?:Radio type|Тип радио)\s*:\s*(.+?)\s*$/i],
  ['auth', /^\s*(?:Authentication|Проверка подлинности)\s*:\s*(.+?)\s*$/i],
  ['signal', /^\s*(?:Signal|Сигнал|Получаемый сигнал)\s*:\s*(.+?)\s*$/i],
];

/**
 * Разбирает вывод `netsh wlan show interfaces` (английский и русский).
 * Возвращает список беспроводных интерфейсов.
 */
function parseWlanInterfaces(text) {
  const lines = String(text ?? '').replace(/\r/g, '').split('\n');
  const result = [];
  let current = null;
  const flush = () => {
    if (current && (current.name || current.description || current.state || current.ssid)) {
      const signalMatch = /(\d{1,3})\s*%/.exec(current.signal || '');
      const signal = signalMatch ? Math.max(0, Math.min(100, Number(signalMatch[1]))) : 0;
      const stateRaw = clean(current.state);
      const connected = /^(?:connected|подключено)$/i.test(stateRaw);
      result.push({
        name: clean(current.name),
        description: clean(current.description),
        state: stateRaw,
        connected,
        ssid: clean(current.ssid),
        bssid: clean(current.bssid),
        radio: clean(current.radio),
        auth: clean(current.auth),
        signal,
      });
    }
    current = null;
  };
  for (const line of lines) {
    if (!line.trim()) continue;
    for (const [key, re] of WLAN_KEYS) {
      const m = re.exec(line);
      if (!m) continue;
      if (key === 'name' && current && (current.name || current.state || current.ssid)) flush();
      if (!current) current = {};
      if (!current[key] || key === 'signal') current[key] = m[1];
      break;
    }
  }
  flush();
  return result;
}

function adapterKind(raw) {
  const medium = Number(raw && raw.medium) || 0;
  const text = `${raw && raw.description ? raw.description : ''} ${raw && raw.name ? raw.name : ''}`;
  if (medium === 9 || /wi-?fi|wireless|wlan|802\.11|беспровод/i.test(text)) return 'wifi';
  if (/ethernet|gbe|gigabit|802\.3|family controller|realtek pcie/i.test(text)) return 'ethernet';
  return 'other';
}

function adapterState(status) {
  const s = String(status || '').trim().toLowerCase();
  if (s === 'up') return 'connected';
  if (s === 'disconnected') return 'disconnected';
  if (s === 'disabled') return 'disabled';
  return s || 'unknown';
}

function btKind(name) {
  if (/headphone|headset|audio|speaker|buds|earbud|наушник|колонк|гарнитур/i.test(name)) return 'audio';
  if (/xbox|controller|gamepad|dualshock|dualsense|keyboard|mouse|джойстик|геймпад|клавиатур|мыш/i.test(name)) return 'input';
  if (/phone|pixel|galaxy|iphone|смартфон|телефон/i.test(name)) return 'phone';
  return 'other';
}

function prettyMonitor(name) {
  const raw = clean(name);
  if (!raw) return '';
  const m = /^Generic (?:PnP )?Monitor\s*\(([^)]+)\)$/i.exec(raw);
  return m ? clean(m[1]) : raw;
}

/** Пустая структура — используется как заготовка и при недоступности данных. */
function emptyDevices() {
  return {
    available: true,
    collectedAt: Date.now(),
    network: {
      adapters: [],
      wifi: { state: 'none', label: 'Нет адаптера', ssid: '', signal: 0, signalBars: 0, adapter: '', radio: '', auth: '', adapters: [], service: '', connected: false },
      wlan: [],
      ethernet: { adapters: [], connected: false },
      connection: { kind: 'none', name: '', adapter: '', ip: '', speed: '', network: '', internet: false },
    },
    bluetooth: { supported: false, enabled: false, adapter: '', radios: [], devices: [] },
    audio: { outputs: [], inputs: [] },
    display: { gpus: [], primary: null, monitors: [] },
    peripherals: { controllers: [], cameras: [], printers: [], phones: [], usbCount: 0 },
  };
}

const CONTROLLER_RE = /xbox|dualshock|dualsense|gamepad|joystick|8bitdo|wireless controller|pro controller|геймпад|джойстик/i;

/**
 * Приводит «сырой» ответ PowerShell к структуре для интерфейса.
 * Чистая функция — используется и в тестах.
 */
function normalizeDevices(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = emptyDevices();

  const ipMap = new Map();
  for (const item of asList(src.ipv4)) {
    const alias = clean(item && item.alias);
    if (alias && !ipMap.has(alias)) {
      ipMap.set(alias, { ip: clean(item.ip, 64), prefix: Number(item.prefix) || 0 });
    }
  }
  const profMap = new Map();
  for (const item of asList(src.profiles)) {
    const alias = clean(item && item.alias);
    if (alias && !profMap.has(alias)) profMap.set(alias, item);
  }

  const seenAdapters = new Set();
  const adapters = [];
  for (const item of asList(src.adapters)) {
    if (!item || typeof item !== 'object') continue;
    const name = clean(item.name, 120);
    if (!name || seenAdapters.has(name.toLowerCase())) continue;
    const kind = adapterKind(item);
    if (kind === 'other' && !/^ethernet$/i.test(name) && /bluetooth|wan miniport|kernel debug/i.test(`${name} ${item.description || ''}`)) continue;
    seenAdapters.add(name.toLowerCase());
    const ip = ipMap.get(name) || null;
    const prof = profMap.get(name) || null;
    const state = adapterState(item.status);
    adapters.push({
      name,
      description: clean(item.description, 160),
      kind,
      state,
      label: state === 'connected' ? 'Подключено' : state === 'disconnected' ? 'Кабель не подключён' : state === 'disabled' ? 'Отключено' : 'Недоступно',
      speed: formatLinkSpeed(item.speed),
      mac: clean(item.mac, 32),
      ip: ip ? ip.ip : '',
      prefix: ip ? ip.prefix : 0,
      network: prof ? clean(prof.name, 80) : '',
      internet: Boolean(prof && /^internet$/i.test(String(prof.ipv4 || ''))),
    });
  }
  out.network.adapters = adapters;

  // --- Wi-Fi ---
  const wlan = parseWlanInterfaces(src.wlanRaw);
  const wifiAdapters = adapters.filter((a) => a.kind === 'wifi');
  const service = clean(src.wlanSvc, 40);
  const wifiConn = wlan.find((w) => w.connected) || null;
  const wifi = out.network.wifi;
  wifi.adapters = wifiAdapters;
  wifi.service = service;
  if (wifiConn) {
    wifi.state = 'connected';
    wifi.label = 'Подключено';
    wifi.connected = true;
    wifi.ssid = wifiConn.ssid || wifiConn.name || 'Wi-Fi';
    wifi.signal = wifiConn.signal;
    wifi.signalBars = wifiConn.signal > 0 ? Math.max(1, Math.min(4, Math.round(wifiConn.signal / 25))) : 0;
    wifi.adapter = wifiConn.description || wifiConn.name || (wifiAdapters[0] && wifiAdapters[0].name) || '';
    wifi.radio = wifiConn.radio;
    wifi.auth = wifiConn.auth;
  } else if (wifiAdapters.length) {
    const disabled = wifiAdapters.every((a) => a.state === 'disabled');
    wifi.state = disabled ? 'disabled' : 'disconnected';
    wifi.label = disabled ? 'Отключено' : 'Нет подключения';
  } else {
    wifi.state = 'none';
    wifi.label = 'Нет адаптера';
  }
  out.network.wlan = wlan;

  // --- Ethernet / проводная сеть ---
  const wiredAdapters = adapters.filter((a) => a.kind !== 'wifi');
  out.network.ethernet.adapters = wiredAdapters;
  const activeWired = wiredAdapters.find((a) => a.state === 'connected') || null;
  out.network.ethernet.connected = Boolean(activeWired);

  if (activeWired && (activeWired.internet || wifi.state !== 'connected')) {
    out.network.connection = {
      kind: 'ethernet',
      name: activeWired.name,
      adapter: activeWired.description,
      ip: activeWired.ip,
      speed: activeWired.speed,
      network: activeWired.network,
      internet: activeWired.internet,
    };
  } else if (wifi.state === 'connected') {
    const wifiAdapter = wifiAdapters.find((a) => a.ip) || wifiAdapters[0] || null;
    out.network.connection = {
      kind: 'wifi',
      name: wifi.ssid,
      adapter: wifi.adapter,
      ip: wifiAdapter ? wifiAdapter.ip : '',
      speed: wifiAdapter ? wifiAdapter.speed : '',
      network: '',
      internet: wifi.signal > 0,
    };
  }

  // --- PnP-устройства ---
  const pnp = [];
  for (const item of asList(src.pnp)) {
    const name = clean(item && item.name, 160);
    if (!name) continue;
    pnp.push({
      name,
      cls: clean(item.cls, 40),
      clsKey: clean(item.cls, 40).toLowerCase(),
      status: clean(item.status, 40),
      ok: /^ok$/i.test(String(item.status || '')),
      id: clean(item.id, 220),
    });
  }

  // --- Bluetooth ---
  const btRadios = pnp.filter((p) => p.clsKey === 'bluetooth');
  const realRadios = btRadios.filter((r) => !/enumerator|rfcomm|protocol tdi|microsoft bluetooth/i.test(r.name));
  const seenBt = new Set();
  const btDevices = [];
  for (const item of pnp) {
    if (!/^BTHENUM|^BTHLE/i.test(item.id) || item.clsKey === 'bluetooth') continue;
    if (/enumerator|rfcomm|protocol tdi/i.test(item.name)) continue;
    const key = item.name.toLowerCase();
    if (seenBt.has(key)) continue;
    seenBt.add(key);
    btDevices.push({
      name: item.name,
      connected: item.ok,
      kind: item.clsKey === 'audioendpoint' ? 'audio' : item.clsKey === 'hidclass' ? 'input' : btKind(item.name),
    });
  }
  out.bluetooth = {
    supported: btRadios.length > 0,
    enabled: btRadios.some((r) => r.ok),
    adapter: realRadios.length ? realRadios[0].name : (btRadios.length ? 'Bluetooth-адаптер' : ''),
    radios: realRadios.map((r) => ({ name: r.name, status: r.status })),
    devices: btDevices,
  };

  // --- Звук ---
  const audioNames = uniqueStrings(pnp.filter((p) => p.clsKey === 'audioendpoint' && p.ok).map((p) => p.name));
  out.audio.outputs = audioNames.filter((n) => !/micro|микро|\bmic\b/i.test(n));
  out.audio.inputs = audioNames.filter((n) => /micro|микро|\bmic\b/i.test(n));

  // --- Дисплей ---
  const seenGpu = new Set();
  for (const item of asList(src.video)) {
    const name = clean(item && item.name, 160);
    if (!name || seenGpu.has(name.toLowerCase())) continue;
    seenGpu.add(name.toLowerCase());
    out.display.gpus.push({
      name,
      width: Math.max(0, Number(item.width) || 0),
      height: Math.max(0, Number(item.height) || 0),
      refresh: Math.max(0, Number(item.refresh) || 0),
    });
  }
  out.display.primary = out.display.gpus.find((g) => g.width > 0 && g.height > 0) || out.display.gpus[0] || null;
  out.display.monitors = uniqueStrings(pnp.filter((p) => p.clsKey === 'monitor').map((p) => prettyMonitor(p.name)).filter(Boolean));

  // --- Периферия ---
  out.peripherals.controllers = uniqueStrings(pnp.filter((p) => p.clsKey === 'hidclass' && CONTROLLER_RE.test(p.name)).map((p) => p.name));
  out.peripherals.cameras = uniqueStrings(pnp.filter((p) => p.clsKey === 'camera' || p.clsKey === 'image').map((p) => p.name));
  out.peripherals.phones = uniqueStrings(pnp.filter((p) => p.clsKey === 'wpd').map((p) => p.name));
  out.peripherals.printers = uniqueStrings(asList(src.printers).map((p) => p && p.name).filter(Boolean))
    .filter((n) => !/^(microsoft print to pdf|microsoft xps document writer|fax|onenote|root print queue)/i.test(n));
  out.peripherals.usbCount = pnp.filter((p) => p.clsKey === 'usb' && p.ok && !/host controller|root hub/i.test(p.name)).length;

  return out;
}

/** Достаёт JSON из stdout PowerShell (на случай предупреждений до/после). */
function parseProbeOutput(text) {
  const raw = String(text ?? '').replace(/^\uFEFF/, '').trim();
  if (!raw) return null;
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const data = JSON.parse(raw.slice(start, end + 1));
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

function runProbe(timeout = PROBE_TIMEOUT_MS) {
  if (process.platform !== 'win32') return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    try {
      const encoded = Buffer.from(PROBE_SCRIPT, 'utf16le').toString('base64');
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-NoLogo', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        { windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' },
        (_err, stdout) => done(parseProbeOutput(stdout))
      ).on('error', () => done(null));
    } catch {
      done(null);
    }
  });
}

let cache = null;
let pending = null;

/**
 * Возвращает сведения об устройствах. Кэширует результат на CACHE_TTL_MS,
 * параллельные вызовы объединяет в одно выполнение PowerShell.
 */
async function getDevicesInfo(options = {}) {
  const force = Boolean(options.force);
  const ttl = Number.isFinite(options.ttl) ? Number(options.ttl) : CACHE_TTL_MS;
  if (cache && !force && Date.now() - cache.at < ttl) {
    return { ...cache.value, cached: true };
  }
  if (pending && !force) return pending;
  const task = (async () => {
    const raw = await runProbe(options.timeout || PROBE_TIMEOUT_MS);
    const base = normalizeDevices(raw || {});
    if (!raw) {
      base.available = false;
      base.error = process.platform === 'win32'
        ? 'Не удалось получить сведения об устройствах. Проверьте, что PowerShell доступен.'
        : 'Определение устройств доступно только в Windows.';
    }
    return base;
  })();
  pending = task;
  try {
    const value = await task;
    if (value && value.available) cache = { at: Date.now(), value };
    return value;
  } finally {
    if (pending === task) pending = null;
  }
}

function resetDevicesCache() {
  cache = null;
  pending = null;
}

module.exports = {
  DEVICE_SETTINGS_PAGES,
  PROBE_SCRIPT,
  resolveDeviceSettingsUri,
  parseWlanInterfaces,
  normalizeDevices,
  parseProbeOutput,
  formatLinkSpeed,
  getDevicesInfo,
  resetDevicesCache,
};
