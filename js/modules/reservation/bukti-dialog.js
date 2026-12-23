/* DIALOG "LIHAT BUKTI TRANSFER" — satu pemanggil untuk dua layar.
 *
 * Dipakai Staff App (`reservation.page.js`) dan Admin Portal
 * (`reservation.admin.page.js`). Keduanya dulu menulis dialognya sendiri, dan
 * yang satu tertinggal: versi Staff App selalu memakai `<img>`, sehingga bukti
 * berbentuk PDF — yang memang diterima jalur tamu di website — muncul sebagai
 * kotak gambar rusak tanpa galat apa pun.
 *
 * Bentuk isinya diputuskan `bukti-transfer.js` (modul murni, bisa diuji);
 * berkas ini hanya mengurus dialog dan satu hal yang tidak bisa dikerjakan
 * modul murni: membuat ulang tautannya saat diketuk.
 */

import { infoDialog, toast } from '../../core/ui.js';
import { getDepositProofUrl } from './reservation.service.js';
import { bodyBuktiHtml } from './bukti-transfer.js';

/**
 * Buka dialog bukti transfer untuk satu reservasi.
 *
 * @param {{deposit_proof_path?: string, code?: string}} r baris reservasinya
 * @param {string} dpTeks nominal DP yang sudah diformat (boleh kosong)
 */
export async function tampilkanBukti(r, dpTeks = '') {
  const path = r?.deposit_proof_path;
  if (!path) return toast('Reservasi ini belum punya bukti transfer.', 'error');

  const url = await getDepositProofUrl(path).catch(() => null);
  /* Gagal membuat tautan berarti berkasnya hilang dari Storage, atau akun ini
     tidak punya scope ke outletnya. Dua-duanya perlu dikatakan — dialog kosong
     akan dibaca sebagai "tamunya tidak mengirim bukti", lalu admin menagih
     ulang bukti yang sebenarnya ada. */
  if (!url) return toast('Bukti transfer tidak bisa dibuka — berkasnya mungkin sudah terhapus.', 'error');

  await infoDialog({
    title: `Bukti transfer ${r.code ?? ''}`.trim(),
    bodyHtml: bodyBuktiHtml({ url, path, dpTeks }),
    onReady: (body) => {
      body.querySelector('[data-bukti-buka]')?.addEventListener('click', async (e) => {
        const tombol = e.currentTarget;
        tombol.disabled = true;
        try {
          /* TAUTAN BARU, bukan `url` di atas.

             Tautan bertanda tangan berumur 10 menit. Dialog ini sering
             dibiarkan terbuka sambil orangnya menelepon tamu atau membuka
             m-banking untuk mencocokkan nominal — dan tautan yang dibekukan
             sejak dialognya dibuka akan membuka layar hitam berisi JSON 403.

             Dibuat ulang di sini, umurnya selalu dihitung dari ketukannya. */
          const segar = await getDepositProofUrl(path).catch(() => null);
          if (!segar) return toast('Tautan buktinya tidak bisa diperbarui. Tutup dan coba lagi.', 'error');
          window.open(segar, '_blank', 'noopener');
        } finally {
          tombol.disabled = false;
        }
      });
    }
  });
}
