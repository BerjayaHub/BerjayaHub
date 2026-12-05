-- =========================================================
-- Berjaya Hub OMS — 0196
-- "⏱ otomatis" MENYEBUTKAN ANGKA & SETELAN MANA YANG DIPAKAI
--
--   "kenapa clock out otomatisnya berbeda, astried clock out otomatis setelah
--    8 jam, sedangkan iko permadi setelah 10 jam … apa karena beberapa orang
--    memiliki multi BU sedangkan yang lain hanya BU Admin saja?"
--
-- =========================================================
-- PERILAKUNYA BENAR. YANG TIDAK ADA: CARA MELIHAT KENAPA.
-- =========================================================
--
-- Bukan soal multi-BU, dan bukan soal orangnya. `tutup_presensi_tertinggal`
-- membaca `setelan_presensi(r.outlet_id)` — setelan OUTLET TEMPAT ORANGNYA
-- CLOCK IN. Outlet yang berbeda punya "jam kerja standar" yang berbeda, jadi
-- orang yang sama pun mendapat angka yang berbeda di dua outlet. Buktinya ada
-- di data yang dilaporkan: satu orang, dua hari berturut-turut, 8 jam di satu
-- outlet dan 10 jam di outlet lain.
--
-- Yang membuatnya terasa seperti bug adalah ini: tidak ada satu pun tempat di
-- layar yang menyebut ANGKA yang dipakai, atau DARI MANA angka itu datang.
-- Penandanya cuma berbunyi "⏱ otomatis", dan keterangan di balik hover-nya
-- cuma "ditutup setelah jam kerja standar" — tanpa menyebut berapa jam, dan
-- tanpa menyebut outlet mana setelannya.
--
-- Akibatnya orang membandingkan dua baris, melihat 8 vs 10, lalu membuka
-- layar Setelan yang kebetulan sedang terbuka — yang menampilkan BU LAIN
-- (outlet "Admin", 14 jam) — dan sampai pada dugaan yang masuk akal tapi
-- keliru: "mungkin karena multi BU".
--
-- Satu-satunya yang berubah di sini adalah KALIMATNYA. Jam keluarnya, pemicu,
-- dan seluruh aturannya persis sama dengan 0138.
--
-- Kalimat barunya menyebut tiga hal yang membuat pertanyaan itu terjawab
-- sendiri di barisnya:
--
--   "Lupa clock out — ditutup setelah jam kerja standar 8 jam (setelan outlet
--    Cibubur)"
--   "Lupa clock out — ditutup di jam pulang shift Pagi (15:00)"

create or replace function tutup_presensi_tertinggal()
returns table (istirahat_ditutup int, presensi_ditutup int)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_break int := 0;
  v_rec int := 0;
  r record;
  v_set record;
  v_shift record;
  v_tanggal date;
  v_keluar timestamptz;
  v_outlet_nama text;
  v_alasan text;
  -- Dipakai saat jam pulang shift ternyata mendahului jam masuk: jalurnya
  -- jatuh kembali ke jam kerja standar, dan kalimatnya harus ikut berubah —
  -- kalau tidak, barisnya mengaku "ditutup di jam pulang shift" padahal
  -- bukan, dan itu justru menyesatkan orang yang sedang menelusurinya.
  v_pakai_shift boolean;
