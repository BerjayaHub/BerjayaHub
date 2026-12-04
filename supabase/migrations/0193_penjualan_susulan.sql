-- =========================================================
-- Berjaya Hub OMS — 0193
-- MENAMBAH PENJUALAN YANG TERLEWAT (susulan), dari Admin Portal
--
--   "admin portal butuh untuk koreksi atau mengubah, menambahkan mengurangi
--    menu yang terjual di hari tertentu apabila staff salah input, ini belum
--    bisa"
--
-- =========================================================
-- YANG SUDAH ADA, DAN YANG BELUM
-- =========================================================
--
--   mengubah jumlah  -> `ubah_penjualan` (0101/0112)  ✓ sudah ada
--   mengurangi       -> sama: ubah jumlahnya jadi lebih kecil ✓
--   menghapus        -> `hapus_penjualan` (0101/0112) ✓
--   MENAMBAH         -> tidak ada sama sekali
--
-- Menu yang LUPA diinput staff tidak punya jalan masuk dari Admin Portal.
-- `record_sales` ada, tapi ia jalur Staff App: butuh `p_ref` (penanda
-- kiriman), menulis baris `sales_submissions` seolah ada staff yang mengirim,
-- dan tidak merekam SEBAB kenapa penjualan tanggal lampau tiba-tiba muncul.
--
-- ============ KENAPA SEBABNYA WAJIB UNTUK TANGGAL LAMPAU ============
--
-- Menambahkan penjualan ke tanggal yang sudah lewat MENGUBAH ANGKA YANG SUDAH
-- DIBACA ORANG: omzet harian yang sudah dilaporkan, stok bahan yang sudah
-- diopname, dan di BU bengkel ikut menggeser cek silang harian. Tanpa jejak
-- alasannya, "kok omzet Selasa sekarang beda dari yang saya catat Selasa" tidak
-- punya jawaban di mana pun — persis bentuk kegagalan yang sudah dijaga 0112
-- untuk KOREKSI, dan dibiarkan terbuka untuk PENAMBAHAN.
--
-- Jadi barisnya menandai dirinya sendiri: `susulan_alasan` yang terisi berarti
-- "baris ini dimasukkan admin belakangan, dan inilah sebabnya".

alter table sales add column if not exists susulan_alasan text;
alter table sales add column if not exists susulan_at timestamptz;
alter table sales add column if not exists susulan_by uuid references user_profiles(id) on delete set null;

comment on column sales.susulan_alasan is
  'Terisi = baris ini DITAMBAHKAN admin belakangan lewat catat_penjualan_susulan (0193), bukan dikirim staff. Isinya alasan yang diketik admin.';

create index if not exists idx_sales_susulan on sales(business_unit_id, sale_date) where susulan_alasan is not null;

-- ---------------------------------------------------------
-- RPC: catat satu penjualan susulan
--
-- SATU baris per panggilan, bukan sekeranjang seperti `record_sales`. Yang
-- dikerjakan di sini adalah menambal satu menu yang terlewat, dan keranjang
-- berarti satu kesalahan ketik di baris ketiga menggagalkan dua baris yang
-- sudah benar — atau lebih buruk, menyimpan sebagiannya.
-- ---------------------------------------------------------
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
  r record;
