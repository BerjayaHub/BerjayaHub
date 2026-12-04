/**
 * Menangkap pemakaian nama yang tidak pernah dideklarasikan atau diimpor.
 *
 * KENAPA AUDIT INI ADA. `sebabBahan()` pernah dipakai di
 * `product.admin.page.js` tanpa pernah diimpor. Berkasnya tetap SAH sebagai
 * ES module, jadi `audit-syntax` hijau; kesalahannya baru muncul saat baris
 * itu benar-benar dijalankan — yaitu tepat ketika orangnya mengetuk baris
 * produk untuk melihat bahannya. Gejalanya: panel bahan tidak muncul sama
 * sekali, tanpa pesan apa pun di layar.
 *
 * Itu kelas kesalahan yang paling mudah lolos di proyek tanpa build step:
 * tidak ada penyusun yang memeriksa, dan pengujian modul murni tidak
 * menyentuh berkas layar. Satu-satunya yang bisa menemukannya adalah
 * pemeriksaan seperti ini, atau seseorang yang kebetulan mengetuk baris itu.
 *
 * CARANYA sengaja konservatif: hanya melaporkan nama yang dipanggil sebagai
 * FUNGSI (`nama(`) dan tidak ditemukan sebagai impor, deklarasi, parameter,
 * atau nama bawaan. Audit yang mengejar semua rujukan akan penuh temuan palsu,
 * dan audit yang sering salah akan dimatikan orang — setelah itu ia tidak
 * menjaga apa pun.
 */

const fs = require('fs');
const path = require('path');

const AKAR = path.join(__dirname, '..', 'js');

const BAWAAN = new Set([
  'console','window','document','navigator','location','history','fetch','alert','confirm','prompt',
  'setTimeout','setInterval','clearTimeout','clearInterval','requestAnimationFrame','queueMicrotask',
  'Object','Array','String','Number','Boolean','Math','JSON','Date','Promise','Map','Set','WeakMap','WeakSet',
  'Error','TypeError','RangeError','RegExp','Symbol','BigInt','Proxy','Reflect','Intl',
  'parseInt','parseFloat','isNaN','isFinite','encodeURIComponent','decodeURIComponent','encodeURI','decodeURI',
  'URL','URLSearchParams','Blob','File','FileReader','FormData','Headers','Request','Response','AbortController',
  // `XMLHttpRequest` dipakai di `konten.service.js` BUKAN karena kuno: `fetch`
  // tidak bisa melaporkan kemajuan UNGGAH, dan untuk berkas 141 MB di wifi
  // outlet batang kemajuan bukan hiasan.
  'XMLHttpRequest','ProgressEvent',
  'Image','Audio','Event','CustomEvent','IntersectionObserver','MutationObserver','ResizeObserver',
  'localStorage','sessionStorage','crypto','structuredClone','atob','btoa','TextEncoder','TextDecoder',
  'Uint8Array','Int8Array','Float32Array','Float64Array','ArrayBuffer','DataView',
  'super','this','typeof','void','import','require','module','exports','globalThis','self','process',
  'if','for','while','switch','catch','return','function','class','new','delete','await','yield','do','else','try','finally','case','of','in',
  // Kata kunci yang di depan tanda kurung terlihat persis seperti panggilan
  // fungsi. `async (x) => …` bukan pemanggilan `async()`.
  'async','not','and','or','instanceof'
]);

