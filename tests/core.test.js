'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { makeZip, makeTmpDir, rmDir, startServer } = require('./helpers');
const util = require('../src/main/util');
const { parseVdf, collectLibraryPaths } = require('../src/main/vdf');
const catalog = require('../src/main/catalog');
const { BUILTIN_CATALOG } = require('../src/main/builtin-catalog');
const { downloadFile, DownloadControl } = require('../src/main/downloader');
const { extractZip, isZipFile } = require('../src/main/archive');
const devices = require('../src/main/devices');

test('util: formatBytes uses Russian units and comma decimals', () => {
  assert.equal(util.formatBytes(0), '0 Б');
  assert.equal(util.formatBytes(512), '512 Б');
  assert.equal(util.formatBytes(1536), '1,50 КБ');
  assert.equal(util.formatBytes(17 * 1024 * 1024), '17,0 МБ');
  assert.equal(util.formatBytes(5 * 1024 ** 3), '5,00 ГБ');
});

test('util: sanitizeDirname removes invalid characters and reserved names', () => {
  assert.equal(util.sanitizeDirname('My: Game? "Test"'), 'My Game Test');
  assert.equal(util.sanitizeDirname('CON'), 'CON_game');
  assert.equal(util.sanitizeDirname('   '), 'game');
  assert.equal(util.sanitizeDirname('../../etc/passwd'), '....etcpasswd');
  assert.equal(util.sanitizeDirname('', 'fallback'), 'fallback');
});

test('util: URL and path guards', () => {
  assert.equal(util.isHttpUrl('https://example.com/a.zip'), true);
  assert.equal(util.isHttpUrl('http://example.com'), true);
  assert.equal(util.isHttpUrl('magnet:?xt=urn:btih:abc'), false);
  assert.equal(util.isHttpUrl('file:///C:/Windows/System32/cmd.exe'), false);
  assert.equal(util.isHttpUrl('javascript:alert(1)'), false);
  assert.equal(util.resolveHttpUrl('game.zip', 'https://example.com/cat/catalog.json'), 'https://example.com/cat/game.zip');
  assert.equal(util.resolveHttpUrl('magnet:?x=1', 'https://example.com/'), '');
  assert.equal(util.safeRelativePath('bin/Game.exe'), 'bin/Game.exe');
  assert.equal(util.safeRelativePath('../evil.exe'), '');
  assert.equal(util.safeRelativePath('C:\\Windows\\cmd.exe'), '');
  assert.equal(util.safeRelativePath('/usr/bin/game'), '');
  assert.equal(util.isInside('C:\\Games', 'C:\\Games\\MyGame'), true);
  assert.equal(util.isInside('C:\\Games', 'C:\\Games'), false);
  assert.equal(util.isInside('C:\\Games', 'C:\\Games2\\MyGame'), false);
  assert.equal(util.isInside('C:\\Games', 'C:\\Windows\\System32'), false);
});

test('util: writeJsonAtomic writes valid JSON', () => {
  const dir = makeTmpDir();
  try {
    const file = path.join(dir, 'sub', 'data.json');
    util.writeJsonAtomic(file, { a: 1, b: 'привет' });
    assert.deepEqual(util.safeJsonParse(fs.readFileSync(file, 'utf8')), { a: 1, b: 'привет' });
  } finally {
    rmDir(dir);
  }
});

test('vdf: parses Steam ACF and libraryfolders', () => {
  const acf = `"AppState"
{
  "appid"   "284160"
  "name"    "BeamNG.drive"
  "StateFlags"  "4"
  "installdir"  "BeamNG.drive"
  "SizeOnDisk"  "56074500701"
  "UserConfig" { "language" "russian" }
}`;
  const parsed = parseVdf(acf);
  assert.equal(parsed.AppState.appid, '284160');
  assert.equal(parsed.AppState.name, 'BeamNG.drive');
  assert.equal(parsed.AppState.UserConfig.language, 'russian');

  const folders = `"libraryfolders"
{
  "0" { "path" "C:\\\\Program Files (x86)\\\\Steam" }
  "1" { "path" "D:\\\\SteamLibrary" }
}`;
  const libs = collectLibraryPaths(parseVdf(folders));
  assert.deepEqual(libs, ['C:\\Program Files (x86)\\Steam', 'D:\\SteamLibrary']);
});

