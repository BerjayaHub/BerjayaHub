/**
 * OPNAME YANG DIBIARKAN TERBUKA BEBERAPA HARI — apa yang terjadi pada stok?
 *
 * Pertanyaan yang ditanyakan langsung:
 *
 *   "opname diinput tanggal 31, masih berjalan sampai tanggal 2 dan baru
 *    ditutup. Apakah stok yang sudah berubah di tanggal 1 karena penjualan
 *    atau pengiriman akan menyesuaikan, atau berubah sesuai opname yang
 *    diinput tanggal 31?"
 *
 * Berkas ini menjawabnya dengan angka, bukan dengan ingatan — dan sekaligus
 * mengunci jawabannya supaya tidak berubah diam-diam nanti.
 *
 *   §1 Bahan yang DIHITUNG: yang diterapkan SELISIHnya saat dihitung, jadi
 *      pergerakan tanggal 1 tetap utuh.
 *   §2 Menghitung ulang memperbarui potretnya.
 *   §3 Bahan yang TIDAK dihitung (0182): dinolkan dari keadaan TERAKHIR,
 *      jadi pergerakan tanggal 1 ikut terhapus — itu arti "dianggap habis".
 *   §4 Pergerakan koreksinya bertanggal PENUTUPAN, bukan tanggal menghitung.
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
    business_unit_id uuid, name text, product_type text, base_unit text, is_active boolean default true);
  create table stock_movements (id uuid primary key default gen_random_uuid(),
    business_unit_id uuid, outlet_id uuid, product_id uuid, movement_type text,
    qty_delta numeric, notes text, created_by uuid, created_at timestamptz default now());

  create or replace function is_bu_admin(p_uid uuid, p_bu uuid) returns boolean
    language sql security definer stable as $x$
      select exists (select 1 from membership_scopes ms where ms.user_id = p_uid
        and (ms.role = 'super_admin' or (ms.role = 'bu_admin' and ms.business_unit_id = p_bu))) $x$;
  create or replace function has_outlet_scope(p_uid uuid, p_outlet uuid) returns boolean
    language sql security definer stable as $x$
      select exists (select 1 from membership_scopes ms
        where ms.user_id = p_uid
          and (ms.role = 'super_admin'
               or ms.outlet_id = p_outlet
               or ms.business_unit_id = (select business_unit_id from outlets where id = p_outlet))) $x$;
  create or replace function has_bu_scope(p_uid uuid, p_bu uuid) returns boolean
    language sql security definer stable as $x$
      select exists (select 1 from membership_scopes ms where ms.user_id = p_uid
        and (ms.role = 'super_admin' or ms.business_unit_id = p_bu)) $x$;
  create or replace function is_admin_of_outlet(p_uid uuid, p_outlet uuid) returns boolean
    language sql security definer stable as $x$
      select exists (select 1 from membership_scopes ms join outlets o on o.id = p_outlet
        where ms.user_id = p_uid
          and (ms.role = 'super_admin'
               or (ms.role = 'bu_admin' and ms.business_unit_id = o.business_unit_id)
               or (ms.role = 'outlet_admin' and ms.outlet_id = p_outlet))) $x$;
`);

const jalankan = async (b) =>
  db.exec(fs.readFileSync(path.join(AKAR, 'supabase/migrations', b), 'utf8').replace(/notify pgrst[^;]*;/g, ''));
for (const m of [
  '0085_opname_bernomor.sql',
  '0114_opname_stok_sistem_dari_server.sql',
  '0182_opname_menyeluruh.sql'
]) await jalankan(m);

const BU = (await satu(`insert into business_units (name) values ('Cafe') returning id`)).id;
const OUT = (await satu(`insert into outlets (business_unit_id, name) values ($1,'Serpong') returning id`, [BU])).id;
const ADMIN = '11111111-1111-1111-1111-111111111111';
const STAFF = '22222222-2222-2222-2222-222222222222';
await q(`insert into user_profiles (id, full_name) values ($1,'Admin'),($2,'Budi')`, [ADMIN, STAFF]);
await q(`insert into membership_scopes (user_id, business_unit_id, outlet_id, role) values
  ($1,$3,null,'bu_admin'), ($2,$3,$4,'staff')`, [ADMIN, STAFF, BU, OUT]);

const produk = async (nama) =>
  (await satu(
    `insert into products (business_unit_id, name, product_type, base_unit) values ($1,$2,'raw','gr') returning id`,
    [BU, nama]
  )).id;
const TOMAT = await produk('Tomat');
const BAYAM = await produk('Bayam');
const CABE = await produk('Cabe');

/** Pergerakan stok "biasa" (nota masuk / penjualan / kiriman). */
const gerak = (pid, delta, ket) =>
  q(
    `insert into stock_movements (business_unit_id, outlet_id, product_id, movement_type, qty_delta, notes, created_by)
     values ($1,$2,$3,'adjustment',$4,$5,$6)`,
    [BU, OUT, pid, delta, ket, ADMIN]
  );
