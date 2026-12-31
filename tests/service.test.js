'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { makeZip, makeTmpDir, rmDir, waitFor, startServer } = require('./helpers');
const { LauncherService, DEFAULT_SETTINGS } = require('../src/main/service');
const { sha256Text } = require('../src/main/util');

function makeService(extra = {}) {
  const root = makeTmpDir('orbit-svc-');
  const dataDir = path.join(root, 'data');
  const installDir = path.join(root, 'games');
  fs.mkdirSync(installDir, { recursive: true });
  const service = new LauncherService({
    dataDir,
    defaultInstallDir: installDir,
    version: '2.0.0-test',
    iconProvider: async () => 'data:image/png;base64,AAAA',
    ...extra,
  });
  const events = [];
  service.on('event', (ev) => events.push(ev));
  const cleanup = () => {
    try { service.shutdown(); } catch { /* ignore */ }
    rmDir(root);
  };
  return { service, events, root, dataDir, installDir, cleanup };
}

test('service: add source, install zip, launch cmd game, uninstall', async () => {
  const zipBuf = makeZip([
    { name: 'ZipGame-1.0/ZipGame.exe', data: 'MZ fake exe' },
    { name: 'ZipGame-1.0/data/readme.txt', data: 'hello' },
  ], { deflate: true });
  const zipSha = crypto.createHash('sha256').update(zipBuf).digest('hex');
  const cmdBuf = Buffer.from('@echo off\r\necho launched>"%~dp0launched.txt"\r\n', 'utf8');
  const cmdSha = crypto.createHash('sha256').update(cmdBuf).digest('hex');
  const badBuf = Buffer.from('this is not the file you expect', 'utf8');
  let catalogPayload = null;

  const srv = await startServer({
    '/zip-game.zip': zipBuf,
    '/hello.cmd': { data: cmdBuf, contentType: 'application/octet-stream' },
    '/bad.zip': badBuf,
    get '/catalog.json'() { return { data: catalogPayload, contentType: 'application/json' }; },
  });
  catalogPayload = JSON.stringify({
    name: 'Тестовый каталог',
    games: [
      {
        id: 'zip-game',
        title: 'Zip Game',
        tagline: 'Игра из архива',
        description: 'Проверочная игра',
        version: '1.2.3',
        genre: 'Аркада',
        size: zipBuf.length,
        url: '/zip-game.zip',
        sha256: zipSha,
        exeHints: ['ZipGame.exe'],
        theme: { from: '#112233', to: '#445566', accent: '#FFAA00' },
      },
      {
        id: 'cmd-game',
        title: 'Cmd Game',
        genre: 'Тест',
        size: cmdBuf.length,
        url: '/hello.cmd',
        sha256: cmdSha,
      },
      {
        id: 'bad-game',
        title: 'Bad Game',
        size: badBuf.length,
        url: '/bad.zip',
        sha256: '0'.repeat(64),
      },
    ],
  });

  const ctx = makeService();
  const { service, events, installDir } = ctx;
  try {
    service.initialize();
    const boot = service.getBootstrap();
    assert.equal(boot.catalog.length, 5, 'builtin catalog present');
    assert.ok(boot.catalog.every((it) => it.artwork.icon.startsWith('assets/catalog/')));

    const added = await service.addSource(`${srv.base}/catalog.json`);
    assert.equal(added.count, 3);
    assert.equal(added.name, 'Тестовый каталог');
    assert.equal(service.getBootstrap().catalog.length, 8);
    const item = service.getCatalogItem(`${added.id}:zip-game`);
    assert.equal(item.url, `${srv.base}/zip-game.zip`);
    assert.equal(item.sha256, zipSha);
    assert.equal(item.genre, 'Аркада');

    // --- install zip package
    service.startInstall(`${added.id}:zip-game`);
    await waitFor(() => service.getBootstrap().jobs.some((j) => j.key === `${added.id}:zip-game` && j.status === 'done'), { timeout: 10000 });
    const entry = service.getBootstrap().library.find((e) => e.key === `${added.id}:zip-game`);
    assert.ok(entry, 'installed entry exists');
    assert.equal(entry.origin, 'orbit');
    assert.equal(entry.title, 'Zip Game');
    assert.equal(entry.icon, 'data:image/png;base64,AAAA');
    assert.equal(fs.existsSync(entry.exe), true);
    assert.equal(path.basename(entry.exe), 'ZipGame.exe');
    assert.equal(path.dirname(entry.dir), path.resolve(installDir));
    assert.equal(fs.existsSync(path.join(entry.dir, 'data', 'readme.txt')), true);
    assert.equal(fs.existsSync(path.join(entry.dir, '.orbit.json')), true);
    assert.equal(fs.existsSync(path.join(installDir, '.orbit-cache')), true);
    const cacheFiles = fs.readdirSync(path.join(installDir, '.orbit-cache'));
    assert.equal(cacheFiles.some((f) => f.endsWith('.part') || f.endsWith('.staging')), false, 'cache cleaned after install');
    assert.ok(events.some((e) => e.type === 'toast' && /установлена/i.test(e.payload.message)));

    // installing again should not duplicate
    const again = service.startInstall(`${added.id}:zip-game`);
    assert.equal(again.alreadyInstalled, true);

    service.clearFinishedJobs();
    assert.equal(service.getBootstrap().jobs.length, 0);

    // --- install single-file .cmd package and launch it for real
    service.startInstall(`${added.id}:cmd-game`);
    await waitFor(() => service.getBootstrap().jobs.some((j) => j.key === `${added.id}:cmd-game` && j.status === 'done'), { timeout: 10000 });
    const cmdEntry = service.getBootstrap().library.find((e) => e.key === `${added.id}:cmd-game`);
    assert.ok(cmdEntry);
    assert.equal(path.basename(cmdEntry.exe), 'hello.cmd');
    assert.equal(fs.existsSync(cmdEntry.exe), true);

    await service.launch(cmdEntry.key);
    const marker = path.join(path.dirname(cmdEntry.exe), 'launched.txt');
    await waitFor(() => fs.existsSync(marker) && fs.readFileSync(marker, 'utf8').includes('launched'), { timeout: 10000 });
    await waitFor(() => service.getBootstrap().library.find((e) => e.key === cmdEntry.key).playCount >= 1, { timeout: 3000 });
    await waitFor(() => !service.getBootstrap().library.find((e) => e.key === cmdEntry.key)._running, { timeout: 10000 });

    // --- SHA-256 mismatch produces an error and leaves no files behind
    service.startInstall(`${added.id}:bad-game`);
    await waitFor(() => service.getBootstrap().jobs.some((j) => j.key === `${added.id}:bad-game` && j.status === 'error'), { timeout: 10000 });
    const badJob = service.getBootstrap().jobs.find((j) => j.key === `${added.id}:bad-game`);
    assert.match(badJob.error, /SHA-256/);
    assert.equal(service.getBootstrap().library.some((e) => e.key === `${added.id}:bad-game`), false);
    assert.equal(service.cancelJob(badJob.key).ok, true);

    // --- uninstall own game removes files and library entry
    const res = await service.uninstall(entry.key);
    assert.equal(res.removed, true);
    assert.equal(fs.existsSync(entry.dir), false);
    assert.equal(service.getBootstrap().library.some((e) => e.key === entry.key), false);

    // --- remove source removes its catalog items but keeps installed library
    assert.equal(service.removeSource(added.id).ok, true);
    assert.equal(service.getBootstrap().catalog.some((it) => it.sourceId === added.id), false);
    assert.equal(service.getBootstrap().catalog.length, 5);
    assert.equal(service.getBootstrap().library.some((e) => e.key === cmdEntry.key), true);
  } finally {
    ctx.cleanup();
    await srv.close();
  }
});

