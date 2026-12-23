/**
 * Bukti transfer reservasi — modul murni.
 *
 * Dua aturan kecil dengan taruhan yang tidak kecil:
 *
 *   - baris "DP SUDAH DITERIMA" di pesan WhatsApp adalah pengakuan menerima
 *     uang. Sekali terkirim ke WhatsApp tamu, ia tidak bisa ditarik kembali;
 *   - bukti berbentuk PDF yang dipaksa masuk <img> tidak melempar galat apa
 *     pun — ia hanya jadi kotak gambar rusak, dan admin menagih ulang bukti
 *     yang sebenarnya sudah ada dan sah.
 */
import { jenisBukti, bodyBuktiHtml, barisDpDiterima } from '../js/modules/reservation/bukti-transfer.js';

let gagal = 0,
  n = 0;
const cek = (nama, dapat, harap) => {
  n++;
  if (JSON.stringify(dapat) !== JSON.stringify(harap)) {
    gagal++;
    console.error(`❌ ${nama}\n   dapat : ${JSON.stringify(dapat)}\n   harap : ${JSON.stringify(harap)}`);
  }
};
const benar = (nama, syarat, ket = '') => {
  n++;
  if (!syarat) {
    gagal++;
    console.error(`❌ ${nama}${ket ? ' — ' + ket : ''}`);
  }
};

const rp = (x) => 'Rp' + Number(x).toLocaleString('id-ID');

// ===============================================================
console.log('§1 Jenis berkas');
// ===============================================================
cek('§1 pdf dikenali', jenisBukti('outlet/RSV-001-123.pdf'), 'pdf');
cek('§1 PDF huruf besar', jenisBukti('outlet/BUKTI.PDF'), 'pdf');
cek('§1 jpg', jenisBukti('outlet/RSV-001-123.jpg'), 'gambar');
cek('§1 webp', jenisBukti('outlet/x.webp'), 'gambar');
// Path bertanda tangan membawa query string di belakangnya.
cek('§1 pdf dengan query', jenisBukti('outlet/x.pdf?token=abc'), 'pdf');
// "pdf" yang kebetulan ada di tengah nama BUKAN penanda jenis berkas.
cek('§1 kata pdf di tengah nama', jenisBukti('outlet/bukti-pdf-scan.jpg'), 'gambar');
cek('§1 path kosong tidak melempar', jenisBukti(null), 'gambar');

// ===============================================================
console.log('§2 Isi dialog');
// ===============================================================
const gbr = bodyBuktiHtml({ url: 'https://x/y.jpg', path: 'o/y.jpg', dpTeks: 'Rp500.000' });
benar('§2 gambar memakai <img>', /<img /.test(gbr));
// Tombol, BUKAN <a href>: tautan bertanda tangan yang dibekukan di href akan
// kedaluwarsa sambil dialognya terbuka, dan ketukannya membuka JSON 403.
benar('§2 gambar punya tombol buka ukuran penuh', /data-bukti-buka/.test(gbr));
benar('§2 tidak ada href bertanda tangan yang dibekukan', !/<a href=/.test(gbr), gbr.slice(0, 160));
benar('§2 nominal DP ikut', gbr.includes('Rp500.000'));

const pdf = bodyBuktiHtml({ url: 'https://x/y.pdf', path: 'o/y.pdf', dpTeks: 'Rp500.000' });
benar('§2 pdf TIDAK memakai <img>', !/<img /.test(pdf), 'PDF di dalam <img> jadi kotak rusak tanpa galat');
benar('§2 pdf menawarkan buka di tab baru', /Buka PDF/.test(pdf));
benar('§2 pdf memakai tombol, bukan href', /data-bukti-buka/.test(pdf) && !/<a href=/.test(pdf));
benar('§2 pdf menyebut jenis berkasnya', /PDF/.test(pdf));

// URL berbahaya tidak boleh keluar mentah ke atribut.
// URL hanya tersisa di `img.src` (diambil peramban saat itu juga), dan tetap
// wajib di-escape sebelum masuk atribut.
const jahat = bodyBuktiHtml({ url: 'https://x/y.jpg" onerror="alert(1)', path: 'o/y.jpg' });
benar('§2 url di img.src di-escape', !jahat.includes('onerror="alert(1)"'), jahat.slice(0, 160));

// Tanpa nominal, keterangannya tidak dipaksakan muncul kosong.
benar('§2 tanpa dpTeks tidak ada baris DP', !/DP\s*<\/p>/.test(bodyBuktiHtml({ url: 'u', path: 'o/y.jpg' })));

// ===============================================================
console.log('§3 Baris "DP sudah diterima" — syaratnya DUA');
// ===============================================================
cek(
  '§3 nominal + bukti: muncul',
  barisDpDiterima({ deposit_amount: 500000, deposit_proof_path: 'o/a.jpg' }, rp),
  '*DP SUDAH DITERIMA* ✅ Rp500.000',
);

// Inti modulnya. Angka yang diketik tanpa berkas pendukung bukan bukti bahwa
// uangnya masuk — dan pesannya tidak bisa ditarik kembali setelah terkirim.
cek('§3 nominal tanpa bukti: TIDAK muncul', barisDpDiterima({ deposit_amount: 500000 }, rp), '');
cek('§3 bukti tanpa nominal: TIDAK muncul', barisDpDiterima({ deposit_proof_path: 'o/a.jpg' }, rp), '');
cek('§3 keduanya kosong', barisDpDiterima({}, rp), '');
cek('§3 argumen kosong tidak melempar', barisDpDiterima(undefined, rp), '');

// DP nol atau negatif bukan DP.
cek('§3 nol tidak dianggap DP', barisDpDiterima({ deposit_amount: 0, deposit_proof_path: 'o/a.jpg' }, rp), '');
cek('§3 negatif tidak dianggap DP', barisDpDiterima({ deposit_amount: -5, deposit_proof_path: 'o/a.jpg' }, rp), '');
// Nilai rusak tidak boleh lolos jadi "DP SUDAH DITERIMA ✅ RpNaN".
cek('§3 bukan angka tidak lolos', barisDpDiterima({ deposit_amount: 'lima ratus', deposit_proof_path: 'o/a.jpg' }, rp), '');

// Nominal dari string angka (PostgREST mengembalikan numeric sebagai string).
cek(
  '§3 numeric berbentuk string tetap diterima',
  barisDpDiterima({ deposit_amount: '750000', deposit_proof_path: 'o/a.jpg' }, rp),
  '*DP SUDAH DITERIMA* ✅ Rp750.000',
);

// Tanpa pemformat, tetap menghasilkan sesuatu yang terbaca — bukan "undefined".
benar('§3 tanpa pemformat tidak menghasilkan undefined', !barisDpDiterima({ deposit_amount: 1000, deposit_proof_path: 'a' }).includes('undefined'));

console.log(gagal ? `\n❌ test-bukti-transfer: ${gagal}/${n} GAGAL` : `\n✅ test-bukti-transfer: ${n}/${n} lulus`);
process.exit(gagal ? 1 : 0);
