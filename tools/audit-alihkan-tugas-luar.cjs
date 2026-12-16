/**
 * AUDIT: alihkan sesi berjalan ke Tugas Luar (0203).
 *
 * ============ PINTU YANG MELEWATI GEOFENCE ============
 *
 *   "jika staff absen di outlet, lalu keluar untuk tugas luar, dia masih bisa
 *    absen clock out diluar?"
 *
 * Jawabannya dulu TIDAK, dan akibatnya sesi menggantung lalu ditutup
 * `tutup_presensi_tertinggal` (0196) sebagai "lupa clock out" — kelalaian yang
 * tercatat atas orang yang justru sedang bekerja.
 *
 * 0203 membuka jalan resminya. Karena jalan itu bermuara pada
 * `is_storing = true` — keadaan yang MELEWATI gerbang lokasi sepenuhnya dan
 * (di nbm.service.js) membawa `storing_bonus_amount` — yang dijaga di sini
 * adalah hal-hal yang kalau hilang mengubahnya dari jalan resmi jadi tombol
 * bebas absen dari mana saja:
 *
 *   1. Sesi sendiri saja. Bukan sesi orang lain.
 *   2. Sesi yang SUDAH ditutup tidak bisa dialihkan — kalau boleh, ia jadi
 *      jalan memutihkan presensi yang sudah selesai beserta bonusnya.
 *   3. Keterangan wajib.
 *   4. OTP mengikuti `exit_task_mode` BU yang sama dengan jalur clock in;
 *      dan kodenya dicocokkan dengan pemiliknya, BU-nya, serta umurnya.
 *   5. Syaratnya diulang di klausa `where` + `if not found` — dua ketukan
 *      beruntun tidak boleh dua-duanya lolos.
 *   6. Jejaknya ada, dan kode OTP tidak tersimpan di BU yang tidak memintanya.
 *   7. DI LAYAR: tawarannya hanya muncul SETELAH geofence menolak, dan tombol
 *      clock out tidak punya jalan pintas yang melewati gerbang itu.
 */
const fs = require('fs');
const path = require('path');
const { tanpaKomentar, periksaKewarasan } = require('./lib/tanpa-komentar.cjs');

const AKAR = path.dirname(__dirname);
let gagal = 0;
const salah = (pesan) => {
  gagal++;
  console.error(`❌ ${pesan}`);
};

const baca = (rel) => {
  const p = path.join(AKAR, rel);
  if (!fs.existsSync(p)) {
    salah(`${rel} tidak ada — audit ini kehilangan sasarannya.`);
    return null;
  }
  return fs.readFileSync(p, 'utf8');
};

const bersih = (isi, rel, penanda) => {
  const kode = tanpaKomentar(isi);
  const pesan = periksaKewarasan(isi, kode, penanda);
  if (pesan) salah(`${rel}: ${pesan}`);
  return kode;
};

const tanpaKomentarSql = (sql) =>
  sql
    .split('\n')
    .map((b) => (b.trim().startsWith('--') ? '' : b))
    .join('\n');

const DIR_MIG = path.join(AKAR, 'supabase', 'migrations');
const berkasMig = fs.existsSync(DIR_MIG) ? fs.readdirSync(DIR_MIG).filter((f) => f.endsWith('.sql')).sort() : [];

/**
 * Definisi fungsi dari migration TERAKHIR yang menulisnya.
 *
 * Membaca 0203 secara langsung akan tetap hijau walaupun migration 0210
 * menulis ulang fungsinya tanpa satu pun gerbang di atas. Yang menentukan
 * perilaku database adalah definisi yang berlaku, bukan yang melahirkannya.
 */
const fungsiEfektif = (nama) => {
  for (let i = berkasMig.length - 1; i >= 0; i--) {
    const isi = tanpaKomentarSql(fs.readFileSync(path.join(DIR_MIG, berkasMig[i]), 'utf8'));
    const j = isi.indexOf(`create or replace function ${nama}(`);
    if (j < 0) continue;
    const akhir = isi.indexOf('\n$$;', j);
    return { berkas: `supabase/migrations/${berkasMig[i]}`, isi: isi.slice(j, akhir < 0 ? isi.length : akhir) };
  }
  return { berkas: '(tidak ada)', isi: '' };
};

