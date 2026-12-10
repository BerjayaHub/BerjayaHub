import { formatNum, formatRupiah } from '../../core/format.js';
import {
  listSalesReport,
  listSalesTransaksi,
  ubahPenjualan,
  hapusPenjualan,
  catatPenjualanSusulan,
  pratinjauHitungUlangHarga,
  hitungUlangHargaPenjualan,
  todayWIB
} from './sales.service.js';
import { listProducts } from '../product/product.service.js';
import { listMenuAktifOutlet } from '../menu/menu-outlet.service.js';
import { renderSearchSelect, wireSearchSelect } from '../../core/ui.js';
import { monthRangeWIB } from '../../core/dates.js';
import { listMyOutlets, PESAN_TANPA_OUTLET } from '../../core/my-outlets.js';
import { sayaAdminBu } from '../../core/base-scope.js';
import { loadingHtml, sekaliJalan } from '../../core/loading.js';
import { toast, formDialog, confirmDialog } from '../../core/ui.js';

/**
 * Admin Portal — Penjualan.
 *
 * DUA TAB, DUA PERTANYAAN YANG BERBEDA:
 *
 *   Rekap     "menu apa yang laku, berapa omzetnya"  -> diagregat per menu
 *   Transaksi "baris mana yang salah ketik"          -> satu baris per transaksi
 *
 * Sebelum ini hanya ada Rekap, dan itulah sebabnya kesalahan input tidak bisa
 * dibetulkan lewat Admin Portal sama sekali: wewenangnya sudah ada di database
 * sejak 0101 (`boleh_ubah_penjualan` mengizinkan `is_bu_admin` kapan pun), tapi
 * tidak ada baris yang bisa ditekan.
 *
 * Menggabungkan keduanya jadi satu tabel sempat saya pertimbangkan dan saya
 * tolak: yang membaca rekap sedang menilai penjualan, yang membuka transaksi
 * sedang mencari kesalahan. Tabel yang melayani keduanya sekaligus akan penuh
 * kolom yang tidak dipakai separuh pembacanya.
 */
const SEBAB_BUKAN_ADMIN_BU =
  'Koreksi penjualan tanggal lampau hanya boleh dilakukan Admin BU. Transaksi hari ini bisa dibetulkan pencatatnya sendiri lewat Staff App.';

const TAB = [
  { key: 'rekap', label: '📊 Rekap per Menu' },
  { key: 'transaksi', label: '🧾 Transaksi & Koreksi' }
];

