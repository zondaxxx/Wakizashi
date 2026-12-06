'use strict';

const { execFile } = require('node:child_process');

const TASK_NAME = 'WakizashiAutoStart';

function getAutostartStatus({ platform = process.platform, execFileImpl = execFile } = {}) {
  if (platform !== 'win32') {
    return Promise.resolve({ supported: false, enabled: false });
  }
  return new Promise((resolve) => {
    execFileImpl(
      'schtasks.exe',
      ['/Query', '/TN', TASK_NAME],
      { windowsHide: true, timeout: 4000 },
      (err) => {
        resolve({ supported: true, enabled: !err });
      }
    );
  });
}

function setAutostart(
  enabled,
  { platform = process.platform, execPath = process.execPath, execFileImpl = execFile } = {}
) {
  if (platform !== 'win32') {
    return Promise.resolve({
      ok: false,
      enabled: false,
      error: 'Автозапуск через Планировщик заданий доступен только в Windows.',
    });
  }

  return new Promise((resolve) => {
    if (enabled) {
      const tr = `"${execPath}" --autostart`;
      execFileImpl(
        'schtasks.exe',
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
        'schtasks.exe',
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
  });
}

module.exports = {
  TASK_NAME,
  getAutostartStatus,
  setAutostart,
};
