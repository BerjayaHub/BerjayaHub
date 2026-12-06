/**
 * SELISIH ISI DRAFT — apa yang BENAR-BENAR disentuh orang ini.
 *
 * ============ KENAPA BUKAN SELURUH DAFTARNYA ============
 *
 * Draft order milik OUTLET sejak 0110: bar mengisi sirup, kitchen menambah
 * daging, ke satu nomor order yang sama. Sebelum 0145 layar mengirim SELURUH
 * daftar yang ada di layarnya, dan server menghapus isi lama lalu mengisi
 * ulang. Hasilnya, direproduksi di Postgres sungguhan:
 *
 *   10:00:03  Bar menyimpan     -> draft berisi Sirup 2000
 *   10:00:09  Kitchen menyimpan -> draft berisi Daging 5000
 *
 * Sirup milik Bar lenyap tanpa satu pun galat.
 *
 * ============ BARIS YANG CUMA TERLIHAT TIDAK IKUT DIKIRIM ============
 *
 * Ini bagian yang paling mudah terlewat, dan ia membatalkan seluruh gunanya
 * kalau salah.
 *
 * Godaannya: "kirim semua baris di layar sebagai upsert, jangan hapus apa pun".
 * Itu tetap salah. Kalau Bar mengubah Sirup dari 2000 jadi 3000 dan menyimpan,
 * sementara layar Kitchen masih memegang Sirup 2000 yang TIDAK ia sentuh, maka
 * penyimpanan Kitchen akan mengembalikannya ke 2000. Bug yang sama persis,
 * cuma pindah dari tingkat dokumen ke tingkat baris — dan jauh lebih sulit
 * dilihat karena barisnya masih ada.
 *
 * Jadi yang dikirim hanya yang NILAINYA BERBEDA dari saat panelnya dibuka.
 *
 * ============ MENGHAPUS HARUS DISEBUT EKSPLISIT ============
 *
 * Kalau baris yang tidak disebut berarti "jangan sentuh", maka menghapus tidak
 * bisa dinyatakan dengan cara menghilangkannya begitu saja. Baris yang tadinya
 * ada di layar dan sekarang tidak ada masuk ke daftar `hapus`.
 *
 * Aturan yang sama dengan `dicek_qty` di 0142: kunci yang TIDAK ADA berarti
 * "tidak saya sentuh", dan itu berbeda dari nilai yang sengaja dikosongkan.
 *
 * Tidak ada impor di berkas ini, supaya bisa diuji tanpa browser.
 */

