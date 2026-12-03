'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const on = (ch) => (fn) => {
  const h = (_e, d) => fn(d);
  ipcRenderer.on(ch, h);
  return () => ipcRenderer.removeListener(ch, h);
};

contextBridge.exposeInMainWorld('kaguya', {
  getSettings: () => ipcRenderer.invoke('get-settings'),
  getDefaults: () => ipcRenderer.invoke('get-defaults'),
  pickModel: () => ipcRenderer.invoke('pick-model'),
  updateSettings: (patch) => ipcRenderer.send('update-settings', patch),
  setIgnoreMouse: (ignore) => ipcRenderer.send('set-ignore-mouse', !!ignore),
  dragStart: () => ipcRenderer.send('drag-start'),
  dragEnd: () => ipcRenderer.send('drag-end'),
  contextMenu: () => ipcRenderer.send('context-menu'),
  sendStatus: (st) => ipcRenderer.send('status', st),
  calibrate: () => ipcRenderer.send('calibrate'),
  openSettings: () => ipcRenderer.send('open-settings'),
  reloadAvatar: () => ipcRenderer.send('reload-avatar'),
  centerWindow: () => ipcRenderer.send('center-window'),
  setDebugFrame: (v) => ipcRenderer.send('debug-frame', !!v),
  onDebugFrame: on('debug-frame'),
  relaunch: () => ipcRenderer.send('relaunch'),
  openLog: () => ipcRenderer.send('open-log'),
  readVtubeJson: (modelPath) => ipcRenderer.invoke('read-vtube-json', modelPath),
  sendModelInfo: (info) => ipcRenderer.send('model-info', info),
  getModelInfo: () => ipcRenderer.invoke('get-model-info'),
  highlightMesh: (id) => ipcRenderer.send('highlight-mesh', id),
  reimportVts: () => ipcRenderer.send('reimport-vts'),
  onModelInfo: on('model-info'),
  onHighlightMesh: on('highlight-mesh'),
  onReimportVts: on('reimport-vts'),
  onRequestModelInfo: on('request-model-info'),
  toggleExpression: (file) => ipcRenderer.send('toggle-expression', file),
  clearExpressions: () => ipcRenderer.send('clear-expressions'),
  getHotkeys: () => ipcRenderer.invoke('get-hotkeys'),
  onHotkeys: on('hotkeys'),
  setIdle: (kind, file) => ipcRenderer.send('set-idle', kind, file),
  listMotions: (modelPath) => ipcRenderer.invoke('list-motions', modelPath),
  listExpressions: (modelPath) => ipcRenderer.invoke('list-expressions', modelPath),
  onPhoneFrame: on('phone-frame'),
  highlightTexture: (t) => ipcRenderer.send('highlight-texture', t),
  dumpDrawables: () => ipcRenderer.send('dump-drawables'),
  saveDump: (data) => ipcRenderer.send('save-dump', data),
  onHighlightTexture: on('highlight-texture'),
  onDumpDrawables: on('dump-drawables'),
  coreStatus: () => ipcRenderer.invoke('core-status'),
  pickCore: () => ipcRenderer.invoke('pick-core'),
  openCoreDownload: () => ipcRenderer.send('open-core-download'),
  onSettings: on('settings'),
  onStatus: on('status'),
  onCalibrate: on('calibrate'),
});
