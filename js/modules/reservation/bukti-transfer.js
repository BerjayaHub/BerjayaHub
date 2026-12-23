/* BUKTI TRANSFER RESERVASI — aturan murni.
 *
 * Dua hal kecil yang dipakai bersama oleh Staff App dan Admin Portal, dan
 * karena itu ditaruh di satu tempat: kalimat "DP sudah diterima" di pesan
 * WhatsApp, dan cara menampilkan berkas buktinya.
 *
 * ============ KENAPA JENIS BERKASNYA PERLU DIPERIKSA ============
 *
 * Bukti transfer bisa berupa PDF, bukan hanya foto. Jalur tamu di website
 * (`attach-payment-proof`) menerima JPG, PNG, WEBP, dan **PDF** — dan memang
 * harus begitu, karena aplikasi m-banking tertentu hanya bisa membagikan bukti
 * sebagai PDF.
 *
 * Menampilkan PDF di dalam `<img>` tidak melempar galat apa pun. Yang muncul
 * hanya kotak gambar rusak, dan admin yang melihatnya akan menyimpulkan
 * bahwa tamunya mengunggah berkas rusak — lalu menagih ulang bukti yang
 * sebenarnya sudah ada dan sah.
 *
 * Modul murni: tanpa DOM, tanpa jaringan, supaya kedua aturan di bawah bisa
 * diuji sebagai fungsi biasa.
 */

/** 'pdf' atau 'gambar'. Tidak pernah melempar; path kosong dianggap gambar
 *  supaya pemanggil hanya perlu menangani dua kemungkinan. */
export function jenisBukti(path) {
  return /\.pdf(\?|#|$)/i.test(String(path ?? '')) ? 'pdf' : 'gambar';
}

function esc(s) {
  return String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}

/**
 * Isi dialog "lihat bukti transfer".
 *
 * `dpTeks` sudah diformat pemanggilnya (mis. "Rp500.000"), karena pemformatan
 * rupiah tinggal di `core/format.js` dan modul ini sengaja tidak bergantung
 * pada apa pun.
 */
export function bodyBuktiHtml({ url, path, dpTeks = '' }) {
  const ket = dpTeks
    ? `<p style="font-size:0.78rem;color:var(--color-text-muted);margin:8px 0 0">DP ${esc(dpTeks)}</p>`
    : '';

  /* TOMBOL, BUKAN `<a href>`.

     URL bukti adalah tautan bertanda tangan berumur 10 menit. Dibekukan di
     dalam `href`, ia menua selama dialognya terbuka — dan ketukan sepuluh
     menit kemudian membuka layar hitam berisi JSON 403. Gejalanya hanya
     menimpa sebagian orang, tergantung berapa lama dialognya dibiarkan,
     sehingga nyaris mustahil ditiru saat dilaporkan.

     Jadi tautannya dibuat ULANG saat diketuk; pemasangan penangannya ada di
     `bukti-dialog.js`. `audit-tautan-foto.cjs` yang menangkap versi pertama
     berkas ini — dengan alasan yang benar. */
  const tombol = (teks) =>
    `<button type="button" class="tombol-tautan" data-bukti-buka>${teks}</button>`;

  if (jenisBukti(path) === 'pdf') {
    // PDF tidak disematkan. `<iframe>` ke URL bertanda tangan sering diblokir,
    // dan hasilnya kotak putih kosong — sama membingungkannya dengan gambar
    // rusak.
    return `<p style="margin:0 0 10px">Bukti transfernya berupa berkas PDF.</p>${tombol('📄 Buka PDF di tab baru')}${ket}`;
  }

  /* `img.src` BOLEH memakai URL yang sudah ada, dan itu bukan pengecualian
     yang longgar: gambarnya diambil peramban saat itu juga, selagi tautannya
     masih berlaku. Yang bermasalah hanya tautan yang baru dipakai NANTI. */
  return (
    `<img src="${esc(url)}" alt="Bukti transfer" style="width:100%;border-radius:8px;display:block" />` +
    `<div style="margin-top:8px">${tombol('🔍 Buka ukuran penuh')}</div>` +
    ket
  );
}

/**
 * Baris "DP sudah diterima" untuk pesan konfirmasi WhatsApp.
 *
 * Mengembalikan string kosong kalau belum layak disebut — dan syaratnya DUA,
 * bukan satu:
 *
 *   1. nominalnya tercatat, DAN
 *   2. bukti transfernya terlampir.
 *
 * Nominal tanpa lampiran berarti ada yang mengetik angka tanpa berkas
 * pendukung. Mengirim "DP Anda sudah kami terima" atas dasar itu adalah
 * pengakuan penerimaan uang yang belum tentu benar — dan sekali terkirim ke
 * WhatsApp tamu, ia tidak bisa ditarik kembali.
 */
export function barisDpDiterima({ deposit_amount, deposit_proof_path } = {}, fmtRupiah) {
  const n = Number(deposit_amount);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (!deposit_proof_path) return '';
  const nominal = typeof fmtRupiah === 'function' ? fmtRupiah(n) : `Rp${n}`;
  return `*DP SUDAH DITERIMA* ✅ ${nominal}`;
}
