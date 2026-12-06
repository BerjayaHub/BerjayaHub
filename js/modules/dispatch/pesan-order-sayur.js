/**
 * TEKS ORDER SAYUR — yang diteruskan CK ke supplier lewat WhatsApp.
 *
 *   "CK hanya perlu tarik kirim via whatsapp, dan teksnya langsung diteruskan
 *    ke whatsapp supplier"
 *
 * ============ YANG DIBACA SUPPLIER BUKAN DOKUMEN KITA ============
 *
 * Teks ini satu-satunya hal yang sampai ke supplier. Ia tidak punya kolom,
 * tidak punya tooltip, tidak bisa diklik untuk melihat rinciannya — dan yang
 * membacanya sedang di pasar jam empat pagi. Jadi yang tidak muat di satu
 * layar HP tidak akan dibaca, dan yang ambigu akan ditebak.
 *
 * Tiga keputusan yang lahir dari itu:
 *
 *   1. NAMA & JUMLAH SAJA di tiap baris, dengan SATUAN. "Tomat 3" bisa
 *      berarti tiga buah atau tiga kilo, dan tebakan yang salah baru
 *      ketahuan saat barangnya sampai.
 *   2. TANPA harga, tanpa kode internal, tanpa nama outlet tujuan. Supplier
 *      tidak perlu tahu, dan tiap baris yang tidak ia perlukan menambah
 *      peluang baris yang ia perlukan terlewat.
 *   3. CATATAN PER BARIS IKUT. Di sayur, catatan justru yang menentukan
 *      barangnya benar: "jangan terlalu matang", "yang kecil saja". Membuang
 *      catatan dari pesan yang menggantikan percakapan WA berarti
 *      mengembalikan percakapan itu.
 *
 * Tidak menyentuh DOM, supaya bisa diuji tanpa browser.
 */
import { formatNum } from '../../core/format.js';

const teks = (v) => (v === null || v === undefined ? '' : String(v));
const angka = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Satu baris pesan: "• Tomat — 3 kg (yang matang)". */
export function barisSayur(it) {
  const nama = teks(it?.nama ?? it?.name).trim() || '(tanpa nama)';
  const q = angka(it?.qty);
  // Satuannya WAJIB ikut kalau ada. Lihat alasan nomor 1 di kepala berkas.
  const satuan = teks(it?.satuan ?? it?.base_unit).trim();
  const jumlah = q === null ? '-' : `${formatNum(q)}${satuan ? ` ${satuan}` : ''}`;
  const catatan = teks(it?.catatan ?? it?.keterangan).trim();
  return `• ${nama} — ${jumlah}${catatan ? ` (${catatan})` : ''}`;
}

/**
 * Susun teks utuh untuk dikirim ke supplier.
 *
 * @param {{kode?: string, outlet?: string, tanggal?: string, catatan?: string,
 *          items?: Array}} data
 */
export function orderSayurWaText(data) {
  const baris = Array.isArray(data?.items) ? data.items : [];
  const isi = baris.map(barisSayur);

  const kepala = [];
  // JUDULNYA MENYEBUT "ORDER SAYUR", bukan nomor dokumen lebih dulu.
  //
  // Yang membacanya menerima puluhan pesan sehari dari banyak pelanggan;
  // kata pertama yang terbaca di pratinjau notifikasi menentukan apakah
  // pesannya dibuka sekarang atau nanti.
  kepala.push('*ORDER SAYUR*');
  if (teks(data?.outlet).trim()) kepala.push(`Untuk: ${teks(data.outlet).trim()}`);
  if (teks(data?.tanggal).trim()) kepala.push(`Tanggal: ${teks(data.tanggal).trim()}`);
  // Nomor dokumen DI BAWAH, dan tetap ada: ia yang dipakai saat ada yang
  // perlu ditanyakan balik, dan tanpa itu percakapannya kembali jadi
  // "yang order tadi pagi itu lho".
  if (teks(data?.kode).trim()) kepala.push(`No: ${teks(data.kode).trim()}`);

  const kaki = [];
  if (teks(data?.catatan).trim()) kaki.push(`Catatan: ${teks(data.catatan).trim()}`);
  kaki.push(`Total ${isi.length} item.`);

  return [kepala.join('\n'), '', isi.length ? isi.join('\n') : '(belum ada barang)', '', kaki.join('\n')].join('\n');
}

/**
 * Ringkasan untuk ditampilkan di layar sebelum dikirim.
 *
 * Dipisah dari teksnya: yang dilihat sebelum menekan Kirim adalah "berapa
 * item, ada yang belum berjumlah?" — dan pertanyaan kedua itu tidak terjawab
 * oleh teks pesannya sendiri, karena di sana baris tanpa jumlah cuma tertulis
 * "-" di antara puluhan baris lain.
 */
export function ringkasOrderSayur(items) {
  const baris = Array.isArray(items) ? items : [];
  let tanpaQty = 0;
  let tanpaSatuan = 0;
  for (const it of baris) {
    if (angka(it?.qty) === null || angka(it?.qty) <= 0) tanpaQty += 1;
    if (!teks(it?.satuan ?? it?.base_unit).trim()) tanpaSatuan += 1;
  }
  return { item: baris.length, tanpaQty, tanpaSatuan };
}

/** Kalimat peringatan yang ikut ke layar. Kosong = tidak ada yang perlu disebut. */
export function catatanOrderSayur(r) {
  const out = [];
  if (!r || !r.item) return ['Belum ada barang yang diisi.'];
  if (r.tanpaQty) out.push(`${r.tanpaQty} barang belum berjumlah — supplier akan menebaknya.`);
  // Satuan yang hilang adalah kesalahan yang paling mahal di sini: "Tomat 3"
  // bisa tiga buah atau tiga kilo, dan yang salah tebak baru ketahuan saat
  // barangnya sampai — sudah dibeli, sudah dibayar.
  if (r.tanpaSatuan) out.push(`${r.tanpaSatuan} barang tanpa satuan — isi satuannya di Master Produk.`);
  return out;
}
