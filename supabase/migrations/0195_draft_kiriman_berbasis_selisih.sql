-- =========================================================
-- Berjaya Hub OMS — 0195
-- DRAFT KIRIMAN BISA DIISI BEBERAPA ORANG SEKALIGUS
--
--   "user a input lalu simpan perubahan, user b juga input lalu simpan
--    perubahan, waktunya hampir sama, tapi user a lebih dulu, baru user b,
--    sedangkan yang masuk hanya inputan user b"
--
-- =========================================================
-- BUKAN SOAL WEWENANG. SOAL CARA MENYIMPAN.
-- =========================================================
--
-- Dugaan pertama yang wajar — "user B scope-nya admin BU, A cuma staff" —
-- tidak ada hubungannya. `boleh_kelola_draft` menjawab boleh/tidak, dan
-- keduanya boleh. Yang menentukan hasilnya adalah SIAPA YANG MENYIMPAN
-- TERAKHIR.
--
-- `ubah_draft_kiriman` (0132/0157) menerima SELURUH daftar dari layar
-- penyimpannya, lalu:
--
--     delete from dispatch_items where dispatch_id = ...;
--     insert ... (seluruh baris dari p_items)
--
-- Layar B dibuka SEBELUM A menyimpan, jadi salinan di layar B masih memuat
-- Tomat = 0. Saat B menyimpan:
--
--     11:29:40  A simpan  -> Tomat 300 masuk
--     11:29:53  B simpan  -> seluruh isi dihapus, diisi ulang dari layar B
--                            (Tomat kembali 0, Bayam 375 masuk)
--
-- Pekerjaan A lenyap. Tidak ada galat, keduanya melihat "Draft diperbarui",
-- dan satu-satunya yang tahu ada yang hilang adalah A — kalau ia kebetulan
-- membuka draftnya lagi.
--
-- ============ PERBAIKAN YANG SUDAH ADA DI RUMAH SENDIRI ============
--
-- Draft ORDER pernah punya bug yang sama persis, dan sudah diperbaiki di 0145:
-- yang dikirim bukan seluruh daftar, melainkan SELISIHNYA — baris yang
-- benar-benar disentuh orang itu. Baris yang cuma terlihat di layarnya tidak
-- ikut, jadi ia tidak bisa mengembalikan angka yang baru diketik orang lain.
--
-- 0195 menerapkan pola yang sama ke draft kiriman. Dua hal berbeda dari draft
-- order, dan keduanya menghapus data kalau disalin mentah:
--
--   1. NOL ADALAH JAWABAN. "Diminta 10, dikirim 0" adalah baris yang justru
--      paling perlu dibaca outlet (0132). Di draft order, qty 0 berarti
--      barisnya tidak ada.
--   2. KETERANGAN PER BARIS ikut bisa disunting (0157), jadi baris yang
--      qty-nya sama tapi keterangannya berubah tetap harus ikut.
--
-- Fungsi lama SENGAJA DIBIARKAN HIDUP. Tab yang sudah lama terbuka di HP
-- masih memanggilnya, dan membuangnya membuat layar itu gagal total di tengah
-- penyusunan surat jalan. Ia tetap bisa menimpa — tapi hanya dari tab lama,
-- dan itu berhenti dengan sendirinya setelah semua orang memuat ulang.

