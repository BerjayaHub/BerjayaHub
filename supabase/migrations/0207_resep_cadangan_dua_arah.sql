-- =========================================================
-- Berjaya Hub OMS — 0207
-- RESEP CADANGAN BERLAKU DUA ARAH
--
--   "stock di bobichan belum tampil"
--
-- =========================================================
-- BUKAN SOAL TAMPILAN — STOKNYA MEMANG TIDAK PERNAH TERPOTONG
-- =========================================================
--
-- Angka "stok —" di layar kasir adalah gejala, bukan penyakitnya. Yang
-- sebenarnya terjadi: `resep_penjualan()` tidak menemukan resep apa pun untuk
-- menu Bobichan di Central Kitchen Tangerang — jadi `record_sales` juga tidak
-- pernah menuliskan satu pun `stock_movements` untuk penjualan Bobichan,
-- sejak integrasi itu dipasang.
--
-- Kegagalannya tidak pernah berupa galat. `record_sales` memang melaporkannya
-- balik lewat `tanpa_resep`, dan POS menampilkannya sebagai toast kuning enam
-- detik di layar yang dipegang sambil melayani pembeli. Enam detik pada layar
-- yang sedang dipakai bekerja sama saja dengan tidak ada.
--
-- =========================================================
-- SEBABNYA: CADANGAN RESEP CUMA SATU ARAH
-- =========================================================
--
-- `resep_penjualan` memilih mode resep dari peran outletnya:
--
--   outlet_role = 'served_by_ck'  -> cari resep mode 'served_by_ck'
--   selain itu                    -> cari resep mode 'standalone'
--
-- dan cadangannya hanya berlaku SATU ARAH: served_by_ck yang tidak ketemu
-- jatuh ke standalone, tapi tidak sebaliknya.
--
-- Central Kitchen Tangerang ber-`outlet_role = 'central_kitchen'`, jadi ia
-- mencari resep 'standalone'. Menu Bobichan hanya punya resep 'Dilayani CK'.
-- Tidak ketemu, tidak ada cadangan, selesai — tanpa satu pun tanda.
--
-- =========================================================
-- CADANGANNYA DIBUAT SIMETRIS
-- =========================================================
--
-- Arah yang sudah ada tidak diubah sedikit pun. Yang ditambahkan arah
-- sebaliknya: outlet yang mencari 'standalone' dan tidak menemukannya boleh
-- memakai resep 'served_by_ck'.
--
-- Alasannya sederhana: di antara "memotong stok menurut satu-satunya resep
-- yang ada" dan "tidak memotong apa pun", yang kedua tidak pernah lebih benar.
-- Ia hanya lebih sunyi — dan kesunyian itulah yang membuat selisihnya baru
-- ketahuan saat opname, berbulan-bulan kemudian.
--
-- YANG BERUBAH DI LUAR BOBICHAN, DAN DISEBUT TERUS TERANG:
-- outlet standalone mana pun yang menunya hanya punya resep 'served_by_ck'
-- akan MULAI memotong stok. Hari ini outlet-outlet itu tidak memotong apa pun,
-- jadi arahnya satu: dari tidak mencatat menjadi mencatat. Tidak ada
-- pergerakan stok lama yang berubah, dan tidak ada yang terhapus.
--
-- Mode 'production' TIDAK ikut jadi cadangan. Ia resep PEMBUATAN barang
-- setengah jadi, bukan resep penjualan — memakainya di sini akan memotong
-- bahan mentah untuk menu yang sebetulnya menjual barang jadi, dua kali.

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

  v_mode := case when v_role = 'served_by_ck' then 'served_by_ck' else 'standalone' end;
  -- Pasangannya, bukan daftar: hanya ada dua mode penjualan, dan menuliskannya
  -- sebagai pasangan membuat penambahan mode ketiga kelak GAGAL di sini
  -- dengan jelas, bukan diam-diam memilih yang salah.
  v_cadangan := case when v_mode = 'served_by_ck' then 'standalone' else 'served_by_ck' end;

  select * into v_recipe from recipes where product_id = p_product and mode = v_mode;
  if v_recipe.id is null then
    select * into v_recipe from recipes where product_id = p_product and mode = v_cadangan;
  end if;

  return v_recipe;
end $$;

comment on function resep_penjualan(uuid, uuid) is
  'Resep yang dipakai saat MENJUAL satu menu di satu outlet. Mode dipilih dari outlet_role; kalau mode itu tidak punya resep, dipakai mode penjualan satunya (0207). Mode production tidak pernah dipakai di sini.';

notify pgrst, 'reload schema';
