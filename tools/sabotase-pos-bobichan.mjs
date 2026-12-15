/**
 * SABOTASE Edge Function `pos-bobichan` — memeriksa auditnya MENGGIGIT.
 *
 * Fungsi ini menggantikan kredensial `bu_admin` yang selama ini terbaca di
 * halaman Netlify. Setiap kerusakan di sini mengembalikan sebagian kekuasaan
 * itu — tanpa satu pun galat, dan tanpa ada yang menyadarinya, karena POS-nya
 * tetap bekerja persis seperti biasa.
 *
 * Jalankan: node tools/sabotase-pos-bobichan.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);

const FN = 'supabase/functions/pos-bobichan/index.ts';

const asli = new Map();
for (const rel of [FN]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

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
    console.error(`❌ PEMERIKSANYA TIDAK ADA: ${pemeriksa}`);
    return;
  }
  const isi = asli.get(rel);
  if (typeof dari === 'string') {
    const n = isi.split(dari).length - 1;
    if (n > 1) {
      gagal++;
      console.error(`❌ POLANYA MUNCUL >1 KALI: ${nama} di ${rel}`);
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

const AUDIT = 'tools/audit-pos-bobichan.cjs';

console.log('\n== BATAS WILAYAH ==');

sabotase(
  'outlet diambil dari badan permintaan — satu angka diubah, dan pintu ini menulis ke outlet mana pun',
  FN,
  // Dipatok pada pemanggilan `record_sales`-nya: `p_outlet: POS_OUTLET_ID`
  // kini muncul dua kali (aksi `menu` ikut memakainya), dan pola yang ambigu
  // cuma mengenai yang pertama.
  '        p_items: bersih,\n        p_ref: ref,',
  '        p_outlet: b.outlet_id,\n        p_items: bersih,\n        p_ref: ref,',
  AUDIT
);

sabotase(
  'BU diambil dari badan permintaan',
  FN,
  '        p_bu: POS_BU_ID,',
  '        p_bu: b.bu_id || POS_BU_ID,',
  AUDIT
);

sabotase(
  'outlet berhenti dibaca dari secret',
  FN,
  "const POS_OUTLET_ID = Deno.env.get('POS_OUTLET_ID') ?? '';",
  "const POS_OUTLET_ID = '';",
  AUDIT
);

console.log('\n== KEKUASAAN FUNGSINYA ==');

sabotase(
  'beralih ke service role — seluruh RLS dilewati, dan fungsinya jadi lebih berkuasa daripada yang digantikannya',
  FN,
  "const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;",
  "const ANON_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;",
  AUDIT
);

sabotase(
  'berhenti login sebagai akun POS',
  FN,
  '  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {',
  '  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=anonymous`, {',
  AUDIT
);

console.log('\n== PEMBATALAN ==');

sabotase(
  'batas umur pembatalan dibuang — satu permintaan berulang bisa menghapus seluruh riwayat penjualan outlet',
  FN,
  '        if (umur > BATAS_BATAL_HARI) {',
  '        if (false) {',
  AUDIT
);

sabotase(
  'pencarian baris yang dibatalkan tidak lagi disaring outlet — kiriman milik outlet lain ikut bisa dibatalkan',
  FN,
  '        `sales?submission_id=eq.${ref}&outlet_id=eq.${POS_OUTLET_ID}${saringProduk}&select=id,sale_date`',
  '        `sales?submission_id=eq.${ref}${saringProduk}&select=id,sale_date`',
  AUDIT
);

sabotase(
  'penjualan bertanggal masa depan diterima — ia menggeser omzet ke periode yang belum ditutup',
  FN,
  "      if (umurHari(tanggal) < 0) return json({ error: 'Tanggal penjualan tidak boleh di masa depan.' }, 400);",
  '      /* dilewati */',
  AUDIT
);

console.log('\n== KEBOCORAN LEWAT PINTU LAIN ==');

sabotase(
  'balasan login diteruskan ke pemanggil — kebocoran yang sama, lewat pesan galat',
  FN,
  "    throw new Error('Backend presensi/penjualan sedang tidak bisa dihubungi.');",
  '    throw new Error(await res.text());',
  AUDIT
);

console.log('\n== KATA KERJANYA TIDAK MELEBAR ==');

sabotase(
  'aksi baru diselipkan di pintu tanpa login',
  FN,
  "    if (aksi === 'stok') {",
  "    if (aksi === 'baca_resep') {\n      return json({ resep: await pilih('recipes?select=*') });\n    }\n\n    if (aksi === 'stok') {",
  AUDIT
);

sabotase(
  'salah satu aksi hilang — POS kehilangan fungsinya',
  FN,
  "    if (aksi === 'batal') {",
  "    if (aksi === 'batal_x') {",
  AUDIT
);

console.log('');
if (gagal === 0) console.log('Semua sabotase pos-bobichan tertangkap. Auditnya menggigit. ✅');
else console.error(`${gagal} sabotase LOLOS / tidak terpasang.`);
process.exit(gagal === 0 ? 0 : 1);
