/**
 * AUDIT: dokumen yang diisi beberapa orang, disimpan dengan cara menimpa.
 *
 * ============ BENTUK BUG YANG DICARI BERKAS INI ============
 *
 *   11:29:40  User A simpan  -> Tomat 300 masuk
 *   11:29:53  User B simpan  -> seluruh isi dihapus, diisi ulang dari layar B
 *                               (Tomat kembali 0)
 *
 * Pekerjaan A lenyap. Tidak ada galat, keduanya melihat "Draft diperbarui",
 * dan satu-satunya yang tahu ada yang hilang adalah A — kalau ia kebetulan
 * membuka draftnya lagi. Dugaan pertama yang wajar ("scope B lebih tinggi")
 * meleset sepenuhnya, dan itu membuatnya lebih lama dicari.
 *
 * Tanda pengenalnya di SQL: fungsi yang menerima daftar `jsonb`, menghapus
 * SELURUH baris anak milik satu dokumen, lalu mengisinya ulang dari daftar
 * itu. Siapa pun yang menyimpan terakhir menang.
 *
 * ============ TIDAK SEMUANYA SALAH ============
 *
 * Mengganti seluruh isi memang benar untuk dokumen yang hanya punya SATU
 * penyunting pada satu waktu, dan untuk impor berkas yang memang harus
 * mengganti isi dokumen per nomor (kalau tidak, impor ulang menggandakan).
 *
 * Jadi audit ini tidak melarang polanya — ia menuntut setiap pemakainya
 * TERDAFTAR DI SINI BESERTA ALASANNYA. Fungsi baru berbentuk sama akan merah
 * sampai seseorang menuliskan kenapa menimpa itu aman untuknya. Itulah
 * gunanya: memaksa pertanyaan "kalau dua orang membukanya sekaligus?"
 * ditanyakan sekali, bukan ditemukan di lapangan.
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

const tanpaKomentarSql = (sql) =>
  sql
    .split('\n')
    .map((b) => (b.trim().startsWith('--') ? '' : b))
    .join('\n');

// ---------------------------------------------------------------
// Yang BOLEH mengganti seluruh isi, beserta alasannya.
//
// Alasannya ditulis, bukan cuma namanya: daftar pengecualian tanpa alasan
// akan tumbuh tiap kali audit ini merah, lalu berhenti menjaga apa pun.
// ---------------------------------------------------------------
const BOLEH_MENIMPA = {
  ubah_draft_kiriman:
    'JALUR LAMA (0132/0157). Dipertahankan hanya untuk tab yang sudah terbuka sebelum 0195; jalur baru `ubah_draft_kiriman_rinci` berbasis selisih.',
  update_stock_order:
    'JALUR LAMA (0111). Dipertahankan untuk tab lama; jalur baru `ubah_draft_order` berbasis selisih sejak 0145.',
  simpan_resep_utuh:
    'Resep disunting satu orang (Admin BU) di satu dialog. Tidak ada jalur kedua yang menulis resep yang sama bersamaan.',
  ubah_nota_terima:
    'Satu nota = satu penginput. `items` boleh `null` (= jangan sentuh), jadi jalur "+ Foto" tidak menimpa barisnya.',
  ubah_transfer_aset:
    'Revisi transfer aset oleh satu admin, pada dokumen yang sudah dikirim. Bukan daftar yang diisi bergantian.',
  simpan_invoice_korporat:
    'Satu invoice korporat diketik satu orang di satu dialog (0185).',
  impor_penjualan_bengkel:
    'IMPOR: mengganti isi per invoice memang maksudnya — tanpa itu, mengimpor berkas yang sama dua kali menggandakan omzet.',
  impor_pembelian_bengkel:
    'IMPOR: mengganti isi per PO memang maksudnya — lihat alasan yang sama pada impor penjualan.',
  simpan_pembelian_manual:
    'Menyunting dokumen pembelian manual mengganti isinya utuh; dokumennya milik satu penginput (0191).'
};

// ---------------------------------------------------------------
// Kumpulkan definisi TERAKHIR tiap fungsi. Migration bersifat tambah-terus,
// jadi versi lama di berkas lama tidak mencerminkan yang berjalan sekarang.
// ---------------------------------------------------------------
const berkas = fs
  .readdirSync(path.join(AKAR, 'supabase/migrations'))
  .filter((f) => f.endsWith('.sql'))
  .sort();

const terakhir = new Map(); // nama -> { berkas, badan, args }
for (const f of berkas) {
  const sql = tanpaKomentarSql(fs.readFileSync(path.join(AKAR, 'supabase/migrations', f), 'utf8'));
  const pola = /create or replace function (\w+)\(([\s\S]*?)\)\s*\n?returns([\s\S]*?)\n\$\$;/g;
  for (const m of sql.matchAll(pola)) {
    terakhir.set(m[1], { berkas: f, args: m[2], badan: m[3] });
  }
}

if (terakhir.size < 50) {
  salah(`hanya ${terakhir.size} fungsi terbaca dari migration — polanya kemungkinan berubah, dan audit ini jadi longgar.`);
}

let ditemukan = 0;
for (const [nama, { berkas: f, args, badan }] of [...terakhir].sort()) {
  if (!/jsonb/.test(args)) continue;

  // Menghapus SELURUH baris anak milik satu dokumen: `where <kolom> = <param>`
  // tanpa penyaring baris tertentu (`product_id = ...` dan sejenisnya).
  const hapusSemua = [...badan.matchAll(/delete from (\w+)\s+where ([\s\S]{0,120}?);/g)].filter(([, , syarat]) => {
    if (/product_id|invoice_no|po_no|= any\(/.test(syarat)) return false;
    return /=\s*(p_\w+|v_\w+)/.test(syarat);
  });
  if (!hapusSemua.length) continue;

  const isiUlang = new Set([...badan.matchAll(/insert into (\w+)/g)].map((m) => m[1]));
  const tabel = hapusSemua.map(([, t]) => t).find((t) => isiUlang.has(t));
  if (!tabel) continue;

  ditemukan += 1;
  if (!BOLEH_MENIMPA[nama]) {
    salah(
      `${f}: \`${nama}\` menghapus seluruh \`${tabel}\` lalu mengisinya ulang dari daftar yang dikirim layar. ` +
        `Kalau dokumen itu bisa diisi dua orang sekaligus, yang menyimpan belakangan menghapus pekerjaan yang pertama — ` +
        `tanpa galat, dan keduanya melihat "tersimpan". Pakai pola selisih (lihat 0145/0184/0195), ` +
        `atau daftarkan di BOLEH_MENIMPA pada audit ini beserta alasan kenapa menimpa aman untuknya.`
    );
  }
}

if (ditemukan < 5) {
  salah(`hanya ${ditemukan} fungsi berpola ganti-seluruh-isi terdeteksi — polanya kemungkinan tidak lagi dikenali.`);
}

// Pengecualian yang sudah tidak menunjuk fungsi mana pun hanya menumpuk.
for (const nama of Object.keys(BOLEH_MENIMPA)) {
  if (!terakhir.has(nama)) {
    salah(`BOLEH_MENIMPA memuat \`${nama}\`, tapi fungsi itu sudah tidak ada — buang dari daftarnya.`);
  }
}

// =====================================================================
// JALUR SELISIHNYA ADA, DAN LAYARNYA MEMAKAINYA
// =====================================================================
//
// Fungsi berbasis selisih yang tidak dipanggil layar mana pun sama saja dengan
// tidak ada — dan jalur lamanya tetap menimpa diam-diam.
for (const [rinci, lama, layar] of [
  ['ubah_draft_kiriman_rinci', 'ubah_draft_kiriman', 'js/modules/dispatch/dispatch.page.js'],
  ['ubah_draft_order', 'update_stock_order', 'js/modules/dispatch/dispatch.page.js']
]) {
  if (!terakhir.has(rinci)) {
    salah(`\`${rinci}\` tidak ada — jalur selisihnya belum dibuat, dan \`${lama}\` masih satu-satunya cara menyimpan.`);
    continue;
  }
  const isi = fs.readFileSync(path.join(AKAR, layar), 'utf8');
  const kode = tanpaKomentar(isi);
  const pesanWaras = periksaKewarasan(isi, kode, ['dispatch']);
  if (pesanWaras) {
    salah(`${layar}: ${pesanWaras}`);
    continue;
  }
  const camel = rinci.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
  if (!new RegExp(`\\b${camel}\\b`).test(kode)) {
    salah(`${layar}: tidak memanggil \`${camel}\` — jalur selisihnya ada di server tapi layarnya masih menimpa.`);
  }
}

// ---- Acuan selisihnya harus isi SAAT PANEL DIBUKA ----
//
// `susunPerubahanKiriman(daftar, daftar)` selalu menghasilkan selisih kosong:
// layarnya berhenti mengirim apa pun, dan setiap penyimpanan menjadi
// "Tidak ada yang berubah" — gagal diam-diam ke arah sebaliknya.
const halaman = 'js/modules/dispatch/dispatch.page.js';
const kodeHalaman = tanpaKomentar(fs.readFileSync(path.join(AKAR, halaman), 'utf8'));
// DIHITUNG, bukan dicari sekali: ada DUA tempat yang menyimpan (Simpan dan
// Kirim), dan satu yang tertinggal cukup untuk menghapus pekerjaan orang lain
// — justru di tombol yang membuat isinya permanen.
const acuanBenar = (kodeHalaman.match(/susunPerubahanKiriman\(isiAwalKiriman, daftar\)/g) ?? []).length;
if (acuanBenar < 2) {
  salah(
    `${halaman}: hanya ${acuanBenar} dari 2 jalur simpan yang menghitung selisih terhadap isi SAAT PANEL DIBUKA — ` +
      `membandingkan layar dengan dirinya sendiri membuat penyimpanan itu tidak mengirim apa pun.`
  );
}
// Catatan: `null` berarti "jangan sentuh". Mengirim isi kotak yang tidak
// diubah akan menimpa catatan yang baru ditulis orang lain — bug yang sama,
// pindah dari baris ke kolom catatan.
if (!/notes: catatanBerubah \? catatanBaru : null/.test(kodeHalaman)) {
  salah(
    `${halaman}: catatan dikirim walau tidak diubah — penyimpanan satu orang akan menimpa catatan yang baru ditulis orang lain.`
  );
}

// ---- Layanan memanggil RPC yang benar ----
const layanan = 'js/modules/dispatch/dispatch.service.js';
const kodeLayanan = tanpaKomentar(fs.readFileSync(path.join(AKAR, layanan), 'utf8'));
const iRinci = kodeLayanan.indexOf('export async function ubahDraftKirimanRinci(');
const badanRinci = iRinci < 0 ? '' : kodeLayanan.slice(iRinci, kodeLayanan.indexOf('\n}', iRinci));
if (!badanRinci) {
  salah(`${layanan}: \`ubahDraftKirimanRinci\` tidak ada.`);
} else if (!/rpc\('ubah_draft_kiriman_rinci'/.test(badanRinci)) {
  salah(
    `${layanan}: \`ubahDraftKirimanRinci\` memanggil RPC yang salah — namanya berjanji selisih, isinya menimpa seluruh draft.`
  );
}

// Layar draft kiriman TIDAK boleh lagi memakai jalur lama.
const halamanKiriman = 'js/modules/dispatch/dispatch.page.js';
const kodeKiriman = tanpaKomentar(fs.readFileSync(path.join(AKAR, halamanKiriman), 'utf8'));
if (/\bubahDraftKiriman\s*\(/.test(kodeKiriman)) {
  salah(
    `${halamanKiriman}: masih memanggil \`ubahDraftKiriman(\` (jalur lama yang mengganti seluruh isi). ` +
      `Satu pemanggilan yang tertinggal cukup untuk menghapus pekerjaan orang lain — dan justru di tombol yang jarang diuji.`
  );
}

// Modul murni selisihnya ada & teruji.
const MURNI = 'js/modules/dispatch/perubahan-draft.js';
const murni = tanpaKomentar(fs.readFileSync(path.join(AKAR, MURNI), 'utf8'));
if (!/export function susunPerubahanKiriman\(/.test(murni)) {
  salah(`${MURNI}: \`susunPerubahanKiriman\` tidak ada — layar kiriman tidak punya cara menghitung selisihnya.`);
}
// Nol adalah JAWABAN di surat jalan (0132). Memakai `petaQty` milik draft
// order akan membuang baris "dikirim 0" ke daftar hapus.
if (/function petaBarisKiriman[\s\S]{0,400}q <= 0\) continue/.test(murni)) {
  salah(`${MURNI}: baris ber-qty nol dibuang pada selisih KIRIMAN — "diminta 10, dikirim 0" akan lenyap dari surat jalan.`);
}
if (!fs.existsSync(path.join(AKAR, 'tools/test-perubahan-draft.mjs'))) {
  salah('tools/test-perubahan-draft.mjs tidak ada — aturan selisihnya tidak pernah dijalankan.');
}
if (!fs.existsSync(path.join(AKAR, 'tools/test-migrasi-0195.mjs'))) {
  salah('tools/test-migrasi-0195.mjs tidak ada.');
}

// =====================================================================
// OPNAME — aman karena tiga hal, dan ketiganya mudah hilang
// =====================================================================
//
// Stock opname memang dirancang untuk diisi beberapa orang sekaligus: satu
// orang di chiller, satu di gudang kering, satu nomor sesi. Yang membuatnya
// aman bukan kebetulan, melainkan tiga penjaga yang masing-masing bisa
// dicabut tanpa memunculkan galat apa pun:
//
//   1. SATU sesi terbuka per outlet (indeks unik parsial). Tanpa ini, dua
//      orang bisa membuka dua sesi dan keduanya ditutup — penyesuaian stoknya
//      diterapkan dua kali.
//   2. Satu baris per (sesi, bahan) + simpan PER BAHAN. Tanpa ini, menyimpan
//      berarti mengirim seluruh daftar, dan penyimpanan orang kedua
//      mengembalikan hitungan orang pertama.
//   3. Layar hanya mengirim yang BENAR-BENAR DIKETIK. Kotak yang terisi dari
//      server tapi tidak disentuh tidak boleh ikut terkirim — kalau ikut, ia
//      menulis ulang angka orang lain dengan angka yang sama… sampai orang
//      lain itu mengubahnya semenit sebelumnya.
const sqlSemua = berkas
  .map((f) => tanpaKomentarSql(fs.readFileSync(path.join(AKAR, 'supabase/migrations', f), 'utf8')))
  .join('\n');

if (!/create unique index if not exists stock_counts_satu_terbuka[\s\S]{0,120}where status = 'open'/.test(sqlSemua)) {
  salah(
    'stock_counts: indeks unik "satu sesi terbuka per outlet" hilang — dua orang bisa membuka dua sesi di outlet yang sama, ' +
      'dan penyesuaian stoknya diterapkan dua kali tanpa satu pun galat.'
  );
}
if (!/create unique index if not exists stock_count_items_uk on stock_count_items\(count_id, product_id\)/.test(sqlSemua)) {
  salah('stock_count_items: kunci unik (count_id, product_id) hilang — satu bahan bisa punya dua baris hitungan di satu sesi.');
}

const fnHitung = terakhir.get('catat_hitungan_opname');
if (!fnHitung) {
  salah('`catat_hitungan_opname` tidak ada.');
} else {
  // Per BAHAN, bukan per daftar: tanda tangannya menerima satu `p_product`.
  if (/jsonb/.test(fnHitung.args)) {
    salah(
      '`catat_hitungan_opname` menerima daftar `jsonb` — simpan per bahan adalah yang membuat dua orang bisa ' +
        'mengisi satu sesi tanpa saling menimpa. Daftar berarti layar mengirim baris yang tidak ia sentuh.'
    );
  }
  if (!/v_status <> 'open'/.test(fnHitung.badan)) {
    salah(
      '`catat_hitungan_opname` tidak menolak sesi yang sudah ditutup — hitungan yang terkirim terlambat akan ' +
        'masuk ke sesi yang penyesuaian stoknya sudah dihitung, dan selisihnya tidak akan pernah diterapkan.'
    );
  }
  // Angka lama disimpan saat satu bahan dihitung ulang. Dua orang yang
  // menghitung bahan yang SAMA memang wajar; yang tidak boleh adalah angka
  // pertamanya lenyap tanpa jejak.
  if (!/sebelumnya \|\| jsonb_build_object/.test(fnHitung.badan)) {
    salah(
      '`catat_hitungan_opname` tidak menyimpan angka sebelumnya — kalau dua orang menghitung bahan yang sama, ' +
        'angka yang pertama hilang tanpa jejak dan tidak ada cara tahu mana yang benar.'
    );
  }
}

// Layar: hanya yang diketik yang dikirim.
const HAL_OPNAME = 'js/modules/inventory/inventory.page.js';
const kodeOpname = tanpaKomentar(fs.readFileSync(path.join(AKAR, HAL_OPNAME), 'utf8'));
if (!/for \(const \[pid, raw\] of draft\.entries\(\)\)[\s\S]{0,200}if \(raw === ''\) continue;/.test(kodeOpname)) {
  salah(
    `${HAL_OPNAME}: hitungan yang dikirim tidak lagi dibatasi pada isian yang DIKETIK di HP ini — ` +
      `kotak yang terisi dari server lalu ikut terkirim akan menulis ulang hitungan orang lain.`
  );
}

console.log('');
if (gagal === 0) {
  console.log(`${ditemukan} fungsi ganti-seluruh-isi diperiksa; semuanya punya alasan tertulis, dan jalur selisihnya dipakai layar. ✅`);
} else {
  console.error(`${gagal} masalah ditemukan.`);
}
process.exit(gagal === 0 ? 0 : 1);
