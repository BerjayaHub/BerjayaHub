import { supabase } from '../../config/supabase-client.js';
import { ambilSemua } from '../../core/ambil-semua.js';
import { listMyOutlets } from '../../core/my-outlets.js';
import { argumenRpc } from '../../core/rpc-args.js';

export const DISPATCH_STATUS = {
  draft: 'Draft (belum dikirim)',
  sent: 'Dikirim (belum diterima)',
  received: 'Diterima',
  cancelled: 'Dibatalkan'
};

export const DISPATCH_BADGE = {
  draft: 'badge-pending',
  sent: 'badge',
  received: 'badge-approved',
  cancelled: 'badge-rejected'
};

/**
 * Outlet milik AKUN yang login di sebuah BU.
 *
 * Kini hanya alias ke `listMyOutlets()` di core/my-outlets.js. Versi lama di
 * sini GAGAL TERBUKA di tiga tempat — scope kosong, query error, dan outlet
 * tidak ketemu di daftar — semuanya mengembalikan SELURUH outlet BU dengan
 * alasan "kalau ragu, tampilkan semua". Untuk pertanyaan hak akses, default itu
 * terbalik. Nama lama dipertahankan supaya pemanggil lama tidak perlu berubah.
 */
export async function getMyScopedOutlets(businessUnitId, allOutlets) {
  return listMyOutlets(businessUnitId, allOutlets);
}

export const ORDER_STATUS = { draft: 'Draft (belum dikirim)', open: 'Menunggu diproses', fulfilled: 'Dikirim', rejected: 'Ditolak', cancelled: 'Dibatalkan' };

// ---- Order stok (Outlet -> Central Kitchen) ----

/**
 * JALUR LAMA — order langsung berstatus 'open', tanpa tahap draft.
 *
 * TIDAK dipakai layar mana pun sejak 0111, dan sengaja dibiarkan hidup:
 * fungsinya masih ada di database, dan menghapus pembungkusnya di sini tidak
 * menutup apa pun. Yang menutup jalur ini adalah `create_stock_order` yang
 * dicabut grant-nya di 0111 — dan itu ditulis di migrationnya.
 *
 * Dipertahankan sebagai penanda sejarah supaya orang yang menemukan
 * `create_stock_order` di database tahu ke mana harus mencari penggantinya:
 * `ambilAtauBuatDraftOrder()` + `kirimDraftOrder()`.
 */
export async function createStockOrder({ fromOutlet, toOutlet, items, notes }) {
  const { data, error } = await supabase.rpc('create_stock_order', {
    p_from: fromOutlet,
    p_to: toOutlet,
    p_items: items.map((i) => ({ product_id: i.product_id, qty: i.qty })),
    p_notes: notes || null
  });
  if (error) throw error;
  return data;
}

/**
 * CK menyiapkan order jadi DRAFT surat jalan.
 *
 * Ordernya SENGAJA tetap 'open' — barangnya belum berangkat, jadi outlet
 * pemesan tidak boleh melihat "sudah dikirim". Ordernya baru ditutup saat
 * draftnya benar-benar dikirim (`kirimDraft`). Alasannya di 0103.
 */
export async function siapkanOrderJadiDraft({ orderId, items, notes }) {
  const { data, error } = await supabase.rpc('siapkan_order_jadi_draft', {
    p_order: orderId,
    p_items: items.map((i) => ({ product_id: i.product_id, qty: i.qty })),
    p_notes: notes || null
  });
  if (error) throw error;
  return data; // dispatch id (draft)
}

/** Outlet mengubah isi order yang masih menunggu (jejak edit ikut tercatat). */
/**
 * Ambil draft order yang sedang terbuka untuk pasangan outlet-tujuan ini, atau
 * buat kalau belum ada.
 *
 * Sengaja TIDAK bernama `createDraftOrder`: menekan tombolnya dua kali tidak
 * menghasilkan dua draft, dan namanya harus mengatakan itu supaya pemanggil
 * tidak menambahkan penjagaan "sudah ada belum" sendiri yang justru bisa
 * berbeda hasilnya dari yang di server.
 */
export async function ambilAtauBuatDraftOrder({ fromOutlet, toOutlet, jenis = 'reguler' }) {
  // `p_jenis` SELALU dikirim, termasuk untuk order reguler.
  //
  // Sejak 0197 fungsinya bertanda tangan tiga parameter dengan default.
  // Mengirimnya eksplisit membuat pemanggilan ini tidak bergantung pada
  // resolusi default PostgREST — dan kalau suatu saat defaultnya dicabut,
  // yang gagal adalah SQL-nya, bukan diam-diam membuat draft jenis lain.
  const { data, error } = await supabase.rpc('buat_atau_ambil_draft_order', {
    p_from: fromOutlet,
    p_to: toOutlet,
    p_jenis: jenis
  });
  if (error) throw error;
  return data;
}

