/**
 * SABOTASE kanal penjualan (0204) — memeriksa tes & auditnya MENGGIGIT.
 *
 * Seluruh kerusakan di sini tidak berupa galat. Penjualan tetap tersimpan,
 * stok tetap terpotong, rekapnya tetap rapi — yang berubah cuma apakah
 * angkanya sama dengan uang yang masuk ke rekening. Itu persis keadaan yang
 * sudah berjalan berbulan-bulan tanpa ada yang menyadarinya, sampai ada yang
 * membandingkan dengan laporan GoFood.
 *
 * Jalankan: node tools/sabotase-kanal-penjualan.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);

const MIG = 'supabase/migrations/0204_kanal_penjualan.sql';
const MIG5 = 'supabase/migrations/0205_menu_tampil_pos.sql';
const MIG6 = 'supabase/migrations/0206_sisa_porsi_menu_pos.sql';
const MIG7 = 'supabase/migrations/0207_resep_cadangan_dua_arah.sql';
const MIG8 = 'supabase/migrations/0208_sisa_porsi_hanya_bahan_produksi.sql';
const MIG9 = 'supabase/migrations/0209_ck_memakai_resep_dilayani_ck.sql';
const SVC = 'js/modules/menu/harga-outlet.service.js';
const ADM = 'js/modules/menu/harga-outlet.admin.js';
const MENU = 'js/modules/menu/menu.admin.page.js';
const PSVC = 'js/modules/product/product.service.js';

const asli = new Map();
for (const rel of [MIG, MIG5, MIG6, MIG7, MIG8, MIG9, SVC, ADM, MENU, PSVC]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

const PENANDA = path.join(AKAR, 'tools/.sabotase-aktif');
const tandai = (rel) => fs.writeFileSync(PENANDA, `${path.basename(process.argv[1])} merusak ${rel}\n`);
const lepasTanda = () => {
  try {
    fs.unlinkSync(PENANDA);
  } catch {
    /* belum pernah ada — tidak apa-apa */
  }
};

const pulih = () => {
  if (process.env.SABOTASE_PERIKSA_POLA) return lepasTanda();
  for (const [rel, isi] of asli) fs.writeFileSync(P(rel), isi);
  lepasTanda();
};
process.on('exit', pulih);
process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(143));

