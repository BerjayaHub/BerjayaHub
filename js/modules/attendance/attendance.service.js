import { supabase } from '../../config/supabase-client.js';
import { compressImage } from '../../core/image-compress.js';
import { getMyBaseScope } from '../../core/base-scope.js';
import { ambilSemua } from '../../core/ambil-semua.js';
import { isoFrom, isoTo } from '../../core/dates.js';

/**
 * Lokasi untuk keperluan PENCATATAN (bukan penentuan area).
 *
 * Tetap gagal-diam (`null`) karena presensi tidak boleh batal hanya karena
 * koordinatnya tidak dapat — yang menentukan area sudah diputuskan lebih dulu
 * lewat `dapatkanLokasi()` di core/geolocation.js, yang punya pesan kesalahan
 * sendiri.
 *
 * Bedanya dengan versi lama: akurasi tinggi, waktu tunggu lebih masuk akal, dan
 * fix berumur <30 detik boleh dipakai ulang. Timeout 5 detik dulu memotong
 * pencarian tepat sebelum GPS berhasil mengunci di dalam ruangan.
 */
export function getGeolocation() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }
    );
  });
}

/** Jarak dalam meter antara 2 titik koordinat (Haversine), dipakai untuk cek geofence di sisi client. */
export function distanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export async function getOutletGeofence(outletId) {
  const { data, error } = await supabase
    .from('outlets')
    .select('id, name, latitude, longitude, geofence_radius_m')
    .eq('id', outletId)
    .single();
  if (error) throw error;
  return data;
}

/**
 * Atur titik & radius geofence outlet.
 *
 * `.select()` WAJIB — alasannya sama dengan `setOutletWorkHours()`: policy
 * `outlets_update` hanya membuka untuk admin BU, dan penolakannya tidak
 * berbentuk error. Geofence yang "tersimpan" padahal tidak adalah cara paling
 * halus untuk membuat seluruh staf sebuah outlet gagal clock in.
 */
export async function setOutletLocation(outletId, { latitude, longitude, geofence_radius_m }) {
  const { data, error } = await supabase
    .from('outlets')
    .update({ latitude, longitude, geofence_radius_m })
    .eq('id', outletId)
    .select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('Tidak tersimpan — lokasi & geofence outlet hanya bisa diubah Admin BU atau Super Admin.');
}

export async function listOutletsWithGeofence(businessUnitId) {
  const { data, error } = await supabase
    .from('outlets')
    .select('id, name, latitude, longitude, geofence_radius_m, clock_in_time, clock_out_time, reminder_enabled')
    .eq('business_unit_id', businessUnitId)
    .order('name');
  if (error) throw error;
  return data ?? [];
}

/**
 * Atur jam kerja outlet (dipakai buat reminder clock in) + on/off reminder-nya.
 *
 * `.select()` WAJIB. Policy `outlets_update` mensyaratkan **admin BU** — admin
 * outlet tidak termasuk. Dan penolakan RLS pada UPDATE bukan error: PostgREST
 * membalas sukses dengan 0 baris. Tanpa pemeriksaan ini admin outlet mengubah
 * jam kerja, melihat notifikasi hijau, dan tidak ada yang berubah sama sekali —
 * di modul yang menentukan apakah orang bisa clock in atau tidak.
 */
export async function setOutletWorkHours(outletId, { clock_in_time, clock_out_time, reminder_enabled }) {
  const { data, error } = await supabase
    .from('outlets')
    .update({ clock_in_time: clock_in_time || null, clock_out_time: clock_out_time || null, reminder_enabled })
    .eq('id', outletId)
    .select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('Tidak tersimpan — pengaturan outlet hanya bisa diubah Admin BU atau Super Admin.');
}

/**
 * ID user yang sedang login.
 *
 * PENTING: query "milik saya" WAJIB menyaring user_id secara eksplisit dan
 * TIDAK boleh menggantungkan diri pada RLS. RLS presensi sengaja mengizinkan
 * ADMIN membaca baris staff lain (untuk rekap & koreksi), jadi query tanpa
 * filter akan mengembalikan baris ORANG LAIN untuk akun ber-role admin —
 * persis penyebab bug "admin terlihat sudah clock in padahal belum".
 */
