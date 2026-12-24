/**
 * Migrasi 0210 — setelan cuti per BU (sumber jatah + larangan minus).
 *
 * Yang diuji di sini adalah hal-hal yang kalau salah TIDAK terlihat salah:
 * persetujuan yang ditolak padahal sah, jatah "belum diatur" yang terbaca
 * sebagai "habis", dan — paling berbahaya — aturan tanggal 0117 yang hilang
 * diam-diam karena `create or replace` mengganti seluruh badan fungsi.
 */
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let gagal = 0,
  n = 0;
const cek = (a, b, c) => {
  n++;
  if (JSON.stringify(b) !== JSON.stringify(c)) {
    gagal++;
    console.error(`❌ ${a}\n   dapat: ${JSON.stringify(b)}\n   harap: ${JSON.stringify(c)}`);
  }
};
const benar = (a, s, k = '') => {
  n++;
  if (!s) {
    gagal++;
    console.error(`❌ ${a}${k ? ' — ' + k : ''}`);
  }
};
const db = new PGlite();
const q = (s, p) => db.query(s, p);
const satu = async (s, p) => (await q(s, p)).rows[0];
const jadi = (u) => q(`select set_config('request.jwt.claim.sub',$1,false)`, [u ?? '']);
const galat = async (s, p) => {
  try {
    await q(s, p);
    return null;
  } catch (e) {
    return String(e.message ?? e);
  }
};
const num = (v) => (v == null ? v : Number(v));

await db.exec(`
 create role authenticated;
 create schema if not exists auth;
 create or replace function auth.uid() returns uuid language sql stable as $x$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $x$;

 create table business_units (id uuid primary key default gen_random_uuid(), name text);
 create table outlets (id uuid primary key default gen_random_uuid(), business_unit_id uuid references business_units(id), name text);
 create table user_profiles (id uuid primary key, full_name text);
 create table membership_scopes (id uuid primary key default gen_random_uuid(), user_id uuid, business_unit_id uuid, outlet_id uuid, is_primary boolean default false);
 create table leave_types (
   id uuid primary key default gen_random_uuid(),
   business_unit_id uuid references business_units(id),
   name text, deducts_quota boolean not null default true, default_quota numeric,
   is_active boolean default true);
 create table leave_entitlements (
   id uuid primary key default gen_random_uuid(),
   user_id uuid references user_profiles(id), leave_type_id uuid references leave_types(id),
   quota_days numeric, unique (user_id, leave_type_id));
 create table leave_requests (
   id uuid primary key default gen_random_uuid(),
   business_unit_id uuid references business_units(id), outlet_id uuid references outlets(id),
   user_id uuid references user_profiles(id), leave_type_id uuid references leave_types(id),
   start_date date, end_date date, day_count numeric, status text default 'pending',
   review_note text, reviewed_by uuid, reviewed_at timestamptz,
   start_date_awal date, end_date_awal date, day_count_awal numeric);

 create or replace function is_bu_admin(a uuid,b uuid) returns boolean language sql stable as $x$
   select coalesce((select full_name like 'Admin%' from user_profiles where id=a),false) $x$;
 create or replace function is_admin_of_outlet(a uuid,b uuid) returns boolean language sql stable as $x$
   select coalesce((select full_name like 'Admin%' from user_profiles where id=a),false) $x$;
`);

// Migrasi yang diuji dimuat apa adanya; `notify pgrst` dibuang karena PGlite
// tidak punya PostgREST untuk diberi tahu.
for (const berkas of ['0210_setelan_cuti_per_bu.sql', '0212_jatah_cuti_jenis_global.sql', '0213_samakan_jatah_ke_bu.sql']) {
  await db.exec(
    fs.readFileSync(path.join(AKAR, 'supabase/migrations', berkas), 'utf8').replace(/notify pgrst[^;]*;/g, '')
  );
}

