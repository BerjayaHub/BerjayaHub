/**
 * Nota penerimaan barang dari supplier (0084).
 *
 * BENTUKNYA MENGIKUTI ORDER, bukan penerimaan lama: satu kali isi, banyak
 * barang, satu nomor. Penerimaan lama menuntut satu tombol per produk —
 * padahal barang datang dalam satu nota berisi belasan item, dan sesudahnya
 * tidak ada tempat yang bisa menjawab "nota nomor berapa isinya apa saja".
 *
 * FOTO NOTA OPSIONAL DAN BISA MENYUSUL. Nota fisik sering datang beberapa jam
 * setelah barangnya; mewajibkannya berarti stok tidak tercatat sampai kertasnya
 * ada. Menambahkan foto belakangan TIDAK menuntut mengirim ulang isi notanya.
 *
 * EDIT MENGOREKSI STOK LEWAT PERGERAKAN PENYEIMBANG, bukan mengubah pergerakan
 * lama — alasan panjangnya ada di 0084. Yang penting diketahui dari sisi sini:
 * memanggil `ubahNota` dengan `items: null` hanya menyentuh kepala notanya.
 */

import { supabase } from '../../config/supabase-client.js';
import { ambilSemua } from '../../core/ambil-semua.js';
import { argumenRpc } from '../../core/rpc-args.js';
import { pesanGagalUnggah } from './pesan-unggah.js';
import { UMUR_TAUTAN_KETUK } from '../../core/tautan-foto.js';
import { compressImage } from '../../core/image-compress.js';

const BUCKET = 'receipt-photos';

/** Simpan nota baru. Mengembalikan id-nya; nomornya dibuat server. */
export async function simpanNota({ outletId, receiptDate, supplier, invoiceNo, photoPath, notes, items }) {
  const { data, error } = await supabase.rpc('simpan_nota_terima', argumenRpc({
    p_outlet: outletId,
    p_receipt_date: receiptDate || null,
    p_supplier: supplier || null,
    p_invoice_no: invoiceNo || null,
    p_photo_path: photoPath || null,
    p_notes: notes || null,
    // `line_total` = harga beli SELURUH baris, angka yang diketik orang.
    // Pembagiannya jadi harga per satuan dikerjakan server (`harga_baris_nota`,
    // 0123) supaya menyimpan dan mengedit tidak pernah memakai dua pembulatan
    // yang berbeda.
    p_items: (items ?? []).map((i) => ({ product_id: i.product_id, qty: i.qty, line_total: i.line_total ?? null }))
  }));
  if (error) throw new Error(error.message ?? String(error));
  return data;
}

/**
 * Ubah nota.
 *
 * `items` = `null` berarti JANGAN SENTUH barangnya — dipakai saat cuma
 * menambahkan foto nota yang menyusul, yang justru kasus paling sering.
 * `photoPath` = `null` berarti jangan sentuh fotonya; string kosong = hapus.
 */
export async function ubahNota(id, { receiptDate, supplier, invoiceNo, photoPath, notes, items = null }) {
  const { error } = await supabase.rpc('ubah_nota_terima', argumenRpc({
    p_id: id,
    p_receipt_date: receiptDate || null,
    // `?? null`, BUKAN `?? ''` — dan itu perbedaan yang menghapus data.
    //
    // Servernya membedakan NULL ("jangan sentuh") dari string kosong ("hapus").
    // Mengubah `undefined` jadi `''` di sini berarti tiap pemanggil yang tidak
    // menyebut sebuah kolom secara diam-diam MEMINTA kolom itu dikosongkan.
    //
    // Jalur "+ Foto" persis begitu: ia cuma mengirim `photoPath`, dan tiga
    // kolom lain — nama supplier, no. invoice, catatan — ikut terhapus. Toast
    // hijau, foto tersimpan, supplier lenyap.
    p_supplier: supplier ?? null,
    p_invoice_no: invoiceNo ?? null,
    // `?? null` DI SINI JUGA — dan ketiadaannya membunuh seluruh tombol Edit.
    //
    // ============ BUG YANG DIPERBAIKI ============
    //
    //   "Could not find the function public.ubah_nota_terima(p_id,
    //    p_invoice_no, p_items, p_notes, p_receipt_date, p_supplier)
    //    in the schema cache"
    //
    // Dialog Edit memanggil `ubahNota(id, { supplier, invoiceNo, items })` —
    // tanpa menyebut foto. `photoPath` jadi `undefined`, dan **`JSON.stringify`
    // MEMBUANG kunci yang bernilai `undefined`**. Yang sampai ke server bukan
    // tujuh argumen dengan satu berisi NULL, melainkan ENAM argumen.
    //
    // PostgREST memilih fungsi berdasarkan HIMPUNAN NAMA argumen yang dikirim.
    // Tidak ada `ubah_nota_terima` berargumen enam, jadi ia menjawab 42883 —
    // pesan yang menyebut fungsi yang tidak pernah ada, dan tidak menyinggung
    // sama sekali bahwa masalahnya satu kunci yang hilang di klien.
    //
    // Tiga kolom di atas selamat justru karena sudah ber-`?? null`. Komentar
    // panjang di atas ditulis tentang foto, dan fotonya sendiri yang terlewat.
    p_photo_path: photoPath ?? null,
    p_notes: notes ?? null,
    p_items: items === null ? null : items.map((i) => ({ product_id: i.product_id, qty: i.qty, line_total: i.line_total ?? null }))
  }));
  if (error) throw new Error(error.message ?? String(error));
}

