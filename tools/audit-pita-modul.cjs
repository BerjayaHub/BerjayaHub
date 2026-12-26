/**
 * AUDIT: pita gradasi Staff App di layar modul, dan atribut `hidden` yang
 * dikalahkan `display`.
 *
 * ============ DUA KEGAGALAN SENYAP DARI SATU TANGKAPAN LAYAR ============
 *
 *   "karena ada gradasi warna, tampilan header jadi aneh"
 *
 * 1. PITA BERANDA DIPAKAI DI LAYAR MODUL.
 *    Pita 260px dihitung untuk Beranda: tingginya habis persis sesudah kartu
 *    Presensi. Layar modul tidak punya sapaan maupun kartu itu, jadi pita yang
 *    sama jatuh di belakang judul <h1> hitam (hitam di atas merah tua) dan di
 *    belakang panel saringan putih selebar layar, yang memotong gradasinya di
 *    tengah jalan.
 *
 * 2. `display: flex` MENGALAHKAN `[hidden]`.
 *    Atribut `hidden` cuma setara `display: none` dari stylesheet bawaan
 *    peramban. Aturan apa pun di stylesheet kita yang menyebut `display` untuk
 *    kelas yang sama menang — dan kotak yang di HTML tertulis `hidden` tetap
 *    tampil. Di tangkapan layar itu, kotak Outlet & Kategori yang seharusnya
 *    terlipat berdiri terbuka. JS-nya benar, atributnya benar, layarnya salah.
 *
 * Keduanya tidak melempar apa pun. Tidak ada satu pun pemeriksaan sebelum ini
 * yang bisa menyebutnya rusak.
 */
const fs = require('fs');
const path = require('path');

const AKAR = path.dirname(__dirname);
let gagal = 0;
const salah = (pesan) => {
  gagal++;
  console.error(`❌ ${pesan}`);
};

const baca = (rel) => {
  const p = path.join(AKAR, rel);
  if (!fs.existsSync(p)) {
    salah(`${rel} tidak ada — audit ini kehilangan sasarannya.`);
    return null;
  }
  return fs.readFileSync(p, 'utf8');
};

const CSS = 'css/styles.css';
const MAIN = 'js/main-staff.js';
const css = baca(CSS);
const main = baca(MAIN);
if (!css || !main) process.exit(1);

// ---------------------------------------------------------------
// 1. `[hidden]` TIDAK BOLEH DIKALAHKAN `display`.
//
// Diperiksa untuk SEMUA kelas, bukan cuma yang sudah diketahui: aturan
// seperti ini lahir lagi tiap kali ada panel baru yang dilipat, dan yang
// menemukannya selalu tangkapan layar, bukan kode.
// ---------------------------------------------------------------
const punyaDisplay = new Map(); // kelas -> true
for (const m of css.matchAll(/\n\.([a-z][a-z0-9-]*)\s*\{([^}]*)\}/g)) {
  if (/\bdisplay\s*:\s*(flex|grid|block|inline-flex|inline-block|table)/.test(m[2])) punyaDisplay.set(m[1], true);
}

const berkasJs = [];
(function telusuri(dir) {
  for (const nama of fs.readdirSync(dir)) {
    const p = path.join(dir, nama);
    if (fs.statSync(p).isDirectory()) telusuri(p);
    else if (nama.endsWith('.js')) berkasJs.push(path.relative(AKAR, p).split(path.sep).join('/'));
  }
})(path.join(AKAR, 'js'));

for (const rel of berkasJs) {
  const isi = fs.readFileSync(path.join(AKAR, rel), 'utf8');
  for (const m of isi.matchAll(/<(?:div|section|p|span|ul|aside)\b[^>]*>/g)) {
    const tag = m[0];
    // `hidden` sebagai atribut berdiri sendiri, bukan bagian dari nama lain
    // (`data-hidden`, `aria-hidden`).
    if (!/(?:^|\s)hidden(?:[\s>]|$)/.test(tag)) continue;
    const kelas = tag.match(/class="([^"]+)"/)?.[1];
    if (!kelas) continue;
    for (const k of kelas.split(/\s+/)) {
      if (!punyaDisplay.has(k)) continue;
      // Aman kalau ada aturan `[hidden]`-nya sendiri.
      if (new RegExp(`\\.${k}\\[hidden\\]`).test(css)) continue;
      salah(
        `${rel}: elemen \`hidden\` memakai kelas "${k}", dan \`.${k}\` menyetel \`display\` di ${CSS}. ` +
          `Atribut \`hidden\` kalah, jadi kotaknya TETAP TAMPIL padahal HTML-nya bilang tersembunyi. Tambahkan \`.${k}[hidden] { display: none; }\`.`
      );
    }
  }
}