// ---------------------------------------------------------------
// 1. Kolom jejak & berkas 0203 masih ada.
// ---------------------------------------------------------------
const mig = baca('supabase/migrations/0203_alihkan_ke_tugas_luar.sql');
if (mig) {
  const sql = tanpaKomentarSql(mig);
  for (const kolom of ['tugas_luar_dialihkan_at', 'tugas_luar_dialihkan_by']) {
    if (!new RegExp(`add column if not exists ${kolom}\\b`).test(sql)) {
      salah(`0203: kolom \`${kolom}\` tidak lagi dibuat. Tanpa penanda ini, sesi yang dialihkan di tengah hari terbaca identik dengan yang seharian di luar.`);
    }
  }
  if (!/revoke all on function alihkan_ke_tugas_luar/.test(sql)) {
    salah('0203: `revoke all ... from public` hilang — fungsinya `security definer`, jadi hak bawaan `public` berarti siapa pun yang punya kunci anon bisa memanggilnya.');
  }
  if (!/grant execute on function alihkan_ke_tugas_luar\(uuid, text, uuid\) to authenticated\b/.test(sql)) {
    salah('0203: hak `execute` untuk `authenticated` hilang — RPC-nya ada tapi tidak bisa dipakai siapa pun dari aplikasi.');
  }
  if (/\bto anon\b/.test(sql)) {
    salah('0203: ada `grant ... to anon`. `auth.uid()` null untuk anon, jadi satu-satunya gunanya adalah menembus pemeriksaan kepemilikan.');
  }
}

