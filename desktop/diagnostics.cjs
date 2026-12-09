'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const dgram = require('node:dgram');
const { execFile } = require('node:child_process');
const { openBundle } = require('./engine.cjs');
const { scanConflicts } = require('./conflicts.cjs');

const DEFAULT_STUN_SERVERS = Object.freeze([
  Object.freeze(['stun.cloudflare.com', 3478]),
  Object.freeze(['stun.l.google.com', 19302]),
]);

/** Build an RFC 5389 STUN Binding Request packet and return { packet, txId }. */
function buildStunBindingRequest(txId = crypto.randomBytes(12)) {
  const packet = Buffer.alloc(20);
  packet.writeUInt16BE(0x0001, 0); // Binding Request
  packet.writeUInt16BE(0x0000, 2); // Message length
  packet.writeUInt32BE(0x2112a442, 4); // Magic cookie
  Buffer.from(txId).copy(packet, 8, 0, 12);
  return { packet, txId: packet.subarray(8, 20) };
}

/** Probe a single UDP STUN endpoint and verify matching magic cookie & transaction ID. */
function probeSingleStunServer(host, port, timeoutMs = 2500, dgramImpl = dgram) {
  return new Promise((resolve) => {
    let settled = false;
    let socket;
    let timer = null;
    const { packet, txId } = buildStunBindingRequest();
    const started = Date.now();

    const finish = (ok, detail = '') => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (socket) {
        try {
          socket.close();
        } catch {
          // ignore socket close errors
        }
      }
      resolve({
        ok,
        server: `${host}:${port}`,
        latencyMs: ok ? Date.now() - started : null,
        error: ok ? null : detail || 'Таймаут STUN UDP',
      });
    };

    try {
      socket = dgramImpl.createSocket('udp4');
    } catch (err) {
      finish(false, err ? err.message : 'UDP socket недоступен');
      return;
    }

    timer = setTimeout(() => finish(false, 'Таймаут STUN UDP'), timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    socket.once('error', (err) => finish(false, err ? err.message : 'Ошибка UDP'));
    socket.on('message', (msg) => {
      if (!Buffer.isBuffer(msg) || msg.length < 20) return;
      if (msg.readUInt32BE(4) !== 0x2112a442) return;
      if (!msg.subarray(8, 20).equals(txId)) return;
      finish(true);
    });

    try {
      socket.send(packet, port, host, (err) => {
        if (err) finish(false, err.message);
      });
    } catch (err) {
      finish(false, err ? err.message : 'Не удалось отправить STUN-запрос');
    }
  });
}

/** Probe Discord-compatible UDP/STUN voice connectivity across fallback STUN servers. */
async function probeStunUdp({
  servers = DEFAULT_STUN_SERVERS,
  timeoutMs = 2500,
  dgramImpl = dgram,
} = {}) {
  for (const entry of Array.isArray(servers) ? servers : DEFAULT_STUN_SERVERS) {
    const [host, port] = Array.isArray(entry) ? entry : ['stun.cloudflare.com', 3478];
    const res = await probeSingleStunServer(host, port, timeoutMs, dgramImpl);
    if (res.ok) {
      return res;
    }
  }
  return {
    ok: false,
    server: Array.isArray(servers) && servers[0] ? `${servers[0][0]}:${servers[0][1]}` : 'stun.cloudflare.com:3478',
    latencyMs: null,
    error: 'UDP/STUN не отвечает — голос Discord может быть заблокирован',
  };
}

const ENDPOINTS = Object.freeze([
  { id: 'youtube', label: 'youtube.com', url: 'https://www.youtube.com/' },
  {
    id: 'ytimg',
    label: 'i.ytimg.com (доп. проверка YouTube)',
    url: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg',
    auxiliary: true,
  },
  { id: 'googlevideo', label: 'googlevideo.com', url: 'https://redirector.googlevideo.com/' },
  { id: 'discord', label: 'discord.com', url: 'https://discord.com/' },
  { id: 'gateway', label: 'gateway.discord.gg', url: 'https://gateway.discord.gg/' },
  { id: 'telegram', label: 't.me (Telegram)', url: 'https://t.me/', auxiliary: true },
]);

