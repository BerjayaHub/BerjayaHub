/**
 * Terima barang dari supplier — PER NOTA, di Staff App.
 *
 * BENTUKNYA SENGAJA MENGIKUTI ORDER: satu layar, banyak barang, satu tombol
 * simpan. Penerimaan lama menuntut satu dialog per produk — untuk nota berisi
 * belasan item itu belasan kali membuka dialog, memilih produk, mengetik
 * jumlah, menyimpan. Dan sesudahnya tidak ada satu pun tempat yang bisa
 * menjawab "nota nomor berapa isinya apa saja".
 *
 * Pemilih barangnya memakai `createItemPicker` yang sama dengan Order ke CK —
 * bukan salinan. Dua layar yang mengerjakan hal yang sama dengan dua kode
 * berbeda akan menyimpang, dan yang paling mungkin menyimpang justru cara
 * membaca angka jumlahnya.
 */

import { toast, infoDialog, formDialog, confirmDialog, renderSearchSelect, wireSearchSelect } from '../../core/ui.js';
import { petaSupplier, cocokkanSupplier, PESAN_DI_LUAR_DAFTAR } from './cocok-supplier.js';
import { opsiSupplier } from './master-supplier.js';
import { formatNum } from '../../core/format.js';
import { loadingHtml, sekaliJalan } from '../../core/loading.js';
import { todayWIB } from '../../core/dates.js';
import { createItemPicker } from '../dispatch/item-picker.js';
import { ringkasNota, hargaBaris } from './biaya-rata.js';
import { formatRupiah } from '../../core/format.js';
import {
  simpanNota,
  ubahNota,
  koreksiNota,
  batalkanNota,
  riwayatNota,
  itemNota,
  unggahFotoNota,
  urlFotoNota,
  ringkasanNota,
  bayarNota,
  batalkanPembayaranNota,
  setJatuhTempoNota,
  geserHargaNota
} from './nota.service.js';
import { listKantongBisaKubebani } from '../cash/cash.service.js';
import { statusTempo, bolehDibayar, kelompokPerSupplier } from './hutang-nota.js';
import { karenaBucketHilang } from './pesan-unggah.js';
import { pesanGagalFoto, PESAN_GAGAL_UMUM } from '../../core/tautan-foto.js';
import { caraKerjaHtml } from '../../core/cara-kerja.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * @param {HTMLElement} wadah
 * @param {object} o
 * @param {string} o.businessUnitId
 * @param {string} o.outletId
 * @param {object[]} o.products bahan baku & setengah jadi
 * @param {{nama: string, kode?: string}[]} [o.daftarSupplier] daftar induk
 *   supplier ESB (0144). Kosong = kolom Supplier tetap kotak teks bebas seperti
 *   sebelumnya; layar ini tidak boleh setengah mati hanya karena daftarnya
 *   belum diimpor.
 */
