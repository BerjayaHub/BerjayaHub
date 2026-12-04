-- =========================================================
-- Berjaya Hub OMS — 0194
-- "HARGA BELUM DISETTING" yang menunjuk jalan keluarnya
--
--   "salmon en croute tanggal 3 terjual, tapi tanggal 4 baru disetting
--    harganya, tanggal 4 tidak bisa input salmon en croute untuk penjualan
--    tanggal 3 karena harga baru disetting di tanggal 4"
--
-- =========================================================
-- PENOLAKAN YANG BENAR, DI JALAN BUNTU
-- =========================================================
--
-- 0193 menolak mencatat penjualan tanggal 3 kalau harganya baru berlaku
-- tanggal 4, dan penolakan itu BENAR: mengarang harga untuk tanggal yang tidak
-- punya harga adalah cara omzet periode lama bergeser tanpa ada yang
-- memintanya.
--
-- Yang salah adalah kalimatnya. Ia berbunyi "Isi di Menu > Harga per Outlet" —
-- dan di sana harganya SUDAH ada. Yang perlu dilakukan bukan mengisi harga,
-- melainkan memundurkan TANGGAL MULAInya; sebelum perubahan ini, tombolnya
-- memang tidak ada. Jadi orangnya dikirim ke layar yang terlihat sudah benar,
-- lalu kembali tanpa jalan.
--
-- Sekarang pesannya menyebut tiga hal yang membuatnya bisa ditindaklanjuti:
-- sejak kapan harganya berlaku, berapa harganya, dan tombol mana yang memundur
-- kan tanggalnya. Kalau memang belum ada harga sama sekali, kalimatnya tetap
-- yang lama — karena di kasus itu "isi harganya" memang jawabannya.
--
-- Satu-satunya yang berubah dari 0193: blok penolakan harga. Sisanya sama.

do $$
begin
  if to_regclass('public.sales') is null
     or not exists (
       select 1 from information_schema.columns
        where table_name = 'sales' and column_name = 'susulan_alasan'
     ) then
    raise exception
      'Migration 0193 belum dijalankan. Jalankan 0193_penjualan_susulan.sql dulu, baru 0194 ini.';
  end if;
end $$;

