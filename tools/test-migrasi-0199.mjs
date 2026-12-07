/**
 * 0199 — SATU ORDER BERJALAN PER OUTLET-CK-JENIS (PGlite).
 *
 *   §1 Celahnya dibuktikan dulu: sebelum 0199, order kedua memang bisa.
 *   §2 Sesudah 0199, order baru ditolak selagi yang lama masih berjalan.
 *   §3 Kuncinya lepas saat SURAT JALANNYA dikirim, bukan saat harinya ganti.
 *   §4 Order sayur & reguler tidak saling mengunci.
 *   §5 Draft yang terlanjur ada tidak bisa berangkat jadi nomor kedua.
 *   §6 Yang tidak boleh ikut terkunci: membuka draft sendiri, outlet lain, CK lain.
 *   §7 Pesannya menyebut nomor, waktu, dan jalan keluarnya.
 *   §8 Data lama yang sudah dobel TIDAK dirusak migration ini.
 *   §9 Dijalankan dua kali tetap aman.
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

  -- kirim_draft_order (0111) & penutupan order saat surat jalan berangkat
  -- (0103) dibentuk ulang seperlunya: yang diuji di sini adalah 0199, tapi
  -- tanpa keduanya tidak ada cara memindahkan status seperti di dunia nyata.
  -- (Tanpa petik-miring: isi berkas ini satu template literal JavaScript.)
  create or replace function kirim_draft_order(p_order uuid)
  returns void language plpgsql security definer set search_path = public as $x$
  declare v_n int; begin
    if (select status from stock_orders where id = p_order) <> 'draft' then
      raise exception 'Order ini sudah dikirim sebelumnya.';
    end if;
    select count(*) into v_n from stock_order_items where order_id = p_order;
    if v_n = 0 then raise exception 'Draft masih kosong.'; end if;
    update stock_orders set status='open', sent_at=now(), sent_by=auth.uid()
     where id = p_order and status='draft';
  end $x$;

  create or replace function tutup_order_karena_sj(p_order uuid)
  returns void language sql security definer set search_path = public as $x$
    update stock_orders set status='fulfilled', handled_at=now() where id=p_order and status='open';
  $x$;
`);

const pasang = async (b) =>
  db.exec(fs.readFileSync(path.join(AKAR, 'supabase/migrations', b), 'utf8').replace(/notify pgrst[^;]*;/g, ''));
await pasang('0197_order_sayur_jalur_supplier.sql');

const BU = (await satu(`insert into business_units (name) values ('Cafe') returning id`)).id;
const OUT = (await satu(`insert into outlets (business_unit_id, name) values ($1,'AB Gading Serpong') returning id`, [BU])).id;
const OUT2 = (await satu(`insert into outlets (business_unit_id, name) values ($1,'AB Bintaro') returning id`, [BU])).id;
const CK = (await satu(`insert into outlets (business_unit_id, name) values ($1,'Central Kitchen Tangerang') returning id`, [BU])).id;
const CK2 = (await satu(`insert into outlets (business_unit_id, name) values ($1,'CK Jakarta') returning id`, [BU])).id;
const ADMIN = '11111111-1111-1111-1111-111111111111';
const STAFF = '22222222-2222-2222-2222-222222222222';
await q(`insert into user_profiles (id, full_name) values ($1,'Admin'),($2,'Subhan')`, [ADMIN, STAFF]);
await q(`insert into membership_scopes (user_id, business_unit_id, outlet_id, role) values
  ($1,$3,null,'bu_admin'), ($2,$3,null,'staff')`, [ADMIN, STAFF, BU]);

const TOMAT = (await satu(
  `insert into products (business_unit_id, name, category, subcategory, base_unit)
   values ($1,'Tomat','Bahan Kitchen','fresh food','kg') returning id`, [BU])).id;
await jadi(ADMIN);
await q(`select atur_subkategori_sayur($1,$2::text[])`, [BU, ['fresh food']]);
await jadi(STAFF);

const isi = async (order) => q(`insert into stock_order_items (order_id, product_id, qty) values ($1,$2,5)`, [order, TOMAT]);

// ===============================================================
console.log('§1 Celahnya dibuktikan DULU (sebelum 0199)');
// ===============================================================
// Tanpa langkah ini, §2 bisa hijau karena sebab lain — misalnya indeks
// parsial 0111 yang kebetulan menolak, bukan aturan baru yang bekerja.
const A = (await satu(`select buat_atau_ambil_draft_order($1,$2) as id`, [OUT, CK])).id;
await isi(A);
await q(`select kirim_draft_order($1)`, [A]);
cek('§1 order pertama berstatus open', (await satu(`select status from stock_orders where id=$1`, [A])).status, 'open');
const B_LAMA = await galat(`select buat_atau_ambil_draft_order($1,$2)`, [OUT, CK]);
benar('§1 SEBELUM 0199 order kedua memang bisa dibuat', B_LAMA === null, B_LAMA ?? '');

// Dibereskan supaya §2 berangkat dari keadaan yang bersih.
await q(`delete from stock_orders where from_outlet_id=$1 and status='draft'`, [OUT]);

// ===============================================================
await pasang('0199_satu_order_berjalan_per_outlet.sql');
console.log('§2 Sesudah 0199: order baru ditolak');
// ===============================================================
const e2 = await galat(`select buat_atau_ambil_draft_order($1,$2)`, [OUT, CK]);
benar('§2 ditolak', e2 !== null);
// Diperiksa di AWAL kalimat, bukan "ada OR- di suatu tempat": nomornya juga
// muncul lagi di ekor pesan ("batalkan order OR-…"), jadi pola yang longgar
// tetap hijau walau penyebutan pertamanya sudah diganti tanda hubung.
benar('§2 pesannya dibuka dengan nomor order yang menghalangi',
  /^Order OR-\S+ sudah dikirim ke /.test(e2 ?? ''), e2 ?? '');
benar('§2 menyebut nama CK tujuannya', /Central Kitchen Tangerang/.test(e2 ?? ''), e2 ?? '');
benar('§2 menyebut SATU order berjalan sebagai aturannya', /SATU order berjalan/.test(e2 ?? ''), e2 ?? '');
// Penolakan yang tidak menunjuk jalan keluar berakhir jadi telepon ke admin.
benar('§2 menyebut jalan keluarnya (tunggu surat jalan / batalkan)',
  /surat jalan/i.test(e2 ?? '') && /batalkan/i.test(e2 ?? ''), e2 ?? '');

// Penjagaannya di DATABASE, bukan cuma di fungsi: insert langsung pun ditolak.
const e2b = await galat(
  `insert into stock_orders (business_unit_id, from_outlet_id, to_outlet_id, status, jenis, code)
   values ($1,$2,$3,'draft','reguler','OR-SELUNDUPAN')`, [BU, OUT, CK]);
benar('§2 insert langsung ikut ditolak trigger', e2b !== null, e2b ?? '');

// ===============================================================
console.log('§3 Kuncinya lepas saat SURAT JALANNYA dikirim');
// ===============================================================
// Bukan saat harinya berganti, dan bukan saat CK membuat draft surat jalan.
// Di siklus "order tgl 5 → prepare tgl 6 → kirim tgl 7", order berikutnya
// baru boleh lahir pada langkah terakhir.
await q(`update stock_orders set created_at = now() - interval '2 days', sent_at = now() - interval '2 days' where id=$1`, [A]);
const e3 = await galat(`select buat_atau_ambil_draft_order($1,$2)`, [OUT, CK]);
benar('§3 hari berganti TIDAK melepas kuncinya', e3 !== null, e3 ?? '');

await q(`select tutup_order_karena_sj($1)`, [A]);
const C = (await satu(`select buat_atau_ambil_draft_order($1,$2) as id`, [OUT, CK])).id;
benar('§3 sesudah surat jalannya dikirim, order baru boleh lahir', !!C);
cek('§3 dan ia memang dokumen baru', C !== A, true);

// Order yang DIBATALKAN juga melepas kuncinya — itu jalan keluar yang
// disebutkan pesan penolakannya, jadi ia harus benar-benar bekerja.
await isi(C);
await q(`select kirim_draft_order($1)`, [C]);
await q(`update stock_orders set status='cancelled' where id=$1`, [C]);
const D = await galat(`select buat_atau_ambil_draft_order($1,$2)`, [OUT, CK]);
benar('§3 order yang dibatalkan melepas kuncinya', D === null, D ?? '');
await q(`delete from stock_orders where id in (select id from stock_orders where from_outlet_id=$1 and status='draft')`, [OUT]);

// ===============================================================
console.log('§4 Sayur & reguler tidak saling mengunci');
// ===============================================================
const REG = (await satu(`select buat_atau_ambil_draft_order($1,$2) as id`, [OUT, CK])).id;
await isi(REG);
await q(`select kirim_draft_order($1)`, [REG]);
const SAY = await galat(`select buat_atau_ambil_draft_order($1,$2,'sayur')`, [OUT, CK]);
benar('§4 order sayur tetap bisa walau order reguler sedang berjalan', SAY === null, SAY ?? '');

const idSay = (await satu(`select id from stock_orders where from_outlet_id=$1 and jenis='sayur' and status='draft'`, [OUT])).id;
await isi(idSay);
await q(`select kirim_draft_order($1)`, [idSay]);
// Dan sesudah keduanya berjalan, masing-masing mengunci jenisnya sendiri.
const e4a = await galat(`select buat_atau_ambil_draft_order($1,$2,'sayur')`, [OUT, CK]);
benar('§4 order sayur kedua ditolak', /SY-/.test(e4a ?? ''), e4a ?? '');
benar('§4 pesannya menyebut "Order Sayur", bukan "Order"', /Order Sayur/.test(e4a ?? ''), e4a ?? '');
const e4b = await galat(`select buat_atau_ambil_draft_order($1,$2)`, [OUT, CK]);
benar('§4 order reguler kedua tetap ditolak oleh yang reguler', /OR-/.test(e4b ?? ''), e4b ?? '');

// ===============================================================
console.log('§6 Yang TIDAK boleh ikut terkunci');
// ===============================================================
// Outlet LAIN tidak terpengaruh — kuncinya per outlet, bukan per CK.
const e6a = await galat(`select buat_atau_ambil_draft_order($1,$2)`, [OUT2, CK]);
benar('§6 outlet lain tetap bisa memesan ke CK yang sama', e6a === null, e6a ?? '');
// CK LAIN juga tidak: outlet yang dilayani dua CK memesan ke keduanya.
const e6b = await galat(`select buat_atau_ambil_draft_order($1,$2)`, [OUT, CK2]);
benar('§6 CK lain tetap bisa dipesan', e6b === null, e6b ?? '');

// MEMBUKA DRAFT SENDIRI tidak boleh ditolak oleh keberadaan dirinya sendiri.
// Ini kesalahan urutan yang paling mudah dibuat: memeriksa "ada order
// berjalan?" SEBELUM mencari draft yang sudah ada.
const idCk2 = (await satu(`select id from stock_orders where from_outlet_id=$1 and to_outlet_id=$2 and status='draft'`, [OUT, CK2])).id;
cek('§6 membuka draft sendiri mengembalikan draft yang sama',
  (await satu(`select buat_atau_ambil_draft_order($1,$2) as id`, [OUT, CK2])).id, idCk2);

// ===============================================================
console.log('§5 Draft yang terlanjur ada tidak bisa berangkat jadi nomor kedua');
// ===============================================================
// Draft yang lahir SEBELUM 0199 sah adanya — tapi mengirimnya akan menaruh
// nomor kedua di meja CK, dan itu persis yang hendak dicegah.
//
// Keadaannya dibangun dengan MEMATIKAN triggernya sebentar: sesudah 0199 ia
// memang tidak bisa lahir lagi lewat jalur mana pun, dan itulah yang membuat
// jalur UPDATE mudah dikira tidak perlu dijaga.
const OUT3 = (await satu(`insert into outlets (business_unit_id, name) values ($1,'AB Alam Sutera') returning id`, [BU])).id;
await q(`alter table stock_orders disable trigger trg_tolak_order_berjalan_ganda`);
const LEGACY = (await satu(
  `insert into stock_orders (business_unit_id, from_outlet_id, to_outlet_id, status, jenis, code, created_by, sent_at)
   values ($1,$2,$3,'open','reguler','OR-LAMA-0001',$4, now()) returning id`,
  [BU, OUT3, CK, ADMIN])).id;
const DRAFT_LAMA = (await satu(
  `insert into stock_orders (business_unit_id, from_outlet_id, to_outlet_id, status, jenis, code, created_by)
   values ($1,$2,$3,'draft','reguler','OR-LAMA-0002',$4) returning id`,
  [BU, OUT3, CK, ADMIN])).id;
await q(`alter table stock_orders enable trigger trg_tolak_order_berjalan_ganda`);
await isi(DRAFT_LAMA);

const e5 = await galat(`select kirim_draft_order($1)`, [DRAFT_LAMA]);
benar('§5 draft lama ditolak saat hendak dikirim', e5 !== null, e5 ?? '');
benar('§5 pesannya menyebut order yang menghalanginya', /OR-LAMA-0001/.test(e5 ?? ''), e5 ?? '');
cek('§5 dan statusnya tidak ikut berubah',
  (await satu(`select status from stock_orders where id=$1`, [DRAFT_LAMA])).status, 'draft');
// Begitu yang lama selesai, draft lama itu boleh berangkat — tidak dihukum
// selamanya hanya karena lahir sebelum aturannya ada.
await q(`select tutup_order_karena_sj($1)`, [LEGACY]);
benar('§5 sesudah yang lama selesai, draft itu boleh dikirim',
  (await galat(`select kirim_draft_order($1)`, [DRAFT_LAMA])) === null);

// ===============================================================
console.log('§7 Menyunting order yang sudah berjalan tidak ikut ditolak');
// ===============================================================
// Trigger yang memeriksa setiap UPDATE akan menolak order berjalan karena
// keberadaan DIRINYA SENDIRI di langkah berikutnya — layar edit & catatan
// mati total tanpa ada yang mengerti kenapa.
const e7 = await galat(`update stock_orders set notes='titip tomat yang matang' where id=$1`, [LEGACY]);
benar('§7 mengubah catatan order berjalan tetap boleh', e7 === null, e7 ?? '');
const e7b = await galat(`update stock_orders set status='fulfilled' where id=$1`, [LEGACY]);
benar('§7 menutup order berjalan tetap boleh', e7b === null, e7b ?? '');

// MENULIS STATUS YANG SAMA bukan perpindahan keadaan, dan tidak boleh
// diperlakukan sebagai order baru. Tanpa penjagaan "old.status = new.status",
// setiap penyimpanan yang kebetulan ikut menulis kolom status akan ditolak
// oleh keberadaan order lain yang sah — dan layarnya mati tanpa ada yang
// mengerti kenapa.
await q(`alter table stock_orders disable trigger trg_tolak_order_berjalan_ganda`);
const KEMBAR_A = (await satu(
  `insert into stock_orders (business_unit_id, from_outlet_id, to_outlet_id, status, jenis, code, sent_at)
   values ($1,$2,$3,'open','reguler','OR-KEMBAR-1', now()) returning id`, [BU, OUT3, CK])).id;
const KEMBAR_B = (await satu(
  `insert into stock_orders (business_unit_id, from_outlet_id, to_outlet_id, status, jenis, code)
   values ($1,$2,$3,'draft','reguler','OR-KEMBAR-2') returning id`, [BU, OUT3, CK])).id;
await q(`alter table stock_orders enable trigger trg_tolak_order_berjalan_ganda`);
const e7c = await galat(`update stock_orders set status='draft', notes='disunting' where id=$1`, [KEMBAR_B]);
benar('§7 menulis status yang SAMA tidak dianggap order baru', e7c === null, e7c ?? '');
// Tapi memindahkannya ke 'open' tetap ditolak — itu memang nomor kedua.
benar('§7 dan memindahkannya ke open tetap ditolak',
  (await galat(`update stock_orders set status='open' where id=$1`, [KEMBAR_B])) !== null);
await q(`delete from stock_orders where id in ($1,$2)`, [KEMBAR_A, KEMBAR_B]);

// ===============================================================
console.log('§8 Data lama yang sudah dobel tidak dirusak');
// ===============================================================
// Migration ini sengaja TIDAK menyentuh data. Dua order 'open' yang sudah
// terlanjur ada harus tetap ada sesudah migrationnya dijalankan — menghapus
// atau mengubahnya diam-diam berarti menghilangkan pesanan orang.
await q(`delete from stock_orders where from_outlet_id=$1`, [OUT2]);
// Triggernya dimatikan sebentar: keadaan ini TIDAK bisa lagi dibuat lewat
// jalur mana pun sesudah 0199 — dan justru keadaan itu yang harus selamat.
await q(`alter table stock_orders disable trigger trg_tolak_order_berjalan_ganda`);
await q(`insert into stock_orders (business_unit_id, from_outlet_id, to_outlet_id, status, jenis, code, sent_at)
         values ($1,$2,$3,'open','reguler','OR-DOBEL-1', now()), ($1,$2,$3,'open','reguler','OR-DOBEL-2', now())`,
  [BU, OUT2, CK]);
await q(`alter table stock_orders enable trigger trg_tolak_order_berjalan_ganda`);
await pasang('0199_satu_order_berjalan_per_outlet.sql');
cek('§8 kedua order dobel masih ada sesudah migration diulang',
  Number((await satu(`select count(*)::int c from stock_orders where from_outlet_id=$1 and status='open'`, [OUT2])).c), 2);

// ===============================================================
console.log('§9 Diulang tetap aman & wewenang tidak longgar');
// ===============================================================
const e9 = await galat(`select buat_atau_ambil_draft_order($1,$2)`, [OUT2, CK]);
benar('§9 aturannya tetap berlaku sesudah migration dijalankan dua kali', e9 !== null, e9 ?? '');
await jadi(null);
benar('§9 tanpa login tetap ditolak',
  /Harus login/.test(await galat(`select buat_atau_ambil_draft_order($1,$2)`, [OUT, CK2]) ?? ''));
const LUAR = '33333333-3333-3333-3333-333333333333';
await q(`insert into user_profiles (id, full_name) values ($1,'Orang Luar')`, [LUAR]);
await jadi(LUAR);
benar('§9 orang di luar outlet pemesan tetap ditolak',
  /tidak terdaftar di outlet/.test(await galat(`select buat_atau_ambil_draft_order($1,$2)`, [OUT, CK2]) ?? ''));

await db.close();
console.log(gagal ? `\n${gagal}/${n} GAGAL` : `\n✅ ${n}/${n} lulus`);
process.exit(gagal ? 1 : 0);
