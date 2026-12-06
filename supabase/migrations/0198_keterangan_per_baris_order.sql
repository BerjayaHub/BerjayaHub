-- =========================================================
-- Berjaya Hub OMS — 0198
-- KETERANGAN PER BARIS DI DRAFT ORDER
--
--   "di orderan khusus sayuran ini … teksnya langsung diteruskan ke whatsapp
--    supplier"
--
-- =========================================================
-- DI SAYUR, KETERANGANNYA YANG MENENTUKAN BARANGNYA BENAR
-- =========================================================
--
-- Order reguler tidak pernah memerlukan ini: "Ayam 5 kg" dari stok CK sudah
-- lengkap artinya — barangnya sudah ada, sudah ditimbang, sudah satu jenis.
--
-- Sayur tidak begitu. Yang membedakan order yang benar dari order yang harus
-- diulang adalah kalimat kecil di sebelah jumlahnya: "jangan terlalu matang",
-- "yang kecil saja", "pisang kepok, bukan ambon". Selama ini kalimat itu hidup
-- di percakapan WhatsApp antara outlet dan CK — dan justru percakapan itulah
-- yang hendak dihapus oleh 0197.
--
-- Tanpa kolom ini, teks yang diteruskan CK ke supplier adalah daftar "nama +
-- jumlah" yang kehilangan separuh maksudnya, dan percakapan WA-nya kembali
-- dengan sendirinya. Fiturnya akan terlihat jalan, sementara pekerjaan yang
-- hendak dihilangkan tetap ada.
--
-- Dipasang di `stock_order_items`, BUKAN hanya untuk jenis 'sayur': satu kolom
-- yang sama dipakai dua jenis dokumen, dan order reguler cukup tidak
-- menampilkan kotaknya di layar. Kolom bersyarat-jenis akan menuntut
-- percabangan di setiap pembacaan, dan percabangan itu yang nanti terlupa.
--
-- `dispatch_items.keterangan` (0132) sudah ada dan tidak disentuh — ia milik
-- pengirim, sedangkan yang ini milik pemesan. Dua kalimat yang berbeda sumber
-- dan berbeda gunanya; menyatukannya akan membuat catatan outlet terhapus saat
-- CK menulis catatannya sendiri.

-- PENJAGA URUTAN MIGRATION, DI PALING DEPAN.
--
-- Diletakkan sebelum `alter table`, bukan sesudahnya: kalau database-nya belum
-- sampai ke 0184, galat pertama yang terbaca haruslah yang MENYEBUT berkas
-- yang kurang. Galat "relation does not exist" dari baris lain benar tapi
-- tidak menolong siapa pun yang sedang menjalankannya jam sebelas malam.
--
-- Postgres tidak memeriksa isi plpgsql saat fungsinya dibuat, jadi migration
-- yang memanggil fungsi dari berkas yang belum dijalankan akan terpasang rapi
-- dan baru gagal berminggu-minggu kemudian, di tangan pemakai.
do $$ begin
  if to_regprocedure('ubah_draft_order(uuid, jsonb, uuid[], text)') is null then
    raise exception 'Migration 0184 belum dijalankan. Jalankan 0184_ubah_draft_order_tanpa_upsert.sql dulu, baru 0198 ini.';
  end if;
end $$;

alter table stock_order_items add column if not exists keterangan text;

comment on column stock_order_items.keterangan is
  'Catatan pemesan untuk baris ini ("yang matang", "pisang kepok"). Ikut ke teks WhatsApp supplier pada order jenis sayur (0198).';

-- =========================================================
-- ubah_draft_order: KUNCI `keterangan` ADA vs TIDAK ADA
-- =========================================================
--
-- Pola yang sama dengan 0157 & 0195, dan karena alasan yang sama: PWA lama di
-- HP staff belum mengirim kunci itu sama sekali. Kalau "tidak ada" dibaca
-- sebagai "kosongkan", HP yang cuma mengubah jumlah akan menghapus keterangan
-- yang baru ditulis rekannya — lost update yang bentuknya lebih halus daripada
-- yang diperbaiki 0145, karena jumlahnya tetap benar dan yang hilang cuma
-- kalimatnya.
--
--   kunci ADA, berisi    -> dipakai
--   kunci ADA, kosong    -> dihapus (itu memang maksudnya)
--   kunci TIDAK ADA      -> JANGAN SENTUH
--
-- Sisa fungsinya persis 0184: update dulu baru insert (trigger 0129 berjalan
-- sebelum `on conflict`), hapus sebelum isi, `p_notes null` = jangan sentuh.

