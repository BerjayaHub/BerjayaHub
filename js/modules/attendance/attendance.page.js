import { toast, formDialog, confirmDialog, infoDialog } from '../../core/ui.js';
import {
  getMyTodaySession,
  getMyOpenSession,
  getMySesiTertinggal,
  getMyRecentAttendance,
  clockIn,
  clockOut,
  getGeolocation,
  distanceMeters,
  listAttendanceOutlets,
  getMyNbmBase,
  uploadAttendanceSelfie,
  getExitTaskMode,
  redeemExitOtp,
  alihkanKeTugasLuar,
  getMyFaceDescriptor,
  saveMyFaceDescriptor,
  getSetelanPresensi,
  listIstirahat,
  mulaiIstirahat,
  selesaiIstirahat,
  cutiSayaRentang
} from './attendance.service.js';
import { tanggalWIB, akhirRentangCuti, cutiPada, peringatanCuti, CATATAN_LANJUT } from './cuti-presensi.js';
import { setelanEfektif, bolehMulaiIstirahat, totalMenitIstirahat, BATAS_ISTIRAHAT_JAM } from './istirahat.js';
import { keadaanPresensi, tampilanPresensi, bunyiUntuk } from './tampilan-presensi.js';
import { bunyiPresensi } from '../../core/suara-presensi.js';
import { cariOutletArea, bolehAksiPresensi, berkoordinat, AKURASI_MAKS_TOLERANSI } from './area-outlet.js';
import {
  getShiftSettings,
  getMyScheduleFor,
  evaluateLateness,
  todayWIB,
  LATE_LABEL,
  resolveAutoOff,
  holidayMapOf,
  listTugasLuarTypes
} from '../shift/shift.service.js';
import { labelTugasLuar, keteranganClockIn, STATUS_PRESENSI_TUGAS_LUAR } from '../shift/tugas-luar.js';
import { getHolidayPolicy, listHolidays } from './nbm.service.js';
import { openCameraCapture, formatWatermarkText } from './camera-capture.js';
import { openFaceRegistration } from './face-registration.js';
import { loadFaceModels, isSameFace } from './face-recognition.js';
import { pushCardHtml, wirePushCard } from '../../core/push-card.js';
import { loadingHtml, sekaliJalan } from '../../core/loading.js';
import { dapatkanLokasi, pesanAkurasiBuruk } from '../../core/geolocation.js';
import { heroHtml, hidupkanJam } from '../../core/jam-hero.js';

/**
 * Menolak aksi presensi yang dilakukan di luar area outlet TERDAFTAR MANA PUN.
 *
 * ============ TIDAK LAGI TERIKAT OUTLET CLOCK IN ============
 *
 *   "staff seharusnya bisa clock in CK dan clock out di Sentul ... asal outlet
 *    ini geofencingnya sudah saya daftarkan, walaupun clock in di outlet A lalu
 *    clock out nya di outlet B"
 *
 * Versi sebelumnya memeriksa jarak ke `sesi.outlet_id` saja, jadi orang yang
 * clock in di Central Kitchen lalu pulang lewat Sentul ditolak dengan "Kamu
 * 47501 m dari Central Kitchen Tangerang" — padahal ia sedang BERDIRI di dalam
 * outlet yang geofence-nya terdaftar.
 *
 * NBM-nya tidak ikut berubah dan memang tidak perlu: `clockIn` sudah menyimpan
 * `outlet_id` (tempat fisik) TERPISAH dari `nbm_outlet_id` (outlet basis ★),
 * dan seluruh laporan SDM membaca `nbm_outlet_id ?? outlet_id`.
 *
 * Aturannya sendiri ada di `area-outlet.js` — SATU aturan yang juga dipakai
 * deteksi clock in. Sebelum ini keduanya ditulis terpisah dan sudah menyimpang:
 * yang satu melonggarkan `radius + min(akurasi, 50)`, yang lain `d - akurasi <=
 * radius` dengan batas 250 m.
 *
 * @returns {object|null} outlet tempat aksinya diterima (null = tidak diperiksa)
 */
async function pastikanDiAreaPresensi({ sesi, aksi, outlets, outletSesi }) {
  if (sesi?.is_storing) return null;
  if (!berkoordinat(outlets).length) return null;
  // Outlet sesi ini sendiri belum ber-geofence -> perilaku lama dipertahankan:
  // staffnya memang selama ini bebas. Mempersempitnya diam-diam akan mengunci
  // orang yang baik-baik saja, di luar jam kerja admin.
  if (outletSesi && outletSesi.latitude == null) return null;

  let loc = null;
  try {
    loc = await dapatkanLokasi({ akurasiTarget: 50, timeoutMs: 20000 });
  } catch {
    loc = null;
  }

  const hasil = bolehAksiPresensi({ sesi, outlets, loc, jarak: distanceMeters, aksi, outletSesi });
  if (!hasil.boleh) throw new Error(hasil.alasan);
  return hasil.outlet;
}

/* AKSI AWAL DARI BERANDA.
 *
 * Kartu Presensi di Beranda punya tombol Absen Masuk / Istirahat / Absen
 * Pulang. Tombol-tombol itu TIDAK menjalankan alurnya sendiri — mereka membuka
 * modul ini lalu menekan tombol yang sebenarnya, lewat fungsi di bawah.
 *
 * Itu keputusan yang disengaja. Alur presensi memuat kamera, deteksi wajah,
 * geolokasi, gerbang area kerja, dan OTP tugas luar; menyalinnya ke beranda
 * berarti dua jalur yang harus dijaga tetap sama selamanya — dan yang kedua
 * pasti tertinggal pada perubahan aturan berikutnya, tanpa galat, cuma dengan
 * satu pintu yang diam-diam lebih longgar daripada pintu utama.
 *
 * Kalau tombolnya tidak ada atau sedang nonaktif (keadaan sudah berubah sejak
 * beranda digambar), tidak terjadi apa-apa dan orangnya mendarat di layar
 * presensi apa adanya. Itu hasil yang benar: layar ini selalu menggambar
 * keadaan terbaru, dan keadaan terbarulah yang menentukan tombol mana yang
 * boleh ditekan — bukan apa yang terlihat di beranda sedetik lalu.
 */
const AKSI_AWAL = {
  masuk: '#btn-clock-in',
  istirahat: '#btn-istirahat-mulai',
  kembali: '#btn-istirahat-selesai',
  pulang: '#btn-clock-out',
};

function jalankanAksiAwal(root, aksi) {
  const pilih = AKSI_AWAL[aksi];
  if (!pilih) return;
  const tombol = root.querySelector(pilih);
  if (!tombol || tombol.disabled) return;
  tombol.click();
}

