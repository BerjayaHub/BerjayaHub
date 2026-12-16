/**
 * AUDIT: kanal penjualan (0204).
 *
 * ============ ANGKA YANG TIDAK DIPAKAI SIAPA PUN ============
 *
 *   "admin tidak melihat value penjualan dari bobichan app, tapi langsung dari
 *    app merchant online food gofood dan grabfood"
 *
 * Penjualan Bobichan sudah masuk ke Berjaya Hub sejak lama dan stoknya sudah
 * terpotong benar — tapi angkanya tidak pernah dibuka siapa pun, karena tidak
 * sama dengan uang yang masuk ke rekening. Dua sebabnya: harga online yang
 * dinaikkan tidak dikenal, dan komisi platform tidak pernah dicatat.
 *
 * Yang dijaga di sini adalah hal-hal yang kalau hilang mengembalikan keadaan
 * itu — tanpa satu pun galat, dan tanpa ada yang menyadarinya sampai ada yang
 * membandingkan dengan laporan platform lagi:
 *
 *   1. Harga per kanal didahulukan, dan jatuh ke harga dasar kalau tidak ada.
 *   2. Trigger rentang harga mengenal kanal. Tanpa ini, memasukkan harga
 *      GoFood MENUTUP harga dasar — dan kasir ditolak "harga belum disetting".
 *   3. Komisi disalin ke barisnya, bukan dibaca ulang dari master.
 *   4. Omzet bersih kolom TURUNAN, supaya tidak bisa tertinggal saat omzetnya
 *      dikoreksi lewat jalur mana pun.
 *   5. Kanal yang tidak dikenal DITOLAK, bukan diam-diam jatuh ke harga dasar.
 *   6. `revenue` tetap berarti KOTOR — seluruh rekap lama bersandar padanya.
 *   7. Kanal berkomisi 0% tidak lahir sendiri.
 */
const fs = require('fs');
const path = require('path');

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

const tanpaKomentarSql = (sql) =>
  sql
    .split('\n')
    .map((b) => (b.trim().startsWith('--') ? '' : b))
    .join('\n');

const DIR_MIG = path.join(AKAR, 'supabase', 'migrations');
const berkasMig = fs.existsSync(DIR_MIG) ? fs.readdirSync(DIR_MIG).filter((f) => f.endsWith('.sql')).sort() : [];

