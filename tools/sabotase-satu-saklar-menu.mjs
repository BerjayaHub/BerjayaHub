/**
 * SABOTASE satu saklar menu-dijual (0201) — memeriksa bahwa tes & auditnya
 * MENGGIGIT.
 *
 * Kelas kesalahan di sini punya bentuk yang khas: tidak ada galat, dua layar
 * tetap terlihat benar, dan yang salah baru muncul di layar KETIGA berminggu-
 * minggu kemudian sebagai kalimat yang menunjuk ke arah yang keliru. Jadi tiap
 * penjaganya dicabut satu per satu.
 *
 * Jalankan: node tools/sabotase-satu-saklar-menu.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);

const MIG = 'supabase/migrations/0201_satu_saklar_menu_dijual.sql';
const SVC = 'js/modules/menu/harga-outlet.service.js';
const ADM = 'js/modules/menu/harga-outlet.admin.js';
const SALES = 'js/modules/sales/sales.admin.page.js';
// `harga_outlet_aktif` DITULIS ULANG di 0204 (harga per kanal). Sabotase yang
// diperiksa AUDIT harus mengenai berkas itu, bukan 0201 — auditnya membaca
// definisi yang BERLAKU, jadi merusak berkas tempat aturannya lahir tidak
// membuktikan apa pun dan akan "lolos" dengan benar.
const MIG204 = 'supabase/migrations/0204_kanal_penjualan.sql';

const asli = new Map();
for (const rel of [MIG, SVC, ADM, SALES, MIG204]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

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

const AUDIT = 'tools/audit-satu-saklar-menu.cjs';
const TES = 'tools/test-migrasi-0201.mjs';

console.log('\n== SAKLAR KEDUA TIDAK BOLEH HIDUP LAGI ==');

sabotase(
  '`harga_outlet_aktif` menyaring `is_available` lagi — kebuntuan aslinya kembali utuh',
  MIG,
  '     and effective_from <= p_tanggal\n     and (effective_to is null or effective_to >= p_tanggal)\n   order by effective_from desc',
  '     and is_available\n     and effective_from <= p_tanggal\n     and (effective_to is null or effective_to >= p_tanggal)\n   order by effective_from desc',
  TES
);

sabotase(
  'batas tanggal berlaku ikut terbuang bersama saringannya',
  MIG204,
  '     and (effective_to is null or effective_to >= p_tanggal)\n   order by (channel_id is null), effective_from desc',
  '   order by (channel_id is null), effective_from desc',
  AUDIT
);

console.log('\n== BACKFILL ==');

sabotase(
  'pilihan lama tidak dipindahkan — seluruh "Setop jual" yang sudah ada hilang diam-diam',
  MIG,
  '    continue when r.is_available;',
  '    continue;',
  TES
);

sabotase(
  'outlet lain tidak ditulis dulu — pencabutan pada menu yang belum dibatasi jadi tidak berarti apa-apa',
  MIG,
  "    if not exists (select 1 from menu_outlet_aktif m where m.product_id = r.product_id) then\n      insert into menu_outlet_aktif (business_unit_id, product_id, outlet_id)\n      select r.business_unit_id, r.product_id, o.id\n        from outlets o\n       where o.business_unit_id = r.business_unit_id\n      on conflict (product_id, outlet_id) do nothing;\n    end if;",
  '    -- materialisasi outlet lain dilewati',
  TES
);

sabotase(
  'backfill membaca SEMUA baris harga, bukan yang terbaru — menu yang sekarang dijual ikut disetop',
  MIG,
  '    select distinct on (h.product_id, h.outlet_id)',
  '    select',
  AUDIT
);

sabotase(
  'backfill tidak melaporkan apa pun — yang menjalankannya tidak tahu ia bekerja',
  MIG,
  "    raise notice '0201: % pasangan menu-outlet",
  "    raise debug '0201: % pasangan menu-outlet",
  AUDIT
);

console.log('\n== RPC SATU PASANGAN ==');

sabotase(
  'mencabut outlet terakhir tidak ditolak — menu yang hendak dihentikan malah hidup di semua outlet',
  MIG,
  '    if v_sisa = 0 then',
  '    if false then',
  TES
);

sabotase(
  '"Jual lagi" pada menu yang belum dibatasi menulis satu baris — dan itu membatasinya ke outlet itu saja',
  MIG,
  '    if exists (select 1 from menu_outlet_aktif m where m.product_id = p_product) then\n      insert into menu_outlet_aktif (business_unit_id, product_id, outlet_id)\n      values (v_bu, p_product, p_outlet)',
  '    if true then\n      insert into menu_outlet_aktif (business_unit_id, product_id, outlet_id)\n      values (v_bu, p_product, p_outlet)',
  TES
);

sabotase(
  'wewenangnya dilonggarkan — staff bisa menyetop menu di outlet mana pun',
  MIG,
  '  if not is_bu_admin(auth.uid(), v_bu) then',
  '  if false then',
  TES
);

sabotase(
  'outlet dari BU lain diterima',
  MIG,
  '  if not exists (select 1 from outlets o where o.id = p_outlet and o.business_unit_id = v_bu) then',
  '  if false then',
  TES
);

console.log('\n== PENERJEMAH UNTUK TAB LAMA ==');

sabotase(
  'triggernya tidak dipasang — tombol Setop jual di tab lama jadi no-op yang memberi toast hijau',
  MIG,
  'create trigger trg_terjemahkan_is_available\n  after update of is_available on outlet_menu_prices\n  for each row execute function terjemahkan_is_available();',
  '-- penerjemah tidak dipasang',
  TES
);

sabotase(
  'penerjemah mencabut outlet terakhir juga — penyimpanan harga di tab lama ikut gagal',
  MIG,
  '    if v_sisa > 0 then\n      delete from menu_outlet_aktif where product_id = new.product_id and outlet_id = new.outlet_id;\n    end if;',
  '    delete from menu_outlet_aktif where product_id = new.product_id and outlet_id = new.outlet_id;',
  TES
);

console.log('\n== LAYANAN & LAYAR ==');

sabotase(
  'layanan menulis kolom lama lagi',
  SVC,
  "  const { data, error } = await supabase.rpc('setel_jual_menu_outlet', {",
  "  const { data, error } = await supabase.from('outlet_menu_prices').update({ is_available: tersedia }).match({",
  AUDIT
);

sabotase(
  'layar Harga per Outlet berhenti membaca saklar bersama — tampilannya berbeda dari tab Menu per Outlet lagi',
  ADM,
  '      listMenuOutlet(ctx.businessUnitId)',
  '      Promise.resolve([])',
  AUDIT
);

sabotase(
  'aturan "tanpa pembatasan = dijual di semua outlet" dibuang — seluruh menu terlihat tidak dijual',
  ADM,
  '  const dijual = (h) => !dibatasi.has(h.product_id) || izin.has(`${h.product_id}|${h.outlet_id}`);',
  '  const dijual = (h) => izin.has(`${h.product_id}|${h.outlet_id}`);',
  AUDIT
);

sabotase(
  'penanda "tidak dijual" berhenti menjelaskan bahwa harganya tetap berlaku',
  ADM,
  "'<br /><span style=\"font-size:0.72rem\">tidak dijual di outlet ini — harganya tetap berlaku untuk koreksi</span>'",
  "'<br /><span style=\"font-size:0.72rem\">tidak dijual</span>'",
  AUDIT
);

sabotase(
  'dialog koreksi menyaring menu yang disetop lagi — penjualan bulan lalu tidak bisa dikoreksi',
  SALES,
  '    menu = (semua ?? []).map((p) => ({ ...p, disetop: Boolean(aktif) && !aktif.has(p.id) }));',
  '    menu = (semua ?? []).filter((p) => !aktif || aktif.has(p.id));',
  AUDIT
);

console.log('');
if (gagal === 0) console.log('Semua sabotase satu-saklar-menu tertangkap. Tes & auditnya menggigit. ✅');
else console.error(`${gagal} sabotase LOLOS / tidak terpasang.`);
process.exit(gagal === 0 ? 0 : 1);
