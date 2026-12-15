-- =========================================================
-- Berjaya Hub OMS — 0205
-- MENU MANA YANG TAMPIL DI POS, DAN URUTAN KANAL
--
--   "memang ada beberapa menu CK tidak harus ditampilkan di POS bobichan
--    seperti tumpeng, dll, ini akan membingungkan staff bila ditampilkan"
--
-- =========================================================
-- KENAPA BUKAN OUTLET BARU, DAN BUKAN `menu_outlet_aktif`
-- =========================================================
--
-- Dua jalan yang sudah ada sama-sama tidak cocok, dan sebabnya layak ditulis
-- supaya tidak dicoba lagi:
--
--   OUTLET TERPISAH untuk Bobichan — ditolak karena stok & opname-nya memang
--   satu tempat dengan CK Tangerang. Memisahkan outlet berarti memaksa orang
--   membuat kiriman harian untuk barang yang tidak pernah berpindah rak, dan
--   opname dua kali untuk rak yang sama.
--
--   `menu_outlet_aktif` (0201) — ia menjawab "menu ini DIJUAL di outlet mana".
--   Tumpeng memang dijual di CK; yang tidak benar cuma menampilkannya di layar
--   kasir Bobichan. Memakai tabel itu untuk menyembunyikannya akan membuat
--   penjualan tumpeng di CK ikut DITOLAK — menukar satu kebingungan dengan
--   satu kebuntuan.
--
-- Jadi yang ditambahkan adalah pertanyaan yang memang berbeda: "menu ini
-- tampil di layar POS atau tidak". Ia sifat produknya terhadap SEBUAH LAYAR,
-- bukan terhadap outlet, dan tidak menyentuh apa pun soal boleh-tidaknya
-- dijual.
--
-- BATAS YANG DIAKUI: satu bendera untuk satu POS. Begitu ada POS kedua di
-- outlet lain yang butuh daftar berbeda, kolom ini perlu jadi tabel
-- (produk × pos). Hari ini POS-nya satu, dan tabel untuk satu baris adalah
-- kerumitan yang dibayar di muka tanpa ada yang memintanya.

alter table products add column if not exists tampil_pos boolean not null default false;

comment on column products.tampil_pos is
  'Tampil di layar POS (Bobichan). Tidak ada hubungannya dengan boleh/tidaknya dijual — itu urusan menu_outlet_aktif (0201). Bawaan false: menu baru tidak muncul di kasir sampai sengaja ditandai (0205).';

create index if not exists idx_produk_tampil_pos on products(business_unit_id) where tampil_pos;

-- ============ BAWAANNYA `false`, DAN ITU DISENGAJA ============
--
-- Bawaan `true` akan membuat SELURUH produk BU — termasuk bahan mentah, bumbu,
-- dan kemasan — muncul di layar kasir pada menit migration ini jalan. Yang
-- terjadi berikutnya bukan kebingungan kecil: kasir memilih "BAHAN AYAM
-- KECOMBRANG" alih-alih menunya, dan penjualannya tercatat atas produk yang
-- tidak punya harga jual.
--
-- Dengan `false`, yang terjadi saat pertama kali adalah layar kasir KOSONG
-- dengan keterangan apa yang harus dilakukan. Itu keadaan yang salah, tapi
-- terlihat dan bisa dibetulkan dalam semenit — bukan keadaan salah yang
-- terlihat benar.

-- ---------------------------------------------------------
-- URUTAN KANAL DI LAYAR KASIR
-- ---------------------------------------------------------
--
-- Urutan tombol jenis order bukan selera: yang paling sering dipakai harus
-- paling dekat ibu jari. Di Bobichan urutannya GoFood, GrabFood, ShopeeFood,
-- baru Dine In — karena memang itu urutan ramainya.
--
-- `atur_kanal` ditulis ulang (bukan ditambah parameter berdefault di samping
-- versi lama) dengan alasan yang sama seperti di 0204: dua fungsi senama yang
-- salah satunya berdefault membuat panggilan lama jadi ambigu, dan Postgres
-- menolaknya saat DIPANGGIL — bukan saat dipasang.
drop function if exists atur_kanal(uuid, text, text, numeric, boolean);

create or replace function atur_kanal(
  p_bu uuid,
  p_kode text,
  p_nama text,
  p_komisi numeric,
  p_aktif boolean default true,
  p_urutan int default null
)
returns sales_channels
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_kode text := lower(btrim(coalesce(p_kode, '')));
  r sales_channels;
