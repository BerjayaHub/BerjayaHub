/**
 * AUDIT: backtick di dalam komentar HTML yang berada di dalam template literal.
 *
 * ============ KENAPA INI PUNYA AUDITNYA SENDIRI ============
 *
 * Kesalahan ini sudah TIGA KALI terjadi dalam satu rangkaian pekerjaan, selalu
 * dengan cara yang sama: menulis komentar penjelas di dalam `innerHTML = \`…\``
 * dan mengutip nama kelas atau properti CSS dengan backtick.
 *
 *     container.innerHTML = `
 *       <!-- panelnya memakai `position: sticky` supaya … -->
 *
 * Backtick itu MENUTUP template literalnya di situ juga. Sisa HTML-nya dibaca
 * sebagai kode JavaScript, dan seluruh aplikasi gagal dimuat dengan pesan yang
 * menunjuk kata acak:
 *
 *     Uncaught SyntaxError: Unexpected identifier 'position'
 *     Invalid left-hand side expression in postfix operation
 *
 * `audit-syntax.cjs` memang menangkapnya — tapi ia perlu `--experimental-vm-modules`
 * dan karena itu TIDAK ikut saat seluruh `audit-*.cjs` dijalankan sekaligus.
 * Dua kali kesalahan ini lolos sampai ke push justru karena itu.
 *
 * Audit ini murah, ikut di sapuan biasa, dan menyebut berkas + barisnya.
 */
const fs = require('fs');
const path = require('path');

const AKAR = path.dirname(__dirname);
let gagal = 0;
const salah = (pesan) => {
  gagal++;
  console.error(`❌ ${pesan}`);
};

const berkas = [];
(function telusuri(dir) {
  for (const nama of fs.readdirSync(dir)) {
    const p = path.join(dir, nama);
    if (fs.statSync(p).isDirectory()) telusuri(p);
    else if (nama.endsWith('.js')) berkas.push(path.relative(AKAR, p).split(path.sep).join('/'));
  }
})(path.join(AKAR, 'js'));

let diperiksa = 0;

for (const rel of berkas) {
  const isi = fs.readFileSync(path.join(AKAR, rel), 'utf8');

  // Komentar HTML mana pun di berkas JS pada dasarnya hanya bisa hidup di
  // dalam string — dan di berkas ini string itu selalu template literal.
  // Jadi tidak perlu melacak batas literalnya: cukup periksa isi tiap
  // komentar HTML. Yang di dalam komentar JS (`// <!-- … -->`) dilewati,
  // karena di sana backtick memang tidak berbahaya.
  for (const m of isi.matchAll(/<!--[\s\S]*?-->/g)) {
    const awalBaris = isi.lastIndexOf('\n', m.index) + 1;
    const indentasi = isi.slice(awalBaris, m.index);
    if (/^\s*(\/\/|\*)/.test(indentasi)) continue; // komentar JS, bukan HTML di dalam literal

    diperiksa++;
    if (!m[0].includes('`')) continue;
    const baris = isi.slice(0, m.index).split('\n').length;
    const kutipan = m[0].replace(/\s+/g, ' ').slice(0, 90);
    salah(
      `${rel}:${baris}: komentar HTML memuat backtick. Kalau komentar ini ada di dalam template literal — dan di ` +
        `berkas JS hampir selalu begitu — backtick itu MENUTUP literalnya, dan seluruh aplikasi gagal dimuat. ` +
        `Pakai tanda kutip biasa. Kutipan: "${kutipan}…"`
    );
  }
}

if (gagal) {
  console.error(`\n${gagal} masalah ditemukan.`);
  process.exit(1);
}
console.log(`✅ audit-komentar-backtick: ${diperiksa} komentar HTML di ${berkas.length} berkas, tidak ada backtick liar.`);
