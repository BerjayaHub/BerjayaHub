/**
 * Pengelompokan "Sering dipakai" di beranda Staff App — modul murni.
 *
 * Yang dijaga di sini bukan hitungannya (itu bagian yang mudah), melainkan
 * KAPAN BOLEH MENGELOMPOKKAN. Judul "Sering dipakai" adalah sebuah klaim.
 * Kalau ia muncul setelah satu-dua ketukan pertama, isinya kebetulan — dan
 * pengelompokan yang isinya acak lebih buruk daripada tidak ada pengelompokan,
 * karena orang berhenti memercayai susunan layarnya dan kembali memindai
 * seluruh beranda.
 *
 * Kerusakan di sini tidak pernah melempar galat. Berandanya tetap tergambar,
 * tetap rapi, hanya menaruh tombol di tempat yang salah.
 */
import {
  catatPemakaian,
  bagiModul,
  AMBANG_PEMAKAIAN,
  MIN_SERING,
  MAKS_SERING,
} from '../js/core/modul-sering.js';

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

const MOD = [
  { code: 'shift', name: 'Shift' },
  { code: 'daily', name: 'Daily Activities' },
  { code: 'sparepart', name: 'Sparepart & Jasa' },
  { code: 'cash_ledger', name: 'Cash Ledger' },
  { code: 'leave', name: 'Pengajuan Cuti' },
  { code: 'sosmed', name: 'Konten Sosmed' },
];
const kode = (arr) => arr.map((m) => m.code);

// ===============================================================
console.log('§1 Mencatat pemakaian');
// ===============================================================
cek('§1 modul baru mulai dari 1', catatPemakaian({}, 'shift'), { shift: 1 });
cek('§1 menambah yang sudah ada', catatPemakaian({ shift: 4 }, 'shift'), { shift: 5 });
cek('§1 tidak mengganggu modul lain', catatPemakaian({ daily: 2 }, 'shift'), { daily: 2, shift: 1 });

// Objek masukan TIDAK boleh diubah: hitungan ini dibaca saat beranda digambar,
// dan mengubahnya di tempat berarti tampilan bisa bergeser di tengah penggambaran.
const asal = { shift: 1 };
catatPemakaian(asal, 'shift');
cek('§1 masukan tidak diubah di tempat', asal, { shift: 1 });

// Nilai rusak (JSON lama, atau localStorage yang disunting) tidak boleh
// merambat jadi NaN. NaN tidak melempar galat — ia hanya membuat modulnya tidak
// pernah lolos ambang, selamanya, tanpa satu pun tanda.
cek('§1 nilai bukan angka dianggap nol', catatPemakaian({ shift: 'tiga' }, 'shift'), { shift: 1 });
cek('§1 nilai negatif dianggap nol', catatPemakaian({ shift: -9 }, 'shift'), { shift: 1 });
cek('§1 hitungan null tidak melempar', catatPemakaian(null, 'shift'), { shift: 1 });
cek('§1 kode kosong tidak menambah apa pun', catatPemakaian({ shift: 2 }, ''), { shift: 2 });

// ===============================================================
console.log('§2 Menahan diri saat buktinya belum cukup');
// ===============================================================
// Ini inti dari modulnya.
const belumPernah = bagiModul(MOD, {});
cek('§2 belum pernah dipakai: tidak dikelompokkan', belumPernah.berkelompok, false);
cek('§2 semua modul tetap tampil, urutan asli', kode(belumPernah.lainnya), kode(MOD));
cek('§2 kelompok sering kosong', belumPernah.sering, []);

// Dua ketukan belum kebiasaan.
const duaKetukan = bagiModul(MOD, { shift: 2, daily: 2 });
cek('§2 di bawah ambang: belum dikelompokkan', duaKetukan.berkelompok, false);

// Satu modul lolos ambang, tapi sendirian. Satu kartu di bawah judul
// "Sering dipakai" terlihat seperti kesalahan tata letak.
const satuSaja = bagiModul(MOD, { shift: 9 });
cek('§2 satu modul lolos sendirian: belum dikelompokkan', satuSaja.berkelompok, false);
cek('§2 modul itu tidak hilang dari daftar', kode(satuSaja.lainnya), kode(MOD));

// ===============================================================
console.log('§3 Mengelompokkan saat buktinya cukup');
// ===============================================================
const cukup = bagiModul(MOD, { shift: 9, daily: 5, cash_ledger: 3 });
cek('§3 dikelompokkan', cukup.berkelompok, true);
cek('§3 urut dari yang terbanyak', kode(cukup.sering), ['shift', 'daily', 'cash_ledger']);
// Tepat di ambang harus ikut — `>=`, bukan `>`.
benar('§3 tepat di ambang ikut masuk', cukup.sering.some((m) => m.code === 'cash_ledger'));
cek('§3 sisanya di Lainnya, urutan asli', kode(cukup.lainnya), ['sparepart', 'leave', 'sosmed']);

// Tidak ada modul yang hilang dan tidak ada yang muncul dua kali — kalau salah,
// beranda kehilangan satu tombol tanpa galat apa pun.
cek('§3 jumlahnya utuh', cukup.sering.length + cukup.lainnya.length, MOD.length);
cek(
  '§3 tidak ada yang dobel',
  new Set([...kode(cukup.sering), ...kode(cukup.lainnya)]).size,
  MOD.length,
);

// Seri dipecah urutan menu asli, bukan abjad: kartunya tidak boleh bertukar
// tempat tiap kali beranda dibuka.
const seri = bagiModul(MOD, { sosmed: 5, shift: 5, daily: 5 });
cek('§3 seri dipecah urutan menu asli', kode(seri.sering), ['shift', 'daily', 'sosmed']);

// Batas isi kelompok.
const banyak = bagiModul(MOD, { shift: 9, daily: 8, sparepart: 7, cash_ledger: 6, leave: 5, sosmed: 4 });
cek('§3 kelompok dibatasi MAKS_SERING', banyak.sering.length, MAKS_SERING);
cek('§3 selebihnya turun ke Lainnya', kode(banyak.lainnya), ['leave', 'sosmed']);

// ===============================================================
console.log('§4 Hal-hal tepi');
// ===============================================================
cek('§4 daftar modul kosong', bagiModul([], { shift: 9 }).berkelompok, false);
cek('§4 modules bukan array tidak melempar', bagiModul(null, { shift: 9 }).lainnya, []);
cek('§4 hitungan bukan objek tidak melempar', bagiModul(MOD, 'rusak').berkelompok, false);
// Array juga bertipe 'object'; memakainya apa adanya menghasilkan hitungan nol
// diam-diam untuk semua modul.
cek('§4 hitungan berupa array diperlakukan kosong', bagiModul(MOD, [1, 2, 3]).berkelompok, false);
// Hitungan untuk modul yang sudah tidak ada (dicabut admin) tidak boleh
// memunculkan kartu hantu.
cek('§4 modul yang sudah tidak ada diabaikan', bagiModul(MOD, { sudah_dihapus: 99, lain: 99 }).berkelompok, false);

benar('§4 ambang & batas masuk akal', AMBANG_PEMAKAIAN >= 2 && MIN_SERING >= 2 && MAKS_SERING >= 2);

console.log(gagal ? `\n❌ test-modul-sering: ${gagal}/${n} GAGAL` : `\n✅ test-modul-sering: ${n}/${n} lulus`);
process.exit(gagal ? 1 : 0);