/** Definisi fungsi dari migration TERAKHIR yang menulisnya. */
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
// 1. Berkas 0204 sendiri.
// ---------------------------------------------------------------
const mig = baca('supabase/migrations/0204_kanal_penjualan.sql');
if (mig) {
  const sql = tanpaKomentarSql(mig);

  if (!/create table if not exists sales_channels/.test(sql)) {
    salah('0204: tabel `sales_channels` tidak lagi dibuat.');
  }
  if (!/add column if not exists channel_id uuid references sales_channels/.test(sql)) {
    salah('0204: `outlet_menu_prices.channel_id` hilang — harga per kanal tidak punya tempat, dan pesanan online kembali dihitung memakai harga makan di tempat.');
  }

  // ============ KANAL BERKOMISI 0% TIDAK BOLEH LAHIR SENDIRI ============
  //
  // Kanal GoFood yang muncul otomatis dengan komisi 0 adalah keadaan rusak
  // yang sedang diperbaiki, cuma dengan nama baru: ia terlihat sudah
  // tersetel, langsung terpakai, dan menghasilkan omzet bersih yang sama
  // salahnya dengan sebelum migration ini ada.
  const iSeed = sql.indexOf('insert into sales_channels');
  if (iSeed < 0) {
    salah('0204: kanal "langsung" tidak lagi dibuatkan — BU tanpa satu pun kanal membuat layar kanal kosong tanpa petunjuk.');
  } else {
    const blokSeed = sql.slice(iSeed, sql.indexOf(';', iSeed));
    for (const kode of ['gofood', 'grabfood', 'shopeefood']) {
      if (new RegExp(`'${kode}'`).test(blokSeed)) {
        salah(
          `0204: kanal "${kode}" ikut dibuat otomatis. Kanal yang lahir dengan komisi 0% terlihat sudah tersetel dan ` +
            'langsung terpakai — omzet bersihnya sama salahnya dengan keadaan sebelum migration ini ada. Komisinya harus ' +
            'terisi pada saat yang sama dengan saat kanalnya dibuat.'
        );
      }
    }
  }

  // Omzet bersih harus kolom TURUNAN.
  if (!/revenue_bersih numeric\s*\n?\s*generated always as/.test(sql)) {
    salah(
      '0204: `revenue_bersih` bukan lagi kolom turunan. `revenue` ditulis oleh beberapa jalur berbeda (koreksi jumlah ' +
        '0112, hitung ulang harga 0202), dan yang pertama lupa memperbarui bersihnya akan menghasilkan baris berkotor ' +
        'baru dan berbersih lama — tanpa galat, tepat pada baris yang paling diperhatikan orang.'
    );
  }
  if (!/komisi_amount numeric\s*\n?\s*generated always as/.test(sql)) {
    salah('0204: `komisi_amount` bukan lagi kolom turunan — lihat alasan yang sama seperti `revenue_bersih`.');
  }
  // Persennya DISALIN, bukan dibaca ulang: perjanjian platform yang berubah
  // tahun depan tidak boleh menggeser laba tahun ini.
  if (!/add column if not exists komisi_percent numeric not null default 0/.test(sql)) {
    salah('0204: `sales.komisi_percent` hilang — komisi akan dibaca ulang dari master, dan perjanjian baru menggeser laba tahun lalu.');
  }

  // Versi lama fungsinya harus DIBUANG, bukan dibiarkan berdampingan.
  for (const [pola, nama] of [
    [/drop function if exists harga_outlet_aktif\(uuid, uuid, date\)/, 'harga_outlet_aktif 3-argumen'],
    [/drop function if exists record_sales\(uuid, uuid, date, jsonb, uuid\)/, 'record_sales 5-argumen']
  ]) {
    if (!pola.test(sql)) {
      salah(
        `0204: \`${nama}\` tidak dibuang. Dua fungsi senama yang salah satunya berdefault membuat panggilan lama jadi ` +
          'ambigu — dan Postgres menolaknya saat DIPANGGIL, bukan saat dipasang. Jadi migration-nya hijau, lalu kasir yang kena.'
      );
    }
  }
}

// ---------------------------------------------------------------
// 2. Harga yang berlaku: kanal didahulukan, dasar jadi cadangan.
// ---------------------------------------------------------------
const H = fungsiEfektif('harga_outlet_aktif');
if (!H.isi) {
  salah('`harga_outlet_aktif` tidak ditemukan di satu pun migration.');
} else {
  if (!/p_kanal uuid default null/.test(H.isi)) {
    salah(`${H.berkas}: \`harga_outlet_aktif\` tidak lagi menerima kanal — seluruh pesanan online kembali dihitung memakai harga makan di tempat.`);
  }
  if (!/channel_id = p_kanal or channel_id is null/.test(H.isi)) {
    salah(
      `${H.berkas}: harga kanal tidak lagi jatuh ke harga dasar saat kanalnya belum punya harga sendiri. Menu yang ` +
        'belum diberi harga GoFood akan ditolak "harga belum disetting" di kasir, padahal harga dasarnya jelas ada.'
    );
  }
  if (!/order by \(channel_id is null\)/.test(H.isi)) {
    salah(
      `${H.berkas}: harga khusus kanal tidak lagi didahulukan atas harga dasar. Keduanya sama-sama memenuhi syarat, ` +
        'jadi yang menang jadi soal urutan kebetulan — dan harga GoFood yang sudah diisi admin diam-diam tidak terpakai.'
    );
  }
  // Yang HARUS tetap ada dari 0096/0201 — kanal tidak boleh ikut melonggarkan
  // tanggal berlaku atau menghidupkan lagi saringan `is_available` (0201).
  for (const [pola, apa] of [
    [/effective_from <= p_tanggal/, 'batas tanggal mulai'],
    [/effective_to is null or effective_to >= p_tanggal/, 'batas tanggal berakhir'],
    [/effective_from desc/, 'pemilihan harga TERBARU']
  ]) {
    if (!pola.test(H.isi)) salah(`${H.berkas}: \`harga_outlet_aktif\` kehilangan ${apa}.`);
  }
  if (/\bis_available\b/.test(H.isi)) {
    salah(`${H.berkas}: saringan \`is_available\` hidup lagi di \`harga_outlet_aktif\` — aturan 0201 dibatalkan diam-diam.`);
  }
}

