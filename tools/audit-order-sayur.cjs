/**
 * AUDIT: ORDER SAYUR — jalur supplier yang terpisah dari order CK.
 *
 * ============ PEKERJAAN YANG DIPINDAHKAN, BUKAN TOMBOL BARU ============
 *
 *   "outlet butuh order sayuran, pihak CK menerima order melalui fitur
 *    pengiriman di berjaya hub, sedangkan pembelian sayur ini langsung dikirim
 *    via WA oleh CK ke supplier … ini memakan waktu dan rawan miss, jadi saya
 *    ingin alurnya, outlet paham mana bahan yang diorderkan ke supplier oleh
 *    CK, lalu CK hanya perlu tarik kirim via whatsapp"
 *
 * Yang dipindahkan adalah SATU KEPUTUSAN: "bahan mana yang dibelikan ke
 * supplier". Sebelum ini keputusan itu dibuat ulang setiap hari oleh orang CK,
 * dari satu daftar campuran, dengan ingatan. Sesudah ini ia dinyatakan oleh
 * outlet yang memesannya, sebagai dokumen tersendiri.
 *
 * Karena itu yang dijaga di sini bukan "ada tombolnya", melainkan hal-hal yang
 * kalau hilang membuat pekerjaan itu DIAM-DIAM KEMBALI ke CK:
 *
 *   1. Dokumennya memang TERPISAH, dan dua-duanya boleh berjalan bersamaan —
 *      dijaga indeks unik, bukan kesepakatan.
 *   2. Daftar bahannya DISETEL, tidak di-hardcode di layar. Setelan yang
 *      sebenarnya tidak berlaku adalah bentuk kebohongan yang paling mahal di
 *      repo ini.
 *   3. Pembatasannya ditegakkan di SERVER, bukan cuma dengan menyaring
 *      dropdown.
 *   4. Nomornya membedakan jenisnya (SY- vs OR-).
 *   5. CK bisa membedakan order sayur SEBELUM membukanya.
 *   6. Teks WhatsApp-nya memuat satuan & keterangan per baris — tanpa itu
 *      percakapan WA yang hendak dihapus kembali dengan sendirinya.
 *   7. Panel setelannya di Admin Portal dijaga `sayaAdminBu()`, dan
 *      menyebutkan berapa bahan yang kena.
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
// 1 & 2 & 3 & 4. Migration 0197 — tempat seluruh jaminannya hidup.
// ---------------------------------------------------------------
const mig = baca('supabase/migrations/0197_order_sayur_jalur_supplier.sql');
if (mig) {
  // (1) DUA DRAFT SEKALIGUS, DIJAGA INDEKS — bukan sekadar dibolehkan.
  //
  // Indeks lama (0111) mengikat (outlet, CK) saja; dibiarkan hidup, ia
  // menolak draft sayur selama draft reguler masih ada, dan tombolnya akan
  // berbunyi galat yang tidak bisa ditebak siapa pun.
  if (!/drop index if exists stock_orders_satu_draft\b/.test(mig)) {
    salah('0197: indeks lama `stock_orders_satu_draft` tidak di-drop — draft sayur akan ditolak selama draft reguler masih hidup.');
  }
  const idx = (mig.match(/create unique index[\s\S]{0,400}?;/g) ?? []).find((b) =>
    /stock_orders_satu_draft_per_jenis/.test(b)
  );
  if (!idx) {
    salah('0197: indeks `stock_orders_satu_draft_per_jenis` tidak ada — dua draft SEJENIS jadi mungkin, dan itu dua nomor order untuk satu pesanan.');
  } else {
    for (const kolom of ['from_outlet_id', 'to_outlet_id', 'jenis']) {
      if (!new RegExp(`\\b${kolom}\\b`).test(idx)) {
        salah(`0197: indeks satu-draft-per-jenis tidak menyertakan \`${kolom}\` — jaminannya bocor di sisi itu.`);
      }
    }
    if (!/where status\s*=\s*'draft'/.test(idx)) {
      salah('0197: indeks satu-draft-per-jenis tidak lagi parsial pada status draft — order yang sudah dikirim ikut terhitung dan outlet tidak bisa memesan lagi.');
    }
  }

  // (2) DAFTARNYA DISETEL, DAN ADA TEMPAT MENYIMPANNYA.
  if (!/create table if not exists order_sayur_subkategori/.test(mig)) {
    salah('0197: tabel `order_sayur_subkategori` tidak ada — daftar sub-kategorinya tidak punya tempat, dan satu-satunya jalan yang tersisa adalah hardcode di layar.');
  }
  if (!/create or replace function atur_subkategori_sayur/.test(mig)) {
    salah('0197: `atur_subkategori_sayur` tidak ada — admin tidak punya cara mengubah daftarnya.');
  }
  if (!/create or replace function produk_sayur/.test(mig)) {
    salah('0197: `produk_sayur` tidak ada — layar harus menyaring sendiri, dan saringan di layar berarti daftarnya kembali jadi hardcode.');
  }
  // Wewenangnya: MENGUBAH daftar hanya admin BU. Kalau ini longgar, satu staff
  // bisa memperluas daftarnya lalu memesan apa saja lewat jalur supplier.
  if (!/is_bu_admin/.test(mig)) {
    salah('0197: `is_bu_admin` tidak disebut sama sekali — setelan tingkat BU tanpa penjaga wewenang.');
  }

  // (3) PEMBATASANNYA DI SERVER.
  //
  // Penyaring dropdown menolong orang yang memakainya; ia tidak menjaga
  // datanya. Satu PWA lama, atau satu tab yang terbuka sebelum setelannya
  // berubah, dan bahan non-sayur masuk ke dokumen yang akan diteruskan ke
  // supplier.
  if (!/create or replace function tolak_bahan_bukan_sayur/.test(mig)) {
    salah('0197: trigger penolak bahan non-sayur tidak ada — pembatasannya cuma hiasan di layar.');
  }
  const trg = (mig.match(/create trigger[\s\S]{0,300}?;/g) ?? []).find((b) => /tolak_bahan_bukan_sayur/.test(b));
  if (!trg) {
    salah('0197: fungsi penolaknya ada tapi tidak dipasang sebagai trigger — fungsi yang tidak pernah dipanggil tidak menjaga apa pun.');
  } else if (!/insert or update/i.test(trg)) {
    // UPDATE adalah pintu belakangnya: baris dibuat di order reguler, lalu
    // `order_id`-nya dipindahkan ke order sayur.
    salah('0197: trigger penolak hanya berjalan pada INSERT. Memindahkan baris lewat UPDATE adalah pintu belakang yang terbuka lebar.');
  }

  // (4) NOMORNYA MEMBEDAKAN JENISNYA.
  //
  // Dua dokumen yang berbeda maksudnya dan bernomor sepola adalah cara
  // tercepat keduanya tertukar saat disebut lewat WhatsApp.
  if (!/'SY-'/.test(mig) || !/'OR-'/.test(mig)) {
    salah('0197: nomor dokumennya tidak lagi membedakan jenis (SY-/OR-) — order sayur & reguler akan tertukar saat disebut lewat WhatsApp.');
  }

  // Order sayur TANPA setelan harus ditolak dengan MENUNJUK JALANNYA.
  if (!/belum disetel/.test(mig)) {
    salah('0197: penolakan "belum disetel" hilang — staff mendapat daftar bahan kosong tanpa tahu siapa yang harus menyetelnya.');
  }
  if (!/Admin Portal/.test(mig)) {
    salah('0197: pesan penolakannya tidak menyebut di mana setelannya diatur. Penolakan yang tidak menunjuk jalan berakhir jadi tiket.');
  }
}

// ---------------------------------------------------------------
// 0198 — keterangan per baris, yang membuat teks WA-nya berguna.
// ---------------------------------------------------------------
const mig98 = baca('supabase/migrations/0198_keterangan_per_baris_order.sql');
if (mig98) {
  if (!/alter table stock_order_items add column if not exists keterangan/.test(mig98)) {
    salah('0198: kolom `stock_order_items.keterangan` tidak dibuat — "yang matang" / "pisang kepok" tidak punya tempat, dan percakapan WA yang hendak dihapus kembali.');
  }
  // Kunci yang TIDAK ADA = jangan sentuh. Tanpa cabang ini, PWA lama yang cuma
  // mengubah jumlah akan menghapus kalimat rekannya — lost update yang
  // bentuknya halus, karena jumlahnya tetap benar.
  if (!/if it \? 'keterangan' then/.test(mig98)) {
    salah('0198 `ubah_draft_order`: kunci `keterangan` tidak lagi dibedakan ada/tidak ada — HP yang cuma mengubah jumlah akan menghapus keterangan rekannya.');
  }
  if (!/to_regprocedure\('ubah_draft_order/.test(mig98)) {
    salah('0198: penjaga urutan migration hilang — dijalankan sebelum 0184, ia terpasang rapi lalu gagal berminggu-minggu kemudian.');
  }
}

// ---------------------------------------------------------------
// 6. Teks WhatsApp — satu-satunya hal yang sampai ke supplier.
// ---------------------------------------------------------------
const pesan = baca('js/modules/dispatch/pesan-order-sayur.js');
if (pesan) {
  const kode = bersih(pesan, 'pesan-order-sayur.js', ['export function orderSayurWaText']);
  for (const f of ['barisSayur', 'orderSayurWaText', 'ringkasOrderSayur', 'catatanOrderSayur']) {
    if (!new RegExp(`export function ${f}\\(`).test(kode)) salah(`pesan-order-sayur.js: \`${f}\` tidak diekspor.`);
  }
  // SATUAN WAJIB IKUT. "Tomat 3" bisa tiga buah atau tiga kilo, dan tebakan
  // yang salah baru ketahuan saat barangnya sampai — sudah dibeli, sudah
  // dibayar.
  if (!/satuan \? ` \$\{satuan\}` : ''/.test(kode)) {
    salah('pesan-order-sayur.js: satuan tidak lagi ikut di tiap baris. "Tomat 3" bisa tiga buah atau tiga kilo, dan yang salah tebak baru ketahuan saat barangnya sampai.');
  }
  // KETERANGAN PER BARIS IKUT. Di sayur, justru itu yang menentukan barangnya
  // benar.
  if (!/catatan \? ` \(\$\{catatan\}\)` : ''/.test(kode)) {
    salah('pesan-order-sayur.js: keterangan per baris dibuang dari pesannya — "jangan terlalu matang" tidak sampai, dan percakapan WA-nya kembali.');
  }
  // Baris tanpa jumlah & tanpa satuan HARUS DISEBUT sebelum dikirim.
  if (!/tanpaQty/.test(kode) || !/tanpaSatuan/.test(kode)) {
    salah('pesan-order-sayur.js: baris tanpa jumlah/satuan tidak lagi dihitung — di dalam teksnya ia cuma "-" di antara puluhan baris, dan tidak ada yang melihatnya.');
  }
}

// ---------------------------------------------------------------
// Layanannya.
// ---------------------------------------------------------------
const svc = baca('js/modules/dispatch/dispatch.service.js');
if (svc) {
  const kode = bersih(svc, 'dispatch.service.js', ['listProdukSayur']);
  for (const f of ['listProdukSayur', 'listSubkategoriSayur', 'aturSubkategoriSayur']) {
    if (!new RegExp(`export async function ${f}\\(`).test(kode)) salah(`dispatch.service.js: \`${f}\` tidak diekspor.`);
  }
  // `p_jenis` SELALU dikirim: kunci yang hilang dibuang `argumenRpc`, dan
  // PostgREST lalu memilih fungsi lain atau tidak menemukannya sama sekali.
  if (!/p_jenis: jenis/.test(kode)) {
    salah('dispatch.service.js: `p_jenis` tidak dikirim saat membuat draft — tombol sayur akan membuat order reguler, dan tidak ada apa pun di layar yang menandainya.');
  }
  // `jenis` ikut di kedua daftar: tanpa itu outlet & CK tidak bisa membedakan
  // dokumennya, dan pemilahan kembali ke tangan CK — cuma pindah tempat.
  for (const fn of ['listMyOrders', 'listIncomingOrders']) {
    const i = kode.indexOf(`export async function ${fn}(`);
    const j = kode.indexOf('\nexport ', i + 1);
    const blok = i < 0 ? '' : kode.slice(i, j < 0 ? kode.length : j);
    if (!blok) salah(`dispatch.service.js: \`${fn}\` tidak ada.`);
    else if (!/\bjenis\b/.test(blok)) {
      salah(`dispatch.service.js \`${fn}\`: kolom \`jenis\` tidak diambil — order sayur tidak bisa dibedakan dari order reguler di layar.`);
    }
  }
  // Keterangan baris order diteruskan HANYA kalau pemanggilnya menyertakannya.
  const iOrd = kode.indexOf('export async function ubahDraftOrder(');
  const jOrd = kode.indexOf('\nexport ', iOrd + 1);
  const blokOrd = iOrd < 0 ? '' : kode.slice(iOrd, jOrd < 0 ? kode.length : jOrd);
  if (blokOrd && !/'keterangan' in i \? \{ keterangan: i\.keterangan \} : \{\}/.test(blokOrd)) {
    salah('dispatch.service.js `ubahDraftOrder`: kunci `keterangan` tidak lagi bersyarat. Dikirim selalu = order reguler menimpa kolom yang bukan urusannya; dibuang = kotak di layar sayur terlihat bekerja tapi isinya tidak sampai.');
  }
  // Isi order harus MEMBAWA keterangannya saat dibaca, kalau tidak teks WA-nya
  // kehilangan separuh maksudnya tanpa ada yang tahu.
  const iItem = kode.indexOf('export async function getOrderItems(');
  const jItem = kode.indexOf('\nexport ', iItem + 1);
  const blokItem = iItem < 0 ? '' : kode.slice(iItem, jItem < 0 ? kode.length : jItem);
  if (blokItem && !/\bketerangan\b/.test(blokItem)) {
    salah('dispatch.service.js `getOrderItems`: `keterangan` tidak diambil — teks WhatsApp ke supplier kehilangan kalimat yang menentukan barangnya benar.');
  }
}

// ---------------------------------------------------------------
// 5. Layar staff: tombolnya, daftar bahannya, penandanya.
// ---------------------------------------------------------------
const page = baca('js/modules/dispatch/dispatch.page.js');
if (page) {
  const kode = bersih(page, 'dispatch.page.js', ['#sy-buka-draft']);

  if (!/id="sy-buka-draft"/.test(kode)) {
    salah('dispatch.page.js: tombol Order Sayur tidak ada di tab Order — jalur supplier tidak punya pintu masuk.');
  }
  if (!/jenis: 'sayur'/.test(kode)) {
    salah("dispatch.page.js: draft sayur tidak pernah diminta dengan `jenis: 'sayur'` — tombolnya membuka order reguler.");
  }
  // DRAFT SAYUR DICARI TERSENDIRI. `keadaanOrderKeCk` menganggap draft apa pun
  // sebagai draft reguler, jadi memakainya untuk keduanya membuat kartu
  // reguler mengaku sudah punya draft padahal yang ada cuma draft sayur.
  if (!/o\.jenis === 'sayur'/.test(kode)) {
    salah('dispatch.page.js: keadaan draft sayur tidak dipisahkan dari draft reguler — kartu reguler akan mengaku punya draft yang bukan miliknya.');
  }
  // DAFTAR BAHANNYA DARI SERVER, bukan disaring di layar.
  if (!/listProdukSayur\(/.test(kode)) {
    salah('dispatch.page.js: daftar bahan sayur tidak diambil dari `produk_sayur()` — kalau disaring di layar, setelan Admin BU berhenti berlaku tanpa ada yang tahu.');
  }
  if (/subcategory\s*===\s*'fresh food'/i.test(kode) || /'fresh food'/i.test(kode.replace(/placeholder="[^"]*"/g, ''))) {
    salah('dispatch.page.js: sub-kategori "fresh food" di-hardcode di layar. Admin BU yang menambah sub-kategori lain tidak akan melihat apa pun berubah — setelan yang berpura-pura bekerja.');
  }
  // Kotak keterangan hanya di order sayur.
  if (!/kolomKeterangan: isSayur/.test(kode)) {
    salah('dispatch.page.js: kotak keterangan tidak mengikuti jenis ordernya. Mati di order sayur = kalimatnya hilang dari pesan supplier; hidup di order reguler = kolom yang tidak pernah dibaca siapa pun ikut tertimpa.');
  }
  // Tombol WA ada, dan HANYA pada order sayur.
  if (!/function tombolWaSayur/.test(kode)) {
    salah("dispatch.page.js: `tombolWaSayur` tidak ada — CK tidak punya tombol untuk meneruskan ordernya ke supplier.");
  } else if (!/if \(o\?\.jenis !== 'sayur'\) return '';/.test(kode)) {
    salah('dispatch.page.js: tombol WhatsApp muncul juga di order reguler. Di sana tidak ada supplier yang perlu dikabari, dan tombol yang menghasilkan teks tak berguna membuat yang di order sayur ikut tidak dipercaya.');
  }
  if (!/orderSayurWaText\(/.test(kode)) {
    salah('dispatch.page.js: teks WhatsApp tidak lagi disusun modul `pesan-order-sayur.js` — dua salinan dari satu aturan, dan yang satu akan tertinggal.');
  }
  // Isinya diambil ULANG saat tombolnya ditekan. Daftar yang sedang tergambar
  // bisa sudah tertinggal: rekan di HP lain menambah barang, dan teks yang
  // kurang satu baris sampai ke supplier tanpa ada yang tahu ada yang hilang.
  const iWa = kode.indexOf('async function bukaWaSayur');
  const jWa = kode.indexOf('\n  async function renderOrderTab');
  const blokWa = iWa < 0 ? '' : kode.slice(iWa, jWa < 0 ? kode.length : jWa);
  if (!blokWa) salah('dispatch.page.js: `bukaWaSayur` tidak ada.');
  else if (!/await getOrderItems\(/.test(blokWa)) {
    salah('dispatch.page.js `bukaWaSayur`: isi ordernya tidak diambil ulang dari server — teks yang kurang satu baris akan sampai ke supplier tanpa ada yang tahu ada yang hilang.');
  }
  // ============ PENANDANYA DI KEDUA PERMUKAAN ============
  //
  // Mencari `badge-sayur` sekali saja di seluruh berkas tidak cukup: ada DUA
  // layar yang memerlukannya, dan penanda di salah satunya bisa hilang
  // sementara yang lain menutupinya. Keduanya dijaga karena keduanya menjawab
  // pertanyaan yang berbeda:
  //
  //   daftar "Order Saya" (outlet) -> "yang mana tadi yang kuorderkan ke supplier?"
  //   kartu "Order Masuk" (CK)     -> "ini perlu dibelikan, atau diambil dari stok?"
  //
  // Yang kedua yang paling mahal kalau hilang: CK kembali memilah dengan
  // ingatan, dan itu persis pekerjaan yang hendak dihapus fitur ini.
  const iDaftar = kode.indexOf("<th>No. Order</th>");
  const iCk = kode.indexOf('async function renderIncomingOrders');
  const permukaan = [
    { nama: 'daftar "Order Saya" di outlet', isi: iDaftar >= 0 ? kode.slice(iDaftar, iCk > iDaftar ? iCk : kode.length) : '' },
    { nama: 'kartu "Order Masuk" di CK', isi: iCk >= 0 ? kode.slice(iCk) : '' }
  ];
  for (const s of permukaan) {
    if (!s.isi) {
      salah(`dispatch.page.js: ${s.nama} tidak ditemukan — audit ini kehilangan sasarannya.`);
    } else if (!/badge-sayur/.test(s.isi)) {
      salah(
        `dispatch.page.js: tidak ada penanda jenis di ${s.nama}. CK kembali memilah dengan ingatan — ` +
          'pekerjaan yang hendak dihapus fitur ini, cuma pindah tempat.'
      );
    }
  }
}

// ---------------------------------------------------------------
// Modul murni daftar pilihannya.
// ---------------------------------------------------------------
const pil = baca('js/modules/dispatch/pilihan-subkategori.js');
if (pil) {
  const kode = bersih(pil, 'pilihan-subkategori.js', ['export function susunPilihanSubkategori']);
  for (const f of ['kunciSub', 'susunPilihanSubkategori', 'jumlahBahanTerpilih', 'ringkasPilihan', 'catatanPilihan']) {
    if (!new RegExp(`export function ${f}\\(`).test(kode)) salah(`pilihan-subkategori.js: \`${f}\` tidak diekspor.`);
  }
  // Pilihan tersimpan yang tidak ada lagi di Master Produk TETAP muncul.
  // Membuangnya membuat "buka layar lalu tekan Simpan" menghapusnya
  // diam-diam — dan penyebab paling wajarnya bukan salah ketik, melainkan
  // produknya yang baru dinonaktifkan.
  if (!/adaDiProduk: false/.test(kode)) {
    salah('pilihan-subkategori.js: sub-kategori tersimpan yang hilang dari Master Produk tidak lagi ditampilkan. Membuka layar lalu menekan Simpan akan menghapusnya tanpa ada yang tahu.');
  }
  // Server menyaring `is_active`; menghitung produk nonaktif di sini
  // menjanjikan bahan yang tidak akan pernah muncul di layar staff.
  if (!/is_active !== false/.test(kode)) {
    salah('pilihan-subkategori.js: produk nonaktif ikut dihitung. Angkanya menjanjikan bahan yang tidak akan pernah muncul di Order Sayur staff.');
  }
  if (!/product_type === 'finished'/.test(kode)) {
    salah('pilihan-subkategori.js: produk jadi ikut dihitung — ia tidak pernah bisa diorder ke supplier, dan `produk_sayur()` juga tidak memulangkannya.');
  }
}

// ---------------------------------------------------------------
// 7. Admin Portal: panel setelannya.
// ---------------------------------------------------------------
const adm = baca('js/modules/dispatch/dispatch.admin.page.js');
if (adm) {
  const kode = bersih(adm, 'dispatch.admin.page.js', ['aturSubkategoriSayur']);
  if (!/aturSubkategoriSayur\(/.test(kode) || !/listSubkategoriSayur\(/.test(kode)) {
    salah('dispatch.admin.page.js: panel setelan sub-kategori tidak ada — satu-satunya jalan yang tersisa adalah hardcode, yang persis diminta untuk tidak terjadi.');
  }
  // Penjaganya DIPANGGIL, bukan cuma diimpor.
  if (!/await sayaAdminBu\(/.test(kode)) {
    salah('dispatch.admin.page.js: panel setelan tidak dijaga `sayaAdminBu()`. Admin outlet akan mengetik daftarnya, menekan Simpan, lalu baru di situ tahu ia tidak berhak — tombol yang dipastikan gagal lebih buruk daripada tidak ada tombol.');
  }
  // JUMLAH BAHAN YANG KENA HARUS DISEBUT. Sub-kategori yang meleset tersimpan
  // dengan sukses dan menghasilkan daftar kosong di tangan staff berjam-jam
  // kemudian, tanpa satu pun galat.
  if (!/hasil\?\.produk/.test(kode)) {
    salah('dispatch.admin.page.js: jumlah bahan dari server tidak dipakai sesudah menyimpan. Hitungan layar bisa berbeda dari yang server lihat — dan yang dilihat staff adalah yang kedua.');
  }
  if (!/TIDAK ada bahan yang cocok/.test(kode)) {
    salah('dispatch.admin.page.js: hasil "0 bahan" tidak dinyatakan sebagai masalah — angka nol di antara kalimat biasa terbaca seperti laporan yang wajar.');
  }

  // ============ DIPILIH DARI DAFTAR, TIDAK DIKETIK ============
  //
  // Versi pertama panel ini satu kotak teks berkoma, dan itu menuntut admin
  // mengingat ejaan yang dipakai Master Produk. "freshfood" tersimpan DENGAN
  // SUKSES lalu menghasilkan daftar bahan kosong di tangan staff berjam-jam
  // kemudian — kelas kesalahan yang hilang seluruhnya begitu yang bisa
  // dipilih hanyalah ejaan yang memang ada.
  if (!/susunPilihanSubkategori\(/.test(kode)) {
    salah('dispatch.admin.page.js: daftar pilihan sub-kategori tidak lagi disusun dari Master Produk — kembali ke mengetik berarti kembali ke salah ketik yang tersimpan dengan sukses.');
  }
  if (!/listProducts\(/.test(kode)) {
    salah('dispatch.admin.page.js: master produk tidak dibaca, jadi pilihan sub-kategorinya tidak punya sumber.');
  }
  if (!/type="checkbox"/.test(kode)) {
    salah('dispatch.admin.page.js: pemilihnya bukan daftar ber-centang. Di `<select multiple>`, satu klik biasa di desktop MENGHAPUS seluruh pilihan lain tanpa peringatan.');
  }
  // Lebih dari satu sub-kategori harus tetap bisa — itu permintaannya sendiri.
  // Pola lengkapnya, TANPA apa pun di antaranya: `.slice(0, 1)` yang
  // diselipkan di tengah tetap mencocoki pola yang lebih longgar, dan
  // "pilih beberapa sub-kategori" berhenti bekerja tanpa satu pun galat.
  if (!/pilihan\.filter\(\(p\) => p\.dipilih\)\.map\(\(p\) => p\.nilai\)/.test(kode)) {
    salah('dispatch.admin.page.js: yang disimpan bukan SELURUH pilihan yang tercentang — pemilihan lebih dari satu sub-kategori berhenti bekerja.');
  }
  // Jumlah per baris: "fresh food (24)" vs "fresh food (0)" adalah perbedaan
  // antara setelan yang bekerja dan setelan yang terlihat bekerja.
  if (!/subpick-jumlah/.test(kode)) {
    salah('dispatch.admin.page.js: jumlah bahan tidak disebut di tiap baris pilihan — memilih jadi menebak lagi.');
  }
  // Gagal memuat TIDAK boleh menyisakan tombol Simpan yang hidup: menyimpan di
  // atas daftar yang tidak lengkap MENGHAPUS setelan yang sudah ada.
  //
  // Diperiksa DI DALAM blok `catch`-nya, bukan di seluruh berkas: fungsi yang
  // sama juga dipanggil di jalur "belum ada sub-kategori di Master Produk",
  // dan satu kemunculan di mana pun akan meluluskan jalur gagal-muat yang
  // sudah dicabut penjaganya.
  const iGagal = kode.indexOf("ringkasEl.textContent = 'Daftar gagal dimuat'");
  const blokGagal = iGagal < 0 ? '' : kode.slice(iGagal, iGagal + 900);
  if (!blokGagal) {
    salah('dispatch.admin.page.js: jalur "daftar gagal dimuat" tidak ada — kegagalan memuat ditelan diam-diam.');
  } else if (!/simpanDimatikan\(/.test(blokGagal)) {
    salah('dispatch.admin.page.js: tombol Simpan tidak dimatikan saat daftarnya gagal dimuat. Menyimpan di atas daftar yang tidak lengkap akan menghapus setelan yang sudah ada — gagal yang terlihat seperti berhasil.');
  }
  // Mengosongkan daftar = mematikan fitur untuk seluruh outlet di BU ini.
  if (!/Kosongkan daftar sub-kategori\?/.test(kode)) {
    salah('dispatch.admin.page.js: mengosongkan daftar tidak dikonfirmasi. Ia mematikan Order Sayur untuk seluruh outlet, dan dari sisi layar terlihat sama saja dengan perubahan biasa.');
  }
}

if (gagal === 0) {
  console.log(
    'Order sayur: dokumennya terpisah & dijaga indeks, daftar bahannya disetel bukan di-hardcode, pembatasannya ' +
      'ditegakkan server, jenisnya terlihat sebelum dibuka, dan teks suppliernya membawa satuan & keterangan. ✅'
  );
}
process.exit(gagal === 0 ? 0 : 1);
