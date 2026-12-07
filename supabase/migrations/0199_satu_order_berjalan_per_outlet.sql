-- =========================================================
-- Berjaya Hub OMS — 0199
-- SATU ORDER BERJALAN PER OUTLET-CK-JENIS
--
--   "apakah outlet bisa membuat lebih dari 1 draft order apabila berbeda hari
--    padahal draft order sebelumnya belum diproses oleh CK? … CK akan
--    kebingungan memproses banyak nomor order … jika tgl 5 ada order, tgl 6 CK
--    prepare, tgl 7 pengiriman, maka bila di tanggal 6 masih ada order baru
--    masuk maka prepare nya CK akan kacau"
--
-- =========================================================
-- BISA. DAN KUNCINYA MEMANG LEPAS TEPAT SAAT DIPERLUKAN.
-- =========================================================
--
-- Jaminan 0111 (dan 0197) hanya mengikat status 'draft':
--
--     unique (from_outlet_id, to_outlet_id, jenis) where status = 'draft'
--
-- Begitu outlet menekan "Kirim ke CK", statusnya pindah ke 'open' dan baris
-- itu KELUAR dari indeks parsial. Detik itu juga outlet boleh membuat draft
-- baru — dan besoknya mengirimkannya sebagai nomor kedua, tepat saat CK sedang
-- menyiapkan yang pertama.
--
-- Ordernya sendiri baru jadi 'fulfilled' saat SURAT JALANNYA DIKIRIM (0103),
-- jadi sepanjang siklus "order tgl 5 → prepare tgl 6 → kirim tgl 7" ia
-- berstatus 'open' selama tiga hari. Persis jendela yang dipakai order kedua
-- untuk masuk.
--
-- =========================================================
-- KENAPA TRIGGER, BUKAN SEKADAR MEMPERLEBAR INDEKS UNIKNYA
-- =========================================================
--
-- Yang paling rapi secara bentuk adalah:
--
--     unique (from_outlet_id, to_outlet_id, jenis)
--       where status in ('draft', 'open')
--
-- dan itu TIDAK BISA dipasang di database ini. Datanya sudah memuat
-- pelanggarannya: satu outlet dengan dua order 'open' sekaligus (OR-261205 dan
-- OR-261206) — keadaan yang memang sah sampai sekarang. `create unique index`
-- akan gagal, migrationnya berhenti separuh, dan satu-satunya jalan keluar
-- adalah menghapus atau mengubah data produksi orang lain diam-diam.
--
-- Trigger menolak yang BARU tanpa menyentuh yang lama. Pelanggaran yang sudah
-- terlanjur ada selesai dengan sendirinya begitu surat jalannya dikirim, dan
-- sesudah itu aturannya berlaku penuh. Indeks parsial 0197 TETAP DIPASANG —
-- ia menjaga lapisan "dua draft sekaligus" di tingkat yang paling dalam.
--
-- Jalur yang ditutup ada DUA, dan keduanya perlu:
--
--   INSERT draft baru  -> ditolak kalau ada order berjalan
--   UPDATE draft->open -> ditolak juga, untuk draft yang SUDAH TERLANJUR ada
--                         sebelum migration ini (ia sah dibuat, tapi tidak
--                         boleh berangkat jadi nomor kedua)
--
-- Tanpa yang kedua, setiap draft yang sudah menggantung hari ini tetap akan
-- mendarat di meja CK sebagai nomor kedua, dan aturannya baru benar-benar
-- berlaku entah kapan.

