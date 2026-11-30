/**
 * SABOTASE: presensi terlihat admin outlet basis (0192).
 *
 * ============ KENAPA BERKAS INI ADA ============
 *
 * Bug yang diperbaiki 0192 hidup berbulan-bulan tanpa ada yang bisa
 * menunjuknya: penolakan RLS pada SELECT bukan galat, ia cuma mengembalikan
 * baris lebih sedikit. Rekap NBM tetap tampil rapi, namanya tetap ada, cuma
 * Rp88.000 alih-alih Rp132.000 — dan karena super admin melihat angka yang
 * benar, selisihnya baru ketahuan saat ada yang kebetulan membandingkan dua
 * layar yang sama dari dua akun berbeda.
 *
 * Perbaikannya berupa SATU policy. Satu baris yang hilang mengembalikan
 * keadaan semula, dengan cara yang sama tidak terlihatnya. Dan satu baris yang
 * terlalu longgar membuka presensi orang yang bukan urusannya — sama-sama
 * tanpa galat.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AKAR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const P = (rel) => path.join(AKAR, rel);

const MIG = 'supabase/migrations/0192_presensi_terlihat_admin_outlet_basis.sql';

const BERKAS = [MIG];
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

const PG = 'tools/test-migrasi-0192.mjs';
const AUDIT = 'tools/audit-rls-dua-outlet.cjs';

for (const p of [PG, AUDIT]) pastikanHijau(p);

// =====================================================================
console.log('SABOTASE: PINTUNYA DITUTUP LAGI');
// =====================================================================

// Persis keadaan sebelum 0192 — dan gejalanya cuma angka yang lebih kecil.
sabotase(
  'policy admin outlet basis dihapus (rekap NBM kembali kurang)',
  MIG,
  `create policy attendance_select_admin_outlet_basis on attendance_records
  for select using (
    nbm_outlet_id is not null and is_admin_of_outlet(auth.uid(), nbm_outlet_id)
  );`,
  '',
  PG
);

// `is_bu_admin` tidak mencakup admin OUTLET — itu persis pintu yang sudah ada
// sejak 0011 dan yang meleset pada kasus ini.
sabotase(
  'diganti pemeriksaan BU (admin outlet tetap tidak kebagian)',
  MIG,
  '    nbm_outlet_id is not null and is_admin_of_outlet(auth.uid(), nbm_outlet_id)\n  );',
  '    nbm_outlet_id is not null and is_bu_admin(auth.uid(), nbm_business_unit_id)\n  );',
  PG
);

// =====================================================================
console.log('\nSABOTASE: PINTUNYA DIBUKA TERLALU LEBAR');
// =====================================================================

// Tanpa pembatas kolomnya, SIAPA PUN yang admin outlet mana pun bisa membaca
// presensi seluruh orang — termasuk yang basisnya di outlet lain.
sabotase(
  'pembatas outletnya dibuang (presensi orang lain ikut terbuka)',
  MIG,
  '    nbm_outlet_id is not null and is_admin_of_outlet(auth.uid(), nbm_outlet_id)',
  '    nbm_outlet_id is not null',
  PG
);

// =====================================================================
console.log('\nSABOTASE: FOTONYA TERTINGGAL');
// =====================================================================

// Perbaikan setengah: barisnya muncul, fotonya tidak — dan kolom foto yang
// kosong terbaca persis seperti "orangnya tidak mengirim foto".
sabotase(
  'cabang foto untuk admin outlet basis dibuang',
  MIG,
  `      or exists (
        select 1 from attendance_records ar
        where (ar.clock_in_photo_path = storage.objects.name or ar.clock_out_photo_path = storage.objects.name)
          and ar.nbm_outlet_id is not null
          and is_admin_of_outlet(auth.uid(), ar.nbm_outlet_id)
      )`,
  '',
  PG
);

sabotase(
  'cabang foto pemiliknya sendiri ikut hilang saat ditulis ulang',
  MIG,
  `      or exists (
        select 1 from attendance_records ar
        where ar.user_id = auth.uid()
          and (ar.clock_in_photo_path = storage.objects.name or ar.clock_out_photo_path = storage.objects.name)
      )`,
  '',
  PG
);

sabotase(
  'cabang admin outlet fisik hilang saat ditulis ulang',
  MIG,
  '      is_admin_of_outlet(auth.uid(), (storage.foldername(name))[1]::uuid)',
  '      false',
  PG
);

console.log('');
if (gagal === 0) console.log('Semua sabotase tertangkap. ✅');
else console.error(`${gagal} sabotase LOLOS — pemeriksanya belum cukup.`);
process.exit(gagal === 0 ? 0 : 1);
