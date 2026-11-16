const fs = require('fs');
const path = require('path');

// web/.env varsa yükle (Node 20.12+ yerleşik; ek paket gerekmez).
const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const env = process.env;
const bool = (v, def) => (v === undefined || v === '' ? def : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));
const int = (v, def) => (v === undefined || v === '' ? def : parseInt(v, 10));

const tlsEnabled = Boolean(env.TLS_CERT_FILE && env.TLS_KEY_FILE);

const config = {
  host: env.HOST || '127.0.0.1',
  port: int(env.PORT, 8443),

  // Electron sürümündeki src/paths.js ile aynı varsayılan yerler.
  webDist: env.SWANTOWER_WEB_DIST || '/Users/rational/Documents/claud dosyasi/swantower-web/dist',
  apiDir: env.SWANTOWER_API_DIR || '', // doluysa API kapalıyken otomatik başlatılır
  apiUrl: (env.SWANTOWER_API_URL || 'http://127.0.0.1:4000').replace(/\/$/, ''),

  dataDir: env.SWANTOWER_DATA_DIR || path.join(__dirname, '..', 'data'),

  // Oturum çerezini imzalamak + TOTP sırlarını diskte şifrelemek için.
  // `node cli.js gen-key` ile üretin.
  sessionSecret: env.SESSION_SECRET || '',
  encryptionKey: env.SWANTOWER_SECRET_KEY || '',

  tls: tlsEnabled ? { cert: env.TLS_CERT_FILE, key: env.TLS_KEY_FILE } : null,
  // Caddy / nginx / Cloudflare Tunnel gibi bir HTTPS ters vekil arkasındaysanız 1 yapın.
  trustProxy: int(env.TRUST_PROXY, 0),
  // HTTPS üzerinden sunuluyorsa (doğrudan TLS veya ters vekil) çerez yalnızca HTTPS'te gider.
  cookieSecure: bool(env.COOKIE_SECURE, tlsEnabled || int(env.TRUST_PROXY, 0) > 0),

  idleTimeoutMin: int(env.SESSION_IDLE_MINUTES, 30),
  absoluteTimeoutHours: int(env.SESSION_MAX_HOURS, 12),

  maxFailedAttempts: int(env.MAX_FAILED_ATTEMPTS, 5),
  lockoutMinutes: int(env.LOCKOUT_MINUTES, 15),

  injectLogoutButton: bool(env.SWANTOWER_LOGOUT_BUTTON, true),
  issuer: env.TOTP_ISSUER || 'SwanTower',
};

function assertServerConfig() {
  const problems = [];
  if (config.sessionSecret.length < 32) problems.push('SESSION_SECRET en az 32 karakter olmalı.');
  if (!/^[0-9a-f]{64}$/i.test(config.encryptionKey)) problems.push('SWANTOWER_SECRET_KEY 64 haneli hex olmalı.');
  if (problems.length) {
    console.error('Yapılandırma hatası:\n  - ' + problems.join('\n  - '));
    console.error('Anahtar üretmek için: node cli.js gen-key  (çıktıyı web/.env dosyasına yapıştırın)');
    process.exit(1);
  }
  if (config.host !== '127.0.0.1' && config.host !== 'localhost' && !config.cookieSecure) {
    console.warn('UYARI: Sunucu ağa açık ama HTTPS yok. Şifre ve 2FA kodları şifresiz gider. TLS veya HTTPS ters vekil kullanın.');
  }
}

module.exports = { config, assertServerConfig };
