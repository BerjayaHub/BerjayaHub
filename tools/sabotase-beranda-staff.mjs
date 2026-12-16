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
const KARTU = 'js/modules/attendance/kartu-presensi.js';
const RIWAYAT = 'js/modules/attendance/attendance.page.js';
const RENTANG = 'js/modules/attendance/rentang-riwayat.js';
const CSS = 'css/styles.css';

const asli = new Map();
for (const rel of [STAFF, SERING, INGATAN, TUTORIAL, KARTU, RIWAYAT, RENTANG, CSS]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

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
const TES_RENTANG = 'tools/test-rentang-riwayat.mjs';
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
  'panel ungu milik layar modul kembali di dalam kartu Beranda — kotak di dalam kotak, jamnya makin sulit dibaca',
  CSS,
  '#att-kartu .att-hero {\n  background: none;',
  '#att-kartu .att-hero {\n  background: linear-gradient(135deg, #6d28d9 0%, #a855f7 100%);',
  AUDIT
);

sabotase(
  'kartu Presensi kehilangan penonjolannya di Beranda — jadi terlihat seperti kartu modul biasa',
  CSS,
  '#att-kartu .att-card {',
  '#att-kartu-nonaktif .att-card {',
  AUDIT
);

console.log('\n== ABSENSI DI TEMPAT, BUKAN LEWAT PINDAH HALAMAN ==');

sabotase(
  'Beranda kembali membuka modul presensi untuk aksinya — satu ketukan terasa seperti dua lagi',
  STAFF,
  '      renderKartuPresensi(hostKartu, moduleCtx).catch((e) => {',
  "      openModule('attendance', context, modules, moduleCtx); Promise.reject().catch((e) => {",
  AUDIT
);

sabotase(
  'kegagalan kartu presensi ditelan — yang tertinggal ruang kosong, yang terbaca "hari ini tidak perlu absen"',
  STAFF,
  '      renderKartuPresensi(hostKartu, moduleCtx).catch((e) => {',
  '      renderKartuPresensi(hostKartu, moduleCtx).then((e) => {',
  AUDIT
);

sabotase(
  'tombol riwayat dihapus — layar riwayat & pengingat jadi modul mati yang tidak bisa dibuka dari mana pun',
  STAFF,
  '          ? `<button type="button" class="att-riwayat-btn" id="att-riwayat">',
  '          ? `<button type="button" class="att-riwayat-btn" id="att-riwayat-nonaktif">',
  AUDIT
);

sabotase(
  'tombol riwayat kehilangan penangan kliknya — tombol yang terlihat ada tapi tidak menjawab',
  STAFF,
  "      .getElementById('att-riwayat')\n      ?.addEventListener('click', () => openModule('attendance', context, modules, moduleCtx));",
  "      .getElementById('att-riwayat');",
  AUDIT
);

sabotase(
  'tombol riwayat dipindah ke dalam #att-kartu — lenyap setelah clock in pertama, saat kartunya digambar ulang',
  STAFF,
  '        hasAttendance ? \'<section id="att-kartu" aria-label="Presensi hari ini"></section>\' : \'\'\n      }\n      ${',
  '        hasAttendance ? \'<section id="att-kartu" aria-label="Presensi hari ini"><button id="att-riwayat"></button></section>\' : \'\'\n      }\n      ${',
  AUDIT
);

sabotase(
  'aksi absen dititipkan lagi ke modul lewat opsi — satu ketukan terasa seperti dua lagi',
  STAFF,
  "openModule('attendance', context, modules, moduleCtx)",
  "openModule('attendance', context, modules, moduleCtx, { aksiAwal: 'masuk' })",
  AUDIT
);

sabotase(
  'blok sapaan besar kembali di Beranda — nama muncul dua kali, kartu absensi terdorong ke bawah lipatan layar',
  STAFF,
  '    <div class="home-hero">',
  '    <div class="home-hero"><div class="staff-greeting"><h1>Halo</h1></div>',
  AUDIT
);

sabotase(
  'renderKartuPresensi berhenti diekspor — Beranda kehilangan satu-satunya pintu absensinya',
  KARTU,
  'export async function renderKartuPresensi(container, ctx) {',
  'async function renderKartuPresensi(container, ctx) {',
  AUDIT
);

