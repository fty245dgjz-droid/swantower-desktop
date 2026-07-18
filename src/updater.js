const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { autoUpdater } = require('electron-updater');

// Yeni bir sürüm yayınlandığında (GitHub Releases üzerinden) kullanıcı
// hiçbir şey yapmadan indirilir; indirme bitince yerel bildirim + yeniden
// başlatma ile kurulur. İlk sürümde (henüz hiç GitHub release yokken) bu
// sessizce "güncelleme yok" der — hata fırlatmaz.
function logStream() {
  const logDir = app.getPath('logs');
  fs.mkdirSync(logDir, { recursive: true });
  return fs.createWriteStream(path.join(logDir, 'updater.log'), { flags: 'a' });
}

function initAutoUpdate() {
  const log = logStream();
  const write = (msg) => log.write(`[${new Date().toISOString()}] ${msg}\n`);

  autoUpdater.on('checking-for-update', () => write('Güncelleme kontrol ediliyor...'));
  autoUpdater.on('update-available', (info) => write(`Güncelleme bulundu: v${info.version}`));
  autoUpdater.on('update-not-available', () => write('Güncelleme yok, uygulama güncel.'));
  autoUpdater.on('error', (err) => write(`Güncelleme hatası: ${err?.message || err}`));
  autoUpdater.on('download-progress', (p) => write(`İndiriliyor: %${Math.round(p.percent)}`));
  autoUpdater.on('update-downloaded', (info) => write(`İndirildi: v${info.version} — yeniden başlatınca kurulacak.`));

  autoUpdater.checkForUpdatesAndNotify().catch((err) => write(`checkForUpdatesAndNotify hata: ${err?.message || err}`));
}

module.exports = { initAutoUpdate };