/**
 * Bahan yang boleh masuk Order Sayur di BU ini (0197).
 *
 * Dibaca dari server lewat `produk_sayur`, BUKAN disaring di layar dari
 * daftar produk yang sudah ada. Penyaring layar dan penjaga server yang
 * menghitung sendiri-sendiri cepat atau lambat menyimpang — dan yang
 * terlihat bukan "aturannya berbeda", melainkan bahan yang muncul di
 * dropdown lalu ditolak saat disimpan.
 */
export async function listProdukSayur(businessUnitId) {
  const { data, error } = await supabase.rpc('produk_sayur', { p_bu: businessUnitId });
  if (error) throw error;
  return data ?? [];
}

/** Sub-kategori yang dianggap sayur di BU ini. */
export async function listSubkategoriSayur(businessUnitId) {
  const { data, error } = await supabase
    .from('order_sayur_subkategori')
    .select('subcategory')
    .eq('business_unit_id', businessUnitId)
    .order('subcategory');
  if (error) throw error;
  return (data ?? []).map((r) => r.subcategory);
}

/** ADMIN BU. Ganti seluruh daftar sub-kategori sayur. */
export async function aturSubkategoriSayur(businessUnitId, daftar) {
  const { data, error } = await supabase.rpc('atur_subkategori_sayur', {
    p_bu: businessUnitId,
    p_daftar: daftar ?? []
  });
  if (error) throw error;
  return data ?? { jumlah: 0, daftar: [], produk: 0 };
}

/** Kirim draft ke CK. Sesudah ini isinya terkunci. */
export async function kirimDraftOrder(orderId) {
  const { error } = await supabase.rpc('kirim_draft_order', { p_order: orderId });
  if (error) throw error;
}

/**
 * JALUR LAMA — mengganti SELURUH isi draft.
 *
 * Masih ada karena tab yang sudah lama terbuka memanggilnya, dan membuangnya
 * membuat layar itu gagal total di tengah penyusunan order. Jangan dipakai
 * untuk jalur baru: ia menghapus isi lama lalu mengisi ulang, jadi tambahan
 * dari HP lain ikut terhapus (lihat 0145).
 */
export async function updateStockOrder({ orderId, items, notes }) {
  const { error } = await supabase.rpc('update_stock_order', {
    p_order: orderId,
    p_items: items.map((i) => ({ product_id: i.product_id, qty: i.qty })),
    p_notes: notes || null
  });
  if (error) throw error;
}

/**
 * Simpan SELISIH isi draft order (0145) — baris yang tidak disebut tidak disentuh.
 *
 * `p_hapus` selalu dikirim sebagai larik, termasuk saat kosong: kunci yang
 * hilang dibuang `argumenRpc`, dan PostgREST lalu tidak menemukan fungsi yang
 * cocok — galatnya jadi "function not found", yang tidak menyebut draft sama
 * sekali.
 *
 * @returns {{diubah: number, dihapus: number, total: number}}
 */
export async function ubahDraftOrder({ orderId, ubah, hapus, notes }) {
  const { data, error } = await supabase.rpc('ubah_draft_order', {
    p_order: orderId,
    // Kunci `keterangan` diteruskan HANYA kalau pemanggilnya menyertakannya.
    // Di server (0198) kunci yang tidak ada berarti "jangan sentuh", jadi PWA
    // yang cuma mengubah jumlah tidak menghapus catatan rekannya.
    p_ubah: (ubah ?? []).map((i) => ({
      product_id: i.product_id,
      qty: i.qty,
      ...('keterangan' in i ? { keterangan: i.keterangan } : {})
    })),
    p_hapus: hapus ?? [],
    // `null` berarti "tidak menyentuh catatan" — bukan "kosongkan". HP yang
    // tidak mengubah catatan tidak boleh menghapus catatan orang lain.
    p_notes: notes ?? null
  });
  if (error) throw error;
  return data ?? { diubah: 0, dihapus: 0, total: 0 };
}

export async function rejectStockOrder(orderId, reason) {
  const { error } = await supabase.rpc('reject_stock_order', { p_order: orderId, p_reason: reason || null });
  if (error) throw error;
}

export async function cancelStockOrder(orderId) {
  const { error } = await supabase.rpc('cancel_stock_order', { p_order: orderId });
  if (error) throw error;
}

