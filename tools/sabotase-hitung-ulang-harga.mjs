/**
 * SABOTASE hitung ulang harga penjualan (0202) — memeriksa tes & auditnya
 * MENGGIGIT.
 *
 * Ini satu-satunya alat di repo yang mengubah omzet yang sudah tercatat.
 * Kegagalannya tidak berupa galat: angkanya bergeser, laporannya tetap rapi,
 * dan yang bisa membuktikan apa yang semula tercatat justru ikut hilang.
 *
 * Jalankan: node tools/sabotase-hitung-ulang-harga.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);

const MIG = 'supabase/migrations/0202_hitung_ulang_harga_penjualan.sql';
const SVC = 'js/modules/sales/sales.service.js';
const ADM = 'js/modules/sales/sales.admin.page.js';
// Aturan "edit jumlah TIDAK membaca ulang daftar harga" lahir di 0101, tapi
// `ubah_penjualan` DITULIS ULANG di 0112 (koreksi berjejak). Merusak 0101
// tidak membuktikan apa pun: yang hidup di database adalah definisi terakhir,
// dan auditnya memang membacanya dari sana.
const MIG112 = 'supabase/migrations/0112_koreksi_penjualan_berjejak.sql';

const asli = new Map();
for (const rel of [MIG, SVC, ADM, MIG112]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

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

const AUDIT = 'tools/audit-hitung-ulang-harga.cjs';
const TES = 'tools/test-migrasi-0202.mjs';

console.log('\n== JEJAKNYA ==');

sabotase(
  'harga asli ditimpa tiap kali dijalankan — bukti angka semula hilang di jalan kedua',
  MIG,
  'harga_saat_dicatat = coalesce(s.harga_saat_dicatat, s.unit_price),',
  'harga_saat_dicatat = s.unit_price,',
  TES
);

sabotase(
  'alasannya tidak ikut tersimpan di barisnya',
  MIG,
  '           dihitung_ulang_alasan = v_alasan',
  "           dihitung_ulang_alasan = null",
  TES
);

sabotase(
  'siapa yang menjalankan tidak dicatat',
  MIG,
  '           dihitung_ulang_by = v_uid,',
  '           dihitung_ulang_by = null,',
  TES
);

console.log('\n== PENJAGANYA ==');

sabotase(
  'alasan tidak lagi wajib — koreksi tanpa sebab tidak bisa dibedakan dari kekeliruan',
  MIG,
  '  if length(v_alasan) < 10 then',
  '  if false then',
  TES
);

sabotase(
  'wewenangnya longgar — staff bisa menggeser omzet',
  MIG,
  '  if not is_bu_admin(v_uid, p_bu) then',
  '  if false then',
  TES
);

sabotase(
  'rentang tanggal tanpa batas — salah ketik tahun menghitung ulang setahun penuh',
  MIG,
  '  if p_sampai - p_dari > 366 then',
  '  if false then',
  TES
);

sabotase(
  'tanggal terbalik diterima',
  MIG,
  '  if p_dari is null or p_sampai is null or p_dari > p_sampai then',
  '  if false then',
  TES
);

console.log('\n== SASARANNYA ==');

sabotase(
  'baris tanpa harga berlaku ikut diubah — penjualan yang sah jadi NULL',
  MIG,
  '     where harga_baru is not null and harga_baru <> harga_lama\n  ), terubah as (',
  '     where true\n  ), terubah as (',
  TES
);

sabotase(
  'outletnya diabaikan — "satu outlet" diam-diam mengenai semuanya',
  MIG,
  '     and (p_outlet is null or s.outlet_id = p_outlet)',
  '     and true',
  TES
);

sabotase(
  'rentang tanggalnya diabaikan — seluruh riwayat ikut terhitung',
  MIG,
  '     and s.sale_date between p_dari and p_sampai;',
  '     and true;',
  TES
);

sabotase(
  'baris yang dilewati tidak dilaporkan — hilang diam-diam',
  MIG,
  // Polanya diperpanjang ke baris sesudahnya: kunci yang sama muncul di
  // pratinjau DAN di pelaksana, dan yang diuji di sini pelaksananya.
  "    'tanpa_harga', v_tanpa_harga\n  );\nend;",
  "    'tanpa_harga', 0\n  );\nend;",
  TES
);

sabotase(
  'ringkasan kiriman tidak ikut disesuaikan — dua angka untuk satu hal',
  MIG,
  '  update sales_submissions ss\n     set total_revenue = x.omzet',
  '  update sales_submissions ss\n     set total_revenue = total_revenue',
  TES
);

console.log('\n== PRATINJAU ==');

sabotase(
  'pratinjau memakai saringannya sendiri — dialog bisa berkata 12 lalu mengubah 300',
  MIG,
  '    from baris_hitung_ulang_harga(p_bu, p_outlet, p_dari, p_sampai);',
  "    from baris_hitung_ulang_harga(p_bu, p_outlet, p_dari, p_dari);",
  TES
);

console.log('\n== ATURAN LAMA (0099/0101) TIDAK IKUT LONGGAR ==');

sabotase(
  '`ubah_penjualan` mulai membaca ulang daftar harga — omzet lama bergeser diam-diam saat jumlah dibetulkan',
  MIG112,
  '         revenue = r_sale.unit_price * p_qty,',
  '         revenue = (harga_outlet_aktif(r_sale.outlet_id, r_sale.product_id, r_sale.sale_date)).selling_price * p_qty,',
  AUDIT
);

console.log('\n== LAYAR ==');

sabotase(
  'pratinjaunya dilewati — tombol ditekan tanpa tahu berapa yang berubah',
  ADM,
  '    pra = await pratinjauHitungUlangHarga({',
  '    pra = await Promise.resolve({ berubah: 1, baris: 1, omzet_lama: 0, omzet_baru: 0, tanpa_harga: 0, contoh: [] }) ?? ({',
  AUDIT
);

sabotase(
  'pratinjau yang GAGAL dibaca ditelan jadi "tidak ada yang berubah"',
  ADM,
  '    toast(`Dampaknya tidak bisa dihitung: ${error.message ?? error}. Jangan dijalankan dulu.`, \'error\');',
  "    toast('Tidak ada yang berubah.', 'warning');",
  AUDIT
);

sabotase(
  'dialog berhenti menyebut omzet sebelum & sesudah',
  ADM,
  '      `<p style="margin:6px 0">Omzet ${rp(pra.omzet_lama)} → <strong>${rp(pra.omzet_baru)}</strong> ` +',
  "      '' +",
  AUDIT
);

sabotase(
  'dialog berhenti menyebut bahwa perubahannya tidak bisa dibatalkan',
  ADM,
  'ia <strong>tidak bisa dibatalkan</strong> dengan satu tombol.',
  'selesai.',
  AUDIT
);

sabotase(
  'alasan tidak lagi diwajibkan di layar',
  ADM,
  '        minlength: 10,',
  '        minlength: 0,',
  AUDIT
);

console.log('');
if (gagal === 0) console.log('Semua sabotase hitung ulang harga tertangkap. Tes & auditnya menggigit. ✅');
else console.error(`${gagal} sabotase LOLOS / tidak terpasang.`);
process.exit(gagal === 0 ? 0 : 1);
