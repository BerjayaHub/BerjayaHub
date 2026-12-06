-- =========================================================
-- Berjaya Hub OMS — 0197
-- ORDER SAYUR: jalur terpisah, karena pembelinya bukan CK
--
--   "outlet butuh order sayuran, pihak CK menerima order lewat fitur
--    pengiriman, sedangkan pembelian sayur ini langsung dikirim via WA oleh CK
--    ke supplier … jadi CK akan memilah-milah mana bahan yang diorder ke
--    supplier dan yang ambil stok dari CK, ini memakan waktu dan rawan miss"
--
-- =========================================================
-- YANG DIPERBAIKI BUKAN KECEPATAN, TAPI SIAPA YANG MEMILAH
-- =========================================================
--
-- Hari ini outlet menulis semuanya di satu order, lalu CK yang memilah: mana
-- yang diambil dari rak CK, mana yang harus dibelikan ke supplier. Pemilahan
-- itu dikerjakan orang yang TIDAK memesan, dari daftar yang tidak menyebut
-- maksudnya — jadi satu bahan yang terlewat tidak terlihat sebagai kesalahan,
-- ia cuma tidak datang. Dan yang tahu barangnya tidak datang adalah outlet,
-- besok paginya.
--
-- Yang dipindahkan di sini adalah KEPUTUSANNYA, bukan pekerjaannya: outlet
-- menyatakan sejak awal "ini yang kami minta dibelikan", dan CK tinggal
-- meneruskannya. Pemilahan yang tadinya ada di kepala orang CK jadi dua
-- dokumen yang berbeda.
--
-- ============ DUA ORDER TERBUKA SEKALIGUS ============
--
-- 0111 mengunci SATU draft per (outlet asal, outlet tujuan). Itu benar untuk
-- order reguler — dua draft ke CK yang sama berarti separuh pesanan tertinggal
-- di draft yang tidak dikirim. Tapi order sayur adalah dokumen yang berbeda
-- maksudnya, dan harus bisa berdiri bersamaan.
--
-- Jadi kuncinya diperluas dengan `jenis`: satu draft REGULER dan satu draft
-- SAYUR boleh hidup bersamaan, tapi tetap tidak boleh ada dua draft sejenis.
--
-- ============ YANG BOLEH MASUK: DIATUR, BUKAN DITULIS DI KODE ============
--
-- Sub-kategori mana yang dianggap "sayur" berbeda per BU dan akan berubah.
-- Menuliskannya di kode berarti tiap perubahan menunggu rilis; menuliskannya
-- di layar berarti server tidak pernah memeriksanya. Keduanya salah dengan
-- cara yang berbeda, jadi daftarnya disimpan di tabel dan DITEGAKKAN server.

-- ---------------------------------------------------------
-- 1. JENIS ORDER
-- ---------------------------------------------------------
alter table stock_orders add column if not exists jenis text not null default 'reguler';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'stock_orders_jenis_ck') then
    alter table stock_orders add constraint stock_orders_jenis_ck check (jenis in ('reguler', 'sayur'));
  end if;
end $$;

comment on column stock_orders.jenis is
  'reguler = ambil dari stok CK. sayur = minta CK membelikannya ke supplier (0197). Keduanya tetap sampai ke outlet lewat surat jalan CK.';

-- Kunci lama dibuang & diganti yang ber-`jenis`. `drop` DULU: indeks lama
-- akan tetap menolak draft sayur kedua walau indeks baru sudah ada.
drop index if exists stock_orders_satu_draft;
create unique index if not exists stock_orders_satu_draft_per_jenis
  on stock_orders(from_outlet_id, to_outlet_id, jenis) where status = 'draft';

create index if not exists idx_stock_orders_jenis
  on stock_orders(from_outlet_id, jenis, status);

