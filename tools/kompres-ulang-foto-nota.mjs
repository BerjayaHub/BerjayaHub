/**
 * KOMPRES ULANG FOTO NOTA YANG SUDAH TERLANJUR BESAR.
 *
 * ============ KENAPA ADA BERKAS INI ============
 *
 * `nota.service.js` adalah satu-satunya jalur unggah yang lupa memanggil
 * `compressImage`, dan akibatnya terbaca telanjang di kuota Storage:
 *
 *     receipt-photos      801 MB /  297 berkas  -> 2,7 MB per foto
 *     checklist-photos    124 MB / 2541 berkas  ->  49 KB per foto
 *
 * Jalurnya sudah diperbaiki, tapi perbaikan itu hanya berlaku untuk foto
 * BARU. 297 foto yang sudah ada tetap memakan tiga perempat kuota.
 *
 * Script ini mengecilkan yang sudah ada DI TEMPATNYA: path-nya tidak berubah,
 * jadi `goods_receipts.photo_path` tidak perlu disentuh sama sekali dan tidak
 * ada satu pun nota yang kehilangan fotonya.
 *
 * ============ DIJALANKAN DI KOMPUTERMU, BUKAN DARI APLIKASI ============
 *
 * Ia perlu SERVICE ROLE KEY — kunci yang menembus seluruh RLS. Kunci itu tidak
 * boleh ada di PWA, tidak boleh masuk repo, dan tidak boleh ditempel di chat.
 * Script ini membacanya dari environment variable dan tidak pernah
 * mencetaknya.
 *
 * ============ CARA PAKAI ============
 *
 *   npm install sharp
 *
 *   # Windows PowerShell
 *   $env:SUPABASE_URL="https://xxxx.supabase.co"
 *   $env:SUPABASE_SERVICE_KEY="<service_role key dari Dashboard > API>"
 *
 *   node tools/kompres-ulang-foto-nota.mjs              # PRATINJAU, tidak menulis apa pun
 *   node tools/kompres-ulang-foto-nota.mjs --jalankan   # benar-benar mengecilkan
 *
 * Pilihan lain:
 *   --bucket=receipt-photos   bucket lain (mis. checklist-photos)
 *   --min-kb=300              lewati berkas yang sudah lebih kecil dari ini
 *   --px=1280                 sisi terpanjang hasil kompresi
 *   --mutu=78                 kualitas JPEG 1-100
 *   --cadangan=./cadangan-foto-nota   folder salinan berkas ASLI
 *   --tanpa-cadangan          lanjut tanpa menyimpan salinan (tidak disarankan)
 *   --batas=50                berhenti sesudah N berkas (untuk mencoba dulu)
 *   --pulihkan                KEMBALIKAN dari folder cadangan ke Storage
 *
 * Memulihkan (kalau ada foto yang ternyata tidak terbaca):
 *
 *   node tools/kompres-ulang-foto-nota.mjs --pulihkan             # pratinjau
 *   node tools/kompres-ulang-foto-nota.mjs --pulihkan --jalankan  # kembalikan
 *
 * ============ YANG DIJAGA ============
 *
 *   1. PRATINJAU DULU. Tanpa `--jalankan` tidak ada satu byte pun ditulis.
 *   2. SALINAN ASLI disimpan ke disk SEBELUM yang di server ditimpa. Kalau
 *      hasilnya ternyata tidak terbaca, aslinya masih ada di komputermu.
 *   3. HASILNYA DIPERIKSA sebelum diunggah — buffer yang tidak bisa dibaca
 *      ulang sebagai gambar TIDAK pernah menimpa apa pun.
 *   4. TIDAK PERNAH MENGHAPUS. Satu-satunya operasi tulis adalah menimpa
 *      berkas dengan versi yang lebih kecil, di path yang sama.
 *   5. Yang hasilnya tidak lebih kecil DILEWATI. Menimpa dengan versi yang
 *      lebih besar adalah kerugian murni.
 *   6. BISA DIULANG. Berkas yang sudah kecil dilewati, jadi menjalankannya
 *      dua kali tidak menurunkan mutu dua kali.
 */
import fs from 'node:fs';
import path from 'node:path';

