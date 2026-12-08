-- =========================================================
-- Berjaya Hub OMS — 0200
-- OPNAME PARSIAL: hanya yang dihitung yang disesuaikan
--
--   "apakah tidak bisa melakukan opname parsial, kondisinya staff kitchen
--    menyesuaikan stock yang selisih, sedangkan beberapa stock tidak dihitung
--    karena dianggap tidak selisih … buatkan tombol tersendiri di pop up tutup
--    opname ini, yaitu tombol opname parsial, agar hanya menyesuaikan jumlah
--    yang dihitung/diinput saja"
--
-- =========================================================
-- JAWABAN ATAS PERTANYAANNYA: YA, SEMUA DINOLKAN
-- =========================================================
--
-- 0182 membuat penutupan sesi jadi PERNYATAAN MENYELURUH: setiap bahan aktif
-- di outlet itu yang tidak punya baris hitungan dan stok sistemnya bukan nol
-- akan dinolkan. 185 bahan di layar itu memang akan jadi 0.
--
-- Itu diminta, dan benar untuk opname bulanan — "tidak ada di rak" adalah
-- fakta yang hanya bisa dinyatakan oleh opname menyeluruh.
--
-- Tapi ia memakan kasus yang berbeda, dan 0182 sendiri sudah menuliskannya
-- sebagai konsekuensi yang disengaja: koreksi harian atas beberapa bahan yang
-- diketahui selisih. Sesi yang dibuka untuk membetulkan tiga bahan lalu
-- ditutup akan menolkan ratusan bahan lain — dan satu-satunya jalan keluar
-- yang tersedia sampai sekarang adalah membatalkan sesinya, yang membuang
-- koreksi yang benar bersama dengan yang tidak dimaksudkan.
--
-- =========================================================
-- DUA JENIS PERNYATAAN, DAN KEDUANYA HARUS DISIMPAN
-- =========================================================
--
-- Yang berbahaya di sini BUKAN melewatkan tahap penolan. Yang berbahaya adalah
-- dua sesi yang terlihat SAMA PERSIS di daftar riwayat padahal artinya
-- berlawanan:
--
--   menyeluruh : "beginilah seluruh isi gudang outlet ini pada tanggal itu"
--   parsial    : "tiga bahan ini salah, sisanya saya tidak periksa"
--
-- Orang yang membaca riwayat enam bulan kemudian — menelusuri susut, menyusun
-- nilai persediaan, atau mencari sejak kapan stok sebuah bahan meleset — akan
-- memperlakukan keduanya sebagai jawaban atas pertanyaan yang sama. Ia tidak
-- punya cara tahu bahwa yang satu tidak pernah melihat rak lainnya.
--
-- Jadi cakupannya DISIMPAN DI BARISNYA, bukan disimpulkan dari ada-tidaknya
-- baris `otomatis`. Sesi menyeluruh yang kebetulan seluruh bahannya terhitung
-- tidak meninggalkan satu pun baris otomatis, dan akan terbaca sebagai parsial
-- oleh kesimpulan semacam itu.

alter table stock_counts add column if not exists cakupan text not null default 'menyeluruh';

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'stock_counts_cakupan_ck') then
    alter table stock_counts add constraint stock_counts_cakupan_ck
      check (cakupan in ('menyeluruh', 'parsial'));
  end if;
end $$;

comment on column stock_counts.cakupan is
  'menyeluruh = bahan yang tidak dihitung dianggap habis (0182). parsial = hanya yang dihitung disesuaikan, sisanya TIDAK disentuh (0200). Nilainya ditetapkan saat sesi DITUTUP, bukan saat dibuka.';

-- ============ KENAPA DITETAPKAN SAAT DITUTUP, BUKAN SAAT DIBUKA ============
--
-- Godaannya menanyakannya di awal ("mau opname penuh atau parsial?"). Itu
-- salah tempat: saat membuka sesi, orangnya belum tahu akan sampai di mana.
-- Niat "cuma mengecek tiga bahan" yang berubah jadi opname penuh — atau
-- sebaliknya, opname penuh yang terhenti karena outletnya keburu ramai —
-- adalah kejadian normal, bukan penyimpangan.
--
-- Yang harus benar adalah pernyataan tentang APA YANG SUDAH TERJADI, dan itu
-- baru diketahui di akhir. Memilih di awal juga berarti satu pilihan lagi di
-- jalan yang dilewati setiap hari, untuk pertanyaan yang jawabannya belum ada.