test('service: pause, resume and cancel keep partial data intact', async () => {
  const zipBuf = makeZip([{ name: 'SlowGame.exe', data: crypto.randomBytes(420 * 1024) }], { deflate: false });
  const zipSha = crypto.createHash('sha256').update(zipBuf).digest('hex');
  const srv = await startServer({
    '/slow.zip': { data: zipBuf, throttle: 14, chunkSize: 12 * 1024 },
    '/catalog.json': {
      contentType: 'application/json',
      data: JSON.stringify({
        name: 'Slow Store',
        games: [
          { id: 'slow-game', title: 'Slow Game', url: '/slow.zip', sha256: zipSha, size: zipBuf.length },
          { id: 'cancel-game', title: 'Cancel Game', url: '/slow.zip', size: zipBuf.length },
        ],
      }),
    },
  });
  const ctx = makeService();
  const { service, installDir } = ctx;
  try {
    service.initialize();
    const added = await service.addSource(`${srv.base}/catalog.json`);
    const key = `${added.id}:slow-game`;
    service.startInstall(key);
    await waitFor(() => {
      const j = service.getBootstrap().jobs.find((x) => x.key === key);
      return j && j.status === 'downloading' && j.downloaded > 0;
    }, { timeout: 8000 });
    service.pauseJob(key);
    await waitFor(() => service.getBootstrap().jobs.find((x) => x.key === key)?.status === 'paused', { timeout: 8000 });
    const pausedJob = service.getBootstrap().jobs.find((x) => x.key === key);
    const partial = pausedJob.downloaded;
    assert.ok(partial > 0 && partial < zipBuf.length, `partial=${partial}`);
    assert.equal(pausedJob.speed, 0);
    const cacheDir = path.join(installDir, '.orbit-cache');
    assert.ok(fs.readdirSync(cacheDir).some((f) => f.endsWith('.part')), 'partial file kept after pause');

    service.resumeJob(key);
    await waitFor(() => ['done', 'error'].includes(service.getBootstrap().jobs.find((x) => x.key === key)?.status), { timeout: 15000 });
    const finishedJob = service.getBootstrap().jobs.find((x) => x.key === key);
    assert.equal(finishedJob.status, 'done', `resume failed: ${finishedJob.error}`);
    const entry = service.getBootstrap().library.find((e) => e.key === key);
    assert.ok(entry);
    assert.equal(fs.statSync(entry.exe).size, 420 * 1024);
    const ranges = srv.stats.requests.filter((r) => r.url === '/slow.zip').map((r) => r.range);
    assert.ok(ranges.some((r) => /^bytes=\d+-$/.test(r) && r !== 'bytes=0-'), 'resume used Range header');

    // cancel while downloading removes job and partial file
    const ckey = `${added.id}:cancel-game`;
    service.startInstall(ckey);
    await waitFor(() => {
      const j = service.getBootstrap().jobs.find((x) => x.key === ckey);
      return j && j.status === 'downloading' && j.downloaded > 0;
    }, { timeout: 8000 });
    service.cancelJob(ckey);
    await waitFor(() => !service.getBootstrap().jobs.some((x) => x.key === ckey), { timeout: 8000 });
    assert.equal(service.getBootstrap().library.some((e) => e.key === ckey), false);
    assert.equal(fs.readdirSync(cacheDir).some((f) => f.endsWith('.part') || f.endsWith('.staging')), false);
  } finally {
    ctx.cleanup();
    await srv.close();
  }
});