/**
 * Riwayat nota; rentang tanggal memakai TANGGAL NOTA, bukan waktu input.
 *
 * `denganPembuat` DEFAULTNYA MATI dan itu disengaja. Nama penginput cuma
 * ditampilkan di Admin Portal; Staff App tidak memakainya sama sekali.
 *
 * Alasannya bukan penghematan query — melainkan bahwa **embed yang gagal
 * membatalkan SELURUH permintaan**. Waktu FK `created_by` masih salah menunjuk
 * `auth.users`, layar "Terima dari Supplier" di Staff App mati total sambil
 * memuat satu kolom yang tidak pernah digambar di mana pun. Meminta sesuatu
 * yang tidak dipakai bukan cuma mubazir; ia menambah cara untuk gagal.
 */
export async function riwayatNota(
  businessUnitId,
  { outletId = null, dateFrom = null, dateTo = null, denganPembuat = false } = {}
) {
  const dasar =
    'id, code, receipt_date, supplier, invoice_no, photo_path, notes, outlet_id, created_at, outlets!outlet_id(name)' +
    (denganPembuat ? ', pembuat:user_profiles!created_by(full_name)' : '');
  // Status bayarnya ikut sejak 0122; status BATAL sejak 0131.
  //
  // Digabung dalam satu kelompok yang sama dengan sengaja: kalau salah satunya
  // belum ada di server, jalur cadangan di bawah tetap menampilkan notanya —
  // tanpa status, tapi ada. Dipisah jadi dua percobaan cuma menambah satu
  // permintaan gagal untuk keuntungan yang tidak ada.
  const bayar = ', payment_status, due_date, payment_entry_id, status, alasan_batal, dibatalkan_at';

  const ambil = (kolom) =>
    ambilSemua((dari, sampai) => {
      let q = supabase
        .from('goods_receipts')
        .select(kolom, { count: 'exact' })
        .eq('business_unit_id', businessUnitId)
        .order('receipt_date', { ascending: false })
        .order('created_at', { ascending: false });
      if (outletId) q = q.eq('outlet_id', outletId);
      if (dateFrom) q = q.gte('receipt_date', dateFrom);
      if (dateTo) q = q.lte('receipt_date', dateTo);
      return q.range(dari, sampai);
    });

  try {
    return await ambil(dasar + bayar);
  } catch (e) {
    // MIGRATION 0122 BELUM DIJALANKAN -> SELURUH RIWAYAT NOTA MENGHILANG.
    //
    // Ini terjadi sungguhan. Kode yang meminta `payment_status` di-push lebih
    // dulu daripada migrationnya dijalankan; PostgREST menolak seluruh
    // permintaan karena satu kolom tidak dikenal, dan layarnya kehilangan
    // BUKAN kolom status — melainkan seluruh daftar notanya, berikut tombol
    // Lihat, Edit, dan + Foto. Yang tersisa cuma satu baris merah.
    //
    // Jeda antara push dan menjalankan migration itu wajar dan akan terjadi
    // lagi. Kolom baru tidak boleh menyandera fungsi yang sudah jalan: kalau
    // ia tidak ada, notanya tetap tampil tanpa status bayar.
    if (!/payment_status|due_date|payment_entry_id/.test(String(e?.message ?? ''))) throw e;
    return await ambil(dasar);
  }
}