const BU = (await satu(`insert into business_units(name) values('Cafe') returning id`)).id;
const OUT = (await satu(`insert into outlets(business_unit_id,name) values($1,'Sentul') returning id`, [BU])).id;
const ADMIN = '11111111-1111-1111-1111-111111111111';
const STAF = '22222222-2222-2222-2222-222222222222';
const STAF2 = '33333333-3333-3333-3333-333333333333';
await q(`insert into user_profiles(id,full_name) values($1,'Admin Satu'),($2,'Budi'),($3,'Siti')`, [ADMIN, STAF, STAF2]);
// Basis staff: 0212 mengambil BU dari sini, bukan dari jenis cutinya.
await q(`insert into membership_scopes(user_id,business_unit_id,outlet_id,is_primary)
         values($1,$4,$5,true),($2,$4,$5,true),($3,$4,$5,true)`, [ADMIN, STAF, STAF2, BU, OUT]);

const TAHUNAN = (
  await satu(`insert into leave_types(business_unit_id,name,deducts_quota,default_quota) values($1,'Cuti Tahunan',true,12) returning id`, [BU])
).id;
const SAKIT = (
  await satu(`insert into leave_types(business_unit_id,name,deducts_quota,default_quota) values($1,'Sakit',false,null) returning id`, [BU])
).id;

const ajukan = async (user, type, mulai, selesai) =>
  (
    await satu(
      `insert into leave_requests(business_unit_id,outlet_id,user_id,leave_type_id,start_date,end_date,day_count,status)
       values($1,$2,$3,$4,$5::date,$6::date,($6::date-$5::date)+1,'pending') returning id`,
      [BU, OUT, user, type, mulai, selesai]
    )
  ).id;

// ===============================================================
console.log('§1 Kolom & bawaannya');
// ===============================================================
const bu = await satu(`select leave_quota_mode, leave_allow_negative from business_units where id=$1`, [BU]);
// Bawaannya HARUS perilaku lama. Kalau migrasi ini diam-diam menyalakan
// penegakan, tombol Setujui akan mulai menolak di seluruh BU pada hari ia
// dijalankan — dengan alasan yang terdengar seperti kerusakan.
cek('§1 mode bawaan per_orang', bu.leave_quota_mode, 'per_orang');
cek('§1 minus bawaannya DIIZINKAN (perilaku lama)', bu.leave_allow_negative, true);

benar('§1 mode ngawur ditolak', !!(await galat(`update business_units set leave_quota_mode='sesuka-hati' where id=$1`, [BU])));

// ===============================================================
console.log('§2 jatah_cuti_efektif');
// ===============================================================
cek('§2 mode per_orang + belum diatur = null (tanpa batas)', num(await satu(`select jatah_cuti_efektif($1,$2) as v`, [STAF, TAHUNAN]).then((r) => r.v)), null);

await jadi(ADMIN);
await q(`select atur_setelan_cuti($1,'ikut_bu',true)`, [BU]);
cek('§2 mode ikut_bu memakai default jenis', num((await satu(`select jatah_cuti_efektif($1,$2) as v`, [STAF, TAHUNAN])).v), 12);

// Jenis yang tidak memotong jatah tidak pernah punya angka, apa pun modenya.
cek('§2 jenis tanpa jatah tetap null', num((await satu(`select jatah_cuti_efektif($1,$2) as v`, [STAF, SAKIT])).v), null);

// Per orang MENANG — ini keputusan yang diminta pemakainya.
await q(`insert into leave_entitlements(user_id,leave_type_id,quota_days) values($1,$2,20)`, [STAF, TAHUNAN]);
cek('§2 angka per orang mengalahkan default BU', num((await satu(`select jatah_cuti_efektif($1,$2) as v`, [STAF, TAHUNAN])).v), 20);

