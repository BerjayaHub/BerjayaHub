-- =========================================================
-- Berjaya Hub OMS — 0204
-- KANAL PENJUALAN: HARGA PER KANAL & KOMISI PLATFORM
--
--   "ternyata selama ini, admin tidak melihat value penjualan dari bobichan
--    app, tapi langsung dari app merchant online food gofood dan grabfood"
--
-- =========================================================
-- ANGKA YANG TIDAK DIPAKAI SIAPA PUN
-- =========================================================
--
-- Itu kalimat terpenting dalam seluruh perkara ini. Penjualan Bobichan SUDAH
-- masuk ke Berjaya Hub sejak lama, stoknya SUDAH terpotong benar lewat resep,
-- dan rekapnya SUDAH rapi. Tapi tidak ada seorang pun yang membukanya — karena
-- angkanya tidak sama dengan uang yang benar-benar masuk ke rekening.
--
-- Sebuah angka yang rapi, selalu tersedia, dan tidak dipercaya siapa pun lebih
-- buruk daripada tidak ada angka sama sekali: ia memakan biaya untuk dipelihara
-- sambil menyembunyikan kenyataan bahwa pertanyaannya belum terjawab.
--
-- =========================================================
-- DUA SEBAB SELISIHNYA, DAN KEDUANYA ADA DI SINI
-- =========================================================
--
--   1. HARGA. Harga di GoFood/GrabFood dinaikkan dari harga di tempat untuk
--      menutup komisi. `harga_outlet_aktif` hanya mengenal SATU harga per
--      outlet, jadi seluruh pesanan online dihitung memakai harga makan di
--      tempat.
--
--   2. KOMISI. Potongan platform tidak pernah dicatat. Bobichan sendiri
--      sebetulnya menyimpannya (`order_type_settings.fee_percent`), tapi saat
--      mengirim ke sini yang dikirim hanya `{product_id, qty}` — tipe ordernya
--      dibuang di perjalanan.
--
-- Keduanya menumpuk ke satu arah yang sama, jadi selisihnya tidak pernah
-- kebetulan nol.
--
-- =========================================================
-- YANG TIDAK DIJANJIKAN MIGRATION INI
-- =========================================================
--
-- Angka di sini TIDAK akan cocok sampai ke rupiah dengan laporan GoFood/
-- GrabFood, dan tidak seharusnya dijanjikan begitu. Promo yang ditanggung
-- platform, pembatalan, denda keterlambatan, dan penyesuaian sepihak tetap
-- menimbulkan beda.
--
-- Targetnya adalah SELISIH YANG BISA DIJELASKAN — sama seperti cek silang
-- harian vs Turboly di modul Bengkel. Angka yang meleset 2% dengan sebab yang
-- diketahui bisa dipakai mengambil keputusan; angka yang meleset 2% tanpa
-- sebab yang diketahui tidak bisa dipakai sama sekali.

-- ---------------------------------------------------------
-- 1. KANAL
-- ---------------------------------------------------------
--
-- Per BU, bukan per outlet: perjanjian dengan GoFood ditandatangani sekali
-- untuk merchant, bukan satu per satu per cabang. Kalau suatu hari komisinya
-- memang berbeda per outlet, yang ditambahkan adalah baris penimpa — bukan
-- pemindahan seluruh tabel.
create table if not exists sales_channels (
  id               uuid primary key default gen_random_uuid(),
  business_unit_id uuid not null references business_units(id) on delete cascade,

  -- Dipakai program (Bobichan mengirim kodenya), jadi huruf kecil tanpa spasi.
  kode             text not null,
  nama             text not null,

  -- Potongan platform dari harga jual, dalam persen.
  komisi_percent   numeric not null default 0,

  aktif            boolean not null default true,
  urutan           int not null default 0,

  created_by       uuid references user_profiles(id) on delete set null,
  created_at       timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'sales_channels_kode_unik') then
    alter table sales_channels add constraint sales_channels_kode_unik unique (business_unit_id, kode);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'sales_channels_komisi_wajar') then
    -- Batas < 100 dengan alasan yang sama seperti `omp_harga_wajar` (0096):
    -- potongan 100% berarti seluruh uangnya hilang, dan itu selalu salah ketik.
    alter table sales_channels add constraint sales_channels_komisi_wajar
      check (komisi_percent >= 0 and komisi_percent < 100);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'sales_channels_kode_bentuk') then
    alter table sales_channels add constraint sales_channels_kode_bentuk
      check (kode ~ '^[a-z0-9_]+$');
  end if;
