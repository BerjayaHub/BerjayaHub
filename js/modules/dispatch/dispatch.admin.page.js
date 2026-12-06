import {
  listDispatchesAdmin,
  listItemKirimanAdmin,
  DISPATCH_STATUS,
  listSubkategoriSayur,
  aturSubkategoriSayur
} from './dispatch.service.js';
import { bukaDokumen } from './dokumen-ui.js';
import { loadingHtml, sekaliJalan } from '../../core/loading.js';
import { monthRangeWIB, isoFrom, isoTo } from '../../core/dates.js';
import { listMyOutlets } from '../../core/my-outlets.js';
import { sayaAdminBu } from '../../core/base-scope.js';
import {
  susunPilihanSubkategori,
  jumlahBahanTerpilih,
  ringkasPilihan,
  catatanPilihan,
  kunciSub
} from './pilihan-subkategori.js';
import { exportSheetsXLSX } from '../../core/xlsx.js';
import { exportTablePDF } from '../../core/pdf.js';
import { toast, confirmDialog } from '../../core/ui.js';
import { listProducts, listRecipesFull, computeCosts } from '../product/product.service.js';
import { KOLOM_RINCIAN, KOLOM_REKAP, susunRekapKiriman, ringkasKiriman } from './rekap-kiriman.js';

const STATUS_BADGE = { draft: 'badge-pending', sent: 'badge', received: 'badge-approved', cancelled: 'badge-cancelled' };

