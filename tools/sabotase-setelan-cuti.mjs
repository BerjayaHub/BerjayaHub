/**
 * SABOTASE: setelan cuti per BU (0210) + tanda versi aplikasi.
 *
 * Kerusakan di sini tidak berteriak. Penjaga minus yang pindah ke layar tetap
 * terlihat bekerja — untuk HP yang versinya baru. Jatah efektif yang dihitung
 * berbeda antara server dan layar menghasilkan tombol Setujui yang menolak
 * padahal angka di layar jelas cukup. Dan versi.json yang meleset membuat
 * "versi baru tersedia" menyala selamanya, sampai tidak ada yang membacanya.
 *
 * Jalankan: node tools/sabotase-setelan-cuti.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);


const MIG = 'supabase/migrations/0210_setelan_cuti_per_bu.sql';
const MIG2 = 'supabase/migrations/0212_jatah_cuti_jenis_global.sql';
const MIG3 = 'supabase/migrations/0213_samakan_jatah_ke_bu.sql';
const MURNI = 'js/modules/leave/sisa-cuti.js';
const SVC = 'js/modules/leave/leave.service.js';
const ADMIN = 'js/modules/leave/leave.admin.page.js';
const VERSI = 'js/core/versi.js';
const TANDA = 'js/core/tanda-versi.js';
const JSONV = 'versi.json';

const asli = new Map();
for (const rel of [MIG, MIG2, MIG3, MURNI, SVC, ADMIN, VERSI, TANDA, JSONV]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

// ============ JEJAK "SABOTASE SEDANG TERPASANG" ============
//
// `process.on('exit')` TIDAK berjalan kalau prosesnya di-SIGKILL — mis. saat
// harness ini kena batas waktu di luar. Yang tertinggal adalah berkas repo
// yang masih tersabotase, dan ia TIDAK terlihat sebagai apa pun: migration-nya
// tetap sah, aplikasinya tetap jalan, dan satu-satunya tanda adalah satu tes
// yang merah entah kenapa berjam-jam kemudian.
//
// Itu benar-benar terjadi: `0153` tertinggal dengan `if false then` di tempat
// penjaga "kas keluar harus menyebut outlet peruntukannya".
//
// Jadi penanda ini ditulis SEBELUM berkas pertama dirusak dan dibuang sesudah
// semuanya pulih. `tools/audit-sisa-sabotase.cjs` berteriak kalau ia tertinggal.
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
  // ============ MODE PERIKSA POLA TIDAK MEMULIHKAN APA PUN ============
  //
  // Karena ia tidak pernah merusak apa pun. `fs.writeFileSync` dengan isi yang
  // SAMA tetap sebuah penulisan: berkasnya dipotong lebih dulu, lalu diisi
  // ulang. Proses lain yang kebetulan membacanya pada milidetik itu melihat
  // berkas kosong atau separuh.
  //
  // Itu benar-benar terjadi: `audit-sabotase-terpasang.cjs` menjalankan 53
  // harness sekaligus, ketiganya-puluh-tiga menulis ulang berkasnya saat
  // keluar, dan `audit-import-ekspor.cjs` yang berjalan berbarengan melaporkan
  // "mengimpor REPORTS tapi berkasnya tidak mengekspornya" — untuk berkas yang
  // isinya tidak pernah berubah sedetik pun.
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
  const rusak = isi.replace(dari, ke);
  if (rusak === isi) {
    gagal++;
    console.error(`❌ SABOTASE TIDAK TERPASANG: ${nama} — polanya tidak ketemu di ${rel}.`);
    return;
  }
  // ============ MODE PERIKSA POLA ============
  //
  // Dipakai `tools/audit-sabotase-terpasang.cjs`: berhenti TEPAT sesudah pola
  // `dari` dipastikan cocok, sebelum satu berkas pun disentuh.
  //
  // Alasannya satu kejadian nyata: `sabotase-0132.mjs` basi sejak `0142` —
  // tiga polanya tidak cocok lagi dengan kodenya — dan tidak ada yang tahu
  // berbulan-bulan, karena harness sabotase berat (tiap sabotase menjalankan
  // pemeriksanya sendiri) sehingga tidak pernah ikut sweep rutin. Harness yang
  // polanya tidak terpasang TIDAK menguji apa pun, dan ia melaporkannya hanya
  // kalau ada yang menjalankannya.
  //
  // Mode ini tidak menjalankan pemeriksa sama sekali, jadi seluruh 50+ harness
  // bisa disapu dalam hitungan detik.
  if (process.env.SABOTASE_PERIKSA_POLA) {
    console.log(`   \u2714 pola terpasang: ${nama}`);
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


console.log('\n== PENGAKUAN MENERIMA UANG ==');


const AUDIT = 'tools/audit-setelan-cuti.cjs';
const TES_MIG = 'tools/test-migrasi-0210.mjs';
const TES_SISA = 'tools/test-sisa-cuti.mjs';
const TES_VERSI = 'tools/test-versi.mjs';

console.log('\n== BAWAAN MIGRASI: TIDAK BOLEH MENGUBAH ATURAN DIAM-DIAM ==');

sabotase(
  'larangan minus menyala sejak migrasi dijalankan — seluruh BU berubah aturan tanpa ada yang memutuskan',
  MIG,
  'add column if not exists leave_allow_negative boolean not null default true;',
  'add column if not exists leave_allow_negative boolean not null default false;',
  AUDIT
);

sabotase(
  'BU yang ada berpindah mode jatah tanpa diminta',
  MIG,
  "add column if not exists leave_quota_mode text not null default 'per_orang';",
  "add column if not exists leave_quota_mode text not null default 'ikut_bu';",
  AUDIT
);

sabotase(
  'nilai mode tidak dibatasi — salah ketik tersimpan lalu diperlakukan sebagai per_orang',
  MIG,
  "check (leave_quota_mode in ('per_orang', 'ikut_bu'))",
  'check (leave_quota_mode is not null)',
  AUDIT
);

console.log('\n== JATAH EFEKTIF DI DATABASE ==');

/* Dicabut BERPASANGAN, dan itu perlu dicatat.

   Mencabut salah satunya saja tidak merusak apa pun. Kalau hanya `coalesce`
   yang ditambahkan, penjaga `if v_jatah is not null` di luarnya membuatnya tak
   pernah dijalankan. Kalau hanya penjaga luarnya yang dibuka, `v_terpakai +
   v_hari > null` bernilai null dan `if null then` juga tidak pernah
   dijalankan — SQL melindunginya secara kebetulan.

   Dua percobaan pertama sabotase ini lolos justru karena itu: keduanya
   mengubah kode tanpa mengubah perilaku. Yang benar-benar membuat "belum
   diatur" terbaca sebagai "jatah nol" adalah mencabut keduanya sekaligus. */