// ---------------------------------------------------------------
// Argumen
// ---------------------------------------------------------------
const arg = (nama, bawaan = null) => {
  const p = process.argv.find((a) => a.startsWith(`--${nama}=`));
  return p ? p.slice(nama.length + 3) : bawaan;
};
const ada = (nama) => process.argv.includes(`--${nama}`);

const JALANKAN = ada('jalankan');
const PULIHKAN = ada('pulihkan');
const BUCKET = arg('bucket', 'receipt-photos');
const MIN_BYTE = Number(arg('min-kb', '300')) * 1024;
const MAX_PX = Number(arg('px', '1280'));
const MUTU = Number(arg('mutu', '78'));
const BATAS = Number(arg('batas', '0')) || Infinity;
const TANPA_CADANGAN = ada('tanpa-cadangan');
const DIR_CADANGAN = arg('cadangan', path.join(process.cwd(), 'cadangan-foto-nota'));

const URL_SUPABASE = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
const KUNCI = process.env.SUPABASE_SERVICE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
const mb = (n) => `${(n / 1048576).toFixed(2)} MB`;

function berhenti(pesan) {
  console.error(`\n❌ ${pesan}\n`);
  process.exit(1);
}

if (!URL_SUPABASE || !KUNCI) {
  berhenti(
    'SUPABASE_URL dan SUPABASE_SERVICE_KEY belum diisi.\n\n' +
      '   PowerShell:\n' +
      '     $env:SUPABASE_URL="https://xxxx.supabase.co"\n' +
      '     $env:SUPABASE_SERVICE_KEY="<service_role key>"\n\n' +
      '   Ambil service_role key di Supabase Dashboard > Project Settings > API.\n' +
      '   JANGAN menempelkannya ke chat, ke repo, atau ke berkas apa pun di proyek ini.'
  );
}
// ============ KUNCI PUBLIK TIDAK BISA DIPAKAI ============
//
// Kunci publik tunduk pada RLS: daftar berkasnya pulang separuh dan
// penimpaannya ditolak DIAM-DIAM — PostgREST & Storage memulangkan sukses
// dengan nol baris, bukan galat. Itu bentuk kegagalan yang paling mahal,
// karena ia terlihat persis seperti berhasil.
//
// DUA FORMAT KUNCI HIDUP BERDAMPINGAN, dan pemeriksaan ini harus mengenali
// keduanya:
//
//   lama : JWT tiga bagian, payload-nya memuat "role":"service_role"
//   baru : `sb_secret_...` (pasangan publiknya `sb_publishable_...`)
//
// Versi pertama berkas ini hanya mengenali yang lama, dan menolak kunci
// `sb_secret_` yang sebenarnya BENAR — penolakan yang menyuruh orangnya
// mencari kunci yang sudah ia pegang.
function periksaKunci(k) {
  if (k.startsWith('sb_secret_')) return { ok: true };
  if (k.startsWith('sb_publishable_')) {
    return { ok: false, sebab: 'Itu kunci PUBLISHABLE (pengganti anon) — hanya untuk browser, dan tunduk pada RLS.' };
  }
  // Format lama: JWT. Payload-nya dibaca apa adanya; kalau tidak bisa dibaca,
  // jangan menebak — katakan saja bentuknya tidak dikenali.
  const bagian = k.split('.');
  if (bagian.length === 3) {
    let peran = '';
    try {
      peran = JSON.parse(Buffer.from(bagian[1], 'base64url').toString('utf8')).role ?? '';
    } catch {
      /* biarkan kosong */
    }
    if (peran === 'service_role') return { ok: true };
    if (peran === 'anon') return { ok: false, sebab: 'Itu kunci ANON — hanya untuk browser, dan tunduk pada RLS.' };
    return { ok: false, sebab: `Perannya terbaca "${peran || 'tidak diketahui'}", bukan service_role.` };
  }
  return { ok: false, sebab: 'Bentuk kuncinya tidak dikenali (bukan JWT, bukan sb_secret_).' };
}