export async function renderSalesAdminPage(container, { businessUnitId }) {
  const outlets = (await listMyOutlets(businessUnitId).catch(() => [])).map((o) => ({ id: o.id, name: o.name }));

  // ============ KOREKSI PENJUALAN LAMPAU = WEWENANG ADMIN BU ============
  //
  // `boleh_ubah_penjualan()` hanya mengizinkan pencatatnya sendiri pada hari
  // yang sama, atau admin BU untuk tanggal kapan pun. Layar ini justru dipakai
  // untuk tanggal LAMPAU, jadi bagi admin outlet tombolnya selalu berakhir
  // dengan penolakan — sesudah ia mengisi jumlah baru dan alasan koreksinya.
  //
  // Gagal memeriksa = dianggap TIDAK berwenang; membuka tombolnya saat
  // jaringan bermasalah adalah arah kegagalan yang salah.
  const bolehKoreksi = await sayaAdminBu(businessUnitId).catch(() => false);
  if (!outlets.length) {
    container.innerHTML = `<h1>Penjualan</h1><p style="color:var(--color-text-muted)">${PESAN_TANPA_OUTLET}</p>`;
    return;
  }
  const range = monthRangeWIB();
  const state = { tab: 'rekap', outletId: '', from: range.from, to: range.to };

  container.innerHTML = `
    <h1 style="margin-bottom:6px">Penjualan</h1>

    <div class="panel-lengket-atas">
      <div class="tab-bar" id="sr-tabs"></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin-top:8px">
        <div class="field" style="margin:0;flex:1;min-width:130px"><label>Outlet</label>
          <select id="sr-outlet"><option value="">Semua</option>${outlets
            .map((o) => `<option value="${o.id}">${esc(o.name)}</option>`)
            .join('')}</select>
        </div>
        <div class="field" style="margin:0;min-width:135px"><label>Dari</label><input type="date" id="sr-from" value="${state.from}" /></div>
        <div class="field" style="margin:0;min-width:135px"><label>Sampai</label><input type="date" id="sr-to" value="${state.to}" /></div>
        <button class="primary" id="sr-go" style="max-width:130px">Tampilkan</button>
      </div>
    </div>
    <div id="sr-result" style="margin-top:8px"></div>
  `;

  const bacaSaringan = () => {
    state.outletId = container.querySelector('#sr-outlet').value || '';
    state.from = container.querySelector('#sr-from').value;
    state.to = container.querySelector('#sr-to').value;
  };

  const muat = async () => {
    bacaSaringan();
    const hasil = container.querySelector('#sr-result');
    hasil.innerHTML = loadingHtml('Memuat…', { baris: 5 });
    try {
      if (state.tab === 'rekap') await gambarRekap(hasil, businessUnitId, state);
      // `bolehKoreksi` & `outlets` DIOPER, bukan dibaca dari lingkup atas.
      //
      // `gambarTransaksi` adalah fungsi TINGKAT BERKAS, bukan fungsi bersarang
      // di dalam `renderSalesAdminPage` — jadi ia tidak melihat variabel yang
      // dideklarasikan di sana. Membacanya dari sana melempar
      // "bolehKoreksi is not defined" SAAT TOMBOL TAMPILKAN DITEKAN, bukan
      // saat berkasnya dimuat: `node --check` hijau, audit sintaks hijau,
      // dan yang menemukannya adalah orang yang membuka tabnya.
      else await gambarTransaksi(hasil, businessUnitId, state, muat, { bolehKoreksi, outlets });
    } catch (error) {
      hasil.innerHTML = `<p class="error-text">${esc(error.message ?? error)}</p>`;
    }
  };

  const gambarTab = () => {
    container.querySelector('#sr-tabs').innerHTML = TAB.map(
      (t) => `<button class="tab-btn ${t.key === state.tab ? 'active' : ''}" data-tab="${t.key}">${t.label}</button>`
    ).join('');
    container.querySelectorAll('#sr-tabs [data-tab]').forEach((b) =>
      b.addEventListener('click', () => {
        state.tab = b.dataset.tab;
        gambarTab();
        muat();
      })
    );
  };

  container.querySelector('#sr-go').addEventListener('click', muat);
  gambarTab();
  await muat();
}

// =====================================================================
// TAB 1 — REKAP PER MENU (tidak berubah dari sebelumnya)
// =====================================================================
async function gambarRekap(hasil, businessUnitId, state) {
  const rows = await listSalesReport({
    businessUnitId,
    outletId: state.outletId,
    dateFrom: state.from || '',
    dateTo: state.to || ''
  });

  const byProduct = new Map();
  let totalRevenue = 0;
  let totalQty = 0;
  for (const r of rows) {
    const key = r.product_id;
    const cur = byProduct.get(key) ?? { name: r.products?.name ?? '-', category: r.products?.category ?? '-', qty: 0, revenue: 0 };
    cur.qty += Number(r.qty) || 0;
    cur.revenue += Number(r.revenue) || 0;
    byProduct.set(key, cur);
    totalRevenue += Number(r.revenue) || 0;
    totalQty += Number(r.qty) || 0;
  }
  const list = [...byProduct.values()].sort((a, b) => b.revenue - a.revenue);

  hasil.innerHTML = `
    <p style="margin:6px 0;font-weight:600">Total: ${formatNum(totalQty)} menu terjual · Omzet ${formatRupiah(totalRevenue)}</p>
    <div class="table-scroll gulir-baris" style="--tinggi-baris:38px"><table class="data-table table-freeze-1">
      <thead><tr><th>Menu</th><th>Kategori</th><th>Terjual</th><th>Omzet</th></tr></thead>
      <tbody>
        ${
          list
            .map(
              (p) =>
                `<tr><td>${esc(p.name)}</td><td>${esc(p.category)}</td><td>${formatNum(p.qty)}</td><td>${formatRupiah(p.revenue)}</td></tr>`
            )
            .join('') || '<tr><td colspan="4">Tidak ada data.</td></tr>'
        }
      </tbody>
    </table></div>
  `;
}

