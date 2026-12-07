'use strict';

const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { openBundle } = require('./engine.cjs');
const { scanConflicts } = require('./conflicts.cjs');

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
            '--proxy',
            '',
            '--proto',
            '=https',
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
  }

  return {
    checkedAt: new Date().toISOString(),
    conflicts,
    items,
  };
}

function formatDiagnosticReport({
  platform = process.platform,
  osRelease = os.release(),
  appVersion = '1.0.1',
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
  runHealthCheck,
  formatDiagnosticReport,
};
