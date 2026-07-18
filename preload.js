const { contextBridge, ipcRenderer } = require('electron');

// Sadece loading.html tarafından kullanılıyor — gerçek SwanTower arayüzü
// (statik sunucudan yüklenen sayfa) bu preload'u görmüyor, çünkü o ayrı
// bir yükleme (loadURL) ile açılıyor ve kendi context'inde çalışıyor.
contextBridge.exposeInMainWorld('swantower', {
  onStatus: (callback) => ipcRenderer.on('status', (_event, message) => callback(message)),
  onFailed: (callback) => ipcRenderer.on('failed', () => callback()),
  retry: () => ipcRenderer.send('retry'),
});
