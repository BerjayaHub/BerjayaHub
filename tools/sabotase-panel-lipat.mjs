/**
 * SABOTASE panel lipat "menu belum punya harga" — memeriksa auditnya MENGGIGIT.
 *
 * Bahaya di sini satu arah: melipat KEBANYAKAN. Peringatan yang ikut masuk ke
 * balik lipatan tidak hilang dari kode, tidak menghasilkan galat, dan terlihat
 * rapi — sampai ada staff yang tidak bisa menyimpan penjualan malam itu.
 *
 * Jalankan: node tools/sabotase-panel-lipat.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);

const ADM = 'js/modules/menu/harga-outlet.admin.js';
const CSS = 'css/styles.css';

const asli = new Map();
for (const rel of [ADM, CSS]) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

const PENANDA = path.join(AKAR, 'tools/.sabotase-aktif');
const tandai = (rel) => fs.writeFileSync(PENANDA, `${path.basename(process.argv[1])} merusak ${rel}\n`);
const lepasTanda = () => {
  try {
    fs.unlinkSync(PENANDA);
  } catch {
    /* belum pernah ada — tidak apa-apa */
  }
};

const pulih = () => {
  if (process.env.SABOTASE_PERIKSA_POLA) return lepasTanda();
  for (const [rel, isi] of asli) fs.writeFileSync(P(rel), isi);
  lepasTanda();
};
process.on('exit', pulih);
process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(143));

const jalan = (cmd) => {
  try {
    execFileSync('node', [cmd], { cwd: AKAR, stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
};

let gagal = 0;
const sabotase = (nama, rel, dari, ke, pemeriksa) => {
  if (!fs.existsSync(P(pemeriksa))) {
    gagal++;
    console.error(`❌ PEMERIKSANYA TIDAK ADA: ${pemeriksa} — "tertangkap" di sini tidak berarti apa-apa.`);
    return;
  }
  const isi = asli.get(rel);
  if (typeof dari === 'string') {
    const n = isi.split(dari).length - 1;
    if (n > 1) {
      gagal++;
      console.error(`❌ POLANYA MUNCUL >1 KALI: ${nama} di ${rel} — sabotasenya cuma mengenai yang pertama.`);
      return;
    }
  }
  const rusak = isi.replace(dari, ke);
  if (rusak === isi) {
    gagal++;
    console.error(`❌ SABOTASE TIDAK TERPASANG: ${nama} — polanya tidak ketemu di ${rel}.`);
    return;
  }
  if (process.env.SABOTASE_PERIKSA_POLA) {
    console.log(`   ✔ pola terpasang: ${nama}`);
    return;
  }
  tandai(rel);
  fs.writeFileSync(P(rel), rusak);
  const hijau = jalan(pemeriksa);
  pulih();
  if (hijau) {
    gagal++;
    console.error(`❌ LOLOS: ${nama}\n   ${pemeriksa} tetap hijau padahal ${rel} sudah dirusak.`);
  } else {
    console.log(`   ✔ tertangkap: ${nama}`);
  }
};

const AUDIT = 'tools/audit-panel-lipat.cjs';

console.log('\n== YANG DILIPAT CUMA DAFTARNYA ==');

sabotase(
  'seluruh panel ikut terlipat — peringatan "penjualan akan ditolak" hilang dari pandangan',
  ADM,
  '      <strong>${tampil.length} menu belum punya harga di outletnya.</strong>\n      <p style="margin:6px 0">\n        Penjualan menu ini akan <strong>ditolak seluruhnya</strong>',
  '      <details class="lipat-daftar"><summary>Peringatan</summary>\n      <strong>${tampil.length} menu belum punya harga di outletnya.</strong>\n      <p style="margin:6px 0">\n        Penjualan menu ini akan <strong>ditolak seluruhnya</strong>',
  AUDIT
);

sabotase(
  'lipatannya dibuang — 23 baris kembali mendorong tabel harga keluar layar',
  ADM,
  '      <details class="lipat-daftar" id="hg-kurang-lipat"${state.daftarKurangTerbuka ? \' open\' : \'\'}>\n        <summary>Lihat daftarnya (${tampil.length} menu)</summary>',
  '      <div>',
  AUDIT
);

sabotase(
  'ringkasannya berhenti menyebut jumlahnya — tidak ada alasan untuk membukanya',
  ADM,
  '        <summary>Lihat daftarnya (${tampil.length} menu)</summary>',
  '        <summary>Lihat daftarnya</summary>',
  AUDIT
);

console.log('\n== KEADAAN LIPATANNYA DIINGAT ==');

sabotase(
  'keadaannya tidak lagi disimpan — lipatan menutup sendiri tiap ketikan di kotak cari',
  ADM,
  // Dipatok pada SATU kuncinya saja, bukan seluruh baris `state`.
  // Baris itu bertambah isi setiap kali layar harga dapat saringan baru
  // (`channelId` & `kanal` sejak 0204), dan sabotase yang menyalin barisnya
  // utuh akan lepas sendiri tanpa ada yang rusak.
  '  const state = { outletId: \'\', cari: \'\', bolehUbah, daftarKurangTerbuka: false,',
  "  const state = { outletId: '', cari: '', bolehUbah,",
  AUDIT
);

sabotase(
  'perubahan buka/tutup tidak direkam',
  ADM,
  '    state.daftarKurangTerbuka = e.target.open;',
  '    void e;',
  AUDIT
);

sabotase(
  'keadaan yang direkam tidak dipakai saat digambar ulang',
  ADM,
  "${state.daftarKurangTerbuka ? ' open' : ''}>",
  '>',
  AUDIT
);

console.log('\n== GAYANYA ==');

sabotase(
  'gaya lipatannya hilang — tampil sebagai teks kecil tanpa tanda bisa diklik',
  CSS,
  '.lipat-daftar > summary {',
  '.lipat-daftar-mati > summary {',
  AUDIT
);

sabotase(
  'panahnya tidak berubah arah saat terbuka',
  CSS,
  '.lipat-daftar[open] > summary::before { transform: rotate(90deg); }',
  '/* panah tidak berubah */',
  AUDIT
);

console.log('');
if (gagal === 0) console.log('Semua sabotase panel lipat tertangkap. Auditnya menggigit. ✅');
else console.error(`${gagal} sabotase LOLOS / tidak terpasang.`);
process.exit(gagal === 0 ? 0 : 1);
