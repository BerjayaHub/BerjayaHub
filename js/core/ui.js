import { dorongLapis, pasangPenanyaKeluar, bersihkanIsian } from './navigasi.js';
// =========================================================
// UI helpers bersama: toast (pop up notifikasi) + modal
// (konfirmasi & form dengan dropdown). Dipakai Staff App & Admin Portal
// supaya gaya notifikasi/pop up konsisten di seluruh aplikasi.
// =========================================================

import { formatThousands, parseNumber, attachThousandsInput, formatRibuanDesimal, bacaRupiah, attachRupiahInput } from './format.js';
import { photoInputHtml, wirePhotoInput } from './photo-input.js';

// ---- Toast / pop up notifikasi ----

function ensureToastRoot() {
  let root = document.getElementById('toast-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'toast-root';
    root.className = 'toast-root';
    document.body.appendChild(root);
  }
  return root;
}

const TOAST_ICON = { success: '✓', error: '✕', info: 'ℹ', warning: '⚠' };

// Penanya untuk konfirmasi "tinggalkan isian?". Disuntik dari sini karena
// confirmDialog ada di file ini — navigasi.js sengaja tidak mengimpornya balik.
pasangPenanyaKeluar(() =>
  confirmDialog({
    title: 'Tinggalkan halaman ini?',
    message: 'Ada isian yang belum disimpan. Kalau keluar sekarang, isian itu hilang.',
    confirmText: 'Tinggalkan',
    cancelText: 'Lanjut mengisi',
    danger: true
  })
);

/**
 * Tampilkan pop up notifikasi singkat di pojok layar.
 *
 * @param {number} [timeout] ms. Bawaannya beda per jenis: pesan KESALAHAN
 *   bertahan dua kali lebih lama.
 *
 *   3,4 detik cukup untuk "Tersimpan", tapi tidak cukup untuk kalimat seperti
 *   "Koreksi tidak tersimpan — kamu bukan admin outlet presensi ini." Pesan
 *   yang hilang sebelum selesai dibaca sama saja dengan tidak pernah ada, dan
 *   justru pesan kesalahan yang paling perlu sampai.
 */
export function toast(message, type = 'success', timeout = type === 'error' || type === 'warning' ? 7000 : 3400) {
  // Toast SUKSES adalah isyarat "tersimpan" yang dipakai seragam di seluruh
  // aplikasi. Dipakai juga untuk mematikan tanda "ada isian belum tersimpan",
  // supaya orang tidak ditanya lagi setelah menyimpan.
  if (type === 'success') bersihkanIsian();
  const root = ensureToastRoot();
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.innerHTML = `<span class="toast-icon">${TOAST_ICON[type] ?? 'ℹ'}</span><span class="toast-msg"></span>`;
  el.querySelector('.toast-msg').textContent = message;
  root.appendChild(el);
  // trigger animasi masuk
  requestAnimationFrame(() => el.classList.add('show'));
  const remove = () => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 220);
  };
  const timer = setTimeout(remove, timeout);
  el.addEventListener('click', () => {
    clearTimeout(timer);
    remove();
  });
  return remove;
}

// ---- Modal dasar ----

function buildOverlay() {
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  return overlay;
}

/**
 * Daftarkan dialog ini sebagai satu lapis Back.
 *
 * Tanpa ini, menekan Back saat dialog terbuka akan meninggalkan halaman —
 * gerakan yang secara naluri berarti "batal", tapi berakibat keluar dari modul
 * atau bahkan dari aplikasi. Sekarang Back menutup dialognya, persis seperti
 * yang diharapkan orang.
 *
 * @param {() => void} tutup fungsi penutup dialog
 * @returns {() => void} pembersih, dipanggil kalau dialog ditutup lewat tombol
 */
function lapisDialog(nama, tutup) {
  let lewatBack = false;
  const lepas = dorongLapis(nama, () => {
    lewatBack = true;
    tutup();
  });
  // Kalau penutupan datang dari Back, entri history-nya sudah dikonsumsi
  // browser — memanggil `lepas()` lagi akan memundurkan satu langkah TAMBAHAN
  // dan melempar orangnya keluar modul.
  return () => {
    if (!lewatBack) lepas();
  };
}

/**
 * Modal konfirmasi. Return Promise<boolean> — true kalau user klik tombol utama.
 */
/**
 * Dialog konfirmasi.
 *
 * ============ `message` TEKS, `messageHtml` MARKUP ============
 *
 * `message` dipasang lewat `textContent`, dan itu default yang benar: isinya
 * sering memuat nama barang, nama orang, atau catatan yang diketik staff, dan
 * tidak satu pun dari itu boleh berubah jadi HTML.
 *
 * Tapi selama ini TIDAK ADA jalan lain. Pemanggil yang perlu menebalkan satu
 * angka menulis `<strong>` di `message`, dan hasilnya tag mentahnya terpampang
 * di layar:
 *
 *     <p>Sudah dikirim untuk 2026-10-02.</p><p style="margin:6px 0 0">Kirim
 *     ulang paksa? Pakai ini kalau penandanya ada tapi pesannya tidak pernah
 *     sampai.</p>
 *
 * Tidak ada galat di mana pun — `textContent` memang mengerjakan persis apa
 * yang diminta. Yang salah adalah anggapan pemanggilnya, dan tidak ada apa pun
 * yang memberitahunya. **14 tempat** di aplikasi ini sudah begitu, sebagian
 * sejak lama, dan tak satu pun pernah dilaporkan sebagai bug — tagnya terbaca
 * sebagai "aplikasinya memang begitu".
 *
 * Jadi sekarang ada dua pintu, dan yang berbahaya harus disebut namanya:
 * `messageHtml` dipasang lewat `innerHTML`, jadi pemanggilnya WAJIB sudah
 * meng-escape apa pun yang berasal dari pengguna. `audit-dialog-html.cjs`
 * menolak tag HTML yang tertinggal di `message`.
 */
