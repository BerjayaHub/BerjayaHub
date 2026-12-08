/**
 * AUDIT: opname PARSIAL (0200).
 *
 * ============ DUA PERNYATAAN YANG BERBEDA, DAN KEDUANYA SAH ============
 *
 *   "apakah tidak bisa melakukan opname parsial … buatkan tombol tersendiri di
 *    pop up tutup opname ini, agar hanya menyesuaikan jumlah yang
 *    dihitung/diinput saja"
 *
 *   menyeluruh : "beginilah seluruh isi gudang outlet ini pada tanggal itu"
 *   parsial    : "bahan-bahan ini salah, sisanya tidak saya periksa"
 *
 * Yang dijaga di sini BUKAN "ada tombolnya". Yang dijaga adalah hal-hal yang
 * kalau hilang membuat salah satu pernyataan itu berbohong:
 *
 *   1. Parsial benar-benar MELEWATI tahap penolan — bukan menolkan lalu
 *      mengembalikannya.
 *   2. Cakupannya DISIMPAN di barisnya, bukan disimpulkan dari ada-tidaknya
 *      baris `otomatis`.
 *   3. Bawaannya tetap menyeluruh — PWA lama tidak berubah artinya.
 *   4. Dialognya menyebut akibat TIAP tombol, dengan angkanya.
 *   5. Riwayat menandai sesi parsial, supaya yang membacanya berbulan-bulan
 *      kemudian tidak salah membacanya.
 *   6. Layar staff tidak lagi menjanjikan sesuatu yang tidak selalu terjadi.
 */
const fs = require('fs');
const path = require('path');
const { tanpaKomentar, periksaKewarasan } = require('./lib/tanpa-komentar.cjs');

const AKAR = path.dirname(__dirname);
let gagal = 0;
const salah = (pesan) => {
  gagal++;
  console.error(`❌ ${pesan}`);
};

const baca = (rel) => {
  const p = path.join(AKAR, rel);
  if (!fs.existsSync(p)) {
    salah(`${rel} tidak ada — audit ini kehilangan sasarannya.`);
    return null;
  }
  return fs.readFileSync(p, 'utf8');
};

const bersih = (isi, rel, penanda) => {
  const kode = tanpaKomentar(isi);
  const pesan = periksaKewarasan(isi, kode, penanda);
  if (pesan) salah(`${rel}: ${pesan}`);
  return kode;
};

const tanpaKomentarSql = (sql) =>
  sql
    .split('\n')
    .map((b) => (b.trim().startsWith('--') ? '' : b))
    .join('\n');

