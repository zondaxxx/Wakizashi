'use strict';

const fs = require('node:fs');
let rawFs = fs;
try {
  // Electron patches node:fs so .asar archives behave like virtual directories;
  // installation must copy resources/app.asar verbatim as a binary file.
  rawFs = require('original-fs');
} catch {
  rawFs = fs;
}
const path = require('node:path');
const { execFile } = require('node:child_process');
const { RELEASE_CATALOG, getReleaseSpec, downloadFlowsealRelease } = require('./downloader.cjs');
const { createStore } = require('./store.cjs');
const { setAutostart } = require('./autostart.cjs');
const { runAutoFix } = require('./autofix.cjs');

function getDefaultInstallDir(env = process.env) {
  const pf = env.ProgramFiles || env.PROGRAMFILES || 'C:\\Program Files';
  return path.join(pf, 'Wakizashi');
}

function validateInstallDir(dirPath) {
  if (typeof dirPath !== 'string') {
    throw new Error('Укажите папку установки.');
  }
  const trimmed = dirPath.trim();
  if (!trimmed) {
    throw new Error('Укажите папку установки.');
  }
  const isWinAbs = /^[A-Za-z]:\\/.test(trimmed);
  const isPosixAbs = trimmed.startsWith('/');
  if (!isWinAbs && !isPosixAbs) {
    throw new Error('Нужен полный путь к папке установки (например C:\\Program Files\\Wakizashi).');
  }
  const normalized = trimmed.replace(/[\\/]+$/, '');
  // Reject bare drive root (C: -> length 2) or root /
  if (normalized.length <= 2 || /^[A-Za-z]:$/.test(normalized)) {
    throw new Error('Нельзя устанавливать напрямую в корень диска.');
  }
  const sysRoot = (process.env.SystemRoot || process.env.SYSTEMROOT || 'C:\\Windows')
    .trim()
    .replace(/[\\/]+$/, '')
    .toLowerCase();
  if (normalized.toLowerCase() === sysRoot) {
    throw new Error('Нельзя устанавливать в системную папку Windows.');
  }
  return normalized;
}

function collectFilesRecursive(rootDir, fsImpl = rawFs) {
  const files = [];
  let totalBytes = 0;

  function walk(currentDir, relPrefix) {
    const entries = fsImpl.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const abs = path.join(currentDir, entry.name);
      const rel = relPrefix ? path.join(relPrefix, entry.name) : entry.name;
      if (entry.isDirectory()) {
        walk(abs, rel);
      } else if (entry.isFile() || entry.isSymbolicLink()) {
        const stat = fsImpl.statSync(abs);
        files.push({ rel, abs, size: stat.size });
        totalBytes += stat.size;
      }
    }
  }

  walk(rootDir, '');
  return { files, totalBytes };
}

async function copyDirectoryWithProgress(
  srcDir,
  destDir,
  { onProgress, signal, fsImpl = rawFs } = {}
) {
  if (!srcDir || !fsImpl.existsSync(srcDir)) {
    throw new Error('Не найдены файлы приложения для установки.');
  }
  const { files, totalBytes } = collectFilesRecursive(srcDir, fsImpl);
  if (files.length === 0) {
    throw new Error('Каталог файлов приложения пуст.');
  }

  fsImpl.mkdirSync(destDir, { recursive: true });
  let copiedFiles = 0;
  let copiedBytes = 0;
  let lastReportTs = 0;

  for (let i = 0; i < files.length; i += 1) {
    if (signal && signal.aborted) {
      throw new Error('Установка отменена.');
    }
    const item = files[i];
    const target = path.join(destDir, item.rel);
    fsImpl.mkdirSync(path.dirname(target), { recursive: true });
    if (fsImpl.existsSync(target) && fsImpl.statSync(target).isDirectory()) {
      fsImpl.rmSync(target, { recursive: true, force: true });
    }
    fsImpl.copyFileSync(item.abs, target);
    copiedFiles += 1;
    copiedBytes += item.size;

    const now = Date.now();
    if (
      typeof onProgress === 'function' &&
      (copiedFiles === files.length || now - lastReportTs >= 45)
    ) {
      lastReportTs = now;
      const percent =
        totalBytes > 0
          ? Math.min(100, Math.round((copiedBytes / totalBytes) * 100))
          : Math.round((copiedFiles / files.length) * 100);
      onProgress({
        copiedFiles,
        totalFiles: files.length,
        copiedBytes,
        totalBytes,
        percent,
        currentFile: item.rel,
      });
    }
    if (i % 25 === 0) {
      await new Promise((r) => setImmediate(r));
    }
  }

  return { copiedFiles, totalFiles: files.length, copiedBytes, totalBytes };
}