export function renderNotaStaff(wadah, { businessUnitId, outletId, products, daftarSupplier = [] }) {
  const petaSup = petaSupplier(daftarSupplier.map((s) => ({ ...s, jenis: 'supplier' })));
  wadah.innerHTML = `
    <div class="inline-card fade-in" style="max-width:100%">
      <div class="page-header" style="margin-bottom:8px">
        <h3 style="margin:0;font-size:1rem">Terima dari Supplier</h3>
        <button id="nota-tutup">Tutup</button>
      </div>
      <!-- PARAGRAF PEMBUKA DIBUANG, bukan dipindah utuh.
           Separuhnya memang duplikat: kalimat "foto boleh dikosongkan" sudah
           ada persis di bawah kotak fotonya, sepuluh baris lebih ke bawah.
           Separuh sisanya (nomor dibuat otomatis) latar belakang, jadi turun
           ke "Cara kerja terima nota" di bawah kartu ini. -->

      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <div class="field" style="margin:0;min-width:150px;flex:1 1 150px">
          <label>Tanggal nota</label>
          <input type="date" id="nota-tgl" value="${todayWIB()}" max="${todayWIB()}" />
        </div>
        <div class="field" style="margin:0;min-width:200px;flex:1 1 200px">
          <label>Supplier</label>
          ${
            // DIPILIH KALAU BISA, DIKETIK KALAU PERLU.
            //
            // `allowCreate` menyalakan pilihan "+ Tambah" untuk nama yang belum
            // ada di daftar. Itu keputusan sadar: memaksa memilih dari daftar
            // berarti pembelian mendadak dari supplier baru TIDAK BISA DICATAT
            // sama sekali sampai admin sempat menambahkannya di ESB dan
            // mengimpor ulang — dan yang memegang nota kertas di depan supplier
            // jam 9 malam tidak bisa menunggu itu.
            //
            // Notanya tetap tersimpan; yang tertahan cuma ekspornya, dan
            // alasannya terbaca di layar admin.
            daftarSupplier.length
              ? renderSearchSelect({
                  name: 'nota-supplier',
                  options: opsiSupplier(daftarSupplier),
                  placeholder: 'pilih atau ketik nama supplier…',
                  allowCreate: true
                })
              : // Daftar induknya belum diimpor -> kotak teks biasa, persis
                // seperti sebelumnya. Fitur yang belum disiapkan tidak boleh
                // membuat layar yang selama ini jalan jadi setengah mati.
                `<input type="text" id="nota-supplier" placeholder="mis. Toko Berkah" autocomplete="off" />`
          }
          <span class="field-help" id="nota-supplier-ket"></span>
        </div>
        <div class="field" style="margin:0;min-width:150px;flex:1 1 150px">
          <label>No. nota supplier</label>
          <input type="text" id="nota-invoice" placeholder="opsional" autocomplete="off" />
        </div>
      </div>

      <!-- ISIANNYA DIKELOMPOKKAN BERNAMA, bukan delapan kotak sejajar.
           Tiga hal yang berbeda sifatnya — apa yang dibeli, bagaimana
           dibayar, dan lampiran yang boleh kosong — sebelumnya mengalir jadi
           satu kolom panjang tanpa batas, dan yang opsional terlihat sama
           wajibnya dengan yang bukan. -->
      <div class="grup-isian">
        <div class="grup-judul">Barang</div>
        <div id="nota-picker"></div>
      </div>

      <div class="grup-isian">
        <div class="grup-judul">Pembayaran</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <div class="field" style="margin:0;min-width:150px;flex:1 1 150px">
            <label>Cara bayar</label>
            <select id="nota-bayar-cara">
              <option value="tempo">Tempo — bayar nanti</option>
              <option value="tunai">Tunai — langsung dari kas outlet</option>
            </select>
          </div>
          <div class="field" id="nota-tempo-box" style="margin:0;min-width:150px;flex:1 1 150px">
            <label>Jatuh tempo (opsional)</label>
            <input type="date" id="nota-tempo" />
          </div>
          <div class="field" id="nota-kas-box" hidden style="margin:0;min-width:190px;flex:1 1 190px">
            <label>Bayar dari kas</label>
            <select id="nota-kas"><option value="">memuat…</option></select>
          </div>
        </div>
        <p class="field-help" id="nota-bayar-ket" style="margin:4px 0 0"></p>
      </div>

      <div class="grup-isian">
        <div class="grup-judul">Lampiran <span class="grup-opsional">boleh kosong</span></div>
        <div class="field" style="margin:0">
          <label>Foto nota</label>
          <input type="file" id="nota-foto" accept="image/*" capture="environment" />
          <span class="field-help">Boleh dilewati kalau notanya belum ada — tambahkan nanti dari riwayat.</span>
        </div>
        <div class="field" style="margin:8px 0 0">
          <label>Catatan</label>
          <input type="text" id="nota-catatan" placeholder="mis. sebagian barang menyusul" autocomplete="off" />
        </div>
      </div>

      ${caraKerjaHtml(
        'Cara kerja terima nota',
        `<p class="report-note">Satu nota bisa berisi banyak barang, dan <strong>nomor terimanya dibuat otomatis</strong>
         sesudah disimpan. Stok bahannya langsung bertambah di outlet ini begitu notanya tersimpan.</p>`
      )}

      <!-- TOTAL & SIMPAN DI BAR YANG MENETAP.
           Daftar barangnya bisa belasan baris, dan tombol Simpan yang ikut
           tergulir pergi berarti nota yang sudah lengkap ditinggalkan begitu
           saja. Totalnya ditempelkan ke tombolnya karena keduanya dibaca pada
           detik yang sama: "benar segini? ya, simpan". -->
      <div class="panel-lengket-bawah pj-bawah">
        <div id="nota-total" class="nota-total"></div>
        <button class="primary" id="nota-simpan" style="max-width:100%">Simpan Nota</button>
        <p class="error-text" id="nota-error" style="margin:0"></p>
      </div>

      <div class="tab-bar" style="margin-top:18px">
        <button class="tab-btn active" data-nota-tab="riwayat">Nota terakhir</button>
        <button class="tab-btn" data-nota-tab="hutang">Hutang Supplier</button>
        <button class="tab-btn" id="nota-geser-harga" title="Untuk nota yang diinput sebelum kotak harganya berganti arti">⇄ Perbaiki harga kebalik</button>
      </div>
      <div id="nota-riwayat">${loadingHtml('Memuat riwayat…', { baris: 2 })}</div>
    </div>`;

  /**
   * SATU cara membaca nama supplier, apa pun bentuk kotaknya.
   *
   * Dua bentuk hidup berdampingan: search-select (kalau daftarnya sudah
   * diimpor) dan `<input>` biasa (kalau belum). Membaca `#nota-supplier` apa
   * adanya hanya bekerja di bentuk kedua — di bentuk pertama id itu tidak ada,
   * `querySelector` mengembalikan null, dan `.value` melempar. Simpan nota akan
   * mati total tanpa pesan yang menyebut supplier sama sekali.
   */
  const bacaSupplier = () =>
    (wadah.querySelector('#nota-supplier')?.value ?? wadah.querySelector('input[name="nota-supplier"]')?.value ?? '').trim();

  const kotakSupplier = wadah.querySelector('.search-select[data-name="nota-supplier"]');
  if (kotakSupplier) {
    const ketEl = wadah.querySelector('#nota-supplier-ket');
    const opsiSup = opsiSupplier(daftarSupplier);
    const tandai = () => {
      const hasil = cocokkanSupplier(bacaSupplier(), petaSup);
      // Nama di luar daftar TIDAK menghalangi penyimpanan — ia cuma diberi
      // tahu. Lihat catatan di sebelah `allowCreate` pada kotaknya.
      ketEl.textContent = hasil.keadaan === 'tak-dikenal' ? PESAN_DI_LUAR_DAFTAR : '';
      ketEl.className = hasil.keadaan === 'tak-dikenal' ? 'field-help nota-telat' : 'field-help';
    };
    wireSearchSelect(kotakSupplier, opsiSup, tandai);
    // `wireSearchSelect` hanya memanggil `onChange` saat dipilih dari daftar.
    // Nama yang DIKETIK tidak memicunya — padahal justru nama ketikan itulah
    // yang paling mungkin di luar daftar.
    kotakSupplier.querySelector('.ss-input').addEventListener('blur', () => setTimeout(tandai, 200));
  }

  const picker = createItemPicker(wadah.querySelector('#nota-picker'), {
    products,
    showStock: false,
    // Harga beli per baris menurut nota supplier — angka yang tertulis di
    // kertasnya, bukan hasil bagi per satuan. Dari sinilah biaya rata-rata
    // bahan per outlet dihitung (0118/0123). Layar lain yang memakai picker —
    // order ke CK, transfer, retur — TIDAK menyalakannya: barangnya berpindah
    // antar outlet, bukan dibeli, dan harga yang ditebak di sana akan masuk ke
    // rata-rata seolah-olah pembelian sungguhan.
    hargaSatuan: true,
    // SATU BAHAN, SATU BARIS — juga di nota.
    //
    // Di sini penggabungannya lebih halus daripada di order: qty dijumlahkan
    // DAN harganya dijumlahkan, jadi biaya per satuannya jadi rata-rata
    // tertimbang yang benar. Yang tidak boleh terjadi adalah salah satu baris
    // belum berharga — `gabungDuplikat` mengosongkan harganya dan mengatakannya,
    // karena harga separuh jauh lebih berbahaya daripada harga kosong.
    tanpaDuplikat: true
  });
  const errorEl = wadah.querySelector('#nota-error');
  const totalEl = wadah.querySelector('#nota-total');

  /**
   * Total nota, dan berapa baris yang harganya belum diisi.
   *
   * Jumlah yang kosong disebut TERPISAH. Total yang terlihat wajar padahal
   * separuh barisnya belum berharga adalah angka yang paling mudah dipercaya
   * dan paling salah — dan orang yang mencocokkannya dengan tagihan supplier
   * akan menyimpulkan supplier-nya yang keliru.
   */
  function gambarTotal() {
    const r = ringkasNota(picker.getItems());
    if (!r.berharga && !r.tanpaHarga) {
      totalEl.innerHTML = '';
      return;
    }
    totalEl.innerHTML = `
      <span>Total nota: <strong>${formatRupiah(r.total)}</strong></span>
      ${
        r.tanpaHarga
          ? `<span class="nota-total-kurang">${r.tanpaHarga} barang belum diisi harganya — tidak ikut dihitung, dan tidak memengaruhi biaya rata-rata bahannya.</span>`
          : ''
      }`;
  }
  picker.onUbah(gambarTotal);
  gambarTotal();

  // ---- TUNAI vs TEMPO ----
  //
  // Defaultnya TEMPO, dan itu bukan pilihan sembarangan: nota yang tersimpan
  // tanpa mengurangi kas hanya membuat hutang yang bisa dilunasi belakangan,
  // sementara nota yang salah ditandai tunai sudah terlanjur memotong kas
  // orang lain. Yang pertama diperbaiki dengan menekan Bayar; yang kedua harus
  // dibatalkan, dan pembatalan meninggalkan dua baris di buku kas selamanya.
  const caraEl = wadah.querySelector('#nota-bayar-cara');
  const kasBox = wadah.querySelector('#nota-kas-box');
  const tempoBox = wadah.querySelector('#nota-tempo-box');
  const kasEl = wadah.querySelector('#nota-kas');
  const ketBayar = wadah.querySelector('#nota-bayar-ket');
  let kantongSiap = false;

  const KET_TEMPO =
    'Stok bertambah sekarang, kas belum berkurang. Notanya masuk ke tab Hutang Supplier di bawah, ' +
    'dan nanti bisa dilunasi dari kantong kas mana pun ATAU atas nama Pusat — bersama nota lain dari supplier yang sama.';
  /**
   * Penanda "Pusat" di dalam daftar kantong kas.
   *
   * BUKAN string kosong. `formDialog` menganggap nilai kosong sebagai "belum
   * diisi", jadi pilihan yang sah akan ditolak dengan pesan "wajib diisi"
   * padahal sudah terpilih di layar — jebakan yang sama sudah menggigit pada
   * `KAS_UTAMA` di layar Kas (0063).
   */
  const BAYAR_PUSAT = '__pusat__';

  /**
   * Satu daftar "Dibayar oleh": seluruh kantong kas, plus Pusat.
   *
   * Sebelumnya dua kotak — "sumber" (kas/pusat) lalu "bayar dari kas" — dan
   * yang terjadi persis seperti yang dilaporkan: orang membuka daftar kasnya,
   * mencari Pusat di situ, dan menyimpulkan fiturnya tidak ada. Pertanyaannya
   * memang satu ("siapa yang membayar"), jadi kotaknya juga satu.
   */
  /**
   * Nama kantong yang menyebut OUTLET dan PEMEGANGNYA.
   *
   * Sejak 0126 daftarnya memuat kantong outlet LAIN — staff Sentul bisa
   * membayar es batu dari Kas Central Kitchen. Label "Kas CK" saja tidak
   * cukup di situ: yang berkurang adalah uang orang lain, di outlet lain, dan
   * itu harus terbaca sebelum tombolnya ditekan, bukan sesudah saldonya turun.
   */
  const labelKantong = (k) =>
    [k.name, k.outlets?.name, k.user_profiles?.full_name].filter(Boolean).join(' — ');

  const opsiPembayar = (kantong) => [
    ...kantong.map((k) => ({ value: k.id, label: labelKantong(k) })),
    { value: BAYAR_PUSAT, label: 'Pusat — tidak menyentuh kas' }
  ];

  /** Terjemahkan pilihan itu jadi argumen `bayarNota`. */
  const bacaPembayar = (nilai) =>
    nilai === BAYAR_PUSAT ? { accountId: null, sumber: 'pusat' } : { accountId: nilai, sumber: 'kas' };

  const KET_PUSAT =
    'Dibayar Pusat: notanya ditandai lunas dan hilang dari daftar hutang, tapi TIDAK ada baris yang masuk ke buku kas mana pun. ' +
    'Nominalnya tidak akan muncul di laporan kas — total belanja bahan harus dibaca dari notanya.';
  const KET_TUNAI =
    'Kas yang dipilih berkurang begitu nota disimpan — boleh kas outlet lain di BU ini, mis. Sentul membayar ' +
    'dengan kas Central Kitchen. Biayanya tetap beban outlet yang menerima barangnya. ' +
    'Semua barang harus sudah ada harganya — kalau ada yang kosong, ' +
    'kas cuma berkurang sebesar sebagian isinya dan selisihnya tidak akan muncul sebagai error. ' +
    'Kalau yang membayar Pusat, simpan sebagai Tempo lalu lunasi atas nama Pusat dari tab Hutang Supplier.';

  async function muatKantong() {
    if (kantongSiap) return;
    try {
      const daftar = await listKantongBisaKubebani(outletId);
      kasEl.innerHTML = daftar.length
        ? daftar.map((k) => `<option value="${k.id}">${esc(labelKantong(k))}</option>`).join('')
        : '<option value="">tidak ada kas yang bisa kamu bebani</option>';
      kantongSiap = true;
    } catch (e) {
      kasEl.innerHTML = '<option value="">gagal memuat daftar kas</option>';
      ketBayar.textContent = `Daftar kas gagal dimuat: ${e.message ?? e}. Simpan sebagai tempo dulu, lalu bayar dari tab Hutang Supplier.`;
    }
  }

  // TUNAI SELALU DARI KAS OUTLET, dan Pusat TIDAK ada di layar ini.
  //
  // "Dibayar Pusat" bukan cara membayar tunai — ia jawaban atas pertanyaan
  // SIAPA yang melunasi, dan pertanyaan itu baru muncul saat notanya benar-
  // benar dilunasi. Menaruhnya di sini memaksa orang memutuskan pembayar
  // sebelum tagihannya jatuh tempo, dan keputusan itu tidak punya tempat
  // untuk diperbaiki kalau ternyata meleset.
  //
  // Nota yang langsung dibayar pusat tetap bisa: simpan sebagai Tempo, lalu
  // lunasi atas nama Pusat dari tab Hutang Supplier.
  function gambarCara() {
    const tunai = caraEl.value === 'tunai';
    kasBox.hidden = !tunai;
    tempoBox.hidden = tunai;
    ketBayar.textContent = tunai ? KET_TUNAI : KET_TEMPO;
    if (tunai) muatKantong();
  }
  caraEl.addEventListener('change', gambarCara);
  gambarCara();

  wadah.querySelector('#nota-tutup').addEventListener('click', () => {
    wadah.innerHTML = '';
    wadah.setAttribute('hidden', '');
  });

  wadah.querySelector('#nota-simpan').addEventListener(
    'click',
    sekaliJalan(async () => {
      errorEl.textContent = '';
      const items = picker.getItems();
      if (!items.length) {
        errorEl.textContent = 'Tambahkan minimal satu barang dengan jumlahnya.';
        return;
      }
      // Diperiksa SEBELUM foto diunggah. Menolak sesudahnya berarti satu berkas
      // yatim tertinggal di Storage untuk nota yang tidak pernah ada.
      if (picker.adaDuplikat()) {
        errorEl.textContent = `${picker.namaDuplikat().join(', ')} ada di lebih dari satu baris. Gabungkan dulu jadi satu baris.`;
        return;
      }

      // FOTO DIUNGGAH DULU, notanya belakangan. Kalau urutannya dibalik dan
      // unggahannya gagal, nota sudah telanjur tersimpan tanpa foto dan tanpa
      // ada yang tahu bahwa fotonya pernah dipilih.
      let photoPath = null;
      const file = wadah.querySelector('#nota-foto').files?.[0] ?? null;
      try {
        if (file) photoPath = await unggahFotoNota(outletId, file);
      } catch (e) {
        const pesan = e.message ?? String(e);
        // KEGAGALAN SERVER TIDAK BOLEH MENYANDERA NOTANYA.
        //
        // Kalau penyimpanan fotonya belum disiapkan, tidak ada satu pun
        // tindakan di layar yang bisa memperbaikinya — dan menahan notanya
        // berarti orang yang memegang nota kertas di depan supplier tidak bisa
        // mencatat apa pun sampai admin turun tangan. Angka notanya jauh lebih
        // penting daripada fotonya; fotonya bisa menyusul lewat "+ Foto".
        if (karenaBucketHilang(pesan)) {
          const lanjut = await confirmDialog({
            title: 'Simpan notanya tanpa foto?',
            message: `${pesan}\n\nIsi notanya sudah lengkap dan tidak akan hilang.`,
            confirmText: 'Simpan tanpa foto'
          });
          if (!lanjut) return;
          photoPath = null;
        } else {
          errorEl.textContent = `${pesan} — notanya belum disimpan, coba lagi atau lewati fotonya.`;
          return;
        }
      }

      const tunai = caraEl.value === 'tunai';
      const akun = tunai ? kasEl.value : '';
      if (tunai && !akun) {
        errorEl.textContent = 'Pilih dulu kas yang membayarnya, atau ubah pembayarannya jadi Tempo.';
        return;
      }
      // Diperiksa DI SINI, sebelum notanya lahir. Kalau dibiarkan sampai
      // server, notanya sudah tersimpan sementara pembayarannya ditolak — dan
      // orangnya menghadapi setengah pekerjaan yang tidak ia minta.
      // Berlaku untuk PUSAT juga. Alasannya berbeda tapi sama pentingnya:
      // menandai lunas menghapus notanya dari daftar hutang, dan kalau
      // harganya belum lengkap biayanya tidak pernah tercatat oleh siapa pun.
      if (tunai && items.some((i) => i.line_total === null || i.line_total === undefined || i.line_total === '')) {
        errorEl.textContent =
          'Masih ada barang tanpa harga. Isi harganya dulu, atau simpan sebagai Tempo lalu lunasi setelah harganya lengkap.';
        return;
      }

      let notaId;
      try {
        notaId = await simpanNota({
          outletId,
          receiptDate: wadah.querySelector('#nota-tgl').value,
          supplier: bacaSupplier(),
          invoiceNo: wadah.querySelector('#nota-invoice').value,
          photoPath,
          notes: wadah.querySelector('#nota-catatan').value,
          items
        });
      } catch (e) {
        errorEl.textContent = e.message ?? 'Gagal menyimpan nota.';
        return;
      }

      // NOTANYA SUDAH ADA MULAI DARI SINI.
      //
      // Apa pun yang gagal setelah titik ini TIDAK boleh dilaporkan sebagai
      // "gagal menyimpan nota" — notanya tersimpan, stoknya sudah bertambah,
      // dan orang yang mengira gagal akan menginputnya untuk kedua kalinya.
      try {
        if (tunai) {
          await bayarNota({ notaIds: [notaId], accountId: akun, date: todayWIB() });
          toast(`Nota tersimpan & dibayar — stok ${items.length} barang bertambah.`, 'success');
        } else {
          const due = wadah.querySelector('#nota-tempo').value;
          if (due) await setJatuhTempoNota(notaId, due);
          toast(`Nota tersimpan — stok ${items.length} barang bertambah, masuk hutang supplier.`, 'success');
        }
      } catch (e) {
        toast(
          `Nota TERSIMPAN dan stoknya sudah bertambah, tapi ${tunai ? 'pembayarannya' : 'jatuh temponya'} gagal: ` +
            `${e.message ?? e}. Jangan input ulang — selesaikan dari tab Hutang Supplier.`,
          'warning'
        );
      }
      renderNotaStaff(wadah, { businessUnitId, outletId, products });
    })
  );

  // Keadaan daftar riwayat. Di luar `gambarRiwayat` supaya tidak ikut hilang
  // setiap kali daftarnya digambar ulang.
  let batasRiwayat = 15;
  let kataCari = '';

  // ---- DUA TAMPILAN: riwayat & hutang ----
  wadah.querySelector('#nota-geser-harga').addEventListener('click', sekaliJalan(bukaGeserHarga));
  wadah.querySelectorAll('[data-nota-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      wadah.querySelectorAll('[data-nota-tab]').forEach((x) => x.classList.toggle('active', x === b));
      if (b.dataset.notaTab === 'hutang') gambarHutang();
      else gambarRiwayat();
    })
  );

  gambarRiwayat();

  /**
   * PERBAIKI HARGA YANG KEBALIK (0124).
   *
   * Nota yang diinput sebelum `0123` menyimpan angka yang diketik orang
   * sebagai harga PER SATUAN. Akibatnya terlihat di layar: satu nota berisi
   * tiga sayur berjumlah Rp84.260.000, dan angka itu sudah masuk ke biaya
   * rata-rata bahan.
   *
   * Tidak ada tombol "geser semua" tanpa melihat. Nota yang harganya SUDAH
   * benar akan rusak kalau ikut digeser, dan kerusakannya tetap terlihat
   * seperti angka — jadi tiap nota ditampilkan dengan total sekarang dan total
   * sesudahnya, lalu orangnya yang memutuskan.
   */
  async function bukaGeserHarga() {
    let daftar = [];
    try {
      daftar = await ringkasanNota(businessUnitId, { outletId });
    } catch (e) {
      toast(e.message ?? 'Daftar nota gagal dimuat.', 'error');
      return;
    }
    const calon = daftar.filter(
      (n) => !n.harga_digeser_at && Number(n.baris_berharga) > 0 && n.payment_status !== 'lunas'
    );
    if (!calon.length) {
      await infoDialog({
        title: 'Tidak ada yang perlu digeser',
        bodyHtml:
          '<p>Semua nota berharga di outlet ini sudah memakai arti yang benar, atau sudah pernah digeser.</p>' +
          '<p style="font-size:0.85rem;color:var(--color-text-muted)">Nota yang sudah <strong>lunas</strong> tidak ikut ditawarkan: nominal kasnya dihitung dari harga yang lama, jadi pembayarannya harus dibatalkan dulu.</p>'
      });
      return;
    }

    const nilai = await formDialog({
      title: 'Perbaiki harga yang kebalik',
      description:
        'Sebelum pembaruan ini, angka di kotak harga tersimpan sebagai harga PER SATUAN. ' +
        'Centang nota yang angkanya sebenarnya harga beli seluruh baris — periksa kolom "jadi" dulu, ' +
        'karena nota yang harganya sudah benar akan rusak kalau ikut digeser.',
      fields: [
        {
          name: 'daftar',
          label: 'Nota',
          type: 'html',
          html: `<div class="table-scroll"><table class="data-table kartu-sempit">
            <thead><tr><th></th><th>Nomor</th><th>Sekarang</th><th>Jadi</th></tr></thead>
            <tbody>${calon
              .map(
                (n) => `<tr>
                  <td><input type="checkbox" class="gh-pilih" data-id="${n.id}" checked /></td>
                  <td data-label="Nomor" style="font-family:ui-monospace,Menlo,monospace;font-size:0.8rem">${esc(n.code)}</td>
                  <td data-label="Sekarang" style="color:var(--color-danger)">${formatRupiah(n.total)}</td>
                  <td data-label="Jadi" style="font-weight:600">${formatRupiah(n.total_jika_digeser)}</td>
                </tr>`
              )
              .join('')}</tbody>
          </table></div>`
        }
      ],
      submitText: 'Geser yang dicentang',
      onReady: (form, { kumpulkan, setError }) => {
        // Titik tanamnya diperiksa dulu — `type: 'html'` dan `kumpulkan` tidak
        // ada di `ui.js` versi lama, dan lemparan di dalam `onReady` tidak
        // terlihat di mana pun kecuali console: dialognya tetap berdiri,
        // terlihat wajar, dan tombolnya tetap bisa ditekan.
        if (!form.querySelector('.gh-pilih') || typeof kumpulkan !== 'function') {
          setError?.(
            'Aplikasi di perangkat ini masih versi lama, jadi daftarnya tidak bisa ditampilkan. ' +
              'Tutup lalu buka lagi aplikasinya, atau muat ulang halamannya.'
          );
          return;
        }
        kumpulkan(() => {
          const ids = [...form.querySelectorAll('.gh-pilih:checked')].map((c) => c.dataset.id);
          if (!ids.length) return 'Belum ada nota yang dicentang.';
          return { ids };
        });
      }
    });
    if (!nilai) return;

    try {
      const n = await geserHargaNota(nilai.ids);
      toast(`${n} baris harga digeser di ${nilai.ids.length} nota.`, 'success');
      gambarRiwayat();
    } catch (e) {
      toast(e.message ?? 'Gagal menggeser harga.', 'error');
    }
  }

  /**
   * UBAH CARA BAYAR sebuah nota yang belum lunas — Tunai atau Tempo.
   *
   * `set_jatuh_tempo_nota` ada di database sejak `0122` dan sampai sekarang
   * tidak punya satu pun pemanggil di layar: nota yang terlanjur disimpan
   * sebagai tempo tidak bisa diubah jatuh temponya, dan yang ternyata dibayar
   * tunai harus dicari sendiri di tab sebelah. Kemampuannya ada di database,
   * jalannya tidak ada di layar — bentuk kegagalan yang berulang di repo ini.
   *
   * Arah sebaliknya (lunas -> hutang lagi) memang sudah punya tombolnya
   * sendiri, "Batalkan pembayaran", karena ia menyentuh buku kas dan tidak
   * boleh disamarkan sebagai penyuntingan biasa.
   *
   * @param {{id: string, code: string, due_date?: string|null}} nota
   * @param {() => void} sesudah penggambar ulang tampilan yang memanggilnya
   */
  async function bukaCaraBayar(nota, sesudah) {
    let kantong = [];
    try {
      kantong = await listKantongBisaKubebani(outletId);
    } catch {
      kantong = [];
    }

    const nilai = await formDialog({
      title: `Cara bayar nota ${nota.code}`,
      description:
        'Belum dibayar: notanya tetap di daftar hutang supplier, dan jatuh temponya bisa diatur di sini. ' +
        'Lunasi sekarang: pilih siapa yang membayar — kantong kas mana pun, atau Pusat.',
      fields: [
        {
          name: 'cara',
          label: 'Status',
          type: 'select',
          value: 'tempo',
          options: [
            { value: 'tempo', label: 'Belum dibayar — atur jatuh tempo' },
            { value: 'bayar', label: 'Lunasi sekarang' }
          ]
        },
        {
          name: 'tempo',
          label: 'Jatuh tempo (kosongkan kalau tanpa tenggat)',
          type: 'date',
          value: nota.due_date ?? ''
        },
        {
          name: 'kas',
          label: 'Dibayar oleh',
          type: 'select',
          options: kantong.length
            ? opsiPembayar(kantong)
            : [{ value: BAYAR_PUSAT, label: 'Pusat — tidak menyentuh kas' }],
          help: KET_PUSAT
        },
        { name: 'tanggal', label: 'Tanggal bayar', type: 'date', value: todayWIB() }
      ],
      submitText: 'Simpan',
      onReady: (form) => {
        // FIELD YANG TIDAK RELEVAN DISEMBUNYIKAN, bukan diberi label
        // "Kalau Tunai, …". Kotak yang tampil tapi diabaikan membuat orangnya
        // yakin isinya dipakai — dan yang dilaporkan persis itu: ia membuka
        // daftar kas di bawah pilihan Tempo lalu mencari Pusat di sana.
        const bagian = (nama) => form.querySelector(`#f-${nama}`)?.closest('.field');
        const caraSel = form.querySelector('#f-cara');
        const atur = () => {
          const bayar = caraSel?.value === 'bayar';
          const tempoEl = bagian('tempo');
          const kasEl2 = bagian('kas');
          const tglEl = bagian('tanggal');
          if (tempoEl) tempoEl.hidden = bayar;
          if (kasEl2) kasEl2.hidden = !bayar;
          if (tglEl) tglEl.hidden = !bayar;
        };
        caraSel?.addEventListener('change', atur);
        atur();
      }
    });
    if (!nilai) return;

    try {
      if (nilai.cara === 'bayar') {
        const { accountId, sumber } = bacaPembayar(nilai.kas);
        if (sumber === 'kas' && !accountId) {
          toast('Tidak ada kas yang bisa kamu bebani. Pilih Pusat, atau minta admin memberi outlet pada kantong kas pemegangnya.', 'error');
          return;
        }
        await bayarNota({ notaIds: [nota.id], accountId, date: nilai.tanggal, sumber });
        toast(
          sumber === 'pusat'
            ? `Nota ${nota.code} ditandai lunas oleh Pusat — kas tidak berubah.`
            : `Nota ${nota.code} ditandai lunas, kas berkurang.`,
          'success'
        );
      } else {
        await setJatuhTempoNota(nota.id, nilai.tempo || null);
        toast(nilai.tempo ? `Jatuh tempo nota ${nota.code} disetel.` : `Jatuh tempo nota ${nota.code} dikosongkan.`, 'success');
      }
      sesudah();
    } catch (e) {
      toast(e.message ?? 'Gagal menyimpan.', 'error');
    }
  }

  /** Penanda status bayar, dipakai riwayat maupun daftar hutang. */
  function lencanaStatus(n) {
    const s = statusTempo(n, todayWIB());
    if (s === 'lunas') {
      // Sumbernya ikut disebut. "Lunas" saja membuat tagihan yang dibayar
      // kantor pusat terlihat sama dengan yang keluar dari kas outlet — dan
      // yang kedua bisa dicari di buku kas, yang pertama tidak akan pernah
      // ketemu di sana.
      return n?.payment_source === 'pusat'
        ? '<span class="nota-lunas">lunas — pusat</span>'
        : '<span class="nota-lunas">lunas</span>';
    }
    if (s === 'terlambat') return `<span class="nota-telat">lewat tempo ${esc(n.due_date)}</span>`;
    if (s === 'hari-ini') return '<span class="nota-telat">jatuh tempo hari ini</span>';
    if (s === 'akan-datang') return `<span class="nota-tempo">tempo ${esc(n.due_date)}</span>`;
    return '<span class="nota-tempo">belum dibayar</span>';
  }

  /**
   * HUTANG SUPPLIER — nota yang belum dibayar, dikelompokkan per supplier.
   *
   * Nota dicentang lalu dibayar SEKALIGUS dengan satu entri kas, karena itulah
   * yang benar-benar terjadi: satu amplop berpindah tangan satu kali. Satu
   * entri per nota akan memenuhi buku kas dengan baris yang tidak punya
   * padanan di dunia nyata.
   */
  async function gambarHutang() {
    const box = wadah.querySelector('#nota-riwayat');
    if (!box) return;
    box.innerHTML = loadingHtml('Memuat hutang…', { baris: 3 });

    let daftar = [];
    let kantong = [];
    try {
      [daftar, kantong] = await Promise.all([
        ringkasanNota(businessUnitId, { outletId, status: 'belum' }),
        listKantongBisaKubebani(outletId).catch(() => [])
      ]);
    } catch (e) {
      // Tab ini memang MATI TOTAL sebelum 0122 dijalankan — view-nya belum
      // ada. Bedanya dengan riwayat: di sini tidak ada yang bisa diselamatkan,
      // jadi yang penting pesannya menyebut sebabnya. "relation nota_ringkas
      // does not exist" tidak bisa ditindaklanjuti oleh siapa pun yang berdiri
      // di depan layar ini.
      const pesan = String(e?.message ?? e);
      box.innerHTML = `<p class="error-text">${
        /nota_ringkas/.test(pesan)
          ? 'Fitur hutang supplier belum aktif di database ini — migration 0122 belum dijalankan. Riwayat nota di tab sebelah tetap bisa dipakai seperti biasa.'
          : esc(pesan)
      }</p>`;
      return;
    }

    const grup = kelompokPerSupplier(daftar, todayWIB());
    if (!grup.length) {
      box.innerHTML = '<p style="color:var(--color-text-muted);font-size:0.88rem">Tidak ada hutang supplier di outlet ini. 🎉</p>';
      return;
    }

    const totalSemua = grup.reduce((s, g) => s + g.total, 0);
    box.innerHTML = `
      <p class="field-help" style="margin:0 0 8px">
        Total hutang outlet ini: <strong>${formatRupiah(totalSemua)}</strong>. Centang nota yang dibayar, lalu tekan <strong>Bayar</strong>.
      </p>
      ${caraKerjaHtml(
        'Kenapa tanggal biaya dan tanggal kas berbeda',
        `<p class="report-note">Beberapa nota yang dibayar bersama menghasilkan <strong>satu</strong> baris di buku kas.</p>
         <p class="report-note">Barangnya dihitung sebagai biaya pada <strong>tanggal notanya</strong>, sedangkan kas
         berkurang pada <strong>tanggal pembayaran</strong>. Untuk nota Agustus yang dibayar September, dua tanggal itu
         memang berbeda — dan keduanya benar.</p>`
      )}
      ${grup
        .map(
          (g) => `<div class="inline-card" style="margin-bottom:10px">
            <div class="page-header" style="margin-bottom:6px">
              <h4 style="margin:0;font-size:0.92rem">${esc(g.supplier)}${g.terlambat ? ` <span class="nota-telat">${g.terlambat} lewat tempo</span>` : ''}</h4>
              <strong style="font-size:0.92rem">${formatRupiah(g.total)}</strong>
            </div>
            <div class="table-scroll"><table class="data-table kartu-sempit">
              <thead><tr><th></th><th>Nomor</th><th>Tanggal</th><th>Status</th><th>Total</th><th>Aksi</th></tr></thead>
              <tbody>${g.notas
                .map(
                  (n) => `<tr>
                    <td><input type="checkbox" class="hutang-pilih" data-id="${n.id}" ${Number(n.baris_tanpa_harga) > 0 ? 'disabled' : ''} /></td>
                    <td data-label="Nomor" style="font-family:ui-monospace,Menlo,monospace;font-size:0.8rem">${esc(n.code)}</td>
                    <td data-label="Tanggal">${esc(n.receipt_date)}</td>
                    <td data-label="Status">${lencanaStatus(n)}${
                      Number(n.baris_tanpa_harga) > 0
                        ? `<div class="nota-total-kurang">${n.baris_tanpa_harga} barang belum berharga — isi harganya dulu sebelum bisa dibayar</div>`
                        : ''
                    }</td>
                    <td data-label="Total">${formatRupiah(n.total)}</td>
                    <td data-label="Aksi">
                      <button class="hutang-edit" data-id="${n.id}" data-code="${esc(n.code)}">Isi harga</button>
                      <button class="hutang-tempo" data-id="${n.id}" data-code="${esc(n.code)}">Tunai/Tempo</button>
                    </td>
                  </tr>`
                )
                .join('')}</tbody>
            </table></div>
          </div>`
        )
        .join('')}
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin-top:6px">
        <div class="field" style="margin:0;min-width:220px;flex:1 1 220px">
          <label>Dibayar oleh</label>
          <select id="hutang-kas">${opsiPembayar(kantong)
            .map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`)
            .join('')}</select>
        </div>
        <div class="field" style="margin:0;min-width:150px;flex:0 1 150px">
          <label>Tanggal bayar</label>
          <input type="date" id="hutang-tgl" value="${todayWIB()}" max="${todayWIB()}" />
        </div>
        <button class="primary" id="hutang-bayar" style="max-width:200px">Bayar yang dicentang</button>
      </div>
      <p class="field-help" id="hutang-ket-sumber" style="margin:4px 0 0"></p>
      <p class="error-text" id="hutang-error"></p>`;

    // Keterangan Pusat muncul HANYA saat Pusat yang dipilih. Ditampilkan
    // terus-menerus, ia jadi paragraf yang dilewati mata; ditampilkan tepat
    // saat relevan, ia dibaca.
    const kasSel = box.querySelector('#hutang-kas');
    const ketSumber = box.querySelector('#hutang-ket-sumber');
    const gambarSumber = () => {
      ketSumber.textContent = kasSel.value === BAYAR_PUSAT ? KET_PUSAT : '';
    };
    kasSel.addEventListener('change', () => {
      gambarSumber();
      // Aturan lintas-outlet ikut berubah begitu pembayarnya berganti, jadi
      // pesan kesalahannya harus dihitung ulang — kalau tidak, orang melihat
      // "berasal dari 2 outlet berbeda" padahal ia sudah memilih Pusat.
      const p = bolehDibayar(terpilih(), { lintasOutlet: kasSel.value === BAYAR_PUSAT });
      errBox.textContent = p.boleh || !terpilih().length ? '' : p.alasan;
    });
    gambarSumber();

    const errBox = box.querySelector('#hutang-error');
    const terpilih = () => {
      const ids = [...box.querySelectorAll('.hutang-pilih:checked')].map((c) => c.dataset.id);
      return daftar.filter((n) => ids.includes(n.id));
    };

    // ISI HARGA DARI SINI JUGA.
    //
    // Di tab inilah nota tanpa harga justru terlihat ("6 barang belum
    // berharga"). Memaksa orangnya pindah ke tab sebelah lalu mencari nomor
    // yang sama adalah pekerjaan yang tidak perlu ada — apalagi karena daftar
    // riwayatnya memotong 15 baris teratas, sehingga nota lama seperti
    // TRM-260902-02A3 tidak bisa dijangkau dari sana sama sekali.
    box.querySelectorAll('.hutang-edit').forEach((b) =>
      b.addEventListener('click', sekaliJalan(() => bukaEditNota(daftar.find((n) => n.id === b.dataset.id) ?? { id: b.dataset.id, code: b.dataset.code }, gambarHutang)))
    );
    box.querySelectorAll('.hutang-tempo').forEach((b) =>
      b.addEventListener('click', sekaliJalan(() => bukaCaraBayar(daftar.find((n) => n.id === b.dataset.id) ?? { id: b.dataset.id, code: b.dataset.code }, gambarHutang)))
    );

    box.querySelectorAll('.hutang-pilih').forEach((c) =>
      c.addEventListener('change', () => {
        const p = bolehDibayar(terpilih(), { lintasOutlet: kasSel.value === BAYAR_PUSAT });
        errBox.textContent = p.boleh || !terpilih().length ? '' : p.alasan;
      })
    );

    box.querySelector('#hutang-bayar').addEventListener(
      'click',
      sekaliJalan(async () => {
        errBox.textContent = '';
        const pilih = terpilih();
        const { accountId, sumber } = bacaPembayar(kasSel.value);
        const p = bolehDibayar(pilih, { lintasOutlet: sumber === 'pusat' });
        if (!p.boleh) {
          errBox.textContent = p.alasan;
          return;
        }
        if (sumber === 'kas' && !accountId) {
          errBox.textContent =
            'Tidak ada kas yang bisa kamu bebani. Pilih Pusat, atau minta admin memberi outlet pada kantong kas pemegangnya.';
          return;
        }
        const ok = await confirmDialog({
          title: `Bayar ${pilih.length} nota?`,
          messageHtml:
            (sumber === 'pusat'
              ? `Total <strong>${formatRupiah(p.total)}</strong> ditandai lunas atas nama Pusat. ` +
                '<strong>Tidak ada baris yang masuk ke buku kas mana pun</strong>, jadi nominal ini tidak akan muncul di laporan kas — ' +
                'angkanya hanya bisa dibaca dari notanya. '
              : `Total <strong>${formatRupiah(p.total)}</strong> akan keluar dari kas yang dipilih, sebagai <strong>satu</strong> baris di buku kas. `) +
            'Setelah dibayar, isi notanya tidak bisa diubah lagi sampai pembayarannya dibatalkan.',
          confirmText: 'Bayar'
        });
        if (!ok) return;
        try {
          await bayarNota({
            notaIds: pilih.map((n) => n.id),
            accountId,
            date: box.querySelector('#hutang-tgl').value,
            sumber
          });
          toast(`${pilih.length} nota dilunasi.`, 'success');
          gambarHutang();
        } catch (e) {
          errBox.textContent = e.message ?? 'Gagal membayar.';
        }
      })
    );
  }

  async function gambarRiwayat() {
    const box = wadah.querySelector('#nota-riwayat');
    if (!box) return;
    let daftar = [];
    try {
      daftar = await riwayatNota(businessUnitId, { outletId });
    } catch (e) {
      box.innerHTML = `<p class="error-text">${esc(e.message ?? e)}</p>`;
      return;
    }
    // DAFTAR YANG DIPOTONG TANPA JALAN KE SISANYA.
    //
    // Versi pertama menampilkan 15 baris teratas dan berhenti di situ. Nota
    // Mitra Plastik tanggal 1 September ADA di database, muncul di tab Hutang
    // Supplier, dan tombol Edit-nya tidak bisa dicapai dari mana pun — jadi
    // harganya tidak bisa diisi. Yang terlihat cuma "notanya tidak ada".
    //
    // Batas itu sendiri masuk akal: daftar ratusan baris di HP tidak berguna.
    // Yang tidak boleh adalah batas TANPA pintu — pencarian dan "muat lebih
    // banyak" itulah pintunya.
    const cari = kataCari.trim().toLowerCase();
    const cocok = cari
      ? daftar.filter((n) =>
          `${n.code ?? ''} ${n.supplier ?? ''} ${n.invoice_no ?? ''} ${n.receipt_date ?? ''}`.toLowerCase().includes(cari)
        )
      : daftar;
    const tampil = cocok.slice(0, batasRiwayat);

    box.innerHTML = `
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px">
        <input type="search" id="nota-cari" placeholder="Cari nomor, supplier, atau tanggal…"
               value="${esc(kataCari)}" style="flex:1 1 220px;min-width:180px" />
        <span style="font-size:0.78rem;color:var(--color-text-muted)">${tampil.length} dari ${cocok.length} nota${
          cari ? ` (dari ${daftar.length} total)` : ''
        }</span>
      </div>` +
      (tampil.length
      ? `<div class="table-scroll"><table class="data-table kartu-sempit">
          <thead><tr><th>Nomor</th><th>Tanggal</th><th>Supplier</th><th>Bayar</th><th>Nota</th><th>Aksi</th></tr></thead>
          <tbody>${tampil
            .map(
              (n) => {
                // NOTA BATAL TETAP TERLIHAT, tapi tidak bisa disentuh.
                //
                // Menyembunyikannya akan membuat orang mengira notanya hilang
                // dan menginput ulang — sementara stoknya sudah ditarik. Yang
                // dibuang cuma tombolnya, bukan barisnya.
                const batal = n.status === 'dibatalkan';
                return `<tr${batal ? ' class="nota-baris-batal"' : ''}>
                <td data-label="Nomor" style="font-family:ui-monospace,Menlo,monospace;font-size:0.8rem">${esc(n.code)}</td>
                <td data-label="Tanggal">${esc(n.receipt_date)}</td>
                <td data-label="Supplier">${esc(n.supplier ?? '-')}</td>
                <td data-label="Bayar">${
                  batal
                    ? `<span class="badge badge-batal">dibatalkan</span>${
                        n.alasan_batal ? `<div style="font-size:0.72rem;color:var(--color-text-muted)">${esc(n.alasan_batal)}</div>` : ''
                      }`
                    : lencanaStatus(n)
                }</td>
                <td data-label="Nota">${
                  n.photo_path
                    ? `<button class="nota-foto-lihat" data-path="${esc(n.photo_path)}">Lihat</button>`
                    : '<span style="color:var(--color-danger);font-size:0.8rem">belum ada</span>'
                }</td>
                <td data-label="Aksi">${
                  batal
                    ? '<span style="font-size:0.78rem;color:var(--color-text-muted)">—</span>'
                    : `
                  <button class="nota-isi" data-id="${n.id}" data-code="${esc(n.code)}">Isi</button>
                  <!-- EDIT SELALU ADA, termasuk pada nota lunas (0131).
                       Kasnya ikut disesuaikan sebesar selisihnya, jadi tidak ada
                       lagi alasan menyembunyikan tombolnya. Yang berubah cuma
                       peringatan di dalam dialognya. -->
                  <button class="nota-edit" data-id="${n.id}" data-code="${esc(n.code)}"
                          data-lunas="${n.payment_status === 'lunas' ? '1' : ''}">Edit</button>
                  ${
                    n.payment_status === 'lunas'
                      ? `<button class="nota-batal" data-id="${n.id}" data-code="${esc(n.code)}">Batalkan pembayaran</button>`
                      : `<button class="nota-cara-bayar" data-id="${n.id}" data-code="${esc(n.code)}">Tunai/Tempo</button>`
                  }
                  <button class="nota-tambah-foto" data-id="${n.id}" data-code="${esc(n.code)}">${n.photo_path ? 'Ganti foto' : '+ Foto'}</button>
                  <button class="btn-danger nota-hapus" data-id="${n.id}" data-code="${esc(n.code)}"
                          data-lunas="${n.payment_status === 'lunas' ? '1' : ''}">Hapus</button>`
                }</td>
              </tr>`;
              }
            )
            .join('')}</tbody>
        </table></div>` +
        (cocok.length > tampil.length
          ? `<button id="nota-lagi" style="max-width:220px;margin-top:8px">Muat ${Math.min(25, cocok.length - tampil.length)} nota lagi</button>`
          : '')
      : `<p style="color:var(--color-text-muted);font-size:0.88rem">${
          cari ? 'Tidak ada nota yang cocok dengan pencarianmu.' : 'Belum ada nota di outlet ini.'
        }</p>`);

    // Pencariannya menyaring daftar yang SUDAH diambil, bukan meminta ulang ke
    // server. `riwayatNota` memang mengambil semuanya (lewat `ambilSemua`),
    // jadi menambah permintaan per ketikan cuma memperlambat tanpa menemukan
    // apa pun yang baru.
    const cariEl = box.querySelector('#nota-cari');
    cariEl?.addEventListener('input', () => {
      kataCari = cariEl.value;
      batasRiwayat = 15;
      const posisi = cariEl.selectionStart;
      gambarRiwayat().then(() => {
        const baru = wadah.querySelector('#nota-cari');
        // Fokus & posisi kursor dikembalikan: tanpa ini, mengetik huruf kedua
        // mustahil karena kotaknya baru saja digambar ulang dan kehilangan fokus.
        if (baru) {
          baru.focus();
          baru.setSelectionRange(posisi, posisi);
        }
      });
    });
    box.querySelector('#nota-lagi')?.addEventListener('click', () => {
      batasRiwayat += 25;
      gambarRiwayat();
    });

    box.querySelectorAll('.nota-foto-lihat').forEach((b) =>
      b.addEventListener('click', async () => {
        let url = null;
        try {
          url = await urlFotoNota(b.dataset.path);
        } catch (error) {
          return toast(pesanGagalFoto(error), 'error');
        }
        if (!url) return toast(PESAN_GAGAL_UMUM, 'error');
        await infoDialog({ title: 'Foto Nota', bodyHtml: `<img src="${url}" alt="Foto nota" style="max-width:100%;border-radius:8px" />` });
      })
    );

    box.querySelectorAll('.nota-isi').forEach((b) =>
      b.addEventListener(
        'click',
        sekaliJalan(async () => {
          const isi = await itemNota(b.dataset.id).catch(() => []);
          await infoDialog({
            title: `Nota ${b.dataset.code}`,
            bodyHtml: isi.length
              ? `<table class="data-table kartu-sempit"><thead><tr><th>Barang</th><th>Jumlah</th><th>Harga beli</th><th>Per satuan</th></tr></thead><tbody>${isi
                  .map(
                    (i) =>
                      `<tr><td data-label="Barang">${esc(i.products?.name ?? '-')}</td>` +
                      `<td data-label="Jumlah">${formatNum(i.qty)} ${esc(i.products?.base_unit ?? '')}</td>` +
                      `<td data-label="Harga beli">${
                        hargaBaris(i) == null
                          ? '<span style="color:var(--color-danger)">belum diisi</span>'
                          : formatRupiah(hargaBaris(i))
                      }</td>` +
                      // Turunan per-satuannya ditampilkan supaya orang bisa
                      // memeriksa dirinya sendiri: Rp180.000 untuk 5.000 gr
                      // adalah Rp36/gr, dan angka itu yang masuk ke biaya
                      // rata-rata bahan. Kalau yang muncul Rp180.000/gr,
                      // berarti kolomnya salah diisi.
                      `<td data-label="Per satuan">${
                        i.unit_cost == null ? '-' : `${formatRupiah(i.unit_cost)}/${esc(i.products?.base_unit ?? '')}`
                      }</td></tr>`
                  )
                  .join('')}</tbody></table>` +
                (() => {
                  // Total & berapa baris yang belum berharga — persis seperti di
                  // form isian. Dua tempat yang menampilkan hal yang sama harus
                  // memakai perhitungan yang sama, kalau tidak orang akan
                  // menemukan dua total berbeda untuk satu nota.
                  const r = ringkasNota(isi);
                  return `<p style="margin:8px 0 0;font-size:0.86rem">Total nota: <strong>${formatRupiah(r.total)}</strong>${
                    r.tanpaHarga
                      ? `<br /><span class="nota-total-kurang">${r.tanpaHarga} barang belum diisi harganya — tekan <strong>Edit</strong> untuk melengkapinya.</span>`
                      : ''
                  }</p>`;
                })()
              : '<p>Nota ini tidak berisi barang.</p>'
          });
        })
      )
    );

    // ---- BATALKAN PEMBAYARAN ----
    //
    // Pembatalan berlaku untuk SELURUH pembayaran, bukan satu nota di
    // dalamnya — dan kalau pembayarannya menggabungkan beberapa nota, itu
    // harus dikatakan SEBELUM ditekan. Orang yang mengira membatalkan satu
    // nota lalu mendapati enam nota lain ikut terbuka tidak punya cara
    // mengetahui bahwa itu memang perilakunya.
    box.querySelectorAll('.nota-batal').forEach((b) =>
      b.addEventListener(
        'click',
        sekaliJalan(async () => {
          const nota = daftar.find((n) => n.id === b.dataset.id);
          const serumpun = nota?.payment_entry_id
            ? daftar.filter((n) => n.payment_entry_id === nota.payment_entry_id)
            : [nota].filter(Boolean);
          const lain = serumpun.filter((n) => n.id !== b.dataset.id);

          const ok = await confirmDialog({
            title: `Batalkan pembayaran nota ${b.dataset.code}?`,
            messageHtml:
              (lain.length
                ? `Nota ini dibayar bersama <strong>${lain.length} nota lain</strong> (${lain.map((n) => esc(n.code)).join(', ')}) dalam satu pembayaran, jadi <strong>semuanya</strong> akan kembali jadi hutang.<br /><br />`
                : '') +
              'Uangnya dikembalikan lewat baris <strong>baru</strong> di buku kas — baris pembayaran yang lama tetap ada. ' +
              'Buku kas mencatat dua kejadian karena memang ada dua kejadian.',
            confirmText: 'Batalkan pembayaran',
            danger: true
          });
          if (!ok) return;
          try {
            const n = await batalkanPembayaranNota(b.dataset.id);
            toast(`${n} nota kembali jadi hutang; kasnya sudah dikembalikan.`, 'success');
            gambarRiwayat();
          } catch (e) {
            toast(e.message ?? 'Gagal membatalkan pembayaran.', 'error');
          }
        })
      )
    );

    // ---- EDIT NOTA: pop up, sama bentuknya dengan "Isi" ----
    //
    // Nota yang sudah tersimpan tetap bisa diperbaiki, dan itu memang
    // diperlukan: harga sering baru diketahui belakangan (nota fisiknya
    // menyusul), dan jumlah bisa salah ketik.
    //
    // BARANGNYA TIDAK BISA DITAMBAH DI SINI, hanya diubah atau dinolkan. Itu
    // batas yang disengaja: menambah barang berarti nota fisiknya berbeda dari
    // yang tercatat, dan itu nota baru — bukan koreksi. Menyamarkannya sebagai
    // edit membuat satu nomor nota memuat dua kiriman yang berbeda.
    box.querySelectorAll('.nota-edit').forEach((b) =>
      b.addEventListener('click', sekaliJalan(() => bukaEditNota(daftar.find((n) => n.id === b.dataset.id) ?? { id: b.dataset.id, code: b.dataset.code }, gambarRiwayat)))
    );

    box.querySelectorAll('.nota-cara-bayar').forEach((b) =>
      b.addEventListener('click', sekaliJalan(() => bukaCaraBayar(daftar.find((n) => n.id === b.dataset.id) ?? { id: b.dataset.id, code: b.dataset.code }, gambarRiwayat)))
    );

    // HAPUS = BATALKAN, dan konsekuensinya disebut sebelum ditekan.
    //
    // Nota yang dibatalkan menarik stoknya kembali, dan kalau sudah dibayar,
    // uangnya juga. Dua hal itu tidak terlihat dari kata "Hapus" — dan yang
    // menekannya sedang berdiri di gudang, bukan sedang membaca dokumentasi.
    box.querySelectorAll('.nota-hapus').forEach((b) =>
      b.addEventListener(
        'click',
        sekaliJalan(async () => {
          const n = daftar.find((x) => x.id === b.dataset.id);
          const lunas = b.dataset.lunas === '1';
          const total = Number(n?.total ?? 0);

          const isian = await formDialog({
            title: `Batalkan nota ${b.dataset.code}?`,
            description:
              'Stok yang masuk lewat nota ini akan DITARIK KEMBALI' +
              (lunas ? `, dan ${formatRupiah(total)} dikembalikan ke kas.` : '.') +
              '\n\nNotanya tidak dihapus — nomornya tetap ada di riwayat, ditandai dibatalkan, ' +
              'supaya kalau ada selisih dengan supplier nanti jejaknya masih bisa dibaca.',
            fields: [
              // ALASAN WAJIB, dan servernya juga menuntutnya (0131). Diminta di
              // sini supaya penolakannya tidak datang sesudah orangnya menekan
              // tombol merah.
              { name: 'alasan', label: 'Alasan pembatalan', type: 'text', value: '', placeholder: 'mis. salah input, barang diretur' }
            ],
            submitText: 'Ya, batalkan nota',
            danger: true
          });
          if (!isian) return;
          if (!String(isian.alasan ?? '').trim()) {
            toast('Sebutkan alasan pembatalannya — walau sesingkat "salah input".', 'warning');
            return;
          }

          try {
            const ditarik = await batalkanNota(b.dataset.id, isian.alasan);
            toast(
              lunas
                ? `Nota ${b.dataset.code} dibatalkan. Stok ditarik dan ${formatRupiah(ditarik)} kembali ke kas.`
                : `Nota ${b.dataset.code} dibatalkan. Stoknya sudah ditarik.`,
              'success'
            );
          } catch (e) {
            toast(e.message ?? 'Gagal membatalkan nota.', 'error');
            return;
          }
          gambarRiwayat();
        })
      )
    );
 
    // MENAMBAH FOTO YANG MENYUSUL — jalur yang paling sering dipakai, dan
    // sengaja TIDAK menyentuh barangnya sama sekali (`items: null`). Mengirim
    // ulang daftar barang di sini akan menghasilkan pergerakan penyeimbang
    // untuk perubahan yang tidak pernah diminta siapa pun.
    box.querySelectorAll('.nota-tambah-foto').forEach((b) =>
      b.addEventListener(
        'click',
        sekaliJalan(async () => {
          const input = document.createElement('input');
          input.type = 'file';
          input.accept = 'image/*';
          input.capture = 'environment';
          input.addEventListener('change', async () => {
            const f = input.files?.[0];
            if (!f) return;
            try {
              const path = await unggahFotoNota(outletId, f);
              await ubahNota(b.dataset.id, { photoPath: path, items: null });
              toast(`Foto nota ${b.dataset.code} tersimpan.`, 'success');
              gambarRiwayat();
            } catch (e) {
              toast(e.message ?? 'Gagal menyimpan foto.', 'error');
            }
          });
          input.click();
        })
      )
    );
  }

  /**
   * EDIT ISI NOTA — dipanggil dari riwayat MAUPUN dari tab Hutang Supplier.
   *
   * Dulu terikat langsung ke tombol di riwayat. Tab Hutang adalah tempat nota
   * tanpa harga justru terlihat ("6 barang belum berharga"), dan memaksa
   * orangnya pindah tab lalu mencari nomor yang sama adalah pekerjaan yang
   * tidak perlu ada — apalagi ketika daftar riwayatnya sendiri memotong 15
   * baris teratas.
   *
   * @param {{id: string, code: string, supplier?: string, invoice_no?: string}} nota
   * @param {() => void} sesudah
   */
  async function bukaEditNota(nota, sesudah) {
          let isi;
          try {
            isi = await itemNota(nota.id);
          } catch (e) {
            toast(e.message ?? 'Isi nota gagal dimuat.', 'error');
            return;
          }
          if (!isi.length) {
            toast('Nota ini tidak berisi barang, jadi tidak ada yang bisa diubah.', 'warning');
            return;
          }

          // PICKER YANG SAMA DENGAN LAYAR BUAT NOTA — bukan salinan.
          //
          // Percobaan pertama membuat satu pasang field per barang lewat
          // `formDialog`: "Telur Ayam — jumlah", "Telur Ayam — harga per gr",
          // dan seterusnya, menurun. Untuk nota berisi enam barang itu dua
          // belas kotak bertumpuk, judulnya mengulang nama bahan yang sama dua
          // kali, dan di HP orangnya menggulir jauh hanya untuk memastikan
          // sudah mengisi semuanya.
          //
          // Dan bentuk itu tidak bisa MENAMBAH barang sama sekali — jumlah
          // fieldnya ditentukan saat dialog dibuka.
          //
          // `createItemPicker` sudah menjawab ketiganya: nama, jumlah, dan
          // harga berjajar dalam satu baris; ada "+ Tambah Produk"; dan pada
          // layar sempit barisnya membungkus sendiri (`@media 560px`) alih-alih
          // memaksa gulir ke samping.
          let picker = null;
          const sudahLunas = nota?.payment_status === 'lunas';
          const nilai = await formDialog({
            title: `Edit Nota ${nota.code}`,
            description:
              'Barang boleh ditambah, jumlahnya diubah, atau dihapus dengan tombol ✕. ' +
              'Harga boleh dikosongkan kalau memang belum tahu — yang kosong tidak ikut menghitung biaya rata-rata bahan.' +
              (sudahLunas
                ? // NOTA LUNAS TETAP BISA DIPERBAIKI (0131), dan orangnya harus
                  // tahu konsekuensinya SEBELUM menekan Simpan — bukan setelah
                  // melihat saldo kasnya berubah.
                  '\n\nNota ini SUDAH DIBAYAR. Kalau totalnya berubah, kas ikut disesuaikan otomatis sebesar selisihnya, ' +
                  'dan penyesuaian itu muncul sebagai baris tersendiri di buku kas.'
                : ''),
            fields: [
              // TANGGAL BISA DIPERBAIKI — bagian dari keluhan aslinya.
              //
              // Tanggal nota menentukan bulan mana pembelian ini masuk. Salah
              // ketik tanggal memindahkan biayanya ke bulan yang salah, dan
              // yang menemukannya adalah orang yang menutup buku bulan itu.
              { name: 'tanggal', label: 'Tanggal nota', type: 'date', value: nota?.receipt_date ?? '' },
              // DAFTAR YANG SAMA DENGAN FORM TAMBAH.
              //
              // Celah yang sempat tertinggal: dropdown supplier dipasang di
              // form tambah saja, dan dialog Edit ini tetap kotak teks bebas.
              // Akibatnya nama yang sudah benar saat dibuat bisa berubah jadi
              // ejaan lain saat diperbaiki — lalu notanya tertahan di ekspor
              // ESB, dan sebabnya justru perbaikan yang dimaksudkan menolong.
              //
              // `allowCreate` tetap menyala, alasannya sama dengan di form
              // tambah: memaksa memilih dari daftar membuat nota yang
              // suppliernya belum terdaftar tidak bisa diperbaiki sama sekali.
              daftarSupplier.length
                ? {
                    name: 'supplier',
                    label: 'Supplier',
                    type: 'searchselect',
                    value: nota?.supplier ?? '',
                    placeholder: 'pilih atau ketik nama supplier…',
                    allowCreate: true,
                    options: daftarSupplier.map((s) => ({
                      value: s.nama,
                      label: s.nama,
                      hint: s.kode ? `kode ESB ${s.kode}` : ''
                    }))
                  }
                : { name: 'supplier', label: 'Supplier', type: 'text', value: nota?.supplier ?? '' },
              { name: 'invoice', label: 'No. Invoice', type: 'text', value: nota?.invoice_no ?? '' },
              ...(sudahLunas
                ? [{ name: 'alasan', label: 'Alasan perbaikan', type: 'text', value: '', placeholder: 'mis. harga salah ketik' }]
                : []),
              { name: 'barang', label: 'Barang', type: 'html', html: '<div id="nota-edit-picker"></div>' }
            ],
            submitText: 'Simpan Perubahan',
            onReady: (form, { kumpulkan, setError }) => {
              // TITIK TANAMNYA DIPERIKSA DULU.
              //
              // Kalau `ui.js` di perangkat ini masih versi lama, `type: 'html'`
              // tidak dikenal dan wadahnya tidak pernah ada. Memanggil
              // `createItemPicker(null, …)` akan melempar di dalam `onReady`,
              // dan lemparan di situ tidak terlihat di mana pun kecuali console
              // — dialognya tetap berdiri, terlihat wajar, dan tombol Simpan
              // tetap bisa ditekan.
              //
              // `kumpulkan` juga tidak ada di `ui.js` lama; memanggilnya akan
              // melempar sebelum sempat mendaftarkan apa pun.
              const wadah = form.querySelector('#nota-edit-picker');
              if (!wadah || typeof kumpulkan !== 'function') {
                setError?.(
                  'Aplikasi di perangkat ini masih versi lama, jadi daftar barangnya tidak bisa ditampilkan. ' +
                    'Tutup lalu buka lagi aplikasinya, atau muat ulang halamannya.'
                );
                return;
              }

              picker = createItemPicker(wadah, {
                products,
                showStock: false,
                hargaSatuan: true,
                tanpaDuplikat: true,
                initial: isi.map((i) => ({ product_id: i.product_id, qty: i.qty, line_total: i.line_total ?? '' }))
              });

              // Isinya dibaca SAAT SIMPAN DITEKAN, selagi dialognya masih
              // berdiri. Membacanya sesudah `await` kebetulan masih berhasil —
              // `close()` menunda pembongkaran DOM 200 ms untuk animasi — dan
              // bergantung pada jeda animasi adalah ketergantungan yang tidak
              // terlihat di kode mana pun.
              kumpulkan(() => {
                const items = picker.getItems();
                if (!items.length) {
                  return 'Nota harus berisi minimal satu barang. Kalau seluruhnya salah, hapus barangnya satu per satu lalu buat nota baru.';
                }
                if (picker.adaDuplikat()) {
                  return `${picker.namaDuplikat().join(', ')} ada di lebih dari satu baris. Gabungkan dulu jadi satu baris.`;
                }
                // BARANG YANG DIHAPUS dari picker tidak ikut terkirim — dan
                // ketiadaannya itulah yang dibaca server sebagai "dibatalkan",
                // lalu dibuatkan pergerakan penyeimbang negatif (0084).
                //
                // Mengirimnya sebagai jumlah 0 justru DILEWATI server tanpa
                // efek apa pun: barangnya tetap ada, sementara orangnya sudah
                // melihatnya hilang dari layar.
                return { items };
              });
            }
          });
          if (!nilai) return;

          // SATU JALUR UNTUK KEDUANYA.
          //
          // `koreksiNota` menyesuaikan kas kalau notanya sudah dibayar, dan
          // tidak melakukan apa-apa pada kas kalau belum. Memakai dua fungsi
          // berbeda tergantung status berarti suatu hari salah satunya lupa
          // diperbarui — dan yang lupa adalah jalur yang menyentuh uang.
          let selisih = 0;
          try {
            selisih = await koreksiNota({
              id: nota.id,
              receiptDate: nilai.tanggal || null,
              supplier: nilai.supplier,
              invoiceNo: nilai.invoice,
              items: nilai.items,
              alasan: nilai.alasan
            });
          } catch (e) {
            toast(e.message ?? 'Gagal menyimpan perubahan.', 'error');
            return;
          }
          // Selisihnya DISEBUT ANGKANYA. "Nota diperbarui" saja membuat orang
          // harus membuka buku kas untuk tahu apa yang terjadi pada uangnya.
          toast(
            selisih === 0
              ? `Nota ${nota.code} diperbarui.`
              : selisih > 0
                ? `Nota ${nota.code} diperbarui. Kas keluar tambahan ${formatRupiah(selisih)}.`
                : `Nota ${nota.code} diperbarui. ${formatRupiah(Math.abs(selisih))} dikembalikan ke kas.`,
            'success'
          );
          sesudah();
  }
}