create or replace function ubah_draft_kiriman_rinci(
  p_dispatch uuid,
  p_ubah jsonb,
  p_hapus uuid[],
  p_notes text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  it jsonb;
  v_pid uuid;
  v_qty numeric;
  v_ket text;
  v_ubah int := 0;
  v_hapus int := 0;
  v_total int;
begin
  if not boleh_kelola_draft(p_dispatch) then
    raise exception 'Draft ini tidak bisa kamu ubah — mungkin sudah dikirim, atau di luar outlet yang kamu kelola.';
  end if;

  -- HAPUS DULU, BARU ISI — urutan yang sama dengan 0184, dan karena alasan
  -- yang sama: satu produk bisa ada di kedua daftar kalau orangnya menghapus
  -- satu baris lalu menambahkannya lagi sebelum menyimpan.
  if p_hapus is not null and array_length(p_hapus, 1) is not null then
    delete from dispatch_items
     where dispatch_id = p_dispatch and product_id = any(p_hapus);
    get diagnostics v_hapus = row_count;
  end if;

  for it in select * from jsonb_array_elements(coalesce(p_ubah, '[]'::jsonb)) loop
    v_pid := (it->>'product_id')::uuid;
    v_qty := (it->>'qty')::numeric;
    -- `v_qty = 0` DITERIMA. Lihat kepala berkas: di surat jalan, nol adalah
    -- jawaban. Yang ditolak cuma yang minus dan yang tidak berbentuk angka.
    if v_pid is null or v_qty is null or v_qty < 0 then continue; end if;

    -- Kunci `keterangan` yang ADA dipakai apa adanya, termasuk saat kosong
    -- (0157). Yang TIDAK ADA berarti "jangan sentuh" — jadi PWA lama yang
    -- belum mengirim kunci itu tidak menghapus keterangan orang lain.
    if it ? 'keterangan' then
      v_ket := nullif(btrim(coalesce(it->>'keterangan', '')), '');
      update dispatch_items
         set sent_qty = v_qty, keterangan = v_ket
       where dispatch_id = p_dispatch and product_id = v_pid;
    else
      update dispatch_items
         set sent_qty = v_qty
       where dispatch_id = p_dispatch and product_id = v_pid;
    end if;

    if not found then
      -- Baris baru. `ordered_qty` dibiarkan NULL: barang ini tidak ada di
      -- order, dan mengarang angkanya akan membuat surat jalan mengaku
      -- memenuhi permintaan yang tidak pernah ada.
      insert into dispatch_items(dispatch_id, product_id, sent_qty, keterangan)
      values (p_dispatch, v_pid, v_qty, case when it ? 'keterangan' then v_ket else null end);
    end if;
    v_ubah := v_ubah + 1;
  end loop;

  -- `null` = JANGAN SENTUH catatannya. HP yang tidak mengubah catatan tidak
  -- boleh menghapus catatan orang lain — aturan yang sama dengan 0145.
  if p_notes is not null then
    update dispatches set notes = nullif(btrim(p_notes), '') where id = p_dispatch;
  end if;

  select count(*) into v_total from dispatch_items where dispatch_id = p_dispatch;
  if v_total = 0 then
    -- Membatalkan seluruh transaksi, termasuk `delete` di atas. Draft yang
    -- dikosongkan tetap memakai satu nomor SJ dan muncul di daftar tanpa isi.
    raise exception 'Draft tidak boleh kosong. Kalau memang batal, hapus draftnya.';
  end if;

  return jsonb_build_object('diubah', v_ubah, 'dihapus', v_hapus, 'total', v_total);
end;
$$;

revoke all on function ubah_draft_kiriman_rinci(uuid, jsonb, uuid[], text) from public;
grant execute on function ubah_draft_kiriman_rinci(uuid, jsonb, uuid[], text) to authenticated;

comment on function ubah_draft_kiriman_rinci(uuid, jsonb, uuid[], text) is
  'Simpan SELISIH isi draft kiriman (0195). Baris yang tidak disebut tidak disentuh, jadi dua orang bisa mengisi satu draft tanpa saling menimpa. qty 0 SAH (= tidak dikirim).';

comment on function ubah_draft_kiriman(uuid, jsonb, text) is
  'JALUR LAMA: mengganti SELURUH isi draft. Menimpa pekerjaan orang lain yang menyimpan lebih dulu. Dipertahankan hanya untuk tab yang sudah terbuka sebelum 0195; jalur baru memakai ubah_draft_kiriman_rinci.';

notify pgrst, 'reload schema';
