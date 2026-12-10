/**
 * SABOTASE pilihan tanggal di layar Penjualan staff — memeriksa bahwa tes &
 * auditnya MENGGIGIT.
 *
 * Kotak tanggal ini menentukan ke mana sehari penuh penjualan DAN potongan
 * stoknya mendarat. Kegagalannya tidak pernah berupa galat: angkanya masuk,
 * toast hijau muncul, dan yang salah baru terlihat saat laporan bulanan tidak
 * cocok dengan kasir.
 *
 * Jalankan: node tools/sabotase-tanggal-penjualan.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);

const MURNI = 'js/modules/sales/tanggal-penjualan.js';
const HAL = 'js/modules/sales/sales.page.js';

const asli = new Map();
for (const rel of [MURNI, HAL]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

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
  if (typeof dari === 'string') {
    const n = isi.split(dari).length - 1;
    if (n > 1) {
      gagal++;
      console.error(`❌ POLANYA MUNCUL >1 KALI: ${nama} di ${rel} — sabotasenya cuma mengenai yang pertama.`);
      return;
    }
  }
  const rusak = isi.replace(dari, ke);
  if (rusak === isi) {
    gagal++;
    console.error(`❌ SABOTASE TIDAK TERPASANG: ${nama} — polanya tidak ketemu di ${rel}.`);
    return;
  }
  if (process.env.SABOTASE_PERIKSA_POLA) {
    console.log(`   ✔ pola terpasang: ${nama}`);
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

const AUDIT = 'tools/audit-tanggal-penjualan.cjs';
const TES = 'tools/test-tanggal-penjualan.mjs';

console.log('\n== ATURANNYA ==');

sabotase(
  'batasnya meleset satu hari — tanggal keempat ikut diterima',
  MURNI,
  '  if (selisih > batas) {',
  '  if (selisih > batas + 1) {',
  TES
);

sabotase(
  'tanggal di masa depan diterima — salah ketik tahun lolos ke database',
  MURNI,
  '  if (selisih < 0) {',
  '  if (false) {',
  TES
);

sabotase(
  'bentuk tanggal yang tidak terbaca dianggap sah',
  MURNI,
  "  if (!ISO.test(String(tanggal ?? ''))) {",
  '  if (false) {',
  TES
);

sabotase(
  'hitungan mundurnya jadi potong-sambung string — pergantian bulan & kabisat pecah',
  MURNI,
  '  const d = new Date(`${hariIni}T00:00:00Z`);\n  d.setUTCDate(d.getUTCDate() - n);\n  return d.toISOString().slice(0, 10);',
  '  const [y, m, hr] = hariIni.split("-").map(Number);\n  return `${y}-${String(m).padStart(2, "0")}-${String(hr - n).padStart(2, "0")}`;',
  TES
);

sabotase(
  'penolakan "terlalu lama" berhenti menunjuk Admin Portal',
  MURNI,
  'Yang selama itu dicatat lewat Admin Portal > Penjualan > "Catat penjualan yang terlewat", supaya ada alasan & jejaknya.',
  'Tidak boleh.',
  TES
);

sabotase(
  'peringatan muncul juga saat tanggalnya hari ini — dan berhenti dibaca dalam seminggu',
  MURNI,
  '  if (selisih === null || selisih === 0) return \'\';',
  '  if (selisih === null) return \'\';',
  TES
);

sabotase(
  'peringatannya berhenti menyebut akibatnya pada stok',
  MURNI,
  '  return `${selisih} hari yang lalu, bukan hari ini. Omzet dan potongan stoknya akan tercatat di tanggal itu.`;',
  '  return `${selisih} hari yang lalu.`;',
  TES
);

console.log('\n== LAYARNYA ==');

sabotase(
  'kotak tanggalnya dilepas — penjualan yang terlewat semalam kembali buntu',
  HAL,
  '<input type="date" id="sl-tanggal" value="${hariIni}" min="${tanggalPalingAwal}" max="${hariIni}" />',
  '<input type="date" id="sl-tanggal-mati" />',
  AUDIT
);

sabotase(
  'batasnya tinggal di atribut, tidak ditegakkan di kode',
  HAL,
  '    const izin = bolehPilihTanggal(hariIni, pilih);\n    if (!izin.boleh) {',
  '    const izin = { boleh: true, alasan: \'\' };\n    if (!izin.boleh) {',
  AUDIT
);

sabotase(
  'layar menghitung batasnya sendiri — aturannya bercabang dari modulnya',
  HAL,
  '  const tanggalPalingAwal = mundurHari(hariIni, BATAS_MUNDUR_HARI);',
  "  const tanggalPalingAwal = '2000-01-01';",
  AUDIT
);

sabotase(
  'tombol Simpan berhenti menyebut tanggalnya',
  HAL,
  '    tombol.textContent = `Simpan Penjualan ${fmtDate(state.tanggal)}`;',
  "    tombol.textContent = 'Simpan Penjualan';",
  AUDIT
);

sabotase(
  'konfirmasi sebelum menyimpan ke tanggal mundur dilepas',
  HAL,
  '        title: `Catat di ${fmtDate(state.tanggal)}?`,',
  "        title: 'Simpan?',",
  AUDIT
);

sabotase(
  'berganti tanggal tidak lagi mengosongkan isian — angkanya mendarat di tanggal yang keliru',
  HAL,
  "        title: 'Pindah tanggal?',",
  "        title: 'Lanjut?',",
  AUDIT
);

sabotase(
  'harga tidak ikut tanggalnya — harga hari ini dipakai untuk penjualan tiga hari lalu',
  HAL,
  'const semua = await listHargaAktif(businessUnitId, { tanggal: state.tanggal });',
  'const semua = await listHargaAktif(businessUnitId, { tanggal: hariIni });',
  AUDIT
);

sabotase(
  'rekapnya tetap menampilkan hari ini — layarnya mencampur dua tanggal',
  HAL,
  'state.summary = await getSalesSummary(state.outletId, state.tanggal);',
  'state.summary = await getSalesSummary(state.outletId, hariIni);',
  AUDIT
);

sabotase(
  'penyimpanannya kembali memakai hari ini walau layarnya menampilkan tanggal lain',
  HAL,
  'const hasil = await recordSales({ businessUnitId, outletId: state.outletId, date: state.tanggal, items, ref: state.ref });',
  'const hasil = await recordSales({ businessUnitId, outletId: state.outletId, date: hariIni, items, ref: state.ref });',
  AUDIT
);

sabotase(
  'penanda tanggal tidak dibersihkan saat kembali ke hari ini',
  HAL,
  "    if (!pesan) {\n      kotak.innerHTML = '';",
  '    if (false) {\n      kotak.innerHTML = null;',
  AUDIT
);

console.log('');
if (gagal === 0) console.log('Semua sabotase tanggal penjualan tertangkap. Tes & auditnya menggigit. ✅');
else console.error(`${gagal} sabotase LOLOS / tidak terpasang.`);
process.exit(gagal === 0 ? 0 : 1);
