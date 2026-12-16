/**
 * Laporan Penjualan per Menu — modul murni.
 *
 * Yang diuji di sini adalah hal-hal yang kalau salah menghasilkan laporan
 * yang TERLIHAT benar: margin yang menyembunyikan komisi, HPP kosong yang
 * dihitung nol sehingga menu tanpa resep tampak paling untung, dan dua kanal
 * yang digabung jadi satu harga rata-rata yang tidak pernah ada.
 */
import { ringkasPenjualanMenu, catatanPenjualanMenu } from '../js/modules/report/penjualan-menu.js';

let gagal = 0, n = 0;
const cek = (nama, dapat, harap) => {
  n++;
  if (JSON.stringify(dapat) !== JSON.stringify(harap)) {
    gagal++;
    console.error(`❌ ${nama}\n   dapat : ${JSON.stringify(dapat)}\n   harap : ${JSON.stringify(harap)}`);
  }
};
const benar = (nama, syarat, ket = '') => { n++; if (!syarat) { gagal++; console.error(`❌ ${nama}${ket ? ' — ' + ket : ''}`); } };

const OUT = 'o1', OUT2 = 'o2';
const AYAM = 'p1', CUMI = 'p2', SOSIS = 'p3';
const GO = 'k1', LANGSUNG = 'k2';

const namaOutlet = new Map([[OUT, 'CK Tangerang'], [OUT2, 'AB Sentul']]);
const namaProduk = new Map([[AYAM, 'Ayam Kecombrang'], [CUMI, 'Cumi Chan Chan'], [SOSIS, 'Sosis Bakar']]);
const namaKanal = new Map([[GO, 'GoFood'], [LANGSUNG, 'Langsung']]);
const hpp = new Map([[AYAM, 10000], [CUMI, 12000]]); // SOSIS sengaja tidak ada

const jual = (o) => ({
  outlet_id: OUT, product_id: AYAM, channel_id: LANGSUNG,
  qty: 1, revenue: 25000, komisi_amount: 0, revenue_bersih: 25000, ...o
});

// ===============================================================
console.log('§1 Satu menu, satu kanal');
// ===============================================================
const a = ringkasPenjualanMenu({
  sales: [jual({ qty: 2, revenue: 50000, revenue_bersih: 50000 })],
  namaProduk, namaOutlet, namaKanal, hpp
});
cek('§1 satu baris', a.baris.length, 1);
cek('§1 terjual', a.baris[0].qty, 2);
cek('§1 harga rata-rata', a.baris[0].hargaRata, 25000);
cek('§1 HPP = qty × biaya', a.baris[0].hpp, 20000);
cek('§1 margin = bersih − HPP', a.baris[0].margin, 30000);
cek('§1 margin % atas omzet KOTOR', a.baris[0].marginPersen, 60);

// ===============================================================
console.log('§2 Komisi masuk hitungan margin');
// ===============================================================
// Inti laporannya: menu yang sama, harga lebih tinggi di GoFood, tapi
// marginnya bisa lebih kecil karena komisi. Satu angka omzet saja tidak akan
// pernah memperlihatkan itu.
const b = ringkasPenjualanMenu({
  sales: [
    jual({ channel_id: LANGSUNG, qty: 1, revenue: 25000, komisi_amount: 0, revenue_bersih: 25000 }),
    jual({ channel_id: GO, qty: 1, revenue: 32000, komisi_amount: 6400, revenue_bersih: 25600 })
  ],
  namaProduk, namaOutlet, namaKanal, hpp
});
cek('§2 dipisah per kanal', b.baris.length, 2);
const go = b.baris.find((r) => r.kanal === 'GoFood');
const lgs = b.baris.find((r) => r.kanal === 'Langsung');
cek('§2 GoFood: omzet kotor lebih besar', go.kotor > lgs.kotor, true);
cek('§2 tapi marginnya hampir sama', go.margin, 15600);
cek('§2 dan margin %-nya justru lebih kecil', go.marginPersen < lgs.marginPersen, true);
// Kalau pembaginya omzet bersih, GoFood akan terlihat 60.9% — lebih besar
// daripada Langsung — hanya KARENA komisinya besar. Itu sebabnya pembaginya
// omzet kotor.
cek('§2 margin % GoFood dihitung dari kotor', Math.round(go.marginPersen * 10) / 10, 48.8);

// ===============================================================
console.log('§3 HPP yang tidak diketahui TIDAK jadi nol');
// ===============================================================
const c = ringkasPenjualanMenu({
  sales: [jual({ product_id: SOSIS, qty: 3, revenue: 45000, revenue_bersih: 45000 })],
  namaProduk, namaOutlet, namaKanal, hpp
});
cek('§3 marginnya dikosongkan', c.baris[0].margin, null);
cek('§3 margin %-nya juga', c.baris[0].marginPersen, null);
cek('§3 ditandai tidak lengkap', c.baris[0].hppLengkap, false);
cek('§3 namanya dilaporkan', c.tanpaHpp, ['Sosis Bakar']);
// Nol akan membuat menu tanpa resep tampak sebagai menu paling untung di
// seluruh laporan — kesalahan yang justru paling meyakinkan.
cek('§3 HPP-nya 0 tapi marginnya bukan 0', c.baris[0].hpp, 0);

