/**
 * SABOTASE: draft kiriman diisi beberapa orang (0195).
 *
 * ============ KENAPA BERKAS INI ADA ============
 *
 * Bug aslinya tidak pernah memunculkan galat: dua orang menyimpan, keduanya
 * melihat "Draft diperbarui", dan pekerjaan yang pertama lenyap. Ia bertahan
 * sampai ada yang kebetulan membuka draftnya lagi dan ingat apa yang ia ketik.
 *
 * Perbaikannya berupa satu kebiasaan: KIRIM HANYA YANG DISENTUH. Satu baris
 * yang kembali mengirim seluruh daftar mengembalikan keadaan semula, dengan
 * cara yang sama tidak terlihatnya — dan satu pemanggilan jalur lama yang
 * tertinggal di tombol yang jarang diuji sudah cukup.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);

const MIG = 'supabase/migrations/0195_draft_kiriman_berbasis_selisih.sql';
const MURNI = 'js/modules/dispatch/perubahan-draft.js';
const PAGE = 'js/modules/dispatch/dispatch.page.js';
const SVC = 'js/modules/dispatch/dispatch.service.js';
const OPN_MIG = 'supabase/migrations/0085_opname_bernomor.sql';
const OPN_RPC = 'supabase/migrations/0114_opname_stok_sistem_dari_server.sql';
const OPN_PAGE = 'js/modules/inventory/inventory.page.js';

const BERKAS = [MIG, MURNI, PAGE, SVC, OPN_MIG, OPN_RPC, OPN_PAGE];
const asli = new Map();
for (const rel of BERKAS) asli.set(rel, fs.readFileSync(P(rel), 'utf8'));

const PENANDA = path.join(AKAR, 'tools/.sabotase-aktif');
const tandai = (rel) => fs.writeFileSync(PENANDA, `${path.basename(process.argv[1])} merusak ${rel}\n`);
const lepasTanda = () => {
  try {
    fs.unlinkSync(PENANDA);
  } catch {
    /* belum pernah ada — tidak apa-apa */
  }
};

const pulih = () => {
  if (process.env.SABOTASE_PERIKSA_POLA) return lepasTanda();
  for (const [rel, isi] of asli) fs.writeFileSync(P(rel), isi);
  lepasTanda();
};
process.on('exit', pulih);
process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(143));