/** Nama yang "ada" di sebuah berkas: impor, deklarasi, parameter, label. */
function namaTersedia(src) {
  const ada = new Set();
  const tambah = (s) => {
    for (const bagian of String(s).split(/[,{}\[\]\s]+/)) {
      const n = bagian.trim().replace(/^\.\.\./, '').split(':').pop().split('=')[0].trim();
      if (/^[A-Za-z_$][\w$]*$/.test(n)) ada.add(n);
    }
  };

  // import ... from '...'
  for (const m of src.matchAll(/import\s+([\s\S]*?)\s+from\s+['"]/g)) tambah(m[1]);
  // const/let/var/function/class
  for (const m of src.matchAll(/\b(?:const|let|var)\s+([\s\S]{0,200}?)=/g)) tambah(m[1]);
  for (const m of src.matchAll(/\bfunction\s*\*?\s*([A-Za-z_$][\w$]*)/g)) ada.add(m[1]);
  for (const m of src.matchAll(/\bclass\s+([A-Za-z_$][\w$]*)/g)) ada.add(m[1]);
  // parameter fungsi & arrow — diambil kasar, memang sengaja longgar
  for (const m of src.matchAll(/\(([^()]{0,400})\)\s*(?:=>|\{)/g)) tambah(m[1]);
  // ============ DAFTAR PARAMETER YANG MEMUAT TANDA KURUNG ============
  //
  // Pola di atas memakai `[^()]`, jadi ia berhenti pada `(` pertama di DALAM
  // daftar parameter:
  //
  //     function buka({ sj, produk = [], namaUser = new Map(), onSelesai })
  //
  // `onSelesai` berdiri SESUDAH `new Map()`, jadi ia tidak pernah tercatat —
  // lalu `onSelesai(...)` di badan fungsinya dilaporkan sebagai nama tak
  // dikenal. Tambalan `[(,]\s*nama\s*=` di bawah tidak menolongnya karena
  // `onSelesai` TIDAK bernilai bawaan.
  //
  // Ini temuan palsu KEEMPAT dari sebab yang sama, dan komentar di bawah sudah
  // mencatat tiga yang pertama. Temuan palsu adalah cara audit ini mati: orang
  // berhenti membacanya, lalu berhenti melihat yang sungguhan.
  //
  // Jadi satu lapis kurung bersarang diizinkan. Dua lapis masih lolos, dan itu
  // dibiarkan dengan sadar — daftar parameter sedalam itu praktis tidak ada,
  // dan pola yang mengejarnya akan mulai mencocokkan hal lain.
  for (const m of src.matchAll(/\((((?:[^()]|\([^()]*\)){0,400}))\)\s*(?:=>|\{)/g)) tambah(m[1]);
  for (const m of src.matchAll(/([A-Za-z_$][\w$]*)\s*=>/g)) ada.add(m[1]);
  // PARAMETER BERNILAI BAWAAN BERUPA FUNGSI.
  //
  // Pola di atas memakai `[^()]`, jadi daftar parameter yang MEMUAT tanda
  // kurung tidak pernah cocok:
  //
  //     export function jejakBatal(baris, fmt = (v) => teks(v))
  //
  // `fmt` tidak pernah tercatat, lalu `fmt(...)` di badan fungsinya dilaporkan
  // sebagai nama tak dikenal. Tiga temuan palsu sudah terkumpul karena ini, dan
  // temuan palsu adalah cara audit ini mati: orang berhenti membacanya.
  //
  // Jadi nama yang berdiri tepat sesudah `(` atau `,` dan diikuti `=` (bukan
  // `=>` maupun `==`) dicatat sebagai parameter. Pola ini juga akan menangkap
  // `foo(bar = 1)` di pemanggilan biasa — dan itu memang penugasan sungguhan,
  // jadi mencatatnya tidak membuat audit ini melewatkan apa pun yang nyata.
  for (const m of src.matchAll(/[(,]\s*([A-Za-z_$][\w$]*)\s*=(?![=>])/g)) ada.add(m[1]);
  // catch (e)
  for (const m of src.matchAll(/catch\s*\(\s*([A-Za-z_$][\w$]*)/g)) ada.add(m[1]);
  // ============ DEKLARASI TANPA NILAI AWAL ============
  //
  //     let rows, products;
  //
  // Pola `const|let|var ... =` di atas menuntut tanda sama dengan, jadi bentuk
  // ini tidak pernah tercatat. Pemakaiannya di bawah lalu terbaca sebagai nama
  // yang tidak dideklarasikan — temuan palsu, dan temuan palsu adalah cara
  // audit ini mati.
  for (const m of src.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*(?:\s*,\s*[A-Za-z_$][\w$]*)*)\s*;/g)) tambah(m[1]);
  // Destrukturisasi di kepala `for`:  for (const [bid, q] of pakai)
  for (const m of src.matchAll(/for\s*(?:await\s*)?\(\s*(?:const|let|var)\s+([[{][^\]}]*[\]}])\s+(?:of|in)\b/g)) tambah(m[1]);
  return ada;
}


/**
 * Membuang komentar & teks dengan PEMINDAI KARAKTER, bukan regex.
 *
 * Versi regex-nya salah untuk dua hal yang justru banyak di berkas ini:
 * template literal BERSARANG (`${`...`}`) dan tanda kutip di dalam kalimat
 * bahasa Indonesia di komentar. Akibatnya kata-kata biasa — "dihitung(",
 * "Catatan(", "tengah(" — bocor keluar sebagai panggilan fungsi palsu. Enam
 * belas temuan palsu sudah cukup untuk membuat audit ini diabaikan, dan audit
 * yang diabaikan tidak menjaga apa pun.
 *
 * Teks yang dibuang diganti spasi, bukan dihapus, supaya nomor barisnya tetap.
 */
function buangKomentarDanTeks(src) {
  let keluar = '';
  let i = 0;
  const n = src.length;
  // Tumpukan untuk `${ }` di dalam template literal: tiap kali masuk ekspresi,
  // isinya adalah KODE lagi dan harus tetap diperiksa.
  const tumpukan = [];
  let mode = 'kode';
  let kurung = 0;

  const spasi = (teks) => teks.replace(/[^\n]/g, ' ');

  while (i < n) {
    const c = src[i];
    const d = src[i + 1];

    if (mode === 'kode') {
      if (c === '/' && d === '/') {
        const akhir = src.indexOf('\n', i);
        const potong = akhir === -1 ? src.slice(i) : src.slice(i, akhir);
        keluar += spasi(potong);
        i += potong.length;
        continue;
      }
      if (c === '/' && d === '*') {
        const akhir = src.indexOf('*/', i + 2);
        const potong = akhir === -1 ? src.slice(i) : src.slice(i, akhir + 2);
        keluar += spasi(potong);
        i += potong.length;
        continue;
      }
      if (c === "'" || c === '"') {
        mode = c;
        keluar += ' ';
        i++;
        continue;
      }
      if (c === '`') {
        mode = '`';
        keluar += ' ';
        i++;
        continue;
      }
      if (c === '}' && tumpukan.length && kurung === 0) {
        mode = '`';
        kurung = tumpukan.pop();
        keluar += ' ';
        i++;
        continue;
      }
      // LITERAL REGEX. `/\B(?=(\d{3})+)/` memuat "B(" dan "d(" yang terlihat
      // persis seperti panggilan fungsi. Dibedakan dari operator bagi lewat
      // karakter bermakna terakhir sebelumnya: sesudah nilai (`)`, `]`, atau
      // nama) sebuah `/` berarti BAGI; di posisi lain ia awal regex.
      if (c === '/') {
        const sblm = keluar.replace(/\s+$/, '').slice(-1);
        const bagi = sblm && /[\w$)\]]/.test(sblm);
        if (!bagi) {
          let j = i + 1;
          let dalamKelas = false;
          while (j < n) {
            const e = src[j];
            if (e === '\\') { j += 2; continue; }
            if (e === '\n') break; // regex tidak boleh lintas baris -> bukan regex
            if (e === '[') dalamKelas = true;
            else if (e === ']') dalamKelas = false;
            else if (e === '/' && !dalamKelas) { j++; break; }
            j++;
          }
          if (j <= n && src[j - 1] === '/') {
            while (j < n && /[a-z]/.test(src[j])) j++; // bendera: g, i, m, s, u, y
            keluar += spasi(src.slice(i, j));
            i = j;
            continue;
          }
        }
      }
      if (c === '{') kurung++;
      else if (c === '}') kurung--;
      keluar += c;
      i++;
      continue;
    }

    // Di dalam teks
    if (c === '\\') {
      keluar += c === '\n' ? '\n' : '  ';
      i += 2;
      continue;
    }
    if (mode === '`' && c === '$' && d === '{') {
      tumpukan.push(kurung);
      kurung = 0;
      mode = 'kode';
      keluar += '  ';
      i += 2;
      continue;
    }
    if (c === mode) {
      mode = 'kode';
      keluar += ' ';
      i++;
      continue;
    }
    keluar += c === '\n' ? '\n' : ' ';
    i++;
  }
  return keluar;
}

function berkasJs(dir, keluar = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) berkasJs(p, keluar);
    else if (e.name.endsWith('.js')) keluar.push(p);
  }
  return keluar;
}

