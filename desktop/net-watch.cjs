'use strict';

const os = require('node:os');

function computeNetworkFingerprint(interfaces = os.networkInterfaces()) {
  const keys = [];
  if (interfaces && typeof interfaces === 'object') {
    for (const [name, addrs] of Object.entries(interfaces)) {
      if (!Array.isArray(addrs)) continue;
      for (const addr of addrs) {
        if (!addr || addr.internal) continue;
        keys.push(
          `${name}|${addr.family || ''}|${addr.address || ''}|${addr.netmask || ''}`
        );
      }
    }
  }
  keys.sort();
  return {
    fingerprint: keys.join('\n'),
    keys,
  };
}

function createNetworkWatcher({
  pollIntervalMs = 3000,
  debounceMs = 3500,
  getInterfaces = os.networkInterfaces,
  onChange,
} = {}) {
  let pollTimer = null;
  let debounceTimer = null;
  let started = false;
  let settled = computeNetworkFingerprint(getInterfaces());
  let pendingSnapshot = null;

  function flushDebouncedChange() {
    debounceTimer = null;
    if (!started) return;
    const current = computeNetworkFingerprint(getInterfaces());
    if (current.fingerprint === settled.fingerprint) {
      pendingSnapshot = null;
      return;
    }

    const prevKeys = new Set(settled.keys);
    const nextKeys = new Set(current.keys);
    const added = current.keys.filter((k) => !prevKeys.has(k));
    const removed = settled.keys.filter((k) => !nextKeys.has(k));
    settled = current;
    pendingSnapshot = null;

    if (typeof onChange === 'function') {
      try {
        onChange({
          added,
          removed,
          fingerprint: current.fingerprint,
        });
      } catch {
        // never crash watcher loop
      }
    }
  }

  function pollOnce() {
    if (!started) return;
    let current;
    try {
      current = computeNetworkFingerprint(getInterfaces());
    } catch {
      return;
    }

    if (current.fingerprint === settled.fingerprint) {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
        pendingSnapshot = null;
      }
      return;
    }

    if (!pendingSnapshot || pendingSnapshot.fingerprint !== current.fingerprint) {
      pendingSnapshot = current;
      if (debounceTimer) {
        clearTimeout(debounceTimer);
      }
      debounceTimer = setTimeout(flushDebouncedChange, Math.max(0, debounceMs));
    }
  }

  function start() {
    if (started) return;
    started = true;
    try {
      settled = computeNetworkFingerprint(getInterfaces());
    } catch {
      settled = { fingerprint: '', keys: [] };
    }
    pendingSnapshot = null;
    if (pollIntervalMs > 0) {
      pollTimer = setInterval(pollOnce, pollIntervalMs);
      if (typeof pollTimer.unref === 'function') {
        pollTimer.unref();
      }
    }
  }

  function stop() {
    started = false;
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    pendingSnapshot = null;
  }

  function getFingerprint() {
    return settled.fingerprint;
  }

  return {
    start,
    stop,
    getFingerprint,
  };
}

module.exports = {
  computeNetworkFingerprint,
  createNetworkWatcher,
};
