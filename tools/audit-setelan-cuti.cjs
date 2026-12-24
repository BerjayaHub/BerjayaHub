/**
 * AUDIT: setelan cuti per BU (0210) + tanda versi aplikasi.
 *
 * ============ TIGA CARA GAGAL YANG TIDAK BERTERIAK ============
 *
 * 1. Penjaga "tidak boleh minus" yang hanya ada di layar. PWA di HP admin bisa
 *    tertinggal berminggu-minggu; aturan yang ditegakkan di sana berlaku untuk
 *    sebagian orang saja, dan tidak ada yang tahu siapa.
 *
 * 2. Jatah efektif yang dihitung berbeda antara server dan layar. Angka di
 *    tabel admin akan berbeda dari angka yang dipakai penjaga — dan yang
 *    terlihat adalah tombol Setujui menolak padahal sisanya jelas cukup.
 *
 * 3. `versi.json` yang tidak sama dengan konstanta `VERSI`. Setiap orang akan
 *    melihat "versi baru tersedia" selamanya, dan tanda yang selalu menyala
 *    sama saja dengan tanda yang tidak ada.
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

// =====================================================================
// 1. Migrasi 0210.
// =====================================================================
const relMig = 'supabase/migrations/0210_setelan_cuti_per_bu.sql';
const mig = baca(relMig);
if (mig) {
  /* BAWAANNYA PERILAKU LAMA. Kalau `leave_allow_negative` lahir `false`,
     migrasi ini diam-diam mengubah aturan untuk seluruh BU pada hari ia
     dijalankan — termasuk BU yang jatahnya memang belum rapi — dan tombol
     Setujui mulai menolak dengan alasan yang terdengar seperti kerusakan. */
  if (!/leave_allow_negative boolean not null default true/.test(mig)) {
    salah(
      `${relMig}: \`leave_allow_negative\` tidak lagi bawaan \`true\`. Penegakan baru boleh berlaku setelah ada yang ` +
        'MEMUTUSKAN menyalakannya, bukan karena migrasi dijalankan.'
    );
  }
  if (!/leave_quota_mode text not null default 'per_orang'/.test(mig)) {
    salah(`${relMig}: mode jatah tidak lagi bawaan \`per_orang\` — BU yang ada akan berpindah mode tanpa diminta.`);
  }

  // Mode hanya boleh dua nilai, ditegakkan database.
  if (!/check \(leave_quota_mode in \('per_orang', 'ikut_bu'\)\)/.test(mig)) {
    salah(`${relMig}: nilai mode jatah tidak dibatasi constraint — salah ketik akan tersimpan dan diperlakukan sebagai 'per_orang'.`);
  }

  /* `null` = TANPA BATAS, bukan nol. Kalau keduanya dilebur, staff yang
     jatahnya belum pernah diatur siapa pun akan ditolak dengan alasan "jatah
     habis" — penolakan yang terlihat sah dan tidak bisa dijelaskan. */
  if (!/when e\.quota_days is not null then e\.quota_days/.test(mig)) {
    salah(`${relMig}: \`jatah_cuti_efektif\` tidak lagi mendahulukan angka per orang.`);
  }
  if (!/if v_jatah is not null then/.test(mig)) {
    salah(
      `${relMig}: penjaga minus tidak lagi melewati jatah yang \`null\`. "Belum diatur" akan diperlakukan sebagai ` +
        '"jatah nol", dan staff yang jatahnya memang belum pernah diisi ditolak mengajukan cuti.'
    );
  }

  /* Jatah diperiksa SETELAH tanggalnya ditetapkan. Admin yang mempersempit
     cuti 5 hari jadi 2 hari justru sedang membuatnya muat. */
  const iTanggal = mig.indexOf('Tanggal yang disetujui harus di dalam rentang');
  const iJatah = mig.indexOf('leave_allow_negative into v_boleh_minus');
  if (iTanggal < 0 || iJatah < 0 || iJatah < iTanggal) {
    salah(
      `${relMig}: pemeriksaan jatah tidak lagi berada SESUDAH penetapan tanggal. Memeriksa dengan angka pengajuan ` +
        'aslinya akan menolak persetujuan yang sebenarnya sah setelah tanggalnya dipersempit.'
    );
  }

  /* ATURAN 0117 TIDAK BOLEH HILANG. `create or replace` mengganti seluruh
     badan fungsi; menyalin sebagiannya saja menghapus aturan tanggal dan jejak
     *_awal tanpa satu pun galat. */
  for (const wajib of [
    'harus di dalam rentang yang diajukan',
    'start_date_awal = case',
    'end_date_awal = case',
    'day_count_awal = case',
    'day_count = (v_end - v_start) + 1'
  ]) {
    if (!mig.includes(wajib)) {
      salah(
        `${relMig}: potongan 0117 "\`${wajib}\`" hilang dari \`setujui_cuti\`. \`create or replace\` mengganti SELURUH ` +
          'badan fungsi — yang tidak disalin ulang akan terhapus tanpa galat apa pun.'
      );
    }
  }

  // Jalur revisi SENGAJA tidak ikut dijaga; kalau suatu saat ikut ditutup,
  // kesalahan input yang membuat sisa minus tidak akan pernah bisa dibetulkan.
  if (/create or replace function revisi_cuti/.test(mig)) {
    salah(
      `${relMig}: migrasi ini menulis ulang \`revisi_cuti\`. Jalur revisi memang jalur koreksi — menutupnya berarti ` +
        'sisa minus yang terlanjur ada tidak bisa dibetulkan oleh siapa pun.'
    );
  }
}

