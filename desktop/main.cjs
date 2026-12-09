'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  nativeImage,
  dialog,
  ipcMain,
  globalShortcut,
  Notification,
  screen,
  powerMonitor,
  shell,
  clipboard,
} = require('electron');
const {
  VERSION,
  STRATEGIES,
  PROFILES,
  openBundle,
  readUserLists,
  writeUserLists,
  getIpsetMode,
  setIpsetMode,
  previewStrategy,
  createEngine,
} = require('./engine.cjs');
const { createStore, exportBackupObject, parseBackupObject } = require('./store.cjs');
const { checkElevated, relaunchElevated } = require('./elevation.cjs');
const { renderTrayIconPng } = require('./icons.cjs');
const {
  RELEASE_CATALOG,
  downloadFlowsealRelease,
  checkFlowsealLatest,
  getReleaseSpec,
  listInstalledReleases,
} = require('./downloader.cjs');
const { getAutostartStatus, setAutostart } = require('./autostart.cjs');
const {
  runHealthCheck,
  formatDiagnosticReport,
  probeStunUdp,
  resetWinDivertAndNetwork,
  clearDiscordCache,
} = require('./diagnostics.cjs');
const { scanConflicts } = require('./conflicts.cjs');
const {
  probeYtimgIps,
  getYtimgHostsStatus,
  applyYtimgHostsFix,
  clearYtimgHostsFix,
} = require('./ytimg-fix.cjs');
const { getDefaultInstallDir, runInstallPipeline } = require('./installer-backend.cjs');
const { isSameLocalFileUrl } = require('./url-guard.cjs');
const { createNetworkWatcher } = require('./net-watch.cjs');
const { checkAppUpdate, downloadAppUpdate } = require('./app-updater.cjs');
const { runAutoFix } = require('./autofix.cjs');
const {
  getAiHostsStatus,
  applyAiHostsFix,
  clearAiHostsFix,
} = require('./ai-unblock.cjs');
const { createTgWsProxy, probeTelegramWs } = require('./tg-ws-proxy.cjs');
const {
  DOMAIN_PRESET_CATEGORIES,
  INCLUDE_DOMAIN_PRESETS,
  EXCLUDE_DOMAIN_PRESETS,
  STARTER_RF_PRESET_IDS,
} = require('./domain-presets.cjs');
const {
  DNS_PRESETS,
  probeAllDnsPresets,
  getSystemDnsStatus,
  applySystemDns,
} = require('./dns-presets.cjs');

const RENDERER_INDEX = path.join(__dirname, 'renderer', 'index.html');
const INSTALLER_INDEX = path.join(__dirname, 'installer', 'installer.html');
const APP_ICON = path.join(__dirname, '..', 'assets', 'icon.png');
const LAUNCHED_AT_LOGIN = process.argv.includes('--autostart');
const IS_ELEVATED_RELAUNCH = process.argv.includes('--elevated-relaunch');
const IS_INSTALLER_MODE = process.argv.includes('--installer');
const IS_SAFE_RENDER = process.argv.includes('--safe-render');
const PAYLOAD_ARG = process.argv.find((a) => a.startsWith('--payload-dir='));
const INSTALLER_PAYLOAD_DIR = PAYLOAD_ARG
  ? PAYLOAD_ARG.slice('--payload-dir='.length)
  : path.dirname(process.execPath);

