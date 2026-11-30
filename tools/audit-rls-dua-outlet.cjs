/**
 * AUDIT: tabel berisi DUA outlet, tapi izin bacanya cuma mengenal satu.
 *
 * ============ BENTUK BUG YANG DICARI BERKAS INI ============
 *
 * Laporan NBM memakai outlet BASIS (`nbm_outlet_id`); RLS-nya memakai outlet
 * FISIK (`outlet_id`). Untuk admin OUTLET, keduanya meleset pada kasus yang
 * sangat biasa — staff basis Central Kitchen yang hari itu membantu di
 * Serpong. Barisnya hilang dari rekap.
 *
 * Dan penolakan RLS pada SELECT BUKAN GALAT: ia mengembalikan baris lebih
 * sedikit. Rekapnya tetap tampil, namanya tetap ada, kolomnya tetap rapi —
 * cuma Rp88.000 alih-alih Rp132.000. Karena super admin melihat angka yang
 * benar, selisihnya cuma ketahuan kalau ada yang kebetulan membandingkan dua
 * layar yang sama dari dua akun berbeda. Itu yang terjadi, dan butuh berbulan.
 *
 * ============ ATURANNYA ============
 *
 * Kalau sebuah tabel punya LEBIH DARI SATU kolom outlet yang menentukan
 * kepemilikan, dan policy SELECT-nya memeriksa izin per-OUTLET
 * (`is_admin_of_outlet` / `has_outlet_scope`), maka SETIAP kolom outlet itu
 * harus ikut diperiksa di salah satu policy select-nya.
 *
 * Kalau izinnya per-BU (`has_bu_scope` / `is_bu_admin` atas
 * `business_unit_id`), tabel itu TIDAK kena aturan ini: admin outlet mana pun
 * di BU itu sudah bisa membaca seluruh barisnya, jadi tidak ada baris yang
 * bisa hilang diam-diam.
 *
 * Kolom yang jelas BUKAN penentu kepemilikan (jejak "siapa yang mengubah",
 * penunjuk tempat foto) dikecualikan dengan menyebutkannya di sini — sekali,
 * dengan alasannya, bukan dengan melonggarkan polanya.
 */
const fs = require('fs');
const path = require('path');

const AKAR = path.dirname(__dirname);
let gagal = 0;
const salah = (pesan) => {
  gagal++;
  console.error(`❌ ${pesan}`);
};

const tanpaKomentarSql = (sql) =>
  sql
    .split('\n')
    .map((b) => (b.trim().startsWith('--') ? '' : b))
    .join('\n');

// ---------------------------------------------------------------
// Kolom yang BUKAN penentu kepemilikan baris.
//
// Masing-masing disebut beserta alasannya: daftar pengecualian tanpa alasan
// akan tumbuh tiap kali ada audit yang merah, dan berhenti menjaga apa pun.
// ---------------------------------------------------------------
const BUKAN_PENENTU = {
  'attendance_records.nbm_outlet_changed_by': 'jejak SIAPA yang mengoreksi basis, bukan outlet',
  'asset_items.photo_outlet_id': 'penunjuk tempat berkas foto disimpan, bukan pemilik barisnya',
  'asset_items.foto_asal_outlet_id': 'penunjuk foto warisan dari BU asal (0179), bukan pemilik barisnya',
  'stock_movements.ref_outlet_id': 'outlet LAWAN pada mutasi antar outlet; barisnya sendiri milik `outlet_id`'
};

const berkas = fs
  .readdirSync(path.join(AKAR, 'supabase/migrations'))
  .filter((f) => f.endsWith('.sql'))
  .sort();

/** Kolom outlet per tabel, dikumpulkan dari create table + alter table. */
const kolomOutlet = new Map();
/** Teks seluruh policy SELECT per tabel (digabung dari semua migration). */
const policySelect = new Map();
/** Tabel yang punya policy select memakai pemeriksaan per-OUTLET. */
const perOutlet = new Set();

const tambahKolom = (tabel, kolom) => {
  if (!kolomOutlet.has(tabel)) kolomOutlet.set(tabel, new Set());
  kolomOutlet.get(tabel).add(kolom);
};

