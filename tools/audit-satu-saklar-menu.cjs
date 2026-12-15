/**
 * AUDIT: satu saklar "menu dijual di outlet mana" (0201).
 *
 * ============ KEBOHONGAN YANG DIPERBAIKI ============
 *
 *   "saat saya koreksi penjualan di tanggal 8, blue magic mojito dianggap
 *    belum di set harganya"
 *
 * Harganya terisi Rp47.000 dan terlihat di layar. Yang mati adalah saklar
 * KEDUA — `outlet_menu_prices.is_available` — yang disaring
 * `harga_outlet_aktif()`, sementara dua layar lain membaca saklar PERTAMA
 * (`menu_outlet_aktif`) dan sama-sama berkata "dijual".
 *
 * Yang dijaga di sini adalah hal-hal yang kalau hilang menghidupkan kembali
 * saklar kedua itu, diam-diam:
 *
 *   1. `harga_outlet_aktif` TIDAK menyaring `is_available` lagi.
 *   2. Pilihan lama dipindahkan (backfill), bukan dibuang.
 *   3. Penulisan dari tombol memakai RPC satu-pasangan, bukan `.update()`
 *      ke kolom lama.
 *   4. Layar Harga per Outlet membaca `menu_outlet_aktif`, bukan kolomnya
 *      sendiri.
 *   5. Pencatatan penjualan TIDAK dikunci oleh saklar itu — kalau dikunci,
 *      kebuntuan yang sama kembali dari arah lain.
 *   6. Dialog koreksi penjualan tidak lagi menyaring menu yang disetop.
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

const DIR_MIG = path.join(AKAR, 'supabase', 'migrations');
const berkasMig = fs.existsSync(DIR_MIG) ? fs.readdirSync(DIR_MIG).filter((f) => f.endsWith('.sql')).sort() : [];

/**
 * Definisi fungsi dari migration TERAKHIR yang menulisnya.
 *
 * Membaca berkas 0096 untuk `harga_outlet_aktif` akan selalu menemukan
 * saringan `is_available` yang justru dibuang 0201 — audit yang berteriak
 * pada kode yang benar, atau diam pada yang salah, tergantung arah
 * pemeriksaannya. Yang menentukan adalah definisi yang berlaku.
 */
const fungsiEfektif = (nama) => {
  for (let i = berkasMig.length - 1; i >= 0; i--) {
    const isi = tanpaKomentarSql(fs.readFileSync(path.join(DIR_MIG, berkasMig[i]), 'utf8'));
    const j = isi.indexOf(`create or replace function ${nama}(`);
    if (j < 0) continue;
    const akhir = isi.indexOf('\n$$;', j);
    return { berkas: `supabase/migrations/${berkasMig[i]}`, isi: isi.slice(j, akhir < 0 ? isi.length : akhir) };
  }
  return { berkas: '(tidak ada)', isi: '' };
};

// ---------------------------------------------------------------
// 1. `harga_outlet_aktif` menjawab SATU pertanyaan saja.
// ---------------------------------------------------------------
const HARGA = fungsiEfektif('harga_outlet_aktif');
if (!HARGA.isi) {
  salah('`harga_outlet_aktif` tidak ditemukan di satu pun migration.');
} else {
  if (/\bis_available\b/.test(HARGA.isi)) {
    salah(
      `${HARGA.berkas}: \`harga_outlet_aktif\` menyaring \`is_available\` lagi. Itu saklar KEDUA untuk "dijual atau ` +
        'tidak", dan ia membuat koreksi penjualan lama ditolak dengan kalimat "harga belum disetting" di layar ' +
        'yang harganya jelas-jelas terisi.'
    );
  }
  // Yang HARUS tetap ada: rentang tanggalnya. Membuang `is_available` tidak
  // boleh ikut melonggarkan tanggal berlaku.
  for (const pola of [/effective_from <= p_tanggal/, /effective_to is null or effective_to >= p_tanggal/]) {
    if (!pola.test(HARGA.isi)) {
      salah(`${HARGA.berkas}: \`harga_outlet_aktif\` kehilangan batas tanggal berlakunya — harga yang belum/ sudah tidak berlaku ikut terpakai.`);
    }
  }
  // `effective_from desc` boleh didahului kunci urut lain — sejak 0204, harga
  // khusus kanal diurutkan di atas harga dasar lewat `(channel_id is null)`.
  // Yang dijaga tetap sama: di antara baris yang memenuhi syarat, yang TERBARU
  // yang menang.
  if (!/order by [^\n]*effective_from desc/.test(HARGA.isi)) {
    salah(`${HARGA.berkas}: \`harga_outlet_aktif\` tidak lagi mengambil yang TERBARU — harga lama bisa menang atas harga yang baru berlaku.`);
  }
}

