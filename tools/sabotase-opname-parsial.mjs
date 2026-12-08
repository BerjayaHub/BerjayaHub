/**
 * SABOTASE opname parsial (0200) — memeriksa bahwa tes & auditnya MENGGIGIT.
 *
 * Kesalahan di sini tidak menghasilkan galat apa pun. Ia menghasilkan stok
 * yang salah: entah ratusan bahan dinolkan oleh tombol yang menjanjikan tidak
 * menyentuhnya, atau opname bulanan berhenti menolkan tanpa ada yang
 * memintanya. Keduanya baru terasa berminggu-minggu kemudian, lewat selisih
 * yang tidak bisa dilacak ke sebabnya.
 *
 * Jalankan: node tools/sabotase-opname-parsial.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);

const MIG = 'supabase/migrations/0200_opname_parsial.sql';
const SVC = 'js/modules/inventory/opname.service.js';
const ADM = 'js/modules/inventory/opname.admin.js';
const STAF = 'js/modules/inventory/inventory.page.js';
const UI = 'js/core/ui.js';

const asli = new Map();
for (const rel of [MIG, SVC, ADM, STAF, UI]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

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

const AUDIT = 'tools/audit-opname-parsial.cjs';
const TES = 'tools/test-migrasi-0200.mjs';

console.log('\n== PARSIAL HARUS BENAR-BENAR MELEWATI PENOLAN ==');

sabotase(
  'parsial ikut menolkan semuanya — tombol yang menjanjikan "tidak disentuh" menghapus ratusan bahan',
  MIG,
  "  if v_cakupan = 'menyeluruh' then",
  '  if true then',
  TES
);

sabotase(
  'menyeluruh berhenti menolkan — gudang yang sudah kosong terlihat penuh berbulan-bulan',
  MIG,
  "  if v_cakupan = 'menyeluruh' then",
  '  if false then',
  TES
);

console.log('\n== CAKUPANNYA HARUS TERSIMPAN ==');

sabotase(
  'cakupannya tidak ikut disimpan — dua sesi yang artinya berlawanan terlihat sama persis di riwayat',
  MIG,
  '     set status = \'closed\', closed_by = auth.uid(), closed_at = now(), cakupan = v_cakupan',
  "     set status = 'closed', closed_by = auth.uid(), closed_at = now()",
  TES
);

sabotase(
  'nilai cakupan tidak dibatasi — satu salah ketik menghasilkan sesi yang artinya tidak diketahui siapa pun',
  MIG,
  "      check (cakupan in ('menyeluruh', 'parsial'));",
  '      check (true);',
  AUDIT
);

sabotase(
  'cakupan ngawur diterima begitu saja',
  MIG,
  "  if v_cakupan not in ('menyeluruh', 'parsial') then",
  '  if false then',
  TES
);

console.log('\n== BAWAANNYA TETAP MENYELURUH ==');

sabotase(
  "bawaannya diubah jadi parsial — PWA lama berhenti menolkan tanpa ada yang memintanya",
  MIG,
  "create or replace function tutup_opname(p_count uuid, p_cakupan text default 'menyeluruh')",
  "create or replace function tutup_opname(p_count uuid, p_cakupan text default 'parsial')",
  TES
);

sabotase(
  'tanda tangan lama dibiarkan hidup — PostgREST menebak, dan yang lama tidak mencatat cakupan',
  MIG,
  'drop function if exists tutup_opname(uuid);',
  '-- tanda tangan lama dibiarkan',
  AUDIT
);

console.log('\n== ANGKA UNTUK KEDUA TOMBOL ==');

sabotase(
  '"berselisih" dihitung dari jumlah baris yang dihitung — tombol parsial menjanjikan lebih daripada yang terjadi',
  MIG,
  '   where count_id = p_count and counted_qty - system_qty <> 0;',
  '   where count_id = p_count;',
  TES
);

sabotase(
  'pratinjau berhenti menyebut berapa yang akan dinolkan',
  MIG,
  "    'akan_dinolkan', coalesce(v_nol, 0),",
  "    'akan_dinolkan', 0,",
  TES
);

console.log('\n== LAYANAN & LAYAR ==');

sabotase(
  'cakupannya tidak diteruskan ke RPC — kedua tombol menutup menyeluruh',
  SVC,
  '    p_cakupan: cakupan',
  "    p_cakupan: 'menyeluruh'",
  AUDIT
);

sabotase(
  'tombol Parsial dilepas dari dialog — jalan keluarnya kembali cuma membatalkan sesi',
  ADM,
  "          aksiKedua: { teks: 'Parsial — yang dihitung saja', nilai: 'parsial' },",
  '          // tombol parsial dilepas',
  AUDIT
);

sabotase(
  'pilihan tombolnya tidak diteruskan — kedua tombol menghasilkan hal yang sama',
  ADM,
  '          const n = await tutupOpname(btn.dataset.id, cakupan);',
  '          const n = await tutupOpname(btn.dataset.id);',
  AUDIT
);

sabotase(
  'penjelasan akibat tiap tombol dibuang — "parsial" dan "menyeluruh" jadi istilah tanpa arti',
  ADM,
  "            `<p style=\"margin:0 0 6px\"><strong>Parsial</strong> — hanya <strong>${berselisih}</strong> bahan berselisih yang disesuaikan. ` +",
  "            '' +",
  AUDIT
);

sabotase(
  'sesi parsial tidak ditandai di riwayat — dibaca sebagai opname menyeluruh enam bulan kemudian',
  ADM,
  "                  d.status === 'closed' && d.cakupan === 'parsial'",
  '                  false',
  AUDIT
);

sabotase(
  'kolom cakupan tidak diambil di riwayat — penandanya tidak punya sumber',
  SVC,
  "'id, code, count_date, status, cakupan, notes, outlet_id,",
  "'id, code, count_date, status, notes, outlet_id,",
  AUDIT
);

sabotase(
  'peringatan di layar staff dihapus seluruhnya — yang kosong tetap bisa dianggap habis, tanpa ada yang memberitahunya',
  STAF,
  '<strong>dianggap habis (0)</strong> — dan kamu tidak tahu dari sini pilihan mana yang akan\n            dipakai.',
  'diabaikan.',
  AUDIT
);

sabotase(
  'tombol kedua dilepas dari confirmDialog',
  UI,
  '    overlay\n      .querySelector(\'[data-act="dua"]\')\n      ?.addEventListener(\'click\', () => close(aksiKedua?.nilai ?? \'kedua\'));',
  '    // tombol kedua tidak dipasang',
  AUDIT
);

console.log('');
if (gagal === 0) console.log('Semua sabotase opname parsial tertangkap. Tes & auditnya menggigit. ✅');
else console.error(`${gagal} sabotase LOLOS / tidak terpasang.`);
process.exit(gagal === 0 ? 0 : 1);
