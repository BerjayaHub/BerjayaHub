/**
 * AUDIT: draft order outlet yang sudah ada harus TERLIHAT.
 *
 * ============ APA YANG SEBENARNYA KURANG ============
 *
 *   "jadi staff b tidak membuat draft order baru sekaligus nomor order baru
 *    bila masih ada draft order yang belum dikirim"
 *
 * Jaminannya sudah ada sejak 0111 dan tidak perlu dibangun ulang:
 *
 *     create unique index stock_orders_satu_draft
 *       on stock_orders(from_outlet_id, to_outlet_id) where status = 'draft';
 *
 * plus `buat_atau_ambil_draft_order` yang mengembalikan draft yang ada. Dua
 * nomor draft sekaligus memang tidak mungkin.
 *
 * Yang tidak ada adalah TANDANYA di layar. Staff B menekan tombol
 * "Buka / Buat Draft Order" — kalimat yang tidak memberi tahu mana yang akan
 * terjadi — lalu mendapat draft milik staff A yang sudah berisi setengah
 * pesanan, tanpa satu pun kalimat yang mengatakan itu bukan daftar kosong
 * miliknya sendiri.
 *
 * Jaminan yang bekerja diam-diam tetap terasa seperti tidak ada.
 *
 * Yang dijaga:
 *   1. Jaminan 0111 masih utuh — kalau ia hilang, seluruh fitur ini jadi
 *      hiasan di atas lubang.
 *   2. Layar membaca keadaannya dan menampilkan peringatannya DI ATAS tombol.
 *   3. Label tombolnya mengikuti keadaan, bukan "Buka / Buat" selamanya.
 *   4. Keadaan draft-ganda (yang seharusnya mustahil) tidak disembunyikan.
 */
const fs = require('fs');
const path = require('path');
const { tanpaKomentar } = require('./lib/tanpa-komentar.cjs');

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

// ---------------------------------------------------------------
// 1. Jaminan 0111 masih utuh.
//
// Diperiksa walau bukan berkas yang diubah: seluruh fitur ini bersandar
// padanya. Kalau indeks uniknya suatu saat hilang — migration yang gagal
// separuh, atau seseorang yang menganggapnya penghalang — peringatan di layar
// jadi hiasan di atas lubang yang sudah terbuka.
// ---------------------------------------------------------------
// YANG DIPERIKSA ADALAH JAMINAN YANG BERLAKU HARI INI, BUKAN BERKAS 0111.
//
// Memeriksa isi 0111 saja adalah cara audit ini berbohong: 0197 MENGGANTI
// indeks itu (`drop index stock_orders_satu_draft`, lalu membuatnya ulang
// dengan `jenis` ikut di dalamnya), sementara berkas 0111 di disk tidak
// berubah sehuruf pun. Audit yang membaca berkas lama akan tetap hijau walau
// jaminannya sudah dibongkar seluruhnya.
//
// Jadi: indeksnya dicari di SELURUH migration, dan yang dinilai adalah
// migration BERNOMOR TERTINGGI yang menyentuhnya.
{
  const dirMig = path.join(AKAR, 'supabase/migrations');
  const berkas = fs.existsSync(dirMig) ? fs.readdirSync(dirMig).filter((f) => f.endsWith('.sql')).sort() : [];
  const penyentuh = berkas.filter((f) =>
    /stock_orders_satu_draft/.test(fs.readFileSync(path.join(dirMig, f), 'utf8'))
  );
  if (!penyentuh.length) {
    salah('Indeks unik "satu draft per outlet-tujuan" tidak ada di satu pun migration — dua nomor draft sekaligus jadi mungkin.');
  } else {
    const terakhir = penyentuh[penyentuh.length - 1];
    const isi = fs.readFileSync(path.join(dirMig, terakhir), 'utf8');
    // Bentuknya boleh berubah (0197 menambahkan `jenis`), tapi tiga hal harus
    // tetap ada: unik, parsial pada status 'draft', dan mengikat pasangan
    // outlet-tujuan.
    const pembuat = isi.match(/create unique index[\s\S]{0,400}?;/g) ?? [];
    const cocok = pembuat.find(
      (blok) =>
        /stock_orders_satu_draft/.test(blok) &&
        /from_outlet_id/.test(blok) &&
        /to_outlet_id/.test(blok) &&
        /where status\s*=\s*'draft'/.test(blok)
    );
    if (!cocok) {
      salah(
        `${terakhir}: indeks unik "satu draft per outlet-tujuan" hilang atau kehilangan salah satu syaratnya ` +
          '(unik / parsial status draft / pasangan outlet-tujuan). Itu satu-satunya yang benar-benar menahan dua ' +
          'nomor draft sekaligus — peringatan di layar hanya menjelaskannya.'
      );
    }
  }
}