const stok = async (pid) =>
  Number((await satu(
    `select coalesce(sum(qty_delta),0) s from stock_movements where outlet_id=$1 and product_id=$2`, [OUT, pid])).s);

// ---- 30 Nov: keadaan awal ----
await gerak(TOMAT, 100, 'stok awal');
await gerak(BAYAM, 40, 'stok awal');
await gerak(CABE, 25, 'stok awal');

await jadi(ADMIN);
const SESI = (await satu(`select buka_opname($1,'opname akhir bulan') as id`, [OUT])).id;

// ---- 31 Nov: staff menghitung. Tomat fisik 92 (sistem 100) ----
await jadi(STAFF);
await q(`select catat_hitungan_opname($1,$2,92,null,null)`, [SESI, TOMAT]);
// Bayam dihitung PAS.
await q(`select catat_hitungan_opname($1,$2,40,null,null)`, [SESI, BAYAM]);
// Cabe TIDAK dihitung sama sekali.

// ---- 1 Des: hidup jalan terus ----
await gerak(TOMAT, -20, 'penjualan 1 Des');
await gerak(TOMAT, 50, 'kiriman masuk 1 Des');
await gerak(CABE, 15, 'kiriman masuk 1 Des');

cek('§0 sebelum ditutup: Tomat 130 (100 - 20 + 50)', await stok(TOMAT), 130);
cek('§0 Cabe 40 (25 + 15)', await stok(CABE), 40);

// ---- 2 Des: admin menutup ----
await jadi(ADMIN);
const jml = Number((await satu(`select tutup_opname($1) as n`, [SESI])).n);

// ===============================================================
console.log('§1 Bahan yang DIHITUNG: selisihnya, bukan angkanya');
// ===============================================================
//
// Yang diterapkan adalah `dihitung - sistem SAAT DIHITUNG` = 92 - 100 = -8.
// Jadi pergerakan tanggal 1 Des tetap utuh, dan hasilnya 130 - 8 = 122.
//
// BUKAN 92. Angka 92 adalah kenyataan tanggal 31; menetapkannya sebagai stok
// tanggal 2 akan menghapus penjualan dan kiriman tanggal 1 tanpa satu pun
// baris yang menjelaskannya.
cek('§1 Tomat jadi 122, bukan 92', await stok(TOMAT), 122);
const koreksiTomat = Number((await satu(
  `select coalesce(sum(qty_delta),0) s from stock_movements where product_id=$1 and count_id=$2`, [TOMAT, SESI])).s);
cek('§1 koreksinya -8 (selisih saat menghitung)', koreksiTomat, -8);
// Bayam dihitung PAS saat itu: tidak ada koreksi sama sekali.
cek('§1 Bayam tanpa koreksi', Number((await satu(
  `select count(*)::int c from stock_movements where product_id=$1 and count_id=$2`, [BAYAM, SESI])).c), 0);
