-- =========================================================
-- Berjaya Hub OMS — 0202
-- HITUNG ULANG HARGA PADA PENJUALAN YANG SUDAH TERCATAT
--
--   "ini karena saya terlewat mengubah harga mulai 1 des di berjaya hub, jadi
--    ada selisih penjualan di pos esb dengan berjaya hub"
--
-- =========================================================
-- KENAPA INI TIDAK OTOMATIS, DAN TIDAK BOLEH OTOMATIS
-- =========================================================
--
-- Sejak 0099 harga DISALIN ke barisnya sendiri saat penjualan dicatat
-- (`sales.unit_price`), dan tidak pernah dibaca ulang. Itu aturan yang benar
-- dan harus tetap: tanpanya, menaikkan harga hari ini akan diam-diam menaikkan
-- omzet bulan lalu, dan tidak ada satu pun laporan yang bisa dipercaya lagi.
--
-- Tapi aturan itu punya satu kasus yang tidak terlayani: harga di master
-- memang SALAH saat penjualannya dicatat. Di kasir ESB pelanggan membayar
-- Rp12.000; di Berjaya Hub harganya belum diperbarui, jadi tersimpan Rp10.000.
-- Yang keliru bukan "harga berubah sesudahnya", melainkan "harga yang tercatat
-- tidak pernah benar".
--
-- Memperbaikinya adalah KOREKSI, bukan penulisan ulang sejarah — selama tiga
-- syarat ini dipenuhi, dan ketiganya ditegakkan di sini:
--
--   1. DIMINTA ORANG, tidak pernah berjalan sendiri. Tidak ada trigger, tidak
--      ada penjadwalan.
--   2. MENINGGALKAN JEJAK yang tidak bisa dihapus tanpa sengaja: harga saat
--      dicatat, siapa yang menghitung ulang, kapan, dan alasannya.
--   3. BISA DILIHAT SEBELUM TERJADI. Pratinjaunya memakai saringan yang sama
--      persis dengan yang menjalankan.
--
-- =========================================================
-- YANG TIDAK DISENTUH
-- =========================================================
--
--   * STOK. Harga tidak pernah menggerakkan stok — resep yang menggerakkannya,
--     dan jumlah terjualnya tidak berubah. Menyentuh stok di sini akan
--     memotong bahan dua kali untuk penjualan yang sama.
--   * JUMLAH TERJUAL. Yang dikoreksi harganya, bukan kejadiannya.
--   * HARGA SAAT DICATAT. Disimpan di `harga_saat_dicatat` dan TIDAK ditimpa
--     pada penghitungan ulang berikutnya — kalau ditimpa, menjalankan ini dua
--     kali menghapus satu-satunya bukti berapa angka aslinya.

alter table sales add column if not exists harga_saat_dicatat numeric;
alter table sales add column if not exists dihitung_ulang_at timestamptz;
alter table sales add column if not exists dihitung_ulang_by uuid references user_profiles(id) on delete set null;
alter table sales add column if not exists dihitung_ulang_alasan text;

comment on column sales.harga_saat_dicatat is
  'Harga yang tersimpan SAAT penjualan dicatat, sebelum penghitungan ulang pertama (0202). Null = belum pernah dihitung ulang. Tidak pernah ditimpa penghitungan berikutnya.';
comment on column sales.dihitung_ulang_alasan is
  'Kenapa harganya dihitung ulang. Wajib diisi — koreksi tanpa sebab tidak bisa dibedakan dari kekeliruan saat diperiksa berbulan-bulan kemudian.';

create index if not exists idx_sales_dihitung_ulang on sales(dihitung_ulang_at) where dihitung_ulang_at is not null;

