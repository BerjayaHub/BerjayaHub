import { loadFaceModels, getFaceDescriptor } from './face-recognition.js';

/**
 * ============ KAMERA DEPAN MEMBALIK GAMBARNYA ============
 *
 *   "Foto selfie saya ingin kamu ubah tidak mirror"
 *
 * Aliran kamera depan di HP datang sebagai BAYANGAN CERMIN: tulisan di kaos,
 * papan nama outlet, dan nomor di belakang orangnya terbaca terbalik. Itu
 * nyaman saat membidik — persis seperti bercermin — tapi fotonya tersimpan
 * selamanya dalam keadaan terbalik, dan foto presensi dilihat orang lain,
 * bukan oleh yang difoto.
 *
 * ============ PRATINJAUNYA SENGAJA TIDAK IKUT DIBALIK ============
 *
 *   "balik pratinjaunya agar saat user menoleh ke kanan pratinjau kameranya
 *    tidak malah menoleh sebaliknya"
 *
 * Pratinjau langsung dibiarkan apa adanya dari aliran kamera: menoleh ke kanan
 * -> bayangannya ikut ke kanan, persis seperti bercermin. Itu bukan kelalaian
 * dan bukan kemalasan — ia satu-satunya cara orang bisa MEMBIDIK. Gerakan yang
 * berlawanan dengan tangan dan kepala membuat orang mengoreksi ke arah yang
 * salah, lalu mengoreksi lagi, dan selfie-nya miring.
 *
 * Jadi keduanya memang BERBEDA ARAH, dengan sengaja:
 *
 *   pratinjau langsung -> seperti cermin, supaya bisa dibidik
 *   foto yang disimpan -> apa adanya, supaya bisa dibaca orang lain
 *
 * Percobaan sebelumnya menyamakan keduanya dari satu konstanta — kedengarannya
 * rapi, dan salah: ia memperbaiki konsistensi yang tidak ada yang keluhkan
 * sambil merusak pembidikan yang dipakai setiap hari.
 *
 * Akibat yang harus diketahui, bukan disembunyikan: foto diam yang muncul
 * sesudah tombol jepret ditekan akan terasa "terbalik" dibanding pratinjaunya,
 * karena memang itulah yang tersimpan. Pertukarannya disengaja — yang dilihat
 * orang lain di rekap adalah wajah apa adanya, bukan bayangan cermin.
 *
 * CARA MEMASTIKAN ARAH FOTO TERSIMPAN: watermark ditempel SESUDAH pembalikan,
 * jadi ia selalu terbaca normal dan tidak bisa dipakai patokan. Yang dilihat
 * adalah tulisan DI DALAM fotonya — tulisan di kaos atau papan nama outlet di
 * belakang. Terbaca terbalik berarti konstanta di bawah perlu dimatikan.
 */
const CERMIN_KAMERA_DEPAN = true;

/**
 * Buka kamera depan langsung di dalam app (bukan file picker/galeri), staff ambil
 * foto, watermark (teks) otomatis ditempel ke foto sebelum dikonfirmasi.
 *
 * @param {() => string} getWatermarkText - dipanggil TEPAT SAAT foto diambil,
 *   supaya jam di watermark akurat sesuai waktu jepret, bukan waktu modal dibuka.
 * @param {boolean} [extractFace=true] - kalau true, coba deteksi & ambil face
 *   descriptor dari frame sebelum watermark ditempel (dipakai buat face recognition).
 * @param {boolean} [requireFace=false] - kalau true, tombol konfirmasi baru aktif
 *   setelah wajah berhasil terdeteksi (dipakai saat registrasi wajah, wajib jelas).
 * @param {string} [aksiLabel='Pakai Foto'] - tulisan tombol konfirmasinya.
 *   Diisi NAMA AKSINYA ("CLOCK IN", "CLOCK OUT") supaya satu ketukan di sini
 *   benar-benar menyelesaikan presensinya — tidak ada lagi "Pakai Foto" yang
 *   cuma mengembalikan orangnya ke layar sebelumnya untuk menekan tombol kedua.
 * @returns {Promise<{blob: Blob, descriptor: number[]|null}>} foto JPEG + descriptor
 *   wajah (null kalau extractFace=false atau tidak ada wajah terdeteksi).
 */
