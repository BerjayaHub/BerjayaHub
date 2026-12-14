/**
 * MIGRATION 0203 — ALIHKAN SESI BERJALAN KE TUGAS LUAR.
 *
 *   §1 Sesi biasa bisa dialihkan; penandanya lengkap.
 *   §2 Jejaknya membedakan "dialihkan" dari "dimulai sebagai tugas luar".
 *   §3 Sesi orang lain, sesi tertutup, dan sesi yang sudah tugas luar DITOLAK.
 *   §4 Keterangan wajib dan cukup panjang.
 *   §5 BU ber-OTP: tanpa kode ditolak; kode orang lain / basi ditolak.
 *   §6 BU tanpa OTP: cukup keterangan, dan kode tidak ikut tersimpan.
 *   §7 Clock out sesudahnya tetap bisa, dan jam clock in TIDAK berubah.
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

  create table business_units (id uuid primary key default gen_random_uuid(), name text,
    exit_task_mode text not null default 'storing' check (exit_task_mode in ('storing','otp')));
  create table outlets (id uuid primary key default gen_random_uuid(), business_unit_id uuid, name text);
  create table user_profiles (id uuid primary key, full_name text);
  create table exit_task_otp_codes (
    id uuid primary key default gen_random_uuid(),
    business_unit_id uuid, code text, expires_at timestamptz,
    used_at timestamptz, used_by uuid);
  create table attendance_records (
    id uuid primary key default gen_random_uuid(),
    user_id uuid, business_unit_id uuid, outlet_id uuid,
    clock_in_at timestamptz not null default now(), clock_out_at timestamptz,
    is_storing boolean not null default false,
    exit_method text, exit_reason text, exit_otp_code_id uuid,
    nbm_outlet_id uuid);
`);

const jalankan = async (b) =>
  db.exec(fs.readFileSync(path.join(AKAR, 'supabase/migrations', b), 'utf8').replace(/notify pgrst[^;]*;/g, ''));
await jalankan('0203_alihkan_ke_tugas_luar.sql');

const BU = (await satu(`insert into business_units (name) values ('Cafe') returning id`)).id;
const BU_OTP = (await satu(`insert into business_units (name, exit_task_mode) values ('Bengkel','otp') returning id`)).id;
const OUT = (await satu(`insert into outlets (business_unit_id, name) values ($1,'AB Sentul') returning id`, [BU])).id;
const OUT2 = (await satu(`insert into outlets (business_unit_id, name) values ($1,'Bengkel Cibubur') returning id`, [BU_OTP])).id;
const RISMA = '11111111-1111-1111-1111-111111111111';
const BUDI = '22222222-2222-2222-2222-222222222222';
await q(`insert into user_profiles (id, full_name) values ($1,'Risma'),($2,'Budi')`, [RISMA, BUDI]);

const sesi = async (uid, bu, outlet, { storing = false, tutup = false } = {}) =>
  (await satu(
    `insert into attendance_records (user_id, business_unit_id, outlet_id, clock_in_at, clock_out_at, is_storing, exit_method)
     values ($1,$2,$3, now() - interval '6 hours', $4, $5, $6) returning id`,
    [uid, bu, outlet, tutup ? new Date().toISOString() : null, storing, storing ? 'storing' : null])).id;

const baris = (id) => satu(`select * from attendance_records where id=$1`, [id]);

// ===============================================================
console.log('§1 Sesi biasa bisa dialihkan');
// ===============================================================
await jadi(RISMA);
const S1 = await sesi(RISMA, BU, OUT);
const masukAwal = (await baris(S1)).clock_in_at;
const h1 = (await satu(`select alihkan_ke_tugas_luar($1,'antar pesanan ke customer di Serpong') as h`, [S1])).h;
cek('§1 dipulangkan sebagai berhasil', h1.dialihkan, true);
cek('§1 metodenya storing (BU tanpa OTP)', h1.metode, 'storing');
const r1 = await baris(S1);
cek('§1 is_storing menyala', r1.is_storing, true);
cek('§1 keterangannya tersimpan', r1.exit_reason, 'antar pesanan ke customer di Serpong');
cek('§1 exit_method storing', r1.exit_method, 'storing');

// ===============================================================
console.log('§2 Jejak pengalihan');
// ===============================================================
benar('§2 waktu pengalihan tersimpan', r1.tugas_luar_dialihkan_at !== null);
cek('§2 siapa yang mengalihkan', r1.tugas_luar_dialihkan_by, RISMA);
// Sesi yang DIMULAI sebagai tugas luar tidak boleh ikut bertanda dialihkan —
// itu satu-satunya cara membedakan "seharian di luar" dari "separuh hari".
const S_AWAL = await sesi(RISMA, BU, OUT, { storing: true });
cek('§2 sesi yang memang dimulai tugas luar tidak bertanda dialihkan',
  (await baris(S_AWAL)).tugas_luar_dialihkan_at, null);

// ===============================================================
console.log('§3 Yang ditolak');
// ===============================================================
const S_ORANG_LAIN = await sesi(BUDI, BU, OUT);
benar('§3 sesi orang lain ditolak',
  /presensimu sendiri/.test(await galat(`select alihkan_ke_tugas_luar($1,'keterangan yang cukup')`, [S_ORANG_LAIN]) ?? ''));
cek('§3 dan sesinya tidak berubah', (await baris(S_ORANG_LAIN)).is_storing, false);

const S_TUTUP = await sesi(RISMA, BU, OUT, { tutup: true });
const eTutup = await galat(`select alihkan_ke_tugas_luar($1,'keterangan yang cukup')`, [S_TUTUP]);
benar('§3 sesi yang sudah clock out ditolak', /sudah di-clock out/.test(eTutup ?? ''), eTutup ?? '');
// Penolakan itu yang menutup jalan memutihkan presensi yang sudah selesai —
// clock out di outlet, lalu ditandai tugas luar sesudahnya beserta bonusnya.
benar('§3 pesannya menunjuk admin sebagai jalannya', /koreksi presensi/.test(eTutup ?? ''), eTutup ?? '');

benar('§3 sesi yang sudah tugas luar ditolak',
  /sudah bertanda Tugas Luar/.test(await galat(`select alihkan_ke_tugas_luar($1,'keterangan yang cukup')`, [S_AWAL]) ?? ''));

benar('§3 sesi yang tidak ada ditolak',
  /tidak ditemukan/.test(await galat(`select alihkan_ke_tugas_luar('00000000-0000-0000-0000-000000000000','keterangan yang cukup')`) ?? ''));

await jadi(null);
benar('§3 tanpa login ditolak',
  /Harus login/.test(await galat(`select alihkan_ke_tugas_luar($1,'keterangan yang cukup')`, [S1]) ?? ''));
await jadi(RISMA);

// ===============================================================
console.log('§4 Keterangan wajib');
// ===============================================================
const S4 = await sesi(RISMA, BU, OUT);
for (const [nilai, label] of [[null, 'null'], ["''", 'kosong'], ["'   '", 'spasi'], ["'tes'", 'terlalu pendek']]) {
  const e = await galat(`select alihkan_ke_tugas_luar($1, ${nilai === null ? 'null' : nilai})`, [S4]);
  benar(`§4 keterangan ${label} ditolak`, /Tulis keterangan/.test(e ?? ''), e ?? '');
}
cek('§4 dan sesinya tetap biasa', (await baris(S4)).is_storing, false);

// ===============================================================
console.log('§5 BU yang menuntut OTP');
// ===============================================================
await q(`insert into user_profiles (id, full_name) values ('33333333-3333-3333-3333-333333333333','Admin') on conflict do nothing`);
const S5 = await sesi(RISMA, BU_OTP, OUT2);
const e5 = await galat(`select alihkan_ke_tugas_luar($1,'servis panggilan ke rumah pelanggan')`, [S5]);
benar('§5 tanpa OTP ditolak', /menuntut kode OTP/.test(e5 ?? ''), e5 ?? '');

// Kode milik ORANG LAIN tidak boleh dipakai.
const kodeBudi = (await satu(
  `insert into exit_task_otp_codes (business_unit_id, code, expires_at, used_at, used_by)
   values ($1,'111111', now() + interval '1 hour', now(), $2) returning id`, [BU_OTP, BUDI])).id;
benar('§5 kode orang lain ditolak',
  /tidak sah|bukan milikmu/.test(await galat(`select alihkan_ke_tugas_luar($1,'servis panggilan ke rumah pelanggan',$2)`, [S5, kodeBudi]) ?? ''));

// Kode yang ditebus lebih dari 30 menit lalu sudah basi.
const kodeBasi = (await satu(
  `insert into exit_task_otp_codes (business_unit_id, code, expires_at, used_at, used_by)
   values ($1,'222222', now() + interval '1 hour', now() - interval '45 minutes', $2) returning id`, [BU_OTP, RISMA])).id;
benar('§5 kode yang sudah lewat 30 menit ditolak',
  /30 menit/.test(await galat(`select alihkan_ke_tugas_luar($1,'servis panggilan ke rumah pelanggan',$2)`, [S5, kodeBasi]) ?? ''));

// Kode BU LAIN tidak boleh dipakai di BU ini.
const kodeBuLain = (await satu(
  `insert into exit_task_otp_codes (business_unit_id, code, expires_at, used_at, used_by)
   values ($1,'333333', now() + interval '1 hour', now(), $2) returning id`, [BU, RISMA])).id;
benar('§5 kode dari BU lain ditolak',
  (await galat(`select alihkan_ke_tugas_luar($1,'servis panggilan ke rumah pelanggan',$2)`, [S5, kodeBuLain])) !== null);

const kodeBaik = (await satu(
  `insert into exit_task_otp_codes (business_unit_id, code, expires_at, used_at, used_by)
   values ($1,'444444', now() + interval '1 hour', now(), $2) returning id`, [BU_OTP, RISMA])).id;
const h5 = (await satu(`select alihkan_ke_tugas_luar($1,'servis panggilan ke rumah pelanggan',$2) as h`, [S5, kodeBaik])).h;
cek('§5 dengan kode yang sah: berhasil', h5.dialihkan, true);
cek('§5 metodenya otp', h5.metode, 'otp');
const r5 = await baris(S5);
cek('§5 kodenya tersimpan di presensinya', r5.exit_otp_code_id, kodeBaik);

// ===============================================================
console.log('§6 BU tanpa OTP tidak menyimpan kode');
// ===============================================================
const S6 = await sesi(RISMA, BU, OUT);
await q(`select alihkan_ke_tugas_luar($1,'ambil barang ke supplier',$2)`, [S6, kodeBuLain]);
const r6 = await baris(S6);
// Kode yang terlanjur dikirim client TIDAK disimpan di BU yang tidak
// menuntutnya: menyimpannya membuat rekap seolah ada persetujuan admin yang
// tidak pernah diminta.
cek('§6 exit_otp_code_id tetap kosong', r6.exit_otp_code_id, null);
cek('§6 metodenya storing', r6.exit_method, 'storing');

// ===============================================================
console.log('§7 Clock out sesudahnya & jam masuk tidak bergeser');
// ===============================================================
cek('§7 clock in tidak berubah', (await baris(S1)).clock_in_at.toISOString(), masukAwal.toISOString());
await q(`update attendance_records set clock_out_at = now() where id=$1`, [S1]);
const r7 = await baris(S1);
benar('§7 clock out tersimpan', r7.clock_out_at !== null);
cek('§7 tandanya tetap tugas luar', r7.is_storing, true);
cek('§7 jejak pengalihannya tetap ada', r7.tugas_luar_dialihkan_by, RISMA);

// ===============================================================
console.log('§8 Diulang & idempotensi');
// ===============================================================
await jalankan('0203_alihkan_ke_tugas_luar.sql');
const S8 = await sesi(RISMA, BU, OUT);
await q(`select alihkan_ke_tugas_luar($1,'kirim dokumen ke notaris')`, [S8]);
cek('§8 masih bekerja sesudah migration diulang', (await baris(S8)).is_storing, true);
benar('§8 pengalihan kedua pada sesi yang sama ditolak',
  (await galat(`select alihkan_ke_tugas_luar($1,'kirim dokumen ke notaris')`, [S8])) !== null);
cek('§8 jejak sesi lama tidak hilang karena migration diulang',
  (await baris(S6)).tugas_luar_dialihkan_by, RISMA);

await db.close();
console.log(gagal ? `\n❌ test-migrasi-0203: ${gagal}/${n} GAGAL` : `\n✅ test-migrasi-0203: ${n}/${n} lulus`);
process.exit(gagal ? 1 : 0);
