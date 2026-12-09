'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const {
  openBundle,
  readUserLists,
  writeUserLists,
  ensureBundleRuntimeFiles,
} = require('./engine.cjs');
const { listInstalledReleases } = require('./downloader.cjs');
const { scanConflicts } = require('./conflicts.cjs');
const {
  INCLUDE_DOMAIN_PRESETS,
  STARTER_RF_PRESET_IDS,
  applyManyPresets,
} = require('./domain-presets.cjs');
const {
  DNS_PRESETS,
  hasLegacyDeadDns,
  getSystemDnsStatus,
  probeAllDnsPresets,
  applySystemDns,
} = require('./dns-presets.cjs');
const {
  probeYtimgIps,
  getYtimgHostsStatus,
  applyYtimgHostsFix,
} = require('./ytimg-fix.cjs');
const {
  getAiHostsStatus,
  applyAiHostsFix,
} = require('./ai-unblock.cjs');
const { probeTelegramWs } = require('./tg-ws-proxy.cjs');

const INSTALLER_PRIORITY_STRATEGIES = [
  'general.bat',
  'general (ALT).bat',
  'general (ALT2).bat',
  'general (ALT3).bat',
  'general (ALT4).bat',
  'general (ALT6).bat',
  'general (EXP).bat',
];

function checkAborted(signal) {
  if (signal && signal.aborted) {
    const err = new Error('Операция отменена.');
    err.isCancelled = true;
    throw err;
  }
}

function sleep(ms, signal) {
  checkAborted(signal);
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      const err = new Error('Операция отменена.');
      err.isCancelled = true;
      reject(err);
    };
    const cleanup = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

function execAsync(execFileImpl, cmd, args, timeoutMs = 4500, env = process.env) {
  return new Promise((resolve) => {
    try {
      execFileImpl(
        cmd,
        args,
        { windowsHide: true, timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, env },
        (err, stdout, stderr) => {
          resolve({
            ok: !err,
            code: err ? err.code ?? 1 : 0,
            stdout: String(stdout || ''),
            stderr: String(stderr || ''),
            error: err ? err.message : '',
          });
        }
      );
    } catch (err) {
      resolve({
        ok: false,
        code: 1,
        stdout: '',
        stderr: '',
        error: err ? err.message : String(err),
      });
    }
  });
}

function getWinSys32(env = process.env) {
  const sysRoot = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
  return path.win32.join(sysRoot, 'System32');
}

/**
 * Probe an HTTPS URL using system curl with --noproxy *.
 * Never uses empty-string --proxy '' so Windows curl.exe parses options cleanly.
 */
async function probeCurlUrl(
  url,
  {
    fetchBody = false,
    timeoutMs = 5000,
    platform = process.platform,
    env = process.env,
    execFileImpl = execFile,
  } = {}
) {
  const sys32 = getWinSys32(env);
  const curlCmd = platform === 'win32' ? path.win32.join(sys32, 'curl.exe') : 'curl';
  const nullSink = platform === 'win32' ? 'NUL' : '/dev/null';
  const args = [
    '--disable',
    '--silent',
    '--noproxy',
    '*',
    '--connect-timeout',
    '3',
    '--max-time',
    '4',
  ];
  if (fetchBody) {
    args.push('--max-filesize', '4096', '--write-out', '\n__WAK_CODE:%{http_code}');
  } else {
    args.push('--head', '--output', nullSink, '--write-out', '%{http_code}');
  }
  args.push(url);

  const started = Date.now();
  const res = await execAsync(execFileImpl, curlCmd, args, timeoutMs, env);
  const latencyMs = Date.now() - started;

  if (fetchBody) {
    const marker = '\n__WAK_CODE:';
    const idx = res.stdout.lastIndexOf(marker);
    const body = idx >= 0 ? res.stdout.slice(0, idx) : res.stdout;
    const rawCode = idx >= 0 ? res.stdout.slice(idx + marker.length).trim() : '';
    const code = parseInt(rawCode, 10) || 0;
    const ok = res.ok && code >= 200 && code < 500;
    return { ok, code, body, latencyMs };
  }

  const code = parseInt(res.stdout.trim(), 10) || 0;
  const ok = res.ok && code >= 200 && code < 500;
  return { ok, code, body: '', latencyMs };
}