// ---------------------------------------------------------------
// 1–3. Migration.
// ---------------------------------------------------------------
const mig = baca('supabase/migrations/0200_opname_parsial.sql');
if (mig) {
  const sql = tanpaKomentarSql(mig);

  // (2) CAKUPAN DISIMPAN. Lihat kepala berkas: sesi menyeluruh yang kebetulan
  // seluruh bahannya terhitung tidak meninggalkan satu pun baris `otomatis`,
  // jadi menyimpulkan cakupan dari jejak penolan akan membacanya sebagai
  // parsial — padahal ia pernyataan menyeluruh yang sah.
  if (!/alter table stock_counts add column if not exists cakupan/.test(sql)) {
    salah('0200: kolom `stock_counts.cakupan` tidak dibuat — dua sesi yang artinya berlawanan akan terlihat sama persis di riwayat.');
  }
  if (!/check \(cakupan in \('menyeluruh', 'parsial'\)\)/.test(sql)) {
    salah('0200: nilai `cakupan` tidak dibatasi — satu salah ketik di jalur mana pun menghasilkan sesi yang artinya tidak diketahui siapa pun.');
  }
  if (!/set status = 'closed'[\s\S]{0,120}cakupan = v_cakupan/.test(sql)) {
    salah('0200: cakupannya tidak ikut disimpan saat sesi ditutup — kolomnya ada tapi selalu berisi bawaan.');
  }

  // (3) BAWAANNYA MENYELURUH. PWA lama memanggil tanpa `p_cakupan`; kalau
  // bawaannya parsial, opname bulanan berhenti menolkan tanpa ada yang
  // memintanya, dan gudang yang sudah kosong terlihat penuh berbulan-bulan.
  if (!/p_cakupan text default 'menyeluruh'/.test(sql)) {
    salah("0200: bawaan `p_cakupan` bukan 'menyeluruh' — PWA lama yang memanggil tanpa argumen akan berubah artinya diam-diam.");
  }
  // Tanda tangan lama harus DI-DROP: dua fungsi bernama sama dengan jumlah
  // argumen berbeda membuat PostgREST menebak, dan yang lama akan tetap
  // dipanggil tanpa pernah mencatat cakupannya.
  if (!/drop function if exists tutup_opname\(uuid\);/.test(sql)) {
    salah('0200: `tutup_opname(uuid)` lama tidak di-drop — ia akan hidup berdampingan dan menutup sesi tanpa mencatat cakupan.');
  }

  // (1) PARSIAL MELEWATI TAHAP 2, bukan membatalkannya sesudah terjadi.
  if (!/if v_cakupan = 'menyeluruh' then/.test(sql)) {
    salah('0200: tahap penolan tidak dibungkus syarat cakupan — parsial akan tetap menolkan semuanya.');
  }
  // Tahap 1 harus SAMA untuk keduanya: "parsial" tidak melakukan sesuatu yang
  // berbeda, ia hanya berhenti lebih awal. Kalau penyesuaiannya ikut
  // bercabang, dua jalur yang harus identik mulai bisa berbeda diam-diam.
  const iTahap1 = sql.indexOf('for r in select product_id, counted_qty, system_qty');
  const iCabang = sql.indexOf("if v_cakupan = 'menyeluruh' then");
  if (iTahap1 < 0 || iCabang < 0 || iTahap1 > iCabang) {
    salah('0200: penyesuaian dari hitungan tidak lagi berjalan sebelum percabangan cakupan — parsial dan menyeluruh bisa menghasilkan penyesuaian yang berbeda.');
  }
  if (!/Cakupan opname "%" tidak dikenal/.test(sql)) {
    salah('0200: cakupan yang tidak dikenal tidak ditolak — satu salah ketik menutup sesi dengan arti yang tidak ditentukan.');
  }

  // Pratinjau memberi angka untuk KEDUA tombol. Satu angka saja membuat salah
  // satu pilihan diambil tanpa tahu akibatnya.
  if (!/'berselisih', coalesce\(v_berselisih, 0\)/.test(sql)) {
    salah('0200: pratinjau tidak menyebut berapa bahan yang akan bergerak kalau parsial — tombol parsial jadi pilihan tanpa angka.');
  }
  if (!/counted_qty - system_qty <> 0/.test(sql)) {
    salah('0200: "berselisih" dihitung dari jumlah baris yang dihitung, bukan dari yang benar-benar berselisih — tombolnya menjanjikan lebih daripada yang akan terjadi.');
  }
  if (!/'akan_dinolkan'/.test(sql)) {
    salah('0200: pratinjau berhenti menyebut berapa yang akan dinolkan — akibat terbesar dari tombol menyeluruh hilang dari layar.');
  }
}

// ---------------------------------------------------------------
// Layanan.
// ---------------------------------------------------------------
const svc = baca('js/modules/inventory/opname.service.js');
if (svc) {
  const kode = bersih(svc, 'opname.service.js', ['export async function tutupOpname']);
  if (!/tutupOpname\(countId, cakupan = 'menyeluruh'\)/.test(kode)) {
    salah("opname.service.js: `tutupOpname` tidak menerima cakupan, atau bawaannya bukan 'menyeluruh'.");
  }
  if (!/p_cakupan: cakupan/.test(kode)) {
    salah('opname.service.js: cakupannya tidak diteruskan ke RPC — tombol parsial akan menutup menyeluruh, tanpa satu pun galat.');
  }
  if (!/\bcakupan\b/.test(kode.slice(kode.indexOf('riwayatOpname')))) {
    salah('opname.service.js `riwayatOpname`: kolom `cakupan` tidak diambil — riwayat tidak bisa membedakan dua sesi yang artinya berlawanan.');
  }
}

