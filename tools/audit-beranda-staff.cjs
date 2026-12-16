/**
 * AUDIT: beranda Staff App — header yang luruh, kartu Presensi, dan
 * pengelompokan "Sering dipakai".
 *
 * ============ KENAPA AUDIT UNTUK URUSAN TAMPILAN ============
 *
 * Biasanya tampilan tidak perlu dijaga audit: kalau salah, kelihatan. Yang di
 * bawah ini berbeda — semuanya salah dengan cara yang TETAP TERLIHAT WAJAR di
 * layar pengembang, dan baru terbongkar dari tangkapan layar HP orang lain:
 *
 *   - gradasi yang terlalu pucat terbaca sebagai "tidak ada gradasi", bukan
 *     sebagai gradasi yang lemah;
 *   - teks putih di atas latar yang berubah jadi terang menghilang sama sekali;
 *   - lencana ganda terlihat seperti kartunya gagal digambar;
 *   - tombol melayang yang menimpa bilah bawah membuat satu pintasan tidak bisa
 *     ditekan, tanpa satu pun tanda bahwa ada yang tertutup.
 *
 * Ketiga hal pertama memang benar-benar lolos ke perangkat sebelum audit ini
 * ada.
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
// 1. Gradasi header yang benar-benar terlihat.
// =====================================================================
const relCss = 'css/styles.css';
const isiCss = baca(relCss);
if (isiCss) {
  // SEMUA blok `.staff-main {`, lalu dipilih yang memuat pitanya.
  //
  // Ada lebih dari satu: yang pertama (jauh di atas) hanya mengatur padding dan
  // lebar maksimum. Versi pertama audit ini memakai `match` tunggal, mendarat di
  // blok padding itu, dan melaporkan tiga masalah untuk CSS yang sebenarnya
  // benar. Audit yang menuduh bagian yang salah lebih merepotkan daripada audit
  // yang diam.
  const semuaBlok = isiCss.match(/\n\.staff-main \{[\s\S]*?\n\}/g) || [];
  const blokMain = semuaBlok.filter((b) => b.includes('background-image')).slice(0, 1);
  if (!blokMain.length) {
    salah(`${relCss}: blok \`.staff-main\` dengan pita gradasi tidak ditemukan.`);
  } else {
    const blok = blokMain[0];

    // Perhentian PERTAMA harus warna BU utuh. Versi pertama memakai
    // `color-mix(... 11%, var(--color-bg))` dan di layar sungguhan itu tidak
    // terbaca sebagai gradasi sama sekali — hanya sebagai abu-abu yang sedikit
    // berbeda. Inilah keluhan "header tidak gradasi".
    if (!/linear-gradient\(\s*180deg,\s*var\(--color-primary\) 0%/.test(blok)) {
      salah(
        `${relCss}: pita gradasi \`.staff-main\` tidak lagi mulai dari \`var(--color-primary)\` utuh di 0%. Gradasi yang ` +
          'mulai dari warna pucat tidak terbaca sebagai gradasi — ia terbaca sebagai latar yang sedikit kotor.'
      );
    }

    // Dan harus benar-benar HABIS jadi warna latar. Tanpa perhentian terakhir
    // ini, pitanya berhenti dengan garis tegas di tengah daftar modul.
    if (!/var\(--color-bg\) 100%/.test(blok)) {
      salah(`${relCss}: pita gradasi tidak berakhir di \`var(--color-bg) 100%\` — batasnya akan terlihat sebagai garis.`);
    }

    if (!/background-size: 100% \d+px;/.test(blok)) {
      salah(`${relCss}: tinggi pita gradasi tidak dipatok — ia akan merentang sepanjang halaman.`);
    }
  }

  // Sapaan berdiri di atas pita gelap, jadi teksnya harus putih. Kalau aturan
  // ini hilang, teks `--color-text` (#101828) di atas ungu tua lenyap.
  if (!/\.staff-main \.staff-greeting h1 \{ color: #fff; \}/.test(isiCss)) {
    salah(`${relCss}: sapaan beranda tidak lagi diputihkan — teks gelap di atas pita berwarna tidak terbaca.`);
  }

  // Peringatan "outlet belum dipilih" juga berdiri di pita itu, dan ini pesan
  // yang paling tidak boleh terlewat.
  if (!/\.staff-main \.staff-greeting \.error-text \{/.test(isiCss)) {
    salah(
      `${relCss}: peringatan "outlet belum dipilih" tidak diberi gaya untuk latar gelap. Merah tua di atas ungu tua ` +
        'tidak terbaca — dan isian yang mendarat di outlet yang salah adalah persis yang ingin dicegah pesan itu.'
    );
  }

  /* Kartu Presensi harus PUTIH di atas pita berwarna.

     Versi gelap lebur dengan pitanya sendiri dan membuang warna keadaan
     presensi (`--att-bg`/`--att-fg`) yang dipakai seluruh modul. */
  const blokUtama = isiCss.match(/\n\.att-utama \{[\s\S]*?\n\}/);
  if (!blokUtama) {
    salah(`${relCss}: blok \`.att-utama\` tidak ditemukan — kartu Presensi Beranda kehilangan gayanya.`);
  } else if (!/background: var\(--color-surface\);/.test(blokUtama[0])) {
    salah(
      `${relCss}: kartu Presensi tidak lagi berlatar \`--color-surface\`. Kartu gelap di atas pita yang juga gelap ` +
        'justru lebur, dan teks statusnya kehilangan warna keadaan yang dipakai seluruh modul presensi.'
    );
  }

  /* Kepala kartu di Beranda POLOS — tanpa panel berwarna.

     Di layar modul `.att-hero` adalah panel ungu bergradasi, dan di sana itu
     benar: ia satu-satunya bagian layar yang dibaca dari jarak sejengkal
     sambil berjalan. Di Beranda keadaannya terbalik — kartunya sendiri sudah
     jadi benda paling menonjol di halaman, jadi panel berwarna di dalamnya
     menghasilkan kotak di dalam kotak dan jamnya justru lebih sulit dibaca.

     Kalau penimpaan ini hilang, tidak ada galat: panel ungunya kembali, dan
     hanya terlihat seperti "kok jadi begini lagi". */
  if (!/\.att-utama \.att-hero \{[\s\S]{0,160}background: none;/.test(isiCss)) {
    salah(
      `${relCss}: kepala kartu Presensi di Beranda tidak lagi dipolos-kan (\`.att-utama .att-hero { background: none }\`). ` +
        'Panel ungu milik layar modul akan muncul lagi di dalam kartu putih — dua lapis penekanan bertumpuk.'
    );
  }

  /* Baris aksi KOSONG harus benar-benar hilang, bukan sekadar tanpa isi.
     Saat keadaan presensi belum terbaca, barisnya memang tidak diisi — dan
     margin yang tertinggal terlihat persis seperti tombol yang gagal
     digambar, yaitu kesan yang paling tidak diinginkan di layar ini. */
  if (!/\.att-utama \.att-aksi-row:empty \{ display: none; \}/.test(isiCss)) {
    salah(`${relCss}: baris aksi kosong di kartu Presensi tidak disembunyikan — sisa jaraknya terbaca sebagai tombol hilang.`);
  }
}

