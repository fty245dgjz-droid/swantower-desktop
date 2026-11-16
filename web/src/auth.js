const express = require('express');
const rateLimit = require('express-rate-limit');
const { config } = require('./config');
const users = require('./users');
const pages = require('./pages');

const PENDING_2FA_MS = 5 * 60_000; // şifreden sonra kodu girmek için 5 dk

const MSG = {
  invalid: 'Bilgiler hatalı.',
  locked: `Çok fazla hatalı deneme. Hesap ${config.lockoutMinutes} dakika kilitlendi.`,
  invalidCode: 'Kod hatalı veya süresi dolmuş. Yeni kodu bekleyip tekrar deneyin.',
  expired: 'Doğrulama süresi doldu, lütfen tekrar giriş yapın.',
  rate: 'Çok fazla deneme yapıldı. Lütfen biraz sonra tekrar deneyin.',
};

// Oturum geçerli mi? (idle + mutlak süre sınırı)
function sessionState(req) {
  const s = req.session;
  if (!s || !s.user) return { authenticated: false };
  const now = Date.now();
  if (now - s.authAt > config.absoluteTimeoutHours * 3_600_000) return { authenticated: false, expired: true };
  if (now - s.lastSeen > config.idleTimeoutMin * 60_000) return { authenticated: false, expired: true };
  return { authenticated: true, user: s.user };
}

function wantsHtml(req) {
  return req.method === 'GET' && (req.headers.accept || '').includes('text/html');
}

function requireAuth(req, res, next) {
  const state = sessionState(req);
  if (state.authenticated) {
    req.session.lastSeen = Date.now();
    return next();
  }
  if (state.expired) req.session.destroy(() => {});
  if (wantsHtml(req)) return res.redirect(303, '/auth/login');
  return res.status(401).json({ error: 'unauthenticated' });
}

// Kimlik doğrulama gerektiren isteklerde başka bir siteden gelen POST/PUT/DELETE'i reddet (CSRF).
function sameOrigin(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const source = req.headers.origin || req.headers.referer;
  if (!source) return res.status(403).send('Origin başlığı eksik.');
  let host;
  try {
    host = new URL(source).host;
  } catch {
    return res.status(403).send('Geçersiz Origin.');
  }
  const expected = req.headers['x-forwarded-host'] && config.trustProxy ? req.headers['x-forwarded-host'] : req.headers.host;
  if (host !== expected) return res.status(403).send('Farklı kaynaktan gelen istek reddedildi.');
  next();
}

function regenerate(req) {
  return new Promise((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
}

function authRouter() {
  const router = express.Router();
  const form = express.urlencoded({ extended: false, limit: '4kb' });

  const limiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) => res.status(429).send(pages.messagePage('Bekleyin', MSG.rate)),
  });

  router.use('/assets', express.static(require('path').join(__dirname, '..', 'public'), { maxAge: '1h' }));

  router.get('/login', (req, res) => {
    if (sessionState(req).authenticated) return res.redirect(303, '/');
    res.send(pages.loginPage());
  });

  router.post('/login', limiter, sameOrigin, form, async (req, res, next) => {
    try {
      const result = await users.verifyPassword(req.body.username, req.body.password);
      if (!result.ok) {
        return res.status(401).send(pages.loginPage({ error: MSG[result.reason], username: req.body.username }));
      }
      await regenerate(req); // oturum sabitleme (session fixation) saldırısına karşı
      req.session.pending2fa = { user: result.username, at: Date.now() };
      res.redirect(303, '/auth/2fa');
    } catch (err) {
      next(err);
    }
  });

  router.get('/2fa', (req, res) => {
    const p = req.session.pending2fa;
    if (!p) return res.redirect(303, '/auth/login');
    res.send(pages.totpPage());
  });

  router.post('/2fa', limiter, sameOrigin, form, async (req, res, next) => {
    try {
      const p = req.session.pending2fa;
      if (!p) return res.redirect(303, '/auth/login');
      if (Date.now() - p.at > PENDING_2FA_MS) {
        delete req.session.pending2fa;
        return res.status(401).send(pages.loginPage({ error: MSG.expired }));
      }
      const result = users.verifyTotp(p.user, req.body.code);
      if (!result.ok) {
        if (result.reason === 'locked') {
          delete req.session.pending2fa;
          return res.status(401).send(pages.loginPage({ error: MSG.locked }));
        }
        return res.status(401).send(pages.totpPage({ error: MSG.invalidCode }));
      }
      await regenerate(req);
      req.session.user = p.user;
      req.session.authAt = Date.now();
      req.session.lastSeen = Date.now();
      console.log(`[auth] ${new Date().toISOString()} giriş: ${p.user} (${req.ip})`);
      res.redirect(303, '/');
    } catch (err) {
      next(err);
    }
  });

  router.get('/logout', (req, res) => res.send(pages.logoutPage()));

  router.post('/logout', sameOrigin, (req, res) => {
    req.session.destroy(() => {
      res.clearCookie(req.app.get('sessionCookieName'), { path: '/' });
      res.redirect(303, '/auth/login');
    });
  });

  // Oturum durumunu sorgular — boşta kalma süresini UZATMAZ.
  router.get('/status', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const { authenticated } = sessionState(req);
    res.json({ authenticated });
  });

  return router;
}

module.exports = { authRouter, requireAuth, sameOrigin };
