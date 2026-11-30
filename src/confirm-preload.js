const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hhc', {
  onModel: (fn) => ipcRenderer.on('confirm', (_e, m) => fn(m)),
  act: (action, arg) => ipcRenderer.send('confirm-ui', action, arg),
});