begin
  if v_uid is null then raise exception 'Harus login'; end if;

  -- ============ WEWENANGNYA SAMA DENGAN KOREKSI LAMPAU ============
  --
  -- `boleh_ubah_penjualan` (0101) mengizinkan admin BU untuk tanggal kapan
  -- pun. Penambahan punya daya yang sama persis dengan koreksi — ia menggeser
  -- omzet dan stok hari yang sudah lewat — jadi batasnya dibuat sama. Pintu
  -- yang lebih longgar daripada koreksi tidak masuk akal: orang yang tidak
  -- boleh mengubah 10 jadi 12 tidak boleh pula menambah baris berisi 2.
  if not is_bu_admin(v_uid, p_bu) then
    raise exception 'Hanya Admin BU yang bisa mencatat penjualan susulan.';
  end if;

  if p_qty is null or p_qty <= 0 then
    raise exception 'Jumlah terjual harus lebih dari nol.';
  end if;
  -- Tanggal MAJU ditolak: penjualan yang belum terjadi tidak pernah berarti
  -- apa pun, dan ia membuat rekap bulan berjalan memuat omzet yang belum ada.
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

  -- HARGA DARI TANGGAL KEJADIANNYA, bukan harga hari ini.
  --
  -- `harga_outlet_aktif(outlet, produk, tanggal)` memberi harga yang BERLAKU
  -- saat itu. Memakai harga sekarang akan membuat penjualan bulan lalu masuk
  -- dengan harga baru — omzet periode yang sudah ditutup bergeser sendiri,
  -- dan selisihnya tidak bisa dijelaskan oleh satu pun baris di layar.
  v_harga := harga_outlet_aktif(p_outlet, p_product, p_date);
  if v_harga.id is null then
    select name into v_nama from products where id = p_product;
    raise exception 'Harga jual belum disetting untuk outlet ini pada tanggal itu: %. Isi di Menu > Harga per Outlet.',
      coalesce(v_nama, p_product::text);
  end if;

  select name into v_nama from products where id = p_product;

  insert into sales (
    business_unit_id, outlet_id, sale_date, product_id, qty,
    unit_price, revenue, created_by,
    -- `submission_id` sengaja NULL: baris ini tidak pernah datang dari
    -- kiriman staff, dan mengarang satu akan memunculkan entri di riwayat
    -- kiriman yang tidak pernah dikirim siapa pun.
    submission_id,
    susulan_alasan, susulan_at, susulan_by
  ) values (
    p_bu, p_outlet, p_date, p_product, p_qty,
    v_harga.selling_price, v_harga.selling_price * p_qty, v_uid,
    null,
    v_alasan, now(), v_uid
  )
  returning id into v_sale_id;

  -- ---- Stok bahan ikut terpotong, persis seperti penjualan biasa ----
  --
  -- Kalau tidak, menambal omzet justru melahirkan selisih baru di stok: bahan
  -- yang benar-benar terpakai tetap terhitung ada, dan opname berikutnya
  -- menemukan kurang tanpa sebab yang bisa ditunjuk.
  v_recipe := resep_penjualan(p_outlet, p_product);
  if v_recipe.id is not null and v_recipe.yield_qty > 0 then
    for r in select ingredient_product_id, qty from recipe_items where recipe_id = v_recipe.id loop
      insert into stock_movements (
        business_unit_id, outlet_id, product_id, movement_type, qty_delta, sale_id, notes, created_by
      ) values (
        p_bu, p_outlet, r.ingredient_product_id, 'usage',
        -- Tidak dibatasi di nol — alasannya sama dengan 0108: stok minus
        -- adalah kalimat yang jujur, dan menahannya di nol menyembunyikan
        -- selisih yang tidak akan ditagih siapa pun.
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
    -- Dikatakan apa adanya, bukan didiamkan: menu tanpa resep menambah omzet
    -- tanpa menyentuh stok, dan itu BENAR untuk sebagian menu (air botolan)
    -- sekaligus SALAH untuk sebagian lain. Yang tahu bedanya cuma orangnya.
    'stok_disesuaikan', v_bahan > 0,
    'bahan', v_bahan,
    'lampau', p_date < v_hari_ini
  );
end;
$$;

revoke all on function catat_penjualan_susulan(uuid, uuid, date, uuid, numeric, text) from public;
grant execute on function catat_penjualan_susulan(uuid, uuid, date, uuid, numeric, text) to authenticated;

comment on function catat_penjualan_susulan(uuid, uuid, date, uuid, numeric, text) is
  'Tambah SATU baris penjualan yang terlewat (Admin BU). Harga dari tanggal kejadiannya, stok bahan ikut terpotong, alasan wajib untuk tanggal lampau.';

notify pgrst, 'reload schema';
