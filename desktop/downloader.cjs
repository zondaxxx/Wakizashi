'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { VERSION, openBundle } = require('./engine.cjs');
const {
  resolveGithubLatestRelease,
  curlDownloadFileWin32,
  formatNetworkError,
} = require('./github-http.cjs');

const RELEASE_CATALOG = Object.freeze([
  Object.freeze({
    id: '2.0.0',
    version: '2.0.0',
    label: 'Flowseal 2.0.0',
    badge: 'Новый · winws2',
    engine: 'winws2',
    dirName: 'flowseal-2.0.0',
    description: 'Актуальная ветка на winws2 + Lua и YouTube WS',
    url: 'https://github.com/Flowseal/zapret-discord-youtube/releases/download/2.0.0/zapret-discord-youtube-2.0.0.zip',
    sha256: 'd684dd566ff286a4c4fc5615e06455058859f01e98142e2853468a9509ac3d70',
  }),
  Object.freeze({
    id: '1.10.4',
    version: '1.10.4',
    label: 'Flowseal 1.10.4',
    badge: 'Классика · winws',
    engine: 'winws',
    dirName: 'flowseal-1.10.4',
    description: 'Последняя стабильная ветка 1.x со старыми стратегиями',
    url: 'https://github.com/Flowseal/zapret-discord-youtube/releases/download/1.10.4/zapret-discord-youtube-1.10.4.zip',
    sha256: '291af673bd0238506f9548e0e94ca0abf244000f4c9a06960544fb01c5f97b34',
  }),
  Object.freeze({
    id: '1.9.9d',
    version: '1.9.9d',
    label: 'Flowseal 1.9.9d',
    badge: 'Архив · winws',
    engine: 'winws',
    dirName: 'flowseal-1.9.9d',
    description: 'Проверенные ранние стратегии 1.9.x для проблемных провайдеров',
    url: 'https://github.com/Flowseal/zapret-discord-youtube/releases/download/1.9.9d/zapret-discord-youtube-1.9.9d.zip',
    sha256: 'cca30a0c7a9327841047147af2c100024734855b9d18a4f9d84b81479afb2ef3',
  }),
]);

const RELEASE_URL = RELEASE_CATALOG[0].url;
const RELEASE_SHA256 = RELEASE_CATALOG[0].sha256;
const LATEST_API_URL =
  'https://api.github.com/repos/Flowseal/zapret-discord-youtube/releases/latest';

function getReleaseSpec(version = VERSION) {
  const found = RELEASE_CATALOG.find((r) => r.id === version || r.version === version);
  if (!found) {
    throw new Error(`Неизвестная версия пакета Flowseal: ${version}`);
  }
  return found;
}

function extractZip(zipPath, destDir, platform, env = process.env) {
  return new Promise((resolve, reject) => {
    if (platform === 'win32') {
      const sysRoot = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
      const powershellPath = path.win32.join(
        sysRoot,
        'System32',
        'WindowsPowerShell',
        'v1.0',
        'powershell.exe'
      );
      execFile(
        powershellPath,
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          'Expand-Archive -LiteralPath $env:ZAPRET_ZIP -DestinationPath $env:ZAPRET_DEST -Force',
        ],
        {
          windowsHide: true,
          timeout: 120000,
          env: {
            ...env,
            ZAPRET_ZIP: zipPath,
            ZAPRET_DEST: destDir,
          },
        },
        (err, _stdout, stderr) => {
          if (err) {
            reject(new Error(`Не удалось распаковать архив: ${stderr || err.message}`));
          } else {
            resolve();
          }
        }
      );
    } else {
      execFile(
        'unzip',
        ['-o', '-q', zipPath, '-d', destDir],
        { timeout: 120000 },
        (err, _stdout, stderr) => {
          if (err) {
            reject(new Error(`Не удалось распаковать архив: ${stderr || err.message}`));
          } else {
            resolve();
          }
        }
      );
    }
  });
}

