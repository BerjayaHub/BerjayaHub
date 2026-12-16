/**
 * Filter rentang tanggal riwayat presensi — modul murni.
 *
 * Riwayat presensi adalah dasar perhitungan NBM. Kesalahan di sini tidak
 * melempar galat dan tidak membuat layarnya kosong: tabelnya tetap tampil
 * rapi, hanya kekurangan atau kelebihan beberapa baris — dan satu shift yang
 * hilang dari riwayat berakhir sebagai satu hari yang hilang dari slip gaji.
 */
import {
  rentangDefault,
  pintasanRentang,
  validasiRentang,
  ringkasRiwayat,
  fmtDurasi,
  MAKS_HARI,
} from '../js/modules/attendance/rentang-riwayat.js';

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

// ===============================================================
console.log('§1 Rentang bawaan');
// ===============================================================
// 30 hari TERMASUK hari ini, jadi mundurnya 29 — bukan 30. Salah satu hari di
// sini tidak terlihat sebagai kesalahan, hanya sebagai satu baris yang kadang
// ada kadang tidak di ujung daftar.
cek('§1 30 hari termasuk hari ini', rentangDefault('2026-12-16'), { dari: '2026-11-17', sampai: '2026-12-16' });
cek('§1 menyeberangi pergantian tahun', rentangDefault('2027-01-05'), { dari: '2026-12-07', sampai: '2027-01-05' });

// ===============================================================
console.log('§2 Pintasan rentang');
// ===============================================================
const p = Object.fromEntries(pintasanRentang('2026-12-16').map((x) => [x.kode, x]));
cek('§2 7 hari termasuk hari ini', [p['7h'].dari, p['7h'].sampai], ['2026-12-10', '2026-12-16']);
cek('§2 bulan ini mulai tanggal 1', [p.bulan.dari, p.bulan.sampai], ['2026-12-01', '2026-12-16']);
cek('§2 bulan lalu utuh', [p.bulan_lalu.dari, p.bulan_lalu.sampai], ['2026-11-01', '2026-11-30']);

// Februari — tempat rumus "hari terakhir bulan" biasanya patah.
const feb = Object.fromEntries(pintasanRentang('2028-03-10').map((x) => [x.kode, x]));
cek('§2 bulan lalu = Februari kabisat', [feb.bulan_lalu.dari, feb.bulan_lalu.sampai], ['2028-02-01', '2028-02-29']);
const feb2 = Object.fromEntries(pintasanRentang('2027-03-10').map((x) => [x.kode, x]));
cek('§2 bulan lalu = Februari biasa', [feb2.bulan_lalu.dari, feb2.bulan_lalu.sampai], ['2027-02-01', '2027-02-28']);

// Januari: "bulan lalu" harus menyeberang tahun, bukan jadi bulan ke-0.
const jan = Object.fromEntries(pintasanRentang('2027-01-10').map((x) => [x.kode, x]));
cek('§2 bulan lalu dari Januari = Desember tahun lalu', [jan.bulan_lalu.dari, jan.bulan_lalu.sampai], [
  '2026-12-01',
  '2026-12-31',
]);

benar('§2 semua pintasan punya label', pintasanRentang('2026-12-16').every((x) => x.label && x.kode));

// ===============================================================
console.log('§3 Validasi');
// ===============================================================
cek('§3 rentang wajar', validasiRentang('2026-12-01', '2026-12-16').sah, true);
cek('§3 satu hari saja', validasiRentang('2026-12-16', '2026-12-16').sah, true);
cek('§3 terbalik ditolak', validasiRentang('2026-12-16', '2026-12-01').sah, false);
benar('§3 pesan terbalik menyebut jalan keluarnya', /tukar/i.test(validasiRentang('2026-12-16', '2026-12-01').pesan));
cek('§3 kosong ditolak', validasiRentang('', '2026-12-16').sah, false);
cek('§3 bukan tanggal ditolak', validasiRentang('kemarin', '2026-12-16').sah, false);

// Batas panjang: tepat MAKS_HARI boleh, satu hari lebih tidak. Tanpa batas,
// permintaannya dipotong diam-diam oleh `limit` di lapisan layanan — dan tabel
// yang terpotong tanpa mengatakannya adalah tabel yang berbohong.
cek('§3 tepat 366 hari boleh', validasiRentang('2026-01-01', '2026-12-31').sah, true);
cek('§3 lebih dari batas ditolak', validasiRentang('2025-01-01', '2026-12-31').sah, false);
benar('§3 pesan batas menyebut angkanya', validasiRentang('2025-01-01', '2026-12-31').pesan.includes(String(MAKS_HARI)));

// ===============================================================
console.log('§4 Ringkasan');
// ===============================================================
const sesi = (masuk, pulang) => ({ clock_in_at: masuk, clock_out_at: pulang });
const r1 = ringkasRiwayat([
  sesi('2026-12-16T01:00:00Z', '2026-12-16T09:00:00Z'), // 8 jam
  sesi('2026-12-15T01:00:00Z', '2026-12-15T05:30:00Z'), // 4j30m
]);
cek('§4 total hari & jam', [r1.hari, r1.menit, r1.belumTutup], [2, 750, 0]);

// Sesi tanpa clock out TIDAK dihitung nol — ia dihitung terpisah dan
// disebutkan. Dihitung nol, totalnya terlihat benar sambil kekurangan satu
// shift penuh, dan tidak ada yang tahu sampai gajian.
const r2 = ringkasRiwayat([
  sesi('2026-12-16T01:00:00Z', '2026-12-16T09:00:00Z'),
  sesi('2026-12-15T01:00:00Z', null),
]);
cek('§4 sesi menggantung dipisah, bukan dinolkan', [r2.hari, r2.menit, r2.belumTutup], [2, 480, 1]);

// Baris rusak (pulang sebelum masuk) dilewati, bukan dijumlahkan sebagai
// negatif: satu baris aneh tidak boleh membuat total jamnya mustahil.
const r3 = ringkasRiwayat([sesi('2026-12-16T09:00:00Z', '2026-12-16T01:00:00Z')]);
cek('§4 durasi negatif dilewati', r3.menit, 0);

cek('§4 daftar kosong', ringkasRiwayat([]), { hari: 0, menit: 0, belumTutup: 0 });
cek('§4 bukan array tidak melempar', ringkasRiwayat(null), { hari: 0, menit: 0, belumTutup: 0 });

// ===============================================================
console.log('§5 Format durasi');
// ===============================================================
cek('§5 jam bulat tanpa menit', fmtDurasi(480), '8j');
cek('§5 jam + menit', fmtDurasi(450), '7j 30m');
cek('§5 nol', fmtDurasi(0), '0j');
cek('§5 negatif tidak jadi "-1j"', fmtDurasi(-5), '0j');
cek('§5 bukan angka', fmtDurasi('abc'), '0j');

console.log(gagal ? `\n❌ test-rentang-riwayat: ${gagal}/${n} GAGAL` : `\n✅ test-rentang-riwayat: ${n}/${n} lulus`);
process.exit(gagal ? 1 : 0);
