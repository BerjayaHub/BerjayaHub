/**
 * Sesi Stok Opname bernomor (0085).
 *
 * PEMBAGIAN WEWENANGNYA, karena inilah yang paling mudah salah dipahami saat
 * membaca layarnya:
 *
 *   - MEMBUKA / MENUTUP / MEMBATALKAN sesi  -> Admin BU & Super Admin saja.
 *   - MENGISI hitungan                      -> siapa pun yang berwenang di outlet.
 *
 * Penjaganya ada di DATABASE (`is_bu_admin` di dalam RPC-nya), bukan di sini.
 * Yang di sisi aplikasi cuma menyembunyikan tombol supaya orang tidak menekan
 * sesuatu yang pasti ditolak — bukan pengaman. Menyembunyikan tombol tidak
 * menghentikan siapa pun yang memanggil RPC-nya langsung.
 *
 * STOK TIDAK BERGERAK SAMA SEKALI sampai `tutupOpname()`. Staff boleh mengubah
 * hitungannya berapa kali pun; yang tersimpan cuma catatan hitungan.
 */

import { supabase } from '../../config/supabase-client.js';
import { ambilSemua } from '../../core/ambil-semua.js';

/** Sesi yang sedang terbuka di sebuah outlet, atau null. */
export async function sesiTerbuka(outletId) {
  if (!outletId) return null;
  const { data, error } = await supabase
    .from('stock_counts')
    .select('id, code, count_date, status, notes, opened_at, pembuka:user_profiles!opened_by(full_name)')
    .eq('outlet_id', outletId)
    .eq('status', 'open')
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}

/** ADMIN SAJA. Membuka sesi baru, atau mengembalikan yang sudah terbuka. */
export async function bukaOpname(outletId, notes = null) {
  const { data, error } = await supabase.rpc('buka_opname', { p_outlet: outletId, p_notes: notes });
  if (error) throw new Error(error.message ?? String(error));
  return data;
}

/**
 * Catat satu hitungan fisik.
 *
 * `systemQty` SENGAJA TIDAK LAGI DIKIRIM — sejak 0114, stok sistem dibaca
 * server pada detik hitungannya disimpan.
 *
 * Ini menutup bug yang bentuknya begini: peta stok dimuat saat halaman DIBUKA,
 * lalu orangnya menghitung isi rak selama satu jam. Kalau stoknya berubah di
 * sela itu — opname sebelumnya ditutup, nota masuk — peta di HP sudah basi.
 * Untuk bahan yang saat halaman dibuka belum punya pergerakan, yang terkirim
 * adalah NOL, dan penutupan sesi menuliskan `dihitung - 0` sebagai penyesuaian
 * POSITIF di atas stok yang sudah ada.
 *
 * Kasus nyatanya: nanas 6.400, dihitung 4.600, hasilnya 11.000.
 *
 * Perbaikan sebelumnya menolak menyimpan saat peta stoknya HILANG. Itu tidak
 * cukup — peta yang BASI tidak hilang, ia berisi angka yang salah dan tidak
 * bisa dibedakan dari yang segar. Satu-satunya perbaikan yang menutup seluruh
 * kelasnya adalah mencabut suara layar dalam angka itu.
 *
 * Parameternya tetap dikirim sebagai `null` — bukan dihilangkan — supaya
 * bentuk panggilannya cocok dengan tanda tangan fungsinya dan tidak bergantung
 * pada resolusi default PostgREST.
 */
export async function catatHitungan({ countId, productId, counted, notes = null }) {
  const { error } = await supabase.rpc('catat_hitungan_opname', {
    p_count: countId,
    p_product: productId,
    p_counted: counted,
    p_system: null,
    p_notes: notes
  });
  if (error) throw new Error(error.message ?? String(error));
}

/**
 * Berapa yang dihitung & berapa yang akan DIANGGAP HABIS kalau sesi ini
 * ditutup (0182). Tidak mengubah apa pun.
 *
 * Dipanggil sebelum dialog konfirmasi. Sejak 0182, menutup sesi menolkan
 * seluruh bahan yang tidak dihitung — akibat yang jauh lebih besar daripada
 * dulu, dan satu-satunya kesempatan melihatnya adalah SEBELUM tombolnya
 * ditekan: penutupan tidak bisa dibatalkan.
 *
 * Gagal = `null`, dan layarnya mengatakan bahwa angkanya tidak terbaca.
 * Menelannya jadi 0 jauh lebih berbahaya: "0 bahan akan dianggap habis"
 * adalah kalimat yang menenangkan, dan ia akan salah.
 */
export async function pratinjauTutupOpname(countId) {
  const { data, error } = await supabase.rpc('pratinjau_tutup_opname', { p_count: countId });
  if (error) throw new Error(error.message ?? String(error));
  return data ?? null;
}

/**
 * ADMIN SAJA. Menutup sesi — DI SINI stok berubah.
 *
 * `cakupan` menentukan apa arti sesi ini, dan keduanya sah:
 *
 *   'menyeluruh' (bawaan) — pernyataan tentang SELURUH isi gudang outlet itu.
 *                           Bahan yang tidak dihitung dianggap habis (0182).
 *   'parsial'             — koreksi atas bahan yang dihitung saja. Sisanya
 *                           tidak disentuh sama sekali (0200).
 *
 * Bawaannya sengaja 'menyeluruh': itu perilaku yang sudah berjalan, dan
 * mengubah bawaan diam-diam akan membuat opname bulanan berhenti menolkan
 * tanpa ada yang memintanya.
 *
 * @returns {Promise<number>} jumlah bahan yang stoknya benar-benar bergerak
 */