// Nol per orang BUKAN "belum diatur". Dua-duanya harus tetap bisa dibedakan.
await q(`insert into leave_entitlements(user_id,leave_type_id,quota_days) values($1,$2,0)`, [STAF2, TAHUNAN]);
cek('§2 nol per orang tetap nol, bukan jatuh ke default BU', num((await satu(`select jatah_cuti_efektif($1,$2) as v`, [STAF2, TAHUNAN])).v), 0);

await q(`select atur_setelan_cuti($1,'per_orang',true)`, [BU]);
cek('§2 kembali ke per_orang: default BU diabaikan', num((await satu(`select jatah_cuti_efektif($1,$2) as v`, [STAF2, TAHUNAN])).v), 0);
await q(`delete from leave_entitlements where user_id=$1`, [STAF2]);
cek('§2 per_orang tanpa baris = null lagi', num((await satu(`select jatah_cuti_efektif($1,$2) as v`, [STAF2, TAHUNAN])).v), null);

// ===============================================================
console.log('§3 atur_setelan_cuti — wewenang');
// ===============================================================
await jadi(STAF);
benar('§3 bukan admin ditolak', /tidak berwenang/i.test((await galat(`select atur_setelan_cuti($1,'ikut_bu',false)`, [BU])) ?? ''));
await jadi(ADMIN);
benar('§3 mode ngawur ditolak lewat RPC', /tidak dikenali/i.test((await galat(`select atur_setelan_cuti($1,'apa-saja',false)`, [BU])) ?? ''));

// ===============================================================
console.log('§4 Larangan minus');
// ===============================================================
await q(`select atur_setelan_cuti($1,'per_orang',false)`, [BU]);
await q(`insert into leave_entitlements(user_id,leave_type_id,quota_days) values($1,$2,3)
         on conflict (user_id,leave_type_id) do update set quota_days=3`, [STAF, TAHUNAN]);

// Pas di batas: 3 hari dari jatah 3 — HARUS boleh. Penjaga yang menolak di
// angka yang persis pas adalah penjaga yang salah pasang tanda pembanding.
const a1 = await ajukan(STAF, TAHUNAN, '2027-02-01', '2027-02-03');
cek('§4 tepat menghabiskan jatah: diterima', await galat(`select setujui_cuti($1,'approved')`, [a1]), null);
cek('§4 tercatat approved', (await satu(`select status from leave_requests where id=$1`, [a1])).status, 'approved');

// Satu hari lagi: harus ditolak, dan pesannya menyebut angkanya.
const a2 = await ajukan(STAF, TAHUNAN, '2027-03-01', '2027-03-01');
const p2 = await galat(`select setujui_cuti($1,'approved')`, [a2]);
benar('§4 melampaui jatah ditolak', /tidak cukup/i.test(p2 ?? ''), p2 ?? '(tidak ada galat)');
benar('§4 pesannya menyebut sisa & jumlah hari', /sisa 0 hari.*1 hari/s.test(p2 ?? ''), p2 ?? '');
cek('§4 statusnya tidak berubah', (await satu(`select status from leave_requests where id=$1`, [a2])).status, 'pending');

// MENOLAK pengajuan tidak pernah menyentuh jatah — jadi tidak boleh ikut
// terhalang penjaga ini.
cek('§4 menolak pengajuan tetap bisa', await galat(`select setujui_cuti($1,'rejected','jatah habis')`, [a2]), null);

// Tahun lain punya hitungan sendiri — inilah "reset otomatis" itu.
const a3 = await ajukan(STAF, TAHUNAN, '2028-01-05', '2028-01-07');
cek('§4 tahun berikutnya jatahnya utuh lagi', await galat(`select setujui_cuti($1,'approved')`, [a3]), null);

// Jenis yang tidak memotong jatah tidak pernah terhalang.
const a4 = await ajukan(STAF, SAKIT, '2027-04-01', '2027-04-10');
cek('§4 jenis tanpa jatah tidak terhalang', await galat(`select setujui_cuti($1,'approved')`, [a4]), null);