-- ---------------------------------------------------------
-- 2. SETELAN: SUB-KATEGORI APA YANG DIANGGAP SAYUR
--
-- Per BU, banyak baris — bukan satu kolom teks berisi daftar dipisah koma.
-- Daftar di dalam satu kolom tidak bisa dijaga ejaannya, tidak bisa
-- di-`join`, dan cepat atau lambat berisi "Fresh Food" di samping
-- "fresh food" yang dianggap dua hal berbeda oleh penyaring mana pun.
-- ---------------------------------------------------------
create table if not exists order_sayur_subkategori (
  id               uuid primary key default gen_random_uuid(),
  business_unit_id uuid not null references business_units(id) on delete cascade,
  -- Disimpan apa adanya seperti yang diketik admin; pencocokannya yang
  -- dibuat tidak peduli huruf besar-kecil (lihat indeks di bawah).
  subcategory      text not null,
  dibuat_at        timestamptz not null default now(),
  dibuat_by        uuid references user_profiles(id) on delete set null
);

create unique index if not exists order_sayur_subkategori_uk
  on order_sayur_subkategori(business_unit_id, lower(btrim(subcategory)));

comment on table order_sayur_subkategori is
  'Sub-kategori produk yang boleh masuk Order Sayur (0197). Diatur admin per BU — bukan di kode.';

alter table order_sayur_subkategori enable row level security;

drop policy if exists osk_select on order_sayur_subkategori;
create policy osk_select on order_sayur_subkategori
  for select to authenticated using (has_bu_scope(auth.uid(), business_unit_id));

-- Tulis HANYA lewat RPC di bawah: daftar ini menentukan bahan apa yang boleh
-- dipesan, jadi ia punya daya yang sama dengan setelan harga.
drop policy if exists osk_modify on order_sayur_subkategori;
create policy osk_modify on order_sayur_subkategori
  for all to authenticated
  using (is_bu_admin(auth.uid(), business_unit_id))
  with check (is_bu_admin(auth.uid(), business_unit_id));

/** Produk yang boleh masuk order sayur di BU ini. */
create or replace function produk_sayur(p_bu uuid)
returns setof products
language sql
stable
security definer
set search_path = public
as $$
  select p.* from products p
   where p.business_unit_id = p_bu
     and coalesce(p.is_active, true)
     and p.product_type <> 'finished'
     and exists (
       select 1 from order_sayur_subkategori s
        where s.business_unit_id = p_bu
          and lower(btrim(s.subcategory)) = lower(btrim(coalesce(p.subcategory, '')))
     )
   order by p.name;
$$;

revoke all on function produk_sayur(uuid) from public;
grant execute on function produk_sayur(uuid) to authenticated;

