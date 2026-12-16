/**
 * AUDIT: Laporan Penjualan per Menu (HPP & Margin).
 *
 * ============ LAPORAN YANG SALAH TIDAK PERNAH TERLIHAT SALAH ============
 *
 * Tabel angka selalu terlihat berwibawa. Satu baris yang keliru di sini tidak
 * menimbulkan galat apa pun — ia menghasilkan keputusan: menu mana yang
 * dipertahankan, kanal mana yang ditambah, harga mana yang dinaikkan.
 *
 * Yang dijaga adalah hal-hal yang kalau hilang membuat laporannya tetap rapi
 * sambil menunjuk ke arah yang salah:
 *
 *   1. Omzet & komisi DIBACA, tidak dihitung ulang dari daftar harga.
 *   2. HPP yang tidak diketahui tidak pernah jadi nol.
 *   3. Dikelompokkan per kanal — dua harga tidak dilebur jadi satu rata-rata.
 *   4. Margin % memakai omzet KOTOR sebagai pembagi.
 *   5. Seluruh baris diambil, bukan 1.000 pertama.
 *   6. Catatan metodologinya ikut.
 */
const fs = require('fs');
const path = require('path');
const { tanpaKomentar, periksaKewarasan } = require('./lib/tanpa-komentar.cjs');

const AKAR = path.dirname(__dirname);
let gagal = 0;
const salah = (pesan) => {
  gagal++;
  console.error(`❌ ${pesan}`);
};

const baca = (rel) => {
  const p = path.join(AKAR, rel);
  if (!fs.existsSync(p)) {
    salah(`${rel} tidak ada — audit ini kehilangan sasarannya.`);
    return null;
  }
  return fs.readFileSync(p, 'utf8');
};

const bersih = (isi, rel, penanda) => {
  const kode = tanpaKomentar(isi);
  const pesan = periksaKewarasan(isi, kode, penanda);
  if (pesan) salah(`${rel}: ${pesan}`);
  return kode;
};

// ---------------------------------------------------------------
// 1. Modul murninya.
// ---------------------------------------------------------------
const relM = 'js/modules/report/penjualan-menu.js';
const isiM = baca(relM);
if (isiM) {
  const kode = bersih(isiM, relM, 'ringkasPenjualanMenu');

  // ============ HPP KOSONG ≠ NOL ============
  //
  // Nol berarti "bahannya gratis", dan margin yang lahir dari situ adalah
  // yang paling sehat di seluruh laporan: menu yang resepnya belum dibuat
  // akan tampak sebagai menu paling menguntungkan. Kesalahan yang paling
  // meyakinkan adalah yang menunjuk ke arah yang menyenangkan.
  if (!/hppLengkap = false/.test(kode) || !/margin: b\.hppLengkap \? b\.bersih - b\.hpp : null/.test(kode)) {
    salah(
      `${relM}: HPP yang tidak diketahui tidak lagi mengosongkan marginnya. Dihitung nol, menu yang resepnya belum ` +
        'dibuat akan muncul sebagai menu PALING UNTUNG di laporan — dan itu kesalahan yang paling meyakinkan.'
    );
  }
  // ============ TOTAL MENCAKUP, DAN MENYEBUTKAN CAKUPANNYA ============
  //
  // Total margin dihitung dari baris ber-HPP saja — mengosongkannya begitu
  // satu baris bolong membuat kolomnya selalu kosong dalam praktik, dan
  // laporan yang kolomnya selalu kosong berhenti dibaca. Yang menjadikannya
  // angka alih-alih kebohongan: berapa baris yang dilewati IKUT disebut, dan
  // pembagi persennya pun hanya omzet yang tercakup.
  if (!/const berHpp = baris\.filter\(\(b\) => b\.hppLengkap\)/.test(kode)) {
    salah(`${relM}: total margin tidak lagi dibatasi pada baris ber-HPP — HPP yang hilang akan terhitung nol di totalnya.`);
  }
  if (!/barisDilewati: baris\.length - berHpp\.length/.test(kode)) {
    salah(
      `${relM}: jumlah baris yang dilewati tidak dikembalikan. Total yang diam-diam melewatkan baris adalah ` +
        'kebohongan; total yang menyebutkan apa yang dilewatinya adalah angka.'
    );
  }
  if (!/marginTercakup \/ kotorTercakup/.test(kode)) {
    salah(`${relM}: margin % total memakai pembagi dari himpunan baris yang berbeda dengan pembilangnya.`);
  }
  if (!/Margin TOTAL mencakup/.test(kode)) {
    salah(`${relM}: catatan tidak menyebutkan cakupan margin totalnya — pembacanya tidak punya cara tahu ada baris yang tidak ikut.`);
  }

  // ============ MARGIN % ATAS OMZET KOTOR ============
  //
  // Dengan pembagi omzet bersih, kanal berkomisi besar justru terlihat
  // bermargin paling tinggi — karena pembaginya ikut mengecil. Dua kanal jadi
  // tidak bisa dibandingkan, padahal itu satu-satunya alasan laporan ini ada.
  if (!/\(\(b\.bersih - b\.hpp\) \/ b\.kotor\) \* 100/.test(kode)) {
    salah(
      `${relM}: margin % tidak lagi dibagi omzet KOTOR. Dibagi omzet bersih, kanal berkomisi besar akan terlihat ` +
        'bermargin paling tinggi justru karena komisinya besar.'
    );
  }

  // Dikelompokkan per (outlet, menu, kanal).
  if (!/\$\{s\?\.outlet_id \?\? ''\}\|\$\{pid \?\? ''\}\|\$\{s\?\.channel_id \?\? ''\}/.test(kode)) {
    salah(
      `${relM}: pengelompokannya tidak lagi per (outlet, menu, kanal). Satu menu yang terjual lewat dua kanal punya ` +
        'harga dan komisi berbeda — menggabungkannya menghasilkan harga rata-rata yang tidak pernah ada di menu mana pun.'
    );
  }

  // Baris lama tanpa kanal TIDAK ditebak "Langsung".
  if (/'Langsung'/.test(kode)) {
    salah(
      `${relM}: baris tanpa kanal ditebak sebagai "Langsung". Rekap lama akan terlihat seperti penjualan di tempat, ` +
        'padahal sebagiannya justru pesanan online yang tercatat sebelum kanal ada.'
    );
  }

  // Omzet dibaca, bukan dihitung ulang.
  if (/harga_outlet_aktif|selling_price/.test(kode)) {
    salah(
      `${relM}: omzet dihitung ulang dari daftar harga. Aturan 0099/0101 justru sebaliknya — harga disalin ke barisnya ` +
        'saat dicatat, supaya rekap bulan lalu tidak berubah ketika daftar harga diperbarui hari ini.'
    );
  }
}