const jalan = (cmd) => {
  try {
    execFileSync('node', [cmd], { cwd: AKAR, stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
};

let gagal = 0;
const sabotase = (nama, rel, dari, ke, pemeriksa) => {
  if (!fs.existsSync(P(pemeriksa))) {
    gagal++;
    console.error(`❌ PEMERIKSANYA TIDAK ADA: ${pemeriksa} — "tertangkap" di sini tidak berarti apa-apa.`);
    return;
  }
  const isi = asli.get(rel);
  if (typeof dari === 'string') {
    const n = isi.split(dari).length - 1;
    if (n > 1) {
      gagal++;
      console.error(`❌ POLANYA MUNCUL >1 KALI: ${nama} di ${rel} — sabotasenya cuma mengenai yang pertama.`);
      return;
    }
  }
  const rusak = isi.replace(dari, ke);
  if (rusak === isi) {
    gagal++;
    console.error(`❌ SABOTASE TIDAK TERPASANG: ${nama} — polanya tidak ketemu di ${rel}.`);
    return;
  }
  if (process.env.SABOTASE_PERIKSA_POLA) {
    console.log(`   ✔ pola terpasang: ${nama}`);
    return;
  }
  tandai(rel);
  fs.writeFileSync(P(rel), rusak);
  const hijau = jalan(pemeriksa);
  pulih();
  if (hijau) {
    gagal++;
    console.error(`❌ LOLOS: ${nama}\n   ${pemeriksa} tetap hijau padahal ${rel} sudah dirusak.`);
  } else {
    console.log(`   ✔ tertangkap: ${nama}`);
  }
};

const AUDIT = 'tools/audit-kanal-penjualan.cjs';
const TES = 'tools/test-migrasi-0204.mjs';

console.log('\n== HARGA PER KANAL ==');

sabotase(
  'harga kanal tidak lagi didahulukan — harga GoFood yang sudah diisi admin diam-diam tidak terpakai',
  MIG,
  '   order by (channel_id is null), effective_from desc',
  '   order by effective_from desc',
  TES
);

sabotase(
  'harga kanal berhenti jatuh ke harga dasar — menu tanpa harga GoFood ditolak di kasir padahal harga dasarnya ada',
  MIG,
  '     and (channel_id = p_kanal or channel_id is null)',
  '     and channel_id is not distinct from p_kanal',
  TES
);

sabotase(
  'batas tanggal berlaku ikut hilang saat kanal ditambahkan',
  MIG,
  '     and effective_from <= p_tanggal',
  '     and true',
  AUDIT
);

console.log('\n== TRIGGER RENTANG: JEBAKAN YANG PALING MAHAL ==');

sabotase(
  'penutupan harga lama tidak mengenal kanal — memasukkan harga GoFood MENUTUP harga dasar, kasir ditolak "harga belum disetting"',
  MIG,
  '       and channel_id is not distinct from new.channel_id\n       and effective_to is null',
  '       and effective_to is null',
  TES
);

sabotase(
  'pemeriksaan tumpang tindih tidak mengenal kanal — harga GoFood ditolak karena bentrok dengan harga dasar',
  MIG,
  '     and p.channel_id is not distinct from new.channel_id',
  '     and true',
  TES
);

sabotase(
  'kanal dibandingkan dengan `=` — null = null bukan true, jadi dua harga dasar berlaku bersamaan',
  MIG,
  '       and channel_id is not distinct from new.channel_id\n       and effective_to is null',
  '       and channel_id = new.channel_id\n       and effective_to is null',
  AUDIT
);

sabotase(
  'kunci serialisasi lupa kanalnya',
  MIG,
  "      new.outlet_id::text || '|' || new.product_id::text || '|' || coalesce(new.channel_id::text, '-'), 0",
  "      new.outlet_id::text || '|' || new.product_id::text, 0",
  AUDIT
);

sabotase(
  'kanal BU lain boleh menempel di harga',
  MIG,
  "      raise exception 'Kanal ini bukan milik Business Unit yang disebut';",
  '      null;',
  TES
);

console.log('\n== KOMISI & OMZET BERSIH ==');

sabotase(
  'komisi tidak disalin ke barisnya — perjanjian platform yang berubah tahun depan menggeser laba tahun ini',
  MIG,
  '      v_kanal.id, coalesce(v_kanal.komisi_percent, 0)',
  '      v_kanal.id, 0',
  TES
);

sabotase(
  'omzet bersih berhenti jadi kolom turunan — koreksi jumlah menghasilkan kotor baru dengan bersih lama',
  MIG,
  '  add column if not exists revenue_bersih numeric\n  generated always as (coalesce(revenue, 0) - round(coalesce(revenue, 0) * komisi_percent / 100, 2)) stored;',
  '  add column if not exists revenue_bersih numeric;',
  TES
);

sabotase(
  'komisi_amount berhenti jadi kolom turunan',
  MIG,
  '  add column if not exists komisi_amount numeric\n  generated always as (round(coalesce(revenue, 0) * komisi_percent / 100, 2)) stored;',
  '  add column if not exists komisi_amount numeric;',
  TES
);

sabotase(
  '`revenue` diisi omzet BERSIH — setiap rekap lama bergeser artinya tanpa satu baris pun berubah',
  MIG,
  '      v_harga.selling_price, v_harga.selling_price * v_qty, v_uid, p_ref,',
  '      v_harga.selling_price, v_harga.selling_price * v_qty * 0.8, v_uid, p_ref,',
  AUDIT
);

console.log('\n== KANAL YANG TIDAK DIKENAL ==');

sabotase(
  'kanal salah ketik diam-diam jatuh ke harga dasar — persis kegagalan yang diperbaiki migration ini',
  MIG,
  "      raise exception 'Kanal penjualan \"%\" belum terdaftar di BU ini. Minta admin menambahkannya beserta komisinya.', p_kanal;",
  '      v_kanal := null;',
  TES
);

sabotase(
  'kanal yang sudah dinonaktifkan masih bisa dipakai',
  MIG,
  '    if not v_kanal.aktif then',
  '    if false then',
  TES
);

sabotase(
  'pencarian harga lupa mengirim kanalnya — harga GoFood tidak pernah terpakai',
  MIG,
  '    v_harga := harga_outlet_aktif(p_outlet, v_pid, p_date, v_kanal.id);\n\n    insert into sales (',
  '    v_harga := harga_outlet_aktif(p_outlet, v_pid, p_date);\n\n    insert into sales (',
  TES
);

console.log('\n== KANAL YANG LAHIR SENDIRI ==');

sabotase(
  'GoFood dibuatkan otomatis dengan komisi 0% — terlihat tersetel, langsung terpakai, dan sama salahnya dengan sebelum 0204 ada',
  MIG,
  "select bu.id, 'langsung', 'Langsung', 0, 0",
  "select bu.id, 'gofood', 'GoFood', 0, 0",
  AUDIT
);

sabotase(
  'versi lama record_sales dibiarkan hidup — panggilan 5-argumen jadi ambigu saat DIPANGGIL, bukan saat dipasang',
  MIG,
  'drop function if exists record_sales(uuid, uuid, date, jsonb, uuid);',
  '-- (dibiarkan)',
  AUDIT
);

sabotase(
  'versi lama harga_outlet_aktif dibiarkan hidup',
  MIG,
  'drop function if exists harga_outlet_aktif(uuid, uuid, date);',
  '-- (dibiarkan)',
  AUDIT
);

console.log('\n== WEWENANG ==');

sabotase(
  'staff biasa bisa mengubah komisi kanal',
  MIG,
  '  if not is_bu_admin(v_uid, p_bu) then',
  '  if false then',
  TES
);

sabotase(
  'komisi di luar batas diterima — salah ketik 100 membuat seluruh omzet lenyap',
  MIG,
  '  if p_komisi is null or p_komisi < 0 or p_komisi >= 100 then',
  '  if false then',
  TES
);

console.log('\n== ADMIN PORTAL ==');

sabotase(
  'harga dasar disaring dengan `.eq(channel_id, null)` — PostgREST tidak menerjemahkannya jadi "is null", layarnya kosong melompong',
  SVC,
  "    if (channelId === null) q = q.is('channel_id', null);",
  "    if (channelId === null) q = q.eq('channel_id', null);",
  AUDIT
);

sabotase(
  'kanalnya tidak ikut tersimpan — setiap harga yang diisi mendarat sebagai harga dasar',
  SVC,
  '      channel_id: channelId,',
  '      channel_id: null,',
  AUDIT
);

sabotase(
  'pengaturan kanal tidak lagi lewat RPC — wewenang Admin BU & batas komisi ikut hilang',
  SVC,
  "  const { data, error } = await supabase.rpc('atur_kanal', {",
  "  const { data, error } = await supabase.from('sales_channels').upsert({",
  AUDIT
);

sabotase(
  'harga baru mengambil kanal dari saringan layar, bukan dari barisnya — kenaikan harga GoFood bisa mendarat di harga dasar',
  ADM,
  '      channelId: baris.channel_id ?? null,',
  '      channelId: null,',
  AUDIT
);

sabotase(
  'kegagalan membaca kanal menjatuhkan seluruh layar harga — termasuk harga dasar yang tidak ada hubungannya',
  ADM,
  '      listKanal(ctx.businessUnitId).catch(() => [])',
  '      listKanal(ctx.businessUnitId)',
  AUDIT
);

console.log('\n== MENU POS (0205) ==');

const TES5 = 'tools/test-migrasi-0205.mjs';

sabotase(
  'tampil_pos bawaannya true — seluruh produk BU, termasuk bahan mentah & kemasan, memenuhi layar kasir',
  MIG5,
  'add column if not exists tampil_pos boolean not null default false;',
  'add column if not exists tampil_pos boolean not null default true;',
  TES5
);

// DIPINDAH KE 0206. `menu_pos` DITULIS ULANG di sana (sisa porsi), jadi
// merusak definisinya di 0205 tidak membuktikan apa pun: tes memuat 0206
// sesudahnya, dan yang berlaku adalah yang terakhir. Jebakan yang sama sudah
// tercatat beberapa kali di repo ini.
sabotase(
  'menu_pos berhenti menyaring tampil_pos — tumpeng & menu katering CK kembali muncul di kasir Bobichan',
  MIG8,
  '       and p.tampil_pos\n',
  '\n',
  TES5
);

sabotase(
  'menu tanpa harga ikut ditampilkan — kasir memilihnya, lalu ditolak sesudah pesanannya disusun',
  MIG8,
  '       and h.id is not null\n     order by p.name;',
  '       and true\n     order by p.name;',
  TES5
);

sabotase(
  'menu_pos lupa mengirim kanalnya — harga di layar kasir beda dengan harga yang dipakai mencatat',
  MIG8,
  'cross join lateral harga_outlet_aktif(p_outlet, p.id, v_tgl, v_kanal) h',
  'cross join lateral harga_outlet_aktif(p_outlet, p.id, v_tgl, null) h',
  TES5
);

sabotase(
  'urutan kanal ternihilkan saat komisinya diubah dari layar lain — susunan tombol kasir berubah sendiri',
  MIG5,
  '         urutan = coalesce(p_urutan, sales_channels.urutan)',
  '         urutan = coalesce(p_urutan, 0)',
  TES5
);

sabotase(
  'menu_pos tidak lagi memeriksa wewenang',
  MIG8,
  "  if not has_bu_scope(v_uid, v_bu) then raise exception 'Tidak berhak'; end if;",
  '  null;',
  TES5
);

console.log('\n== SISA PORSI (0206) ==');

// DIPINDAH KE 0208: `menu_pos` ditulis ulang di sana, jadi merusak versinya
// di 0206 tidak membuktikan apa pun — yang berlaku adalah yang terakhir.
sabotase(
  'sisa porsi diambil dari bahan pertama, bukan yang paling membatasi — angkanya lebih besar daripada yang bisa dibuat',
  MIG8,
  'select min(floor(coalesce(s.qty, 0) * r.yield_qty / ri.qty))',
  'select max(floor(coalesce(s.qty, 0) * r.yield_qty / ri.qty))',
  TES5
);

sabotase(
  'menu tanpa resep dilaporkan 0 — kebohongan tentang menu yang stoknya tidak pernah dihitung',
  MIG8,
  'when r.id is null or coalesce(r.yield_qty, 0) <= 0 then null',
  'when r.id is null or coalesce(r.yield_qty, 0) <= 0 then 0',
  TES5
);

sabotase(
  'menu bersisa 0 atau minus disembunyikan — pembeli ditolak karena sebaris data yang belum dibetulkan',
  MIG8,
  '       and h.id is not null\n     order by p.name;',
  '       and h.id is not null\n       and coalesce((select min(floor(coalesce(s.qty,0) * r.yield_qty / ri.qty)) from recipe_items ri left join saldo s on s.product_id = ri.ingredient_product_id where ri.recipe_id = r.id and ri.qty > 0), 1) > 0\n     order by p.name;',
  TES5
);

console.log('\n== CENTANG TAMPIL DI POS ==');

sabotase(
  'centangnya hilang dari layar Menu — orang mencarinya di sana dan menyimpulkan fiturnya belum ada',
  MENU,
  '    sel.innerHTML = blokOutlet(menuId) + blokPos(menuId) + MENU_MODES.map((mode) => {',
  '    sel.innerHTML = blokOutlet(menuId) + MENU_MODES.map((mode) => {',
  AUDIT
);

sabotase(
  'centang yang gagal disimpan dibiarkan menyala — layarnya menampilkan keadaan yang tidak pernah tersimpan',
  MENU,
  '        e.target.checked = !mau;',
  '        /* dibiarkan */',
  AUDIT
);

sabotase(
  'penolakan RLS ditelan — UPDATE yang ditolak pulang sukses dengan nol baris',
  PSVC,
  "  if (!data?.length) throw new Error('Perubahannya ditolak — hanya Admin BU yang bisa mengatur tampil di POS.');",
  '  void data;',
  AUDIT
);

console.log('\n== RESEP CADANGAN (0207) ==');

// DIPINDAH KE 0209: `resep_penjualan` ditulis ulang di sana, jadi merusak
// versinya di 0207 tidak membuktikan apa pun — yang berlaku yang terakhir.
sabotase(
  'cadangan resep kembali satu arah — outlet CK berhenti memotong stok tanpa satu pun galat',
  MIG9,
  "  v_cadangan := case when v_mode = 'served_by_ck' then 'standalone' else 'served_by_ck' end;",
  "  v_cadangan := case when v_mode = 'served_by_ck' then 'standalone' else null end;",
  TES5
);

sabotase(
  "mode 'production' ikut jadi resep penjualan — bahan mentah terpotong dua kali",
  MIG9,
  "  v_cadangan := case when v_mode = 'served_by_ck' then 'standalone' else 'served_by_ck' end;",
  "  v_cadangan := 'production';",
  AUDIT
);

sabotase(
  'CK kembali mengutamakan standalone — bom waktu yang meledak saat resep standalone diisi',
  MIG9,
  "              when v_role in ('served_by_ck', 'central_kitchen') then 'served_by_ck'",
  "              when v_role = 'served_by_ck' then 'served_by_ck'",
  TES5
);

sabotase(
  'mode dipilih lewat pengecualian — peran baru ikut terseret tanpa ada yang memutuskannya',
  MIG9,
  "              when v_role in ('served_by_ck', 'central_kitchen') then 'served_by_ck'",
  "              when v_role <> 'standalone' then 'served_by_ck'",
  AUDIT
);

sabotase(
  'bahan mentah ikut membatasi — stok beras minus menyeret seluruh menu jadi "sisa -104"',
  MIG8,
  "                  and b.product_type = 'semi'",
  '                  and true',
  TES5
);

console.log('');
if (gagal === 0) console.log('Semua sabotase kanal penjualan tertangkap. Tes & auditnya menggigit. ✅');
else console.error(`${gagal} sabotase LOLOS / tidak terpasang.`);
process.exit(gagal === 0 ? 0 : 1);
