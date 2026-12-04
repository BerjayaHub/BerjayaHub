/**
 * AUDIT: menambah penjualan yang terlewat (0193).
 *
 * ============ YANG DIJAGA ============
 *
 * 1. HARGA DARI TANGGAL KEJADIANNYA.
 *    Memakai harga hari ini untuk penjualan bulan lalu menggeser omzet
 *    periode yang sudah ditutup — laporan yang sudah dicetak dan dibaca orang
 *    berubah sendiri, dan selisihnya tidak bisa dijelaskan oleh satu pun baris
 *    di layar mana pun.
 *
 * 2. STOK BAHAN IKUT TERPOTONG.
 *    Menambal omzet tanpa memotong bahan melahirkan selisih BARU: bahan yang
 *    benar-benar terpakai tetap terhitung ada, dan opname berikutnya menemukan
 *    kurang tanpa sebab yang bisa ditunjuk.
 *
 * 3. BARISNYA MENANDAI DIRI SENDIRI.
 *    Tanpa `susulan_alasan`, penjualan yang ditambahkan admin tiga minggu
 *    kemudian tidak bisa dibedakan dari yang dicatat staff hari itu — dan
 *    "kok omzet Selasa berubah" tidak punya jawaban di mana pun.
 *
 * 4. TOMBOLNYA ADA DAN TERHUBUNG.
 *    RPC tanpa tombol sama saja dengan tidak ada: wewenangnya sudah ada di
 *    database sejak 0101 untuk KOREKSI, dan tetap tidak terpakai selama tidak
 *    ada baris yang bisa ditekan. Itu persis keadaan yang dilaporkan.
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

const bacaKode = (rel, penanda) => {
  const asli = baca(rel);
  if (!asli) return null;
  const kode = tanpaKomentar(asli);
  const pesan = periksaKewarasan(asli, kode, penanda);
  if (pesan) {
    salah(`${rel}: ${pesan} — audit ini tidak bisa dipercaya untuk berkas itu.`);
    return null;
  }
  return kode;
};

const tanpaKomentarSql = (sql) =>
  sql
    .split('\n')
    .map((b) => (b.trim().startsWith('--') ? '' : b))
    .join('\n');

const MIG = 'supabase/migrations/0193_penjualan_susulan.sql';
const MIG194 = 'supabase/migrations/0194_pesan_harga_belum_berlaku.sql';
const HARGA_PAGE = 'js/modules/menu/harga-outlet.admin.js';
const HARGA_SVC = 'js/modules/menu/harga-outlet.service.js';
const PAGE = 'js/modules/sales/sales.admin.page.js';
const SVC = 'js/modules/sales/sales.service.js';
const TES = 'tools/test-migrasi-0193.mjs';

if (!fs.existsSync(path.join(AKAR, TES))) salah(`${TES} tidak ada — aturannya tidak pernah dijalankan.`);

const mentah = baca(MIG);
const sql = mentah ? tanpaKomentarSql(mentah) : null;
if (sql) {
  const i = sql.indexOf('function catat_penjualan_susulan(');
  const f = i < 0 ? '' : sql.slice(i, sql.indexOf('\n$$;', i));
  if (!f) {
    salah(`${MIG}: \`catat_penjualan_susulan\` tidak ada.`);
  } else {
    // ---- 1. HARGA DARI TANGGALNYA ----
    if (!/harga_outlet_aktif\(p_outlet, p_product, p_date\)/.test(f)) {
      salah(`${MIG}: harga tidak diambil dari tanggal kejadiannya — menambal satu menu bulan lalu akan menggeser omzet periode yang sudah ditutup, dan selisihnya tidak bisa dijelaskan baris mana pun.`);
    }
    if (!/Harga jual belum disetting/.test(f)) {
      salah(`${MIG}: menu tanpa harga tidak ditolak — barisnya masuk beromzet nol, dan nol terlihat persis seperti menu yang memang gratis.`);
    }
    // ---- 2. STOK ----
    if (!/resep_penjualan\(p_outlet, p_product\)/.test(f) || !/insert into stock_movements/.test(f)) {
      salah(`${MIG}: stok bahan tidak ikut terpotong — omzetnya tertambal dan selisih stoknya baru ketahuan saat opname, tanpa sebab yang bisa ditunjuk.`);
    }
    if (!/-\(r\.qty \* p_qty \/ v_recipe\.yield_qty\)/.test(f)) {
      salah(`${MIG}: pemakaian bahan tidak dikalikan qty — 10 porsi memotong bahan sebanyak 1 porsi, dan stoknya tetap terlihat wajar.`);
    }
    // ---- 3. JEJAK ----
    if (!/susulan_alasan, susulan_at, susulan_by/.test(f) || !/v_alasan, now\(\), v_uid/.test(f)) {
      salah(`${MIG}: barisnya tidak menandai diri sebagai susulan — tidak bisa dibedakan dari yang dicatat staff hari itu.`);
    }
    if (!/Alasan wajib diisi untuk penjualan tanggal lampau/.test(f)) {
      salah(`${MIG}: alasan tidak wajib untuk tanggal lampau.`);
    }
    // ---- Penjagaan dasar ----
    if (!/is_bu_admin\(v_uid, p_bu\)/.test(f)) salah(`${MIG}: wewenangnya tidak dibatasi Admin BU.`);
    if (!/p_date > v_hari_ini/.test(f)) salah(`${MIG}: tanggal masa depan tidak ditolak.`);
    if (!/p_qty is null or p_qty <= 0/.test(f)) salah(`${MIG}: qty nol/minus tidak ditolak.`);
    if (!/o\.business_unit_id = p_bu/.test(f)) salah(`${MIG}: outlet BU lain tidak ditolak.`);
    if (!/p\.business_unit_id = p_bu/.test(f)) salah(`${MIG}: menu BU lain tidak ditolak.`);
  }
  if (!/alter table sales add column if not exists susulan_alasan/.test(sql)) {
    salah(`${MIG}: kolom \`susulan_alasan\` tidak ditambahkan.`);
  }
}

// =====================================================================
// LAYAR
// =====================================================================
const page = bacaKode(PAGE, ['gambarTransaksi', 'dialogSusulan']);
if (page) {
  if (!/id="sr-susulan"/.test(page)) {
    salah(`${PAGE}: tombol "Catat penjualan yang terlewat" tidak ada — RPC tanpa tombol sama saja dengan tidak ada.`);
  }
  // PEMANGGILANNYA, bukan definisinya: `async function dialogSusulan({ ... })`
  // memakai daftar parameter yang tertulis persis sama, jadi pola tanpa `=>`
  // tetap cocok walau tombolnya sudah tidak terhubung ke apa pun.
  if (!/=>\s*dialogSusulan\(\{ businessUnitId, outlets, state, muatUlang \}\)/.test(page)) {
    salah(`${PAGE}: tombolnya tidak terhubung ke dialognya — tombol yang diam saat diklik terbaca seperti aplikasi yang hang.`);
  }
  // Baris susulan menandai dirinya DI TABEL, bukan cuma di database.
  if (!/susulan_alasan[\s\S]{0,200}dicatat susulan/.test(page)) {
    salah(`${PAGE}: baris susulan tidak ditandai di tabel — yang membacanya tidak bisa membedakannya dari catatan staff hari itu.`);
  }
  // Alasan lampau dicegat di layar juga: penolakan yang baru datang sesudah
  // Simpan membuat enam kotak yang sudah diisi terasa sia-sia.
  if (!/tanggal < hariIni && !String\(form\.elements\.alasan\.value \?\? ''\)\.trim\(\)/.test(page)) {
    salah(`${PAGE}: alasan untuk tanggal lampau tidak dicegat di layar — orangnya baru tahu sesudah mengisi seluruh form.`);
  }
  // ============ LINGKUPNYA DIOPER, BUKAN DIBACA DARI ATAS ============
  //
  // `gambarTransaksi` fungsi tingkat berkas: ia tidak melihat variabel milik
  // `renderSalesAdminPage`. Inilah bug yang dilaporkan.
  if (!/async function gambarTransaksi\([^)]*\{ bolehKoreksi/.test(page)) {
    salah(`${PAGE}: \`gambarTransaksi\` tidak menerima \`bolehKoreksi\` sebagai parameter — membacanya dari lingkup atas adalah ReferenceError saat tabnya dibuka.`);
  }
}

const svc = bacaKode(SVC, ['catatPenjualanSusulan', 'ubahPenjualan']);
if (svc) {
  if (!/rpc\('catat_penjualan_susulan'/.test(svc)) {
    salah(`${SVC}: penjualan susulan tidak lewat RPC-nya sendiri — jalur \`record_sales\` milik Staff App tidak merekam sebab apa pun.`);
  }
  if (!/susulan_alasan/.test(svc)) {
    salah(`${SVC}: \`susulan_alasan\` tidak ikut diambil — penandanya ada di database tapi tidak pernah sampai ke layar.`);
  }
}

// =====================================================================
// 0194 — PENOLAKAN YANG MENUNJUK JALAN KELUARNYA
// =====================================================================
//
// Penolakannya benar; kalimatnyalah yang membuat orang mentok. "Isi di Menu >
// Harga per Outlet" mengirimnya ke layar yang harganya SUDAH terisi — yang
// perlu diubah tanggal mulainya, dan tombolnya dulu tidak ada.
const m194 = baca(MIG194);
const s194 = m194 ? tanpaKomentarSql(m194) : null;
if (s194) {
  const i = s194.indexOf('function catat_penjualan_susulan(');
  const f = i < 0 ? '' : s194.slice(i, s194.indexOf('\n$$;', i));
  if (!f) {
    salah(`${MIG194}: fungsinya tidak ditulis ulang di sini.`);
  } else {
    if (!/baru berlaku sejak/.test(f)) {
      salah(`${MIG194}: pesan penolakan tidak menyebut sejak kapan harganya berlaku — tanpa tanggal itu, orangnya tidak tahu seberapa jauh harus memundurkannya.`);
    }
    if (!/Perbaiki/.test(f) || !/Berlaku mulai/.test(f)) {
      salah(`${MIG194}: pesan penolakan tidak menunjuk tombol yang menyelesaikannya — "isi harga" mengirim orang ke layar yang sudah terisi, lalu ia kembali tanpa jalan.`);
    }
    // Dua keadaan, dua kalimat: menu yang BELUM pernah punya harga memang
    // jawabannya "isi harganya".
    if (!/belum disetting untuk outlet ini pada tanggal itu/.test(f)) {
      salah(`${MIG194}: kalimat untuk menu yang benar-benar belum berharga ikut hilang.`);
    }
    // Versi 0194 inilah yang BERLAKU di database — ia menimpa 0193. Jadi
    // aturan intinya diperiksa DI SINI juga, bukan cuma di berkas 0193:
    // memeriksa berkas yang sudah ditimpa sama saja dengan tidak memeriksa.
    if (!/harga_outlet_aktif\(p_outlet, p_product, p_date\)/.test(f)) {
      salah(`${MIG194}: harga tidak diambil dari tanggal kejadiannya — berkas inilah yang berlaku, karena ia menimpa 0193.`);
    }
    if (!/-\(r\.qty \* p_qty \/ v_recipe\.yield_qty\)/.test(f)) {
      salah(`${MIG194}: pemakaian bahan tidak dikalikan qty di versi yang berlaku.`);
    }
    if (!/order by effective_from\s*\n?\s*limit 1/.test(f)) {
      salah(`${MIG194}: harga TERAWAL tidak dicari — pesannya tidak bisa menyebut sejak kapan harganya berlaku.`);
    }
    // Harga terawal itu HANYA untuk menyusun kalimat. Dipakai sebagai harga
    // pengganti, penjualan tanggal 3 akan masuk memakai harga yang belum
    // berlaku — dan omzet periode lama bergeser tanpa ada yang memintanya.
    if (/v_harga := .*v_harga_awal|selling_price := v_harga_awal/.test(f)) {
      salah(`${MIG194}: harga terawal dipakai sebagai pengganti — penolakannya hilang, dan omzet periode lama bergeser diam-diam.`);
    }
  }
  if (!/Migration 0193 belum dijalankan/.test(s194)) {
    salah(`${MIG194}: tidak memeriksa bahwa 0193 sudah dijalankan.`);
  }
}

// ---- Tanggal mulai harga bisa dimundurkan ----
const hargaSvc = bacaKode(HARGA_SVC, ['perbaikiHarga', 'pasangHargaBaru']);
if (hargaSvc) {
  const i = hargaSvc.indexOf('export async function perbaikiHarga(');
  const f = i < 0 ? '' : hargaSvc.slice(i, hargaSvc.indexOf('\n}', i));
  if (!/effective_from: effectiveFrom/.test(f)) {
    salah(`${HARGA_SVC}: \`perbaikiHarga\` tidak bisa mengubah tanggal mulai — harga yang telat didaftarkan mengunci penjualan tanggal sebelumnya selamanya.`);
  }
  // Dikirim HANYA kalau diisi: `null` melanggar `not null` dan menggagalkan
  // perbaikan harga biasa.
  if (!/\.\.\.\(effectiveFrom \? \{ effective_from: effectiveFrom \} : \{\}\)/.test(f)) {
    salah(`${HARGA_SVC}: tanggal mulai dikirim tanpa syarat — \`null\` akan menggagalkan perbaikan harga yang tidak menyentuh tanggalnya.`);
  }
}

const hargaPage = bacaKode(HARGA_PAGE, ['bukaPerbaiki', 'bukaUbahHarga']);
if (hargaPage) {
  const i = hargaPage.indexOf('async function bukaPerbaiki(');
  const f = i < 0 ? '' : hargaPage.slice(i, hargaPage.indexOf('\n}', i));
  if (!/name: 'effective_from'/.test(f)) {
    salah(`${HARGA_PAGE}: dialog Perbaiki tidak punya kotak "Berlaku mulai" — satu-satunya jalan membetulkan harga yang telat didaftarkan tidak ada di layar mana pun.`);
  }
  // MUNDUR saja: memajukannya membuat penjualan yang sudah dicatat di antara
  // dua tanggal itu kehilangan harga yang melandasinya.
  if (!/nilai\.effective_from > mulaiLama/.test(f)) {
    salah(`${HARGA_PAGE}: tanggal mulai boleh dimajukan — penjualan yang sudah tercatat di antara dua tanggal itu kehilangan harga yang melandasinya, dan laporan menemukan lubang yang tidak bisa dijelaskan.`);
  }
  if (!/effectiveFrom: nilai\.effective_from/.test(f)) {
    salah(`${HARGA_PAGE}: tanggalnya tidak ikut dikirim — kotaknya ada, isinya tidak pernah sampai ke server.`);
  }
}

console.log('');
if (gagal === 0) console.log('Audit penjualan susulan bersih. ✅');
else console.error(`${gagal} masalah ditemukan.`);
process.exit(gagal === 0 ? 0 : 1);