async function currentUserId() {
  const {
    data: { user }
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

/**
 * Sesi presensi yang MASIH TERBUKA milik user yang login — apa pun tanggalnya.
 *
 * Ini yang membuat shift malam bisa clock out esok paginya. Halaman presensi
 * dulu hanya memakai `getMyTodaySession()`, yang bertanya "apa saya clock in
 * HARI INI". Untuk yang masuk 6 Agustus 22:00, pada 7 Agustus jam 07:00
 * jawabannya "tidak" — sesinya tak terlihat, tombol Clock Out tak pernah
 * muncul, dan orangnya malah bisa clock in lagi sementara baris kemarin
 * menggantung selamanya tanpa jam pulang.
 *
 * `maxJam` membatasinya, dan batas itu penting: tanpa batas, satu sesi yang
 * lupa ditutup tiga hari lalu akan terus tampil "sedang bekerja" dan memblokir
 * presensi hari ini. Shift yang benar-benar berjalan lebih dari 18 jam tidak
 * ada; yang lewat dari itu hampir pasti lupa clock out, dan itu urusan koreksi
 * admin — bukan sesuatu yang boleh menyandera presensi berikutnya.
 */
export async function getMyOpenSession(maxJam = 18) {
  const uid = await currentUserId();
  if (!uid) return null;
  const batas = new Date(Date.now() - maxJam * 3600 * 1000).toISOString();
  const { data, error } = await supabase
    .from('attendance_records')
    .select('*')
    .eq('user_id', uid)
    .is('clock_out_at', null)
    .gte('clock_in_at', batas)
    .order('clock_in_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/**
 * Sesi terbuka yang sudah TERLALU LAMA (lewat `maxJam`) — hampir pasti lupa
 * clock out. Tidak dipakai untuk alur presensi, hanya untuk memberi tahu
 * orangnya supaya minta koreksi ke admin. Baris menggantung yang tidak pernah
 * disebut akan diam-diam hilang dari perhitungan NBM.
 */
export async function getMySesiTertinggal(maxJam = 18) {
  const uid = await currentUserId();
  if (!uid) return null;
  const batas = new Date(Date.now() - maxJam * 3600 * 1000).toISOString();
  const { data, error } = await supabase
    .from('attendance_records')
    .select('id, clock_in_at, outlet_id')
    .eq('user_id', uid)
    .is('clock_out_at', null)
    .lt('clock_in_at', batas)
    .order('clock_in_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return null;
  return data;
}

/**
 * Sesi presensi milik user HARI INI (WIB), terbuka maupun sudah clock out.
 * Dipakai untuk memastikan clock-in cuma sekali sehari: kalau hari ini sudah
 * ada baris (walau sudah clock out), staff tidak boleh clock-in lagi.
 */
export async function getMyTodaySession() {
  const uid = await currentUserId();
  if (!uid) return null;
  // Awal hari waktu Jakarta (WIB, UTC+7), dihitung tanpa bergantung timezone device.
  const now = new Date();
  const wib = new Date(now.getTime() + 7 * 3600 * 1000);
  const startWibUtc = new Date(Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), wib.getUTCDate(), 0, 0, 0) - 7 * 3600 * 1000);
  const { data, error } = await supabase
    .from('attendance_records')
    .select('*')
    .eq('user_id', uid)
    .gte('clock_in_at', startWibUtc.toISOString())
    .order('clock_in_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

// =========================================================
// ISTIRAHAT (0138)
//
// SENGAJA TIDAK ADA satu pun fungsi di sini yang mengembalikan "jam kerja
// setelah dipotong istirahat". Istirahat tidak berpengaruh ke NBM sama sekali —
// dan angka bernama seperti itu adalah langkah pertama menuju NBM terpotong,
// yang justru diminta TIDAK terjadi.
// =========================================================

/** Setelan presensi yang BERLAKU untuk sebuah outlet (penimpa outlet -> BU -> bawaan). */
export async function getSetelanPresensi(outletId) {
  if (!outletId) return null;
  const { data, error } = await supabase.rpc('setelan_presensi', { p_outlet: outletId });
  if (error) throw new Error(error.message ?? String(error));
  return Array.isArray(data) ? (data[0] ?? null) : (data ?? null);
}

/** Baris setelan mentah sebuah BU + seluruh penimpa outletnya — untuk layar admin. */
export async function listSetelanPresensi(businessUnitId) {
  if (!businessUnitId) return [];
  const { data, error } = await supabase
    // baris-terbatas: satu baris BU + satu per outlet.
    .from('attendance_settings')
    .select('id, business_unit_id, outlet_id, break_mode, break_start, break_end, standard_work_hours, auto_close_after_hours, updated_at')
    .eq('business_unit_id', businessUnitId);
  if (error) throw error;
  return data ?? [];
}

/** Kotak jam yang kosong/tidak sah -> `null` ("ikut yang di atas"), bukan 0. */
function jamAtauNull(v) {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Simpan setelan BU (outletId null) atau penimpa outlet. */
export async function simpanSetelanPresensi({ businessUnitId, outletId = null, ...nilai }) {
  const uid = await currentUserId();
  const baris = {
    business_unit_id: businessUnitId,
    outlet_id: outletId,
    // Kosong = NULL = ikut yang di atas. Menyimpannya sebagai 'bebas' akan
    // MENIMPA mode BU dengan pilihan yang tidak pernah dibuat siapa pun.
    break_mode: nilai.breakMode || null,
    // Mode bebas TIDAK menyimpan jamnya.
    //
    // Kalau jamnya ditinggalkan saat mode diubah ke bebas, lalu suatu saat
    // seseorang mengembalikan modenya, jendelanya hidup lagi dengan angka lama
    // yang tidak pernah ditinjau siapa pun.
    break_start: nilai.breakMode === 'ditentukan' ? (nilai.breakStart || null) : null,
    break_end: nilai.breakMode === 'ditentukan' ? (nilai.breakEnd || null) : null,
    // KOSONG DISIMPAN SEBAGAI NULL, bukan diisi bawaan.
    //
    // NULL berarti "ikut yang di atas". Kalau kotak yang dikosongkan admin
    // diisi 8 di sini, baris outlet itu MENIMPA angka BU-nya dengan 8 — dan
    // tidak ada yang pernah memilih angka itu. Bawaan aplikasinya ada di satu
    // tempat saja: rantai `coalesce` di `setelan_presensi`.
    standard_work_hours: jamAtauNull(nilai.standardWorkHours),
    auto_close_after_hours: jamAtauNull(nilai.autoCloseAfterHours),
    updated_by: uid ?? null,
    updated_at: new Date().toISOString()
  };

  // `onConflict` tidak bisa dipakai: keunikannya dijaga DUA indeks PARSIAL
  // (satu untuk baris BU, satu untuk baris outlet), dan PostgREST tidak bisa
  // menamai indeks parsial di `on conflict`. Jadi diperiksa dulu, lalu
  // update/insert.
  const adaQ = supabase.from('attendance_settings').select('id').eq('business_unit_id', businessUnitId);
  const { data: ada, error: e1 } = await (outletId ? adaQ.eq('outlet_id', outletId) : adaQ.is('outlet_id', null)).maybeSingle();
  if (e1) throw e1;

  if (ada?.id) {
    const { error } = await supabase.from('attendance_settings').update(baris).eq('id', ada.id);
    if (error) throw error;
    return ada.id;
  }
  const { data, error } = await supabase.from('attendance_settings').insert(baris).select('id').single();
  if (error) throw error;
  return data.id;
}

/** Hapus penimpa outlet supaya ia kembali mengikuti BU-nya. */
export async function hapusSetelanOutlet(id) {
  const { error } = await supabase.from('attendance_settings').delete().eq('id', id);
  if (error) throw error;
}

/** Istirahat pada satu presensi, terbaru dulu. */
export async function listIstirahat(attendanceId) {
  if (!attendanceId) return [];
  const { data, error } = await supabase
    // baris-terbatas: istirahat SATU presensi.
    .from('attendance_breaks')
    .select('id, attendance_id, mulai_at, selesai_at, otomatis')
    .eq('attendance_id', attendanceId)
    .order('mulai_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

/** Istirahat untuk BANYAK presensi sekaligus — untuk rekap admin. */
export async function listIstirahatBanyak(attendanceIds) {
  const ids = [...new Set((attendanceIds ?? []).filter(Boolean))];
  if (!ids.length) return new Map();

  const peta = new Map();
  // Dipotong per 100: daftar `in.(uuid,…)` ikut masuk URL, dan URL yang terlalu
  // panjang ditolak 414 — dengan pesan yang tidak menyinggung jumlah barisnya.
  for (let i = 0; i < ids.length; i += 100) {
    const bagian = ids.slice(i, i + 100);
    const baris = await ambilSemua((dari, sampai) =>
      supabase
        .from('attendance_breaks')
        .select('id, attendance_id, mulai_at, selesai_at, otomatis', { count: 'exact' })
        .in('attendance_id', bagian)
        .range(dari, sampai)
    );
    for (const b of baris) {
      if (!peta.has(b.attendance_id)) peta.set(b.attendance_id, []);
      peta.get(b.attendance_id).push(b);
    }
  }
  return peta;
}

/**
 * Foto & kecocokan wajah SELALU dikirim, tidak pernah `undefined`.
 *
 * `JSON.stringify` membuang kunci bernilai `undefined`, dan PostgREST memilih
 * fungsi berdasarkan HIMPUNAN NAMA argumen yang dikirim — satu kunci yang
 * hilang membuatnya mencari `mulai_istirahat` berargumen dua, yang tidak ada,
 * lalu menjawab 42883 tentang fungsi yang tidak pernah ada. Jebakan yang sama
 * pernah mematikan tombol Edit nota.
 */
export async function mulaiIstirahat(attendanceId, { photoPath = null, faceMatch = null } = {}) {
  const { data, error } = await supabase.rpc('mulai_istirahat', {
    p_attendance: attendanceId,
    p_photo: photoPath ?? null,
    p_face_match: faceMatch ?? null
  });
  if (error) throw new Error(error.message ?? String(error));
  return data;
}

export async function selesaiIstirahat(attendanceId, { photoPath = null, faceMatch = null } = {}) {
  const { error } = await supabase.rpc('selesai_istirahat', {
    p_attendance: attendanceId,
    p_photo: photoPath ?? null,
    p_face_match: faceMatch ?? null
  });
  if (error) throw new Error(error.message ?? String(error));
}

/**
 * Jalankan penutup otomatis sekarang — untuk tombol "periksa sekarang" di
 * Admin Portal. Cron sudah menjalankannya tiap jam; ini supaya hasilnya bisa
 * dilihat tanpa menunggu, dan supaya admin punya cara memastikan ia hidup.
 */
export async function tutupPresensiTertinggal() {
  const { data, error } = await supabase.rpc('tutup_presensi_tertinggal');
  if (error) throw new Error(error.message ?? String(error));
  const baris = Array.isArray(data) ? (data[0] ?? {}) : (data ?? {});
  return { istirahat: Number(baris.istirahat_ditutup) || 0, presensi: Number(baris.presensi_ditutup) || 0 };
}

export async function getMyRecentAttendance(limit = 10) {
  const uid = await currentUserId();
  if (!uid) return [];
  const { data, error } = await supabase
    .from('attendance_records')
    // Nama outlet diresolusi di UI (list_attendance_outlets), karena outlet BU lain
    // tidak terbaca lewat RLS `outlets_select`.
    .select('id, clock_in_at, clock_out_at, outlet_id')
    .eq('user_id', uid)
    .order('clock_in_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

/**
 * Riwayat presensi saya dalam satu rentang tanggal (WIB).
 *
 * `dari` dan `sampai` berbentuk 'YYYY-MM-DD' dan KEDUANYA INKLUSIF — orang yang
 * memilih 1–16 Desember bermaksud memasukkan tanggal 16, bukan berhenti di
 * malam tanggal 15.
 *
 * Batasnya dirakit `isoFrom`/`isoTo` dari `core/dates.js`, BUKAN di sini.
 * Versi pertama fungsi ini menulis sendiri `${dari}T00:00:00+07:00`, dan
 * `audit-batas-tanggal.cjs` menolaknya — dengan alasan yang benar: bentuknya
 * memang benar hari itu, tetapi salinan kelima akan kehilangan `+07:00` di
 * salah satu ujungnya, dan yang terlihat bukan "zona waktunya salah"
 * melainkan satu shift malam yang hilang dari riwayat. `isoTo` juga sudah
 * memikirkan sisa detik terakhir hari itu, yang mudah terlewat kalau dirakit
 * ulang.
 */
export async function getMyAttendanceRange(dari, sampai, { limit = 300 } = {}) {
  const uid = await currentUserId();
  if (!uid) return [];
  const { data, error } = await supabase
    .from('attendance_records')
    .select('id, clock_in_at, clock_out_at, outlet_id, is_storing')
    .eq('user_id', uid)
    .gte('clock_in_at', isoFrom(dari))
    .lte('clock_in_at', isoTo(sampai))
    .order('clock_in_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

/** Daftar semua outlet aktif (lintas BU) beserta koordinat geofence, untuk auto-deteksi lokasi. */
export async function listAttendanceOutlets() {
  const { data, error } = await supabase.rpc('list_attendance_outlets');
  if (error) throw error;
  return data ?? [];
}

/**
 * Basis NBM staff = scope yang ditandai "tempat kerja utama" di Master User.
 * Kalau belum ada yang ditandai, pakai fallback (BU/outlet aktif dari shell).
 */
export async function getMyNbmBase(fallback = {}) {
  // Alias. Logikanya pindah ke core/base-scope.js karena kini dipakai tiga
  // modul (presensi, cuti, shift) — bukan lagi khusus NBM. Nama lama
  // dipertahankan supaya pemanggil lama tidak perlu diubah serentak.
  return getMyBaseScope(fallback);
}

/**
 * Cuti SAYA yang disetujui dalam sebuah rentang (0113).
 *
 * Dipakai Staff App untuk memperingatkan sebelum clock-in. Rentangnya diminta
 * beberapa minggu ke depan — bukan sehari — supaya kalimatnya bisa menyebut
 * cutinya berlaku sampai kapan. "Kamu sedang cuti" tanpa tanggal akhir
 * menyisakan pertanyaan yang justru paling menentukan bagi orang yang sedang
 * ragu di depan tombol.
 *
 * GAGALNYA TIDAK MENGHALANGI PRESENSI. Yang hilang kalau RPC ini gagal cuma
 * peringatannya; menolak clock-in karena pemeriksaan tambahan tidak terbaca
 * akan menukar satu ketidaknyamanan dengan satu orang yang tidak bisa absen.
 */
export async function cutiSayaRentang(dari, sampai) {
  const { data, error } = await supabase.rpc('cuti_saya_rentang', { p_from: dari, p_to: sampai });
  if (error) throw error;
  return data ?? [];
}

export async function clockIn({
  userId,
  businessUnitId,
  outletId,
  nbmBusinessUnitId,
  nbmOutletId,
  location,
  isStoring,
  exitMethod,
  exitReason,
  exitOtpCodeId,
  faceMatch,
  photoPath,
  shiftId,
  shiftName,
  lateMinutes,
  lateStatus
}) {
  const loc = location !== undefined ? location : await getGeolocation();
  const { data, error } = await supabase
    .from('attendance_records')
    .insert({
      user_id: userId,
      business_unit_id: businessUnitId,
      outlet_id: outletId,
      clock_in_photo_path: photoPath ?? null,
      shift_id: shiftId ?? null,
      shift_name: shiftName ?? null,
      late_minutes: lateMinutes ?? null,
      late_status: lateStatus ?? null,
      nbm_business_unit_id: nbmBusinessUnitId ?? businessUnitId,
      nbm_outlet_id: nbmOutletId ?? null,
      clock_in_lat: loc?.lat ?? null,
      clock_in_lng: loc?.lng ?? null,
      // Ketelitian ikut disimpan (0075): koordinat tanpa angka ini adalah
      // setengah informasi, dan keluhan "saya di outlet tapi ditolak" jadi
      // mustahil ditelusuri setelah kejadian.
      clock_in_accuracy_m: loc?.accuracy != null ? Math.round(loc.accuracy) : null,
      is_storing: !!isStoring,
      exit_method: isStoring ? exitMethod ?? null : null,
      exit_reason: isStoring ? exitReason ?? null : null,
      exit_otp_code_id: isStoring ? exitOtpCodeId ?? null : null,
      clock_in_face_match: faceMatch === undefined ? null : faceMatch
    })
    .select()
    .single();
  if (error) throw error;
  return data;
}

/**
 * Alihkan sesi yang SEDANG BERJALAN ke Tugas Luar (0203).
 *
 * Untuk urutan yang paling lazim dan selama ini tidak terlayani: clock in di
 * outlet pagi hari, lalu ditugaskan keluar, lalu selesai di tempat customer.
 * Tanpa ini sesinya menggantung sampai ditutup otomatis sebagai "lupa clock
 * out" — jam pulang yang sebenarnya hilang, dan orangnya tercatat lalai
 * padahal sedang bekerja.
 *
 * Lewat RPC, bukan `.update()` langsung: gerbangnya (keterangan wajib, OTP
 * sesuai setelan BU, sesi milik sendiri & belum ditutup) harus ditegakkan di
 * server. Kalau ditegakkan di layar saja, ia bukan gerbang — ia saran.
 */
export async function alihkanKeTugasLuar(recordId, { alasan, otpCodeId = null } = {}) {
  const { data, error } = await supabase.rpc('alihkan_ke_tugas_luar', {
    p_sesi: recordId,
    p_alasan: alasan,
    p_otp_code_id: otpCodeId
  });
  if (error) throw new Error(error.message ?? String(error));
  return data ?? null;
}

export async function clockOut(recordId, { photoPath, faceMatch } = {}) {
  const loc = await getGeolocation();
  const { error } = await supabase
    .from('attendance_records')
    .update({
      clock_out_at: new Date().toISOString(),
      clock_out_lat: loc?.lat ?? null,
      clock_out_lng: loc?.lng ?? null,
      clock_out_accuracy_m: loc?.accuracy != null ? Math.round(loc.accuracy) : null,
      ...(photoPath ? { clock_out_photo_path: photoPath } : {}),
      clock_out_face_match: faceMatch === undefined ? null : faceMatch
    })
    .eq('id', recordId);
  if (error) throw error;
}

// ---- Face recognition ----

/** Descriptor wajah acuan milik staff yang login, null kalau belum daftar. */
export async function getMyFaceDescriptor() {
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase
    .from('user_face_descriptors')
    .select('descriptor')
    .eq('user_id', user.id)
    .maybeSingle();
  if (error) throw error;
  return data?.descriptor ?? null;
}

/** Simpan/perbarui descriptor wajah acuan milik staff yang login. */
export async function saveMyFaceDescriptor(descriptor) {
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Sesi tidak ditemukan, silakan login ulang.');
  const { error } = await supabase
    .from('user_face_descriptors')
    .upsert({ user_id: user.id, descriptor, updated_at: new Date().toISOString() });
  if (error) throw error;
}

/** Admin: cek apakah staff tertentu sudah daftar wajah (dipakai di Master User). */
export async function listRegisteredFaceUserIds() {
  const { data, error } = await supabase.from('user_face_descriptors').select('user_id');
  if (error) throw error;
  return new Set((data ?? []).map((r) => r.user_id));
}

/** Admin: reset (hapus) descriptor wajah staff, supaya staff daftar ulang. */
export async function resetFaceDescriptor(userId) {
  const { error } = await supabase.from('user_face_descriptors').delete().eq('user_id', userId);
  if (error) throw error;
}

// ---- Selfie (Supabase Storage) ----

/**
 * Upload foto selfie ke bucket privat. Path: {outlet_id}/{key}_{in|out}.jpg
 * `key` boleh berupa record id (lama) atau id acak (dipakai saat foto diunggah
 * SEBELUM record dibuat, supaya tidak ada presensi tersimpan tanpa foto).
 */
export async function uploadAttendanceSelfie({ outletId, recordId, key, kind, file }) {
  const id = key ?? recordId ?? (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()));
  // Selfie presensi adalah penyumbang storage TERBESAR: 2 foto/orang/hari, dan
  // tumbuh setiap hari selamanya. Tanpa kompresi, 20 staff sudah menghabiskan
  // free tier 1 GB dalam hitungan hari.
  const kecil = await compressImage(file, { preset: 'selfie' });
  const ext = kecil.type === 'image/webp' ? 'webp' : 'jpg';
  // Bagian `{id}_{kind}` HARUS dipertahankan — policy RLS bucket ini membaca
  // id record lewat split_part(..., '_', 1). Ekstensinya bebas.
  const path = `${outletId}/${id}_${kind}.${ext}`;
  const { error } = await supabase.storage.from('attendance-selfies').upload(path, kecil, {
    upsert: false,
    contentType: kecil.type || 'image/jpeg'
  });
  if (error) throw error;
  return path;
}

export async function setClockInPhoto(recordId, path) {
  const { error } = await supabase.from('attendance_records').update({ clock_in_photo_path: path }).eq('id', recordId);
  if (error) throw error;
}

export async function getSignedPhotoUrl(path) {
  if (!path) return null;
  const { data, error } = await supabase.storage.from('attendance-selfies').createSignedUrl(path, 600);
  if (error) throw error;
  return data?.signedUrl ?? null;
}

// ---- Tugas keluar: mode & OTP ----

export async function getExitTaskMode(businessUnitId) {
  const { data, error } = await supabase
    .from('business_units')
    .select('exit_task_mode')
    .eq('id', businessUnitId)
    .single();
  if (error) throw error;
  return data?.exit_task_mode ?? 'storing';
}

export async function setExitTaskMode(businessUnitId, mode) {
  // .select() WAJIB di sini. PostgREST tidak menganggap penolakan RLS sebagai
  // error: UPDATE yang tidak menyentuh baris apa pun tetap balik "sukses".
  // Tanpa pemeriksaan ini, admin melihat toast "Mode disimpan" padahal
  // nilainya tidak berubah — dan OTP-nya lalu tampak "tidak pernah aktif".
  const { data, error } = await supabase
    .from('business_units')
    .update({ exit_task_mode: mode })
    .eq('id', businessUnitId)
    .select('id, exit_task_mode');
  if (error) throw error;
  if (!data?.length) throw new Error('Mode tidak tersimpan — akunmu tidak punya izin mengubah pengaturan BU ini.');
  return data[0].exit_task_mode;
}

/** Staff coba pakai kode OTP. Return id kode kalau valid, null kalau salah/expired/sudah dipakai. */
export async function redeemExitOtp(code, businessUnitId) {
  const { data, error } = await supabase.rpc('redeem_exit_otp', {
    p_code: code,
    p_business_unit_id: businessUnitId
  });
  if (error) throw error;
  return data; // uuid | null
}

/** Admin generate kode OTP baru (default berlaku 15 menit). */
export async function generateExitOtp(businessUnitId, validMinutes = 15) {
  const code = String(Math.floor(100000 + Math.random() * 900000)); // 6 digit
  const expiresAt = new Date(Date.now() + validMinutes * 60000).toISOString();
  const { data, error } = await supabase
    .from('exit_task_otp_codes')
    .insert({ business_unit_id: businessUnitId, code, expires_at: expiresAt })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function listRecentExitOtp(businessUnitId, limit = 10) {
  const { data, error } = await supabase
    .from('exit_task_otp_codes')
    .select('id, code, expires_at, used_at, created_at, used_by, user_profiles!exit_task_otp_codes_used_by_fkey(full_name)')
    .eq('business_unit_id', businessUnitId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

// ---- Reverse geocoding (OpenStreetMap Nominatim, gratis) ----

const geocodeCache = new Map();

export async function reverseGeocode(lat, lng) {
  const key = `${lat.toFixed(5)},${lng.toFixed(5)}`;
  if (geocodeCache.has(key)) return geocodeCache.get(key);

  const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=0`;
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('Gagal mengambil alamat.');
  const json = await res.json();
  const address = json.display_name ?? 'Alamat tidak ditemukan';
  geocodeCache.set(key, address);
  return address;
}

/**
 * Riwayat presensi untuk Admin Portal.
 *
 * Disaring berdasarkan **BU BASIS** staff (nbm_business_unit_id), bukan BU lokasi
 * absen. Jadi staff BU Admin yang absen di outlet Central Kitchen (BU Cafe) tetap
 * masuk rekap BU Admin, sementara kolom Outlet tetap menampilkan lokasi fisiknya.
 * Baris lama yang belum punya basis di-fallback ke business_unit_id.
 */
/**
 * @param {object} o
 * @param {'lokasi'|'basis'} [o.outletMode] arti filter outlet:
 *   'lokasi' (bawaan) = tempat orangnya benar-benar absen (`outlet_id`),
 *   'basis'           = outlet basis NBM setelah koreksi (`nbm_outlet_id`).
 *
 * Dua-duanya sah, dan itulah masalahnya kalau tidak dinyatakan: sebelum ini
 * filter selalu memakai lokasi absen, sementara baris mana yang muncul
 * ditentukan BU BASIS. Jadi setelah koreksi basis, satu baris bisa berpindah
 * BU tapi tetap tinggal di outlet lamanya — dan tidak ada apa pun di layar yang
 * menjelaskan kenapa.
 */
const KOLOM_REKAP_PRESENSI =
  'id, user_id, clock_in_at, clock_out_at, clock_in_lat, clock_in_lng, clock_out_lat, clock_out_lng, notes, is_storing, exit_method, exit_reason, tugas_luar_dialihkan_at, clock_in_photo_path, clock_out_photo_path, clock_in_face_match, clock_out_face_match, clock_in_accuracy_m, shift_name, late_minutes, late_status, late_status_awal, late_menit_awal, late_dinilai_ulang_at, late_dinilai_ulang_alasan, business_unit_id, nbm_business_unit_id, nbm_outlet_id, nbm_outlet_note, outlet_id, user_profiles!user_id(full_name)';

export async function listAttendanceForAdmin({ businessUnitId, outletId, dateFrom, dateTo, outletMode = 'lokasi' }) {
  const ambil = (kolom) =>
  // `ambilSemua`, BUKAN `.limit(200)` tunggal. Layar ini menyaring RENTANG
  // TANGGAL, jadi orangnya meminta seluruh periode itu — dan batas keras tanpa
  // paginasi memotong bagian TERTUA dari rentangnya tanpa satu pun error.
  ambilSemua((dari, sampai) => {
  let query = supabase
    .from('attendance_records')
    // CATATAN: nama outlet/BU lokasi TIDAK di-embed di sini. RLS `outlets_select`
    // & `business_units_select` hanya mengizinkan baris dalam scope user, jadi
    // untuk presensi di outlet BU lain embed-nya akan balik null ("-").
    // Nama outlet diresolusi di UI lewat RPC `list_attendance_outlets` (security definer).
    // `user_id` WAJIB ikut: dipakai UI untuk mencocokkan penanda 🔕 (status
    // langganan push). Tanpa kolom ini pencocokannya meleset diam-diam dan
    // SEMUA staff ditandai belum mengaktifkan notifikasi.
    .select(kolom, { count: 'exact' })
    .or(`nbm_business_unit_id.eq.${businessUnitId},and(nbm_business_unit_id.is.null,business_unit_id.eq.${businessUnitId})`)
    .order('clock_in_at', { ascending: false });

  if (outletId) {
    query =
      outletMode === 'basis'
        ? // Baris lama belum punya basis -> jatuh kembali ke lokasi absennya,
          // pola yang sama dengan penyaring BU di atas. Tanpa fallback ini,
          // presensi sebelum fitur basis ada akan hilang dari rekap.
          query.or(`nbm_outlet_id.eq.${outletId},and(nbm_outlet_id.is.null,outlet_id.eq.${outletId})`)
        : query.eq('outlet_id', outletId);
  }
  if (dateFrom) query = query.gte('clock_in_at', dateFrom);
  if (dateTo) query = query.lte('clock_in_at', dateTo);

  return query.range(dari, sampai);
  });

  try {
    // `auto_closed_*` ada sejak 0138 — penanda bahwa jam pulangnya DITEBAK
    // sistem, bukan ditekan orang.
    // `cuti_request_id` ikut di lapis yang sama (0156). Sengaja TIDAK di-embed
    // ke `leave_requests` untuk mengambil nama jenis cutinya: embed itu
    // bergantung pada RLS `leave_requests` milik si pembaca, dan kalau
    // menolak, yang kembali adalah `null` — tidak bisa dibedakan dari "tidak
    // sedang cuti". Lencananya cukup dari ada/tidaknya id.
    return await ambil(`${KOLOM_REKAP_PRESENSI}, auto_closed_at, auto_closed_reason, cuti_request_id`);
  } catch (e) {
    // KOLOM BARU TIDAK BOLEH MENYANDERA SELURUH REKAP.
    //
    // PostgREST menolak SELURUH permintaan karena satu kolom tidak dikenal.
    // Ini pernah terjadi sungguhan pada 0122: yang hilang bukan satu kolom,
    // melainkan seluruh daftarnya. Jeda antara push dan menjalankan migration
    // itu wajar dan akan terjadi lagi.
    if (!/auto_closed|cuti_request_id/.test(String(e?.message ?? ''))) throw e;
    return await ambil(KOLOM_REKAP_PRESENSI);
  }
}

/**
 * CATATAN EMBED: semua `user_profiles` di file ini WAJIB memakai `!user_id`.
 * Sejak migration 0062, `attendance_records` punya DUA foreign key ke
 * `user_profiles` — `user_id` (pemilik presensi) dan `nbm_outlet_changed_by`
 * (yang mengoreksi outlet basis). PostgREST menolak embed yang ambigu dengan
 * "more than one relationship was found", dan seluruh rekap gagal dimuat.
 *
 * Menambah kolom foreign key ke tabel yang SUDAH di-embed di tempat lain selalu
 * berisiko begini: kolomnya sendiri tidak dipakai UI mana pun, tapi query yang
 * sudah lama jalan mendadak berhenti.
 */

/**
 * Data presensi untuk perhitungan NBM — difilter & dikelompokkan berdasarkan
 * BU/outlet BASIS (tempat kerja utama), bukan lokasi absen fisik. Membawa
 * kedua info outlet: nbm_outlet (basis, untuk config NBM) & outlets (lokasi absen).
 */
export async function listAttendanceForNbm({ businessUnitId, outletId, dateFrom, dateTo }) {
  const kolom =
    // outlets!outlet_id (lokasi absen) bisa null kalau outletnya milik BU lain
    // (RLS outlets_select). Nama lokasi diresolusi di UI via list_attendance_outlets.
    'id, clock_in_at, clock_out_at, is_storing, business_unit_id, nbm_business_unit_id, outlet_id, nbm_outlet_id, nbm_outlet_note, user_profiles!user_id(full_name), nbm_outlet:outlets!nbm_outlet_id(id, name)';

  // BASIS = `coalesce(nbm_*, lokasi fisik)`, DI QUERY JUGA.
  //
  // Migration 0011 menyatakannya hitam di atas putih: "Nullable: baris lama /
  // fallback -> pakai lokasi fisik seperti perilaku lama." Fungsi SQL 0074 dan
  // 0106 memakai `coalesce(...)`, dan layar rekapnya sendiri memakai
  // `r.nbm_outlet_id ?? r.outlet_id` saat menghitung.
  //
  // Query ini dulu TIDAK. Ia memakai `eq('nbm_business_unit_id', …)` polos,
  // jadi presensi yang basisnya belum pernah dicap — baris lama, atau yang
  // dibuat sebelum 0011 — tidak pernah ikut terambil sama sekali. Rekapnya
  // tetap tampil, angkanya tetap terlihat wajar, dan yang hilang cuma
  // sebagian orang. Menyaring per outlet memperparahnya: baris ber-
  // `nbm_outlet_id` NULL dihitung sebagai outletnya oleh layar, tapi tidak
  // pernah sampai ke layar itu.
  const atau = (kolomBasis, kolomFisik, nilai) =>
    `${kolomBasis}.eq.${nilai},and(${kolomBasis}.is.null,${kolomFisik}.eq.${nilai})`;

  return ambilSemua((dari, sampai) => {
    let query = supabase
      .from('attendance_records')
      .select(kolom, { count: 'exact' })
      .or(atau('nbm_business_unit_id', 'business_unit_id', businessUnitId))
      .order('clock_in_at', { ascending: false });

    if (outletId) query = query.or(atau('nbm_outlet_id', 'outlet_id', outletId));
    if (dateFrom) query = query.gte('clock_in_at', dateFrom);
    if (dateTo) query = query.lte('clock_in_at', dateTo);

    // `ambilSemua`, BUKAN `.limit(500)`.
    //
    // Batas itu dulu dipasang tanpa paginasi, dan urutannya MENURUN — jadi
    // yang terpotong justru tanggal PALING LAMA. Gejalanya persis seperti yang
    // dilaporkan: rentang 31 Agustus–5 September tampil, tapi 31 Agustusnya
    // tidak ada. Dan pemotongan itu bukan error: jawabannya sukses, cuma
    // kurang.
    return query.range(dari, sampai);
  });
}

/**
 * Aktivitas presensi terbaru LINTAS-BU untuk dashboard admin. Tidak difilter
 * per BU — RLS otomatis membatasi ke yang boleh dilihat admin (super_admin: semua).
 * Paginasi lewat offset/limit.
 */
export async function listRecentAttendanceActivity({ limit = 25, before = null } = {}) {
  let query = supabase
    .from('attendance_records')
    .select('clock_in_at, clock_out_at, is_storing, user_profiles!user_id(full_name), outlets!outlet_id(name), business_units!business_unit_id(name)')
    .order('clock_in_at', { ascending: false })
    .limit(limit);
  if (before) query = query.lt('clock_in_at', before);
  const { data, error } = await query;
  if (error) throw error;
  return data ?? [];
}

/**
 * Koreksi OUTLET BASIS satu baris presensi.
 *
 * Lewat RPC, bukan update langsung: pemeriksaan izinnya GANDA — admin di outlet
 * tempat absen DAN di outlet basis tujuan. Kalau hanya salah satu, admin outlet
 * A bisa memindahkan beban gaji seseorang ke outlet B yang bukan tanggung
 * jawabnya, dan admin B tidak akan pernah tahu angkanya bertambah dari mana.
 * Aturan sekompleks itu tidak bisa diungkapkan lewat policy RLS biasa.
 */
export async function koreksiOutletBasis(recordId, outletId, note) {
  const { error } = await supabase.rpc('koreksi_outlet_basis', {
    p_record: recordId,
    p_outlet: outletId,
    p_note: note
  });
  if (error) throw error;
}

/**
 * Koreksi massal untuk satu orang dalam rentang tanggal.
 * `dryRun: true` hanya MENGHITUNG, tidak mengubah apa pun — dipakai untuk
 * memperlihatkan akibatnya sebelum admin menekan lanjut.
 */
export async function koreksiOutletBasisMassal({ userId, from, to, outletId, note, dryRun = true }) {
  const { data, error } = await supabase.rpc('koreksi_outlet_basis_massal', {
    p_user: userId,
    p_from: from,
    p_to: to,
    p_outlet: outletId,
    p_note: note ?? '',
    p_dry_run: dryRun
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return { terpengaruh: Number(row?.terpengaruh ?? 0), dilewati: Number(row?.dilewati ?? 0) };
}

export async function correctAttendanceRecord(id, patch) {
  // MENAMBAL, bukan menulis ulang seluruh baris.
  //
  // Versi lama selalu mengirim `clock_in_at`, `clock_out_at`, dan `notes`
  // sekaligus. Akibatnya membetulkan salah satu berarti menimpa yang lain
  // dengan apa pun yang kebetulan ada di dialog — dan kalau isiannya kosong,
  // jam pulang yang sudah benar ikut terhapus tanpa diminta.
  //
  // Kunci yang tidak ada di `patch` memang tidak dikirim; yang bernilai `null`
  // dikirim sebagai penghapusan yang disengaja.
  const isi = {};
  for (const k of ['clock_in_at', 'clock_out_at', 'notes']) {
    if (patch && k in patch) isi[k] = patch[k];
  }
  if (!Object.keys(isi).length) return; // tidak ada yang berubah

  // .select() WAJIB: penolakan RLS pada UPDATE tidak menghasilkan error, hanya
  // 0 baris — dan admin melihat "koreksi tersimpan" untuk perubahan yang tidak
  // pernah terjadi.
  const { data, error } = await supabase.from('attendance_records').update(isi).eq('id', id).select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('Koreksi tidak tersimpan — kamu bukan admin outlet presensi ini.');
}

/**
 * Hitung ulang status terlambat satu presensi dari jadwal shift yang berlaku.
 *
 * Dipakai saat jadwal baru disusun SETELAH orangnya clock in: statusnya adalah
 * potret yang diambil saat itu, jadi barisnya tetap "Tanpa jadwal" sampai
 * dihitung ulang. Bawaannya hanya menyentuh baris yang belum pernah dinilai —
 * penilaian yang sudah terjadi tidak diubah diam-diam.
 *
 * @returns {Promise<{status: string, menit: number|null, nama_shift: string|null}|null>}
 */
export async function hitungUlangStatusShift(recordId, paksa = false) {
  const { data, error } = await supabase.rpc('hitung_ulang_status_shift', { p_record: recordId, p_paksa: paksa });
  if (error) throw error;
  return data?.[0] ?? null;
}

/**
 * NILAI ULANG presensi yang SUDAH pernah dinilai — jalur terpisah, beralasan.
 *
 * Berbeda dari `hitungUlangStatusShift()`, yang sengaja hanya menyentuh baris
 * "Tanpa jadwal". Yang ini MENGUBAH PENILAIAN MASA LALU, jadi ia menuntut
 * alasan dan menyimpan penilaian aslinya. Alasan lengkapnya di 0106.
 */
export async function nilaiUlangStatusShift(recordId, alasan) {
  const { data, error } = await supabase.rpc('nilai_ulang_status_shift', {
    p_record: recordId,
    p_alasan: alasan
  });
  if (error) throw error;
  return data?.[0] ?? null;
}

/** Nilai ulang satu rentang — untuk koreksi jadwal seminggu penuh. */
export async function nilaiUlangStatusShiftMassal({ from, to, outletId = null, alasan }) {
  const { data, error } = await supabase.rpc('nilai_ulang_status_shift_massal', {
    p_from: from,
    p_to: to,
    p_outlet: outletId || null,
    p_alasan: alasan
  });
  if (error) throw error;
  return data?.[0] ?? { diproses: 0, berubah: 0, tetap: 0 };
}

/**
 * Hitung ulang untuk satu RENTANG tanggal sekaligus.
 *
 * Kasus yang paling sering terjadi: jadwal seminggu penuh baru disusun setelah
 * beberapa hari presensi berjalan. Menekan ↻ satu per satu untuk dua puluh
 * baris bukan perbaikan, itu hukuman.
 */
export async function hitungUlangStatusShiftMassal({ from, to, outletId = null, paksa = false }) {
  const { data, error } = await supabase.rpc('hitung_ulang_status_shift_massal', {
    p_from: from,
    p_to: to,
    p_outlet: outletId || null,
    p_paksa: paksa
  });
  if (error) throw error;
  return data?.[0] ?? { diproses: 0, jadi_dinilai: 0 };
}

// ---- Push notification subscriptions (reminder clock in) ----

export async function getMyPushSubscriptionEndpoints() {
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) return [];
  const { data, error } = await supabase.from('push_subscriptions').select('endpoint').eq('user_id', user.id);
  if (error) throw error;
  return (data ?? []).map((r) => r.endpoint);
}

/**
 * Admin: siapa saja yang sudah punya langganan push (untuk penanda 🔕 di rekap).
 *
 * Lewat RPC security-definer, bukan select langsung: RLS `push_subscriptions`
 * sengaja hanya membuka baris milik sendiri, karena endpoint push itu rahasia.
 * RPC-nya hanya mengembalikan id + jumlah, tidak pernah endpoint-nya.
 *
 * Gagal = kembalikan `null`, BUKAN Map kosong. Bedanya penting: Map kosong
 * berarti "sudah dicek, memang belum ada yang mengaktifkan" — dan UI akan
 * menandai semua orang 🔕. Kalau RPC-nya sendiri yang gagal (misal migration
 * 0047 belum dijalankan), menampilkan 🔕 untuk semua orang adalah alarm palsu.
 * `null` menyuruh UI diam saja. Rekap presensi juga tidak boleh ikut gagal
 * tampil hanya karena penanda pelengkap ini bermasalah.
 */
export async function listPushEnabledUserIds() {
  const { data, error } = await supabase.rpc('list_push_enabled_user_ids');
  if (error) {
    console.warn('[presensi] status langganan push tidak bisa dibaca:', error.message);
    return null;
  }
  return new Map((data ?? []).map((r) => [r.user_id, r.subscription_count]));
}

export async function savePushSubscription(userId, subscription) {
  const json = subscription.toJSON();
  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      user_id: userId,
      endpoint: json.endpoint,
      p256dh: json.keys.p256dh,
      auth_key: json.keys.auth
    },
    { onConflict: 'endpoint' }
  );
  if (error) throw error;
}

export async function deletePushSubscription(endpoint) {
  const { error } = await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint);
  if (error) throw error;
}