// Jatah "belum diatur" (null) = tanpa batas, bukan nol.
const a5 = await ajukan(STAF2, TAHUNAN, '2027-05-01', '2027-05-20');
cek('§4 jatah belum diatur tidak ditolak', await galat(`select setujui_cuti($1,'approved')`, [a5]), null);

// Boleh minus kembali dinyalakan -> penjaga diam lagi.
await q(`select atur_setelan_cuti($1,'per_orang',true)`, [BU]);
const a6 = await ajukan(STAF, TAHUNAN, '2027-06-01', '2027-06-05');
cek('§4 saat boleh minus, melampaui jatah diterima', await galat(`select setujui_cuti($1,'approved')`, [a6]), null);

// ===============================================================
console.log('§5 Jatah diperiksa SETELAH tanggal dipersempit');
// ===============================================================
await q(`select atur_setelan_cuti($1,'per_orang',false)`, [BU]);
await q(`delete from leave_requests where user_id=$1`, [STAF2]);
await q(`insert into leave_entitlements(user_id,leave_type_id,quota_days) values($1,$2,2)
         on conflict (user_id,leave_type_id) do update set quota_days=2`, [STAF2, TAHUNAN]);

// Diajukan 5 hari (tidak muat), disetujui 2 hari (muat). Memeriksa dengan
// angka pengajuan aslinya akan menolak persetujuan yang sebenarnya sah.
const b1 = await ajukan(STAF2, TAHUNAN, '2027-07-01', '2027-07-05');
cek(
  '§5 dipersempit sampai muat: diterima',
  await galat(`select setujui_cuti($1,'approved',null,'2027-07-01','2027-07-02')`, [b1]),
  null
);
cek('§5 day_count ikut tanggal yang disetujui', num((await satu(`select day_count from leave_requests where id=$1`, [b1])).day_count), 2);

// ===============================================================
console.log('§6 Aturan 0117 TIDAK boleh hilang');
// ===============================================================
// `create or replace` mengganti SELURUH badan fungsi. Kalau 0210 menyalin
// sebagiannya saja, aturan tanggal dan jejak *_awal lenyap tanpa satu pun
// galat — dan yang terlihat hanyalah admin tiba-tiba bisa menggeser tanggal
// cuti ke luar rentang yang diajukan staffnya.
await q(`select atur_setelan_cuti($1,'per_orang',true)`, [BU]);
const c1 = await ajukan(STAF, TAHUNAN, '2027-09-10', '2027-09-12');
const pc = await galat(`select setujui_cuti($1,'approved',null,'2027-09-08','2027-09-15')`, [c1]);
benar('§6 tanggal di luar rentang tetap ditolak', /di dalam rentang/i.test(pc ?? ''), pc ?? '(tidak ada galat)');

const c2 = await ajukan(STAF, TAHUNAN, '2027-10-10', '2027-10-14');
await q(`select setujui_cuti($1,'approved',null,'2027-10-11','2027-10-12')`, [c2]);
const jejak = await satu(`select start_date_awal, end_date_awal, day_count_awal from leave_requests where id=$1`, [c2]);
// `toISOString().slice(0,10)`, bukan `String(...)`: PGlite mengembalikan
// objek Date, dan `String(Date)` menghasilkan "Sun Oct 10 ..." — bukan
// tanggalnya yang salah, melainkan cara tes ini membacanya.
const tglAwal = new Date(jejak.start_date_awal).toISOString().slice(0, 10);
cek('§6 jejak tanggal asli tetap disalin', [tglAwal, num(jejak.day_count_awal)], ['2027-10-10', 5]);

const c3 = await ajukan(STAF, TAHUNAN, '2027-11-01', '2027-11-02');
await q(`select setujui_cuti($1,'approved')`, [c3]);
cek(
  '§6 persetujuan utuh TIDAK meninggalkan jejak palsu',
  (await satu(`select start_date_awal from leave_requests where id=$1`, [c3])).start_date_awal,
  null
);