-- ---------------------------------------------------------
-- `tutup_opname` menerima cakupannya
--
-- Tanda tangan lama di-DROP, bukan dibiarkan berdampingan: dua fungsi bernama
-- sama dengan jumlah argumen berbeda membuat PostgREST harus menebak, dan
-- `tutup_opname(uuid)` yang masih hidup akan tetap dipanggil tab lama tanpa
-- pernah mencatat cakupannya.
--
-- Default-nya 'menyeluruh' — persis perilaku hari ini. PWA lama di HP staff
-- yang memanggil tanpa `p_cakupan` TIDAK berubah artinya; yang berubah hanya
-- bahwa sekarang pilihan itu tercatat.
-- ---------------------------------------------------------
drop function if exists tutup_opname(uuid);

create or replace function tutup_opname(p_count uuid, p_cakupan text default 'menyeluruh')
returns int
language plpgsql
as $$
declare
  v_bu uuid;
  v_outlet uuid;
  v_status text;
  v_code text;
  v_cakupan text := coalesce(nullif(btrim(p_cakupan), ''), 'menyeluruh');
  r record;
  v_n int := 0;
begin
  if v_cakupan not in ('menyeluruh', 'parsial') then
    raise exception 'Cakupan opname "%" tidak dikenal. Pilih menyeluruh atau parsial.', v_cakupan;
  end if;

  select business_unit_id, outlet_id, status, code into v_bu, v_outlet, v_status, v_code
  from stock_counts where id = p_count;
  if v_bu is null then raise exception 'Sesi opname tidak ditemukan.'; end if;
  if v_status <> 'open' then raise exception 'Opname ini sudah ditutup.'; end if;
  if not is_bu_admin(auth.uid(), v_bu) then
    raise exception 'Hanya Admin BU atau Super Admin yang bisa menutup sesi opname.';
  end if;

  -- ---- TAHAP 1: yang benar-benar dihitung ----
  --
  -- Sama persis untuk kedua cakupan. Inilah yang membuat "parsial" aman: ia
  -- tidak melakukan sesuatu yang berbeda, ia hanya BERHENTI LEBIH AWAL.
  for r in select product_id, counted_qty, system_qty from stock_count_items where count_id = p_count loop
    if r.counted_qty - r.system_qty <> 0 then
      insert into stock_movements (business_unit_id, outlet_id, product_id, movement_type, qty_delta, notes, created_by, count_id)
      values (v_bu, v_outlet, r.product_id, 'adjustment', r.counted_qty - r.system_qty,
              'Opname ' || v_code || case when v_cakupan = 'parsial' then ' (parsial)' else '' end,
              auth.uid(), p_count);
      v_n := v_n + 1;
    end if;
  end loop;

  -- ---- TAHAP 2 (0182): yang TIDAK dihitung dianggap habis ----
  --
  -- DILEWATI SELURUHNYA pada cakupan 'parsial'. Bahan yang tidak dihitung
  -- tidak disentuh: tidak ada baris `stock_count_items` yang lahir, dan tidak
  -- ada pergerakan stok. Stok sistemnya berjalan terus seperti tidak pernah
  -- ada sesi opname — karena memang begitu artinya.
  if v_cakupan = 'menyeluruh' then
    -- Stok sistemnya dibaca DI SINI, saat menutup — bukan dari potret mana pun.
    -- Antara pembukaan sesi dan penutupannya bisa ada nota masuk, penjualan, dan
    -- waste; yang harus dinolkan adalah keadaan terakhir, bukan keadaan saat
    -- sesinya dibuka.
    for r in
      select p.id as product_id,
             (select coalesce(sum(sm.qty_delta), 0) from stock_movements sm
               where sm.outlet_id = v_outlet and sm.product_id = p.id) as sistem
        from products p
       where p.business_unit_id = v_bu
         and coalesce(p.is_active, true)
         and p.product_type <> 'finished'
         and not exists (select 1 from stock_count_items i where i.count_id = p_count and i.product_id = p.id)
    loop
      if r.sistem <> 0 then
        insert into stock_count_items (count_id, product_id, system_qty, counted_qty, counted_by, notes, otomatis)
        values (p_count, r.product_id, r.sistem, 0, auth.uid(), 'Tidak dihitung — dianggap habis', true);

        insert into stock_movements (business_unit_id, outlet_id, product_id, movement_type, qty_delta, notes, created_by, count_id)
        values (v_bu, v_outlet, r.product_id, 'adjustment', -r.sistem,
                'Opname ' || v_code || ' — tidak dihitung, dianggap habis', auth.uid(), p_count);
        v_n := v_n + 1;
      end if;
    end loop;
  end if;

  update stock_counts
     set status = 'closed', closed_by = auth.uid(), closed_at = now(), cakupan = v_cakupan
   where id = p_count;
  if not found then raise exception 'Tidak tersimpan — kamu tidak punya wewenang di outlet ini.'; end if;

  return v_n;
