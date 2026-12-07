/**
 * AUDIT: satu order BERJALAN per outlet-CK-jenis (0199).
 *
 * ============ KUNCI YANG LEPAS TEPAT SAAT DIPERLUKAN ============
 *
 *   "jika tgl 5 ada order, tgl 6 CK prepare, tgl 7 pengiriman, maka bila di
 *    tanggal 6 masih ada order baru masuk maka prepare nya CK akan kacau"
 *
 * Indeks parsial 0111/0197 hanya mengikat status 'draft'. Begitu outlet
 * menekan Kirim, barisnya keluar dari indeks dan outlet bebas membuat nomor
 * baru — padahal ordernya baru benar-benar selesai saat SURAT JALANNYA
 * DIKIRIM, tiga hari kemudian.
 *
 * Yang dijaga di sini adalah hal-hal yang kalau hilang membuat kuncinya
 * kembali lepas tanpa satu pun galat:
 *
 *   1. Penjagaannya ada di DATABASE, pada INSERT maupun UPDATE status.
 *   2. Batasnya 'draft' + 'open' — bukan 'draft' saja (celah lamanya), bukan
 *      pula sampai barang diterima (outlet terkunci berhari-hari sesudah
 *      barangnya sampai).
 *   3. Order sayur & reguler dihitung terpisah.
 *   4. Membuka draft SENDIRI tidak ikut ditolak.
 *   5. Pesannya menyebut jalan keluarnya.
 *   6. Layar mengunci tombolnya lebih dulu, dan mengatakan kenapa.
 *   7. Migration ini tidak menghapus atau mengubah data yang sudah ada.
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

// ---------------------------------------------------------------
// 1–5. Migration 0199.
// ---------------------------------------------------------------
const mig = baca('supabase/migrations/0199_satu_order_berjalan_per_outlet.sql');
if (mig) {
  // (1) DI DATABASE, DAN PADA KEDUA JALURNYA.
  //
  // INSERT saja tidak cukup: draft yang sudah terlanjur menggantung sebelum
  // migration ini tetap akan mendarat di meja CK sebagai nomor kedua lewat
  // UPDATE draft->open.
  if (!/create or replace function tolak_order_berjalan_ganda/.test(mig)) {
    salah('0199: fungsi penjaganya tidak ada — aturannya cuma hidup di layar, dan layar bisa dilewati PWA lama.');
  }
  const trg = (mig.match(/create trigger[\s\S]{0,300}?;/g) ?? []).find((b) => /tolak_order_berjalan_ganda/.test(b));
  if (!trg) {
    salah('0199: penjaganya tidak dipasang sebagai trigger — fungsi yang tidak pernah dipanggil tidak menjaga apa pun.');
  } else {
    if (!/before insert or update of status on stock_orders/.test(trg)) {
      salah(
        '0199: trigger tidak menjaga KEDUA jalurnya (insert + update of status). Tanpa jalur UPDATE, draft yang ' +
          'sudah menggantung hari ini tetap bisa berangkat jadi nomor kedua.'
      );
    }
  }

  // (2) BATASNYA: draft + open.
  if (!/status in \('draft', 'open'\)/.test(mig)) {
    salah(
      "0199: batas \"order berjalan\" bukan lagi ('draft','open'). Kalau menyempit jadi 'draft' saja, celah 0111 " +
        'terbuka lagi persis seperti semula; kalau melebar sampai sesudah barang diterima, outlet terkunci ' +
        'berhari-hari sesudah barangnya sampai.'
    );
  }

  // (3) PER JENIS. Sayur dibelikan ke supplier, reguler diambil dari stok CK —
  // dua alur yang tidak pernah disiapkan bersamaan oleh orang yang sama.
  if (!/coalesce\(o\.jenis, 'reguler'\) = v_jenis/.test(mig)) {
    salah('0199: kuncinya tidak dibatasi per jenis — order sayur yang berjalan akan ikut menutup order reguler.');
  }
  // Order lama (sebelum 0197) tidak punya nilai `jenis`. Tanpa coalesce,
  // perbandingannya jadi NULL dan seluruh penjagaan diam-diam tidak berlaku
  // untuk mereka — bentuk kegagalan yang paling sulit dilihat.
  if (!/coalesce\(new\.jenis, 'reguler'\)/.test(mig)) {
    salah('0199: `new.jenis` tidak di-coalesce. Order yang lahir sebelum 0197 bernilai NULL, dan perbandingan NULL membuat penjagaannya lewat tanpa suara.');
  }

  // (4) MEMBUKA DRAFT SENDIRI tidak boleh ditolak oleh keberadaan dirinya
  // sendiri — kesalahan urutan yang paling mudah dibuat.
  if (!/o\.id <> new\.id/.test(mig)) {
    salah('0199: trigger tidak mengecualikan barisnya sendiri — setiap order berjalan akan menolak dirinya sendiri di langkah berikutnya.');
  }
  if (!/if tg_op = 'UPDATE' and old\.status = new\.status then/.test(mig)) {
    salah(
      '0199: UPDATE yang TIDAK mengubah status ikut diperiksa. Mengubah catatan atau menyunting isi order yang ' +
        'sedang berjalan akan ditolak oleh keberadaan order itu sendiri — layar edit mati total tanpa ada yang mengerti kenapa.'
    );
  }
  // Urutan di dalam `buat_atau_ambil_draft_order`: cari draft DULU, baru
  // periksa order berjalan. Dibalik, membuka draft sendiri jadi mustahil.
  const iDraft = mig.indexOf("and status = 'draft' and jenis = v_jenis");
  const iBuka = mig.indexOf("and coalesce(jenis, 'reguler') = v_jenis and status = 'open'");
  if (iDraft < 0 || iBuka < 0 || iDraft > iBuka) {
    salah('0199 `buat_atau_ambil_draft_order`: pemeriksaan order berjalan mendahului pencarian draft sendiri — membuka draft yang sudah ada jadi ditolak.');
  }

  // (5) PESANNYA MENUNJUK JALAN KELUAR. Penolakan yang cuma berbunyi "tidak
  // boleh" berakhir jadi telepon ke admin.
  for (const [pola, apa] of [
    [/Tunggu surat jalannya dikirim/, 'kapan kuncinya lepas'],
    [/batalkan order/, 'jalan keluar kalau memang mau disusun ulang'],
    [/SATU order berjalan per CK/, 'aturannya sendiri']
  ]) {
    if (!pola.test(mig)) salah(`0199: pesan penolakannya tidak menyebut ${apa}.`);
  }
  // Nomor order & waktunya ikut: "ada order berjalan" tanpa nomornya memaksa
  // orangnya mencari sendiri di daftar.
  if (!/coalesce\(p_lain\.code, '-'\)/.test(mig) || !/p_lain\.sent_at at time zone 'Asia\/Jakarta'/.test(mig)) {
    salah('0199: pesan penolakannya tidak menyebut nomor order & kapan ia dikirim.');
  }
  // SATU sumber kalimat, dipakai trigger dan pemeriksaan awal. Dua salinan
  // adalah cara paling pasti salah satunya tertinggal saat yang lain
  // diperbaiki — dan yang tertinggal terbaca benar oleh siapa pun yang
  // kebetulan tidak melihat yang satunya.
  if (!/create or replace function pesan_order_berjalan/.test(mig)) {
    salah('0199: kalimat penolakannya tidak lagi punya satu sumber — dua salinan akan berbeda bunyi begitu salah satunya diperbaiki.');
  }
  if ((mig.match(/SATU order berjalan per CK/g) ?? []).length > 1) {
    salah('0199: kalimat penolakannya ditulis lebih dari sekali. Satukan di `pesan_order_berjalan()`.');
  }

  // (7) TIDAK MENYENTUH DATA. Pelanggaran yang sudah terlanjur ada selesai
  // sendiri begitu surat jalannya dikirim; menghapusnya berarti menghilangkan
  // pesanan orang.
  if (/\b(delete from|truncate)\s+stock_orders/i.test(mig)) {
    salah('0199: migration ini menghapus baris `stock_orders`. Order berjalan yang sudah dobel adalah pesanan sungguhan — ia diselesaikan orang, bukan dihapus migration.');
  }
  if (/update stock_orders\s+set status/i.test(mig)) {
    salah('0199: migration ini mengubah status order yang ada. Data produksi tidak dibereskan diam-diam oleh penjagaan baru.');
  }
  // Yang dobel tetap DISEBUTKAN, supaya yang menjalankannya tahu aturannya
  // belum berlaku penuh di beberapa outlet.
  // Yang diperiksa kalimat LOOP-nya, bukan sekadar ada `raise notice '0199:`
  // di berkas: notice "tidak ada yang dobel" di cabang sebelahnya akan
  // meluluskan berkas yang sudah berhenti melaporkan pelanggarannya.
  if (!/raise notice '0199: % order berjalan sekaligus/.test(mig)) {
    salah('0199: pelanggaran yang sudah terlanjur ada tidak dilaporkan saat migration dijalankan — yang menjalankannya tidak akan tahu aturannya belum berlaku penuh.');
  }
  if (!/to_regprocedure\('buat_atau_ambil_draft_order/.test(mig)) {
    salah('0199: penjaga urutan migration hilang — dijalankan sebelum 0197, ia terpasang rapi lalu gagal berminggu-minggu kemudian.');
  }
}

// ---------------------------------------------------------------
// 6. Modul murni keadaan layar.
// ---------------------------------------------------------------
const murni = baca('js/modules/dispatch/draft-outlet.js');
if (murni) {
  const kode = bersih(murni, 'draft-outlet.js', ['export function saringJenis']);
  if (!/export function saringJenis\(/.test(kode)) {
    salah('draft-outlet.js: `saringJenis` tidak diekspor — keadaan sayur & reguler akan dihitung dari satu daftar campuran.');
  }
  // `terkunci` HANYA pada mode menunggu. Draft yang sudah ada bukan
  // penghalang: ia justru tempat yang benar untuk menaruh pesanan berikutnya.
  if (!/mode: 'menunggu', menunggu, terkunci: true/.test(kode)) {
    salah('draft-outlet.js: order yang menunggu tidak lagi mengunci — kembali jadi peringatan yang dilewati.');
  }
  if (!/mode: 'ada-draft', draft: ganda\[0\], menunggu, terkunci: false/.test(kode)) {
    salah('draft-outlet.js: draft yang sudah ada ikut mengunci. Outlet kehilangan satu-satunya cara menambah barang ke order yang sedang disusun bersama.');
  }
  // Order lama tanpa kolom `jenis` harus jatuh ke 'reguler'; kalau tidak,
  // kartu reguler terlihat kosong dan outlet membuat nomor baru di atas order
  // yang masih berjalan.
  if (!/\|\| 'reguler'\) === jenis/.test(kode)) {
    salah("draft-outlet.js: order tanpa kolom `jenis` tidak dianggap reguler — seluruh order yang lahir sebelum 0197 lolos dari kuncinya.");
  }
  if (!/keadaan\?\.terkunci/.test(kode)) {
    salah('draft-outlet.js: label tombolnya tidak membedakan keadaan terkunci. Tombol kelabu tanpa sebab terbaca sebagai aplikasi yang rusak.');
  }
}

// ---------------------------------------------------------------
// Layar.
// ---------------------------------------------------------------
const hal = baca('js/modules/dispatch/dispatch.page.js');
if (hal) {
  const kode = bersih(hal, 'dispatch.page.js', ['keadaanOrder.terkunci']);

  // Kedua tombolnya mati saat terkunci. Penjagaan sebenarnya ada di database;
  // yang di sini supaya penolakannya datang SEBELUM orangnya mengetik seluruh
  // pesanan, bukan sesudah.
  for (const [v, nama] of [['keadaanOrder', 'Order ke CK'], ['keadaanSayur', 'Order Sayur']]) {
    if (!new RegExp(`${v}\\.terkunci \\? ' disabled' : ''`).test(kode)) {
      salah(`dispatch.page.js: tombol "${nama}" tidak dimatikan saat terkunci — orangnya menekan, mengetik, lalu ditolak server di langkah terakhir.`);
    }
  }
  // Draft lama yang berdampingan dengan order berjalan: tombol Kirim ikut mati.
  // Dipakai sebagai SYARAT, bukan sekadar disebut: `terkunciKirim(o)` juga
  // muncul di dalam atribut `title` tombol matinya, dan pola yang longgar
  // akan meluluskan syarat yang sudah diganti `false`.
  if (!/terkunciKirim\(o\)\s*\n\s*\? `<button class="primary" disabled/.test(kode)) {
    salah('dispatch.page.js: tombol "Kirim ke CK" tidak memeriksa order berjalan. Draft yang lahir sebelum 0199 akan ditolak server sesudah konfirmasi ditekan.');
  }
  // Keadaannya dihitung per jenis.
  for (const j of ['reguler', 'sayur']) {
    if (!new RegExp(`saringJenis\\(myOrders, '${j}'\\)`).test(kode)) {
      salah(`dispatch.page.js: keadaan order "${j}" tidak disaring per jenis — kedua kartu akan saling mengaku punya draft yang bukan miliknya.`);
    }
  }
}

if (gagal === 0) {
  console.log(
    'Satu order berjalan per outlet-CK-jenis: dijaga trigger di insert & update, batasnya draft+open, per jenis, ' +
      'draft sendiri tetap bisa dibuka, pesannya menunjuk jalan keluar, dan data lama tidak disentuh. ✅'
  );
}
process.exit(gagal === 0 ? 0 : 1);
