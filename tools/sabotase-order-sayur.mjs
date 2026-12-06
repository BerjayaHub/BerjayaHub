/**
 * SABOTASE ORDER SAYUR — memeriksa bahwa tes & auditnya MENGGIGIT.
 *
 * Fitur ini seluruhnya tentang PEKERJAAN YANG DIPINDAHKAN, bukan tentang satu
 * tombol. Kalau salah satu penjaganya hilang, pekerjaan memilah "mana yang
 * dibelikan ke supplier" kembali ke tangan orang CK — diam-diam, tanpa satu
 * pun galat, dan ketahuannya cuma dari sayur yang salah beli.
 *
 * Jalankan: node tools/sabotase-order-sayur.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);

const MIG = 'supabase/migrations/0197_order_sayur_jalur_supplier.sql';
const MIG98 = 'supabase/migrations/0198_keterangan_per_baris_order.sql';
const PESAN = 'js/modules/dispatch/pesan-order-sayur.js';
const SVC = 'js/modules/dispatch/dispatch.service.js';
const HAL = 'js/modules/dispatch/dispatch.page.js';
const ADM = 'js/modules/dispatch/dispatch.admin.page.js';
const MURNI = 'js/modules/dispatch/perubahan-draft.js';
const PILIH = 'js/modules/dispatch/pilihan-subkategori.js';

const asli = new Map();
for (const rel of [MIG, MIG98, PESAN, SVC, HAL, ADM, MURNI, PILIH]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

// Penanda "sabotase sedang terpasang" — lihat sabotase-draft-order-outlet.mjs
// untuk kejadian yang membuatnya ada: harness yang di-SIGKILL meninggalkan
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
  // Mode periksa-pola tidak pernah merusak apa pun, jadi menulis ulang
  // berkasnya hanya memperkenalkan jendela di mana berkas itu kosong untuk
  // proses lain yang sedang membacanya.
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
  // POLA YANG MUNCUL LEBIH DARI SEKALI DITOLAK.
  //
  // `String.replace` dengan pola teks hanya mengenai kemunculan PERTAMA. Kalau
  // polanya ambigu, yang dirusak bisa bukan yang diperiksa auditnya — dan
  // sabotasenya "lolos" tanpa pernah benar-benar mematahkan apa pun. Itu sudah
  // terjadi dua kali di repo ini.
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

const AUDIT = 'tools/audit-order-sayur.cjs';
const TES = 'tools/test-migrasi-0197.mjs';
const TES98 = 'tools/test-migrasi-0198.mjs';
const TES_PESAN = 'tools/test-pesan-order-sayur.mjs';
const TES_MURNI = 'tools/test-perubahan-draft.mjs';
const TES_PILIH = 'tools/test-pilihan-subkategori.mjs';

console.log('\n== DOKUMENNYA TERPISAH (dijaga indeks, bukan kesepakatan) ==');

sabotase(
  'indeks lama tidak di-drop — draft sayur ditolak selama draft reguler masih hidup',
  MIG,
  'drop index if exists stock_orders_satu_draft;',
  '-- drop index dihapus',
  AUDIT
);

// Ini yang paling halus: indeksnya ADA, bentuknya mirip, tapi `jenis` hilang.
// Yang membacanya cepat tetap melihat "satu draft per outlet-tujuan" dan
// menganggapnya benar.
sabotase(
  '`jenis` dicabut dari indeks uniknya — dua draft sekaligus jadi mustahil lagi, dan tombol sayur berbunyi galat yang tidak bisa ditebak',
  MIG,
  'on stock_orders(from_outlet_id, to_outlet_id, jenis) where status = \'draft\';',
  "on stock_orders(from_outlet_id, to_outlet_id) where status = 'draft';",
  TES
);

sabotase(
  'pencarian draft berhenti menyaring jenis — tombol sayur memulangkan draft reguler',
  MIG,
  "and status = 'draft' and jenis = v_jenis;",
  "and status = 'draft';",
  TES
);

console.log('\n== DAFTAR BAHANNYA DISETEL, BUKAN DI-HARDCODE ==');

sabotase(
  'wewenang mengubah daftar dilonggarkan — satu staff bisa memperluas jalur supplier sendiri',
  MIG,
  'if not is_bu_admin(v_uid, p_bu) then',
  'if false then',
  TES
);

sabotase(
  'pencocokan sub-kategori jadi peka huruf besar-kecil — "Fresh Food" di Master Produk berhenti terbaca',
  MIG,
  "and lower(btrim(s.subcategory)) = lower(btrim(coalesce(p.subcategory, '')))",
  "and btrim(s.subcategory) = btrim(coalesce(p.subcategory, ''))",
  TES
);

sabotase(
  'order sayur tanpa setelan tidak ditolak lagi — staff mendapat daftar bahan kosong tanpa tahu siapa yang harus menyetelnya',
  MIG,
  "raise exception 'Order Sayur belum disetel. Minta Admin BU mengisi sub-kategori mana yang dianggap sayur di Admin Portal > Pengiriman.';",
  'null;',
  TES
);

console.log('\n== PEMBATASANNYA DI SERVER, BUKAN DI DROPDOWN ==');

sabotase(
  // Pernyataannya DIBUANG, bukan diganti nama.
  //
  // Mengganti namanya saja bukan sabotase: trigger dengan nama lain yang
  // memanggil fungsi yang sama tetap menjaga hal yang sama. Yang merusak
  // adalah triggernya tidak terpasang sama sekali — fungsi penolaknya tetap
  // ada di database, rapi, dan tidak pernah dipanggil siapa pun.
  'trigger penolak bahan non-sayur dilepas — penyaring dropdown jadi satu-satunya penjaga',
  MIG,
  `create trigger trg_tolak_bahan_bukan_sayur
  before insert or update on stock_order_items
  for each row execute function tolak_bahan_bukan_sayur();`,
  '-- triggernya tidak dipasang',
  AUDIT
);

sabotase(
  'trigger hanya berjalan pada INSERT — memindahkan baris lewat UPDATE jadi pintu belakang',
  MIG,
  'before insert or update on stock_order_items',
  'before insert on stock_order_items',
  AUDIT
);

console.log('\n== KETERANGAN PER BARIS (0198) ==');

sabotase(
  'kunci `keterangan` berhenti dibedakan ada/tidak ada — HP yang cuma mengubah jumlah menghapus kalimat rekannya',
  MIG98,
  "    if it ? 'keterangan' then",
  '    if true then',
  TES98
);

sabotase(
  'penjaga urutan migration dicabut — 0198 terpasang rapi lalu gagal berminggu-minggu kemudian',
  MIG98,
  "  if to_regprocedure('ubah_draft_order(uuid, jsonb, uuid[], text)') is null then",
  '  if false then',
  TES98
);

sabotase(
  'keterangan yang berubah berhenti dibandingkan — kalimat yang baru diketik tidak pernah sampai ke server',
  MURNI,
  '      ? !l || l.qty !== b.qty || l.keterangan !== b.keterangan',
  '      ? !l || l.qty !== b.qty',
  TES_MURNI
);

console.log('\n== TEKS YANG SAMPAI KE SUPPLIER ==');

sabotase(
  'satuan dibuang dari tiap baris — "Tomat 3" bisa tiga buah atau tiga kilo',
  PESAN,
  "const jumlah = q === null ? '-' : `${formatNum(q)}${satuan ? ` ${satuan}` : ''}`;",
  "const jumlah = q === null ? '-' : `${formatNum(q)}`;",
  TES_PESAN
);

sabotase(
  'keterangan per baris dibuang dari pesannya — "jangan terlalu matang" tidak sampai, dan percakapan WA-nya kembali',
  PESAN,
  'return `• ${nama} — ${jumlah}${catatan ? ` (${catatan})` : \'\'}`;',
  'return `• ${nama} — ${jumlah}`;',
  TES_PESAN
);

sabotase(
  'baris tanpa satuan tidak lagi disebut sebelum dikirim — kesalahan termahal berangkat tanpa peringatan',
  PESAN,
  'if (r.tanpaSatuan) out.push(',
  'if (false) out.push(',
  TES_PESAN
);

console.log('\n== LAYANAN & LAYAR ==');

sabotase(
  '`p_jenis` tidak dikirim — tombol sayur membuat order reguler, tanpa tanda apa pun di layar',
  SVC,
  'p_jenis: jenis',
  'p_jenis: undefined',
  AUDIT
);

sabotase(
  '`jenis` berhenti diambil di daftar order masuk — CK kembali memilah dengan ingatan',
  SVC,
  "'id, code, jenis, notes, created_at, from_outlet:outlets!from_outlet_id(name)",
  "'id, code, notes, created_at, from_outlet:outlets!from_outlet_id(name)",
  AUDIT
);

sabotase(
  'keterangan baris order dikirim tanpa syarat — order reguler ikut menimpa kolomnya',
  SVC,
  "      ...('keterangan' in i ? { keterangan: i.keterangan } : {})",
  '      keterangan: i.keterangan',
  AUDIT
);

sabotase(
  'daftar bahan sayur disaring di layar — setelan Admin BU berhenti berlaku tanpa ada yang tahu',
  HAL,
  '          if (isSayur) produkUntukPicker = await produkSayur();',
  "          if (isSayur) produkUntukPicker = stockProducts.filter((p) => p.subcategory === 'fresh food');",
  AUDIT
);

sabotase(
  'tombol WhatsApp muncul juga di order reguler — tombol yang menghasilkan teks tak berguna membuat yang di order sayur ikut tidak dipercaya',
  HAL,
  "    if (o?.jenis !== 'sayur') return '';",
  '    if (false) return \'\';',
  AUDIT
);

sabotase(
  'isi order tidak diambil ulang saat tombol WA ditekan — teks yang kurang satu baris sampai ke supplier',
  HAL,
  '      items = await getOrderItems(btn.dataset.id);\n    } catch (error) {\n      toast(error.message ?? \'Gagal memuat isi order.\', \'error\');',
  '      items = [];\n    } catch (error) {\n      toast(error.message ?? \'Gagal memuat isi order.\', \'error\');',
  AUDIT
);

sabotase(
  // Penandanya muncul di TIGA kartu (daftar order outlet + dua kartu CK), jadi
  // yang disabotase adalah satu-satunya tempat yang mustahil ambigu:
  // definisi warnanya di CSS tidak ikut, tapi nama kelasnya di kartu CK yang
  // menyebut "BELI KE SUPPLIER" cukup khas. Dipakai yang di daftar outlet,
  // lengkap dengan atribut title-nya.
  'penanda jenis dilepas dari daftar order — jenisnya tidak terlihat sebelum dokumennya dibuka',
  HAL,
  '\' <span class="badge badge-sayur" title="Dibelikan CK ke supplier">🥬 sayur</span>\'',
  "''",
  AUDIT
);

sabotase(
  'kotak keterangan dinyalakan untuk semua jenis order',
  HAL,
  'kolomKeterangan: isSayur',
  'kolomKeterangan: true',
  AUDIT
);

console.log('\n== PANEL SETELAN DI ADMIN PORTAL ==');

sabotase(
  'penjaga `sayaAdminBu()` dicabut — admin outlet mengetik daftarnya lalu baru ditolak di detik terakhir',
  ADM,
  '  if (!(await sayaAdminBu(businessUnitId))) {',
  '  if (false) {',
  AUDIT
);

sabotase(
  'jumlah bahan dari server tidak dipakai — hitungan layar yang meleset tidak pernah ketahuan',
  ADM,
  'const jumlah = Number(hasil?.produk ?? 0);',
  'const jumlah = 1;',
  AUDIT
);

sabotase(
  'pemilihnya kembali jadi kotak teks berkoma — salah ketik tersimpan dengan sukses lagi',
  ADM,
  'susunPilihanSubkategori(produk, tersimpan ?? [])',
  '[]',
  AUDIT
);

sabotase(
  'hanya satu sub-kategori yang ikut tersimpan — pemilihan lebih dari satu berhenti bekerja',
  ADM,
  'const daftar = pilihan.filter((p) => p.dipilih).map((p) => p.nilai);',
  'const daftar = pilihan.filter((p) => p.dipilih).slice(0, 1).map((p) => p.nilai);',
  AUDIT
);

sabotase(
  'tombol Simpan dibiarkan hidup walau daftarnya gagal dimuat — menyimpan di atasnya menghapus setelan yang ada',
  ADM,
  "    simpanDimatikan('Daftar belum berhasil dimuat.');",
  '    void 0;',
  AUDIT
);

sabotase(
  'mengosongkan daftar tidak lagi dikonfirmasi — Order Sayur mati untuk seluruh outlet dengan satu klik',
  ADM,
  "          title: 'Kosongkan daftar sub-kategori?',",
  "          title: 'Simpan?',",
  AUDIT
);

console.log('\n== DAFTAR PILIHANNYA (modul murni) ==');

sabotase(
  'sub-kategori tersimpan yang hilang dari Master Produk dibuang diam-diam — buka layar, tekan Simpan, setelannya lenyap',
  PILIH,
  "    peta.set(k, { nilai: teks(t).trim(), kategori: '', jumlah: 0, dipilih: true, adaDiProduk: false });",
  '    continue;',
  TES_PILIH
);

sabotase(
  'produk nonaktif ikut dihitung — angkanya menjanjikan bahan yang tidak akan pernah muncul di layar staff',
  PILIH,
  "    if (p?.is_active !== false) peta.get(k).jumlah += 1;",
  '    peta.get(k).jumlah += 1;',
  TES_PILIH
);

sabotase(
  'produk jadi ikut jadi bahan sayur',
  PILIH,
  "    if (p?.product_type === 'finished') continue;",
  '    if (false) continue;',
  TES_PILIH
);

sabotase(
  'daftar kosong tidak lagi dinyatakan sebagai fitur yang MATI',
  PILIH,
  "    return ['Daftar kosong = fitur Order Sayur MATI di BU ini. Outlet tidak akan bisa membuat order sayur sama sekali.'];",
  '    return [];',
  TES_PILIH
);

sabotase(
  'sub-kategori tanpa bahan aktif tidak diperingatkan',
  PILIH,
  '  const kosong = dipilih.filter((p) => p.adaDiProduk && !p.jumlah);',
  '  const kosong = [];',
  TES_PILIH
);

sabotase(
  'hasil "0 bahan" tidak lagi dinyatakan sebagai masalah',
  ADM,
  'TIDAK ada bahan yang cocok',
  'bahan cocok',
  AUDIT
);

console.log('');
if (gagal === 0) console.log('Semua sabotase order sayur tertangkap. Tes & auditnya menggigit. ✅');
else console.error(`${gagal} sabotase LOLOS / tidak terpasang.`);
process.exit(gagal === 0 ? 0 : 1);