/**
 * Nota + total + berapa barisnya yang belum berharga + status bayarnya (0122).
 *
 * Totalnya dihitung SERVER lewat view `nota_ringkas`, bukan di sini. Angka yang
 * sama dipakai untuk memutuskan boleh-tidaknya sebuah nota dibayar; kalau
 * klien menghitungnya sendiri, dua sumber itu cepat atau lambat menyimpang —
 * dan yang terlihat cuma pembayaran yang ditolak tanpa sebab yang jelas.
 *
 * @param {string} businessUnitId
 * @param {{outletId?: string|null, status?: 'lunas'|'belum'|null}} opsi
 */
export async function ringkasanNota(businessUnitId, { outletId = null, status = null } = {}) {
  return ambilSemua((dari, sampai) => {
    let q = supabase
      .from('nota_ringkas')
      .select('*', { count: 'exact' })
      .eq('business_unit_id', businessUnitId)
      .order('receipt_date', { ascending: false });
    if (outletId) q = q.eq('outlet_id', outletId);
    if (status) q = q.eq('payment_status', status);
    return q.range(dari, sampai);
  });
}

/**
 * Lunasi beberapa nota sekaligus dengan SATU entri kas (0122).
 *
 * `notaIds` boleh berisi banyak nota, tapi semuanya harus dari satu outlet dan
 * belum lunas. Server yang memeriksanya — kalau satu saja gagal, tidak ada yang
 * dibayar.
 *
 * @returns {Promise<string|null>} id entri kasnya, atau `null` kalau totalnya 0
 *   (nota bonus/sampel ditandai lunas tanpa memindahkan uang).
 */
export async function bayarNota({ notaIds, accountId, date, notes, sumber = 'kas' }) {
  const { data, error } = await supabase.rpc(
    'bayar_nota',
    argumenRpc({
      p_notas: notaIds,
      // `pusat` tidak menyentuh kas mana pun, jadi kantongnya memang null —
      // dan `argumenRpc` yang menjaga kuncinya tetap terkirim. Tanpa itu
      // PostgREST melihat empat argumen dan memilih pembungkus lama, yang
      // artinya "bayar dari kas" — diam-diam mengerjakan hal yang berbeda dari
      // yang dipilih orangnya di layar.
      p_account: accountId ?? null,
      p_date: date || null,
      p_notes: notes || null,
      p_sumber: sumber || 'kas'
    })
  );
  if (error) throw new Error(error.message ?? String(error));
  return data;
}

/**
 * Batalkan pembayaran — membuat entri kas BALIK, tidak menghapus yang asli.
 *
 * Berlaku untuk SELURUH pembayaran yang memuat nota ini. Kembaliannya jumlah
 * nota yang ikut dibatalkan, supaya layar bisa mengatakannya sebelum & sesudah.
 *
 * @returns {Promise<number>}
 */
export async function batalkanPembayaranNota(notaId) {
  const { data, error } = await supabase.rpc('batalkan_pembayaran_nota', { p_nota: notaId });
  if (error) throw new Error(error.message ?? String(error));
  return Number(data) || 0;
}

/**
 * Geser harga nota dari arti lama (per satuan) ke harga beli baris (0124).
 *
 * Hanya menyentuh nota yang DISEBUT. Nota yang harganya sudah benar akan rusak
 * kalau ikut digeser — `line_total` yang benar jadi dibagi jumlahnya — jadi
 * tidak ada jalur "geser semua" di sini; daftarnya selalu datang dari layar
 * yang sudah menampilkan sebelum/sesudahnya.
 *
 * @returns {Promise<number>} jumlah BARIS yang berubah
 */
export async function geserHargaNota(notaIds) {
  const { data, error } = await supabase.rpc('geser_harga_nota', { p_notas: notaIds });
  if (error) throw new Error(error.message ?? String(error));
  return Number(data) || 0;
}