/**
 * `aksiKedua` — SATU tombol tambahan, bukan daftar tombol.
 *
 * Dipakai saat satu keputusan punya DUA bentuk yang sah dan akibatnya
 * berbeda — mis. menutup opname menyeluruh vs parsial. Menaruhnya sebagai
 * pilihan di dialog, bukan sebagai dua tombol terpisah di halaman, karena
 * yang membedakan keduanya adalah ANGKA yang baru terbaca di dialog ini.
 *
 * Nilainya dipulangkan apa adanya (`{ teks, nilai, danger }` -> `nilai`), jadi
 * pemanggil membedakan tiga hasil: `false` (batal), `true` (tombol utama),
 * dan nilai apa pun yang ia tentukan sendiri untuk tombol kedua.
 *
 * Sengaja dibatasi satu: dialog dengan tiga tombol aksi sudah berhenti jadi
 * konfirmasi dan berubah jadi menu — dan menu yang muncul tiba-tiba di tengah
 * pekerjaan dibaca sambil lalu.
 */
export function confirmDialog({
  title = 'Konfirmasi',
  message = '',
  messageHtml = '',
  confirmText = 'Ya',
  cancelText = 'Batal',
  aksiKedua = null,
  danger = false
} = {}) {
  return new Promise((resolve) => {
    const overlay = buildOverlay();
    overlay.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3 class="modal-title">${escapeHtml(title)}</h3>
        <p class="modal-text"></p>
        <div class="modal-actions">
          <button type="button" class="btn-ghost" data-act="cancel">${escapeHtml(cancelText)}</button>
          ${
            aksiKedua
              ? `<button type="button" class="${aksiKedua.danger ? 'btn-danger' : 'primary'} btn-inline" data-act="dua">${escapeHtml(
                  aksiKedua.teks ?? 'Pilihan lain'
                )}</button>`
              : ''
          }
          <button type="button" class="${danger ? 'btn-danger' : 'primary'} btn-inline" data-act="ok">${escapeHtml(confirmText)}</button>
        </div>
      </div>
    `;
    const kotakTeks = overlay.querySelector('.modal-text');
    // `messageHtml` menang kalau diisi. Keduanya tidak pernah digabung:
    // menggabungkannya berarti separuh kalimat ter-escape dan separuhnya tidak,
    // yang jauh lebih sulit dilihat daripada salah satunya saja.
    if (messageHtml) kotakTeks.innerHTML = messageHtml;
    else kotakTeks.textContent = message;
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('show'));

    let lepasLapis = () => {};
    const close = (result) => {
      lepasLapis();
      overlay.classList.remove('show');
      setTimeout(() => overlay.remove(), 200);
      resolve(result);
    };
    // Back = batal. Itu arti yang paling wajar, dan sebelumnya justru berarti
    // keluar dari modul.
    lepasLapis = lapisDialog('konfirmasi', () => close(false));
    overlay.querySelector('[data-act="ok"]').addEventListener('click', () => close(true));
    overlay
      .querySelector('[data-act="dua"]')
      ?.addEventListener('click', () => close(aksiKedua?.nilai ?? 'kedua'));
    overlay.querySelector('[data-act="cancel"]').addEventListener('click', () => close(false));
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close(false);
    });
  });
}

/**
 * Modal berisi form. `fields` = array field:
 *   { name, label, type, value, options, required, placeholder, min, minlength, accept, help }
 *   type: text | password | email | tel | number | color | select | file | checkbox
 * `onReady(form, helpers)` opsional buat wiring dropdown bergantung (mis. outlet ikut BU).
 *
 * Return Promise<Object|null> — object nilai field kalau disimpan, null kalau dibatalkan.
 * Untuk field file, nilainya berupa objek File (atau null).
 */
export function formDialog({
  title = 'Form',
  description = '',
  fields = [],
  submitText = 'Simpan',
  cancelText = 'Batal',
  // Tombol simpannya merah, untuk form yang tindakannya MERUSAK — membatalkan
  // nota, misalnya, yang menarik stok dan mengembalikan uang.
  //
  // Ada di sini, bukan cuma di `confirmDialog`, karena tindakan merusak yang
  // butuh isian (alasan wajib) tidak bisa memakai `confirmDialog`. Tanpa opsi
  // ini, satu-satunya pilihan adalah mengirim `danger: true` yang DIABAIKAN
  // diam-diam — persis bentuk kegagalan yang pernah menghapus kolom pemegang
  // kas dari dialog tanpa satu pun tanda.
  danger = false,
  // 'dokumen' = form bergaya dokumen (kepala + tabel baris). Melebar mengikuti
  // layar di desktop, tetap menumpuk di HP. Dipisah dari `modal-lebar` yang
  // cuma 560px: tabel 8 kolom di 560px menyisakan ~60px per kolom, dan
  // angkanya terpotong di layar yang sebenarnya muat.
  lebar = '',
  onReady
} = {}) {
  return new Promise((resolve) => {
    const overlay = buildOverlay();
    overlay.innerHTML = `
      <div class="modal-card modal-form${
        lebar === 'dokumen'
          ? ' modal-dokumen'
          : // Dialog yang memuat komponen tertanam butuh ruang lebih: isinya bukan
            // deretan kotak sebaris-satu, melainkan baris berisi beberapa isian.
            fields.some((f) => f.type === 'html')
            ? ' modal-lebar'
            : ''
      }" role="dialog" aria-modal="true">
        <h3 class="modal-title">${escapeHtml(title)}</h3>
        ${description ? `<p class="modal-text">${escapeHtml(description)}</p>` : ''}
        <form class="modal-body"></form>
        <p class="error-text modal-error" style="min-height:0"></p>
        <div class="modal-actions">
          <button type="button" class="btn-ghost" data-act="cancel">${escapeHtml(cancelText)}</button>
          <button type="submit" class="${danger ? 'btn-danger' : 'primary'} btn-inline" data-act="ok">${escapeHtml(submitText)}</button>
        </div>
      </div>
    `;
    const form = overlay.querySelector('.modal-body');
    form.innerHTML = fields.map(fieldHtml).join('');
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('show'));

    // Auto-format ribuan untuk field 'money' & 'qty'.
    fields.filter((f) => f.type === 'money' || f.type === 'qty').forEach((f) => attachThousandsInput(form.elements[f.name]));
    // `rupiah` DIPISAH dari `money`, dan bukan karena rewel.
    //
    // `money` membuang semua non-digit, jadi ia hanya benar untuk rupiah bulat.
    // Harga bahan per satuan-pakai tidak bulat — cabai Rp13,80/gram akan
    // tersimpan sebagai Rp1.380 di kotak `money`, seratus kali lipat, tanpa
    // satu pun tanda bahwa itu terjadi.
    fields.filter((f) => f.type === 'rupiah').forEach((f) => attachRupiahInput(form.elements[f.name]));

    // Aktifkan search-select fuzzy. `f.onChange` dipakai untuk field bertingkat
    // (mis. Merk -> Tipe): opsi field turunan cukup di-mutate di tempat
    // (`opts.length = 0; opts.push(...)`) karena wireSearchSelect membaca array
    // yang sama setiap kali daftar digambar.
    fields
      .filter((f) => f.type === 'searchselect')
      .forEach((f) => wireSearchSelect(form.querySelector(`.search-select[data-name="${f.name}"]`), f.options ?? [], f.onChange));

    // Field foto: dua tombol (Kamera diutamakan, lalu Galeri). Pembaca file-nya
    // disimpan supaya submit() bisa mengambil hasilnya — tidak bisa lewat
    // form.elements karena ada DUA input untuk satu nama field.
    const bacaFoto = new Map();
    fields.filter((f) => f.type === 'photo').forEach((f) => bacaFoto.set(f.name, wirePhotoInput(form, f.name)));

    const errorEl = overlay.querySelector('.modal-error');
    /** Fungsi-fungsi yang menyumbang nilai tambahan saat submit. */
    const pengumpul = [];
    let lepasLapis = () => {};
    const close = (result) => {
      lepasLapis();
      overlay.classList.remove('show');
      setTimeout(() => overlay.remove(), 200);
      resolve(result);
    };
    lepasLapis = lapisDialog('form', () => close(null));

    const submit = () => {
      const values = {};
      for (const f of fields) {
        // Field foto punya dua input (kamera + galeri) dengan satu nama logis,
        // jadi form.elements tidak bisa dipakai — dibaca lewat pembacanya sendiri.
        if (f.type === 'photo') {
          values[f.name] = bacaFoto.get(f.name)?.() ?? null;
          if (f.required && !values[f.name]) {
            errorEl.textContent = `"${f.label}" wajib diisi.`;
            return;
          }
          continue;
        }
        const input = form.elements[f.name];
        if (!input) continue;
        let rawEmpty = false;
        if (f.type === 'file') {
          values[f.name] = input.files[0] ?? null;
          rawEmpty = !values[f.name];
        } else if (f.type === 'checkbox') {
          values[f.name] = input.checked;
        } else if (f.type === 'money' || f.type === 'qty') {
          rawEmpty = String(input.value).trim() === '';
          values[f.name] = parseNumber(input.value);
        } else if (f.type === 'rupiah') {
          rawEmpty = String(input.value).trim() === '';
          // `null` untuk kosong, BUKAN 0 — nol berarti barangnya gratis, dan
          // pemanggil harus bisa membedakan keduanya.
          values[f.name] = bacaRupiah(input.value);
        } else {
          values[f.name] = typeof input.value === 'string' ? input.value.trim() : input.value;
          rawEmpty = values[f.name] === '' || values[f.name] == null;
        }
        if (f.required && rawEmpty) {
          errorEl.textContent = `"${f.label}" wajib diisi.`;
          input.focus();
          return;
        }
        if (f.minlength && typeof values[f.name] === 'string' && values[f.name].length > 0 && values[f.name].length < f.minlength) {
          errorEl.textContent = `"${f.label}" minimal ${f.minlength} karakter.`;
          input.focus();
          return;
        }
      }

      // Field yang tidak tergambar berarti dialognya TIDAK UTUH.
      //
      // Menyimpan dari dialog yang separuh tergambar berarti mengirim keadaan
      // yang tidak pernah dilihat siapa pun. Untuk edit nota, "barang" yang
      // tidak tergambar akan terkirim sebagai `undefined` — kebetulan aman
      // sekarang (server membacanya sebagai "jangan sentuh"), tapi bergantung
      // pada kebetulan itu adalah cara paling mudah kehilangan data besok.
      const takTergambar = form.querySelector('[data-tipe-tak-dikenal]');
      if (takTergambar) {
        errorEl.textContent =
          'Sebagian isian tidak bisa ditampilkan, jadi perubahan ini tidak disimpan. ' +
          'Tutup lalu buka lagi aplikasinya (versinya masih lama di perangkat ini).';
        return;
      }

      // Nilai dari komponen tertanam disatukan DI SINI, sementara dialognya
      // masih berdiri. Kalau salah satunya mengembalikan pesan kesalahan
      // (string), penyimpanannya dibatalkan dan pesan itu ditampilkan apa
      // adanya — komponen tertanam tahu aturannya sendiri jauh lebih baik
      // daripada dialog yang cuma menampungnya.
      for (const fn of pengumpul) {
        const hasil = fn();
        if (typeof hasil === 'string') {
          errorEl.textContent = hasil;
          return;
        }
        Object.assign(values, hasil ?? {});
      }

      close(values);
    };

    overlay.querySelector('[data-act="ok"]').addEventListener('click', (e) => {
      e.preventDefault();
      submit();
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submit();
    });
    overlay.querySelector('[data-act="cancel"]').addEventListener('click', () => close(null));
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close(null);
    });

    if (typeof onReady === 'function') {
      onReady(form, {
        close,
        setError: (m) => (errorEl.textContent = m || ''),
        // Daftarkan fungsi yang menyumbang nilai saat Simpan ditekan.
        //
        // KENAPA BUKAN "baca saja sesudah dialognya ditutup": `close()`
        // menjadwalkan `overlay.remove()` 200 ms kemudian (animasi keluar),
        // jadi membaca DOM sesudah `await` KEBETULAN masih berhasil. Bergantung
        // pada jeda animasi adalah ketergantungan yang tidak terlihat di kode
        // mana pun — ia akan patah pada hari seseorang mempercepat animasinya,
        // dan patahnya berupa data yang hilang tanpa pesan.
        kumpulkan: (fn) => pengumpul.push(fn)
      });
    }
  });
}

/**
 * Modal info sederhana (judul + isi HTML tepercaya + tombol Tutup).
 *
 * `onReady(body, { close })` dipanggil SAAT dialognya masih hidup. Ini bukan
 * kemewahan: `await infoDialog(...)` baru selesai ketika dialognya DITUTUP,
 * jadi memasang listener sesudah `await` menghasilkan tombol yang tidak pernah
 * bisa ditekan — dan tombolnya tetap tampak normal, jadi kegagalannya tidak
 * kelihatan sampai ada yang mencoba menekannya. Tombol "Unduh Excel" di dalam
 * dialog rincian Opname sempat mati persis karena itu.
 */
/**
 * `closeText` BAWAANNYA TETAP 'Tutup'.
 *
 * Dialog ini dipakai belasan layar untuk menampilkan rincian, dan di sana
 * "Tutup" memang kata yang benar. Yang butuh "Oke" adalah dialog PENEGASAN —
 * "kamu sudah clock in" — di mana "Tutup" terbaca seperti membatalkan sesuatu
 * yang justru baru saja berhasil.
 */
export function infoDialog({ title = 'Detail', bodyHtml = '', closeText = 'Tutup', onReady } = {}) {
  return new Promise((resolve) => {
    const overlay = buildOverlay();
    overlay.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3 class="modal-title">${escapeHtml(title)}</h3>
        <div class="modal-info-body">${bodyHtml}</div>
        <div class="modal-actions">
          <button type="button" class="primary btn-inline" data-act="close">${escapeHtml(closeText)}</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('show'));
    let lepasLapis = () => {};
    const close = () => {
      lepasLapis();
      overlay.classList.remove('show');
      setTimeout(() => overlay.remove(), 200);
      resolve();
    };
    lepasLapis = lapisDialog('dialog', () => close());
    overlay.querySelector('[data-act="close"]').addEventListener('click', close);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close();
    });

    if (typeof onReady === 'function') {
      onReady(overlay.querySelector('.modal-info-body'), { close });
    }
  });
}

/**
 * Dialog "Bagikan" tanpa API: teks bisa diedit, lalu dibagikan lewat share
 * sheet native (navigator.share), WhatsApp (wa.me), atau disalin. Untuk kirim
 * manual ke staff/PIC via chat.
 */
/**
 * Dialog bagikan teks. `phone` opsional: kalau diisi, tombol WhatsApp membuka
 * chat ke nomor itu langsung (wa.me/<nomor>) — dipakai modul Reservasi untuk
 * mengirim konfirmasi ke customer tanpa WhatsApp API.
 */
export function shareDialog({ title = 'Bagikan', helper = '', defaultMessage = '', phone = '', email = '', subject = '' } = {}) {
  return new Promise((resolve) => {
    const overlay = buildOverlay();
    const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
    overlay.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true">
        <h3 class="modal-title">${escapeHtml(title)}</h3>
        ${helper ? `<p class="modal-text">${escapeHtml(helper)}</p>` : ''}
        ${
          phone
            ? `<p class="modal-text" style="margin-top:-6px">Tombol WhatsApp akan membuka chat ke
                 <strong style="font-family:ui-monospace,Menlo,monospace">+${escapeHtml(String(phone).replace(/\D/g, ''))}</strong>.</p>`
            : ''
        }
        ${
          email
            ? `<p class="modal-text" style="margin-top:-6px">Tombol Email akan membuka aplikasi email dengan tujuan
                 <strong style="font-family:ui-monospace,Menlo,monospace">${escapeHtml(email)}</strong> sudah terisi.</p>`
            : ''
        }
        <div class="field">
          <label for="share-text">Pesan (bisa diedit)</label>
          <textarea id="share-text" rows="4" class="share-textarea"></textarea>
        </div>
        <div class="modal-actions" style="flex-wrap:wrap">
          <button type="button" class="btn-ghost" data-act="close">Tutup</button>
          <button type="button" class="btn-ghost" data-act="copy">Salin</button>
          <button type="button" class="btn-inline btn-whatsapp" data-act="wa">${phone ? 'Kirim ke Customer' : 'WhatsApp'}</button>
          ${email ? `<button type="button" class="btn-inline" data-act="email">✉️ Email</button>` : ''}
          ${canShare ? `<button type="button" class="primary btn-inline" data-act="share">Bagikan…</button>` : ''}
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    const ta = overlay.querySelector('#share-text');
    ta.value = defaultMessage;
    requestAnimationFrame(() => overlay.classList.add('show'));

    let lepasLapis = () => {};
    const close = () => {
      lepasLapis();
      overlay.classList.remove('show');
      setTimeout(() => overlay.remove(), 200);
      resolve();
    };
    lepasLapis = lapisDialog('dialog', () => close());
    overlay.querySelector('[data-act="close"]').addEventListener('click', close);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close();
    });
    overlay.querySelector('[data-act="copy"]').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(ta.value);
        toast('Teks disalin.', 'success');
      } catch {
        toast('Gagal menyalin teks.', 'error');
      }
    });
    overlay.querySelector('[data-act="wa"]').addEventListener('click', () => {
      const tujuan = String(phone ?? '').replace(/\D/g, '');
      window.open(`https://wa.me/${tujuan}?text=` + encodeURIComponent(ta.value), '_blank');
    });
    // Email: mailto: dengan tujuan SUDAH TERISI dari form, bukan share sheet
    // kosong yang memaksa admin mengetik ulang alamatnya. Tanpa ini, alamat
    // email yang sudah susah payah diminta di formulir jadi tidak pernah dipakai.
    //
    // Isi pesannya diambil dari textarea saat diklik (bukan `defaultMessage`),
    // supaya suntingan admin ikut terkirim.
    overlay.querySelector('[data-act="email"]')?.addEventListener('click', () => {
      const url =
        `mailto:${encodeURIComponent(email)}` +
        `?subject=${encodeURIComponent(subject || title)}` +
        `&body=${encodeURIComponent(ta.value)}`;
      // location.href, BUKAN window.open: sebagian browser memblokir popup ke
      // skema non-http, dan yang muncul cuma tab kosong tanpa pesan apa pun.
      window.location.href = url;
    });

    overlay.querySelector('[data-act="share"]')?.addEventListener('click', async () => {
      try {
        await navigator.share({ text: ta.value });
        close();
      } catch {
        // user membatalkan share sheet -> biarkan dialog tetap terbuka
      }
    });
  });
}

