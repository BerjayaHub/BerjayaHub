/**
 * MIGRATION 0201 — SATU SAKLAR "MENU DIJUAL DI OUTLET MANA".
 *
 *   §1 Bugnya dibuktikan dulu: `is_available=false` membuat harga "hilang".
 *   §2 Backfill memindahkan pilihan lama ke `menu_outlet_aktif`, bukan membuangnya.
 *   §3 Sesudah 0201, harga tetap ketemu — koreksi penjualan lama tidak lagi buntu.
 *   §4 `setel_jual_menu_outlet` mengubah SATU pasangan tanpa menyentuh outlet lain.
 *   §5 Mencabut outlet terakhir ditolak (kosong = semua, 0115).
 *   §6 Menu yang belum dibatasi: "Jual lagi" tidak boleh malah membatasinya.
 *   §7 Penulis lama (`update is_available`) diterjemahkan, bukan jadi no-op diam.
 *   §8 Wewenang & idempotensi.
 */
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let gagal = 0;
let n = 0;
const cek = (nama, dapat, harap) => {
  n++;
  if (JSON.stringify(dapat) !== JSON.stringify(harap)) {
    gagal++;
    console.error(`❌ ${nama}\n   dapat : ${JSON.stringify(dapat)}\n   harap : ${JSON.stringify(harap)}`);
  }
};
const benar = (nama, syarat, ket = '') => {
  n++;
  if (!syarat) {
    gagal++;
    console.error(`❌ ${nama}${ket ? ' — ' + ket : ''}`);
  }
};

