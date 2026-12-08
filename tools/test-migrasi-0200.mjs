/**
 * MIGRATION 0200 — OPNAME PARSIAL.
 *
 *   §1 Pertanyaannya dijawab dulu: menyeluruh MEMANG menolkan yang tidak dihitung.
 *   §2 Parsial hanya menyesuaikan yang dihitung; sisanya tidak disentuh sama sekali.
 *   §3 Parsial tidak meninggalkan baris `otomatis` — laporannya tidak mengaku melihat rak lain.
 *   §4 Cakupannya TERSIMPAN di barisnya, bukan disimpulkan dari ada-tidaknya penolan.
 *   §5 Bawaan tetap menyeluruh — PWA lama tidak berubah artinya.
 *   §6 Cakupan ngawur ditolak; wewenang & sesi tertutup tetap dijaga.
 *   §7 Pratinjau menyebut angka untuk KEDUA pilihan.
 *   §8 Dijalankan dua kali tetap aman.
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

await jalankan('0085_opname_bernomor.sql');
await jalankan('0114_opname_stok_sistem_dari_server.sql');
await jalankan('0182_opname_menyeluruh.sql');

const BU = (await satu(`insert into business_units (name) values ('Cafe') returning id`)).id;
const OUT = (await satu(`insert into outlets (business_unit_id, name) values ($1,'Sentul') returning id`, [BU])).id;
const ADMIN = '11111111-1111-1111-1111-111111111111';
const STAFF = '22222222-2222-2222-2222-222222222222';
await q(`insert into user_profiles (id, full_name) values ($1,'Admin'),($2,'Budi')`, [ADMIN, STAFF]);
await q(
  `insert into membership_scopes (user_id, business_unit_id, outlet_id, role)
   values ($1,$2,null,'bu_admin'), ($3,$2,$4,'staff')`,
  [ADMIN, BU, STAFF, OUT]
);

const produk = async (nama) =>
  (await satu(
    `insert into products (business_unit_id, name, product_type, base_unit) values ($1,$2,'raw','gr') returning id`,
    [BU, nama]
  )).id;
const gerak = (pid, qty) =>
  q(
    `insert into stock_movements (business_unit_id, outlet_id, product_id, movement_type, qty_delta, notes, created_by)
     values ($1,$2,$3,'in',$4,'awal',$5)`,
    [BU, OUT, pid, qty, ADMIN]
  );
const stok = async (pid) =>
  Number((await satu(`select coalesce(sum(qty_delta),0) s from stock_movements where product_id=$1 and outlet_id=$2`, [pid, OUT])).s);

const BERAS = await produk('Beras');
const GULA = await produk('Gula');
const TOMAT = await produk('Tomat');
await gerak(BERAS, 10000);
await gerak(GULA, 5000);
await gerak(TOMAT, 800);

await jadi(ADMIN);

// ===============================================================
console.log('§1 Pertanyaannya dijawab dulu: menyeluruh MEMANG menolkan');
// ===============================================================
// Dibuktikan SEBELUM 0200 dipasang. Tanpa ini, §2 bisa hijau karena sebab
// lain — misalnya penolannya memang tidak pernah bekerja sejak awal.
{
  const sesi = (await satu(`select buka_opname($1,null) as id`, [OUT])).id;
  await q(`select catat_hitungan_opname($1,$2,$3,null,null)`, [sesi, BERAS, 9500]);
  await q(`select tutup_opname($1)`, [sesi]);
  cek('§1 yang dihitung disesuaikan', await stok(BERAS), 9500);
  cek('§1 Gula yang tidak dihitung jadi 0', await stok(GULA), 0);
  cek('§1 Tomat yang tidak dihitung jadi 0', await stok(TOMAT), 0);
}

// Dikembalikan ke keadaan semula untuk bagian berikutnya.
await gerak(GULA, 5000);
await gerak(TOMAT, 800);
await q(`update stock_movements set qty_delta = qty_delta where false`);

await jalankan('0200_opname_parsial.sql');

// ===============================================================
console.log('§2 Parsial: hanya yang dihitung');
// ===============================================================
const SESI = (await satu(`select buka_opname($1,null) as id`, [OUT])).id;
await q(`select catat_hitungan_opname($1,$2,$3,null,null)`, [SESI, BERAS, 9000]);
// Bahan yang dihitung TAPI angkanya pas — tidak boleh menghasilkan pergerakan
// apa pun, dan tidak boleh ikut dihitung sebagai "disesuaikan".
await q(`select catat_hitungan_opname($1,$2,$3,null,null)`, [SESI, GULA, 5000]);

const pra = (await satu(`select pratinjau_tutup_opname($1) as h`, [SESI])).h;
cek('§7 pratinjau: yang dihitung', pra.dihitung, 2);
// Angka untuk tombol PARSIAL: yang benar-benar akan bergerak, bukan yang
// dihitung. Gula dihitung tapi tidak berselisih.
cek('§7 pratinjau: yang berselisih', pra.berselisih, 1);
// Angka untuk tombol MENYELURUH: cuma Tomat; Beras & Gula sudah dihitung.
cek('§7 pratinjau: yang akan dianggap habis', pra.akan_dinolkan, 1);
benar('§7 pratinjau menyebut contoh namanya', JSON.stringify(pra.contoh).includes('Tomat'), JSON.stringify(pra.contoh));

const nParsial = Number((await satu(`select tutup_opname($1,'parsial') as n`, [SESI])).n);
cek('§2 yang dikembalikan: hanya yang bergerak', nParsial, 1);
cek('§2 Beras disesuaikan', await stok(BERAS), 9000);
cek('§2 Gula tidak bergerak (dihitung, tapi pas)', await stok(GULA), 5000);
// INILAH SELURUH GUNANYA 0200.
cek('§2 Tomat yang TIDAK dihitung tidak disentuh', await stok(TOMAT), 800);

// ===============================================================
console.log('§3 Parsial tidak meninggalkan baris otomatis');
// ===============================================================
cek(
  '§3 tidak ada baris `otomatis` di sesi parsial',
  Number((await satu(`select count(*)::int c from stock_count_items where count_id=$1 and otomatis`, [SESI])).c),
  0
);
// Laporan sesi ini tidak boleh mengaku melihat Tomat sama sekali.
cek(
  '§3 Tomat tidak punya baris hitungan apa pun',
  Number((await satu(`select count(*)::int c from stock_count_items where count_id=$1 and product_id=$2`, [SESI, TOMAT])).c),
  0
);
cek(
  '§3 dan tidak ada pergerakan stok dari sesi ini untuk Tomat',
  Number((await satu(`select count(*)::int c from stock_movements where count_id=$1 and product_id=$2`, [SESI, TOMAT])).c),
  0
);
// Catatan pergerakannya menyebut bahwa sesinya parsial — tanpa itu, dua
// penyesuaian yang sama besar dari dua jenis sesi tidak bisa dibedakan saat
// menelusuri buku besar.
benar(
  '§3 catatan pergerakannya menyebut (parsial)',
  /\(parsial\)/.test((await satu(`select notes from stock_movements where count_id=$1 and product_id=$2`, [SESI, BERAS])).notes ?? ''),
  (await satu(`select notes from stock_movements where count_id=$1 and product_id=$2`, [SESI, BERAS])).notes ?? ''
);

// ===============================================================
console.log('§4 Cakupannya tersimpan di barisnya');
// ===============================================================
cek('§4 sesi parsial bertanda parsial', (await satu(`select cakupan from stock_counts where id=$1`, [SESI])).cakupan, 'parsial');

// Sesi MENYELURUH yang kebetulan seluruh bahannya terhitung TIDAK meninggalkan
// satu pun baris otomatis. Kalau cakupannya disimpulkan dari ada-tidaknya
// penolan, sesi semacam itu akan terbaca sebagai parsial — padahal ia
// pernyataan menyeluruh yang sah.
{
  const sesi2 = (await satu(`select buka_opname($1,null) as id`, [OUT])).id;
  for (const [pid, qty] of [[BERAS, 9000], [GULA, 5000], [TOMAT, 800]]) {
    await q(`select catat_hitungan_opname($1,$2,$3,null,null)`, [sesi2, pid, qty]);
  }
  await q(`select tutup_opname($1,'menyeluruh')`, [sesi2]);
  cek(
    '§4 sesi menyeluruh tanpa penolan tetap bertanda menyeluruh',
    (await satu(`select cakupan from stock_counts where id=$1`, [sesi2])).cakupan,
    'menyeluruh'
  );
  cek(
    '§4 dan memang tidak ada baris otomatis di situ',
    Number((await satu(`select count(*)::int c from stock_count_items where count_id=$1 and otomatis`, [sesi2])).c),
    0
  );
}

// ===============================================================
console.log('§5 Bawaannya tetap menyeluruh');
// ===============================================================
// PWA lama di HP staff memanggil tanpa `p_cakupan`. Artinya TIDAK boleh
// berubah diam-diam jadi parsial — opname bulanan akan berhenti menolkan
// tanpa ada yang memintanya, dan stok gudang yang sudah kosong tetap
// terlihat penuh berbulan-bulan.
{
  const sesi3 = (await satu(`select buka_opname($1,null) as id`, [OUT])).id;
  await q(`select catat_hitungan_opname($1,$2,$3,null,null)`, [sesi3, BERAS, 8000]);
  await q(`select tutup_opname($1)`, [sesi3]);
  cek('§5 tanpa argumen: Gula tetap dinolkan', await stok(GULA), 0);
  cek('§5 dan sesinya bertanda menyeluruh', (await satu(`select cakupan from stock_counts where id=$1`, [sesi3])).cakupan, 'menyeluruh');
}

// ===============================================================
console.log('§6 Cakupan ngawur, wewenang, sesi tertutup');
// ===============================================================
{
  const sesi4 = (await satu(`select buka_opname($1,null) as id`, [OUT])).id;
  await q(`select catat_hitungan_opname($1,$2,$3,null,null)`, [sesi4, BERAS, 100]);
  const e = await galat(`select tutup_opname($1,'separuh')`, [sesi4]);
  benar('§6 cakupan yang tidak dikenal ditolak', /tidak dikenal/.test(e ?? ''), e ?? '');
  benar('§6 pesannya menyebut pilihan yang sah', /menyeluruh atau parsial/.test(e ?? ''), e ?? '');
  // Dan sesinya TIDAK ikut tertutup separuh jalan.
  cek('§6 sesinya masih terbuka', (await satu(`select status from stock_counts where id=$1`, [sesi4])).status, 'open');

  // Kosong & spasi jatuh ke bawaan, bukan ditolak: PostgREST mengirim string
  // kosong untuk kolom yang tidak diisi, dan menolaknya membuat jalur yang
  // sah gagal tanpa sebab yang bisa ditebak orangnya.
  benar('§6 cakupan kosong jatuh ke bawaan', (await galat(`select tutup_opname($1,'  ')`, [sesi4])) === null);
  cek('§6 dan bawaannya menyeluruh', (await satu(`select cakupan from stock_counts where id=$1`, [sesi4])).cakupan, 'menyeluruh');

  benar('§6 sesi yang sudah ditutup tidak bisa ditutup lagi',
    /sudah ditutup/.test(await galat(`select tutup_opname($1,'parsial')`, [sesi4]) ?? ''));

  // Sesinya dibuka ADMIN (membuka pun wewenang admin sejak 0085); yang diuji
  // di sini adalah staff yang mencoba MENUTUPNYA.
  const sesi5 = (await satu(`select buka_opname($1,null) as id`, [OUT])).id;
  await jadi(STAFF);
  benar('§6 staff tidak bisa menutup parsial',
    /Hanya Admin BU/.test(await galat(`select tutup_opname($1,'parsial')`, [sesi5]) ?? ''));
  await jadi(ADMIN);
  await q(`select batalkan_opname($1,'beres')`, [sesi5]);
}

// ===============================================================
console.log('§8 Diulang tetap aman');
// ===============================================================
await jalankan('0200_opname_parsial.sql');
{
  const sesi6 = (await satu(`select buka_opname($1,null) as id`, [OUT])).id;
  await q(`select catat_hitungan_opname($1,$2,$3,null,null)`, [sesi6, TOMAT, 700]);
  await q(`select tutup_opname($1,'parsial')`, [sesi6]);
  cek('§8 parsial masih bekerja sesudah migration diulang', await stok(TOMAT), 700);
  cek('§8 cakupannya tetap tersimpan', (await satu(`select cakupan from stock_counts where id=$1`, [sesi6])).cakupan, 'parsial');
  // Kolomnya tidak boleh kehilangan nilai lamanya karena `add column if not exists`.
  cek('§8 cakupan sesi lama tidak hilang', (await satu(`select cakupan from stock_counts where id=$1`, [SESI])).cakupan, 'parsial');
}

await db.close();
console.log(gagal ? `\n❌ test-migrasi-0200: ${gagal}/${n} GAGAL` : `\n✅ test-migrasi-0200: ${n}/${n} lulus`);
process.exit(gagal ? 1 : 0);