// ---------------------------------------------------------------
// 2. Gerbang di dalam fungsi yang BERLAKU.
// ---------------------------------------------------------------
const F = fungsiEfektif('alihkan_ke_tugas_luar');
if (!F.isi) {
  salah('`alihkan_ke_tugas_luar` tidak ditemukan di satu pun migration.');
} else {
  const wajib = [
    [/r\.user_id\s*<>\s*v_uid/, 'pemeriksaan "sesi sendiri saja" hilang — satu id sesi yang ditebak cukup untuk menandai presensi orang lain sebagai tugas luar.'],
    [/r\.clock_out_at is not null/, 'penolakan sesi yang SUDAH clock out hilang — presensi yang sudah selesai bisa diputihkan jadi tugas luar sesudahnya, lengkap dengan bonusnya.'],
    [/if r\.is_storing then/, 'penolakan sesi yang sudah bertanda Tugas Luar hilang — keterangan & jejak pengalihan lamanya bisa ditimpa diam-diam.'],
    [/length\(v_alasan\)\s*<\s*5/, 'keterangan tugas luar tidak lagi diwajibkan. Tanpa kalimatnya, yang tersisa di rekap hanya "dia di luar" tanpa alasan yang bisa diperiksa.'],
    [/exit_task_mode into v_mode/, 'setelan `exit_task_mode` BU tidak lagi dibaca — jalur ini jadi lebih longgar daripada clock in, dan yang longgar akan jadi satu-satunya yang dipakai.'],
    [/v_uid is null/, 'pemeriksaan login hilang.']
  ];
  for (const [pola, pesan] of wajib) {
    if (!pola.test(F.isi)) salah(`${F.berkas}: ${pesan}`);
  }

  // ---------------------------------------------------------------
  // 3. Gerbang OTP: bukan sekadar "ada id-nya", tapi milik siapa & kapan.
  // ---------------------------------------------------------------
  const blokOtp = F.isi.slice(F.isi.indexOf("= 'otp' then"));
  if (!/p_otp_code_id is null/.test(F.isi)) {
    salah(`${F.berkas}: BU ber-OTP tidak lagi menolak panggilan tanpa kode — setelan OTP jadi hiasan.`);
  }
  for (const [pola, pesan] of [
    [/c\.used_by\s*=\s*v_uid/, 'kode OTP tidak lagi dicocokkan dengan ORANG yang menebusnya — satu kode yang diminta rekan kerja bisa dipakai semua orang.'],
    [/c\.business_unit_id\s*=\s*r\.business_unit_id/, 'kode OTP tidak lagi dibatasi pada BU sesinya — kode dari BU lain bisa dipakai di sini.'],
    [/c\.used_at > now\(\) - interval '30 minutes'/, 'batas umur 30 menit pada kode OTP hilang — kode yang pernah ditebus berminggu-minggu lalu tetap sah selamanya.']
  ]) {
    if (!pola.test(blokOtp)) salah(`${F.berkas}: ${pesan}`);
  }

  // ---------------------------------------------------------------
  // 4. Syarat diulang di `where` + `if not found`.
  //
  // Pemeriksaan di atas membaca barisnya SEBELUM mengubahnya. Dua ketukan
  // beruntun dari HP yang lambat sama-sama membaca `is_storing = false`, dan
  // tanpa pengulangan ini keduanya akan menulis — yang kedua menimpa jejak
  // yang pertama.
  // ---------------------------------------------------------------
  const iUpdate = F.isi.indexOf('update attendance_records');
  const blokUpdate = iUpdate < 0 ? '' : F.isi.slice(iUpdate);
  if (!blokUpdate) {
    salah(`${F.berkas}: tidak ada \`update attendance_records\` — fungsinya tidak mengubah apa pun.`);
  } else {
    for (const [pola, pesan] of [
      [/where id = p_sesi/, 'klausa `where id = p_sesi` hilang.'],
      [/and user_id = v_uid/, 'syarat kepemilikan tidak diulang di klausa `where`.'],
      [/and clock_out_at is null/, 'syarat "belum clock out" tidak diulang di klausa `where`.'],
      [/and is_storing = false/, 'syarat "belum tugas luar" tidak diulang di klausa `where` — dua ketukan beruntun akan sama-sama menulis.'],
      [/if not found then/, '`if not found` hilang — pengalihan yang kalah balapan akan dilaporkan BERHASIL ke layar.']
    ]) {
      if (!pola.test(blokUpdate)) salah(`${F.berkas}: ${pesan}`);
    }

    // Jejaknya ditulis di update yang sama.
    for (const kolom of ['tugas_luar_dialihkan_at', 'tugas_luar_dialihkan_by']) {
      if (!new RegExp(`${kolom}\\s*=`).test(blokUpdate)) {
        salah(`${F.berkas}: \`${kolom}\` tidak diisi saat pengalihan — penandanya ada di tabel tapi selalu kosong.`);
      }
    }
    // Kode OTP TIDAK boleh tersimpan di BU yang tidak memintanya: kalau ia
    // tersimpan, rekapnya seolah ada persetujuan admin yang tidak pernah
    // diminta.
    if (!/exit_otp_code_id\s*=\s*case when/.test(blokUpdate)) {
      salah(`${F.berkas}: \`exit_otp_code_id\` ditulis tanpa syarat mode BU — kode yang terlanjur dikirim client akan tersimpan di BU yang tidak menuntut OTP, dan terbaca sebagai persetujuan admin yang tidak pernah ada.`);
    }
  }

  if (!/set search_path = public/.test(F.isi)) {
    salah(`${F.berkas}: \`set search_path\` hilang pada fungsi \`security definer\`.`);
  }
}