const izinKunci = periksaKunci(KUNCI.trim());
if (!izinKunci.ok) {
  berhenti(
    `Kunci yang diberikan tidak bisa dipakai. ${izinKunci.sebab}\n\n` +
      '   Yang dibutuhkan kunci RAHASIA (server-side):\n' +
      '     - Project baru : Dashboard > Project Settings > API Keys > tab "Secret keys"\n' +
      '                      -> kunci berawalan  sb_secret_...\n' +
      '     - Project lama : Dashboard > Project Settings > API > "Project API keys"\n' +
      '                      -> baris  service_role  (ditandai "secret", perlu ditekan Reveal)\n\n' +
      '   JANGAN pakai yang berlabel anon / publishable / public.'
  );
}

let sharp;
try {
  ({ default: sharp } = await import('sharp'));
} catch {
  berhenti('Paket `sharp` belum terpasang. Jalankan dulu:  npm install sharp');
}

// ---------------------------------------------------------------
// Storage REST
//
// Sengaja TIDAK memakai @supabase/supabase-js: repo ini tidak punya
// package.json, dan menambah satu dependensi hanya untuk script sekali pakai
// berarti satu hal lagi yang harus dipelihara. Tiga endpoint ini cukup.
// ---------------------------------------------------------------
const kepala = { Authorization: `Bearer ${KUNCI}`, apikey: KUNCI };

async function daftarIsi(prefix = '') {
  const keluar = [];
  let offset = 0;
  for (;;) {
    const r = await fetch(`${URL_SUPABASE}/storage/v1/object/list/${BUCKET}`, {
      method: 'POST',
      headers: { ...kepala, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix, limit: 100, offset, sortBy: { column: 'name', order: 'asc' } })
    });
    if (!r.ok) berhenti(`Gagal membaca daftar berkas (${r.status}): ${(await r.text()).slice(0, 200)}`);
    const batch = await r.json();
    if (!batch.length) break;
    keluar.push(...batch);
    if (batch.length < 100) break;
    offset += batch.length;
  }
  return keluar;
}

/** Seluruh berkas di bucket, menelusuri folder (path kita: `<outletId>/<berkas>`). */
async function semuaBerkas(prefix = '', hasil = []) {
  for (const it of await daftarIsi(prefix)) {
    const penuh = prefix ? `${prefix}/${it.name}` : it.name;
    // Supabase menandai FOLDER dengan `id === null`.
    if (it.id === null) await semuaBerkas(penuh, hasil);
    else hasil.push({ path: penuh, size: Number(it.metadata?.size ?? 0), type: it.metadata?.mimetype ?? '' });
  }
  return hasil;
}

async function unduh(p) {
  const r = await fetch(`${URL_SUPABASE}/storage/v1/object/${BUCKET}/${encodeURI(p)}`, { headers: kepala });
  if (!r.ok) throw new Error(`unduh gagal (${r.status})`);
  return Buffer.from(await r.arrayBuffer());
}

async function timpa(p, buf, contentType) {
  const r = await fetch(`${URL_SUPABASE}/storage/v1/object/${BUCKET}/${encodeURI(p)}`, {
    method: 'PUT',
    headers: { ...kepala, 'Content-Type': contentType, 'x-upsert': 'true', 'cache-control': '3600' },
    body: buf
  });
  if (!r.ok) throw new Error(`unggah gagal (${r.status}): ${(await r.text()).slice(0, 160)}`);
}