function appendCrashLog(filename, line) {
  try {
    const logPath = path.join(os.tmpdir(), filename);
    fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${line}\n`, 'utf8');
    return logPath;
  } catch {
    return path.join(os.tmpdir(), filename);
  }
}

process.on('uncaughtException', (err) => {
  const targetLog = IS_INSTALLER_MODE ? 'wakizashi-installer.log' : 'wakizashi-app.log';
  appendCrashLog(
    targetLog,
    `uncaughtException: ${err && err.stack ? err.stack : String(err)}`
  );
});

process.on('unhandledRejection', (reason) => {
  const targetLog = IS_INSTALLER_MODE ? 'wakizashi-installer.log' : 'wakizashi-app.log';
  appendCrashLog(
    targetLog,
    `unhandledRejection: ${reason && reason.stack ? reason.stack : String(reason)}`
  );
});

if (IS_INSTALLER_MODE) {
  try {
    app.setPath('sessionData', path.join(os.tmpdir(), `wakizashi-setup-session-${process.pid}`));
  } catch {
    // ignore sessionData override failure
  }
  if (IS_SAFE_RENDER) {
    app.disableHardwareAcceleration();
    app.commandLine.appendSwitch('no-sandbox');
    app.commandLine.appendSwitch('disable-gpu');
    app.commandLine.appendSwitch('disable-gpu-sandbox');
    app.commandLine.appendSwitch('enable-logging', 'file');
    app.commandLine.appendSwitch('log-file', path.join(os.tmpdir(), 'wakizashi-chromium.log'));
  }
  appendCrashLog(
    'wakizashi-installer.log',
    `startup safe=${IS_SAFE_RENDER} execPath=${process.execPath} payload=${INSTALLER_PAYLOAD_DIR} electron=${process.versions.electron} chrome=${process.versions.chrome}`
  );
} else if (process.platform === 'win32' && IS_SAFE_RENDER) {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('disable-gpu');
  app.commandLine.appendSwitch('disable-gpu-sandbox');
}

const NORMAL_SIZE = { width: 1180, height: 780, minWidth: 920, minHeight: 620 };
const COMPACT_SIZE = { width: 380, height: 500, minWidth: 340, minHeight: 440 };

let mainWindow = null;
let tray = null;
let store = null;
let isElevated = false;
let autostartStatus = { supported: false, enabled: false };
let lastDnsStatus = { supported: false, adapters: [], activePresetId: 'auto', activeServers: [] };
let hotkeyRegistered = false;
let forceQuit = false;
let isQuitting = false;
let downloadAbort = null;
let appUpdateAbort = null;
let boundsTimer = null;
let resumeTimer = null;
let lastResumeRestartTs = 0;
let installerFallbackActive = false;
let netWatcher = null;

app.on('child-process-gone', (_event, details) => {
  const targetLog = IS_INSTALLER_MODE ? 'wakizashi-installer.log' : 'wakizashi-app.log';
  appendCrashLog(
    targetLog,
    `child-process-gone type=${details?.type} reason=${details?.reason} exitCode=${details?.exitCode} serviceName=${details?.serviceName || ''}`
  );
});

let gotLock = IS_INSTALLER_MODE ? true : app.requestSingleInstanceLock();
const lockReady = (async () => {
  if (IS_INSTALLER_MODE || gotLock) return true;
  if (!IS_ELEVATED_RELAUNCH) return false;
  for (let i = 0; i < 14; i += 1) {
    await new Promise((r) => setTimeout(r, 120));
    gotLock = app.requestSingleInstanceLock();
    if (gotLock) return true;
  }
  return false;
})();

if (!IS_INSTALLER_MODE) {
  if (!gotLock && !IS_ELEVATED_RELAUNCH) {
    app.quit();
  } else {
    app.on('second-instance', () => {
      showMainWindow();
    });
  }
}

const engine = createEngine();
let tgWsProxy = createTgWsProxy({ port: 1443, secret: '' });

function sendToRenderer(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('zapret:event', payload);
  }
}

function notify(title, body) {
  try {
    if (!Notification.isSupported()) return;
    if (store && !store.get().notifications) return;
    const n = new Notification({ title, body, silent: true });
    n.show();
  } catch {
    // Ignore notification errors in headless/restricted environments
  }
}

function isWindowFocused() {
  return Boolean(
    mainWindow &&
      !mainWindow.isDestroyed() &&
      mainWindow.isVisible() &&
      mainWindow.isFocused()
  );
}

function getTrayStatusLabel(status) {
  if (status === 'active') return 'Активен';
  if (status === 'paused') return 'На паузе (VPN)';
  if (status === 'testing') return 'Автоподбор…';
  if (status === 'starting') return 'Запуск…';
  if (status === 'restarting') return 'Перезапуск…';
  if (status === 'stopping') return 'Остановка…';
  return 'Остановлен';
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

async function toggleEngineFromShortcut() {
  const snap = engine.getSnapshot();
  if (snap.status === 'stopping') {
    return;
  }
  if (snap.status !== 'off') {
    await engine.stop();
    notify('Wakizashi', 'Обход остановлен');
    return;
  }
  const cfg = store ? store.get() : {};
  const strat = cfg.manual || STRATEGIES[0];
  try {
    await engine.start({
      folder: cfg.folder,
      profile: cfg.profile,
      game: cfg.game,
      strategy: strat,
      youtubeWsMode: cfg.youtubeWsMode,
      discordVoiceBoost: cfg.discordVoiceBoost !== false,
      autoRestart: cfg.autoRestart,
      netWatchdog: cfg.netWatchdog,
      autoFallback: cfg.autoFallback,
      fallbackStrategies: cfg.fallbackStrategies,
    });
    notify('Wakizashi', `Активна стратегия ${strat}`);
  } catch (err) {
    const msg = err ? err.message : String(err);
    notify('Wakizashi', msg);
    showMainWindow();
    sendToRenderer({ type: 'error', message: msg });
  }
}

function syncGlobalShortcut() {
  try {
    globalShortcut.unregisterAll();
  } catch {
    // ignore
  }
  hotkeyRegistered = false;
  const cfg = store ? store.get() : null;
  if (!cfg || !cfg.hotkeyEnabled || !cfg.hotkey) {
    return { ok: true, registered: false };
  }
  try {
    hotkeyRegistered = globalShortcut.register(cfg.hotkey, () => {
      void toggleEngineFromShortcut();
    });
  } catch {
    hotkeyRegistered = false;
  }
  return { ok: hotkeyRegistered, registered: hotkeyRegistered };
}

function formatTrayTooltipSuffix(snap) {
  if (snap.status === 'paused' && snap.pausedReason) {
    return ` · ${snap.pausedReason}`;
  }
  const qc = snap.lastQuickCheck;
  if (!qc || !Array.isArray(qc.checks) || qc.checks.length === 0) return '';
  const parts = [];
  const yt = qc.checks.find((c) => c.label === 'YouTube · HTTPS');
  if (yt && yt.passes === 2 && yt.latencyMs !== null) parts.push(`YT ${yt.latencyMs} мс`);
  const dc = qc.checks.find((c) => c.label === 'Discord · HTTPS');
  if (dc && dc.passes === 2 && dc.latencyMs !== null) parts.push(`DC ${dc.latencyMs} мс`);
  return parts.length > 0 ? ` · ${parts.join(' · ')}` : '';
}

function getBundleStrategiesForTray(cfg) {
  if (cfg && cfg.folder) {
    const fv = validateFolderPath(cfg.folder);
    if (fv && fv.ok && Array.isArray(fv.strategies) && fv.strategies.length > 0) {
      return fv.strategies.slice(0, 15);
    }
  }
  return STRATEGIES;
}

function updateTray() {
  if (!tray) return;
  const snap = engine.getSnapshot();
  const cfg = store ? store.get() : { profile: 'all', manual: STRATEGIES[0] };
  const iconSize = process.platform === 'darwin' ? 22 : 32;
  try {
    const img = nativeImage.createFromBuffer(renderTrayIconPng(snap.status, iconSize));
    tray.setImage(img);
  } catch {
    // Ignore transient icon update errors
  }

  tray.setToolTip(`Wakizashi · ${getTrayStatusLabel(snap.status)}${formatTrayTooltipSuffix(snap)}`);
  const busy = snap.status !== 'off';

  const profileMenu = PROFILES.map((p) => ({
    label: `${p.title} (${p.subtitle})`,
    type: 'radio',
    checked: cfg.profile === p.id,
    enabled: !busy,
    click: () => {
      if (!store) return;
      const updated = store.save({ profile: p.id });
      sendToRenderer({ type: 'config', config: updated });
      updateTray();
    },
  }));

  const stratPool = getBundleStrategiesForTray(cfg);
  const currentStrategy = snap.strategy || cfg.manual || STRATEGIES[0];
  const strategyMenu = stratPool.map((stratName) => ({
    label: stratName,
    type: 'radio',
    checked: currentStrategy === stratName,
    enabled: snap.status !== 'testing' && snap.status !== 'starting' && snap.status !== 'stopping',
    click: async () => {
      if (store) {
        const updated = store.save({ manual: stratName });
        sendToRenderer({ type: 'config', config: updated });
      }
      if (snap.status === 'active' || snap.status === 'paused') {
        try {
          await engine.switchStrategy(stratName);
        } catch (err) {
          sendToRenderer({ type: 'error', message: err ? err.message : String(err) });
        }
      } else {
        updateTray();
      }
    },
  }));

  const contextMenu = Menu.buildFromTemplate([
    { label: `Wakizashi · ${getTrayStatusLabel(snap.status)}`, enabled: false },
    { type: 'separator' },
    busy
      ? {
          label:
            snap.status === 'active' || snap.status === 'paused' ? 'Остановить' : 'Отменить',
          enabled: snap.status !== 'stopping',
          click: () => {
            void engine.stop();
          },
        }
      : {
          label: `Запустить (${cfg.manual || STRATEGIES[0]})`,
          click: async () => {
            try {
              await engine.start({
                folder: cfg.folder,
                profile: cfg.profile,
                game: cfg.game,
                strategy: cfg.manual || STRATEGIES[0],
                youtubeWsMode: cfg.youtubeWsMode,
                discordVoiceBoost: cfg.discordVoiceBoost !== false,
                autoRestart: cfg.autoRestart,
                netWatchdog: cfg.netWatchdog,
                autoFallback: cfg.autoFallback,
                fallbackStrategies: cfg.fallbackStrategies,
              });
            } catch (err) {
              showMainWindow();
              sendToRenderer({ type: 'error', message: err ? err.message : String(err) });
            }
          },
        },
    ...(snap.status === 'paused'
      ? [
          {
            label: 'Возобновить обход',
            click: () => {
              void engine.resume({ flushDns: true }).catch(() => {});
            },
          },
        ]
      : []),
    ...(snap.status === 'active'
      ? [
          {
            label: 'Переподключить обход (WinDivert + DNS)',
            click: () => {
              void engine.restartActive({ reason: 'manual', flushDns: true }).catch(() => {});
            },
          },
        ]
      : []),
    {
      label: 'Стратегия',
      submenu: strategyMenu,
    },
    {
      label: 'Профиль',
      submenu: profileMenu,
    },
    {
      label: 'DNS (Нейросети)',
      submenu: DNS_PRESETS.map((preset) => ({
        label: preset.label,
        type: 'radio',
        checked: lastDnsStatus?.activePresetId === preset.id,
        enabled: process.platform === 'win32',
        click: async () => {
          const res = await applySystemDns({ presetId: preset.id });
          if (res && res.ok && res.status) {
            lastDnsStatus = res.status;
            sendToRenderer({ type: 'dns', dnsStatus: lastDnsStatus });
            updateTray();
            notify('Wakizashi · DNS', `Применён: ${preset.label}`);
          } else if (res && res.error) {
            notify('Wakizashi · Ошибка DNS', res.error);
            showMainWindow();
            sendToRenderer({ type: 'error', message: res.error });
          }
        },
      })),
    },
    {
      label: (() => {
        const tg = tgWsProxy.getStatus();
        return tg.running
          ? `Telegram WS-прокси: ${tg.proxyUrl}`
          : 'Telegram WS-прокси: выключен';
      })(),
      submenu: [
        {
          label: tgWsProxy.getStatus().running ? 'Выключить прокси' : 'Включить прокси',
          click: async () => {
            const cur = tgWsProxy.getStatus();
            try {
              if (cur.running) {
                await tgWsProxy.stop();
                if (store) store.save({ tgProxyEnabled: false });
              } else {
                const c = store ? store.get() : {};
                await tgWsProxy.start({
                  port: c.tgProxyPort || 1443,
                  secret: c.tgProxySecret || '',
                });
                if (store) store.save({ tgProxyEnabled: true });
              }
              const nextStatus = tgWsProxy.getStatus();
              sendToRenderer({ type: 'tgProxy', tgProxy: nextStatus });
              updateTray();
            } catch (err) {
              notify('Wakizashi · Telegram прокси', err ? err.message : String(err));
            }
          },
        },
        {
          label: 'Подключить в Telegram (tg://)',
          click: async () => {
            const c = store ? store.get() : {};
            if (!tgWsProxy.getStatus().running) {
              await tgWsProxy.start({
                port: c.tgProxyPort || 1443,
                secret: c.tgProxySecret || '',
              }).catch(() => {});
            }
            const nextStatus = tgWsProxy.getStatus();
            if (nextStatus.tgDeepLink.startsWith('tg://')) {
              clipboard.writeText(nextStatus.tgDeepLink);
              await shell.openExternal(nextStatus.tgDeepLink).catch(() => {});
            }
            updateTray();
          },
        },
      ],
    },
    { type: 'separator' },
    {
      label: 'Открыть окно',
      click: () => showMainWindow(),
    },
    {
      label: 'Выход',
      click: () => {
        forceQuit = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
}

function setupTray() {
  if (tray) return;
  try {
    const iconSize = process.platform === 'darwin' ? 22 : 32;
    const img = nativeImage.createFromBuffer(renderTrayIconPng('off', iconSize));
    tray = new Tray(img);
    tray.on('click', () => {
      if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
        mainWindow.focus();
      } else {
        showMainWindow();
      }
    });
    tray.on('double-click', () => showMainWindow());
    updateTray();
  } catch {
    tray = null;
  }
}

engine.on('event', (ev) => {
  sendToRenderer(ev);
  if (
    ev &&
    (ev.type === 'active' ||
      ev.type === 'paused' ||
      ev.type === 'quickCheck' ||
      ev.type === 'stopped' ||
      ev.type === 'error' ||
      ev.type === 'done' ||
      ev.type === 'progress' ||
      ev.type === 'restarting')
  ) {
    updateTray();
  }
  if (ev && ev.type === 'done') {
    if (store && Array.isArray(ev.passingStrategies) && ev.passingStrategies.length > 0) {
      const updated = store.save({ fallbackStrategies: ev.passingStrategies });
      sendToRenderer({ type: 'config', config: updated });
    }
    if (!isWindowFocused()) {
      notify(
        'Wakizashi · Автоподбор завершён',
        ev.recommended
          ? `Рекомендована стратегия: ${ev.recommended}`
          : 'Подходящая рекомендация не найдена'
      );
    }
  } else if (ev && ev.type === 'active' && ev.reason === 'fallback' && ev.strategy) {
    if (store) {
      const updated = store.save({ manual: ev.strategy });
      sendToRenderer({ type: 'config', config: updated });
    }
    notify('Wakizashi · Резервная стратегия', `Переключено на ${ev.strategy}`);
  } else if (ev && ev.type === 'paused') {
    notify('Wakizashi · Пауза', `Активен VPN (${ev.reason || 'туннель'})`);
  } else if (ev && ev.type === 'restarting') {
    const reasonText =
      ev.reason === 'network-change'
        ? 'Смена сети / VPN — переподключение обхода'
        : ev.reason === 'watchdog'
        ? 'Обход перестал отвечать — переподключение'
        : ev.reason === 'fallback'
        ? 'Автопереключение на резервную стратегию'
        : ev.reason === 'switch'
        ? 'Смена стратегии'
        : ev.reason === 'resume-vpn'
        ? 'VPN отключён — возобновление обхода'
        : ev.reason === 'resume'
        ? 'Выход из сна — переподключение обхода'
        : ev.reason === 'manual'
        ? 'Переподключение обхода'
        : `${ev.executable || 'winws'} завершился — автоперезапуск (${ev.attempt}/${ev.max})`;
    notify('Wakizashi', reasonText);
  } else if (ev && ev.type === 'error') {
    notify('Wakizashi · Ошибка', ev.message);
  }
});

function assertSenderFrame(event) {
  const frameUrl = event && event.senderFrame ? event.senderFrame.url : '';
  if (!isSameLocalFileUrl(frameUrl, RENDERER_INDEX)) {
    throw new Error('Unauthorized IPC sender frame.');
  }
}

function handleSecure(channel, handler) {
  ipcMain.handle(channel, async (event, ...args) => {
    assertSenderFrame(event);
    return handler(event, ...args);
  });
}

function validateFolderPath(folderPath) {
  try {
    const bundle = openBundle(folderPath);
    return {
      ok: true,
      root: bundle.root,
      version: bundle.version,
      engineType: bundle.engineType,
      executable: bundle.executable,
      hasYoutubeWsLua: bundle.hasYoutubeWsLua,
      strategies: bundle.strategies,
    };
  } catch (err) {
    return { ok: false, error: err.message, strategies: [] };
  }
}

function resolveInitialBounds(saved) {
  if (!saved) {
    return { width: NORMAL_SIZE.width, height: NORMAL_SIZE.height };
  }
  try {
    const displays = screen.getAllDisplays();
    const visible = displays.some((d) => {
      const wa = d.workArea;
      return (
        saved.x < wa.x + wa.width - 80 &&
        saved.x + saved.width > wa.x + 80 &&
        saved.y < wa.y + wa.height - 60 &&
        saved.y + saved.height > wa.y + 40
      );
    });
    if (visible) {
      return { x: saved.x, y: saved.y, width: saved.width, height: saved.height };
    }
  } catch {
    // fallback to default size
  }
  return { width: NORMAL_SIZE.width, height: NORMAL_SIZE.height };
}

function scheduleSaveBounds(win) {
  if (boundsTimer) clearTimeout(boundsTimer);
  boundsTimer = setTimeout(() => {
    boundsTimer = null;
    if (!win || win.isDestroyed() || win.isMaximized() || win.isMinimized()) return;
    if (!store || store.get().compactMode) return;
    const b = win.getBounds();
    store.save({ windowBounds: b });
  }, 400);
}

function applyWindowCompactSize(win, compact) {
  if (!win || win.isDestroyed()) return;
  if (compact) {
    if (win.isMaximized()) {
      win.unmaximize();
    }
    win.setMinimumSize(COMPACT_SIZE.minWidth, COMPACT_SIZE.minHeight);
    win.setSize(COMPACT_SIZE.width, COMPACT_SIZE.height, true);
  } else {
    const saved = store ? store.get().windowBounds : null;
    win.setMinimumSize(NORMAL_SIZE.minWidth, NORMAL_SIZE.minHeight);
    win.setSize(
      saved ? saved.width : NORMAL_SIZE.width,
      saved ? saved.height : NORMAL_SIZE.height,
      true
    );
  }
}

function createWindow() {
  const isMac = process.platform === 'darwin';
  const cfg = store ? store.get() : {};
  const compact = Boolean(cfg.compactMode);
  const spec = compact ? COMPACT_SIZE : NORMAL_SIZE;
  const initialBounds = compact
    ? { width: COMPACT_SIZE.width, height: COMPACT_SIZE.height }
    : resolveInitialBounds(cfg.windowBounds);

  const win = new BrowserWindow({
    ...initialBounds,
    minWidth: spec.minWidth,
    minHeight: spec.minHeight,
    backgroundColor: '#121016',
    icon: APP_ICON,
    show: false,
    ...(isMac ? { frame: true, titleBarStyle: 'hiddenInset' } : { frame: false }),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: process.platform === 'win32' && IS_SAFE_RENDER ? false : true,
      spellcheck: false,
    },
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isSameLocalFileUrl(targetUrl, RENDERER_INDEX)) {
      event.preventDefault();
    }
  });
  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame) return;
    const logPath = appendCrashLog(
      'wakizashi-app.log',
      `did-fail-load code=${errorCode} desc=${errorDescription} url=${validatedURL}`
    );
    dialog.showErrorBox(
      'Wakizashi · Ошибка интерфейса',
      `Не удалось загрузить интерфейс (${errorCode}: ${errorDescription}).\nЛог: ${logPath}`
    );
  });
  win.webContents.on('render-process-gone', (_event, details) => {
    const logPath = appendCrashLog(
      'wakizashi-app.log',
      `render-process-gone reason=${details?.reason} exitCode=${details?.exitCode}`
    );
    if (
      process.platform === 'win32' &&
      !IS_SAFE_RENDER &&
      (details?.reason === 'launch-failed' || details?.reason === 'crashed')
    ) {
      try {
        app.releaseSingleInstanceLock();
        const child = spawn(process.execPath, ['--safe-render', '--elevated-relaunch'], {
          cwd: path.dirname(process.execPath),
          detached: true,
          stdio: 'ignore',
        });
        child.unref();
        app.exit(0);
        return;
      } catch {
        // fall through to error dialog
      }
    }
    dialog.showErrorBox(
      'Wakizashi · Сбой рендера',
      `Процесс интерфейса завершился (${details?.reason || 'unknown'}, код ${details?.exitCode ?? '?'}).\nЛог: ${logPath}`
    );
  });

  win.once('ready-to-show', () => {
    if (win.isDestroyed()) return;
    if (LAUNCHED_AT_LOGIN && tray && store && store.get().startMinimized) {
      return;
    }
    win.show();
  });

  win.on('maximize', () => {
    if (!win.isDestroyed()) {
      win.webContents.send('zapret:event', { type: 'window', maximized: true });
    }
  });
  win.on('unmaximize', () => {
    if (!win.isDestroyed()) {
      win.webContents.send('zapret:event', { type: 'window', maximized: false });
    }
  });

  win.on('move', () => scheduleSaveBounds(win));
  win.on('resize', () => scheduleSaveBounds(win));

  win.on('close', (event) => {
    if (!forceQuit && tray && store && store.get().minimizeToTray) {
      event.preventDefault();
      win.hide();
      sendToRenderer({
        type: 'log',
        message: 'Окно свёрнуто в трей',
        time: new Date().toISOString(),
      });
    }
  });

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  win.loadFile(RENDERER_INDEX);
  mainWindow = win;
  return win;
}

function registerIpc() {
  handleSecure('zapret:init', () => {
    const config = store ? store.get() : {};
    const folderValidation = config.folder ? validateFolderPath(config.folder) : null;
    const strategies =
      folderValidation && folderValidation.ok && folderValidation.strategies.length > 0
        ? folderValidation.strategies
        : STRATEGIES;

    return {
      platform: process.platform,
      appVersion: app.getVersion(),
      version: folderValidation?.version || VERSION,
      strategies,
      defaultStrategies: STRATEGIES,
      profiles: PROFILES,
      domainPresets: {
        categories: DOMAIN_PRESET_CATEGORIES,
        include: INCLUDE_DOMAIN_PRESETS,
        exclude: EXCLUDE_DOMAIN_PRESETS,
        starterIds: STARTER_RF_PRESET_IDS,
      },
      dnsPresets: DNS_PRESETS,
      dnsStatus: lastDnsStatus,
      releases: listInstalledReleases(app.getPath('userData')),
      ytimgHostsStatus: getYtimgHostsStatus(),
      aiHostsStatus: getAiHostsStatus(),
      tgProxy: tgWsProxy.getStatus(),
      ipset: config.folder ? getIpsetMode(config.folder) : { mode: 'missing', lines: 0, hasBackup: false },
      config,
      folderValidation,
      isElevated,
      canElevate: process.platform === 'win32',
      autostartStatus,
      hotkeyRegistered,
      snapshot: engine.getSnapshot(),
      isMaximized: mainWindow ? mainWindow.isMaximized() : false,
    };
  });

  handleSecure('zapret:saveConfig', (_event, patch) => {
    if (!store) return {};
    const prev = store.get();
    const next = store.save(patch);
    if (
      prev.hotkeyEnabled !== next.hotkeyEnabled ||
      prev.hotkey !== next.hotkey
    ) {
      syncGlobalShortcut();
    }
    engine.setRuntimeOptions({
      autoRestart: next.autoRestart,
      netWatchdog: next.netWatchdog,
      autoFallback: next.autoFallback,
      fallbackStrategies: next.fallbackStrategies,
    });
    updateTray();
    return { ...next, hotkeyRegistered };
  });

  handleSecure('zapret:setCompact', (_event, enabled) => {
    const compact = Boolean(enabled);
    if (store) {
      store.save({ compactMode: compact });
    }
    applyWindowCompactSize(mainWindow, compact);
    return { ok: true, compactMode: compact };
  });

  handleSecure('zapret:getAutostart', async () => {
    autostartStatus = await getAutostartStatus();
    return autostartStatus;
  });

  handleSecure('zapret:setAutostart', async (_event, enabled) => {
    const res = await setAutostart(Boolean(enabled));
    if (res.ok) {
      autostartStatus = { supported: true, enabled: res.enabled };
      if (store) {
        store.save({ autoStart: res.enabled });
      }
    }
    return res;
  });

  handleSecure('zapret:runHealthCheck', async (_event, opts) => {
    const cfg = store ? store.get() : {};
    return runHealthCheck({
      platform: process.platform,
      folder: typeof opts?.folder === 'string' ? opts.folder : cfg.folder,
      isElevated,
      ownPid: engine.getSnapshot().pid,
    });
  });

  handleSecure('zapret:scanConflicts', async () => {
    return scanConflicts({
      platform: process.platform,
      ownPid: engine.getSnapshot().pid,
    });
  });

  handleSecure('zapret:exportReport', async (_event, payload) => {
    const cfg = store ? store.get() : {};
    const snap = engine.getSnapshot();
    const fv = cfg.folder ? validateFolderPath(cfg.folder) : null;
    const report = formatDiagnosticReport({
      platform: process.platform,
      osRelease: os.release(),
      appVersion: app.getVersion(),
      flowsealVersion: fv?.version || VERSION,
      config: cfg,
      snapshot: snap,
      health: payload?.health || null,
      conflicts: payload?.conflicts || null,
      logs: Array.isArray(payload?.logs) ? payload.logs : snap.logs,
    });

    if (payload?.mode === 'save') {
      const result = await dialog.showSaveDialog(mainWindow || undefined, {
        title: 'Сохранить отчёт диагностики',
        defaultPath: 'wakizashi-report.txt',
        filters: [{ name: 'Текстовый файл', extensions: ['txt'] }],
      });
      if (result.canceled || !result.filePath) {
        return { ok: false, canceled: true };
      }
      fs.writeFileSync(result.filePath, `${report}\n`, 'utf8');
      return { ok: true, path: result.filePath };
    }

    return { ok: true, report };
  });

  handleSecure('zapret:checkUpdates', async () => {
    try {
      const res = await checkFlowsealLatest();
      return { ok: true, ...res };
    } catch (err) {
      return { ok: false, error: err ? err.message : String(err) };
    }
  });

  handleSecure('zapret:openReleasePage', async (_event, urlStr) => {
    try {
      const u = new URL(String(urlStr || ''));
      if (u.protocol !== 'https:' || u.hostname.toLowerCase() !== 'github.com') {
        return { ok: false, error: 'Неразрешённый адрес страницы релизов.' };
      }
      const p = u.pathname.toLowerCase();
      if (
        !p.startsWith('/zondaxxx/wakizashi/releases') &&
        !p.startsWith('/flowseal/zapret-discord-youtube/releases')
      ) {
        return { ok: false, error: 'Неразрешённый репозиторий GitHub.' };
      }
      await shell.openExternal(u.toString());
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err ? err.message : String(err) };
    }
  });

  handleSecure('zapret:previewArgs', (_event, opts) => {
    const cfg = store ? store.get() : {};
    return previewStrategy({
      folder: typeof opts?.folder === 'string' ? opts.folder : cfg.folder,
      profile: opts?.profile || cfg.profile,
      game: typeof opts?.game === 'string' ? opts.game : cfg.game,
      strategy: opts?.strategy || cfg.manual,
      youtubeWsMode: opts?.youtubeWsMode || cfg.youtubeWsMode,
      discordVoiceBoost:
        typeof opts?.discordVoiceBoost === 'boolean'
          ? opts.discordVoiceBoost
          : cfg.discordVoiceBoost !== false,
    });
  });

  handleSecure('zapret:exportConfig', async () => {
    if (!store) return { ok: false };
    const result = await dialog.showSaveDialog(mainWindow || undefined, {
      title: 'Экспорт настроек Wakizashi',
      defaultPath: 'wakizashi-backup.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) {
      return { ok: false, canceled: true };
    }
    const payload = exportBackupObject(store.get());
    fs.writeFileSync(result.filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    return { ok: true, path: result.filePath };
  });

  handleSecure('zapret:importConfig', async () => {
    if (!store) return { ok: false };
    const result = await dialog.showOpenDialog(mainWindow || undefined, {
      title: 'Импорт настроек Wakizashi',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePaths.length) {
      return { ok: false, canceled: true };
    }
    try {
      const raw = fs.readFileSync(result.filePaths[0], 'utf8');
      const patch = parseBackupObject(raw);
      const next = store.save(patch);
      syncGlobalShortcut();
      updateTray();
      return { ok: true, config: next, hotkeyRegistered };
    } catch (err) {
      return { ok: false, error: err ? err.message : String(err) };
    }
  });

  handleSecure('zapret:validateFolder', (_event, folderPath) => {
    return validateFolderPath(folderPath);
  });

  handleSecure('zapret:browseFolder', async () => {
    const result = await dialog.showOpenDialog(mainWindow || undefined, {
      title: `Выберите распакованный релиз Flowseal ${VERSION}`,
      properties: ['openDirectory'],
    });
    if (result.canceled || !result.filePaths.length) {
      return { canceled: true };
    }
    const selected = result.filePaths[0];
    const validation = validateFolderPath(selected);
    return {
      canceled: false,
      path: selected,
      validation,
    };
  });

  handleSecure('zapret:relaunchAdmin', async () => {
    await engine.stop().catch(() => {});
    app.releaseSingleInstanceLock();
    const relaunchArgs = app.isPackaged
      ? ['--elevated-relaunch']
      : [app.getAppPath(), '--elevated-relaunch'];
    const res = await relaunchElevated({
      execPath: process.execPath,
      argv: relaunchArgs,
    });
    if (res.ok) {
      forceQuit = true;
      if (tray) {
        try {
          tray.destroy();
        } catch {
          // ignore
        }
        tray = null;
      }
      setTimeout(() => app.exit(0), 120);
    } else {
      gotLock = app.requestSingleInstanceLock();
    }
    return res;
  });

  handleSecure('zapret:downloadFlowseal', async (_event, requestedVersion = VERSION) => {
    if (downloadAbort) {
      return { ok: false, error: 'Загрузка уже выполняется.' };
    }
    let spec;
    try {
      spec = getReleaseSpec(requestedVersion);
    } catch (err) {
      return { ok: false, error: err ? err.message : String(err) };
    }

    const controller = new AbortController();
    downloadAbort = controller;
    const destDir = path.join(app.getPath('userData'), spec.dirName);
    try {
      const result = await downloadFlowsealRelease({
        version: spec.version,
        destDir,
        signal: controller.signal,
        onProgress: (progress) => {
          sendToRenderer({ type: 'download', ...progress });
        },
      });
      const config = store ? store.save({ folder: result.path }) : null;
      updateTray();
      return {
        ok: true,
        ...result,
        config,
        releases: listInstalledReleases(app.getPath('userData')),
      };
    } catch (err) {
      const message =
        controller.signal.aborted ? 'Загрузка отменена.' : err ? err.message : String(err);
      sendToRenderer({ type: 'download', version: spec.version, stage: 'error', error: message });
      return { ok: false, error: message };
    } finally {
      downloadAbort = null;
    }
  });

  handleSecure('zapret:activateRelease', (_event, version) => {
    const releases = listInstalledReleases(app.getPath('userData'));
    const target = releases.find((r) => r.id === version || r.version === version);
    if (!target || !target.installed || !target.path) {
      return { ok: false, error: `Пакет Flowseal ${version} ещё не скачан.` };
    }
    const validation = validateFolderPath(target.path);
    if (!validation.ok) {
      return { ok: false, error: validation.error || 'Повреждённый пакет.' };
    }
    const config = store ? store.save({ folder: validation.root }) : null;
    updateTray();
    return {
      ok: true,
      path: validation.root,
      validation,
      config,
      releases: listInstalledReleases(app.getPath('userData')),
    };
  });

  handleSecure('zapret:probeYtimg', async () => {
    return probeYtimgIps();
  });

  handleSecure('zapret:getYtimgStatus', () => {
    return getYtimgHostsStatus();
  });

  handleSecure('zapret:applyYtimgFix', async (_event, ip) => {
    return applyYtimgHostsFix({ ip });
  });

  handleSecure('zapret:clearYtimgFix', async () => {
    return clearYtimgHostsFix();
  });

  handleSecure('zapret:cancelDownload', () => {
    if (downloadAbort) {
      downloadAbort.abort();
      return { ok: true };
    }
    return { ok: false };
  });

  handleSecure('zapret:getUserLists', (_event, folderPath) => {
    try {
      const target = folderPath || (store ? store.get().folder : '');
      const lists = readUserLists(target);
      return { ok: true, ...lists };
    } catch (err) {
      return { ok: false, error: err ? err.message : String(err), include: '', exclude: '' };
    }
  });

  handleSecure('zapret:saveUserLists', (_event, payload) => {
    try {
      const target = payload?.folder || (store ? store.get().folder : '');
      return writeUserLists(target, {
        include: payload?.include || '',
        exclude: payload?.exclude || '',
      });
    } catch (err) {
      return { ok: false, error: err ? err.message : String(err) };
    }
  });

  handleSecure('zapret:getDnsStatus', async () => {
    lastDnsStatus = await getSystemDnsStatus();
    updateTray();
    return lastDnsStatus;
  });

  handleSecure('zapret:probeDns', async () => {
    return probeAllDnsPresets();
  });

  handleSecure('zapret:applyDns', async (_event, payload) => {
    const res = await applySystemDns({
      presetId: payload?.presetId || 'xbox-dns',
      customServers: payload?.customServers,
    });
    if (res && res.ok && res.status) {
      lastDnsStatus = res.status;
      sendToRenderer({ type: 'dns', dnsStatus: lastDnsStatus });
      sendToRenderer({
        type: 'log',
        message:
          res.servers && res.servers.length > 0
            ? `Системный DNS изменён на ${res.servers.join(', ')}`
            : 'Системный DNS сброшен на Авто (DHCP)',
        time: new Date().toISOString(),
      });
      updateTray();
    }
    return res;
  });

  handleSecure('zapret:start', async (_event, opts) => {
    const cfg = store ? store.get() : {};
    const task = engine.start({
      ...(opts || {}),
      discordVoiceBoost:
        typeof opts?.discordVoiceBoost === 'boolean'
          ? opts.discordVoiceBoost
          : cfg.discordVoiceBoost !== false,
      autoRestart: typeof opts?.autoRestart === 'boolean' ? opts.autoRestart : cfg.autoRestart,
      netWatchdog: typeof opts?.netWatchdog === 'boolean' ? opts.netWatchdog : cfg.netWatchdog,
      autoFallback: typeof opts?.autoFallback === 'boolean' ? opts.autoFallback : cfg.autoFallback,
      fallbackStrategies: Array.isArray(opts?.fallbackStrategies)
        ? opts.fallbackStrategies
        : cfg.fallbackStrategies,
    });
    return Promise.race([
      task.then(
        () => ({ ok: true }),
        (err) => ({ ok: false, error: err.message })
      ),
      new Promise((resolve) => queueMicrotask(() => resolve({ ok: true }))),
    ]);
  });

  handleSecure('zapret:restart', async () => {
    return engine.restartActive({ reason: 'manual', flushDns: true });
  });

  handleSecure('zapret:pause', async (_event, reason) => {
    return engine.pause({ reason: typeof reason === 'string' && reason ? reason : 'Вручную' });
  });

  handleSecure('zapret:resume', async () => {
    return engine.resume({ flushDns: true });
  });

  handleSecure('zapret:switchStrategy', async (_event, strategy) => {
    const res = await engine.switchStrategy(strategy);
    if (res && res.ok && store) {
      const updated = store.save({ manual: strategy });
      sendToRenderer({ type: 'config', config: updated });
      updateTray();
    }
    return res;
  });

  handleSecure('zapret:quickCheck', async (_event, opts) => {
    const cfg = store ? store.get() : {};
    try {
      const [qc, stun] = await Promise.all([
        engine.quickCheck({
          profile: opts?.profile || cfg.profile,
          game: typeof opts?.game === 'string' ? opts.game : cfg.game,
          strategy: opts?.strategy || cfg.manual,
        }),
        process.platform === 'win32'
          ? probeStunUdp()
          : Promise.resolve({ ok: false, server: 'stun.cloudflare.com:3478', latencyMs: null, error: 'Windows only' }),
      ]);
      return { ...qc, stun };
    } catch (err) {
      return { ok: false, error: err ? err.message : String(err) };
    }
  });

  handleSecure('zapret:resetNetwork', async () => {
    await engine.stop().catch(() => {});
    const res = await resetWinDivertAndNetwork({ platform: process.platform });
    sendToRenderer({
      type: 'log',
      message: res.ok ? res.summary : res.error || 'Сброс WinDivert не выполнен',
      time: new Date().toISOString(),
    });
    updateTray();
    return res;
  });

  handleSecure('zapret:autoFix', async (_event, opts) => {
    const cfg = store ? store.get() : {};
    const res = await runAutoFix({
      mode: 'app',
      folder: typeof opts?.folder === 'string' ? opts.folder : cfg.folder || '',
      profile: opts?.profile || cfg.profile || 'all',
      game: typeof opts?.game === 'string' ? opts.game : cfg.game || '',
      userDataDir: app.getPath('userData'),
      tgProxyPort: tgWsProxy.getStatus().port || cfg.tgProxyPort || 1443,
      isElevated,
      platform: process.platform,
      env: process.env,
      populateStarterDomains: Boolean(opts?.populateStarterDomains),
      enableAiDnsFix: opts?.enableAiDnsFix !== false,
      engine,
      store,
      onProgress: (progress) => {
        sendToRenderer({ type: 'autoFixProgress', ...progress });
      },
    });
    if (res && res.dnsStatus) {
      lastDnsStatus = res.dnsStatus;
      sendToRenderer({ type: 'dns', dnsStatus: lastDnsStatus });
    }
    if (res && res.aiHostsStatus) {
      sendToRenderer({ type: 'aiHosts', aiHostsStatus: res.aiHostsStatus });
    }
    if (store) {
      sendToRenderer({ type: 'config', config: store.get() });
    }
    sendToRenderer({
      type: 'log',
      message: `Автофикс: ${res?.summary || 'завершён'}`,
      time: new Date().toISOString(),
    });
    updateTray();
    return res;
  });

  handleSecure('zapret:checkAppUpdate', async () => {
    try {
      return await checkAppUpdate({ currentVersion: app.getVersion() });
    } catch (err) {
      return { ok: false, error: err ? err.message : String(err) };
    }
  });

  handleSecure('zapret:installAppUpdate', async (_event, payload) => {
    if (appUpdateAbort) {
      return { ok: false, error: 'Обновление Wakizashi уже скачивается.' };
    }
    const controller = new AbortController();
    appUpdateAbort = controller;
    try {
      const dl = await downloadAppUpdate({
        installerUrl: payload?.installerUrl,
        installerName: payload?.installerName,
        checksumsUrl: payload?.checksumsUrl,
        expectedSha256: payload?.expectedSha256,
        destDir: path.join(os.tmpdir(), 'wakizashi-updates'),
        signal: controller.signal,
        onProgress: (progress) => {
          sendToRenderer({ type: 'appUpdate', ...progress });
        },
      });
      if (process.platform === 'win32' && dl.filePath && fs.existsSync(dl.filePath)) {
        await engine.stop().catch(() => {});
        const child = spawn(dl.filePath, [], {
          cwd: path.dirname(dl.filePath),
          detached: true,
          stdio: 'ignore',
        });
        child.unref();
        forceQuit = true;
        setTimeout(() => app.quit(), 250);
      }
      return dl;
    } catch (err) {
      const msg = controller.signal.aborted
        ? 'Загрузка обновления отменена.'
        : err
        ? err.message
        : String(err);
      sendToRenderer({ type: 'appUpdate', stage: 'error', error: msg });
      return { ok: false, error: msg };
    } finally {
      appUpdateAbort = null;
    }
  });

  handleSecure('zapret:tgProxyStatus', () => {
    return tgWsProxy.getStatus();
  });

  handleSecure('zapret:tgProxyToggle', async (_event, payload) => {
    const enabled = Boolean(payload?.enabled);
    const cfg = store ? store.get() : {};
    const port =
      Number.isInteger(payload?.port) && payload.port >= 1024 && payload.port <= 65535
        ? payload.port
        : cfg.tgProxyPort || 1443;
    const secret =
      typeof payload?.secret === 'string' ? payload.secret.trim().toLowerCase() : cfg.tgProxySecret || '';

    try {
      if (enabled) {
        await tgWsProxy.stop().catch(() => {});
        await tgWsProxy.start({ port, secret });
      } else {
        await tgWsProxy.stop();
      }
      if (store) {
        const updated = store.save({ tgProxyEnabled: enabled, tgProxyPort: port, tgProxySecret: secret });
        sendToRenderer({ type: 'config', config: updated });
      }
      const next = tgWsProxy.getStatus();
      sendToRenderer({ type: 'tgProxy', tgProxy: next });
      updateTray();
      return { ok: true, status: next };
    } catch (err) {
      return { ok: false, error: err ? err.message : String(err), status: tgWsProxy.getStatus() };
    }
  });

  handleSecure('zapret:tgProxyOpenInTelegram', async () => {
    const cfg = store ? store.get() : {};
    if (!tgWsProxy.getStatus().running) {
      await tgWsProxy.start({
        port: cfg.tgProxyPort || 1443,
        secret: cfg.tgProxySecret || '',
      }).catch(() => {});
      if (store) store.save({ tgProxyEnabled: true });
      updateTray();
    }
    const status = tgWsProxy.getStatus();
    if (!status.tgDeepLink.startsWith('tg://')) {
      return { ok: false, error: 'Некорректная ссылка tg://' };
    }
    clipboard.writeText(status.tgDeepLink);
    await shell.openExternal(status.tgDeepLink).catch(() => {});
    return { ok: true, link: status.tgDeepLink, status };
  });

  handleSecure('zapret:tgProxyProbe', async () => {
    return probeTelegramWs({ timeoutMs: 3500 });
  });

  handleSecure('zapret:getAiHostsStatus', () => {
    return getAiHostsStatus();
  });

  handleSecure('zapret:applyAiHostsFix', async (_event, payload) => {
    const res = await applyAiHostsFix({
      includeAi: payload?.includeAi !== false,
      includeTelegram: payload?.includeTelegram !== false,
      includeDiscord: payload?.includeDiscord !== false,
    });
    if (res && res.ok) {
      sendToRenderer({ type: 'aiHosts', aiHostsStatus: res.status });
      sendToRenderer({
        type: 'log',
        message: res.gatewayIp
          ? `Hosts обновлён: ИИ (${res.gatewayIp}) + Telegram/Discord`
          : 'Hosts обновлён: Telegram/Discord',
        time: new Date().toISOString(),
      });
    }
    return res;
  });

  handleSecure('zapret:clearAiHostsFix', async () => {
    const res = await clearAiHostsFix();
    if (res && res.ok) {
      sendToRenderer({ type: 'aiHosts', aiHostsStatus: res.status });
    }
    return res;
  });

  handleSecure('zapret:getIpsetMode', () => {
    const folder = store ? store.get().folder : '';
    return folder ? getIpsetMode(folder) : { mode: 'missing', lines: 0, hasBackup: false };
  });

  handleSecure('zapret:setIpsetMode', async (_event, mode) => {
    const folder = store ? store.get().folder : '';
    if (!folder) {
      return { ok: false, error: 'Не выбрана папка Flowseal.' };
    }
    try {
      const res = setIpsetMode(folder, mode);
      if (res.ok && engine.getSnapshot().status === 'active') {
        await engine.restartActive({ reason: 'ipset-change', flushDns: true }).catch(() => {});
      }
      return res;
    } catch (err) {
      return { ok: false, error: err ? err.message : String(err) };
    }
  });

  handleSecure('zapret:clearDiscordCache', async () => {
    const res = await clearDiscordCache({ platform: process.platform });
    sendToRenderer({
      type: 'log',
      message: res.ok ? res.summary : res.error || 'Не удалось очистить кэш Discord',
      time: new Date().toISOString(),
    });
    return res;
  });

  handleSecure('zapret:autotest', async (_event, opts) => {
    const cfg = store ? store.get() : {};
    const task = engine.autotest({
      ...(opts || {}),
      discordVoiceBoost:
        typeof opts?.discordVoiceBoost === 'boolean'
          ? opts.discordVoiceBoost
          : cfg.discordVoiceBoost !== false,
    });
    return Promise.race([
      task.then(
        () => ({ ok: true }),
        (err) => ({ ok: false, error: err.message })
      ),
      new Promise((resolve) => queueMicrotask(() => resolve({ ok: true }))),
    ]);
  });

  handleSecure('zapret:stop', async () => {
    await engine.stop();
    return { ok: true };
  });

  handleSecure('zapret:window', (_event, action) => {
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false };
    if (action === 'minimize') {
      mainWindow.minimize();
    } else if (action === 'maximize') {
      if (mainWindow.isMaximized()) {
        mainWindow.unmaximize();
      } else {
        mainWindow.maximize();
      }
    } else if (action === 'close') {
      mainWindow.close();
    }
    return { ok: true, isMaximized: mainWindow.isMaximized() };
  });
}

function startInstallerApp() {
  let installAbort = null;
  let lastInstalledExe = null;

  const isMac = process.platform === 'darwin';
  const win = new BrowserWindow({
    width: 780,
    height: 560,
    resizable: false,
    maximizable: false,
    minimizable: true,
    center: true,
    backgroundColor: '#121016',
    icon: APP_ICON,
    show: false,
    ...(isMac ? { frame: true, titleBarStyle: 'hiddenInset' } : { frame: false }),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'installer-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: IS_SAFE_RENDER ? false : true,
      spellcheck: false,
    },
  });

  const assertInstallerSender = (event) => {
    const frameUrl = event && event.senderFrame ? event.senderFrame.url : '';
    if (!isSameLocalFileUrl(frameUrl, INSTALLER_INDEX)) {
      appendCrashLog(
        'wakizashi-installer.log',
        `Unauthorized installer IPC sender: frameUrl=${frameUrl} expected=${INSTALLER_INDEX}`
      );
      throw new Error('Unauthorized installer IPC sender frame.');
    }
  };

  ipcMain.handle('installer:init', (event) => {
    assertInstallerSender(event);
    return {
      version: app.getVersion(),
      platform: process.platform,
      defaultInstallDir: getDefaultInstallDir(),
      payloadDir: INSTALLER_PAYLOAD_DIR,
      releases: RELEASE_CATALOG,
    };
  });

  ipcMain.handle('installer:browseDir', async (event) => {
    assertInstallerSender(event);
    const res = await dialog.showOpenDialog(win, {
      title: 'Выберите папку установки Wakizashi',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths.length) {
      return { canceled: true };
    }
    return { canceled: false, path: res.filePaths[0] };
  });

  ipcMain.handle('installer:start', async (event, opts) => {
    assertInstallerSender(event);
    if (installAbort) {
      return { ok: false, error: 'Установка уже выполняется.' };
    }
    installAbort = new AbortController();
    try {
      const res = await runInstallPipeline({
        payloadDir: INSTALLER_PAYLOAD_DIR,
        installDir: opts?.installDir || getDefaultInstallDir(),
        userDataDir: app.getPath('userData'),
        selectedReleases: Array.isArray(opts?.selectedReleases) ? opts.selectedReleases : ['2.0.0'],
        createDesktopShortcut: opts?.createDesktopShortcut !== false,
        createStartMenuShortcut: opts?.createStartMenuShortcut !== false,
        enableAutostart: Boolean(opts?.enableAutostart),
        enableAutoFix: opts?.enableAutoFix !== false,
        version: app.getVersion(),
        signal: installAbort.signal,
        onProgress: (payload) => {
          if (!win.isDestroyed()) {
            win.webContents.send('installer:progress', payload);
          }
        },
      });
      lastInstalledExe = res.exePath;
      return res;
    } catch (err) {
      return { ok: false, error: err ? err.message : String(err) };
    } finally {
      installAbort = null;
    }
  });

  ipcMain.handle('installer:cancel', (event) => {
    assertInstallerSender(event);
    if (installAbort) {
      installAbort.abort();
      return { ok: true };
    }
    return { ok: false };
  });

  ipcMain.handle('installer:launch', (event, requestedExe) => {
    assertInstallerSender(event);
    const targetExe = lastInstalledExe && requestedExe === lastInstalledExe ? lastInstalledExe : null;
    if (!targetExe || !fs.existsSync(targetExe)) {
      return { ok: false, error: 'Исполняемый файл не найден.' };
    }
    try {
      const child = spawn(targetExe, [], {
        cwd: path.dirname(targetExe),
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
      setTimeout(() => app.exit(0), 120);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err ? err.message : String(err) };
    }
  });

  ipcMain.handle('installer:window', (event, action) => {
    assertInstallerSender(event);
    if (win.isDestroyed()) return { ok: false };
    if (action === 'minimize') {
      win.minimize();
    } else if (action === 'close') {
      if (installAbort) installAbort.abort();
      win.close();
    }
    return { ok: true };
  });

  let shown = false;
  let revealTimer = null;
  const revealOnce = () => {
    if (shown || win.isDestroyed()) return;
    shown = true;
    if (revealTimer) {
      clearTimeout(revealTimer);
      revealTimer = null;
    }
    win.show();
  };

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isSameLocalFileUrl(targetUrl, INSTALLER_INDEX)) event.preventDefault();
  });
  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame) return;
    const logPath = appendCrashLog(
      'wakizashi-installer.log',
      `did-fail-load code=${errorCode} desc=${errorDescription} url=${validatedURL}`
    );
    revealOnce();
    dialog.showErrorBox(
      'Wakizashi · Ошибка установщика',
      `Не удалось загрузить окно установщика (${errorCode}: ${errorDescription}).\nЛог: ${logPath}`
    );
  });
  let handledCrash = false;
  win.webContents.on('render-process-gone', async (_event, details) => {
    const chromiumLog = path.join(os.tmpdir(), 'wakizashi-chromium.log');
    const logPath = appendCrashLog(
      'wakizashi-installer.log',
      `render-process-gone reason=${details?.reason} exitCode=${details?.exitCode} safe=${IS_SAFE_RENDER} chromiumLog=${chromiumLog}`
    );
    if (handledCrash) return;
    handledCrash = true;

    if (process.platform === 'win32' && !IS_SAFE_RENDER) {
      installerFallbackActive = true;
      if (!win.isDestroyed()) win.destroy();
      try {
        const child = spawn(process.execPath, [...process.argv.slice(1), '--safe-render'], {
          cwd: path.dirname(process.execPath),
          stdio: 'ignore',
        });
        child.once('exit', (code) => app.exit(code ?? 0));
        child.once('error', () => app.exit(1));
        return;
      } catch (err) {
        appendCrashLog(
          'wakizashi-installer.log',
          `safe-render spawn failed: ${err ? err.message : String(err)}`
        );
      }
    }

    installerFallbackActive = true;
    if (!win.isDestroyed()) win.destroy();

    const defaultDir = getDefaultInstallDir();
    const choice = dialog.showMessageBoxSync({
      type: 'warning',
      title: 'Wakizashi · Резервная установка',
      message: 'Не удалось отрисовать окно установщика',
      detail: [
        `Причина: ${details?.reason || 'unknown'} (код ${details?.exitCode ?? '?'})`,
        `Логи: ${logPath}`,
        `Chromium: ${chromiumLog}`,
        '',
        `Установить Wakizashi напрямую в «${defaultDir}» с загрузкой Flowseal 2.0.0?`,
      ].join('\n'),
      buttons: ['Установить автоматически', 'Закрыть'],
      defaultId: 0,
      cancelId: 1,
    });

    if (choice !== 0) {
      app.exit(1);
      return;
    }

    try {
      const res = await runInstallPipeline({
        payloadDir: INSTALLER_PAYLOAD_DIR,
        installDir: defaultDir,
        userDataDir: app.getPath('userData'),
        selectedReleases: ['2.0.0'],
        createDesktopShortcut: true,
        createStartMenuShortcut: true,
        enableAutostart: false,
        enableAutoFix: true,
        version: app.getVersion(),
      });
      if (!res || !res.ok) {
        throw new Error((res && res.error) || 'Установка не завершена.');
      }
      const warnLine =
        Array.isArray(res.warnings) && res.warnings.length > 0
          ? `\nПредупреждения: ${res.warnings.join(' · ')}`
          : '';
      const after = dialog.showMessageBoxSync({
        type: 'info',
        title: 'Wakizashi установлен',
        message: `Wakizashi ${app.getVersion()} успешно установлен`,
        detail: `Папка: ${res.installDir}${warnLine}`,
        buttons: ['Запустить Wakizashi', 'Готово'],
        defaultId: 0,
        cancelId: 1,
      });
      if (after === 0 && res.exePath && fs.existsSync(res.exePath)) {
        const appChild = spawn(res.exePath, [], {
          cwd: path.dirname(res.exePath),
          detached: true,
          stdio: 'ignore',
        });
        appChild.unref();
      }
      app.exit(0);
    } catch (err) {
      dialog.showErrorBox(
        'Wakizashi · Ошибка установки',
        `${err ? err.message : String(err)}\nЛог: ${logPath}`
      );
      app.exit(1);
    }
  });
  win.webContents.on('preload-error', (_event, preloadPath, error) => {
    appendCrashLog(
      'wakizashi-installer.log',
      `preload-error path=${preloadPath} err=${error ? error.stack || error.message : 'unknown'}`
    );
  });
  win.once('ready-to-show', revealOnce);
  win.webContents.once('did-finish-load', revealOnce);
  revealTimer = setTimeout(revealOnce, 1500);
  win.on('closed', () => {
    if (revealTimer) {
      clearTimeout(revealTimer);
      revealTimer = null;
    }
    if (installAbort) installAbort.abort();
  });
  win.loadFile(INSTALLER_INDEX);
  mainWindow = win;
}

app.whenReady().then(async () => {
  if (IS_INSTALLER_MODE) {
    startInstallerApp();
    return;
  }
  const locked = await lockReady;
  if (!locked) {
    app.quit();
    return;
  }
  store = createStore(path.join(app.getPath('userData'), 'config.json'));
  let cfg = store.load();
  if (!cfg.tgProxySecret) {
    cfg = store.save({ tgProxySecret: `dd${crypto.randomBytes(16).toString('hex')}` });
  }
  isElevated = await checkElevated();
  autostartStatus = await getAutostartStatus();
  lastDnsStatus = await getSystemDnsStatus().catch(() => lastDnsStatus);
  if (autostartStatus.supported && cfg.autoStart !== autostartStatus.enabled) {
    store.save({ autoStart: autostartStatus.enabled });
  }
  if (cfg.tgProxyEnabled !== false) {
    await tgWsProxy
      .start({ port: cfg.tgProxyPort || 1443, secret: cfg.tgProxySecret || '' })
      .catch(() => {});
  }

  registerIpc();
  createWindow();
  setupTray();
  syncGlobalShortcut();

  powerMonitor.on('suspend', () => {
    if (resumeTimer) {
      clearTimeout(resumeTimer);
      resumeTimer = null;
    }
  });

  powerMonitor.on('resume', () => {
    sendToRenderer({
      type: 'log',
      message: 'Система вышла из сна',
      time: new Date().toISOString(),
    });
    const snap = engine.getSnapshot();
    const cur = store ? store.get() : null;
    if (snap.status === 'active' && cur && (cur.autoRestart || cur.netWatchdog)) {
      if (resumeTimer) clearTimeout(resumeTimer);
      lastResumeRestartTs = Date.now();
      resumeTimer = setTimeout(() => {
        resumeTimer = null;
        if (engine.getSnapshot().status === 'active') {
          lastResumeRestartTs = Date.now();
          void engine.restartActive({ reason: 'resume', flushDns: true }).catch(() => {});
        }
      }, 2500);
    }
  });

  if (!netWatcher) {
    netWatcher = createNetworkWatcher({
      pollIntervalMs: 3000,
      debounceMs: 3500,
      onChange: async () => {
        sendToRenderer({
          type: 'log',
          message: 'Обнаружено изменение сетевых интерфейсов / VPN',
          time: new Date().toISOString(),
        });
        let conflicts = null;
        try {
          conflicts = await scanConflicts({ ownPid: engine.getSnapshot().pid });
          sendToRenderer({ type: 'conflicts', conflicts });
        } catch {
          // ignore conflict refresh failures
        }
        const snap = engine.getSnapshot();
        const cur = store ? store.get() : null;
        if (!cur || cur.vpnAutoPause !== false) {
          const activeTunnels = conflicts && Array.isArray(conflicts.adapters) ? conflicts.adapters : [];
          if (snap.status === 'active' && activeTunnels.length > 0) {
            const reason = activeTunnels.map((a) => a.name).join(', ');
            void engine.pause({ reason }).catch(() => {});
            return;
          }
          if (snap.status === 'paused' && activeTunnels.length === 0) {
            void engine.resume({ flushDns: true }).catch(() => {});
            return;
          }
        }
        if (Date.now() - lastResumeRestartTs < 10_000) {
          return;
        }
        if (snap.status === 'active' && (!cur || cur.netWatchdog !== false)) {
          void engine.restartActive({ reason: 'network-change', flushDns: true }).catch(() => {});
        }
      },
    });
    netWatcher.start();
  }

  if (LAUNCHED_AT_LOGIN && cfg.autoConnectOnLaunch) {
    const canRealAuto = process.platform === 'win32' && cfg.folder && isElevated;
    if (canRealAuto) {
      engine
        .start({
          folder: cfg.folder,
          profile: cfg.profile,
          game: cfg.game,
          strategy: cfg.manual || STRATEGIES[0],
          youtubeWsMode: cfg.youtubeWsMode,
          discordVoiceBoost: cfg.discordVoiceBoost !== false,
          autoRestart: cfg.autoRestart,
          netWatchdog: cfg.netWatchdog,
          autoFallback: cfg.autoFallback,
          fallbackStrategies: cfg.fallbackStrategies,
        })
        .catch(() => {});
    }
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    } else {
      showMainWindow();
    }
  });
});

app.on('will-quit', () => {
  try {
    globalShortcut.unregisterAll();
  } catch {
    // ignore
  }
});

app.on('before-quit', (event) => {
  forceQuit = true;
  if (isQuitting) return;
  event.preventDefault();
  isQuitting = true;
  if (boundsTimer) {
    clearTimeout(boundsTimer);
    boundsTimer = null;
  }
  if (resumeTimer) {
    clearTimeout(resumeTimer);
    resumeTimer = null;
  }
  if (downloadAbort) {
    downloadAbort.abort();
  }
  if (appUpdateAbort) {
    appUpdateAbort.abort();
  }
  if (netWatcher) {
    netWatcher.stop();
    netWatcher = null;
  }
  if (tray) {
    try {
      tray.destroy();
    } catch {
      // ignore
    }
    tray = null;
  }
  Promise.race([
    Promise.allSettled([engine.dispose(), tgWsProxy.stop()]),
    new Promise((resolve) => setTimeout(resolve, 4500)),
  ])
    .catch(() => {})
    .finally(() => {
      app.quit();
    });
});

app.on('window-all-closed', () => {
  if (installerFallbackActive) return;
  if (IS_INSTALLER_MODE || (process.platform !== 'darwin' && forceQuit)) {
    app.quit();
  }
});
