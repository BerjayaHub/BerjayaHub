-- =========================================================
-- Berjaya Hub OMS — 0213
-- Satu tombol: samakan jatah cuti semua staff ke setelan BU.
--
-- ============ MASALAH YANG DISELESAIKAN ============
--
-- Angka per orang selalu menang (0210), termasuk angka yang sudah terlanjur
-- diisi sebelum mode BU ada. Jadi BU yang beralih ke "ikut setelan BU" tetap
-- punya puluhan staff yang memakai angka lamanya — dan satu-satunya cara
-- memindahkan mereka adalah membuka dialog Hak & Jatah satu per satu,
-- mengosongkan kotaknya, lalu menyimpan. Untuk 45 staff × 3 jenis itu 135
-- ketukan, dan satu yang terlewat tidak akan pernah ketahuan.
--
-- ============ MENGOSONGKAN ANGKA, BUKAN MENGHAPUS BARIS ============
--
-- `quota_days` disetel NULL; barisnya DIBIARKAN.
--
-- Bedanya penting. Baris `leave_entitlements` memikul dua arti sekaligus:
-- "boleh mengajukan jenis cuti ini" dan "jatahnya sekian". Menghapus barisnya
-- akan ikut mencabut HAKNYA — dan pada mode `per_orang` itu berarti staff
-- kehilangan jenis cutinya sama sekali. Yang diminta hanya angkanya, jadi
-- hanya angkanya yang disentuh.
--
-- ============ MENOLAK DI MODE per_orang ============
--
-- Pada mode `per_orang`, `quota_days` NULL berarti TANPA BATAS (0014) — bukan
-- "ikut BU", karena di mode itu tidak ada angka BU yang berlaku. Menjalankan
-- perataan ini di sana akan memberi SELURUH staff cuti tanpa batas, dalam satu
-- ketukan, tanpa satu pun tanda di layar.
--
-- Karena itu fungsinya menolak, dan menyebutkan jalan keluarnya. Ini bukan
-- kehati-hatian berlebihan: nama tombolnya "samakan ke setelan BU", dan di
-- mode `per_orang` setelan BU memang tidak dipakai.
-- =========================================================

create or replace function samakan_jatah_cuti_bu(p_bu uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_jumlah integer;
begin
  if not is_bu_admin(auth.uid(), p_bu) then
    raise exception 'Kamu tidak berwenang mengubah jatah cuti BU ini.';
  end if;

  select leave_quota_mode into v_mode from business_units where id = p_bu;
  if v_mode is null then
    raise exception 'Business Unit tidak ditemukan.';
  end if;
  if v_mode <> 'ikut_bu' then
    raise exception
      'Setelan BU masih "atur per orang". Pada mode itu, jatah yang dikosongkan berarti TANPA BATAS, bukan ikut BU — seluruh staff akan bisa mengambil cuti tanpa batas. Ubah dulu Sumber angka jatah menjadi "Ikut setelan BU", baru jalankan ini.';
  end if;

  /* Hanya staff yang BASISNYA di BU ini.

     Dipilih lewat cakupan bertanda `is_primary` dengan cara yang sama persis
     dengan `jatah_cuti_efektif()` (0212). Dua cara berbeda memilih "BU orang
     ini" akan membuat perataan menyentuh orang yang jatahnya ternyata dihitung
     dari BU lain — dan selisihnya baru terlihat saat ada yang mengajukan cuti. */
  with basis as (
    select distinct on (ms.user_id) ms.user_id, ms.business_unit_id
      from membership_scopes ms
     order by ms.user_id, ms.is_primary desc nulls last
  ),
  sasaran as (
    select e.id
      from leave_entitlements e
      join basis b on b.user_id = e.user_id
      join leave_types t on t.id = e.leave_type_id
     where b.business_unit_id = p_bu
       and e.quota_days is not null
       -- Jenis milik BU lain tidak ikut tersentuh, walau staffnya kebetulan
       -- punya barisnya.
       and (t.business_unit_id is null or t.business_unit_id = p_bu)
  )
  update leave_entitlements e
     set quota_days = null
    from sasaran s
   where e.id = s.id;

  get diagnostics v_jumlah = row_count;
  return v_jumlah;
end $$;

revoke all on function samakan_jatah_cuti_bu(uuid) from public;
grant execute on function samakan_jatah_cuti_bu(uuid) to authenticated;

comment on function samakan_jatah_cuti_bu(uuid) is
  'Kosongkan quota_days seluruh staff berbasis di BU ini supaya jatahnya mengikuti setelan BU. Barisnya dibiarkan (hak tidak dicabut). Menolak kalau mode BU masih per_orang, karena di sana NULL berarti tanpa batas.';

notify pgrst, 'reload schema';
