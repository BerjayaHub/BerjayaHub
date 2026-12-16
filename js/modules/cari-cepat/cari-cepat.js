/* CARI CEPAT — modul murni pemeringkat hasil pencarian menu.
 *
 * Admin Portal punya belasan modul, dan di layar HP daftarnya harus digulir.
 * Orang yang tahu persis mau ke mana ("Opname") tetap harus membuka laci,
 * menggulir, lalu mencari baris yang benar di antara nama-nama yang mirip
 * ("Order Sayur", "Order CK", "Opname", "Operasional").
 *
 * Berkas ini TIDAK menyentuh DOM sama sekali — tidak ada document, tidak ada
 * window. Itu disengaja supaya aturan pemeringkatannya bisa diuji sebagai
 * fungsi biasa (tools/test-cari-cepat.mjs), bukan lewat peramban. Peringkat
 * hasil pencarian adalah hal yang paling mudah rusak diam-diam: ia tetap
 * mengembalikan daftar, hanya urutannya jadi salah, dan tidak ada yang
 * melapor "urutannya salah" — yang dilaporkan adalah "fiturnya tidak
 * berguna".
 */

/** Ambang skor terendah yang masih dianggap cocok.
 *
 *  Dipisah jadi konstanta bernama supaya tidak ada angka telanjang di tengah
 *  perbandingan. Nilainya dipilih tepat di bawah skor "kecocokan suburutan
 *  tersebar" terburuk yang masih masuk akal — lihat catatan di `skorKueri`. */
const SKOR_MINIMUM = 1;

/** Berapa banyak hasil yang ditampilkan. Lebih dari ini, daftarnya sendiri
 *  jadi sesuatu yang harus dibaca — padahal gunanya justru supaya tidak
 *  perlu membaca daftar. */
export const MAKS_HASIL = 8;

/** Normalisasi untuk pembandingan: huruf kecil, tanpa diakritik, spasi
 *  ganda dirapatkan.
 *
 *  Diakritik dibuang karena nama outlet dan menu di sini bercampur
 *  ("Café", "Cafe"), dan orang mengetik yang mana saja. */
