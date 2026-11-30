// the host's widget: the overlays' page API (window.widget - lock-ui.js and hitrects.js speak to it): ui -> main,
// feed <- main
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('widget', {
  ui: (action, arg) => ipcRenderer.send('ui', action, arg),
  onFeed: (fn) => ipcRenderer.on('feed', (_e, data) => fn(data)),
});