sabotase(
  'jatah null dipaksa jadi nol — staff yang jatahnya belum pernah diatur ditolak "jatah habis"',
  MIG,
  '      if v_jatah is not null then\n        v_hari := (v_end - v_start) + 1;',
  '      if true then\n        v_jatah := coalesce(v_jatah, 0);\n        v_hari := (v_end - v_start) + 1;',
  TES_MIG
);

/* SASARANNYA 0212, BUKAN 0210.

   `jatah_cuti_efektif` ditulis ulang oleh 0212, jadi merusak versinya di 0210
   tidak berpengaruh apa pun — migrasi berikutnya menimpanya. Dua sabotase ini
   memang lolos pada percobaan pertama karena itu, dan itu persis jebakan
   "berkas basi" yang sudah berulang kali menggigit di repo ini: harness yang
   menyasar migrasi LAMA tetap hijau sambil berhenti menguji apa pun. */
sabotase(
  'angka per orang tidak lagi menang — pengecualian masa kerja terhapus oleh default BU',
  MIG2,
  '           when e.quota_days is not null then e.quota_days',
  '           when false then e.quota_days',
  TES_MIG
);

sabotase(
  'mode diabaikan — default BU dipakai walau BU memilih atur per orang',
  MIG2,
  "           when bu.leave_quota_mode = 'ikut_bu' and t.deducts_quota then t.default_quota",
  '           when t.deducts_quota then t.default_quota',
  TES_MIG
);

sabotase(
  'batasnya jadi "lebih dari atau sama dengan" — pengajuan yang tepat menghabiskan jatah ikut ditolak',
  MIG,
  '        if v_terpakai + v_hari > v_jatah then',
  '        if v_terpakai + v_hari >= v_jatah then',
  TES_MIG
);

sabotase(
  'tahun diabaikan saat menghitung terpakai — jatah tidak pernah penuh lagi di tahun berikutnya',
  MIG,
  '           and extract(year from lr.start_date) = extract(year from v_start);',
  '           and true;',
  TES_MIG
);

sabotase(
  'jumlah hari diambil dari pengajuan asli, bukan tanggal yang disetujui — persetujuan yang dipersempit ikut ditolak',
  MIG,
  '        v_hari := (v_end - v_start) + 1;',
  '        v_hari := v_r.day_count;',
  TES_MIG
);