test('service: manual games, settings and source validation', async () => {
  const srv = await startServer({
    '/not-json': { data: 'hello', contentType: 'text/plain' },
    '/missing.json': { status: 404, data: '' },
  });
  const ctx = makeService();
  const { service, installDir } = ctx;
  try {
    service.initialize();
    assert.equal(DEFAULT_SETTINGS.maxConcurrent, 2);

    // manual add/remove
    const added = service.addManualGame({ title: 'Ручная игра', url: 'https://example.com/manual.zip', genre: 'Квест' });
    assert.match(added.key, /^manual:manual-[0-9a-f]{8}$/);
    const manualItem = service.getCatalogItem(added.key);
    assert.equal(manualItem.sourceId, 'manual');
    assert.equal(manualItem.manual, true);
    assert.equal(service.addManualGame && service.getBootstrap().catalog.filter((i) => i.sourceId === 'manual').length, 1);
    assert.throws(() => service.addManualGame({ title: 'Плохая', url: 'magnet:?xt=urn:btih:1' }), /http/i);
    service.removeManualGame(manualItem.id);
    assert.equal(service.getBootstrap().catalog.some((i) => i.key === added.key), false);
    // invalid manual items are not persisted
    assert.equal(JSON.parse(fs.readFileSync(path.join(ctx.dataDir, 'manual.json'), 'utf8')).length, 0);

    // sources validation
    await assert.rejects(service.addSource('ftp://example.com/catalog.json'), /http/i);
    await assert.rejects(service.addSource(`${srv.base}/missing.json`), /HTTP 404/);
    await assert.rejects(service.addSource(`${srv.base}/not-json`), /JSON/);
    assert.throws(() => service.removeSource('orbit-open'), /нельзя удалить/i);

    // settings
    const newDir = path.join(ctx.root, 'custom games');
    service.updateSettings({ maxConcurrent: 4, installDir: newDir, accent: '#35d6ed', sounds: false });
    const s = service.getBootstrap().settings;
    assert.equal(s.maxConcurrent, 4);
    assert.equal(s.installDir, path.resolve(newDir));
    assert.equal(s.accent, '#35D6ED');
    assert.equal(s.sounds, false);
    assert.equal(fs.existsSync(newDir), true);
    assert.throws(() => service.updateSettings({ installDir: 'relative/dir' }), /абсолютный/i);
    const saved = JSON.parse(fs.readFileSync(path.join(ctx.dataDir, 'settings.json'), 'utf8'));
    assert.equal(saved.maxConcurrent, 4);
    assert.equal(saved.installDir, path.resolve(newDir));
  } finally {
    ctx.cleanup();
    await srv.close();
  }
});