function resolveExtractedRoot(destDir) {
  if (fs.existsSync(path.join(destDir, 'service.bat'))) {
    return destDir;
  }
  const entries = fs.readdirSync(destDir, { withFileTypes: true }).filter((e) => e.isDirectory());
  if (entries.length === 1) {
    const candidate = path.join(destDir, entries[0].name);
    if (fs.existsSync(path.join(candidate, 'service.bat'))) {
      return candidate;
    }
  }
  return destDir;
}

async function downloadFlowsealRelease({
  version = VERSION,
  destDir,
  fetchImpl = global.fetch,
  useFallback = fetchImpl === global.fetch,
  platform = process.platform,
  env = process.env,
  execFileImpl,
  expectedSha256,
  onProgress,
  signal,
}) {
  if (typeof fetchImpl !== 'function' && !(useFallback && platform === 'win32')) {
    throw new Error('HTTP-клиент недоступен в этой среде.');
  }
  if (!destDir) {
    throw new Error('Не задана папка назначения.');
  }

  const spec = getReleaseSpec(version);
  const shaToVerify = (expectedSha256 || spec.sha256).toLowerCase();

  const tmpZip = path.join(
    os.tmpdir(),
    `flowseal-${spec.id}-${Date.now()}-${Math.random().toString(16).slice(2)}.zip`
  );

  const report = (payload) => {
    if (typeof onProgress === 'function') {
      onProgress({ version: spec.version, ...payload });
    }
  };

  try {
    report({ stage: 'downloading', received: 0, total: 0, percent: 0 });
    let digest = '';
    let received = 0;
    let downloadedViaFetch = false;

    if (typeof fetchImpl === 'function') {
      try {
        const response = await fetchImpl(spec.url, {
          redirect: 'follow',
          signal,
        });
        if (!response.ok) {
          throw new Error(`Ошибка загрузки GitHub (HTTP ${response.status}).`);
        }

        const total = Number(response.headers.get('content-length')) || 0;
        const hash = crypto.createHash('sha256');
        const out = fs.createWriteStream(tmpZip);

        try {
          const reader = response.body.getReader();
          while (true) {
            if (signal && signal.aborted) {
              throw new Error('Загрузка отменена.');
            }
            const { done, value } = await reader.read();
            if (done) break;
            const buf = Buffer.from(value);
            hash.update(buf);
            received += buf.length;
            if (!out.write(buf)) {
              await new Promise((resolve) => out.once('drain', resolve));
            }
            const percent = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : null;
            report({ stage: 'downloading', received, total, percent });
          }
          await new Promise((resolve, reject) => {
            out.end((err) => (err ? reject(err) : resolve()));
          });
        } catch (err) {
          out.destroy();
          throw err;
        }

        digest = hash.digest('hex').toLowerCase();
        downloadedViaFetch = true;
      } catch (err) {
        fs.rmSync(tmpZip, { force: true });
        if (!useFallback || platform !== 'win32' || (signal && signal.aborted)) {
          throw new Error(formatNetworkError(err, 'Ошибка загрузки Flowseal с GitHub.'));
        }
      }
    }

    if (!downloadedViaFetch) {
      if (useFallback && platform === 'win32') {
        await curlDownloadFileWin32(spec.url, tmpZip, { env, execFileImpl, signal });
        const hash = crypto.createHash('sha256');
        await new Promise((resolve, reject) => {
          const s = fs.createReadStream(tmpZip);
          s.on('data', (c) => hash.update(c));
          s.on('end', resolve);
          s.on('error', reject);
        });
        digest = hash.digest('hex').toLowerCase();
        received = fs.statSync(tmpZip).size;
      } else {
        throw new Error('Не удалось загрузить релиз Flowseal.');
      }
    }
    if (digest !== shaToVerify) {
      throw new Error('Контрольная сумма SHA-256 архива не совпала. Установка прервана.');
    }

    const parentDir = path.dirname(destDir);
    fs.mkdirSync(parentDir, { recursive: true });
    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const stagingDir = `${destDir}.staging-${suffix}`;
    const backupDir = `${destDir}.bak-${suffix}`;

    report({ stage: 'extracting', received, total: received, percent: 100 });
    fs.mkdirSync(stagingDir, { recursive: true });
    try {
      await extractZip(tmpZip, stagingDir, platform, env);
      const resolvedStaging = resolveExtractedRoot(stagingDir);
      openBundle(resolvedStaging);

      const hadExisting = fs.existsSync(destDir);
      if (hadExisting) {
        fs.renameSync(destDir, backupDir);
      }
      try {
        fs.renameSync(stagingDir, destDir);
      } catch (swapErr) {
        if (hadExisting && fs.existsSync(backupDir) && !fs.existsSync(destDir)) {
          try {
            fs.renameSync(backupDir, destDir);
          } catch {
            // ignore rollback error
          }
        }
        throw swapErr;
      }
      if (hadExisting && fs.existsSync(backupDir)) {
        fs.rmSync(backupDir, { recursive: true, force: true });
      }
    } finally {
      fs.rmSync(stagingDir, { recursive: true, force: true });
    }

    const resolvedRoot = resolveExtractedRoot(destDir);
    const bundle = openBundle(resolvedRoot);
    report({ stage: 'done', path: bundle.root, strategies: bundle.strategies });
    return {
      version: bundle.version,
      engineType: bundle.engineType,
      executable: bundle.executable,
      path: bundle.root,
      strategies: bundle.strategies,
    };
  } finally {
    fs.rmSync(tmpZip, { force: true });
  }
}

