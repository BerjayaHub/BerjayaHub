/**
 * ATURAN TANGGAL DI LAYAR PENJUALAN STAFF.
 *
 *   "ini penjualan kemarin, hubungannya sama stock hari ini"
 *
 * ============ KENAPA TANGGALNYA DULU TIDAK BISA DIPILIH ============
 *
 * Layar ini mengunci tanggalnya ke hari ini sejak awal, dan itu keputusan yang
 * masuk akal: ia dipakai staff sambil menutup shift, dan tanggal yang bebas
 * adalah cara tercepat sehari penuh penjualan mendarat di bulan yang salah —
 * lengkap dengan potongan stoknya.
 *
 * Yang tidak diperhitungkan: "lupa input kemarin" itu kejadian biasa, dan
 * tanpa pilihan tanggal ia tidak punya jalan sama sekali di Staff App. Yang
 * tersisa adalah dialog susulan di Admin Portal — satu dialog per menu. Untuk
 * tiga puluh tiga menu, itu bukan jalan keluar; itu alasan orang menyerah dan
 * mencatatnya di tanggal yang salah.
 *
 * ============ JADI BATASNYA, BUKAN LARANGANNYA ============
 *
 * Tiga hari menutup kasus yang nyata (lupa semalam, libur akhir pekan) dan
 * tetap menutup yang berbahaya (salah ketik tahun, salah pilih bulan). Yang
 * lebih lama dari tiga hari memang pantas lewat Admin Portal: pada jarak itu
 * ia bukan lagi "lupa semalam", dan pantas meninggalkan jejak siapa yang
 * memutuskan serta alasannya.
 *
 * Tidak menyentuh DOM, supaya aturannya bisa diuji tanpa browser.
 */

/** Berapa hari ke belakang yang masih boleh dipilih staff sendiri. */
export const BATAS_MUNDUR_HARI = 3;

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Tanggal `n` hari sebelum `hariIni` (YYYY-MM-DD), dihitung di UTC. */
export function mundurHari(hariIni, n) {
  if (!ISO.test(String(hariIni ?? ''))) return null;
  const d = new Date(`${hariIni}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

/** Selisih hari (hariIni − tanggal). Negatif berarti tanggalnya di masa depan. */
export function selisihHari(hariIni, tanggal) {
  if (!ISO.test(String(hariIni ?? '')) || !ISO.test(String(tanggal ?? ''))) return null;
  return Math.round((new Date(`${hariIni}T00:00:00Z`) - new Date(`${tanggal}T00:00:00Z`)) / 86400000);
}

/**
 * Boleh tidak tanggal ini dipakai staff?
 *
 * @returns {{boleh: boolean, alasan: string}} `alasan` kosong kalau boleh.
 */
export function bolehPilihTanggal(hariIni, tanggal, { batas = BATAS_MUNDUR_HARI } = {}) {
  if (!ISO.test(String(tanggal ?? ''))) {
    return { boleh: false, alasan: 'Tanggalnya tidak terbaca. Pilih dari kalender.' };
  }
  const selisih = selisihHari(hariIni, tanggal);
  // MASA DEPAN DITOLAK TERPISAH, dengan kalimatnya sendiri.
  //
  // Ia hampir selalu salah ketik, bukan maksud — dan menggabungkannya ke
  // kalimat "maksimal 3 hari ke belakang" membuat orangnya mencari-cari
  // kesalahan yang tidak ada di tempat yang ditunjuk.
  if (selisih < 0) {
    return { boleh: false, alasan: 'Tanggalnya di masa depan. Penjualan hanya bisa dicatat untuk hari ini atau sebelumnya.' };
  }
  if (selisih > batas) {
    return {
      boleh: false,
      alasan: `Lebih dari ${batas} hari ke belakang. Yang selama itu dicatat lewat Admin Portal > Penjualan > "Catat penjualan yang terlewat", supaya ada alasan & jejaknya.`
    };
  }
  return { boleh: true, alasan: '' };
}

/**
 * Kalimat penanda di layar. Kosong = tanggalnya hari ini, tidak perlu apa-apa.
 *
 * Peringatan yang muncul setiap hari berhenti dibaca dalam seminggu. Ini hanya
 * muncul pada keadaan yang memang jarang, dan karena itu ia masih berarti saat
 * muncul.
 */
export function pesanTanggal(hariIni, tanggal) {
  const selisih = selisihHari(hariIni, tanggal);
  if (selisih === null || selisih === 0) return '';
  if (selisih < 0) return 'Tanggalnya di masa depan — periksa lagi sebelum menyimpan.';
  return `${selisih} hari yang lalu, bukan hari ini. Omzet dan potongan stoknya akan tercatat di tanggal itu.`;
}