test('catalog: builtin catalog is valid and uses bundled icons', () => {
  const parsed = catalog.parseCatalogPayload(BUILTIN_CATALOG, {
    sourceId: catalog.BUILTIN_SOURCE_ID,
    sourceName: catalog.BUILTIN_SOURCE_NAME,
    builtin: true,
    assetPrefix: 'assets/catalog',
  });
  assert.equal(parsed.items.length, 5);
  for (const item of parsed.items) {
    assert.match(item.url, /^https:\/\//);
    assert.equal(item.artwork.icon, `assets/catalog/${item.id}.png`);
    assert.equal(fs.existsSync(path.join(__dirname, '..', 'src', 'renderer', item.artwork.icon)), true, `missing icon for ${item.id}`);
    assert.ok(item.description.length > 40);
    assert.ok(item.theme.from && item.theme.to && item.theme.accent);
  }
  const luanti = parsed.items.find((i) => i.id === 'luanti');
  assert.match(luanti.sha256, /^[0-9a-f]{64}$/);
});

test('catalog: rejects invalid entries and resolves relative URLs', () => {
  assert.throws(() => catalog.parseCatalogPayload({ games: 'nope' }, {}), catalog.CatalogError);
  assert.throws(() => catalog.parseCatalogPayload({ games: [] }, {}), catalog.CatalogError);
  const parsed = catalog.parseCatalogPayload({
    name: 'Test Store',
    games: [
      { id: 'good-game', title: 'Good', url: 'files/good.zip', sha256: 'a'.repeat(64) },
      { id: 'BAD ID', title: 'Bad', url: 'https://example.com/bad.zip' },
      { id: 'magnet-game', title: 'Magnet', url: 'magnet:?xt=urn:btih:123' },
      { id: 'torrent-game', title: 'Torrent Game', url: 'https://example.com/download/My_Summer_Car.torrent' },
      { id: 'torrent-query', title: 'Torrent Query', url: 'https://example.com/get?file=Game.TORRENT' },
      { id: 'good-game', title: 'Duplicate', url: 'https://example.com/dup.zip' },
    ],
  }, { sourceId: 'src-1', sourceName: 'Test', baseUrl: 'https://cdn.example.com/catalogs/main.json' });
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].url, 'https://cdn.example.com/catalogs/files/good.zip');
  assert.equal(parsed.skipped.length, 5);
  assert.ok(parsed.skipped.some((s) => s.id === 'torrent-game' && /torrent/i.test(s.reason)));
});

test('catalog: manual item validates title, link and sha256', () => {
  assert.throws(() => catalog.makeManualItem({ title: '', url: 'https://example.com/a.zip' }), /название/i);
  assert.throws(() => catalog.makeManualItem({ title: 'X', url: 'magnet:?xt=1' }), /http/i);
  assert.throws(() => catalog.makeManualItem({ title: 'X', url: 'https://thelastgame.ru/download/My_Summer_Car...torrent' }), /torrent/i);
  assert.throws(() => catalog.makeManualItem({ title: 'X', url: 'https://example.com/a.zip', sha256: 'xyz' }), /SHA-256/);
  assert.throws(() => catalog.makeManualItem({ title: 'X', url: 'https://example.com/a.zip', cover: 'ftp://example.com/c.jpg' }), /обложк/i);
  const item = catalog.makeManualItem({
    title: 'Моя игра',
    url: 'https://example.com/game.zip',
    sha256: 'B'.repeat(64),
    executable: 'bin/game.exe',
    genre: 'Аркада',
    cover: 'https://example.com/cover.jpg',
  });
  assert.match(item.id, /^manual-[0-9a-f]{8}$/);
  assert.equal(item.sha256, 'b'.repeat(64));
  assert.equal(item.executable, 'bin/game.exe');
  assert.equal(item.publisher, 'Ручное добавление');
  assert.equal(item.artwork.cover, 'https://example.com/cover.jpg');
  const noCover = catalog.makeManualItem({ title: 'Без обложки', url: 'https://example.com/no-cover.zip' });
  assert.deepEqual(noCover.artwork, {});
});

