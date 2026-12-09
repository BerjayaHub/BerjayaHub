-- =========================================================
-- Berjaya Hub OMS — 0201
-- SATU SAKLAR UNTUK "MENU INI DIJUAL DI OUTLET ITU"
--
--   "saat saya koreksi penjualan di tanggal 8, blue magic mojito dianggap
--    belum di set harganya … apakah ini bug? atau ada setting yang saya belum
--    tahu"
--
-- =========================================================
-- DUA SAKLAR UNTUK SATU PERTANYAAN
-- =========================================================
--
-- Sampai sekarang ada DUA tempat yang menjawab "menu M dijual di outlet O",
-- dan keduanya tidak saling tahu:
--
--   menu_outlet_aktif (0115)          -> menyaring TAMPILAN. Dipakai layar
--                                        "Dijual di outlet mana" & tab
--                                        "Menu per Outlet".
--   outlet_menu_prices.is_available   -> menyaring HARGA. Tombol "Setop jual"
--                                        di layar Harga per Outlet, dan
--                                        `harga_outlet_aktif()` menyaringnya.
--
-- Di data nyata keduanya bertentangan: BLUE MAGIC MOJITO tercentang dijual di
-- AB Gading Serpong pada dua layar, sementara baris harganya di outlet itu
-- bertanda `is_available = false`. Hasilnya menunya tetap terlihat, harganya
-- terisi Rp47.000, dan pencatatan penjualannya ditolak dengan kalimat "harga
-- jual belum disetting … isi di Menu > Harga per Outlet" — yang mengirim
-- orangnya ke layar yang harganya SUDAH terisi.
--
-- Kalimat itu bukan cuma kurang tepat; ia menunjuk ke arah yang salah. Dan
-- karena saklarnya ada di layar yang sama tapi di kolom yang berbeda, tidak
-- ada satu pun tempat yang memperlihatkan pertentangannya.
--
-- =========================================================
-- YANG DIPILIH: `menu_outlet_aktif` JADI SATU-SATUNYA SAKLAR
-- =========================================================
--
-- Bukan sebaliknya, dan alasannya bukan selera:
--
--   1. `is_available` menempel pada BARIS HARGA, dan satu menu punya banyak
--      baris harga sepanjang waktu. "Dijual atau tidak" bukan sifat sebuah
--      harga; ia sifat pasangan menu-outlet. Menyimpannya di baris harga
--      berarti menjawabnya ulang setiap kali harganya berubah.
--   2. `menu_outlet_aktif` sudah punya dua layar, satu fungsi baca
--      (`menu_aktif_outlet`), dan aturan "kosong = semua outlet" yang
--      membuat menu & outlet BARU bekerja tanpa backfill.
--
-- =========================================================
-- YANG SENGAJA TIDAK DILAKUKAN: MENGUNCI PENCATATAN
-- =========================================================
--
-- Godaannya: "kalau menunya tidak dijual di outlet itu, tolak penjualannya".
-- Itu akan MENGULANGI masalah yang sedang diperbaiki, dari arah lain.
--
-- `menu_outlet_aktif` tidak punya tanggal berlaku. Menu yang dijual sepanjang
-- Agustus lalu dicabut bulan ini akan membuat KOREKSI penjualan Agustus
-- ditolak — koreksi yang benar, atas penjualan yang benar-benar terjadi,
-- ditolak oleh pengaturan tampilan hari ini. Itu persis bentuk kebuntuan yang
-- dilaporkan.
--
-- Jadi pembagiannya tegas, dan 0115 sudah menuliskannya:
--
--   menu_outlet_aktif  -> MENYARING LAYAR. Tidak pernah menolak pencatatan.
--   harga outlet       -> MENENTUKAN PENCATATAN. Ada harga = bisa dicatat.
--
-- Akibatnya "Setop jual" berhenti bisa membuat koreksi penjualan lama buntu —
-- dan itu memang perbaikannya, bukan efek sampingnya.

-- ---------------------------------------------------------
-- 1. BACKFILL DULU, SEBELUM ARTINYA BERUBAH
--
-- Begitu `harga_outlet_aktif` berhenti menyaring `is_available`, seluruh menu
-- yang hari ini di-"Setop jual" akan langsung bisa dijual lagi — pengaturan
-- yang pernah dibuat orang hilang tanpa satu pun pemberitahuan.
--
-- Jadi pilihan itu DIPINDAHKAN dulu ke saklar yang baru. Urutannya penting:
-- backfill lebih dulu, baru fungsinya diganti.
--
-- Bentuk daftar izin menuntut satu kehati-hatian: untuk MENGELUARKAN satu
-- outlet dari menu yang belum punya baris sama sekali, seluruh outlet LAIN
-- harus ditulis dulu — kalau tidak, "tidak ada baris" tetap berarti "semua
-- outlet" dan pencabutannya tidak berarti apa-apa.
-- ---------------------------------------------------------
do $$
declare
  r record;
  v_n int := 0;
