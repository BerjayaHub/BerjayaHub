-- =========================================================
-- Berjaya Hub OMS — 0203
-- ALIHKAN SESI BERJALAN KE TUGAS LUAR
--
--   "jika staff absen di outlet, lalu keluar untuk tugas luar, dia masih bisa
--    absen clock out diluar?"
--
-- =========================================================
-- TIDAK BISA, DAN AKIBATNYA BUKAN SEKADAR MEREPOTKAN
-- =========================================================
--
-- Tugas Luar melewati geofence sepenuhnya (`is_storing` -> gerbangnya
-- dilewati), tapi ia HANYA bisa dinyalakan saat clock in: dialognya muncul
-- ketika GPS tidak menemukan satu pun outlet di sekitar. Begitu sesinya
-- berjalan sebagai presensi biasa, tidak ada jalan mengubahnya.
--
-- Jadi urutan yang paling lazim justru yang tidak terlayani: masuk pagi di
-- outlet, jam tiga disuruh mengantar, selesai jam enam di tempat customer.
-- Tombol Clock Out-nya ada, dan ditolak.
--
-- Yang terjadi kemudian: sesinya menggantung sampai `tutup_presensi_tertinggal`
-- menutupnya dengan "Lupa clock out — ditutup setelah jam kerja standar N jam"
-- (0196). Jam pulang yang sebenarnya hilang, dan di laporan SDM ia terbaca
-- sebagai KELALAIAN — padahal orangnya justru sedang bekerja.
--
-- =========================================================
-- YANG SEBENARNYA DIJAGA GERBANG ITU: LAYAR, BUKAN DATA
-- =========================================================
--
-- Perlu ditulis terus terang supaya migration ini tidak disalahpahami sebagai
-- "membuka kunci". Clock out adalah `update` biasa pada `attendance_records`,
-- dan policy `attendance_update_own` (0003) hanya memeriksa
-- `user_id = auth.uid()` — TIDAK ada pemeriksaan lokasi di database.
-- Geofence clock out seluruhnya hidup di `pastikanDiAreaPresensi()` di layar.
--
-- (Clock IN berbeda: `attendance_insert_own` (0006) menegakkan
-- `is_within_outlet_geofence` di database.)
--
-- Jadi yang ditambahkan di sini bukan lubang baru. Yang ditambahkan adalah
-- JALAN RESMI YANG TERCATAT untuk sesuatu yang hari ini terpaksa diselesaikan
-- dengan cara yang tidak tercatat sama sekali — dan jalan itu menuntut
-- keterangan, menghormati OTP, serta meninggalkan jejak bahwa pengalihannya
-- terjadi di tengah sesi.

alter table attendance_records add column if not exists tugas_luar_dialihkan_at timestamptz;
alter table attendance_records add column if not exists tugas_luar_dialihkan_by uuid references user_profiles(id) on delete set null;

comment on column attendance_records.tugas_luar_dialihkan_at is
  'Diisi kalau sesinya DIMULAI sebagai presensi biasa di outlet lalu dialihkan ke Tugas Luar di tengah jalan (0203). Null = sesinya memang dimulai sebagai Tugas Luar, atau bukan tugas luar sama sekali.';

-- ============ KENAPA JEJAKNYA PERLU KOLOM SENDIRI ============
--
-- `is_storing = true` saja tidak bisa membedakan dua hal yang berbeda artinya:
--
--   dimulai sebagai tugas luar  -> seharian di luar
--   dialihkan di tengah sesi    -> separuh hari di outlet, separuh di luar
--
-- Perbedaan itu menentukan penilaian orang yang memeriksa, dan ia TIDAK bisa
-- disimpulkan dari kolom lain. Tanpa penanda ini keduanya terlihat identik di
-- rekap, dan yang kedua akan dibaca seolah orangnya tidak pernah di outlet.
--
-- CATATAN YANG TIDAK DIUBAH DI SINI, DAN SENGAJA DISEBUT:
-- `storing_bonus_amount` dibayar per sesi berdasarkan `is_storing` saja
-- (nbm.service.js). Sesi yang dialihkan karenanya menerima bonus penuh, sama
-- dengan yang seharian di luar. Itu bisa benar (bonusnya untuk transport &
-- makan di perjalanan) dan bisa tidak — tapi keputusannya milik yang punya
-- usaha, bukan milik migration ini. Yang disediakan di sini adalah DATA untuk
-- memutuskannya; perubahan aturan bonusnya, kalau diinginkan, berdiri sendiri.

