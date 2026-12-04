/**
 * 0195 — DRAFT KIRIMAN DIISI BEBERAPA ORANG SEKALIGUS (PGlite).
 *
 * ============ KEJADIAN YANG DILAPORKAN, DIPERAGAKAN ULANG ============
 *
 *   11:29:40  User A simpan  -> Tomat 300
 *   11:29:53  User B simpan  -> Bayam 375
 *
 * Yang masuk hanya inputan B. Dugaan pertama — "B scope-nya admin BU, A cuma
 * staff" — tidak ada hubungannya: `boleh_kelola_draft` cuma menjawab
 * boleh/tidak, dan keduanya boleh. Penyebabnya cara menyimpannya: layar
 * mengirim SELURUH daftar, server menghapus isi lama lalu mengisi ulang dari
 * salinan layar B yang dibuka SEBELUM A menyimpan.
 *
 *   §0 SEBELUM 0195: pekerjaan A memang hilang (kalau tidak, §1 tidak
 *      membuktikan apa pun).
 *   §1 SESUDAH: keduanya masuk.
 *   §2 Nol adalah jawaban — "diminta 10, dikirim 0" tidak hilang.
 *   §3 Keterangan: kunci ada vs tidak ada (aturan 0157 tetap berlaku).
 *   §4 Menghapus baris harus disebut eksplisit.
 *   §5 Catatan: `null` = jangan sentuh.
 *   §6 Penjaga lama tidak ikut longgar (wewenang, draft kosong, qty minus).
 *   §7 Baris baru dari CK: `ordered_qty` tetap NULL.
 *   §8 Dijalankan dua kali tetap aman.
 */
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let gagal = 0, n = 0;
const cek = (nama, dapat, harap) => {
  n++;
  if (JSON.stringify(dapat) !== JSON.stringify(harap)) {
    gagal++;
    console.error(`❌ ${nama}\n   dapat : ${JSON.stringify(dapat)}\n   harap : ${JSON.stringify(harap)}`);
  }
};
const benar = (nama, syarat, ket = '') => { n++; if (!syarat) { gagal++; console.error(`❌ ${nama}${ket ? ' — ' + ket : ''}`); } };

const db = new PGlite();
const q = (sql, p) => db.query(sql, p);
const satu = async (sql, p) => (await q(sql, p)).rows[0];
const galat = async (fn) => {
  try {
    await fn();
    return null;
  } catch (e) {
    return e.message ?? String(e);
  }
};

await db.exec(`
  create schema if not exists auth;
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
  $$;
  create table products (id uuid primary key default gen_random_uuid(), name text);
  create table dispatches (id uuid primary key default gen_random_uuid(), notes text, status text default 'draft');
  create table dispatch_items (
    id uuid primary key default gen_random_uuid(),
    dispatch_id uuid references dispatches(id) on delete cascade,
    product_id uuid references products(id),
    sent_qty numeric not null,
    keterangan text,
    ordered_qty numeric
  );
  -- Wewenangnya diuji di 0103; di sini dibuat selalu mengizinkan supaya yang
  -- diuji benar-benar cara menyimpannya. Bisa dimatikan lewat setelan di §6.
  create or replace function boleh_kelola_draft(p uuid) returns boolean language sql stable as $$
    select coalesce(current_setting('uji.boleh', true), 'on') = 'on'
  $$;
`);

const pasang = async (b) =>
  db.exec(
    fs
      .readFileSync(path.join(AKAR, 'supabase/migrations', b), 'utf8')
      .replace(/notify pgrst[^;]*;/g, '')
      .replace(/^revoke all[^;]*;$/gm, '')
      .replace(/^grant execute[^;]*;$/gm, '')
      // `comment on function` untuk fungsi yang tidak ada di tiruan ini.
      .replace(/comment on function ubah_draft_kiriman\(uuid, jsonb, text\)[\s\S]*?;\n/g, '')
  );
await pasang('0157_keterangan_draft_bisa_dikosongkan.sql');

const SJ = (await satu(`insert into dispatches (notes) values ('awal') returning id`)).id;
const TOMAT = (await satu(`insert into products (name) values ('Tomat') returning id`)).id;
const BAYAM = (await satu(`insert into products (name) values ('Bayam') returning id`)).id;
const CABE = (await satu(`insert into products (name) values ('Cabe') returning id`)).id;

/** Keadaan awal: draft dari order, semua baris masih 0. */
const siapkanDraft = async () => {
  await q(`delete from dispatch_items where dispatch_id = $1`, [SJ]);
  await q(
    `insert into dispatch_items (dispatch_id, product_id, sent_qty, keterangan, ordered_qty)
     values ($1,$2,0,null,10), ($1,$3,0,null,20), ($1,$4,0,null,30)`,
    [SJ, TOMAT, BAYAM, CABE]
  );
};
const qty = async (pid) =>
  Number((await satu(`select sent_qty from dispatch_items where dispatch_id=$1 and product_id=$2`, [SJ, pid]))?.sent_qty ?? NaN);
