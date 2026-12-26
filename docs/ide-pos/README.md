# Ide: lepas dari ESB & Turboly, POS dibangun sendiri di atas Berjaya Hub

Status: **ide, belum diputuskan.** Tidak ada kode produksi di folder ini, dan
tidak ada yang menyentuh database. Semua berkas di sini hanya untuk dinilai.

Arah yang disepakati sejauh ini: **ERP ESB tidak dipakai lagi**; Berjaya Hub
yang jadi backend, dengan halaman POS sendiri untuk kafe dan bengkel. Itu
berarti perubahan besar di Berjaya Hub, bukan sekadar menambah satu layar.

## Berkas

| Berkas | Isi |
|---|---|
| `sampel-pos-bengkel.html` | Sampel kasir bengkel, meniru alur & gaya Turboly. |
| `sampel-pos-kafe.html` | Sampel kasir kafe, meniru tata letak ESB POS (denah meja + layar order). |

Keduanya berdiri sendiri, seluruh angkanya ditulis tangan.

## Yang sudah dilihat langsung

**Turboly** (live.turboly.com, 24 Des 2026) — alur bengkel adalah rantai
dokumen, bukan POS ritel:

    Service Reservation -> Service Order -> Service Work Order
      -> Service Invoice -> Payment   (+ Refund / Return / Claim)

Penomoran `SRO/<kode toko>/<YYMM><urut>`, invoice `SRI/...`. Kode toko:
OTXCB (Cibubur), OTXM (Malang), OTXMJ (Mojokerto). Ringkasan Payments memisah
Package Services / Spareparts / Services / Discount / Total Spending /
Special Discount, lalu Subtotal / Rounding / Total. Baris item: No, Item,
Description, Quantity, Price Ex Tax, Discount, Subtotal, Tax, Other Tax, Total.

**ESB POS** (dari dua tangkapan layar) — aplikasi yang TERPASANG di komputer
kasir, bukan halaman web. Denah meja berwarna menurut status (Available /
Reserved / Occupied / Bill) dengan tab area, lalu layar order: grid menu
berkategori di kiri, panel bill di kanan, bilah aksi di bawah berisi
**Merge Table, Move Table, Link Table, Cancel Table, Checker, Print Bill,
Split Bill, Save Order, Payment**.

> Tangkapan layar per halaman menyusul dari pemiliknya saat ada akses ke
> komputer kasir. Sampel kafe akan disesuaikan setelah itu.

## Jarak sebenarnya ada di BELAKANG, bukan di layar

Yang paling menentukan bukan tampilan, melainkan dua konsep yang **belum ada
sama sekali** di Berjaya Hub:

1. **Bill terbuka.** ESB menambahkan order berkali-kali ke satu meja selama
   tamu duduk, menyimpannya tanpa dibayar, lalu menutupnya saat bayar.
   Berjaya Hub mencatat penjualan sebagai transaksi yang SUDAH selesai.
2. **Meja.** Tidak ada entitas meja, area, status meja, maupun pemindahan /
   penggabungan / pemecahan bill.

Untuk bengkel, jaraknya lebih kecil: Turboly menempelkan invoice pada
KENDARAAN dan Service Order; Berjaya Hub mencatat penjualan bengkel per baris
tanpa keduanya.

## Yang perlu ditambahkan di Berjaya Hub (daftar awal)

Sudah ada dan bisa dipakai apa adanya: produk & resep, potong stok per outlet,
HPP, COGS, opname, kanal penjualan + komisi, harga berjangka waktu, kas,
presensi, shift.

Belum ada:

- **Metode pembayaran** (cash / transfer / EDC / QRIS / voucher), beserta
  rekap per metode dan pencocokan ke setoran kas.
- **Meja & area**, status meja, denah.
- **Bill terbuka** + itemnya, serta aturan siapa boleh mengubah bill siapa.
- **Merge / move / split bill**, dengan jejak siapa melakukannya.
- **Promo & diskon** (per item, per bill, per periode) — ESB punya, Berjaya
  Hub belum.
- **Pajak**: PPN & service charge sebagai baris tersendiri, bukan dilebur.
- **Shift kasir & laci uang**: buka/tutup shift, setoran, selisih.
- **Void / retur** sesudah bayar, dengan alasan wajib dan jejak.
- **Cetak struk** (belum ada kode printer sama sekali di repo).
- **Offline**: `sw.js` sekarang tidak menyimpan berkas apa pun, jadi POS tidak
  akan terbuka saat internet mati. Butuh cache app shell, antrean order lokal,
  dan nomor struk unik tanpa bertanya ke server.
- **QR order per meja**: token acak per meja, halaman menu untuk tamu,
  pembatasan laju, dan routing cetak dapur/bar per produk atau kategori.
- **Jembatan cetak** di komputer kasir untuk printer jaringan (dapur/bar).

## QR order dari meja (ESB Order)

Cara kerjanya di ESB, menurut pemiliknya:

- tiap meja punya barcode tercetak;
- tamu memindai, masuk ke halaman menu, memesan sendiri;
- order **langsung masuk ke POS kasir tanpa ketukan terima**, dan **otomatis
  tercetak** ke printer dapur, bar, atau keduanya sesuai setelan di ERP;
- meja yang sudah memesan **masih bisa memesan lagi** selama belum dibayar.

Tidak ada yang menghalangi ini di Berjaya Hub. Polanya sudah dipakai dua kali:
website reservasi menulis lewat Edge Function tanpa login, dan POS Bobichan
membaca menu lewat `pos-bobichan`.

