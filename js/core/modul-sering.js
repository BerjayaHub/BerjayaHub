/* MODUL YANG SERING DIPAKAI — aturan pengelompokan beranda Staff App.
 *
 * Beranda bisa memuat sepuluh modul atau lebih, dan setiap orang sebenarnya
 * hanya memakai tiga-empat di antaranya setiap hari. Sisanya tetap perlu ada,
 * tetapi tidak perlu bersaing memperebutkan ibu jari.
 *
 * ============ KENAPA DARI PEMAKAIAN, BUKAN DARI DAFTAR TETAP ============
 *
 * Pilihan pertama yang gampang adalah menuliskan "modul penting" sebagai daftar
 * tetap di kode. Itu ditolak: staff dapur, kasir, dan admin outlet memakai modul
 * yang berbeda-beda, dan daftar tetap berarti menebak untuk semua orang
 * sekaligus. Tebakan yang salah tidak terasa seperti tebakan — ia terasa seperti
 * aplikasi yang menaruh tombol di tempat yang aneh.
 *
 * Jadi urutannya datang dari pemakaian orang itu sendiri, disimpan di
 * perangkatnya.
 *
 * ============ SYARAT "CUKUP BUKTI" ============
 *
 * Bagian tersulit bukan menghitungnya, melainkan menahan diri. Judul "Sering
 * dipakai" adalah sebuah KLAIM. Kalau ia muncul setelah satu-dua ketukan
 * pertama, isinya bukan kebiasaan melainkan kebetulan — dan pengelompokan yang
 * isinya acak lebih buruk daripada tidak ada pengelompokan sama sekali, karena
 * orang berhenti memercayai susunannya dan mulai memindai seluruh layar lagi.
 *
 * Karena itu kelompoknya baru muncul kalau ada cukup bukti (lihat
 * `AMBANG_PEMAKAIAN` dan `MIN_SERING`). Sebelum itu, semua modul tampil dalam
 * satu daftar tanpa judul — persis seperti sebelumnya.
 *
 * Modul murni: tidak menyentuh localStorage maupun DOM. Penyimpanannya
 * diserahkan pemanggil (lihat `js/core/ingatan-modul.js`), supaya aturan
 * "kapan boleh mengelompokkan" bisa diuji sebagai fungsi biasa.
 */

/** Berapa kali sebuah modul harus dibuka sebelum ia boleh disebut "sering".
 *
 *  Tiga, bukan satu: sekali adalah mencoba, dua kali bisa kebetulan, tiga kali
 *  mulai berbentuk kebiasaan. */
export const AMBANG_PEMAKAIAN = 3;

/** Berapa modul minimal yang harus lolos ambang sebelum kelompoknya muncul.
 *
 *  Dua. Satu kartu di bawah judul "Sering dipakai" terlihat seperti kesalahan
 *  tata letak, bukan seperti pengelompokan. */
export const MIN_SERING = 2;

/** Isi maksimal kelompok "Sering dipakai".
 *
 *  Empat — dua baris kartu di layar HP. Lebih dari itu, kelompoknya sendiri jadi
 *  daftar yang harus dipindai, yang persis masalah yang ingin dihindari. */
export const MAKS_SERING = 4;

/**
 * Tambahkan satu hitungan pemakaian untuk sebuah modul.
 *
 * Mengembalikan objek BARU, tidak mengubah yang diberikan: hitungan ini dibaca
 * saat beranda digambar, dan memodifikasinya di tempat berarti tampilan bisa
 * berubah di tengah penggambaran.
 *
 * Nilai yang bukan angka (hasil JSON rusak di localStorage, misalnya)
 * diperlakukan sebagai nol alih-alih merambat jadi `NaN`. `NaN` tidak melempar
 * galat; ia hanya membuat modulnya tidak pernah lolos ambang, selamanya, tanpa
 * satu pun tanda.
 */
export function catatPemakaian(hitungan, code) {
  if (!code) return { ...(hitungan ?? {}) };
  const dasar = { ...(hitungan ?? {}) };
  const lama = Number(dasar[code]);
  dasar[code] = (Number.isFinite(lama) && lama > 0 ? lama : 0) + 1;
  return dasar;
}

/**
 * Bagi daftar modul jadi "sering dipakai" dan "lainnya".
 *
 * Mengembalikan `{ sering, lainnya, berkelompok }`. Saat `berkelompok` false,
 * `sering` kosong dan `lainnya` berisi SEMUA modul dalam urutan aslinya —
 * pemanggil cukup menggambar satu daftar tanpa judul.
 *
 * Urutan di dalam "sering" adalah urutan pemakaian terbanyak; seri dipecah oleh
 * urutan menu aslinya, bukan abjad, supaya kartunya tidak bertukar tempat
 * setiap kali beranda dibuka. "Lainnya" selalu memakai urutan menu asli.
 */
export function bagiModul(modules, hitungan, { ambang = AMBANG_PEMAKAIAN, maks = MAKS_SERING } = {}) {
  const semua = Array.isArray(modules) ? modules : [];
  const h = hitungan && typeof hitungan === 'object' ? hitungan : {};

  const skor = (mod) => {
    const v = Number(h[mod?.code]);
    return Number.isFinite(v) && v > 0 ? v : 0;
  };

  const layak = semua
    .map((mod, urutanAsli) => ({ mod, urutanAsli, n: skor(mod) }))
    .filter((x) => x.n >= ambang)
    .sort((a, b) => b.n - a.n || a.urutanAsli - b.urutanAsli)
    .slice(0, maks);

  // Belum cukup bukti -> JANGAN mengelompokkan. Lihat catatan di kepala berkas:
  // judul "Sering dipakai" yang isinya kebetulan merusak kepercayaan pada
  // seluruh susunan layar, bukan cuma pada kelompok itu.
  if (layak.length < MIN_SERING) {
    return { sering: [], lainnya: semua, berkelompok: false };
  }

  const kodeSering = new Set(layak.map((x) => x.mod.code));
  return {
    sering: layak.map((x) => x.mod),
    lainnya: semua.filter((mod) => !kodeSering.has(mod?.code)),
    berkelompok: true,
  };
}