// =====================================================================
// 1b. Jenis cuti GLOBAL harus ikut kebijakan BU (0212).
// =====================================================================
const relMig2 = 'supabase/migrations/0212_jatah_cuti_jenis_global.sql';
const mig2 = baca(relMig2);
if (mig2) {
  /* Komentar SQL dibuang dulu. Berkas 0212 MENGUTIP kode lamanya di dalam
     komentar untuk menjelaskan kesalahannya — dan pemeriksaan "jangan kembali
     memakai pola ini" langsung cocok dengan kutipan itu, lalu menuduh berkas
     yang justru memperbaikinya. */
  const sql2 = mig2.replace(/--[^\n]*/g, '');
  /* BU diambil dari BASIS STAFF, bukan dari jenis cutinya.

     `leave_types.business_unit_id` BOLEH NULL — itulah jenis "Global" yang
     berlaku untuk semua BU, dan bentuk yang dipakai tiga jenis bawaan sejak
     0013. Versi 0210 mencari setelan BU lewat kolom itu, sehingga untuk jenis
     global join-nya tidak menghasilkan apa pun dan fungsinya selalu
     mengembalikan null — mode "ikut setelan BU" tidak berpengaruh pada jenis
     cuti yang paling banyak dipakai, tanpa galat di mana pun. */
  if (!/from membership_scopes ms/.test(sql2)) {
    salah(
      `${relMig2}: BU tidak lagi diambil dari basis staff. Jenis cuti GLOBAL (business_unit_id null) akan kehilangan ` +
        'jatah BU-nya, dan tidak ada galat yang menunjukkannya.'
    );
  }
  if (/join business_units bu on bu\.id = t\.business_unit_id/.test(sql2)) {
    salah(`${relMig2}: kembali mencari BU lewat \`leave_types.business_unit_id\` — itu null untuk jenis Global.`);
  }
  // Jenis milik BU LAIN tidak boleh ikut terbaca sebagai jatah orang ini.
  if (!/t\.business_unit_id is null\s*\n?\s*or t\.business_unit_id = \(select business_unit_id from basis\)/.test(sql2)) {
    salah(`${relMig2}: jenis cuti milik BU lain tidak disaring — jatahnya bisa terbaca untuk staff BU yang berbeda.`);
  }
}

