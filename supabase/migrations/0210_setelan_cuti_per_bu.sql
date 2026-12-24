-- =========================================================
-- Berjaya Hub OMS — 0210
-- Setelan cuti per BU: sumber jatah (per orang / ikut BU) dan
-- apakah sisa cuti boleh minus.
--
-- ============ YANG SUDAH ADA DAN TIDAK PERLU DIBUAT ============
--
-- "Reset jatah tiap tahun" TIDAK dibuat di sini, karena sudah terjadi dengan
-- sendirinya sejak 0014. Sisa cuti tidak pernah disimpan di mana pun: yang
-- tersimpan hanya `leave_entitlements.quota_days`, dan pemakaiannya dihitung
-- ULANG dari cuti berstatus `approved` yang tanggal mulainya ada di tahun
-- berjalan. Begitu tahun berganti, pembilangnya kosong lagi.
--
-- Menambahkan proses reset tahunan di atas rancangan itu justru berbahaya: ia
-- akan jadi sumber kebenaran KEDUA untuk angka yang sama, dan dua sumber yang
-- menghitung hal yang sama selalu menyimpang pada akhirnya — biasanya pada
-- bulan yang paling sibuk.
--
-- ============ YANG BENAR-BENAR BARU ============
--
-- 1. `leave_quota_mode` — dari mana angka jatah diambil.
--      'per_orang'  (bawaan, perilaku lama): hanya dari leave_entitlements.
--      'ikut_bu'   : leave_types.default_quota jadi jatah dasar untuk SEMUA
--                    staff; angka per orang tetap menang kalau diisi.
--
--    Yang per orang tetap menang, bukan diabaikan, karena pengecualian itu
--    nyata: staff dengan masa kerja lebih panjang, atau perjanjian kerja yang
--    berbeda. Mode yang memaksa semuanya seragam akan membuat angka yang benar
--    dihapus demi keseragaman yang tidak pernah diminta siapa pun.
--
-- 2. `leave_allow_negative` — bawaannya `true`, yaitu PERILAKU LAMA.
--
--    Bawaan `true` disengaja. Kalau defaultnya `false`, migrasi ini akan
--    diam-diam mengubah aturan untuk seluruh BU yang ada pada hari ia
--    dijalankan — termasuk BU yang jatahnya memang belum rapi — dan yang
--    terjadi berikutnya adalah tombol Setujui menolak dengan alasan yang
--    terdengar seperti kerusakan. Penegakan baru berlaku setelah ada yang
--    MEMUTUSKAN menyalakannya.
-- =========================================================

alter table business_units
  add column if not exists leave_quota_mode text not null default 'per_orang';

alter table business_units
  add column if not exists leave_allow_negative boolean not null default true;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'business_units_leave_quota_mode_chk'
  ) then
    alter table business_units
      add constraint business_units_leave_quota_mode_chk
      check (leave_quota_mode in ('per_orang', 'ikut_bu'));
  end if;
end $$;

comment on column business_units.leave_quota_mode is
  'Sumber angka jatah cuti: per_orang (hanya leave_entitlements) atau ikut_bu (leave_types.default_quota sebagai dasar, per orang tetap menang).';
comment on column business_units.leave_allow_negative is
  'true = sisa cuti boleh minus (perilaku lama). false = setujui_cuti menolak persetujuan yang membuat sisa minus.';

