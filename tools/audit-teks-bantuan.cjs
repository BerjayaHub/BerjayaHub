/**
 * AUDIT: panjang teks bantuan di layar yang dipakai staff dari HP.
 *
 * ============ KELUHANNYA ============
 *
 *   "ada banyak teks label panjang di atas tombol tombol"
 *
 * Layar-layar ini terlanjur memakai satu bentuk — paragraf abu-abu di atas
 * tombol — untuk tiga jenis kalimat yang waktu bacanya sangat berbeda.
 * `dispatch.page.js` sempat memuat 3.449 huruf teks bantuan dalam 14 paragraf,
 * yang terpanjang 491 huruf: sekitar tujuh baris di layar 390px sebelum satu
 * tombol pun terlihat.
 *
 * ============ ATURAN YANG DITEGAKKAN ============
 *
 *   1. Perlu untuk memutuskan ketukan berikutnya -> tetap terlihat, SATU
 *      baris (<= BATAS_PARAGRAF huruf), di bawah kontrolnya.
 *   2. Akibat dari tindakannya -> dialog konfirmasi, bukan paragraf.
 *   3. Latar belakang & alasan aturannya -> `caraKerjaHtml()`, dilipat, di
 *      BAWAH kartu.
 *
 * Audit ini menegakkan nomor 1: paragraf bantuan yang BERDIRI BEBAS di berkas
 * ini tidak boleh lebih panjang dari ambangnya. Yang ada di dalam
 * `caraKerjaHtml(...)` dikecualikan — di sana memang tempatnya.
 *
 * ============ KENAPA DAFTAR BERKASNYA DITULIS, BUKAN SEMUA ============
 *
 * Layar Admin Portal & Owner dipakai di komputer, sambil duduk, dan
 * penjelasan panjang di sana memang berguna. Memaksa aturan HP ke sana akan
 * memotong keterangan yang justru dibaca. Daftar ini berisi layar yang
 * dipakai staff sambil berdiri memegang barang.
 */
const fs = require('fs');
const path = require('path');

const AKAR = path.dirname(__dirname);
let gagal = 0;
const salah = (pesan) => {
  gagal++;
  console.error(`❌ ${pesan}`);
};

// Daftar awalnya cuma empat berkas — yang sedang dikerjakan saat aturan ini
// dibuat. Survei berikutnya menemukan dua paragraf panjang lagi di layar
// staff yang TIDAK ada di daftar itu (Kas dan Cuti), dan auditnya hijau
// selama itu. Daftar yang ditulis tangan hanya menjaga yang sempat diingat.
const BERKAS_STAFF = [
  'js/modules/sales/sales.page.js',
  'js/modules/inventory/inventory.page.js',
  'js/modules/inventory/nota-staff.js',
  'js/modules/dispatch/dispatch.page.js',
  'js/modules/cash/cash.page.js',
  'js/modules/leave/leave.page.js',
  'js/modules/asset/asset.page.js',
  'js/modules/attendance/attendance.page.js',
  'js/modules/attendance/kartu-presensi.js',
  'js/modules/cleaning/cleaning.page.js',
  'js/modules/konten/konten.page.js',
  'js/modules/menu/menu.page.js',
  'js/modules/production/production.page.js',
  'js/modules/profile/profile.page.js',
  'js/modules/reservation/reservation.page.js',
  'js/modules/shift/shift.page.js',
  'js/modules/sparepart/sparepart.page.js',
  'js/modules/sparepart/penjualan-bengkel.page.js'
];

const MURNI = 'js/core/cara-kerja.js';

const baca = (rel) => {
  const p = path.join(AKAR, rel);
  if (!fs.existsSync(p)) {
    salah(`${rel} tidak ada — audit ini kehilangan sasarannya.`);
    return null;
  }
  return fs.readFileSync(p, 'utf8');
};

// ---------------------------------------------------------------
// 0. Ambangnya dibaca DARI MODULNYA, tidak ditulis ulang di sini.
//
// Ambang yang disalin ke audit adalah ambang yang akan bercabang dari yang
// dipakai layar — dan cabangnya tidak terlihat, karena keduanya tetap angka
// yang masuk akal.
// ---------------------------------------------------------------
const murni = baca(MURNI);
if (!murni) process.exit(1);
const cocokBatas = murni.match(/export const BATAS_PARAGRAF = (\d+)/);
if (!cocokBatas) {
  salah(`${MURNI}: BATAS_PARAGRAF tidak lagi diekspor sebagai angka — audit kehilangan ambangnya.`);
  process.exit(1);
}
const BATAS = Number(cocokBatas[1]);