begin
  -- (a) Istirahat yang lupa ditutup -> dianggap kembali 2 jam sesudah mulai.
  with sasaran as (
    select b.id
      from attendance_breaks b
      join attendance_records a on a.id = b.attendance_id
     where b.selesai_at is null
       and b.mulai_at + batas_istirahat() <= now()
       and (v_uid is null or has_bu_scope(v_uid, a.business_unit_id))
  )
  update attendance_breaks b
     set selesai_at = b.mulai_at + batas_istirahat(),
         otomatis = true
    from sasaran s
   where b.id = s.id;
  get diagnostics v_break = row_count;

  -- (b) Presensi yang menggantung.
  for r in
    select a.*
      from attendance_records a
     where a.clock_out_at is null
       and (v_uid is null or has_bu_scope(v_uid, a.business_unit_id))
  loop
    -- SETELAN OUTLET TEMPAT CLOCK IN, bukan outlet basis NBM-nya.
    --
    -- Sengaja: yang menentukan sepanjang apa satu hari kerja adalah tempat
    -- orangnya benar-benar bekerja hari itu. Outlet basis menentukan siapa
    -- yang MEMBAYAR (NBM), dan itu pertanyaan yang berbeda.
    select * into v_set from setelan_presensi(r.outlet_id);
    continue when r.clock_in_at + make_interval(hours => floor(v_set.auto_close_after_hours)::int,
                                                mins  => round((v_set.auto_close_after_hours - floor(v_set.auto_close_after_hours)) * 60)::int) > now();

    v_tanggal := (r.clock_in_at at time zone 'Asia/Jakarta')::date;

    select os.start_time, os.end_time, os.name into v_shift
      from shift_schedules ss
      join outlet_shifts os on os.id = ss.shift_id
     where ss.user_id = r.user_id
       and ss.outlet_id = r.outlet_id
       and ss.work_date = v_tanggal
       and not ss.is_off;

    if v_shift.end_time is not null then
      v_keluar := ((v_tanggal + case when v_shift.end_time <= v_shift.start_time then 1 else 0 end)
                   + v_shift.end_time) at time zone 'Asia/Jakarta';
      v_pakai_shift := true;
    else
      v_keluar := r.clock_in_at + make_interval(hours => floor(v_set.standard_work_hours)::int,
                                                mins  => round((v_set.standard_work_hours - floor(v_set.standard_work_hours)) * 60)::int);
      v_pakai_shift := false;
    end if;

    -- Jam keluar tidak boleh mendahului jam masuk (0138).
    if v_keluar <= r.clock_in_at then
      v_keluar := r.clock_in_at + make_interval(hours => floor(v_set.standard_work_hours)::int,
                                                mins  => round((v_set.standard_work_hours - floor(v_set.standard_work_hours)) * 60)::int);
      v_pakai_shift := false;
    end if;

    select name into v_outlet_nama from outlets where id = r.outlet_id;

    if v_pakai_shift then
      v_alasan := format('Lupa clock out — ditutup di jam pulang shift %s (%s)',
                         coalesce(v_shift.name, '-'), to_char(v_shift.end_time, 'HH24:MI'));
    else
      -- ANGKANYA DAN ASALNYA DISEBUT. Itu seluruh gunanya berkas ini:
      -- "kenapa 8 jam, kok yang lain 10" harus terjawab oleh barisnya sendiri,
      -- bukan dengan membuka layar Setelan dan menebak outlet mana yang
      -- sedang ditampilkan.
      v_alasan := format('Lupa clock out — ditutup setelah jam kerja standar %s jam (setelan %s)',
                         -- `FM999990.99` memulangkan "8." untuk angka bulat:
                         -- titik yang menggantung terbaca seperti angka yang
                         -- terpotong. Titik & nol di ekornya dibuang.
                         trim(trailing '.' from trim(trailing '0' from to_char(v_set.standard_work_hours, 'FM999990.99'))),
                         case v_set.dari
                           when 'outlet' then 'outlet ' || coalesce(v_outlet_nama, '?')
                           when 'bu' then 'BU, berlaku untuk outlet ' || coalesce(v_outlet_nama, '?')
                           else 'bawaan sistem, outlet ' || coalesce(v_outlet_nama, '?') || ' belum diatur'
                         end);
    end if;

    update attendance_records
       set clock_out_at = v_keluar,
           auto_closed_at = now(),
           auto_closed_reason = v_alasan
     where id = r.id;
    v_rec := v_rec + 1;
  end loop;

  istirahat_ditutup := v_break;
  presensi_ditutup := v_rec;
  return next;
end;
$$;

notify pgrst, 'reload schema';