end $$;

create index if not exists idx_kanal_bu on sales_channels(business_unit_id, aktif);

comment on table sales_channels is
  'Kanal penjualan per BU (langsung, gofood, grabfood, …) beserta komisi platformnya (0204). Harga per kanal ada di outlet_menu_prices.channel_id.';

alter table sales_channels enable row level security;

drop policy if exists kanal_select on sales_channels;
create policy kanal_select on sales_channels
  for select using (has_bu_scope(auth.uid(), business_unit_id));

drop policy if exists kanal_tulis on sales_channels;
create policy kanal_tulis on sales_channels
  for all using (is_bu_admin(auth.uid(), business_unit_id))
  with check (is_bu_admin(auth.uid(), business_unit_id));

-- ============ HANYA "LANGSUNG" YANG DIBUATKAN OTOMATIS ============
--
-- GoFood dan GrabFood SENGAJA tidak ikut dibuat di sini, walaupun gampang.
--
-- Kanal yang muncul sendiri dengan komisi 0% adalah keadaan rusak yang sedang
-- kita perbaiki, cuma dengan nama baru: ia terlihat sudah tersetel, terpakai
-- diam-diam, dan menghasilkan omzet bersih yang sama salahnya dengan sekarang.
-- Dengan dibuat tangan, angka komisinya terisi pada saat yang sama dengan saat
-- kanalnya lahir — dan tidak ada jendela di antaranya.
insert into sales_channels (business_unit_id, kode, nama, komisi_percent, urutan)
select bu.id, 'langsung', 'Langsung', 0, 0
  from business_units bu
 where not exists (
   select 1 from sales_channels c where c.business_unit_id = bu.id and c.kode = 'langsung'
 );

-- ---------------------------------------------------------
-- 2. HARGA PER KANAL
-- ---------------------------------------------------------
--
-- `channel_id` null = HARGA DASAR, dipakai kanal mana pun yang belum punya
-- harganya sendiri. Seluruh baris harga yang sudah ada otomatis jadi harga
-- dasar, jadi tidak ada satu pun outlet yang kehilangan harganya hari ini.
alter table outlet_menu_prices
  add column if not exists channel_id uuid references sales_channels(id) on delete restrict;

comment on column outlet_menu_prices.channel_id is
  'null = harga dasar (dipakai kanal yang belum punya harga sendiri). Diisi = harga khusus kanal itu, mis. harga GoFood yang dinaikkan untuk menutup komisi (0204).';

drop index if exists idx_omp_cari;
create index if not exists idx_omp_cari on outlet_menu_prices(outlet_id, product_id, channel_id, effective_from desc);

-- ============ TRIGGER RENTANG HARUS IKUT MENGENAL KANAL ============
--
-- Ini bagian paling berbahaya dari migration ini, dan satu-satunya yang bisa
-- merusak data yang sudah ada.
--
-- `omp_jaga_rentang` (0096) menutup harga lama yang masih terbuka untuk
-- (outlet, produk). Dibiarkan apa adanya, memasukkan harga GoFood akan
-- MENUTUP harga dasar outlet itu — dan sejak detik itu penjualan langsung
-- ditolak "harga belum disetting", pada hari kerja, di kasir.
--
-- Jadi ketiga langkahnya diberi ruang lingkup `channel_id`:
-- penguncian, penutupan harga lama, dan pemeriksaan tumpang tindih.
-- `is not distinct from` dipakai supaya null (harga dasar) dibandingkan
-- sebagai nilai, bukan sebagai "tidak diketahui" yang tidak pernah sama
-- dengan apa pun.
create or replace function omp_jaga_rentang()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bu uuid;
  v_bentrok int;
  v_kanal_bu uuid;
