const net = require('net');
const fs = require('fs');
const path = require('path');
const { exec, spawn } = require('child_process');
const { API_DIR } = require('./paths');

const API_HEALTH_URL = 'http://localhost:4000/api/health';
const POSTGRES_PORT = 5432;

let apiProcess = null;

function checkTcpPort(port, host = '127.0.0.1', timeoutMs = 1000) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
    socket.connect(port, host);
  });
}

async function pollUntil(checkFn, { intervalMs, timeoutMs, onTick }) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await checkFn()) return true;
    onTick?.();
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return false;
}

// Postgres.app zaten çalışıyorsa anında geçer. Çalışmıyorsa "open -a Postgres"
// ile başlatmayı dener — bu Finder'da çift tıklamakla aynı şey, sunucunun
// gerçekten ayağa kalkacağının garantisi yok, sadece uygulamayı açar.
async function ensurePostgres(onStatus) {
  onStatus('Veritabanı kontrol ediliyor...');
  if (await checkTcpPort(POSTGRES_PORT)) {
    onStatus('Veritabanı hazır.');
    return true;
  }

  onStatus('Postgres.app başlatılıyor...');
  await new Promise((resolve) => exec('open -a Postgres', () => resolve()));

  onStatus('Veritabanı başlatılıyor...');
  const ok = await pollUntil(() => checkTcpPort(POSTGRES_PORT), {
    intervalMs: 1000,
    timeoutMs: 20000,
  });

  onStatus(ok ? 'Veritabanı hazır.' : 'Veritabanına ulaşılamadı.');
  return ok;
}

function apiLogStream() {
  const logDir = require('electron').app.getPath('logs');
  fs.mkdirSync(logDir, { recursive: true });
  return fs.createWriteStream(path.join(logDir, 'api.log'), { flags: 'a' });
}

async function ensureApiServer(onStatus) {
  onStatus('API sunucusu kontrol ediliyor...');

  if (await checkApiHealth()) {
    onStatus('API sunucusu hazır.');
    return true;
  }

  onStatus('API sunucusu başlatılıyor...');
  const log = apiLogStream();
  // Sistem PATH'inde `node` bulunamayabilir (paketlenmiş .app Finder'dan
  // çift tıklamayla açıldığında PATH kısıtlı olabilir) — bunun yerine
  // Electron'un kendi gömülü Node çalışma zamanı kullanılıyor.
  apiProcess = spawn(process.execPath, ['server.js'], {
    cwd: API_DIR,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  });
  apiProcess.stdout.on('data', (d) => log.write(`[out] ${d}`));
  apiProcess.stderr.on('data', (d) => log.write(`[err] ${d}`));
  apiProcess.on('exit', (code) => log.write(`[exit] code=${code}\n`));

  const ok = await pollUntil(checkApiHealth, { intervalMs: 500, timeoutMs: 15000 });
  onStatus(ok ? 'API sunucusu hazır.' : 'API sunucusuna ulaşılamadı.');
  return ok;
}

async function checkApiHealth() {
  try {
    const res = await fetch(API_HEALTH_URL);
    if (!res.ok) return false;
    const data = await res.json();
    return data.status === 'ok';
  } catch {
    return false;
  }
}

function stopApiServer() {
  if (apiProcess && !apiProcess.killed) {
    apiProcess.kill('SIGTERM');
    apiProcess = null;
  }
}

module.exports = { ensurePostgres, ensureApiServer, stopApiServer };
