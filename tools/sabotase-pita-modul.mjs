/**
 * SABOTASE pita layar modul & penjaga `[hidden]` — memeriksa bahwa auditnya
 * MENGGIGIT.
 *
 * Dua kegagalan yang dijaga di sini sama-sama datang dari satu tangkapan
 * layar, dan tidak satu pun melempar galat: pita Beranda yang dipakai di layar
 * modul, dan atribut `hidden` yang dikalahkan `display: flex`. Yang kedua
 * paling licin — JS-nya benar, atributnya benar, dan kotaknya tetap tampil.
 *
 * Jalankan: node tools/sabotase-pita-modul.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);

const CSS = 'css/styles.css';
const MAIN = 'js/main-staff.js';
const KAS = 'js/modules/cash/cash.page.js';

const asli = new Map();
for (const rel of [CSS, MAIN, KAS]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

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

const AUDIT = 'tools/audit-pita-modul.cjs';

console.log('\n== ATRIBUT `hidden` YANG DIKALAHKAN `display` ==');

sabotase(
  'penjaga `.pj-atur[hidden]` dicopot — kotak Outlet & Kategori tampil walau HTML-nya bilang hidden',
  CSS,
  '.pj-atur[hidden] {\n  display: none;\n}',
  '.pj-atur-x[hidden] {\n  display: none;\n}',
  AUDIT
);

console.log('\n== PITA LAYAR MODUL ==');

sabotase(
  'kelas layar-modul tidak pernah dipasang — layar modul kembali memakai pita 260px milik Beranda',
  MAIN,
  "  content.classList.add('layar-modul');\n  const mod = modules.find",
  '  const mod = modules.find',
  AUDIT
);

sabotase(
  'kelas layar-modul tidak pernah dicopot — Beranda mewarisi pita pendek, sapaan putihnya mendarat di latar terang',
  MAIN,
  "  content.classList.remove('layar-modul');",
  '',
  AUDIT
);

sabotase(
  'aturan pitanya hilang seluruhnya',
  CSS,
  '.staff-main.layar-modul {',
  '.staff-main.layar-modul-x {',
  AUDIT
);

sabotase(
  'selektornya jadi anak-langsung <main> — tidak akan pernah kena, karena modul digambar di dalam #module-body',
  CSS,
  '.layar-modul #module-body h1,',
  '.layar-modul > h1,',
  AUDIT
);

sabotase(
  'judul dicari sebagai anak langsung #module-body — modul yang membungkus judulnya (Kas) terlewat',
  CSS,
  '.layar-modul #module-body h1,',
  '.layar-modul #module-body > h1,',
  AUDIT
);

sabotase(
  'judul modul tidak lagi dibuat putih — teks gelap di atas pita gelap, keluhan aslinya persis',
  CSS,
  '.layar-modul .module-header-title {\n  color: #fff;\n}',
  '.layar-modul .module-header-title {\n  color: var(--color-text);\n}',
  AUDIT
);

sabotase(
  'perhentian warna pita Beranda disalin apa adanya — judul putih mendarat di bagian yang sudah pucat',
  CSS,
  '      var(--color-primary) 0%,\n      var(--color-primary) 70%,\n      color-mix(in srgb, var(--color-primary) 40%, var(--color-bg)) 90%,',
  '      var(--color-primary) 0%,\n      color-mix(in srgb, var(--color-primary) 80%, var(--color-bg)) 40%,\n      color-mix(in srgb, var(--color-primary) 26%, var(--color-bg)) 72%,',
  AUDIT
);

sabotase(
  'tinggi pita modul dikembalikan ke 260px — masalah aslinya kembali utuh',
  CSS,
  '  background-size: 100% 150px;\n}\n\n/* `#module-body`',
  '  background-size: 100% 260px;\n}\n\n/* `#module-body`',
  AUDIT
);

console.log('\n== JUDUL PUTIH DI ATAS LATAR SOLID ==');

sabotase(
  'judul Kas dikembalikan ke dalam `.kas-header` — putih di atas latar terang, tidak terbaca sama sekali',
  KAS,
  '    <h1>Kas</h1>\n    <div class="kas-header">',
  '    <div class="kas-header">\n    <h1>Kas</h1>',
  AUDIT
);

// ---------------------------------------------------------------
if (gagal) {
  console.error(`\n${gagal} sabotase LOLOS — pemeriksanya tidak menggigit.`);
  process.exit(1);
}
console.log('\n✅ sabotase-pita-modul: semua sabotase tertangkap.');