// =====================================================================
// 2. Tombol Tutorial melayang tidak boleh menimpa bilah bawah.
// =====================================================================
const relTut = 'js/core/tutorial-button.js';
const isiTut = baca(relTut);
if (isiTut) {
  if (!/@media \(max-width:768px\)\{[\s\S]{0,220}\.tutorial-btn-float\{[\s\S]{0,200}--footer-mobile-h/.test(isiTut)) {
    salah(
      `${relTut}: tombol Tutorial melayang tidak lagi diangkat di atas bilah bawah. Di HP ia duduk persis di pojok ` +
        'kanan bawah, tempat pintasan terakhir berada — hasilnya satu pintasan tertutup sama sekali, tanpa galat dan ' +
        'tanpa tanda apa pun bahwa ada yang tertimpa.'
    );
  }
  // Tingginya dibaca dari variabelnya, bukan diketik ulang. Angka yang disalin
  // akan tertinggal pada hari bilahnya berubah tinggi.
  if (/bottom:\s*(70|74|80)px/.test(isiTut)) {
    salah(`${relTut}: tinggi bilah bawah diketik sebagai angka tetap alih-alih dibaca dari \`--footer-mobile-h\`.`);
  }
}

// =====================================================================
// 3. Pengelompokan "Sering dipakai".
// =====================================================================
const relSering = 'js/core/modul-sering.js';
const isiSering = baca(relSering);
if (isiSering) {
  const kode = bersih(isiSering, relSering, 'bagiModul');

  for (const terlarang of ['document.', 'window.', 'localStorage']) {
    if (kode.includes(terlarang)) {
      salah(`${relSering}: menyentuh \`${terlarang}\` — modul ini harus tetap murni supaya aturannya bisa diuji.`);
    }
  }

  // PENJAGA TERPENTING. Judul "Sering dipakai" adalah klaim; kalau ia muncul
  // sebelum ada cukup bukti, isinya kebetulan — dan pengelompokan yang isinya
  // acak membuat orang berhenti memercayai susunan layar.
  if (!/if \(layak\.length < MIN_SERING\)/.test(kode)) {
    salah(
      `${relSering}: syarat "cukup bukti" hilang. Kelompok "Sering dipakai" akan muncul setelah satu-dua ketukan ` +
        'pertama, berisi modul yang kebetulan dibuka — bukan kebiasaan.'
    );
  }
  if (!/berkelompok: false/.test(kode)) {
    salah(`${relSering}: keadaan "belum dikelompokkan" tidak lagi dilaporkan ke pemanggil.`);
  }

  // Seri dipecah urutan menu asli, supaya kartunya tidak bertukar tempat tiap
  // kali beranda dibuka.
  if (!/a\.urutanAsli - b\.urutanAsli/.test(kode)) {
    salah(`${relSering}: pemecah seri eksplisit hilang — kartu berskor sama akan bertukar tempat antar pembukaan.`);
  }

  // Nilai rusak jadi nol, bukan NaN. NaN tidak melempar galat; ia hanya membuat
  // modulnya tidak pernah lolos ambang, selamanya.
  // Diperiksa DI KEDUA TEMPAT, masing-masing dengan polanya sendiri.
  //
  // Versi pertama hanya mencari "ada `Number.isFinite(` di berkas ini", dan
  // sabotase membuktikan itu tidak berarti apa-apa: mencabut penjaga di `skor`
  // tetap menyisakan satu kemunculan di `catatPemakaian`, jadi auditnya hijau
  // untuk kode yang sudah bocor. Keberadaan sebuah nama bukan bukti bahwa ia
  // dipakai di tempat yang penting.
  if (!/const v = Number\(h\[mod\?\.code\]\);\s*\n\s*return Number\.isFinite\(v\)/.test(kode)) {
    salah(
      `${relSering}: pembacaan hitungan di \`skor\` tidak lagi dijaga Number.isFinite. Nilai rusak merambat jadi NaN — ` +
        'yang tidak melempar galat, hanya membuat modulnya tidak pernah lolos ambang, selamanya.'
    );
  }
  if (!/const lama = Number\(dasar\[code\]\);\s*\n\s*dasar\[code\] = \(Number\.isFinite\(lama\)/.test(kode)) {
    salah(`${relSering}: penambahan hitungan di \`catatPemakaian\` tidak lagi dijaga Number.isFinite.`);
  }
}

const relIngatan = 'js/core/ingatan-modul.js';
const isiIngatan = baca(relIngatan);
if (isiIngatan) {
  const kode = bersih(isiIngatan, relIngatan, 'bacaPemakaian');

  // Per orang. Satu HP di outlet dipakai bergantian beberapa staff; tanpa
  // pemisahan, kebiasaan kasir pagi menyusun beranda staff sore.
  if (!/\$\{PREFIKS\}\$\{userId \|\| 'anon'\}/.test(kode)) {
    salah(
      `${relIngatan}: kunci penyimpanan tidak lagi memuat userId. Satu HP outlet dipakai bergantian, jadi kebiasaan ` +
        'satu orang akan menyusun beranda orang lain.'
    );
  }
  // Array juga bertipe 'object'.
  if (!/!Array\.isArray\(data\)/.test(kode)) {
    salah(`${relIngatan}: bentuk data tersimpan tidak diperiksa terhadap array — hitungannya diam-diam selalu nol.`);
  }
  if ((kode.match(/catch/g) || []).length < 2) {
    salah(
      `${relIngatan}: akses localStorage tidak lagi dibungkus try/catch di kedua arah. Mode penyamaran dan kuota penuh ` +
        'akan membuat beranda gagal tergambar — demi pengelompokan yang sifatnya hanya pelengkap.'
    );
  }
}

const relStaff = 'js/main-staff.js';
const isiStaff = baca(relStaff);
if (isiStaff) {
  const kode = bersih(isiStaff, relStaff, 'renderHome');

  if (!/const \{ sering, lainnya, berkelompok \} = bagiModul\(gridModules, bacaPemakaian\(context\.profile\.id\)\)/.test(kode)) {
    salah(`${relStaff}: beranda tidak lagi membagi modul lewat \`bagiModul\` dengan hitungan milik orang yang login.`);
  }

  // `berkelompok` HARUS dipakai sebagai percabangan. Kalau judulnya digambar
  // tanpa syarat, seluruh gunanya "menahan diri" hilang.
  if (!/berkelompok\s*\n?\s*\?\s*`<h2 class="grid-judul">/.test(kode)) {
    salah(
      `${relStaff}: judul kelompok digambar tanpa memeriksa \`berkelompok\`. Beranda yang belum punya riwayat pemakaian ` +
        'akan tetap menampilkan judul "Sering dipakai" di atas daftar yang urutannya kebetulan.'
    );
  }

  // Dicatat SEBELUM openModule: `openModule` mengganti isi halaman.
  if (!/catatModulDibuka\(context\.profile\.id, card\.dataset\.module\);\s*\n\s*openModule\(/.test(kode)) {
    salah(
      `${relStaff}: pemakaian modul tidak dicatat tepat sebelum \`openModule\`. Dicatat sesudahnya, ia berjalan di layar ` +
        'yang sudah bukan beranda lagi.'
    );
  }
}

// =====================================================================
// 4. Kartu Presensi: satu alur, bukan dua.
// =====================================================================
if (isiStaff) {
  const kode = tanpaKomentar(isiStaff);

  /* BUKAN <button> LAGI. Kartunya memuat beberapa tombol di dalamnya, dan
     `<button>` di dalam `<button>` adalah HTML yang tidak sah — peramban
     "memperbaikinya" dengan membuang sarangnya, sehingga tombolnya terlihat
     ada tapi tidak pernah menerima ketukan. Tidak ada galat, tidak ada
     peringatan; yang terlihat hanya tombol yang tidak berfungsi. */
  if (/<button class="att-mini"/.test(kode)) {
    salah(
      `${relStaff}: kartu Presensi kembali jadi \`<button class="att-mini">\`. Ia sekarang memuat tombol Istirahat, ` +
        'Absen Pulang, dan Riwayat — tombol di dalam tombol tidak sah, dan peramban membuang sarangnya tanpa ' +
        'memberi tahu siapa pun.'
    );
  }
  if (!/<section class="att-utama" id="att-mini"/.test(kode)) {
    salah(`${relStaff}: kartu Presensi Beranda bukan lagi \`<section class="att-utama">\`.`);
  }

  /* SATU PINTU KE MODUL PRESENSI. Tombol-tombol di kartu ini tidak boleh
     memanggil alur presensi sendiri: alur itu memuat kamera, deteksi wajah,
     geolokasi, gerbang area kerja, dan OTP tugas luar. Jalur kedua pasti
     tertinggal pada perubahan aturan berikutnya — tanpa galat, hanya dengan
     satu pintu yang diam-diam lebih longgar daripada pintu utama. */
  if (!/const bukaPresensi = \(aksiAwal\) =>\s*\n?\s*openModule\('attendance', context, modules, moduleCtx, \{ aksiAwal \}\);/.test(kode)) {
    salah(
      `${relStaff}: tombol kartu Presensi tidak lagi lewat satu \`bukaPresensi\` yang meneruskan \`aksiAwal\` ke modulnya. ` +
        'Kalau beranda mulai menjalankan alurnya sendiri, ada dua pintu absensi yang harus dijaga tetap sama selamanya.'
    );
  }

  // Tombol riwayat selalu ada, bahkan saat keadaan tidak terbaca: jalan ke
  // layar presensi tidak boleh pernah tertutup.
  if (!/att-riwayat'\)\?\.addEventListener\('click', \(\) => bukaPresensi\(\)\)/.test(kode)) {
    salah(`${relStaff}: tombol "Riwayat presensi & pengingat" tidak lagi membuka modul presensi.`);
  }

  /* AKSI DIGAMBAR SESUDAH KEADAAN TERBACA. Menggambar "Absen Masuk" lebih dulu
     lalu menukarnya jadi "Absen Pulang" sedetik kemudian adalah cara tercepat
     membuat orang menekan tombol yang salah — dan di layar ini, tombol yang
     salah berarti baris yang salah di rekap bulanan. */
  if (/id="att-utama-aksi">\s*<button/.test(kode)) {
    salah(
      `${relStaff}: baris aksi kartu Presensi sudah berisi tombol saat digambar pertama kali. Ia harus kosong sampai ` +
        'keadaan presensi terbaca, supaya tidak ada tombol yang berubah arti sedetik setelah muncul.'
    );
  }
  if (!/gambarAksi\(keadaan\);/.test(kode)) {
    salah(`${relStaff}: \`gambarAksi\` tidak dipanggil setelah keadaan presensi terbaca — barisnya akan kosong selamanya.`);
  }
  // Dan saat gagal dibaca, barisnya TETAP kosong — bukan ditebak.
  const iCatch = kode.indexOf('.catch(() => {', kode.indexOf('gambarAksi(keadaan);'));
  if (iCatch > 0 && /gambarAksi\(/.test(kode.slice(iCatch, iCatch + 600))) {
    salah(
      `${relStaff}: baris aksi digambar juga saat keadaan presensi GAGAL dibaca. Menebak "Absen Masuk" untuk orang yang ` +
        'sebenarnya sedang bekerja membuatnya menekan tombol yang salah, dan kesalahan itu mendarat di rekap bulanan.'
    );
  }
}

const relAtt = 'js/modules/attendance/attendance.page.js';
const isiAtt = baca(relAtt);
if (isiAtt) {
  const kode = bersih(isiAtt, relAtt, 'jalankanAksiAwal');

  // Aksi awal menekan tombol yang SUNGGUHAN, jadi tidak ada aturan yang bisa
  // dilewati. Dan ia menghormati `disabled`: keadaan bisa berubah antara
  // beranda digambar dan modulnya terbuka.
  if (!/if \(!tombol \|\| tombol\.disabled\) return;/.test(kode)) {
    salah(
      `${relAtt}: \`jalankanAksiAwal\` tidak lagi menghormati tombol yang nonaktif. Keadaan presensi bisa berubah antara ` +
        'beranda digambar dan modul ini terbuka, dan menekan paksa tombol nonaktif melewati syarat yang menonaktifkannya.'
    );
  }
  if (!/tombol\.click\(\);/.test(kode)) {
    salah(`${relAtt}: aksi awal tidak lagi menekan tombol aslinya — itu berarti ada alur kedua di suatu tempat.`);
  }

  /* Penjaga sekali-jalan. `syncButtons()` dipanggil setiap kali lokasi atau
     status tugas luar berubah; tanpa penjaga ini kamera selfie akan terbuka
     lagi setiap kali sinyal GPS bergeser sedikit. */
  if (!/if \(ready && ctx\.aksiAwal === 'masuk' && !aksiAwalDipakai\)/.test(kode)) {
    salah(
      `${relAtt}: penjaga sekali-jalan untuk aksi awal "masuk" hilang. \`syncButtons()\` berjalan setiap kali sinyal GPS ` +
        'bergeser, jadi kamera selfie akan terbuka berulang kali tanpa diminta.'
    );
  }
}

console.log(gagal ? `\n❌ audit-beranda-staff: ${gagal} masalah` : '\n✅ audit-beranda-staff: bersih');
process.exit(gagal ? 1 : 0);
