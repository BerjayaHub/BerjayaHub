/* LAYAR PRESENSI — riwayat & pengingat.
 *
 * ============ APA YANG TIDAK ADA DI SINI, DAN KENAPA ============
 *
 * Tidak ada satu pun tombol absen, dan tidak ada panel jam besar. Keduanya
 * PINDAH ke kartu Presensi di Beranda (`kartu-presensi.js`).
 *
 * Alasannya datang dari rekaman layar: menekan "Absen Pulang" di Beranda
 * membuka layar ini dulu, baru kameranya muncul. Jari orangnya menyentuh satu
 * kali, tapi yang terlihat di layar persis seperti dua langkah — dan untuk
 * tindakan yang dilakukan sambil berdiri di depan outlet, langkah tambahan
 * yang tidak terlihat sebagai langkah adalah persis cara orang berhenti di
 * tengah jalan dengan presensi yang belum tercatat.
 *
 * Maka alurnya dipindah ke tempat orangnya sudah berada. Yang tersisa di sini
 * adalah dua hal yang memang tidak dilakukan sambil berjalan: melihat riwayat,
 * dan mengatur pengingat.
 *
 * Status hari ini tetap disebut — tapi sebagai satu baris kecil, bukan panel.
 * Orang yang sampai ke layar ini sudah melihat keadaannya di Beranda; mengulang
 * panel besar yang sama hanya membuat ia harus menggulir melewatinya untuk
 * sampai ke yang dicarinya.
 */
import { escapeHtml } from '../../core/ui.js';
import { getMyTodaySession, getMyOpenSession, getMyAttendanceRange, listAttendanceOutlets } from './attendance.service.js';
import { keadaanPresensi, tampilanPresensi } from './tampilan-presensi.js';
import { pushCardHtml, wirePushCard } from '../../core/push-card.js';
import { loadingHtml } from '../../core/loading.js';
import { todayWIB } from '../../core/dates.js';
import {
  rentangDefault,
  pintasanRentang,
  validasiRentang,
  ringkasRiwayat,
  fmtDurasi,
} from './rentang-riwayat.js';

export async function renderAttendancePage(container, ctx) {
  const { userId } = ctx;
  container.innerHTML = loadingHtml('Memuat riwayat presensi…');

  const hariIni = todayWIB();
  let { dari, sampai } = rentangDefault(hariIni);

  const [todaySession, sesiTerbuka, allOutlets] = await Promise.all([
    getMyTodaySession().catch(() => null),
    getMyOpenSession().catch(() => null),
    listAttendanceOutlets().catch(() => []),
  ]);
  const namaOutlet = (id) => allOutlets.find((o) => o.id === id)?.name ?? 'Outlet';

  const sesiKini = sesiTerbuka ?? todaySession ?? null;
  const rupa = tampilanPresensi(keadaanPresensi(sesiKini));

  container.innerHTML = `
    <h1>Presensi</h1>

    <!-- Status hari ini: SATU BARIS, bukan panel.
         Warnanya tetap dari tampilan-presensi.js, sumber yang sama dengan
         kartu Beranda — dua layar yang mewarnai keadaan yang sama dengan warna
         berbeda adalah dua jawaban untuk satu pertanyaan. -->
    <div class="att-status-ringkas ${rupa.kelas}">
      <span aria-hidden="true">${rupa.lencana}</span>
      <strong>${escapeHtml(rupa.judul)}</strong>
      <span class="att-status-ringkas-ket">${escapeHtml(ketStatus(sesiKini, namaOutlet))}</span>
    </div>
    <p class="att-hint" style="margin:6px 2px 18px">
      Tombol absen ada di <strong>Beranda</strong>, supaya bisa ditekan tanpa membuka layar ini dulu.
    </p>

    ${pushCardHtml({ title: 'Notifikasi Pengingat Clock In' })}

    <h2 class="riwayat-judul">Riwayat Presensi</h2>
    <div class="riwayat-filter">
      <div class="riwayat-pintasan" id="riwayat-pintasan">
        ${pintasanRentang(hariIni)
          .map(
            (p) =>
              `<button type="button" class="riwayat-chip${p.kode === '30h' ? ' aktif' : ''}"
                 data-dari="${p.dari}" data-sampai="${p.sampai}" data-kode="${p.kode}">${escapeHtml(p.label)}</button>`,
          )
          .join('')}
      </div>
      <div class="riwayat-tanggal">
        <label>Dari <input type="date" id="riwayat-dari" value="${dari}" max="${hariIni}" /></label>
        <label>Sampai <input type="date" id="riwayat-sampai" value="${sampai}" max="${hariIni}" /></label>
      </div>
      <p class="error-text" id="riwayat-galat" style="margin:0"></p>
    </div>
    <div id="riwayat-isi">${loadingHtml('Memuat…')}</div>
  `;

  wirePushCard(container, userId);

  const elIsi = container.querySelector('#riwayat-isi');
  const elGalat = container.querySelector('#riwayat-galat');
  const elDari = container.querySelector('#riwayat-dari');
  const elSampai = container.querySelector('#riwayat-sampai');

  /* Penanda "permintaan terakhir". Mengubah rentang dua kali berturut-turut
     menghasilkan dua permintaan, dan yang lebih lambat bisa tiba belakangan —
     menimpa hasil yang benar dengan hasil rentang yang sudah ditinggalkan.
     Tabelnya tetap terlihat wajar; isinya saja milik pertanyaan yang lain. */
  let permintaanKe = 0;

  async function muat() {
    const periksa = validasiRentang(elDari.value, elSampai.value);
    elGalat.textContent = periksa.sah ? '' : periksa.pesan;
    if (!periksa.sah) return;

    const saya = ++permintaanKe;
    elIsi.innerHTML = loadingHtml('Memuat…');
    try {
      const baris = await getMyAttendanceRange(elDari.value, elSampai.value);
      if (saya !== permintaanKe) return;
      elIsi.innerHTML = tabelRiwayat(baris, namaOutlet);
    } catch (e) {
      if (saya !== permintaanKe) return;
      elIsi.innerHTML = `<p class="error-text">Riwayat gagal dimuat: ${escapeHtml(e?.message ?? String(e))}</p>`;
    }
  }

  container.querySelectorAll('.riwayat-chip').forEach((chip) =>
    chip.addEventListener('click', () => {
      elDari.value = chip.dataset.dari;
      elSampai.value = chip.dataset.sampai;
      container.querySelectorAll('.riwayat-chip').forEach((c) => c.classList.toggle('aktif', c === chip));
      muat();
    }),
  );

  // Mengetik tanggal sendiri melepas sorotan pintasan: chip yang tetap menyala
  // sementara tanggalnya sudah lain adalah label yang salah pada data yang
  // benar, dan itu lebih menyesatkan daripada tidak ada label sama sekali.
  [elDari, elSampai].forEach((el) =>
    el.addEventListener('change', () => {
      container.querySelectorAll('.riwayat-chip').forEach((c) => c.classList.remove('aktif'));
      muat();
    }),
  );

  muat();
}