// ---------------------------------------------------------------
// 5. Jalur clock out di layar.
// ---------------------------------------------------------------
// SASARANNYA PINDAH: seluruh alur absensi (kamera, wajah, geofence, OTP
// tugas luar, cuti) dipindah dari attendance.page.js ke kartu-presensi.js
// saat kartu Presensi di Beranda berhenti sekadar meringkas dan mulai
// menjalankan aksinya sendiri. attendance.page.js kini hanya layar riwayat
// & pengingat. Audit yang tertinggal di berkas lama tidak gagal — ia hanya
// berhenti menguji apa pun, dan itu persis cara sabotase-0132 jadi basi
// tanpa ketahuan berbulan-bulan.
const relPage = 'js/modules/attendance/kartu-presensi.js';
const isiPage = baca(relPage);
if (isiPage) {
  const page = bersih(isiPage, relPage, 'gerbangAtauTugasLuar');

  if (!/function gerbangAtauTugasLuar\s*\(/.test(page)) {
    salah(`${relPage}: \`gerbangAtauTugasLuar\` hilang.`);
  }

  // Gerbangnya sendiri harus masih hidup, dan hanya dilewati oleh is_storing.
  const iGate = page.indexOf('async function pastikanDiAreaPresensi');
  if (iGate < 0) {
    salah(`${relPage}: \`pastikanDiAreaPresensi\` hilang — tidak ada lagi geofence clock out sama sekali (di database memang tidak ada: \`attendance_update_own\` hanya memeriksa user_id).`);
  } else {
    const blokGate = page.slice(iGate, page.indexOf('\n}', iGate));
    if (!/sesi\?\.is_storing\)?\s*return null/.test(blokGate.replace(/\s+/g, ' ').replace(/if \(/g, ''))) {
      salah(`${relPage}: \`pastikanDiAreaPresensi\` tidak lagi dilewati oleh \`is_storing\` saja. Setiap pelewat tambahan di sini adalah geofence yang dimatikan tanpa jejak di presensinya.`);
    }
  }

  // Tombol clock out HARUS lewat gerbangnya.
  const iTombol = page.indexOf("tombolAksi.addEventListener('click'");
  if (iTombol < 0) {
    salah(`${relPage}: penangan klik tombol clock out tidak ditemukan — anchor audit ini berubah.`);
  } else {
    const blokTombol = page.slice(iTombol, iTombol + 3000);
    if (!/const lolos = await gerbangAtauTugasLuar\(/.test(blokTombol)) {
      salah(`${relPage}: tombol clock out tidak lagi melewati \`gerbangAtauTugasLuar\` — entah geofence-nya dilewati, entah tawaran Tugas Luar tidak pernah muncul.`);
    }
    if (!/if \(!lolos\) return;/.test(blokTombol)) {
      salah(`${relPage}: hasil gerbangnya tidak dipakai — "Batal" pada tawaran Tugas Luar tetap berlanjut ke clock out.`);
    }
  }

  // Tawarannya muncul HANYA sesudah penolakan, bukan sebagai tombol tetap.
  const iGerbang = page.indexOf('async function gerbangAtauTugasLuar');
  if (iGerbang >= 0) {
    const blok = page.slice(iGerbang, iGerbang + 2000);
    const iTry = blok.indexOf('try {');
    const iCatch = blok.indexOf('} catch');
    const iTawaran = blok.indexOf('openAlihkanTugasLuarDialog()');
    if (iTry < 0 || iCatch < 0 || iTawaran < 0) {
      salah(`${relPage}: bentuk \`gerbangAtauTugasLuar\` berubah — audit ini tidak bisa lagi memastikan tawarannya muncul sesudah penolakan.`);
    } else if (iTawaran < iCatch) {
      salah(`${relPage}: dialog pengalihan dipanggil SEBELUM geofence menolak. Tombol pelewat gerbang yang selalu terlihat akan dipakai setiap hari, termasuk oleh yang sedang berdiri di dalam outlet.`);
    }
    if (!/await pastikanDiAreaPresensi\(/.test(blok.slice(iTry, iCatch < 0 ? undefined : iCatch))) {
      salah(`${relPage}: \`gerbangAtauTugasLuar\` tidak memanggil \`pastikanDiAreaPresensi\` — ia selalu meluluskan.`);
    }
  }

  // Dialog pengalihan berdiri sendiri, dan menuntut keterangan + OTP.
  const iDlg = page.indexOf('async function openAlihkanTugasLuarDialog');
  if (iDlg < 0) {
    salah(`${relPage}: \`openAlihkanTugasLuarDialog\` hilang.`);
  } else {
    const blokDlg = page.slice(iDlg, iDlg + 2500);
    if (!/required: true/.test(blokDlg) || !/minlength: 5/.test(blokDlg)) {
      salah(`${relPage}: kolom keterangan di dialog pengalihan tidak lagi wajib/berbatas minimum — penolakannya baru terjadi di server, sesudah OTP terpakai.`);
    }
    if (!/exitMode === 'otp'/.test(blokDlg)) {
      salah(`${relPage}: dialog pengalihan tidak lagi meminta OTP pada BU yang menuntutnya.`);
    }
    if (!/redeemExitOtp\(/.test(blokDlg)) {
      salah(`${relPage}: OTP tidak ditebus lewat \`redeemExitOtp\` — kode asal-asalan akan dikirim ke RPC dan ditolak di sana dengan pesan yang membingungkan.`);
    }
    if (!/alihkanKeTugasLuar\(openSession\.id/.test(blokDlg)) {
      salah(`${relPage}: dialognya tidak memanggil \`alihkanKeTugasLuar\` — layarnya berkata berhasil tanpa ada yang berubah di database.`);
    }
  }

  // `clockIn` tidak boleh ikut dipanggil dari jalur pengalihan: itu presensi
  // ganda, bukan pengalihan.
  if (iDlg >= 0) {
    const blokDlg = page.slice(iDlg, page.indexOf('async function openStoringDialog'));
    if (/\bclockIn\(/.test(blokDlg)) {
      salah(`${relPage}: jalur pengalihan memanggil \`clockIn\` — itu membuat sesi KEDUA, bukan mengalihkan yang sedang berjalan.`);
    }
  }
}

// ---------------------------------------------------------------
// 6. Layanan & Admin Portal.
// ---------------------------------------------------------------
const relSvc = 'js/modules/attendance/attendance.service.js';
const isiSvc = baca(relSvc);
if (isiSvc) {
  const svc = bersih(isiSvc, relSvc, 'alihkanKeTugasLuar');
  const i = svc.indexOf('alihkanKeTugasLuar');
  if (i < 0) {
    salah(`${relSvc}: \`alihkanKeTugasLuar\` hilang.`);
  } else {
    const blok = svc.slice(i, i + 800);
    if (!/alihkan_ke_tugas_luar/.test(blok)) {
      salah(`${relSvc}: pembungkusnya tidak lagi memanggil RPC \`alihkan_ke_tugas_luar\`.`);
    }
    // Nilai yang DITERUSKAN, bukan sekadar nama argumennya. `p_otp_code_id:
    // null` yang dipatok di tempat memuaskan pemeriksaan "argumennya ada"
    // sambil membuat setiap BU ber-OTP menolak kode yang benar.
    for (const [arg, nilai] of [['p_sesi', 'recordId'], ['p_alasan', 'alasan'], ['p_otp_code_id', 'otpCodeId']]) {
      if (!new RegExp(`${arg}:\\s*${nilai}\\b`).test(blok)) {
        salah(`${relSvc}: \`${arg}\` tidak meneruskan \`${nilai}\` — argumennya ada, isinya tidak.`);
      }
    }
    if (!/otpCodeId = null/.test(svc.slice(i - 200, i + 200))) {
      salah(`${relSvc}: \`otpCodeId\` tidak lagi punya nilai bawaan null — pemanggil dari BU tanpa OTP akan mengirim \`undefined\`, yang hilang dari badan permintaan RPC.`);
    }
  }
  if (!/tugas_luar_dialihkan_at/.test(svc)) {
    salah(`${relSvc}: \`tugas_luar_dialihkan_at\` tidak ikut diambil — Admin Portal tidak akan pernah bisa membedakan pengalihan dari tugas luar seharian.`);
  }
}

const relAdm = 'js/modules/attendance/attendance.admin.page.js';
const isiAdm = baca(relAdm);
if (isiAdm) {
  const adm = bersih(isiAdm, relAdm, 'tipeOf');
  const i = adm.indexOf('function tipeOf');
  if (i < 0) {
    salah(`${relAdm}: \`tipeOf\` hilang — anchor audit ini berubah.`);
  } else {
    const blok = adm.slice(i, i + 500);
    if (!/tugas_luar_dialihkan_at/.test(blok)) {
      salah(`${relAdm}: kolom Tipe tidak membedakan sesi yang DIALIHKAN. Di rekap, separuh hari di outlet akan terbaca sebagai seharian di luar — dan itu persis penilaian yang keliru yang hendak dihindari kolom jejaknya.`);
    }
  }
}

console.log(gagal ? `\n❌ audit-alihkan-tugas-luar: ${gagal} masalah` : '\n✅ audit-alihkan-tugas-luar: bersih');
process.exit(gagal ? 1 : 0);