test('archive: makeZip round-trips through extractZip and isZipFile', async () => {
  const dir = makeTmpDir();
  try {
    const zipBuf = makeZip([
      { name: 'MyGame/Game.exe', data: 'MZ fake exe' },
      { name: 'MyGame/data/readme.txt', data: 'hello world' },
    ], { deflate: false });
    const zipPath = path.join(dir, 'game.zip');
    fs.writeFileSync(zipPath, zipBuf);
    assert.equal(isZipFile(zipPath), true);
    assert.equal(isZipFile(__filename), false);
    const out = path.join(dir, 'out');
    const res = await extractZip(zipPath, out);
    assert.equal(res.entries, 2);
    assert.equal(fs.readFileSync(path.join(out, 'MyGame', 'Game.exe'), 'utf8'), 'MZ fake exe');
    assert.equal(fs.readFileSync(path.join(out, 'MyGame', 'data', 'readme.txt'), 'utf8'), 'hello world');
  } finally {
    rmDir(dir);
  }
});

test('archive: deflated entries extract and traversal entries are skipped', async () => {
  const dir = makeTmpDir();
  try {
    const zipBuf = makeZip([
      { name: 'Game.exe', data: 'MZ' + 'x'.repeat(5000) },
      { name: '../../evil.txt', data: 'nope' },
      { name: 'safe/data.txt', data: 'ok' },
    ], { deflate: true });
    const zipPath = path.join(dir, 'game.zip');
    fs.writeFileSync(zipPath, zipBuf);
    const out = path.join(dir, 'nested', 'out');
    const res = await extractZip(zipPath, out);
    assert.equal(res.entries, 2);
    assert.equal(fs.readFileSync(path.join(out, 'Game.exe'), 'utf8').length, 5002);
    assert.equal(fs.readFileSync(path.join(out, 'safe', 'data.txt'), 'utf8'), 'ok');
    assert.equal(fs.existsSync(path.join(dir, 'evil.txt')), false);
    assert.equal(fs.existsSync(path.join(dir, 'nested', 'evil.txt')), false);
  } finally {
    rmDir(dir);
  }
});

test('downloader: follows redirects, resumes with Range and reports speed', async () => {
  const payload = crypto.randomBytes(300 * 1024);
  const srv = await startServer({
    '/redirect': { status: 302, location: '/file.bin' },
    '/file.bin': payload,
  });
  const dir = makeTmpDir();
  try {
    const dest = path.join(dir, 'file.bin');
    fs.writeFileSync(dest, payload.subarray(0, 100 * 1024)); // pretend 100 KB were downloaded before
    const progress = [];
    const res = await downloadFile(`${srv.base}/redirect`, dest, {
      expectedTotal: payload.length,
      onProgress: (p) => progress.push(p),
    });
    assert.equal(res.status, 'done');
    assert.equal(fs.readFileSync(dest).equals(payload), true);
    assert.ok(progress.some((p) => p.downloaded === payload.length));
    assert.ok(srv.stats.requests.some((r) => r.range === `bytes=${100 * 1024}-`));
  } finally {
    rmDir(dir);
    await srv.close();
  }
});

