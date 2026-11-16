const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function layout(title, body) {
  return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title)} · SwanTower</title>
<link rel="stylesheet" href="/auth/assets/auth.css">
</head>
<body>
<main class="card">
  <div class="logo">S</div>
  ${body}
</main>
</body>
</html>`;
}

const errorBox = (msg) => (msg ? `<p class="error" role="alert">${esc(msg)}</p>` : '');

function loginPage({ error, username } = {}) {
  return layout(
    'Giriş',
    `<h1>SwanTower'a giriş</h1>
  ${errorBox(error)}
  <form method="post" action="/auth/login" autocomplete="on">
    <label>Kullanıcı adı
      <input name="username" autocomplete="username" required autofocus value="${esc(username)}" maxlength="32">
    </label>
    <label>Şifre
      <input name="password" type="password" autocomplete="current-password" required maxlength="256">
    </label>
    <button type="submit">Devam</button>
  </form>`
  );
}

function totpPage({ error } = {}) {
  return layout(
    'Doğrulama',
    `<h1>İki adımlı doğrulama</h1>
  <p class="hint">Google Authenticator uygulamasındaki 6 haneli <b>SwanTower</b> kodunu girin.</p>
  ${errorBox(error)}
  <form method="post" action="/auth/2fa" autocomplete="off">
    <label>Doğrulama kodu
      <input name="code" inputmode="numeric" pattern="[0-9 ]{6,7}" maxlength="7" autocomplete="one-time-code" required autofocus>
    </label>
    <button type="submit">Giriş yap</button>
  </form>
  <form method="post" action="/auth/logout"><button class="link" type="submit">İptal</button></form>`
  );
}

function logoutPage() {
  return layout(
    'Çıkış',
    `<h1>Çıkış yapılsın mı?</h1>
  <form method="post" action="/auth/logout"><button type="submit">Çıkış yap</button></form>
  <p><a href="/">Uygulamaya dön</a></p>`
  );
}

function messagePage(title, message) {
  return layout(title, `<h1>${esc(title)}</h1><p class="hint">${esc(message)}</p><p><a href="/auth/login">Girişe dön</a></p>`);
}

module.exports = { loginPage, totpPage, logoutPage, messagePage };
