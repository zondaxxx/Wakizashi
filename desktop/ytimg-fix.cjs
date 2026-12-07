'use strict';

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const dns = require('node:dns');
const { execFile } = require('node:child_process');

// Flowseal Discussion #19465 YouTube thumbnail endpoints & domains
const DEFAULT_YTIMG_IPS = Object.freeze([
  '142.251.144.6',
  '142.251.145.6',
  '142.251.146.6',
  '142.251.147.6',
  '142.251.148.6',
  '142.251.149.6',
  '192.178.40.6',
  '192.178.41.6',
]);

const YTIMG_DOMAINS = Object.freeze([
  'i.ytimg.com',
  'i1.ytimg.com',
  'i2.ytimg.com',
  'i3.ytimg.com',
  'i4.ytimg.com',
  'i9.ytimg.com',
  's.ytimg.com',
]);

const MARKER_START = '# >>> Wakizashi YouTube Previews >>>';
const MARKER_END = '# <<< Wakizashi YouTube Previews <<<';
const LEGACY_MARKERS = [
  ['# >>> Wakuzashi YouTube Previews >>>', '# <<< Wakuzashi YouTube Previews <<<'],
];

function getWindowsHostsPath(env = process.env) {
  const root = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
  return path.join(root, 'System32', 'drivers', 'etc', 'hosts');
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripManagedBlock(content) {
  let out = typeof content === 'string' ? content : '';
  for (const [start, end] of [[MARKER_START, MARKER_END], ...LEGACY_MARKERS]) {
    const pattern = new RegExp(
      `(?:\\r?\\n)*${escapeRegExp(start)}[\\s\\S]*?${escapeRegExp(end)}\\r?\\n?`,
      'g'
    );
    out = out.replace(pattern, '');
  }
  return out.replace(/\r?\n$/, '');
}

function parseManagedHostsStatus(content) {
  const raw = typeof content === 'string' ? content : '';
  let startIdx = -1;
  let endIdx = -1;
  let startMarker = MARKER_START;
  for (const [start, end] of [[MARKER_START, MARKER_END], ...LEGACY_MARKERS]) {
    const sIdx = raw.indexOf(start);
    const eIdx = raw.indexOf(end);
    if (sIdx !== -1 && eIdx !== -1 && eIdx > sIdx) {
      startIdx = sIdx;
      endIdx = eIdx;
      startMarker = start;
      break;
    }
  }
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    return { active: false, ip: null, domains: [] };
  }
  const slice = raw.slice(startIdx + startMarker.length, endIdx);
  let ip = null;
  const domains = [];
  for (const line of slice.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length >= 2 && net.isIP(parts[0]) === 4) {
      if (!ip) ip = parts[0];
      for (let i = 1; i < parts.length; i += 1) {
        if (!domains.includes(parts[i])) domains.push(parts[i]);
      }
    }
  }
  return {
    active: Boolean(ip && domains.length > 0),
    ip,
    domains,
  };
}

function applyManagedHostsContent(content, ip) {
  if (typeof ip !== 'string' || net.isIP(ip.trim()) !== 4) {
    throw new Error('Нужен корректный IPv4-адрес для прописывания превью YouTube.');
  }
  const cleanIp = ip.trim();
  const base = stripManagedBlock(content);
  const blockLines = [
    MARKER_START,
    ...YTIMG_DOMAINS.map((domain) => `${cleanIp} ${domain}`),
    MARKER_END,
  ];
  const eol = typeof content === 'string' && content.includes('\r\n') ? '\r\n' : '\n';
  const block = blockLines.join(eol);
  if (!base) {
    return `${block}${eol}`;
  }
  return `${base}${eol}${eol}${block}${eol}`;
}

function removeManagedHostsContent(content) {
  const stripped = stripManagedBlock(content);
  if (!stripped) return '';
  const eol = typeof content === 'string' && content.includes('\r\n') ? '\r\n' : '\n';
  return `${stripped}${eol}`;
}

function formatCurlProbeError(err, code) {
  if (Number.isFinite(code) && code > 0) {
    return `HTTP ${code}`;
  }
  if (!err) {
    return 'Нет ответа';
  }
  if (err.killed || err.code === 28 || err.signal === 'SIGTERM') {
    return 'Таймаут';
  }
  if (err.code === 35 || err.code === 60 || err.code === 56) {
    return 'Сброс TLS';
  }
  if (err.code === 7) {
    return 'Нет соединения';
  }
  if (err.code === 6) {
    return 'Ошибка DNS';
  }
  if (err.code === 'ENOENT') {
    return 'curl не найден';
  }
  if (Number.isInteger(err.code) && err.code > 0) {
    return `Недоступен (${err.code})`;
  }
  return 'Недоступен';
}

function probeSingleIp({ ip, curlCmd, devNull, execFileImpl }) {
  return new Promise((resolve) => {
    const started = Date.now();
    try {
      execFileImpl(
        curlCmd,
        [
          '--disable',
          '--silent',
          '--head',
          '--noproxy',
          '*',
          '--connect-timeout',
          '3',
          '--max-time',
          '4',
          '--resolve',
          `i.ytimg.com:443:${ip}`,
          '--output',
          devNull,
          '--write-out',
          '%{http_code}',
          'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg',
        ],
        { windowsHide: true, timeout: 5500 },
        (err, stdout) => {
          const ms = Date.now() - started;
          const code = parseInt(String(stdout || '').trim(), 10) || 0;
          const ok = !err && code >= 200 && code < 400;
          resolve({
            ip,
            ok,
            httpCode: code || null,
            latencyMs: ok ? ms : null,
            error: ok ? null : formatCurlProbeError(err, code),
          });
        }
      );
    } catch (err) {
      resolve({
        ip,
        ok: false,
        httpCode: null,
        latencyMs: null,
        error: formatCurlProbeError(err, 0),
      });
    }
  });
}

