// =========================================================
// "CARA KERJA …" — SATU BENTUK UNTUK PENJELASAN YANG DILIPAT.
//
// ============ MASALAH YANG DIPECAHKAN ============
//
//   "ada banyak teks label panjang di atas tombol tombol"
//
// Layar Staff App terlanjur memakai satu bentuk untuk tiga jenis kalimat yang
// sangat berbeda: paragraf abu-abu di atas tombol. `dispatch.page.js` sendiri
// memuat 3.449 huruf teks bantuan dalam 14 paragraf, yang terpanjang 491
// huruf — sekitar tujuh baris di layar 390px sebelum satu tombol pun terlihat.
//
// ============ ATURAN TIGA TINGKAT ============
//
//   1. PERLU UNTUK MEMUTUSKAN KETUKAN BERIKUTNYA
//      -> tetap terlihat, SATU BARIS, di bawah kontrolnya (`field-help`).
//      Tidak pernah tooltip: panduan Carbon menyebut helper text yang selalu
//      tampak sebagai pilihan yang benar untuk informasi wajib-tahu, dan NN/g
//      melarang menaruh informasi yang dibutuhkan untuk menyelesaikan tugas
//      di dalam tooltip — tooltip menghilang.
//
//   2. AKIBAT DARI TINDAKANNYA
//      -> pindah ke DIALOG KONFIRMASI saat tombolnya ditekan. Dibaca tepat
//      ketika berguna, bukan lima menit sebelumnya di paragraf yang dilewati.
//
//   3. LATAR BELAKANG & ALASAN ATURANNYA
//      -> itulah yang dilipat di sini, dan letaknya DI BAWAH kartu.
//
// Hanya tingkat 3 yang dilipat. NN/g: jangan lebih dari dua tingkat
// penyembunyian, dan jangan menyembunyikan apa pun yang kritis — dalam studi
// mereka, menyembunyikan navigasi utama memotong keterlihatannya hampir
// separuh. Itu alasan tingkat 1 dan 2 TIDAK ikut masuk ke sini.
//
// ============ KENAPA SATU FUNGSI, BUKAN <details> DI TIAP LAYAR ============
//
// Supaya ada satu jangkar yang bisa diperiksa. `audit-teks-bantuan.cjs`
// menghitung paragraf panjang yang berdiri bebas di layar staff dan
// mengecualikan yang ada di dalam hasil fungsi ini — tanpa jangkar, auditnya
// tidak punya cara membedakan "sudah dilipat" dari "masih menumpuk di atas
// tombol".
// =========================================================

import { escapeHtml } from './ui.js';

/** Panjang maksimal satu paragraf bantuan yang boleh berdiri bebas di layar. */
export const BATAS_PARAGRAF = 240;

/**
 * Apakah teks ini terlalu panjang untuk ditampilkan apa adanya?
 *
 * Dipakai auditnya, dan sengaja diekspor supaya ambangnya cuma ada di satu
 * tempat: ambang yang ditulis ulang di audit adalah ambang yang akan
 * bercabang dari yang dipakai layar.
 */
export function terlaluPanjang(teks, batas = BATAS_PARAGRAF) {
  return String(teks ?? '').trim().length > batas;
}

/**
 * Penjelasan latar belakang yang dilipat.
 *
 * @param {string} judul Tanpa tanda panah — penanda buka/tutupnya dari CSS.
 * @param {string} isiHtml HTML, SUDAH aman. Judulnya yang di-escape di sini.
 * @returns {string}
 */
export function caraKerjaHtml(judul, isiHtml) {
  // Judul di-escape, isi TIDAK. Keduanya tidak pernah digabung jadi satu
  // perlakuan: isi penjelasan memang memuat <strong> dan <br />, dan judul
  // datang dari pemanggilnya. Menyamakan keduanya berarti salah satunya
  // pasti salah.
  return `<details class="cara-kerja"><summary>${escapeHtml(judul)}</summary><div class="cara-kerja-isi">${isiHtml}</div></details>`;
}
