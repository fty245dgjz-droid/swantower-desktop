const path = require('path');
const { app, BrowserWindow, ipcMain } = require('electron');
const express = require('express');
const { ensurePostgres, ensureApiServer, stopApiServer } = require('./src/orchestrator');
const { WEB_DIST } = require('./src/paths');
const { initAutoUpdate } = require('./src/updater');

const FRONTEND_PORT = 5679;

let win = null;
let frontendServerStarted = false;

function startStaticServer() {
  if (frontendServerStarted) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const staticApp = express();
    staticApp.use(express.static(WEB_DIST));
    staticApp.get('*', (req, res) => {
      res.sendFile(path.join(WEB_DIST, 'index.html'));
    });
    const server = staticApp.listen(FRONTEND_PORT, '127.0.0.1', () => {
      frontendServerStarted = true;
      resolve(server);
    });
    server.on('error', reject);
  });
}

function sendStatus(message) {
  win?.webContents.send('status', message);
}

async function boot() {
  const postgresOk = await ensurePostgres(sendStatus);
  if (!postgresOk) {
    win?.webContents.send('failed');
    return;
  }

  const apiOk = await ensureApiServer(sendStatus);
  if (!apiOk) {
    win?.webContents.send('failed');
    return;
  }

  sendStatus('Hazır!');
  await startStaticServer();
  win.loadURL(`http://127.0.0.1:${FRONTEND_PORT}`);

  // Uygulama tamamen açıldıktan sonra arka planda güncelleme kontrolü yap —
  // boot akışını (Postgres/API bekleme) hiç etkilemez.
  if (app.isPackaged) initAutoUpdate();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    title: 'SwanTower',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadFile(path.join(__dirname, 'loading.html')).then(boot);
}

ipcMain.on('retry', () => {
  boot();
});

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  stopApiServer();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  stopApiServer();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
