// Uçtan uca test: sahte API + sahte arayüz kurar, şifre + TOTP ile giriş akışını doğrular.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'swt-'));
fs.mkdirSync(path.join(tmp, 'dist'));
fs.writeFileSync(path.join(tmp, 'dist', 'index.html'), '<html><body>SWANTOWER-APP</body></html>');
fs.writeFileSync(path.join(tmp, 'dist', 'app.js'), 'console.log(1)');

const api = http.createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ path: req.url, user: req.headers['x-swantower-user'], cookie: req.headers.cookie || null }));
});

let base;
let server;
const SECRET_PW = 'dogru-sifre-123456';

test.before(async () => {
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  Object.assign(process.env, {
    SWANTOWER_WEB_DIST: path.join(tmp, 'dist'),
    SWANTOWER_API_URL: `http://127.0.0.1:${api.address().port}`,
    SWANTOWER_DATA_DIR: path.join(tmp, 'data'),
    SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
    SWANTOWER_SECRET_KEY: crypto.randomBytes(32).toString('hex'),
    MAX_FAILED_ATTEMPTS: '3',
  });
  const { buildApp } = require('../server');
  server = buildApp().listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
  server.close();
  api.close();
});

function client() {
  let cookie = '';
  return async (p, { method = 'GET', form, headers = {} } = {}) => {
    const h = { ...headers, cookie, origin: base };
    let body;
    if (form) {
      body = new URLSearchParams(form).toString();
      h['content-type'] = 'application/x-www-form-urlencoded';
    }
    const res = await fetch(base + p, { method, headers: h, body, redirect: 'manual' });
    const set = res.headers.getSetCookie?.() || [];
    if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    return res;
  };
}

test('kullanıcı oluştur, 2FA ile giriş, API proxy, replay ve kilitleme', async () => {
  const users = require('../src/users');
  const secret = users.newTotpSecret();
  users.createUser('ali', SECRET_PW, secret);
  const stored = JSON.parse(fs.readFileSync(path.join(tmp, 'data', 'users.json'), 'utf8'));
  assert.ok(!JSON.stringify(stored).includes(secret), 'TOTP sırrı diskte açık durmamalı');

  const c = client();
  // Girişsiz: sayfa → login'e yönlendir, API → 401, statik dosya → 401
  let r = await c('/', { headers: { accept: 'text/html' } });
  assert.strictEqual(r.status, 303);
  assert.strictEqual(r.headers.get('location'), '/auth/login');
  assert.strictEqual((await c('/api/x')).status, 401);
  assert.strictEqual((await c('/app.js')).status, 401);

  // Yanlış şifre
  r = await c('/auth/login', { method: 'POST', form: { username: 'ali', password: 'yanlis' } });
  assert.strictEqual(r.status, 401);

  // Doğru şifre → 2FA sayfası, ama henüz uygulamaya erişim yok
  r = await c('/auth/login', { method: 'POST', form: { username: 'ali', password: SECRET_PW } });
  assert.strictEqual(r.headers.get('location'), '/auth/2fa');
  assert.strictEqual((await c('/api/x')).status, 401, 'sadece şifre yetmemeli');

  r = await c('/auth/2fa', { method: 'POST', form: { code: '000000' } });
  assert.strictEqual(r.status, 401);

  const code = users.authenticator.generate(secret);
  r = await c('/auth/2fa', { method: 'POST', form: { code } });
  assert.strictEqual(r.headers.get('location'), '/');

  r = await c('/', { headers: { accept: 'text/html' } });
  const html = await r.text();
  assert.ok(html.includes('SWANTOWER-APP'));
  assert.ok(html.includes('/auth/assets/session.js'));
  assert.strictEqual((await c('/app.js')).status, 200);

  r = await c('/api/items?a=1', { headers: { cookie: 'other=1' } });
  const data = await r.json();
  assert.strictEqual(data.path, '/api/items?a=1');
  assert.strictEqual(data.user, 'ali');
  assert.ok(!String(data.cookie).includes('swantower'), 'oturum çerezi API\'ye sızmamalı');

  // Başka siteden POST reddedilir
  r = await fetch(base + '/api/items', { method: 'POST', headers: { origin: 'https://evil.example' }, redirect: 'manual' });
  assert.ok([401, 403].includes(r.status));

  // Çıkış
  r = await c('/auth/logout', { method: 'POST' });
  assert.strictEqual((await c('/api/x')).status, 401);

  // Aynı kod tekrar kullanılamaz (replay)
  const c2 = client();
  await c2('/auth/login', { method: 'POST', form: { username: 'ali', password: SECRET_PW } });
  r = await c2('/auth/2fa', { method: 'POST', form: { code } });
  assert.strictEqual(r.status, 401, 'kullanılmış kod reddedilmeli');

  // Başarılı giriş sayacı sıfırladı; replay = 1. hata. 2 hata daha → kilit (MAX_FAILED_ATTEMPTS=3)
  await c2('/auth/2fa', { method: 'POST', form: { code: '111111' } });
  await c2('/auth/2fa', { method: 'POST', form: { code: '222222' } });
  const c3 = client();
  r = await c3('/auth/login', { method: 'POST', form: { username: 'ali', password: SECRET_PW } });
  const body = await r.text();
  assert.ok(body.includes('kilitlendi'), 'hesap kilitlenmeli');
});
