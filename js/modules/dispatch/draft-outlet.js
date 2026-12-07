/**
 * Keadaan "Order ke CK" di mata staff outlet yang baru membuka layarnya.
 *
 * ============ APA YANG SEBENARNYA KURANG ============
 *
 *   "apabila di tanggal sekian sudah terbentuk draft order di sisi outlet ke ck
 *    dan belum dikirim ke ck status order nya, maka akan muncul draft order
 *    yang sudah dibuat itu, jadi staff b tidak membuat draft order baru
 *    sekaligus nomor order baru"
 *
 * Dua nomor draft SEKALIGUS sebenarnya sudah tidak mungkin sejak 0111:
 *
 *     create unique index stock_orders_satu_draft
 *       on stock_orders(from_outlet_id, to_outlet_id) where status = 'draft';
 *
 * dan `buat_atau_ambil_draft_order` mengembalikan draft yang sudah ada alih-alih
 * membuat yang baru. Jadi jaminannya ada di tempat yang benar.
 *
 * Yang TIDAK ada adalah tanda di layar. Staff B membuka tab Order ke CK dan
 * melihat tombol "Buka / Buat Draft Order" — kalimat yang tidak memberi tahu
 * mana yang akan terjadi. Ia menekannya, mendapat draft milik staff A yang
 * sudah berisi setengah pesanan, dan tidak ada apa pun yang mengatakan bahwa
 * itu bukan daftar kosong miliknya sendiri.
 *
 * Jaminan yang bekerja diam-diam tetap terasa seperti tidak ada.
 *
 * ============ SATU KEADAAN LAGI YANG LEBIH BERBAHAYA ============
 *
 * Draft yang belum dikirim bukan satu-satunya sumber dobel order. Kalau staff A
 * sudah MENGIRIM ordernya pagi tadi, draftnya tidak ada lagi — dan staff B yang
 * membuat draft baru siang harinya benar-benar boleh, karena ordernya memang
 * dua dokumen yang berbeda.
 *
 * Barangnya tetap dobel. Yang menahan hanya ingatan orang, dan ingatan orang
 * adalah hal pertama yang habis saat sedang sibuk. Jadi order yang MASIH
 * MENUNGGU DIPROSES CK juga disebut di layar.
 *
 * ============ DISEBUT SAJA TERNYATA TIDAK CUKUP (0199) ============
 *
 *   "CK akan kebingungan memproses banyak nomor order … jika tgl 5 ada order,
 *    tgl 6 CK prepare, tgl 7 pengiriman, maka bila di tanggal 6 masih ada
 *    order baru masuk maka prepare nya CK akan kacau"
 *
 * Peringatannya benar, berdiri tepat di atas tombolnya, dan tetap dilewati —
 * karena orang yang sedang memegang daftar kebutuhan hari ini tidak punya
 * pilihan lain selain menekan tombol itu. Peringatan yang tidak menawarkan
 * jalan lain adalah peringatan yang dibaca sekali lalu dilewati selamanya.
 *
 * Sejak 0199 keadaan ini MENGUNCI, bukan memperingatkan: tombolnya mati, dan
 * database menolaknya juga. Yang menentukan kapan kuncinya lepas bukan hari
 * ganti, melainkan SURAT JALANNYA BERANGKAT — saat itu status ordernya jadi
 * 'fulfilled' dan outlet boleh memulai siklus berikutnya.
 *
 * Tidak ada impor di berkas ini, supaya aturannya bisa diuji tanpa browser.
 */

const teks = (v) => (v === null || v === undefined ? '' : String(v));

/**
 * Draft yang masih berjalan untuk outlet ini, atau null.
 *
 * @param {Array<{id:string, code?:string, status?:string}>} orders
 * @returns {object|null}
 */
export function draftBerjalan(orders) {
  const daftar = Array.isArray(orders) ? orders : [];
  return daftar.find((o) => o?.status === 'draft') ?? null;
}

/**
 * Order yang SUDAH dikirim tapi belum diproses CK.
 *
 * Statusnya `open` — CK sudah melihatnya, isinya terkunci, tapi barangnya
 * belum datang. Inilah yang paling mudah terlupakan saat staff berikutnya
 * hendak memesan.
 */
export function orderMenunggu(orders) {
  const daftar = Array.isArray(orders) ? orders : [];
  return daftar.filter((o) => o?.status === 'open');
}

/**
 * Ada lebih dari satu draft? Seharusnya MUSTAHIL sejak 0111.
 *
 * Diperiksa juga di sini bukan karena diragukan, melainkan karena kalau
 * indeks uniknya suatu saat hilang — migration yang gagal separuh, restore
 * dari cadangan lama — layar tidak boleh diam-diam memilih salah satu dan
 * menyembunyikan yang lain. Itu justru bentuk dobel order yang paling sulit
 * dilacak: dua nomor yang keduanya "benar" menurut layar.
 */
export function draftGanda(orders) {
  const daftar = Array.isArray(orders) ? orders : [];
  return daftar.filter((o) => o?.status === 'draft');
}

/**
 * Keadaan layar Order ke CK, siap dipakai menggambar.
 *
 * @returns {{mode: 'ada-draft'|'ada-draft-ganda'|'menunggu'|'kosong',
 *            draft?: object, ganda?: object[], menunggu: object[]}}
 */
