/**
 * AUDIT: navigasi Admin Portal (laci kiri di HP, pintasan bawah, Cari Cepat).
 *
 * ============ NAVIGASI YANG RUSAK TIDAK MELEMPAR GALAT ============
 *
 * Semua yang dijaga di sini punya satu sifat yang sama: kalau hilang, tidak ada
 * pesan kesalahan di mana pun. Laci yang tidak bisa ditutup masih terlihat
 * normal — ia hanya menutupi halaman selamanya, dan yang menyimpulkan dari situ
 * adalah "aplikasinya macet". Pintasan yang lolos saringan hak akses masih
 * terlihat normal — ia hanya menolak saat ditekan, dan yang menyimpulkan dari
 * situ adalah "akun saya rusak".
 *
 * Yang dijaga:
 *
 *   1. Laci di HP punya TIGA jalan keluar: ketuk di luar, overlay yang terlihat,
 *      dan Escape.
 *   2. Tombol ☰ tidak saling makan dengan penutup "ketuk di luar".
 *   3. Overlay digantung di `.app-body`, bukan di `.app-nav` (yang terpotong
 *      `overflow-y`) dan bukan di `.app-content` (yang bukan saudara kandung).
 *   4. Pintasan bawah disaring terhadap menu yang benar-benar boleh dibuka.
 *   5. Pintasan memakai `data-module` — satu jalur klik, bukan dua.
 *   6. Cari Cepat terpasang sekali, dan `[hidden]` benar-benar menyembunyikan.
 */
const fs = require('fs');
const path = require('path');
const { tanpaKomentar, periksaKewarasan } = require('./lib/tanpa-komentar.cjs');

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

const bersih = (isi, rel, penanda) => {
  const kode = tanpaKomentar(isi);
  const pesan = periksaKewarasan(isi, kode, penanda);
  if (pesan) salah(`${rel}: ${pesan}`);
  return kode;
};

// =====================================================================
// 1–3. Laci navigasi di HP: tiga jalan keluar.
// =====================================================================
const relAdmin = 'js/main-admin.js';
const isiAdmin = baca(relAdmin);
if (isiAdmin) {
  const kode = bersih(isiAdmin, relAdmin, 'app-nav');

  // (a) Ketuk di luar laci menutupnya. Diperiksa lewat tiga bagian yang
  //     semuanya diperlukan: pendengarnya ada, ia memeriksa kelas `open`
  //     supaya tidak aktif di desktop, dan ia memeriksa `contains` supaya
  //     ketukan DI DALAM laci tidak menutupnya.
  if (!/nav\?\.classList\.contains\('open'\)/.test(kode)) {
    salah(
      `${relAdmin}: penutup "ketuk di luar" tidak memeriksa kelas 'open'. Tanpa pemeriksaan itu ia juga berjalan di ` +
        'desktop, tempat `.app-nav` adalah kolom tetap — dan setiap klik di halaman akan mencoba menutup kolom yang ' +
        'memang tidak pernah terbuka.'
    );
  }
  if (!/nav\.contains\(event\.target\)/.test(kode)) {
    salah(
      `${relAdmin}: penutup "ketuk di luar" tidak mengecualikan ketukan DI DALAM laci. Akibatnya memilih modul di laci ` +
        'menutup lacinya lewat dua jalur sekaligus, dan ketukan di kolom BU switcher ikut menutupnya.'
    );
  }
  // Baris yang benar-benar MENUTUP lacinya. Diperiksa terpisah dari ketiga
  // penjaga di atas, karena sabotase membuktikan audit versi pertama lolos:
  // seluruh pemeriksaan "mengecualikan X" masih cocok setelah baris penutupnya
  // sendiri dicabut, sehingga auditnya hijau untuk penangan yang tidak pernah
  // menutup apa pun. Penjaga tanpa aksi adalah penjaga yang tidak berbuat apa-apa.
  if (!/nav\.contains\(event\.target\)\) return;[\s\S]{0,160}nav\.classList\.remove\('open'\);/.test(kode)) {
    salah(
      `${relAdmin}: penangan "ketuk di luar" tidak lagi memanggil \`nav.classList.remove('open')\`. Pemeriksaannya ` +
        'lengkap, aksinya hilang — laci akan menutupi halaman sampai ada modul lain dipilih.'
    );
  }
  if (!/closest\('\.nav-toggle'\)/.test(kode)) {
    salah(
      `${relAdmin}: penutup "ketuk di luar" tidak mengecualikan tombol ☰. Tanpa itu satu ketukan membuka lalu langsung ` +
        'menutup lacinya, dan yang terlihat adalah tombolnya rusak.'
    );
  }

  // (b) Tombol ☰ menghentikan perambatan. Pelengkap dari (a): kalau salah
  //     satunya hilang, gejalanya sama persis — laci tidak pernah terbuka.
  if (!/stopPropagation\(\)/.test(kode)) {
    salah(
      `${relAdmin}: tombol ☰ tidak memanggil stopPropagation(). Ketukannya akan ditangkap lagi oleh penutup "ketuk di ` +
        'luar", jadi laci terbuka dan tertutup dalam satu ketukan.'
    );
  }

  // (b2) Penangannya dipasang SEKALI. `renderShell()` berjalan ulang tiap kali
  //      admin berpindah Business Unit, dan kedua pendengar menempel di
  //      `document` — bukan di elemen yang ikut terbuang. Tanpa penjaga ini
  //      mereka bertumpuk satu lapis per penggambaran, tanpa galat apa pun.
  if (!/if \(penutupLaciTerpasang\) return;/.test(kode)) {
    salah(
      `${relAdmin}: penjaga "dipasang sekali" untuk penutup laci hilang. Pendengar click & keydown akan bertumpuk tiap ` +
        'kali shell digambar ulang.'
    );
  }

  // (c) Escape. Admin yang memakai papan ketik di tablet mengharapkan Escape
  //     membatalkan apa pun yang terbuka.
  if (!/event\.key !== 'Escape'[\s\S]{0,160}app-nav'\)\?\.classList\.remove\('open'\)/.test(kode)) {
    salah(`${relAdmin}: Escape tidak menutup laci navigasi.`);
  }
}

