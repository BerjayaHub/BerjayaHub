/* KEPALA KARTU PRESENSI — tanggal, jam besar, lokasi.
 *
 * Dipakai DUA layar: kartu Presensi di Beranda dan layar modul Presensi.
 *
 * ============ KENAPA DIPISAH, BUKAN DISALIN ============
 *
 * Keduanya menampilkan hal yang sama persis: tanggal hari ini, jam sistem, dan
 * di mana orangnya absen. Menyalin kodenya ke beranda akan bekerja sempurna
 * hari ini — dan mulai menyimpang pada perubahan pertama yang hanya disentuh di
 * satu sisi. Yang terjadi bukan galat, melainkan dua layar yang menyebut jam
 * berbeda beberapa detik, atau menulis tanggal dengan dua format. Dan orang
 * yang melihatnya tidak menyimpulkan "ada kode yang terlewat diperbarui"; ia
 * menyimpulkan bahwa jam di aplikasi ini tidak bisa dipercaya — tepat pada
 * layar yang gunanya menentukan terlambat atau tidak.
 *
 * Jadi satu definisi, dua pemakai.
 */

/** 'Senin, 14 Des 2026'. */
export function fmtTanggalPanjang(d = new Date()) {
  return d.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  });
}

/** 'HH.MM' waktu WIB.
 *
 *  Zona waktunya DIPATOK ke Asia/Jakarta, bukan diambil dari perangkat. Jam HP
 *  bisa disetel manual, dan yang menentukan terlambat atau tidak adalah jam
 *  yang dipakai sistem ini — bukan jam yang dipegang orangnya. */
export function jamWIB(d = new Date()) {
  return d
    .toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
    .replace(/[:.]/, '.');
}

function esc(s) {
  return String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}

/**
 * Kepala kartu presensi: tanggal, jam besar, lokasi, lalu satu baris keadaan.
 *
 * Jamnya BESAR dan hidup karena pertanyaan pertama orang yang membuka layar ini
 * selalu sama — "sekarang jam berapa, dan apakah saya terlambat".
 *
 * @param {string} lokasi    nama outlet (atau keterangan lokasi)
 * @param {string} chipHtml  satu baris keadaan di bawah lokasi (HTML, sudah aman)
 */
export function heroHtml({ lokasi, chipHtml = '' }) {
  return `
    <div class="att-hero">
      <div class="att-hero-tanggal"><span aria-hidden="true">📅</span> ${esc(fmtTanggalPanjang())}</div>
      <div class="att-hero-jam" id="att-jam" aria-live="off">${esc(jamWIB())}</div>
      <div class="att-hero-lokasi"><span aria-hidden="true">📍</span> ${esc(lokasi)}</div>
      ${chipHtml}
    </div>`;
}

/**
 * Menghidupkan jam di kepala kartu.
 *
 * Berhenti sendiri begitu elemennya tidak lagi ada di halaman. Tanpa itu setiap
 * penggambaran ulang meninggalkan satu interval yang terus berjalan menunjuk
 * elemen yang sudah dibuang — dan layar presensi digambar ulang setiap selesai
 * satu aksi, jadi satu shift bisa mengumpulkan puluhan di antaranya.
 */
export function hidupkanJam(root) {
  const el = root.querySelector('#att-jam');
  if (!el) return;
  const id = setInterval(() => {
    if (!el.isConnected) return clearInterval(id);
    el.textContent = jamWIB();
  }, 1000);
}
