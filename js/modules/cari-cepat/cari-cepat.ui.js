/* CARI CEPAT — lapisan tampilan.
 *
 * Aturan peringkatnya ada di cari-cepat.js (modul murni, bisa diuji tanpa
 * peramban). Berkas ini hanya mengurus kotaknya: membuka, menutup, papan
 * ketik, dan memanggil balik saat satu modul dipilih.
 *
 * Satu kotak dipakai bersama seluruh Admin Portal dan dibuat sekali saja
 * (lihat `pasangCariCepat`). Membuatnya ulang tiap kali dibuka pernah
 * dicoba dan menimbulkan masalah yang sulit dilacak: pendengar `keydown`
 * di `document` ikut terpasang berkali-kali, sehingga satu ketukan Escape
 * menutup kotaknya beberapa kali — yang tidak terlihat, sampai ada layar
 * lain yang juga mendengar Escape dan ikut tertutup.
 */

import { escapeHtml } from '../../core/ui.js';
import { getModuleIcon } from '../../core/module-icons.js';
import { cariModul, indeksBerikut } from './cari-cepat.js';

const ID_LAPIS = 'cari-cepat-lapis';

/** Status kotak yang sedang terbuka. Disimpan di luar DOM karena indeks
 *  sorotan harus bertahan antar penekanan tombol, dan menyimpannya sebagai
 *  atribut DOM berarti membacanya kembali sebagai string setiap kali. */
let keadaan = null;

function elLapis() {
  return document.getElementById(ID_LAPIS);
}

function gambarHasil() {
  if (!keadaan) return;
  const wadah = document.getElementById('cari-cepat-hasil');
  if (!wadah) return;

  if (keadaan.hasil.length === 0) {
    // Pesannya menyebut kuerinya kembali. "Tidak ada hasil" saja membuat
    // orang mengira fiturnya rusak; menampilkan apa yang dicari membuat
    // salah ketik langsung kelihatan.
    wadah.innerHTML = `<p class="cc-kosong">Tidak ada modul yang cocok dengan “${escapeHtml(keadaan.kueri)}”.</p>`;
    return;
  }

  wadah.innerHTML = keadaan.hasil
    .map(
      (mod, i) => `
      <button type="button" class="cc-baris${i === keadaan.sorot ? ' cc-sorot' : ''}"
              data-cc-kode="${escapeHtml(mod.code)}" data-cc-indeks="${i}">
        <span class="cc-ikon">${getModuleIcon(mod.code)}</span>
        <span class="cc-nama">${escapeHtml(mod.name)}</span>
      </button>`,
    )
    .join('');

  // Baris tersorot digulir ke dalam pandangan. Tanpa ini, menekan panah
  // bawah berulang kali di HP menyorot baris yang sudah berada di luar
  // kotak — sorotannya bergerak, layarnya tidak.
  wadah.querySelector('.cc-sorot')?.scrollIntoView({ block: 'nearest' });
}

function hitungUlang(kueri) {
  if (!keadaan) return;
  keadaan.kueri = kueri;
  keadaan.hasil = cariModul(keadaan.daftar, kueri);
  keadaan.sorot = 0;
  gambarHasil();
}

export function tutupCariCepat() {
  const lapis = elLapis();
  if (lapis) lapis.hidden = true;
  if (keadaan?.fokusSebelum?.isConnected) {
    // Kembalikan fokus ke tempat asalnya. Pemakai papan ketik yang menutup
    // kotak ini tanpa memilih apa pun harus mendarat kembali di tombol yang
    // ia tekan, bukan di awal halaman.
    keadaan.fokusSebelum.focus();
  }
  keadaan = null;
}

/** Buka kotaknya dengan daftar modul terbaru.
 *
 *  `daftar` diminta pada saat dibuka, bukan disimpan sekali di awal:
 *  daftar modul berubah saat admin berpindah Business Unit, dan daftar
 *  yang basi akan menawarkan modul yang tidak lagi boleh dibuka — yang
 *  baru ketahuan setelah diklik dan layarnya gagal.
 */
export function bukaCariCepat(daftar) {
  const lapis = elLapis();
  if (!lapis) return;

  keadaan = {
    daftar: Array.isArray(daftar) ? daftar : [],
    kueri: '',
    hasil: [],
    sorot: 0,
    fokusSebelum: document.activeElement,
  };

  lapis.hidden = false;
  const input = document.getElementById('cari-cepat-input');
  if (input) {
    input.value = '';
    input.focus();
  }
  hitungUlang('');
}

