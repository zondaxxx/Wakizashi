'use strict';

const path = require('node:path');
const { execFile } = require('node:child_process');

function getSystemPaths(env = process.env) {
  const systemRoot = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
  const sys32 = path.join(systemRoot, 'System32');
  return {
    powershell: path.join(sys32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    fltmc: path.join(sys32, 'fltmc.exe'),
  };
}

function checkElevated({
  platform = process.platform,
  env = process.env,
  execFileImpl = execFile,
} = {}) {
  if (platform !== 'win32') {
    return Promise.resolve(false);
  }
  const { powershell, fltmc } = getSystemPaths(env);

  return new Promise((resolve) => {
    try {
      execFileImpl(
        powershell,
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          '([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)',
        ],
        { windowsHide: true, timeout: 4000 },
        (err, stdout) => {
          if (!err) {
            resolve(String(stdout || '').trim().toLowerCase() === 'true');
            return;
          }
          // Fallback to fltmc.exe if PowerShell fails in restricted environments
          try {
            execFileImpl(fltmc, [], { windowsHide: true, timeout: 3000 }, (fltmcErr) => {
              resolve(!fltmcErr);
            });
          } catch {
            resolve(false);
          }
        }
      );
    } catch {
      resolve(false);
    }
  });
}

function relaunchElevated({
  platform = process.platform,
  execPath = process.execPath,
  argv = ['--elevated-relaunch'],
  env = process.env,
  execFileImpl = execFile,
} = {}) {
  if (platform !== 'win32') {
    return Promise.resolve({ ok: false, error: 'Повышение прав доступно только в Windows.' });
  }

  const cleanArgs = Array.isArray(argv)
    ? argv.filter((a) => typeof a === 'string' && a.length > 0)
    : [];
  const { powershell } = getSystemPaths(env);

  const psCommand =
    cleanArgs.length > 0
      ? '$a = @(ConvertFrom-Json $env:WAKIZASHI_ELEVATE_ARGS); Start-Process -FilePath $env:WAKIZASHI_ELEVATE_EXE -ArgumentList $a -Verb RunAs'
      : 'Start-Process -FilePath $env:WAKIZASHI_ELEVATE_EXE -Verb RunAs';

  const childEnv = {
    ...env,
    WAKIZASHI_ELEVATE_EXE: execPath,
  };
  if (cleanArgs.length > 0) {
    childEnv.WAKIZASHI_ELEVATE_ARGS = JSON.stringify(cleanArgs);
  }

  return new Promise((resolve) => {
    try {
      execFileImpl(
        powershell,
        ['-NoProfile', '-NonInteractive', '-Command', psCommand],
        { windowsHide: true, timeout: 60000, env: childEnv },
        (err, _stdout, stderr) => {
          if (!err) {
            resolve({ ok: true });
            return;
          }
          const detail = String(stderr || err.message || '').trim();
          const canceled = /1223|canceled by the user|отменена пользователем/i.test(detail);
          resolve({
            ok: false,
            canceled,
            error: canceled
              ? 'Запрос прав администратора отменён пользователем.'
              : detail || 'Не удалось перезапустить с правами администратора.',
          });
        }
      );
    } catch (err) {
      resolve({
        ok: false,
        canceled: false,
        error: err ? err.message : String(err),
      });
    }
  });
}

module.exports = {
  checkElevated,
  relaunchElevated,
};
