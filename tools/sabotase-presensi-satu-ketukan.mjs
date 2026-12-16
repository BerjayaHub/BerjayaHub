/**
 * SABOTASE presensi satu ketukan & selfie tidak tercermin — memeriksa auditnya
 * MENGGIGIT.
 *
 * Semua kerusakan di sini tidak berupa galat. Tombol yang kembali menuntut dua
 * ketukan tetap terlihat wajar; descriptor yang diambil dari gambar terbalik
 * tetap menghasilkan angka; watermark yang ikut terbalik tetap tertempel. Yang
 * berubah cuma: berapa banyak presensi yang tidak pernah tercatat, dan berapa
 * banyak orang yang ditolak "wajah tidak cocok" pada pagi yang sama.
 *
 * Jalankan: node tools/sabotase-presensi-satu-ketukan.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);

const CAM = 'js/modules/attendance/camera-capture.js';
// SASARANNYA PINDAH: seluruh alur absensi (kamera, wajah, geofence, OTP
// tugas luar, cuti) dipindah dari attendance.page.js ke kartu-presensi.js
// saat kartu Presensi di Beranda berhenti sekadar meringkas dan mulai
// menjalankan aksinya sendiri. attendance.page.js kini hanya layar riwayat
// & pengingat. Audit yang tertinggal di berkas lama tidak gagal — ia hanya
// berhenti menguji apa pun, dan itu persis cara sabotase-0132 jadi basi
// tanpa ketahuan berbulan-bulan.
const PAGE = 'js/modules/attendance/kartu-presensi.js';
const CSS = 'css/styles.css';

const JAM = 'js/core/jam-hero.js';

const asli = new Map();
for (const rel of [CAM, PAGE, CSS, JAM]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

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

const AUDIT = 'tools/audit-presensi-satu-ketukan.cjs';

console.log('\n== SATU KETUKAN ==');

sabotase(
  'tombol konfirmasi kamera kembali bertuliskan "Pakai Foto" pada clock in',
  PAGE,
  "        aksiLabel: 'CLOCK IN'",
  "        aksiLabel: 'Pakai Foto'",
  AUDIT
);

sabotase(
  'clock out kehilangan nama aksinya di tombol konfirmasi',
  PAGE,
  "          aksiLabel: berjalan ? 'KEMBALI KERJA' : 'CLOCK OUT'",
  "          aksiLabel: 'Pakai Foto'",
  AUDIT
);

sabotase(
  'mulai istirahat kembali memakai label bawaan',
  PAGE,
  "            aksiLabel: 'MULAI ISTIRAHAT'",
  "            aksiLabel: undefined",
  AUDIT
);

sabotase(
  'label aksinya diterima lalu dibuang — tombolnya tidak pernah berganti tulisan',
  CAM,
  '    confirmBtn.textContent = aksiLabel;',
  '    confirmBtn.textContent = aksiLabel ? aksiLabel : aksiLabel;\n    confirmBtn.textContent = "Pakai Foto";',
  AUDIT
);

sabotase(
  'tombol foto terpisah dihidupkan lagi — dua ketukan untuk satu niat kembali',
  PAGE,
  '      <div class="att-aksi-row">\n        <button class="primary btn-att-in att-aksi" id="btn-clock-in" disabled>',
  '      <button type="button" id="btn-shoot-in">Ambil Foto Selfie</button>\n      <div class="att-aksi-row">\n        <button class="primary btn-att-in att-aksi" id="btn-clock-in" disabled>',
  AUDIT
);

sabotase(
  'tombol clock in kembali menunggu fotonya — susunan dua ketukan dengan nama lain',
  PAGE,
  '    const ready = mode === \'inside\' || (mode === \'outside\' && storing);\n    clockInBtn.disabled = !ready;',
  '    const ready = mode === \'inside\' || (mode === \'outside\' && storing);\n    clockInBtn.disabled = !(ready && capturedIn);',
  AUDIT
);

console.log('\n== GERBANGNYA TIDAK IKUT LONGGAR ==');

sabotase(
  'kameranya terbuka sebelum lokasinya jelas — penolakan baru datang sesudah orangnya selesai berfoto',
  PAGE,
  "    const ready = mode === 'inside' || (mode === 'outside' && storing);",
  '    const ready = true;',
  AUDIT
);

sabotase(
  'clock in berhenti mencocokkan wajah sesudah kameranya',
  PAGE,
  "      if (!isSameFace(capturedIn.descriptor, myFaceDescriptor)) throw new Error('Wajah tidak cocok dengan yang terdaftar. Presensi ditolak.');",
  '      /* dilewati */',
  AUDIT
);

