'use strict';

const path = require('node:path');
const { execFile } = require('node:child_process');

const TASK_NAME = 'WakizashiAutoStart';

function getSchtasksPath(env = process.env) {
  const sysRoot = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
  return path.win32.join(sysRoot, 'System32', 'schtasks.exe');
}

function getAutostartStatus({
  platform = process.platform,
  env = process.env,
  execFileImpl = execFile,
} = {}) {
  if (platform !== 'win32') {
    return Promise.resolve({ supported: false, enabled: false });
  }
  const schtasks = getSchtasksPath(env);
  return new Promise((resolve) => {
    try {
      execFileImpl(
        schtasks,
        ['/Query', '/TN', TASK_NAME],
        { windowsHide: true, timeout: 4000 },
        (err) => {
          resolve({ supported: true, enabled: !err });
        }
      );
    } catch {
      resolve({ supported: true, enabled: false });
    }
  });
}

function setAutostart(
  enabled,
  {
    platform = process.platform,
    execPath = process.execPath,
    env = process.env,
    execFileImpl = execFile,
  } = {}
) {
  if (platform !== 'win32') {
    return Promise.resolve({
      ok: false,
      enabled: false,
      error: 'Автозапуск через Планировщик заданий доступен только в Windows.',
    });
  }

  const schtasks = getSchtasksPath(env);
  return new Promise((resolve) => {
    try {
      if (enabled) {
        const tr = `"${execPath}" --autostart`;
        execFileImpl(
          schtasks,
          ['/Create', '/TN', TASK_NAME, '/SC', 'ONLOGON', '/RL', 'HIGHEST', '/F', '/TR', tr],
          { windowsHide: true, timeout: 6000 },
          (err, _stdout, stderr) => {
            if (!err) {
              resolve({ ok: true, enabled: true });
              return;
            }
            const detail = `${stderr || ''} ${err.message || ''}`;
            if (/access is denied|отказано в доступе/i.test(detail)) {
              resolve({
                ok: false,
                enabled: false,
                error:
                  'Для включения автозапуска с правами администратора запустите приложение от имени администратора.',
              });
              return;
            }
            resolve({
              ok: false,
              enabled: false,
              error: detail.trim() || 'Не удалось создать задачу автозапуска.',
            });
          }
        );
      } else {
        execFileImpl(
          schtasks,
          ['/Delete', '/TN', TASK_NAME, '/F'],
          { windowsHide: true, timeout: 6000 },
          (err, _stdout, stderr) => {
            if (!err) {
              resolve({ ok: true, enabled: false });
              return;
            }
            const detail = `${stderr || ''} ${err.message || ''}`;
            if (/cannot find|не удается найти|не найден|does not exist/i.test(detail)) {
              resolve({ ok: true, enabled: false });
              return;
            }
            resolve({
              ok: false,
              enabled: false,
              error: detail.trim() || 'Не удалось удалить задачу автозапуска.',
            });
          }
        );
      }
    } catch (err) {
      resolve({
        ok: false,
        enabled: false,
        error: err ? err.message : 'Не удалось запустить планировщик заданий.',
      });
    }
  });
}

module.exports = {
  TASK_NAME,
  getAutostartStatus,
  setAutostart,
};