cek('§1 Bayam tetap 40', await stok(BAYAM), 40);

// ===============================================================
console.log('§2 Menghitung ulang memperbarui potretnya');
// ===============================================================
const SESI2 = (await satu(`select buka_opname($1,'sesi kedua') as id`, [OUT])).id;
await jadi(STAFF);
// Dihitung saat sistem 122.
await q(`select catat_hitungan_opname($1,$2,120,null,null)`, [SESI2, TOMAT]);
cek('§2 potret pertama = 122', Number((await satu(
  `select system_qty s from stock_count_items where count_id=$1 and product_id=$2`, [SESI2, TOMAT])).s), 122);
// Stok bergerak lagi, lalu dihitung ULANG.
await gerak(TOMAT, 30, 'kiriman lagi');
await q(`select catat_hitungan_opname($1,$2,148,null,null)`, [SESI2, TOMAT]);
cek('§2 potretnya diperbarui jadi 152', Number((await satu(
  `select system_qty s from stock_count_items where count_id=$1 and product_id=$2`, [SESI2, TOMAT])).s), 152);
// Angka pertama tidak lenyap — ia pindah ke riwayat barisnya.
benar('§2 hitungan pertama tersimpan di `sebelumnya`', JSON.stringify(
  (await satu(`select sebelumnya from stock_count_items where count_id=$1 and product_id=$2`, [SESI2, TOMAT])).sebelumnya
).includes('120'));

// ===============================================================
console.log('§3 Bahan yang TIDAK dihitung: dinolkan dari keadaan TERAKHIR');
// ===============================================================
//
// Cabe tidak pernah disentuh di sesi pertama. Yang dipakai BUKAN stok saat
// sesinya dibuka (25), melainkan keadaan saat PENUTUPAN (40) — jadi kiriman
// tanggal 1 Des ikut terhapus. Itu memang arti "dianggap habis".
cek('§3 Cabe jadi 0', await stok(CABE), 0);
const koreksiCabe = Number((await satu(
  `select coalesce(sum(qty_delta),0) s from stock_movements where product_id=$1 and count_id=$2`, [CABE, SESI])).s);
cek('§3 koreksinya -40, bukan -25', koreksiCabe, -40);
// Barisnya ikut tercatat supaya laporan sesi menyebut apa yang dinolkan.
benar('§3 barisnya tercatat sebagai otomatis', (await satu(
  `select otomatis from stock_count_items where count_id=$1 and product_id=$2`, [SESI, CABE])).otomatis === true);
cek('§3 dua koreksi ditulis sesi ini (Tomat & Cabe)', jml, 2);

// ===============================================================
console.log('§4 Koreksinya bertanggal PENUTUPAN');
// ===============================================================
//
// Pergerakan koreksi memakai `now()` saat ditutup — bukan tanggal menghitung.
// Akibatnya: saldo per tanggal 31 Nov & 1 Des TIDAK berubah surut; koreksinya
// muncul di tanggal penutupan. Menutup sesi di bulan berikutnya berarti
// koreksinya jatuh di bulan berikutnya juga.
const tTutup = (await satu(`select closed_at from stock_counts where id=$1`, [SESI])).closed_at;
const tKoreksi = (await satu(
  `select min(created_at) m from stock_movements where count_id=$1`, [SESI])).m;
benar(
  '§4 pergerakan koreksi lahir pada saat penutupan',
  Math.abs(new Date(tKoreksi).getTime() - new Date(tTutup).getTime()) < 2000,
  `${tKoreksi} vs ${tTutup}`
);

console.log(`\n${gagal === 0 ? '✅' : '❌'} test-opname-sesi-lintas-hari: ${n - gagal}/${n} lulus`);
process.exit(gagal === 0 ? 0 : 1);
