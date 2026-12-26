/**
 * SABOTASE aturan teks bantuan — memeriksa bahwa tes & auditnya MENGGIGIT.
 *
 * Semua yang dijaga di sini gagal dengan diam. Paragraf yang tumbuh kembali
 * jadi tujuh baris tetap menampilkan kalimat yang benar; <details> yang
 * digambar dalam keadaan terbuka tetap memuat isi yang benar; judul yang
 * tidak di-escape tetap terbaca di layar sampai ada yang mengetik tanda
 * kurung siku. Tidak satu pun melempar galat.
 *
 * Jalankan: node tools/sabotase-teks-bantuan.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);

const MURNI = 'js/core/cara-kerja.js';
const HAL = 'js/modules/dispatch/dispatch.page.js';
const NOTA = 'js/modules/inventory/nota-staff.js';
const BAHAN = 'js/modules/inventory/inventory.page.js';
const CSS = 'css/styles.css';

const asli = new Map();
for (const rel of [MURNI, HAL, NOTA, BAHAN, CSS]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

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

const TES = 'tools/test-cara-kerja.mjs';
const AUDIT = 'tools/audit-teks-bantuan.cjs';

console.log('\n== MODUL "CARA KERJA" ==');

sabotase(
  'penjelasannya digambar dalam keadaan TERBUKA — paragrafnya menumpuk kembali, cuma berjudul',
  MURNI,
  '`<details class="cara-kerja">',
  '`<details class="cara-kerja" open>',
  TES
);

sabotase(
  'judul tidak lagi di-escape — tanda kurung siku di judul jadi HTML',
  MURNI,
  '${escapeHtml(judul)}',
  '${judul}',
  TES
);

sabotase(
  'isi ikut di-escape — <strong> dan <br /> tercetak sebagai teks mentah',
  MURNI,
  '<div class="cara-kerja-isi">${isiHtml}</div>',
  '<div class="cara-kerja-isi">${escapeHtml(isiHtml)}</div>',
  TES
);

sabotase(
  'spasi di ujung ikut dihitung panjang',
  MURNI,
  "return String(teks ?? '').trim().length > batas;",
  "return String(teks ?? '').length > batas;",
  TES
);

console.log('\n== AMBANG & JANGKARNYA ==');

sabotase(
  'ambangnya dilonggarkan jadi 1200 — seluruh paragraf lama lolos lagi',
  MURNI,
  'export const BATAS_PARAGRAF = 240;',
  'export const BATAS_PARAGRAF = 1200;',
  TES
);

sabotase(
  'penanda buka/tutup hilang — judul yang bisa diketuk tidak terbaca begitu',
  CSS,
  ".cara-kerja[open] > summary::after {\n  content: ' ▴';\n}",
  '.cara-kerja-x[open] > summary::after {\n  content: none;\n}',
  AUDIT
);

console.log('\n== PARAGRAF YANG TUMBUH KEMBALI ==');

sabotase(
  'paragraf 491 huruf dikembalikan ke atas tombol Order ke CK',
  HAL,
  '<p class="field-help" style="margin:6px 0 0">Siapa pun di outlet ini boleh menambah barang selama masih draft.</p>',
  '<p class="report-note">Order disusun sebagai draft dulu. Selama masih draft, siapa pun di outlet ini boleh menambah barangnya — bar mengisi sirup, kitchen menambah daging — dan CK belum melihatnya sama sekali. Baru saat ditekan Kirim ke CK, ordernya berangkat dan isinya terkunci. Satu outlet hanya punya satu draft per Central Kitchen tujuan, dijaga database.</p>',
  AUDIT
);

sabotase(
  'penjelasan dilipat ditulis tangan, bukan lewat fungsinya — jangkar auditnya hilang',
  NOTA,
  "      ${caraKerjaHtml(\n        'Cara kerja terima nota',",
  '      <details class="cara-kerja"><summary>Cara kerja terima nota</summary></details>${((x) => x)(\n        [',
  AUDIT
);

sabotase(
  'paragraf duplikat dikembalikan ke pembuka form Terima Supplier',
  NOTA,
  '        <button id="nota-tutup">Tutup</button>',
  '        <button id="nota-tutup">Tutup</button>\n      </div>\n      <p class="report-note">Satu nota bisa berisi banyak barang. Nomor terima dibuat otomatis setelah disimpan. Foto nota boleh dikosongkan dulu dan ditambahkan belakangan lewat riwayat di bawah, jadi tidak perlu menunggu kertasnya ada di tangan sebelum mencatat barangnya.</p>\n      <div>',
  AUDIT
);

console.log('\n== KELOMPOK ISIAN ==');

sabotase(
  'aturan kelompok isian hilang dari stylesheet — judulnya tetap tercetak, kotaknya tidak ada',
  CSS,
  '.grup-isian {',
  '.grup-isian-x {',
  AUDIT
);

sabotase(
  'baris konteks Bahan tidak digambar saat layarnya dibuka — kosong sampai outletnya diganti',
  BAHAN,
  '  let stockMap = await refresh();\n  renderKonteksBahan();',
  '  let stockMap = await refresh();',
  'tools/audit-penjualan-ui.cjs'
);

sabotase(
  'kategori yang sedang disaring berhenti disebut di baris konteks — saringan tak terlihat terbaca sebagai stok hilang',
  BAHAN,
  "const kat = container.querySelector('#inv-cat')?.value ?? '';",
  "const kat = '';",
  'tools/audit-penjualan-ui.cjs'
);

// ---------------------------------------------------------------
if (gagal) {
  console.error(`\n${gagal} sabotase LOLOS — pemeriksanya tidak menggigit.`);
  process.exit(1);
}
console.log('\n✅ sabotase-teks-bantuan: semua sabotase tertangkap.');