// =====================================================================
// 1c. Hak cuti di mode BU (Staff App).
// =====================================================================
const relSvcHak = 'js/modules/leave/leave.service.js';
const isiSvcHak = baca(relSvcHak);
if (isiSvcHak) {
  const kode = tanpaKomentar(isiSvcHak);

  /* Mode "ikut setelan BU" harus membuka HAKNYA juga, bukan hanya angkanya.
     Versi pertama 0210 hanya mengubah jatah, sehingga menyalakan mode BU tidak
     mengubah apa pun yang dilihat staff — layarnya tetap menulis "Kamu belum
     diberi hak jenis cuti apa pun" tepat setelah admin mengatur jatah untuk
     seluruh BU. */
  if (!/async function hakCutiSaya\(uid\)/.test(kode)) {
    salah(`${relSvcHak}: \`hakCutiSaya\` hilang — hak cuti kembali hanya dari leave_entitlements.`);
  }
  if (!/listAllowedLeaveTypes[\s\S]{0,300}hakCutiSaya\(uid\)/.test(kode)) {
    salah(`${relSvcHak}: daftar jenis cuti yang boleh diajukan tidak lewat \`hakCutiSaya\`.`);
  }
  if (!/getMyEntitlementSummary[\s\S]{0,400}hakCutiSaya\(uid\)/.test(kode)) {
    salah(`${relSvcHak}: ringkasan hak & sisa jatah di Staff App tidak lewat \`hakCutiSaya\`.`);
  }

  // Jenis GLOBAL wajib ikut terambil, kalau tidak daftarnya kosong untuk BU
  // yang seluruh jenis cutinya global — keadaan yang justru paling umum.
  if (!/business_unit_id\.is\.null,business_unit_id\.eq\.\$\{buId\}/.test(kode)) {
    salah(
      `${relSvcHak}: jenis cuti GLOBAL tidak ikut diambil di \`hakCutiSaya\`. Untuk BU yang seluruh jenis cutinya ` +
        'global, daftarnya akan kosong — dan staff tetap melihat "belum diberi hak jenis cuti apa pun".'
    );
  }
}

// =====================================================================
// 1d. Samakan jatah ke setelan BU (0213).
// =====================================================================
const relMig3 = 'supabase/migrations/0213_samakan_jatah_ke_bu.sql';
const mig3 = baca(relMig3);
if (mig3) {
  const sql3 = mig3.replace(/--[^\n]*/g, '');

  /* MENOLAK DI MODE per_orang — penjaga terpenting di berkas itu.

     Di mode `per_orang`, `quota_days` NULL berarti TANPA BATAS (0014), bukan
     "ikut BU". Perataan yang tetap berjalan di sana memberi SELURUH staff cuti
     tanpa batas dalam satu ketukan, tanpa satu pun tanda di layar. */
  if (!/if v_mode <> 'ikut_bu' then/.test(sql3)) {
    salah(
      `${relMig3}: perataan jatah tidak lagi menolak mode \`per_orang\`. Di mode itu jatah yang dikosongkan berarti ` +
        'TANPA BATAS — seluruh staff BU akan bisa mengambil cuti tanpa batas, dalam satu ketukan.'
    );
  }

  /* Mengosongkan ANGKA, bukan menghapus BARIS. Baris `leave_entitlements`
     memikul dua arti sekaligus — "boleh mengajukan" dan "jatahnya sekian" —
     jadi menghapusnya ikut mencabut haknya. */
  if (/delete from leave_entitlements/i.test(sql3)) {
    salah(
      `${relMig3}: menghapus baris \`leave_entitlements\`. Baris itu juga memikul HAK mengajukan; menghapusnya ` +
        'membuat staff kehilangan jenis cutinya, bukan hanya angkanya.'
    );
  }
  if (!/set quota_days = null/.test(sql3)) {
    salah(`${relMig3}: angka jatah tidak dikosongkan — tidak ada yang berubah.`);
  }

  // Hanya BU ini, dan hanya jenis yang berlaku untuknya.
  if (!/b\.business_unit_id = p_bu/.test(sql3)) {
    salah(`${relMig3}: sasaran tidak dibatasi staff berbasis di BU ini — staff BU lain ikut tersentuh.`);
  }
  if (!/t\.business_unit_id is null or t\.business_unit_id = p_bu/.test(sql3)) {
    salah(`${relMig3}: jenis cuti milik BU lain ikut dikosongkan.`);
  }
  if (!/is_bu_admin\(auth\.uid\(\), p_bu\)/.test(sql3)) {
    salah(`${relMig3}: tidak memeriksa wewenang admin BU.`);
  }
}