// ---------------------------------------------------------------
// 3. Trigger rentang harga HARUS mengenal kanal.
// ---------------------------------------------------------------
//
// Ini bagian yang paling bisa merusak data yang sudah ada. Tanpa ruang
// lingkup kanal, memasukkan harga GoFood akan menutup harga dasar outlet itu
// — dan sejak detik itu penjualan langsung ditolak "harga belum disetting",
// pada hari kerja, di kasir.
const T = fungsiEfektif('omp_jaga_rentang');
if (!T.isi) {
  salah('`omp_jaga_rentang` tidak ditemukan di satu pun migration.');
} else {
  const cocok = (T.isi.match(/channel_id is not distinct from new\.channel_id/g) ?? []).length;
  if (cocok < 2) {
    salah(
      `${T.berkas}: \`omp_jaga_rentang\` tidak membatasi kanal pada penutupan harga lama DAN pemeriksaan tumpang tindih ` +
        `(ditemukan ${cocok} dari 2). Memasukkan harga GoFood akan menutup harga dasar outlet itu — dan penjualan ` +
        'langsung ditolak "harga belum disetting" di kasir, pada hari kerja.'
    );
  }
  // `is not distinct from`, bukan `=`: null (harga dasar) harus dibandingkan
  // sebagai nilai, bukan sebagai "tidak diketahui" yang tak pernah sama.
  if (/channel_id = new\.channel_id/.test(T.isi)) {
    salah(
      `${T.berkas}: kanal dibandingkan dengan \`=\`. Harga dasar ber-channel_id null, dan \`null = null\` bukan true — ` +
        'jadi harga dasar lama tidak pernah tertutup, dan dua harga dasar berlaku bersamaan.'
    );
  }
  if (!/hashtextextended/.test(T.isi) || !/coalesce\(new\.channel_id::text/.test(T.isi)) {
    salah(`${T.berkas}: kunci serialisasi tidak lagi menyertakan kanal — dua harga kanal berbeda untuk produk yang sama berbaris sia-sia, atau tidak berbaris sama sekali.`);
  }
  // Pemeriksaan BU-nya tidak boleh hilang saat trigger ditulis ulang.
  if (!/bukan milik Business Unit/.test(T.isi)) {
    salah(`${T.berkas}: pemeriksaan "outlet milik BU yang disebut" hilang saat trigger ditulis ulang.`);
  }
}

// ---------------------------------------------------------------
// 4. record_sales: kanal ditolak keras, komisi disalin, kotor tetap kotor.
// ---------------------------------------------------------------
const R = fungsiEfektif('record_sales');
if (!R.isi) {
  salah('`record_sales` tidak ditemukan di satu pun migration.');
} else {
  if (!/p_kanal text default null/.test(R.isi)) {
    salah(`${R.berkas}: \`record_sales\` tidak lagi menerima kanal — Bobichan tidak punya cara memberitahu pesanan ini datang dari mana.`);
  }
  if (!/belum terdaftar di BU ini/.test(R.isi)) {
    salah(
      `${R.berkas}: kanal yang tidak dikenal tidak lagi ditolak. Diam-diam jatuh ke harga dasar adalah PERSIS kegagalan ` +
        'yang diperbaiki migration ini: pesanan online dihitung memakai harga makan di tempat, tanpa ada yang tahu ' +
        'sampai ada yang membandingkan dengan laporan platform.'
    );
  }
  if (!/harga_outlet_aktif\(p_outlet, v_pid, p_date, v_kanal\.id\)/.test(R.isi)) {
    salah(`${R.berkas}: pencarian harga tidak lagi mengirim kanalnya — harga GoFood yang sudah diisi admin tidak pernah terpakai.`);
  }
  if (!/komisi_percent/.test(R.isi) || !/v_kanal\.komisi_percent/.test(R.isi)) {
    salah(`${R.berkas}: komisi kanal tidak disalin ke baris penjualannya.`);
  }
  // `revenue` TETAP kotor. Seluruh rekap omzet, NBM, dan laporan lama
  // bersandar pada arti kolom ini; mengubahnya jadi bersih akan menggeser
  // setiap angka yang pernah dicetak, tanpa satu baris pun berubah.
  //
  // Dicocokkan SELURUH tupelnya, bukan sekadar "ada `selling_price * v_qty`
  // di dekat kata revenue". Versi pertama audit ini ditembus sabotase yang
  // cukup menambahkan `* 0.8` di belakangnya: polanya masih ada, auditnya
  // hijau, dan setiap rekap omzet bergeser 20%.
  if (!/v_harga\.selling_price, v_harga\.selling_price \* v_qty, v_uid, p_ref,/.test(R.isi)) {
    salah(
      `${R.berkas}: \`revenue\` tidak lagi diisi harga × jumlah. Kalau ia berubah jadi omzet BERSIH, setiap rekap lama ` +
        'ikut bergeser artinya tanpa satu baris pun berubah — dan tidak ada yang bisa membandingkannya dengan cetakan kemarin.'
    );
  }
  if (!/v_kanal\.aktif/.test(R.isi)) {
    salah(`${R.berkas}: kanal yang sudah dinonaktifkan masih bisa dipakai mencatat penjualan.`);
  }
}

// ---------------------------------------------------------------
// 5. atur_kanal: wewenang & kewarasannya.
// ---------------------------------------------------------------
const A = fungsiEfektif('atur_kanal');
if (!A.isi) {
  salah('`atur_kanal` tidak ditemukan — tidak ada jalan mengatur komisi selain menulis SQL tangan.');
} else {
  for (const [pola, apa] of [
    [/is_bu_admin\(v_uid, p_bu\)/, 'pembatasan Admin BU'],
    [/p_komisi < 0 or p_komisi >= 100/, 'batas komisi 0–100'],
    [/on conflict \(business_unit_id, kode\) do update/, 'perbaruan kanal yang sudah ada (bukan menggandakan)']
  ]) {
    if (!pola.test(A.isi)) salah(`${A.berkas}: \`atur_kanal\` kehilangan ${apa}.`);
  }
}


// ---------------------------------------------------------------
// 6. Admin Portal: kanal bisa diatur tanpa SQL, dan harga per kanal
//    tidak tertukar dengan harga dasar.
// ---------------------------------------------------------------
const relSvc = 'js/modules/menu/harga-outlet.service.js';
const isiSvc = baca(relSvc);
if (isiSvc) {
  if (!/atur_kanal/.test(isiSvc)) {
    salah(`${relSvc}: \`simpanKanal\` tidak lagi lewat RPC \`atur_kanal\` — pemeriksaan wewenang Admin BU dan batas komisi 0–100 ikut hilang, karena keduanya ada di RPC itu.`);
  }
  // `.eq('channel_id', null)` TIDAK menghasilkan "is null" di PostgREST, jadi
  // harga dasar tidak akan pernah ketemu. Gejalanya: layar harga dasar kosong
  // melompong, padahal datanya ada.
  if (!/q\.is\('channel_id', null\)/.test(isiSvc)) {
    salah(
      `${relSvc}: harga dasar tidak lagi disaring dengan \`.is('channel_id', null)\`. PostgREST tidak menerjemahkan ` +
        '`.eq(kolom, null)` jadi "is null", jadi layar harga dasar akan kosong melompong padahal datanya ada.'
    );
  }
  if (!/channel_id: channelId/.test(isiSvc)) {
    salah(`${relSvc}: \`pasangHargaBaru\` tidak lagi menyimpan kanalnya — setiap harga yang diisi mendarat sebagai harga dasar.`);
  }
}

const relAdm = 'js/modules/menu/harga-outlet.admin.js';
const isiAdm = baca(relAdm);
if (isiAdm) {
  if (!/id="hg-kanal"/.test(isiAdm) || !/dialogKanal/.test(isiAdm)) {
    salah(`${relAdm}: pemilih kanal / dialog pengaturannya hilang — kanal kembali hanya bisa diatur lewat SQL tangan.`);
  }
  // Kanal diambil dari BARISNYA, bukan dari saringan layar: kalau dari
  // saringan, mengganti pilihan di atas sementara dialognya terbuka akan
  // memindahkan harga ke kanal lain tanpa ada yang memintanya.
  if (!/channelId: baris\.channel_id/.test(isiAdm)) {
    salah(`${relAdm}: harga baru tidak lagi mewarisi kanal dari barisnya — kenaikan harga GoFood bisa mendarat di harga dasar.`);
  }
  if (!/listKanal\(ctx\.businessUnitId\)\.catch/.test(isiAdm)) {
    salah(
      `${relAdm}: kegagalan membaca kanal tidak lagi ditangkap. BU yang belum menjalankan 0204 akan kehilangan SELURUH ` +
        'layar harga — termasuk harga dasarnya, yang tidak ada hubungannya dengan kanal.'
    );
  }
}


// ---------------------------------------------------------------
// 7. Menu POS (0205): bendera tampil, dan apa yang TIDAK diubahnya.
// ---------------------------------------------------------------
const mig5 = baca('supabase/migrations/0205_menu_tampil_pos.sql');
if (mig5) {
  const sql5 = tanpaKomentarSql(mig5);

  if (!/add column if not exists tampil_pos boolean not null default false/.test(sql5)) {
    salah(
      '0205: `products.tampil_pos` hilang atau bawaannya bukan `false`. Bawaan `true` membuat SELURUH produk BU — ' +
        'termasuk bahan mentah, bumbu, dan kemasan — muncul di layar kasir pada menit migration ini jalan.'
    );
  }

  // `menu_pos` TIDAK boleh ikut memutuskan boleh/tidaknya dijual. Itu urusan
  // `menu_outlet_aktif` (0201), dan mencampurnya akan membuat menu yang
  // disembunyikan dari kasir ikut ditolak saat penjualannya dicatat.
  const F5 = fungsiEfektif('menu_pos');
  if (!F5.isi) {
    salah('`menu_pos` tidak ditemukan — POS kembali menyusun daftar menunya sendiri, dengan aturan harga salinan.');
  } else {
    if (!/p\.tampil_pos/.test(F5.isi)) {
      salah(`${F5.berkas}: \`menu_pos\` tidak lagi menyaring \`tampil_pos\` — seluruh produk BU kembali memenuhi layar kasir.`);
    }
    if (!/harga_outlet_aktif\(p_outlet, p\.id, v_tgl, v_kanal\)/.test(F5.isi)) {
      salah(`${F5.berkas}: \`menu_pos\` tidak memakai \`harga_outlet_aktif\` dengan kanalnya — harga di layar kasir berbeda dengan harga yang dipakai mencatat penjualan.`);
    }
    if (!/h\.id is not null/.test(F5.isi)) {
      salah(
        `${F5.berkas}: menu tanpa harga ikut ditampilkan. Kasir akan memilihnya, lalu penyimpanannya ditolak ` +
          '"harga belum disetting" — penolakan yang baru muncul sesudah pesanannya disusun.'
      );
    }
    if (/menu_outlet_aktif/.test(F5.isi)) {
      salah(
        `${F5.berkas}: \`menu_pos\` ikut membaca \`menu_outlet_aktif\`. Dua pertanyaan berbeda digabung: "tampil di ` +
          'layar kasir" dan "boleh dijual di outlet ini". Menyembunyikan tumpeng dari POS akan ikut menolak penjualannya di CK.'
      );
    }
  }

  // Urutan kanal yang tidak dikirim tidak boleh menihilkan yang sudah diatur.
  const A5 = fungsiEfektif('atur_kanal');
  if (A5.isi && !/urutan = coalesce\(p_urutan, sales_channels\.urutan\)/.test(A5.isi)) {
    salah(
      `${A5.berkas}: \`atur_kanal\` menimpa urutan dengan nilai yang tidak dikirim. Memperbarui komisi dari layar lain ` +
        'akan melempar seluruh kanal kembali ke urutan 0, dan susunan tombol di kasir berubah sendiri.'
    );
  }
}


// ---------------------------------------------------------------
// 8. Sisa porsi (0206): angkanya ada, dan ia tidak mengunci apa pun.
// ---------------------------------------------------------------
const F6 = fungsiEfektif('menu_pos');
if (F6.isi) {
  if (!/sisa_porsi numeric/.test(F6.isi)) {
    salah(
      `${F6.berkas}: \`menu_pos\` tidak lagi mengembalikan \`sisa_porsi\`. Daftar bahan terpisah memaksa kasir ` +
        'menerjemahkan sendiri "BAHAN AYAM = 3" jadi "Ayam Kecombrang bisa 3 porsi" — terjemahan yang berhenti mudah ' +
        'pada menu pertama yang memakai dua bahan.'
    );
  }
  if (!/min\(floor\(/.test(F6.isi)) {
    salah(`${F6.berkas}: sisa porsi tidak lagi diambil dari bahan yang paling membatasi — angkanya bisa lebih besar daripada yang sebenarnya bisa dibuat.`);
  }
  // ============ HANYA BAHAN PRODUKSI YANG MEMBATASI (0208) ============
  //
  // Menghitung SELURUH bahan terdengar benar dan salah di lapangan: stok
  // beras/telur/garam di CK yang tercatat minus menyeret seluruh menu jadi
  // "sisa -104" — padahal beras tidak pernah jadi alasan menu tidak bisa
  // dijual. Yang benar-benar membatasi hanya barang yang harus DIPRODUKSI CK
  // lebih dulu.
  if (!/b\.product_type = 'semi'/.test(F6.isi)) {
    salah(
      `${F6.berkas}: sisa porsi dihitung dari SELURUH bahan, bukan hanya bahan setengah jadi. Stok beras/telur/garam ` +
        'yang tercatat minus akan menyeret seluruh menu jadi minus — angka yang terlihat seperti kesalahan sistem, ' +
        'padahal bahan itu memang bisa dibeli mendadak dan tidak pernah membatasi penjualan.'
    );
  }
  // Resep belum ada -> null, BUKAN 0. Nol berarti "habis", dan itu kebohongan
  // tentang menu yang stoknya tidak pernah dihitung.
  if (!/when r\.id is null or coalesce\(r\.yield_qty, 0\) <= 0 then null/.test(F6.isi)) {
    salah(`${F6.berkas}: menu tanpa resep tidak lagi mengembalikan null. Menampilkannya sebagai 0 adalah kebohongan tentang menu yang stoknya memang tidak pernah dihitung.`);
  }
  // Sisa 0/minus TIDAK boleh menyaring menunya keluar.
  if (/sisa[\s\S]{0,60}>\s*0/.test(F6.isi.slice(F6.isi.indexOf('where p.business_unit_id')))) {
    salah(
      `${F6.berkas}: menu bersisa 0 atau minus disaring keluar. Stok di sistem adalah catatan, bukan kenyataan — ` +
        'menyembunyikan menunya berarti menolak pembeli yang sedang berdiri di depan kasir karena sebaris data yang belum dibetulkan.'
    );
  }
}


// ---------------------------------------------------------------
// 9. Centangnya ada DI LAYAR MENU — tempat orang mencarinya.
// ---------------------------------------------------------------
//
// Versi pertama menaruhnya hanya di Master Produk, sementara pesan di POS
// menunjuk ke layar Menu. Yang membukanya menyimpulkan fiturnya belum ada.
const relMenu = 'js/modules/menu/menu.admin.page.js';
const isiMenu = baca(relMenu);
if (isiMenu) {
  // Dicocokkan pada PEMANGGILANNYA, bukan definisinya: `function
  // blokPos(menuId)` tetap ada walaupun bloknya tidak pernah digambar, dan
  // audit yang membaca definisi akan hijau pada layar yang kosong.
  if (!/blokOutlet\(menuId\) \+ blokPos\(menuId\)/.test(isiMenu) || !/class="pos-tampil"/.test(isiMenu)) {
    salah(
      `${relMenu}: centang "Tampilkan di POS" tidak ada di layar Menu. Di sinilah orang mencarinya — ia duduk tepat ` +
        'di bawah "Dijual di outlet mana", yang paling mudah tertukar dengannya.'
    );
  }
  if (!/setTampilPos\(menuId, mau\)/.test(isiMenu)) {
    salah(`${relMenu}: centang POS tidak menyimpan apa pun.`);
  }
  // Centang yang gagal disimpan harus DIKEMBALIKAN. Membiarkannya menyala
  // adalah layar yang berbohong: orangnya pergi yakin sudah mengatur sesuatu.
  if (!/e\.target\.checked = !mau;/.test(isiMenu)) {
    salah(`${relMenu}: centang POS tidak dikembalikan saat penyimpanannya gagal — layarnya menampilkan keadaan yang tidak pernah tersimpan.`);
  }
}

const relProdSvc = 'js/modules/product/product.service.js';
const isiProdSvc = baca(relProdSvc);
if (isiProdSvc && !/\.select\('id'\);[\s\S]{0,200}hanya Admin BU yang bisa mengatur tampil di POS/.test(isiProdSvc)) {
  salah(
    `${relProdSvc}: \`setTampilPos\` tidak memeriksa jumlah baris yang berubah. PostgREST tidak menganggap penolakan ` +
      'RLS sebagai error — UPDATE yang ditolak pulang sukses dengan nol baris, dan centangnya tetap menyala seolah tersimpan.'
  );
}


// ---------------------------------------------------------------
// 10. Resep cadangan dua arah (0207).
// ---------------------------------------------------------------
//
// Cadangan satu arah membuat outlet `central_kitchen` — yang mencari resep
// 'standalone' — tidak menemukan apa pun untuk menu yang hanya punya resep
// 'served_by_ck'. Akibatnya `record_sales` tidak menulis satu pun
// `stock_movements`, dan satu-satunya pemberitahuan adalah toast enam detik.
const RP = fungsiEfektif('resep_penjualan');
if (!RP.isi) {
  salah('`resep_penjualan` tidak ditemukan di satu pun migration.');
} else {
  if (!/v_cadangan := case when v_mode = 'served_by_ck' then 'standalone' else 'served_by_ck' end;/.test(RP.isi)) {
    salah(
      `${RP.berkas}: cadangan resep tidak lagi dua arah. Outlet yang mencari mode 'standalone' dan tidak menemukannya ` +
        'akan berhenti memotong stok sama sekali — tanpa galat, dan selisihnya baru ketahuan saat opname.'
    );
  }
  // Pemilihan mode dari peran outlet tidak boleh ikut hilang.
  // ============ CENTRAL KITCHEN MEMAKAI RESEP "DILAYANI CK" (0209) ============
  //
  // Kalau CK kembali mengutamakan 'standalone', ia bekerja hanya selama resep
  // standalone-nya KOSONG — dan kekosongan itu memang direncanakan diisi
  // sebagai persiapan perubahan mode. Pada hari ia diisi, penjualan berpindah
  // takaran tanpa satu pun galat.
  if (!/v_role in \('served_by_ck', 'central_kitchen'\)/.test(RP.isi)) {
    salah(
      `${RP.berkas}: outlet \`central_kitchen\` tidak lagi mengutamakan resep "Dilayani CK". Ia akan bekerja hanya ` +
        'selama resep standalone-nya kosong — dan begitu resep itu diisi (yang memang direncanakan), penjualan ' +
        'berpindah takaran diam-diam: BAHAN tidak berkurang, bahan mentah berkurang padahal tidak dipakai.'
    );
  }
  // Disebut satu per satu, bukan "selain standalone": peran keempat yang
  // ditambahkan kelak harus jatuh ke bawaan, bukan ikut terseret.
  if (/v_role <> 'standalone'/.test(RP.isi) || /not in \('standalone'\)/.test(RP.isi)) {
    salah(`${RP.berkas}: mode dipilih lewat pengecualian. Peran baru yang ditambahkan kelak akan ikut terseret ke 'served_by_ck' tanpa ada yang memutuskannya.`);
  }
  // `production` adalah resep PEMBUATAN barang setengah jadi. Memakainya saat
  // menjual memotong bahan mentah untuk menu yang menjual barang jadi.
  if (/'production'/.test(RP.isi)) {
    salah(`${RP.berkas}: mode 'production' ikut dipakai sebagai resep penjualan — bahan mentahnya akan terpotong dua kali.`);
  }
}

console.log(gagal ? `\n❌ audit-kanal-penjualan: ${gagal} masalah` : '\n✅ audit-kanal-penjualan: bersih');
process.exit(gagal ? 1 : 0);
