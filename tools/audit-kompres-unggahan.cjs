/**
 * AUDIT: setiap jalur yang mengunggah FOTO harus mengompresnya dulu.
 *
 * ============ SATU JALUR YANG TERLEWAT MENGHABISKAN KUOTANYA ============
 *
 * Angka nyata dari Supabase, saat kuota Free Plan (1 GB) terlampaui:
 *
 *     receipt-photos      801 MB /  297 berkas  -> 2,7 MB per foto
 *     checklist-photos    124 MB / 2541 berkas  ->  49 KB per foto
 *     attendance-selfies  107 MB / 4133 berkas  ->  26 KB per foto
 *
 * Dua ratus sembilan puluh tujuh foto nota memakan TIGA PEREMPAT kuota,
 * sementara enam ribu foto lain cuma seperempatnya. Sembilan modul memanggil
 * `compressImage`; `nota.service.js` terlewat sejak awal, dan tidak ada satu
 * pun yang memberitahu — tidak ada galat, tidak ada peringatan, cuma kuota
 * yang habis sembilan bulan kemudian.
 *
 * Itu bentuk kegagalan yang tidak bisa dilihat dengan membaca kode modul itu
 * sendiri: kodenya benar, lengkap, dan jalan. Yang salah adalah satu baris
 * yang TIDAK ADA. Hanya pemeriksaan menyeluruh seperti ini yang menangkapnya.
 */
const fs = require('fs');
const path = require('path');
const { tanpaKomentar } = require('./lib/tanpa-komentar.cjs');

const AKAR = path.dirname(__dirname);
let gagal = 0;
const salah = (pesan) => {
  gagal++;
  console.error(`❌ ${pesan}`);
};

/**
 * Bucket yang isinya FOTO DARI KAMERA — yang wajib dikompres.
 *
 * Didaftar per nama bucket, bukan per berkas: yang menentukan perlu-tidaknya
 * kompresi adalah apa yang masuk ke sana, bukan modul mana yang mengunggahnya.
 */
const BUCKET_FOTO = [
  'receipt-photos',
  'waste-photos',
  'checklist-photos',
  'attendance-selfies',
  'asset-photos',
  'cash-proofs',
  'staff-photos',
  'reservation-proofs',
  'leave-attachments'
];

/**
 * Yang SENGAJA tidak dikompres, beserta sebabnya.
 *
 * Daftar ini bukan kelonggaran — ia yang membuat pemeriksaan di atas tetap
 * bisa dipakai. Pengecualian tanpa sebab tertulis akan bertambah satu per
 * satu sampai auditnya tidak menjaga apa pun lagi.
 */
const DIKECUALIKAN = {
  'bu-logos':
    'Logo, bukan foto kamera: 5 berkas, 0,3 MB. `compressImage` mengecat latar PUTIH sebelum menggambar (WebP/JPEG tidak menyimpan transparansi), jadi logo ber-alpha akan muncul sebagai kotak putih di header gelap. Kerugiannya nyata, hematnya nol.',
  documents:
    'PDF dokumen untuk owner, bukan gambar. `compressImage` memang memulangkan berkasnya apa adanya untuk tipe non-gambar, tapi memanggilnya di sini cuma menyesatkan yang membacanya.',
  'owner-signature':
    'Tanda tangan dari canvas, sudah kecil dan sudah dibuat program — bukan foto kamera. Mengompres ulang hasil canvas hanya menambah artefak.'
};

const daftarFile = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) daftarFile(p, out);
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
};

