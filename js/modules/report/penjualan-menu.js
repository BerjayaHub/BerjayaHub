/**
 * Laporan Penjualan per Menu — bagian yang bisa diuji tanpa database.
 *
 * ============ ANGKA YANG DIPERCAYA, BUKAN YANG DIHITUNG ULANG ============
 *
 * Omzet dan komisi dibaca APA ADANYA dari barisnya (`revenue`,
 * `komisi_amount`, `revenue_bersih`) — bukan dihitung ulang dari harga master.
 * Itu aturan yang sudah berlaku sejak 0099 dan ditegaskan 0101/0112: harga
 * disalin ke barisnya saat dicatat, dan menghitung ulang di laporan akan
 * membuat rekap bulan lalu berubah hanya karena hari ini ada yang memperbarui
 * daftar harga.
 *
 * Yang DIHITUNG di sini cuma HPP, dan memang tidak bisa lain: biaya bahan
 * tidak pernah disalin ke baris penjualan. Konsekuensinya disebut terus
 * terang di catatan laporannya — HPP memakai resep & harga bahan HARI INI,
 * jadi margin periode lampau bergeser kalau harga bahannya berubah.
 *
 * ============ DIKELOMPOKKAN PER (OUTLET, MENU, KANAL) ============
 *
 * Bukan per menu saja. Satu menu yang terjual lewat GoFood dan di tempat
 * punya HARGA berbeda (0204) dan KOMISI berbeda — menggabungkannya
 * menghasilkan "harga rata-rata" yang tidak pernah benar-benar ada di menu
 * mana pun, dan margin yang menyembunyikan kanal yang merugi.
 */

/** Angka yang aman: null/undefined/'' jadi 0, sisanya Number. */
const n = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0);

/**
 * Susun baris laporan dari baris penjualan mentah.
 *
 * @param {object} o
 * @param {Array} o.sales   baris `sales`: outlet_id, product_id, channel_id, qty,
 *                          revenue, komisi_amount, revenue_bersih
 * @param {Map<string,string>} o.namaProduk
 * @param {Map<string,string>} o.namaOutlet
 * @param {Map<string,string>} o.namaKanal
 * @param {Map<string,number>} o.hpp  HPP per porsi, per product_id (boleh tidak ada)
 */
