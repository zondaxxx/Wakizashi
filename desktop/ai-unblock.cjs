'use strict';

const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const tls = require('node:tls');
const { execFile } = require('node:child_process');
const dnsPresets = require('./dns-presets.cjs');

const MARKER_START = '# >>> Wakizashi AI & Services >>>';
const MARKER_END = '# <<< Wakizashi AI & Services <<<';

const SMART_DNS_PROVIDERS = Object.freeze([
  Object.freeze({
    id: 'malw-dns',
    label: 'Malw AI DNS',
    servers: Object.freeze(['164.5.224.81', '179.254.166.171']),
  }),
  Object.freeze({
    id: 'comss-dns',
    label: 'Comss.one DNS',
    servers: Object.freeze(['212.109.195.93', '212.109.221.20']),
  }),
]);

const AI_DOMAINS = Object.freeze([
  'chatgpt.com',
  'www.chatgpt.com',
  'ab.chatgpt.com',
  'ios.chat.openai.com',
  'openai.com',
  'www.openai.com',
  'auth.openai.com',
  'auth0.openai.com',
  'platform.openai.com',
  'api.openai.com',
  'oaistatic.com',
  'cdn.oaistatic.com',
  'oaiusercontent.com',
  'claude.ai',
  'www.claude.ai',
  'anthropic.com',
  'www.anthropic.com',
  'api.anthropic.com',
  'claudeusercontent.com',
  'gemini.google.com',
  'aistudio.google.com',
  'generativelanguage.googleapis.com',
  'notebooklm.google.com',
  'copilot.microsoft.com',
  'grok.com',
  'x.ai',
  'api.x.ai',
  'perplexity.ai',
  'www.perplexity.ai',
  'githubcopilot.com',
  'api.githubcopilot.com',
  'cursor.com',
  'api2.cursor.sh',
  'codeium.com',
]);

// Official Flowseal (.service/hosts) anti-DNS-poisoning entries for Telegram & Discord.
const TELEGRAM_HOSTS_ENTRIES = Object.freeze([
  Object.freeze({ host: 't.me', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'telegram.me', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'telegram.dog', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'telegram.org', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'telegram.space', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'tg.dev', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'telesco.pe', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'my.telegram.org', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'desktop.telegram.org', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'macos.telegram.org', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'oauth.telegram.org', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'oauth.tg.dev', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'core.telegram.org', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'api.telegram.org', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'td.telegram.org', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'web.telegram.org', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'kws2.web.telegram.org', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'kws2-1.web.telegram.org', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'kws4.web.telegram.org', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'kws4-1.web.telegram.org', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'zws2.web.telegram.org', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'zws2-1.web.telegram.org', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'zws4.web.telegram.org', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'zws4-1.web.telegram.org', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'venus.web.telegram.org', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'venus-1.web.telegram.org', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'vesta.web.telegram.org', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'vesta-1.web.telegram.org', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'cdn.telesco.pe', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'cdn1.telesco.pe', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'cdn2.telesco.pe', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'cdn3.telesco.pe', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'cdn4.telesco.pe', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'cdn5.telesco.pe', ip: '149.154.167.220', group: 'telegram' }),
  Object.freeze({ host: 'cdn6.telesco.pe', ip: '149.154.167.220', group: 'telegram' }),
]);

const DISCORD_HOSTS_ENTRIES = Object.freeze([
  Object.freeze({ host: 'discord.com', ip: '162.159.138.232', group: 'discord' }),
  Object.freeze({ host: 'updates.discord.com', ip: '162.159.138.232', group: 'discord' }),
  Object.freeze({ host: 'media.discordapp.net', ip: '162.159.138.232', group: 'discord' }),
  Object.freeze({ host: 'images-ext-1.discordapp.net', ip: '162.159.138.232', group: 'discord' }),
  Object.freeze({ host: 'images-ext-2.discordapp.net', ip: '162.159.138.232', group: 'discord' }),
  Object.freeze({ host: 'cdn.discordapp.com', ip: '162.159.138.232', group: 'discord' }),
]);

function getDefaultHostsPath(env = process.env) {
  const sysRoot = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
  return path.win32.join(sysRoot, 'System32', 'drivers', 'etc', 'hosts');
}

function getIpconfigPath(env = process.env) {
  const sysRoot = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
  return path.win32.join(sysRoot, 'System32', 'ipconfig.exe');
}

function flushDnsCache({ platform = process.platform, env = process.env, execFileImpl = execFile } = {}) {
  return new Promise((resolve) => {
    if (platform !== 'win32') {
      resolve({ ok: true, skipped: true });
      return;
    }
    try {
      execFileImpl(
        getIpconfigPath(env),
        ['/flushdns'],
        { windowsHide: true, timeout: 4000, env },
        (err) => resolve({ ok: !err, error: err ? err.message : null })
      );
    } catch (err) {
      resolve({ ok: false, error: err ? err.message : 'flushdns failed' });
    }
  });
}

