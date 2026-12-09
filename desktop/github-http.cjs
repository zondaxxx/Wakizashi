'use strict';

const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');
const { execFile } = require('node:child_process');

function getSystemCurlPath(env = process.env) {
  const sysRoot = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
  return path.win32.join(sysRoot, 'System32', 'curl.exe');
}

function parseTagFromReleaseLocation(locationUrl) {
  const raw = String(locationUrl || '').trim();
  if (!raw) return { tagName: '', noReleases: false };
  const tagMatch = raw.match(/\/releases\/tag\/([^/?#]+)/i);
  if (tagMatch && tagMatch[1]) {
    try {
      return { tagName: decodeURIComponent(tagMatch[1]), noReleases: false };
    } catch {
      return { tagName: tagMatch[1], noReleases: false };
    }
  }
  if (/\/releases\/?(?:[?#].*)?$/i.test(raw)) {
    return { tagName: '', noReleases: true };
  }
  return { tagName: '', noReleases: false };
}

function formatNetworkError(err, fallbackMsg = 'Не удалось подключиться к GitHub.') {
  const raw = err ? String(err.message || err) : '';
  if (!raw || /^fetch failed$/i.test(raw.trim())) {
    const cause = err && err.cause ? err.cause.code || err.cause.message || '' : '';
    return cause
      ? `${fallbackMsg} (${cause})`
      : `${fallbackMsg} Проверьте интернет, DNS или отключите системный прокси.`;
  }
  return raw;
}

function httpsRequestDirect(
  urlStr,
  {
    headers = {},
    timeoutMs = 10000,
    followRedirects = false,
    maxRedirects = 4,
    signal = null,
    _redirectsLeft = maxRedirects,
  } = {}
) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      const err = new Error('Операция отменена.');
      err.name = 'AbortError';
      reject(err);
      return;
    }

    let u;
    try {
      u = new URL(String(urlStr));
    } catch (err) {
      reject(err);
      return;
    }

    let settled = false;
    let req = null;
    let timer = null;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (req) {
        try {
          req.destroy();
        } catch {
          // ignore
        }
      }
      reject(err);
    };

    const onAbort = () => {
      const err = new Error('Операция отменена.');
      err.name = 'AbortError';
      fail(err);
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        fail(new Error('Истекло время ожидания ответа GitHub.'));
      }, timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
    }

    try {
      req = https.request(
        {
          protocol: u.protocol,
          hostname: u.hostname,
          port: u.port || 443,
          path: `${u.pathname}${u.search}`,
          method: 'GET',
          family: 4,
          agent: false,
          headers: {
            'User-Agent': 'Wakizashi',
            ...headers,
          },
        },
        (res) => {
          const status = Number(res.statusCode) || 0;
          const location = res.headers && res.headers.location ? String(res.headers.location) : '';
          if (followRedirects && status >= 300 && status < 400 && location && _redirectsLeft > 0) {
            res.resume();
            settled = true;
            cleanup();
            const nextUrl = new URL(location, u).toString();
            httpsRequestDirect(nextUrl, {
              headers,
              timeoutMs,
              followRedirects,
              maxRedirects,
              signal,
              _redirectsLeft: _redirectsLeft - 1,
            }).then(resolve, reject);
            return;
          }

          const chunks = [];
          res.on('data', (chunk) => chunks.push(chunk));
          res.on('end', () => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve({
              ok: status >= 200 && status < 300,
              status,
              headers: res.headers || {},
              body: Buffer.concat(chunks).toString('utf8'),
              redirectedUrl: location ? new URL(location, u).toString() : '',
            });
          });
          res.on('error', fail);
        }
      );
      req.on('error', fail);
      req.end();
    } catch (err) {
      fail(err);
    }
  });
}

