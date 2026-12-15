import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let gagal=0,n=0;
const cek=(a,b,c)=>{n++;if(JSON.stringify(b)!==JSON.stringify(c)){gagal++;console.error(`❌ ${a}\n   dapat: ${JSON.stringify(b)}\n   harap: ${JSON.stringify(c)}`);}};
const benar=(a,s,k='')=>{n++;if(!s){gagal++;console.error(`❌ ${a}${k?' — '+k:''}`);}};
const db=new PGlite(); const q=(s,p)=>db.query(s,p); const satu=async(s,p)=>(await q(s,p)).rows[0];
const jadi=(u)=>q(`select set_config('request.jwt.claim.sub',$1,false)`,[u??'']);
const galat=async(s,p)=>{try{await q(s,p);return null}catch(e){return String(e.message??e)}};
const num=(v)=>v==null?v:Number(v);
await db.exec(`
 create role authenticated;
 create schema if not exists auth;
 create or replace function auth.uid() returns uuid language sql stable as $x$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $x$;
 create table business_units (id uuid primary key default gen_random_uuid(), name text, exit_task_mode text default 'storing');
 create table outlets (id uuid primary key default gen_random_uuid(), business_unit_id uuid references business_units(id), name text, outlet_role text default 'outlet', allow_sales boolean default true);
 create table user_profiles (id uuid primary key, full_name text);
 create table products (id uuid primary key default gen_random_uuid(), business_unit_id uuid, name text);
 create table outlet_menu_prices (id uuid primary key default gen_random_uuid(), business_unit_id uuid references business_units(id), outlet_id uuid references outlets(id), product_id uuid references products(id), channel_id uuid, selling_price numeric not null, packaging_cost numeric default 0, fee_online_percent numeric default 0, promo_percent numeric default 0, effective_from date not null, effective_to date, is_available boolean default true, notes text, created_by uuid, created_at timestamptz default now());
 create table sales_channels (id uuid primary key default gen_random_uuid(), business_unit_id uuid references business_units(id), kode text, nama text, komisi_percent numeric default 0, aktif boolean default true, urutan int default 0, created_by uuid, created_at timestamptz default now());
 alter table sales_channels add constraint sales_channels_kode_unik unique (business_unit_id, kode);
 create table recipes (id uuid primary key default gen_random_uuid(), outlet_id uuid, product_id uuid, yield_qty numeric default 1, mode text default 'standalone');
 create table recipe_items (id uuid primary key default gen_random_uuid(), recipe_id uuid, ingredient_product_id uuid, qty numeric);
 create table stock_movements (id uuid primary key default gen_random_uuid(), outlet_id uuid, product_id uuid, qty_delta numeric, movement_type text, created_at timestamptz default now());
 create or replace function has_bu_scope(a uuid,b uuid) returns boolean language sql stable as $x$ select true $x$;
 create or replace function is_bu_admin(a uuid,b uuid) returns boolean language sql stable as $x$ select coalesce((select full_name='Admin' from user_profiles where id=a),false) $x$;
 -- Versi SEBELUM 0207: cadangannya cuma satu arah (served_by_ck -> standalone).
 create or replace function resep_penjualan(p_outlet uuid,p_product uuid) returns recipes language plpgsql stable as $x$
 declare v_role text; v_mode text; r recipes%rowtype; begin
   select outlet_role into v_role from outlets where id=p_outlet;
   v_mode := case when v_role='served_by_ck' then 'served_by_ck' else 'standalone' end;
   select * into r from recipes where product_id=p_product and mode=v_mode;
   if r.id is null and v_mode <> 'standalone' then
     select * into r from recipes where product_id=p_product and mode='standalone';
   end if;
   return r; end $x$;
 create or replace function harga_outlet_aktif(p_outlet uuid,p_product uuid,p_tanggal date,p_kanal uuid default null) returns outlet_menu_prices language sql stable as $x$
   select * from outlet_menu_prices where outlet_id=p_outlet and product_id=p_product and (channel_id=p_kanal or channel_id is null)
     and effective_from<=p_tanggal and (effective_to is null or effective_to>=p_tanggal)
   order by (channel_id is null), effective_from desc limit 1 $x$;
 create or replace function atur_kanal(p_bu uuid,p_kode text,p_nama text,p_komisi numeric,p_aktif boolean default true) returns sales_channels language plpgsql as $x$
 declare r sales_channels; begin
   insert into sales_channels (business_unit_id,kode,nama,komisi_percent,aktif) values (p_bu,p_kode,p_nama,p_komisi,p_aktif)
   on conflict (business_unit_id,kode) do update set nama=excluded.nama returning * into r; return r; end $x$;
`);
const jalankan=async(b)=>db.exec(fs.readFileSync(path.join(AKAR,'supabase/migrations',b),'utf8').replace(/notify pgrst[^;]*;/g,''));
await jalankan('0205_menu_tampil_pos.sql');
await jalankan('0206_sisa_porsi_menu_pos.sql');