// =====================================================================
// 4–5. Pintasan bawah.
// =====================================================================
const relPintasan = 'js/core/pintasan-admin.js';
const isiPintasan = baca(relPintasan);
if (isiPintasan) {
  const kode = bersih(isiPintasan, relPintasan, 'URUTAN_PINTASAN');

  // Urutan yang ditetapkan pemakainya. Diperiksa sebagai urutan, bukan sebagai
  // keanggotaan: posisi tombol harus tetap sama untuk semua orang.
  const urutan = ['report', 'attendance', 'reservation', 'leave'];
  const ditemukan = [...kode.matchAll(/code: '([a-z_]+)'/g)].map((m) => m[1]);
  if (JSON.stringify(ditemukan) !== JSON.stringify(urutan)) {
    salah(
      `${relPintasan}: urutan pintasan berubah. Ditetapkan pemakainya sebagai ${urutan.join(' → ')}, ` +
        `sekarang ${ditemukan.join(' → ') || '(kosong)'}.`
    );
  }

  // Penyaring memakai KODE, bukan nama. Nama modul bisa diubah admin kapan
  // saja, dan penyaring berbasis nama akan berhenti bekerja hari itu juga.
  if (!/new Set\(\(Array\.isArray\(menu\) \? menu : \[\]\)\.map\(\(m\) => m\?\.code\)\)/.test(kode)) {
    salah(
      `${relPintasan}: penyaring hak akses tidak lagi membaca \`m.code\`. Kalau ia beralih ke nama modul, pintasan akan ` +
        'diam-diam berhenti bekerja pada hari pertama ada admin mengganti nama modul.'
    );
  }

  // Ambang "minimal dua". Satu tombol sendirian hanya memakan tinggi layar.
  if (!/length >= 2/.test(kode)) {
    salah(`${relPintasan}: ambang minimal dua pintasan hilang — satu tombol sendirian bukan baris pintasan.`);
  }
}

if (isiAdmin) {
  const kode = tanpaKomentar(isiAdmin);

  // Pintasan dibangun dari `allMenu` (daftar yang benar-benar boleh dibuka),
  // bukan dari daftar tetap.
  if (!/pintasanAdmin\(allMenu\)/.test(kode)) {
    salah(
      `${relAdmin}: pintasan tidak lagi dibangun dari \`allMenu\`. Daftar tetap akan menawarkan modul yang akunnya tidak ` +
        'berhak buka — dan itu tidak terlihat sebagai galat, hanya sebagai layar yang menolak saat ditekan.'
    );
  }
  if (!/layakTampil\(pintasan\)/.test(kode)) {
    salah(`${relAdmin}: baris pintasan digambar tanpa memeriksa layakTampil().`);
  }

  // `data-module` dipakai di pintasan supaya penangan klik dan penanda
  // `.active` yang sudah ada menemukannya. Dua jalur terpisah untuk membuka
  // modul yang sama berarti dua tempat yang bisa berbeda perilakunya.
  if (!/<a href="#" data-module="\$\{p\.code\}"/.test(kode)) {
    salah(
      `${relAdmin}: pintasan tidak memakai atribut \`data-module\`. Tanpa itu ia butuh penangan klik sendiri, dan ` +
        'penanda modul aktif tidak ikut berpindah ke pintasannya.'
    );
  }
}

