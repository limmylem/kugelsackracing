// The launcher page's only way to the app (main.js): a few named requests, nothing else.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcher', {
  info: () => ipcRenderer.invoke('launcher:info'),
  status: () => ipcRenderer.invoke('launcher:status'),
  news: () => ipcRenderer.invoke('launcher:news'),
  update: () => ipcRenderer.invoke('launcher:update'),
  play: () => ipcRenderer.invoke('launcher:play'),
  set: patch => ipcRenderer.invoke('launcher:set', patch),
  open: url => ipcRenderer.invoke('launcher:open', url),
  clear: () => ipcRenderer.invoke('launcher:clear'),
  onGameClosed: fn => ipcRenderer.on('game-closed', () => fn()),
});
