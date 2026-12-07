/**
 * SABOTASE kunci "satu order berjalan" (0199) — memeriksa bahwa tes & auditnya
 * MENGGIGIT.
 *
 * Seluruh fitur ini berupa penolakan, dan penolakan yang hilang tidak
 * meninggalkan jejak apa pun: tidak ada galat, tidak ada baris merah, cuma
 * nomor order kedua yang mendarat di meja CK minggu depan. Jadi setiap
 * penjaganya dicabut satu per satu di sini.
 *
 * Jalankan: node tools/sabotase-satu-order-berjalan.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);

const MIG = 'supabase/migrations/0199_satu_order_berjalan_per_outlet.sql';
const MURNI = 'js/modules/dispatch/draft-outlet.js';
const HAL = 'js/modules/dispatch/dispatch.page.js';

const asli = new Map();
for (const rel of [MIG, MURNI, HAL]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

// Penanda "sabotase sedang terpasang" — harness yang di-SIGKILL meninggalkan
// berkas repo dalam keadaan rusak, dan itu tidak terlihat sebagai apa pun.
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

const AUDIT = 'tools/audit-satu-order-berjalan.cjs';
const TES = 'tools/test-migrasi-0199.mjs';
const TES_MURNI = 'tools/test-draft-outlet.mjs';

console.log('\n== PENJAGANYA DI DATABASE ==');

sabotase(
  'triggernya tidak dipasang — fungsi penolaknya ada, rapi, dan tidak pernah dipanggil',
  MIG,
  `create trigger trg_tolak_order_berjalan_ganda
  before insert or update of status on stock_orders
  for each row execute function tolak_order_berjalan_ganda();`,
  '-- triggernya tidak dipasang',
  AUDIT
);

// Inilah celah yang paling mudah kembali: menjaga INSERT saja terlihat cukup,
// sampai draft yang sudah menggantung berangkat jadi nomor kedua.
sabotase(
  'jalur UPDATE dicabut — draft yang terlanjur ada tetap bisa berangkat jadi nomor kedua',
  MIG,
  '  before insert or update of status on stock_orders',
  '  before insert on stock_orders',
  TES
);

sabotase(
  "batasnya menyempit jadi 'draft' saja — celah 0111 terbuka lagi persis seperti semula",
  MIG,
  "     and o.status in ('draft', 'open')",
  "     and o.status = 'draft'",
  TES
);

sabotase(
  // Diperiksa AUDIT, bukan tes perilaku: datanya tetap aman (triggernya
  // menolak juga), yang hilang adalah TEMPAT penolakannya. Galat yang datang
  // dari trigger muncul sesudah nomor & barisnya terlanjur disiapkan, dan
  // tidak ada tes perilaku yang bisa membedakan keduanya.
  'pemeriksaan di buat_atau_ambil_draft_order dicabut — tinggal triggernya yang menolak, sesudah nomornya terlanjur disiapkan',
  MIG,
  "     and coalesce(jenis, 'reguler') = v_jenis and status = 'open'",
  "     and coalesce(jenis, 'reguler') = v_jenis and status = 'tidak-ada'",
  AUDIT
);

console.log('\n== YANG TIDAK BOLEH IKUT TERKUNCI ==');

sabotase(
  'barisnya sendiri tidak dikecualikan — setiap order berjalan menolak dirinya sendiri',
  MIG,
  '     and o.id <> new.id',
  '     and o.id is not null',
  TES
);

sabotase(
  'UPDATE yang tidak mengubah status ikut diperiksa — mengubah catatan order berjalan jadi mustahil',
  MIG,
  "  if tg_op = 'UPDATE' and old.status = new.status then\n    return new;\n  end if;",
  '  -- pemeriksaan status-tidak-berubah dibuang',
  TES
);

sabotase(
  'kuncinya berhenti dibatasi per jenis — order sayur ikut menutup order reguler',
  MIG,
  "     and coalesce(o.jenis, 'reguler') = v_jenis",
  '     and true',
  TES
);

sabotase(
  'kuncinya melebar ke seluruh CK — outlet yang dilayani dua CK berhenti bisa memesan ke keduanya',
  MIG,
  '     and o.to_outlet_id = new.to_outlet_id',
  '     and true',
  TES
);

console.log('\n== PESANNYA ==');

sabotase(
  'pesannya berhenti menyebut jalan keluarnya — penolakan berakhir jadi telepon ke admin',
  MIG,
  'Tunggu surat jalannya dikirim, atau batalkan order %s itu dulu kalau memang mau disusun ulang.',
  'Tidak boleh.',
  AUDIT
);

sabotase(
  'nomor order yang menghalangi tidak disebut — orangnya harus mencari sendiri di daftar',
  MIG,
  "             coalesce(p_lain.code, '-'),\n             coalesce(p_outlet, 'CK'),",
  "             '-',\n             coalesce(p_outlet, 'CK'),",
  TES
);

console.log('\n== DATA LAMA ==');

sabotase(
  'migration mulai membereskan data lama diam-diam — pesanan orang dihapus oleh penjagaan baru',
  MIG,
  "notify pgrst, 'reload schema';",
  "delete from stock_orders where status = 'open';\nnotify pgrst, 'reload schema';",
  AUDIT
);

sabotase(
  'pelanggaran yang sudah ada tidak dilaporkan — yang menjalankannya tidak tahu aturannya belum berlaku penuh',
  MIG,
  "    raise notice '0199: % order berjalan sekaligus",
  "    raise debug '0199: % order berjalan sekaligus",
  AUDIT
);

console.log('\n== KEADAAN LAYAR (modul murni) ==');

sabotase(
  'order yang menunggu kembali jadi peringatan, bukan kunci',
  MURNI,
  "  if (menunggu.length) return { mode: 'menunggu', menunggu, terkunci: true };",
  "  if (menunggu.length) return { mode: 'menunggu', menunggu, terkunci: false };",
  TES_MURNI
);

sabotase(
  'draft yang sudah ada ikut mengunci — outlet kehilangan cara menambah barang ke order yang sedang disusun',
  MURNI,
  "  if (ganda.length === 1) return { mode: 'ada-draft', draft: ganda[0], menunggu, terkunci: false };",
  "  if (ganda.length === 1) return { mode: 'ada-draft', draft: ganda[0], menunggu, terkunci: true };",
  TES_MURNI
);

sabotase(
  'order tanpa kolom jenis berhenti dianggap reguler — seluruh order lama lolos dari kuncinya',
  MURNI,
  "  return daftar.filter((o) => (teks(o?.jenis).trim() || 'reguler') === jenis);",
  '  return daftar.filter((o) => teks(o?.jenis).trim() === jenis);',
  TES_MURNI
);

sabotase(
  'tombol yang mati berhenti menyebut sebabnya — terbaca sebagai aplikasi yang rusak',
  MURNI,
  '    return `🔒 Order ${kode || \'sebelumnya\'} belum selesai`;',
  "    return '📝 Buat Draft Order Baru';",
  TES_MURNI
);

sabotase(
  'peringatannya berhenti menyebut kapan kuncinya lepas',
  MURNI,
  "      'Kuncinya lepas sendiri begitu surat jalannya berangkat. ' +",
  "      '' +",
  TES_MURNI
);

console.log('\n== LAYAR ==');

sabotase(
  'tombol Order ke CK tidak lagi dimatikan — orangnya mengetik seluruh pesanan lalu ditolak di langkah terakhir',
  HAL,
  "                 keadaanOrder.terkunci ? ' disabled' : ''",
  "                 false ? ' disabled' : ''",
  AUDIT
);

sabotase(
  'tombol Order Sayur tidak lagi dimatikan',
  HAL,
  "                 keadaanSayur.terkunci ? ' disabled' : ''",
  "                 false ? ' disabled' : ''",
  AUDIT
);

sabotase(
  'tombol Kirim berhenti memeriksa order berjalan — draft lama ditolak server sesudah konfirmasi ditekan',
  HAL,
  '                                terkunciKirim(o)\n',
  '                                false\n',
  AUDIT
);

sabotase(
  'keadaan order reguler dihitung dari daftar campuran lagi — draft sayur terbaca sebagai draft reguler',
  HAL,
  "const keadaanOrder = keadaanOrderKeCk(saringJenis(myOrders, 'reguler'));",
  'const keadaanOrder = keadaanOrderKeCk(myOrders);',
  AUDIT
);

console.log('');
if (gagal === 0) console.log('Semua sabotase kunci order berjalan tertangkap. Tes & auditnya menggigit. ✅');
else console.error(`${gagal} sabotase LOLOS / tidak terpasang.`);
process.exit(gagal === 0 ? 0 : 1);
