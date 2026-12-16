/**
 * SABOTASE pengalihan ke Tugas Luar (0203) — memeriksa tes & auditnya
 * MENGGIGIT.
 *
 * Yang dibuka 0203 bermuara pada `is_storing = true`: keadaan yang melewati
 * gerbang lokasi sepenuhnya dan membawa `storing_bonus_amount`. Kegagalan di
 * sini tidak berupa galat — layarnya tetap berkata "Sesi dialihkan ke Tugas
 * Luar", presensinya tetap rapi, dan yang berubah cuma siapa saja yang bisa
 * absen pulang dari mana saja.
 *
 * Jalankan: node tools/sabotase-alihkan-tugas-luar.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);

const MIG = 'supabase/migrations/0203_alihkan_ke_tugas_luar.sql';
// SASARANNYA PINDAH: seluruh alur absensi (kamera, wajah, geofence, OTP
// tugas luar, cuti) dipindah dari attendance.page.js ke kartu-presensi.js
// saat kartu Presensi di Beranda berhenti sekadar meringkas dan mulai
// menjalankan aksinya sendiri. attendance.page.js kini hanya layar riwayat
// & pengingat. Audit yang tertinggal di berkas lama tidak gagal — ia hanya
// berhenti menguji apa pun, dan itu persis cara sabotase-0132 jadi basi
// tanpa ketahuan berbulan-bulan.
const PAGE = 'js/modules/attendance/kartu-presensi.js';
const SVC = 'js/modules/attendance/attendance.service.js';
const ADM = 'js/modules/attendance/attendance.admin.page.js';

const asli = new Map();
for (const rel of [MIG, PAGE, SVC, ADM]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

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

const AUDIT = 'tools/audit-alihkan-tugas-luar.cjs';
const TES = 'tools/test-migrasi-0203.mjs';

console.log('\n== SIAPA YANG BOLEH MENGALIHKAN ==');

sabotase(
  'sesi orang lain ikut bisa dialihkan — satu id sesi cukup untuk menandai presensi rekan kerja',
  MIG,
  '  if r.user_id <> v_uid then',
  '  if false then',
  TES
);

sabotase(
  'kepemilikan tidak diulang di klausa where — pemeriksaan di atas bisa dilewati balapan',
  MIG,
  '     and user_id = v_uid',
  '     and true',
  AUDIT
);

console.log('\n== SESI YANG SUDAH SELESAI ==');

sabotase(
  'presensi yang sudah clock out bisa diputihkan jadi tugas luar sesudahnya, lengkap dengan bonusnya',
  MIG,
  '  if r.clock_out_at is not null then',
  '  if false then',
  TES
);

sabotase(
  'sesi yang sudah bertanda Tugas Luar bisa ditimpa — jejak pengalihan lamanya hilang diam-diam',
  MIG,
  '  if r.is_storing then',
  '  if false then',
  TES
);

// Diperiksa AUDIT, bukan tes.
//
// Satu-satunya keadaan yang membuat klausa `where`-nya gagal sementara
// pemeriksaan di atasnya lolos adalah balapan: dua panggilan yang sama-sama
// membaca barisnya sebelum salah satunya menulis. Tes PGlite berjalan di satu
// sambungan, jadi keadaan itu tidak bisa disusun di sana — dan sabotase yang
// "tertangkap" oleh tes karena alasan lain (di sini: penjaga `r.is_storing`)
// akan menyembunyikan bahwa jaring balapannya sudah hilang.
sabotase(
  '`if not found` hilang — pengalihan yang kalah balapan tetap dilaporkan BERHASIL ke layar',
  MIG,
  "  if not found then\n    raise exception 'Sesinya baru saja berubah",
  "  if false then\n    raise exception 'Sesinya baru saja berubah",
  AUDIT
);

console.log('\n== KETERANGAN & OTP ==');

sabotase(
  'keterangan tugas luar tidak lagi wajib — yang tersisa di rekap cuma "dia di luar"',
  MIG,
  '  if length(v_alasan) < 5 then',
  '  if false then',
  TES
);

sabotase(
  'BU ber-OTP tidak lagi menolak panggilan tanpa kode — setelan OTP jadi hiasan',
  MIG,
  '    if p_otp_code_id is null then',
  '    if false then',
  TES
);

sabotase(
  'kode OTP tidak dicocokkan dengan orang yang menebusnya — satu kode dipakai beramai-ramai',
  MIG,
  '         and c.used_by = v_uid',
  '         and true',
  TES
);

sabotase(
  'kode OTP berlaku selamanya — yang pernah ditebus bulan lalu masih sah',
  MIG,
  "         and c.used_at > now() - interval '30 minutes'",
  '         and true',
  TES
);

sabotase(
  'setelan exit_task_mode BU tidak dibaca — jalur ini jadi lebih longgar daripada clock in',
  MIG,
  'select exit_task_mode into v_mode from business_units where id = r.business_unit_id;',
  "v_mode := 'storing';",
  TES
);

console.log('\n== JEJAKNYA ==');

sabotase(
  'waktu pengalihan tidak dicatat — separuh hari di outlet terbaca seperti seharian di luar',
  MIG,
  '         tugas_luar_dialihkan_at = now(),',
  '         tugas_luar_dialihkan_at = null,',
  TES
);

sabotase(
  'siapa yang mengalihkan tidak dicatat',
  MIG,
  '         tugas_luar_dialihkan_by = v_uid',
  '         tugas_luar_dialihkan_by = null',
  TES
);

sabotase(
  'kode OTP tersimpan juga di BU yang tidak memintanya — terbaca sebagai persetujuan admin yang tidak pernah ada',
  MIG,
  "         exit_otp_code_id = case when coalesce(v_mode, 'storing') = 'otp' then p_otp_code_id else null end,",
  '         exit_otp_code_id = p_otp_code_id,',
  TES
);

sabotase(
  'hak bawaan `public` tidak dicabut pada fungsi security definer',
  MIG,
  'revoke all on function alihkan_ke_tugas_luar(uuid, text, uuid) from public;',
  '-- (dicabut)',
  AUDIT
);

console.log('\n== GERBANGNYA DI LAYAR ==');

sabotase(
  'tombol clock out tidak lagi melewati gerbangnya sama sekali',
  PAGE,
  'const lolos = await gerbangAtauTugasLuar({ aksi: labelAksi, outletSesi });',
  'const lolos = true;',
  AUDIT
);

sabotase(
  'hasil gerbangnya diabaikan — "Batal" pada tawaran Tugas Luar tetap lanjut clock out',
  PAGE,
  '        if (!lolos) return;',
  '        if (false) return;',
  AUDIT
);

sabotase(
  'gerbangnya tidak lagi memanggil pemeriksa lokasi — ia selalu meluluskan',
  PAGE,
  '        await pastikanDiAreaPresensi({ sesi: openSession, aksi, outlets: allOutlets, outletSesi });',
  '        /* dilewati */',
  AUDIT
);