const mig = baca('supabase/migrations/0111_draft_order_ck.sql');
if (mig) {
  if (!/select id into v_id from stock_orders\s+where from_outlet_id = p_from and to_outlet_id = p_to and status = 'draft';/.test(mig)) {
    salah('0111 `buat_atau_ambil_draft_order`: tidak lagi mencari draft yang sudah ada — menekan tombolnya akan membuat nomor baru.');
  }
}

// Fungsinya sendiri DITULIS ULANG di 0197 (parameter `p_jenis`), jadi versi
// yang benar-benar hidup diperiksa di sana.
{
  const m197 = baca('supabase/migrations/0197_order_sayur_jalur_supplier.sql');
  if (m197 && !/and jenis = v_jenis/.test(m197)) {
    salah('0197 `buat_atau_ambil_draft_order`: pencarian draft tidak lagi menyaring `jenis` — tombol sayur bisa memulangkan draft reguler, atau sebaliknya.');
  }
}

// ---------------------------------------------------------------
// Modul murni
// ---------------------------------------------------------------
const murni = baca('js/modules/dispatch/draft-outlet.js');
if (murni) {
  const kode = tanpaKomentar(murni);
  for (const fn of ['draftBerjalan', 'orderMenunggu', 'draftGanda', 'keadaanOrderKeCk', 'labelTombolDraft', 'pesanKeadaan']) {
    if (!new RegExp(`export function ${fn}\\(`).test(kode)) salah(`draft-outlet.js: \`${fn}\` tidak diekspor.`);
  }

  // Draft menang atas order menunggu: draft bisa langsung ditambahi, order
  // yang sudah dikirim tidak. Terbalik = staff diarahkan ke dokumen terkunci.
  const iGanda = kode.indexOf("if (ganda.length === 1)");
  const iMenunggu = kode.indexOf("if (menunggu.length)");
  if (iGanda < 0 || iMenunggu < 0 || iGanda > iMenunggu) {
    salah('draft-outlet.js: order menunggu diperiksa sebelum draft — staff akan diarahkan ke dokumen yang sudah terkunci.');
  }

  // Keadaan yang "mustahil" tidak boleh disembunyikan.
  if (!/'ada-draft-ganda'/.test(kode)) {
    salah(
      'draft-outlet.js: draft ganda tidak dikenali sendiri. Kalau indeks 0111 suatu saat hilang, layar akan diam-diam memilih salah satu — ' +
        'dan dua nomor yang keduanya "benar" menurut layar adalah dobel order yang paling sulit dilacak.'
    );
  }
}

