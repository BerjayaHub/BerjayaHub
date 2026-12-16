/**
 * SABOTASE: beranda Staff App (gradasi, kartu Presensi, "Sering dipakai")
 * dan tombol Tutorial melayang.
 *
 * Tidak satu pun kerusakan di bawah ini menimbulkan galat, dan tiga di
 * antaranya benar-benar lolos ke perangkat sebelum audit untuk mereka ada:
 * gradasi yang terlalu pucat sehingga tidak terbaca sebagai gradasi, lencana
 * yang tergambar dua kali, dan tombol melayang yang menutupi satu pintasan.
 *
 * Semuanya punya sifat yang sama: di layar pengembang semuanya tampak wajar,
 * dan yang membongkarnya adalah tangkapan layar HP orang lain.
 *
 * Jalankan: node tools/sabotase-beranda-staff.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);


const STAFF = 'js/main-staff.js';
const SERING = 'js/core/modul-sering.js';
const INGATAN = 'js/core/ingatan-modul.js';
const TUTORIAL = 'js/core/tutorial-button.js';
const ATT = 'js/modules/attendance/attendance.page.js';
const CSS = 'css/styles.css';

const asli = new Map();
for (const rel of [STAFF, SERING, INGATAN, TUTORIAL, ATT, CSS]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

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

const AUDIT = 'tools/audit-beranda-staff.cjs';
const TES = 'tools/test-modul-sering.mjs';

console.log('\n== GRADASI YANG TIDAK TERLIHAT SEBAGAI GRADASI ==');

sabotase(
  'pita gradasi dikembalikan ke semburat pucat — di layar sungguhan terbaca sebagai "tidak ada gradasi"',
  CSS,
  '      var(--color-primary) 0%,\n      color-mix(in srgb, var(--color-primary) 80%, var(--color-bg)) 40%,',
  '      color-mix(in srgb, var(--color-primary) 11%, var(--color-bg)) 0%,\n      color-mix(in srgb, var(--color-primary) 4%, var(--color-bg)) 40%,',
  AUDIT
);

sabotase(
  'pita tidak lagi habis jadi warna latar — batasnya muncul sebagai garis tegas di tengah daftar modul',
  CSS,
  '      var(--color-bg) 100%\n    );',
  '      color-mix(in srgb, var(--color-primary) 12%, var(--color-bg)) 100%\n    );',
  AUDIT
);

sabotase(
  'tinggi pita dilepas — gradasinya merentang sepanjang halaman, dan tabel pun ikut berwarna',
  CSS,
  '  background-size: 100% 260px;',
  '  background-size: auto;',
  AUDIT
);

console.log('\n== TEKS DI ATAS PITA GELAP ==');

sabotase(
  'sapaan tidak lagi diputihkan — teks gelap di atas warna BU yang gelap hilang sama sekali',
  CSS,
  '.staff-main .staff-greeting h1 { color: #fff; }',
  '/* (dicabut) */',
  AUDIT
);

sabotase(
  'peringatan "outlet belum dipilih" kehilangan gaya latar gelap — merah tua di atas ungu tua tidak terbaca',
  CSS,
  '.staff-main .staff-greeting .error-text {',
  '.staff-main .staff-greeting .error-text-nonaktif {',
  AUDIT
);

console.log('\n== KARTU PRESENSI ==');

sabotase(
  'kartu Presensi dibuat gelap lagi — lebur dengan pitanya sendiri dan membuang warna keadaan presensi',
  CSS,
  '  border: 1px solid rgba(255, 255, 255, 0.6);\n  background: var(--color-surface);',
  '  border: 1px solid rgba(255, 255, 255, 0.6);\n  background: var(--color-primary);',
  AUDIT
);

sabotase(
  'panel ungu milik layar modul kembali di dalam kartu Beranda — kotak di dalam kotak, jamnya makin sulit dibaca',
  CSS,
  '.att-utama .att-hero {\n  background: none;',
  '.att-utama .att-hero {\n  background: linear-gradient(135deg, #6d28d9 0%, #a855f7 100%);',
  AUDIT
);