// ---------------------------------------------------------------
// 2. PITA LAYAR MODUL ADA, DAN DIPASANG/DICOPOT DI SATU TEMPAT.
// ---------------------------------------------------------------
if (!/\.staff-main\.layar-modul\s*\{/.test(css)) {
  salah(`${CSS}: aturan \`.staff-main.layar-modul\` tidak ada — layar modul akan memakai pita 260px milik Beranda lagi.`);
}
// SETIAP layar yang menggambar `.module-header` harus memasangnya.
//
// Memeriksa "ada minimal satu `classList.add`" tidak cukup: ada dua layar yang
// menggambar kepala modul (modul biasa & Profil), dan mencabut pemasangan di
// salah satunya tetap hijau selama yang lain masih ada. Sabotase pertama lolos
// persis begitu.
const jumlahKepala = (main.match(/<div class="module-header">/g) ?? []).length;
const jumlahPasang = (main.match(/classList\.add\('layar-modul'\)/g) ?? []).length;
if (jumlahPasang < jumlahKepala) {
  salah(
    `${MAIN}: ada ${jumlahKepala} layar yang menggambar \`.module-header\` tapi cuma ${jumlahPasang} yang memasang \`layar-modul\`. ` +
      'Layar yang terlewat akan memakai pita 260px milik Beranda — judul hitam di atas warna BU yang gelap.'
  );
}
if (!/classList\.remove\('layar-modul'\)/.test(main)) {
  salah(
    `${MAIN}: kelas \`layar-modul\` tidak pernah dicopot. Beranda akan mewarisi pita pendek milik layar modul — ` +
      'dan sapaan putihnya mendarat di atas latar terang.'
  );
}

// ---------------------------------------------------------------
// 3. SELEKTORNYA MENYEBUT `#module-body`, BUKAN ANAK LANGSUNG.
//
// Modul digambar ke dalam <div id="module-body">, bukan langsung ke <main>.
// `.layar-modul > h1` tidak akan pernah kena, dan kegagalannya senyap: CSS-nya
// ada, terbaca benar, tidak berpengaruh apa-apa. Kesalahan yang sama sudah
// dua kali terjadi di berkas ini (`.app-nav.open ~ .app-content`).
// ---------------------------------------------------------------
if (!/<div id="module-body">/.test(main)) {
  salah(`${MAIN}: \`#module-body\` tidak ada lagi — selektor pita modul kehilangan sasarannya.`);
}
for (const pola of [/\.layar-modul\s+#module-body\s+h1/, /\.layar-modul\s+#module-body\s*>\s*\.panel-lengket-atas/]) {
  if (!pola.test(css)) {
    salah(`${CSS}: selektor pita modul tidak lewat \`#module-body\`. Anak langsung dari \`.layar-modul\` cuma \`.module-header\` dan \`#module-body\` — aturannya tidak akan pernah kena.`);
  }
}
if (/\.layar-modul\s*>\s*(h1|\.panel-lengket-atas|\.tab-bar)/.test(css)) {
  salah(`${CSS}: ada selektor \`.layar-modul > …\` yang menyasar isi modul. Isi modul bukan anak langsungnya; aturan itu mati tanpa suara.`);
}

// Judul & tombol Beranda WAJIB putih saat berdiri di atas pita. Tanpa itu,
// teks gelap di atas warna BU yang gelap — keluhan aslinya, persis.
if (!/\.layar-modul\s+#module-body\s+h1,\s*\n\.layar-modul\s+\.module-header-title\s*\{\s*\n\s*color:\s*#fff;/.test(css)) {
  salah(`${CSS}: judul modul & judul di baris Beranda tidak dibuat putih — teks gelap di atas pita gelap adalah keluhan aslinya.`);
}

// JUDULNYA KETURUNAN, BUKAN ANAK LANGSUNG.
//
// `cash.page.js` membungkus judulnya di `<div class="kas-header">`, dan
// dengan `#module-body > h1` judul "Kas" tetap hitam di atas pita gelap —
// tidak terbaca, dan tidak ada galat. Ketahuan dari tangkapan layar, lagi.
if (/\.layar-modul\s+#module-body\s*>\s*h1/.test(css)) {
  salah(
    `${CSS}: judul modul dicari sebagai ANAK LANGSUNG \`#module-body\`. Modul yang membungkus judulnya (mis. \`cash.page.js\` ` +
      'dengan `.kas-header`) akan terlewat — judul hitam di atas pita gelap, tanpa satu pun galat.'
  );
}

// ---------------------------------------------------------------
// 4. JUDUL PUTIH TIDAK BOLEH BERDIRI DI ATAS LATAR SOLID SENDIRI.
//
// Kebalikan dari keluhan aslinya, dengan sebab yang sama. `cash.page.js`
// membungkus judulnya di `.kas-header`, yang punya latar SOLID
// `--color-bg` supaya baris riwayat tidak terlihat menembus kartu saldo.
// Begitu judulnya dibuat putih, ia jadi putih di atas latar terang itu —
// tidak terbaca sama sekali, dan tidak ada satu pun galat.
//
// Diperiksa untuk SEMUA layar staff, bukan cuma Kas: pembungkus berlatar
// seperti ini lahir lagi tiap kali ada kepala layar yang dibuat menempel.
// ---------------------------------------------------------------
const latarSolid = new Set();
for (const m of css.matchAll(/\n\s*\.([a-z][a-z0-9-]*)\s*\{([^}]*)\}/g)) {
  const isi = m[2];
  if (!/\bbackground(?:-color)?\s*:/.test(isi)) continue;
  if (/\bbackground(?:-color)?\s*:\s*(none|transparent)/.test(isi)) continue;
  latarSolid.add(m[1]);
}

const layarStaff = (baca(MAIN) ?? '').match(/from '\.\/modules\/([^']+\.js)'/g) ?? [];
for (const ref of layarStaff) {
  const rel = 'js/modules/' + ref.match(/modules\/([^']+)/)[1];
  if (!fs.existsSync(path.join(AKAR, rel))) continue;
  const isi = fs.readFileSync(path.join(AKAR, rel), 'utf8');
  for (const m of isi.matchAll(/<div class="([^"]+)"[^>]*>\s*\n?\s*<h1[\s>]/g)) {
    for (const k of m[1].split(/\s+/)) {
      if (!latarSolid.has(k)) continue;
      salah(
        `${rel}: <h1> dibungkus \`.${k}\`, yang punya latar sendiri di ${CSS}. Judul modul dibuat PUTIH di atas pita — ` +
          'di atas latar terang itu ia tidak terbaca sama sekali. Keluarkan judulnya dari pembungkus berlatar.'
      );
    }
  }
}

// Pita modul harus BERWARNA PENUH jauh lebih lama daripada pita Beranda.
// Menyalin perhentian pita Beranda ke pita 150px membuat judul putih mendarat
// di bagian yang sudah pucat — terbaca, tapi nyaris tidak.
const blokModul = css.match(/\.staff-main\.layar-modul\s*\{[\s\S]*?\n\}/)?.[0] ?? '';
// Perhentiannya harus pada `var(--color-primary)` TELANJANG, bukan yang di
// dalam `color-mix(...)`. Tanpa jangkar awal baris, `color-mix(in srgb,
// var(--color-primary) 80%, var(--color-bg)) 40%` ikut cocok — dan itu justru
// perhentian pita Beranda yang sedang ditolak. Sabotasenya lolos persis begitu.
if (!/\n\s*var\(--color-primary\)\s+(6[5-9]|7\d|8\d)%/.test(blokModul)) {
  salah(
    `${CSS}: pita \`.layar-modul\` tidak mempertahankan warna penuh sampai setidaknya 65%. ` +
      'Pada pita sependek ini, judul putih akan mendarat tepat di bagian yang sudah pucat.'
  );
}
if (!/background-size:\s*100%\s*1[0-7]\dpx/.test(blokModul)) {
  salah(`${CSS}: tinggi pita \`.layar-modul\` di luar 100–179px. Terlalu pendek memotong judul; terlalu tinggi mengulang masalah pita Beranda.`);
}

// ---------------------------------------------------------------
if (gagal) {
  console.error(`\n${gagal} masalah ditemukan.`);
  process.exit(1);
}
console.log('✅ audit-pita-modul: pita layar modul terpasang benar, dan tidak ada `hidden` yang dikalahkan `display`.');
