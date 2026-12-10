/**
 * AUDIT: yang boleh dilipat cuma DAFTARNYA, bukan peringatannya.
 *
 * ============ KENAPA INI PERLU DIJAGA ============
 *
 *   "tampilan ini, harga yang belum diberi harga di menu, saya ingin bisa di
 *    hide dan expand"
 *
 * Permintaannya masuk akal: dua puluh tiga baris di atas layar mendorong
 * pekerjaan yang sedang dikerjakan keluar dari pandangan setiap kali halaman
 * Harga per Outlet dibuka.
 *
 * Tapi panel ini bukan informasi tambahan. Sejak 0099, menu tanpa harga
 * outlet membuat SELURUH transaksi staff ditolak — panel ini adalah daftar
 * hal yang akan menggagalkan penjualan malam nanti. Melipat seluruhnya
 * mengubah "sembunyikan daftar" jadi "sembunyikan peringatan", dan
 * perbedaannya tidak akan terlihat sampai ada staff yang tidak bisa menyimpan
 * penjualan.
 *
 * Jadi yang dijaga: jumlahnya, akibatnya, dan tombol perbaikannya tetap di
 * LUAR lipatan.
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

const REL = 'js/modules/menu/harga-outlet.admin.js';
const p = path.join(AKAR, REL);
if (!fs.existsSync(p)) {
  salah(`${REL} tidak ada — audit ini kehilangan sasarannya.`);
} else {
  const mentah = fs.readFileSync(p, 'utf8');
  const kode = tanpaKomentar(mentah);
  const pesan = periksaKewarasan(mentah, kode, ['hg-kurang-lipat']);
  if (pesan) salah(`${REL}: ${pesan}`);

  const i = kode.indexOf('function panelBelumBerharga');
  const blok = i < 0 ? '' : kode.slice(i, kode.indexOf('\n}', i));
  if (!blok) {
    salah(`${REL}: \`panelBelumBerharga\` tidak ditemukan.`);
  } else {
    if (!/<details class="lipat-daftar"/.test(blok)) {
      salah(`${REL}: daftar menu tanpa harga tidak bisa dilipat lagi — 23 baris akan mendorong tabel harganya keluar layar.`);
    }

    // ============ YANG HARUS DI LUAR LIPATAN ============
    const iDetails = blok.indexOf('<details');
    const iTutup = blok.indexOf('</details>');
    const sebelum = iDetails < 0 ? blok : blok.slice(0, iDetails);
    const didalam = iDetails < 0 || iTutup < 0 ? '' : blok.slice(iDetails, iTutup);
    const sesudah = iTutup < 0 ? '' : blok.slice(iTutup);

    for (const [pola, apa] of [
      [/\$\{tampil\.length\} menu belum punya harga/, 'jumlah menu yang belum berharga'],
      [/ditolak seluruhnya/, 'akibatnya pada penjualan staff']
    ]) {
      if (!pola.test(sebelum)) {
        salah(
          `${REL}: ${apa} tidak lagi berdiri di luar lipatan. Panel ini daftar hal yang akan MENOLAK transaksi ` +
            'staff (0099) — melipatnya mengubah "sembunyikan daftar" jadi "sembunyikan peringatan".'
        );
      }
    }
    if (/ditolak seluruhnya/.test(didalam)) {
      salah(`${REL}: kalimat akibatnya ikut masuk ke dalam lipatan.`);
    }
    // Tombol perbaikannya juga: peringatan yang jalan keluarnya ikut
    // tersembunyi menuntut dua ketukan sebelum orangnya tahu ada jalan keluar.
    if (!/hg-isi-kurang/.test(sesudah + sebelum)) {
      salah(`${REL}: tombol "Isi harga sekaligus" ikut terlipat — jalan keluarnya tidak terlihat tanpa membuka daftarnya dulu.`);
    }

    // Ringkasan di `summary` menyebut jumlahnya juga: lipatan yang cuma
    // berbunyi "Lihat daftarnya" tidak memberi alasan untuk dibuka.
    if (!/<summary>Lihat daftarnya \(\$\{tampil\.length\} menu\)<\/summary>/.test(blok)) {
      salah(`${REL}: ringkasan lipatannya tidak menyebut berapa menu di dalamnya.`);
    }
  }

  // Keadaan terbuka/tertutup DIINGAT di state: panelnya digambar ulang tiap
  // kali outlet atau kotak cari berubah, dan `<details>` yang digambar ulang
  // kembali ke bawaannya.
  if (!/daftarKurangTerbuka: false/.test(kode)) {
    salah(`${REL}: keadaan lipatan tidak disimpan di state — daftarnya akan menutup sendiri tiap kali orangnya mengetik di kotak cari.`);
  }
  if (!/state\.daftarKurangTerbuka = e\.target\.open/.test(kode)) {
    salah(`${REL}: perubahan buka/tutup tidak direkam.`);
  }
  if (!/state\.daftarKurangTerbuka \? ' open' : ''/.test(kode)) {
    salah(`${REL}: keadaan yang direkam tidak dipakai saat panelnya digambar ulang.`);
  }
}

// Gaya lipatannya ada, dan sasaran sentuhnya cukup besar untuk ibu jari.
const css = path.join(AKAR, 'css/styles.css');
if (!fs.existsSync(css)) {
  salah('css/styles.css tidak ada.');
} else {
  const isi = fs.readFileSync(css, 'utf8');
  if (!/\.lipat-daftar > summary \{/.test(isi)) {
    salah('css/styles.css: gaya `.lipat-daftar` tidak ada — lipatannya akan tampil sebagai teks kecil tanpa penanda bisa diklik.');
  }
  if (!/\.lipat-daftar\[open\] > summary::before/.test(isi)) {
    salah('css/styles.css: panah lipatan tidak berubah arah saat terbuka — tidak ada tanda apakah ia sedang terbuka atau tertutup.');
  }
}

if (gagal === 0) {
  console.log('Panel lipat: daftarnya dilipat, jumlah & akibat & tombol perbaikannya tetap terlihat, keadaannya diingat. ✅');
}
process.exit(gagal === 0 ? 0 : 1);
