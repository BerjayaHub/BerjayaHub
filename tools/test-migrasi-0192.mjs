/**
 * MIGRATION 0192 — PRESENSI TERLIHAT ADMIN OUTLET BASIS (PGlite + RLS).
 *
 * ============ KASUS YANG DILAPORKAN, DIPERAGAKAN ULANG ============
 *
 * Riyan berbasis di Central Kitchen. Dua hari ia absen di Awal Bermula
 * Serpong. Iis — admin OUTLET Central Kitchen — menarik rekap NBM outletnya
 * dan mendapat Rp88.000; super admin menarik rekap yang sama dan mendapat
 * Rp132.000. Tidak ada galat di mana pun.
 *
 *   §0 SEBELUM 0192: barisnya memang hilang (kalau tidak, §1 tidak
 *      membuktikan apa pun).
 *   §1 SESUDAH: admin outlet basis melihat seluruh barisnya.
 *   §2 Batasnya tidak melebar: basis outlet lain tetap tertutup.
 *   §3 Staff biasa & orang BU lain tetap tertutup.
 *   §4 Admin outlet FISIK tetap bisa melihat (pintu lama tidak rusak).
 *   §5 Foto selfienya ikut terbuka — kalau tidak, perbaikannya cuma setengah.
 *   §6 Hak TULIS tidak ikut melebar.
 *   §7 Dijalankan dua kali tetap aman.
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

await db.exec(`
  create role authenticated;
  create schema if not exists auth;
  create schema if not exists storage;
  create or replace function auth.uid() returns uuid language sql stable as $x$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $x$;

  create table business_units (id uuid primary key default gen_random_uuid(), name text);
  create table outlets (id uuid primary key default gen_random_uuid(), business_unit_id uuid, name text);
  create table user_profiles (id uuid primary key, full_name text);
  create table membership_scopes (
    id uuid primary key default gen_random_uuid(),
    user_id uuid, business_unit_id uuid, outlet_id uuid, role text);

  create or replace function is_bu_admin(p_uid uuid, p_bu uuid) returns boolean
    language sql security definer stable as $x$
      select exists (select 1 from membership_scopes ms where ms.user_id = p_uid
        and (ms.role = 'super_admin' or (ms.business_unit_id = p_bu and ms.role = 'bu_admin'))) $x$;
  create or replace function is_admin_of_outlet(p_uid uuid, p_outlet uuid) returns boolean
    language sql security definer stable as $x$
      select exists (
        select 1 from membership_scopes ms join outlets o on o.id = p_outlet
         where ms.user_id = p_uid
           and (ms.role = 'super_admin'
                or (ms.role = 'bu_admin' and ms.business_unit_id = o.business_unit_id)
                or (ms.role = 'outlet_admin' and ms.outlet_id = p_outlet))) $x$;

  -- Bentuk seperlunya dari attendance_records + policy 0003 & 0011.
  create table attendance_records (
    id uuid primary key default gen_random_uuid(),
    user_id uuid references user_profiles(id),
    business_unit_id uuid,
    outlet_id uuid references outlets(id),
    nbm_business_unit_id uuid,
    nbm_outlet_id uuid references outlets(id),
    clock_in_at timestamptz default now(),
    clock_out_at timestamptz,
    clock_in_photo_path text,
    clock_out_photo_path text,
    notes text);
  alter table attendance_records enable row level security;
  create policy attendance_select_own on attendance_records
    for select using (user_id = auth.uid());
  create policy attendance_select_admin on attendance_records
    for select using (is_admin_of_outlet(auth.uid(), outlet_id));
  create policy attendance_select_admin_nbm on attendance_records
    for select using (nbm_business_unit_id is not null and is_bu_admin(auth.uid(), nbm_business_unit_id));
  create policy attendance_update_admin on attendance_records
    for update using (is_admin_of_outlet(auth.uid(), outlet_id))
    with check (is_admin_of_outlet(auth.uid(), outlet_id));
  create policy attendance_update_admin_nbm on attendance_records
    for update using (nbm_business_unit_id is not null and is_bu_admin(auth.uid(), nbm_business_unit_id))
    with check (nbm_business_unit_id is not null and is_bu_admin(auth.uid(), nbm_business_unit_id));

  -- Tiruan storage.objects + policy selfie 0027.
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  create or replace function storage.foldername(p text) returns text[]
    language sql immutable as $x$ select string_to_array(p, '/') $x$;
  alter table storage.objects enable row level security;
  create policy attendance_selfie_select on storage.objects
    for select using (
      bucket_id = 'attendance-selfies'
      and (
        is_admin_of_outlet(auth.uid(), (storage.foldername(name))[1]::uuid)
        or exists (
          select 1 from attendance_records ar
          where ar.user_id = auth.uid()
            and (ar.clock_in_photo_path = storage.objects.name or ar.clock_out_photo_path = storage.objects.name)
        )
      )
    );

  grant usage on schema public, storage to authenticated;
  grant select, insert, update, delete on all tables in schema public to authenticated;
  grant select on all tables in schema storage to authenticated;
  grant execute on all functions in schema public to authenticated;
  grant execute on all functions in schema storage to authenticated;
`);

// PGlite menjalankan query sebagai PEMILIK tabel, dan Postgres TIDAK
// menerapkan RLS pada pemilik. Tanpa `set role authenticated`, SELURUH
// pemeriksaan di bawah akan hijau tanpa menguji apa pun.
const sebagai = async (uid) => {
  await q(`reset role`);
  await q(`select set_config('request.jwt.claim.sub', $1, false)`, [uid]);
  await q(`set role authenticated`);
};
const sebagaiPemilik = () => q(`reset role`);

const CAFE = (await satu(`insert into business_units (name) values ('Awal Bermula Cafe') returning id`)).id;
const CK = (await satu(`insert into outlets (business_unit_id, name) values ($1,'Central Kitchen Tangerang') returning id`, [CAFE])).id;
const SERPONG = (await satu(`insert into outlets (business_unit_id, name) values ($1,'Awal Bermula Serpong') returning id`, [CAFE])).id;
const BU2 = (await satu(`insert into business_units (name) values ('BU Lain') returning id`)).id;
const LUAR = (await satu(`insert into outlets (business_unit_id, name) values ($1,'Cabang Lain') returning id`, [BU2])).id;

const IIS = '11111111-1111-1111-1111-111111111111';     // admin OUTLET Central Kitchen
const ADMSER = '22222222-2222-2222-2222-222222222222';  // admin OUTLET Serpong
const RIYAN = '33333333-3333-3333-3333-333333333333';   // staff, basis CK
const SUPER = '44444444-4444-4444-4444-444444444444';   // super admin
const ORANGLUAR = '55555555-5555-5555-5555-555555555555';
for (const [id, nm] of [[IIS, 'Iis Nurlailah'], [ADMSER, 'Admin Serpong'], [RIYAN, 'Riyan'], [SUPER, 'Iko'], [ORANGLUAR, 'Orang Luar']]) {
  await q(`insert into user_profiles (id, full_name) values ($1,$2)`, [id, nm]);
}
await q(`insert into membership_scopes (user_id, business_unit_id, outlet_id, role) values ($1,$2,$3,'outlet_admin')`, [IIS, CAFE, CK]);
await q(`insert into membership_scopes (user_id, business_unit_id, outlet_id, role) values ($1,$2,$3,'outlet_admin')`, [ADMSER, CAFE, SERPONG]);
await q(`insert into membership_scopes (user_id, business_unit_id, outlet_id, role) values ($1,$2,$3,'staff')`, [RIYAN, CAFE, CK]);
await q(`insert into membership_scopes (user_id, business_unit_id, outlet_id, role) values ($1,null,null,'super_admin')`, [SUPER]);
await q(`insert into membership_scopes (user_id, business_unit_id, outlet_id, role) values ($1,$2,$3,'outlet_admin')`, [ORANGLUAR, BU2, LUAR]);

// 5 hari Riyan: 3 di CK, 2 di Serpong — basisnya SELALU Central Kitchen.
const buatHari = async (fisik, tgl) =>
  (await satu(
    `insert into attendance_records (user_id, business_unit_id, outlet_id, nbm_business_unit_id, nbm_outlet_id, clock_in_at, clock_out_at, clock_in_photo_path)
     values ($1,$2,$3,$2,$4,$5::timestamptz,$5::timestamptz + interval '8 hours', $6) returning id`,
    [RIYAN, CAFE, fisik, CK, tgl, `${fisik}/${tgl}_in.jpg`]
  )).id;
for (const t of ['2026-11-23', '2026-11-24', '2026-11-25']) await buatHari(CK, t);
const idSerpong = [];
for (const t of ['2026-11-26', '2026-11-27']) idSerpong.push(await buatHari(SERPONG, t));
for (const r of (await q(`select clock_in_photo_path p from attendance_records`)).rows) {
  await q(`insert into storage.objects (bucket_id, name) values ('attendance-selfies', $1)`, [r.p]);
}

/** Berapa baris presensi Riyan yang TERLIHAT oleh user ini. */
const terlihat = async (uid) => {
  await sebagai(uid);
  const r = await satu(`select count(*)::int c from attendance_records where user_id = $1`, [RIYAN]);
  await sebagaiPemilik();
  return Number(r.c);
};
const fotoTerlihat = async (uid) => {
  await sebagai(uid);
  const r = await satu(`select count(*)::int c from storage.objects where bucket_id = 'attendance-selfies'`);
  await sebagaiPemilik();
  return Number(r.c);
};