const DIR = path.join(AKAR, 'js');
if (!fs.existsSync(DIR)) {
  salah('js/ tidak ada.');
} else {
  let diperiksa = 0;
  const bucketTerlihat = new Set();

  for (const file of daftarFile(DIR)) {
    const rel = path.relative(AKAR, file).split(path.sep).join('/');
    const kode = tanpaKomentar(fs.readFileSync(file, 'utf8'));
    if (!/\.upload\(/.test(kode)) continue;

    // Bucket yang disebut di berkas ini. `storage.from('x')` maupun
    // `const BUCKET = 'x'` sama-sama dihitung — keduanya dipakai di repo ini.
    const bucket = new Set();
    for (const m of kode.matchAll(/storage\.from\(\s*'([^']+)'/g)) bucket.add(m[1]);
    for (const m of kode.matchAll(/const BUCKET\s*=\s*'([^']+)'/g)) bucket.add(m[1]);
    for (const b of bucket) bucketTerlihat.add(b);

    const perluKompres = [...bucket].filter((b) => BUCKET_FOTO.includes(b));
    if (!perluKompres.length) continue;

    diperiksa++;
    if (!/compressImage\(/.test(kode)) {
      salah(
        `${rel}: mengunggah ke ${perluKompres.join(', ')} TANPA \`compressImage\`. Foto kamera 2–4 MB per berkas; ` +
          'tiga ratus foto saja sudah menghabiskan seluruh kuota Free Plan, dan tidak ada satu pun galat yang ' +
          'memberitahu sampai kuotanya habis.'
      );
      continue;
    }
    // ============ YANG DIUNGGAH HARUS HASILNYA, BUKAN BERKAS ASLINYA ============
    //
    // Memeriksa "ada `compressImage` di berkas ini" saja tidak cukup, dan
    // bentuk halusnya persis itu: fungsinya diimpor, dipanggil, hasilnya
    // dibuang, lalu berkas mentah tetap yang diunggah. Auditnya hijau, fotonya
    // tetap 2,7 MB. Mengganti nama variabelnya (`const sumber = file;`) sudah
    // cukup untuk mengelabui pemeriksaan yang cuma melihat namanya.
    //
    // Jadi nilainya DITELUSURI: variabel yang dikirim ke `.upload()` harus
    // bersumber dari `compressImage`, langsung atau lewat satu-dua singgahan
    // (`const kecil = await compressImage(...)` lalu `const sumber = kecil ?? file`).
    const asalKompresi = (nama, sisa = 3) => {
      if (sisa <= 0 || !nama) return false;
      const def = new RegExp(`const\\s+${nama}\\s*=\\s*([^;]+);`).exec(kode);
      if (!def) return false;
      if (/compressImage\s*\(/.test(def[1])) return true;
      // Telusuri identifier pertama di ruas kanannya.
      for (const id of def[1].match(/[A-Za-z_$][A-Za-z0-9_$]*/g) ?? []) {
        if (['await', 'new', 'null', 'undefined', 'file', 'blob'].includes(id)) continue;
        if (asalKompresi(id, sisa - 1)) return true;
      }
      return false;
    };

    for (const m of kode.matchAll(/\.upload\(\s*[A-Za-z0-9_.]+\s*,\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*[,)]/g)) {
      const arg = m[1];
      if (asalKompresi(arg)) continue;
      salah(
        `${rel}: \`.upload()\` mengirim \`${arg}\`, yang tidak bersumber dari \`compressImage\`. ` +
          'Fungsinya mungkin dipanggil di berkas ini, tapi hasilnya tidak yang diunggah — fotonya tetap berukuran penuh.'
      );
    }
  }

  if (!diperiksa) {
    salah('Tidak satu pun pengunggah foto ditemukan — audit ini kehilangan sasarannya.');
  }

  // ============ BUCKET BARU TIDAK BOLEH LOLOS DIAM-DIAM ============
  //
  // Daftar di atas ditulis tangan, dan daftar yang ditulis tangan selalu
  // tertinggal dari kode. Bucket yang muncul di kode tapi tidak ada di kedua
  // daftar berarti belum pernah diputuskan: perlu dikompres atau tidak.
  for (const b of bucketTerlihat) {
    if (BUCKET_FOTO.includes(b) || DIKECUALIKAN[b]) continue;
    salah(
      `Bucket '${b}' dipakai di kode tapi belum terdaftar di audit ini. Tentukan dulu: isinya foto kamera ` +
        '(masukkan ke BUCKET_FOTO) atau bukan (masukkan ke DIKECUALIKAN beserta sebabnya).'
    );
  }

  // Setiap pengecualian harus punya sebab yang benar-benar tertulis.
  for (const [b, sebab] of Object.entries(DIKECUALIKAN)) {
    if (!sebab || sebab.length < 40) {
      salah(`Pengecualian '${b}' tidak punya sebab yang tertulis cukup jelas untuk diperiksa ulang nanti.`);
    }
  }
}

// Presetnya sendiri harus tetap ada & masuk akal.
const ic = path.join(AKAR, 'js/core/image-compress.js');
if (!fs.existsSync(ic)) {
  salah('js/core/image-compress.js tidak ada.');
} else {
  const kode = tanpaKomentar(fs.readFileSync(ic, 'utf8'));
  for (const p of ['asset', 'selfie', 'bukti', 'aktivitas', 'avatar']) {
    if (!new RegExp(`\\b${p}:\\s*\\{`).test(kode)) salah(`image-compress.js: preset \`${p}\` hilang.`);
  }
  // Foto NOTA & bukti kas berisi TULISAN — angka tagihan, nomor nota — dan
  // itu yang dibaca orang saat ada selisih dengan supplier. Preset `bukti`
  // tidak boleh diturunkan ke ukuran "asal kelihatan".
  if (!/bukti:\s*\{\s*maxPx:\s*1280/.test(kode)) {
    salah('image-compress.js: preset `bukti` tidak lagi 1280px. Foto nota berisi tulisan yang harus terbaca saat ada selisih dengan supplier — foto yang tidak terbaca tidak ada gunanya disimpan sama sekali.');
  }
  if (!/if \(blob\.size >= file\.size\) return file;/.test(kode)) {
    salah('image-compress.js: hasil kompresi yang justru LEBIH BESAR tidak lagi ditolak — kerugian murni untuk foto yang sudah kecil.');
  }
}

if (gagal === 0) {
  console.log('Kompresi unggahan: semua bucket foto dikompres sebelum diunggah, dan pengecualiannya beralasan. ✅');
}
process.exit(gagal === 0 ? 0 : 1);