const ket = async (pid) =>
  (await satu(`select keterangan from dispatch_items where dispatch_id=$1 and product_id=$2`, [SJ, pid]))?.keterangan ?? null;
const ord = async (pid) =>
  (await satu(`select ordered_qty from dispatch_items where dispatch_id=$1 and product_id=$2`, [SJ, pid]))?.ordered_qty ?? null;
const jumlahBaris = async () =>
  Number((await satu(`select count(*)::int c from dispatch_items where dispatch_id=$1`, [SJ])).c);

// Jalur LAMA: seluruh daftar dari layar.
const simpanLama = (items, notes = null) =>
  q(`select ubah_draft_kiriman($1, $2::jsonb, $3)`, [SJ, JSON.stringify(items), notes]);

// ===============================================================
console.log('§0 SEBELUM 0195: pekerjaan A memang hilang');
// ===============================================================
await siapkanDraft();
// Keduanya membuka layar saat semuanya masih 0.
const layarA = [
  { product_id: TOMAT, qty: 0 },
  { product_id: BAYAM, qty: 0 },
  { product_id: CABE, qty: 0 }
];
const layarB = JSON.parse(JSON.stringify(layarA));

// A mengisi Tomat, lalu menyimpan.
layarA[0].qty = 300;
await simpanLama(layarA);
cek('§0 setelah A menyimpan, Tomat 300', await qty(TOMAT), 300);

// B mengisi Bayam di layarnya yang masih memuat Tomat 0, lalu menyimpan.
layarB[1].qty = 375;
await simpanLama(layarB);
cek('§0 Bayam B masuk', await qty(BAYAM), 375);
// Inilah keluhannya.
cek('§0 TAPI Tomat milik A kembali 0 — inilah bugnya', await qty(TOMAT), 0);

// ===============================================================
console.log('§1 SESUDAH 0195: keduanya masuk');
// ===============================================================
await pasang('0195_draft_kiriman_berbasis_selisih.sql');

const simpanRinci = async (ubah, hapus = [], notes = null) =>
  (await satu(`select ubah_draft_kiriman_rinci($1, $2::jsonb, $3::uuid[], $4) as h`, [
    SJ,
    JSON.stringify(ubah),
    hapus,
    notes
  ])).h;

await siapkanDraft();
// A menyentuh Tomat saja; B menyentuh Bayam saja. Baris yang cuma TERLIHAT di
// layar masing-masing tidak ikut dikirim — itu seluruh intinya.
const hA = await simpanRinci([{ product_id: TOMAT, qty: 300, keterangan: '' }]);
const hB = await simpanRinci([{ product_id: BAYAM, qty: 375, keterangan: '' }]);
cek('§1 Tomat milik A bertahan', await qty(TOMAT), 300);
cek('§1 Bayam milik B masuk', await qty(BAYAM), 375);
cek('§1 Cabe yang tidak disentuh siapa pun tetap 0', await qty(CABE), 0);
cek('§1 tidak ada baris yang hilang', await jumlahBaris(), 3);
// Jawabannya menyebut TOTAL baris di draft, bukan cuma yang dikirim HP ini —
// itu yang membuat penggabungannya terlihat di layar.
cek('§1 jawaban A', [hA.diubah, hA.dihapus, hA.total], [1, 0, 3]);
cek('§1 jawaban B menyebut seluruh isi draft', hB.total, 3);

// ===============================================================
console.log('§2 Nol adalah jawaban');
// ===============================================================
// "Diminta 10, dikirim 0" adalah baris yang justru paling perlu dibaca outlet
// (0132). Ia tidak boleh dianggap baris yang dihapus.
await simpanRinci([{ product_id: TOMAT, qty: 0, keterangan: '' }]);
cek('§2 Tomat diturunkan ke 0', await qty(TOMAT), 0);
cek('§2 barisnya masih ada', await jumlahBaris(), 3);
cek('§2 ordered_qty-nya utuh', Number(await ord(TOMAT)), 10);
// Minus tetap ditolak — itu bukan jawaban, itu salah ketik.
await simpanRinci([{ product_id: TOMAT, qty: -5, keterangan: '' }]);
cek('§2 qty minus dilewati, bukan disimpan', await qty(TOMAT), 0);

// ===============================================================
console.log('§3 Keterangan: aturan 0157 tetap berlaku');
// ===============================================================
await simpanRinci([{ product_id: BAYAM, qty: 375, keterangan: 'besok' }]);
cek('§3 keterangan tersimpan', await ket(BAYAM), 'besok');
// Kunci ADA tapi kosong = sengaja dihapus.
await simpanRinci([{ product_id: BAYAM, qty: 375, keterangan: '' }]);
cek('§3 kunci ada tapi kosong -> terhapus', await ket(BAYAM), null);
// Kunci TIDAK ADA = jangan sentuh (PWA lama di HP staff).
await simpanRinci([{ product_id: BAYAM, qty: 375, keterangan: 'dari HP baru' }]);
await simpanRinci([{ product_id: BAYAM, qty: 400 }]);
cek('§3 kunci tidak ada -> keterangan lama bertahan', await ket(BAYAM), 'dari HP baru');
cek('§3 dan jumlahnya tetap berubah', await qty(BAYAM), 400);

