/**
 * Ingatan pemakaian modul: berapa kali orang ini membuka tiap modul.
 *
 * Dipakai beranda Staff App untuk mengangkat modul yang benar-benar sering
 * dipakai ke kelompok paling atas. Aturannya — termasuk kapan boleh dan tidak
 * boleh mengelompokkan — ada di `modul-sering.js`; berkas ini hanya soal
 * menyimpan dan membacanya.
 *
 * localStorage, BUKAN sessionStorage (kebalikan dari `ingatan-layar.js`):
 * kebiasaan terbentuk lintas hari, dan hitungan yang hangus tiap kali aplikasi
 * ditutup tidak akan pernah mencapai ambangnya.
 *
 * DISIMPAN PER ORANG. Satu HP di outlet sering dipakai bergantian beberapa
 * staff. Tanpa pemisahan per pengguna, kebiasaan kasir pagi akan menyusun
 * beranda staff sore — dan yang terlihat bukan "datanya tercampur" melainkan
 * "aplikasinya menaruh tombol di tempat yang aneh".
 *
 * TIDAK PERNAH MELEMPAR. Semua akses dibungkus try/catch: localStorage bisa
 * ditolak di mode penyamaran, bisa penuh, dan isinya bisa rusak kalau ada versi
 * lama yang menulis bentuk berbeda. Tidak satu pun dari itu boleh menghalangi
 * beranda tergambar — kalau ingatannya hilang, yang terjadi paling buruk adalah
 * modulnya kembali tampil dalam satu daftar biasa.
 */

import { catatPemakaian } from './modul-sering.js';

const PREFIKS = 'berjaya_pakai_modul:';

const kunci = (userId) => `${PREFIKS}${userId || 'anon'}`;

/** Hitungan pemakaian milik satu orang. Selalu objek, tidak pernah null. */
export function bacaPemakaian(userId) {
  try {
    const mentah = localStorage.getItem(kunci(userId));
    if (!mentah) return {};
    const data = JSON.parse(mentah);
    // Array dan null juga bertipe 'object'; keduanya bukan bentuk yang
    // dimaksud, dan memakainya apa adanya menghasilkan hitungan yang
    // diam-diam selalu nol.
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}

/** Tambah satu hitungan untuk sebuah modul. */
export function catatModulDibuka(userId, code) {
  if (!code) return;
  try {
    const baru = catatPemakaian(bacaPemakaian(userId), code);
    localStorage.setItem(kunci(userId), JSON.stringify(baru));
  } catch {
    /* Penyimpanan penuh atau ditolak — pengelompokan beranda tidak sepenting
       itu. Diamkan; jangan sampai satu modul gagal dibuka karenanya. */
  }
}
