/**
 * MIGRATION 0193 — MENAMBAH PENJUALAN YANG TERLEWAT (PGlite).
 *
 *   §1 Barisnya masuk, omzetnya dari harga TANGGAL ITU, stok bahan terpotong.
 *   §2 Jejaknya: `susulan_alasan` terisi, jadi barisnya bisa dibedakan dari
 *      yang dicatat staff hari itu.
 *   §3 Alasan WAJIB untuk tanggal lampau; hari ini boleh tanpa alasan.
 *   §4 Tanggal masa depan, qty nol/minus, outlet & menu BU lain ditolak.
 *   §5 Wewenang: admin BU saja — staff & admin outlet ditolak.
 *   §6 Harga belum diset -> ditolak, dan tidak menyisakan baris separuh.
 *   §7 Menu tanpa resep tetap masuk, tapi dikatakan stoknya tidak berubah.
 *   §8 Hasilnya bisa dikoreksi & dihapus `ubah_penjualan`/`hapus_penjualan`.
 *   §9 Dijalankan dua kali tetap aman.
 */
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

let gagal = 0;
const cek = (nama, dapat, harap) => {
  const a = typeof dapat === 'number' ? Number(dapat.toFixed(6)) : dapat;
  const b = typeof harap === 'number' ? Number(harap.toFixed(6)) : harap;
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    gagal++;
    console.error(`❌ ${nama}\n   dapat : ${JSON.stringify(a)}\n   harap : ${JSON.stringify(b)}`);
  }
};
const benar = (nama, syarat, ket = '') => {
  if (!syarat) {
    gagal++;
    console.error(`❌ ${nama}${ket ? ' — ' + ket : ''}`);
  }
};

const db = new PGlite();
const q = (sql, params) => db.query(sql, params);
const satu = async (sql, params) => (await q(sql, params)).rows[0];
const sebagai = (uid) => q(`select set_config('request.jwt.claim.sub', $1, false)`, [uid]);
const galat = async (fn) => {
  try {
    await fn();
    return null;
  } catch (e) {
    return e.message ?? String(e);
  }
};

await db.exec(`
  create schema if not exists auth;
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
  $$;

  create table business_units (id uuid primary key default gen_random_uuid(), name text);
  create table outlets (
    id uuid primary key default gen_random_uuid(),
    business_unit_id uuid, name text, outlet_role text default 'standalone', allow_sales boolean default true
  );
  create table user_profiles (id uuid primary key, full_name text);
  create table products (id uuid primary key default gen_random_uuid(), business_unit_id uuid, name text, category text);
  create table recipes (id uuid primary key default gen_random_uuid(), product_id uuid, mode text, yield_qty numeric);
  create table recipe_items (id uuid primary key default gen_random_uuid(), recipe_id uuid, ingredient_product_id uuid, qty numeric);
  create table membership_scopes (user_id uuid, business_unit_id uuid, outlet_id uuid, role text);

  create table sales (
    id uuid primary key default gen_random_uuid(),
    business_unit_id uuid, outlet_id uuid, sale_date date, product_id uuid,
    qty numeric, unit_price numeric, revenue numeric,
    created_by uuid, created_at timestamptz not null default now(), submission_id uuid
  );
  create table sales_submissions (
    id uuid primary key, business_unit_id uuid, outlet_id uuid, sale_date date,
    created_by uuid, item_count int default 0, total_revenue numeric default 0
  );
  create table stock_movements (
    id uuid primary key default gen_random_uuid(),
    business_unit_id uuid, outlet_id uuid, product_id uuid,
    movement_type text, qty_delta numeric, sale_id uuid, notes text,
    created_by uuid, created_at timestamptz not null default now()
  );
  create table outlet_menu_prices (
    id uuid primary key default gen_random_uuid(),
    outlet_id uuid, product_id uuid, selling_price numeric, packaging_cost numeric default 0,
    effective_from date not null default current_date, effective_to date, is_available boolean default true
  );

  create role authenticated;

  create or replace function has_bu_scope(p_uid uuid, p_bu uuid) returns boolean language sql stable as $$
    select exists (select 1 from membership_scopes where user_id = p_uid and business_unit_id = p_bu);
  $$;
  create or replace function has_outlet_scope(p_uid uuid, p_outlet uuid) returns boolean language sql stable as $$
    select exists (select 1 from membership_scopes where user_id = p_uid and outlet_id = p_outlet);
  $$;
  create or replace function is_bu_admin(p_uid uuid, p_bu uuid) returns boolean language sql stable as $$
    select exists (select 1 from membership_scopes where user_id = p_uid and business_unit_id = p_bu and role in ('bu_admin','super_admin'));
  $$;
  -- Tiruan SETIA dari 0096: harga ber-effective-dating. Versi lama di tes ini
  -- mengabaikan tanggal, dan itu membuat seluruh kasus "harga telat
  -- didaftarkan" — yang justru dilaporkan pemakai — tidak bisa diperagakan.
  create or replace function harga_outlet_aktif(p_outlet uuid, p_product uuid, p_date date) returns outlet_menu_prices language sql stable as $$
    select * from outlet_menu_prices
     where outlet_id = p_outlet and product_id = p_product
       and coalesce(is_available, true)
       and effective_from <= p_date
       and (effective_to is null or effective_to >= p_date)
     order by effective_from desc limit 1;
  $$;
`);