-- ---------------------------------------------------------
-- 0. Kalimat penolakannya — SATU sumber, dipakai dua pemanggil
--
-- Ia muncul di dua tempat (trigger, dan pemeriksaan awal di
-- `buat_atau_ambil_draft_order`), dan dua salinan kalimat yang sama adalah
-- cara paling pasti salah satunya tertinggal saat yang lain diperbaiki. Yang
-- tertinggal akan terbaca benar oleh siapa pun yang kebetulan tidak melihat
-- yang satunya.
--
-- ============ PESANNYA MENYEBUT JALAN KELUARNYA ============
--
-- Penolakan yang hanya berbunyi "tidak boleh" berakhir jadi telepon ke admin.
-- Yang dibutuhkan orang yang sedang memegang daftar belanjaan adalah kalimat
-- berikutnya: tambahkan ke order yang itu, atau batalkan dulu.
-- ---------------------------------------------------------
create or replace function pesan_order_berjalan(p_lain stock_orders, p_outlet text, p_jenis text)
returns text
language sql
immutable
set search_path = public
as $$
  select case
    when p_lain.status = 'draft' then
      format('%s ke %s belum dikirim: draft %s masih terbuka. Buka draft itu dan tambahkan bahanmu ke sana — jangan buat nomor baru.',
             case when p_jenis = 'sayur' then 'Order Sayur' else 'Order' end,
             coalesce(p_outlet, 'CK'),
             coalesce(p_lain.code, '-'))
    else
      format('%s %s sudah dikirim ke %s pada %s dan belum selesai. Satu outlet hanya boleh punya SATU order berjalan per CK — kalau tidak, CK menyiapkan dua nomor sekaligus dan isinya tertukar. Tunggu surat jalannya dikirim, atau batalkan order %s itu dulu kalau memang mau disusun ulang.',
             case when p_jenis = 'sayur' then 'Order Sayur' else 'Order' end,
             coalesce(p_lain.code, '-'),
             coalesce(p_outlet, 'CK'),
             coalesce(to_char(p_lain.sent_at at time zone 'Asia/Jakarta', 'DD Mon YYYY HH24:MI'), '-'),
             coalesce(p_lain.code, '-'))
  end;
$$;

-- ---------------------------------------------------------
-- 1. Penjaganya
-- ---------------------------------------------------------
create or replace function tolak_order_berjalan_ganda()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lain stock_orders%rowtype;
  v_outlet text;
  v_jenis text := coalesce(new.jenis, 'reguler');
begin
  -- Yang diperiksa hanya baris yang MASUK ke keadaan belum-selesai.
  if new.status not in ('draft', 'open') then
    return new;
  end if;
  -- Menyunting isi order yang statusnya tidak berubah tidak diperiksa: tanpa
  -- ini, setiap penyimpanan di draft yang sah akan ditolak oleh keberadaan
  -- dirinya sendiri di langkah berikutnya.
  if tg_op = 'UPDATE' and old.status = new.status then
    return new;
  end if;

  select * into v_lain
    from stock_orders o
   where o.from_outlet_id = new.from_outlet_id
     and o.to_outlet_id = new.to_outlet_id
     and coalesce(o.jenis, 'reguler') = v_jenis
     and o.status in ('draft', 'open')
     and o.id <> new.id
   order by o.created_at
   limit 1;

  if v_lain.id is null then
    return new;
  end if;

  select name into v_outlet from outlets where id = new.to_outlet_id;

  raise exception '%', pesan_order_berjalan(v_lain, v_outlet, v_jenis);
end;
$$;

drop trigger if exists trg_tolak_order_berjalan_ganda on stock_orders;
create trigger trg_tolak_order_berjalan_ganda
  before insert or update of status on stock_orders
  for each row execute function tolak_order_berjalan_ganda();

comment on function tolak_order_berjalan_ganda() is
  'Satu order BERJALAN (draft atau open) per outlet-CK-jenis (0199). Menutup celah 0111: kunci lamanya lepas begitu status pindah ke open, padahal order baru jadi selesai saat surat jalannya dikirim.';

-- ---------------------------------------------------------
-- 2. Pesannya juga lahir di jalur yang biasa dipakai
--
-- Trigger di atas sudah cukup untuk menjaga datanya. Tapi galat yang datang
-- dari trigger muncul sesudah seluruh pemeriksaan lain lewat, dan bunyinya
-- benar tapi tempatnya terlambat: `buat_atau_ambil_draft_order` sudah sempat
-- memilih nomor, menyiapkan barisnya, lalu dibatalkan di langkah terakhir.
--
-- Diperiksa lebih awal di sini supaya pesannya datang dari tempat yang sama
-- dengan penolakan-penolakan lain di fungsi ini, dan supaya tes bisa
-- membedakan "ditolak karena aturannya" dari "ditolak karena kebetulan ada
-- bentrokan indeks".
-- ---------------------------------------------------------
do $$ begin
  if to_regprocedure('buat_atau_ambil_draft_order(uuid, uuid, text)') is null then
    raise exception 'Migration 0197 belum dijalankan. Jalankan 0197_order_sayur_jalur_supplier.sql dulu, baru 0199 ini.';
  end if;
