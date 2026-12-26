import { listAttendanceOutlets } from '../attendance/attendance.service.js';
import { toast, shareDialog, formDialog, confirmDialog } from '../../core/ui.js';
import { caraKerjaHtml } from '../../core/cara-kerja.js';
import { formatNum } from '../../core/format.js';
import { listProducts } from '../product/product.service.js';
import { getOutletStockMap } from '../inventory/inventory.service.js';
import { createItemPicker } from './item-picker.js';
import { bukaDialogRevisiKiriman } from './dialog-revisi-kiriman.js';
import { saringTabel } from './saring-tabel.js';
import { keadaanOrderKeCk, labelTombolDraft, pesanKeadaan, saringJenis } from './draft-outlet.js';
import { petaDraftPerOrder, keadaanOrder, ringkasOrder } from './order-draft.js';
import { ringkasCek, teksKemajuan, pengecekTerakhir, muatanCek } from './cek-kiriman.js';
import {
  buatDraftKiriman,
  ubahDraftKiriman,
  ubahDraftKirimanRinci,
  hapusDraftKiriman,
  kirimDraftKiriman,
  listDraftKiriman,
  receiveDispatch,
  simpanCekKiriman,
  listIncomingDispatches,
  getDispatchItems,
  lengkapiKeteranganKiriman,
  batalkanKiriman,
  teruskanKiriman,
  getDispatchForPdf,
  ORDER_STATUS,
  DISPATCH_STATUS,
  updateStockOrder,
  ubahDraftOrder,
  listProdukSayur,
  ambilAtauBuatDraftOrder,
  kirimDraftOrder,
  siapkanOrderJadiDraft,
  rejectStockOrder,
  cancelStockOrder,
  listIncomingOrders,
  listMyOrders,
  listMyDispatches,
  getOrderItems
} from './dispatch.service.js';
import { buildSuratJalanPDF, suratJalanWaText } from './dispatch-pdf.js';
import { susunPerubahan, susunPerubahanKiriman, pesanGabung } from './perubahan-draft.js';
import { orderSayurWaText, ringkasOrderSayur, catatanOrderSayur } from './pesan-order-sayur.js';
import { listMyOutlets, PESAN_TANPA_OUTLET } from '../../core/my-outlets.js';
import { loadingHtml, sekaliJalan } from '../../core/loading.js';
import { bukaDokumen } from './dokumen-ui.js';
import { monthRangeWIB, isoFrom, isoTo } from '../../core/dates.js';

const ORDER_BADGE = { draft: 'badge-pending', open: 'badge-pending', fulfilled: 'badge-approved', rejected: 'badge-rejected', cancelled: 'badge-cancelled' };