const BU=(await satu(`insert into business_units (name) values ('Cafe') returning id`)).id;
const OUT=(await satu(`insert into outlets (business_unit_id,name) values ($1,'CK') returning id`,[BU])).id;
const ADMIN='11111111-1111-1111-1111-111111111111', STAFF='22222222-2222-2222-2222-222222222222';
await q(`insert into user_profiles (id,full_name) values ($1,'Admin'),($2,'Risma')`,[ADMIN,STAFF]);
const AYAM=(await satu(`insert into products (business_unit_id,name) values ($1,'Ayam Kecombrang') returning id`,[BU])).id;
const TUMPENG=(await satu(`insert into products (business_unit_id,name) values ($1,'Tumpeng Komplit') returning id`,[BU])).id;
const BAHAN=(await satu(`insert into products (business_unit_id,name) values ($1,'BAHAN AYAM') returning id`,[BU])).id;
for (const p of [AYAM,TUMPENG,BAHAN]) await q(`insert into outlet_menu_prices (business_unit_id,outlet_id,product_id,selling_price,effective_from) values ($1,$2,$3,25000,'2026-01-01')`,[BU,OUT,p]);
const RES=(await satu(`insert into recipes (outlet_id,product_id,yield_qty,mode) values ($1,$2,1,'standalone') returning id`,[OUT,AYAM])).id;
await q(`insert into recipe_items (recipe_id,ingredient_product_id,qty) values ($1,$2,1)`,[RES,BAHAN]);
await q(`insert into stock_movements (outlet_id,product_id,qty_delta,movement_type) values ($1,$2,12,'in')`,[OUT,BAHAN]);
await jadi(STAFF);

console.log('§1 Bawaan: tidak ada yang tampil');
cek('§1 tampil_pos bawaan false', (await q(`select 1 from products where tampil_pos`)).rows.length, 0);
cek('§1 menu_pos kosong', (await q(`select * from menu_pos($1)`,[OUT])).rows.length, 0);

console.log('§2 Hanya yang ditandai yang tampil');
await q(`update products set tampil_pos = true where id = $1`,[AYAM]);
const m=(await q(`select * from menu_pos($1)`,[OUT])).rows;
cek('§2 satu menu', m.length, 1);
cek('§2 namanya', m[0].nama, 'Ayam Kecombrang');
cek('§2 punya resep', m[0].punya_resep, true);
// Tumpeng tetap BOLEH dijual, cuma tidak tampil di POS.
cek('§2 tumpeng tetap berharga di outlet', num((await satu(`select selling_price from harga_outlet_aktif($1,$2,'2026-03-01')`,[OUT,TUMPENG])).selling_price), 25000);

console.log('§3 Menu tanpa resep tetap tampil, dengan penandanya');
await q(`update products set tampil_pos = true where id = $1`,[TUMPENG]);
const m2=(await q(`select * from menu_pos($1) order by nama`,[OUT])).rows;
cek('§3 dua menu', m2.length, 2);
cek('§3 tumpeng ditandai tanpa resep', m2.find(r=>r.nama==='Tumpeng Komplit').punya_resep, false);

console.log('§4 Menu tanpa harga TIDAK tampil');
await q(`update products set tampil_pos = true where id = $1`,[BAHAN]);
await q(`delete from outlet_menu_prices where product_id = $1`,[BAHAN]);
cek('§4 bahan tanpa harga dilewati', (await q(`select * from menu_pos($1)`,[OUT])).rows.filter(r=>r.nama==='BAHAN AYAM').length, 0);

