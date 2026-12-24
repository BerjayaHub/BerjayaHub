/**
 * SABOTASE: nama panggilan (0211).
 *
 * Satu-satunya cara fitur ini gagal adalah sapaan yang KOSONG — "Halo,  👋".
 * Tidak ada galat, tidak ada yang rusak, hanya bilah atas yang terlihat
 * setengah jadi. Dan satu-satunya cara ia merusak hal lain adalah memancing
 * orang memendekkan `full_name`, yang dipakai seluruh dokumen resmi.
 *
 * Jalankan: node tools/sabotase-nama-tampil.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);


const MURNI = 'js/core/nama-tampil.js';
const STAFF = 'js/main-staff.js';
const AUTH = 'js/auth/auth.js';
const MU = 'js/modules/master-user/master-user.page.js';
const PROFIL = 'js/modules/profile/profile.page.js';
const MIG = 'supabase/migrations/0211_nama_panggilan.sql';

const asli = new Map();
for (const rel of [MURNI, STAFF, AUTH, MU, PROFIL, MIG]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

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


console.log('\n== PENGAKUAN MENERIMA UANG ==');


const AUDIT = 'tools/audit-nama-tampil.cjs';
const TES = 'tools/test-nama-tampil.mjs';

console.log('\n== SAPAAN YANG KOSONG ==');

sabotase(
  'cadangan ke nama lengkap dicabut — semua staff yang belum punya panggilan disapa "Halo,  👋"',
  MURNI,
  "  const panggilan = String(profile?.nickname ?? '').trim();\n  if (panggilan) return panggilan;",
  "  return String(profile?.nickname ?? '').trim();",
  AUDIT
);

sabotase(
  "split(' ') kembali dipakai — nama berspasi ganda menghasilkan sapaan tanpa nama",
  MURNI,
  '  return lengkap.split(/\\s+/)[0] ?? \'\';',
  "  return lengkap.split(' ')[0] ?? '';",
  AUDIT
);

sabotase(
  'nama lengkap tidak di-trim — spasi di depan membuat kata pertamanya kosong',
  MURNI,
  "  const lengkap = String(profile?.full_name ?? '').trim();",
  "  const lengkap = String(profile?.full_name ?? '');",
  TES
);

sabotase(
  'panggilan tidak di-trim — isian berisi spasi dianggap ada dan menghasilkan sapaan kosong',
  MURNI,
  "  const panggilan = String(profile?.nickname ?? '').trim();",
  "  const panggilan = String(profile?.nickname ?? '');",
  TES
);

sabotase(
  'inisial avatar jatuh ke panggilan lebih dulu — dua orang berbeda jadi berinisial sama di daftar',
  MURNI,
  "  const sumber = lengkap || String(profile?.nickname ?? '').trim();",
  "  const sumber = String(profile?.nickname ?? '').trim() || lengkap;",
  TES
);

console.log('\n== KOLOM YANG TIDAK IKUT DIBAWA ==');

sabotase(
  'nickname tidak ikut diambil saat login — semua orang kembali disapa kata pertama nama lengkap, tanpa sebab yang terlihat',
  AUTH,
  ".select('id, full_name, nickname, phone, is_active, photo_path')",
  ".select('id, full_name, phone, is_active, photo_path')",
  AUDIT
);

sabotase(
  'Staff App memotong nama sendiri lagi — nama panggilan tidak akan pernah terpakai',
  STAFF,
  "          <div class=\"topbar-name\">Halo, ${escapeHtml(namaTampil(context.profile) || 'Halo')} 👋</div>",
  "          <div class=\"topbar-name\">Halo, ${escapeHtml((context.profile.full_name || '').split(' ')[0])} 👋</div>",
  AUDIT
);

console.log('\n== OPSIONAL, DAN KOSONG BERARTI NULL ==');

sabotase(
  'isian nama panggilan dibuat wajib — admin terhalang menyimpan staff baru tanpa alasan',
  MU,
  '        <input name="nickname" placeholder="Kosongkan = pakai kata pertama nama lengkap" />',
  '        <input name="nickname" required placeholder="Kosongkan = pakai kata pertama nama lengkap" />',
  AUDIT
);

sabotase(
  'string kosong disimpan apa adanya — arti "kosong" tersebar ke sisi baca',
  MU,
  '      nickname: form.nickname.value.trim() || null,',
  '      nickname: form.nickname.value,',
  AUDIT
);

console.log('\n== NAMA RESMI TIDAK BOLEH DIPANCING UNTUK DIPENDEKKAN ==');

sabotase(
  'full_name kembali dilabeli "Panggilan" — orang memendekkan nama resminya, dan dokumen cetak ikut rusak',
  PROFIL,
  "        { name: 'full_name', label: 'Nama Lengkap', type: 'text', required: true, value: profile.full_name ?? '' },",
  "        { name: 'full_name', label: 'Nama Panggilan / Tampilan', type: 'text', required: true, value: profile.full_name ?? '' },",
  AUDIT
);

sabotase(
  'staff kehilangan cara mengatur panggilannya sendiri',
  PROFIL,
  "          name: 'nickname',",
  "          name: 'nickname_dimatikan',",
  AUDIT
);

console.log('\n== MIGRASI ==');

sabotase(
  'kolom dibuat NOT NULL — seluruh staff yang sudah ada menolak disimpan',
  MIG,
  'alter table user_profiles add column if not exists nickname text;',
  'alter table user_profiles add column if not exists nickname text not null default \'\';',
  AUDIT
);

console.log(
  gagal ? `\n❌ sabotase-nama-tampil: ${gagal} lolos` : '\n✅ sabotase-nama-tampil: semua tertangkap'
);
process.exit(gagal ? 1 : 0);