end $$;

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
  v_buka stock_orders%rowtype;
  v_outlet text;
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

  -- DRAFT YANG SUDAH ADA DIKEMBALIKAN — tetap, seperti 0111.
  select id into v_id from stock_orders
   where from_outlet_id = p_from and to_outlet_id = p_to and status = 'draft' and jenis = v_jenis;
  if v_id is not null then return v_id; end if;

  -- ============ ORDER YANG MASIH BERJALAN MENUTUP YANG BARU (0199) ============
  --
  -- Dipasang SESUDAH pencarian draft di atas, bukan sebelumnya: kalau
  -- urutannya dibalik, membuka draft sendiri yang sudah ada akan ditolak oleh
  -- keberadaan draft itu sendiri.
  select * into v_buka from stock_orders
   where from_outlet_id = p_from and to_outlet_id = p_to
     and coalesce(jenis, 'reguler') = v_jenis and status = 'open'
   order by created_at
   limit 1;
  if v_buka.id is not null then
    select name into v_outlet from outlets where id = p_to;
    raise exception '%', pesan_order_berjalan(v_buka, v_outlet, v_jenis);
  end if;

  insert into stock_orders(id, code, business_unit_id, from_outlet_id, to_outlet_id, status, jenis, created_by)
    values (v_new,
            case when v_jenis = 'sayur' then 'SY-' else 'OR-' end
              || to_char((now() at time zone 'Asia/Jakarta'), 'YYMMDD') || '-' || upper(substr(v_new::text, 1, 4)),
            v_bu, p_from, p_to, 'draft', v_jenis, v_uid);
  return v_new;
end;
$$;

revoke all on function buat_atau_ambil_draft_order(uuid, uuid, text) from public;
grant execute on function buat_atau_ambil_draft_order(uuid, uuid, text) to authenticated;

comment on function buat_atau_ambil_draft_order(uuid, uuid, text) is
  'Ambil draft order yang sedang terbuka untuk pasangan outlet-CK-jenis ini, atau buat kalau belum ada. Ditolak kalau masih ada order BERJALAN (sudah dikirim, surat jalannya belum berangkat) — 0199.';

-- ---------------------------------------------------------
-- 3. Yang sudah terlanjur dobel disebutkan, bukan dibereskan diam-diam
--
-- Migration ini TIDAK menyentuh data yang ada. Tapi membiarkannya lewat tanpa
-- sepatah kata berarti orang yang menjalankannya tidak pernah tahu bahwa
-- aturan barunya belum berlaku penuh di beberapa outlet — dan akan heran saat
-- CK masih menerima dua nomor minggu depan.
-- ---------------------------------------------------------
do $$
declare
  r record;
  v_n int := 0;
begin
  for r in
    select o.from_outlet_id, o.to_outlet_id, coalesce(o.jenis, 'reguler') as jenis,
           count(*) as n, string_agg(o.code, ', ' order by o.created_at) as kode
      from stock_orders o
     where o.status in ('draft', 'open')
     group by 1, 2, 3
    having count(*) > 1
  loop
    v_n := v_n + 1;
    raise notice '0199: % order berjalan sekaligus (%) untuk satu pasangan outlet-CK-jenis "%". Dibiarkan apa adanya; selesai sendiri begitu surat jalannya dikirim. Order BARU sudah ditolak sejak sekarang.',
      r.n, r.kode, r.jenis;
  end loop;
  if v_n = 0 then
    raise notice '0199: tidak ada order berjalan yang dobel. Aturannya berlaku penuh sejak sekarang.';
  end if;
end $$;

notify pgrst, 'reload schema';
