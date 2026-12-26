/**
 * TEKS REKAP PENJUALAN UNTUK WHATSAPP — PENGELOMPOKAN PER KATEGORI.
 *
 * Rekap ini dibaca orang yang BUKAN pembuatnya: dapur mencocokkan bagian
 * makanan, bar mencocokkan bagian minuman. Kegagalannya tidak berupa galat —
 * satu menu yang jatuh ke kelompok yang salah, atau total yang tidak cocok
 * dengan daftar di atasnya, akan diperdebatkan sebagai "datanya salah"
 * berhari-hari sebelum ada yang curiga pada teksnya.
 *
 * Jalankan: node tools/test-rekap-wa.mjs
 */
const { kelompokRekap, teksRekapWa, KELOMPOK_LAIN } = await import('../js/modules/sales/rekap-wa.js');

let gagal = 0;
const cek = (nama, dapat, harap) => {
  if (JSON.stringify(dapat) !== JSON.stringify(harap)) {
    gagal++;
    console.error(`❌ ${nama}\n   dapat : ${JSON.stringify(dapat)}\n   harap : ${JSON.stringify(harap)}`);
  }
};
const benar = (nama, syarat, ket = '') => {
  if (!syarat) {
    gagal++;
    console.error(`❌ ${nama}${ket ? ' — ' + ket : ''}`);
  }
};

const ITEMS = [
  { nama: 'ZUPPA SOUP', kategori: 'Makanan', qty: 5, revenue: 250000 },
  { nama: 'ICE TEA', kategori: 'Minuman', qty: 19, revenue: 323000 },
  { nama: 'AIR MINERAL', kategori: 'Minuman', qty: 5, revenue: 60000 },
  { nama: 'BISTIK AB', kategori: 'Makanan', qty: 8, revenue: 720000 },
  { nama: 'PISANG CARAMEL', kategori: 'Dessert', qty: 8, revenue: 336000 }
];

// =====================================================================
// 1. PENGELOMPOKAN
// =====================================================================
const grup = kelompokRekap(ITEMS);
cek('kelompoknya urut abjad', grup.map((g) => g.kategori), ['Dessert', 'Makanan', 'Minuman']);
cek('isi tiap kelompok urut abjad', grup.find((g) => g.kategori === 'Minuman').baris.map((b) => b.nama), [
  'AIR MINERAL',
  'ICE TEA'
]);
cek('subtotal qty per kelompok', grup.find((g) => g.kategori === 'Minuman').qty, 24);
cek('subtotal omzet per kelompok', grup.find((g) => g.kategori === 'Makanan').revenue, 970000);

// Kategori kosong TIDAK dibuang — menu tanpa kategori tetap terjual, dan yang
// hilang dari rekap tidak akan pernah dipertanyakan siapa pun.
const adaKosong = kelompokRekap([
  ...ITEMS,
  { nama: 'TITIPAN KUE', kategori: '', qty: 2, revenue: 30000 },
  { nama: 'ROKOK', qty: 1, revenue: 25000 }
]);
benar(
  'menu tanpa kategori masuk kelompok "Lainnya"',
  adaKosong.some((g) => g.kategori === KELOMPOK_LAIN && g.baris.length === 2),
  JSON.stringify(adaKosong.map((g) => [g.kategori, g.baris.length]))
);
cek('"Lainnya" selalu paling bawah', adaKosong[adaKosong.length - 1].kategori, KELOMPOK_LAIN);

// Kategori yang abjadnya jatuh di bawah "Lainnya" tidak boleh mendorongnya naik.
const setelahL = kelompokRekap([
  { nama: 'A', kategori: 'Snack', qty: 1, revenue: 1 },
  { nama: 'B', qty: 1, revenue: 1 }
]);
cek('"Lainnya" tetap di bawah walau ada kategori berhuruf S', setelahL.map((g) => g.kategori), ['Snack', KELOMPOK_LAIN]);