// ---- Search-select (dropdown dengan pencarian fuzzy) ----

export function fuzzyMatch(query, text) {
  const q = String(query ?? '').toLowerCase().trim();
  const t = String(text ?? '').toLowerCase();
  if (!q) return true;
  if (t.includes(q)) return true;
  let i = 0;
  for (const ch of t) {
    if (ch === q[i]) i++;
    if (i >= q.length) return true;
  }
  return false;
}

/**
 * Teks yang DITAMPILKAN untuk sebuah opsi — label, plus keterangannya.
 *
 * ============ KENAPA INI TERPISAH DARI `label` ============
 *
 * Pencarian di `wireSearchSelect` mencocokkan `o.label`, dan ia harus tetap
 * begitu. Kalau keterangan "1 PACK@100PCS = 100 pcs" ikut masuk ke `label`,
 * mengetik `100` akan memunculkan setiap barang yang isi pack-nya 100 — bukan
 * barang yang namanya memuat 100. Untuk 279 bahan itu berarti kotak carinya
 * berhenti menyaring apa pun, dan tidak ada yang akan menyebutnya kerusakan;
 * ia cuma "jadi kurang enak dipakai".
 *
 * Jadi: `label` untuk MENCOCOKKAN, `teksOpsi()` untuk MENAMPILKAN.
 */
