/**
 * TES: selisih isi draft — apa yang BENAR-BENAR dikirim ke server.
 *
 * Yang dijaga: baris yang cuma TERLIHAT di layar tapi tidak diubah TIDAK ikut
 * dikirim. Mengirimnya sebagai upsert akan mengembalikan nilai lama ke baris
 * yang baru saja diubah HP sebelah — bug yang sama, cuma pindah dari tingkat
 * dokumen ke tingkat baris, dan jauh lebih sulit dilihat karena barisnya masih
 * ada di layar.
 */
import assert from 'node:assert/strict';
import { susunPerubahan, susunPerubahanKiriman, pesanGabung } from '../js/modules/dispatch/perubahan-draft.js';

let n = 0;
const ok = (nama) => {
  n += 1;
  console.log(`  ✔ ${nama}`);
};

const SIRUP = 'p-sirup';
const DAGING = 'p-daging';
const GULA = 'p-gula';

console.log('§1 Skenario aslinya');

// Kitchen membuka draft KOSONG, menambah daging.
const k = susunPerubahan([], [{ product_id: DAGING, qty: 5000 }]);
assert.deepEqual(k.ubah, [{ product_id: DAGING, qty: 5000 }]);
assert.deepEqual(k.hapus, []);
ok('dari daftar kosong: kirim tambahannya saja, tanpa hapus apa pun');

// Dan yang TIDAK dikirim itulah intinya: sirup milik Bar tidak pernah disebut,
// jadi tidak ada yang bisa menghapusnya.
assert.ok(!k.ubah.some((x) => x.product_id === SIRUP));
assert.ok(!k.hapus.includes(SIRUP));
ok('sirup milik HP sebelah tidak ikut disebut sama sekali');

console.log('\n§2 Baris yang cuma terlihat, tidak disentuh');

// INI yang membatalkan seluruh gunanya kalau salah.
//
// Layar Kitchen memegang Sirup 2000 (dimuat tadi) dan ia cuma menambah gula.
// Sirupnya TIDAK boleh ikut — kalau ikut, ia akan mengembalikan sirup ke 2000
// padahal Bar baru saja menaikkannya ke 3000.
const awal = [{ product_id: SIRUP, qty: 2000 }];
const sekarang = [
  { product_id: SIRUP, qty: 2000 },
  { product_id: GULA, qty: 500 }
];
const s = susunPerubahan(awal, sekarang);
assert.deepEqual(s.ubah, [{ product_id: GULA, qty: 500 }]);
assert.deepEqual(s.hapus, []);
ok('INTI: baris yang nilainya tidak berubah TIDAK dikirim');

// Tidak ada yang berubah sama sekali -> tidak ada yang dikirim.
const diam = susunPerubahan(awal, [{ product_id: SIRUP, qty: 2000 }]);
assert.deepEqual(diam.ubah, []);
assert.deepEqual(diam.hapus, []);
assert.equal(diam.adaPerubahan, false);
ok('membuka lalu menyimpan tanpa mengubah apa pun tidak mengirim apa pun');

// Angka yang sama tapi bertipe string tetap dianggap sama — kotak isian HTML
// mengembalikan string, sementara yang dimuat dari database berupa angka.
const tipe = susunPerubahan([{ product_id: SIRUP, qty: 2000 }], [{ product_id: SIRUP, qty: '2000' }]);
assert.deepEqual(tipe.ubah, []);
ok('"2000" dari kotak isian tidak dikira berbeda dari 2000 milik database');

console.log('\n§3 Yang benar-benar berubah');

const naik = susunPerubahan([{ product_id: SIRUP, qty: 2000 }], [{ product_id: SIRUP, qty: 3000 }]);
assert.deepEqual(naik.ubah, [{ product_id: SIRUP, qty: 3000 }]);
ok('jumlah yang diubah ikut dikirim');

console.log('\n§4 Menghapus disebut eksplisit');