sabotase(
  'baris aksi kosong tidak lagi disembunyikan — sisa jaraknya terbaca sebagai tombol yang gagal digambar',
  CSS,
  '.att-utama .att-aksi-row:empty { display: none; }',
  '/* (dicabut) */',
  AUDIT
);

console.log('\n== KARTU PRESENSI: SATU ALUR, BUKAN DUA ==');

sabotase(
  'kartu kembali jadi <button> — tombol di dalam tombol dibuang peramban tanpa memberi tahu siapa pun',
  STAFF,
  '`<section class="att-utama" id="att-mini" aria-label="Presensi hari ini">',
  '`<button class="att-mini" id="att-mini" aria-label="Presensi hari ini">',
  AUDIT
);

sabotase(
  'aksiAwal tidak lagi diteruskan ke modul — tombol Beranda cuma membuka layar, satu ketukan tambahan kembali',
  STAFF,
  "      openModule('attendance', context, modules, moduleCtx, { aksiAwal });",
  "      openModule('attendance', context, modules, moduleCtx);",
  AUDIT
);

sabotase(
  'tombol riwayat dicabut — satu-satunya jalan ke riwayat & pengingat saat status tidak terbaca ikut hilang',
  STAFF,
  "    document.getElementById('att-riwayat')?.addEventListener('click', () => bukaPresensi());",
  '    // (dicabut)',
  AUDIT
);

sabotase(
  'aksi ditebak saat status GAGAL dibaca — orang yang sedang bekerja disodori "Absen Masuk"',
  STAFF,
  "        const body = document.getElementById('att-mini-body');\n        if (body) body.textContent = 'Status presensi belum terbaca",
  "        gambarAksi('belum');\n        const body = document.getElementById('att-mini-body');\n        if (body) body.textContent = 'Status presensi belum terbaca",
  AUDIT
);

sabotase(
  'aksi awal menekan paksa tombol nonaktif — melewati syarat yang justru menonaktifkannya',
  ATT,
  '  if (!tombol || tombol.disabled) return;',
  '  if (!tombol) return;',
  AUDIT
);

sabotase(
  'penjaga sekali-jalan dicabut — kamera selfie terbuka lagi tiap kali sinyal GPS bergeser',
  ATT,
  "    if (ready && ctx.aksiAwal === 'masuk' && !aksiAwalDipakai) {",
  "    if (ready && ctx.aksiAwal === 'masuk') {",
  AUDIT
);

sabotase(
  'aksi awal berhenti menekan tombol aslinya — artinya ada alur presensi kedua di suatu tempat',
  ATT,
  '  tombol.click();',
  '  // (dicabut)',
  AUDIT
);

console.log('\n== TOMBOL TUTORIAL MELAYANG ==');

sabotase(
  'tombol Tutorial turun menimpa bilah bawah — satu pintasan tertutup, tanpa galat dan tanpa tanda apa pun',
  TUTORIAL,
  '    @media (max-width:768px){',
  '    @media (max-width:0px){',
  AUDIT
);

sabotase(
  'tinggi bilah diketik sebagai angka tetap — tertinggal pada hari bilahnya berubah tinggi',
  TUTORIAL,
  'bottom:calc(var(--footer-mobile-h,56px) + env(safe-area-inset-bottom,0px) + 14px);',
  'bottom:70px;',
  AUDIT
);

console.log('\n== "SERING DIPAKAI": MENAHAN DIRI ==');

sabotase(
  'syarat "cukup bukti" dicabut — judul muncul setelah satu ketukan, berisi modul yang kebetulan dibuka',
  SERING,
  '  if (layak.length < MIN_SERING) {',
  '  if (false) {',
  AUDIT
);

sabotase(
  'ambang pemakaian diturunkan ke satu — sekali mencoba sudah dianggap kebiasaan',
  SERING,
  'export const AMBANG_PEMAKAIAN = 3;',
  'export const AMBANG_PEMAKAIAN = 1;',
  TES
);

