'use strict';

const { app, BrowserWindow, Menu, dialog, ipcMain, nativeImage, shell } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { LauncherService } = require('./service');
const { getDevicesInfo, resolveDeviceSettingsUri } = require('./devices');
const { isHttpUrl } = require('./util');

const APP_VERSION = require('../../package.json').version;
const isDev = process.argv.includes('--dev');

if (process.platform === 'win32') {
  app.setAppUserModelId('com.orbit.launcher');
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;
let service = null;

function appIconPath() {
  const ico = path.join(__dirname, '..', '..', 'assets', 'icon.ico');
  return fs.existsSync(ico) ? ico : undefined;
}

/** Real Windows icon of an executable, encoded as PNG data URL. */
async function getFileIconDataUrl(exePath) {
  try {
    const img = await app.getFileIcon(exePath, { size: 'large' });
    if (!img || img.isEmpty()) return '';
    return img.toDataURL();
  } catch {
    return '';
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    frame: false,
    backgroundColor: '#0A0D15',
    title: 'Orbit Launcher',
    icon: appIconPath(),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isHttpUrl(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) {
      event.preventDefault();
      if (isHttpUrl(url)) shell.openExternal(url);
    }
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i')) {
      mainWindow.webContents.toggleDevTools();
      event.preventDefault();
    }
    if (input.key === 'F5' && isDev) {
      mainWindow.reload();
      event.preventDefault();
    }
  });

  const sendWindowState = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('orbit:window-state', {
      maximized: mainWindow.isMaximized(),
      focused: mainWindow.isFocused(),
    });
  };
  mainWindow.on('maximize', sendWindowState);
  mainWindow.on('unmaximize', sendWindowState);
  mainWindow.on('focus', sendWindowState);
  mainWindow.on('blur', sendWindowState);
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' });
}

