const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { config } = require('./config');

// Electron sürümündeki src/orchestrator.js'in web karşılığı: API çalışmıyorsa
// ve SWANTOWER_API_DIR ayarlıysa `node server.js` ile başlatır.
let apiProcess = null;

async function apiHealthy() {
  try {
    const res = await fetch(`${config.apiUrl}/api/health`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return false;
    const data = await res.json();
    return data.status === 'ok';
  } catch {
    return false;
  }
}

async function ensureApi() {
  if (await apiHealthy()) {
    console.log(`API hazır: ${config.apiUrl}`);
    return true;
  }
  if (!config.apiDir) {
    console.warn(`UYARI: API'ye ulaşılamadı (${config.apiUrl}). SwanTower API'sini başlatın veya SWANTOWER_API_DIR ayarlayın.`);
    return false;
  }

  console.log(`API başlatılıyor: ${config.apiDir}`);
  fs.mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
  const log = fs.createWriteStream(path.join(config.dataDir, 'api.log'), { flags: 'a' });
  apiProcess = spawn(process.execPath, ['server.js'], { cwd: config.apiDir, env: process.env });
  apiProcess.stdout.on('data', (d) => log.write(`[out] ${d}`));
  apiProcess.stderr.on('data', (d) => log.write(`[err] ${d}`));
  apiProcess.on('exit', (code) => log.write(`[exit] code=${code}\n`));

  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (await apiHealthy()) {
      console.log('API hazır.');
      return true;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  console.warn(`UYARI: API 15 sn içinde ayağa kalkmadı. Ayrıntılar: ${path.join(config.dataDir, 'api.log')}`);
  return false;
}

function stopApi() {
  if (apiProcess && !apiProcess.killed) apiProcess.kill('SIGTERM');
  apiProcess = null;
}

module.exports = { ensureApi, stopApi, apiHealthy };