console.log('§5 Harga kanal dipakai kalau ada');
await jadi(ADMIN);
const GO=(await satu(`select id from atur_kanal($1,'gofood','GoFood',20,true,1)`,[BU])).id;
await jadi(STAFF);
await q(`insert into outlet_menu_prices (business_unit_id,outlet_id,product_id,channel_id,selling_price,effective_from) values ($1,$2,$3,$4,32000,'2026-01-01')`,[BU,OUT,AYAM,GO]);
cek('§5 tanpa kanal: harga dasar', num((await q(`select harga from menu_pos($1) where nama='Ayam Kecombrang'`,[OUT])).rows[0].harga), 25000);
cek('§5 gofood: harga gofood', num((await q(`select harga from menu_pos($1,'gofood') where nama='Ayam Kecombrang'`,[OUT])).rows[0].harga), 32000);

console.log('§6 Urutan kanal & wewenangnya');
cek('§6 urutan tersimpan', num((await satu(`select urutan from sales_channels where id=$1`,[GO])).urutan), 1);
await jadi(ADMIN);
await q(`select atur_kanal($1,'gofood','GoFood',22)`,[BU]);
// Urutan yang tidak dikirim tidak boleh menihilkan yang sudah diatur.
cek('§6 urutan tidak hilang saat komisi diubah', num((await satu(`select urutan from sales_channels where id=$1`,[GO])).urutan), 1);
cek('§6 komisinya berubah', num((await satu(`select komisi_percent from sales_channels where id=$1`,[GO])).komisi_percent), 22);
await jadi(STAFF);
benar('§6 staff tidak boleh atur kanal', /Admin BU/.test(await galat(`select atur_kanal($1,'shopeefood','ShopeeFood',18)`,[BU]) ?? ''));
await jadi(null);
benar('§6 menu_pos menuntut login', /Harus login/.test(await galat(`select * from menu_pos($1)`,[OUT]) ?? ''));

// Orang yang tidak punya scope BU itu TIDAK boleh membaca daftar menunya.
// `has_bu_scope` di tes ini biasanya selalu true (agar bagian lain sederhana),
// jadi di sini ia sengaja dibuat memilih — kalau tidak, membuang pemeriksaan
// wewenang di `menu_pos` tidak akan mengubah satu pun hasil tes.
const ORANG_LUAR='33333333-3333-3333-3333-333333333333';
await q(`insert into user_profiles (id,full_name) values ($1,'Orang Luar')`,[ORANG_LUAR]);
await db.exec(`create or replace function has_bu_scope(a uuid,b uuid) returns boolean language sql stable as $x$
  select a <> '33333333-3333-3333-3333-333333333333'::uuid $x$;`);
await jadi(ORANG_LUAR);
benar('§6 tanpa scope BU ditolak', /Tidak berhak/.test(await galat(`select * from menu_pos($1)`,[OUT]) ?? ''));
await jadi(STAFF);
cek('§6 yang punya scope tetap bisa', (await q(`select * from menu_pos($1)`,[OUT])).rows.length > 0, true);

console.log('§7 Sisa porsi di tombol menunya');
await jadi(STAFF);
const baris=(await q(`select * from menu_pos($1) order by nama`,[OUT])).rows;
const ayam=baris.find(r=>r.nama==='Ayam Kecombrang');
cek('§7 sisa porsi = stok bahannya', num(ayam.sisa_porsi), 12);
// Resep BELUM ADA -> null, bukan 0. Nol berarti "habis", dan itu kebohongan
// tentang menu yang stoknya memang tidak pernah dihitung.
cek('§7 menu tanpa resep: null, bukan 0', baris.find(r=>r.nama==='Tumpeng Komplit').sisa_porsi, null);

// Menu bersisa 0 atau MINUS tetap tampil: stok di sistem adalah catatan,
// bukan kenyataan, dan menyembunyikan menunya berarti menolak pembeli karena
// satu baris data yang belum sempat dibetulkan.
await q(`insert into stock_movements (outlet_id,product_id,qty_delta,movement_type) values ($1,$2,-20,'usage')`,[OUT,BAHAN]);
const minus=(await q(`select * from menu_pos($1) where nama='Ayam Kecombrang'`,[OUT])).rows;
cek('§7 menu berstok minus tetap tampil', minus.length, 1);
cek('§7 angkanya memang minus', num(minus[0].sisa_porsi), -8);