// ===============================================================
console.log('§0 SEBELUM 0192: barisnya memang hilang');
// ===============================================================
//
// Kalau keadaan awalnya ternyata sudah benar, seluruh §1 di bawah akan hijau
// tanpa 0192 mengerjakan apa pun.
cek('§0 super admin melihat 5 hari', await terlihat(SUPER), 5);
cek('§0 admin outlet BASIS cuma melihat 3 — inilah bugnya', await terlihat(IIS), 3);
cek('§0 fotonya pun cuma 3', await fotoTerlihat(IIS), 3);

const jalankan = async (b) =>
  db.exec(fs.readFileSync(path.join(AKAR, 'supabase/migrations', b), 'utf8').replace(/notify pgrst[^;]*;/g, ''));
await jalankan('0192_presensi_terlihat_admin_outlet_basis.sql');

// ===============================================================
console.log('§1 SESUDAH: seluruh baris staffnya terlihat');
// ===============================================================
cek('§1 admin outlet basis melihat 5 hari', await terlihat(IIS), 5);
cek('§1 super admin tidak berubah', await terlihat(SUPER), 5);
// Dua hari yang hilang itulah selisih Rp44.000 di layar yang dilaporkan.
await sebagai(IIS);
cek(
  '§1 dua hari di Serpong ikut terbaca',
  Number((await satu(`select count(*)::int c from attendance_records where outlet_id = $1`, [SERPONG])).c),
  2
);
await sebagaiPemilik();

