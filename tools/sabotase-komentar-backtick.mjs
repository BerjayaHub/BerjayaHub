/**
 * SABOTASE penjaga backtick di komentar HTML.
 *
 * Kesalahan yang dijaga di sini sudah tiga kali terjadi dan dua kali lolos
 * sampai ke push. Harness ini memastikan penjaganya benar-benar menggigit —
 * dan menggigit di tempat yang berbeda-beda, bukan cuma pada satu pola.
 *
 * Jalankan: node tools/sabotase-komentar-backtick.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);

const KAS = 'js/modules/cash/cash.page.js';
const JUAL = 'js/modules/sales/sales.page.js';
const KIRIM = 'js/modules/dispatch/dispatch.page.js';

const asli = new Map();
for (const rel of [KAS, JUAL, KIRIM]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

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
    console.error(`❌ PEMERIKSANYA TIDAK ADA: ${pemeriksa}`);
    return;
  }
  const isi = asli.get(rel);
  if (typeof dari === 'string') {
    const n = isi.split(dari).length - 1;
    if (n > 1) {
      gagal++;
      console.error(`❌ POLANYA MUNCUL >1 KALI: ${nama} di ${rel}`);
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

const AUDIT = 'tools/audit-komentar-backtick.cjs';

console.log('\n== BACKTICK DI KOMENTAR HTML ==');

sabotase(
  'backtick di komentar layar Kas — persis kesalahan yang membuat berkas ini gagal di-parse',
  KAS,
  '         .kas-header menempel di atas dengan latar SOLID var(--color-bg)',
  '         `.kas-header` menempel di atas dengan latar SOLID var(--color-bg)',
  AUDIT
);

sabotase(
  'backtick di komentar layar Penjualan — kesalahan pertama, yang menampilkan "Aplikasinya gagal dimuat"',
  JUAL,
  '         "position: sticky; bottom: 0" berhenti di ujung INDUKNYA.',
  '         `position: sticky; bottom: 0` berhenti di ujung INDUKNYA.',
  AUDIT
);

sabotase(
  'backtick di komentar layar Pengiriman',
  KIRIM,
  '             kartu status draft yang sudah ada di bawah ini — ia menyebut',
  '             kartu status draft (`pesanDraft`) yang sudah ada di bawah ini — ia menyebut',
  AUDIT
);

// ---------------------------------------------------------------
if (gagal) {
  console.error(`\n${gagal} sabotase LOLOS — pemeriksanya tidak menggigit.`);
  process.exit(1);
}
console.log('\n✅ sabotase-komentar-backtick: semua sabotase tertangkap.');