/** Pasang/ubah jatuh tempo nota yang belum lunas (0122). */
export async function setJatuhTempoNota(notaId, dueDate) {
  const { error } = await supabase.rpc('set_jatuh_tempo_nota', { p_nota: notaId, p_due: dueDate || null });
  if (error) throw new Error(error.message ?? String(error));
}

/**
 * Perbaiki nota — TERMASUK yang sudah lunas (0131).
 *
 * Bedanya dengan `ubah_nota` bukan cuma izin: fungsi ini yang menyesuaikan kas
 * sebesar selisih totalnya. Memanggil `ubah_nota_terima` langsung untuk nota
 * lunas akan ditolak server, dan itu memang disengaja — perubahan nilai tanpa
 * kas yang ikut bergerak membuat buku kas dan nota bercerita berbeda.
 *
 * Mengembalikan SELISIHNYA supaya layar bisa menyebut angkanya.
 */
export async function koreksiNota({ id, receiptDate, supplier, invoiceNo, photoPath, notes, items, alasan }) {
  const { data, error } = await supabase.rpc(
    'koreksi_nota',
    argumenRpc({
      p_id: id,
      p_receipt_date: receiptDate ?? null,
      p_supplier: supplier ?? null,
      p_invoice_no: invoiceNo ?? null,
      p_photo_path: photoPath ?? null,
      p_notes: notes ?? null,
      p_items: items ?? null,
      p_alasan: alasan ?? null
    })
  );
  if (error) throw new Error(error.message ?? String(error));
  return Number(data) || 0;
}

/**
 * Batalkan nota: stok ditarik, kas dikembalikan kalau sudah dibayar.
 *
 * Notanya TIDAK dihapus. Mengembalikan total yang ditarik.
 */
export async function batalkanNota(id, alasan) {
  const { data, error } = await supabase.rpc('batalkan_nota', argumenRpc({ p_nota: id, p_alasan: alasan }));
  if (error) throw new Error(error.message ?? String(error));
  return Number(data) || 0;
}

/** Isi satu nota. */
export async function itemNota(receiptId) {
  if (!receiptId) return [];
  const { data, error } = await supabase
    // baris-terbatas: item SATU nota.
    .from('goods_receipt_items')
    .select('product_id, qty, unit_cost, line_total, notes, products(name, base_unit)')
    .eq('receipt_id', receiptId);
  if (error) throw error;
  return data ?? [];
}

/**
 * Isi BANYAK nota sekaligus — untuk ekspor satu rentang tanggal.
 *
 * ============ KENAPA BUKAN `itemNota()` DALAM PERULANGAN ============
 *
 * Sepuluh hari di satu BU sudah 43 nota. Memanggil `itemNota` per nota berarti
 * 43 permintaan berurutan; untuk sebulan penuh bisa dua ratus lebih. Yang
 * terjadi di jaringan outlet bukan "agak lambat" melainkan sebagian gagal
 * dengan timeout — dan kalau kegagalannya ditelan (`.catch(() => [])`, pola
 * yang memang sudah dipakai layar rincian), hasil ekspornya KURANG BEBERAPA
 * NOTA tanpa satu pun tanda di berkasnya.
 *
 * ============ DUA BATAS YANG DIHORMATI ============
 *
 * 1. `ambilSemua` — PostgREST memotong diam-diam di sekitar 1000 baris. Satu
 *    bulan pembelian mudah melewatinya, dan yang hilang adalah baris terakhir:
 *    tidak ada error, totalnya cuma lebih kecil.
 *
 * 2. Id-nya dipotong per 100 — daftar `in.(uuid,uuid,…)` ikut masuk URL, dan
 *    URL yang terlalu panjang ditolak server dengan 414, bukan dengan pesan
 *    yang menyebut jumlah nota.
 *
 * @param {string[]} receiptIds
 * @returns {Promise<object[]>} baris datar; `receipt_id` ikut supaya bisa
 *   dipasangkan kembali ke notanya
 */
export async function itemNotaBanyak(receiptIds) {
  const ids = [...new Set((receiptIds ?? []).filter(Boolean))];
  if (!ids.length) return [];

  const POTONG = 100;
  const hasil = [];
  for (let i = 0; i < ids.length; i += POTONG) {
    const bagian = ids.slice(i, i + POTONG);
    const baris = await ambilSemua((dari, sampai) =>
      supabase
        .from('goods_receipt_items')
        .select('receipt_id, product_id, qty, unit_cost, line_total, notes, products(name, base_unit)', { count: 'exact' })
        .in('receipt_id', bagian)
        .range(dari, sampai)
    );
    hasil.push(...baris);
  }
  return hasil;
}