// ===============================================================
console.log('§2 Batasnya tidak melebar');
// ===============================================================
// Staff lain yang basisnya Serpong: TIDAK boleh ikut terlihat oleh admin CK,
// walau orangnya kebetulan absen di CK.
const BUDI = '66666666-6666-6666-6666-666666666666';
await q(`insert into user_profiles (id, full_name) values ($1,'Budi')`, [BUDI]);
await q(`insert into membership_scopes (user_id, business_unit_id, outlet_id, role) values ($1,$2,$3,'staff')`, [BUDI, CAFE, SERPONG]);
await q(
  `insert into attendance_records (user_id, business_unit_id, outlet_id, nbm_business_unit_id, nbm_outlet_id, clock_in_at)
   values ($1,$2,$3,$2,$4,'2026-11-28')`,
  [BUDI, CAFE, SERPONG, SERPONG]
);
await sebagai(IIS);
cek(
  '§2 staff basis Serpong tidak ikut terlihat',
  Number((await satu(`select count(*)::int c from attendance_records where user_id = $1`, [BUDI])).c),
  0
);
await sebagaiPemilik();
// Dan sebaliknya: admin Serpong melihat Budi, DAN melihat dua hari Riyan di
// outletnya (pintu lama, lewat outlet fisik) — tapi tidak tiga hari CK-nya.
cek('§2 admin Serpong melihat 2 hari Riyan saja', await terlihat(ADMSER), 2);
await sebagai(ADMSER);
cek(
  '§2 admin Serpong tetap melihat staffnya sendiri',
  Number((await satu(`select count(*)::int c from attendance_records where user_id = $1`, [BUDI])).c),
  1
);
await sebagaiPemilik();

