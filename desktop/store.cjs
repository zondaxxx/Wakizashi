'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { isValidStrategyFilename } = require('./engine.cjs');

const VALID_PROFILES = new Set(['all', 'games', 'video', 'chat']);
const VALID_AUTOTEST_MODES = new Set(['fast', 'full']);
const VALID_HOTKEYS = new Set([
  'CommandOrControl+Shift+Z',
  'CommandOrControl+Alt+Z',
  'Alt+Shift+Z',
  'CommandOrControl+Shift+X',
]);
const VALID_THEMES = new Set(['dark', 'light', 'system']);
const VALID_ACCENTS = new Set(['sakura', 'vermilion', 'matcha', 'indigo', 'gold']);
const VALID_FONT_STYLES = new Set(['editorial', 'serif', 'modern']);
const VALID_YOUTUBE_WS_MODES = new Set(['ws-disorder', 'ws-disorder2', 'ws-fake', 'disabled']);
const LEGACY_ACCENT_MAP = {
  mint: 'matcha',
  ice: 'indigo',
  lavender: 'sakura',
  amber: 'gold',
};

const DEFAULT_CONFIG = Object.freeze({
  folder: '',
  profile: 'all',
  game: '',
  manual: 'general.bat',
  autotestMode: 'fast',
  youtubeWsMode: 'ws-disorder',
  discordVoiceBoost: true,
  tgProxyEnabled: true,
  tgProxyPort: 1443,
  tgProxySecret: '',
  reducedMotion: false,
  minimizeToTray: true,
  autoRestart: true,
  netWatchdog: true,
  vpnAutoPause: true,
  autoFallback: true,
  fallbackStrategies: [],
  autoStart: false,
  startMinimized: false,
  autoConnectOnLaunch: false,
  hotkeyEnabled: true,
  hotkey: 'CommandOrControl+Shift+Z',
  notifications: true,
  theme: 'dark',
  accent: 'sakura',
  fontStyle: 'editorial',
  sakuraPetals: true,
  soundEnabled: false,
  compactMode: false,
  windowBounds: null,
  gamePresets: [],
});

function sanitizeWindowBounds(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const x = Number(raw.x);
  const y = Number(raw.y);
  const width = Number(raw.width);
  const height = Number(raw.height);
  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    !Number.isInteger(width) ||
    !Number.isInteger(height)
  ) {
    return null;
  }
  if (width < 920 || height < 620 || width > 7680 || height > 4320) {
    return null;
  }
  return { x, y, width, height };
}

function sanitizeFallbackStrategies(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = item.trim();
    if (!clean || seen.has(clean) || !isValidStrategyFilename(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 10) break;
  }
  return out;
}

function sanitizePresets(raw) {
  if (!Array.isArray(raw)) return [];
  const result = [];
  const seen = new Set();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 64) : '';
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 48) : '';
    const addr = typeof item.addr === 'string' ? item.addr.trim().slice(0, 64) : '';
    if (!id || !name || !addr || seen.has(id)) continue;
    seen.add(id);
    result.push({ id, name, addr });
    if (result.length >= 25) break;
  }
  return result;
}

function sanitizeConfig(raw, fallbackFolder = '') {
  const input = raw && typeof raw === 'object' ? raw : {};
  const folderRaw = typeof input.folder === 'string' ? input.folder.trim() : '';
  const mappedAccent = LEGACY_ACCENT_MAP[input.accent] || input.accent;
  return {
    folder: folderRaw || fallbackFolder || '',
    profile: VALID_PROFILES.has(input.profile) ? input.profile : DEFAULT_CONFIG.profile,
    game: typeof input.game === 'string' ? input.game.trim().slice(0, 64) : DEFAULT_CONFIG.game,
    manual:
      typeof input.manual === 'string' && input.manual.trim()
        ? input.manual.trim().slice(0, 128)
        : DEFAULT_CONFIG.manual,
    autotestMode: VALID_AUTOTEST_MODES.has(input.autotestMode)
      ? input.autotestMode
      : DEFAULT_CONFIG.autotestMode,
    youtubeWsMode: VALID_YOUTUBE_WS_MODES.has(input.youtubeWsMode)
      ? input.youtubeWsMode
      : DEFAULT_CONFIG.youtubeWsMode,
    discordVoiceBoost:
      typeof input.discordVoiceBoost === 'boolean'
        ? input.discordVoiceBoost
        : DEFAULT_CONFIG.discordVoiceBoost,
    tgProxyEnabled:
      typeof input.tgProxyEnabled === 'boolean'
        ? input.tgProxyEnabled
        : DEFAULT_CONFIG.tgProxyEnabled,
    tgProxyPort:
      Number.isInteger(input.tgProxyPort) && input.tgProxyPort >= 1024 && input.tgProxyPort <= 65535
        ? input.tgProxyPort
        : DEFAULT_CONFIG.tgProxyPort,
    tgProxySecret:
      typeof input.tgProxySecret === 'string' && /^(?:dd)?[0-9a-fA-F]{32}$/.test(input.tgProxySecret.trim())
        ? input.tgProxySecret.trim().toLowerCase()
        : DEFAULT_CONFIG.tgProxySecret,
    reducedMotion:
      typeof input.reducedMotion === 'boolean'
        ? input.reducedMotion
        : DEFAULT_CONFIG.reducedMotion,
    minimizeToTray:
      typeof input.minimizeToTray === 'boolean'
        ? input.minimizeToTray
        : DEFAULT_CONFIG.minimizeToTray,
    autoRestart:
      typeof input.autoRestart === 'boolean' ? input.autoRestart : DEFAULT_CONFIG.autoRestart,
    netWatchdog:
      typeof input.netWatchdog === 'boolean' ? input.netWatchdog : DEFAULT_CONFIG.netWatchdog,
    vpnAutoPause:
      typeof input.vpnAutoPause === 'boolean'
        ? input.vpnAutoPause
        : DEFAULT_CONFIG.vpnAutoPause,
    autoFallback:
      typeof input.autoFallback === 'boolean'
        ? input.autoFallback
        : DEFAULT_CONFIG.autoFallback,
    fallbackStrategies: sanitizeFallbackStrategies(input.fallbackStrategies),
    autoStart:
      typeof input.autoStart === 'boolean' ? input.autoStart : DEFAULT_CONFIG.autoStart,
    startMinimized:
      typeof input.startMinimized === 'boolean'
        ? input.startMinimized
        : DEFAULT_CONFIG.startMinimized,
    autoConnectOnLaunch:
      typeof input.autoConnectOnLaunch === 'boolean'
        ? input.autoConnectOnLaunch
        : DEFAULT_CONFIG.autoConnectOnLaunch,
    hotkeyEnabled:
      typeof input.hotkeyEnabled === 'boolean'
        ? input.hotkeyEnabled
        : DEFAULT_CONFIG.hotkeyEnabled,
    hotkey: VALID_HOTKEYS.has(input.hotkey) ? input.hotkey : DEFAULT_CONFIG.hotkey,
    notifications:
      typeof input.notifications === 'boolean'
        ? input.notifications
        : DEFAULT_CONFIG.notifications,
    theme: VALID_THEMES.has(input.theme) ? input.theme : DEFAULT_CONFIG.theme,
    accent: VALID_ACCENTS.has(mappedAccent) ? mappedAccent : DEFAULT_CONFIG.accent,
    fontStyle: VALID_FONT_STYLES.has(input.fontStyle)
      ? input.fontStyle
      : DEFAULT_CONFIG.fontStyle,
    sakuraPetals:
      typeof input.sakuraPetals === 'boolean'
        ? input.sakuraPetals
        : DEFAULT_CONFIG.sakuraPetals,
    soundEnabled:
      typeof input.soundEnabled === 'boolean'
        ? input.soundEnabled
        : DEFAULT_CONFIG.soundEnabled,
    compactMode:
      typeof input.compactMode === 'boolean'
        ? input.compactMode
        : DEFAULT_CONFIG.compactMode,
    windowBounds: sanitizeWindowBounds(input.windowBounds),
    gamePresets: sanitizePresets(input.gamePresets),
  };
}