const relAdminHJ = 'js/modules/leave/leave.admin.page.js';
const isiAdminHJ = baca(relAdminHJ);
if (isiAdminHJ) {
  const kode = tanpaKomentar(isiAdminHJ);

  // Tombolnya tidak boleh muncul di mode per_orang — lapisan kedua setelah
  // penolakan di database.
  if (!/function panelSamakanHtml\(ikutBu\)[\s\S]{0,400}if \(!ikutBu\)/.test(kode)) {
    salah(
      `${relAdminHJ}: tombol "samakan ke setelan BU" tidak lagi disembunyikan pada mode per_orang. Tombol bernama itu ` +
        'yang diam-diam memberi cuti tanpa batas adalah kegagalan paling mahal yang bisa dihasilkan satu ketukan.'
    );
  }
  // Penegasan sebelum menjalankan.
  // Dijangkar ke teks tombolnya, bukan ke `confirmDialog(` saja: berkas ini
  // memuat beberapa dialog penegasan lain, dan yang pertama ketemu berjarak
  // ribuan karakter dari pemanggilan ini.
  if (!/Ya, samakan'[\s\S]{0,300}if \(!ok\) return;[\s\S]{0,300}samakanJatahKeBu\(businessUnitId\)/.test(kode)) {
    salah(`${relAdminHJ}: perataan jatah dijalankan tanpa penegasan — satu ketukan tak sengaja menghapus puluhan angka.`);
  }

  /* Kotak jatah TIDAK diprefill dengan default BU.

     Saran yang duduk di dalam kotak isian tidak bisa dibedakan dari nilai yang
     sudah tersimpan. Admin yang membuka dialog lalu menekan Simpan tanpa
     mengubah apa pun akan mengubah "ikut BU" jadi "angka khusus" — dan
     angkanya kebetulan sama hari ini, jadi tidak ada yang terlihat salah. */
  if (/const quotaVal = quota != null \? quota : t\.deducts_quota/.test(kode)) {
    salah(
      `${relAdminHJ}: kotak jatah kembali diisi default BU sebagai saran. Menekan Simpan tanpa mengubah apa pun akan ` +
        'diam-diam mengubah "ikut BU" menjadi angka khusus — dan perataan massal yang baru dijalankan jadi sia-sia.'
    );
  }
  if (!/placeholder="\$\{escapeHtml\(saranBu\)\}"/.test(kode)) {
    salah(`${relAdminHJ}: saran angka BU tidak lagi lewat placeholder — ia harus terbaca tanpa ikut tersimpan.`);
  }
}

