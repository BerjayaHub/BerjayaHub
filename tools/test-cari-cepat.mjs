/**
 * Cari Cepat — modul murni pemeringkat.
 *
 * Yang diuji di sini adalah hal yang kalau rusak TIDAK terlihat rusak: fungsinya
 * tetap mengembalikan daftar, hanya urutannya jadi salah. Tidak ada yang
 * melaporkan "peringkatnya keliru"; yang dilaporkan adalah "fitur carinya tidak
 * berguna", dan itu baru muncul berminggu-minggu kemudian.
 */
import {
  normalkan,
  skorKueri,
  cariModul,
  indeksBerikut,
  MAKS_HASIL,
} from '../js/modules/cari-cepat/cari-cepat.js';

let gagal = 0,
  n = 0;
const cek = (nama, dapat, harap) => {
  n++;
  if (JSON.stringify(dapat) !== JSON.stringify(harap)) {
    gagal++;
    console.error(`❌ ${nama}\n   dapat : ${JSON.stringify(dapat)}\n   harap : ${JSON.stringify(harap)}`);
  }
};
const benar = (nama, syarat, ket = '') => {
  n++;
  if (!syarat) {
    gagal++;
    console.error(`❌ ${nama}${ket ? ' — ' + ket : ''}`);
  }
};

/** Daftar menu yang bentuknya meniru keluaran buildAdminMenu(). Nama-nama yang
 *  saling mirip sengaja dikumpulkan: "Order Sayur" vs "Order CK",
 *  "Opname" vs "Operasional" — di situlah peringkat yang asal-asalan
 *  ketahuan. */
const MENU = [
  { code: 'dashboard', name: 'Dashboard' },
  { code: 'report', name: 'Laporan' },
  { code: 'attendance', name: 'Presensi' },
  { code: 'reservation', name: 'Reservasi' },
  { code: 'leave', name: 'Pengajuan Cuti' },
  { code: 'inventory', name: 'Opname' },
  { code: 'ops', name: 'Operasional' },
  { code: 'order_sayur', name: 'Order Sayur' },
  { code: 'order_ck', name: 'Order CK' },
  { code: 'cash_ledger', name: 'Kas' },
  { code: 'cash_harian', name: 'Kas & Setoran Harian' },
  { code: 'telegram', name: 'Notifikasi Telegram' },
];
const nama = (hasil) => hasil.map((m) => m.name);

// ===============================================================
console.log('§1 Normalisasi');
// ===============================================================
cek('§1 huruf kecil + rapat', normalkan('  Order   Sayur '), 'order sayur');
// Nama outlet & menu di sini bercampur "Café"/"Cafe"; orang mengetik yang mana saja.
cek('§1 diakritik dibuang', normalkan('Café'), 'cafe');
cek('§1 null tidak melempar', normalkan(null), '');

// ===============================================================
console.log('§2 Jenjang skor');
// ===============================================================
benar('§2 sama persis mengalahkan awalan', skorKueri('Kas', 'kas') > skorKueri('Kas & Setoran Harian', 'kas'));
benar('§2 awalan mengalahkan awal kata', skorKueri('Sayur mayur', 'say') > skorKueri('Order Sayur', 'say'));
benar('§2 awal kata mengalahkan tengah kata', skorKueri('Order Sayur', 'say') > skorKueri('Essay', 'say'));
benar('§2 tengah kata mengalahkan suburutan', skorKueri('Opname', 'nam') > skorKueri('Order Sayur', 'ordsy'));
cek('§2 tidak cocok sama sekali', skorKueri('Laporan', 'zzz'), 0);
cek('§2 kueri kosong', skorKueri('Laporan', ''), 0);

// Pemisah kata bukan hanya spasi: "Kas & Setoran Harian" harus ditemukan
// dengan "setoran", padahal katanya berada tepat setelah "&".
benar('§2 "&" dihitung pemisah kata', skorKueri('Kas & Setoran Harian', 'setoran') >= 260);

// Denda panjang DIBATASI, supaya tidak pernah cukup besar untuk menjatuhkan
// satu jenjang ke jenjang di bawahnya.
//
// Diuji sebagai ambang angka, bukan sebagai perbandingan dua nama. Versi
// pertama tes ini membandingkan nama 42 huruf dengan kecocokan tengah-kata dan
// LULUS meski batasnya dicabut — 500−42 masih jauh di atas 100. Jadi ia tidak
// menguji batasnya sama sekali; sabotase 'denda panjang tanpa batas' lolos dan
// itulah yang membongkarnya.
//
// Yang diperiksa sekarang adalah sifat yang memang dijanjikan kodenya: berapa
// pun panjang namanya, kecocokan awalan tetap berada di jenjang 500-an
// (minimal 500−40).
const namaPanjang = 'Laporan ' + 'rekapitulasi '.repeat(30);
benar(
  '§2 denda panjang dibatasi 40',
  skorKueri(namaPanjang, 'laporan') >= 460,
  `skor=${skorKueri(namaPanjang, 'laporan')} — batas denda tampaknya dicabut`,
);

