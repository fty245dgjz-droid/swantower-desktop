// SwanTower arayüzüne enjekte edilir: sağ alt köşeye "Çıkış" düğmesi ekler ve
// oturum süresi dolunca kullanıcıyı giriş sayfasına yönlendirir.
(function () {
  function addButton() {
    if (document.getElementById('swt-logout')) return;
    var form = document.createElement('form');
    form.id = 'swt-logout';
    form.method = 'post';
    form.action = '/auth/logout';
    form.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:2147483647;margin:0';
    var btn = document.createElement('button');
    btn.type = 'submit';
    btn.textContent = 'Çıkış';
    btn.title = 'SwanTower oturumunu kapat';
    btn.style.cssText =
      'background:#3366ff;color:#fff;border:0;border-radius:999px;padding:6px 14px;font:600 12px -apple-system,Segoe UI,sans-serif;cursor:pointer;opacity:.75;box-shadow:0 2px 8px rgba(0,0,0,.2)';
    btn.onmouseenter = function () { btn.style.opacity = '1'; };
    btn.onmouseleave = function () { btn.style.opacity = '.75'; };
    form.appendChild(btn);
    document.body.appendChild(form);
  }

  function check() {
    fetch('/auth/status', { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (s) { if (!s.authenticated) location.href = '/auth/login'; })
      .catch(function () {});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addButton);
  else addButton();
  setInterval(check, 60000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });
})();