const jalan = (cmd) => {
  try {
    execFileSync('node', [cmd], { cwd: AKAR, stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
};

// Pemeriksa yang sudah merah sejak awal melaporkan SELURUH sabotase sebagai
// tertangkap, dan harness ini berubah jadi stempel.
const pastikanHijau = (cmd) => {
  if (process.env.SABOTASE_PERIKSA_POLA) return;
  if (!jalan(cmd)) {
    console.error(`❌ PEMERIKSANYA SUDAH MERAH SEBELUM DISABOTASE: ${cmd} — "tertangkap" di bawah tidak berarti apa-apa.`);
    process.exit(1);
  }
};

let gagal = 0;
const sabotase = (nama, rel, dari, ke, pemeriksa) => {
  if (!fs.existsSync(P(pemeriksa))) {
    gagal++;
    console.error(`❌ PEMERIKSANYA TIDAK ADA: ${pemeriksa} — "tertangkap" di sini tidak berarti apa-apa.`);
    return;
  }
  const isi = asli.get(rel);
  const rusak = isi.replace(dari, ke);
  if (rusak === isi) {
    gagal++;
    console.error(`❌ SABOTASE TIDAK TERPASANG: ${nama} — polanya tidak ketemu di ${rel}.`);
    return;
  }
  if (typeof dari === 'string' && isi.split(dari).length > 2) {
    gagal++;
    console.error(`❌ POLANYA MUNCUL >1 KALI: ${nama} di ${rel} — sabotasenya cuma mengenai yang pertama.`);
    return;
  }
  if (process.env.SABOTASE_PERIKSA_POLA) {
    console.log(`   ✔ pola terpasang: ${nama}`);
    return;
  }
  tandai(rel);
  fs.writeFileSync(P(rel), rusak);
  const hijau = jalan(pemeriksa);
  pulih();
  if (hijau) {
    gagal++;
    console.error(`❌ LOLOS: ${nama}\n   ${pemeriksa} tetap hijau padahal ${rel} sudah dirusak.`);
  } else {
    console.log(`   ✔ tertangkap: ${nama}`);
  }
};

const PG = 'tools/test-migrasi-0195.mjs';
const MURNI_TES = 'tools/test-perubahan-draft.mjs';
const AUDIT = 'tools/audit-timpa-serentak.cjs';

for (const p of [PG, MURNI_TES, AUDIT]) pastikanHijau(p);

// =====================================================================
console.log('SERVER: KEMBALI MENIMPA');
// =====================================================================

// Baris yang tidak disebut harus TIDAK TERSENTUH. Menghapusnya lebih dulu
// mengembalikan bug aslinya persis.
sabotase(
  'isi lama dihapus dulu sebelum selisihnya diterapkan',
  MIG,
  '  if p_hapus is not null and array_length(p_hapus, 1) is not null then',
  '  delete from dispatch_items where dispatch_id = p_dispatch;\n  if p_hapus is not null and array_length(p_hapus, 1) is not null then',
  PG
);

sabotase(
  'daftar hapus diabaikan (baris yang dibuang orangnya hidup lagi)',
  MIG,
  `    delete from dispatch_items
     where dispatch_id = p_dispatch and product_id = any(p_hapus);`,
  '',
  PG
);

// Nol adalah JAWABAN di surat jalan (0132).
sabotase(
  'qty nol ditolak (baris "dikirim 0" tidak pernah tersimpan)',
  MIG,
  '    if v_pid is null or v_qty is null or v_qty < 0 then continue; end if;',
  '    if v_pid is null or v_qty is null or v_qty <= 0 then continue; end if;',
  PG
);

sabotase(
  'kunci keterangan yang tidak ada ikut mengosongkan (0157 dibatalkan)',
  MIG,
  `    if it ? 'keterangan' then`,
  '    if true then',
  PG
);

sabotase(
  'catatan orang lain tertimpa walau tidak diubah',
  MIG,
  '  if p_notes is not null then',
  '  if true then',
  PG
);

sabotase(
  'draft boleh dikosongkan lewat pintu baru',
  MIG,
  `  if v_total = 0 then`,
  '  if false then',
  PG
);

sabotase(
  'wewenangnya tidak diperiksa di jalur baru',
  MIG,
  `  if not boleh_kelola_draft(p_dispatch) then
    raise exception 'Draft ini tidak bisa kamu ubah — mungkin sudah dikirim, atau di luar outlet yang kamu kelola.';
  end if;`,
  '',
  PG
);

sabotase(
  'baris baru dari CK mengarang ordered_qty',
  MIG,
  `      insert into dispatch_items(dispatch_id, product_id, sent_qty, keterangan)
      values (p_dispatch, v_pid, v_qty, case when it ? 'keterangan' then v_ket else null end);`,
  `      insert into dispatch_items(dispatch_id, product_id, sent_qty, keterangan, ordered_qty)
      values (p_dispatch, v_pid, v_qty, case when it ? 'keterangan' then v_ket else null end, v_qty);`,
  PG
);

// =====================================================================
console.log('\nMODUL MURNI: SELISIHNYA');
// =====================================================================

// Godaan yang paling masuk akal: "pakai saja fungsi draft order yang sudah
// ada". Ia membuang baris ber-qty nol, dan di surat jalan itu menghapus
// jawaban "tidak dikirim".
sabotase(
  'baris ber-qty nol dibuang dari selisih kiriman',
  MURNI,
  '    if (peta.has(id)) continue;\n    peta.set(id, { qty: q === null ? 0 : q, keterangan: teks(b?.keterangan).trim() });',
  '    if (q === null || q <= 0) continue;\n    if (peta.has(id)) continue;\n    peta.set(id, { qty: q, keterangan: teks(b?.keterangan).trim() });',
  MURNI_TES
);

sabotase(
  'keterangan tidak ikut dibandingkan',
  MURNI,
  '    if (!l || l.qty !== b.qty || l.keterangan !== b.keterangan) {',
  '    if (!l || l.qty !== b.qty) {',
  MURNI_TES
);

sabotase(
  'seluruh baris dikirim, bukan cuma yang berubah',
  MURNI,
  '    const l = lama.get(id);\n    // Baris baru, atau jumlahnya berubah, atau keterangannya berubah.\n    if (!l || l.qty !== b.qty || l.keterangan !== b.keterangan) {',
  '    const l = lama.get(id);\n    if (true) {',
  MURNI_TES
);

sabotase(
  'baris yang dibuang tidak masuk daftar hapus',
  MURNI,
  `      ubah.push({ product_id: id, qty: b.qty, keterangan: b.keterangan });
    }
  }

  const hapus = [];
  for (const id of lama.keys()) {
    if (!baru.has(id)) hapus.push(id);
  }`,
  `      ubah.push({ product_id: id, qty: b.qty, keterangan: b.keterangan });
    }
  }

  const hapus = [];`,
  MURNI_TES
);

// =====================================================================
console.log('\nLAYAR & LAYANAN');
// =====================================================================

sabotase(
  'tombol Simpan kembali memakai jalur lama',
  PAGE,
  '        const hasil = await ubahDraftKirimanRinci({\n          dispatchId: draft.id,\n          ubah,\n          hapus,',
  '        const hasil = await ubahDraftKiriman({\n          dispatchId: draft.id,\n          items: daftar,\n          ubah,\n          hapus,',
  AUDIT
);

sabotase(
  'tombol Kirim kembali mengirim seluruh daftar',
  PAGE,
  '        await ubahDraftKirimanRinci({\n          dispatchId: draft.id,\n          ubah: ubahKirim,',
  '        await ubahDraftKiriman({\n          dispatchId: draft.id,\n          items: daftar,\n          ubah: ubahKirim,',
  AUDIT
);

sabotase(
  'acuan selisihnya diambil dari layar, bukan dari isi saat dibuka',
  PAGE,
  '      const { ubah, hapus, adaPerubahan } = susunPerubahanKiriman(isiAwalKiriman, daftar);',
  '      const { ubah, hapus, adaPerubahan } = susunPerubahanKiriman(daftar, daftar);',
  AUDIT
);

sabotase(
  'catatan dikirim walau tidak diubah',
  PAGE,
  '          notes: catatanBerubah ? catatanBaru : null',
  '          notes: catatanBaru',
  AUDIT
);

sabotase(
  'layanan memanggil RPC lama',
  SVC,
  "  const { data, error } = await supabase.rpc('ubah_draft_kiriman_rinci', {",
  "  const { data, error } = await supabase.rpc('ubah_draft_kiriman', {",
  AUDIT
);

// =====================================================================
console.log('\nOPNAME: TIGA PENJAGA YANG MEMBUATNYA AMAN');
// =====================================================================
//
// Opname memang dirancang untuk diisi beberapa orang sekaligus, dan itu
// bukan kebetulan. Tiap penjaga di bawah bisa dicabut tanpa memunculkan satu
// pun galat — yang berubah cuma angka stok, beberapa hari kemudian.

sabotase(
  'dua sesi opname boleh terbuka di satu outlet',
  OPN_MIG,
  `create unique index if not exists stock_counts_satu_terbuka
  on stock_counts(outlet_id) where status = 'open';`,
  '',
  AUDIT
);

sabotase(
  'satu bahan boleh punya dua baris hitungan dalam satu sesi',
  OPN_MIG,
  'create unique index if not exists stock_count_items_uk on stock_count_items(count_id, product_id);',
  '',
  AUDIT
);

sabotase(
  'hitungan yang terlambat masuk ke sesi yang sudah ditutup',
  OPN_RPC,
  `  if v_status <> 'open' then raise exception 'Opname ini sudah ditutup — buka sesi baru untuk menghitung ulang.'; end if;`,
  '',
  AUDIT
);

// Dua orang menghitung bahan yang sama itu wajar; angka pertamanya lenyap
// tanpa jejak yang tidak boleh.
sabotase(
  'angka hitungan sebelumnya tidak disimpan',
  OPN_RPC,
  `        sebelumnya = case
          when v_lama.counted_qty is distinct from p_counted
          then sebelumnya || jsonb_build_object('qty', v_lama.counted_qty, 'by', v_lama.counted_by, 'at', v_lama.counted_at)
          else sebelumnya
        end`,
  '        sebelumnya = sebelumnya',
  AUDIT
);

// Kotak yang terisi dari server tapi tidak disentuh ikut terkirim: ia menulis
// ulang hitungan orang lain dengan angka yang sudah basi di layarnya.
sabotase(
  'seluruh kotak dikirim, bukan cuma yang diketik',
  OPN_PAGE,
  "      for (const [pid, raw] of draft.entries()) {\n        if (raw === '') continue;",
  '      for (const [pid, raw] of tersimpan.entries()) {\n        if (false) continue;',
  AUDIT
);

console.log('');
if (gagal === 0) console.log('Semua sabotase tertangkap. ✅');
else console.error(`${gagal} sabotase LOLOS — pemeriksanya belum cukup.`);
process.exit(gagal === 0 ? 0 : 1);