function execFileWithSignal(execFileImpl, cmd, args, { timeoutMs = 15000, env = process.env, signal = null } = {}) {
  return new Promise((resolve) => {
    if (signal && signal.aborted) {
      resolve({ ok: false, code: 1, stdout: '', stderr: '', aborted: true, error: 'Отменено' });
      return;
    }
    let child = null;
    const onAbort = () => {
      if (child) {
        try {
          child.kill();
        } catch {
          // ignore
        }
      }
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    try {
      child = execFileImpl(
        cmd,
        args,
        { windowsHide: true, timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024, env },
        (err, stdout, stderr) => {
          if (signal) signal.removeEventListener('abort', onAbort);
          resolve({
            ok: !err,
            code: err && typeof err.code === 'number' ? err.code : err ? 1 : 0,
            stdout: String(stdout || ''),
            stderr: String(stderr || ''),
            aborted: Boolean(signal && signal.aborted),
            error: err ? err.message : '',
          });
        }
      );
    } catch (err) {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve({
        ok: false,
        code: 1,
        stdout: '',
        stderr: '',
        aborted: false,
        error: err ? err.message : 'execFile error',
      });
    }
  });
}

async function curlCheckRedirectWin32(
  urlStr,
  { timeoutMs = 10000, env = process.env, execFileImpl = execFile, signal = null } = {}
) {
  const curlPath = getSystemCurlPath(env);
  const maxSecs = Math.max(3, Math.ceil(timeoutMs / 1000));
  const res = await execFileWithSignal(
    execFileImpl,
    curlPath,
    [
      '--disable',
      '--silent',
      '--head',
      '--noproxy',
      '*',
      '--connect-timeout',
      '5',
      '--max-time',
      String(maxSecs),
      '--output',
      'NUL',
      '--write-out',
      '%{http_code}\t%{redirect_url}',
      urlStr,
    ],
    { timeoutMs: timeoutMs + 1500, env, signal }
  );
  if (!res.ok) {
    return { ok: false, status: 0, redirectUrl: '', error: res.stderr || res.error || 'curl failed' };
  }
  const [codeStr, redirectUrl = ''] = res.stdout.trim().split('\t');
  const status = parseInt(codeStr, 10) || 0;
  return {
    ok: status >= 200 && status < 400,
    status,
    redirectUrl: redirectUrl.trim(),
    error: status === 0 ? 'Пустой ответ curl' : null,
  };
}

async function curlGetTextWin32(
  urlStr,
  {
    timeoutMs = 12000,
    followRedirects = true,
    acceptHeader = '',
    env = process.env,
    execFileImpl = execFile,
    signal = null,
  } = {}
) {
  const curlPath = getSystemCurlPath(env);
  const maxSecs = Math.max(4, Math.ceil(timeoutMs / 1000));
  const args = [
    '--disable',
    '--silent',
    '--show-error',
    '--noproxy',
    '*',
    '--connect-timeout',
    '5',
    '--max-time',
    String(maxSecs),
    '-A',
    'Wakizashi',
  ];
  if (acceptHeader) args.push('-H', `Accept: ${acceptHeader}`);
  if (followRedirects) args.push('--location');
  args.push('--write-out', '\n__WAK_CODE__:%{http_code}', urlStr);

  const res = await execFileWithSignal(execFileImpl, curlPath, args, {
    timeoutMs: timeoutMs + 2000,
    env,
    signal,
  });
  if (!res.ok) {
    return { ok: false, status: 0, body: '', error: res.stderr || res.error || 'curl failed' };
  }
  const markerIdx = res.stdout.lastIndexOf('\n__WAK_CODE__:');
  if (markerIdx === -1) {
    return { ok: true, status: 200, body: res.stdout, error: null };
  }
  const body = res.stdout.slice(0, markerIdx);
  const status = parseInt(res.stdout.slice(markerIdx + '\n__WAK_CODE__:'.length).trim(), 10) || 0;
  return {
    ok: status >= 200 && status < 300,
    status,
    body,
    error: status >= 200 && status < 300 ? null : `HTTP ${status}`,
  };
}

async function curlDownloadFileWin32(
  urlStr,
  destPath,
  { timeoutMs = 180000, env = process.env, execFileImpl = execFile, signal = null } = {}
) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const curlPath = getSystemCurlPath(env);
  const maxSecs = Math.max(30, Math.ceil(timeoutMs / 1000));
  const res = await execFileWithSignal(
    execFileImpl,
    curlPath,
    [
      '--disable',
      '--silent',
      '--show-error',
      '--fail',
      '--location',
      '--noproxy',
      '*',
      '--connect-timeout',
      '10',
      '--max-time',
      String(maxSecs),
      '-A',
      'Wakizashi',
      '--output',
      destPath,
      urlStr,
    ],
    { timeoutMs: timeoutMs + 3000, env, signal }
  );
  if (!res.ok || !fs.existsSync(destPath)) {
    fs.rmSync(destPath, { force: true });
    throw new Error((res.stderr || res.error || 'Не удалось скачать файл через curl.exe').trim());
  }
  return destPath;
}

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