create or replace function alihkan_ke_tugas_luar(
  p_sesi uuid,
  p_alasan text,
  p_otp_code_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  r attendance_records%rowtype;
  v_mode text;
  v_alasan text := btrim(coalesce(p_alasan, ''));
begin
  if v_uid is null then raise exception 'Harus login'; end if;

  select * into r from attendance_records where id = p_sesi;
  if r.id is null then raise exception 'Sesi presensi tidak ditemukan.'; end if;

  -- MILIK SENDIRI SAJA. Admin yang hendak membetulkan presensi orang lain
  -- punya jalurnya sendiri (koreksi presensi), yang meninggalkan jejak
  -- berbeda — dan memang harus berbeda: yang satu pernyataan orangnya
  -- sendiri, yang satu keputusan admin.
  if r.user_id <> v_uid then
    raise exception 'Kamu hanya bisa mengalihkan presensimu sendiri.';
  end if;

  -- SESI YANG SUDAH DITUTUP TIDAK BISA DIALIHKAN.
  --
  -- Kalau boleh, ia jadi jalan memutihkan presensi yang sudah selesai:
  -- clock out di outlet, lalu ditandai tugas luar sesudahnya — lengkap dengan
  -- bonusnya. Yang terlanjur tertutup diperbaiki admin, bukan oleh yang
  -- bersangkutan.
  if r.clock_out_at is not null then
    raise exception 'Sesi ini sudah di-clock out. Minta admin memperbaikinya lewat koreksi presensi.';
  end if;

  if r.is_storing then
    raise exception 'Sesi ini memang sudah bertanda Tugas Luar.';
  end if;

  if length(v_alasan) < 5 then
    raise exception 'Tulis keterangan tugas luarnya — mis. "antar pesanan ke customer di Serpong".';
  end if;

  -- ============ GERBANGNYA SAMA DENGAN SAAT CLOCK IN ============
  --
  -- Dibaca dari setelan BU yang sudah ada, bukan aturan baru. Dua jalur
  -- menuju keadaan yang sama (`is_storing = true`) tidak boleh punya syarat
  -- yang berbeda — yang longgar akan jadi satu-satunya yang dipakai.
  select exit_task_mode into v_mode from business_units where id = r.business_unit_id;

  if coalesce(v_mode, 'storing') = 'otp' then
    if p_otp_code_id is null then
      raise exception 'BU ini menuntut kode OTP dari admin untuk Tugas Luar. Minta kodenya dulu.';
    end if;
    -- Bentuk pemeriksaan yang sama persis dengan policy `attendance_insert_own`
    -- (0006): kode milik BU itu, ditebus oleh orang ini, dan baru saja.
    -- Menyalinnya di sini disengaja — RPC ini `security definer`, jadi policy
    -- itu tidak ikut berjalan.
    if not exists (
      select 1 from exit_task_otp_codes c
       where c.id = p_otp_code_id
         and c.business_unit_id = r.business_unit_id
         and c.used_by = v_uid
         and c.used_at is not null
         and c.used_at > now() - interval '30 minutes'
    ) then
      raise exception 'Kode OTP tidak sah, bukan milikmu, atau sudah lewat 30 menit. Minta kode baru ke admin.';
    end if;
  end if;

  update attendance_records
     set is_storing = true,
         exit_method = case when coalesce(v_mode, 'storing') = 'otp' then 'otp' else 'storing' end,
         exit_reason = v_alasan,
         exit_otp_code_id = case when coalesce(v_mode, 'storing') = 'otp' then p_otp_code_id else null end,
         tugas_luar_dialihkan_at = now(),
         tugas_luar_dialihkan_by = v_uid
   where id = p_sesi
     -- Diulang di klausa where, bukan cuma diperiksa di atas: dua ketukan
     -- beruntun dari HP yang lambat akan sama-sama lolos pemeriksaan pertama.
     and user_id = v_uid
     and clock_out_at is null
     and is_storing = false;

  if not found then
    raise exception 'Sesinya baru saja berubah — muat ulang layarnya, lalu coba lagi.';
  end if;

  return jsonb_build_object(
    'dialihkan', true,
    'metode', case when coalesce(v_mode, 'storing') = 'otp' then 'otp' else 'storing' end,
    'alasan', v_alasan
  );
end;
$$;

revoke all on function alihkan_ke_tugas_luar(uuid, text, uuid) from public;
grant execute on function alihkan_ke_tugas_luar(uuid, text, uuid) to authenticated;

comment on function alihkan_ke_tugas_luar(uuid, text, uuid) is
  'Alihkan sesi presensi yang SEDANG BERJALAN ke Tugas Luar (0203), supaya clock out bisa dilakukan dari luar area outlet. Hanya sesi sendiri yang belum ditutup; keterangan wajib; OTP mengikuti exit_task_mode BU. Meninggalkan jejak tugas_luar_dialihkan_at/by.';

notify pgrst, 'reload schema';