export function ringkasPenjualanMenu({ sales = [], namaProduk, namaOutlet, namaKanal, hpp } = {}) {
  const ambil = (peta, id, bawaan) => (peta && id != null && peta.get(id)) || bawaan;
  const biaya = (id) => (hpp && hpp.has(id) ? Number(hpp.get(id)) : null);

  const peta = new Map();
  const tanpaHpp = new Set();

  for (const s of sales) {
    const pid = s?.product_id ?? null;
    const kunci = `${s?.outlet_id ?? ''}|${pid ?? ''}|${s?.channel_id ?? ''}`;

    const b =
      peta.get(kunci) ??
      {
        outlet: ambil(namaOutlet, s?.outlet_id, '—'),
        menu: ambil(namaProduk, pid, '(menu terhapus)'),
        // Baris sebelum 0204 tidak punya kanal. Ditulis apa adanya, bukan
        // ditebak "Langsung": menebaknya akan membuat rekap lama terlihat
        // seperti penjualan di tempat, padahal sebagian justru pesanan online
        // yang tercatat sebelum kanal ada.
        kanal: s?.channel_id ? ambil(namaKanal, s.channel_id, '(kanal terhapus)') : 'Tanpa kanal',
        qty: 0,
        kotor: 0,
        komisi: 0,
        bersih: 0,
        hpp: 0,
        hppLengkap: true
      };

    const qty = n(s?.qty);
    b.qty += qty;
    b.kotor += n(s?.revenue);
    b.komisi += n(s?.komisi_amount);
    // `revenue_bersih` tidak ada pada baris lama (sebelum 0204). Jatuh ke
    // kotornya, yang memang benar: waktu itu tidak ada komisi yang dicatat.
    b.bersih += s?.revenue_bersih === null || s?.revenue_bersih === undefined ? n(s?.revenue) : n(s.revenue_bersih);

    const c = biaya(pid);
    if (c === null) {
      // HPP yang tidak diketahui TIDAK dihitung nol.
      //
      // Nol berarti "bahannya gratis", dan margin yang lahir dari situ
      // terlihat paling sehat di seluruh laporan — menu yang resepnya belum
      // dibuat akan tampak sebagai menu paling menguntungkan.
      b.hppLengkap = false;
      tanpaHpp.add(b.menu);
    } else {
      b.hpp += qty * c;
    }

    peta.set(kunci, b);
  }

  const baris = [...peta.values()]
    .map((b) => ({
      ...b,
      hargaRata: b.qty ? b.kotor / b.qty : 0,
      // Margin = yang TERSISA sesudah komisi platform dan bahan.
      margin: b.hppLengkap ? b.bersih - b.hpp : null,
      // Pembaginya omzet KOTOR — yang dibayar pembeli.
      //
      // Memakai omzet bersih sebagai pembagi akan membuat margin GoFood
      // terlihat lebih besar justru karena komisinya besar, dan dua kanal
      // jadi tidak bisa dibandingkan. Dengan kotor, angkanya menjawab
      // pertanyaan yang sebenarnya: dari setiap Rp100 yang dibayar pembeli,
      // berapa yang tersisa.
      marginPersen: b.hppLengkap && b.kotor ? ((b.bersih - b.hpp) / b.kotor) * 100 : null
    }))
    // Terlaris di atas. Laporan yang diurut abjad memaksa orang memindai
    // seluruhnya untuk menemukan yang penting.
    .sort((a, b) => b.kotor - a.kotor || a.menu.localeCompare(b.menu));

  const jumlah = (f, dari = baris) => dari.reduce((t, b) => t + (Number(b[f]) || 0), 0);
  const berHpp = baris.filter((b) => b.hppLengkap);
  const semuaHppLengkap = berHpp.length === baris.length;

  // ============ TOTAL MARGIN MENCAKUP BARIS YANG BISA DIHITUNG ============
  //
  // Versi pertama mengosongkan total margin begitu SATU baris saja kehilangan
  // HPP-nya. Itu jujur, dan tidak berguna: dalam praktik hampir selalu ada
  // satu menu yang resepnya belum dibuat, jadi totalnya akan selalu kosong —
  // dan laporan yang kolomnya selalu kosong berhenti dibaca.
  //
  // Jadi totalnya dihitung dari baris yang ber-HPP saja, DAN berapa baris
  // yang dilewati ikut dikembalikan supaya layarnya bisa mengatakannya.
  // Total yang diam-diam melewatkan baris adalah kebohongan; total yang
  // menyebutkan apa yang dilewatinya adalah angka.
  //
  // Pembagi margin %-nya pun hanya omzet baris yang tercakup — memakai omzet
  // seluruh baris akan menghasilkan persentase yang pembilang dan penyebutnya
  // berasal dari himpunan berbeda.
  const kotorTercakup = jumlah('kotor', berHpp);
  const marginTercakup = jumlah('bersih', berHpp) - jumlah('hpp', berHpp);

  return {
    baris,
    total: {
      qty: jumlah('qty'),
      kotor: jumlah('kotor'),
      komisi: jumlah('komisi'),
      bersih: jumlah('bersih'),
      hpp: jumlah('hpp'),
      margin: berHpp.length ? marginTercakup : null,
      marginPersen: berHpp.length && kotorTercakup ? (marginTercakup / kotorTercakup) * 100 : null,
      hppLengkap: semuaHppLengkap,
      // Berapa baris yang TIDAK ikut dalam margin totalnya.
      barisDilewati: baris.length - berHpp.length,
      barisTotal: baris.length
    },
    tanpaHpp: [...tanpaHpp].sort()
  };
}

/**
 * Kalimat catatan di bawah tabel.
 *
 * Dipisah supaya bisa diuji: catatan yang hilang adalah cara paling halus
 * membuat laporan terlihat lebih pasti daripada yang sebenarnya.
 */
export function catatanPenjualanMenu({ tanpaHpp = [], adaTanpaKanal = false, barisDilewati = 0, barisTotal = 0 } = {}) {
  const bagian = [
    'Omzet, komisi, dan omzet bersih dibaca apa adanya dari transaksinya — tidak dihitung ulang dari daftar harga, ' +
      'jadi rekap periode lampau tidak bergeser saat harga diperbarui.',
    'HPP dihitung dari resep & harga bahan HARI INI, karena biaya bahan tidak disalin ke baris penjualan. ' +
      'Margin periode lampau ikut bergeser kalau harga bahannya berubah.'
  ];
  if (tanpaHpp.length) {
    bagian.push(
      `${tanpaHpp.length} menu belum punya HPP (resepnya belum ada): ${tanpaHpp.join(', ')}. ` +
        'Marginnya dikosongkan, bukan dihitung nol — nol akan membuatnya tampak sebagai menu paling untung.'
    );
  }
  if (barisDilewati) {
    // Total yang diam-diam melewatkan baris adalah kebohongan; total yang
    // menyebutkan apa yang dilewatinya adalah angka.
    bagian.push(`Margin TOTAL mencakup ${barisTotal - barisDilewati} dari ${barisTotal} baris — ${barisDilewati} baris tanpa HPP tidak ikut.`);
  }
  if (adaTanpaKanal) {
    bagian.push('Baris "Tanpa kanal" adalah penjualan yang tercatat sebelum kanal diperkenalkan (0204), atau dari layar yang belum mengirimkannya.');
  }
  return bagian.join(' ');
}