// ---------------------------------------------------------------
// PULIHKAN — mengembalikan berkas ASLI dari folder cadangan
//
// Cadangan yang tidak bisa dikembalikan bukan cadangan; ia cuma folder berisi
// 800 MB yang menenangkan. Jalur ini yang membuatnya benar-benar berarti.
//
// Nama berkas cadangan menyimpan path aslinya dengan `/` diganti `__`, jadi
// pemetaan baliknya pasti: `<outletId>__<berkas>.jpg` -> `<outletId>/<berkas>.jpg`.
// Hanya `__` PERTAMA yang dikembalikan jadi `/` — nama berkas Supabase tidak
// pernah memuat garis miring, dan path kita selalu tepat satu tingkat.
// ---------------------------------------------------------------
if (PULIHKAN) {
  if (!fs.existsSync(DIR_CADANGAN)) berhenti(`Folder cadangan tidak ada: ${DIR_CADANGAN}`);
  const isi = fs.readdirSync(DIR_CADANGAN).filter((n) => n.includes('__'));
  if (!isi.length) berhenti(`Tidak ada berkas cadangan di ${DIR_CADANGAN}`);

  console.log(`\nBucket      : ${BUCKET}`);
  console.log(`Mode        : PULIHKAN ${JALANKAN ? '(menulis)' : '(PRATINJAU, tidak menulis apa pun)'}`);
  console.log(`Cadangan    : ${DIR_CADANGAN}`);
  console.log(`\n${isi.length} berkas cadangan ditemukan.\n`);

  let pulih = 0;
  let galat = 0;
  for (const nama of isi) {
    const i = nama.indexOf('__');
    const tujuan = `${nama.slice(0, i)}/${nama.slice(i + 2)}`;
    const buf = fs.readFileSync(path.join(DIR_CADANGAN, nama));
    try {
      if (JALANKAN) await timpa(tujuan, buf, 'image/jpeg');
      pulih += 1;
      console.log(`${JALANKAN ? '✓' : '·'} ${tujuan} — ${kb(buf.length)}${JALANKAN ? '' : '  [pratinjau]'}`);
    } catch (e) {
      galat += 1;
      console.error(`✗ ${tujuan} — GAGAL: ${e.message}`);
    }
  }
  console.log('\n─────────────────────────────────────────────');
  console.log(`Dipulihkan  : ${pulih}${JALANKAN ? '' : ' (pratinjau — belum ditulis)'}`);
  console.log(`Gagal       : ${galat}`);
  if (!JALANKAN) console.log('\nUlangi dengan  --pulihkan --jalankan  untuk benar-benar mengembalikannya.\n');
  else console.log('\nSelesai. Foto kembali ke ukuran aslinya.\n');
  process.exit(galat ? 1 : 0);
}

// ---------------------------------------------------------------
// Jalan
// ---------------------------------------------------------------
console.log(`\nBucket      : ${BUCKET}`);
console.log(`Mode        : ${JALANKAN ? 'JALANKAN (menulis)' : 'PRATINJAU (tidak menulis apa pun)'}`);
console.log(`Ukuran      : maksimal ${MAX_PX}px, mutu ${MUTU}`);
console.log(`Dilewati    : berkas di bawah ${kb(MIN_BYTE)}`);
if (JALANKAN && !TANPA_CADANGAN) console.log(`Cadangan    : ${DIR_CADANGAN}`);
if (JALANKAN && TANPA_CADANGAN) console.log('Cadangan    : TIDAK DISIMPAN (--tanpa-cadangan)');

const berkas = await semuaBerkas();
const sasaran = berkas.filter((b) => b.size >= MIN_BYTE).sort((a, b) => b.size - a.size);
const totalSemua = berkas.reduce((t, b) => t + b.size, 0);
const totalSasaran = sasaran.reduce((t, b) => t + b.size, 0);

console.log(`\n${berkas.length} berkas, ${mb(totalSemua)} total.`);
console.log(`${sasaran.length} di antaranya lebih besar dari ${kb(MIN_BYTE)} (${mb(totalSasaran)}).\n`);
if (!sasaran.length) {
  console.log('Tidak ada yang perlu dikecilkan. ✅\n');
  process.exit(0);
}

if (JALANKAN && !TANPA_CADANGAN) fs.mkdirSync(DIR_CADANGAN, { recursive: true });

let diproses = 0;
let diubah = 0;
let dilewati = 0;
let gagal = 0;
let byteSebelum = 0;
let byteSesudah = 0;
const baris = [];

