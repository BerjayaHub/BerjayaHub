/**
 * SABOTASE kompresi unggahan — memeriksa auditnya MENGGIGIT.
 *
 * Yang dijaga di sini pernah benar-benar lolos sembilan bulan: satu jalur
 * unggah yang lupa mengompres, tanpa satu pun galat, sampai kuota Storage
 * habis. Auditnya harus menangkap bentuk kegagalan itu — termasuk bentuk
 * halusnya, yaitu `compressImage` yang ADA tapi dipanggil sesudah diunggah.
 *
 * Jalankan: node tools/sabotase-kompres-unggahan.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);

const NOTA = 'js/modules/inventory/nota.service.js';
const CLEAN = 'js/modules/cleaning/cleaning.service.js';
const IC = 'js/core/image-compress.js';

const asli = new Map();
for (const rel of [NOTA, CLEAN, IC]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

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

const AUDIT = 'tools/audit-kompres-unggahan.cjs';

console.log('\n== JALUR UNGGAH YANG LUPA MENGOMPRES ==');

sabotase(
  'foto nota kembali diunggah mentah — persis bug yang menghabiskan kuota',
  NOTA,
  "  const kecil = await compressImage(file, { preset: 'bukti' }).catch(() => file);\n  const sumber = kecil ?? file;",
  '  const sumber = file;',
  AUDIT
);

sabotase(
  'foto Daily Activities diunggah mentah — 2541 berkas, yang paling cepat bertambah',
  CLEAN,
  'compressImage(',
  'bukanKompresi(',
  AUDIT
);

// Bentuk halusnya: fungsinya ADA, diimpor, dipanggil — tapi sesudah berkasnya
// terlanjur diunggah. Audit yang cuma mencari namanya akan hijau.
sabotase(
  'compressImage dipanggil SESUDAH diunggah — yang terkirim tetap berkas mentah',
  NOTA,
  "  const kecil = await compressImage(file, { preset: 'bukti' }).catch(() => file);\n  const sumber = kecil ?? file;",
  '  const sumber = file;\n  const nanti = async () => compressImage(file, { preset: \'bukti\' });\n  void nanti;',
  AUDIT
);

console.log('\n== PRESETNYA ==');

sabotase(
  'preset `bukti` diturunkan — tulisan di nota tidak terbaca lagi saat ada selisih dengan supplier',
  IC,
  'bukti: { maxPx: 1280, quality: 0.78 }',
  'bukti: { maxPx: 480, quality: 0.5 }',
  AUDIT
);

sabotase(
  'hasil kompresi yang justru lebih besar tidak ditolak lagi',
  IC,
  '  if (blob.size >= file.size) return file;',
  '  void 0;',
  AUDIT
);

sabotase(
  'salah satu preset dihapus',
  IC,
  '  selfie: { maxPx: 1280, quality: 0.75 },',
  '',
  AUDIT
);

console.log('');
if (gagal === 0) console.log('Semua sabotase kompresi unggahan tertangkap. Auditnya menggigit. ✅');
else console.error(`${gagal} sabotase LOLOS / tidak terpasang.`);
process.exit(gagal === 0 ? 0 : 1);