for (const f of berkas) {
  const sql = tanpaKomentarSql(fs.readFileSync(path.join(AKAR, 'supabase/migrations', f), 'utf8'));

  for (const m of sql.matchAll(/create table (?:if not exists )?(\w+)\s*\(([\s\S]*?)\n\);/g)) {
    const [, tabel, isi] = m;
    for (const k of isi.matchAll(/^\s*(\w*outlet\w*)\s+uuid/gm)) tambahKolom(tabel, k[1]);
  }
  for (const m of sql.matchAll(/alter table (\w+)\s+add column (?:if not exists )?(\w*outlet\w*) uuid/g)) {
    tambahKolom(m[1], m[2]);
  }

  // Policy SELECT: badan `using (...)` sampai penutupnya.
  for (const m of sql.matchAll(/create policy (\w+) on ([\w.]+)([\s\S]*?);\n/g)) {
    const [, , tabelPenuh, sisa] = m;
    if (!/for select/i.test(sisa)) continue;
    const tabel = tabelPenuh.replace(/^public\./, '');
    policySelect.set(tabel, (policySelect.get(tabel) ?? '') + '\n' + sisa);
    if (/is_admin_of_outlet\s*\(|has_outlet_scope\s*\(/.test(sisa)) perOutlet.add(tabel);
  }
}

if (kolomOutlet.size < 5) {
  salah(`hanya ${kolomOutlet.size} tabel ber-kolom outlet terbaca — polanya kemungkinan berubah, dan audit ini jadi longgar.`);
}
if (!policySelect.has('attendance_records')) {
  salah('policy select `attendance_records` tidak terbaca — audit ini kehilangan sasarannya.');
}

let diperiksa = 0;
for (const [tabel, kolom] of [...kolomOutlet].sort()) {
  const dipakai = [...kolom].filter((k) => !BUKAN_PENENTU[`${tabel}.${k}`]);
  if (dipakai.length < 2) continue;
  if (!perOutlet.has(tabel)) continue; // izinnya per-BU: seluruh BU bisa membacanya
  diperiksa += 1;

  const badan = policySelect.get(tabel) ?? '';
  const hilang = dipakai.filter((k) => !new RegExp(`\\b${k}\\b`).test(badan));
  if (hilang.length) {
    salah(
      `${tabel}: izin bacanya per-OUTLET, tapi kolom ${hilang.map((h) => `\`${h}\``).join(', ')} ` +
        `tidak pernah ikut diperiksa di policy select mana pun. ` +
        `Baris yang dimiliki lewat kolom itu akan HILANG dari layar admin outlet — tanpa galat, cuma angka yang lebih kecil.`
    );
  }
}

if (!diperiksa) {
  salah('tidak ada satu pun tabel yang masuk aturan ini — berarti polanya tidak lagi mengenali apa pun, dan audit ini cuma stempel.');
}

// ---------------------------------------------------------------
// Penjagaan khusus kasus yang dilaporkan: rekap NBM memakai outlet BASIS,
// jadi admin outlet BASIS harus bisa membacanya. Diperiksa dengan nama
// policynya supaya penghapusan 0192 tidak lolos hanya karena kolomnya masih
// disebut policy lain yang maksudnya berbeda.
// ---------------------------------------------------------------
const att = policySelect.get('attendance_records') ?? '';
if (!/nbm_outlet_id is not null and is_admin_of_outlet\(auth\.uid\(\), nbm_outlet_id\)/.test(att)) {
  salah(
    'attendance_records: admin outlet BASIS tidak bisa membaca presensi staffnya (0192). ' +
      'Rekap NBM memakai `nbm_outlet_id`; tanpa policy ini, hari-hari yang absennya di outlet lain hilang dari rekap dan upahnya kurang tanpa ada yang tahu.'
  );
}

// Fotonya ikut, kalau tidak perbaikannya cuma setengah: baris muncul, foto
// tidak — dan kolom foto yang kosong terbaca seperti "orangnya tidak berfoto".
const selfie = policySelect.get('storage.objects') ?? '';
if (!/ar\.nbm_outlet_id is not null\s*\n?\s*and is_admin_of_outlet\(auth\.uid\(\), ar\.nbm_outlet_id\)/.test(selfie)) {
  salah(
    'storage.objects (selfie presensi): admin outlet BASIS bisa melihat barisnya tapi tidak fotonya — ' +
      'dan kolom foto yang kosong terbaca persis seperti "orangnya tidak mengirim foto".'
  );
}

console.log('');
if (gagal === 0) console.log(`Izin baca ${diperiksa} tabel ber-dua-outlet sejalan dengan kolom yang menentukan kepemilikannya. ✅`);
else console.error(`${gagal} masalah ditemukan.`);
process.exit(gagal === 0 ? 0 : 1);