// ---------------------------------------------------------------
// 2. Penyusun laporannya di service.
// ---------------------------------------------------------------
const relS = 'js/modules/report/report.service.js';
const isiS = baca(relS);
if (isiS) {
  const kode = bersih(isiS, relS, 'buildPenjualanMenu');

  if (!/key: 'penjualan_menu'/.test(kode)) {
    salah(`${relS}: laporannya hilang dari katalog REPORTS — tidak ada jalan membukanya dari layar.`);
  }

  const i = kode.indexOf('async function buildPenjualanMenu');
  if (i < 0) {
    salah(`${relS}: \`buildPenjualanMenu\` hilang.`);
  } else {
    const blok = kode.slice(i, i + 3000);

    // ============ SELURUH BARIS, BUKAN 1.000 PERTAMA ============
    //
    // `.limit()` memotong diam-diam: tidak ada apa pun di layar yang
    // mengatakan bahwa sebagian penjualan tidak ikut terhitung, dan totalnya
    // tetap terlihat seperti total.
    if (!/ambilSemua\(/.test(blok)) {
      salah(
        `${relS}: \`buildPenjualanMenu\` tidak memakai \`ambilSemua\`. Satu BU yang ramai melewati 1.000 baris dalam ` +
          'sebulan, dan laporan yang terpotong diam-diam lebih buruk daripada laporan yang lambat.'
      );
    }
    if (/\.limit\(/.test(blok)) {
      salah(`${relS}: ada \`.limit()\` di laporan penjualan — sebagian transaksinya akan hilang tanpa satu pun tanda.`);
    }

    // Kolom kotor DAN bersih dua-duanya ada: satu angka omzet memaksa memilih
    // antara "yang dibayar pembeli" dan "yang masuk rekening", dan pilihan
    // mana pun salah untuk separuh pembacanya.
    for (const kolom of ['Omzet kotor', 'Komisi', 'Omzet bersih', 'HPP', 'Margin']) {
      if (!new RegExp(`header: '${kolom}'`).test(blok)) {
        salah(`${relS}: kolom "${kolom}" hilang dari laporannya.`);
      }
    }

    if (!/note: catatanPenjualanMenu\(/.test(blok)) {
      salah(
        `${relS}: catatan metodologinya tidak ikut. Tanpa itu, margin periode lampau yang bergeser karena harga bahan ` +
          'berubah akan dikira kerusakan — dan laporan terlihat lebih pasti daripada yang sebenarnya.'
      );
    }
  }
}

console.log(gagal ? `\n❌ audit-penjualan-menu: ${gagal} masalah` : '\n✅ audit-penjualan-menu: bersih');
process.exit(gagal ? 1 : 0);