test('service: persists installs across restart and restores interrupted jobs as paused', async () => {
  const zipBuf = makeZip([{ name: 'Persist.exe', data: 'MZ' }]);
  const zipSha = sha256Text(zipBuf.toString('latin1'));
  // sha256Text of latin1 differs from real sha; compute properly
  const realSha = crypto.createHash('sha256').update(zipBuf).digest('hex');
  assert.notEqual(zipSha, '');
  const srv = await startServer({
    '/p.zip': zipBuf,
    '/catalog.json': {
      contentType: 'application/json',
      data: JSON.stringify({
        name: 'Persist Store',
        games: [{ id: 'persist-game', title: 'Persist Game', url: '/p.zip', sha256: realSha, size: zipBuf.length }],
      }),
    },
  });
  const ctx = makeService();
  try {
    ctx.service.initialize();
    const added = await ctx.service.addSource(`${srv.base}/catalog.json`);
    const key = `${added.id}:persist-game`;
    ctx.service.startInstall(key);
    await waitFor(() => ctx.service.getBootstrap().jobs.find((j) => j.key === key)?.status === 'done', { timeout: 10000 });
    assert.equal(ctx.service.getBootstrap().library.length, 1);
    // Simulate a job that was still downloading when the app closed.
    const jobsFile = path.join(ctx.dataDir, 'jobs.json');
    fs.writeFileSync(jobsFile, JSON.stringify([{ key: 'x:y', sourceId: 'x', gameId: 'y', title: 'Interrupted', status: 'downloading', downloaded: 123, total: 456, speed: 999 }]));

    const restarted = new LauncherService({ dataDir: ctx.dataDir, defaultInstallDir: ctx.installDir, iconProvider: async () => '' });
    try {
      const boot = restarted.getBootstrap();
      assert.equal(boot.library.length, 1, 'library persisted');
      assert.equal(boot.library[0].title, 'Persist Game');
      assert.equal(boot.jobs[0].status, 'paused');
      assert.equal(boot.jobs[0].speed, 0);
      restarted.shutdown();
    } finally {
      restarted.shutdown();
    }
  } finally {
    ctx.cleanup();
    await srv.close();
  }
});

