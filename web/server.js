const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const express = require('express');
const session = require('express-session');
const MemoryStore = require('memorystore')(session);
const helmet = require('helmet');
const { createProxyMiddleware } = require('http-proxy-middleware');

const { config, assertServerConfig } = require('./src/config');
const { authRouter, requireAuth, sameOrigin } = require('./src/auth');
const { ensureApi, stopApi } = require('./src/api-launcher');
const users = require('./src/users');

function buildApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', config.trustProxy);

  const cookieName = config.cookieSecure ? '__Host-swantower' : 'swantower.sid';
  app.set('sessionCookieName', cookieName);

  // Güvenlik başlıkları. SwanTower arayüzünün kendi script/stilleri bozulmasın diye
  // genel CSP kapalı (clickjacking X-Frame-Options: DENY ile engelleniyor); giriş sayfaları aşağıda sıkı CSP alır.
  app.use(
    helmet({
      contentSecurityPolicy: false,
      xFrameOptions: { action: 'deny' },
      // no-referrer olursa tarayıcı form POST'larında 'Origin: null' gönderir ve CSRF kontrolü girişi engeller.
      referrerPolicy: { policy: 'same-origin' },
      strictTransportSecurity: config.cookieSecure ? { maxAge: 31536000 } : false,
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(
    session({
      name: cookieName,
      secret: config.sessionSecret,
      store: new MemoryStore({ checkPeriod: 15 * 60_000 }),
      resave: false,
      saveUninitialized: false,
      rolling: false,
      cookie: {
        httpOnly: true,
        secure: config.cookieSecure,
        sameSite: 'strict',
        path: '/',
        maxAge: config.absoluteTimeoutHours * 3_600_000,
      },
    })
  );

  app.get('/healthz', (req, res) => res.json({ status: 'ok' }));

  app.use(
    '/auth',
    helmet.contentSecurityPolicy({
      useDefaults: false,
      directives: {
        defaultSrc: ["'none'"],
        styleSrc: ["'self'"],
        scriptSrc: ["'none'"],
        imgSrc: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
      },
    }),
    (req, res, next) => {
      res.set('Cache-Control', 'no-store');
      next();
    },
    authRouter()
  );

  // ---- Buradan sonrası yalnızca 2FA ile giriş yapmış kullanıcılara açık ----
  app.use(requireAuth);
  app.use(sameOrigin);

  // /api/* → SwanTower API'si (varsayılan 127.0.0.1:4000)
  app.use(
    createProxyMiddleware({
      target: config.apiUrl,
      pathFilter: '/api',
      changeOrigin: true,
      xfwd: true,
      on: {
        proxyReq: (proxyReq, req) => {
          // Ağ geçidinin oturum çerezini API'ye iletme.
          const cookie = proxyReq.getHeader('cookie');
          if (cookie) {
            const rest = String(cookie)
              .split(';')
              .map((c) => c.trim())
              .filter((c) => c && !c.startsWith(`${cookieName}=`))
              .join('; ');
            if (rest) proxyReq.setHeader('cookie', rest);
            else proxyReq.removeHeader('cookie');
          }
          proxyReq.setHeader('X-SwanTower-User', req.session.user);
        },
        error: (err, req, res) => {
          if (!res.headersSent) res.writeHead?.(502, { 'Content-Type': 'application/json' });
          res.end?.(JSON.stringify({ error: 'api_unreachable', message: 'SwanTower API sunucusuna ulaşılamadı.' }));
        },
      },
    })
  );

  // SwanTower arayüzü (swantower-web/dist)
  const indexFile = path.join(config.webDist, 'index.html');
  function sendIndex(req, res) {
    fs.readFile(indexFile, 'utf8', (err, html) => {
      if (err) return res.status(500).send(`SwanTower arayüzü bulunamadı: ${indexFile}. SWANTOWER_WEB_DIST ayarını kontrol edin.`);
      if (config.injectLogoutButton) {
        const tag = '<script src="/auth/assets/session.js" defer></script>';
        html = html.includes('</body>') ? html.replace('</body>', `${tag}</body>`) : html + tag;
      }
      res.set('Cache-Control', 'no-store').type('html').send(html);
    });
  }
  app.get(['/', '/index.html'], sendIndex);
  app.use(express.static(config.webDist, { index: false }));
  app.get('*', sendIndex);

  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).send('Sunucu hatası.');
  });

  return app;
}

async function main() {
  assertServerConfig();

  const userCount = Object.keys(users.load().users).length;
  if (userCount === 0) {
    console.warn('Henüz kullanıcı yok. Önce oluşturun:  node cli.js add-user <kullanici-adi>');
  }

  await ensureApi();

  const app = buildApp();
  const server = config.tls
    ? https.createServer({ cert: fs.readFileSync(config.tls.cert), key: fs.readFileSync(config.tls.key) }, app)
    : http.createServer(app);

  server.listen(config.port, config.host, () => {
    const proto = config.tls ? 'https' : 'http';
    console.log(`SwanTower web: ${proto}://${config.host}:${config.port}`);
  });

  const shutdown = () => {
    stopApi();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (require.main === module) main();

module.exports = { buildApp };
