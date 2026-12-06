/**
 * TEKS ORDER SAYUR — tes murni.
 *
 * Yang dijaga: teks ini satu-satunya yang sampai ke supplier. Ia dibaca di
 * pasar, jam empat pagi, di layar HP — jadi yang hilang di sini tidak punya
 * tempat kedua untuk muncul.
 *
 *   §1 Satuan IKUT. "Tomat 3" bisa tiga buah atau tiga kilo.
 *   §2 Catatan per baris ikut — di sayur, justru itu yang menentukan.
 *   §3 Yang tidak perlu supplier TIDAK ikut (harga, kode internal).
 *   §4 Ringkasan menyebut yang belum berjumlah & belum bersatuan.
 *   §5 Daftar kosong & isian rusak tidak melempar.
 */
import assert from 'node:assert/strict';
import {
  barisSayur,
  orderSayurWaText,
  ringkasOrderSayur,
  catatanOrderSayur
} from '../js/modules/dispatch/pesan-order-sayur.js';

let n = 0;
const ok = (nama) => {
  n += 1;
  console.log(`  ✔ ${nama}`);
};

console.log('§1 Satuan ikut');
assert.equal(barisSayur({ nama: 'Tomat', qty: 3, satuan: 'kg' }), '• Tomat — 3 kg');
ok('§1 nama, jumlah, satuan');
assert.equal(barisSayur({ name: 'Bayam', qty: 1.5, base_unit: 'ikat' }), '• Bayam — 1,5 ikat');
ok('§1 menerima bentuk kolom dari database (name/base_unit)');
// Tanpa satuan tetap tercetak — tapi ringkasannya yang memperingatkan (§4),
// bukan barisnya yang disembunyikan: barang yang hilang dari pesan tidak
// akan dibeli sama sekali, dan itu lebih buruk daripada satuan yang ditebak.
assert.equal(barisSayur({ nama: 'Cabe', qty: 2 }), '• Cabe — 2');
ok('§1 tanpa satuan tetap muncul');

console.log('\n§2 Catatan per baris');
assert.equal(
  barisSayur({ nama: 'Tomat', qty: 3, satuan: 'kg', catatan: 'yang matang' }),
  '• Tomat — 3 kg (yang matang)'
);
ok('§2 catatan masuk ke barisnya');
assert.equal(barisSayur({ nama: 'Tomat', qty: 3, satuan: 'kg', keterangan: 'jangan lembek' }),
  '• Tomat — 3 kg (jangan lembek)');
ok('§2 `keterangan` diperlakukan sama dengan `catatan`');

console.log('\n§3 Isi pesan');
const pesan = orderSayurWaText({
  kode: 'SY-261206-A1B2',
  outlet: 'AB Gading Serpong',
  tanggal: '06 Des 2026',
  catatan: 'tolong dikirim pagi',
  items: [
    { nama: 'Tomat', qty: 3, satuan: 'kg', catatan: 'yang matang' },
    { nama: 'Bayam', qty: 10, satuan: 'ikat' }
  ]
});
assert.match(pesan, /^\*ORDER SAYUR\*/);
ok('§3 diawali judul, bukan nomor dokumen');
assert.match(pesan, /AB Gading Serpong/);
assert.match(pesan, /SY-261206-A1B2/);
assert.match(pesan, /tolong dikirim pagi/);
assert.match(pesan, /Total 2 item\./);
ok('§3 memuat outlet, nomor, catatan, dan jumlah item');
// Yang TIDAK boleh ikut: apa pun yang tidak diperlukan supplier menambah
// peluang baris yang ia perlukan terlewat.
// Polanya DIIKAT KE KATA UTUH & ke bentuk mata uang.
//
// Versi pertamanya memakai /Rp|harga|stok/i dan merah pada pesan yang
// sebenarnya benar: "Se*rp*ong" memuat "rp". Pemeriksaan yang gagal pada
// data yang sah adalah cara tes ini dimatikan orang.
assert.ok(!/Rp\s*[\d.]/.test(pesan), pesan);
assert.ok(!/\b(harga|stok|sistem|HPP)\b/i.test(pesan), pesan);
ok('§3 tanpa harga & istilah internal');

console.log('\n§4 Ringkasan & peringatannya');
const r = ringkasOrderSayur([
  { nama: 'Tomat', qty: 3, satuan: 'kg' },
  { nama: 'Bayam', qty: 0, satuan: 'ikat' },
  { nama: 'Cabe', qty: 2 }
]);
assert.deepEqual(r, { item: 3, tanpaQty: 1, tanpaSatuan: 1 });
ok('§4 menghitung yang belum berjumlah & belum bersatuan');
const ct = catatanOrderSayur(r);
assert.ok(ct.some((x) => /belum berjumlah/.test(x)));
assert.ok(ct.some((x) => /tanpa satuan/.test(x)));
ok('§4 keduanya disebut, bukan cuma salah satunya');
assert.deepEqual(catatanOrderSayur(ringkasOrderSayur([{ nama: 'Tomat', qty: 1, satuan: 'kg' }])), []);
ok('§4 yang sudah lengkap tidak diberi peringatan palsu');
assert.deepEqual(catatanOrderSayur(ringkasOrderSayur([])), ['Belum ada barang yang diisi.']);
ok('§4 daftar kosong dikatakan apa adanya');

console.log('\n§5 Isian rusak');
assert.doesNotThrow(() => orderSayurWaText());
assert.doesNotThrow(() => orderSayurWaText({ items: null }));
assert.match(orderSayurWaText({ items: [] }), /\(belum ada barang\)/);
ok('§5 tanpa argumen / daftar kosong tidak melempar');
assert.equal(barisSayur({}), '• (tanpa nama) — -');
assert.equal(barisSayur({ nama: 'X', qty: 'dua' }), '• X — -');
ok('§5 baris tanpa nama & qty bukan angka tetap terbaca');

console.log(`\n${n} pemeriksaan teks order sayur lolos. ✅`);
