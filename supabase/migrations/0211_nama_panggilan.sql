-- =========================================================
-- Berjaya Hub OMS — 0211
-- Nama panggilan: nama pendek yang dipakai Staff App untuk menyapa.
--
-- ============ KENAPA KOLOM BARU, BUKAN MENGUBAH full_name ============
--
-- `full_name` dipakai di tempat yang menuntut nama LENGKAP dan resmi: rekap
-- presensi, laporan NBM, pesan cuti ke atasan, dan slip yang dicetak. Memotong
-- isinya supaya sapaan terdengar akrab berarti merusak semua itu sekaligus,
-- dan kerusakannya baru terlihat berbulan-bulan kemudian di dokumen yang
-- jarang dibuka.
--
-- Jadi nama panggilan ditambahkan di sebelahnya, dan BOLEH KOSONG.
--
-- ============ KOSONG BUKAN KEADAAN KHUSUS ============
--
-- Yang kosong jatuh ke kata pertama `full_name` — persis perilaku hari ini.
-- Artinya migrasi ini tidak mengubah apa pun bagi staff yang sudah ada: tidak
-- ada yang perlu diisi ulang, dan tidak ada sapaan yang mendadak kosong.
-- Aturannya ada di `js/core/nama-tampil.js` supaya satu definisi dipakai semua
-- layar.
-- =========================================================

alter table user_profiles add column if not exists nickname text;

comment on column user_profiles.nickname is
  'Nama panggilan untuk sapaan di Staff App. Boleh null — yang kosong memakai kata pertama full_name (lihat js/core/nama-tampil.js).';

notify pgrst, 'reload schema';
