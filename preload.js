const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  init: () => ipcRenderer.invoke('init'),
  saveTasks: (t) => ipcRenderer.send('tasks:save', t),
  saveSettings: (p) => ipcRenderer.invoke('settings:save', p),
  resize: (w, h) => ipcRenderer.send('win:resize', { w, h }),
  hide: () => ipcRenderer.send('win:hide'),
  exportData: () => ipcRenderer.invoke('data:export'),
  importData: () => ipcRenderer.invoke('data:import'),
  on: (ch, fn) => ipcRenderer.on(ch, (_e, ...a) => fn(...a))
});
