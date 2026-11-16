# SwanTower Web (2FA korumalı)

SwanTower'ı Electron masaüstü uygulaması yerine **tarayıcıdan** kullanmak için sunucu.
Giriş iki adımlıdır: **kullanıcı adı + şifre**, ardından **Google Authenticator kodu**.

```
Tarayıcı ──HTTPS──▶ SwanTower Web (bu klasör) ──▶ swantower-web/dist (arayüz)
                    │  giriş + 2FA kontrolü     └─▶ swantower-api (127.0.0.1:4000, /api/*)
```

Giriş yapılmadan ne arayüz dosyaları ne de `/api` erişilebilir.

## Kurulum (Mac)

```bash
cd web
npm install
cp .env.example .env
node cli.js gen-key        # çıkan iki satırı .env'deki boş satırlara yapıştırın
node cli.js add-user ali   # şifre sorar, terminalde QR gösterir
```

`add-user` çıktısındaki QR kodu telefondaki **Google Authenticator** → **+** → **QR kodu tara** ile okutun,
uygulamadaki 6 haneli kodu terminale girin. Kod doğrulanmadan kullanıcı kaydedilmez.

```bash
npm start                  # → http://127.0.0.1:8443
```

Postgres.app açık olmalı. `.env`'de `SWANTOWER_API_DIR` ayarlıysa API kapalıysa otomatik başlatılır.

## Kullanıcı yönetimi

| Komut | Ne yapar |
|---|---|
| `node cli.js add-user <ad>` | Yeni kullanıcı + 2FA kurulumu |
| `node cli.js reset-2fa <ad>` | Telefon kaybolduysa/değiştiyse 2FA'yı yeniden kur |
| `node cli.js set-password <ad>` | Şifre değiştir |
| `node cli.js unlock <ad>` | Hatalı denemelerle kilitlenen hesabı aç |
| `node cli.js remove-user <ad>` | Kullanıcı sil |
| `node cli.js list` | Kullanıcıları listele |

Web üzerinden kayıt olma yoktur; hesaplar yalnızca sunucu makinesinden açılır.

## Dışarıdan (başka cihaz / internet) erişim

Sunucu varsayılan olarak sadece `127.0.0.1`'i dinler. Dışarıya açarken **mutlaka HTTPS** kullanın:

- **Tailscale (en kolay, en güvenli):** `tailscale serve --bg 8443` → yalnızca kendi cihazlarınızdan HTTPS ile erişilir.
  `.env`'e `TRUST_PROXY=1` ekleyin.
- **Cloudflare Tunnel:** `cloudflared tunnel --url http://127.0.0.1:8443` + `.env`'e `TRUST_PROXY=1`.
- **Doğrudan:** `.env`'de `TLS_CERT_FILE` / `TLS_KEY_FILE` ve `HOST=0.0.0.0`.

> SwanTower API'sinin (4000 portu) **yalnızca 127.0.0.1'i** dinlediğinden emin olun, yoksa 2FA atlanarak
> doğrudan API'ye gidilebilir. Ayrıca arayüz API'yi `http://localhost:4000/...` gibi sabit bir adresle
> çağırıyorsa, başka cihazlardan çalışması için göreli `/api/...` adresi kullanacak şekilde yeniden derlenmeli.

## Güvenlik önlemleri

- Şifreler bcrypt (12 tur) ile saklanır; en az 12 karakter.
- Google Authenticator sırları diskte AES-256-GCM ile şifreli (`SWANTOWER_SECRET_KEY`).
- TOTP: 30 sn, ±1 adım tolerans; **kullanılmış kod tekrar kabul edilmez**.
- 5 hatalı denemede (şifre veya kod) hesap 15 dk kilitlenir; IP başına 15 dk'da 20 deneme sınırı.
- Şifre doğrulandıktan sonra kod için 5 dk süre; girişte oturum kimliği yenilenir (session fixation koruması).
- Oturum çerezi `HttpOnly`, `SameSite=Strict`, HTTPS'te `Secure` + `__Host-` öneki.
- 30 dk hareketsizlikte veya 12 saatte bir yeniden giriş gerekir.
- Başka siteden gelen POST/PUT/DELETE istekleri reddedilir (CSRF), clickjacking engelli, giriş sayfalarında sıkı CSP.
- Uygulamanın sağ alt köşesine **Çıkış** düğmesi eklenir; oturum bitince giriş sayfasına yönlendirir.

## Test

```bash
npm test
```
