const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  saveFile: (opts) => ipcRenderer.invoke('app:save-file', opts),
  openDevTools: () => ipcRenderer.invoke('app:open-devtools'),
  onSelectHidDevice: (handler) => {
    const fn = (_event, devices) => handler(devices);
    ipcRenderer.on('hid:select-device', fn);
    return () => ipcRenderer.removeListener('hid:select-device', fn);
  },
  sendSelectedHidDevice: (deviceId) => {
    ipcRenderer.send('hid:device-selected', deviceId);
  },
});
