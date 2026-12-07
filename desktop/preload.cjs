'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('zapretApi', {
  init: () => ipcRenderer.invoke('zapret:init'),
  saveConfig: (patch) => ipcRenderer.invoke('zapret:saveConfig', patch),
  setCompact: (enabled) => ipcRenderer.invoke('zapret:setCompact', enabled),
  getAutostart: () => ipcRenderer.invoke('zapret:getAutostart'),
  setAutostart: (enabled) => ipcRenderer.invoke('zapret:setAutostart', enabled),
  runHealthCheck: (opts) => ipcRenderer.invoke('zapret:runHealthCheck', opts),
  scanConflicts: () => ipcRenderer.invoke('zapret:scanConflicts'),
  exportReport: (payload) => ipcRenderer.invoke('zapret:exportReport', payload),
  checkUpdates: () => ipcRenderer.invoke('zapret:checkUpdates'),
  previewArgs: (opts) => ipcRenderer.invoke('zapret:previewArgs', opts),
  exportConfig: () => ipcRenderer.invoke('zapret:exportConfig'),
  importConfig: () => ipcRenderer.invoke('zapret:importConfig'),
  browseFolder: () => ipcRenderer.invoke('zapret:browseFolder'),
  validateFolder: (folderPath) => ipcRenderer.invoke('zapret:validateFolder', folderPath),
  relaunchAdmin: () => ipcRenderer.invoke('zapret:relaunchAdmin'),
  downloadFlowseal: (version) => ipcRenderer.invoke('zapret:downloadFlowseal', version),
  activateRelease: (version) => ipcRenderer.invoke('zapret:activateRelease', version),
  cancelDownload: () => ipcRenderer.invoke('zapret:cancelDownload'),
  probeYtimg: () => ipcRenderer.invoke('zapret:probeYtimg'),
  getYtimgStatus: () => ipcRenderer.invoke('zapret:getYtimgStatus'),
  applyYtimgFix: (ip) => ipcRenderer.invoke('zapret:applyYtimgFix', ip),
  clearYtimgFix: () => ipcRenderer.invoke('zapret:clearYtimgFix'),
  getUserLists: (folderPath) => ipcRenderer.invoke('zapret:getUserLists', folderPath),
  saveUserLists: (payload) => ipcRenderer.invoke('zapret:saveUserLists', payload),
  getDnsStatus: () => ipcRenderer.invoke('zapret:getDnsStatus'),
  probeDns: () => ipcRenderer.invoke('zapret:probeDns'),
  applyDns: (payload) => ipcRenderer.invoke('zapret:applyDns', payload),
  start: (opts) => ipcRenderer.invoke('zapret:start', opts),
  autotest: (opts) => ipcRenderer.invoke('zapret:autotest', opts),
  restart: () => ipcRenderer.invoke('zapret:restart'),
  pause: (reason) => ipcRenderer.invoke('zapret:pause', reason),
  resume: () => ipcRenderer.invoke('zapret:resume'),
  switchStrategy: (strategy) => ipcRenderer.invoke('zapret:switchStrategy', strategy),
  quickCheck: (opts) => ipcRenderer.invoke('zapret:quickCheck', opts),
  resetNetwork: () => ipcRenderer.invoke('zapret:resetNetwork'),
  autoFix: (opts) => ipcRenderer.invoke('zapret:autoFix', opts),
  checkAppUpdate: () => ipcRenderer.invoke('zapret:checkAppUpdate'),
  installAppUpdate: (payload) => ipcRenderer.invoke('zapret:installAppUpdate', payload),
  stop: () => ipcRenderer.invoke('zapret:stop'),
  windowAction: (action) => ipcRenderer.invoke('zapret:window', action),
  onEvent: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('zapret:event', listener);
    return () => ipcRenderer.removeListener('zapret:event', listener);
  },
});