for (const f of ['caraKerjaHtml', 'terlaluPanjang']) {
  if (!new RegExp(`export function ${f}\\(`).test(murni)) salah(`${MURNI}: \`${f}\` tidak diekspor.`);
}
if (!/escapeHtml\(judul\)/.test(murni)) {
  salah(`${MURNI}: judul tidak di-escape. Judul datang dari pemanggil; isi memang HTML mentah, judul tidak.`);
}

/**
 * Buang seluruh isi panggilan `caraKerjaHtml(...)` dengan menghitung kurung.
 *
 * Regex `caraKerjaHtml\([\s\S]*?\)` TIDAK bisa dipakai: isinya sendiri memuat
 * tanda kurung (`<p class="...">`, `(0199)`, dan sebagainya), jadi yang
 * terpotong berhenti di kurung pertama dan sisa penjelasannya tetap terhitung
 * sebagai paragraf bebas.
 */
function tanpaCaraKerja(isi) {
  let keluar = '';
  let i = 0;
  while (i < isi.length) {
    const mulai = isi.indexOf('caraKerjaHtml(', i);
    if (mulai === -1) {
      keluar += isi.slice(i);
      break;
    }
    keluar += isi.slice(i, mulai);
    let j = mulai + 'caraKerjaHtml('.length;
    let dalam = 1;
    while (j < isi.length && dalam > 0) {
      if (isi[j] === '(') dalam++;
      else if (isi[j] === ')') dalam--;
      j++;
    }
    i = j;
  }
  return keluar;
}

/** Teks terbaca dari satu potongan HTML di dalam template literal. */
function teksBersih(html) {
  return String(html)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\$\{[^}]*\}/g, 'X') // nilai sisipan tidak dihitung panjangnya
    .replace(/&[a-z]+;/g, 'x')
    .replace(/\s+/g, ' ')
    .trim();
}

const POLA_BANTUAN = /<p[^>]*(?:class="(?:report-note|field-help)"|color:var\(--color-text-muted\))[^>]*>([\s\S]*?)<\/p>/g;

for (const rel of BERKAS_STAFF) {
  const isi = baca(rel);
  if (!isi) continue;

  // Penjelasan yang dilipat HARUS lewat fungsinya, bukan <details> tulisan
  // tangan. Tanpa jangkar itu, audit ini tidak punya cara membedakan "sudah
  // dilipat" dari "masih menumpuk di atas tombol".
  if (/<details class="cara-kerja"/.test(isi)) {
    salah(`${rel}: menulis sendiri <details class="cara-kerja"> alih-alih memakai caraKerjaHtml(). Jangkarnya hilang dan audit ini jadi buta.`);
  }

  const bebas = tanpaCaraKerja(isi);
  for (const m of bebas.matchAll(POLA_BANTUAN)) {
    const teks = teksBersih(m[1]);
    if (teks.length <= BATAS) continue;
    const baris = bebas.slice(0, m.index).split('\n').length;
    salah(
      `${rel}:~${baris}: paragraf bantuan ${teks.length} huruf berdiri bebas (ambang ${BATAS}). ` +
        `Potong jadi satu baris, pindahkan akibatnya ke dialog konfirmasi, dan turunkan latar belakangnya ke caraKerjaHtml(). ` +
        `Awalnya: "${teks.slice(0, 70)}…"`
    );
  }
}

// ---------------------------------------------------------------
// Kelas yang dipakai fungsinya harus punya aturannya, dan penanda buka/tutup
// harus ada: <details> tanpa tanda panah di layar sentuh tidak terbaca
// sebagai sesuatu yang bisa dibuka.
// ---------------------------------------------------------------
const css = baca('css/styles.css');
if (css) {
  for (const sel of ['.cara-kerja', '.cara-kerja-isi', '.grup-isian', '.grup-judul']) {
    if (!new RegExp(`\\${sel}[\\s,{:>.]`).test(css)) salah(`css/styles.css: aturan \`${sel}\` tidak ada.`);
  }
  if (!/\.cara-kerja\[open\] > summary::after/.test(css)) {
    salah('css/styles.css: tidak ada penanda terbuka/tertutup pada `.cara-kerja`. Judul tanpa tanda panah tidak terbaca sebagai sesuatu yang bisa dibuka.');
  }
}

// ---------------------------------------------------------------
if (gagal) {
  console.error(`\n${gagal} masalah ditemukan.`);
  process.exit(1);
}
console.log(`✅ audit-teks-bantuan: tidak ada paragraf bantuan di atas ${BATAS} huruf yang berdiri bebas di layar staff.`);