begin
  select business_unit_id into v_bu from outlets where id = new.outlet_id;
  if v_bu is null then
    raise exception 'Outlet tidak ditemukan';
  end if;
  if v_bu <> new.business_unit_id then
    raise exception 'Outlet ini bukan milik Business Unit yang disebut';
  end if;

  -- Kanal harus milik BU yang sama. Tanpa ini, harga "GoFood" milik BU lain
  -- bisa menempel di sini dan terbaca sebagai harga kanal yang tidak pernah
  -- dipunyai BU ini.
  if new.channel_id is not null then
    select business_unit_id into v_kanal_bu from sales_channels where id = new.channel_id;
    if v_kanal_bu is null then
      raise exception 'Kanal penjualan tidak ditemukan';
    end if;
    if v_kanal_bu <> new.business_unit_id then
      raise exception 'Kanal ini bukan milik Business Unit yang disebut';
    end if;
  end if;

  if new.effective_to is not null and new.effective_to < new.effective_from then
    raise exception 'Tanggal berakhir (%) lebih awal daripada tanggal mulai (%)', new.effective_to, new.effective_from;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(
      new.outlet_id::text || '|' || new.product_id::text || '|' || coalesce(new.channel_id::text, '-'), 0
    )
  );

  if tg_op = 'INSERT' then
    update outlet_menu_prices
       set effective_to = new.effective_from - 1
     where outlet_id = new.outlet_id
       and product_id = new.product_id
       and channel_id is not distinct from new.channel_id
       and effective_to is null
       and effective_from < new.effective_from;
  end if;

  select count(*) into v_bentrok
    from outlet_menu_prices p
   where p.outlet_id = new.outlet_id
     and p.product_id = new.product_id
     and p.channel_id is not distinct from new.channel_id
     and p.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
     and daterange(p.effective_from, p.effective_to, '[]')
         && daterange(new.effective_from, new.effective_to, '[]');

  if v_bentrok > 0 then
    raise exception 'Sudah ada harga aktif untuk menu ini di outlet & kanal ini pada rentang tanggal tersebut';
  end if;

  return new;
end;
$$;

-- ---------------------------------------------------------
-- 3. HARGA YANG BERLAKU, DENGAN KANAL
-- ---------------------------------------------------------
--
-- Tanda tangannya ditambah SATU parameter berdefault, lalu versi 3-argumennya
-- DIBUANG — bukan dibiarkan hidup berdampingan. Dua fungsi senama yang salah
-- satunya berdefault membuat panggilan 3-argumen jadi ambigu, dan Postgres
-- menolaknya dengan "function is not unique" pada saat dipanggil, bukan saat
-- dipasang. Pemanggil lama yang mengirim 3 argumen tetap bekerja apa adanya.
drop function if exists harga_outlet_aktif(uuid, uuid, date);

create or replace function harga_outlet_aktif(
  p_outlet uuid,
  p_product uuid,
  p_tanggal date,
  p_kanal uuid default null
)
returns outlet_menu_prices
language sql
stable
security definer
set search_path = public
as $$
  -- Harga khusus kanalnya didahulukan; kalau tidak ada, jatuh ke harga dasar.
  -- `order by (channel_id is null)` menaruh baris berkanal di atas tanpa perlu
  -- dua query terpisah — dan `false` berurutan sebelum `true` di Postgres.
  select *
    from outlet_menu_prices
   where outlet_id = p_outlet
     and product_id = p_product
     and (channel_id = p_kanal or channel_id is null)
     and effective_from <= p_tanggal
     and (effective_to is null or effective_to >= p_tanggal)
   order by (channel_id is null), effective_from desc
   limit 1;
$$;

comment on function harga_outlet_aktif(uuid, uuid, date, uuid) is
  'Harga yang berlaku untuk satu menu di satu outlet pada satu tanggal. Harga khusus kanal didahulukan, lalu jatuh ke harga dasar (channel_id null). Tanpa p_kanal, hanya harga dasar yang terbaca (0204).';

