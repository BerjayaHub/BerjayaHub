/**
 * DAFTAR PILIHAN SUB-KATEGORI untuk Setelan Order Sayur.
 *
 *   "saya ingin model dropdown untuk pemilihan sub kategori, dan tetap bisa
 *    lebih dari 1 sub kategori untuk memudahkan pemilihan"
 *
 * ============ MENGETIK ADALAH SUMBER KESALAHANNYA ============
 *
 * Kotak teks berkoma menuntut admin mengingat ejaan yang dipakai Master Produk.
 * "freshfood", "Fresh  Food", "fresh-food" semuanya tersimpan DENGAN SUKSES dan
 * menghasilkan daftar bahan kosong di tangan staff berjam-jam kemudian. Daftar
 * pilihan menghapus seluruh kelas kesalahan itu: yang bisa dipilih hanyalah
 * ejaan yang memang ada di produk.
 *
 * ============ TIGA HAL YANG MEMBUATNYA TIDAK BERBOHONG ============
 *
 *   1. JUMLAH BAHAN PER SUB-KATEGORI IKUT. "fresh food (24)" vs "fresh food
 *      (0)" adalah perbedaan antara setelan yang bekerja dan setelan yang
 *      terlihat bekerja. Tanpa angkanya, keduanya tampak sama persis.
 *
 *   2. PILIHAN TERSIMPAN YANG TIDAK ADA DI PRODUK TETAP MUNCUL, ditandai.
 *      Kalau ia dibuang dari daftar begitu saja, membuka layar lalu menekan
 *      Simpan tanpa menyentuh apa pun akan MENGHAPUSNYA diam-diam — dan
 *      penyebab paling wajarnya justru bukan salah ketik, melainkan produknya
 *      yang baru dinonaktifkan atau sub-kategorinya baru diubah di Master
 *      Produk.
 *
 *   3. PRODUK NONAKTIF TIDAK DIHITUNG tapi sub-kategorinya tetap tampil.
 *      `produk_sayur()` di server menyaring `is_active`, jadi menghitungnya di
 *      sini akan menjanjikan angka yang tidak akan pernah muncul di layar
 *      staff.
 *
 * Tidak menyentuh DOM, supaya bisa diuji tanpa browser.
 */

const teks = (v) => (v === null || v === undefined ? '' : String(v));

/** Kunci pembanding: sama dengan `lower(btrim(...))` di 0197. */
export function kunciSub(v) {
  return teks(v).trim().toLowerCase();
}

/**
 * Susun daftar pilihan dari master produk + daftar yang sudah tersimpan.
 *
 * @param {Array<{subcategory?: string, category?: string, is_active?: boolean, product_type?: string}>} products
 * @param {string[]} tersimpan sub-kategori yang sedang berlaku
 * @returns {Array<{nilai: string, kategori: string, jumlah: number, dipilih: boolean, adaDiProduk: boolean}>}
 */
export function susunPilihanSubkategori(products, tersimpan) {
  const dipilih = new Set((Array.isArray(tersimpan) ? tersimpan : []).map(kunciSub).filter(Boolean));
  const peta = new Map();

  for (const p of Array.isArray(products) ? products : []) {
    const nilai = teks(p?.subcategory).trim();
    if (!nilai) continue;
    // Produk JADI tidak pernah bisa diorder ke supplier sebagai bahan, dan
    // `produk_sayur()` juga tidak memulangkannya. Memasukkannya ke hitungan di
    // sini membuat angkanya menjanjikan bahan yang tidak akan pernah muncul.
    if (p?.product_type === 'finished') continue;

    const k = kunciSub(nilai);
    if (!peta.has(k)) {
      peta.set(k, { nilai, kategori: teks(p?.category).trim(), jumlah: 0, dipilih: dipilih.has(k), adaDiProduk: true });
    }
    // Hanya produk AKTIF yang dihitung — server menyaringnya juga.
    if (p?.is_active !== false) peta.get(k).jumlah += 1;
  }

  // Yang tersimpan tapi tidak ada di produk: tetap ditampilkan, ditandai.
  // Lihat alasan nomor 2 di kepala berkas.
  for (const t of Array.isArray(tersimpan) ? tersimpan : []) {
    const k = kunciSub(t);
    if (!k || peta.has(k)) continue;
    peta.set(k, { nilai: teks(t).trim(), kategori: '', jumlah: 0, dipilih: true, adaDiProduk: false });
  }

  return [...peta.values()].sort((a, b) => {
    // Yang sedang dipilih di atas: itu jawaban atas pertanyaan pertama yang
    // dibawa orang ke layar ini ("sekarang apa saja?"), dan daftar produk bisa
    // berisi puluhan sub-kategori.
    if (a.dipilih !== b.dipilih) return a.dipilih ? -1 : 1;
    return a.nilai.localeCompare(b.nilai, 'id');
  });
}

/**
 * Berapa bahan yang tercakup oleh pilihan sekarang — dihitung di layar,
 * SEBELUM disimpan.
 *
 * Server memulangkan angka yang sama sesudah menyimpan, dan itu terlambat
 * untuk pertanyaan "kalau aku centang ini, kena apa saja?". Angka yang berubah
 * saat dicentang adalah satu-satunya cara memilih tanpa menebak.
 */
export function jumlahBahanTerpilih(pilihan) {
  return (Array.isArray(pilihan) ? pilihan : [])
    .filter((p) => p?.dipilih)
    .reduce((t, p) => t + (Number(p?.jumlah) || 0), 0);
}

/** Kalimat ringkas untuk tombol dropdownnya. */
export function ringkasPilihan(pilihan) {
  const dipilih = (Array.isArray(pilihan) ? pilihan : []).filter((p) => p?.dipilih);
  if (!dipilih.length) return 'Belum ada sub-kategori dipilih';
  if (dipilih.length <= 2) return dipilih.map((p) => p.nilai).join(', ');
  return `${dipilih[0].nilai}, ${dipilih[1].nilai} +${dipilih.length - 2} lagi`;
}

/**
 * Peringatan yang ikut ke layar. Kosong = tidak ada yang perlu disebut.
 *
 * Kalimatnya menyebut AKIBATNYA, bukan keadaannya. "0 bahan" terbaca seperti
 * angka biasa di antara angka lain; "staff akan membuka Order Sayur dan
 * menemukan daftar kosong" tidak bisa dilewati begitu saja.
 */
export function catatanPilihan(pilihan) {
  const dipilih = (Array.isArray(pilihan) ? pilihan : []).filter((p) => p?.dipilih);
  const out = [];
  if (!dipilih.length) {
    return ['Daftar kosong = fitur Order Sayur MATI di BU ini. Outlet tidak akan bisa membuat order sayur sama sekali.'];
  }
  const hilang = dipilih.filter((p) => !p.adaDiProduk);
  if (hilang.length) {
    out.push(
      `${hilang.map((p) => `"${p.nilai}"`).join(', ')} tidak ada di Master Produk BU ini — ` +
        'mungkin ejaannya berubah, atau produknya sudah dihapus. Biarkan tercentang kalau memang masih dipakai.'
    );
  }
  const kosong = dipilih.filter((p) => p.adaDiProduk && !p.jumlah);
  if (kosong.length) {
    out.push(`${kosong.map((p) => `"${p.nilai}"`).join(', ')} tidak punya bahan aktif — tidak ada yang akan muncul dari sana.`);
  }
  if (!jumlahBahanTerpilih(pilihan)) {
    out.push('Tidak ada satu pun bahan yang tercakup. Staff akan membuka Order Sayur dan menemukan daftar kosong.');
  }
  return out;
}