/** Kolom yang cukup untuk menggambar rincian satu nota di dialog. */
const KOLOM_NOTA_RINGKAS =
  'id, code, receipt_date, supplier, invoice_no, photo_path, notes, status, alasan_batal, ' +
  'payment_status, payment_source, payment_entry_id, outlet_id, outlets!outlet_id(name)';

/**
 * Nota yang TERKAIT dengan sekumpulan entri kas.
 *
 * ============ DUA JALUR, DAN KENAPA KEDUANYA PERLU ============
 *
 *   `payment_entry_id`  — entri kas yang MELUNASI nota itu (`bayar_nota`, 0122).
 *                         Satu entri bisa melunasi beberapa nota sekaligus.
 *   `penyesuaian_nota`  — entri KOREKSI yang lahir saat isi nota berubah
 *                         sesudah dibayar, atau saat notanya dibatalkan (0131).
 *                         Entri ini TIDAK ditunjuk `payment_entry_id` mana pun.
 *
 * Memakai jalur pertama saja membuat baris "Penyesuaian nota TRM-…" di riwayat
 * kas tidak punya nota untuk dibuka — padahal nomornya tertulis di layar.
 * Kegagalannya senyap: tulisannya cuma tidak bisa diketuk.
 *
 * Id-nya dipotong per 100. Daftar `in.(uuid,uuid,…)` ikut masuk URL, dan URL
 * yang terlalu panjang ditolak server dengan 414 — galat yang tidak menyebut
 * jumlah nota sama sekali.
 *
 * @param {string[]} entryIds id `cash_entries` yang melunasi nota
 * @param {string[]} notaIds  id nota yang ditunjuk `penyesuaian_nota`
 * @returns {Promise<object[]>} baris nota, tanpa duplikat
 */
export async function notaTerkaitEntriKas(entryIds = [], notaIds = []) {
  const POTONG = 100;
  const hasil = new Map();

  const kumpulkan = async (ids, kolom) => {
    const bersih = [...new Set((ids ?? []).filter(Boolean))];
    for (let i = 0; i < bersih.length; i += POTONG) {
      const bagian = bersih.slice(i, i + POTONG);
      // ============ DIHALAMANKAN, WALAU POTONGANNYA CUMA 100 ID ============
      //
      // Untuk `kolom = 'id'` hasilnya memang tidak mungkin lebih dari 100.
      // Untuk `payment_entry_id` TIDAK: satu entri kas bisa melunasi banyak
      // nota sekaligus, jadi 100 entri bisa menarik jauh lebih banyak baris.
      // Lewat ~1.000, PostgREST memotongnya TANPA galat — nota yang terpotong
      // cuma jadi nomor yang tidak bisa diketuk, dan tidak ada yang
      // menghubungkannya dengan "datanya sudah banyak".
      try {
        const data = await ambilSemua((a, b) =>
          supabase.from('goods_receipts').select(KOLOM_NOTA_RINGKAS).in(kolom, bagian).range(a, b)
        );
        for (const n of data ?? []) hasil.set(n.id, n);
      } catch (error) {
        // Gagal SEBAGIAN tidak boleh mematikan seluruh riwayat kas. Yang hilang
        // cuma kemampuan mengetuk nomornya; angkanya tetap benar.
        console.warn('[kas] gagal mengambil nota terkait:', error?.message ?? error);
        return;
      }
    }
  };

  await kumpulkan(entryIds, 'payment_entry_id');
  await kumpulkan(notaIds, 'id');
  return [...hasil.values()];
}

/**
 * Unggah foto nota. Nama berkasnya memuat outlet & waktu supaya dua nota yang
 * diunggah bersamaan tidak saling menimpa.
 */