-- ---------------------------------------------------------
-- SATU SARINGAN, DIPAKAI PRATINJAU DAN PELAKSANA
--
-- Dialog yang berkata "12 baris berubah" lalu mengubah 300 jauh lebih
-- berbahaya daripada dialog tanpa angka: yang membacanya menekan tombolnya
-- dengan yakin. Satu-satunya cara menjamin keduanya sama adalah membuat
-- keduanya membaca dari tempat yang sama.
-- ---------------------------------------------------------
create or replace function baris_hitung_ulang_harga(
  p_bu uuid,
  p_outlet uuid,
  p_dari date,
  p_sampai date
)
returns table (
  sale_id uuid,
  product_id uuid,
  nama text,
  sale_date date,
  qty numeric,
  harga_lama numeric,
  harga_baru numeric,
  omzet_lama numeric,
  omzet_baru numeric
)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, s.product_id, p.name, s.sale_date, s.qty,
         s.unit_price,
         (harga_outlet_aktif(s.outlet_id, s.product_id, s.sale_date)).selling_price,
         s.revenue,
         (harga_outlet_aktif(s.outlet_id, s.product_id, s.sale_date)).selling_price * s.qty
    from sales s
    join products p on p.id = s.product_id
   where s.business_unit_id = p_bu
     and (p_outlet is null or s.outlet_id = p_outlet)
     and s.sale_date between p_dari and p_sampai;
$$;

revoke all on function baris_hitung_ulang_harga(uuid, uuid, date, date) from public;
grant execute on function baris_hitung_ulang_harga(uuid, uuid, date, date) to authenticated;