test('downloader: pause stops the stream and resume finishes the same file', async () => {
  const payload = crypto.randomBytes(400 * 1024);
  const srv = await startServer({
    '/slow.bin': { data: payload, throttle: 8, chunkSize: 16 * 1024 },
  });
  const dir = makeTmpDir();
  try {
    const dest = path.join(dir, 'slow.bin');
    const control = new DownloadControl();
    let paused = false;
    const first = downloadFile(`${srv.base}/slow.bin`, dest, {
      expectedTotal: payload.length,
      control,
      onProgress: (p) => {
        if (!paused && p.downloaded > 0) {
          paused = true;
          control.pause();
        }
      },
    });
    const res1 = await first;
    assert.equal(res1.status, 'paused');
    const partial = fs.statSync(dest).size;
    assert.ok(partial > 0 && partial < payload.length, `partial size ${partial}`);
    const res2 = await downloadFile(`${srv.base}/slow.bin`, dest, { expectedTotal: payload.length });
    assert.equal(res2.status, 'done');
    assert.equal(fs.readFileSync(dest).equals(payload), true);
  } finally {
    rmDir(dir);
    await srv.close();
  }
});

test('downloader: cancel and HTTP errors', async () => {
  const dir = makeTmpDir();
  const srv = await startServer({
    '/missing.bin': { status: 404, data: '' },
    '/big.bin': { data: crypto.randomBytes(300 * 1024), throttle: 10, chunkSize: 1024 },
  });
  try {
    await assert.rejects(downloadFile(`${srv.base}/missing.bin`, path.join(dir, 'a.bin'), {}), /HTTP 404/);
    const control = new DownloadControl();
    const request = downloadFile(`${srv.base}/big.bin`, path.join(dir, 'b.bin'), {
      control,
      onProgress: () => control.cancel(),
    });
    const res = await request;
    assert.equal(res.status, 'cancelled');
  } finally {
    rmDir(dir);
    await srv.close();
  }
});

test('devices: settings pages whitelist rejects arbitrary URIs', () => {
  assert.equal(devices.resolveDeviceSettingsUri('bluetooth'), 'ms-settings:bluetooth');
  assert.equal(devices.resolveDeviceSettingsUri('wifi'), 'ms-settings:network-wifi');
  assert.equal(devices.resolveDeviceSettingsUri('ms-settings:sound'), 'ms-settings:sound');
  assert.equal(devices.resolveDeviceSettingsUri('ms-settings:connecteddevices'), 'ms-settings:connecteddevices');
  assert.equal(devices.resolveDeviceSettingsUri('ms-settings:privacy-microphone'), '');
  assert.equal(devices.resolveDeviceSettingsUri('file:///C:/Windows/System32/cmd.exe'), '');
  assert.equal(devices.resolveDeviceSettingsUri('https://example.com'), '');
  assert.equal(devices.resolveDeviceSettingsUri(''), '');
  assert.equal(devices.resolveDeviceSettingsUri(null), '');
});

test('devices: link speed and netsh parsing (English and Russian)', () => {
  assert.equal(devices.formatLinkSpeed('1 Gbps'), '1 Гбит/с');
  assert.equal(devices.formatLinkSpeed('2.5 Gbps'), '2,5 Гбит/с');
  assert.equal(devices.formatLinkSpeed('866.7 Mbps'), '867 Мбит/с');
  assert.equal(devices.formatLinkSpeed('100 Mbps'), '100 Мбит/с');
  assert.equal(devices.formatLinkSpeed('0 bps'), '');
  assert.equal(devices.formatLinkSpeed(''), '');

  const en = devices.parseWlanInterfaces([
    '    Name                   : Wi-Fi',
    '    Description            : Intel(R) Wi-Fi 6 AX201 160MHz',
    '    State                  : connected',
    '    SSID                   : MyHome',
    '    BSSID                  : aa:bb:cc:dd:ee:ff',
    '    Radio type             : 802.11ax',
    '    Authentication         : WPA2-Personal',
    '    Signal                 : 82%',
  ].join('\r\n'));
  assert.equal(en.length, 1);
  assert.equal(en[0].name, 'Wi-Fi');
  assert.equal(en[0].connected, true);
  assert.equal(en[0].ssid, 'MyHome');
  assert.equal(en[0].bssid, 'aa:bb:cc:dd:ee:ff');
  assert.equal(en[0].signal, 82);
  assert.equal(en[0].radio, '802.11ax');

  const ru = devices.parseWlanInterfaces([
    '    Имя                    : Беспроводная сеть',
    '    Описание               : Intel(R) Wi-Fi 6 AX201 160MHz',
    '    Состояние              : подключено',
    '    SSID                   : Домашняя сеть',
    '    BSSID                  : 11:22:33:44:55:66',
    '    Получаемый сигнал      : 64%',
  ].join('\r\n'));
  assert.equal(ru.length, 1);
  assert.equal(ru[0].connected, true);
  assert.equal(ru[0].ssid, 'Домашняя сеть');
  assert.equal(ru[0].signal, 64);

  const off = devices.parseWlanInterfaces('    Name : Wi-Fi\r\n    State : disconnected\r\n');
  assert.equal(off.length, 1);
  assert.equal(off[0].connected, false);
  assert.equal(off[0].ssid, '');
  assert.deepEqual(devices.parseWlanInterfaces('The Wireless AutoConfig Service (wlansvc) is not running.'), []);
  assert.deepEqual(devices.parseWlanInterfaces(''), []);
});

