/**
 * AUDIT: pilihan tanggal di layar Penjualan staff.
 *
 * ============ SATU KOTAK YANG BISA MEMINDAHKAN SEHARI PENUH ============
 *
 *   "kenapa seperti ini … karena ini penjualan kemarin, hubungannya sama
 *    stock hari ini"
 *
 * Layar ini dulu mengunci tanggalnya ke hari ini, dan karena itu penjualan
 * yang terlewat semalam tidak punya jalan sama sekali di Staff App. Sekarang
 * tanggalnya bisa dipilih — dan sejak itu, satu kotak di antara dua dropdown
 * menentukan ke tanggal mana sehari penuh penjualan DAN potongan stoknya
 * mendarat.
 *
 * Yang dijaga di sini adalah hal-hal yang kalau hilang membuat kotak itu
 * memindahkan data tanpa ada yang sadar:
 *
 *   1. Batasnya ditegakkan di KODE, bukan cuma atribut `min`/`max`.
 *   2. Aturannya tinggal di satu modul, bukan ditulis ulang di layar.
 *   3. Tanggal yang bukan hari ini TERLIHAT — di kotak peringatan, di tombol,
 *      dan di satu konfirmasi sebelum tersimpan.
 *   4. Berganti tanggal mengosongkan isian, seperti berganti outlet.
 *   5. Harga ikut dimuat ulang: harga hari ini bukan harga tiga hari lalu.
 *   6. Rekap & teks WhatsApp mengikuti tanggal yang dipilih, bukan hari ini.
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

// ---------------------------------------------------------------
// 2. Aturannya di satu modul.
// ---------------------------------------------------------------
const murni = baca('js/modules/sales/tanggal-penjualan.js');
if (murni) {
  const kode = bersih(murni, 'tanggal-penjualan.js', ['export function bolehPilihTanggal']);
  for (const f of ['mundurHari', 'selisihHari', 'bolehPilihTanggal', 'pesanTanggal']) {
    if (!new RegExp(`export function ${f}\\(`).test(kode)) salah(`tanggal-penjualan.js: \`${f}\` tidak diekspor.`);
  }
  if (!/export const BATAS_MUNDUR_HARI = 3/.test(kode)) {
    salah('tanggal-penjualan.js: batas mundurnya bukan 3 hari lagi. Kalau memang digeser, geser juga alasannya di kepala berkas — angka tanpa alasan akan digeser lagi oleh orang berikutnya.');
  }
  // Masa depan ditolak TERPISAH: ia hampir selalu salah ketik, dan
  // menggabungkannya ke kalimat "maksimal 3 hari" membuat orangnya mencari
  // kesalahan di tempat yang tidak ada.
  if (!/masa depan/.test(kode)) {
    salah('tanggal-penjualan.js: tanggal di masa depan tidak ditolak dengan kalimatnya sendiri.');
  }
  // Hitungan tanggal harus lewat Date, bukan potong-sambung string: pergantian
  // bulan, tahun, dan tahun kabisat pecah tepat di tempat yang jarang diuji.
  if (!/new Date\(`\$\{hariIni\}T00:00:00Z`\)/.test(kode)) {
    salah('tanggal-penjualan.js: hitungan mundurnya tidak memakai Date — pergantian bulan/tahun/kabisat akan salah beberapa hari dalam setahun.');
  }
  if (!/Admin Portal/.test(kode)) {
    salah('tanggal-penjualan.js: penolakan "terlalu lama" tidak menunjuk jalan keluarnya.');
  }
}

// ---------------------------------------------------------------
// Layar staff.
// ---------------------------------------------------------------
const hal = baca('js/modules/sales/sales.page.js');
if (hal) {
  const kode = bersih(hal, 'sales.page.js', ['sl-tanggal']);

  if (!/id="sl-tanggal"/.test(kode)) {
    salah('sales.page.js: kotak tanggal tidak ada — penjualan yang terlewat semalam kembali tidak punya jalan di Staff App.');
  }
  // (2) Memakai modulnya, bukan menulis ulang aturannya.
  if (!/bolehPilihTanggal\(hariIni, pilih\)/.test(kode)) {
    salah('sales.page.js: batas tanggalnya tidak lewat `bolehPilihTanggal` — aturannya akan bercabang dari modulnya.');
  }
  if (!/mundurHari\(hariIni, BATAS_MUNDUR_HARI\)/.test(kode)) {
    salah('sales.page.js: batas paling awal dihitung sendiri di layar, bukan dari modulnya.');
  }
  // (1) `min`/`max` saja tidak cukup: ia menghalangi pemilih bawaan, bukan
  // nilai yang diketik langsung atau dikirim peramban lama.
  if (!/min="\$\{tanggalPalingAwal\}" max="\$\{hariIni\}"/.test(kode)) {
    salah('sales.page.js: kotak tanggal tidak dibatasi di atributnya — pemilih bawaan akan menawarkan tanggal yang pasti ditolak.');
  }

  // (3) TERLIHAT di tiga tempat.
  if (!/id="sl-tgl-warning"/.test(kode) || !/pesanTanggal\(hariIni, state\.tanggal\)/.test(kode)) {
    salah('sales.page.js: tidak ada penanda bahwa tanggalnya bukan hari ini.');
  }
  if (!/tombol\.textContent = `Simpan Penjualan \$\{fmtDate\(state\.tanggal\)\}`/.test(kode)) {
    salah('sales.page.js: tombol Simpan tidak menyebut tanggalnya. Kotak peringatan di layar yang penuh terlalu mudah terlewat; tombol yang bunyinya berubah tidak.');
  }
  if (!/title: `Catat di \$\{fmtDate\(state\.tanggal\)\}\?`/.test(kode)) {
    salah('sales.page.js: menyimpan ke tanggal mundur tidak dikonfirmasi. Dua penanda pasif bisa terlewat oleh orang yang sedang buru-buru menutup shift.');
  }
  // Penandanya harus IKUT HILANG saat kembali ke hari ini. Peringatan yang
  // tertinggal di layar lebih buruk daripada tidak ada: yang berikutnya akan
  // diabaikan.
  if (!/if \(!pesan\) \{[\s\S]{0,120}kotak\.innerHTML = '';/.test(kode)) {
    salah('sales.page.js: penanda tanggal tidak dibersihkan saat kembali ke hari ini.');
  }

  // (4) Isian tidak ikut berpindah tanggal — alasannya sama persis dengan
  // berganti outlet, dan akibatnya sama: angka mendarat di tempat yang salah.
  if (!/title: 'Pindah tanggal\?'/.test(kode)) {
    salah('sales.page.js: berganti tanggal tidak mengosongkan isian. Angka yang masih menempel akan tercatat di tanggal yang tidak dimaksudkan, lengkap dengan potongan stoknya.');
  }

  // (5) & (6) Harga, rekap, dan teks WhatsApp ikut tanggalnya.
  for (const [pola, apa] of [
    [/listHargaAktif\(businessUnitId, \{ tanggal: state\.tanggal \}\)/, 'harga'],
    [/getSalesSummary\(state\.outletId, state\.tanggal\)/, 'rekap'],
    [/listSalesHariIni\(state\.outletId, state\.tanggal\)/, 'daftar baris'],
    [/recordSales\(\{ businessUnitId, outletId: state\.outletId, date: state\.tanggal/, 'penyimpanan'],
    [/fmtDate\(state\.tanggal\),/, 'teks WhatsApp']
  ]) {
    if (!pola.test(kode)) {
      salah(`sales.page.js: ${apa} masih memakai tanggal hari ini, bukan tanggal yang dipilih — layarnya akan mencampur dua tanggal sekaligus.`);
    }
  }
  // Tidak boleh ada sisa tetapan `const date = todayWIB()` yang dipakai
  // diam-diam di salah satu jalur.
  if (/const date = todayWIB\(\)/.test(kode)) {
    salah('sales.page.js: masih ada tetapan `date` dari todayWIB() — salah satu jalur akan memakai hari ini sementara layarnya menampilkan tanggal lain.');
  }
}

if (gagal === 0) {
  console.log(
    'Tanggal penjualan staff: dibatasi di kode & atribut, aturannya satu modul, tanggal mundur terlihat di tiga ' +
      'tempat, isian dikosongkan saat berpindah, dan harga/rekap ikut tanggalnya. ✅'
  );
}
process.exit(gagal === 0 ? 0 : 1);