const hapus = susunPerubahan(
  [
    { product_id: SIRUP, qty: 2000 },
    { product_id: DAGING, qty: 5000 }
  ],
  [{ product_id: DAGING, qty: 5000 }]
);
assert.deepEqual(hapus.hapus, [SIRUP]);
assert.deepEqual(hapus.ubah, []);
ok('baris yang dibuang dari layar masuk daftar hapus');

// Kalau "tidak disebut" berarti "jangan sentuh", maka menghapus TIDAK bisa
// dinyatakan dengan cara menghilangkannya begitu saja — dan itulah sebabnya
// daftar hapus ada. Aturan yang sama dengan `dicek_qty` di 0142.
const hapusSemua = susunPerubahan([{ product_id: SIRUP, qty: 1 }, { product_id: GULA, qty: 2 }], []);
assert.deepEqual(hapusSemua.hapus.sort(), [GULA, SIRUP].sort());
ok('mengosongkan seluruh daftar menyebut semuanya, bukan mengirim daftar kosong');

// Hapus lalu tambah lagi produk yang sama sebelum menyimpan: yang menang
// "ubah", bukan "hapus" — dan servernya memang menghapus dulu baru mengisi.
const balik = susunPerubahan([{ product_id: SIRUP, qty: 2000 }], [{ product_id: SIRUP, qty: 2000 }]);
assert.deepEqual(balik.hapus, []);
ok('menghapus lalu menambahkannya kembali = tidak ada perubahan');

console.log('\n§5 Qty nol & masukan aneh');

// Di draft order, nol tidak punya arti: "pesan 0 sirup" sama dengan tidak
// memesannya. (Berbeda dari surat jalan, tempat "dikirim 0" adalah jawaban.)
const nol = susunPerubahan([{ product_id: SIRUP, qty: 2000 }], [{ product_id: SIRUP, qty: 0 }]);
assert.deepEqual(nol.hapus, [SIRUP]);
assert.deepEqual(nol.ubah, []);
ok('qty diubah jadi 0 berarti dihapus, bukan disimpan sebagai baris nol');

const kosong = susunPerubahan([], [{ product_id: SIRUP, qty: '' }, { product_id: '', qty: 5 }, { product_id: GULA, qty: null }]);
assert.deepEqual(kosong.ubah, []);
assert.deepEqual(kosong.hapus, []);
ok('baris tanpa id atau tanpa qty dilewati — bukan dikirim sebagai nol');

assert.deepEqual(susunPerubahan(null, null), { ubah: [], hapus: [], adaPerubahan: false });
assert.deepEqual(susunPerubahan(undefined, undefined), { ubah: [], hapus: [], adaPerubahan: false });
ok('masukan null/undefined tidak melempar');

// `Number('')` dan `Number(null)` adalah 0, bukan NaN — kalau tidak disaring,
// keduanya lolos sebagai qty 0 dan barisnya ikut terhapus diam-diam.
const spasi = susunPerubahan([{ product_id: SIRUP, qty: 2000 }], [{ product_id: SIRUP, qty: 2000 }, { product_id: GULA, qty: '' }]);
assert.deepEqual(spasi.ubah, []);
ok('kotak jumlah yang dibiarkan kosong tidak jadi baris ber-qty nol');

console.log('\n§6 Kalimat hasilnya');

// Tanpa kalimat ini, orangnya menyimpan dua baris lalu membuka draft dan
// menemukan enam — dan tebakan pertama yang wajar adalah "aplikasinya
// menggandakan pesananku".
const pesan = pesanGabung({ diubah: 2, dihapus: 0, total: 6 }, 2);
assert.match(pesan, /2 baris disimpan/);
assert.match(pesan, /6 baris/);
assert.match(pesan, /4 dari rekanmu/);
ok('menyebut berapa yang disimpan DAN berapa yang datang dari rekan');

const sendiri = pesanGabung({ diubah: 3, dihapus: 0, total: 3 }, 3);
assert.doesNotMatch(sendiri, /rekan/);
ok('tidak menyebut rekan kalau memang tidak ada — kalimat yang selalu muncul berhenti dibaca');