export function teksOpsi(o) {
  const hint = String(o?.hint ?? '').trim();
  return hint ? `${o?.label ?? ''} — ${hint}` : String(o?.label ?? '');
}

/**
 * Teks untuk KOTAKNYA — berbeda dari teks untuk daftarnya saat `allowCreate`.
 *
 * ============ KENAPA KEDUANYA TIDAK BOLEH SAMA ============
 *
 * Pada field `allowCreate`, isi kotak teks ITULAH nilainya: `blur` menyalin
 * `input.value` ke input tersembunyi supaya nama yang diketik sendiri ikut
 * tersimpan. Jadi begitu keterangan ikut ditempel ke kotaknya, keterangan itu
 * ikut jadi bagian nilainya.
 *
 * Yang terjadi sungguhan, dan direproduksi sebelum baris ini ditulis: dialog
 * Edit nota dibuka, kotaknya disentuh, lalu ditinggalkan TANPA mengetik
 * apa pun —
 *
 *     sebelum : "CV BADANSA JAYA ABADI"
 *     sesudah : "CV BADANSA JAYA ABADI — kode ESB CK18"
 *
 * — dan daftarnya menawarkan `+ Tambah "CV BADANSA JAYA ABADI — kode ESB CK18"`
 * seolah itu supplier yang berbeda. Notanya tersimpan dengan nama itu, lalu
 * tertahan saat diekspor dengan alasan "supplier tidak dikenal".
 *
 * Maka: keterangan tetap tampil di DAFTARNYA (di sana ia menolong memilih),
 * tapi tidak pernah masuk ke kotaknya ketika kotak itu merangkap nilai.
 */
