'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const { EventEmitter } = require('node:events');

const {
  STRATEGIES,
  VIDEO_HOSTS,
  parseSocketAddr,
  tokenize,
  compile,
  openBundle,
  discoverStrategies,
  naturalSortStrategies,
  readUserLists,
  writeUserLists,
  previewStrategy,
  labelsFor,
  recommend,
  createEngine,
} = require('./engine.cjs');
const {
  createStore,
  DEFAULT_CONFIG,
  exportBackupObject,
  parseBackupObject,
} = require('./store.cjs');
const { renderAppIconPng, renderTrayIconPng, buildIcoBuffer } = require('./icons.cjs');
const {
  RELEASE_CATALOG,
  RELEASE_SHA256,
  listInstalledReleases,
  downloadFlowsealRelease,
  checkFlowsealLatest,
} = require('./downloader.cjs');
const { TASK_NAME, getAutostartStatus, setAutostart } = require('./autostart.cjs');
const {
  redactPaths,
  probeStunUdp,
  resetWinDivertAndNetwork,
  runHealthCheck,
  formatDiagnosticReport,
} = require('./diagnostics.cjs');
const {
  compareSemver,
  parseChecksumsTxt,
  isAllowedDownloadUrl,
  checkAppUpdate,
  downloadAppUpdate,
} = require('./app-updater.cjs');
const {
  DOMAIN_PRESET_CATEGORIES,
  INCLUDE_DOMAIN_PRESETS,
  EXCLUDE_DOMAIN_PRESETS,
  STARTER_RF_PRESET_IDS,
  isPresetActive,
  toggleDomainPreset,
  applyManyPresets,
} = require('./domain-presets.cjs');
const {
  DNS_PRESETS,
  buildDnsQueryPacket,
  probeDnsServer,
  matchDnsPreset,
  parseDnsAdaptersJson,
  getSystemDnsStatus,
  applySystemDns,
} = require('./dns-presets.cjs');
const {
  YTIMG_DOMAINS,
  parseManagedHostsStatus,
  applyManagedHostsContent,
  removeManagedHostsContent,
  formatCurlProbeError,
  probeYtimgIps,
} = require('./ytimg-fix.cjs');
const { runAutoFix, pickInstallerCandidates } = require('./autofix.cjs');
const { checkElevated, relaunchElevated } = require('./elevation.cjs');
const {
  validateInstallDir,
  copyDirectoryWithProgress,
  stopOtherInstances,
  createWindowsShortcuts,
  runInstallPipeline,
} = require('./installer-backend.cjs');
const {
  parseTasklistCsv,
  classifyProcesses,
  parseTunnelAdaptersJson,
  parseProxyRegistry,
  scanConflicts,
} = require('./conflicts.cjs');
const { isSameLocalFileUrl } = require('./url-guard.cjs');
const { computeNetworkFingerprint, createNetworkWatcher } = require('./net-watch.cjs');

const FIXTURE_SCRIPT = [
  '@echo off',
  'set "BIN=%~dp0bin\\"',
  'set "LISTS=%~dp0lists\\"',
  'set "LUA=%~dp0lua\\"',
  'start "zapret: %~n0" /min "%BIN%winws2.exe" --wf-tcp-out=80,443,2053,%GameFilterTCP% --wf-udp-out=443,19294-19344,%GameFilterUDP% %YoutubeWSOptions% --lua-init=@%LUA%zapret-lib.lua ^',
  '--template=i --name="Discord Voice" --filter-udp=19294-19344 --filter-l7=discord,stun --new ^',
  '--template=i --name="Discord Media" --filter-tcp=2053 --hostlist-domains=discord.media --new ^',
  '--template=i --name=Youtube --filter-udp=443 --hostlist="%LISTS%list-google.txt" --new ^',
  '--template=i --name="Domain Quic" --filter-udp=443 --hostlist="%LISTS%list-general.txt" --new ^',
  '--template=i --name="Domain TLS" --filter-tcp=80,443 --hostlist="%LISTS%list-general.txt" --hostlist="%LISTS%list-general-user.txt" --hostlist-exclude="%LISTS%list-exclude.txt" --hostlist-exclude="%LISTS%list-exclude-user.txt" --new ^',
  '%YoutubeWSProfile% ^',
  '--template=i --name=Ipset --filter-tcp=80,443 --ipset="%LISTS%ipset-all.txt" --new ^',
  '--template=i --name="GameFilter TCP" --filter-tcp=%GameFilterTCP% --ipset="%LISTS%ipset-all.txt" --new ^',
  '--template=i --name="GameFilter UDP" --filter-udp=%GameFilterUDP% --ipset="%LISTS%ipset-all.txt"',
].join('\r\n');

const V1_FIXTURE_SCRIPT = [
  '@echo off',
  'set "BIN=%~dp0bin\\"',
  'set "LISTS=%~dp0lists\\"',
  'start "zapret: %~n0" /min "%BIN%winws.exe" --wf-tcp=80,443,2053,%GameFilterTCP% --wf-udp=443,19294-19344,%GameFilterUDP% ^',
  '--filter-udp=443 --hostlist="%LISTS%list-general.txt" --hostlist-exclude="%LISTS%list-exclude.txt" --dpi-desync=fake --dpi-desync-fake-quic="%BIN%quic_initial_www_google_com.bin" --new ^',
  '--filter-udp=19294-19344 --filter-l7=discord,stun --dpi-desync=fake --dpi-desync-fake-discord="%BIN%ACTIVE_DISCORD_UDP.bin" --new ^',
  '--filter-tcp=2053 --hostlist-domains=discord.media --dpi-desync=multisplit --new ^',
  '--filter-tcp=443 --hostlist="%LISTS%list-google.txt" --dpi-desync=multisplit --dpi-desync-split-seqovl-pattern="%BIN%tls_clienthello_www_google_com.bin" --new ^',
  '--filter-tcp=80,443 --hostlist="%LISTS%list-general.txt" --dpi-desync=multisplit --new ^',
  '--filter-tcp=%GameFilterTCP% --ipset="%LISTS%ipset-all.txt" --dpi-desync=multisplit --new ^',
  '--filter-udp=%GameFilterUDP% --ipset="%LISTS%ipset-all.txt" --dpi-desync=fake',
].join('\r\n');

function createSyntheticBundleDir(extraStrategies = [], opts = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zapret-bundle-'));
  fs.mkdirSync(path.join(tmpDir, 'bin'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, 'lua'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, 'lists'), { recursive: true });

  fs.writeFileSync(
    path.join(tmpDir, 'service.bat'),
    `@echo off\r\nset "LOCAL_VERSION=${opts.version || '2.0.0'}"\r\n`
  );
  for (const rel of [
    'bin/winws2.exe',
    'bin/WinDivert64.sys',
    'bin/WinDivert.dll',
    'bin/cygwin1.dll',
    'lua/blobs.lua',
    'lua/zapret-lib.lua',
    'lua/zapret-antidpi.lua',
  ]) {
    fs.writeFileSync(path.join(tmpDir, rel), 'stub');
  }
  if (opts.withYoutubeWsLua) {
    fs.writeFileSync(path.join(tmpDir, 'lua/wssize-compensate.lua'), 'stub');
    fs.writeFileSync(path.join(tmpDir, 'lua/wssize-retry.lua'), 'stub');
  }
  const script = opts.script || FIXTURE_SCRIPT;
  fs.writeFileSync(path.join(tmpDir, 'general.bat'), script);
  for (const name of extraStrategies) {
    fs.writeFileSync(path.join(tmpDir, name), script);
  }
  return tmpDir;
}

function createSyntheticV1BundleDir(extraStrategies = [], version = '1.10.4') {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zapret-v1-bundle-'));
  fs.mkdirSync(path.join(tmpDir, 'bin'), { recursive: true });
  fs.mkdirSync(path.join(tmpDir, 'lists'), { recursive: true });
  fs.writeFileSync(
    path.join(tmpDir, 'service.bat'),
    `@echo off\r\nset "LOCAL_VERSION=${version}"\r\n`
  );
  for (const rel of [
    'bin/winws.exe',
    'bin/WinDivert64.sys',
    'bin/WinDivert.dll',
    'bin/cygwin1.dll',
  ]) {
    fs.writeFileSync(path.join(tmpDir, rel), 'stub');
  }
  fs.writeFileSync(path.join(tmpDir, 'general.bat'), V1_FIXTURE_SCRIPT);
  for (const name of extraStrategies) {
    fs.writeFileSync(path.join(tmpDir, name), V1_FIXTURE_SCRIPT);
  }
  return tmpDir;
}

function makeFakeRealContext({ delayMs = 2, passFn } = {}) {
  let nextPid = 4200;
  let seq = 0;
  return () => ({
    tasklistPath: 'tasklist.exe',
    async ensureIdle() {},
    async startProcess(_bundle, _setup, strategy) {
      const child = new EventEmitter();
      child.pid = (nextPid += 1);
      child.exitCode = null;
      child.signalCode = null;
      child.kill = () => {
        child.exitCode = 0;
        child.emit('exit', 0);
      };
      child.strategy = strategy;
      return child;
    },
    async probe(setup, label) {
      await new Promise((r) => setTimeout(r, delayMs));
      seq += 1;
      if (typeof passFn === 'function') {
        return passFn({ setup, label, seq });
      }
      return 45;
    },
    async sampleMetrics() {
      return { memoryMb: 18.4, cpuPercent: 0.2 };
    },
  });
}

function compileProfile(profile, gameStr = '192.0.2.42:27015') {
  const game = gameStr ? parseSocketAddr(gameStr) : null;
  return compile(FIXTURE_SCRIPT, profile, game);
}

test('games_do_not_include_web_or_general_ipset', () => {
  const args = compileProfile('games');
  assert.equal(args.filter((a) => a === '--ipset-ip=192.0.2.42').length, 2);
  assert.equal(
    args.some(
      (a) =>
        a.includes('ipset-all.txt') ||
        a.startsWith('--hostlist=') ||
        a === '--name=Discord Voice'
    ),
    false
  );
  assert.throws(() => compile(FIXTURE_SCRIPT, 'games', null), /IP и порт/);
});

test('video_and_chat_are_scoped', () => {
  const video = compileProfile('video');
  assert.equal(video.includes('--name=Youtube'), true);
  assert.equal(video.filter((a) => a === VIDEO_HOSTS).length, 2);
  assert.equal(
    video.some(
      (a) =>
        a.includes('Discord') ||
        a.includes('list-general') ||
        a.includes('ipset-all')
    ),
    false
  );

  const chat = compileProfile('chat');
  assert.equal(chat.includes('--name=Discord Voice'), true);
  assert.equal(
    chat.some((a) => a.startsWith('--hostlist-domains=discord.com,')),
    true
  );
  assert.equal(
    chat.some((a) => a.includes('Youtube') || a.includes('list-google')),
    false
  );
});

test('all_without_game_does_not_enable_game_rules', () => {
  const args = compile(FIXTURE_SCRIPT, 'all', null);
  assert.equal(args.some((a) => a.includes('ipset-all.txt')), true);
  assert.equal(args.some((a) => a.includes('GameFilter')), false);
  assert.equal(
    args.some((a) => a === '%YoutubeWSOptions%' || a === '%YoutubeWSProfile%'),
    false
  );
});

test('reject_unrecognized_syntax', () => {
  assert.throws(
    () =>
      compile(
        FIXTURE_SCRIPT.replace('--template=i', '--template=j'),
        'all',
        null
      ),
    /шаблон/
  );
  assert.throws(
    () => compile(FIXTURE_SCRIPT.replace('%LISTS%', '%UNKNOWN%'), 'all', null),
    /переменная/
  );
  assert.throws(() => tokenize('--name="Unclosed'), /Кавычки/);
});

test('parseSocketAddr validates IPv4, IPv6, ports, unspecified and multicast', () => {
  const v4 = parseSocketAddr(' 192.0.2.10:27015 ');
  assert.deepEqual(v4, { ip: '192.0.2.10', port: 27015, family: 4 });

  const v6 = parseSocketAddr('[2001:db8::1]:443');
  assert.deepEqual(v6, { ip: '2001:db8::1', port: 443, family: 6 });

  for (const invalid of [
    '',
    '192.0.2.10',
    '192.0.2.10:0',
    '192.0.2.10:65536',
    '192.0.2.10:abc',
    '0.0.0.0:27015',
    '224.0.0.1:27015',
    '239.255.255.250:1900',
    '[::]:27015',
    '[0:0:0:0:0:0:0:0]:27015',
    '[ff02::1]:27015',
    '2001:db8::1:443',
    'not-an-ip:27015',
  ]) {
    assert.throws(() => parseSocketAddr(invalid), /IP:порт/, `Expected fail for ${invalid}`);
  }
});

