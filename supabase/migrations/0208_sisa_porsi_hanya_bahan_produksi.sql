-- =========================================================
-- Berjaya Hub OMS — 0208
-- SISA PORSI DIHITUNG DARI BAHAN YANG HARUS DIPRODUKSI SAJA
--
--   "stock ini menampilkan jumlah bahan utama, yaitu bahan yang harus
--    diproduksi dulu oleh CK, karena bahan tambahan yang lain bisa mendadak
--    dibeli bila ada order"
--
-- =========================================================
-- "PALING TIPIS" TERNYATA JAWABAN YANG SALAH
-- =========================================================
--
-- 0206 menghitung sisa porsi sebagai MIN atas SELURUH bahan resepnya, dengan
-- alasan yang terdengar benar: menu dibatasi oleh bahan yang paling sedikit.
--
-- Di layar kasir hasilnya begini:
--
--   BEEF TERIYAKI OMELET   sisa 10      <- benar, kebetulan
--   Ayam Kecombrang        sisa -104
--   Cumi Chan Chan         sisa -104
--   Crispy Honey Chicken   sisa -23
--
-- Angka -104 itu bukan kesalahan hitung. Ia memang stok beras/telur/garam di
-- CK yang tercatat minus — dan beras memang tidak pernah jadi alasan sebuah
-- menu tidak bisa dijual. Kalau ada order, beras dibeli sore itu juga.
--
-- Yang benar-benar membatasi hanya BAHAN SETENGAH JADI: "BAHAN BEEF TERIYAKI",
-- "BAHAN AYAM KECOMBRANG" — barang yang harus DIPRODUKSI CK lebih dulu, dan
-- tidak bisa diadakan mendadak.
--
-- =========================================================
-- YANG DIPAKAI: product_type = 'semi'
-- =========================================================
--
-- Pembedanya sudah ada di master dan tidak perlu kolom baru: `products.
-- product_type = 'semi'` adalah barang setengah jadi — yang punya resep mode
-- 'production', yang dibuat lewat Produksi, bukan dibeli dari supplier.
--
-- Resep yang TIDAK punya satu pun bahan semi mengembalikan null, bukan angka.
-- Menu seperti itu memang tidak dibatasi produksi CK — semua bahannya bisa
-- dibeli — jadi "sisa sekian porsi" akan jadi angka yang tidak berarti apa
-- pun. Null berarti "tidak dibatasi produksi", dan layar kasir menampilkannya
-- sebagai "stok —".
--
-- BATAS YANG DIAKUI, DAN DISENGAJA:
-- angka ini TIDAK menjamin menunya bisa dibuat. Kalau garam benar-benar habis,
-- menunya tetap tidak bisa dibuat walaupun BAHAN-nya ada 50. Tapi kehabisan
-- garam adalah hal yang diketahui dapur dalam hitungan menit, sementara
-- kehabisan BAHAN yang harus diproduksi setengah hari sebelumnya adalah hal
-- yang justru tidak terlihat dari dapur. Yang ditampilkan di kasir adalah yang
-- kedua.

create or replace function menu_pos(
  p_outlet uuid,
  p_kanal text default null,
  p_tanggal date default null
)
returns table (
  product_id uuid,
  nama text,
  harga numeric,
  punya_resep boolean,
  sisa_porsi numeric
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_bu uuid;
  v_kanal uuid;
  v_tgl date := coalesce(p_tanggal, (now() at time zone 'Asia/Jakarta')::date);
begin
  if v_uid is null then raise exception 'Harus login'; end if;

  select business_unit_id into v_bu from outlets where id = p_outlet;
  if v_bu is null then raise exception 'Outlet tidak valid'; end if;
  if not has_bu_scope(v_uid, v_bu) then raise exception 'Tidak berhak'; end if;

  if p_kanal is not null then
    select id into v_kanal from sales_channels
     where business_unit_id = v_bu and kode = lower(btrim(p_kanal));
  end if;

  return query
    with saldo as (
      select m.product_id, sum(m.qty_delta) as qty
        from stock_movements m
       where m.outlet_id = p_outlet
       group by m.product_id
    )
    select p.id,
           p.name,
           h.selling_price,
           r.id is not null,
           case
             when r.id is null or coalesce(r.yield_qty, 0) <= 0 then null
             else (
               select min(floor(coalesce(s.qty, 0) * r.yield_qty / ri.qty))
                 from recipe_items ri
                 join products b on b.id = ri.ingredient_product_id
                 left join saldo s on s.product_id = ri.ingredient_product_id
                where ri.recipe_id = r.id
                  and ri.qty > 0
                  -- HANYA bahan setengah jadi. Beras, telur, dan garam tidak
                  -- pernah jadi alasan sebuah menu tidak bisa dijual — kalau
                  -- ada order, semuanya bisa dibeli sore itu juga.
                  and b.product_type = 'semi'
             )
           end
      from products p
      cross join lateral harga_outlet_aktif(p_outlet, p.id, v_tgl, v_kanal) h
      left join lateral (select * from resep_penjualan(p_outlet, p.id)) r on true
     where p.business_unit_id = v_bu
       and p.tampil_pos
       and h.id is not null
     order by p.name;
end;
$$;

revoke all on function menu_pos(uuid, text, date) from public;
grant execute on function menu_pos(uuid, text, date) to authenticated;

comment on function menu_pos(uuid, text, date) is
  'Daftar menu untuk satu layar POS. sisa_porsi = porsi yang masih bisa dibuat menurut BAHAN SETENGAH JADI saja (product_type = semi) — bahan yang harus diproduksi CK lebih dulu (0208). null = resepnya belum ada, atau menunya tidak memakai bahan produksi sama sekali.';

notify pgrst, 'reload schema';