console.log('\n== ATURAN 0117 YANG IKUT TERSALIN ==');

sabotase(
  'aturan "tanggal hanya boleh dipersempit" hilang saat setujui_cuti ditulis ulang',
  MIG,
  "        'Tanggal yang disetujui harus di dalam rentang yang diajukan",
  "        'Dinonaktifkan: ",
  TES_MIG
);

sabotase(
  'jejak tanggal asli berhenti disalin — layar tidak bisa lagi menyebut "dipersempit admin"',
  MIG,
  '         start_date_awal = case',
  '         start_date_awal = v_r.start_date_awal, end_date_awal_dummy = case',
  AUDIT
);

console.log('\n== SISI LAYAR ==');

sabotase(
  'nol per orang jatuh ke default BU — keputusan "tidak dapat jatah" terhapus diam-diam',
  MURNI,
  "  if (punyaHak && quotaPerOrang !== null && quotaPerOrang !== undefined && quotaPerOrang !== '') {",
  '  if (punyaHak && Number(quotaPerOrang) > 0) {',
  TES_SISA
);

sabotase(
  'layar mengabaikan mode BU — angkanya berbeda dari yang dipakai penjaga di server',
  ADMIN,
  "  const tabel = susunSisaCuti({ ...data, tahun, modeJatah: data.setelan?.leave_quota_mode ?? 'per_orang' });",
  '  const tabel = susunSisaCuti({ ...data, tahun });',
  AUDIT
);

sabotase(
  'asal angka jatah tidak dilaporkan — admin tidak tahu kenapa sebagian baris berubah dan sebagian tidak',
  MURNI,
  '        sumberJatah:',
  '        asalAngka:',
  AUDIT
);

sabotase(
  'setelan ditulis langsung ke business_units — melewati pemeriksaan wewenang RPC',
  SVC,
  "  const { error } = await supabase.rpc('atur_setelan_cuti', {",
  "  const { error } = await supabase.from('business_units').update({ leave_quota_mode: 'x' }).eq('id', businessUnitId); const _ = ({",
  AUDIT
);

sabotase(
  'gagal baca setelan jatuh ke perilaku KETAT — aturan mengetat karena sinyal buruk',
  SVC,
  "  if (error) return { leave_quota_mode: 'per_orang', leave_allow_negative: true };",
  "  if (error) return { leave_quota_mode: 'ikut_bu', leave_allow_negative: false };",
  AUDIT
);

sabotase(
  'tabel tidak digambar ulang setelah setelan disimpan — angka lama dibaca sebagai hasil setelan baru',
  ADMIN,
  '        await muatUlang();',
  '        // (dicabut)',
  AUDIT
);

console.log('\n== JENIS CUTI GLOBAL (0212) ==');

sabotase(
  'BU dicari lewat leave_types.business_unit_id lagi — jenis Global (null) kehilangan jatah BU, tanpa galat',
  MIG2,
  '    left join business_units bu on bu.id = (select business_unit_id from basis)',
  '    left join business_units bu on bu.id = t.business_unit_id',
  TES_MIG
);

sabotase(
  'basis staff tidak lagi dicari — mode BU berhenti berlaku untuk semua orang',
  MIG2,
  '      from membership_scopes ms',
  '      from (select null::uuid as business_unit_id, null::uuid as user_id, false as is_primary) ms',
  AUDIT
);

sabotase(
  'jenis cuti milik BU lain ikut terbaca — jatah 30 hari BU sebelah bocor ke staff BU ini',
  MIG2,
  "     and (t.business_unit_id is null\n          or t.business_unit_id = (select business_unit_id from basis));",
  '     ;',
  TES_MIG
);

console.log('\n== HAK CUTI DI MODE BU ==');

sabotase(
  'jenis GLOBAL tidak ikut diambil — staff tetap melihat "belum diberi hak jenis cuti apa pun" setelah mode BU dinyalakan',
  SVC,
  '        .or(`business_unit_id.is.null,business_unit_id.eq.${buId}`)',
  "        .eq('business_unit_id', buId)",
  AUDIT
);

sabotase(
  'daftar jenis cuti kembali hanya dari entitlements — mode BU tidak mengubah apa pun yang dilihat staff',
  SVC,
  '  const hak = await hakCutiSaya(uid);',
  '  const hak = [];',
  AUDIT
);

console.log('\n== SEL YANG ISINYA BERTENTANGAN ==');