// =====================================================================
// 6. Cari Cepat.
// =====================================================================
const relCariUi = 'js/modules/cari-cepat/cari-cepat.ui.js';
const isiCariUi = baca(relCariUi);
if (isiCariUi) {
  const kode = bersih(isiCariUi, relCariUi, 'cc-lapis');

  // Dipasang SEKALI. Tanpa penjaga ini, pendengar `keydown` di `document`
  // bertumpuk tiap kali shell digambar ulang (berpindah BU, misalnya), dan
  // satu Escape menutup beberapa lapisan sekaligus.
  if (!/if \(elLapis\(\)\) return;/.test(kode)) {
    salah(
      `${relCariUi}: penjaga "sudah terpasang" hilang. Pendengar keydown akan bertumpuk tiap kali shell digambar ulang, ` +
        'dan Escape mulai menutup lebih dari satu hal sekaligus.'
    );
  }

  // Ctrl/Cmd+K harus menahan perilaku bawaan peramban.
  if (!/event\.preventDefault\(\)[\s\S]{0,120}bukaCariCepatDengan\(\)/.test(kode)) {
    salah(
      `${relCariUi}: Ctrl/Cmd+K tidak memanggil preventDefault(). Di sebagian peramban pintasan itu berarti "fokus ke ` +
        'kolom alamat", jadi panelnya terbuka sekaligus fokusnya lompat keluar halaman.'
    );
  }

  // Penutup "ketuk di luar" memakai `event.target === lapis`, BUKAN
  // `!kotak.contains(...)`: menyeret untuk memilih teks di dalam kotak sering
  // berakhir di luar kotak, dan versi `contains` akan menutupnya di tengah
  // penyalinan.
  if (!/event\.target === lapis/.test(kode)) {
    salah(
      `${relCariUi}: penutup lapisan tidak lagi membandingkan \`event.target === lapis\`. Dengan pemeriksaan "di luar ` +
        'kotak", seretan yang dimulai di dalam kotak dan berakhir di luar akan menutup panelnya.'
    );
  }

  // Daftar modul diminta saat dibuka, bukan disimpan sekali.
  if (!/ambilDaftar\?\.\(\) \?\? \[\]/.test(kode)) {
    salah(
      `${relCariUi}: daftar modul tidak lagi diminta ulang saat panel dibuka. Daftar basi menawarkan modul yang tidak ` +
        'lagi boleh dibuka setelah admin berpindah Business Unit.'
    );
  }
}

const relCari = 'js/modules/cari-cepat/cari-cepat.js';
const isiCari = baca(relCari);
if (isiCari) {
  const kode = bersih(isiCari, relCari, 'skorKueri');

  // Modul murni: tidak boleh menyentuh DOM. Kalau ia mulai menyentuh DOM,
  // aturan peringkatnya tidak bisa diuji lagi tanpa peramban.
  for (const terlarang of ['document.', 'window.']) {
    if (kode.includes(terlarang)) {
      salah(`${relCari}: menyentuh \`${terlarang}\` — modul ini harus tetap murni supaya peringkatnya bisa diuji.`);
    }
  }

  // Pemecah seri eksplisit. `Array.prototype.sort` memang stabil di semua mesin
  // modern, tetapi di sini kestabilan itu DIANDALKAN, jadi tidak boleh
  // bergantung pada sifat sort.
  if (!/a\.urutanAsli - b\.urutanAsli/.test(kode)) {
    salah(
      `${relCari}: pemecah seri eksplisit hilang. Dua modul berskor sama akan berpindah-pindah posisinya antar ketukan, ` +
        'dan itu tidak pernah dilaporkan sebagai kerusakan — hanya sebagai "fitur carinya membingungkan".'
    );
  }

  // Kueri kosong mengembalikan isi, bukan daftar kosong.
  if (!/if \(!k\) return semua\.slice\(0, maks\);/.test(kode)) {
    salah(
      `${relCari}: kueri kosong tidak lagi mengembalikan daftar awal. Panel yang baru dibuka akan tampak kosong, dan itu ` +
        'terbaca sebagai "tidak ada modul" alih-alih "silakan ketik".'
    );
  }
}