create or replace function catat_penjualan_susulan(
  p_bu uuid,
  p_outlet uuid,
  p_date date,
  p_product uuid,
  p_qty numeric,
  p_alasan text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_alasan text := nullif(btrim(coalesce(p_alasan, '')), '');
  v_hari_ini date := (now() at time zone 'Asia/Jakarta')::date;
  v_role text;
  v_allow boolean;
  v_harga outlet_menu_prices;
  v_recipe recipes%rowtype;
  v_nama text;
  v_sale_id uuid;
  v_bahan int := 0;
  -- Baris harga TERAWAL yang pernah ada untuk menu ini di outlet ini. Dipakai
  -- HANYA untuk menyusun kalimat penolakan — bukan untuk dipakai sebagai
  -- harga pengganti.
  v_mulai date;
  v_harga_awal numeric;
  r record;
begin
  if v_uid is null then raise exception 'Harus login'; end if;

  if not is_bu_admin(v_uid, p_bu) then
    raise exception 'Hanya Admin BU yang bisa mencatat penjualan susulan.';
  end if;

  if p_qty is null or p_qty <= 0 then
    raise exception 'Jumlah terjual harus lebih dari nol.';
  end if;
  if p_date > v_hari_ini then
    raise exception 'Tanggal penjualan tidak boleh di masa depan.';
  end if;
  if p_date < v_hari_ini and v_alasan is null then
    raise exception 'Alasan wajib diisi untuk penjualan tanggal lampau — angka yang sudah dibaca orang akan berubah.';
  end if;

  select outlet_role, allow_sales into v_role, v_allow from outlets where id = p_outlet;
  if v_role is null then raise exception 'Outlet tidak valid'; end if;
  if not coalesce(v_allow, false) then
    raise exception 'Penjualan tidak diaktifkan untuk outlet ini';
  end if;
  if not exists (select 1 from outlets o where o.id = p_outlet and o.business_unit_id = p_bu) then
    raise exception 'Outlet itu bukan milik BU ini.';
  end if;
  if not exists (select 1 from products p where p.id = p_product and p.business_unit_id = p_bu) then
    raise exception 'Menu itu bukan milik BU ini.';
  end if;

  v_harga := harga_outlet_aktif(p_outlet, p_product, p_date);
  if v_harga.id is null then
    select name into v_nama from products where id = p_product;

    -- ============ DUA KEADAAN YANG BERBEDA, DUA KALIMAT ============
    select effective_from, selling_price into v_mulai, v_harga_awal
      from outlet_menu_prices
     where outlet_id = p_outlet and product_id = p_product
     order by effective_from
     limit 1;

    if v_mulai is not null and v_mulai > p_date then
      -- Harganya ADA, cuma mulainya kesiangan. Inilah kasus yang membuat
      -- orangnya mentok: disuruh "isi harga" ke layar yang harganya sudah
      -- terisi. Yang dibutuhkan adalah memundurkan tanggal mulainya.
      raise exception
        'Harga "%" di outlet ini baru berlaku sejak % (Rp%). Penjualan tanggal % belum tercakup. Kalau harga itu memang sudah dipakai sejak tanggal tersebut, buka Menu > Harga per Outlet, tekan "Perbaiki" pada menu ini, lalu mundurkan "Berlaku mulai" ke % atau lebih awal.',
        coalesce(v_nama, p_product::text), to_char(v_mulai, 'DD-MM-YYYY'),
        to_char(v_harga_awal, 'FM999G999G999'), to_char(p_date, 'DD-MM-YYYY'), to_char(p_date, 'DD-MM-YYYY');
    end if;

    -- Benar-benar belum pernah ada harga (atau rentangnya sudah ditutup):
    -- "isi harganya" memang jawabannya.
    raise exception 'Harga jual belum disetting untuk outlet ini pada tanggal itu: %. Isi di Menu > Harga per Outlet.',
      coalesce(v_nama, p_product::text);
  end if;

  select name into v_nama from products where id = p_product;

  insert into sales (
    business_unit_id, outlet_id, sale_date, product_id, qty,
    unit_price, revenue, created_by,
    submission_id,
    susulan_alasan, susulan_at, susulan_by
  ) values (
    p_bu, p_outlet, p_date, p_product, p_qty,
    v_harga.selling_price, v_harga.selling_price * p_qty, v_uid,
    null,
    v_alasan, now(), v_uid
  )
  returning id into v_sale_id;

  v_recipe := resep_penjualan(p_outlet, p_product);
  if v_recipe.id is not null and v_recipe.yield_qty > 0 then
    for r in select ingredient_product_id, qty from recipe_items where recipe_id = v_recipe.id loop
      insert into stock_movements (
        business_unit_id, outlet_id, product_id, movement_type, qty_delta, sale_id, notes, created_by
      ) values (
        p_bu, p_outlet, r.ingredient_product_id, 'usage',
        -(r.qty * p_qty / v_recipe.yield_qty), v_sale_id,
        format('Penjualan susulan %s %s porsi', coalesce(v_nama, '?'), p_qty), v_uid
      );
      v_bahan := v_bahan + 1;
    end loop;
  end if;

  return jsonb_build_object(
    'id', v_sale_id,
    'menu', coalesce(v_nama, '?'),
    'qty', p_qty,
    'omzet', v_harga.selling_price * p_qty,
    'stok_disesuaikan', v_bahan > 0,
    'bahan', v_bahan,
    'lampau', p_date < v_hari_ini
  );
end;
$$;

revoke all on function catat_penjualan_susulan(uuid, uuid, date, uuid, numeric, text) from public;
grant execute on function catat_penjualan_susulan(uuid, uuid, date, uuid, numeric, text) to authenticated;

notify pgrst, 'reload schema';
