/**
 * Pintasan bawah Admin Portal (HP) — modul murni.
 *
 * Yang dijaga di sini satu hal: pintasan TIDAK BOLEH menawarkan modul yang
 * akunnya tidak berhak buka. Kalau penyaringnya lepas, yang terjadi bukan
 * galat — tombolnya tetap ada, ditekan, lalu layarnya menolak atau kosong.
 * Dan yang menyimpulkan dari situ adalah "akun saya rusak", bukan "pintasannya
 * salah".
 */
import { pintasanAdmin, layakTampil, URUTAN_PINTASAN } from '../js/core/pintasan-admin.js';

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
const kode = (hasil) => hasil.map((p) => p.code);

const LENGKAP = [
  { code: 'dashboard', name: 'Dashboard' },
  { code: 'report', name: 'Laporan' },
  { code: 'attendance', name: 'Presensi' },
  { code: 'reservation', name: 'Reservasi' },
  { code: 'leave', name: 'Pengajuan Cuti' },
  { code: 'inventory', name: 'Opname' },
];

// ===============================================================
console.log('§1 Urutan yang ditetapkan pemakainya');
// ===============================================================
// Urutan ini BUKAN abjad dan BUKAN urutan menu — ia ditetapkan pemakainya
// langsung. Diuji sebagai nilai harfiah supaya perubahan urutan tidak bisa
// terjadi diam-diam lewat penyuntingan daftar modul di tempat lain.
cek('§1 urutannya laporan → presensi → reservasi → cuti', kode(URUTAN_PINTASAN), [
  'report',
  'attendance',
  'reservation',
  'leave',
]);
cek('§1 tepat empat pintasan', URUTAN_PINTASAN.length, 4);
// Label pendek wajib ada: nama penuh "Pengajuan Cuti" terpotong di tengah kata
// pada tombol selebar seperempat layar HP.
benar(
  '§1 setiap pintasan punya label pendek',
  URUTAN_PINTASAN.every((p) => typeof p.label === 'string' && p.label.length > 0 && p.label.length <= 12),
);

// ===============================================================
console.log('§2 Penyaringan terhadap hak akses');
// ===============================================================
cek('§2 menu lengkap memberi keempatnya', kode(pintasanAdmin(LENGKAP)), [
  'report',
  'attendance',
  'reservation',
  'leave',
]);

// Admin outlet tanpa izin Laporan: pintasan Laporan HARUS hilang, bukan
// tampil lalu ditolak.
const tanpaLaporan = LENGKAP.filter((m) => m.code !== 'report');
cek('§2 tanpa izin Laporan, pintasannya hilang', kode(pintasanAdmin(tanpaLaporan)), [
  'attendance',
  'reservation',
  'leave',
]);

// BU yang modul Reservasinya dimatikan.
const tanpaReservasi = LENGKAP.filter((m) => m.code !== 'reservation');
cek('§2 modul BU mati, pintasannya hilang', kode(pintasanAdmin(tanpaReservasi)), [
  'report',
  'attendance',
  'leave',
]);

// Sisanya MERAPAT, tapi urutannya tidak berubah. Posisi tombol harus sama
// untuk semua orang supaya ibu jari hafal tempatnya.
cek('§2 sisanya merapat tanpa mengubah urutan', kode(pintasanAdmin([LENGKAP[4], LENGKAP[1]])), [
  'report',
  'leave',
]);

cek('§2 menu kosong', pintasanAdmin([]), []);
cek('§2 bukan array tidak melempar', pintasanAdmin(null), []);
cek('§2 entri tanpa code dilewati', pintasanAdmin([{ name: 'Laporan' }]), []);

// Penyaringnya memakai KODE, bukan nama. Nama di tabel `modules` bisa diubah
// admin kapan saja; penyaring berbasis nama akan berhenti bekerja hari itu
// juga, tanpa satu pun galat.
const namaDiubah = [{ code: 'report', name: 'Rekap Bulanan Baru' }, { code: 'attendance', name: 'Absensi' }];
cek('§2 nama modul diubah tidak memutus pintasan', kode(pintasanAdmin(namaDiubah)), ['report', 'attendance']);

// ===============================================================
console.log('§3 Baris hanya digambar kalau berguna');
// ===============================================================
// Satu tombol sendirian bukan baris pintasan — ia hanya memakan tinggi layar
// dan menutupi isi halaman tanpa memberi pilihan apa pun.
cek('§3 nol pintasan: tidak digambar', layakTampil([]), false);
cek('§3 satu pintasan: tidak digambar', layakTampil(pintasanAdmin([LENGKAP[1]])), false);
cek('§3 dua pintasan: digambar', layakTampil(pintasanAdmin([LENGKAP[1], LENGKAP[2]])), true);
cek('§3 empat pintasan: digambar', layakTampil(pintasanAdmin(LENGKAP)), true);
cek('§3 bukan array tidak melempar', layakTampil(null), false);

console.log(gagal ? `\n❌ test-pintasan-admin: ${gagal}/${n} GAGAL` : `\n✅ test-pintasan-admin: ${n}/${n} lulus`);
process.exit(gagal ? 1 : 0);
