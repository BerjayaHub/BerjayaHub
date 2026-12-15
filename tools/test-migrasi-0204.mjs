/**
 * MIGRATION 0204 — KANAL PENJUALAN.
 *
 *   §1 Perilaku LAMA dibuktikan dulu: tanpa kanal, semuanya memakai harga dasar.
 *   §2 Kanal "langsung" terbuat sendiri; GoFood/GrabFood TIDAK.
 *   §3 Harga per kanal didahulukan, dan jatuh ke harga dasar kalau tidak ada.
 *   §4 Harga GoFood masuk TIDAK menutup harga dasar (jebakan trigger 0096).
 *   §5 Komisi tersalin ke barisnya; omzet bersih ikut terhitung.
 *   §6 Omzet bersih IKUT BERUBAH saat revenue dikoreksi (kolom turunan).
 *   §7 Kanal salah ketik DITOLAK, tidak diam-diam jatuh ke harga dasar.
 *   §8 Wewenang & kewarasan `atur_kanal`.
 *   §9 Kanal milik BU lain tidak bisa menempel di harga maupun penjualan.
 */
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let gagal = 0, n = 0;
const cek = (nama, dapat, harap) => {
  n++;
  if (JSON.stringify(dapat) !== JSON.stringify(harap)) {
    gagal++;
    console.error(`❌ ${nama}\n   dapat : ${JSON.stringify(dapat)}\n   harap : ${JSON.stringify(harap)}`);
  }
};
const benar = (nama, syarat, ket = '') => { n++; if (!syarat) { gagal++; console.error(`❌ ${nama}${ket ? ' — ' + ket : ''}`); } };