test('recommends_only_when_all_targets_pass_twice', () => {
  const sample = (strategy, pairs) => ({
    strategy,
    checks: pairs.map(([passes, latencyMs]) => ({
      label: 'Test',
      passes,
      latencyMs,
    })),
  });

  const baseline = sample('off', [
    [0, null],
    [2, 10],
  ]);
  const partial = sample('partial', [
    [1, 1],
    [2, 1],
  ]);
  const slow = sample('slow', [
    [2, 99],
    [2, 20],
  ]);
  const fast = sample('fast', [
    [2, 20],
    [2, 20],
  ]);

  assert.equal(recommend(baseline, [partial, fast, slow]), 'fast');
  assert.equal(recommend(baseline, [partial]), null);
});

test('does_not_recommend_if_baseline_works', () => {
  const baseline = {
    strategy: 'Без Zapret',
    checks: [{ label: 'Test', passes: 2, latencyMs: 99 }],
  };
  const candidate = {
    strategy: 'fast',
    checks: [{ label: 'Test', passes: 2, latencyMs: 10 }],
  };
  assert.equal(recommend(baseline, [candidate]), null);
});

test('engine_recommends_then_starts_and_stops_with_metrics', async () => {
  const bundleDir = createSyntheticBundleDir([
    'general (ALT).bat',
    'general (ALT2).bat',
    'general (ALT3).bat',
  ]);
  try {
    const engine = createEngine({
      platform: 'win32',
      metricsIntervalMs: 25,
      contextFactory: makeFakeRealContext({
        delayMs: 2,
        passFn: ({ label, seq }) => {
          // Baseline (first 2 probes) fails, general.bat partially fails, ALT & ALT2 pass
          if (seq <= 2) return null;
          if (seq <= 4) return seq === 3 ? 50 : null;
          if (label === 'Игра · TCP') return seq <= 6 ? 25 : 40;
          return 45;
        },
      }),
    });
    const events = [];
    engine.on('event', (ev) => events.push(ev));

    await engine.autotest({ folder: bundleDir, profile: 'games', game: '192.0.2.10:27015' });

    const trialEvents = events.filter((e) => e.type === 'trial');
    const doneEvent = events.find((e) => e.type === 'done');
    assert.equal(trialEvents.length, STRATEGIES.length + 1);
    assert.ok(doneEvent);
    assert.equal(doneEvent.recommended, 'general (ALT).bat');

    events.length = 0;
    await engine.start({
      folder: bundleDir,
      profile: 'games',
      game: '192.0.2.10:27015',
      strategy: doneEvent.recommended,
    });

    const activeEvent = events.find((e) => e.type === 'active');
    assert.ok(activeEvent);
    assert.equal(activeEvent.pid > 0, true);
    assert.equal(activeEvent.executable, 'winws2.exe');
    assert.equal(engine.getSnapshot().status, 'active');

    await new Promise((r) => setTimeout(r, 40));
    assert.equal(
      events.some((e) => e.type === 'metrics' && e.memoryMb === 18.4),
      true
    );

    await engine.stop();
    assert.equal(
      events.some((e) => e.type === 'stopped'),
      true
    );
    assert.equal(engine.getSnapshot().status, 'off');
    await engine.dispose();
  } finally {
    fs.rmSync(bundleDir, { recursive: true, force: true });
  }
});

test('full_autotest_tests_all_bundle_strategies', async () => {
  const bundleDir = createSyntheticBundleDir([
    'general (ALT).bat',
    'general (ALT2).bat',
    'general (ALT3).bat',
    'general (ALT4).bat',
    'general (FAKE TLS AUTO).bat',
  ]);
  try {
    let curStrat = '';
    const baseFactory = makeFakeRealContext({ delayMs: 2 });
    const engine = createEngine({
      platform: 'win32',
      contextFactory: () => {
        const ctx = baseFactory();
        const origStart = ctx.startProcess.bind(ctx);
        ctx.startProcess = async (b, setup, strat, sig) => {
          curStrat = strat;
          return origStart(b, setup, strat, sig);
        };
        ctx.probe = async () => (curStrat === 'general (ALT).bat' ? 42 : null);
        return ctx;
      },
    });
    const events = [];
    engine.on('event', (ev) => events.push(ev));

    await engine.autotest({ folder: bundleDir, profile: 'video', autotestMode: 'full' });

    const trialEvents = events.filter((e) => e.type === 'trial');
    const doneEvent = events.find((e) => e.type === 'done');
    assert.equal(trialEvents.length, 6 + 1);
    assert.equal(doneEvent.recommended, 'general (ALT).bat');
    await engine.dispose();
  } finally {
    fs.rmSync(bundleDir, { recursive: true, force: true });
  }
});

test('cancelled_worker_exits_without_probing', async () => {
  const bundleDir = createSyntheticBundleDir(['general (ALT).bat']);
  try {
    const engine = createEngine({
      platform: 'win32',
      contextFactory: makeFakeRealContext({ delayMs: 40 }),
    });
    const events = [];
    engine.on('event', (ev) => events.push(ev));

    const task = engine.autotest({ folder: bundleDir, profile: 'all' });
    await engine.stop();
    await task;

    assert.equal(
      events.some((e) => e.type === 'trial'),
      false
    );
    assert.equal(
      events.some((e) => e.type === 'done'),
      false
    );
    assert.equal(
      events.some((e) => e.type === 'stopped'),
      true
    );
    await engine.dispose();
  } finally {
    fs.rmSync(bundleDir, { recursive: true, force: true });
  }
});

