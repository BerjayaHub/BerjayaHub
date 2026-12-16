-- =========================================================
-- Berjaya Hub OMS — 0209
-- OUTLET CENTRAL KITCHEN MENGUTAMAKAN RESEP "DILAYANI CK"
--
--   "resep semua menu masih resep dilayani CK, secara aktualnya juga begitu.
--    kita membuat mode standalone untuk berjaga-jaga bila ada perubahan mode
--    dari owner, tapi resep standalone pasti akan berbeda dengan dilayani CK"
--
-- =========================================================
-- BOM WAKTU YANG DIPASANG DENGAN NIAT BAIK
-- =========================================================
--
-- Sesudah 0207, penjualan Bobichan di Central Kitchen Tangerang memang
-- memotong stok. Tapi ia bekerja lewat CADANGAN, bukan lewat pilihan:
--
--   outlet_role = 'central_kitchen'  ->  cari resep 'standalone'  (tidak ada)
--                                    ->  cadangan: 'served_by_ck' (ketemu)
--
-- Jadi yang menyelamatkannya adalah KEKOSONGAN resep standalone. Dan kekosongan
-- itu memang direncanakan untuk diisi — sebagai persiapan kalau owner suatu
-- saat mengubah modenya.
--
-- Pada hari resep standalone diisi untuk satu menu Bobichan, menu itu berpindah
-- resep tanpa ada yang menyentuh POS: takaran yang dipotong berganti dari
-- "Dilayani CK" (BAHAN setengah jadi yang memang ada di rak CK) ke takaran
-- standalone (bahan mentah dari nol). Tidak ada galat, tidak ada pesan, dan
-- yang mengisi resepnya tidak punya alasan menghubungkan dua hal itu.
--
-- Selisihnya baru muncul di opname, berminggu-minggu kemudian, sebagai dua
-- kesalahan sekaligus: BAHAN yang tidak pernah berkurang, dan bahan mentah
-- yang berkurang padahal tidak dipakai.
--
-- =========================================================
-- YANG DIPERBAIKI: PILIHAN, BUKAN CADANGAN
-- =========================================================
--
-- Central kitchen yang menjual langsung sedang menjual DARI PRODUKSINYA
-- SENDIRI — persis keadaan yang digambarkan resep "Dilayani CK". Ia bukan
-- dapur yang memasak dari nol; BAHAN setengah jadinya memang sudah ada di
-- raknya, dibuat lewat resep mode 'production'.
--
-- Jadi peran `central_kitchen` dipindahkan ke sisi yang sama dengan
-- `served_by_ck`:
--
--   standalone                     -> resep 'standalone'
--   served_by_ck, central_kitchen  -> resep 'served_by_ck'
--
-- Cadangan dua arah dari 0207 tetap ada, dan sejak sekarang ia kembali jadi
-- jaring pengaman — bukan jalan utama yang kebetulan terpakai.
--
-- Peran yang tidak dikenal (atau outlet yang tidak ditemukan) tetap jatuh ke
-- 'standalone', sama seperti sebelum migration ini.
--
-- =========================================================
-- YANG BERUBAH DI LUAR BOBICHAN
-- =========================================================
--
-- Hanya outlet ber-peran `central_kitchen` yang MENJUAL. Outlet standalone dan
-- served_by_ck tidak tersentuh sama sekali.
--
-- Untuk CK yang menunya hanya punya resep 'served_by_ck' (keadaan hari ini),
-- hasilnya identik dengan sesudah 0207 — yang berubah cuma jalannya: dari
-- cadangan menjadi pilihan. Bedanya baru terasa kalau resep standalone-nya
-- ada, dan di situlah justru letak perbaikannya.

create or replace function resep_penjualan(p_outlet uuid, p_product uuid)
returns recipes
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text;
  v_mode text;
  v_cadangan text;
  v_recipe recipes%rowtype;
begin
  select outlet_role into v_role from outlets where id = p_outlet;

  -- Peran yang DISEBUT satu per satu, bukan "selain standalone".
  --
  -- Menulisnya sebagai pengecualian membuat peran keempat yang ditambahkan
  -- kelak ikut terseret ke 'served_by_ck' tanpa ada yang memutuskannya.
  -- Disebutkan begini, peran baru jatuh ke 'standalone' — bawaan yang sama
  -- seperti sejak 0025, dan satu-satunya bawaan yang pernah dipikirkan.
  v_mode := case
              when v_role in ('served_by_ck', 'central_kitchen') then 'served_by_ck'
              else 'standalone'
            end;
  v_cadangan := case when v_mode = 'served_by_ck' then 'standalone' else 'served_by_ck' end;

  select * into v_recipe from recipes where product_id = p_product and mode = v_mode;
  if v_recipe.id is null then
    select * into v_recipe from recipes where product_id = p_product and mode = v_cadangan;
  end if;

  return v_recipe;
end $$;

comment on function resep_penjualan(uuid, uuid) is
  'Resep yang dipakai saat MENJUAL satu menu di satu outlet. served_by_ck & central_kitchen memakai resep "Dilayani CK"; selain itu "Standalone" (0209). Kalau mode pilihannya kosong, dipakai mode satunya sebagai cadangan (0207). Mode production tidak pernah dipakai di sini.';

notify pgrst, 'reload schema';