let temuan = 0;
let diperiksa = 0;

for (const berkas of berkasJs(AKAR)) {
  const src = fs.readFileSync(berkas, 'utf8');
  const ada = namaTersedia(src);

  const bersih = buangKomentarDanTeks(src);

  const dilihat = new Set();
  for (const m of bersih.matchAll(/(^|[^\w$.?])([A-Za-z_$][\w$]*)\s*\(/g)) {
    const nama = m[2];
    if (BAWAAN.has(nama) || ada.has(nama) || dilihat.has(nama)) continue;
    dilihat.add(nama);
    temuan++;
    // Panjang `bersih` sama persis dengan `src` (teks diganti spasi, bukan
    // dihapus), jadi indeksnya bisa dipakai langsung. Versi sebelumnya mencari
    // ulang namanya di sumber asli dan menunjuk ke kemunculan PERTAMA di mana
    // pun — termasuk di dalam komentar, yaitu tempat yang justru sedang dibuang.
    const baris = bersih.slice(0, m.index).split('\n').length;
    console.error(`❌ ${path.relative(path.join(__dirname, '..'), berkas)}:${baris} — "${nama}()" dipakai tapi tidak diimpor / dideklarasikan`);
  }
  diperiksa++;
}

if (temuan) {
  console.error(`\n${temuan} nama tidak dikenal. Ini gagal saat DIJALANKAN, bukan saat dimuat — jadi tidak akan tertangkap audit sintaks.`);
  process.exit(1);
}

/**
 * ============ PEMERIKSAAN KEDUA: NAMA YANG BOCOR LINTAS FUNGSI ============
 *
 * Pemeriksaan pertama di atas memeriksa KETERSEDIAAN nama di satu berkas, dan
 * sengaja tidak memeriksa LINGKUPNYA. Itu melewatkan satu bentuk yang sudah
 * terjadi dan menghentikan satu tab seluruhnya:
 *
 *     export async function renderSalesAdminPage(...) {
 *       const bolehKoreksi = await sayaAdminBu(...);   // dideklarasikan DI SINI
 *     }
 *     async function gambarTransaksi(...) {
 *       ... bolehKoreksi ? ... : ...                   // dipakai DI SINI
 *     }
 *
 * `gambarTransaksi` adalah fungsi TINGKAT BERKAS, bukan fungsi bersarang —
 * jadi ia tidak melihat variabel milik `renderSalesAdminPage`. Berkasnya tetap
 * sah sebagai ES module (`audit-syntax` hijau), namanya memang ADA di berkas
 * itu (pemeriksaan pertama hijau), dan `bolehKoreksi` bukan pemanggilan fungsi
 * sehingga tidak pernah diperiksa sama sekali.
 *
 * Yang terjadi di layar: "bolehKoreksi is not defined" saat tombol Tampilkan
 * ditekan. Tabnya kosong, dan satu-satunya yang menemukannya adalah orang yang
 * membukanya.
 *
 * ATURANNYA SEMPIT, DENGAN SENGAJA: hanya nama yang
 *   (a) dideklarasikan `const`/`let` di dalam SATU fungsi tingkat berkas,
 *   (b) dipakai di fungsi tingkat berkas LAIN,
 *   (c) dan tidak tersedia di fungsi pemakainya (bukan parameternya, bukan
 *       deklarasinya sendiri, bukan nama tingkat modul).
 *
 * Nama yang cuma salah ketik BUKAN urusan bagian ini — itu pemeriksaan
 * pertama. Di sini namanya pasti ada di berkas itu, cuma di ruangan yang salah.
 */

/** Potong fungsi-fungsi tingkat berkas: { nama, mulai, akhir, teks }. */
function fungsiTingkatBerkas(bersih) {
  const hasil = [];
  const pola = /^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/gm;

  // ============ KEDALAMAN KURUNG, BUKAN INDENTASI ============
  //
  // `^function` di awal baris TIDAK berarti fungsi tingkat berkas. Di
  // `supplier.admin.js`, `muatMaster()` ditulis rata kiri tapi lexically
  // berada DI DALAM `renderSupplierAdmin()` yang belum ditutup — jadi
  // closure-nya sah dan kodenya benar. Menganggapnya tingkat berkas
  // menghasilkan empat temuan palsu, dan temuan palsu adalah cara audit ini
  // mati: orang berhenti membacanya, lalu berhenti melihat yang sungguhan.
  const kedalaman = new Array(bersih.length).fill(0);
  let d = 0;
  for (let k = 0; k < bersih.length; k++) {
    if (bersih[k] === '{') d++;
    kedalaman[k] = d;
    if (bersih[k] === '}') d--;
  }

  for (const m of bersih.matchAll(pola)) {
    if (kedalaman[m.index] !== 0) continue;
    // ============ LEWATI DAFTAR PARAMETERNYA DULU ============
    //
    // Mencari `{` pertama sesudah nama fungsinya SALAH untuk parameter
    // ber-destrukturisasi: `function listSchedules({ outletId, from, to })`
    // membuat `{` pertama adalah kurung kurawal PARAMETER, bukan badan
    // fungsinya. Potongannya lalu berhenti di `}` parameter itu — dan
    // nama-nama di dalamnya terbaca sebagai PEMAKAIAN tanpa deklarasi.
    // Itu menghasilkan sepuluh temuan palsu di sapuan pertama, dan temuan
    // palsu adalah cara audit ini mati.
    let p = m.index + m[0].length - 1; // posisi `(` pembuka parameter
    let dalamKurung = 0;
    for (; p < bersih.length; p++) {
      if (bersih[p] === '(') dalamKurung++;
      else if (bersih[p] === ')') {
        dalamKurung--;
        if (dalamKurung === 0) break;
      }
    }
    let i = bersih.indexOf('{', p);
    if (i < 0) continue;
    let dalam = 0;
    let j = i;
    for (; j < bersih.length; j++) {
      if (bersih[j] === '{') dalam++;
      else if (bersih[j] === '}') {
        dalam--;
        if (dalam === 0) break;
      }
    }
    if (dalam !== 0) continue;
    hasil.push({ nama: m[1], mulai: m.index, akhir: j, teks: bersih.slice(m.index, j + 1) });
  }
  return hasil;
}

/** `const`/`let` yang dideklarasikan di dalam sebuah potongan teks. */
function deklarasiBlok(teks) {
  const keluar = new Set();
  for (const m of teks.matchAll(/\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*[=;]/g)) keluar.add(m[1]);
  return keluar;
}

let bocor = 0;
for (const berkas of berkasJs(AKAR)) {
  const bersih = buangKomentarDanTeks(fs.readFileSync(berkas, 'utf8'));
  const fungsi = fungsiTingkatBerkas(bersih);
  if (fungsi.length < 2) continue;

  // Teks DI LUAR seluruh fungsi tingkat berkas = lingkup modul.
  let modul = '';
  let kursor = 0;
  for (const f of fungsi) {
    modul += bersih.slice(kursor, f.mulai);
    kursor = f.akhir + 1;
  }
  modul += bersih.slice(kursor);
  const namaModul = namaTersedia(modul);

  const milik = new Map(); // nama -> fungsi yang mendeklarasikannya
  for (const f of fungsi) {
    for (const nama of deklarasiBlok(f.teks)) {
      if (namaModul.has(nama)) continue; // juga ada di tingkat modul: aman
      if (!milik.has(nama)) milik.set(nama, f.nama);
    }
  }

  for (const f of fungsi) {
    const tersedia = namaTersedia(f.teks);
    const dilihat = new Set();
    for (const m of f.teks.matchAll(/(^|[^\w$.?'"`])([A-Za-z_$][\w$]*)\b(?!\s*:)/g)) {
      const nama = m[2];
      if (dilihat.has(nama) || BAWAAN.has(nama)) continue;
      const pemilik = milik.get(nama);
      if (!pemilik || pemilik === f.nama) continue;
      if (tersedia.has(nama) || namaModul.has(nama)) continue;
      dilihat.add(nama);
      bocor++;
      const baris = bersih.slice(0, f.mulai + m.index).split('\n').length;
      console.error(
        `❌ ${path.relative(path.join(__dirname, '..'), berkas)}:${baris} — "${nama}" dipakai di \`${f.nama}()\` ` +
          `tapi dideklarasikan di dalam \`${pemilik}()\`. Keduanya fungsi tingkat berkas, jadi ini ReferenceError saat dijalankan.`
      );
    }
  }
}

if (bocor) {
  console.error(
    `\n${bocor} nama dipakai di luar lingkupnya. Berkasnya tetap sah sebagai ES module — gagalnya baru saat baris itu dijalankan.`
  );
  process.exit(1);
}

console.log(`${diperiksa} berkas diperiksa. Nama yang dipanggil punya asal-usul, dan tidak ada yang dipakai di luar lingkupnya. ✅`);
