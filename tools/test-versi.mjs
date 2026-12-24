/**
 * Tanda versi aplikasi — aturan murni.
 *
 * Tanda ini punya dua cara gagal, dan keduanya berakhir sama: orang berhenti
 * memercayainya.
 *   - selalu menyala  -> "versi baru" muncul terus padahal sudah terbaru,
 *                        lalu diabaikan selamanya;
 *   - tidak pernah menyala -> orang menelepon admin menanyakan fitur yang
 *                        "tidak muncul", padahal cuma perlu muat ulang.
 */
import { VERSI, adaVersiBaru } from '../js/core/versi.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let gagal = 0, n = 0;
const cek = (nama, dapat, harap) => { n++; if (JSON.stringify(dapat) !== JSON.stringify(harap)) { gagal++; console.error(`❌ ${nama}\n   dapat : ${JSON.stringify(dapat)}\n   harap : ${JSON.stringify(harap)}`); } };
const benar = (nama, syarat, ket = '') => { n++; if (!syarat) { gagal++; console.error(`❌ ${nama}${ket ? ' — ' + ket : ''}`); } };

console.log('§1 Perbandingan versi');
cek('§1 sama = tidak ada yang baru', adaVersiBaru('2026.12.24-1', '2026.12.24-1'), false);
cek('§1 server lebih baru', adaVersiBaru('2026.12.24-1', '2026.12.25-1'), true);

// "Berbeda", bukan "lebih besar": deploy yang DIBATALKAN mengembalikan server
// ke versi lama, dan perangkat yang terlanjur memegang versi baru juga perlu
// dimuat ulang. Perbandingan "lebih besar" akan diam dalam keadaan itu.
cek('§1 server lebih lama juga dianggap perlu muat ulang', adaVersiBaru('2026.12.25-1', '2026.12.24-1'), true);

// Server tidak terjawab -> JANGAN menuduh. Tanda yang menyala saat sinyal mati
// membuat orang memuat ulang berkali-kali tanpa hasil.
cek('§1 server null tidak menuduh', adaVersiBaru('2026.12.24-1', null), false);
cek('§1 server kosong tidak menuduh', adaVersiBaru('2026.12.24-1', '   '), false);
cek('§1 lokal kosong tidak menuduh', adaVersiBaru('', '2026.12.25-1'), false);
cek('§1 spasi di ujung diabaikan', adaVersiBaru(' 2026.12.24-1 ', '2026.12.24-1'), false);

console.log('§2 versi.json harus sama dengan konstanta');
// Dua angka yang berbeda membuat SETIAP orang melihat "versi baru tersedia"
// selamanya — dan tanda yang selalu menyala sama saja dengan tanda yang tidak
// ada. Ini pemeriksaan terpenting di berkas ini.
const berkas = JSON.parse(fs.readFileSync(path.join(AKAR, 'versi.json'), 'utf8'));
cek('§2 versi.json === VERSI', berkas.versi, VERSI);
benar('§2 formatnya YYYY.MM.DD-n', /^\d{4}\.\d{2}\.\d{2}-\d+$/.test(VERSI), VERSI);

console.log(gagal ? `\n❌ test-versi: ${gagal}/${n} GAGAL` : `\n✅ test-versi: ${n}/${n} lulus`);
process.exit(gagal ? 1 : 0);