// ---------------------------------------------------------------
// 2–3. Migration 0201.
// ---------------------------------------------------------------
const mig = baca('supabase/migrations/0201_satu_saklar_menu_dijual.sql');
if (mig) {
  const sql = tanpaKomentarSql(mig);

  // (2) BACKFILL. Tanpa ini, seluruh menu yang hari ini di-"Setop jual"
  // langsung bisa dijual lagi begitu saringannya dibuang — pengaturan yang
  // pernah dibuat orang hilang tanpa satu pun pemberitahuan.
  if (!/insert into menu_outlet_aktif/.test(sql) || !/delete from menu_outlet_aktif/.test(sql)) {
    salah('0201: backfill tidak memindahkan pilihan lama ke `menu_outlet_aktif` — "Setop jual" yang sudah ada akan hilang diam-diam.');
  }
  // Materialisasi outlet lain DULU: tanpa itu, "tidak ada baris" tetap
  // berarti "semua outlet" dan pencabutannya tidak berarti apa-apa (0115).
  const iIsi = sql.indexOf('insert into menu_outlet_aktif');
  const iHapus = sql.indexOf('delete from menu_outlet_aktif');
  if (iIsi >= 0 && iHapus >= 0 && iIsi > iHapus) {
    salah('0201: pencabutan dilakukan sebelum outlet lain ditulis — pada menu yang belum dibatasi, pencabutannya tidak berarti apa-apa.');
  }
  if (!/distinct on \(h\.product_id, h\.outlet_id\)/.test(sql)) {
    salah('0201: backfill tidak membatasi diri ke baris harga TERBARU — baris lama yang pernah disetop lalu digantikan akan ikut menyetop menu yang sekarang dijual.');
  }
  // Kalimat LOOP-nya, bukan sekadar ada `raise notice '0201:` di berkas:
  // notice "tidak ada yang perlu dipindahkan" di cabang sebelahnya akan
  // meluluskan backfill yang sudah berhenti melaporkan hasilnya.
  if (!/raise notice '0201: % pasangan menu-outlet/.test(sql)) {
    salah('0201: backfill tidak melaporkan berapa yang dipindahkan — yang menjalankannya tidak punya cara tahu ia bekerja.');
  }

  // (3) RPC satu-pasangan, beserta penjagaan 0115.
  if (!/create or replace function setel_jual_menu_outlet/.test(sql)) {
    salah('0201: `setel_jual_menu_outlet` tidak ada — tombol di layar Harga per Outlet harus mengirim daftar lengkap, dan layar itu hanya tahu satu outlet.');
  }
  if (!/cuma dijual di outlet ini/.test(sql)) {
    salah('0201: mencabut outlet TERAKHIR tidak ditolak. "Kosong = semua outlet" (0115), jadi pencabutan terakhir membalik artinya jadi kebalikan persis dari yang dimaksud.');
  }
  // "Jual lagi" pada menu yang belum dibatasi tidak boleh menulis satu baris:
  // itu justru membatasinya ke outlet itu saja.
  if (!/if exists \(select 1 from menu_outlet_aktif m where m\.product_id = p_product\) then/.test(sql)) {
    salah('0201: "Jual lagi" pada menu yang belum dibatasi akan menulis satu baris — dan itu MEMBATASINYA ke outlet itu saja, kebalikan dari maksud tombolnya.');
  }
  if (!/is_bu_admin/.test(sql)) {
    salah('0201: `setel_jual_menu_outlet` tidak menjaga wewenang.');
  }

  // Penerjemah untuk tab lama: tanpa ini tombol Setop jual di PWA yang sudah
  // terbuka berubah jadi no-op yang memberi toast hijau.
  if (!/create trigger trg_terjemahkan_is_available/.test(sql)) {
    salah('0201: penulisan `is_available` dari tab lama tidak diterjemahkan — tombolnya akan terlihat bekerja dan tidak mengubah apa pun.');
  }
  if (!/after update of is_available on outlet_menu_prices/.test(sql)) {
    salah('0201: trigger penerjemah tidak dipasang pada perubahan `is_available`.');
  }
  // Melempar dari trigger akan menggagalkan seluruh penyimpanan harga di tab
  // lama, yang tidak punya tempat menampung pesannya.
  if (/raise exception/.test(sql.slice(sql.indexOf('function terjemahkan_is_available')))) {
    salah('0201: trigger penerjemah melempar exception — tab lama akan gagal menyimpan harga, bukan sekadar gagal menyetop menu.');
  }
}