// Spasi di ujung nama kategori bukan kategori baru. Kategori diketik tangan di
// Master Produk, dan "Minuman " vs "Minuman" akan jadi dua blok terpisah yang
// terlihat persis sama — pembacanya akan menyimpulkan rekapnya dobel.
cek(
  'kategori dengan spasi di ujung digabung',
  kelompokRekap([
    { nama: 'A', kategori: 'Minuman', qty: 1, revenue: 1 },
    { nama: 'B', kategori: ' Minuman ', qty: 1, revenue: 1 }
  ]).length,
  1
);

cek('daftar kosong menghasilkan nol kelompok', kelompokRekap([]), []);
cek('masukan null tidak melempar', kelompokRekap(null), []);
benar(
  'entri null di tengah daftar dilewati, bukan merusak seluruh rekap',
  kelompokRekap([{ nama: 'A', kategori: 'Makanan', qty: 1, revenue: 1 }, null]).length === 1
);

// qty/revenue yang bukan angka dihitung nol, BUKAN NaN. Satu NaN mencemari
// seluruh total, dan "RpNaN" di WhatsApp membuat seluruh rekap dibuang.
const kotor = kelompokRekap([{ nama: 'A', kategori: 'Makanan', qty: undefined, revenue: 'xx' }]);
cek('qty bukan angka -> 0', kotor[0].qty, 0);
cek('revenue bukan angka -> 0', kotor[0].revenue, 0);

// =====================================================================
// 2. TEKSNYA
// =====================================================================
const teks = teksRekapWa({ outlet: 'AB Gading Serpong', tanggalTeks: 'Jumat, 25 Des', items: ITEMS });
const baris = teks.split('\n');

cek('judulnya tebal & menyebut outlet', baris[0], '*Rekap Penjualan — AB Gading Serpong*');
cek('tanggalnya di baris kedua', baris[1], 'Jumat, 25 Des');
benar('tiap kelompok punya judulnya sendiri', teks.includes('\nMinuman :\n') && teks.includes('\nMakanan :\n'), teks);

// Baris kosong antar kelompok ADALAH pemisahnya. `filter(Boolean)` pada daftar
// baris — kebiasaan yang sudah pernah merusak pesan cuti — akan membuang
// semuanya dan menempelkan seluruh rekap jadi satu blok.
benar('ada baris kosong sebelum judul kelompok', baris.includes(''), teks);
cek('baris kosong tepat sebelum "Dessert :"', baris[baris.indexOf('Dessert :') - 1], '');

cek('satu baris per menu', baris.filter((b) => b.startsWith('• ')).length, ITEMS.length);
benar('angkanya format Indonesia', teks.includes('• ICE TEA: 19 — Rp323.000'), teks);

// Total dihitung dari daftar yang sama dengan yang dicetak. Total yang datang
// dari perhitungan lain adalah total yang suatu hari tidak cocok dengan
// daftarnya — dan pembacanya tidak punya cara menebak mana yang benar.
cek('total qty', baris[baris.length - 2], 'Total terjual: 45 menu');
cek('total omzet tebal', baris[baris.length - 1], '*Total omzet: Rp1.689.000*');

const jumlahBaris = ITEMS.reduce((a, b) => a + b.qty, 0);
const jumlahOmzet = ITEMS.reduce((a, b) => a + b.revenue, 0);
benar('total qty = jumlah barisnya', teks.includes(`Total terjual: ${jumlahBaris} menu`), String(jumlahBaris));
benar('total omzet = jumlah barisnya', jumlahOmzet === 1689000, String(jumlahOmzet));

// Rekap kosong tetap menghasilkan teks yang masuk akal, bukan "undefined".
const nol = teksRekapWa({ outlet: 'X', tanggalTeks: 'Sen, 1 Jan', items: [] });
benar('rekap kosong tetap punya judul & total nol', nol.includes('Total terjual: 0 menu') && nol.includes('*Total omzet: Rp0*'), nol);
benar('rekap kosong tidak memuat "undefined"', !nol.includes('undefined'), nol);

const tanpaOutlet = teksRekapWa({ items: ITEMS });
benar('outlet/tanggal hilang tidak mencetak "undefined"', !tanpaOutlet.includes('undefined'), tanpaOutlet.slice(0, 80));

// =====================================================================
if (gagal) {
  console.error(`\n${gagal} uji gagal.`);
  process.exit(1);
}
console.log('✅ test-rekap-wa: semua uji lulus.');