Satu hal bahkan lebih baik daripada ESB: `menu_pos()` sudah tahu **sisa
porsi**, jadi menu yang bahannya habis bisa otomatis redup di layar tamu.

### Tanpa ketukan terima — dan kenapa itu memang wajar

Catatan sebelumnya menyarankan order tamu masuk sebagai "permintaan" yang
harus diterima kasir. Itu **saran, bukan batasan teknis**, dan untuk kasus ini
sarannya kurang tepat: QR-nya menempel di meja, jadi yang memesan hampir pasti
tamu yang sedang duduk di sana — berbeda dengan tautan yang beredar bebas. Dan
cetakan dapur itu sendiri sudah jadi langkah "ada manusia yang melihat".

Yang tetap perlu ada, menggantikan ketukan terima:

- **token acak per meja**, bukan nomor meja yang bisa ditebak dari URL, dan
  bisa diputar ulang kalau stikernya difoto orang;
- token hanya berlaku **selama meja itu terbuka**;
- **pembatasan laju**, supaya satu HP tidak bisa mengirim lima puluh order
  dalam semenit;
- **jalur void berjejak** untuk order yang salah masuk.

### Urutan simpan & cetak — dirancang sejak awal, bukan ditambal

Order **disimpan dulu, baru dicetak**. Kalau terbalik, printer yang macet
menghasilkan masakan yang dimasak tanpa catatan penjualannya — dan itu baru
ketahuan saat opname. Perlu juga daftar **"belum tercetak"** yang terlihat di
POS plus tombol cetak ulang: printer dapur kehabisan kertas di jam tersibuk
adalah kejadian normal, bukan kasus pinggiran.

### Realtime

Berjaya Hub belum pernah memakai realtime. Untuk ~100 transaksi/hari, layar
POS cukup menanyakan server tiap beberapa detik — sederhana, dan tidak
menambah ketergantungan baru.

### Ketergantungan

Butuh **bill terbuka per meja** (lihat bagian "Jarak sebenarnya ada di
BELAKANG"). Jadi meja, bill terbuka, dan QR ordering sebenarnya **satu paket**,
bukan tiga fitur terpisah. Routing dapur/bar menyusul sebagai setelan per
produk atau per kategori, dan itu bagian paling ringan.

Versi yang bisa jalan lebih dulu, kalau ingin dicoba sebelum POS kafe siap:
**QR yang hanya menampilkan menu & harga**, tanpa order. Bisa dibuat dari
`menu_pos()` yang sudah ada, tanpa tabel baru sama sekali.

## KOREKSI: printer dapur TIDAK bisa dari browser saja

Catatan sebelumnya menyebut POS bisa jalan "tanpa aplikasi tambahan di luar
browser". **Untuk bengkel dengan satu printer USB itu benar. Untuk kafe dengan
printer dapur dan bar, itu salah.**

Printer dapur hampir selalu printer **jaringan** — dikirimi ESC/POS lewat TCP
port 9100. Browser tidak bisa membuka koneksi TCP mentah, dan tidak ada jalan
memutarnya. Web Serial hanya untuk USB/serial: cukup untuk struk kasir, tidak
untuk printer di dapur.

Jadi kafe butuh **satu program kecil di komputer kasir** yang menerima perintah
cetak dari halaman POS lalu meneruskannya ke printer dapur/bar. Itu cara hampir
semua POS berbasis web bekerja. Programnya sederhana, tapi nyata: harus
dipasang, harus berjalan saat komputer menyala, dan kalau ia mati, order
tersimpan tapi dapur tidak tahu — sehingga daftar "belum tercetak" di atas jadi
wajib, bukan pilihan.

Ini perlu masuk pertimbangan **perangkat keras** sebelum ada yang dibeli.

## Keputusan yang MASIH TERBUKA

1. **Pajak / PB1.** Apakah Bapenda setempat mewajibkan alat perekam transaksi
   (tapping box)? Ini satu-satunya hal yang bisa membatalkan rencana. Tanyakan
   ke konsultan pajak lebih dulu.
2. **Cetak.** Komputer Windows: Web Serial + ESC/POS (rekomendasi), atau
   Chrome `--kiosk-printing`. Laci uang ikut lewat port RJ11 printer.
3. **Sampai mana offline harus jalan** di kafe vs bengkel.

## Perangkat & skala (dari pemiliknya)

- Kafe: komputer layar sentuh. Bengkel: komputer biasa.
- Perkiraan ~100 transaksi/hari. Itu kecil: tidak ada kekhawatiran beban,
  dan pencatatan manual satu hari masih mungkin kalau terjadi masalah.

## Urutan yang disarankan

Bengkel dulu — transaksi sedikit, tidak antre, modul penjualannya sudah ada,
dan ia menguji jalur printer serta nomor struk di tempat yang tidak ramai.
Jalankan berdampingan dengan Turboly 1–2 bulan dengan cek silang harian
(polanya sudah ada di tab "Cek silang harian vs Turboly"). Kafe menyusul
setelah jalur itu terbukti.

## Risiko yang perlu diterima sejak awal

Kalau Berjaya Hub bermasalah hari ini, pekerjaan administrasi tertunda. Kalau
POS bermasalah, **toko berhenti menerima uang** — dan tidak ada vendor yang
bisa ditelepon. Itu kelas risiko yang berbeda dari seluruh modul yang sudah
ada, dan harus jadi bagian dari keputusannya, bukan catatan kaki.
