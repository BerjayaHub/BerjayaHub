/* NAMA YANG DITAMPILKAN — satu aturan untuk semua layar.
 *
 * `full_name` adalah nama resmi: ia muncul di rekap presensi, laporan NBM,
 * pesan cuti, dan dokumen cetak. Yang dipakai untuk MENYAPA orang berbeda —
 * "Halo, Muhamad Rizki Pratama 👋" di bilah atas HP terpotong sebelum selesai,
 * dan tidak terdengar seperti sapaan.
 *
 * Sejak 0211 ada `nickname`, dan ia BOLEH KOSONG. Yang kosong jatuh ke kata
 * pertama `full_name` — persis perilaku sebelum kolom itu ada. Jadi tidak ada
 * staff lama yang perlu diisi ulang, dan tidak ada sapaan yang mendadak
 * kosong.
 *
 * Modul murni: tanpa DOM, tanpa jaringan. Aturan "mana yang dipakai" ditulis
 * sekali di sini karena ia dibutuhkan di beberapa layar, dan dua salinan akan
 * menyimpang pada perubahan pertama yang hanya disentuh di satu sisi.
 */

/**
 * Nama untuk menyapa: panggilan kalau ada, kata pertama nama lengkap kalau
 * tidak.
 *
 * Mengembalikan string kosong HANYA kalau keduanya memang kosong. Pemanggil
 * yang butuh cadangan ("Halo") menyediakannya sendiri — modul ini tidak
 * mengarang nama.
 */
export function namaTampil(profile) {
  const panggilan = String(profile?.nickname ?? '').trim();
  if (panggilan) return panggilan;

  /* Dipecah dengan `/\s+/`, bukan `split(' ')`.

     Nama yang diketik dengan dua spasi ("Muhamad  Rizki") menghasilkan elemen
     KOSONG di posisi pertama pada `split(' ')` — dan sapaannya jadi "Halo,  👋"
     tanpa nama. Itu bukan kasus pinggiran: data staff ini diketik manusia di
     HP. */
  const lengkap = String(profile?.full_name ?? '').trim();
  if (!lengkap) return '';
  return lengkap.split(/\s+/)[0] ?? '';
}

/**
 * Inisial untuk avatar.
 *
 * Diambil dari nama LENGKAP, bukan dari panggilan — dua huruf dari nama
 * lengkap lebih membedakan orang di daftar ("MS" vs "MR") daripada dua huruf
 * pertama panggilan yang sering sama ("Mu" vs "Mu").
 */
export function inisialNama(profile) {
  const lengkap = String(profile?.full_name ?? '').trim();
  const sumber = lengkap || String(profile?.nickname ?? '').trim();
  if (!sumber) return '?';
  return sumber
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
}
