/**
 * AUDIT: hitung ulang harga penjualan (0202).
 *
 * ============ SATU-SATUNYA ALAT YANG MENGUBAH OMZET LAMA ============
 *
 *   "ini karena saya terlewat mengubah harga mulai 1 des di berjaya hub, jadi
 *    ada selisih penjualan di pos esb dengan berjaya hub"
 *
 * Di seluruh repo ini, omzet yang sudah tercatat tidak pernah bergeser:
 * harganya disalin ke barisnya sendiri saat dicatat (0099), dan bahkan pintu
 * edit jumlah memakai salinan itu, bukan daftar harga (0101). Alat ini satu-
 * satunya pengecualian, dan ia ada untuk satu kasus: harga di master memang
 * SALAH saat penjualannya dicatat.
 *
 * Karena itu yang dijaga di sini bukan "fiturnya ada", melainkan hal-hal yang
 * kalau hilang mengubahnya dari KOREKSI jadi penulisan ulang sejarah:
 *
 *   1. Dipanggil orang, bukan trigger. Tidak pernah berjalan sendiri.
 *   2. Jejaknya lengkap, dan harga ASLI tidak hilang saat dijalankan dua kali.
 *   3. Pratinjau memakai saringan yang SAMA dengan pelaksananya.
 *   4. Alasan wajib; wewenang Admin BU; rentang tanggalnya waras.
 *   5. Stok & jumlah terjual tidak disentuh.
 *   6. Baris tanpa harga berlaku DILEWATI dan DIHITUNG — tidak pernah dinolkan.
 *   7. Aturan 0099/0101 tidak ikut longgar: pencatatan & edit jumlah tetap
 *      memakai harga yang tersimpan.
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

const mig = baca('supabase/migrations/0202_hitung_ulang_harga_penjualan.sql');
if (mig) {
  const sql = tanpaKomentarSql(mig);

  // (1) TIDAK PERNAH BERJALAN SENDIRI.
  if (/create trigger/i.test(sql)) {
    salah('0202: ada trigger di migration ini. Penghitungan ulang omzet tidak boleh berjalan sendiri — ia hanya sah kalau ada orang yang memintanya dan menuliskan alasannya.');
  }

  // (2) JEJAK.
  for (const kol of ['harga_saat_dicatat', 'dihitung_ulang_at', 'dihitung_ulang_by', 'dihitung_ulang_alasan']) {
    if (!new RegExp(`add column if not exists ${kol}`).test(sql)) {
      salah(`0202: kolom jejak \`${kol}\` tidak dibuat — perubahan omzet jadi tidak bisa ditelusuri.`);
    }
  }
  // `coalesce` inilah yang menjaga bukti harga aslinya. Tanpanya, menjalankan
  // dua kali menimpa harga asli dengan hasil penghitungan sebelumnya — dan
  // satu-satunya angka yang membuktikan apa yang semula tercatat hilang.
  if (!/harga_saat_dicatat = coalesce\(s\.harga_saat_dicatat, s\.unit_price\)/.test(sql)) {
    salah('0202: harga saat dicatat ditimpa setiap kali dijalankan. Jalan kedua akan menghapus satu-satunya bukti berapa angka aslinya.');
  }

  // (3) SATU SARINGAN UNTUK KEDUANYA.
  if (!/create or replace function baris_hitung_ulang_harga/.test(sql)) {
    salah('0202: pratinjau & pelaksana tidak berbagi satu saringan — dialog bisa berkata "12 baris" lalu mengubah 300.');
  }
  for (const fn of ['pratinjau_hitung_ulang_harga', 'hitung_ulang_harga_penjualan']) {
    const i = sql.indexOf(`create or replace function ${fn}`);
    const blok = i < 0 ? '' : sql.slice(i, sql.indexOf('\n$$;', i));
    if (!blok) salah(`0202: \`${fn}\` tidak ada.`);
    else if (!/baris_hitung_ulang_harga\(p_bu, p_outlet, p_dari, p_sampai\)/.test(blok)) {
      salah(`0202: \`${fn}\` tidak memakai saringan bersama \`baris_hitung_ulang_harga\`.`);
    }
  }
  // Pratinjau TIDAK boleh mengubah apa pun.
  {
    const i = sql.indexOf('create or replace function pratinjau_hitung_ulang_harga');
    const blok = i < 0 ? '' : sql.slice(i, sql.indexOf('\n$$;', i));
    if (/\b(update|insert|delete)\s/i.test(blok)) {
      salah('0202: pratinjau MENGUBAH sesuatu — ia dipanggil sebelum orangnya memutuskan.');
    }
    if (!/\bstable\b/.test(blok)) {
      salah('0202: pratinjau tidak ditandai `stable`.');
    }
  }

  // (4) PENJAGA.
  for (const [pola, apa] of [
    [/if not is_bu_admin\(v_uid, p_bu\) then/, 'wewenang Admin BU'],
    [/if length\(v_alasan\) < 10 then/, 'alasan wajib'],
    [/if p_sampai - p_dari > 366 then/, 'batas rentang tanggal'],
    [/p_dari > p_sampai/, 'tanggal terbalik']
  ]) {
    if (!pola.test(sql)) salah(`0202: penjaga ${apa} hilang.`);
  }

  // (5) STOK TIDAK DISENTUH. Harga tidak pernah menggerakkan stok — resep
  // yang menggerakkannya, dan jumlah terjualnya tidak berubah.
  if (/stock_movements/.test(sql)) {
    salah('0202: migration ini menyentuh `stock_movements`. Penghitungan ulang harga akan memotong bahan dua kali untuk penjualan yang sama.');
  }
  if (/set[\s\S]{0,200}\bqty\s*=/.test(sql)) {
    salah('0202: jumlah terjual ikut diubah. Yang dikoreksi harganya, bukan kejadiannya.');
  }

  // (6) YANG TANPA HARGA DILEWATI DAN DIHITUNG.
  if (!/harga_baru is not null and harga_baru <> harga_lama/.test(sql)) {
    salah('0202: baris tanpa harga berlaku tidak disaring keluar — omzetnya akan jadi NULL atau nol, dan penjualan yang sah lenyap dari laporan.');
  }
  if (!/'tanpa_harga'/.test(sql)) {
    salah('0202: baris yang dilewati tidak dilaporkan jumlahnya — dilewati diam-diam sama saja dengan hilang.');
  }
}

// ---------------------------------------------------------------
// (7) ATURAN LAMA TIDAK IKUT LONGGAR.
//
// Diperiksa pada definisi yang BERLAKU, bukan pada berkas aslinya: kalau
// suatu saat `record_sales` atau `ubah_penjualan` ditulis ulang, yang
// menentukan adalah penulisan terakhir.
// ---------------------------------------------------------------
const DIR_MIG = path.join(AKAR, 'supabase', 'migrations');
const berkasMig = fs.existsSync(DIR_MIG) ? fs.readdirSync(DIR_MIG).filter((f) => f.endsWith('.sql')).sort() : [];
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

{
  const f = fungsiEfektif('ubah_penjualan');
  if (f.isi && !/revenue = r_sale\.unit_price \* p_qty/.test(f.isi)) {
    salah(
      `${f.berkas}: \`ubah_penjualan\` tidak lagi memakai harga yang tersimpan di barisnya. Membetulkan salah ketik ` +
        'jumlah hari Senin akan menggeser omzet hari Sabtu ke harga yang baru naik — diam-diam, tanpa jejak, dan ' +
        'tanpa alasan yang tertulis. Itu persis yang 0202 ada untuk MENGGANTIKAN dengan cara yang terlacak.'
    );
  }
  const g = fungsiEfektif('record_sales');
  if (g.isi && !/Snapshot|v_harga\.selling_price, v_harga\.selling_price \* v_qty/.test(g.isi)) {
    salah(`${g.berkas}: \`record_sales\` tidak lagi menyalin harga ke barisnya sendiri — seluruh dasar 0099 hilang.`);
  }
}

// ---------------------------------------------------------------
// Layanan & layar.
// ---------------------------------------------------------------
const svc = baca('js/modules/sales/sales.service.js');
if (svc) {
  const kode = bersih(svc, 'sales.service.js', ['hitungUlangHargaPenjualan']);
  for (const f of ['pratinjauHitungUlangHarga', 'hitungUlangHargaPenjualan']) {
    if (!new RegExp(`export async function ${f}\\(`).test(kode)) salah(`sales.service.js: \`${f}\` tidak diekspor.`);
  }
}

const adm = baca('js/modules/sales/sales.admin.page.js');
if (adm) {
  const kode = bersih(adm, 'sales.admin.page.js', ['dialogHitungUlang']);

  if (!/id="sr-hitung-ulang"/.test(kode)) {
    salah('sales.admin.page.js: tombol "Hitung ulang harga" tidak ada.');
  }
  // Hanya Admin BU yang melihatnya — tombol yang dipastikan ditolak server
  // lebih buruk daripada tombol yang tidak ada.
  const iTombol = kode.indexOf('sr-hitung-ulang');
  const iBoleh = kode.lastIndexOf('bolehKoreksi', iTombol);
  if (iBoleh < 0 || iTombol - iBoleh > 900) {
    salah('sales.admin.page.js: tombol hitung ulang tidak berada di balik pemeriksaan `bolehKoreksi`.');
  }

  // PRATINJAU SELALU DULU, dan kegagalannya tidak ditelan jadi "tidak ada
  // yang berubah": nol yang menenangkan adalah bentuk kegagalan paling
  // berbahaya di layar yang mengubah omzet.
  if (!/await pratinjauHitungUlangHarga\(/.test(kode)) {
    salah('sales.admin.page.js: tidak ada pratinjau sebelum menjalankan — orangnya menekan tombol tanpa tahu berapa yang berubah.');
  }
  if (!/Jangan dijalankan dulu/.test(kode)) {
    salah('sales.admin.page.js: pratinjau yang GAGAL dibaca tidak dibedakan dari "tidak ada yang berubah".');
  }
  const iPra = kode.indexOf('await pratinjauHitungUlangHarga(');
  const iJalan = kode.indexOf('await hitungUlangHargaPenjualan(');
  if (iPra < 0 || iJalan < 0 || iPra > iJalan) {
    salah('sales.admin.page.js: penghitungan ulang dijalankan sebelum pratinjaunya dibaca.');
  }
  // Angka sebelum & sesudah ditampilkan, bukan cuma jumlah barisnya.
  for (const [pola, apa] of [
    [/pra\.omzet_lama/, 'omzet sebelum'],
    [/pra\.omzet_baru/, 'omzet sesudah'],
    [/pra\.tanpa_harga/, 'baris yang dilewati']
  ]) {
    if (!pola.test(kode)) salah(`sales.admin.page.js: dialog konfirmasi tidak menyebut ${apa}.`);
  }
  if (!/tidak bisa dibatalkan/.test(kode)) {
    salah('sales.admin.page.js: dialog tidak menyebut bahwa perubahannya tidak bisa dibatalkan dengan satu tombol.');
  }
  // Alasannya wajib di layar juga, bukan cuma ditolak server sesudah form
  // panjang terlanjur diisi.
  if (!/minlength: 10/.test(kode)) {
    salah('sales.admin.page.js: alasan tidak diwajibkan di layar — penolakannya baru datang dari server sesudah formnya diisi.');
  }
}

if (gagal === 0) {
  console.log(
    'Hitung ulang harga: dipanggil orang & beralasan, jejaknya lengkap, harga asli tidak hilang, pratinjau memakai ' +
      'saringan yang sama, stok tidak disentuh, dan snapshot harga 0099/0101 tetap utuh. ✅'
  );
}
process.exit(gagal === 0 ? 0 : 1);
