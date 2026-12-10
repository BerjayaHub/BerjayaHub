/**
 * MIGRATION 0202 — HITUNG ULANG HARGA PENJUALAN YANG SUDAH TERCATAT.
 *
 *   §1 Keadaannya dibuktikan dulu: omzet lama TIDAK ikut berubah saat harga
 *      dimundurkan — itu aturan 0099, dan ia harus tetap berlaku.
 *   §2 Penghitungan ulang membetulkannya, dan hanya baris yang berbeda.
 *   §3 Jejaknya: harga saat dicatat, siapa, kapan, kenapa.
 *   §4 Dijalankan dua kali tidak menghapus bukti harga aslinya.
 *   §5 Yang TIDAK disentuh: stok, jumlah terjual, tanggal, outlet lain.
 *   §6 Baris tanpa harga berlaku dilewati — dan DIHITUNG, bukan didiamkan.
 *   §7 Pratinjau menyebut angka yang SAMA dengan yang terjadi.
 *   §8 Alasan wajib, rentang waras, wewenang.
 *   §9 Ringkasan kiriman ikut disesuaikan.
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
    business_unit_id uuid, name text, product_type text default 'finished', is_active boolean default true);
  create table stock_movements (id uuid primary key default gen_random_uuid(),
    business_unit_id uuid, outlet_id uuid, product_id uuid, movement_type text,
    qty_delta numeric, notes text, created_by uuid, created_at timestamptz default now());
  create table sales_submissions (id uuid primary key, business_unit_id uuid, outlet_id uuid,
    sale_date date, created_by uuid, item_count int, total_revenue numeric);
  create table sales (
    id uuid primary key default gen_random_uuid(),
    business_unit_id uuid, outlet_id uuid, sale_date date not null,
    product_id uuid, qty numeric not null, unit_price numeric, revenue numeric,
    created_by uuid, created_at timestamptz default now(), submission_id uuid);
  create table outlet_menu_prices (
    id uuid primary key default gen_random_uuid(),
    business_unit_id uuid not null, outlet_id uuid not null, product_id uuid not null,
    selling_price numeric not null, packaging_cost numeric not null default 0,
    fee_online_percent numeric not null default 0, promo_percent numeric not null default 0,
    effective_from date not null, effective_to date, is_available boolean not null default true,
    notes text, created_by uuid, created_at timestamptz not null default now());

  create or replace function is_bu_admin(p_uid uuid, p_bu uuid) returns boolean
    language sql security definer stable as $x$
      select exists (select 1 from membership_scopes ms where ms.user_id=p_uid
        and (ms.role='super_admin' or (ms.role='bu_admin' and ms.business_unit_id=p_bu))) $x$;
  create or replace function has_bu_scope(p_uid uuid, p_bu uuid) returns boolean
    language sql security definer stable as $x$
      select exists (select 1 from membership_scopes ms where ms.user_id=p_uid
        and (ms.role='super_admin' or ms.business_unit_id=p_bu)) $x$;
  create or replace function has_outlet_scope(p_uid uuid, p_outlet uuid) returns boolean
    language sql security definer stable as $x$
      select exists (select 1 from membership_scopes ms where ms.user_id=p_uid
        and (ms.role='super_admin' or ms.outlet_id=p_outlet
             or ms.business_unit_id=(select business_unit_id from outlets where id=p_outlet))) $x$;

  create or replace function harga_outlet_aktif(p_outlet uuid, p_product uuid, p_tanggal date)
  returns outlet_menu_prices language sql stable security definer set search_path = public as $x$
    select * from outlet_menu_prices
     where outlet_id = p_outlet and product_id = p_product
       and effective_from <= p_tanggal
       and (effective_to is null or effective_to >= p_tanggal)
     order by effective_from desc limit 1;
  $x$;
`);

const jalankan = async (b) =>
  db.exec(fs.readFileSync(path.join(AKAR, 'supabase/migrations', b), 'utf8').replace(/notify pgrst[^;]*;/g, ''));

const BU = (await satu(`insert into business_units (name) values ('Cafe') returning id`)).id;
const GS = (await satu(`insert into outlets (business_unit_id, name) values ($1,'AB Gading Serpong') returning id`, [BU])).id;
const SENTUL = (await satu(`insert into outlets (business_unit_id, name) values ($1,'AB Sentul') returning id`, [BU])).id;
const ADMIN = '11111111-1111-1111-1111-111111111111';
const STAFF = '22222222-2222-2222-2222-222222222222';
await q(`insert into user_profiles (id, full_name) values ($1,'Admin'),($2,'Risma')`, [ADMIN, STAFF]);
await q(`insert into membership_scopes (user_id, business_unit_id, outlet_id, role)
         values ($1,$2,null,'bu_admin'), ($3,$2,$4,'staff')`, [ADMIN, BU, STAFF, GS]);

const AIR = (await satu(`insert into products (business_unit_id, name) values ($1,'AIR MINERAL') returning id`, [BU])).id;
const KOPI = (await satu(`insert into products (business_unit_id, name) values ($1,'KOPI SUSU') returning id`, [BU])).id;
const TEH = (await satu(`insert into products (business_unit_id, name) values ($1,'ICE TEA') returning id`, [BU])).id;

// Harga LAMA: berlaku sejak 1 November.
const hargaLama = (outlet, produk, harga) =>
  q(`insert into outlet_menu_prices (business_unit_id, outlet_id, product_id, selling_price, effective_from)
     values ($1,$2,$3,$4,'2026-11-01')`, [BU, outlet, produk, harga]);
await hargaLama(GS, AIR, 10000);
await hargaLama(GS, KOPI, 25000);
await hargaLama(SENTUL, AIR, 10000);
// ICE TEA sengaja TIDAK punya harga sama sekali — penjualannya ada (dicatat
// sebelum aturan harga wajib), dan ia harus DILEWATI, bukan dinolkan.

const SUBM = '33333333-3333-3333-3333-333333333333';
await q(`insert into sales_submissions (id, business_unit_id, outlet_id, sale_date, created_by, item_count, total_revenue)
         values ($1,$2,$3,'2026-12-03',$4,3,0)`, [SUBM, BU, GS, STAFF]);

const jual = (outlet, produk, tgl, qty, harga, subm = null) =>
  q(`insert into sales (business_unit_id, outlet_id, sale_date, product_id, qty, unit_price, revenue, created_by, submission_id)
     values ($1,$2,$3::date,$4,$5::numeric,$6::numeric,$6::numeric*$5::numeric,$7,$8)`,
    [BU, outlet, tgl, produk, qty, harga, STAFF, subm]);

// Penjualan 1–9 Des, dicatat dengan harga LAMA.
await jual(GS, AIR, '2026-12-03', 11, 10000, SUBM);
await jual(GS, KOPI, '2026-12-03', 4, 25000, SUBM);
await jual(GS, TEH, '2026-12-03', 6, 17000, SUBM);   // tanpa harga berlaku
await jual(GS, AIR, '2026-12-08', 5, 10000);
await jual(SENTUL, AIR, '2026-12-03', 7, 10000);     // outlet lain
await jual(GS, AIR, '2026-11-28', 2, 10000);         // di luar rentang
await q(`update sales_submissions set total_revenue = (select sum(revenue) from sales where submission_id=$1) where id=$1`, [SUBM]);

await jadi(ADMIN);
const omzet = async (where, p) =>
  Number((await satu(`select coalesce(sum(revenue),0) s from sales where ${where}`, p)).s);

// ===============================================================
console.log('§1 Harga dimundurkan: omzet lama TIDAK ikut berubah');
// ===============================================================
// Harga baru Rp12.000 berlaku mulai 1 Des, dimasukkan hari ini.
await q(`update outlet_menu_prices set effective_to = '2026-11-30' where product_id=$1 and outlet_id=$2`, [AIR, GS]);
await q(`insert into outlet_menu_prices (business_unit_id, outlet_id, product_id, selling_price, effective_from)
         values ($1,$2,$3,12000,'2026-12-01')`, [BU, GS, AIR]);
await q(`update outlet_menu_prices set effective_to = '2026-11-30' where product_id=$1 and outlet_id=$2 and effective_from='2026-11-01'`, [KOPI, GS]);
await q(`insert into outlet_menu_prices (business_unit_id, outlet_id, product_id, selling_price, effective_from)
         values ($1,$2,$3,28000,'2026-12-01')`, [BU, GS, KOPI]);

cek('§1 omzet AIR 3 Des masih harga lama', await omzet(`product_id=$1 and sale_date='2026-12-03' and outlet_id=$2`, [AIR, GS]), 110000);
cek('§1 harga satuannya juga', Number((await satu(`select unit_price from sales where product_id=$1 and sale_date='2026-12-03' and outlet_id=$2`, [AIR, GS])).unit_price), 10000);

await jalankan('0202_hitung_ulang_harga_penjualan.sql');

// ===============================================================
console.log('§7 Pratinjau = yang akan terjadi');
// ===============================================================
const pra = (await satu(`select pratinjau_hitung_ulang_harga($1,$2,'2026-12-01','2026-12-09') as h`, [BU, GS])).h;
// Seluruh baris di rentang itu, TERMASUK yang tidak akan berubah. Angka ini
// yang membuat "3 dari 4 baris" bisa ditulis di dialog — tanpa penyebutnya,
// orangnya tidak tahu apakah yang tidak berubah itu ada dan dilewati, atau
// memang tidak ada.
cek('§7 baris dalam rentang', pra.baris, 4);
// AIR 3 Des (11), KOPI 3 Des (4), AIR 8 Des (5). ICE TEA tidak punya harga.
cek('§7 yang berubah', pra.berubah, 3);
cek('§7 yang tanpa harga berlaku', pra.tanpa_harga, 1);
cek('§7 omzet lama', Number(pra.omzet_lama), 11 * 10000 + 4 * 25000 + 5 * 10000);
cek('§7 omzet baru', Number(pra.omzet_baru), 11 * 12000 + 4 * 28000 + 5 * 12000);
cek('§7 selisihnya', Number(pra.selisih), Number(pra.omzet_baru) - Number(pra.omzet_lama));
benar('§7 contohnya menyebut nama menu', JSON.stringify(pra.contoh).includes('AIR MINERAL'), JSON.stringify(pra.contoh));
// Pratinjau TIDAK boleh mengubah apa pun.
cek('§7 tidak ada yang berubah oleh pratinjau', await omzet(`product_id=$1 and sale_date='2026-12-03' and outlet_id=$2`, [AIR, GS]), 110000);

// ===============================================================
console.log('§2 Penghitungan ulang');
// ===============================================================
const hasil = (await satu(
  `select hitung_ulang_harga_penjualan($1,$2,'2026-12-01','2026-12-09','harga 1 Des telat diperbarui, disamakan dengan POS ESB') as h`,
  [BU, GS])).h;
cek('§2 jumlah baris yang berubah', hasil.diubah, 3);
cek('§2 omzet lama & baru sama dengan pratinjau', [Number(hasil.omzet_lama), Number(hasil.omzet_baru)],
  [Number(pra.omzet_lama), Number(pra.omzet_baru)]);
cek('§2 AIR 3 Des jadi harga baru', await omzet(`product_id=$1 and sale_date='2026-12-03' and outlet_id=$2`, [AIR, GS]), 132000);
cek('§2 KOPI 3 Des ikut', await omzet(`product_id=$1 and sale_date='2026-12-03'`, [KOPI]), 112000);
cek('§2 AIR 8 Des ikut', await omzet(`product_id=$1 and sale_date='2026-12-08'`, [AIR]), 60000);

// ===============================================================
console.log('§5 Yang TIDAK disentuh');
// ===============================================================
cek('§5 outlet lain tidak tersentuh', await omzet(`outlet_id=$1`, [SENTUL]), 70000);
cek('§5 tanggal di luar rentang tidak tersentuh', await omzet(`sale_date='2026-11-28'`), 20000);
cek('§5 jumlah terjual tidak berubah',
  Number((await satu(`select qty from sales where product_id=$1 and sale_date='2026-12-03' and outlet_id=$2`, [AIR, GS])).qty), 11);
// STOK: harga tidak pernah menggerakkan stok. Satu baris pergerakan pun tidak
// boleh lahir dari penghitungan ulang harga.
cek('§5 tidak ada pergerakan stok yang lahir',
  Number((await satu(`select count(*)::int c from stock_movements`)).c), 0);

// ===============================================================
console.log('§6 Baris tanpa harga dilewati, bukan dinolkan');
// ===============================================================
const teh = await satu(`select unit_price::float p, revenue::float r, dihitung_ulang_at from sales where product_id=$1`, [TEH]);
cek('§6 harga ICE TEA tidak berubah', [teh.p, teh.r], [17000, 102000]);
benar('§6 dan tidak ditandai sudah dihitung ulang', teh.dihitung_ulang_at === null);
cek('§6 jumlahnya dilaporkan', hasil.tanpa_harga, 1);

// ===============================================================
console.log('§3 Jejaknya');
// ===============================================================
const jejak = await satu(
  `select harga_saat_dicatat::float h, dihitung_ulang_by, dihitung_ulang_alasan, dihitung_ulang_at
     from sales where product_id=$1 and sale_date='2026-12-03' and outlet_id=$2`, [AIR, GS]);
cek('§3 harga saat dicatat tersimpan', jejak.h, 10000);
cek('§3 siapa yang menjalankan', jejak.dihitung_ulang_by, ADMIN);
benar('§3 alasannya tersimpan', /POS ESB/.test(jejak.dihitung_ulang_alasan ?? ''), jejak.dihitung_ulang_alasan ?? '');
benar('§3 waktunya tersimpan', jejak.dihitung_ulang_at !== null);

// ===============================================================
console.log('§9 Ringkasan kiriman ikut disesuaikan');
// ===============================================================
cek('§9 total_revenue kiriman mengikuti barisnya',
  Number((await satu(`select total_revenue from sales_submissions where id=$1`, [SUBM])).total_revenue),
  Number((await satu(`select sum(revenue) s from sales where submission_id=$1`, [SUBM])).s));

// ===============================================================
console.log('§4 Dijalankan dua kali');
// ===============================================================
// Harganya naik lagi — dan bukti harga ASLI saat dicatat tidak boleh hilang.
await q(`update outlet_menu_prices set effective_to='2026-12-04' where product_id=$1 and outlet_id=$2 and effective_from='2026-12-01'`, [AIR, GS]);
await q(`insert into outlet_menu_prices (business_unit_id, outlet_id, product_id, selling_price, effective_from)
         values ($1,$2,$3,15000,'2026-12-05')`, [BU, GS, AIR]);
const h2 = (await satu(
  `select hitung_ulang_harga_penjualan($1,$2,'2026-12-01','2026-12-09','koreksi kedua, harga 5 Des menyusul') as h`, [BU, GS])).h;
cek('§4 hanya baris yang berbeda yang ikut', h2.diubah, 1);
cek('§4 AIR 8 Des jadi 15.000', await omzet(`product_id=$1 and sale_date='2026-12-08'`, [AIR]), 75000);
cek('§4 harga saat dicatat TETAP yang asli',
  Number((await satu(`select harga_saat_dicatat from sales where product_id=$1 and sale_date='2026-12-08'`, [AIR])).harga_saat_dicatat),
  10000);
// Menjalankannya lagi tanpa perubahan harga tidak mengubah apa pun.
const h3 = (await satu(
  `select hitung_ulang_harga_penjualan($1,$2,'2026-12-01','2026-12-09','dijalankan lagi tanpa perubahan harga') as h`, [BU, GS])).h;
cek('§4 jalan ketiga: nol baris', h3.diubah, 0);

// ===============================================================
console.log('§8 Alasan, rentang, wewenang');
// ===============================================================
benar('§8 alasan kosong ditolak',
  /Tulis alasannya/.test(await galat(`select hitung_ulang_harga_penjualan($1,$2,'2026-12-01','2026-12-09','')`, [BU, GS]) ?? ''));
benar('§8 alasan terlalu pendek ditolak',
  /Tulis alasannya/.test(await galat(`select hitung_ulang_harga_penjualan($1,$2,'2026-12-01','2026-12-09','salah')`, [BU, GS]) ?? ''));
benar('§8 tanggal terbalik ditolak',
  /tidak masuk akal/.test(await galat(`select hitung_ulang_harga_penjualan($1,$2,'2026-12-09','2026-12-01','alasan yang cukup panjang')`, [BU, GS]) ?? ''));
const eTahun = await galat(`select hitung_ulang_harga_penjualan($1,$2,'2020-01-01','2026-12-09','salah ketik tahunnya di sini')`, [BU, GS]);
benar('§8 rentang lebih dari setahun ditolak', /lebih dari setahun/.test(eTahun ?? ''), eTahun ?? '');
await jadi(STAFF);
benar('§8 staff tidak bisa menjalankannya',
  /Hanya Admin BU/.test(await galat(`select hitung_ulang_harga_penjualan($1,$2,'2026-12-01','2026-12-09','alasan yang cukup panjang')`, [BU, GS]) ?? ''));
// Tapi staff BOLEH melihat pratinjaunya — itu cuma membaca.
benar('§8 staff boleh melihat pratinjau',
  (await galat(`select pratinjau_hitung_ulang_harga($1,$2,'2026-12-01','2026-12-09')`, [BU, GS])) === null);

// SEMUA OUTLET sekaligus (p_outlet null) tetap bekerja.
await jadi(ADMIN);
await q(`update outlet_menu_prices set selling_price = 11000 where outlet_id=$1 and product_id=$2`, [SENTUL, AIR]);
const h4 = (await satu(
  `select hitung_ulang_harga_penjualan($1,null,'2026-12-01','2026-12-09','seluruh outlet, penyesuaian harga November') as h`, [BU])).h;
cek('§8 tanpa outlet: Sentul ikut terhitung', h4.diubah, 1);
cek('§8 omzet Sentul jadi 77.000', await omzet(`outlet_id=$1`, [SENTUL]), 77000);

await db.close();
console.log(gagal ? `\n❌ test-migrasi-0202: ${gagal}/${n} GAGAL` : `\n✅ test-migrasi-0202: ${n}/${n} lulus`);
process.exit(gagal ? 1 : 0);
