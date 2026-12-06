/**
 * TES daftar pilihan sub-kategori Order Sayur (modul murni).
 *
 * Jalankan: node tools/test-pilihan-subkategori.mjs
 */
import assert from 'node:assert/strict';
import {
  kunciSub,
  susunPilihanSubkategori,
  jumlahBahanTerpilih,
  ringkasPilihan,
  catatanPilihan
} from '../js/modules/dispatch/pilihan-subkategori.js';

let n = 0;
const ok = (nama) => {
  n++;
  console.log(`  ✔ ${nama}`);
};

const P = (nama, subcategory, extra = {}) => ({
  name: nama,
  subcategory,
  category: 'Bahan Kitchen',
  product_type: 'raw',
  is_active: true,
  ...extra
});

// =====================================================================
// §1 Menyusun daftarnya
// =====================================================================

{
  const pilihan = susunPilihanSubkategori(
    [P('Tomat', 'fresh food'), P('Bayam', 'Fresh Food'), P('Beras', 'dry goods')],
    []
  );
  // Ejaan berbeda = SATU pilihan. Kalau keduanya muncul, admin akan mencentang
  // salah satu dan mengira yang lain barang berbeda.
  assert.equal(pilihan.length, 2);
  const ff = pilihan.find((p) => kunciSub(p.nilai) === 'fresh food');
  assert.equal(ff.jumlah, 2);
  ok('§1 ejaan berbeda digabung jadi satu pilihan, jumlahnya dijumlahkan');
}

{
  const pilihan = susunPilihanSubkategori(
    [P('Tomat', 'fresh food'), P('Tomat Kering', 'fresh food', { is_active: false })],
    []
  );
  // Server menyaring `is_active`; menghitungnya di sini berarti menjanjikan
  // bahan yang tidak akan pernah muncul di layar staff.
  assert.equal(pilihan[0].jumlah, 1);
  ok('§1 produk nonaktif tidak dihitung');
}

{
  const pilihan = susunPilihanSubkategori(
    [P('Tomat', 'fresh food'), P('Salad Buah', 'fresh food', { product_type: 'finished' })],
    []
  );
  assert.equal(pilihan[0].jumlah, 1);
  ok('§1 produk jadi tidak dihitung — ia tidak pernah bisa diorder ke supplier');
}

{
  const pilihan = susunPilihanSubkategori([P('Tomat', '  '), P('Beras', null), P('Gula', 'dry goods')], []);
  assert.deepEqual(pilihan.map((p) => p.nilai), ['dry goods']);
  ok('§1 produk tanpa sub-kategori dilewati, bukan jadi pilihan kosong');
}

{
  const pilihan = susunPilihanSubkategori([P('Tomat', 'fresh food'), P('Gula', 'dry goods')], ['dry goods']);
  // Yang sedang dipilih di atas: itu jawaban atas pertanyaan pertama yang
  // dibawa orang ke layar ini.
  assert.equal(pilihan[0].nilai, 'dry goods');
  assert.equal(pilihan[0].dipilih, true);
  assert.equal(pilihan[1].dipilih, false);
  ok('§1 yang sedang dipilih berada di baris atas');
}

{
  const pilihan = susunPilihanSubkategori([P('Tomat', 'fresh food')], ['FRESH FOOD']);
  assert.equal(pilihan.length, 1);
  assert.equal(pilihan[0].dipilih, true);
  ok('§1 pencocokan pilihan tersimpan tidak peka huruf besar-kecil');
}

// =====================================================================
// §2 Yang tersimpan tapi tidak ada di Master Produk
// =====================================================================

{
  const pilihan = susunPilihanSubkategori([P('Tomat', 'fresh food')], ['fresh food', 'sayur beku']);
  const hilang = pilihan.find((p) => p.nilai === 'sayur beku');
  // INI YANG PALING MUDAH SALAH: membuangnya dari daftar membuat "buka layar
  // lalu tekan Simpan" menghapusnya diam-diam.
  assert.ok(hilang, 'pilihan tersimpan yang tidak ada di produk harus tetap muncul');
  assert.equal(hilang.dipilih, true);
  assert.equal(hilang.adaDiProduk, false);
  assert.equal(hilang.jumlah, 0);
  ok('§2 pilihan tersimpan yang hilang dari Master Produk tetap muncul & tercentang');
}

{
  const pilihan = susunPilihanSubkategori([P('Tomat', 'fresh food')], ['sayur beku']);
  const kalimat = catatanPilihan(pilihan).join(' ');
  assert.match(kalimat, /sayur beku/);
  assert.match(kalimat, /tidak ada di Master Produk/);
  ok('§2 peringatannya menyebut nama sub-kategorinya, bukan "ada yang bermasalah"');
}

// =====================================================================
// §3 Jumlah bahan terpilih
// =====================================================================

{
  const pilihan = susunPilihanSubkategori(
    [P('Tomat', 'fresh food'), P('Bayam', 'fresh food'), P('Gula', 'dry goods')],
    ['fresh food']
  );
  assert.equal(jumlahBahanTerpilih(pilihan), 2);
  pilihan.find((p) => p.nilai === 'dry goods').dipilih = true;
  assert.equal(jumlahBahanTerpilih(pilihan), 3);
  ok('§3 jumlahnya ikut berubah saat pilihan dicentang — bisa dilihat SEBELUM disimpan');
}

{
  assert.equal(jumlahBahanTerpilih(null), 0);
  assert.equal(jumlahBahanTerpilih([]), 0);
  ok('§3 argumen kosong tidak melempar');
}

// =====================================================================
// §4 Kalimat ringkas di tombolnya
// =====================================================================

{
  assert.equal(ringkasPilihan([]), 'Belum ada sub-kategori dipilih');
  ok('§4 tombol kosong mengatakan dirinya kosong, bukan diam');
}

{
  const pilihan = susunPilihanSubkategori(
    [P('a', 'satu'), P('b', 'dua'), P('c', 'tiga'), P('d', 'empat')],
    ['satu', 'dua', 'tiga', 'empat']
  );
  const r = ringkasPilihan(pilihan);
  assert.match(r, /\+2 lagi$/);
  ok('§4 pilihan banyak diringkas tanpa memanjangkan tombolnya');
}

// =====================================================================
// §5 Peringatan yang menyebut AKIBATNYA
// =====================================================================

{
  const kalimat = catatanPilihan([]).join(' ');
  assert.match(kalimat, /MATI/);
  // "0 sub-kategori" terbaca seperti angka biasa. Yang tidak bisa dilewati
  // adalah kalimat yang menyebut apa yang akan terjadi pada orangnya.
  assert.match(kalimat, /tidak akan bisa membuat order sayur/i);
  ok('§5 daftar kosong dinyatakan sebagai fitur yang MATI, bukan sebagai angka nol');
}

{
  const pilihan = susunPilihanSubkategori([P('Tomat', 'fresh food', { is_active: false })], ['fresh food']);
  const kalimat = catatanPilihan(pilihan).join(' ');
  assert.match(kalimat, /tidak punya bahan aktif/);
  assert.match(kalimat, /daftar kosong/);
  ok('§5 sub-kategori tanpa bahan aktif diperingatkan, lengkap dengan akibatnya di layar staff');
}

{
  const pilihan = susunPilihanSubkategori([P('Tomat', 'fresh food')], ['fresh food']);
  assert.deepEqual(catatanPilihan(pilihan), []);
  ok('§5 keadaan yang sehat tidak memunculkan peringatan apa pun');
}

console.log(`\n${n} pemeriksaan pilihan sub-kategori lolos. ✅`);
