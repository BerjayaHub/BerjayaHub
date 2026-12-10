/**
 * Tes aturan tanggal di layar Penjualan staff.
 *
 * Jalankan: node tools/test-tanggal-penjualan.mjs
 */
import assert from 'node:assert/strict';
import {
  BATAS_MUNDUR_HARI,
  mundurHari,
  selisihHari,
  bolehPilihTanggal,
  pesanTanggal
} from '../js/modules/sales/tanggal-penjualan.js';

let n = 0;
const ok = (nama) => {
  n++;
  console.log(`  ✔ ${nama}`);
};

const HARI_INI = '2026-12-10';

// =====================================================================
// §1 Hitungan tanggalnya
// =====================================================================

{
  assert.equal(mundurHari(HARI_INI, 1), '2026-12-09');
  assert.equal(mundurHari(HARI_INI, 3), '2026-12-07');
  ok('§1 mundur beberapa hari');
}

{
  // Melewati pergantian bulan DAN tahun. Hitungan tanggal yang ditulis
  // tangan ("ambil 2 karakter terakhir, kurangi") pecah tepat di sini, dan
  // pecahnya cuma terlihat beberapa hari dalam setahun.
  assert.equal(mundurHari('2027-01-01', 3), '2026-12-29');
  assert.equal(mundurHari('2026-03-01', 1), '2026-02-28');
  ok('§1 pergantian bulan & tahun');
}

{
  // Tahun kabisat: 2028 kabisat, jadi 1 Maret mundur sehari = 29 Februari.
  assert.equal(mundurHari('2028-03-01', 1), '2028-02-29');
  ok('§1 tahun kabisat');
}

{
  assert.equal(mundurHari('bukan tanggal', 1), null);
  assert.equal(mundurHari(null, 1), null);
  assert.equal(selisihHari(HARI_INI, ''), null);
  ok('§1 masukan ngawur memulangkan null, bukan NaN yang menyebar');
}

{
  assert.equal(selisihHari(HARI_INI, '2026-12-09'), 1);
  assert.equal(selisihHari(HARI_INI, HARI_INI), 0);
  assert.equal(selisihHari(HARI_INI, '2026-12-11'), -1);
  ok('§1 selisih hari, termasuk yang negatif');
}

// =====================================================================
// §2 Yang boleh dipilih
// =====================================================================

{
  assert.equal(bolehPilihTanggal(HARI_INI, HARI_INI).boleh, true);
  assert.equal(bolehPilihTanggal(HARI_INI, '2026-12-09').boleh, true);
  assert.equal(bolehPilihTanggal(HARI_INI, '2026-12-07').boleh, true);
  ok('§2 hari ini sampai batas mundur diterima');
}

{
  // TEPAT DI BATAS diterima, satu hari lewat ditolak. Batas yang meleset satu
  // hari adalah kesalahan yang paling sering lolos dari pengujian manual.
  const tepat = mundurHari(HARI_INI, BATAS_MUNDUR_HARI);
  const lewat = mundurHari(HARI_INI, BATAS_MUNDUR_HARI + 1);
  assert.equal(bolehPilihTanggal(HARI_INI, tepat).boleh, true);
  assert.equal(bolehPilihTanggal(HARI_INI, lewat).boleh, false);
  ok('§2 batasnya tepat, tidak meleset satu hari');
}

{
  const r = bolehPilihTanggal(HARI_INI, '2026-11-01');
  assert.equal(r.boleh, false);
  // Penolakan yang tidak menunjuk jalan keluar berakhir jadi telepon ke admin.
  assert.match(r.alasan, /Admin Portal/);
  assert.match(r.alasan, /terlewat/);
  ok('§2 yang terlalu lama ditolak sambil menunjuk jalannya');
}

{
  const r = bolehPilihTanggal(HARI_INI, '2026-12-11');
  assert.equal(r.boleh, false);
  // Kalimatnya SENDIRI, bukan digabung ke "maksimal 3 hari ke belakang" —
  // kalau digabung, orangnya mencari kesalahan di tempat yang salah.
  assert.match(r.alasan, /masa depan/);
  assert.doesNotMatch(r.alasan, /3 hari/);
  ok('§2 tanggal di masa depan punya kalimatnya sendiri');
}

{
  assert.equal(bolehPilihTanggal(HARI_INI, '10-12-2026').boleh, false);
  assert.equal(bolehPilihTanggal(HARI_INI, '').boleh, false);
  assert.equal(bolehPilihTanggal(HARI_INI, null).boleh, false);
  ok('§2 bentuk tanggal yang tidak terbaca ditolak, bukan dianggap hari ini');
}

{
  // Batasnya bisa digeser pemanggil, tapi bawaannya tetap 3.
  assert.equal(bolehPilihTanggal(HARI_INI, '2026-12-01', { batas: 30 }).boleh, true);
  assert.equal(BATAS_MUNDUR_HARI, 3);
  ok('§2 batas bawaannya 3 hari');
}

// =====================================================================
// §3 Kalimat penandanya
// =====================================================================

{
  // Hari ini TIDAK memunculkan apa pun. Peringatan yang muncul setiap hari
  // berhenti dibaca dalam seminggu — dan yang berhenti dibaca adalah yang
  // seharusnya menghentikan orang saat tanggalnya benar-benar salah.
  assert.equal(pesanTanggal(HARI_INI, HARI_INI), '');
  ok('§3 tanggal hari ini tidak memunculkan peringatan');
}

{
  const p = pesanTanggal(HARI_INI, '2026-12-09');
  assert.match(p, /1 hari yang lalu/);
  // Akibat pada STOK disebut, bukan cuma tanggalnya. Itu yang membuat orangnya
  // berhenti dan memeriksa.
  assert.match(p, /stok/i);
  ok('§3 peringatannya menyebut berapa hari dan akibatnya pada stok');
}

{
  assert.match(pesanTanggal(HARI_INI, '2026-12-12'), /masa depan/);
  assert.equal(pesanTanggal(HARI_INI, 'ngawur'), '');
  ok('§3 masa depan & masukan ngawur');
}

console.log(`\n${n} pemeriksaan tanggal penjualan lolos. ✅`);