// =====================================================================
// TAB 2 — TRANSAKSI & KOREKSI
// =====================================================================
async function gambarTransaksi(hasil, businessUnitId, state, muatUlang, { bolehKoreksi = false, outlets = [] } = {}) {
  const rows = await listSalesTransaksi({
    businessUnitId,
    outletId: state.outletId,
    dateFrom: state.from || '',
    dateTo: state.to || ''
  });

  const hariIni = todayWIB();
  const dikoreksi = rows.filter((r) => r.dikoreksi_at).length;

  hasil.innerHTML = `
    <p class="report-note" style="margin:6px 0 10px">
      <strong>${rows.length} transaksi</strong> pada rentang ini${
        dikoreksi ? ` · <strong>${dikoreksi}</strong> pernah dikoreksi` : ''
      }.
      <br /><br />
      Mengubah jumlah <strong>ikut mengoreksi stok bahan</strong> sesuai resep — mengurangi jumlah mengembalikan
      bahannya, menghapus mengembalikan seluruhnya.
      <strong>Harga tidak dihitung ulang</strong>: yang dipakai tetap harga saat transaksi dicatat, supaya omzet
      periode yang sudah lewat tidak bergeser sendiri.
      <br /><br />
      Untuk transaksi <strong>tanggal lampau</strong>, alasan koreksi wajib diisi dan akan tersimpan.
    </p>
    ${
      // Tombolnya di ATAS tabel, bukan di dalamnya: yang dicari orang saat
      // menu LUPA dicatat adalah tempat menambah — dan di tabel yang isinya
      // nol baris (karena memang belum ada yang dicatat) tidak ada satu pun
      // baris untuk menggantungkan tombol itu.
      bolehKoreksi
        ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
             <button id="sr-susulan" class="primary" style="max-width:260px">+ Catat penjualan yang terlewat</button>
             <!-- TOMBOL KEDUA, SENGAJA TIDAK "primary".

                  Ia menyentuh omzet yang SUDAH tercatat, dan dipakai beberapa
                  kali setahun — bukan tiap hari seperti tombol di sebelahnya.
                  Tombol koreksi massal yang tampil sama menonjolnya dengan
                  tombol harian lama-lama ditekan dengan refleks yang sama. -->
             <button id="sr-hitung-ulang" style="max-width:260px">↻ Hitung ulang harga</button>
           </div>`
        : `<p class="report-note" style="margin:0 0 10px">${esc(SEBAB_BUKAN_ADMIN_BU)}</p>`
    }
    <div class="table-scroll gulir-baris" style="--tinggi-baris:52px">
      <table class="data-table table-freeze-1 kartu-sempit">
        <thead><tr>
          <th>Tanggal</th><th>Outlet</th><th>Menu</th><th>Jumlah</th><th>Omzet</th><th>Dicatat</th><th>Aksi</th>
        </tr></thead>
        <tbody>
          ${
            rows
              .map((r) => {
                const lampau = r.sale_date < hariIni;
                return `<tr>
                  <td data-label="Tanggal" style="white-space:nowrap;font-size:0.82rem">${esc(r.sale_date)}</td>
                  <td data-label="Outlet">${esc(r.outlets?.name ?? '-')}</td>
                  <td data-label="Menu">${esc(r.products?.name ?? '(menu terhapus)')}</td>
                  <td data-label="Jumlah" style="text-align:right">
                    ${formatNum(r.qty)}
                    ${
                      // JUMLAH SEMULA DITAMPILKAN, bukan cuma disimpan.
                      //
                      // Angka yang pernah diubah harus mengatakannya sendiri di
                      // tempat ia dibaca. Kalau jejaknya cuma ada di database,
                      // "kok omzet Selasa beda dari yang saya catat" tetap tidak
                      // bisa dijawab tanpa membuka SQL.
                      r.dikoreksi_at
                        ? `<div class="sr-jejak">semula ${formatNum(r.qty_awal ?? r.qty)}</div>`
                        : ''
                    }
                  </td>
                  <td data-label="Omzet" style="text-align:right">${formatRupiah(r.revenue)}</td>
                  <td data-label="Dicatat" style="font-size:0.78rem">
                    ${esc(r.pencatat?.full_name ?? '-')}
                    ${
                      r.dikoreksi_at
                        ? `<div class="sr-jejak">✎ dikoreksi ${esc(r.pengoreksi?.full_name ?? 'admin')}
                             · ${new Date(r.dikoreksi_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })}
                             ${r.dikoreksi_alasan ? `<br />“${esc(r.dikoreksi_alasan)}”` : ''}</div>`
                        : ''
                    }
                    ${
                      // Baris SUSULAN menandai dirinya sendiri. Tanpa ini,
                      // penjualan yang ditambahkan admin tiga minggu kemudian
                      // tidak bisa dibedakan dari yang dicatat staff hari itu
                      // — dan "kok omzet Selasa berubah" tidak punya jawaban.
                      r.susulan_alasan
                        ? `<div class="sr-jejak">+ dicatat susulan<br />“${esc(r.susulan_alasan)}”</div>`
                        : ''
                    }
                  </td>
                  <td data-label="Aksi" style="white-space:nowrap">${
                    // Tombol yang tidak boleh ditekan TETAP DIGAMBAR, mati,
                    // dengan sebabnya di `title`: yang mencarinya perlu tahu
                    // bahwa tombolnya memang ada, hanya bukan untuk dia.
                    bolehKoreksi
                      ? `<button class="sr-edit" data-id="${r.id}" data-qty="${r.qty}"
                           data-menu="${esc(r.products?.name ?? '-')}" data-tgl="${esc(r.sale_date)}"
                           data-lampau="${lampau ? '1' : ''}">Ubah</button>
                         <button class="sr-del" data-id="${r.id}"
                           data-menu="${esc(r.products?.name ?? '-')}" data-qty="${r.qty}" data-tgl="${esc(r.sale_date)}"
                           data-lampau="${lampau ? '1' : ''}">Hapus</button>`
                      : `<button disabled title="${esc(SEBAB_BUKAN_ADMIN_BU)}" aria-label="${esc(SEBAB_BUKAN_ADMIN_BU)}">🔒</button>`
                  }</td>
                </tr>`;
              })
              .join('') || '<tr><td colspan="7">Tidak ada transaksi pada rentang ini.</td></tr>'
          }
        </tbody>
      </table>
    </div>
  `;

  hasil.querySelector('#sr-susulan')?.addEventListener(
    'click',
    sekaliJalan(() => dialogSusulan({ businessUnitId, outlets, state, muatUlang }))
  );

  hasil.querySelector('#sr-hitung-ulang')?.addEventListener(
    'click',
    sekaliJalan(() => dialogHitungUlang({ businessUnitId, outlets, state, muatUlang }))
  );

  hasil.querySelectorAll('.sr-edit').forEach((btn) =>
    btn.addEventListener(
      'click',
      sekaliJalan(async () => {
        const lampau = btn.dataset.lampau === '1';
        const values = await formDialog({
          title: `Ubah ${btn.dataset.menu}`,
          description: `Penjualan ${btn.dataset.tgl}. Stok bahan ikut dikoreksi sesuai resep. Harga tetap harga saat transaksi dicatat.`,
          fields: [
            { name: 'qty', label: 'Jumlah terjual', type: 'number', required: true, min: 1, step: 'any', value: btn.dataset.qty },
            // ALASAN HANYA MUNCUL SAAT MEMANG DIWAJIBKAN.
            //
            // Kotak yang selalu ada tapi cuma kadang wajib akan diisi
            // seadanya ("-", "koreksi") sampai isinya berhenti berarti.
            ...(lampau
              ? [
                  {
                    name: 'alasan',
                    label: 'Alasan koreksi (wajib — tanggal ini sudah masuk rekap)',
                    type: 'text',
                    required: true,
                    placeholder: 'mis. salah ketik nol, seharusnya 15'
                  }
                ]
              : [])
          ],
          submitText: 'Simpan Koreksi'
        });
        if (!values) return;
        try {
          const hasilUbah = await ubahPenjualan(btn.dataset.id, values.qty, values.alasan ?? null);
          toast(
            hasilUbah?.berubah === false
              ? 'Jumlahnya sama, tidak ada yang diubah.'
              : hasilUbah?.stok_disesuaikan === false
                ? 'Penjualan dikoreksi. Stok TIDAK ikut berubah — menu ini belum punya resep.'
                : 'Penjualan dikoreksi. Stok bahan ikut disesuaikan.',
            hasilUbah?.stok_disesuaikan === false ? 'warning' : 'success'
          );
          await muatUlang();
        } catch (error) {
          toast(error.message ?? 'Gagal mengoreksi penjualan.', 'error');
        }
      })
    )
  );

  hasil.querySelectorAll('.sr-del').forEach((btn) =>
    btn.addEventListener(
      'click',
      sekaliJalan(async () => {
        const lampau = btn.dataset.lampau === '1';
        let alasan = null;
        if (lampau) {
          const v = await formDialog({
            title: `Hapus penjualan ${btn.dataset.menu}?`,
            description: `${btn.dataset.qty} porsi pada ${btn.dataset.tgl}. Seluruh bahannya dikembalikan ke stok.`,
            fields: [
              {
                name: 'alasan',
                label: 'Alasan penghapusan (wajib — tanggal ini sudah masuk rekap)',
                type: 'text',
                required: true,
                placeholder: 'mis. dobel input dengan shift pagi'
              }
            ],
            submitText: 'Hapus Penjualan',
            danger: true
          });
          if (!v) return;
          alasan = v.alasan;
        } else {
          const ok = await confirmDialog({
            title: `Hapus penjualan ${btn.dataset.menu}?`,
            message: `${btn.dataset.qty} porsi pada ${btn.dataset.tgl}. Seluruh bahannya dikembalikan ke stok.`,
            confirmText: 'Hapus',
            danger: true
          });
          if (!ok) return;
        }
        try {
          const hasilHapus = await hapusPenjualan(btn.dataset.id, alasan);
          toast(
            hasilHapus?.stok_dikembalikan === false
              ? 'Penjualan dihapus. Stok tidak berubah — menu ini belum punya resep.'
              : 'Penjualan dihapus. Stok bahan dikembalikan.',
            'success'
          );
          await muatUlang();
        } catch (error) {
          toast(error.message ?? 'Gagal menghapus penjualan.', 'error');
        }
      })
    )
  );
}

/**
 * Catat penjualan yang TERLEWAT — satu menu, satu tanggal.
 *
 * ============ KENAPA INI BUKAN "EDIT" ============
 *
 * Tiga kesalahan input terlihat mirip di layar dan berbeda di data:
 *
 *   salah jumlah     -> Ubah   (barisnya ada, angkanya keliru)
 *   tidak pernah ada -> Hapus  (barisnya ada, kejadiannya tidak)
 *   LUPA dicatat     -> ini    (kejadiannya ada, barisnya tidak)
 *
 * Yang ketiga tidak punya jalan masuk sama sekali sebelum 0193 — dan
 * satu-satunya cara menambalnya adalah menaikkan jumlah menu LAIN yang
 * kebetulan ada barisnya. Omzetnya jadi benar, rekap per menunya salah, dan
 * tidak ada apa pun yang menandainya.
 */
/**
 * Hitung ulang harga pada penjualan yang SUDAH tercatat (0202).
 *
 * ============ SATU KASUS SAJA, DAN KALIMATNYA MENYEBUTKANNYA ============
 *
 * Ini bukan "harga naik, sesuaikan omzet lama" — yang itu memang tidak boleh,
 * dan dijaga sejak 0099 lewat snapshot harga. Ini untuk harga yang memang
 * SALAH saat penjualannya dicatat: kenaikan 1 Des yang baru dimasukkan ke
 * Berjaya Hub tanggal 10, sementara kasir ESB sudah memakai harga baru sejak
 * hari pertama.
 *
 * Perbedaan keduanya tipis dan akibatnya tidak, jadi dialog ini menyebutkan
 * batasnya di depan — bukan sebagai catatan kaki.
 */
async function dialogHitungUlang({ businessUnitId, outlets, state, muatUlang }) {
  const v = await formDialog({
    title: 'Hitung ulang harga penjualan',
    description:
      'Memakai harga yang BERLAKU pada tanggal tiap penjualan — untuk kasus harga di Berjaya Hub telat diperbarui, ' +
      'sementara kasir sudah memakai harga baru. Jumlah terjual dan stok TIDAK disentuh; yang berubah hanya harga & omzetnya. ' +
      'Harga saat dicatat tetap tersimpan di tiap baris, beserta nama kamu, waktunya, dan alasannya.',
    fields: [
      {
        name: 'outlet',
        label: 'Outlet',
        type: 'select',
        value: state.outletId || '',
        options: [{ value: '', label: 'Semua outlet' }, ...outlets.map((o) => ({ value: o.id, label: o.name }))]
      },
      { name: 'dari', label: 'Dari tanggal', type: 'date', required: true, value: state.from },
      { name: 'sampai', label: 'Sampai tanggal', type: 'date', required: true, value: state.to },
      {
        name: 'alasan',
        label: 'Alasan (wajib, tersimpan di tiap baris)',
        type: 'text',
        required: true,
        minlength: 10,
        placeholder: 'mis. harga 1 Des telat diperbarui, disamakan dengan POS ESB'
      }
    ],
    submitText: 'Lihat dampaknya dulu'
  });
  if (!v) return;

  // ============ PRATINJAU DULU, SELALU ============
  //
  // Gagal membacanya TIDAK dianggap "tidak ada yang berubah": nol yang
  // menenangkan adalah bentuk kegagalan paling berbahaya di layar yang
  // mengubah omzet.
  let pra;
  try {
    pra = await pratinjauHitungUlangHarga({
      businessUnitId,
      outletId: v.outlet,
      dari: v.dari,
      sampai: v.sampai
    });
  } catch (error) {
    toast(`Dampaknya tidak bisa dihitung: ${error.message ?? error}. Jangan dijalankan dulu.`, 'error');
    return;
  }
  if (!pra || !pra.berubah) {
    toast(
      pra && pra.tanpa_harga
        ? `Tidak ada harga yang berubah. ${pra.tanpa_harga} baris tidak punya harga berlaku pada tanggalnya — isi dulu di Menu > Harga per Outlet.`
        : 'Tidak ada baris yang harganya berbeda dari daftar harga. Tidak ada yang perlu dihitung ulang.',
      'warning'
    );
    return;
  }

  const rp = (n) => formatRupiah(Number(n) || 0);
  const selisih = Number(pra.selisih) || 0;
  const contoh = Array.isArray(pra.contoh) ? pra.contoh : [];

  const ok = await confirmDialog({
    title: `Ubah ${pra.berubah} baris penjualan?`,
    messageHtml:
      `<p><strong>${pra.berubah}</strong> dari ${pra.baris} baris akan berubah harganya.</p>` +
      `<p style="margin:6px 0">Omzet ${rp(pra.omzet_lama)} → <strong>${rp(pra.omzet_baru)}</strong> ` +
      `(<strong style="color:${selisih < 0 ? 'var(--color-danger)' : 'inherit'}">${selisih >= 0 ? '+' : ''}${rp(selisih)}</strong>)</p>` +
      (pra.tanpa_harga
        ? `<p class="error-text" style="margin:6px 0">${pra.tanpa_harga} baris dilewati — tidak punya harga berlaku pada tanggalnya. Isi dulu di Menu &gt; Harga per Outlet kalau baris itu juga perlu dibetulkan.</p>`
        : '') +
      (contoh.length
        ? '<div class="table-scroll" style="margin:8px 0;max-height:220px"><table class="data-table"><thead><tr>' +
          '<th>Menu</th><th>Qty</th><th>Harga</th><th>Selisih</th></tr></thead><tbody>' +
          contoh
            .map(
              (c) =>
                `<tr><td>${esc(c.nama ?? '-')}</td><td>${formatNum(c.qty)}</td>` +
                `<td style="font-size:0.8rem">${rp(c.harga_lama)} → ${rp(c.harga_baru)}</td>` +
                `<td>${Number(c.selisih) >= 0 ? '+' : ''}${rp(c.selisih)}</td></tr>`
            )
            .join('') +
          '</tbody></table></div>' +
          (pra.berubah > contoh.length
            ? `<p style="font-size:0.82rem;color:var(--color-text-muted);margin:0 0 8px">Sepuluh menu dengan selisih terbesar; masih ada ${pra.berubah - contoh.length} baris lain.</p>`
            : '')
        : '') +
      '<p style="margin-top:8px">Stok dan jumlah terjual <strong>tidak berubah</strong>. ' +
      'Harga saat dicatat tetap tersimpan, jadi perubahannya bisa ditelusuri — tapi ia <strong>tidak bisa dibatalkan</strong> dengan satu tombol.</p>',
    confirmText: `Ya, hitung ulang ${pra.berubah} baris`,
    danger: true
  });
  if (!ok) return;

  try {
    const hasil = await hitungUlangHargaPenjualan({
      businessUnitId,
      outletId: v.outlet,
      dari: v.dari,
      sampai: v.sampai,
      alasan: v.alasan
    });
    toast(
      `${hasil.diubah} baris dihitung ulang. Omzet ${rp(hasil.omzet_lama)} → ${rp(hasil.omzet_baru)}.`,
      'success'
    );
    await muatUlang();
  } catch (error) {
    toast(error.message ?? 'Gagal menghitung ulang harga.', 'error');
  }
}

async function dialogSusulan({ businessUnitId, outlets, state, muatUlang }) {
  const outletAwal = state.outletId || outlets[0]?.id || '';
  if (!outletAwal) return toast('Pilih outletnya dulu.', 'warning');

  let menu = [];
  try {
    const [semua, aktif] = await Promise.all([
      listProducts(businessUnitId, { type: 'finished' }),
      listMenuAktifOutlet(outletAwal)
    ]);
    // ============ TIDAK DISARING LAGI, HANYA DITANDAI (0201) ============
    //
    // Dulu daftar ini dipotong ke menu yang aktif di outlet itu, dengan alasan
    // "yang tidak dijual pasti ditolak server". Sejak 0201 alasan itu tidak
    // benar lagi: yang menentukan pencatatan adalah ADA-TIDAKNYA HARGA pada
    // tanggal itu, dan `menu_outlet_aktif` hanya menyaring layar.
    //
    // Menyaringnya di sini justru mengulang kebuntuan yang baru diperbaiki,
    // dari arah lain: menu yang dijual sepanjang Agustus lalu disetop bulan
    // ini akan hilang dari dialog, dan penjualan Agustus yang terlewat jadi
    // tidak bisa dikoreksi sama sekali.
    //
    // Jadi semuanya ditawarkan, dan yang sedang disetop DIBERI TANDA — supaya
    // yang memilihnya tahu ia sedang memilih menu yang tidak lagi dijual di
    // sana, bukan tersandung tanpa penjelasan.
    menu = (semua ?? []).map((p) => ({ ...p, disetop: Boolean(aktif) && !aktif.has(p.id) }));
  } catch (e) {
    toast(`Daftar menu gagal dimuat: ${e.message ?? e}`, 'error');
    return;
  }
  if (!menu.length) return toast('Belum ada menu di BU ini.', 'warning');

  // Tandanya mengikuti outlet yang SEDANG dipilih saat dialog dibuka. Kalau
  // outletnya diganti di dalam dialog, tanda ini tidak ikut berubah — dan itu
  // disebutkan di keterangan dialognya, bukan dibiarkan jadi tebakan.
  const opsiMenu = menu.map((p) => ({
    value: p.id,
    label: p.disetop ? `${p.name} — disetop di outlet ini` : p.name
  }));
  const hariIni = todayWIB();

  const v = await formDialog({
    title: 'Catat penjualan yang terlewat',
    description:
      'Untuk menu yang LUPA diinput staff. Harga dipakai dari harga yang berlaku pada tanggal itu, ' +
      'dan stok bahannya ikut terpotong sesuai resep — sama seperti penjualan biasa. ' +
      'Menu bertanda "disetop" tidak lagi dijual di outlet yang sedang dipilih, tapi tetap bisa dikoreksi ' +
      'selama harganya pernah berlaku pada tanggal itu. Tandanya mengikuti outlet saat dialog dibuka.',
    fields: [
      {
        name: 'outlet',
        label: 'Outlet',
        type: 'select',
        required: true,
        value: outletAwal,
        options: outlets.map((o) => ({ value: o.id, label: o.name }))
      },
      { name: 'tanggal', label: 'Tanggal penjualan', type: 'date', required: true, value: state.to || hariIni },
      { name: 'menu', label: 'Menu', type: 'html', html: `<div class="field" style="margin:0"><label>Menu</label>${renderSearchSelect({
        name: 'menu_id',
        options: opsiMenu,
        placeholder: 'ketik nama menu…'
      })}</div>` },
      { name: 'qty', label: 'Jumlah terjual', type: 'number', required: true, min: 1, step: 'any' },
      {
        name: 'alasan',
        label: 'Alasan',
        type: 'text',
        placeholder: 'mis. struk tertinggal, staff lupa input',
        help: 'Wajib untuk tanggal lampau — angka yang sudah dibaca orang akan berubah.'
      }
    ],
    submitText: 'Catat penjualan',
    onReady: (form, { kumpulkan, setError }) => {
      wireSearchSelect(form.querySelector('.search-select'), opsiMenu);
      kumpulkan(() => {
        const menuId = form.querySelector('.search-select input[type="hidden"]')?.value ?? '';
        if (!menuId) return 'Menunya belum dipilih.';
        const tanggal = form.elements.tanggal.value;
        if (tanggal > hariIni) return 'Tanggal penjualan tidak boleh di masa depan.';
        // Diperiksa DI SINI juga, bukan hanya di server: orangnya mengisi
        // enam kotak, dan penolakan yang baru datang sesudah Simpan membuat
        // seluruh isian itu terasa sia-sia.
        if (tanggal < hariIni && !String(form.elements.alasan.value ?? '').trim()) {
          return 'Alasan wajib diisi untuk penjualan tanggal lampau.';
        }
        setError('');
        return { menuId };
      });
    }
  });
  if (!v) return;

  try {
    const h = await catatPenjualanSusulan({
      businessUnitId,
      outletId: v.outlet,
      tanggal: v.tanggal,
      productId: v.menuId,
      qty: v.qty,
      alasan: v.alasan
    });
    // Angka yang dihasilkan disebut, bukan "tersimpan" saja: kalau harganya
    // ternyata bukan yang dikira orangnya, ia melihatnya saat itu juga.
    toast(
      `${h.menu} ${formatNum(h.qty)} tercatat — omzet ${formatRupiah(h.omzet)}` +
        // Menu tanpa resep menambah omzet tanpa menyentuh stok. Itu benar
        // untuk sebagian menu dan salah untuk sebagian lain; yang tahu
        // bedanya cuma orangnya, jadi dikatakan.
        (h.stok_disesuaikan ? `, stok ${h.bahan} bahan ikut terpotong.` : '. Menu ini tidak punya resep — stok tidak berubah.'),
      h.stok_disesuaikan ? 'success' : 'warning'
    );
  } catch (e) {
    toast(e.message ?? 'Gagal mencatat penjualan.', 'error');
    return;
  }
  await muatUlang();
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