const db = new PGlite();
const q = (sql, p) => db.query(sql, p);
const satu = async (sql, p) => (await q(sql, p)).rows[0];
const jadi = (uid) => q(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
const galat = async (sql, p) => { try { await q(sql, p); return null; } catch (e) { return String(e.message ?? e); } };
const num = (v) => (v === null || v === undefined ? v : Number(v));

await db.exec(`
  create role authenticated;
  create schema if not exists auth;
  create or replace function auth.uid() returns uuid language sql stable as $x$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $x$;

  create table business_units (id uuid primary key default gen_random_uuid(), name text);
  create table outlets (
    id uuid primary key default gen_random_uuid(), business_unit_id uuid references business_units(id),
    name text, outlet_role text default 'outlet', allow_sales boolean default true);
  create table user_profiles (id uuid primary key, full_name text);
  create table products (id uuid primary key default gen_random_uuid(), business_unit_id uuid, name text);

  create table outlet_menu_prices (
    id uuid primary key default gen_random_uuid(),
    business_unit_id uuid not null references business_units(id) on delete cascade,
    outlet_id uuid not null references outlets(id) on delete cascade,
    product_id uuid not null references products(id) on delete cascade,
    selling_price numeric not null,
    packaging_cost numeric not null default 0,
    fee_online_percent numeric not null default 0,
    promo_percent numeric not null default 0,
    effective_from date not null,
    effective_to date,
    is_available boolean not null default true,
    notes text, created_by uuid, created_at timestamptz not null default now());
  create index idx_omp_cari on outlet_menu_prices(outlet_id, product_id, effective_from desc);

  create table sales_submissions (
    id uuid primary key, business_unit_id uuid, outlet_id uuid, sale_date date,
    item_count int not null default 0, total_revenue numeric not null default 0,
    created_by uuid, created_at timestamptz not null default now());

  create table sales (
    id uuid primary key default gen_random_uuid(),
    business_unit_id uuid, outlet_id uuid, sale_date date,
    product_id uuid references products(id), qty numeric,
    unit_price numeric, revenue numeric,
    created_by uuid, submission_id uuid, created_at timestamptz not null default now());

  create table recipes (id uuid primary key default gen_random_uuid(), outlet_id uuid, product_id uuid, yield_qty numeric default 1);
  create table recipe_items (id uuid primary key default gen_random_uuid(), recipe_id uuid, ingredient_product_id uuid, qty numeric);
  create table stock_movements (
    id uuid primary key default gen_random_uuid(), business_unit_id uuid, outlet_id uuid, product_id uuid,
    movement_type text, qty_delta numeric, sale_id uuid, notes text, created_by uuid,
    created_at timestamptz not null default now());

  create or replace function has_bu_scope(p_uid uuid, p_bu uuid) returns boolean language sql stable as $x$ select true $x$;
  create or replace function is_bu_admin(p_uid uuid, p_bu uuid) returns boolean language sql stable as $x$
    select coalesce((select full_name = 'Admin' from user_profiles where id = p_uid), false) $x$;
  create or replace function resep_penjualan(p_outlet uuid, p_product uuid) returns recipes language sql stable as $x$
    select * from recipes where outlet_id = p_outlet and product_id = p_product limit 1 $x$;

  -- Versi SEBELUM 0204, supaya §1 benar-benar menguji perilaku lamanya.
  create or replace function harga_outlet_aktif(p_outlet uuid, p_product uuid, p_tanggal date)
  returns outlet_menu_prices language sql stable as $x$
    select * from outlet_menu_prices
     where outlet_id = p_outlet and product_id = p_product
       and effective_from <= p_tanggal and (effective_to is null or effective_to >= p_tanggal)
     order by effective_from desc limit 1 $x$;
`);

// Trigger & record_sales versi lama (0096/0108) — dibangun seadanya tapi
// SEPERTI aslinya pada bagian yang diuji: penutupan harga lama per
// (outlet, produk), tanpa kanal.
await db.exec(`
  create or replace function omp_jaga_rentang() returns trigger language plpgsql as $x$
  begin
    if tg_op = 'INSERT' then
      update outlet_menu_prices set effective_to = new.effective_from - 1
       where outlet_id = new.outlet_id and product_id = new.product_id
         and effective_to is null and effective_from < new.effective_from;
    end if;
    return new;
  end $x$;
  create trigger trg_omp_rentang before insert or update on outlet_menu_prices
    for each row execute function omp_jaga_rentang();
`);

const BU = (await satu(`insert into business_units (name) values ('Cafe') returning id`)).id;
const BU2 = (await satu(`insert into business_units (name) values ('Bengkel') returning id`)).id;
const OUT = (await satu(`insert into outlets (business_unit_id, name) values ($1,'CK Tangerang') returning id`, [BU])).id;
const ADMIN = '11111111-1111-1111-1111-111111111111';
const STAFF = '22222222-2222-2222-2222-222222222222';
await q(`insert into user_profiles (id, full_name) values ($1,'Admin'),($2,'Risma')`, [ADMIN, STAFF]);

const AYAM = (await satu(`insert into products (business_unit_id, name) values ($1,'Ayam Kecombrang') returning id`, [BU])).id;
const BAHAN = (await satu(`insert into products (business_unit_id, name) values ($1,'BAHAN AYAM KECOMBRANG') returning id`, [BU])).id;
const RES = (await satu(`insert into recipes (outlet_id, product_id, yield_qty) values ($1,$2,1) returning id`, [OUT, AYAM])).id;
await q(`insert into recipe_items (recipe_id, ingredient_product_id, qty) values ($1,$2,1)`, [RES, BAHAN]);

// Harga dasar: 25.000 (makan di tempat).
await q(
  `insert into outlet_menu_prices (business_unit_id, outlet_id, product_id, selling_price, effective_from)
   values ($1,$2,$3,25000,'2026-01-01')`,
  [BU, OUT, AYAM]
);

const uuid = () => crypto.randomUUID();
await jadi(STAFF);

// ===============================================================
console.log('§1 Perilaku LAMA: semuanya memakai harga dasar');
// ===============================================================
const hargaLama = await satu(`select selling_price from harga_outlet_aktif($1,$2,'2026-03-01')`, [OUT, AYAM]);
cek('§1 harga dasar terbaca', num(hargaLama.selling_price), 25000);

const jalankan = async (b) =>
  db.exec(fs.readFileSync(path.join(AKAR, 'supabase/migrations', b), 'utf8').replace(/notify pgrst[^;]*;/g, ''));
await jalankan('0204_kanal_penjualan.sql');

// ===============================================================
console.log('§2 Kanal yang terbuat sendiri');
// ===============================================================
const kanalAwal = (await q(`select kode from sales_channels where business_unit_id=$1 order by kode`, [BU])).rows.map((r) => r.kode);
cek('§2 hanya "langsung" yang dibuatkan otomatis', kanalAwal, ['langsung']);
cek('§2 BU lain juga dapat "langsung"',
  (await q(`select kode from sales_channels where business_unit_id=$1`, [BU2])).rows.map((r) => r.kode), ['langsung']);
// Kanal berkomisi 0% yang muncul sendiri = keadaan rusak dengan nama baru.
benar('§2 gofood TIDAK dibuat otomatis',
  (await q(`select 1 from sales_channels where kode='gofood'`)).rows.length === 0);

await jadi(ADMIN);
const GOFOOD = (await satu(`select id from atur_kanal($1,'gofood','GoFood',20)`, [BU])).id;
const GRAB = (await satu(`select id from atur_kanal($1,'grabfood','GrabFood',25)`, [BU])).id;
const LANGSUNG = (await satu(`select id from sales_channels where business_unit_id=$1 and kode='langsung'`, [BU])).id;
await jadi(STAFF);

// ===============================================================
console.log('§3 Harga per kanal didahulukan, lalu jatuh ke harga dasar');
// ===============================================================
await q(
  `insert into outlet_menu_prices (business_unit_id, outlet_id, product_id, channel_id, selling_price, effective_from)
   values ($1,$2,$3,$4,32000,'2026-01-01')`,
  [BU, OUT, AYAM, GOFOOD]
);
cek('§3 GoFood memakai harga GoFood',
  num((await satu(`select selling_price from harga_outlet_aktif($1,$2,'2026-03-01',$3)`, [OUT, AYAM, GOFOOD])).selling_price), 32000);
cek('§3 GrabFood (belum punya harga sendiri) jatuh ke harga dasar',
  num((await satu(`select selling_price from harga_outlet_aktif($1,$2,'2026-03-01',$3)`, [OUT, AYAM, GRAB])).selling_price), 25000);
cek('§3 tanpa kanal tetap harga dasar',
  num((await satu(`select selling_price from harga_outlet_aktif($1,$2,'2026-03-01')`, [OUT, AYAM])).selling_price), 25000);

// ===============================================================
console.log('§4 Harga kanal TIDAK menutup harga dasar');
// ===============================================================
// Inilah jebakan trigger 0096: penutupan harga lama per (outlet, produk).
// Kalau ia tidak mengenal kanal, baris GoFood di atas sudah menutup harga
// dasar — dan penjualan langsung ditolak "harga belum disetting" di kasir.
const dasarMasihHidup = await satu(
  `select effective_to from outlet_menu_prices where outlet_id=$1 and product_id=$2 and channel_id is null`,
  [OUT, AYAM]
);
cek('§4 harga dasar masih terbuka', dasarMasihHidup.effective_to, null);

// Harga GoFood BARU menutup harga GoFood lama — bukan harga dasar.
await q(
  `insert into outlet_menu_prices (business_unit_id, outlet_id, product_id, channel_id, selling_price, effective_from)
   values ($1,$2,$3,$4,35000,'2026-06-01')`,
  [BU, OUT, AYAM, GOFOOD]
);
cek('§4 harga GoFood lama tertutup',
  (await satu(`select effective_to from outlet_menu_prices where channel_id=$1 and selling_price=32000`, [GOFOOD])).effective_to
    .toISOString().slice(0, 10), '2026-05-31');
cek('§4 harga dasar TETAP terbuka sesudahnya',
  (await satu(`select effective_to from outlet_menu_prices where outlet_id=$1 and product_id=$2 and channel_id is null`, [OUT, AYAM])).effective_to, null);
cek('§4 dan masih terbaca di tanggal baru',
  num((await satu(`select selling_price from harga_outlet_aktif($1,$2,'2026-07-01')`, [OUT, AYAM])).selling_price), 25000);
cek('§4 GoFood memakai harga terbarunya',
  num((await satu(`select selling_price from harga_outlet_aktif($1,$2,'2026-07-01',$3)`, [OUT, AYAM, GOFOOD])).selling_price), 35000);

// TUMPANG TINDIH YANG SEBENARNYA — mundur ke belakang.
//
// Dugaan pertama tes ini keliru dan layak dicatat: rentang tertutup yang
// dimulai SESUDAH baris terbuka (mis. 10–20 Juni) TIDAK ditolak, karena
// langkah penutupan di trigger (0096) lebih dulu menutup baris terbukanya,
// sehingga saat diperiksa memang sudah tidak ada yang bertindihan. Itu
// perilaku lama dan bukan urusan 0204 — tapi akibatnya nyata: harga kanal
// jadi berlubang sesudah tanggal akhirnya.
//
// Yang betul-betul bertindih adalah rentang yang MUNDUR ke belakang: ia tidak
// memenuhi syarat penutupan (`effective_from <` baris lama), jadi ia sampai ke
// pemeriksaan.
const eTindih = await galat(
  `insert into outlet_menu_prices (business_unit_id, outlet_id, product_id, channel_id, selling_price, effective_from, effective_to)
   values ($1,$2,$3,$4,99000,'2026-03-01','2026-12-31')`, [BU, OUT, AYAM, GOFOOD]);
benar('§4 rentang bertumpang tindih di kanal yang sama ditolak',
  /rentang tanggal tersebut/.test(eTindih ?? ''), eTindih ?? '(tidak ditolak)');
cek('§4 dan harga GoFood yang berlaku tidak bergeser',
  num((await satu(`select selling_price from harga_outlet_aktif($1,$2,'2026-07-01',$3)`, [OUT, AYAM, GOFOOD])).selling_price), 35000);

// ===============================================================
console.log('§5 Komisi tersalin, omzet bersih terhitung');
// ===============================================================
const REF1 = uuid();
const h1 = (await satu(
  `select record_sales($1,$2,'2026-07-01', $3::jsonb, $4, 'gofood') as h`,
  [BU, OUT, JSON.stringify([{ product_id: AYAM, qty: 2 }]), REF1]
)).h;
cek('§5 omzet kotor memakai harga GoFood', num(h1.omzet), 70000);
cek('§5 kanalnya dilaporkan balik', h1.kanal, 'GoFood');
cek('§5 omzet bersih sesudah komisi 20%', num(h1.omzet_bersih), 56000);

const b1 = await satu(`select * from sales where submission_id=$1`, [REF1]);
cek('§5 komisi tersalin ke barisnya', num(b1.komisi_percent), 20);
cek('§5 revenue tetap KOTOR', num(b1.revenue), 70000);
cek('§5 komisi_amount terhitung', num(b1.komisi_amount), 14000);
cek('§5 revenue_bersih terhitung', num(b1.revenue_bersih), 56000);
cek('§5 kanal tersimpan di barisnya', b1.channel_id, GOFOOD);
cek('§5 kanal tersimpan di kirimannya',
  (await satu(`select channel_id from sales_submissions where id=$1`, [REF1])).channel_id, GOFOOD);
cek('§5 stok bahan tetap terpotong',
  num((await satu(`select sum(qty_delta) s from stock_movements where product_id=$1`, [BAHAN])).s), -2);

// Penjualan langsung: harga dasar, tanpa komisi.
const REF2 = uuid();
const h2 = (await satu(
  `select record_sales($1,$2,'2026-07-01', $3::jsonb, $4, 'langsung') as h`,
  [BU, OUT, JSON.stringify([{ product_id: AYAM, qty: 1 }]), REF2]
)).h;
cek('§5 langsung memakai harga dasar', num(h2.omzet), 25000);
cek('§5 langsung tanpa potongan', num(h2.omzet_bersih), 25000);

// Tanpa kanal sama sekali — Staff App yang belum tahu soal kanal.
const REF3 = uuid();
const h3 = (await satu(
  `select record_sales($1,$2,'2026-07-01', $3::jsonb, $4) as h`,
  [BU, OUT, JSON.stringify([{ product_id: AYAM, qty: 1 }]), REF3]
)).h;
cek('§5 tanpa kanal tetap bekerja (harga dasar)', num(h3.omzet), 25000);
cek('§5 tanpa kanal: channel_id kosong',
  (await satu(`select channel_id from sales where submission_id=$1`, [REF3])).channel_id, null);
cek('§5 tanpa kanal: komisi 0',
  num((await satu(`select komisi_percent from sales where submission_id=$1`, [REF3])).komisi_percent), 0);

// ===============================================================
console.log('§6 Omzet bersih ikut berubah saat omzet dikoreksi');
// ===============================================================
// Kolom turunan, bukan diisi fungsi: `ubah_penjualan` (0112) dan
// `hitung_ulang_harga_penjualan` (0202) sama-sama menulis `revenue`, dan yang
// pertama lupa akan menghasilkan kotor baru dengan bersih lama.
await q(`update sales set qty = 3, revenue = unit_price * 3 where id = $1`, [b1.id]);
const b1b = await satu(`select * from sales where id=$1`, [b1.id]);
cek('§6 kotor terbarui', num(b1b.revenue), 105000);
cek('§6 komisi ikut terbarui sendiri', num(b1b.komisi_amount), 21000);
cek('§6 bersih ikut terbarui sendiri', num(b1b.revenue_bersih), 84000);
// Persennya TIDAK ikut berubah walaupun perjanjian platformnya berubah.
await q(`update sales_channels set komisi_percent = 30 where id = $1`, [GOFOOD]);
cek('§6 komisi lama tidak tergeser oleh perjanjian baru',
  num((await satu(`select komisi_percent from sales where id=$1`, [b1.id])).komisi_percent), 20);
await q(`update sales_channels set komisi_percent = 20 where id = $1`, [GOFOOD]);

// ===============================================================
console.log('§7 Kanal salah ketik DITOLAK');
// ===============================================================
const eSalah = await galat(
  `select record_sales($1,$2,'2026-07-01', $3::jsonb, $4, 'gofud')`,
  [BU, OUT, JSON.stringify([{ product_id: AYAM, qty: 1 }]), uuid()]
);
benar('§7 kanal tak dikenal ditolak', /belum terdaftar/.test(eSalah ?? ''), eSalah ?? '');
// Diam-diam jatuh ke harga dasar adalah persis kegagalan yang diperbaiki
// migration ini — pesanan online dihitung memakai harga makan di tempat.
cek('§7 dan tidak ada baris yang terlanjur tertulis',
  (await q(`select 1 from sales where sale_date='2026-07-01' and unit_price=25000 and channel_id is null and submission_id<>$1`, [REF3])).rows.length, 0);

await jadi(ADMIN);
await q(`select atur_kanal($1,'grabfood','GrabFood',25,false)`, [BU]);
await jadi(STAFF);
benar('§7 kanal nonaktif ditolak',
  /dinonaktifkan/.test(await galat(
    `select record_sales($1,$2,'2026-07-01', $3::jsonb, $4, 'grabfood')`,
    [BU, OUT, JSON.stringify([{ product_id: AYAM, qty: 1 }]), uuid()]) ?? ''));

// ===============================================================
console.log('§8 Wewenang & kewarasan atur_kanal');
// ===============================================================
benar('§8 staff biasa ditolak',
  /Admin BU/.test(await galat(`select atur_kanal($1,'shopeefood','ShopeeFood',18)`, [BU]) ?? ''));
await jadi(ADMIN);
benar('§8 kode berspasi ditolak',
  /huruf kecil/.test(await galat(`select atur_kanal($1,'go food','GoFood',20)`, [BU]) ?? ''));
benar('§8 komisi 100% ditolak',
  /0 dan 100/.test(await galat(`select atur_kanal($1,'tes','Tes',100)`, [BU]) ?? ''));
benar('§8 komisi negatif ditolak',
  /0 dan 100/.test(await galat(`select atur_kanal($1,'tes','Tes',-5)`, [BU]) ?? ''));
benar('§8 nama kosong ditolak',
  /Nama kanal/.test(await galat(`select atur_kanal($1,'tes','   ',10)`, [BU]) ?? ''));
// Dipanggil dua kali = memperbarui, bukan menggandakan.
await q(`select atur_kanal($1,'gofood','GoFood',22)`, [BU]);
cek('§8 kanal yang sama diperbarui, bukan digandakan',
  (await q(`select 1 from sales_channels where business_unit_id=$1 and kode='gofood'`, [BU])).rows.length, 1);
cek('§8 komisinya ikut berubah',
  num((await satu(`select komisi_percent from sales_channels where business_unit_id=$1 and kode='gofood'`, [BU])).komisi_percent), 22);
cek('§8 kodenya dirapikan jadi huruf kecil',
  (await satu(`select kode from atur_kanal($1,'  ShopeeFood  ','ShopeeFood',18)`, [BU])).kode, 'shopeefood');

// ===============================================================
console.log('§9 Kanal BU lain tidak bisa menempel');
// ===============================================================
const GOFOOD2 = (await satu(`select id from atur_kanal($1,'gofood','GoFood',20)`, [BU2])).id;
await jadi(STAFF);
benar('§9 harga tidak boleh memakai kanal BU lain',
  /bukan milik Business Unit/.test(await galat(
    `insert into outlet_menu_prices (business_unit_id, outlet_id, product_id, channel_id, selling_price, effective_from)
     values ($1,$2,$3,$4,50000,'2027-01-01')`, [BU, OUT, AYAM, GOFOOD2]) ?? ''));
// Kode yang sama persis di BU lain TIDAK terbaca di BU ini sebagai kanal yang
// sama — pencarian kanal selalu disaring per BU.
const bKanal = await satu(`select channel_id from sales where submission_id=$1`, [REF1]);
cek('§9 kanal yang terpakai memang milik BU ini', bKanal.channel_id, GOFOOD);

await db.close();
console.log(gagal ? `\n❌ test-migrasi-0204: ${gagal}/${n} GAGAL` : `\n✅ test-migrasi-0204: ${n}/${n} lulus`);
process.exit(gagal ? 1 : 0);