const jalankan = async (b) =>
  db.exec(fs.readFileSync(path.join(AKAR, 'supabase/migrations', b), 'utf8').replace(/notify pgrst[^;]*;/g, ''));

await jalankan('0101_ubah_hapus_penjualan.sql');
await jalankan('0112_koreksi_penjualan_berjejak.sql');
await jalankan('0193_penjualan_susulan.sql');
await jalankan('0194_pesan_harga_belum_berlaku.sql');

// =====================================================================
// DATA — Nasi Goreng: 1 porsi = 200 g beras. Harga 25.000.
// =====================================================================
const BU = (await satu(`insert into business_units (name) values ('Cafe') returning id`)).id;
const BU2 = (await satu(`insert into business_units (name) values ('BU Lain') returning id`)).id;
const OUT = (await satu(`insert into outlets (business_unit_id, name) values ($1,'Serpong') returning id`, [BU])).id;
const LUAR = (await satu(`insert into outlets (business_unit_id, name) values ($1,'Cabang BU2') returning id`, [BU2])).id;
const TUTUP = (await satu(
  `insert into outlets (business_unit_id, name, allow_sales) values ($1,'Gudang', false) returning id`, [BU])).id;

const STAFF = '11111111-1111-1111-1111-111111111111';
const ADMIN = '22222222-2222-2222-2222-222222222222';
const ADMOUT = '33333333-3333-3333-3333-333333333333';
await q(`insert into user_profiles (id, full_name) values ($1,'Staff'),($2,'Admin BU'),($3,'Admin Outlet')`, [STAFF, ADMIN, ADMOUT]);
await q(`insert into membership_scopes (user_id, business_unit_id, outlet_id, role) values
  ($1,$4,$5,'staff'), ($2,$4,null,'bu_admin'), ($3,$4,$5,'outlet_admin')`, [STAFF, ADMIN, ADMOUT, BU, OUT]);

const MENU = (await satu(`insert into products (business_unit_id, name) values ($1,'Nasi Goreng') returning id`, [BU])).id;
const BERAS = (await satu(`insert into products (business_unit_id, name) values ($1,'Beras') returning id`, [BU])).id;
const TANPA_RESEP = (await satu(`insert into products (business_unit_id, name) values ($1,'Air Botol') returning id`, [BU])).id;
const TANPA_HARGA = (await satu(`insert into products (business_unit_id, name) values ($1,'Menu Baru') returning id`, [BU])).id;
const MENU_LUAR = (await satu(`insert into products (business_unit_id, name) values ($1,'Menu BU Lain') returning id`, [BU2])).id;

const RESEP = (await satu(
  `insert into recipes (product_id, mode, yield_qty) values ($1,'standalone',1) returning id`, [MENU])).id;