create or replace function atur_subkategori_sayur(p_bu uuid, p_daftar text[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_bersih text[];
  s text;
begin
  if v_uid is null then raise exception 'Harus login'; end if;
  if not is_bu_admin(v_uid, p_bu) then
    raise exception 'Hanya Admin BU yang bisa mengatur sub-kategori Order Sayur.';
  end if;

  v_bersih := '{}';
  foreach s in array coalesce(p_daftar, '{}'::text[]) loop
    s := regexp_replace(btrim(coalesce(s, '')), '\s+', ' ', 'g');
    -- Yang kosong dibuang DIAM-DIAM: kotak yang ditinggalkan kosong di layar
    -- bukan kesalahan, dan menolak seluruh penyimpanan karenanya membuat
    -- orangnya kehilangan isian lain yang sudah benar.
    if s <> '' and not (lower(s) = any (select lower(x) from unnest(v_bersih) x)) then
      v_bersih := v_bersih || s;
    end if;
  end loop;

  -- Diganti utuh: ini daftar milik satu BU yang disunting satu admin di satu
  -- layar, bukan dokumen yang diisi bergantian (lihat audit-timpa-serentak).
  delete from order_sayur_subkategori where business_unit_id = p_bu;
  if array_length(v_bersih, 1) is not null then
    insert into order_sayur_subkategori (business_unit_id, subcategory, dibuat_by)
    select p_bu, x, v_uid from unnest(v_bersih) x;
  end if;

  return jsonb_build_object(
    'jumlah', coalesce(array_length(v_bersih, 1), 0),
    'daftar', to_jsonb(v_bersih),
    -- Berapa bahan yang akan muncul. Daftar sub-kategori yang salah ketik
    -- menghasilkan NOL bahan, dan tanpa angka ini layarnya cuma berkata
    -- "tersimpan" untuk setelan yang tidak akan pernah memunculkan apa pun.
    'produk', (select count(*) from produk_sayur(p_bu))
  );
end;
$$;

revoke all on function atur_subkategori_sayur(uuid, text[]) from public;
grant execute on function atur_subkategori_sayur(uuid, text[]) to authenticated;

-- ---------------------------------------------------------
-- 3. DRAFT PER JENIS
-- ---------------------------------------------------------
create or replace function buat_atau_ambil_draft_order(p_from uuid, p_to uuid, p_jenis text default 'reguler')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bu uuid;
  v_uid uuid := auth.uid();
  v_id uuid;
  v_new uuid := gen_random_uuid();
  v_jenis text := coalesce(nullif(btrim(p_jenis), ''), 'reguler');
begin
  if v_uid is null then raise exception 'Harus login'; end if;
  if v_jenis not in ('reguler', 'sayur') then
    raise exception 'Jenis order "%" tidak dikenal.', v_jenis;
  end if;

  select business_unit_id into v_bu from outlets where id = p_from;
  if v_bu is null then raise exception 'Outlet pemesan tidak valid'; end if;

  if not has_outlet_scope(v_uid, p_from) then
    raise exception 'Kamu tidak terdaftar di outlet pemesan ini.';
  end if;

  if p_to is null or not exists (select 1 from outlets where id = p_to) then
    raise exception 'Central Kitchen tujuan tidak valid';
  end if;
  if p_from = p_to then raise exception 'Outlet pemesan & tujuan tidak boleh sama'; end if;

  if v_jenis = 'sayur' and not exists (select 1 from order_sayur_subkategori where business_unit_id = v_bu) then
    raise exception 'Order Sayur belum disetel. Minta Admin BU mengisi sub-kategori mana yang dianggap sayur di Admin Portal > Pengiriman.';
  end if;

  select id into v_id from stock_orders
   where from_outlet_id = p_from and to_outlet_id = p_to and status = 'draft' and jenis = v_jenis;
  if v_id is not null then return v_id; end if;

  insert into stock_orders(id, code, business_unit_id, from_outlet_id, to_outlet_id, status, jenis, created_by)
    values (v_new,
            -- Nomornya menyebut jenisnya. Dua dokumen yang berbeda maksudnya
            -- dan bernomor sepola adalah cara tercepat keduanya tertukar saat
            -- disebut lewat WhatsApp.
            case when v_jenis = 'sayur' then 'SY-' else 'OR-' end
              || to_char((now() at time zone 'Asia/Jakarta'), 'YYMMDD') || '-' || upper(substr(v_new::text, 1, 4)),
            v_bu, p_from, p_to, 'draft', v_jenis, v_uid);
  return v_new;
end;
$$;

revoke all on function buat_atau_ambil_draft_order(uuid, uuid, text) from public;
grant execute on function buat_atau_ambil_draft_order(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------
-- 4. BAHAN DI LUAR DAFTAR DITOLAK — DI SERVER
--
-- Layar sudah menyaring pilihannya, dan itu tidak cukup: penyaring layar
-- menolong orang yang memakainya, bukan menjaga datanya. Satu PWA lama, satu
-- tab yang terbuka sebelum setelannya berubah, dan bahan non-sayur masuk ke
-- dokumen yang akan diteruskan ke supplier.
-- ---------------------------------------------------------
create or replace function tolak_bahan_bukan_sayur()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_o stock_orders%rowtype;
  v_nama text;
begin
  select * into v_o from stock_orders where id = new.order_id;
  if v_o.id is null or v_o.jenis <> 'sayur' then return new; end if;

  if not exists (select 1 from produk_sayur(v_o.business_unit_id) p where p.id = new.product_id) then
    select name into v_nama from products where id = new.product_id;
    raise exception '"%" bukan bahan yang boleh masuk Order Sayur. Pakai order reguler untuk barang ini.',
      coalesce(v_nama, new.product_id::text);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_tolak_bahan_bukan_sayur on stock_order_items;
create trigger trg_tolak_bahan_bukan_sayur
  before insert or update on stock_order_items
  for each row execute function tolak_bahan_bukan_sayur();

notify pgrst, 'reload schema';