/** Order masuk yang menunggu diproses CK (tujuan = salah satu outlet CK milikku). */
export async function listIncomingOrders(outletIds) {
  if (!outletIds?.length) return [];
  const { data, error } = await supabase
    .from('stock_orders')
    // `jenis` ikut sejak 0197: CK harus bisa MEMBEDAKAN order sayur (dibelikan
    // ke supplier) dari order reguler (diambil dari stoknya sendiri) sebelum
    // membukanya. Tanpa kolom itu di daftar, pemilahan yang hendak dihapus
    // fitur ini kembali ke tangan CK — cuma pindah tempat.
    .select('id, code, jenis, notes, created_at, from_outlet:outlets!from_outlet_id(name), to_outlet:outlets!to_outlet_id(name), user_profiles!created_by(full_name)')
    .eq('status', 'open')
    .in('to_outlet_id', outletIds)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

/** Order yang dibuat outlet ini (untuk memantau statusnya). */
/**
 * Order milik OUTLET (bukan milik satu orang) — sengaja di-scope lewat
 * `from_outlet_id`, karena order stok adalah dokumen outlet yang boleh dilihat
 * seluruh staff outlet itu, bukan hanya pembuatnya.
 */
export async function listMyOrders(outletIds, { dateFrom, dateTo, limit = 300 } = {}) {
  if (!outletIds?.length) return [];
  let q = supabase
    .from('stock_orders')
    .select(
      // `pembuat` ikut dibawa sejak 0110. Order milik OUTLET, jadi siapa pun di
      // outlet itu boleh menyuntingnya — dan begitu banyak tangan bisa
      // menyentuh satu order, "ini punya siapa" berhenti jelas dengan
      // sendirinya. Nama pembuatnya ditampilkan supaya orang yang hendak
      // menambah tahu ia sedang menumpang pada pekerjaan rekannya, bukan
      // membuka daftar kosong miliknya sendiri.
      // `to_outlet_id` ikut diambil MENTAH, bukan cuma embed namanya.
      //
      // Layar memakainya untuk mengunci tujuan saat draft sudah ada: tanpa id
      // yang bisa dibaca, satu-satunya jalan adalah membiarkan staff memilih CK
      // lagi dari dropdown — dan memilih CK yang BERBEDA membuat nomor order
      // kedua yang sah menurut indeks unik 0111 (yang per pasangan
      // outlet-CK). Persis dobel order yang hendak dicegah.
      'id, code, status, jenis, notes, reject_reason, created_at, handled_at, edited_at, to_outlet_id, ' +
        'pembuat:user_profiles!created_by(full_name), editor:user_profiles!edited_by(full_name), ' +
        'from_outlet:outlets!from_outlet_id(name), to_outlet:outlets!to_outlet_id(name)'
    )
    .in('from_outlet_id', outletIds)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (dateFrom) q = q.gte('created_at', dateFrom);
  if (dateTo) q = q.lte('created_at', dateTo);
  const { data, error } = await q;
  if (error) throw error;
  return data ?? [];
}

export async function getOrderItems(orderId) {
  const { data, error } = await supabase
    .from('stock_order_items')
    // `keterangan` ikut sejak 0198: di order sayur, kalimat itulah yang
    // menentukan barangnya benar, dan ia harus sampai ke teks WhatsApp supplier.
    .select('id, qty, keterangan, product_id, products(name, base_unit)')
    .eq('order_id', orderId);
  if (error) throw error;
  return data ?? [];
}

/**
 * Buat DRAFT surat jalan. Nomor SJ langsung ada; stok TIDAK bergerak.
 *
 * Menggantikan `createDispatch()` yang lama. Namanya sengaja berubah, bukan
 * dipertahankan: yang dulu bernama "buat kiriman" memang MENGIRIM dan memotong
 * stok CK. Nama lama yang berperilaku baru akan membuat pemanggil yang belum
 * diperiksa terlihat benar padahal artinya sudah bergeser.
 */
export async function buatDraftKiriman({ fromOutlet, toOutlet, items, notes, orderId = null }) {
  const { data, error } = await supabase.rpc('buat_draft_kiriman', {
    p_from: fromOutlet,
    p_to: toOutlet,
    p_items: items.map((i) => ({ product_id: i.product_id, qty: i.qty })),
    p_notes: notes || null,
    p_order: orderId
  });
  if (error) throw error;
  return data;
}

/** Ganti seluruh isi draft (dicek ulang besok paginya). */
export async function ubahDraftKiriman({ dispatchId, items, notes }) {
  const { error } = await supabase.rpc('ubah_draft_kiriman', {
    p_dispatch: dispatchId,
    p_items: items.map((i) => ({
      product_id: i.product_id,
      qty: i.qty,
      // ============ KUNCINYA DIBAWA HANYA KALAU LAYARNYA PUNYA ============
      //
      // Sebelum ini baris di atas hanya mengirim `product_id` & `qty`, jadi
      // keterangan yang diketik di layar draft tidak pernah sampai ke server
      // sama sekali — RPC-nya sudah menerimanya sejak 0132, layar ini yang
      // membuangnya.
      //
      // `JSON.stringify` membuang kunci bernilai `undefined`, dan di sini itu
      // DISENGAJA: `ubah_draft_kiriman` (0157) membedakan "kunci tidak ada"
      // (= pertahankan keterangan lama, demi PWA lama di HP staff) dari
      // "kunci ada tapi kosong" (= orangnya sengaja menghapusnya). Mengirim
      // string kosong dari layar yang tidak punya kotaknya akan menghapus
      // keterangan orang lain tanpa ada yang tahu.
      ...(i.keterangan === undefined ? {} : { keterangan: i.keterangan })
    })),
    p_notes: notes || null
  });
  if (error) throw error;
}

/**
 * Simpan SELISIH isi draft kiriman (0195) — baris yang tidak disebut tidak
 * disentuh.
 *
 * Menggantikan `ubahDraftKiriman` di jalur baru. Yang lama mengirim SELURUH
 * daftar dari layar penyimpannya, jadi dua orang yang mengisi satu draft
 * saling menimpa: yang menyimpan belakangan mengembalikan baris yang baru saja
 * diketik yang pertama, tanpa satu pun galat.
 *
 * `p_hapus` selalu dikirim sebagai larik, termasuk saat kosong — alasannya
 * sama dengan `ubahDraftOrder`: kunci yang hilang dibuang `argumenRpc`, dan
 * PostgREST lalu tidak menemukan fungsi yang cocok.
 *
 * @returns {{diubah: number, dihapus: number, total: number}}
 */
export async function ubahDraftKirimanRinci({ dispatchId, ubah, hapus, notes }) {
  const { data, error } = await supabase.rpc('ubah_draft_kiriman_rinci', {
    p_dispatch: dispatchId,
    p_ubah: (ubah ?? []).map((i) => ({
      product_id: i.product_id,
      qty: i.qty,
      // Kunci `keterangan` dibawa HANYA kalau layarnya memang punya kotaknya
      // — alasannya sama dengan jalur lama di atas: kunci yang ada berarti
      // "pakai nilai ini, termasuk kalau kosong", dan mengirim string kosong
      // dari layar yang tidak punya kotaknya akan menghapus keterangan orang
      // lain tanpa ada yang tahu.
      ...(i.keterangan === undefined ? {} : { keterangan: i.keterangan })
    })),
    p_hapus: hapus ?? [],
    // `null` = jangan sentuh catatannya.
    p_notes: notes ?? null
  });
  if (error) throw error;
  return data ?? { diubah: 0, dihapus: 0, total: 0 };
}

/** Hapus draft. Hanya bisa selama belum ada stok yang bergerak. */
export async function hapusDraftKiriman(dispatchId) {
  const { error } = await supabase.rpc('hapus_draft_kiriman', { p_dispatch: dispatchId });
  if (error) throw error;
}

/** Barang berangkat. Stok masih diam sampai outlet mengonfirmasi terima. */
export async function kirimDraftKiriman(dispatchId) {
  const { error } = await supabase.rpc('kirim_draft_kiriman', { p_dispatch: dispatchId });
  if (error) throw error;
}

/**
 * Konfirmasi terima — DI SINI seluruh stok bergeser.
 *
 * Mengembalikan `{ susut }` supaya layar bisa menyebutkan selisih kirim-vs-terima.
 * Selisih yang tidak pernah dikatakan akan ditemukan berminggu-minggu kemudian
 * sebagai angka opname yang tidak bisa dijelaskan.
 */
/**
 * SIMPAN SEMENTARA — cicilan pengecekan (0142).
 *
 * Tidak menutup SJ dan tidak menggerakkan satu gram stok pun. Penyimpanannya
 * PER BARIS, jadi dua staff yang mengecek bagian berbeda dari satu SJ tidak
 * saling menimpa, dan pekerjaan yang setengah jadi tidak hilang saat halamannya
 * ditutup atau HP-nya berpindah tangan.
 */
export async function simpanCekKiriman(dispatchId, items) {
  const { data, error } = await supabase.rpc('simpan_cek_kiriman', { p_dispatch: dispatchId, p_items: items });
  if (error) throw error;
  return data ?? {};
}

export async function receiveDispatch(dispatchId, items) {
  const { data, error } = await supabase.rpc('receive_dispatch', {
    p_dispatch: dispatchId,
    p_items: items.map((i) => ({ item_id: i.item_id, received_qty: i.received_qty }))
  });
  if (error) throw error;
  return data ?? {};
}

/**
 * Draft yang menunggu dikirim, milik outlet CK ini.
 *
 * Sama seperti daftar kiriman masuk, ini tidak punya batas alami: draft
 * menumpuk persis selama orang lalai mengirimnya. Diambil bertahap supaya yang
 * tertua tidak diam-diam hilang dari layar.
 */
export async function listDraftKiriman(outletIds) {
  if (!outletIds?.length) return [];
  return ambilSemua((dari, sampai) =>
    supabase
      .from('dispatches')
      .select(
        'id, code, notes, created_at, stock_order_id, from_outlet_id, from_outlet:outlets!from_outlet_id(name), to_outlet:outlets!to_outlet_id(name), to_outlet_id, user_profiles!created_by(full_name)',
        { count: 'exact' }
      )
      .eq('status', 'draft')
      .in('from_outlet_id', outletIds)
      .order('created_at', { ascending: false })
      .range(dari, sampai)
  );
}

/** Kiriman berstatus 'sent' yang tujuannya salah satu dari outletIds (untuk dikonfirmasi). */
export async function listIncomingDispatches(outletIds) {
  if (!outletIds?.length) return [];
  // BERTAHAP, bukan dikecualikan. Ini satu-satunya daftar di modul ini yang
  // tidak punya batas alami: isinya kiriman yang BELUM dikonfirmasi, jadi ia
  // menumpuk persis selama orang lalai mengonfirmasi — keadaan yang paling
  // mungkin terjadi justru saat sedang sibuk. Dan kalau terpotong, yang hilang
  // adalah kiriman yang menunggu konfirmasi: barang yang sudah berangkat tapi
  // tidak pernah muncul untuk diterima.
  return ambilSemua((dari, sampai) =>
    supabase
      .from('dispatches')
      .select(
        'id, code, notes, created_at, from_outlet:outlets!from_outlet_id(name), to_outlet:outlets!to_outlet_id(name), to_outlet_id, user_profiles!created_by(full_name)',
        { count: 'exact' }
      )
      .eq('status', 'sent')
      .in('to_outlet_id', outletIds)
      .order('created_at', { ascending: false })
      .range(dari, sampai)
  );
}

export async function getDispatchItems(dispatchId) {
  const { data, error } = await supabase
    // baris-terbatas: item SATU dokumen kiriman.
    .from('dispatch_items')
    // `keterangan` & `ordered_qty` ikut sejak 0132: baris ber-qty kirim 0 harus
    // bisa menjawab sendiri "berapa yang sebenarnya diminta" dan "kenapa nol".
    // `dicek_*` ikut sejak 0142: hasil pengecekan yang dicicil, siapa yang
    // menghitungnya, dan kapan. `dicek_qty` NULL berarti BELUM DICEK — bukan
    // nol, dan bukan "sesuai kiriman".
    .select(
      'id, sent_qty, received_qty, product_id, keterangan, ordered_qty, dicek_qty, dicek_at, ' +
        // `revisi` ikut sejak 0165: riwayat perubahan SESUDAH SJ diterima,
        // beserta siapa yang mengubahnya. Dibawa di sini, bukan diambil lewat
        // permintaan kedua, supaya dialog revisi tidak pernah menampilkan
        // jejak yang tertinggal satu langkah dari angkanya.
        'revisi, ' +
        'pengecek:user_profiles!dicek_by(full_name), products(name, base_unit)'
    )
    .eq('dispatch_id', dispatchId);
  if (error) {
    // MIGRATION 0132 BELUM DIJALANKAN -> SELURUH ISI KIRIMAN MENGHILANG.
    //
    // PostgREST menolak SATU permintaan karena satu kolom tidak dikenal, dan
    // yang hilang bukan kolom itu melainkan seluruh daftar barangnya — berikut
    // kotak isian terima. Jeda antara push dan menjalankan migration itu wajar
    // dan sudah pernah menggigit persis begini di 0122.
    if (!/column .* does not exist|keterangan|ordered_qty|dicek_qty|dicek_at|dicek_by/i.test(error.message ?? '')) throw error;
    const ulang = await supabase
      // baris-terbatas: item SATU dokumen kiriman.
      .from('dispatch_items')
      .select('id, sent_qty, received_qty, product_id, products(name, base_unit)')
      .eq('dispatch_id', dispatchId);
    if (ulang.error) throw ulang.error;
    return ulang.data ?? [];
  }
  return data ?? [];
}

/**
 * Batalkan kiriman yang BELUM diterima (0133).
 *
 * Boleh oleh pengirim maupun outlet tujuan — siapa pun yang lebih dulu sadar
 * salah alamat. Stok belum bergerak di tahap ini, jadi pembatalannya bersih.
 */
export async function batalkanKiriman(dispatchId, alasan) {
  const { error } = await supabase.rpc('batalkan_kiriman', argumenRpc({ p_dispatch: dispatchId, p_alasan: alasan }));
  if (error) throw new Error(error.message ?? String(error));
}

/**
 * Teruskan kiriman yang SUDAH diterima ke tujuan yang benar (0133).
 *
 * Bukan pembatalan: barangnya sungguhan ada di outlet yang salah. Yang dibuat
 * adalah DRAFT surat jalan baru dari sana. Mengembalikan id draftnya.
 */
export async function teruskanKiriman(dispatchId, tujuanOutletId, alasan) {
  const { data, error } = await supabase.rpc(
    'teruskan_kiriman',
    argumenRpc({ p_dispatch: dispatchId, p_tujuan: tujuanOutletId, p_alasan: alasan })
  );
  if (error) throw new Error(error.message ?? String(error));
  return data ?? null;
}

/**
 * Outlet melengkapi keterangan baris kiriman yang CK lupa isi (0132).
 *
 * Hanya mengisi yang MASIH KOSONG — keterangan pengirim bukan milik penerima.
 */
/**
 * Revisi SJ yang SUDAH diterima (0165).
 *
 * @param {Array} items [{ product_id, received_qty, sent_qty? }] — HANYA yang
 *   berubah. Baris yang tidak disebut tidak disentuh server; mengirim
 *   seluruhnya akan menulis gerakan stok bernilai nol untuk yang tidak berubah.
 *
 * Seluruh penjaganya ada di database (status, wewenang, alasan wajib). Yang di
 * `revisi-kiriman.js` cuma menolak lebih dulu dengan kalimat yang sama — dua
 * lapis, dan yang menentukan tetap yang bawah.
 */
export async function revisiKirimanDiterima(dispatchId, items, alasan) {
  const { data, error } = await supabase.rpc('revisi_kiriman_diterima', {
    p_dispatch: dispatchId,
    p_items: items,
    p_alasan: alasan
  });
  if (error) throw error;
  return data ?? {};
}

export async function lengkapiKeteranganKiriman(dispatchId, items) {
  const isi = (items ?? []).filter((i) => String(i.keterangan ?? '').trim());
  if (!isi.length) return 0;
  const { data, error } = await supabase.rpc(
    'lengkapi_keterangan_kiriman',
    argumenRpc({ p_dispatch: dispatchId, p_items: isi })
  );
  if (error) throw new Error(error.message ?? String(error));
  return Number(data) || 0;
}

/**
 * Riwayat PENGIRIMAN dari outlet-outlet saya (Staff App).
 *
 * Berpasangan dengan `listMyOrders`: yang satu dokumen permintaan, yang satu
 * dokumen barangnya berangkat. Keduanya disaring rentang tanggal supaya
 * penelusuran "kiriman bulan lalu ke mana saja" tidak perlu menggulir seluruh
 * riwayat.
 */
export async function listMyDispatches(outletIds, { dateFrom, dateTo } = {}) {
  if (!outletIds?.length) return [];
  // `ambilSemua`, BUKAN `.limit(N)` tunggal. Rentang tanggalnya berarti orangnya
  // meminta SELURUH periode itu; batas keras tanpa paginasi memotongnya
  // diam-diam, dan karena urutannya menurun yang hilang selalu bagian TERTUA
  // dari rentang — persis gejala Rekap NBM yang dilaporkan.
  return ambilSemua((dari, sampai) => {
  let q = supabase
    .from('dispatches')
    .select(
      // `to_outlet_id` & `alasan_batal` ikut sejak 0133: layar riwayat perlu
      // tahu apakah outlet inilah yang MENERIMA (yang boleh meneruskan), dan
      // kenapa sebuah kiriman dibatalkan.
      'id, code, status, notes, created_at, received_at, to_outlet_id, alasan_batal, from_outlet:outlets!from_outlet_id(name), to_outlet:outlets!to_outlet_id(name), sender:user_profiles!created_by(full_name), receiver:user_profiles!received_by(full_name)',
      { count: 'exact' }
    )
    // Kiriman KELUAR maupun MASUK: satu outlet ingin melihat keduanya di satu
    // tempat, karena pertanyaannya "dokumen nomor sekian ke mana", bukan
    // "dokumen yang saya buat sendiri".
    .or(`from_outlet_id.in.(${outletIds.join(',')}),to_outlet_id.in.(${outletIds.join(',')})`)
    // DRAFT SENGAJA TIDAK MASUK RIWAYAT.
    //
    // Draft adalah siapan internal CK; barangnya masih di rak. Kalau ikut
    // muncul di sini, outlet TUJUAN akan melihat "ada kiriman untuk saya"
    // untuk barang yang belum berangkat — dan menunggu sesuatu yang belum
    // dikirim. Draft punya tabnya sendiri di sisi CK.
    .neq('status', 'draft')
    .order('created_at', { ascending: false });
  if (dateFrom) q = q.gte('created_at', dateFrom);
  if (dateTo) q = q.lte('created_at', dateTo);
  return q.range(dari, sampai);
  });
}

/** Satu order beserta itemnya — untuk dilihat & diunduh per nomor. */
export async function getOrderForDoc(orderId) {
  const { data: header, error } = await supabase
    .from('stock_orders')
    .select(
      'id, code, status, notes, created_at, handled_at, reject_reason, from_outlet:outlets!from_outlet_id(name), to_outlet:outlets!to_outlet_id(name), pembuat:user_profiles!created_by(full_name)'
    )
    .eq('id', orderId)
    .single();
  if (error) throw error;
  const items = await getOrderItems(orderId);
  return { header: { ...header, statusLabel: ORDER_STATUS[header.status] ?? header.status }, items };
}

/** Satu pengiriman beserta itemnya — untuk dilihat & diunduh per nomor. */
export async function getDispatchForDoc(dispatchId) {
  const { data: header, error } = await supabase
    .from('dispatches')
    .select(
      'id, code, status, notes, created_at, received_at, from_outlet:outlets!from_outlet_id(name), to_outlet:outlets!to_outlet_id(name), pembuat:user_profiles!created_by(full_name), penerima:user_profiles!received_by(full_name)'
    )
    .eq('id', dispatchId)
    .single();
  if (error) throw error;
  const items = await getDispatchItems(dispatchId);
  return { header: { ...header, statusLabel: DISPATCH_STATUS[header.status] ?? header.status }, items };
}

/** Header + item sebuah pengiriman untuk membuat PDF surat jalan. */
export async function getDispatchForPdf(dispatchId) {
  const { data: header, error } = await supabase
    .from('dispatches')
    .select('code, notes, status, created_at, from_outlet:outlets!from_outlet_id(name), to_outlet:outlets!to_outlet_id(name)')
    .eq('id', dispatchId)
    .single();
  if (error) throw error;
  const items = await getDispatchItems(dispatchId);
  return { header, items };
}

export async function listDispatchesAdmin({ businessUnitId, status, fromOutletId, toOutletId, dateFrom, dateTo }) {
  // `ambilSemua`, BUKAN `.limit(N)` tunggal. Rentang tanggalnya berarti orangnya
  // meminta SELURUH periode itu; batas keras tanpa paginasi memotongnya
  // diam-diam, dan karena urutannya menurun yang hilang selalu bagian TERTUA
  // dari rentang — persis gejala Rekap NBM yang dilaporkan.
  return ambilSemua((dari, sampai) => {
  let query = supabase
    .from('dispatches')
    // `code` IKUT dibaca. Sebelumnya tidak, jadi nomor surat jalan — satu-satunya
    // pegangan untuk menelusuri sebuah kiriman — tidak pernah muncul di layar
    // admin sama sekali.
    .select(
      'id, code, status, notes, created_at, received_at, from_outlet:outlets!from_outlet_id(name), to_outlet:outlets!to_outlet_id(name), sender:user_profiles!created_by(full_name), receiver:user_profiles!received_by(full_name)',
      { count: 'exact' }
    )
    .eq('business_unit_id', businessUnitId)
    .order('created_at', { ascending: false });
  if (status) query = query.eq('status', status);
  // Disaring DI SERVER, sama dengan `listItemKirimanAdmin`.
  //
  // Versi pertama menyaringnya di klien dengan `d.from_outlet_id` — kolom yang
  // TIDAK ikut di `select` ini, jadi nilainya `undefined` dan saringannya
  // membuang SELURUH baris. Tabelnya berbunyi "Tidak ada data" sementara
  // unduhannya penuh isi, dan tidak ada satu pun galat. Itu bentuk kegagalan
  // yang sudah berulang kali muncul di repo ini: kolom yang tidak diminta,
  // dibaca sebagai "tidak ada isinya".
  if (fromOutletId) query = query.eq('from_outlet_id', fromOutletId);
  if (toOutletId) query = query.eq('to_outlet_id', toOutletId);
  if (dateFrom) query = query.gte('created_at', dateFrom);
  if (dateTo) query = query.lte('created_at', dateTo);
  return query.range(dari, sampai);
  });
}

/**
 * ITEM kiriman se-periode — satu baris per barang per surat jalan.
 *
 * ============ KENAPA BUKAN MEMANGGIL `getDispatchItems` BERULANG ============
 *
 * Layar Pengiriman sudah punya daftar dokumennya. Menggabungkan itemnya dengan
 * satu permintaan per dokumen berarti 80 permintaan untuk sebulan kiriman —
 * sebagian tertunda lama, sebagian ditolak, dan hasilnya berkas yang "sebagian
 * barangnya hilang" tanpa sebab yang jelas. Bentuk kegagalan yang sama sudah
 * dua kali terjadi di jalur foto (PDF & Excel aset).
 *
 * Jadi satu query atas `dispatch_items`, dengan headernya sebagai embed
 * `!inner` supaya saringan outlet/status/tanggal bisa menempel padanya.
 *
 * ============ `ambilSemua`, DAN INI BUKAN KEHATI-HATIAN BERLEBIHAN ============
 *
 * PostgREST memotong di sekitar 1.000 baris. Satu bulan kiriman satu BU sudah
 * melewatinya — dan yang hilang bukan galat, cuma baris-baris terakhir menurut
 * urutannya. Totalnya jadi lebih kecil tanpa ada yang menyadarinya, persis
 * gejala Rekap NBM yang dulu dilaporkan.
 *
 * @param {object} o
 * @param {string} o.businessUnitId
 * @param {string} [o.status] saringan status dokumen
 * @param {string} [o.fromOutletId] outlet ASAL
 * @param {string} [o.toOutletId] outlet TUJUAN
 * @param {string} [o.dateFrom] ISO
 * @param {string} [o.dateTo] ISO
 */
export async function listItemKirimanAdmin({ businessUnitId, status, fromOutletId, toOutletId, dateFrom, dateTo }) {
  const baris = await ambilSemua((dari, sampai) => {
    let query = supabase
      .from('dispatch_items')
      // `received_qty` IKUT, dan NULL-nya bermakna: belum diterima, BUKAN nol.
      // `ordered_qty` & `keterangan` ikut supaya baris ber-kirim-0 bisa
      // menjawab sendiri "berapa yang diminta" dan "kenapa nol" (0132).
      .select(
        'id, sent_qty, received_qty, ordered_qty, keterangan, product_id, products(name, base_unit), ' +
          'dispatches!inner(id, code, status, created_at, received_at, ' +
          'from_outlet:outlets!from_outlet_id(name), to_outlet:outlets!to_outlet_id(name))',
        { count: 'exact' }
      )
      .eq('dispatches.business_unit_id', businessUnitId)
      // DIURUTKAN LEWAT `id` MILIK `dispatch_items`, bukan tanggal headernya.
      //
      // Dua alasan, dan keduanya load-bearing:
      //
      //   1. `created_at` TIDAK ADA di `dispatch_items` — ia milik `dispatches`.
      //      Percobaan pertama memakai `referencedTable: 'dispatches'`, dan
      //      PostgREST tidak mengurutkan baris TINGKAT ATAS lewat kolom embed
      //      to-one; yang terjadi cuma urutan yang tidak dijanjikan siapa pun.
      //      `tools/audit-kolom-tabel.cjs` yang menemukannya.
      //   2. `ambilSemua` memanggil `.range()` berulang. Paginasi TANPA urutan
      //      yang pasti membuat halaman kedua bisa memuat baris yang sudah
      //      terbawa halaman pertama — dan yang lain hilang sama sekali.
      //      Tidak ada galat; totalnya saja yang salah.
      //
      // Urutan yang dilihat orang disusun SESUDAHNYA, di memori.
      .order('id');
    if (status) query = query.eq('dispatches.status', status);
    if (fromOutletId) query = query.eq('dispatches.from_outlet_id', fromOutletId);
    if (toOutletId) query = query.eq('dispatches.to_outlet_id', toOutletId);
    if (dateFrom) query = query.gte('dispatches.created_at', dateFrom);
    if (dateTo) query = query.lte('dispatches.created_at', dateTo);
    return query.range(dari, sampai);
  });

  // Diratakan di sini, bukan di layar: modul murni yang menyusun kedua
  // bentuknya tidak boleh mengenal bentuk embed PostgREST — kalau tidak, ia
  // tidak bisa diuji tanpa jaringan.
  return (baris ?? [])
    .map((it) => ({
      item_id: it.id,
      dispatch_id: it.dispatches?.id ?? null,
      code: it.dispatches?.code ?? null,
      status: it.dispatches?.status ?? null,
      created_at: it.dispatches?.created_at ?? null,
      received_at: it.dispatches?.received_at ?? null,
      from_outlet: it.dispatches?.from_outlet?.name ?? '',
      to_outlet: it.dispatches?.to_outlet?.name ?? '',
      product_id: it.product_id,
      product_name: it.products?.name ?? '',
      base_unit: it.products?.base_unit ?? '',
      ordered_qty: it.ordered_qty,
      sent_qty: it.sent_qty,
    // APA ADANYA, termasuk NULL-nya. Meratakannya jadi 0 di sini membuat
    // seluruh lapisan di atasnya kehilangan bedanya "belum diterima" dan
    // "diterima nol" — dan dua hal itu terbaca sama di laporan.
      received_qty: it.received_qty,
      keterangan: it.keterangan ?? ''
    }))
    // Terbaru dulu, sama dengan daftar dokumennya. Diurutkan di memori karena
    // `created_at` milik headernya — lihat catatan pada `.order('id')` di atas.
    .sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')));
}

export async function listRecentDispatchActivity({ limit = 25, before = null } = {}) {
  let query = supabase
    .from('dispatches')
    .select('created_at, received_at, status, from_outlet:outlets!from_outlet_id(name), to_outlet:outlets!to_outlet_id(name), business_units(name), sender:user_profiles!created_by(full_name)')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (before) query = query.lt('created_at', before);
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}