test('service: profile, friends, themes validation and favorites', async () => {
  const ctx = makeService();
  const { service, events, dataDir } = ctx;
  try {
    service.initialize();
    const boot = service.getBootstrap();
    assert.equal(boot.profile.name, 'Игрок');
    assert.equal(boot.profile.avatar, 0);
    assert.deepEqual(boot.profile.friends, []);
    assert.equal(boot.settings.theme, 'midnight');

    // Profile: normalisation, validation and change without text toast.
    events.length = 0;
    const updated = service.updateProfile({ name: '  Тестер   Игр ', status: '  В деле  ', avatar: 3, accent: '#35d6ed' });
    assert.equal(updated.name, 'Тестер Игр');
    assert.equal(updated.status, 'В деле');
    assert.equal(updated.avatar, 3);
    assert.equal(updated.accent, '#35D6ED');
    assert.ok(events.some((e) => e.type === 'profile' && e.payload.name === 'Тестер Игр'));
    assert.ok(events.some((e) => e.type === 'toast' && /Профиль сохранён/.test(e.payload.message)));
    events.length = 0;
    service.updateProfile({ avatar: 99 });
    assert.equal(service.getProfile().avatar, 5, 'avatar clamped to available styles');
    assert.equal(events.some((e) => e.type === 'toast'), false, 'appearance change is silent');
    assert.throws(() => service.updateProfile({ name: '   ' }), /имя/i);
    assert.throws(() => service.updateProfile({ name: 'я'.repeat(25) }), /24/);
    assert.throws(() => service.updateProfile({ status: 'я'.repeat(71) }), /70/);

    // Friends: add, duplicates, removal and persistence.
    service.addFriend('  NeonFox ');
    service.addFriend('Mira_Play');
    let prof = service.getBootstrap().profile;
    assert.equal(prof.friends.length, 2);
    assert.equal(prof.friends[0].name, 'NeonFox');
    assert.ok(prof.friends[0].id.startsWith('f-'));
    assert.ok(prof.friends[0].since > 0);
    assert.ok(prof.friends[0].avatar >= 0 && prof.friends[0].avatar < 6);
    assert.ok(prof.friends[0].status.length > 0);
    assert.throws(() => service.addFriend('neonfox'), /уже/i);
    assert.throws(() => service.addFriend('  '), /Введите/i);
    const victimId = prof.friends[1].id;
    prof = service.removeFriend(victimId);
    assert.equal(prof.friends.length, 1);
    assert.equal(prof.friends.some((f) => f.id === victimId), false);
    assert.throws(() => service.removeFriend(victimId), /не найден/i);
    const savedProfile = JSON.parse(fs.readFileSync(path.join(dataDir, 'profile.json'), 'utf8'));
    assert.equal(savedProfile.name, 'Тестер Игр');
    assert.equal(savedProfile.friends.length, 1);

    // Themes: valid ids are stored, unknown ones are ignored.
    service.updateSettings({ theme: 'aurora' });
    assert.equal(service.getBootstrap().settings.theme, 'aurora');
    service.updateSettings({ theme: 'definitely-not-a-theme' });
    assert.equal(service.getBootstrap().settings.theme, 'aurora');

    // Favorites on a library entry.
    service._library = [{
      key: 'manual:test-fav', origin: 'manual', gameId: 'test-fav', sourceId: 'manual', title: 'Fav Game',
      genre: 'Квест', dir: ctx.root, exe: path.join(ctx.root, 'missing.exe'), args: [], sizeOnDisk: 10,
      installedAt: Date.now(), lastPlayed: 0, playCount: 0, playTimeSec: 0,
    }];
    service._saveLibrary();
    events.length = 0;
    assert.equal(service.setFavorite('manual:test-fav', true).favorite, true);
    assert.equal(service.getBootstrap().library[0].favorite, true);
    assert.ok(events.some((e) => e.type === 'library'));
    assert.ok(events.some((e) => e.type === 'toast' && /избранн/i.test(e.payload.message)));
    assert.equal(JSON.parse(fs.readFileSync(path.join(dataDir, 'library.json'), 'utf8')).entries[0].favorite, true);
    assert.equal(service.setFavorite('manual:test-fav', false).favorite, false);
    assert.throws(() => service.setFavorite('manual:nope', true), /не найдена/i);

    // Reload from disk keeps profile and favorite state.
    const restarted = new LauncherService({ dataDir, defaultInstallDir: ctx.installDir, iconProvider: async () => '' });
    const boot2 = restarted.getBootstrap();
    assert.equal(boot2.profile.name, 'Тестер Игр');
    assert.equal(boot2.profile.friends.length, 1);
    assert.equal(boot2.settings.theme, 'aurora');
    assert.equal(boot2.library[0].favorite, false);
    restarted.shutdown();
  } finally {
    ctx.cleanup();
  }
});