function execSafe(execFileImpl, cmd, args, { env, timeout = 8000 } = {}) {
  return new Promise((resolve) => {
    try {
      execFileImpl(cmd, args, { windowsHide: true, timeout, env }, (err, stdout, stderr) => {
        resolve({
          ok: !err,
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
        });
      });
    } catch {
      resolve({ ok: false, stdout: '', stderr: '' });
    }
  });
}

async function stopOtherInstances({
  targetDir = '',
  selfExecPath = process.execPath,
  platform = process.platform,
  env = process.env,
  selfPid = process.pid,
  execFileImpl = execFile,
} = {}) {
  if (platform !== 'win32') return;
  const sysRoot = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
  const sys32 = path.join(sysRoot, 'System32');
  const taskkill = path.join(sys32, 'taskkill.exe');
  const powershell = path.join(sys32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const targetExe = targetDir ? path.win32.join(targetDir, 'Wakizashi.exe') : '';

  await execSafe(execFileImpl, taskkill, ['/F', '/IM', 'winws2.exe'], { env });
  await execSafe(execFileImpl, taskkill, ['/F', '/IM', 'winws.exe'], { env });
  await execSafe(
    execFileImpl,
    powershell,
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      [
        '$selfPid = [int]$env:WAK_SELF_PID;',
        '$selfExe = [System.IO.Path]::GetFullPath($env:WAK_SELF_EXE);',
        '$targetExe = if ($env:WAK_TARGET_EXE) { [System.IO.Path]::GetFullPath($env:WAK_TARGET_EXE) } else { "" };',
        'if ($targetExe -and ($targetExe -ine $selfExe)) {',
        '  Get-CimInstance Win32_Process -Filter "Name=\'Wakizashi.exe\'" -ErrorAction SilentlyContinue |',
        '    Where-Object {',
        '      $_.ProcessId -ne $selfPid -and',
        '      $_.ParentProcessId -ne $selfPid -and',
        '      $_.ExecutablePath -and',
        '      ([System.IO.Path]::GetFullPath($_.ExecutablePath) -ieq $targetExe) -and',
        '      ([System.IO.Path]::GetFullPath($_.ExecutablePath) -ine $selfExe)',
        '    } |',
        '    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }',
        '}',
      ].join(' '),
    ],
    {
      env: {
        ...env,
        WAK_SELF_PID: String(selfPid),
        WAK_SELF_EXE: String(selfExecPath || ''),
        WAK_TARGET_EXE: targetExe,
      },
    }
  );
  await new Promise((r) => setTimeout(r, 300));
}