// =====================================================================
// CSS: hal-hal yang kalau salah tidak menghasilkan galat apa pun.
// =====================================================================
const relCss = 'css/styles.css';
const isiCss = baca(relCss);
if (isiCss) {
  // Overlay laci digantung di `.app-body`. Dua versi sebelumnya salah sasaran:
  // `.app-nav.open::after` terpotong habis oleh `overflow-y: auto` milik
  // lacinya sendiri, dan `~ .app-content` tidak cocok dengan apa pun karena
  // `.app-content` berada di dalam `.app-body`, bukan di sampingnya.
  if (!/\.app-nav\.open ~ \.app-body::before/.test(isiCss)) {
    salah(
      `${relCss}: overlay laci navigasi tidak lagi digantung di \`.app-nav.open ~ .app-body::before\`. Selector yang ` +
        'salah sasaran tidak melempar galat — CSS-nya hanya diam, dan lacinya terbuka tanpa latar gelap.'
    );
  }
  if (/\.app-nav\.open::after/.test(isiCss)) {
    salah(
      `${relCss}: overlay dipasang kembali sebagai ::after milik \`.app-nav\`. Di blok @media yang sama \`.app-nav\` ` +
        'punya `overflow-y: auto`, dan overflow pada satu sumbu memaksa pemotongan pada sumbu lain — overlay yang ' +
        'sengaja ditaruh di samping laci justru dipotong habis.'
    );
  }

  // Pintasan bawah harus berada DI BAWAH overlay laci, supaya ikut meredup.
  const blokPintasan = isiCss.match(/\.pintasan-admin \{[\s\S]*?z-index: (\d+)/);
  if (!blokPintasan) {
    salah(`${relCss}: blok \`.pintasan-admin\` tidak punya z-index — urutan tumpukannya jadi kebetulan, bukan keputusan.`);
  } else if (Number(blokPintasan[1]) >= 14) {
    salah(
      `${relCss}: z-index \`.pintasan-admin\` (${blokPintasan[1]}) tidak lagi di bawah overlay laci (14). Saat laci ` +
        'terbuka, baris tombolnya tetap terang di depan overlay — terbaca seperti masih bisa ditekan, padahal ' +
        'ketukannya akan menutup laci.'
    );
  }

  // `[hidden]` pada lapisan Cari Cepat. Tanpa baris ini, `display: flex` dari
  // kelasnya menimpa atribut `hidden` dan panelnya SELALU terbuka.
  if (!/\.cc-lapis\[hidden\] \{ display: none; \}/.test(isiCss)) {
    salah(
      `${relCss}: \`.cc-lapis[hidden]\` hilang. Atribut \`hidden\` tidak berpengaruh pada elemen ber-\`display: flex\`, ` +
        'jadi panel Cari Cepat akan menutupi seluruh halaman sejak dimuat.'
    );
  }

  // Ruang bawah untuk pintasan. Tanpa ini baris TOTAL laporan berada tepat di
  // belakang bilahnya, dan yang terlihat adalah laporannya kurang satu baris.
  if (!/\.app-body \.app-content \{\s*padding-bottom: calc\(var\(--footer-mobile-h\)/.test(isiCss)) {
    salah(`${relCss}: isi halaman admin tidak diberi ruang bawah untuk pintasan — baris terakhir tertutup bilahnya.`);
  }

  // Token lama HARUS tetap ada. Seluruh 4.400 baris di atas memakainya; satu
  // nama yang hilang berarti warna hilang di layar yang jarang dibuka, dan
  // tidak ada galat yang menunjukkannya.
  for (const token of [
    '--color-bg',
    '--color-surface',
    '--color-border',
    '--color-text',
    '--color-text-muted',
    '--color-primary',
    '--color-primary-hover',
    '--color-danger',
    '--radius',
    '--shadow-sm',
    '--shadow-md',
    '--font',
  ]) {
    if (!new RegExp(`^\\s*${token}:`, 'm').test(isiCss)) {
      salah(`${relCss}: token \`${token}\` hilang dari :root — layar yang memakainya kehilangan warna tanpa galat apa pun.`);
    }
  }

  // Font web wajib punya cadangan font sistem. Layar kasir tidak boleh
  // bergantung pada CDN font yang bisa diblokir atau lambat.
  if (!/--font: 'Plus Jakarta Sans',[^;]*-apple-system/.test(isiCss)) {
    salah(`${relCss}: \`--font\` tidak lagi punya cadangan font sistem di belakang Plus Jakarta Sans.`);
  }
}

console.log(gagal ? `\n❌ audit-navigasi-admin: ${gagal} masalah` : '\n✅ audit-navigasi-admin: bersih');
process.exit(gagal ? 1 : 0);