test('service: smart app search, addApp, playtime checkpoints, stop and shutdown', async () => {
  const ctx = makeService();
  const { service, dataDir, root } = ctx;
  const appDir = path.join(root, 'apps');
  fs.mkdirSync(appDir, { recursive: true });
  // A tiny batch "game" that stays alive long enough to be stopped and to count play time.
  const sleepCmd = path.join(appDir, 'Sleep App.cmd');
  fs.writeFileSync(sleepCmd, '@echo off\r\nping -n 20 127.0.0.1 >nul\r\n', 'utf8');
  const sleepEntry = {
    id: 'app-sleep', key: 'shortcut:sleep', name: 'Sleep App', target: sleepCmd, workdir: appDir,
    desc: 'Quiet helper', args: [], lnk: '',
  };
  const noiseEntry = {
    id: 'app-noise', key: 'shortcut:noise', name: 'dfrgui', target: 'C:\\Windows\\System32\\dfrgui.exe', workdir: 'C:\\Windows\\System32',
    desc: 'Optimizes files and fragments on your volumes so that your computer runs more efficiently.', args: [], lnk: '',
  };
  try {
    service.initialize();
    service._appIndex = [noiseEntry, sleepEntry];

    // Short queries must not match descriptions or loose letter subsequences.
    assert.deepEqual((await service.searchApps('lu')).apps, []);
    assert.deepEqual((await service.searchApps('')).apps.map((a) => a.id).sort(), ['app-noise', 'app-sleep']);
    const fuzzy = await service.searchApps('slp');
    assert.deepEqual(fuzzy.apps.map((a) => a.id), ['app-sleep'], 'subsequence match works for 3+ letters in names');
    assert.equal(fuzzy.apps[0].inLibrary, false);
    assert.match(fuzzy.apps[0].dir, /apps$/);
    assert.equal((await service.searchApps('volumes')).apps[0].id, 'app-noise', 'description still searchable from 3 letters');

    // addApp puts the program into the library and makes it launchable.
    const added = await service.addApp('app-sleep');
    assert.equal(added.ok, true);
    assert.match(added.key, /^shortcut:/);
    assert.equal((await service.searchApps('sleep')).apps[0].inLibrary, true);
    const addedAgain = await service.addApp('app-sleep');
    assert.equal(addedAgain.existing, true);
    assert.equal(service.getBootstrap().library.filter((e) => e.key === added.key).length, 1);
    await assert.rejects(service.addApp('missing-app'), /не найдено/i);
    const entry = service.getBootstrap().library.find((e) => e.key === added.key);
    assert.equal(entry.title, 'Sleep App');
    assert.equal(entry.playTimeSec, 0);

    service.setFavorite(entry.key, true);

    // Launch: running flags, playStartedAt and live session bookkeeping.
    const launched = await service.launch(entry.key);
    assert.equal(launched.ok, true);
    const live = service._library.find((e) => e.key === entry.key);
    assert.equal(live._running, true);
    assert.equal(live.playCount, 1);
    assert.ok(live.playStartedAt > 0);
    assert.ok(live._pid > 0);
    // Emulate 25 seconds of play and a periodic checkpoint.
    live._startedAt -= 25000;
    live.playStartedAt -= 25000;
    service._checkpointPlay(live, true);
    assert.equal(live._running, true, 'checkpoint keeps the game marked as running');
    assert.ok(live.playTimeSec >= 25 && live.playTimeSec < 40, `checkpointed=${live.playTimeSec}`);
    const liveCheckpoint = service.getBootstrap().library.find((e) => e.key === entry.key);
    assert.ok(liveCheckpoint.playTimeSec >= 25, 'checkpoint is visible in the library snapshot');
    const savedRunning = JSON.parse(fs.readFileSync(path.join(dataDir, 'library.json'), 'utf8')).entries.find((e) => e.key === entry.key);
    assert.ok(savedRunning.playTimeSec >= 25, 'checkpoint persists play time');
    assert.equal(typeof savedRunning.favorite, 'boolean');
    assert.equal(typeof savedRunning.playStartedAt, 'number');

    // Stop: the process tree is terminated and the session is finalized.
    service.stop(entry.key);
    await waitFor(() => !service._library.find((e) => e.key === entry.key)._running, { timeout: 8000 });
    const stopped = service._library.find((e) => e.key === entry.key);
    assert.ok(stopped.playTimeSec >= 25, `stopped play time=${stopped.playTimeSec}`);
    assert.ok(stopped.lastPlayed > 0);
    assert.equal(stopped.playStartedAt, undefined);
    assert.equal(stopped._pid, undefined);
    assert.equal(stopped._startedAt, undefined);
    assert.equal(stopped._sessionId, undefined);
    assert.equal(stopped._basePlaySec, undefined);
    assert.equal(stopped.favorite, true);
    const savedStopped = JSON.parse(fs.readFileSync(path.join(dataDir, 'library.json'), 'utf8')).entries.find((e) => e.key === entry.key);
    assert.equal(savedStopped._running, undefined);
    assert.equal(savedStopped.playStartedAt, undefined);
    assert.ok(savedStopped.playTimeSec >= 25);
    assert.equal(service._playTimers.size, 0, 'play timer cleared');

    // Shutdown while a game is running also records the elapsed time.
    await service.launch(entry.key);
    const second = service._library.find((e) => e.key === entry.key);
    second._startedAt -= 40000;
    second.playStartedAt -= 40000;
    const timeBeforeShutdown = second.playTimeSec;
    service.shutdown();
    const afterShutdown = service._library.find((e) => e.key === entry.key);
    assert.ok(!afterShutdown._running);
    assert.ok(afterShutdown.playTimeSec >= timeBeforeShutdown + 39, `shutdown play time=${afterShutdown.playTimeSec}`);
    assert.equal(afterShutdown.playStartedAt, undefined);
    assert.equal(service._playTimers.size, 0);
    const savedFinal = JSON.parse(fs.readFileSync(path.join(dataDir, 'library.json'), 'utf8')).entries.find((e) => e.key === entry.key);
    assert.equal(savedFinal._running, undefined);
    assert.ok(savedFinal.playTimeSec >= timeBeforeShutdown + 39);

    // A globals-only restart strips runtime flags and keeps accumulated time.
    const dirty = JSON.parse(fs.readFileSync(path.join(dataDir, 'library.json'), 'utf8'));
    Object.assign(dirty.entries[0], { _running: true, _pid: 999999, _startedAt: Date.now(), playStartedAt: Date.now(), _sessionId: 'x', _basePlaySec: 1 });
    fs.writeFileSync(path.join(dataDir, 'library.json'), JSON.stringify(dirty));
    const restarted = new LauncherService({ dataDir, defaultInstallDir: ctx.installDir, iconProvider: async () => '' });
    const restoredEntry = restarted.getBootstrap().library.find((e) => e.key === entry.key);
    assert.ok(restoredEntry, 'added app survives restart');
    assert.equal(restoredEntry.title, 'Sleep App');
    assert.equal(restoredEntry._running, undefined);
    assert.equal(restoredEntry._pid, undefined);
    assert.equal(restoredEntry._startedAt, undefined);
    assert.equal(restoredEntry.playStartedAt, undefined);
    assert.equal(restoredEntry._sessionId, undefined);
    assert.equal(restoredEntry._basePlaySec, undefined);
    assert.ok(restoredEntry.playTimeSec >= timeBeforeShutdown + 39);
    assert.equal(restoredEntry.favorite, true);
    restarted.shutdown();
  } finally {
    ctx.cleanup();
  }
});

