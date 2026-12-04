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

console.log('');
if (gagal === 0) console.log('Audit penjualan susulan bersih. ✅');
else console.error(`${gagal} masalah ditemukan.`);
process.exit(gagal === 0 ? 0 : 1);