const c4 = await ajukan(STAF, TAHUNAN, '2027-12-01', '2027-12-02');
benar('§6 selesai sebelum mulai ditolak', !!(await galat(`select setujui_cuti($1,'approved',null,'2027-12-02','2027-12-01')`, [c4])));
benar('§6 status ngawur ditolak', /approved atau rejected/i.test((await galat(`select setujui_cuti($1,'entah')`, [c4])) ?? ''));

await jadi(STAF);
benar('§6 bukan admin tidak bisa menyetujui', /tidak berwenang/i.test((await galat(`select setujui_cuti($1,'approved')`, [c4])) ?? ''));
await jadi(ADMIN);
await q(`select setujui_cuti($1,'approved')`, [c4]);
benar('§6 pengajuan yang sudah diproses tidak bisa diproses lagi', /sudah diproses/i.test((await galat(`select setujui_cuti($1,'rejected')`, [c4])) ?? ''));

// ===============================================================
console.log('§7 Jenis cuti GLOBAL (business_unit_id null)');
// ===============================================================
/* Bentuk yang dipakai tiga jenis cuti bawaan sejak 0013 — dan satu-satunya
   bentuk yang TIDAK diuji saat 0210 ditulis. Akibatnya mode "ikut setelan BU"
   tidak berpengaruh pada jenis cuti yang paling banyak dipakai, tanpa galat
   di mana pun. Diperbaiki 0212. */
const GLOBAL = (
  await satu(`insert into leave_types(business_unit_id,name,deducts_quota,default_quota) values(null,'Cuti Tahunan Global',true,12) returning id`)
).id;

await jadi(ADMIN);
await q(`select atur_setelan_cuti($1,'per_orang',true)`, [BU]);
cek('§7 mode per_orang: tetap null', num((await satu(`select jatah_cuti_efektif($1,$2) as v`, [STAF, GLOBAL])).v), null);

await q(`select atur_setelan_cuti($1,'ikut_bu',true)`, [BU]);
cek('§7 mode ikut_bu: jenis global IKUT jatah BU', num((await satu(`select jatah_cuti_efektif($1,$2) as v`, [STAF, GLOBAL])).v), 12);

// Jenis milik BU LAIN tidak boleh ikut terbaca sebagai jatah orang ini.
const BU2 = (await satu(`insert into business_units(name) values('Bengkel') returning id`)).id;
const LAIN = (
  await satu(`insert into leave_types(business_unit_id,name,deducts_quota,default_quota) values($1,'Cuti Khusus Bengkel',true,30) returning id`, [BU2])
).id;
cek('§7 jenis milik BU lain tidak memberi jatah', num((await satu(`select jatah_cuti_efektif($1,$2) as v`, [STAF, LAIN])).v), null);

// Staff tanpa basis sama sekali: tidak melempar, dan tidak mengarang jatah.
const NOMAD = '44444444-4444-4444-4444-444444444444';
await q(`insert into user_profiles(id,full_name) values($1,'Tanpa Basis')`, [NOMAD]);
cek('§7 staff tanpa basis tidak melempar', num((await satu(`select jatah_cuti_efektif($1,$2) as v`, [NOMAD, GLOBAL])).v), null);

// Dan penjaga minusnya ikut berlaku untuk jenis global.
await q(`select atur_setelan_cuti($1,'ikut_bu',false)`, [BU]);
const g1 = await ajukan(STAF, GLOBAL, '2029-01-01', '2029-01-13');
benar(
  '§7 penjaga minus berlaku untuk jenis global',
  /tidak cukup/i.test((await galat(`select setujui_cuti($1,'approved')`, [g1])) ?? '')
);

// ===============================================================
console.log('§8 Samakan jatah ke setelan BU (0213)');
// ===============================================================
await jadi(ADMIN);
await q(`select atur_setelan_cuti($1,'per_orang',true)`, [BU]);
await q(`delete from leave_entitlements`);
await q(`insert into leave_entitlements(user_id,leave_type_id,quota_days) values
         ($1,$3,7),($2,$3,null),($1,$4,3)`, [STAF, STAF2, TAHUNAN, GLOBAL]);

