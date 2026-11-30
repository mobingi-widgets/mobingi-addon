// the host's own windows (the widget, the settings) - one channel for its commands, one for "something changed"
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('host', {
  do: (cmd, arg) => ipcRenderer.invoke('host', cmd, arg),
  onChange: (fn) => ipcRenderer.on('host-changed', () => fn()),
});