function stripManagedBlock(text) {
  const lines = String(text || '').split(/\r?\n/);
  const out = [];
  let inside = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === MARKER_START) {
      inside = true;
      continue;
    }
    if (trimmed === MARKER_END) {
      inside = false;
      continue;
    }
    if (!inside) {
      out.push(line);
    }
  }
  while (out.length > 0 && out[out.length - 1].trim() === '') {
    out.pop();
  }
  return out.length > 0 ? `${out.join('\r\n')}\r\n` : '';
}

function readManagedEntries(text) {
  const lines = String(text || '').split(/\r?\n/);
  const entries = [];
  let inside = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === MARKER_START) {
      inside = true;
      continue;
    }
    if (trimmed === MARKER_END) {
      inside = false;
      continue;
    }
    if (!inside || !trimmed || trimmed.startsWith('#')) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length >= 2 && net.isIP(parts[0]) === 4) {
      const host = parts[1].toLowerCase();
      let group = 'ai';
      if (TELEGRAM_HOSTS_ENTRIES.some((e) => e.host === host)) {
        group = 'telegram';
      } else if (DISCORD_HOSTS_ENTRIES.some((e) => e.host === host)) {
        group = 'discord';
      }
      entries.push({ ip: parts[0], host, group });
    }
  }
  return entries;
}

function formatHostsBlock(entries) {
  const seenHosts = new Set();
  const lines = [
    MARKER_START,
    '# Управляется Wakizashi (гео-доступ к ИИ и защита от DNS-спуфинга)',
  ];
  for (const item of entries) {
    if (!item || !item.host || net.isIP(item.ip) !== 4) continue;
    const host = String(item.host).trim().toLowerCase();
    if (!host || seenHosts.has(host)) continue;
    seenHosts.add(host);
    lines.push(`${item.ip} ${host}`);
  }
  lines.push(MARKER_END);
  return `${lines.join('\r\n')}\r\n`;
}

/** Probe a resolved AI gateway IP over HTTPS/TLS with explicit SNI. */
function probeGatewayHttps(ip, host = 'chatgpt.com', { timeoutMs = 3000 } = {}) {
  return new Promise((resolve) => {
    if (!ip || net.isIP(ip) !== 4) {
      resolve({ ip: ip || '', host, ok: false, statusCode: 0, latencyMs: null, error: 'Некорректный IPv4' });
      return;
    }
    let settled = false;
    let socket = null;
    let timer = null;
    const started = Date.now();
    const finish = (ok, statusCode = 0, error = null) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (socket) {
        try {
          socket.destroy();
        } catch {
          // ignore
        }
      }
      resolve({
        ip,
        host,
        ok,
        statusCode,
        latencyMs: ok ? Date.now() - started : null,
        error,
      });
    };

    timer = setTimeout(() => finish(false, 0, 'Таймаут HTTPS'), timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    try {
      socket = tls.connect(
        {
          host: ip,
          port: 443,
          servername: host,
          timeout: timeoutMs,
        },
        () => {
          const pathUrl = host === 'chatgpt.com' ? '/cdn-cgi/trace' : '/';
          socket.write(
            `HEAD ${pathUrl} HTTP/1.1\r\nHost: ${host}\r\nUser-Agent: Wakizashi/1.4\r\nConnection: close\r\n\r\n`
          );
        }
      );
    } catch (err) {
      finish(false, 0, err ? err.message : 'TLS error');
      return;
    }

    let raw = '';
    socket.on('error', (err) => finish(false, 0, err ? err.message : 'Ошибка TLS'));
    socket.on('timeout', () => finish(false, 0, 'Таймаут TLS'));
    socket.on('data', (chunk) => {
      raw += chunk.toString('latin1');
      const nl = raw.indexOf('\n');
      if (nl !== -1) {
        const line = raw.slice(0, nl).trim();
        const m = line.match(/^HTTP\/1\.[01]\s+(\d{3})/);
        const code = m ? parseInt(m[1], 10) : 0;
        const ok = code >= 200 && code < 500;
        finish(ok, code, ok ? null : `HTTP ${code || '?'}`);
      }
    });
    socket.on('end', () => {
      if (!settled) {
        const m = raw.match(/^HTTP\/1\.[01]\s+(\d{3})/);
        const code = m ? parseInt(m[1], 10) : 0;
        const ok = code >= 200 && code < 500;
        finish(ok, code, ok ? null : `HTTP ${code || '0'}`);
      }
    });
  });
}

