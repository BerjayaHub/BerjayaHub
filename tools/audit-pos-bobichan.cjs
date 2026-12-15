/**
 * AUDIT: Edge Function `pos-bobichan`.
 *
 * ============ PINTU TERBUKA YANG SENGAJA DIBUAT SEMPIT ============
 *
 * Fungsi ini dipanggil halaman statis tanpa login, jadi alamatnya memang
 * terbuka. Keamanannya tidak datang dari menyembunyikan alamat itu — ia datang
 * dari fungsinya hanya bisa melakukan tiga hal, pada satu outlet, dalam
 * rentang hari yang dibatasi.
 *
 * Yang digantikannya: email + password akun `bu_admin` BU Cafe yang tertulis
 * apa adanya di halaman Bobichan di Netlify, terbaca siapa pun lewat "view
 * source". Jadi setiap penjaga di bawah ini adalah selisih antara "menyisipkan
 * penjualan di satu outlet" dan "seluruh kekuasaan admin BU, termasuk resep
 * beserta takarannya".
 *
 *   1. BU & outletnya dari SECRET, tidak pernah dari badan permintaan.
 *   2. Tidak memakai service role — ia melewati seluruh RLS, dan itu akan
 *      membuat fungsi ini lebih berkuasa daripada yang digantikannya.
 *   3. Pembatalan dibatasi umur, supaya satu permintaan berulang tidak bisa
 *      menghapus seluruh riwayat penjualan outlet.
 *   4. Pencarian baris yang dibatalkan ikut disaring outlet.
 *   5. Kredensialnya tidak pernah ikut terkirim balik ke pemanggil.
 */
const fs = require('fs');
const path = require('path');

const AKAR = path.dirname(__dirname);
let gagal = 0;
const salah = (pesan) => {
  gagal++;
  console.error(`❌ ${pesan}`);
};

const REL = 'supabase/functions/pos-bobichan/index.ts';
const p = path.join(AKAR, REL);
if (!fs.existsSync(p)) {
  salah(`${REL} tidak ada — audit ini kehilangan sasarannya.`);
  console.error('\n❌ audit-pos-bobichan: 1 masalah');
  process.exit(1);
}
const isi = fs.readFileSync(p, 'utf8');
// Komentar dibuang: berkas ini MENJELASKAN penjaganya panjang lebar, dan
// audit yang membaca komentar akan hijau pada kode yang justru sudah dilucuti.
const kode = isi.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

// ---------------------------------------------------------------
// 1. BU & outlet dari secret, bukan dari pemanggil.
// ---------------------------------------------------------------
for (const nama of ['POS_BU_ID', 'POS_OUTLET_ID']) {
  if (!new RegExp(`const ${nama} = Deno\\.env\\.get\\('${nama}'\\)`).test(kode)) {
    salah(`${REL}: \`${nama}\` tidak lagi dibaca dari secret.`);
  }
}
// Badan permintaan datang dari browser dan bisa ditulis ulang siapa pun.
for (const pola of [/b\.outlet(_id)?\b/, /b\.bu(_id)?\b/, /b\.business_unit/]) {
  if (pola.test(kode)) {
    salah(
      `${REL}: outlet/BU diambil dari badan permintaan. Nilai itu datang dari browser — dengan begitu fungsi ini bisa ` +
        'dipakai menulis ke outlet mana pun di seluruh organisasi, cukup dengan mengubah satu angka di permintaannya.'
    );
  }
}
if (!/p_outlet: POS_OUTLET_ID/.test(kode) || !/p_bu: POS_BU_ID/.test(kode)) {
  salah(`${REL}: \`record_sales\` tidak lagi dipanggil dengan BU/outlet dari secret.`);
}

// ---------------------------------------------------------------
// 2. BUKAN service role.
// ---------------------------------------------------------------
if (/SERVICE_ROLE/.test(kode)) {
  salah(
    `${REL}: fungsi ini memakai service role. Service role MELEWATI seluruh RLS, jadi batas-batas yang sudah ada ` +
      '(`allow_sales`, `boleh_ubah_penjualan`, scope outlet) berhenti berlaku — dan fungsinya jadi lebih berkuasa ' +
      'daripada kredensial yang digantikannya. Yang benar: login sebagai akun POS, lalu panggil RPC dengan tokennya.'
  );
}
if (!/grant_type=password/.test(kode) || !/POS_EMAIL/.test(kode)) {
  salah(`${REL}: fungsi ini tidak lagi login sebagai akun POS — seluruh aturan RLS yang bersandar pada \`auth.uid()\` berhenti berlaku.`);
}