await q(`insert into recipe_items (recipe_id, ingredient_product_id, qty) values ($1,$2,200)`, [RESEP, BERAS]);
// Harga dipasang BERLAKU SEJAK LAMA. Kalau dibiarkan `default current_date`,
// seluruh pemeriksaan "tanggal lampau" di bawah akan gagal oleh sebab yang
// berbeda — harga yang belum berlaku — dan tesnya berhenti menguji hal yang
// dimaksud.
await q(`insert into outlet_menu_prices (outlet_id, product_id, selling_price, effective_from) values
  ($1,$2,25000,'2026-01-01'), ($1,$3,8000,'2026-01-01')`, [OUT, MENU, TANPA_RESEP]);
// ============ HARGANYA SENGAJA DIISI UNTUK KASUS "BU LAIN" ============
//
// Tanpa baris ini, outlet BU lain & menu BU lain tetap ditolak — tapi oleh
// pemeriksaan HARGA, bukan oleh penjagaan BU-nya. Tesnya lalu tetap hijau
// walau penjagaan BU dibuang seluruhnya, dan itu persis jenis tes yang
// terlihat menjaga sesuatu tanpa menjaga apa pun.
await q(`insert into outlet_menu_prices (outlet_id, product_id, selling_price, effective_from) values
  ($1,$2,25000,'2026-01-01'), ($3,$4,30000,'2026-01-01')`, [LUAR, MENU, OUT, MENU_LUAR]);

const hariIni = (await satu(`select (now() at time zone 'Asia/Jakarta')::date d`)).d;
const tgl = (v) => new Date(v).toISOString().slice(0, 10);
const HARI_INI = tgl(hariIni);
const KEMARIN = tgl(new Date(new Date(HARI_INI).getTime() - 864e5));
const BESOK = tgl(new Date(new Date(HARI_INI).getTime() + 864e5));

const susulan = async (o = {}) => {
  const d = { bu: BU, outlet: OUT, tanggal: KEMARIN, produk: MENU, qty: 2, alasan: 'struk tertinggal', ...o };
  return (await satu(`select catat_penjualan_susulan($1,$2,$3::date,$4,$5,$6) as h`,
    [d.bu, d.outlet, d.tanggal, d.produk, d.qty, d.alasan])).h;
};
const stokBeras = async () =>
  Number((await satu(`select coalesce(sum(qty_delta),0) s from stock_movements where product_id=$1`, [BERAS])).s);
const jumlahSales = async () => Number((await satu(`select count(*)::int c from sales`)).c);

// ===============================================================
console.log('§1 Barisnya masuk, omzet & stok benar');
// ===============================================================
await sebagai(ADMIN);
const h1 = await susulan();
cek('§1 menunya disebut balik', h1.menu, 'Nasi Goreng');
cek('§1 omzet = harga × qty', Number(h1.omzet), 50000);
cek('§1 stoknya disesuaikan', h1.stok_disesuaikan, true);
cek('§1 satu bahan terpotong', h1.bahan, 1);
cek('§1 tanggal lampau ditandai', h1.lampau, true);
// Diperiksa lewat STOK, bukan lewat jawabannya: menambal omzet tanpa
// memotong bahan melahirkan selisih baru yang baru ketahuan saat opname.
cek('§1 beras berkurang 400 g', await stokBeras(), -400);
const b1 = await satu(`select * from sales where id=$1`, [h1.id]);
cek('§1 tanggalnya tanggal kejadian', tgl(b1.sale_date), KEMARIN);
cek('§1 pencatatnya tercatat', b1.created_by, ADMIN);
// Baris ini tidak pernah datang dari kiriman staff; mengarang satu akan
// memunculkan entri di riwayat kiriman yang tidak pernah dikirim siapa pun.
cek('§1 tanpa submission_id', b1.submission_id, null);
cek('§1 tidak menambah baris kiriman', Number((await satu(`select count(*)::int c from sales_submissions`)).c), 0);