function cloneConfig(cfg) {
  return {
    ...cfg,
    windowBounds: cfg.windowBounds ? { ...cfg.windowBounds } : null,
    gamePresets: cfg.gamePresets.map((p) => ({ ...p })),
    fallbackStrategies: Array.isArray(cfg.fallbackStrategies) ? cfg.fallbackStrategies.slice() : [],
  };
}

function exportBackupObject(cfg) {
  const clean = sanitizeConfig(cfg, '');
  delete clean.windowBounds;
  return {
    schema: 'wakizashi-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    config: clean,
  };
}

function parseBackupObject(rawInput) {
  let parsed;
  try {
    parsed = typeof rawInput === 'string' ? JSON.parse(rawInput) : rawInput;
  } catch {
    throw new Error('Файл резервной копии повреждён (некорректный JSON).');
  }
  const validSchema =
    parsed &&
    (parsed.schema === 'wakizashi-backup' ||
      parsed.schema === 'wakuzashi-backup' ||
      parsed.schema === 'sakura-gate-backup' ||
      parsed.schema === 'zapret-control-backup');
  if (
    !validSchema ||
    parsed.version !== 1 ||
    !parsed.config ||
    typeof parsed.config !== 'object'
  ) {
    throw new Error('Неподдерживаемый формат файла настроек Wakizashi.');
  }
  const sanitized = sanitizeConfig(parsed.config, '');
  delete sanitized.windowBounds;
  return sanitized;
}

function createStore(filePath, env = process.env) {
  const envFolder = typeof env.FLOWSEAL_DIR === 'string' ? env.FLOWSEAL_DIR.trim() : '';
  let current = sanitizeConfig({}, envFolder);

  function load() {
    let parsed = {};
    try {
      if (fs.existsSync(filePath)) {
        const raw = fs.readFileSync(filePath, 'utf8');
        parsed = JSON.parse(raw);
      }
    } catch {
      parsed = {};
    }
    current = sanitizeConfig(parsed, envFolder);
    return cloneConfig(current);
  }

  function save(patch) {
    const merged = {
      ...current,
      ...(patch && typeof patch === 'object' ? patch : {}),
    };
    current = sanitizeConfig(merged, '');
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const serialized = `${JSON.stringify(current, null, 2)}\n`;
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.writeFileSync(tmpPath, serialized, 'utf8');
      try {
        fs.renameSync(tmpPath, filePath);
      } catch (err) {
        if (err && (err.code === 'EPERM' || err.code === 'EBUSY')) {
          fs.writeFileSync(filePath, serialized, 'utf8');
        } else {
          throw err;
        }
      }
    } finally {
      try {
        if (fs.existsSync(tmpPath)) {
          fs.unlinkSync(tmpPath);
        }
      } catch {
        // ignore temp cleanup failure
      }
    }
    return cloneConfig(current);
  }

  function get() {
    return cloneConfig(current);
  }

  return { load, save, get };
}

module.exports = {
  DEFAULT_CONFIG,
  VALID_HOTKEYS,
  VALID_THEMES,
  VALID_ACCENTS,
  VALID_FONT_STYLES,
  VALID_YOUTUBE_WS_MODES,
  sanitizeConfig,
  exportBackupObject,
  parseBackupObject,
  createStore,
};