function registerIpc() {
  const actions = {
    bootstrap: () => service.getBootstrap(),
    'catalog:refreshSource': (id) => service.refreshSource(id),
    'catalog:addSource': (url) => service.addSource(url),
    'catalog:removeSource': (id) => service.removeSource(id),
    'catalog:addManual': (input) => service.addManualGame(input),
    'catalog:removeManual': (id) => service.removeManualGame(id),
    'install:start': (key) => service.startInstall(key),
    'install:pause': (key) => service.pauseJob(key),
    'install:resume': (key) => service.resumeJob(key),
    'install:retry': (key) => service.retryJob(key),
    'install:cancel': (key) => service.cancelJob(key),
    'install:clearFinished': () => service.clearFinishedJobs(),
    'library:launch': (key) => service.launch(key),
    'library:stop': (key) => service.stop(key),
    'library:setFavorite': (key, value) => service.setFavorite(key, value),
    'library:uninstall': (key) => service.uninstall(key),
    'library:scan': () => service.scanInstalled(),
    'apps:search': (query) => service.searchApps(query),
    'apps:add': (id) => service.addApp(id),
    'profile:update': (patch) => service.updateProfile(patch),
    'profile:addFriend': (name) => service.addFriend(name),
    'profile:removeFriend': (id) => service.removeFriend(id),
    'library:reveal': (key) => {
      const entry = service._library.find((e) => e.key === key);
      if (entry && entry.exe && fs.existsSync(entry.exe)) {
        shell.showItemInFolder(entry.exe);
        return true;
      }
      throw new Error('Файл игры не найден');
    },
    'settings:update': (patch) => service.updateSettings(patch),
    'dialog:chooseDir': async (current) => {
      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Выберите папку для установки игр',
        defaultPath: current && fs.existsSync(current) ? current : os.homedir(),
        properties: ['openDirectory', 'createDirectory'],
        buttonLabel: 'Выбрать папку',
      });
      if (result.canceled || !result.filePaths.length) return null;
      return result.filePaths[0];
    },
    'shell:openExternal': async (url) => {
      if (!isHttpUrl(url)) throw new Error('Поддерживаются только http(s)-ссылки');
      await shell.openExternal(url);
      return true;
    },
    'shell:openPath': async (target) => {
      const err = await shell.openPath(String(target || ''));
      if (err) throw new Error(err);
      return true;
    },
    'window:minimize': () => {
      mainWindow?.minimize();
      return true;
    },
    'window:toggleMaximize': () => {
      if (!mainWindow) return false;
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
      return mainWindow.isMaximized();
    },
    'window:close': () => {
      mainWindow?.close();
      return true;
    },
    'window:isMaximized': () => Boolean(mainWindow && mainWindow.isMaximized()),
    'app:info': () => ({
      version: APP_VERSION,
      electron: process.versions.electron,
      node: process.versions.node,
      chrome: process.versions.chrome,
      platform: process.platform,
    }),
    'app:openDataDir': async () => {
      const err = await shell.openPath(service.dataDir);
      if (err) throw new Error(err);
      return true;
    },
    'devices:info': (force) => getDevicesInfo({ force: Boolean(force) }),
    'devices:openSettings': async (page) => {
      const uri = resolveDeviceSettingsUri(page);
      if (!uri) throw new Error('Неизвестная страница настроек устройства');
      await shell.openExternal(uri);
      return true;
    },
  };

  ipcMain.handle('orbit:call', async (_event, channel, args) => {
    const fn = actions[channel];
    if (!fn) return { ok: false, error: `Неизвестное действие: ${channel}` };
    try {
      const data = await fn(...(Array.isArray(args) ? args : []));
      return { ok: true, data };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : String(err) };
    }
  });
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);

  service = new LauncherService({
    dataDir: path.join(app.getPath('userData'), 'data'),
    defaultInstallDir: path.join(os.homedir(), 'OrbitGames'),
    version: APP_VERSION,
    iconProvider: getFileIconDataUrl,
  });

  service.on('event', (ev) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('orbit:event', ev);
    }
  });

  registerIpc();
  createWindow();
  await service.initialize();

  // Scan installed Steam / shortcut games in the background after the window is shown.
  const firstRunFile = path.join(service.dataDir, 'first-run.json');
  setTimeout(() => {
    if (!service || service._closed) return;
    service.scanInstalled({ silent: false }).catch(() => {});
    try {
      if (!fs.existsSync(firstRunFile)) fs.writeFileSync(firstRunFile, JSON.stringify({ firstRunAt: Date.now() }));
    } catch {
      /* ignore */
    }
  }, 900);

  // Dev-only visual capture (used by tools/capture.js); inactive in normal runs.
  if (process.env.ORBIT_CAPTURE_DIR) {
    runCapture(process.env.ORBIT_CAPTURE_DIR).catch(() => {}).finally(() => app.quit());
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

async function runCapture(dir) {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  fs.mkdirSync(dir, { recursive: true });
  const js = (code) => mainWindow.webContents.executeJavaScript(code);
  const shot = async (name) => {
    const img = await mainWindow.webContents.capturePage();
    fs.writeFileSync(path.join(dir, `${name}.png`), img.toPNG());
  };
  const nav = async (view, delay = 1000) => {
    await js(`document.querySelector('[data-action="nav"][data-view="${view}"]')?.click()`);
    await wait(delay);
  };
  const closeModal = async () => {
    await js(`document.querySelector('[data-action="close-modal"]')?.click()`);
    await wait(350);
  };
  await wait(7000);
  await shot('01-library');
  await nav('catalog');
  await shot('02-catalog');
  // open first catalog card details
  await js(`document.querySelector('#view .game-card .cover-btn')?.click()`);
  await wait(700);
  await shot('03-game-modal');
  await closeModal();
  await nav('downloads');
  await shot('04-downloads');
  await nav('profile');
  await shot('05-profile');
  await js(`document.querySelector('#view')?.scrollTo(0, 9999)`);
  await wait(450);
  await shot('05b-profile-friends');
  await js(`document.querySelector('#view')?.scrollTo(0, 0)`);
  await wait(250);
  await nav('settings');
  await wait(1500);
  await shot('06-settings');
  await js(`document.querySelector('#view')?.scrollTo(0, 9999)`);
  await wait(500);
  await shot('06-settings-devices-bottom');
  await js(`document.querySelector('#view')?.scrollTo(0, 0)`);
  await wait(300);
  for (const tab of ['gamepad', 'look', 'games', 'about']) {
    await js(`document.querySelector('[data-action="set-settings-tab"][data-tab="${tab}"]')?.click()`);
    await wait(500);
    await shot(`06-settings-${tab}`);
  }
  await js(`document.querySelector('[data-action="set-settings-tab"][data-tab="devices"]')?.click()`);
  await wait(400);
  await nav('library', 500);
  // Умный поиск приложений
  await js(`document.querySelector('[data-action="open-apps-modal"]')?.click()`);
  await wait(1600);
  await shot('07-apps-modal');
  await closeModal();
  // Подсказки в строке поиска (библиотека, магазин и приложения)
  await js(`(() => { const el = document.querySelector('#search'); if (!el) return; el.value = 'lu'; el.dispatchEvent(new Event('input', { bubbles: true })); el.focus(); })()`);
  await wait(1200);
  await shot('08-search-suggest');
  await js(`document.querySelector('#search-clear')?.click()`);
  await wait(300);
  if (process.env.ORBIT_CAPTURE_EXTRA) {
    const views = process.env.ORBIT_CAPTURE_EXTRA.split(',').map((s) => s.trim()).filter(Boolean);
    for (const view of views) {
      await nav(view);
      await wait(1200);
      await shot(`extra-${view}`);
    }
  }
}

app.on('window-all-closed', () => {
  if (service) service.shutdown();
  app.quit();
});

app.on('before-quit', () => {
  if (service) service.shutdown();
});

process.on('uncaughtException', (err) => {
  try {
    const logFile = path.join(app.getPath('userData'), 'orbit-error.log');
    fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${err && err.stack ? err.stack : err}\n`);
  } catch {
    /* ignore */
  }
});
