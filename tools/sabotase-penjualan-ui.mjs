/**
 * SABOTASE layar Penjualan Staff App + rekap WhatsApp — memeriksa bahwa tes &
 * auditnya MENGGIGIT.
 *
 * Yang dijaga di sini semuanya gagal DENGAN DIAM. Tombol + yang tidak menyentuh
 * `state.qty` tetap menaikkan angka di layar; kategori yang tidak ikut dikirim
 * tetap menghasilkan rekap dengan total yang benar; bar bawah yang hilang di
 * belakang bilah navigasi tetap "ada" di DOM. Tidak satu pun melempar galat —
 * yang menemukannya staff outlet, berminggu-minggu kemudian.
 *
 * Jalankan: node tools/sabotase-penjualan-ui.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);

const MURNI = 'js/modules/sales/rekap-wa.js';
const HAL = 'js/modules/sales/sales.page.js';
const CSS = 'css/styles.css';

const asli = new Map();
for (const rel of [MURNI, HAL, CSS]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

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

const TES = 'tools/test-rekap-wa.mjs';
const AUDIT = 'tools/audit-penjualan-ui.cjs';
const AUDIT_SEJAJAR = 'tools/audit-baris-sejajar.cjs';

console.log('\n== REKAP WHATSAPP: PENGELOMPOKAN ==');

sabotase(
  'kategori diabaikan — semuanya jatuh ke satu kelompok',
  MURNI,
  "    const kategori = String(it.kategori ?? '').trim() || KELOMPOK_LAIN;",
  '    const kategori = KELOMPOK_LAIN;',
  TES
);

sabotase(
  '"Lainnya" ikut diurut abjad — menu tanpa kategori nyelip di tengah rekap',
  MURNI,
  '    if (a.kategori === KELOMPOK_LAIN) return 1;\n    if (b.kategori === KELOMPOK_LAIN) return -1;',
  '',
  TES
);

sabotase(
  'spasi di ujung nama kategori tidak dirapikan — "Minuman " jadi kelompok kedua yang terlihat identik',
  MURNI,
  "String(it.kategori ?? '').trim()",
  "String(it.kategori ?? '')",
  TES
);

sabotase(
  'isi kelompok tidak diurut — urutannya ikut urutan database, berubah tiap hari',
  MURNI,
  '  for (const g of grup) g.baris.sort((a, b) => bandingNama(a.nama, b.nama));',
  '',
  TES
);

sabotase(
  'qty bukan angka diteruskan apa adanya — satu NaN mencemari seluruh total',
  MURNI,
  '    const qty = Number(it.qty) || 0;',
  '    const qty = Number(it.qty);',
  TES
);

console.log('\n== REKAP WHATSAPP: TEKSNYA ==');

sabotase(
  'baris kosong antar kelompok dibuang — seluruh rekap menempel jadi satu blok',
  MURNI,
  "    baris.push('', `${g.kategori} :`);",
  '    baris.push(`${g.kategori} :`);',
  TES
);

sabotase(
  'judul kelompok hilang — rekapnya kembali jadi satu daftar panjang',
  MURNI,
  '`${g.kategori} :`',
  "''",
  TES
);

sabotase(
  'total qty dihitung dari kelompok pertama saja',
  MURNI,
  '    qtyTotal += g.qty;',
  '    qtyTotal = g.qty;',
  TES
);

sabotase(
  'total omzet tidak lagi ditebalkan & isinya tertukar dengan jumlah menu',
  MURNI,
  '`*Total omzet: ${formatRupiah(omzetTotal)}*`',
  '`Total omzet: ${formatRupiah(qtyTotal)}`',
  TES
);

sabotase(
  'nama outlet hilang dari judul — rekap dua outlet jadi tidak bisa dibedakan',
  MURNI,
  "`*Rekap Penjualan — ${outlet ?? '-'}*`",
  "'*Rekap Penjualan*'",
  TES
);

console.log('\n== LAYAR: STEPPER ==');

sabotase(
  'tombol − / + cuma mengisi kotaknya, tidak menyentuh state.qty — isiannya hilang begitu daftarnya disaring',
  HAL,
  '    if (baru <= 0) state.qty.delete(id);\n    else state.qty.set(id, baru);',
  '    void baru;',
  AUDIT
);

sabotase(
  'tombol − menembus nol — jumlah negatif terkirim apa adanya',
  HAL,
  '    if (baru <= 0) state.qty.delete(id);',
  '    if (false) state.qty.delete(id);',
  AUDIT
);

sabotase(
  'kotak ketik jumlah dibuang, tinggal tombol — 19 gelas es teh jadi sembilan belas ketukan',
  HAL,
  '<input type="number" class="sl-qty pj-q"',
  '<input type="hidden" class="sl-qty"',
  AUDIT
);

sabotase(
  'papan ketik huruf yang muncul di tiap kotak jumlah',
  HAL,
  '              inputmode="numeric"',
  '              data-inputmode="numeric"',
  AUDIT
);

console.log('\n== LAYAR: KETERANGAN ISIAN ==');

sabotase(
  'tombol "Lihat" dibuang — jumlah tersembunyi disebut tanpa jalan melihat yang mana',
  HAL,
  'id="sl-lihat"',
  'id="sl-lihat-x"',
  AUDIT
);

sabotase(
  'jumlah isian tersembunyi berhenti disebut — Simpan terlihat seperti cuma menyimpan yang terlihat',
  HAL,
  "        <span>${terisi.length} menu terisi${tersembunyi.length ? ` · ${tersembunyi.length} tersembunyi` : ''}</span>",
  '        <span>${terisi.length} menu terisi</span>',
  AUDIT
);

console.log('\n== LAYAR: PENDENGAR & BAR BAWAH ==');

sabotase(
  'chip disadap satu per tombol — berhenti bekerja begitu labelnya digambar ulang',
  HAL,
  "  catSel.addEventListener('click', (e) => {\n    const chip = e.target.closest('.pj-chip');\n    if (!chip) return;",
  "  catSel.querySelectorAll('.pj-chip').forEach((chip) => chip.addEventListener('click', () => {",
  AUDIT
);

sabotase(
  'tombol Simpan keluar dari panel yang menetap — tergulir pergi di bawah dua ratus baris menu',
  HAL,
  '    <div class="panel-lengket-bawah pj-bawah">',
  '    <div class="pj-bawah">',
  AUDIT_SEJAJAR
);

sabotase(
  'bar bawah turun ke bottom:0 — tombol Simpan hilang di belakang bilah navigasi',
  CSS,
  '  .pj-bawah {\n    bottom: calc(var(--footer-mobile-h) + env(safe-area-inset-bottom, 0px));\n  }',
  '  .pj-bawah {\n    bottom: 0;\n  }',
  AUDIT
);

sabotase(
  'bar lengket kehilangan wadahnya — ikut menempel menutupi rekap hari ini',
  HAL,
  '    <div class="pj-wadah">',
  '    <div>',
  AUDIT
);

sabotase(
  'warna aksen ditulis mati — layar ini berhenti ikut tema BU',
  CSS,
  '.pj-b.pj-tambah {\n  background: var(--color-primary);',
  '.pj-b.pj-tambah {\n  background: #2563eb;',
  AUDIT
);

console.log('\n== REKAP WA: SAMBUNGANNYA KE LAYAR ==');

sabotase(
  'kategori tidak ikut dikirim — pengelompokan hilang, totalnya tetap benar',
  HAL,
  '            kategori: m.category,',
  '',
  AUDIT
);

sabotase(
  'teks rekap disusun ulang di layar, bukan lewat modulnya',
  HAL,
  "import { teksRekapWa } from './rekap-wa.js';",
  "import { teksRekapWa as _tidakDipakai } from './rekap-wa.js';",
  AUDIT
);

// ---------------------------------------------------------------
if (gagal) {
  console.error(`\n${gagal} sabotase LOLOS — pemeriksanya tidak menggigit.`);
  process.exit(1);
}
console.log('\n✅ sabotase-penjualan-ui: semua sabotase tertangkap.');