-- ---------------------------------------------------------
-- 4. PENJUALAN: KANAL, KOMISI, DAN OMZET BERSIH
-- ---------------------------------------------------------
alter table sales
  add column if not exists channel_id uuid references sales_channels(id) on delete set null;
alter table sales
  add column if not exists komisi_percent numeric not null default 0;

-- ============ KENAPA KOLOM TURUNAN, BUKAN DIISI FUNGSI ============
--
-- `revenue` diubah oleh beberapa jalur yang berbeda: koreksi jumlah terjual
-- (`ubah_penjualan`, 0112) dan hitung ulang harga (`hitung_ulang_harga_
-- penjualan`, 0202) — dan besok mungkin satu lagi.
--
-- Kalau omzet bersih ikut diisi tangan oleh masing-masing, yang pertama lupa
-- akan menghasilkan baris dengan kotor baru dan bersih lama. Tidak ada galat;
-- yang muncul cuma laporan laba yang meleset pada baris-baris yang pernah
-- dikoreksi — dan itu justru baris yang paling diperhatikan orang.
--
-- Kolom turunan tidak bisa lupa. Yang disimpan sebagai salinan hanyalah
-- PERSENnya, karena komisi yang berlaku saat transaksi dicatat tidak boleh
-- berubah ketika perjanjian dengan platform berubah tahun depan.
alter table sales
  add column if not exists komisi_amount numeric
  generated always as (round(coalesce(revenue, 0) * komisi_percent / 100, 2)) stored;
alter table sales
  add column if not exists revenue_bersih numeric
  generated always as (coalesce(revenue, 0) - round(coalesce(revenue, 0) * komisi_percent / 100, 2)) stored;

comment on column sales.revenue is
  'Omzet KOTOR — yang dibayar pembeli, memakai harga kanalnya. Tidak berubah artinya sejak 0025; kolom inilah yang dipakai seluruh rekap omzet.';
comment on column sales.komisi_percent is
  'Salinan komisi kanal SAAT dicatat (0204). Perjanjian platform yang berubah tahun depan tidak boleh menggeser laba tahun ini.';
comment on column sales.revenue_bersih is
  'Omzet sesudah komisi platform. Kolom turunan — ikut terbarui sendiri setiap kali revenue berubah (koreksi jumlah, hitung ulang harga).';

-- Baris lama SENGAJA dibiarkan ber-channel_id null.
--
-- Mengisinya dengan 'langsung' akan terbaca sebagai pernyataan bahwa penjualan
-- itu memang transaksi di tempat — padahal sebagian besar justru pesanan
-- online yang terlanjur tercatat tanpa kanal. Null di sini berarti "tidak
-- diketahui", dan itu memang keadaannya.
alter table sales_submissions
  add column if not exists channel_id uuid references sales_channels(id) on delete set null;

create index if not exists idx_sales_kanal on sales(channel_id, sale_date);

-- ---------------------------------------------------------
-- 5. PENGATURAN KANAL (Admin BU)
-- ---------------------------------------------------------
create or replace function atur_kanal(
  p_bu uuid,
  p_kode text,
  p_nama text,
  p_komisi numeric,
  p_aktif boolean default true
)
returns sales_channels
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_kode text := lower(btrim(coalesce(p_kode, '')));
  r sales_channels;
begin
  if v_uid is null then raise exception 'Harus login'; end if;
  if not is_bu_admin(v_uid, p_bu) then
    raise exception 'Hanya Admin BU yang boleh mengatur kanal penjualan.';
  end if;
  if v_kode !~ '^[a-z0-9_]+$' then
    raise exception 'Kode kanal hanya boleh huruf kecil, angka, dan garis bawah — mis. "gofood".';
  end if;
  if coalesce(btrim(p_nama), '') = '' then
    raise exception 'Nama kanal wajib diisi.';
  end if;
  if p_komisi is null or p_komisi < 0 or p_komisi >= 100 then
    raise exception 'Komisi harus antara 0 dan 100 persen.';
  end if;

  insert into sales_channels (business_unit_id, kode, nama, komisi_percent, aktif, created_by)
  values (p_bu, v_kode, btrim(p_nama), p_komisi, coalesce(p_aktif, true), v_uid)
  on conflict (business_unit_id, kode) do update
     set nama = excluded.nama,
         komisi_percent = excluded.komisi_percent,
         aktif = excluded.aktif
  returning * into r;

  return r;