test('devices: parseProbeOutput tolerates BOM and leading noise', () => {
  assert.deepEqual(devices.parseProbeOutput('\uFEFF  WARNING: something\r\n{"adapters":[]}\r\n'), { adapters: [] });
  assert.equal(devices.parseProbeOutput('not a json'), null);
  assert.equal(devices.parseProbeOutput(''), null);
  assert.equal(devices.parseProbeOutput(null), null);
});

test('devices: normalizeDevices builds the wired + Bluetooth + peripherals model', () => {
  const raw = {
    adapters: [
      { name: 'Ethernet', description: 'Realtek PCIe GbE Family Controller', status: 'Up', speed: '1 Gbps', medium: 14 },
      { name: 'Wi-Fi', description: 'Intel(R) Wi-Fi 6 AX201 160MHz', status: 'Disconnected', speed: '866.7 Mbps', medium: 9 },
    ],
    ipv4: [{ alias: 'Ethernet', ip: '192.168.3.22', prefix: 24 }],
    profiles: [{ name: 'Home', alias: 'Ethernet', category: 'Private', ipv4: 'Internet' }],
    wlanSvc: 'Running',
    wlanRaw: '',
    pnp: [
      { name: 'Mercusys Bluetooth 5.4 USB Adapter', cls: 'Bluetooth', status: 'OK', id: 'USB\\VID_1' },
      { name: 'Microsoft Bluetooth Enumerator', cls: 'Bluetooth', status: 'OK', id: 'BTH\\MS_BTHBRB\\1' },
      { name: 'Temple V2', cls: 'AudioEndpoint', status: 'OK', id: 'BTHENUM\\{0000110b}\\1' },
      { name: 'Speakers (USB AUDIO)', cls: 'AudioEndpoint', status: 'OK', id: 'SWD\\MMDEVAPI\\1' },
      { name: 'Microphone (USB AUDIO)', cls: 'AudioEndpoint', status: 'OK', id: 'SWD\\MMDEVAPI\\2' },
      { name: 'Xbox Wireless Controller', cls: 'HIDClass', status: 'OK', id: 'HID\\1' },
      { name: 'HID-compliant system controller', cls: 'HIDClass', status: 'OK', id: 'HID\\2' },
      { name: 'Generic Monitor (AE24AVB)', cls: 'Monitor', status: 'OK', id: 'DISPLAY\\1' },
      { name: 'Integrated Camera', cls: 'Camera', status: 'OK', id: 'USB\\CAM' },
      { name: 'Pixel 8', cls: 'WPD', status: 'OK', id: 'USB\\PHONE' },
      { name: 'USB Input Device', cls: 'USB', status: 'OK', id: 'USB\\3' },
      { name: 'USB Root Hub (USB 3.0)', cls: 'USB', status: 'OK', id: 'USB\\4' },
    ],
    video: [{ name: 'NVIDIA GeForce RTX 3070', width: 2560, height: 1440, refresh: 144 }],
    printers: [{ name: 'Microsoft Print to PDF' }, { name: 'Canon G2010 series' }],
  };
  const info = devices.normalizeDevices(raw);
  assert.equal(info.available, true);
  assert.equal(info.network.connection.kind, 'ethernet');
  assert.equal(info.network.connection.name, 'Ethernet');
  assert.equal(info.network.connection.ip, '192.168.3.22');
  assert.equal(info.network.connection.speed, '1 Гбит/с');
  assert.equal(info.network.connection.internet, true);
  assert.equal(info.network.connection.network, 'Home');
  assert.equal(info.network.wifi.state, 'disconnected');
  assert.equal(info.network.wifi.label, 'Нет подключения');
  assert.equal(info.network.wifi.adapters.length, 1);
  assert.equal(info.network.wifi.adapters[0].speed, '867 Мбит/с');
  assert.equal(info.network.ethernet.connected, true);

  assert.equal(info.bluetooth.supported, true);
  assert.equal(info.bluetooth.enabled, true);
  assert.equal(info.bluetooth.adapter, 'Mercusys Bluetooth 5.4 USB Adapter');
  assert.equal(info.bluetooth.radios.length, 1);
  assert.equal(info.bluetooth.devices.length, 1);
  assert.equal(info.bluetooth.devices[0].name, 'Temple V2');
  assert.equal(info.bluetooth.devices[0].kind, 'audio');
  assert.equal(info.bluetooth.devices[0].connected, true);

  assert.deepEqual(info.audio.outputs, ['Temple V2', 'Speakers (USB AUDIO)']);
  assert.deepEqual(info.audio.inputs, ['Microphone (USB AUDIO)']);
  assert.deepEqual(info.peripherals.controllers, ['Xbox Wireless Controller']);
  assert.deepEqual(info.peripherals.cameras, ['Integrated Camera']);
  assert.deepEqual(info.peripherals.phones, ['Pixel 8']);
  assert.deepEqual(info.peripherals.printers, ['Canon G2010 series']);
  assert.equal(info.peripherals.usbCount, 1);

  assert.equal(info.display.primary.name, 'NVIDIA GeForce RTX 3070');
  assert.equal(info.display.primary.width, 2560);
  assert.equal(info.display.primary.refresh, 144);
  assert.deepEqual(info.display.monitors, ['AE24AVB']);
});