// ===============================================================
console.log('§3 Yang tidak berhak tetap tertutup');
// ===============================================================
cek('§3 orang BU lain tidak melihat apa pun', await terlihat(ORANGLUAR), 0);
// Staff melihat miliknya sendiri — tidak lebih, tidak kurang.
cek('§3 Riyan melihat 5 harinya sendiri', await terlihat(RIYAN), 5);
await sebagai(RIYAN);
cek(
  '§3 dan tidak melihat milik orang lain',
  Number((await satu(`select count(*)::int c from attendance_records where user_id = $1`, [BUDI])).c),
  0
);
await sebagaiPemilik();

// ===============================================================
console.log('§4 Pintu lama tidak rusak');
// ===============================================================
// Baris LAMA tanpa basis (nbm_outlet_id null) tetap diatur outlet fisiknya.
await q(
  `insert into attendance_records (user_id, business_unit_id, outlet_id, clock_in_at)
   values ($1,$2,$3,'2026-11-20')`,
  [RIYAN, CAFE, CK]
);
cek('§4 baris lama tanpa basis tetap terlihat admin outlet fisiknya', await terlihat(IIS), 6);
await sebagai(ADMSER);
cek(
  '§4 dan TIDAK bocor ke admin outlet lain',
  Number((await satu(`select count(*)::int c from attendance_records where nbm_outlet_id is null`)).c),
  0
);
await sebagaiPemilik();

// ===============================================================
console.log('§5 Fotonya ikut terbuka');
// ===============================================================
//
// Tanpa bagian ini perbaikannya cuma setengah: barisnya muncul, fotonya
// tidak — dan kolom foto yang kosong terbaca persis seperti "orangnya tidak
// mengirim foto".
cek('§5 admin outlet basis melihat 5 foto', await fotoTerlihat(IIS), 5);
cek('§5 admin outlet fisik melihat yang di outletnya', await fotoTerlihat(ADMSER), 2);
cek('§5 orang BU lain tetap nol', await fotoTerlihat(ORANGLUAR), 0);
cek('§5 Riyan melihat fotonya sendiri', await fotoTerlihat(RIYAN), 5);

// ===============================================================
console.log('§6 Hak TULIS tidak ikut melebar');
// ===============================================================
//
// Mengoreksi jam presensi tetap milik admin outlet tempat absennya. Batas itu
// gagal dengan BERISIK (layarnya memeriksa jumlah baris terpengaruh), bukan
// diam-diam — jadi ia aman dibiarkan berbeda dari hak baca.
await sebagai(IIS);
const ubah = await q(`update attendance_records set notes = 'coba' where id = $1 returning id`, [idSerpong[0]]);
cek('§6 admin outlet basis tidak bisa mengubah baris di outlet lain', ubah.rows.length, 0);
const ubahCk = await q(
  `update attendance_records set notes = 'boleh' where outlet_id = $1 and user_id = $2 returning id`,
  [CK, RIYAN]
);
benar('§6 tapi tetap bisa mengubah yang di outletnya sendiri', ubahCk.rows.length >= 3, `${ubahCk.rows.length} baris`);
await sebagaiPemilik();

// ===============================================================
console.log('§7 Dijalankan dua kali tetap aman');
// ===============================================================
await jalankan('0192_presensi_terlihat_admin_outlet_basis.sql');
cek('§7 hasilnya sama', await terlihat(IIS), 6);
cek('§7 fotonya pun sama', await fotoTerlihat(IIS), 5);

console.log(`\n${gagal === 0 ? '✅' : '❌'} test-migrasi-0192: ${n - gagal}/${n} lulus`);
process.exit(gagal === 0 ? 0 : 1);
