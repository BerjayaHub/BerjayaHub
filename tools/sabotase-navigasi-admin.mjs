/**
 * SABOTASE: navigasi Admin Portal (laci HP, pintasan bawah, Cari Cepat).
 *
 * Tidak satu pun kerusakan di bawah ini menimbulkan galat. Laci yang tidak bisa
 * ditutup masih terlihat normal — ia hanya menutupi halaman selamanya. Pintasan
 * yang lolos saringan hak akses masih terlihat normal — ia hanya menolak saat
 * ditekan. Peringkat pencarian yang keliru masih mengembalikan daftar — hanya
 * urutannya yang salah.
 *
 * Kerusakan yang tidak berteriak adalah justru yang paling lama hidup, dan
 * itulah yang diuji di sini: apakah audit & tes kita benar-benar menangkapnya.
 *
 * Jalankan: node tools/sabotase-navigasi-admin.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);


const ADMIN = 'js/main-admin.js';
const PINTASAN = 'js/core/pintasan-admin.js';
const CARI = 'js/modules/cari-cepat/cari-cepat.js';
const CARI_UI = 'js/modules/cari-cepat/cari-cepat.ui.js';
const CSS = 'css/styles.css';

const asli = new Map();
for (const rel of [ADMIN, PINTASAN, CARI, CARI_UI, CSS]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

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

const AUDIT = 'tools/audit-navigasi-admin.cjs';
const TES_CARI = 'tools/test-cari-cepat.mjs';
const TES_PINTASAN = 'tools/test-pintasan-admin.mjs';

console.log('\n== LACI NAVIGASI DI HP: JALAN KELUARNYA ==');

sabotase(
  'ketuk di luar laci tidak lagi menutupnya — laci menutupi halaman sampai modul lain dipilih',
  ADMIN,
  '    if (nav.contains(event.target)) return;\n    if (event.target.closest(\'.nav-toggle\')) return;\n    nav.classList.remove(\'open\');',
  '    if (nav.contains(event.target)) return;\n    if (event.target.closest(\'.nav-toggle\')) return;',
  AUDIT
);

sabotase(
  'penutup "ketuk di luar" lupa mengecualikan tombol ☰ — satu ketukan membuka lalu langsung menutup',
  ADMIN,
  "    if (event.target.closest('.nav-toggle')) return;",
  '    // (dicabut)',
  AUDIT
);

sabotase(
  'tombol ☰ tidak lagi menghentikan perambatan — gejalanya persis sama: laci tidak pernah terbuka',
  ADMIN,
  '    event.stopPropagation();',
  '    // (dicabut)',
  AUDIT
);

sabotase(
  'penutup "ketuk di luar" lupa mengecualikan ketukan DI DALAM laci — memilih BU ikut menutupnya',
  ADMIN,
  '    if (nav.contains(event.target)) return;',
  '    // (dicabut)',
  AUDIT
);

sabotase(
  'pemeriksaan kelas open dicabut — penutupnya ikut berjalan di desktop, tempat lacinya kolom tetap',
  ADMIN,
  "    if (!nav?.classList.contains('open')) return;",
  '    if (!nav) return;',
  AUDIT
);

sabotase(
  'penjaga "dipasang sekali" dicabut — pendengar bertumpuk tiap kali admin berpindah Business Unit',
  ADMIN,
  '  if (penutupLaciTerpasang) return;',
  '  // (dicabut)',
  AUDIT
);

sabotase(
  'Escape tidak lagi menutup laci',
  ADMIN,
  "    if (event.key !== 'Escape') return;\n    document.getElementById('app-nav')?.classList.remove('open');",
  "    if (event.key !== 'Escape') return;",
  AUDIT
);

console.log('\n== OVERLAY LACI: SELECTOR YANG SALAH SASARAN TIDAK BERTERIAK ==');

sabotase(
  'overlay dikembalikan ke ::after milik .app-nav — dipotong habis oleh overflow-y lacinya sendiri',
  CSS,
  '  .app-nav.open ~ .app-body::before {',
  '  .app-nav.open::after {',
  AUDIT
);

sabotase(
  'overlay digantung di .app-content — bukan saudara kandung .app-nav, jadi tidak cocok dengan apa pun',
  CSS,
  '  .app-nav.open ~ .app-body::before {',
  '  .app-nav.open ~ .app-content::before {',
  AUDIT
);

sabotase(
  'pintasan bawah dinaikkan di atas overlay — tombolnya tetap terang padahal ketukannya menutup laci',
  CSS,
  '    z-index: 12;\n    background: var(--color-primary);\n    border-top: 1px solid rgba(255, 255, 255, 0.16);\n    padding-bottom: env(safe-area-inset-bottom, 0px);\n    box-shadow: 0 -2px 12px rgba(0, 0, 0, 0.18);\n  }\n\n  .pintasan-admin a {',
  '    z-index: 40;\n    background: var(--color-primary);\n    border-top: 1px solid rgba(255, 255, 255, 0.16);\n    padding-bottom: env(safe-area-inset-bottom, 0px);\n    box-shadow: 0 -2px 12px rgba(0, 0, 0, 0.18);\n  }\n\n  .pintasan-admin a {',
  AUDIT
);

console.log('\n== PINTASAN BAWAH: HAK AKSES & URUTAN ==');

sabotase(
  'pintasan tidak lagi disaring hak akses — tombolnya tampil lalu menolak, dan itu terbaca sebagai "akun saya rusak"',
  ADMIN,
  '  const pintasan = pintasanAdmin(allMenu);',
  '  const pintasan = URUTAN_PINTASAN;',
  AUDIT
);

sabotase(
  'penyaring beralih dari kode ke nama modul — berhenti bekerja diam-diam pada hari pertama nama modul diganti',
  PINTASAN,
  '  const boleh = new Set((Array.isArray(menu) ? menu : []).map((m) => m?.code));\n  return URUTAN_PINTASAN.filter((p) => boleh.has(p.code));',
  '  const boleh = new Set((Array.isArray(menu) ? menu : []).map((m) => m?.name));\n  return URUTAN_PINTASAN.filter((p) => boleh.has(p.label));',
  TES_PINTASAN
);

sabotase(
  'urutan pintasan ditukar — posisi tombol berubah, dan ibu jari yang sudah hafal menekan modul yang salah',
  PINTASAN,
  "  { code: 'report', label: 'Laporan' },\n  { code: 'attendance', label: 'Presensi' },",
  "  { code: 'attendance', label: 'Presensi' },\n  { code: 'report', label: 'Laporan' },",
  AUDIT
);

sabotase(
  'ambang "minimal dua" dicabut — satu tombol sendirian memakan tinggi layar tanpa memberi pilihan',
  PINTASAN,
  '  return (Array.isArray(pintasan) ? pintasan : []).length >= 2;',
  '  return (Array.isArray(pintasan) ? pintasan : []).length >= 1;',
  TES_PINTASAN
);

sabotase(
  'pintasan kehilangan data-module — penanda modul aktif berhenti berpindah dan butuh jalur klik kedua',
  ADMIN,
  '    ? `<nav class="pintasan-admin" aria-label="Pintasan modul">\n        ${pintasan\n          .map(\n            (p) => `<a href="#" data-module="${p.code}">',
  '    ? `<nav class="pintasan-admin" aria-label="Pintasan modul">\n        ${pintasan\n          .map(\n            (p) => `<a href="#" data-kode="${p.code}">',
  AUDIT
);

sabotase(
  'ruang bawah untuk pintasan dicabut — baris TOTAL laporan berada tepat di belakang bilahnya',
  CSS,
  '  .app-body .app-content {\n    padding-bottom: calc(var(--footer-mobile-h) + env(safe-area-inset-bottom, 0px) + 12px);\n  }',
  '  .app-body .app-content {\n    padding-bottom: 0;\n  }',
  AUDIT
);

console.log('\n== CARI CEPAT: PERINGKAT & LAPISAN ==');

sabotase(
  'pemecah seri eksplisit dicabut — dua modul berskor sama berpindah-pindah posisi antar ketukan',
  CARI,
  '    .sort((a, b) => b.skor - a.skor || a.urutanAsli - b.urutanAsli)',
  '    .sort((a, b) => b.skor - a.skor)',
  AUDIT
);

sabotase(
  'jenjang "awal kata" dihapus — "say" memberi skor sama untuk "Order Sayur" dan "Essay"',
  CARI,
  '  if (kata.some((w) => w.startsWith(k))) return 300 - denda;',
  '  if (kata.some((w) => w.startsWith(k))) return 100 - denda;',
  TES_CARI
);

sabotase(
  'suburutan dinaikkan setara kecocokan sungguhan — singkatan mengalahkan nama yang persis diketik',
  CARI,
  '    return SKOR_MINIMUM;',
  '    return 400;',
  TES_CARI
);

sabotase(
  'denda panjang dibiarkan tanpa batas — nama modul panjang kalah dari kecocokan yang jelas lebih buruk',
  CARI,
  '  const denda = Math.min(40, n.length);',
  '  const denda = n.length;',
  TES_CARI
);

sabotase(
  'kueri kosong mengembalikan daftar kosong — panel yang baru dibuka terbaca sebagai "tidak ada modul"',
  CARI,
  '  if (!k) return semua.slice(0, maks);',
  '  if (!k) return [];',
  AUDIT
);

sabotase(
  'pembungkusan sorotan dicabut — panah bawah di baris terakhir berhenti, tanpa apa pun yang bergerak',
  CARI,
  '  return (((indeksSekarang + langkah) % jumlah) + jumlah) % jumlah;',
  '  return indeksSekarang + langkah;',
  TES_CARI
);

sabotase(
  'daftar kosong menghasilkan NaN sebagai indeks — tidak melempar galat, hanya diam-diam tidak menyorot apa pun',
  CARI,
  '  if (!Number.isFinite(jumlah) || jumlah <= 0) return 0;',
  '  if (false) return 0;',
  TES_CARI
);

sabotase(
  'diakritik tidak lagi dibuang — "Café" tidak ketemu saat diketik "cafe"',
  CARI,
  "    .replace(/[\\u0300-\\u036f]/g, '') // tanda gabung hasil NFD, ditulis sebagai escape agar terlihat",
  '    .replace(/(?:)/g, \'\')',
  TES_CARI
);

sabotase(
  'penjaga "sudah terpasang" dicabut — pendengar keydown bertumpuk tiap kali shell digambar ulang',
  CARI_UI,
  '  if (elLapis()) return; // sudah terpasang',
  '  // (dicabut)',
  AUDIT
);

sabotase(
  'daftar modul disimpan sekali, tidak diminta ulang — berpindah BU menawarkan modul yang tak lagi boleh dibuka',
  CARI_UI,
  '    bukaCariCepat(ambilDaftar?.() ?? []);',
  '    bukaCariCepat(daftarAwal);',
  AUDIT
);

sabotase(
  'penutup lapisan beralih ke "di luar kotak" — seretan memilih teks yang berakhir di luar ikut menutup panel',
  CARI_UI,
  '    if (event.target === lapis) tutupCariCepat();',
  "    if (!event.target.closest('.cc-kotak')) tutupCariCepat();",
  AUDIT
);

sabotase(
  '[hidden] pada lapisan dicabut — display:flex menimpanya, dan panel menutupi halaman sejak dimuat',
  CSS,
  '.cc-lapis[hidden] { display: none; }',
  '/* (dicabut) */',
  AUDIT
);

console.log('\n== TOKEN: NAMA YANG HILANG TIDAK MENGHASILKAN GALAT ==');

sabotase(
  'token --color-text-muted dihapus — teks sekunder kehilangan warna di layar yang jarang dibuka',
  CSS,
  '  --color-text-muted: #475467;',
  '  --color-abu-sekunder: #475467;',
  AUDIT
);

sabotase(
  'cadangan font sistem dicabut — layar kasir bergantung pada CDN font yang bisa diblokir',
  CSS,
  "  --font: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif;",
  "  --font: 'Plus Jakarta Sans';",
  AUDIT
);

console.log(
  gagal ? `\n❌ sabotase-navigasi-admin: ${gagal} lolos` : '\n✅ sabotase-navigasi-admin: semua tertangkap'
);
process.exit(gagal ? 1 : 0);