const angka = (v) => {
  // `Number('')` dan `Number(null)` adalah 0, bukan NaN.
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const teks = (v) => (v === null || v === undefined ? '' : String(v));

/** Peta product_id -> qty, dari daftar baris apa pun. */
function petaQty(baris) {
  const peta = new Map();
  for (const b of Array.isArray(baris) ? baris : []) {
    const id = teks(b?.product_id).trim();
    if (!id) continue;
    const q = angka(b?.qty);
    // Baris ber-qty nol/kosong diperlakukan sebagai TIDAK ADA.
    //
    // Di draft order, nol tidak punya arti: "pesan 0 sirup" sama saja dengan
    // tidak memesannya. (Berbeda dengan surat jalan, tempat "diminta 10,
    // dikirim 0" adalah jawaban — lihat 0132.)
    if (q === null || q <= 0) continue;
    if (!peta.has(id)) peta.set(id, { qty: q, keterangan: teks(b?.keterangan).trim() });
  }
  return peta;
}

/**
 * Susun selisih antara isi saat panel DIBUKA dan isi di layar SEKARANG.
 *
 * @param {{product_id: string, qty: number|string}[]} awal isi saat dimuat
 * @param {{product_id: string, qty: number|string}[]} sekarang isi di layar
 * @returns {{
 *   ubah: {product_id: string, qty: number}[],
 *   hapus: string[],
 *   adaPerubahan: boolean
 * }}
 */
export function susunPerubahan(awal, sekarang, { denganKeterangan = false } = {}) {
  const lama = petaQty(awal);
  const baru = petaQty(sekarang);

  const ubah = [];
  for (const [id, b] of baru) {
    const l = lama.get(id);
    // HANYA yang berbeda. Baris yang nilainya sama persis dengan saat dimuat
    // tidak ikut — lihat catatan panjang di kepala berkas.
    //
    // `denganKeterangan` MENAMBAH satu hal yang dibandingkan, bukan mengubah
    // yang sudah ada. Order reguler tidak punya kotak keterangan di layarnya,
    // jadi membandingkannya di sana berarti membandingkan dua string kosong —
    // benar, tapi juga berarti setiap baris order reguler mulai membawa kunci
    // `keterangan` ke server dan menimpa kolom yang tidak pernah diisi
    // siapa pun. Sengaja harus diminta.
    const berubah = denganKeterangan
      ? !l || l.qty !== b.qty || l.keterangan !== b.keterangan
      : !l || l.qty !== b.qty;
    if (!berubah) continue;
    ubah.push(
      denganKeterangan
        ? // Kunci `keterangan` SELALU ikut saat barisnya dikirim: server
          // membedakan kunci yang ADA (pakai nilainya, termasuk kosong) dari
          // yang TIDAK ADA (pertahankan yang lama) — 0198. Mengirimnya tanpa
          // kunci itu membuat keterangan yang sengaja dihapus hidup lagi.
          { product_id: id, qty: b.qty, keterangan: b.keterangan }
        : { product_id: id, qty: b.qty }
    );
  }

  const hapus = [];
  for (const id of lama.keys()) {
    if (!baru.has(id)) hapus.push(id);
  }

  return { ubah, hapus, adaPerubahan: ubah.length > 0 || hapus.length > 0 };
}

/**
 * Kalimat hasil — dan ini yang membuat penggabungannya terlihat.
 *
 * Tanpa kalimat ini, orangnya menyimpan dua baris lalu membuka draft dan
 * menemukan enam. Yang empat datang dari HP sebelah, dan tidak ada apa pun di
 * layar yang menjelaskannya — jadi tebakan pertama yang wajar adalah
 * "aplikasinya menggandakan pesananku".
 *
 * @param {{diubah?: number, dihapus?: number, total?: number}} hasil dari `ubah_draft_order`
 * @param {number} dikirim banyaknya baris yang HP ini ubah
 */
export function pesanGabung(hasil, dikirim) {
  const diubah = Number(hasil?.diubah) || 0;
  const dihapus = Number(hasil?.dihapus) || 0;
  const total = Number(hasil?.total) || 0;

  const bagian = [];
  if (diubah) bagian.push(`${diubah} baris disimpan`);
  if (dihapus) bagian.push(`${dihapus} dihapus`);
  if (!bagian.length) bagian.push('Tidak ada yang berubah');

  // Baris yang ada di draft tapi bukan hasil penyimpanan ini datang dari orang
  // lain. Disebut hanya kalau memang ada — kalimat tambahan yang muncul pada
  // keadaan normal akan berhenti dibaca.
  const lain = Math.max(0, total - Math.max(diubah, 0));
  const ekor = lain > 0 ? ` Draft sekarang berisi ${total} baris, termasuk ${lain} dari rekanmu.` : '';

  return `${bagian.join(', ')}.${ekor}`;
}

// =====================================================================
// SURAT JALAN — aturannya BERBEDA dari draft order, di dua hal
// =====================================================================
//
// Fungsi di atas dipakai draft ORDER. Draft KIRIMAN tidak bisa memakainya apa
// adanya, dan menyalinnya tanpa dua perubahan ini akan menghapus data:
//
//   1. NOL ADALAH JAWABAN, bukan ketiadaan. "Diminta 10, dikirim 0" adalah
//      kalimat yang justru paling perlu dibaca outlet (0132). `petaQty` di
//      atas membuang baris ber-qty nol — dipakai di sini, setiap baris
//      "tidak dikirim" akan masuk ke daftar HAPUS dan lenyap dari surat jalan.
//
//   2. KETERANGAN PER BARIS ikut bisa disunting di draft (0157). Baris yang
//      qty-nya sama tapi keterangannya baru diketik harus tetap terkirim,
//      kalau tidak kalimat yang akan tercetak di surat jalan tidak pernah
//      sampai ke server.
//
// Sisanya sama, termasuk alasan terpentingnya: baris yang CUMA TERLIHAT di
// layar — tidak disentuh orang ini — tidak ikut dikirim, supaya penyimpanan
// satu orang tidak mengembalikan angka yang baru saja diketik orang lain.

/** Peta product_id -> {qty, keterangan}. Nol DIPERTAHANKAN. */
function petaBarisKiriman(baris) {
  const peta = new Map();
  for (const b of Array.isArray(baris) ? baris : []) {
    const id = teks(b?.product_id).trim();
    if (!id) continue;
    const q = angka(b?.qty);
    // `null` (kotak dikosongkan) dianggap 0: di surat jalan, kotak yang
    // dikosongkan berarti "tidak dikirim", bukan "baris ini hilang".
    if (peta.has(id)) continue;
    peta.set(id, { qty: q === null ? 0 : q, keterangan: teks(b?.keterangan).trim() });
  }
  return peta;
}

/**
 * Selisih isi draft KIRIMAN antara saat panel dibuka dan isi layar sekarang.
 *
 * @param {{product_id: string, qty: number|string, keterangan?: string}[]} awal
 * @param {{product_id: string, qty: number|string, keterangan?: string}[]} sekarang
 * @returns {{ubah: Array, hapus: string[], adaPerubahan: boolean}}
 */
export function susunPerubahanKiriman(awal, sekarang) {
  const lama = petaBarisKiriman(awal);
  const baru = petaBarisKiriman(sekarang);

  const ubah = [];
  for (const [id, b] of baru) {
    const l = lama.get(id);
    // Baris baru, atau jumlahnya berubah, atau keterangannya berubah.
    if (!l || l.qty !== b.qty || l.keterangan !== b.keterangan) {
      // `keterangan` SELALU ikut saat barisnya dikirim: server membedakan
      // kunci yang ADA (pakai nilainya, termasuk kosong) dari kunci yang
      // TIDAK ADA (pertahankan yang lama) — lihat 0157. Mengirim barisnya
      // tanpa kunci itu akan membuat keterangan yang sengaja dihapus hidup
      // lagi.
      ubah.push({ product_id: id, qty: b.qty, keterangan: b.keterangan });
    }
  }

  const hapus = [];
  for (const id of lama.keys()) {
    if (!baru.has(id)) hapus.push(id);
  }

  return { ubah, hapus, adaPerubahan: ubah.length > 0 || hapus.length > 0 };
}
