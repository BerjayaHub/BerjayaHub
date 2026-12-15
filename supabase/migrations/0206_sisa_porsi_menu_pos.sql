-- =========================================================
-- Berjaya Hub OMS — 0206
-- SISA PORSI DI TOMBOL MENUNYA SENDIRI
--
--   "tampilan tombolnya hanya AYAM KECOMBRANG - jumlah stock - jumlah order,
--    jadi satu tombol ... tapi semua menu yang dijual tetap tampil,
--    bagaimanapun kosong atau stocknya minus"
--
-- =========================================================
-- DAFTAR STOK TERPISAH MENJAWAB PERTANYAAN YANG SALAH
-- =========================================================
--
-- Percobaan sebelumnya (0205) memindahkan daftar bahan ke dalam kartu Pilih
-- Menu sebagai lipatan. Itu memperpendek jaraknya, tapi tidak mengubah
-- pekerjaannya: kasir tetap harus menerjemahkan sendiri "BAHAN AYAM
-- KECOMBRANG = 3" menjadi "Ayam Kecombrang masih bisa dijual 3 porsi".
--
-- Terjemahan itu mudah selama satu menu memakai satu bahan — dan berhenti
-- mudah pada menu pertama yang memakai dua. Yang dilakukan di sini adalah
-- memindahkan hitungannya ke tempat yang memang tahu resepnya.
--
-- =========================================================
-- SISA PORSI = YANG PALING SEDIKIT MENCUKUPI
-- =========================================================
--
--   sisa = MIN atas seluruh bahan ( stok_bahan × yield ÷ takaran_bahan )
--
-- Bukan stok "bahan utama". Menu dengan dua bahan dibatasi oleh yang paling
-- tipis, dan menyebut salah satunya "utama" berarti memilih angka yang bisa
-- saja bukan yang membatasi — persis pada hari bahan satunya habis.
--
-- Untuk resep satu bahan (seluruh menu Bobichan hari ini), rumus ini
-- menghasilkan angka yang sama persis dengan stok bahannya. Jadi tidak ada
-- yang berubah sekarang, dan tidak ada yang perlu diubah nanti.
--
-- =========================================================
-- TIDAK ADA MENU YANG DISEMBUNYIKAN
-- =========================================================
--
-- Sisa 0 atau minus TIDAK menghilangkan menunya, dan tidak menguncinya.
-- Stok di sistem adalah catatan, bukan kenyataan — selisih opname, bahan yang
-- baru datang tapi belum diinput, dan resep yang belum diperbarui semuanya
-- membuat angka ini bisa lebih kecil daripada isi kulkas. Mengunci penjualan
-- berdasarkan angka itu berarti menolak pembeli yang sedang berdiri di depan
-- kasir karena sebuah baris data yang belum sempat dibetulkan.
--
-- Angkanya diberikan supaya kasir bisa memutuskan. Keputusannya tetap miliknya.
--
-- Resep yang BELUM ADA mengembalikan null — bukan 0. Nol berarti "habis", dan
-- itu kebohongan tentang menu yang stoknya tidak pernah dihitung sama sekali.

drop function if exists menu_pos(uuid, text, date);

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
      -- Satu kali jalan atas seluruh pergerakan outlet ini, bukan satu query
      -- per bahan: layar kasir memanggil ini tiap kali jenis order diganti.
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
                 left join saldo s on s.product_id = ri.ingredient_product_id
                where ri.recipe_id = r.id
                  and ri.qty > 0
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
  'Daftar menu untuk satu layar POS beserta SISA PORSI yang masih bisa dibuat dari stok bahannya (0206). null = resepnya belum ada, jadi stoknya tidak terhitung — bukan berarti habis. Menu bersisa 0 atau minus tetap dikembalikan.';

notify pgrst, 'reload schema';
