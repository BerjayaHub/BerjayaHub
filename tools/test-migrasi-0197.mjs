/**
 * 0197 — ORDER SAYUR: JALUR TERPISAH (PGlite).
 *
 *   §1 Dua draft terbuka sekaligus: reguler + sayur, ke CK yang sama.
 *   §2 Tetap tidak boleh dua draft SEJENIS.
 *   §3 Nomornya menyebut jenisnya (SY- vs OR-).
 *   §4 Bahan di luar sub-kategori sayur DITOLAK SERVER, bukan cuma di layar.
 *   §5 Sub-kategori diatur per BU, tidak peduli huruf besar-kecil & spasi.
 *   §6 Order sayur tanpa setelan ditolak dengan menunjuk jalannya.
 *   §7 Wewenang & penjagaan lama tidak ikut longgar.
 *   §8 Dijalankan dua kali tetap aman.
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

await db.exec(`
  create role authenticated;
  create schema if not exists auth;
  create or replace function auth.uid() returns uuid language sql stable as $x$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $x$;

  create table business_units (id uuid primary key default gen_random_uuid(), name text);
  create table outlets (id uuid primary key default gen_random_uuid(), business_unit_id uuid, name text);
  create table user_profiles (id uuid primary key, full_name text);
  create table membership_scopes (id uuid primary key default gen_random_uuid(),
    user_id uuid, business_unit_id uuid, outlet_id uuid, role text);
  create table products (id uuid primary key default gen_random_uuid(),
    business_unit_id uuid, name text, category text, subcategory text,
    product_type text default 'raw', base_unit text, is_active boolean default true);
  create table dispatches (id uuid primary key default gen_random_uuid());
  create table stock_orders (
    id uuid primary key default gen_random_uuid(), code text,
    business_unit_id uuid, from_outlet_id uuid, to_outlet_id uuid,
    status text not null default 'open', notes text,
    created_by uuid, created_at timestamptz default now(),
    handled_by uuid, handled_at timestamptz, reject_reason text, dispatch_id uuid,
    sent_at timestamptz, sent_by uuid);
  alter table stock_orders add constraint stock_orders_status_ck
    check (status in ('draft','open','fulfilled','rejected','cancelled'));
  create table stock_order_items (
    id uuid primary key default gen_random_uuid(),
    order_id uuid references stock_orders(id) on delete cascade,
    product_id uuid, qty numeric);
  create unique index stock_orders_satu_draft
    on stock_orders(from_outlet_id, to_outlet_id) where status = 'draft';

  create or replace function has_bu_scope(p_uid uuid, p_bu uuid) returns boolean
    language sql security definer stable as $x$
      select exists (select 1 from membership_scopes ms where ms.user_id=p_uid
        and (ms.role='super_admin' or ms.business_unit_id=p_bu)) $x$;
  create or replace function has_outlet_scope(p_uid uuid, p_outlet uuid) returns boolean
    language sql security definer stable as $x$
      select exists (select 1 from membership_scopes ms
        where ms.user_id=p_uid
          and (ms.role='super_admin' or ms.outlet_id=p_outlet
               or ms.business_unit_id=(select business_unit_id from outlets where id=p_outlet))) $x$;
  create or replace function is_bu_admin(p_uid uuid, p_bu uuid) returns boolean
    language sql security definer stable as $x$
      select exists (select 1 from membership_scopes ms where ms.user_id=p_uid
        and (ms.role='super_admin' or (ms.role='bu_admin' and ms.business_unit_id=p_bu))) $x$;
`);

const pasang = async (b) =>
  db.exec(fs.readFileSync(path.join(AKAR, 'supabase/migrations', b), 'utf8').replace(/notify pgrst[^;]*;/g, ''));
await pasang('0197_order_sayur_jalur_supplier.sql');

const BU = (await satu(`insert into business_units (name) values ('Cafe') returning id`)).id;
const OUT = (await satu(`insert into outlets (business_unit_id, name) values ($1,'AB Gading Serpong') returning id`, [BU])).id;
const CK = (await satu(`insert into outlets (business_unit_id, name) values ($1,'Central Kitchen') returning id`, [BU])).id;
const ADMIN = '11111111-1111-1111-1111-111111111111';
const STAFF = '22222222-2222-2222-2222-222222222222';
const LUAR = '33333333-3333-3333-3333-333333333333';
await q(`insert into user_profiles (id, full_name) values ($1,'Admin'),($2,'Staff'),($3,'Orang Luar')`, [ADMIN, STAFF, LUAR]);
await q(`insert into membership_scopes (user_id, business_unit_id, outlet_id, role) values
  ($1,$3,null,'bu_admin'), ($2,$3,$4,'staff')`, [ADMIN, STAFF, BU, OUT]);

const produk = async (nama, sub, satuan = 'kg') =>
  (await satu(
    `insert into products (business_unit_id, name, category, subcategory, base_unit)
     values ($1,$2,'Bahan Kitchen',$3,$4) returning id`, [BU, nama, sub, satuan])).id;
const TOMAT = await produk('Tomat', 'fresh food');
const BAYAM = await produk('Bayam', 'Fresh Food');          // ejaan berbeda, sengaja
const BERAS = await produk('Beras', 'dry goods');
const TISU = await produk('Tisu', null);

// ===============================================================
console.log('§5 Setelan sub-kategori');
// ===============================================================
await jadi(ADMIN);
// Spasi tepi & ejaan berbeda sengaja dikirim: daftar ini diketik tangan.
const h5 = (await satu(`select atur_subkategori_sayur($1,$2::text[]) as h`, [BU, ['  fresh food ', 'FRESH FOOD', '']])).h;
cek('§5 duplikat & kosong dibuang', h5.jumlah, 1);
// Produk dicocokkan tanpa peduli huruf besar-kecil: "Fresh Food" ikut.
cek('§5 dua produk fresh food terbaca', h5.produk, 2);
cek('§5 isinya apa adanya seperti diketik', h5.daftar, ['fresh food']);
const daftarProduk = (await q(`select name from produk_sayur($1) order by name`, [BU])).rows.map((r) => r.name);
cek('§5 Beras & Tisu tidak ikut', daftarProduk, ['Bayam', 'Tomat']);
await jadi(STAFF);
benar('§5 staff tidak bisa mengaturnya',
  /Hanya Admin BU/.test(await galat(`select atur_subkategori_sayur($1,'{}'::text[])`, [BU]) ?? ''));

// ===============================================================
console.log('§1 Dua draft terbuka sekaligus');
// ===============================================================
await jadi(STAFF);
const REG = (await satu(`select buat_atau_ambil_draft_order($1,$2) as id`, [OUT, CK])).id;
const SAY = (await satu(`select buat_atau_ambil_draft_order($1,$2,'sayur') as id`, [OUT, CK])).id;
benar('§1 keduanya lahir', REG !== SAY && !!REG && !!SAY);
cek('§1 dua draft terbuka di pasangan outlet yang sama',
  Number((await satu(`select count(*)::int c from stock_orders where status='draft' and from_outlet_id=$1`, [OUT])).c), 2);
cek('§1 jenisnya terbaca',
  (await q(`select jenis from stock_orders where from_outlet_id=$1 order by jenis`, [OUT])).rows.map((r) => r.jenis),
  ['reguler', 'sayur']);

// ===============================================================
console.log('§2 Tetap satu draft per jenis');
// ===============================================================
cek('§2 memanggil lagi mengembalikan draft yang sama',
  (await satu(`select buat_atau_ambil_draft_order($1,$2,'sayur') as id`, [OUT, CK])).id, SAY);
cek('§2 reguler juga', (await satu(`select buat_atau_ambil_draft_order($1,$2) as id`, [OUT, CK])).id, REG);
// Penjagaannya di DATABASE, bukan cuma di fungsi: insert langsung pun ditolak.
benar('§2 draft sayur kedua ditolak indeks unik',
  (await galat(
    `insert into stock_orders (business_unit_id, from_outlet_id, to_outlet_id, status, jenis) values ($1,$2,$3,'draft','sayur')`,
    [BU, OUT, CK])) !== null);

// ===============================================================
console.log('§3 Nomornya menyebut jenisnya');
// ===============================================================
const kodeReg = (await satu(`select code from stock_orders where id=$1`, [REG])).code;
const kodeSay = (await satu(`select code from stock_orders where id=$1`, [SAY])).code;
benar('§3 order reguler berawalan OR-', /^OR-/.test(kodeReg), kodeReg);
// Dua dokumen berbeda maksud yang bernomor sepola adalah cara keduanya
// tertukar saat disebut lewat WhatsApp.
benar('§3 order sayur berawalan SY-', /^SY-/.test(kodeSay), kodeSay);

// ===============================================================
console.log('§4 Bahan di luar daftar ditolak SERVER');
// ===============================================================
await q(`insert into stock_order_items (order_id, product_id, qty) values ($1,$2,3)`, [SAY, TOMAT]);
cek('§4 bahan fresh food masuk',
  Number((await satu(`select count(*)::int c from stock_order_items where order_id=$1`, [SAY])).c), 1);
const e4 = await galat(`insert into stock_order_items (order_id, product_id, qty) values ($1,$2,5)`, [SAY, BERAS]);
benar('§4 Beras ditolak', /bukan bahan yang boleh masuk Order Sayur/.test(e4 ?? ''), e4 ?? '');
benar('§4 pesannya menunjuk jalan yang benar', /order reguler/.test(e4 ?? ''), e4 ?? '');
// Order REGULER tidak ikut terbatasi — itu akan mematahkan fitur yang sudah ada.
await q(`insert into stock_order_items (order_id, product_id, qty) values ($1,$2,5)`, [REG, BERAS]);
cek('§4 order reguler tetap menerima apa saja',
  Number((await satu(`select count(*)::int c from stock_order_items where order_id=$1`, [REG])).c), 1);
// Memindahkan baris ke order sayur lewat UPDATE juga ditolak: tanpa ini,
// pintu belakangnya terbuka lebar.
const idBarisReg = (await satu(`select id from stock_order_items where order_id=$1`, [REG])).id;
benar('§4 memindahkan baris non-sayur ke order sayur ditolak',
  (await galat(`update stock_order_items set order_id=$1 where id=$2`, [SAY, idBarisReg])) !== null);
// Setelan yang berubah tidak menyentuh baris yang sudah ada — tapi baris BARU
// ikut aturan baru.
await jadi(ADMIN);
await q(`select atur_subkategori_sayur($1,$2::text[])`, [BU, ['dry goods']]);
await jadi(STAFF);
benar('§4 sesudah setelan berubah, Tomat ikut ditolak',
  (await galat(`insert into stock_order_items (order_id, product_id, qty) values ($1,$2,1)`, [SAY, BAYAM])) !== null);
await jadi(ADMIN);
await q(`select atur_subkategori_sayur($1,$2::text[])`, [BU, ['fresh food']]);

// ===============================================================
console.log('§6 Tanpa setelan, order sayur ditolak');
// ===============================================================
const BU2 = (await satu(`insert into business_units (name) values ('BU Baru') returning id`)).id;
const OUT2 = (await satu(`insert into outlets (business_unit_id, name) values ($1,'Outlet Baru') returning id`, [BU2])).id;
const CK2 = (await satu(`insert into outlets (business_unit_id, name) values ($1,'CK Baru') returning id`, [BU2])).id;
await q(`insert into membership_scopes (user_id, business_unit_id, outlet_id, role) values ($1,$2,null,'bu_admin')`, [ADMIN, BU2]);
const e6 = await galat(`select buat_atau_ambil_draft_order($1,$2,'sayur')`, [OUT2, CK2]);
benar('§6 ditolak', /belum disetel/.test(e6 ?? ''), e6 ?? '');
benar('§6 pesannya menyebut di mana mengaturnya', /Admin Portal/.test(e6 ?? ''), e6 ?? '');
// Order REGULER di BU yang sama tetap bisa — setelan sayur bukan syarat untuk
// fitur yang sudah ada.
benar('§6 order reguler tetap bisa',
  (await galat(`select buat_atau_ambil_draft_order($1,$2)`, [OUT2, CK2])) === null);

// ===============================================================
console.log('§7 Wewenang & penjagaan lama');
// ===============================================================
await jadi(LUAR);
benar('§7 orang luar tidak bisa membuat draft',
  /tidak terdaftar di outlet/.test(await galat(`select buat_atau_ambil_draft_order($1,$2,'sayur')`, [OUT, CK]) ?? ''));
await jadi(null);
benar('§7 tanpa login ditolak',
  /Harus login/.test(await galat(`select buat_atau_ambil_draft_order($1,$2,'sayur')`, [OUT, CK]) ?? ''));
await jadi(STAFF);
benar('§7 jenis ngawur ditolak',
  /tidak dikenal/.test(await galat(`select buat_atau_ambil_draft_order($1,$2,'buah')`, [OUT, CK]) ?? ''));
benar('§7 outlet tujuan = asal tetap ditolak',
  /tidak boleh sama/.test(await galat(`select buat_atau_ambil_draft_order($1,$1,'sayur')`, [OUT]) ?? ''));

// ===============================================================
console.log('§8 Dijalankan dua kali tetap aman');
// ===============================================================
const sebelum = Number((await satu(`select count(*)::int c from stock_orders`)).c);
await pasang('0197_order_sayur_jalur_supplier.sql');
cek('§8 datanya utuh', Number((await satu(`select count(*)::int c from stock_orders`)).c), sebelum);
cek('§8 setelannya utuh', Number((await satu(`select count(*)::int c from order_sayur_subkategori where business_unit_id=$1`, [BU])).c), 1);
await jadi(STAFF);
cek('§8 masih mengembalikan draft yang sama',
  (await satu(`select buat_atau_ambil_draft_order($1,$2,'sayur') as id`, [OUT, CK])).id, SAY);

console.log(`\n${gagal === 0 ? '✅' : '❌'} test-migrasi-0197: ${n - gagal}/${n} lulus`);
process.exit(gagal === 0 ? 0 : 1);