for (const b of sasaran) {
  if (diproses >= BATAS) break;
  diproses += 1;
  const tanda = `[${diproses}/${Math.min(sasaran.length, BATAS)}]`;

  try {
    const asli = await unduh(b.path);
    const kecil = await sharp(asli, { failOn: 'none' })
      .rotate() // hormati orientasi EXIF sebelum EXIF-nya dibuang
      .resize({ width: MAX_PX, height: MAX_PX, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: MUTU, mozjpeg: true })
      .toBuffer();

    // HASILNYA DIPERIKSA SEBELUM MENIMPA APA PUN. Buffer yang tidak bisa
    // dibaca ulang sebagai gambar berarti kompresinya gagal diam-diam — dan
    // menimpanya akan menghancurkan satu-satunya salinan yang ada.
    const meta = await sharp(kecil).metadata();
    if (!meta.width || !meta.height) throw new Error('hasil kompresi tidak terbaca sebagai gambar');

    byteSebelum += asli.length;

    if (kecil.length >= asli.length) {
      byteSesudah += asli.length;
      dilewati += 1;
      console.log(`${tanda} ${b.path} — ${kb(asli.length)} → hasilnya tidak lebih kecil, dilewati`);
      baris.push([b.path, asli.length, asli.length, 'dilewati']);
      continue;
    }

    byteSesudah += kecil.length;
    const hemat = Math.round((1 - kecil.length / asli.length) * 100);
    console.log(`${tanda} ${b.path} — ${kb(asli.length)} → ${kb(kecil.length)} (−${hemat}%)${JALANKAN ? '' : '  [pratinjau]'}`);
    baris.push([b.path, asli.length, kecil.length, JALANKAN ? 'diubah' : 'pratinjau']);

    if (!JALANKAN) continue;

    if (!TANPA_CADANGAN) {
      const tujuan = path.join(DIR_CADANGAN, b.path.replace(/[\\/]/g, '__'));
      fs.writeFileSync(tujuan, asli);
    }
    // Path & nama berkasnya TIDAK berubah, jadi `goods_receipts.photo_path`
    // tetap benar. Content-Type disetel image/jpeg walau ekstensinya .png:
    // peramban membaca header, bukan ekstensi — dan mengubah nama berkasnya
    // berarti harus menyentuh database, yang tidak perlu.
    await timpa(b.path, kecil, 'image/jpeg');
    diubah += 1;
  } catch (e) {
    gagal += 1;
    console.error(`${tanda} ${b.path} — GAGAL: ${e.message}`);
    baris.push([b.path, b.size, b.size, `gagal: ${e.message}`]);
  }
}

// ---------------------------------------------------------------
// Ringkasan & catatan
// ---------------------------------------------------------------
const cap = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const csv = path.join(process.cwd(), `kompres-${BUCKET}-${cap}.csv`);
fs.writeFileSync(
  csv,
  'path,byte_sebelum,byte_sesudah,keterangan\n' +
    baris.map((r) => `"${r[0]}",${r[1]},${r[2]},"${String(r[3]).replace(/"/g, "'")}"`).join('\n') +
    '\n'
);

console.log('\n─────────────────────────────────────────────');
console.log(`Diproses     : ${diproses}`);
console.log(`Dikecilkan   : ${diubah}${JALANKAN ? '' : ' (pratinjau — belum ditulis)'}`);
console.log(`Dilewati     : ${dilewati}`);
console.log(`Gagal        : ${gagal}`);
console.log(`Ukuran       : ${mb(byteSebelum)} → ${mb(byteSesudah)}`);
if (byteSebelum > 0) {
  console.log(`Hemat        : ${mb(byteSebelum - byteSesudah)} (${Math.round((1 - byteSesudah / byteSebelum) * 100)}%)`);
}
console.log(`Catatan      : ${csv}`);

if (!JALANKAN) {
  console.log('\nIni PRATINJAU — tidak ada satu byte pun yang ditulis.');
  console.log('Kalau angkanya sudah masuk akal, ulangi dengan  --jalankan\n');
} else {
  // Supabase menghitung kuota Storage dalam GB-Jam, yaitu RATA-RATA sepanjang
  // siklus — bukan ukuran saat ini. Mengecilkan hari ini menurunkan rata-rata
  // secara bertahap; angka di dashboard tidak langsung turun, dan pembatasan
  // (kalau sudah berlaku) baru lepas saat kuotanya terisi ulang di siklus
  // berikutnya. Disebutkan di sini supaya tidak terbaca sebagai "scriptnya
  // tidak bekerja".
  console.log('\nSelesai. Catatan: kuota Storage Supabase dihitung GB-Jam (rata-rata sepanjang siklus),');
  console.log('jadi angka di dashboard turun BERTAHAP, bukan seketika.\n');
}
