import { supabase } from '../../config/supabase-client.js';
import { compressImage } from '../../core/image-compress.js';
import { ambilSemua, ambilPerPotong } from '../../core/ambil-semua.js';
import { argumenRpc } from '../../core/rpc-args.js';

// ---- Util ----

/** Jumlah hari kalender inklusif antara dua tanggal 'YYYY-MM-DD'. */
export function countDaysInclusive(startDate, endDate) {
  const s = new Date(startDate + 'T00:00:00');
  const e = new Date(endDate + 'T00:00:00');
  return Math.floor((e - s) / 86400000) + 1;
}

async function currentUserId() {
  const {
    data: { user }
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

// ---- Jenis cuti ----

/** Jenis cuti aktif yang berlaku untuk BU ini (global + khusus BU). */
export async function listLeaveTypes(businessUnitId) {
  const { data, error } = await supabase
    .from('leave_types')
    .select('id, name, deducts_quota, requires_attachment, default_quota, business_unit_id, is_active')
    .or(`business_unit_id.is.null,business_unit_id.eq.${businessUnitId}`)
    .eq('is_active', true)
    .order('name');
  if (error) throw error;
  return data ?? [];
}

export async function createLeaveType({ businessUnitId, name, deducts_quota, requires_attachment, default_quota }) {
  const { error } = await supabase.from('leave_types').insert({
    business_unit_id: businessUnitId,
    name,
    deducts_quota: !!deducts_quota,
    requires_attachment: !!requires_attachment,
    default_quota: deducts_quota ? default_quota ?? null : null
  });
  if (error) throw error;
}

export async function updateLeaveType(id, { name, deducts_quota, requires_attachment, is_active, default_quota }) {
  const { error } = await supabase
    .from('leave_types')
    .update({ name, deducts_quota, requires_attachment, is_active, default_quota: deducts_quota ? default_quota ?? null : null })
    .eq('id', id);
  if (error) throw error;
}

export async function deleteLeaveType(id) {
  const { error } = await supabase.from('leave_types').delete().eq('id', id);
  if (error) throw error;
}

// ---- Hak & jatah cuti per jenis (entitlements) ----

/** Hari terpakai (approved) per jenis cuti untuk satu user, di satu tahun. */
async function usedDaysByType(userId, year) {
  const { data, error } = await supabase
    .from('leave_requests')
    .select('leave_type_id, day_count')
    .eq('user_id', userId)
    .eq('status', 'approved')
    .gte('start_date', `${year}-01-01`)
    .lte('start_date', `${year}-12-31`);
  if (error) throw error;
  const map = {};
  for (const r of data ?? []) map[r.leave_type_id] = (map[r.leave_type_id] ?? 0) + (r.day_count ?? 0);
  return map;
}

/**
 * Tahun berjalan menurut WIB, bukan jam perangkat.
 *
 * Jatah cuti TIDAK disimpan sebagai angka sisa — yang disimpan hanya
 * `quota_days`, sedangkan pemakaian dihitung ulang dari cuti disetujui pada
 * tahun berjalan. Jadi jatah otomatis penuh lagi setiap 1 Januari, tanpa proses
 * reset apa pun. Yang penting tahunnya konsisten WIB: kalau memakai jam
 * perangkat, HP yang zona waktunya di belakang WIB masih menghitung tahun lama
 * di dini hari 1 Januari.
 */
function tahunBerjalanWIB() {
  const w = new Date(Date.now() + 7 * 3600000);
  return w.getUTCFullYear();
}

/** Ringkasan hak & sisa jatah per jenis untuk staff yang login (tahun berjalan). */
export async function getMyEntitlementSummary() {
  const uid = await currentUserId();
  if (!uid) return [];
  const year = tahunBerjalanWIB();
  const [{ data, error }, used] = await Promise.all([
    supabase.from('leave_entitlements').select('leave_type_id, quota_days, leave_types(name, deducts_quota)').eq('user_id', uid),
    usedDaysByType(uid, year)
  ]);
  if (error) throw error;
  return (data ?? [])
    .map((e) => ({
      leave_type_id: e.leave_type_id,
      name: e.leave_types?.name ?? '-',
      has_quota: !!e.leave_types?.deducts_quota,
      quota_days: e.quota_days == null ? null : Number(e.quota_days),
      used: used[e.leave_type_id] ?? 0
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Jenis cuti yang BOLEH diajukan staff yang login (dari entitlements). */
export async function listAllowedLeaveTypes() {
  const uid = await currentUserId();
  if (!uid) return [];
  const { data, error } = await supabase
    .from('leave_entitlements')
    .select('leave_types(id, name, requires_attachment, is_active)')
    .eq('user_id', uid);
  if (error) throw error;
  return (data ?? [])
    .map((e) => e.leave_types)
    .filter((t) => t && t.is_active)
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ---- Admin: kelola hak & jatah per staff ----

export async function listStaffEntitlements(userId) {
  const { data, error } = await supabase.from('leave_entitlements').select('leave_type_id, quota_days').eq('user_id', userId);
  if (error) throw error;
  return data ?? [];
}

export async function setStaffEntitlement(userId, leaveTypeId, quotaDays) {
  const { error } = await supabase
    .from('leave_entitlements')
    .upsert({ user_id: userId, leave_type_id: leaveTypeId, quota_days: quotaDays }, { onConflict: 'user_id,leave_type_id' });
  if (error) throw error;
}

export async function removeStaffEntitlement(userId, leaveTypeId) {
  const { error } = await supabase.from('leave_entitlements').delete().eq('user_id', userId).eq('leave_type_id', leaveTypeId);
  if (error) throw error;
}

/**
 * ADMIN. Bahan mentah untuk layar "Sisa Cuti semua staff".
 *
 * Memulangkan data MENTAH, bukan tabel jadi — aritmetikanya ada di
 * `sisa-cuti.js` supaya bisa diuji tanpa database. Berkas ini hanya mengambil.
 *
 * ============ KENAPA SATU PERMINTAAN PER TABEL, BUKAN PER STAFF ============
 *
 * Tab "Hak & Jatah" memanggil `listStaffEntitlements(userId)` satu per satu —
 * wajar di sana, karena ia membuka satu staff pada satu waktu. Di sini pola itu
 * berarti 40 staff = 40 permintaan berurutan, dan layarnya menggantung belasan
 * detik di wifi outlet.
 *
 * ============ DAN KENAPA LEWAT `ambilSemua` ============
 *
 * PostgREST memotong jawaban di ~1.000 baris TANPA error. Satu BU dengan 40
 * staff yang masing-masing mengajukan cuti sebulan sekali sudah melewati itu
 * dalam dua tahun — dan yang terjadi bukan galat, melainkan beberapa staff
 * yang sisanya terlihat lebih besar daripada seharusnya. Persis bentuk yang
 * sudah pernah memakan waktu di resep.
 */
/** Setelan cuti satu BU. Gagal dibaca = kembali ke perilaku lama, bukan ke
 *  perilaku ketat: layar yang diam-diam mengetatkan aturan karena satu
 *  permintaan gagal lebih berbahaya daripada layar yang longgar — yang kedua
 *  terlihat, yang pertama tidak. */
export async function getSetelanCuti(businessUnitId) {
  const { data, error } = await supabase
    .from('business_units')
    .select('leave_quota_mode, leave_allow_negative')
    .eq('id', businessUnitId)
    .maybeSingle();
  if (error) return { leave_quota_mode: 'per_orang', leave_allow_negative: true };
  return {
    leave_quota_mode: data?.leave_quota_mode ?? 'per_orang',
    leave_allow_negative: data?.leave_allow_negative ?? true
  };
}

/** Simpan setelan cuti BU lewat RPC (0210) — bukan UPDATE langsung ke
 *  `business_units`, yang memuat kolom di luar wewenang admin BU. */
export async function simpanSetelanCuti(businessUnitId, { mode, bolehMinus }) {
  const { error } = await supabase.rpc('atur_setelan_cuti', {
    p_bu: businessUnitId,
    p_mode: mode,
    p_boleh_minus: bolehMinus
  });
  if (error) throw error;
}

export async function dataSisaCutiBu(businessUnitId, tahun) {
  const staff = await listBuStaff(businessUnitId);
  const ids = staff.map((s) => s.user_id).filter(Boolean);
  if (!ids.length) {
    return { staff: [], jenis: [], entitlements: [], pengajuan: [], setelan: await getSetelanCuti(businessUnitId) };
  }

  const [jenis, entitlements, pengajuan, setelan] = await Promise.all([
    listLeaveTypesForAdmin(businessUnitId),
    // `.in()` dipecah: seribu UUID di query string menghasilkan URL puluhan
    // kilobyte, dan itu ditolak sebelum sampai ke database.
    ambilPerPotong(ids, async (potong) =>
      ambilSemua(async (dari, sampai) =>
        supabase
          .from('leave_entitlements')
          .select('user_id, leave_type_id, quota_days')
          .in('user_id', potong)
          .range(dari, sampai)
      )
    ),
    ambilSemua(async (dari, sampai) =>
      supabase
        .from('leave_requests')
        .select('user_id, leave_type_id, day_count, status, start_date')
        .eq('business_unit_id', businessUnitId)
        // Hanya dua status yang dipakai perhitungan. `rejected` & `cancelled`
        // disaring DI SERVER, bukan di browser: keduanya tidak pernah dipakai
        // di layar ini, dan membawanya pulang cuma memperbesar peluang
        // pemotongan ~1.000 baris mengenai data yang benar-benar dibutuhkan.
        .in('status', ['approved', 'pending'])
        .gte('start_date', `${tahun}-01-01`)
        .lte('start_date', `${tahun}-12-31`)
        .range(dari, sampai)
    ),
    getSetelanCuti(businessUnitId)
  ]);

  return { staff, jenis, entitlements, pengajuan, setelan };
}

// ---- Pengajuan (staff) ----

export async function listMyLeaveRequests() {
  // Wajib disaring eksplisit: RLS cuti mengizinkan ADMIN membaca pengajuan
  // staff lain, jadi tanpa filter ini akun admin akan melihat pengajuan orang
  // lain di daftar "riwayat pengajuan saya" pada Staff App.
  const uid = await currentUserId();
  if (!uid) return [];
  const { data, error } = await supabase
    .from('leave_requests')
    .select('id, start_date, end_date, day_count, reason, status, review_note, attachment_path, created_at, start_date_awal, end_date_awal, day_count_awal, leave_types(name)')
    .eq('user_id', uid)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function submitLeaveRequest({ businessUnitId, outletId, leaveTypeId, startDate, endDate, reason, file }) {
  const uid = await currentUserId();
  if (!uid) throw new Error('Sesi tidak ditemukan, silakan login ulang.');
  const dayCount = countDaysInclusive(startDate, endDate);

  const { data: record, error } = await supabase
    .from('leave_requests')
    .insert({
      user_id: uid,
      business_unit_id: businessUnitId,
      outlet_id: outletId || null,
      leave_type_id: leaveTypeId,
      start_date: startDate,
      end_date: endDate,
      day_count: dayCount,
      reason: reason || null
    })
    .select()
    .single();
  if (error) throw error;

  if (file) {
    // compressImage mengembalikan file APA ADANYA kalau bukan gambar, jadi PDF
    // surat dokter lewat tanpa disentuh sama sekali.
    const kecil = await compressImage(file, { preset: 'bukti' });
    const ext = (kecil.name?.split('.').pop() || 'dat').toLowerCase();
    const path = `${uid}/${record.id}.${ext}`;
    const { error: upErr } = await supabase.storage
      .from('leave-attachments')
      .upload(path, kecil, { upsert: true, contentType: kecil.type || 'application/octet-stream' });
    if (upErr) throw upErr;
    const { error: updErr } = await supabase.from('leave_requests').update({ attachment_path: path }).eq('id', record.id);
    if (updErr) throw updErr;
    record.attachment_path = path;
  }
  return record;
}

export async function cancelLeaveRequest(id) {
  const { error } = await supabase.from('leave_requests').update({ status: 'cancelled' }).eq('id', id);
  if (error) throw error;
}

export async function getAttachmentUrl(path) {
  if (!path) return null;
  const { data, error } = await supabase.storage.from('leave-attachments').createSignedUrl(path, 600);
  if (error) throw error;
  return data?.signedUrl ?? null;
}

// ---- Admin ----

/**
 * @param {object} o
 *   dari/sampai  'YYYY-MM-DD' opsional — disaring pada TANGGAL CUTI yang
 *                BERSINGGUNGAN dengan rentang, bukan yang mulai di dalamnya.
 *
 * ============ BERSINGGUNGAN, BUKAN "MULAI DI DALAM RENTANG" ============
 *
 * Cuti 28 Sep – 3 Okt TIDAK mulai di bulan Oktober. Kalau saringannya memakai
 * `start_date >= dari`, cuti itu hilang dari daftar Oktober — padahal orangnya
 * memang tidak masuk tanggal 1, 2, dan 3. Admin yang menyusun jadwal shift
 * Oktober melihat daftar yang bersih dan menugaskan orang yang sedang cuti.
 *
 * Jadi syaratnya: mulai sebelum/pada `sampai`, DAN berakhir pada/sesudah
 * `dari`.
 */
export async function listLeaveRequestsForAdmin({ businessUnitId, status, dari = null, sampai = null }) {
  let query = supabase
    .from('leave_requests')
    .select(
      'id, start_date, end_date, day_count, reason, status, review_note, attachment_path, created_at, user_id, ' +
        // Jejak 0117: tanggal yang DIAJUKAN, kalau admin mempersempitnya.
        'start_date_awal, end_date_awal, day_count_awal, ' +
        // Jejak 0178, dan kolom-kolom yang dituntut pesan WhatsApp/Telegram.
        // `leave_type_id` ikut supaya dialog Revisi bisa memilihnya kembali —
        // tanpa itu dropdown jenisnya terbuka kosong dan revisi apa pun
        // diam-diam mengganti jenis cutinya.
        'leave_type_id, business_unit_id, revisi_ke, direvisi_at, direvisi_by_nama, alasan_revisi, ' +
        // `reviewer` dinamai eksplisit lewat kolom FK-nya. `sales` pernah kena
        // masalah ini: begitu sebuah tabel punya DUA FK ke `user_profiles`,
        // embed polos jadi ambigu dan PostgREST menolak SELURUH query.
        'user_profiles!user_id(full_name), reviewer:user_profiles!reviewed_by(full_name), leave_types(name, deducts_quota), outlets!outlet_id(name), business_units!business_unit_id(name)'
    )
    .eq('business_unit_id', businessUnitId)
    .order('created_at', { ascending: false })
    .limit(300);
  if (status) query = query.eq('status', status);
  if (sampai) query = query.lte('start_date', sampai);
  if (dari) query = query.gte('end_date', dari);
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

/**
 * Aktivitas cuti terbaru LINTAS-BU untuk dashboard admin (RLS yang membatasi).
 * Cursor waktu lewat `before` (created_at).
 */
export async function listRecentLeaveActivity({ limit = 25, before = null } = {}) {
  let query = supabase
    .from('leave_requests')
    .select('created_at, reviewed_at, status, start_date, end_date, user_profiles!user_id(full_name), leave_types(name), business_units!business_unit_id(name)')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (before) query = query.lt('created_at', before);
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

/**
 * Setujui / tolak cuti. Saat MENYETUJUI, tanggalnya boleh dipersempit.
 *
 * LEWAT RPC, bukan `.update()` langsung — dan itu bukan sekadar kerapian.
 *
 * Aturan "hanya boleh dipersempit", perhitungan ulang `day_count`, dan
 * penyalinan tanggal asli ke kolom `*_awal` semuanya ada di server (0117).
 * Kalau layar menulis langsung ke tabelnya, ketiganya harus ditirukan di sisi
 * klien — dan tiruan aturan selalu menyimpang dari aslinya, biasanya pada
 * kasus yang paling jarang dicoba.
 *
 * Yang paling merugikan dari ketiganya adalah `day_count`: kalau ia tertinggal
 * di angka pengajuan, jatah cuti orangnya terpotong sebesar hari yang tidak
 * jadi ia pakai — dan baris tanggalnya sendiri sudah benar, jadi tidak ada
 * yang terlihat janggal sampai jatahnya habis lebih cepat dari seharusnya.
 *
 * `startDate`/`endDate` boleh null = pakai tanggal pengajuan apa adanya.
 */
export async function reviewLeaveRequest(id, { status, reviewNote, startDate = null, endDate = null }) {
  const { error } = await supabase.rpc('setujui_cuti', {
    p_id: id,
    p_status: status,
    p_note: reviewNote || null,
    p_start: startDate || null,
    p_end: endDate || null
  });
  if (error) throw error;
}

/**
 * Revisi cuti yang SUDAH diputuskan.
 *
 * Dipisah dari `reviewLeaveRequest` karena aturannya memang berbeda: jalur
 * persetujuan hanya boleh MEMPERSEMPIT rentang yang diajukan, jalur ini tidak
 * dibatasi — dengan ganti rugi berupa alasan wajib dan jejak perevisinya.
 */
export async function revisiCuti({ id, status, startDate, endDate, leaveTypeId, note, alasan }) {
  const { data, error } = await supabase.rpc(
    'revisi_cuti',
    argumenRpc({
      p_id: id,
      p_status: status,
      p_start: startDate,
      p_end: endDate,
      p_type: leaveTypeId || null,
      p_note: note ?? '',
      p_alasan: alasan
    })
  );
  if (error) throw error;
  return data ?? {};
}

/** Jenis cuti yang bisa dikelola admin (global + BU ini), termasuk yang nonaktif. */
export async function listLeaveTypesForAdmin(businessUnitId) {
  const { data, error } = await supabase
    .from('leave_types')
    .select('id, name, deducts_quota, requires_attachment, default_quota, business_unit_id, is_active')
    .or(`business_unit_id.is.null,business_unit_id.eq.${businessUnitId}`)
    .order('business_unit_id', { nullsFirst: true })
    .order('name');
  if (error) throw error;
  return data ?? [];
}

/**
 * Daftar staff di sebuah BU, untuk layar admin (Jatah Cuti, Laporan).
 *
 * Lewat RPC security-definer, BUKAN select langsung ke `membership_scopes`.
 * Alasannya penting dan sempat salah dua kali:
 *
 *   1. Untuk STAFF BIASA, RLS hanya membuka baris milik sendiri
 *      (`membership_scopes_select_own`).
 *   2. Untuk ADMIN OUTLET juga — karena `membership_scopes_select_admin`
 *      memakai `is_bu_admin()`, yang HANYA mencakup super_admin dan bu_admin.
 *
 * Jadi select langsung "berhasil" tapi mengembalikan SATU baris: si pemanggil.
 * Bukan daftar kosong yang mencurigakan, melainkan daftar berisi satu nama yang
 * terlihat masuk akal — laporan penggajian yang terpotong tetap terlihat sah.
 *
 * RPC `list_bu_staff_for_admin` menentukan cakupannya sendiri sesuai peran:
 * super/bu_admin dapat seluruh BU, outlet_admin dapat outlet yang diadminkan.
 *
 * Staff NONAKTIF disembunyikan secara default. `includeInactive: true` dipakai
 * LAPORAN saja — orang yang bekerja bulan lalu lalu keluar tetap harus
 * terhitung di laporan bulan lalu. Menyembunyikannya berarti menulis ulang
 * sejarah: total jam dan gaji jadi tidak cocok dengan kenyataan.
 */
/**
 * @param {object} [opsi]
 * @param {boolean} [opsi.includeInactive]
 * @param {string|null} [opsi.outletId] saring ke staff yang cakupannya di
 *   outlet itu (0139). `null` = seluruh BU, perilaku sebelumnya.
 */
export async function listBuStaff(businessUnitId, { includeInactive = false, outletId = null } = {}) {
  // `p_outlet_id` SELALU dikirim, tidak pernah `undefined`.
  //
  // `JSON.stringify` membuang kunci bernilai `undefined`, dan PostgREST memilih
  // fungsi berdasarkan HIMPUNAN NAMA argumen yang dikirim. Kunci yang hilang
  // bukan berarti "pakai defaultnya" — ia mengubah fungsi mana yang dicari.
  const { data, error } = await supabase.rpc('list_bu_staff_for_admin', {
    p_business_unit_id: businessUnitId,
    p_include_inactive: includeInactive,
    p_outlet_id: outletId ?? null
  });
  if (error) throw error;
  return (data ?? []).sort((a, b) => String(a.full_name).localeCompare(String(b.full_name)));
}
