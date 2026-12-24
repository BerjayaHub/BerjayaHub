/* TANDA VERSI DI LAYAR.
 *
 * Sengaja kecil dan redup. Ia bukan informasi yang dicari orang setiap hari —
 * ia hanya perlu ADA saat seseorang bertanya "punya saya sudah yang terbaru
 * belum?", dan itu biasanya terjadi sambil menelepon admin.
 *
 * Satu-satunya saat ia menonjol adalah ketika versinya memang tertinggal, dan
 * saat itu ia berubah jadi tombol: menyebut masalahnya sekaligus menyediakan
 * jalan keluarnya di tempat yang sama. Tanda yang hanya memberi tahu "ada
 * versi baru" tanpa cara memasangnya memindahkan pekerjaan ke orang yang
 * paling tidak tahu caranya.
 */

import { VERSI, adaVersiBaru, ambilVersiServer } from './versi.js';

/**
 * Pasang tanda versi ke sebuah elemen.
 *
 * Pemeriksaan ke server TIDAK di-await: layar harus tampil sekarang. Kalau
 * servernya lambat atau mati, yang terlihat tetap versi lokalnya — bukan
 * ruang kosong yang menunggu.
 */
export function pasangTandaVersi(host) {
  if (!host) return;
  host.className = 'tanda-versi';
  host.textContent = `v${VERSI}`;
  host.title = `Versi aplikasi yang sedang berjalan: ${VERSI}`;

  ambilVersiServer().then((server) => {
    if (!host.isConnected) return;
    if (!adaVersiBaru(VERSI, server)) return;

    host.classList.add('tanda-versi-baru');
    host.innerHTML = `<button type="button" class="tanda-versi-btn">⬆️ Versi baru (${server}) — ketuk untuk muat ulang</button>`;
    host.querySelector('button').addEventListener('click', () => {
      /* Dimuat ulang dengan ALAMAT YANG BERUBAH, bukan `location.reload()`.

         `reload()` biasa masih boleh dijawab cache HTTP — yaitu cache yang
         justru menahan versi lamanya. Menambahkan parameter versi membuat
         alamatnya berbeda, sehingga peramban wajib mengambilnya lagi. */
      const u = new URL(window.location.href);
      u.searchParams.set('v', server);
      window.location.replace(u.toString());
    });
  });
}