test('service: catalogs.json config adds only direct HTTP(S) catalog sources', async () => {
  const srv = await startServer({
    '/catalog.json': JSON.stringify({
      name: 'Каталог из конфига',
      games: [{
        id: 'cfg-game',
        title: 'Config Game',
        genre: 'Аркада',
        size: 1024,
        url: '/cfg-game.zip',
        sha256: 'a'.repeat(64),
      }],
    }),
  });
  const ctx = makeService();
  const { service, dataDir } = ctx;
  try {
    // Без файла создаётся шаблон для ручного редактирования.
    await service.initialize();
    const template = JSON.parse(fs.readFileSync(path.join(dataDir, 'catalogs.json'), 'utf8'));
    assert.deepEqual(template.catalogs, []);
    assert.ok(typeof template.hint === 'string' && template.hint.length > 10);

    // Конфиг: строка, объект с именем, magnet и мусор — принимаются только http(s)-каталоги.
    fs.writeFileSync(path.join(dataDir, 'catalogs.json'), JSON.stringify({
      catalogs: [
        `${srv.base}/catalog.json`,
        { name: 'Дубль', url: `${srv.base}/catalog.json` },
        'magnet:?xt=urn:btih:0000000000000000000000000000000000000000',
        { name: 'Торрент', url: 'magnet:?xt=urn:btih:1111' },
        'ftp://example.com/catalog.json',
        42,
        null,
      ],
    }));
    const again = new LauncherService({
      dataDir,
      defaultInstallDir: ctx.installDir,
      version: '2.0.0-test',
      iconProvider: async () => '',
    });
    try {
      await again.initialize();
      const boot = again.getBootstrap();
      const remote = boot.sources.filter((s) => s.kind === 'remote');
      assert.equal(remote.length, 1, 'only the http catalog is added, duplicates and magnet ignored');
      assert.equal(remote[0].url, `${srv.base}/catalog.json`);
      await waitFor(() => again.getBootstrap().catalog.some((it) => it.title === 'Config Game'), { timeout: 8000 });
      const item = again.getBootstrap().catalog.find((it) => it.title === 'Config Game');
      assert.equal(item.sourceName, 'Каталог из конфига');
      assert.equal(item.url, `${srv.base}/cfg-game.zip`);
      const savedSources = JSON.parse(fs.readFileSync(path.join(dataDir, 'sources.json'), 'utf8'));
      assert.equal(savedSources.filter((s) => s.url === `${srv.base}/catalog.json`).length, 1);

      // Удаление источника в интерфейсе убирает его и из catalogs.json, чтобы он не вернулся после перезапуска.
      again.removeSource(remote[0].id);
      const afterRemove = JSON.parse(fs.readFileSync(path.join(dataDir, 'catalogs.json'), 'utf8'));
      assert.equal(afterRemove.catalogs.some((e) => JSON.stringify(e).includes(`${srv.base}/catalog.json`)), false);
      assert.equal(afterRemove.catalogs.some((e) => JSON.stringify(e).includes('magnet:')), true, 'unrelated entries stay untouched');
      assert.equal(again.getBootstrap().catalog.some((it) => it.title === 'Config Game'), false);
    } finally {
      again.shutdown();
    }
  } finally {
    ctx.cleanup();
    await srv.close();
  }
});