assert.match(pesanGabung({ diubah: 0, dihapus: 2, total: 1 }, 0), /2 dihapus/);
assert.match(pesanGabung({ diubah: 0, dihapus: 0, total: 0 }, 0), /Tidak ada yang berubah/);
ok('penghapusan & keadaan tanpa perubahan punya kalimatnya sendiri');

assert.match(pesanGabung(null, 0), /Tidak ada yang berubah/);
assert.match(pesanGabung({}, 0), /Tidak ada yang berubah/);
ok('hasil yang tidak terbaca dari server tidak melempar');

// ===============================================================
console.log('\n§K Selisih draft KIRIMAN — nol adalah jawaban');
// ===============================================================
//
// Kasus yang dilaporkan: dua orang mengisi satu draft surat jalan, yang
// menyimpan belakangan mengembalikan baris yang baru diketik yang pertama.
{
  // Layar dibuka saat semuanya masih 0; orang ini cuma mengisi Bayam.
  const awal = [
    { product_id: 'tomat', qty: 0, keterangan: '' },
    { product_id: 'bayam', qty: 0, keterangan: '' },
    { product_id: 'cabe', qty: 0, keterangan: '' }
  ];
  const sekarang = [
    { product_id: 'tomat', qty: 0, keterangan: '' },
    { product_id: 'bayam', qty: 375, keterangan: '' },
    { product_id: 'cabe', qty: 0, keterangan: '' }
  ];
  const d = susunPerubahanKiriman(awal, sekarang);
  // INI intinya: Tomat TIDAK ikut dikirim, jadi angka yang sudah diisi orang
  // lain di server tidak tersentuh.
  assert.deepEqual(d.ubah, [{ product_id: 'bayam', qty: 375, keterangan: '' }]);
  assert.deepEqual(d.hapus, []);
  ok('§K hanya baris yang disentuh yang dikirim');
}

{
  // NOL ADALAH JAWABAN (0132): "diminta 10, dikirim 0" harus tetap tersimpan,
  // bukan dianggap baris yang dihapus.
  const d = susunPerubahanKiriman(
    [{ product_id: 'tomat', qty: 300 }],
    [{ product_id: 'tomat', qty: 0 }]
  );
  assert.deepEqual(d.ubah, [{ product_id: 'tomat', qty: 0, keterangan: '' }]);
  assert.deepEqual(d.hapus, []);
  ok('§K jumlah yang diturunkan ke nol tetap dikirim, bukan dihapus');
}

{
  // Baris yang benar-benar dibuang dari layar DISEBUT eksplisit.
  const d = susunPerubahanKiriman([{ product_id: 'a', qty: 1 }, { product_id: 'b', qty: 2 }], [{ product_id: 'a', qty: 1 }]);
  assert.deepEqual(d.ubah, []);
  assert.deepEqual(d.hapus, ['b']);
  ok('§K baris yang dibuang masuk daftar hapus');
}

{
  // Keterangan ikut disunting di draft (0157): jumlahnya sama, kalimatnya
  // baru — barisnya tetap harus terkirim.
  const d = susunPerubahanKiriman(
    [{ product_id: 'krupuk', qty: 250, keterangan: '' }],
    [{ product_id: 'krupuk', qty: 250, keterangan: 'besok' }]
  );
  assert.deepEqual(d.ubah, [{ product_id: 'krupuk', qty: 250, keterangan: 'besok' }]);
  ok('§K keterangan yang berubah ikut terkirim walau jumlahnya sama');
}

{
  const d = susunPerubahanKiriman(
    [{ product_id: 'a', qty: 5, keterangan: 'x' }],
    [{ product_id: 'a', qty: 5, keterangan: 'x' }]
  );
  assert.equal(d.adaPerubahan, false);
  ok('§K tidak ada yang berubah -> tidak ada yang dikirim');
}

{
  // Kotak yang dikosongkan = 0 ("tidak dikirim"), bukan baris yang hilang.
  const d = susunPerubahanKiriman([{ product_id: 'a', qty: 3 }], [{ product_id: 'a', qty: '' }]);
  assert.deepEqual(d.ubah, [{ product_id: 'a', qty: 0, keterangan: '' }]);
  assert.deepEqual(d.hapus, []);
  ok('§K kotak yang dikosongkan jadi 0, bukan hapus');
}