sabotase(
  'teksSel memutuskan lewat punyaHak lagi — sel tertulis "belum diberi" sekaligus "jatah BU"',
  MURNI,
  '  if (sel.keadaan === KEADAAN.BERKUOTA) return `${sel.sisa} dari ${sel.kuota}`;',
  "  if (!sel.punyaHak) return 'belum diberi';",
  AUDIT
);

sabotase(
  '"belum diatur" dihitung dari baris Hak & Jatah lagi — banner melaporkan puluhan pekerjaan yang tidak ada',
  MURNI,
  '      belumDiatur: sel.every((c) => c.keadaan !== KEADAAN.BERKUOTA && !c.punyaHak),',
  '      belumDiatur: sel.every((c) => !c.punyaHak),',
  AUDIT
);

console.log('\n== SAMAKAN JATAH KE SETELAN BU (0213) ==');

sabotase(
  'perataan jalan di mode per_orang — SELURUH staff mendapat cuti tanpa batas dalam satu ketukan',
  MIG3,
  "  if v_mode <> 'ikut_bu' then",
  '  if false then',
  TES_MIG
);

sabotase(
  'barisnya dihapus, bukan dikosongkan angkanya — hak mengajukan cuti ikut tercabut',
  MIG3,
  '  update leave_entitlements e\n     set quota_days = null',
  '  delete from leave_entitlements e',
  AUDIT
);

sabotase(
  'sasaran tidak dibatasi BU — staff BU lain ikut kehilangan angka jatahnya',
  MIG3,
  '     where b.business_unit_id = p_bu',
  '     where true',
  TES_MIG
);

sabotase(
  'jenis cuti milik BU lain ikut dikosongkan',
  MIG3,
  '       and (t.business_unit_id is null or t.business_unit_id = p_bu)',
  '       and true',
  AUDIT
);

sabotase(
  'wewenang admin BU tidak diperiksa — admin outlet mana pun bisa meratakan jatah seluruh BU',
  MIG3,
  '  if not is_bu_admin(auth.uid(), p_bu) then',
  '  if false then',
  TES_MIG
);

sabotase(
  'tombol perataan muncul juga di mode per_orang — namanya "ikut BU" tapi akibatnya cuti tanpa batas',
  ADMIN,
  '  if (!ikutBu) {',
  '  if (false) {',
  AUDIT
);

sabotase(
  'perataan dijalankan tanpa penegasan — satu ketukan tak sengaja menghapus puluhan angka',
  ADMIN,
  '      if (!ok) return;\n      try {\n        const jumlah = await samakanJatahKeBu(businessUnitId);',
  '      try {\n        const jumlah = await samakanJatahKeBu(businessUnitId);',
  AUDIT
);

sabotase(
  'kotak jatah diprefill default BU lagi — menekan Simpan diam-diam membatalkan perataan yang baru dijalankan',
  ADMIN,
  '              const quotaVal = quota != null ? quota : \'\';',
  "              const quotaVal = quota != null ? quota : t.deducts_quota ? t.default_quota ?? '' : '';",
  AUDIT
);

console.log('\n== TANDA VERSI ==');

sabotase(
  'versi.json meleset dari konstanta — "versi baru tersedia" menyala selamanya sampai diabaikan',
  JSONV,
  '"versi": "2026.12.24-4"',
  '"versi": "2026.12.24-9"',
  AUDIT
);

sabotase(
  'server tak terjawab dianggap "ada versi baru" — orang memuat ulang berkali-kali tanpa hasil',
  VERSI,
  '  if (!a || !b) return false; // salah satunya tidak terbaca -> jangan menuduh',
  '  if (!a || !b) return true;',
  TES_VERSI
);

sabotase(
  'pemeriksa versi dijawab cache yang basi — selamanya melaporkan "sudah terbaru"',
  VERSI,
  "    const r = await fetch(`${BERKAS_VERSI}?t=${Date.now()}`, { cache: 'no-store' });",
  '    const r = await fetch(BERKAS_VERSI);',
  AUDIT
);

sabotase(
  'muat ulang memakai location.reload() — dijawab cache yang justru menahan versi lamanya',
  TANDA,
  "      const u = new URL(window.location.href);\n      u.searchParams.set('v', server);\n      window.location.replace(u.toString());",
  '      window.location.reload();',
  AUDIT
);

console.log(
  gagal ? `\n❌ sabotase-setelan-cuti: ${gagal} lolos` : '\n✅ sabotase-setelan-cuti: semua tertangkap'
);
process.exit(gagal ? 1 : 0);
