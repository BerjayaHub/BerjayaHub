/**
 * AUDIT: bukti transfer & pengakuan DP di reservasi.
 *
 * ============ DUA KEGAGALAN YANG TIDAK BERTERIAK ============
 *
 * 1. Baris "DP SUDAH DITERIMA ✅" di pesan WhatsApp adalah **pengakuan
 *    menerima uang**. Kalau syaratnya longgar, ia terkirim untuk reservasi
 *    yang nominalnya diketik tanpa bukti apa pun — dan pesan WhatsApp yang
 *    sudah terkirim ke tamu tidak bisa ditarik kembali.
 *
 * 2. Bukti berbentuk PDF yang dipaksa masuk `<img>` tidak melempar galat.
 *    Yang muncul hanya kotak gambar rusak, dan admin yang melihatnya menagih
 *    ulang bukti yang sebenarnya sudah ada dan sah. Jalur tamu di website
 *    (`attach-payment-proof`) memang menerima PDF, jadi ini bukan kasus
 *    pinggiran.
 *
 * Keduanya juga dijaga: bukti harus bisa dilihat TANPA membuka form koreksi.
 */
const fs = require('fs');
const path = require('path');
const { tanpaKomentar, periksaKewarasan } = require('./lib/tanpa-komentar.cjs');

const AKAR = path.dirname(__dirname);
let gagal = 0;
const salah = (pesan) => {
  gagal++;
  console.error(`❌ ${pesan}`);
};

const baca = (rel) => {
  const p = path.join(AKAR, rel);
  if (!fs.existsSync(p)) {
    salah(`${rel} tidak ada — audit ini kehilangan sasarannya.`);
    return null;
  }
  return fs.readFileSync(p, 'utf8');
};

const bersih = (isi, rel, penanda) => {
  const kode = tanpaKomentar(isi);
  const pesan = periksaKewarasan(isi, kode, penanda);
  if (pesan) salah(`${rel}: ${pesan}`);
  return kode;
};

// =====================================================================
// 1. Modul murni.
// =====================================================================
const relMurni = 'js/modules/reservation/bukti-transfer.js';
const isiMurni = baca(relMurni);
if (isiMurni) {
  const kode = bersih(isiMurni, relMurni, 'barisDpDiterima');

  for (const terlarang of ['document.', 'window.', 'supabase']) {
    if (kode.includes(terlarang)) {
      salah(`${relMurni}: menyentuh \`${terlarang}\` — modul ini harus tetap murni supaya aturannya bisa diuji.`);
    }
  }

  /* SYARATNYA DUA, dan keduanya diperiksa terpisah supaya pencabutan salah
     satunya tidak lolos. Nominal tanpa lampiran berarti ada yang mengetik
     angka tanpa berkas pendukung. */
  if (!/if \(!Number\.isFinite\(n\) \|\| n <= 0\) return '';/.test(kode)) {
    salah(
      `${relMurni}: syarat "nominal harus angka positif" hilang. DP nol, negatif, atau nilai rusak akan menghasilkan ` +
        'pengakuan menerima uang — termasuk "DP SUDAH DITERIMA ✅ RpNaN".'
    );
  }
  if (!/if \(!deposit_proof_path\) return '';/.test(kode)) {
    salah(
      `${relMurni}: syarat "bukti transfer harus terlampir" hilang. Nominal yang diketik tanpa berkas pendukung akan ` +
        'dikirim ke WhatsApp tamu sebagai pengakuan bahwa uangnya sudah masuk — dan itu tidak bisa ditarik kembali.'
    );
  }

  // PDF tidak boleh berakhir di <img>.
  const blokPdf = kode.match(/if \(jenisBukti\(path\) === 'pdf'\)[\s\S]*?\n  \}/);
  if (!blokPdf) {
    salah(`${relMurni}: cabang khusus PDF hilang — berkas PDF akan dirender sebagai gambar dan tampak rusak.`);
  } else if (/<img /.test(blokPdf[0])) {
    salah(`${relMurni}: cabang PDF memakai \`<img>\`. PDF di dalam <img> jadi kotak rusak tanpa galat apa pun.`);
  }

  // Deteksinya pada EKSTENSI, bukan "mengandung pdf": nama berkas
  // `bukti-pdf-scan.jpg` adalah gambar.
  if (!/\\\.pdf\(\\\?\|#\|\$\)/.test(kode)) {
    salah(
      `${relMurni}: deteksi PDF tidak lagi berpatokan pada ekstensi di akhir path. Nama berkas yang kebetulan memuat ` +
        'kata "pdf" akan disalahartikan.'
    );
  }

  // URL masuk ke atribut HTML, jadi wajib di-escape.
  if (!/esc\(url\)/.test(kode)) {
    salah(`${relMurni}: URL tidak di-escape sebelum masuk atribut HTML.`);
  }
}

