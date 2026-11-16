const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { authenticator } = require('otplib');
const { config } = require('./config');

// Google Authenticator varsayılanları: SHA1, 6 hane, 30 sn. ±1 adım saat kayması toleransı.
authenticator.options = { window: 1 };

const BCRYPT_ROUNDS = 12;
const MIN_PASSWORD_LENGTH = 12;
// Bilinmeyen kullanıcı adında da bcrypt süresi harcansın (kullanıcı adı tahminini zamanlamadan engeller).
const DUMMY_HASH = bcrypt.hashSync('swantower-dummy-password', BCRYPT_ROUNDS);

const usersFile = () => path.join(config.dataDir, 'users.json');

function key() {
  if (!/^[0-9a-f]{64}$/i.test(config.encryptionKey)) {
    throw new Error('SWANTOWER_SECRET_KEY ayarlı değil (64 haneli hex). `node cli.js gen-key` ile üretin.');
  }
  return Buffer.from(config.encryptionKey, 'hex');
}

// TOTP sırrı diskte AES-256-GCM ile şifreli durur; users.json çalınsa bile anahtar olmadan işe yaramaz.
function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
}

function decrypt(blob) {
  const [iv, tag, data] = blob.split('.').map((s) => Buffer.from(s, 'base64'));
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

function load() {
  try {
    return JSON.parse(fs.readFileSync(usersFile(), 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return { users: {} };
    throw err;
  }
}

function save(db) {
  fs.mkdirSync(config.dataDir, { recursive: true, mode: 0o700 });
  const tmp = `${usersFile()}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, usersFile());
}

function update(username, fn) {
  const db = load();
  const user = db.users[username];
  if (!user) throw new Error(`Kullanıcı bulunamadı: ${username}`);
  fn(user);
  save(db);
  return user;
}

const normalize = (u) => String(u || '').trim().toLowerCase();
const isValidUsername = (u) => /^[a-z0-9._-]{3,32}$/.test(u);

function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD_LENGTH) {
    return `Şifre en az ${MIN_PASSWORD_LENGTH} karakter olmalı.`;
  }
  return null;
}

function newTotpSecret() {
  return authenticator.generateSecret(20); // 160 bit
}

function otpauthUri(username, secret) {
  return authenticator.keyuri(username, config.issuer, secret);
}

function createUser(username, password, totpSecret) {
  const db = load();
  if (db.users[username]) throw new Error(`Kullanıcı zaten var: ${username}`);
  db.users[username] = {
    passwordHash: bcrypt.hashSync(password, BCRYPT_ROUNDS),
    totpSecret: encrypt(totpSecret),
    lastTotpStep: 0,
    failedAttempts: 0,
    lockedUntil: 0,
    createdAt: new Date().toISOString(),
  };
  save(db);
}

function deleteUser(username) {
  const db = load();
  delete db.users[username];
  save(db);
}

function isLocked(user) {
  return user.lockedUntil && user.lockedUntil > Date.now();
}

function registerFailure(username) {
  const db = load();
  const user = db.users[username];
  if (!user) return;
  user.failedAttempts = (user.failedAttempts || 0) + 1;
  if (user.failedAttempts >= config.maxFailedAttempts) {
    user.lockedUntil = Date.now() + config.lockoutMinutes * 60_000;
    user.failedAttempts = 0;
  }
  save(db);
}

// 1. adım: kullanıcı adı + şifre. Sonuç: { ok, reason }
async function verifyPassword(rawUsername, password) {
  const username = normalize(rawUsername);
  const user = load().users[username];
  const ok = await bcrypt.compare(String(password || ''), user ? user.passwordHash : DUMMY_HASH);
  if (!user) return { ok: false, reason: 'invalid' };
  if (isLocked(user)) return { ok: false, reason: 'locked' };
  if (!ok) {
    registerFailure(username);
    return { ok: false, reason: 'invalid' };
  }
  return { ok: true, username };
}

// 2. adım: Google Authenticator kodu. Aynı kod (zaman adımı) ikinci kez kabul edilmez.
function verifyTotp(username, rawToken) {
  const token = String(rawToken || '').replace(/\s+/g, '');
  const user = load().users[username];
  if (!user) return { ok: false, reason: 'invalid' };
  if (isLocked(user)) return { ok: false, reason: 'locked' };
  if (!/^\d{6}$/.test(token)) {
    registerFailure(username);
    return { ok: false, reason: 'invalid' };
  }

  const secret = decrypt(user.totpSecret);
  const delta = authenticator.checkDelta(token, secret);
  const step = Math.floor(Date.now() / 1000 / 30) + (delta ?? 0);
  if (delta === null || step <= (user.lastTotpStep || 0)) {
    registerFailure(username);
    return { ok: false, reason: 'invalid' };
  }

  update(username, (u) => {
    u.lastTotpStep = step;
    u.failedAttempts = 0;
    u.lockedUntil = 0;
    u.lastLoginAt = new Date().toISOString();
  });
  return { ok: true };
}

module.exports = {
  load,
  update,
  normalize,
  isValidUsername,
  validatePassword,
  newTotpSecret,
  otpauthUri,
  createUser,
  deleteUser,
  verifyPassword,
  verifyTotp,
  encrypt,
  decrypt,
  hashPassword: (pw) => bcrypt.hashSync(pw, BCRYPT_ROUNDS),
  authenticator,
};