async function createWindowsShortcuts({
  installDir,
  createDesktop = true,
  createStartMenu = true,
  platform = process.platform,
  env = process.env,
  execFileImpl = execFile,
} = {}) {
  if (platform !== 'win32' || (!createDesktop && !createStartMenu)) return;
  const sysRoot = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
  const powershell = path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

  const script = [
    'function Set-LnkRunAs([string]$p) { if (Test-Path $p) { $b = [System.IO.File]::ReadAllBytes($p); if ($b.Length -gt 21) { $b[0x15] = $b[0x15] -bor 0x20; [System.IO.File]::WriteAllBytes($p, $b) } } }',
    '$ws = New-Object -ComObject WScript.Shell',
    '$exe = Join-Path $env:WAK_DIR "Wakizashi.exe"',
    '$uninst = Join-Path $env:WAK_DIR "Uninstall.exe"',
    'if ($env:WAK_DESKTOP -eq "1") {',
    '  $desk = [Environment]::GetFolderPath("DesktopDirectory")',
    '  if ($desk) {',
    '    $deskLnk = Join-Path $desk "Wakizashi.lnk"',
    '    $sc = $ws.CreateShortcut($deskLnk)',
    '    $sc.TargetPath = $exe',
    '    $sc.WorkingDirectory = $env:WAK_DIR',
    '    $sc.IconLocation = "$exe,0"',
    '    $sc.Save()',
    '    Set-LnkRunAs $deskLnk',
    '  }',
    '}',
    'if ($env:WAK_STARTMENU -eq "1") {',
    '  $sm = Join-Path ([Environment]::GetFolderPath("CommonPrograms")) "Wakizashi"',
    '  New-Item -ItemType Directory -Force -Path $sm | Out-Null',
    '  $smLnk = Join-Path $sm "Wakizashi.lnk"',
    '  $sc1 = $ws.CreateShortcut($smLnk)',
    '  $sc1.TargetPath = $exe',
    '  $sc1.WorkingDirectory = $env:WAK_DIR',
    '  $sc1.IconLocation = "$exe,0"',
    '  $sc1.Save()',
    '  Set-LnkRunAs $smLnk',
    '  if (Test-Path $uninst) {',
    '    $sc2 = $ws.CreateShortcut((Join-Path $sm "Удалить Wakizashi.lnk"))',
    '    $sc2.TargetPath = $uninst',
    '    $sc2.WorkingDirectory = $env:WAK_DIR',
    '    $sc2.IconLocation = "$uninst,0"',
    '    $sc2.Save()',
    '  }',
    '}',
  ].join('; ');

  await execSafe(execFileImpl, powershell, ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: {
      ...env,
      WAK_DIR: installDir,
      WAK_DESKTOP: createDesktop ? '1' : '0',
      WAK_STARTMENU: createStartMenu ? '1' : '0',
    },
    timeout: 12000,
  });
}

async function registerWindowsUninstall({
  installDir,
  version = '1.2.0',
  estimatedKb = 245000,
  platform = process.platform,
  env = process.env,
  execFileImpl = execFile,
} = {}) {
  if (platform !== 'win32') return;
  const sysRoot = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
  const regExe = path.join(sysRoot, 'System32', 'reg.exe');
  const appKey = 'HKLM\\Software\\Wakizashi';
  const uninstKey = 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Wakizashi';
  const exePath = path.join(installDir, 'Wakizashi.exe');
  const uninstPath = path.join(installDir, 'Uninstall.exe');

  const pairs = [
    [appKey, 'Install_Dir', 'REG_SZ', installDir],
    [uninstKey, 'DisplayName', 'REG_SZ', 'Wakizashi'],
    [uninstKey, 'DisplayVersion', 'REG_SZ', String(version)],
    [uninstKey, 'Publisher', 'REG_SZ', 'Wakizashi'],
    [uninstKey, 'DisplayIcon', 'REG_SZ', exePath],
    [uninstKey, 'UninstallString', 'REG_SZ', `"${uninstPath}"`],
    [uninstKey, 'QuietUninstallString', 'REG_SZ', `"${uninstPath}" /S`],
    [uninstKey, 'NoModify', 'REG_DWORD', '1'],
    [uninstKey, 'NoRepair', 'REG_DWORD', '1'],
    [uninstKey, 'EstimatedSize', 'REG_DWORD', String(Math.max(1024, Math.round(estimatedKb)))],
  ];

  for (const [key, valName, type, data] of pairs) {
    await execSafe(execFileImpl, regExe, ['add', key, '/v', valName, '/t', type, '/d', data, '/f'], {
      env,
    });
  }
}