// ===============================================================
console.log('§4 Menghapus harus disebut eksplisit');
// ===============================================================
await simpanRinci([], [CABE]);
cek('§4 Cabe terhapus', await jumlahBaris(), 2);
benar('§4 barisnya benar-benar hilang', (await satu(
  `select count(*)::int c from dispatch_items where dispatch_id=$1 and product_id=$2`, [SJ, CABE])).c === 0);
// Hapus lalu tambah lagi dalam SATU kiriman — orangnya membuang baris itu
// lalu berubah pikiran sebelum menyimpan. Urutannya hapus-dulu-baru-isi;
// terbalik, baris yang baru saja ia maksudkan untuk ada akan terbuang.
await simpanRinci([{ product_id: CABE, qty: 3, keterangan: '' }]);
cek('§4 Cabe dikembalikan dulu', await qty(CABE), 3);
const h4 = await simpanRinci([{ product_id: CABE, qty: 7, keterangan: '' }], [CABE]);
cek('§4 hapus lalu tambah lagi -> barisnya ADA, dengan nilai baru', await qty(CABE), 7);
cek('§4 keduanya dihitung', [h4.diubah, h4.dihapus], [1, 1]);

// ===============================================================
console.log('§5 Catatan: null = jangan sentuh');
// ===============================================================
await q(`update dispatches set notes = 'catatan orang lain' where id = $1`, [SJ]);
await simpanRinci([{ product_id: TOMAT, qty: 1, keterangan: '' }], [], null);
cek('§5 catatan orang lain tidak terhapus', (await satu(`select notes from dispatches where id=$1`, [SJ])).notes,
  'catatan orang lain');
await simpanRinci([{ product_id: TOMAT, qty: 2, keterangan: '' }], [], 'catatan baru');
cek('§5 catatan yang memang diubah tersimpan', (await satu(`select notes from dispatches where id=$1`, [SJ])).notes,
  'catatan baru');
await simpanRinci([{ product_id: TOMAT, qty: 3, keterangan: '' }], [], '   ');
cek('§5 catatan yang dikosongkan jadi null', (await satu(`select notes from dispatches where id=$1`, [SJ])).notes, null);

// ===============================================================
console.log('§6 Penjaga lama tidak ikut longgar');
// ===============================================================
// Draft tidak boleh dikosongkan lewat pintu ini.
const semua = (await q(`select product_id from dispatch_items where dispatch_id=$1`, [SJ])).rows.map((r) => r.product_id);
const e6 = await galat(() => q(`select ubah_draft_kiriman_rinci($1,'[]'::jsonb,$2::uuid[],null)`, [SJ, semua]));
benar('§6 mengosongkan seluruh draft ditolak', /tidak boleh kosong/.test(e6 ?? ''), e6 ?? '');
cek('§6 dan tidak ada yang terlanjur terhapus', await jumlahBaris(), semua.length);

await q(`select set_config('uji.boleh','off',false)`);
const e6b = await galat(() => q(`select ubah_draft_kiriman_rinci($1,'[]'::jsonb,'{}'::uuid[],null)`, [SJ]));
benar('§6 draft yang bukan wewenangnya ditolak', /tidak bisa kamu ubah/.test(e6b ?? ''), e6b ?? '');
await q(`select set_config('uji.boleh','on',false)`);

// ===============================================================
console.log('§7 Baris baru dari CK');
// ===============================================================
const EKSTRA = (await satu(`insert into products (name) values ('Kemasan') returning id`)).id;
await simpanRinci([{ product_id: EKSTRA, qty: 12, keterangan: 'titipan' }]);
cek('§7 barisnya masuk', await qty(EKSTRA), 12);
cek('§7 keterangannya ikut', await ket(EKSTRA), 'titipan');
// Barang ini tidak ada di order: mengarang `ordered_qty` akan membuat surat
// jalan mengaku memenuhi permintaan yang tidak pernah ada.
cek('§7 ordered_qty tetap NULL', await ord(EKSTRA), null);

// ===============================================================
console.log('§8 Dijalankan dua kali tetap aman');
// ===============================================================
const sebelum = await jumlahBaris();
await pasang('0195_draft_kiriman_berbasis_selisih.sql');
cek('§8 isinya tidak berubah', await jumlahBaris(), sebelum);
await simpanRinci([{ product_id: TOMAT, qty: 99, keterangan: '' }]);
cek('§8 masih bisa dipakai', await qty(TOMAT), 99);

console.log(`\n${gagal === 0 ? '✅' : '❌'} test-migrasi-0195: ${n - gagal}/${n} lulus`);
process.exit(gagal === 0 ? 0 : 1);