begin
  for r in
    -- Pasangan (menu, outlet) yang baris harga TERBARUNYA bertanda tidak
    -- tersedia. Dibaca dari baris terbaru saja: baris lama yang pernah
    -- di-setop lalu digantikan harga baru yang aktif bukan pernyataan yang
    -- masih berlaku.
    select distinct on (h.product_id, h.outlet_id)
           h.product_id, h.outlet_id, h.business_unit_id, h.is_available
      from outlet_menu_prices h
     order by h.product_id, h.outlet_id, h.effective_from desc, h.created_at desc
  loop
    continue when r.is_available;

    -- Menu ini belum dibatasi sama sekali -> tulis dulu SELURUH outlet BU-nya,
    -- supaya pencabutan di bawah punya arti.
    if not exists (select 1 from menu_outlet_aktif m where m.product_id = r.product_id) then
      insert into menu_outlet_aktif (business_unit_id, product_id, outlet_id)
      select r.business_unit_id, r.product_id, o.id
        from outlets o
       where o.business_unit_id = r.business_unit_id
      on conflict (product_id, outlet_id) do nothing;
    end if;

    delete from menu_outlet_aktif
     where product_id = r.product_id and outlet_id = r.outlet_id;
    v_n := v_n + 1;
  end loop;

  if v_n > 0 then
    raise notice '0201: % pasangan menu-outlet yang bertanda "tidak dijual" dipindahkan ke menu_outlet_aktif.', v_n;
  else
    raise notice '0201: tidak ada menu yang bertanda "tidak dijual" — tidak ada yang perlu dipindahkan.';
  end if;
end $$;

-- ---------------------------------------------------------
-- 2. `harga_outlet_aktif` berhenti menyaring ketersediaan
--
-- Sesudah ini ia menjawab SATU pertanyaan saja: "berapa harga menu ini di
-- outlet ini pada tanggal itu". Pertanyaan "dijual atau tidak" dijawab
-- `menu_aktif_outlet()`, dan jawabannya hanya menyaring layar.
--
-- Ini juga yang membereskan kebuntuan koreksi: harga yang pernah berlaku pada
-- tanggal itu tetap ketemu, apa pun keputusan penjualan hari ini.
-- ---------------------------------------------------------
create or replace function harga_outlet_aktif(p_outlet uuid, p_product uuid, p_tanggal date)
returns outlet_menu_prices
language sql
stable
security definer
set search_path = public
as $$
  select *
    from outlet_menu_prices
   where outlet_id = p_outlet
     and product_id = p_product
     and effective_from <= p_tanggal
     and (effective_to is null or effective_to >= p_tanggal)
   order by effective_from desc
   limit 1;
$$;

comment on function harga_outlet_aktif(uuid, uuid, date) is
  'Harga yang berlaku di satu outlet pada satu tanggal. TIDAK menyaring "dijual atau tidak" (0201) — itu pertanyaan terpisah, dijawab menu_aktif_outlet(), dan jawabannya hanya menyaring layar.';

comment on column outlet_menu_prices.is_available is
  'USANG sejak 0201. Dulu saklar "dijual/tidak" yang kedua, dan ia bertentangan dengan menu_outlet_aktif tanpa satu pun layar memperlihatkannya. Nilainya dipertahankan sebagai riwayat; perubahannya diterjemahkan trigger ke menu_outlet_aktif. Jangan dibaca sebagai syarat apa pun.';