create or replace function ubah_draft_order(
  p_order uuid,
  p_ubah jsonb,
  p_hapus uuid[],
  p_notes text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_o stock_orders%rowtype;
  v_uid uuid := auth.uid();
  it jsonb;
  v_pid uuid;
  v_qty numeric;
  v_ket text;
  v_ubah int := 0;
  v_hapus int := 0;
  v_total int;
begin
  if v_uid is null then raise exception 'Harus login'; end if;

  select * into v_o from stock_orders where id = p_order;
  if v_o.id is null then raise exception 'Order tidak ditemukan'; end if;

  if v_o.status = 'open' then
    raise exception 'Order ini sudah dikirim ke CK. Isinya tidak bisa diubah lagi — batalkan dulu, lalu susun draft baru.';
  end if;
  if v_o.status <> 'draft' then
    raise exception 'Order sudah diproses, tidak bisa diubah';
  end if;

  -- Order milik OUTLET asalnya (0110), bukan milik pembuatnya.
  if not has_outlet_scope(v_uid, v_o.from_outlet_id) then
    raise exception 'Hanya staff outlet asal yang bisa mengubah order ini.';
  end if;

  -- HAPUS DULU, BARU ISI (0184).
  if p_hapus is not null and array_length(p_hapus, 1) is not null then
    delete from stock_order_items
     where order_id = p_order and product_id = any(p_hapus);
    get diagnostics v_hapus = row_count;
  end if;

  for it in select * from jsonb_array_elements(coalesce(p_ubah, '[]'::jsonb)) loop
    v_pid := (it->>'product_id')::uuid;
    v_qty := (it->>'qty')::numeric;
    if v_pid is null or v_qty is null or v_qty <= 0 then continue; end if;

    if it ? 'keterangan' then
      v_ket := nullif(btrim(coalesce(it->>'keterangan', '')), '');
      update stock_order_items
         set qty = v_qty, keterangan = v_ket
       where order_id = p_order and product_id = v_pid;
    else
      -- Keterangannya TIDAK disebut dalam kalimat update ini sama sekali. Lihat
      -- kepala berkas: menuliskannya `= coalesce(v_ket, keterangan)` terlihat
      -- aman tapi membuat kolomnya ikut ditulis, dan `v_ket` di sini masih
      -- memuat nilai dari putaran sebelumnya.
      update stock_order_items
         set qty = v_qty
       where order_id = p_order and product_id = v_pid;
    end if;

    if not found then
      insert into stock_order_items(order_id, product_id, qty, keterangan)
      values (p_order, v_pid, v_qty, case when it ? 'keterangan' then v_ket else null end);
    end if;
    v_ubah := v_ubah + 1;
  end loop;

  update stock_orders
     set notes = coalesce(p_notes, notes),
         edited_by = v_uid,
         edited_at = now()
   where id = p_order;

  select count(*) into v_total from stock_order_items where order_id = p_order;

  return jsonb_build_object('diubah', v_ubah, 'dihapus', v_hapus, 'total', v_total);
end;
$$;

revoke all on function ubah_draft_order(uuid, jsonb, uuid[], text) from public;
grant execute on function ubah_draft_order(uuid, jsonb, uuid[], text) to authenticated;

comment on function ubah_draft_order(uuid, jsonb, uuid[], text) is
  'Simpan selisih isi draft order. Baris yang sudah ada DIUBAH, bukan di-upsert (0184). Kunci `keterangan` yang tidak ada berarti JANGAN SENTUH (0198).';

-- =========================================================
-- CATATAN: PENYALINAN KE SURAT JALAN TIDAK DIUBAH DI SINI
-- =========================================================
--
-- `siapkan_order_jadi_draft(p_order, p_items, p_notes)` (0103) tidak membaca
-- `stock_order_items` sendiri — CK-lah yang menyusun `p_items` di layar
-- "Siapkan jadi draft", lalu `buat_draft_kiriman` menyimpannya apa adanya,
-- keterangan per baris ikut sejak 0157.
--
-- Jadi yang perlu membawa keterangan pemesan ke surat jalan adalah LAYARNYA:
-- kotak keterangan di layar Siapkan diisi awal dengan keterangan dari
-- ordernya. Menambahkan penyalinan di sisi SQL di sini justru akan menimpa apa
-- yang baru saja diketik CK di layar itu — dua sumber untuk satu kolom, dan
-- yang menang adalah yang berjalan paling akhir.

notify pgrst, 'reload schema';