// Dua bahan: yang membatasi adalah yang paling tipis, bukan yang "utama".
const BAHAN2=(await satu(`insert into products (business_unit_id,name) values ($1,'BAHAN SAMBAL') returning id`,[BU])).id;
await q(`insert into recipe_items (recipe_id,ingredient_product_id,qty) values ($1,$2,2)`,[RES,BAHAN2]);
await q(`insert into stock_movements (outlet_id,product_id,qty_delta,movement_type) values ($1,$2,10,'in')`,[OUT,BAHAN2]);
await q(`insert into stock_movements (outlet_id,product_id,qty_delta,movement_type) values ($1,$2,100,'in')`,[OUT,BAHAN]);
// BAHAN: 92 porsi; BAHAN SAMBAL: 10/2 = 5 porsi -> 5 yang menang.
cek('§7 dibatasi bahan yang paling tipis',
  num((await satu(`select sisa_porsi from menu_pos($1) where nama='Ayam Kecombrang'`,[OUT])).sisa_porsi), 5);

// ===============================================================
console.log('§8 Resep cadangan dua arah (0207)');
// ===============================================================
// Keadaan Bobichan yang sebenarnya: outletnya `central_kitchen` (jadi mencari
// resep 'standalone'), tapi menunya hanya punya resep 'served_by_ck'.
await q(`update outlets set outlet_role='central_kitchen' where id=$1`,[OUT]);
const CUMI=(await satu(`insert into products (business_unit_id,name,tampil_pos) values ($1,'Cumi Chan Chan',true) returning id`,[BU])).id;
await q(`insert into outlet_menu_prices (business_unit_id,outlet_id,product_id,selling_price,effective_from) values ($1,$2,$3,43000,'2026-01-01')`,[BU,OUT,CUMI]);
const BAHAN_CUMI=(await satu(`insert into products (business_unit_id,name) values ($1,'BAHAN CUMI') returning id`,[BU])).id;
const RES_CK=(await satu(`insert into recipes (outlet_id,product_id,yield_qty,mode) values ($1,$2,1,'served_by_ck') returning id`,[OUT,CUMI])).id;
await q(`insert into recipe_items (recipe_id,ingredient_product_id,qty) values ($1,$2,1)`,[RES_CK,BAHAN_CUMI]);
await q(`insert into stock_movements (outlet_id,product_id,qty_delta,movement_type) values ($1,$2,7,'in')`,[OUT,BAHAN_CUMI]);

// SEBELUM 0207: tidak ketemu sama sekali -> stoknya tidak pernah terpotong,
// dan di layar kasir ia tampil sebagai "stok —".
cek('§8 sebelum 0207: resep served_by_ck tidak terpakai di outlet CK',
  (await satu(`select sisa_porsi from menu_pos($1) where nama='Cumi Chan Chan'`,[OUT])).sisa_porsi, null);

await jalankan('0207_resep_cadangan_dua_arah.sql');

cek('§8 sesudah 0207: resepnya terpakai', num((await satu(`select sisa_porsi from menu_pos($1) where nama='Cumi Chan Chan'`,[OUT])).sisa_porsi), 7);
cek('§8 penandanya ikut benar', (await satu(`select punya_resep from menu_pos($1) where nama='Cumi Chan Chan'`,[OUT])).punya_resep, true);

// Arah yang SUDAH ADA tidak boleh berubah: outlet served_by_ck yang tidak
// punya resep CK tetap jatuh ke standalone.
const OUT_CK=(await satu(`insert into outlets (business_unit_id,name,outlet_role) values ($1,'AB Sentul','served_by_ck') returning id`,[BU])).id;
await q(`insert into outlet_menu_prices (business_unit_id,outlet_id,product_id,selling_price,effective_from) values ($1,$2,$3,25000,'2026-01-01')`,[BU,OUT,AYAM]);
cek('§8 arah lama tetap: served_by_ck jatuh ke standalone',
  (await satu(`select (resep_penjualan($1,$2)).mode as m`,[OUT_CK,AYAM])).m, 'standalone');

// Mode 'production' TIDAK boleh jadi cadangan — itu resep PEMBUATAN barang
// setengah jadi, dan memakainya saat menjual akan memotong bahan mentah untuk
// menu yang sebetulnya menjual barang jadi.
const SEMI=(await satu(`insert into products (business_unit_id,name) values ($1,'Semi Jadi') returning id`,[BU])).id;
await q(`insert into recipes (outlet_id,product_id,yield_qty,mode) values ($1,$2,1,'production')`,[OUT,SEMI]);
cek('§8 resep production tidak dipakai saat menjual',
  (await satu(`select (resep_penjualan($1,$2)).id as i`,[OUT,SEMI])).i, null);

await db.close();
console.log(gagal?`\n❌ test-migrasi-0205: ${gagal}/${n} GAGAL`:`\n✅ test-migrasi-0205: ${n}/${n} lulus`);
process.exit(gagal?1:0);