sabotase(
  'satu modul sendirian sudah dianggap kelompok — satu kartu di bawah judul terlihat seperti salah tata letak',
  SERING,
  'export const MIN_SERING = 2;',
  'export const MIN_SERING = 1;',
  TES
);

sabotase(
  'ambang dibaca sebagai "lebih dari", bukan "minimal" — modul tepat di ambang tidak pernah masuk',
  SERING,
  '    .filter((x) => x.n >= ambang)',
  '    .filter((x) => x.n > ambang)',
  TES
);

sabotase(
  'pemecah seri dicabut — kartu berskor sama bertukar tempat tiap kali beranda dibuka',
  SERING,
  '    .sort((a, b) => b.n - a.n || a.urutanAsli - b.urutanAsli)',
  '    .sort((a, b) => b.n - a.n)',
  AUDIT
);

sabotase(
  'batas isi kelompok dilepas — "Sering dipakai" jadi daftar panjang yang harus dipindai juga',
  SERING,
  '    .slice(0, maks);',
  '    .slice(0);',
  TES
);

sabotase(
  'modul yang sudah masuk kelompok tidak dikeluarkan dari Lainnya — kartunya muncul dua kali',
  SERING,
  '    lainnya: semua.filter((mod) => !kodeSering.has(mod?.code)),',
  '    lainnya: semua,',
  TES
);

sabotase(
  'nilai rusak merambat jadi NaN — modulnya tidak pernah lolos ambang, selamanya, tanpa satu pun tanda',
  SERING,
  '    return Number.isFinite(v) && v > 0 ? v : 0;',
  '    return v;',
  AUDIT
);

sabotase(
  'catatPemakaian mengubah objek masukan di tempat — tampilan bisa bergeser di tengah penggambaran',
  SERING,
  '  const dasar = { ...(hitungan ?? {}) };',
  '  const dasar = hitungan ?? {};',
  TES
);

console.log('\n== INGATAN PEMAKAIAN ==');

sabotase(
  'kunci penyimpanan tidak lagi per orang — kebiasaan kasir pagi menyusun beranda staff sore',
  INGATAN,
  "const kunci = (userId) => `${PREFIKS}${userId || 'anon'}`;",
  'const kunci = () => PREFIKS;',
  AUDIT
);

sabotase(
  'bentuk data tersimpan tidak diperiksa terhadap array — hitungannya diam-diam selalu nol',
  INGATAN,
  "    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};",
  "    return data && typeof data === 'object' ? data : {};",
  AUDIT
);

console.log('\n== PENYAMBUNGAN DI BERANDA ==');

sabotase(
  'judul kelompok digambar tanpa memeriksa berkelompok — seluruh gunanya "menahan diri" hilang',
  STAFF,
  '      berkelompok\n        ? `<h2 class="grid-judul">Sering dipakai</h2>',
  '      true\n        ? `<h2 class="grid-judul">Sering dipakai</h2>',
  AUDIT
);

sabotase(
  'pemakaian dicatat SESUDAH modul dibuka — berjalan di layar yang sudah bukan beranda lagi',
  STAFF,
  '      catatModulDibuka(context.profile.id, card.dataset.module);\n      openModule(card.dataset.module, context, modules, moduleCtx);',
  '      openModule(card.dataset.module, context, modules, moduleCtx);\n      catatModulDibuka(context.profile.id, card.dataset.module);',
  AUDIT
);

sabotase(
  'hitungan dibaca tanpa identitas pemakainya — semua staff di HP itu berbagi satu susunan beranda',
  STAFF,
  'bagiModul(gridModules, bacaPemakaian(context.profile.id))',
  'bagiModul(gridModules, bacaPemakaian())',
  AUDIT
);

console.log(
  gagal ? `\n❌ sabotase-beranda-staff: ${gagal} lolos` : '\n✅ sabotase-beranda-staff: semua tertangkap'
);
process.exit(gagal ? 1 : 0);
