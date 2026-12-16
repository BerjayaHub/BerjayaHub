/**
 * SABOTASE: Laporan Penjualan per Menu (HPP & Margin).
 *
 * Tabel angka selalu terlihat berwibawa. Tidak satu pun kerusakan di sini
 * menimbulkan galat — yang dihasilkan adalah keputusan: menu mana yang
 * dipertahankan, kanal mana yang ditambah, harga mana yang dinaikkan.
 *
 * Jalankan: node tools/sabotase-penjualan-menu.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);


const MURNI = 'js/modules/report/penjualan-menu.js';
const SVC = 'js/modules/report/report.service.js';

const asli = new Map();
for (const rel of [MURNI, SVC]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

// ============ JEJAK "SABOTASE SEDANG TERPASANG" ============
//
// `process.on('exit')` TIDAK berjalan kalau prosesnya di-SIGKILL — mis. saat
// harness ini kena batas waktu di luar. Yang tertinggal adalah berkas repo
// yang masih tersabotase, dan ia TIDAK terlihat sebagai apa pun: migration-nya
// tetap sah, aplikasinya tetap jalan, dan satu-satunya tanda adalah satu tes
// yang merah entah kenapa berjam-jam kemudian.
//
// Itu benar-benar terjadi: `0153` tertinggal dengan `if false then` di tempat
// penjaga "kas keluar harus menyebut outlet peruntukannya".
//
// Jadi penanda ini ditulis SEBELUM berkas pertama dirusak dan dibuang sesudah
// semuanya pulih. `tools/audit-sisa-sabotase.cjs` berteriak kalau ia tertinggal.
const PENANDA = path.join(AKAR, 'tools/.sabotase-aktif');
const tandai = (rel) => fs.writeFileSync(PENANDA, `${path.basename(process.argv[1])} merusak ${rel}\n`);
const lepasTanda = () => {
  try {
    fs.unlinkSync(PENANDA);
  } catch {
    /* belum pernah ada — tidak apa-apa */
  }
};

const pulih = () => {
  // ============ MODE PERIKSA POLA TIDAK MEMULIHKAN APA PUN ============
  //
  // Karena ia tidak pernah merusak apa pun. `fs.writeFileSync` dengan isi yang
  // SAMA tetap sebuah penulisan: berkasnya dipotong lebih dulu, lalu diisi
  // ulang. Proses lain yang kebetulan membacanya pada milidetik itu melihat
  // berkas kosong atau separuh.
  //
  // Itu benar-benar terjadi: `audit-sabotase-terpasang.cjs` menjalankan 53
  // harness sekaligus, ketiganya-puluh-tiga menulis ulang berkasnya saat
  // keluar, dan `audit-import-ekspor.cjs` yang berjalan berbarengan melaporkan
  // "mengimpor REPORTS tapi berkasnya tidak mengekspornya" — untuk berkas yang
  // isinya tidak pernah berubah sedetik pun.
  if (process.env.SABOTASE_PERIKSA_POLA) return lepasTanda();
  for (const [rel, isi] of asli) fs.writeFileSync(P(rel), isi);
  lepasTanda();
};
process.on('exit', pulih);
process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(143));