sabotase(
  'dialog pengalihan tidak memanggil RPC-nya — layarnya berkata berhasil tanpa ada yang berubah',
  PAGE,
  'await alihkanKeTugasLuar(openSession.id, { alasan: values.reason.trim(), otpCodeId });',
  '/* tidak dikirim */',
  AUDIT
);

sabotase(
  'keterangan di dialog pengalihan tidak lagi berbatas minimum — ditolak server sesudah OTP terpakai',
  PAGE,
  '        minlength: 5,',
  '        minlength: 0,',
  AUDIT
);

console.log('\n== LAYANAN & REKAP ==');

sabotase(
  'kode OTP tidak ikut dikirim ke RPC — BU ber-OTP selalu ditolak walau kodenya benar',
  SVC,
  'p_otp_code_id: otpCodeId',
  'p_otp_code_id: null',
  AUDIT
);

sabotase(
  'Admin Portal berhenti membedakan sesi yang dialihkan dari yang seharian di luar',
  ADM,
  'r.tugas_luar_dialihkan_at ?',
  'false ?',
  AUDIT
);

console.log('');
if (gagal === 0) console.log('Semua sabotase pengalihan Tugas Luar tertangkap. Tes & auditnya menggigit. ✅');
else console.error(`${gagal} sabotase LOLOS / tidak terpasang.`);
process.exit(gagal === 0 ? 0 : 1);