-- ---------------------------------------------------------
-- JATAH EFEKTIF — satu definisi, dipakai server dan layar.
--
-- `null` berarti TANPA BATAS, dan itu berbeda dari nol. Dua-duanya harus tetap
-- bisa dibedakan sampai ke ujung: kalau `null` dilebur jadi 0, staff yang
-- jatahnya memang belum pernah diatur siapa pun akan ditolak mengajukan cuti
-- dengan alasan "jatah habis" — penolakan yang terlihat sah dan tidak ada yang
-- bisa menjelaskannya.
-- ---------------------------------------------------------
create or replace function jatah_cuti_efektif(p_user uuid, p_type uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select case
           -- Angka per orang selalu menang kalau diisi, apa pun modenya.
           when e.quota_days is not null then e.quota_days
           -- Mode BU: default jenis cuti jadi jatah dasar.
           when bu.leave_quota_mode = 'ikut_bu' and t.deducts_quota then t.default_quota
           else null
         end
    from leave_types t
    join business_units bu on bu.id = t.business_unit_id
    left join leave_entitlements e
           on e.leave_type_id = t.id and e.user_id = p_user
   where t.id = p_type;
$$;

revoke all on function jatah_cuti_efektif(uuid, uuid) from public;
grant execute on function jatah_cuti_efektif(uuid, uuid) to authenticated;

comment on function jatah_cuti_efektif(uuid, uuid) is
  'Jatah cuti yang BERLAKU untuk satu staff pada satu jenis. null = tanpa batas (bukan nol). Per orang menang; mode ikut_bu memakai leave_types.default_quota sebagai dasar.';

-- ---------------------------------------------------------
-- SETELAN DIUBAH LEWAT RPC, bukan UPDATE langsung.
--
-- Alasannya sama dengan `atur_kanal` (0204): `business_units` memuat kolom yang
-- tidak boleh disentuh admin BU (mis. kepemilikan), jadi membuka UPDATE ke
-- tabelnya berarti mengandalkan daftar kolom di sisi layar sebagai pengaman —
-- dan daftar itu tidak pernah ikut diperbarui saat kolom baru ditambahkan.
-- ---------------------------------------------------------
create or replace function atur_setelan_cuti(
  p_bu uuid,
  p_mode text,
  p_boleh_minus boolean
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_bu_admin(auth.uid(), p_bu) then
    raise exception 'Kamu tidak berwenang mengubah setelan cuti BU ini.';
  end if;
  if p_mode not in ('per_orang', 'ikut_bu') then
    raise exception 'Mode jatah cuti tidak dikenali.';
  end if;

  update business_units
     set leave_quota_mode = p_mode,
         leave_allow_negative = coalesce(p_boleh_minus, true)
   where id = p_bu;
end $$;

revoke all on function atur_setelan_cuti(uuid, text, boolean) from public;
grant execute on function atur_setelan_cuti(uuid, text, boolean) to authenticated;

-- ---------------------------------------------------------
-- PENJAGA "SISA TIDAK BOLEH MINUS".
--
-- Ditegakkan di `setujui_cuti`, BUKAN di layar. Layar yang ter-cache di HP
-- admin bisa tertinggal berminggu-minggu, dan penjaga yang hanya ada di sana
-- berarti aturannya berlaku untuk sebagian orang saja — tanpa ada yang tahu
-- siapa.
--
-- TIDAK ditegakkan di `revisi_cuti` (0178), dan itu disengaja. Jalur revisi
-- memang jalur koreksi: ia dipakai justru ketika keadaan nyata tidak cocok
-- dengan aturan, dan ganti ruginya sudah berupa alasan wajib + jejak
-- perevisinya. Menutupnya berarti kesalahan input yang membuat sisa minus
-- tidak akan pernah bisa dibetulkan.
--
-- Seluruh isi fungsi 0117 disalin apa adanya; yang ditambahkan hanya blok
-- pemeriksaan jatah. Menyalin ulang memang membosankan, tetapi `create or
-- replace` mengganti seluruh badan fungsi — menuliskan sebagiannya saja akan
-- MENGHAPUS aturan tanggal "hanya boleh dipersempit" tanpa satu pun galat.
-- ---------------------------------------------------------
create or replace function setujui_cuti(
  p_id uuid,
  p_status text,
  p_note text default null,
  p_start date default null,
  p_end date default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_r leave_requests%rowtype;
  v_uid uuid := auth.uid();
  v_start date;
  v_end date;
  v_hari numeric;
  v_jatah numeric;
  v_terpakai numeric;
  v_potong boolean;
  v_boleh_minus boolean;
  v_nama text;
begin
  select * into v_r from leave_requests where id = p_id;
  if v_r.id is null then raise exception 'Pengajuan cuti tidak ditemukan.'; end if;

  if p_status not in ('approved', 'rejected') then
    raise exception 'Status hanya boleh approved atau rejected.';
  end if;

  if not (
    (v_r.outlet_id is not null and is_admin_of_outlet(v_uid, v_r.outlet_id))
    or (v_r.outlet_id is null and is_bu_admin(v_uid, v_r.business_unit_id))
  ) then
    raise exception 'Kamu tidak berwenang memproses pengajuan cuti ini.';
  end if;

  if v_r.status <> 'pending' then
    raise exception 'Pengajuan ini sudah diproses (status: %).', v_r.status;
  end if;

  if p_status = 'rejected' then
    v_start := v_r.start_date;
    v_end := v_r.end_date;
  else
    v_start := coalesce(p_start, v_r.start_date);
    v_end := coalesce(p_end, v_r.end_date);

    if v_end < v_start then
      raise exception 'Tanggal selesai tidak boleh sebelum tanggal mulai.';
    end if;

    if v_start < v_r.start_date or v_end > v_r.end_date then
      raise exception
        'Tanggal yang disetujui harus di dalam rentang yang diajukan (% s/d %). Kalau tanggalnya harus digeser keluar, tolak pengajuannya dan minta staff mengajukan ulang.',
        to_char(v_r.start_date, 'DD Mon YYYY'), to_char(v_r.end_date, 'DD Mon YYYY');
    end if;

    -- ------------------------------------------------------
    -- JATAH DIPERIKSA SETELAH tanggalnya ditetapkan.
    --
    -- Urutannya menentukan: admin yang mempersempit cuti 5 hari jadi 2 hari
    -- justru sedang membuatnya MUAT di sisa jatah. Memeriksa dengan angka
    -- pengajuan aslinya akan menolak persetujuan yang sebenarnya sah.
    -- ------------------------------------------------------
    select bu.leave_allow_negative into v_boleh_minus
      from business_units bu where bu.id = v_r.business_unit_id;

    select t.deducts_quota, t.name into v_potong, v_nama
      from leave_types t where t.id = v_r.leave_type_id;

    if coalesce(v_boleh_minus, true) = false and coalesce(v_potong, false) then
      v_jatah := jatah_cuti_efektif(v_r.user_id, v_r.leave_type_id);

      -- Jatah `null` = tanpa batas. Tidak ada yang bisa dilampaui, jadi tidak
      -- ada yang perlu ditolak — lihat catatan di `jatah_cuti_efektif`.
      if v_jatah is not null then
        v_hari := (v_end - v_start) + 1;

        -- Tahunnya diambil dari TANGGAL MULAI, sama dengan cara layar
        -- menghitungnya (`sisa-cuti.js`). Dua cara berbeda memilih tahun akan
        -- membuat angka di layar admin berbeda dengan angka yang dipakai
        -- penjaga ini — dan yang terlihat adalah tombol Setujui menolak
        -- padahal sisanya jelas-jelas cukup.
        select coalesce(sum(lr.day_count), 0) into v_terpakai
          from leave_requests lr
         where lr.user_id = v_r.user_id
           and lr.leave_type_id = v_r.leave_type_id
           and lr.status = 'approved'
           and extract(year from lr.start_date) = extract(year from v_start);

        if v_terpakai + v_hari > v_jatah then
          raise exception
            'Jatah % tidak cukup: sisa % hari, pengajuan ini % hari. Persempit tanggalnya, atau ubah setelan cuti BU kalau memang boleh minus.',
            coalesce(v_nama, 'cuti'), (v_jatah - v_terpakai), v_hari;
        end if;
      end if;
    end if;
  end if;

  update leave_requests
     set status = p_status,
         review_note = nullif(p_note, ''),
         reviewed_by = v_uid,
         reviewed_at = now(),
         start_date = v_start,
         end_date = v_end,
         -- Hari dihitung ULANG dari tanggal yang berlaku, tidak pernah dibawa
         -- dari pengajuannya. Angka hari yang tertinggal di nilai lama akan
         -- memotong jatah cuti sebesar yang TIDAK dipakai — dan salahnya tidak
         -- kelihatan karena baris tanggalnya sendiri sudah benar.
         day_count = (v_end - v_start) + 1,
         -- Jejaknya disalin HANYA kalau memang berubah, dan hanya sekali.
         -- Menyalin selalu akan mengisi kolom "diajukan" untuk pengajuan yang
         -- tidak pernah disentuh siapa pun, dan layar akan menulis
         -- "dipersempit oleh admin" pada persetujuan yang utuh.
         start_date_awal = case
           when v_start <> v_r.start_date or v_end <> v_r.end_date
           then coalesce(v_r.start_date_awal, v_r.start_date) else v_r.start_date_awal end,
         end_date_awal = case
           when v_start <> v_r.start_date or v_end <> v_r.end_date
           then coalesce(v_r.end_date_awal, v_r.end_date) else v_r.end_date_awal end,
         day_count_awal = case
           when v_start <> v_r.start_date or v_end <> v_r.end_date
           then coalesce(v_r.day_count_awal, v_r.day_count) else v_r.day_count_awal end
   where id = p_id;
end;
$$;

revoke all on function setujui_cuti(uuid, text, text, date, date) from public;
grant execute on function setujui_cuti(uuid, text, text, date, date) to authenticated;

comment on function setujui_cuti(uuid, text, text, date, date) is
  'Setujui/tolak cuti. Saat menyetujui, tanggalnya boleh DIPERSEMPIT (wajib di dalam rentang yang diajukan); day_count dihitung ulang dan tanggal aslinya disalin ke kolom *_awal. Sejak 0210: menolak persetujuan yang membuat sisa jatah minus kalau business_units.leave_allow_negative = false.';

notify pgrst, 'reload schema';