test('devices: normalizeDevices prefers Wi-Fi when it is the active connection', () => {
  const raw = {
    adapters: [{ name: 'Wi-Fi', description: 'Intel(R) Wi-Fi 6 AX201 160MHz', status: 'Up', speed: '866.7 Mbps', medium: 9 }],
    ipv4: [{ alias: 'Wi-Fi', ip: '10.0.0.5', prefix: 24 }],
    profiles: [{ name: 'MyHome', alias: 'Wi-Fi', ipv4: 'Internet' }],
    wlanSvc: 'Running',
    wlanRaw: [
      '    Name                   : Wi-Fi',
      '    Description            : Intel(R) Wi-Fi 6 AX201 160MHz',
      '    State                  : connected',
      '    SSID                   : MyHome',
      '    Signal                 : 82%',
    ].join('\r\n'),
    pnp: [],
    video: [],
    printers: [],
  };
  const info = devices.normalizeDevices(raw);
  assert.equal(info.network.wifi.state, 'connected');
  assert.equal(info.network.wifi.label, 'Подключено');
  assert.equal(info.network.wifi.ssid, 'MyHome');
  assert.equal(info.network.wifi.signal, 82);
  assert.equal(info.network.wifi.signalBars, 3);
  assert.equal(info.network.connection.kind, 'wifi');
  assert.equal(info.network.connection.name, 'MyHome');
  assert.equal(info.network.connection.ip, '10.0.0.5');
  assert.equal(info.network.connection.internet, true);
  assert.equal(info.bluetooth.supported, false);
  assert.equal(info.display.primary, null);

  const empty = devices.normalizeDevices(null);
  assert.equal(empty.network.connection.kind, 'none');
  assert.equal(empty.network.wifi.state, 'none');
  assert.deepEqual(empty.peripherals.controllers, []);
  assert.equal(empty.display.primary, null);
});