-- ---------------------------------------------------------
-- 3. SATU PINTU UNTUK MENGUBAH SATU PASANGAN
--
-- `set_menu_outlet` (0115) mengganti SELURUH daftar outlet satu menu — bentuk
-- yang benar untuk layar yang menampilkan seluruh centangnya sekaligus, dan
-- berbahaya untuk tombol yang cuma mengubah satu baris: layar Harga per Outlet
-- hanya tahu satu outlet, jadi mengirim "daftar lengkap" dari sana berarti
-- menghapus outlet yang kebetulan tidak sedang ditampilkan.
-- ---------------------------------------------------------
create or replace function setel_jual_menu_outlet(p_product uuid, p_outlet uuid, p_jual boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bu uuid;
  v_nama text;
  v_sisa int;
begin
  select business_unit_id, name into v_bu, v_nama from products where id = p_product;
  if v_bu is null then raise exception 'Menu tidak ditemukan.'; end if;
  if not exists (select 1 from outlets o where o.id = p_outlet and o.business_unit_id = v_bu) then
    raise exception 'Outlet itu bukan milik BU menu ini.';
  end if;
  if not is_bu_admin(auth.uid(), v_bu) then
    raise exception 'Hanya Admin BU atau Super Admin yang bisa mengatur menu dijual di outlet mana.';
  end if;

  if p_jual then
    -- Menu yang belum dibatasi sudah dijual di mana-mana; menuliskan satu
    -- baris justru akan MEMBATASINYA ke outlet itu saja — kebalikan dari yang
    -- diminta tombolnya.
    if exists (select 1 from menu_outlet_aktif m where m.product_id = p_product) then
      insert into menu_outlet_aktif (business_unit_id, product_id, outlet_id)
      values (v_bu, p_product, p_outlet)
      on conflict (product_id, outlet_id) do nothing;
    end if;
  else
    if not exists (select 1 from menu_outlet_aktif m where m.product_id = p_product) then
      insert into menu_outlet_aktif (business_unit_id, product_id, outlet_id)
      select v_bu, p_product, o.id from outlets o where o.business_unit_id = v_bu
      on conflict (product_id, outlet_id) do nothing;
    end if;

    -- ============ MENCABUT YANG TERAKHIR DITOLAK ============
    --
    -- "Tidak ada baris" berarti "semua outlet" (0115). Jadi mencabut centang
    -- terakhir membalik artinya jadi kebalikan persis dari yang dimaksud
    -- orangnya — menu yang hendak dihentikan di mana-mana malah hidup di
    -- mana-mana. Penjagaan yang sama sudah ada di layar massal; di sini ia
    -- diperlukan lagi karena tombol ini bisa ditekan dari layar yang tidak
    -- melihat outlet lainnya.
    select count(*) into v_sisa from menu_outlet_aktif
     where product_id = p_product and outlet_id <> p_outlet;
    if v_sisa = 0 then
      raise exception '"%" cuma dijual di outlet ini. Menghentikannya di sini berarti menu itu tidak dijual di mana pun — nonaktifkan menunya di Master Produk kalau memang itu maksudnya.',
        coalesce(v_nama, '(menu)');
    end if;

    delete from menu_outlet_aktif where product_id = p_product and outlet_id = p_outlet;
  end if;

  return jsonb_build_object(
    'dijual', p_jual,
    'dibatasi', exists (select 1 from menu_outlet_aktif m where m.product_id = p_product)
  );
end;
$$;

revoke all on function setel_jual_menu_outlet(uuid, uuid, boolean) from public;
grant execute on function setel_jual_menu_outlet(uuid, uuid, boolean) to authenticated;

comment on function setel_jual_menu_outlet(uuid, uuid, boolean) is
  'Setel "menu ini dijual di outlet itu" untuk SATU pasangan saja (0201). Dipakai tombol Setop jual / Jual lagi di layar Harga per Outlet, yang hanya tahu satu outlet.';

-- ---------------------------------------------------------
-- 4. PENERJEMAH UNTUK PENULIS LAMA
--
-- PWA yang sudah terbuka di HP staff masih memanggil jalur lama: `update
-- outlet_menu_prices set is_available = false`. Sesudah langkah 2, penulisan
-- itu tidak lagi berakibat apa-apa — tombolnya ditekan, toast hijau muncul,
-- dan tidak ada yang berubah. Tombol yang diam-diam tidak bekerja lebih buruk
-- daripada tombol yang hilang.
--
-- Trigger ini menerjemahkannya ke saklar yang baru, jadi tab lama tetap benar
-- sampai semua orang memuat ulang.
-- ---------------------------------------------------------
create or replace function terjemahkan_is_available()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sisa int;
begin
  if new.is_available is not distinct from old.is_available then
    return new;
  end if;

  if new.is_available then
    if exists (select 1 from menu_outlet_aktif m where m.product_id = new.product_id) then
      insert into menu_outlet_aktif (business_unit_id, product_id, outlet_id)
      values (new.business_unit_id, new.product_id, new.outlet_id)
      on conflict (product_id, outlet_id) do nothing;
    end if;
  else
    if not exists (select 1 from menu_outlet_aktif m where m.product_id = new.product_id) then
      insert into menu_outlet_aktif (business_unit_id, product_id, outlet_id)
      select new.business_unit_id, new.product_id, o.id
        from outlets o where o.business_unit_id = new.business_unit_id
      on conflict (product_id, outlet_id) do nothing;
    end if;
    select count(*) into v_sisa from menu_outlet_aktif
     where product_id = new.product_id and outlet_id <> new.outlet_id;
    -- Tab lama tidak punya kalimat penolakan yang bisa menampungnya, jadi di
    -- sini pencabutan terakhir DIBIARKAN TIDAK TERJADI alih-alih melempar:
    -- yang lama akan melihat baris harganya berubah pudar tapi menunya tetap
    -- dijual, dan itu keadaan yang bisa diperbaiki. Melempar dari trigger
    -- akan menggagalkan seluruh penyimpanan harganya.
    if v_sisa > 0 then
      delete from menu_outlet_aktif where product_id = new.product_id and outlet_id = new.outlet_id;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_terjemahkan_is_available on outlet_menu_prices;
create trigger trg_terjemahkan_is_available
  after update of is_available on outlet_menu_prices
  for each row execute function terjemahkan_is_available();

comment on function terjemahkan_is_available() is
  'Menerjemahkan penulisan `is_available` dari PWA lama ke menu_outlet_aktif (0201). Tanpa ini, tombol Setop jual di tab yang sudah terbuka diam-diam tidak berakibat apa pun.';

notify pgrst, 'reload schema';