// ===============================================================
console.log('§4 Total ikut jujur soal HPP yang bolong');
// ===============================================================
const d = ringkasPenjualanMenu({
  sales: [
    jual({ qty: 1, revenue: 25000, revenue_bersih: 25000 }),
    jual({ product_id: SOSIS, qty: 1, revenue: 15000, revenue_bersih: 15000 })
  ],
  namaProduk, namaOutlet, namaKanal, hpp
});
cek('§4 total omzet tetap dijumlahkan', d.total.kotor, 40000);
// Total margin MENCAKUP baris yang bisa dihitung saja — bukan dikosongkan.
// Mengosongkannya begitu satu baris kehilangan HPP membuat kolomnya selalu
// kosong dalam praktik, dan laporan yang kolomnya selalu kosong berhenti
// dibaca. Yang menjadikannya angka, bukan kebohongan: berapa baris yang
// dilewati ikut disebut.
cek('§4 total margin dari baris ber-HPP saja', d.total.margin, 15000);
cek('§4 pembaginya pun hanya omzet yang tercakup', d.total.marginPersen, 60);
cek('§4 ditandai tidak lengkap', d.total.hppLengkap, false);
cek('§4 berapa baris yang dilewati disebut', d.total.barisDilewati, 1);
cek('§4 dari berapa baris', d.total.barisTotal, 2);

// Kalau TIDAK ada satu pun baris ber-HPP, barulah marginnya kosong — tidak
// ada apa pun yang bisa dijumlahkan.
const dKosong = ringkasPenjualanMenu({
  sales: [jual({ product_id: SOSIS, qty: 1, revenue: 15000, revenue_bersih: 15000 })],
  namaProduk, namaOutlet, namaKanal, hpp
});
cek('§4 tanpa satu pun HPP: margin total kosong', dKosong.total.margin, null);

// ===============================================================
console.log('§5 Baris lama (sebelum 0204)');
// ===============================================================
const e = ringkasPenjualanMenu({
  sales: [{ outlet_id: OUT, product_id: AYAM, qty: 2, revenue: 50000 }],
  namaProduk, namaOutlet, namaKanal, hpp
});
cek('§5 kanalnya ditulis apa adanya', e.baris[0].kanal, 'Tanpa kanal');
// Menebaknya "Langsung" akan membuat rekap lama terlihat seperti penjualan di
// tempat, padahal sebagiannya justru pesanan online sebelum kanal ada.
cek('§5 bersih jatuh ke kotor', e.baris[0].bersih, 50000);
cek('§5 komisinya nol', e.baris[0].komisi, 0);
cek('§5 marginnya tetap terhitung', e.baris[0].margin, 30000);

// ===============================================================
console.log('§6 Pengelompokan & urutan');
// ===============================================================
const f = ringkasPenjualanMenu({
  sales: [
    jual({ outlet_id: OUT, product_id: AYAM, qty: 1, revenue: 25000, revenue_bersih: 25000 }),
    jual({ outlet_id: OUT2, product_id: AYAM, qty: 1, revenue: 25000, revenue_bersih: 25000 }),
    jual({ outlet_id: OUT, product_id: CUMI, qty: 10, revenue: 430000, revenue_bersih: 430000 })
  ],
  namaProduk, namaOutlet, namaKanal, hpp
});
cek('§6 outlet berbeda = baris berbeda', f.baris.length, 3);
// Terlaris di atas: laporan beraburut abjad memaksa orang memindai seluruhnya.
cek('§6 diurut dari omzet terbesar', f.baris[0].menu, 'Cumi Chan Chan');
cek('§6 total qty', f.total.qty, 12);

// ===============================================================
console.log('§7 Hal-hal yang tidak boleh melempar');
// ===============================================================
const g = ringkasPenjualanMenu();
cek('§7 tanpa argumen: kosong', g.baris.length, 0);
cek('§7 totalnya nol', g.total.kotor, 0);
const h = ringkasPenjualanMenu({ sales: [{ qty: null, revenue: undefined }] });
cek('§7 nilai kosong jadi 0', h.total.kotor, 0);
cek('§7 produk tak dikenal diberi nama', h.baris[0].menu, '(menu terhapus)');
cek('§7 qty 0 tidak membagi nol', h.baris[0].hargaRata, 0);

// ===============================================================
console.log('§8 Catatan metodologinya');
// ===============================================================
const cat = catatanPenjualanMenu({ tanpaHpp: ['Sosis Bakar'], adaTanpaKanal: true, barisDilewati: 1, barisTotal: 5 });
benar('§8 menyebut omzet tidak dihitung ulang', /tidak dihitung ulang/.test(cat));
// Tanpa kalimat ini, margin periode lampau yang bergeser akan dikira bug.
benar('§8 menyebut HPP memakai harga bahan hari ini', /harga bahan HARI INI/.test(cat));
benar('§8 menyebut menu tanpa HPP beserta namanya', /Sosis Bakar/.test(cat));
benar('§8 menjelaskan baris "Tanpa kanal"', /sebelum kanal diperkenalkan/.test(cat));
// Total yang diam-diam melewatkan baris adalah kebohongan; yang menyebutkan
// apa yang dilewatinya adalah angka.
benar('§8 menyebut cakupan margin totalnya', /mencakup 4 dari 5 baris/.test(cat), cat);
const cat2 = catatanPenjualanMenu();
benar('§8 tanpa masalah: tidak menyebut menu apa pun', !/belum punya HPP/.test(cat2));

console.log(gagal ? `\n❌ test-penjualan-menu: ${gagal}/${n} GAGAL` : `\n✅ test-penjualan-menu: ${n}/${n} lulus`);
process.exit(gagal ? 1 : 0);
