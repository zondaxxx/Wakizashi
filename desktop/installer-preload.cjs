'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('installerApi', {
  init: () => ipcRenderer.invoke('installer:init'),
  browseDir: () => ipcRenderer.invoke('installer:browseDir'),
  startInstall: (opts) => ipcRenderer.invoke('installer:start', opts),
  cancelInstall: () => ipcRenderer.invoke('installer:cancel'),
  launchInstalled: (exePath) => ipcRenderer.invoke('installer:launch', exePath),
  windowAction: (action) => ipcRenderer.invoke('installer:window', action),
  onProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('installer:progress', listener);
    return () => ipcRenderer.removeListener('installer:progress', listener);
  },
});