// ===============================================================
console.log('§2 Jejaknya menandai diri sendiri');
// ===============================================================
cek('§2 alasannya tersimpan', b1.susulan_alasan, 'struk tertinggal');
benar('§2 waktunya tercatat', b1.susulan_at !== null);
cek('§2 pelakunya tercatat', b1.susulan_by, ADMIN);
// Tanpa penanda ini, penjualan yang ditambahkan tiga minggu kemudian tidak
// bisa dibedakan dari yang dicatat staff hari itu.
cek('§2 bukan ditandai sebagai koreksi', b1.dikoreksi_at, null);

// ===============================================================
console.log('§3 Alasan wajib untuk tanggal lampau');
// ===============================================================
const e3 = await galat(() => q(`select catat_penjualan_susulan($1,$2,$3::date,$4,1,null)`, [BU, OUT, KEMARIN, MENU]));
benar('§3 lampau tanpa alasan ditolak', /Alasan wajib/.test(e3 ?? ''), e3 ?? '');
benar('§3 pesannya menyebut sebabnya', /sudah dibaca orang/.test(e3 ?? ''), e3 ?? '');
const e3b = await galat(() => q(`select catat_penjualan_susulan($1,$2,$3::date,$4,1,'   ')`, [BU, OUT, KEMARIN, MENU]));
benar('§3 alasan berisi spasi saja tetap ditolak', /Alasan wajib/.test(e3b ?? ''));
// Hari ini TIDAK wajib: mencatat menu yang baru saja terlewat bukan mengubah
// angka yang sudah dibaca orang.
const h3 = await susulan({ tanggal: HARI_INI, alasan: null });
cek('§3 hari ini boleh tanpa alasan', Number(h3.omzet), 50000);
cek('§3 dan tidak ditandai lampau', h3.lampau, false);

// ===============================================================
console.log('§4 Isian yang ditolak');
// ===============================================================
const sebelum4 = await jumlahSales();
for (const [nama, sql, p] of [
  ['tanggal masa depan', `select catat_penjualan_susulan($1,$2,$3::date,$4,1,'x')`, [BU, OUT, BESOK, MENU]],
  ['qty nol', `select catat_penjualan_susulan($1,$2,$3::date,$4,0,'x')`, [BU, OUT, KEMARIN, MENU]],
  ['qty minus', `select catat_penjualan_susulan($1,$2,$3::date,$4,-5,'x')`, [BU, OUT, KEMARIN, MENU]],
  // Harganya SUDAH diisi di atas, jadi yang menolak di sini cuma penjagaan BU.
  ['outlet BU lain', `select catat_penjualan_susulan($1,$2,$3::date,$4,1,'x')`, [BU, LUAR, KEMARIN, MENU]],
  ['menu BU lain', `select catat_penjualan_susulan($1,$2,$3::date,$4,1,'x')`, [BU, OUT, KEMARIN, MENU_LUAR]],
  ['outlet yang penjualannya dimatikan', `select catat_penjualan_susulan($1,$2,$3::date,$4,1,'x')`, [BU, TUTUP, KEMARIN, MENU]]
]) {
  benar(`§4 ${nama} ditolak`, (await galat(() => q(sql, p))) !== null);
}
cek('§4 tidak satu pun baris tersisa dari penolakan di atas', await jumlahSales(), sebelum4);

// ===============================================================
console.log('§5 Wewenang');
// ===============================================================
await sebagai(STAFF);
const e5 = await galat(() => q(`select catat_penjualan_susulan($1,$2,$3::date,$4,1,'x')`, [BU, OUT, KEMARIN, MENU]));
benar('§5 staff ditolak', /Hanya Admin BU/.test(e5 ?? ''), e5 ?? '');
await sebagai(ADMOUT);
// Admin outlet tidak boleh: ia juga tidak boleh MENGOREKSI tanggal lampau
// (0101), dan pintu yang lebih longgar daripada koreksi tidak masuk akal.
benar('§5 admin outlet ditolak', /Hanya Admin BU/.test(
  (await galat(() => q(`select catat_penjualan_susulan($1,$2,$3::date,$4,1,'x')`, [BU, OUT, KEMARIN, MENU]))) ?? ''));