function ketStatus(sesi, namaOutlet) {
  if (!sesi) return 'Belum ada presensi hari ini.';
  const jam = (iso) =>
    new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
  if (!sesi.clock_out_at) return `Masuk ${jam(sesi.clock_in_at)} di ${namaOutlet(sesi.outlet_id)}`;
  return `${jam(sesi.clock_in_at)} – ${jam(sesi.clock_out_at)} di ${namaOutlet(sesi.outlet_id)}`;
}

function tabelRiwayat(baris, namaOutlet) {
  const { hari, menit, belumTutup } = ringkasRiwayat(baris);

  if (!baris.length) {
    return '<p class="att-hint" style="padding:14px 2px">Tidak ada presensi pada rentang ini.</p>';
  }

  const tgl = (iso) =>
    new Date(iso).toLocaleDateString('id-ID', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      timeZone: 'Asia/Jakarta',
    });
  const jam = (iso) =>
    new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });

  const durasi = (r) => {
    if (!r.clock_out_at) return '<span class="riwayat-gantung">belum ditutup</span>';
    const ms = new Date(r.clock_out_at) - new Date(r.clock_in_at);
    return Number.isFinite(ms) && ms > 0 ? escapeHtml(fmtDurasi(Math.round(ms / 60000))) : '—';
  };

  return `
    <div class="riwayat-ringkas">
      <span><strong>${hari}</strong> hari</span>
      <span><strong>${escapeHtml(fmtDurasi(menit))}</strong> total</span>
      ${
        // Jumlah sesi yang belum ditutup DISEBUT, karena total jam di
        // sebelahnya tidak memuatnya. Total yang melewatkan baris tanpa
        // mengatakannya adalah angka yang terlihat lebih pasti daripada
        // yang sebenarnya.
        belumTutup
          ? `<span class="riwayat-gantung">${belumTutup} sesi belum ditutup, tidak masuk total</span>`
          : ''
      }
    </div>
    <div class="table-scroll">
      <table class="data-table">
        <thead><tr><th>Tanggal</th><th>Outlet</th><th>Masuk</th><th>Pulang</th><th>Durasi</th></tr></thead>
        <tbody>
          ${baris
            .map(
              (r) => `<tr>
                <td>${escapeHtml(tgl(r.clock_in_at))}</td>
                <td>${escapeHtml(namaOutlet(r.outlet_id))}${r.is_storing ? ' <span class="badge badge-pending">Tugas Luar</span>' : ''}</td>
                <td>${escapeHtml(jam(r.clock_in_at))}</td>
                <td>${r.clock_out_at ? escapeHtml(jam(r.clock_out_at)) : '—'}</td>
                <td>${durasi(r)}</td>
              </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>`;
}