function pilihIndeks(i) {
  const mod = keadaan?.hasil?.[i];
  if (!mod) return;
  const panggil = keadaan.alPilih;
  tutupCariCepat();
  // Panggilan baliknya dijalankan SETELAH kotaknya tertutup. Urutan ini
  // penting: membuka modul mengganti isi `.app-content`, dan kalau kotaknya
  // masih terbuka saat itu, fokus dikembalikan ke elemen yang sudah dibuang.
  panggil?.(mod.code);
}

/** Pasang kotaknya sekali untuk seumur halaman.
 *
 *  `ambilDaftar` adalah fungsi, bukan daftar: lihat alasannya di
 *  `bukaCariCepat`. `alPilih` menerima kode modul yang dipilih.
 */
export function pasangCariCepat({ ambilDaftar, alPilih }) {
  if (elLapis()) return; // sudah terpasang

  const lapis = document.createElement('div');
  lapis.id = ID_LAPIS;
  lapis.className = 'cc-lapis';
  lapis.hidden = true;
  lapis.innerHTML = `
    <div class="cc-kotak" role="dialog" aria-modal="true" aria-label="Cari modul">
      <div class="cc-input-baris">
        <span class="cc-input-ikon" aria-hidden="true">🔍</span>
        <input id="cari-cepat-input" type="text" autocomplete="off" spellcheck="false"
               placeholder="Cari modul… (mis. opname, kas, presensi)" />
        <kbd class="cc-esc">Esc</kbd>
      </div>
      <div id="cari-cepat-hasil" class="cc-hasil"></div>
      <div class="cc-kaki">
        <span><kbd>↑</kbd><kbd>↓</kbd> pilih</span>
        <span><kbd>Enter</kbd> buka</span>
      </div>
    </div>`;
  document.body.appendChild(lapis);

  // Ketukan di luar kotak menutupnya. Diperiksa dengan `=== lapis` dan bukan
  // `!kotak.contains(...)`: ketukan yang DIMULAI di dalam kotak lalu
  // dilepaskan di luar (saat menyeret untuk memilih teks) tidak boleh
  // menutupnya.
  lapis.addEventListener('mousedown', (event) => {
    if (event.target === lapis) tutupCariCepat();
  });

  lapis.querySelector('#cari-cepat-input').addEventListener('input', (event) => {
    hitungUlang(event.target.value);
  });

  document.getElementById('cari-cepat-hasil').addEventListener('click', (event) => {
    const baris = event.target.closest('[data-cc-indeks]');
    if (!baris) return;
    pilihIndeks(Number(baris.dataset.ccIndeks));
  });

  // Satu pendengar papan ketik untuk seluruh halaman: pembuka (Ctrl/Cmd+K)
  // dan penggerak sorotan sekaligus. Dipisah jadi dua pendengar pernah
  // dicoba dan membuat Escape ditangani dua kali.
  document.addEventListener('keydown', (event) => {
    const terbuka = keadaan !== null;

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      // preventDefault wajib: Ctrl+K adalah "fokus ke kolom alamat" di
      // beberapa peramban, dan tanpa ini kotaknya terbuka sekaligus
      // fokusnya lompat keluar halaman.
      event.preventDefault();
      if (terbuka) tutupCariCepat();
      else bukaCariCepatDengan();
      return;
    }

    if (!terbuka) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      tutupCariCepat();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      keadaan.sorot = indeksBerikut(
        keadaan.sorot,
        keadaan.hasil.length,
        event.key === 'ArrowUp' ? 'naik' : 'turun',
      );
      gambarHasil();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      pilihIndeks(keadaan.sorot);
    }
  });

  function bukaCariCepatDengan() {
    bukaCariCepat(ambilDaftar?.() ?? []);
    if (keadaan) keadaan.alPilih = alPilih;
  }

  // Dikembalikan supaya tombol 🔍 di topbar bisa memakai jalur yang sama
  // persis dengan pintasan papan ketik — dua jalur terpisah berarti dua
  // tempat yang bisa berbeda perilakunya.
  return bukaCariCepatDengan;
}
