/**
 * SABOTASE: bukti transfer & pengakuan DP di reservasi.
 *
 * Dua kerusakan yang tidak berteriak:
 *   - syarat "DP sudah diterima" yang longgar mengirim pengakuan menerima uang
 *     untuk reservasi yang nominalnya diketik tanpa bukti apa pun;
 *   - bukti PDF yang dipaksa masuk <img> jadi kotak rusak, dan admin menagih
 *     ulang bukti yang sudah ada dan sah.
 *
 * Jalankan: node tools/sabotase-bukti-transfer.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);


const MURNI = 'js/modules/reservation/bukti-transfer.js';
const SVC = 'js/modules/reservation/reservation.service.js';
const ADMIN = 'js/modules/reservation/reservation.admin.page.js';
const STAF = 'js/modules/reservation/reservation.page.js';
const DIALOG = 'js/modules/reservation/bukti-dialog.js';

const asli = new Map();
for (const rel of [MURNI, SVC, ADMIN, STAF, DIALOG]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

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

const AUDIT = 'tools/audit-bukti-transfer.cjs';
const TES = 'tools/test-bukti-transfer.mjs';

console.log('\n== PENGAKUAN MENERIMA UANG ==');

sabotase(
  'syarat "bukti harus terlampir" dicabut — nominal yang diketik tanpa berkas dikirim sebagai "DP SUDAH DITERIMA"',
  MURNI,
  "  if (!deposit_proof_path) return '';",
  '  // (dicabut)',
  TES
);

sabotase(
  'DP nol/negatif lolos — reservasi tanpa DP menerima pengakuan penerimaan uang',
  MURNI,
  '  if (!Number.isFinite(n) || n <= 0) return \'\';',
  '  if (false) return \'\';',
  TES
);

sabotase(
  'baris DP dipindah ke bawah syarat & ketentuan — terdorong jauh di bawah lipatan WhatsApp',
  SVC,
  "    barisDpDiterima(r, formatRupiah),\n    'Mohon datang tepat waktu.",
  "    'Mohon datang tepat waktu.",
  AUDIT
);

sabotase(
  'baris DP dicabut seluruhnya — tamu tidak pernah tahu transfernya sudah diterima',
  SVC,
  '    barisDpDiterima(r, formatRupiah),',
  '    // (dicabut)',
  AUDIT
);

console.log('\n== BUKTI PDF ==');

sabotase(
  'cabang PDF dihapus — bukti PDF dirender sebagai <img> dan tampak seperti berkas rusak',
  MURNI,
  "  if (jenisBukti(path) === 'pdf') {",
  '  if (false) {',
  AUDIT
);

sabotase(
  'deteksi PDF jadi "mengandung kata pdf" — berkas bernama bukti-pdf-scan.jpg disalahartikan',
  MURNI,
  "  return /\\.pdf(\\?|#|$)/i.test(String(path ?? '')) ? 'pdf' : 'gambar';",
  "  return String(path ?? '').toLowerCase().includes('pdf') ? 'pdf' : 'gambar';",
  TES
);

sabotase(
  'URL tidak di-escape sebelum masuk atribut img.src',
  MURNI,
  '    `<img src="${esc(url)}" alt="Bukti transfer"',
  '    `<img src="${url}" alt="Bukti transfer"',
  TES
);

// Pemeriksanya `audit-tautan-foto.cjs`, BUKAN audit berkas ini — aturan
// "tautan bertanda tangan tidak boleh dibekukan di href" memang miliknya, dan
// ia berlaku untuk seluruh aplikasi, bukan untuk reservasi saja. Audit itu
// pula yang menangkap versi pertama bukti-transfer.js.
sabotase(
  'tombol diganti <a href> bertanda tangan — tautannya menua selama dialog terbuka, lalu membuka JSON 403',
  MURNI,
  '    `<button type="button" class="tombol-tautan" data-bukti-buka>${teks}</button>`;',
  '    `<a class="tombol-tautan" target="_blank" rel="noopener" href="${esc(url)}">${teks}</a>`;',
  'tools/audit-tautan-foto.cjs'
);

sabotase(
  'tautan tidak dibuat ulang saat diketuk — dipakai yang sudah menua sejak dialognya dibuka',
  DIALOG,
  '          const segar = await getDepositProofUrl(path).catch(() => null);',
  '          const segar = url;',
  AUDIT
);

sabotase(
  'kegagalan membuka bukti ditelan di dialognya — dialog kosong dibaca sebagai "tamu tidak kirim bukti"',
  DIALOG,
  "  if (!url) return toast('Bukti transfer tidak bisa dibuka — berkasnya mungkin sudah terhapus.', 'error');",
  '  // (dicabut)',
  AUDIT
);

console.log('\n== BUKTI HARUS BISA DILIHAT TANPA FORM KOREKSI ==');

sabotase(
  'tombol 📎 di Admin Portal kembali jadi emoji mati — melihat bukti kembali wajib lewat form penyuntingan',
  ADMIN,
  '? ` <button class="rv-bukti" data-id="${r.id}" title="Lihat bukti transfer" style="padding:2px 6px;font-size:0.72rem">📎</button>`',
  "? ' 📎'",
  AUDIT
);

sabotase(
  'penangan klik tombol bukti di Admin Portal dicabut — tombol terlihat ada tapi tidak menjawab',
  ADMIN,
  "  host.querySelectorAll('.rv-bukti').forEach((b) =>",
  "  [].forEach((b) =>",
  AUDIT
);

sabotase(
  'Staff App berhenti memakai dialog bersama — layar itu akan menyimpang sendiri lagi',
  STAF,
  '          await tampilkanBukti(r, formatRupiah(Number(r?.deposit_amount ?? 0)));',
  '          console.log(r);',
  AUDIT
);

sabotase(
  'Admin Portal berhenti memakai dialog bersama',
  ADMIN,
  '        await tampilkanBukti(r, r?.deposit_amount ? formatRupiah(Number(r.deposit_amount)) : \'\');',
  '        console.log(r);',
  AUDIT
);

console.log(
  gagal ? `\n❌ sabotase-bukti-transfer: ${gagal} lolos` : '\n✅ sabotase-bukti-transfer: semua tertangkap'
);
process.exit(gagal ? 1 : 0);