function redactPaths(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/([A-Za-z]:\\Users\\)[^\\/\r\n"]+/gi, '$1***')
    .replace(/(\/Users\/)[^/\r\n"]+/g, '$1***')
    .replace(/(\/home\/)[^/\r\n"]+/g, '$1***');
}

function execAsync(execFileImpl, cmd, args, timeout = 4000) {
  return new Promise((resolve) => {
    try {
      execFileImpl(
        cmd,
        args,
        { windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024 },
        (err, stdout, stderr) => {
        resolve({
          ok: !err,
          code: err && typeof err.code === 'number' ? err.code : err ? 1 : 0,
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
          error: err ? err.message : '',
        });
      });
    } catch (err) {
      resolve({ ok: false, code: 1, stdout: '', stderr: '', error: err.message });
    }
  });
}

async function runHealthCheck({
  platform = process.platform,
  folder = '',
  isElevated = false,
  ownPid = null,
  env = process.env,
  execFileImpl = execFile,
  dgramImpl = dgram,
} = {}) {
  const items = [];
  let conflicts = await scanConflicts({ platform, env, ownPid, execFileImpl });

  // 1. Admin / elevation
  if (platform !== 'win32') {
    items.push({
      id: 'admin',
      title: 'Права администратора',
      status: 'info',
      detail: `Платформа ${platform}: драйвер WinDivert работает только в Windows`,
    });
  } else if (isElevated) {
    items.push({
      id: 'admin',
      title: 'Права администратора',
      status: 'ok',
      detail: 'Процесс запущен с повышенными правами (UAC)',
    });
  } else {
    items.push({
      id: 'admin',
      title: 'Права администратора',
      status: 'warn',
      detail: 'Запущено без прав администратора — требуется для winws/winws2, WinDivert и hosts',
    });
  }

  // 2. Flowseal bundle
  if (!folder || !folder.trim()) {
    items.push({
      id: 'bundle',
      title: 'Пакет стратегий Flowseal',
      status: 'warn',
      detail: 'Папка пакета не выбрана',
    });
  } else {
    try {
      const bundle = openBundle(folder);
      items.push({
        id: 'bundle',
        title: `Пакет Flowseal ${bundle.version}`,
        status: 'ok',
        detail: `${bundle.executable} · найдено стратегий: ${bundle.strategies.length}`,
      });
    } catch (err) {
      items.push({
        id: 'bundle',
        title: 'Пакет стратегий Flowseal',
        status: 'warn',
        detail: redactPaths(err.message),
      });
    }
  }

  // 3. Conflicting DPI/filters, 4. Tunnels/VPN, 5. Proxy, 6. WinDivert, 7. Endpoints
  if (platform !== 'win32') {
    items.push({
      id: 'conflict',
      title: 'Конфликтующие DPI и фильтры',
      status: 'info',
      detail: 'Доступно только в Windows',
    });
    items.push({
      id: 'tunnels',
      title: 'Сетевые туннели и VPN',
      status: 'info',
      detail: 'Доступно только в Windows',
    });
    items.push({
      id: 'proxy',
      title: 'Системный прокси',
      status: 'info',
      detail: 'Доступно только в Windows',
    });
    items.push({
      id: 'windivert',
      title: 'Драйвер WinDivert',
      status: 'info',
      detail: 'Доступно только в Windows',
    });
    items.push({
      id: 'endpoints',
      title: 'Доступность сервисов',
      status: 'info',
      detail: 'Проверка через Windows curl.exe доступна только в Windows',
    });
    items.push({
      id: 'voice_udp',
      title: 'Голос и UDP (STUN)',
      status: 'info',
      detail: 'Проверка голоса Discord по UDP/STUN выполняется в Windows',
    });
  } else {
    const systemRoot = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
    const sys32 = path.join(systemRoot, 'System32');
    const curlPath = path.join(sys32, 'curl.exe');
    const scPath = path.join(sys32, 'sc.exe');

    const dpiParts = [
      ...conflicts.dpiApps.map((a) => `${a.name} (${a.process})`),
      ...conflicts.services.map((s) => `служба ${s}`),
      ...conflicts.trafficFilters.map((f) => `${f.name} (${f.process})`),
    ];
    items.push({
      id: 'conflict',
      title: 'Конфликтующие DPI и фильтры',
      status: dpiParts.length > 0 ? 'warn' : 'ok',
      detail:
        dpiParts.length > 0
          ? `Обнаружены: ${dpiParts.join(', ')}`
          : 'Сторонних DPI-инструментов и фильтров не найдено',
    });

    const tunnelParts = [
      ...conflicts.tunnels.map((t) => `${t.name} (${t.process})`),
      ...conflicts.adapters.map((a) => `адаптер ${a.name} (${a.description})`),
    ];
    items.push({
      id: 'tunnels',
      title: 'Сетевые туннели и VPN',
      status: tunnelParts.length > 0 ? 'warn' : 'ok',
      detail:
        tunnelParts.length > 0
          ? `Активны: ${tunnelParts.join(', ')} — могут перехватывать трафик мимо Zapret`
          : 'Активных VPN и TUN-туннелей (Happ и др.) не найдено',
    });

    items.push({
      id: 'proxy',
      title: 'Системный прокси',
      status: conflicts.proxy.enabled ? 'warn' : 'ok',
      detail: conflicts.proxy.enabled
        ? `Включён системный прокси${
            conflicts.proxy.server ? ` (${conflicts.proxy.server})` : ''
          } — может конфликтовать с обходом`
        : 'Системный прокси выключен',
    });

    const sc = await execAsync(execFileImpl, scPath, ['query', 'WinDivert'], 3000);
    if (!sc.ok) {
      items.push({
        id: 'windivert',
        title: 'Драйвер WinDivert',
        status: 'info',
        detail: 'Служба WinDivert не зарегистрирована (загрузится при запуске winws2)',
      });
    } else if (/RUNNING/i.test(sc.stdout)) {
      items.push({
        id: 'windivert',
        title: 'Драйвер WinDivert',
        status: 'ok',
        detail: 'Служба WinDivert активна (RUNNING)',
      });
    } else {
      items.push({
        id: 'windivert',
        title: 'Драйвер WinDivert',
        status: 'info',
        detail: 'Служба WinDivert установлена и остановлена',
      });
    }

    const epResults = await Promise.all(
      ENDPOINTS.map(async (ep) => {
        const started = Date.now();
        const res = await execAsync(
          execFileImpl,
          curlPath,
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
            '--output',
            'NUL',
            '--write-out',
            '%{http_code}',
            ep.url,
          ],
          5000
        );
        const ms = Date.now() - started;
        const code = parseInt(res.stdout.trim(), 10) || 0;
        const passed = res.ok && code >= 200 && code < 500;
        return {
          label: ep.label,
          auxiliary: Boolean(ep.auxiliary),
          passed,
          detail: passed ? `${ep.label} (HTTP ${code}, ${ms} мс)` : `${ep.label} (недоступен)`,
        };
      })
    );
    const allOk = epResults.filter((r) => !r.auxiliary).every((r) => r.passed);
    items.push({
      id: 'endpoints',
      title: 'Доступность сервисов',
      status: allOk ? 'ok' : 'warn',
      detail: epResults.map((r) => r.detail).join(' · '),
    });

    const stunRes = await probeStunUdp({ dgramImpl });
    items.push({
      id: 'voice_udp',
      title: 'Голос и UDP (STUN)',
      status: stunRes.ok ? 'ok' : 'warn',
      detail: stunRes.ok
        ? `STUN UDP открыт (${stunRes.server}, ${stunRes.latencyMs} мс)`
        : stunRes.error,
    });
  }

  return {
    checkedAt: new Date().toISOString(),
    conflicts,
    items,
  };
}

/** Kill lingering winws processes, reset WinDivert driver service, and flush DNS cache. */
async function resetWinDivertAndNetwork({
  platform = process.platform,
  env = process.env,
  execFileImpl = execFile,
} = {}) {
  if (platform !== 'win32') {
    return {
      ok: false,
      error: 'Аварийный сброс WinDivert и DNS поддерживается только в Windows.',
    };
  }
  const sysRoot = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
  const sys32 = path.win32.join(sysRoot, 'System32');
  const taskkillPath = path.win32.join(sys32, 'taskkill.exe');
  const scPath = path.win32.join(sys32, 'sc.exe');
  const ipconfigPath = path.win32.join(sys32, 'ipconfig.exe');

  const commands = [
    { name: 'taskkill winws2', cmd: taskkillPath, args: ['/F', '/IM', 'winws2.exe'] },
    { name: 'taskkill winws', cmd: taskkillPath, args: ['/F', '/IM', 'winws.exe'] },
    { name: 'sc stop WinDivert', cmd: scPath, args: ['stop', 'WinDivert'] },
    { name: 'sc delete WinDivert', cmd: scPath, args: ['delete', 'WinDivert'] },
    { name: 'sc stop WinDivert14', cmd: scPath, args: ['stop', 'WinDivert14'] },
    { name: 'sc delete WinDivert14', cmd: scPath, args: ['delete', 'WinDivert14'] },
    { name: 'ipconfig /flushdns', cmd: ipconfigPath, args: ['/flushdns'] },
  ];

  const steps = [];
  for (const item of commands) {
    const res = await execAsync(execFileImpl, item.cmd, item.args, 4500);
    steps.push({ name: item.name, ok: res.ok });
  }

  const dnsOk = steps[steps.length - 1]?.ok;
  return {
    ok: true,
    steps,
    summary: dnsOk
      ? 'Процессы winws остановлены, службы WinDivert сброшены и кэш DNS очищен.'
      : 'Процессы winws и службы WinDivert сброшены (DNS flush вернул предупреждение).',
  };
}

/** Kill Discord desktop app and clear its Chromium/RTC cache folders to unblock stuck RTC routes. */
async function clearDiscordCache({
  platform = process.platform,
  env = process.env,
  execFileImpl = execFile,
  fsImpl = fs,
} = {}) {
  if (platform !== 'win32') {
    return {
      ok: false,
      clearedDirs: [],
      error: 'Очистка кэша Discord поддерживается только в Windows.',
    };
  }
  const sysRoot = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
  const taskkillPath = path.win32.join(sysRoot, 'System32', 'taskkill.exe');
  await execAsync(execFileImpl, taskkillPath, ['/F', '/IM', 'Discord.exe'], 4000);
  await execAsync(execFileImpl, taskkillPath, ['/F', '/IM', 'DiscordPTB.exe'], 3000);
  await execAsync(execFileImpl, taskkillPath, ['/F', '/IM', 'DiscordCanary.exe'], 3000);

  const appData = env.APPDATA || env.AppData || '';
  if (!appData) {
    return {
      ok: false,
      clearedDirs: [],
      error: 'Не найдена папка %APPDATA% для очистки кэша Discord.',
    };
  }

  const pathApi = platform === 'win32' && !String(appData).startsWith('/') ? path.win32 : path;
  const cacheTargets = ['Cache', 'Code Cache', 'GPUCache', 'Network'];
  const variants = ['discord', 'discordptb', 'discordcanary'];
  const clearedDirs = [];
  for (const variant of variants) {
    const baseDir = pathApi.join(appData, variant);
    if (!fsImpl.existsSync(baseDir)) continue;
    for (const sub of cacheTargets) {
      const target = pathApi.join(baseDir, sub);
      if (!fsImpl.existsSync(target)) continue;
      try {
        fsImpl.rmSync(target, { recursive: true, force: true });
        clearedDirs.push(target);
      } catch {
        // skip locked entry
      }
    }
  }

  return {
    ok: true,
    clearedDirs,
    summary:
      clearedDirs.length > 0
        ? `Discord закрыт, очищены папки кэша (${clearedDirs.length}). Откройте Discord заново.`
        : 'Discord остановлен, кэш уже пуст или не найден.',
  };
}

function formatDiagnosticReport({
  platform = process.platform,
  osRelease = os.release(),
  appVersion = '1.4.0',
  flowsealVersion = '2.0.0',
  config = {},
  snapshot = {},
  health = null,
  conflicts = null,
  logs = [],
} = {}) {
  const lines = [
    '=== Wakizashi · Диагностический отчёт ===',
    `Дата: ${new Date().toISOString()}`,
    `Приложение: v${appVersion} (Flowseal ${flowsealVersion})`,
    `Система: ${platform} (${osRelease})`,
    `Профиль: ${config.profile || 'all'} · Режим подбора: ${config.autotestMode || 'fast'} · YouTube WS: ${config.youtubeWsMode || 'ws-disorder'}`,
    `Статус: ${snapshot.status || 'off'} (${snapshot.executable || '—'}) · Стратегия: ${snapshot.strategy || config.manual || '—'}`,
    `Папка Flowseal: ${config.folder ? redactPaths(config.folder) : 'не задана'}`,
    '',
  ];

  const cData = conflicts || health?.conflicts || null;
  if (cData && cData.hasConflicts && cData.summary) {
    lines.push('--- Конфликты и туннели ---');
    lines.push(redactPaths(cData.summary));
    lines.push('');
  }

  if (health && Array.isArray(health.items) && health.items.length > 0) {
    lines.push('--- Проверка окружения ---');
    for (const item of health.items) {
      lines.push(`[${String(item.status || 'info').toUpperCase()}] ${item.title}: ${redactPaths(item.detail)}`);
    }
    lines.push('');
  }

  const trials = Array.isArray(snapshot.trials) ? snapshot.trials : [];
  if (trials.length > 0) {
    lines.push('--- Результаты подбора ---');
    for (const t of trials) {
      const checksStr = (t.checks || [])
        .map((c) => `${c.label}=${c.passes}/2(${c.latencyMs ?? '—'}ms)`)
        .join(', ');
      lines.push(`${t.strategy}: ${checksStr}`);
    }
    lines.push('');
  }

  const recentLogs = (Array.isArray(logs) ? logs : []).slice(-40);
  if (recentLogs.length > 0) {
    lines.push('--- Журнал (последние события) ---');
    for (const entry of recentLogs) {
      lines.push(`${entry.time || ''} ${redactPaths(entry.message || '')}`.trim());
    }
  }

  return redactPaths(lines.join('\n'));
}

module.exports = {
  ENDPOINTS,
  redactPaths,
  probeStunUdp,
  resetWinDivertAndNetwork,
  clearDiscordCache,
  runHealthCheck,
  formatDiagnosticReport,
};
