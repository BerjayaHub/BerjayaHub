// =========================================================
// TEKS REKAP PENJUALAN UNTUK WHATSAPP — DIKELOMPOKKAN PER KATEGORI.
//
// Sebelumnya rekapnya satu daftar panjang urut abjad. Di outlet cafe daftarnya
// lima puluh baris lebih, dan yang memeriksanya BUKAN satu orang: dapur hanya
// peduli makanan, bar hanya peduli minuman. Daftar campur memaksa keduanya
// membaca seluruhnya dan mencocokkan sendiri mana yang bagiannya.
//
// Kategorinya diambil dari `products.category` — teks bebas yang diisi
// pemilik usaha ("Makanan", "Minuman", "Snack", "Frozen"). SENGAJA tidak
// dipaksa jadi dua kelompok makanan/minuman: BU lain memakai nama kategori
// yang berbeda, dan memetakannya di sini berarti kategori baru yang dibuat
// admin besok akan jatuh ke kelompok yang salah tanpa ada yang memberi tahu.
// =========================================================

import { formatNum, formatRupiah } from '../../core/format.js';

/**
 * Nama kelompok untuk menu yang kategorinya kosong.
 *
 * Ditulis sebagai kelompok tersendiri dan DITARUH PALING BAWAH, bukan
 * dibuang. Menu tanpa kategori tetap terjual dan tetap harus ikut dihitung —
 * yang hilang dari rekap tidak akan pernah dipertanyakan siapa pun.
 */
export const KELOMPOK_LAIN = 'Lainnya';

/** Urutan abjad gaya Indonesia, tidak peduli besar-kecil huruf. */
function bandingNama(a, b) {
  return String(a).localeCompare(String(b), 'id-ID', { sensitivity: 'base' });
}

/**
 * Susun baris rekap jadi kelompok per kategori.
 *
 * @param {Array<{nama: string, kategori?: string, qty: number, revenue: number}>} items
 * @returns {Array<{kategori: string, baris: Array<{nama: string, qty: number, revenue: number}>, qty: number, revenue: number}>}
 */
export function kelompokRekap(items) {
  const peta = new Map();
  for (const it of items ?? []) {
    if (!it) continue;
    const kategori = String(it.kategori ?? '').trim() || KELOMPOK_LAIN;
    if (!peta.has(kategori)) peta.set(kategori, { kategori, baris: [], qty: 0, revenue: 0 });
    const grup = peta.get(kategori);
    const qty = Number(it.qty) || 0;
    const revenue = Number(it.revenue) || 0;
    grup.baris.push({ nama: String(it.nama ?? '-'), qty, revenue });
    grup.qty += qty;
    grup.revenue += revenue;
  }

  const grup = [...peta.values()];
  for (const g of grup) g.baris.sort((a, b) => bandingNama(a.nama, b.nama));
  grup.sort((a, b) => {
    // "Lainnya" selalu paling bawah, walau abjadnya jatuh di tengah.
    if (a.kategori === KELOMPOK_LAIN) return 1;
    if (b.kategori === KELOMPOK_LAIN) return -1;
    return bandingNama(a.kategori, b.kategori);
  });
  return grup;
}

/**
 * Teks rekap siap tempel ke WhatsApp.
 *
 * Totalnya dihitung dari `items` yang sama dengan yang dicetak, BUKAN diterima
 * sebagai parameter. Total yang datang dari perhitungan lain adalah total yang
 * suatu hari tidak cocok dengan daftar di atasnya — dan yang membaca rekap
 * tidak punya cara menebak mana dari keduanya yang benar.
 *
 * @param {{outlet: string, tanggalTeks: string, items: Array<{nama: string, kategori?: string, qty: number, revenue: number}>}} arg
 * @returns {string}
 */
export function teksRekapWa({ outlet, tanggalTeks, items }) {
  const grup = kelompokRekap(items);
  const baris = [`*Rekap Penjualan — ${outlet ?? '-'}*`, String(tanggalTeks ?? '')];

  let qtyTotal = 0;
  let omzetTotal = 0;
  for (const g of grup) {
    qtyTotal += g.qty;
    omzetTotal += g.revenue;
    baris.push('', `${g.kategori} :`);
    for (const b of g.baris) baris.push(`• ${b.nama}: ${formatNum(b.qty)} — ${formatRupiah(b.revenue)}`);
  }

  baris.push('', `Total terjual: ${formatNum(qtyTotal)} menu`, `*Total omzet: ${formatRupiah(omzetTotal)}*`);
  // DIGABUNG TANPA filter(Boolean). Baris kosong di sini DISENGAJA — itulah
  // yang memisahkan satu kelompok dari kelompok berikutnya. Menyaringnya
  // (kebiasaan yang sudah pernah merusak pesan cuti) membuat seluruh rekap
  // menempel jadi satu blok.
  return baris.join('\n');
}
