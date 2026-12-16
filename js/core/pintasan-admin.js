/* PINTASAN BAWAH ADMIN PORTAL (khusus layar HP).
 *
 * Empat modul yang paling sering dibuka admin dari lapangan dinaikkan ke
 * baris pintasan di bawah layar, supaya tidak perlu membuka laci navigasi
 * dulu. Urutannya ditentukan pemakainya sendiri, bukan diurutkan abjad atau
 * mengikuti urutan menu:
 *
 *     Laporan → Presensi → Reservasi → Pengajuan Cuti
 *
 * Modul murni, tanpa DOM. Aturan "hanya tampil kalau memang boleh dibuka" di
 * bawah adalah hal yang paling mudah rusak diam-diam, dan rusaknya tidak
 * terlihat sebagai galat — yang terlihat adalah pintasan yang ditekan lalu
 * layarnya kosong atau menolak. Karena itu aturannya diuji sebagai fungsi
 * (tools/test-pintasan-admin.mjs), bukan dengan membuka peramban.
 */

/** Urutan pintasan, ditetapkan pemakainya.
 *
 *  `label` DIPISAH dari nama modul di menu dengan sengaja. Nama di menu
 *  panjang ("Pengajuan Cuti", "Notifikasi Telegram") dan di bawah ikon
 *  selebar seperempat layar HP ia akan terpotong di tengah kata. Label di
 *  sini adalah bentuk pendeknya; kodenya tetap kode yang sama.
 */
export const URUTAN_PINTASAN = [
  { code: 'report', label: 'Laporan' },
  { code: 'attendance', label: 'Presensi' },
  { code: 'reservation', label: 'Reservasi' },
  { code: 'leave', label: 'Cuti' },
];

/**
 * Pintasan yang boleh ditampilkan untuk satu admin.
 *
 * `menu` adalah keluaran buildAdminMenu() — daftar modul yang BENAR-BENAR
 * boleh dibuka akun ini di BU yang sedang aktif. Pintasan disaring terhadap
 * daftar itu, dan ini inti dari fungsinya:
 *
 *   - admin outlet yang tidak dapat izin Laporan tidak melihat pintasan
 *     Laporan, alih-alih melihatnya lalu ditolak;
 *   - BU yang modul Reservasinya dimatikan tidak melihat pintasan Reservasi,
 *     alih-alih membuka layar yang tidak dipakai BU-nya.
 *
 * Penyaringannya memakai KODE, bukan nama. Nama modul di tabel `modules`
 * bisa diubah admin kapan saja, dan penyaring berbasis nama akan diam-diam
 * berhenti bekerja pada hari itu tanpa satu pun galat.
 *
 * Hasilnya mempertahankan URUTAN_PINTASAN, bukan urutan `menu`: posisi
 * tombol di baris bawah harus tetap sama untuk semua orang, supaya ibu jari
 * bisa hafal tempatnya. Kalau satu pintasan tidak boleh dilihat, sisanya
 * merapat — itu diterima; yang tidak diterima adalah urutannya berubah-ubah
 * antar akun.
 */
export function pintasanAdmin(menu) {
  const boleh = new Set((Array.isArray(menu) ? menu : []).map((m) => m?.code));
  return URUTAN_PINTASAN.filter((p) => boleh.has(p.code));
}

/**
 * Apakah baris pintasan layak digambar sama sekali.
 *
 * Satu tombol sendirian bukan "baris pintasan" — ia hanya memakan tinggi
 * layar dan menutupi isi halaman tanpa memberi pilihan apa pun. Jadi barisnya
 * baru muncul kalau ada minimal dua.
 */
export function layakTampil(pintasan) {
  return (Array.isArray(pintasan) ? pintasan : []).length >= 2;
}