async function killChildCleanly(child, { platform, env, execFileImpl }) {
  if (!child) return;
  try {
    if (platform === 'win32' && child.pid) {
      const taskkillPath = path.win32.join(getWinSys32(env), 'taskkill.exe');
      await execAsync(execFileImpl, taskkillPath, ['/PID', String(child.pid), '/T', '/F'], 3500, env);
    }
  } catch {
    // ignore taskkill failure; fallback to direct kill below
  }
  try {
    if (typeof child.kill === 'function') {
      child.kill();
    }
  } catch {
    // ignore
  }
}

function buildStarterDomainText(existingInclude) {
  const starterArrays = INCLUDE_DOMAIN_PRESETS.filter((p) =>
    STARTER_RF_PRESET_IDS.includes(p.id)
  ).map((p) => p.domains);
  return applyManyPresets(existingInclude || '', starterArrays);
}

function scoreTrial(trial) {
  if (!trial || !Array.isArray(trial.checks) || trial.checks.length === 0) {
    return { passedCount: 0, totalPasses: 0, totalLatency: Number.MAX_SAFE_INTEGER };
  }
  let passedCount = 0;
  let totalPasses = 0;
  let totalLatency = 0;
  for (const c of trial.checks) {
    const passes = Number(c.passes) || 0;
    totalPasses += passes;
    if (passes >= 2) passedCount += 1;
    totalLatency += typeof c.latencyMs === 'number' ? c.latencyMs : 60000;
  }
  return { passedCount, totalPasses, totalLatency };
}

function pickTopFallbacks(trials, winner, limit = 3) {
  if (!Array.isArray(trials)) return [];
  return trials
    .filter((t) => t && t.strategy && t.strategy !== winner)
    .map((t) => ({ strategy: t.strategy, ...scoreTrial(t) }))
    .filter((x) => x.totalPasses > 0)
    .sort((a, b) => {
      if (b.passedCount !== a.passedCount) return b.passedCount - a.passedCount;
      if (b.totalPasses !== a.totalPasses) return b.totalPasses - a.totalPasses;
      return a.totalLatency - b.totalLatency;
    })
    .slice(0, limit)
    .map((x) => x.strategy);
}

function pickInstallerCandidates(strategies) {
  if (!Array.isArray(strategies) || strategies.length === 0) return [];
  const chosen = [];
  for (const name of INSTALLER_PRIORITY_STRATEGIES) {
    if (strategies.includes(name) && !chosen.includes(name)) {
      chosen.push(name);
    }
  }
  for (const name of strategies) {
    if (chosen.length >= 4) break;
    if (!chosen.includes(name)) chosen.push(name);
  }
  return chosen.slice(0, 4);
}

/**
 * Run automated 6-step diagnostics & repair pipeline for both the main desktop app
 * ('app' mode) and the custom Sakura installer ('installer' mode).
 */