// ---------------------------------------------------------------
// 5. Pencatatan penjualan TIDAK boleh dikunci saklar ini.
// ---------------------------------------------------------------
for (const nama of ['record_sales', 'catat_penjualan_susulan']) {
  const f = fungsiEfektif(nama);
  if (f.isi && /menu_aktif_outlet|menu_outlet_aktif/.test(f.isi)) {
    salah(
      `${f.berkas}: \`${nama}\` memeriksa "menu dijual di outlet ini". Tabel itu tidak punya tanggal berlaku, jadi ` +
        'menu yang dijual Agustus lalu disetop bulan ini akan membuat KOREKSI penjualan Agustus ditolak — ' +
        'kebuntuan yang sama persis, dari arah lain.'
    );
  }
}

// ---------------------------------------------------------------
// Layanan & layar.
// ---------------------------------------------------------------
const svc = baca('js/modules/menu/harga-outlet.service.js');
if (svc) {
  const kode = bersih(svc, 'harga-outlet.service.js', ['setKetersediaan']);
  if (/update\(\{ is_available/.test(kode)) {
    salah('harga-outlet.service.js: masih menulis `is_available` langsung — saklar keduanya hidup lagi.');
  }
  if (!/rpc\('setel_jual_menu_outlet'/.test(kode)) {
    salah('harga-outlet.service.js: `setKetersediaan` tidak lewat RPC `setel_jual_menu_outlet`.');
  }
}

const adm = baca('js/modules/menu/harga-outlet.admin.js');
if (adm) {
  const kode = bersih(adm, 'harga-outlet.admin.js', ['listMenuOutlet']);
  // (4) Layar membaca saklar yang sama dengan dua layar lainnya.
  if (!/listMenuOutlet\(/.test(kode)) {
    salah('harga-outlet.admin.js: layar ini tidak membaca `menu_outlet_aktif` — ia akan menampilkan keadaan yang berbeda dari tab Menu per Outlet, persis seperti sebelum 0201.');
  }
  if (/h\.is_available/.test(kode)) {
    salah('harga-outlet.admin.js: masih membaca `is_available` untuk memutuskan "dijual atau tidak".');
  }
  if (!/const dijual = \(h\) =>/.test(kode)) {
    salah('harga-outlet.admin.js: tidak ada satu tempat yang memutuskan "dijual di outlet ini" — aturan 0115 akan ditulis ulang di tiap pemakaian.');
  }
  // Aturan 0115 harus diterapkan utuh: tidak dibatasi = dijual di mana pun.
  if (!/!dibatasi\.has\(h\.product_id\) \|\| izin\.has/.test(kode)) {
    salah('harga-outlet.admin.js: aturan "menu tanpa pembatasan dijual di semua outlet" (0115) tidak diterapkan — seluruh menu yang belum pernah diatur akan terlihat tidak dijual.');
  }
  // Kalimat di layar tidak boleh membuat orang menduga harganya hilang —
  // dugaan yang dulu benar, dan yang membuat koreksi penjualan buntu.
  if (!/harganya tetap berlaku untuk koreksi/.test(kode)) {
    salah('harga-outlet.admin.js: penanda "tidak dijual" tidak menjelaskan bahwa harganya TETAP dipakai untuk koreksi — orang akan menduga harganya ikut hilang, seperti dulu.');
  }
}

// ---------------------------------------------------------------
// 6. Dialog koreksi penjualan.
// ---------------------------------------------------------------
const sales = baca('js/modules/sales/sales.admin.page.js');
if (sales) {
  const kode = bersih(sales, 'sales.admin.page.js', ['dialogSusulan']);
  if (/menu = \(semua \?\? \[\]\)\.filter\(\(p\) => !aktif \|\| aktif\.has\(p\.id\)\)/.test(kode)) {
    salah(
      'sales.admin.page.js: dialog koreksi masih MENYARING menu yang disetop. Menu yang dijual Agustus lalu ' +
        'disetop bulan ini akan hilang dari dialog, dan penjualan Agustus yang terlewat jadi tidak bisa dikoreksi.'
    );
  }
  if (!/disetop/.test(kode)) {
    salah('sales.admin.page.js: menu yang disetop tidak ditandai di dialog koreksi — yang memilihnya tidak tahu ia memilih menu yang tidak lagi dijual di sana.');
  }
}

if (gagal === 0) {
  console.log(
    'Satu saklar menu-dijual: harga_outlet_aktif tidak lagi menyaring ketersediaan, pilihan lama dipindahkan, ' +
      'tombolnya menulis tabel yang sama dengan dua layar lain, dan pencatatan penjualan tidak ikut terkunci. ✅'
  );
}
process.exit(gagal === 0 ? 0 : 1);
