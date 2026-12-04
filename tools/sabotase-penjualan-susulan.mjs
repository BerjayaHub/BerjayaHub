/**
 * SABOTASE: penjualan susulan & lingkup `bolehKoreksi` (0193).
 *
 * ============ KENAPA BERKAS INI ADA ============
 *
 * Dua kegagalan yang baru terlihat saat dijalankan, bukan saat dimuat:
 *
 *   - `bolehKoreksi` dipakai di fungsi yang tidak melihatnya. Berkasnya sah
 *     sebagai ES module, `node --check` hijau, audit sintaks hijau — dan
 *     tabnya kosong dengan "bolehKoreksi is not defined" di layar orang yang
 *     membukanya;
 *   - penjualan susulan yang masuk TANPA memotong stok bahan: omzetnya
 *     tertambal, dan selisih stoknya baru ketahuan saat opname berikutnya,
 *     tanpa sebab yang bisa ditunjuk.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);

const MIG = 'supabase/migrations/0193_penjualan_susulan.sql';
const MIG194 = 'supabase/migrations/0194_pesan_harga_belum_berlaku.sql';
const PAGE = 'js/modules/sales/sales.admin.page.js';
const SVC = 'js/modules/sales/sales.service.js';
const HARGA_PAGE = 'js/modules/menu/harga-outlet.admin.js';
const HARGA_SVC = 'js/modules/menu/harga-outlet.service.js';

const BERKAS = [MIG, MIG194, PAGE, SVC, HARGA_PAGE, HARGA_SVC];
const asli = new Map();
for (const rel of BERKAS) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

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

// Pemeriksa yang sudah merah sejak awal melaporkan SELURUH sabotase sebagai
// tertangkap, dan harness ini berubah jadi stempel.
const pastikanHijau = (cmd) => {
  if (process.env.SABOTASE_PERIKSA_POLA) return;
  if (!jalan(cmd)) {
    console.error(`❌ PEMERIKSANYA SUDAH MERAH SEBELUM DISABOTASE: ${cmd} — "tertangkap" di bawah tidak berarti apa-apa.`);
    process.exit(1);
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
  const rusak = isi.replace(dari, ke);
  if (rusak === isi) {
    gagal++;
    console.error(`❌ SABOTASE TIDAK TERPASANG: ${nama} — polanya tidak ketemu di ${rel}.`);
    return;
  }
  if (typeof dari === 'string' && isi.split(dari).length > 2) {
    gagal++;
    console.error(`❌ POLANYA MUNCUL >1 KALI: ${nama} di ${rel} — sabotasenya cuma mengenai yang pertama.`);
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

const PG = 'tools/test-migrasi-0193.mjs';
const LINGKUP = 'tools/audit-nama-tak-dikenal.cjs';
const AUDIT = 'tools/audit-penjualan-susulan.cjs';

for (const p of [PG, LINGKUP, AUDIT]) pastikanHijau(p);

// =====================================================================
console.log('LINGKUP: NAMA YANG DIPAKAI DI RUANGAN SALAH');
// =====================================================================

// Bug yang dilaporkan, dikembalikan apa adanya.
sabotase(
  '`bolehKoreksi` kembali dibaca dari lingkup yang tidak melihatnya',
  PAGE,
  'async function gambarTransaksi(hasil, businessUnitId, state, muatUlang, { bolehKoreksi = false, outlets = [] } = {}) {',
  'async function gambarTransaksi(hasil, businessUnitId, state, muatUlang) {',
  LINGKUP
);

// =====================================================================
console.log('\nSTOK YANG TIDAK IKUT TERPOTONG');
// =====================================================================

sabotase(
  'penjualan susulan tidak memotong stok bahan',
  MIG194,
  '  v_recipe := resep_penjualan(p_outlet, p_product);\n  if v_recipe.id is not null and v_recipe.yield_qty > 0 then',
  '  v_recipe := resep_penjualan(p_outlet, p_product);\n  if false then',
  PG
);

sabotase(
  'bahan dipotong sebesar resep, bukan dikali qty',
  MIG194,
  '        -(r.qty * p_qty / v_recipe.yield_qty), v_sale_id,',
  '        -(r.qty / v_recipe.yield_qty), v_sale_id,',
  PG
);

// =====================================================================
console.log('\nHARGA DARI TANGGAL YANG SALAH');
// =====================================================================

// Harga HARI INI untuk penjualan bulan lalu menggeser omzet periode yang
// sudah ditutup — dan selisihnya tidak bisa dijelaskan oleh satu pun baris.
sabotase(
  'harga diambil dari hari ini, bukan tanggal kejadiannya',
  MIG194,
  '  v_harga := harga_outlet_aktif(p_outlet, p_product, p_date);',
  "  v_harga := harga_outlet_aktif(p_outlet, p_product, (now() at time zone 'Asia/Jakarta')::date);",
  AUDIT
);

sabotase(
  'menu tanpa harga tetap masuk dengan harga nol',
  MIG194,
  `    raise exception 'Harga jual belum disetting untuk outlet ini pada tanggal itu: %. Isi di Menu > Harga per Outlet.',
      coalesce(v_nama, p_product::text);
  end if;`,
  '  end if;',
  PG
);

// =====================================================================
console.log('\nPESAN YANG MENUNJUK JALAN KELUARNYA (0194)');
// =====================================================================

// "Isi di Menu > Harga per Outlet" mengirim orang ke layar yang harganya
// SUDAH terisi. Itu jalan buntu, dan jalan buntu terbaca sebagai fitur rusak.
sabotase(
  'pesan untuk harga yang telat didaftarkan hilang',
  MIG194,
  `    if v_mulai is not null and v_mulai > p_date then`,
  '    if false then',
  PG
);

sabotase(
  'pesannya tidak lagi menunjuk tombol Perbaiki',
  MIG194,
  'buka Menu > Harga per Outlet, tekan "Perbaiki" pada menu ini, lalu mundurkan "Berlaku mulai" ke % atau lebih awal.',
  'hubungi admin.',
  AUDIT
);

// Godaan yang paling masuk akal, dan paling merusak: "kan harganya ada,
// pakai saja yang terawal". Penjualan tanggal 3 lalu masuk memakai harga yang
// baru berlaku tanggal 4 — omzet periode lama bergeser, dan tidak ada satu pun
// baris yang menjelaskan kenapa.
sabotase(
  'harga terawal dipakai sebagai pengganti, bukan untuk menjelaskan',
  MIG194,
  '    if v_mulai is not null and v_mulai > p_date then',
  `    if v_mulai is not null and v_mulai > p_date then
      v_harga := (select p from outlet_menu_prices p
                   where p.outlet_id = p_outlet and p.product_id = p_product
                   order by p.effective_from limit 1);
      return jsonb_build_object('id', null, 'menu', coalesce(v_nama, '?'), 'qty', p_qty,
        'omzet', v_harga.selling_price * p_qty, 'stok_disesuaikan', false, 'bahan', 0, 'lampau', true);`,
  PG
);

// =====================================================================
console.log('\nTANGGAL BERLAKU HARGA');
// =====================================================================

sabotase(
  'tanggal mulai tidak bisa dibetulkan lagi',
  HARGA_SVC,
  '      ...(effectiveFrom ? { effective_from: effectiveFrom } : {})',
  '',
  AUDIT
);

sabotase(
  'kotak "Berlaku mulai" hilang dari dialog Perbaiki',
  HARGA_PAGE,
  "        name: 'effective_from',\n        label: 'Berlaku mulai',",
  "        name: 'tidak_dipakai',\n        label: 'Berlaku mulai',",
  AUDIT
);

sabotase(
  'tanggal mulai boleh dimajukan',
  HARGA_PAGE,
  '  if (nilai.effective_from > mulaiLama) {',
  '  if (false) {',
  AUDIT
);

sabotase(
  'tanggalnya tidak ikut dikirim ke server',
  HARGA_PAGE,
  '      notes: nilai.notes,\n      effectiveFrom: nilai.effective_from',
  '      notes: nilai.notes,\n      effectiveFrom: null',
  AUDIT
);

// =====================================================================
console.log('\nJEJAK & PENJAGAAN');
// =====================================================================

sabotase(
  'barisnya tidak menandai diri sebagai susulan',
  MIG194,
  '    v_alasan, now(), v_uid',
  '    null, null, null',
  PG
);

sabotase(
  'alasan tidak wajib untuk tanggal lampau',
  MIG194,
  `  if p_date < v_hari_ini and v_alasan is null then
    raise exception 'Alasan wajib diisi untuk penjualan tanggal lampau — angka yang sudah dibaca orang akan berubah.';
  end if;`,
  '',
  PG
);

sabotase(
  'tanggal masa depan diterima',
  MIG194,
  `  if p_date > v_hari_ini then
    raise exception 'Tanggal penjualan tidak boleh di masa depan.';
  end if;`,
  '',
  PG
);

sabotase(
  'siapa pun bisa mencatat penjualan susulan',
  MIG194,
  `  if not is_bu_admin(v_uid, p_bu) then
    raise exception 'Hanya Admin BU yang bisa mencatat penjualan susulan.';
  end if;`,
  '',
  PG
);

sabotase(
  'outlet BU lain diterima',
  MIG194,
  `  if not exists (select 1 from outlets o where o.id = p_outlet and o.business_unit_id = p_bu) then
    raise exception 'Outlet itu bukan milik BU ini.';
  end if;`,
  '',
  PG
);

sabotase(
  'menu BU lain diterima',
  MIG194,
  `  if not exists (select 1 from products p where p.id = p_product and p.business_unit_id = p_bu) then
    raise exception 'Menu itu bukan milik BU ini.';
  end if;`,
  '',
  PG
);

sabotase(
  'qty nol/minus diterima',
  MIG194,
  `  if p_qty is null or p_qty <= 0 then
    raise exception 'Jumlah terjual harus lebih dari nol.';
  end if;`,
  '',
  PG
);

// =====================================================================
console.log('\nLAYAR');
// =====================================================================

sabotase(
  'tombol catat susulan dibuang',
  PAGE,
  '`<button id="sr-susulan" class="primary" style="max-width:260px;margin-bottom:10px">+ Catat penjualan yang terlewat</button>`',
  "''",
  AUDIT
);

sabotase(
  'tombolnya ada tapi tidak terhubung',
  PAGE,
  "  hasil.querySelector('#sr-susulan')?.addEventListener(\n    'click',\n    sekaliJalan(() => dialogSusulan({ businessUnitId, outlets, state, muatUlang }))\n  );",
  '',
  AUDIT
);

sabotase(
  'baris susulan tidak menandai dirinya di tabel',
  PAGE,
  '+ dicatat susulan',
  'dicatat',
  AUDIT
);

sabotase(
  'alasan lampau tidak diperiksa di layar',
  PAGE,
  "        if (tanggal < hariIni && !String(form.elements.alasan.value ?? '').trim()) {",
  '        if (false) {',
  AUDIT
);

sabotase(
  'layanan memanggil jalur Staff App, bukan RPC susulan',
  SVC,
  "  const { data, error } = await supabase.rpc('catat_penjualan_susulan', {",
  "  const { data, error } = await supabase.rpc('record_sales', {",
  AUDIT
);

console.log('');
if (gagal === 0) console.log('Semua sabotase tertangkap. ✅');
else console.error(`${gagal} sabotase LOLOS — pemeriksanya belum cukup.`);
process.exit(gagal === 0 ? 0 : 1);