test('bundle_validation_and_optional_user_lists', () => {
  const tmpDir = createSyntheticBundleDir();
  try {
    fs.writeFileSync(path.join(tmpDir, 'lists', 'list-general-user.txt'), '');

    const bundle = openBundle(tmpDir);
    const args = bundle.args('general.bat', 'all', null);
    assert.equal(args.some((a) => a.includes('list-general-user.txt')), true);
    assert.equal(args.some((a) => a.includes('list-exclude-user.txt')), false);

    fs.writeFileSync(path.join(tmpDir, 'service.bat'), 'set "LOCAL_VERSION=3.0.0"\n');
    assert.throws(() => openBundle(tmpDir), /Неподдерживаемая версия Flowseal/);

    fs.writeFileSync(path.join(tmpDir, 'service.bat'), 'set "LOCAL_VERSION=2.0.0"\n');
    fs.unlinkSync(path.join(tmpDir, 'bin', 'WinDivert64.sys'));
    assert.throws(() => openBundle(tmpDir), /WinDivert64\.sys/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('discoverStrategies and naturalSortStrategies order ALT variants properly', () => {
  const sorted = naturalSortStrategies([
    'general (FAKE TLS AUTO).bat',
    'general (ALT10).bat',
    'general (ALT2).bat',
    'general.bat',
    'general (ALT).bat',
  ]);
  assert.deepEqual(sorted, [
    'general.bat',
    'general (ALT).bat',
    'general (ALT2).bat',
    'general (ALT10).bat',
    'general (FAKE TLS AUTO).bat',
  ]);

  const tmpDir = createSyntheticBundleDir([
    'general (ALT10).bat',
    'general (ALT2).bat',
    'general (FAKE TLS AUTO).bat',
  ]);
  try {
    fs.writeFileSync(path.join(tmpDir, 'service.bat'), '@echo off\r\nset "LOCAL_VERSION=2.0.0"\r\n');
    fs.writeFileSync(path.join(tmpDir, 'general (BROKEN).bat'), 'echo not a winws script');
    const found = discoverStrategies(tmpDir);
    assert.deepEqual(found, [
      'general.bat',
      'general (ALT2).bat',
      'general (ALT10).bat',
      'general (FAKE TLS AUTO).bat',
    ]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('readUserLists and writeUserLists work inside validated bundle only', () => {
  const tmpDir = createSyntheticBundleDir();
  try {
    const empty = readUserLists(tmpDir);
    assert.equal(empty.include, '');
    assert.equal(empty.exclude, '');

    const saved = writeUserLists(tmpDir, {
      include: ' example.com \n\n  sub.example.org\n',
      exclude: 'intranet.local\n',
    });
    assert.deepEqual(saved, { ok: true, includeCount: 2, excludeCount: 1 });

    const reloaded = readUserLists(tmpDir);
    assert.equal(reloaded.include, 'example.com\r\nsub.example.org\r\n');
    assert.equal(reloaded.exclude, 'intranet.local\r\n');

    assert.throws(() => writeUserLists(path.join(tmpDir, 'missing'), { include: 'a.com' }));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('store persists, sanitizes, and falls back to FLOWSEAL_DIR', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zapret-store-'));
  try {
    const cfgPath = path.join(tmpDir, 'config.json');
    const store = createStore(cfgPath, { FLOWSEAL_DIR: '/tmp/flowseal' });
    const initial = store.load();
    assert.equal(initial.folder, '/tmp/flowseal');
    assert.equal(initial.profile, DEFAULT_CONFIG.profile);
    assert.equal(initial.autoRestart, true);
    assert.equal(initial.netWatchdog, true);

    store.save({
      profile: 'games',
      autotestMode: 'full',
      minimizeToTray: false,
      autoRestart: false,
      netWatchdog: false,
      gamePresets: [{ id: '1', name: 'CS2', addr: '192.0.2.10:27015' }],
    });

    const store2 = createStore(cfgPath, {});
    const reloaded = store2.load();
    assert.equal(reloaded.profile, 'games');
    assert.equal(reloaded.autotestMode, 'full');
    assert.equal(reloaded.minimizeToTray, false);
    assert.equal(reloaded.autoRestart, false);
    assert.equal(reloaded.netWatchdog, false);
    assert.deepEqual(reloaded.gamePresets, [{ id: '1', name: 'CS2', addr: '192.0.2.10:27015' }]);

    // Corrupt values fall back safely
    fs.writeFileSync(cfgPath, JSON.stringify({ profile: 'invalid', autotestMode: 'bogus' }));
    const sanitized = store2.load();
    assert.equal(sanitized.profile, 'all');
    assert.equal(sanitized.autotestMode, 'fast');
    assert.equal(sanitized.autoRestart, true);
    assert.equal(sanitized.netWatchdog, true);

    // Extended settings persist, migrate legacy accents, and sanitize invalid values
    store2.save({
      theme: 'light',
      accent: 'lavender',
      fontStyle: 'serif',
      youtubeWsMode: 'ws-disorder2',
      demo: true,
      sakuraPetals: false,
      hotkey: 'Alt+Shift+Z',
      hotkeyEnabled: false,
      autoStart: true,
      startMinimized: true,
      autoConnectOnLaunch: true,
      notifications: false,
      soundEnabled: true,
      compactMode: true,
    });
    const ext = createStore(cfgPath, {}).load();
    assert.equal(ext.theme, 'light');
    assert.equal(ext.accent, 'sakura');
    assert.equal(ext.fontStyle, 'serif');
    assert.equal(ext.youtubeWsMode, 'ws-disorder2');
    assert.equal(Object.hasOwn(ext, 'demo'), false);
    assert.equal(ext.sakuraPetals, false);
    assert.equal(ext.hotkey, 'Alt+Shift+Z');
    assert.equal(ext.hotkeyEnabled, false);
    assert.equal(ext.autoStart, true);
    assert.equal(ext.startMinimized, true);
    assert.equal(ext.autoConnectOnLaunch, true);
    assert.equal(ext.notifications, false);
    assert.equal(ext.soundEnabled, true);
    assert.equal(ext.compactMode, true);

    store2.save({ accent: 'mint', fontStyle: 'modern', youtubeWsMode: 'ws-fake' });
    assert.equal(store2.get().accent, 'matcha');
    assert.equal(store2.get().fontStyle, 'modern');
    assert.equal(store2.get().youtubeWsMode, 'ws-fake');

    store2.save({
      theme: 'neon',
      accent: 'red',
      fontStyle: 'comic',
      youtubeWsMode: 'broken',
      hotkey: 'F12',
    });
    const clamped = store2.get();
    assert.equal(clamped.theme, 'dark');
    assert.equal(clamped.accent, 'sakura');
    assert.equal(clamped.fontStyle, 'editorial');
    assert.equal(clamped.youtubeWsMode, 'ws-disorder');
    assert.equal(clamped.hotkey, 'CommandOrControl+Shift+Z');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('autostart invokes schtasks on win32 and rejects non-win32', async () => {
  const nonWin = await getAutostartStatus({ platform: 'darwin' });
  assert.deepEqual(nonWin, { supported: false, enabled: false });

  const nonWinSet = await setAutostart(true, { platform: 'darwin' });
  assert.equal(nonWinSet.ok, false);

  const calls = [];
  const fakeExec = (cmd, args, _opts, cb) => {
    calls.push({ cmd, args });
    cb(null, 'SUCCESS', '');
  };

  const q = await getAutostartStatus({ platform: 'win32', execFileImpl: fakeExec });
  assert.deepEqual(q, { supported: true, enabled: true });
  assert.equal(calls[0].cmd.toLowerCase().endsWith('schtasks.exe'), true);
  assert.deepEqual(calls[0].args, ['/Query', '/TN', TASK_NAME]);

  const en = await setAutostart(true, {
    platform: 'win32',
    execPath: 'C:\\Program Files\\Zapret Control.exe',
    execFileImpl: fakeExec,
  });
  assert.deepEqual(en, { ok: true, enabled: true });
  assert.equal(calls[1].args.includes('/Create'), true);
  assert.equal(calls[1].args.includes('HIGHEST'), true);
  assert.equal(calls[1].args.includes('"C:\\Program Files\\Zapret Control.exe" --autostart'), true);

  const dis = await setAutostart(false, { platform: 'win32', execFileImpl: fakeExec });
  assert.deepEqual(dis, { ok: true, enabled: false });
  assert.deepEqual(calls[2].args, ['/Delete', '/TN', TASK_NAME, '/F']);
});

test('diagnostics redacts user paths, runs health check, and formats report', async () => {
  assert.equal(
    redactPaths('C:\\Users\\Alice\\zapret and /Users/alice/docs and /home/bob/x'),
    'C:\\Users\\***\\zapret and /Users/***/docs and /home/***/x'
  );

  const health = await runHealthCheck({ platform: 'darwin', folder: '' });
  assert.equal(health.items.length, 8);
  assert.equal(health.items.some((i) => i.id === 'tunnels'), true);
  assert.equal(health.items.some((i) => i.id === 'endpoints' && i.status === 'info'), true);
  assert.equal(health.items.some((i) => i.id === 'voice_udp' && i.status === 'info'), true);

  const report = formatDiagnosticReport({
    platform: 'win32',
    osRelease: '10.0.22631',
    config: { profile: 'all', youtubeWsMode: 'ws-disorder2', folder: 'C:\\Users\\Alice\\zapret' },
    snapshot: { status: 'off', executable: 'winws2.exe', trials: [] },
    health,
    logs: [{ time: '2026-12-07T00:00:00Z', message: 'Opened /Users/alice/zapret' }],
  });
  assert.equal(report.includes('Alice'), false);
  assert.equal(report.includes('alice'), false);
  assert.equal(report.includes('***'), true);
  assert.equal(report.includes('Wakizashi'), true);
  assert.equal(report.includes('ws-disorder2'), true);
  assert.equal(report.includes('Проверка окружения'), true);
});

test('checkFlowsealLatest detects current 2.0.0 vs newer GitHub tag', async () => {
  const upToDate = await checkFlowsealLatest({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        tag_name: '2.0.0',
        published_at: '2026-01-01T00:00:00Z',
        html_url: 'https://github.com/Flowseal/zapret-discord-youtube/releases/tag/2.0.0',
      }),
    }),
  });
  assert.equal(upToDate.isUpToDate, true);
  assert.equal(upToDate.latestTag, '2.0.0');

  const newer = await checkFlowsealLatest({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        tag_name: 'v2.1.0',
        published_at: '2026-06-01T00:00:00Z',
        html_url: 'https://github.com/Flowseal/zapret-discord-youtube/releases/tag/v2.1.0',
      }),
    }),
  });
  assert.equal(newer.isUpToDate, false);
  assert.equal(newer.latestTag, 'v2.1.0');
  assert.equal(newer.note.includes('v2.1.0'), true);
});

test('icons produce valid PNG signatures and multi-entry ICO header', () => {
  const png = renderAppIconPng(64);
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const tray = renderTrayIconPng('active', 32);
  assert.deepEqual([...tray.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const ico = buildIcoBuffer([16, 32, 256]);
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 3);
  assert.equal(ico[6], 16);
  assert.equal(ico[6 + 16], 32);
  assert.equal(ico[6 + 32], 0); // 256 encoded as 0 in ICO dir entry
});

test('downloader rejects SHA-256 mismatch and handles valid archive when hash matches', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zapret-dl-'));
  try {
    const destDir = path.join(tmpDir, 'out');
    const badBytes = Buffer.from('not-a-valid-release-zip');

    const badFetch = async () => ({
      ok: true,
      status: 200,
      headers: new Map([['content-length', String(badBytes.length)]]),
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(badBytes);
          controller.close();
        },
      }),
    });

    await assert.rejects(
      () => downloadFlowsealRelease({ destDir, fetchImpl: badFetch }),
      /SHA-256/
    );

    const srcBundle = createSyntheticBundleDir(['general (ALT).bat']);
    try {
      const zipFile = path.join(tmpDir, 'release.zip');
      if (process.platform !== 'win32') {
        execFileSync('zip', ['-r', '-q', zipFile, '.'], { cwd: srcBundle });
        const zipBytes = fs.readFileSync(zipFile);
        const actualHash = crypto.createHash('sha256').update(zipBytes).digest('hex');
        assert.notEqual(actualHash, RELEASE_SHA256);

        const goodFetch = async () => ({
          ok: true,
          status: 200,
          headers: new Map([['content-length', String(zipBytes.length)]]),
          body: new ReadableStream({
            start(controller) {
              controller.enqueue(zipBytes);
              controller.close();
            },
          }),
        });

        const stages = [];
        const res = await downloadFlowsealRelease({
          destDir,
          fetchImpl: goodFetch,
          expectedSha256: actualHash,
          onProgress: (p) => stages.push(p.stage),
        });
        assert.equal(fs.existsSync(path.join(res.path, 'service.bat')), true);
        assert.deepEqual(res.strategies, ['general.bat', 'general (ALT).bat']);
        assert.equal(stages.includes('downloading'), true);
        assert.equal(stages.includes('extracting'), true);
        assert.equal(stages.includes('done'), true);
      }
    } finally {
      fs.rmSync(srcBundle, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('windowBounds sanitization and config backup export/import roundtrip', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zapret-bkp-'));
  try {
    const cfgPath = path.join(tmpDir, 'config.json');
    const store = createStore(cfgPath, {});
    store.load();

    store.save({
      profile: 'video',
      accent: 'ice',
      windowBounds: { x: 100, y: 120, width: 1200, height: 800 },
    });
    assert.deepEqual(store.get().windowBounds, { x: 100, y: 120, width: 1200, height: 800 });

    // Too small bounds rejected
    store.save({ windowBounds: { x: 0, y: 0, width: 400, height: 300 } });
    assert.equal(store.get().windowBounds, null);

    const backup = exportBackupObject(store.get());
    assert.equal(backup.schema, 'wakizashi-backup');
    assert.equal(backup.version, 1);
    assert.equal('windowBounds' in backup.config, false);

    const parsed = parseBackupObject(JSON.stringify(backup));
    assert.equal(parsed.profile, 'video');
    assert.equal(parsed.accent, 'indigo');

    // Legacy sakura-gate-backup and zapret-control-backup schemas also accepted
    const legacy = parseBackupObject(
      JSON.stringify({
        schema: 'zapret-control-backup',
        version: 1,
        config: { profile: 'chat', accent: 'mint' },
      })
    );
    assert.equal(legacy.profile, 'chat');
    assert.equal(legacy.accent, 'matcha');

    const legacySakura = parseBackupObject(
      JSON.stringify({
        schema: 'sakura-gate-backup',
        version: 1,
        config: { profile: 'all', accent: 'sakura' },
      })
    );
    assert.equal(legacySakura.profile, 'all');

    const legacyWakuzashi = parseBackupObject(
      JSON.stringify({
        schema: 'wakuzashi-backup',
        version: 1,
        config: { profile: 'games', accent: 'vermilion' },
      })
    );
    assert.equal(legacyWakuzashi.profile, 'games');
    assert.equal(legacyWakuzashi.accent, 'vermilion');
    assert.equal(legacySakura.accent, 'sakura');

    assert.throws(() => parseBackupObject('{not-json'), /JSON/);
    assert.throws(() => parseBackupObject(JSON.stringify({ schema: 'other', version: 1 })), /формат/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('onlyStrategy tests single candidate and restartActive restarts cleanly', async () => {
  const bundleDir = createSyntheticBundleDir(['general (ALT).bat', 'general (EXP).bat']);
  try {
    let curStrat = '';
    const baseFactory = makeFakeRealContext({ delayMs: 2 });
    const engine = createEngine({
      platform: 'win32',
      contextFactory: () => {
        const ctx = baseFactory();
        const origStart = ctx.startProcess.bind(ctx);
        ctx.startProcess = async (b, setup, strat, sig) => {
          curStrat = strat;
          return origStart(b, setup, strat, sig);
        };
        ctx.probe = async () => (curStrat === 'general (EXP).bat' ? 37 : null);
        return ctx;
      },
    });
    const events = [];
    engine.on('event', (ev) => events.push(ev));

    await engine.autotest({
      folder: bundleDir,
      profile: 'chat',
      onlyStrategy: 'general (EXP).bat',
    });

    const trials = events.filter((e) => e.type === 'trial');
    const done = events.find((e) => e.type === 'done');
    assert.equal(trials.length, 2);
    assert.equal(trials[0].trial.strategy, 'Без Zapret');
    assert.equal(trials[1].trial.strategy, 'general (EXP).bat');
    assert.equal(done.recommended, 'general (EXP).bat');

    events.length = 0;
    await engine.start({ folder: bundleDir, profile: 'chat', strategy: 'general (EXP).bat' });
    assert.equal(engine.getSnapshot().status, 'active');

    const restarted = await engine.restartActive();
    assert.deepEqual(restarted, { ok: true });
    assert.equal(engine.getSnapshot().status, 'active');
    assert.equal(events.filter((e) => e.type === 'active').length, 2);

    await engine.dispose();
  } finally {
    fs.rmSync(bundleDir, { recursive: true, force: true });
  }
});

test('previewStrategy compiles args from bundle and rejects missing folder', () => {
  const missing = previewStrategy({ folder: '', profile: 'all', strategy: 'general.bat' });
  assert.equal(missing.ok, false);

  const bundleDir = createSyntheticBundleDir(['general (ALT).bat']);
  try {
    const res = previewStrategy({
      folder: bundleDir,
      profile: 'video',
      strategy: 'general (ALT).bat',
    });
    assert.equal(res.ok, true);
    assert.equal(res.executable, 'winws2.exe');
    assert.equal(res.args.includes('--name=Youtube'), true);
    assert.equal(res.args.some((a) => a.includes('Discord')), false);
  } finally {
    fs.rmSync(bundleDir, { recursive: true, force: true });
  }
});

test('v1 legacy bundle compiles winws.exe arguments across all profiles', () => {
  const v1Dir = createSyntheticV1BundleDir(['general (ALT).bat'], '1.10.4');
  try {
    const bundle = openBundle(v1Dir);
    assert.equal(bundle.version, '1.10.4');
    assert.equal(bundle.engineType, 'v1');
    assert.equal(bundle.executable, 'winws.exe');
    assert.equal(bundle.strategies.includes('general (ALT).bat'), true);

    const videoArgs = bundle.args('general.bat', 'video', null);
    assert.equal(videoArgs.some((a) => a.startsWith('--wf-tcp=')), true);
    assert.equal(videoArgs.some((a) => a.startsWith('--wf-tcp-out=')), false);
    assert.equal(videoArgs.includes(VIDEO_HOSTS), true);
    assert.equal(videoArgs.some((a) => a.includes('discord')), false);

    const gameArgs = bundle.args('general.bat', 'games', parseSocketAddr('192.0.2.55:27015'));
    assert.equal(gameArgs.includes('--ipset-ip=192.0.2.55'), true);
    assert.equal(gameArgs.includes('--filter-udp=27015'), true);
    assert.equal(gameArgs.some((a) => a.includes('%')), false);
  } finally {
    fs.rmSync(v1Dir, { recursive: true, force: true });
  }
});

test('v2 youtubeWsMode expands GooglevideoWS for video/all and skips for disabled/chat', () => {
  const v2WsDir = createSyntheticBundleDir([], {
    version: '2.0.0',
    withYoutubeWsLua: true,
  });
  try {
    const bundle = openBundle(v2WsDir);
    assert.equal(bundle.hasYoutubeWsLua, true);

    const d2Args = bundle.args('general.bat', 'video', null, { youtubeWsMode: 'ws-disorder2' });
    assert.equal(d2Args.includes('--wf-tcp-empty=1'), true);
    assert.equal(d2Args.includes('--name=GooglevideoWS'), true);
    assert.equal(
      d2Args.includes('--lua-desync=multidisorder:pos=1,sld+2,midsld+2,endhost-3:ip_id=zero'),
      true
    );

    const chatArgs = bundle.args('general.bat', 'chat', null, { youtubeWsMode: 'ws-disorder2' });
    assert.equal(chatArgs.includes('--name=GooglevideoWS'), false);

    const offArgs = bundle.args('general.bat', 'video', null, { youtubeWsMode: 'disabled' });
    assert.equal(offArgs.includes('--name=GooglevideoWS'), false);
    assert.equal(offArgs.includes('--wf-tcp-empty=1'), false);
  } finally {
    fs.rmSync(v2WsDir, { recursive: true, force: true });
  }
});

test('labelsFor treats YouTube preview as auxiliary and listInstalledReleases scans v1+v2', async () => {
  assert.deepEqual(labelsFor('all', null), ['YouTube · HTTPS', 'Discord · HTTPS']);
  assert.deepEqual(labelsFor('video', null), ['YouTube · HTTPS']);
  assert.equal(RELEASE_CATALOG.length, 3);

  const bundleDir = createSyntheticBundleDir(['general (ALT).bat']);
  try {
    let curStrat = '';
    const baseFactory = makeFakeRealContext({ delayMs: 2 });
    const engine = createEngine({
      platform: 'win32',
      metricsIntervalMs: 0,
      watchdogIntervalMs: 0,
      contextFactory: () => {
        const ctx = baseFactory();
        const origStart = ctx.startProcess.bind(ctx);
        ctx.startProcess = async (b, setup, strat, sig) => {
          curStrat = strat;
          return origStart(b, setup, strat, sig);
        };
        ctx.probe = async (_setup, label) => {
          if (label === 'YouTube · Превью') return null;
          return curStrat === 'general (ALT).bat' ? 25 : null;
        };
        return ctx;
      },
    });
    const events = [];
    engine.on('event', (ev) => events.push(ev));

    await engine.autotest({ folder: bundleDir, profile: 'video', onlyStrategy: 'general (ALT).bat' });
    const done = events.find((e) => e.type === 'done');
    assert.equal(done.recommended, 'general (ALT).bat');
    const trialEv = events.find((e) => e.type === 'trial' && e.trial.strategy === 'general (ALT).bat');
    assert.equal(trialEv.trial.checks.length, 1);
    assert.equal(trialEv.trial.checks[0].label, 'YouTube · HTTPS');
    assert.deepEqual(trialEv.trial.checks[0].extra, {
      label: 'Превью (i.ytimg.com)',
      ok: false,
      latencyMs: null,
    });
    await engine.dispose();
  } finally {
    fs.rmSync(bundleDir, { recursive: true, force: true });
  }

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wakizashi-releases-'));
  try {
    const v1Dest = path.join(userDataDir, 'flowseal-1.10.4', 'zapret-discord-youtube-1.10.4');
    fs.mkdirSync(path.join(v1Dest, 'bin'), { recursive: true });
    fs.mkdirSync(path.join(v1Dest, 'lists'), { recursive: true });
    fs.writeFileSync(path.join(v1Dest, 'service.bat'), '@echo off\r\nset "LOCAL_VERSION=1.10.4"\r\n');
    for (const rel of ['bin/winws.exe', 'bin/WinDivert64.sys', 'bin/WinDivert.dll', 'bin/cygwin1.dll']) {
      fs.writeFileSync(path.join(v1Dest, rel), 'stub');
    }
    fs.writeFileSync(path.join(v1Dest, 'general.bat'), V1_FIXTURE_SCRIPT);

    const list = listInstalledReleases(userDataDir);
    const v2 = list.find((r) => r.id === '2.0.0');
    const v1 = list.find((r) => r.id === '1.10.4');
    assert.equal(v2.installed, false);
    assert.equal(v1.installed, true);
    assert.equal(v1.strategiesCount, 1);
  } finally {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});

test('ytimg-fix manages hosts idempotently and probes IPs safely', async () => {
  const original = '127.0.0.1 localhost\n# User comment\n10.0.0.1 custom.local\n';
  const applied = applyManagedHostsContent(original, '142.251.147.6');
  assert.equal(applied.includes('10.0.0.1 custom.local'), true);
  for (const domain of YTIMG_DOMAINS) {
    assert.equal(applied.includes(`142.251.147.6 ${domain}`), true);
  }
  const st1 = parseManagedHostsStatus(applied);
  assert.deepEqual(st1, { active: true, ip: '142.251.147.6', domains: [...YTIMG_DOMAINS] });

  // Updating IP replaces the block cleanly without duplication
  const reapplied = applyManagedHostsContent(applied, '192.178.41.6');
  assert.equal(reapplied.includes('142.251.147.6'), false);
  assert.equal(parseManagedHostsStatus(reapplied).ip, '192.178.41.6');

  const removed = removeManagedHostsContent(reapplied);
  assert.equal(parseManagedHostsStatus(removed).active, false);
  assert.equal(removed.includes('10.0.0.1 custom.local'), true);

  // Legacy Wakuzashi hosts markers are also recognized and cleaned up
  const legacyHosts = `127.0.0.1 localhost\n# >>> Wakuzashi YouTube Previews >>>\n142.251.147.6 i.ytimg.com\n# <<< Wakuzashi YouTube Previews <<<\n`;
  assert.equal(parseManagedHostsStatus(legacyHosts).active, true);
  assert.equal(parseManagedHostsStatus(removeManagedHostsContent(legacyHosts)).active, false);

  assert.throws(() => applyManagedHostsContent(original, '127.0.0.1\nevil.com'), /IPv4/);

  const probeRes = await probeYtimgIps({
    platform: 'win32',
    resolve4Impl: async () => ['142.251.147.6'],
    execFileImpl: (_cmd, args, _opts, cb) => {
      const resolveArg = args[args.indexOf('--resolve') + 1] || '';
      if (resolveArg.endsWith(':142.251.147.6')) {
        cb(null, '200', '');
      } else {
        cb(new Error('timeout'), '000', '');
      }
    },
  });
  assert.equal(probeRes.recommendedIp, '142.251.147.6');
  assert.equal(probeRes.results[0].ok, true);
});

test('elevation checks PowerShell admin role with fltmc fallback and handles UAC cancel', async () => {
  const isAdm = await checkElevated({
    platform: 'win32',
    execFileImpl: (_cmd, _args, _opts, cb) => cb(null, 'True\r\n', ''),
  });
  assert.equal(isAdm, true);

  const notAdm = await checkElevated({
    platform: 'win32',
    execFileImpl: (cmd, _args, _opts, cb) => {
      if (cmd.endsWith('powershell.exe')) cb(new Error('ps blocked'), '', 'blocked');
      else cb(new Error('access denied'), '', '');
    },
  });
  assert.equal(notAdm, false);

  const canceled = await relaunchElevated({
    platform: 'win32',
    execPath: 'C:\\Program Files\\Wakizashi\\Wakizashi.exe',
    execFileImpl: (_cmd, _args, _opts, cb) =>
      cb(new Error('The operation was canceled by the user. (1223)'), '', ''),
  });
  assert.equal(canceled.ok, false);
  assert.equal(canceled.canceled, true);

  const ok = await relaunchElevated({
    platform: 'win32',
    execPath: 'C:\\Program Files\\Wakizashi\\Wakizashi.exe',
    execFileImpl: (_cmd, _args, _opts, cb) => cb(null, '', ''),
  });
  assert.deepEqual(ok, { ok: true });
});

test('installer backend validates dir, copies payload with progress, and pre-populates config', async () => {
  assert.throws(() => validateInstallDir(''), /папку/);
  assert.throws(() => validateInstallDir('C:\\'), /корень/);
  assert.equal(validateInstallDir('C:\\Program Files\\Wakizashi\\'), 'C:\\Program Files\\Wakizashi');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wakizashi-inst-'));
  try {
    const payloadDir = path.join(tmpRoot, 'payload');
    const installDir = path.join(tmpRoot, 'installed');
    const userDataDir = path.join(tmpRoot, 'userdata');
    fs.mkdirSync(path.join(payloadDir, 'resources'), { recursive: true });
    fs.writeFileSync(path.join(payloadDir, 'Wakizashi.exe'), 'exe-bytes');
    fs.writeFileSync(path.join(payloadDir, 'Uninstall.exe'), 'uninst-bytes');
    fs.writeFileSync(path.join(payloadDir, 'resources', 'app.asar'), 'asar-bytes');

    const copyStages = [];
    const stages = [];
    const res = await runInstallPipeline({
      payloadDir,
      installDir,
      userDataDir,
      selectedReleases: ['2.0.0', '1.10.4'],
      enableAutostart: false,
      platform: 'darwin',
      onProgress: (p) => {
        stages.push(p.stage);
        if (p.stage === 'copying') copyStages.push(p.percent);
      },
      downloadReleaseImpl: async ({ version, destDir }) => {
        if (version === '1.10.4') {
          throw new Error('offline');
        }
        fs.mkdirSync(destDir, { recursive: true });
        return {
          version: '2.0.0',
          engineType: 'v2',
          executable: 'winws2.exe',
          path: destDir,
          strategies: ['general.bat', 'general (ALT).bat'],
        };
      },
    });

    assert.equal(res.ok, true);
    assert.equal(fs.readFileSync(path.join(installDir, 'Wakizashi.exe'), 'utf8'), 'exe-bytes');
    assert.equal(fs.readFileSync(path.join(installDir, 'resources', 'app.asar'), 'utf8'), 'asar-bytes');
    assert.equal(copyStages.length > 0, true);
    assert.equal(stages.includes('prepare'), true);
    assert.equal(stages.includes('fetching'), true);
    assert.equal(stages.includes('done'), true);
    assert.equal(res.installedReleases.length, 1);
    assert.equal(res.warnings.length, 1);

    const cfg = JSON.parse(fs.readFileSync(path.join(userDataDir, 'config.json'), 'utf8'));
    assert.equal(cfg.folder, path.join(userDataDir, 'flowseal-2.0.0'));

    // Also test enableAutostart: true branch (fixes execPath -> exePath reference error)
    const resAuto = await runInstallPipeline({
      payloadDir,
      installDir: path.join(tmpRoot, 'installed-auto'),
      userDataDir,
      selectedReleases: [],
      enableAutostart: true,
      platform: 'darwin',
    });
    assert.equal(resAuto.ok, true);
    assert.equal(resAuto.warnings.some((w) => w.includes('Автозапуск:')), true);

    // Also test direct copyDirectoryWithProgress abort handling
    const ac = new AbortController();
    ac.abort();
    await assert.rejects(
      () => copyDirectoryWithProgress(payloadDir, path.join(tmpRoot, 'aborted'), { signal: ac.signal }),
      /отменена/
    );

    // Verify stale folder at resources/app.asar is replaced by real binary file
    const staleAsarDir = path.join(tmpRoot, 'stale-dest');
    fs.mkdirSync(path.join(staleAsarDir, 'resources', 'app.asar'), { recursive: true });
    fs.writeFileSync(path.join(staleAsarDir, 'resources', 'app.asar', 'stale.txt'), 'old');
    await copyDirectoryWithProgress(payloadDir, staleAsarDir);
    assert.equal(fs.statSync(path.join(staleAsarDir, 'resources', 'app.asar')).isFile(), true);
    assert.equal(fs.readFileSync(path.join(staleAsarDir, 'resources', 'app.asar'), 'utf8'), 'asar-bytes');

    // Verify stopOtherInstances only stops targetDir Wakizashi.exe and protects installer child PIDs
    let psCommand = '';
    let psEnv = null;
    await stopOtherInstances({
      targetDir: 'C:\\Program Files\\Wakizashi',
      selfExecPath: 'C:\\ProgramData\\WakizashiSetup\\Wakizashi.exe',
      selfPid: 4242,
      platform: 'win32',
      execFileImpl: (cmd, args, opts, cb) => {
        if (String(cmd).toLowerCase().endsWith('powershell.exe')) {
          const idx = args.indexOf('-Command');
          psCommand = idx >= 0 ? args[idx + 1] : '';
          psEnv = opts?.env || null;
        }
        cb(null, '', '');
      },
    });
    assert.equal(psCommand.includes('Get-CimInstance Win32_Process'), true);
    assert.equal(psCommand.includes('ParentProcessId -ne $selfPid'), true);
    assert.equal(psCommand.includes('ExecutablePath'), true);
    assert.equal(psCommand.includes('Get-Process -Name Wakizashi'), false);
    assert.equal(psEnv?.WAK_SELF_PID, '4242');
    assert.equal(psEnv?.WAK_SELF_EXE, 'C:\\ProgramData\\WakizashiSetup\\Wakizashi.exe');
    assert.equal(psEnv?.WAK_TARGET_EXE, 'C:\\Program Files\\Wakizashi\\Wakizashi.exe');

    // Verify Windows shortcuts apply SLDF_RUNAS_USER (0x20) to Wakizashi.lnk entries
    let capturedScript = '';
    let capturedEnv = null;
    await createWindowsShortcuts({
      installDir: 'C:\\Program Files\\Wakizashi',
      createDesktop: true,
      createStartMenu: true,
      platform: 'win32',
      execFileImpl: (_cmd, args, opts, cb) => {
        const idx = args.indexOf('-Command');
        capturedScript = idx >= 0 ? args[idx + 1] : '';
        capturedEnv = opts?.env || null;
        cb(null, '', '');
      },
    });
    assert.equal(capturedScript.includes('function Set-LnkRunAs'), true);
    assert.equal(capturedScript.includes('$b[0x15] -bor 0x20'), true);
    assert.equal(capturedScript.includes('Set-LnkRunAs $deskLnk'), true);
    assert.equal(capturedScript.includes('Set-LnkRunAs $smLnk'), true);
    assert.equal(capturedEnv?.WAK_DESKTOP, '1');
    assert.equal(capturedEnv?.WAK_STARTMENU, '1');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('conflicts scanner detects Happ, Sing-Box, foreign winws, adapters, and proxy while ignoring ownPid and WSL', async () => {
  const csv = [
    '"winws2.exe","1234","Console","1","12,000 K"',
    '"winws.exe","9999","Console","1","8,000 K"',
    '"happ.exe","2345","Console","1","42,000 K"',
    '"sing-box.exe","2346","Console","1","30,000 K"',
    '"goodbyedpi.exe","3333","Services","0","4,000 K"',
    '"AdGuardSvc.exe","4444","Services","0","25,000 K"',
  ].join('\r\n');

  const entries = parseTasklistCsv(csv);
  const classified = classifyProcesses(entries, { ownPid: 1234 });
  assert.deepEqual(
    classified.dpiApps.map((x) => x.process),
    ['winws.exe', 'goodbyedpi.exe']
  );
  assert.deepEqual(
    classified.tunnels.map((x) => x.name),
    ['Happ', 'Sing-Box']
  );
  assert.deepEqual(
    classified.trafficFilters.map((x) => x.name),
    ['AdGuard']
  );

  // Single-object Get-NetAdapter JSON + benign WSL adapter exclusion
  const singleAdapter = parseTunnelAdaptersJson(
    '{"Name":"Happ","InterfaceDescription":"Wintun Userspace Tunnel"}'
  );
  assert.equal(singleAdapter.length, 1);
  assert.equal(singleAdapter[0].name, 'Happ');

  const arrayAdapters = parseTunnelAdaptersJson(
    JSON.stringify([
      { Name: 'vEthernet (WSL)', InterfaceDescription: 'Hyper-V Virtual Ethernet Adapter' },
      { Name: 'AmneziaWG', InterfaceDescription: 'AmneziaWG Tunnel' },
    ])
  );
  assert.equal(arrayAdapters.length, 1);
  assert.equal(arrayAdapters[0].name, 'AmneziaWG');

  const proxy = parseProxyRegistry(
    '    ProxyEnable    REG_DWORD    0x1\r\n',
    '    ProxyServer    REG_SZ    127.0.0.1:10808\r\n'
  );
  assert.deepEqual(proxy, { enabled: true, server: '127.0.0.1:10808' });

  const scan = await scanConflicts({
    platform: 'win32',
    ownPid: 1234,
    execFileImpl: (cmd, args, _opts, cb) => {
      const lower = cmd.toLowerCase();
      if (lower.endsWith('tasklist.exe')) {
        cb(null, csv, '');
      } else if (lower.endsWith('powershell.exe')) {
        cb(
          null,
          JSON.stringify([
            { Name: 'vEthernet (WSL)', InterfaceDescription: 'Hyper-V Virtual Ethernet Adapter' },
            { Name: 'Tun0', InterfaceDescription: 'Wintun Userspace Tunnel' },
          ]),
          ''
        );
      } else if (lower.endsWith('reg.exe')) {
        if (args.includes('ProxyEnable')) cb(null, 'ProxyEnable REG_DWORD 0x1', '');
        else cb(null, 'ProxyServer REG_SZ 127.0.0.1:10808', '');
      } else if (lower.endsWith('sc.exe')) {
        cb(null, args[1] === 'GoodbyeDPI' ? 'STATE : 4  RUNNING' : 'STATE : 1  STOPPED', '');
      } else {
        cb(null, '', '');
      }
    },
  });

  assert.equal(scan.hasConflicts, true);
  assert.equal(scan.services.includes('GoodbyeDPI'), true);
  assert.equal(scan.summary.includes('Happ (happ.exe)'), true);
  assert.equal(scan.summary.includes('127.0.0.1:10808'), true);

  const hc = await runHealthCheck({
    platform: 'win32',
    ownPid: 1234,
    isElevated: true,
    execFileImpl: (cmd, args, _opts, cb) => {
      const lower = cmd.toLowerCase();
      if (lower.endsWith('tasklist.exe')) cb(null, '"happ.exe","2345","Console","1","42,000 K"', '');
      else if (lower.endsWith('powershell.exe')) cb(null, '', '');
      else if (lower.endsWith('reg.exe')) cb(null, 'ProxyEnable REG_DWORD 0x0', '');
      else if (lower.endsWith('sc.exe')) cb(null, 'STATE : 1 STOPPED', '');
      else if (lower.endsWith('curl.exe')) cb(null, '200', '');
      else cb(null, '', '');
    },
  });
  const tunnelItem = hc.items.find((i) => i.id === 'tunnels');
  assert.ok(tunnelItem);
  assert.equal(tunnelItem.status, 'warn');
  assert.equal(tunnelItem.detail.includes('Happ (happ.exe)'), true);
});

test('isSameLocalFileUrl handles Windows casing, Cyrillic encoding, query/hash, and rejects foreign URLs', () => {
  // POSIX identical file URL (literal URL avoids Windows pathToFileURL adding D:\ drive letter)
  const posixPath = '/tmp/wakizashi/desktop/installer/installer.html';
  assert.equal(
    isSameLocalFileUrl('file:///tmp/wakizashi/desktop/installer/installer.html', posixPath, {
      platform: 'linux',
      resolveRealpath: false,
    }),
    true
  );

  // Windows lowercase drive letter vs uppercase C:\ and mixed path casing
  const winExpected = 'C:\\Users\\Temp\\AppData\\Local\\Temp\\ns1234.tmp\\payload\\resources\\app.asar\\desktop\\installer\\installer.html';
  assert.equal(
    isSameLocalFileUrl(
      'file:///c:/users/temp/appdata/local/temp/ns1234.tmp/payload/resources/app.asar/desktop/installer/installer.html',
      winExpected,
      { platform: 'win32', resolveRealpath: false }
    ),
    true
  );

  // Windows Cyrillic username percent-encoded in Chromium URL + query/hash stripped
  const winCyrillicExpected =
    'C:\\Users\\Пользователь\\AppData\\Local\\Temp\\ns1A2B.tmp\\payload\\resources\\app.asar\\desktop\\installer\\installer.html';
  const encodedCyrillic =
    'file:///C:/Users/%D0%9F%D0%BE%D0%BB%D1%8C%D0%B7%D0%BE%D0%B2%D0%B0%D1%82%D0%B5%D0%BB%D1%8C/AppData/Local/Temp/ns1A2B.tmp/payload/resources/app.asar/desktop/installer/installer.html?v=1#top';
  assert.equal(
    isSameLocalFileUrl(encodedCyrillic, winCyrillicExpected, {
      platform: 'win32',
      resolveRealpath: false,
    }),
    true
  );

  // Windows 8.3 short-path canonicalization via fsImpl realpathSync.native
  const fakeFs = {
    realpathSync: {
      native: (p) =>
        p.includes('~1')
          ? p.replace(/^c:\\users\\admin~1\\/i, 'C:\\Users\\Administrator\\')
          : p,
    },
  };
  assert.equal(
    isSameLocalFileUrl(
      'file:///c:/Users/ADMIN~1/AppData/Local/Temp/ns9.tmp/installer.html',
      'C:\\Users\\Administrator\\AppData\\Local\\Temp\\ns9.tmp\\installer.html',
      { platform: 'win32', resolveRealpath: true, fsImpl: fakeFs }
    ),
    true
  );

  // Rejects different local files, non-file URLs, and malformed inputs
  assert.equal(
    isSameLocalFileUrl(
      'file:///C:/Users/Test/desktop/renderer/index.html',
      winExpected,
      { platform: 'win32', resolveRealpath: false }
    ),
    false
  );
  assert.equal(isSameLocalFileUrl('https://example.com/installer.html', winExpected, { platform: 'win32', resolveRealpath: false }), false);
  assert.equal(isSameLocalFileUrl('javascript:alert(1)', winExpected, { platform: 'win32', resolveRealpath: false }), false);
  assert.equal(isSameLocalFileUrl('not a url', winExpected, { platform: 'win32', resolveRealpath: false }), false);
  assert.equal(isSameLocalFileUrl('', winExpected, { platform: 'win32', resolveRealpath: false }), false);
});

test('computeNetworkFingerprint and createNetworkWatcher debounce VPN adapter changes', async () => {
  let ifaces = {
    Ethernet: [{ family: 'IPv4', address: '192.168.1.10', netmask: '255.255.255.0', internal: false }],
    Loopback: [{ family: 'IPv4', address: '127.0.0.1', netmask: '255.0.0.0', internal: true }],
  };
  const fp1 = computeNetworkFingerprint(ifaces);
  assert.equal(fp1.keys.length, 1);

  const changes = [];
  const watcher = createNetworkWatcher({
    pollIntervalMs: 15,
    debounceMs: 45,
    getInterfaces: () => ifaces,
    onChange: (ev) => changes.push(ev),
  });

  watcher.start();
  try {
    // Rapid two-step VPN connect flap should collapse into 1 debounced callback
    ifaces = {
      ...ifaces,
      Happ: [{ family: 'IPv4', address: '10.8.0.1', netmask: '255.255.255.255', internal: false }],
    };
    await new Promise((r) => setTimeout(r, 25));
    ifaces = {
      ...ifaces,
      Happ: [{ family: 'IPv4', address: '10.8.0.2', netmask: '255.255.255.0', internal: false }],
    };
    await new Promise((r) => setTimeout(r, 95));

    assert.equal(changes.length, 1);
    assert.equal(changes[0].added.some((k) => k.startsWith('Happ|')), true);

    // VPN disconnect should trigger a new debounced callback after settle
    delete ifaces.Happ;
    await new Promise((r) => setTimeout(r, 95));
    assert.equal(changes.length, 2);
    assert.equal(changes[1].removed.some((k) => k.startsWith('Happ|')), true);
  } finally {
    watcher.stop();
  }
});

test('seamless restartActive flushes DNS without stopped flash, and watchdog recovers stalls with cap', async () => {
  const bundleDir = createSyntheticBundleDir();
  try {
    let flushCalls = 0;
    let allowTraffic = true;
    let transientFailNext = false;
    let probeCalls = 0;

    const baseFactory = makeFakeRealContext({ delayMs: 2 });
    const engine = createEngine({
      platform: 'win32',
      metricsIntervalMs: 0,
      watchdogIntervalMs: 35,
      watchdogConfirmDelayMs: 12,
      watchdogCooldownMs: 25,
      restartSettleMs: 10,
      contextFactory: () => {
        const ctx = baseFactory();
        ctx.flushDns = async () => {
          flushCalls += 1;
        };
        ctx.probe = async () => {
          probeCalls += 1;
          if (transientFailNext) {
            transientFailNext = false;
            return null;
          }
          return allowTraffic ? 24 : null;
        };
        return ctx;
      },
    });

    const events = [];
    engine.on('event', (ev) => events.push(ev));

    await engine.start({
      folder: bundleDir,
      profile: 'all',
      strategy: 'general.bat',
      autoRestart: true,
      netWatchdog: true,
    });
    assert.equal(engine.getSnapshot().status, 'active');

    // Manual/network seamless restart should emit restarting -> active with NO stopped event
    const r = await engine.restartActive({ reason: 'network-change', flushDns: true });
    assert.deepEqual(r, { ok: true });
    assert.equal(flushCalls >= 1, true);
    assert.equal(engine.getSnapshot().restarts, 1);
    assert.equal(events.some((e) => e.type === 'stopped'), false);
    assert.equal(events.some((e) => e.type === 'restarting' && e.reason === 'network-change'), true);

    // Single transient probe failure must NOT restart (2-step confirm catches jitter)
    transientFailNext = true;
    await new Promise((r) => setTimeout(r, 85));
    assert.equal(engine.getSnapshot().restarts, 1);

    // Force persistent stall -> watchdog recovers up to 3 times max and flushes DNS
    const flushesBefore = flushCalls;
    allowTraffic = false;
    await new Promise((r) => setTimeout(r, 450));

    assert.equal(probeCalls >= 4, true);
    assert.equal(flushCalls > flushesBefore, true);
    const wdRestarts = events.filter((e) => e.type === 'restarting' && e.reason === 'watchdog').length;
    assert.equal(wdRestarts >= 1 && wdRestarts <= 3, true);

    // Turning netWatchdog off while active must not throw
    engine.setRuntimeOptions({ netWatchdog: false, autoRestart: false });
    await engine.dispose();
  } finally {
    fs.rmSync(bundleDir, { recursive: true, force: true });
  }
});

test('crash recovery budget stays independent from VPN restarts and stop aborts crash sleep cleanly', async () => {
  const bundleDir = createSyntheticBundleDir();
  try {
    let lastChild = null;
    const baseFactory = makeFakeRealContext({ delayMs: 2 });
    const engine = createEngine({
      platform: 'win32',
      metricsIntervalMs: 0,
      watchdogIntervalMs: 0,
      restartSettleMs: 5,
      contextFactory: () => {
        const ctx = baseFactory();
        const origStart = ctx.startProcess.bind(ctx);
        ctx.startProcess = async (...args) => {
          lastChild = await origStart(...args);
          return lastChild;
        };
        return ctx;
      },
    });

    const events = [];
    engine.on('event', (ev) => events.push(ev));

    await engine.start({
      folder: bundleDir,
      profile: 'all',
      strategy: 'general.bat',
      autoRestart: true,
      netWatchdog: false,
    });

    // Three normal network-change restarts must NOT exhaust the crash-recovery circuit breaker
    for (let i = 0; i < 3; i += 1) {
      const res = await engine.restartActive({ reason: 'network-change', flushDns: false });
      assert.deepEqual(res, { ok: true });
    }
    assert.equal(engine.getSnapshot().restarts, 3);

    // Unexpected child crash should still trigger auto-restart (attempt 1/3)
    const crashedPid = lastChild.pid;
    lastChild.exitCode = 1;
    lastChild.emit('exit', 1);

    const deadline = Date.now() + 3000;
    while (
      Date.now() < deadline &&
      (engine.getSnapshot().status !== 'active' || engine.getSnapshot().pid === crashedPid)
    ) {
      await new Promise((r) => setTimeout(r, 30));
    }

    assert.equal(engine.getSnapshot().status, 'active');
    assert.notEqual(engine.getSnapshot().pid, crashedPid);
    const crashRestartEv = events.find((e) => e.type === 'restarting' && e.reason === 'crash');
    assert.ok(crashRestartEv);
    assert.equal(crashRestartEv.attempt, 1);

    // Stopping during a second crash-recovery backoff must abort cleanly without duplicate stopped events
    const prevStoppedCount = events.filter((e) => e.type === 'stopped').length;
    lastChild.exitCode = 1;
    lastChild.emit('exit', 1);
    assert.equal(engine.getSnapshot().status, 'restarting');
    await engine.stop();
    assert.equal(engine.getSnapshot().status, 'off');
    assert.equal(events.filter((e) => e.type === 'stopped').length, prevStoppedCount + 1);

    await engine.dispose();
  } finally {
    fs.rmSync(bundleDir, { recursive: true, force: true });
  }
});

test('downloadFlowsealRelease preserves existing valid bundle if staged zip fails bundle validation', async () => {
  if (process.platform === 'win32') return;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zapret-staged-'));
  try {
    const destDir = path.join(tmpDir, 'flowseal-2.0.0');
    const validBundle = createSyntheticBundleDir(['general (ALT).bat']);
    try {
      fs.cpSync(validBundle, destDir, { recursive: true });
    } finally {
      fs.rmSync(validBundle, { recursive: true, force: true });
    }
    fs.writeFileSync(path.join(destDir, 'marker-keep.txt'), 'keep');

    const badStageSrc = fs.mkdtempSync(path.join(os.tmpdir(), 'zapret-invalid-src-'));
    try {
      fs.writeFileSync(path.join(badStageSrc, 'readme.txt'), 'not a valid flowseal release');
      const badZip = path.join(tmpDir, 'bad-bundle.zip');
      execFileSync('zip', ['-r', '-q', badZip, '.'], { cwd: badStageSrc });
      const zipBytes = fs.readFileSync(badZip);
      const actualHash = crypto.createHash('sha256').update(zipBytes).digest('hex');

      const fetchStub = async () => ({
        ok: true,
        status: 200,
        headers: new Map([['content-length', String(zipBytes.length)]]),
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(zipBytes);
            controller.close();
          },
        }),
      });

      await assert.rejects(
        () =>
          downloadFlowsealRelease({
            destDir,
            fetchImpl: fetchStub,
            expectedSha256: actualHash,
          }),
        /service\.bat|Flowseal|Не найден/i
      );

      assert.equal(fs.existsSync(path.join(destDir, 'service.bat')), true);
      assert.equal(fs.readFileSync(path.join(destDir, 'marker-keep.txt'), 'utf8'), 'keep');
      const leftoverStaging = fs
        .readdirSync(tmpDir)
        .filter((name) => name.includes('.staging-') || name.includes('.bak-'));
      assert.deepEqual(leftoverStaging, []);
    } finally {
      fs.rmSync(badStageSrc, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('checkFlowsealLatest aborts stalled requests after timeoutMs', async () => {
  const slowFetch = (_url, { signal }) =>
    new Promise((_resolve, reject) => {
      if (signal) {
        signal.addEventListener(
          'abort',
          () => {
            const err = new Error('The operation was aborted');
            err.name = 'AbortError';
            reject(err);
          },
          { once: true }
        );
      }
    });

  await assert.rejects(
    () => checkFlowsealLatest({ fetchImpl: slowFetch, timeoutMs: 30 }),
    /Истекло время ожидания ответа GitHub/
  );
});

test('store save writes atomically without leaving leftover temp files', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zapret-store-atomic-'));
  try {
    const cfgPath = path.join(tmpDir, 'config.json');
    const store = createStore(cfgPath, {});
    store.load();
    store.save({ profile: 'video', autoRestart: true, netWatchdog: true });
    store.save({ manual: 'general (ALT).bat', accent: 'matcha' });

    const files = fs.readdirSync(tmpDir);
    assert.deepEqual(files, ['config.json']);
    const reloaded = createStore(cfgPath, {}).load();
    assert.equal(reloaded.profile, 'video');
    assert.equal(reloaded.manual, 'general (ALT).bat');
    assert.equal(reloaded.accent, 'matcha');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('smart VPN pause releases child and resume restores active strategy', async () => {
  const bundleDir = createSyntheticBundleDir();
  try {
    let flushCalls = 0;
    const baseFactory = makeFakeRealContext({ delayMs: 2 });
    const engine = createEngine({
      platform: 'win32',
      metricsIntervalMs: 0,
      watchdogIntervalMs: 0,
      restartSettleMs: 5,
      contextFactory: () => {
        const ctx = baseFactory();
        ctx.flushDns = async () => {
          flushCalls += 1;
        };
        return ctx;
      },
    });
    const events = [];
    engine.on('event', (ev) => events.push(ev));

    await engine.start({
      folder: bundleDir,
      profile: 'all',
      strategy: 'general.bat',
      autoRestart: true,
      netWatchdog: false,
    });
    assert.equal(engine.getSnapshot().status, 'active');

    const paused = await engine.pause({ reason: 'Happ' });
    assert.deepEqual(paused, { ok: true, reason: 'Happ' });
    assert.equal(engine.getSnapshot().status, 'paused');
    assert.equal(engine.getSnapshot().pausedReason, 'Happ');
    assert.equal(events.some((e) => e.type === 'paused' && e.reason === 'Happ'), true);

    const resumed = await engine.resume({ flushDns: true });
    assert.deepEqual(resumed, { ok: true });
    assert.equal(engine.getSnapshot().status, 'active');
    assert.equal(engine.getSnapshot().pausedReason, null);
    assert.equal(flushCalls >= 1, true);

    await engine.pause({ reason: 'WireGuard' });
    assert.equal(engine.getSnapshot().status, 'paused');
    await engine.stop();
    assert.equal(engine.getSnapshot().status, 'off');
    await engine.dispose();
  } finally {
    fs.rmSync(bundleDir, { recursive: true, force: true });
  }
});

test('auto-fallback switches strategy after 3 watchdog failures', async () => {
  const bundleDir = createSyntheticBundleDir(['general (ALT).bat']);
  try {
    let curStrat = 'general.bat';
    const baseFactory = makeFakeRealContext({ delayMs: 2 });
    const engine = createEngine({
      platform: 'win32',
      metricsIntervalMs: 0,
      watchdogIntervalMs: 20,
      watchdogConfirmDelayMs: 5,
      watchdogCooldownMs: 10,
      restartSettleMs: 5,
      contextFactory: () => {
        const ctx = baseFactory();
        const origStart = ctx.startProcess.bind(ctx);
        ctx.startProcess = async (b, setup, strat, sig) => {
          curStrat = strat;
          return origStart(b, setup, strat, sig);
        };
        ctx.probe = async () => (curStrat === 'general (ALT).bat' ? 28 : null);
        return ctx;
      },
    });
    const events = [];
    engine.on('event', (ev) => events.push(ev));

    await engine.start({
      folder: bundleDir,
      profile: 'all',
      strategy: 'general.bat',
      autoRestart: true,
      netWatchdog: true,
      autoFallback: true,
      fallbackStrategies: ['general (ALT).bat'],
    });

    const deadline = Date.now() + 3000;
    while (
      Date.now() < deadline &&
      engine.getSnapshot().strategy !== 'general (ALT).bat'
    ) {
      await new Promise((r) => setTimeout(r, 20));
    }

    assert.equal(engine.getSnapshot().strategy, 'general (ALT).bat');
    assert.equal(events.some((e) => e.type === 'restarting' && e.reason === 'fallback'), true);
    await engine.dispose();
  } finally {
    fs.rmSync(bundleDir, { recursive: true, force: true });
  }
});

test('quickCheck probes live targets and switchStrategy restarts with chosen strategy', async () => {
  const bundleDir = createSyntheticBundleDir(['general (ALT).bat', 'general (ALT2).bat']);
  try {
    const baseFactory = makeFakeRealContext({ delayMs: 2 });
    const engine = createEngine({
      platform: 'win32',
      metricsIntervalMs: 0,
      watchdogIntervalMs: 0,
      restartSettleMs: 5,
      contextFactory: baseFactory,
    });

    await engine.start({
      folder: bundleDir,
      profile: 'all',
      strategy: 'general.bat',
      netWatchdog: false,
    });

    const qc = await engine.quickCheck();
    assert.equal(qc.ok, true);
    assert.equal(qc.checks.length, 2);
    assert.equal(qc.checks[0].label, 'YouTube · HTTPS');
    assert.equal(qc.checks[0].extra.ok, true);
    assert.equal(engine.getSnapshot().lastQuickCheck.checks.length, 2);

    const sw = await engine.switchStrategy('general (ALT2).bat');
    assert.deepEqual(sw, { ok: true });
    assert.equal(engine.getSnapshot().strategy, 'general (ALT2).bat');
    assert.equal(engine.getSnapshot().status, 'active');

    await engine.dispose();
  } finally {
    fs.rmSync(bundleDir, { recursive: true, force: true });
  }
});

test('probeStunUdp and resetWinDivertAndNetwork handle STUN response and System32 cleanup commands', async () => {
  const fakeDgram = {
    createSocket() {
      const sock = new EventEmitter();
      sock.closed = false;
      sock.close = () => {
        sock.closed = true;
      };
      sock.send = (packet, _port, _host, cb) => {
        cb(null);
        setTimeout(() => {
          const resp = Buffer.alloc(20);
          resp.writeUInt16BE(0x0101, 0); // Binding Success Response
          resp.writeUInt16BE(0x0000, 2);
          resp.writeUInt32BE(0x2112a442, 4);
          packet.subarray(8, 20).copy(resp, 8);
          sock.emit('message', resp);
        }, 5);
      };
      return sock;
    },
  };

  const stun = await probeStunUdp({
    servers: [['stun.cloudflare.com', 3478]],
    timeoutMs: 300,
    dgramImpl: fakeDgram,
  });
  assert.equal(stun.ok, true);
  assert.equal(stun.server, 'stun.cloudflare.com:3478');
  assert.equal(typeof stun.latencyMs, 'number');

  const darwinReset = await resetWinDivertAndNetwork({ platform: 'darwin' });
  assert.equal(darwinReset.ok, false);

  const ran = [];
  const winReset = await resetWinDivertAndNetwork({
    platform: 'win32',
    execFileImpl: (cmd, args, _opts, cb) => {
      ran.push({ cmd, args });
      cb(null, 'OK', '');
    },
  });
  assert.equal(winReset.ok, true);
  assert.equal(ran.length, 7);
  assert.equal(ran.some((r) => r.cmd.endsWith('sc.exe') && r.args[0] === 'delete' && r.args[1] === 'WinDivert'), true);
  assert.equal(ran.some((r) => r.cmd.endsWith('ipconfig.exe') && r.args[0] === '/flushdns'), true);
});

test('domain presets toggle idempotently while preserving user comments', () => {
  assert.equal(DOMAIN_PRESET_CATEGORIES.length, 6);
  assert.equal(INCLUDE_DOMAIN_PRESETS.length >= 25, true);
  assert.equal(EXCLUDE_DOMAIN_PRESETS.length >= 3, true);
  assert.equal(STARTER_RF_PRESET_IDS.includes('telegram'), true);
  assert.equal(STARTER_RF_PRESET_IDS.includes('openai'), false);

  for (const catId of ['ai', 'social', 'media', 'games', 'dev']) {
    assert.equal(INCLUDE_DOMAIN_PRESETS.some((p) => p.category === catId), true);
  }

  const openai = INCLUDE_DOMAIN_PRESETS.find((p) => p.id === 'openai');
  assert.ok(openai);

  const initial = '# custom comment\nexample.com\n';
  assert.equal(isPresetActive(initial, openai.domains), false);
  const added = toggleDomainPreset(initial, openai.domains);
  assert.equal(isPresetActive(added, openai.domains), true);
  assert.equal(added.includes('# custom comment'), true);
  assert.equal(added.includes('example.com'), true);

  const removed = toggleDomainPreset(added, openai.domains);
  assert.equal(isPresetActive(removed, openai.domains), false);
  assert.equal(removed.includes('example.com'), true);
  assert.equal(removed.includes('# custom comment'), true);

  const claude = INCLUDE_DOMAIN_PRESETS.find((p) => p.id === 'claude');
  const multi = applyManyPresets(initial, [openai.domains, claude.domains]);
  assert.equal(isPresetActive(multi, openai.domains), true);
  assert.equal(isPresetActive(multi, claude.domains), true);
});

test('app-updater compares semver, checks GitHub latest, and enforces SHA-256 checksums', async () => {
  assert.equal(compareSemver('1.0.3', '1.1.0'), -1);
  assert.equal(compareSemver('v1.1.0', '1.1.0'), 0);
  assert.equal(compareSemver('1.2.0', '1.1.9'), 1);

  assert.equal(isAllowedDownloadUrl('https://github.com/zondaxxx/Wakizashi/releases/download/v1.1.0/Wakizashi-Setup-1.1.0.exe'), true);
  assert.equal(isAllowedDownloadUrl('https://evil.example.com/Wakizashi-Setup-1.1.0.exe'), false);

  const sampleSums = `${'a'.repeat(64)}  Wakizashi-Setup-1.1.0.exe\n${'b'.repeat(64)}  Wakizashi-win32-x64.zip\n`;
  assert.equal(parseChecksumsTxt(sampleSums, 'Wakizashi-Setup-1.1.0.exe'), 'a'.repeat(64));

  const check = await checkAppUpdate({
    currentVersion: '1.0.3',
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        tag_name: 'v1.1.0',
        html_url: 'https://github.com/zondaxxx/Wakizashi/releases/tag/v1.1.0',
        published_at: '2026-12-07T00:00:00Z',
        body: 'Release notes',
        assets: [
          {
            name: 'Wakizashi-Setup-1.1.0.exe',
            browser_download_url: 'https://github.com/zondaxxx/Wakizashi/releases/download/v1.1.0/Wakizashi-Setup-1.1.0.exe',
          },
          {
            name: 'SHA256SUMS.txt',
            browser_download_url: 'https://github.com/zondaxxx/Wakizashi/releases/download/v1.1.0/SHA256SUMS.txt',
          },
        ],
      }),
    }),
  });
  assert.equal(check.hasUpdate, true);
  assert.equal(check.latestVersion, '1.1.0');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wakizashi-upd-'));
  try {
    const payload = Buffer.from('wakizashi-installer-stub-bytes');
    const actualSha = crypto.createHash('sha256').update(payload).digest('hex');
    const makeStream = (buf) =>
      new ReadableStream({
        start(c) {
          c.enqueue(buf);
          c.close();
        },
      });

    await assert.rejects(
      () =>
        downloadAppUpdate({
          installerUrl: check.installerUrl,
          installerName: check.installerName,
          checksumsUrl: check.checksumsUrl,
          destDir: tmpDir,
          fetchImpl: async (url) => {
            if (url.endsWith('SHA256SUMS.txt')) {
              return { ok: true, status: 200, text: async () => `${'f'.repeat(64)}  Wakizashi-Setup-1.1.0.exe\n` };
            }
            return {
              ok: true,
              status: 200,
              headers: new Map([['content-length', String(payload.length)]]),
              body: makeStream(payload),
            };
          },
        }),
      /SHA-256/
    );

    const okDl = await downloadAppUpdate({
      installerUrl: check.installerUrl,
      installerName: check.installerName,
      checksumsUrl: check.checksumsUrl,
      destDir: tmpDir,
      fetchImpl: async (url) => {
        if (url.endsWith('SHA256SUMS.txt')) {
          return { ok: true, status: 200, text: async () => `${actualSha}  Wakizashi-Setup-1.1.0.exe\n` };
        }
        return {
          ok: true,
          status: 200,
          headers: new Map([['content-length', String(payload.length)]]),
          body: makeStream(payload),
        };
      },
    });
    assert.equal(okDl.ok, true);
    assert.equal(okDl.sha256, actualSha);
    assert.equal(fs.existsSync(okDl.filePath), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('store sanitizes vpnAutoPause, autoFallback, and fallbackStrategies', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wakizashi-store-v11-'));
  try {
    const cfgPath = path.join(tmpDir, 'config.json');
    const s = createStore(cfgPath, {});
    const loaded = s.load();
    assert.equal(loaded.vpnAutoPause, true);
    assert.equal(loaded.autoFallback, true);
    assert.deepEqual(loaded.fallbackStrategies, []);

    s.save({
      vpnAutoPause: false,
      autoFallback: true,
      fallbackStrategies: ['general (ALT).bat', '../bad.bat', 'general (ALT).bat', 'general (ALT2).bat'],
    });
    const reloaded = createStore(cfgPath, {}).load();
    assert.equal(reloaded.vpnAutoPause, false);
    assert.equal(reloaded.autoFallback, true);
    assert.deepEqual(reloaded.fallbackStrategies, ['general (ALT).bat', 'general (ALT2).bat']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('dns-presets includes Malw AI DNS, probes UDP/53 safely, and applies/resets Windows DNS', async () => {
  const malw = DNS_PRESETS.find((p) => p.id === 'malw-dns');
  assert.ok(malw);
  assert.deepEqual([...malw.servers], ['164.5.224.81', '179.254.166.171']);

  const q = buildDnsQueryPacket('openai.com', Buffer.from([0x12, 0x34]));
  assert.equal(q.readUInt16BE(0), 0x1234);
  assert.equal(q.readUInt16BE(2), 0x0100);

  assert.equal(matchDnsPreset([]), 'auto');
  assert.equal(matchDnsPreset(['164.5.224.81', '179.254.166.171']), 'malw-dns');
  assert.equal(matchDnsPreset(['212.109.221.20']), 'comss-dns');
  assert.equal(matchDnsPreset(['9.9.9.9']), 'custom');

  // Probe ignores wrong txId first, then accepts matching QR response
  const fakeDgram = {
    createSocket() {
      const sock = new EventEmitter();
      sock.close = () => {};
      sock.send = (packet, port, host, cb) => {
        assert.equal(port, 53);
        assert.equal(host, '164.5.224.81');
        cb(null);
        setTimeout(() => {
          const wrongResp = Buffer.alloc(12);
          wrongResp.writeUInt16BE(0x9999, 0);
          wrongResp[2] = 0x81;
          sock.emit('message', wrongResp);

          const goodResp = Buffer.alloc(12);
          packet.subarray(0, 2).copy(goodResp, 0);
          goodResp[2] = 0x81;
          sock.emit('message', goodResp);
        }, 5);
      };
      return sock;
    },
  };
  const probed = await probeDnsServer('164.5.224.81', { timeoutMs: 300, dgramImpl: fakeDgram });
  assert.equal(probed.ok, true);
  assert.equal(probed.ip, '164.5.224.81');

  // Physical vs VPN/tunnel filtering
  const parsedAdapters = parseDnsAdaptersJson(
    JSON.stringify([
      { InterfaceIndex: 5, Name: 'Ethernet', InterfaceDescription: 'Realtek PCIe', Servers: ['164.5.224.81', '179.254.166.171'] },
      { InterfaceIndex: 9, Name: 'Happ', InterfaceDescription: 'Wintun Userspace Tunnel', Servers: ['10.0.0.1'] },
      { InterfaceIndex: 12, Name: 'vEthernet (WSL)', InterfaceDescription: 'Hyper-V Virtual Ethernet Adapter', Servers: [] },
    ])
  );
  assert.equal(parsedAdapters.length, 1);
  assert.equal(parsedAdapters[0].name, 'Ethernet');

  const darwinSt = await getSystemDnsStatus({ platform: 'darwin' });
  assert.equal(darwinSt.supported, false);

  const darwinApply = await applySystemDns({ presetId: 'malw-dns', platform: 'darwin' });
  assert.equal(darwinApply.ok, false);

  const invalidCustom = await applySystemDns({ presetId: 'custom', customServers: ['not-an-ip'], platform: 'win32' });
  assert.equal(invalidCustom.ok, false);

  const ranPs = [];
  let curServers = [];
  const fakeExec = (cmd, args, opts, cb) => {
    ranPs.push({ cmd, args, env: opts?.env });
    if (cmd.endsWith('powershell.exe') && args.some((a) => a.includes('Get-NetAdapter'))) {
      cb(
        null,
        JSON.stringify([{ InterfaceIndex: 5, Name: 'Ethernet', InterfaceDescription: 'Realtek', Servers: curServers }]),
        ''
      );
      return;
    }
    if (cmd.endsWith('powershell.exe') && args.some((a) => a.includes('Set-DnsClientServerAddress'))) {
      const srv = opts?.env?.WAK_DNS_SERVERS || '';
      curServers = srv ? srv.split(',') : [];
      cb(null, '', '');
      return;
    }
    cb(null, '', '');
  };

  const applied = await applySystemDns({ presetId: 'xbox-dns', platform: 'win32', execFileImpl: fakeExec });
  assert.equal(applied.ok, true);
  assert.equal(applied.presetId, 'malw-dns');
  assert.deepEqual(applied.servers, ['164.5.224.81', '179.254.166.171']);
  assert.equal(applied.status.activePresetId, 'malw-dns');
  assert.equal(ranPs.some((r) => r.cmd.endsWith('ipconfig.exe') && r.args[0] === '/flushdns'), true);

  const reset = await applySystemDns({ presetId: 'auto', platform: 'win32', execFileImpl: fakeExec });
  assert.equal(reset.ok, true);
  assert.deepEqual(reset.servers, []);
  assert.equal(reset.status.activePresetId, 'auto');

  const denied = await applySystemDns({
    presetId: 'malw-dns',
    platform: 'win32',
    execFileImpl: (cmd, args, _opts, cb) => {
      if (cmd.endsWith('powershell.exe') && args.some((a) => a.includes('Get-NetAdapter'))) {
        cb(null, JSON.stringify([{ InterfaceIndex: 5, Name: 'Ethernet', InterfaceDescription: 'Realtek', Servers: [] }]), '');
        return;
      }
      cb(new Error('Access is denied'), '', 'PermissionDenied');
    },
  });
  assert.equal(denied.ok, false);
  assert.equal(denied.error.includes('администратора'), true);
});

test('curl probes pass --noproxy * with zero empty args and ytimg-fix sanitizes curl error messages', async () => {
  assert.equal(formatCurlProbeError({ killed: true }, 0), 'Таймаут');
  assert.equal(formatCurlProbeError({ code: 35, message: 'Command failed: curl.exe --secret' }, 0), 'Сброс TLS');
  assert.equal(formatCurlProbeError({ code: 7 }, 0), 'Нет соединения');
  assert.equal(formatCurlProbeError({ code: 6 }, 0), 'Ошибка DNS');
  assert.equal(formatCurlProbeError(new Error('Command failed: C:\\WINDOWS\\System32\\curl.exe --proxy'), 0), 'Недоступен');
  assert.equal(formatCurlProbeError(null, 403), 'HTTP 403');

  const seenArgs = [];
  const res = await probeYtimgIps({
    platform: 'win32',
    resolve4Impl: async () => [],
    extraIps: ['142.251.144.4'],
    execFileImpl: (_cmd, args, _opts, cb) => {
      seenArgs.push(args);
      assert.equal(args.includes('--noproxy'), true);
      assert.equal(args.includes('*'), true);
      assert.equal(args.includes(''), false);
      const err = new Error('Command failed: C:\\WINDOWS\\System32\\curl.exe --disable --silent --head --noproxy *');
      err.code = 28;
      cb(err, '', '');
    },
  });
  assert.equal(seenArgs.length >= 1, true);
  for (const row of res.results) {
    assert.equal(row.ok, false);
    assert.equal(row.error, 'Таймаут');
    assert.equal(row.error.includes('Command failed'), false);
  }
});

test('runAutoFix in app mode repairs hosts, starts strategy via autotest, populates RF domains, and respects manual DNS', async () => {
  const bundleDir = createSyntheticBundleDir();
  const tmpCfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wakizashi-autofix-app-'));
  try {
    const store = createStore(path.join(tmpCfgDir, 'config.json'), {});
    store.load();

    // Fake engine starting 'off', transitioning to active after autotest + start
    let snap = {
      status: 'off',
      activeStrategy: null,
      suggested: 'general (ALT).bat',
      trials: [
        {
          strategy: 'general.bat',
          checks: [
            { label: 'YouTube · HTTPS', passes: 1, latencyMs: 120 },
            { label: 'Discord · HTTPS', passes: 2, latencyMs: 90 },
          ],
        },
        {
          strategy: 'general (ALT).bat',
          checks: [
            { label: 'YouTube · HTTPS', passes: 2, latencyMs: 42 },
            { label: 'Discord · HTTPS', passes: 2, latencyMs: 38 },
          ],
        },
      ],
    };
    let startedOpts = null;
    const fakeEngine = {
      getSnapshot: () => snap,
      async autotest() {
        return { ok: true };
      },
      async start(opts) {
        startedOpts = opts;
        snap = { ...snap, status: 'active', activeStrategy: opts.strategy };
      },
    };

    const cmds = [];
    const hostsApplied = [];
    const dnsApplied = [];
    const res = await runAutoFix({
      mode: 'app',
      folder: bundleDir,
      profile: 'all',
      isElevated: true,
      platform: 'win32',
      populateStarterDomains: true,
      engine: fakeEngine,
      store,
      execFileImpl: (cmd, args, _opts, cb) => {
        cmds.push({ cmd, args });
        if (cmd.endsWith('sc.exe') && args[0] === 'query') {
          cb(null, 'STATE              : 1  STOPPED\n', '');
          return;
        }
        cb(null, '', '');
      },
      scanConflictsImpl: async () => ({
        supported: true,
        dpiApps: [],
        services: [],
        trafficFilters: [],
        tunnels: [],
        adapters: [],
        proxy: { enabled: false, server: '' },
      }),
      probeUrlImpl: async (url) => {
        if (url.includes('youtube.com') || url.includes('discord.com')) {
          return { ok: false, code: 0, body: '', latencyMs: 3000 };
        }
        if (url.includes('i.ytimg.com')) {
          return { ok: false, code: 0, body: '', latencyMs: 3000 };
        }
        if (url.includes('cdn-cgi/trace')) {
          return { ok: true, code: 200, body: 'fl=1\nloc=RU\n', latencyMs: 40 };
        }
        return { ok: true, code: 200, body: '', latencyMs: 25 };
      },
      probeYtimgIpsImpl: async () => ({ recommendedIp: '142.251.144.4', results: [] }),
      getYtimgHostsStatusImpl: () => ({ ok: true, active: false, ip: null, domains: [] }),
      applyYtimgHostsFixImpl: async ({ ip }) => {
        hostsApplied.push(ip);
        return { ok: true, ip, status: { ok: true, active: true, ip, domains: YTIMG_DOMAINS } };
      },
      getSystemDnsStatusImpl: async () => ({
        supported: true,
        adapters: [{ interfaceIndex: 5, name: 'Ethernet' }],
        activePresetId: 'auto',
        activeServers: [],
      }),
      probeAllDnsPresetsImpl: async () => ({
        results: {
          'malw-dns': { ok: true, latencyMs: 18 },
          'comss-dns': { ok: true, latencyMs: 45 },
        },
      }),
      applySystemDnsImpl: async ({ presetId }) => {
        dnsApplied.push(presetId);
        return {
          ok: true,
          presetId,
          servers: ['164.5.224.81', '179.254.166.171'],
          status: {
            supported: true,
            adapters: [{ interfaceIndex: 5, name: 'Ethernet' }],
            activePresetId: presetId,
            activeServers: ['164.5.224.81', '179.254.166.171'],
          },
        };
      },
      getAiHostsStatusImpl: () => ({ ok: true, present: false, gatewayIp: null }),
      applyAiHostsFixImpl: async () => ({
        ok: true,
        gatewayIp: '48.102.233.174',
        status: { ok: true, present: true, gatewayIp: '48.102.233.174' },
      }),
      probeTelegramWsImpl: async () => ({ ok: true, latencyMs: 19 }),
    });

    assert.equal(res.ok, true);
    assert.equal(res.fixedCount, 5);
    assert.equal(res.recommendedStrategy, 'general (ALT).bat');
    assert.equal(startedOpts.strategy, 'general (ALT).bat');
    assert.deepEqual(startedOpts.fallbackStrategies, ['general.bat']);
    assert.deepEqual(hostsApplied, ['142.251.144.4']);
    assert.deepEqual(dnsApplied, ['malw-dns']);
    assert.equal(cmds.some((c) => c.cmd.endsWith('sc.exe') && c.args[0] === 'delete' && c.args[1] === 'WinDivert'), true);
    const lists = readUserLists(bundleDir);
    assert.equal(lists.include.includes('t.me'), true);

    // Must NOT overwrite non-auto custom static DNS
    const dnsManualRes = await runAutoFix({
      mode: 'app',
      folder: bundleDir,
      isElevated: true,
      platform: 'win32',
      engine: fakeEngine,
      store,
      execFileImpl: (_cmd, _args, _opts, cb) => cb(null, '', ''),
      scanConflictsImpl: async () => ({ supported: true, dpiApps: [], services: [], trafficFilters: [], tunnels: [], adapters: [], proxy: { enabled: false } }),
      probeUrlImpl: async (url) =>
        url.includes('cdn-cgi/trace')
          ? { ok: true, code: 200, body: 'loc=RU\n', latencyMs: 30 }
          : { ok: true, code: 200, body: '', latencyMs: 25 },
      getYtimgHostsStatusImpl: () => ({ ok: true, active: false, ip: null, domains: [] }),
      getSystemDnsStatusImpl: async () => ({
        supported: true,
        adapters: [{ interfaceIndex: 5, name: 'Ethernet' }],
        activePresetId: 'custom',
        activeServers: ['9.9.9.9'],
      }),
      getAiHostsStatusImpl: () => ({ ok: true, present: false, gatewayIp: null }),
      applyAiHostsFixImpl: async () => ({ ok: false }),
      probeTelegramWsImpl: async () => ({ ok: true, latencyMs: 15 }),
      applySystemDnsImpl: async () => {
        throw new Error('Should not overwrite custom DNS');
      },
    });
    const aiStep = dnsManualRes.steps.find((s) => s.id === 'ai_dns');
    assert.equal(aiStep.status, 'warn');
    assert.equal(aiStep.detail.includes('ручной DNS'), true);
  } finally {
    fs.rmSync(bundleDir, { recursive: true, force: true });
    fs.rmSync(tmpCfgDir, { recursive: true, force: true });
  }
});

test('runAutoFix in installer mode selects strategy, kills temporary child, and integrates into runInstallPipeline', async () => {
  const candidates = pickInstallerCandidates(['general (ALT2).bat', 'general.bat', 'extra.bat']);
  assert.equal(candidates[0], 'general.bat');
  assert.equal(candidates[1], 'general (ALT2).bat');

  const bundleDir = createSyntheticBundleDir();
  const payloadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wakizashi-inst-af-src-'));
  const installDir = path.join(os.tmpdir(), `wakizashi-inst-af-dst-${Date.now()}`);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wakizashi-inst-af-ud-'));
  try {
    fs.writeFileSync(path.join(payloadDir, 'Wakizashi.exe'), 'exe');
    let spawnedArgs = [];
    let killed = 0;

    const fakeSpawn = (_exe, args) => {
      spawnedArgs.push(args);
      const ee = new EventEmitter();
      ee.pid = 4242;
      ee.kill = () => {
        killed += 1;
      };
      return ee;
    };

    const store = createStore(path.join(userDataDir, 'config.json'), {});
    store.load();

    const installerFix = await runAutoFix({
      mode: 'installer',
      folder: bundleDir,
      isElevated: true,
      platform: 'win32',
      populateStarterDomains: true,
      store,
      spawnImpl: fakeSpawn,
      execFileImpl: (_cmd, _args, _opts, cb) => cb(null, '', ''),
      scanConflictsImpl: async () => ({ supported: true, dpiApps: [], services: [], trafficFilters: [], tunnels: [], adapters: [], proxy: { enabled: false } }),
      probeUrlImpl: async (url) => {
        if ((url.includes('youtube.com') || url.includes('discord.com')) && spawnedArgs.length > 0) {
          return { ok: true, code: 200, body: '', latencyMs: 35 };
        }
        if (url.includes('youtube.com') || url.includes('discord.com')) {
          return { ok: false, code: 0, body: '', latencyMs: 2500 };
        }
        return { ok: true, code: 200, body: 'loc=DE\n', latencyMs: 25 };
      },
      getYtimgHostsStatusImpl: () => ({ ok: true, active: false, ip: null, domains: [] }),
      getSystemDnsStatusImpl: async () => ({ supported: true, adapters: [], activePresetId: 'auto', activeServers: [] }),
      getAiHostsStatusImpl: () => ({ ok: true, present: false, gatewayIp: null }),
      applyAiHostsFixImpl: async () => ({ ok: true, gatewayIp: '48.102.233.174', status: { ok: true, present: true } }),
      probeTelegramWsImpl: async () => ({ ok: true, latencyMs: 14 }),
    });

    assert.equal(spawnedArgs.length, 1);
    assert.equal(killed >= 1, true);
    assert.equal(installerFix.recommendedStrategy, 'general.bat');
    assert.equal(createStore(path.join(userDataDir, 'config.json'), {}).load().manual, 'general.bat');

    const stages = [];
    const pipelineRes = await runInstallPipeline({
      payloadDir,
      installDir,
      userDataDir,
      selectedReleases: ['2.0.0'],
      createDesktopShortcut: false,
      createStartMenuShortcut: false,
      enableAutostart: false,
      enableAutoFix: true,
      platform: 'darwin',
      downloadReleaseImpl: async () => ({
        version: '2.0.0',
        executable: 'winws2.exe',
        path: bundleDir,
        strategies: ['general.bat'],
      }),
      runAutoFixImpl: async (opts) => {
        assert.equal(opts.mode, 'installer');
        assert.equal(opts.populateStarterDomains, true);
        opts.onProgress({ stepIndex: 2, totalSteps: 5, message: 'Тест шага' });
        return {
          ok: true,
          summary: 'Автоматически исправлено проблем: 2',
          recommendedStrategy: 'general (ALT).bat',
          appliedYtimgIp: '142.251.144.4',
          appliedDnsPresetId: 'malw-dns',
          steps: [],
        };
      },
      onProgress: (ev) => stages.push(ev.stage),
    });

    assert.equal(pipelineRes.ok, true);
    assert.equal(stages.includes('verifying'), true);
    assert.equal(pipelineRes.autoFix.recommendedStrategy, 'general (ALT).bat');
    assert.equal(pipelineRes.autoFix.appliedDnsPresetId, 'malw-dns');
  } finally {
    fs.rmSync(bundleDir, { recursive: true, force: true });
    fs.rmSync(payloadDir, { recursive: true, force: true });
    fs.rmSync(installDir, { recursive: true, force: true });
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});