export function keadaanOrderKeCk(orders) {
  const ganda = draftGanda(orders);
  const menunggu = orderMenunggu(orders);
  // `terkunci` HANYA pada mode 'menunggu'.
  //
  // Draft yang sudah ada bukan penghalang — ia justru tempat yang benar untuk
  // menaruh pesanan berikutnya, dan tombolnya membukanya. Yang dikunci adalah
  // membuat NOMOR BARU selagi satu nomor masih berjalan di meja CK.
  if (ganda.length > 1) return { mode: 'ada-draft-ganda', draft: ganda[0], ganda, menunggu, terkunci: false };
  if (ganda.length === 1) return { mode: 'ada-draft', draft: ganda[0], menunggu, terkunci: false };
  if (menunggu.length) return { mode: 'menunggu', menunggu, terkunci: true };
  return { mode: 'kosong', menunggu: [], terkunci: false };
}

/**
 * Hanya order dengan jenis tertentu — reguler atau sayur.
 *
 * Keadaan kedua kartu dihitung TERPISAH, dan itu bukan kerapian: tanpa
 * penyaringan ini, draft sayur yang sedang terbuka akan membuat kartu order
 * reguler mengaku sudah punya draft, dan tombolnya membuka dokumen yang salah.
 * Begitu pula kuncinya — order sayur yang menunggu tidak boleh menutup order
 * reguler, karena keduanya jalur yang berbeda (dibelikan supplier vs diambil
 * dari stok CK) dan tidak pernah disiapkan bersamaan oleh orang yang sama.
 */
export function saringJenis(orders, jenis = 'reguler') {
  const daftar = Array.isArray(orders) ? orders : [];
  return daftar.filter((o) => (teks(o?.jenis).trim() || 'reguler') === jenis);
}

/**
 * Label tombolnya mengikuti keadaan.
 *
 * "Buka / Buat" adalah dua kemungkinan dalam satu kalimat, dan yang membacanya
 * tidak tahu mana yang akan terjadi. Tombol yang menyebut nomor draftnya
 * sudah menjawab pertanyaannya sebelum ditekan.
 */
export function labelTombolDraft(keadaan) {
  if (keadaan?.mode === 'ada-draft' || keadaan?.mode === 'ada-draft-ganda') {
    return `📝 Buka draft ${teks(keadaan.draft?.code) || 'yang sudah ada'}`;
  }
  // Tombol yang MATI harus mengatakan kenapa, di badannya sendiri.
  //
  // "Buat Draft Order Baru" yang kelabu dan tidak bisa ditekan membuat orang
  // mengira aplikasinya rusak atau koneksinya putus — dan yang berikutnya
  // terjadi adalah menekannya berkali-kali, lalu menelepon admin.
  if (keadaan?.terkunci) {
    const kode = teks(keadaan.menunggu?.[0]?.code);
    return `🔒 Order ${kode || 'sebelumnya'} belum selesai`;
  }
  return '📝 Buat Draft Order Baru';
}

/**
 * Kalimat peringatan di atas tombolnya.
 *
 * Menyebut NAMA pembuatnya dan KAPAN. "Sudah ada draft" saja tidak memberi
 * tahu apakah itu pekerjaan lima menit lalu yang masih diisi rekan di sebelah,
 * atau sisa kemarin yang terlupakan.
 */
export function pesanKeadaan(keadaan, { jumlahBaris = null } = {}) {
  if (!keadaan) return '';
  const d = keadaan.draft;
  const isi = jumlahBaris === null ? '' : jumlahBaris === 0 ? ', masih kosong' : `, sudah berisi ${jumlahBaris} bahan`;

  if (keadaan.mode === 'ada-draft-ganda') {
    return (
      `Ada ${keadaan.ganda.length} draft order sekaligus di outlet ini — seharusnya tidak mungkin. ` +
      'Gabungkan isinya jadi satu, kirim salah satu, lalu hapus sisanya, dan laporkan ke admin.'
    );
  }
  if (keadaan.mode === 'ada-draft') {
    const oleh = teks(d?.pembuat?.full_name);
    return (
      `Outlet ini SUDAH punya draft order ${teks(d?.code)}${isi}` +
      (oleh ? `, dibuat ${oleh}` : '') +
      '. Tambahkan pesananmu ke draft itu — jangan buat order baru, supaya tidak dobel.'
    );
  }
  if (keadaan.mode === 'menunggu') {
    const kode = keadaan.menunggu.map((o) => teks(o.code)).filter(Boolean).join(', ');
    // KALIMATNYA MENYEBUT TIGA HAL: apa yang sedang berjalan, kenapa dikunci,
    // dan apa yang bisa dilakukan sekarang. Yang ketiga paling sering hilang,
    // dan tanpanya orangnya berhenti di layar ini tanpa tahu harus apa.
    return (
      `Order ${kode || 'sebelumnya'} sudah dikirim ke CK dan belum selesai, jadi order baru dikunci dulu. ` +
      'CK menyiapkan pesanan satu nomor dalam satu waktu — dua nomor sekaligus membuat isinya tertukar. ' +
      'Kuncinya lepas sendiri begitu surat jalannya berangkat. ' +
      'Kalau ada yang terlupa, minta CK menambahkannya saat menyiapkan, atau batalkan order itu dan susun ulang.'
    );
  }
  return '';
}