end;
$$;

revoke all on function tutup_opname(uuid, text) from public;
grant execute on function tutup_opname(uuid, text) to authenticated;

comment on function tutup_opname(uuid, text) is
  'Tutup sesi opname. menyeluruh (bawaan): hitungan disesuaikan DAN bahan yang tidak dihitung dianggap habis (0182). parsial: hanya yang dihitung disesuaikan, sisanya tidak disentuh (0200).';

-- ---------------------------------------------------------
-- Pratinjau menyebut KEDUA akibatnya
--
-- Dialognya kini punya dua tombol, jadi angka yang dibutuhkan juga dua: berapa
-- yang akan berubah kalau parsial, dan berapa tambahan yang akan dinolkan
-- kalau menyeluruh. Satu angka saja membuat salah satu tombol jadi pilihan
-- yang diambil tanpa tahu akibatnya.
-- ---------------------------------------------------------
create or replace function pratinjau_tutup_opname(p_count uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bu uuid;
  v_outlet uuid;
  v_status text;
  v_dihitung int;
  v_berselisih int;
  v_nol int;
  v_nama text[];
begin
  select business_unit_id, outlet_id, status into v_bu, v_outlet, v_status
    from stock_counts where id = p_count;
  if v_bu is null then raise exception 'Sesi opname tidak ditemukan.'; end if;
  if not has_outlet_scope(auth.uid(), v_outlet) then
    raise exception 'Kamu tidak punya akses ke outlet ini.';
  end if;

  select count(*) into v_dihitung from stock_count_items where count_id = p_count;

  -- Berapa yang BENAR-BENAR akan bergerak kalau parsial. Berbeda dari
  -- "berapa yang dihitung": bahan yang dihitung dan angkanya ternyata sama
  -- dengan sistem tidak menghasilkan pergerakan apa pun, dan menyebutnya
  -- sebagai "akan disesuaikan" membuat tombolnya menjanjikan lebih daripada
  -- yang akan terjadi.
  select count(*) into v_berselisih
    from stock_count_items
   where count_id = p_count and counted_qty - system_qty <> 0;

  -- Yang akan dinolkan: bahan aktif BU ini yang tidak punya baris hitungan DAN
  -- stok sistemnya bukan nol. Yang stoknya sudah nol tidak menghasilkan
  -- pergerakan apa pun, jadi menyebutnya di dialog hanya membesarkan angka
  -- yang menakutkan tanpa menambah keterangan.
  select count(*), (array_agg(nama order by nama))[1:10]
    into v_nol, v_nama
    from (
      select p.name as nama,
             (select coalesce(sum(sm.qty_delta), 0) from stock_movements sm
               where sm.outlet_id = v_outlet and sm.product_id = p.id) as sistem
        from products p
       where p.business_unit_id = v_bu
         and coalesce(p.is_active, true)
         and p.product_type <> 'finished'
         and not exists (select 1 from stock_count_items i where i.count_id = p_count and i.product_id = p.id)
    ) x
   where x.sistem <> 0;

  return jsonb_build_object(
    'status', v_status,
    'dihitung', coalesce(v_dihitung, 0),
    'berselisih', coalesce(v_berselisih, 0),
    'akan_dinolkan', coalesce(v_nol, 0),
    'contoh', coalesce(to_jsonb(v_nama), '[]'::jsonb)
  );
end;
$$;

revoke all on function pratinjau_tutup_opname(uuid) from public;
grant execute on function pratinjau_tutup_opname(uuid) to authenticated;

comment on function pratinjau_tutup_opname(uuid) is
  'Akibat kedua pilihan penutupan: berapa yang berselisih (parsial) dan berapa yang akan dianggap habis (menyeluruh). Tidak mengubah apa pun.';

notify pgrst, 'reload schema';
