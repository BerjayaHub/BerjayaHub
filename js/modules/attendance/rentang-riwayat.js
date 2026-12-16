/* RENTANG TANGGAL RIWAYAT PRESENSI — aturan murni.
 *
 * Tanpa DOM, tanpa jaringan, supaya hal-hal yang paling mudah salah di sini
 * bisa diuji sebagai fungsi biasa. Semuanya punya sifat yang sama: kalau salah,
 * layarnya tetap tampil rapi dan tetap menampilkan tabel — hanya isinya yang
 * kurang atau lebih, dan tidak ada yang tahu kecuali kebetulan menghitung
 * ulang. Riwayat presensi adalah dasar perhitungan NBM; baris yang hilang dari
 * situ berakhir di slip gaji.
 */

/** Rentang bawaan: 30 hari terakhir, berakhir hari ini.
 *
 *  Sebulan, bukan seminggu: pertanyaan yang paling sering dibawa orang ke layar
 *  ini adalah "bulan ini saya masuk berapa hari", bukan "kemarin jam berapa" —
 *  yang kemarin masih diingatnya sendiri.
 */
export function rentangDefault(hariIni) {
  const sampai = normalTanggal(hariIni);
  const d = new Date(`${sampai}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 29); // 29, bukan 30: hari ini ikut dihitung
  return { dari: d.toISOString().slice(0, 10), sampai };
}

/** Pintasan rentang yang bisa dipilih sekali ketuk. */
export function pintasanRentang(hariIni) {
  const sampai = normalTanggal(hariIni);
  const mundur = (n) => {
    const d = new Date(`${sampai}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - (n - 1));
    return d.toISOString().slice(0, 10);
  };
  const d = new Date(`${sampai}T00:00:00Z`);
  const awalBulan = `${sampai.slice(0, 7)}-01`;
  // Bulan lalu dihitung dari hari ke-0 bulan ini, yang di JavaScript berarti
  // hari terakhir bulan sebelumnya — jadi tidak perlu tabel jumlah hari dan
  // tidak ada kasus khusus Februari kabisat.
  const akhirBulanLalu = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0));
  const awalBulanLalu = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
  return [
    { kode: '7h', label: '7 hari', dari: mundur(7), sampai },
    { kode: '30h', label: '30 hari', dari: mundur(30), sampai },
    { kode: 'bulan', label: 'Bulan ini', dari: awalBulan, sampai },
    {
      kode: 'bulan_lalu',
      label: 'Bulan lalu',
      dari: awalBulanLalu.toISOString().slice(0, 10),
      sampai: akhirBulanLalu.toISOString().slice(0, 10),
    },
  ];
}

/** Batas lebar rentang. Bukan soal selera: satu permintaan yang menarik tiga
 *  tahun presensi akan terpotong diam-diam oleh `limit` di lapisan layanan, dan
 *  tabel yang terpotong tanpa mengatakannya adalah tabel yang berbohong. */
export const MAKS_HARI = 366;

/**
 * Periksa sepasang tanggal sebelum dikirim.
 *
 * Mengembalikan `{ sah, pesan }`. Pesannya ditulis untuk dibaca staff, bukan
 * untuk dicatat di konsol.
 */
export function validasiRentang(dari, sampai) {
  if (!polaTanggal(dari) || !polaTanggal(sampai)) {
    return { sah: false, pesan: 'Tanggalnya belum lengkap.' };
  }
  if (dari > sampai) {
    // Dibandingkan sebagai teks; format YYYY-MM-DD memang urut secara teks,
    // jadi tidak perlu diubah jadi Date hanya untuk ini.
    return { sah: false, pesan: 'Tanggal awal ada setelah tanggal akhir — tukar keduanya.' };
  }
  if (selisihHari(dari, sampai) + 1 > MAKS_HARI) {
    return { sah: false, pesan: `Rentangnya terlalu panjang (maksimal ${MAKS_HARI} hari).` };
  }
  return { sah: true, pesan: '' };
}

/**
 * Ringkasan sebuah daftar riwayat.
 *
 * `belumTutup` dihitung terpisah dan TIDAK ikut ke dalam total jam: sesi tanpa
 * clock out tidak punya durasi, dan menghitungnya sebagai nol membuat total
 * jamnya terlihat benar sambil diam-diam kekurangan satu shift. Jumlahnya
 * disebutkan supaya orangnya tahu angka itu belum lengkap.
 */
export function ringkasRiwayat(baris) {
  const rows = Array.isArray(baris) ? baris : [];
  let menit = 0;
  let belumTutup = 0;
  for (const r of rows) {
    if (!r?.clock_out_at) {
      belumTutup += 1;
      continue;
    }
    const ms = new Date(r.clock_out_at) - new Date(r.clock_in_at);
    // Selisih negatif atau bukan angka (data lama yang aneh) dilewati, bukan
    // dijumlahkan: satu baris rusak tidak boleh membuat total jamnya mustahil.
    if (Number.isFinite(ms) && ms > 0) menit += Math.round(ms / 60000);
  }
  return { hari: rows.length, menit, belumTutup };
}

/** '7j 30m' — durasi untuk dibaca manusia. */
export function fmtDurasi(menit) {
  const m = Number(menit);
  if (!Number.isFinite(m) || m <= 0) return '0j';
  const j = Math.floor(m / 60);
  const sisa = m % 60;
  return sisa ? `${j}j ${sisa}m` : `${j}j`;
}

function polaTanggal(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function normalTanggal(x) {
  if (polaTanggal(x)) return x;
  const d = x instanceof Date ? x : new Date();
  return d.toISOString().slice(0, 10);
}

function selisihHari(dari, sampai) {
  return Math.round((new Date(`${sampai}T00:00:00Z`) - new Date(`${dari}T00:00:00Z`)) / 86400000);
}
