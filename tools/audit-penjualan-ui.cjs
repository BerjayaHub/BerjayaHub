/**
 * AUDIT: layar Penjualan Staff App — susunan hasil perombakan + rekap WA.
 *
 * ============ APA YANG RUSAK SEBELUM INI ============
 *
 *   "dengan tampilan seperti foto yang saya kirim, user akan kesulitan untuk
 *    input penjualan"
 *
 * Susunan lama menumpuk empat kotak isian (outlet, tanggal, kategori, cari),
 * tombol Simpan, dan sebuah kotak keterangan DI ATAS daftar menu. Di layar
 * 360px keenamnya menghabiskan separuh layar sebelum satu baris menu pun
 * terlihat. Kotak keterangannya lebih buruk lagi: ia menuliskan SELURUH nama
 * isian yang sedang tersembunyi sebagai satu paragraf merah — dengan 37 isian,
 * hasilnya blok teks setinggi sepertiga layar yang tidak terbaca siapa pun.
 *
 * Tidak satu pun dari itu melempar galat. Layarnya "berfungsi": angkanya
 * masuk, tombolnya menyimpan. Yang rusak cuma kecepatan orang yang memakainya
 * setiap tutup shift — dan itu tidak pernah muncul di log.
 *
 * Yang dijaga di sini:
 *
 *   1. Tombol − / + ada, dan kotak ketiknya TETAP ADA di sebelahnya.
 *   2. Jumlah ditulis ke `state.qty` lebih dulu, bukan ke kotak isiannya.
 *   3. Keterangan isian tidak lagi mencetak seluruh namanya ke layar.
 *   4. Chip & tombol stepper disadap lewat SATU pendengar di wadahnya.
 *   5. Bar bawah tidak tertutup bilah navigasi Staff App.
 *   6. Rekap WhatsApp lewat `rekap-wa.js`, dikelompokkan per kategori.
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

const HAL = 'js/modules/sales/sales.page.js';
const MURNI = 'js/modules/sales/rekap-wa.js';
const CSS = 'css/styles.css';

const halMentah = baca(HAL);
const murniMentah = baca(MURNI);
const css = baca(CSS);
if (!halMentah || !murniMentah || !css) process.exit(1);

// Komentar dibuang sebelum diperiksa. Berkas ini PENUH komentar yang
// menjelaskan susunan lamanya, dan pemeriksaan yang membaca komentar akan
// menyatakan hijau untuk kode yang sudah tidak melakukan apa-apa.
const hal = tanpaKomentar(halMentah);
{
  const pesan = periksaKewarasan(halMentah, hal, ['id="sl-save"', 'renderRows']);
  if (pesan) salah(`${HAL}: ${pesan}`);
}
const murni = tanpaKomentar(murniMentah);
{
  const pesan = periksaKewarasan(murniMentah, murni, ['export function teksRekapWa']);
  if (pesan) salah(`${MURNI}: ${pesan}`);
}

// ---------------------------------------------------------------
// 1. STEPPER — TOMBOL DAN KOTAK KETIK, BUKAN SALAH SATUNYA.
//
// Tombol saja: 19 gelas es teh berarti sembilan belas ketukan.
// Kotak saja: itu persis keadaan yang dikeluhkan.
// ---------------------------------------------------------------
for (const [pola, pesan] of [
  [/pj-kurang/, 'tombol kurang (−) hilang'],
  [/pj-tambah/, 'tombol tambah (+) hilang'],
  [/class="sl-qty pj-q"/, 'kotak ketik jumlah hilang dari barisnya — jumlah besar akan butuh puluhan ketukan']
]) {
  if (!pola.test(hal)) salah(`${HAL}: ${pesan}.`);
}
// Batas kiri WAJIB. Tanpa `[^-\w]`, atribut yang diganti jadi
// `data-inputmode="numeric"` — yang tidak berpengaruh apa-apa pada papan
// ketik — tetap lolos, karena namanya masih mengandung kata aslinya.
if (!/[^-\w]inputmode="numeric"/.test(hal)) {
  salah(`${HAL}: kotak jumlah tanpa inputmode="numeric" — papan ketik huruf yang muncul di HP memperlambat tiap isian.`);
}

// ---------------------------------------------------------------
// 2. TOMBOL STEPPER MENULIS KE `state.qty`, BUKAN KE KOTAKNYA.
//
// Kalau tombolnya cuma mengisi kotak lalu mengandalkan event `input`, ada DUA
// jalur yang masing-masing memutuskan apa arti "kosong" — dan keduanya akan
// bercabang pada perubahan berikutnya. Yang satu menghapus entri pada nol,
// yang lain menyimpan nol; isian nol yang tersimpan ikut terkirim sebagai
// penjualan nol porsi.
// ---------------------------------------------------------------
const potonganStepper = hal.match(/pj-kurang,\s*\.pj-tambah[\s\S]{0,900}/);
if (!potonganStepper) {
  salah(`${HAL}: tidak menemukan pendengar tombol stepper — audit kehilangan sasarannya.`);
} else {
  const blok = potonganStepper[0];
  if (!/state\.qty\.(set|delete)\(/.test(blok)) {
    salah(`${HAL}: tombol − / + tidak menyentuh \`state.qty\`. Isian yang cuma ada di kotak akan hilang begitu daftarnya disaring ulang.`);
  }
  if (!/baru <= 0/.test(blok)) {
    salah(`${HAL}: tombol − tidak menjaga batas nol — jumlah bisa turun jadi negatif dan terkirim apa adanya.`);
  }
}

// ---------------------------------------------------------------
// 3. KETERANGAN ISIAN TIDAK LAGI MENCETAK SELURUH NAMANYA.
//
// Inilah blok merah di foto keluhannya. Jumlahnya tetap disebut; daftarnya
// pindah ke dialog di balik tombol "Lihat".
// ---------------------------------------------------------------
const potonganInfo = hal.match(/function renderInfo\(\)[\s\S]{0,2200}?\n  \}/);
if (!potonganInfo) {
  salah(`${HAL}: tidak menemukan renderInfo() — audit kehilangan sasarannya.`);
} else {
  const blok = potonganInfo[0];
  if (/tersembunyi\.map\(/.test(blok) && !/infoDialog/.test(blok)) {
    salah(
      `${HAL}: renderInfo() kembali mencetak nama tiap isian tersembunyi ke layar. Dengan 37 isian itu jadi paragraf ` +
        'setinggi sepertiga layar yang menutupi daftar yang sedang diisi — keluhan yang memicu perombakan ini.'
    );
  }
  // Id DAN pengambilnya, keduanya, dan dicocokkan UTUH. `/sl-lihat/` saja
  // tetap hijau untuk `id="sl-lihat-x"` — tombolnya ada di layar, tidak ada
  // yang mendengarkannya, dan tidak ada satu pun galat.
  if (!/id="sl-lihat"/.test(blok) || !/querySelector\('#sl-lihat'\)/.test(blok)) {
    salah(`${HAL}: tombol "Lihat" hilang atau tidak lagi tersambung — jumlah isian tersembunyi disebut tapi tidak ada jalan melihat yang mana.`);
  }
  if (!/tersembunyi\.length/.test(blok)) {
    salah(
      `${HAL}: renderInfo() tidak lagi menyebut jumlah isian yang TERSEMBUNYI. Staff yang menyaring daftarnya akan ` +
        'mengira Simpan cuma menyimpan yang terlihat, lalu mengetik ulang yang sudah ada.'
    );
  }
}

// ---------------------------------------------------------------
// 4. SATU PENDENGAR DI WADAHNYA, BUKAN SATU PER TOMBOL.
//
// Chip digambar ulang tiap kali jumlah isian berubah (label "Terisi · N"),
// dan baris digambar ulang tiap kali saringan berubah. Pendengar yang
// dipasang per tombol ikut hilang bersama gambar sebelumnya — sisanya diam
// tanpa satu pun pesan.
// ---------------------------------------------------------------
for (const [pola, apa] of [
  [/catSel\.addEventListener\('click'/, 'chip kategori'],
  [/querySelector\('#sl-rows'\)\.addEventListener\('click'/, 'tombol stepper'],
  [/querySelector\('#sl-rows'\)\.addEventListener\('input'/, 'kotak ketik jumlah']
]) {
  if (!pola.test(hal)) salah(`${HAL}: pendengar ${apa} tidak dipasang di wadahnya.`);
}
if (/\.pj-chip'\)\.forEach\([\s\S]{0,80}addEventListener/.test(hal)) {
  salah(`${HAL}: pendengar dipasang per chip. Chip digambar ulang tiap kali jumlah isian berubah, dan pendengarnya ikut hilang.`);
}

// ---------------------------------------------------------------
// 5. BAR BAWAH TIDAK TERTUTUP BILAH NAVIGASI.
//
// `.mobile-footer` berposisi fixed di bottom:0 dengan z-index 40. Bar yang
// ikut menempel di bottom:0 hilang persis di belakangnya — dan yang hilang
// adalah tombol Simpan.
// ---------------------------------------------------------------
const aturanBawah = css.match(/\.pj-bawah\s*\{[^}]*\}/g) ?? [];
if (!aturanBawah.length) salah(`${CSS}: aturan \`.pj-bawah\` tidak ada.`);
if (!/\.pj-bawah\s*\{\s*bottom:\s*calc\(var\(--footer-mobile-h\)/.test(css)) {
  salah(
    `${CSS}: \`.pj-bawah\` tidak dinaikkan setinggi \`--footer-mobile-h\`. Di HP, tombol Simpan akan berada persis di ` +
      'belakang bilah navigasi Staff App — terlihat "ada" di DOM, tidak bisa disentuh.'
  );
}
if (/--footer-mobile-h/.test(css) && /\.pj-bawah\s*\{\s*bottom:\s*56px/.test(css)) {
  salah(`${CSS}: tinggi bilah ditulis sebagai angka 56px, bukan variabelnya — keduanya akan bercabang.`);
}

// Bar lengketnya harus punya WADAH yang membatasinya. `position: sticky;
// bottom: 0` berhenti di ujung induknya — kalau induknya seluruh layar, bar
// Simpan tetap menempel menutupi rekap hari ini di bawahnya, yaitu rekap yang
// justru dibaca sesudah menyimpan. Tidak melempar galat, cuma menutupi.
if (!/<div class="pj-wadah">[\s\S]{0,600}?panel-lengket-bawah pj-bawah/.test(hal)) {
  salah(
    `${HAL}: bar bawah tidak dibungkus \`.pj-wadah\` bersama daftarnya. Lengketnya akan berlanjut sampai ujung halaman ` +
      'dan menutupi rekap hari ini.'
  );
}

// Kelas yang dipakai JS harus punya aturannya. Kelas tanpa aturan tidak
// melempar apa pun: layarnya cuma tampil tanpa gaya, dan itu terbaca sebagai
// "CSS-nya belum dimuat".
for (const kelas of ['pj-konteks', 'pj-cari', 'pj-tab', 'pj-chip', 'pj-baris', 'pj-step', 'pj-b', 'pj-q', 'pj-ring', 'pj-lihat', 'pj-wadah', 'pj-daftar', 'pj-kosong']) {
  if (!hal.includes(kelas)) salah(`${HAL}: kelas "${kelas}" tidak lagi dipakai — aturan CSS-nya jadi kode mati.`);
  if (!new RegExp(`\\.${kelas}[\\s,{:.]`).test(css)) salah(`${CSS}: kelas "${kelas}" dipakai di JS tapi tidak ada aturannya.`);
}

// Warna aksen turunan `--color-primary`, yang dipasang per BU sesudah login.
// Kode warna mati di sini berarti layar ini satu-satunya yang tidak ikut
// berganti warna saat BU-nya berganti — dan itu terlihat seperti kerusakan.
const blokPj = (css.match(/\.pj-[a-z-]+[^{]*\{[^}]*\}/g) ?? []).join('\n');
for (const m of blokPj.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
  if (m[0].toLowerCase() === '#fff' || m[0].toLowerCase() === '#ffffff') continue; // teks di atas tombol primer
  salah(`${CSS}: aturan \`.pj-*\` memakai warna mati ${m[0]} — layar ini tidak akan ikut tema BU.`);
}

// ---------------------------------------------------------------
// 6. REKAP WHATSAPP DIKELOMPOKKAN PER KATEGORI.
// ---------------------------------------------------------------
for (const f of ['kelompokRekap', 'teksRekapWa']) {
  if (!new RegExp(`export function ${f}\\(`).test(murni)) salah(`${MURNI}: \`${f}\` tidak diekspor.`);
}
if (!/import \{ teksRekapWa \} from '\.\/rekap-wa\.js'/.test(hal)) {
  salah(`${HAL}: teks rekap tidak lagi lewat \`rekap-wa.js\` — aturannya akan ditulis ulang di layar dan bercabang dari tesnya.`);
}
const potonganShare = hal.match(/#sl-share[\s\S]{0,1400}?shareDialog\(/);
if (!potonganShare) {
  salah(`${HAL}: tidak menemukan tombol kirim rekap — audit kehilangan sasarannya.`);
} else {
  const blok = potonganShare[0];
  if (!/teksRekapWa\(/.test(blok)) salah(`${HAL}: tombol kirim rekap tidak memanggil teksRekapWa().`);
  if (!/kategori:/.test(blok)) {
    salah(
      `${HAL}: kategori tidak ikut dikirim ke teksRekapWa(). Tanpa itu SELURUH menu jatuh ke kelompok "Lainnya" — ` +
        'rekapnya tetap benar angkanya, tapi pengelompokan yang jadi alasan perubahan ini hilang tanpa jejak.'
    );
  }
}
if (/filter\(Boolean\)/.test(murni)) {
  salah(
    `${MURNI}: \`filter(Boolean)\` membuang baris kosong — dan baris kosong di sini ADALAH pemisah antar kelompok. ` +
      'Seluruh rekap akan menempel jadi satu blok. (Kesalahan yang sama pernah terjadi di pesan cuti.)'
  );
}

// Totalnya dihitung dari daftar yang sama dengan yang dicetak, bukan
// diterima sebagai parameter dari pemanggilnya.
if (/function teksRekapWa\(\{[^}]*\btotal\b/.test(murni)) {
  salah(`${MURNI}: teksRekapWa() menerima total dari luar. Total yang datang dari perhitungan lain suatu hari tidak akan cocok dengan daftarnya.`);
}

// ---------------------------------------------------------------
// 7. BAHAN memakai POLA YANG SAMA, bukan salinannya.
//
// Layar Bahan ikut memakai `pj-konteks` / `pj-cari` / `pj-chip` supaya dua
// layar yang paling sering dibuka staff tidak punya dua tata letak berbeda
// untuk hal yang sama. Yang dijaga di sini: barisnya ada, DAN isinya
// digambar — baris konteks kosong jauh lebih buruk daripada dropdown, karena
// outlet yang sedang aktif jadi tidak terlihat sama sekali.
// ---------------------------------------------------------------
const BAHAN = 'js/modules/inventory/inventory.page.js';
const bahanMentah = baca(BAHAN);
if (bahanMentah) {
  const bahan = tanpaKomentar(bahanMentah);
  for (const [pola, pesan] of [
    [/id="inv-konteks"/, 'baris konteks tidak ada'],
    [/class="pj-cari"/, 'kotak cari lebar penuh tidak ada'],
    [/class="pj-chip" id="inv-/, 'tindakan lain tidak lagi jadi chip — enam tombol sejajar akan membungkus jadi tiga baris di 390px'],
    [/renderKonteksBahan\(\)\s*\{[\s\S]{0,900}?inv-konteks'\)\.innerHTML/, 'renderKonteksBahan() tidak mengisi #inv-konteks — barisnya ada tapi kosong, dan outlet yang aktif jadi tidak terlihat']
  ]) {
    if (!pola.test(bahan)) salah(`${BAHAN}: ${pesan}.`);
  }

  // DIPANGGIL SAAT LAYARNYA DIBUKA, bukan cuma saat outletnya berganti.
  //
  // Barisnya digambar kosong oleh innerHTML di atas; isinya datang dari
  // fungsi ini. Tanpa panggilan pembuka, layar Bahan terbuka dengan baris
  // konteks KOSONG sampai orangnya mengganti outlet — dan outlet yang sedang
  // dilihat jadi tidak tertulis di mana pun. Tidak ada galat, cuma kosong.
  //
  // Yang dicek PANGGILAN PEMBUKANYA, bukan jumlah panggilan: menghitung
  // kemunculan membuat audit ini tetap hijau selama masih ada panggilan di
  // tempat lain — percobaan pertama memang begitu, dan sabotasenya lolos.
  if (!/await refresh\(\);\s*\n\s*renderKonteksBahan\(\);/.test(bahan)) {
    salah(
      `${BAHAN}: renderKonteksBahan() tidak dipanggil tepat sesudah pemuatan pertama. ` +
        'Layar Bahan terbuka dengan baris konteks kosong sampai outletnya diganti — tanpa satu pun galat.'
    );
  }

  // Kategori ikut disebut di baris konteks justru KARENA kotaknya dilipat.
  // Saringan yang aktif tapi tidak terlihat adalah cara tercepat membuat
  // orang menyimpulkan "stoknya hilang" — padahal yang hilang cuma barisnya.
  //
  // Dicari DI DALAM badan fungsinya. Mencarinya di seluruh berkas membuat
  // pemeriksaan ini hijau karena `gambarStok()` membaca kotak yang sama.
  const badanKonteks = bahan.match(/function renderKonteksBahan\(\)[\s\S]{0,1400}?\n  \}/);
  if (!badanKonteks) {
    salah(`${BAHAN}: badan renderKonteksBahan() tidak ketemu — audit kehilangan sasarannya.`);
  } else if (!/#inv-cat/.test(badanKonteks[0])) {
    salah(`${BAHAN}: baris konteks tidak menyebut kategori yang sedang disaring. Saringan aktif yang tak terlihat terbaca sebagai stok yang hilang.`);
  }
}

// ---------------------------------------------------------------
if (gagal) {
  console.error(`\n${gagal} masalah ditemukan.`);
  process.exit(1);
}
console.log('✅ audit-penjualan-ui: bersih.');
