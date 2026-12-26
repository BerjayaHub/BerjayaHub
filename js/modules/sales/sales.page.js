import { toast, shareDialog, confirmDialog, formDialog, infoDialog } from '../../core/ui.js';
import { formatNum, formatRupiah } from '../../core/format.js';
import { listProducts } from '../product/product.service.js';
import { listMenuAktifOutlet } from '../menu/menu-outlet.service.js';
import {
  recordSales,
  getSalesSummary,
  listSalesHariIni,
  ubahPenjualan,
  hapusPenjualan,
  todayWIB,
  buatRefKiriman
} from './sales.service.js';
import { listHargaAktif } from '../menu/harga-outlet.service.js';
import { listMyOutlets } from '../../core/my-outlets.js';
import { loadingHtml, sekaliJalan } from '../../core/loading.js';
import { saringMenu, ringkasIsian, isianTerkirim } from './saring-menu.js';
import { BATAS_MUNDUR_HARI, mundurHari, bolehPilihTanggal, pesanTanggal } from './tanggal-penjualan.js';
import { teksRekapWa } from './rekap-wa.js';
import { caraKerjaHtml } from '../../core/cara-kerja.js';

export async function renderSalesPage(container, { businessUnitId, outletId }) {
  container.innerHTML = loadingHtml('Memuat penjualan…');
  const hariIni = todayWIB();

  // Aturan tanggalnya ada di `tanggal-penjualan.js`, bukan di sini — layar ini
  // cuma memakainya. Batas yang ditulis ulang di tiap pemakai adalah batas
  // yang akan berbeda-beda begitu salah satunya diubah.
  const tanggalPalingAwal = mundurHari(hariIni, BATAS_MUNDUR_HARI);

  let allOutlets, products;
  try {
    [allOutlets, products] = await Promise.all([
      listMyOutlets(businessUnitId),
      listProducts(businessUnitId)
    ]);
  } catch (error) {
    container.innerHTML = `<p class="error-text">Gagal memuat: ${error.message ?? error}</p>`;
    return;
  }
  // allOutlets sudah hasil listMyOutlets() -> tidak perlu disaring dua kali.
  const myOutlets = allOutlets.filter((o) => o.allow_sales !== false);
  const menus = products.filter((p) => p.product_type === 'finished' && p.is_active !== false);
  if (!myOutlets.length) {
    container.innerHTML = `<h1>Penjualan</h1><p style="color:var(--color-text-muted)">Penjualan belum diaktifkan untuk outletmu. (Diatur admin di Master BU & Outlet.)</p>`;
    return;
  }
  if (!menus.length) {
    container.innerHTML = `<h1>Penjualan</h1><p style="color:var(--color-text-muted)">Belum ada menu. Minta admin mengisi di Master Produk.</p>`;
    return;
  }
  const categories = [...new Set(menus.map((m) => m.category).filter(Boolean))].sort();
  const state = {
    outletId: myOutlets.some((o) => o.id === outletId) ? outletId : myOutlets[0].id,
    // Tanggal penjualan yang sedang diisi. Bawaannya hari ini — yang lain
    // harus dipilih dengan sengaja, dan layarnya berteriak kalau bukan hari ini.
    tanggal: hariIni,
    category: '',
    // Chip "Terisi": tampilkan hanya menu yang sudah diisi. Bukan kategori
    // ketujuh — saringannya menumpuk di atas kategori & pencarian.
    hanyaTerisi: false,
    q: '',
    summary: new Map(),
    // Baris penjualan hari ini, satu per transaksi — bahan untuk Edit & Hapus.
    baris: [],
    harga: new Map(),
    // JUMLAH YANG DIKETIK DISIMPAN DI SINI, BUKAN DI KOTAK ISIANNYA.
    //
    // Menyaring daftar menggambar ulang seluruh tabel, dan kotak isian yang
    // digambar ulang kehilangan isinya. Tanpa ingatan ini, staff yang mengetik
    // "Nasi Goreng 20" lalu mencari menu berikutnya akan kehilangan angka 20 —
    // tanpa peringatan apa pun, karena layarnya memang tidak menampilkannya lagi.
    //
    // Ini juga yang membuat SIMPAN membaca dari sini, bukan dari kotak yang
    // sedang terlihat. Sebelum ada saringan nama, berganti kategori sudah
    // menghapus isian yang sudah diketik; dengan saringan nama, kegagalan itu
    // akan terjadi berkali-kali dalam satu sesi pengisian.
    qty: new Map(),
    // Penanda kiriman. Dibuat SEKALI saat Simpan ditekan, dan DIPERTAHANKAN
    // selama percobaannya belum berhasil — supaya retry memakai penanda yang
    // sama dan tidak menghasilkan penjualan ganda. Alasan lengkapnya di 0098.
    ref: null
  };

  // =====================================================================
  // SUSUNAN LAYAR — DIROMBAK SETELAH KELUHAN STAFF OUTLET.
  //
  // Yang lama menumpuk empat kotak isian (outlet, tanggal, kategori, cari) +
  // tombol Simpan + kotak keterangan DI ATAS daftar. Di layar 360px keenamnya
  // menghabiskan separuh layar sebelum satu baris menu pun terlihat, dan
  // keterangan "37 menu sudah diisi" menuliskan seluruh namanya sebagai satu
  // paragraf merah yang tidak mungkin dibaca.
  //
  // Yang sekarang:
  //   - outlet & tanggal jadi SATU BARIS KONTEKS; kotak isiannya baru muncul
  //     saat "Ubah" ditekan. Keduanya hampir tidak pernah diubah — yang
  //     diubah tiap hari cuma angkanya.
  //   - kategori jadi CHIP yang digeser, ditambah chip "Terisi" supaya isian
  //     yang sedang tersembunyi bisa dilihat tanpa menggulir daftar penuh.
  //   - tiap menu jadi kartu dengan tombol − / + sebesar jempol. Kotak angka
  //     tetap ada dan tetap bisa diketik: 19 gelas es teh tidak akan diketuk
  //     sembilan belas kali.
  //   - jumlah terisi, omzet sementara, dan tombol Simpan pindah ke BAR BAWAH
  //     YANG MENETAP. Tombol di atas dulu dipasang supaya tidak perlu
  //     menggulir dua ratus baris; bar yang menetap menyelesaikan hal yang
  //     sama tanpa memakan layar bagian atas, dan letaknya di jangkauan jempol.
  // =====================================================================
  container.innerHTML = `
    <h1 style="margin-bottom:4px">Penjualan</h1>

    <div class="panel-lengket-atas">
      <div class="pj-konteks" id="pj-konteks"></div>

      <!-- Kotak outlet & tanggal TIDAK DIBUANG, cuma dilipat. Keduanya
           menentukan ke mana angka yang diketik akan mendarat, jadi keduanya
           harus tetap bisa dilihat dan diubah — yang salah dulu bukan
           keberadaannya, melainkan ongkos layarnya setiap hari. -->
      <div class="pj-atur" id="pj-atur" hidden>
        <div class="field" style="margin:0;min-width:130px"><label>Outlet</label>
          <select id="sl-outlet">${myOutlets.map((o) => `<option value="${o.id}"${o.id === state.outletId ? ' selected' : ''}>${esc(o.name)}</option>`).join('')}</select>
        </div>
        <div class="field" style="margin:0;min-width:140px"><label>Tanggal penjualan</label>
          <input type="date" id="sl-tanggal" value="${hariIni}" min="${tanggalPalingAwal}" max="${hariIni}" />
        </div>
      </div>

      <!-- PERINGATAN TANGGAL tetap di atas, dan tombol Simpan di bar bawah
           ikut menyebut tanggalnya. Satu kotak tanggal yang sedang terlipat
           terlalu mudah terlewat; yang tidak terlewat adalah tombol yang
           bunyinya berubah tepat sebelum ditekan. -->
      <div id="sl-tgl-warning"></div>

      <div class="pj-cari">
        <span aria-hidden="true">🔍</span>
        <input type="search" id="sl-q" placeholder="Cari menu…" autocomplete="off" enterkeyhint="search" aria-label="Cari menu" />
      </div>

      <div class="pj-tab" id="sl-cat" role="tablist" aria-label="Saringan kategori"></div>
    </div>

    <!-- DAFTAR DAN BAR BAWAH DIBUNGKUS SATU WADAH.

         CATATAN: komentar ini ada DI DALAM template literal, jadi tidak boleh
         memuat backtick sama sekali — satu backtick di sini menutup literalnya
         lebih awal dan SELURUH aplikasi gagal dimuat dengan SyntaxError yang
         menunjuk kata acak. Itu persis yang terjadi sekali di sini.

         "position: sticky; bottom: 0" berhenti di ujung INDUKNYA. Tanpa wadah
         ini induknya adalah seluruh layar, jadi bar Simpan akan tetap
         menempel menutupi rekap hari ini di bawahnya — rekap yang justru
         dibaca sesudah menyimpan.

         Daftarnya SENGAJA tidak memakai "gulir-baris": kotak yang menggulir
         sendiri di dalam halaman yang juga menggulir membuat bar lengket
         berhenti di tengah daftar, dan di layar sentuh gulirannya sering
         tertangkap wadah yang salah. -->
    <div class="pj-wadah">
      <div class="pj-daftar" id="sl-rows"></div>

      <div class="panel-lengket-bawah pj-bawah">
        <div id="sl-info"></div>
        <button class="primary" id="sl-save" style="max-width:100%">Simpan Penjualan</button>
      </div>
    </div>

    <div id="sl-summary" style="margin-top:14px"></div>
  `;

  const outletSel = container.querySelector('#sl-outlet');
  const catSel = container.querySelector('#sl-cat');
  const cariInput = container.querySelector('#sl-q');

  /**
   * Menu yang aktif di outlet yang sedang dipilih (0115).
   *
   * `null` berarti BELUM/GAGAL dimuat — dan dalam keadaan itu daftarnya
   * ditampilkan UTUH, bukan dikosongkan. Layar penjualan yang tiba-tiba kosong
   * terbaca sebagai "aplikasinya rusak", dan staff yang sedang menutup shift
   * tidak punya jalan lain. Menampilkan menu yang seharusnya tersembunyi jauh
   * lebih murah daripada menghalangi penjualan yang harus tercatat hari itu.
   */
  let menuAktif = null;

  async function loadMenuAktif() {
    try {
      menuAktif = await listMenuAktifOutlet(state.outletId);
    } catch {
      menuAktif = null;
    }
  }

  /** Menu milik outlet ini, sebelum saringan kategori & pencarian. */
  const menuOutlet = () => (menuAktif ? menus.filter((m) => menuAktif.has(m.id)) : menus);

  const menuTersaring = () => {
    const dasar = saringMenu(menuOutlet(), { kategori: state.category, q: state.q });
    // Chip "Terisi" menyaring DI ATAS saringan yang lain, bukan menggantikannya.
    // Yang dicari staff saat menekannya adalah "apa saja yang sudah saya isi",
    // dan jawabannya tidak boleh berubah karena kotak cari masih ada isinya.
    return state.hanyaTerisi ? dasar.filter((m) => state.qty.has(m.id)) : dasar;
  };

  /** Baris konteks: outlet & tanggal yang sedang dipakai, satu baris saja. */
  function renderKonteks() {
    const nama = myOutlets.find((o) => o.id === state.outletId)?.name ?? '-';
    const buka = !container.querySelector('#pj-atur').hidden;
    container.querySelector('#pj-konteks').innerHTML = `
      <span aria-hidden="true">📍</span>
      <b>${esc(nama)}</b><span>·</span><b>${esc(fmtDate(state.tanggal))}</b>
      <button type="button" class="pj-ubah" id="pj-ubah" aria-expanded="${buka}">${buka ? 'Tutup' : 'Ubah'}</button>`;
    container.querySelector('#pj-ubah').addEventListener('click', () => {
      const kotak = container.querySelector('#pj-atur');
      kotak.hidden = !kotak.hidden;
      renderKonteks();
    });
  }

  /**
   * Chip kategori + chip "Terisi".
   *
   * Dropdown kategori diganti chip karena dropdown menyembunyikan pilihannya:
   * staff harus membukanya untuk tahu kategori apa saja yang ada, dan setelah
   * memilih, layarnya tidak lagi menunjukkan saringan mana yang sedang aktif
   * kecuali ia membacanya lagi.
   */
  function renderChips() {
    const kotak = container.querySelector('#sl-cat');
    const jumlahTerisi = state.qty.size;
    const chip = (nilai, label, aktif, extra = '') =>
      `<button type="button" role="tab" class="pj-chip${aktif ? ' on' : ''}"${extra} aria-selected="${aktif}">${label}</button>`;

    kotak.innerHTML = [
      chip('', 'Semua', !state.hanyaTerisi && state.category === '', ' data-kat=""'),
      jumlahTerisi ? chip('', `Terisi · ${jumlahTerisi}`, state.hanyaTerisi, ' data-terisi="1"') : '',
      ...categories.map((c) => chip(c, esc(c), !state.hanyaTerisi && state.category === c, ` data-kat="${esc(c)}"`))
    ].join('');
  }

  /**
   * Beri tahu kalau ada isian yang sedang TERSEMBUNYI oleh saringan.
   *
   * Ini penjaga yang paling penting di layar ini. Staff yang sudah mengisi lima
   * menu lalu mencari menu keenam hanya melihat satu baris — dan tanpa
   * keterangan ini, tombol Simpan terlihat seperti hanya akan menyimpan yang
   * satu itu. Yang lebih buruk: ia bisa mengira empat isian sebelumnya hilang
   * dan mengetiknya ulang.
   *
   * NAMA-NAMANYA TIDAK LAGI DICETAK DI LAYAR. Versi sebelumnya menuliskan
   * seluruh isian tersembunyi sebagai satu paragraf; dengan 37 isian hasilnya
   * blok merah setinggi sepertiga layar yang tidak terbaca siapa pun — dan
   * yang justru menutupi daftar yang sedang diisi. Jumlahnya tetap disebut,
   * daftarnya pindah ke tombol "Lihat".
   */
  function renderInfo() {
    const box = container.querySelector('#sl-info');
    const { terisi, tersembunyi } = ringkasIsian(state.qty, menuTersaring(), menus);
    if (!terisi.length) {
      box.innerHTML = '';
      return;
    }

    // Omzet sementara dihitung dari harga outlet yang sedang terpasang. Menu
    // yang belum punya harga sengaja dihitung nol di sini — angka karangan
    // akan membuat totalnya tidak pernah cocok dengan rekap sesudah disimpan.
    let omzet = 0;
    for (const t of terisi) omzet += (state.harga.get(t.id) ?? 0) * t.qty;

    box.innerHTML = `
      <div class="pj-ring">
        <span>${terisi.length} menu terisi${tersembunyi.length ? ` · ${tersembunyi.length} tersembunyi` : ''}</span>
        <b>${formatRupiah(omzet)}</b>
        <button type="button" class="pj-lihat" id="sl-lihat">Lihat</button>
      </div>`;

    box.querySelector('#sl-lihat').addEventListener('click', () => {
      const baris = terisi
        .map(
          (t) => `<tr><td>${esc(t.nama)}</td><td style="text-align:right">${formatNum(t.qty)}</td><td style="text-align:right">${
            state.harga.has(t.id) ? formatRupiah(state.harga.get(t.id) * t.qty) : '<span class="error-text">belum ada harga</span>'
          }</td></tr>`
        )
        .join('');
      infoDialog({
        title: `${terisi.length} menu sudah diisi`,
        bodyHtml: `
          <p class="report-note" style="margin:0 0 8px">Semuanya akan ikut tersimpan — termasuk yang sedang tidak terlihat karena saringan.</p>
          <div class="table-scroll"><table class="data-table">
            <thead><tr><th>Menu</th><th style="text-align:right">Jumlah</th><th style="text-align:right">Omzet</th></tr></thead>
            <tbody>${baris}</tbody>
          </table></div>`
      });
    });
  }

  function renderRows() {
    const kotak = container.querySelector('#sl-rows');
    const list = menuTersaring();
    kotak.innerHTML =
      list
        .map((m) => {
          const qty = state.qty.get(m.id);
          const adaHarga = state.harga.has(m.id);
          return `<div class="pj-baris${qty ? ' terisi' : ''}">
          <div class="pj-nama">
            <b>${esc(m.name)}</b>
            <small>${
              // HARGA OUTLET, bukan `products.sale_price`.
              //
              // Sejak 0099 harga transaksi diambil dari daftar harga outlet, dan
              // menu tanpa harga outlet DITOLAK seluruh transaksinya. Kalau layar
              // ini tetap menampilkan harga acuan BU, staff akan melihat angka
              // yang wajar lalu ditolak saat menyimpan — tanpa tahu kenapa.
              adaHarga
                ? formatRupiah(state.harga.get(m.id))
                : '<span class="error-text">belum ada harga</span>'
            }</small>
          </div>
          <div class="pj-step">
            <button type="button" class="pj-b pj-kurang" data-id="${m.id}" aria-label="Kurangi ${esc(m.name)}">−</button>
            <input type="number" class="sl-qty pj-q" data-id="${m.id}" min="0" placeholder="0"
              inputmode="numeric" aria-label="Jumlah terjual ${esc(m.name)}" value="${qty ?? ''}" />
            <button type="button" class="pj-b pj-tambah" data-id="${m.id}" aria-label="Tambah ${esc(m.name)}">+</button>
          </div>
        </div>`;
        })
        .join('') ||
      `<p class="pj-kosong">${
        state.hanyaTerisi
          ? 'Belum ada menu yang diisi.'
          : state.q
            ? `Tidak ada menu yang cocok dengan "${esc(state.q)}"${state.category ? ' di kategori ini' : ''}.`
            : 'Tidak ada menu di kategori ini.'
      }</p>`;

    renderChips();
    renderInfo();
  }

  /** Harga aktif outlet ini hari ini: Map<productId, harga>. */
  async function loadHarga() {
    try {
      const semua = await listHargaAktif(businessUnitId, { tanggal: state.tanggal });
      state.harga = new Map(semua.filter((h) => h.outlet_id === state.outletId).map((h) => [h.product_id, h.selling_price]));
    } catch {
      // Gagal memuat harga TIDAK dibiarkan diam. Tanpa harga di layar, staff
      // tetap bisa mengetik jumlah lalu ditolak saat menyimpan — dan
      // penolakannya akan terlihat seperti kerusakan aplikasi.
      state.harga = new Map();
      toast('Daftar harga outlet gagal dimuat. Angka harga di bawah mungkin tidak lengkap.', 'warning');
    }
  }

  async function loadSummary() {
    const box = container.querySelector('#sl-summary');
    try {
      state.summary = await getSalesSummary(state.outletId, state.tanggal);
    } catch {
      state.summary = new Map();
    }
    // Baris per TRANSAKSI, bukan agregat per menu. Menu yang sama bisa punya
    // beberapa baris (shift pagi & malam), dan menggabungkannya membuat
    // pertanyaan "yang mana yang salah ketik?" tidak bisa dijawab.
    try {
      state.baris = await listSalesHariIni(state.outletId, state.tanggal);
    } catch {
      state.baris = [];
    }

    let total = 0;
    for (const s of state.summary.values()) total += s.revenue;

    const rows = state.baris.map(
      (b) => `<tr>
        <td data-label="Menu">${esc(b.products?.name ?? '(menu terhapus)')}</td>
        <td data-label="Terjual" style="text-align:right">${formatNum(b.qty)}</td>
        <td data-label="Omzet" style="text-align:right">${formatRupiah(b.revenue)}</td>
        <td data-label="Aksi" style="white-space:nowrap">
          <button class="sl-edit" data-id="${b.id}">Edit</button>
          <button class="sl-del" data-id="${b.id}">Hapus</button>
        </td>
      </tr>`
    );

    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;max-width:560px;flex-wrap:wrap">
        <h2 style="font-size:1rem;margin:0">Rekap Penjualan ${state.tanggal === hariIni ? 'Hari Ini' : fmtDate(state.tanggal)}</h2>
        ${rows.length ? '<button id="sl-share">📤 Kirim via WhatsApp</button>' : ''}
      </div>
      ${
        rows.length
          ? `<div class="table-scroll" style="max-width:560px;margin-top:8px">
               <table class="data-table table-freeze-1 kartu-sempit">
                 <thead><tr><th>Menu</th><th>Terjual</th><th>Omzet</th><th>Aksi</th></tr></thead>
                 <tbody>${rows.join('')}</tbody>
               </table>
             </div>
             <p style="font-weight:600;margin-top:8px">Total omzet: ${formatRupiah(total)}</p>
             ${caraKerjaHtml(
               'Tentang mengubah & menghapus',
               `<p class="report-note">Salah input bisa dibetulkan di sini. <strong>Stok bahan ikut dikoreksi otomatis</strong> —
                mengurangi jumlah mengembalikan bahannya, menghapus mengembalikan seluruhnya.</p>
                <p class="report-note">Harga tidak ikut berubah walau daftar harga sudah diperbarui: yang dipakai tetap
                harga saat transaksi ini dicatat, supaya omzet hari-hari sebelumnya tidak bergeser sendiri.</p>
                <p class="report-note">Kamu hanya bisa membetulkan yang <strong>kamu catat sendiri hari ini</strong>.
                Selebihnya lewat Admin BU.</p>`
             )}`
          : '<p style="color:var(--color-text-muted)">Belum ada penjualan tercatat hari ini.</p>'
      }
    `;

    box.querySelectorAll('.sl-edit').forEach((b) =>
      b.addEventListener('click', () => bukaEdit(state.baris.find((x) => x.id === b.dataset.id)))
    );
    box.querySelectorAll('.sl-del').forEach((b) =>
      b.addEventListener('click', sekaliJalan(() => bukaHapus(state.baris.find((x) => x.id === b.dataset.id))))
    );

    box.querySelector('#sl-share')?.addEventListener('click', () => {
      const outletName = myOutlets.find((o) => o.id === state.outletId)?.name ?? '-';
      // Dikelompokkan per kategori di `rekap-wa.js` — dapur dan bar memeriksa
      // bagiannya masing-masing, bukan satu daftar abjad campur.
      const text = teksRekapWa({
        outlet: outletName,
        tanggalTeks: fmtDate(state.tanggal),
        items: menus
          .filter((m) => state.summary.has(m.id))
          .map((m) => ({
            nama: m.name,
            kategori: m.category,
            qty: state.summary.get(m.id).qty,
            revenue: state.summary.get(m.id).revenue
          }))
      });
      shareDialog({
        title: 'Kirim Rekap Penjualan',
        helper: 'Teks bisa diedit dulu sebelum dikirim ke WhatsApp/chat.',
        defaultMessage: text
      });
    });
  }

  /**
   * Perbaiki jumlah terjual satu baris.
   *
   * Harganya SENGAJA ditampilkan sebagai keterangan mati, bukan kotak isian:
   * yang boleh diperbaiki di sini hanya jumlahnya. Harga yang bisa diketik di
   * layar staff berarti omzet bisa diubah tanpa lewat daftar harga — dan
   * selisih antara omzet tercatat dan harga yang berlaku tidak akan pernah
   * bisa dijelaskan.
   */
  async function bukaEdit(baris) {
    if (!baris) return;
    const nama = baris.products?.name ?? '(menu terhapus)';

    const nilai = await formDialog({
      title: `Perbaiki — ${nama}`,
      fields: [
        {
          name: 'qty',
          label: 'Jumlah terjual',
          type: 'qty',
          required: true,
          value: baris.qty,
          help: `Harga tetap ${formatRupiah(baris.unit_price)}/porsi (harga saat transaksi ini dicatat). Stok bahan ikut dikoreksi.`
        }
      ],
      submitText: 'Simpan perbaikan'
    });
    if (!nilai) return;

    const qty = Number(nilai.qty);
    if (!(qty > 0)) {
      // Diarahkan ke Hapus, bukan disimpan sebagai nol. Baris beromzet nol yang
      // stoknya sudah terpotong adalah persis bentuk data yang dijaga sejak 0099.
      toast('Jumlah harus lebih dari 0. Kalau memang tidak jadi terjual, pakai tombol Hapus.', 'warning');
      return;
    }

    try {
      const hasil = await ubahPenjualan(baris.id, qty);
      // Dikatakan apa adanya kalau stoknya TIDAK ikut berubah. "Tersimpan" saja
      // akan membuat orang mengira bahannya sudah dikoreksi padahal menunya
      // memang tidak punya resep.
      toast(
        hasil?.stok_disesuaikan === false
          ? 'Jumlah diperbarui. Menu ini tidak punya resep, jadi stok bahan tidak ikut berubah.'
          : 'Jumlah diperbarui. Stok bahan ikut dikoreksi.',
        'success'
      );
      await loadSummary();
    } catch (error) {
      toast(error.message ?? 'Gagal memperbaiki penjualan.', 'error');
    }
  }

  /** Hapus satu baris penjualan. Stok bahannya dikembalikan lebih dulu. */
  async function bukaHapus(baris) {
    if (!baris) return;
    const nama = baris.products?.name ?? '(menu terhapus)';

    const ok = await confirmDialog({
      title: `Hapus penjualan ${nama}?`,
      message:
        `${formatNum(baris.qty)} porsi — ${formatRupiah(baris.revenue)}.\n\n` +
        'Stok bahan yang terpakai akan DIKEMBALIKAN, dan baris ini hilang permanen dari catatan penjualan.',
      confirmText: 'Hapus & kembalikan stok',
      danger: true
    });
    if (!ok) return;

    try {
      const hasil = await hapusPenjualan(baris.id);
      toast(
        hasil?.stok_dikembalikan === false
          ? 'Penjualan dihapus. Menu ini tidak punya resep, jadi tidak ada stok yang dikembalikan.'
          : 'Penjualan dihapus. Stok bahan dikembalikan.',
        'success'
      );
      await loadSummary();
    } catch (error) {
      toast(error.message ?? 'Gagal menghapus penjualan.', 'error');
    }
  }

  outletSel.addEventListener('change', async () => {
    // ISIAN TIDAK BOLEH IKUT BERPINDAH OUTLET DIAM-DIAM.
    //
    // Kalau dibiarkan, staff yang mengisi untuk Serpong lalu berganti ke Sentul
    // sekadar mengecek sesuatu akan menekan Simpan dengan angka Serpong yang
    // masih menempel — dan penjualannya tercatat di outlet yang salah. Stok
    // outlet yang salah ikut terpotong, dan koreksinya harus lewat admin.
    const terisi = [...state.qty.values()].filter((q) => q > 0).length;
    if (terisi) {
      const lama = myOutlets.find((o) => o.id === state.outletId)?.name ?? 'outlet sebelumnya';
      const ok = await confirmDialog({
        title: 'Pindah outlet?',
        message: `${terisi} menu sudah diisi untuk ${lama}. Isiannya akan dikosongkan supaya tidak tercatat di outlet yang keliru.`,
        confirmText: 'Pindah & kosongkan'
      });
      if (!ok) {
        outletSel.value = state.outletId; // kembalikan pilihannya
        return;
      }
      state.qty.clear();
    }

    state.outletId = outletSel.value;
    // DAFTAR MENUNYA IKUT BERGANTI, bukan cuma harganya.
    //
    // Menu bisa dibatasi ke outlet tertentu (0115). Tanpa baris ini, layarnya
    // tetap menampilkan menu milik outlet sebelumnya — dan karena harganya
    // ikut berubah, hasilnya adalah menu outlet lama dengan harga outlet baru:
    // tampilan yang tidak pernah benar untuk outlet mana pun.
    await loadMenuAktif();
    // Harga menempel pada OUTLET, jadi berganti outlet berarti seluruh kolom
    // harga berubah. Tanpa ini, layarnya menampilkan harga outlet sebelumnya.
    await loadHarga();
    // Baris konteks menyebut nama outletnya — tanpa ini, layarnya menampilkan
    // menu & harga outlet baru dengan nama outlet lama di barisnya.
    renderKonteks();
    renderRows();
    await loadSummary();
  });
  // =====================================================================
  // TANGGAL
  // =====================================================================
  const tglInput = container.querySelector('#sl-tanggal');

  /**
   * Tanda "ini BUKAN hari ini", di dua tempat sekaligus.
   *
   * Satu kotak tanggal di antara dua dropdown terlalu mudah terlewat — apalagi
   * di layar yang dipakai sambil menutup shift. Yang tidak terlewat adalah
   * tombol yang bunyinya berubah tepat sebelum ditekan, dan kotak merah di
   * atasnya.
   *
   * Dipanggil juga saat tanggalnya kembali ke hari ini, supaya tandanya
   * benar-benar hilang: peringatan yang tertinggal di layar lebih berbahaya
   * daripada tidak ada peringatan, karena yang berikutnya akan diabaikan.
   */
  function renderTanggal() {
    const kotak = container.querySelector('#sl-tgl-warning');
    const tombol = container.querySelector('#sl-save');
    const pesan = pesanTanggal(hariIni, state.tanggal);
    if (!pesan) {
      kotak.innerHTML = '';
      tombol.textContent = 'Simpan Penjualan';
      return;
    }
    kotak.innerHTML = `
      <div class="draft-ganda" style="margin-top:8px">
        Tanggalnya <strong>${esc(fmtDate(state.tanggal))}</strong> — ${esc(pesan)}
      </div>`;
    tombol.textContent = `Simpan Penjualan ${fmtDate(state.tanggal)}`;
  }

  tglInput.addEventListener('change', async () => {
    const pilih = tglInput.value;
    // Batasnya ditegakkan DI SINI juga, bukan cuma lewat atribut min/max.
    // `min`/`max` pada input tanggal menghalangi pemilih bawaan, dan tidak
    // menghalangi apa pun yang diketik langsung atau dikirim peramban lama.
    const izin = bolehPilihTanggal(hariIni, pilih);
    if (!izin.boleh) {
      tglInput.value = state.tanggal;
      toast(izin.alasan, 'warning');
      return;
    }
    if (pilih === state.tanggal) return;

    // ISIAN TIDAK IKUT BERPINDAH TANGGAL DIAM-DIAM — alasannya sama persis
    // dengan berganti outlet di atas: angka yang masih menempel akan mendarat
    // di tanggal yang tidak dimaksudkan, dan stoknya ikut terpotong di sana.
    const terisi = [...state.qty.values()].filter((q) => q > 0).length;
    if (terisi) {
      const ok = await confirmDialog({
        title: 'Pindah tanggal?',
        message: `${terisi} menu sudah diisi untuk ${fmtDate(state.tanggal)}. Isiannya akan dikosongkan supaya tidak tercatat di tanggal yang keliru.`,
        confirmText: 'Pindah & kosongkan'
      });
      if (!ok) {
        tglInput.value = state.tanggal;
        return;
      }
      state.qty.clear();
    }

    state.tanggal = pilih;
    // Harga menempel pada TANGGAL juga, bukan cuma outlet (0096): harga yang
    // baru berlaku hari ini tidak boleh dipakai untuk penjualan tiga hari lalu.
    await loadHarga();
    renderTanggal();
    renderKonteks();
    renderRows();
    await loadSummary();
  });

  // Chip disadap lewat SATU pendengar di wadahnya, bukan satu per tombol:
  // chip digambar ulang tiap kali jumlah isian berubah (label "Terisi · N"),
  // dan pendengar per-tombol akan ikut hilang bersama gambar sebelumnya.
  catSel.addEventListener('click', (e) => {
    const chip = e.target.closest('.pj-chip');
    if (!chip) return;
    if (chip.dataset.terisi) {
      state.hanyaTerisi = !state.hanyaTerisi;
    } else {
      state.hanyaTerisi = false;
      state.category = chip.dataset.kat ?? '';
    }
    renderRows();
  });

  // Ditunda 250 ms. Menggambar ulang tiap ketukan pada BU dengan ratusan menu
  // membuat pengetikan tersendat di ponsel — dan tabel yang digambar ulang di
  // tengah ketikan juga mencuri fokus dari kotak pencariannya.
  let timerCari;
  cariInput.addEventListener('input', () => {
    clearTimeout(timerCari);
    timerCari = setTimeout(() => {
      state.q = cariInput.value.trim();
      renderRows();
    }, 250);
  });

  // Enter di kotak pencarian JANGAN mengirim apa pun. Di ponsel, tombol Enter
  // berlabel "cari" berada tepat di tempat orang menekannya secara refleks —
  // dan form submit yang tidak sengaja di layar ini berarti penjualan tercatat.
  cariInput.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    clearTimeout(timerCari);
    state.q = cariInput.value.trim();
    renderRows();
    cariInput.blur(); // tutup papan ketik supaya daftarnya langsung terlihat
  });

  // Isian disimpan ke ingatan lewat SATU pendengar di tabelnya, bukan satu per
  // baris. Baris digambar ulang tiap kali saringan berubah, dan pendengar
  // per-baris akan ikut hilang bersamanya — hanya baris hasil gambar terakhir
  // yang masih merekam, dan sisanya diam-diam berhenti.
  container.querySelector('#sl-rows').addEventListener('input', (e) => {
    const inp = e.target.closest('.sl-qty');
    if (!inp) return;
    const n = Number(inp.value);
    // Kotak yang dikosongkan berarti "batal", bukan nol — entrinya dibuang
    // supaya tidak ikut terhitung sebagai menu yang sudah diisi.
    if (inp.value === '' || !Number.isFinite(n) || n <= 0) state.qty.delete(inp.dataset.id);
    else state.qty.set(inp.dataset.id, n);
    tandaiBaris(inp);
    renderChips();
    renderInfo();
  });

  /**
   * Tombol − dan +.
   *
   * MENGUBAH `state.qty` DULU, kotaknya belakangan — urutannya sengaja sama
   * dengan jalur ketik di atas, supaya cuma ada satu tempat yang memutuskan
   * apa arti "kosong". Kalau tombolnya menulis ke kotak lalu memicu `input`,
   * dua jalur berbeda akan menafsirkan nol dengan caranya masing-masing.
   *
   * Barisnya ditandai di tempat, TIDAK menggambar ulang seluruh daftar:
   * menggambar ulang pada tiap ketukan + membuat tombol yang baru saja
   * disentuh hilang dari bawah jari — dan pada daftar 200 menu, tersendat.
   */
  container.querySelector('#sl-rows').addEventListener('click', (e) => {
    const tbl = e.target.closest('.pj-kurang, .pj-tambah');
    if (!tbl) return;
    const id = tbl.dataset.id;
    const kotak = container.querySelector(`.sl-qty[data-id="${id}"]`);
    const sekarang = state.qty.get(id) ?? 0;
    const baru = tbl.classList.contains('pj-tambah') ? sekarang + 1 : sekarang - 1;
    if (baru <= 0) state.qty.delete(id);
    else state.qty.set(id, baru);
    if (kotak) {
      kotak.value = baru > 0 ? String(baru) : '';
      tandaiBaris(kotak);
    }
    renderChips();
    renderInfo();
  });

  /** Garis warna di sisi kiri baris yang sudah diisi. */
  function tandaiBaris(inp) {
    inp.closest('.pj-baris')?.classList.toggle('terisi', state.qty.has(inp.dataset.id));
  }

  /**
   * Katakan menu mana yang TIDAK memotong stok.
   *
   * Dibaca dengan sangat hati-hati karena PWA ini ter-cache di HP staff: layar
   * versi baru bisa berjalan melawan database yang BELUM dimigrasi 0108, dan
   * saat itu kedua kunci ini tidak ada sama sekali. `Array.isArray` menangkap
   * itu tanpa menampilkan apa pun — diam adalah perilaku lama, dan perilaku
   * lama lebih baik daripada pesan salah.
   */
  function laporkanStokTakBergerak(hasil) {
    const tanpa = Array.isArray(hasil?.tanpa_resep) ? hasil.tanpa_resep : [];
    const kosong = Array.isArray(hasil?.resep_kosong) ? hasil.resep_kosong : [];
    if (!tanpa.length && !kosong.length) return;

    const bagian = [];
    if (tanpa.length) {
      bagian.push(`${tanpa.join(', ')} belum punya resep`);
    }
    if (kosong.length) {
      // Dibedakan dari yang di atas karena perbaikannya berbeda — dan karena di
      // layar Admin, menu ini terlihat SUDAH punya resep. Tanpa kalimat ini,
      // orang akan membuka daftar resep, melihat namanya ada, lalu menyimpulkan
      // sistemnya yang salah.
      bagian.push(`${kosong.join(', ')} resepnya tersimpan tapi isinya kosong`);
    }

    toast(
      `Omzet tercatat, tapi stok bahan TIDAK berkurang untuk: ${bagian.join('; ')}. ` +
        'Kalau menu itu memang dibeli jadi, ini wajar. Kalau tidak, minta admin melengkapi resepnya.',
      'warning'
    );
  }

  container.querySelector('#sl-save').addEventListener('click', async (e) => {
    // DIBACA DARI INGATAN, BUKAN DARI KOTAK YANG SEDANG TERLIHAT.
    //
    // `querySelectorAll('.sl-qty')` hanya menemukan baris yang lolos saringan.
    // Membacanya dari sana berarti menu yang sudah diisi lalu tersaring keluar
    // TIDAK ikut tersimpan — penjualan hilang tanpa satu pun pesan, dan baru
    // ketahuan saat rekap tidak cocok dengan kasir.
    const items = isianTerkirim(state.qty);

    if (!items.length) {
      toast('Isi jumlah terjual dulu.', 'warning');
      return;
    }

    // ============ TANGGAL MUNDUR DIKONFIRMASI SEKALI LAGI ============
    //
    // Kotak merah dan tombol yang menyebut tanggalnya sudah ada di layar, dan
    // keduanya tetap bisa terlewat oleh orang yang sedang buru-buru menutup
    // shift. Yang tidak bisa terlewat adalah pertanyaan yang menghalangi
    // jalannya — dan pertanyaan itu hanya muncul pada keadaan yang memang
    // jarang, jadi ia tidak akan berubah jadi tombol kedua yang ditekan
    // refleks setiap hari.
    if (state.tanggal !== hariIni) {
      const ok = await confirmDialog({
        title: `Catat di ${fmtDate(state.tanggal)}?`,
        message:
          `${items.length} menu akan tercatat sebagai penjualan ${fmtDate(state.tanggal)} — BUKAN hari ini.\n\n` +
          'Stok bahannya ikut terpotong di tanggal itu. Tanggalnya tidak bisa diubah sesudah tersimpan.',
        confirmText: `Ya, catat di ${fmtDate(state.tanggal)}`
      });
      if (!ok) return;
    }

    // PENANDA DIBUAT SEKALI, DIPAKAI ULANG SAMPAI BERHASIL.
    //
    // Tombol yang dinonaktifkan tidak cukup: yang mau dicegah bukan klik ganda
    // melainkan KIRIMAN yang sampai dua kali — jaringan yang putus lalu
    // permintaannya ternyata sudah diterima server, atau staff yang menekan
    // ulang sesudah layarnya terlihat tidak merespons.
    if (!state.ref) state.ref = buatRefKiriman();

    e.target.disabled = true;
    try {
      const hasil = await recordSales({ businessUnitId, outletId: state.outletId, date: state.tanggal, items, ref: state.ref });

      // Berhasil -> penanda dibuang, siap untuk kiriman berikutnya (shift kedua).
      state.ref = null;
      // Ingatannya ikut dikosongkan, bukan hanya kotak yang terlihat. Kalau
      // hanya kotaknya yang dibersihkan, isian yang sedang tersaring keluar
      // akan tetap tersimpan di ingatan dan IKUT TERKIRIM LAGI pada penyimpanan
      // berikutnya — penjualan ganda yang tidak tertangkap penanda kiriman,
      // karena kirimannya memang berbeda.
      state.qty.clear();
      container.querySelectorAll('.sl-qty').forEach((inp) => (inp.value = ''));
      container.querySelectorAll('.pj-baris.terisi').forEach((b) => b.classList.remove('terisi'));
      // Chip "Terisi" hilang bersama isiannya. Kalau saringannya sedang aktif,
      // daftarnya akan jadi kosong tanpa penjelasan — jadi saringannya ikut
      // dilepas dan daftarnya digambar ulang.
      if (state.hanyaTerisi) {
        state.hanyaTerisi = false;
        renderRows();
      } else {
        renderChips();
        renderInfo();
      }

      toast(
        hasil?.diproses === false
          ? 'Kiriman ini sudah tersimpan sebelumnya — tidak dicatat dua kali.'
          : 'Penjualan tersimpan. Stok & omzet diperbarui.',
        'success'
      );

      // MENU YANG TERJUAL TAPI TIDAK MENGGERAKKAN STOK.
      //
      // Dilaporkan server sejak 0108. Sebelum itu, menu tanpa resep menambah
      // omzet tanpa menyentuh stok sama sekali dan layar ini tetap berkata
      // "Stok & omzet diperbarui" — kalimat yang setengahnya tidak benar.
      //
      // Ditampilkan sebagai peringatan TERPISAH, bukan menggantikan pesan
      // berhasilnya: penjualannya memang berhasil, yang perlu diketahui adalah
      // bagian yang tidak terjadi.
      laporkanStokTakBergerak(hasil);

      await loadSummary();
    } catch (error) {
      const pesan = error.message ?? 'Gagal menyimpan penjualan.';

      // DUA JENIS KEGAGALAN, DUA PERLAKUAN BERBEDA.
      //
      // Ditolak karena isinya (harga belum disetting) -> penanda DIBUANG.
      // Isinya akan diperbaiki, jadi kiriman berikutnya adalah kiriman yang
      // BERBEDA; mempertahankan penanda akan membuat kiriman yang sudah benar
      // ditolak sebagai duplikat.
      //
      // Gagal karena jaringan -> penanda DIPERTAHANKAN, supaya percobaan ulang
      // dikenali sebagai kiriman yang sama.
      if (/harga jual belum disetting/i.test(pesan)) state.ref = null;

      toast(pesan, 'error');
    } finally {
      e.target.disabled = false;
    }
  });

  await loadMenuAktif();
  await loadHarga();
  renderTanggal();
  renderKonteks();
  renderRows();
  await loadSummary();
}

function fmtDate(d) {
  return new Date(d + 'T00:00:00').toLocaleDateString('id-ID', { weekday: 'long', day: '2-digit', month: 'short' });
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
