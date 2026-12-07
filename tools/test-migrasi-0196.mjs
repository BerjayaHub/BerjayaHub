/**
 * 0196 — KENAPA CLOCK OUT OTOMATISNYA BERBEDA (8 jam vs 10 jam)?
 *
 * Pertanyaan yang ditanyakan: "apa karena beberapa orang memiliki multi BU
 * sedangkan yang lain hanya BU Admin saja?"
 *
 * Bukan. Yang menentukan adalah SETELAN OUTLET TEMPAT ORANGNYA CLOCK IN.
 * Berkas ini membuktikannya dengan kasus yang paling tidak bisa dibantah:
 * SATU ORANG yang sama, dua hari berturut-turut, dua outlet berbeda — dan
 * dua durasi yang berbeda.
 *
 *   §1 Orang yang sama, outlet berbeda -> durasi berbeda.
 *   §2 Orang berbeda, outlet sama -> durasi sama.
 *   §3 Outlet basis NBM TIDAK ikut menentukan.
 *   §4 Alasannya menyebut ANGKA & ASAL setelannya (0196).
 *   §5 Yang punya shift terjadwal: ditutup di jam pulang shiftnya, dan
 *      kalimatnya menyebut nama shift + jamnya.
 */
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let gagal = 0;
const cek = (nama, dapat, harap) => {
  if (JSON.stringify(dapat) !== JSON.stringify(harap)) {
    gagal++;
    console.error(`❌ ${nama}\n   dapat : ${JSON.stringify(dapat)}\n   harap : ${JSON.stringify(harap)}`);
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
const gagalkan = async (fn) => {
  try {
    await fn();
    return null;
  } catch (e) {
    return String(e.message ?? e);
  }
};

await db.exec(`
  create role authenticated;
  create schema if not exists auth;
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
  $$;

  create table business_units (id uuid primary key default gen_random_uuid(), name text);
  create table outlets (id uuid primary key default gen_random_uuid(), business_unit_id uuid, name text);
  create table user_profiles (id uuid primary key, full_name text);
  create table attendance_records (
    id uuid primary key default gen_random_uuid(),
    user_id uuid, business_unit_id uuid, outlet_id uuid,
    clock_in_at timestamptz not null default now(), clock_out_at timestamptz,
    nbm_outlet_id uuid,
    created_at timestamptz not null default now());
  create table outlet_shifts (
    id uuid primary key default gen_random_uuid(),
    business_unit_id uuid, outlet_id uuid, slot int, name text,
    start_time time not null, end_time time not null, is_active boolean default true);
  create table shift_schedules (
    id uuid primary key default gen_random_uuid(),
    business_unit_id uuid, outlet_id uuid, user_id uuid,
    work_date date not null, shift_id uuid, is_off boolean not null default false);

  create or replace function has_bu_scope(p_uid uuid, p_bu uuid) returns boolean
    language sql stable as $$ select p_uid is not null $$;
  create or replace function is_bu_admin(p_uid uuid, p_bu uuid) returns boolean
    language sql stable as $$ select p_uid is not null $$;
`);

const jalankan = async (b) =>
  db.exec(fs.readFileSync(path.join(AKAR, 'supabase/migrations', b), 'utf8').replace(/notify pgrst[^;]*;/g, ''));
await jalankan('0138_istirahat_dan_tutup_otomatis.sql');
await jalankan('0196_alasan_tutup_otomatis_menyebut_angkanya.sql');

// Dua BU, dua outlet — persis bentuk yang dilaporkan.
const BENGKEL = (await satu(`insert into business_units (name) values ('Otonix Bengkel') returning id`)).id;
const CAFE = (await satu(`insert into business_units (name) values ('Awal Bermula Cafe') returning id`)).id;
const ADMINBU = (await satu(`insert into business_units (name) values ('Admin') returning id`)).id;
const CIBUBUR = (await satu(`insert into outlets (business_unit_id, name) values ($1,'Cibubur') returning id`, [BENGKEL])).id;
const CK = (await satu(`insert into outlets (business_unit_id, name) values ($1,'Central Kitchen Tangerang') returning id`, [CAFE])).id;
const ADMIN_OUT = (await satu(`insert into outlets (business_unit_id, name) values ($1,'Admin') returning id`, [ADMINBU])).id;

// Jam kerja standar BERBEDA per outlet — inilah sumber 8 vs 10.
await q(`insert into attendance_settings (business_unit_id, outlet_id, standard_work_hours, auto_close_after_hours)
         values ($1,$2,8,12)`, [BENGKEL, CIBUBUR]);
await q(`insert into attendance_settings (business_unit_id, outlet_id, standard_work_hours, auto_close_after_hours)
         values ($1,$2,10,12)`, [CAFE, CK]);
// Outlet basis "Admin" sengaja diberi angka yang MENCOLOK berbeda (14), persis
// seperti layar setelan yang kebetulan sedang terbuka saat pertanyaannya
// muncul. Kalau 14 ini sampai ikut menentukan, §3 akan merah.
await q(`insert into attendance_settings (business_unit_id, outlet_id, standard_work_hours, auto_close_after_hours)
         values ($1,null,14,23)`, [ADMINBU]);

const IKO = '33333333-3333-3333-3333-333333333333';
const ASTRIED = '44444444-4444-4444-4444-444444444444';
await q(`insert into user_profiles (id, full_name) values ($1,'iko permadi'),($2,'Astried')`, [IKO, ASTRIED]);
await q(`select set_config('request.jwt.claim.sub', $1, false)`, [IKO]);

/** Sesi menggantung: clock in `jam` yang lalu, belum clock out. */
const sesi = async (uid, outlet, bu, jamLalu, basis = null) =>
  (await satu(
    `insert into attendance_records (user_id, business_unit_id, outlet_id, nbm_outlet_id, clock_in_at)
     values ($1,$2,$3,$4, now() - make_interval(hours => $5)) returning id`,
    [uid, bu, outlet, basis, jamLalu]
  )).id;
const baris = async (id) => satu(`select * from attendance_records where id=$1`, [id]);
const durasiJam = (r) => Math.round(((new Date(r.clock_out_at) - new Date(r.clock_in_at)) / 3600000) * 100) / 100;

// ===============================================================
console.log('§1 Orang yang SAMA, outlet berbeda -> durasi berbeda');
// ===============================================================
const ikoCK = await sesi(IKO, CK, CAFE, 13, ADMIN_OUT);
const ikoCibubur = await sesi(IKO, CIBUBUR, BENGKEL, 13, ADMIN_OUT);
await q(`select tutup_presensi_tertinggal()`);
cek('§1 iko di Central Kitchen ditutup setelah 10 jam', durasiJam(await baris(ikoCK)), 10);
cek('§1 iko di Cibubur ditutup setelah 8 jam', durasiJam(await baris(ikoCibubur)), 8);
// Inilah jawaban pertanyaannya: orangnya sama, BU-nya sama-sama ia punyai,
// yang berbeda cuma outlet tempat ia clock in.
benar('§1 jadi bukan orangnya, bukan multi-BU — melainkan outletnya',
  durasiJam(await baris(ikoCK)) !== durasiJam(await baris(ikoCibubur)));

// ===============================================================
console.log('§2 Orang BERBEDA, outlet sama -> durasi sama');
// ===============================================================
const astriedCibubur = await sesi(ASTRIED, CIBUBUR, BENGKEL, 13, ADMIN_OUT);
await q(`select tutup_presensi_tertinggal()`);
cek('§2 Astried di Cibubur juga 8 jam', durasiJam(await baris(astriedCibubur)), 8);

// ===============================================================
console.log('§3 Outlet BASIS tidak ikut menentukan');
// ===============================================================
//
// Keduanya ber-basis "Admin" yang jam kerja standarnya 14. Kalau basis yang
// dipakai, kedua baris di atas akan 14 jam — dan 8 vs 10 tidak akan pernah
// terjadi. Pemeriksaan ini yang membedakan "kebetulan benar" dari "benar".
benar('§3 tidak satu pun ditutup pada 14 jam',
  ![durasiJam(await baris(ikoCK)), durasiJam(await baris(ikoCibubur)), durasiJam(await baris(astriedCibubur))]
    .includes(14));

// ===============================================================
console.log('§4 Alasannya menyebut angka & asalnya (0196)');
// ===============================================================
const alasanCK = (await baris(ikoCK)).auto_closed_reason;
const alasanCib = (await baris(ikoCibubur)).auto_closed_reason;
benar('§4 menyebut 10 jam', /10 jam/.test(alasanCK ?? ''), alasanCK ?? '');
benar('§4 menyebut 8 jam', /8 jam/.test(alasanCib ?? ''), alasanCib ?? '');
// Nama outletnya disebut: tanpa itu, dua baris berbeda angka tetap tidak
// bisa dijelaskan tanpa membuka layar setelan dan menebak outlet mana.
benar('§4 menyebut outlet Central Kitchen Tangerang', /Central Kitchen Tangerang/.test(alasanCK ?? ''), alasanCK ?? '');
benar('§4 menyebut outlet Cibubur', /Cibubur/.test(alasanCib ?? ''), alasanCib ?? '');
benar('§4 menyebut setelannya dari outlet', /setelan outlet/.test(alasanCib ?? ''), alasanCib ?? '');

// Outlet yang BELUM diatur: kalimatnya mengatakannya apa adanya, bukan
// menyebut angka tanpa asal-usul.
const LAINNYA = (await satu(`insert into outlets (business_unit_id, name) values ($1,'Gudang') returning id`, [BENGKEL])).id;
const sesiLain = await sesi(IKO, LAINNYA, BENGKEL, 13);
await q(`select tutup_presensi_tertinggal()`);
const rLain = await baris(sesiLain);
cek('§4 outlet tanpa setelan pakai bawaan 8 jam', durasiJam(rLain), 8);
benar('§4 dan kalimatnya mengaku memakai bawaan', /bawaan sistem/.test(rLain.auto_closed_reason ?? ''),
  rLain.auto_closed_reason ?? '');

// ===============================================================
console.log('§5 Yang punya shift: ditutup di jam pulang shiftnya');
// ===============================================================
const sesiShift = await sesi(ASTRIED, CIBUBUR, BENGKEL, 13, ADMIN_OUT);
// Jam shiftnya DITURUNKAN dari jam masuknya (masuk .. masuk+2 jam), bukan
// dipatok '07:00–15:00'. Jam yang dipatok membuat hasil tesnya bergantung
// pada jam berapa tes ini kebetulan dijalankan: kalau clock in jatuh sesudah
// jam pulangnya, penjagaan "keluar tidak boleh mendahului masuk" (0138) yang
// jalan — dan yang diuji bukan lagi yang dimaksud.
const jam = await satu(
  `select (clock_in_at at time zone 'Asia/Jakarta')::date d,
          to_char(clock_in_at at time zone 'Asia/Jakarta','HH24:MI') mulai,
          to_char((clock_in_at + interval '2 hours') at time zone 'Asia/Jakarta','HH24:MI') selesai
     from attendance_records where id=$1`, [sesiShift]);
const SHIFT = (await satu(
  `insert into outlet_shifts (business_unit_id, outlet_id, slot, name, start_time, end_time)
   values ($1,$2,1,'Pagi',$3::time,$4::time) returning id`, [BENGKEL, CIBUBUR, jam.mulai, jam.selesai])).id;
const tglKerja = jam.d;
await q(
  `insert into shift_schedules (business_unit_id, outlet_id, user_id, work_date, shift_id)
   values ($1,$2,$3,$4::date,$5)`, [BENGKEL, CIBUBUR, ASTRIED, tglKerja, SHIFT]);
await q(`select tutup_presensi_tertinggal()`);
const rShift = await baris(sesiShift);
benar('§5 kalimatnya menyebut shiftnya', /jam pulang shift Pagi/.test(rShift.auto_closed_reason ?? ''),
  rShift.auto_closed_reason ?? '');
benar('§5 beserta jam pulangnya', rShift.auto_closed_reason?.includes(jam.selesai), rShift.auto_closed_reason ?? '');
// Jam pulangnya memang jam shift (masuk + 2 jam), bukan "masuk + 8 jam".
cek('§5 jam keluarnya = jam pulang shift', (await satu(
  `select to_char(clock_out_at at time zone 'Asia/Jakarta','HH24:MI') j from attendance_records where id=$1`,
  [sesiShift])).j, jam.selesai);
// DIBANDINGKAN DENGAN TOLERANSI, bukan sama persis — dan ini bukan kelonggaran.
//
// `end_time` bertipe `time` berformat HH:MI, jadi DETIK dari jam masuknya
// terpotong saat shiftnya dibuat. Jam keluarnya lalu jatuh 0–59 detik lebih
// awal daripada "masuk + 2 jam" yang sebenarnya. Menuntut angka 2.00 persis
// membuat tes ini lulus atau gagal tergantung detik ke berapa ia dijalankan —
// merah yang berpindah-pindah adalah merah yang lama-lama diabaikan.
//
// Yang hendak dibuktikan tetap utuh: durasinya mengikuti JAM PULANG SHIFT
// (±2 jam), bukan jam kerja standar outlet (8 jam).
benar(`§5 durasinya ~2 jam, bukan 8 (dapat ${durasiJam(rShift)})`,
  Math.abs(durasiJam(rShift) - 2) < 0.03);

console.log(`\n${gagal === 0 ? '✅' : '❌'} test-migrasi-0196${gagal ? `: ${gagal} GAGAL` : ': semua pemeriksaan lulus'}`);
process.exit(gagal === 0 ? 0 : 1);