const db = new PGlite();
const q = (sql, p) => db.query(sql, p);
const satu = async (sql, p) => (await q(sql, p)).rows[0];
const jadi = (uid) => q(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
const galat = async (sql, p) => {
  try {
    await q(sql, p);
    return null;
  } catch (e) {
    return String(e.message ?? e);
  }
};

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

  create table outlet_menu_prices (
    id uuid primary key default gen_random_uuid(),
    business_unit_id uuid not null,
    outlet_id uuid not null,
    product_id uuid not null,
    selling_price numeric not null,
    packaging_cost numeric not null default 0,
    fee_online_percent numeric not null default 0,
    promo_percent numeric not null default 0,
    effective_from date not null,
    effective_to date,
    is_available boolean not null default true,
    notes text,
    created_by uuid,
    created_at timestamptz not null default now());

  create or replace function is_bu_admin(p_uid uuid, p_bu uuid) returns boolean
    language sql security definer stable as $x$
      select exists (select 1 from membership_scopes ms where ms.user_id = p_uid
        and (ms.role = 'super_admin' or (ms.role = 'bu_admin' and ms.business_unit_id = p_bu))) $x$;
  create or replace function has_bu_scope(p_uid uuid, p_bu uuid) returns boolean
    language sql security definer stable as $x$
      select exists (select 1 from membership_scopes ms where ms.user_id = p_uid
        and (ms.role = 'super_admin' or ms.business_unit_id = p_bu)) $x$;
  create or replace function has_outlet_scope(p_uid uuid, p_outlet uuid) returns boolean
    language sql security definer stable as $x$
      select exists (select 1 from membership_scopes ms
        where ms.user_id = p_uid
          and (ms.role = 'super_admin' or ms.outlet_id = p_outlet
               or ms.business_unit_id = (select business_unit_id from outlets where id = p_outlet))) $x$;

  -- Bentuk 0096 dari harga_outlet_aktif: MENYARING is_available. Inilah yang
  -- diuji di sini, dan yang diganti 0201.
  -- (Tanpa petik-miring: isi blok ini satu template literal JavaScript.)
  create or replace function harga_outlet_aktif(p_outlet uuid, p_product uuid, p_tanggal date)
  returns outlet_menu_prices language sql stable security definer set search_path = public as $x$
    select * from outlet_menu_prices
     where outlet_id = p_outlet and product_id = p_product and is_available
       and effective_from <= p_tanggal
       and (effective_to is null or effective_to >= p_tanggal)
     order by effective_from desc limit 1;
  $x$;
`);

const jalankan = async (b) =>
  db.exec(fs.readFileSync(path.join(AKAR, 'supabase/migrations', b), 'utf8').replace(/notify pgrst[^;]*;/g, ''));

await jalankan('0115_menu_aktif_per_outlet.sql');

const BU = (await satu(`insert into business_units (name) values ('Cafe') returning id`)).id;
const GS = (await satu(`insert into outlets (business_unit_id, name) values ($1,'AB Gading Serpong') returning id`, [BU])).id;
const SENTUL = (await satu(`insert into outlets (business_unit_id, name) values ($1,'AB Sentul') returning id`, [BU])).id;
const CK = (await satu(`insert into outlets (business_unit_id, name) values ($1,'Central Kitchen Tangerang') returning id`, [BU])).id;
const ADMIN = '11111111-1111-1111-1111-111111111111';
const STAFF = '22222222-2222-2222-2222-222222222222';
await q(`insert into user_profiles (id, full_name) values ($1,'Admin'),($2,'Budi')`, [ADMIN, STAFF]);
await q(`insert into membership_scopes (user_id, business_unit_id, outlet_id, role)
         values ($1,$2,null,'bu_admin'), ($3,$2,$4,'staff')`, [ADMIN, BU, STAFF, GS]);

const MOJITO = (await satu(`insert into products (business_unit_id, name) values ($1,'BLUE MAGIC MOJITO') returning id`, [BU])).id;
const KOPI = (await satu(`insert into products (business_unit_id, name) values ($1,'KOPI SUSU') returning id`, [BU])).id;

const harga = (outlet, produk, tersedia = true) =>
  q(
    `insert into outlet_menu_prices (business_unit_id, outlet_id, product_id, selling_price, effective_from, is_available)
     values ($1,$2,$3,47000,'2026-08-20',$4)`,
    [BU, outlet, produk, tersedia]
  );

// Keadaan yang dilaporkan: harga ada di semua outlet, tapi di Gading Serpong
// barisnya bertanda tidak tersedia.
await harga(GS, MOJITO, false);
await harga(SENTUL, MOJITO, true);
await harga(CK, MOJITO, true);
await harga(GS, KOPI, true);

await jadi(ADMIN);

const adaHarga = async (outlet, produk, tgl = '2026-12-08') =>
  (await satu(`select (harga_outlet_aktif($1,$2,$3::date)).id as id`, [outlet, produk, tgl])).id !== null;
const dijual = async (outlet, produk) =>
  (await q(`select product_id from menu_aktif_outlet($1) where product_id = $2`, [outlet, produk])).rows.length > 0;

// ===============================================================
console.log('§1 Bugnya dibuktikan dulu');
// ===============================================================
cek('§1 menu TERLIHAT dijual di Gading Serpong (menu_outlet_aktif belum diatur)', await dijual(GS, MOJITO), true);
cek('§1 tapi harganya "hilang" — inilah kalimat "belum disetting"', await adaHarga(GS, MOJITO), false);
cek('§1 di outlet lain harganya ketemu', await adaHarga(SENTUL, MOJITO), true);

// ===============================================================
await jalankan('0201_satu_saklar_menu_dijual.sql');
console.log('§2 Backfill memindahkan pilihannya, bukan membuangnya');
// ===============================================================
cek('§2 Gading Serpong tidak lagi menjual Mojito', await dijual(GS, MOJITO), false);
cek('§2 Sentul tetap menjual', await dijual(SENTUL, MOJITO), true);
cek('§2 CK tetap menjual', await dijual(CK, MOJITO), true);
// Menu yang tidak pernah di-setop TIDAK boleh ikut dibatasi — kalau ikut,
// menu & outlet baru berhenti otomatis aktif (alasan 1–3 di 0115).
cek(
  '§2 menu yang tidak pernah disetop tetap tidak dibatasi',
  Number((await satu(`select count(*)::int c from menu_outlet_aktif where product_id=$1`, [KOPI])).c),
  0
);
cek('§2 dan karenanya tetap dijual di semua outlet', await dijual(CK, KOPI), true);

// ===============================================================
console.log('§3 Harga tetap ketemu — koreksi lama tidak buntu lagi');
// ===============================================================
// INI JAWABAN ATAS LAPORANNYA: koreksi penjualan tanggal 8 di Gading Serpong.
cek('§3 harga Mojito di Gading Serpong ketemu lagi', await adaHarga(GS, MOJITO), true);
cek('§3 nilainya benar', Number((await satu(`select (harga_outlet_aktif($1,$2,'2026-12-08'::date)).selling_price as h`, [GS, MOJITO])).h), 47000);
// Tapi menunya tetap TIDAK dijual di sana — dua pertanyaan yang berbeda.
cek('§3 dan menunya tetap tidak dijual di sana', await dijual(GS, MOJITO), false);
// Harga sebelum tanggal berlaku tetap tidak ketemu: 0201 tidak melonggarkan itu.
cek('§3 tanggal sebelum berlaku tetap kosong', await adaHarga(GS, MOJITO, '2026-08-19'), false);

// ===============================================================
console.log('§4 Satu pasangan, tanpa menyentuh yang lain');
// ===============================================================
await q(`select setel_jual_menu_outlet($1,$2,true)`, [MOJITO, GS]);
cek('§4 Gading Serpong dijual lagi', await dijual(GS, MOJITO), true);
cek('§4 Sentul tidak ikut berubah', await dijual(SENTUL, MOJITO), true);
cek('§4 CK tidak ikut berubah', await dijual(CK, MOJITO), true);

await q(`select setel_jual_menu_outlet($1,$2,false)`, [MOJITO, CK]);
cek('§4 CK disetop', await dijual(CK, MOJITO), false);
cek('§4 Gading Serpong tetap', await dijual(GS, MOJITO), true);
cek('§4 Sentul tetap', await dijual(SENTUL, MOJITO), true);
// Harganya TIDAK ikut tersentuh — tombol ini bukan tombol harga.
cek('§4 harga CK tetap ada', await adaHarga(CK, MOJITO), true);

// ===============================================================
console.log('§5 Mencabut yang terakhir ditolak');
// ===============================================================
await q(`select setel_jual_menu_outlet($1,$2,false)`, [MOJITO, GS]);
cek('§5 tinggal Sentul', await dijual(SENTUL, MOJITO), true);
const e5 = await galat(`select setel_jual_menu_outlet($1,$2,false)`, [MOJITO, SENTUL]);
benar('§5 mencabut yang terakhir ditolak', e5 !== null, e5 ?? '');
benar('§5 pesannya menyebut nama menunya', /BLUE MAGIC MOJITO/.test(e5 ?? ''), e5 ?? '');
benar('§5 dan menunjuk jalan keluarnya', /Master Produk/.test(e5 ?? ''), e5 ?? '');
cek('§5 Sentul tetap menjual', await dijual(SENTUL, MOJITO), true);

// ===============================================================
console.log('§6 Menu yang belum dibatasi');
// ===============================================================
// "Jual lagi" pada menu yang belum punya satu baris pun TIDAK boleh menulis
// satu baris: itu justru MEMBATASINYA ke outlet itu saja — kebalikan dari
// yang diminta tombolnya.
await q(`select setel_jual_menu_outlet($1,$2,true)`, [KOPI, GS]);
cek('§6 tidak ada baris baru', Number((await satu(`select count(*)::int c from menu_outlet_aktif where product_id=$1`, [KOPI])).c), 0);
cek('§6 Sentul masih menjual Kopi', await dijual(SENTUL, KOPI), true);

// "Setop jual" pada menu yang belum dibatasi harus menulis SELURUH outlet
// lain dulu, kalau tidak pencabutannya tidak berarti apa-apa.
await q(`select setel_jual_menu_outlet($1,$2,false)`, [KOPI, GS]);
cek('§6 Kopi tidak dijual di Gading Serpong', await dijual(GS, KOPI), false);
cek('§6 tapi tetap dijual di Sentul', await dijual(SENTUL, KOPI), true);
cek('§6 dan di CK', await dijual(CK, KOPI), true);

// ===============================================================
console.log('§7 Penulis lama diterjemahkan');
// ===============================================================
// PWA yang sudah terbuka di HP staff masih menulis `is_available`. Sesudah
// 0201 kolom itu tidak berpengaruh apa-apa — tombolnya akan terlihat bekerja
// dan tidak mengubah apa pun. Trigger menerjemahkannya.
const idHargaSentul = (await satu(`select id from outlet_menu_prices where outlet_id=$1 and product_id=$2`, [SENTUL, MOJITO])).id;
await q(`select setel_jual_menu_outlet($1,$2,true)`, [MOJITO, GS]); // supaya Sentul bukan yang terakhir
await q(`update outlet_menu_prices set is_available = false where id = $1`, [idHargaSentul]);
cek('§7 penulisan is_available lama ikut menyetop menunya', await dijual(SENTUL, MOJITO), false);
await q(`update outlet_menu_prices set is_available = true where id = $1`, [idHargaSentul]);
cek('§7 dan menghidupkannya lagi', await dijual(SENTUL, MOJITO), true);
// Harga TIDAK ikut hilang lagi — itu seluruh gunanya 0201.
cek('§7 harganya tetap ketemu sepanjang itu', await adaHarga(SENTUL, MOJITO), true);

// Pencabutan TERAKHIR lewat jalur lama tidak boleh menggagalkan seluruh
// penyimpanan harganya: tab lama tidak punya tempat menampung pesan itu.
await q(`select setel_jual_menu_outlet($1,$2,false)`, [MOJITO, GS]);
await q(`select setel_jual_menu_outlet($1,$2,false)`, [MOJITO, CK]);
const e7 = await galat(`update outlet_menu_prices set is_available = false where id = $1`, [idHargaSentul]);
benar('§7 pencabutan terakhir lewat jalur lama tidak melempar', e7 === null, e7 ?? '');
cek('§7 dan menunya dibiarkan tetap dijual', await dijual(SENTUL, MOJITO), true);

// ===============================================================
console.log('§8 Wewenang & idempotensi');
// ===============================================================
await jadi(STAFF);
benar('§8 staff tidak bisa menyetel',
  /Hanya Admin BU/.test(await galat(`select setel_jual_menu_outlet($1,$2,false)`, [MOJITO, SENTUL]) ?? ''));
await jadi(ADMIN);
// Outlet yang BENAR-BENAR ADA tapi milik BU lain — bukan UUID karangan.
// UUID yang tidak ada akan ditolak foreign key-nya sendiri, jadi tesnya hijau
// tanpa penjagaannya pernah dijalankan: tes yang lulus karena sebab lain.
{
  const BU2 = (await satu(`insert into business_units (name) values ('Bengkel') returning id`)).id;
  const LUARBU = (await satu(`insert into outlets (business_unit_id, name) values ($1,'Depok') returning id`, [BU2])).id;
  const e8 = await galat(`select setel_jual_menu_outlet($1,$2,true)`, [MOJITO, LUARBU]);
  benar('§8 outlet dari BU lain ditolak', /bukan milik BU/.test(e8 ?? ''), e8 ?? '');
}
// Menyetel dua kali ke nilai yang sama tidak boleh melempar atau menggandakan.
await q(`select setel_jual_menu_outlet($1,$2,true)`, [MOJITO, GS]);
await q(`select setel_jual_menu_outlet($1,$2,true)`, [MOJITO, GS]);
cek('§8 tidak ada baris kembar',
  Number((await satu(`select count(*)::int c from menu_outlet_aktif where product_id=$1 and outlet_id=$2`, [MOJITO, GS])).c), 1);

await jalankan('0201_satu_saklar_menu_dijual.sql');
cek('§8 backfill ulang tidak mengubah apa pun (is_available sudah tidak dipakai)', await dijual(GS, MOJITO), true);
cek('§8 harga tetap ketemu sesudah migration diulang', await adaHarga(GS, MOJITO), true);

await db.close();
console.log(gagal ? `\n❌ test-migrasi-0201: ${gagal}/${n} GAGAL` : `\n✅ test-migrasi-0201: ${n}/${n} lulus`);
process.exit(gagal ? 1 : 0);