// ===============================================================
console.log('§3 Peringkat hasil');
// ===============================================================
cek('§3 "opn" menemukan Opname lebih dulu', nama(cariModul(MENU, 'opn'))[0], 'Opname');
cek('§3 "kas" menaruh "Kas" di atas "Kas & Setoran Harian"', nama(cariModul(MENU, 'kas')).slice(0, 2), [
  'Kas',
  'Kas & Setoran Harian',
]);
cek('§3 "sayur" hanya Order Sayur', nama(cariModul(MENU, 'sayur')), ['Order Sayur']);
// Suburutan: singkatan tetap menemukan sesuatu.
benar('§3 singkatan "ordsy" menemukan Order Sayur', nama(cariModul(MENU, 'ordsy')).includes('Order Sayur'));

// Yang lebih pendek lebih dulu di antara dua awalan yang sama-sama cocok.
// "Order CK" (8 huruf) mendahului "Order Sayur" (11) karena dendanya lebih
// kecil — bukan seri. Ini perilaku yang disengaja, dan dicatat di sini supaya
// tidak "diperbaiki" oleh orang berikutnya yang mengira urutannya acak.
cek('§3 yang lebih pendek lebih dulu', nama(cariModul(MENU, 'order')), ['Order CK', 'Order Sayur']);

// SERI SUNGGUHAN: dua nama sama panjang, sama-sama diawali kuerinya. Di sini
// urutan menu aslinya yang harus memutuskan, bukan abjad dan bukan urutan
// kunci objek — supaya posisi barisnya tidak berpindah-pindah antar ketukan.
//
// Seri ini sengaja dibuat di daftar terpisah, karena MENU di atas kebetulan
// tidak punya sepasang nama yang sama panjang. Versi pertama tes ini memakai
// "Order Sayur" vs "Order CK" sebagai seri, lulus karena alasan yang salah,
// dan sama sekali tidak menguji pemecah serinya.
const SERI = [
  { code: 'b', name: 'Stok Bahan' },
  { code: 'a', name: 'Stok Aneka' },
];
cek('§3 seri sungguhan dipecah urutan menu asli', nama(cariModul(SERI, 'stok')), ['Stok Bahan', 'Stok Aneka']);

// ===============================================================
console.log('§4 Hal-hal tepi');
// ===============================================================
// Kueri kosong HARUS mengembalikan isi, bukan daftar kosong: panel yang baru
// dibuka belum diketik apa-apa, dan panel kosong terbaca sebagai "tidak ada
// modul" alih-alih "silakan ketik".
cek('§4 kueri kosong memberi daftar awal', cariModul(MENU, '').length, MAKS_HASIL);
cek('§4 hasil dibatasi MAKS_HASIL', cariModul(MENU, 'a').length <= MAKS_HASIL, true);
cek('§4 daftar bukan array tidak melempar', cariModul(null, 'kas'), []);
cek('§4 entri tanpa nama dilewati', cariModul([{ code: 'x' }], 'kas'), []);
// Properti lain di entri harus ikut utuh — lapisan tampilan memakai `code`
// untuk mencari ikon, dan modul ini tidak boleh tahu soal ikon.
benar('§4 entri dikembalikan utuh', cariModul(MENU, 'opname')[0].code === 'inventory');

// ===============================================================
console.log('§5 Gerak sorotan papan ketik');
// ===============================================================
cek('§5 turun biasa', indeksBerikut(0, 5, 'turun'), 1);
cek('§5 naik biasa', indeksBerikut(3, 5, 'naik'), 2);
// Membungkus di kedua ujung. Berhenti di ujung membuat orang menekan panah
// berkali-kali tanpa apa pun yang bergerak.
cek('§5 turun di baris terakhir kembali ke atas', indeksBerikut(4, 5, 'turun'), 0);
cek('§5 naik di baris pertama lompat ke bawah', indeksBerikut(0, 5, 'naik'), 4);
// Daftar kosong: modulo nol menghasilkan NaN, dan NaN sebagai indeks tidak
// melempar galat — ia hanya diam-diam tidak menyorot apa pun.
cek('§5 daftar kosong tidak menghasilkan NaN', indeksBerikut(0, 0, 'turun'), 0);
benar('§5 hasilnya selalu angka', Number.isInteger(indeksBerikut(0, 0, 'naik')));

console.log(gagal ? `\n❌ test-cari-cepat: ${gagal}/${n} GAGAL` : `\n✅ test-cari-cepat: ${n}/${n} lulus`);
process.exit(gagal ? 1 : 0);