// ---------------------------------------------------------------
// Layar
// ---------------------------------------------------------------
const hal = baca('js/modules/dispatch/dispatch.page.js');
if (hal) {
  const kode = tanpaKomentar(hal);

  // Sejak 0197 keadaannya dihitung PER JENIS (`saringJenis`), karena satu
  // outlet bisa punya dua dokumen berjalan sekaligus. Yang diperiksa tetap
  // hal yang sama: keadaannya dibaca, bukan ditebak dari daftar mentah.
  if (!/keadaanOrderKeCk\(saringJenis\(myOrders, 'reguler'\)\)/.test(kode)) {
    salah('dispatch.page.js: keadaan draft reguler tidak dibaca per jenis. Draft SAYUR yang terbuka akan terbaca sebagai draft reguler, dan tombolnya membuka dokumen yang salah.');
  }
  if (!/labelTombolDraft\(keadaanOrder\)/.test(kode)) {
    salah(
      'dispatch.page.js: label tombolnya tetap. "Buka / Buat Draft Order" adalah dua kemungkinan dalam satu kalimat, ' +
        'dan yang membacanya tidak tahu mana yang akan terjadi.'
    );
  }
  if (/Buka \/ Buat Draft Order/.test(kode)) {
    salah('dispatch.page.js: label lama "Buka / Buat Draft Order" masih ada.');
  }
  if (!/pesanKeadaan\(keadaanOrder/.test(kode)) {
    salah('dispatch.page.js: peringatannya tidak pernah dibentuk.');
  }
  // Draft-ganda DAN keadaan terkunci (0199) sama-sama memakai gaya yang lebih
  // keras: keduanya bukan "sudah ada draft, silakan tambahkan" melainkan
  // "berhenti dulu".
  if (!/keadaanOrder\.mode === 'ada-draft-ganda' \|\| keadaanOrder\.terkunci \? 'draft-ganda' : 'draft-ada'/.test(kode)) {
    salah('dispatch.page.js: peringatannya tidak digambar, atau keadaan draft-ganda/terkunci tidak dibedakan tampilannya.');
  }

  // PERINGATAN DI ATAS TOMBOL. Di bawahnya, ia dibaca sesudah keputusannya
  // diambil — dan keputusan itulah yang hendak dicegah.
  const iPesan = kode.indexOf("keadaanOrder.mode === 'ada-draft-ganda' || keadaanOrder.terkunci");
  const iTombol = kode.indexOf('id="ord-buka-draft"');
  if (iPesan < 0 || iTombol < 0 || iPesan > iTombol) {
    salah('dispatch.page.js: peringatan draft tidak berada DI ATAS tombolnya — dibaca sesudah tombolnya ditekan tidak menolong siapa pun.');
  }

  // Isi draftnya disebut jumlahnya, dan hanya diambil kalau draftnya ada.
  if (!/keadaanOrder\.draft \? await getOrderItems\(keadaanOrder\.draft\.id\)/.test(kode)) {
    salah('dispatch.page.js: jumlah bahan di draft tidak diambil — "sudah ada draft" tanpa isinya tidak memberi tahu apakah perlu dibuka.');
  }

  // Baris draft di tabel riwayat ikut ditandai.
  if (!/ord-draft-aktif/.test(kode)) {
    salah('dispatch.page.js: baris draft di tabel "Order Saya" tidak ditandai — ia satu-satunya baris yang masih bisa ditambahi.');
  }

  // ---------------------------------------------------------------
  // TUJUAN TERKUNCI SELAMA DRAFT MASIH BERJALAN.
  //
  // Ini lubang yang tersisa sesudah peringatan dipasang, dan bentuknya halus:
  // indeks unik 0111 berlaku per PASANGAN (from_outlet_id, to_outlet_id). Untuk
  // outlet tanpa `served_by_outlet_id` di BU yang punya dua Central Kitchen,
  // memilih CK yang BERBEDA dari dropdown menghasilkan draft kedua yang SAH
  // menurut database. Dua nomor order sekaligus, tanpa satu pun error.
  //
  // Peringatan di atas tombol tidak menutupnya — ia menjelaskan, tidak
  // menghalangi. Yang menutupnya: dropdownnya hilang, dan tujuannya diambil
  // dari draft yang sedang berjalan.
  // ---------------------------------------------------------------
  if (!/keadaanOrder\.draft\?\.to_outlet_id \?\?/.test(kode)) {
    salah(
      'dispatch.page.js: tujuan order tidak dikunci ke draft yang sedang berjalan. ' +
        'Indeks 0111 unik per pasangan outlet-CK, jadi memilih CK lain akan membuat NOMOR ORDER KEDUA yang sah — ' +
        'persis dobel order yang hendak dicegah.'
    );
  }
  // Urutannya penting: draft harus dibaca SEBELUM `servedCk`. Kalau setelan
  // outlet diubah ke CK lain sementara draft lama masih hidup, menuruti setelan
  // membuat nomor kedua.
  //
  // Diperiksa sebagai SATU UNGKAPAN, bukan dengan membandingkan dua
  // `indexOf`. Sejak 0197 ada DUA tombol draft di layar ini — reguler dan
  // sayur — jadi `servedCk ? servedCk.id` muncul dua kali, dan kemunculan
  // pertamanya bisa milik tombol yang lain. Perbandingan posisi akan berbunyi
  // merah untuk kode yang justru benar, dan audit yang berbohong adalah audit
  // yang akan dimatikan orang.
  if (!/keadaanOrder\.draft\?\.to_outlet_id \?\? \(servedCk/.test(kode)) {
    salah('dispatch.page.js: setelan outlet dibaca sebelum draft yang berjalan — draft yang hidup adalah fakta, setelan cuma niat.');
  }
  // ---------------------------------------------------------------
  // MENEKAN TOMBOLNYA HARUS BENAR-BENAR MEMBAWA ORANGNYA KE DRAFT.
  //
  // Laporan lapangan: "bila di tap dia tidak beralih ke draft", "tidak bisa
  // isi bahan untuk order". Panelnya sebenarnya terbuka — di bawah tabel, di
  // luar layar — lalu `sekaliJalan` MENARIK LAYAR KEMBALI ke posisi semula
  // (`pulihkanGulir`, dua frame sesudah handlernya selesai). Perilaku itu benar
  // untuk hampir semua tombol dan salah persis untuk tombol ini.
  //
  // Fitur yang "sudah jadi" tapi tidak bisa dicapai sama saja dengan tidak ada.
  // ---------------------------------------------------------------
  // ============ KEDUA TOMBOLNYA, BUKAN HANYA YANG PERTAMA ============
  //
  // Sejak 0197 ada DUA tombol pembuka draft di tab ini: `#ord-buka-draft`
  // (reguler) dan `#sy-buka-draft` (sayur). Keduanya menanggung risiko yang
  // sama persis — panel editnya lahir di bawah tabel, dan `sekaliJalan`
  // menarik layar kembali — jadi memeriksa satu saja berarti yang satu lagi
  // bisa dirusak tanpa suara. Sabotase membuktikannya: dua sabotase lolos
  // begitu tombol kedua ditambahkan, karena pola yang dirusaknya kebetulan
  // mengenai tombol yang tidak diperiksa.
  // Potongan per-tombol TIDAK BISA DIPAKAI DI SINI, dan itu sudah dicoba.
  //
  // Kedua penangannya bersarang di satu fungsi yang sama dan tidak punya
  // penanda akhir yang jelas, jadi "dari id tombol sampai penanda berikutnya"
  // membuat blok yang satu MEMUAT yang lain — dan `jagaGulir: false` milik
  // tombol kedua meluluskan tombol pertama yang sudah dirusak. Sabotase
  // membuktikannya.
  //
  // Jadi yang dihitung JUMLAHNYA: setiap tombol pembuka draft wajib punya satu
  // `jagaGulir: false` miliknya sendiri.
  const idTombol = ['#ord-buka-draft', '#sy-buka-draft'].filter((id) => kode.includes(id));
  if (!idTombol.length) {
    salah('dispatch.page.js: tidak satu pun tombol pembuka draft (`#ord-buka-draft` / `#sy-buka-draft`) ditemukan.');
  } else {
    const jumlahJaga = (kode.match(/jagaGulir:\s*false/g) ?? []).length;
    if (jumlahJaga < idTombol.length) {
      salah(
        `dispatch.page.js: ${idTombol.length} tombol pembuka draft (${idTombol.join(', ')}) tapi hanya ` +
          `${jumlahJaga} yang memakai \`jagaGulir: false\`. Yang memakai pemulihan gulir bawaan \`sekaliJalan\` ` +
          'membuka panelnya di bawah tabel lalu menarik layar kembali ke posisi semula — yang terlihat: ' +
          'tombolnya ditekan dan tidak terjadi apa-apa.'
      );
    }
  }
  // Bentuk lamanya `…?.click()` menelan kegagalannya: draft sudah dibuat di
  // server, barisnya tidak ketemu, dan layar diam sepenuhnya. Dicari di
  // SELURUH layar — ini pola yang DILARANG, jadi satu kemunculan di mana pun
  // sudah cukup untuk merah.
  if (/\.btn-edit-order\[data-id="\$\{id\}"\]`\)\?\.click\(\)/.test(kode)) {
    salah(
      'dispatch.page.js: pembukaan panel draft memakai `?.click()` yang menelan kegagalannya. ' +
        'Kalau barisnya tidak ketemu, tidak ada klik dan tidak ada pesan — dan draftnya sudah terlanjur dibuat di server.'
    );
  }

  // Panel editnya harus menjemput layarnya. Ia berada di paling bawah tab,
  // sesudah kartu penjelasan, peringatan, tombol, dan seluruh tabel.
  if (!/editBox\.scrollIntoView\(/.test(kode)) {
    salah(
      'dispatch.page.js: panel "Ubah Order" tidak menggulirkan layar ke dirinya sendiri. ' +
        'Ia lahir di luar layar di HP, dan menekan "Tambah / Edit" jadi terlihat seperti tidak melakukan apa-apa.'
    );
  }

  // Dropdownnya sendiri harus berada DI BALIK pemeriksaan draft.
  //
  // Diperiksa lewat jarak, bukan lewat pola tunggal: yang menentukan bukan
  // adanya kata `keadaanOrder.draft` di suatu tempat di berkas, melainkan
  // adanya ia ANTARA cabang `servedCk` dan `<select id="ord-to">`. Kalau
  // pemeriksaannya pindah ke tempat lain, dropdownnya kembali tampil.
  const iSelect = kode.indexOf('id="ord-to"');
  if (iSelect < 0) {
    salah('dispatch.page.js: pemilih CK tujuan (`#ord-to`) hilang — outlet tanpa setelan CK tidak punya cara memesan sama sekali.');
  } else {
    const iServedRender = kode.lastIndexOf('servedCk', iSelect);
    const antara = iServedRender >= 0 ? kode.slice(iServedRender, iSelect) : '';
    // Dicari sebagai PENJAGA ternary (`: keadaanOrder.draft ?`), bukan sekadar
    // kata `keadaanOrder.draft` di mana saja dalam potongan itu. Cabang yang
    // terkunci menyebut nama CK-nya lewat `keadaanOrder.draft.to_outlet?.name`,
    // jadi pemeriksaan "ada kata itu" akan tetap hijau walau penjaganya sudah
    // diganti `false`. Sabotase pertama pada aturan ini lolos persis begitu.
    if (!/:\s*keadaanOrder\.draft\s*\?/.test(antara)) {
      salah(
        'dispatch.page.js: dropdown `#ord-to` tidak disembunyikan saat draft sedang berjalan. ' +
          'Selama ia tampil, staff berikutnya bisa memilih CK lain dan membuat nomor order kedua.'
      );
    }
  }
}

// Tujuannya tidak bisa dikunci kalau id-nya tidak pernah diambil.
const svc = baca('js/modules/dispatch/dispatch.service.js');
if (svc) {
  const kode = tanpaKomentar(svc);
  const blok = kode.slice(kode.indexOf('export async function listMyOrders'));
  if (!/to_outlet_id,/.test(blok.slice(0, 1200))) {
    salah(
      'dispatch.service.js `listMyOrders`: `to_outlet_id` tidak ikut diambil. ' +
        'Tanpa id mentahnya layar cuma punya nama CK, dan tujuan draft tidak bisa dikunci — ' +
        'satu-satunya jalan tersisa adalah membiarkan staff memilih CK lagi.'
    );
  }
}

const css = baca('css/styles.css');
if (css) {
  for (const kelas of ['.draft-ada', '.draft-ganda', '.ord-draft-aktif']) {
    if (!new RegExp(`\\${kelas}\\s*\\{`).test(css)) {
      salah(`css/styles.css: kelas \`${kelas}\` tidak ada — peringatannya digambar tapi tidak terlihat berbeda dari teks biasa.`);
    }
  }
}

if (gagal === 0) {
  console.log('Draft order outlet: jaminan 0111 utuh, keadaannya dibaca, dan peringatannya berdiri di atas tombolnya. ✅');
}
process.exit(gagal === 0 ? 0 : 1);