async function resolveWithProvider(serverIp, domain, { tcpQueryFn, udpProbeFn, timeoutMs }) {
  const tcpRes = await tcpQueryFn(serverIp, domain, { timeoutMs });
  if (tcpRes && tcpRes.ok && Array.isArray(tcpRes.resolvedIps) && tcpRes.resolvedIps.length > 0) {
    return tcpRes.resolvedIps[0];
  }
  const udpRes = await udpProbeFn(serverIp, {
    timeoutMs,
    hostname: domain,
    rejectSinkhole: true,
  });
  if (udpRes && udpRes.ok && Array.isArray(udpRes.resolvedIps) && udpRes.resolvedIps.length > 0) {
    return udpRes.resolvedIps[0];
  }
  return null;
}

/**
 * Resolve verified AI domain IPs via Smart DNS over TCP/53 (bypassing ISP UDP/53 hijacking
 * and browser DoH leaks), then verify HTTPS/TLS reachability to the resolved gateway.
 */
async function discoverAiGateways({
  providers = SMART_DNS_PROVIDERS,
  domains = AI_DOMAINS,
  timeoutMs = 2400,
  tcpQueryFn = dnsPresets.queryDnsTcp,
  udpProbeFn = dnsPresets.probeDnsServer,
  httpsProbeFn = probeGatewayHttps,
} = {}) {
  let chosenProvider = null;
  let primaryGatewayIp = null;

  for (const provider of providers) {
    for (const serverIp of provider.servers || []) {
      const chatgptIp = await resolveWithProvider(serverIp, 'chatgpt.com', {
        tcpQueryFn,
        udpProbeFn,
        timeoutMs,
      });
      if (!chatgptIp) continue;
      const claudeIp = await resolveWithProvider(serverIp, 'claude.ai', {
        tcpQueryFn,
        udpProbeFn,
        timeoutMs,
      });
      const httpsCheck = await httpsProbeFn(chatgptIp, 'chatgpt.com', { timeoutMs: 3000 });
      if (httpsCheck && httpsCheck.ok) {
        chosenProvider = { id: provider.id, label: provider.label, serverIp };
        primaryGatewayIp = chatgptIp;
        // Prefer providers that also proxy Claude cleanly
        if (claudeIp) {
          break;
        }
      }
    }
    if (chosenProvider && primaryGatewayIp) break;
  }

  if (!chosenProvider || !primaryGatewayIp) {
    return {
      ok: false,
      provider: null,
      gatewayIp: null,
      entries: [],
      error: 'Не удалось получить рабочий гео-шлюз от Smart DNS (проверьте интернет или VPN).',
    };
  }

  // Resolve key canary hosts from the chosen smart DNS to keep domain mapping accurate
  const entries = [];
  const serverIp = chosenProvider.serverIp;
  const canaries = ['chatgpt.com', 'auth.openai.com', 'claude.ai', 'gemini.google.com', 'copilot.microsoft.com', 'grok.com'];
  const canaryIps = new Map();
  await Promise.all(
    canaries.map(async (d) => {
      const ip = await resolveWithProvider(serverIp, d, {
        tcpQueryFn,
        udpProbeFn,
        timeoutMs,
      });
      if (ip && ip !== '0.0.0.0' && ip !== '127.0.0.1') {
        canaryIps.set(d, ip);
      }
    })
  );

  for (const domain of domains) {
    let ip = canaryIps.get(domain);
    if (!ip) {
      if (domain.includes('claude') || domain.includes('anthropic')) {
        ip = canaryIps.get('claude.ai') || primaryGatewayIp;
      } else if (domain.includes('google') || domain.includes('gemini')) {
        ip = canaryIps.get('gemini.google.com') || primaryGatewayIp;
      } else if (domain.includes('copilot')) {
        ip = canaryIps.get('copilot.microsoft.com') || primaryGatewayIp;
      } else if (domain.includes('grok') || domain === 'x.ai' || domain === 'api.x.ai') {
        ip = canaryIps.get('grok.com') || primaryGatewayIp;
      } else {
        ip = primaryGatewayIp;
      }
    }
    entries.push({ host: domain, ip, group: 'ai' });
  }

  return {
    ok: true,
    provider: chosenProvider,
    gatewayIp: primaryGatewayIp,
    entries,
    error: null,
  };
}

function getAiHostsStatus({ hostsPath = getDefaultHostsPath(), fsImpl = fs } = {}) {
  try {
    const raw = fsImpl.existsSync(hostsPath) ? fsImpl.readFileSync(hostsPath, 'utf8') : '';
    const entries = readManagedEntries(raw);
    const aiEntries = entries.filter((e) => e.group === 'ai');
    const telegramEntries = entries.filter((e) => e.group === 'telegram');
    const discordEntries = entries.filter((e) => e.group === 'discord');
    const gatewayIp = aiEntries.length > 0 ? aiEntries[0].ip : null;
    return {
      ok: true,
      hostsPath,
      present: entries.length > 0,
      gatewayIp,
      aiCount: aiEntries.length,
      telegramCount: telegramEntries.length,
      discordCount: discordEntries.length,
      entries,
    };
  } catch (err) {
    return {
      ok: false,
      hostsPath,
      present: false,
      gatewayIp: null,
      aiCount: 0,
      telegramCount: 0,
      discordCount: 0,
      entries: [],
      error: err ? err.message : 'Ошибка чтения hosts',
    };
  }
}