function listInstalledReleases(baseDir) {
  return RELEASE_CATALOG.map((spec) => {
    const base = baseDir ? path.join(baseDir, spec.dirName) : '';
    let installed = false;
    let resolvedPath = '';
    let strategiesCount = 0;
    if (base && fs.existsSync(base)) {
      try {
        const candidate = resolveExtractedRoot(base);
        const bundle = openBundle(candidate);
        installed = true;
        resolvedPath = bundle.root;
        strategiesCount = bundle.strategies.length;
      } catch {
        installed = false;
      }
    }
    return {
      id: spec.id,
      version: spec.version,
      label: spec.label,
      badge: spec.badge,
      engine: spec.engine,
      dirName: spec.dirName,
      description: spec.description,
      installed,
      path: resolvedPath,
      strategiesCount,
    };
  });
}

async function checkFlowsealLatest({
  fetchImpl = global.fetch,
  useFallback = fetchImpl === global.fetch,
  signal,
  timeoutMs = 15000,
  platform = process.platform,
  env = process.env,
  execFileImpl,
} = {}) {
  const resolved = await resolveGithubLatestRelease({
    owner: 'Flowseal',
    repo: 'zapret-discord-youtube',
    fetchImpl,
    useFallback,
    timeoutMs,
    signal,
    platform,
    env,
    execFileImpl,
  });
  const data = resolved.data || {};
  const latestTag = String(data.tag_name || '').trim();
  const normalized = latestTag.replace(/^v/i, '');
  const isUpToDate = normalized === VERSION;
  return {
    supportedVersion: VERSION,
    latestTag: latestTag || VERSION,
    publishedAt: data.published_at || '',
    htmlUrl:
      data.html_url ||
      `https://github.com/Flowseal/zapret-discord-youtube/releases/tag/${encodeURIComponent(latestTag || VERSION)}`,
    isUpToDate,
    note: isUpToDate
      ? `Установлена актуальная поддерживаемая ветка Flowseal ${VERSION}.`
      : `Доступен релиз ${latestTag}. Встроенный парсер проверен для ${VERSION}; обновление может требовать проверки совместимости.`,
  };
}

module.exports = {
  RELEASE_CATALOG,
  RELEASE_URL,
  RELEASE_SHA256,
  LATEST_API_URL,
  getReleaseSpec,
  resolveExtractedRoot,
  listInstalledReleases,
  downloadFlowsealRelease,
  checkFlowsealLatest,
};