async function probeYtimgIps({
  platform = process.platform,
  env = process.env,
  execFileImpl = execFile,
  resolve4Impl = dns.promises.resolve4,
  extraIps = [],
} = {}) {
  const candidates = [];
  const addIp = (ip) => {
    if (typeof ip !== 'string') return;
    const clean = ip.trim();
    if (net.isIP(clean) === 4 && !candidates.includes(clean)) {
      candidates.push(clean);
    }
  };

  for (const ip of DEFAULT_YTIMG_IPS) addIp(ip);
  if (Array.isArray(extraIps)) {
    for (const ip of extraIps) addIp(ip);
  }
  if (typeof resolve4Impl === 'function') {
    let dnsTimer = null;
    try {
      const dnsPromise = Promise.resolve(resolve4Impl('i.ytimg.com')).catch(() => []);
      const timeoutPromise = new Promise((resolve) => {
        dnsTimer = setTimeout(() => resolve([]), 1500);
      });
      const dnsIps = await Promise.race([dnsPromise, timeoutPromise]);
      if (Array.isArray(dnsIps)) {
        for (const ip of dnsIps) addIp(ip);
      }
    } catch {
      // Ignore DNS errors; static candidate list still works
    } finally {
      if (dnsTimer) clearTimeout(dnsTimer);
    }
  }

  const sysRoot = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
  const curlCmd =
    platform === 'win32' ? path.join(sysRoot, 'System32', 'curl.exe') : 'curl';
  const devNull = platform === 'win32' ? 'NUL' : '/dev/null';

  const results = await Promise.all(
    candidates.map((ip) => probeSingleIp({ ip, curlCmd, devNull, execFileImpl }))
  );

  results.sort((a, b) => {
    if (a.ok !== b.ok) return a.ok ? -1 : 1;
    if (a.ok && b.ok) return (a.latencyMs ?? 9999) - (b.latencyMs ?? 9999);
    return 0;
  });

  const best = results.find((r) => r.ok) || null;
  return {
    checkedAt: new Date().toISOString(),
    results,
    recommendedIp: best ? best.ip : null,
  };
}

function getYtimgHostsStatus({ hostsPath, env = process.env } = {}) {
  const target = hostsPath || getWindowsHostsPath(env);
  try {
    if (!fs.existsSync(target)) {
      return { ok: true, path: target, active: false, ip: null, domains: [] };
    }
    const raw = fs.readFileSync(target, 'utf8');
    return { ok: true, path: target, ...parseManagedHostsStatus(raw) };
  } catch (err) {
    return {
      ok: false,
      path: target,
      active: false,
      ip: null,
      domains: [],
      error: err ? err.message : String(err),
    };
  }
}

function flushDnsCache({ platform = process.platform, env = process.env, execFileImpl = execFile }) {
  if (platform !== 'win32') return Promise.resolve();
  const sysRoot = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
  const ipconfig = path.join(sysRoot, 'System32', 'ipconfig.exe');
  return new Promise((resolve) => {
    try {
      execFileImpl(ipconfig, ['/flushdns'], { windowsHide: true, timeout: 4000 }, () => resolve());
    } catch {
      resolve();
    }
  });
}

async function applyYtimgHostsFix({
  ip,
  hostsPath,
  platform = process.platform,
  env = process.env,
  execFileImpl = execFile,
} = {}) {
  if (platform !== 'win32' && !hostsPath) {
    return {
      ok: false,
      error: 'Правка системного файла hosts поддерживается только в Windows.',
    };
  }
  const target = hostsPath || getWindowsHostsPath(env);
  try {
    const existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
    const updated = applyManagedHostsContent(existing, ip);
    fs.writeFileSync(target, updated, 'utf8');
    await flushDnsCache({ platform, env, execFileImpl });
    return {
      ok: true,
      ip: ip.trim(),
      status: { ok: true, path: target, ...parseManagedHostsStatus(updated) },
    };
  } catch (err) {
    if (err && (err.code === 'EACCES' || err.code === 'EPERM')) {
      return {
        ok: false,
        error: 'Нет прав на запись в файл hosts. Запустите Wakizashi от имени администратора.',
      };
    }
    return { ok: false, error: err ? err.message : String(err) };
  }
}

async function clearYtimgHostsFix({
  hostsPath,
  platform = process.platform,
  env = process.env,
  execFileImpl = execFile,
} = {}) {
  if (platform !== 'win32' && !hostsPath) {
    return {
      ok: false,
      error: 'Правка системного файла hosts поддерживается только в Windows.',
    };
  }
  const target = hostsPath || getWindowsHostsPath(env);
  try {
    const existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
    const updated = removeManagedHostsContent(existing);
    fs.writeFileSync(target, updated, 'utf8');
    await flushDnsCache({ platform, env, execFileImpl });
    return {
      ok: true,
      status: { ok: true, path: target, ...parseManagedHostsStatus(updated) },
    };
  } catch (err) {
    if (err && (err.code === 'EACCES' || err.code === 'EPERM')) {
      return {
        ok: false,
        error: 'Нет прав на запись в файл hosts. Запустите Wakizashi от имени администратора.',
      };
    }
    return { ok: false, error: err ? err.message : String(err) };
  }
}

module.exports = {
  DEFAULT_YTIMG_IPS,
  YTIMG_DOMAINS,
  MARKER_START,
  MARKER_END,
  getWindowsHostsPath,
  parseManagedHostsStatus,
  applyManagedHostsContent,
  removeManagedHostsContent,
  formatCurlProbeError,
  probeYtimgIps,
  getYtimgHostsStatus,
  applyYtimgHostsFix,
  clearYtimgHostsFix,
};