await sebagai('');
benar('§5 tanpa login ditolak', (await galat(() => q(
  `select catat_penjualan_susulan($1,$2,$3::date,$4,1,'x')`, [BU, OUT, KEMARIN, MENU]))) !== null);
await sebagai(ADMIN);

// ===============================================================
console.log('§6 Harga belum diset');
// ===============================================================
const sebelum6 = await jumlahSales();
const e6 = await galat(() => q(`select catat_penjualan_susulan($1,$2,$3::date,$4,1,'x')`, [BU, OUT, KEMARIN, TANPA_HARGA]));
benar('§6 ditolak', /Harga jual belum disetting/.test(e6 ?? ''), e6 ?? '');
benar('§6 pesannya menyebut menunya', /Menu Baru/.test(e6 ?? ''), e6 ?? '');
benar('§6 dan menunjuk tempat membetulkannya', /Harga per Outlet/.test(e6 ?? ''), e6 ?? '');
cek('§6 tidak meninggalkan baris separuh', await jumlahSales(), sebelum6);

// ===============================================================
console.log('§7 Menu tanpa resep');
// ===============================================================
const stokSebelum7 = await stokBeras();
const h7 = await susulan({ produk: TANPA_RESEP, qty: 3 });
cek('§7 tetap tercatat', Number(h7.omzet), 24000);
// Dikatakan apa adanya: menu tanpa resep menambah omzet tanpa menyentuh stok,
// dan itu BENAR untuk air botolan sekaligus SALAH untuk menu yang resepnya
// belum diisi. Yang tahu bedanya cuma orangnya.
cek('§7 tapi dikatakan stoknya tidak berubah', h7.stok_disesuaikan, false);
cek('§7 nol bahan', h7.bahan, 0);
cek('§7 stok memang tidak bergerak', await stokBeras(), stokSebelum7);

// ===============================================================
console.log('§8 Hasilnya bisa dikoreksi & dihapus seperti biasa');
// ===============================================================
// Diukur sebagai SELISIH, bukan angka mutlak: baris susulan lain di §3 & §7
// juga menggerakkan stok, dan angka mutlak membuat tes ini pecah tiap kali
// ada pemeriksaan baru ditambahkan di atasnya.
const stokSebelum8 = await stokBeras();
await q(`select ubah_penjualan($1,5,'salah hitung')`, [h1.id]);
const b8 = await satu(`select qty, revenue, qty_awal, dikoreksi_alasan, susulan_alasan from sales where id=$1`, [h1.id]);
cek('§8 jumlahnya berubah', Number(b8.qty), 5);
cek('§8 omzetnya ikut', Number(b8.revenue), 125000);
// Jejak SUSULAN tidak terhapus oleh koreksi: keduanya fakta yang berbeda —
// barisnya ditambahkan belakangan, DAN jumlahnya pernah dibetulkan.
cek('§8 jejak susulannya tetap', b8.susulan_alasan, 'struk tertinggal');
cek('§8 jejak koreksinya ikut', b8.dikoreksi_alasan, 'salah hitung');
// Semula 2 porsi (400 g), jadi 5 porsi (1000 g): bertambah 600 g terpakai.
cek('§8 stok ikut dikoreksi (+600 g terpakai)', (await stokBeras()) - stokSebelum8, -600);
await q(`select hapus_penjualan($1,'batal')`, [h1.id]);
cek('§8 barisnya hilang', Number((await satu(`select count(*)::int c from sales where id=$1`, [h1.id])).c), 0);
// Dihapus = SELURUH 1000 g dikembalikan, bukan cuma 600 g terakhirnya.
cek('§8 seluruh pemakaiannya dikembalikan', (await stokBeras()) - stokSebelum8, 400);