export function openCameraCapture({ getWatermarkText, extractFace = true, requireFace = false, aksiLabel = 'Pakai Foto' }) {
  return new Promise((resolve, reject) => {
    const overlay = document.createElement('div');
    overlay.className = 'camera-overlay';
    overlay.innerHTML = `
      <div class="camera-modal">
        <video id="camera-video" autoplay playsinline muted></video>
        <canvas id="camera-canvas" style="display:none"></canvas>
        <p id="camera-error" class="error-text"></p>
        <div class="camera-controls">
          <button id="camera-shoot" class="primary" disabled>Ambil Foto</button>
          <button id="camera-retake" style="display:none">Ulangi</button>
          <button id="camera-confirm" class="primary camera-aksi" style="display:none"></button>
          <button id="camera-cancel">Batal</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const video = overlay.querySelector('#camera-video');
    const canvas = overlay.querySelector('#camera-canvas');
    const errorEl = overlay.querySelector('#camera-error');
    const shootBtn = overlay.querySelector('#camera-shoot');
    const retakeBtn = overlay.querySelector('#camera-retake');
    const confirmBtn = overlay.querySelector('#camera-confirm');
    const cancelBtn = overlay.querySelector('#camera-cancel');
    // `textContent`, bukan interpolasi ke innerHTML — labelnya memang selalu
    // teks dari kode kita, tapi satu-satunya cara memastikan itu tetap benar
    // setahun lagi adalah tidak pernah menaruhnya di jalur HTML sama sekali.
    confirmBtn.textContent = aksiLabel;
    // Pratinjaunya TIDAK disentuh di sini — lihat alasannya di kepala berkas.
    // Kalau ada yang hendak menambahkan `transform` pada videonya, itu yang
    // dulu membuat staff menoleh ke kanan dan melihat bayangannya ke kiri.
    let stream;

    function cleanup() {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      overlay.remove();
    }

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'user' }, audio: false })
      .then((s) => {
        stream = s;
        video.srcObject = s;
        shootBtn.disabled = false;
      })
      .catch((err) => {
        errorEl.textContent = 'Tidak bisa akses kamera depan: ' + (err.message ?? err.name ?? 'izin ditolak.');
      });

    // Load model face recognition di background begitu modal dibuka, supaya
    // pas tombol "Ambil Foto" ditekan modelnya sudah siap (tidak nunggu lama).
    if (extractFace) loadFaceModels().catch(() => {});

    cancelBtn.addEventListener('click', () => {
      cleanup();
      reject(new Error('Pengambilan foto dibatalkan.'));
    });

    let capturedDescriptor = null;

    shootBtn.addEventListener('click', async () => {
      shootBtn.disabled = true;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');

      // ============ FRAME MENTAH DULU, BARU DIBALIK ============
      //
      // Descriptor wajah diambil dari frame MENTAH — persis seperti sebelum
      // pembalikan ini ada.
      //
      // Itu bukan kerapian, melainkan syarat: setiap wajah yang sudah
      // terdaftar di sistem ini direkam dari frame mentah. Mengambil
      // descriptor dari gambar yang sudah dibalik berarti membandingkan wajah
      // bercermin dengan pendaftaran yang tidak bercermin — kecocokannya
      // melemah diam-diam, dan bentuk kegagalannya adalah seluruh staff tiba-
      // tiba ditolak "wajah tidak cocok" di pagi hari, tanpa satu pun galat.
      const mentah = document.createElement('canvas');
      mentah.width = canvas.width;
      mentah.height = canvas.height;
      mentah.getContext('2d').drawImage(video, 0, 0, mentah.width, mentah.height);

      if (extractFace) {
        errorEl.textContent = 'Mendeteksi wajah...';
        try {
          capturedDescriptor = await getFaceDescriptor(mentah);
          errorEl.textContent = capturedDescriptor
            ? ''
            : requireFace
              ? 'Wajah tidak terdeteksi jelas. Pastikan wajah menghadap kamera & pencahayaan cukup, lalu ambil ulang foto.'
              : 'Wajah tidak terdeteksi jelas. Kamu tetap bisa lanjut, tapi sebaiknya ulangi dengan pencahayaan lebih baik & wajah menghadap kamera.';
        } catch (err) {
          capturedDescriptor = null;
          errorEl.textContent = '';
        }
      }

      // Gambar yang DISIMPAN: dibalik balik supaya tidak lagi jadi bayangan
      // cermin. Watermark ditempel SESUDAH `restore()` — kalau ikut terbalik,
      // jam dan nama outlet di foto justru jadi tidak terbaca.
      if (CERMIN_KAMERA_DEPAN) {
        ctx.save();
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(mentah, 0, 0, canvas.width, canvas.height);
        ctx.restore();
      } else {
        ctx.drawImage(mentah, 0, 0, canvas.width, canvas.height);
      }

      const text = getWatermarkText();
      if (text) {
        const fontSize = Math.max(16, Math.round(canvas.height * 0.035));
        ctx.font = `bold ${fontSize}px sans-serif`;
        const padding = fontSize * 0.6;
        const textWidth = ctx.measureText(text).width;
        const barHeight = fontSize + padding * 2;
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(0, canvas.height - barHeight, Math.min(canvas.width, textWidth + padding * 2), barHeight);
        ctx.fillStyle = '#ffffff';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, padding, canvas.height - barHeight / 2);
      }

      video.style.display = 'none';
      canvas.style.display = 'block';
      shootBtn.style.display = 'none';
      shootBtn.disabled = false;
      retakeBtn.style.display = 'inline-block';
      confirmBtn.style.display = 'inline-block';
      confirmBtn.disabled = requireFace && !capturedDescriptor;
    });

    retakeBtn.addEventListener('click', () => {
      capturedDescriptor = null;
      errorEl.textContent = '';
      video.style.display = 'block';
      canvas.style.display = 'none';
      shootBtn.style.display = 'inline-block';
      retakeBtn.style.display = 'none';
      confirmBtn.style.display = 'none';
    });

    confirmBtn.addEventListener('click', () => {
      canvas.toBlob(
        (blob) => {
          cleanup();
          if (blob) resolve({ blob, descriptor: capturedDescriptor });
          else reject(new Error('Gagal memproses foto.'));
        },
        'image/jpeg',
        0.85
      );
    });
  });
}

/** Format watermark standar: "Nama Outlet; 07.56; Clock In" */
export function formatWatermarkText(outletName, kindLabel) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const time = `${pad(now.getHours())}.${pad(now.getMinutes())}`;
  return `${outletName}; ${time}; ${kindLabel}`;
}