export async function renderDispatchAdminPage(container, { businessUnitId }) {
  const range = monthRangeWIB();
  // Gagal memuat outlet TIDAK mematikan halaman: daftar dokumennya tetap bisa
  // dibaca, yang hilang cuma dua saringan tambahan.
  const outlets = await listMyOutlets(businessUnitId).catch(() => []);
  const opsiOutlet = outlets.map((o) => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('');

  container.innerHTML = `
    <h1>Pengiriman</h1>
    <div class="inline-card" style="display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end">
      <div class="field" style="margin:0"><label>Status</label>
        <select id="dp-status"><option value="">Semua</option>${Object.entries(DISPATCH_STATUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      </div>
      <div class="field" style="margin:0;max-width:200px"><label>Dari outlet</label>
        <select id="dp-from-outlet"><option value="">Semua outlet</option>${opsiOutlet}</select>
      </div>
      <div class="field" style="margin:0;max-width:200px"><label>Ke outlet</label>
        <select id="dp-to-outlet"><option value="">Semua outlet</option>${opsiOutlet}</select>
      </div>
      <div class="field" style="margin:0"><label>Dari</label><input type="date" id="dp-from" value="${range.from}" /></div>
      <div class="field" style="margin:0"><label>Sampai</label><input type="date" id="dp-to" value="${range.to}" /></div>
      <button class="primary" id="dp-go" style="max-width:120px">Tampilkan</button>
    </div>

    <!-- UNDUHAN BARANG, bukan unduhan dokumen.
         Tabel di bawah berisi SURAT JALAN; yang dipertanyakan orang justru
         BARANGNYA — "bulan ini Serpong menerima apa saja dari CK". Sebelum ini
         satu-satunya jalan adalah membuka surat jalan satu per satu lalu
         menggabungkannya sendiri di Excel. -->
    <div class="inline-card" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px">
      <button id="dp-xlsx">⇩ Excel barang terkirim</button>
      <button id="dp-pdf">⇩ PDF barang terkirim</button>
      <span style="font-size:0.78rem;color:var(--color-text-muted)">
        Satu berkas, dua sheet: <strong>Rincian</strong> per baris barang, dan <strong>Rekap</strong> yang
        menjumlahkannya per barang. Mengikuti saringan di atas.
      </span>
    </div>

    <!-- ============ SETELAN ORDER SAYUR (0197) ============

         Di sini, bukan di Master Produk. Yang disetel bukan sifat produknya
         melainkan JALUR PENGADAANNYA — bahan mana yang dibelikan CK ke
         supplier, bukan diambil dari stoknya. Itu keputusan modul Pengiriman,
         dan tempat orang mencarinya adalah layar tempat ordernya hidup.

         Daftarnya SENGAJA tidak hardcode di kode layar. "Bahan Kitchen /
         fresh food" benar hari ini; begitu ada "sayur beku" atau "buah",
         saringan yang ditulis di JS akan membuat Admin BU menambah
         sub-kategori lalu tidak melihat apa pun berubah. -->
    <div class="inline-card" id="dp-sayur-panel" style="margin-top:10px">
      <h3 style="margin:0 0 6px">🥬 Setelan Order Sayur</h3>
      <p class="report-note" style="margin:0 0 10px">
        Bahan yang boleh masuk <strong>Order Sayur</strong> outlet — yaitu yang <strong>dibelikan CK ke
        supplier</strong>, bukan diambil dari stok CK. Pilih <strong>satu atau beberapa sub-kategori</strong>
        dari daftar di bawah; isinya diambil dari Master Produk BU ini, jadi ejaannya pasti cocok.
        Jumlah bahan di tiap sub-kategori ikut disebut supaya kamu tidak perlu menebak.
        <br /><br />
        Daftar ini juga dijaga di sisi server: bahan di luar sub-kategori ini <strong>ditolak</strong> walau
        layarnya ditembus. Mengosongkan daftar berarti <strong>mematikan</strong> fitur Order Sayur di BU ini.
      </p>
      <!-- DIPILIH DARI DAFTAR, TIDAK DIKETIK.
           Kotak teks berkoma menuntut admin mengingat ejaan yang dipakai
           Master Produk, dan ejaan yang meleset tersimpan DENGAN SUKSES lalu
           menghasilkan daftar bahan kosong di tangan staff berjam-jam
           kemudian. Yang bisa dipilih di sini hanyalah ejaan yang memang ada. -->
      <div class="field" style="max-width:520px">
        <label>Sub-kategori yang dianggap sayur</label>
        <div class="subpick" id="dp-sayur-pick">
          <button type="button" class="subpick-tombol" id="dp-sayur-tombol" aria-expanded="false">
            <span id="dp-sayur-ringkas">Memuat daftar sub-kategori…</span>
            <span class="subpick-panah">▾</span>
          </button>
          <div class="subpick-panel" id="dp-sayur-panel-list" hidden>
            <input type="text" class="subpick-cari" id="dp-sayur-cari" placeholder="cari sub-kategori…" />
            <div class="subpick-daftar" id="dp-sayur-daftar"></div>
          </div>
        </div>
      </div>
      <div id="dp-sayur-chip" class="subpick-chips"></div>
      <p id="dp-sayur-catatan" class="report-note" style="margin:0 0 10px"></p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <button class="primary" id="dp-sayur-simpan" style="max-width:200px">Simpan Daftar</button>
        <span id="dp-sayur-info" style="font-size:0.8rem;color:var(--color-text-muted)"></span>
      </div>
      <p class="error-text" id="dp-sayur-error"></p>
    </div>

    <div id="dp-result"></div>
  `;
  await pasangSetelanSayur(container, businessUnitId);
  const go = () => load(container, businessUnitId);
  container.querySelector('#dp-go').addEventListener('click', go);
  container.querySelector('#dp-xlsx').addEventListener('click', sekaliJalan(() => unduh(container, businessUnitId, 'xlsx'), { teks: 'Menyiapkan…' }));
  container.querySelector('#dp-pdf').addEventListener('click', sekaliJalan(() => unduh(container, businessUnitId, 'pdf'), { teks: 'Menyiapkan…' }));
  await go();
}

/**
 * Kotak sub-kategori Order Sayur: muat nilai sekarang, simpan yang baru.
 *
 * JUMLAH PRODUK YANG KENA SELALU DISEBUT — dan itu seluruh gunanya fungsi ini
 * di luar menyimpan teks. Admin mengetik "fresh food" lalu menyimpan; tanpa
 * angka itu, satu-satunya cara ia tahu daftarnya kena bahan yang benar adalah
 * menelepon outlet dan menyuruhnya membuka Order Sayur. Salah ketik
 * ("freshfood") menyimpan dengan sukses dan menghasilkan daftar kosong di
 * tangan staff, berjam-jam kemudian, tanpa satu pun galat.
 */
async function pasangSetelanSayur(container, businessUnitId) {
  const panel = container.querySelector('#dp-sayur-panel');
  const info = container.querySelector('#dp-sayur-info');
  const galat = container.querySelector('#dp-sayur-error');
  const tombol = container.querySelector('#dp-sayur-tombol');
  if (!tombol) return;

  // ============ PANELNYA HILANG UNTUK YANG TIDAK BOLEH MENYIMPANNYA ============
  //
  // `atur_subkategori_sayur` menolak siapa pun selain admin BU (0197), jadi
  // datanya sudah aman tanpa pemeriksaan di sini. Yang tidak aman adalah
  // WAKTU orangnya: admin outlet memilih daftarnya, menekan Simpan, dan baru
  // di situ tahu ia tidak berhak. Tombol yang dipastikan gagal lebih buruk
  // daripada tidak ada tombol.
  //
  // `sayaAdminBu` gagal = false (lihat base-scope.js): untuk pertanyaan
  // tentang wewenang, keraguan menutup.
  if (!(await sayaAdminBu(businessUnitId))) {
    if (panel) panel.remove();
    return;
  }

  const daftarEl = container.querySelector('#dp-sayur-daftar');
  const panelList = container.querySelector('#dp-sayur-panel-list');
  const ringkasEl = container.querySelector('#dp-sayur-ringkas');
  const chipEl = container.querySelector('#dp-sayur-chip');
  const catatanEl = container.querySelector('#dp-sayur-catatan');
  const cariEl = container.querySelector('#dp-sayur-cari');
  const simpanEl = container.querySelector('#dp-sayur-simpan');

  let pilihan = [];
  // Salinan daftar saat layar dibuka. Dipakai untuk menolak penyimpanan yang
  // tidak mengubah apa pun — dan, lebih penting, sebagai pembanding saat
  // seluruh daftar hendak dikosongkan.
  let awalKunci = [];

  const simpanDimatikan = (alasan) => {
    if (!simpanEl) return;
    simpanEl.disabled = Boolean(alasan);
    simpanEl.title = alasan ?? '';
  };

  const gambar = () => {
    const cari = (cariEl?.value ?? '').trim().toLowerCase();
    const terlihat = pilihan.filter((p) => !cari || p.nilai.toLowerCase().includes(cari));

    daftarEl.innerHTML = terlihat.length
      ? terlihat
          .map(
            (p) => `
            <label class="subpick-baris${p.dipilih ? ' subpick-aktif' : ''}">
              <input type="checkbox" data-sub="${esc(p.nilai)}"${p.dipilih ? ' checked' : ''} />
              <span class="subpick-nama">${esc(p.nilai)}</span>
              ${
                // ANGKANYA IKUT DI TIAP BARIS. "fresh food (24)" dan
                // "fresh food (0)" adalah perbedaan antara setelan yang
                // bekerja dan setelan yang terlihat bekerja — dan tanpa
                // angkanya keduanya tampak sama persis.
                p.adaDiProduk
                  ? `<span class="subpick-jumlah${p.jumlah ? '' : ' subpick-kosong'}">${p.jumlah} bahan</span>`
                  : '<span class="subpick-jumlah subpick-kosong">tidak ada di Master Produk</span>'
              }
              ${p.kategori ? `<span class="subpick-kategori">${esc(p.kategori)}</span>` : ''}
            </label>`
          )
          .join('')
      : '<p style="margin:8px;font-size:0.82rem;color:var(--color-text-muted)">Tidak ada sub-kategori yang cocok.</p>';

    ringkasEl.textContent = ringkasPilihan(pilihan);
    const total = jumlahBahanTerpilih(pilihan);
    const terpilih = pilihan.filter((p) => p.dipilih);

    chipEl.innerHTML = terpilih.length
      ? terpilih
          .map(
            (p) =>
              `<span class="subpick-chip${p.adaDiProduk ? '' : ' subpick-chip-hilang'}">${esc(p.nilai)}
                 <button type="button" class="subpick-buang" data-sub="${esc(p.nilai)}" title="Hapus dari daftar">×</button>
               </span>`
          )
          .join('')
      : '';

    // Jumlah bahannya dihitung DI LAYAR, sebelum disimpan. Angka dari server
    // baru datang sesudahnya, dan itu terlambat untuk pertanyaan "kalau aku
    // centang ini, kena apa saja?".
    info.textContent = terpilih.length
      ? `${terpilih.length} sub-kategori dipilih, mencakup ${total} bahan.`
      : 'Belum ada sub-kategori dipilih.';
    info.style.color = terpilih.length && !total ? 'var(--color-danger)' : 'var(--color-text-muted)';

    const catatan = catatanPilihan(pilihan);
    catatanEl.innerHTML = catatan.length ? catatan.map((k) => `⚠️ ${esc(k)}`).join('<br />') : '';
    catatanEl.style.color = catatan.length ? 'var(--color-danger)' : '';
  };

  const setel = (nilai, nyala) => {
    const k = kunciSub(nilai);
    const p = pilihan.find((x) => kunciSub(x.nilai) === k);
    if (p) p.dipilih = nyala;
    gambar();
  };

  // ---- Muat daftarnya: master produk + yang sudah tersimpan ----
  //
  // KEDUANYA HARUS BERHASIL. Kalau salah satunya gagal dan layar tetap
  // menggambar daftar, yang terlihat adalah daftar yang masuk akal tapi
  // kurang — dan menekan Simpan di atasnya akan MENGHAPUS apa yang tidak
  // sempat dimuat. Itu persis bentuk kegagalan yang dikejar di seluruh repo
  // ini: gagal yang terlihat seperti berhasil.
  try {
    const [produk, tersimpan] = await Promise.all([
      listProducts(businessUnitId),
      listSubkategoriSayur(businessUnitId)
    ]);
    pilihan = susunPilihanSubkategori(produk, tersimpan ?? []);
    awalKunci = pilihan.filter((p) => p.dipilih).map((p) => kunciSub(p.nilai)).sort();
    if (!pilihan.length) {
      galat.textContent =
        'Belum ada satu pun produk ber-sub-kategori di BU ini. Isi kolom Sub-kategori di Master Produk dulu — ' +
        'tanpa itu tidak ada yang bisa dipilih di sini.';
      simpanDimatikan('Belum ada sub-kategori di Master Produk.');
    }
    gambar();
  } catch (error) {
    // Layarnya TIDAK digambar separuh. Tombol simpannya dimatikan, bukan
    // dibiarkan hidup di atas daftar yang tidak lengkap.
    ringkasEl.textContent = 'Daftar gagal dimuat';
    galat.textContent =
      `Daftar sub-kategori gagal dimuat: ${error.message ?? error}. ` +
      'Tombol Simpan dimatikan — menyimpan di atas daftar yang tidak lengkap akan menghapus setelan yang sudah ada.';
    simpanDimatikan('Daftar belum berhasil dimuat.');
    return;
  }

  // ---- Buka/tutup dropdownnya ----
  const tutup = () => {
    panelList.hidden = true;
    tombol.setAttribute('aria-expanded', 'false');
  };
  tombol.addEventListener('click', () => {
    const buka = panelList.hidden;
    panelList.hidden = !buka;
    tombol.setAttribute('aria-expanded', String(buka));
    if (buka) cariEl?.focus();
  });
  // Klik di luar menutupnya. Dipasang di `document` dan memeriksa `contains`:
  // panel yang hanya bisa ditutup lewat tombolnya sendiri akan menutupi isi
  // halaman di layar HP.
  document.addEventListener('click', (e) => {
    if (!container.contains(e.target)) return tutup();
    if (!e.target.closest('#dp-sayur-pick')) tutup();
  });
  cariEl?.addEventListener('input', gambar);

  // Centang/hapus centang. Didelegasikan ke wadahnya karena daftarnya
  // digambar ulang tiap kali dicari atau dicentang.
  daftarEl.addEventListener('change', (e) => {
    const kotak = e.target.closest('input[type="checkbox"]');
    if (!kotak) return;
    setel(kotak.dataset.sub, kotak.checked);
  });
  chipEl.addEventListener('click', (e) => {
    const buang = e.target.closest('.subpick-buang');
    if (buang) setel(buang.dataset.sub, false);
  });

  simpanEl?.addEventListener(
    'click',
    sekaliJalan(async () => {
      galat.textContent = '';
      const daftar = pilihan.filter((p) => p.dipilih).map((p) => p.nilai);
      const kini = daftar.map(kunciSub).sort();
      if (JSON.stringify(kini) === JSON.stringify(awalKunci)) {
        galat.textContent = 'Tidak ada yang berubah.';
        return;
      }

      // ============ MENGOSONGKAN DAFTAR DITANYAKAN DULU ============
      //
      // Ia mematikan fitur Order Sayur untuk seluruh outlet di BU ini, dan
      // dari sisi layar ia terlihat sama saja dengan perubahan biasa: satu
      // centang terakhir dilepas, satu tombol ditekan. Yang merasakannya
      // adalah staff di outlet, besok pagi.
      if (!daftar.length && awalKunci.length) {
        const ok = await confirmDialog({
          title: 'Kosongkan daftar sub-kategori?',
          message:
            'Fitur Order Sayur akan MATI di BU ini — outlet tidak bisa membuat order sayur sama sekali, dan ' +
            'tombolnya menolak dengan pesan "belum disetel".\n\nDraft sayur yang sudah ada tidak dihapus.',
          confirmText: 'Ya, kosongkan',
          danger: true
        });
        if (!ok) return;
      }

      try {
        const hasil = await aturSubkategoriSayur(businessUnitId, daftar);
        awalKunci = kini;
        // Angka dari SERVER dipakai untuk mengabarkan hasilnya, bukan hitungan
        // layar: kalau keduanya berbeda, yang benar adalah yang server lihat —
        // dan itu yang akan dilihat staff.
        const jumlah = Number(hasil?.produk ?? 0);
        toast(
          jumlah
            ? `Disimpan: ${daftar.length} sub-kategori, ${jumlah} bahan masuk Order Sayur.`
            : `Disimpan, tapi TIDAK ada bahan yang cocok — staff akan melihat daftar kosong.`,
          jumlah || !daftar.length ? 'success' : 'error'
        );
        gambar();
      } catch (error) {
        galat.textContent = error.message ?? 'Gagal menyimpan daftar.';
      }
    })
  );
}

/** Saringan yang sedang aktif — dibaca SEKALI, dipakai daftar & unduhan. */
function saringan(container) {
  return {
    status: container.querySelector('#dp-status').value || '',
    fromOutletId: container.querySelector('#dp-from-outlet')?.value || '',
    toOutletId: container.querySelector('#dp-to-outlet')?.value || '',
    from: container.querySelector('#dp-from').value,
    to: container.querySelector('#dp-to').value
  };
}

/**
 * Kalimat "yang sedang disaring", untuk subjudul berkas.
 *
 * Berkas yang tidak menyebutkan saringannya terlihat seperti laporan LENGKAP
 * di tangan orang yang menerimanya — dan ia tidak punya cara tahu ia cuma
 * melihat sebagian. Kesalahan yang sama baru dibereskan di modul Aset.
 */
function ringkasSaringan(s, namaOutlet) {
  const bagian = [`${s.from} s/d ${s.to}`];
  if (s.status) bagian.push(`Status: ${DISPATCH_STATUS[s.status] ?? s.status}`);
  if (s.fromOutletId) bagian.push(`Dari: ${namaOutlet.get(s.fromOutletId) ?? s.fromOutletId}`);
  if (s.toOutletId) bagian.push(`Ke: ${namaOutlet.get(s.toOutletId) ?? s.toOutletId}`);
  return bagian.join(' · ');
}

async function load(container, businessUnitId) {
  const s = saringan(container);
  const result = container.querySelector('#dp-result');
  result.innerHTML = loadingHtml('Memuat…', { baris: 5 });
  let rows;
  try {
    // SATU saringan, dipakai tabel DAN unduhan — keduanya menyaring di server
    // dengan argumen yang sama. Menyaring tabelnya di klien akan membuat dua
    // jawaban yang cepat atau lambat berbeda, dan bedanya cuma terlihat kalau
    // seseorang membandingkan layar dengan berkasnya.
    rows = await listDispatchesAdmin({
      businessUnitId,
      status: s.status,
      fromOutletId: s.fromOutletId,
      toOutletId: s.toOutletId,
      dateFrom: isoFrom(s.from),
      dateTo: isoTo(s.to)
    });
  } catch (error) {
    result.innerHTML = `<p class="error-text">${esc(error.message ?? error)}</p>`;
    return;
  }

  result.innerHTML = `
    <div class="table-scroll"><table class="data-table" style="margin-top:16px">
      <thead><tr><th>No. Surat Jalan</th><th>Waktu</th><th>Dari</th><th>Ke</th><th>Status</th><th>Pengirim</th><th>Penerima</th></tr></thead>
      <tbody>
        ${rows
          .map(
            (d) => `<tr>
              <td>
                <button class="btn-dp-detail" data-id="${d.id}" title="Lihat & unduh dokumen"
                  style="font-family:ui-monospace,Menlo,monospace;font-size:0.8rem">${esc(d.code ?? '(tanpa nomor)')}</button>
              </td>
              <td style="font-size:0.8rem">${fmtDateTime(d.created_at)}</td>
              <td>${esc(d.from_outlet?.name ?? '-')}</td>
              <td>${esc(d.to_outlet?.name ?? '-')}</td>
              <td><span class="badge ${STATUS_BADGE[d.status] ?? ''}">${DISPATCH_STATUS[d.status] ?? d.status}</span></td>
              <td>${esc(d.sender?.full_name ?? '-')}</td>
              <td>${esc(d.receiver?.full_name ?? '-')}</td>
            </tr>`
          )
          .join('') || '<tr><td colspan="7">Tidak ada data.</td></tr>'}
      </tbody>
    </table></div>
  `;
  // Nomor dokumen bisa diketuk -> dialog rincian + unduh PDF/xlsx.
  // Versi Admin BERNILAI: rekap yang dibaca admin butuh angka modalnya.
  result.querySelectorAll('.btn-dp-detail').forEach((btn) =>
    btn.addEventListener(
      'click',
      sekaliJalan(() => bukaDokumen({ jenis: 'dispatch', id: btn.dataset.id, businessUnitId, denganNilai: true }))
    )
  );
}

/**
 * Unduh BARANG-nya, bukan daftar dokumennya.
 *
 * Kedua bentuk disusun dari SATU penelusuran (`susunRekapKiriman`), jadi total
 * sheet Rincian dan sheet Rekap tidak bisa berbeda. Menyusunnya terpisah akan
 * menghasilkan dua angka yang tidak ada layarnya bisa menjelaskan selisihnya.
 */
async function unduh(container, businessUnitId, bentuk) {
  const s = saringan(container);
  let items;
  let biaya = new Map();
  try {
    // HPP diambil BERSAMAAN, bukan sesudahnya: keduanya tidak saling
    // bergantung, dan menunggunya berurutan membuat unduhan sebulan terasa
    // dua kali lebih lama tanpa alasan.
    const [daftar, products, recipes] = await Promise.all([
      listItemKirimanAdmin({
        businessUnitId,
        status: s.status,
        fromOutletId: s.fromOutletId,
        toOutletId: s.toOutletId,
        dateFrom: isoFrom(s.from),
        dateTo: isoTo(s.to)
      }),
      listProducts(businessUnitId),
      listRecipesFull(businessUnitId)
    ]);
    items = daftar;
    biaya = computeCosts(products, recipes);
  } catch (error) {
    return toast(error.message ?? 'Gagal mengambil data kiriman.', 'error');
  }

  if (!items.length) return toast('Tidak ada barang terkirim pada saringan ini.', 'warning');

  const hasil = susunRekapKiriman({ items, biaya, labelStatus: DISPATCH_STATUS });
  const r = ringkasKiriman(hasil);
  const namaOutlet = new Map(
    [...container.querySelectorAll('#dp-from-outlet option')].filter((o) => o.value).map((o) => [o.value, o.textContent])
  );
  const sub = ringkasSaringan(s, namaOutlet);
  // Angka yang dikatakan APA ADANYA. "belum diterima" disebut di subjudul
  // berkasnya, bukan cuma di layar — yang membuka berkasnya seminggu lagi cuma
  // punya berkasnya.
  const catatan = `${sub} · ${r.dokumen} surat jalan · ${r.baris} baris · ${r.barang} jenis barang${
    r.belum ? ` · ${r.belum} baris belum diterima` : ''
  }`;
  const nama = `barang-terkirim-${s.from}_${s.to}`;

  try {
    if (bentuk === 'xlsx') {
      await exportSheetsXLSX({
        filename: nama,
        sheets: [
          { name: 'Rincian', title: 'Barang Terkirim — Rincian', subtitle: catatan, columns: KOLOM_RINCIAN, rows: hasil.rincian },
          { name: 'Rekap per Barang', title: 'Barang Terkirim — Rekap per Barang', subtitle: catatan, columns: KOLOM_REKAP, rows: hasil.rekap }
        ]
      });
    } else {
      // PDF memuat REKAP-nya saja, dan itu disengaja: rincian sebulan bisa
      // ratusan baris, dan PDF ratusan baris tidak dibaca siapa pun. Yang
      // butuh rinciannya mengunduh Excel-nya — di sana ia bisa disaring.
      await exportTablePDF({
        title: 'Barang Terkirim — Rekap per Barang',
        subtitle: catatan,
        filename: nama,
        orientation: 'landscape',
        columns: KOLOM_REKAP,
        rows: hasil.rekap
      });
    }
    toast(
      r.belum
        ? `Berkas terunduh — ${r.belum} baris belum diterima, jadi kolom Diterima & Selisih-nya sengaja kosong.`
        : 'Berkas terunduh.',
      r.belum ? 'warning' : 'success'
    );
  } catch (error) {
    toast(error.message ?? 'Gagal membuat berkas.', 'error');
  }
}

function fmtDateTime(iso) {
  return new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
