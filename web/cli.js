#!/usr/bin/env node
// SwanTower kullanıcı yönetimi. Kullanıcılar bilerek web'den kayıt olamaz:
// hesap açmak ve 2FA'yı kurmak sadece sunucunun bulunduğu makineden yapılır.
const crypto = require('crypto');
const readline = require('readline');
const QRCode = require('qrcode');
const users = require('./src/users');

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (s) => {
        if (s.startsWith(question)) rl.output.write(question);
        else if (s.includes('\n') || s.includes('\r')) rl.output.write('\n');
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

async function askNewPassword() {
  for (;;) {
    const pw = await ask('Şifre: ', { hidden: true });
    const problem = users.validatePassword(pw);
    if (problem) {
      console.log(problem);
      continue;
    }
    const again = await ask('Şifre (tekrar): ', { hidden: true });
    if (pw !== again) {
      console.log('Şifreler eşleşmiyor.');
      continue;
    }
    return pw;
  }
}

// QR'ı terminalde göster, kullanıcı uygulamaya ekleyip ilk kodu doğrulayana kadar kaydetme.
async function enrollTotp(username) {
  const secret = users.newTotpSecret();
  const uri = users.otpauthUri(username, secret);
  console.log('\nGoogle Authenticator → "+" → "QR kodu tara" ile aşağıdaki kodu okutun:\n');
  console.log(await QRCode.toString(uri, { type: 'terminal', small: true }));
  console.log(`QR okutamıyorsanız "Kurulum anahtarı gir" seçip şunu yazın:\n  ${secret.match(/.{1,4}/g).join(' ')}\n`);

  for (let i = 0; i < 3; i++) {
    const code = (await ask('Uygulamadaki 6 haneli kodu girin: ')).replace(/\s+/g, '');
    if (users.authenticator.check(code, secret)) return secret;
    console.log('Kod tutmadı. Telefonun saatinin otomatik olduğundan emin olun.');
  }
  throw new Error('2FA doğrulanamadı, işlem iptal edildi.');
}

function requireName(name) {
  const username = users.normalize(name);
  if (!users.isValidUsername(username)) {
    throw new Error('Kullanıcı adı 3-32 karakter olmalı; sadece a-z, 0-9, . _ - içerebilir.');
  }
  return username;
}

const commands = {
  'gen-key': () => {
    console.log('# web/.env dosyasına ekleyin (kimseyle paylaşmayın, git\'e koymayın):');
    console.log(`SESSION_SECRET=${crypto.randomBytes(48).toString('base64url')}`);
    console.log(`SWANTOWER_SECRET_KEY=${crypto.randomBytes(32).toString('hex')}`);
  },

  'add-user': async (name) => {
    const username = requireName(name);
    if (users.load().users[username]) throw new Error(`Kullanıcı zaten var: ${username}`);
    const password = await askNewPassword();
    const secret = await enrollTotp(username);
    users.createUser(username, password, secret);
    console.log(`\n✓ ${username} oluşturuldu. Artık şifre + Google Authenticator koduyla giriş yapabilir.`);
  },

  'reset-2fa': async (name) => {
    const username = requireName(name);
    if (!users.load().users[username]) throw new Error(`Kullanıcı bulunamadı: ${username}`);
    const secret = await enrollTotp(username);
    users.update(username, (u) => {
      u.totpSecret = users.encrypt(secret);
      u.lastTotpStep = 0;
    });
    console.log(`✓ ${username} için yeni 2FA kuruldu; eski telefon kaydı artık geçersiz.`);
  },

  'set-password': async (name) => {
    const username = requireName(name);
    if (!users.load().users[username]) throw new Error(`Kullanıcı bulunamadı: ${username}`);
    const password = await askNewPassword();
    users.update(username, (u) => (u.passwordHash = users.hashPassword(password)));
    console.log(`✓ ${username} şifresi değiştirildi.`);
  },

  unlock: (name) => {
    const username = requireName(name);
    users.update(username, (u) => {
      u.failedAttempts = 0;
      u.lockedUntil = 0;
    });
    console.log(`✓ ${username} kilidi açıldı.`);
  },

  'remove-user': async (name) => {
    const username = requireName(name);
    if (!users.load().users[username]) throw new Error(`Kullanıcı bulunamadı: ${username}`);
    const ok = await ask(`${username} silinsin mi? (evet/hayır): `);
    if (ok.trim().toLowerCase() !== 'evet') return console.log('İptal edildi.');
    users.deleteUser(username);
    console.log(`✓ ${username} silindi.`);
  },

  list: () => {
    const all = users.load().users;
    const names = Object.keys(all);
    if (!names.length) return console.log('Kullanıcı yok.');
    for (const n of names) {
      const u = all[n];
      const lock = u.lockedUntil > Date.now() ? '  [KİLİTLİ]' : '';
      console.log(`${n}  son giriş: ${u.lastLoginAt || '-'}${lock}`);
    }
  },
};

async function main() {
  const [cmd, arg] = process.argv.slice(2);
  const fn = commands[cmd];
  if (!fn || (cmd !== 'gen-key' && cmd !== 'list' && !arg)) {
    console.log(`Kullanım:
  node cli.js gen-key                 Oturum ve şifreleme anahtarlarını üret
  node cli.js add-user <ad>           Yeni kullanıcı + Google Authenticator kurulumu
  node cli.js reset-2fa <ad>          Telefon değişti/kayboldu: 2FA'yı yeniden kur
  node cli.js set-password <ad>       Şifre değiştir
  node cli.js unlock <ad>             Hatalı denemelerden kilitlenen hesabı aç
  node cli.js remove-user <ad>        Kullanıcıyı sil
  node cli.js list                    Kullanıcıları listele`);
    process.exit(cmd ? 1 : 0);
  }
  await fn(arg);
}

main().catch((err) => {
  console.error(`Hata: ${err.message}`);
  process.exit(1);
});