export async function unggahFotoNota(outletId, file) {
  if (!file) return null;
  // Tanpa outlet, path-nya jadi "undefined/…" dan kebijakan storage menolaknya
  // saat mencoba membaca folder pertama sebagai uuid — dengan pesan tentang
  // tipe data, yang tidak menyebut outlet sama sekali.
  if (!outletId) throw new Error('Outlet belum dipilih, jadi foto notanya tidak tahu harus disimpan atas nama outlet mana.');

  // ============ SATU-SATUNYA PENGUNGGAH YANG DULU TIDAK MENGOMPRES ============
  //
  // Sembilan modul lain memakai `compressImage` sejak awal; jalur ini
  // terlewat, dan akibatnya terbaca telanjang di kuota Storage:
  //
  //     receipt-photos      801 MB /  297 berkas  -> 2,7 MB per foto
  //     checklist-photos    124 MB / 2541 berkas  ->  49 KB per foto
  //     attendance-selfies  107 MB / 4133 berkas  ->  26 KB per foto
  //
  // Dua ratus sembilan puluh tujuh foto nota memakan tiga perempat kuota 1 GB,
  // sementara enam ribu foto lain cuma seperempatnya. Yang menghabiskan kuota
  // bukan jumlahnya — melainkan satu jalur yang lupa dikompres.
  //
  // Preset `bukti` (1280px, kualitas 0,78), sama dengan bukti kas: foto nota
  // berisi TULISAN — angka tagihan, nama barang, nomor nota — dan itu yang
  // dibaca orang saat ada selisih dengan supplier. Memakai preset `aktivitas`
  // (900px) akan menghemat lebih banyak dan membuat sebagian nota tidak
  // terbaca, yang berarti fotonya tidak ada gunanya disimpan sama sekali.
  //
  // `.catch(() => file)` — kalau kompresinya gagal (format aneh, peramban
  // lama), yang diunggah tetap berkas aslinya. Nota yang gagal tersimpan jauh
  // lebih mahal daripada nota yang tersimpan besar.
  const kecil = await compressImage(file, { preset: 'bukti' }).catch(() => file);
  const sumber = kecil ?? file;

  const ext = (sumber.name?.split('.').pop() ?? 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  const path = `${outletId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, sumber, { upsert: false });
  if (error) throw new Error(pesanGagalUnggah(error));
  return path;
}

/**
 * URL sementara untuk melihat foto nota.
 *
 * MELEMPAR saat gagal, tidak mengembalikan `null`.
 *
 * Versi sebelumnya menelan galatnya, dan akibatnya seluruh kegagalan foto
 * terbaca sama: yang tautannya kedaluwarsa, yang tidak berizin, dan yang cuma
 * kehilangan sinyal — ketiganya mendapat kalimat yang menuduh soal peran
 * outlet. Orang yang tautannya cuma kedaluwarsa lalu pergi meminta hak akses
 * yang sudah ia punya.
 *
 * Umurnya dari `core/tautan-foto.js`: pendek, karena tautannya dibuat tepat
 * sebelum dipakai.
 */
export async function urlFotoNota(path, expiresIn = UMUR_TAUTAN_KETUK) {
  if (!path) return null;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, expiresIn);
  if (error) throw error;
  return data?.signedUrl ?? null;
}

/**
 * Banyak tautan sekaligus — untuk EKSPOR, bukan untuk ketukan di layar.
 *
 * Umurnya panjang (1 jam, bukan `UMUR_TAUTAN_KETUK` yang pendek) dengan
 * sengaja: ekspor 50 nota berfoto butuh waktu mengunduh seluruh gambarnya, dan
 * tautan yang kedaluwarsa di tengah jalan membuat separuh laporan berisi "foto
 * gagal dimuat" tanpa sebab yang bisa ditebak siapa pun.
 *
 * Galatnya DITELAN di sini — berbeda dengan `urlFotoNota`, dan bedanya
 * disengaja. Di sana satu foto gagal berarti satu ketukan gagal, dan orangnya
 * perlu tahu sebabnya. Di sini satu foto gagal tidak boleh membatalkan ekspor
 * 50 nota; yang hilang cuma gambarnya, dan laporannya menandainya sendiri.
 */
export async function urlFotoNotaBanyak(paths, expiresIn = 3600) {
  const bersih = [...new Set((paths ?? []).filter(Boolean))];
  if (!bersih.length) return new Map();
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(bersih, expiresIn);
  if (error) {
    console.warn('[nota] gagal membuat signed URL foto nota:', error.message);
    return new Map();
  }
  return new Map((data ?? []).filter((d) => d.signedUrl && !d.error).map((d) => [d.path, d.signedUrl]));
}