{
  const d = susunPerubahanKiriman([], [{ product_id: 'baru', qty: 12, keterangan: '' }]);
  assert.deepEqual(d.ubah, [{ product_id: 'baru', qty: 12, keterangan: '' }]);
  ok('§K barang yang ditambahkan CK ikut terkirim');
}

{
  assert.equal(susunPerubahanKiriman(null, null).adaPerubahan, false);
  ok('§K argumen kosong tidak melempar');
}

// =====================================================================
// §S ORDER SAYUR — keterangan per baris ikut dibandingkan (0198)
// =====================================================================

{
  // Bawaannya TIDAK membawa kunci `keterangan` sama sekali. Itu yang menjaga
  // order reguler: kunci yang ikut berarti "pakai nilai ini", dan nilai kosong
  // akan menimpa kalimat yang bukan urusannya.
  const d = susunPerubahan([{ product_id: 'a', qty: 1 }], [{ product_id: 'a', qty: 2 }]);
  assert.deepEqual(d.ubah, [{ product_id: 'a', qty: 2 }]);
  assert.equal('keterangan' in d.ubah[0], false);
  ok('§S order reguler tidak pernah mengirim kunci keterangan');
}

{
  // Keterangan berubah, jumlahnya TIDAK. Tanpa ini kalimat yang baru diketik
  // tidak pernah sampai ke server, dan layarnya berbunyi "tidak ada yang
  // berubah" tepat sesudah orangnya mengetiknya.
  const d = susunPerubahan(
    [{ product_id: 'a', qty: 3, keterangan: '' }],
    [{ product_id: 'a', qty: 3, keterangan: 'yang matang' }],
    { denganKeterangan: true }
  );
  assert.deepEqual(d.ubah, [{ product_id: 'a', qty: 3, keterangan: 'yang matang' }]);
  ok('§S keterangan yang berubah ikut terkirim walau jumlahnya sama');
}

{
  // Keterangan yang SENGAJA dihapus harus ikut, dengan kuncinya ada dan
  // nilainya kosong — kalau barisnya tidak dikirim, kalimat lamanya hidup lagi.
  const d = susunPerubahan(
    [{ product_id: 'a', qty: 3, keterangan: 'yang matang' }],
    [{ product_id: 'a', qty: 3, keterangan: '  ' }],
    { denganKeterangan: true }
  );
  assert.deepEqual(d.ubah, [{ product_id: 'a', qty: 3, keterangan: '' }]);
  ok('§S keterangan yang dihapus terkirim sebagai kunci kosong');
}

{
  // Baris yang CUMA TERLIHAT di layar tidak ikut — inti seluruh berkas ini,
  // dan ia harus tetap berlaku saat keterangannya ikut dibandingkan.
  const d = susunPerubahan(
    [
      { product_id: 'a', qty: 3, keterangan: 'punya rekan' },
      { product_id: 'b', qty: 1, keterangan: '' }
    ],
    [
      { product_id: 'a', qty: 3, keterangan: 'punya rekan' },
      { product_id: 'b', qty: 2, keterangan: 'yang muda' }
    ],
    { denganKeterangan: true }
  );
  assert.deepEqual(d.ubah, [{ product_id: 'b', qty: 2, keterangan: 'yang muda' }]);
  assert.deepEqual(d.hapus, []);
  ok('§S baris rekan yang tidak disentuh tetap tidak dikirim');
}

{
  // Di draft ORDER, qty 0 berarti "tidak dipesan" — berbeda dari surat jalan.
  // Keterangan tidak boleh mengubah aturan itu.
  const d = susunPerubahan(
    [{ product_id: 'a', qty: 3, keterangan: 'x' }],
    [{ product_id: 'a', qty: 0, keterangan: 'x' }],
    { denganKeterangan: true }
  );
  assert.deepEqual(d.ubah, []);
  assert.deepEqual(d.hapus, ['a']);
  ok('§S qty 0 tetap berarti hapus di draft order');
}

console.log(`\n${n} pemeriksaan selisih draft lolos. ✅`);
