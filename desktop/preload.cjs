const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("pixoo64", {
  checkUpdate: () => ipcRenderer.invoke("pixoo64:check-update"),
  openRelease: () => ipcRenderer.invoke("pixoo64:open-release"),
  discover: () => ipcRenderer.invoke("pixoo64:discover"),
  onlineClocks: (deviceId) => ipcRenderer.invoke("pixoo64:online-clocks", deviceId),
  reviewHistory: (deviceId, clockId) => ipcRenderer.invoke("pixoo64:review-history", deviceId, clockId),
  uploadWatchface: (deviceId, draft, options) => ipcRenderer.invoke("pixoo64:upload-watchface", deviceId, draft, options),
  selectClock: (address, hardware, token, clockId, onlyIfCurrent) =>
    ipcRenderer.invoke("pixoo64:select-clock", address, hardware, token, clockId, onlyIfCurrent),
  sendLoop: (address, frames, delay, hardware, token) => ipcRenderer.invoke("pixoo64:send-loop", address, frames, delay, hardware, token),
  sendPreview: (address, pixels, hardware, token) => ipcRenderer.invoke("pixoo64:send-preview", address, pixels, hardware, token)
});
