/* VERSI APLIKASI — dan jawaban atas "perlu dimuat ulang tidak?".
 *
 * ============ KENAPA ANGKA VERSI SAJA TIDAK CUKUP ============
 *
 * Menulis "v2026.12.24" di pojok layar memberi tahu versi yang SEDANG
 * berjalan, tetapi bukan yang ditanyakan orang. Yang ditanyakan selalu: "punya
 * saya sudah yang terbaru belum?" — dan untuk menjawabnya, angka di layar
 * harus dibandingkan dengan sesuatu di server.
 *
 * Aplikasi ini PWA tanpa langkah build, dan service worker-nya tidak
 * menyimpan berkas apa pun (lihat `sw.js`). Jadi yang menahan versi lama di HP
 * adalah cache HTTP peramban biasa — dan orang tidak punya cara tahu bahwa
 * yang dilihatnya sudah ketinggalan. Selama ini satu-satunya petunjuknya
 * adalah fitur baru yang "tidak muncul", yang terbaca sebagai kerusakan.
 *
 * ============ GAGAL = DIAM, BUKAN MENUDUH ============
 *
 * Kalau `versi.json` tidak bisa diambil (sinyal mati, berkasnya belum
 * di-deploy), tidak ada apa pun yang ditampilkan selain versi lokal. Menebak
 * "mungkin ada versi baru" saat server tidak terjawab akan membuat orang
 * memuat ulang berkali-kali tanpa hasil, lalu berhenti memercayai tandanya.
 */

/** Versi berkas yang SEDANG berjalan di perangkat ini.
 *
 *  WAJIB dinaikkan bersama setiap deploy, dan nilainya harus sama persis
 *  dengan isi `versi.json` di akar repo. Dijaga `audit-versi.cjs`: dua angka
 *  yang berbeda membuat setiap orang melihat "versi baru tersedia" selamanya,
 *  dan tanda yang selalu menyala sama saja dengan tanda yang tidak ada. */
export const VERSI = '2026.12.24-4';

/** Alamat berkas penanda versi di server. */
const BERKAS_VERSI = './versi.json';

/**
 * Apakah versi server lebih baru daripada yang sedang berjalan?
 *
 * Dibandingkan sebagai TEKS, bukan diurai jadi angka. Formatnya
 * `YYYY.MM.DD-n`, yang memang sudah urut secara teks, dan pembanding teks
 * tidak pernah melempar pada format tak terduga — ia cuma menjawab "berbeda".
 *
 * Yang dipakai adalah "berbeda", bukan "lebih besar". Sebabnya praktis: deploy
 * yang DIBATALKAN mengembalikan server ke versi lama, dan perangkat yang
 * terlanjur memegang versi baru justru perlu dimuat ulang juga. Perbandingan
 * "lebih besar" akan diam dalam keadaan itu.
 */
export function adaVersiBaru(lokal, server) {
  const a = String(lokal ?? '').trim();
  const b = String(server ?? '').trim();
  if (!a || !b) return false; // salah satunya tidak terbaca -> jangan menuduh
  return a !== b;
}

/**
 * Tanya server versi apa yang sedang dilayani.
 *
 * `cache: 'no-store'` + parameter waktu: tanpa keduanya, permintaan ini
 * dijawab oleh cache yang SAMA dengan yang membuat aplikasinya ketinggalan —
 * jadi pemeriksa versinya ikut membaca versi lama dan selamanya melaporkan
 * "sudah terbaru".
 */
export async function ambilVersiServer() {
  try {
    const r = await fetch(`${BERKAS_VERSI}?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const data = await r.json();
    const v = String(data?.versi ?? '').trim();
    return v || null;
  } catch {
    return null;
  }
}
