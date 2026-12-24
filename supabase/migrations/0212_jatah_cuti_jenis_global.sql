-- =========================================================
-- Berjaya Hub OMS — 0212
-- Perbaikan 0210: jenis cuti GLOBAL tidak pernah mendapat jatah BU.
--
-- ============ KESALAHANNYA ============
--
-- `jatah_cuti_efektif()` (0210) mencari setelan BU lewat jenis cutinya:
--
--     join business_units bu on bu.id = t.business_unit_id
--
-- Padahal `leave_types.business_unit_id` BOLEH NULL — itulah jenis "Global"
-- yang berlaku untuk semua BU, dan justru bentuk yang dipakai tiga jenis cuti
-- bawaan sejak 0013 (Cuti Tahunan, Sakit, Izin). Untuk baris itu join-nya
-- tidak menghasilkan apa pun, jadi fungsinya selalu mengembalikan `null`.
--
-- Akibatnya mode "ikut setelan BU" tidak berpengaruh sama sekali pada jenis
-- cuti yang paling banyak dipakai — dan tidak ada galat di mana pun.
--
-- ============ KENAPA INI TIDAK TERTANGKAP TES ============
--
-- `test-migrasi-0210.mjs` membuat jenis cutinya dengan `business_unit_id`
-- terisi, karena itulah bentuk yang terlintas saat menulisnya. Tesnya menguji
-- satu-satunya bentuk yang kebetulan bekerja. §7 di berkas tes itu sekarang
-- menutup celahnya.
--
-- Yang lebih buruk: sisi LAYAR (`sisa-cuti.js`) tidak pernah memeriksa
-- kepemilikan BU, jadi ia menampilkan "12 dari 12 · jatah BU" sementara server
-- menghitung "tanpa batas". Dua angka berbeda untuk satu pertanyaan — persis
-- bentuk kegagalan yang paling sulit dilacak, karena layarnya meyakinkan.
--
-- ============ PERBAIKANNYA ============
--
-- BU diambil dari BASIS STAFF-nya (membership_scopes), bukan dari jenis
-- cutinya. Itu juga lebih benar secara makna: yang menentukan kebijakan cuti
-- seseorang adalah BU tempat ia bekerja, bukan BU yang kebetulan memiliki
-- baris jenis cutinya.
-- =========================================================

create or replace function jatah_cuti_efektif(p_user uuid, p_type uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  with basis as (
    -- Cakupan bertanda `is_primary` dulu; kalau tidak ada, baris mana pun.
    -- Urutan yang sama dipakai `getMyBaseScope()` di sisi layar, supaya
    -- keduanya tidak pernah memilih BU yang berbeda untuk orang yang sama.
    select ms.business_unit_id
      from membership_scopes ms
     where ms.user_id = p_user
     order by ms.is_primary desc nulls last
     limit 1
  )
  select case
           when e.quota_days is not null then e.quota_days
           when bu.leave_quota_mode = 'ikut_bu' and t.deducts_quota then t.default_quota
           else null
         end
    from leave_types t
    left join leave_entitlements e
           on e.leave_type_id = t.id and e.user_id = p_user
    -- BU dari BASIS STAFF. Jenis cuti global (business_unit_id null) tetap
    -- ikut kebijakan BU tempat orangnya bekerja.
    left join business_units bu on bu.id = (select business_unit_id from basis)
   where t.id = p_type
     -- Jenis khusus BU lain tidak boleh ikut terbaca sebagai jatah orang ini.
     and (t.business_unit_id is null
          or t.business_unit_id = (select business_unit_id from basis));
$$;

revoke all on function jatah_cuti_efektif(uuid, uuid) from public;
grant execute on function jatah_cuti_efektif(uuid, uuid) to authenticated;

comment on function jatah_cuti_efektif(uuid, uuid) is
  'Jatah cuti yang BERLAKU untuk satu staff pada satu jenis. null = tanpa batas (bukan nol). Per orang menang; mode ikut_bu memakai leave_types.default_quota. Sejak 0212 BU diambil dari basis staff, supaya jenis cuti GLOBAL (business_unit_id null) ikut terkena kebijakan BU.';

notify pgrst, 'reload schema';