sabotase(
  'judul halaman kembali di dalam kartu — di tengah Beranda terbaca sebagai halaman di dalam halaman',
  KARTU,
  '        <div class="att-card att-done fade-in">',
  '        <h1>Presensi</h1>\n        <div class="att-card att-done fade-in">',
  AUDIT
);

console.log('\n== LAYAR RIWAYAT: TIDAK BOLEH JADI PINTU ABSENSI KEDUA ==');

sabotase(
  'tombol clock in kembali di layar riwayat — dua pintu absensi yang harus dijaga sama selamanya',
  RIWAYAT,
  '    <h2 class="riwayat-judul">Riwayat Presensi</h2>',
  '    <button id="btn-clock-in">Absen Masuk</button>\n    <h2 class="riwayat-judul">Riwayat Presensi</h2>',
  AUDIT
);

sabotase(
  'panel jam besar kembali di layar riwayat — sudah ada di Beranda, di sini hanya memakan ruang',
  RIWAYAT,
  '    <h2 class="riwayat-judul">Riwayat Presensi</h2>',
  '    ${heroHtml({ lokasi: "x" })}\n    <h2 class="riwayat-judul">Riwayat Presensi</h2>',
  AUDIT
);

sabotase(
  'rentang tanggal tidak divalidasi — rentang terbalik dikirim apa adanya dan tabelnya kosong tanpa sebab',
  RIWAYAT,
  '    const periksa = validasiRentang(elDari.value, elSampai.value);',
  '    const periksa = { sah: true, pesan: \'\' };',
  AUDIT
);

sabotase(
  'hasil permintaan lama tidak dibuang — tabel menampilkan rentang yang sudah ditinggalkan, di bawah label yang baru',
  RIWAYAT,
  '      const baris = await getMyAttendanceRange(elDari.value, elSampai.value);\n      if (saya !== permintaanKe) return;',
  '      const baris = await getMyAttendanceRange(elDari.value, elSampai.value);',
  AUDIT
);

sabotase(
  'pintasan tetap tersorot setelah tanggal diketik sendiri — label yang salah pada data yang benar',
  RIWAYAT,
  "      container.querySelectorAll('.riwayat-chip').forEach((c) => c.classList.remove('aktif'));",
  '      // (dicabut)',
  AUDIT
);

console.log('\n== RENTANG RIWAYAT: ANGKA YANG SALAH TETAP TERLIHAT RAPI ==');

sabotase(
  'sesi tanpa clock out dihitung nol — total jam terlihat benar sambil kekurangan satu shift penuh',
  RENTANG,
  '      belumTutup += 1;\n      continue;',
  '      belumTutup += 1;',
  AUDIT
);

sabotase(
  'rentang bawaan mundur 30 hari, bukan 29 — satu hari ekstra yang tidak pernah diminta',
  RENTANG,
  '  d.setUTCDate(d.getUTCDate() - 29); // 29, bukan 30: hari ini ikut dihitung',
  '  d.setUTCDate(d.getUTCDate() - 30);',
  TES_RENTANG
);

sabotase(
  'batas panjang rentang dicabut — permintaannya dipotong diam-diam oleh limit, dan tabelnya berbohong',
  RENTANG,
  '  if (selisihHari(dari, sampai) + 1 > MAKS_HARI) {',
  '  if (false) {',
  TES_RENTANG
);

sabotase(
  'rentang terbalik diterima — tabelnya kosong tanpa satu pun penjelasan',
  RENTANG,
  '  if (dari > sampai) {',
  '  if (false) {',
  TES_RENTANG
);

sabotase(
  'durasi negatif ikut dijumlahkan — satu baris rusak membuat total jamnya mustahil',
  RENTANG,
  '    if (Number.isFinite(ms) && ms > 0) menit += Math.round(ms / 60000);',
  '    menit += Math.round(ms / 60000);',
  TES_RENTANG
);

sabotase(
  '"bulan lalu" dihitung dengan tabel hari — Februari kabisat jadi salah sehari',
  RENTANG,
  '  const akhirBulanLalu = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0));',
  '  const akhirBulanLalu = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 28));',
  TES_RENTANG
);

console.log(
  gagal ? `\n❌ sabotase-beranda-staff: ${gagal} lolos` : '\n✅ sabotase-beranda-staff: semua tertangkap'
);
process.exit(gagal ? 1 : 0);