begin
  if v_uid is null then raise exception 'Harus login'; end if;
  if not is_bu_admin(v_uid, p_bu) then
    raise exception 'Hanya Admin BU yang boleh mengatur kanal penjualan.';
  end if;
  if v_kode !~ '^[a-z0-9_]+$' then
    raise exception 'Kode kanal hanya boleh huruf kecil, angka, dan garis bawah — mis. "gofood".';
  end if;
  if coalesce(btrim(p_nama), '') = '' then
    raise exception 'Nama kanal wajib diisi.';
  end if;
  if p_komisi is null or p_komisi < 0 or p_komisi >= 100 then
    raise exception 'Komisi harus antara 0 dan 100 persen.';
  end if;

  insert into sales_channels (business_unit_id, kode, nama, komisi_percent, aktif, urutan, created_by)
  values (p_bu, v_kode, btrim(p_nama), p_komisi, coalesce(p_aktif, true), coalesce(p_urutan, 0), v_uid)
  on conflict (business_unit_id, kode) do update
     set nama = excluded.nama,
         komisi_percent = excluded.komisi_percent,
         aktif = excluded.aktif,
         -- Urutan yang TIDAK dikirim tidak boleh menihilkan yang sudah diatur:
         -- memperbarui komisi lewat layar lain akan melempar seluruh kanal
         -- kembali ke urutan 0, dan susunan tombol kasir berubah sendiri.
         urutan = coalesce(p_urutan, sales_channels.urutan)
  returning * into r;

  return r;
end;
$$;

revoke all on function atur_kanal(uuid, text, text, numeric, boolean, int) from public;
grant execute on function atur_kanal(uuid, text, text, numeric, boolean, int) to authenticated;

-- ---------------------------------------------------------
-- DAFTAR MENU UNTUK SATU LAYAR POS
-- ---------------------------------------------------------
--
-- Satu RPC, bukan beberapa query dari sisi POS. Harga yang berlaku menuntut
-- kanal + tanggal + jatuh-ke-harga-dasar; menyalin aturan itu ke dalam POS
-- berarti dua tempat yang harus selalu sepakat — dan yang satu akan menyimpang
-- pada hari harga kanalnya pertama kali diisi.
create or replace function menu_pos(
  p_outlet uuid,
  p_kanal text default null,
  p_tanggal date default null
)
returns table (
  product_id uuid,
  nama text,
  harga numeric,
  punya_resep boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_bu uuid;
  v_kanal uuid;
  v_tgl date := coalesce(p_tanggal, (now() at time zone 'Asia/Jakarta')::date);
begin
  if v_uid is null then raise exception 'Harus login'; end if;

  select business_unit_id into v_bu from outlets where id = p_outlet;
  if v_bu is null then raise exception 'Outlet tidak valid'; end if;
  if not has_bu_scope(v_uid, v_bu) then raise exception 'Tidak berhak'; end if;

  if p_kanal is not null then
    select id into v_kanal from sales_channels
     where business_unit_id = v_bu and kode = lower(btrim(p_kanal));
  end if;

  return query
    select p.id,
           p.name,
           h.selling_price,
           -- Menu tanpa resep TETAP dikembalikan, dengan penandanya.
           --
           -- Menyembunyikannya akan membuat menu yang resepnya belum dibuat
           -- lenyap dari kasir tanpa sebab yang terlihat — dan yang dicari
           -- orang adalah menunya, bukan resepnya. Lebih baik ia tampil
           -- disertai tanda bahwa stoknya tidak akan terpotong.
           (resep_penjualan(p_outlet, p.id)).id is not null
      from products p
      cross join lateral harga_outlet_aktif(p_outlet, p.id, v_tgl, v_kanal) h
     where p.business_unit_id = v_bu
       and p.tampil_pos
       and h.id is not null
     order by p.name;
end;
$$;

revoke all on function menu_pos(uuid, text, date) from public;
grant execute on function menu_pos(uuid, text, date) to authenticated;

comment on function menu_pos(uuid, text, date) is
  'Daftar menu untuk satu layar POS: produk ber-tampil_pos yang sudah punya harga berlaku di outlet & kanal itu, beserta penanda punya resep (0205).';

notify pgrst, 'reload schema';