// ---------------------------------------------------------------
// 3. Pembatalan dibatasi umur & outlet.
// ---------------------------------------------------------------
if (!/BATAS_BATAL_HARI/.test(kode) || !/umur > BATAS_BATAL_HARI/.test(kode)) {
  salah(
    `${REL}: pembatalan tidak lagi dibatasi umur. Tanpa batas ini, satu permintaan berulang bisa menghapus seluruh ` +
      'riwayat penjualan outlet — dan penghapusannya sah secara aturan, jadi tidak ada yang menghalangi.'
  );
}
// Diperiksa DI DALAM blok `batal` saja.
//
// Versi pertama audit ini mencari saringan outlet di seluruh berkas — dan
// tetap hijau ketika ia dibuang dari pembatalan, karena aksi `stok` masih
// memakainya. Penjaga yang dihitung di tempat yang salah sama saja dengan
// tidak ada.
const iBatal = kode.indexOf("aksi === 'batal'");
if (!/outlet_id=eq\.\$\{POS_OUTLET_ID\}/.test(iBatal < 0 ? '' : kode.slice(iBatal))) {
  salah(
    `${REL}: pencarian baris yang dibatalkan tidak disaring outlet. \`ref\` datang dari browser, jadi penanda kiriman ` +
      'milik outlet lain bisa dibatalkan lewat pintu ini.'
  );
}
if (!/outlet_id=eq\.\$\{POS_OUTLET_ID\}/.test(kode.slice(0, iBatal < 0 ? undefined : iBatal))) {
  salah(`${REL}: pembacaan stok tidak disaring outlet — stok outlet lain ikut terbaca lewat pintu yang sama.`);
}

// Tanggal masa depan ditolak: ia menggeser penjualan ke periode yang belum
// ditutup, dan tidak akan pernah terlihat dari rekap harian.
if (!/umurHari\(tanggal\) < 0/.test(kode)) {
  salah(`${REL}: penjualan bertanggal masa depan tidak ditolak.`);
}

// ---------------------------------------------------------------
// 4. Kredensial tidak bocor balik ke pemanggil.
// ---------------------------------------------------------------
//
// Meneruskan isi balasan login ke browser akan mengembalikan persis kebocoran
// yang sedang ditutup — kali ini lewat pesan galat, bukan lewat view source.
const iLogin = kode.indexOf('grant_type=password');
if (iLogin >= 0) {
  const blok = kode.slice(iLogin, iLogin + 800);
  if (/return json\([\s\S]{0,120}await res\.text\(\)/.test(blok) || /throw new Error\(await res\.text\(\)\)/.test(blok)) {
    salah(`${REL}: isi balasan login diteruskan ke pemanggil — ia bisa menyebutkan keberadaan akun, dan itu kebocoran yang sama lewat pintu lain.`);
  }
}
for (const nama of ['POS_PASSWORD', 'POS_EMAIL']) {
  if (new RegExp(`json\\([^)]*${nama}`).test(kode)) {
    salah(`${REL}: \`${nama}\` ikut dikirim dalam balasan.`);
  }
}

// ---------------------------------------------------------------
// 5. Aksinya tetap tiga, tidak melebar.
// ---------------------------------------------------------------
const aksi = [...kode.matchAll(/aksi === '([a-z_]+)'/g)].map((m) => m[1]).sort();
// Daftar PUTIH yang ditulis tangan, dan memang harus merepotkan untuk
// ditambah: setiap kata kerja baru di pintu tanpa login ini memperbesar
// kerusakan maksimalnya. Menambahkannya di sini adalah tempat untuk berhenti
// sejenak dan memikirkan apa yang bisa dilakukan orang yang menyalin seluruh
// isi halaman Bobichan.
//
//   menu    — nama & harga menu di satu outlet
//   stok    — jumlah bahan di satu outlet
//   catat   — mencatat penjualan
//   batal   — membatalkan penjualan, dibatasi 7 hari
//   laporan — rekap satu tanggal di satu outlet
const diizinkan = ['batal', 'catat', 'laporan', 'menu', 'stok'];
for (const a of aksi) {
  if (!diizinkan.includes(a)) {
    salah(
      `${REL}: ada aksi baru "${a}". Setiap kata kerja tambahan di pintu tanpa login ini memperbesar kerusakan ` +
        'maksimalnya — tambahkan hanya setelah memikirkan apa yang bisa dilakukan orang yang menyalin seluruh isi halaman Bobichan.'
    );
  }
}
for (const a of diizinkan) {
  if (!aksi.includes(a)) salah(`${REL}: aksi "${a}" hilang — POS kehilangan salah satu fungsinya.`);
}

console.log(gagal ? `\n❌ audit-pos-bobichan: ${gagal} masalah` : '\n✅ audit-pos-bobichan: bersih');
process.exit(gagal ? 1 : 0);