// =====================================================================
// 2. Sisi layar: jatah efektif & setelan.
// =====================================================================
const relMurni = 'js/modules/leave/sisa-cuti.js';
const isiMurni = baca(relMurni);
if (isiMurni) {
  const kode = bersih(isiMurni, relMurni, 'jatahEfektif');

  for (const terlarang of ['document.', 'window.', 'supabase']) {
    if (kode.includes(terlarang)) {
      salah(`${relMurni}: menyentuh \`${terlarang}\` — modul ini harus tetap murni supaya aritmetikanya bisa diuji.`);
    }
  }

  // Cerminan `jatah_cuti_efektif`: per orang menang, termasuk saat isinya nol.
  if (!/if \(punyaHak && quotaPerOrang !== null && quotaPerOrang !== undefined && quotaPerOrang !== ''\)/.test(kode)) {
    salah(
      `${relMurni}: \`jatahEfektif\` tidak lagi mendahulukan angka per orang dengan benar. Kalau nol ikut jatuh ke ` +
        'default BU, keputusan "orang ini tidak dapat jatah" terhapus tanpa ada yang tahu.'
    );
  }
  if (!/modeJatah === 'ikut_bu' && deductsQuota/.test(kode)) {
    salah(`${relMurni}: default BU dipakai tanpa memeriksa mode atau tanpa memeriksa jenis yang memotong jatah.`);
  }
  /* `teksSel` memutuskan lewat KEADAAN, bukan `punyaHak`.

     Versi sebelumnya memeriksa `!punyaHak` lebih dulu, dan sejak mode BU ada
     itu menghasilkan sel yang isinya saling bertentangan: "belum diberi" di
     baris atas, "jatah BU" di baris bawah — dua jawaban untuk satu pertanyaan,
     di kotak yang sama. */
  if (!/if \(sel\.keadaan === KEADAAN\.BERKUOTA\) return `\$\{sel\.sisa\} dari \$\{sel\.kuota\}`;/.test(kode)) {
    salah(
      `${relMurni}: \`teksSel\` tidak lagi mendahulukan keadaan BERKUOTA. Sel yang jatahnya sudah berlaku dari BU akan ` +
        'tertulis "belum diberi" — bertentangan dengan penanda "jatah BU" di sel yang sama.'
    );
  }
  if (!/belumDiatur: sel\.every\(\(c\) => c\.keadaan !== KEADAAN\.BERKUOTA && !c\.punyaHak\)/.test(kode)) {
    salah(
      `${relMurni}: "belum diatur" dinilai dari baris Hak & Jatah saja. Staff yang sudah punya jatah penuh dari BU akan ` +
        'dihitung sebagai pekerjaan yang belum dikerjakan — dan banner yang menyebut pekerjaan yang tidak ada akan ' +
        'berhenti dibaca.'
    );
  }
  if (!/sumberJatah/.test(kode)) {
    salah(
      `${relMurni}: asal angka jatah tidak dilaporkan. Tanpa itu, mengubah default BU membuat sebagian baris berubah ` +
        'dan sebagian tidak, tanpa apa pun di layar yang menjelaskan kenapa.'
    );
  }
}