async function runAutoFix({
  mode = 'app',
  folder = '',
  profile = 'all',
  game = '',
  userDataDir = '',
  tgProxyPort = 1443,
  isElevated = false,
  platform = process.platform,
  env = process.env,
  populateStarterDomains = false,
  enableAiDnsFix = true,
  engine = null,
  store = null,
  signal = null,
  onProgress = null,
  fsImpl = fs,
  execFileImpl = execFile,
  spawnImpl = spawn,
  scanConflictsImpl = scanConflicts,
  probeUrlImpl = null,
  probeYtimgIpsImpl = probeYtimgIps,
  getYtimgHostsStatusImpl = getYtimgHostsStatus,
  applyYtimgHostsFixImpl = applyYtimgHostsFix,
  getSystemDnsStatusImpl = getSystemDnsStatus,
  probeAllDnsPresetsImpl = probeAllDnsPresets,
  applySystemDnsImpl = applySystemDns,
  getAiHostsStatusImpl = getAiHostsStatus,
  applyAiHostsFixImpl = applyAiHostsFix,
  probeTelegramWsImpl = probeTelegramWs,
  listInstalledReleasesImpl = listInstalledReleases,
} = {}) {
  const probeUrl =
    probeUrlImpl ||
    ((url, opts = {}) =>
      probeCurlUrl(url, { platform, env, execFileImpl, ...opts }));

  const totalSteps = 6;
  const steps = [];
  let fixedCount = 0;
  let warnCount = 0;

  const reportProgress = (stepIndex, stepId, message) => {
    if (typeof onProgress === 'function') {
      try {
        onProgress({ stepIndex, totalSteps, stepId, message });
      } catch {
        // never break autofix on progress listener error
      }
    }
  };

  const pushStep = (id, title, status, detail) => {
    if (status === 'fixed') fixedCount += 1;
    if (status === 'warn') warnCount += 1;
    steps.push({ id, title, status, detail });
  };

  const sys32 = getWinSys32(env);
  const scPath = path.win32.join(sys32, 'sc.exe');
  const ipconfigPath = path.win32.join(sys32, 'ipconfig.exe');

  // ── Step 1: WinDivert cleanup, conflicts & DNS cache ──
  checkAborted(signal);
  reportProgress(0, 'network_clean', 'Проверка WinDivert, конфликтов и очистка кэша DNS…');
  let conflicts = {
    supported: platform === 'win32',
    dpiApps: [],
    services: [],
    trafficFilters: [],
    tunnels: [],
    adapters: [],
    proxy: { enabled: false, server: '' },
  };
  try {
    conflicts = await scanConflictsImpl({ platform, env, execFileImpl });
  } catch {
    // continue with empty conflicts
  }

  let cleanedWinDivert = false;
  let flushedDns = false;
  if (platform === 'win32' && isElevated) {
    const netshPath = path.win32.join(sys32, 'netsh.exe');
    await execAsync(
      execFileImpl,
      netshPath,
      ['interface', 'tcp', 'set', 'global', 'timestamps=enabled'],
      3000,
      env
    );
    const flushRes = await execAsync(execFileImpl, ipconfigPath, ['/flushdns'], 4000, env);
    flushedDns = flushRes.ok;

    const engineOff =
      mode === 'installer' || !engine || engine.getSnapshot().status === 'off';
    if (engineOff && (conflicts.dpiApps || []).length === 0) {
      const q = await execAsync(execFileImpl, scPath, ['query', 'WinDivert'], 3000, env);
      if (q.ok && /STOPPED|STOP_PENDING|PAUSED/i.test(q.stdout)) {
        await execAsync(execFileImpl, scPath, ['stop', 'WinDivert'], 3500, env);
        await execAsync(execFileImpl, scPath, ['delete', 'WinDivert'], 3500, env);
        cleanedWinDivert = true;
      }
    }
  }

  const foreignDpi = [
    ...(conflicts.dpiApps || []).map((a) => a.name),
    ...(conflicts.trafficFilters || []).map((f) => f.name),
  ];
  if (foreignDpi.length > 0) {
    pushStep(
      'network_clean',
      'Драйвер и сетевые конфликты',
      'warn',
      `Обнаружены сторонние DPI/фильтры: ${foreignDpi.join(', ')} — отключите их перед запуском Wakizashi`
    );
  } else if (conflicts.proxy && conflicts.proxy.enabled) {
    pushStep(
      'network_clean',
      'Драйвер и системный прокси',
      'warn',
      `Включён системный прокси (${conflicts.proxy.server || 'активен'}) — при проблемах с обходом отключите его в параметрах Windows`
    );
  } else if (cleanedWinDivert) {
    pushStep(
      'network_clean',
      'Драйвер WinDivert и DNS-кэш',
      'fixed',
      'Удалена зависшая служба WinDivert и очищен кэш DNS'
    );
  } else {
    pushStep(
      'network_clean',
      'Драйвер и кэш DNS',
      'ok',
      flushedDns
        ? 'Конфликтующих DPI нет · кэш DNS очищен'
        : 'Сторонних DPI-инструментов и фильтров не найдено'
    );
  }

  // ── Step 2: Flowseal bundle & starter RF domains ──
  checkAborted(signal);
  reportProgress(1, 'bundle', 'Проверка пакета Flowseal и базовых доменов РФ…');
  let activeFolder = typeof folder === 'string' ? folder.trim() : '';
  let activeBundle = null;
  let bundleAutoActivated = false;

  if (activeFolder) {
    try {
      activeBundle = openBundle(activeFolder);
    } catch {
      activeBundle = null;
    }
  }

  if (!activeBundle && userDataDir) {
    try {
      const releases = listInstalledReleasesImpl(userDataDir) || [];
      for (const rel of releases) {
        if (!rel || !rel.installed || !rel.path) continue;
        try {
          const b = openBundle(rel.path);
          activeBundle = b;
          activeFolder = b.root;
          bundleAutoActivated = true;
          if (store && typeof store.save === 'function') {
            store.save({ folder: activeFolder });
          }
          break;
        } catch {
          // try next installed release
        }
      }
    } catch {
      // ignore catalog lookup error
    }
  }

  let domainsUpdated = false;
  let pathMigrated = false;
  if (activeBundle && platform === 'win32' && isElevated && /[^\x00-\x7f]/.test(activeBundle.root)) {
    try {
      const targetRoot = path.win32.join(
        env.ProgramData || 'C:\\ProgramData',
        'Wakizashi',
        path.win32.basename(activeBundle.root)
      );
      fsImpl.mkdirSync(path.win32.dirname(targetRoot), { recursive: true });
      fsImpl.cpSync(activeBundle.root, targetRoot, { recursive: true, force: true });
      const migrated = openBundle(targetRoot);
      activeBundle = migrated;
      activeFolder = migrated.root;
      pathMigrated = true;
      if (store && typeof store.save === 'function') {
        store.save({ folder: activeFolder });
      }
    } catch {
      // keep existing bundle if ProgramData is unavailable
    }
  }
  if (activeBundle) {
    try {
      ensureBundleRuntimeFiles(activeBundle.root);
    } catch {
      // non-fatal
    }
    try {
      const currentLists = readUserLists(activeBundle.root);
      const isIncludeEmpty = !String(currentLists.include || '').trim();
      if (populateStarterDomains || isIncludeEmpty) {
        const nextInclude = buildStarterDomainText(currentLists.include);
        if (nextInclude && nextInclude !== currentLists.include) {
          const saved = writeUserLists(activeBundle.root, {
            include: nextInclude,
            exclude: currentLists.exclude || '',
          });
          if (saved && saved.ok) {
            domainsUpdated = true;
          }
        }
      }
    } catch {
      // non-fatal if read-only
    }
  }

  if (!activeBundle) {
    pushStep(
      'bundle',
      'Пакет Flowseal и домены РФ',
      'warn',
      'Пакет Flowseal не найден — откройте Настройки и скачайте Flowseal 2.0.0'
    );
  } else if (bundleAutoActivated || domainsUpdated || pathMigrated) {
    const parts = [];
    if (bundleAutoActivated) parts.push(`активирован Flowseal ${activeBundle.version}`);
    if (pathMigrated) parts.push(`перенесён из кириллицы в ${activeBundle.root}`);
    if (domainsUpdated) parts.push('обновлён стартовый набор доменов (Telegram, соцсети, игры)');
    pushStep('bundle', 'Пакет Flowseal и домены РФ', 'fixed', parts.join(' · '));
  } else {
    pushStep(
      'bundle',
      'Пакет Flowseal и домены РФ',
      'ok',
      `Flowseal ${activeBundle.version} · стратегий: ${activeBundle.strategies.length}`
    );
  }

  // ── Step 3: YouTube & Discord DPI bypass ──
  checkAborted(signal);
  reportProgress(2, 'bypass', 'Проверка доступности YouTube и Discord…');
  const [ytInitial, dcInitial] = await Promise.all([
    probeUrl('https://www.youtube.com/'),
    probeUrl('https://discord.com/'),
  ]);
  const initialBothOk = ytInitial.ok && dcInitial.ok;

  let recommendedStrategy = null;
  if (initialBothOk) {
    const snap = engine && typeof engine.getSnapshot === 'function' ? engine.getSnapshot() : null;
    recommendedStrategy = snap?.activeStrategy || snap?.suggested || null;
    pushStep(
      'bypass',
      'Обход YouTube и Discord',
      'ok',
      `YouTube (HTTP ${ytInitial.code}) и Discord (HTTP ${dcInitial.code}) доступны`
    );
  } else if (platform !== 'win32') {
    pushStep(
      'bypass',
      'Обход YouTube и Discord',
      'info',
      'Подбор стратегии winws2 выполняется только в Windows'
    );
  } else if (!isElevated) {
    pushStep(
      'bypass',
      'Обход YouTube и Discord',
      'warn',
      'Сайты недоступны — запустите Wakizashi от имени администратора для автоподбора обхода'
    );
  } else if (!activeBundle) {
    pushStep(
      'bypass',
      'Обход YouTube и Discord',
      'warn',
      'Сайты недоступны — сначала установите пакет Flowseal'
    );
  } else if (mode === 'app' && engine) {
    let fixedInApp = false;
    const currentSnap = engine.getSnapshot();
    if (currentSnap.status === 'active' && typeof engine.restartActive === 'function') {
      await engine.restartActive({ reason: 'manual', flushDns: true }).catch(() => {});
      const [ytAfterRestart, dcAfterRestart] = await Promise.all([
        probeUrl('https://www.youtube.com/'),
        probeUrl('https://discord.com/'),
      ]);
      if (ytAfterRestart.ok && dcAfterRestart.ok) {
        fixedInApp = true;
        recommendedStrategy = engine.getSnapshot().activeStrategy;
        pushStep(
          'bypass',
          'Обход YouTube и Discord',
          'fixed',
          `Обход перезапущен (${recommendedStrategy}), доступ восстановлен`
        );
      }
    }

    if (!fixedInApp && typeof engine.autotest === 'function') {
      reportProgress(2, 'bypass', 'Запуск быстрого автоподбора рабочей стратегии…');
      await engine
        .autotest({
          folder: activeBundle.root,
          profile: profile || 'all',
          game: game || '',
          autotestMode: 'fast',
        })
        .catch(() => {});

      const testedSnap = engine.getSnapshot();
      const sorted = Array.isArray(testedSnap.trials)
        ? testedSnap.trials
            .map((t) => ({ trial: t, ...scoreTrial(t) }))
            .filter((x) => x.totalPasses > 0)
            .sort((a, b) => {
              if (b.passedCount !== a.passedCount) return b.passedCount - a.passedCount;
              if (b.totalPasses !== a.totalPasses) return b.totalPasses - a.totalPasses;
              return a.totalLatency - b.totalLatency;
            })
        : [];
      const winner = testedSnap.suggested || sorted[0]?.trial?.strategy || null;

      if (winner) {
        const fallbacks = pickTopFallbacks(testedSnap.trials, winner, 3);
        if (store && typeof store.save === 'function') {
          store.save({ manual: winner, fallbackStrategies: fallbacks });
        }
        try {
          await engine.start({
            folder: activeBundle.root,
            profile: profile || 'all',
            game: game || '',
            strategy: winner,
            autoRestart: true,
            netWatchdog: true,
            autoFallback: true,
            fallbackStrategies: fallbacks,
          });
          recommendedStrategy = winner;
          fixedInApp = true;
          pushStep(
            'bypass',
            'Обход YouTube и Discord',
            'fixed',
            `Подобрана и запущена стратегия ${winner}${
              fallbacks.length ? ` (резерв: ${fallbacks.length})` : ''
            }`
          );
        } catch (err) {
          pushStep(
            'bypass',
            'Обход YouTube и Discord',
            'warn',
            `Найдена ${winner}, но запуск не удался: ${err ? err.message : String(err)}`
          );
        }
      } else {
        pushStep(
          'bypass',
          'Обход YouTube и Discord',
          'warn',
          'Быстрый подбор не нашёл универсальную стратегию — запустите полный автоподбор на Главной'
        );
      }
    }
  } else {
    // Installer mode: fast headless strategy trial, then stop child before finishing setup
    reportProgress(2, 'bypass', 'Проверка лучших стратегий Zapret (до 4 вариантов)…');
    const candidates = pickInstallerCandidates(activeBundle.strategies);
    const trialResults = [];

    for (const strategyName of candidates) {
      checkAborted(signal);
      let child = null;
      try {
        const args = activeBundle.args(strategyName, 'all', null, { discordVoiceBoost: true });
        const exePath = path.join(activeBundle.binDir, activeBundle.executable);
        const childEnv = { ...env };
        delete childEnv.EXEDIR;

        child = spawnImpl(exePath, args, {
          cwd: activeBundle.binDir,
          env: childEnv,
          windowsHide: true,
          stdio: 'ignore',
        });

        let exitedEarly = false;
        child.once('exit', () => {
          exitedEarly = true;
        });

        await sleep(750, signal);
        if (exitedEarly) {
          continue;
        }

        const [ytRes, dcRes] = await Promise.all([
          probeUrl('https://www.youtube.com/'),
          probeUrl('https://discord.com/'),
        ]);

        const passesYt = ytRes.ok ? 2 : 0;
        const passesDc = dcRes.ok ? 2 : 0;
        const trial = {
          strategy: strategyName,
          checks: [
            { label: 'YouTube · HTTPS', passes: passesYt, latencyMs: ytRes.ok ? ytRes.latencyMs : null },
            { label: 'Discord · HTTPS', passes: passesDc, latencyMs: dcRes.ok ? dcRes.latencyMs : null },
          ],
        };
        trialResults.push(trial);

        if (ytRes.ok && dcRes.ok) {
          break;
        }
      } catch (err) {
        if (err && err.isCancelled) throw err;
      } finally {
        await killChildCleanly(child, { platform, env, execFileImpl });
      }
    }

    if (platform === 'win32' && isElevated) {
      await execAsync(execFileImpl, scPath, ['stop', 'WinDivert'], 3000, env);
      await execAsync(execFileImpl, scPath, ['delete', 'WinDivert'], 3000, env);
    }

    const sorted = trialResults
      .map((t) => ({ trial: t, ...scoreTrial(t) }))
      .filter((x) => x.totalPasses > 0)
      .sort((a, b) => {
        if (b.passedCount !== a.passedCount) return b.passedCount - a.passedCount;
        if (b.totalPasses !== a.totalPasses) return b.totalPasses - a.totalPasses;
        return a.totalLatency - b.totalLatency;
      });

    const winner = sorted[0]?.trial?.strategy || null;
    if (winner) {
      recommendedStrategy = winner;
      const fallbacks = pickTopFallbacks(trialResults, winner, 3);
      if (store && typeof store.save === 'function') {
        store.save({ manual: winner, fallbackStrategies: fallbacks });
      }
      pushStep(
        'bypass',
        'Обход YouTube и Discord',
        'fixed',
        `Выбрана рабочая стратегия для первого запуска: ${winner}`
      );
    } else {
      pushStep(
        'bypass',
        'Обход YouTube и Discord',
        'warn',
        'После установки запустите полный автоподбор стратегий на Главной'
      );
    }
  }

  // ── Step 4: YouTube previews (i.ytimg.com) & hosts fix ──
  checkAborted(signal);
  reportProgress(3, 'ytimg', 'Проверка загрузки превью YouTube (i.ytimg.com)…');
  let appliedYtimgIp = null;
  let ytimgHostsStatus = null;
  try {
    ytimgHostsStatus = getYtimgHostsStatusImpl({ platform, env });
  } catch {
    ytimgHostsStatus = null;
  }

  const ytimgCheck = await probeUrl('https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg');
  if (ytimgCheck.ok) {
    pushStep(
      'ytimg',
      'Превью YouTube (i.ytimg.com)',
      'ok',
      ytimgHostsStatus && ytimgHostsStatus.active
        ? `Работает через hosts (${ytimgHostsStatus.ip}, HTTP ${ytimgCheck.code})`
        : `Превью загружаются (HTTP ${ytimgCheck.code}, ${ytimgCheck.latencyMs} мс)`
    );
  } else {
    const scan = await probeYtimgIpsImpl({ platform, env, execFileImpl }).catch(() => ({
      recommendedIp: null,
    }));
    if (scan && scan.recommendedIp) {
      if (platform === 'win32' && isElevated) {
        const applied = await applyYtimgHostsFixImpl({
          ip: scan.recommendedIp,
          platform,
          env,
          execFileImpl,
        });
        if (applied && applied.ok) {
          appliedYtimgIp = applied.ip;
          if (applied.status) ytimgHostsStatus = applied.status;
          pushStep(
            'ytimg',
            'Превью YouTube (i.ytimg.com)',
            'fixed',
            `Прописан рабочий IP ${applied.ip} в системный hosts`
          );
        } else {
          pushStep(
            'ytimg',
            'Превью YouTube (i.ytimg.com)',
            'warn',
            (applied && applied.error) || 'Не удалось обновить файл hosts'
          );
        }
      } else {
        pushStep(
          'ytimg',
          'Превью YouTube (i.ytimg.com)',
          'warn',
          `Найден рабочий IP ${scan.recommendedIp}, но нужны права администратора для записи в hosts`
        );
      }
    } else {
      pushStep(
        'ytimg',
        'Превью YouTube (i.ytimg.com)',
        'warn',
        'Ни один CDN-адрес i.ytimg.com не ответил — повторите после запуска обхода'
      );
    }
  }

  // ── Step 5: AI & Geo-unblock (Malw DNS + Hosts гео-шлюз) ──
  checkAborted(signal);
  reportProgress(4, 'ai_dns', 'Проверка маршрута до нейросетей (ChatGPT / Claude / Gemini)…');
  let appliedDnsPresetId = null;
  let dnsStatus = null;
  let aiHostsStatus = null;
  try {
    dnsStatus = await getSystemDnsStatusImpl({ platform, env, execFileImpl });
  } catch {
    dnsStatus = { supported: false, adapters: [], activePresetId: 'auto', activeServers: [] };
  }
  try {
    aiHostsStatus = getAiHostsStatusImpl({ platform, env });
  } catch {
    aiHostsStatus = { ok: false, present: false, gatewayIp: null, aiCount: 0, telegramCount: 0 };
  }

  const activeServers = Array.isArray(dnsStatus?.activeServers) ? dnsStatus.activeServers : [];
  const hasDeadLegacyDns = hasLegacyDeadDns(activeServers);
  const hasWorkingAiDns =
    dnsStatus &&
    (dnsStatus.activePresetId === 'malw-dns' || dnsStatus.activePresetId === 'comss-dns');

  if (hasWorkingAiDns && aiHostsStatus && aiHostsStatus.present) {
    const label = dnsStatus.activePresetId === 'malw-dns' ? 'Malw AI DNS' : 'Comss.one DNS';
    pushStep(
      'ai_dns',
      'Доступ к нейросетям и Telegram hosts',
      'ok',
      `Активен ${label} (${activeServers.join(', ')}) и hosts гео-шлюз (${aiHostsStatus.gatewayIp || 'OK'})`
    );
  } else if (platform !== 'win32') {
    pushStep(
      'ai_dns',
      'Доступ к нейросетям и Telegram hosts',
      'info',
      'Настройка Smart DNS и системного hosts поддерживается только в Windows'
    );
  } else {
    const trace = await probeUrl('https://chatgpt.com/cdn-cgi/trace', {
      fetchBody: true,
      timeoutMs: 5000,
    });
    const isGeoRestricted =
      hasDeadLegacyDns ||
      !trace.ok ||
      /\bloc=(RU|BY)\b/i.test(String(trace.body || ''));

    if (!isGeoRestricted && hasWorkingAiDns) {
      pushStep(
        'ai_dns',
        'Доступ к нейросетям и Telegram hosts',
        'ok',
        'Маршрут до ChatGPT, Claude и Gemini доступен'
      );
    } else if (!enableAiDnsFix || !isElevated) {
      pushStep(
        'ai_dns',
        'Доступ к нейросетям и Telegram hosts',
        'warn',
        hasDeadLegacyDns
          ? 'Обнаружен устаревший Xbox DNS (не работает в РФ) — замените его на Malw AI DNS во вкладке «Профили»'
          : 'Обнаружен регион RU/BY — включите Malw AI DNS (164.5.224.81) и hosts гео-шлюз в «Профилях» с правами администратора'
      );
    } else if (
      !hasDeadLegacyDns &&
      dnsStatus.activePresetId &&
      dnsStatus.activePresetId !== 'auto' &&
      !hasWorkingAiDns
    ) {
      const hostsRes = await applyAiHostsFixImpl({
        includeAi: true,
        includeTelegram: true,
        includeDiscord: true,
        platform,
        env,
        execFileImpl,
      }).catch(() => ({ ok: false }));
      if (hostsRes && hostsRes.ok && hostsRes.gatewayIp) {
        if (hostsRes.status) aiHostsStatus = hostsRes.status;
        pushStep(
          'ai_dns',
          'Доступ к нейросетям и Telegram hosts',
          'fixed',
          `Настроен гео-шлюз ИИ (${hostsRes.gatewayIp}) и анти-спуфинг Telegram в hosts (ручной DNS сохранён)`
        );
      } else {
        pushStep(
          'ai_dns',
          'Доступ к нейросетям и Telegram hosts',
          'warn',
          `Обнаружен регион RU/BY, настроен ручной DNS (${activeServers.join(', ')}) — при необходимости выберите Malw AI DNS в «Профилях»`
        );
      }
    } else {
      let didDnsFix = false;
      let dnsLabel = '';
      if (!hasWorkingAiDns || hasDeadLegacyDns) {
        const dnsProbe = await probeAllDnsPresetsImpl().catch(() => ({ results: {} }));
        const aiCandidates = ['malw-dns', 'comss-dns']
          .map((id) => ({
            id,
            preset: DNS_PRESETS.find((p) => p.id === id),
            res: dnsProbe?.results?.[id] || null,
          }))
          .filter((x) => x.res && x.res.ok)
          .sort((a, b) => (a.res.latencyMs ?? 9999) - (b.res.latencyMs ?? 9999));

        const chosen = aiCandidates[0] || {
          id: 'malw-dns',
          preset: DNS_PRESETS.find((p) => p.id === 'malw-dns'),
          res: null,
        };

        if (aiCandidates.length > 0) {
          const appliedDns = await applySystemDnsImpl({
            presetId: chosen.id,
            platform,
            env,
            execFileImpl,
          });
          if (appliedDns && appliedDns.ok) {
            appliedDnsPresetId = chosen.id;
            if (appliedDns.status) dnsStatus = appliedDns.status;
            didDnsFix = true;
            dnsLabel = `${chosen.id === 'malw-dns' ? 'Malw AI DNS' : 'Comss.one DNS'} (${(appliedDns.servers || []).join(', ')})`;
          }
        }
      }

      const hostsRes = await applyAiHostsFixImpl({
        includeAi: true,
        includeTelegram: true,
        includeDiscord: true,
        platform,
        env,
        execFileImpl,
      }).catch(() => ({ ok: false }));
      if (hostsRes && hostsRes.ok && hostsRes.status) {
        aiHostsStatus = hostsRes.status;
      }

      const hostsOk = Boolean(hostsRes && hostsRes.ok);
      if (didDnsFix || hostsOk) {
        const details = [];
        if (didDnsFix) details.push(dnsLabel);
        if (hostsOk) {
          details.push(
            hostsRes.gatewayIp
              ? `hosts гео-шлюз ${hostsRes.gatewayIp} + Telegram/Discord`
              : 'Telegram/Discord в hosts'
          );
        }
        pushStep('ai_dns', 'Доступ к нейросетям и Telegram hosts', 'fixed', details.join(' · '));
      } else {
        pushStep(
          'ai_dns',
          'Доступ к нейросетям и Telegram hosts',
          'warn',
          'Malw AI DNS и Comss.one DNS не ответили — возможно провайдер перехватывает DNS'
        );
      }
    }
  }

  // ── Step 6: Telegram MTProto WebSocket Gateway Readiness ──
  checkAborted(signal);
  reportProgress(5, 'telegram_ws', 'Проверка WebSocket-шлюзов Telegram…');
  let tgWsProbe = null;
  try {
    tgWsProbe = await probeTelegramWsImpl({ timeoutMs: 3000 });
  } catch {
    tgWsProbe = { ok: false, latencyMs: null, error: 'Таймаут Telegram WebSocket' };
  }
  if (tgWsProbe && tgWsProbe.ok) {
    pushStep(
      'telegram_ws',
      'Telegram WebSocket (MTProto)',
      'ok',
      `Шлюзы DC2/DC5 доступны (${tgWsProbe.latencyMs ?? '—'} мс) · прокси 127.0.0.1:${tgProxyPort}`
    );
  } else {
    pushStep(
      'telegram_ws',
      'Telegram WebSocket (MTProto)',
      'warn',
      (tgWsProbe && tgWsProbe.error) || 'Не удалось связаться с kws*.web.telegram.org — проверьте подключение после запуска'
    );
  }

  let summary;
  if (fixedCount > 0 && warnCount > 0) {
    summary = `Исправлено: ${fixedCount}, требуют внимания: ${warnCount}`;
  } else if (fixedCount > 0) {
    summary = `Автоматически исправлено проблем: ${fixedCount}`;
  } else if (warnCount > 0) {
    summary = `Найдены замечания (${warnCount}) — проверьте детали шагов`;
  } else {
    summary = 'Все 6 проверок пройдены успешно';
  }

  return {
    ok: true,
    checkedAt: new Date().toISOString(),
    fixedCount,
    warnCount,
    steps,
    summary,
    activeFolder: activeBundle ? activeBundle.root : activeFolder,
    recommendedStrategy,
    appliedYtimgIp,
    appliedDnsPresetId,
    dnsStatus,
    ytimgHostsStatus,
    aiHostsStatus,
    tgWsProbe,
  };
}

module.exports = {
  INSTALLER_PRIORITY_STRATEGIES,
  probeCurlUrl,
  pickInstallerCandidates,
  pickTopFallbacks,
  buildStarterDomainText,
  runAutoFix,
};
