/**
 * "CARA KERJA …" — penjelasan latar belakang yang dilipat.
 *
 * Yang diuji di sini kecil, dan satu di antaranya penting: judulnya DI-ESCAPE,
 * isinya TIDAK. Keduanya memang harus diperlakukan berbeda — isi penjelasan
 * memuat <strong> dan <br />, judulnya datang dari pemanggil. Menyamakan
 * keduanya berarti salah satunya pasti salah, dan yang salah tidak akan
 * terlihat: judul yang ter-escape cuma tampil aneh, isi yang ter-escape cuma
 * memperlihatkan tag mentah.
 *
 * Jalankan: node tools/test-cara-kerja.mjs
 */
const { caraKerjaHtml, terlaluPanjang, BATAS_PARAGRAF } = await import('../js/core/cara-kerja.js');

let gagal = 0;
const benar = (nama, syarat, ket = '') => {
  if (!syarat) {
    gagal++;
    console.error(`❌ ${nama}${ket ? ' — ' + ket : ''}`);
  }
};
const cek = (nama, dapat, harap) => {
  if (dapat !== harap) {
    gagal++;
    console.error(`❌ ${nama}\n   dapat : ${dapat}\n   harap : ${harap}`);
  }
};

const h = caraKerjaHtml('Cara kerja order ke CK', '<p class="report-note">Satu <strong>draft</strong> saja.</p>');

benar('dibungkus <details> dengan kelas penanda', h.startsWith('<details class="cara-kerja">'), h.slice(0, 60));
benar('judulnya di <summary>', h.includes('<summary>Cara kerja order ke CK</summary>'), h);
benar('isinya dipertahankan apa adanya', h.includes('<strong>draft</strong>'), h);
benar('isinya punya pembungkus sendiri', h.includes('<div class="cara-kerja-isi">'), h);

// TERTUTUP saat digambar. `open` di sini akan membatalkan seluruh gunanya:
// paragrafnya kembali menumpuk di layar, cuma dengan judul di atasnya.
benar('tertutup saat pertama digambar', !/<details[^>]*\bopen\b/.test(h), h);

// Judul di-escape, isi tidak.
const nakal = caraKerjaHtml('<img src=x onerror=alert(1)>', '<p>aman</p>');
benar('judul di-escape', nakal.includes('&lt;img') && !nakal.includes('<img'), nakal);
benar('isi tidak ikut di-escape', nakal.includes('<p>aman</p>'), nakal);

// Ambangnya satu, dipakai layar DAN auditnya.
cek('batas bawaan', BATAS_PARAGRAF, 240);
benar('paragraf pendek lolos', !terlaluPanjang('x'.repeat(BATAS_PARAGRAF)));
benar('paragraf kepanjangan tertangkap', terlaluPanjang('x'.repeat(BATAS_PARAGRAF + 1)));
benar('spasi di ujung tidak dihitung', !terlaluPanjang('  ' + 'x'.repeat(BATAS_PARAGRAF) + '   '));
benar('null tidak melempar', !terlaluPanjang(null));
benar('batas bisa ditimpa', terlaluPanjang('xxxxx', 4));

if (gagal) {
  console.error(`\n${gagal} uji gagal.`);
  process.exit(1);
}
console.log('✅ test-cara-kerja: semua uji lulus.');