export function normalkan(teks) {
  return String(teks ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // tanda gabung hasil NFD, ditulis sebagai escape agar terlihat
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Skor kecocokan satu nama terhadap satu kueri.
 *
 *  Mengembalikan 0 kalau tidak cocok sama sekali. Makin besar makin cocok.
 *
 *  Tingkatannya sengaja dibuat berjenjang dan BUKAN sekadar "mengandung":
 *
 *    1000+  nama persis sama dengan kuerinya
 *     500+  nama dimulai dengan kuerinya          ("opn" -> "Opname")
 *     300+  ada KATA di dalam nama yang dimulai   ("say" -> "Order Sayur")
 *           dengan kuerinya
 *     100+  kuerinya muncul di tengah kata        ("nam" -> "Opname")
 *       1+  huruf kuerinya muncul berurutan tapi  ("ordsy" -> "Order Sayur")
 *           tidak berdampingan (suburutan)
 *
 *  Jenjang "awal kata" (300) ada karena tanpanya "say" memberi skor sama
 *  untuk "Order Sayur" dan "Essay", padahal yang pertama hampir pasti yang
 *  dimaksud. Jenjang suburutan (1) ada supaya salah ketik satu huruf dan
 *  singkatan tetap menemukan sesuatu — tetapi skornya dibuat jauh di bawah
 *  yang lain supaya ia tidak pernah mengalahkan kecocokan sungguhan.
 *
 *  Panjang nama ikut diperhitungkan sebagai pengurang kecil: di antara dua
 *  nama yang sama-sama diawali kueri, yang lebih pendek lebih mungkin yang
 *  dicari ("Kas" sebelum "Kas & Setoran Harian").
 */
export function skorKueri(nama, kueri) {
  const n = normalkan(nama);
  const k = normalkan(kueri);
  if (!k) return 0;
  if (!n) return 0;

  // Pengurang panjang: maksimal 40, jadi tidak pernah cukup besar untuk
  // menjatuhkan satu jenjang ke jenjang di bawahnya (jarak antar jenjang
  // minimal 200).
  const denda = Math.min(40, n.length);

  if (n === k) return 1000;
  if (n.startsWith(k)) return 500 - denda;

  // Awal kata. Pemisah katanya bukan hanya spasi: nama modul di sini
  // memakai "&", "-", dan "/" sebagai pemisah ("Kas & Setoran",
  // "Waste/Spoil"), dan orang mengetik kata setelah pemisah itu.
  const kata = n.split(/[\s&/\-–—(),.]+/).filter(Boolean);
  if (kata.some((w) => w.startsWith(k))) return 300 - denda;

  if (n.includes(k)) return 100 - denda;

  // Suburutan: semua huruf kueri muncul berurutan di dalam nama.
  let i = 0;
  for (const huruf of n) {
    if (huruf === k[i]) i += 1;
    if (i === k.length) break;
  }
  if (i === k.length) {
    // Rapat-renggangnya tidak dihitung; yang penting hasilnya positif dan
    // tetap di jenjang paling bawah. Menambah bobot kerapatan di sini
    // pernah dicoba dan membuat urutannya sulit dijelaskan ke pemakainya.
    return SKOR_MINIMUM;
  }

  return 0;
}

/** Peringkatkan daftar modul terhadap satu kueri.
 *
 *  `daftar` berbentuk `[{ code, name, ... }]` — bentuk yang sama dengan
 *  keluaran buildAdminMenu(), jadi pemanggilnya tidak perlu memetakan ulang.
 *  Properti lain di tiap entri dibiarkan utuh dan ikut dikembalikan, supaya
 *  lapisan tampilan bisa memakai ikon atau label tanpa modul ini perlu tahu
 *  soal ikon.
 *
 *  Kueri kosong mengembalikan `maks` entri PERTAMA apa adanya, bukan daftar
 *  kosong: saat panelnya baru dibuka orang belum mengetik apa-apa, dan panel
 *  kosong terbaca seperti "tidak ada modul" alih-alih "silakan ketik".
 *
 *  Urutan dijamin stabil untuk skor yang sama — `Array.prototype.sort` di
 *  semua mesin modern memang stabil, tetapi di sini kestabilan itu
 *  DIANDALKAN (dua modul berskor sama harus tetap muncul dalam urutan menu
 *  aslinya), jadi indeks aslinya dipakai sebagai pemecah seri eksplisit
 *  alih-alih bergantung pada sifat sort.
 */
export function cariModul(daftar, kueri, { maks = MAKS_HASIL } = {}) {
  const semua = Array.isArray(daftar) ? daftar : [];
  const k = normalkan(kueri);

  if (!k) return semua.slice(0, maks);

  return semua
    .map((mod, urutanAsli) => ({ mod, urutanAsli, skor: skorKueri(mod?.name, k) }))
    .filter((x) => x.skor >= SKOR_MINIMUM)
    .sort((a, b) => b.skor - a.skor || a.urutanAsli - b.urutanAsli)
    .slice(0, maks)
    .map((x) => x.mod);
}

/** Indeks terpilih berikutnya setelah menekan panah.
 *
 *  Dipisah jadi fungsi karena dua hal yang mudah salah dan tidak terlihat
 *  saat ditulis: (a) pembungkusan di ujung daftar — panah bawah di baris
 *  terakhir harus kembali ke baris pertama, bukan berhenti; (b) daftar
 *  kosong — modulo nol menghasilkan NaN, dan NaN sebagai indeks tidak
 *  melempar galat, ia hanya diam-diam tidak menyorot apa pun.
 */
export function indeksBerikut(indeksSekarang, jumlah, arah) {
  if (!Number.isFinite(jumlah) || jumlah <= 0) return 0;
  const langkah = arah === 'naik' ? -1 : 1;
  return (((indeksSekarang + langkah) % jumlah) + jumlah) % jumlah;
}
