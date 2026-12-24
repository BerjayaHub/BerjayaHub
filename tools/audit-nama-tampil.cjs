/**
 * AUDIT: nama panggilan (0211).
 *
 * ============ DUA CARA GAGAL YANG TIDAK BERTERIAK ============
 *
 * 1. Sapaan KOSONG. Tidak ada galat, tidak ada yang rusak — hanya "Halo,  👋"
 *    di bilah atas, hal pertama yang dilihat setiap staff setiap hari.
 *
 * 2. `full_name` yang ikut dipendekkan. Kolom itu dipakai rekap presensi,
 *    laporan NBM, pesan cuti, dan dokumen cetak; kalau orang terpancing
 *    memendekkannya jadi "Mamad", yang rusak adalah semua dokumen resmi — dan
 *    rusaknya baru terlihat berbulan-bulan kemudian.
 */
const fs = require('fs');
const path = require('path');
const { tanpaKomentar, periksaKewarasan } = require('./lib/tanpa-komentar.cjs');

const AKAR = path.dirname(__dirname);
let gagal = 0;
const salah = (p) => { gagal++; console.error(`❌ ${p}`); };
const baca = (rel) => {
  const p = path.join(AKAR, rel);
  if (!fs.existsSync(p)) { salah(`${rel} tidak ada — audit ini kehilangan sasarannya.`); return null; }
  return fs.readFileSync(p, 'utf8');
};
const bersih = (isi, rel, penanda) => {
  const kode = tanpaKomentar(isi);
  const pesan = periksaKewarasan(isi, kode, penanda);
  if (pesan) salah(`${rel}: ${pesan}`);
  return kode;
};

// ---- Modul murni ----
const relMurni = 'js/core/nama-tampil.js';
const isiMurni = baca(relMurni);
if (isiMurni) {
  const kode = bersih(isiMurni, relMurni, 'namaTampil');
  for (const t of ['document.', 'window.', 'supabase']) {
    if (kode.includes(t)) salah(`${relMurni}: menyentuh \`${t}\` — modul ini harus tetap murni supaya aturannya bisa diuji.`);
  }

  /* Dipecah dengan /\s+/, bukan split(' ').
     Nama yang diketik dengan dua spasi menghasilkan elemen KOSONG di posisi
     pertama pada split(' ') — dan sapaannya jadi "Halo,  👋" tanpa nama. Data
     staff ini diketik manusia di HP, jadi ini bukan kasus pinggiran. */
  if (/split\('\s'\)/.test(kode) || /split\(" "\)/.test(kode)) {
    salah(`${relMurni}: memakai \`split(' ')\`. Nama berspasi ganda akan menghasilkan sapaan kosong — pakai \`/\\s+/\`.`);
  }
  if (!/split\(\/\\s\+\/\)/.test(kode)) {
    salah(`${relMurni}: pemecahan nama tidak lagi memakai \`/\\s+/\`.`);
  }

  // Cadangan ke kata pertama nama lengkap WAJIB ada: itulah yang membuat
  // 0211 tidak mengubah apa pun bagi staff yang sudah ada.
  if (!/const panggilan = String\(profile\?\.nickname \?\? ''\)\.trim\(\);\s*\n\s*if \(panggilan\) return panggilan;/.test(kode)) {
    salah(`${relMurni}: panggilan kosong tidak lagi jatuh ke nama lengkap — staff lama akan kehilangan sapaannya.`);
  }
}

// ---- Dipakai, bukan dipotong sendiri-sendiri ----
const relStaff = 'js/main-staff.js';
const isiStaff = baca(relStaff);
if (isiStaff) {
  const kode = tanpaKomentar(isiStaff);
  if (!/namaTampil\(context\.profile\)/.test(kode)) {
    salah(`${relStaff}: sapaan tidak memakai \`namaTampil\` — layar ini akan memotong nama dengan caranya sendiri.`);
  }
  if (/full_name \|\| ''\)\.split\(/.test(kode)) {
    salah(`${relStaff}: masih memotong \`full_name\` sendiri. Nama panggilan tidak akan pernah terpakai.`);
  }
}

// ---- Kolom ikut dibawa, kalau tidak nilainya selalu undefined ----
for (const [rel, pola] of [
  ['js/auth/auth.js', /select\('id, full_name, nickname/],
  ['js/modules/profile/profile.service.js', /'nickname',/],
  ['js/modules/master-user/master-user.service.js', /user_profiles\(id, full_name, nickname/]
]) {
  const isi = baca(rel);
  if (!isi) continue;
  if (!pola.test(tanpaKomentar(isi))) {
    salah(
      `${rel}: kolom \`nickname\` tidak ikut diambil. Nilainya akan selalu \`undefined\`, jadi semua orang kembali ` +
        'disapa dengan kata pertama nama lengkap — dan tidak ada apa pun yang menunjukkan kenapa.'
    );
  }
}

// ---- Boleh kosong, dan kosong berarti null ----
const relMU = 'js/modules/master-user/master-user.page.js';
const isiMU = baca(relMU);
if (isiMU) {
  const kode = tanpaKomentar(isiMU);
  if (/<input name="nickname"[^>]*\brequired\b/.test(kode)) {
    salah(`${relMU}: isian nama panggilan dibuat WAJIB. Ia harus opsional — yang kosong memakai kata pertama nama lengkap.`);
  }
  if (!/nickname: form\.nickname\.value\.trim\(\) \|\| null/.test(kode)) {
    salah(
      `${relMU}: nama panggilan kosong tidak dinormalkan jadi \`null\`. String kosong tersimpan sebagai nilai yang ADA, ` +
        'dan arti "kosong" jadi tersebar ke sisi baca.'
    );
  }
}

// ---- Label `full_name` tidak boleh mengundang orang memendekkannya ----
const relProfil = 'js/modules/profile/profile.page.js';
const isiProfil = baca(relProfil);
if (isiProfil) {
  const kode = tanpaKomentar(isiProfil);
  if (/name: 'full_name', label: '[^']*Panggilan/.test(kode)) {
    salah(
      `${relProfil}: kolom \`full_name\` kembali diberi label yang menyebut "Panggilan". Itu mengundang orang ` +
        'memendekkan nama resminya sendiri — dan yang rusak adalah rekap presensi, laporan NBM, dan dokumen cetak.'
    );
  }
  if (!/name: 'nickname'/.test(kode)) {
    salah(`${relProfil}: staff tidak bisa mengatur nama panggilannya sendiri.`);
  }
}

// ---- Migrasi ----
const relMig = 'supabase/migrations/0211_nama_panggilan.sql';
const mig = baca(relMig);
if (mig) {
  if (!/add column if not exists nickname text;/.test(mig)) {
    salah(`${relMig}: kolom \`nickname\` tidak ditambahkan sebagai kolom bebas-null.`);
  }
  if (/not null/i.test(mig.replace(/--[^\n]*/g, ''))) {
    salah(`${relMig}: kolom dibuat NOT NULL. Ia harus boleh kosong — kalau tidak, seluruh staff yang ada menolak disimpan.`);
  }
}

console.log(gagal ? `\n❌ audit-nama-tampil: ${gagal} masalah` : '\n✅ audit-nama-tampil: bersih');
process.exit(gagal ? 1 : 0);