export async function renderAttendancePage(container, ctx) {
  const { userId, businessUnitId, outletId } = ctx;
  container.innerHTML = loadingHtml('Memuat presensi…');
  loadFaceModels().catch(() => {});

  const fallbackBase = { business_unit_id: businessUnitId, outlet_id: outletId };
  const [todaySession, sesiTerbuka, sesiTertinggal, recent, myFaceDescriptor, allOutlets, nbmBase] = await Promise.all([
    getMyTodaySession(),
    // Sesi yang masih terbuka APA PUN TANGGALNYA — inilah yang membuat shift
    // malam bisa clock out esok paginya.
    getMyOpenSession().catch(() => null),
    getMySesiTertinggal().catch(() => null),
    getMyRecentAttendance(),
    getMyFaceDescriptor(),
    listAttendanceOutlets().catch(() => []),
    getMyNbmBase(fallbackBase).catch(() => fallbackBase)
  ]);
  const exitMode = await getExitTaskMode(nbmBase.business_unit_id).catch(() => 'storing');

  // Wajib daftar wajah dulu — TIDAK otomatis clock in setelah daftar.
  if (!myFaceDescriptor) {
    renderFaceRegistrationGate(container, ctx);
    return;
  }

  // Sesi terbuka lintas hari didahulukan. Sebelumnya baris ini hanya melihat
  // presensi HARI INI, jadi shift 6 Agustus 22:00 tidak terlihat lagi pada 7
  // Agustus pagi: tombol Clock Out tak pernah muncul, dan orangnya malah bisa
  // clock in lagi sementara baris kemarin menggantung tanpa jam pulang.
  const openSession = sesiTerbuka ?? (todaySession && !todaySession.clock_out_at ? todaySession : null);
  // "Sudah selesai hari ini" hanya berlaku untuk sesi yang MULAI hari ini.
  // Kalau yang tadi pagi ditutup itu shift semalam, malam ini dia berhak
  // clock in lagi — itu shift berikutnya, bukan pengulangan.
  const doneToday = todaySession && todaySession.clock_out_at ? todaySession : null;

  const outletName = (id) => allOutlets.find((o) => o.id === id)?.name ?? 'Outlet';
  const baseOutlet = allOutlets.find((o) => o.id === nbmBase.outlet_id) || null;

  // Jadwal shift hari ini — hanya kalau OUTLET BASIS staff ini yang mengaktifkan
  // modul Shift. `allOutlets` berisi outlet SEMUA BU (dari RPC security-definer),
  // jadi jangan pakai .some(): satu outlet BU lain yang pakai shift akan bikin
  // staff BU non-shift ikut kena catatan "belum dijadwalkan".
  const shiftOutletActive = !!baseOutlet?.shift_enabled;
  const [mySchedule, shiftSettings] = shiftOutletActive
    ? await Promise.all([
        getMyScheduleFor(todayWIB(), nbmBase.outlet_id).catch(() => null),
        getShiftSettings(nbmBase.business_unit_id).catch(() => ({ late_tolerance_minutes: 10 }))
      ])
    : [null, { late_tolerance_minutes: 10 }];
  // `is_tugas_luar` ikut mengecualikan (0160). Baris tugas luar ber-is_off
  // false, jadi tanpa ini `myShift` menjadi `mySchedule.outlet_shifts` yang
  // nilainya `null` — kebetulan benar hari ini, tapi karena alasan yang salah:
  // ia benar hanya selama embednya kosong. Disebutkan terus terang supaya
  // cabang di bawahnya bisa bersandar padanya.
  const myShift = mySchedule && !mySchedule.is_off && !mySchedule.is_tugas_luar ? mySchedule.outlet_shifts : null;

  // Jenis & outlet untuk menamai hari tugas luar. Gagal dibaca berarti chipnya
  // tetap muncul tanpa nama jenisnya — presensinya TIDAK ikut gagal.
  const jenisTL = mySchedule?.is_tugas_luar
    ? await listTugasLuarTypes(nbmBase.business_unit_id, { semua: true }).catch(() => [])
    : [];
  const jenisTLPerId = new Map(jenisTL.map((j) => [j.id, j]));
  const outletTLPerId = new Map((allOutlets ?? []).map((o) => [o.id, o]));

  // Kebijakan hari libur BU basis (0038) — berlaku untuk semua BU, termasuk
  // yang tidak memakai modul Shift.
  const [holidayPolicy, buHolidays] = await Promise.all([
    // Libur rutin ikut OUTLET BASIS staff; kalau outletnya belum diatur,
    // otomatis mewarisi kebijakan BU (jalur untuk BU tanpa outlet).
    getHolidayPolicy(nbmBase.business_unit_id, nbmBase.outlet_id).catch(() => ({ holiday_policy: 'operational', weekly_off_days: [] })),
    listHolidays({ businessUnitId: nbmBase.business_unit_id, outletId: nbmBase.outlet_id }).catch(() => [])
  ]);
  const autoOff = resolveAutoOff(todayWIB(), holidayPolicy, holidayMapOf(buHolidays));

  container.innerHTML = `
    <h1>Presensi</h1>
    ${
      // Sesi yang lebih dari 18 jam belum ditutup TIDAK dipakai sebagai sesi
      // aktif — kalau dipakai, satu kali lupa clock out akan memblokir presensi
      // berhari-hari. Tapi ia juga tidak boleh didiamkan: baris tanpa jam pulang
      // tidak dihitung NBM sama sekali, dan orangnya baru sadar saat gajian.
      sesiTertinggal
        ? `<div class="inline-card" style="border-color:var(--color-danger)">
             <strong style="font-size:0.9rem">⚠️ Ada presensi yang belum clock out</strong>
             <p style="font-size:0.82rem;color:var(--color-text-muted);margin:6px 0 0">
               Clock in <strong>${esc(fmtTanggalPendek(sesiTertinggal.clock_in_at))} ${esc(formatTime(sesiTertinggal.clock_in_at))}</strong>
               di ${esc(outletName(sesiTertinggal.outlet_id))} tidak pernah ditutup, jadi hari itu belum terhitung NBM.
               Minta admin membetulkannya lewat Master Presensi. Kamu tetap bisa presensi seperti biasa hari ini.
             </p>
           </div>`
        : ''
    }
    <div id="att-main"></div>
    ${pushCardHtml({ title: 'Notifikasi Pengingat Clock In' })}
    <h2 style="font-size:1rem;margin-top:24px">Riwayat Terakhir</h2>
    <table class="data-table">
      <thead><tr><th>Outlet</th><th>Clock In</th><th>Clock Out</th></tr></thead>
      <tbody>
        ${
          recent
            .map(
              (r) => `<tr>
                <td>${esc(outletName(r.outlet_id))}</td>
                <td>${formatTime(r.clock_in_at)}</td>
                <td>${r.clock_out_at ? formatTime(r.clock_out_at) : '—'}</td>
              </tr>`
            )
            .join('') || '<tr><td colspan="3">Belum ada riwayat.</td></tr>'
        }
      </tbody>
    </table>
  `;

  const main = container.querySelector('#att-main');
  wirePushCard(container, userId);

  // ---- Sudah selesai hari ini ----
  if (doneToday) {
    main.innerHTML = `
      <div class="att-card att-done att-state-selesai fade-in">
        <div class="att-emoji att-lencana" style="width:56px;height:56px;font-size:1.6rem">${tampilanPresensi('selesai').lencana}</div>
        <h3 class="att-judul-status">Presensi hari ini sudah lengkap</h3>
        <p>Clock In <strong>${formatTime(doneToday.clock_in_at)}</strong> · Clock Out <strong>${formatTime(doneToday.clock_out_at)}</strong></p>
        <p class="att-hint">Clock in &amp; clock out hanya sekali sehari. Sampai jumpa besok!</p>
      </div>`;
    return;
  }

  // ---- Sedang bekerja -> clock out ----
  if (openSession) {
    let capturedOut = null;

    // ISTIRAHAT (0138) — TIDAK BERPENGARUH KE NBM SAMA SEKALI.
    //
    // Diambil atau tidak, lupa kembali atau tidak, jam kerja yang dibayar tetap
    // sama. Yang dicatat di sini hanya masuk ke rekap admin. Ditulis di layar
    // juga (di bawah), supaya staff tidak menahan diri beristirahat karena
    // mengira NBM-nya terpotong.
    const setelan = await getSetelanPresensi(openSession.outlet_id).catch(() => null);
    const setelanAktif = setelanEfektif(setelan, null);

    // STATUS ISTIRAHAT YANG GAGAL DIBACA TIDAK BOLEH MENYAMAR JADI "TIDAK
    // SEDANG ISTIRAHAT".
    //
    // Versi sebelumnya: `listIstirahat(...).catch(() => [])`. Daftar kosong
    // berarti `berjalan = null`, dan layar menggambar tombol **Clock Out**
    // untuk orang yang sedang istirahat — persis tombol yang tidak boleh ia
    // tekan. Sebabnya bisa apa saja: sinyal putus, atau migration `0138` belum
    // dijalankan sehingga tabel `attendance_breaks` belum ada.
    //
    // Yang benar: MENGAKU tidak tahu. Tombolnya tidak dikunci — clock out
    // adalah satu-satunya aksi yang tidak boleh pernah terhalang, dan server
    // menutup istirahat yang menggantung dengan sendirinya saat clock out
    // (`tutup_istirahat_saat_pulang`, 0138). Jadi yang ditambahkan peringatan,
    // bukan gembok.
    let istirahat = [];
    let istirahatTerbaca = true;
    try {
      istirahat = await listIstirahat(openSession.id);
    } catch {
      istirahatTerbaca = false;
    }
    const berjalan = istirahat.find((b) => !b.selesai_at) ?? null;
    const rekapIstirahat = totalMenitIstirahat(istirahat);

    const jamWib = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(11, 16);
    const bolehMulai = bolehMulaiIstirahat({
      setelan: setelanAktif,
      jamSekarang: jamWib,
      sedangIstirahat: !!berjalan,
      // Satu istirahat per hari kerja. Satu baris presensi = satu hari kerja,
      // termasuk yang melewati tengah malam.
      sudahIstirahat: istirahat.length > 0
    });

    // Keadaan & rupanya dari modul yang SAMA dengan kartu Beranda — dua layar
    // yang mewarnai keadaan yang sama dengan warna berbeda adalah dua jawaban
    // untuk satu pertanyaan.
    const keadaanKini = keadaanPresensi(openSession, berjalan);
    const rupaKini = tampilanPresensi(keadaanKini);

    main.innerHTML = `
      <div class="att-card fade-in ${rupaKini.kelas}">
        ${heroHtml({
          lokasi: `${outletName(openSession.outlet_id)}${openSession.is_storing ? ' · Tugas Luar' : ''}`,
          chipHtml: `<div class="att-chip att-chip-kerja"><span class="att-dot"></span> ${esc(rupaKini.judul)}</div>`
        })}
        <div class="att-status-line">Sedang bekerja sejak <strong>${formatTime(openSession.clock_in_at)}</strong>${
          // Tanggal disebut HANYA kalau clock in-nya bukan hari ini. Tanpa itu,
          // "sejak 22.00" pada pukul 7 pagi terbaca seperti kekeliruan.
          sameDayWIB(openSession.clock_in_at) ? '' : ` <span class="badge badge-pending" style="font-size:0.68rem">${esc(fmtTanggalPendek(openSession.clock_in_at))}</span>`
        }</div>

        <div class="att-istirahat">
          ${
            // Status istirahat yang tidak terbaca DIAKUI, bukan ditebak.
            // Menggambar "Ambil Istirahat" untuk orang yang sedang istirahat —
            // atau Clock Out padahal ia harusnya menekan Kembali — adalah cara
            // tercepat membuat orang menekan tombol yang salah.
            istirahatTerbaca
              ? ''
              : `<p class="att-hint" style="color:var(--color-danger);font-weight:600">
                   ⚠️ Status istirahatmu tidak bisa dibaca sekarang (sinyal, atau fitur istirahat belum diaktifkan admin).
                   Kalau kamu sedang istirahat, muat ulang halaman ini dulu sebelum menekan apa pun.
                 </p>`
          }
          ${
            berjalan
              ? `<div class="att-status-line" style="color:var(--color-warning,#8a5800)">
                   ☕ Sedang istirahat sejak <strong>${formatTime(berjalan.mulai_at)}</strong>
                 </div>
                 <p class="att-hint" style="color:var(--color-danger);font-weight:600">
                   ⚠️ Wajib absen kembali begitu istirahatmu selesai.
                 </p>
                 <p class="att-hint">
                   Kelalaian absen kembali tercatat di rekap dan ditandai untuk atasanmu.
                 </p>`
              : // Tombolnya sendiri ada di baris aksi bersama Clock Out —
                // di sini tinggal SEBAB kalau ia mati. Tombol yang mati tanpa
                // keterangan akan ditekan berulang kali lalu dilaporkan
                // sebagai aplikasi rusak.
                bolehMulai.boleh
                ? ''
                : `<p class="att-hint" style="color:var(--color-text-muted)">${esc(bolehMulai.sebab)}</p>`
          }
          ${
            rekapIstirahat.menit
              ? `<p class="att-hint">Istirahat hari ini: <strong>${rekapIstirahat.menit} menit</strong>${
                  rekapIstirahat.otomatis ? ' (ditutup otomatis)' : ''
                } — <em>tidak mengurangi NBM.</em></p>`
              : '<p class="att-hint"><em>Istirahat sekali per hari kerja, dan tidak mengurangi NBM.</em></p>'
          }
        </div>

        ${
          // SAAT ISTIRAHAT, TOMBOL CLOCK OUT DISEMBUNYIKAN — bukan sekadar
          // dinonaktifkan.
          //
          // Dua tombol utama berdampingan membuat orang menekan yang salah, dan
          // di sini "yang salah" berarti pulang padahal ia cuma mau kembali
          // bekerja. Tombol Kembali mengambil SELURUH baris aksinya supaya
          // tidak ada yang perlu dibaca dua kali.
          //
          // Karena itu baris aksi di bawah ini tidak pernah memuat tiga tombol:
          // sedang istirahat -> satu tombol Kembali; sedang bekerja -> Ambil
          // Istirahat + Clock Out berdampingan.
          berjalan
            ? `<div class="att-aksi-row att-aksi-tunggal">
                 <button class="primary btn-att-back att-aksi" id="btn-istirahat-selesai">
                   <span class="att-aksi-ikon">↩️</span>
                   <span class="att-aksi-teks"><strong>Kembali Kerja</strong><small>Selesai istirahat</small></span>
                 </button>
               </div>`
            : `<div class="att-aksi-row">
                 <button class="btn-att-break att-aksi" id="btn-istirahat-mulai"${bolehMulai.boleh ? '' : ' disabled'}>
                   <span class="att-aksi-ikon">☕</span>
                   <span class="att-aksi-teks"><strong>Ambil Istirahat</strong><small>Jeda sejenak</small></span>
                 </button>
                 <button class="primary btn-att-out att-aksi" id="btn-clock-out">
                   <span class="att-aksi-ikon">🏁</span>
                   <span class="att-aksi-teks"><strong>Absen Pulang</strong><small>Selesai bekerja</small></span>
                 </button>
               </div>`
        }
        <p class="error-text" id="att-error"></p>
      </div>`;

    hidupkanJam(main);
    jalankanAksiAwal(main, ctx.aksiAwal);
    const errorEl = main.querySelector('#att-error');

    // ISTIRAHAT MEMAKAI GERBANG YANG SAMA DENGAN CLOCK IN/OUT.
    //
    // Tanpa itu, istirahat jadi satu-satunya tombol presensi yang bisa ditekan
    // dari rumah dan atas nama orang lain — dan justru tombol itu yang paling
    // sering ditekan dalam sehari. Foto selfie + kecocokan wajah + geofence:
    // ketiganya sama persis dengan yang dituntut clock out.
    /**
     * Gerbang area untuk Clock Out / Kembali dari Istirahat, dengan satu pintu
     * tambahan saat ia menolak: mengalihkan sesi ke Tugas Luar.
     *
     * Tawarannya muncul HANYA setelah geofence benar-benar menolak, bukan
     * sebagai tombol yang nongkrong di layar. Tombol pelewat gerbang yang
     * selalu terlihat akan jadi tombol yang dipakai setiap hari — termasuk
     * oleh yang sedang berdiri di dalam outlet.
     *
     * @returns {Promise<boolean>} true = boleh lanjut
     */
    async function gerbangAtauTugasLuar({ aksi, outletSesi }) {
      try {
        await pastikanDiAreaPresensi({ sesi: openSession, aksi, outlets: allOutlets, outletSesi });
        return true;
      } catch (error) {
        const pesan = error?.message ?? 'Lokasi tidak memenuhi syarat.';
        // Sesi yang SUDAH tugas luar tidak akan sampai ke sini (gerbangnya
        // dilewati), jadi tawaran ini tidak pernah muncul dua kali.
        const mau = await confirmDialog({
          title: 'Kamu sedang tugas luar?',
          message:
            `${pesan}\n\n` +
            'Kalau kamu memang sedang ditugaskan di luar outlet, sesi ini bisa dialihkan ke Tugas Luar — ' +
            'jam pulangmu akan tercatat apa adanya, bukan ditutup otomatis sebagai "lupa clock out".\n\n' +
            'Keterangan tugasnya wajib diisi dan tersimpan di presensimu.',
          confirmText: 'Ya, alihkan ke Tugas Luar',
          cancelText: 'Batal'
        });
        if (!mau) return false;

        const alihkan = await openAlihkanTugasLuarDialog();
        if (!alihkan) return false;
        // Salinan di layar ikut ditandai, supaya penggambaran ulang berikutnya
        // tidak menawarkan pengalihan yang sama untuk kedua kalinya.
        openSession.is_storing = true;
        toast('Sesi dialihkan ke Tugas Luar. Lanjutkan clock out.', 'success');
        return true;
      }
    }

    const tombolAksi = main.querySelector(berjalan ? '#btn-istirahat-selesai' : '#btn-clock-out');

    const labelAksi = berjalan ? 'Kembali dari Istirahat' : 'Clock Out';

    tombolAksi.addEventListener('click', async (e) => {
      errorEl.textContent = '';
      const tombol = e.currentTarget;
      tombol.disabled = true;
      try {
        // ============ SATU KETUKAN, BUKAN DUA ============
        //
        // Kameranya dibuka LANGSUNG oleh tombol aksinya, dan tombol konfirmasi
        // di dalam kamera memakai nama aksinya sendiri ("CLOCK OUT").
        //
        // Susunan lamanya — "Ambil Foto Selfie" dulu, lalu tombol aksi yang
        // baru menyala sesudahnya — membuat orang berdiri di depan outlet
        // dengan foto yang sudah diambil tapi presensi yang belum tercatat,
        // karena langkah keduanya tidak terlihat seperti langkah. Yang hilang
        // dari situ bukan kenyamanan, melainkan jam pulangnya.
        capturedOut = await openCameraCapture({
          getWatermarkText: () => formatWatermarkText(outletName(openSession.outlet_id), labelAksi),
          requireFace: true,
          aksiLabel: berjalan ? 'KEMBALI KERJA' : 'CLOCK OUT'
        });
        if (!capturedOut.descriptor) throw new Error('Wajah tidak terdeteksi di foto. Ulangi dengan pencahayaan cukup & wajah menghadap kamera.');
        if (!isSameFace(capturedOut.descriptor, myFaceDescriptor)) {
          throw new Error(`Wajah tidak cocok dengan yang terdaftar. ${labelAksi} ditolak.`);
        }
        // Outlet SESI ini diambil sekali di sini, bukan di dalam gerbangnya:
        // yang dibutuhkan cuma "apakah geofence-nya aktif", dan itu menentukan
        // apakah perilaku lama (bebas dari mana saja) dipertahankan.
        const outletSesi = allOutlets.find((o) => o.id === openSession.outlet_id) ?? null;
        // ============ DITOLAK GEOFENCE BUKAN LAGI JALAN BUNTU (0203) ============
        //
        // Yang paling sering terjadi di sini bukan orang yang curang,
        // melainkan orang yang memang sedang di luar karena ditugaskan — dan
        // sebelum ini satu-satunya "jalan keluar" baginya adalah membiarkan
        // sesinya ditutup otomatis sebagai lupa clock out.
        const lolos = await gerbangAtauTugasLuar({ aksi: labelAksi, outletSesi });
        if (!lolos) return;

        if (berjalan) {
          const path = await uploadAttendanceSelfie({ outletId: openSession.outlet_id, kind: 'break_in', file: capturedOut.blob });
          await selesaiIstirahat(openSession.id, { photoPath: path, faceMatch: true });
          bunyiPresensi(bunyiUntuk('istirahat_selesai'));
          await infoDialog({
            title: '👋 Selamat bekerja kembali',
            bodyHtml:
              '<p>Kamu sudah tercatat <strong>kembali dari istirahat</strong>.</p>' +
              '<p style="color:var(--color-text-muted);font-size:0.9rem">Jangan lupa Clock Out saat jam kerjamu selesai.</p>',
            closeText: 'Oke'
          });
        } else {
          const photoPath = await uploadAttendanceSelfie({ outletId: openSession.outlet_id, kind: 'out', file: capturedOut.blob });
          await clockOut(openSession.id, { photoPath, faceMatch: true });
          // BUNYI SESUDAH TERSIMPAN, bukan saat tombolnya ditekan.
          //
          // Bunyi pada ketukan terdengar seperti "berhasil" padahal unggahan
          // fotonya bisa gagal sedetik kemudian — dan di HP yang dipegang
          // sambil berjalan, bunyi itulah yang dipercaya, bukan layarnya.
          bunyiPresensi(bunyiUntuk('clock_out'));
          await infoDialog({
            title: '🙌 Kamu sudah Clock Out',
            bodyHtml:
              '<p>Terima kasih atas kerja kerasnya hari ini.</p>' +
              '<p style="color:var(--color-text-muted);font-size:0.9rem">Hati-hati di jalan, sampai jumpa besok!</p>',
            closeText: 'Oke'
          });
        }
        await renderAttendancePage(container, ctx);
      } catch (error) {
        errorEl.textContent = error.message ?? `Gagal ${labelAksi.toLowerCase()}.`;
        tombol.disabled = false;
      }
    });

    // Penolakan server TIDAK ditelan: jendela jamnya ditegakkan di
    // `mulai_istirahat` juga, dan PWA yang tertinggal versi bisa mengirim
    // permintaan yang layar barunya sudah cegah.
    main.querySelector('#btn-istirahat-mulai')?.addEventListener(
      'click',
      sekaliJalan(async () => {
        errorEl.textContent = '';
        try {
          // Gerbang yang sama dengan clock out: foto, wajah, lalu lokasi —
          // dan kameranya juga dibuka langsung oleh tombolnya sendiri.
          capturedOut = await openCameraCapture({
            getWatermarkText: () => formatWatermarkText(outletName(openSession.outlet_id), 'Istirahat'),
            requireFace: true,
            aksiLabel: 'MULAI ISTIRAHAT'
          });
          if (!capturedOut.descriptor) throw new Error('Wajah tidak terdeteksi di foto. Ulangi dengan pencahayaan cukup & wajah menghadap kamera.');
          if (!isSameFace(capturedOut.descriptor, myFaceDescriptor)) {
            throw new Error('Wajah tidak cocok dengan yang terdaftar. Istirahat ditolak.');
          }
          await pastikanDiAreaPresensi({
            sesi: openSession,
            aksi: 'Istirahat',
            outlets: allOutlets,
            outletSesi: allOutlets.find((o) => o.id === openSession.outlet_id) ?? null
          });

          const path = await uploadAttendanceSelfie({ outletId: openSession.outlet_id, kind: 'break_out', file: capturedOut.blob });
          await mulaiIstirahat(openSession.id, { photoPath: path, faceMatch: true });
          bunyiPresensi(bunyiUntuk('istirahat_mulai'));
          await infoDialog({
            title: '☕ Istirahatmu dimulai',
            bodyHtml:
              '<p>Selamat istirahat — waktumu sudah tercatat.</p>' +
              '<p style="color:var(--color-danger);font-weight:600">Wajib absen kembali begitu istirahatmu selesai.</p>' +
              '<p style="color:var(--color-text-muted);font-size:0.9rem">Kelalaian absen kembali tercatat di rekap dan ditandai untuk atasanmu.</p>',
            closeText: 'Oke, saya mengerti'
          });
          await renderAttendancePage(container, ctx);
        } catch (error) {
          errorEl.textContent = error.message ?? 'Gagal memulai istirahat.';
        }
      })
    );
    return;
  }

  // ---- Belum absen -> clock in ----
  let capturedIn = null;
  let detected = null;
  let mode = 'detecting'; // detecting | inside | outside
  let storing = null; // { reason, method, otpCodeId } bila mode tugas luar dikonfirmasi

  // Libur otomatis (kebijakan BU) diberi tahu duluan — berlaku juga untuk BU
  // yang tidak memakai modul Shift, mis. Divisi Admin.
  const shiftInfoHtml = autoOff.off
    ? `<div class="shift-note shift-note-off">🌴 Hari ini <strong>libur</strong> (${esc(autoOff.reason)}). Presensi tetap bisa dicatat bila memang masuk.</div>`
    : autoOff.holidayName
    ? `<div class="shift-note">🎉 Hari ini <strong>${esc(autoOff.holidayName)}</strong> — BU kamu tetap beroperasi, dan presensimu dihitung dengan tarif hari libur.</div>`
    : !shiftOutletActive
    ? ''
    : mySchedule?.is_tugas_luar
    ? // Diperiksa SEBELUM `is_off` dan sebelum `myShift` (0160). Tanpa ini,
      // hari tugas luar jatuh ke kalimat terakhir — "Kamu belum dijadwalkan
      // hari ini" — padahal adminnya justru sudah menjadwalkannya, dan staffnya
      // lalu mengira jadwalnya belum dibuat.
      `<div class="shift-note">🚩 Hari ini kamu <strong>tugas luar</strong>: ${esc(
        labelTugasLuar(mySchedule, jenisTLPerId, outletTLPerId)
      )}.
         <span style="color:var(--color-text-muted)">· Clock in tetap seperti biasa kalau kamu berada di area outlet mana pun yang terdaftar.</span></div>`
    : mySchedule?.is_off
    ? `<div class="shift-note shift-note-off">🌴 Hari ini kamu <strong>dijadwalkan libur</strong>. Presensi tetap bisa dicatat bila memang masuk.</div>`
    : myShift
    ? `<div class="shift-note">🗓️ Shift hari ini: <strong>${esc(myShift.name)}</strong> ${myShift.start_time.slice(0, 5)}–${myShift.end_time.slice(0, 5)}
         <span style="color:var(--color-text-muted)">· toleransi ${shiftSettings.late_tolerance_minutes} menit</span></div>`
    : `<div class="shift-note shift-note-none">🗓️ Kamu <strong>belum dijadwalkan</strong> hari ini. Presensi tetap bisa, dan akan ditandai “Tanpa jadwal”.</div>`;

  main.innerHTML = `
    <div class="att-card fade-in">
      ${heroHtml({
        // Sebelum deteksi selesai, lokasi yang DITULIS adalah outlet basis —
        // dengan kata "basis" ikut disebut. Menulis nama outlet polos di sini
        // akan terbaca seperti hasil deteksi yang belum terjadi, dan orang
        // yang sebenarnya sedang berdiri di outlet lain tidak akan curiga.
        lokasi: baseOutlet?.name ? `${baseOutlet.name} (basis)` : 'Mendeteksi lokasi…'
      })}
      ${shiftInfoHtml}
      <div class="detect-banner" id="detect-banner">📍 Mendeteksi lokasi kamu…</div>
      <button type="button" id="btn-retry-loc" style="display:none;max-width:200px;margin:6px 0 0">↻ Coba Deteksi Lagi</button>
      <div id="storing-zone"></div>
      <div class="att-aksi-row">
        <button class="primary btn-att-in att-aksi" id="btn-clock-in" disabled>
          <span class="att-aksi-ikon">🟢</span>
          <span class="att-aksi-teks"><strong>Absen Masuk</strong><small>Mulai bekerja</small></span>
        </button>
        <button class="att-aksi att-aksi-mati" id="btn-clock-out-mati" disabled>
          <span class="att-aksi-ikon">🏁</span>
          <span class="att-aksi-teks"><strong>Absen Pulang</strong><small>Belum absen masuk</small></span>
        </button>
      </div>
      <p class="error-text" id="att-error"></p>
    </div>`;

  hidupkanJam(main);
  const errorEl = main.querySelector('#att-error');
  const banner = main.querySelector('#detect-banner');
  const heroLokasi = main.querySelector('.att-hero-lokasi');
  const retryBtn = main.querySelector('#btn-retry-loc');
  // Ketelitian fix yang dipakai untuk deteksi, ikut disimpan ke baris presensi.
  let lokasiAkurasi = null;
  retryBtn.addEventListener('click', () => runDetection());
  const storingZone = main.querySelector('#storing-zone');
  const clockInBtn = main.querySelector('#btn-clock-in');
  let aksiAwalDipakai = false;

  function syncButtons() {
    // Satu syarat saja sekarang: lokasinya sudah jelas (di dalam area, atau
    // tugas luar yang sudah dikonfirmasi). Fotonya tidak lagi jadi syarat
    // tombol ini — ia justru yang dibuka OLEH tombol ini.
    const ready = mode === 'inside' || (mode === 'outside' && storing);
    clockInBtn.disabled = !ready;

    /* AKSI AWAL "masuk" MENUNGGU DI SINI, bukan tepat setelah layar digambar.
       Tombol Absen Masuk lahir dalam keadaan nonaktif dan baru hidup setelah
       deteksi lokasi selesai — jadi memanggilnya di akhir render akan selalu
       menemukannya nonaktif dan diam-diam tidak melakukan apa pun. Gejalanya:
       menekan "Absen Masuk" di Beranda hanya membuka layar presensi, dan
       orangnya harus menekan sekali lagi — persis satu ketukan tambahan yang
       ingin dihilangkan.

       `aksiAwalDipakai` memastikan ini berjalan SEKALI. `syncButtons()`
       dipanggil setiap kali lokasi atau status tugas luar berubah, dan tanpa
       penjaga itu kameranya akan terbuka lagi setiap kali sinyal GPS bergeser. */
    if (ready && ctx.aksiAwal === 'masuk' && !aksiAwalDipakai) {
      aksiAwalDipakai = true;
      jalankanAksiAwal(main, 'masuk');
    }
  }

  function renderStoringZone() {
    if (mode !== 'outside') {
      storingZone.innerHTML = '';
      return;
    }
    if (storing) {
      storingZone.innerHTML = `
        <div class="storing-banner fade-in">
          <div class="storing-title">🚩 Kamu dalam mode <strong>Tugas Luar/Storing</strong></div>
          <div class="storing-desc">${esc(storing.reason)}</div>
          <div class="storing-meta">Presensi dicatat di outlet basis: <strong>${esc(baseOutlet?.name ?? '-')}</strong>${storing.method === 'otp' ? ' · OTP terverifikasi' : ''}</div>
          <button type="button" id="btn-cancel-storing">Batalkan mode ini</button>
        </div>`;
      storingZone.querySelector('#btn-cancel-storing').addEventListener('click', () => {
        storing = null;
        capturedIn = null;
        renderStoringZone();
        syncButtons();
        toast('Mode tugas luar dibatalkan.', 'info');
      });
    } else {
      storingZone.innerHTML = `
        <div class="storing-prompt fade-in">
          <p>Kamu tidak berada di area outlet manapun. Untuk tetap absen, aktifkan <strong>mode Tugas Luar/Storing</strong> dan isi keterangan tugasmu.</p>
          <button class="primary" id="btn-enable-storing" style="max-width:280px">🚩 Aktifkan Mode Tugas Luar/Storing</button>
        </div>`;
      storingZone.querySelector('#btn-enable-storing').addEventListener('click', openStoringDialog);
    }
    syncButtons();
  }

  /**
   * Dialog pengalihan sesi berjalan ke Tugas Luar (0203).
   *
   * Sengaja TIDAK memakai ulang `openStoringDialog()`: yang itu menyiapkan
   * clock in BARU (butuh outlet basis, lalu memanggil `clockIn`), sedangkan
   * yang ini mengubah sesi yang sudah ada. Menyatukan keduanya berarti satu
   * fungsi dengan dua maksud, dan cabang yang salah di antaranya akan
   * membuat presensi ganda.
   *
   * Yang DISAMAKAN justru gerbangnya: OTP mengikuti `exit_task_mode` BU yang
   * sama, lewat `redeemExitOtp` yang sama.
   *
   * @returns {Promise<boolean>} true kalau berhasil dialihkan
   */
  async function openAlihkanTugasLuarDialog() {
    const fields = [
      {
        name: 'reason',
        label: 'Keterangan tugas luar (wajib)',
        type: 'text',
        required: true,
        minlength: 5,
        value: keteranganClockIn(mySchedule, jenisTLPerId, outletTLPerId),
        placeholder: 'mis. antar pesanan ke customer di Serpong'
      }
    ];
    if (exitMode === 'otp') {
      fields.unshift({ name: 'otp', label: 'Kode OTP dari admin (wajib)', type: 'text', required: true, placeholder: '6 digit' });
    }
    const values = await formDialog({
      title: 'Alihkan ke Tugas Luar',
      description:
        'Sesi yang sedang berjalan akan ditandai Tugas Luar, jadi clock out bisa dilakukan dari luar area outlet. ' +
        'Jam clock in-mu di outlet tidak berubah, dan tercatat bahwa pengalihannya terjadi di tengah sesi.',
      fields,
      submitText: 'Alihkan'
    });
    if (!values) return false;

    let otpCodeId = null;
    if (exitMode === 'otp') {
      try {
        otpCodeId = await redeemExitOtp(values.otp.trim(), nbmBase.business_unit_id);
      } catch (error) {
        toast(error.message ?? 'Gagal memverifikasi OTP.', 'error');
        return false;
      }
      if (!otpCodeId) {
        toast('Kode OTP salah, sudah dipakai, atau kedaluwarsa.', 'error');
        return false;
      }
    }

    try {
      await alihkanKeTugasLuar(openSession.id, { alasan: values.reason.trim(), otpCodeId });
      return true;
    } catch (error) {
      toast(error.message ?? 'Gagal mengalihkan ke Tugas Luar.', 'error');
      return false;
    }
  }

  async function openStoringDialog() {
    // ============ TERISI DARI JADWALNYA, MASIH BISA DIUBAH (0160) ============
    //
    // Kalau admin sudah menjadwalkan tugas luar hari ini, keterangannya diisi
    // dari sel jadwal itu. Yang diberikan jadwal HANYA kalimat ini — gerbangnya
    // tidak disentuh sama sekali: geofence tetap berlaku, dan OTP tetap diminta
    // sesuai `exit_task_mode` BU.
    //
    // Membuat jadwal melewati gerbangnya akan menukar satu kenyamanan dengan
    // satu lubang: sel jadwal bisa ditetapkan berhari-hari di muka oleh orang
    // yang tidak sedang melihat di mana staffnya berada.
    const fields = [
      {
        name: 'reason',
        label: 'Keterangan tugas luar (wajib)',
        type: 'text',
        required: true,
        value: keteranganClockIn(mySchedule, jenisTLPerId, outletTLPerId),
        placeholder: 'mis. antar pesanan ke customer di Serpong'
      }
    ];
    if (exitMode === 'otp') {
      fields.unshift({ name: 'otp', label: 'Kode OTP dari admin (wajib)', type: 'text', required: true, placeholder: '6 digit' });
    }
    const values = await formDialog({
      title: 'Aktifkan Mode Tugas Luar/Storing',
      description:
        'Mode ini untuk staff yang sedang bertugas di luar outlet. Presensi akan ditandai "Tugas Luar/Storing" dan dicatat di outlet basismu.',
      fields,
      submitText: 'Lanjut'
    });
    if (!values) return;
    if (!nbmBase.outlet_id) {
      toast('Kamu belum punya "tempat kerja utama". Minta admin menetapkannya di Master User.', 'error');
      return;
    }

    let method = 'storing';
    let otpCodeId = null;
    if (exitMode === 'otp') {
      try {
        otpCodeId = await redeemExitOtp(values.otp.trim(), nbmBase.business_unit_id);
      } catch (error) {
        toast(error.message ?? 'Gagal memverifikasi OTP.', 'error');
        return;
      }
      if (!otpCodeId) {
        toast('Kode OTP salah, sudah dipakai, atau kedaluwarsa.', 'error');
        return;
      }
      method = 'otp';
    }

    const ok = await confirmDialog({
      title: 'Konfirmasi Mode Tugas Luar',
      message: `Keterangan: "${values.reason}". Presensi akan ditandai sebagai Tugas Luar/Storing di outlet ${baseOutlet?.name ?? 'basis'}. Lanjutkan?`,
      confirmText: 'Ya, aktifkan'
    });
    if (!ok) return;

    storing = { reason: values.reason, method, otpCodeId };
    renderStoringZone();
    toast('Mode Tugas Luar aktif. Tekan Absen Masuk untuk berfoto.', 'success');
  }

  // Ambang ketelitiannya ada di `area-outlet.js` beserta alasannya — SATU
  // angka untuk clock in maupun clock out. Sebelumnya ia konstanta lokal di
  // sini, dan gerbang clock out memakai angka yang lain (`min(akurasi, 50)`).

  async function runDetection() {
    banner.className = 'detect-banner';
    banner.innerHTML = '📍 Mencari lokasi kamu…';
    retryBtn.style.display = 'none';
    lokasiAkurasi = null;

    let loc = null;
    let galat = null;
    try {
      loc = await dapatkanLokasi({
        akurasiTarget: 50,
        timeoutMs: 20000,
        // Menunggu 20 detik di depan layar yang diam terasa seperti macet.
        // Angka akurasinya diperlihatkan supaya terlihat ada kemajuan.
        onProgress: ({ accuracy, detik }) => {
          banner.innerHTML = `📍 Mencari lokasi kamu… ketelitian ±${Math.round(accuracy)} m (${detik} dtk)`;
        }
      });
    } catch (e) {
      galat = e;
    }
    lokasiAkurasi = loc?.accuracy ?? null;

    // ATURANNYA DIPINJAM, BUKAN DITULIS ULANG.
    //
    // Sebelum ini deteksi clock in dan gerbang clock out punya rumus
    // kelonggaran masing-masing, dan keduanya sudah menyimpang — staff yang
    // bisa clock in lewat kelonggaran ketelitian belum tentu bisa clock out di
    // outlet yang sama, tanpa satu pun keterangan di layar. Sekarang keduanya
    // memanggil `cariOutletArea()` yang sama.
    const hasilArea = loc ? cariOutletArea({ loc, outlets: allOutlets, jarak: distanceMeters }) : null;
    const best = hasilArea?.outlet ?? null;
    const bestDist = hasilArea?.jarak ?? Infinity;
    const terdekat = hasilArea?.terdekat ?? null;
    const jarakTerdekat = hasilArea?.jarakTerdekat ?? Infinity;
    const lewatToleransi = hasilArea?.lewatToleransi ?? false;

    // Lokasi di kepala kartu mengikuti HASIL deteksi, bukan outlet basis.
    // Keduanya sering berbeda — staff yang dipinjam ke outlet lain adalah
    // kejadian sehari-hari — dan kepala kartu yang tetap menyebut outlet
    // basis akan membuat orangnya mengira presensinya tercatat di sana.
    const tulisLokasi = (teks) => {
      if (heroLokasi) heroLokasi.innerHTML = `<span aria-hidden="true">📍</span> ${esc(teks)}`;
    };

    if (best) {
      detected = best;
      mode = 'inside';
      tulisLokasi(best.name);
      banner.className = 'detect-banner detect-in';
      banner.innerHTML =
        `✅ Terdeteksi di <strong>${esc(best.business_unit_name)}</strong> / <strong>${esc(best.name)}</strong>` +
        `<div style="font-size:0.74rem;opacity:0.85">${Math.round(bestDist)} m dari titik outlet · ketelitian ±${Math.round(loc.accuracy)} m${
          lewatToleransi ? ' · diterima lewat batas ketelitian' : ''
        }</div>`;
      toast(`Terdeteksi di ${best.name}. Tekan Absen Masuk untuk berfoto.`, 'success');
    } else {
      detected = null;
      mode = 'outside';
      tulisLokasi(loc ? 'Di luar area outlet' : 'Lokasi belum terbaca');
      banner.className = 'detect-banner detect-out';
      retryBtn.style.display = 'inline-block';

      if (!loc) {
        // Pesan sesuai JENIS kegagalannya, bukan satu kalimat untuk semua.
        // "GPS mati / izin ditolak" menyuruh orang memeriksa hal yang sudah
        // benar, dan menyembunyikan hal yang sebenarnya salah.
        banner.innerHTML = `⚠️ ${galat?.pesan ?? 'Lokasi tidak bisa diambil.'}`;
      } else if (loc.accuracy > AKURASI_MAKS_TOLERANSI) {
        // Inilah kasus "izin sudah diberikan, orangnya memang di outlet, tapi
        // tetap ditolak". Sebelum ini tidak ada satu pun petunjuk kenapa.
        banner.innerHTML = `⚠️ ${pesanAkurasiBuruk(loc.accuracy)}`;
      } else {
        banner.innerHTML =
          `⚠️ Kamu <strong>di luar area outlet</strong> Berjaya manapun.` +
          (terdekat
            ? `<div style="font-size:0.74rem;opacity:0.85">Terdekat: ${esc(terdekat.name)} — ${Math.round(jarakTerdekat)} m (radius ${terdekat.geofence_radius_m ?? 100} m) · ketelitian ±${Math.round(loc.accuracy)} m</div>`
            : '');
      }
    }
    renderStoringZone();
    syncButtons();
  }

  clockInBtn.addEventListener('click', async (e) => {
    errorEl.textContent = '';
    const tombol = e.currentTarget;
    tombol.disabled = true;
    try {
      // ============ SATU KETUKAN, BUKAN DUA ============
      //
      // Tombol ini yang membuka kameranya, dan tombol konfirmasi di dalam
      // kamera bertuliskan "CLOCK IN" — jadi ketukan kedua itulah yang
      // menyelesaikan presensinya, bukan mengembalikan orangnya ke layar ini
      // untuk mencari tombol ketiga.
      const wmOutlet = mode === 'inside' ? detected.name : `${baseOutlet?.name ?? 'Tugas Luar'} (Tugas Luar)`;
      capturedIn = await openCameraCapture({
        getWatermarkText: () => formatWatermarkText(wmOutlet, 'Clock In'),
        requireFace: true,
        aksiLabel: 'CLOCK IN'
      });
      if (!capturedIn.descriptor) throw new Error('Wajah tidak terdeteksi di foto. Ulangi dengan pencahayaan cukup & wajah menghadap kamera.');
      if (!isSameFace(capturedIn.descriptor, myFaceDescriptor)) throw new Error('Wajah tidak cocok dengan yang terdaftar. Presensi ditolak.');

      const isStoring = mode === 'outside';
      if (isStoring && !storing) throw new Error('Aktifkan mode Tugas Luar/Storing dulu sebelum clock in.');

      // ============ SEDANG CUTI? (0156) ============
      //
      // DIPERIKSA SEBELUM FOTONYA DIUNGGAH.
      //
      // Urutan ini yang penting, bukan pemeriksaannya. Kalau peringatannya
      // muncul SESUDAH unggah, orang yang membatalkan meninggalkan selfie
      // yatim di Storage — berkas yang tidak ditunjuk baris presensi mana pun,
      // tidak pernah terlihat siapa pun, dan tidak pernah terhapus.
      //
      // Gagalnya pemeriksaan ini TIDAK menghalangi presensi: yang hilang cuma
      // peringatannya. Menolak clock-in karena satu RPC tambahan tidak terbaca
      // berarti menukar satu ketidaknyamanan dengan satu orang yang tidak bisa
      // absen sama sekali.
      const hariIni = tanggalWIB();
      let cutiAktif = null;
      try {
        cutiAktif = cutiPada(await cutiSayaRentang(hariIni, akhirRentangCuti(hariIni)), hariIni);
      } catch {
        cutiAktif = null;
      }
      if (cutiAktif) {
        const p = peringatanCuti(cutiAktif);
        const lanjut = await confirmDialog({
          title: p.judul,
          messageHtml: `<p>${p.pesan}</p><p style="margin:6px 0 0;font-size:0.9em;opacity:0.8">${CATATAN_LANJUT}</p>`,
          confirmText: p.lanjut,
          cancelText: 'Batal'
        });
        if (!lanjut) return;
      }
      const recordOutletId = isStoring ? nbmBase.outlet_id : detected.id;
      const recordBuId = isStoring ? nbmBase.business_unit_id : detected.business_unit_id;

      // Foto diunggah DULU, baru record dibuat -> tidak ada presensi tanpa foto.
      // Penilaian keterlambatan terhadap jadwal shift (snapshot, ikut riwayat).
      let lateInfo = { status: null, minutes: null };
      if (autoOff.off) {
        // Libur menurut kebijakan BU -> masuk hari ini tidak dinilai terlambat,
        // walau BU-nya tidak memakai modul Shift sama sekali.
        lateInfo = { status: 'off_day', minutes: null };
      } else if (shiftOutletActive) {
        // Urutannya sama dengan `hitung_ulang_status_shift` di 0160: tugas
        // luar DULU. Kalau ia jatuh ke `no_schedule`, rekap admin menampilkan
        // hari itu sebagai kelalaian menyusun jadwal — dan admin mencari
        // jadwal hilang yang sebenarnya tidak hilang.
        if (mySchedule?.is_tugas_luar) lateInfo = { status: STATUS_PRESENSI_TUGAS_LUAR, minutes: null };
        else if (mySchedule?.is_off) lateInfo = { status: 'off_day', minutes: null };
        else if (myShift) lateInfo = evaluateLateness(new Date(), myShift, shiftSettings.late_tolerance_minutes);
        else lateInfo = { status: 'no_schedule', minutes: null };
      }

      const photoPath = await uploadAttendanceSelfie({ outletId: recordOutletId, kind: 'in', file: capturedIn.blob });
      const location = await getGeolocation();
      // Kalau fix untuk pencatatan tidak membawa akurasi, pakai angka dari
      // deteksi tadi — lebih baik daripada kolomnya kosong dan keluhan
      // berikutnya kembali mustahil ditelusuri.
      if (location && location.accuracy == null && lokasiAkurasi != null) location.accuracy = lokasiAkurasi;
      await clockIn({
        userId,
        businessUnitId: recordBuId,
        outletId: recordOutletId,
        nbmBusinessUnitId: nbmBase.business_unit_id,
        nbmOutletId: nbmBase.outlet_id,
        location,
        isStoring,
        exitMethod: isStoring ? storing.method : null,
        exitReason: isStoring ? storing.reason : null,
        exitOtpCodeId: isStoring ? storing.otpCodeId : null,
        faceMatch: true,
        photoPath,
        shiftId: myShift?.id ?? null,
        shiftName: myShift?.name ?? null,
        lateMinutes: lateInfo.minutes,
        lateStatus: lateInfo.status
      });

      // Nada NAIK — lihat `suara-presensi.js`. Dibunyikan sesudah tersimpan,
      // sebelum dialognya muncul: dialog menuntut ketukan, dan bunyi sesudah
      // ketukan itu sudah terlambat untuk orang yang HP-nya di saku.
      bunyiPresensi(bunyiUntuk('clock_in'));

      // DIALOG PENEGASAN, bukan cuma toast.
      //
      // Toast hilang sendiri dalam tiga detik, dan di HP yang sedang dipegang
      // sambil berjalan ia sering tidak terbaca sama sekali. Orangnya lalu
      // menekan tombolnya lagi untuk memastikan — dan pada tombol presensi,
      // "memastikan" itu mahal. Dialog menuntut satu ketukan sadar, dan
      // ketukan itulah buktinya bahwa pesannya benar-benar sampai.
      //
      // Status terlambat SENGAJA ikut di sini, bukan disembunyikan di toast:
      // itu hal pertama yang perlu diketahui orangnya, dan yang paling mudah
      // terlewat kalau cuma lewat.
      if (lateInfo.status === 'late') {
        await infoDialog({
          title: '⚠️ Kamu sudah Clock In — tercatat Terlambat',
          bodyHtml:
            `<p>Clock in kamu tercatat, tapi <strong>${lateInfo.minutes} menit</strong> melewati toleransi.</p>` +
            '<p style="color:var(--color-text-muted);font-size:0.9rem">Kalau ada alasannya, sampaikan ke atasanmu supaya bisa dikoreksi.</p>',
          closeText: 'Oke'
        });
      } else {
        await infoDialog({
          title: isStoring ? '🚩 Kamu sudah Clock In (Tugas Luar)' : '👋 Kamu sudah Clock In',
          bodyHtml:
            `<p>${isStoring ? 'Tugas luar kamu sudah tercatat.' : 'Kehadiranmu sudah tercatat.'}</p>` +
            (lateInfo.status === 'tolerance'
              ? `<p style="font-size:0.9rem">${lateInfo.minutes} menit dari jadwal — masih dalam toleransi.</p>`
              : '') +
            `<p style="color:var(--color-text-muted);font-size:0.9rem">${
              isStoring ? 'Hati-hati di jalan!' : 'Selamat bekerja hari ini!'
            }</p>`,
          closeText: 'Oke'
        });
      }
      await renderAttendancePage(container, ctx);
    } catch (error) {
      errorEl.textContent = error.message ?? 'Gagal clock in.';
    } finally {
      // ============ `finally`, BUKAN DI DALAM `catch` ============
      //
      // Sebelumnya tombolnya hanya dinyalakan kembali saat ada GALAT. Itu
      // benar selama satu-satunya jalan keluar lebih awal adalah `throw` —
      // dan berhenti benar pada detik ada `return` di tengah, mis. saat orang
      // membatalkan peringatan "kamu sedang cuti".
      //
      // Akibatnya tombol presensi mati permanen sampai halamannya dimuat
      // ulang, pada orang yang baru saja memilih "Batal" dan berhak mencoba
      // lagi. Tidak ada galat di mana pun; tombolnya cuma tidak menjawab.
      //
      // Pada jalur sukses ini tidak berpengaruh: `renderAttendancePage`
      // menggambar ulang seluruh panelnya, jadi tombol ini sudah dibuang.
      //
      // `tombol` (= `e.currentTarget`), BUKAN `e.target`: sejak tombolnya
      // berisi ikon dan dua baris teks, ketukan di atas tulisannya membuat
      // `e.target` menunjuk `<span>` di dalamnya — dan menyalakan `disabled`
      // pada sebuah span tidak melakukan apa pun. Tombolnya akan tetap mati.
      tombol.disabled = false;
    }
  });

  runDetection();
}