-- ---------------------------------------------------------
-- PRATINJAU — tidak mengubah apa pun
-- ---------------------------------------------------------
create or replace function pratinjau_hitung_ulang_harga(
  p_bu uuid,
  p_outlet uuid,
  p_dari date,
  p_sampai date
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_total int := 0;
  v_berubah int := 0;
  v_tanpa_harga int := 0;
  v_lama numeric := 0;
  v_baru numeric := 0;
  v_contoh jsonb;
begin
  if not has_bu_scope(auth.uid(), p_bu) then
    raise exception 'Tidak berhak melihat penjualan BU ini.';
  end if;

  select count(*),
         count(*) filter (where harga_baru is not null and harga_baru <> harga_lama),
         count(*) filter (where harga_baru is null),
         coalesce(sum(omzet_lama) filter (where harga_baru is not null and harga_baru <> harga_lama), 0),
         coalesce(sum(omzet_baru) filter (where harga_baru is not null and harga_baru <> harga_lama), 0)
    into v_total, v_berubah, v_tanpa_harga, v_lama, v_baru
    from baris_hitung_ulang_harga(p_bu, p_outlet, p_dari, p_sampai);

  -- Sepuluh menu dengan selisih terbesar, bukan sepuluh baris pertama: yang
  -- perlu diperiksa orangnya sebelum menekan tombol adalah yang paling
  -- menggeser angka, bukan yang kebetulan paling awal tanggalnya.
  select coalesce(jsonb_agg(x), '[]'::jsonb) into v_contoh
    from (
      select nama,
             sum(qty) as qty,
             min(harga_lama) as harga_lama,
             min(harga_baru) as harga_baru,
             sum(omzet_baru - omzet_lama) as selisih
        from baris_hitung_ulang_harga(p_bu, p_outlet, p_dari, p_sampai)
       where harga_baru is not null and harga_baru <> harga_lama
       group by nama
       order by abs(sum(omzet_baru - omzet_lama)) desc
       limit 10
    ) x;

  return jsonb_build_object(
    'baris', v_total,
    'berubah', v_berubah,
    'tanpa_harga', v_tanpa_harga,
    'omzet_lama', v_lama,
    'omzet_baru', v_baru,
    'selisih', v_baru - v_lama,
    'contoh', v_contoh
  );
end;
$$;

revoke all on function pratinjau_hitung_ulang_harga(uuid, uuid, date, date) from public;
grant execute on function pratinjau_hitung_ulang_harga(uuid, uuid, date, date) to authenticated;

comment on function pratinjau_hitung_ulang_harga(uuid, uuid, date, date) is
  'Berapa baris & berapa rupiah yang akan berubah kalau harga dihitung ulang (0202). Tidak mengubah apa pun.';

-- ---------------------------------------------------------
-- PELAKSANANYA
-- ---------------------------------------------------------
create or replace function hitung_ulang_harga_penjualan(
  p_bu uuid,
  p_outlet uuid,
  p_dari date,
  p_sampai date,
  p_alasan text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_alasan text := btrim(coalesce(p_alasan, ''));
  v_n int := 0;
  v_lama numeric := 0;
  v_baru numeric := 0;
  v_tanpa_harga int := 0;
begin
  if v_uid is null then raise exception 'Harus login'; end if;
  if not is_bu_admin(v_uid, p_bu) then
    raise exception 'Hanya Admin BU atau Super Admin yang bisa menghitung ulang harga penjualan.';
  end if;
  if p_dari is null or p_sampai is null or p_dari > p_sampai then
    raise exception 'Rentang tanggalnya tidak masuk akal.';
  end if;
  -- Batas warasnya, bukan batas kebijakan: salah ketik tahun ("2025" alih-alih
  -- "2026") menghasilkan rentang ratusan hari, dan yang terjadi kemudian
  -- adalah seluruh omzet tahun lalu ikut dihitung ulang dalam satu tekanan.
  if p_sampai - p_dari > 366 then
    raise exception 'Rentangnya lebih dari setahun (% hari). Periksa lagi tanggalnya.', p_sampai - p_dari;
  end if;
  -- ALASAN WAJIB. Koreksi tanpa sebab tidak bisa dibedakan dari kekeliruan
  -- saat diperiksa berbulan-bulan kemudian — dan yang memeriksanya biasanya
  -- bukan orang yang menjalankannya.
  if length(v_alasan) < 10 then
    raise exception 'Tulis alasannya (minimal 10 huruf) — mis. "harga 1 Des telat diperbarui, disamakan dengan POS ESB".';
  end if;

  select count(*) into v_tanpa_harga
    from baris_hitung_ulang_harga(p_bu, p_outlet, p_dari, p_sampai)
   where harga_baru is null;

  with sasaran as (
    select sale_id, harga_baru, omzet_lama, omzet_baru
      from baris_hitung_ulang_harga(p_bu, p_outlet, p_dari, p_sampai)
     where harga_baru is not null and harga_baru <> harga_lama
  ), terubah as (
    update sales s
       set unit_price = t.harga_baru,
           revenue = t.harga_baru * s.qty,
           -- `coalesce` MENJAGA YANG PERTAMA. Dijalankan dua kali, kolom ini
           -- harus tetap memuat harga saat penjualannya dicatat — bukan harga
           -- hasil penghitungan ulang sebelumnya, yang sudah bukan bukti apa pun.
           harga_saat_dicatat = coalesce(s.harga_saat_dicatat, s.unit_price),
           dihitung_ulang_at = now(),
           dihitung_ulang_by = v_uid,
           dihitung_ulang_alasan = v_alasan
      from sasaran t
     where s.id = t.sale_id
    returning t.omzet_lama, t.omzet_baru
  )
  select count(*), coalesce(sum(omzet_lama), 0), coalesce(sum(omzet_baru), 0)
    into v_n, v_lama, v_baru
    from terubah;

  -- Ringkasan kiriman ikut disesuaikan. Kalau tidak, layar Staff App tetap
  -- menampilkan total lama untuk kiriman yang barisnya sudah berubah — dua
  -- angka untuk satu hal, dan yang salah justru yang lebih sering dilihat.
  update sales_submissions ss
     set total_revenue = x.omzet
    from (
      select submission_id, coalesce(sum(revenue), 0) as omzet
        from sales
       where submission_id is not null
         and business_unit_id = p_bu
         and (p_outlet is null or outlet_id = p_outlet)
         and sale_date between p_dari and p_sampai
       group by submission_id
    ) x
   where ss.id = x.submission_id;

  return jsonb_build_object(
    'diubah', v_n,
    'omzet_lama', v_lama,
    'omzet_baru', v_baru,
    'selisih', v_baru - v_lama,
    'tanpa_harga', v_tanpa_harga
  );
end;
$$;

revoke all on function hitung_ulang_harga_penjualan(uuid, uuid, date, date, text) from public;
grant execute on function hitung_ulang_harga_penjualan(uuid, uuid, date, date, text) to authenticated;

comment on function hitung_ulang_harga_penjualan(uuid, uuid, date, date, text) is
  'Hitung ulang unit_price & revenue penjualan yang sudah tercatat memakai harga yang BERLAKU pada tanggalnya (0202). Untuk kasus harga master telat diperbarui. Stok & jumlah terjual tidak disentuh; harga saat dicatat disimpan di harga_saat_dicatat.';

notify pgrst, 'reload schema';