export async function renderDispatchPage(container, { businessUnitId, outletId }) {
  container.innerHTML = loadingHtml('Memuat pengiriman…');

  // DUA daftar yang berbeda, dan bedanya penting:
  //   allOutlets = seluruh outlet BU -> dipakai sebagai TUJUAN kiriman dan untuk
  //                menerjemahkan nama outlet di riwayat. Staff outlet cabang
  //                HARUS bisa memilih Central Kitchen sebagai tujuan order,
  //                padahal CK itu bukan scope-nya. Kalau daftar ini ikut
  //                disaring, seluruh alur order stok mati.
  //   myOutlets  = outlet yang boleh dia WAKILI sebagai pengirim/pemilik order.
  let allOutlets, products;
  try {
    [allOutlets, products] = await Promise.all([
      listAttendanceOutlets().then((all) => all.filter((o) => o.business_unit_id === businessUnitId)),
      listProducts(businessUnitId)
    ]);
  } catch (error) {
    container.innerHTML = `<p class="error-text">Gagal memuat: ${error.message ?? error}</p>`;
    return;
  }
  if (!allOutlets.length) {
    container.innerHTML = `<h1>Pengiriman</h1><p>Belum ada outlet di BU ini.</p>`;
    return;
  }

  // Order & pengiriman BAHAN: menu (produk jadi) sengaja tidak ditampilkan
  // supaya tidak membingungkan staff.
  const stockProducts = products.filter((p) => p.is_active !== false && p.product_type !== 'finished');
  // DAFTAR BAHAN SAYUR DIAMBIL DARI SERVER, BUKAN DISARING DI SINI.
  //
  // Saringannya ("kategori Bahan Kitchen, sub-kategori fresh food") memang bisa
  // ditulis dalam satu baris filter di layar — dan itu akan membuat daftar
  // sub-kategorinya hardcode, persis yang diminta untuk TIDAK terjadi. Admin BU
  // yang menambah sub-kategori "sayur beku" lalu tidak melihat apa pun berubah
  // adalah setelan yang berpura-pura bekerja.
  //
  // `produk_sayur()` (0197) membacanya dari `order_sayur_subkategori`, jadi
  // satu-satunya sumber kebenarannya ada di database — dan trigger di sisi
  // server menolak bahan di luar daftar itu walau layarnya ditembus.
  let cacheProdukSayur = null;
  async function produkSayur() {
    if (!cacheProdukSayur) cacheProdukSayur = await listProdukSayur(businessUnitId);
    return cacheProdukSayur;
  }
  const outletsById = new Map(allOutlets.map((o) => [o.id, o]));
  const ckOutlets = allOutlets.filter((o) => o.outlet_role === 'central_kitchen');
  const myOutlets = await listMyOutlets(businessUnitId, allOutlets);
  if (!myOutlets.length) {
    container.innerHTML = `<h1>Pengiriman</h1><p style="color:var(--color-text-muted)">${PESAN_TANPA_OUTLET}</p>`;
    return;
  }
  const state = {
    outletId: myOutlets.some((o) => o.id === outletId) ? outletId : myOutlets[0].id,
    tab: null,
    stockMap: new Map(),
    // Nomor draft yang harus langsung terbuka saat tab Draft digambar. Dititipkan
    // lewat `state` karena yang menyalakannya (tab Order Masuk) dan yang
    // memakainya (tab Draft) adalah dua penggambaran yang berbeda.
    fokusDraft: null
  };

  container.innerHTML = `
    <h1>Pengiriman</h1>
    <div class="field" style="max-width:280px"><label>Outlet saya</label>
      <select id="disp-outlet">${myOutlets
        .map((o) => `<option value="${o.id}"${o.id === state.outletId ? ' selected' : ''}>${esc(o.name)}${o.outlet_role === 'central_kitchen' ? ' (CK)' : ''}</option>`)
        .join('')}</select>
    </div>
    <section class="incoming-highlight" id="disp-incoming-box"></section>
    <div class="tab-bar group-tabs" id="disp-tabs"></div>
    <div id="disp-tab-content" class="fade-in"></div>
  `;

  const tabBar = container.querySelector('#disp-tabs');
  const contentBox = container.querySelector('#disp-tab-content');

  container.querySelector('#disp-outlet').addEventListener('change', async (e) => {
    state.outletId = e.target.value;
    state.tab = null;
    await loadStock();
    buildTabs();
    renderIncoming();
  });

  async function loadStock() {
    try {
      state.stockMap = await getOutletStockMap(businessUnitId, state.outletId);
    } catch {
      state.stockMap = new Map();
    }
  }

  function tabsFor() {
    const outlet = outletsById.get(state.outletId);
    const isCK = outlet?.outlet_role === 'central_kitchen';
    // Tab "Riwayat & Dokumen" ada di KEDUA peran outlet. Pertanyaan yang
    // dijawabnya sama di mana pun: "dokumen nomor sekian isinya apa, dan mana
    // salinannya" — dan itu tidak bergantung pada siapa yang mengirim.
    const riwayat = { key: 'docs', label: '📄 Riwayat & Dokumen', render: renderDokumenTab };
    return isCK
      ? [
          { key: 'orders-in', label: '📥 Order Masuk', render: renderIncomingOrders },
          // Draft duduk PERSIS di antara "order masuk" dan "kirim", karena di
          // situlah tempatnya dalam alur: order disiapkan jadi draft H-1, lalu
          // besoknya draft itu yang dibuka dan dikirim.
          { key: 'drafts', label: '📝 Draft Surat Jalan', render: renderDrafts },
          { key: 'send', label: '🚚 Kirim ke Outlet', render: renderSend },
          riwayat
        ]
      : [
          { key: 'order', label: '🧾 Order ke CK', render: renderOrderTab },
          { key: 'transfer', label: '🔁 Transfer / Retur', render: renderSend },
          // TAB INI SEMPAT TIDAK ADA, DAN ITU MENELAN BARANG.
          //
          // Tombol "Kirim & Buat Surat Jalan" di tab Transfer/Retur memanggil
          // `buatDraftKiriman()` — sama seperti sisi CK. Drafnya benar-benar
          // tersimpan (`buat_draft_kiriman` memakai `has_outlet_scope`, tidak
          // peduli peran outletnya), lalu layar menyetel `state.tab = 'drafts'`
          // yang di sini TIDAK ADA, dan `buildTabs()` melemparnya balik ke tab
          // pertama tanpa sepatah kata pun.
          //
          // Hasilnya: staff melihat "Draft dibuat, kirim dari tab Draft",
          // mendarat di "Order ke CK", dan drafnya tidak muncul di mana pun —
          // Riwayat pun mengecualikan draft (`.neq('status','draft')`).
          // Barangnya sudah diserahkan secara fisik sementara sistem masih
          // mencatatnya di outlet asal, tanpa satu pun error.
          { key: 'drafts', label: '📝 Draft Kiriman', render: renderDrafts },
          riwayat
        ];
  }

  function buildTabs() {
    const tabs = tabsFor();

    // PENGALIHAN INI HARUS BERSUARA.
    //
    // Baris ini ada karena peran outlet bisa berganti sementara `state.tab`
    // masih menyimpan tab lama — pengalihannya sendiri benar. Yang salah
    // adalah DIAMNYA: ketika tab 'drafts' tidak ada di sisi outlet, kode yang
    // memintanya tetap "berhasil", layarnya pindah ke tempat lain, dan tidak
    // ada apa pun yang menghubungkan keduanya. Bug itu bertahan sampai ada
    // yang menyadari barangnya tidak pernah sampai.
    //
    // Sekarang ia mengaku. Bukan ke pengguna — mereka tidak bisa berbuat apa
    // pun soal ini — melainkan ke console, supaya jejaknya ada saat ditelusuri.
    if (!tabs.some((t) => t.key === state.tab)) {
      console.warn(
        `[dispatch] tab "${state.tab}" tidak tersedia untuk outlet ini; dialihkan ke "${tabs[0].key}". ` +
          'Kalau ini terjadi sesudah sebuah tombol ditekan, kemungkinan besar tombol itu menunjuk tab yang tidak ada.'
      );
      state.tab = tabs[0].key;
    }
    tabBar.innerHTML = tabs
      .map((t) => `<button class="tab-btn ${t.key === state.tab ? 'active' : ''}" data-dtab="${t.key}">${t.label}</button>`)
      .join('');
    tabBar.querySelectorAll('[data-dtab]').forEach((btn) =>
      btn.addEventListener('click', () => {
        state.tab = btn.dataset.dtab;
        buildTabs();
      })
    );
    showTab();
  }

  async function showTab() {
    const tab = tabsFor().find((t) => t.key === state.tab);
    if (!tab) return;
    contentBox.classList.remove('fade-in');
    void contentBox.offsetWidth;
    contentBox.classList.add('fade-in');
    contentBox.innerHTML = loadingHtml('Memuat…');
    try {
      await tab.render(contentBox);
    } catch (error) {
      contentBox.innerHTML = `<p class="error-text">${error?.message ?? error}</p>`;
    }
  }

  // ---- Tab: Riwayat & Dokumen ----

  const rentang = monthRangeWIB();
  const stateDok = { from: rentang.from, to: rentang.to };

  /**
   * Riwayat order & pengiriman outlet ini, disaring rentang tanggal.
   *
   * Bawaannya tanggal 1 bulan berjalan sampai hari ini — sama dengan modul
   * laporan lain, dan menoleh KE BELAKANG karena yang ditelusuri di sini memang
   * dokumen yang sudah terjadi.
   */
  async function renderDokumenTab(box) {
    box.innerHTML = `
      <div class="inline-card" style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end">
        <div class="field" style="margin:0;max-width:165px"><label>Dari tanggal</label>
          <input type="date" id="dok-from" value="${stateDok.from}" /></div>
        <div class="field" style="margin:0;max-width:165px"><label>Sampai tanggal</label>
          <input type="date" id="dok-to" value="${stateDok.to}" /></div>
      </div>
      <p style="font-size:0.82rem;color:var(--color-text-muted);margin:10px 0 0">
        Ketuk nomor dokumen untuk melihat isinya dan mengunduhnya (PDF / Excel).
      </p>
      <div id="dok-hasil"></div>
    `;
    const muat = async () => {
      const hasil = box.querySelector('#dok-hasil');
      hasil.innerHTML = loadingHtml('Memuat dokumen…', { baris: 5 });
      const [orders, kiriman] = await Promise.all([
        listMyOrders([state.outletId], { dateFrom: isoFrom(stateDok.from), dateTo: isoTo(stateDok.to) }).catch(() => []),
        listMyDispatches([state.outletId], { dateFrom: isoFrom(stateDok.from), dateTo: isoTo(stateDok.to) }).catch(() => [])
      ]);
      hasil.innerHTML = `
        <h3 style="font-size:0.95rem;margin:16px 0 6px">Order (${orders.length})</h3>
        <div class="table-scroll"><table class="data-table table-freeze-1 kartu-sempit">
          <thead><tr><th>No. Order</th><th>Ke</th><th>Waktu</th><th>Status</th></tr></thead>
          <tbody>${
            orders
              .map(
                (o) => `<tr>
                  <td data-label="No. Order"><button class="btn-dok" data-jenis="order" data-id="${o.id}"
                    style="font-family:ui-monospace,Menlo,monospace;font-size:0.8rem">${esc(o.code ?? '(tanpa nomor)')}</button></td>
                  <td data-label="Ke">${esc(o.to_outlet?.name ?? '-')}</td>
                  <td style="font-size:0.8rem" data-label="Waktu">${fmtDateTime(o.created_at)}</td>
                  <td data-label="Status"><span class="badge ${ORDER_BADGE[o.status] ?? ''}">${ORDER_STATUS[o.status] ?? o.status}</span></td>
                </tr>`
              )
              .join('') || '<tr><td colspan="4">Tidak ada order pada rentang ini.</td></tr>'
          }</tbody>
        </table></div>

        <h3 style="font-size:0.95rem;margin:18px 0 6px">Pengiriman (${kiriman.length})</h3>
        ${caraKerjaHtml(
          'Salah alamat — dibatalkan atau diteruskan?',
          `<p class="report-note">Selama <strong>belum diterima</strong>, kirimannya bisa <strong>dibatalkan</strong> —
           stoknya belum bergerak.</p>
           <p class="report-note">Kalau <strong>sudah diterima</strong>, barangnya sungguhan ada di sana: pakai
           <strong>Teruskan</strong> supaya berpindah ke tujuan yang benar dengan surat jalan sendiri.</p>`
        )}
        <div class="table-scroll"><table class="data-table table-freeze-1 kartu-sempit">
          <thead><tr><th>No. Surat Jalan</th><th>Dari</th><th>Ke</th><th>Waktu</th><th>Status</th><th>Aksi</th></tr></thead>
          <tbody>${
            kiriman
              .map(
                (d) => `<tr>
                  <td data-label="No. Surat Jalan"><button class="btn-dok" data-jenis="dispatch" data-id="${d.id}"
                    style="font-family:ui-monospace,Menlo,monospace;font-size:0.8rem">${esc(d.code ?? '(tanpa nomor)')}</button></td>
                  <td data-label="Dari">${esc(d.from_outlet?.name ?? '-')}</td>
                  <td data-label="Ke">${esc(d.to_outlet?.name ?? '-')}</td>
                  <td style="font-size:0.8rem" data-label="Waktu">${fmtDateTime(d.created_at)}</td>
                  <td data-label="Status">${esc(DISPATCH_STATUS[d.status] ?? d.status)}${
                    d.received_at ? `<div style="font-size:0.74rem;color:var(--color-text-muted)">diterima ${fmtDateTime(d.received_at)}</div>` : ''
                  }${
                    d.alasan_batal ? `<div style="font-size:0.74rem;color:var(--color-danger)">${esc(d.alasan_batal)}</div>` : ''
                  }</td>
                  <td data-label="Aksi">${
                    // TIGA KEADAAN, TIGA JAWABAN YANG BERBEDA (0133).
                    //
                    // Tombol yang salah di keadaan yang salah akan ditolak
                    // server sesudah orangnya mengisi dialog — pekerjaannya
                    // terbuang, dan penolakannya terbaca seperti kerusakan.
                    d.status === 'sent'
                      ? `<button class="btn-danger btn-batal-kiriman" data-id="${d.id}" data-code="${esc(d.code ?? '')}"
                           data-ke="${esc(d.to_outlet?.name ?? '')}">Batalkan</button>`
                      : // SEJAK 0165 "diterima" punya DUA tombol, dan syaratnya
                        // berbeda:
                        //
                        //   Teruskan  hanya outlet yang MEMEGANG barangnya
                        //   Revisi    CK maupun outlet tujuan — yang salah
                        //             ketik biasanya yang mengetik
                        //
                        // Keduanya ditulis sebagai satu ungkapan utuh, bukan
                        // dipecah jadi potongan bersyarat. Bentuk pecahnya
                        // sempat dipakai dan membuat `audit-kiriman-salah-alamat`
                        // serta sabotase 0133 kehilangan sasarannya — penjaga
                        // yang diam-diam berhenti menjaga, bukan yang berbunyi.
                        d.status === 'received' && d.to_outlet_id === state.outletId
                        ? `<button class="btn-revisi-kiriman" data-id="${d.id}">Revisi</button>
                           <button class="btn-teruskan-kiriman" data-id="${d.id}" data-code="${esc(d.code ?? '')}"
                             data-ke="${esc(d.to_outlet?.name ?? '')}">Teruskan →</button>`
                        : d.status === 'received' && d.from_outlet_id === state.outletId
                          ? `<button class="btn-revisi-kiriman" data-id="${d.id}">Revisi</button>`
                          : '<span style="font-size:0.78rem;color:var(--color-text-muted)">—</span>'
                  }</td>
                </tr>`
              )
              .join('') || '<tr><td colspan="6">Tidak ada pengiriman pada rentang ini.</td></tr>'
          }</tbody>
        </table></div>
      `;

      // ---- Revisi SJ yang SUDAH diterima (0165) ----
      //
      // Daftar outlet yang dipegang pemakai dikirim apa adanya; aturan "boleh
      // atau tidak" ada di `revisi-kiriman.js`, dan penjaga sebenarnya di
      // database. Tiga lapis, dan yang menentukan tetap yang paling bawah.
      hasil.querySelectorAll('.btn-revisi-kiriman').forEach((btn) =>
        btn.addEventListener(
          'click',
          sekaliJalan(async () => {
            const sj = kiriman.find((x) => x.id === btn.dataset.id);
            if (!sj) return toast('Kirimannya tidak ketemu lagi — muat ulang halaman.', 'warning');
            // Daftar barang dimuat SAAT dibutuhkan, bukan di awal layar.
            // Layar Dokumen dibuka jauh lebih sering untuk melihat PDF
            // daripada untuk merevisi, dan memuat seluruh master produk tiap
            // kali membukanya adalah ongkos yang dibayar semua orang untuk
            // sesuatu yang dipakai sesekali.
            let produk = [];
            try {
              produk = await listProducts(businessUnitId);
            } catch {
              // Gagal memuat master produk TIDAK boleh menutup dialognya:
              // yang hilang cuma kemampuan menambah barang baru, sedangkan
              // membetulkan jumlah diterima — alasan paling sering orang
              // membukanya — tetap bisa.
            }
            await bukaDialogRevisiKiriman({
              sj,
              outletSaya: [state.outletId],
              produk,
              // Jejak revisi membawa `by_nama` dari database (0165), jadi
              // tidak ada peta nama yang perlu disiapkan di sini.
              onSelesai: muat
            });
          })
        )
      );

      // ---- Batalkan kiriman yang belum diterima ----
      hasil.querySelectorAll('.btn-batal-kiriman').forEach((btn) =>
        btn.addEventListener(
          'click',
          sekaliJalan(async () => {
            const isian = await formDialog({
              title: `Batalkan kiriman ${btn.dataset.code}?`,
              description:
                `Kiriman ini ke ${btn.dataset.ke} dan belum diterima, jadi stoknya belum bergerak sama sekali — ` +
                'pembatalannya bersih.\n\nNomor surat jalannya tetap ada di riwayat, ditandai dibatalkan beserta alasanmu.',
              fields: [
                { name: 'alasan', label: 'Alasan pembatalan', type: 'text', value: '', placeholder: 'mis. salah outlet, harusnya retur ke CK' }
              ],
              submitText: 'Ya, batalkan kiriman',
              danger: true
            });
            if (!isian) return;
            if (!String(isian.alasan ?? '').trim()) {
              toast('Sebutkan alasan pembatalannya.', 'warning');
              return;
            }
            try {
              await batalkanKiriman(btn.dataset.id, isian.alasan);
              toast(`Kiriman ${btn.dataset.code} dibatalkan. Buat surat jalan baru ke tujuan yang benar.`, 'success');
            } catch (e) {
              toast(e.message ?? 'Gagal membatalkan kiriman.', 'error');
              return;
            }
            muat();
          })
        )
      );

      // ---- Teruskan kiriman yang sudah terlanjur diterima ----
      hasil.querySelectorAll('.btn-teruskan-kiriman').forEach((btn) =>
        btn.addEventListener(
          'click',
          sekaliJalan(async () => {
            // Tujuannya outlet mana pun SELAIN tempat barangnya sekarang.
            const pilihan = allOutlets.filter((o) => o.id !== state.outletId).map((o) => ({ value: o.id, label: o.name }));
            if (!pilihan.length) {
              toast('Tidak ada outlet tujuan lain di BU ini.', 'warning');
              return;
            }
            const isian = await formDialog({
              title: `Teruskan ${btn.dataset.code} ke tujuan yang benar`,
              description:
                `Barangnya sungguhan ada di ${btn.dataset.ke} sekarang, jadi ini BUKAN pembatalan — ` +
                'akan dibuat surat jalan BARU dari sini ke tujuan yang benar, sebanyak yang benar-benar diterima.\n\n' +
                'Bentuknya draft: periksa isinya, lalu tekan Kirim saat barangnya sudah siap diangkut.',
              fields: [
                { name: 'tujuan', label: 'Tujuan yang benar', type: 'select', options: pilihan, value: pilihan[0].value },
                { name: 'alasan', label: 'Alasan (opsional)', type: 'text', value: '', placeholder: 'mis. harusnya retur ke CK' }
              ],
              submitText: 'Buat surat jalan koreksi'
            });
            if (!isian) return;
            try {
              const draftBaru = await teruskanKiriman(btn.dataset.id, isian.tujuan, isian.alasan);
              toast('Draft surat jalan koreksi dibuat. Periksa isinya di tab Draft, lalu kirim.', 'success');
              state.fokusDraft = draftBaru ?? null;
              state.tab = 'drafts';
              buildTabs();
            } catch (e) {
              toast(e.message ?? 'Gagal membuat kiriman koreksi.', 'error');
            }
          })
        )
      );
      // Staff App: TANPA nilai rupiah. Surat jalan yang dipegang kurir tidak
      // perlu memuat modal.
      hasil.querySelectorAll('.btn-dok').forEach((btn) =>
        btn.addEventListener(
          'click',
          sekaliJalan(() => bukaDokumen({ jenis: btn.dataset.jenis, id: btn.dataset.id, businessUnitId, denganNilai: false }))
        )
      );
    };
    box.querySelector('#dok-from').addEventListener('change', (e) => {
      stateDok.from = e.target.value;
      muat();
    });
    box.querySelector('#dok-to').addEventListener('change', (e) => {
      stateDok.to = e.target.value;
      muat();
    });
    await muat();
  }

  /**
   * Tombol "Kirim via WhatsApp" — HANYA pada order jenis sayur.
   *
   * Di order reguler tombol ini tidak punya penerima: barangnya diambil dari
   * stok CK, tidak ada supplier yang perlu dikabari. Tombol yang muncul di
   * mana-mana lalu menghasilkan teks yang tidak ada gunanya akan membuat yang
   * di order sayur ikut tidak dipercaya.
   *
   * Muncul di SEMUA status, bukan cuma draft. Yang meneruskannya ke supplier
   * adalah CK sesudah ordernya dikirim — kalau tombolnya hilang begitu
   * statusnya berpindah, justru hilang tepat saat dipakai.
   */
  function tombolWaSayur(o) {
    if (o?.jenis !== 'sayur') return '';
    return `<button class="btn-wa-sayur" data-id="${o.id}" data-code="${esc(o.code ?? '')}"
      data-outlet="${esc(o.from_outlet?.name ?? o.to_outlet?.name ?? '')}"
      data-tanggal="${esc(o.created_at ?? '')}" data-catatan="${esc(o.notes ?? '')}">📲 Kirim via WhatsApp</button>`;
  }

  /**
   * Buka dialog bagikan dengan teks order sayur.
   *
   * Isinya diambil ULANG dari server saat tombolnya ditekan, bukan dari daftar
   * yang sedang tergambar: antara layar dimuat dan tombol ditekan, rekan di HP
   * lain bisa menambah barang — dan teks yang kurang satu baris akan sampai ke
   * supplier tanpa ada yang tahu ada yang hilang.
   */
  async function bukaWaSayur(btn) {
    let items;
    try {
      items = await getOrderItems(btn.dataset.id);
    } catch (error) {
      toast(error.message ?? 'Gagal memuat isi order.', 'error');
      return;
    }
    const baris = items.map((it) => ({
      nama: it.products?.name,
      qty: it.qty,
      satuan: it.products?.base_unit,
      catatan: it.keterangan
    }));
    const ringkas = ringkasOrderSayur(baris);
    const peringatan = catatanOrderSayur(ringkas);
    const teks = orderSayurWaText({
      kode: btn.dataset.code,
      outlet: btn.dataset.outlet,
      tanggal: btn.dataset.tanggal ? fmtDateTime(btn.dataset.tanggal) : '',
      catatan: btn.dataset.catatan,
      items: baris
    });
    await shareDialog({
      title: `Order Sayur ${btn.dataset.code || ''}`.trim(),
      // Peringatannya DI SINI, sebelum teksnya berangkat — bukan di layar
      // sebelumnya. Satuan yang hilang baru ketahuan salah saat barangnya
      // sampai, sudah dibeli dan sudah dibayar.
      helper: [`${ringkas.item} barang.`, ...peringatan].join(' '),
      defaultMessage: teks
    });
  }

  // ---- Tab: Order ke Central Kitchen (outlet non-CK) ----
  async function renderOrderTab(box) {
    const outlet = outletsById.get(state.outletId);
    const servedCk = outlet?.served_by_outlet_id ? outletsById.get(outlet.served_by_outlet_id) : null;
    const ckChoices = servedCk ? [servedCk] : ckOutlets;
    const myOrders = await listMyOrders([state.outletId]).catch(() => []);

    // KEADAAN DRAFT DIBACA DULU, SEBELUM APA PUN DIGAMBAR.
    //
    // Jaminan "satu draft per outlet" sudah ada di database sejak 0111 (unique
    // index parsial + `buat_atau_ambil_draft_order`), jadi dua nomor draft
    // sekaligus memang tidak mungkin. Yang tidak ada adalah TANDANYA di layar:
    // staff B menekan tombol "Buka / Buat", mendapat draft milik staff A yang
    // sudah berisi setengah pesanan, dan tidak ada apa pun yang mengatakan itu
    // bukan daftar kosong miliknya sendiri.
    //
    // Jaminan yang bekerja diam-diam tetap terasa seperti tidak ada.
    // DIHITUNG PER JENIS, bukan dari seluruh daftar.
    //
    // Sejak 0197 satu outlet bisa punya dua dokumen berjalan sekaligus —
    // reguler dan sayur. Memberi `myOrders` apa adanya ke sini membuat draft
    // sayur terbaca sebagai draft reguler: kartunya mengaku sudah punya draft,
    // dan tombolnya membuka dokumen yang salah.
    const keadaanOrder = keadaanOrderKeCk(saringJenis(myOrders, 'reguler'));
    // Isi draftnya diambil HANYA kalau memang ada — satu panggilan tambahan
    // untuk satu dokumen, bukan untuk seluruh daftar.
    const isiDraft = keadaanOrder.draft ? await getOrderItems(keadaanOrder.draft.id).catch(() => null) : null;
    const pesanDraft = pesanKeadaan(keadaanOrder, { jumlahBaris: isiDraft ? isiDraft.length : null });

    // Draft SAYUR dicari terpisah. `keadaanOrderKeCk` menganggap draft apa pun
    // sebagai draft order reguler; sejak 0197 keduanya hidup berdampingan, dan
    // menyatukannya akan membuat kartu reguler mengaku sudah punya draft
    // padahal yang ada cuma draft sayur.
    const keadaanSayur = keadaanOrderKeCk(saringJenis(myOrders, 'sayur'));
    const isiSayur = keadaanSayur.draft ? await getOrderItems(keadaanSayur.draft.id).catch(() => null) : null;
    const pesanSayur = pesanKeadaan(keadaanSayur, { jumlahBaris: isiSayur ? isiSayur.length : null });

    /** Order BERJALAN berjenis sama yang menghalangi draft ini dikirim, atau null. */
    const terkunciKirim = (o) =>
      myOrders.find(
        (x) =>
          x.status === 'open' &&
          (x.jenis ?? 'reguler') === (o.jenis ?? 'reguler') &&
          x.to_outlet_id === o.to_outlet_id
      ) ?? null;

    box.innerHTML = `
      <div class="inline-card" style="max-width:640px">
        <h3 style="margin-top:0">Order ke Central Kitchen</h3>
        <!-- PARAGRAF 491 HURUF DI SINI DIBONGKAR JADI TIGA.

             Isinya benar semuanya, tapi ketiganya punya waktu baca yang
             berbeda dan ditumpuk jadi satu blok setinggi tujuh baris — tepat
             di tempat tombolnya seharusnya berada.

               "siapa pun boleh menambah selama draft"  -> perlu SEKARANG,
                   jadi tetap terlihat sebagai satu baris di bawah tombol.
               "isinya terkunci sesudah Kirim ke CK"    -> itu AKIBAT, dan
                   pindah ke dialog konfirmasi tombol Kirim di dalam draft.
                   Di sana ia dibaca tepat ketika berguna.
               "satu outlet satu draft, dijaga database" -> LATAR BELAKANG,
                   turun ke "Cara kerja order ke CK" di bawah kartu.

             Yang menggantikannya di atas tombol bukan paragraf, melainkan
             kartu status draft yang sudah ada di bawah ini — ia menyebut
             nomor, pembuat dan jumlah isinya.

             (Komentar ini ada DI DALAM template literal: tidak boleh memuat
             backtick sama sekali, satu saja menutup literalnya lebih awal dan
             seluruh aplikasi gagal dimuat.) -->
        ${
          ckChoices.length
            ? `<p style="font-size:0.82rem;color:var(--color-text-muted);margin:0 0 10px">
                 Tujuan: <strong>${servedCk ? esc(servedCk.name) : 'pilih CK'}</strong>${servedCk ? ' (otomatis dari setelan outlet)' : ''}
               </p>
               ${
                 // DROPDOWN TUJUAN HILANG BEGITU DRAFTNYA ADA.
                 //
                 // Indeks unik 0111 berlaku per PASANGAN (outlet, CK):
                 //
                 //     unique (from_outlet_id, to_outlet_id) where status='draft'
                 //
                 // Jadi untuk outlet yang belum punya served_by_outlet_id di
                 // BU dengan dua CK, memilih CK yang BERBEDA menghasilkan draft
                 // kedua yang sah menurut database — dua nomor order sekaligus,
                 // persis yang hendak dicegah. Peringatan di atas tombol tidak
                 // menutup lubang itu: ia menjelaskan, tidak menghalangi.
                 //
                 // Selama masih ada draft, tujuannya BUKAN pilihan lagi. Ia
                 // tetap disebut — menghilangkannya tanpa kata akan terbaca
                 // sebagai pilihan yang hilang.
                 servedCk
                   ? ''
                   : keadaanOrder.draft
                     ? `<p style="font-size:0.82rem;color:var(--color-text-muted);margin:0 0 10px">
                          Tujuan terkunci ke <strong>${esc(keadaanOrder.draft.to_outlet?.name ?? 'CK draft ini')}</strong>,
                          mengikuti draft yang sedang berjalan. Kirim atau hapus draft itu dulu kalau mau memesan ke CK lain.
                        </p>`
                     : `<div class="field"><label>Central Kitchen tujuan</label><select id="ord-to">${ckChoices
                         .map((o) => `<option value="${o.id}">${esc(o.name)}</option>`)
                         .join('')}</select></div>`
               }
               ${
                 // PERINGATANNYA DI ATAS TOMBOL, bukan di paragraf penjelasan.
                 //
                 // Kalimat "satu outlet hanya punya satu draft" sudah ada sejak
                 // 0111 — di dalam paragraf yang dibaca sekali lalu dilewati
                 // selamanya. Yang dibutuhkan staff B adalah kalimat yang
                 // menyebut NOMOR draft yang sudah ada, siapa yang membuatnya,
                 // dan berapa isinya, tepat sebelum tombol yang akan ditekannya.
                 pesanDraft
                   ? `<div class="${
                       keadaanOrder.mode === 'ada-draft-ganda' || keadaanOrder.terkunci ? 'draft-ganda' : 'draft-ada'
                     }">${esc(pesanDraft)}</div>`
                   : ''
               }
               <!-- TOMBOLNYA MATI, bukan cuma diberi peringatan di atasnya (0199).

                    Peringatan "periksa dulu, barangnya bisa dobel" sudah
                    berdiri di tempat ini sejak 0145, dan tetap dilewati —
                    orang yang memegang daftar kebutuhan hari ini tidak punya
                    pilihan lain selain menekannya. Penjagaan sebenarnya ada di
                    database (trigger 0199); yang di sini hanya supaya
                    penolakannya datang SEBELUM orangnya mengetik seluruh
                    pesanan, bukan sesudah. -->
               <button class="primary" id="ord-buka-draft" style="max-width:320px"${
                 keadaanOrder.terkunci ? ' disabled' : ''
               }>${esc(labelTombolDraft(keadaanOrder))}</button>
               <p class="field-help" style="margin:6px 0 0">Siapa pun di outlet ini boleh menambah barang selama masih draft.</p>
               <p class="error-text" id="ord-error"></p>
               ${caraKerjaHtml(
                 'Cara kerja order ke CK',
                 `<p class="report-note">Satu outlet hanya punya <strong>satu draft</strong> per Central Kitchen tujuan —
                  dijaga database, bukan cuma kesepakatan. Kalau draftnya sudah ada, tombol di atas membukanya,
                  dan nomornya disebut di tombol itu supaya kamu tahu sebelum menekannya.</p>
                  <p class="report-note">Selama masih draft, <strong>CK belum melihatnya sama sekali</strong>. Isinya baru
                  terkunci saat ditekan <strong>Kirim ke CK</strong> di dalam draft.</p>`
               )}`
            : `<p style="color:var(--color-text-muted);font-size:0.88rem;margin:0">Belum ada Central Kitchen di BU ini.</p>`
        }
      </div>
      ${
        // ============ ORDER SAYUR: KARTU TERSENDIRI ============
        //
        // Dipisah dari order reguler, bukan dijadikan centang di dalamnya.
        // Yang dipindahkan fitur ini adalah KEPUTUSAN "mana yang dibelikan ke
        // supplier" — dari kepala orang CK ke tangan outlet yang memesannya.
        // Keputusan itu harus terlihat sebagai dokumen yang berbeda sejak
        // awal; satu centang di pojok form yang sama akan terlewat, dan
        // pemilahan kembali jatuh ke CK.
        ckChoices.length
          ? `<div class="inline-card" style="max-width:640px;margin-top:14px">
               <h3 style="margin-top:0">🥬 Order Sayur <span style="font-weight:400;font-size:0.8rem;color:var(--color-text-muted)">— dibelikan CK ke supplier</span></h3>
               <p class="field-help" style="margin:0 0 10px">
                 Untuk bahan yang <strong>dibelikan CK ke supplier</strong>, bukan diambil dari stok CK.
               </p>
               ${
                 pesanSayur
                   ? `<div class="${keadaanSayur.terkunci ? 'draft-ganda' : 'draft-ada'}">${esc(pesanSayur)}</div>`
                   : ''
               }
               <button class="primary" id="sy-buka-draft" style="max-width:320px"${
                 keadaanSayur.terkunci ? ' disabled' : ''
               }>${
                 keadaanSayur.terkunci
                   ? esc(labelTombolDraft(keadaanSayur))
                   : keadaanSayur.draft
                     ? `Buka Draft Sayur ${esc(keadaanSayur.draft.code ?? '')}`
                     : '🥬 Buat Order Sayur'
               }</button>
               <p class="error-text" id="sy-error"></p>
               ${caraKerjaHtml(
                 'Cara kerja order sayur',
                 `<p class="report-note">Dokumennya <strong>terpisah</strong> dari order reguler dan boleh berjalan
                  bersamaan — jadi CK tidak perlu lagi memilah satu daftar campuran.</p>
                  <p class="report-note">Isinya hanya bahan pada sub-kategori yang disetel Admin BU. Sesudah dikirim, CK
                  meneruskannya ke supplier lewat tombol <strong>Kirim via WhatsApp</strong>; barangnya tetap sampai ke
                  outlet lewat surat jalan CK seperti biasa.</p>`
               )}
             </div>`
          : ''
      }
      ${
        myOrders.length
          ? `<h3 style="font-size:0.95rem;margin:18px 0 8px">Order Saya</h3>
             <table class="data-table kartu-sempit">
               <thead><tr><th>No. Order</th><th>Ke</th><th>Waktu</th><th>Status</th><th>Keterangan</th><th>Aksi</th></tr></thead>
               <tbody>
                 ${myOrders
                   .map(
                     (o) => `<tr${o.status === 'draft' ? ' class="ord-draft-aktif"' : ''}>
                       <td data-label="No. Order"><button class="btn-dok-order" data-id="${o.id}" title="Lihat & unduh dokumen"
                         style="font-family:ui-monospace,Menlo,monospace;font-size:0.8rem">${esc(o.code ?? o.id.slice(0, 6))}</button></td>
                       <td data-label="Ke">${esc(o.to_outlet?.name ?? '-')}${
                         o.jenis === 'sayur'
                           ? ' <span class="badge badge-sayur" title="Dibelikan CK ke supplier">🥬 sayur</span>'
                           : ''
                       }</td>
                       <td style="font-size:0.8rem" data-label="Waktu">${fmtDateTime(o.created_at)}</td>
                       <td data-label="Status"><span class="badge ${ORDER_BADGE[o.status] ?? ''}">${ORDER_STATUS[o.status] ?? o.status}</span>
                         ${o.status === 'rejected' && o.reject_reason ? `<div style="font-size:0.74rem;color:var(--color-danger)">${esc(o.reject_reason)}</div>` : ''}</td>
                       <td style="font-size:0.78rem" data-label="Keterangan">
                         <!-- PEMBUATNYA DISEBUT, selalu.

                              Sejak 0110 order milik OUTLET: siapa pun di outlet
                              itu boleh menambah isinya. Begitu banyak tangan
                              bisa menyentuh satu order, "ini punya siapa"
                              berhenti jelas dengan sendirinya — dan orang yang
                              hendak menambah perlu tahu ia sedang menumpang
                              pada pekerjaan rekannya. -->
                         Dibuat ${esc(o.pembuat?.full_name ?? 'staff')}
                         ${
                           o.edited_at
                             ? `<br /><span class="badge badge-pending">✎</span> diubah ${esc(o.editor?.full_name ?? 'staff')} · ${fmtDateTime(o.edited_at)}`
                             : ''
                         }
                       </td>
                       <td data-label="Aksi">${
                         // TIGA KEADAAN, TIGA KUMPULAN TOMBOL YANG BERBEDA.
                         //
                         //   draft -> masih bisa disusun bersama, dan dikirim
                         //   open  -> sudah di tangan CK; isinya TERKUNCI, yang
                         //            tersisa cuma membatalkan
                         //   lain  -> sudah selesai, tidak ada yang bisa dilakukan
                         //
                         // Tombol Edit yang tetap muncul pada order yang sudah
                         // dikirim akan membuka form, orangnya mengisi, lalu
                         // ditolak server — pekerjaannya terbuang. Bug persis
                         // itu yang baru saja diperbaiki di 0110; jangan
                         // dihidupkan lagi dari sisi layar.
                         o.status === 'draft'
                           ? `<button class="btn-edit-order" data-id="${o.id}" data-code="${esc(o.code ?? '')}"
                                data-pembuat="${esc(o.pembuat?.full_name ?? '')}" data-jenis="${esc(o.jenis ?? 'reguler')}">Tambah / Edit</button>
                              ${
                                // DRAFT LAMA YANG BERDAMPINGAN DENGAN ORDER BERJALAN.
                                //
                                // Sejak 0199 keadaan ini tidak bisa lahir lagi — tapi draft yang
                                // sudah terlanjur ada sebelum migration itu tetap hidup, dan
                                // mengirimnya akan menaruh nomor KEDUA di meja CK. Trigger di
                                // database menolaknya; tombol di sini mati lebih dulu supaya
                                // penolakannya tidak datang sesudah orangnya menekan konfirmasi.
                                terkunciKirim(o)
                                  ? `<button class="primary" disabled title="Order ${esc(
                                      terkunciKirim(o)?.code ?? ''
                                    )} masih berjalan">🔒 Menunggu order sebelumnya</button>`
                                  : `<button class="primary btn-kirim-order" data-id="${o.id}" data-code="${esc(o.code ?? '')}">${
                                      o.jenis === 'sayur' ? '🥬 Kirim ke CK' : '🚚 Kirim ke CK'
                                    }</button>`
                              }
                              ${tombolWaSayur(o)}
                              <button class="btn-cancel-order" data-id="${o.id}">Hapus draft</button>`
                           : o.status === 'open'
                             ? `${tombolWaSayur(o)}<button class="btn-cancel-order" data-id="${o.id}">Batalkan</button>`
                             : tombolWaSayur(o)
                       }</td>
                     </tr>`
                   )
                   .join('')}
               </tbody>
             </table>
             <div id="ord-edit-box" style="margin-top:12px"></div>`
          : ''
      }
    `;

    box.querySelectorAll('.btn-dok-order').forEach((btn) =>
      btn.addEventListener(
        'click',
        sekaliJalan(() => bukaDokumen({ jenis: 'order', id: btn.dataset.id, businessUnitId, denganNilai: false }))
      )
    );

    box.querySelectorAll('.btn-wa-sayur').forEach((btn) =>
      btn.addEventListener('click', sekaliJalan(() => bukaWaSayur(btn)))
    );

    // ---- Tombol draft SAYUR ----
    //
    // Jalurnya sama dengan tombol order reguler di atas, termasuk
    // `jagaGulir: false` dan alasannya: panel editnya lahir di bawah tabel, dan
    // menarik layar kembali ke posisi semula membuat tombolnya terlihat rusak.
    const tombolSayur = box.querySelector('#sy-buka-draft');
    if (tombolSayur) {
      tombolSayur.addEventListener('click', sekaliJalan(async () => {
        const errorEl = box.querySelector('#sy-error');
        errorEl.textContent = '';
        // Draft sayur yang sudah hidup MENANG atas setelan — alasan yang sama
        // dengan order reguler: setelan cuma niat, draft adalah fakta.
        // Tujuannya: draft sayur yang hidup, lalu setelan outlet, lalu pilihan
        // di dropdown order reguler, baru CK pertama.
        //
        // Dropdown itu ikut dibaca supaya di BU dengan dua CK, outlet yang
        // belum punya `served_by_outlet_id` tidak diam-diam mengirim order
        // sayurnya ke CK yang BERBEDA dari yang baru saja ia pilih untuk order
        // regulernya — dua tujuan dari satu layar, tanpa satu pun kalimat yang
        // menyebutkannya.
        const toOutlet =
          keadaanSayur.draft?.to_outlet_id ??
          (servedCk ? servedCk.id : box.querySelector('#ord-to')?.value || ckChoices[0]?.id);
        if (!toOutlet) {
          errorEl.textContent = 'Pilih Central Kitchen tujuan.';
          return;
        }
        try {
          const id = await ambilAtauBuatDraftOrder({ fromOutlet: state.outletId, toOutlet, jenis: 'sayur' });
          await showTab();
          const tombolEdit = contentBox.querySelector(`.btn-edit-order[data-id="${id}"]`);
          if (tombolEdit) {
            tombolEdit.click();
          } else {
            const galat = contentBox.querySelector('#sy-error');
            if (galat) {
              galat.textContent =
                'Draft sayurnya sudah dibuat, tapi barisnya belum muncul di daftar. Tarik layar ke bawah untuk memuat ulang.';
            }
          }
        } catch (error) {
          errorEl.textContent = error.message ?? 'Gagal membuka order sayur.';
        }
      }, { jagaGulir: false }));
    }

    if (ckChoices.length) {
      // `jagaGulir: false` DI SINI ADALAH INTI PERBAIKANNYA.
      //
      // `sekaliJalan` secara bawaan MENGEMBALIKAN posisi gulir sesudah
      // handlernya selesai — dua frame kemudian, lewat `pulihkanGulir`. Itu
      // benar untuk hampir semua tombol di aplikasi ini: menyimpan satu koreksi
      // presensi tidak boleh melempar admin kembali ke baris pertama.
      //
      // Untuk tombol ini ia justru merusak satu-satunya hal yang diminta
      // tombolnya. Urutannya:
      //
      //   1. staff menekan "Buka draft OR-…" (halaman sudah tergulir, >100px)
      //   2. tab digambar ulang, panel editnya dibuka di bawah tabel
      //   3. `finally` menarik layar KEMBALI ke posisi semula
      //
      // Yang terlihat: tombolnya ditekan, dan tidak terjadi apa-apa. Panelnya
      // ada — di bawah, di luar layar, dan layarnya baru saja dipaksa menjauh
      // darinya. Tidak ada error, tidak ada yang rusak.
      //
      // Laporan lapangannya persis itu: "bila di tap dia tidak beralih ke
      // draft", "tidak bisa isi bahan untuk order".
      box.querySelector('#ord-buka-draft').addEventListener('click', sekaliJalan(async () => {
        const errorEl = box.querySelector('#ord-error');
        errorEl.textContent = '';
        // DRAFT YANG SUDAH ADA MENANG ATAS PILIHAN APA PUN.
        //
        // Urutannya sengaja menaruh draft di depan `servedCk`: kalau setelan
        // outlet baru diubah ke CK lain sementara draft lama masih berjalan,
        // menuruti setelan akan membuat nomor order KEDUA. Draft yang hidup
        // adalah fakta; setelan cuma niat.
        const toOutlet = keadaanOrder.draft?.to_outlet_id ?? (servedCk ? servedCk.id : box.querySelector('#ord-to')?.value);
        if (!toOutlet) {
          errorEl.textContent = 'Pilih Central Kitchen tujuan.';
          return;
        }
        try {
          // Server yang memutuskan apakah ini draft baru atau draft yang sudah
          // ada — TIDAK diperiksa di sini lebih dulu.
          //
          // Pemeriksaan di layar hanya melihat daftar yang termuat beberapa
          // detik lalu; rekan di HP lain bisa membuat draft di antaranya. Yang
          // menjamin cuma satu adalah unique index parsial di database.
          const id = await ambilAtauBuatDraftOrder({ fromOutlet: state.outletId, toOutlet });
          await showTab();
          // Panel editnya langsung dibuka supaya orangnya tidak perlu mencari
          // barisnya sendiri di daftar bawah.
          //
          // KEGAGALANNYA TIDAK DITELAN. Bentuk lamanya `…?.click()` — kalau
          // barisnya tidak ketemu, tidak ada klik, tidak ada pesan, tidak ada
          // apa pun. Draftnya sudah dibuat di server, tapi layar diam, dan yang
          // menekannya menyimpulkan tombolnya rusak.
          const tombolEdit = contentBox.querySelector(`.btn-edit-order[data-id="${id}"]`);
          if (tombolEdit) {
            tombolEdit.click();
          } else {
            const galat = contentBox.querySelector('#ord-error');
            if (galat) {
              galat.textContent =
                'Draftnya sudah dibuat, tapi barisnya belum muncul di daftar. Tarik layar ke bawah untuk memuat ulang.';
            }
          }
        } catch (error) {
          errorEl.textContent = error.message ?? 'Gagal membuka draft order.';
        }
      }, { jagaGulir: false }));
    }

    // Kirim draft ke CK — satu-satunya titik di mana order jadi terlihat CK.
    box.querySelectorAll('.btn-kirim-order').forEach((btn) =>
      btn.addEventListener('click', sekaliJalan(async () => {
        const ok = await confirmDialog({
          title: `Kirim ${btn.dataset.code || 'order'} ke CK?`,
          message:
            'Sesudah dikirim, isinya TIDAK bisa diubah lagi — CK sudah melihatnya dan mungkin langsung menyiapkan barangnya.\n\n' +
            'Pastikan semua divisi sudah menambahkan kebutuhannya.',
          confirmText: 'Ya, kirim'
        });
        if (!ok) return;
        try {
          await kirimDraftOrder(btn.dataset.id);
          toast('Order terkirim ke Central Kitchen.', 'success');
          showTab();
        } catch (error) {
          toast(error.message ?? 'Gagal mengirim order.', 'error');
        }
      }))
    );

    box.querySelectorAll('.btn-cancel-order').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const ok = await confirmDialog({ title: 'Batalkan order?', confirmText: 'Batalkan', danger: true });
        if (!ok) return;
        try {
          await cancelStockOrder(btn.dataset.id);
          toast('Order dibatalkan.', 'success');
          showTab();
        } catch (error) {
          toast(error.message ?? 'Gagal membatalkan order.', 'error');
        }
      })
    );

    // Edit order yang masih menunggu (nomor order tetap sama).
    //
    // Dikunci `sekaliJalan` walau ia "cuma memuat": ketukan kedua selagi
    // pemuatan berjalan membangun panel & picker KEDUA di wadah yang sama, dan
    // salinan `isiAwal` milik panel pertama ikut hidup di penangan yang sudah
    // terpasang. Selisih yang dihitung nanti bisa datang dari salinan yang
    // salah — dan tidak ada apa pun di layar yang menandakannya.
    box.querySelectorAll('.btn-edit-order').forEach((btn) =>
      btn.addEventListener(
        'click',
        sekaliJalan(async () => {
        const editBox = box.querySelector('#ord-edit-box');
        editBox.innerHTML = loadingHtml('Memuat isi order…');
        const isSayur = btn.dataset.jenis === 'sayur';
        let items;
        let produkUntukPicker = stockProducts;
        try {
          items = await getOrderItems(btn.dataset.id);
          // DAFTAR BAHANNYA DIPERSEMPIT DI SINI, bukan disaring dari
          // `stockProducts`. Lihat `produkSayur()` di atas: saringannya ada di
          // database supaya setelan Admin BU benar-benar berlaku.
          //
          // Kegagalannya TIDAK ditelan jadi "daftar kosong": kotak cari yang
          // kosong terbaca sebagai "belum ada bahan sayur", dan orangnya akan
          // menunggu admin menyetel sesuatu yang sudah disetel.
          if (isSayur) produkUntukPicker = await produkSayur();
        } catch (error) {
          editBox.innerHTML = `<p class="error-text">${error.message ?? error}</p>`;
          return;
        }
        if (isSayur && !produkUntukPicker.length) {
          editBox.innerHTML = `<div class="inline-card" style="max-width:640px"><p class="error-text" style="margin:0">
            Belum ada bahan yang masuk daftar sayur. Minta Admin BU menyetel sub-kategorinya di
            Admin Portal → <strong>Pengiriman</strong> → <strong>Setelan Order Sayur</strong>.</p></div>`;
          return;
        }
        editBox.innerHTML = `
          <div class="inline-card fade-in" style="max-width:640px">
            <h4 style="margin:0 0 4px">${isSayur ? '🥬 Ubah Order Sayur' : 'Ubah Order'} ${esc(btn.dataset.code)}</h4>
            <p style="font-size:0.8rem;color:var(--color-text-muted);margin:0 0 10px">
              Daftar di bawah adalah isi order yang <strong>sudah ada</strong>${
                btn.dataset.pembuat ? ` (dibuat ${esc(btn.dataset.pembuat)})` : ''
              }.
              Tambahkan bahanmu ke daftar ini — jangan menghapus punya rekanmu.
              <br />Nomor order tetap sama, dan perubahan tercatat atas namamu beserta waktunya.
              ${
                isSayur
                  ? `<br /><br /><strong>Isi kotak keterangan</strong> kalau barangnya perlu dijelaskan —
                     "yang matang", "yang kecil saja", "pisang kepok". Kalimat itu <strong>ikut terkirim ke
                     supplier</strong>, jadi di sini tempatnya, bukan di chat WA menyusul.
                     <br />Satuannya juga ikut, jadi pastikan jumlahnya sesuai satuan bahan itu.`
                  : ''
              }
            </p>
            <div id="ord-edit-picker"></div>
            <div class="field" style="margin-top:12px"><label>Catatan (opsional)</label><input type="text" id="ord-edit-notes" /></div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button class="primary" id="ord-edit-save" style="max-width:200px">Simpan Perubahan</button>
              <button id="ord-edit-cancel">Batal</button>
            </div>
            <p class="error-text" id="ord-edit-error"></p>
          </div>`;

        const editPicker = createItemPicker(editBox.querySelector('#ord-edit-picker'), {
          products: isSayur ? produkUntukPicker : stockProducts,
          stockMap: state.stockMap,
          showStock: true,
          // SATU BAHAN, SATU BARIS.
          //
          // Order ini milik outlet, bukan pembuatnya (0110): bar mengisi sirup,
          // kitchen menambah daging. Tanpa penjagaan ini orang kedua memilih
          // barang yang sudah dipesan orang pertama, dan CK menerima dua baris
          // untuk satu barang tanpa tahu apakah 100 dan 150 berarti 250 atau
          // salah satunya salah ketik.
          tanpaDuplikat: true,
          // Kotak keterangan HANYA di order sayur (0198). Di order reguler
          // barangnya diambil dari stok CK dan sudah lengkap artinya; kotak
          // yang tidak pernah dibaca siapa pun cuma menyempitkan baris di HP.
          kolomKeterangan: isSayur,
          cariBaris: isSayur,
          initial: items.map((it) => ({
            product_id: it.product_id,
            qty: it.qty,
            ...(isSayur ? { keterangan: it.keterangan ?? '' } : {})
          }))
        });

        // ISI SAAT PANEL DIBUKA, disimpan apa adanya.
        //
        // Inilah pembanding yang dipakai saat menyimpan: yang dikirim ke server
        // nanti hanya baris yang BERBEDA dari daftar ini. Tanpa salinan ini,
        // satu-satunya yang bisa dikirim adalah seluruh isi layar — dan itu
        // mengembalikan nilai lama ke baris yang baru saja diubah HP sebelah.
        const isiAwal = items.map((it) => ({
          product_id: it.product_id,
          qty: it.qty,
          ...(isSayur ? { keterangan: it.keterangan ?? '' } : {})
        }));
        const catatanAwal = editBox.querySelector('#ord-edit-notes').value;

        // PANELNYA MENJEMPUT LAYARNYA.
        //
        // `#ord-edit-box` berada di PALING BAWAH tab — sesudah kartu penjelasan,
        // peringatan draft, tombol, dan seluruh tabel "Order Saya". Di layar HP
        // itu berarti panelnya lahir di luar layar, dan menekan "Tambah / Edit"
        // terlihat seperti tidak melakukan apa-apa.
        //
        // Dipanggil SESUDAH picker-nya dibuat, bukan sebelum: sebelum picker
        // ada, tinggi panelnya belum final dan layarnya berhenti di tempat yang
        // salah.
        editBox.scrollIntoView({ behavior: 'smooth', block: 'start' });

        editBox.querySelector('#ord-edit-cancel').addEventListener('click', () => {
          editBox.innerHTML = '';
        });

        editBox.querySelector('#ord-edit-save').addEventListener('click', async (e) => {
          const errorEl = editBox.querySelector('#ord-edit-error');
          errorEl.textContent = '';
          const newItems = editPicker.getItems();
          if (!newItems.length) {
            errorEl.textContent = 'Order harus berisi minimal satu produk.';
            return;
          }
          // Penandaan di layar saja tidak cukup: kotak merah di atas daftar
          // bisa dilewati begitu saja, dan order yang terlanjur dikirim ke CK
          // tidak bisa diubah lagi (0111).
          if (editPicker.adaDuplikat()) {
            errorEl.textContent = `${editPicker.namaDuplikat().join(', ')} ada di lebih dari satu baris. Gabungkan dulu jadi satu baris.`;
            return;
          }
          e.target.disabled = true;
          try {
            // YANG DIKIRIM SELISIHNYA, BUKAN SELURUH DAFTARNYA (0145).
            //
            // Draft ini milik outlet: bar dan kitchen bisa mengisinya
            // bersamaan. Mengirim seluruh isi layar berarti menghapus apa pun
            // yang ditambahkan HP sebelah sejak panel ini dibuka — dan itu
            // terjadi tanpa satu pun galat, dengan toast hijau di kedua HP.
            // `denganKeterangan` sengaja mengikuti jenis ordernya, bukan
            // dinyalakan selalu: di order reguler layarnya tidak punya kotak
            // keterangan, jadi menyalakannya berarti setiap baris mulai
            // mengirim kunci `keterangan` kosong dan menimpa kolom yang bukan
            // urusannya (0198).
            const { ubah, hapus, adaPerubahan } = susunPerubahan(isiAwal, newItems, { denganKeterangan: isSayur });
            const catatanKini = editBox.querySelector('#ord-edit-notes').value;
            if (!adaPerubahan && catatanKini === catatanAwal) {
              errorEl.textContent = 'Tidak ada yang berubah.';
              e.target.disabled = false;
              return;
            }
            const hasil = await ubahDraftOrder({
              orderId: btn.dataset.id,
              ubah,
              hapus,
              // Catatan dikirim HANYA kalau memang diubah. `null` berarti
              // "jangan sentuh" — kalau tidak, HP yang cuma menambah barang
              // akan menimpa catatan yang baru ditulis orang lain.
              notes: catatanKini === catatanAwal ? null : catatanKini
            });
            toast(pesanGabung(hasil, ubah.length), 'success');
            showTab();
          } catch (error) {
            errorEl.textContent = error.message ?? 'Gagal menyimpan perubahan.';
            e.target.disabled = false;
          }
        });
        })
      )
    );
  }

  // ---- Tab: Order Masuk (CK) ----
  async function renderIncomingOrders(box) {
    const orders = await listIncomingOrders([state.outletId]);
    if (!orders.length) {
      box.innerHTML = `<p style="color:var(--color-text-muted)">Tidak ada order menunggu diproses.</p>`;
      return;
    }

    // DRAFT IKUT DIMUAT DI SINI, DAN KEGAGALANNYA TIDAK DITELAN.
    //
    // Order yang sudah disiapkan jadi draft TETAP muncul di daftar ini —
    // `siapkan_order_jadi_draft` sengaja tidak menutup ordernya (0103 §6).
    // Tanpa penandaan, staff mengisi seluruh barisnya lalu baru ditolak server
    // di detik terakhir: penjagaannya benar, tapi pekerjaannya sudah terlanjur.
    //
    // Kalau daftar draftnya sendiri gagal dimuat, layar TIDAK boleh diam-diam
    // menganggap semuanya belum disiapkan — itu persis kebohongan yang sedang
    // diperbaiki. Keadaannya dinyatakan apa adanya di kepala daftar.
    let drafts = [];
    let gagalMemuatDraft = false;
    try {
      drafts = await listDraftKiriman([state.outletId]);
    } catch {
      gagalMemuatDraft = true;
    }
    const petaDraft = petaDraftPerOrder(drafts);
    const ringkas = ringkasOrder(orders, petaDraft, { gagalMemuatDraft });

    // Isi order hanya diambil untuk yang MASIH perlu dikerjakan. Order yang
    // sudah punya draft tidak menampilkan kotak isian sama sekali, jadi
    // memuat isinya cuma menambah panggilan jaringan tanpa ada yang membacanya.
    const perluIsi = orders.filter((o) => keadaanOrder(o, petaDraft, { gagalMemuatDraft }).mode !== 'sudah-draft');
    const isiPerOrder = new Map(
      (await Promise.all(perluIsi.map(async (o) => [o.id, await getOrderItems(o.id).catch(() => [])]))).map(([k, v]) => [k, v])
    );

    const kepala = gagalMemuatDraft
      ? `<p class="report-note" style="margin-bottom:12px">
           <strong>Status draft tidak bisa dicek</strong> — daftar draft surat jalan gagal dimuat.
           Order di bawah ditampilkan apa adanya, jadi bisa saja ada yang sebenarnya sudah disiapkan.
           Buka tab <strong>Draft Surat Jalan</strong> untuk memastikan sebelum menyiapkan ulang.
         </p>`
      : ringkas.sudah
        ? `<p class="report-note" style="margin-bottom:12px">
             <strong>${ringkas.belum} order</strong> perlu disiapkan.
             ${ringkas.sudah} lainnya <strong>sudah jadi draft surat jalan</strong> — ketuk untuk membuka draftnya, jangan disiapkan ulang.
           </p>`
        : '';

    box.innerHTML =
      kepala +
      orders
        .map((o) => {
          const keadaan = keadaanOrder(o, petaDraft, { gagalMemuatDraft });

          // ---- Order yang SUDAH jadi draft: tidak ada form sama sekali ----
          //
          // Bukan sekadar diberi label. Selama kotak isiannya masih ada,
          // mengisinya tetap terasa seperti pekerjaan yang wajar — dan
          // pekerjaan itu tetap berakhir ditolak. Satu-satunya jalan yang
          // ditawarkan kartu ini adalah jalan yang benar: buka draftnya.
          if (keadaan.mode === 'sudah-draft') {
            const d = keadaan.draft;
            return `
        <div class="inline-card ord-sudah-draft" style="max-width:620px" data-order="${o.id}">
          <div class="ord-judul">
            <strong>No. ${esc(o.code ?? o.id.slice(0, 6))}</strong> — dari ${esc(o.from_outlet?.name ?? '-')}
            ${o.jenis === 'sayur' ? '<span class="badge badge-sayur" style="margin-left:6px">🥬 SAYUR — BELI KE SUPPLIER</span>' : ''}
            <span class="badge badge-pending" style="margin-left:6px">SUDAH JADI DRAFT</span>
          </div>
          <div style="font-size:0.78rem;color:var(--color-text-muted);margin-top:2px">
            ${fmtDateTime(o.created_at)} · oleh ${esc(o.user_profiles?.full_name ?? '-')}${o.notes ? ' · ' + esc(o.notes) : ''}
          </div>
          <p style="font-size:0.82rem;margin:8px 0 0">
            Sudah disiapkan jadi <strong>${esc(d.code ?? 'draft surat jalan')}</strong>
            oleh ${esc(d.user_profiles?.full_name ?? '-')} · ${fmtDateTime(d.created_at)}.
            Stoknya <strong>belum bergerak</strong> — isinya masih bisa diubah di draftnya.
          </p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
            <button class="primary btn-buka-draft" data-draft="${d.id}" style="max-width:280px">
              Buka draft ${esc(d.code ?? '')} →
            </button>
            ${tombolWaSayur(o)}
          </div>
        </div>`;
          }

          // ---- Order yang masih perlu dikerjakan ----
          const items = isiPerOrder.get(o.id) ?? [];
          return `
        <div class="inline-card" style="max-width:620px" data-order="${o.id}">
          <button class="ord-expand" style="border:none;background:none;cursor:pointer;text-align:left;width:100%;padding:0;font-size:0.92rem;color:var(--color-text)">
            <strong>No. ${esc(o.code ?? o.id.slice(0, 6))}</strong> — dari ${esc(o.from_outlet?.name ?? '-')}
            ${o.jenis === 'sayur' ? '<span class="badge badge-sayur" style="margin-left:6px">🥬 SAYUR — BELI KE SUPPLIER</span>' : ''}
            <div style="font-size:0.78rem;color:var(--color-text-muted)">${fmtDateTime(o.created_at)} · oleh ${esc(o.user_profiles?.full_name ?? '-')}${o.notes ? ' · ' + esc(o.notes) : ''} · ketuk untuk proses ▾</div>
          </button>
          <div class="ord-body" hidden style="margin-top:10px">
            ${
              // SAYUR PUNYA KALIMATNYA SENDIRI, dan itu bukan hiasan.
              //
              // Kalimat bawaan di bawahnya menyuruh CK mengisi "sebanyak yang
              // benar-benar berangkat" — dari STOK CK. Di order sayur barangnya
              // belum ada sama sekali saat kartu ini dibuka: ia masih harus
              // dibeli. Membiarkan kalimat yang sama berdiri di sini akan
              // membuat CK mengisi kotaknya lebih dulu, lalu menyesuaikan
              // belanjanya ke angka yang sudah tertulis — kebalikan dari alur
              // yang diminta.
              o.jenis === 'sayur'
                ? `<p class="report-note" style="margin:0 0 8px">
                     <strong>Order sayur</strong> — belanja ke supplier dulu lewat 📲 WhatsApp, baru isi kotak <strong>Dikirim</strong>
                     sesudah barangnya ditimbang.
                   </p>
                   ${caraKerjaHtml(
                     'Kenapa urutannya belanja dulu',
                     `<p class="report-note">Barangnya <strong>dibeli ke supplier</strong>, bukan diambil dari stok CK — jadi
                      kolom "Stok CK" di bawah memang tidak relevan.</p>
                      <p class="report-note">Kalau kotak Dikirim diisi lebih dulu, belanjanya akan disesuaikan ke angka yang
                      sudah tertulis — kebalikan dari yang dimaksud. Keterangan dari outlet sudah terisi di kolom paling
                      kanan; biarkan kalau masih benar.</p>`
                   )}`
                : `<p class="report-note" style="margin:0 0 8px">
                     Kotak <strong>Dikirim</strong> sengaja <strong>kosong</strong> — isi sebanyak yang benar-benar berangkat.
                   </p>
                   ${caraKerjaHtml(
                     'Kalau ada baris yang tidak diisi',
                     `<p class="report-note">Yang dikosongkan dihitung <strong>0</strong>, dan barisnya <strong>tetap muncul</strong>
                      di surat jalan lengkap dengan jumlah yang diminta. Itu yang menjawab "outlet tidak pesan" versus
                      "CK tidak kirim".</p>`
                   )}`
            }
            ${o.jenis === 'sayur' ? `<div style="margin:0 0 10px">${tombolWaSayur(o)}</div>` : ''}
            ${
              // Pencarian per dokumen — satu order bisa berisi tiga puluh baris,
              // dan staff CK memegang satu karung sambil mencari barisnya.
              items.length > 5
                ? `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px">
                     <input type="text" class="ord-cari-bahan" placeholder="Cari nama bahan…" style="flex:1 1 200px;min-width:160px" />
                     <span class="ord-cari-info" style="font-size:0.78rem;color:var(--color-text-muted)">${items.length} bahan</span>
                   </div>`
                : ''
            }
            <div class="table-scroll"><table class="data-table baris-sejajar judul-sendiri">
              <thead><tr><th>Produk</th><th>Diminta</th><th>Stok CK</th><th>Dikirim</th><th>Keterangan</th></tr></thead>
              <tbody>
                ${items
                  .map((it) => {
                    const stok = state.stockMap.get(it.product_id) ?? 0;
                    return `<tr data-nama="${esc(it.products?.name ?? '')}">
                      <td data-label="Produk">${esc(it.products?.name ?? '-')}</td>
                      <td data-label="Diminta">${formatNum(it.qty)} ${esc(it.products?.base_unit ?? '')}</td>
                      <td style="color:${stok < Number(it.qty) ? 'var(--color-danger)' : 'var(--color-text-muted)'}" data-label="Stok CK">${formatNum(stok)}</td>
                      <!-- KOSONG, BUKAN TERISI SEBANYAK YANG DIMINTA.
                           Kotak yang sudah terisi angka yang masuk akal tidak
                           menuntut siapa pun memeriksanya — dan yang lewat
                           tetap berangkat sebagai angka yang terlihat sengaja.
                           Jumlah yang diminta tetap terbaca di kolom sebelah
                           dan di placeholder, jadi tidak ada yang hilang
                           selain otomatisnya. -->
                      <td data-label="Dikirim" class="sel-isian"><input type="number" class="ord-send-input isian-sempit" min="0"
                            data-product="${it.product_id}" data-diminta="${round(it.qty)}"
                            placeholder="0" title="Diminta ${formatNum(it.qty)} ${esc(it.products?.base_unit ?? '')} — kosongkan kalau tidak dikirim" /></td>
                      <!-- KETERANGAN PEMESAN IKUT, sebagai isi awal (0198).

                           Kalimat "yang matang" / "pisang kepok" ditulis outlet
                           di ordernya, dan yang perlu membacanya adalah orang
                           yang menimbang barangnya di sini. Diisi sebagai NILAI
                           AWAL, bukan placeholder: placeholder hilang begitu
                           kotaknya disentuh, dan yang tercetak di surat jalan
                           jadi kosong. CK tetap bisa menimpanya. -->
                      <td data-label="Keterangan"><input type="text" class="ord-ket-input" data-product="${it.product_id}"
                            value="${esc(it.keterangan ?? '')}"
                            placeholder="mis. stok habis / kirim online" /></td>
                    </tr>`;
                  })
                  .join('')}
              </tbody>
            </table></div>
            <div class="field" style="margin-top:10px"><label>Catatan surat jalan (opsional)</label><input type="text" class="ord-sj-notes" /></div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button class="primary btn-fulfill" data-id="${o.id}" style="max-width:280px">Siapkan &amp; Buat Draft SJ</button>
              <button class="btn-reject-order" data-id="${o.id}">Tolak Order</button>
            </div>
          </div>
        </div>`;
        })
        .join('');

    box.querySelectorAll('.ord-expand').forEach((btn) =>
      btn.addEventListener('click', () => {
        const body = btn.parentElement.querySelector('.ord-body');
        body.hidden = !body.hidden;
      })
    );

    // Pencarian bahan per kartu order.
    box.querySelectorAll('[data-order]').forEach((kartu) =>
      saringTabel(
        kartu.querySelector('.ord-cari-bahan'),
        kartu.querySelectorAll('tbody tr[data-nama]'),
        kartu.querySelector('.ord-cari-info')
      )
    );

    // Ketuk order yang sudah jadi draft -> langsung ke draftnya, terbuka.
    // Tombol WA di sisi CK — penangan yang sama dengan sisi outlet, karena
    // teks yang diteruskan ke supplier harus persis sama dari tangan siapa pun.
    box.querySelectorAll('.btn-wa-sayur').forEach((btn) =>
      btn.addEventListener('click', sekaliJalan(() => bukaWaSayur(btn)))
    );

    box.querySelectorAll('.btn-buka-draft').forEach((btn) =>
      btn.addEventListener('click', () => {
        // Nomor draftnya dititipkan ke `state`, bukan dicari ulang di tab
        // sebelah. Tab Draft bisa berisi belasan draft, dan mendarat di daftar
        // panjang tanpa penunjuk hanya memindahkan pekerjaan mencari — bukan
        // menghapusnya.
        state.fokusDraft = btn.dataset.draft;
        state.tab = 'drafts';
        buildTabs();
      })
    );

    box.querySelectorAll('.btn-fulfill').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const card = btn.closest('[data-order]');
        const ket = new Map([...card.querySelectorAll('.ord-ket-input')].map((el) => [el.dataset.product, el.value]));

        // SELURUH BARIS DIKIRIM, termasuk yang nol.
        //
        // Versi sebelumnya menyaring `qty > 0`, dan barang yang tidak dikirim
        // lenyap dari surat jalan — bukan tercatat sebagai nol, melainkan
        // seolah-olah tidak pernah diminta. Itulah yang melahirkan "outlet
        // yakin sudah pesan, CK yakin tidak ada di daftar".
        //
        // Kotak kosong = 0. `Number('')` memang 0, tapi ditulis eksplisit
        // supaya tidak bergantung pada kebetulan itu.
        const items = [...card.querySelectorAll('.ord-send-input')].map((el) => ({
          product_id: el.dataset.product,
          qty: el.value.trim() === '' ? 0 : Number(el.value),
          ordered_qty: Number(el.dataset.diminta) || 0,
          keterangan: ket.get(el.dataset.product) ?? ''
        }));

        if (!items.length) {
          toast('Order ini tidak punya barang untuk disiapkan.', 'warning');
          return;
        }
        if (!items.some((i) => i.qty > 0)) {
          // Surat jalan yang seluruh barisnya nol tidak memindahkan apa pun,
          // tapi tetap harus diterima outlet, dicetak, dan diarsipkan. Kalau
          // memang tidak ada yang bisa dikirim, yang benar adalah menolak
          // ordernya beserta alasan — dan itu yang ditawarkan di sini.
          toast('Belum ada satu pun jumlah kirim yang diisi. Kalau memang tidak ada yang bisa dikirim, pakai "Tolak Order".', 'warning');
          return;
        }
        btn.disabled = true;
        try {
          // Nomor draftnya dipakai, bukan dibuang: sesudah menyiapkan, yang
          // ingin dilihat orang adalah draft yang BARU SAJA ia buat — bukan
          // daftar draft yang harus ditelusuri lagi dari atas.
          const draftBaru = await siapkanOrderJadiDraft({
            orderId: btn.dataset.id,
            items,
            notes: card.querySelector('.ord-sj-notes').value
          });
          state.fokusDraft = draftBaru ?? null;
          // TIDAK ada PDF & tidak ada share di sini. Draft belum berangkat, dan
          // surat jalan yang sudah tercetak untuk barang yang masih di rak CK
          // adalah dokumen yang menyesatkan siapa pun yang memegangnya.
          toast('Draft surat jalan dibuat. Buka tab Draft untuk memeriksa & mengirimnya.', 'success');
          state.tab = 'drafts';
          buildTabs();
          renderIncoming();
        } catch (error) {
          toast(error.message ?? 'Gagal menyiapkan order.', 'error');
          btn.disabled = false;
        }
      })
    );

    box.querySelectorAll('.btn-reject-order').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const values = await formDialog({
          title: 'Tolak Order',
          description: 'Beri alasan supaya outlet pemesan tahu.',
          fields: [{ name: 'reason', label: 'Alasan', type: 'text', required: true, placeholder: 'mis. stok bahan habis' }],
          submitText: 'Tolak Order'
        });
        if (!values) return;
        try {
          await rejectStockOrder(btn.dataset.id, values.reason);
          toast('Order ditolak.', 'success');
          showTab();
        } catch (error) {
          toast(error.message ?? 'Gagal menolak order.', 'error');
        }
      })
    );
  }

  // ---- Tab: Kirim ke Outlet (CK) / Transfer & Retur (outlet) ----
  async function renderSend(box) {
    const fromOutlet = outletsById.get(state.outletId);
    const isCK = fromOutlet?.outlet_role === 'central_kitchen';
    const showJenis = !isCK;

    const destOptions = (jenis) => {
      if (isCK) return allOutlets.filter((o) => o.id !== fromOutlet.id);
      if (jenis === 'retur') return ckOutlets.filter((o) => o.id !== fromOutlet.id);
      return allOutlets.filter((o) => o.id !== fromOutlet.id && o.outlet_role !== 'central_kitchen');
    };

    box.innerHTML = `
      <div class="inline-card" style="max-width:640px">
        <h3 style="margin-top:0">${isCK ? 'Kirim ke Outlet' : 'Transfer / Retur Stok'}
          <span style="font-size:0.8rem;color:var(--color-text-muted)">dari ${esc(fromOutlet?.name ?? '')}</span>
        </h3>
        ${showJenis ? `<div class="field"><label>Jenis</label><select id="disp-jenis"><option value="transfer">Transfer antar Outlet</option><option value="retur">Retur ke Central Kitchen</option></select></div>` : ''}
        <div class="field"><label>Ke outlet</label><select id="disp-to"></select></div>
        <div id="disp-picker"></div>
        <div class="field" style="margin-top:12px"><label>Catatan (opsional)</label><input type="text" id="disp-notes" /></div>
        <button class="primary" id="disp-send-btn">Kirim &amp; Buat Surat Jalan</button>
        <p class="error-text" id="disp-error"></p>
      </div>`;

    const toSel = box.querySelector('#disp-to');
    const jenisSel = box.querySelector('#disp-jenis');
    const fillDest = () => {
      const list = destOptions(jenisSel?.value);
      toSel.innerHTML = list.map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join('') || '<option value="">-- tidak ada tujuan --</option>';
    };
    fillDest();
    jenisSel?.addEventListener('change', fillDest);

    const picker = createItemPicker(box.querySelector('#disp-picker'), {
      products: stockProducts,
      stockMap: state.stockMap,
      showStock: true,
      // Layar ini MENGIRIM dari outlet yang sedang dibuka, jadi `stockMap`
      // memang stok pengirimnya — "melebihi stok" berarti barangnya tidak ada.
      peringatanKurang: true,
      // Dua baris untuk satu barang di surat jalan membuat stoknya berpindah
      // dua kali, dan yang menerima menghitung fisiknya sekali.
      tanpaDuplikat: true
    });

    box.querySelector('#disp-send-btn').addEventListener('click', async (e) => {
      const errorEl = box.querySelector('#disp-error');
      errorEl.textContent = '';
      const to = toSel.value;
      if (!to) {
        errorEl.textContent = 'Pilih outlet tujuan.';
        return;
      }
      const items = picker.getItems();
      if (!items.length) {
        errorEl.textContent = 'Tambahkan minimal satu produk dengan jumlah.';
        return;
      }
      if (picker.adaDuplikat()) {
        errorEl.textContent = `${picker.namaDuplikat().join(', ')} ada di lebih dari satu baris. Gabungkan dulu jadi satu baris.`;
        return;
      }

      // KONFIRMASI YANG MENYEBUT JENISNYA DENGAN HURUF BESAR.
      //
      // Kesalahan di lapangan bukan salah memilih outlet, melainkan salah
      // memilih JENIS: yang seharusnya retur ke CK dikerjakan sebagai transfer
      // antar outlet, dan dropdown tujuannya lalu berisi daftar yang berbeda
      // tanpa ada yang menyadarinya. Dialog yang cuma menyebut nama outlet
      // tidak akan menangkap itu.
      const jenisKirim = isCK ? 'KIRIM KE OUTLET' : jenisSel?.value === 'retur' ? 'RETUR KE CENTRAL KITCHEN' : 'TRANSFER ANTAR OUTLET';
      const namaTujuan = toSel.options[toSel.selectedIndex]?.text ?? 'outlet tujuan';
      const ok = await confirmDialog({
        title: 'Periksa tujuannya dulu',
        message:
          `${items.length} barang dari ${fromOutlet?.name ?? 'outlet ini'} ke ${namaTujuan}.\n\n` +
          `Ini ${jenisKirim}.\n\n` +
          'Kalau tujuannya salah, kiriman masih bisa dibatalkan selama belum diterima.',
        confirmText: 'Ya, buat surat jalan'
      });
      if (!ok) return;

      e.target.disabled = true;
      try {
        await buatDraftKiriman({ fromOutlet: state.outletId, toOutlet: to, items, notes: box.querySelector('#disp-notes').value });
        toast('Draft surat jalan dibuat. Periksa isinya, lalu tekan “Kirim sekarang”.', 'success');
        state.tab = 'drafts';
        buildTabs();
      } catch (error) {
        errorEl.textContent = error.message ?? 'Gagal membuat draft.';
        e.target.disabled = false;
      }
    });
  }

  // ---- Tab: Draft Surat Jalan (CK) ----

  /**
   * Draft = barang yang sudah disiapkan tapi BELUM berangkat.
   *
   * Inti perubahan 0103 ada di layar ini: menyiapkan H-1 tidak lagi memotong
   * stok CK semalaman untuk barang yang masih di rak. Stok baru bergeser saat
   * outlet mengonfirmasi terima.
   */
  async function renderDrafts(box) {
    // KATA-KATANYA HARUS TAHU SIAPA YANG SEDANG MEMBACA.
    //
    // Layar ini dulu hanya ada di sisi CK, jadi teksnya menyebut "stok CK" dan
    // menunjuk tab "Kirim ke Outlet" yang tidak ada di sisi outlet. Kalimat
    // yang menyebut tempat yang tidak ada bukan sekadar janggal — ia membuat
    // orang mencari-cari, lalu menyimpulkan aplikasinya rusak.
    const outlet = outletsById.get(state.outletId);
    const isCK = outlet?.outlet_role === 'central_kitchen';
    const namaAsal = outlet?.name ?? 'outlet ini';
    const asalnya = isCK ? 'Order Masuk' : 'Transfer / Retur';

    // Penanda diambil & DIBUANG DI SINI, sebelum satu pun jalan keluar di
    // bawah. Kalau pembuangannya ditaruh di akhir, tiap `return` lebih awal
    // (daftar kosong, gagal memuat) meninggalkan penandanya menempel — dan
    // draft yang sama akan memaksa dirinya terbuka pada penggambaran
    // berikutnya, termasuk sesudah draft itu dikirim atau dihapus.
    const fokus = state.fokusDraft;
    state.fokusDraft = null;

    let drafts;
    try {
      drafts = await listDraftKiriman([state.outletId]);
    } catch (error) {
      box.innerHTML = `<p class="error-text">${esc(error.message ?? error)}</p>`;
      return;
    }

    if (!drafts.length) {
      box.innerHTML = `
        <p class="report-note">
          Belum ada draft surat jalan dari <strong>${esc(namaAsal)}</strong>.
          <br /><br />
          Draft dibuat dari tab <strong>${esc(asalnya)}</strong>${
            isCK ? ' (tombol “Siapkan &amp; Buat Draft SJ”) atau <strong>Kirim ke Outlet</strong>' : ''
          }. Gunanya menyiapkan barang lebih dulu: nomor SJ sudah ada dan bisa ditempel ke keranjang, tapi
          <strong>stok belum bergerak sama sekali</strong>.
        </p>`;
      return;
    }

    box.innerHTML = `
      <p class="report-note" style="margin-bottom:12px">
        <strong>${drafts.length} draft</strong> menunggu dikirim dari <strong>${esc(namaAsal)}</strong> —
        stoknya <strong>belum berkurang</strong>, isinya masih bisa diubah.
      </p>
      ${caraKerjaHtml(
        'Kapan stoknya benar-benar bergeser',
        `<p class="report-note">Stok baru bergeser saat outlet tujuan <strong>mengonfirmasi terima</strong>: stok
         ${esc(namaAsal)} berkurang sebesar yang dikirim, stok outlet tujuan bertambah sebesar yang diterima.</p>`
      )}
      ${drafts
        .map(
          (d) => `
        <div class="inline-card" style="margin-bottom:12px" data-draft="${d.id}">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
            <div>
              <strong>${esc(d.code ?? '(tanpa nomor)')}</strong>
              <span class="badge badge-pending" style="margin-left:6px">DRAFT</span>
              <div style="font-size:0.8rem;color:var(--color-text-muted)">
                → ${esc(d.to_outlet?.name ?? '-')} · disiapkan ${esc(d.user_profiles?.full_name ?? '-')}
                · ${new Date(d.created_at).toLocaleString('id-ID')}
                ${d.stock_order_id ? ' · dari order' : ''}
              </div>
            </div>
            <button class="drf-toggle" data-id="${d.id}">Lihat isi</button>
          </div>
          ${d.notes ? `<p style="font-size:0.82rem;margin:8px 0 0">${esc(d.notes)}</p>` : ''}
          <div class="drf-body" data-id="${d.id}" hidden style="margin-top:10px"></div>
        </div>`
        )
        .join('')}`;

    box.querySelectorAll('.drf-toggle').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const body = box.querySelector(`.drf-body[data-id="${btn.dataset.id}"]`);
        if (!body.hidden) {
          body.hidden = true;
          btn.textContent = 'Lihat isi';
          return;
        }
        body.hidden = false;
        btn.textContent = 'Tutup';
        await gambarIsiDraft(body, drafts.find((d) => d.id === btn.dataset.id));
      })
    );

    // DRAFT YANG DITUJU DARI TAB ORDER MASUK LANGSUNG DIBUKA.
    //
    // Tanpa ini, "buka draftnya" hanya memindahkan orang ke daftar panjang dan
    // menyuruhnya mencari nomor yang tadi tertulis di kartu order. Itu masih
    // pekerjaan sia-sia, cuma bentuknya berubah.
    //
    // Penandanya sudah dibuang di awal fungsi ini — lihat alasannya di sana.
    if (fokus) {
      const tombol = box.querySelector(`.drf-toggle[data-id="${fokus}"]`);
      if (tombol) {
        tombol.click();
        tombol.closest('[data-draft]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else {
        // Draftnya tidak ada di daftar — kemungkinan besar sudah dikirim orang
        // lain sementara layar ini masih memegang nomornya. Dikatakan, bukan
        // didiamkan: daftar yang terbuka tanpa penjelasan terbaca sebagai
        // tombol yang tidak berfungsi.
        toast('Draft itu sudah tidak ada di daftar — mungkin baru saja dikirim. Periksa Riwayat & Dokumen.', 'info');
      }
    }
  }

  /** Isi satu draft: bisa diperiksa, diubah jumlahnya, lalu dikirim atau dihapus. */
  async function gambarIsiDraft(body, draft) {
    body.innerHTML = loadingHtml('Memuat isi draft…', { baris: 3 });
    let items;
    try {
      items = await getDispatchItems(draft.id);
    } catch (error) {
      body.innerHTML = `<p class="error-text">${esc(error.message ?? error)}</p>`;
      return;
    }

    // BARANG YANG DIMINTA OUTLET, kalau draft ini memang lahir dari sebuah order.
    //
    // Dipakai untuk MENANDAI mana yang tambahan dari CK — bukan untuk membatasi.
    // Outlet penerima perlu tahu bahwa sekarung tepung yang datang itu bukan
    // permintaannya, supaya ia tidak mengira ordernya salah dicatat.
    let diminta = new Set();
    if (draft.stock_order_id) {
      try {
        diminta = new Set((await getOrderItems(draft.stock_order_id)).map((it) => it.product_id));
      } catch {
        // Gagal memuat daftar permintaan TIDAK boleh menggagalkan penyuntingan
        // draftnya. Yang hilang cuma penandaan; isinya tetap bisa diubah.
        diminta = new Set();
      }
    }

    const namaAsal = outletsById.get(state.outletId)?.name ?? 'asal';

    body.innerHTML = `
      <div class="drf-picker"></div>

      <div class="field" style="margin:10px 0 0">
        <label style="font-size:0.72rem">Catatan surat jalan</label>
        <input type="text" class="drf-notes" value="${esc(draft.notes ?? '')}" />
      </div>

      <p class="field-help" style="margin-top:10px">
        Angka bertanda <strong>⚠</strong> melebihi stok ${esc(namaAsal)} saat ini.
      </p>
      ${caraKerjaHtml(
        'Tambah produk & angka yang melebihi stok',
        `<p class="report-note">Tekan <strong>+ Tambah Produk</strong> untuk mengirim barang <strong>di luar</strong> yang
         diminta outlet — stok titipan, barang promo, atau pengganti yang kosong.</p>
         <p class="report-note">Kiriman yang melebihi stok tetap bisa dibuat — sistem ini memang mengizinkan stok
         menembus nol — tapi selisihnya akan muncul di opname.</p>`
      )}

      ${
        diminta.size
          ? `<div class="drf-ringkas-diminta">
               <strong>Permintaan outlet:</strong>
               ${[...diminta]
                 .map((id) => esc(stockProducts.find((p) => p.id === id)?.name ?? '?'))
                 .join(' · ')}
             </div>`
          : ''
      }

      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
        <button class="drf-save" data-id="${draft.id}">Simpan perubahan</button>
        <button class="primary drf-send" data-id="${draft.id}">🚚 Kirim sekarang</button>
        <button class="drf-del" data-id="${draft.id}">Hapus draft</button>
      </div>`;

    // PICKER, BUKAN TABEL TETAP.
    //
    // Tabel sebelumnya digambar dari isi draft yang sudah ada, jadi hanya baris
    // yang SUDAH di sana yang bisa disentuh — tidak ada cara menambah produk
    // baru. Padahal `ubah_draft_kiriman()` sejak 0103 memang mengganti SELURUH
    // daftar isinya: databasenya tidak pernah membatasi ke barang yang diorder.
    // Yang membatasi cuma layarnya.
    const picker = createItemPicker(body.querySelector('.drf-picker'), {
      products: stockProducts,
      stockMap: state.stockMap,
      showStock: true,
      // Di sini `stockMap` adalah stok outlet PENGIRIM, jadi "melebihi stok"
      // memang berarti barangnya tidak ada di rak. Bandingkan dengan layar
      // Order ke CK, yang sengaja TIDAK menyalakan ini.
      peringatanKurang: true,
      // Draft ini bisa lahir dari order yang isinya disusun beberapa orang, dan
      // CK boleh menambah barang lagi di sini. Dua pintu masuk ke satu daftar
      // adalah tempat bahan kembar muncul.
      tanpaDuplikat: true,
      // Baris "dikirim 0" ikut tersimpan saat draftnya disunting (0132).
      // Tanpa ini, satu kali "Simpan perubahan" menghapus justru baris yang
      // paling perlu dibaca outlet: barang yang dipesan tapi tidak dikirim.
      bolehNol: true,
      // Draft dari order bisa berisi tiga puluh baris.
      cariBaris: true,
      // KETERANGAN PER BARIS ikut bisa diperiksa & dibetulkan di sini (0157).
      //
      // Sebelumnya kotaknya cuma ada di layar "Siapkan" dan di layar Terima,
      // jadi selama tahap draft — tahap yang gunanya memeriksa sebelum barang
      // berangkat — kalimat yang akan tercetak di surat jalan tidak terlihat
      // sama sekali. Salah ketik di situ tidak bisa dibetulkan siapa pun:
      // `lengkapi_keterangan_kiriman` di sisi outlet sengaja hanya mengisi
      // yang masih kosong.
      kolomKeterangan: true,
      initial: items.map((i) => ({ product_id: i.product_id, qty: i.sent_qty, keterangan: i.keterangan }))
    });

    const ambilItem = () => picker.getItems();

    /** Menahan Simpan & Kirim selama masih ada bahan kembar. */
    const tertahanDuplikat = () => {
      if (!picker.adaDuplikat()) return false;
      toast(`${picker.namaDuplikat().join(', ')} ada di lebih dari satu baris. Gabungkan dulu jadi satu baris.`, 'error');
      return true;
    };

    // Isi draft SAAT PANEL DIBUKA. Jadi acuan selisihnya — tanpa ini tidak ada
    // cara membedakan "baris yang saya isi" dari "baris yang cuma saya lihat".
    const isiAwalKiriman = items.map((i) => ({
      product_id: i.product_id,
      qty: i.sent_qty,
      keterangan: i.keterangan
    }));

    body.querySelector('.drf-save').addEventListener('click', sekaliJalan(async () => {
      const daftar = ambilItem();
      if (!daftar.length) {
        // Diarahkan ke Hapus, bukan disimpan kosong. Draft kosong tetap memakai
        // satu nomor SJ dan muncul di daftar tanpa isi.
        toast('Isi minimal satu barang. Kalau memang batal, pakai Hapus draft.', 'warning');
        return;
      }
      if (tertahanDuplikat()) return;

      // ============ YANG DIKIRIM CUMA YANG DISENTUH ORANG INI ============
      //
      // Satu draft surat jalan diisi beberapa orang sekaligus — CK mengisi
      // sayuran, yang lain mengisi kemasan, ke nomor SJ yang sama. Dulu layar
      // ini mengirim SELURUH daftarnya, dan server menghapus isi lama lalu
      // mengisi ulang. Yang menyimpan belakangan mengembalikan baris yang baru
      // saja diketik yang pertama — tanpa satu pun galat, dan keduanya melihat
      // "Draft diperbarui".
      //
      // Pola ini sudah dipakai draft order sejak 0145; 0195 membawanya ke sini.
      const { ubah, hapus, adaPerubahan } = susunPerubahanKiriman(isiAwalKiriman, daftar);
      const catatanBaru = body.querySelector('.drf-notes').value;
      const catatanLama = draft.notes ?? '';
      const catatanBerubah = String(catatanBaru ?? '').trim() !== String(catatanLama ?? '').trim();
      if (!adaPerubahan && !catatanBerubah) {
        toast('Tidak ada yang berubah.', 'info');
        return;
      }
      try {
        const hasil = await ubahDraftKirimanRinci({
          dispatchId: draft.id,
          ubah,
          hapus,
          // `null` = jangan sentuh. Mengirim isi kotak yang tidak diubah akan
          // menimpa catatan yang baru ditulis orang lain.
          notes: catatanBerubah ? catatanBaru : null
        });
        toast(`${pesanGabung(hasil, ubah.length)} Stok masih belum bergerak.`, 'success');
        showTab();
      } catch (error) {
        toast(error.message ?? 'Gagal menyimpan draft.', 'error');
      }
    }));

    body.querySelector('.drf-send').addEventListener('click', sekaliJalan(async () => {
      const daftar = ambilItem();
      if (!daftar.length) return toast('Draft kosong, tidak ada yang bisa dikirim.', 'warning');
      // Diperiksa SEBELUM dialog konfirmasi. Bertanya "Ya, kirim?" lalu menolak
      // sesudah orangnya menekan Ya adalah dua keputusan untuk satu tindakan.
      if (tertahanDuplikat()) return;

      const ok = await confirmDialog({
        title: `Kirim ${draft.code ?? 'surat jalan'}?`,
        message:
          `${daftar.length} barang ke ${draft.to_outlet?.name ?? 'outlet tujuan'}.\n\n` +
          'Barang berangkat sekarang. Stok baru bergeser saat outlet tujuan mengonfirmasi terima.',
        confirmText: 'Ya, kirim'
      });
      if (!ok) return;

      try {
        // Perubahan yang belum disimpan ikut dikirim. Tanpa ini, angka yang
        // baru saja diperbaiki di layar akan berangkat dengan jumlah lama —
        // dan tidak ada yang menyadarinya sampai barangnya sampai.
        //
        // Lewat SELISIH juga, bukan seluruh daftar: menekan Kirim tidak boleh
        // menghapus baris yang baru saja diisi orang lain, justru pada
        // langkah yang membuat isinya permanen.
        const { ubah: ubahKirim, hapus: hapusKirim } = susunPerubahanKiriman(isiAwalKiriman, daftar);
        await ubahDraftKirimanRinci({
          dispatchId: draft.id,
          ubah: ubahKirim,
          hapus: hapusKirim,
          notes: body.querySelector('.drf-notes').value
        });
        await kirimDraftKiriman(draft.id);

        // PDF baru dicetak SEKARANG, saat barangnya benar-benar berangkat.
        const { code, waText } = await emitSuratJalan(draft.id, { showReceived: false, title: 'SURAT JALAN' });
        toast(`Surat jalan ${code ?? ''} dikirim. Menunggu konfirmasi outlet tujuan.`, 'success');
        showTab();
        renderIncoming();
        await shareDialog({
          title: `Surat Jalan ${code ?? ''}`,
          helper: 'PDF sudah terunduh. Kirim info via WhatsApp (lampirkan file PDF-nya manual).',
          defaultMessage: waText
        });
      } catch (error) {
        toast(error.message ?? 'Gagal mengirim draft.', 'error');
      }
    }));

    body.querySelector('.drf-del').addEventListener('click', sekaliJalan(async () => {
      const ok = await confirmDialog({
        title: `Hapus draft ${draft.code ?? ''}?`,
        message: 'Draft ini hilang permanen. Tidak ada stok yang terpengaruh karena memang belum bergerak.'
          + (draft.stock_order_id ? '\n\nOrder yang menjadi asalnya kembali menunggu, dan bisa disiapkan ulang.' : ''),
        confirmText: 'Hapus draft',
        danger: true
      });
      if (!ok) return;
      try {
        await hapusDraftKiriman(draft.id);
        toast('Draft dihapus.', 'success');
        showTab();
      } catch (error) {
        toast(error.message ?? 'Gagal menghapus draft.', 'error');
      }
    }));
  }

  // ---- Kiriman Masuk (di luar tab, disorot di atas) ----
  async function renderIncoming() {
    const box = container.querySelector('#disp-incoming-box');
    if (!box) return;
    let incoming;
    try {
      incoming = await listIncomingDispatches([state.outletId]);
    } catch (error) {
      box.innerHTML = `<p class="error-text">${error.message ?? error}</p>`;
      return;
    }
    const header = (count) => `
      <div class="incoming-head">
        <h2>📦 Kiriman Masuk${count ? ` <span class="incoming-count">${count}</span>` : ''}</h2>
        <button id="disp-refresh">⟳ Refresh</button>
      </div>`;

    if (!incoming.length) {
      box.classList.remove('has-items');
      box.innerHTML = `${header(0)}<p class="incoming-empty">Tidak ada kiriman yang menunggu diterima.</p>`;
      box.querySelector('#disp-refresh').addEventListener('click', renderIncoming);
      return;
    }
    box.classList.add('has-items');
    const itemsByDispatch = await Promise.all(incoming.map((d) => getDispatchItems(d.id).catch(() => [])));

    box.innerHTML =
      header(incoming.length) +
      incoming
        .map((d, idx) => {
          const items = itemsByDispatch[idx];
          return `
        <div class="inline-card" style="max-width:560px" data-dispatch="${d.id}">
          <button class="disp-expand" style="border:none;background:none;cursor:pointer;text-align:left;width:100%;padding:0;font-size:0.92rem;color:var(--color-text)">
            <strong>No. ${esc(d.code ?? d.id.slice(0, 6))}</strong> — dari ${esc(d.from_outlet?.name ?? '-')}
            <div style="font-size:0.78rem;color:var(--color-text-muted)">${fmtDateTime(d.created_at)} · oleh ${esc(d.user_profiles?.full_name ?? '-')} · ketuk untuk terima ▾</div>
          </button>
          <div class="recv-body" hidden style="margin-top:10px">
            <div class="recv-kemajuan" data-kemajuan="${d.id}"></div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 8px">
              <button class="btn-semua-sesuai" data-id="${d.id}">✓ Semua sesuai kiriman</button>
              <button class="btn-kosongkan-cek" data-id="${d.id}">↺ Kosongkan</button>
            </div>
            ${
              items.length > 5
                ? `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px">
                     <input type="text" class="recv-cari-bahan" placeholder="Cari nama bahan…" style="flex:1 1 200px;min-width:160px" />
                     <span class="recv-cari-info" style="font-size:0.78rem;color:var(--color-text-muted)">${items.length} bahan</span>
                   </div>`
                : ''
            }
            <div class="table-scroll"><table class="data-table baris-sejajar judul-sendiri">
              <thead><tr><th>Produk</th><th>Diminta</th><th>Dikirim</th><th>Diterima</th><th>Keterangan</th></tr></thead>
              <tbody>
                ${items
                  .map((it) => {
                    // BARIS NOL DISOROT, bukan disembunyikan.
                    //
                    // Justru baris inilah yang paling perlu dibaca outlet:
                    // "kami memang memesannya, dan CK tidak mengirimkannya".
                    // Tanpa sorotan, angka 0 di antara belasan angka lain
                    // terlewat persis seperti barisnya dulu terlewat sama
                    // sekali.
                    const nol = Number(it.sent_qty) === 0;
                    const satuan = esc(it.products?.base_unit ?? '');
                    return `<tr${nol ? ' class="kirim-nol"' : ''} data-nama="${esc(it.products?.name ?? '')}">
                      <td data-label="Produk">${esc(it.products?.name ?? '-')}</td>
                      <td data-label="Diminta">${it.ordered_qty == null ? '<span style="color:var(--color-text-muted)">–</span>' : `${formatNum(it.ordered_qty)} ${satuan}`}</td>
                      <td data-label="Dikirim">${
                        nol ? `<strong style="color:var(--color-danger)">0</strong> ${satuan}` : `${formatNum(it.sent_qty)} ${satuan}`
                      }</td>
                      <td data-label="Diterima" class="sel-isian">
                        <!-- KOTAKNYA MULAI KOSONG (0142).
                             Sebelumnya ia terisi angka kiriman, jadi "belum
                             dicek" tidak bisa dibedakan dari "dicek dan pas".
                             Nilai yang ADA di sini hanya datang dari hasil cek
                             yang sudah tersimpan — hitungan orang, bukan
                             tebakan layar. -->
                        <!-- data-awal = nilai SAAT BARIS INI DIGAMBAR.
                             Dipakai memutuskan baris mana yang sungguh
                             disentuh device ini — lihat muatanCek() di
                             cek-kiriman.js. Tanpa pembanding itu, kotak kosong
                             yang tidak pernah disentuh ikut terkirim sebagai
                             "batalkan ceknya" dan menghapus hitungan device
                             sebelah.
                             (Tanpa backtick: komentar ini ada DI DALAM template
                             literal, dan satu backtick di sini mengakhiri
                             literalnya.) -->
                        <input type="number" class="recv-input isian-sempit" min="0" data-item="${it.id}"
                               data-kirim="${round(it.sent_qty)}" placeholder="belum dicek"
                               data-awal="${it.dicek_qty == null ? '' : round(it.dicek_qty)}"
                               value="${it.dicek_qty == null ? '' : round(it.dicek_qty)}" />
                        <button type="button" class="btn-samakan" data-item="${it.id}" title="Isi sama dengan jumlah yang dikirim">= dikirim</button>
                        ${
                          it.pengecek?.full_name
                            ? `<div class="recv-jejak">dicek ${esc(it.pengecek.full_name)}</div>`
                            : ''
                        }
                      </td>
                      <td data-label="Keterangan">${
                        // Keterangan dari CK TIDAK bisa ditimpa — ia keterangan
                        // pengirim. Yang kosong boleh dilengkapi outlet, persis
                        // kasus "CK lupa mengisi" yang diminta.
                        it.keterangan
                          ? `<span style="font-size:0.8rem">${esc(it.keterangan)}</span>`
                          : `<input type="text" class="recv-ket-input" data-item="${it.id}" placeholder="mis. diterima via online" />`
                      }</td>
                    </tr>`;
                  })
                  .join('')}
              </tbody>
            </table></div>
            ${
              items.some((it) => Number(it.sent_qty) === 0)
                ? `<p class="report-note" style="margin:8px 0 0">
                     Baris bertanda <strong>0</strong> memang dipesan tapi <strong>tidak dikirim CK</strong>.
                     Barisnya sengaja ditampilkan supaya jelas siapa yang belum — bukan dihilangkan.
                   </p>`
                : ''
            }
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
              <!-- SIMPAN SEMENTARA mendahului tombol Terima, sengaja.
                   Yang paling sering dibutuhkan saat pengecekan dicicil adalah
                   menyimpan tanpa menutup SJ — dan tombol yang lebih jarang
                   dipakai tidak boleh berdiri di tempat yang lebih mudah
                   terpencet. -->
              <button class="btn-save-cek" data-id="${d.id}" style="max-width:220px">💾 Simpan Sementara</button>
              <button class="primary btn-save-receive" data-id="${d.id}" style="max-width:220px">Simpan (Terima)</button>
              <!-- SALAH ALAMAT: penerima juga boleh menolak (0133).
                   Sampai 0133 tidak ada tombol ini sama sekali — kiriman yang
                   salah alamat WAJIB diterima outlet yang salah, lalu dikarang
                   kiriman balik tanpa hubungan apa pun ke aslinya. -->
              <button class="btn-danger btn-tolak-kiriman" data-id="${d.id}" data-code="${esc(d.code ?? '')}"
                      data-dari="${esc(d.from_outlet?.name ?? '')}">Bukan untuk kami</button>
            </div>
          </div>
        </div>`;
        })
        .join('');

    box.querySelector('#disp-refresh').addEventListener('click', renderIncoming);
    box.querySelectorAll('.disp-expand').forEach((btn) =>
      btn.addEventListener('click', () => {
        const body = btn.parentElement.querySelector('.recv-body');
        body.hidden = !body.hidden;
      })
    );

    // Pencarian bahan per kiriman yang sedang diterima.
    box.querySelectorAll('[data-dispatch]').forEach((kartu) =>
      saringTabel(
        kartu.querySelector('.recv-cari-bahan'),
        kartu.querySelectorAll('tbody tr[data-nama]'),
        kartu.querySelector('.recv-cari-info')
      )
    );

    // ---- Kemajuan pengecekan, dihitung dari APA YANG DILIHAT ORANGNYA ----
    //
    // Nilai yang sedang diketik menang atas yang tersimpan: kalau layar
    // menghitung dari server saja, ia akan berkata "3 belum dicek" sementara
    // ketiganya sudah terisi di depan mata orangnya.
    const itemsPer = new Map(incoming.map((d, i) => [d.id, itemsByDispatch[i]]));

    function isianKartu(kartu) {
      const peta = new Map();
      for (const el of kartu.querySelectorAll('.recv-input')) peta.set(el.dataset.item, el.value);
      return peta;
    }

    /**
     * Nilai tiap kotak SAAT BARISNYA DIGAMBAR — yaitu hasil cek yang sudah ada
     * di server waktu layar ini dimuat.
     *
     * Pembanding inilah yang membedakan "saya mengosongkan baris ini" dari
     * "baris ini memang bukan bagian saya". Tanpanya, device yang hanya
     * mengisi separuh tabel akan mengirim `null` untuk separuh lainnya — dan
     * menghapus hitungan device sebelah.
     */
    function isianAwalKartu(kartu) {
      const peta = new Map();
      for (const el of kartu.querySelectorAll('.recv-input')) peta.set(el.dataset.item, el.dataset.awal ?? '');
      return peta;
    }

    function gambarKemajuan(kartu) {
      const id = kartu.dataset.dispatch;
      const items = itemsPer.get(id) ?? [];
      const r = ringkasCek(items, isianKartu(kartu));
      const el = kartu.querySelector(`[data-kemajuan="${id}"]`);
      if (!el) return;
      const jejak = pengecekTerakhir(items, (t) => fmtDateTime(t));
      el.className = `recv-kemajuan${r.selesai ? ' recv-kemajuan-siap' : ''}`;
      el.innerHTML =
        `<strong>${esc(teksKemajuan(r, jejak))}</strong>` +
        (r.belum
          ? `<div class="recv-kemajuan-belum">Belum dicek: ${esc(r.namaBelum.slice(0, 6).join(', '))}${
              r.namaBelum.length > 6 ? `, +${r.namaBelum.length - 6} lagi` : ''
            }</div>`
          : r.susut
          ? `<div class="recv-kemajuan-belum">Selisih kurang dari kiriman: ${formatNum(r.susut)}</div>`
          : '');
    }

    box.querySelectorAll('[data-dispatch]').forEach((kartu) => {
      gambarKemajuan(kartu);
      kartu.addEventListener('input', (e) => {
        if (e.target.classList.contains('recv-input')) gambarKemajuan(kartu);
      });
    });

    // "= dikirim" per baris, dan "Semua sesuai kiriman" untuk seluruh SJ.
    //
    // Ini yang membuat kotak kosong tidak jadi siksaan: kiriman yang memang pas
    // tetap selesai dalam satu ketukan. Bedanya, ketukan itu sekarang PERNYATAAN
    // — bukan nilai bawaan yang tersimpan tanpa ada yang pernah melihatnya.
    box.querySelectorAll('.btn-samakan').forEach((btn) =>
      btn.addEventListener('click', () => {
        const kartu = btn.closest('[data-dispatch]');
        const input = kartu.querySelector(`.recv-input[data-item="${btn.dataset.item}"]`);
        if (!input) return;
        input.value = input.dataset.kirim;
        gambarKemajuan(kartu);
      })
    );
    box.querySelectorAll('.btn-semua-sesuai').forEach((btn) =>
      btn.addEventListener('click', () => {
        const kartu = btn.closest('[data-dispatch]');
        // Baris yang SUDAH diisi tidak ditimpa: hitungan orang lain tidak boleh
        // hilang hanya karena tombol borongan ditekan.
        for (const el of kartu.querySelectorAll('.recv-input')) if (el.value.trim() === '') el.value = el.dataset.kirim;
        gambarKemajuan(kartu);
        toast('Baris yang belum terisi disamakan dengan jumlah kiriman.', 'info');
      })
    );
    box.querySelectorAll('.btn-kosongkan-cek').forEach((btn) =>
      btn.addEventListener('click', () => {
        const kartu = btn.closest('[data-dispatch]');
        for (const el of kartu.querySelectorAll('.recv-input')) el.value = '';
        gambarKemajuan(kartu);
      })
    );

    // ---- SIMPAN SEMENTARA ----
    box.querySelectorAll('.btn-save-cek').forEach((btn) =>
      btn.addEventListener(
        'click',
        sekaliJalan(async () => {
          const kartu = btn.closest('[data-dispatch]');
          try {
            const ket = [...kartu.querySelectorAll('.recv-ket-input')].map((el) => ({ item_id: el.dataset.item, keterangan: el.value }));
            try {
              await lengkapiKeteranganKiriman(btn.dataset.id, ket);
            } catch {
              // Keterangan adalah catatan; hitungannya yang penting.
            }
            // HANYA baris yang disentuh device ini. Lihat `muatanCek`.
            const hasil = await simpanCekKiriman(btn.dataset.id, muatanCek(isianKartu(kartu), isianAwalKartu(kartu)));
            toast(`Tersimpan sementara — ${hasil.dicek ?? 0} dari ${hasil.total ?? 0} bahan sudah dicek. Stok belum bergerak.`, 'success');
            await renderIncoming();
          } catch (error) {
            toast(error.message ?? 'Gagal menyimpan hasil cek.', 'error');
          }
        }, { teks: 'Menyimpan…' })
      )
    );

    // TOLAK KIRIMAN SALAH ALAMAT.
    //
    // Stoknya belum bergerak sama sekali di tahap ini, jadi penolakannya
    // bersih — dan itu dikatakan di dialognya supaya orangnya tidak ragu
    // bahwa ada yang rusak karena menekannya.
    box.querySelectorAll('.btn-tolak-kiriman').forEach((btn) =>
      btn.addEventListener(
        'click',
        sekaliJalan(async () => {
          const isian = await formDialog({
            title: `Tolak kiriman ${btn.dataset.code}?`,
            description:
              `Kiriman ini dari ${btn.dataset.dari}. Kalau memang bukan untuk outlet ini, tolak saja — ` +
              'stoknya belum bergerak sama sekali, jadi tidak ada yang perlu dibetulkan sesudahnya.\n\n' +
              'Pengirimnya akan melihat kiriman ini dibatalkan beserta alasanmu.',
            fields: [
              {
                name: 'alasan',
                label: 'Alasan penolakan',
                type: 'text',
                value: '',
                placeholder: 'mis. salah outlet, harusnya ke CK'
              }
            ],
            submitText: 'Ya, tolak kiriman',
            danger: true
          });
          if (!isian) return;
          if (!String(isian.alasan ?? '').trim()) {
            toast('Sebutkan alasannya supaya pengirim tahu apa yang salah.', 'warning');
            return;
          }
          try {
            await batalkanKiriman(btn.dataset.id, isian.alasan);
            toast(`Kiriman ${btn.dataset.code} ditolak. Pengirimnya akan melihat alasanmu.`, 'success');
          } catch (e) {
            toast(e.message ?? 'Gagal menolak kiriman.', 'error');
            return;
          }
          renderIncoming();
        })
      )
    );

    box.querySelectorAll('.btn-save-receive').forEach((btn) =>
      btn.addEventListener(
        'click',
        // ============ DIKUNCI SEJAK KETUKAN PERTAMA ============
        //
        // Handler ini dulu baru mengunci tombolnya menjelang `receiveDispatch`,
        // dan itu masih aman selama tidak ada `await` sebelum titik itu. Begitu
        // pengambilan hasil cek terbaru ditambahkan di atas, jendelanya jadi
        // nyata: dua ketukan cepat menghasilkan dua penerimaan untuk satu surat
        // jalan — dan yang kedua menggerakkan stok untuk kedua kalinya.
        //
        // `audit-klik-ganda.cjs` yang menemukannya, pada perubahan yang baru
        // saja saya tulis.
        sekaliJalan(async () => {
        const card = btn.closest('[data-dispatch]');
        const isian = isianKartu(card);

        // ============ HASIL CEK TERBARU DIAMBIL DULU ============
        //
        // Layar ini bisa saja digambar SEBELUM device sebelah menyimpan
        // bagiannya. Kalau keputusan "mana yang belum dicek" diambil dari
        // tabel di layar saja, baris yang sudah dihitung staff kitchen
        // terlihat kosong di HP staff bar — lalu dialog di bawah menawarkan
        // "tandai sesuai kiriman" atau "tandai 0", dan pilihan itu MENIMPA
        // hitungan yang sudah ada di server.
        //
        // Penyegaran otomatis tiap 15 detik sengaja DILEWATI selama ada tabel
        // yang sedang diisi (kalau tidak, angka yang sedang diketik hilang di
        // tengah jalan), jadi justru di saat paling genting layarnya paling
        // basi. Satu permintaan di sini menutupnya.
        //
        // Gagalnya TIDAK menghentikan penerimaan: yang hilang cuma
        // kesempatan memperbarui, dan server tetap menolak kalau sungguh ada
        // baris yang belum dicek.
        let terbaru = itemsPer.get(btn.dataset.id) ?? [];
        try {
          terbaru = await getDispatchItems(btn.dataset.id);
          itemsPer.set(btn.dataset.id, terbaru);
          // Baris yang di layar ini MASIH KOSONG diisi dari hasil orang lain.
          // Yang sudah diketik di sini tidak disentuh — hitungan yang sedang
          // dipegang orangnya tidak boleh berubah di bawah tangannya.
          for (const el of card.querySelectorAll('.recv-input')) {
            if (el.value.trim() !== '') continue;
            const dari = terbaru.find((t) => t.id === el.dataset.item);
            if (dari?.dicek_qty == null) continue;
            el.value = round(dari.dicek_qty);
            el.dataset.awal = round(dari.dicek_qty);
          }
          isian.clear();
          for (const [k, v] of isianKartu(card)) isian.set(k, v);
          gambarKemajuan(card);
        } catch {
          /* jaringan — lanjut dengan apa yang ada di layar */
        }

        // BARIS YANG BELUM DICEK TIDAK PERNAH DITEBAK.
        //
        // Dulu kotaknya terisi angka kiriman, jadi menekan Terima tanpa
        // menghitung apa pun menghasilkan catatan yang sama persis dengan
        // hitungan yang teliti. Sekarang yang kosong DITANYAKAN — dan dua
        // jawabannya sama-sama sah; yang tidak sah adalah memilihkannya tanpa
        // memberi tahu.
        const r = ringkasCek(terbaru, isian);
        if (r.belum) {
          const daftar = r.namaBelum.slice(0, 8).join(', ') + (r.namaBelum.length > 8 ? `, +${r.namaBelum.length - 8} lagi` : '');
          const pilih = await formDialog({
            title: `${r.belum} bahan belum dicek`,
            description: `Belum ada hitungannya: ${daftar}. Bagaimana baris-baris itu dicatat?`,
            fields: [
              {
                name: 'aksi',
                label: 'Untuk bahan yang belum dicek',
                type: 'select',
                value: 'batal',
                options: [
                  { value: 'batal', label: 'Batal — saya cek dulu' },
                  { value: 'sesuai', label: 'Tandai diterima SESUAI jumlah kiriman' },
                  { value: 'nol', label: 'Tandai diterima 0 (barangnya tidak ada)' }
                ]
              }
            ],
            submitText: 'Lanjut'
          });
          if (!pilih || pilih.aksi === 'batal') return;
          for (const el of card.querySelectorAll('.recv-input')) {
            if (el.value.trim() !== '') continue;
            el.value = pilih.aksi === 'sesuai' ? el.dataset.kirim : '0';
          }
          gambarKemajuan(card);
          isian.clear();
          for (const [k, v] of isianKartu(card)) isian.set(k, v);
        }

        // HANYA baris yang disentuh device ini — sama seperti Simpan Sementara.
        //
        // Baris milik device sebelah tidak ikut dikirim sama sekali, jadi
        // nilainya di server tidak tersentuh. `receive_dispatch` yang
        // memastikan tidak ada satu pun baris yang masih kosong, dan ia
        // membacanya dari DATABASE — bukan dari muatan ini.
        const items = muatanCek(isian, isianAwalKartu(card)).map((i) => ({
          item_id: i.item_id,
          received_qty: i.dicek_qty,
          dicek_qty: i.dicek_qty
        }));
        const ket = [...card.querySelectorAll('.recv-ket-input')].map((el) => ({ item_id: el.dataset.item, keterangan: el.value }));
        try {
          // KETERANGAN DULU, penerimaannya belakangan.
          //
          // Sesudah `receive_dispatch`, kirimannya berstatus `received` dan
          // 0128 mengunci isinya begitu diekspor ke ESB. Menyimpan keterangan
          // lebih dulu membuat urutannya tidak pernah bergantung pada seberapa
          // cepat orangnya menekan tombol berikutnya.
          //
          // Kegagalannya TIDAK menggagalkan penerimaan: keterangan adalah
          // catatan, sementara stok yang tidak tercatat adalah barang yang
          // hilang dari pembukuan.
          try {
            await lengkapiKeteranganKiriman(btn.dataset.id, ket);
          } catch (e) {
            toast(`Keterangan gagal disimpan (${e.message ?? e}) — penerimaannya tetap dilanjutkan.`, 'warning');
          }
          const hasil = await receiveDispatch(btn.dataset.id, items);
          const { code, waText } = await emitSuratJalan(btn.dataset.id, {
            showReceived: true,
            title: 'BUKTI TERIMA',
            unduhPdf: false
          });

          // PENGIRIMNYA DISEBUT NAMANYA, bukan diasumsikan CK.
          //
          // Sejak transfer antar outlet dan retur ke CK dipakai, "Stok CK
          // berkurang" bisa keliru dua arah sekaligus: pada retur, yang
          // berkurang justru stok outlet, dan yang bertambah stok CK. Kalimat
          // yang salah arah di layar konfirmasi adalah cara tercepat membuat
          // orang berhenti percaya pada angkanya.
          const asal = incoming.find((d) => d.id === btn.dataset.id)?.from_outlet?.name ?? 'outlet asal';

          // SUSUT DISEBUT ANGKANYA, bukan didiamkan. Selisih kirim-vs-terima yang
          // tidak pernah dikatakan akan ditemukan berminggu-minggu kemudian
          // sebagai angka opname yang tidak bisa dijelaskan siapa pun.
          toast(
            Number(hasil?.susut) > 0
              ? `Surat jalan ${code ?? ''} diterima. Stok ${asal} berkurang & stok di sini bertambah — ${formatNum(hasil.susut)} susut di perjalanan.`
              : `Surat jalan ${code ?? ''} diterima. Stok ${asal} berkurang & stok di sini bertambah.`,
            Number(hasil?.susut) > 0 ? 'warning' : 'success'
          );
          await loadStock();
          renderIncoming();
          showTab();
          await shareDialog({
            title: `Bukti Terima ${code ?? ''}`,
            helper:
              'Teksnya sudah memuat jumlah diterima beserta keterangan tiap baris. ' +
              'Kalau butuh PDF-nya, buka "Riwayat & Dokumen" lalu unduh dari sana.',
            defaultMessage: waText
          });
        } catch (error) {
          toast(error.message ?? 'Gagal konfirmasi.', 'error');
        }
        }, { teks: 'Menyimpan…' })
      )
    );
  }

  /**
   * @param {{showReceived: boolean, title: string, unduhPdf?: boolean}} o
   *
   * `unduhPdf` MATI untuk Bukti Terima.
   *
   *   "bila staff sudah tap simpan (terima) hilangkan otomatis download pdf
   *    ke device mereka"
   *
   * Dan memang: yang menekan Terima adalah staff outlet yang baru selesai
   * menghitung barang. Berkas PDF yang mendarat di HP-nya tidak dibutuhkan
   * siapa pun di situ — yang perlu dikirim ke CK adalah angkanya, dan itu
   * sudah ada di teks bagikannya. Yang tertinggal cuma folder Unduhan yang
   * penuh berkas yang tidak pernah dibuka.
   *
   * Surat jalannya sendiri (sisi CK, saat MENGIRIM) tetap mengunduh: di sana
   * kertasnya ikut berangkat bersama barang.
   */
  async function emitSuratJalan(dispatchId, { showReceived, title, unduhPdf = true }) {
    const { header, items } = await getDispatchForPdf(dispatchId);
    const data = {
      code: header.code,
      title,
      fromName: header.from_outlet?.name ?? '-',
      toName: header.to_outlet?.name ?? '-',
      dateStr: new Date(header.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }),
      notes: header.notes,
      showReceived,
      items: items.map((it) => ({
        name: it.products?.name,
        unit: it.products?.base_unit,
        sent: it.sent_qty,
        received: it.received_qty,
        // Ikut ke kertas sejak 0132 — lihat catatan di `dispatch-pdf.js`.
        ordered: it.ordered_qty,
        keterangan: it.keterangan
      }))
    };
    if (unduhPdf) {
      try {
        await buildSuratJalanPDF(data);
      } catch (error) {
        toast(error.message ?? 'Gagal membuat PDF.', 'error');
      }
    }
    return { code: header.code, waText: suratJalanWaText(data) };
  }

  await loadStock();
  buildTabs();
  renderIncoming();

  // Auto-refresh tab "masuk" tiap 15 detik, dilewati bila ada tabel yang sedang diisi.
  const pollTimer = setInterval(() => {
    if (!document.body.contains(container)) {
      clearInterval(pollTimer);
      return;
    }
    if (container.querySelector('.recv-body:not([hidden])') || container.querySelector('.ord-body:not([hidden])')) return;
    renderIncoming();
    if (state.tab === 'orders-in') showTab();
  }, 15000);
}

function round(n) {
  return Math.round(Number(n) * 100) / 100;
}
function fmtDateTime(iso) {
  return new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