function teksKotak(o, allowCreate) {
  return allowCreate ? String(o?.label ?? '') : teksOpsi(o);
}

export function renderSearchSelect({ name, options, value = '', placeholder = 'Ketik untuk cari…', allowCreate = false }) {
  const selected = options.find((o) => String(o.value) === String(value ?? ''));
  // Untuk field bebas (allowCreate), nilai yang belum ada di daftar tetap ditampilkan.
  const shownLabel = selected ? teksKotak(selected, allowCreate) : allowCreate ? value ?? '' : '';
  return `
    <div class="search-select" data-name="${escapeAttr(name)}"${allowCreate ? ' data-allow-create="1"' : ''}>
      <input type="hidden" name="${escapeAttr(name)}" value="${escapeAttr(value ?? '')}" />
      <input type="text" class="ss-input" autocomplete="off" placeholder="${escapeAttr(placeholder)}" value="${escapeAttr(shownLabel)}" />
      <ul class="ss-list" hidden></ul>
    </div>`;
}

export function wireSearchSelect(widget, options, onChange) {
  if (!widget) return;
  const hidden = widget.querySelector('input[type="hidden"]');
  const input = widget.querySelector('.ss-input');
  const list = widget.querySelector('.ss-list');
  const allowCreate = widget.dataset.allowCreate === '1';

  // ============ DAFTARNYA MENGAMBANG DI BODY, BUKAN DI TEMPATNYA ============
  //
  // Bug yang membuat pencariannya tampak TIDAK ADA sama sekali.
  //
  // `.ss-list` tadinya `position: absolute` di dalam `.search-select`. Begitu
  // kotaknya berada di dalam wadah yang bisa digulir — tabel baris di dialog
  // Invoice Korporat memakai `.table-scroll`, dan satu sumbu `overflow: auto`
  // membuat sumbu satunya ikut memotong — daftar hasilnya terpotong habis oleh
  // tepi wadah itu. Penyaringannya tetap berjalan, hasilnya tetap dihitung,
  // dan yang mengetik "shell" melihat KOSONG. Tidak ada galat, tidak ada
  // petunjuk; satu-satunya kesimpulan yang masuk akal baginya adalah
  // "pencariannya belum dibuat".
  //
  // `position: fixed` saja TIDAK cukup: `.modal-card` punya `transform`, dan
  // elemen ber-transform menjadi containing block bagi keturunan `fixed` —
  // wadah yang memotong tadi tetap berada di antaranya. Jadi daftarnya
  // benar-benar DIPINDAH ke `document.body` selama terbuka, lalu dikembalikan.
  const taruhDiBody = () => {
    if (list.parentElement !== document.body) {
      document.body.appendChild(list);
      list.classList.add('ss-floating');
    }
    const r = input.getBoundingClientRect();
    list.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - 268))}px`;
    list.style.top = `${r.bottom + 4}px`;
    list.style.minWidth = `${Math.max(r.width, 260)}px`;
    // Ruang yang tersisa di bawah kotaknya. Daftar setinggi 240px di kotak
    // yang berada 100px dari dasar layar akan keluar layar, dan pilihan yang
    // tidak bisa digulir ke sana sama saja dengan tidak ada.
    list.style.maxHeight = `${Math.max(140, window.innerHeight - r.bottom - 16)}px`;
  };
  const kembalikan = () => {
    list.classList.remove('ss-floating');
    list.removeAttribute('style');
    if (list.parentElement !== widget) widget.appendChild(list);
  };
  const sembunyikan = () => {
    list.hidden = true;
    kembalikan();
  };
  // Layar yang digulir saat daftarnya terbuka membuatnya tertinggal di tempat
  // lamanya — menempel di atas isi lain, menunjuk kotak yang sudah pindah.
  const ikutGulir = () => {
    if (list.hidden) return;
    if (!input.isConnected) return sembunyikan();
    taruhDiBody();
  };
  window.addEventListener('scroll', ikutGulir, true);
  window.addEventListener('resize', ikutGulir);
  const cariOpsi = (val) => options.find((o) => String(o.value) === String(val));
  const labelFor = (val) => {
    const o = cariOpsi(val);
    return o ? teksKotak(o, allowCreate) : allowCreate ? val : '';
  };

  const draw = (filtered) => {
    const typed = input.value.trim();
    const exact = options.some((o) => String(o.label).toLowerCase() === typed.toLowerCase());
    const createItem =
      allowCreate && typed && !exact
        ? `<li data-val="${escapeAttr(typed)}" class="ss-create">+ Tambah “${escapeHtml(typed)}”</li>`
        : '';
    list.innerHTML =
      createItem +
        filtered
          .slice(0, 60)
          .map(
            (o) =>
              `<li data-val="${escapeAttr(o.value)}">${escapeHtml(o.label)}${
                // Keterangannya di baris sendiri, warna redup: ia membantu yang
                // membacanya, dan tidak boleh bersaing dengan nama barangnya.
                String(o.hint ?? '').trim() ? `<span class="ss-hint">${escapeHtml(String(o.hint).trim())}</span>` : ''
              }</li>`
          )
          .join('') || (createItem || '<li class="ss-empty">Tidak ada hasil</li>');
    list.hidden = false;
    taruhDiBody();
  };

  input.addEventListener('focus', () => draw(options));
  input.addEventListener('input', () => {
    hidden.value = allowCreate ? input.value.trim() : '';
    // DICOCOKKAN KE `o.label`, BUKAN `teksOpsi(o)`.
    //
    // Lihat catatan di `teksOpsi`: keterangan satuan beli memuat angka, dan
    // mencocokkan angka itu akan membuat `100` memunculkan ratusan barang yang
    // tidak bernama 100. Kotak carinya berhenti menyaring tanpa satu pun error.
    draw(options.filter((o) => fuzzyMatch(input.value, o.label)));
  });
  list.addEventListener('mousedown', (e) => {
    const li = e.target.closest('li[data-val]');
    if (!li) return;
    hidden.value = li.dataset.val;
    input.value = labelFor(li.dataset.val) || li.dataset.val;
    sembunyikan();
    onChange?.(hidden.value);
  });
  input.addEventListener('blur', () => {
    setTimeout(() => {
      sembunyikan();
      if (allowCreate) {
        hidden.value = input.value.trim();
      } else {
        input.value = hidden.value ? labelFor(hidden.value) : '';
      }
    }, 150);
  });
}

/** Aktifkan semua .search-select di dalam container dengan satu set opsi yang sama. */
export function activateSearchSelects(container, options, onChange) {
  container.querySelectorAll('.search-select').forEach((w) => wireSearchSelect(w, options, onChange));
}

/**
 * Tipe yang dilayani `<input type="...">` bawaan browser.
 *
 * Sengaja daftar TERTUTUP. Lihat penjelasannya di ujung `fieldHtml()`.
 */
const TIPE_INPUT_BIASA = new Set([
  undefined,
  null,
  '',
  'text',
  'password',
  'email',
  'tel',
  'number',
  'color',
  'date',
  'time',
  'datetime-local',
  'search',
  'url',
  'file'
]);

function fieldHtml(f) {
  const id = `f-${f.name}`;
  const req = f.required ? 'required' : '';
  const help = f.help ? `<span class="field-help">${escapeHtml(f.help)}</span>` : '';

  if (f.type === 'photo') {
    return photoInputHtml({
      name: f.name,
      label: f.label,
      help: f.help,
      facing: f.facing ?? 'environment',
      currentUrl: f.currentUrl ?? ''
    });
  }

  if (f.type === 'select') {
    const opts = (f.options ?? [])
      .map((o) => `<option value="${escapeAttr(o.value)}"${String(o.value) === String(f.value ?? '') ? ' selected' : ''}>${escapeHtml(o.label)}</option>`)
      .join('');
    return `
      <div class="field">
        <label for="${id}">${escapeHtml(f.label)}</label>
        <select id="${id}" name="${escapeAttr(f.name)}" ${req}>${opts}</select>
        ${help}
      </div>`;
  }

  if (f.type === 'checkbox') {
    return `
      <div class="field field-check">
        <input type="checkbox" id="${id}" name="${escapeAttr(f.name)}" ${f.value ? 'checked' : ''} />
        <label for="${id}" style="margin:0">${escapeHtml(f.label)}</label>
        ${help}
      </div>`;
  }

  if (f.type === 'searchselect') {
    return `
      <div class="field">
        <label for="${id}">${escapeHtml(f.label)}</label>
        ${renderSearchSelect({ name: f.name, options: f.options ?? [], value: f.value, placeholder: f.placeholder, allowCreate: f.allowCreate })}
        ${help}
      </div>`;
  }

  if (f.type === 'textarea') {
    return `
      <div class="field">
        <label for="${id}">${escapeHtml(f.label)}</label>
        <textarea id="${id}" name="${escapeAttr(f.name)}" rows="${f.rows ?? 6}" ${req}
          placeholder="${escapeAttr(f.placeholder ?? '')}"
          style="width:100%;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:0.8rem">${escapeHtml(f.value ?? '')}</textarea>
        ${help}
      </div>`;
  }

  if (f.type === 'money') {
    return `
      <div class="field">
        <label for="${id}">${escapeHtml(f.label)}</label>
        <div class="money-wrap">
          <span class="money-prefix">Rp</span>
          <input type="text" inputmode="numeric" id="${id}" name="${escapeAttr(f.name)}"
            value="${escapeAttr(formatThousands(f.value ?? ''))}" ${f.required ? 'required' : ''}
            ${f.placeholder ? `placeholder="${escapeAttr(f.placeholder)}"` : ''} />
        </div>
        ${help}
      </div>`;
  }

  if (f.type === 'html') {
    // Tempat menanam komponen yang sudah ada (mis. item picker) DI DALAM form.
    //
    // Tanpa ini, layar yang butuh isian berulang harus menyalin dialognya
    // sendiri — dan salinan dialog selalu menyimpang dari yang asli, biasanya
    // pada hal yang paling jarang dilihat: tombol Back, penguncian lapis, dan
    // perilaku Escape.
    return `<div class="field" data-html-field="${escapeAttr(f.name)}">${
      f.label ? `<label>${escapeHtml(f.label)}</label>` : ''
    }${f.html ?? ''}${help}</div>`;
  }

  if (f.type === 'rupiah') {
    return `
      <div class="field">
        <label for="${id}">${escapeHtml(f.label)}</label>
        <div class="money-wrap">
          <span class="money-prefix">Rp</span>
          <input type="text" inputmode="decimal" id="${id}" name="${escapeAttr(f.name)}"
            value="${escapeAttr(formatRibuanDesimal(f.value ?? ''))}" ${f.required ? 'required' : ''}
            ${f.placeholder ? `placeholder="${escapeAttr(f.placeholder)}"` : ''} />
        </div>
        ${help}
      </div>`;
  }

  if (f.type === 'qty') {
    return `
      <div class="field">
        <label for="${id}">${escapeHtml(f.label)}</label>
        <input type="text" inputmode="numeric" id="${id}" name="${escapeAttr(f.name)}" class="qty-input"
          value="${escapeAttr(formatThousands(f.value ?? ''))}" ${f.required ? 'required' : ''}
          ${f.placeholder ? `placeholder="${escapeAttr(f.placeholder)}"` : ''} />
        ${help}
      </div>`;
  }

  // ============ TIPE YANG TIDAK DIKENAL HARUS BERTERIAK ============
  //
  // Sebelumnya apa pun yang tidak cocok dengan cabang di atas jatuh ke sini dan
  // menjadi `<input type="html">` — yang oleh browser diperlakukan sebagai
  // `type="text"`. Hasilnya kotak teks yang tampak sempurna wajar.
  //
  // Itu bukan kemungkinan teoretis. Ia BENAR-BENAR TERJADI: HP yang masih
  // memegang `ui.js` versi lama di cache HTTP (berkasnya tidak punya penanda
  // versi) bertemu `nota-staff.js` versi baru yang meminta `type: 'html'`.
  // Layar edit nota menampilkan kotak kosong berlabel "Barang" — tanpa daftar
  // barang, tanpa tombol tambah, tanpa satu pun error. Di desktop, yang
  // cache-nya sudah segar, layarnya benar. Dua perangkat, dua perilaku, dan
  // tidak ada apa pun yang menunjuk sebabnya.
  //
  // Sekarang ia menolak menggambar dan mengatakan alasannya. Dialog yang rusak
  // dan terlihat rusak jauh lebih murah daripada dialog yang rusak dan terlihat
  // baik-baik saja.
  if (!TIPE_INPUT_BIASA.has(f.type)) {
    console.error(
      `[formDialog] tipe field "${f.type}" tidak dikenal (field "${f.name}"). ` +
        'Kalau ini terjadi di HP tapi tidak di desktop, kemungkinan besar berkas js/core/ui.js ' +
        'masih versi lama di cache browser — muat ulang paksa.'
    );
    return `
      <div class="field" data-tipe-tak-dikenal="${escapeAttr(f.name)}">
        <label>${escapeHtml(f.label ?? f.name)}</label>
        <p class="error-text" style="margin:0;font-size:0.82rem">
          Bagian ini tidak bisa ditampilkan (tipe "${escapeHtml(String(f.type))}" tidak dikenal).
          Biasanya karena aplikasinya masih versi lama di HP ini — tutup lalu buka lagi aplikasinya,
          atau muat ulang halamannya.
        </p>
      </div>`;
  }

  const extra = [
    f.placeholder ? `placeholder="${escapeAttr(f.placeholder)}"` : '',
    f.min != null ? `min="${escapeAttr(f.min)}"` : '',
    // `max` hanya mengatur tombol naik/turun & keyboard angka di HP — ia TIDAK
    // menghalangi orang mengetik angka lebih besar, karena formDialog memakai
    // validasinya sendiri, bukan validasi bawaan browser. Pemanggil tetap wajib
    // membatasi nilainya sendiri.
    f.max != null ? `max="${escapeAttr(f.max)}"` : '',
    // `step` juga sempat DIDIAMKAN, sama seperti `list` dulu: pemanggil menulis
    // `step: 'any'`, tidak ada error, dan isian angka tetap menolak desimal di
    // keyboard HP. Untuk jumlah bahan (0,5 kg) itu berarti tidak bisa diisi
    // sama sekali. Catatan: untuk jumlah, `type: 'qty'` biasanya lebih tepat —
    // ia memakai pemisah ribuan dan membaca koma desimal Indonesia.
    f.step != null ? `step="${escapeAttr(f.step)}"` : '',
    f.minlength ? `minlength="${escapeAttr(f.minlength)}"` : '',
    f.accept ? `accept="${escapeAttr(f.accept)}"` : '',
    // `list` menyambungkan isian ke <datalist> yang sudah ada di halaman:
    // saran ketik tanpa mengunci pilihannya. Ditambahkan karena tanpa ini
    // atributnya DIDIAMKAN — pemanggil menulis `list: '...'`, tidak ada error,
    // dan sarannya tidak pernah muncul.
    f.list ? `list="${escapeAttr(f.list)}"` : ''
  ].join(' ');

  return `
    <div class="field">
      <label for="${id}">${escapeHtml(f.label)}</label>
      <input type="${escapeAttr(f.type ?? 'text')}" id="${id}" name="${escapeAttr(f.name)}"
        value="${f.type === 'file' ? '' : escapeAttr(f.value ?? '')}" ${req} ${extra} />
      ${help}
    </div>`;
}

/**
 * Escape teks sebelum masuk HTML. Diekspor supaya modul yang belum punya
 * helper sendiri tidak perlu menyalin ulang — nama outlet/BU yang mengandung
 * kutip atau < akan merusak markup kalau tidak di-escape.
 */
export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function escapeAttr(s) {
  return escapeHtml(s);
}