const relSvc = 'js/modules/leave/leave.service.js';
const isiSvc = baca(relSvc);
if (isiSvc) {
  const kode = bersih(isiSvc, relSvc, 'simpanSetelanCuti');

  // Setelan disimpan lewat RPC, bukan UPDATE langsung ke `business_units`.
  if (!/rpc\('atur_setelan_cuti'/.test(kode)) {
    salah(`${relSvc}: setelan cuti tidak disimpan lewat RPC \`atur_setelan_cuti\`.`);
  }
  if (/from\('business_units'\)[\s\S]{0,200}\.update\(/.test(kode)) {
    salah(
      `${relSvc}: ada UPDATE langsung ke \`business_units\`. Tabel itu memuat kolom di luar wewenang admin BU, dan ` +
        'daftar kolom di sisi layar tidak pernah ikut diperbarui saat kolom baru ditambahkan.'
    );
  }

  /* Gagal baca setelan = kembali ke perilaku LAMA, bukan ke perilaku ketat.
     Layar yang diam-diam mengetatkan aturan karena satu permintaan gagal lebih
     berbahaya daripada layar yang longgar: yang kedua terlihat. */
  if (!/leave_quota_mode: 'per_orang', leave_allow_negative: true/.test(kode)) {
    salah(`${relSvc}: kegagalan membaca setelan cuti tidak lagi jatuh ke perilaku lama.`);
  }
}

const relAdmin = 'js/modules/leave/leave.admin.page.js';
const isiAdmin = baca(relAdmin);
if (isiAdmin) {
  const kode = tanpaKomentar(isiAdmin);

  if (!/modeJatah: data\.setelan\?\.leave_quota_mode \?\? 'per_orang'/.test(kode)) {
    salah(`${relAdmin}: tabel sisa cuti tidak memakai mode jatah dari setelan BU — angkanya akan berbeda dari yang dipakai server.`);
  }
  if (!/panelSetelanHtml\(/.test(kode) || !/simpanSetelanCuti\(/.test(kode)) {
    salah(`${relAdmin}: panel setelan cuti BU tidak ada — tidak ada cara mengubah mode jatah maupun larangan minus.`);
  }
  /* Digambar ulang sesudah disimpan. Mengubah sumber jatah mengubah hampir
     setiap angka di tabel bawahnya, dan tabel lama yang tertinggal di layar
     akan dibaca sebagai hasil setelan baru. */
  // Jendelanya 600, bukan 200: `tanpaKomentar` mengganti komentar dengan SPASI
  // sepanjang aslinya (supaya nomor barisnya tetap cocok), jadi penjelasan
  // empat baris di antara kedua pemanggilan ikut terhitung sebagai jarak.
  if (!/await simpanSetelanCuti\([\s\S]{0,600}await muatUlang\(\)/.test(kode)) {
    salah(`${relAdmin}: tabel tidak digambar ulang setelah setelan disimpan — angka lama akan dibaca sebagai hasil setelan baru.`);
  }
}

// =====================================================================
// 3. Tanda versi.
// =====================================================================
const relVersi = 'js/core/versi.js';
const isiVersi = baca(relVersi);
const relJson = 'versi.json';
const isiJson = baca(relJson);
if (isiVersi && isiJson) {
  const kode = bersih(isiVersi, relVersi, 'adaVersiBaru');

  const m = kode.match(/export const VERSI = '([^']+)'/);
  if (!m) {
    salah(`${relVersi}: konstanta VERSI tidak ditemukan.`);
  } else {
    let json = {};
    try {
      json = JSON.parse(isiJson);
    } catch {
      salah(`${relJson}: bukan JSON yang sah.`);
    }
    if (json.versi !== m[1]) {
      salah(
        `${relJson} (${json.versi}) berbeda dengan VERSI di ${relVersi} (${m[1]}). Setiap orang akan melihat "versi ` +
          'baru tersedia" selamanya — dan tanda yang selalu menyala sama saja dengan tanda yang tidak ada.'
      );
    }
  }

  // Gagal baca server = DIAM. Menebak "mungkin ada versi baru" saat sinyal
  // mati membuat orang memuat ulang berkali-kali tanpa hasil.
  if (!/if \(!a \|\| !b\) return false;/.test(kode)) {
    salah(`${relVersi}: versi yang tidak terbaca tidak lagi diperlakukan sebagai "tidak ada yang baru".`);
  }
  // Tanpa no-store, pemeriksa versinya dijawab cache yang sama dengan yang
  // membuat aplikasinya ketinggalan.
  if (!/cache: 'no-store'/.test(kode)) {
    salah(`${relVersi}: permintaan versi server tidak memakai \`cache: 'no-store'\` — ia akan dijawab cache yang basi.`);
  }
}

const relTanda = 'js/core/tanda-versi.js';
const isiTanda = baca(relTanda);
if (isiTanda) {
  const kode = bersih(isiTanda, relTanda, 'pasangTandaVersi');

  // `location.reload()` masih boleh dijawab cache HTTP — yaitu cache yang
  // justru menahan versi lamanya.
  if (/location\.reload\(\)/.test(kode)) {
    salah(
      `${relTanda}: memakai \`location.reload()\`. Peramban boleh menjawabnya dari cache yang sama yang menahan versi ` +
        'lama, jadi tombolnya terlihat bekerja tanpa mengubah apa pun.'
    );
  }
  if (!/searchParams\.set\('v', server\)/.test(kode)) {
    salah(`${relTanda}: muat ulang tidak mengubah alamat, jadi peramban tidak wajib mengambil berkas yang baru.`);
  }
}

for (const rel of ['js/main-admin.js', 'js/modules/profile/profile.page.js']) {
  const isi = baca(rel);
  if (!isi) continue;
  if (!/pasangTandaVersi\(/.test(tanpaKomentar(isi))) {
    salah(`${rel}: tanda versi tidak dipasang — tidak ada cara pemakainya tahu versinya sudah terbaru atau belum.`);
  }
}

console.log(gagal ? `\n❌ audit-setelan-cuti: ${gagal} masalah` : '\n✅ audit-setelan-cuti: bersih');
process.exit(gagal ? 1 : 0);