async function runInstallPipeline({
  payloadDir,
  installDir,
  userDataDir,
  selectedReleases = ['2.0.0'],
  createDesktopShortcut = true,
  createStartMenuShortcut = true,
  enableAutostart = false,
  enableAutoFix = true,
  version = '1.3.0',
  platform = process.platform,
  env = process.env,
  fetchImpl = global.fetch,
  downloadReleaseImpl = downloadFlowsealRelease,
  runAutoFixImpl = runAutoFix,
  execFileImpl = execFile,
  onProgress,
  signal,
} = {}) {
  const emit = (payload) => {
    if (typeof onProgress === 'function') {
      onProgress(payload);
    }
  };

  const targetDir = validateInstallDir(installDir);
  if (!userDataDir) {
    throw new Error('Не задана папка пользовательских данных.');
  }
  const pathApi = platform === 'win32' ? path.win32 : path;
  if (payloadDir) {
    const resSrc = pathApi.resolve(payloadDir);
    const resDest = pathApi.resolve(targetDir);
    const sameDir = platform === 'win32' ? resSrc.toLowerCase() === resDest.toLowerCase() : resSrc === resDest;
    if (sameDir) {
      throw new Error('Папка установки не должна совпадать с временной папкой установщика.');
    }
  }

  emit({
    stage: 'prepare',
    percent: 4,
    headline: 'Подготовка установки…',
    detail: 'Остановка старых процессов Wakizashi / winws',
  });
  await stopOtherInstances({
    targetDir,
    selfExecPath: process.execPath,
    platform,
    env,
    execFileImpl,
  });

  if (signal && signal.aborted) {
    throw new Error('Установка отменена.');
  }

  emit({
    stage: 'copying',
    percent: 6,
    headline: 'Копирование файлов Wakizashi…',
    detail: targetDir,
  });
  const copyRes = await copyDirectoryWithProgress(payloadDir, targetDir, {
    signal,
    onProgress: (p) => {
      const scaled = 6 + Math.round((p.percent / 100) * 39);
      emit({
        stage: 'copying',
        percent: scaled,
        headline: 'Копирование файлов Wakizashi…',
        detail: `${p.copiedFiles} из ${p.totalFiles} файлов`,
      });
    },
  });

  const validIds = [...new Set(Array.isArray(selectedReleases) ? selectedReleases : [])].filter(
    (id) => RELEASE_CATALOG.some((r) => r.id === id)
  );
  const installedReleases = [];
  const warnings = [];

  if (validIds.length > 0) {
    const sliceSpan = 41 / validIds.length;
    for (let idx = 0; idx < validIds.length; idx += 1) {
      if (signal && signal.aborted) {
        throw new Error('Установка отменена.');
      }
      const relId = validIds[idx];
      const spec = getReleaseSpec(relId);
      const basePct = 45 + idx * sliceSpan;
      emit({
        stage: 'fetching',
        percent: Math.round(basePct),
        headline: `Загрузка ${spec.label} с GitHub…`,
        detail: 'Подключение и проверка SHA-256',
      });

      try {
        const destReleaseDir = path.join(userDataDir, spec.dirName);
        const dlRes = await downloadReleaseImpl({
          version: relId,
          destDir: destReleaseDir,
          fetchImpl,
          platform,
          signal,
          onProgress: (dl) => {
            const sub = dl.stage === 'extracting' ? 92 : dl.percent ?? 50;
            const scaled = Math.min(86, Math.round(basePct + (sub / 100) * sliceSpan));
            emit({
              stage: 'fetching',
              percent: scaled,
              headline:
                dl.stage === 'extracting'
                  ? `Распаковка ${spec.label}…`
                  : `Загрузка ${spec.label} с GitHub…`,
              detail:
                dl.stage === 'extracting'
                  ? 'SHA-256 подтверждён'
                  : dl.percent !== null
                  ? `${dl.percent}%`
                  : `${Math.round((dl.received || 0) / 1024)} КБ`,
            });
          },
        });
        installedReleases.push({
          id: spec.id,
          version: dlRes.version,
          executable: dlRes.executable,
          path: dlRes.path,
          strategiesCount: dlRes.strategies.length,
        });
      } catch (err) {
        if (signal && signal.aborted) {
          throw err;
        }
        warnings.push(`${spec.label}: ${err ? err.message : String(err)}`);
      }
    }
  }

  let primaryFolder = '';
  let configStore = null;
  if (installedReleases.length > 0) {
    const primary = installedReleases.find((r) => r.id === '2.0.0') || installedReleases[0];
    primaryFolder = primary.path;
    configStore = createStore(path.join(userDataDir, 'config.json'));
    configStore.load();
    configStore.save({ folder: primary.path });
  }

  let autoFixSummary = null;
  if (enableAutoFix && installedReleases.length > 0) {
    if (signal && signal.aborted) {
      throw new Error('Установка отменена.');
    }
    emit({
      stage: 'verifying',
      percent: 88,
      headline: 'Проверка сети и автофикс…',
      detail: 'Стратегия обхода, превью YouTube и DNS для ИИ',
    });
    try {
      autoFixSummary = await runAutoFixImpl({
        mode: 'installer',
        folder: primaryFolder,
        userDataDir,
        isElevated: platform === 'win32',
        platform,
        env,
        populateStarterDomains: true,
        enableAiDnsFix: true,
        store: configStore,
        signal,
        execFileImpl,
        onProgress: (p) => {
          const pct = Math.min(
            92,
            88 + Math.round((((p.stepIndex || 0) + 1) / Math.max(1, p.totalSteps || 5)) * 4)
          );
          emit({
            stage: 'verifying',
            percent: pct,
            headline: 'Проверка сети и автофикс…',
            detail: p.message || 'Проверка окружения…',
          });
        },
      });
    } catch (err) {
      if (signal && signal.aborted || err?.isCancelled) {
        throw err;
      }
      const msg = err ? err.message : String(err);
      warnings.push(`Автофикс: ${msg}`);
      autoFixSummary = { ok: false, summary: msg, steps: [] };
    }
  }

  if (signal && signal.aborted) {
    throw new Error('Установка отменена.');
  }

  emit({
    stage: 'registering',
    percent: 94,
    headline: 'Создание ярлыков и регистрация…',
    detail: 'Пуск, рабочий стол и запись в Windows',
  });

  await createWindowsShortcuts({
    installDir: targetDir,
    createDesktop: createDesktopShortcut,
    createStartMenu: createStartMenuShortcut,
    platform,
    env,
    execFileImpl,
  });

  const estimatedKb = Math.round((copyRes.copiedBytes || 0) / 1024);
  await registerWindowsUninstall({
    installDir: targetDir,
    version,
    estimatedKb,
    platform,
    env,
    execFileImpl,
  });

  const exePath = path.join(targetDir, 'Wakizashi.exe');
  if (enableAutostart) {
    const autoRes = await setAutostart(true, { platform, execPath: exePath, execFileImpl });
    if (autoRes && !autoRes.ok && autoRes.error) {
      warnings.push(`Автозапуск: ${autoRes.error}`);
    }
  }

  emit({
    stage: 'done',
    percent: 100,
    headline: 'Wakizashi установлен!',
    detail: targetDir,
  });

  return {
    ok: true,
    installDir: targetDir,
    exePath,
    installedReleases,
    autoFix: autoFixSummary,
    warnings,
  };
}

module.exports = {
  getDefaultInstallDir,
  validateInstallDir,
  collectFilesRecursive,
  copyDirectoryWithProgress,
  stopOtherInstances,
  createWindowsShortcuts,
  registerWindowsUninstall,
  runInstallPipeline,
};