// ===============================================================
console.log('§9 Dijalankan dua kali tetap aman');
// ===============================================================
const n9 = await jumlahSales();
// KEDUANYA, berurutan — itu yang terjadi kalau seseorang menjalankan ulang
// seluruh folder migrasi. Menjalankan 0193 sendirian akan menimpa fungsi
// versi 0194 dengan versi lamanya, tanpa satu pun galat: persis jebakan
// urutan yang sama dengan yang sudah menggigit di 0189 -> 0191.
await jalankan('0193_penjualan_susulan.sql');
await jalankan('0194_pesan_harga_belum_berlaku.sql');
cek('§9 datanya tidak berubah', await jumlahSales(), n9);
await sebagai(ADMIN);
benar('§9 masih bisa dipakai', Number((await susulan({ tanggal: HARI_INI, alasan: null })).omzet) === 50000);

// ===============================================================
console.log('§10 Harga yang TELAT didaftarkan (0194)');
// ===============================================================
//
// Kasus yang dilaporkan: menunya terjual tanggal 3, harganya baru disetting
// tanggal 4. Penolakannya BENAR — mengarang harga untuk tanggal yang tidak
// punya harga adalah cara omzet periode lama bergeser tanpa diminta. Yang
// salah adalah kalimatnya: ia menyuruh "isi harga" ke layar yang harganya
// SUDAH terisi, lalu orangnya kembali tanpa jalan.
const TELAT = (await satu(`insert into products (business_unit_id, name) values ($1,'Salmon en Croute') returning id`, [BU])).id;
await q(`insert into outlet_menu_prices (outlet_id, product_id, selling_price, effective_from) values ($1,$2,185000,$3::date)`,
  [OUT, TELAT, HARI_INI]);

await sebagai(ADMIN);
const e10 = await galat(() => q(`select catat_penjualan_susulan($1,$2,$3::date,$4,1,'telat')`, [BU, OUT, KEMARIN, TELAT]));
benar('§10 tetap ditolak', e10 !== null);
benar('§10 pesannya menyebut sejak kapan harganya berlaku', /baru berlaku sejak/.test(e10 ?? ''), e10 ?? '');
benar('§10 beserta nama menunya', /Salmon en Croute/.test(e10 ?? ''), e10 ?? '');
benar('§10 dan harganya', /185.000|185000/.test(e10 ?? ''), e10 ?? '');
// INTI 0194: kalimatnya menunjuk TOMBOL yang menyelesaikannya, bukan menyuruh
// mengisi harga yang sudah terisi.
benar('§10 menunjuk tombol Perbaiki', /Perbaiki/.test(e10 ?? ''), e10 ?? '');
benar('§10 dan menyebut "Berlaku mulai"', /Berlaku mulai/.test(e10 ?? ''), e10 ?? '');
benar('§10 TIDAK lagi menyuruh mengisi harga yang sudah ada', !/belum disetting/.test(e10 ?? ''), e10 ?? '');

// Menu yang benar-benar belum punya harga sama sekali tetap mendapat kalimat
// lama — di kasus itu "isi harganya" memang jawabannya.
const e10b = await galat(() => q(`select catat_penjualan_susulan($1,$2,$3::date,$4,1,'x')`, [BU, OUT, KEMARIN, TANPA_HARGA]));
benar('§10 tanpa harga sama sekali: kalimat lama', /belum disetting/.test(e10b ?? ''), e10b ?? '');
benar('§10 dan tidak menyebut Perbaiki', !/Perbaiki/.test(e10b ?? ''), e10b ?? '');

// Sesudah tanggal mulainya dimundurkan — persis yang dilakukan tombol
// Perbaiki — penjualannya bisa dicatat.
await q(`update outlet_menu_prices set effective_from = $1::date where outlet_id=$2 and product_id=$3`, [KEMARIN, OUT, TELAT]);
const h10 = await susulan({ produk: TELAT, qty: 1, alasan: 'harga telat didaftarkan' });
cek('§10 sesudah dimundurkan, penjualannya masuk', Number(h10.omzet), 185000);

console.log(`\n${gagal === 0 ? '✅' : '❌'} test-migrasi-0193: ${gagal === 0 ? 'semua' : gagal + ' GAGAL —'} pemeriksaan`);
process.exit(gagal === 0 ? 0 : 1);
