/**
 * 0198 — KETERANGAN PER BARIS DI DRAFT ORDER (PGlite).
 *
 *   §1 Keterangan tersimpan, dan ikut saat barisnya baru.
 *   §2 Kunci `keterangan` yang TIDAK ADA = jangan sentuh (PWA lama).
 *   §3 Kunci yang ADA tapi kosong = dihapus (memang itu maksudnya).
 *   §4 Dua orang mengisi satu draft: keterangan A tidak hilang karena B.
 *   §5 Penjagaan lama 0184 tidak ikut longgar.
 *   §6 Dijalankan dua kali tetap aman.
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
    business_unit_id uuid, name text, base_unit text);
  create table stock_orders (
    id uuid primary key default gen_random_uuid(), code text,
    business_unit_id uuid, from_outlet_id uuid, to_outlet_id uuid,
    status text not null default 'draft', notes text,
    created_by uuid, created_at timestamptz default now(),
    edited_by uuid, edited_at timestamptz);
  create table stock_order_items (
    id uuid primary key default gen_random_uuid(),
    order_id uuid references stock_orders(id) on delete cascade,
    product_id uuid, qty numeric);
  create unique index stock_order_items_satu_produk on stock_order_items(order_id, product_id);

  create or replace function has_outlet_scope(p_uid uuid, p_outlet uuid) returns boolean
    language sql security definer stable as $x$
      select exists (select 1 from membership_scopes ms
        where ms.user_id=p_uid and (ms.role='super_admin' or ms.outlet_id=p_outlet)) $x$;

  -- Bentuk 0184 dipasang dulu, supaya penjaga dependensi di 0198 menemukannya
  -- dan supaya yang diuji benar-benar PERUBAHANNYA, bukan fungsi yang lahir
  -- dari berkas uji ini sendiri.
  create or replace function ubah_draft_order(p_order uuid, p_ubah jsonb, p_hapus uuid[], p_notes text)
  returns jsonb language plpgsql security definer as $x$
  begin
    raise exception 'bentuk 0184 (belum diganti 0198)';
  end $x$;
`);

const pasang = async (b) =>
  db.exec(fs.readFileSync(path.join(AKAR, 'supabase/migrations', b), 'utf8').replace(/notify pgrst[^;]*;/g, ''));

// ===============================================================
console.log('§0 Penjaga dependensi');
// ===============================================================
// Kalau 0184 belum pernah dijalankan, 0198 harus BERHENTI dengan kalimat yang
// menyebut berkasnya — bukan terpasang rapi lalu gagal berminggu-minggu
// kemudian. Postgres tidak memeriksa isi plpgsql saat fungsinya dibuat, jadi
// kesalahan urutan migration tidak terdeteksi dengan sendirinya.
{
  const db2 = new PGlite();
  const e = await (async () => {
    try {
      await db2.exec(
        fs.readFileSync(path.join(AKAR, 'supabase/migrations/0198_keterangan_per_baris_order.sql'), 'utf8')
          .replace(/notify pgrst[^;]*;/g, '')
      );
      return null;
    } catch (err) { return String(err.message ?? err); }
  })();
  benar('§0 berhenti kalau 0184 belum ada', /0184/.test(e ?? ''), e ?? '(tidak ada galat)');
  await db2.close();
}

await pasang('0198_keterangan_per_baris_order.sql');

const BU = (await satu(`insert into business_units (name) values ('Cafe') returning id`)).id;
const OUT = (await satu(`insert into outlets (business_unit_id, name) values ($1,'AB Serpong') returning id`, [BU])).id;
const CK = (await satu(`insert into outlets (business_unit_id, name) values ($1,'CK') returning id`, [BU])).id;
const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';
const LUAR = '33333333-3333-3333-3333-333333333333';
await q(`insert into user_profiles (id, full_name) values ($1,'Bar'),($2,'Kitchen'),($3,'Luar')`, [A, B, LUAR]);
await q(`insert into membership_scopes (user_id, business_unit_id, outlet_id, role) values
  ($1,$4,$5,'staff'), ($2,$4,$5,'staff'), ($3,$4,null,'staff')`, [A, B, LUAR, BU, OUT]);

const produk = async (nama) =>
  (await satu(`insert into products (business_unit_id, name, base_unit) values ($1,$2,'kg') returning id`, [BU, nama])).id;
const TOMAT = await produk('Tomat');
const BAYAM = await produk('Bayam');
const PISANG = await produk('Pisang');

const ORD = (await satu(
  `insert into stock_orders (business_unit_id, from_outlet_id, to_outlet_id, status, created_by, code)
   values ($1,$2,$3,'draft',$4,'SY-0001') returning id`, [BU, OUT, CK, A])).id;

const isi = async () =>
  (await q(
    `select p.name, i.qty::float q, i.keterangan from stock_order_items i
       join products p on p.id = i.product_id where i.order_id = $1 order by p.name`, [ORD])).rows;

// ===============================================================
console.log('§1 Keterangan tersimpan');
// ===============================================================
await jadi(A);
await q(`select ubah_draft_order($1,$2::jsonb,'{}'::uuid[],null)`, [
  ORD,
  JSON.stringify([
    { product_id: TOMAT, qty: 3, keterangan: 'yang matang' },
    { product_id: PISANG, qty: 2, keterangan: 'kepok, bukan ambon' }
  ])
]);
cek('§1 dua baris dengan keterangannya', await isi(), [
  { name: 'Pisang', q: 2, keterangan: 'kepok, bukan ambon' },
  { name: 'Tomat', q: 3, keterangan: 'yang matang' }
]);

// ===============================================================
console.log('§2 Kunci yang TIDAK ADA = jangan sentuh');
// ===============================================================
// Inilah yang melindungi PWA lama di HP staff: ia belum tahu kolom ini ada,
// dan kiriman jumlahnya tidak boleh menghapus kalimat rekannya.
await q(`select ubah_draft_order($1,$2::jsonb,'{}'::uuid[],null)`, [
  ORD, JSON.stringify([{ product_id: TOMAT, qty: 5 }])
]);
cek('§2 jumlah berubah, keterangan utuh',
  (await isi()).find((r) => r.name === 'Tomat'), { name: 'Tomat', q: 5, keterangan: 'yang matang' });

// PUTARAN LOOP TIDAK BOLEH MEMBOCORKAN NILAI KE BARIS BERIKUTNYA.
//
// Baris pertama membawa keterangan, baris kedua TIDAK. Kalau variabelnya
// dipakai ulang tanpa cabang yang benar, Bayam akan mewarisi "yang segar"
// milik Tomat — kesalahan yang tidak terlihat sampai ada yang membaca surat
// jalannya dan bingung kenapa dua baris berbunyi sama.
await q(`select ubah_draft_order($1,$2::jsonb,'{}'::uuid[],null)`, [
  ORD,
  JSON.stringify([
    { product_id: TOMAT, qty: 6, keterangan: 'yang segar' },
    { product_id: BAYAM, qty: 1 }
  ])
]);
cek('§2 baris baru tanpa kunci tidak mewarisi keterangan baris sebelumnya',
  (await isi()).find((r) => r.name === 'Bayam'), { name: 'Bayam', q: 1, keterangan: null });
cek('§2 yang membawa kunci tetap berubah',
  (await isi()).find((r) => r.name === 'Tomat').keterangan, 'yang segar');

// ===============================================================
console.log('§3 Kunci ADA tapi kosong = dihapus');
// ===============================================================
await q(`select ubah_draft_order($1,$2::jsonb,'{}'::uuid[],null)`, [
  ORD, JSON.stringify([{ product_id: TOMAT, qty: 6, keterangan: '   ' }])
]);
cek('§3 keterangan sengaja dikosongkan jadi null',
  (await isi()).find((r) => r.name === 'Tomat').keterangan, null);

// ===============================================================
console.log('§4 Dua orang, satu draft');
// ===============================================================
// Lost update bentuk halus: jumlahnya tetap benar di kedua HP, yang hilang
// cuma kalimatnya — dan tidak ada galat di mana pun.
await jadi(A);
await q(`select ubah_draft_order($1,$2::jsonb,'{}'::uuid[],null)`, [
  ORD, JSON.stringify([{ product_id: PISANG, qty: 2, keterangan: 'kepok, bukan ambon' }])
]);
await jadi(B);
// B membuka layarnya SEBELUM A menulis kalimat di atas, jadi salinannya masih
// memuat Pisang tanpa keterangan. Karena yang dikirim cuma SELISIH miliknya,
// Pisang tidak ikut sama sekali.
await q(`select ubah_draft_order($1,$2::jsonb,'{}'::uuid[],null)`, [
  ORD, JSON.stringify([{ product_id: BAYAM, qty: 4, keterangan: 'yang muda' }])
]);
cek('§4 keterangan A selamat', (await isi()).find((r) => r.name === 'Pisang').keterangan, 'kepok, bukan ambon');
cek('§4 keterangan B masuk', (await isi()).find((r) => r.name === 'Bayam').keterangan, 'yang muda');

// ===============================================================
console.log('§5 Penjagaan lama tidak longgar');
// ===============================================================
await jadi(LUAR);
benar('§5 orang di luar outlet asal ditolak',
  /staff outlet asal/.test(await galat(`select ubah_draft_order($1,$2::jsonb,'{}'::uuid[],null)`,
    [ORD, JSON.stringify([{ product_id: TOMAT, qty: 1 }])]) ?? ''));
await jadi(A);
await q(`update stock_orders set status='open' where id=$1`, [ORD]);
benar('§5 order yang sudah dikirim ke CK tetap terkunci',
  /sudah dikirim ke CK/.test(await galat(`select ubah_draft_order($1,$2::jsonb,'{}'::uuid[],null)`,
    [ORD, JSON.stringify([{ product_id: TOMAT, qty: 1 }])]) ?? ''));
await q(`update stock_orders set status='draft' where id=$1`, [ORD]);
// qty <= 0 tetap dilewati (di draft order, "pesan 0" sama dengan tidak pesan).
const sebelum = (await isi()).length;
await q(`select ubah_draft_order($1,$2::jsonb,'{}'::uuid[],null)`, [
  ORD, JSON.stringify([{ product_id: TOMAT, qty: 0, keterangan: 'abaikan' }])
]);
cek('§5 baris ber-qty 0 tidak menambah apa pun', (await isi()).length, sebelum);
// `p_notes null` tetap berarti "jangan sentuh".
await q(`update stock_orders set notes='catatan lama' where id=$1`, [ORD]);
await q(`select ubah_draft_order($1,$2::jsonb,'{}'::uuid[],null)`, [
  ORD, JSON.stringify([{ product_id: TOMAT, qty: 2 }])
]);
cek('§5 catatan tidak terhapus oleh null',
  (await satu(`select notes from stock_orders where id=$1`, [ORD])).notes, 'catatan lama');
// `p_hapus` masih bekerja.
await q(`select ubah_draft_order($1,'[]'::jsonb,$2::uuid[],null)`, [ORD, [BAYAM]]);
benar('§5 p_hapus masih membuang barisnya', !(await isi()).some((r) => r.name === 'Bayam'));

// ===============================================================
console.log('§6 Diulang tetap aman');
// ===============================================================
await pasang('0198_keterangan_per_baris_order.sql');
await jadi(A);
await q(`select ubah_draft_order($1,$2::jsonb,'{}'::uuid[],null)`, [
  ORD, JSON.stringify([{ product_id: TOMAT, qty: 9, keterangan: 'tetap jalan' }])
]);
cek('§6 masih bekerja sesudah dijalankan dua kali',
  (await isi()).find((r) => r.name === 'Tomat'), { name: 'Tomat', q: 9, keterangan: 'tetap jalan' });
// `add column if not exists` tidak boleh menghapus isi kolomnya.
cek('§6 keterangan lama tidak hilang karena migration diulang',
  (await isi()).find((r) => r.name === 'Pisang').keterangan, 'kepok, bukan ambon');

await db.close();
console.log(gagal ? `\n${gagal}/${n} GAGAL` : `\n✅ ${n}/${n} lulus`);
process.exit(gagal ? 1 : 0);