// ---------------------------------------------------------------
// 4–5. Layar admin.
// ---------------------------------------------------------------
const adm = baca('js/modules/inventory/opname.admin.js');
if (adm) {
  const kode = bersih(adm, 'opname.admin.js', ['aksiKedua']);

  // (4) DUA TOMBOL, dan masing-masing menyebut akibatnya.
  if (!/aksiKedua: \{ teks: 'Parsial/.test(kode)) {
    salah('opname.admin.js: tombol Parsial tidak ada di dialog tutup — satu-satunya jalan keluar kembali jadi membatalkan sesi, yang membuang koreksi yang benar.');
  }
  if (!/tutupOpname\(btn\.dataset\.id, cakupan\)/.test(kode)) {
    salah('opname.admin.js: pilihan tombolnya tidak diteruskan — kedua tombol menghasilkan hal yang sama.');
  }
  if (!/pilihan === 'parsial' \? 'parsial' : 'menyeluruh'/.test(kode)) {
    salah('opname.admin.js: hasil dialog tidak dipetakan ke cakupan secara eksplisit. Batal (false) dan parsial harus dibedakan dengan jelas.');
  }
  // Istilah "parsial" dan "menyeluruh" artinya baru jelas SESUDAH salah
  // satunya terlanjur ditekan. Akibat tiap tombol harus tertulis di dialog,
  // dengan angkanya.
  for (const [pola, apa] of [
    [/<strong>Parsial<\/strong>/, 'penjelasan tombol Parsial'],
    [/<strong>Menyeluruh<\/strong>/, 'penjelasan tombol Menyeluruh'],
    [/tidak disentuh/, 'bahwa bahan lain tidak disentuh pada parsial'],
    [/pra\.akan_dinolkan/, 'angka bahan yang akan dinolkan']
  ]) {
    if (!pola.test(kode)) salah(`opname.admin.js: dialog tidak memuat ${apa}.`);
  }
  // Toastnya membedakan keduanya: dua penutupan yang berbeda arti tidak boleh
  // memberi kabar yang sama persis.
  if (!/ditutup PARSIAL/.test(kode)) {
    salah('opname.admin.js: kabar sesudah menutup tidak membedakan parsial dari menyeluruh.');
  }

  // (5) RIWAYAT MENANDAI SESI PARSIAL — dan hanya yang parsial.
  if (!/d\.cakupan === 'parsial'/.test(kode)) {
    salah('opname.admin.js: sesi parsial tidak ditandai di daftar riwayat. Orang yang menelusuri susut enam bulan kemudian akan membacanya sebagai opname menyeluruh.');
  }
}

// ---------------------------------------------------------------
// 6. Layar staff.
// ---------------------------------------------------------------
const staf = baca('js/modules/inventory/inventory.page.js');
if (staf) {
  const kode = bersih(staf, 'inventory.page.js', ['dianggap habis (0)']);
  // Kalimat lama ("Opname ini menyeluruh: … akan dianggap habis") kini tidak
  // selalu benar. Kalimat yang kadang benar di layar yang menentukan stok
  // membuat orang berhenti mempercayai keduanya.
  if (/Opname ini <strong>menyeluruh<\/strong>:/.test(kode)) {
    salah('inventory.page.js: layar staff masih menjanjikan bahwa sesi ini PASTI menyeluruh — sejak 0200 itu tergantung tombol mana yang ditekan admin.');
  }
  // Tapi peringatannya TIDAK boleh hilang: staff di depan rak tidak tahu
  // tombol mana yang akan dipakai, jadi sikap yang benar tetap sama.
  if (!/dianggap habis \(0\)/.test(kode)) {
    salah('inventory.page.js: peringatan "yang kosong bisa dianggap habis" hilang dari layar opname staff.');
  }
  if (!/jangan dibiarkan kosong/i.test(kode)) {
    salah('inventory.page.js: layar staff tidak lagi menyuruh mengisi rak yang masih ada isinya.');
  }
}

// ---------------------------------------------------------------
// Dialog bertombol dua.
// ---------------------------------------------------------------
const ui = baca('js/core/ui.js');
if (ui) {
  const kode = bersih(ui, 'ui.js', ['aksiKedua']);
  if (!/data-act="dua"/.test(kode)) {
    salah('ui.js: `confirmDialog` tidak punya tombol kedua — dialog tutup opname tidak bisa menawarkan dua pilihan.');
  }
  // Batal harus tetap `false`, dan tombol kedua TIDAK boleh memulangkan
  // sesuatu yang bisa tertukar dengannya.
  if (!/close\(aksiKedua\?\.nilai \?\? 'kedua'\)/.test(kode)) {
    salah('ui.js: tombol kedua tidak memulangkan nilainya sendiri — pemanggil tidak bisa membedakannya dari tombol utama.');
  }
  if (!/close\(false\)/.test(kode)) {
    salah('ui.js: batal tidak lagi memulangkan false.');
  }
}

if (gagal === 0) {
  console.log(
    'Opname parsial: penolan dilewati (bukan dibatalkan), cakupannya tersimpan di barisnya, bawaannya tetap ' +
      'menyeluruh, dialognya menyebut akibat tiap tombol, dan riwayatnya menandai yang parsial. ✅'
  );
}
process.exit(gagal === 0 ? 0 : 1);