export async function tutupOpname(countId, cakupan = 'menyeluruh') {
  const { data, error } = await supabase.rpc('tutup_opname', {
    p_count: countId,
    p_cakupan: cakupan
  });
  if (error) throw new Error(error.message ?? String(error));
  return data ?? 0;
}

/** ADMIN SAJA. Menutup sesi TANPA menyentuh stok. Alasan wajib. */
export async function batalkanOpname(countId, alasan) {
  const { error } = await supabase.rpc('batalkan_opname', { p_count: countId, p_alasan: alasan });
  if (error) throw new Error(error.message ?? String(error));
}

/**
 * ADMIN SAJA. Perbaiki hasil opname yang SUDAH DITUTUP — atau tambahkan bahan
 * yang terlewat (0155). Mengembalikan delta stok yang ditulis.
 *
 * Pergerakan koreksinya bertanggal `closed_at` sesi aslinya, BUKAN hari ini,
 * supaya saldo per tanggal dan laporan COGS periode itu ikut benar. Itu juga
 * berarti laporan yang sudah dicetak sebelum revisi akan berbeda angkanya —
 * karena itu alasannya wajib dan angka lamanya disimpan.
 */
export async function revisiHitungan({ countId, productId, counted, alasan }) {
  const { data, error } = await supabase.rpc('revisi_hitungan_opname', {
    p_count: countId,
    p_product: productId,
    p_counted: counted,
    p_alasan: alasan
  });
  if (error) throw new Error(error.message ?? String(error));
  return Number(data ?? 0);
}

/**
 * ADMIN SAJA. Buang satu baris hitungan dari sesi yang sudah ditutup.
 *
 * Stok bahan itu kembali ke angka SEBELUM opname — bukan ke nol. Barisnya
 * tidak dihapus, hanya ditandai.
 */
export async function hapusHitungan({ countId, productId, alasan }) {
  const { data, error } = await supabase.rpc('hapus_hitungan_opname', {
    p_count: countId,
    p_product: productId,
    p_alasan: alasan
  });
  if (error) throw new Error(error.message ?? String(error));
  return Number(data ?? 0);
}

/** Isi satu sesi, lengkap dengan nama produk & penghitungnya. */
export async function itemOpname(countId) {
  if (!countId) return [];
  return ambilSemua((dari, sampai) =>
    supabase
      .from('stock_count_items')
      .select(
        // `revisi`, `dibuang_at` & kawannya WAJIB ikut diminta (0155).
        //
        // Kolom yang tidak diminta terbaca sebagai TIDAK ADA — bukan sebagai
        // galat. Tanpa `dibuang_at`, `itemTerpakai` tidak menyaring apa pun dan
        // baris yang hitungannya sudah dicabut dari stok ikut masuk Nilai
        // Opname, yaitu angka stok akhir di laporan COGS. Tanpa `revisi`,
        // kolom Dihitung berhenti menulis "(semula …)" dan laporan yang sudah
        // berubah terlihat seperti laporan yang tidak pernah disentuh.
        'product_id, system_qty, counted_qty, counted_at, sebelumnya, notes, revisi, dibuang_at, dibuang_alasan, products(name, base_unit, category), penghitung:user_profiles!counted_by(full_name), pembuang:user_profiles!dibuang_by(full_name)',
        { count: 'exact' }
      )
      .eq('count_id', countId)
      .range(dari, sampai)
  );
}

/** Riwayat sesi opname sebuah BU, terbaru dulu. */
export async function riwayatOpname(businessUnitId, { outletId = null, dateFrom = null, dateTo = null } = {}) {
  return ambilSemua((dari, sampai) => {
    let q = supabase
      .from('stock_counts')
      .select(
        // `closed_at` dipakai memutuskan sesi mana yang TERAKHIR di sebuah
        // outlet (0155) — bukan cuma untuk ditampilkan. Tanpa kolom itu,
        // `bolehRevisiOpname` membandingkan undefined dengan undefined dan
        // menyimpulkan tidak ada yang lebih baru, lalu menawarkan revisi pada
        // sesi yang angkanya sudah tergantikan hitungan fisik sesudahnya.
        // `cakupan` (0200) IKUT DIAMBIL, dan itu bukan hiasan: dua sesi yang
        // terlihat sama di daftar ini bisa berarti hal yang berlawanan —
        // "beginilah seluruh isi gudang" vs "tiga bahan ini saja yang saya
        // periksa". Orang yang menelusuri susut enam bulan kemudian tidak
        // punya cara lain untuk membedakannya.
        'id, code, count_date, status, cakupan, notes, outlet_id, opened_at, closed_at, direvisi_at, outlets!outlet_id(name), pembuka:user_profiles!opened_by(full_name), penutup:user_profiles!closed_by(full_name), perevisi:user_profiles!direvisi_by(full_name)',
        { count: 'exact' }
      )
      .eq('business_unit_id', businessUnitId)
      .order('count_date', { ascending: false })
      .order('opened_at', { ascending: false });
    if (outletId) q = q.eq('outlet_id', outletId);
    if (dateFrom) q = q.gte('count_date', dateFrom);
    if (dateTo) q = q.lte('count_date', dateTo);
    return q.range(dari, sampai);
  });
}