// =====================================================================
// 2. Pesan WhatsApp.
// =====================================================================
const relSvc = 'js/modules/reservation/reservation.service.js';
const isiSvc = baca(relSvc);
if (isiSvc) {
  const kode = bersih(isiSvc, relSvc, 'buildConfirmMessage');

  if (!/barisDpDiterima\(r, formatRupiah\)/.test(kode)) {
    salah(`${relSvc}: pesan konfirmasi tidak lagi menyebut DP yang sudah diterima.`);
  }

  /* POSISINYA TEPAT SEBELUM imbauan datang tepat waktu — bukan di bawah
     syarat & ketentuan. Ini kabar yang menutup keraguan terbesar tamu setelah
     transfer, jadi ia harus terbaca sebelum dua puluh baris ketentuan, bukan
     sesudahnya. */
  if (!/barisDpDiterima\(r, formatRupiah\),\s*\n\s*'Mohon datang tepat waktu/.test(kode)) {
    salah(
      `${relSvc}: baris DP tidak lagi berada tepat sebelum "Mohon datang tepat waktu". Di bawah syarat & ketentuan, ` +
        'ia terdorong jauh ke bawah lipatan WhatsApp dan praktis tidak terbaca.'
    );
  }
}

// =====================================================================
// 3. Bukti bisa dilihat TANPA membuka form koreksi.
// =====================================================================
for (const rel of ['js/modules/reservation/reservation.admin.page.js', 'js/modules/reservation/reservation.page.js']) {
  const isi = baca(rel);
  if (!isi) continue;
  const kode = tanpaKomentar(isi);

  if (!/class="rv-bukti"/.test(kode)) {
    salah(
      `${rel}: tidak ada tombol lihat bukti transfer. Di Admin Portal, satu-satunya jalan melihatnya pernah berupa form ` +
        'Koreksi — memaksa orang masuk ke layar penyuntingan hanya untuk MELIHAT sesuatu menghasilkan perubahan yang ' +
        'tidak disengaja pada reservasi yang sudah benar.'
    );
  }
  if (!/querySelectorAll\('\.rv-bukti'\)/.test(kode)) {
    salah(`${rel}: tombol lihat bukti tidak dipasangi penangan klik — tombol mati.`);
  }

  /* SATU PEMANGGIL untuk kedua layar. Dua dialog yang ditulis terpisah sudah
     pernah menyimpang: versi Staff App tertinggal memakai `<img>` dan
     menampilkan bukti PDF sebagai kotak rusak, sementara versi Admin Portal
     belum ada sama sekali. */
  if (!/tampilkanBukti\(/.test(kode)) {
    salah(`${rel}: dialog bukti tidak dibuka lewat \`tampilkanBukti\` — layar yang menulis dialognya sendiri akan menyimpang.`);
  }
  if (/<img[^>]*src="\$\{url\}/.test(kode)) {
    salah(
      `${rel}: ada \`<img src="\${url}">\` yang ditulis langsung untuk bukti transfer. Jalur kedua di sebelah ` +
        '`tampilkanBukti` akan menampilkan bukti PDF sebagai kotak rusak.'
    );
  }
}

const relDialog = 'js/modules/reservation/bukti-dialog.js';
const isiDialog = baca(relDialog);
if (isiDialog) {
  const kode = bersih(isiDialog, relDialog, 'tampilkanBukti');

  /* TAUTANNYA DIBUAT ULANG SAAT DIKETUK.

     URL bertanda tangan berumur 10 menit. Dialog ini sering dibiarkan terbuka
     sambil orangnya menelepon tamu atau membuka m-banking untuk mencocokkan
     nominal — tautan yang dibekukan sejak dialognya dibuka akan membuka layar
     hitam berisi JSON 403. Gejalanya hanya menimpa sebagian orang, tergantung
     berapa lama dialognya dibiarkan, jadi nyaris mustahil ditiru.

     Versi pertama berkas bukti-transfer.js memakai `<a href>` dan ditangkap
     `audit-tautan-foto.cjs` — dengan alasan yang benar. */
  if (!/const segar = await getDepositProofUrl\(path\)/.test(kode)) {
    salah(
      `${relDialog}: tautan bukti tidak dibuat ulang saat tombolnya diketuk. Tautan bertanda tangan yang menua selama ` +
        'dialog terbuka akan membuka JSON 403 — dan hanya untuk sebagian orang.'
    );
  }
  if (!/if \(!url\) return toast\(/.test(kode)) {
    salah(
      `${relDialog}: kegagalan membuka bukti tidak diberitahukan. Dialog kosong akan dibaca sebagai "tamunya tidak ` +
        'mengirim bukti", lalu admin menagih ulang bukti yang sebenarnya ada.'
    );
  }
}

console.log(gagal ? `\n❌ audit-bukti-transfer: ${gagal} masalah` : '\n✅ audit-bukti-transfer: bersih');
process.exit(gagal ? 1 : 0);
