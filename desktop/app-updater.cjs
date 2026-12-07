'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const APP_RELEASES_API_URL = 'https://api.github.com/repos/zondaxxx/Wakizashi/releases/latest';

/** Compare two semantic versions (`v1.2.3` or `1.2.3`). Returns -1, 0, or 1. */
function compareSemver(a, b) {
  const parse = (raw) =>
    String(raw || '0.0.0')
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .slice(0, 3)
      .map((part) => {
        const n = Number(part);
        return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
      });

  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i += 1) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va < vb) return -1;
    if (va > vb) return 1;
  }
  return 0;
}

/** Extract the expected SHA-256 hex digest for `filename` from SHA256SUMS.txt contents. */
function parseChecksumsTxt(text, filename) {
  if (typeof text !== 'string' || !filename) return null;
  const target = path.basename(filename).toLowerCase();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (!match) continue;
    const hash = match[1].toLowerCase();
    const entryName = path.basename(match[2].trim()).toLowerCase();
    if (entryName === target) {
      return hash;
    }
  }
  return null;
}

/** Allow only official HTTPS GitHub release URLs for zondaxxx/Wakizashi. */
function isAllowedDownloadUrl(urlStr) {
  try {
    const u = new URL(String(urlStr || ''));
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (host === 'github.com') {
      return /^\/zondaxxx\/wakizashi\//i.test(u.pathname);
    }
    return host === 'objects.githubusercontent.com' || host === 'release-assets.githubusercontent.com';
  } catch {
    return false;
  }
}

/** Fetch JSON/text metadata with an abort timeout. */
async function fetchWithTimeout(fetchImpl, url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const callerSignal = options.signal;
  const onAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort();
    } else {
      callerSignal.addEventListener('abort', onAbort, { once: true });
    }
  }
  const timer =
    timeoutMs > 0
      ? setTimeout(() => {
          controller.abort();
        }, timeoutMs)
      : null;

  try {
    return await fetchImpl(url, {
      ...options,
      signal: controller.signal,
    });
  } catch (err) {
    if (controller.signal.aborted && (!callerSignal || !callerSignal.aborted)) {
      throw new Error('Истекло время ожидания ответа GitHub.');
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
    if (callerSignal) callerSignal.removeEventListener('abort', onAbort);
  }
}

/** Check GitHub Releases for a newer version of Wakizashi. */
async function checkAppUpdate({
  currentVersion = '1.0.0',
  fetchImpl = global.fetch,
  signal,
  timeoutMs = 15000,
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('HTTP-клиент недоступен в этой среде.');
  }

  const response = await fetchWithTimeout(
    fetchImpl,
    APP_RELEASES_API_URL,
    {
      headers: {
        'User-Agent': 'Wakizashi',
        Accept: 'application/vnd.github+json',
      },
      signal,
    },
    timeoutMs
  );

  if (!response.ok) {
    throw new Error(`Ошибка проверки обновлений Wakizashi (HTTP ${response.status}).`);
  }

  const data = await response.json();
  const latestTag = String(data.tag_name || '').trim();
  const latestVersion = latestTag.replace(/^v/i, '');
  const cleanCurrent = String(currentVersion || '1.0.0').trim().replace(/^v/i, '');
  const hasUpdate = Boolean(latestVersion && compareSemver(cleanCurrent, latestVersion) < 0);

  const assets = Array.isArray(data.assets) ? data.assets : [];
  const installerAsset =
    assets.find((a) => /^Wakizashi-Setup-.*\.exe$/i.test(String(a?.name || ''))) || null;
  const checksumsAsset =
    assets.find((a) => /^SHA256SUMS\.txt$/i.test(String(a?.name || ''))) || null;

  return {
    ok: true,
    currentVersion: cleanCurrent,
    latestVersion: latestVersion || cleanCurrent,
    latestTag: latestTag || `v${cleanCurrent}`,
    hasUpdate,
    releaseUrl: String(data.html_url || ''),
    installerUrl: installerAsset ? String(installerAsset.browser_download_url || '') : '',
    installerName: installerAsset ? String(installerAsset.name || '') : '',
    checksumsUrl: checksumsAsset ? String(checksumsAsset.browser_download_url || '') : '',
    publishedAt: String(data.published_at || ''),
    notes: String(data.body || ''),
  };
}

/** Download the Wakizashi installer and verify its SHA-256 digest before returning its path. */
async function downloadAppUpdate({
  installerUrl,
  installerName = 'Wakizashi-Setup.exe',
  checksumsUrl = '',
  expectedSha256 = '',
  destDir = os.tmpdir(),
  fetchImpl = global.fetch,
  onProgress,
  signal,
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('HTTP-клиент недоступен в этой среде.');
  }
  if (!isAllowedDownloadUrl(installerUrl)) {
    throw new Error('Неразрешённый URL загрузки обновления Wakizashi.');
  }

  const safeName = path.basename(String(installerName || 'Wakizashi-Setup.exe')).replace(
    /[^a-zA-Z0-9._-]/g,
    '_'
  );
  let targetHash = String(expectedSha256 || '').trim().toLowerCase();

  if (!targetHash) {
    if (!isAllowedDownloadUrl(checksumsUrl)) {
      throw new Error('Отсутствует ссылка на SHA256SUMS.txt для проверки обновления.');
    }
    const csRes = await fetchWithTimeout(
      fetchImpl,
      checksumsUrl,
      { headers: { 'User-Agent': 'Wakizashi' }, redirect: 'follow', signal },
      15000
    );
    if (!csRes.ok) {
      throw new Error(`Не удалось загрузить SHA256SUMS.txt (HTTP ${csRes.status}).`);
    }
    const csText = await csRes.text();
    targetHash = parseChecksumsTxt(csText, safeName) || '';
    if (!targetHash) {
      throw new Error(`В SHA256SUMS.txt не найден хэш для ${safeName}.`);
    }
  }

  fs.mkdirSync(destDir, { recursive: true });
  const targetPath = path.join(destDir, `${Date.now()}-${safeName}`);
  const report = (payload) => {
    if (typeof onProgress === 'function') {
      onProgress(payload);
    }
  };

  report({ stage: 'downloading', received: 0, total: 0, percent: 0 });
  const response = await fetchImpl(installerUrl, {
    headers: { 'User-Agent': 'Wakizashi' },
    redirect: 'follow',
    signal,
  });
  if (!response.ok) {
    throw new Error(`Ошибка загрузки установщика Wakizashi (HTTP ${response.status}).`);
  }

  const total = Number(response.headers.get('content-length')) || 0;
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(targetPath);
  let received = 0;

  try {
    const reader = response.body.getReader();
    while (true) {
      if (signal && signal.aborted) {
        throw new Error('Загрузка обновления отменена.');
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
    fs.rmSync(targetPath, { force: true });
    throw err;
  }

  const digest = hash.digest('hex').toLowerCase();
  if (digest !== targetHash) {
    fs.rmSync(targetPath, { force: true });
    throw new Error('Контрольная сумма SHA-256 установщика Wakizashi не совпала.');
  }

  report({ stage: 'done', filePath: targetPath, received, total: received, percent: 100 });
  return {
    ok: true,
    filePath: targetPath,
    sha256: digest,
    size: received,
  };
}

module.exports = {
  APP_RELEASES_API_URL,
  compareSemver,
  parseChecksumsTxt,
  isAllowedDownloadUrl,
  checkAppUpdate,
  downloadAppUpdate,
};