async function applyAiHostsFix({
  hostsPath = getDefaultHostsPath(),
  includeAi = true,
  includeTelegram = true,
  includeDiscord = true,
  entries = null,
  discoverFn = discoverAiGateways,
  platform = process.platform,
  env = process.env,
  fsImpl = fs,
  execFileImpl = execFile,
} = {}) {
  const combined = [];
  let gatewayIp = null;
  let provider = null;
  let aiWarning = null;

  if (includeAi) {
    if (Array.isArray(entries) && entries.length > 0) {
      for (const item of entries) {
        if (item && item.host && net.isIP(item.ip) === 4) {
          combined.push({ host: item.host, ip: item.ip, group: item.group || 'ai' });
          if (!gatewayIp) gatewayIp = item.ip;
        }
      }
    } else {
      const discovered = await discoverFn();
      if (discovered && discovered.ok && Array.isArray(discovered.entries)) {
        combined.push(...discovered.entries);
        gatewayIp = discovered.gatewayIp;
        provider = discovered.provider;
      } else {
        aiWarning = (discovered && discovered.error) || 'Не удалось подобрать гео-шлюз ИИ.';
      }
    }
  }

  if (includeTelegram) {
    combined.push(...TELEGRAM_HOSTS_ENTRIES);
  }
  if (includeDiscord) {
    combined.push(...DISCORD_HOSTS_ENTRIES);
  }

  if (combined.length === 0) {
    return {
      ok: false,
      error: aiWarning || 'Нет записей для записи в hosts.',
    };
  }

  try {
    const existing = fsImpl.existsSync(hostsPath) ? fsImpl.readFileSync(hostsPath, 'utf8') : '';
    const cleaned = stripManagedBlock(existing);
    const block = formatHostsBlock(combined);
    const sep = cleaned && !cleaned.endsWith('\n') ? '\r\n' : '';
    const nextText = `${cleaned}${sep}${cleaned ? '\r\n' : ''}${block}`;
    fsImpl.mkdirSync(path.dirname(hostsPath), { recursive: true });
    fsImpl.writeFileSync(hostsPath, nextText, 'utf8');
  } catch (err) {
    if (err && (err.code === 'EACCES' || err.code === 'EPERM')) {
      return {
        ok: false,
        error:
          'Нет прав на запись системного файла hosts. Запустите Wakizashi от имени администратора.',
      };
    }
    return { ok: false, error: err ? err.message : 'Ошибка записи hosts' };
  }

  const flush = await flushDnsCache({ platform, env, execFileImpl });
  const status = getAiHostsStatus({ hostsPath, fsImpl });
  return {
    ok: true,
    hostsPath,
    gatewayIp,
    provider,
    aiWarning,
    dnsFlushed: flush.ok,
    status,
  };
}

async function clearAiHostsFix({
  hostsPath = getDefaultHostsPath(),
  platform = process.platform,
  env = process.env,
  fsImpl = fs,
  execFileImpl = execFile,
} = {}) {
  try {
    const existing = fsImpl.existsSync(hostsPath) ? fsImpl.readFileSync(hostsPath, 'utf8') : '';
    const nextText = stripManagedBlock(existing);
    if (nextText !== existing) {
      fsImpl.writeFileSync(hostsPath, nextText, 'utf8');
    }
  } catch (err) {
    if (err && (err.code === 'EACCES' || err.code === 'EPERM')) {
      return {
        ok: false,
        error:
          'Нет прав на изменение системного файла hosts. Запустите Wakizashi от имени администратора.',
      };
    }
    return { ok: false, error: err ? err.message : 'Ошибка очистки hosts' };
  }
  const flush = await flushDnsCache({ platform, env, execFileImpl });
  const status = getAiHostsStatus({ hostsPath, fsImpl });
  return { ok: true, hostsPath, dnsFlushed: flush.ok, status };
}

module.exports = {
  MARKER_START,
  MARKER_END,
  SMART_DNS_PROVIDERS,
  AI_DOMAINS,
  TELEGRAM_HOSTS_ENTRIES,
  DISCORD_HOSTS_ENTRIES,
  getDefaultHostsPath,
  stripManagedBlock,
  readManagedEntries,
  formatHostsBlock,
  probeGatewayHttps,
  discoverAiGateways,
  getAiHostsStatus,
  applyAiHostsFix,
  clearAiHostsFix,
};