console.log('\n== SELFIE TIDAK TERCERMIN ==');

sabotase(
  'descriptor diambil dari gambar yang sudah dibalik — seluruh staff ditolak "wajah tidak cocok" tanpa satu pun galat',
  CAM,
  'capturedDescriptor = await getFaceDescriptor(mentah);',
  'capturedDescriptor = await getFaceDescriptor(canvas);',
  AUDIT
);

sabotase(
  'pembalikannya dibuang — foto kembali jadi bayangan cermin',
  CAM,
  '        ctx.scale(-1, 1);',
  '        ctx.scale(1, 1);',
  AUDIT
);

sabotase(
  'watermark ikut terbalik — jam & nama outlet di foto jadi tidak terbaca',
  CAM,
  '        ctx.restore();\n      } else {',
  '      } else {',
  AUDIT
);

sabotase(
  'pratinjau dibiarkan apa adanya — user menoleh ke kiri, bayangannya ke kanan, dan ia baru tahu hasilnya sesudah difoto',
  CAM,
  "    if (CERMIN_KAMERA_DEPAN) video.style.transform = 'scaleX(-1)';",
  '    /* pratinjau dibiarkan */',
  AUDIT
);

sabotase(
  'pratinjau dilepas dari konstantanya — pratinjau & hasilnya bisa menyimpang arah',
  CAM,
  "    if (CERMIN_KAMERA_DEPAN) video.style.transform = 'scaleX(-1)';",
  "    video.style.transform = 'none';",
  AUDIT
);

sabotase(
  'pembalikan pratinjau dipindah ke berkas CSS — tempat ia pernah tertinggal di cache selama dua putaran perbaikan',
  CSS,
  '.camera-modal video,\n.camera-modal canvas {',
  '.camera-modal video { transform: scaleX(-1); }\n.camera-modal video,\n.camera-modal canvas {',
  AUDIT
);

sabotase(
  'kanvas hasilnya ikut dibalik lewat CSS — fotonya kembali ke bayangan cermin dan watermarknya terbaca terbalik',
  CSS,
  '.camera-modal video,\n.camera-modal canvas {',
  '.camera-modal canvas { transform: scaleX(-1); }\n.camera-modal video,\n.camera-modal canvas {',
  AUDIT
);

sabotase(
  'saklar pembalikannya hilang — tidak ada lagi satu tempat untuk membalikkan keputusannya',
  CAM,
  'const CERMIN_KAMERA_DEPAN = true;',
  'const BALIK = true;',
  AUDIT
);

console.log('\n== TOMBOL BERIKON ==');

sabotase(
  'tombol dinyalakan ulang lewat `e.target` — ketukan di atas tulisannya meninggalkan tombol mati',
  PAGE,
  '      tombol.disabled = false;\n    }\n  });\n\n  runDetection();',
  '      e.target.disabled = false;\n    }\n  });\n\n  runDetection();',
  AUDIT
);

sabotase(
  '`e.currentTarget` tidak lagi disimpan di mana pun',
  PAGE,
  /const tombol = e\.currentTarget;/g,
  'const tombol = e.target;',
  AUDIT
);

console.log('\n== JAM DI KEPALA KARTU ==');

sabotase(
  // Sasarannya PINDAH ke core/jam-hero.js: `hidupkanJam` kini dipakai bersama
  // oleh layar modul dan kartu Presensi di Beranda, jadi definisinya satu.
  'jamnya tidak berhenti saat elemennya dibuang — satu shift meninggalkan puluhan interval hidup',
  JAM,
  '    if (!el.isConnected) return clearInterval(id);',
  '    if (false) return;',
  AUDIT
);

console.log('');
if (gagal === 0) console.log('Semua sabotase presensi satu ketukan tertangkap. Auditnya menggigit. ✅');
else console.error(`${gagal} sabotase LOLOS / tidak terpasang.`);
process.exit(gagal === 0 ? 0 : 1);