/* PENOLAKAN DI MODE per_orang adalah pemeriksaan terpenting di sini.

   Di mode itu `quota_days` NULL berarti TANPA BATAS, bukan "ikut BU". Kalau
   perataan tetap berjalan, SELURUH staff mendapat cuti tanpa batas dalam satu
   ketukan — tanpa satu pun tanda di layar. */
const tolak = await galat(`select samakan_jatah_cuti_bu($1)`, [BU]);
benar('§8 ditolak saat mode masih per_orang', /atur per orang/i.test(tolak ?? ''), tolak ?? '(tidak ada galat)');
cek(
  '§8 tidak satu pun angka berubah saat ditolak',
  num((await satu(`select count(*) as n from leave_entitlements where quota_days is not null`)).n),
  2
);

// Mode BU: barulah berjalan.
await q(`select atur_setelan_cuti($1,'ikut_bu',true)`, [BU]);
cek('§8 mengosongkan hanya yang berisi angka', num(await satu(`select samakan_jatah_cuti_bu($1) as n`, [BU]).then((r) => r.n)), 2);
cek(
  '§8 semua angka khusus hilang',
  num((await satu(`select count(*) as n from leave_entitlements where quota_days is not null`)).n),
  0
);

/* HAKNYA TIDAK DICABUT. Baris `leave_entitlements` memikul dua arti: "boleh
   mengajukan" dan "jatahnya sekian". Menghapus barisnya akan ikut mencabut
   haknya — dan pada mode per_orang itu berarti staff kehilangan jenis cutinya
   sama sekali. */
cek('§8 barisnya tetap ada (hak tidak dicabut)', num((await satu(`select count(*) as n from leave_entitlements`)).n), 3);

// Dan jatahnya sekarang benar-benar mengikuti BU.
cek('§8 jatah mengikuti BU sesudahnya', num((await satu(`select jatah_cuti_efektif($1,$2) as v`, [STAF, TAHUNAN])).v), 12);

// Dijalankan lagi saat sudah rata: nol baris, bukan galat.
cek('§8 dijalankan ulang: tidak ada yang tersentuh', num(await satu(`select samakan_jatah_cuti_bu($1) as n`, [BU]).then((r) => r.n)), 0);

// Staff BU LAIN tidak boleh ikut tersentuh.
const STAF3 = '55555555-5555-5555-5555-555555555555';
await q(`insert into user_profiles(id,full_name) values($1,'Orang BU Lain')`, [STAF3]);
await q(`insert into membership_scopes(user_id,business_unit_id,is_primary) values($1,$2,true)`, [STAF3, BU2]);
await q(`insert into leave_entitlements(user_id,leave_type_id,quota_days) values($1,$2,9)`, [STAF3, GLOBAL]);
await q(`update business_units set leave_quota_mode='ikut_bu' where id=$1`, [BU2]);
cek('§8 staff BU lain tidak ikut disamakan', num(await satu(`select samakan_jatah_cuti_bu($1) as n`, [BU]).then((r) => r.n)), 0);
cek(
  '§8 angkanya memang masih utuh',
  num((await satu(`select quota_days as v from leave_entitlements where user_id=$1`, [STAF3])).v),
  9
);

// Wewenang.
await jadi(STAF);
benar('§8 bukan admin ditolak', /tidak berwenang/i.test((await galat(`select samakan_jatah_cuti_bu($1)`, [BU])) ?? ''));
await jadi(ADMIN);

console.log(gagal ? `\n❌ test-migrasi-0210: ${gagal}/${n} GAGAL` : `\n✅ test-migrasi-0210: ${n}/${n} lulus`);
process.exit(gagal ? 1 : 0);