const jalan = (cmd) => {
  try {
    execFileSync('node', [cmd], { cwd: AKAR, stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
};

let gagal = 0;
const sabotase = (nama, rel, dari, ke, pemeriksa) => {
  if (!fs.existsSync(P(pemeriksa))) {
    gagal++;
    console.error(`❌ PEMERIKSANYA TIDAK ADA: ${pemeriksa} — "tertangkap" di sini tidak berarti apa-apa.`);
    return;
  }
  const isi = asli.get(rel);
  const rusak = isi.replace(dari, ke);
  if (rusak === isi) {
    gagal++;
    console.error(`❌ SABOTASE TIDAK TERPASANG: ${nama} — polanya tidak ketemu di ${rel}.`);
    return;
  }
  // ============ MODE PERIKSA POLA ============
  //
  // Dipakai `tools/audit-sabotase-terpasang.cjs`: berhenti TEPAT sesudah pola
  // `dari` dipastikan cocok, sebelum satu berkas pun disentuh.
  //
  // Alasannya satu kejadian nyata: `sabotase-0132.mjs` basi sejak `0142` —
  // tiga polanya tidak cocok lagi dengan kodenya — dan tidak ada yang tahu
  // berbulan-bulan, karena harness sabotase berat (tiap sabotase menjalankan
  // pemeriksanya sendiri) sehingga tidak pernah ikut sweep rutin. Harness yang
  // polanya tidak terpasang TIDAK menguji apa pun, dan ia melaporkannya hanya
  // kalau ada yang menjalankannya.
  //
  // Mode ini tidak menjalankan pemeriksa sama sekali, jadi seluruh 50+ harness
  // bisa disapu dalam hitungan detik.
  if (process.env.SABOTASE_PERIKSA_POLA) {
    console.log(`   \u2714 pola terpasang: ${nama}`);
    return;
  }
  tandai(rel);
  fs.writeFileSync(P(rel), rusak);
  const hijau = jalan(pemeriksa);
  pulih();
  if (hijau) {
    gagal++;
    console.error(`❌ LOLOS: ${nama}\n   ${pemeriksa} tetap hijau padahal ${rel} sudah dirusak.`);
  } else {
    console.log(`   ✔ tertangkap: ${nama}`);
  }
};

const AUDIT = 'tools/audit-penjualan-menu.cjs';
const TES = 'tools/test-penjualan-menu.mjs';

console.log('\n== HPP YANG BOLONG ==');

sabotase(
  'HPP tak diketahui dihitung nol — menu tanpa resep jadi menu paling untung di seluruh laporan',
  MURNI,
  '      margin: b.hppLengkap ? b.bersih - b.hpp : null,',
  '      margin: b.bersih - b.hpp,',
  TES
);

sabotase(
  'total margin menjumlahkan HPP yang bolong — totalnya terlihat benar dan terlalu kecil',
  MURNI,
  '  const berHpp = baris.filter((b) => b.hppLengkap);',
  '  const berHpp = baris;',
  TES
);

sabotase(
  'cakupan margin total tidak lagi disebut — total yang melewatkan baris tanpa mengatakannya',
  MURNI,
  '      barisDilewati: baris.length - berHpp.length,',
  '      barisDilewati: 0,',
  TES
);

sabotase(
  'pembagi margin % total diambil dari seluruh baris, bukan yang tercakup',
  MURNI,
  '      marginPersen: berHpp.length && kotorTercakup ? (marginTercakup / kotorTercakup) * 100 : null,',
  "      marginPersen: berHpp.length ? (marginTercakup / jumlah('kotor')) * 100 : null,",
  TES
);

sabotase(
  'menu tanpa HPP tidak lagi dilaporkan namanya',
  MURNI,
  '      tanpaHpp.add(b.menu);',
  '      /* diam */',
  TES
);

console.log('\n== MARGIN YANG MENYESATKAN ==');

sabotase(
  'margin % dibagi omzet BERSIH — kanal berkomisi besar justru terlihat paling untung',
  MURNI,
  '      marginPersen: b.hppLengkap && b.kotor ? ((b.bersih - b.hpp) / b.kotor) * 100 : null',
  '      marginPersen: b.hppLengkap && b.bersih ? ((b.bersih - b.hpp) / b.bersih) * 100 : null',
  TES
);

sabotase(
  'margin memakai omzet KOTOR — komisi platform lenyap dari hitungan laba',
  MURNI,
  '      margin: b.hppLengkap ? b.bersih - b.hpp : null,',
  '      margin: b.hppLengkap ? b.kotor - b.hpp : null,',
  TES
);

console.log('\n== PENGELOMPOKAN ==');

sabotase(
  'kanal dilebur — dua harga jadi satu rata-rata yang tidak pernah ada di menu mana pun',
  MURNI,
  "    const kunci = `${s?.outlet_id ?? ''}|${pid ?? ''}|${s?.channel_id ?? ''}`;",
  "    const kunci = `${s?.outlet_id ?? ''}|${pid ?? ''}`;",
  TES
);

sabotase(
  'baris lama ditebak sebagai "Langsung" — rekap lama terlihat seperti penjualan di tempat',
  MURNI,
  "        kanal: s?.channel_id ? ambil(namaKanal, s.channel_id, '(kanal terhapus)') : 'Tanpa kanal',",
  "        kanal: s?.channel_id ? ambil(namaKanal, s.channel_id, '(kanal terhapus)') : 'Langsung',",
  AUDIT
);

sabotase(
  'urutannya kembali abjad — yang penting tenggelam di tengah daftar',
  MURNI,
  '    .sort((a, b) => b.kotor - a.kotor || a.menu.localeCompare(b.menu));',
  '    .sort((a, b) => a.menu.localeCompare(b.menu));',
  TES
);

console.log('\n== PENGAMBILAN DATANYA ==');

sabotase(
  'seluruh baris diganti 1.000 pertama — sebagian transaksi hilang tanpa satu pun tanda',
  SVC,
  '    ambilSemua((dari, sampai) => q.range(dari, sampai)),',
  '    q.limit(1000),',
  AUDIT
);

sabotase(
  'kolom komisi dibuang — selisih kotor & bersih jadi tidak ada penjelasannya',
  SVC,
  "      { header: 'Komisi', width: 1, numeric: true },",
  '',
  AUDIT
);

sabotase(
  'catatan metodologinya dicabut — laporan terlihat lebih pasti daripada yang sebenarnya',
  SVC,
  '    note: catatanPenjualanMenu({',
  '    noteX: catatanPenjualanMenu({',
  AUDIT
);

sabotase(
  'laporannya dihapus dari katalog — tidak ada jalan membukanya dari layar',
  SVC,
  "    key: 'penjualan_menu',",
  "    key: 'penjualan_menu_x',",
  AUDIT
);

console.log('');
if (gagal === 0) console.log('Semua sabotase laporan penjualan per menu tertangkap. ✅');
else console.error(`${gagal} sabotase LOLOS / tidak terpasang.`);
process.exit(gagal === 0 ? 0 : 1);