async function resolveGithubLatestRelease({
  owner,
  repo,
  fetchImpl = global.fetch,
  useFallback = fetchImpl === global.fetch,
  timeoutMs = 15000,
  signal = null,
  platform = process.platform,
  env = process.env,
  execFileImpl = execFile,
  httpsRequestImpl = httpsRequestDirect,
} = {}) {
  const apiUrl = `https://api.github.com/repos/${owner}/${repo}/releases/latest`;
  const webLatestUrl = `https://github.com/${owner}/${repo}/releases/latest`;
  const headers = {
    'User-Agent': 'Wakizashi',
    Accept: 'application/vnd.github+json',
  };

  if (!useFallback) {
    if (typeof fetchImpl !== 'function') {
      throw new Error('HTTP-клиент недоступен в этой среде.');
    }
    const response = await fetchWithTimeout(
      fetchImpl,
      apiUrl,
      { headers, signal },
      timeoutMs
    );
    if (!response.ok) {
      throw new Error(`Ошибка проверки GitHub (HTTP ${response.status}).`);
    }
    const data = await response.json();
    return { source: 'api', data, noReleases: false };
  }

  let lastError = null;
  let lastHttpStatus = 0;

  // 1. Try fetchImpl on API (skipped or fast-failed cleanly if offline / rate-limited)
  if (typeof fetchImpl === 'function') {
    try {
      const response = await fetchWithTimeout(
        fetchImpl,
        apiUrl,
        { headers, signal },
        Math.min(timeoutMs, 8000)
      );
      if (response.ok) {
        const data = await response.json();
        if (data && data.tag_name) {
          return { source: 'api', data, noReleases: false };
        }
      } else {
        lastHttpStatus = response.status;
      }
    } catch (err) {
      if (signal && signal.aborted) throw err;
      lastError = err;
    }
  }

  // 2. Try direct IPv4 node:https (ignores broken HTTP_PROXY / IPv6 issues)
  if (fetchImpl === global.fetch || httpsRequestImpl !== httpsRequestDirect) {
    try {
      const directRes = await httpsRequestImpl(apiUrl, {
        headers,
        timeoutMs: Math.min(timeoutMs, 8000),
        followRedirects: false,
        signal,
      });
      if (directRes.ok) {
        const data = JSON.parse(directRes.body);
        if (data && data.tag_name) {
          return { source: 'api-direct', data, noReleases: false };
        }
      } else if (directRes.status) {
        lastHttpStatus = directRes.status;
      }
    } catch (err) {
      if (signal && signal.aborted) throw err;
      lastError = err;
    }
  }

  // 3. Fallback to non-rate-limited web redirect: https://github.com/<owner>/<repo>/releases/latest
  if (typeof fetchImpl === 'function') {
    try {
      const webRes = await fetchWithTimeout(
        fetchImpl,
        webLatestUrl,
        { headers: { 'User-Agent': 'Wakizashi' }, redirect: 'manual', signal },
        Math.min(timeoutMs, 8000)
      );
      const loc =
        (webRes.headers && typeof webRes.headers.get === 'function'
          ? webRes.headers.get('location')
          : webRes.headers?.location) ||
        webRes.url ||
        '';
      const parsed = parseTagFromReleaseLocation(loc);
      if (parsed.tagName) {
        return {
          source: 'web-redirect',
          noReleases: false,
          data: {
            tag_name: parsed.tagName,
            html_url: `https://github.com/${owner}/${repo}/releases/tag/${encodeURIComponent(parsed.tagName)}`,
            published_at: '',
            body: '',
            assets: [],
          },
        };
      }
      if (parsed.noReleases) {
        return {
          source: 'web-redirect',
          noReleases: true,
          data: {
            tag_name: '',
            html_url: `https://github.com/${owner}/${repo}/releases`,
            published_at: '',
            body: '',
            assets: [],
          },
        };
      }
    } catch (err) {
      if (signal && signal.aborted) throw err;
      lastError = err;
    }
  }

  if (fetchImpl === global.fetch || httpsRequestImpl !== httpsRequestDirect) {
    try {
      const directWeb = await httpsRequestImpl(webLatestUrl, {
        headers: { 'User-Agent': 'Wakizashi' },
        timeoutMs: Math.min(timeoutMs, 8000),
        followRedirects: false,
        signal,
      });
      const parsed = parseTagFromReleaseLocation(directWeb.redirectedUrl);
      if (parsed.tagName) {
        return {
          source: 'web-redirect-direct',
          noReleases: false,
          data: {
            tag_name: parsed.tagName,
            html_url: `https://github.com/${owner}/${repo}/releases/tag/${encodeURIComponent(parsed.tagName)}`,
            published_at: '',
            body: '',
            assets: [],
          },
        };
      }
      if (parsed.noReleases) {
        return {
          source: 'web-redirect-direct',
          noReleases: true,
          data: {
            tag_name: '',
            html_url: `https://github.com/${owner}/${repo}/releases`,
            published_at: '',
            body: '',
            assets: [],
          },
        };
      }
    } catch (err) {
      if (signal && signal.aborted) throw err;
      lastError = err;
    }
  }

  // 4. Windows final fallback: C:\Windows\System32\curl.exe --noproxy * (Schannel TLS + bypasses proxy)
  if (platform === 'win32') {
    const curlWeb = await curlCheckRedirectWin32(webLatestUrl, {
      timeoutMs: Math.min(timeoutMs, 9000),
      env,
      execFileImpl,
      signal,
    });
    const parsed = parseTagFromReleaseLocation(curlWeb.redirectUrl);
    if (parsed.tagName) {
      return {
        source: 'win32-curl',
        noReleases: false,
        data: {
          tag_name: parsed.tagName,
          html_url: `https://github.com/${owner}/${repo}/releases/tag/${encodeURIComponent(parsed.tagName)}`,
          published_at: '',
          body: '',
          assets: [],
        },
      };
    }
    if (parsed.noReleases) {
      return {
        source: 'win32-curl',
        noReleases: true,
        data: {
          tag_name: '',
          html_url: `https://github.com/${owner}/${repo}/releases`,
          published_at: '',
          body: '',
          assets: [],
        },
      };
    }
  }

  if (lastHttpStatus > 0) {
    throw new Error(`Ошибка проверки GitHub (HTTP ${lastHttpStatus}).`);
  }
  throw new Error(formatNetworkError(lastError, 'Не удалось проверить обновления на GitHub.'));
}

module.exports = {
  parseTagFromReleaseLocation,
  formatNetworkError,
  httpsRequestDirect,
  curlCheckRedirectWin32,
  curlGetTextWin32,
  curlDownloadFileWin32,
  fetchWithTimeout,
  resolveGithubLatestRelease,
};
