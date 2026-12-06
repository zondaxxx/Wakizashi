'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { URL, fileURLToPath } = require('node:url');

function safeRealpath(fsImpl, pathApi, targetPath) {
  if (!fsImpl || !targetPath) return pathApi.resolve(targetPath);
  const realpathFn =
    typeof fsImpl.realpathSync?.native === 'function'
      ? fsImpl.realpathSync.native
      : typeof fsImpl.realpathSync === 'function'
      ? fsImpl.realpathSync
      : null;
  if (!realpathFn) return pathApi.resolve(targetPath);

  try {
    return realpathFn(targetPath);
  } catch {
    // When targetPath points inside an ASAR archive (e.g. ...\resources\app.asar\desktop\installer\installer.html),
    // native realpath may succeed on the .asar prefix (normalizing 8.3 short paths in %TEMP%).
    const lower = targetPath.toLowerCase();
    const asarMarker = `${pathApi.sep}app.asar${pathApi.sep}`;
    const idx = lower.indexOf(asarMarker);
    if (idx !== -1) {
      const asarFile = targetPath.slice(0, idx + `${pathApi.sep}app.asar`.length);
      const rest = targetPath.slice(idx + `${pathApi.sep}app.asar`.length);
      try {
        return realpathFn(asarFile) + rest;
      } catch {
        // ignore fallback failure
      }
    }
    return pathApi.resolve(targetPath);
  }
}

function fileUrlToLocalPath(parsedUrl, platform) {
  if (platform === process.platform) {
    return fileURLToPath(parsedUrl);
  }
  if (platform === 'win32') {
    let pathname = decodeURIComponent(parsedUrl.pathname || '');
    if (/^\/[A-Za-z]:/.test(pathname)) {
      pathname = pathname.slice(1);
    }
    const host = parsedUrl.hostname ? `//${parsedUrl.hostname}` : '';
    return `${host}${pathname}`.replace(/\//g, '\\');
  }
  return decodeURIComponent(parsedUrl.pathname || '');
}

/**
 * Checks whether a renderer frame URL refers to the same local HTML file as expectedPath.
 * Handles Windows drive-letter casing, URL encoding (e.g. Cyrillic usernames), query/hash,
 * and Windows 8.3 short paths via realpath canonicalization.
 */
function isSameLocalFileUrl(frameUrl, expectedPath, options = {}) {
  if (typeof frameUrl !== 'string' || !frameUrl || typeof expectedPath !== 'string' || !expectedPath) {
    return false;
  }

  const platform = options.platform || process.platform;
  const resolveRealpath =
    options.resolveRealpath !== undefined
      ? Boolean(options.resolveRealpath)
      : platform === process.platform;
  const pathApi = platform === 'win32' ? path.win32 : path.posix;
  const fsImpl = options.fsImpl || fs;

  let parsed;
  try {
    parsed = new URL(frameUrl);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'file:') {
    return false;
  }

  // Strip search/hash without mutating semantics.
  parsed.search = '';
  parsed.hash = '';

  let actualPath;
  try {
    actualPath = fileUrlToLocalPath(parsed, platform);
  } catch {
    return false;
  }

  let normActual = pathApi.resolve(actualPath);
  let normExpected = pathApi.resolve(expectedPath);

  if (resolveRealpath) {
    normActual = pathApi.resolve(safeRealpath(fsImpl, pathApi, normActual));
    normExpected = pathApi.resolve(safeRealpath(fsImpl, pathApi, normExpected));
  }

  if (platform === 'win32') {
    return normActual.toLowerCase() === normExpected.toLowerCase();
  }
  return normActual === normExpected;
}

module.exports = {
  isSameLocalFileUrl,
};