// ---- Gerbang registrasi wajah ----

function renderFaceRegistrationGate(container, ctx) {
  container.innerHTML = `
    <h1>Presensi</h1>
    <div class="att-card fade-in">
      <div class="att-emoji">🙂</div>
      <h3>Daftarkan Wajah Dulu</h3>
      <p class="att-hint">
        Sebelum bisa clock in/out, daftarkan wajahmu sekali di sini. Yang disimpan hanya
        <strong>pola wajah (angka)</strong>, bukan fotonya. Kalau wajah tidak cocok saat absen, presensi ditolak.
      </p>
      <button class="primary" id="btn-register-face" style="max-width:260px">📷 Daftarkan Wajah Sekarang</button>
      <p class="error-text" id="face-register-error"></p>
    </div>
  `;

  container.querySelector('#btn-register-face').addEventListener('click', async (e) => {
    e.target.disabled = true;
    const errorEl = container.querySelector('#face-register-error');
    errorEl.textContent = '';
    try {
      const descriptor = await openFaceRegistration();
      await saveMyFaceDescriptor(descriptor);
      toast('Wajah berhasil didaftarkan.', 'success');
      // Sengaja TIDAK langsung clock in — tampilkan konfirmasi dulu.
      container.innerHTML = `
        <h1>Presensi</h1>
        <div class="att-card att-done fade-in">
          <div class="att-emoji">✅</div>
          <h3>Wajah Berhasil Didaftarkan</h3>
          <p class="att-hint">Pendaftaran wajah <strong>tidak</strong> mencatat presensi. Lanjutkan bila kamu memang mau clock in sekarang.</p>
          <button class="primary" id="btn-continue" style="max-width:260px">Lanjut ke Presensi</button>
        </div>`;
      container.querySelector('#btn-continue').addEventListener('click', () => renderAttendancePage(container, ctx));
    } catch (error) {
      errorEl.textContent = error.message ?? 'Gagal mendaftarkan wajah.';
      e.target.disabled = false;
    }
  });
}

/** Apakah timestamp ini jatuh di tanggal yang sama dengan sekarang, menurut WIB? */
function sameDayWIB(iso) {
  const opsi = { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' };
  return new Date(iso).toLocaleDateString('sv-SE', opsi) === new Date().toLocaleDateString('sv-SE', opsi);
}

/** 'Rab, 06 Agu' — dipakai menandai sesi yang dimulai hari sebelumnya. */
function fmtTanggalPendek(iso) {
  return new Date(iso).toLocaleDateString('id-ID', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'Asia/Jakarta' });
}

function formatTime(iso) {
  return new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/* fmtTanggalPanjang, jamWIB, heroHtml, dan hidupkanJam PINDAH ke
   `core/jam-hero.js` (lihat impor di atas).
   Alasannya: kartu Presensi di Beranda kini menampilkan tanggal, jam, dan
   lokasi yang sama persis. Disalin, keduanya akan menyimpang pada perubahan
   pertama yang hanya disentuh di satu sisi — dan dua layar yang menyebut jam
   berbeda merusak kepercayaan pada justru layar yang menentukan terlambat
   atau tidak. */

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
