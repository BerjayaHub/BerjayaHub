/**
 * Nama tampil (0211) — aturan murni.
 *
 * Satu-satunya cara fitur ini gagal adalah sapaan yang KOSONG: "Halo,  👋".
 * Tidak ada galat, tidak ada yang rusak — hanya bilah atas yang terlihat
 * setengah jadi, dan itu hal pertama yang dilihat setiap staff setiap hari.
 */
import { namaTampil, inisialNama } from '../js/core/nama-tampil.js';

let gagal = 0, n = 0;
const cek = (nama, dapat, harap) => { n++; if (dapat !== harap) { gagal++; console.error(`❌ ${nama}\n   dapat : ${JSON.stringify(dapat)}\n   harap : ${JSON.stringify(harap)}`); } };

console.log('§1 Panggilan menang kalau diisi');
cek('§1 panggilan dipakai', namaTampil({ full_name: 'Muhamad Rizki', nickname: 'Mamad' }), 'Mamad');
cek('§1 spasi di ujung dirapikan', namaTampil({ full_name: 'Muhamad Rizki', nickname: '  Mamad  ' }), 'Mamad');

console.log('§2 Kosong = kata pertama nama lengkap');
// Inilah yang membuat migrasi 0211 tidak mengubah apa pun bagi staff lama.
cek('§2 nickname null', namaTampil({ full_name: 'Muhamad Rizki Pratama', nickname: null }), 'Muhamad');
cek('§2 nickname string kosong', namaTampil({ full_name: 'Muhamad Rizki', nickname: '' }), 'Muhamad');
cek('§2 nickname hanya spasi', namaTampil({ full_name: 'Muhamad Rizki', nickname: '   ' }), 'Muhamad');
cek('§2 tanpa properti nickname sama sekali', namaTampil({ full_name: 'Budi Santoso' }), 'Budi');
cek('§2 nama satu kata', namaTampil({ full_name: 'Siti' }), 'Siti');

// Data staff diketik manusia di HP. `split(' ')` pada "Muhamad  Rizki"
// (dua spasi) mengembalikan elemen KOSONG — dan sapaannya jadi "Halo,  👋".
cek('§2 dua spasi di tengah tidak menghasilkan nama kosong', namaTampil({ full_name: 'Muhamad  Rizki' }), 'Muhamad');
cek('§2 spasi di depan nama lengkap', namaTampil({ full_name: '  Budi Santoso' }), 'Budi');

console.log('§3 Keduanya kosong');
// Modul ini TIDAK mengarang nama. Pemanggil yang butuh cadangan ("Halo")
// menyediakannya sendiri — supaya layar yang berbeda boleh memilih kata
// cadangan yang cocok untuknya.
cek('§3 keduanya kosong = string kosong', namaTampil({ full_name: '', nickname: '' }), '');
cek('§3 profil null tidak melempar', namaTampil(null), '');
cek('§3 undefined tidak melempar', namaTampil(undefined), '');

console.log('§4 Inisial avatar');
// Diambil dari nama LENGKAP: dua huruf dari nama lengkap lebih membedakan
// orang di daftar ("MS" vs "MR") daripada dua huruf pertama panggilan yang
// sering sama ("Mu" vs "Mu").
cek('§4 dua kata pertama nama lengkap', inisialNama({ full_name: 'Muhamad Soleh', nickname: 'Mamad' }), 'MS');
cek('§4 nama panjang hanya dua huruf', inisialNama({ full_name: 'Muhamad Rizki Pratama Putra' }), 'MR');
cek('§4 satu kata', inisialNama({ full_name: 'Siti' }), 'S');
cek('§4 dua spasi tidak menghasilkan inisial kosong', inisialNama({ full_name: 'Muhamad  Soleh' }), 'MS');
cek('§4 tanpa nama lengkap jatuh ke panggilan', inisialNama({ full_name: '', nickname: 'Mamad' }), 'M');
cek('§4 kosong total', inisialNama({}), '?');
cek('§4 null tidak melempar', inisialNama(null), '?');

console.log(gagal ? `\n❌ test-nama-tampil: ${gagal}/${n} GAGAL` : `\n✅ test-nama-tampil: ${n}/${n} lulus`);
process.exit(gagal ? 1 : 0);
