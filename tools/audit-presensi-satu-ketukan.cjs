/**
 * AUDIT: presensi satu ketukan & selfie yang tidak tercermin.
 *
 * ============ DUA TOMBOL UNTUK SATU NIAT ============
 *
 *   "jadi tombol clock in bila di tap akan masuk ke foto selfie, jadi tidak
 *    ada tombol ambil foto selfie lagi ... jadi user hanya 2 kali tap"
 *
 * Susunan lamanya menuntut dua niat berurutan: "Ambil Foto Selfie" dulu, lalu
 * tombol presensi yang baru menyala sesudahnya. Bentuk kegagalannya tidak
 * berupa galat — orangnya memotret, melihat fotonya muncul, lalu menutup
 * aplikasi. Fotonya ada di layar, presensinya tidak ada di mana pun, dan yang
 * hilang adalah jam masuk atau jam pulangnya.
 *
 * Yang dijaga di sini:
 *
 *   1. Tombol aksinya YANG membuka kamera — bukan tombol foto terpisah.
 *   2. Tombol konfirmasi di dalam kamera memakai NAMA AKSINYA, bukan "Pakai
 *      Foto". Kalimat "Pakai Foto" adalah yang dulu membuat orang mengira
 *      urusannya selesai.
 *   3. Tidak ada lagi tombol/pratinjau foto terpisah yang menghidupkan tombol
 *      aksi — kalau ia kembali, dua ketukan itu kembali bersamanya.
 *   4. Gerbangnya TIDAK ikut longgar: wajah, kecocokan, dan geofence tetap
 *      diperiksa SESUDAH kamera, sebelum apa pun tersimpan.
 *   5. Foto yang disimpan tidak tercermin, dan descriptor wajah tetap diambil
 *      dari frame MENTAH.
 *   6. Tombol berikon menyalakan dirinya lewat `currentTarget`, bukan
 *      `e.target`.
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

// ---------------------------------------------------------------
// 1. Kamera: label aksinya, frame mentah, dan pembalikannya.
// ---------------------------------------------------------------
const relCam = 'js/modules/attendance/camera-capture.js';
const isiCam = baca(relCam);
if (isiCam) {
  const cam = bersih(isiCam, relCam, 'openCameraCapture');

  if (!/aksiLabel\s*=\s*'Pakai Foto'/.test(cam)) {
    salah(`${relCam}: \`aksiLabel\` hilang dari tanda tangan \`openCameraCapture\` — tombol konfirmasinya tidak bisa lagi memakai nama aksinya, dan setiap pemanggil kembali ke "Pakai Foto".`);
  }
  // SATU penulisan saja. Versi pertama audit ini cuma bertanya "apakah
  // `confirmBtn.textContent = aksiLabel` ada" — dan sabotasenya menembusnya
  // dengan menambahkan baris KEDUA yang menimpanya kembali jadi "Pakai Foto".
  // Barisnya masih ada, auditnya hijau, tombolnya salah.
  const tulisLabel = cam.match(/confirmBtn\.textContent\s*=/g) ?? [];
  if (tulisLabel.length !== 1 || !/confirmBtn\.textContent\s*=\s*aksiLabel;/.test(cam)) {
    salah(
      `${relCam}: tombol konfirmasi tidak ditulisi \`aksiLabel\` tepat sekali (ditemukan ${tulisLabel.length} penulisan). ` +
        'Argumennya diterima lalu ditimpa berarti setiap aksi kembali bertuliskan "Pakai Foto" — kalimat yang membuat ' +
        'orang mengira urusannya sudah selesai.'
    );
  }

  // ============ DESCRIPTOR DARI FRAME MENTAH ============
  //
  // Ini yang paling sunyi kalau rusak. Setiap wajah terdaftar di sistem ini
  // direkam dari frame mentah; mengambil descriptor dari gambar yang sudah
  // dibalik berarti membandingkan wajah bercermin dengan pendaftaran yang
  // tidak. Tidak ada galat — yang muncul adalah seluruh staff ditolak
  // "wajah tidak cocok" pada pagi hari yang sama.
  if (!/getFaceDescriptor\(mentah\)/.test(cam)) {
    salah(
      `${relCam}: descriptor wajah tidak lagi diambil dari frame MENTAH. Membandingkan wajah yang sudah dibalik dengan ` +
        'pendaftaran yang tidak dibalik melemahkan kecocokannya tanpa satu pun galat — bentuknya adalah seluruh staff ' +
        'ditolak "wajah tidak cocok" di pagi hari.'
    );
  }
  if (!/const mentah = document\.createElement\('canvas'\)/.test(cam)) {
    salah(`${relCam}: kanvas frame mentah hilang.`);
  }

  // Pembalikannya ada, dan watermark ditempel SESUDAHNYA.
  const iBalik = cam.indexOf('ctx.scale(-1, 1)');
  if (iBalik < 0) {
    salah(`${relCam}: foto selfie tidak lagi dibalik — yang tersimpan kembali jadi bayangan cermin, dengan tulisan di kaos & papan nama terbaca terbalik.`);
  } else {
    const iRestore = cam.indexOf('ctx.restore()', iBalik);
    const iWatermark = cam.indexOf('const text = getWatermarkText()');
    if (iRestore < 0 || iWatermark < 0 || iWatermark < iRestore) {
      salah(`${relCam}: watermark tidak lagi ditempel SESUDAH \`restore()\` — jam & nama outlet di foto ikut terbalik, dan justru itu bagian foto yang dibaca orang.`);
    }
  }
  if (!/const CERMIN_KAMERA_DEPAN = /.test(cam)) {
    salah(`${relCam}: konstanta \`CERMIN_KAMERA_DEPAN\` hilang — tidak ada lagi satu tempat untuk membalikkan keputusan ini kalau ada perangkat yang alirannya memang tidak mencerminkan.`);
  }

  // ============ PRATINJAU SEARAH DENGAN HASILNYA, DARI SATU KONSTANTA ======
  //
  //   "saat foto belum diambil user masih tolah toleh ini terbalik arahnya,
  //    jadi user kadang kebingungan mengambil posisi foto selfie"
  //
  // Dan ia dipasang lewat `style`, BUKAN lewat aturan di styles.css: di sana
  // ia pernah tidak sampai ke HP selama dua putaran perbaikan karena berkas
  // CSS-nya dimuat tanpa penanda versi dan masih tertinggal di cache. Gejala
  // kegagalannya adalah perbaikan yang terlihat tidak berfungsi — padahal
  // kodenya benar dan tidak pernah dijalankan.
  if (!/if \(CERMIN_KAMERA_DEPAN\) video\.style\.transform = 'scaleX\(-1\)'/.test(cam)) {
    salah(
      `${relCam}: pratinjau kamera tidak lagi dibalik dari \`CERMIN_KAMERA_DEPAN\` lewat \`video.style\`. Orangnya ` +
        'menoleh ke kiri dan melihat bayangannya ke kanan, lalu mengoreksi ke arah yang salah — dan baru tahu hasilnya ' +
        'sesudah fotonya terlanjur diambil.'
    );
  }
}

// ---------------------------------------------------------------
// 1b. Pembalikannya TIDAK boleh pindah ke berkas CSS, dan kanvas
//     hasilnya tidak boleh dibalik dua kali.
// ---------------------------------------------------------------
const relCss = 'css/styles.css';
const isiCss = baca(relCss);
if (isiCss) {
  // Komentarnya dibuang dulu: aturan ini DIJELASKAN di sana ("TIDAK ADA
  // scaleX(-1) di sini, dan itu disengaja"), dan audit yang membaca komentar
  // akan menuduh berkas yang justru benar.
  const cssKode = isiCss.replace(/\/\*[\s\S]*?\*\//g, '');
  const blokKamera = cssKode.slice(cssKode.indexOf('.camera-overlay'), cssKode.indexOf('.selfie-preview'));
  if (/scaleX\(-1\)/.test(blokKamera)) {
    salah(
      `${relCss}: pembalikan kamera kembali ditaruh di berkas CSS. Di sinilah ia pernah hilang: \`styles.css\` dimuat ` +
        'tanpa penanda versi, jadi HP yang modul JS-nya sudah terbarui masih memakai gaya lama — perbaikan yang terlihat ' +
        'tidak berfungsi padahal tidak pernah dijalankan. Pada `canvas` ia lebih buruk lagi: fotonya kembali jadi ' +
        'bayangan cermin dan watermarknya terbaca terbalik.'
    );
  }
}

// ---------------------------------------------------------------
// 2. Layar presensi: satu ketukan, gerbangnya utuh.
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
  const page = bersih(isiPage, relPage, ['openCameraCapture', 'btn-clock-in']);

  // Tombol/pratinjau foto terpisah TIDAK boleh kembali.
  for (const [pola, apa] of [
    [/id="btn-shoot-in"/, 'tombol "Ambil Foto Selfie" clock in'],
    [/id="btn-shoot-out"/, 'tombol "Ambil Foto Selfie" clock out'],
    [/id="preview-in"/, 'pratinjau foto clock in'],
    [/id="preview-out"/, 'pratinjau foto clock out']
  ]) {
    if (pola.test(page)) {
      salah(
        `${relPage}: ${apa} muncul lagi. Dua ketukan untuk satu niat adalah susunan yang membuat orang memotret, ` +
          'melihat fotonya, lalu menutup aplikasi — foto ada, presensi tidak ada.'
      );
    }
  }

  // Setiap aksi presensi membuka kameranya sendiri dengan nama aksinya.
  const labelWajib = ['CLOCK IN', 'CLOCK OUT', 'MULAI ISTIRAHAT', 'KEMBALI KERJA'];
  for (const label of labelWajib) {
    if (!new RegExp(`aksiLabel: ('${label}'|berjalan \\? '[^']*' : '${label}'|berjalan \\? '${label}' : '[^']*')`).test(page)) {
      salah(`${relPage}: tidak ada aksi presensi yang memakai label "${label}" di tombol konfirmasi kamera — ketukan keduanya kembali bertuliskan "Pakai Foto", yang terbaca seperti urusannya sudah selesai.`);
    }
  }

  // Jumlah pemanggilan kamera = jumlah aksi presensi (clock in, clock out /
  // kembali, mulai istirahat). Kurang dari tiga berarti ada aksi yang
  // kehilangan kameranya sama sekali.
  const jumlahKamera = (page.match(/await openCameraCapture\(/g) ?? []).length;
  if (jumlahKamera < 3) {
    salah(`${relPage}: hanya ${jumlahKamera} aksi yang membuka kamera; seharusnya tiga (clock in, clock out/kembali, mulai istirahat).`);
  }

  // ============ GERBANGNYA SESUDAH KAMERA, BUKAN HILANG ============
  //
  // Satu ketukan mempercepat jalurnya; ia tidak boleh ikut memotong
  // pemeriksaannya. Yang diperiksa: untuk SETIAP pemanggilan kamera,
  // kecocokan wajah diperiksa sesudahnya.
  for (const [penanda, nama] of [
    ["aksiLabel: 'CLOCK IN'", 'clock in'],
    ["aksiLabel: berjalan ? 'KEMBALI KERJA' : 'CLOCK OUT'", 'clock out / kembali'],
    ["aksiLabel: 'MULAI ISTIRAHAT'", 'mulai istirahat']
  ]) {
    const i = page.indexOf(penanda);
    if (i < 0) continue;
    const sesudah = page.slice(i, i + 900);
    if (!/isSameFace\(/.test(sesudah)) {
      salah(`${relPage}: aksi ${nama} tidak lagi memeriksa kecocokan wajah sesudah kameranya — presensi bisa dicatat atas nama orang lain.`);
    }
    if (!/descriptor\) throw new Error/.test(sesudah)) {
      salah(`${relPage}: aksi ${nama} tidak lagi menolak foto tanpa wajah terdeteksi.`);
    }
  }

  // Fotonya tidak lagi jadi syarat tombol — tapi lokasinya TETAP.
  const iSync = page.indexOf('function syncButtons');
  if (iSync < 0) {
    salah(`${relPage}: \`syncButtons\` hilang — anchor audit ini berubah.`);
  } else {
    const blok = page.slice(iSync, iSync + 400);
    if (/capturedIn/.test(blok)) {
      salah(`${relPage}: \`syncButtons\` kembali menuntut foto sebelum tombolnya menyala — itu susunan dua ketukan yang sama, hanya dengan nama lain.`);
    }
    if (!/mode === 'inside'/.test(blok) || !/storing/.test(blok)) {
      salah(
        `${relPage}: tombol clock in tidak lagi menunggu lokasinya jelas. Kameranya akan terbuka sebelum diketahui ` +
          'orangnya di outlet mana — dan penolakannya baru datang sesudah ia selesai berfoto.'
      );
    }
  }

  // `currentTarget`, bukan `e.target`: tombolnya berisi ikon & dua baris teks.
  //
  // Yang dicari: `e.target.disabled` DI DALAM blok aksi presensi. Di luar itu
  // (mis. tombol daftar wajah, yang tidak berisi span) ia masih sah.
  const iAksi = page.indexOf("clockInBtn.addEventListener('click'");
  const blokAksi = iAksi < 0 ? '' : page.slice(iAksi);
  if (/e\.target\.disabled/.test(blokAksi.slice(0, blokAksi.indexOf('renderFaceRegistrationGate')))) {
    salah(
      `${relPage}: tombol presensi dinyalakan ulang lewat \`e.target\`. Tombolnya berisi \`<span>\` ikon dan teks, jadi ` +
        'ketukan di atas tulisannya membuat `e.target` menunjuk span itu — `disabled` pada span tidak melakukan apa pun, ' +
        'dan tombolnya tinggal mati sampai halamannya dimuat ulang.'
    );
  }
  if (!/const tombol = e\.currentTarget;/.test(page)) {
    salah(`${relPage}: tidak ada satu pun penangan presensi yang menyimpan \`e.currentTarget\` — lihat alasannya di atas.`);
  }

  /* Kepala kartunya: jam yang hidup harus berhenti sendiri.

     `hidupkanJam` PINDAH ke `core/jam-hero.js` saat kartu Presensi di Beranda
     mulai memakai kepala yang sama — satu definisi untuk dua layar, supaya
     keduanya tidak menyimpang. Jadi yang diperiksa sekarang ada di sana, dan
     yang diperiksa di halaman ini hanya bahwa ia masih DIPANGGIL. */
  if (!/hidupkanJam\(main\)/.test(page)) {
    salah(`${relPage}: \`hidupkanJam(main)\` tidak lagi dipanggil — jam besar di kepala kartu berhenti berdetak.`);
  }
  const relJam = 'js/core/jam-hero.js';
  const jamHero = baca(relJam) ?? '';
  const iJam = jamHero.indexOf('export function hidupkanJam');
  if (iJam < 0) {
    salah(`${relJam}: \`hidupkanJam\` hilang — jam besar di kepala kartu berhenti berdetak.`);
  } else {
    const blok = jamHero.slice(iJam, iJam + 500);
    if (!/isConnected/.test(blok) || !/clearInterval/.test(blok)) {
      salah(
        `${relJam}: jam di kepala kartu tidak berhenti saat elemennya dibuang. Layar presensi digambar ulang setiap ` +
          'selesai aksi, jadi satu shift akan meninggalkan puluhan interval yang terus berjalan menunjuk elemen mati.'
      );
    }
  }
}

console.log(gagal ? `\n❌ audit-presensi-satu-ketukan: ${gagal} masalah` : '\n✅ audit-presensi-satu-ketukan: bersih');
process.exit(gagal ? 1 : 0);