end;
$$;

revoke all on function atur_kanal(uuid, text, text, numeric, boolean) from public;
grant execute on function atur_kanal(uuid, text, text, numeric, boolean) to authenticated;

-- ---------------------------------------------------------
-- 6. record_sales MENERIMA KANAL
-- ---------------------------------------------------------
--
-- Alasan `drop` yang sama dengan `harga_outlet_aktif` di atas: parameter
-- berdefault + versi lama yang masih hidup = panggilan 5-argumen jadi ambigu.
-- PostgREST memanggil dengan nama parameter, jadi Staff App yang belum
-- mengirim `p_kanal` tetap bekerja dan jatuh ke harga dasar — persis seperti
-- hari ini.
drop function if exists record_sales(uuid, uuid, date, jsonb, uuid);

create or replace function record_sales(
  p_bu uuid,
  p_outlet uuid,
  p_date date,
  p_items jsonb,
  p_ref uuid,
  p_kanal text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_allow boolean;
  it jsonb;
  v_pid uuid;
  v_qty numeric;
  v_harga outlet_menu_prices;
  v_recipe recipes%rowtype;
  r record;
  v_baru boolean;
  v_kurang text[] := '{}';
  v_nama text;
  v_jumlah int := 0;
  v_omzet numeric := 0;
  v_lama sales_submissions;
  v_sale_id uuid;
  v_tanpa_resep text[] := '{}';
  v_resep_kosong text[] := '{}';
  v_bahan int;
  v_kanal sales_channels;
begin
  if v_uid is null then
    raise exception 'Harus login';
  end if;
  if p_ref is null then
    raise exception 'Penanda kiriman tidak ada. Muat ulang aplikasi, lalu coba lagi.';
  end if;
  if not has_bu_scope(v_uid, p_bu) then
    raise exception 'Tidak berhak';
  end if;

  select outlet_role, allow_sales into v_role, v_allow from outlets where id = p_outlet;
  if v_role is null then
    raise exception 'Outlet tidak valid';
  end if;
  if not coalesce(v_allow, false) then
    raise exception 'Penjualan tidak diaktifkan untuk outlet ini';
  end if;

  -- ============ KANAL DITOLAK KERAS, BUKAN DIABAIKAN ============
  --
  -- Kanal yang salah ketik TIDAK boleh diam-diam jatuh ke harga dasar: itu
  -- persis kegagalan yang sedang diperbaiki migration ini — pesanan online
  -- dihitung memakai harga makan di tempat, tanpa ada yang tahu. Lebih baik
  -- kasir melihat penolakan hari ini daripada admin menemukan selisihnya
  -- sebulan lagi tanpa jejak.
  --
  -- Tidak mengirim kanal sama sekali tetap sah: Staff App yang belum tahu soal
  -- kanal memang mencatat penjualan di tempat.
  if p_kanal is not null then
    select * into v_kanal
      from sales_channels
     where business_unit_id = p_bu and kode = lower(btrim(p_kanal));
    if v_kanal.id is null then
      raise exception 'Kanal penjualan "%" belum terdaftar di BU ini. Minta admin menambahkannya beserta komisinya.', p_kanal;
    end if;
    if not v_kanal.aktif then
      raise exception 'Kanal penjualan "%" sudah dinonaktifkan.', v_kanal.nama;
    end if;
  end if;

  insert into sales_submissions (id, business_unit_id, outlet_id, sale_date, created_by, channel_id)
  values (p_ref, p_bu, p_outlet, p_date, v_uid, v_kanal.id)
  on conflict (id) do nothing;

  get diagnostics v_baru = row_count;

  if not v_baru then
    select * into v_lama from sales_submissions where id = p_ref;
    return jsonb_build_object(
      'diproses', false,
      'alasan', 'Kiriman ini sudah pernah tersimpan',
      'item', v_lama.item_count,
      'omzet', v_lama.total_revenue
    );
  end if;

  for it in select * from jsonb_array_elements(p_items) loop
    v_pid := (it->>'product_id')::uuid;
    v_qty := (it->>'qty')::numeric;
    if v_pid is null or v_qty is null or v_qty <= 0 then continue; end if;

    v_harga := harga_outlet_aktif(p_outlet, v_pid, p_date, v_kanal.id);

    if v_harga.id is null then
      select name into v_nama from products where id = v_pid;
      v_kurang := array_append(v_kurang, coalesce(v_nama, v_pid::text));
    end if;
  end loop;

  if array_length(v_kurang, 1) > 0 then
    raise exception 'Harga jual belum disetting untuk outlet ini: %. Minta admin mengisinya di Menu > Harga per Outlet.',
      array_to_string(v_kurang, ', ');
  end if;

  for it in select * from jsonb_array_elements(p_items) loop
    v_pid := (it->>'product_id')::uuid;
    v_qty := (it->>'qty')::numeric;
    if v_pid is null or v_qty is null or v_qty <= 0 then continue; end if;

    v_harga := harga_outlet_aktif(p_outlet, v_pid, p_date, v_kanal.id);

    insert into sales (
      business_unit_id, outlet_id, sale_date, product_id, qty,
      unit_price, revenue, created_by, submission_id,
      channel_id, komisi_percent
    ) values (
      p_bu, p_outlet, p_date, v_pid, v_qty,
      v_harga.selling_price, v_harga.selling_price * v_qty, v_uid, p_ref,
      v_kanal.id, coalesce(v_kanal.komisi_percent, 0)
    )
    returning id into v_sale_id;

    v_jumlah := v_jumlah + 1;
    v_omzet := v_omzet + v_harga.selling_price * v_qty;

    select name into v_nama from products where id = v_pid;
    v_recipe := resep_penjualan(p_outlet, v_pid);

    if v_recipe.id is not null and v_recipe.yield_qty > 0 then
      v_bahan := 0;

      for r in select ingredient_product_id, qty from recipe_items where recipe_id = v_recipe.id loop
        insert into stock_movements (
          business_unit_id, outlet_id, product_id, movement_type, qty_delta, sale_id, notes, created_by
        ) values (
          p_bu, p_outlet, r.ingredient_product_id, 'usage',
          -(r.qty * v_qty / v_recipe.yield_qty), v_sale_id,
          format('Penjualan %s %s porsi', coalesce(v_nama, '?'), v_qty), v_uid
        );
        v_bahan := v_bahan + 1;
      end loop;

      if v_bahan = 0 then
        v_resep_kosong := array_append(v_resep_kosong, coalesce(v_nama, v_pid::text));
      end if;
    else
      v_tanpa_resep := array_append(v_tanpa_resep, coalesce(v_nama, v_pid::text));
    end if;
  end loop;

  update sales_submissions
     set item_count = v_jumlah, total_revenue = v_omzet
   where id = p_ref;

  return jsonb_build_object(
    'diproses', true,
    'item', v_jumlah,
    'omzet', v_omzet,
    'kanal', v_kanal.nama,
    'komisi_persen', coalesce(v_kanal.komisi_percent, 0),
    'omzet_bersih', round(v_omzet - v_omzet * coalesce(v_kanal.komisi_percent, 0) / 100, 2),
    'tanpa_resep', to_jsonb(v_tanpa_resep),
    'resep_kosong', to_jsonb(v_resep_kosong)
  );
end;
$$;

revoke all on function record_sales(uuid, uuid, date, jsonb, uuid, text) from public;
grant execute on function record_sales(uuid, uuid, date, jsonb, uuid, text) to authenticated;

comment on function record_sales(uuid, uuid, date, jsonb, uuid, text) is
  'Catat penjualan satu kiriman. p_kanal berisi KODE kanal (mis. "gofood"); kosong = penjualan langsung dengan harga dasar. Harga & komisi disalin ke barisnya saat dicatat (0204).';

notify pgrst, 'reload schema';
