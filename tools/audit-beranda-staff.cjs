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

  /* Kartu Presensi di Beranda memakai `.att-card` — kelas yang sama dengan
     layar modul dulu — karena isinya memang digambar komponen yang sama
     (`kartu-presensi.js`). Yang diperiksa di sini bahwa ia DIBEDAKAN di
     Beranda: itu satu-satunya bagian layar yang dipakai setiap orang dua kali
     sehari, jadi ia tidak boleh terlihat seperti kartu modul biasa. */
  if (!/#att-kartu \.att-card \{/.test(isiCss)) {
    salah(`${relCss}: blok \`#att-kartu .att-card\` tidak ditemukan — kartu Presensi Beranda kehilangan penonjolannya.`);
  }

  /* PANEL JAM DIPOLOS-KAN DI BERANDA.

     Di layar modul `.att-hero` adalah panel ungu bergradasi, dan di sana itu
     benar: ia satu-satunya bagian layar yang dibaca dari jarak sejengkal
     sambil berjalan. Di Beranda kartunya sendiri sudah menonjol, jadi panel
     berwarna di dalamnya menghasilkan kotak di dalam kotak dan jamnya justru
     lebih sulit dibaca.

     Kalau penimpaan ini hilang, tidak ada galat: panel ungunya kembali, dan
     hanya terlihat seperti "kok jadi begini lagi". */
  if (!/#att-kartu \.att-hero \{[\s\S]{0,160}background: none;/.test(isiCss)) {
    salah(
      `${relCss}: kepala kartu Presensi di Beranda tidak lagi dipolos-kan (\`#att-kartu .att-hero { background: none }\`). ` +
        'Panel ungu milik layar modul akan muncul lagi di dalam kartu putih — dua lapis penekanan bertumpuk.'
    );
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
// 4. Kartu Presensi: aksinya di tempat, bukan lewat pindah halaman.
// =====================================================================
if (isiStaff) {
  const kode = tanpaKomentar(isiStaff);

  /* Beranda MENEMPELKAN komponennya, tidak membuka halaman lain.
     Sebelum ini kartunya hanya meringkas keadaan, dan tombolnya memanggil
     `openModule('attendance', …)` lalu menekan tombol di layar itu. Jarinya
     menyentuh sekali, tapi layarnya berpindah dulu dan kameranya baru muncul —
     di rekaman layar itu terlihat persis seperti dua kali ketukan. */
  if (!/renderKartuPresensi\(hostKartu, moduleCtx\)/.test(kode)) {
    salah(
      `${relStaff}: Beranda tidak lagi menempelkan \`renderKartuPresensi\`. Kalau ia kembali meringkas keadaan lalu ` +
        'membuka modul presensi untuk aksinya, satu ketukan akan terasa seperti dua lagi.'
    );
  }
  /* Modul presensi boleh dibuka TEPAT SEKALI, dan hanya oleh tombol riwayat.

     Versi pertama pemeriksaan ini melarang `openModule('attendance')` sama
     sekali — terlalu luas, dan ia langsung menyalahkan tombol riwayat yang
     justru wajib ada. Yang sebenarnya dijaga bukan "jangan pernah membuka
     modulnya", melainkan "jangan membukanya untuk melakukan ABSEN": itulah
     yang dulu membuat satu ketukan terasa seperti dua.

     Jadi yang dihitung kemunculannya. Satu = tombol riwayat. Lebih dari satu
     berarti ada tombol lain yang berpindah halaman dulu sebelum bertindak. */
  const bukaPresensi = (kode.match(/openModule\('attendance'/g) || []).length;
  if (bukaPresensi > 1) {
    salah(
      `${relStaff}: modul presensi dibuka dari ${bukaPresensi} tempat di Beranda. Hanya tombol riwayat yang boleh; ` +
        'tombol absen harus bertindak di tempat, bukan berpindah halaman dulu.'
    );
  }
  if (/openModule\('attendance', context, modules, moduleCtx, \{/.test(kode)) {
    salah(
      `${relStaff}: modul presensi dibuka dengan opsi tambahan (mis. \`aksiAwal\`). Itu pola lama — aksi dititipkan ke ` +
        'layar lain untuk dijalankan di sana, yang di rekaman layar terlihat persis seperti dua kali ketukan.'
    );
  }

  /* Kegagalannya DIKATAKAN. Dibiarkan lolos, yang tertinggal hanya kotak
     kosong di tempat kartu absensi seharusnya — dan orang yang melihatnya
     akan menyimpulkan bahwa hari ini ia tidak perlu absen. */
  if (!/renderKartuPresensi\(hostKartu, moduleCtx\)\.catch\(/.test(kode)) {
    salah(
      `${relStaff}: kegagalan kartu Presensi tidak ditangkap. Beranda akan menampilkan ruang kosong di tempat kartu ` +
        'absensi, yang terbaca sebagai "hari ini tidak perlu absen".'
    );
  }

  /* SATU-SATUNYA JALAN KE LAYAR RIWAYAT & PENGINGAT.

     Presensi disaring keluar dari grid modul karena kartunya sudah ada di
     atas. Tanpa tombol ini, layar riwayat jadi modul MATI: ia tergambar
     dengan benar, tidak melempar galat apa pun, dan tidak bisa dibuka siapa
     pun. Tidak ada tes yang merah, tidak ada baris di konsol — satu-satunya
     cara mengetahuinya adalah ada yang mencarinya lalu tidak menemukannya.

     Ini sudah pernah terjadi: tombolnya ikut terhapus saat kartu ringkasan
     diganti komponen penuh, dan audit ini kehilangan pemeriksaannya pada
     penulisan ulang yang sama — jadi dua jaring pengamannya bolong bersamaan.
     Pemeriksaan ini yang menggantikannya. */
  if (!/id="att-riwayat"/.test(kode)) {
    salah(
      `${relStaff}: tombol "Riwayat presensi & pengingat" hilang dari Beranda. Modul Presensi disaring keluar dari grid ` +
        '(lihat `gridModules`), jadi tanpa tombol ini layar riwayat & pengingat tidak bisa dibuka dari mana pun.'
    );
  }
  if (!/att-riwayat'\)\s*\n?\s*\?\.addEventListener\('click', \(\) => openModule\('attendance'/.test(kode)) {
    salah(`${relStaff}: tombol "Riwayat presensi & pengingat" ada tetapi tidak dipasangi penangan klik — tombol mati.`);
  }

  /* Dan tombolnya harus DI LUAR `#att-kartu`: isi elemen itu digambar ulang
     sepenuhnya oleh `renderKartuPresensi` setiap selesai satu aksi, jadi apa
     pun di dalamnya hilang pada clock in pertama. */
  if (/<section id="att-kartu"[^>]*>[\s\S]{0,400}id="att-riwayat"/.test(kode)) {
    salah(
      `${relStaff}: tombol riwayat berada DI DALAM \`#att-kartu\`. Isi elemen itu digambar ulang setiap selesai satu ` +
        'aksi presensi, jadi tombolnya akan lenyap setelah clock in pertama.'
    );
  }

  /* Sapaan besar sudah dilebur ke topbar. Kalau blok itu kembali, nama
     orangnya muncul dua kali di satu layar dan kartu absensi harian kembali
     terdorong ke bawah lipatan layar HP. */
  if (/<div class="staff-greeting">/.test(kode)) {
    salah(
      `${relStaff}: blok sapaan besar kembali di Beranda. Nama orangnya sudah tertulis di topbar — mengulanginya ` +
        'memakan ~90px tepat sebelum kartu Presensi, yang berarti kartu itu setengah tertutup lipatan layar.'
    );
  }
}

const relKartu = 'js/modules/attendance/kartu-presensi.js';
const isiKartu = baca(relKartu);
if (isiKartu) {
  const kode = bersih(isiKartu, relKartu, 'renderKartuPresensi');

  /* SATU PINTU ABSENSI. Komponen ini memuat kamera, pencocokan wajah,
     geolokasi, gerbang area kerja, dan OTP tugas luar. Kalau salinannya
     muncul di tempat lain, ada dua pintu yang harus dijaga tetap sama
     selamanya — dan yang kedua pasti tertinggal pada perubahan aturan
     berikutnya, tanpa galat. */
  if (!/export async function renderKartuPresensi/.test(kode)) {
    salah(`${relKartu}: \`renderKartuPresensi\` tidak lagi diekspor — Beranda kehilangan satu-satunya pintu absensinya.`);
  }

  // Kartu ini ditempel di Beranda, yang sudah punya sapaannya sendiri.
  if (/<h1>Presensi<\/h1>/.test(kode)) {
    salah(
      `${relKartu}: judul <h1>Presensi</h1> kembali di dalam kartu. Di tengah Beranda ia terbaca sebagai halaman baru ` +
        'yang entah bagaimana muncul di dalam halaman lama.'
    );
  }
}

// =====================================================================
// 5. Layar Presensi: riwayat & pengingat, tanpa tombol absen.
// =====================================================================
const relRiwayat = 'js/modules/attendance/attendance.page.js';
const isiRiwayat = baca(relRiwayat);
if (isiRiwayat) {
  const kode = bersih(isiRiwayat, relRiwayat, 'renderAttendancePage');

  /* TIDAK ADA TOMBOL ABSEN DI SINI. Kalau satu saja kembali, ada dua tempat
     untuk melakukan hal yang sama — dan yang satu memakai alur lengkap
     sementara yang lain hampir pasti versi sederhananya. */
  for (const jejak of ['openCameraCapture', 'clockIn(', 'clockOut(', 'mulaiIstirahat', 'btn-clock-in', 'btn-clock-out']) {
    if (kode.includes(jejak)) {
      salah(
        `${relRiwayat}: jejak alur absensi (\`${jejak}\`) muncul lagi di layar riwayat. Absensi hanya boleh terjadi di ` +
          'kartu Beranda; dua pintu berarti dua aturan yang harus dijaga sama selamanya.'
      );
    }
  }

  // Panel jam besar juga tidak di sini.
  if (/heroHtml\(/.test(kode)) {
    salah(`${relRiwayat}: panel jam besar kembali di layar riwayat — ia sudah ada di Beranda, dan di sini hanya memakan ruang.`);
  }

  // Filter rentang tanggal wajib ada, dan wajib divalidasi sebelum dikirim.
  if (!/validasiRentang\(elDari\.value, elSampai\.value\)/.test(kode)) {
    salah(`${relRiwayat}: rentang tanggal tidak divalidasi sebelum dikirim ke database.`);
  }
  if (!/getMyAttendanceRange\(elDari\.value, elSampai\.value\)/.test(kode)) {
    salah(`${relRiwayat}: riwayat tidak lagi diambil per rentang tanggal.`);
  }

  /* PENANDA PERMINTAAN TERAKHIR. Mengubah rentang dua kali berturut-turut
     menghasilkan dua permintaan, dan yang lebih lambat bisa tiba belakangan —
     menimpa hasil yang benar dengan hasil rentang yang sudah ditinggalkan.
     Tabelnya tetap terlihat wajar; isinya saja milik pertanyaan yang lain. */
  // Diperiksa TEPAT SESUDAH `await`-nya, bukan sekadar "ada di berkas ini".
  // Penjaga yang sama muncul dua kali (jalur sukses dan jalur galat), jadi
  // mencari keberadaannya saja tetap hijau setelah salah satunya dicabut —
  // sabotase membuktikannya. Yang menentukan adalah yang di jalur sukses:
  // itulah yang menimpa tabel dengan hasil rentang yang sudah ditinggalkan.
  if (!/const baris = await getMyAttendanceRange\([^)]*\);\s*\n\s*if \(saya !== permintaanKe\) return;/.test(kode)) {
    salah(
      `${relRiwayat}: hasil permintaan lama tidak lagi dibuang. Mengubah rentang dua kali cepat bisa menampilkan hasil ` +
        'rentang yang sudah ditinggalkan, di bawah label rentang yang baru.'
    );
  }

  // Mengetik tanggal sendiri harus melepas sorotan pintasan.
  if (!/classList\.remove\('aktif'\)/.test(kode)) {
    salah(
      `${relRiwayat}: pintasan rentang tetap tersorot setelah tanggalnya diketik sendiri — label yang salah pada data ` +
        'yang benar, yang lebih menyesatkan daripada tidak ada label.'
    );
  }
}

const relRentang = 'js/modules/attendance/rentang-riwayat.js';
const isiRentang = baca(relRentang);
if (isiRentang) {
  const kode = bersih(isiRentang, relRentang, 'validasiRentang');
  for (const terlarang of ['document.', 'window.', 'supabase']) {
    if (kode.includes(terlarang)) {
      salah(`${relRentang}: menyentuh \`${terlarang}\` — modul ini harus tetap murni supaya aturannya bisa diuji.`);
    }
  }
  /* Sesi tanpa clock out tidak punya durasi. Menghitungnya sebagai nol membuat
     total jamnya terlihat benar sambil diam-diam kekurangan satu shift. */
  if (!/belumTutup \+= 1;\s*\n\s*continue;/.test(kode)) {
    salah(
      `${relRentang}: sesi tanpa clock out tidak lagi dikecualikan dari total jam. Ia akan dihitung nol, dan totalnya ` +
        'terlihat benar sambil kekurangan satu shift.'
    );
  }
}

console.log(gagal ? `\n❌ audit-beranda-staff: ${gagal} masalah` : '\n✅ audit-beranda-staff: bersih');
process.exit(gagal ? 1 : 0);
