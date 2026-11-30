-- =========================================================
-- Berjaya Hub OMS — 0192
-- ADMIN OUTLET BASIS BISA MELIHAT PRESENSI STAFFNYA
-- walau orangnya absen di outlet lain
--
--   "iis BU cafe dengan scope admin outlet, tarik rekap NBM outlet Central
--    Kitchen, lalu ada kesalahan jumlah NBM nama Riyan dimana dia 2 hari tidak
--    absen di lokasi basis dia yaitu central kitchen, tetapi dia absen di
--    lokasi awal bermula serpong … tapi saat saya tarik dengan scope super
--    admin, jumlahnya sesuai"
--
-- =========================================================
-- SATU BARIS, DUA OUTLET — DAN YANG MENENTUKAN BUKAN YANG SAMA
-- =========================================================
--
-- Sejak 0011 tiap baris presensi memegang DUA outlet:
--
--   outlet_id      = tempat orangnya BENAR-BENAR absen hari itu
--   nbm_outlet_id  = outlet BASIS — yang membayar NBM-nya
--
-- Rekap NBM memakai yang KEDUA; itu memang maksudnya, dan seluruh layarnya
-- konsisten memakai `coalesce(nbm_outlet_id, outlet_id)`.
--
-- RLS-nya TIDAK. Sampai sebelum ini hanya ada dua pintu:
--
--   attendance_select_admin      -> is_admin_of_outlet(uid, outlet_id)   (FISIK)
--   attendance_select_admin_nbm  -> is_bu_admin(uid, nbm_business_unit_id)
--
-- Untuk admin OUTLET, keduanya meleset pada satu kasus yang sangat biasa:
-- staff basis Central Kitchen yang hari itu membantu di Serpong. Barisnya
-- fisik-Serpong (pintu pertama tertutup) dan ia bukan admin BU (pintu kedua
-- tertutup). Barisnya hilang.
--
-- ============ KENAPA INI TIDAK PERNAH TERLIHAT SEBAGAI GALAT ============
--
-- Penolakan RLS pada SELECT bukan error: ia mengembalikan BARIS LEBIH SEDIKIT.
-- Rekapnya tetap tampil, nama Riyan tetap ada, kolomnya tetap rapi — cuma
-- Rp88.000 alih-alih Rp132.000. Tidak ada tanda, tidak ada baris merah, tidak
-- ada yang bisa ditunjuk. Dan karena super admin melihat angka yang BENAR,
-- perbedaannya baru muncul kalau ada yang kebetulan membandingkan dua layar
-- yang sama dari dua akun yang berbeda.
--
-- Yang membuatnya mahal: NBM adalah UANG YANG DIBAYARKAN. Rekap yang kurang
-- dua hari dipakai menggaji orang, dan yang dirugikan tidak punya cara
-- melihat bahwa ia kurang.
--
-- ============ PERBAIKANNYA: SATU PINTU LAGI, SEMPIT ============
--
-- Admin outlet BASIS boleh membaca baris yang basisnya outlet itu — persis
-- definisi rekapnya sendiri. Tidak lebih luas: ia tetap tidak bisa membaca
-- presensi orang yang basisnya di outlet lain, walau orang itu kebetulan
-- absen di outletnya.
--
-- Yang TIDAK diubah: policy UPDATE. Mengoreksi jam presensi tetap milik admin
-- outlet tempat absennya (atau admin BU). Dan itu BOLEH berbeda dari hak baca:
-- jalur koreksi di `attendance.service.js` sudah memeriksa jumlah baris
-- terpengaruh dan melempar "Koreksi tidak tersimpan — kamu bukan admin outlet
-- presensi ini", jadi batas itu gagal dengan BERISIK, bukan diam-diam.

drop policy if exists attendance_select_admin_outlet_basis on attendance_records;
create policy attendance_select_admin_outlet_basis on attendance_records
  for select using (
    nbm_outlet_id is not null and is_admin_of_outlet(auth.uid(), nbm_outlet_id)
  );

comment on policy attendance_select_admin_outlet_basis on attendance_records is
  'Admin outlet BASIS melihat presensi staffnya walau absennya di outlet lain (0192). Tanpa ini rekap NBM-nya kurang, tanpa satu pun galat.';

-- ---------------------------------------------------------
-- SELFIE-NYA IKUT, KALAU TIDAK PERBAIKANNYA CUMA SETENGAH
--
-- Path selfie berawalan OUTLET FISIK (`{outlet_id}/{record}_{in|out}.jpg`),
-- dan policy bucket-nya memeriksa segmen pertama itu. Jadi tanpa bagian ini,
-- barisnya muncul — fotonya tidak.
--
-- Dan "tidak muncul" di layar presensi terbaca persis seperti "orangnya tidak
-- mengirim foto": satu-satunya kolom yang dipakai menilai kecurangan absen
-- berubah jadi tuduhan kosong terhadap orang yang sebenarnya sudah berfoto.
-- Pelajaran yang sama dengan 0179 (foto aset ikut berpindah): penunjuk yang
-- benar tanpa izin yang ikut dibuka tidak memperbaiki apa pun.
--
-- Ditulis ulang UTUH dari 0027 — policy tidak bisa ditambahi cabang.
-- ---------------------------------------------------------
drop policy if exists attendance_selfie_select on storage.objects;
create policy attendance_selfie_select on storage.objects
  for select using (
    bucket_id = 'attendance-selfies'
    and (
      -- (a) admin outlet FISIK — seperti sebelumnya
      is_admin_of_outlet(auth.uid(), (storage.foldername(name))[1]::uuid)
      -- (b) orangnya sendiri
      or exists (
        select 1 from attendance_records ar
        where ar.user_id = auth.uid()
          and (ar.clock_in_photo_path = storage.objects.name or ar.clock_out_photo_path = storage.objects.name)
      )
      -- (c) BARU (0192): admin outlet BASIS dari presensi yang memuat foto itu
      or exists (
        select 1 from attendance_records ar
        where (ar.clock_in_photo_path = storage.objects.name or ar.clock_out_photo_path = storage.objects.name)
          and ar.nbm_outlet_id is not null
          and is_admin_of_outlet(auth.uid(), ar.nbm_outlet_id)
      )
    )
  );

notify pgrst, 'reload schema';
