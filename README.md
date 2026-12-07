# Berjaya Hub OMS

Aplikasi manajemen operasional multi-Business Unit (Cafe, Workshop, Armada, dst) — vanilla HTML/CSS/JS + Supabase, tanpa build tool.

## Setup

1. Buat project baru di [Supabase](https://supabase.com).
2. Jalankan migration di `supabase/migrations/0001_foundation.sql` lewat SQL editor Supabase, atau via Supabase CLI:
   ```bash
   supabase link --project-ref YOUR-PROJECT-REF
   supabase db push
   ```
3. Isi `js/config/supabase-client.js` dengan `SUPABASE_URL` dan `SUPABASE_ANON_KEY` project kamu.
4. Buka `index.html` (Staff App) atau `admin.html` (Admin Portal) langsung di browser, atau serve pakai server statis apapun (contoh: ekstensi "Live Server" di VS Code).
5. Buat user pertama lewat Supabase Auth (dashboard atau `supabase.auth.signUp`), lalu insert manual baris ke `user_profiles` dan `membership_scopes` dengan role `super_admin` supaya bisa mulai kelola data dari Admin Portal.

## Struktur folder

```
berjaya-hub/
├── index.html              Staff App
├── admin.html               Admin Portal
├── css/styles.css
├── js/
│   ├── config/supabase-client.js
│   ├── auth/auth.js
│   ├── core/module-loader.js   Registry modul + resolusi modul aktif per BU
│   ├── main-staff.js
│   ├── main-admin.js
│   └── modules/                 Satu folder per modul, ditambah bertahap
└── supabase/migrations/
```

## Fase 1 — Master User: deploy Edge Functions

Bikin staff baru & reset password butuh `service_role key`, jadi harus lewat Supabase Edge Function (jalan di server, bukan di browser).

```bash
supabase functions deploy create-staff-user
supabase functions deploy reset-staff-password
```

`SUPABASE_URL` dan `SUPABASE_SERVICE_ROLE_KEY` otomatis tersedia sebagai environment variable di Edge Function — tidak perlu di-set manual.

**Cara login staff baru:** admin isi password awal langsung di form "Tambah Staff" (bukan lewat email invite). Staff login pakai email + password itu, lalu bisa ganti sendiri kapan saja lewat tombol **"Ubah Password"** di nav Staff App/Admin Portal. Kalau staff lupa password, admin bisa reset dari tombol **"Reset Password"** di Master User.

### Membuat Super Admin pertama (manual, sebelum ada staff lain)

Karena Master User butuh admin yang sudah ada untuk menambah staff baru, user **pertama** harus dibuat manual:

1. Supabase Dashboard → Authentication → Add User (isi email + password)
2. SQL Editor, jalankan (ganti `<AUTH_USER_ID>` dan `<BUSINESS_UNIT_ID>` sesuai punya kamu):
   ```sql
   insert into user_profiles (id, full_name) values ('<AUTH_USER_ID>', 'Nama Admin');
   insert into membership_scopes (user_id, business_unit_id, role)
     values ('<AUTH_USER_ID>', '<BUSINESS_UNIT_ID>', 'super_admin');
   ```
   (Business Unit & Outlet pertama juga masih perlu di-insert manual lewat SQL Editor sampai modul Organization dibangun.)

## Fase 2 — Presensi: aktifkan modulnya untuk BU kamu

Modul "attendance" tersedia di sistem sejak Fase 0, tapi baru muncul di menu Staff App/Admin Portal kalau di-toggle aktif untuk BU tertentu. Karena modul Organization (buat toggle ini lewat UI) belum dibangun, aktifkan manual lewat SQL Editor:

```sql
insert into bu_modules (business_unit_id, module_id, is_active)
select '<BUSINESS_UNIT_ID>', id, true from modules where code = 'attendance';
```

### Geofencing (validasi lokasi presensi)

Jalankan migration `0004_attendance_geofence.sql` (nambah kolom lokasi & radius ke `outlets`). Atur koordinat tiap outlet lewat Admin Portal → Master Presensi → buka panel "Pengaturan Lokasi Outlet" → klik "Atur Lokasi". Selama koordinat belum diisi, staff tetap bisa clock in dari mana saja (geofence belum aktif buat outlet itu).

### Logo

Ganti `images/logo.svg` (masih placeholder badge "BH") dengan logo asli kamu — timpa file dengan nama sama, atau ganti referensinya di `index.html`/`admin.html`/`main-staff.js`/`main-admin.js` kalau pakai format lain (.png). Detail ada di `images/README.md`.

### NBM (Uang Hadir)

Jalankan migration `0005_nbm.sql`. Semua nominal diatur lewat Admin Portal → Master Presensi → tab **"Pengaturan NBM & Lembur"**, per outlet — tidak ada nominal yang di-hardcode:
- NBM normal & NBM hari libur (kalau hari libur, NBM normal **digantikan**, bukan ditambah)
- Bonus storing
- Bonus lembur bertingkat — bebas jumlah tingkatannya, tiap tingkat punya jam & nominal sendiri. Centang "Keesokan hari" untuk tingkatan yang jamnya lewat tengah malam (misal 00:00)
- Hari libur — tambah tanggal + nama, per outlet

Tab **"Rekap NBM"** menghitung otomatis dari data presensi + pengaturan di atas, dengan total per staff untuk periode yang dipilih.

**Fitur storing untuk staff (khususnya bengkel):** saat clock in, staff bisa centang "Tugas storing (di luar outlet)" — ini melewati validasi geofence (karena memang sedang bertugas di luar outlet) sekaligus menandai sesi itu dapat bonus storing di perhitungan NBM.

Shift yang melewati tengah malam otomatis tetap terhitung di tanggal clock-in (bukan hari baru), karena 1 sesi kerja = 1 baris data yang sama dari clock-in sampai clock-out.

### Selfie Presensi & Tugas Keluar (OTP)

Jalankan migration `0006_attendance_selfie_otp.sql` — ini otomatis membuat Storage bucket `attendance-selfies` (privat) beserta RLS-nya, jadi gak perlu bikin bucket manual di dashboard.

- Staff **wajib foto selfie** setiap clock in & clock out, diambil **langsung dari kamera depan di dalam app** (bukan pilih dari galeri) — pakai komponen kamera custom (`camera-capture.js`), bukan file picker biasa.
- Setiap foto otomatis ditempeli **watermark**: nama outlet, jam, dan jenis presensi (contoh: "Gading Serpong; 07.56; Clock In").
- **Penting**: akses kamera browser (`getUserMedia`) cuma jalan di **HTTPS** (atau `localhost`) — gak akan jalan kalau app dibuka lewat `http://` biasa atau `file://`. GitHub Pages sudah otomatis HTTPS, jadi harusnya aman.
- Admin atur **mode tugas keluar per BU** di tab Presensi → "Mode Tugas Keluar": **Storing** (staff tinggal centang, tanpa approval) atau **OTP** (admin generate kode 6 digit di Admin Portal, kasih tau staff lewat WA/lisan, staff input kodenya saat clock in). Kode OTP manual ini berlaku 15 menit dan sekali pakai.
- Foto & alamat lokasi (hasil reverse-geocoding dari OpenStreetMap Nominatim, di-load on-demand biar gak kena rate limit) bisa dilihat admin dari tabel Presensi.

**Catatan penggunaan Nominatim**: layanan gratis ini punya batas wajar (jangan spam request). Alamat cuma di-fetch saat admin klik "Lihat Alamat" per baris, bukan otomatis semua baris sekaligus.

### Face Recognition saat Clock In/Out

Jalankan migration `0007_face_recognition.sql`.

- Staff **daftar wajah sendiri** (bukan admin yang upload), sekali saja, sebelum bisa clock in pertama kali — halaman Presensi otomatis menampilkan gerbang "Daftarkan Wajah Dulu" kalau belum daftar.
- Pakai **face-api.js** (`@vladmandic/face-api`, gratis, jalan 100% di browser lewat CDN, tanpa API key/server ML terpisah). Model di-load dari CDN jsDelivr, tidak perlu hosting sendiri.
- Yang disimpan ke database adalah **descriptor wajah** (128 angka mewakili pola wajah), **bukan foto wajah** — lebih aman dari sisi privasi data biometrik.
- Setiap clock in/out, wajah di foto selfie dibandingkan dengan descriptor acuan. **Kalau tidak cocok, presensi tetap berhasil disimpan** (tidak diblokir) tapi ditandai "⚠️ Perlu Review" di tabel Presensi Admin Portal — supaya staff tidak stuck gara-gara pencahayaan buruk/sudut kamera, tapi admin tetap bisa audit kalau ada yang mencurigakan.
- Admin bisa **reset** wajah staff dari Master User (kolom "Wajah" → tombol "Reset"), misal karena staff ganti penampilan drastis (potong rambut, dll) dan jadi sering gagal cocok.
- **Model face-api.js cukup berat** (beberapa MB, di-load sekali lalu di-cache browser) — di HP low-end mungkin perlu beberapa detik saat pertama buka halaman Presensi. Proses load dijalankan di background begitu halaman dibuka, jadi biasanya sudah siap saat staff selesai isi form.

### Push Notification: Reminder Belum Clock In

Jalankan migration `0008_shift_schedule_push.sql`. Fitur ini butuh setup manual tambahan (gratis, tapi ada beberapa langkah) — lihat "Setup Push Notification" di bawah.

- Admin atur **jam masuk & jam pulang per outlet** di tab Presensi → "Jam Kerja & Reminder".
- Kalau staff belum clock in **10 menit** setelah jam masuk outletnya lewat, dia dapat **push notification** asli (muncul di notification tray HP seperti notifikasi chat, bukan cuma banner dalam app) — **sekali per hari**, walau app sedang tidak dibuka.
- Staff harus **aktifkan sendiri** lewat tombol "🔔 Aktifkan Notifikasi Pengingat" di halaman Presensi (minta izin notifikasi browser).
- **Khusus iPhone**: push notification web di iOS **hanya jalan kalau app sudah di-"Add to Home Screen"** dulu (jadi PWA ter-install) — kalau staff cuma buka lewat Safari biasa tanpa install, iOS tidak akan izinkan push sama sekali. Di Android (Chrome dkk), push langsung jalan tanpa perlu install. `manifest.json` sudah disiapkan supaya tombol "Add to Home Screen" muncul dengan benar di iOS.

#### Setup Push Notification (sekali saja)

1. **Generate VAPID key** (gratis, dari terminal manapun yang ada Node.js):
   ```
   npx web-push generate-vapid-keys
   ```
   Simpan `Public Key` dan `Private Key` yang muncul.

2. **Public key**: buka `js/modules/attendance/push-notifications.js`, ganti nilai `VAPID_PUBLIC_KEY` dengan public key hasil generate (aman terlihat publik, ini bukan rahasia).

3. **Deploy Edge Function baru**:
   ```
   supabase functions deploy send-attendance-reminders
   ```

4. **Set secret Edge Function** (private key WAJIB lewat sini, jangan pernah ditaruh di kode frontend):
   ```
   supabase secrets set VAPID_PRIVATE_KEY=isi_private_key_kamu
   supabase secrets set VAPID_PUBLIC_KEY=isi_public_key_kamu
   supabase secrets set VAPID_SUBJECT=mailto:admin@emailkamu.com
   supabase secrets set CRON_SECRET=teks_rahasia_bebas_buat_kamu_sendiri
   ```

5. **Jadwalkan pemanggilan otomatis** (Edge Function perlu dipanggil tiap ±5–10 menit sepanjang hari — pakai `pg_cron` + `pg_net`, gratis, sudah diaktifkan lewat migration `0008`). Di **SQL Editor** dashboard Supabase, jalankan (ganti bagian `<...>` sesuai project kamu):
   ```sql
   -- Simpan URL & secret dengan aman di Vault (sekali saja).
   -- PENTING: jangan sisakan kurung '<' '>' dari contoh ini di dalam URL-nya.
   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/send-attendance-reminders', 'reminder_function_url');
   select vault.create_secret('<isi CRON_SECRET yang sama seperti langkah 4>', 'reminder_cron_secret');
   -- anon key (Project Settings → API). Bukan rahasia, tapi WAJIB ada -- lihat catatan di bawah.
   select vault.create_secret('<anon key>', 'supabase_anon_key');

   -- Jadwalkan tiap 10 menit
   select cron.schedule(
     'send-attendance-reminders-job',
     '*/10 * * * *',
     $$
     select net.http_post(
       url := (select decrypted_secret from vault.decrypted_secrets where name = 'reminder_function_url'),
       headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'supabase_anon_key'),
         'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'reminder_cron_secret')
       ),
       body := '{}'::jsonb,
       timeout_milliseconds := 30000   -- default 5 detik terlalu pendek untuk cold start
     );
     $$
   );
   ```

   **Kenapa perlu header `Authorization`.** Gerbang Edge Function memeriksa JWT **sebelum** kode function-nya jalan. Tanpa header itu panggilan dibalas `401 UNAUTHORIZED_NO_AUTH_HEADER` dan function-mu tidak pernah dieksekusi — sementara `cron.job_run_details` tetap melaporkan `succeeded`, karena dari sudut pandang pg_net permintaannya memang berhasil terkirim. `x-cron-secret` sama sekali tidak menggantikan ini: ia dicek di dalam function, yaitu setelah gerbang dilewati.

   **Cara membaca kegagalannya** (dua tempat, jangan hanya melihat salah satu):
   ```sql
   -- Apakah cron-nya berhasil MENGIRIM permintaan?
   select j.jobname, d.status, d.start_time, d.return_message
   from cron.job_run_details d join cron.job j on j.jobid = d.jobid
   order by d.start_time desc limit 10;

   -- Apa JAWABAN dari Edge Function-nya? (401 di sini = header Authorization hilang)
   select id, status_code, timed_out, error_msg, left(content, 500), created
   from net._http_response order by id desc limit 5;
   ```

   Kalau `timed_out = true` dan `status_code` kosong, **jangan disimpulkan function-nya tidak jalan**. Yang kadaluwarsa hanya penantian pg_net; function-nya di Supabase tetap dieksekusi sampai selesai dan tetap menulis penanda `attendance_reminders_sent`. Efek sampingnya membingungkan saat menguji: percobaan berikutnya di hari yang sama akan menjawab `sent: 0` karena penandanya sudah ada. Untuk menguji ulang, hapus dulu penandanya:
   ```sql
   delete from attendance_reminders_sent where reminder_date = current_date;
   ```

6. **Penanda 🔕 di rekap presensi** (migration `0047_push_status_for_admin.sql`). Staff yang belum pernah menekan *Aktifkan Notifikasi* tidak akan pernah menerima reminder — dan `send-attendance-reminders` melewatinya **diam-diam**. Sekarang namanya diberi 🔕 di tabel rekap presensi Admin Portal, jadi kondisinya terlihat tanpa perlu query manual.

   Datanya lewat RPC security-definer `list_push_enabled_user_ids()`, bukan select langsung: RLS `push_subscriptions` sengaja hanya membuka baris milik sendiri, karena endpoint push itu rahasia — siapa pun yang memegangnya bisa mengirim notifikasi ke device tersebut. RPC-nya hanya mengembalikan `user_id` + jumlah langganan, tidak pernah endpoint maupun kuncinya. Kalau RPC gagal (mis. migration belum dijalankan) UI **tidak menampilkan penanda apa pun**, bukan menandai semua orang — alarm palsu lebih buruk daripada tidak ada penanda.

7. **Catatan zona waktu**: Edge Function mengasumsikan semua outlet di zona waktu **WIB (Asia/Jakarta)**. Kalau ada outlet di WITA/WIT, perlu penyesuaian logic (tambah kolom timezone per outlet) — belum didukung di versi ini.

8. Kalau suatu saat mau ganti VAPID key (misal key lama bocor), staff yang sudah subscribe pakai key lama otomatis berhenti dapat notifikasi (subscription lama jadi tidak valid) — mereka perlu klik ulang tombol aktivasi.

## Bagian 2 — Dashboard, Beranda Card, Tema per BU

Jalankan migration `0009_bu_theme.sql` (dinomori setelah migration face-recognition/shift yang sudah ada di project ini — cek dulu `supabase/migrations/` kamu belum ada bentrok nomor sebelum apply).

- **Staff App**: tampilan awal sekarang berupa **grid kartu** (bukan daftar menu di sidebar) — satu kartu per modul aktif, mobile-friendly. Tiap buka modul, ada tombol **"🏠 Beranda"** di atas buat balik ke grid kartu.
- **Admin Portal**: ada halaman **Dashboard** baru sebagai landing setelah login — nampilin feed aktivitas terbaru (saat ini dari Presensi; Cuti & Inventory akan otomatis ikut muncul begitu modul itu dibangun).
- **Tema & Logo per BU**: menu baru **"Tampilan BU"** di Admin Portal — admin BU bisa atur warna utama & upload logo sendiri. Otomatis kepakai di Staff App (warna tombol/aksen + logo di header) begitu staff BU itu login. Logo disimpan di bucket publik baru `bu-logos` (dibuat otomatis lewat migration).

**Catatan**: tema warna cuma berlaku setelah login (di halaman login sendiri masih pakai warna/logo default, karena sebelum login sistem belum tahu staff itu dari BU mana).

## Bagian 3 — Perbaikan RLS logo, presensi 1x/hari, UI pop up, Master BU & Outlet

Jalankan migration `0010_bu_logo_rls_fix_and_attendance_daily.sql`. Isinya:

- **Fix upload logo** (`new row violates row-level security policy`): bucket `bu-logos` dan policy insert/update/delete/select dibuat ulang lengkap & idempotent. Kalau masih gagal setelah migration ini, artinya akun yang login belum punya scope `bu_admin`/`super_admin` untuk BU tersebut.
- **Presensi 1x per hari**: index unik `uniq_attendance_one_per_day` (per user, per tanggal WIB) sebagai pertahanan di database, selain validasi di aplikasi. Kalau tabel `attendance_records` sudah punya data ganda di hari sama, bersihkan dulu sebelum menjalankan migration.

Perubahan aplikasi (tanpa migration tambahan):

- **Staff App tanpa menu samping** — header atas berisi logo, nama, tombol Beranda/Ubah Password/Keluar. Semua notifikasi (berhasil clock in/out, ubah password, dll) tampil sebagai **pop up toast**.
- **Presensi**: kalau hari ini sudah clock in & clock out, halaman menampilkan "Presensi hari ini sudah lengkap" — tidak bisa clock in lagi (biar rekap NBM tidak kacau).
- **Admin Portal**: semua input/edit (tambah scope, edit staff, reset password, BU, outlet) pakai **pop up form dengan dropdown** — tidak perlu ketik UUID lagi.
- **Menu baru "Master BU & Outlet"** di Admin Portal — tambah/edit/hapus Organisasi, Business Unit, dan Outlet langsung dari UI, tanpa SQL. Insert/hapus BU butuh `super_admin`; kelola outlet & edit BU cukup `bu_admin`.

## Bagian 4 — Presensi "roaming" & NBM berlabuh ke basis

Jalankan migration `0011_nbm_base_and_roaming_attendance.sql` **dan** `0012_attendance_outlets_rpc.sql`.

**Konsep**: lokasi absen dipisah dari acuan NBM.
- Staff boleh clock in di **outlet Berjaya mana pun**. Saat clock in, app auto-deteksi GPS ke semua outlet ber-geofence lintas-BU → pop up "Terdeteksi di BU X / Outlet Y". Kalau di luar semua geofence → pop up peringatan, lalu isi **OTP** (kalau BU basis mode OTP) atau tandai **tugas luar** (kalau mode storing).
- **NBM tidak ikut lokasi absen**, tapi ikut **outlet basis** (tempat kerja utama) staff. Di Master User, tandai satu scope tiap staff sebagai basis lewat tombol ★. Tiap record presensi menyimpan lokasi fisik + basis NBM terpisah.
- **Rekap NBM** kini dihitung & difilter berdasarkan outlet basis, dengan kolom tambahan "Lokasi Absen" untuk transparansi.

**Toggle modul per BU**: di Master BU & Outlet, tombol **Modul** per BU untuk memilih modul yang tampil di Staff App (mis. BU Admin → Presensi saja). Pakai tabel `bu_modules` yang sudah ada.

**Face recognition memblokir**: sejak revisi ini, wajah yang tidak cocok (atau tak terdeteksi jelas) langsung **menolak** clock in/out — tidak ada lagi jalur "ditandai untuk review admin".

**Catatan teknis migration 0011/0012**:
- RLS insert presensi dilonggarkan: staff aktif boleh mencatat presensi dirinya di outlet mana pun (validasi geofence pindah ke sisi app). Upload selfie juga dilonggarkan seiring itu.
- `attendance_records` dapat FK kedua ke `outlets` (`nbm_outlet_id`) & ke `business_units` — query embed `outlets(...)` diberi hint `!outlet_id`/`!nbm_outlet_id` agar tidak ambigu.
- RPC `list_attendance_outlets()` (security definer) memberi staff koordinat semua outlet aktif untuk deteksi lokasi.

### Rekap presensi ikut BU basis staff

Riwayat presensi di Admin Portal disaring berdasarkan **BU basis** staff (tempat kerja utama), **bukan** BU lokasi absen. Contoh: staff dengan basis **BU Admin** yang absen di outlet **Central Kitchen** (BU Cafe) tetap muncul di rekap **BU Admin**, sedangkan kolom **Outlet** tetap menampilkan *Central Kitchen* (dengan keterangan kecil "di BU Cafe" bila BU-nya berbeda). Pilihan filter Outlet otomatis ditambah outlet BU lain yang muncul di data. Baris lama yang belum punya basis di-fallback ke BU lokasi. Ini menyamakan perilakunya dengan **Rekap NBM**, yang memang sudah berbasis outlet/BU basis.

**Perbaikan: catatan shift bocor ke BU non-shift.** Halaman Presensi Staff App dulu menyalakan info shift dengan `allOutlets.some((o) => o.shift_enabled)`. `allOutlets` berasal dari RPC `list_attendance_outlets()` yang mengembalikan outlet **semua BU**, jadi cukup satu outlet BU lain mengaktifkan Shift dan **semua staff di semua BU** ikut kena catatan "belum dijadwalkan" + status `Tanpa jadwal` di record presensinya. Sekarang dicek dari **outlet basis staff** (`baseOutlet.shift_enabled`) saja. Tidak ada logika hari Minggu/akhir pekan di sistem — sebuah hari hanya dianggap libur kalau admin menandainya `Libur` di Jadwal Shift.

**Catatan: Mode Tugas Keluar (Storing/OTP) mengikuti BU basis.** `getExitTaskMode(nbmBase.business_unit_id)` dan `redeemExitOtp(..., nbmBase.business_unit_id)` — jadi staff dengan basis BU Admin **tidak** diminta OTP walau absen di outlet BU Cafe yang modenya OTP. Ini disengaja dan konsisten dengan aturan NBM: kebijakan mengikuti BU yang mengupah, bukan BU lokasi fisik.

**Catatan teknis (perbaikan lanjutan):** nama outlet/BU lokasi absen **tidak lagi di-embed** lewat PostgREST. RLS `outlets_select`/`business_units_select` hanya mengizinkan admin membaca baris dalam scope-nya sendiri, sehingga presensi di outlet BU lain balik `null` dan kolom Outlet tampil "-". Nama outlet sekarang diresolusi di sisi UI lewat RPC security-definer `list_attendance_outlets()`. Berlaku untuk tabel rekap di tab **Presensi**, kolom *Lokasi Absen* di **Rekap NBM**, dan **Riwayat Terakhir** di Staff App. Tabel rekap juga kini menampilkan pesan error kalau query gagal (sebelumnya diam-diam kosong).

## Fase 3 — Pengajuan Cuti

Jalankan migration `0013_leave.sql`, lalu aktifkan modul **Cuti** untuk BU lewat Admin Portal → Master BU & Outlet → tombol **Modul** (centang "Pengajuan Cuti").

- **Staff App** (menu Cuti): lihat **sisa jatah cuti tahunan**, **ajukan cuti** (jenis, tanggal, alasan, lampiran opsional), lihat riwayat & status, dan **batalkan** pengajuan yang masih menunggu.
- **Admin Portal** (menu Cuti), 3 tab:
  - **Pengajuan** — approve/tolak dengan catatan, lihat lampiran, filter per status.
  - **Jenis Cuti** — kelola jenis (default global: Cuti Tahunan [potong jatah], Sakit, Izin). Admin BU bisa tambah jenis khusus BU; jenis global hanya Super Admin.
  - **Jatah Cuti** — atur jatah tahunan per staff; sisa dihitung otomatis dari cuti disetujui yang memotong jatah.
- **Approver**: admin mana pun di scope staff (outlet_admin/bu_admin/super_admin), lewat RLS `is_admin_of_outlet` / `is_bu_admin`.
- **Lampiran** disimpan di bucket privat `leave-attachments` (RLS: pemilik + admin scope).
- **Integrasi presensi**: staff yang punya cuti disetujui mencakup hari ini **tidak** dikirimi reminder "belum clock in" (perlu deploy ulang `send-attendance-reminders`).

## Arsitektur modular per Business Unit

Setiap Business Unit punya daftar modul aktif sendiri (tabel `bu_modules`), jadi menu & fitur yang muncul di Staff App/Admin Portal beda-beda tergantung BU tempat staff login. Modul baru didaftarkan lewat `registerModule(code, renderFn)` di `module-loader.js` — tidak perlu ubah kode shell.

## Central Kitchen

Outlet punya `outlet_role`: `standalone`, `central_kitchen`, atau `served_by_ck`. Outlet ber-role `served_by_ck` menunjuk ke outlet CK lewat kolom `served_by_outlet_id`. Satu CK bisa melayani banyak outlet. Owner bisa ubah role ini kapan saja lewat Admin Portal (modul Organization — belum dibangun di Fase 0 ini).

## Daily Activities (dulu Ceklis Kebersihan)

Jalankan migration `0016_cleaning_checklist.sql`, lalu aktifkan modul **Daily Activities** untuk BU lewat Admin Portal → Master BU & Outlet → tombol **Modul**.

> Modul ini dulu bernama *Ceklis Kebersihan*. Penggantian namanya ada di migration `0045` — nama modul disimpan di tabel `modules`, jadi mengubah teks di kode saja tidak cukup: kartu Staff App & menu Admin Portal membacanya dari database.

- **Admin Portal** (menu Daily Activities), 3 tab:
  - **Item Ceklis** — daftar item (rata/flat), berlaku semua outlet di BU. Atur urutan & aktif/nonaktif.
  - **Sesi** — sesi per hari (mis. Buka, Tutup, atau shift), per BU.
  - **Rekap** — lihat sesi yang sudah dikerjakan per outlet/tanggal: siapa, catatan, **foto bukti**, dan detail centang item.
- **Staff App** (menu Daily Activities): pilih outlet & sesi, centang item, **wajib 1 foto bukti**, kirim. Sesi yang sudah selesai hari itu ditandai ✅ (1 run per outlet/sesi/hari).
- Foto disimpan di bucket privat `checklist-photos` (RLS: pemilik + admin outlet). Aktivitas otomatis muncul di **Dashboard**.

## Fase 4 — Master Produk & Resep (Cafe)

Jalankan migration `0017_master_product.sql`, lalu aktifkan modul **Master Produk** untuk BU Cafe lewat Master BU & Outlet → tombol **Modul**. Admin-only (data master).

- **3 tipe produk**: Bahan Baku, Setengah Jadi, Produk Jadi.
- **Satuan pakai** (di resep/stok) + **konversi beli**: satuan beli, isi per satuan beli, harga beli. Contoh: gula — satuan pakai `gram`, beli `karung`, isi `25000`, harga `Rp150.000/karung` → biaya per gram dihitung otomatis.
- **Resep berjenjang (BOM)**: produk Setengah Jadi & Jadi punya resep dari bahan lain (baku/setengah jadi) + **yield/hasil**. **HPP** tiap produk dihitung otomatis & bertingkat; untuk Produk Jadi ditampilkan juga **margin** terhadap harga jual.
- Tab **Produk** (kelola produk + lihat HPP/margin) & **Resep** (editor bahan + yield).

## Fase 5 — Inventory (Cafe)

Jalankan migration `0018_inventory.sql`, lalu aktifkan modul **Inventory** untuk BU Cafe lewat Master BU & Outlet → tombol **Modul**.

- **Ledger pergerakan stok** (append-only) + view saldo `stock_balances`. Jenis: **Penerimaan**, **Waste**, **Opname** (input jumlah fisik → sistem hitung selisih), **Transfer** antar-outlet (lewat RPC `transfer_stock`, otomatis catat keluar+masuk).
- **Staff App** (menu Inventory): pilih outlet, lihat stok, catat Penerimaan/Waste/Opname/Transfer di outletnya.
- **Admin Portal** (menu Inventory), 2 tab: **Stok** (saldo per produk + nilai HPP + total; bisa per outlet atau gabungan) & **Riwayat** (semua pergerakan, filter outlet/jenis/tanggal).
- Nilai stok memakai **HPP dari Master Produk**. Aktivitas otomatis muncul di **Dashboard** (📦). Konsumsi produksi & penjualan akan mengurangi stok otomatis di fase berikutnya.

### Revisi Fase 5 (migration `0019_units_and_opname_toggle.sql`)

- **Master Satuan (global)** — tab **Satuan** di Master Produk (hanya Super Admin yang ubah). Field satuan di produk kini **dropdown** dari daftar ini, biar konsisten.
- **Dropdown pencarian fuzzy** — pemilih produk (resep & inventory, staff + admin) kini bisa diketik untuk mencari.
- **Toggle opname staff** (per BU) — hanya **Super Admin** yang bisa mengaktifkan (kontrol di Admin Portal → Inventory). Kalau mati, tombol Opname di Staff App disembunyikan. Dijaga RPC `set_allow_staff_opname`.
- **Import Excel** — di Master Produk, tombol **Template** + **Import Excel** untuk Produk & Resep (.xlsx/.csv, pakai SheetJS dari CDN, mode tambah-baru-saja).

## Fase 6 — Produksi di Outlet (Cafe)

Jalankan migration `0020_production.sql`, lalu aktifkan modul **Production** untuk BU Cafe lewat Master BU & Outlet → tombol **Modul**.

- **Staff App** (menu Produksi): pilih outlet & produk (yang punya resep), isi **jumlah hasil (output)**. Sistem menampilkan **kebutuhan bahan** (proporsional dari resep) + stok saat ini. Saat dicatat: stok bahan **berkurang** & stok produk hasil **bertambah** otomatis (atomik lewat RPC `record_production`). Stok bahan **boleh minus** (produksi tidak diblokir).
- **Admin Portal** (menu Produksi): riwayat produksi (filter outlet/tanggal). Pergerakan **Pemakaian**/**Produksi** juga muncul di Inventory → Riwayat dan di **Dashboard** (🏭).
- Selain "Produk" (lihat-saja: nama + stok) kini juga tersedia di Staff App bila modul Master Produk aktif.

### Revisi Fase 5 & 6 (migration `0021_recipe_modes.sql`)

- **Resep ber-mode**: produk **Setengah Jadi** = 1 resep **Produksi** (dibuat di CK); produk **Jadi** bisa 2 varian resep — **Standalone** (dari bahan baku) & **Dilayani CK** (dari setengah jadi). HPP dihitung per varian. Diatur di Master Produk → tab Resep (tombol per varian).
- **Produksi khusus Central Kitchen**: fitur Produksi di Staff App hanya bisa dipakai di outlet ber-peran **Central Kitchen** (outlet standalone/dilayani-CK tidak produksi — stok bahannya berkurang saat penjualan, Fase 8).
- **Toggle penjualan per outlet** (`allow_sales`): ada di Master BU & Outlet saat tambah/edit outlet. Default nyala untuk outlet biasa; Central Kitchen bisa diaktifkan bila suatu saat ikut menjual. (Dipakai penuh di Fase 8.)

## Revisi Fase 6 — Fitur Menu (outlet) & perbaikan

Jalankan migration `0023_menu_plan.sql`, lalu aktifkan modul **Menu** untuk BU Cafe.

- **Outlet tidak produksi** — kartu **Produksi** kini hanya tampil di outlet **Central Kitchen**; outlet penjualan melihat kartu **Menu**. (Digating otomatis berdasarkan peran outlet.)
- **Fitur Menu (Staff App)** — tabel menu (Produk Jadi) dengan **filter kategori**; kolom **Jumlah tersedia** bisa **diedit langsung** (tersimpan otomatis). Ketuk nama menu untuk melihat **resep** (sesuai mode outlet: Standalone/Dilayani CK) + **stok bahan di outlet** + perkiraan "bisa dibuat berapa menu". Mengisi jumlah **tidak** mengurangi stok — hanya panduan POS agar tidak salah sold-out. Stok berkurang saat penjualan (Fase 8). Jumlah bersifat per hari.
- **Kategori produk** — ditambahkan di Master Produk (field opsional) untuk pengelompokan/ filter menu.
- **Perbaikan dropdown pencarian** — daftar hasil pencarian di "Tambah Bahan" (Resep) & "Tambah Produk" (Pengiriman) tidak lagi terpotong.

## Fase 7 — Pengiriman/Dispatch CK → Outlet (Cafe)

Jalankan migration `0022_dispatch.sql`, lalu aktifkan modul **Pengiriman** untuk BU Cafe lewat Master BU & Outlet → tombol **Modul**.

- Alur **dua langkah**: **Central Kitchen mengirim** (surat jalan multi-produk; stok CK langsung berkurang) → **outlet tujuan konfirmasi terima** (isi jumlah aktual diterima; stok outlet bertambah sebesar yang diterima). Selisih dikirim vs diterima = susut di perjalanan.
- **Staff App** (menu Pengiriman): bagian **Kirim ke Outlet** hanya muncul di outlet Central Kitchen; bagian **Kiriman Masuk** untuk konfirmasi penerimaan. Atomik lewat RPC `create_dispatch` & `receive_dispatch`.
- **Admin Portal** (menu Pengiriman): daftar semua pengiriman (filter status/tanggal) + detail item (dikirim vs diterima). Aktivitas muncul di **Dashboard** (🚚 kirim / 📥 terima).

## Revisi Fase 7 — Transfer/Retur, surat jalan PDF, format angka

Jalankan migration `0024_dispatch_code.sql` (nomor surat jalan). Perubahan aplikasi:

- **Sisi outlet (non-CK)**: form "Kirim dari CK" diganti jadi **Transfer antar Outlet** & **Retur ke Central Kitchen** (pilih jenis) — tetap alur dua langkah + surat jalan. **CK** tetap "Kirim ke Outlet". Menu adaptif per peran outlet basis.
- **Kirim & Kiriman Masuk kini tabel yang langsung diedit** (bukan pop up form). Saat **Simpan/Kirim** → muncul info **"Surat jalan XXX"**, PDF surat jalan **terunduh otomatis**, lalu dialog **Bagikan via WhatsApp** (teks ringkas; lampirkan PDF-nya manual). PDF dibuat client-side (jsPDF dari CDN, butuh internet).
- **Nomor surat jalan** otomatis: `SJ-YYMMDD-XXXX`.
- **Separator ribuan** dirapikan menyeluruh: tampilan angka pakai format Indonesia (`1.500,5` — ribuan titik, desimal koma) via `formatNum`; input uang tetap berpemisah ribuan; input jumlah (bisa desimal) tetap angka biasa agar pecahan tidak rusak.

## Fase 8 — Penjualan (Cafe)

Jalankan migration `0025_sales.sql`, lalu aktifkan modul **Penjualan** untuk BU Cafe. Outlet harus punya **Bisa Penjualan** (`allow_sales`) menyala (Master BU & Outlet).

- **Staff App** (menu Penjualan): pilih outlet & kategori, isi **jumlah terjual per menu** hari ini → **Simpan**. Stok bahan otomatis berkurang sesuai **resep menu** (mode outlet: Standalone/Dilayani CK) via RPC `record_sales`; **omzet** (qty × harga jual) tercatat. Stok boleh minus. Rekap penjualan hari ini + total omzet tampil di bawah.
- **Admin Portal** (menu Penjualan): laporan per menu (jumlah terjual + omzet), filter outlet & rentang tanggal, plus total omzet. Aktivitas muncul di **Dashboard** (💰).
- Pemakaian bahan penjualan juga muncul di **Inventory → Riwayat** (jenis "Pemakaian", catatan "Penjualan").

## Fase 9 — Kas (Cash Ledger)

Jalankan migration `0026_cash_ledger.sql`, lalu aktifkan modul **Kas** untuk BU lewat Master BU & Outlet → tombol **Modul**.

- **Kas dipegang per user** (pemegang kas), outlet dicatat sebagai konteks. Saldo dihitung dari buku kas (view `cash_balances`).
- **Staff App** (menu Kas): kartu **Saldo Kas Saya** + tombol **Kas Masuk**, **Kas Keluar**, **Transfer** (ke pengguna lain di BU, atomik lewat RPC `transfer_cash`). Tiap entri bisa pilih **kategori** & lampirkan **foto bukti** (bucket privat `cash-proofs`). Riwayat kas tampil di bawah.
- **Admin Portal** (menu Kas), 2 tab: **Saldo & Mutasi** (saldo per pemegang + total BU; mutasi dengan filter pemegang/jenis/tanggal + ringkasan masuk/keluar/net) dan **Kategori** (kelola kategori kas per BU, arah Masuk/Keluar/keduanya).
- **Kas dicatat manual** — omzet penjualan **tidak** otomatis masuk kas (menghindari dobel-hitung karena ada pembayaran non-tunai). Aktivitas kas muncul di **Dashboard** (💵).

### Revisi: kas melekat pada USER (migration `0040_cash_per_user.sql`)

Sebelumnya saldo dikelompokkan per `(business_unit_id, holder_id)`, sehingga satu orang punya beberapa "dompet" terpisah dan **saldonya berubah setiap berganti BU**. Sekarang **satu user = satu saldo**, apa pun BU/outlet yang sedang aktif.

- `cash_balances` mengelompokkan **hanya per `holder_id`**.
- Entri baru **tidak lagi menyimpan** `business_unit_id`/`outlet_id`. Kolomnya **tidak di-drop** — dipertahankan supaya riwayat lama tetap utuh dan bisa diaudit (`drop not null` + komentar DEPRECATED).
- **Akses: hanya Super Admin.** Kas dianggap data tingkat organisasi — admin BU tidak lagi bisa melihat kas siapa pun. Tab `cash_ledger` jadi `superAdminOnly` (tidak bisa diberikan lewat Izin Admin) dan `core: true` (tidak lagi bergantung toggle modul per BU).
- **Transfer lintas BU** — RPC `transfer_cash(p_to_user, p_amount, p_notes)`; signature lama yang membawa `p_bu`/`p_outlet` di-drop. Penerima cukup anggota organisasi mana pun. Daftar penerima dari RPC security-definer `list_cash_members()` (id + nama saja).
- **Kategori kas jadi global** (`business_unit_id` nullable, entri baru NULL), dikelola Super Admin. Kategori lama per-BU tetap terbaca supaya entri lama tidak kehilangan namanya.
- **Bukti kas**: policy storage berubah jadi pemilik + Super Admin (policy lama menempel ke `is_bu_admin(ce.business_unit_id)` yang kini kosong).
- **Menu Staff App tetap muncul saat pindah BU.** Kalau BU yang sedang aktif tidak mengaktifkan modul Kas, menunya tetap ditampilkan selama **salah satu** BU milik user mengaktifkannya (`getModulesActiveInAnyBu()`). Tanpa ini, saldo pribadi jadi tidak terjangkau hanya karena berpindah BU — persis masalah yang mau diperbaiki.

**Konsekuensi yang perlu diketahui:** karena pengeluaran kas tidak lagi menyimpan outlet penanggungnya, **laporan Laba Rugi kehilangan komponen beban**. Laporannya diubah jadi **Laba Kotor** (Omzet − HPP) — sengaja *tidak* dibiarkan menampilkan "laba bersih" yang salah. Untuk laba bersih, beban perlu punya atribusi outlet sendiri (mis. modul Biaya/Expense terpisah dari kas pribadi).

## Revisi UI — pengelompokan menu & tema

Tanpa migration (frontend saja).

- **Warna bar HP**: `theme-color` default kini **#f5f5f5** (bukan hijau), dan otomatis **mengikuti warna tema BU** setelah login (Staff App & Admin Portal).
- **Pengelompokan menu Admin Portal** (sub-tab dalam satu menu):
  - **BU & Outlet** (dulu "Master BU & Outlet") → tab *Organisasi & Outlet*, *Tampilan BU*
  - **User** (dulu "Master User") → tab *Master User*, *Pengajuan Cuti*, *Kas*
  - **Inventory** → tab *Stok & Riwayat*, *Master Produk*, *Produksi*, *Penjualan*
  - Tab hanya muncul kalau modulnya aktif untuk BU tersebut. Modul lain (Presensi, Ceklis, Pengiriman, Menu) tetap menu tersendiri.
- **UI dipercantik**: tab grup bergaya "pill" dengan warna BU, menu sidebar punya penanda aktif, animasi transisi halaman (fade-in), efek fokus pada input, hover baris tabel, dan tombol sekunder yang seragam. Semua animasi otomatis nonaktif bila perangkat menyetel *reduce motion*.

## Revisi Presensi (migration `0027_storage_upsert_fix.sql`)

- **Perbaikan foto gagal terunggah** — upload memakai `upsert:true` sehingga Storage juga memeriksa izin **UPDATE** pada `storage.objects`, padahal policy sebelumnya hanya INSERT+SELECT → muncul error RLS dan presensi sempat tersimpan **tanpa foto**. Migration ini menambah policy UPDATE untuk bucket selfie presensi, lampiran cuti, foto ceklis, dan bukti kas; policy SELECT selfie juga diperbaiki (sebelumnya tidak pernah cocok karena `storage.foldername()` tidak memuat nama file).
- **Urutan disimpan diubah**: foto **diunggah lebih dulu**, baru record presensi dibuat — jadi tidak mungkin lagi ada presensi tanpa foto.
- **Daftar wajah tidak lagi langsung lanjut** — setelah wajah terdaftar muncul layar konfirmasi ("Wajah Berhasil Didaftarkan") dan staff harus menekan **Lanjut ke Presensi**. Pendaftaran wajah tidak pernah mencatat presensi.
- **Mode Tugas Luar (Storing)** — saat terdeteksi di luar area outlet, muncul ajakan **Aktifkan Mode Tugas Luar**; **keterangan wajib diisi** (plus OTP bila BU memakai mode OTP), lalu ada **dialog konfirmasi**. Setelah aktif, tampil banner menetap "🚩 Kamu dalam mode Tugas Luar" beserta keterangannya, dan bisa dibatalkan. Clock in di luar area diblokir sampai mode ini dikonfirmasi.
- **UI presensi dipercantik** — kartu status, tombol ambil foto bergaya khusus, indikator "sedang bekerja" berdenyut, modal kamera lebih halus, dan pesan/toast yang lebih jelas.
- **Admin → Presensi**: tabel rekap dapat kolom **Tipe** (Normal / Tugas Luar-Storing, plus penanda OTP) dan **Keterangan**, serta tombol **⇩ Export PDF**.
- **Admin → Rekap NBM**: tombol **⇩ Export PDF**, dan filter tanggal otomatis terisi **tanggal 1 bulan berjalan s/d hari ini** (langsung tampil saat tab dibuka).

## Koreksi nominal NBM & pintasan Admin Portal

Jalankan migration `0028_nbm_adjustments.sql`.

- **Edit nominal NBM langsung di tabel** (Admin Portal → Presensi → Rekap NBM): klik kolom **Total**, ketik nominal baru, tekan Enter/keluar kolom → muncul **dialog konfirmasi** (bisa diisi alasan). Setelah disimpan, kolom baru **Keterangan** menampilkan *"Diedit oleh {nama} · {tanggal} — {catatan}"*, nominalnya ditandai kuning, dan tersedia tombol **Kembalikan hitungan sistem**. Total per staff & **Export PDF** otomatis memakai nominal hasil koreksi (kolom Keterangan ikut di PDF).
- Nominal asli hasil hitungan sistem tidak ditimpa — koreksi disimpan terpisah di tabel `nbm_adjustments` (hanya admin BU yang boleh mengubah), jadi jejak audit tetap ada.
- **Pindah mode lewat header** (Staff App ↔ Admin Portal): akun ber-peran admin mendapat **segmented switcher** di header — *📱 Staff App | 🛠️ Admin Portal* — dengan mode aktif ditandai. Di Staff App switcher menyatu dengan header bertema BU (di layar sempit turun ke baris kedua, rata tengah); di Admin Portal ada **header bar baru** berisi nama BU aktif + switcher di kanan (sticky, aman dari tombol menu ☰ di mobile). Navigasi memakai halaman yang sama sehingga **tetap di dalam PWA** yang ter-install.

## Revisi Pengiriman — Order dari Outlet ke CK

Jalankan migration `0031_stock_orders.sql`. Alur pengiriman kini punya langkah awal **Order**:

1. **Outlet buat order** (Staff App → Pengiriman → *Order ke Central Kitchen*): pilih produk + jumlah. Tujuan **otomatis** ke CK yang melayani outlet itu (dari setelan `served_by_outlet_id`); kalau belum diatur, staff pilih manual. Nomor order otomatis: `OR-YYMMDD-XXXX`. Outlet bisa memantau status ordernya & **membatalkan** selama masih menunggu.
2. **CK memproses**: di outlet CK muncul daftar **Order Masuk**; ketuk nomor order → tabel berisi *Diminta* vs **Dikirim** (bisa diubah) → **Kirim & Buat Surat Jalan** → otomatis jadi dispatch (stok CK berkurang) + **PDF surat jalan** + share WhatsApp. CK juga bisa **Tolak Order** dengan alasan.
3. **Outlet terima**: surat jalan muncul di *Kiriman Masuk* → ketuk → isi jumlah diterima → simpan (alur lama, tidak berubah).

Aturan yang dipakai: **sekali kirim order langsung selesai** (kekurangan dipesan ulang), dan **CK boleh menolak dengan alasan**. Order & kiriman masuk ikut auto-refresh 15 detik.

### Order bisa diedit (migration `0035_stock_order_edit.sql`)

Order yang **sudah bernomor** tetap bisa diubah outlet selama statusnya masih *Menunggu diproses* — nomor order **tidak berubah**. Tombol **Edit** ada di tabel *Order Saya*; isinya dimuat ulang ke pemilih produk (lengkap dengan filter kategori & stok), lalu disimpan lewat RPC `update_stock_order`.
Tabel *Order Saya* dapat kolom **Keterangan** berisi **“✎ Diedit oleh {nama} · {tanggal & jam}”**. Yang boleh mengubah: pembuat order atau admin outlet asal; order yang sudah dikirim/ditolak tidak bisa diubah.

### Tampilan Pengiriman (Staff App)

- **Bertab, tidak lagi form bertumpuk**. Tab menyesuaikan peran outlet: outlet biasa → *🧾 Order ke CK*, *🔁 Transfer / Retur*, *📦 Kiriman Masuk*; Central Kitchen → *📥 Order Masuk*, *🚚 Kirim ke Outlet*, *📦 Kiriman Masuk*.
- **Pemilih produk baru** (`item-picker.js`) dipakai di semua form tambah produk: **filter Kategori & Sub-kategori** (sub-kategori mengikuti kategori terpilih) + pencarian fuzzy per baris, dan kolom **Stok Akhir** di outlet asal supaya staff tahu sisa stok saat menentukan jumlah order/kirim.
- **Produk bertipe Menu tidak ditampilkan** di Order maupun Pengiriman (hanya bahan baku & setengah jadi), supaya tidak membingungkan staff.
- Di sisi CK, tabel proses order juga menampilkan **Stok CK** per produk (merah bila stok kurang dari yang diminta).

## Revisi Inventory, Kategori Produk & Modul Menu

Jalankan migration `0030_product_subcategory.sql`.

- **Stok Opname jadi tabel isi-langsung** (Staff App → Inventory → **📋 Stok Opname**): menampilkan **semua bahan** dengan kolom *Stok Akhir*, **Stok Fisik** (diisi langsung di tabel), *Satuan*, dan **Selisih** yang dihitung otomatis saat mengetik (hijau/merah). Ada **filter kategori** + **pencarian fuzzy** untuk mempercepat pencarian saat opname. Baris yang dikosongkan diabaikan; simpan sekali untuk semua koreksi (dengan konfirmasi). Menggantikan pop up per-produk.
- **Kategori & Sub-kategori produk**: field kategori kini **dropdown pencarian fuzzy** yang otomatis terisi dari kategori yang sudah ada, plus opsi **“+ Tambah …”** untuk membuat kategori/sub-kategori baru langsung dari dropdown. Ditampilkan juga di tabel Master Produk.
- **Modul Menu di Admin Portal** (BU & Outlet → grup **Inventory** → tab **Menu**): daftar seluruh produk bertipe **Menu**, lengkap dengan **HPP Standalone** & **HPP Dilayani CK** (dihitung dari resep + harga bahan/setengah jadi), **margin**, **edit harga jual langsung di tabel**, serta tombol **atur resep per varian**. Ada filter kategori & pencarian fuzzy. Editor resep kini komponen bersama (`recipe-editor.js`) yang dipakai Master Produk maupun Menu.

## Update: Data Staff, Profil, & penyesuaian UI

Jalankan migration `0032_staff_profile_and_waste.sql`.

- **Data staff lengkap** di `user_profiles`: nama KTP, no. KTP, jenis kelamin, alamat KTP, kode pos, nama ibu kandung, nomor darurat, ukuran baju/celana/sepatu, status kawin, NPWP, dan **foto staff** (bucket privat `staff-photos`).
  Migration ini juga menambah **policy UPDATE untuk admin BU** pada `user_profiles` — sebelumnya admin sama sekali tidak bisa mengubah profil staff (hanya pemilik akun), sehingga tombol Edit/Nonaktifkan di Master User bisa gagal diam-diam.
- **Tab “Data Staff”** (Admin Portal → User): tabel seluruh data staff + **filter BU & outlet**, indikator kelengkapan data, detail per staff (termasuk foto), dan **Export PDF**.
- **Profil di Staff App** (ikon 👤 di header): staff mengisi/mengubah data pribadinya sendiri & mengunggah foto. Scope, role, modul, BU, dan outlet tetap hanya bisa diubah di Admin Portal.
- **Beranda Staff App**: **foto staff** tampil di samping sapaan (fallback inisial nama), dan **kartu ringkasan Presensi hari ini** dipindah ke sebelah sapaan (status belum absen / sedang bekerja / selesai, ketuk untuk membuka modul Presensi).
- **Pengiriman**: **Kiriman Masuk dikeluarkan dari sub-tab** dan disorot di atas (kartu bergaris kuning + jumlah kiriman), sementara Order/Transfer tetap sebagai sub-tab.
- **Inventory**: label diperjelas — “+ Penerimaan” → **📥 Terima dari Supplier**, “Waste” → **🗑️ Waste / Spoil** dengan pilihan **tipe**: *Spoil* (bahan/setengah jadi rusak → stok bahan berkurang langsung) atau *Waste* (menu jadi terbuang → **bahan dipotong sesuai resep menu** lewat RPC `record_menu_waste`).
- **Audit tipe Menu**: produk bertipe Menu tidak lagi muncul di form penambahan bahan mana pun (Inventory, Opname, Transfer, Order/Pengiriman, Resep) — hanya di modul Menu, Penjualan, dan pilihan Waste menu.

## Fase 10 — Modul Armada (Fleet)

Jalankan migration `0036_fleet.sql`, lalu aktifkan modul **Armada** untuk BU lewat Master BU & Outlet → tombol **Modul**. Modul ini **admin-only** (tidak ada halaman Staff App).

Admin Portal → **Armada**, 4 tab:

- **Kendaraan** — data lengkap: nomor polisi, **Merk & Tipe** (dropdown master), jenis, tahun, warna, **no. rangka & no. mesin**, **Nama STNK**, **Area Rental** (dropdown master), status (**Tersedia / Direntalkan / Perawatan / Nonaktif**), dokumen, dan catatan. Tombol **Detail**, **Edit**, **Rentalkan/Selesai Rental**, **Import xlsx**, dan **Export PDF**.
- **Rental** — daftar kendaraan yang **sedang direntalkan** beserta **area rental**, penyewa, dan periodenya, plus **riwayat rental**.
- **Dokumen & Reminder** — kotak sorot **🔔 Perlu Perpanjangan** berisi dokumen yang **kedaluwarsa** atau mendekati jatuh tempo (STNK pajak tahunan, STNK 5 tahun, KIR), diurutkan paling mendesak. Bisa **Kirim via WhatsApp** (tanpa API) dan **Export PDF**. Di bawahnya ada tabel semua dokumen + catatan kendaraan yang tanggalnya belum diisi.
- **Pengaturan** — **ambang reminder** (default 30 hari sebelum jatuh tempo) + **Master Data** (kelola Merk, Tipe, Area Rental).

### Revisi Armada (migration `0037_fleet_masters.sql`)

Jalankan `0037_fleet_masters.sql`. Master merk/tipe/area **tidak di-seed hardcode** — isinya murni dari input user, dan data kendaraan yang sudah ada otomatis dijadikan isi master awal.

- **Merk & Tipe jadi dropdown bertingkat.** Tabel `vehicle_brands` dan `vehicle_models` (tipe selalu menempel pada satu merk). Pilih **Toyota** → dropdown Tipe hanya menampilkan Avanza/Innova/…; pilih **Daihatsu** → Xenia/Gran Max/… Keduanya **bisa ditambah langsung dari form kendaraan**: ketik nama baru lalu pilih **“+ Tambah”**, tersimpan ke master saat form disimpan.
- **Kepemilikan → Nama STNK.** Kolom `vehicles.ownership` di-*rename* jadi `stnk_owner_name` dan berubah dari pilihan hardcode menjadi **teks bebas** (nama pemilik sesuai STNK). Ikut tampil di tabel (di bawah plat), Detail, dan Export PDF.
- **Outlet/Pool → Area Rental.** Tabel `rental_areas` sebagai master; field di form kendaraan jadi dropdown (bisa tambah dari form) supaya penulisan area seragam antar admin. Nilai lama dari outlet/pool otomatis dipindah jadi area. `vehicles.rental_area` kini berarti **area kendaraan yang menetap** — **Selesai Rental tidak lagi mengosongkannya**; area sesi rental tetap tersimpan di `vehicle_rentals.rental_area`.
- **Filter baru** di tab Kendaraan: **Area Rental**, **rentang jatuh tempo pajak STNK**, dan **rentang masa berlaku KIR** (selain status & pencarian). Ada tombol **Reset filter**, jumlah baris yang tampil, dan ringkasan filter ikut tercetak di **Export PDF**.
- **Import massal .xlsx/.csv** (`fleet-import.js`, SheetJS via CDN). Kolom wajib hanya **Nomor Polisi**; nama kolom fleksibel (mis. `Merk`/`Merek`/`Brand`, `Nopol`/`Plat`). Tanggal menerima `YYYY-MM-DD`, `DD/MM/YYYY`, dan serial Excel. Merk/Tipe/Area baru **otomatis masuk ke master**. Ada opsi **perbarui kendaraan yang nopolnya sudah ada** (status kendaraan yang sedang direntalkan tidak ditimpa), tombol **Download template**, dan ringkasan hasil (ditambah/diperbarui/dilewati/master baru + daftar error per baris).
- **Kelola master** di tab Pengaturan: tambah/ubah nama/hapus Merk, Tipe, dan Area. Mengubah nama master ikut memperbarui kendaraan yang memakainya.
- `formDialog` kini mendukung `onChange` pada field `searchselect`, dipakai untuk dropdown bertingkat Merk → Tipe.

## Modul Shift (jadwal kerja)

Jalankan migration `0034_shift.sql`, lalu **deploy ulang** `send-attendance-reminders` (reminder kini sadar jadwal shift).

- **Aktivasi per outlet** — hanya **Super Admin** (Admin Portal → Shift → tab *Pengaturan*), lewat RPC `set_outlet_shift_enabled`.
- **Pengaturan per BU** (admin BU): **jumlah shift 2–4** + **toleransi terlambat** (menit).
- **Jam shift per outlet** (admin BU & admin outlet): nama + jam mulai/selesai tiap slot. **Mendukung shift lintas tengah malam** (jam selesai < jam mulai otomatis dianggap +1 hari).
- **Jadwal** (admin BU & admin outlet): tabel mingguan **diedit langsung** — baris staff, kolom tanggal, pilih shift atau **Libur** per sel, tersimpan otomatis. Bisa geser minggu / pilih tanggal acuan.
- **Staff App** (menu Shift): tabel jadwal 1 minggu (default minggu berjalan), baris staff & kolom tanggal, baris sendiri disorot, hari ini ditandai.
- **Integrasi presensi**:
  - Halaman Presensi menampilkan **shift hari ini** + toleransi; kalau libur/belum dijadwalkan diberi catatan khusus.
  - Saat clock in, sistem menilai keterlambatan dan menyimpan **snapshot** di record: `Tepat waktu` / **`Toleransi`** (masih dalam batas) / **`Terlambat`** (lewat batas, beserta selisih menit) / `Tanpa jadwal` / `Hari libur`.
  - Riwayat **Admin Portal → Presensi** dapat kolom **Shift** berisi nama shift + badge status & menit keterlambatan; ikut juga di **Export PDF**.
  - **Push reminder clock in** memakai **jam shift masing-masing staff** saat modul Shift aktif (staff libur/tidak dijadwalkan tidak diingatkan); outlet non-shift tetap memakai jam masuk outlet.
- Modul Shift juga bisa dibatasi lewat **Izin Admin** per user, dan muncul di Staff App sesuai **akses modul** & toggle modul BU.

## Kebijakan Hari Libur & Public Holiday

Jalankan migration `0038_public_holidays.sql`.

Sistem sengaja memisahkan **dua jenis "libur"** — menggabungkannya akan salah, karena staff cafe yang masuk saat Idul Fitri **dapat tarif libur tapi bukan sedang libur**:

| | Apa | Efeknya |
|---|---|---|
| `holidays` | Hari libur nasional/perusahaan | NBM tarif libur + bonus PH + hak cuti pengganti |
| `shift_schedules.is_off` | Libur **pribadi** staff | Tidak dinilai terlambat |

### Kebijakan libur: outlet dulu, baru BU (migration `0039`)

Satu BU bisa punya dua outlet dengan **hari libur rutin berbeda** (mis. CK libur Senin, cafe libur Selasa), sementara BU tanpa outlet (Divisi Admin) tetap butuh pengaturan di level BU. Karena itu kolom di `outlets` dibuat **nullable**:

- `outlets.holiday_policy` / `outlets.weekly_off_days` **NULL** → warisi dari BU
- terisi → menimpa kebijakan BU khusus outlet itu

Nullable (bukan default `'{}'`) supaya **“belum diatur”** bisa dibedakan dari **“sengaja tanpa libur mingguan”**. Resolusinya di `getHolidayPolicy(businessUnitId, outletId)`, per-field, dan mengembalikan `from: { policy, days }` yang menandai asal nilainya.

Dua modenya:

- **Tetap beroperasi** (`operational`, default) — Minggu & hari besar **tetap hari kerja**. Staff yang masuk dapat kompensasi PH. Untuk Cafe, Bengkel, Armada.
- **Ikut kalender libur nasional** (`follow_calendar`) — tanggal libur nasional **dan** hari libur rutin yang dicentang otomatis muncul sebagai **Libur** di Jadwal Shift, tanpa admin mengisi satu-satu.

Di Admin Portal: kartu **Kebijakan Hari Libur — Default BU** di atas (juga satu-satunya pengaturan untuk BU tanpa outlet), lalu **Hari Libur Rutin Outlet Ini** di tiap outlet dengan checkbox *Ikut kebijakan BU*.

Libur otomatis hanya **default tampilan** — admin tetap bisa menimpanya per tanggal kalau ada yang masuk. Tidak ada asumsi hari Minggu yang berlaku global: `resolveAutoOff()` hanya aktif untuk scope ber-policy `follow_calendar`. (Asumsi global semacam ini pernah jadi sumber bug lintas BU — lihat catatan perbaikan di bagian Presensi.)

Daftar hari libur tetap diisi untuk **kedua** mode; yang berbeda hanya efeknya.

### Menarik hari libur nasional (butuh Edge Function)

```bash
supabase functions deploy fetch-national-holidays --no-verify-jwt
```

Layanan hari libur publik Indonesia tidak mengirim header CORS, jadi fetch langsung dari browser selalu gagal dengan `Failed to fetch`. Edge Function `fetch-national-holidays` menariknya di sisi server, menormalkan bentuknya, dan mengembalikannya dengan header CORS yang benar. Function ini **tidak menulis apa pun ke database**.

**`--no-verify-jwt` wajib.** Tanpa flag itu, gerbang Supabase menolak request **preflight `OPTIONS`** dari browser — preflight tidak membawa header `Authorization`, jadi dibalas `401` sebelum kode function sempat jalan. Di browser gejalanya: `Failed to send a request to the Edge Function`. Aman karena function ini tidak menyentuh data user, tidak memakai `service_role`, dan satu-satunya input adalah angka tahun yang divalidasi. Detail & cara uji ada di `supabase/functions/fetch-national-holidays/README.md`.

**Jalur darurat (selalu berhasil).** Kalau penarikan otomatis gagal — apa pun sebabnya — dialognya otomatis beralih ke mode **tempel manual**: tersedia tombol untuk membuka **tiap** sumber di tab baru (membuka URL secara langsung tidak kena CORS), lalu isinya tinggal disalin-tempel. Menerima JSON dari layanan mana pun maupun baris sederhana `2026-01-01, Tahun Baru`. Hasilnya masuk ke daftar centang yang sama untuk disetujui.

Tombol **⇩ Tarik hari libur nasional** di Pengaturan NBM & Lembur → hasilnya **ditampilkan sebagai daftar centang untuk disetujui admin** sebelum masuk tabel `holidays`.

**Urutan sumber** (sengaja, berdasarkan ketahanan):

1. **`date.nager.at`** — open source, tanpa rate limit, **CORS terbuka** sehingga bisa ditarik langsung dari browser tanpa Edge Function. Namanya diambil dari `localName` (bahasa Indonesia). **Tidak memuat cuti bersama** — dialog persetujuan memperingatkan ini, dan cuti bersama ditambah manual setelah SKB 3 Menteri terbit.
2. `dayoffapi.vercel.app` — punya flag cuti bersama, tapi menumpang hosting gratis Vercel. Per Juli 2026 statusnya *"This deployment is temporarily paused"*.
3. `api-harilibur.vercel.app` — cadangan terakhir, hosting sejenis.

Sumber yang CORS-nya tertutup tetap dicoba lewat Edge Function. Kalau function membalas non-2xx, badan responsnya dibaca manual (`error.context.json()`) supaya pesan errornya menyebut **sumber mana** yang gagal, bukan sekadar "non-2xx status code".

API ini **pintasan input, bukan dependensi** — kalau layanannya mati, aplikasi tidak terganggu dan hari libur tetap bisa ditambah manual.

**Penarikan ulang menambal, bukan menduplikasi** — tapi *bukan* lewat `ON CONFLICT`. Index unik `uniq_holiday_bu_date` bersifat **partial** (`where outlet_id is null`), dan Postgres hanya mau memakai index partial untuk `ON CONFLICT` bila predikat `WHERE`-nya ikut disebutkan — yang tidak bisa dikirim lewat PostgREST. Gejalanya: *"there is no unique or exclusion constraint matching the ON CONFLICT specification"*. Karena itu `addHolidaysBulk()` membaca dulu tanggal yang sudah ada, meng-`UPDATE` yang cocok, dan meng-`INSERT` sisanya. Index partialnya tetap dipertahankan sebagai pengaman duplikat di level database.

Dua hal yang **tidak bisa** diandalkan dari API mana pun, jadi harus tetap bisa dikoreksi manual:

- **Cuti bersama** ditetapkan SKB 3 Menteri, biasanya baru terbit akhir tahun sebelumnya.
- **Idul Fitri/Adha** ditentukan sidang isbat dan bisa geser sehari dari prediksi hisab.

### Kompensasi PH (dinamis, per outlet)

Diatur di form NBM tiap outlet — semuanya default 0 supaya perhitungan lama tidak berubah sampai admin mengisinya:

- `holiday_amount` (sudah ada) — **menggantikan** NBM normal di hari libur.
- `ph_bonus_amount` — bonus **tambahan** di atas NBM hari libur, untuk yang tetap masuk.
- `ph_replacement_days` — hak **cuti pengganti** (hari) per hari kerja yang jatuh di hari libur nasional. Rekapnya di **Laporan → Hak Cuti Pengganti (PH)**.

Catatan: laporan PH baru menghitung **hak**-nya; pemberian ke jatah cuti staff masih manual lewat modul Cuti.

**RLS:** policy `holidays_select_member` ditambahkan supaya Staff App bisa membaca **tanggal** libur (untuk catatan di halaman Presensi & Jadwal Shift). Nominalnya (`outlet_nbm_config`, tier lembur) tetap admin-only.

### Penyeragaman istilah "Storing"

Semua label & teks bantuan yang sebelumnya hanya menulis **“Storing”** kini konsisten memakai **“Tugas Luar/Storing”** — di mode tugas keluar (Admin Portal), banner & dialog Staff App, kolom Rekap NBM, form Bonus, dan laporan. Nama kolom database (`is_storing`, `storing_bonus_amount`) dan kelas CSS **tidak** diubah supaya data lama tetap kompatibel.

Rekap NBM juga dapat kolom **Bonus PH** — sebelumnya `phBonus` sudah masuk ke Total tapi tidak punya kolom sendiri, sehingga jumlah kolom tidak sama dengan Total saat bonus PH diisi.

## Fase 11 — Laporan (Report)

**Tidak perlu migration.** Modul Laporan hanya membaca data yang sudah ada. Menunya bersifat **core** (tidak di-toggle per BU) karena isinya lintas modul, tapi tetap bisa dibatasi lewat **Izin Admin per user** (kode tab `report`).

Admin Portal → **📊 Laporan**: pilih **jenis laporan**, **outlet**, dan **periode** (default tanggal 1 bulan berjalan s/d hari ini), lalu **Tampilkan** / **Export PDF**. Tiap laporan menampilkan kartu KPI ringkas, tabel, dan **catatan metodologi** supaya angkanya bisa diaudit.

Laporan yang sudah tersedia:

- **Laba Kotor** (Keuangan) — Omzet penjualan − HPP bahan (dari resep aktif: mode *Standalone*, mundur ke *Dilayani CK*). Menu yang belum punya HPP disebutkan di catatan, bukan diam-diam dianggap nol. **Beban operasional belum termasuk** sejak modul Kas menjadi milik user (`0040`) — pengeluaran kas tidak lagi menyimpan outlet penanggungnya, jadi tidak bisa dibebankan per outlet. Laporan sengaja diberi nama *Laba Kotor*, bukan *Laba Rugi*, supaya angkanya tidak salah dibaca sebagai laba bersih.
- **Rekap Penggajian (NBM)** (SDM) — satu baris per staff: hari hadir, hari libur, storing, NBM dasar, lembur, bonus storing, **penyesuaian manual** (selisih terhadap hitungan otomatis dari tab Rekap NBM), dan total. Ada baris TOTAL.
- **Rekap Presensi & Disiplin** (SDM) — satu baris per staff: hadir, tepat waktu, toleransi, terlambat, total menit terlambat, tugas luar, hari cuti (dari pengajuan disetujui yang jatuh di periode), dan sesi belum clock out. Diurutkan dari yang paling sering terlambat, dan **staff dengan 0 hari hadir tetap ditampilkan**.
- **Hak Cuti Pengganti (PH)** (SDM) — staff yang tetap masuk di tanggal yang terdaftar sebagai hari libur nasional, beserta hak cuti penggantinya (dari `ph_replacement_days` outlet basis) dan daftar tanggalnya.
- **Rincian Mutasi Kas (per item)** (Keuangan) — keluar-masuk kas dirinci **per item, bukan per nota** (`0140`). Lihat bagiannya sendiri di bawah.

Laporan SDM mengikuti **BU/outlet basis** staff (tanda ★ di Master User), bukan lokasi absen fisik — konsisten dengan Rekap NBM.

### Menambah laporan baru

Kerangkanya generik: `report.admin.page.js` tidak tahu isi laporan apa pun. Cukup tambah satu entri di `REPORTS` pada `js/modules/report/report.service.js`:

```js
{
  key: 'stock_value',
  label: 'Nilai Persediaan',
  group: 'Inventory',
  description: 'Nilai stok per outlet.',
  build: async ({ businessUnitId, outletId, from, to }) => ({
    columns: [{ header: 'Produk', width: 2 }, { header: 'Nilai', width: 1, numeric: true }],
    rows: [['Gula', 'Rp150.000']],
    summary: [{ label: 'Total nilai', value: 'Rp150.000' }],  // opsional
    bold: [],                                                  // indeks baris tebal, opsional
    note: 'Catatan metodologi.'                                // opsional, mendukung **tebal**
  })
}
```

Pemilih periode/outlet, render tabel, kartu KPI, dan Export PDF otomatis ikut — UI tidak perlu disentuh.

### Kandidat laporan berikutnya

Selisih pemakaian bahan (resep × penjualan vs `stock_movements` — penangkap kebocoran), penjualan per menu & tren harian, arus kas, nilai persediaan, produksi & yield CK, pemenuhan order/pengiriman, utilisasi armada, sisa jatah cuti, kepatuhan ceklis kebersihan.

## Perbaikan: query "milik saya" wajib menyaring pemiliknya

**Gejala:** akun ber-role **super admin / admin BU** melihat "sudah clock in" di Staff App padahal belum absen. Dicek di Admin Portal, yang clock in ternyata **staff lain**. Akun staff biasa normal.

**Penyebab:** `getMyOpenSession()`, `getMyTodaySession()`, `getMyRecentAttendance()`, dan `listMyLeaveRequests()` menggantungkan pembatasan "milik saya" pada **RLS**, bukan menyaringnya sendiri. Padahal RLS presensi & cuti **sengaja** mengizinkan admin membaca baris staff lain (untuk rekap, koreksi, approval). Jadi untuk staff biasa hanya barisnya sendiri yang lolos — benar; tapi untuk admin, query `.limit(1)` mengambil baris **terbaru milik siapa pun**.

Karena itu bug ini hanya muncul pada akun admin, dan **bukan** karena role-nya salah.

**Perbaikan:** keempat fungsi kini menyaring `user_id` secara eksplisit.

**Pencegahan:** ada `tools/audit-owner-filter.cjs` — memindai semua fungsi ber-nama `*My*` yang menyentuh tabel dan memastikan pemiliknya disaring eksplisit (atau lewat RPC security-definer).

```bash
node tools/audit-owner-filter.cjs
```

Fungsi yang memang bukan milik satu orang (mis. `listMyOrders`, yang di-scope per **outlet**) didaftarkan di `PENGECUALIAN` beserta alasannya. Jalankan tiap menambah fungsi baru — kelas bug ini sulit terlihat saat uji coba karena staff biasa selalu melihat hasil yang benar.

## Perbaikan: data dari database di-escape sebelum masuk HTML

Seluruh UI dibangun dengan template literal + `innerHTML`. Nama outlet/BU/produk diketik manusia, jadi cepat atau lambat ada yang mengandung kutip atau `<`. Nama seperti `Cafe "Awal" Bermula` akan **merusak dropdown** kalau disisipkan mentah — dan karena hanya muncul pada data tertentu, bug seperti ini lolos dari uji coba biasa.

**31 interpolasi di 20 file** kini dibungkus `esc()`/`escapeHtml()`. `escapeHtml` diekspor dari `js/core/ui.js` supaya modul yang belum punya helper sendiri tidak perlu menyalin ulang.

```bash
node tools/audit-html-escape.cjs
```

Bukan celah keamanan dari luar (semua input berasal dari akun yang login), tapi tetap bug tampilan yang nyata.

### Menjalankan semua pemeriksaan

```bash
node tools/audit-owner-filter.cjs   # query "milik saya" tanpa filter pemilik
node tools/audit-html-escape.cjs    # data DB masuk HTML tanpa escape
```

## PWA & Push Notification

### Ikon Home Screen

Ikon PNG di-generate dari `images/logo.svg`: `icon-180.png` (iOS), `icon-192.png`, `icon-512.png`, dan `icon-maskable-512.png` (Android).

**iOS tidak mendukung SVG untuk `apple-touch-icon`.** Sebelumnya `<link rel="apple-touch-icon">` menunjuk ke `logo.svg`, sehingga ikon di Home Screen iPhone kosong / jadi screenshot halaman. Latar ikon juga dibuat **putih solid** karena area transparan dirender **hitam** oleh iOS. Ikon di dalam notifikasi (`sw.js`) ikut diganti ke PNG — SVG sering tidak dirender di notifikasi.

Admin Portal punya **`manifest-admin.json`** sendiri supaya bisa di-install terpisah ("Berjaya Admin") tanpa menimpa Staff App.

> Setelah deploy, **hapus dulu PWA lama dari Home Screen** lalu Add to Home Screen ulang — iOS meng-cache ikon dengan agresif.

### Mengaktifkan notifikasi

```bash
supabase functions deploy send-test-push
```

Kartu notifikasi ada di **Staff App → 👤 Profil → Notifikasi di Perangkat Ini**, dan juga di halaman Presensi. Sebelumnya tombol aktivasi **hanya** ada di halaman Presensi — staff yang tidak pernah membukanya tidak punya langganan sama sekali, sehingga push apa pun (termasuk reservasi) tidak akan sampai. Komponennya sekarang dipakai bersama di `js/core/push-card.js`.

Kartunya punya tombol **📨 Kirim Tes** yang mengirim push ke perangkat sendiri lewat Edge Function `send-test-push` — bisa dibuktikan sekarang juga tanpa menunggu jadwal cron atau menunggu ada reservasi masuk. Function itu mengenali pemanggil dari **JWT-nya sendiri** dan hanya mengirim ke langganan milik user itu; tidak ada cara mengirim ke orang lain. Langganan yang sudah mati (404/410) otomatis dibersihkan.

### Rekap reservasi harian (push)

```bash
supabase functions deploy send-reservation-digest
```

Cron sekali sehari, mis. 07:00 WIB (= 00:00 UTC):

```sql
select cron.schedule(
  'reservation-digest',
  '0 0 * * *',                         -- 00:00 UTC = 07:00 WIB
  $$
  select net.http_post(
    url     := 'https://<PROJECT-REF>.supabase.co/functions/v1/send-reservation-digest',
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer <anon key>',   -- WAJIB, kalau tidak: 401 sebelum function jalan
      'x-cron-secret', '<CRON_SECRET>'
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);
```

Header `Authorization` itu bukan opsional — lihat penjelasannya di bagian *Push Notification Reminder* langkah 5. Berlaku untuk **semua** cron yang memanggil Edge Function (`send-attendance-reminders`, `send-reservation-digest`, `send-fleet-reminders`).

Untuk rekap **H-1 malam** (dapur bisa siapkan bahan lebih awal), pasang jadwal kedua dengan `body := '{"offset_days":1}'::jsonb`.

**Uji tanpa mengirim** — `{"dry_run":true}` mengembalikan jumlah penerima + contoh isi pesannya.

Aturan penerimanya sengaja mengikuti apa yang orang itu lihat di dalam app:

- hanya BU yang **mengaktifkan modul Reservasi**;
- isinya dibatasi ke **outlet yang jadi scope** orang itu (scope level BU → semua outlet BU tersebut);
- **`user_module_access` dihormati** — staff yang modul Reservasi-nya dicabut admin tidak ikut diberi tahu;
- **hari kosong tidak dikirim**, karena notifikasi "hari ini tidak ada reservasi" setiap pagi hanya melatih orang mengabaikan notifikasi.

Isi pesan: jumlah reservasi + total tamu + berapa yang **belum dikonfirmasi**, lalu daftar `jam nama (pax)` maksimal 6 baris, sisanya diringkas. Nama outlet hanya disertakan kalau orang itu memang membawahi lebih dari satu outlet. Dedupe lewat `telegram_notifications_sent` (`kind='reservation_digest'`).

### Bug penting: penanda dedupe ditulis sebelum pengiriman

**Gejala:** tombol *Kirim Tes* berhasil, tapi begitu `send-fleet-reminders` / `send-reservation-digest` dijalankan lewat cron atau manual, **tidak ada notifikasi apa pun** dan responsnya `skipped`.

**Penyebab:** kedua function menulis penanda `telegram_notifications_sent` **di awal**, sebelum tahu ada yang benar-benar dikirim. Jadi satu kali jalan yang belum menemukan data (atau gagal) langsung **mengunci sisa hari itu** — semua percobaan berikutnya membaca penanda itu dan berhenti.

**Perbaikan:** penandanya kini ditulis **setelah** ada pengiriman yang berhasil. Kalau tidak ada data, penanda tidak ditulis sama sekali, sehingga cron berikutnya masih bisa mengirim ketika datanya baru diisi siang hari.

`send-attendance-reminders` tidak kena — ia memang sudah menulis penandanya per-staff setelah pengiriman.

### Yang mengirim push

Tiga: **`send-attendance-reminders`** (pengingat clock in, butuh cron), **`notify-reservation`** (reservasi baru → admin outlet), dan **`send-reservation-digest`** (rekap harian). Plus **`send-test-push`** untuk uji manual. Modul lain seperti Pengiriman **belum pernah** punya push — bukan rusak, memang belum dibuat.

**Catatan iOS:** Web Push di iPhone hanya bekerja kalau app sudah **ditambahkan ke Home Screen** lewat Safari dan dibuka dari ikon itu — tidak bekerja di tab Safari biasa.

## Modul Inventaris Aset

Jalankan migration `0045_asset_inventory.sql`, lalu aktifkan modul **Inventaris Aset** untuk BU lewat Master BU & Outlet → tombol **Modul**.

Data per barang: **Nama Barang, Jumlah, Ukuran Barang, Foto, Kondisi** (Normal / Rusak / **Lain-lain** dengan keterangan bebas), plus catatan opsional. Kolom keterangan kondisi hanya muncul saat kondisi *Lain-lain* dipilih, dan otomatis dikosongkan kalau kondisinya diubah — supaya tidak menyisakan keterangan lama yang menyesatkan.

- **Staff App** & **Admin Portal** memakai halaman yang sama (`asset.page.js`); bedanya hanya cakupan outlet — staff melihat outlet dalam scope-nya, admin melihat seluruh outlet BU dan bisa menghapus.
- Filter outlet, kondisi, dan pencarian nama; ada **Export PDF** dan ringkasan jumlah unit + berapa yang rusak.
- Foto disimpan di bucket privat `asset-photos` dengan path `<outlet>/<asset-id>.<ext>`, jadi satu aset selalu punya paling banyak satu foto dan tidak ada file yatim. Foto diunggah **setelah** baris asetnya ada.
- RLS: anggota BU bisa melihat, siapa pun yang punya scope di outlet bisa mencatat & mengubah (pendataan aset biasanya dikerjakan staff), tapi **menghapus dibatasi admin outlet**.

## Modul Reservasi

Jalankan migration `0044_reservation.sql`, lalu aktifkan modul **Reservasi** untuk BU lewat Master BU & Outlet → tombol **Modul**.

```bash
supabase functions deploy submit-reservation --no-verify-jwt
supabase functions deploy notify-reservation --no-verify-jwt
```

Daftarkan URL pemicunya sekali di **SQL Editor** (nilainya tidak ditulis di migration karena repo ini publik):

```sql
insert into integration_settings (key, value) values
  ('notify_reservation_url', 'https://<PROJECT-REF>.supabase.co/functions/v1/notify-reservation')
on conflict (key) do update set value = excluded.value, updated_at = now();
```

### Dua jalur masuk

Di Admin Portal, **Reservasi berdiri sendiri sebagai menu 📅** — sengaja tidak digabung ke grup Inventory supaya mudah dicari.

**Staff App** (menu Reservasi) — staff mencatat reservasi telepon/WA/walk-in. Pilihan jam otomatis menampilkan **sisa kursi** per slot; yang penuh atau sudah lewat batas waktu tidak muncul. Di bawahnya ada **riwayat inline** dengan filter rentang tanggal dan pilihan outlet. Rentang default-nya **hari ini** — beda dari modul lain yang memakai tgl 1 s/d hari ini, karena yang dibutuhkan staff saat membuka halaman ini adalah tamu yang datang hari ini, bukan riwayat sebulan. Ada pintasan **Hari ini / Besok / 7 hari / Bulan ini**, dan periodenya ikut tertulis di atas tabel supaya angkanya tidak salah dibaca. Outlet yang muncul hanya yang jadi scope staff itu, dan **Central Kitchen dikecualikan** karena tidak melayani tamu.

**Website** — halaman **`reservasi.html`** hidup di repo ini dan otomatis ter-hosting GitHub Pages, jadi website tinggal menaruh tombol:

```html
<a href="https://<user>.github.io/<repo>/reservasi.html">Reservasi Meja</a>
```

Atau di-*embed*: `<iframe src="…/reservasi.html" style="width:100%;height:900px;border:0"></iframe>`

Pilihan ini diambil supaya seluruh kode reservasi ada di satu tempat dan **tidak bergantung developer website** untuk tiap revisi. Halamannya memakai tema yang sama (`css/styles.css`).

**Website tidak menulis langsung ke database.** Semua reservasi web lewat Edge Function `submit-reservation` yang memakai `service_role` setelah memvalidasi. Karena itu **tidak ada policy insert untuk role `anon`** — jalur tulis publik ke database ditutup. Membuka RLS untuk `anon` jauh lebih rapuh daripada satu pintu server. Yang terbuka untuk publik hanya tiga RPC `security definer` yang cuma mengembalikan data tidak sensitif: `public_reservation_outlets()`, `public_reservation_areas()`, dan `reservation_availability()`.

Perlindungan di Edge Function: **honeypot** (field tersembunyi; bot yang mengisinya dibalas sukses palsu agar tidak belajar), **rate limit 3 reservasi per nomor per 24 jam**, normalisasi nomor telepon, validasi ulang kapasitas & lead time, dan pembatasan `area_id` hanya milik outlet tersebut.

### Kapasitas & alur

Diatur per outlet di **Admin Portal → Reservasi → Pengaturan & Area** — semuanya data, bukan hardcode: jam buka/tutup, panjang slot, **maksimal tamu per slot**, minimal pesan H- berapa jam, paling jauh berapa hari, catatan halaman publik, dan toggle **buka reservasi lewat website**.

Aturan slot dihitung di database lewat `reservation_availability()`, sehingga Staff App dan halaman publik memakai **satu sumber aturan**. Hanya reservasi berstatus *Menunggu* & *Dikonfirmasi* yang memakan kuota. `create_reservation()` mengunci baris pengaturan outlet (`for update`) sebelum menghitung, jadi dua staff yang menyimpan bersamaan tidak bisa sama-sama lolos kuota.

Alur: **Menunggu → Dikonfirmasi → Selesai / Tidak datang**, plus *Dibatalkan* dan *Ditolak*. Semua reservasi masuk sebagai *Menunggu* dan disetujui di **Admin Portal → Reservasi → Perlu Diproses**. Kalau itu terasa merepotkan untuk staff yang menerima telepon, nyalakan **"Input dari Staff App langsung dikonfirmasi"** di pengaturan outlet — tidak perlu ubah kode.

Begitu **Setujui** diklik, dialog WhatsApp langsung terbuka dengan teks konfirmasi siap kirim ke nomor customer (`wa.me`, tanpa API) — sengaja otomatis supaya customer tidak menunggu tanpa kabar hanya karena admin lupa menekan tombol WA. `shareDialog()` sekarang menerima parameter `phone` untuk membuka chat ke nomor tertentu.

### Notifikasi

Reservasi baru memicu `notify-reservation` yang mengirim **dua** hal sekaligus:

- **Telegram** ke grup sesuai rute event `reservation` (grup Awal Bermula) — lihat bagian Notifikasi Telegram.
- **Web Push** ke **admin outlet terkait** (super admin / admin BU / admin outlet itu), supaya yang berwenang menyetujui tahu tanpa memantau grup. Push hanya dikirim untuk yang berstatus *Menunggu*; yang sudah auto-confirm tidak mengganggu admin. Langganan push yang sudah mati (404/410) otomatis dibersihkan.

**Penting saat migrasi:** Google Form reservasi yang sekarang masih mengirim ke grup Awal Bermula harus **dimatikan** begitu modul ini jalan. Kalau tidak, ada dua jalur masuk yang tidak saling tahu — dan itu justru menyebabkan double-booking, karena reservasi dari Google Form tidak ikut memakan kuota slot.

## Notifikasi Telegram ke grup PIC

Jalankan migration `0041_telegram_notifications.sql`, `0042_telegram_routes.sql`, dan `0043_telegram_triggers.sql`. Langkah setup lengkap ada di **`supabase/functions/notify-telegram/SETUP.md`** — ringkasnya: set secret → deploy → atur tujuan grup & uji → pasang webhook & cron.

**Token bot disimpan sebagai secret Edge Function, tidak pernah masuk folder `js/`** — repo ini publik di GitHub Pages, jadi apa pun di frontend bisa dibaca siapa saja. **ID grup sebaliknya disimpan di database** (`telegram_routes`) supaya bisa diubah/ditambah dari Admin Portal tanpa redeploy; ini aman karena chat ID hanyalah pengenal — tanpa token bot ia tidak bisa dipakai mengirim apa pun. Aksesnya tetap dikunci super admin lewat RLS.

**Rute per event, bukan per BU.** Kondisi nyatanya ada dua grup dengan pembagian menurut jenis event:

| Event | Grup | Pemicu |
| --- | --- | --- |
| 📝 Pengajuan cuti baru | Berjaya | Database Webhook · `INSERT` pada `leave_requests` |
| ✅ Cuti disetujui / ditolak | Berjaya | Database Webhook · `UPDATE` pada `leave_requests`, **hanya saat status berubah** |
| 🚗 Dokumen kendaraan jatuh tempo | Berjaya | Cron harian · `send-fleet-reminders` |
| 📦 Order stok baru ke CK | Awal Bermula | Database Webhook · `INSERT` pada `stock_orders` |
| 📅 Reservasi baru | Awal Bermula | Trigger DB · `INSERT` pada `reservations` → `notify-reservation` |

Resolusi tujuan: **rute khusus BU → rute global (`business_unit_id` NULL) → secret `TELEGRAM_CHAT_ID`** sebagai cadangan terakhir. Kolom `business_unit_id` nullable memakai pola pewarisan yang sama dengan kebijakan hari libur, jadi kalau nanti satu BU perlu grup berbeda untuk event yang sama, cukup tambah baris *Khusus BU* — tanpa mengubah kode.

Reminder armada mengelompokkan kendaraan **per grup tujuan**, sehingga saat rute per-BU dipakai, tiap grup hanya menerima kendaraan miliknya.

**Pemicunya dipasang lewat SQL, bukan dashboard.** Database Webhook Supabase sebenarnya hanya pembungkus trigger + `pg_net`, dan menunya sempat berpindah dari *Database* ke *Integrations → Webhooks*. Migration `0043` memasang trigger `trg_notify_leave_requests` & `trg_notify_stock_orders` langsung — masuk kontrol versi, ikut saat project di-restore, dan tidak bergantung navigasi dashboard. URL & `NOTIFY_SECRET` dibaca dari tabel `integration_settings` yang diisi sekali lewat SQL Editor, **tidak ditulis di file migration** karena repo ini publik.

Dua sifat yang disengaja: `pg_net` **asinkron** sehingga lambatnya Telegram tidak memperlambat app, dan kegagalan kirim **ditelan** (`raise warning`) supaya pengajuan cuti tetap tersimpan — notifikasi tidak boleh menggagalkan transaksi bisnis. Riwayat panggilan bisa dicek di `net._http_response`.

Katalog event ada di `js/modules/notifications/telegram.service.js` (`TELEGRAM_EVENTS`). Menambah event baru = satu entri di situ + penanganan `event_key`-nya di Edge Function; UI kelola rute otomatis ikut. Slot `reservation` disiapkan untuk modul reservasi Awal Bermula.

Dipilih **Database Webhook**, bukan panggilan dari app, supaya notifikasi tetap terkirim walau HP staff mati atau sinyal putus tepat setelah data tersimpan — dan tetap jalan untuk data yang masuk dari luar Staff App.

- **Admin Portal → 📣 Notifikasi Telegram** (super admin): tombol **Kirim Pesan Tes** + daftar event + panduan membaca error. Ini cara tercepat memastikan token/ID grup/keanggotaan bot benar sebelum menunggu event sungguhan.
- Pesan error Telegram yang sebenarnya (mis. `chat not found`) dibaca dari badan respons non-2xx (`error.context.json()`), bukan sekadar "non-2xx status code".
- Telegram membalas **HTTP 200 dengan `{ok:false}`** kalau chat ID salah atau bot dikeluarkan dari grup — jadi status HTTP saja tidak cukup, `body.ok` ikut diperiksa.
- Reminder armada memakai **`reminder_lead_days` per BU** (Admin Portal → Armada → Pengaturan), tidak di-hardcode. Dedupe lewat `telegram_notifications_sent` supaya cron yang jalan dua kali tidak mengirim pesan dobel. Mendukung `{"dry_run":true}` untuk pratinjau tanpa mengirim.

## Izin akses Admin Portal per user

Jalankan migration `0033_admin_tab_access.sql`.

Menu & sub-tab Admin Portal kini bisa dibatasi **per user, per BU** — contoh: ada user yang hanya boleh membuka **Data Staff**, atau **Data Staff + Pengajuan Cuti** saja.

- **Cara atur**: Admin Portal → **User → Master User** → tombol **Izin Admin** di baris staff → centang menu/tab yang boleh dibuka. Daftarnya dikelompokkan (BU & Outlet, User, Inventory, Modul lain).
- **Hanya Super Admin** yang bisa membuka pengaturan ini (dijaga di UI **dan** RLS).
- **Tab "Master User" khusus Super Admin** — pengatur role & scope tidak bisa diberikan ke role lain, bahkan lewat pengaturan izin. Karena itu tab ini sengaja tidak muncul di daftar yang bisa dicentang.
- **Default aman**: user yang belum pernah diatur boleh membuka semua menu (sesuai role-nya). Mencentang semua = kembali ke default, sehingga menu baru nanti otomatis ikut.
- **Dashboard selalu tersedia** supaya portal tidak pernah kosong. Super Admin tidak pernah dibatasi.
- Ini pembatasan **tampilan menu**; keamanan data tetap dijaga RLS di database.

## Akses modul per user

Jalankan migration `0029_user_module_access.sql`.

Selain toggle modul **per BU** (BU & Outlet → Modul), admin kini bisa membatasi modul **per staff**: Admin Portal → **User → Master User** → tombol **Akses Modul** di baris staff → centang modul yang boleh dia akses di Staff App.

- **Default aman**: staff yang belum pernah diatur otomatis boleh **semua modul aktif BU**. Kalau semua modul dicentang, sistem menyimpannya sebagai "default" — jadi modul baru yang diaktifkan BU nanti otomatis ikut terlihat.
- Berlaku per **BU aktif** (ikut switcher BU di Admin Portal), jadi staff multi-BU bisa punya akses berbeda di tiap BU.
- Dijaga RLS: staff hanya bisa membaca aksesnya sendiri; hanya admin BU yang boleh mengubah.
- Catatan: ini mengatur **modul yang tampil di Staff App**. Pembatasan lain tetap berlaku seperti sebelumnya — akses Admin Portal ditentukan **role**, dan Produksi/Menu/Penjualan ditentukan **peran outlet** (CK vs outlet penjualan).

## Standar filter periode (semua modul)

Semua filter periode di Admin Portal kini **default: tanggal 1 bulan berjalan s/d hari ini** (WIB), lewat helper bersama `js/core/dates.js` (`monthRangeWIB`, `isoFrom`, `isoTo`).

Berlaku di: **Presensi**, **Rekap NBM**, **Inventory → Riwayat**, **Produksi**, **Pengiriman**, **Penjualan**, **Kas → Mutasi**, dan **Ceklis → Rekap** (yang tadinya filter satu tanggal, kini rentang Dari–Sampai).

## Bug: tabel Jadwal Shift di Staff App hanya menampilkan diri sendiri (migration `0051_list_outlet_staff.sql`)

**Penyebab bukan di logika filternya, tapi di RLS.** `membership_scopes_select_own` hanya membuka baris **milik sendiri**, dan `membership_scopes_select_admin` hanya berlaku untuk admin BU. Jadi `listBuStaff()` yang dipanggil dari Staff App memang cuma mengembalikan satu baris: si pemanggil. Filter di halamannya lalu **terlihat seolah sengaja membatasi**, padahal datanya memang tidak pernah sampai.

Ini kelas kegagalan yang sama seperti bug lain di dokumen ini: query-nya sukses, tidak ada error, hasilnya cuma "kebetulan" berisi satu orang — dan terlihat wajar bagi siapa pun yang membaca kodenya.

**Perbaikan:** RPC security-definer `list_outlet_staff(p_outlet_id)` yang mengembalikan **nama + status aktif saja** — tanpa email, telepon, atau role. Jadwal shift memang dokumen bersama (Admin Portal sudah menampilkannya); yang tidak boleh bocor adalah data pribadi lain, dan itu tetap tertutup. Pemanggil wajib anggota BU pemilik outlet, supaya uuid outlet organisasi lain tidak bisa ditebak untuk memanen daftar nama.

**Semua staff outlet ditampilkan, bukan hanya yang sudah dijadwalkan** — justru baris kosonglah yang berguna: dari situ terlihat siapa yang belum dapat jadwal minggu ini. Staff ber-scope level BU (mis. admin BU, yang otomatis mencakup semua outlet) hanya ikut tampil kalau memang punya jadwal di sana; kalau tidak, tabel outlet kecil akan penuh nama orang yang tidak pernah masuk ke situ. Kolom `tingkat` dari RPC itu yang membedakannya.

### ⚠️ RLS `membership_scopes` buta terhadap `outlet_admin` (migration `0053_bu_staff_for_admin.sql`)

`membership_scopes_select_admin` memakai `is_bu_admin()`, yang hanya mencakup **super_admin** dan **bu_admin**. Seorang **outlet_admin** jatuh ke `membership_scopes_select_own` dan hanya membaca baris scope-nya sendiri.

Jadi "hanya untuk layar admin" **bukan jaminan** — admin bukan satu kelompok yang seragam. Setiap select langsung ke `membership_scopes` yang bermaksud "daftar staff" akan mengembalikan **satu nama** untuk outlet_admin: bukan daftar kosong yang mencurigakan, melainkan daftar berisi satu orang yang terlihat masuk akal.

Dampak nyatanya berbeda-beda tergantung cara datanya dipakai — dan ini yang membuatnya sulit dilihat:

| Tempat | Gejala untuk outlet_admin |
|---|---|
| Jadwal Shift (Staff App & Admin Portal) | tabel hanya berisi satu baris |
| **Rekap Presensi & Disiplin** | laporan **iterasi `staff`** → hanya satu baris, terlihat seperti laporan sah |
| Payroll NBM & Pengganti PH | baris tetap lengkap (dari `attendance_records`), tapi namanya jadi "(staff tidak dikenal)" |
| Jatah Cuti | hanya satu staff yang bisa diatur jatahnya |

**Perbaikan.** Dua RPC security-definer yang menentukan cakupannya sendiri sesuai peran pemanggil, bukan menumpang RLS tabel yang aturannya dibuat untuk tujuan berbeda:

- `list_outlet_staff(p_outlet_id)` — staff satu outlet, untuk Jadwal Shift (kedua sisi).
- `list_bu_staff_for_admin(p_business_unit_id)` — super/bu_admin dapat seluruh BU, **outlet_admin dapat outlet yang diadminkan saja**. `listBuStaff()` kini hanya membungkus RPC ini, jadi Jatah Cuti dan seluruh Laporan ikut benar tanpa mengubah pemanggilnya.

Tabel lain **tidak** kena masalah ini: `attendance_records`, `leave_requests`, dan `shift_schedules` semuanya sudah memakai `is_admin_of_outlet()`, yang benar mencakup outlet_admin. `membership_scopes` satu-satunya yang menyimpang.

Sisa select langsung ke `membership_scopes` di `js/` semuanya membaca scope **milik sendiri** (`auth.js`, `base-scope.js`, `dispatch.service.js`, `inventory.service.js`) atau berada di Master User yang khusus super admin — aman.

**Aturan turunannya:** kalau butuh "daftar orang" untuk layar admin, pakai RPC security-definer. Jangan mengandalkan RLS `membership_scopes`.

## Modul yang menempel pada ORANG, bukan pada BU aktif (`js/core/base-scope.js`)

Satu orang bisa punya scope di banyak BU/outlet, dan shell aplikasi punya pemilih BU di pojok atas. Untuk sebagian modul, BU yang **sedang dipilih** memang yang benar (mis. melihat stok outlet mana). Tapi untuk modul yang menempel pada orangnya, yang benar selalu **tempat kerja utama** — scope bertanda ★ di Master User.

Sekarang ada tiga: **Presensi**, **Pengajuan Cuti**, **Jadwal Shift**.

**Kenapa ini penting.** Kalau tidak dibedakan, akibatnya halus dan sulit dilacak:

- Staff yang sedang melihat BU lain lalu mengajukan cuti akan mengirimnya ke **admin BU yang salah** — dan atasannya sendiri tidak pernah melihat pengajuan itu, tanpa ada pesan error apa pun. Yang terjadi berikutnya: staff merasa sudah mengajukan, atasan merasa tidak pernah menerima.
- Jadwal shift terlihat **lenyap** hanya karena BU di menu atas sedang berpindah.

`getMyBaseScope(fallback)` adalah sumber tunggal jawaban itu. `getMyNbmBase()` di `attendance.service.js` kini hanya alias — namanya dipertahankan supaya pemanggil lama tidak perlu diubah serentak, tapi logikanya satu.

**Kalau ★ belum ditetapkan**, fungsi ini mengembalikan konteks aktif apa adanya — **tidak menebak** scope pertama yang kebetulan terbaca, karena tebakan membuat perilaku aplikasi berubah-ubah tanpa sebab yang bisa dijelaskan. Halaman Cuti menampilkan **peringatan** dalam kondisi itu, supaya admin tahu harus menandai ★ di Master User.

Halaman Cuti juga menyebut tujuan pengajuannya secara eksplisit ("Pengajuanmu masuk ke *outlet X*"), supaya staff tidak perlu menebak ke mana permintaannya pergi. Jadwal Shift tetap punya pemilih outlet — outlet basis hanya jadi pilihan **awal**, bukan satu-satunya.

## Aplikasi "keluar sendiri" ke Beranda setelah memotret

**Gejala:** selesai mengisi form (mis. Inventaris Aset), aplikasi melompat ke Beranda / Dashboard.

**Penyebab:** membuka kamera dari `<input type="file">` menyerahkan layar ke aplikasi kamera bawaan. Kalau RAM sedang sempit, Android/iOS **membuang halaman web dari memori**. Saat kamera ditutup, halamannya dimuat **ulang** — dan karena aplikasi ini tidak menyimpan posisi navigasi, semuanya kembali ke titik awal. Bukan bug penyimpanan data: datanya tersimpan, yang hilang cuma posisi layarnya.

**Perbaikan:** modul/menu terakhir disimpan di `sessionStorage`, dan dipulihkan saat aplikasi dimuat. Berlaku untuk **seluruh modul sekaligus** di Staff App maupun Admin Portal — bukan hanya Inventaris Aset — karena penyebabnya di lapisan navigasi, bukan di modulnya.

`sessionStorage`, **bukan** `localStorage`: ingatan ini hanya relevan untuk sesi yang sedang berjalan. Kalau permanen, staff yang besok membuka aplikasi akan langsung mendarat di modul kemarin dan tidak pernah melihat Beranda. Menekan 🏠 Beranda menghapus ingatannya, supaya refresh setelah itu tetap di Beranda seperti yang diharapkan.

Di Admin Portal, menu tersimpan diabaikan kalau tidak ada di sidebar (mis. izinnya dicabut sejak sesi lalu) — supaya tidak mendarat di halaman "tidak punya izin".

## Jebakan: `delete()` yang ditolak RLS TIDAK menghasilkan error

PostgREST tidak menganggap "tidak ada baris yang boleh dihapus" sebagai kesalahan — ia membalas **sukses dengan 0 baris**. Jadi pola ini berbohong:

```js
const { error } = await supabase.from('assets').delete().eq('id', id);
if (error) throw error;                  // tidak pernah kena
toast('Aset dihapus.', 'success');       // padahal tidak terhapus apa pun
```

Yang benar — periksa berapa baris yang benar-benar terhapus:

```js
const { data, error } = await supabase.from('assets').delete().eq('id', id).select('id');
if (error) throw error;
if (!data?.length) throw new Error('Tidak bisa dihapus — hanya admin outlet yang boleh menghapus aset.');
```

Kebohongan yang meyakinkan jauh lebih buruk daripada penolakan yang jujur: user melihat "berhasil", lalu bingung karena datanya masih ada, dan menyalahkan aplikasinya secara umum alih-alih tahu bahwa ia memang tidak punya izin.

Sudah diterapkan di `deleteAsset()` (tombol Hapus kini tampil untuk semua, tapi RLS tetap membatasi ke admin outlet — dan penolakannya sekarang terlihat). **Masih ada ±24 pemanggilan `delete()` lain tanpa pemeriksaan ini**, semuanya di layar Admin Portal sehingga jarang kena; cari dengan:

```
grep -rn "\.delete()" js/modules/*/*.service.js | grep -v "\.select("
```

⚠️ Sebagian di antaranya **memang** boleh menghapus 0 baris (`recipe_items`, `nbm_adjustments`, `leave_entitlements` — pola hapus-lalu-isi-ulang). Jangan diperbaiki secara borongan.

Aturan turunannya: **baca path file SEBELUM menghapus barisnya.** Setelah barisnya hilang, tidak ada lagi cara menemukan file di Storage dan ia jadi sampah permanen.

## Kebijakan storage: kompresi foto & retensi selfie

Free tier Supabase = **1 GB**. Foto mentah kamera HP 2–4 MB, jadi ~300 foto sudah menghabiskan seluruh kuota.

### Kompresi di sisi klien (`js/core/image-compress.js`)

Semua foto diperkecil ke **1280 px** (avatar 512 px) dan diubah ke **WebP**, dengan **cadangan JPEG**. Hasilnya ~200 KB — **13–15× lebih kecil**.

Dikompres di **klien**, bukan server: tidak ada biaya komputasi server, yang melintasi jaringan sudah kecil (staff di sinyal lemah tidak perlu mengunggah 3 MB), dan tidak ada jendela waktu di mana file mentah sempat tersimpan.

Tiga jebakan yang ditangani, semuanya gagal **tanpa error**:

- **Dukungan WebP tidak boleh ditebak dari user-agent.** Safari lama bisa *menampilkan* WebP tapi tidak bisa *membuatnya* — dan `toDataURL('image/webp')` di sana diam-diam mengembalikan **PNG**, bukan error. Jadi hasilnya diperiksa, bukan dipercaya.
- **Orientasi EXIF.** Canvas mengabaikan EXIF, jadi foto potret dari HP tersimpan **miring** setelah digambar ulang. Dipakai `createImageBitmap(file, { imageOrientation: 'from-image' })`. Masalah ini hanya muncul *setelah* kompresi diaktifkan dan gampang disalahartikan sebagai bug kamera.
- **Jangan memperbesar, jangan membengkak.** Skala dibatasi maksimal 1, dan kalau hasilnya justru lebih besar dari aslinya, yang diunggah tetap yang asli.

`compressImage()` **tidak pernah melempar error** — kalau gagal, file aslinya yang diunggah. Kompresi adalah optimasi; menggagalkan pekerjaan staff yang sedang berdiri di depan outlet demi optimasi jelas salah prioritas. File non-gambar (PDF surat dokter) lewat tanpa disentuh.

**Logo BU sengaja TIDAK dikompres** — logo sering PNG transparan, dan WebP/JPEG di sini digambar di atas latar putih. Jumlahnya sedikit dan ukurannya kecil, jadi tidak sepadan.

**Sisa file berekstensi lain dihapus.** `upsert` hanya menimpa path yang *persis* sama; begitu ekstensinya berubah (`.jpg` → `.webp`), file lama jadi yatim dan tetap memakan kuota — ironis kalau muncul dari perubahan yang tujuannya menghemat. Aset dan foto profil membersihkannya sendiri setelah unggah berhasil.

```
node tools/test-image-compress.mjs
```

### Daily Activities: item & sesi bisa khusus outlet (migration `0054_checklist_outlet_scope.sql`)

**Gejala:** admin outlet tidak bisa mengisi Item/Sesi Aktivitas.

**Dua sebab yang bertumpuk**, dan yang kedua membuat yang pertama sulit dikenali:

1. `checklist_items_modify` & `checklist_sessions_modify` memakai `is_bu_admin()` — tidak mencakup `outlet_admin`. Pola yang sama dengan `0053`.
2. `updateItem`/`deleteItem`/`updateSession`/`deleteSession` memakai `.update()`/`.delete()` **tanpa `.select()`**, jadi penolakan RLS tidak menghasilkan error. Admin outlet menekan Hapus, melihat "Item dihapus", lalu itemnya masih ada. Hanya *Tambah* yang gagal dengan pesan jelas, karena INSERT memang melempar error — itulah kenapa perilakunya terasa tidak konsisten.

**Kenapa tidak sekadar ganti ke `is_admin_of_outlet()`:** item & sesi bersifat BU-wide, satu daftar dipakai seluruh outlet. Admin outlet Serpong akan bisa menghapus item yang dipakai Gading, dan admin Gading tidak akan pernah tahu kenapa ceklisnya berubah.

**Perbaikannya** — cakupan opsional:

```
outlet_id NULL   = milik BU, berlaku semua outlet   -> dikelola Admin BU
outlet_id terisi = khusus outlet itu                -> dikelola admin outletnya
```

**DIGABUNG, bukan menimpa** — ceklis sebuah outlet = standar BU + tambahan khusus outlet itu. Kalau menimpa, outlet yang menambah satu item akan kehilangan seluruh standar BU-nya. (Beda dengan video tutorial, yang memang menimpa: di sana perbedaan alur berarti video BU-nya justru menyesatkan.)

Detail yang mudah terlewat:

- Policy memakai `using` **dan** `with check` yang sama-sama ketat, supaya admin outlet tidak bisa **memindahkan** item BU jadi miliknya (update `outlet_id` dari NULL ke outletnya). `using` menjaga baris asal, `with check` menjaga baris hasil.
- Trigger `checklist_outlet_cocok_bu()` memastikan `outlet_id` benar-benar milik BU yang sama — tanpa itu, panggilan API langsung bisa menempelkan item ke outlet BU lain, dan itu tidak akan terlihat di UI mana pun.
- **Cakupan hanya bisa dipilih saat MEMBUAT**, tidak saat mengedit. Memindahkan item antar cakupan diam-diam mengubah ceklis outlet lain.
- Staff App memuat sesi & item **per outlet**, bukan sekali di awal — kalau tidak, berpindah outlet menampilkan ceklis outlet sebelumnya tanpa tanda apa pun.

### Daily Activities: foto per ITEM (migration `0052_checklist_photo_per_item.sql`)

Foto bukti kini **per item aktivitas**, bukan satu foto untuk seluruh sesi — satu foto tidak bisa membuktikan sepuluh pekerjaan berbeda; foto sesi yang lama praktis hanya membuktikan "seseorang hadir". **Wajib** untuk setiap item yang dicentang.

Path: `{outlet_id}/{run_id}/{item_id}.{ext}`. Preset `aktivitas` (**900 px**, lebih kecil dari modul lain) karena jumlahnya ~10× lipat, dan pertanyaan yang dijawab foto ini cuma satu: bersih atau tidak.

Policy storage-nya sekalian diperbaiki — pola lamanya sama persis dengan bug foto aset di `0050` (izin bergantung pada kolom yang baru diisi setelah unggah). Sekarang berbasis prefix path.

Keputusan UI yang penting:

- **Bagian foto disembunyikan sampai itemnya dicentang.** Menampilkan 10–15 tombol kamera sekaligus membuat form terasa mustahil dikerjakan.
- **Ada indikator progres** saat mengunggah ("Mengunggah foto 3 dari 8"). Mengunggah 10 foto butuh waktu, dan layar diam tanpa kabar membuat staff menekan tombolnya berkali-kali atau menutup aplikasi.
- **Validasi menyebut berapa item yang kurang dan menggulir ke item pertamanya.** Daftar 15 item terlalu panjang untuk dicari sendiri oleh orang yang sedang berdiri sambil memegang alat pel.
- **Kalau ada unggahan yang gagal, `checklist_runs` yang terlanjur dibuat DIHAPUS.** Tanpa itu, `unique (outlet_id, session_id, run_date)` akan menolak percobaan ulang hari itu — staff terjebak: gagal kirim, dan tidak bisa mencoba lagi sampai besok.

`checklist_runs.photo_path` **tidak dihapus** dari skema — tidak dipakai lagi untuk pengisian baru, tapi data lama tetap harus bisa dibuka di rekap.

### Retensi 90 hari (`purge-old-selfies`) — selfie presensi **dan** foto Daily Activities

Selfie presensi adalah **satu-satunya foto yang tumbuh setiap hari selamanya**: 2 foto × jumlah staff × 365 hari. Aset bertambah sesekali; presensi tidak pernah berhenti. Tanpa pembersihan, kuota pasti habis — pertanyaannya hanya kapan.

**Foto dihapus, baris presensinya TIDAK.** Jam masuk/pulang adalah dasar perhitungan gaji dan disimpan permanen. Yang nilainya habis seiring waktu hanya bukti visualnya.

**Kenapa tidak dihapus sama sekali sejak awal:** face recognition memverifikasi *kemiripan dengan descriptor tersimpan*, dan descriptor **tidak bisa dibalik menjadi gambar**. Kalau ada sengketa ("saya tidak absen jam segitu") atau kecurigaan seseorang memotret foto orang lain, foto itu satu-satunya bukti yang tersisa. Retensi 90 hari menahannya selama sengketa masih mungkin terjadi, lalu melepaskannya.

Urutannya penting: **file dihapus dulu, kolom path dikosongkan belakangan**. Kalau dibalik, file yang gagal dihapus kehilangan satu-satunya penunjuknya dan jadi sampah permanen yang tidak bisa ditemukan lagi.

```bash
supabase functions deploy purge-old-selfies
```

Uji tanpa menghapus apa pun: `{"dry_run": true}` mengembalikan jumlah + contoh path. Masa simpan bisa ditimpa dengan `{"days": 180}`.

Cron harian (jangan lupa header `Authorization` — lihat bagian *Push Notification Reminder* langkah 5):

```sql
select cron.schedule(
  'purge-old-selfies',
  '30 18 * * *',                       -- 18:30 UTC = 01:30 WIB, saat sepi
  $$
  select net.http_post(
    url     := 'https://<PROJECT-REF>.supabase.co/functions/v1/purge-old-selfies',
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer <anon key>',
      'x-cron-secret', '<CRON_SECRET>'
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);
```

Sekali jalan membersihkan maksimal 500 baris presensi + 200 run aktivitas; sisanya menyusul di jalan berikutnya. Sengaja dibatasi supaya pembersihan pertama (yang bisa jadi ribuan file) tidak kadaluwarsa di tengah jalan.

⚠️ Pembersihan foto Daily Activities **wajib berjalan tanpa syarat**, bukan setelah `return` awal bagian selfie. Versi pertama function ini menaruhnya sesudah dua `return` (tidak ada selfie lama / mode dry run), sehingga begitu selfie sudah bersih, foto aktivitas **tidak pernah tersentuh** — dan responsnya tetap `ok: true`, jadi tidak ada yang curiga. Kalau nanti ada bucket ketiga yang ikut dibersihkan, jaga polanya tetap begini.

## Bug: policy Storage yang bergantung pada kolom yang baru diisi kemudian (migration `0050_asset_photo_rls_fix.sql`)

**Gejala:** menambah foto di Inventaris Aset selalu gagal.

**Penyebab.** Policy SELECT di `0045` berbunyi *"objek ini boleh dibaca kalau ada baris `assets` yang `photo_path`-nya sama dengan namanya"*. Tapi urutan penyimpanannya: simpan baris aset → unggah foto → **baru** isi `photo_path`. Pada detik file diunggah, `photo_path` masih NULL, tidak ada baris yang cocok, dan objek yang baru saja ditulis tidak bisa dibaca oleh pengunggahnya sendiri — Storage menggagalkan operasinya. Ketergantungan melingkar.

**Yang BUKAN perbaikan:** membalik urutan (isi `photo_path` dulu). Kalau unggahannya gagal, database menyimpan path ke file yang tidak pernah ada, dan tabelnya terlihat wajar sampai ada yang menekan "Lihat".

**Perbaikannya:** izin ditentukan oleh **prefix path**, bukan kolom yang ditulis kemudian — sama seperti seluruh bucket lain di repo ini (`attendance-selfies`, `bu-logos`). Path foto aset `{outlet_id}/{asset_id}.{ext}`, jadi folder pertamanya persis outlet pemiliknya dan izinnya bisa dinilai sebelum baris apa pun diperbarui.

Helper `asset_photo_outlet(text)` menjaga bentuk path sebelum di-cast ke uuid: tanpa itu, satu objek dengan nama folder non-UUID membuat cast **gagal total** dan errornya menjatuhkan seluruh query, bukan sekadar menolak satu baris.

**Aturan umum:** policy Storage tidak boleh bergantung pada kolom aplikasi yang diisi *setelah* unggahan. Pakai prefix path.

## Foto di tabel & PDF (Inventaris Aset)

Kolom **Foto** kini menampilkan thumbnail (klik = ukuran penuh), dan foto ikut tercetak di **export PDF**.

Signed URL diambil **sekali untuk seluruh halaman** lewat `getAssetPhotoUrls()` (`createSignedUrls`, jamak). Satu permintaan per baris akan menembakkan puluhan koneksi berbarengan dan sebagian tertunda lama — tabelnya lalu tampak "sebagian fotonya rusak" padahal hanya kena antrean.

Untuk PDF, `exportTablePDF` menerima sel berbentuk `{ image: dataUrl, w, h }`. **Harus data URL, bukan URL http**: jsPDF memuat gambar secara sinkron, jadi URL jaringan menghasilkan halaman kosong **tanpa error apa pun**. `imageToDataUrl()` mengurusnya sekaligus memperkecil ke 160 px / JPEG 0.7 — foto kamera HP berukuran 2–4 MB, dan 50 foto mentah menghasilkan PDF ratusan MB yang menggantungkan browser alih-alih memberi error. Konversinya dijalankan **berurutan**, bukan `Promise.all`, dengan alasan yang sama.

## Master User — email & filter (migration `0049_user_email.sql`)

Tabel Master User menampilkan **email** dan punya filter **nama/email/telp**, **BU**, dan **outlet**.

**Email disalin ke `user_profiles`, tidak dibaca langsung dari `auth.users`.** Skema `auth` sengaja tidak bisa dibaca klien lewat PostgREST — tabel itu juga memuat hash password dan token.

Kalau kolom Email kosong untuk **semua** orang, migration-nya belum dijalankan.

### Bug lanjutan: email user BARU kosong, user lama terisi (migration `0057`)

Trigger di `0049` dipasang pada `auth.users` dan melakukan `update user_profiles ... where id = new.id`. Tapi `create-staff-user` membuat akun auth **dulu**, baru barisnya di `user_profiles`. Pada detik trigger berjalan, baris profilnya **belum ada** — UPDATE mengenai **nol baris**, dan UPDATE yang tidak mengenai apa pun **bukan error**.

User lama punya email bukan karena trigger itu bekerja, melainkan karena diisi backfill saat `0049` dijalankan. Jadi trigger tersebut **tidak pernah sekali pun berhasil** untuk user baru — dan tidak ada satu tanda pun yang menunjukkannya.

**Perbaikan:** trigger kedua, `BEFORE INSERT` pada **`user_profiles`**, yang mengambil email langsung dari `auth.users`. Urutan langkah di aplikasi jadi tidak lagi berpengaruh, dan jalur pembuatan lain (dashboard Supabase, SQL manual) ikut tercakup tanpa perlu diingat.

Keduanya dipertahankan dan pembagiannya jelas: **`user_profiles` BEFORE INSERT** mengisi saat lahir, **`auth.users` AFTER UPDATE** menjaga tetap sinkron saat emailnya diganti.

`auth.users` selalu jadi sumber kebenaran — nilai yang dikirim pemanggil sengaja diabaikan. Kalau dipercaya, email di sini bisa berbeda dari email yang dipakai login, dan perbedaan itu tidak akan ketahuan sampai ada yang mencoba menghubungi orangnya.

**Pelajaran umum:** trigger yang meng-UPDATE tabel lain diam-diam gagal kalau barisnya belum ada. Kalau urutannya tidak bisa dijamin, isi dari sisi tabel yang menerima — bukan dari sisi yang mengirim.

**Filternya bekerja di sisi klien**, bukan query ulang: daftarnya memang sudah dimuat seluruhnya (RLS yang membatasi cakupan), jumlahnya puluhan bukan ribuan, dan menyaring lokal membuat hasil muncul seketika saat mengetik. Pilihan outlet dibangun dari scope yang benar-benar ada di data — outlet yang tidak dipakai siapa pun hanya akan jadi pilihan yang selalu menghasilkan tabel kosong.

Filter **disimpan di `container.dataset`** supaya tidak hilang saat halaman digambar ulang setelah aksi (nonaktifkan user, ubah scope, reset password). Tanpa itu admin harus mengetik ulang filternya untuk setiap orang yang disentuh.

⚠️ `wireRowActions()` dipanggil **di dalam** fungsi penggambar baris, dan **tidak boleh** dipanggil lagi dari `renderMasterUserPage` — kalau dobel, setiap klik dieksekusi dua kali (dialog muncul dua kali, aksi jalan dua kali).

## Mode Reservasi HOTEL (migration `0055_reservation_hotel_mode.sql`)

Modul Reservasi punya dua mode, diatur **per outlet** di menu **BU & Outlet → Edit Outlet → Mode Reservasi**:

| | Cafe | Hotel |
|---|---|---|
| Yang dipesan | meja, satu jam | kamar, rentang tanggal |
| Kuota | jumlah **pax** per slot | jumlah **unit** per tipe kamar |
| Persetujuan | ada (Menunggu → Dikonfirmasi) | **tidak ada** — admin isi langsung, status `confirmed` |
| Jalur website | ada (`reservasi.html`) | **tidak ada** |
| Staff App | bisa input | **hanya informasi + pengingat** |
| Status | Menunggu/Dikonfirmasi/Selesai/No-show | + **Check-in** & **Check-out** |

Mode di **outlet**, bukan BU: satu BU boleh punya hotel dan cafe sebagai dua outlet. Untuk BU yang seluruhnya hotel, semua outletnya diset `hotel` dan seluruh halaman Reservasi otomatis berganti.

### Anti double-booking dijaga DATABASE

`EXCLUDE USING gist` **tidak dipakai** — constraint itu melarang tabrakan sama sekali, sedangkan yang dibutuhkan "maksimal N yang bertabrakan" (Deluxe = 2 unit). Jadi dipakai trigger `cek_kuota_kamar()` dengan **`pg_advisory_xact_lock` per tipe kamar**: dua admin yang menekan Simpan di detik yang sama tidak bisa sama-sama lolos pemeriksaan lalu sama-sama menulis.

Aturannya sengaja di database, bukan di aplikasi: **double-booking baru ketahuan saat tamu sudah berdiri di depan meja resepsionis dengan koper.** Dengan trigger, aturannya tetap berlaku walau nanti ada bug di kode, atau ada yang menulis lewat SQL Editor.

**Rentang `[check_in, check_out)`** — tanggal check-out tidak dihitung bertabrakan. Tamu A keluar tanggal 5 dan tamu B masuk tanggal 5 memakai kamar yang sama itu normal. Constraint `reservations_menginap_minimal_semalam` mencegah `check_in = check_out`; tanpa itu rentangnya kosong, tidak pernah bertabrakan dengan apa pun, dan kuota bisa ditembus tanpa batas.

`room_availability()` menampilkan sisa unit **sebelum** admin menekan Simpan — supaya penolakan trigger jadi jaring pengaman, bukan cara utama memberi tahu bahwa kamarnya penuh. Kedua tempat itu harus dijaga tetap sama; kalau berbeda, yang menang selalu database dan gejalanya "kelihatan tersedia tapi ditolak".

### Ceklis check-in oleh STAFF (migration `0056_staff_check_in.sql`)

Di Staff App, tiap tamu di daftar "Datang hari ini" punya **kotak centang**. Staff biasa (bukan admin) mencentangnya untuk menandai tamu sudah datang, mengisi nomor kamar sekalian.

**Kenapa lewat RPC, bukan melonggarkan policy UPDATE.** RLS bekerja **per baris, bukan per kolom**. Sekali staff diizinkan meng-update baris booking, dia juga bisa mengubah tanggal menginap, tipe kamar, nama tamu, bahkan membatalkan booking — dan tidak ada cara menahannya di policy tanpa trigger pembanding OLD/NEW yang rumit dan mudah salah. `staff_check_in_booking()` hanya bisa melakukan satu hal karena memang tidak ada kolom lain yang ditulis di dalamnya. Izinnya jadi bisa dibaca sekali lihat.

**Check-out sengaja tidak diberikan ke staff.** Check-out melepas kamar sehingga bisa dipesan orang lain; kalau salah tekan, kamar tamu yang masih menginap bisa terjual.

Detail perilaku yang disengaja:

- **Menekan dua kali bukan error.** Kalau tamunya sudah `checked_in`, RPC mengembalikan keadaan apa adanya. Dua staff yang mencentang bersamaan tidak sedang melakukan kesalahan, dan pesan merah untuk hal yang sudah beres cuma membuat orang ragu.
- **Centang dibatalkan dulu sampai server menerima.** Kalau dibiarkan tercentang lalu gagal, staff terlanjur mengira tamunya sudah tercatat.
- **Tidak bisa di-uncheck.** Membatalkan check-in berarti mengembalikan status; itu tindakan admin. Setelah tercentang, kotaknya terkunci dan diganti keterangan **siapa** yang menandai (`checked_in_by`) dan **jam berapa**.

### Notifikasi mode hotel — dua bug yang membuatnya diam total

**1. Push tidak pernah terkirim untuk booking hotel.** `notify-reservation` dulu berbunyi `r.status === 'pending' ? pushKeAdmin(...) : lewati`. Booking hotel dibuat admin dan **langsung `confirmed`**, jadi kondisi itu tidak pernah terpenuhi — tidak ada push sama sekali, dan tidak ada error apa pun yang menandakannya. Syarat status dihapus; trigger-nya memang hanya `on insert`, jadi yang batal/ditolak tetap tidak ikut terkirim.

**2. Push hanya ke admin.** Alasan lamanya ("merekalah yang menyetujui") benar untuk reservasi cafe dari website, tapi salah begitu booking diisi admin sendiri: orang yang justru perlu tahu — resepsionis dan staf yang menyiapkan kamar — tidak pernah dapat kabar. Sekarang push ke **seluruh tim outlet**, dibatasi persis seperti apa yang orang itu lihat di app: punya scope di outlet tersebut (atau level BU), dan modul Reservasi tidak dicabut lewat `user_module_access`.

Isi pesannya sadar mode. Memaksakan satu format akan menampilkan **"null tamu"** di salah satunya, karena `pax`/`reserve_time` memang tidak diisi untuk booking kamar, dan `check_in`/`check_out` tidak diisi untuk reservasi meja.

### Rekap harian (`send-reservation-digest`) untuk kedua mode

Berlaku **cafe maupun hotel**, lewat Telegram **dan** Web Push. **Hari kosong tetap dikirim** ("Tidak ada reservasi hari ini") — supaya tim tahu rekapnya memang jalan, bukan diam karena rusak.

Untuk hotel, `reserve_date` = `check_in` (trigger 0055), jadi filter tanggal yang sama otomatis berarti **"tamu yang datang hari itu"** — tidak perlu query terpisah.

Dua detail yang mudah salah:

- **Jumlah tamu dihitung berbeda.** Cafe dari `pax`; hotel dari `adults + children`. Tanpa pembedaan ini rekap hotel selalu melaporkan **"0 tamu"**, karena `pax` memang null untuk booking kamar.
- **Status `checked_in` ikut disertakan**, supaya rekap yang dijalankan ulang siang hari tidak mendadak kehilangan tamu yang sudah keburu datang.

Judulnya mengikuti mode: 🏨 *Check-in hari ini* untuk hotel, 📅 *Reservasi hari ini* untuk cafe. Kalau seseorang membawahi keduanya, dipakai istilah cafe agar tidak ada yang terasa keliru.

### Tamu yang sudah check-out hilang dari Staff App

`getHotelHarian()` kini mengecualikan status `checked_out`. Sebelumnya tamu yang sudah pulang tetap nongkrong di daftar sampai ganti hari — terlihat seolah masih ada. Booking yang tanggal check-out-nya sudah lewat hilang sendiri lewat filter `check_out >= tanggal`.

### Batalkan vs Hapus (Admin Portal)

Dua tombol berbeda, dan bedanya sengaja ditegaskan di teks konfirmasinya:

- **Batalkan** → status `cancelled`, kamar langsung bebas, **jejaknya tetap ada**: siapa yang membatalkan, kapan, dan alasannya masih terbaca di riwayat serta laporan.
- **Hapus** → barisnya hilang permanen. Pertanyaan "kenapa kamar itu kosong tanggal segitu" jadi tidak punya jawaban.

Keduanya sama-sama membebaskan kamar, jadi tanpa penjelasan itu orang akan memilih yang salah. `deleteReservation()` memakai `.select()` — RLS menolak dengan membalas sukses 0 baris, dan tanpa pemeriksaan itu admin outlet lain melihat "terhapus" padahal bookingnya masih ada.

### Kirim konfirmasi lewat Email

`shareDialog()` kini menerima `email` dan `subject`. Kalau `email` diisi, muncul tombol **✉️ Email** yang membuka aplikasi email dengan **tujuan sudah terisi** dari formulir — bukan share sheet kosong yang memaksa admin mengetik ulang alamatnya. Tanpa ini, alamat email yang susah payah diminta di formulir tidak pernah benar-benar dipakai.

Dua detail teknis:

- Isi pesannya dibaca dari **textarea saat tombol diklik**, bukan dari `defaultMessage` — supaya suntingan admin ikut terkirim.
- Dipakai `window.location.href`, **bukan `window.open`**: sebagian browser memblokir popup ke skema non-http, dan yang muncul cuma tab kosong tanpa pesan apa pun.

Berlaku di kedua mode (cafe & hotel), untuk konfirmasi maupun penolakan. Tombolnya **tidak muncul** kalau customer tidak mengisi email — tombol yang membuka email tanpa tujuan lebih membingungkan daripada tidak ada tombol.

### Keputusan lain yang perlu diingat

**`reserve_date` jadi tanggal acuan.** Untuk hotel diisi otomatis = `check_in` lewat trigger. Dengan begitu penomoran kode `RSV-YYMMDD-XXX`, index tanggal, rekap harian, dan digest Telegram yang sudah ada **tidak perlu diubah sama sekali**.

**Kolom cafe jadi nullable, tapi dijaga CHECK per mode** (`reservations_isi_sesuai_mode`). Tanpa CHECK itu, kolom nullable berubah jadi undangan menyimpan baris setengah jadi yang baru ketahuan salah saat ditampilkan.

**Nomor kamar TIDAK divalidasi.** Sesuai keputusan, kuota dijaga per **tipe** dan nomor kamar diketik saat check-in. Sistem menjamin tidak lebih dari 2 tamu Deluxe menginap bersamaan, tapi tidak bisa mencegah resepsionis mengetik "201" untuk dua tamu. Kalau nanti perlu, tinggal tambah tabel kamar dan `qty` berubah jadi hasil hitungan — strukturnya tidak perlu dibongkar.

**Jalur website ditutup dua lapis:** Edge Function `submit-reservation` menolak outlet hotel dengan pesan yang ramah, dan constraint `reservations_hotel_bukan_dari_web` menolaknya di database kalau pemeriksaan itu terlewat.

`list_attendance_outlets()` didefinisikan ulang untuk ikut membawa `reservation_mode` — kalau tidak, tiap halaman terpaksa query outlet lagi hanya untuk tahu modenya, dan cepat atau lambat ada yang lupa lalu menampilkan form yang salah.

## Dropdown outlet wajib menghormati scope user (`js/core/my-outlets.js`)

Sumber kebenaran "outlet siapa" adalah `membership_scopes` — yang diatur super admin di **Master User**. Seluruh modul memakai satu fungsi: **`listMyOutlets(businessUnitId)`**.

```
super_admin                      -> semua outlet BU
bu_admin di BU ini               -> semua outlet BU
scope level BU (outlet_id null)  -> semua outlet BU (memang tidak terikat satu outlet)
scope per outlet                 -> hanya outlet itu (boleh lebih dari satu)
tidak punya scope di BU ini      -> KOSONG
```

**Masalah sebelumnya.** Tiap modul memanggil `listAttendanceOutlets()` — RPC security-definer yang mengembalikan **seluruh outlet aktif lintas BU** — lalu menyaring sendiri hanya berdasarkan BU. Akibatnya staf satu outlet melihat, dan bisa memilih, outlet tetangganya. Datanya tetap dibatasi RLS, jadi yang muncul cuma daftar kosong atau angka nol — user hanya bingung kenapa ada outlet yang tidak bisa dibuka. Yang benar: outlet itu tidak boleh muncul sejak awal.

**GAGAL TERTUTUP, bukan terbuka.** `getMyScopedOutlets()` yang lama mengembalikan **seluruh outlet BU** di tiga jalur kegagalan — scope kosong, query error, dan outlet tidak ketemu di daftar — dengan logika "kalau ragu, tampilkan semua". Untuk pertanyaan hak akses default itu terbalik: keraguan harus menutup. Daftar kosong yang jelas jauh lebih mudah dilaporkan user daripada kebocoran diam-diam. Fungsi lama kini hanya alias.

**Dua pengecualian yang sah**, keduanya bukan dropdown pilihan:

- **Presensi** memang lintas BU — staff bisa absen di outlet BU lain (tugas luar/storing).
- **Pengiriman**: daftar outlet **tujuan** tetap seluruh BU, karena staf outlet cabang harus bisa memilih Central Kitchen sebagai tujuan order padahal CK bukan scope-nya. Kalau ikut disaring, seluruh alur order stok mati. Outlet **pengirim** tetap dari `listMyOutlets()`.

Sisanya (peta id → nama untuk rekap, dan menu khusus super admin) terdaftar sebagai pengecualian beralasan di alat auditnya.

## Bug: menambah SATU foreign key mematikan halaman yang tidak disentuh

**Gejala:** setelah `0062` di-push — `Could not embed because more than one relationship was found for 'attendance_records' and 'user_profiles'`. Rekap Presensi mati total.

**Penyebab.** `0062` menambah `attendance_records.nbm_outlet_changed_by → user_profiles`, sementara `user_id → user_profiles` sudah ada. PostgREST menolak embed yang ambigu.

Yang membuatnya berbahaya: **query-nya tidak diubah satu baris pun**. Yang berubah cuma skema. Kolom barunya bahkan tidak dipakai UI mana pun — tapi seluruh halaman yang memakai embed itu langsung gagal.

**Perbaikan:** semua embed ke tabel yang jadi tujuan banyak FK **wajib menyebut kolomnya** — `user_profiles!user_id(...)`, bukan `user_profiles(...)`. Menyebut kolomnya juga membuat maksudnya terbaca: `!created_by` vs `!user_id` langsung menjelaskan orang mana yang dimaksud.

Sepuluh embed lain yang belum rusak tapi rentan pada jebakan yang sama ikut dieksplisitkan. `tools/audit-embed-ambigu.cjs` menjaganya — dan pengecualiannya wajib menyertakan alasan, supaya daftar pengecualian tidak berubah jadi tempat menyembunyikan risiko.

⚠️ **Ingat ini setiap kali menambah kolom FK**: cek dulu apakah tabel tujuannya sudah jadi sasaran FK lain dari tabel yang sama.

## Outlet basis adalah POTRET, dan cara membetulkannya (migration `0062`)

`attendance_records.nbm_outlet_id` diisi dari basis (★) **pada detik clock-in**, lalu ikut tersimpan di baris presensinya. Rekap NBM menghitung dari kolom itu.

**Ini desain yang benar dan sengaja dipertahankan.** Kalau basis dibaca ulang saat rekap disusun, mengubah basis seseorang hari ini akan **menulis ulang seluruh riwayat gajinya** — bulan yang sudah dibayarkan ikut berubah angkanya.

**Tapi potret hanya seakurat saat pemotretannya.** Kasus nyata: seseorang pindah outlet tanggal 2, basis (★)-nya baru diperbarui tanggal 3. Presensi tanggal 2 terlanjur tercatat di outlet lama. Akibatnya bukan cuma label:

- NBM-nya dihitung dengan **konfigurasi outlet lama** — tarif base, tier lembur, kebijakan PH;
- saat rekap difilter ke outlet **baru**, barisnya **hilang sama sekali** — bukan tampil dengan angka salah, tapi tidak muncul. Itu yang paling mudah terlewat saat memeriksa.

### Dua cara membetulkan

**Satu baris** — dialog *Koreksi* di Rekap Presensi kini punya isian **Outlet basis** + alasan. Untuk membetulkan satu hari yang meleset.

**Beberapa hari sekaligus** — tombol **⇄ Koreksi Outlet Basis** di Rekap NBM: pilih staff, rentang tanggal, outlet yang benar, dan alasan. **Selalu dihitung dulu sebelum diubah** — admin melihat berapa baris yang akan terpengaruh, baru menyetujui. Rentang yang kelewat lebar bisa memindahkan berminggu-minggu gaji dalam satu klik, dan tidak ada tombol urungkan.

### Detail yang menentukan benar-tidaknya

- **Izin GANDA.** Pemanggil harus admin di outlet **tempat absen** *dan* di outlet **basis tujuan**. Kalau hanya salah satu, admin outlet A bisa memindahkan beban gaji ke outlet B yang bukan tanggung jawabnya — dan admin B tidak akan pernah tahu angkanya bertambah dari mana. Aturan sekompleks itu tidak bisa diungkapkan lewat policy RLS biasa, jadi dipakai RPC.
- **`nbm_business_unit_id` ikut diperbarui** mengikuti BU outlet barunya. Tanpa itu barisnya jadi tidak konsisten: rekap NBM menyaring dengan kolom itu, sehingga baris yang basisnya pindah BU akan hilang dari **kedua** BU sekaligus.
- **`p_dry_run` default `true`.** Kalau pemanggil lupa mengirim parameter, yang terjadi adalah tidak terjadi apa-apa — bukan perubahan massal diam-diam.
- **Baris di luar wewenang DILEWATI, bukan menggagalkan semuanya.** Kalau digagalkan total, admin outlet tidak akan pernah bisa membetulkan barisnya sendiri hanya karena ada satu baris milik outlet lain yang kebetulan masuk rentang. Jumlah yang dilewati tetap dilaporkan.
- Baris yang pernah dikoreksi diberi tanda **"dikoreksi"** di Rekap NBM, dengan alasannya sebagai tooltip — supaya angka yang berbeda dari perkiraan bisa ditelusuri, bukan dicurigai salah hitung.

## Bug: RLS berlaku juga DI DALAM ekspresi policy (migration `0061`)

**Gejala:** admin outlet membuka Rekap Presensi / Rekap NBM — **barisnya muncul, tapi kolom nama isinya "-"**.

Gejala itu sendiri sudah menunjuk penyebabnya: data presensinya **lolos** RLS (policy presensi memakai `is_admin_of_outlet`, yang memang mencakup outlet_admin), sementara embed `user_profiles(full_name)` **ditolak**.

**Penyebabnya halus.** Policy `user_profiles_select_scoped` (dari `0001`) sudah menyebut `outlet_admin` secara eksplisit — sekilas terlihat benar. Tapi isinya menjoin ke `membership_scopes` **orang lain**:

```sql
join membership_scopes theirs on theirs.user_id = user_profiles.id
```

dan **RLS berlaku juga di dalam ekspresi policy**. Pembacaan `theirs` tunduk pada RLS `membership_scopes`, di mana `membership_scopes_select_admin` memakai `is_bu_admin()` — yang **tidak mencakup outlet_admin**. Jadi bagi outlet_admin, `theirs` selalu kosong, `EXISTS` gagal, dan namanya tidak pernah terbaca.

Untuk bu_admin kebetulan jalan. **Itulah kenapa bug ini hanya muncul pada satu peran** dan lolos dari pengujian biasa — persis pola yang berulang di dokumen ini.

**Perbaikan:** pemeriksaannya dipindah ke fungsi `SECURITY DEFINER` (`sesama_anggota_bu`), sehingga pembacaan scope di dalamnya tidak lagi disaring RLS. Pola ini sudah dipakai `is_bu_admin()` dan `has_outlet_scope()` sejak awal — policy inilah yang tertinggal karena ditulis sebagai subquery inline.

**Aturan umum:** kalau ekspresi policy membaca tabel yang juga ber-RLS, bungkus dalam fungsi `SECURITY DEFINER`. Kalau tidak, policy-nya akan berperilaku berbeda per peran dengan cara yang tidak terbaca dari policy itu sendiri.

## Rekap NBM — Total per Staff di atas, plus WhatsApp & PDF

Tabel **Total per Staff** dipindah ke **atas** tabel rincian: yang dicari saat membuka halaman ini hampir selalu angka totalnya, bukan baris per presensi.

Ditambah tombol **💬 WhatsApp** dan **⇩ PDF** khusus untuk tabel total itu. Teks WhatsApp-nya memuat **outlet dan rentang tanggal**, jadi penerima tidak perlu bertanya periode mana — dan barisnya ditutup grand total.

Judul periode dihitung **sekali** lalu dipakai kartu, teks WhatsApp, dan PDF bersama-sama. Kalau dihitung terpisah di tiga tempat, cepat atau lambat salah satunya tertinggal saat filternya berubah — dan rekap gaji yang menyebut periode salah adalah kesalahan yang mahal.

Dialog WhatsApp-nya sengaja **tanpa nomor tujuan**: rekap ini dibagikan ke grup atau atasan yang berbeda-beda, jadi pengirim memilih sendiri lewat share sheet.

## Kas: jumlah + satuan, nota wajib, dan Laporan Kas (migration `0060`)

**Jumlah barang & satuan dipisah dari keterangan** (Bensin · **10** · **liter**). Ditulis sebagai satu kalimat, "Bensin 10 liter" tidak bisa dijumlahkan di laporan — dan menjumlahkan itulah gunanya kolom.

**Foto nota WAJIB untuk kas KELUAR saja** (sejak `0063`). Kas masuk tidak selalu punya nota — setoran tunai, sisa kembalian, uang dari kasir; mewajibkannya di situ hanya menciptakan foto asal-asalan supaya formnya mau lanjut, dan bukti yang dipalsukan agar sistem diam lebih buruk daripada tidak ada bukti. Transfer antar pemegang dan perpindahan antar kantong sendiri juga dikecualikan: uang hanya berpindah tempat, tidak ada nota yang bisa difoto.

### Urutan unggah dibalik, dan itu yang membuat aturannya bisa ditegakkan

Modul lain menyimpan barisnya dulu lalu mengisi `proof_path` lewat UPDATE. Dengan pola itu, constraint "nota wajib" **tidak mungkin** ditegakkan — barisnya sudah terlanjur masuk tanpa nota, dan UPDATE yang gagal tidak menghasilkan error apa pun (persis bug email di `0057`).

Di sini fotonya diunggah **lebih dulu**, memakai id yang dibuat klien, lalu barisnya di-insert dengan `proof_path` sudah terisi. Bisa dibalik karena policy Storage bucket ini berbasis **prefix path** (`{uid}/...`), bukan berdasarkan ada-tidaknya baris kas. Kalau insert-nya gagal, fotonya dihapus supaya tidak jadi file yatim.

Constraint-nya `NOT VALID` — hanya berlaku untuk baris **baru**. Entri lama tanpa nota tidak diutak-atik: memvalidasi mundur akan menggagalkan migration hanya karena data historis, dan riwayat kas justru yang paling tidak boleh diubah belakangan.

### Kas Masuk dan Kas Keluar bukan form yang sama (migration `0063`)

Dulu satu form dipakai untuk keduanya, hanya jenisnya yang berbeda. Akibatnya pencatat kas masuk tetap dipaksa mengisi kategori pengeluaran dan memotret nota yang tidak ada.

- **Kas Masuk**: jumlah uang, keterangan, tanggal, foto **opsional**. Tidak ada outlet — uang masuk ke orangnya, belum diperuntukkan ke mana pun.
- **Kas Keluar**: kategori, **outlet peruntukan (wajib)**, jumlah + satuan, **foto nota wajib**.

### Outlet pada kas = PERUNTUKAN, bukan pemilik

Yang memegang uang tetap **user** dan sepenuhnya tanggung jawabnya. `cash_entries.outlet_id` kini berarti **untuk outlet mana uang itu dibelanjakan** — dan hanya boleh diisi outlet tempat user punya peran, **di BU mana pun**.

Dropdown-nya memakai `listMyOutletsAllBu()` (`js/core/my-outlets.js`), bukan `listMyOutlets()` yang terikat BU aktif. Alasannya sama dengan alasan kas melekat pada orang: uangnya dibawa ke mana pun dia login. Membatasi peruntukan ke BU yang kebetulan sedang dibuka berarti orang yang belanja untuk outlet BU lain harus berganti BU dulu — dan kalau lupa, dia akan memilih outlet yang salah justru karena itu satu-satunya yang tersedia. Aturan penyaringannya sama persis, diterapkan per BU, dan tetap **gagal tertutup**. Nama BU ikut ditulis di label karena dua outlet bernama mirip di BU berbeda tidak bisa dibedakan tanpa itu.

Konsekuensi di sisi baca: admin sebuah outlet bisa melihat baris kas milik orang dari BU lain, selama uangnya diperuntukkan bagi outlet yang dia adminkan. Itu memang yang diinginkan — dialah yang berkepentingan atas belanja untuk outletnya. Constraint `cash_entries_outlet_wajib_saat_keluar` menegakkannya di database, `NOT VALID` supaya baris lama tidak diutak-atik.

Ini menggantikan cara lama yang menurunkan outlet dari tempat kerja utama (★) pemegangnya. Cara lama punya sifat yang tidak enak: memindahkan basis ★ seseorang diam-diam mengubah laporan periode yang sudah lewat. Sekarang peruntukan dicatat **saat kejadian** dan tidak ikut berubah belakangan.

Konsekuensi yang perlu diketahui: baris kas **masuk** tidak punya peruntukan, jadi menyaring laporan per outlet otomatis menyisihkannya. Itu memang yang diinginkan — pertanyaan "berapa yang dibelanjakan untuk outlet X" bukan pertanyaan tentang pemasukan.

### Kantong kas (sub-kas) per user

Sebagian orang memegang lebih dari satu kas dengan peruntukan berbeda (mis. *Kas Owner* dan *Kas Operasional*). Jumlah kantong yang boleh dibuat diatur admin BU / super admin per user (`user_profiles.cash_account_limit`, default **1**).

Diatur di **Master User → Edit** pada staff yang bersangkutan. Default `1` berarti tampilannya **persis seperti sebelumnya** — tidak ada istilah "kantong" yang muncul untuk orang yang tidak membutuhkannya. Batasnya ditegakkan trigger di database (`cek_batas_kantong_kas()`), bukan hanya di form: pemeriksaan yang cuma ada di UI selalu bisa dilewati, dan yang melewatinya tidak akan tahu bahwa dia sedang melanggar apa pun.

⚠️ Batas itu **tidak cukup dijaga policy** (migration `0065`). Policy `user_profiles_update_own` mengizinkan setiap orang memperbarui barisnya sendiri, dan policy bekerja per **baris**, bukan per **kolom** — jadi siapa pun bisa menaikkan jatah kantongnya lewat API tanpa menyentuh UI. Dampaknya kecil (kantong bertambah, saldo tidak), tapi yang berbahaya adalah kalimat di dokumentasi yang menjanjikan kontrol yang tidak pernah ada: batas yang diyakini ada padahal tidak, lebih buruk daripada tidak punya batas. Penjaganya berupa trigger `jaga_batas_kantong_kas()`, supaya kolom lain tetap bisa diperbarui pemiliknya seperti biasa.

Menurunkan batas **tidak** menghapus kantong yang terlanjur dibuat — itu berarti menghapus riwayat kas di dalamnya. Yang terjadi: user tidak bisa menambah kantong baru sampai jumlahnya turun sendiri.

Nama kantong ditentukan **user sendiri**. Uangnya bisa dibagi saat mencatat, atau dipindahkan belakangan lewat `pindah_kas()` — yang menulis sepasang baris `move_out`/`move_in` supaya saldonya tetap bisa ditelusuri, bukan menyunting angka lama.

### Jebakan: opsi SAH yang bernilai string kosong di `<select>` wajib

**Gejala:** dialog Pindah Kas menolak dengan *"Dari kantong" wajib diisi* — padahal "Kas Utama" jelas-jelas sudah terpilih di layar.

**Penyebab.** `formDialog` menganggap nilai kosong sebagai "belum diisi". "Kas Utama" diberi `value: ''` karena di database ia memang `account_id` NULL, jadi memilihnya sama saja dengan tidak memilih apa pun. Formnya terlihat terisi, validasinya berpendapat sebaliknya — dan tidak ada cara mengetahuinya selain menekan tombol simpan.

**Perbaikan.** "Kas Utama" diwakili penanda `KAS_UTAMA = '__utama__'`, baru diubah jadi `null` tepat sebelum dikirim ke database (`idKantong()`). String kosong tetap dipakai untuk placeholder "-- pilih --" yang memang **harus** ditolak, mis. satuan produk. Dijaga `node tools/audit-select-wajib.cjs`.

### "Kas Utama" adalah tempat sungguhan, dan harus bisa dipindahkan

`account_id` NULL = **Kas Utama**: tempat uang berada sebelum kantong pertama dibuat, dan tempat semua entri lama sebelum `0063`. Dialog Pindah Kas dulu hanya menawarkan kantong **bernama**, sehingga saldo di Kas Utama terkunci — terlihat jelas di rincian saldo, tapi tidak ada satu pun jalan untuk memindahkannya. `pindah_kas()` di database memang sudah menerima NULL sejak awal; yang kurang cuma pilihannya di layar.

### Kelola kantong: ubah nama & hapus

Ditampilkan sebagai **panel di halaman**, bukan dialog berisi dropdown "Mau apa?". Versi dropdown menyembunyikan Ubah Nama dan Hapus di dalam daftar pilihan — secara teknis ada, tapi tidak ada yang menemukannya, dan memang tidak ditemukan. Tombol yang tidak ditemukan sama saja dengan tombol yang tidak dibuat.

**Ubah nama berlaku surut ke seluruh laporan**, termasuk periode yang sudah lewat. Itu bukan efek samping melainkan konsekuensi langsung dari desainnya: nama kantong dibaca dari `cash_accounts` lewat join, tidak disalin ke tiap transaksi. Dikatakan terus terang di dialognya, karena orang yang mengira hanya mengganti label ke depan akan kaget melihat laporan bulan lalu ikut berubah.

**Menghapus kantong tidak menghilangkan uangnya** (migration `0066`). RPC `hapus_kantong_kas()` memindahkan seluruh entri ke kantong tujuan (boleh Kas Utama) lebih dulu, baru menghapus barisnya. Saldo total pemegang tidak berubah sepeser pun.

Sebelumnya `on delete restrict` membuat kantong yang pernah dipakai **tidak bisa dihapus sama sekali** — yang muncul cuma pesan foreign key mentah, bukan jalan keluar. Praktiknya orang meninggalkan kantong tak terpakai selamanya, dan jatahnya habis oleh sampah.

Entrinya **dipindahkan** (`account_id` di-update), bukan dibuatkan sepasang baris mutasi: kantong itu cuma label untuk uang milik sendiri. Transaksinya — tanggal, nominal, nota, outlet peruntukan — tidak berubah sama sekali; yang hilang hanya nama laci tempat ia disimpan. Menambahkan mutasi ke kantong yang sudah tidak ada justru membuat riwayatnya lebih sulit dibaca, bukan lebih jujur.

Tujuan tetap ditanyakan **walau saldonya nol**: kantong bersaldo nol masih bisa berisi transaksi masuk & keluar yang saling meniadakan, dan transaksi itu tetap harus punya tempat.

### Laporan Kas per Pemegang

Filter **pemegang + outlet + kategori + periode**, dengan **Export PDF & Excel**. Kolom Outlet adalah peruntukan pada barisnya sendiri (lihat di atas) — sejak `0063` ia kolom sungguhan, bukan turunan.

Admin BU juga bisa melihat baris kas **masuk** anak buahnya. Predikat lama hanya mengizinkan lewat `is_admin_of_outlet(outlet_id)`, sementara kas masuk `outlet_id`-nya NULL — hasilnya laporan yang separuhnya hilang tanpa pesan apa pun, dan angkanya tetap terlihat wajar.

Lewat RPC `laporan_kas_user()` karena RLS `cash_entries` hanya membuka baris milik sendiri; laporan perlu lintas orang, dan itu dibuka terkendali di dalam RPC — bukan dengan melonggarkan policy tabelnya.

**Export Excel berlaku untuk SEMUA laporan**, bukan cuma kas. Kolom bertanda `numeric` ditulis sebagai **angka**, bukan teks — kalau jadi teks, `SUM` di Excel menghasilkan nol, dan justru menjumlahkan itulah alasan orang meminta Excel alih-alih PDF.

Dropdown pemegang & kategori hanya muncul untuk laporan yang memakainya (`pakaiFilterUser`, `pakaiFilterKategori`). Filter yang tidak berpengaruh apa pun lebih membingungkan daripada tidak ada filter — orang akan mengubahnya lalu heran kenapa hasilnya sama. Kategori **nonaktif** tetap ikut ditampilkan di dropdown: transaksi lama masih memakainya, dan laporan periode lampau jadi tidak bisa disaring kalau kategorinya dipensiunkan.

## Divisi (Kitchen, Bar, Mekanik) — migration `0059_divisi.sql`

Staff dikelompokkan per **divisi**, dipakai untuk mengurutkan tabel **Jadwal Shift** dan **Rekap Presensi**. Diatur di **Master User → 🏷️ Kelola Divisi**, lalu dipilih pada tiap scope.

**Melekat di SCOPE, bukan di user.** Orang yang bekerja di Cafe *dan* Bengkel bisa jadi "Kitchen" di Cafe dan "Mekanik" di Bengkel. Kalau divisi ditaruh sebagai satu kolom di `user_profiles`, nilainya pasti salah di salah satu tempat dan tidak ada cara memperbaikinya selain membongkar desainnya.

**Daftar master, bukan teks bebas.** "Kitchen", "kitchen", dan "Ktichen" akan jadi tiga kelompok terpisah — dan pengelompokannya rusak tanpa ada yang sadar, karena tabelnya tetap tampil rapi, cuma isinya salah.

**Urutan diatur admin**, bukan abjad: "Kitchen sebelum Bar" adalah urutan operasional yang masuk akal, sedangkan abjad memaksa sebaliknya.

Trigger `divisi_cocok_bu()` menjaga divisi benar-benar milik BU yang sama dengan scope-nya — tanpa itu, panggilan API langsung bisa menempelkan divisi Cafe ke scope Bengkel, dan itu tidak akan terlihat di UI mana pun karena dropdown-nya memang sudah benar.

### Aturan tampil berbeda antara dua tabel — dan itu disengaja

| | Jadwal Shift | Rekap Presensi |
|---|---|---|
| Staff **tanpa divisi** | **tidak tampil** | **tetap tampil**, dikelompokkan "Tanpa divisi" |
| Alasan | roster adalah rencana — orang yang belum ditentukan bagiannya belum siap dijadwalkan | rekap adalah **bukti kehadiran**; menghilangkan baris yang datanya ada berarti jam kerja seseorang lenyap dari catatan |

**Yang hilang selalu diberitahukan.** Di kedua tampilan shift, staff tanpa divisi disebut jumlah **dan namanya** di bawah tabel. Orang yang menghilang tanpa penjelasan adalah cara tercepat membuat admin mengira aplikasinya rusak.

Pengecualian di Admin Portal: staff tanpa divisi yang **sudah terlanjur punya jadwal** tetap ditampilkan (kelompok "Tanpa divisi (sudah terjadwal)"). Menyembunyikan baris yang punya data berarti jadwalnya tidak bisa dibatalkan, dan tidak akan ada yang tahu jadwal itu masih menggantung.

Menghapus divisi memakai `on delete set null` — staff yang memakainya **tidak** ikut terhapus, hanya kembali "belum berdivisi".

## Staff nonaktif: hilang dari daftar pilihan, TETAP ADA di riwayat (migration `0058`)

Menyembunyikan staff nonaktif "di semua tempat" terdengar benar, tapi setengahnya justru merusak. Ada dua jenis daftar yang kebetulan memakai fungsi yang sama, dengan aturan berlawanan:

| | Harus HILANG | Harus TETAP ADA |
|---|---|---|
| Jenisnya | **daftar pilihan** | **catatan riwayat** |
| Contoh | roster Jadwal Shift, Jatah Cuti, pemilih penerima kas | Laporan payroll, Rekap Disiplin, rekap presensi periode lalu |
| Alasan | orang yang sudah keluar tidak boleh bisa dijadwalkan atau diberi jatah | orang yang bekerja bulan lalu lalu keluar **tetap harus terhitung** di laporan bulan lalu |

Menyembunyikan di laporan berarti **menulis ulang sejarah**: total jam dan gaji jadi tidak cocok dengan kenyataan, dan tidak ada penjelasan kenapa.

Karena itu `list_outlet_staff()` dan `list_bu_staff_for_admin()` menerima `p_include_inactive`, **default `false`** — sisi yang aman. Yang butuh riwayat harus menyatakannya sendiri, sehingga setiap tempat yang menampilkan orang nonaktif bisa ditelusuri dari kodenya:

- `report.service.js` → `includeInactive: true` di **seluruh** laporan.
- `shift.admin.page.js` → `includeInactive: true`, lalu disaring lagi di JS agar **hanya yang masih punya jadwal** yang tampil. Kalau barisnya disembunyikan padahal jadwalnya ada, tidak akan pernah ada yang tahu jadwal itu masih menggantung.

Yang sudah benar sejak awal: `list_cash_members()` (`where up.is_active is not false`) dan **Master User** — di sana justru harus tampil semua, karena itu satu-satunya tempat mengaktifkan kembali.

## Basis (★) itu TITIK AWAL, bukan kurungan

**Gejala:** manager ber-role super admin, basisnya BU *Admin Divisi* / outlet *Admin*, tidak bisa melihat Jadwal Shift *Awal Bermula Cafe* sama sekali — memindahkan pemilih BU di menu atas tidak berpengaruh apa pun.

**Penyebab.** Waktu Jadwal Shift dibuat "menempel pada basis", halamannya memakai BU basis sebagai **satu-satunya** sumber daftar outlet dan **mengabaikan** pemilih BU. Untuk staff biasa itu benar — pertanyaannya "kapan **saya** masuk". Tapi jadwal shift bukan dokumen pribadi; ia **daftar kerja tim**.

**Bedakan dua jenis modul:**

| | Menempel pada ORANG | Mengikuti BU AKTIF |
|---|---|---|
| Contoh | Pengajuan Cuti, Presensi | **Jadwal Shift** |
| Alasan | dokumen milik orang itu — salah tujuan = atasan tidak pernah menerima | daftar kerja tim — manajer memang perlu melihat tim lain |

Untuk Jadwal Shift, basis kini hanya menentukan **outlet mana yang terpilih lebih dulu**, dan itu pun hanya kalau outletnya kebetulan ada di BU yang sedang aktif. Staff yang BU-nya cuma satu tidak merasakan perbedaan apa pun.

### Super admin tidak perlu didaftarkan ke tiap BU

Daftar BU di **Staff App** dulu dibangun murni dari baris scope. Akibatnya super admin yang scope-nya satu (mis. Admin Divisi) hanya melihat satu BU di pemilih — padahal perannya berarti "semuanya". Satu-satunya jalan keluar: menambahkan scope `bu_admin` ke **setiap** BU secara manual — pekerjaan yang tidak seharusnya ada, karena daftar scope jadi panjang dan tiap BU baru harus diingat untuk ditambahkan lagi.

Sekarang super admin otomatis mendapat seluruh BU di pemilih. **Admin Portal sudah lama begitu; Staff App yang tertinggal.**

Konsekuensi praktis: scope `bu_admin` yang ditambahkan sebagai akal-akalan boleh dihapus — cukup satu baris `super_admin` plus basis (★)-nya.

## "Invalid session" saat memanggil Edge Function (`js/core/invoke.js`)

**Gejala:** Tambah Staff / Reset Password / Kirim Tes gagal dengan *Invalid session*, padahal jelas-jelas sedang login.

**Penyebab.** `supabase.functions.invoke()` mengirim token apa pun yang sedang dipegang klien — **tanpa memeriksa apakah masih berlaku**. Access token Supabase berumur pendek (±1 jam) dan diperbarui otomatis di latar belakang, tapi perpanjangan itu bisa terlewat kalau tab dibiarkan terbuka lama, HP tertidur, atau koneksi sempat putus. Token basi tetap dikirim, server menolak, dan yang terbaca admin adalah "Invalid session" — terdengar seperti aplikasi rusak.

**Perbaikan.** Semua pemanggilan Edge Function lewat `invokeFunction()`, yang mengambil sesi (dan **memperbaruinya kalau perlu**) sebelum mengirim, dengan jeda 60 detik supaya token yang "hampir" mati tidak sempat kedaluwarsa di tengah perjalanan. Kalau memang tidak ada sesi, yang muncul kalimat yang bisa ditindaklanjuti, bukan istilah teknis.

**Dua sebab berbeda yang dulu menghasilkan pesan sama persis** — sekarang dibedakan di Edge Function:

| Yang terkirim | Artinya | Pesannya sekarang |
|---|---|---|
| tidak ada header | permintaan tidak membawa sesi | "Muat ulang halaman lalu coba lagi." |
| bukan JWT (publishable key) | klien merasa **belum login** | "Kamu terbaca belum login. Keluar lalu login ulang." |
| JWT ditolak auth | sesi **kedaluwarsa** | "Sesi login kamu sudah berakhir." |

Bentuk JWT dikenali dari tiga bagian dipisah titik. Tanpa pembedaan ini, "belum login" dan "sesi habis" mustahil dibedakan dari sisi user — padahal langkah perbaikannya berbeda.

`invokeFunction()` sekaligus membaca badan respons non-2xx, yang **tidak** dilakukan supabase-js: tanpa itu `error.message` hanya berisi *"Edge Function returned a non-2xx status code"*, yang tidak memberi tahu apa pun. Pesan asli seperti *"chat not found"* atau *"belum ada perangkat berlangganan"* jadi tetap terlihat.

## Rotasi layar: portrait & landscape

**Penyebabnya bukan CSS.** `manifest.json` berisi `"orientation": "portrait"`, yang **mengunci** PWA ke portrait — memutar HP tidak berpengaruh sama sekali karena sistem operasinya sendiri yang menolak merotasi. Kini `"orientation": "any"`.

⚠️ Perubahan manifest baru berlaku setelah PWA-nya **dipasang ulang** di HP (hapus dari layar depan, buka lagi di browser, Add to Home Screen). Membuka lewat browser biasa langsung berlaku.

### Breakpoint harus melihat TINGGI, bukan cuma lebar

Setelah kuncinya dibuka, muncul masalah kedua: HP yang diputar jadi **~800px lebar**, melewati breakpoint `768px`, sehingga dianggap desktop — sidebar dipasang permanen padahal tingginya cuma ~360px. Yang tersisa untuk konten tinggal beberapa baris.

Karena itu breakpoint mobile jadi `@media (max-width: 768px), (max-height: 500px)`. Ambang 500px menangkap kondisi "lebar tapi pendek" tanpa mengganggu laptop layar kecil sekalipun — yang paling pendek pun di atas 600px.

Ditambah blok `@media (max-height: 500px)` yang **hanya** merapatkan jarak vertikal (header, judul, hero beranda) dan memberi dialog ruang lebih besar. **Ukuran font dan target sentuh sengaja tidak dikecilkan**: layar sempit bukan alasan membuat tombol jadi susah ditekan, apalagi saat orangnya memegang HP satu tangan sambil bekerja.

## Alat audit (jalankan sebelum push)

```
node --experimental-vm-modules tools/audit-syntax.cjs   # sintaks ES module
node tools/audit-html-escape.cjs                        # data DB masuk HTML tanpa escape
node tools/audit-owner-filter.cjs                       # query "milik saya" tanpa filter pemilik
node tools/audit-outlet-scope.cjs                       # dropdown outlet menembus scope
node tools/audit-embed-ambigu.cjs                      # embed PostgREST tanpa nama FK
node tools/audit-kelola-kantong-admin.cjs               # fitur DB yang tidak bisa dinyalakan dari layar mana pun
node tools/audit-hutang-nota.cjs                        # status bayar nota & pelonggaran bukti kas
node tools/audit-harga-baris-nota.cjs                   # arti angka harga di nota (baris vs satuan)
node tools/audit-geser-harga.cjs                        # penulisan ulang angka uang yang sudah tersimpan
node tools/audit-argumen-rpc.cjs                        # argumen RPC yang undefined & hilang di jalan
node tools/audit-batas-tanggal.cjs                      # batas rentang UTC vs waktu lokal
node tools/audit-fallback-basis.cjs                     # nbm_* NULL = pakai lokasi fisik
node tools/audit-outlet-aktif.cjs                       # Staff App meminjam outlet BU lain
node tools/test-youtube-parser.mjs                      # parser link YouTube
node tools/test-image-compress.mjs                      # skala & format kompresi foto
```

**`audit-syntax` adalah yang paling penting.** Satu SyntaxError di file mana pun membuat SELURUH aplikasi berhenti di layar "Memuat..." — browser membatalkan seluruh graf impor, dan gejalanya sama persis apa pun penyebabnya.

Jangan mengandalkan `node --check` untuk ini: ia mem-parse sebagai CommonJS, bukan ES module, sehingga bisa **lolos** padahal ada kesalahan nyata. Itu benar-benar terjadi — sebuah backtick di dalam komentar HTML memotong template literal, `--check` diam saja, dan Staff App mati total.

Jebakan paling sering: **backtick atau `${...}` liar di dalam template literal**, termasuk di dalam komentar HTML — secara visual terlihat seperti komentar, tapi bagi JavaScript tetap bagian dari string.

## Ambil foto: kamera diutamakan, galeri tetap ada

Komponen bersama `js/core/photo-input.js` — dua tombol berdampingan: **📷 Ambil Foto** (utama) dan **🖼️ Dari Galeri**, plus pratinjau gambar sebelum disimpan.

**Kenapa dua tombol, bukan satu input.** Atribut `capture` pada `<input type="file">` memang membuka kamera langsung — tapi efek sampingnya, opsi "pilih dari galeri" **hilang sama sekali** di kebanyakan browser HP. Tidak ada satu input pun yang bisa memberi keduanya. Karena itu dipakai dua input tersembunyi: satu ber-`capture`, satu polos.

`facing: 'environment'` = kamera belakang (barang, nota, kebersihan). `facing: 'user'` = kamera depan (foto profil). Nilai ini hanya saran — di desktop browser jatuh ke pemilih berkas biasa, jadi aman.

**Jangan pisahkan pemilihan dengan dialog asinkron.** `input.click()` harus dipanggil langsung di dalam handler klik, tanpa `await` apa pun sebelumnya. Kalau ada `await` di tengah, Safari iOS menganggap gestur penggunanya sudah habis dan **memblokir kamera tanpa pesan apa pun** — gagal sunyi yang sulit dilacak karena di Android dan desktop tetap jalan.

Dipakai di: **Inventaris Aset**, **Foto Profil**, **Daily Activities**, **Kas (foto bukti)**. Di `formDialog` tinggal `{ type: 'photo', facing: 'environment' }`.

Catatan: **Lampiran Cuti** sengaja tetap `type: 'file'` biasa, karena menerima PDF (surat dokter) — bukan hanya gambar.

## Video Tutorial per modul (migration `0048_module_tutorials.sql`)

Tombol **❓ Tutorial** di header modul membuka video cara pakai modul itu — di Staff App maupun Admin Portal. Dikelola super admin lewat menu **Video Tutorial** di Admin Portal.

**Tombolnya hanya muncul kalau modulnya punya video.** Tombol bantuan yang membuka daftar kosong lebih merugikan daripada tidak ada tombol sama sekali: sekali orang menekannya dan tidak menemukan apa-apa, dia berhenti mencoba.

**Pakai video Unlisted di YouTube.** Private tidak bisa di-embed sama sekali; Public membuat SOP internal muncul di hasil pencarian. Unlisted pas — hanya yang punya link.

**Yang disimpan adalah ID video, bukan URL mentah.** YouTube punya banyak bentuk link, dan yang disalin dari tombol Share di HP (`youtu.be/`) berbeda dari address bar desktop (`watch?v=`), Shorts (`/shorts/`), maupun kode embed (`/embed/`). Kalau URL disimpan apa adanya, bentuk embed-nya harus ditebak ulang setiap render dan tebakan yang meleset baru ketahuan saat staff melihat pemutar kosong. `parseYoutubeId()` mengurainya sekali saat menyimpan, sehingga link yang salah **ditolak di depan mata admin**. Formatnya dijaga dua lapis — regex di JS dan `CHECK` di database, supaya baris yang masuk lewat SQL Editor pun tetap valid.

Parser itu diuji tersendiri karena kegagalannya sunyi (tombol tidak muncul, bukan error):
```
node tools/test-youtube-parser.mjs
```
27 kasus, termasuk penolakan domain menyamar seperti `youtu.be.evil.com` dan `evil.com/watch?v=…`.

**Cakupan.** `business_unit_id` NULL = berlaku semua BU. Terisi = khusus BU itu dan **menimpa** yang global untuk modul yang sama — bukan ditambahkan di sebelahnya. Kalau satu BU sampai perlu video sendiri, biasanya justru karena alurnya berbeda; menampilkan keduanya membuat staff tidak tahu mana yang berlaku. Pola pewarisan ini sama dengan kebijakan hari libur (outlet mewarisi BU).

**Hak akses.** Baca: semua yang login (global + BU tempat dia punya scope). Tulis: super admin saja, sejajar dengan Master User dan Notifikasi Telegram.

**Ada juga tombol ❓ di header Beranda Staff, tepat di sebelah sapaan nama.** Tombol ❓ di header modul hanya terlihat kalau orangnya **sudah** membuka modul itu — padahal yang paling butuh tutorial justru yang belum berani membukanya. Diletakkan di tempat mata sudah berhenti (nama sendiri), bukan sebagai kartu tambahan di bawah: satu kartu lagi di grid modul justru menambah yang harus dipilah sebelum orang sampai ke pekerjaannya. Menekannya membuka pemilih modul (langsung ke videonya kalau cuma satu modul yang punya). Yang ditawarkan hanya modul yang benar-benar dipakai staff tersebut: menawarkan tutorial modul yang tidak bisa dia buka bukan cuma sia-sia, itu membuat orang mengira ada bagian aplikasi yang disembunyikan darinya. Datanya diambil `listTutorialsByModule()` dalam **satu** query — versi memanggil `listTutorials()` per modul akan menembakkan 15-20 permintaan begitu Beranda dibuka, dan yang paling terasa bukan servernya melainkan Beranda yang tersendat di HP. Dialog pemutarnya sengaja dipakai bersama (`openTutorialDialog()`), bukan disalin: dua pemutar terpisah berarti dua tempat yang harus diperbaiki setiap ada perubahan, dan yang satu pasti tertinggal.

**Pemutarannya di dalam aplikasi** (`youtube-nocookie.com`), bukan membuka tab YouTube — di PWA, membuka tab baru berarti orangnya keluar dari aplikasi dan sering tidak kembali, padahal dia membuka tutorial justru karena sedang di tengah mengerjakan sesuatu. Tetap ada tautan "Buka di YouTube" sebagai cadangan, karena sebagian jaringan memblokir iframe embed sementara aplikasi YouTube-nya jalan.

## Kolom nama dibekukan di tabel yang melebar (`.table-freeze-1`)

Setiap tabel yang kolom pertamanya berisi **nama** — staff/user, nama barang, atau nama tamu — kolom itu dibekukan saat tabel digeser ke samping. Di HP, tabel rekap yang punya 8-15 kolom hampir selalu digeser; tanpa kolom nama yang menempel, angka di kolom ke-9 tidak lagi bisa dikaitkan ke siapa pun. Orang lalu menggeser bolak-balik untuk mencocokkan baris — dan salah baca hanya soal waktu.

Dipakai dengan menambahkan kelas `table-freeze-1` pada `<table class="data-table">`.

⚠️ **Tabelnya WAJIB dibungkus `.table-scroll`.** `position: sticky` butuh wadah bergulir sebagai acuan. `.data-table` sendiri punya `overflow: hidden` (untuk sudut membulat) yang justru mematikan sticky, dan di layar kecil ia berubah jadi `display: block` — dua-duanya membuat kolom beku **diam-diam tidak bekerja**, tanpa error, tanpa tampilan rusak. Yang terlihat cuma tabel biasa. Aturan pengembaliannya ada di `css/styles.css` (`.table-scroll .data-table`).

Baris pemisah divisi di Jadwal Shift dikecualikan (`tr.shift-divisi td:first-child { position: static }`) — sel `colspan` yang ikut membeku akan menutupi kolom di sebelahnya saat digeser.

Di **Inventaris Aset** urutan kolomnya ditukar: *Nama Barang* dulu, baru *Foto*. Membekukan kolom foto berarti yang menempel di layar adalah gambar 44px tanpa keterangan apa pun.

## Export PDF: sel panjang dibungkus, bukan ditumpuk (`js/core/pdf.js`)

**Gejala:** Export PDF Data Staff menghasilkan teks yang saling menimpa, makin parah pada baris yang alamat KTP-nya panjang.

**Penyebab.** `doc.text(teks, x, y, { maxWidth })` milik jsPDF memang membungkus teks — tapi baris kelanjutannya digambar **ke bawah** tanpa memberi tahu pemanggilnya. Tinggi baris di `exportTablePDF()` dipatok tetap 14pt, jadi sel dua-tiga baris menimpa baris staff berikutnya. Kolomnya benar, lebarnya benar; yang salah adalah asumsi bahwa satu baris data = satu baris teks.

**Perbaikan.** Teks dipecah lebih dulu dengan `doc.splitTextToSize()`, lalu **tinggi baris dihitung dari jumlah baris terbanyak** di baris itu (dibatasi `maxLines`, default 3, sisanya dipotong dengan `…`). Baris bergambar tetap ikut diperhitungkan seperti sebelumnya. Ditambah garis pemisah tipis antar baris, karena baris yang tingginya tidak seragam sulit diikuti mata tanpa garis.

`columns[].align` (`'right'` / `'center'`) sekarang benar-benar dipakai — sebelumnya didokumentasikan tapi diabaikan. Ditambah opsi `orientation`: **portrait** untuk daftar yang dicetak/dikirim apa adanya (Riwayat Kas), landscape tetap default untuk laporan berkolom banyak.

### Riwayat Kas (Staff App) → PDF portrait dengan foto nota

Kolom **Nota** berisi fotonya, bukan tulisan "Ada". Dua jebakan yang harus dihindari sekaligus:

- **jsPDF memuat gambar secara SINKRON.** Memberinya URL jaringan menghasilkan halaman kosong **tanpa error sama sekali**. Semua foto diubah ke data URL lebih dulu (`imageToDataUrl()`); yang gagal cukup jadi `-`, satu nota rusak tidak boleh membatalkan seluruh export.
- **Ukurannya harus diperkecil.** jsPDF menyimpan gambar apa adanya, jadi 30 nota dari kamera HP (2-4 MB masing-masing) menghasilkan PDF ratusan MB yang tidak bisa dibuka di HP — dan gejalanya bukan error, melainkan browser yang menggantung. Dicetak ~46×34 pt, jadi 220 px sudah lebih dari cukup.

Kompresinya dijalankan **berurutan**, bukan `Promise.all`: memproses 50 foto sekaligus membuat tab-nya membeku di HP kelas menengah. Signed URL-nya diambil sekali untuk semua (`getCashProofUrls()`) — satu permintaan per baris membuat sebagian tertunda lama, dan hasilnya PDF dengan sebagian foto hilang tanpa penjelasan.

Isi PDF diambil dari **entri yang sedang tampil**, bukan query ulang. Mengambil ulang saat export berisiko menghasilkan PDF yang isinya berbeda dari yang dilihat orangnya — dan perbedaan itu tidak akan pernah dia sadari.

Lebar kolom diuji tersendiri (`node tools/test-pdf-lebar.mjs`), karena kolom Nota adalah kolom **terakhir**: gambar yang lebih lebar dari kolomnya akan menembus tepi kertas, dan itu baru ketahuan setelah PDF-nya dibuka orang lain. Tanda minus panjang (−) diganti tanda hubung biasa: helvetica bawaan jsPDF tidak punya glyph-nya dan mencetaknya sebagai kotak.

**Data Staff** juga mendapat **Export .xlsx**. Definisi kolomnya satu (`KOLOM`) untuk kedua format: dua daftar terpisah berarti suatu hari salah satunya ketinggalan satu kolom, dan tidak ada yang sadar sampai ada yang membandingkan dua file. Di Excel sel kosong dibiarkan kosong, bukan diisi `-`, supaya filter dan hitungan tidak menghitungnya sebagai isi.

## Bug: kotak "No. Telp" terisi alamat email (Master User)

**Gejala:** di form Edit Staff, kotak bertuliskan *No. Telp* berisi alamat email.

**Penyebab.** Nilai awalnya dibaca dari `row.children[1].textContent` — dulu itu memang kolom Telp. Sejak kolom **Email** disisipkan di posisi kedua (migration `0049`), indeks itu menunjuk kolom yang salah. Formnya benar; isinya yang salah kolom.

**Perbaikan.** Nilai awal diambil dari atribut `data-*` pada tombol Edit, bukan dari urutan kolom tabel. Indeks DOM adalah bom waktu: ia hanya benar sampai ada yang menambah kolom, dan tidak ada satu pun tes yang gagal saat itu terjadi. Email login sekarang ditampilkan sebagai keterangan di atas form (tidak bisa diubah dari sini) supaya tidak ada lagi yang mengira kotak telepon adalah kotak email.

## Bug: mode OTP Tugas Luar tampak "tidak aktif" (migration `0064`)

Alur OTP-nya sendiri utuh: admin menerbitkan kode → staff memasukkannya saat mengaktifkan mode Tugas Luar → `redeem_exit_otp()` (SECURITY DEFINER) memvalidasi & menandai terpakai → id kode ikut tersimpan di baris presensi, dan policy insert presensi memeriksanya lagi di database. Yang bermasalah ada tiga hal di sekelilingnya:

1. **Admin outlet tidak bisa menerbitkan kode.** Policy `0006` hanya mengizinkan `is_bu_admin()`. Tombolnya tetap tampil, insert-nya ditolak RLS — bagi admin outlet fiturnya tampak mati. Padahal orang yang tahu si staff memang sedang keluar justru admin outletnya. `0064` menggantinya dengan `is_outlet_admin_in_bu()` (SECURITY DEFINER — subquery di dalam ekspresi policy ikut disaring RLS, jadi versi inline-nya akan selalu `false` untuk orang yang justru ingin diizinkan).
2. **"Simpan Mode" bisa berbohong.** `setExitTaskMode()` melakukan UPDATE tanpa `.select()`. PostgREST tidak menganggap penolakan RLS sebagai error, jadi UPDATE yang tidak menyentuh baris apa pun tetap balik sukses dan toast "Mode disimpan" muncul — sementara nilainya tidak berubah. Sekarang jumlah baris diperiksa dan pesannya jujur.
3. **Modenya mengikuti BU basis (★) staff**, bukan BU yang sedang dibuka admin di portal. Ini memang disengaja (presensi menempel pada orang, bukan pada BU aktif), tapi tidak pernah dikatakan di layar — admin mengaktifkan OTP di satu BU lalu heran kenapa stafnya tidak diminta kode. Sekarang ditulis di bawah pemilih modenya.

`created_by` kode OTP juga tidak pernah terisi sejak `0006`. Diisi lewat `DEFAULT auth.uid()`, bukan dititipkan ke client — jejak audit yang bisa diisi sembarang nilai oleh client lebih buruk daripada kolom kosong.

## Tampilan "sedang memuat" (`js/core/loading.js`)

Sebelumnya tiap halaman menulis `<p>Memuat...</p>` sendiri — **77 tempat** dengan gaya yang berbeda-beda. Selain tidak enak dilihat, teks polos itu punya masalah nyata: **ia tidak bergerak**. Layar yang diam tidak bisa dibedakan dari layar yang macet, jadi orang menekan tombolnya lagi — atau menutup aplikasi — justru saat datanya sedang dalam perjalanan.

Sekarang semuanya lewat `loadingHtml()`, dengan dua bentuk. Pilihannya bukan soal selera:

- **Kerangka (skeleton)** untuk area yang akan berubah jadi daftar atau tabel. Bentuknya sudah menyerupai hasil akhir, jadi tata letak tidak melompat saat data datang. Lebar tiap barisnya sengaja tidak seragam — kerangka yang semua barisnya sama panjang terbaca sebagai grafik, bukan sebagai "tulisan yang belum datang".
- **Pemutar (spinner)** untuk halaman penuh atau sesuatu yang bentuk akhirnya belum diketahui. Kerangka yang salah bentuk lebih mengganggu daripada tidak ada kerangka sama sekali.

`tombolSibuk(btn)` untuk proses di dalam tombol (mis. menyiapkan PDF): ia mengembalikan fungsi pemulih, jadi pemanggil tidak perlu menyimpan label aslinya sendiri — dan tidak akan lupa mengembalikannya.

**Animasinya berhenti kalau sistem meminta `prefers-reduced-motion`.** Gerakan berulang bisa memicu pusing pada sebagian orang, dan itu bukan harga yang pantas dibayar untuk sekadar terlihat manis. Indikatornya tetap terlihat, hanya tidak bergerak.

Semua blok memakai `role="status" aria-live="polite" aria-busy="true"` supaya pembaca layar ikut mengumumkannya — teks "Memuat..." yang lama tidak diumumkan sama sekali.

## Reminder clock in mengikuti jadwal shift

Untuk outlet yang **mengaktifkan modul Shift**, jam masuk reminder diambil dari **jadwal shift tiap staff hari itu** — `outlets.clock_in_time` tidak perlu diisi dan diabaikan. Outlet tanpa modul Shift tetap memakai jam tetap seperti sebelumnya. Query outletnya: `reminder_enabled = true` **dan** (`clock_in_time` terisi **atau** `shift_enabled`).

Yang ikut didapat gratis: staff yang dijadwalkan **Libur** tidak diingatkan sama sekali, dan staff shift sore tidak lagi diteror pukul 08:10 karena outletnya buka pagi.

**Konsekuensi yang harus disadari — semuanya nyata, bukan teoretis:**

1. **Tidak dijadwalkan = tidak diingatkan.** Reminder jadi bergantung pada admin yang rajin menyusun jadwal. Kalau jadwal minggu itu belum dibuat, seisi outlet tidak diingatkan — dan tidak ada satu pun tanda bahwa itu terjadi. Sebelumnya jam tetap selalu berbunyi apa pun keadaannya.
2. **Staff tanpa divisi tidak bisa dijadwalkan** (keputusan di `0059`), dan karena itu tidak akan pernah diingatkan di outlet ber-shift. Dua keputusan yang masing-masing masuk akal, tapi bertemu jadi lubang senyap.
3. **Jadwal diubah setelah reminder terkirim tidak menariknya kembali.** Dedupe-nya per (user, outlet, tanggal); begitu terkirim, mengubah shift orang itu tidak membatalkan apa pun.
4. **Shift lintas tengah malam hanya diingatkan sampai pukul 23:59.** Barisnya bertanggal hari mulai, jadi setelah lewat tengah malam ia tidak lagi ikut diperiksa.
5. **Presisi ikut irama cron** (`*/10`), jadi reminder bisa telat sampai ~10 menit dari ambangnya. Sama seperti mode jam tetap.

### Peringatan ke admin kalau jadwal besok kosong (`send-shift-gap-alerts`, migration `0067`)

Konsekuensi nomor 1 di atas ditutup dari sisi admin, bukan dengan jaring pengaman jam tetap. Sekali sehari sore hari (cron 17:00 WIB), tiap outlet ber-shift diperiksa: kalau **belum ada satu pun** baris jadwal untuk besok, adminnya diberi push.

**Satu baris jadwal sudah cukup untuk dianggap aman.** Kalau admin sudah mulai mengisi, dia jelas tidak lupa — yang dicari adalah outlet yang benar-benar kosong. Menegur orang yang sedang bekerja adalah cara tercepat membuat peringatan diabaikan.

**Siapa yang diberi tahu: berjenjang, dan berhenti di jenjang pertama yang berisi orang.**

1. **Admin outlet** outlet itu.
2. Kalau tidak ada → **admin BU** dari BU-nya.
3. Kalau tidak ada juga → **super admin**.

Mengirim ke semua admin BU sekaligus terdengar lebih aman, tapi hasilnya peringatan yang tidak jelas jadi tanggung jawab siapa — dan sesuatu yang menjadi tanggung jawab semua orang tidak dikerjakan siapa pun. Yang paling mungkin bertindak adalah admin outlet itu sendiri. Jenjang berikutnya hanya dipakai kalau jenjang sebelumnya kosong, supaya outlet tanpa admin sendiri tidak berakhir tanpa siapa pun yang tahu. Admin yang **nonaktif** tidak dihitung — dan kalau dia satu-satunya, peringatannya naik jenjang, bukan hilang.

Dedupe per (outlet, tanggal jadwal) lewat `shift_gap_alerts_sent`, dan **hanya ditandai kalau benar-benar ada push yang terkirim**. Kalau ditandai walau semua gagal, peringatannya hilang selamanya untuk tanggal itu — gagal senyap yang justru menutupi gagal senyap lain.

Punya `{"dry_run":true}`: menghitung dan melaporkan tanpa mengirim maupun menandai. Tanpa mode itu, satu-satunya cara menguji adalah dengan mengirim notifikasi ke orang sungguhan.

Jenjang penerimanya diuji tersendiri: `node tools/test-jenjang-admin.mjs` (8 kasus, termasuk admin outlet dari outlet lain, admin BU dari BU lain, dan admin nonaktif).

Yang **tidak** ditutup oleh ini: konsekuensi nomor 2 (staff tanpa divisi tidak bisa dijadwalkan sama sekali). Peringatan ini hanya melihat "ada jadwal atau tidak", bukan "semua orang sudah kebagian atau belum".

### Bug: ambang yang dibungkus modulo mengirim reminder 23 jam lebih awal

`addMinutes()` membungkus hasilnya dengan `% 1440`. Untuk shift yang mulai **23:50**, ambangnya jadi `"00:00"` — dan perbandingan `nowTime >= "00:00"` benar **sepanjang hari**. Akibatnya reminder terkirim pukul 00:0x, hampir 24 jam sebelum shift-nya, dan penerimanya cuma bingung kenapa disuruh absen tengah malam. Tidak ada error, tidak ada log yang aneh.

Sekarang ambangnya dihitung dalam **menit sejak tengah malam tanpa dibungkus**; nilai ≥ 1440 berarti reminder-nya jatuh di hari berikutnya, dan hari ini dilewati. Lebih baik tidak mengingatkan daripada mengingatkan di waktu yang salah. Diuji `node tools/test-ambang-reminder.mjs` (11 kasus, termasuk shift dekat tengah malam).

## Rekap Presensi: status keterlambatan & outlet basis

### Status terlambat mengikuti jadwal shift, dan disimpan sebagai POTRET

`evaluateLateness()` membandingkan jam clock in dengan **jam mulai shift orang itu hari itu**, bukan jam buka outlet, memakai **toleransi per BU** (`shift_settings.late_tolerance_minutes`). Lima kemungkinan: `ontime`, `tolerance`, `late`, `off_day`, `no_schedule`. Shift lintas tengah malam ditangani dengan menormalkan selisih ke ±12 jam, jadi clock in 00:05 untuk shift 23:00 terbaca +65 menit, bukan −1375.

Dua hal yang harus disadari:

1. **Hasilnya disimpan di baris presensi** (`late_status`, `late_minutes`, `shift_name`), tidak dihitung ulang saat rekap dibuka. Mengubah jadwal seseorang **setelah** dia clock in tidak mengubah penilaian yang sudah tercatat — dan itu memang disengaja: penilaian kehadiran harus mencerminkan aturan yang berlaku **saat itu**, bukan aturan yang diubah belakangan.
2. **Jadwal diambil dari OUTLET BASIS (★)**, bukan outlet tempat dia absen. Kalau outlet basisnya tidak memakai modul Shift, statusnya kosong dan kolom Shift menampilkan "–".

**Bug yang diperbaiki:** `getMyScheduleFor()` memakai `.maybeSingle()` tanpa menyaring outlet. Begitu seseorang punya dua baris jadwal di tanggal yang sama (dijadwalkan di dua outlet), PostgREST membalas error, error-nya ditelan `catch`, hasilnya `null` — dan orangnya dinilai **"Tanpa jadwal"**. Tidak ada pesan apa pun di layar; hanya penilaian yang salah. Sekarang disaring ke outlet basis dan memakai `limit(1)`: kalau toh masih ada lebih dari satu, lebih baik memakai salah satunya daripada menganggap dia tidak punya jadwal.

### Koreksi basis: apa yang ikut pindah, apa yang tidak

`koreksi_outlet_basis()` (0062) mengubah `nbm_outlet_id` **dan** `nbm_business_unit_id`. Akibatnya di Rekap Presensi — sebelum perbaikan ini — satu baris **berpindah BU tapi tidak berpindah outlet**: daftar barisnya disaring dengan `nbm_business_unit_id`, sementara kolom dan filter outletnya memakai `outlet_id` (lokasi absen). Satu layar memakai dua arti "outlet" sekaligus, tanpa satu pun keterangan.

Sekarang keduanya dinyatakan terpisah, karena **dua-duanya benar dan keduanya dibutuhkan**:

- **Kolom Outlet tetap menampilkan lokasi absen** — itu yang dibuktikan foto selfie dan koordinat geofence. Menggantinya dengan basis berarti membuang bukti fisik demi angka administratif.
- **Outlet basis ditulis di bawahnya dengan tanda ★** hanya kalau berbeda, plus ✎ dan catatan koreksinya sebagai tooltip.
- **Pemilih "Outlet yang dicari"**: *Lokasi absen* (bawaan) atau *Outlet basis (NBM)*. Mode basis memakai fallback ke `outlet_id` untuk baris lama yang belum punya basis — tanpa itu, presensi sebelum fitur basis ada akan hilang dari rekap.

Jawaban singkatnya untuk pertanyaan "apakah rekap presensi ikut berpindah setelah koreksi": **sekarang bisa, kalau kamu memintanya.** Bebannya (Rekap NBM) selalu ikut pindah; kehadirannya tetap tercatat di tempat dia benar-benar berdiri.

## Daily Activities: bukti kerja terlihat, dan bug yang menyembunyikannya

### Bug: staff hanya melihat pekerjaannya SENDIRI, jadi sesi dikerjakan dua kali (migration `0068`)

`checklist_runs_select_own` (0016) hanya membuka baris milik sendiri untuk staff biasa. Akibatnya bukan sekadar "tidak bisa lihat teman":

`getTodayDoneSessions()` menghitung sesi yang sudah selesai dengan membaca `checklist_runs` untuk outlet itu — tapi RLS memotongnya jadi "punya saya saja". Jadi sesi yang **sudah** dikerjakan rekannya tetap tampil **"Belum"** bagi staff lain, dan dia mengerjakannya lagi: dua run untuk sesi yang sama, dua set foto, tanpa satu pun pesan yang menjelaskan. Pekerjaannya bertambah, datanya kotor, dan tidak ada yang tahu kenapa.

Yang membuatnya makin janggal: **foto buktinya sudah boleh dilihat satu outlet sejak `0052`** (`checklist_photo_select` memakai `has_outlet_scope`). Jadi fotonya terbuka tapi catatan pekerjaannya tidak — dua policy untuk satu hal yang sama, dan yang lebih ketat yang menang.

`0068` menambahkan policy SELECT berbasis `has_outlet_scope()`. Daily Activities adalah pekerjaan **bersama** satu outlet, bukan catatan pribadi seperti pengajuan cuti. Hanya SELECT yang dibuka: melihat pekerjaan orang lain adalah transparansi, menyuntingnya hal yang sama sekali berbeda.

Kalau setelah menjalankan `0068` muncul sesi ganda di rekap, itu bukan bug baru — itu jejak bug lama yang akhirnya terlihat. Kartu sesinya menyebutkan hal itu apa adanya.

### Admin Portal — kolom Bukti di rekap

Kolom baru berisi **thumbnail foto per item**, maksimal 3 lalu sisanya sebagai `+N`; diketuk untuk membuka besar, dan tombol Detail tetap menampilkan seluruhnya. Kolom tabel bukan galeri — menampilkan sepuluh foto per baris membuat tabelnya tidak bisa dibaca sebagai tabel lagi.

Path fotonya ikut diambil di query yang sama (`checklist_run_items(photo_path)`), dan seluruh signed URL diambil **sekali** untuk satu halaman. 500 baris × 1 permintaan = 500 koneksi berbarengan; sebagian akan tertunda lama dan tabelnya tampak "sebagian fotonya rusak". Thumbnail yang diketuk membuat signed URL **baru**, bukan memakai yang di `<img>` — yang itu berumur 1 jam dan bisa sudah kedaluwarsa kalau halamannya dibiarkan terbuka.

### Staff App — kartu selesai bukan lagi kartu mati

Sebelumnya kartu sesi yang sudah beres di-`disabled`, jadi setelah semua sesi selesai halamannya cuma deretan kotak abu-abu: tidak ada cara melihat siapa yang mengerjakan, jam berapa, atau apa buktinya.

Sekarang kartunya jadi **pintu**, bukan batu nisan:

- Kartu selesai menampilkan **nama pengerja + jam**, dan diketuk membuka rincian: item apa saja yang dicentang, catatannya, dan foto tiap item (diketuk lagi untuk memperbesar).
- Ada **pemilih tanggal** (maksimal hari ini) untuk melihat hari-hari sebelumnya. Tanggal lampau bersifat **hanya lihat** — sesi yang tidak dikerjakan hari itu ditandai "Tidak dikerjakan" dan tidak bisa diisi surut.
- Kalau satu sesi punya lebih dari satu run, kartunya menampilkan yang pertama dan dialognya menampilkan semuanya, dengan keterangan di bawah grid.

Pendengar klik untuk foto di dalam dialog dipasang **sekali di level modul**, bukan tiap render — memasangnya tiap kali halaman dibuka membuat pendengarnya menumpuk, dan satu ketukan membuka tab yang sama berkali-kali. Pola bug yang sama pernah terjadi di Master User.

## Item aktivitas berbeda per sesi (migration `0069`)

Ceklis buka toko dan ceklis tutup toko memang beda pekerjaannya. Memaksa keduanya memakai daftar yang sama membuat staff mencentang seadanya — dan ceklis yang dicentang seadanya tidak membuktikan apa pun.

**Relasinya banyak-ke-banyak** (`checklist_session_items`), bukan kolom `session_id` di `checklist_items`. Item seperti "Cek stok" wajar muncul di sesi pagi **dan** malam; dengan satu kolom, item itu harus digandakan — dan dua item kembar berarti dua riwayat terpisah untuk satu pekerjaan yang sama.

### Aturan yang menentukan segalanya: "tanpa penugasan = berlaku di semua sesi"

Item yang tidak punya satu pun baris penugasan dianggap berlaku untuk semua sesi. Itu **persis perilaku sebelum `0069`**, jadi seluruh data lama tetap bekerja tanpa satu baris pun dipindahkan. Penugasan menambah kejelasan, bukan menjadi syarat baru yang mendadak mengosongkan ceklis orang.

Konsekuensinya harus disebut di layar, dan memang disebut di kolom penjelas tab Item: **begitu sebuah item ditugaskan ke satu sesi, ia berhenti muncul di sesi lain.** Aturan implisit yang tidak dijelaskan adalah cara tercepat membuat admin mengira itemnya hilang.

Aturan ini dikunci `node tools/test-item-per-sesi.mjs` (7 kasus) — kalau tergeser tanpa sengaja, ceklis orang akan kosong, dan gejalanya bukan error melainkan staff yang mengira pekerjaannya tidak perlu dilakukan.

### Yang berubah di layar

- **Admin → tab Item**: kolom **Sesi** (badge nama sesi, atau "Semua sesi") + tombol **Sesi** untuk mengaturnya. Dialognya memakai deretan **checkbox**, bukan `<select multiple>`: di HP, memilih dua opsi di select-multiple butuh menahan tombol yang tidak ada di papan ketik sentuh.
- **Staff App**: item dimuat **saat sesi dibuka**, bukan sekali di awal. Memuatnya di depan berarti sesi kedua menampilkan item sesi pertama — salah tanpa tanda apa pun. Sesi yang belum punya item menampilkan penjelasan + jalan keluarnya, bukan form kosong.

Kalau daftar penugasan gagal dibaca, item ditampilkan **semua**, bukan kosong: ceklis yang tiba-tiba kosong membuat staff mengira pekerjaannya tidak perlu; ceklis yang kepanjangan hanya merepotkan.

## Bug: "wajib foto" ternyata hanya kebiasaan, bukan aturan (migration `0070`)

**Pertanyaannya:** bisakah staff mengirim aktivitas tanpa foto bukti? **Bisa.**

Sejak `0052`, aturan "setiap item yang dicentang harus ada fotonya" hanya hidup di **satu** tempat: pemeriksaan di halaman staff sebelum tombol Kirim. `submitChecklistRun()` menerima `checked: true, photo_path: null` tanpa berkomentar, dan tabelnya tidak punya batasan apa pun.

Artinya itu bukan aturan, melainkan kebiasaan. Siapa pun yang memanggil API langsung — atau versi halaman lama yang masih tersimpan di cache HP seseorang — bisa mengirim ceklis tanpa satu pun bukti, dan hasilnya masuk ke rekap **terlihat sama sahnya** dengan yang lain. Yang paling merugikan bukan kebocorannya, melainkan kepercayaan pada rekap yang ternyata tidak sekuat yang dikira.

Sekarang ditegakkan di **tiga lapis**: halaman staff (supaya salahnya ketahuan sebelum apa pun terkirim), `submitChecklistRun()`, dan `CHECK` constraint di database. Pemeriksaan di service dilakukan **sebelum** run dibuat — kalau ditolak belakangan, run-nya sudah terlanjur lahir dan `unique (outlet_id, session_id, run_date)` akan menolak percobaan ulang hari itu, jadi staff terjebak sampai besok.

Constraint-nya `NOT VALID`: hanya untuk baris **baru**. Run sebelum `0052` memang belum punya foto per item sama sekali, dan memvalidasi mundur akan menggagalkan migration hanya karena sejarah. Riwayat pekerjaan justru yang paling tidak boleh diubah belakangan.

### Dan soal item yang "tidak muncul foto dan aksinya"

Sebagian besar bukan pelanggaran — itu item yang **tidak dicentang**, yang wajar tidak berfoto. Tapi keduanya dulu ditampilkan sama: kotak abu-abu bertuliskan "tanpa foto". Dua hal yang artinya berbeda jauh dijadikan satu tampilan, sehingga yang benar-benar bermasalah tenggelam di antara yang wajar.

Sekarang dibedakan di rekap admin maupun di Staff App:

- **"tidak dikerjakan"** (abu-abu) — item tidak dicentang.
- **"tanpa bukti"** (merah) — dicentang tapi tidak ada fotonya. Setelah `0070` ini hanya mungkin berasal dari data lama, dan detail rekap menyebutkannya di atas daftar.

## Bug: satu item mengunci seluruh sesi seharian (migration `0071`)

**Gejalanya:** staff mengerjakan 1 dari 15 item lalu menekan Kirim. Kartunya berubah jadi "✅ Selesai", dan 14 item sisanya **tidak bisa diisi oleh siapa pun sampai besok**.

**Penyebabnya gabungan dua keputusan yang masing-masing masuk akal:** `checklist_runs` punya `unique (outlet_id, session_id, run_date)` — satu sesi satu run per hari — sementara halaman staff hanya menuntut "centang minimal satu item". Tidak ada error, tidak ada peringatan; rekapnya bahkan menyatakan sesi itu beres. Laporan yang salah tapi terlihat rapi adalah bentuk kegagalan yang paling mahal.

**Perbaikannya mengubah arti `checklist_runs`:** ia berhenti berarti "sekali kerja" dan menjadi **wadah** untuk satu sesi pada satu hari. Yang mencatat pekerjaan adalah barisnya di `checklist_run_items`, dan tiap baris kini membawa `done_by` + `done_at` sendiri.

- Kartu sesi menampilkan **kemajuan** (`3/15 item`) dengan tiga keadaan, bukan dua: 🧹 belum · ⏳ sebagian · ✅ tuntas. "Ada run" tidak lagi sama dengan "selesai".
- Sesi yang belum tuntas bisa **dilanjutkan**; item yang sudah punya bukti dikunci dan tidak ditampilkan lagi di form.
- **Rekan satu outlet boleh melanjutkan.** Pergantian shift adalah hal biasa, dan tiap item tetap tercatat atas nama pengerjanya masing-masing — bukan atas nama orang pertama yang kebetulan menekan Kirim.
- `unique (run_id, item_id)` membuat item yang sudah berbukti tidak bisa ditimpa diam-diam: penolakannya berupa error yang terlihat, bukan bukti yang tergantikan tanpa jejak.
- Policy baru hanya membuka **INSERT**. Mengubah & menghapus tetap milik pembuatnya dan admin outlet — melanjutkan pekerjaan orang lain itu wajar, menyunting buktinya sama sekali bukan hal yang sama.

### Yang nyaris membatalkan seluruh perbaikan ini

`submitChecklistRun()` dulu juga menyimpan baris untuk item yang **tidak** dicentang. Sekilas rapi — tapi artinya setelah pengiriman pertama semua item sudah "punya baris", sehingga sesi yang baru terisi 1 dari 15 akan tetap terhitung tuntas. Fitur melanjutkan yang baru dibuat akan langsung mati.

Sekarang hanya item yang **dikerjakan** yang dicatat, dan artinya jadi tegas: ada baris = dikerjakan dan ada buktinya; tidak ada baris = belum dikerjakan, masih bisa dilanjutkan hari itu.

### Dan perbaikan itu masih meleset untuk data lama (migration `0072`)

Aturan `0071` — "ada baris = item itu sudah dikerjakan" — benar untuk data **baru**, karena sejak `0071` hanya item yang dikerjakan yang dicatat. Tapi data **lama** menyimpan baris untuk semua item, termasuk yang tidak dicentang. Jadi sesi yang benar-benar baru terisi 1 dari 6 punya 6 baris, terbaca "6 dari 6", tuntas — dan kartunya mati lagi.

Perbaikan `0071` tidak salah; asumsinya yang salah, yaitu bahwa semua data mengikuti bentuk baru. Ini jenis kesalahan yang paling mudah lolos: **diuji dengan data yang dibuat setelah perbaikannya**.

Dua hal yang diperbaiki:

1. **Kemajuan hanya menghitung baris `checked = true`**, bukan semua baris.
2. **Baris lama yang `checked = false` boleh dilanjutkan** — dengan `UPDATE`, bukan `INSERT`, karena `uq_checklist_run_item` menolak pasangan (run, item) yang sama. Policy `0072` mengizinkannya dengan satu syarat keras di klausa `using`: **hanya baris yang belum selesai**. Item yang sudah berbukti tidak akan pernah cocok dengan policy itu, jadi buktinya aman dari penimpaan.

### Pengerjaan menempel pada ITEM, bukan pada sesi

Nama di tingkat sesi (`checklist_runs.user_id`) hanya menjawab "siapa yang **memulai**". Begitu sesi boleh dilanjutkan rekan satu outlet, nama itu berhenti menjawab "siapa yang mengerjakan pekerjaan ini" — dan menisbahkan pekerjaan orang lain kepada siapa pun yang kebetulan menekan Kirim lebih dulu.

Karena itu `checklist_run_items` membawa `done_by` + `done_at` sendiri, dan ditampilkan **per baris item** di tiga tempat: form lanjutan, dialog rincian Staff App, dan detail rekap admin. Kolom "Oleh" di tabel rekap diberi keterangan *memulai sesi*, supaya tidak dibaca sebagai "yang mengerjakan semuanya".

Di **form lanjutan**, item yang sudah dikerjakan **tetap ditampilkan** — tercentang, dengan fotonya, nama pengerja, dan jamnya — dalam keadaan terkunci. Menyembunyikannya membuat orang yang melanjutkan tidak tahu apa yang sudah beres, dan harus menebak dari ingatan.

**`done_at` sengaja boleh NULL, tanpa default.** Godaannya menulis `not null default now()` — tapi baris yang sudah ada akan ikut terisi jam *migration dijalankan*, bukan jam pekerjaannya. Layar lalu menampilkan "Kebersihan Kitchen · 03.14" dengan penuh percaya diri untuk pekerjaan yang dilakukan pagi kemarin. Jam yang salah tapi terlihat pasti lebih menyesatkan daripada jam yang kosong: tidak ada yang akan curiga pada angka yang tampil rapi. Yang NULL ditampilkan sebagai nama saja, tanpa jam.

### Item yang sudah dikerjakan tetap terlihat di ceklisnya

Versi sebelumnya menghilangkan item begitu terkirim. Sekilas masuk akal — yang tersisa memang yang perlu dikerjakan — tapi itu membuang satu-satunya tempat staff bisa melihat **apa yang sudah beres**, padahal itu pertanyaan yang paling sering muncul di tengah shift. Sekarang seluruh item selalu ditampilkan dalam satu layar: yang selesai sebagai kartu berisi foto, nama pengerja, dan jamnya; yang belum sebagai isian.

Kartu sesi juga **selalu** membuka layar ini, termasuk saat sudah tuntas. Dialog rincian hanya dipakai untuk hari lampau yang kebetulan punya lebih dari satu run.

Setelah mengirim, layar **tetap di sesi itu** — yang ingin dilihat orang setelah menekan Kirim adalah hasilnya dan apa yang masih tersisa, bukan kembali ke daftar sesi.

### Staff boleh memperbaiki & menghapus pekerjaannya sendiri (migration `0073`)

Salah foto, salah item, foto buram — semuanya terjadi, dan sebelum ini satu-satunya jalan keluar adalah membiarkannya. Bukti salah yang tidak bisa dibetulkan bukan bukti yang lebih kuat; ia hanya membuat orang berhenti menganggap serius seluruh ceklisnya.

Dua batas yang membuatnya tetap layak disebut bukti, ditegakkan di **policy**, bukan hanya di tombol:

1. **Hanya item yang dia sendiri kerjakan** (`done_by = auth.uid()`). Memperbaiki pekerjaan orang lain bukan koreksi, itu penyuntingan.
2. **Hanya pada hari yang sama.** Bukti kemarin yang masih bisa diubah hari ini sama saja dengan tidak ada bukti — dan justru periode lampau itulah yang dibaca saat audit.

Admin outlet tetap bisa membereskan apa pun di outletnya kapan pun. Itu yang membuat batas "hari ini" aman: kesalahan yang ketahuan terlambat tetap ada yang bisa membetulkan, hanya saja lewat orang yang memang bertanggung jawab.

**Yang dicabut:** policy `checklist_run_items_all_own` (0016) memberi pemilik **run** kuasa penuh atas semua baris di dalamnya. Sejak `0071` satu run bisa berisi pekerjaan beberapa orang — jadi policy itu berarti siapa pun yang kebetulan memulai sesi boleh menyunting dan menghapus bukti rekan-rekannya. Diganti izin per-baris yang lebih sempit.

Menghapus baris juga menghapus fotonya, dan **barisnya dihapus lebih dulu**: kalau dibalik dan penghapusan baris ditolak, yang tersisa adalah baris yang menunjuk foto yang sudah tidak ada — "bukti" berupa gambar rusak, yang lebih buruk daripada tidak ada apa-apa. Policy Storage juga ditambah agar pengunggah bisa menghapus filenya sendiri; tanpa itu setiap penghapusan meninggalkan file yatim yang hanya bisa dibersihkan admin.

Dikunci `node tools/test-kemajuan-sesi.mjs` (11 kasus, termasuk data lama sebelum `0071` dan hari lampau yang tidak boleh diisi surut).

## Shift lintas tengah malam: clock out esok pagi

**Kasus:** clock in 6 Agustus 22:00, clock out 7 Agustus 07:00. **Satu hari kerja**, dan tanpa perlu jadwal shift diatur.

### Yang sudah benar sejak awal

Perhitungannya mengikat hari kerja ke tanggal **clock in**, bukan clock out. Jadi shift itu tercatat sebagai **satu** hari di tanggal 6 — bukan dua, bukan nol. Lembur pun dihitung dari selisih sejak clock in (`minutesSinceClockInMidnight`), yang memang menangani pergantian hari.

Jadwal shift **tidak wajib**. Tanpa jadwal, statusnya hanya kosong (kolom Shift menampilkan "–") dan tidak ada penilaian terlambat — presensinya sendiri tetap tercatat utuh. Jadwal hanya menentukan Tepat waktu / Toleransi / Terlambat.

### Yang rusak, dan sekarang diperbaiki

Halaman presensi hanya memakai `getMyTodaySession()` — yang bertanya *"apa saya clock in HARI INI"*. Pada 7 Agustus pukul 07:00 jawabannya **tidak**, karena clock in-nya tanggal 6. Akibatnya:

- Tombol **Clock Out tidak pernah muncul**. Orangnya tidak punya cara menutup shiftnya.
- Ia malah bisa **clock in lagi**, sementara baris tanggal 6 menggantung tanpa jam pulang — dan baris tanpa `clock_out_at` **tidak dihitung NBM sama sekali**. Yang bersangkutan baru sadar saat gajian.

`getMyOpenSession()` sebenarnya sudah ada di service sejak lama, tapi **tidak pernah dipanggil**. Sekarang dipakai, dan sesi terbuka lintas hari didahulukan.

**Batas 18 jam.** Tanpa batas, satu kali lupa clock out akan membuat aplikasi terus menampilkan "sedang bekerja" dan **memblokir presensi berhari-hari**. Shift yang benar-benar berjalan lebih dari 18 jam tidak ada; yang lewat dari itu hampir pasti lupa clock out.

Tapi yang lewat batas juga tidak boleh didiamkan — baris menggantung yang tidak pernah disebut akan diam-diam hilang dari NBM. Jadi ia ditampilkan sebagai **peringatan terpisah** di atas kartu presensi, menyebut tanggal dan outletnya, sambil menegaskan bahwa presensi hari ini tetap bisa berjalan.

Kartu "sedang bekerja" juga menyebut **tanggal** kalau clock in-nya bukan hari ini — "sejak 22.00" pada pukul 7 pagi terbaca seperti kekeliruan tanpa itu.

Dikunci `node tools/test-shift-lintas-hari.mjs` (8 kasus, termasuk tepat di batas 18 jam, dan shift malam berikutnya di hari yang sama setelah menutup shift semalam).

## Bug: "Tanpa jadwal" padahal jadwalnya ada (migration `0074`)

Tiga sebab berbeda, dan ketiganya menghasilkan tampilan yang sama persis.

### 1. Statusnya POTRET — jadwal yang dibuat belakangan tidak pernah menyusul

`late_status` dihitung sekali saat clock in, lalu disimpan. Itu keputusan yang benar: penilaian kehadiran harus memakai aturan yang berlaku **saat itu**, bukan aturan yang diubah belakangan.

Tapi akibatnya tidak pernah disebut di mana pun: kalau admin baru menyusun jadwal **setelah** orangnya clock in, baris itu tetap "Tanpa jadwal" selamanya. Admin lalu membuka Jadwal Shift, melihat jadwalnya ada, dan menyimpulkan aplikasinya salah. Yang salah bukan aplikasinya — yang tidak ada adalah **caranya memperbaiki**.

Sekarang ada tombol **↻** di kolom Shift, hanya pada baris yang memang belum pernah dinilai. RPC `hitung_ulang_status_shift()` menolak menyentuh baris berstatus `late`/`ontime`/`tolerance`/`off_day` kecuali dipaksa lewat parameter — penilaian yang sudah terjadi bukan sesuatu yang pantas berubah dengan satu ketukan.

### 2. Penyaring outlet yang saya tambahkan sendiri, dan salah

Saat memperbaiki bug `.maybeSingle()` di `getMyScheduleFor()`, saya menambahkan `.eq('outlet_id', outletBasis)`. Kelihatan lebih tepat. Akibatnya: orang yang **dijadwalkan membantu di outlet lain** jadi dianggap tidak punya jadwal sama sekali.

Menolak jadwal yang nyata-nyata ada hanya karena outletnya berbeda jauh lebih merugikan daripada memakai baris yang kurang tepat. Sekarang semua jadwal orang itu pada tanggal tersebut diambil, lalu outlet basis **diutamakan** — bukan disaring.

### 3. Modul Shift tidak aktif di outlet BASIS-nya

`shiftOutletActive` dibaca dari `baseOutlet.shift_enabled`. Kalau seseorang dijadwalkan di outlet yang memakai Shift tapi outlet **basis (★)** miliknya tidak mengaktifkan modul itu, statusnya kosong sama sekali (kolom Shift jadi "–", bukan "Tanpa jadwal"). Ini bukan bug, tapi perlu diketahui saat menelusuri.

### Dan perbaikannya sendiri gagal karena kolom yang tidak ada

Versi pertama `0074` (dan `getMyScheduleFor()`) mengurutkan jadwal dengan `created_at`. **`shift_schedules` tidak punya kolom itu** — yang ada `updated_at`. Hampir semua tabel lain di repo ini punya `created_at`, jadi jari mengetiknya begitu saja tanpa diperiksa ke skema.

Di SQL, akibatnya terlihat: *"column ss.created_at does not exist"*. Di JS jauh lebih buruk — PostgREST membalas error, error-nya ditelan `catch`, hasilnya `null`, dan orangnya dicap **"Tanpa jadwal"**. Perbaikan untuk bug "Tanpa jadwal" menghasilkan bug "Tanpa jadwal" yang baru, lewat jalur yang sama sekali berbeda.

Karena kelas kesalahan ini akan terulang, sekarang dijaga `node tools/audit-kolom-tabel.cjs`: skema dibaca langsung dari `supabase/migrations` (create table + alter table add/drop column), lalu setiap `.eq()`, `.order()`, `.gte()` dan sejenisnya di `js/` dicocokkan ke tabelnya. 312 pemakaian kolom terhadap 62 tabel.

Audit itu sendiri sempat salah: versi pertamanya memakai spasi literal antar kata, sehingga `alter table` yang ditulis berbaris-baris — bentuk yang justru paling sering dipakai di repo ini — terlewat seluruhnya. Audit yang melewatkan bentuk yang paling umum lebih berbahaya daripada tidak ada audit: ia memberi rasa aman palsu. Sekarang diuji dengan sengaja menyalahkan satu kolom lalu memastikan auditnya benar-benar menolak.

### Sekalian: koreksi presensi yang berbohong

`correctAttendanceRecord()` melakukan UPDATE tanpa `.select()`. Penolakan RLS tidak menghasilkan error — hanya 0 baris — jadi admin yang bukan admin outlet presensi itu melihat "koreksi tersimpan" untuk perubahan yang tidak pernah terjadi. Sudah diperiksa.

## Item aktivitas bisa berlaku di BEBERAPA outlet (migration `0076`)

Sebelumnya hanya ada dua kemungkinan: seluruh outlet BU, atau satu outlet. Kenyataannya ada di antaranya — "Serpong dan Sentul, tapi Central Kitchen tidak". Satu-satunya jalan sebelum ini adalah menggandakan itemnya, dan dua item bernama sama dengan riwayat terpisah membuat rekapnya tidak bisa dijumlahkan tanpa tahu sejarah penggandaannya.

### `outlet_id` tetap berarti "dikelola siapa", bukan sekadar "berlaku di mana"

Ini yang menentukan bentuknya. Kolom `outlet_id` dipakai policy `checklist_items_modify` (0054) untuk memutuskan apakah admin outlet boleh menyunting — mengubah artinya akan diam-diam melepas kendali itu. Jadi:

| Pilihan | `outlet_id` | Tabel `checklist_item_outlets` | Yang mengelola |
|---|---|---|---|
| Semua outlet BU | NULL | kosong | admin BU |
| **1 outlet** | outlet itu | kosong | **admin outlet itu** |
| **>1 outlet** | NULL | satu baris per outlet | **admin BU** |

Yang >1 outlet sengaja jadi milik BU: item yang menyentuh beberapa outlet bukan lagi urusan satu outlet saja. Membiarkannya dimiliki salah satu berarti admin outlet itu bisa mengubah pekerjaan outlet lain — dari layar yang tidak pernah menyebut outlet lain itu. Policy `cio_write` juga hanya diberikan ke admin BU, dan menuntut outlet tujuannya berada di BU yang sama.

**Data lama tidak perlu dipindahkan sama sekali.** Tanpa baris di tabel daftar, aturannya persis seperti sebelum `0076`. Diuji `node tools/test-cakupan-item.mjs` (12 kasus) — kasus "data lama tanpa daftar" ada di dalamnya, karena kalau aturan itu tergeser ceklis outlet mendadak kosong, dan gejalanya bukan error melainkan staff yang mengira tidak ada yang perlu dikerjakan.

Di layar: satu pemilih mode (*Semua outlet BU* / *Outlet tertentu*) plus centang per outlet. Modenya eksplisit, bukan "kalau tidak ada yang dicentang berarti semua" — aturan tersirat semacam itu sudah cukup sekali dipakai di penugasan sesi, dan menambahnya lagi hanya memperbanyak hal yang harus diingat orang.

## Cakupan item & sesi Daily Activities kini bisa dipindah

Sebelumnya "Berlaku di" hanya bisa dipilih **saat membuat**. Alasannya masuk akal — memindahkan item BU jadi milik satu outlet mengubah ceklis outlet lain — tapi jalan keluarnya salah: yang dibutuhkan **peringatan**, bukan larangan.

Melarangnya memaksa admin membuat item kembar lalu menonaktifkan yang lama. Dua item bernama sama dengan riwayat pengerjaan terpisah jauh lebih membingungkan daripada satu item yang cakupannya pernah berubah — dan rekapnya jadi tidak bisa dijumlahkan tanpa tahu sejarah itu.

Sekarang bisa diubah saat mengedit, dengan konfirmasi yang menyebut **dari mana ke mana** dan apa akibatnya. Berlaku untuk item maupun sesi.

**Siapa yang boleh — tidak berubah, dan memang sudah benar sejak `0054`.** Policy `checklist_items_modify` menguji baris **lama** lewat `using` dan baris **baru** lewat `with check`. Jadi admin outlet tidak bisa mengambil item BU jadi miliknya (gagal di `using`), maupun melepas itemnya jadi milik seluruh BU (gagal di `with check`). Yang bisa memindahkan hanya admin BU. Database-nya sudah siap sejak awal; hanya UI-nya yang menutup.

**Riwayat pengerjaan tidak ikut berubah.** `checklist_run_items` menunjuk item lewat id, jadi bukti yang sudah tercatat tetap utuh apa pun cakupan barunya. Yang berubah hanya ceklis mulai sesi berikutnya.

Satu pembersihan ikut dilakukan: penugasan sesi (`0069`) yang menunjuk sesi milik **outlet lain** dihapus saat cakupan menyempit. Itemnya toh tidak akan muncul di sana lagi — badge yang menyebut sesi yang tidak mungkin terjadi hanya menyesatkan pembacanya.

## Tombol Back perangkat (`js/core/navigasi.js`)

**Sebelum ini aplikasi tidak pernah menyentuh History API sama sekali.** Akibatnya menekan Back di HP — gerakan paling refleks yang ada — **keluar dari aplikasi**: di PWA terpasang ia menutup aplikasinya, di browser melompat ke situs sebelumnya. Yang sedang diisi hilang, tanpa konfirmasi apa pun.

Sekarang setiap kali orang "masuk lebih dalam", satu **lapis** didorong bersama satu entri history:

- **Modul → Back → Beranda** (Staff App) / **Dashboard** (Admin Portal).
- **Dialog → Back → dialog tertutup**, tetap di modul. Back saat dialog terbuka secara naluri berarti "batal"; sebelumnya justru melempar orangnya keluar.
- **Beranda → Back → keluar aplikasi.** Itu memang yang diharapkan pengguna Android, jadi tidak dihalangi.

Satu jebakan yang harus ditangani: kalau dialog ditutup lewat tombol Batal, lapisnya **wajib dilepas** — kalau tidak, ia jadi lapis hantu dan Back berikutnya "tidak melakukan apa-apa", yang membuat orang mengira aplikasinya menggantung. Sebaliknya, kalau penutupan datang **dari** Back, entri history-nya sudah dikonsumsi browser; memanggil pelepas lagi akan memundurkan satu langkah tambahan dan justru melempar orangnya keluar modul. Kedua arah itu diuji `node tools/test-navigasi-back.mjs` (9 kasus).

### Dua perbaikan kecil yang ikut dikerjakan

- **Toast kesalahan bertahan 7 detik**, bukan 3,4. Cukup untuk "Tersimpan", tidak cukup untuk "Koreksi tidak tersimpan — kamu bukan admin outlet presensi ini." Pesan yang hilang sebelum selesai dibaca sama saja dengan tidak pernah ada — dan justru pesan kesalahan yang paling perlu sampai.
- **Buka modul selalu mulai dari atas layar.** Tanpa itu, membuka modul setelah menggulir jauh menampilkan layar yang tampak kosong, dan orangnya mengira modulnya belum jadi.

## Tombol aksi kebal ketukan ganda (`sekaliJalan`)

Di dapur dan gudang, sinyal satu bar itu biasa. Tombol yang ditekan tidak memberi tanda apa pun selama beberapa detik, lalu orang menekannya lagi — refleks yang sepenuhnya wajar. Untuk tombol "Kirim", itu berarti **dua transaksi kas**, atau dua baris presensi. Kerugiannya bukan tampilan, melainkan data yang salah dan sulit ditelusuri kemudian.

`node tools/audit-klik-ganda.cjs` menemukan **44 tombol** seperti itu: handler klik `async` yang berisi `await` dan memanggil operasi pengubah data, tanpa satu pun penguncian. Semuanya kini dibungkus `sekaliJalan()`.

Yang dicari audit itu sengaja disempitkan ke aksi yang **mengubah** data. Tombol yang hanya membaca — filter, muat ulang, buka foto — boleh saja ditekan dua kali; hasilnya sama, dan menguncinya hanya membuat aplikasi terasa lamban.

Tombolnya dipulihkan di `finally`, **termasuk saat handler melempar error**. Tombol yang mati permanen setelah satu kegagalan jaringan memaksa orang memuat ulang halaman — kehilangan yang lebih besar daripada masalah yang sedang dicegah.

### Sub-halaman punya lapisnya sendiri

Versi pertama hanya memberi lapis pada **modul**, jadi Back dari form di tengah modul melompat langsung ke Beranda. Orangnya lalu harus masuk lagi ke modul yang sama hanya untuk kembali ke daftar yang tadi ditinggalkan — hukuman untuk gerakan yang maksudnya cuma "batal".

`dorongSubHalaman()` menutup itu: layar yang digambar **di tempat** (bukan dialog) — form sesi Daily Activities, form Tambah Staff — mendaftarkan lapisnya sendiri. Urutannya jadi wajar: **form → daftar modul → Beranda → keluar**.

Jebakannya sama dengan dialog, dan dua arah: tombol "← Kembali" harus membuang lapisnya sendiri (kalau tidak, Back berikutnya terasa tidak melakukan apa-apa), sementara penutupan yang datang *dari* Back tidak boleh membuangnya lagi (entri history-nya sudah dipakai browser).

## Konfirmasi sebelum meninggalkan isian yang belum tersimpan

Back dari modul dulu langsung membuang isian tanpa bertanya. Aman untuk layar baca, mahal untuk form panjang seperti Inventaris Aset atau Tambah Staff.

Pelacakannya sengaja **tidak** didaftarkan per halaman. Kalau tiap modul harus mendaftar sendiri, satu modul yang lupa akan diam-diam kehilangan perlindungan ini — dan justru modul yang jarang disentuh yang paling mudah terlupakan. Jadi: satu pendengar `input` di `document`, menyala kalau peristiwanya berasal dari `#module-content` dan bukan dari dalam dialog (dialog punya lapisnya sendiri, dan Back di sana memang berarti batal).

Tandanya dimatikan saat modul dibuka dan saat muncul **toast sukses** — satu-satunya isyarat "tersimpan" yang dipakai seragam di aplikasi ini.

**Ini heuristik, dan kesalahannya sengaja diarahkan ke satu sisi.** Ia bisa bertanya padahal tidak perlu (orang mengetik lalu menghapusnya lagi), tapi jarang diam padahal seharusnya bertanya. Untuk sebuah konfirmasi, pertanyaan berlebih hanya mengganggu; isian yang hilang tidak bisa dibatalkan.

Bagian tersulitnya ada di `popstate`: browser **sudah** memundurkan history sebelum kita sempat bertanya. Jadi entri itu didorong kembali **secara sinkron** sebelum dialognya muncul — kalau ditunda sampai jawaban datang, posisi history bergeser dan Back berikutnya melompati satu lapis. Saat orangnya memilih "Tinggalkan", `history.back()` dipanggil dengan penanda `abaikanSekali` supaya popstate yang dihasilkannya tidak ikut memakan lapis berikutnya.

Dikunci `node tools/test-navigasi-back.mjs` (14 kasus, gabungan lapis Back dan penjaga isian).

## Posisi gulir dipertahankan setelah aksi

Hampir semua aksi diakhiri dengan menggambar ulang seluruh daftar, dan menggambar ulang melempar layar kembali ke atas. Untuk admin yang sedang menyunting baris ke-40 di Rekap Presensi, itu berarti menggulir turun lagi setiap kali menyimpan satu koreksi — friksi kecil yang berulang puluhan kali dalam satu duduk.

Diselesaikan di `sekaliJalan()`, bukan di tiap halaman: seluruh aksi pengubah data sudah lewat sana, jadi satu tempat menutup semuanya sekaligus.

Dua hal yang membuatnya tidak berbalik jadi gangguan baru:

- **Dua frame, bukan satu.** Frame pertama biasanya baru menyisipkan HTML-nya; tingginya belum final. Memulihkan terlalu cepat menghasilkan lompatan yang justru lebih mengganggu daripada tidak dipulihkan sama sekali.
- **Dijepit ke tinggi halaman yang BARU.** Kalau daftarnya memendek — misalnya satu baris dihapus — memaksa posisi lama hanya menampilkan ruang kosong.

Posisi di bawah 100 px tidak dipulihkan: di sana orangnya praktis masih di atas, dan memaksa gulir malah terasa seperti halaman yang bergerak sendiri.

## Penanda "sedang offline" (`js/core/koneksi.js`)

PWA ini dipakai di dapur, gudang, dan halaman parkir. Sinyal hilang itu wajar — tapi sebelum ini tidak ada satu pun tanda. Yang muncul cuma tombol yang gagal dengan pesan teknis, dan orangnya menyimpulkan aplikasinya rusak lalu menekan tombol yang sama berkali-kali.

**`navigator.onLine` tidak cukup, dan tidak dijadikan sumber kebenaran.** Nilainya berarti "ada antarmuka jaringan", bukan "internet bisa dipakai" — HP yang tersambung wifi tanpa login tetap melaporkan `true`. Jadi tandanya juga dinyalakan oleh **kegagalan fetch yang sebenarnya**, lewat `fetch` khusus yang dipasang di klien Supabase. Itu satu-satunya bukti yang tidak bisa dibantah, dan semua permintaan aplikasi lewat sana.

Yang membedakannya dari penanda naif: **balasan 403 atau 500 justru MELEPAS tanda offline.** Server yang membalas apa pun adalah server yang terjangkau. Penanda offline yang menyala saat masalahnya sebenarnya izin akan membuat orang mencari sinyal selama sepuluh menit untuk masalah yang tidak ada hubungannya dengan sinyal.

Peristiwa `offline` bawaan browser tetap dipakai karena bereaksi seketika saat mode pesawat dinyalakan. Tapi peristiwa `online` **tidak** dipercaya untuk melepas tanda — tersambungnya antarmuka bukan jaminan servernya bisa dihubungi. Yang melepas hanya permintaan yang sungguh berhasil.

Bilahnya ditempel di **atas** layar, bukan bawah: yang di bawah tertutup papan ketik saat orang sedang mengisi form — persis saat kabar ini paling dibutuhkan. Saat koneksi pulih, kabarnya ditampilkan sebentar lalu hilang sendiri; kalau langsung dihilangkan, orang yang sempat melihat peringatannya tidak pernah tahu keadaannya sudah beres.

Dikunci `node tools/test-koneksi.mjs` (7 kasus, termasuk 403 dan 500 yang tidak boleh dianggap offline).

## Reservasi: jam bebas & Syarat/Ketentuan (migration `0077`)

### Jam bebas — yang berbahaya bukan jamnya, tapi kuotanya

Kolomnya sudah `time`, jadi 18:15 sebenarnya selalu bisa disimpan; yang membatasi cuma daftar pilihan di layar. Tapi melepasnya begitu saja akan **mematahkan kuota tanpa satu pun error**: `reservation_slot_usage()` menghitung dengan `reserve_time = p_time`, sehingga 18:00 dan 18:05 terhitung slot berbeda. Dua rombongan 20 orang bisa masuk berbarengan di ruangan yang muat 20, dan sistemnya melaporkan semuanya baik-baik saja sampai tamunya datang.

Jadi jamnya dibebaskan, tapi hitungannya dipindah ke **ember**: setiap jam dipetakan ke slot tempat ia jatuh (`reservation_slot_of`). Kuotanya kembali berarti, dan staff tetap bisa menulis 18:15 seperti yang sebenarnya dijanjikan ke tamu.

Layar staff berubah dari *dropdown slot* jadi *input jam* + **keterangan sisa kursi** slot yang bersangkutan. Angka sisa kursi itu tetap ditampilkan karena staff perlu tahu sebelum menjanjikan meja — yang dibuang cuma kekakuannya.

Jam di luar jam operasional tetap ditolak di database. Menerima 03:00 hanya melahirkan reservasi yang mustahil dilayani, dan yang menanggungnya staff di lapangan.

### S&K: satu sumber, tiga tempat tampil

Ditaruh **per outlet di `reservation_settings.terms`**, bukan di dalam kode. Minimal purchase, nomor rekening deposit, dan lama pemakaian ruangan berubah tanpa memerlukan programmer — begitu ada di kode, setiap perubahan kecil antre menunggu deploy. Gading Serpong dan Sentul juga bisa berbeda tanpa percabangan apa pun.

Dari satu sumber itu, teksnya muncul di tiga tempat, masing-masing dengan alasannya:

1. **Pesan WhatsApp konfirmasi** — diminta, dan memang tempat paling penting: itulah dokumen yang dipegang tamu. Ditaruh **setelah** detail reservasi, bukan sebelum. Yang pertama dicari orang saat membuka konfirmasi adalah tanggal dan jamnya; dua puluh baris ketentuan di atasnya mendorong informasi terpenting ke bawah lipatan WhatsApp, dan yang terjadi berikutnya adalah tamu bertanya "jadi jam berapa ya?" lewat pesan susulan.
2. **Form reservasi Staff App** — ditampilkan **di dalam** form, bukan sebagai tautan. Yang dibaca orang adalah yang ada di depan matanya; ketentuan yang harus diklik dulu praktis tidak pernah dibuka, dan itu justru yang jadi pangkal perselisihan soal deposit. Ada centang "customer sudah diberi tahu & menyetujui".
3. **Halaman publik** — lewat `public_note`/S&K yang sama.

**`reservations.terms_accepted_at` mencatat kapan disetujui.** Untuk kebijakan yang menyebut "deposit tidak dapat dibatalkan", persetujuan yang tidak tercatat sama saja dengan tidak ada — dan yang menanggung akibatnya adalah kasir di depan tamu yang merasa tidak pernah diberi tahu. NULL berarti memang tidak tercatat (mis. reservasi telepon), bukan berarti menolak.

Pemetaan slotnya dikunci `node tools/test-slot-fleksibel.mjs` (14 kasus, termasuk slot 30/45 menit dan jam buka yang bukan .00).

## Reservasi: DP & koreksi/reschedule (migration `0078`)

### DP: nominal + foto bukti transfer

S&K menyebut "deposit 50% … deposit tidak dapat dibatalkan". Kebijakan sebesar itu tidak boleh hidup hanya di teks: kalau nominal dan buktinya tidak tercatat, satu-satunya yang tahu berapa yang sudah masuk adalah orang yang kebetulan menerima transfernya — dan saat dia libur, tidak ada yang bisa menjawab.

Tiga kolom di `reservations`: `deposit_amount` (rupiah, NULL = belum ada DP), `deposit_proof_path`, `deposit_at`. Fotonya masuk bucket **privat** `reservation-proofs`. Privat karena bukti transfer memuat nama dan nomor rekening pengirim; bucket publik berarti siapa pun yang menebak nama filenya bisa membacanya. Policy-nya berbasis **prefix path** (`{outlet_id}/…`), bukan berdasarkan kolom di tabel reservasi — pelajaran dari `0050`: izin yang bergantung pada kolom yang baru diisi *setelah* file diunggah membuat file yang baru ditulis tidak bisa dibaca oleh pengunggahnya sendiri.

**DP tidak masuk modul Kas — ini keputusan, bukan kelalaian.** DP ditransfer ke rekening perusahaan, bukan ke kantong kas seseorang, sementara `cash_entries` seluruhnya dibangun di atas gagasan "uang yang dipegang seorang **user** dan jadi tanggung jawabnya". Mencatatnya di kas berarti menambah saldo seseorang atas uang yang tidak pernah ada di tangannya, dan saat rekonsiliasi kas dia harus menjelaskan selisih yang bukan urusannya. Angka DP hidup di reservasinya saja. Catatan ini ditulis juga di dalam migration-nya, supaya tidak ada yang membangun jembatannya belakangan dengan niat baik.

### Koreksi lewat RPC, bukan UPDATE langsung

Reschedule dan ralat nomor telepon itu kejadian harian, bukan pengecualian. Tanpa jalur koreksi, admin membatalkan lalu membuat ulang — dan itu memutus kode reservasi yang sudah terlanjur dikirim ke tamu, sekaligus menghapus jejak bahwa perubahannya pernah terjadi.

`update_reservation(...)` dipakai karena mengubah tanggal/jam/pax berarti **kuota harus dihitung ulang**. UPDATE biasa akan memindahkan rombongan 30 orang ke slot yang sudah penuh tanpa satu pun penolakan. Dua detail yang gampang salah:

- Kuota **hanya** dihitung ulang kalau tanggal/slot/jumlahnya benar-benar berubah. Kalau admin cuma membetulkan ejaan nama, memaksa pemeriksaan kuota bisa menolak reservasi yang sudah sah — slotnya memang penuh, oleh reservasi itu sendiri.
- Saat slotnya tidak berpindah, **pax barisnya sendiri dikurangkan** dari pemakaian. Tanpa itu ia bersaing melawan dirinya sendiri, dan menaikkan 20 → 21 orang ditolak karena "sudah ada 20".

Argumen `NULL` berarti "jangan diubah", dibedakan dari "kosongkan". Form yang mengirim seluruh kolom apa adanya akan menghapus catatan hanya karena kolomnya tidak diisi ulang.

Hapus permanen disediakan, tapi dialognya menyarankan **ubah status jadi Dibatalkan** untuk pembatalan biasa: jejaknya tetap ada untuk laporan, dan kursi yang dilepas juga sudah kembali ke kuota karena `reservation_slot_usage()` hanya menghitung status `pending`/`confirmed`.

## Reservasi Staff App: DP & rentang bawaan (migration `0079`)

### DP dicatat di tempat uangnya diterima

`0078` hanya membuka jalur DP di Admin Portal. Tapi yang menerima bukti transfer di WhatsApp adalah staff yang mengangkat teleponnya, bukan admin — jadi buktinya berhenti di galeri HP staff, persis keadaan yang mau dihindari `0078`.

Sekarang DP bisa diisi di **form Reservasi Baru**, dan — karena bukti transfer sering baru dikirim customer beberapa jam kemudian — juga belakangan lewat tombol **💰 Catat DP** di kolom DP. Kalau DP dipaksa harus diisi bersamaan dengan pembuatan reservasi, sebagian besar DP tidak akan pernah tercatat.

**Staff mencatat, admin mengoreksi.** Staff hanya boleh mengisi DP yang masih **kosong**, di reservasi yang **dia buat sendiri** — atau yang **datang dari website**, karena reservasi website tidak punya pembuat dan memaksakan pagar "hanya pembuatnya" di situ berarti DP-nya tidak akan pernah bisa dicatat siapa pun kecuali admin, padahal yang menerima transfernya tetap staff yang sama; database (`catat_dp_reservasi`) yang menegakkannya, bukan tampilannya. Membiarkan staff menimpa nominal yang sudah tercatat berarti angka DP bisa turun tanpa jejak, dan yang menanggung selisihnya adalah orang yang menerima uangnya. `deposit_by` menjawab pertanyaan yang selalu muncul saat angkanya diragukan: bukan "kapan", tapi "siapa".

Dua jebakan yang ditutup di jalan ini:

- **Field `money` mengembalikan `0` untuk isian kosong, bukan `''`.** Tanpa pemeriksaan `> 0`, mengosongkan kolom DP akan mencatat "DP Rp 0" — angka yang terlihat pasti padahal artinya justru "tidak ada DP", dan sesudah itu tombol Catat DP tidak muncul lagi karena barisnya sudah dianggap terisi.
- **`0` di form koreksi admin berarti HAPUS.** Di sana kolomnya sudah terisi nilai lama, jadi mengosongkannya memang niat menghapus. Tanpa arti ini, DP yang tercatat di reservasi yang keliru tidak akan pernah bisa dicabut — hanya bisa diganti angka lain, dan angka apa pun di situ tetap salah.

Policy Storage `0078` juga diperketat: menimpa bukti transfer yang sudah ada kini hanya boleh oleh **pengunggahnya sendiri** atau **admin outlet**. Nama filenya bisa ditebak (`{outlet_id}/{reservation_id}`), jadi sebelumnya bukti yang sudah diperiksa admin bisa diganti siapa pun di outlet itu tanpa jejak. Pengunggahnya tetap boleh menimpa — foto buram itu lumrah, dan tanpa jalur perbaikan orang berhenti mengunggah sama sekali.

Aturannya dikunci `node tools/test-dp-reservasi.mjs` (25 kasus).

### Rentang bawaan: hari ini → akhir bulan, tanpa menekan apa pun

Modul ini dipakai untuk **bersiap**, bukan untuk mengenang: yang berguna saat layarnya dibuka adalah tamu yang belum datang. Karena itu bawaannya **hari ini sampai akhir bulan ini**, tanggal yang sudah lewat tidak ikut, dan "Bulan ini" di sini artinya kebalikan dari "Bulan ini" di modul laporan (yang menoleh ke belakang, tanggal 1 → hari ini).

Tombol **"Tampilkan" dihapus.** Mengubah tanggal lalu menekan tombol berarti setiap perubahan punya dua langkah, dan langkah kedua itu mudah terlupakan — gejalanya staff menatap daftar yang tidak sesuai dengan tanggal di layarnya sendiri, lalu mengira reservasinya hilang.

**Konsekuensi yang perlu diketahui:** menjelang akhir bulan rentang bawaannya jadi pendek (tanggal 29 → 3 hari), dan reservasi awal bulan depan tidak ikut terlihat. Itu sebabnya ada pintasan **30 hari** — satu ketukan, bukan mengetik dua tanggal.

Dikunci `node tools/test-rentang-reservasi.mjs` (24 kasus). Yang dijaga: rentangnya tidak pernah terbalik (`dari > sampai`). Rentang terbalik tidak menghasilkan error apa pun — query-nya sah, hasilnya kosong — dan gejalanya persis sama dengan "tidak ada reservasi".

## Reservasi: batas pemesanan "H- sekian hari" (migration `0080`)

`min_lead_hours` sudah ada sejak `0044`, tapi satuannya **jam**. Untuk aturan yang diucapkan sehari-hari sebagai "H-3", jam adalah satuan yang salah: orang menghitung H-3 lewat **tanggal di kalender**, bukan lewat 72 jam. Memaksakannya ke jam membuat tamu yang memesan tanggal 17 malam untuk tanggal 20 ditolak — padahal menurut dia, dan menurut S&K yang dia baca, itu masih H-3.

Dua kolom baru di `reservation_settings`:

- **`min_lead_days`** — H- berapa hari, dihitung per tanggal kalender.
- **`booking_cutoff_time`** — batas jam di hari terakhir itu. NULL = sampai akhir hari.

H-3 dengan batas 17.00, untuk reservasi tanggal 20: pemesanan ditutup **tanggal 17 pukul 17.00**. Memesan tanggal 17 pukul 16.59 masih diterima, 17.01 ditolak, tanggal 16 malam jelas diterima.

**Jam batas hanya berlaku di hari batas itu.** Tanpa pembatasan ini, "sebelum jam 17.00" akan ikut menolak pemesanan H-10 yang kebetulan dibuat jam 8 malam — aturan yang tidak pernah dimaksudkan siapa pun. Ini kasus yang paling mudah salah dibaca di dalam SQL yang panjang, jadi ia diuji tersendiri.

Batas **jam** (`min_lead_hours`) tetap berlaku berdampingan: keduanya harus terpenuhi.

**Cakupannya hanya jalur website**, sama seperti `min_lead_hours` selama ini — `create_reservation` dari Staff App memang tidak pernah memeriksa lead time, dan itu dipertahankan dengan sadar. Telepon "meja untuk besok" harus tetap bisa dicatat di aplikasi; aturan yang membuat staff mencatat di kertas bukan aturan yang menang. Yang ditambahkan: staff **diberi tahu** kalau tanggal itu sudah ditutup untuk publik, karena itulah yang menjelaskan kenapa tamu bilang "di website tidak bisa".

### Alasan penolakan ikut dibawa, bukan cuma boolean

`reservation_info_tanggal()` mengembalikan `boleh`, `alasan`, dan `batas`. Halaman yang hanya tahu "tidak boleh" akan menampilkan deretan jam mati berlabel **"penuh"** — dan tamu menyimpulkan tempatnya penuh lalu pergi, padahal yang perlu dia ubah cuma tanggalnya. Sekarang halaman publik menampilkan kalimatnya ("pemesanan paling lambat H-3 (17-08-2026 pukul 17.00)") menggantikan daftar jam, dan `submit-reservation` mengirim kalimat yang sama alih-alih "penuh atau terlalu mepet".

Label slot tertutup juga diperbaiki: **"penuh"** hanya kalau kursinya memang habis; kalau masih ada sisa, yang menutup adalah waktu, dan tulisannya "tutup".

Bentuk kembalian `reservation_availability` sengaja **tidak** diubah — mengubah tipe tabel yang dikembalikan memaksa `drop function`, dan setiap halaman yang masih terbuka di browser lain akan error sampai di-refresh, untuk perubahan yang sebenarnya cukup di dalam badan fungsinya.

Aturannya dikunci `node tools/test-batas-pesan.mjs` (23 kasus, termasuk tepi jam batas dan hari batas yang jatuh di bulan sebelumnya).

### Dua audit ikut diperbaiki sambil jalan

- **`audit-kolom-tabel.cjs` sebelumnya melewatkan justru query terpanjang.** Jendela pembacaannya 600 karakter, sementara `listReservations` punya `.select()` yang jauh lebih panjang dari itu — tanda kutip penutupnya tidak pernah ketemu, jadi seluruh rantai itu diam-diam tidak diperiksa. Sekarang kolom polos di dalam `.select()` ikut dicocokkan ke skema (885 pemeriksaan, naik dari 321). Embed dan alias tetap dilewati: audit yang sering salah tuduh akan berhenti dipercaya lalu diabaikan.
- **`audit-syntax.cjs` tidak pernah menyentuh HTML.** `reservasi.html` memuat logika sungguhan di dalam `<script type="module">` — dan halaman itu justru yang dilihat **calon tamu**. Kalau ia mati karena satu backtick liar, tidak ada satu pun staff yang tahu; yang tahu cuma orang yang sudah pergi ke tempat lain. Sekarang blok modul di dalam HTML ikut di-parse.

## "Boleh melihat" ≠ "boleh mengatur" (migration `0081`)

**Gejalanya:** admin outlet membuka Jadwal Shift, memilih shift di sebuah sel, dan mendapat *"new row violates row-level security policy"*. Tidak ada yang bisa dia lakukan dengan pesan itu, dan yang terdengar adalah "aplikasinya rusak".

**Sebabnya bukan izin yang salah — izinnya justru bekerja persis seperti seharusnya.** Dropdown outlet di layar admin diisi `listMyOutlets()`, yang menjawab pertanyaan *"outlet mana yang boleh kulihat"*. Aturannya membuka **seluruh outlet BU** untuk siapa pun yang punya scope tanpa `outlet_id` — termasuk orang berperan `outlet_admin` yang scope-nya terlanjur dibuat di level BU, dan termasuk admin outlet yang punya scope tambahan level BU. Sementara yang menentukan boleh-tidaknya **menulis** adalah `is_admin_of_outlet()`, yang untuk `outlet_admin` mensyaratkan `ms.outlet_id` menyebut outletnya persis.

Jadi orangnya ditawari outlet yang tidak pernah boleh dia sentuh, dan baru tahu setelah menekan sesuatu. Yang salah adalah layar yang memakai jawaban dari pertanyaan yang keliru.

**Perbaikannya berlapis:**

1. **RPC `outlets_saya_kelola(p_bu)`** — memanggil `is_admin_of_outlet()` yang sama persis dipakai RLS. Dua sumber jawaban untuk satu pertanyaan pasti akan menyimpang; yang ini tidak bisa, karena sumbernya memang satu.
2. **Layar Shift memakai RPC itu**, bukan `listMyOutlets()`. Kalau hasilnya kosong padahal ada outlet yang bisa dilihat, tab-nya **tidak digambar sama sekali** dan yang muncul adalah kalimat yang menyebut penyebab **dan** tempat memperbaikinya (Master User → scope harus menyebut outlet). Tiga tab yang semuanya buntu hanya membuat orang menekan ketiganya dulu sebelum percaya.
3. **Penolakan RLS diterjemahkan** (`pesanTolakan()`) jadi kalimat yang bisa ditindaklanjuti. Ini lapis kedua, bukan pengganti lapis pertama: pesan error yang bagus untuk sesuatu yang seharusnya tidak pernah muncul bukan alasan untuk membiarkannya muncul.

**Wewenangnya tidak diubah sedikit pun.** Menambal ini dengan melonggarkan `is_admin_of_outlet()` (mis. "outlet_admin tanpa outlet_id = admin seluruh BU") akan diam-diam memberi wewenang baru di **seluruh** modul yang memakainya — kas, presensi, reservasi, aktivitas harian — hanya demi memperbaiki satu dropdown.

Aturan MELIHAT dipindah ke `js/core/aturan-outlet.js` yang **tanpa impor sama sekali**, semata-mata supaya bisa diuji: `my-outlets.js` mengimpor klien Supabase, yang mengimpor dari CDN, jadi tidak bisa dijalankan di luar browser. Aturan yang tidak bisa diuji hanya diperiksa dengan cara membacanya ulang — dan aturan inilah yang diam-diam menyimpang.

Selisihnya dikunci `node tools/test-wewenang-outlet.mjs` (23 kasus). Yang dijaga: setiap bentuk scope, "yang bisa diatur" harus **selalu bagian dari** "yang bisa dilihat" — dan bentuk yang memicu bug ini diuji dengan namanya sendiri.

### Sapuan ke seluruh layar admin

Menyapu sisanya memunculkan hal yang tidak saya duga: **dua dari empat layar yang saya sebut bermasalah ternyata baik-baik saja, dan tiga yang tidak saya sebut justru bermasalah.**

- `production.admin`, `sales.admin`, `report.admin`, `inventory.admin` — **hanya membaca.** Untuk layar baca, memakai daftar "yang boleh diatur" justru merugikan: admin outlet kehilangan angka yang berhak dia baca, dan laporannya bolong tanpa tanda apa pun. Dibiarkan memakai `listMyOutlets()`, dan dicatat alasannya di pengecualian audit.
- `reservation.admin` — **dua daftar sekaligus.** Penyaring laporan tetap memakai daftar "boleh dilihat" (kalau disempitkan, laporannya bolong); tab Pengaturan & Area dan tombol per baris memakai daftar "boleh diatur".
- `cleaning.admin` — lolos dari audit versi pertama karena memanggil `listBuOutlets()`, nama lain untuk hal yang sama satu lapis di dalam service-nya. **Aturan yang hanya mengenali satu nama akan selalu kalah oleh nama kedua.**
- `attendance.admin` dan `nbm-settings.admin` — menulis ke tabel `outlets`, yang policy update-nya mensyaratkan **admin BU**, bukan admin outlet. Jadi `listOutletsSayaKelola` pun daftar yang salah di sini; tombolnya digambar berdasarkan `sayaAdminBu()`.

### Kegagalan yang lebih berbahaya daripada dropdown-nya

Sambil menyapu, ketahuan bahwa **tujuh penulisan bisa gagal tanpa suara.** PostgREST tidak menganggap penolakan RLS sebagai error pada UPDATE/DELETE — yang kembali adalah **sukses dengan 0 baris**. Yang terparah:

- **`setReservationStatus()`** — daftar "Perlu Diproses" berisi seluruh BU. Admin outlet Serpong menekan *Setujui* pada reservasi Sentul, melihat notifikasi hijau, lalu barisnya hilang dari daftarnya sendiri saat dimuat ulang — padahal statusnya masih *Menunggu*. Tamunya menunggu konfirmasi yang tidak akan pernah datang.
- **`setOutletLocation()` / `setOutletWorkHours()`** — geofence "tersimpan" padahal tidak. Ini cara paling halus untuk membuat seluruh staf sebuah outlet gagal clock in keesokan harinya.
- **`setSchedule()`** — upsert-nya menulis sel jadwal. Sel KOSONG masuk jalur INSERT (ditolak = error, terlihat), tapi sel yang SUDAH TERISI masuk jalur UPDATE (ditolak = 0 baris, senyap). Jadi bug yang dilaporkan hanya separuh dari yang sebenarnya terjadi.

Semuanya kini `.select()` lalu memeriksa `data.length`, dengan pesan yang menyebut sebabnya.

### Tiga audit baru, dan satu yang ternyata bohong

- **`audit-outlet-tulis.cjs`** — layar `*.admin.page.js` yang mengambil daftar outlet dari sumber "boleh dilihat" harus juga memakai `listOutletsSayaKelola`, atau terdaftar di pengecualian **beserta alasannya**. Daftar yang harus ditambahi manual memaksa orang menjawab "layar ini menulis atau tidak?" — pertanyaan yang dulu tidak pernah ditanyakan.
- **`audit-tulis-senyap.cjs`** — UPDATE/DELETE/upsert pada tabel ber-scope outlet wajib `.select()`. Cakupannya sengaja dibatasi ke daftar tabel yang disebut di dalamnya; audit yang mengklaim memeriksa segalanya tapi diam-diam melewatkan sebagian lebih berbahaya daripada audit yang menyebutkan batasnya.
- **`lib-rantai.cjs`** — dan inilah yang paling penting. Audit-audit lama memotong rantai `supabase.from(...)` dengan menebak dari indentasi: "baris berikutnya diawali `}` berarti rantainya selesai". Objek literal di dalam `.update({ ... })` membuat tebakan itu berhenti tepat sebelum `.select()`. Akibatnya `audit-tulis-senyap` menuduh empat file yang sudah benar, dan `audit-kolom-tabel` diam-diam melewatkan bagian rantai terpanjang. Sekarang rantainya dipotong di `;` pada kedalaman kurung 0 — definisi akhir pernyataan yang sesungguhnya. `audit-kolom-tabel` naik dari 321 → **900** pemeriksaan setelah dua perbaikan ini.

## Regresi yang saya buat sendiri: Daily Activities mati untuk seluruh staff

Layak ditulis panjang, karena bentuknya akan terulang.

Saat menyapu layar admin, satu fungsi di `cleaning.service.js` diganti dari `listMyOutlets()` (boleh dilihat) jadi `listOutletsSayaKelola()` (boleh diatur). Untuk Admin Portal itu benar. Tapi fungsi yang sama ternyata dipakai `cleaning.page.js` di **Staff App** — dan staff tidak mengelola outlet mana pun. Daftarnya kosong, dan seluruh modul Daily Activities menjawab *"Belum ada outlet untukmu di BU ini"*.

**Tidak ada error, tidak ada yang merah. Modulnya sekadar hilang.** Persis jenis kegagalan yang paling sering dibahas di dokumen ini, kali ini saya sendiri yang membuatnya — sambil memperbaiki kegagalan sejenis di tempat lain.

Akarnya bukan kecerobohan sesaat: **file `*.service.js` dipakai bersama oleh Staff App dan Admin Portal.** Menaruh konsep "yang boleh diatur" di sana berarti setiap perubahan harus mengingat kedua pemakainya sekaligus — dan ingatan bukan mekanisme yang bisa diandalkan.

Perbaikannya berlapis:

1. `listBuOutlets()` kembali menjadi daftar "boleh dilihat", dengan peringatan eksplisit di atasnya.
2. Daftar "boleh diatur" **tidak lagi hidup di service mana pun**. `cleaning.admin.page.js` memanggil `listOutletsSayaKelola()` sendiri, dan hanya untuk pemilih **cakupan** item/sesi. Nama outlet pada item yang sudah ada tetap dibaca dari daftar "boleh dilihat" — kalau tidak, item milik outlet lain tampil sebagai "Outlet" tanpa nama.
3. **`tools/audit-daftar-kelola.cjs`**: `listOutletsSayaKelola` hanya boleh disebut di `js/core/**` dan di file `*.admin.page.js`. Halaman staff dan file service dilarang menyentuhnya. Diverifikasi dengan mengembalikan bug-nya persis seperti semula — audit menangkapnya.

Audit itu sengaja **membuang komentar sebelum mencocokkan**. Tanpa itu, menjelaskan aturannya di dalam komentar ikut dianggap melanggar, dan satu-satunya cara membuat audit hijau adalah menghapus penjelasan yang justru paling dibutuhkan orang berikutnya. Audit tidak boleh menghukum dokumentasi.

### Yang ikut diperiksa, dan ternyata aman

`.select()` yang ditambahkan di sapuan sebelumnya sempat mencemaskan: kalau policy **SELECT** lebih sempit daripada **UPDATE**, penyimpanan yang berhasil akan dilaporkan gagal — bug baru yang dibuat oleh perbaikan bug. Diperiksa satu per satu: `reservation_settings`, `reservation_areas`, `assets`, `shift_schedules`, `outlet_shifts` semuanya SELECT-nya `has_bu_scope` (lebih luas) sementara MODIFY-nya `is_admin_of_outlet` (lebih sempit); `outlets` SELECT-nya `has_outlet_scope`, UPDATE-nya `is_bu_admin`. Di semua kasus, siapa pun yang boleh menulis pasti boleh membaca kembali barisnya. Aman.

Begitu juga jalur multi-outlet Daily Activities: `cio_select` memakai `has_bu_scope`, jadi staff tetap bisa membaca item yang cakupannya beberapa outlet.

## Empat bug tumpukan Back — dan kenapa tes lama tidak melihatnya

Dilaporkan dua gejala di Daily Activities (Staff App): **selesai mengisi form, aplikasi melompat ke Beranda**, dan **pop-up "lanjutkan mengisi" muncul terus sampai form tidak bisa diisi**. Setelah ditelusuri, ketiganya — lalu keempatnya — berasal dari satu tempat: `js/core/navigasi.js`.

### 1. Pembersih lapis memakan satu lapis lagi

`dorongLapis()` mengembalikan pembersih untuk dipanggil kalau layarnya ditutup lewat tombol. Pembersih itu membuang lapisnya sendiri **lalu** memanggil `history.back()`. Masalahnya: popstate yang timbul karenanya tidak membawa tanda apa pun soal siapa yang memicunya, jadi ia dibaca sebagai ketukan Back user — dan **memakan satu lapis lagi**, yaitu lapis modulnya. Menutup dialog form karena itu melempar orangnya ke Beranda.

Diperbaiki dengan penghitung `abaikanBerikutnya`: setiap `history.back()` yang kita panggil sendiri memesan satu popstate untuk diabaikan. **Penghitung, bukan boolean** — dua dialog yang tertutup hampir bersamaan mengantre dua popstate, dan satu boolean hanya menahan yang pertama.

### 2. Pertanyaan keluar yang memanggil dirinya sendiri

Dialog "tinggalkan isian?" adalah `confirmDialog`, dan setiap dialog mendaftarkan lapis Back-nya sendiri (`lapisDialog` di ui.js). Saat ditutup, pembersihnya memundurkan history; popstate susulannya memicu penjaga yang sama; penjaga membuka dialog itu lagi. Selamanya — dan form-nya tidak pernah bisa diisi.

Perbaikan penghitung di atas ternyata sudah cukup memutus lingkarannya. Yang **belum** tertutup dan baru ketahuan lewat tes: **ketukan Back saat pertanyaannya masih terbuka.** Orang yang tidak sabar menekan Back lagi alih-alih menyentuh tombol dialog; ketukan itu dulu membuka pertanyaan kedua lalu melempar keluar modul. Sekarang ketukan itu diabaikan **dan entri history-nya dikembalikan** — kalau tidak, history jadi lebih pendek daripada tumpukan lapis, dan selisihnya baru terasa jauh kemudian sebagai Back yang melompati satu layar.

### 3. Layar yang menggambar ulang dirinya sendiri menumpuk lapis

Tidak dilaporkan, tapi satu keluarga dengan yang di atas. Layar sesi Daily Activities memanggil `renderRunForm()` lagi setiap kali item **dikirim, diperbaiki, atau dihapus** — dan tiap penggambaran ulang memanggil `dorongSubHalaman()` dengan nama yang sama. Setiap kali: satu lapis dan satu entri history baru. Sesudah mengirim tiga kali, orangnya harus menekan Back **empat kali** untuk keluar, dan tiga ketukan pertama hanya menggambar ulang layar yang sama. Tidak bisa dibedakan dari aplikasi yang menggantung.

`dorongSubHalaman()` sekarang memakai ulang lapis dengan nama yang sama kalau sudah ada. Perbaikannya di lapisan navigasi, bukan di modulnya — supaya modul lain yang menggambar ulang dirinya sendiri ikut aman tanpa harus ingat.

### 4. Tombol 🏠 meninggalkan entri history basi

`bersihkanLapis()` mengosongkan tumpukan tapi membiarkan entri history-nya. Sesudah membuka beberapa modul lalu menekan 🏠, ketukan Back berikutnya hanya memundurkan entri kosong dan aplikasinya **tidak bereaksi sama sekali** — beberapa kali berturut-turut. Sekarang entrinya ikut dimundurkan satu per satu.

### Kenapa `test-navigasi-back.mjs` (19 kasus, hijau) tidak menangkap satu pun

Karena ia **mencerminkan aturannya**, bukan menjalankan kodenya. Keempat bug ini tidak lahir dari aturannya — aturannya benar — melainkan dari **interaksi antara tumpukan lapis dan entri history**. Cermin tidak punya history.

`tools/test-navigasi-popstate.mjs` mengimpor `js/core/navigasi.js` yang sebenarnya dan menjalankannya di atas tiruan `history` + `popstate`. Dua detail tiruan itu yang menentukan:

- **`back()` tidak memanggil handler langsung**, ia mengantre popstate untuk giliran berikutnya.
- **Handler dipanggil TANPA di-`await`.** Begitulah browser bekerja: event berikutnya tetap dikirim meski handler sebelumnya masih menunggu dialog dijawab. Versi pertama tes ini meng-`await` satu per satu — dan bug "Back saat dialog terbuka", yang justru paling mungkin dialami orang, tidak muncul sama sekali.

Ada juga jaring pengaman: kalau antrean popstate tidak habis dalam 50 putaran, tesnya **gagal** alih-alih menggantung. Bug nomor 2 bentuk aslinya memang antrean yang tidak pernah habis.

Keempat perbaikan diverifikasi dengan **mencabutnya satu per satu** dan memastikan tesnya merah. Satu penjagaan (`dorongLapis` yang diam selama pertanyaan tampil) ternyata **tidak** membuat tes merah saat dicabut — itu ditulis apa adanya di komentarnya sebagai pertahanan berlapis, bukan sebagai penyelamat, supaya tidak ada yang mengira ia load-bearing.

## Resep: kenapa "resep untuk CK" tidak pernah bisa masuk

Dilaporkan sebagai satu keluhan — "resep untuk CK gagal, dan sepertinya tidak ada form isian, hanya impor" — ternyata tiga hal berbeda yang saling menutupi.

### 1. Impor memang tidak bisa membuat varian CK

`product-import.js` menebak varian dari tipe produk:

```js
const mode = p.product_type === 'semi' ? 'production' : 'standalone';
```

Kolom varian tidak pernah dibaca, dan template-nya memang tidak punya kolom itu. Artinya **menu SELALU masuk sebagai "Standalone"**, dan resep **"Dilayani CK"** mustahil diimpor. Filenya diterima, impornya dilaporkan berhasil, tapi kolom "Dilayani CK" tetap "Belum". Dari sisi yang memakainya, itu tidak bisa dibedakan dari gagal — dan tidak ada satu pun pesan yang menuntun.

Sekarang template punya kolom **Varian**, dan tulisan bebas orang ikut dibaca ("CK", "dilayani ck", "Produksi (CK)"). Varian yang tidak berlaku untuk tipe produknya **ditolak dengan alasan**, bukan diam-diam dibelokkan: resep yang masuk ke varian yang salah menghasilkan HPP yang salah, dan HPP dipakai untuk menentukan harga jual. Baris yang dilewati kini menyebut varian mananya — "3 dilewati" tanpa keterangan hanya membuat orang mengulang impor yang sama.

### 2. Form isiannya ada, tapi tidak terlihat seperti tombol

Editor resep sudah ada sejak awal. Tombolnya di kolom Aksi bertuliskan **"Produksi (CK)"**, **"Standalone"**, **"Dilayani CK"** — nama varian, tanpa kata kerja. Itu terbaca sebagai **label**, bukan sesuatu yang bisa ditekan. Karena itu satu-satunya jalan yang terlihat adalah tombol Import di kanan atas.

Tabelnya sekarang bisa **dibuka per baris**: ketuk produk → muncul daftar bahan tiap varian (nama, jumlah, satuan) beserta yield-nya, langsung dari resep yang sudah tersimpan — termasuk hasil impor, yang dulu tidak bisa diperiksa tanpa membuka editor satu per satu. Tombolnya kini berbunyi **"+ Isi resep"** atau **"✎ Ubah resep"**, dan editornya terbuka **di dalam baris itu**, bukan di dasar halaman yang mudah terlewat di HP.

### 3. Menyimpan resep bisa gagal tanpa suara

`recipes_modify` mensyaratkan **admin BU** — admin outlet tidak termasuk. Dan penolakan RLS pada UPDATE/DELETE bukan error: PostgREST membalas sukses dengan 0 baris. Jadi jalur "resep sudah ada lalu diubah" berakhir dengan notifikasi hijau tanpa satu pun perubahan tersimpan, sementara jalur "resep baru" (INSERT) gagal dengan pesan. **Perilaku berbeda untuk sebab yang sama** itulah yang membuatnya terasa "kadang bisa, kadang tidak".

Yang lebih berbahaya: penghapusan `recipe_items` lama juga bisa ditolak diam-diam. Kalau itu terjadi, bahan lama **bergabung** dengan bahan baru dan HPP-nya jadi hasil penjumlahan dua resep.

Sekarang ketiganya memeriksa hasilnya, dan tombol ubah/impor **tidak digambar sama sekali** untuk yang bukan admin BU — dengan kalimat yang menyebutkan siapa yang bisa. Aturannya dikunci `node tools/test-varian-resep.mjs` (24 kasus).

### "Bahan tidak ditemukan" untuk bahan yang jelas-jelas ada

Nama dicocokkan sebagai teks — dan sebelumnya hanya `trim().toLowerCase()`, yang berarti harus **persis sama**. Teks dari Excel penuh karakter yang tidak terlihat di layar:

- **Spasi ganda** di tengah nama. "Gula  Pasir" dan "Gula Pasir" terlihat identik di sel.
- **Spasi tanpa pemisah** (U+00A0), muncul begitu saja saat menyalin dari web atau WhatsApp. `trim()` membuangnya di tepi, tidak di tengah.
- **Karakter lebar nol** (U+200B, BOM). Benar-benar tidak terlihat, dan tidak dihitung sebagai spasi.
- **Huruf beraksen tersusun dua kode** (é = e + tanda) kalau filenya dari Mac.

Semuanya menghasilkan satu gejala yang sama dan paling membingungkan: bahan yang terlihat ada dinyatakan tidak ditemukan, dan orangnya mengetik ulang nama yang sebenarnya sudah benar. `js/core/nama.js` sekarang membakukan keduanya lebih dulu (`NFKC`, buang karakter lebar nol, rapatkan semua spasi).

Yang **tidak** dilakukan: membuang tanda baca atau menyamakan kata yang mirip. "Gula Pasir" dan "Gula Aren" harus tetap berbeda — menyatukannya menaruh bahan yang salah ke dalam resep, dan itu jauh lebih buruk daripada menolak dengan jelas. Kalau tetap tidak ketemu, pesannya kini **menyebut nama terdekat** ("mirip dengan …, samakan namanya") dan mengingatkan bahwa daftar bahan diambil dari **BU yang sedang aktif** — dua penyebab tersering, dan keduanya dulu tidak pernah disebut.

### Dua jebakan lain di jalur impor yang sama

- **`"0,5"` dibaca sebagai `5`.** Pembaca angkanya membuang semua selain digit dan titik, jadi koma desimal ala Indonesia hilang — sepuluh kali lipat, tanpa satu pun tanda. Tidak pernah muncul di `.xlsx` bertipe angka (SheetJS sudah mengembalikan angka); muncul di CSV dan di sel berformat teks. Sekarang: kalau ada titik **dan** koma, yang paling kanan dianggap desimal; kalau hanya koma, koma itu desimal. `"1.000"` sengaja **tetap** dibaca 1 — menebaknya sebagai ribuan akan mengubah arti file yang selama ini sudah benar, dan salah tebak di sini meleset 1000×.
- **Sel jumlah yang tidak terbaca jadi `0`.** Sekarang jadi "tidak terbaca", dan barisnya **dilaporkan** alih-alih dibuang diam-diam: resep yang kehilangan satu bahan tanpa pemberitahuan menghasilkan HPP yang lebih murah dari kenyataan, dan tidak ada yang curiga karena impornya "berhasil".

Ditambah satu kebiasaan spreadsheet yang tadinya mematahkan impor: **kolom Varian yang hanya diisi di baris pertama**. Baris berikutnya kini mewarisi varian di atasnya — tanpa itu, satu resep terbelah dua dan yang kedua isinya tidak lengkap.

Semuanya dikunci `node tools/test-cocok-nama-bahan.mjs` (37 kasus), yang mengimpor `js/core/nama.js` langsung. Modulnya dipisah ke `core/` justru supaya bisa diuji — `product-import.js` menarik klien Supabase, yang menarik CDN, sehingga tidak bisa dijalankan di luar browser.

### Impor produk: baris yang hilang tanpa jejak

Pertanyaannya — "apa impor produk gagal karena satuannya belum ada?" — jawabannya **tidak**. `products.base_unit` cuma kolom `text`, tanpa FK ke tabel `units`; satuan yang belum terdaftar tidak pernah menggagalkan apa pun. Tabel `units` hanya mengisi dropdown pada form manual.

Yang sebenarnya terjadi ada di satu baris:

```js
if (!name) continue;
```

Baris yang kolom **Nama**-nya kosong — akibat sel tergabung, judul antar-bagian, atau baris sisa di bawah tabel — dilewati **tanpa masuk hitungan mana pun**. Bukan ditambahkan, bukan dilewati, bukan error. Seolah tidak pernah ada. Itulah "tidak ada laporan produk mana saja yang gagal": laporannya memang tidak pernah menyebut mereka. Sekarang dihitung dan dilaporkan, dan pesan error lain menyebut **nomor barisnya** supaya bisa langsung dicari di file aslinya.

File resep punya lubang yang sama dan lebih sering kena, karena orang lumrah mengisi kolom Produk hanya di baris pertama tiap kelompok bahan. Baris "punya Bahan tapi Produk kosong" kini dilaporkan.

Satu lagi yang saya perbaiki sendiri: pemeriksaan duplikat masih memakai `name.toLowerCase()` sementara daftarnya sudah dibangun dengan `bakukanNama()` — sisa dari perubahan sebelumnya, dan bentuk kecil dari kesalahan yang sama persis (dua sisi perbandingan yang tidak dibakukan sama).

### Satuan baru didaftarkan otomatis

Diminta, dan berguna meski bukan penyebab kegagalannya: satuan yang dipakai file tapi belum ada di Master Satuan kini **ditambahkan otomatis**, sehingga muncul di dropdown saat produk itu disunting manual nanti.

Tapi `units_modify` hanya membuka untuk **super admin**. Jadi kalau yang mengimpor admin BU, penambahannya akan ditolak — dan itu **tidak boleh menggagalkan impor**, karena produknya memang tetap tersimpan dengan satuan itu. Hasilnya dilaporkan sebagai **catatan terpisah**, bukan di daftar merah: menaruhnya di antara error akan membuat impor yang sebenarnya mulus terlihat bermasalah.

### Filter nama di tabel Produk & Resep

Memakai `bakukanNama()` yang sama dengan impor. Kalau penyaringnya memakai pencocokan lain, orang yang mengetik "gula pasir" untuk mencari "Gula  Pasir" akan menyimpulkan produknya tidak ada — persis kesalahan yang membuat impor menolak bahan yang jelas ada.

Penyaringan dikerjakan di sisi tampilan, bukan dengan memuat ulang dari server: daftarnya sudah ada di memori, dan menunggu jaringan untuk tiap huruf membuat pencarian terasa berat justru saat dipakai menelusuri daftar panjang. Baris yang tersembunyi tetap ada di DOM, jadi tombol yang sudah tersambung tidak perlu dipasang ulang tiap ketikan. Keterangan di bawah kotaknya menyebut "**7 dari 132 produk**" — daftar yang menyusut tanpa keterangan mudah disalahartikan sebagai data yang hilang.

## Modul Menu disamakan sistematikanya dengan Resep

Pertanyaannya — "bagaimana cara saya isi menu?" — jawabannya ternyata: **menu tidak diisi di modul Menu.** Menu adalah produk bertipe `finished` di Master Produk. Modul Menu hanya *menampilkan* yang sudah ada, plus mengatur harga jual & resepnya. Tidak ada tombol tambah di sana, dan tidak pernah ada.

Itu sah sebagai desain, tapi tidak pernah dikatakan di layarnya. Sekarang dikatakan, lengkap dengan **Template Menu** — kolomnya sama persis dengan template produk, hanya kolom Tipe sudah terisi "Menu". Filenya diimpor lewat jalur yang **sama** (Master Produk → Import Excel); pengimpor kedua khusus menu akan berarti dua kode pembuat produk yang perlahan menyimpang, dan yang paling mungkin menyimpang justru pemeriksaan duplikat dan satuan — dua hal yang baru saja diperbaiki di satu tempat.

Selebihnya, layar Menu kini bekerja persis seperti tab Resep:

| | Sebelum | Sekarang |
|---|---|---|
| Melihat bahan | harus buka editor satu per satu | ketuk baris → tampil di tempat |
| Tombol resep | "Standalone" / "Dilayani CK" | "+ Isi resep" / "✎ Ubah resep" |
| Letak editor | dasar halaman | di dalam baris yang diketuk |
| Pencarian | pencocokan sendiri | `bakukanNama()` yang sama dengan impor |
| Izin | tombol selalu tampil | mengikuti `sayaAdminBu()` |

Tombol bernama varian tanpa kata kerja adalah akar dari "sepertinya tidak ada form isian" — sama persis seperti di tab Resep. Dan editor yang muncul di dasar halaman, jauh dari baris yang baru diketuk, di HP berarti keluar dari layar.

### Satu lagi yang gagal tanpa suara: harga jual

`products_modify` mensyaratkan **admin BU**, dan `updateSalePrice()` tidak memeriksa hasilnya. Admin outlet mengetik harga baru di tabel Menu, melihat *"Harga jual diperbarui"*, dan harganya tidak berubah sama sekali.

Ini yang paling mahal dari seluruh keluarga bug ini: **harga jual adalah angka yang dipakai kasir.** Salah di sini berarti salah tagih ke tamu — dan yang mengubahnya yakin sudah mengubahnya. `updateProduct()` dan `deleteProduct()` punya lubang yang sama dan ikut ditutup; `products` sekarang masuk daftar tabel yang dijaga `audit-tulis-senyap.cjs`.

### Hapus satu varian resep

Diminta untuk membereskan hasil impor yang keliru: sekarang ada **🗑 Hapus resep** di dalam baris yang terbuka, di tab Resep maupun di modul Menu. Yang dihapus **hanya varian yang disebut** — menghapus "Standalone" tidak menyentuh "Dilayani CK", karena keduanya menjawab cara produksi yang berbeda dan dipakai outlet yang berbeda. Produknya sendiri tetap ada; hanya resepnya yang hilang, jadi bisa diisi ulang atau diimpor ulang. `recipe_items` ikut terhapus lewat `on delete cascade`.

**Dialognya menyebut apa yang ikut terdampak, bukan cuma "yakin hapus?".** HPP dihitung berantai: menghapus resep Produksi sebuah setengah jadi membuat biayanya tidak diketahui, dan **semua menu yang memakainya ikut kehilangan HPP** — diam-diam, di layar lain, tanpa ada yang menghubungkannya dengan penghapusan tadi. Konfirmasi yang hanya bertanya "yakin?" tidak menambah apa pun yang belum diketahui orangnya; yang berguna adalah daftar namanya.

Penelusurannya (`js/modules/product/recipe-graph.js`) sengaja **melebar, bukan rekursif** — resep yang saling memakai akibat salah input akan membuat rekursi tidak berhenti, dan yang muncul ke user bukan peringatan melainkan halaman yang membeku.

Dikunci `node tools/test-dampak-hapus-resep.mjs` (14 kasus). Fixture siklus versi pertama ternyata **tidak menguji apa yang dikira diujinya**: siklusnya melewati produk yang sedang dihapus, jadi berhenti karena alasan lain. Yang benar-benar berbahaya adalah siklus di **hulu** — penelusuran masuk ke lingkaran tanpa pernah bertemu produk yang dihapus — dan itu yang sekarang jadi fixture-nya. Komentar di modulnya menyebut dengan jujur bahwa dari dua dedup di sana, hanya satu yang benar-benar menjaga; yang lain sekadar memangkas kunjungan berulang.

### Stok Opname di HP: kartu, bukan tabel

Opname dikerjakan sambil berdiri di depan rak, satu tangan memegang HP. Bentuk tabel memaksa kolom nama **dibekukan** supaya tidak hilang saat digulir — dan nama bahan panjang ("Susu UHT Full Cream 1L") memakan hampir seluruh lebar layar, sehingga kolom **Stok Fisik** terdorong ke luar layar. Orangnya harus menggulir mendatar untuk **setiap** baris, lalu menggulir balik untuk memastikan sedang mengisi bahan yang benar. Di rak yang sempit, itu jalan tercepat menuju salah isi.

Sekarang tiap bahan jadi **kartu**: nama di atas, kotak isian di bawahnya dengan lebar penuh. Gulir mendatar hilang sama sekali — tidak ada yang perlu dibekukan karena tidak ada yang bisa hilang. Ditambah beberapa hal kecil yang baru terasa saat dipakai berdiri:

- Nama panjang **dibungkus, bukan dipotong**. "Susu UHT Full Cream 1L" dan "…250ml" hanya berbeda di ujungnya; elipsis membuat keduanya terlihat sama persis.
- `font-size: 16px` pada kotak isian — di bawah itu, iOS memperbesar halaman saat kotaknya disentuh, dan pembesaran itu menggeser tata letak sehingga kartu berikutnya melompat.
- Penghitung "**12 dari 48** sudah diisi" diperbarui **di tempat**, bukan dengan menggambar ulang daftarnya: menggambar ulang membuat kotak yang sedang diketik kehilangan fokus, dan papan ketiknya ikut tertutup setiap angka.

### Kategori menu: diketik bebas, bukan daftar tetap

Penyaring kategori sebenarnya sudah tidak di-hardcode — ia dibangun dari kategori yang sudah dipakai. Yang tidak ada adalah **cara mengisinya**: kolom Kategori tidak pernah ada di template impor, dan di layar Menu tidak bisa diubah.

Sekarang keduanya ada. Di tabel Menu, kategori **diketik langsung di kolomnya** dengan saran dari yang sudah dipakai (`datalist`) — bukan dropdown tertutup, karena "Minuman", "Makanan", "Snack", "Frozen" adalah urusan yang punya usaha, bukan urusan kode. Daftar tetap berarti setiap kategori baru menunggu deploy, dan sementara menunggu, menunya ditaruh di kategori yang salah karena itu satu-satunya yang tersedia. Template impor produk & menu juga bertambah kolom **Kategori** dan **Sub Kategori**.

Detail kecil yang mudah terlewat: setelah kategori baru diketik, penyaring di atas **ikut diperbarui**. Kalau tidak, kategori yang baru saja dibuat tidak bisa dipakai menyaring sampai halamannya dibuka ulang. Dan kalau kategori yang sedang disaring habis dipakai, penyaringnya kembali ke "Semua" — daftar kosong tanpa sebab yang terlihat lebih membingungkan daripada daftar penuh.

### Impor ulang nama yang sudah ada: melengkapi, tidak menumpuk

Pertanyaannya: *"minyak goreng diimpor pertama dengan kolom lain kosong; impor kedua kolomnya sudah terisi — menumpuk atau mengedit?"*

Jawaban lamanya: **tidak keduanya.** Barisnya dilewati begitu saja, dan kolom yang kosong tetap kosong selamanya kecuali dibuka satu per satu di form. Impor kedua terasa "berhasil" padahal tidak mengubah apa pun — dan ringkasannya tidak menyebut itu.

(Catatan: untuk produk, baris yang **Tipe** atau **Satuan Pakai**-nya kosong sebenarnya ditolak sejak awal, jadi `minyakgoreng,,,` tidak pernah benar-benar masuk. Yang bisa setengah terisi adalah kolom selebihnya — harga beli, kategori, isi per satuan.)

Aturan barunya, dan tiap butir punya alasan yang berdiri sendiri:

1. **Kolom yang di sistem masih kosong → diisi dari file.** Ini yang sebenarnya diinginkan orang saat mengimpor ulang.
2. **Kolom yang sudah terisi dan berbeda → tidak diubah, tapi dilaporkan.** Menimpa diam-diam adalah cara termudah kehilangan harga beli yang sudah dikoreksi manual: seseorang membetulkannya di aplikasi, tiga hari kemudian file lama diimpor ulang, dan koreksinya lenyap tanpa jejak.
3. **Tipe dan Satuan Pakai tidak pernah diubah lewat impor.** Keduanya struktural — satuan pakai adalah satuan seluruh resep dan stok yang sudah tercatat, dan mengubahnya membuat semua angka lama berpindah arti tanpa satu pun yang ikut dikonversi.
4. **File yang kolomnya kosong tidak mengosongkan data lama.** Kebalikan dari (1), dan sama berbahayanya: mengimpor file ringkas yang cuma berisi nama tidak boleh menghapus harga yang sudah ada.

Hasilnya dilaporkan terpisah — "**5 dilengkapi**" berdiri sendiri dari "ditambahkan" dan "dilewati", karena justru itu yang ingin diketahui saat mengimpor ulang.

Dikunci `node tools/test-impor-ulang.mjs` (21 kasus). Satu perbandingan di sana (`samaAngka`) awalnya **tidak terbukti perlu** — kasusnya sudah tertangkap perbandingan teks. Baru setelah ditambah kasus `25000` vs `"25000.00"` — bentuk yang gemar dipakai Excel — ia benar-benar dijaga.

## Admin Portal melompat ke Staff App — tiga perbaikan sebelum yang benar

Bug ini dilaporkan **dua kali**, dan dua perbaikan pertama saya gagal. Layak ditulis lengkap, karena kegagalannya lebih berguna daripada perbaikannya.

**Perbaikan 1** — mengganti `history.back()` beruntun jadi satu `history.go(-n)`, dengan pagar "jangan mundur lebih jauh dari yang kita dorong". Tesnya hijau. Di HP, bug-nya tetap ada.

**Perbaikan 2** — pagar penghitung diganti kedalaman yang dibaca dari `history.state`, supaya tidak bisa melenceng saat `pushState` memotong entri di depan. Tesnya hijau. Bug-nya, ternyata, masih ada juga — dan saya baru tahu itu setelah memeriksa `git log` dan memastikan versi yang sedang dipakai memang sudah memuat perbaikan pertama.

**Yang sebenarnya salah bukan "berapa langkah", melainkan "kapan".**

`history.go()` tidak berpindah saat itu juga; ia menjadwalkan perpindahan. Sementara `pushState` di baris berikutnya jalan **sekarang**. Di `openModule()` Admin Portal urutannya persis begitu: `bersihkanLapis()` lalu `dorongLapis()`. Dan browser menghitung tujuan `go()` dari entri yang aktif **saat dipanggil** — jadi perpindahannya mendarat satu entri lebih dalam daripada yang dikira. Aplikasinya berakhir duduk di entri **akar** sambil menampilkan sebuah modul; ketukan Back berikutnya lalu meninggalkan halaman sama sekali, ke Staff App.

Pagar sebanyak apa pun tidak menutup itu. Yang menutupnya: **operasi history dijalankan berurutan** — mundur dulu sampai popstate-nya benar-benar tiba, baru mendorong. Dorongan yang tidak sedang menunggu apa pun tetap dikerjakan seketika; menundanya membuat entri belum ada saat orangnya menekan Back sepersekian detik kemudian, dan itu kegagalan yang persis sama parahnya (tesnya merah kalau semua dorongan diantrekan).

### Tiruan history-nya, lagi — dan ini yang paling perlu dicatat

Tes ini sudah ada sejak perbaikan Back yang pertama, dan **hijau di ketiga versi yang salah.** Dua kali saya harus memperbaiki tiruannya sebelum ia bisa melihat apa pun:

1. **`back()` dibuat asinkron** — sebelumnya memindahkan posisi seketika, sehingga urutan `back()` → `pushState` mustahil terjadi.
2. **Tujuan `go()` dikunci saat DIPANGGIL**, bukan saat antreannya diproses. Ini yang menentukan: dengan tujuan dihitung belakangan, `pushState` yang menyusul ikut menggeser sasarannya dan posisinya seolah stabil — persis yang membuat tes hijau padahal aplikasinya melompat ke Staff App di HP orangnya.

Sesudah dua koreksi itu, versi asli **dan** perbaikan pertama sama-sama membuat tes merah. Baru di titik itu saya punya alasan untuk percaya perbaikan ketiga benar.

Pelajarannya bukan "tesnya kurang banyak" — kasusnya sudah 54 dan semuanya lewat. Yang kurang adalah **kesetiaan tiruannya pada satu detail yang justru jadi sumber masalah**. Tiruan yang lebih rapi daripada kenyataan akan selalu menyembunyikan kelas bug yang paling sulit dilihat dengan membaca kode, dan akan melakukannya sambil tampak meyakinkan. 77 kasus sekarang, termasuk 12 kali berpindah menu berturut-turut dan enam putaran berselang sub-halaman + dialog.

## Kembali dari aplikasi lain: pulihkan tempatnya, bukan cuma modulnya

Aplikasi ini halaman web. Saat orangnya membuka Excel, WhatsApp, atau kamera, Android/iOS boleh **membuang halaman ini dari memori** kalau RAM sedang sempit; begitu kembali, halamannya dimuat ulang dari nol. Tidak ada yang bisa mencegahnya dari sisi kode — yang bisa diperbaiki adalah seberapa banyak yang hilang.

Yang diingat sebelumnya hanya **kode modul**. Orangnya kembali ke Daily Activities, tapi ke layar depannya: bukan ke sesi yang sedang dia isi, dan bukan ke posisi gulir daftar panjang yang sedang dia baca. Untuk sesuatu yang terjadi setiap kali orang menyalin angka dari Excel, itu terasa seperti aplikasi yang membatalkan pekerjaannya sendiri.

`js/core/ingatan-layar.js` sekarang mengingat **modul + sub-layar + posisi gulir**. Tiga keputusan di dalamnya yang layak disebut:

- **Ada batas usianya: 30 menit.** Ingatan yang tidak pernah kedaluwarsa lebih buruk daripada tidak ada ingatan — membuka aplikasi besok pagi lalu mendarat di layar sesi kemarin bukan "melanjutkan", itu membingungkan, dan orangnya harus mencari jalan keluar dulu sebelum bisa bekerja. Kembali dalam hitungan menit = melanjutkan; kembali besok = mulai baru.
- **Dibedakan dari membuka modul lewat ketukan.** Membuka modul dengan menekan kartunya harus selalu mulai dari atas; hanya pemuatan ULANG yang memulihkan posisi. Satu parameter `pulihkan`, bukan perilaku diam-diam.
- **Guliran dicatat saat berhenti dan saat halaman disembunyikan**, bukan tiap piksel. Menulis ke `sessionStorage` puluhan kali per detik membuat guliran tersendat di HP kelas bawah — yang justru dipakai kebanyakan orang di sini. `visibilitychange` dipakai karena `beforeunload` tidak dijalankan saat OS membunuh halaman di latar belakang.

Sub-layar dipulihkan lewat `layarAwal` yang diteruskan ke modulnya; modul yang tidak mengenalnya cukup mengabaikannya, jadi tidak ada modul yang perlu diubah supaya tetap jalan. Yang sudah memakainya: **Daily Activities** (layar sesi), dan hanya untuk **hari ini** — memulihkan layar sesi tanggal kemarin bukan melanjutkan apa pun.

Dikunci `node tools/test-ingatan-layar.mjs` (26 kasus, menguji modulnya langsung — termasuk saat `sessionStorage` diblokir mode privat, yang tidak boleh menjatuhkan aplikasi).

## "Resep belum lengkap" — label yang menunjuk ke tempat yang salah

Pertanyaannya masuk akal: *resep yang lengkap itu harus bagaimana, apakah harus ada stok bahannya?* Jawabannya **tidak** — stok tidak pernah ikut menentukan HPP. HPP adalah biaya per satuan, bukan ketersediaan barang; sebuah resep tetap punya HPP walaupun stok bahannya nol.

Yang sebenarnya dilaporkan badge itu adalah: **HPP-nya tidak bisa dihitung.** Sebabnya hampir tidak pernah ada di resep yang sedang dilihat — resepnya biasanya sudah lengkap. Sebabnya ada di **bahannya**, sering dua tingkat ke bawah:

- bahan baku yang **Harga Beli**-nya belum diisi;
- bahan baku yang **isi per satuan beli** (`purchase_qty`) masih 0, jadi harga per gram tidak bisa dibagi;
- **setengah jadi yang resep Produksi-nya belum dibuat** — HPP dihitung berantai, jadi satu yang kosong mengosongkan semua yang memakainya;
- hasil/yield 0.

Label lamanya menyuruh orang membongkar benda yang tidak rusak. Kalau resepnya diperiksa dan ternyata baik-baik saja, kesimpulan yang wajar adalah aplikasinya yang salah — dan setelah itu badge apa pun berhenti dipercaya.

Sekarang badge-nya berbunyi **"HPP belum bisa dihitung"**, dan panel rinciannya menyebut **nama bahan yang bermasalah beserta jalurnya** ("Gula: harga belinya belum diisi (dipakai Sirup Gula)"). Jalurnya penting karena Gula tidak muncul di layar menu itu sama sekali — tanpa jalur, orangnya tahu ada yang salah tapi tidak tahu harus membuka mana.

Mesin HPP-nya dipindah ke `js/modules/product/hpp.js`, **tanpa impor**, supaya bisa diuji di luar browser. Penjelasan sebabnya sengaja ditaruh bersebelahan dengan perhitungannya: kalau ditulis terpisah, ia akan menyimpang dari aturan sebenarnya, dan penjelasan yang salah lebih buruk daripada tidak ada penjelasan.

### Memindahkan resep antar varian

Tombol **⇄ Pindahkan ke Dilayani CK / Standalone** ada di panel rincian, baik di Master Produk → Resep maupun di modul Menu. Yang berubah hanya `recipes.mode`; `recipe_items` ikut karena tidak disentuh. Menyalin lalu menghapus akan membuka celah kehilangan data kalau langkah keduanya gagal.

Tiga hal yang dijaga:

- **Tidak menimpa.** `(product_id, mode)` unik sejak `0021_recipe_modes.sql`, jadi memindah ke varian yang sudah terisi akan ditolak database dengan pesan *duplicate key* yang tidak berarti apa-apa bagi penggunanya. Tombolnya tidak digambar kalau tujuan sudah punya resep, dan `pindahVarianResep()` tetap menerjemahkan error `23505` kalau ada dua tab terbuka bersamaan. Menimpa diam-diam berarti menghapus pekerjaan orang lain tanpa diminta.
- **`.eq('mode', dari)` membuatnya aman diulang.** Panggilan kedua tidak menemukan baris dan berhenti dengan pesan, bukan memindahkan resep tujuan ke tempat lain.
- **Setengah jadi tidak punya tombol ini** — ia cuma punya satu varian (Produksi), jadi tidak ada tujuan. Ditolak dengan kalimat itu, bukan dengan diam.

Aturannya di `js/modules/product/varian-pindah.js` (murni). Dikunci `node tools/test-hpp-sebab.mjs` (30 kasus). Lima sabotase dicoba dan **semuanya merah**: berhenti di sebab pertama, jalur "dipakai …" dihapus, pesan dua kolom yang berbeda disamakan, tabrakan varian dibiarkan lolos, dan menu diizinkan pindah ke Produksi.

## "Harga Beli" itu per satuan beli — dan kolom yang bisa dibaca dua arah

Rumusnya `HPP per satuan pakai = Harga Beli ÷ Isi per Satuan Beli`. Jadi **Harga Beli = harga SATU satuan beli**: harga sekarung, bukan harga segram.

| Kolom | Gula |
|---|---|
| Satuan pakai | gram |
| Satuan beli | karung |
| Isi per satuan beli | 25000 |
| Harga beli | 250.000 |

→ HPP = Rp 10/gram.

Form isiannya sudah menyebut "Harga beli / satuan beli", tapi **kolom di template impor cuma bertuliskan "Harga Beli"** — dan itu bisa dibaca dua arah. Kalau terbaca salah, tidak ada yang menolak dan tidak ada yang merah: impornya sukses, tabelnya rapi, HPP-nya Rp 0,0004/gram, semua menu terlihat untung hampir 100%, dan harga jual ditetapkan di atas angka itu. Salah yang tidak menimbulkan gejala adalah yang paling mahal, karena ia baru ketahuan setelah keputusan diambil di atasnya.

Tiga perubahan:

- **Judul kolomnya jadi "Harga Beli (per Satuan Beli)"**, dan pembacanya menerima **kedua ejaan**. File lama yang sudah beredar di WhatsApp tetap jalan — memaksa orang mengunduh template baru untuk mengimpor data yang sudah benar bukan perbaikan.
- **Peringatan setelah impor**, terpisah dari daftar merah dan diberi warna sendiri. Datanya tetap tersimpan: ini dugaan, bukan aturan. Tidak ada rumus yang bisa memastikan angka mana yang dimaksud orangnya, dan impor yang menolak data yang sebenarnya benar akan lebih cepat membuat orang berhenti memakainya daripada salah hitung yang sesekali lolos.
- **Badge ⚠ "cek satuan" di tabel Produk**, karena peringatan yang cuma muncul sekali saat impor tidak menolong siapa pun yang datanya sudah telanjur salah — dan justru itu yang sudah ada di database sekarang.

Dua pola yang ditandai (`js/modules/product/harga-curiga.js`, murni):

1. **HPP hasilnya di bawah Rp 1 per satuan pakai.** Ambangnya Rp 1 bukan karena mustahil, tapi karena setara Rp 1.000/kg — di bawah harga air kemasan. Tidak ada bahan dapur di situ.
2. **Satuan beli berbeda dari satuan pakai tapi isinya cuma 1.** "1 karung = 1 gram" tidak berarti apa-apa; ini arah salah yang berlawanan dan tidak tertangkap aturan pertama karena hasil baginya justru besar.

Dikunci `node tools/test-harga-curiga.mjs` (26 kasus). Yang paling ditekankan di tesnya bukan "yang salah ketangkap", tapi **"yang benar tidak ikut ditandai"** — peringatan yang muncul di data normal akan diabaikan dalam seminggu, dan setelah itu ia tidak menjaga apa pun. Karena itu ada kasus "Pcs" vs "pcs " yang harus tetap diam.

Satu catatan jujur soal tesnya: fixture setengah-jadi/menu versi pertama memakai angka yang **kebetulan wajar**, jadi saringan tipe produknya hijau tanpa pernah diuji. Ketahuan saat sabotase kelima tetap lolos. Fixture-nya diganti dengan angka yang pasti memicu kedua aturan, dan sekarang kelima sabotase merah.

## Resep yang "ada tapi tidak berisi bahan" — dari mana asalnya

Pertanyaannya wajar, karena keadaan itu memang tidak bisa dibuat lewat layar mana pun: editor resep menolak menyimpan tanpa bahan ("Tambahkan minimal satu bahan"), dan pengimpor menolak kelompok tanpa bahan ("tidak ada bahan"). Jadi resep kosong itu muncul entah dari mana.

Asalnya dari `saveRecipe()`, yang mengerjakan **tiga perintah HTTP terpisah**:

1. insert/update baris `recipes`
2. delete **semua** `recipe_items` milik resep itu
3. insert bahan yang baru

Kalau langkah 3 tidak sampai — sinyal putus, halaman ditutup, aplikasi dibunuh OS karena RAM sempit — langkah 1 dan 2 **sudah terjadi** dan tidak dibatalkan siapa pun.

Yang paling berbahaya bukan resep baru, tapi **mengubah resep yang sudah benar**: bahan lamanya sudah dihapus di langkah 2. Resep yang tadinya lengkap jadi kosong, HPP-nya hilang, dan semua menu yang memakainya ikut kehilangan HPP — tanpa satu pun pesan, karena pesannya ikut hilang bersama halaman yang tertutup.

`0082_simpan_resep_utuh.sql` menjadikannya **satu transaksi**. Di dalam fungsi plpgsql semua perintah hidup-mati bersama: kalau ada yang gagal, penghapusan bahan lama ikut dibatalkan dan resepnya tetap seperti semula. Tiga hal yang disengaja di sana:

- **SECURITY INVOKER dipertahankan.** RLS tetap berlaku atas nama pemanggilnya, jadi fungsi ini tidak memberi wewenang baru kepada siapa pun. `SECURITY DEFINER` akan membuat siapa saja yang bisa memanggilnya menulis resep sebagai pemilik fungsi — kebocoran yang tidak sepadan untuk memperbaiki masalah keutuhan data.
- **Jumlah baris dicocokkan, bukan sekadar "ada yang masuk".** RLS bisa meloloskan sebagian baris dan menolak sisanya; resep yang kehilangan satu bahan menghasilkan HPP lebih murah dari kenyataan, dan tidak ada yang curiga karena penyimpanannya dilaporkan berhasil.
- **Resep kosong yang sudah telanjur ada ikut dihapus** di migration yang sama, supaya tampilannya kembali ke "Belum" — keadaan yang sebenarnya — dan tombol "+ Isi resep" muncul lagi.

Sisi aplikasi punya **jalur mundur yang sempit**: kalau `simpan_resep_utuh` belum ada (kode PostgREST `PGRST202`), ia memakai cara lama supaya pemasangan yang migration-nya tertinggal tidak kehilangan fitur menyimpan resep. Hanya untuk sebab itu — menangkap semua error di sana akan membuat penolakan RLS diam-diam dicoba ulang lewat jalur yang justru bisa meninggalkan resep kosong.

Pesannya juga diperbaiki: **"resepnya ada tapi KOSONG — bahannya tidak pernah tersimpan (penyimpanan terputus di tengah)"**. Yang lama, "belum berisi bahan", terbaca seperti pekerjaan yang belum dimulai, padahal justru sebaliknya.

## Bahan bermasalah disorot di barisnya sendiri

Daftar sebab di bawah tabel sudah menyebut nama, tapi masih menyuruh orangnya mencocokkan sendiri — pada resep berisi 15 bahan itu pekerjaan yang tidak perlu ada, dan yang biasanya terjadi adalah daftarnya tidak dibaca. Sekarang **baris bahannya sendiri** yang berwarna, dengan sebabnya di bawah namanya ("⚠ Gula: harga belinya belum diisi"). `sebabBahan()` di `hpp.js` menjawab pertanyaan yang lebih sempit dari `sebabHppKosong()`: bukan "kenapa resep ini tidak punya HPP", tapi "kenapa baris ini yang bermasalah".

## Filter tipe & kategori, dan unduhan buku resep

Tab **Produk** dan tab **Resep** kini punya tiga saringan yang bekerja bersama: nama, tipe, kategori. Aturannya di `js/modules/product/saringan.js` (murni), dengan dua hal yang dikunci tes:

- **Digabung dengan DAN, bukan ATAU.** Penyaring yang justru melebarkan hasil saat dipersempit membuat orang berhenti memakainya.
- **Produk tanpa kategori punya kelompok sendiri**, "(tanpa kategori)", ditaruh di akhir daftar. Kalau ia ikut muncul di kategori mana pun, orangnya menyangka kategorinya sudah terisi dan tidak pernah membetulkannya.

Tab Resep juga punya **⬇ Excel** dan **⬇ PDF** untuk seluruh resep sekaligus. Satu penyusun (`buku-resep.js`) untuk dua keluaran — alasannya sama dengan dokumen kiriman: resep yang takarannya berbeda antara file Excel dan lembar yang ditempel di dapur tidak bisa dipakai memeriksa apa pun. Bentuknya **datar**, satu baris per bahan, dengan kolom Produk & Varian **diulang di tiap baris**. Terlihat mubazir, tapi itu yang membuat Filter dan pivot di Excel bekerja — dan menyaring adalah alasan utama file ini diunduh. Resep kosong tetap muncul dengan keterangannya: kalau dilewati, file unduhan terlihat lengkap sementara aplikasinya memperingatkan, dan orang lebih percaya file yang dipegangnya.

## Kembali dari aplikasi lain: tab-nya juga, bukan cuma modulnya

Perbaikan sebelumnya berhenti di **kode menu**. Untuk Staff App itu cukup, tapi Admin Portal punya **dua lapis tab**: "Inventory" adalah grup berisi Master Produk / Menu / Produksi, dan Master Produk sendiri punya tab Produk / Resep / Satuan. Jadi kembali dari aplikasi lain selalu mendarat di tab pertama — Stok & Riwayat — padahal orangnya baru saja mengisi resep. Tab pertama cukup mirip halaman yang benar untuk membuat orang ragu sesaat apakah pekerjaannya tersimpan.

Tempatnya sekarang disimpan sebagai **jalur**: `master_product/recipes`. Tiap lapis mengambil potongan pertama untuk dirinya dan meneruskan sisanya ke bawah (`js/core/jalur-layar.js`, murni), jadi menambah lapis ketiga nanti tidak menyentuh lapis yang sudah ada. Tiga hal yang dijaga:

- **Tab yang dipulihkan diperiksa masih ada.** Daftar tab bergantung modul yang aktif untuk BU dan hak akses orangnya — keduanya bisa berubah setelah tempat itu disimpan. Tanpa pemeriksaan ini, kembali dari aplikasi lain mendarat di halaman kosong yang tidak punya tombol keluar.
- **Grup dengan satu tab tidak memakan potongan.** Tanpa tab bar ia tidak mewakili pilihan apa pun, dan memakannya membuat modul di dalamnya menerima sisa yang salah.
- **Ketukan tetap mulai dari atas.** Hanya pemulihan yang membawa sub-layar; menekan tab dengan sengaja harus selalu memulai bersih.

Dikunci `node tools/test-saringan-jalur.mjs` (47 kasus, mencakup saringan + jalur + buku resep). Enam sabotase dicoba, semuanya merah — termasuk "gabung meninggalkan potongan kosong", yang menghasilkan `master_product/` dan membuat tab yang dipulihkan meleset diam-diam.

## Panel bahan tidak muncul — dua nama yang tidak pernah diimpor

Gejalanya: mengetuk baris produk di tab Resep tidak menampilkan apa-apa. Sebabnya `sebabBahan()` dipakai di `product.admin.page.js` tanpa pernah diimpor. Berkasnya tetap **sah** sebagai ES module, jadi `audit-syntax` hijau; kesalahannya baru muncul saat baris itu dijalankan — yaitu tepat ketika seseorang mengetuk baris produk. Tidak ada pesan di layar, panelnya hanya diam.

Ini kelas kesalahan yang paling mudah lolos di proyek tanpa build step: tidak ada penyusun yang memeriksa, dan tes modul murni tidak menyentuh berkas layar sama sekali. `tools/audit-nama-tak-dikenal.cjs` sekarang menutupnya — dan pada jalan pertamanya ia menemukan **kesalahan kedua yang belum dilaporkan siapa pun**: `listOutletsSayaKelola()` dipanggil di `cleaning.admin.page.js` tanpa impor, yang berarti halaman admin Daily Activities gagal dimuat sejak perbaikan scope beberapa waktu lalu.

Audit ini butuh dua kali perbaikan sebelum layak dipakai:

- Versi regex-nya menghasilkan **16 temuan palsu** — kata-kata Indonesia dari komentar dan template literal bersarang ("dihitung(", "Catatan(", "tengah(") bocor sebagai panggilan fungsi. Diganti **pemindai karakter** yang melacak `${…}` bersarang dan literal regex. Audit yang sering salah akan dimatikan orang, dan setelah itu tidak menjaga apa pun.
- Nomor barisnya berbohong: ia mencari nama itu lagi di sumber ASLI dan menunjuk kemunculan pertama di mana pun — termasuk di dalam komentar, yaitu tempat yang justru sedang dibuang. Sekarang dipakai indeks kecocokan yang sebenarnya (panjang teks bersihnya sengaja sama dengan aslinya).

Dibuktikan dengan mengembalikan kedua bug aslinya: keduanya merah.

## Bahan resep bisa dilihat di Staff App juga

Staff App belum pernah punya layar resep sama sekali. Sekarang ada tombol **📖 Resep** di modul Inventory: daftar setengah jadi & menu, ketuk untuk melihat bahannya. **Tanpa rupiah** — yang dibutuhkan orang yang membukanya sambil berdiri di dapur cuma bahan dan takarannya. Bentuknya **kartu, bukan tabel**: tabel dengan gulir mendatar di HP berarti takarannya ada di kolom yang harus digeser dulu, dan takaran adalah satu-satunya alasan layar itu dibuka.

Perlu dicatat jujur: menyembunyikan rupiah di sana **bukan pengaman**. `products_select` membuka harga beli untuk semua anggota BU, jadi staff tetap bisa melihat HPP lewat layar lain. Yang diatur adalah apa yang ikut terbaca di layar yang dipegang sambil bekerja.

Aturannya — bahan mana, ditandai apa, dihitung berapa — datang dari **satu** modul murni, `panel-bahan.js`, dipakai kedua sisi. Tampilannya memang beda (Admin punya kolom HPP/satuan, Biaya, total bahan, dan HPP per satuan di kaki tabel); yang tidak boleh beda adalah isinya. Dua layar yang menampilkan resep yang sama dengan isi berbeda lebih merusak daripada salah satunya salah: setelah orang menemukan bedanya, keduanya berhenti dipercaya dan resepnya dicek ulang manual — pekerjaan yang justru mau dihilangkan aplikasi ini.

Tesnya (`tools/test-panel-bahan.mjs`, 33 kasus) menemukan satu bug nyata saat pertama dijalankan: **bahan yang produknya sudah dihapus tidak menandai biaya sebagai "tidak diketahui"**, sehingga resep berisi satu bahan hantu menghasilkan total **Rp 0** yang terlihat sah — dan nol adalah angka yang paling mudah dipercaya karena tidak terlihat seperti kesalahan.

Satu lagi yang layak dicatat: dari lima sabotase, satu **lolos**. Fixture "Staff App" saya tidak pernah mengirim `hppBahan`, jadi hasilnya null karena fungsinya memang tidak ada — bukan karena penjaga `denganNilai` bekerja. Fixture-nya diperbaiki supaya sengaja mengirimkannya; sekarang satu-satunya yang bisa membuat baris itu lolos adalah penjaganya sendiri.

## Template impor dicocokkan mesin, bukan mata

Kalau template dan pengurai menyimpang, **tidak ada yang error**: kolom yang tidak dikenali cuma diabaikan, barisnya masuk dengan kolom itu kosong, dan impornya dilaporkan berhasil. Yang terjadi berikutnya adalah orang mengisi seratus baris harga di kolom yang tidak pernah dibaca siapa pun, lalu menemukan HPP-nya tetap kosong dan menyangka perhitungannya yang rusak.

Menyimpangnya mudah sekali — memperjelas judul "Harga Beli" jadi "Harga Beli (per Satuan Beli)" adalah satu baris teks yang terlihat tidak berbahaya, dan tidak ada satu pun tes yang membaca berkas CSV itu. Persis itu yang terjadi: templatenya berubah, keterangan kolom di dialog impor tidak.

`tools/audit-template-impor.cjs` memeriksa tiga hal:

1. tiap kolom yang **dibaca** pengurai ada di template;
2. tiap kolom **di template** dibaca pengurai — kolom hiasan yang tidak berpengaruh apa-apa lebih buruk daripada tidak ada kolomnya;
3. tiap baris contoh punya jumlah kolom yang sama dengan judulnya. Satu koma lebih/kurang menggeser **semua** nilai sesudahnya, dan hasilnya terlihat seperti salah ketik data, bukan template yang rusak.

Ditambah dua pemeriksaan silang: kolom harga beli harus tetap menerima **kedua ejaan** (berkas lama yang sudah beredar di WhatsApp tidak boleh diam-diam kehilangan harganya), dan keterangan kolom di dialog impor harus menyebut judul yang sama dengan template — kalau berbeda, orang membuat sendiri berkasnya menurut keterangan itu.

Empat sabotase dicoba, semuanya merah. Audit ini sendiri sempat menghasilkan **dua temuan palsu** di jalan pertama karena `alias` hanya dipakai di satu arah pemeriksaan; diperbaiki sebelum dipakai, karena audit yang cerewet akan berhenti dibaca orang.

Satu hal yang **sudah** benar dan sempat saya curigai: berkas CSV yang diunduh diawali BOM (`﻿`) supaya Excel membaca huruf beraksen dengan benar, sementara `lc()` yang menormalkan judul kolom hanya `trim().toLowerCase()` — tidak membuang BOM. Kalau SheetJS meneruskan BOM itu ke judul kolom pertama, `r['nama']` akan selalu kosong dan **seluruh baris** dilewati dengan pesan "kolom Nama kosong". Diuji langsung dengan SheetJS 0.18.5: BOM-nya dibuang saat parsing, jadi tidak ada masalah.

## Impor mode "timpa" — dan kenapa ia tidak jadi perilaku bawaan

Impor bawaannya hanya **melengkapi** kolom yang masih kosong; nilai yang sudah terisi tidak pernah diganti. Itu tetap benar untuk pemakaian sehari-hari: impor sering dijalankan dari berkas lama yang beredar di WhatsApp, dan menimpa diam-diam berarti harga yang baru dikoreksi seseorang bisa mundur ke angka bulan lalu tanpa jejak.

Tapi untuk update massal — harga beli bulanan, misalnya — melengkapi saja tidak cukup. Sekarang ada kotak centang **"Ganti juga nilai yang sudah terisi"** di dialog impor produk, dengan tiga pengaman:

- **Dihitung dulu, tidak langsung disimpan.** Mode timpa menjalankan impor dalam `hanyaRencana`, menampilkan daftar `"Harga Beli: 25000 -> 30000"` per produk, dan baru menyimpan kalau disetujui. Nilai **lama ikut ditulis** — daftar yang cuma berbunyi "Harga Beli diubah" tidak bisa diperiksa siapa pun sebelum menekan Simpan, dan pratinjau yang tidak bisa diperiksa hanya menambah satu ketukan.
- **Pratinjaunya lewat jalur yang sama** dengan penyimpanan sungguhan, bukan kode tersendiri. Pratinjau yang disusun kode lain akan menyimpang dari yang benar-benar terjadi — dan pratinjau yang berbohong lebih berbahaya daripada tidak ada, karena orang menekan Simpan justru karena sudah memeriksanya. `hanyaRencana` juga tidak mendaftarkan satuan baru: membatalkan harus benar-benar tidak meninggalkan sisa.
- **Tipe & Satuan Pakai tetap tertutup**, walau kotaknya dicentang. Satuan pakai adalah satuan seluruh resep dan stok yang sudah tercatat; menggantinya membuat semua angka lama berpindah arti tanpa satu pun ikut dikonversi. Tidak ada kotak centang yang pantas membuka pintu itu.

`tools/test-impor-ulang.mjs` naik jadi 39 kasus. Empat sabotase merah, termasuk "timpa jadi perilaku bawaan" dan "struktural ikut ditimpa".

## Tiga bug di jalur pengisian resep

Ketiganya menghasilkan HPP yang **salah tapi terlihat wajar** — jauh lebih mahal daripada gagal simpan, karena angkanya dipakai menetapkan harga jual dan tidak ada yang curiga.

1. **Bahan yang dipilih tapi jumlahnya kosong dibuang diam-diam.** Editor menyaringnya dengan `.filter(i => i.qty > 0)`. Orang memilih lima bahan, lupa mengisi satu jumlah, menekan Simpan, dan mendapat "Resep disimpan." Resepnya berisi empat. Tidak ada layar mana pun yang bisa memberi tahu ada bahan hilang — dari sisi database resep itu memang tidak pernah punya bahan kelima. Sekarang dilaporkan dengan menyebut nama bahannya.

2. **Bahan yang sama dua kali tersimpan dua baris.** `recipe_items` tidak punya unique index, jadi biayanya dijumlahkan dan HPP-nya terlalu mahal. Sekarang **digabung**, bukan ditolak — mengetik bahan yang sama dua kali di spreadsheet panjang itu lumrah, dan yang dimaksudkan hampir selalu total keduanya. Penggabungannya diberitahukan, tidak diam-diam.

3. **Produk bisa jadi bahan bagi dirinya sendiri lewat impor.** Editor sudah mencegahnya (pilihan dirinya sendiri tidak ditawarkan di dropdown), tapi pengimpor tidak — dan di sana itu satu baris yang mudah salah ketik. Akibatnya siklus: HPP-nya `null` selamanya, dengan pesan "belum bisa dihitung" yang menunjuk ke bahan yang kelihatan baik-baik saja.

4. **Menu bisa jadi bahan lewat impor.** Editor tidak menawarkannya — dropdown bahannya hanya bahan baku & setengah jadi — tapi pengimpor cuma mencocokkan nama. Jadi "menu di dalam menu" bisa masuk lewat impor, dan resepnya kemudian **tidak bisa dibuka di editor**: dua layar yang menjawab hal yang sama, satu di antaranya menolak isinya sendiri. Pesannya menyebut jalan keluarnya, bukan cuma larangan — kalau barang itu memang dipakai membuat barang lain, yang salah tipenya, bukan resepnya.

Keempatnya dijaga satu modul murni, `periksa-resep.js`, dipakai **editor dan pengimpor**. Dikunci `node tools/test-periksa-resep.mjs` (38 kasus); enam sabotase merah, termasuk mengembalikan bug pertama persis seperti aslinya dan versi yang terlalu ketat (setengah jadi ikut ditolak).

### Aturan susunan produk, ringkas

| Tipe | Punya resep? | Boleh jadi bahan? | HPP dari |
|---|---|---|---|
| **Bahan Baku** | tidak | ya | Harga Beli ÷ Isi per Satuan Beli |
| **Setengah Jadi** | ya — varian *Produksi* | ya | resep Produksi-nya |
| **Menu** | ya — *Standalone* &/atau *Dilayani CK* | **tidak** | resep varian yang dipilih |

Bahan sebuah resep boleh **bahan baku maupun setengah jadi**, di kedua varian menu — nama varian menggambarkan cara produksinya (dirakit di outlet vs memakai kiriman CK), bukan batasan tipe bahan. Setengah jadi boleh berisi setengah jadi lain, tanpa batas kedalaman; siklus dijaga `buildCostFn` dan sekarang juga ditolak di muka oleh `periksaBahan`.

Yang **diperiksa dan ternyata sudah benar**, supaya tidak dicari lagi nanti: semua penulisan di ketiga modul sudah memeriksa barisnya benar-benar kena (`audit-tulis-senyap`, 41 titik); tidak ada error yang ditelan `catch` kosong; semua input jumlah memakai `<input type="number">` sehingga `Number()` di sana aman dari jebakan koma desimal; dan `record_menu_waste` sudah memilih varian resep yang benar dengan mundur ke Standalone kalau varian CK tidak ada.

## Harga Beli hanya untuk Bahan Baku — dan dua jalur impor yang menyimpang

Setengah jadi **tidak perlu** diisi Harga Beli. HPP-nya dihitung dari resep Produksi-nya (`Σ bahan ÷ yield`), bukan dari kolom itu — mengisinya tidak akan membuat HPP-nya muncul, dan tidak akan menggantikan resep yang belum dibuat.

Pertanyaannya menyingkap ketidakkonsistenan: **kedua jalur impor memperlakukannya berbeda.**

- Jalur **buat baru** membuang `purchase_*` untuk produk non-bahan-baku (`type === 'raw' ? … : null`).
- Jalur **lengkapi produk yang sudah ada** menulisnya apa adanya.

Jadi mengisi Harga Beli untuk sebuah setengah jadi **diabaikan kalau produknya baru, tapi tersimpan kalau produknya sudah ada**.

Nilai itu tidak salah hari ini — tidak dipakai menghitung apa pun, dan tidak ditampilkan di tabel mana pun. Yang membuatnya berbahaya adalah nanti: begitu tipe produknya diubah jadi "Bahan Baku", harga basi itu **langsung hidup dan ikut menghitung HPP**, tanpa seorang pun pernah mengetiknya untuk produk itu.

`saringMenurutTipe()` sekarang jadi satu-satunya tempat aturannya tinggal, dipakai **kedua** jalur:

- `purchase_unit` / `purchase_qty` / `purchase_price` → hanya `raw`
- `sale_price` → hanya `finished`

Satu keputusan yang perlu disebut: tipe yang dipakai memutuskan adalah **tipe di sistem**, bukan yang di file. Impor tidak pernah mengubah tipe (lihat STRUKTURAL), jadi memakai tipe dari file akan membuka celah yang sama lewat pintu lain — cukup menulis "Bahan Baku" di file untuk menitipkan harga beli ke sebuah setengah jadi.

`tools/test-impor-ulang.mjs` naik jadi 62 kasus. Lima sabotase merah, termasuk "harga beli boleh menempel di setengah jadi". Keterangan di dialog impor dan contoh di template ikut diperjelas.

### Membuangnya benar, membuangnya diam-diam tidak

Sesudah aturannya disatukan, mengisi Harga Beli untuk sebuah setengah jadi berarti nilainya **dibuang tanpa pesan apa pun**. Itu perbaikan setengah jalan: orang mengetik harga beli untuk lima puluh setengah jadi, impornya dilaporkan berhasil, kolomnya tetap kosong, dan tidak ada satu kalimat pun yang menjelaskan kenapa. Yang disimpulkan berikutnya hampir selalu "impornya tidak jalan" — lalu diulang, dengan hasil yang sama persis.

Hasil impor sekarang memuat catatan **"Harga Beli diabaikan di 50 baris — kolom itu hanya berlaku untuk tipe tertentu"**, diringkas per kolom (bukan per baris: laporan lima puluh baris tidak akan dibaca, sedangkan satu baris dengan angkanya langsung memberi tahu bahwa ini pola, bukan salah ketik sekali).

Ini **bukan** error dan tidak diberi warna merah: filenya tidak salah, isinya cuma tidak berlaku di tipe itu. Kolom yang **kosong** juga tidak ikut dilaporkan — kalau ikut, setiap impor menu biasa akan memunculkan catatan tentang kolom yang memang sengaja dikosongkan, dan catatan yang selalu muncul berhenti dibaca.

## Resep kosong yang tidak bisa diperbaiki lewat impor

Gejala yang dilaporkan: *"produknya sudah ada, tapi tetap belum bisa masuk ke resep, sebagian besar seperti ini."* Layarnya menampilkan "Resep ini kosong — bahannya tidak pernah tersimpan", bahannya ada di Master Produk, dan impor ulang tidak memperbaikinya.

Penyebab pertama sudah diketahui: `saveRecipe` lama mengerjakan tiga perintah HTTP terpisah, dan kalau yang ketiga tidak sampai, baris resepnya tertinggal tanpa bahan (`0082` menjadikannya satu transaksi + membersihkan sisanya).

Yang belum ketahuan adalah **kenapa keadaannya tidak bisa keluar sendiri.** Pengimpor mengukur "resep sudah ada" dari **adanya baris**, bukan dari isinya:

```js
const hasRecipe = new Set(recipesFull.map((r) => `${r.product_id}|${r.mode}`));
…
if (hasRecipe.has(`${p.id}|${mode}`)) { skipped++; errors.push('dilewati — resep varian ini sudah ada'); continue; }
```

Jadi resep kosong dihitung sebagai "sudah ada". Tiap impor ulang menjawab *"dilewati, resep sudah ada, ubah lewat tombol Ubah di tabel"*, sementara layarnya tetap bilang resepnya kosong. Dua pesan yang saling bertentangan, dan yang tersisa buat penggunanya cuma membuka serta mengisi ratusan resep satu per satu — justru pekerjaan yang mau dihindari dengan mengimpor.

`petaResep()` sekarang memisahkan **berisi** dari **kosong**, dan pengimpor hanya melewati yang berisi. Resep kosong diisi, lalu dilaporkan (*"resep yang tadinya kosong sekarang terisi"*) supaya perbedaannya dengan "ditambahkan baru" tetap terlihat.

Tiga hal kecil yang ikut dikunci tes: `items` yang tidak ada sama sekali diperlakukan sama dengan array kosong (dua bentuk yang sama artinya — membedakannya akan menyisakan sebagian resep tetap tidak bisa diperbaiki); pemisahannya **per varian**, bukan per produk (satu menu bisa punya Standalone berisi dan Dilayani CK kosong); dan baris resepnya **tidak dihapus dulu** sebelum diisi, karena menghapus lebih dulu membuka lagi celah setengah jadi yang sama.

Dikunci `tools/test-impor-ulang.mjs` (69 kasus), tiga sabotase merah termasuk mengembalikan bug aslinya persis.

## "Resep kosong" yang sebenarnya tidak kosong — potongan 1.000 baris

Ini penyebab sesungguhnya dari laporan *"produknya sudah ada, tapi tetap belum bisa masuk ke resep, sebagian besar seperti ini"*. Dua perbaikan sebelumnya (0082 dan impor yang tidak lagi melewati resep kosong) benar, tapi keduanya menangani **akibat**.

Petunjuk yang membongkarnya ada di tangkapan layar pengguna sendiri: panelnya menulis "Resep ini kosong", sementara **editor resep yang sama menampilkan bahannya lengkap** — Ayam Utuh 1200 gr, Bawang Merah 200 gr. Satu database, dua layar, isi berbeda.

Bedanya ada di cara bertanya:

| | Query | Hasil |
|---|---|---|
| Editor | `recipe_items` **satu resep** | selalu jauh di bawah batas → utuh |
| Panel & tabel | `recipe_items` **seluruh BU sekaligus** | dipotong di ~1.000 baris |

PostgREST membatasi jawaban pada sekitar 1.000 baris kalau tidak diminta lain, dan **potongan itu bukan error** — jawabannya sukses, cuma kurang. Dengan 785 produk, bahan resep satu BU melewati seribu baris dengan mudah; resep yang kebetulan berada di belakang antrean pulang tanpa bahan.

Yang membuatnya sulit sekali ditemukan: aplikasinya berjalan lama tanpa gejala apa pun, lalu mulai kehilangan data begitu tabelnya tumbuh. Tidak ada perubahan kode yang bisa disalahkan, tidak ada error yang bisa dicari, dan gejalanya ("resepnya kosong") menunjuk ke tempat yang salah — sampai membuat saya menulis pesan yang dengan yakin menuduh penyimpanan terputus.

`js/core/ambil-semua.js` mengambil bertahap sampai habis. Tiga keputusan di dalamnya:

- **Maju sebanyak yang DITERIMA, bukan yang diminta.** Server boleh punya batas sendiri yang lebih kecil dari ukuran halaman kita.
- **Berhenti hanya saat halaman kosong** — kecuali server menyebutkan jumlah totalnya. Berhenti pada "halaman lebih kecil dari yang diminta" adalah bug yang sama persis dengan angka berbeda; **tes yang menemukannya**, bukan saya. Pemanggil menyertakan `{ count: 'exact' }` supaya tidak perlu permintaan penutup.
- **Ada batas putaran.** Server yang mengabaikan penomoran halaman akan membuat aplikasinya menggantung selamanya — kegagalan yang lebih buruk daripada data yang kurang.

Daftar id untuk `.in(...)` juga dipecah: seribu UUID di query string menghasilkan URL puluhan kilobyte yang ditolak sebagian perantara jaringan dengan galat yang tidak menyebut sebabnya.

Yang sudah diperbaiki: `listProducts` (785 produk — tinggal sedikit lagi menyentuh batas), `listRecipesFull` (dua query), `listStockBalances` (satu baris per outlet × produk — yang terpotong tampil sebagai **stok 0**), dan `listIncomingDispatches` (kiriman yang belum dikonfirmasi; kalau terpotong, barang yang sudah berangkat tidak pernah muncul untuk diterima).

`tools/audit-ambil-terpotong.cjs` menjaga 26 pembacaan tabel yang bisa tumbuh. Tujuh **dikecualikan dengan alasan tertulis** (`baris-terbatas: …`) — bahan satu resep, item satu kiriman, reservasi satu tanggal; memaksanya bertahap cuma menambah permintaan tanpa menambah keamanan. Pengecualian tanpa alasan tidak diterima: setahun lagi tidak ada yang bisa membedakannya dari kelalaian.

Dikunci `tools/test-ambil-semua.mjs` (26 kasus, server tiruannya **memotong seperti aslinya** — tes dengan server yang jujur tidak akan pernah menangkap bug ini). Lima sabotase merah.

## Koreksi presensi: menambah jam pulang saja

Kasus yang paling sering terjadi — staff lupa absen pulang, NBM-nya jadi tidak bisa dihitung — justru satu-satunya yang **mustahil** dilakukan. Sebabnya dua, bertumpuk:

**1. Isian tanggalnya selalu terbuka kosong.** Dialog koreksi mengisi nilai awalnya dengan membaca **teks yang tertulis di sel tabel**, lalu memasukkannya ke `new Date()`:

```js
const currentIn = row.children[5].textContent;   // "17 Agu, 08.15"
value: toInputFormat(currentIn)                  // new Date(...) -> Invalid Date -> ''
```

Teks itu diformat gaya Indonesia dan tidak bisa dibaca balik. Karena Clock In ditandai `required`, tombol simpan tidak pernah bisa ditekan. Teks itu bahkan tidak memuat **tahun** — andai admin mengetik ulang jam masuknya, ia mengetik dari tebakan.

**2. Koreksi menulis ulang seluruh baris, bukan menambal.** `correctAttendanceRecord` selalu mengirim `clock_in_at`, `clock_out_at`, dan `notes` sekaligus. Jadi membetulkan salah satu berarti menimpa yang lain dengan apa pun yang kebetulan ada di dialog — dan kalau isiannya kosong, jam pulang yang sudah benar ikut terhapus tanpa diminta.

Sekarang: nilai aslinya dibaca sebagai **ISO dari atribut baris**, jam masuk **tidak wajib** (kosong = jangan sentuh), dan penyimpanannya menambal. Tiga hal yang disengaja:

- **Mengosongkan isian ≠ menghapus.** Menghapus jam pulang tetap bisa, tapi lewat centang terpisah — bukan sebagai akibat samping isian kosong. Jam pulang yang hilang diam-diam tidak menghasilkan error, cuma NBM yang berkurang di rekap gaji bulan itu.
- **Jam pulang lebih awal dari jam masuk ditolak**, dan dibandingkan terhadap **nilai akhir** — termasuk jam masuk yang tidak disentuh. Memeriksa hanya yang diketik akan meloloskan justru bentuk koreksi yang paling sering dipakai di sini. Selisih negatif tidak error di mana pun; ia jadi jam kerja negatif yang ikut dijumlahkan ke rekap.
- **Yang berubah disebutkan namanya** di notifikasi ("Jam pulang: (kosong) → 17 Agu 2026, 17.00"), bukan cuma "Presensi dikoreksi". Koreksi ini memengaruhi gaji.

`keInputLokal()` memakai waktu **lokal**, bukan `toISOString()`: di WIB selisihnya 7 jam — cukup untuk memindahkan presensi malam ke hari sebelumnya di layar admin.

Dikunci `tools/test-koreksi-presensi.mjs` (27 kasus). Lima sabotase merah, termasuk mengembalikan perilaku lama "selalu kirim kedua kolom". `toInputFormat()` yang jadi biang masalahnya dihapus, bukan dibiarkan yatim — dan `audit-nama-tak-dikenal` menangkap impor yang belum masuk sebelum sempat jadi bug.

## Daily Activities: pekerjaan yang tidak harian

Ganti minyak tiap 2 hari, kuras tandon tiap 7 hari. Selama semuanya harian, dua hal buruk terjadi sekaligus: daftar staff penuh item yang hari ini memang tidak perlu dikerjakan, dan rekap menghitungnya sebagai "tidak dikerjakan" **setiap hari** — sehingga angka kepatuhannya berhenti berarti apa-apa.

**Dasar hitungannya: dari terakhir dikerjakan**, bukan dari tanggal tetap. Untuk pekerjaan seperti ini yang penting adalah **jarak** antar pengerjaan ("minyak tidak boleh lebih dari 2 hari"), bukan jatuh pada tanggal ganjil. Kalau kemarin libur dan baru dikerjakan hari ini, hitungan berikutnya dimulai dari hari ini.

Cara ini biasanya punya kelemahan terkenal — *"kalau tidak pernah dikerjakan, ia tidak pernah muncul lagi"* — dan itu **tidak berlaku di sini**, bukan karena kebetulan: item yang belum pernah dikerjakan dianggap jatuh tempo, dan item yang lewat jadwalnya **tetap** jatuh tempo tiap hari sampai benar-benar dicentang. Jadi pekerjaan yang diabaikan justru makin menonjol.

Efek sampingnya menyenangkan: **"kalau terlewat" tidak butuh mekanisme tersendiri.** Satu aturan yang sama menghasilkan carry-over dengan sendirinya.

Empat keputusan yang layak dicatat:

- **Per outlet, bukan per item.** Satu item bisa berlaku di beberapa outlet (0054/0076). Gading Serpong mengganti minyak hari ini tidak boleh membuat item itu hilang dari layar Sentul — di sana pekerjaannya belum dikerjakan.
- **Hanya yang `checked` yang dihitung.** Item yang dibuka tapi tidak dicentang bukan pekerjaan yang selesai; menghitungnya akan menunda kemunculan berikutnya untuk pekerjaan yang justru belum dilakukan.
- **Gagal baca riwayat → semua item muncul**, bukan kosong. Memihak ke arah menampilkan pekerjaan yang mungkin tidak perlu, bukan menyembunyikan yang perlu. Sama alasannya dengan penanganan gagal-baca yang sudah ada di modul ini.
- **Disaring terhadap tanggal yang sedang dilihat**, bukan hari ini. Staff bisa membuka tanggal kemarin untuk melanjutkan sesi yang tertinggal; menyaringnya dengan hari ini akan menampilkan daftar yang berbeda dari yang berlaku hari itu.

Di layar staff, item berjadwal diberi keterangan ("tiap 7 hari") dan yang lewat diberi peringatan dengan **angkanya** ("tertunda 5 hari") — beda antara telat sehari dan telat dua minggu adalah beda antara kelalaian kecil dan sesuatu yang harus ditanyakan.

Pratinjau di sisi admin ditulis sebagai **perkiraan, dengan alasannya**: karena hitungannya dari terakhir dikerjakan, tanggal kedua dan seterusnya mengandaikan itemnya dikerjakan tepat pada tanggal sebelumnya. Menyebutnya "jadwal" akan membuat admin menjanjikan ke stafnya sesuatu yang tidak dijamin sistemnya.

Yang **diperiksa dan ternyata sudah benar**: rekap membaca item **dari run**-nya (`getRunItems`), bukan dari seluruh daftar item — jadi item yang bukan jadwalnya tidak pernah masuk run dan tidak bisa terhitung "tidak dikerjakan". Tidak ada perubahan yang diperlukan di sana.

Dikunci `tools/test-jadwal-item.mjs` (45 kasus, termasuk lintas bulan, lintas tahun, dan 29 Februari 2028). Dari enam sabotase, **lima merah dan satu lolos** — dan yang lolos memang bukan penjaga: `Date.parse` sudah mengurai tanggal polos sebagai UTC menurut spesifikasi, jadi `T00:00:00Z` di situ adalah penegasan, bukan pengaman. Dicatat apa adanya di kodenya; yang menjadikannya bebas zona waktu adalah `.slice(0, 10)`.

## Tampilan HP: soal breakpoint, dan soal yang sebenarnya

Pertanyaannya: apakah 360 / 390 / 412–430 / 768 sudah sesuai? Jawaban jujurnya **daftar itu masuk akal sebagai perangkat uji, tapi tidak cocok dipakai sebagai breakpoint CSS**, dan menambahkannya tidak akan memperbaiki keluhannya.

Yang ada sekarang: **768** (5×), **560** (3×), plus 620/720 untuk arah sebaliknya. Tidak ada satu pun di bawah 560 — artinya 360, 390, dan 430 semuanya menerima tata letak yang sama persis. Menambah tiga breakpoint baru hanya berguna kalau ada yang benar-benar **berubah** di sana; breakpoint yang tidak mengubah apa-apa cuma menambah tempat untuk salah.

Yang menentukan bukan jenis perangkat, melainkan **apakah barisnya masih muat**. Ponsel dalam mode lanskap (≈740px) dan jendela desktop yang disempitkan punya masalah yang sama dengan ponsel 360px, dan keduanya tidak akan pernah tertangkap ambang yang dipatok ke "lebar ponsel".

### Yang diperiksa dan hasilnya

| Diperiksa | Hasil |
|---|---|
| `min-width` yang memaksa halaman menggulir di 360px | **Tidak ada.** Satu-satunya ≥320px ada di dalam `.table-scroll`, jadi ia menggulir di wadahnya, bukan menggeser halaman |
| Target sentuh tombol | **Terbalik** — lihat bawah |
| Lebar tabel di Staff App | 1 tabel 8 kolom, 3 tabel 7 kolom, 1 tabel 6 kolom |

**Tombolnya justru dikecilkan di HP.** Bawaannya `min-height: 44px`, lalu di dalam `@media (max-width: 768px)` diturunkan jadi **40px**. Arahnya kebalikan dari yang seharusnya: jari lebih besar dan kurang presisi daripada kursor, dan 44px adalah ambang yang dipakai pedoman sentuh Apple maupun Google. Di layar sempit tombol yang meleset berarti mengulang seluruh alur pengisian. Sudah dijadikan 44px, termasuk tombol 🏠 yang paling sering ditekan.

### Masalah yang sebenarnya: tabel 6–8 kolom

Gulir mendatar dengan kolom pertama dibekukan memang menampilkan semuanya, tapi menuntut penggunanya menggeser bolak-balik sambil mengingat kolom mana yang sedang dilihat. Untuk **membaca** masih bisa; untuk **mengisi** ia berarti geser kanan, ketik, geser kiri untuk memastikan barisnya benar. Stok Opname sudah lebih dulu meninggalkan bentuk tabel karena alasan ini.

Sekarang caranya bisa dipakai ulang: kelas `kartu-sempit` membuat barisnya **menumpuk jadi kartu** di ≤560px, dengan judul kolom di kiri tiap nilai. Dipasang di Reservasi (8 kolom), Aset (7), Kas (7), Pengiriman (6), dan Cuti (5).

Tiga hal yang disengaja:

- **Judul tabel disembunyikan dari mata, bukan dari pembaca layar** (`clip`, bukan `display:none`) — hubungan sel dengan judulnya tetap utuh bagi yang memakainya.
- **Kolom pertama jadi judul kartu**, tanpa label, dengan garis pemisah. Tanpa ini tiap kartu dimulai dengan "Kode: RSV-001" yang mengulang hal yang sudah jelas.
- **Isian di dalam kartu memakai lebar penuh** dengan tinggi minimum 44px — inilah yang menghilangkan geser-mendatar saat mengisi.

`tools/audit-tabel-kartu.cjs` menjaga agar setiap sel di tabel semacam ini punya `data-label`. Sel yang lupa diberi label tidak menghasilkan error — ia cuma muncul sebagai angka telanjang di tengah kartu yang sel lainnya berlabel rapi, dan itu **lebih** membingungkan daripada tabel tanpa label sama sekali. Pada jalan pertamanya audit ini menemukan **6 sel** yang terlewat, semuanya di baris yang dirender fungsi pembantu di luar blok `<table>`-nya — persis tempat yang luput kalau labelnya dipasang "di sekitar tabel".

### Modul Menu: bukan jumlah kolomnya, tapi isiannya

Tangkapan layar penggunanya menunjukkan modul **Menu** di Staff App: kolom "Jumlah tersedia" — yang berisi kotak isian — **terpotong di tepi kanan**, dan panel bahan yang terbuka di bawahnya ikut meleset keluar layar.

Tabelnya cuma **tiga kolom**, jadi ia lolos dari saringan "6–8 kolom" di atas. Yang membuatnya menderita bukan lebar tabelnya melainkan **ada isian di dalamnya**: `.table-scroll` memakai `width: max-content`, jadi kotak isiannya duduk di luar layar dan harus digeser dulu — untuk tiap menu, satu per satu.

Ini menegaskan aturan yang lebih baik daripada menghitung kolom: **tabel yang berisi isian harus jadi kartu di layar sempit, berapa pun kolomnya.** Membaca sambil menggeser masih bisa ditoleransi; mengisi sambil menggeser tidak.

Modul Menu sekarang ikut `kartu-sempit`, termasuk tabel bahan di panel yang bisa dibuka. Dua penyesuaian kecil menyertainya:

- **Baris rincian menempel pada kartu induknya** (`margin-top: -8px`, sudut atas rata). Tanpa itu ia mengambang sebagai kartu terpisah yang tidak jelas milik menu yang mana — persis kebingungan yang mau dihilangkan.
- **Sel ber-`colspan` dikecualikan dari gaya "judul kartu"**. Tanpa pengecualian ini, panel rincian yang terbuka tampil sebagai judul tebal bergaris bawah.

Judul kolom `/menu` juga diganti jadi **"Per menu"** — singkatan yang hemat tempat di kepala tabel jadi tidak terbaca begitu ia dipakai sebagai label di sebelah nilainya.

**Yang sengaja TIDAK diubah:** tabel 3–4 kolom yang hanya dibaca (Stok, Penjualan, Produksi, Master Produk staff). Di sana kartu justru merugikan — tinggi halamannya jadi tiga kali lipat untuk data yang sebenarnya sudah muat. Batasnya bukan jumlah kolom, melainkan apakah ada yang perlu diketik.

### Dua bug yang ditemukan saat memeriksa ulang

**1. Baris yang disembunyikan ikut terbuka di mode kartu.** Aturan `display:block` untuk `tr`/`td` berasal dari stylesheet penulis, dan itu **mengalahkan `[hidden] { display:none }` bawaan browser**. Akibatnya di modul Menu, seluruh panel bahan yang seharusnya tertutup terbuka sekaligus begitu layarnya sempit — halamannya jadi berkali-kali lebih panjang dan tombol buka/tutupnya berhenti berarti. Tidak ada error; hanya halaman yang tiba-tiba raksasa. Ditutup dengan `tr[hidden] { display: none }` yang eksplisit.

Panel yang disembunyikan di Kas dan Pengiriman diperiksa juga — keduanya `<div>`, bukan `<tr>`, jadi tidak terpengaruh.

**2. Sel `colspan` diperlakukan sebagai judul kartu.** Baris "Belum ada data" tampil tebal dengan garis bawah, seolah judul sebuah kartu kosong. Dikecualikan.

Sisa yang lebih kecil: bayangan pemisah kolom beku ikut dimatikan di mode kartu — ia menggambar garis tegak di kanan judul kartu, sisa dari tata letak yang sudah tidak berlaku.

### Item berjadwal lenyap tepat setelah dicentang

Ditemukan saat memeriksa ulang modul Daily Activities, dan ini **regresi yang saya buat sendiri** di fitur jadwal.

Begitu item berjadwal dikerjakan hari ini, "terakhir dikerjakan" jadi hari ini, jatuh temponya pindah ke beberapa hari lagi, dan penyaring membuangnya. Staff menekan kirim lalu melihat pekerjaannya **menghilang** — tanpa tanda apakah tersimpan.

Yang membuatnya jelas salah: modul ini punya keputusan tertulis untuk **selalu** menampilkan item yang sudah dikerjakan, karena "apa saja yang sudah beres" adalah pertanyaan paling sering di tengah shift. Aturan jadwal diam-diam membatalkannya.

`saringJatuhTempo()` sekarang menerima daftar item yang **sudah tercatat di run yang sedang dilihat**, dan item itu selalu ditampilkan apa pun jadwalnya — sekaligus tidak ditandai tertunda, karena justru itu yang paling tepat waktu.

Satu catatan jujur soal tesnya: sabotase yang mencabut pembersihan tanda "tertunda" **lolos** di percobaan pertama, karena fixture-nya memakai peta riwayat yang sudah diperbarui sehingga angkanya kebetulan 0. Skenario nyatanya justru peta yang **basi** — riwayat diambil saat layar dibuka, lalu staff mencentang itemnya, dan sampai layarnya dimuat ulang peta masih menyebut tanggal lama. Tanpa pembersihan, item yang baru saja beres berteriak "tertunda 5 hari" — cukup untuk membuat orang mengerjakannya dua kali. Fixture-nya diganti; sekarang sabotasenya merah.

### Yang belum bisa saya pastikan

Semua di atas diperiksa dari **kode**, bukan dari layar sungguhan — saya tidak bisa membuka aplikasinya di HP. Yang tidak terjangkau cara ini: teks yang terpotong karena nama produk kepanjangan, kartu yang terlalu tinggi sehingga perlu banyak gulir, dan apakah 560px ternyata terlalu sempit atau terlalu lebar untuk kasus nyatamu. Itu perlu dicoba langsung.

## Stok Opname bernomor, dikerjakan bersama

Sebelumnya opname langsung menulis penyesuaian stok per item, tanpa nomor dan tanpa riwayat — yang tersisa cuma pergerakan `adjustment` berserakan di antara penerimaan dan transfer, dan tidak ada tempat yang bisa menjawab "opname tanggal 17 hasilnya apa".

**Alur barunya:** admin membuka sesi → staff mengisi hitungan lewat Staff App, boleh diubah berkali-kali → admin menutup. **Stok tidak bergerak sama sekali sampai penutupan.**

Empat hal yang menentukan bentuknya:

- **Satu sesi terbuka per outlet, dijamin database** lewat unique index parsial (`where status = 'open'`) — bukan diserahkan pada disiplin orangnya. `buka_opname()` sengaja tidak error kalau sesinya sudah ada: "mulai" dan "lanjutkan" adalah niat yang sama.
- **Membuka/menutup/membatalkan = Admin BU & Super Admin.** `is_bu_admin()` dipakai **apa adanya**; fungsinya tidak disentuh. Ia dipakai 55 policy lain — mengubah isinya untuk keperluan opname akan diam-diam menggeser wewenang di kas, presensi, reservasi, dan produk sekaligus. Menambah pemakaian aman; mengubah fungsinya tidak.
- **Hitungan terakhir menang, yang lama disimpan** di `sebelumnya`. Kalau dua orang menghitung 12 dan 40 untuk barang yang sama, angka mana pun yang dipakai, yang justru penting adalah selisihnya sebesar itu — salah satu menghitung tempat yang keliru. Item semacam itu ditandai ⚠ dan disebut sebelum sesi ditutup.
- **Yang tidak dihitung tidak disentuh.** Opname parsial sah. Kebalikannya akan menghapus stok gudang hanya karena orangnya belum sampai ke rak itu.

### Bug yang ditemukan dari satu pertanyaan

Waktu memastikan alurnya, ketahuan `system_qty` tidak ikut diperbarui saat item dihitung ulang:

> Jam 10 dihitung 92, potret sistem 100. Siang masuk nota 50 (stok jadi 150). Jam 14 dihitung ulang jadi 145 — potretnya masih 100, jadi selisihnya **+45**, dan penutupan menghasilkan stok **195** alih-alih 145.

Salah 50 unit, tanpa error. Potret sistem sekarang ikut diperbarui tiap kali dihitung ulang.

Yang menarik: aritmetika selisihnya sendiri **sudah benar** untuk barang masuk di tengah sesi, karena penutupan menerapkan *delta*, bukan menimpa angka absolut. 92 saat sistem 100 → −8; nota 50 masuk → 150; ditutup → 142. Dan 92 + 50 memang 142. Yang rusak hanya kalau potretnya basi.

### Kotak hitungan sengaja dibiarkan kosong

Permintaan awalnya: kotak isian langsung terisi stok sistem. Itu tidak dibangun, dan alasannya disetujui — kalau kotaknya sudah terisi angka sistem, tindakan termudah (simpan tanpa melihat rak) menghasilkan selisih nol untuk semua barang. Opname berubah dari *menghitung* jadi *membenarkan apa yang sistem sudah percaya*, dan hasilnya laporan bersih tanpa error yang tidak berarti apa-apa.

Yang dipakai: stok sistem tampil sebagai **teks di sebelah kotak**, kotaknya kosong, selisih dihitung hidup saat mengetik. Kotak terisi berarti ada orang yang benar-benar menghitung.

### "Batalkan sesi"

Menutup tanpa menyentuh stok, alasan wajib diisi. Perlu ada karena tanpa itu, sesi yang telanjur diisi ngawur memaksa admin memilih antara dua hal buruk: menerapkan angka ngawur ke stok, atau membiarkan sesinya terbuka selamanya sehingga opname berikutnya tidak bisa dimulai. Hitungannya tidak dihapus — yang dibatalkan akibatnya pada stok, bukan catatan bahwa ada orang menghitung.

Laporannya (`laporan-opname.js`, 28 kasus) memisahkan **nilai kurang dan lebih**, tidak menjumlahkannya jadi angka bersih: kehilangan Rp 2 juta yang tertutup kelebihan Rp 2 juta bukan "impas" — itu dua masalah, dan nol menyembunyikan keduanya. Lima sabotase merah, termasuk membalik arah selisih.

## Terima dari supplier: per nota, bukan per barang (migration `0084`)

Penerimaan lama menuntut **satu dialog per produk**. Untuk nota berisi belasan item itu belasan kali buka dialog → pilih produk → ketik jumlah → simpan. Dan sesudahnya tidak ada satu pun tempat yang bisa menjawab *"nota nomor berapa isinya apa saja"* — yang tersisa hanya pergerakan `receive` berserakan, tercampur transfer dan opname.

**Bentuk barunya sengaja meniru Order ke CK:** satu layar, banyak barang, satu tombol simpan, satu foto nota, satu nomor. Pemilih barangnya memakai `createItemPicker` yang **sama persis** dengan Order — bukan salinan. Dua layar yang mengerjakan hal serupa dengan kode berbeda akan menyimpang, dan yang paling mungkin menyimpang justru cara membaca angka jumlahnya (koma desimal dari HP vs titik).

**Nomornya dibuat server** (`TRM-YYMMDD-XXXX`), bukan diketik orang. Nomor yang diketik akan bentrok begitu dua outlet menerima barang di hari yang sama.

### Foto nota boleh menyusul

Nota fisik sering datang beberapa jam setelah barangnya. Mewajibkan fotonya berarti stok tidak tercatat sampai kertasnya ada — dan yang terjadi di lapangan bukan "menunggu", melainkan stok tidak dicatat sama sekali. Jadi fotonya opsional, dan riwayat menampilkan **"belum ada"** berwarna merah supaya kekurangannya kelihatan, bukan terlupakan.

Menambahkan foto belakangan memanggil `ubahNota(id, { photoPath, items: null })`. `items: null` berarti **jangan sentuh barangnya** — mengirim ulang daftar barang di situ akan menghasilkan pergerakan penyeimbang untuk perubahan yang tidak pernah diminta siapa pun.

**Fotonya diunggah SEBELUM notanya disimpan.** Kalau urutannya dibalik dan unggahannya gagal, notanya sudah telanjur tersimpan tanpa foto — dan tidak ada yang tahu bahwa fotonya pernah dipilih. Karena itu bucket `receipt-photos` diberi policy berdasarkan **nama foldernya** (`(storage.foldername(name))[1]` = outlet id): saat fotonya naik, baris notanya memang belum ada untuk dijadikan acuan.

### Sisi Admin Portal: tab "Nota Terima"

Riwayat per nomor + rincian + unduh xlsx. Rentang tanggalnya memakai **tanggal nota**, bukan waktu input — itu yang dipakai mencocokkan tagihan.

Yang menentukan angkanya benar: **`unit_cost` yang tercatat di nota itu didahulukan, HPP produk cuma cadangan.** `unit_cost` = harga yang benar-benar dibayar saat itu; HPP = harga yang berlaku sekarang. Nota bulan lalu yang dinilai dengan harga hari ini menghasilkan total yang tidak pernah cocok dengan tagihan mana pun — dan tidak akan tampak salah, karena angkanya tetap masuk akal.

Barang tanpa harga ditulis **"-", bukan 0**, plus penanda "sebagian barang belum berharga". Nol membuat total terlihat sah padahal lebih kecil dari seharusnya.

`laporan-nota.js` diuji 41 kasus; empat sabotase merah, termasuk menukar urutan harga dan mengubah `??` jadi `||` (yang membuat **harga bonus Rp 0** diam-diam jatuh ke HPP, sehingga nota barang gratis jadi bernilai).

### Bug yang ditemukan audit baru: tombol unduh yang tidak mungkin ditekan

`infoDialog()` mengembalikan Promise yang selesai ketika dialognya **ditutup**. Jadi pola ini terlihat benar tapi tidak pernah bekerja:

```js
await infoDialog({ bodyHtml: '<button id="unduh">Unduh</button>' });
document.getElementById('unduh').addEventListener('click', …);   // ← mati
```

Yang membuatnya lolos: `getElementById` **masih menemukan** elemennya (overlay baru dihapus 200 ms kemudian), jadi tidak ada error, tidak ada `null`, tidak ada apa pun di console. Tombolnya tampak normal dan tidak melakukan apa-apa selamanya.

Tombol **"⬇ Unduh Excel" di dialog rincian Stok Opname mati sejak dibuat** karena ini. `infoDialog` sekarang menerima `onReady(body, { close })` — satu-satunya tempat yang dijalankan selagi dialognya hidup — dan `tools/audit-tombol-dialog.cjs` menolak setiap `infoDialog` yang isinya memuat `<button>/<input>/<select>/<textarea>` tanpa `onReady`.

Auditnya langsung menemukan kasus ketiga yang tidak saya ketahui: tombol PDF/xlsx dokumen kiriman (`dokumen-ui.js`) mencari `document.querySelector('.modal-overlay:last-of-type')`. Itu kebetulan bekerja — `:last-of-type` menyeleksi `<div>` terakhir di antara saudaranya, bukan `.modal-overlay` terakhir. Satu `<div>` lain yang menyusul di `<body>` sudah cukup membuatnya meleset, dan `?.` menelan hasilnya diam-diam.

**Sabotase pertama pada audit ini lolos**, dan itu memberi tahu sesuatu: auditnya mencari kata `onReady` di mana saja, termasuk di dalam **komentar yang menjelaskan onReady** — komentar yang justru paling mungkin ada di tempat yang pernah salah. Sekarang komentar dibuang dulu lewat pemindai karakter, dan yang dicari adalah nama properti (`onReady:`). Menyebut namanya tidak sama dengan memakainya. Tiga sabotase berikutnya merah semua.

## FK kolom "siapa": `user_profiles`, bukan `auth.users` (migration `0086`)

Tab **Opname** di Admin Portal mati total dengan:

```
Could not find a relationship between 'stock_counts' and 'user_profiles' in the schema cache
```

Sebabnya: `0084` dan `0085` — dua-duanya baru — mendeklarasikan kolom pelakunya `references auth.users(id)`, sementara **20+ tabel lain** di repo ini konsisten memakai `references user_profiles(id)`.

Yang membuat ini pantas dicatat: **datanya tidak salah sama sekali.** `user_profiles.id` memang `auth.users.id` (0001 baris 95), jadi nilai di kolomnya benar dan terlihat wajar kalau dibuka di SQL Editor. Yang salah hanya ke mana FK-nya menunjuk — dan PostgREST menyusun embed dari FK yang benar-benar ada. `user_profiles!opened_by(full_name)` bukan sekadar tidak optimal; relasinya memang tidak ada.

Penolakannya juga tidak setengah-setengah: **satu embed yang gagal membatalkan seluruh query.** Bukan kolom nama yang kosong — seluruh daftar sesi opname hilang.

`0086` mengarahkan ulang FK-nya, dan diakhiri `notify pgrst, 'reload schema'`. Baris terakhir itu penting: tanpa penyegaran cache, errornya **tidak berubah sama sekali** meski constraint-nya sudah benar — gejalanya identik dengan sebelum diperbaiki, dan kesimpulan yang paling mudah diambil ("migrationnya tidak jalan") justru yang salah.

`reservations.deposit_by` (dari `0079`) punya cacat yang sama tapi **belum pernah bergejala** — tidak ada layar yang meng-embed nama lewat kolom itu. Ikut diperbaiki justru karena begitu: perangkap yang diam adalah perangkap yang akan diinjak nanti, oleh orang yang wajar saja mengira polanya sudah seragam.

### Kenapa audit yang ada tidak menangkapnya

Ini yang paling perlu diakui. Repo ini sudah punya `audit-embed-ambigu` (memastikan embed menyebut kolom FK-nya) dan `audit-kolom-tabel` (983 pemakaian kolom diperiksa terhadap skema). **Keduanya hijau untuk kode yang rusak ini** — embed-nya memang menyebut kolomnya dengan benar, dan kolomnya memang ada.

Yang tidak diperiksa siapa pun: apakah FK-nya menunjuk ke **tabel yang di-embed**. `audit-fk-pelaku.cjs` sekarang membaca seluruh migration secara berurutan (jadi perbaikan di migration belakangan ikut dihitung, persis seperti di database sungguhan), lalu mencocokkan setiap `user_profiles!kolom` di JS dengan FK yang berlaku. 33 embed diperiksa terhadap 162 FK. Sabotase yang mengembalikan bug aslinya: merah.

### Kerusakannya jauh lebih luas dari perlunya

Waktu bug yang sama muncul di Staff App (`goods_receipts`), saya periksa lagi dan menemukan hal yang lebih memalukan daripada FK-nya sendiri: **nama penginput yang di-embed itu tidak pernah digambar di layar mana pun.** Dua layar mati total demi satu kolom yang tidak dipakai siapa pun.

Di PostgREST ini bukan sekadar mubazir. **Embed yang gagal membatalkan SELURUH query** — bukan kolomnya yang kosong, melainkan seluruh daftarnya hilang. Jadi setiap embed adalah satu cara tambahan untuk gagal, dan yang tidak digambar seharusnya tidak diminta.

`audit-embed-mubazir.cjs` menangkap **empat lagi** yang sudah lama ada: `creator` di Aset, `creator` + `reviewer` di Reservasi, dan `penutup` di Opname. Yang di Aset dan Reservasi dihapus; `penutup` justru **ditampilkan** — siapa yang menutup sesi opname itu informasi yang berarti, karena penutupanlah yang menggerakkan stok. Nama penginput nota juga sekarang tampil sebagai kolom **Diinput** di Admin Portal, dan `riwayatNota()` hanya memintanya lewat `denganPembuat: true` — Staff App tidak memakainya, jadi tidak perlu memikulnya.

**Audit ini menangkap sebagian, bukan semuanya, dan itu perlu dikatakan.** "Dipakai" dicari di seluruh `js/`, jadi nama alias yang sama di modul lain akan menutupi temuan — `pembuat` juga dipakai dokumen Dispatch, dan sabotase membuktikan bahwa itu memang menutupi. Versi berbasis grafik import sempat dicoba supaya lebih presisi lalu dibuang, karena modul pembantu seperti `dokumen.js` menerima datanya lewat **parameter**, bukan import, sehingga menghasilkan tiga temuan palsu pada kode yang benar. Audit yang berteriak pada kode benar akan diabaikan, dan audit yang diabaikan sama dengan tidak ada. Cara termurah menutup sisanya: jangan pakai nama alias yang sama di dua modul.

Satu lagi yang layak dicatat: sabotase pertama pada audit ini **lolos**, dan penyebabnya justru perbaikan yang baru saja saya buat — begitu daftar kolomnya dipindah ke variabel (`const kolom = '…' + (…)`), embednya tidak lagi berdekatan dengan `.select(`, dan detektor berbasis kedekatan berhenti melihatnya. Sekarang embed dicari di dalam string literal, dengan syarat nama tabelnya benar-benar ada di skema.

## Bahan menipis: stok ÷ resep = cukup berapa porsi (migration `0087`, diubah `0091`)

Kartu **Inventory** di Staff App bernama **Bahan** — istilah yang dipakai orang yang berdiri di gudang, bukan yang membaca laporannya. Diganti lewat `pakaiLabelStaff()`, **bukan** `update modules set name`: kolom itu juga dipakai layar admin.

```
batas (satuan bahan)
  = batas manual                       kalau ada barisnya
  = takaran rata-rata × porsi minimum  kalau tidak
```

**Perhitungannya di `js/`, bukan SQL.** Membentangkan resep secara rekursif sudah ada dan teruji di `hpp.js`; menulisnya ulang di SQL berarti dua sumber kebenaran yang pasti menyimpang — dan yang menyimpang lebih dulu adalah yang jarang diperiksa.

### Kenapa porsi, bukan hari (0091 mengganti 0087)

Versi pertama menghitung pemakaian/hari dari penjualan 28 hari terakhir × resep. Itu menuntut penjualan diinput rajin setiap hari — dan outlet yang belum pernah mengisinya mendapat pemakaian nol untuk semua bahan, sehingga daftarnya selalu kosong. **Layar yang selalu bilang "tidak ada yang menipis" persis sama tidak bergunanya dengan layar yang tidak ada.**

"Cukup berapa porsi lagi" hanya butuh dua hal yang memang selalu ada: stok dan resep. Ia bekerja di hari pertama outlet dipakai. Admin menetapkan satu angka porsi minimum per outlet, berlaku untuk semua menu sekaligus — tidak diatur per menu.

`outlets.safety_days` dan `set_safety_days()` **dibuang**, bukan dibiarkan. Kolom mati yang ditinggalkan "untuk jaga-jaga" akan dibaca lagi suatu hari oleh orang yang mengira ia masih berarti — dan angkanya akan terlihat masuk akal, karena memang pernah masuk akal.

### Tiga keputusan model yang menentukan angkanya

**Satu bahan dipakai banyak menu → takaran RATA-RATA.** Ayam dipakai Nasi Ayam (0,2 kg/porsi) dan Soto (0,1 kg/porsi) → 0,15 kg/porsi. Ini pilihan yang diminta, dan konsekuensinya perlu ditulis terang-terangan: rata-rata bisa **terlambat** memperingatkan kalau menu yang paling laris kebetulan yang paling boros. Ayam 5 kg terbaca "cukup 33 porsi", padahal kalau semuanya Nasi Ayam ia cuma cukup 25. Yang menutup celah itu batas manual — dan tabel admin menandai bahan yang dipakai lebih dari satu menu beserta rentang takarannya, supaya yang paling mungkin menyesatkan terlihat.

**Pemakaian dijumlahkan di setiap tingkat.** Menjual Nasi Ayam memakai sambal (setengah jadi); membuat sambal memakai cabai. Dua-duanya habis.

**Menu "Dilayani CK" tidak dibentang.** Kalau CK yang membuatnya dan outlet menerimanya jadi, bahannya tidak pernah ada di gerai. Membentangkannya akan menyuruh gerai membeli cabai yang bukan urusannya — dan daftar seperti itu berhenti dibaca orang.

### Bahan non-resep: satu-satunya jalan lewat batas manual

Gas, tisu, sedotan, kemasan tidak dipakai resep mana pun, jadi tidak punya angka porsi. Mereka **hanya** diawasi kalau admin memberi batas manual. Yang tidak punya keduanya disembunyikan — tapi jumlahnya tetap disebut di bawah tabel ("12 bahan tidak dipakai resep mana pun"), dan jalan keluarnya ditulis di layar itu juga, bukan cuma di dokumen ini.

Batas manual punya tiga niat yang dipilih dari daftar, bukan disimpulkan dari kosong/nol: **Otomatis** (hapus barisnya) · **Angka tetap** · **Jangan awasi** (simpan 0). Bentuk pertamanya satu kotak angka, dan itu tidak bisa bekerja — `type: 'qty'` mengubah kosong jadi 0 lewat `parseNumber`, jadi "kembali ke otomatis" tersimpan diam-diam sebagai "jangan diawasi". Dua niat berlawanan, hasil sama, tanpa error.

### Transfer bahan hanya lewat Pengiriman

Tombol **Transfer** dihapus dari modul Bahan di Staff App. Sebelumnya memindahkan bahan antar outlet punya dua jalan yang menghasilkan pergerakan stok sama — tapi hanya **Pengiriman** yang punya surat jalan, nomor, dan penerimaan di sisi tujuan. Barang yang dipindahkan lewat tombol itu sampai tanpa satu pun dokumen, dan saat stok tidak cocok tidak ada yang bisa ditelusuri.

`transferStock()` di service ikut dihapus: sesudah tombolnya hilang tidak ada layar mana pun yang memanggilnya. Saya sempat menulis di komentar bahwa Admin Portal masih memakainya — **itu keliru**, dan komentar yang salah mengirim orang mencari pemakaian yang tidak ada. RPC `transfer_stock` di database tetap ada untuk koreksi darurat lewat SQL Editor.

### Kirim daftar belanja lewat WhatsApp

Tombolnya ada di Staff App maupun Admin Portal, memakai `shareDialog` yang sudah ada (share sheet native / `wa.me` / salin — tanpa API).

Di Staff App tombolnya sempat diletakkan **di dalam** cabang "ada yang perlu dibeli", jadi lenyap persis ketika daftarnya kosong. Dari sisi staff itu terbaca seperti fiturnya tidak ada — dan mengabarkan "semua aman" ke grup juga kabar yang berguna. Sekarang selalu tampil.

`bahan-menipis.js` diuji 67 kasus; tujuh sabotase, semuanya merah — termasuk mengganti rata-rata jadi takaran terbesar, membentangkan menu CK, dan menganggap batas manual 0 sebagai "belum diatur".

### Audit yang lulus dengan tenang selama tiga layar

`audit-outlet-tulis` hanya memindai `*.admin.page.js` — sementara tab Inventory yang baru bernama `nota.admin.js`, `opname.admin.js`, `menipis.admin.js`, dan menerima daftar outlet **sebagai parameter** alih-alih memanggilnya. Tidak satu pun pernah diperiksa. Catatan pengecualian untuk `inventory.admin.page.js` pun masih berbunyi "hanya menampilkan", yang sudah tidak benar sejak dua tab yang menulis ditambahkan.

Percobaan pertama menutupnya dengan mendeteksi `.rpc(`/`.upsert(` di berkasnya melaporkan **"0 tab diperiksa"** dengan tenang — tulisannya lewat fungsi service yang diimpor. Aturannya lalu dibalik: setiap tab admin yang menerima daftar outlet **wajib menjawab**, entah dengan menyebut penjaganya (`sayaAdminBu`) atau terdaftar sebagai hanya-baca beserta alasannya. Tidak ada jalan diam.

Substansinya ternyata aman: semua tulisannya berskala BU dan dijaga `sayaAdminBu()` di layar serta `is_bu_admin()` di RPC/policy. Yang rusak bukan izinnya, melainkan keyakinan bahwa auditnya sedang menjaga sesuatu.

## Rekaman layar mengubah diagnosisnya (migration `0089`)

Tebakan saya sebelumnya — memori habis lalu Android membuang halaman — **benar sebagiannya**, dan mengecilkan foto lebih awal memang membantu. Tapi rekamannya menunjukkan sesuatu yang tidak saya duga sama sekali, dan itu lebih berbahaya daripada kehilangan foto.

**Detik 8:** outlet **Central Kitchen Tangerang**, sesi Opening, *0 dari 3 item*.
**Detik 15:** halaman dimuat ulang.
**Detik 16:** outlet **AB Gading Serpong**, sesi Opening, *4 dari 7 item* — sudah diisi Risma.

Sub-layarnya dipulihkan dengan benar (`sesi:<id>`), **tapi outletnya kembali ke pilihan default.** Tidak ada satu pun tanda bahwa outletnya berpindah. Kalau diteruskan mengisi, pekerjaannya masuk ke outlet yang salah.

Jadi memulihkan sub-layar tanpa memulihkan konteksnya bukan setengah perbaikan — **ia lebih buruk daripada tidak memulihkan sama sekali.** Pemulihan yang tidak setia mengantar orang ke kamar yang salah sambil meyakinkannya bahwa ia di kamar yang benar.

### Perbaikan 1 — ingatan layar mengingat konteksnya

`ingatKonteks()` / `konteksTerakhir()` menyimpan outlet & tanggal yang sedang dipilih, dan pemulihannya menghormati keduanya. Tanggal hanya dipulihkan kalau masih hari ini. Konteks dicocokkan dengan kode modulnya, jadi outlet yang diingat Inventory tidak pernah menentukan outlet Daily Activities.

### Perbaikan 2 — tidak ada lagi tombol Kirim

Selama pekerjaan menumpuk di memori sampai akhir, jendela kehilangan itu **selalu** ada — hemat memori hanya mengecilkan peluangnya. Yang menutupnya bukan hemat memori, melainkan **tidak menunggu**.

Sekarang satu item yang dicentang dan difoto langsung tersimpan ke server. Kartu itu menampilkan "✅ Tersimpan. Aman walau aplikasi tertutup." Tombol Kirim dihapus.

Yang menentukan ini bekerja di lapangan: `pastikan_run_aktivitas()` mengambil-atau-membuat run hari itu dengan `on conflict do nothing` lalu `select`. `checklist_runs` punya `unique (outlet_id, session_id, run_date)`, dan dengan penyimpanan per item run itu bisa diminta dua orang pada detik yang sama — hal yang justru wajar saat buka toko. Pola "cek dulu, lalu insert" di sisi aplikasi pasti kalah di situ, dan yang kalah mendapat *"duplicate key value violates unique constraint"* lalu kehilangan fotonya lagi.

Fungsi itu sengaja **SECURITY INVOKER** (default): RLS harus tetap berlaku supaya perbaikan wewenang `0088` benar-benar yang menentukan siapa boleh memulai sesi. SECURITY DEFINER akan diam-diam membatalkan penjaga itu.

`submitChecklistRun()` dan `lanjutkanChecklistRun()` **dihapus**, bukan disimpan "untuk jaga-jaga": dua jalur penyimpanan untuk hal yang sama akan menyimpang, dan yang menyimpang justru yang jarang dipakai — lalu suatu saat dipanggil lagi oleh orang yang mengira ia masih benar.

### Yang perlu diakui

Satu sabotase pada tes ingatan layar **lolos**: menghapus `konteks: null` dari `ingatModul()` tidak membuatnya merah. Itu bukan tes yang lemah — baris itu memang **bukan penjaganya**; `tulis()` mengganti seluruh objek, jadi konteks lama sudah hilang dengan sendirinya. Baris itu pertahanan berlapis. Yang benar-benar dijaga tesnya adalah perilakunya, dan sabotase yang tepat (mengubah `ingatModul` jadi menyalin ingatan lama) langsung merah.

Dan diagnosis saya yang pertama tidak lengkap. Kompresi foto tetap dipertahankan karena mengurangi pemicunya, tapi yang benar-benar menyelesaikan masalahnya adalah tidak menunda penyimpanan — bukan penghematan memori.

## Perbaikan yang tidak pernah hidup sedetik pun

Bug outletnya masih terjadi setelah `0089` di-deploy. Fotonya memang masuk ke outlet yang benar — jadi penyimpanan per item bekerja — tapi layarnya tetap dilempar ke outlet lain.

Sebabnya bukan logika ingatannya. Ingatan outlet itu **tidak pernah berjalan sekali pun**:

```js
// openModule()
const layarSimpanan = pulihkan ? layarTerakhir(code) : null;
ingatModul(code);        // ← ingatan DIKOSONGKAN di sini
...
renderer(body, ...)      // ← halaman baru jalan SESUDAH ini
```

Halaman Daily Activities memanggil `konteksTerakhir()` dari dalam dirinya sendiri — yang dijalankan sesudah `ingatModul()` mengosongkan ingatannya. Nilainya selalu `null`.

`layarAwal` selamat hanya karena ia kebetulan dibaca **sebelum** baris itu dan diteruskan sebagai parameter. Tidak ada aturan tertulis apa pun yang menjelaskan kenapa satu harus begitu dan yang lain tidak.

### Kenapa seluruh tes tetap hijau

Ini bagian yang paling perlu dicatat. `ingatKonteks()` dan `konteksTerakhir()` bekerja **sempurna** kalau diuji sendiri-sendiri — dan itulah persis yang diuji: 38 kasus, semuanya lulus, sementara fiturnya mati total di aplikasi sungguhan.

Yang rusak bukan potongan mana pun. Yang rusak adalah **asumsi tentang urutan pemakaiannya**, dan asumsi tidak bisa diuji dengan menguji potongan-potongannya satu per satu.

### Perbaikannya: bikin kesalahannya tidak bisa ditulis

Menambah satu parameter saja tidak cukup — urutannya masih bisa salah lagi besok. Jadi `mulaiModul(kode, { pulihkan })` sekarang **membaca gulir + layar + konteks lalu mengosongkan ingatannya, dalam satu langkah**, dan mengembalikan ketiganya sekaligus. Tidak ada lagi celah antara "baca" dan "kosongkan" untuk disalahurutkan.

`main-staff.js` dan `main-admin.js` memakainya; Admin Portal ikut mendapat `konteksAwal` sekalian.

`audit-urutan-ingatan.cjs` menolak setiap pemanggilan `gulirTerakhir`/`layarTerakhir`/`konteksTerakhir` di luar `core/ingatan-layar.js`, dan juga menolak keadaan sebaliknya — kalau `mulaiModul()` tidak dipakai siapa pun, berarti pemulihan layarnya mati total dan itu harus berbunyi keras. Dua sabotase (mengembalikan pola lama di halaman, dan di `openModule`) merah.

Tes ingatan layar sekarang menguji **kontraknya**, bukan cuma potongannya: sabotase yang menukar urutan di dalam `mulaiModul()` — persis bug aslinya — langsung merah.

## Sesi hantu di rekap (migration `0090`)

Menghapus satu-satunya item yang sudah dikerjakan menghilangkan fotonya dan barisnya — tapi **sesinya tetap ada** di rekap Admin Portal:

```
2026-08-18 14.21 | Central Kitchen | Opening | iko permadi (memulai sesi) | Bukti: – | Catatan: -
```

Baris itu tidak menyatakan apa pun yang benar: tidak ada pekerjaan, tidak ada bukti. Tapi bagi yang membaca rekap, *"Opening · Central Kitchen · iko permadi"* terbaca sebagai sesi yang dijalankan. Rekap yang menghitung sesi tanpa hasil lebih buruk daripada rekap kosong — yang kosong menimbulkan pertanyaan, yang begini menimbulkan kesimpulan.

**Dikerjakan trigger, bukan di aplikasi**, karena dua hal:

- Menghapus item datang dari beberapa jalur (staff menghapus miliknya sendiri, admin mengoreksi, dan jalur apa pun nanti). Satu jalur yang lupa memanggil pembersihnya menghasilkan baris hantu yang tidak pernah terlihat salah.
- Lebih menentukan: **`checklist_runs` tidak punya policy DELETE.** Pembersihan lewat PostgREST akan ditolak RLS — dan penolakan RLS bukan error, melainkan "sukses" dengan nol baris. Pembersih yang tidak pernah membersihkan apa pun, tanpa satu pun tanda.

`SECURITY DEFINER` dipakai sempit: fungsinya hanya bisa menghapus run yang **benar-benar sudah tidak punya item**, dan `not exists` diperiksa di dalam pernyataan hapusnya — bukan di baris terpisah, supaya tidak ada celah untuk item baru disisipkan di antara pemeriksaan dan penghapusan.

Sesi hantu yang sudah terlanjur ada dibersihkan sekali di migration itu — termasuk yang lahir kalau penyimpanan per item (`0089`) gagal setelah run-nya sempat dibuat. Untuk kasus itu `simpanItemAktivitas()` sekarang memanggil `hapus_run_kosong()` di jalur gagalnya.

Di Staff App, konfirmasi hapusnya menyebutkan akibatnya **sebelum** ditekan kalau itu item terakhir, dan sesudah menghapus run-nya dicari ulang alih-alih memakai id yang mungkin sudah tidak ada — memakai id basi akan memuat item dari sesi hantu, dan kelihatannya normal.

## Menu di Staff App: perkiraan pindah ke sebelah kotak isian

Angka *"perkiraan bisa dibuat"* sebelumnya hanya muncul kalau menunya **dibuka**. Untuk angka yang justru menentukan berapa yang boleh diisi, itu urutan yang terbalik — orangnya harus membuka satu per satu untuk tahu, lalu menutupnya lagi untuk mengisi.

Sekarang ia jadi label tepat di bawah/di samping kotak isian, terbaca tanpa membuka apa pun. Isi resepnya tetap di bawah menu saat di-expand.

### Konsekuensinya: resep harus dimuat untuk semua menu

Angka itu kini dibutuhkan di **setiap baris**, bukan cuma yang dibuka. `getRecipeForProduct` per menu berarti satu permintaan jaringan per baris — untuk 60 menu, 60 permintaan sebelum layarnya berguna. Diganti `listRecipesFull` yang mengambil semuanya dalam dua permintaan.

Efek sampingnya yang lebih penting: **satu sumber angka.** Sebelumnya perkiraan di rincian dihitung terpisah dari yang akan tampil di baris — dua hitungan untuk pertanyaan yang sama selalu berakhir menyimpang, dan tidak ada yang tahu sampai keduanya berbeda di layar yang sama.

### Sengaja berhenti di satu tingkat

Berbeda dari "bahan menipis" yang membentangkan resep sampai bahan baku, perhitungan di sini **berhenti di bahan langsung resepnya** — karena pertanyaannya berbeda:

- *Bahan menipis* bertanya **apa yang harus dibeli** → cabai untuk membuat sambal harus ikut dihitung.
- *Layar ini* bertanya **berapa porsi bisa dibuat sekarang** → sambal yang sudah jadi di kulkas bisa langsung dipakai, cabainya tidak relevan lagi.

Kalau dibentangkan di sini, sambal siap pakai akan diabaikan dan menunya dilaporkan tidak bisa dibuat padahal bahannya ada di depan mata.

### Bug yang ditangkap tes sebelum sempat dipakai

`0,6 kg ayam ÷ 0,2 kg/porsi` jelas 3 porsi. Di floating point hasilnya `2.9999999999999996`, dan `Math.floor` memotongnya jadi **2**. Staff melihat stok cukup di depan mata sementara layar bilang kurang satu — tanpa satu pun error yang menjelaskannya. Tesnya ditulis sebelum kodenya dianggap selesai, jadi ini merah sejak awal alih-alih ditemukan di lapangan.

`perkiraan.js` diuji 38 kasus; tujuh sabotase merah semua — termasuk membuang toleransi itu lagi, membulatkan ke atas, mengambil bahan yang paling banyak sebagai pembatas, dan membiarkan varian CK jatuh ke resep Standalone.

### Bahan pembatas: semua yang sama-sama mepet ditandai

Penanda **"pembatas"** di panel rincian menunjuk bahan yang menahan angkanya. Bahan lain tidak diabaikan — semua diperiksa, masing-masing menjawab "kalau cuma aku, cukup berapa porsi?", dan yang paling kecil menang. Penandanya berpindah sendiri mengikuti stok: tambah ayam, dan sambal yang gantian jadi pembatas.

Versi pertama hanya menandai **yang pertama ditemukan**. Kalau dua bahan sama-sama mepet — ayam cukup 3 porsi dan sambal juga 3 — staff membeli ayam, kembali, dan angkanya **tidak naik sama sekali**. Penanda yang menyuruh berbelanja hal yang tidak menyelesaikan apa pun lebih buruk daripada tidak ada penanda.

Sekarang `pembatas` berupa **daftar**, dan kalau isinya lebih dari satu, panelnya menyebut *"2 bahan sama-sama mepet — menambah salah satu saja belum menaikkan angkanya"*. Perbandingan serinya aman dari floating point: `dapat` sudah bilangan bulat hasil `Math.floor`, jadi `===` membandingkan bilangan bulat, bukan pecahan yang hampir sama.

### Satu bahan dipakai beberapa menu

Pertanyaan yang kamu ajukan, dan jawabannya ternyata perlu diperbaiki.

Versi pertama menghitung tiap menu **sendiri-sendiri**, seolah cuma menu itu yang dibuat. Tiap angkanya benar satu per satu, tapi bersama-sama menipu:

```
Ayam 1 kg
  Nasi Ayam   (0,20 kg/porsi) → 5
  Soto        (0,10 kg/porsi) → 10
  Ayam Goreng (0,25 kg/porsi) → 4

Kalau ketiganya dibuat sebanyak itu: 5×0,2 + 10×0,1 + 4×0,25 = 3 kg.
Yang ada 1 kg.
```

Layar itu menjanjikan tiga kali lipat dari yang ada, dan tidak ada apa pun yang menandakannya.

Sekarang jumlah yang **sudah diisi staff untuk menu lain** dikurangkan lebih dulu dari stoknya. Datanya memang sudah ada di layar yang sama — kolom Jumlah Tersedia — jadi ini bukan tebakan, melainkan konsekuensi dari pilihan yang baru saja dibuat orangnya. Labelnya diperbarui **saat mengetik** (`input`, bukan `change`): label yang tertinggal satu langkah dari yang diketik lebih menyesatkan daripada tidak ada label.

**Menu itu sendiri tidak mengurangi dirinya.** Kalau ikut dikurangkan, mengetik 3 di Nasi Ayam langsung menurunkan angka Nasi Ayam sendiri — dan orangnya tidak punya cara membedakan "sudah saya pakai" dari "ternyata tidak cukup".

Angka yang sudah dikurangi ditandai **"(sisa)"**. Tanpa penanda, staff melihat angkanya turun tanpa tahu apakah karena stoknya berkurang atau karena pilihannya sendiri di menu lain — dua sebab yang menuntut tindakan berbeda.

Panel rincian memakai perhitungan yang **sama persis**, termasuk pengurangannya. Menghitungnya ulang di sana dengan stok penuh akan menampilkan dua angka berbeda untuk satu menu, di layar yang sama, tanpa ada yang salah kelihatannya.

Dua kesalahan saya sendiri ditangkap tesnya di sini: penanda "(sisa)" sempat menyala untuk menu yang tidak berbagi bahan sama sekali (Es Teh ikut ditandai hanya karena ada orang mengisi Nasi Ayam — penanda yang menyala tanpa sebab mengajari orang mengabaikannya), dan satu sabotase **lolos** karena penjepitan `Math.max(0, …)` pada sisa stok ternyata bukan penjaganya — `perkiraanMenu()` sudah menjepit di ujung. Yang kedua dicatat apa adanya sebagai pertahanan berlapis, bukan dibiarkan terlihat load-bearing.

### Bentuk mobile-first

Layar ini diisi sambil berdiri di depan rak sebelum buka toko — satu tangan memegang HP. Yang menentukan cuma dua hal: kotaknya cukup besar untuk jempol (44px), dan angka perkiraannya terbaca tanpa membuka apa pun.

Perkiraannya menempel pada kotak isiannya, **bukan** di kolom terpisah. Di kolom terpisah keduanya terpisah lebar layar dan pembacanya harus memasangkan sendiri baris mana dengan baris mana — kesalahan yang paling mahal di sini, karena hasilnya menu yang dijanjikan padahal bahannya tidak ada.

Di mode kartu (≤560px) sel "Jumlah tersedia" diberi ruang sendiri dengan pemisah, nama menu dibesarkan jadi judul kartu, dan **bahan pembatas ditandai** di rincian — itu satu-satunya yang perlu ditambah supaya angkanya naik. Tanpa penanda, staff harus membandingkan tiap baris sendiri, dan yang paling sering terjadi adalah membeli yang salah.

## Produksi saat stok masih kosong

**Produksi memang tidak pernah memeriksa stok.** `record_production()` (0021) langsung menulis `production` (+hasil) dan `usage` (−bahan) tanpa satu pun syarat jumlah — jadi stok kosong bukan penyebab produksi gagal. Itu disengaja: pekerjaan di dapur tidak boleh terhenti karena administrasinya tertinggal.

### Kenapa tidak ada yang bisa memastikan apa yang terjadi

Layar Produksi di Staff App **tidak punya riwayat sama sekali**. Satu-satunya tanda bahwa pencatatan masuk adalah toast yang hilang beberapa detik kemudian. Kalau stoknya lalu terlihat tidak berubah, tidak ada apa pun yang bisa dipakai membedakan *"tidak tersimpan"* dari *"tersimpan tapi saya salah lihat"*.

Riwayat produksi sekarang ada di bawah formulirnya, dengan catatan tegas: kalau produksi barusan tidak muncul di daftar itu, berarti belum tersimpan.

Satu kemungkinan yang layak diperiksa lebih dulu: **layar Produksi hanya menampilkan outlet Central Kitchen**, sementara layar Bahan menampilkan SEMUA outlet dan terbuka di outlet pertama. Memproduksi di CK lalu memeriksa stok di layar Bahan yang sedang menunjuk Gading Serpong akan terlihat persis seperti "tidak tercatat".

### Stok minus: diizinkan, tapi tidak boleh tak terlihat

Stok kosong tidak menghalangi apa pun, dan opname akan memperbaikinya — `tutup_opname()` menerapkan **selisih** (`dihitung − sistem`), bukan menimpa. Sistem −50 lalu dihitung 100 menghasilkan penyesuaian +150 dan stok akhir 100. Benar.

Justru di situ letak risikonya. Penyesuaian +150 itu tercatat sebagai "Opname" tanpa jejak bahwa 50 di antaranya adalah defisit yang sudah menumpuk sebelumnya. **Selisih yang seharusnya ditanyakan sebabnya ikut terserap sebagai koreksi rutin.**

Karena itu stok minus sekarang ditandai:

- **Staff App → Bahan**: angkanya merah + ⚠, dan di atas tabel disebut berapa bahan yang minus beserta sebab yang paling mungkin (penerimaan belum dicatat, atau stok awal belum diisi).
- **Admin Portal → Inventory → Stok**: sama, plus peringatan bahwa nilai rupiahnya ikut **negatif** — total nilai stok jadi tampak lebih kecil daripada isi gudang sebenarnya, dan itu angka yang dipakai menilai persediaan.

### Yang akan terjadi sebelum opname dijalankan

- Semua bahan 0 → **Bahan Menipis** menandai hampir semuanya "habis", dan **perkiraan bisa dibuat** di modul Menu jadi 0 untuk hampir semua menu. Dua layar itu praktis tidak berguna sampai stok awal masuk — dan bahayanya bukan angkanya salah, melainkan staff belajar mengabaikannya.
- Tiap produksi & penjualan mendorong bahan makin minus.
- HPP **tidak** terpengaruh: ia dihitung dari harga beli, bukan dari stok.

Urutan yang disarankan: **opname dulu per outlet**, baru andalkan layar-layar yang bergantung pada stok.

## Produksi bisa diperbaiki & dibatalkan (migration `0092`)

Salah ketik produksi adalah kejadian sehari-hari — 1.800 jadi 18.000. Sebelumnya satu-satunya jalan keluar adalah membiarkannya lalu menutupi selisihnya lewat opname, yang berarti **kesalahan ketik terserap sebagai "penyesuaian stok"** tanpa pernah tercatat sebagai apa yang sebenarnya terjadi.

### Stok dikoreksi lewat pergerakan penyeimbang

Pergerakan stok lama **tidak pernah** diubah atau dihapus. Yang ditulis adalah pergerakan baru sebesar selisihnya — pola yang sama dengan nota penerimaan (`0084`), dan alasannya sama:

- `stock_movements` adalah buku besar. Memperbaiki masa lalu membuat angka yang pernah dilihat, dicetak, dan dipakai berdebat berubah tanpa jejak.
- Kalau ada penerimaan atau penjualan **di antara** produksi dan koreksinya, menimpa angka lama menghasilkan urutan yang tidak pernah terjadi. Selisih yang ditambahkan sekarang selalu benar, apa pun yang terjadi di antaranya.

### "Hapus" = membatalkan, bukan melenyapkan

`hapus_produksi()` membalik seluruh stoknya lalu menandai `cancelled_at`. Barisnya **tidak** dihapus dari tabel — sejalan dengan `batalkan_opname()` (`0085`): yang dibatalkan adalah *akibatnya pada stok*, bukan catatan bahwa pernah ada orang mencatat produksi. Baris yang benar-benar lenyap akan meninggalkan pergerakan stok yang menunjuk produksi yang tidak ada.

Dari sisi staff ia tetap terasa terhapus: daftarnya menyaring yang dibatalkan. **Laporan admin justru menampilkannya** (dicoret + lencana "dibatalkan" + alasannya), karena di situlah orang menelusuri kenapa stok berubah — dan pergerakan penyeimbangnya akan muncul tanpa asal-usul kalau produksinya disembunyikan.

### Yang sengaja TIDAK bisa diubah

**Produknya.** Mengganti produk berarti membatalkan pemakaian bahan resep lama lalu menerapkan resep baru — hasilnya persis sama dengan "batalkan lalu catat ulang", tapi dengan satu baris riwayat yang menyamarkan bahwa dua hal berbeda pernah terjadi.

### Batas yang diketahui, dan ditulis di migration-nya

Koreksi memakai **resep yang berlaku sekarang**, bukan yang berlaku saat produksinya dicatat — resepnya tidak diarsipkan per produksi. Kalau resepnya sempat diubah di antara keduanya, koreksinya memakai takaran baru dan hasilnya tidak akan cocok. Itu alasan tambahan kenapa koreksi paling baik dilakukan pada hari yang sama.

Wewenangnya: **pembuatnya sendiri hari itu juga, atau Admin BU kapan saja** — bentuk yang sama dengan koreksi Daily Activities (`0073`), ditulis sekali di `boleh_ubah_produksi()` supaya `ubah` dan `hapus` tidak bisa menyimpang satu sama lain.

### Bug yang saya buat sendiri, dan audit yang gagal menangkapnya

Menambahkan `cancelled_by` membuat `production_runs` punya **dua** foreign key ke `user_profiles`. Embed polos `user_profiles(full_name)` — yang sudah bertahun-tahun benar — langsung ditolak PostgREST:

```
Could not embed because more than one relationship was found
for 'production_runs' and 'user_profiles'
```

Kodenya tidak diubah satu baris pun. Skemanya yang berubah.

**`audit-embed-ambigu` dibangun persis untuk menangkap ini**, dan tetap hijau. Sebabnya: ia memakai daftar PENGECUALIAN yang ditulis tangan, dan salah satu isinya berbunyi *"production_logs hanya punya satu FK ke user_profiles"*. Dua hal salah di situ — nama tabelnya keliru (`production_logs` tidak pernah ada), dan pernyataannya berhenti benar begitu `0092` menambah kolomnya.

Jadi audit yang dibuat untuk menangkap **pergeseran skema** justru bersandar pada catatan manual tentang skema — catatan yang tidak ikut berubah saat skemanya berubah. Itu bukan kelalaian menulis daftarnya; bentuk auditnya yang salah.

Sekarang jumlah FK per `tabel → tujuan` **dihitung langsung dari `supabase/migrations`**. Tidak ada lagi yang perlu diingat orang, dan pengecualiannya tidak bisa basi karena tidak ada pengecualian. Begitu diperbaiki, ia langsung menemukan **satu lagi** yang saya lewatkan — `listRecentProductionActivity()`, yang memasok lini masa Dashboard.

Dua sabotase membuktikannya bekerja dua arah: mengembalikan embed polos → merah; membuang FK keduanya dari migration → hijau lagi, karena embed polos memang jadi sah. Auditnya membaca skema sungguhan, bukan ingatan.

### Mobile-first

Kotak isian 44px. Sel **Aksi** di mode kartu diberi barisnya sendiri dengan pemisah, bukan berdesakan di kanan bersama labelnya — salah tekan di situ langsung mengubah stok. Kartu formulir memakai lebar penuh di layar sempit; `max-width` warisan `.inline-card` menyisakan ruang kosong di layar 360px.

## "Halaman selalu refresh" — sebabnya aplikasi ini sendiri

Keluhannya: berpindah aplikasi/tab lalu kembali, isian formulir hilang. Saya menduga Android membuang halaman yang di latar belakang, membangun penyelamatan draf untuk itu, dan **diagnosisnya salah**.

Yang menutup kasusnya adalah satu kalimat dari lapangan: *"di browser desktop juga sama."* Desktop tidak membuang tab yang aktif. Berarti ada kode sendiri yang menggambar ulang — dan memang ada:

```js
onAuthStateChange((_event, newSession) => {
  if (newSession?.user) renderShell();   // ← membangun ulang SELURUH aplikasi
  else renderLogin();
});
```

`onAuthStateChange` **tidak hanya menyala saat masuk & keluar.** Supabase juga memanggilnya untuk `INITIAL_SESSION` (sekali, tepat setelah pendengarnya dipasang), `USER_UPDATED`, dan — yang menentukan — **`TOKEN_REFRESHED`, yang terjadi persis saat tab kembali aktif setelah ditinggal.**

Ketiganya membawa `newSession.user` yang terisi, jadi ketiganya memanggil `renderShell()`. Orangnya berpindah tab, kembali, dan seluruh isian lenyap.

Kegagalannya tidak pernah tampak sebagai error: layarnya digambar ulang dengan benar, cepat, dan rapi. Yang hilang cuma yang belum sempat disimpan — persis kelas kegagalan yang paling sering menggigit modul ini.

### Aturan barunya

Yang menentukan bukan **jenis** peristiwanya, melainkan apakah **siapa yang login** benar-benar berubah. Token boleh diperbarui seratus kali; selama orangnya sama, tidak ada alasan membuang apa pun dari layar.

Sengaja **tidak** memakai daftar nama peristiwa (`event !== 'TOKEN_REFRESHED'`). Daftar seperti itu akan ketinggalan begitu pustakanya menambah jenis baru — dan yang ketinggalan akan diam-diam kembali menggambar ulang.

`perubahan-sesi.js` diuji 17 kasus; tiga sabotase merah, termasuk mengembalikan perilaku lama.

### Yang perlu diakui soal urutan kerjanya

Penyelamatan draf di bawah dibangun **sebelum** akar masalahnya ketemu. Ia tetap berguna — di HP, eviction sungguhan memang terjadi — tapi ia mengobati gejala, dan selama dua putaran saya yakin sudah menyelesaikan masalahnya. Yang membongkarnya bukan pembacaan kode yang lebih teliti, melainkan satu keterangan tambahan dari lapangan yang tidak cocok dengan teori saya: *desktop juga*.

## Isian yang belum tersimpan tidak ikut hilang

**Halaman yang dimuat ulang itu tidak bisa dicegah.** Android membuang halaman web yang di latar belakang saat RAM sempit — tidak ada kode yang bisa menahannya. Yang bisa diperbaiki hanya seberapa banyak yang hilang.

`ingatan-layar.js` sudah mengembalikan modul, layar, dan konteksnya. Yang masih hilang adalah yang paling menyakitkan: **apa yang sedang diketik.** Mengisi resep berisi belasan bahan lalu kehilangan semuanya karena menerima satu telepon adalah cara tercepat membuat orang berhenti memakai aplikasinya.

### Direkam terus, ditawarkan hanya kalau perlu

Isian direkam ke `sessionStorage` sambil diketik (ditunda 500 ms), **dan sekali lagi saat halaman disembunyikan** — `visibilitychange` adalah isyarat terakhir yang pasti dijalankan sebelum halaman dibuang; `beforeunload` tidak dipanggil pada kasus itu.

Tapi yang **ditawarkan** hanya draf yang penulisan terakhirnya terjadi saat disembunyikan. Kalau halamannya ternyata selamat — orangnya cuma melirik WhatsApp lalu kembali — penandanya diturunkan sendiri saat halaman terlihat lagi. Tanpa itu, bilah "ada isian belum tersimpan" muncul setiap kali orang berpindah aplikasi, dan bilah yang muncul terus-menerus akan ditutup tanpa dibaca — lalu tidak berguna justru saat isinya penting.

### Tidak pernah dipulihkan diam-diam

Yang muncul adalah tawaran: **Pulihkan / Buang**. Layar yang sama bisa dibuka untuk maksud yang berbeda; mengisi ulang formulir dengan angka dari setengah jam lalu tanpa diminta akan membuat orang menyimpan sesuatu yang tidak pernah dia maksud — dan angkanya terlihat wajar, jadi tidak ada yang memeriksa.

### Penjaga yang paling menentukan: jumlah baris

Baris dinamis (bahan resep, jumlah menu) tidak punya `id` — satu-satunya cara mengenalinya adalah **urutan**. Kalau jumlah barisnya berubah antara draf disimpan dan dipulihkan, urutan tidak lagi menunjuk baris yang sama, dan **jumlah bahan A mendarat di bahan B**. Angkanya masuk akal, formulirnya normal, resepnya salah.

Jadi kunci berurutan hanya dipakai kalau jumlah baris berkelas itu **persis sama**. Kalau berbeda, seluruh kelas itu dilewati — dan jumlah yang dilewati **disebutkan**: *"3 tidak bisa dipulihkan karena isian di layar sudah berubah — periksa lagi sebelum menyimpan."* Draf yang dipulihkan sebagian tanpa diberitahu jauh lebih berbahaya daripada tidak dipulihkan sama sekali.

### Yang tetap tidak bisa diselamatkan — dan itu harus dikatakan

- **Foto.** Objek `File` tidak bisa disimpan ke `sessionStorage`. (Di Daily Activities ini sudah tidak jadi masalah sejak `0089`: fotonya langsung tersimpan begitu diambil.)
- **Isian di dalam dialog.** Dialog dibuang bersama halamannya dan tidak punya alamat yang bisa dipulihkan.
- **Sandi & OTP.** Sengaja tidak pernah disimpan.

`ingatan-isian.js` diuji 44 kasus. Tujuh sabotase, dan **satu di antaranya lolos**: membuat `lupakanSembunyi()` menghapus seluruh draf tidak membuat tes merah, karena fixture-nya menyimpan ulang tepat sesudahnya. Diganti dengan pemeriksaan langsung ke penyimpanannya, tanpa menyimpan ulang — dan sabotasenya jadi merah.

## Saringan Sub Kategori di seluruh Inventory

Ditambahkan ke **Master Produk → Produk & Resep**, dan ke **Inventory → Stok, Riwayat, Bahan Menipis**.

### Daftarnya mengikuti kategori yang dipilih

Kalau seluruh sub kategori ditawarkan apa pun kategorinya, orang bisa memilih pasangan yang mustahil — "Beverage" + "Unggas" — dan mendapat tabel kosong. **Tabel kosong terbaca sebagai data yang hilang, bukan sebagai saringan yang salah**, dan yang berikutnya terjadi adalah produk dibuat ulang dengan nama yang sedikit berbeda. Sesudah itu ada dua "Gula" di master produk dan HPP-nya tidak pernah bisa dijelaskan lagi.

Pilihan sub yang sedang aktif dipertahankan kalau masih ada di daftar barunya; kalau tidak, dikosongkan. Membiarkan pilihan yang sudah tidak berlaku akan menyembunyikan seluruh tabel tanpa ada kotak yang terlihat salah.

`(tanpa sub kategori)` hanya ditawarkan kalau ada sub yang terisi juga — kalau seluruh produk di kategori itu memang belum bersub, saringan itu tidak menyaring apa pun dan cuma menambah satu kotak untuk ditebak artinya.

### Dua hal yang bisa salah diam-diam, dan cara menghindarinya

**Bahan Menipis disaring SESUDAH dihitung, bukan sebelumnya.** Kalau produknya disaring lebih dulu, takaran rata-rata tiap bahan ikut berubah — bahan yang dipakai menu di kategori lain kehilangan sebagian penyebutnya, dan angkanya jadi lain hanya karena saringan tampilan. Saringan tidak boleh mengubah hasil hitungan.

**Riwayat mencocokkan pergerakan dengan produk lewat ID, bukan nama.** Kategori tidak ikut di baris `stock_movements` — ia milik produknya. Versi pertama saya mencocokkan lewat nama; itu bekerja sampai ada dua produk bernama sama, dan repo ini sudah punya sejarahnya. `product_id` ditambahkan ke query-nya.

`saringan.js` diuji 66 kasus (19 baru); empat sabotase merah, termasuk membuat daftar sub tidak mengikuti kategori.

### Satu kesalahan verifikasi saya sendiri

Perintah pemeriksaan yang saya pakai memotong keluaran `audit-syntax` dengan `head -1`, sehingga baris ✅ dari jalanan sebelumnya terlihat seperti hasil yang baru — padahal ada `Identifier 'baris' has already been declared` di bawahnya. Auditnya bekerja dengan benar; cara saya membacanya yang salah, dan itu jenis kesalahan yang sama persis dengan yang berulang kali dicatat di berkas ini: keluaran yang terlihat hijau padahal bukan.

## Halaman Owner (`owner.html`) — BEP, KPI, dan tanda tangan online

Halaman keempat, sejajar dengan Staff App, Admin Portal, dan halaman reservasi publik. Isinya tujuh tab: **📒 Profitabilitas (ACTUAL)**, **🔮 Proyeksi (PROJECTED)**, **🎯 Target (TARGET)**, **🧪 Simulasi (SIMULATED)**, **📊 Ringkasan (KPI)**, **⚖️ BEP & Harga**, dan **✍️ Dokumen & TTD**.

Empat tab pertama sengaja berurutan — mereka menjawab pertanyaan yang sama dari empat sudut:

| Tab | Menjawab | Terikat pada |
|---|---|---|
| 📒 ACTUAL | apa yang **sudah terjadi** | transaksi |
| 🔮 PROJECTED | apa yang **akan terjadi** kalau laju bertahan | laju transaksi |
| 🎯 TARGET | apa yang **harus dicapai** | biaya terdaftar |
| 🧪 SIMULATED | apa yang terjadi **seandainya** | tidak terikat apa pun |

Keempatnya angka rupiah untuk outlet yang sama, dan keempatnya akan disebut "omzet" oleh orang yang berbeda. Satu-satunya pembedanya label — jadi labelnya dibawa sampai ke dalam objek datanya (`konteks: 'actual' | 'projected' | 'target' | 'simulated'`), bukan hanya ditempel di layar.

Yang keempat paling berbahaya justru karena tidak terikat apa pun: angkanya seluruhnya karangan yang disengaja, dan karangan yang rapi lebih meyakinkan daripada kenyataan yang berantakan. Ia ditaruh paling belakang supaya orang yang membuka halaman ini tidak mendarat di layar paling meyakinkan sekaligus paling tidak nyata.

### Siapa yang membukanya: super admin

Rancangan pertama membuat role `owner` tersendiri — tabel `owner_scopes`, empat fungsi cakupan, dan lima belas policy SELECT tambahan. Keputusannya diubah sebelum sempat dipakai: **cukup super admin**.

Yang hilang dengan penyederhanaan itu perlu dicatat, karena bukan nol. Rancangan lama punya satu sifat yang bagus: owner tidak bisa menulis apa pun **karena ia bukan anggota BU**, jadi `has_bu_scope()` selalu gagal untuknya — dan `has_bu_scope()` itulah yang ternyata menjaga sebelas jalur tulis transaksional (stok, produksi, penjualan, opname, nota, kiriman, order, susut, rencana menu, aktivitas harian). Ketidakmampuan menulis itu sifat bawaan; tidak ada yang bisa lupa memasangnya.

Super admin bisa menulis apa pun. Jadi yang sekarang menahan halaman owner dari mengubah stok atau penjualan hanyalah halamannya memang tidak punya tombolnya. Itu penjagaan di **layar**, bukan di database — lebih lemah, dan hilang tanpa suara kalau suatu saat ada yang menambahkan satu `.update()` "supaya sekalian bisa dibetulkan dari sini".

`tools/audit-owner-baca-saja.cjs` yang menggantikan penjagaan itu: seluruh isi `js/modules/owner/` dilarang menulis, kecuali dua berkas yang terdaftar beserta alasannya — dan untuk keduanya pun tabel yang boleh disentuh dibatasi, bukan dibebaskan. Berkas **baru** di folder itu otomatis kena aturan penuh, karena yang paling mungkin terjadi setahun lagi adalah seseorang menambah satu layar dan auditnya cuma menghafal nama berkas lama.

Yang tidak ikut disederhanakan: `documents` tetap **tidak punya policy UPDATE untuk siapa pun**. Kalau dibuka lewat policy biasa, yang memegangnya otomatis juga bisa mengubah `file_path` — menukar berkas yang ditandatangani, tanpa meninggalkan jejak. Satu-satunya jalur tetap `putuskan_dokumen()`.

Dan `putuskan_dokumen()` sengaja memakai `is_super_admin()`, **bukan** `is_bu_admin()`: kalau admin BU boleh memutuskan, orang yang mengunggah dokumen di BU-nya sendiri bisa sekaligus mengesahkannya — dan pengesahan yang bisa dilakukan pengunggahnya sendiri tidak mengesahkan apa pun.

### Kas: yang disepakati tidak bisa dilaksanakan seperti bunyinya

Kesepakatannya "owner boleh baca kas se-BU". Ternyata **"kas BU" secara harfiah sudah tidak ada di dalam data**: sejak `0040` kas mengikuti ORANG, dan `cash_entries.business_unit_id` ditandai deprecated dengan baris baru membiarkannya `NULL`.

Tapi sejak `0063` ada `cash_entries_outlet_wajib_saat_keluar`: setiap entri `out` wajib menyebut **outlet peruntukan**. Jadi cakupannya dibaca dari situ, dan hasilnya justru lebih tepat daripada yang diminta:

- **Terlihat** — uang KELUAR untuk outlet-outlet BU yang diawasi. Itu persis yang dibutuhkan BEP, dan satu-satunya bagian kas yang memang urusan owner.
- **Tidak terlihat** — saldo pribadi pemegang kas, uang masuk, transfer antar orang, mutasi antar kantong. Semuanya tidak punya outlet, jadi tidak pernah lolos. **Owner tidak melihat isi kantong siapa pun.**

Ini lebih sempit dari yang disepakati. Kalau nanti saldo pemegang kas memang ingin ikut terlihat, itu keputusan terpisah dan harus jadi migration tersendiri — bukan diam-diam ikut di sini.

### BEP: bedanya dengan Project Hub

Project Hub meminta owner **mengetik** "HPP rata-rata" dan "harga jual rata-rata", lalu menghitung BEP dari keduanya. Rata-ratanya **datar**: kopi yang terjual 400 gelas dan nasi goreng yang terjual 3 piring dihitung sama-sama satu menu.

Akibatnya bukan meleset sedikit. Dengan fixture di `tools/test-bep.mjs` — kopi 400 porsi bermargin 7.000, steak 3 porsi bermargin 70.000 — rata-rata datar memberi margin **38.500**, sementara yang ditimbang memberi **7.469**. Lima kali lipat. Dengan biaya tetap 30 juta, BEP-nya 779 porsi versus 4.016 porsi. Kesalahan ini **selalu berpihak ke arah yang menyenangkan**, jadi tidak ada yang curiga.

Berjaya Hub sudah menyimpan `sales` per produk per hari, jadi rata-ratanya ditimbang jumlah yang benar-benar terjual.

**Yang sengaja TIDAK dihitung:** `fee_online_percent` dan `promo_percent` tidak dipakai di halaman BEP walau kolomnya ada. `sales.unit_price` adalah harga yang benar-benar ditagihkan, jadi potongan yang sudah terjadi sudah tercermin di dalamnya; menguranginya sekali lagi berarti memotong dua kali. Keduanya hanya dipakai `pricing.js`, yang memang menghitung harga *seandainya*.

### Yang tidak bisa dihitung DIKELUARKAN, bukan dianggap nol

Ini kesalahan paling mahal yang mungkin terjadi di seluruh fitur ini. HPP kosong yang dianggap `0` menghasilkan margin 100%, BEP anjlok, dan semuanya tetap terlihat masuk akal.

Menu yang HPP-nya belum bisa dihitung atau penjualannya tidak mencatat harga dikeluarkan dari rata-rata, **dan absennya dilaporkan** — lengkap dengan jumlah porsi dan sebabnya, di tabel "Tidak ikut dihitung". Kalau lebih dari 10% penjualan terlewat, bilah peringatan muncul di paling atas Ringkasan, **sebelum angka mana pun**.

Bug yang tertangkap tes sendiri: helper `angka()` versi pertama berbunyi `Number.isFinite(Number(v)) ? Number(v) : null` — dan `Number(null)` adalah `0`, yang lolos `isFinite`. Jadi HPP kosong berubah diam-diam menjadi nol, persis kegagalan yang modul itu ditulis untuk mencegah. Sekarang jenisnya diperiksa lebih dulu, bukan hasil konversinya.

### `layakDipercaya` tinggal di lapisan hitung, bukan di layar

Keputusan "angka ini boleh dibaca apa adanya atau tidak" adalah bagian dari perhitungannya. Kalau ia tinggal di layar, layar berikutnya yang memakai data yang sama akan lupa memasangnya.

`ringkasanOwner()` versi pertama mengembalikan `layakDipercaya: true` untuk rentang yang **sama sekali tidak punya penjualan** — karena tidak ada satu pun ambang yang terlampaui. Omzet 0 lalu tampil di kartu teratas tanpa satu pun tanda, dan **nol yang tenang jauh lebih dipercaya daripada nol yang bertanda tanya**. Sekarang tidak-ada-data dihitung sebagai alasan tersendiri, dan `bep.sebab` (kegagalan total) ikut naik ke ringkasan — sebelumnya hanya `bep.peringatan` yang dibaca, sehingga masalah kecil tertangkap sementara kegagalan total lolos.

### Persen tanpa penyebut tidak pernah jadi angka

"Kepatuhan aktivitas 100%" dari satu item selesai dari satu item yang pernah dibuat adalah angka yang benar secara aritmetika dan menyesatkan secara total. Setiap KPI berbentuk persen membawa serta pembilang dan penyebutnya, dan mengembalikan `null` — bukan 0, bukan 100 — saat penyebutnya nol.

Batas penyebutnya juga **ikut sampai ke layar**, bukan berhenti di komentar kode: penyebut kepatuhan adalah item yang *tercatat*, bukan yang *seharusnya dikerjakan*. Outlet yang sama sekali tidak mengisi aktivitas tidak muncul sebagai 0% — ia tidak muncul sama sekali.

### Tanda tangan online: apa yang sebenarnya dijamin

Alurnya: admin mengunggah PDF → tautan `owner.html?dok=<id>` dikirim lewat chat → owner **harus masuk dulu**, lalu mendarat langsung di dokumennya → tanda tangan tersimpan ditempel → hasilnya **dua berkas**, PDF bertandatangan + **Lembar Pengesahan** terpisah.

Yang dikatakan apa adanya, di layar dan di dalam Lembar Pengesahannya sendiri: **gambar tanda tangan bukan bukti kriptografis.** Siapa pun yang punya berkas hasilnya bisa memotong gambarnya dan menempelkannya ke dokumen lain. Yang memberi bobot ada tiga, dan ketiganya di database:

- `file_hash` — sidik jari isi berkas **saat ditandatangani**, dibandingkan lagi di `putuskan_dokumen()`. Kalau berkas di storage ditukar setelah owner membuka tautannya, penandatanganan **dibatalkan**.
- `decided_by` — siapa, dari sesi login yang mana.
- `decided_at` — kapan menurut **jam server**, bukan jam perangkat penanda tangan.

Batasnya juga ditulis: hash dihitung di peramban pengunggah, jadi ini melindungi dari berkas yang berubah *sesudah* diunggah, bukan dari pengunggah yang jahat sejak awal. Menutupnya butuh perhitungan di sisi server.

**Tombol "Tolak" ada sejak awal, dan penolakan wajib beralasan** — dijaga sampai ke constraint `documents_keputusan_utuh`. Alur pengesahan yang hanya punya tombol setuju bukan alur pengesahan; ia formalitas yang menekan orang menyetujui, karena satu-satunya cara menyelesaikan layarnya adalah menandatangani.

**Owner tetap tidak punya policy UPDATE.** Satu-satunya jalur tulisnya `putuskan_dokumen()` — SECURITY DEFINER, hanya menyentuh kolom keputusan, menolak dokumen yang sudah pernah diputus (`for update` mengunci barisnya, jadi dua klik hampir bersamaan tidak bisa dua-duanya lolos). Kalau lubangnya dibuka dengan policy UPDATE biasa, owner otomatis juga bisa mengubah `file_path` — yaitu menukar berkas yang ditandatangani — dan pertukaran itu tidak akan meninggalkan jejak apa pun.

Tanda tangan tersimpan hanya bisa dibaca akun pemiliknya sendiri, **tanpa pengecualian super admin**. Tanda tangan yang bisa diambil orang lain dari sistem bukan lagi tanda tangan.

### `pdf-lib`, bukan jsPDF

`js/core/pdf.js` memuat jsPDF, dan jsPDF hanya bisa **membuat** PDF baru — tidak bisa membuka PDF yang sudah ada lalu menambahkan sesuatu. Menempel tanda tangan ke dokumen orang lain menuntut yang kedua. `pdf-lib` dimuat **hanya saat layar tanda tangan dibuka**, supaya owner yang cuma melihat KPI tidak ikut menunggu unduhan pustaka yang tidak dipakainya.

### `owner.html` sengaja tanpa manifest

Halaman ini paling sering dibuka dari tautan chat, bukan dari ikon di layar utama. Manifest sendiri akan memunculkan tawaran "install" pada tiap tautan dokumen, dan aplikasi terpasang punya `start_url` tetap yang justru **membuang parameter `?dok`** — sehingga owner mendarat di beranda, bukan di dokumen yang barusan dikirim kepadanya.

### Menandai biaya tetap

BEP menuntut pemisahan biaya **tetap** (sewa, gaji, langganan) dari **variabel** (belanja bahan). `cash_categories.is_fixed_cost` default `false` — kategori yang sudah ada dianggap variabel sampai ditandai. Lebih baik BEP terlihat terlalu rendah dan janggal (sehingga ditanyakan) daripada terlalu tinggi karena belanja bahan ikut dihitung tetap.

Selama belum ditandai, `hitungBep()` mengembalikan peringatan tertulis: *"Biaya tetap terbaca nol — kemungkinan besar kategori kas belum ditandai sebagai biaya tetap, bukan karena benar-benar tidak ada biaya."*

### Angka

`tools/test-pricing.mjs` (54 kasus), `tools/test-bep.mjs` (62), `tools/test-kpi-owner.mjs` (54) — dihitung dari jumlah pemeriksaan yang tertulis, bukan dikira-kira. Tujuh sabotase merah: rata-rata datar menggantikan yang ditimbang, HPP kosong dianggap nol, margin minus dibiarkan menghasilkan BEP negatif, biaya tetap nol lolos tanpa peringatan, persen tanpa penyebut jadi 0, `layakDipercaya` selalu benar, dan stok minus tidak dianggap masalah.

## Harga jual pindah ke OUTLET, dan integritas penjualan

Migration `0096`–`0099`. Audit lengkapnya di `docs/audit-bep-outlet-pricing.md`, rencananya di `docs/rencana-outlet-pricing.md`.

### Yang sudah benar sejak awal, dan yang salah

`sales.unit_price` dan `sales.revenue` **memang sudah dibekukan** saat transaksi dicatat — tidak pernah dibaca ulang dari master. Jejak harga historis aman sejak dulu.

Yang salah: `record_sales()` mengambil angkanya dari `products.sale_price`, kolom milik **BU**. Dua outlet yang menjual menu sama selalu tercatat berharga sama, dan tidak ada jalan membedakannya. Satu baris SQL, tapi ia yang membuat "profitabilitas per outlet" mustahil.

Sekarang harga ada di `outlet_menu_prices` — outlet + produk + rentang tanggal. Menaikkan harga membuat **baris baru**; trigger menutup baris lama sehari sebelumnya. Harga lama tidak pernah ditimpa, jadi riwayatnya bertambah, bukan tergantikan.

### Dua bug integritas yang tidak diminta tapi lebih mendesak

**`coalesce(v_price, 0)`.** Menu yang belum diisi harganya tercatat sebagai penjualan **beromzet Rp 0** — bukan error, baris yang terlihat normal. Dan `bauranPenjualan()` membacanya sebagai harga nol, jadi marginnya negatif sebesar HPP dan menarik margin tertimbang ke bawah. Stoknya tetap terpotong, jadi tidak ketahuan dari opname. Sekarang **seluruh transaksi ditolak**, dengan pesan yang menyebut nama semua menu yang belum berharga sekaligus — bukan satu per satu lewat penolakan berulang.

**Tidak ada penjaga penjualan ganda.** `sales` tidak punya unique constraint apa pun dan tidak punya policy UPDATE/DELETE, jadi kelebihannya tidak bisa diperbaiki dari aplikasi.

### Kenapa BUKAN `unique (outlet, produk, tanggal)`

Itu jawaban yang paling wajar, dan membaca `sales.page.js` membatalkannya: sesudah tersimpan, kotak isian **dikosongkan** dan rekap menampilkan **akumulasi** hari itu. Jadi mengirim dua kali dalam sehari adalah alur yang **sah** — shift pagi lalu shift malam. Kunci unik akan menolak shift kedua, atau menimpa angka shift pertama.

Yang perlu dibedakan bukan "dua penjualan di hari sama" melainkan "satu tindakan yang terkirim dua kali" — dan yang tahu bedanya hanya klien. Maka `sales_submissions.id` **sengaja tanpa `default gen_random_uuid()`**: nilainya wajib datang dari klien dan diulang pada setiap retry. Kalau server yang membuatnya, percobaan kedua dapat kunci baru dan lolos.

Di `sales.page.js`, penanda dibuang setelah **berhasil** atau setelah **ditolak karena harga kosong** (isinya akan diubah, jadi kiriman berikutnya berbeda), tapi **dipertahankan** kalau gagal karena jaringan. Membedakan keduanya penting: mempertahankan penanda sesudah validasi gagal akan membuat kiriman yang sudah diperbaiki ditolak sebagai duplikat.

### Tanpa fallback — disengaja

Rancangan awal saya menyertakan cadangan ke `products.sale_price`. Dibatalkan atas permintaan, dan permintaannya benar: cadangan itu membuat outlet yang harganya belum disetel tetap berjualan dengan harga BU. Transaksinya berhasil, angkanya masuk akal, dan tidak ada tanda bahwa harga outlet tidak pernah diisi.

### Apa yang benar-benar diuji

Migration dijalankan di **Postgres sungguhan** (PGlite), bukan dibaca mata. Selain idempotensi dan constraint, yang diuji adalah **perilakunya**:

| Diuji | Hasil |
|---|---|
| Dua outlet, harga beda → `unit_price` berbeda | ✅ |
| Menu belum berharga → seluruh transaksi ditolak | ✅ |
| Saat ditolak: `sales` kosong, `stock_movements` kosong | ✅ |
| Penanda kiriman ikut dibatalkan (bisa dikirim ulang setelah diperbaiki) | ✅ |
| `products.sale_price` terisi pun tetap ditolak (tanpa fallback) | ✅ |
| Kirim ulang ref sama → baris & stok **tidak** bertambah | ✅ |
| Ref berbeda isi sama → tetap tercatat (shift kedua yang sah) | ✅ |
| Harga naik → transaksi lama tetap memakai harga lamanya | ✅ |
| Regresi: pemotongan stok, `allow_sales=false`, signature lama sudah tiada | ✅ |

Satu temuan dari pengujian itu: `effective_to < effective_from` memang ditolak, tapi oleh pembangunan `daterange` di dalam trigger — dengan pesan internal Postgres yang tidak bisa ditindaklanjuti dari layar. Rentangnya sekarang diperiksa lebih dulu dengan pesan yang menyebut kedua tanggalnya.

### Dua kesalahan di audit baru saya

`audit-harga-outlet.cjs` pada jalan pertamanya menuduh `sales.service.js` memanggil `record_sales` tanpa `p_ref` — padahal ada. Regexnya `[\s\S]{0,400}?\)` berhenti di kurung tutup pertama, dan kurung pertama yang ditemuinya ada di dalam `items.map((i) => ({...}))`. Jendelanya menutup sebelum `p_ref` terbaca. Sekarang dipotong di `;`.

`audit-outlet-tulis.cjs` menolak layar harga baru karena tidak menyebut penjaga wewenang — dan itu benar. RLS `omp_modify` hanya meloloskan admin BU, jadi tombol yang tampil untuk yang lain akan ditolak **diam-diam** (PostgREST mengembalikan sukses dengan nol baris). Sekarang layarnya memanggil `sayaAdminBu()` dan tombolnya memang tidak digambar.

### Kenapa 8–10 dipisah dari 1–7

Langkah 8–10 dari urutan Anda — profitabilitas outlet-aware, pemisahan Actual/Projection/Simulation, dan report/KPI yang masih memakai harga BU — dikerjakan **sesudahnya**, di putaran tersendiri (lihat dua bagian berikut).

1–7 adalah perubahan **integritas data**: begitu terpasang, setiap transaksi baru sudah benar. 8–10 adalah perubahan **cara membaca**, dan tidak mengubah kebenaran data satu pun. Berhenti di sini menghasilkan keadaan yang utuh: harga sudah per outlet, tidak ada Rp 0, tidak ada baris ganda, dan halaman profitabilitas tetap bekerja memakai `sales.unit_price` yang memang sudah benar.

Menggabungkan semuanya dalam satu putaran berarti mengubah data **dan** cara membacanya sekaligus — kalau angkanya lalu terlihat janggal, tidak akan ketahuan mana penyebabnya.

### Satu hal yang tidak bisa dijanjikan

Backfill memberi setiap outlet harga yang **sama**. Sampai seseorang menyesuaikannya, profitabilitas per outlet akan menampilkan margin identik di semua outlet — bukan karena sistemnya salah, tapi karena harganya memang belum dibedakan. Layar Harga per Outlet menampilkan berapa banyak yang masih hasil backfill, supaya keadaan itu terlihat dan tidak disalahartikan sebagai kesimpulan.

## Profitabilitas per outlet (Phase 8)

`js/modules/owner/profit-outlet.js` — mesin baru, murni, tanpa impor apa pun ke luar dirinya. Tiap outlet dihitung **sendiri dari awal sampai akhir**, lalu hasilnya dijumlahkan. Layar `📒 Profitabilitas` memakainya sebagai satu-satunya sumber angka uang.

### Konsolidasi adalah penjumlahan, bukan hitungan ulang

Perbedaannya kelihatan sepele dan tidak. Menghitung ulang dari angka gabungan berarti memakai satu rasio biaya variabel dan satu harga rata-rata untuk seluruh BU — dan begitu itu dilakukan, outlet yang rugi lenyap ke dalam rata-rata outlet yang untung. Totalnya tetap benar; yang hilang justru satu-satunya hal yang ingin dilihat.

Konsekuensinya dijaga di dua tempat lagi:

- **Tidak ada satu BEP gabungan.** Yang ditampilkan berapa outlet di atas, di bawah, dan pas di titik impas. BEP gabungan hanya bermakna kalau bauran outletnya tetap, dan bauran itu tidak pernah tetap.
- **Weighted Average ASP dilabeli "informasi saja"** dan dibawa dengan bendera `aspHanyaInformasi: true` di dalam objeknya. Ia tidak pernah jadi masukan perhitungan mana pun — harga rata-rata gabungan tidak berlaku di outlet mana pun.

### Biaya bersama tidak dialokasikan

Sesuai keputusan Anda. `outlet_costs.allocation_scope` memisahkan `direct_outlet` / `shared_bu` / `corporate`; hanya yang pertama masuk ke Operating Profit outlet. Tiga angka laba yang muncul di layar sengaja **berbeda namanya** — Outlet Operating Profit, BU Profit Before Shared, BU Profit After Shared — supaya tidak ada dua angka bernama "laba" yang isinya beda.

Korporat ditampilkan tapi **tidak dikurangkan** dari BU mana pun, dan kalimat itu tertulis di layar, bukan cuma di kode.

### Dua bug yang tertangkap justru oleh audit, bukan oleh mata

`listBiayaOutlet` menyaring dengan `.in('outlet_id', outletIds)`. `.in()` **tidak pernah cocok dengan NULL**, dan seluruh biaya `shared_bu`/`corporate` justru ber-`outlet_id` NULL. Efeknya: semua biaya bersama menghilang dan laba BU terlihat lebih besar, tanpa satu pun baris error. Penyaringannya sekarang di JS.

`audit-konteks-angka.cjs` menemukan layar Ringkasan menaruh "Biaya tetap" dari **buku kas** bersebelahan dengan profitabilitas dari **`outlet_costs`** — dua angka bertetangga, nama mirip, sumber berbeda. Bagian itu diganti nama jadi "Arus Kas Keluar" dengan penjelasan asalnya, dan kartu yang paling ambigu dibuang.

## Proyeksi akhir periode (Phase 9)

Tab `🔮 Proyeksi`. Metodenya **run-rate lurus**: omzet aktual ÷ hari berjalan × sisa hari, ditambahkan kembali ke aktual.

### Masukannya hasil Actual, bukan data mentah

`proyeksiOutlet()` menerima objek keluaran `hitungActualOutlet()` — bukan `sales`, bukan `products`, bukan `outlet_costs`. `audit-konteks-angka.cjs` menolak `proyeksi.js` yang mengimpor `bep.js`, `kpi.js`, `hpp.js`, atau service apa pun.

Alasannya bukan kerapian. Kalau proyeksi membaca sumbernya sendiri, ia punya definisi kedua tentang "biaya variabel", dan dua definisi yang berdekatan akan menyimpang diam-diam begitu salah satunya diubah — dua laba yang berbeda tipis di dua tab, sama-sama masuk akal, tanpa cara menentukan mana yang benar. Dengan menerima hasil actual, ekonominya **mustahil** berbeda.

### Biaya tetap tidak ikut dikalikan

Sewa tidak bertambah karena penjualan bertambah. Yang diskalakan hanya omzet dan biaya variabel.

Yang perlu diketahui dan tidak disembunyikan: `outlet_costs` bersatuan `per_bulan` dijumlahkan **apa adanya**, tidak dipotong menurut rentang tanggal. Melihat 1–20 Agustus karena itu membebankan sewa sebulan penuh pada omzet 20 hari, sehingga Operating Profit **aktual** di tengah bulan terlihat lebih buruk daripada kenyataannya dan membaik sendiri menjelang akhir bulan. Itu perilaku Phase 8 yang tidak diubah di sini; layar Proyeksi mengatakannya supaya selisih Actual vs Projected tidak dibaca sebagai perbaikan kinerja.

### Outlet tanpa penjualan tidak diisi rata-rata

Ia mengembalikan `null` beserta sebabnya, dikeluarkan dari konsolidasi, dan namanya dilaporkan di panel konsolidasi. Mengisinya dengan rata-rata BU menghasilkan omzet karangan yang terlihat wajar dan menaikkan total BU tanpa satu pun tanda — kegagalan yang tidak mungkin ketahuan dari layar.

Nol pun tidak dipakai: "diproyeksi Rp 0" adalah pernyataan yang jauh lebih kuat daripada "belum bisa diproyeksi".

### Metodenya ditampilkan, bukan disembunyikan

Tiap kartu outlet punya blok **"Cara angkanya didapat"**: omzet aktual s/d tanggal, dibagi hari berjalan jadi laju harian, dikali sisa hari jadi omzet sisa, lalu hasil akhirnya — dengan angka antaranya, supaya siapa pun bisa mengalikan sendiri.

Kotak hitam yang mengeluarkan satu angka besar akan dipercaya bulat-bulat atau ditolak bulat-bulat, dan keduanya keliru untuk tebakan lurus. Layar juga menyebutkan asumsi yang tidak bisa dihilangkan: **sisa periode dianggap berjalan sama seperti yang sudah lewat**. Untuk usaha yang ramai di akhir pekan, proyeksi yang dibuat di tengah minggu kerja akan terlalu rendah.

Di bawah 7 hari berjalan, peringatan keyakinan-rendah muncul — tapi **angkanya tetap dihitung apa adanya**, tidak dibulatkan atau ditahan.

### Label yang tidak bisa tertukar

`audit-konteks-angka.cjs` menjaga dua arah sekaligus:

| Aturan | Kegagalan yang dicegah |
|---|---|
| Layar `ACTUAL` tidak boleh membaca `d.proyeksi` | Angka estimasi muncul di bawah label "sudah terjadi" |
| Layar `PROJECTED` tidak boleh membaca `d.actual` | Halaman berlabel proyeksi menampilkan angka bulan berjalan |
| Penanda di layar Proyeksi harus benar-benar bertuliskan `PROJECTED` | Label yang ada tapi salah lebih meyakinkan daripada tidak ada label |
| Seluruh isi `proyeksi.js` menandai dirinya `konteks: 'projected'` | Jalur hasil-kosong (outlet tanpa penjualan) salah label |

Aturan terakhir ditambahkan **karena sebuah sabotase lolos**: pemeriksaan per-fungsi tidak menjangkau helper `proyeksiKosong()`, yang letaknya di luar jendela pembacaan — dan justru itulah jalur yang dipakai outlet tanpa penjualan.

`tools/test-proyeksi.mjs` menutup 13 kasus wajib. Tujuh sabotase disengaja diuji satu per satu (biaya tetap ikut diskalakan, outlet kosong dilaporkan Rp 0, penyebut rasio salah, outlet tak terproyeksi ikut dijumlahkan, peringatan dimatikan, aktual tidak berhenti di akhir periode, korporat ikut dikurangkan) — semuanya tertangkap, dan satu perubahan kontrol yang memang tidak berakibat apa-apa tetap lulus.

Salah satu ujinya memeriksa hal yang tidak terlihat sama sekali di layar: **proyeksi tidak boleh memutasi objek aktualnya**. Kalau ia memutasi, tab Actual akan berubah hanya karena tab Proyeksi pernah dibuka, dan penyebabnya nyaris mustahil dilacak.

### Yang sengaja belum dikerjakan di Phase 9

**Simulasi** — skenario "bagaimana kalau", simulasi harga, dan report baru. Belum ada, dan tidak dicampurkan ke tab Proyeksi. Menggabungkannya menghasilkan satu layar yang setengah estimasi setengah andaian, dengan satu label untuk keduanya.

Tab `⚖️ BEP & Harga` masih memakai mesin lama `bep.js` (seluruh outlet dilebur, kemasan dari `products`). Itu disengaja dan dijaga auditnya: mesin lama tidak boleh menyentuh layar Actual, Proyeksi, maupun Target.

## Target & perencanaan (Phase 10A)

Tab `🎯 Target`. Ia menjawab dua pertanyaan: **"berapa yang harus dicapai outlet ini supaya impas?"** dan **"kalau mau untung sekian, berapa?"** — dalam omzet dan porsi, per bulan dan per hari.

### Rumusnya, lengkap

```
CM%            = 100% − rasio biaya variabel
BEP Omzet      = biaya tetap langsung ÷ CM%
Target Omzet   = (biaya tetap langsung + target laba) ÷ CM%
… / hari       = … ÷ hari operasional
… porsi        = … ÷ ASP
```

**BEP bukan cabang tersendiri — ia target dengan laba nol.** Rumusnya ditulis sekali dan dipakai dua kali. Menuliskannya dua kali berarti dua rumus yang bisa menyimpang, dan penyimpangan sekecil apa pun akan tampak sebagai "BEP ≠ target laba 0" yang mustahil dijelaskan ke siapa pun. Ada uji yang menuntut keduanya identik sampai digit terakhir.

### Dari mana tiap angkanya

| Besaran | Sumber utama | Kalau belum ada |
|---|---|---|
| Biaya tetap | `outlet_costs` yang `direct_outlet` untuk outlet itu | **FIXED COST BELUM TERSEDIA** — bukan Rp 0 |
| Rasio biaya variabel | CM% aktual outlet itu | isi **Planning Variable Cost %** |
| ASP | `Σ omzet ÷ Σ porsi` dari transaksi | isi **Planning ASP** (opsional — target omzet tetap jalan) |
| Hari operasional | diisi pengguna, baku 30 | outlet yang tutup sehari seminggu jangan diisi 30 |

Biaya tetap selalu **sebulan penuh**, tidak diprorata. ASP tidak pernah datang dari `products.sale_price`.

Ketiganya membawa `sumber: 'actual' | 'planning'` di dalam hasilnya, dan layar menampilkan lencana **PLANNING ASSUMPTION** pada yang diketik. Angka Rp 50.000 dari transaksi nyata dan Rp 50.000 yang ditebak seseorang terlihat persis sama — sedangkan bobot keputusan di atas keduanya sangat berbeda.

### Outlet yang belum punya transaksi tetap bisa ditargetkan

Perencanaan justru **paling dibutuhkan sebelum outlet buka**. Versi pertama saya menolak menghitung apa pun tanpa transaksi — yang membuat modulnya berguna hanya untuk outlet yang sudah tidak lagi membutuhkannya.

Tiap outlet punya empat isian sendiri: **Target laba / bulan**, **Hari operasional**, **Variable Cost %**, **ASP perencanaan**. Kalau sudah ada transaksi, dua yang terakhir terisi sendiri dari transaksi itu; kalau belum, diisi manual dan target langsung muncul.

Contoh dari uji wajib — AB Sentul: biaya tetap Rp 40 juta terdaftar, nol transaksi, VC 40%, ASP Rp 45.000, target laba Rp 30 juta, 30 hari:

```
BEP     Rp  66.666.667 / bulan  ·  Rp 2.222.222 / hari  ·  1.481,48 porsi  ·  49,38 / hari
TARGET  Rp 116.666.667 / bulan  ·  Rp 3.888.889 / hari  ·  2.592,59 porsi  ·  86,42 / hari
```

### "Belum bisa dihitung" harus menyebut YANG MANA

Pesan buntu adalah kegagalan tersendiri: pengguna melihat deretan kotak isian dan tidak tahu mana yang menahan. Hasilnya sekarang membawa `status`:

| Status | Artinya | Yang dilakukan layar |
|---|---|---|
| `TARGET BISA DIHITUNG` | ekonominya lengkap | tampilkan semuanya |
| `LENGKAPI VARIABLE COST %` | belum ada transaksi & belum ada asumsi | kotak isian **dibuka sendiri**, dengan contoh angkanya |
| `FIXED COST BELUM TERSEDIA` | tidak ada satu pun baris `outlet_costs` | arahkan ke Admin Portal → Biaya Outlet |
| `NOT_CALCULABLE` | CM ≤ 0 | sebabnya, tanpa angka palsu |

**ASP kosong bukan penghalang.** Target omzet per bulan dan per hari tetap tampil; hanya kolom porsi yang berbunyi `—` dengan keterangan "ASP belum tersedia". Mengosongkan seluruh kartu hanya karena harga rata-rata belum diketahui akan membuang tiga angka yang sudah benar.

### Belum ada biaya ≠ biayanya nol

Outlet tanpa satu pun baris `outlet_costs` menghasilkan `fixedLangsung: 0` di mesin Actual — angka yang sah secara aritmetika dan menyesatkan secara total. BEP Rp 0 berarti *"sudah impas sebelum menjual apa pun"*: kesimpulan terbaik yang bisa dibayangkan, diberikan justru kepada outlet yang datanya paling kosong.

Dibedakan lewat **ada-tidaknya baris**, bukan lewat nilainya. Biaya tetap yang memang benar-benar nol dinyatakan dengan mengisi asumsi perencanaan `0` — pernyataan yang disengaja, bukan kekosongan yang ditafsirkan.

Hal yang sama berlaku di kotak isian: kotak yang **dikosongkan** kembali ke angka aktual, bukan jadi nol. `Number('')` adalah `0`, dan Variable Cost 0% berarti CM 100% — target jauh lebih ringan daripada yang sebenarnya, lahir dari kotak yang tidak diisi siapa pun. Auditnya memeriksa pola ini persis pada baris yang menyimpan isian per outlet.

### Kotak isian yang tidak pernah dibuat — dan kenapa tes tidak bisa menangkapnya

Gap yang memicu revisi ini bukan salah hitung. Mesin sudah menerima `asumsi.variabelPersen` sejak Phase 10A dan **tesnya lulus** — tapi layar tidak pernah menyediakan kotaknya. Mesinnya benar; yang tidak ada justru pintunya.

Tes memanggil mesin langsung, jadi ia mustahil melihat kekurangan itu. Hanya audit yang bisa. `audit-target.cjs` sekarang menuntut keempat `data-kunci` ada di layar, menuntut nilainya benar-benar diteruskan sebagai `asumsi.variabelPersen`, dan menuntut kotak kosong jadi `null`. Sabotase menghapus kotaknya tertangkap audit sementara seluruh 47 berkas tes tetap hijau — yang justru membuktikan kenapa aturan itu harus ada di lapisan audit.

### Biaya tetap dipakai sebulan penuh — dan itu berbeda dari layar Actual

Pertanyaan target adalah "berapa yang harus dicapai **bulan ini**", bukan "sampai tanggal 20". Memprorata biaya tetap menurut tanggal laporan menghasilkan target yang **naik setiap hari** — dan target yang berubah sendiri bukan target.

Akibatnya, pencapaian di pertengahan bulan memang wajar terlihat rendah: aktual baru sebagian bulan, target sudah sebulan penuh. Layar mengatakannya, dan kolom PROJECTED-lah yang menjawab "kekejar atau tidak".

### Tidak ada satu BEP gabungan — dan alasannya lebih tajam dari yang saya kira

Mode Semua Outlet menampilkan **`SUM OF OUTLET TARGETS`**, penjumlahan target masing-masing. Bukan biaya tetap total dibagi CM rata-rata tertimbang.

Saya semula menulis di komentar bahwa BEP gabungan "selalu terlihat lebih ringan". **Tesnya membuktikan itu salah**, dan yang sebenarnya lebih buruk: arahnya tidak bisa ditebak.

| Kasus | Σ BEP outlet | BEP gabungan tertimbang |
|---|---|---|
| Dua outlet mirip (50jt@60%, 40jt@55%) | Rp 156,06 juta | Rp 156,52 juta — sedikit lebih **berat** |
| Tebal-murah (10jt@80%) + tipis-mahal (90jt@20%) | Rp 462,5 juta | Rp 200 juta — **kurang dari separuh** |

Bias yang konsisten masih bisa dikoreksi di kepala. Bias yang berubah arah tergantung sebaran biaya tetap tidak bisa. Di kasus kedua, outlet yang butuh Rp 450 juta untuk impas lenyap sepenuhnya di balik rata-rata.

`audit-target.cjs` menegakkannya secara struktural: `konsolidasiTarget()` **tidak boleh menyentuh** `cmRasio`, `cmPersen`, `variabelPersen`, atau `fixedBulanan`. Penjumlahan murni tidak memerlukan satu pun dari itu — kehadirannya berarti ada BEP gabungan yang dihitung diam-diam.

### Satu angka yang paling mudah terlewat

Panel BU menampilkan **laba BU bila semua target tercapai** = Σ target laba outlet − biaya bersama BU.

Tanpa baris itu, "semua outlet hijau" akan dibaca sebagai "BU untung". Target outlet hanya menutup biaya tetap **langsungnya sendiri**; biaya bersama BU masih harus ditutup dari sisanya. Biaya korporat ditampilkan tapi tidak dikurangkan dari BU mana pun, sama seperti di Actual.

### Target tidak menulis apa pun

Semua isian di layar ini hidup di memori dan hilang bersama layarnya. Tidak tersimpan ke `outlet_costs`, tidak ke `outlet_menu_prices`, tidak ke `localStorage`.

Itu disengaja: asumsi yang tersimpan akan dibaca bulan depan oleh orang yang tidak tahu siapa yang mengetiknya. Dan ASP perencanaan yang bocor ke `outlet_menu_prices` akan mengubah harga jual sungguhan — tanpa error, hanya harga menu yang berubah karena seseorang mengisi kotak di halaman perencanaan. `audit-target.cjs` menolak `.insert/.update/.upsert/.delete/.rpc`, klien Supabase, `fetch`, dan penyimpanan peramban di kedua berkasnya.

### Perbandingan tiga konteks: tabel, bukan kartu

Ini satu-satunya layar yang boleh menampilkan ACTUAL, TARGET, dan PROJECTED bersamaan — karena pertanyaannya memang perbandingan. Justru karena itu ia digambar sebagai **tabel dengan tiga kepala kolom berlabel**, bukan tiga kartu berdampingan: kepala kolom tidak bisa terlepas dari angkanya saat digulir atau dipotret. Auditnya memeriksa bahwa label itu benar-benar ada di `<th>`.

Angka contoh dari data uji (Serpong, 1–31 Agustus, posisi 20 Agustus):

```
                       OMZET            PORSI
ACTUAL    (s/d 20 Agu) Rp  80.000.000    8.000
TARGET    (BEP)        Rp  83.333.333    8.334
TARGET    (laba 20jt)  Rp 116.666.667   11.667
PROJECTED (akhir bln)  Rp 124.000.000   12.400

Pencapaian aktual vs target : 68,6% — BELUM MENCAPAI
Proyeksi vs target          : LEWAT target sebesar Rp 7.333.333
```

Dua baris terakhir itulah gunanya modul ini. Aktual sendirian berbunyi "masih jauh"; proyeksi sendirian berbunyi "aman". Yang benar keduanya, dan hanya terbaca kalau ketiganya berdampingan.

### Kasus batas yang ditangani, bukan dihindari

| Keadaan | Hasil |
|---|---|
| CM ≤ 0 | BEP & target `null` + sebabnya. Membagi dengan CM negatif menghasilkan **omzet target negatif**, yang terbaca seolah target sudah terlampaui |
| Biaya tetap 0 | BEP = 0 (sah, bukan `null`) |
| Hari operasional 0 | target harian `null`, bulanan tetap ada |
| ASP kosong / 0 | target **omzet** tetap ada, target **porsi** `null` |
| Belum ada transaksi | perlu asumsi; tanpa asumsi target `null`, bukan 0 |
| Target laba negatif melebihi biaya tetap | ditolak — omzet negatif bukan jawaban untuk "rugi sebesar ini pun tidak apa" |
| Outlet tak terhitung dalam konsolidasi | dikeluarkan & dilaporkan. Nol berarti "tidak perlu menghasilkan apa pun untuk impas" — kebalikan dari keadaannya |

Porsi disimpan sebagai **desimal** di perhitungan dan dibulatkan **ke atas** hanya saat ditampilkan: 55,56 porsi berarti 56, karena 55 belum menutup biayanya.

### Sabotase, dan satu yang lolos

Sepuluh sabotase diuji pada mesinnya — biaya tetap ikut run-rate, target laba 0 ≠ BEP, CM negatif tetap dihitung, hari 0 dibagi diam-diam, selalu dibagi 30, ASP 0 dipakai membagi, outlet tak terhitung dinolkan, biaya bersama hilang, biaya bersama bocor ke outlet, override diabaikan. Semua tertangkap; satu perubahan kontrol yang memang tak berakibat tetap lulus.

Revisi menambah enam sabotase lagi: kotak Variable Cost % dihapus, kotak ada tapi tidak diteruskan ke mesin, kotak kosong jadi 0, biaya tetap yang belum ada dianggap nol, status tidak menunjuk yang kurang, `STATUS_HITUNG.BISA` hilang. Dua di antaranya **lolos pada percobaan pertama** dan aturannya diperketat: "kotak kosong jadi 0" lolos karena polanya dicari di mana saja dalam berkas dan baris asumsi umum masih memakai pola yang sama — sekarang dicari persis pada baris yang menyimpan isian per outlet.

Sebelas sabotase diuji pada auditnya. **Satu lolos:** mengganti nama `pencapaianTarget` jadi `pencapaianTarget2` tidak terdeteksi, karena `indexOf('export function pencapaianTarget')` juga cocok dengan namanya yang lebih panjang. Fungsi yang diganti nama terlihat masih ada, dan seluruh pemeriksaan di bawahnya memeriksa fungsi yang salah tanpa satu pun tanda.

Diperbaiki dengan mencocokkan sampai kurung buka — **dan kelemahan yang sama ditemukan juga di `audit-konteks-angka.cjs`**, tempat `ringkasBu` bisa tertukar dengan `ringkasBuProyeksi`. Keduanya sudah diperbaiki dan diuji ulang dengan sabotase yang sama.

### Yang sengaja belum dikerjakan di Phase 10A

Simulation, Pricing Simulation, perubahan Master Price, dan Target Profit Simulation yang kompleks — semuanya menunggu review. Override perencanaan (`Planning Fixed Cost`, `Planning Variable Cost %`, `Planning ASP`) sudah ada di mesin dan di layar, tapi hanya sebagai asumsi baca; tidak ada satu pun jalur simpan.

## Simulasi / what-if (Phase 10B)

Tab `🧪 Simulasi`. `js/modules/owner/simulasi.js` — mesin murni keempat, sejajar dengan `profit-outlet.js`, `proyeksi.js`, dan `target.js`.

Ia menjawab **"bagaimana kalau saya mengubah asumsi bisnis?"** — dan ia satu-satunya modul yang angkanya tidak terikat apa pun.

### Baseline dihitung fungsi yang sama, dan ini bukan detail

Godaan terbesar di modul ini adalah mengambil angka yang sudah ada di layar Actual dan menaruhnya di kolom kiri.

Itu membuat seluruh kolom Delta tidak bermakna. Kalau kedua sisi lahir dari jalur kode yang berbeda, **selisihnya mengukur perbedaan kode, bukan perbedaan asumsi** — dan itu persis kebalikan dari yang mau dijawab. Selisih Rp 6 juta yang sebenarnya berasal dari cara membulatkan akan terbaca sebagai dampak menaikkan harga.

Jadi `simulasiOutlet()` dipanggil **dua kali**: sekali dengan ekonomi apa adanya (`peran: 'baseline'`), sekali dengan ekonomi yang diubah. Kolom Baseline pun berlabel `SIMULATION`, karena ia memang bukan angka Actual.

### Dua arah pertanyaan yang sama

| Mode | Yang diisi | Yang dihitung |
|---|---|---|
| Omzet | target omzet | porsi, biaya variabel, CM, laba, margin |
| Porsi | jumlah porsi | omzet, biaya variabel, CM, laba, margin |

Keduanya wajib bertemu di angka yang sama, dan ada uji yang menuntut itu. 3.000 porsi @ Rp 50.000 dan omzet Rp 150 juta harus menghasilkan laba Rp 40 juta yang identik — kalau tidak, salah satu arahnya punya rumus sendiri.

### Potongan tidak dihitung dua kali

`promo` dan `fee` sama-sama bisa mewakili "uang yang tidak sampai ke kita", dan menerapkan keduanya sebagai biaya variabel akan memotong dua kali. Pembagiannya disengaja:

```
promo -> menurunkan HARGA EFEKTIF   (Rp 50.000 promo 10% = Rp 45.000)
fee   -> memotong OMZET             (komponen biaya variabel)
```

Omzet dihitung dari harga efektif; fee dipotong dari omzet itu. Tidak ada satu rupiah pun yang lewat dua kali.

Jebakan kedua lebih halus. Kalau pengguna mengisi **Variable Cost % langsung** DAN mengisi HPP, komponennya **tidak** ditambahkan di atas angka langsung — HPP akan terhitung dua kali, dan setiap kenaikan harga akan terlihat tidak menolong apa pun. Yang dipakai selalu dilaporkan di layar sebagai `langsung` / `terurai` / `baseline`, dan percampurannya diberi peringatan, bukan dibereskan diam-diam.

### Biaya tetap tidak masuk ke harga jual

Membebankan sewa ke tiap porsi supaya "marginnya kelihatan sehat" menghasilkan harga yang **naik ketika penjualan turun** — persis kebalikan dari yang seharusnya terjadi. Biaya tetap ditutup oleh volume, dan itulah gunanya BEP.

`audit-simulasi.cjs` menegakkannya secara struktural: tubuh `hargaSimulasi()` tidak boleh menyebut `fixed`, `sewa`, `hariOperasional`, atau `targetLaba` sama sekali.

Rumus harganya dipinjam dari `pricing.js` (Food Cost / Markup / Margin), tidak ditulis ulang — menulis ulang berarti dua definisi "markup" yang bisa menyimpang, dan yang satu sudah dipakai menetapkan harga sungguhan.

### Contoh what-if

Harga Rp 50.000 → Rp 55.000, biaya variabel 40% → 35%, pada 3.000 porsi:

```
Metrik                        Baseline        Simulasi          Delta
Variable Cost %                  40,0%           35,0%         −5,0 pp
Contribution Margin %            60,0%           65,0%         +5,0 pp
BEP Omzet / bulan        Rp 83.333.333   Rp 76.923.077  −Rp 6.410.256
Target Omzet / bulan    Rp 116.666.667  Rp 107.692.308  −Rp 8.974.359
Target Porsi / bulan             2.333           1.958           −375
Operating Profit         Rp 40.000.000   Rp 57.250.000 +Rp 17.250.000
Operating Margin                 26,7%           34,7%         +8,0 pp
```

Warna delta memakai arti tiap baris, bukan tandanya: **BEP yang turun itu kabar baik, laba yang turun bukan.** Satu aturan seragam akan menghijaukan BEP yang membengkak.

### Tidak menulis apa pun — dijaga di dua lapis

Semua isian hidup di memori layar dan hilang bersamanya. Tidak ada tombol simpan, tidak ada `outlet_menu_prices`, tidak ada `outlet_costs`, tidak ada `localStorage`.

Harga hasil simulasi **tidak bisa dipasang dari sini**. Kalau mau dipakai, ia diketik ulang di Admin Portal → Menu → Harga per Outlet, tempat perubahannya tercatat sebagai keputusan. Jarak antara "hitung harga seandainya" dan "pasang harga itu" tinggal satu tombol — dan tombol itu akan terasa sangat masuk akal untuk ditambahkan, jadi auditnya menolak tombol bernada menyimpan **bahkan yang belum terhubung ke mana pun**.

Buktinya dijalankan, bukan diklaim: 200 simulasi dengan asumsi yang berubah-ubah, lalu `sales`, `products`, `outlet_costs`, hasil Actual, Projection, dan Target dibandingkan JSON-nya sebelum dan sesudah — semuanya utuh, dan menghitung ulang ketiganya menghasilkan objek yang identik.

### Sabotase

Empat belas pada mesinnya (CM negatif dihitung, double counting HPP, promo diabaikan, fee hilang, porsi negatif diteruskan, ASP 0 dipakai membagi, hari 0 dipakai membagi, target laba 0 ≠ BEP, delta terbalik, BEP naik dianggap baik, outlet rusak ikut dijumlahkan, kemasan hilang dari margin, HPP kosong jadi nol) — semua tertangkap, kontrolnya tetap lulus. Satu sempat lolos: "outlet rusak ikut dijumlahkan", karena uji konsolidasinya hanya berisi outlet yang sehat. Ujinya ditambah.

Enam belas pada auditnya. **Dua lolos**, keduanya karena polanya dicari "di mana saja dalam berkas":

- melumpuhkan penjaga `bisaPorsi` lolos karena pola yang sama masih ada di `susunVariabel()` beberapa puluh baris di atasnya — sekarang dicocokkan pada baris `const bisaPorsi = …` itu sendiri;
- melumpuhkan penolakan porsi negatif lolos karena kalimat penolakan yang sama masih ada di cabang omzet — sekarang **dihitung**, harus ada dua.

## Export Excel bergambar (Inventaris Aset)

Admin Portal → Inventaris Aset punya tombol **⇩ Export Excel**. Fotonya benar-benar tertanam di dalam sel, bukan tautan.

### Kenapa butuh pustaka kedua

`core/xlsx.js` memakai SheetJS versi komunitas, dan versi itu **tidak bisa menyisipkan gambar sama sekali** — kemampuannya hanya ada di versi berbayar. Tidak ada opsi dan tidak ada jalan memutar; `writeFile` cuma menghasilkan berkas tanpa gambar, tanpa memberi tahu apa pun.

Dua jalan pintas yang sengaja tidak diambil:

- **Formula `=IMAGE("url")`.** Bucket `asset-photos` bersifat privat, jadi yang bisa ditulis hanya signed URL — dan signed URL kedaluwarsa. Berkas yang hari ini penuh gambar akan jadi deretan sel rusak dalam hitungan hari, di komputer orang yang sudah tidak ingat berkas itu datang dari mana.
- **Tautan "lihat foto".** Bukan yang diminta, dan punya masalah kedaluwarsa yang sama.

Jadi dipakai **ExcelJS** (`core/xlsx-foto.js`), dimuat dari CDN hanya saat tombolnya ditekan. Gambarnya ditanam sebagai berkas di dalam `.xlsx`, jadi tetap terlihat lima tahun lagi tanpa internet. `core/xlsx.js` tidak diubah perannya — laporan lain tetap memakainya.

### Tiga keadaan sel foto yang harus terlihat berbeda

| Keadaan | Isi sel |
|---|---|
| ada fotonya | gambar tertanam |
| memang belum difoto | `-` |
| berfoto tapi gambarnya gagal diambil | `(foto gagal dimuat)` |

Kalau dua yang terakhir sama-sama dikosongkan, laporan akan terlihat seperti separuh asetnya belum difoto — dan orang akan disuruh memotret ulang barang yang fotonya sudah ada. Toast-nya pun menyebut angkanya: "Excel terunduh — 42 foto ikut, 3 gagal dimuat", bukan sekadar "berhasil".

### Bug yang ketahuan justru dari tes ini — dan ia ada di helper lama

`Number('')` adalah `0`.

Kolom numerik diproses dengan membuang semua karakter non-angka lalu memanggil `Number()`. Untuk `"Rp 1.500.000"` itu benar. Untuk `"-"`, `"n/a"`, atau `"belum ada"`, hasil pembuangannya adalah string **kosong** — dan `Number('')` lolos `isFinite` sebagai nol.

Jadi sel bertanda `-` di kolom rupiah tertulis sebagai **angka nol**. Selnya tampak wajar, `SUM`-nya jalan, totalnya salah, dan tidak ada satu pun tanda.

Bug ini ada di `core/xlsx.js` sejak awal, dan berkas itu dipakai **9 modul** — laporan kas, opname, nota, produk, data staff, dokumen kirim, dan lainnya. Diperbaiki di satu tempat (`keAngka()` yang sekarang diekspor dan dipinjam oleh helper bergambar), supaya tidak ada laporan yang tertinggal.

### Yang diuji: isi ZIP-nya, bukan "tidak error"

Kegagalan paling mungkin di sini **tidak melempar error sama sekali**: berkasnya terunduh, ukurannya wajar, Excel membukanya tanpa keluhan — dan kolom fotonya kosong. Persis itu yang terjadi kalau dipakai SheetJS.

`tools/test-xlsx-foto.mjs` karena itu membongkar `.xlsx`-nya sebagai arsip ZIP dan memeriksa `xl/media/` benar-benar berisi berkas gambar, drawing XML-nya ada, gambarnya menempel di **baris dan kolom yang benar** (gambar yang meleset satu baris lebih buruk daripada tidak ada — foto kulkas di baris kursi adalah data yang keliru, bukan data yang hilang), tinggi barisnya disetel, dan angka tetap bertipe number.

Modul aslinya yang diuji, bukan salinan logikanya: empat API peramban (`window`, `document`, `URL.createObjectURL`, `Blob`) dipalsukan seadanya di tes.

Delapan sabotase dicoba; semuanya tertangkap, kontrolnya tetap lulus. Satu di antaranya — base64 yang terpotong — **lolos pada percobaan pertama**, karena contoh rusak yang saya pakai kebetulan mengandung karakter di luar alfabet base64 dan sudah tertolak lebih awal. Contohnya diganti dengan `AAAAA`: seluruh karakternya sah, hanya panjangnya bukan kelipatan 4. Bentuk itulah yang muncul dari data URL terpotong, dan tanpa penjaganya ia meledak di dalam pustaka ZIP **setelah seluruh baris selesai diproses** — satu foto cacat membatalkan laporan 300 aset, dengan pesan yang tidak menunjuk baris mana pun.

### Catatan

Tesnya butuh ~30 detik di sandbox, dan 27 detik di antaranya hanya `require('exceljs')` yang membaca ribuan berkas kecil lewat mount. Di peramban ia satu berkas CDN 1 MB.

## Cari menu di layar Penjualan (Staff App)

Kotak **Cari menu** di samping saringan Kategori. Kata dicocokkan satu per satu, urutannya bebas — "nasi gor" dan "goreng nasi" sama-sama menemukan "Nasi Goreng Spesial". Subkategori ikut dicari, jadi "panas" langsung memunculkan kelompoknya.

### Yang harus dibereskan dulu sebelum saringan ini aman

Layar ini menggambar ulang seluruh tabel setiap kali saringannya berubah, dan kotak isian yang digambar ulang kehilangan isinya. Lebih jauh: SIMPAN membaca isian lewat `querySelectorAll('.sl-qty')`, yang **hanya menemukan baris yang sedang terlihat**.

Bug itu sudah ada sebelum saringan nama — berganti kategori saja sudah menghapus angka yang diketik. Tapi dengan saringan nama ia berubah dari jarang jadi **hampir pasti**: alur paling wajar adalah ketik satu menu, cari menu berikutnya, ketik lagi. Setiap pencarian akan membuang yang sebelumnya, dan yang tercatat cuma yang terakhir.

Kegagalannya tidak menampilkan error apa pun. Rekapnya terlihat wajar, uang di kasir tidak cocok, dan tidak ada yang bisa menunjuk penyebabnya.

Maka jumlah yang diketik sekarang disimpan di `state.qty`, bukan di kotaknya:

| Sebelum | Sesudah |
|---|---|
| isian hilang tiap ganti saringan | isian bertahan; kotak diisi ulang dari ingatan |
| SIMPAN membaca kotak yang terlihat | SIMPAN membaca ingatan (`isianTerkirim`) |
| pendengar `input` per baris | satu pendengar di `<tbody>` — pendengar per baris ikut hilang saat barisnya digambar ulang |

### Dua hal yang dikatakan ke staff, bukan disimpan sebagai catatan kode

**Isian yang sedang tersembunyi disebut namanya.** Kalau ada 5 menu terisi dan hanya 1 yang lolos saringan, di atas tabel tertulis "5 menu sudah diisi — 4 di antaranya sedang tidak terlihat: Nasi Goreng (20), Es Teh (12)…". Tanpa itu, tombol Simpan terlihat seperti hanya akan menyimpan satu, dan staff bisa mengetik ulang yang lain. Menyebut hitungannya saja tidak cukup — di tengah antrean pembeli, tidak ada yang mau membatalkan saringan satu per satu untuk memastikan.

**Ganti outlet meminta konfirmasi** kalau sudah ada isian. Kalau angka Serpong ikut menempel saat staff pindah ke Sentul sekadar mengecek sesuatu, penjualan tercatat di outlet yang salah dan stok outlet yang salah ikut terpotong — koreksinya harus lewat admin.

Setelah tersimpan, ingatannya **ikut dikosongkan**. Kalau hanya kotaknya yang dibersihkan, isian yang sedang tersaring keluar tetap tinggal dan ikut terkirim lagi pada penyimpanan berikutnya — penjualan ganda yang **tidak** tertangkap penanda kiriman, karena kirimannya memang berbeda.

### Sabotase

Logikanya dipisah ke `js/modules/sales/saring-menu.js` (murni, tanpa impor) dan diuji di `tools/test-saring-menu.mjs`. Sembilan sabotase; **dua lolos pada percobaan pertama**, keduanya pola yang sama dengan yang sudah ditemui di Phase 10A/10B:

- menambahkan parameter `terlihat` ke `isianTerkirim()` lolos karena ujinya memanggil dengan satu argumen, jadi penyaringnya tak pernah aktif — sekarang **bentuk fungsinya** yang dikunci (`isianTerkirim.length === 1`), plus pemeriksaan bahwa layar tidak kembali mengumpulkan item dari DOM;
- membuang `state.qty.clear()` di blok keberhasilan lolos karena pemanggilan yang sama masih ada di penukar outlet — sekarang dicari **berpasangan** dengan `state.ref = null` di blok yang tepat.

## Edit & hapus penjualan — dan stoknya benar-benar ikut (0101)

### Kenapa sebelumnya tidak berpengaruh ke stok

Bukan karena rusak: **fiturnya memang tidak pernah ada.**

`sales` sejak 0025 hanya punya policy `SELECT`. Tidak ada `UPDATE`, tidak ada `DELETE`, tidak ada RPC yang mengubahnya — jadi mengedit penjualan mustahil, dan karena mustahil, pembalikan stoknya pun tidak pernah ditulis.

Yang menyesatkan: **PostgREST tidak menganggap penolakan RLS sebagai error.** Ia membalas sukses dengan nol baris. Klien yang mencoba `update` akan melihat "berhasil" dan tidak ada yang berubah — persis gejala yang dilaporkan.

### Bentuknya: pergerakan penyeimbang

Sama seperti produksi (0092), nota (0084), dan opname (0085): pergerakan stok lama **tidak pernah** diubah atau dihapus. Yang ditulis adalah pergerakan baru sebesar selisihnya. Kalau ada penerimaan atau opname di antara penjualan dan koreksinya, menimpa angka lama akan menghasilkan urutan yang tidak pernah terjadi.

### Hapus = barisnya benar-benar hilang

Berbeda dengan produksi & opname yang memakai penanda batal, di sini baris `sales`-nya **dihapus**. Itu keputusan pemilik. Konsekuensinya ditangani, bukan diabaikan:

| Risiko | Penanganan |
|---|---|
| pergerakan stok ikut terhapus | `sale_id` dibuat `on delete set null`, **bukan** `cascade`. Cascade akan melenyapkan pemakaian bahan yang benar-benar terjadi, dan saldo stok berubah diam-diam |
| ceritanya hilang bersama barisnya | dititipkan ke catatan pergerakan: `"Batal penjualan Nasi Goreng 20 porsi (12 Agu) — salah input"` |
| `sales_submissions` menyimpan omzet yang barisnya sudah tiada | dihitung ulang setelah setiap edit & hapus |

### Harga tidak pernah dibaca ulang

`ubah_penjualan()` memakai `unit_price` yang **sudah tersimpan** di baris itu, bukan `harga_outlet_aktif()`.

Kalau harganya dibaca ulang, membetulkan salah ketik jumlah di hari Senin akan diam-diam mengubah omzet hari Sabtu ke harga yang baru naik. Tidak ada error, tidak ada tanda; omzet historis sekadar bergeser. Itu persis yang dijaga sejak 0099, dan tidak boleh bocor lewat pintu edit.

### Siapa yang boleh

Pencatatnya sendiri **hari itu juga**, atau Admin BU kapan saja — bentuk yang sama dipakai produksi. Batas "hari ini" ada karena koreksi yang datang berhari-hari kemudian hampir selalu menyentuh periode yang laporannya sudah dibaca orang.

### Dibuktikan dengan angka, bukan dengan membaca SQL

Pertanyaan "apakah stoknya sudah ikut berubah?" tidak bisa dijawab dengan membaca kode: tandanya bisa terbalik, atau resep yang dipakai membalik berbeda dari yang dulu memotong. Keduanya menghasilkan selisih yang terlihat wajar dan tidak akan pernah dicurigai.

`tools/test-migrasi-0101-0102.mjs` menjalankan migrationnya di **Postgres sungguhan** (PGlite) dan memeriksa **saldo stoknya**:

```
Nasi Goreng — 1 porsi = 200 g beras + 50 g bumbu

catat 10 porsi   → beras −2.000 g
ubah  10 → 15    → beras −3.000 g   (penyeimbang +/−, bukan hitung ulang)
ubah  15 →  8    → beras −1.600 g
HAPUS            → beras       0 g  ← kembali persis
```

Juga diuji: harga tetap Rp 25.000 walau daftar harga dinaikkan jadi Rp 40.000 di tengah jalan; buku besar bertambah (2 baris) bukan ditimpa; orang lain ditolak; pencatat ditolak untuk penjualan kemarin; qty 0 diarahkan ke Hapus; menu tanpa resep tetap bisa dikoreksi omzetnya dengan `stok_disesuaikan: false` yang dikatakan di layar.

**Sebelas sabotase** dicoba pada migrationnya — tanda selisih dibalik, hapus malah memotong lagi, harga dibaca ulang dari master, `sale_id` diubah jadi `cascade`, wewenang dimatikan, batas hari ini dihapus. Semua tertangkap; kontrolnya tetap lulus.

## Kategori aset & pindah massal (0102)

### Kategori: kolom teks, bukan tabel tersendiri

Persis seperti `products.category`. Daftar pilihannya dibangun dari nilai yang **sudah ada** (`select distinct`), jadi "tambah kategori" cukup dengan mengetik nama baru dan memilih "+ Tambah …" — tidak ada langkah "buat kategori dulu" yang harus dikerjakan admin sebelum staff bisa mencatat barang.

Filternya ada di **Staff App maupun Admin Portal**, dan ikut ke export PDF & Excel. Setelah menyimpan, dropdown saringan langsung diperbarui — tanpa itu, orang yang baru membuat "Elektronik" tidak akan menemukannya sampai halamannya dimuat ulang, dan akan membuatnya lagi.

Yang **hilang** dari pilihan ini dan diterima: salah ketik menghasilkan kategori baru ("Elektronik" vs "elektronik"). Master Produk sudah hidup dengan itu sejak awal.

### Pindah massal: kenapa lewat RPC

Policy `assets_update` memeriksa `has_outlet_scope` pada baris lama dan baru. Sekilas cukup — tapi dua hal tidak terjamin dari sana:

1. **`business_unit_id` tidak diperiksa sama sekali.** Aset bisa mendarat di BU yang outletnya bukan miliknya, dan setiap laporan per-BU akan memuat atau kehilangan aset itu tanpa alasan yang terlihat.
2. **PostgREST membalas sukses dengan nol baris saat RLS menolak.** Pemindahan 40 aset yang seluruhnya ditolak akan terlihat berhasil, dan yang mencarinya di outlet tujuan tidak akan menemukannya.

`pindah_aset()` memeriksa wewenang di outlet **asal maupun tujuan**, memastikan outlet tujuan memang milik BU tujuan, dan **mengembalikan jumlahnya**: `"12 aset dipindahkan · 3 ditolak (di luar outlet yang bisa kamu kelola)"`.

Di layar, dropdown outlet **mengikuti** BU yang dipilih — kombinasi mustahil tidak bisa dipilih, bukan ditolak setelah tombol ditekan.

### Centang disimpan di luar tabel

Tabelnya digambar ulang tiap kali saringan berubah, dan centang yang hidup di DOM ikut hilang. Kalau begitu, admin yang memilih 5 aset di outlet A lalu mengganti saringan untuk memilih 3 di outlet B akan memindahkan **3, bukan 8** — tanpa satu pun tanda bahwa 5 lainnya terlepas. Pola kegagalan yang sama persis dengan isian penjualan yang tersaring keluar.

"Pilih semua" sengaja hanya menyentuh yang **sedang terlihat**.

### Fotonya ikut pindah — dan urutannya disengaja

Foto tersimpan di `<outlet_id>/<asset_id>.<ext>` dan izin bacanya mengikuti outlet (0050), jadi aset yang pindah kehilangan akses ke foto lamanya.

Memindahkan berkas storage tidak bisa dilakukan dari SQL. Jadi `pindah_aset()` **mengosongkan** `photo_path` bagi yang berganti outlet, lalu klien memindahkan berkasnya (`storage.move`, bukan unduh-lalu-unggah) dan mengisi ulang kolomnya. Kegagalan di sini berakhir sebagai aset **tanpa foto** — bukan aset dengan tautan yang selalu gagal dibuka. "-" yang jujur mengalahkan tautan yang selalu gagal, dan jumlah yang gagal disebutkan di toast.

Barisnya dipindahkan lebih dulu, berkasnya menyusul: kalau pemindahan baris gagal, tidak ada berkas yang terlanjur pindah dan tertinggal di folder yang salah.

## Draft surat jalan & stok bergeser saat terima (0103)

### Alur

```
LAMA  Outlet order → CK kirim (stok CK −) → Outlet terima (stok outlet +)

BARU  Outlet order → CK siapkan DRAFT  (nomor SJ ada, stok DIAM)
                   → CK buka & cek     (isinya masih bisa diubah)
                   → CK kirim          (stok masih DIAM)
                   → Outlet terima     (stok CK − DAN stok outlet + sekaligus)
```

Draft ada karena cara kerjanya memang begitu: CK menyiapkan bahan H-1, besoknya draftnya tinggal diperiksa ulang dan dikirim. Sebelum ini, "menyiapkan" berarti sudah memotong stok CK semalaman untuk barang yang belum berangkat.

### Konsekuensi yang perlu diketahui, bukan disembunyikan

Stok bergeser seluruhnya saat diterima. Artinya **selama barang di jalan, stok CK masih terlihat penuh** padahal barangnya sudah keluar — CK bisa menjanjikan barang yang sama ke outlet lain, dan opname CK sore hari akan menemukan selisih sebesar yang sedang dalam perjalanan.

Untungnya juga nyata: tidak ada lagi **"stok hantu"** — barang yang sudah dipotong dari CK tapi tidak pernah sampai ke outlet mana pun karena kirimannya tidak pernah dikonfirmasi. Sebelum ini barang seperti itu lenyap dari kedua sisi.

Susut di perjalanan tetap tercatat: CK berkurang sebesar yang **dikirim**, outlet bertambah sebesar yang **diterima**, dan selisihnya disebut angkanya di toast — bukan didiamkan sampai muncul di opname berminggu-minggu kemudian.

### Kiriman lama tidak boleh terpotong dua kali

Ini bagian paling berbahaya dari migration ini.

Kiriman yang sudah berstatus `sent` **sebelum** 0103 dijalankan sudah memotong stok CK saat dibuat. Kalau `receive_dispatch()` yang baru menulis `transfer_out` untuk semua kiriman, kiriman lama yang baru dikonfirmasi besok akan terpotong **dua kali** di CK. Tidak ada error, tidak ada tanda — stok CK sekadar berkurang dua kali lipat untuk kiriman yang kebetulan berada di tengah jalan saat migration dijalankan, dan selisihnya diserap opname sebagai "susut".

Dijaga dengan **memeriksa buku besarnya sendiri**, bukan kolom penanda:

```sql
exists (select 1 from stock_movements
        where dispatch_id = ... and movement_type = 'transfer_out')
```

Pemeriksaan itu tidak bisa basi. Kolom penanda perlu di-backfill, dan backfill yang meleset menghasilkan kesalahan yang persis sama tanpa cara mengetahuinya.

### Order tetap `open` sampai draftnya dikirim

Selama masih draft, outlet pemesan memang belum menerima apa pun. Menutup ordernya lebih awal akan membuat layar outlet berbunyi "sudah dikirim" untuk barang yang masih di rak CK — dan kalau draftnya dibatalkan, ordernya sudah terlanjur tertutup.

Satu order = satu draft. Menekan "Siapkan" dua kali ditolak, kalau tidak akan lahir dua nomor SJ untuk order yang sama dan yang kedua dikirim tanpa ada yang sadar barangnya dobel.

Menghapus draft mengembalikan ordernya ke antrean — dan memang bisa disiapkan ulang sesudahnya.

### Draft tidak muncul di riwayat outlet tujuan

Draft adalah siapan internal CK. Kalau ikut muncul di riwayat, outlet tujuan akan melihat "ada kiriman untuk saya" untuk barang yang belum berangkat, lalu menunggu sesuatu yang belum dikirim. Draft punya tabnya sendiri di sisi CK.

Draft milik **outlet asal**, bukan pembuatnya: shift pagi menyiapkan, shift berikutnya yang mengirim. Kalau dikunci ke pembuat, draft H-1 tidak akan bisa disentuh orang yang masuk besoknya.

### Fungsi lama di-drop

`create_dispatch()` dan `fulfill_stock_order()` dihapus. Aplikasi ini PWA — versi lama bisa masih terpasang di HP staff. Kalau dibiarkan hidup dengan perilaku baru, staff di klien lama akan menekan "Kirim", melihat "berhasil", dan yang terjadi sebenarnya hanya draft tersimpan: barangnya berangkat secara fisik, sistemnya diam, tanpa satu pun pesan. Dengan di-drop, klien lama gagal dengan pesan yang bisa ditindaklanjuti.

PDF surat jalan juga baru dicetak **saat dikirim**, bukan saat draft dibuat — surat jalan yang sudah tercetak untuk barang yang masih di rak adalah dokumen yang menyesatkan siapa pun yang memegangnya.

### Dibuktikan dengan saldo, bukan dengan membaca SQL

`tools/test-migrasi-0103.mjs` menjalankan migration di Postgres sungguhan (PGlite) dan memeriksa saldo di tiap tahap:

```
stok awal CK        : ayam 100
buat draft 15       : ayam 100   ← DIAM
kirim               : ayam 100   ← masih DIAM
outlet terima 13    : ayam  75, outlet +13, susut 2 dilaporkan

kiriman LAMA (dibuat sebelum migration, CK sudah −10):
outlet terima 10    : CK TIDAK berkurang lagi, outlet +10
                      hanya ada SATU transfer_out untuk kiriman itu
```

**Delapan belas sabotase** dicoba — penjaga dobel dimatikan, CK dipotong sebesar yang diterima alih-alih yang dikirim, kirim langsung jadi received, order ditutup saat draft dibuat, satu order boleh banyak draft, wewenang dimatikan, siapa pun boleh mengonfirmasi terima, draft bisa langsung diterima, draft boleh dikosongkan. Semua tertangkap; kontrolnya tetap lulus.

### Tiga kesalahan yang lolos ke produksi — dan kenapa ujinya buta

Migration ini **gagal saat dijalankan pertama kali**, dan penyebabnya satu hal yang sama: kerangka uji PGlite-nya membuat skema dari nol, bukan menyerupai keadaan produksi.

| Kesalahan | Kenapa uji dari nol tidak melihatnya |
|---|---|
| `42P13 cannot change return type` — `receive_dispatch` lama `void`, baru `jsonb` | uji membuat fungsinya dari nol, jadi tidak pernah ada versi lama untuk bertabrakan |
| Membuat DRAFT mengumumkan "barang dikirim" ke Telegram | trigger 0046 (`after insert`) tidak ada di kerangka ujinya |
| Menjalankan ulang gagal `42710` — trigger baru tidak ikut di-drop | ketahuan justru oleh pemeriksaan idempotensi yang memang sudah ada |

Kerangka ujinya sekarang membuat **versi lama** `receive_dispatch` (yang `void`) dan **trigger notifikasi 0046 apa adanya** lebih dulu. Keempat sabotase baru — menghapus `drop function`, membuang penyaring draft di trigger, membuang `drop trigger` yang baru, dan memutus notifikasi kirim — semuanya tertangkap.

Pelajarannya bukan "kurang teliti": uji yang tidak menyerupai produksi akan **hijau untuk migration yang tidak bisa dijalankan di produksi**. Itu kelas kegagalan yang sama dengan yang dijaga di seluruh berkas ini.

### Notifikasi Telegram ikut berubah

Momen "barang dikirim" berpindah dari INSERT ke UPDATE (`draft` → `sent`). Dijaga di dua lapis dengan arah gagal yang disengaja:

- **SQL** — INSERT berstatus `draft` tidak memicu trigger sama sekali.
- **Edge Function** — UPDATE ke `sent` dipetakan jadi `dispatch_sent`; `draft` selalu diabaikan.

Kalau Edge Function belum sempat di-deploy ulang, notifikasi kirim **hilang** — bukan **salah**. Diam lebih baik daripada mengumumkan barang berangkat padahal masih di rak.

## Lencana kartu Beranda Staff (0104)

Permintaannya: tanda di kartu modul kalau ada perubahan, hilang setelah dibuka. Yang dibuat sedikit berbeda, dan alasannya penting.

### Dua jenis tanda, bukan satu

| | Merah + angka | Titik biru |
|---|---|---|
| Artinya | ada yang **menunggu dikerjakan** | ada **aktivitas baru** sejak terakhir dibuka |
| Hilang saat | **pekerjaannya selesai** | **kartunya dibuka** |
| Dihitung di | server (`lencana_beranda`) | klien (`core/lencana.js`) |

Yang diminta adalah jenis kedua. Tapi jenis kedua sendirian punya kelemahan serius di aplikasi operasional: staff membuka Pengiriman, melihat tiga kiriman perlu dikonfirmasi, lalu dipanggil tamu. Tandanya sudah hilang — padahal kerjanya belum, dan besoknya tidak ada lagi yang mengingatkan.

Itu pola "kegagalan yang terlihat seperti keberhasilan" yang dijaga di seluruh aplikasi ini. Maka yang merah dipakai untuk **pekerjaan**, yang biru hanya untuk **kabar** — dan kalau keduanya ada, merah menang.

Bentuknya juga sengaja berbeda, bukan cuma warnanya: angka dalam pil versus titik kecil. Kalau bedanya hanya warna, staff akan menghafal "ada tanda = ada kerjaan" dan titik biru ikut terbaca sebagai tuntutan — dan mata yang kesulitan membedakan merah-biru tidak punya petunjuk lain sama sekali.

### Yang dihitung

| Kartu | Lencana | Cakupan |
|---|---|---|
| Pengiriman | kiriman masuk belum dikonfirmasi + (CK) order menunggu + draft belum dikirim | outlet |
| Bahan | bahan bersaldo **minus** | outlet |
| Daily Activities | item **hari ini** yang belum dicentang | outlet |
| Penjualan | **!** kalau belum ada input hari ini | outlet |
| Shift | **!** kalau ada jadwalmu hari ini yang belum di-clock-in | **pribadi** |
| Pengajuan Cuti | titik biru saja — status pengajuanmu berubah | **pribadi** |
| Reservasi | reservasi aktif hari ini + pending untuk hari mendatang | outlet |

Penjualan dan Shift memakai `!`, bukan angka. "1" di kartu Penjualan akan terbaca "ada 1 penjualan menunggu", padahal artinya justru **belum ada apa-apa**; dan seorang staff punya paling banyak satu shift sehari, jadi "1" di sana pun menyesatkan.

### Shift, Cuti: lencana yang bersifat pribadi

Dua kartu ini menghitung milik **akun yang membuka**, bukan milik outlet. Kalau Shift menghitung jadwal seluruh outlet, setiap orang melihat tanda untuk shift rekannya — dan tidak ada satu pun yang bisa menghilangkannya sendiri.

**"Mode shift" tidak punya kolom.** Yang menandai outlet memakai shift adalah ada-tidaknya jam shift **aktif** di `outlet_shifts` — satu-satunya syarat yang membuat jadwal bisa disusun sama sekali. Memakai `shift_settings` (yang punya default 2 untuk semua BU) akan menyalakan lencana di outlet yang tidak pernah menyentuh modul shift.

**Cuti tidak pernah berangka.** Menyetujui cuti hanya ada di Admin Portal, jadi di Staff App tidak ada pekerjaan yang menunggu — yang ada cuma kabar. Waktunya diambil dari `reviewed_at`, bukan `created_at`: yang jadi kabar adalah **keputusannya**. Kalau dipakai `created_at`, mengajukan cuti akan menyalakan titik biru untuk diri sendiri, dan pengajuan lama yang baru diputus hari ini justru **tidak** menyala.

### Reservasi: dua hal, satu angka, tanpa hitung ganda

`hari_ini` (reservasi hari ini yang masih pending/confirmed) + `menunggu_putusan` (pending untuk hari mendatang). Keduanya sengaja tidak tumpang tindih — tanpa pengecualian hari ini di bagian kedua, satu reservasi terhitung dua kali dan angkanya tidak akan pernah cocok dengan apa pun di layar.

Pending yang tanggalnya **sudah lewat** tidak dihitung: ia tidak bisa lagi disiapkan, dan menyalakannya berarti lencana yang tidak akan pernah padam sampai seseorang membereskan data lama.

### Satu RPC, bukan sebelas query

Beranda punya sebelas kartu. Menghitung satu per satu berarti sebelas permintaan yang tiba pada waktu berbeda di sinyal seadanya — berandanya terlihat berkedip-kedip. Satu RPC berarti satu perjalanan, dan angkanya konsisten satu sama lain karena lahir dari satu transaksi.

Lencananya digambar **sesudah** kartunya, bukan bersamaan: beranda harus muncul seketika, dan yang paling dibutuhkan adalah kartunya, bukan angkanya. Kalau hitungannya gagal, beranda tetap tergambar tanpa tanda.

### Scope diperiksa eksplisit

`security definer` mematikan RLS. Tanpa `has_outlet_scope`, siapa pun bisa membaca keadaan operasional outlet mana pun sekadar dengan menebak id-nya — berapa kiriman menggantung, berapa bahan minus. Angka itu sendiri sudah membocorkan banyak hal, dan kebocorannya tidak menghasilkan satu pun error.

### Batas yang diketahui

Daily Activities dihitung dari sesi yang **sudah dibuka** hari ini. Outlet yang belum membuka satu pun sesi tidak akan berlencana — menghitung "yang seharusnya dikerjakan" menuntut tahu sesi mana yang jadwalnya jalan hari ini di outlet itu, dan tebakan yang salah menghasilkan lencana yang tidak pernah bisa dihilangkan. `ada_sesi_hari_ini` tetap dikirim supaya layar bisa membedakan "sudah beres" dari "belum mulai".

"Terakhir dibuka" disimpan **per perangkat** (`localStorage`), bukan di server — pertanyaannya "apa yang baru sejak *saya* terakhir melihat", dan orang yang sama di HP lain memang belum melihatnya di HP itu. Kalau penyimpanannya diblokir (mode privat), titik biru mati dan lencana merah tetap bekerja: yang hilang kabar, bukan pekerjaan.

Modul yang **belum pernah dibuka** tidak dianggap punya kabar baru. Kalau dianggap baru, staff di hari pertama melihat seluruh kartu bertitik — dan titik yang muncul di mana-mana tidak menyampaikan apa pun.

### Sabotase

Delapan pada RPC 0104 (penjaga scope dimatikan, kiriman selesai ikut dihitung, saldo nol dianggap minus, aktivitas kemarin ikut, penjualan kemarin memadamkan, seru jadi angka, CK ikut dilencanai, outlet baru dapat waktu 1970) — semuanya tertangkap.

Tiga belas pada 0105. **Tiga lolos pada percobaan pertama**, dan penyebabnya sama: dua penjaga yang saling menutupi.

- `is_off = false` dan `shift_id is not null` **saling menggantikan** — constraint `shift_or_off` di 0034 sudah menjamin libur selalu ber-`shift_id` null. Menghapus salah satunya tidak mengubah hasil apa pun. Kerangka ujinya sempat tidak memuat constraint itu, jadi sabotase terlihat lolos untuk keadaan yang sebenarnya mustahil di produksi. Constraint-nya sekarang ada di kerangka uji, dan komentarnya menyatakan terus-terang bahwa keduanya memang defence-in-depth, bukan dua penjaga yang berbeda.
- `max(reviewed_at)` versus `where reviewed_at is not null` juga saling menutupi. Ditutup dengan kasus yang memisahkan keduanya: pengajuan berumur 30 hari yang baru diputus hari ini — waktunya harus hari ini, bukan 30 hari lalu.

Delapan pada modul murninya. **Satu lolos:** melonggarkan `angka()` jadi `Number(v)` apa adanya, karena semua kasus uji kebetulan menghasilkan hasil yang sama. Ditutup dengan kasus `true`, `[]`, `{}`, dan string kosong — `Number(true)` adalah `1`, dan lencana "1" yang lahir dari boolean terlihat persis seperti satu pekerjaan sungguhan. Jebakan yang sama dengan yang dijaga di `pricing.js`.

## Menilai ulang presensi saat jadwal shift dikoreksi belakangan (0106)

### Yang dilaporkan

```
Rabu  : dijadwalkan shift pagi, staff clock in -> tercatat TERLAMBAT 140 menit
Jumat : jadwal Rabu-nya dikoreksi (ternyata shift siang)
Hasil : keterangan terlambatnya TIDAK berubah
```

### Bukan kerusakan — fiturnya memang menolak

`late_status` dan `late_minutes` adalah **potret** yang diambil sekali saat clock in. `0074` menuliskan alasannya: penilaian kehadiran memakai aturan yang berlaku **saat itu**.

Tombol ↻ yang sudah ada memang sengaja melewati baris yang sudah pernah dinilai:

```sql
if not p_paksa and r.late_status is not null and r.late_status <> 'no_schedule'
```

Parameter `p_paksa` sudah ada sejak 0074, tapi **tidak pernah dipasang ke layar**. Jadi jalan keluarnya ada; yang tidak ada adalah pintunya.

### Kenapa tidak cukup "pasang saja tombolnya"

Menilai ulang berarti mengubah penilaian masa lalu. Angka 140 menit itu mungkin sudah dipakai memotong tunjangan, sudah dibahas dengan orangnya, atau sudah masuk laporan yang dicetak. Kalau sekadar ditimpa, pertanyaan "kok bulan lalu beda?" tidak akan bisa dijawab siapa pun.

Maka penilaian aslinya **disimpan, tidak dibuang**:

| Kolom | Isi |
|---|---|
| `late_status_awal` / `late_menit_awal` | potret pertama — diisi **sekali seumur hidup baris itu** |
| `late_dinilai_ulang_at` / `_by` / `_alasan` | siapa, kapan, kenapa |

Rekap menampilkan keduanya: `Tepat waktu` dengan baris kecil di bawahnya `dinilai ulang · dulu Terlambat 140 mnt`. Riwayatnya bertambah, bukan tergantikan — pola yang sama dengan pergerakan stok di 0084/0092/0101.

Menilai ulang **dua kali** tidak menggeser potret pertama. Kalau digeser, penilaian asli hilang setelah dua koreksi dan yang tersisa justru angka yang paling tidak berarti.

### Dua tombol yang sengaja dibedakan

| | Untuk | Menyentuh |
|---|---|---|
| ↻ Hitung ulang | baris yang **belum pernah** dinilai ("Tanpa jadwal") | tidak mengubah penilaian |
| ⟳ Nilai ulang | baris yang **sudah** dinilai | mengubah penilaian, **alasan wajib** |

Kalau keduanya jadi satu tombol, memperbaiki "Tanpa jadwal" (yang dilakukan hampir tiap minggu) dan mengubah keputusan keterlambatan (yang menyentuh tunjangan orang) jadi satu ketukan yang sama. Perilaku ↻ tidak berubah sedikit pun.

Versi massalnya membatasi rentang **62 hari** — tanpa batas, satu klik bisa menilai ulang setahun penuh dan pembatalannya harus dikerjakan satu per satu. Hasilnya tiga angka (`diproses`, `berubah`, `tetap`), bukan satu: "20 diproses" saja akan terbaca sebagai keberhasilan padahal bisa jadi tidak satu pun berubah.

### Orang yang penilaiannya berubah diberi tahu (0107)

Kartu **Shift** di Staff App bertitik biru saat presensi orang itu dinilai ulang — dan titiknya hilang begitu ia membuka kartunya. Tanpa ini, angka keterlambatannya bergeser dan ia baru tahu saat tunjangannya sudah dihitung.

`0107` disalin dari `0105` **secara terprogram**, bukan diketik ulang: satu baris yang berubah tanpa sengaja di fungsi sepanjang itu tidak akan menghasilkan error, hanya angka lencana yang meleset di modul yang tidak ada hubungannya. Yang berubah hanya `v_akt_shift`.

### Sabotase

Sembilan pada 0106 (potret pertama ditimpa, tidak memaksa, alasan tidak wajib, wewenang dimatikan, rentang tanpa batas, massal menyentuh outlet lain, alasan tidak dirapikan) — semuanya tertangkap setelah dua uji dipertajam. Yang pertama sempat lolos karena pesan penolakannya mirip dengan milik `hitung_ulang_status_shift` di dalamnya; sekarang dicocokkan dengan kalimat milik fungsi ini sendiri.

Empat pada 0107. **Satu lolos**: menghapus `late_dinilai_ulang_at is not null` — `max()` memang mengabaikan null, jadi klausanya redundan secara hasil. Dipertahankan karena ia yang membuat indeks parsial `idx_attendance_dinilai_ulang` bisa dipakai, dan komentarnya menyatakan itu terus-terang alih-alih berpura-pura ia penjaga.

## Cari menu di modul Menu

Kotak **Cari menu** di samping saringan Kategori, memakai `saringMenu()` yang sama dengan layar Penjualan.

### Satu bug yang ikut ketahuan

`rencanaSekarang()` membaca kotak isian dari **baris yang sedang tampak**:

```js
new Map([...tbody.querySelectorAll('.menu-qty')].map(...))
```

Perkiraan "bisa dibuat berapa porsi" memakainya untuk memotong bahan. Dengan saringan aktif, menu lain yang sudah diisi **ikut memakai bahan yang sama tapi tidak dihitung** — angkanya jadi terlalu optimis, terlihat wajar, dan tidak ada satu pun tanda. Bug ini sudah ada dengan saringan kategori; pencarian nama membuatnya hampir pasti terjadi.

Sekarang `rencanaSekarang()` menggabungkan ingatan (`state.plans`) dengan kotak yang terlihat — yang terlihat menang karena ia yang sedang diketik — dan `petaPerkiraan()` menerima **seluruh** menu, bukan hanya yang lolos saringan.

Baris info di atas tabel menyebut nama isian yang sedang tersembunyi, sama seperti di layar Penjualan.

---

# Layar Penjualan: tombol di atas, baris berjajar, dan stok yang bicara

Tiga keluhan yang datang bersamaan dari satu tangkapan layar HP, dan ketiganya ternyata masalah yang berbeda.

## 1. "Apakah bahannya ikut berkurang? Saya ingin tetap berkurang walaupun minus" (0108)

**Sudah, dan sudah boleh minus.** `record_sales` menulis `stock_movements` bertipe `usage` dengan `qty_delta` negatif sebesar takaran resep, dan tidak ada satu pun penjaga yang menahannya di nol. Itu disengaja: minus adalah kalimat yang jujur — *"terpakai lebih banyak daripada yang pernah tercatat masuk"* — biasanya karena nota penerimaan belum diinput. Menahannya di nol membuat neraca terlihat rapi sambil menyembunyikan selisihnya, dan selisih yang disembunyikan tidak akan pernah ditagih siapa pun.

Jadi tidak ada yang perlu diperbaiki di sana. Yang rusak adalah hal lain yang baru terlihat saat memeriksanya:

```sql
if v_recipe.id is not null and v_recipe.yield_qty > 0 then
  ... potong stok ...
end if;                      -- tidak ada else, tidak ada catatan
```

**Menu tanpa resep melewati blok itu tanpa jejak.** Penjualannya tercatat, omzetnya bertambah, stok bahannya tidak bergerak satu gram pun — dan di layar hasilnya identik dengan penjualan yang berhasil sepenuhnya. Toast-nya tetap berbunyi *"Stok & omzet diperbarui"*, kalimat yang setengahnya tidak benar.

Ada **dua sebab yang bentuknya sama persis dari luar**, dan `0108` membedakannya:

| | sebab | yang terlihat di Admin |
|---|---|---|
| `tanpa_resep` | menu memang belum punya resep | status "Belum" — jelas |
| `resep_kosong` | resepnya ada tapi `recipe_items` kosong | status **"sudah ada resep"** — menipis |

Yang kedua jauh lebih berbahaya. Tanpa dibedakan, orang akan membuka daftar resep, melihat namanya ada, lalu menyimpulkan sistemnya yang salah.

**Dilaporkan, bukan ditolak.** Menolak transaksi menu tanpa resep akan menghentikan penjualan air mineral botolan di kasir yang sedang antre. Sebagian menu memang wajar tidak punya resep; yang tahu mana yang wajar cuma orangnya.

### Kenapa badan fungsinya disalin, bukan diketik ulang

`0108` menyalin `record_sales` dari `0101` **secara terprogram** lalu menambah tiga hal: dua array penampung, cabang `else`, dan dua kunci baru. Alasannya sama dengan `0107`: validasi harga (`0099`) dan idempotency (`0098`) ada di dalam fungsi yang sama, dan satu baris yang bergeser tanpa sengaja di sana tidak menghasilkan error — hanya penjualan Rp0 yang tercatat rapi. §7 pada tesnya menjaga tepat itu.

Tipe kembaliannya tetap `jsonb`, jadi tidak ada `42P13` seperti yang menggagalkan `receive_dispatch` di `0103`. Kunci lama (`diproses`, `item`, `omzet`) tidak disentuh — penting karena **PWA yang ter-cache di HP staff tidak berganti versi pada detik yang sama dengan database.** Di sisi layar, `laporkanStokTakBergerak()` membaca kunci barunya lewat `Array.isArray`, jadi layar versi baru yang berjalan melawan database yang belum dimigrasi hanya diam — perilaku lama, yang lebih baik daripada pesan salah.

### Sabotase

Enam, semuanya tertangkap pada percobaan pertama. Yang paling berharga: mengganti `qty_delta` jadi `greatest(-(...), 0)` — persis penjaga "jangan sampai minus" yang mungkin ditambahkan orang dengan niat baik. Tertangkap oleh §2, yang memeriksa **baris pergerakan terakhirnya**, bukan cuma saldo akhirnya; penjaga yang memotong per baris tetap meninggalkan saldo negatif dari baris-baris sebelumnya, jadi memeriksa saldo saja belum cukup.

Dan `to_jsonb(nullif(v_tanpa_resep, '{}'))` — array kosong yang jadi `null`. Layar yang menulis `hasil.tanpa_resep.length` akan meledak pada kasus yang **paling sering terjadi**: semuanya normal.

## 2. Tombol Simpan pindah ke atas

Daftar menunya bisa dua ratus baris. Tombol yang hanya ada di bawahnya berarti staff yang mengisi lima menu di bagian atas harus menggulir melewati seluruh daftar untuk menyimpannya — dan yang paling sering terjadi, ia lupa lalu pindah layar.

Sekarang layarnya punya tiga bagian dengan umur pakai yang berbeda:

| | isi | kelas |
|---|---|---|
| atas, lengket | saringan + **Simpan Penjualan** + baris info | `.panel-lengket-atas` |
| tengah, menggulir | daftar menu, ~10 baris tampak | `.gulir-baris` |
| bawah, lengket | rekap hari ini | `.panel-lengket-bawah` |

`thead` ikut menempel di dalam penggulirnya — tanpa itu, menggulir ke baris ke-30 berarti kehilangan keterangan kolom.

Rekapnya **dibatasi tingginya lalu menggulir sendiri** (40vh, 32vh di HP), dan catatan penjelasnya dipindah ke `<details>`. Footer lengket yang menutupi daftar isian lebih mengganggu daripada footer yang harus digulir.

## 3. Baris yang berjajar, bukan menumpuk

Mode kartu (`kartu-sempit`) menumpuk tiap sel ke bawah. Untuk tabel isian itu justru memburukkan: nama menu, harganya, lalu kotak isiannya jadi tiga baris terpisah. Satu layar HP cuma memuat 3–4 menu, dan mengisi dua puluh menu berarti menggulir terus-menerus sambil kehilangan konteks.

Padahal isinya pendek dan **muat** berjajar. Kelas baru **`baris-sejajar`**: `tr` jadi flex row, label `td::before` dimatikan, kolom pertama melebar (`flex: 1 1 auto; min-width: 0`), sisanya menempel di kanan, huruf 0.8rem, kotak isian 68px.

`min-width: 0` itu wajib dan tidak jelas kalau tidak ditulis: tanpa itu flex item **menolak menyusut di bawah lebar kontennya**, dan nama menu yang panjang mendorong kotak isian keluar layar — gejala yang sedang diperbaiki, tapi mendatar. Auditnya memeriksa baris itu secara khusus.

**Opt-in, bukan bawaan.** `baris-sejajar` hanya benar untuk tabel yang **semua** selnya pendek. Rekap Penjualan sempat ikut diubah, lalu lebarnya dihitung ulang: nama menu + `Rp 120.000` + tombol Edit + tombol Hapus tidak muat di 360px, dan yang tergencet justru tombolnya. Ia dikembalikan ke mode kartu.

Ikut diperbaiki: **Menu** (jumlah tersedia), **Dispatch** (tiga tabel — siapkan order, isi draft, terima kiriman), **Produksi** (kebutuhan bahan), **Inventory** (stok), **panel resep** di Menu staff dan Menu admin.

Opname **sengaja tidak diubah** — ia sudah punya tata letak kartu sendiri yang ditulis khusus, dengan alasannya tertulis di sana: mengisi stok fisik di rak yang gelap butuh kotak selebar mungkin, bukan sesempit mungkin.

### Empat cara perbaikan ini bisa rusak diam-diam

`tools/audit-baris-sejajar.cjs`. Tidak satu pun dari keempatnya menghasilkan error; tampilannya sekadar kembali menumpuk, dan biasanya baru ketahuan berbulan-bulan kemudian saat ada yang mengeluh lagi.

1. **`tabel-responsif.js` lupa diajari melewatinya.** `MutationObserver`-nya menempelkan `kartu-sempit` ke setiap tabel. Dua kelas mengatur `display` sel yang sama, dan yang menang ditentukan **urutan tulisannya di stylesheet** — bukan sesuatu yang bisa dibaca dari file JS-nya.
2. **Satu tabel menulis kedua kelas sekaligus.** Sama akibatnya, sebabnya manusia.
3. **`style="max-width:110px"` inline yang tertinggal.** Gaya inline menang atas stylesheet, jadi aturan mengecilkan kotak di 560px ada, terlihat benar saat dibaca, dan **tidak berpengaruh apa-apa**. Semua diganti kelas `isian-sempit`.
4. **Aturannya keluar dari media query-nya** dan ikut merusak desktop yang sudah benar.

### Dua sabotase yang lolos — dan kelemahan yang sama untuk ketiga kalinya

`.panel-lengket-atas` → `.panel-lengket-atas-x` dan `tbody > tr` → `tbody > tr-x` keduanya **lolos**. Sebabnya: `css.includes('.panel-lengket-atas')` tetap `true`, karena `.panel-lengket-atas-x` **mengandung** nama aslinya sebagai penggalan teks.

Ini persis kelemahan yang sudah dua kali ditemukan sebelumnya — `indexOf('export function X')` yang ikut cocok dengan `Xsomething` di `audit-target.cjs`, lalu hal yang sama di `audit-konteks-angka.cjs`. Ketiga kalinya ia muncul dalam bentuk CSS.

`punyaSelektor()` sekarang menuntut nama selektor **diikuti pembatas yang sah** (`{`, `,`, atau akhir baris). Ketujuh sabotase tertangkap sesudahnya.

### Tes DOM

`tools/test-tabel-responsif.mjs` menambah lima pemeriksaan lewat linkedom. Yang penting bukan "kartu-sempit tidak ditempelkan" melainkan bedanya dengan `tabel-tetap`: `tabel-tetap` menolak **semuanya**, `baris-sejajar` cuma menolak mode kartunya. Ia **tetap** butuh `data-label` untuk pembaca layar. Sabotase yang menyamakan keduanya membuat pembaca layar kehilangan judul kolom tanpa satu pun tanda di layar — dan tertangkap.


## Semua tabel & halaman menyesuaikan layar

### Angka yang membuat masalahnya jelas

Mode kartu (`kartu-sempit`) sudah ada sejak lama dan sudah rapi: di bawah 560px tiap baris jadi kartu, label di kiri, nilai di kanan. Tapi ia **opt-in** — tiap tabel harus menuliskan kelasnya sendiri, tiap sel menuliskan `data-label`-nya sendiri.

Hasilnya bisa dihitung: dari **86 tabel**, **57 tidak pernah memakainya**. Di ponsel, kelima puluh tujuh itu jadi tabel `white-space: nowrap` yang harus digeser ke samping untuk dibaca.

Dan ini bukan kelalaian yang bisa diselesaikan dengan "lain kali jangan lupa". Tabel yang lupa memakainya **tampil benar di layar lebar** — yaitu layar tempat orang menulis kodenya. Tidak ada satu pun tanda pada saat pembuatannya.

### Dibalik jadi opt-out

`js/core/tabel-responsif.js` dipasang sekali per halaman dan mengurus setiap tabel yang muncul, kapan pun ia muncul:

1. Menambahkan `kartu-sempit` — kecuali tabelnya menolak dengan `tabel-tetap`.
2. Mengisi `data-label` tiap sel **dari judul kolomnya**.
3. Membungkusnya dengan `.table-scroll` kalau belum.

Nomor 2 yang paling berarti. Sebelumnya label diketik tangan di ratusan sel, dan sel yang terlewat muncul sebagai angka telanjang di tengah kartu yang sel lainnya berlabel rapi — **lebih** membingungkan daripada tabel tanpa label sama sekali. Diambil dari `<th>`-nya, labelnya tidak bisa salah dan tidak bisa ketinggalan saat judul kolomnya diubah.

Dipakai `MutationObserver`, bukan panggilan sesudah tiap render. Tabel di sini digambar dari puluhan tempat — modul, tab di dalam modul, panel yang dibuka, dialog. Kalau tiap tempat harus memanggil sesuatu, kita kembali ke masalah semula: satu yang lupa, tanpa tanda apa pun.

**Nol berkas layar disunting untuk ini.** Tiga puluh selector CSS mode kartu juga tidak disentuh — yang dibalik logikanya, bukan aturannya, justru supaya tidak ada risiko salah ketik di aturan yang sudah terbukti bekerja.

### Yang paling mudah salah: label bergeser satu kolom

`data-label` yang meleset satu kolom menghasilkan kartu yang terlihat rapi sempurna dan isinya salah — *"Stok: kg"*, *"Satuan: 12"*. Tidak ada yang rusak, tidak ada error, angkanya masuk akal. Itu tidak akan pernah dilaporkan sebagai bug; ia cuma membuat orang berhenti mempercayai layarnya.

Tiga sumber pergeseran dijaga dan diuji: `colspan` di header (judulnya diisi berulang), `colspan` di badan (indeksnya tetap maju walau selnya tidak dilabeli), dan **tabel di dalam tabel**. Yang ketiga paling halus: tanpa `:scope >`, tabel induk mengambil `<th>` milik anaknya dan seluruh labelnya bergeser — panel resep di dalam baris menu adalah kasus nyatanya di aplikasi ini.

### Tipografi cair

Semua ukuran dulu dipatok `rem` tetap lalu dikecilkan sepotong-sepotong di dalam `@media`. Dua kelemahannya hanya terlihat di perangkat sungguhan: yang tidak kebagian aturan `@media` tetap besar (judul 1.25rem di layar 360px memakan sepertiga lebar lalu membungkus dan menabrak elemen sebelahnya — persis "tulisan menumpuk" yang dikeluhkan), dan perubahannya meloncat sehingga 559px dan 561px terasa seperti dua aplikasi berbeda.

Diganti `clamp()`. Hasil hitungnya:

| variabel | 360px | 768px | 1280px |
|---|---|---|---|
| `--teks-xs` | 11,3 | 12,1 | 12,5 |
| `--teks-sm` | 12,9 | 13,7 | 14,1 |
| `--teks-md` (body) | 14,3 | 15,4 | 16,0 |
| `h3` | 16,0 | 17,5 | 18,4 |
| `--teks-lg` | 16,5 | 18,6 | 19,2 |
| `--teks-xl` (h1) | 18,2 | 21,1 | 24,0 |

Batas bawahnya sengaja tidak di bawah ~11px. Teks yang mengecil terus memang "muat", tapi muat bukan tujuannya — staff membaca ini sambil berdiri di dapur.

Ikut diperbaiki: `overflow-wrap: break-word` di `body` (nama produk impor dan alamat surel yang panjang tanpa spasi bisa melebarkan seluruh halaman, dan yang terlihat bukan "kata kepanjangan" melainkan "semua kolom bergeser"); header modul & topbar boleh membungkus; dan **isian di dalam tabel dipaksa 16px di layar sentuh** — Safari memperbesar halaman saat isian ber-font di bawah 16px difokus lalu tidak mengembalikannya, dan yang terlihat bukan "zoom" melainkan tata letak yang tiba-tiba rusak. `.field input` sudah dijaga sejak lama, tapi isian di opname, jumlah menu, dan koreksi presensi tidak memakai `.field`.

### Yang diakui: tidak ada tangkapan layar

Klaim soal tata letak idealnya dibuktikan dengan melihatnya. Sandbox tempat saya bekerja tidak bisa memasang browser (puppeteer terpasang, Chrome-nya gagal diunduh, `apt` tanpa akses root), jadi **saya tidak pernah melihat hasilnya dirender**.

Yang benar-benar diverifikasi: stylesheet-nya diurai `css-tree` tanpa satu pun galat sintaks (405 kurung buka, 405 tutup), nilai `clamp()`-nya dihitung untuk tiga lebar, dan logika pelabelan diuji 18 kasus dengan DOM sungguhan lewat `linkedom`. Yang **belum** diverifikasi: bagaimana rupanya. Tolong buka satu-dua halaman di HP dan kabari kalau ada yang masih menumpuk.

### Audit lama diganti, dan satu sabotase menemukan bug di audit barunya

`audit-tabel-kartu.cjs` dulu memastikan tiap sel di tabel ber-`kartu-sempit` punya `data-label`. Penjagaan itu bekerja untuk tabel yang ikut — tapi ia sama sekali tidak bisa melihat bahwa **dua pertiga tabelnya tidak pernah ikut**. Audit yang hanya memeriksa yang sudah mendaftar akan selamanya hijau, dan hijaunya justru meyakinkan.

Sekarang ia memeriksa dua hal: setiap halaman ber-tabel benar-benar memanggil `pasangTabelResponsif()`, dan setiap `tabel-tetap` disertai alasan tertulis.

Versi pertamanya juga menuntut label tulisan tangan lengkap satu berkas — dan langsung menemukan 19 pelanggaran di `cleaning.admin.page.js`. Setelah diperiksa, **tidak satu pun dari sembilan belas itu masalah**: pengurus otomatis mengisi yang kosong dari judul kolomnya, jadi campuran label tangan dan otomatis tetap benar seluruhnya. Aturannya dibuang, bukan dilonggarkan — audit yang menyala untuk hal yang bukan masalah akan diabaikan, dan sesudah itu ia tidak berguna justru saat menemukan yang sungguhan.

Lalu sabotase menemukan bug di audit barunya sendiri: menghapus `pasangTabelResponsif()` dari `main-staff.js` **tidak membuatnya merah**. Sebabnya regexnya cocok dengan `export function pasangTabelResponsif()` di berkas yang mendefinisikannya, jadi setiap halaman yang sekadar mengimpor modulnya dinyatakan lulus. Berkas pendefinisinya sekarang dikeluarkan dari pencarian, dan ketiga halaman disabotase satu per satu — ketiganya merah.

Satu sabotase lain **lolos dan tidak diperbaiki**: membuang penanda `data-siap` tidak membuat tes merah. Setelah ditelusuri, memang tidak ada yang perlu ditahan — `bungkusGulir()` sudah menolak membungkus ulang tabel yang induknya `.table-scroll`, jadi tidak ada gelung tak berujung. Penanda itu penghematan, bukan penjagaan, dan sekarang komentarnya berbunyi begitu.

### Modul Shift dikembalikan jadi tabel

Mode kartu opt-out ternyata salah untuk **jadwal shift**, dan dilaporkan dari lapangan. Jadwal shift adalah **matriks**: baris orang, kolom hari. Yang dibaca bukan satu baris melainkan hubungan antar sel — siapa libur di hari yang sama, siapa masuk pagi berturut-turut, apakah ada hari yang kosong sama sekali. Semuanya dibaca dengan **membandingkan kolom**.

Mode kartu memecah tiap orang jadi kartu berisi tujuh baris *"Senin: Pagi, Selasa: Libur, …"*. Isinya lengkap, tapi perbandingannya hilang: untuk tahu siapa saja yang libur Rabu, orang harus membuka dan mengingat setiap kartu. Tabel yang digeser menyamping dengan **kolom nama yang beku** justru lebih mudah dibaca di HP daripada dua puluh kartu yang harus diingat bersamaan.

Dikembalikan lewat `tabel-tetap` — kelas opt-out yang memang dibuat untuk ini. `table-freeze-1` dan `.table-scroll` tidak pernah berubah, jadi kolom bekunya langsung bekerja lagi. Tabel pengaturan shift di Admin Portal ikut dikembalikan supaya seluruh modulnya berperilaku sama; berpindah antara kartu di satu tabel lalu tabel di sebelahnya, dalam satu halaman yang sama, lebih membingungkan daripada dua-duanya konsisten.

### Dua kesalahan saya di audit yang menjaganya

Auditnya menyala terhadap kode yang **sudah benar**, dua kali berturut-turut — dan kedua kali yang keliru definisinya, bukan kodenya.

**Pertama:** ia hanya mengenali komentar JS (`//`, `/* */`) sebagai "alasan tertulis". Markup di repo ini disusun di dalam template literal, jadi tidak ada tempat untuk komentar JS di antara baris-barisnya; `<!-- … -->` justru satu-satunya cara menaruh alasan **bersebelahan** dengan tag yang dijelaskannya.

**Kedua, dan lebih buruk:** jendela pencariannya 400 karakter, diukur dari **awal** komentar. Alasan yang ditulis panjang otomatis jatuh di luar jendela — jadi **semakin lengkap penjelasannya, semakin pasti auditnya menyalahkannya.** Itu kebalikan persis dari yang mau didorong. Sekarang yang dicari **penutup** komentarnya (`-->`, `*/`, atau baris diawali `//`) dalam 300 karakter tepat sebelum kelasnya, jadi panjang komentarnya tidak berpengaruh sama sekali. `//` hanya dihitung kalau mengawali baris — `https://` di dalam URL tidak boleh lolos sebagai alasan, dan sabotasenya memastikan itu.

### Dan satu kesalahan yang petunjuk auditnya sendiri sudah menyebutkan

Komentar yang saya tulis memuat nama kelas di dalam backtick — ```table-freeze-1``` — dan backtick itu **menutup template literal**-nya. Dua berkas gagal di-parse.

`audit-syntax` menangkapnya, dan petunjuk yang ia cetak berbunyi persis: *"cari backtick atau `${ }` liar di dalam template literal, termasuk di komentar HTML."* Kalimat itu ditulis di sana justru karena hal ini pernah terjadi sebelumnya. Nama kelas di komentar HTML sekarang memakai tanda kutip biasa.

### Kenapa "HPP rata-rata" kosong padahal HPP menu sudah diisi

Pertanyaan ini datang dari lapangan, dan jawabannya adalah keputusan yang disengaja — tapi keputusan yang disengaja pun harus dikatakan **di tempat akibatnya terlihat**, bukan hanya di komentar kode.

Rata-rata di halaman BEP **ditimbang menurut yang terjual**. Penyebutnya penjualan, bukan jumlah menu. Mengisi HPP seratus menu tidak menghasilkan satu pun angka selama belum ada satu porsi pun yang tercatat terjual.

Itu memang inti pembedanya dari Project Hub (rata-rata datar antar menu menyesatkan — lihat di atas), tapi akibatnya adalah kartu kosong tanpa penjelasan. Sekarang tiap kartu yang kosong membawa sebabnya: *"Belum ada — dihitung dari penjualan yang tercatat, bukan dari jumlah menu ber-HPP"*, atau kalau ada menu yang terjual tapi tidak bisa dihitung, tabel "tidak ikut dihitung" ikut muncul di tab BEP (sebelumnya hanya di Ringkasan).

### Biaya tetap & variabel yang didaftarkan per outlet

Tabel baru `outlet_costs` (`0095`). Bukan pengganti buku kas — **dua pertanyaan yang berbeda**:

- Buku kas menjawab *"bulan lalu keluar berapa"*. Isinya hanya yang **sudah dibayar**.
- Daftar ini menjawab *"berapa yang harus ditutup tiap bulan"*.

Bedanya bukan akademis. Sewa yang jatuh tempo tanggal 28 belum ada di kas pada tanggal 5, jadi BEP yang dihitung dari kas akan terlihat sangat rendah di awal bulan lalu melonjak di akhir — **tanpa ada yang berubah di dunia nyata**. BEP memakai daftar ini kalau sudah diisi, dan jatuh kembali ke buku kas kalau belum. Sumber yang sedang dipakai disebutkan di layar, bukan disembunyikan.

**Biaya variabel tidak boleh bersatuan bulanan.** Ini yang paling mudah salah dan salahnya tidak akan terlihat: dalam rumus BEP, biaya variabel mengurangi **margin per porsi**, bukan menambah biaya tetap. "Listrik 3 juta/bulan" yang didaftarkan sebagai variabel akan menggeser titik impas ke arah yang menyenangkan tanpa satu pun tanda. Constraint `outlet_costs_satuan_cocok` menolaknya di database, dan dropdown satuannya mengikuti jenisnya supaya penolakannya tidak datang terlambat.

Satu penjaga lagi: trigger menolak baris yang menyebut BU A tapi outlet milik BU B. Tanpa itu, biayanya terhitung di BEP yang salah sementara policy-nya tetap lolos — policy hanya melihat kolom BU.

Ini juga **satu-satunya pelonggaran** `audit-owner-baca-saja.cjs`: `biaya.service.js` boleh menulis, tapi hanya ke `outlet_costs`. Alasannya tertulis di auditnya — sewa dan gaji adalah satu-satunya masukan BEP yang tidak bisa datang dari kejadian operasional, jadi harus bisa diketik di tempat ia dibaca. Angka yang diubah di halaman lain hampir selalu berakhir tidak diperbarui.

### Target: tiga arah, bukan satu

Project Hub hanya menyediakan satu arah — ketik target laba, lihat porsinya. Di sini ketiganya bisa jadi masukan, karena pertanyaannya di lapangan datang dari arah mana saja:

| Ditanya | Jenis |
|---|---|
| "kalau mau untung 20 juta, harus jual berapa?" | `laba` |
| "kalau omzetnya 100 juta, untungnya berapa?" | `omzet` |
| "kalau jual 3.000 porsi, cukup tidak?" | `porsi` |

Ketiganya wajib **saling konsisten**, dan tesnya memeriksa itu langsung: `laba→porsi` harus sama persis dengan `omzet→porsi` dan `porsi→porsi`. Kalau salah satu arah dihitung dengan rumus yang sedikit berbeda, tiga kartu di layar akan menampilkan tiga angka yang mirip tapi tidak sama — dan tidak ada yang tahu mana yang benar. Sabotase yang membuat arah `omzet` memakai rumus `laba` langsung merah.

Nilai targetnya **dikosongkan saat jenisnya berganti**. Angka 20.000.000 yang tadi berarti "laba" akan terbaca sebagai "porsi" begitu jenisnya berubah — hasilnya tetap berupa angka yang wajar, dan tidak ada yang menyadari pertanyaannya sudah berubah.

`test-bep.mjs` naik jadi 101 pemeriksaan. Empat sabotase merah: biaya variabel masuk ke biaya tetap, persen dihitung dari margin alih-alih dari harga, target `omzet` memakai rumus laba, dan baris bersatuan salah ditebak jadi tetap. Migration-nya dijalankan di Postgres sungguhan (PGlite) — tujuh constraint diuji satu per satu, kelima yang harus ditolak memang ditolak.

### Putaran kedua: yang ketahuan dari satu tangkapan layar

Perubahan di atas membuat semua tabel jadi kartu di layar sempit — dan justru itu yang memunculkan tiga masalah yang selama ini tersembunyi di balik gulir-menyamping. Ketiganya dilaporkan dari satu tangkapan layar editor resep di HP.

**1. `min-width: 520px` di atribut `style` mengalahkan mode kartu.** Gaya inline menang atas stylesheet, jadi tabel resep tetap dipaksa 520px di layar 360px: label kartunya terlihat di kiri, nilainya terdorong keluar layar. Yang terlihat pengguna bukan "tabel kelebaran" melainkan **"datanya hilang"**. Lebarnya dibuang dari markup, dan aturan mode kartu diberi `!important` — satu-satunya di berkas ini, karena di bawah 560px lebar tetap selalu salah.

**2. Baris bahan editor resep terjepit jadi ~76px.** Aritmetikanya: layar 360px, dialog memakai padding 24px×2, tersisa ~296px; kolom tetapnya 96 (jumlah) + 56 (satuan) + 44 (tombol) + 3 celah×8 = **220px**. Sisanya untuk pemilih bahan — yang isinya nama sepanjang 20 karakter.

Yang menyakitkan: `.picker-row` sudah punya aturan menumpuk sejak lama, dan `.line-row` yang bentuknya nyaris identik **tidak pernah kebagian**. Yang satu diperbaiki karena ada yang mengeluh; yang satu lagi menunggu keluhan berikutnya. Itu yang membuat `tools/audit-lebar-baris.cjs` layak ada: ia menjumlahkan lebar tetap tiap baris flex terhadap anggaran 160px dan menuntut aturan menumpuk kalau lewat. Sabotase yang membuang aturan `.line-row` menghasilkan pesan yang persis menyebutkan angkanya — 220px terpakai, ~60px tersisa.

**3. `overflow-wrap: break-word` di `body` memperburuknya.** Di kotak yang kebetulan sempit, teks pecah jadi satu-dua huruf per baris — daftar pilihan bahan jadi tak terbaca justru saat orang sedang memilih. Sekarang hanya dipasang di elemen yang memang menampung teks panjang (`p`, `li`, `td`, `th`, catatan), bukan di seluruh halaman. Dan daftar `.search-select` diberi `min-width: 260px` sendiri, jadi lebarnya tidak lagi ikut kotak masukannya.

Batas audit barunya ditulis di dalamnya: **baris flex yang dibangun lewat `style="display:flex"` di JS tidak diperiksa.** Ada 24 di aplikasi ini dan hampir semuanya tidak berbahaya — kolom, pasangan tombol, dua item ber-`space-between`. Menuntut `flex-wrap` pada semuanya akan menyalakan audit untuk hal yang bukan masalah, dan audit yang sering salah tuduh akan berhenti dipercaya.

### Masuk ke halaman Owner

Halaman owner sempat dibangun **tanpa pintu masuk sama sekali** — tidak ada tautan dari mana pun. Sekarang tombol **📊 Owner** ada di pemilih aplikasi Admin Portal dan Staff App, hanya untuk super admin (tombol yang tampak lalu menolak saat ditekan membuat orang mengira akunnya bermasalah), dan halaman owner punya pemilih tiga arah untuk kembali.

Pemilih BU-nya juga salah dua kali. Pertama, `listBuOwner()` menyaring `.eq('is_active', true)` sementara Admin Portal tidak menyaring apa pun — BU nonaktif hilang tanpa penjelasan, padahal BU yang baru ditutup justru yang paling perlu dilihat owner. Kedua, ia memakai kelas `topbar-bu-select` yang dibuat untuk topbar **berwarna** milik Staff App: teksnya putih, dan di topbar owner yang terang hasilnya nyaris tak terbaca. Elemennya ada, bisa diklik, tapi terlihat seperti judul halaman — dan orang tidak mencoba menekan judul. Sekarang punya gaya sendiri dengan label "BU" yang terlihat.

## Tabel stok diurut dari yang paling sedikit

Daftar bahan di sini ratusan baris. Diurutkan menurut nama, bahan yang stoknya minus bisa berada di baris ke-180 — dan peringatan *"⚠ 7 bahan stoknya minus"* di atas tabel yang menyuruh orang mencari sendiri di 300 baris adalah peringatan yang akan diabaikan.

Sekarang menaik: minus di atas, lalu kosong, lalu yang terisi. Berlaku di **Staff App dan Admin Portal**, dari satu berkas yang sama (`js/modules/inventory/urutan-stok.js`) — kalau masing-masing menulis `sort()` sendiri, keduanya akan menyimpang dan tidak ada yang menyadarinya karena dua layar itu jarang dilihat berdampingan.

Dua hal yang diputuskan sadar:

**Stok yang tidak diketahui (`null`) ditaruh paling bawah, bukan dianggap nol.** `Number(null)` adalah `0` dan lolos `isFinite` — jadi bahan yang saldonya belum pernah tercatat akan menyamar jadi "habis", duduk di antara yang benar-benar habis, dan menenggelamkan yang sungguhan minus. Itu kebalikan persis dari tujuan pengurutan ini.

**Nama jadi pemecah seri.** Stok `0` akan sangat banyak. Tanpa pemecah seri, urutan di antara mereka mewarisi urutan sebelumnya — dan urutan sebelumnya berubah tiap kali saringan diubah, sehingga daftarnya seolah mengacak diri sendiri saat orang mengetik di kotak cari, padahal isinya sama.

`tools/test-urutan-stok.mjs` (13 kasus). Tiga sabotase merah: `null` dianggap nol, pemecah seri dibuang, dan `sort()` di tempat yang mengubah array milik layar lain.

## Roadmap fase

- [x] **Fase 0** — Fondasi: struktur Organization/BU/Outlet, toggle modul per BU, auth, RLS dasar, shell Staff App & Admin Portal
- [x] **Fase 1** — Master User/Staff (admin CRUD)
- [x] **Fase 2** — Presensi (lintas semua BU)
- [x] **Fase 3** — Pengajuan Cuti (lintas semua BU)
- [x] **Fase 3b** — Daily Activities (dulu "Ceklis Kebersihan", lintas semua BU)
- [x] **Fase 4** — Master Produk & Master Formula/Resep (Cafe)
- [x] **Fase 5** — Inventory (Cafe)
- [x] **Fase 6** — Production di level Outlet (Cafe)
- [x] **Fase 7** — Production di Central Kitchen + Transfer/Dispatch ke outlet (Cafe)
- [x] **Fase 8** — Sales (Cafe)
- [x] **Fase 9** — Cash Ledger (Cafe)
- [x] **Fase 10** — Armada/Fleet: data kendaraan, rental, dokumen STNK/KIR + reminder, master Merk/Tipe/Area Rental, filter & import xlsx
- [ ] **Fase 11** — Report/Laporan lintas modul
- [x] **Modul Inventaris Aset** — nama, jumlah, ukuran, foto, kondisi (Normal/Rusak/Lain-lain)
- [x] **Modul Reservasi** — input Staff App + halaman publik `reservasi.html`, kuota per slot, approval Admin Portal, notifikasi Telegram & Web Push
- [x] **Mode Reservasi Hotel** — booking kamar (rentang tanggal + tipe kamar), kuota per tipe dijaga trigger database, check-in/check-out, tanpa persetujuan & tanpa jalur website
- [x] **Video Tutorial per modul** — tombol ❓ di header modul (Staff App + Admin Portal) **dan daftar per modul di Beranda Staff**, video YouTube Unlisted, global atau khusus BU, dikelola super admin
- [x] **Reservasi: batas pesan H- hari + jam batas** — "H-3 sebelum pukul 17.00" dihitung per tanggal kalender, hanya mengikat jalur website
- [x] **Reservasi: jam bebas, S&K per outlet, DP + bukti transfer, koreksi/reschedule oleh admin** — jam tidak harus .00 (kuota tetap dihitung per slot), S&K ikut di pesan WhatsApp, DP dicatat beserta fotonya **dari Staff App maupun Admin Portal** (**tidak masuk modul Kas**)
- [x] **Kantong kas (sub-kas) & outlet peruntukan** — form Kas Masuk/Keluar dibedakan, jumlah kantong per user diatur admin, pindah saldo antar kantong sendiri, Laporan Kas bisa disaring per outlet & kategori
- [x] **Terima dari supplier per nota** — satu kali input banyak barang + foto nota (boleh menyusul), nomor `TRM-YYMMDD-XXXX` dibuat sistem, edit mengoreksi stok lewat pergerakan penyeimbang; Admin Portal punya tab **Nota Terima** dengan rincian per nomor + unduh xlsx
- [x] **Bahan menipis (stok ÷ takaran resep = cukup berapa porsi)** — takaran rata-rata dari semua menu yang memakai bahan itu, ambang **porsi minimum per outlet** berlaku untuk semua menu sekaligus, bisa **ditimpa manual** per bahan (satu-satunya cara mengawasi gas/tisu/kemasan); tabel di Staff App (kartu di HP) + tab Admin Portal, unduh xlsx & kirim daftar belanja lewat WhatsApp tanpa API
- [x] **Harga jual per OUTLET** (`0096`–`0099`) — `outlet_menu_prices` ber-effective-dating, `record_sales()` tanpa fallback ke harga BU, transaksi ditolak (bukan beromzet Rp 0) bila harga belum disetel, dan penanda kiriman dari klien yang mencegah penjualan & pemakaian stok ganda
- [x] **Semua tabel & halaman responsif** — mode kartu jadi opt-out (86 tabel), `data-label` diisi otomatis dari judul kolom lewat `MutationObserver`, tipografi `clamp()`, isian 16px di layar sentuh, dan `audit-lebar-baris.cjs` yang menjumlahkan lebar tetap tiap baris flex terhadap anggaran layar 360px
---

# Transfer & retur: draft yang dibuat tapi tidak punya pintu

> *"cek di modul pengiriman fitur transfer/retur … keterangannya jadi draft tetapi draft nya tidak ada, apa benar"*

Benar. Dan penyebabnya satu anggapan yang sudah tidak berlaku, tertulis di **tiga tempat**.

## Apa yang sebenarnya terjadi

`tabsFor()` mengembalikan dua daftar tab yang berbeda menurut peran outlet:

```js
return isCK
  ? [ 'orders-in', 'drafts', 'send', 'docs' ]
  : [ 'order', 'transfer', 'docs' ];   // <- tidak ada 'drafts'
```

Sementara tombol **"Kirim & Buat Surat Jalan"** di tab Transfer/Retur — yang dipakai outlet biasa — menutup pekerjaannya dengan `state.tab = 'drafts'`. Lalu di `buildTabs()`:

```js
if (!tabs.some((t) => t.key === state.tab)) state.tab = tabs[0].key;
```

Tab `'drafts'` tidak ada di daftar outlet, jadi **dilempar balik ke tab pertama tanpa sepatah kata pun**. Staff melihat toast *"Draft dibuat, kirim dari tab Draft"*, mendarat di **Order ke CK**, dan drafnya tidak muncul di mana pun.

Tiga tempat yang menyembunyikannya sekaligus:

| | tempat | akibat |
|---|---|---|
| 1 | `tabsFor()` | tab Draft tidak ada di sisi outlet |
| 2 | `listMyDispatches()` | Riwayat mengecualikan `status = 'draft'` |
| 3 | `lencana_beranda()` | `v_draft` dihitung di dalam `if v_role = 'central_kitchen'` |

Nomor 2 **tetap dipertahankan** — draft bukan riwayat, dan kalau ikut muncul di sana outlet tujuan akan melihat "ada kiriman untuk saya" untuk barang yang belum berangkat.

**Datanya sendiri tidak pernah salah.** `buat_draft_kiriman` dan `boleh_kelola_draft` memakai `has_outlet_scope(from_outlet_id)` dan tidak pernah memeriksa peran outlet — outlet biasa memang berhak membuat draft. Yang hilang cuma jalan untuk melihatnya. Akibat praktisnya berat: barang sudah diserahkan secara fisik sementara sistem masih mencatatnya di outlet asal, **tanpa satu pun error**.

## Kenapa pengalihan tab itu harus bersuara

Baris `if (!tabs.some(...))` sendiri benar — peran outlet bisa berganti sementara `state.tab` masih memegang tab lama. Yang salah adalah **diamnya**: kode yang meminta tab tidak-ada tetap "berhasil", layarnya pindah ke tempat lain, dan tidak ada apa pun yang menghubungkan keduanya. Sekarang ia `console.warn` dengan kalimat yang menyebut kemungkinan penyebabnya, supaya jejaknya ada saat ditelusuri.

## Audit yang naif akan hijau untuk bug ini

Ini bagian yang paling layak diingat. Audit yang bertanya *"apakah `'drafts'` ada di file ini?"* akan **lulus** — karena `'drafts'` memang ada, **di cabang yang satunya**. Dari kejauhan semuanya tampak lengkap.

`tools/audit-tab-ada.cjs` karena itu membandingkan **cabang per cabang**: ia mengurai tiap array literal yang punya `key:` sekaligus `render:` (dengan menghitung kurung, bukan regex — daftar tab berisi objek bersarang), lalu menuntut setiap `state.tab = '...'` ada di **semua** daftar, bukan salah satunya. Sabotase yang mengembalikan bug aslinya menghasilkan pesan yang menyebut baris dan isi cabang yang kekurangan:

> `state.tab = 'drafts'` hanya ada di sebagian daftar tab. Hilang di daftar yang dimulai baris 122 (isinya: order/transfer).

## Kata-kata yang menganggap pengirim selalu CK

Ikut diperbaiki, karena kalimat yang salah arah di layar konfirmasi adalah cara tercepat membuat orang berhenti percaya pada angkanya:

- *"stok CK belum berkurang"* → menyebut nama outlet asal yang sebenarnya
- kolom **"Stok CK"** di isi draft → `Stok <nama outlet>`; pada retur, stok yang relevan justru stok outlet yang meretur
- toast terima *"Stok CK berkurang & stok outlet bertambah"* → `Stok <asal> berkurang & stok di sini bertambah`. Pada retur, kalimat lama **salah dua arah sekaligus**
- teks tab Draft yang kosong menunjuk tab **"Kirim ke Outlet"** yang tidak ada di sisi outlet — kalimat yang menyebut tempat tidak-ada membuat orang mencari-cari, lalu menyimpulkan aplikasinya rusak

Satu kesalahan saya sendiri di tengah jalan: penunjuk nama outlet asal pada toast terima mula-mula saya tulis `kiriman.find(...)`, padahal `kiriman` hidup di `renderOrderTab`, bukan di `renderIncoming`. `audit-syntax` tidak menangkapnya (sintaksnya sah), jadi saya membuktikan cakupannya dengan menghitung kurung badan fungsinya sebelum melanjutkan.

## Migration 0109

Disalin dari `0107` secara terprogram — fungsi yang sama menghitung tujuh modul sekaligus, dan satu baris yang bergeser tanpa sengaja tidak menghasilkan error, hanya angka lencana yang meleset di modul yang tidak ada hubungannya. Yang berubah cuma `v_draft`, dipindah **keluar** dari `if v_role = 'central_kitchen'` supaya penambahan peran outlet baru di kemudian hari tidak bisa mengulang kesalahan yang sama. **Order Masuk tetap khusus CK** dan itu memang benar — outlet biasa tidak pernah bisa memproses order.

Enam sabotase, semuanya tertangkap. Yang paling berguna dua: mengembalikan `v_draft` ke dalam `if` (bug aslinya), dan melonggarkan Order Masuk ikut-ikutan (perbaikan yang kelewat jauh — §3 menuntut outlet biasa tetap melihat nol).

Draft yang terlanjur tersangkut **tidak disentuh migration ini**. Tiap draft adalah keputusan operasional: barangnya sudah pindah, atau memang batal. Query untuk melihatnya lebih dulu ada di `DEPLOY.md §5b`.

- [x] **Tabel isian berjajar di HP** — kelas opt-in `baris-sejajar` untuk tabel yang semua selnya pendek (Penjualan, Menu, Dispatch ×3, Produksi, Inventory, dua panel resep), tombol Simpan pindah ke panel lengket atas, `thead` menempel di dalam penggulir ~10 baris, rekap lengket di bawah, dijaga `audit-baris-sejajar.cjs`
---

# Opname: kapan persisnya stok berubah

> *"apakah bila sesi belum ditutup stok tidak akan bertambah? … saat staff isi stock opname dan klik simpan hasil opname, stock masih 0 — fyi ini kita baru isi stok awal"*

**Ya, dan itu memang rancangannya.** Stok tidak bergerak satu gram pun sampai **Admin BU menutup sesinya**.

| tindakan | siapa | akibat pada stok |
|---|---|---|
| Buka sesi | Admin BU / Super Admin | tidak ada |
| Isi hitungan (berkali-kali) | staff | **tidak ada** |
| Simpan Hasil Opname | staff | **tidak ada** |
| **Tutup sesi** | Admin BU / Super Admin | `stock_movements` ditulis, saldo berubah |
| Batalkan sesi | Admin BU / Super Admin | tidak ada — hitungannya tetap jadi riwayat |

Alasannya: menutup itu **mengubah stok dan tidak bisa dibatalkan**, jadi ia dipisahkan dari mengisi. Staff boleh menghitung berkali-kali dan memperbaiki angkanya tanpa risiko; yang memutuskan angka itu berlaku adalah orang lain.

## Dibuktikan berjalan, bukan dibaca

"Memang begitu rancangannya" adalah kalimat yang sama persis dengan yang diucapkan orang tepat sebelum menemukan bug. `tools/test-opname-stok-awal.mjs` menjalankannya di Postgres sungguhan dan memeriksa **saldo di `stock_balances`** — view yang sama yang dibaca layar Inventory, bukan nilai kembalian fungsinya. Fungsi yang melaporkan "3 bahan disesuaikan" sambil tidak menulis apa pun akan lolos dari pemeriksaan nilai kembalian, dan itu justru bentuk kegagalan yang paling meyakinkan di layar.

Stok awal diuji **tersendiri** karena bentuknya khas: sistem 0, fisik sekian, jadi penyesuaiannya seluruh angkanya. Kalau di suatu tempat ada penjaga yang melewati baris "yang sistemnya nol" — dianggap produk yang belum pernah dipakai, misalnya — seluruh pengisian stok awal menghasilkan nol pergerakan **tanpa satu pun error**, dan outletnya beroperasi berbulan-bulan dengan stok yang selamanya minus. Tidak ada penjaga seperti itu; sekarang ada tesnya juga.

Ikut dibuktikan: bahan yang dihitung dan ternyata **cocok** tidak menghasilkan pergerakan (tapi tetap tersimpan — "dihitung dan cocok" beda dari "belum dihitung"), menutup dua kali ditolak, dan opname kedua menulis **selisih** (−2), bukan menimpa absolut.

## Satu risiko yang ditemukan saat menelusuri

Ini yang tidak ditanyakan tapi lebih penting daripada jawabannya.

`system_qty` dikirim dari layar, diambil dari peta stok yang dimuat `refresh()` — dan `refresh()` mengembalikan **`null`** kalau pemuatannya gagal. Barisnya dulu berbunyi:

```js
sys: stockMap?.get(pid) ?? 0
```

Saat petanya null, **setiap** potret sistem jadi 0. Untuk stok awal itu kebetulan tidak berbahaya — sistemnya memang 0. Tapi pada opname **kedua** dan seterusnya, selisihnya berubah dari `dihitung − 40` menjadi `dihitung − 0`: beras yang tercatat 40 lalu dihitung 38 tidak menghasilkan −2 melainkan **+38**, dan saldonya melonjak ke 78.

Yang membuatnya berbahaya: layar menulis "sistem 0" untuk semua bahan, dan itu terlihat **masuk akal** buat orang yang memang sedang mengisi stok awal.

Sekarang ada tiga lapis, dan ketiganya perlu:

1. panel opname **menolak dibuka** tanpa peta stok, dengan tombol muat ulang
2. tombol Simpan **memeriksa ulang** — panel bisa terbuka lama sambil orangnya menghitung isi rak, dan yang menentukan benar-salahnya angka adalah keadaan pada **detik disimpan**
3. tombol muat ulang di panel opname **tidak** memakai `?? stockMap`. Di tempat lain pola itu benar (data basi lebih berguna daripada layar kosong untuk sekadar menampilkan stok), tapi untuk opname justru terbalik: potret basi menghasilkan selisih yang salah dengan tenang

## Sabotase yang lolos: jendela tetap

Versi pertama `audit-opname-potret.cjs` memeriksa penangan tombol dengan memotong **700 karakter** di belakang jangkarnya. Sabotase yang mengembalikan `?? stockMap` **lolos**: polanya mulai di karakter ke-662 dan panjangnya ~40, jadi ujungnya terpotong jendela dan regex-nya tidak pernah cocok.

Jendela tetap selalu punya bentuk kegagalan itu — ia bergantung pada panjang **komentar** di atas kodenya, yang bisa berubah kapan saja tanpa ada yang sadar auditnya ikut berhenti bekerja. Diganti `badanPenangan()` yang menghitung kurung. Kelima sabotase tertangkap sesudahnya.

- [x] **Transfer antar outlet & retur ke CK bisa diselesaikan** — outlet non-CK dapat tab 📝 Draft Kiriman (sebelumnya drafnya dibuat lalu tidak punya pintu sama sekali), pengalihan tab tidak lagi senyap, kata-kata layar tidak lagi menganggap pengirim selalu CK, lencana menghitung draft semua outlet (`0109`), dijaga `audit-tab-ada.cjs` yang membandingkan cabang per cabang
---

# Opname bersama: hitungan yang tidak pernah terlihat

> *"staff yang mengisi tidak akan tahu, apakah bahan ini sudah dihitung atau belum, karena di staff app tetap 0 isinya"*

Ditemukan dari satu tangkapan layar plus satu query. Dan ia adalah bug paling merugikan di modul ini.

## Fungsinya sudah ada — hanya tidak pernah dipanggil

`js/modules/inventory/inventory.page.js` mengimpor `sesiTerbuka` dan `catatHitungan`. Tidak lebih. `itemOpname()` sudah ada di `opname.service.js`, RLS-nya (`sci_select`, pakai `has_bu_scope`) sudah mengizinkan staff membaca — **fungsi itu tidak pernah dipanggil dari layar staff.**

Jadi kotak isian **selalu** kosong. Adhe menghitung rak kering pagi ini; Widyantoro membuka layar yang sama sorenya dan melihat semuanya nol.

Dua akibatnya sama-sama senyap:

- bahan **dihitung dua kali**, yang kedua menimpa yang pertama (`counted_qty` yang terakhir menang)
- bahan **tidak dihitung sama sekali**, karena masing-masing mengira yang lain sudah

Tidak ada error di mana pun. **Layar kosong terlihat persis seperti "belum ada yang menghitung"** — itulah yang membuatnya bertahan.

## Nol adalah hitungan yang sah

Detail paling mudah salah di seluruh perbaikan ini. `sudahDihitung()` memeriksa **keberadaan barisnya**, bukan kebenaran angkanya:

```js
return tersimpan instanceof Map && tersimpan.has(produkId);
```

`if (tersimpan.get(id))` akan menganggap setiap bahan bernilai nol sebagai belum dihitung — persis bahan yang **paling** perlu ditandai selesai, karena orang berikutnya akan mendatangi rak kosong itu lagi. "Sudah didatangi, raknya memang kosong" adalah informasi yang berbeda dari "belum didatangi", dan `tutup_opname` memang tidak menulis pergerakan untuk selisih nol.

## Yang tampil di kotak

Urutan menangnya: **yang sedang diketik > yang tersimpan > kosong**. Yang sedang diketik menang karena ia paling baru dan belum sempat terkirim; menimpanya dengan angka server berarti membuang ketikan orang di depan matanya sendiri.

Ada konsekuensi yang tidak jelas sampai ditulis: kotak yang **sengaja dikosongkan** harus dicatat sebagai string kosong di `draft`, bukan dihapus dari `draft`. Menghapusnya membuat nilai jatuh kembali ke angka server, jadi kotak yang baru saja dikosongkan terisi lagi sendiri pada penggambaran berikutnya — dan orangnya akan mengira aplikasinya menolak hapusannya.

## Yang belum dihitung naik ke atas

Penyaring **Belum dihitung / Semua / Sudah dihitung**, bawaannya **Belum**. Yang membuka layar ini hampir selalu sedang melanjutkan pekerjaan yang tertinggal, bukan memulai dari nol.

Pengurutannya hanya melihat status hitung, jadi bahan dengan status sama **mempertahankan urutan aslinya**. Kalau modul murni ini ikut mengurutkan nama, tata letak rak yang sudah diatur pemanggil akan tertimpa diam-diam.

Angka kemajuan dihitung dari **seluruh** daftar, bukan dari yang tampak — "3 dari 5" yang berubah jadi "0 dari 2" begitu penyaring diganti akan membuat orang mengira pekerjaannya hilang. Dan sumbernya **server**, bukan `draft`: versi lama menghitung `draft.has(...)` — isian di HP ini saja — jadi angkanya selalu mulai dari 0 tiap panel dibuka. "0 dari 87" pada sesi yang sudah separuh selesai bukan sekadar tidak membantu; ia menyuruh orang mengulang pekerjaan yang sudah beres.

Tiap kartu yang sudah dihitung diberi centang, latar hijau, dan **siapa & kapan** — supaya *"kok angkanya beda dari yang saya lihat di rak"* bisa ditanyakan ke orangnya langsung, bukan jadi perdebatan tanpa ujung berminggu-minggu kemudian saat opname sudah ditutup.

## Satu bug yang saya buat sendiri di tengah jalan

Peta hitungan-dari-server saya beri nama `tersimpan`. Penangan tombol Simpan sudah punya `let tersimpan = 0` sebagai penghitung — **shadowing**. JavaScript tidak mengeluh sama sekali; kesalahannya baru terasa sebagai daftar yang tiba-tiba menganggap semua bahan belum dihitung. Penghitungnya diganti jadi `terkirim`, dan alasannya ditulis di sana.

Panelnya juga **tidak lagi menutup diri sesudah menyimpan**. Itu masuk akal ketika layar ini tidak bisa menampilkan apa pun yang tersimpan — tidak ada yang perlu dilihat. Sekarang sebaliknya: orangnya ingin melihat centangnya bertambah lalu lanjut ke bahan berikutnya.

## Dua sabotase yang lolos

**Yang pertama kesalahan audit saya.** Pemeriksaan kemajuan mencari `draft.has` — sabotasenya memakai `[...draft.keys()].length` dan lolos. Daftar hitam bentuk-yang-salah selalu bisa dilewati dengan menulisnya sedikit berbeda. Sekarang auditnya **menuntut bentuk yang benar** (`h.selesai`/`h.total`) dan menolak pembacaan `draft` apa pun di blok itu.

**Yang kedua ternyata bukan celah.** Membuang `.slice()` sebelum `.sort()` tidak menggagalkan satu tes pun — dan itu benar: `filter()` sudah mengembalikan array baru, jadi tidak ada array pemanggil yang bisa teracak. `.slice()`-nya redundan. Saya biarkan hidup sebagai pertahanan berlapis dan menulis di komentarnya bahwa ia **redundan secara hasil**, bukan berpura-pura ia penjaga.

## Hitungannya KUMULATIF — dan itu mengubah seluruh rancangan layarnya

Setelah putaran pertama, iko menjelaskan cara opname ini benar-benar dipakai:

> *"adhe div kitchen mengisi susu 3 liter, lalu shenda div bar ada susu 1 liter, karena sudah diisi adhe 3 liter, maka shenda ubah 3 liter isian adhe menjadi 4 liter"*

Satu bahan tersimpan di beberapa tempat, dan yang dicatat opname adalah **total outlet**, bukan jatah tiap divisi. Itu membatalkan keputusan yang saya buat di putaran sebelumnya.

Saya sempat memasang bawaan penyaring ke **"Belum dihitung"** dengan alasan "sisa pekerjaan jadi jelas". Alasannya benar, untuk cara kerja yang salah: dengan bawaan itu, baris susu **lenyap dari layar Shenda** begitu Adhe menyimpan. Shenda tidak punya apa pun untuk ditambah — dan tebakan yang paling wajar, mengisi `1` sebagai jatahnya sendiri, **menghapus hitungan Adhe**.

Sekarang bawaannya **Semua**. Tidak ada bahan yang pernah lenyap dari layar; yang belum dihitung tetap diangkat ke atas, jadi sisa pekerjaan tetap mudah ditemukan tanpa menyembunyikan apa pun.

### Angkanya disebut terang-terangan, bukan diam-diam jadi isi kotak

Kalau `3` hanya muncul sebagai isi kotak, ia terlihat seperti isian sendiri yang tinggal ditimpa. Jadi di atas kotaknya ada baris hijau yang berbunyi:

> **Sudah terisi 3 liter** · dihitung Adhe · 31 Agu 09:16
> Kalau kamu menemukan lagi di tempat lain, TAMBAHKAN ke angka ini.

Sengaja tidak dibuat redup seperti keterangan biasa — baris inilah yang mencegah orang menimpanya.

### `peringatanTurun()` — memperingatkan, tidak menghalangi

Pada hitungan yang menumpuk, angka baru yang **lebih kecil** dari yang tersimpan hampir selalu berarti seseorang mengisi jatah divisinya sendiri. Mengetik `1` di kotak berisi `3` memunculkan, di sebelah kotaknya:

> ⚠ lebih kecil dari 3 yang diisi Adhe — sudah ditambahkan?

**Tidak ada dialog dan tidak ada tombol yang dikunci** — sesuai pilihan iko sebelumnya (boleh langsung, tanpa konfirmasi). Turun juga bisa benar: yang pertama salah hitung, barangnya terpakai di antara dua hitungan, atau memang salah ketik. Opname yang macet menghasilkan stok yang lebih salah lagi daripada satu angka yang keliru.

Satu detail yang mudah terlewat: `Number('-')` dan `Number('1e')` menghasilkan `NaN`, dan **setiap** perbandingan dengan `NaN` bernilai `false` — termasuk `baru >= lama`. Tanpa `Number.isFinite`, peringatannya justru **menyala saat orang baru mengetik tanda minus**. Peringatan yang muncul di saat yang salah akan diabaikan, dan sesudah itu ia tidak melindungi apa pun. Sabotase yang membuang penjagaan itu tertangkap.

Enam sabotase untuk putaran ini, semuanya merah pada percobaan pertama — termasuk mengembalikan bawaan penyaring ke `BELUM` (bug yang baru saja saya perbaiki), dan membuat peringatan ikut menyala saat angka naik.

## Tata letak Bahan & Opname

Pola yang sama dengan Penjualan: header lengket berisi outlet, saringan, dan tombol tindakan; hanya daftarnya yang menggulir. **Simpan Hasil Opname pindah ke header** — daftar bahan bisa dua ratus baris, dan tombol yang cuma ada di bawahnya memaksa orang menggulir melewati seluruh daftar untuk menyimpan lima isian di bagian atas.

Ditambah peringatan **"N isian belum tersimpan"** yang muncul saat ada ketikan berbeda dari yang tersimpan. Ketikan yang sama persis tidak dihitung — peringatan yang menyala terus-menerus berhenti dipercaya, dan sesudah itu ia sama saja dengan tidak ada.

Bentuk **kartu** di daftar opname sengaja dipertahankan (tidak diubah jadi `baris-sejajar`): opname dikerjakan sambil berdiri di depan rak, dan kotak isian di sana perlu selebar mungkin, bukan sesempit mungkin.

- [x] **Opname: potret stok sistem tidak bisa dikarang jadi nol** — panel menolak dibuka & Simpan menolak menyimpan saat peta stok gagal dimuat (dulu `stockMap?.get() ?? 0` diam-diam menjadikan semua `system_qty` nol, dan opname kedua melipatgandakan stok), alurnya dibuktikan di Postgres sungguhan lewat `test-opname-stok-awal.mjs`
---

# Order ke CK milik outlet, bukan milik yang mengetiknya

> *"tidak satu staff saja yang melakukan order… elsa bagian bar melakukan order, sudah jadi draft, lalu maskal bagian kitchen jika ingin menambahkan orderan, dia tinggal edit draft yang sudah dibuat sebelumnya"*

Tombolnya ada, isinya termuat, penolakannya baru datang **saat menyimpan** — `0035`:

```sql
if v_o.created_by <> v_uid and not is_admin_of_outlet(v_uid, v_o.from_outlet_id) then
  raise exception 'Hanya pembuat order atau admin outlet asal yang bisa mengubah';
```

Urutan terburuk yang mungkin: Maskal menekan Edit, daftar Elsa muncul lengkap (RLS `select` memakai `has_bu_scope`, jadi **membaca** memang boleh), ia menambahkan lima bahan, menekan Simpan — lalu ditolak dengan aturan yang tidak bisa ia penuhi. Seluruh pekerjaannya terbuang.

## Anggapan yang salah: satu order = satu orang

Satu order ke CK adalah kebutuhan **satu outlet** untuk satu pengiriman. Bar menyumbang sirup, kitchen menyumbang daging, dan yang berangkat dari CK cuma satu surat jalan.

Mengunci order ke pembuatnya memaksa tiap divisi membuat ordernya sendiri — dan akibatnya bukan sekadar merepotkan: **CK menerima tiga order terpisah dari satu outlet di hari yang sama, menyiapkan tiga keranjang, mengirim tiga surat jalan untuk satu tujuan.**

Pola yang benar sudah ada di repo ini sejak `0103`, pada draft surat jalan — dan alasannya identik:

> *Draft milik OUTLET ASAL, bukan milik pembuatnya. Shift pagi menyiapkan, shift berikutnya yang mengirim.*

`0110` menyamakan order dengan draft: `has_outlet_scope(v_uid, v_o.from_outlet_id)`.

## Yang sengaja TIDAK ikut longgar

- **`has_outlet_scope`, bukan `has_bu_scope`.** Beda satu kata, dan yang kedua membuat staff Sentul bisa menyunting order Serpong — kesalahannya lalu terlihat seperti perbuatan orang Serpong. Setengah dari tesnya justru memeriksa siapa yang **tetap harus ditolak**; sabotase yang menggantinya ke `has_bu_scope` akan lulus §1 dengan sempurna kalau §2 tidak ada.
- **Order `fulfilled`/`rejected`/`cancelled` tetap terkunci.** CK sudah menyiapkan barangnya berdasarkan isi yang lama.
- **`is_admin_of_outlet` dan `is_bu_admin` dipakai apa adanya**, tidak diubah — keduanya menopang puluhan policy lain.

## Membatalkan ikut disamakan — dan itu keputusan iko

Saya tanyakan lebih dulu karena membatalkan itu **merusak dan tidak bisa dikembalikan**: satu orang bisa menghapus order yang sudah diisi tiga rekannya. Yang dipilih adalah konsistensi — satu aturan untuk satu objek, lebih mudah dijelaskan daripada "boleh mengubah tapi tidak boleh membatalkan".

Yang meredam risikonya: `handled_by` mencatat pembatalnya (kolomnya sudah ada sejak `0031`), dan ordernya tidak dihapus — statusnya jadi `cancelled` dan tetap terbaca di riwayat. "Siapa yang membatalkan order saya?" selalu bisa dijawab.

Satu hal yang hampir saya rusak sambil melonggarkan: `cancel_stock_order` dulu menerima **admin BU**, dan mengganti syaratnya jadi `has_outlet_scope` **saja** akan diam-diam mencabutnya dari admin BU yang tidak punya baris scope di outlet itu. Melonggarkan tidak boleh sekaligus mencabut. §5 pada tesnya menjaga tepat itu, dan sabotasenya merah.

## Layarnya ikut berubah

Aturannya dikatakan **sebelum** orang bekerja, bukan sesudah:

> Order ini **milik outlet**, bukan milik yang membuatnya. Kalau divisi lain sudah membuat order yang belum diproses CK, **tambahkan bahanmu lewat tombol Edit** — jangan membuat order baru.

Tombolnya berbunyi **"Tambah / Edit"**, kolom keterangan selalu menyebut **"Dibuat Elsa"** (plus "diubah Maskal · jam" kalau ada), dan panel editnya berkata *"Daftar di bawah adalah isi order yang sudah ada (dibuat Elsa). Tambahkan bahanmu — jangan menghapus punya rekanmu."* Begitu banyak tangan bisa menyentuh satu order, "ini punya siapa" berhenti jelas dengan sendirinya.

## Sembilan sabotase, dan satu jebakan lama untuk ketiga kalinya

Sembilan sabotase pada `0110`, semuanya merah pada percobaan pertama.

Yang gagal duluan justru saya sendiri: tesnya tidak mau dijalankan sama sekali karena saya menulis <code>\`42P13\`</code> dengan backtick **di dalam komentar SQL yang berada di dalam template literal JavaScript**. Satu backtick menutup literalnya di tengah jalan. Ini kejadian **ketiga** di repo ini — modul shift, lalu `test-migrasi-0103`, sekarang `test-migrasi-0110`. `audit-syntax` menangkapnya seperti dua kali sebelumnya, dan sekarang ada peringatan tertulis di dalam blok SQL-nya sendiri, di tempat orang berikutnya akan menuliskan komentar.

- [x] **Opname bersama benar-benar bisa dilanjutkan** — layar staff memuat hitungan yang sudah tersimpan (dulu `itemOpname()` tidak pernah dipanggil, jadi kotaknya selalu kosong dan bahan dihitung dua kali atau tidak sama sekali), centang + siapa/kapan per bahan, penyaring Belum/Sudah (bawaannya **Semua** — hitungannya kumulatif, jadi tidak ada baris yang boleh lenyap), peringatan saat angka baru lebih kecil dari isian rekan, bilah kemajuan dari data server, header lengket dengan tombol Simpan di dalamnya
---

# Order ke CK disusun sebagai draft dulu

> *"saya ingin ada draft saja di order ini, jadi sebelum kirim order jadi draft dulu, edit nya ada di draft ini"*

`0110` sudah membuat order **milik outlet**, jadi Maskal boleh menyunting punya Elsa. Yang belum ada adalah **tempat** untuk menyusunnya sebelum berangkat: order langsung berstatus `open`, dan CK sudah melihat serta bisa memprosesnya sementara divisi lain masih hendak menambah.

```
Elsa (bar)       buka Order ke CK  → isi sirup    → Simpan Draft
Maskal (kitchen) buka DRAFT SAMA   → tambah daging → Simpan Draft
siapa pun        tekan Kirim ke CK → status open, CK baru melihatnya
```

## Satu draft per pasangan outlet-tujuan

Dijamin **unique index parsial**, bukan diserahkan pada disiplin orangnya:

```sql
create unique index stock_orders_satu_draft
  on stock_orders(from_outlet_id, to_outlet_id) where status = 'draft';
```

Parsialnya penting dua arah: ia mengunci draft, dan **tidak** mengunci order yang sudah dikirim — jadi outlet boleh punya banyak order `open` sekaligus, dan draft baru bisa dibuat begitu yang lama berangkat.

`buat_atau_ambil_draft_order()` **mengembalikan** draft yang sudah ada alih-alih meledak — pola yang sama dengan `buka_opname()` di `0085`. Menekan tombolnya dua kali bukan kesalahan; artinya "bawa saya ke draft itu". Layar pun tidak memeriksa "sudah ada belum" sendiri: pemeriksaan di layar hanya melihat daftar yang termuat beberapa detik lalu, dan rekan di HP lain bisa membuat draft di antaranya.

## Notifikasi: bahaya yang sudah pernah terjadi, dicegah sebelum terjadi lagi

`trg_notify_stock_orders` (`0043`) menyala pada **`after insert`**. Draft dibuat lewat INSERT — jadi tanpa perubahan, CK menerima *"Order baru dari Serpong"* untuk daftar yang masih kosong. Ini persis kegagalan yang muncul saat draft surat jalan ditambahkan di `0103`, dan ditemukan waktu itu hanya karena ada yang memeriksa triggernya.

Diperbaiki dengan pola yang sama: INSERT disaring `when (new.status <> 'draft')`, ditambah trigger UPDATE yang menangkap `draft → open`. Nama trigger **lama** ikut di-drop — migration yang cuma membuat nama baru akan gagal `42710` saat dijalankan ulang, dan yang lebih buruk, trigger lamanya tetap hidup berdampingan sehingga draft tetap diumumkan.

Tesnya memasang `notify_telegram_event()` **palsu** yang mencatat tiap panggilan ke sebuah tabel; yang diperiksa bukan isi pesannya melainkan **berapa kali** dan **pada peristiwa apa**. Hasilnya: satu order = tepat satu kabar, dan kabar itu terjadi saat UPDATE ke `open`, bukan saat dibuat. Menyunting draft berkali-kali dan membatalkannya tidak membangunkan siapa pun.

## Draft boleh kosong, order yang berangkat tidak

Berubah dari `0110`, dan ini disengaja. Elsa membuka draft, menghapus satu barang yang batal, lalu menyimpan — kalau draft kosong ditolak, ia terpaksa meninggalkan barang yang sudah tidak dibutuhkan di sana. Draft memang tempat yang belum jadi. Yang dijaga adalah `kirim_draft_order()`: draft kosong tidak bisa berangkat.

## Sesudah dikirim, terkunci

`update_stock_order` sekarang hanya menerima status `draft`, dan pesannya **membedakan dua sebab**: sudah dikirim (batalkan dulu, susun draft baru) vs sudah diproses CK (tidak ada yang bisa dilakukan). Pesan yang menggabungkan keduanya membuat orang mencoba membatalkan sesuatu yang sudah selesai.

Layarnya ikut: tombol **Tambah / Edit** hanya muncul untuk draft. Tombol Edit yang tetap muncul pada order terkirim akan membuka form, orangnya mengisi, lalu ditolak server — bug persis itu yang baru saja diperbaiki di `0110`, dan tidak boleh dihidupkan lagi dari sisi layar.

## Dua "sabotase lolos" yang ternyata cacat alatnya sendiri

Dari tiga belas sabotase, dua awalnya hijau — dan keduanya bukan celah di kodenya:

1. **Mengubah index jadi non-parsial** tampak lolos. Penyebabnya: pola yang saya cari (`on stock_orders(from_outlet_id, to_outlet_id) where status = 'draft';`) juga muncul di **komentar penjelasan** di kepala migration, dan `replace` dengan `count=1` mengganti komentarnya, bukan pernyataannya. Kodenya tidak pernah tersabotase. Diperbaiki dengan menyertakan baris `create unique index if not exists` ke dalam pola.

2. **Membuang `revoke execute on create_stock_order`** tampak lolos. Penyebabnya: kerangka tes saya membuat fungsi itu tapi **tidak pernah memberinya grant**, jadi pemeriksaan "grant sudah dicabut" hijau tanpa menguji apa pun. Kerangkanya sekarang memasang grant persis seperti `0031`.

Yang kedua adalah bentuk kegagalan yang paling sering muncul di repo ini: **pemeriksaan yang hijau karena sasarannya tidak ada.** Sesudah kedua alatnya dibetulkan, ketiga belas sabotase merah.

- [x] **Order ke CK bisa diisi beberapa divisi** — order milik OUTLET asal, bukan pembuatnya (`0110`), jadi bar dan kitchen menumpang pada satu nomor order alih-alih CK menerima tiga permintaan terpisah; membatalkan ikut disamakan dengan pembatal tercatat di `handled_by`
---

# Memperbaiki penjualan yang sudah diinput

> *"penjualan yang sudah diinput bisa diedit lagi kapanpun, setelah di edit ini akan berpengaruh pada stock juga, karena ada case staff salah input jumlah menu terjual"*

**Wewenangnya sudah ada sejak `0101`.** `boleh_ubah_penjualan()` mengizinkan `is_bu_admin` mengubah penjualan tanggal kapan pun, dan `ubah_penjualan()` sudah menulis pergerakan stok penyeimbang sebesar selisihnya.

Yang tidak ada adalah **pintunya**: Admin Portal → Penjualan cuma menampilkan laporan agregat per menu (Menu, Kategori, Terjual, Omzet). Tidak ada baris per transaksi, jadi tidak ada yang bisa ditekan. Staff App punya tombolnya, tapi hanya untuk transaksi **hari ini**.

Bentuknya sama persis dengan bug draft surat jalan di `0109`: kemampuannya ada di database, jalannya tidak ada di layar. Ini yang ketiga kalinya pola itu muncul, dan tiap kali gejalanya sama — fitur yang "tidak ada" padahal separuhnya sudah dibangun.

## Dua tab, dua pertanyaan yang berbeda

| tab | menjawab | bentuknya |
|---|---|---|
| 📊 Rekap per Menu | "menu apa yang laku" | diagregat per menu |
| 🧾 Transaksi & Koreksi | "baris mana yang salah ketik" | satu baris per transaksi |

Menggabungkannya jadi satu tabel sempat dipertimbangkan dan ditolak: yang membaca rekap sedang menilai penjualan, yang membuka transaksi sedang mencari kesalahan. Tabel yang melayani keduanya akan penuh kolom yang tidak dipakai separuh pembacanya.

## Alasan wajib — tapi hanya untuk tanggal lampau

Hari ini bebas: staff membetulkan ketikannya sendiri beberapa menit kemudian, dan menuntut alasan di situ cuma memperlambat tanpa menambah apa pun.

Tanggal lampau lain sepenuhnya. Angkanya sudah masuk rekap harian, mungkin sudah dibahas, mungkin sudah dipakai menghitung bonus. Mengubahnya tanpa keterangan membuat *"kok omzet Selasa berubah?"* tidak bisa dijawab siapa pun — dan yang paling merugikan, **koreksi yang sah jadi tidak bisa dibedakan dari kesalahan yang tidak sengaja.**

Kotak alasannya pun **hanya muncul saat memang diwajibkan**. Kotak yang selalu ada tapi cuma kadang wajib akan diisi seadanya ("-", "koreksi") sampai isinya berhenti berarti.

`qty_awal` disimpan **sekali seumur hidup baris itu** — koreksi kedua tidak menimpanya. Kalau ditimpa, angka yang benar-benar diinput staff hilang sesudah dua kali koreksi, dan yang tersisa justru angka yang paling tidak berarti. Pola yang sama dengan `late_status_awal` di `0106`.

Alasannya ikut ke **catatan pergerakan stok**, bukan cuma tersimpan di baris penjualan. Yang membaca buku besar stok biasanya sedang menelusuri selisih opname, dan ia tidak akan tahu harus membuka tabel `sales` untuk mencari sebabnya.

## Harga tidak dihitung ulang

Perilaku `0101` dipertahankan: omzet = `unit_price` dari barisnya sendiri × jumlah baru. Kalau harga sekarang yang dipakai, mengoreksi satu salah ketik di bulan lalu akan menggeser omzet **seluruh periode itu** — dan laporan yang dicetak ulang tidak akan cocok dengan yang sudah beredar, tanpa ada yang menyentuh angka lain mana pun.

## Tanda tangan fungsi berubah — dan itu berbahaya

`ubah_penjualan(uuid, numeric)` → `ubah_penjualan(uuid, numeric, text)`.

`create or replace` dengan parameter tambahan **tidak menimpa** — ia membuat **overload**, dan versi dua-parameter yang tanpa penjagaan alasan tetap hidup. PostgREST bisa memilih yang mana saja, jadi penjagaan yang baru ditulis bisa dilewati tanpa satu pun tanda. Karena itu ada `drop function` eksplisit, dan §6 pada tesnya menghitung `pg_proc` untuk memastikan hanya ada satu versi.

## Dua sabotase lolos — keduanya lubang di tes saya

**`v_lampau` dihitung dari `created_at` alih-alih `sale_date`** tampak lolos. Sebabnya: §1 memundurkan **kedua** kolom sekaligus, jadi kedua rumus memberi jawaban sama. Kasus yang membedakan baru ditambahkan di §7b — penjualan bertanggal kemarin yang **baru diinput hari ini** (staff terlambat mencatat). Kalau penjagaannya berpatokan `created_at`, baris seperti itu lolos tanpa alasan padahal angkanya masuk rekap kemarin.

**Harga dihitung ulang dari daftar harga sekarang** juga lolos — dan ini yang lebih memalukan. Komentar tes saya sendiri berbunyi *"sengaja diuji dengan MENAIKKAN daftar harga lebih dulu"*, padahal barisnya tidak pernah ada. Harga lama dan harga sekarang kebetulan sama, jadi kedua rumus menghasilkan angka identik. **Pemeriksaan yang tidak bisa membedakan dua perilaku bukan pemeriksaan** — dan komentar yang mengaku menguji sesuatu yang tidak diuji lebih buruk daripada tidak ada komentar sama sekali.

Sesudah kedua lubang ditambal, dua belas sabotase merah.

## Satu layar lain yang hampir rusak diam-diam

`audit-embed-ambigu.cjs` menangkap sesuatu yang tidak saya sentuh: kolom `dikoreksi_by` membuat `sales` punya **dua** foreign key ke `user_profiles`, dan `listRecentSalesActivity()` masih memakai embed polos `user_profiles(full_name)`. PostgREST menolak **seluruh** query-nya kalau ambigu — jadi kartu "Aktivitas Penjualan Terbaru" di Dashboard Admin akan kosong total, di layar yang sama sekali tidak sedang dikerjakan.

Menambah kolom yang menunjuk tabel yang **sudah** pernah di-embed di tempat lain adalah cara paling mudah merusak layar yang tidak sedang disentuh.

- [x] **Order ke CK punya tahap draft** (`0111`) — disusun bersama lintas divisi, CK baru melihatnya saat ditekan Kirim, satu draft per pasangan outlet-tujuan dijamin unique index parsial, dan notifikasi Telegram berbunyi tepat sekali (saat berangkat, bukan saat dibuat)
---

# CK bisa menambah barang di luar yang diorder outlet

> *"walaupun outlet sudah order, tapi CK juga bisa menambah produk diluar yang sudah di order oleh outlet"*

**Sisi database sudah mengizinkannya sejak `0103`.** `ubah_draft_kiriman()` mengganti **seluruh** daftar isi — `delete` lalu tulis ulang apa pun yang dikirim. Tidak ada satu pun penjagaan yang membatasinya ke barang yang diorder.

Yang menghalangi cuma layarnya: panel isi draft menggambar tabel dari `getDispatchItems()`, jadi hanya baris yang **sudah ada** yang bisa disentuh. Tidak ada cara menambah baris baru. Ini pola yang sama dengan tab Draft yang hilang (`0109`) dan tombol koreksi penjualan yang tidak ada (`0112`) — **kemampuannya ada di database, jalannya tidak ada di layar.** Ketiganya muncul dalam satu rangkaian pekerjaan yang sama.

Tabel tetapnya diganti `createItemPicker` — komponen yang sudah dipakai layar Order dan Kirim, lengkap dengan pencarian, **+ Tambah Produk**, dan tampilan stok. Murni perubahan kode, tanpa migration.

## Peringatan "melebihi stok" — dan kenapa ia harus opt-in

Satu hal yang hilang saat berpindah ke picker: tabel lama menandai ⚠ kalau jumlah kirim melebihi stok CK. Itu berguna, jadi ditambahkan ke picker — **tapi tidak untuk semua pemakainya.**

`createItemPicker` dipakai empat layar, dan arti `stockMap`-nya berbeda:

| layar | `stockMap` | peringatan |
|---|---|---|
| Kirim / Transfer | stok **pengirim** | ✅ benar |
| Isi Draft SJ | stok **pengirim** | ✅ benar |
| Order ke CK | stok **pemesan** | ❌ menyesatkan |
| Ubah Order ke CK | stok **pemesan** | ❌ menyesatkan |

Orang **memesan justru karena stoknya menipis**. Menyalakan peringatan di layar order berarti ia menyala pada hampir setiap baris yang benar — dan peringatan yang menyala saat semuanya normal berhenti dibaca dalam hitungan hari. Sesudah itu ia tidak melindungi apa pun, **termasuk di dua layar yang membutuhkannya**. Bawaannya karena itu `false`, dan `audit-peringatan-stok.cjs` menuntutnya tetap begitu.

Satu detail kecil di dalamnya: `stok == null` berarti produknya belum pernah punya pergerakan sama sekali — **bukan** berarti nol. Memperingatkan di situ akan menyala untuk setiap produk baru.

Warnanya merah tapi **tidak menghalangi**. Sistem ini memang mengizinkan stok menembus nol; yang tidak boleh adalah orangnya menekan Kirim tanpa tahu barangnya tidak ada di rak.

## Yang diminta outlet tetap terbaca

Karena CK sekarang bebas menambah apa pun, "mana permintaan outlet dan mana tambahan saya" jadi mudah hilang di draft yang panjang. Kalau draftnya lahir dari sebuah order, di bawah pickernya muncul ringkasan **"Permintaan outlet: Ayam · Beras · Minyak"**.

Itu **pengingat, bukan pembatas** — dan gagal memuatnya sengaja tidak menggagalkan penyuntingan draftnya; yang hilang cuma penandaannya.

Satu koreksi yang saya buat pada diri sendiri di tengah jalan: kalimat pengantarnya sempat berbunyi *"yang diminta outlet ditandai `diminta` di daftar bawah"* — padahal penanda per-baris seperti itu tidak ada, dan memasangnya di dalam search-select akan janggal. Kalimat yang menjanjikan sesuatu yang tidak ada di layar membuat orang mencari-cari, lalu menyimpulkan aplikasinya rusak. Teksnya diganti supaya cocok dengan yang benar-benar tampil.

Lima sabotase, semuanya merah pada percobaan pertama — termasuk menyalakan peringatan di layar Order, dan mematikannya di panel draft.

- [x] **Koreksi penjualan lewat Admin Portal** (`0112`) — tab Transaksi & Koreksi per baris, stok bahan ikut disesuaikan sesuai resep, harga tetap harga saat transaksi, alasan wajib untuk tanggal lampau, dan jumlah asli (`qty_awal`) tetap terbaca selamanya
---

# Cuti yang disetujui muncul di jadwal shift

> *"staff yang mengajukan dan sudah disetujui, maka di shift otomatis tanggal yang disetujui cuti nya akan berstatus cuti / PH / sakit, tergantung yang diajukan"*

## Cuti TIDAK disalin ke `shift_schedules`

Godaan pertamanya adalah menulis baris shift bertanda cuti saat pengajuan disetujui. Ditolak, dan alasannya tiga:

1. **`shift_schedules` cuma mengenal dua keadaan.** Constraint `shift_or_off` (`0034`) menuntut "ada `shift_id`" **atau** "`is_off`". Menambah keadaan ketiga berarti melonggarkan constraint yang menjaga seluruh modul shift sejak awal — constraint yang membuat "jadwal tanpa shift dan tanpa keterangan" mustahil ada.

2. **Menyalin berarti menduplikasi kebenaran.** Kalau cutinya dibatalkan belakangan, baris shiftnya harus ikut dibersihkan — menuntut trigger, dan satu kegagalan trigger meninggalkan **"cuti hantu"** yang tidak pernah hilang, tanpa error dan tanpa satu pun tanda.

3. **Jadwal aslinya hilang.** Orang yang sudah dijadwalkan shift pagi lalu cutinya disetujui akan kehilangan baris shiftnya; saat cutinya batal, tidak ada yang tahu shift apa yang tadinya ada.

Jadi `0113` **tidak menyentuh `shift_schedules` sama sekali**. Pengajuan cuti tetap satu-satunya sumber kebenaran, dan layar shift membacanya saat menggambar. Cuti yang dibatalkan langsung lenyap dari jadwal dengan sendirinya, dan shift paginya muncul kembali apa adanya — §3 pada tesnya membuktikan itu dalam satu langkah: tampil, di-`cancel`, langsung hilang.

## Rentang jadi satu baris per tanggal — dan tiga cara ia meleset

`leave_requests` menyimpan `start_date`..`end_date`; jadwal butuh satu baris per tanggal. Diuraikan `generate_series` **di database**, dan ketiga cara gagalnya senyap:

| kesalahan | akibatnya |
|---|---|
| syaratnya "termuat di dalam", bukan **bersinggungan** | cuti 28 Agu – 3 Sep **hilang total** dari tampilan September |
| `generate_series` tidak dipotong pada rentang yang diminta | menghasilkan tanggal Agustus yang tidak dipakai siapa pun |
| penyaring outlet `= p_outlet` yang ketat | pengajuan ber-`outlet_id` null (sah — `on delete set null` di `0013`) **dibuang seluruhnya** |

`greatest`/`least` yang memotong, dan penyaring outletnya menerima yang null lewat keanggotaan orangnya. Ketiganya jadi kasus tes tersendiri, dan ketiga sabotasenya merah.

## Cuti menang atas shift

Kalau seseorang punya jadwal shift **dan** cutinya disetujui pada tanggal yang sama, yang ditampilkan adalah cutinya. Menampilkan shiftnya akan membuat rekan satu tim mengira ada yang menjaga pagi itu.

Tapi shift yang tertutup itu **tetap disebut**: selnya berbunyi *"Cuti Tahunan — jadwal Pagi kosong"*. Tanpa keterangan itu, admin cuma tahu "Adhe cuti" dan tidak tahu ada lubang yang perlu ditutup.

Cuti juga diperiksa **sebelum** libur otomatis kebijakan BU. Libur berlaku untuk semua orang; cuti hanya untuk satu orang — dan yang kedua itulah yang menentukan apakah timnya kekurangan orang. Dua keadaan yang akibatnya berbeda juga dibedakan warnanya di layar.

## Selnya dikunci, bukan diperingatkan

Di Admin Portal, sel tanggal yang cutinya sudah disetujui **tidak bisa diisi** dan berbunyi *"disetujui · tidak bisa dijadwalkan"*. Admin yang tetap mau menjadwalkan harus membatalkan cutinya dulu di modul Pengajuan Cuti — di situ pembatalannya tercatat, di sel jadwal tidak.

Jadwal lama yang sudah ada **tidak dihapus**; ia cuma tidak bisa disentuh selama cutinya berlaku.

## Jenis cutinya tidak pernah jadi daftar tetap

`leave_types` dinamis per BU — Cuti Tahunan, Sakit, Izin, PH, dan apa pun yang ditambahkan nanti. Nama jenisnya dibawa apa adanya dari tabel itu, jadi menambah jenis baru tidak menuntut satu baris kode pun diubah. Tesnya memakai "PH" sebagai jenis buatan BU justru untuk membuktikan itu.

## Kegagalan pemuatan tidak boleh mengosongkan jadwal

Pengambilan cutinya dibungkus `.catch(() => [])` di kedua layar. Kalau RPC-nya belum ter-deploy atau gagal, yang hilang **cuma penandaan cuti** — jadwal shiftnya sendiri tetap terbaca. Tanpa itu, satu RPC yang belum dijalankan mematikan seluruh layar penyusunan jadwal.

## Satu kesalahan saya sendiri, dan apa yang diajarkannya

Tesnya merah di tiga tempat dengan nilai seperti `"Sat Sep 05"`. Penyebabnya bukan SQL-nya: **PGlite mengembalikan kolom `date` sebagai objek `Date`**, sedangkan PostgREST — yang dipakai aplikasi sungguhan — mengembalikannya sebagai string `'2026-09-05'`. `String(x).slice(0,10)` benar untuk yang kedua dan menghasilkan sampah untuk yang pertama.

Itu memperlihatkan sesuatu yang layak dijaga di kodenya juga: kunci peta berbentuk `userId|tanggal`, dan kalau penyusun peta serta pembacanya memakai bentuk tanggal yang berbeda, **tidak satu pun kunci cocok** — gejalanya cuma "cuti tidak muncul", tanpa error dan tanpa petunjuk. `keTanggal()` sekarang menangani keduanya. Cabang `Date`-nya belum pernah terpakai di aplikasi, dan saya menuliskannya terus terang di komentarnya daripada mengaku ia penjaga.

Dua belas sabotase, semuanya merah pada percobaan pertama.

- [x] **CK bisa menambah barang di luar order outlet** — panel isi draft memakai item picker (pencarian + Tambah Produk), peringatan ⚠ melebihi stok yang **opt-in** supaya tidak menyala di layar Order tempat ia menyesatkan, dan ringkasan permintaan outlet sebagai pengingat; dijaga `audit-peringatan-stok.cjs`
---

# Opname yang menambah alih-alih menyesuaikan

> *"stock nanas ada 6000 sekian, lalu saya sesuaikan menjadi 4600 sekian, tetapi di jumlah stock di bahan malah menjadi 11000"*

6.400 + 4.600 = 11.000. Penyesuaiannya ditulis **+4.600**, bukan **−1.800** — jadi `system_qty` yang tersimpan bernilai **nol**, bukan 6.400.

## Layar yang jadi sumber angka

`catat_hitungan_opname` (`0085`) menerima `p_system` **sebagai parameter**, dan layar mengirimnya dari peta stok yang dimuat **saat halaman dibuka**:

```js
isian.push({ pid, counted: Number(raw), sys: stockMap.get(pid) ?? 0 });
```

Peta itu bisa basi berjam-jam. Cukup halaman Bahan dibuka sebelum stoknya berubah — sebelum opname sebelumnya ditutup, atau sebelum nota penerimaan diinput — dan `stockMap` masih memegang angka lama. Untuk bahan yang saat itu belum punya pergerakan, yang terkirim adalah **nol**.

Tidak ada error di mana pun. Layar menulis "hitungan tersimpan", sesi ditutup dengan sukses, dan angkanya baru terlihat salah saat seseorang membuka daftar stok.

## Perbaikan sebelumnya benar tapi tidak cukup

Beberapa hari lalu saya menutup lubang yang bentuknya mirip: panel opname menolak dibuka saat peta stoknya **hilang** (`null`). Itu benar — dan ternyata tidak cukup.

**Peta yang basi tidak null.** Ia berisi angka, angka yang salah, dan tidak ada cara membedakannya dari yang segar. Saya menutup satu lubang dan menyangka telah menutup kelasnya.

Satu-satunya perbaikan yang menutup seluruh kelasnya: **cabut suara layar dalam angka itu.** Sejak `0114`, `system_qty` dibaca server dari `stock_movements` pada detik hitungannya disimpan. Seberapa pun basinya peta di HP, ia tidak bisa merusak apa pun.

Dan ini **lebih** sezaman daripada sebelumnya, bukan kurang: yang dulu dipakai adalah keadaan saat *halaman dibuka*; yang sekarang keadaan saat *tombol Simpan ditekan*. Kekhawatiran asli `0085` — barang masuk di tengah sesi — tetap tertangani, karena tiap penyimpanan menyegarkan potretnya. §3 pada tesnya membuktikan keduanya: nota yang masuk **sesudah** dihitung tidak terhapus, dan hitungan ulang **sesudah** nota masuk memakai potret segar.

## Parameternya dipertahankan, tapi diabaikan

`p_system` tetap ada di tanda tangan fungsinya. Membuangnya mengubah tanda tangan, dan PWA lama yang ter-cache di HP staff akan gagal dengan *"function does not exist"* — pesan yang tidak mengatakan apa pun kepada orang yang sedang berdiri di depan rak. Dengan dipertahankan-tapi-diabaikan, PWA lama tetap jalan **dan langsung ikut benar**.

§2 pada tesnya mengirim `p_system` bernilai `0`, `-999`, `99999`, dan `null` — hasilnya harus sama semua. Yang diuji bukan "apakah tersimpan" (itu selalu berhasil, dan itulah yang membuat bugnya bertahan), melainkan **apakah angka salah dari layar masih bisa berpengaruh.**

## Auditnya berbalik arah

`audit-opname-potret.cjs` dulu **menuntut** layar membaca `stockMap.get(...)` langsung. Sekarang ia **melarang** layar menyentuh `stockMap` sama sekali di baris pengumpul isian. Auditnya sendiri harus dibalik saat rancangannya berubah — audit yang menjaga rancangan lama akan menghalangi perbaikannya, dan itu bentuk kegagalan yang mudah luput karena ia tampil sebagai "tes yang merah".

Penjaga "panel menolak dibuka saat peta hilang" **tetap dipertahankan**, tapi alasannya berubah dan itu ditulis di tempatnya: ia bukan lagi penjaga keutuhan data — ia menjaga **penilaian orangnya**. Layar yang menulis "sistem 0" untuk semua bahan membuat kolom selisih berbohong, dan orang yang berdiri di depan rak memakai kolom itu untuk memutuskan apakah hitungannya masuk akal.

## Satu sabotase lolos: tes bermata satu

Sabotase yang menghitung saldo **lintas outlet** (membuang `where sm.outlet_id = v_outlet`) awalnya **lolos** — karena tes saya cuma punya satu outlet, jadi "per outlet" dan "lintas outlet" memberi angka yang sama persis.

Ditambahkan outlet kedua yang memegang nanas 2.500. Sekarang saldo lintas outlet akan terbaca 8.900 alih-alih 6.400, dan sabotasenya merah. Pola yang sama dengan dua kesalahan tes saya sebelumnya: **pemeriksaan yang tidak bisa membedakan dua perilaku bukan pemeriksaan.**

## Berganti outlet ternyata tidak mengganti semuanya

Setelah `0114`, iko melaporkan dua gejala yang kelihatannya tidak berhubungan:

> "outlet sudah saya ubah ke ab sentul tetapi di tabel, jumlah stock yang tampil masih di ab serpong"

dan satu layar yang menulis **"sistem 155 gr"** di panel opname sementara tabel di bawahnya menulis **15.871** untuk bahan yang sama.

Akarnya satu, dan letaknya di satu baris. Penangan ganti-outlet memanggil `refresh()` lalu **membuang hasilnya**. Layar tergambar ulang — jadi sesaat sesudah berganti outlet angkanya benar — tapi variabel `stockMap` tetap memegang outlet lama. Dan `stockMap` itulah yang dibaca saringan Kategori, kotak Cari, dan seluruh panel opname. Begitu ada yang mengetik di kotak cari, angkanya kembali ke outlet sebelumnya. Itu sebabnya laporannya berbunyi **"terkadang"**.

**Yang ketiga paling merugikan dan tidak dilaporkan siapa pun.** Penangan itu menutup panel nota dan panel bahan-menipis, tapi **tidak** menutup panel opname — padahal panel opname memegang **sesi milik outlet lama**. Hitungan fisik yang diketik sesudah berganti outlet masuk ke sesi outlet SEBELUMNYA, dan saat sesi itu ditutup, stok outlet yang salah yang disesuaikan. Tidak ada error di mana pun, dan layarnya terlihat wajar.

**Yang keempat ditemukan saat menutup ketiganya, bukan dari laporan.** `renderOpnamePanel()` menunggu dua panggilan jaringan sebelum menggambar. Outletnya bisa sudah diganti selama menunggu — dan panggilan lama tetap jalan sampai selesai, lalu menimpa panel dengan sesi outlet sebelumnya, judul dan semuanya. Menutup panel saja tidak menutup lubang ini, karena penggambaran yang sudah lewat pemeriksaan di awal tidak memeriksanya lagi sesudah `await`. Sekarang tiap penggambaran mengambil nomor giliran, dan sesudah tiap `await` nomor **dan** outletnya diperiksa; yang ketinggalan berhenti diam-diam.

`audit-ganti-outlet.cjs` mengunci keempatnya. Delapan sabotase dijalankan; **dua lolos** dan keduanya cacat auditnya sendiri:

- Jendela pemeriksaan 400 karakter sesudah `await` **menembus sampai ke blok `catch`**, jadi `basi()` milik penanganan error dihitung sebagai penjaga milik jalur suksesnya. Dua penjaga berbeda maksud, dianggap satu. Jendelanya sekarang dipotong di `} catch`.
- Auditnya memeriksa bahwa nomor giliran **dibandingkan**, tapi tidak bahwa ia **dinaikkan**. Sabotase `const giliran = opnameGiliran` (tanpa `++`) meninggalkan perbandingan yang selalu sama — penjaga yang tampak utuh tapi tidak pernah menyala.

Sapuan ke 40 penangan ganti-outlet di seluruh modul menemukan satu kandidat lain, `menipis.admin.js`, dan itu **bukan** bug: `products`/`recipes` di sana dikunci ke BU, bukan outlet, dan yang memang milik outlet (`saldo`, `batasManual`, `porsiMinimumOutlet`) sudah diambil ulang tiap kali. Pemindai sapuannya sendiri sempat hijau palsu karena regexnya tidak cocok dengan bentuk `container.querySelector('#as-outlet').addEventListener(...)` — **hijau karena sasarannya tidak ketemu**, pola kegagalan yang di repo ini sudah berulang kali muncul dan sekarang selalu dijawab dengan ambang minimum jumlah sasaran.

## Kas: Shenda input nota, kas Risma yang berkurang

> "yang pegang kas user risma, tetapi user shenda boleh input terima dari supplier ... bila user yang tidak pegang kas input terima dari supplier maka kasnya akan mines, sedangkan kas user yang pegang kas tidak berkurang"

Sejak `0040` kas mengikuti USER, dan RLS-nya hanya mengizinkan `holder_id = auth.uid()`. Jadi apa pun yang Shenda catat mendarat di kas Shenda — satu-satunya kas yang boleh ia tulis.

### Pertanyaannya bukan "kas menempel di mana"

iko mengusulkan dua bentuk: kas menempel di outlet, atau opsi kas-menempel-di-outlet-atau-user per BU. Saya sarankan keduanya tidak.

Yang sebenarnya hilang adalah satu fakta transaksi: **siapa yang membayar**. Shenda *menginput* ≠ Shenda *membayar*. Memindahkan kas ke outlet juga menebak, cuma tebakan yang berbeda. Dan dua model kepemilikan dalam satu ledger berarti setiap laporan, setiap kebijakan RLS, dan setiap query saldo menangani dua bentuk selamanya — "berapa saldo kas total" berhenti punya jawaban tunggal.

**Kas tetap milik ORANG.** Risma tetap pemegangnya dan tetap yang bertanggung jawab kalau uangnya kurang. Kas milik "outlet" terdengar rapi, tapi saat selisih muncul tidak ada seorang pun yang bisa ditanya — kerugian yang tidak terlihat di skema mana pun.

Yang ditambahkan `0120` cuma satu: **kantong kas boleh menyebut outlet**. Kosong = seperti sekarang, hanya pemegangnya. Terisi = pemegang **plus** siapa pun yang bertugas di outlet itu. Opt-in per kantong; BU dan outlet yang tidak punya kasus ini tidak berubah sedikit pun, dan tidak ada satu baris data pun yang dipindahkan.

### Yang hampir membuat fiturnya tidak pernah muncul

Kebijakan `cash_accounts` dari `0063` hanya mengizinkan `holder_id = auth.uid()`. Artinya daftar "kas mana yang boleh kubebani" milik Shenda akan **selalu kosong** — tombolnya ada, RPC-nya ada, izinnya ada, dan tidak ada satu pun pilihan yang bisa dipilih. `0120` membuka baca untuk kantong yang **menyebut outlet tempat ia bertugas**; kantong pribadi orang lain tetap tak terlihat, termasuk namanya.

Dan satu penjagaan yang paling mudah terlewat: RLS `cash_entries` hanya mengizinkan pemegang melihat. Tanpa kebijakan tambahan, Shenda mencatat, penyimpanannya berhasil, lalu entrinya **tidak muncul di layar mana pun yang bisa ia buka** — dan yang terjadi berikutnya bisa ditebak: ia mengira gagal lalu mencatatnya lagi. Kas Risma terpotong dua kali, tanpa satu pun error di sepanjang jalan itu.

### Dua pemeriksaan yang hijau tanpa menguji apa pun

PGlite menjalankan query sebagai **pemilik tabel**, dan Postgres tidak menerapkan RLS pada pemilik. Percobaan pertama menguji "Shenda tidak melihat entri Risma" sambil berjalan sebagai pemilik — merah pada kebijakan yang benar. Yang lebih berbahaya: pemeriksaan sebaliknya ("Shenda **melihat** entri buatannya") **hijau tanpa menguji apa pun**, karena pemilik memang melihat semuanya. Tesnya sekarang memakai peran `authenticated` yang sama dengan produksi.

Satu sabotase lolos dengan jujur: `is_active` di `boleh_membebani_kas` **bukan** penjaga untuk `catat_kas_di` (fungsi itu memeriksanya sendiri, dengan pesan lebih tepat). Ia load-bearing bagi pemanggil lain yang menanyakan izin tanpa menulis — jadi kontraknya diuji langsung, bukan hanya lewat satu pintu.

Backtick di dalam template literal menggigit untuk **keempat kalinya**, kali ini di komentar tes yang menyebut `to authenticated`.

- [x] **Kantong kas boleh menyebut outlet** (`0120`) — pemegang tetap pemilik & penanggung jawab, staff outlet itu boleh membebani; opt-in per kantong, ditandai di daftar, dan mencabutnya dikonfirmasi

## `0120` lengkap, teruji, dan tidak bisa dinyalakan oleh siapa pun

Laporannya satu kalimat: *"kelola kas yang kamu maksud saya tidak bisa menemukan."*

Ia benar. `0120` selesai dengan migration, fungsi izin, RPC, dua kebijakan baca, tes RLS berperan `authenticated`, audit tersendiri, 24 sabotase tertangkap — dan seluruhnya bertumpu pada `cash_accounts.outlet_id` yang **tidak bisa diisi oleh satu orang pun di sistem ini**:

1. Satu-satunya layar yang mengisinya ada di **Staff App**, di balik tombol *Kelola Kas* yang hanya digambar kalau `cash_account_limit > 1`. Risma berjatah 1; tombolnya tidak pernah muncul untuknya.
2. Pemegang berjatah 1 bahkan **tidak punya baris `cash_accounts` sama sekali**. Kasnya hidup sebagai `cash_entries.account_id = NULL` ("Kas Utama"). Tidak ada baris → tidak ada yang bisa diberi outlet → `catat_kas_di(p_account, …)` tidak punya apa pun untuk ditunjuk.
3. **Admin Portal → User → Kas** hanya baca: saldo, mutasi, kategori.
4. Sekalipun layarnya ada, RLS `cash_accounts_own` (`0063`) ber-`with check (holder_id = auth.uid())` — super admin boleh **melihat** kantong orang lain, tidak boleh **menulisnya**.

Ini bentuk kegagalan yang sudah punya namanya sendiri di dokumen ini: **kemampuannya ada di database, jalannya tidak ada di layar**. Yang baru dan lebih tidak enak: kali ini seluruh perangkat verifikasinya ikut hijau. `audit-kas-outlet.cjs` memeriksa bahwa layar staff punya jalannya — dan itu benar. Tidak ada yang memeriksa bahwa jalan itu bisa **dicapai**.

`0121` menambahkan tab **Kantong Kas** di Admin Portal → User → Kas, lewat dua RPC `security definer`:

- `daftar_kantong_kas()` — seluruh kantong di organisasi, plus **baris semu "Kas Utama"** untuk uang yang tidak berada di kantong mana pun. Tanpa baris itu admin melihat daftar yang tampak lengkap sementara sebagian besar uangnya justru tidak ada di dalamnya, lalu menyimpulkan saldonya nol.
- `atur_kantong_kas(id, holder, nama, outlet, aktif)` — **semua parameter wajib, tanpa satu pun `default`.** Disengaja: bug `0119` ("+ Foto" menghapus supplier) lahir dari pemanggil yang mengirim sebagian field dan diam-diam mengosongkan sisanya. Tanpa default, pemanggil yang lupa satu parameter mendapat *"function does not exist"* di percobaan pertama.

Kebijakan `cash_accounts_own` **tidak disentuh**. Melonggarkan `with check` membuat super admin bisa menulis lewat jalur tabel mana pun, sehingga jatah kantong, larangan pindah pemegang, dan larangan menutup kantong berisi semuanya bisa dilewati lewat PostgREST tanpa menyentuh RPC-nya. Tesnya §4 menjaga justru **penolakan** itu.

### Tiga pemeriksaan yang lulus karena alasan yang salah

- §4 semula mencoba menulis kantong **Risma** lewat tabel. Ditolak — oleh **trigger jatah**, bukan oleh RLS. Hijau tanpa menyentuh kebijakan sama sekali. Sasarannya diganti ke Shenda, yang masih punya slot kosong.
- §6 menguji nama bentrok dengan membuat kantong baru, pada titik ketika jatahnya sudah habis: pemeriksaan bentroknya **tidak pernah dijalankan**. Diganti jadi ganti-nama.
- Audit `KET_OUTLET_KANTONG_ADMIN` mencari namanya di file. Sabotase `help: null` lolos — teksnya ditulis, disimpan, dan tidak pernah sampai ke layar. Sekarang yang dituntut `help: KET_OUTLET_KANTONG_ADMIN`. Bentuk yang sama menggigit pada `p_outlet:` di service: file itu juga berisi `catat_kas_di` yang punya `p_outlet:` sendiri, jadi menghapusnya dari `atur_kantong_kas` lolos. Pemeriksaannya sekarang dipotong ke blok panggilannya dulu.

Ditambah satu jebakan yang sempat saya pasang sendiri: field "Pemegang" yang dikunci `disabled: true` saat mengedit. `formDialog` tidak mengenal opsi itu — field-nya tampil biasa saja dan bisa diubah, lalu penolakannya datang dari server setelah orangnya mengira sudah berhasil memindahkan kantong. Saat mengedit, field-nya tidak dirender sama sekali; pemegangnya disebut di judul dialog. Auditnya menolak `disabled: true` di file ini.

- [x] **Kantong kas bisa dikelola dari Admin Portal** (`0121`) — super admin membuatkan kantong untuk pemegang mana pun dan memberinya outlet; kantong tidak bisa pindah tangan, kantong berisi tidak bisa ditutup, dan uang tanpa kantong tetap terlihat sebagai "Kas Utama"

## Nota punya status bayar, dan hutang supplier akhirnya punya tempat

> "benar, jadi ada pembelian yang mengurangi kas dan tidak mengurangi karena jatuh tempo"

Tanpa pembedaan itu cuma ada dua pilihan, dan keduanya salah: semua nota mengurangi kas (kas terlihat habis padahal uangnya masih ada, dan hutangnya tidak tercatat di mana pun), atau tidak ada yang mengurangi kas (kas terlihat utuh padahal uangnya sudah keluar).

`0122` memberi nota `payment_status`, `due_date`, dan penunjuk ke entri kas yang membayarnya. Saat menyimpan nota, staff memilih **Tunai** (pilih kantong kas, langsung memotong) atau **Tempo** (opsional jatuh tempo). Tab **Hutang Supplier** mengelompokkan nota belum lunas per supplier, dengan yang lewat tempo di atas.

### Biaya ikut tanggal nota, kas ikut tanggal bayar

Barang datang Agustus, dibayar September. HPP dan biaya rata-rata bahan tetap memakai `receipt_date`; kas berkurang di `entry_date`. **Ini bukan ketidakcocokan yang perlu diperbaiki** — keduanya benar sekaligus. Yang wajib ada adalah penjelasannya di layar, kalau tidak orang akan mencari selisih Agustus–September itu setiap bulan dan mengira ada yang rusak. Auditnya menuntut kalimat itu tetap ada.

### Satu entri kas per pembayaran, bukan per nota

Bayar 7 nota ke satu supplier = **satu** baris di buku kas, karena yang benar-benar terjadi adalah satu amplop berpindah tangan satu kali. Konsekuensinya pembatalan juga per **pembayaran**: membatalkan satu nota dari pembayaran gabungan akan meninggalkan entri kas yang nominalnya tidak lagi sama dengan nota-nota yang menunjuknya — angka yang tidak salah di baris mana pun, tapi tidak pernah bisa dijumlahkan lagi. Layarnya menyebutkan nota lain yang ikut terbawa **sebelum** tombolnya ditekan.

Pembatalan membuat entri **balik**, bukan menghapus. Menghapus entri yang salah membuat saldo hari ini benar sementara laporan yang sudah dicetak kemarin tidak akan pernah bisa dijelaskan lagi.

### Kewajiban foto bukti: dilonggarkan sempit, lalu diverifikasi

`cash_entries_nota_wajib` mewajibkan `proof_path` pada setiap kas keluar. Untuk pembayaran nota, catatannya justru lebih kuat daripada foto — ada kode nota, supplier, dan seluruh barisnya berharga — sementara `photo_path` nota sendiri boleh kosong, jadi tanpa pelonggaran nota tanpa foto **tidak akan pernah bisa dibayar**.

Yang dibuka hanya entri ber-`untuk_nota`. Tapi itu cuma sebuah boolean yang bisa dikirim siapa saja dari klien, jadi ia diverifikasi **saat commit** oleh constraint trigger: harus ada nota yang menunjuk entri itu. Pemeriksaan saat insert tidak bisa dipakai — notanya baru menunjuk entri ini beberapa pernyataan kemudian.

Satu sabotase lolos dengan jujur: mengganti `initially deferred` jadi `immediate` **tidak** membuat tes merah, dan itu memang benar. Trigger AFTER diantrikan sampai akhir pernyataan **terluar**, dan untuk `select bayar_nota(...)` pernyataan terluarnya adalah panggilan fungsinya sendiri. Yang load-bearing adalah adanya pemeriksanya, jadi itu yang disabotase.

### Nota lunas tidak bisa diubah — dijaga trigger, bukan penulisan ulang keempat

`ubah_nota_terima` sudah ditulis ulang tiga kali (`0084` → `0118` → `0119`), dan tiap penulisan ulang berisiko menghilangkan penjagaan versi sebelumnya diam-diam. Trigger pada `goods_receipt_items` menutup jalur tabel langsung juga. Yang dikunci hanya **nilainya**; menambahkan foto ke nota lunas tetap boleh, karena itu tidak mengubah satu angka pun.

### Dua sabotase yang lolos karena sabotasenya yang lemah

`String.replace` dengan string hanya mengganti kemunculan **pertama**, jadi dua sabotase menyisakan nama yang dicari auditnya di tempat lain dalam file yang sama. Keduanya terlihat seperti audit yang lemah padahal yang lemah adalah sabotasenya. Sekarang polanya regex global.

Dan satu tes yang lulus karena alasan yang salah: pemeriksaan "pembayaran lintas outlet ditolak" memakai user yang **tidak berhak** di outlet kedua, jadi penolakannya datang dari pemeriksaan wewenang dan sabotase yang membuang pemeriksaan lintas-outlet lolos utuh. Sekarang pembayarnya berhak di kedua outlet, dan tesnya juga membuktikan ia memang berhasil kalau dipisah.

- [x] **Status bayar nota & hutang supplier** (`0122`) — Tunai/Tempo saat menerima, tab Hutang Supplier per supplier, pelunasan gabungan dengan satu entri kas, pembatalan lewat entri balik

## Satu label yang salah, dan angkanya lima ribu kali lipat

> "harga yang diinput di nota itu bukan harga satuan melainkan harga beli, contoh: beras, qty 5000 gr, harga 180.000, maka yang dimaksud adalah harga 5000 gr itu 180.000 bukan harga per gram nya 180.000"

Kotaknya berlabel **"harga/gr"** dan disimpan sebagai `unit_cost`. Orang yang memegang nota supplier membaca satu angka di kertas itu — Rp180.000 — lalu mengetiknya. Itu perilaku yang wajar; **labelnya** yang menuntut pembagian yang tidak pernah diminta siapa pun.

```
benar : 5.000 gr seharga  180.000        -> Rp36 / gram
salah : 5.000 gr × 180.000 = 900.000.000
```

Dan tidak ada satu pun error di sepanjang jalan itu: notanya tersimpan, biaya rata-rata bahannya terisi, HPP menunya ikut terhitung, dan seluruh angkanya terlihat seperti angka. Kodenya tidak pernah salah — auditnya sekarang menolak label per-satuan kembali muncul, karena label itulah seluruh sebabnya.

`0123` menyimpan **keduanya**: `line_total` (angka yang diketik, harus sama persis dengan kertas notanya) dan `unit_cost` (turunannya, tetap satu-satunya yang dibaca `biaya_rata_bahan`). Menyimpan `unit_cost` saja lalu mengalikannya kembali tidak cukup: 175.000 untuk 3.000 gram adalah 58,3333… per gram, dan 3.000 × 58,3333… bukan 175.000. Selisihnya recehan, tapi ia muncul di **nominal kas** — dan angka kas yang tidak bisa dicocokkan dengan kertas notanya adalah persis hal yang membuat orang berhenti mempercayai laporannya.

### Dua sabotase lolos karena tesnya membuang presisi lebih dulu

Sabotase yang mengembalikan rumus `qty * unit_cost` **lolos** dari tes. Dua sebab, dan keduanya milik tesnya:

1. Data ujinya memakai 180.000 / 5.000 = 36 **tepat**, jadi `qty * unit_cost` kebetulan sama persis dengan `line_total`.
2. Untuk data yang tidak habis dibagi, tesnya membaca `Number(entri.amount)` — dan JavaScript membulatkan −264.999,99999999999999999 jadi −265.000.

Tes yang memeriksa presisi tidak boleh membuang presisinya lebih dulu. Perbandingannya sekarang dikerjakan Postgres dengan `numeric` penuh.

### Penulisan ulang KEEMPAT `ubah_nota_terima`

`0084` → `0118` → `0119` → `0123`. Risiko terbesarnya bukan bug baru melainkan penjagaan lama yang hilang tanpa suara, jadi tesnya menguji ulang ketiganya di rantai yang memuat `0123`: penyelarasan `unit_cost` ke `stock_movements` (`0118`), aturan "NULL = jangan sentuh" untuk keempat kolom kepala nota (`0119`), dan pembatalan barang yang hilang dari daftar (`0084`). Empat sabotase membuang penjagaan itu satu per satu; keempatnya merah.

- [x] **Harga di nota = harga beli baris** (`0123`) — angka yang diketik disimpan apa adanya, harga per satuan jadi turunannya; bentuk lama tetap diterima untuk PWA yang belum memperbarui diri

### Menggeser data lama — satu-satunya fungsi yang menulis ulang angka uang

`0123` sengaja tidak menebak data lama: tidak ada apa pun di dalam `unit_cost = 9000` yang membedakan "Rp9.000 per gram" dari "Rp9.000 untuk seluruh barisnya". Lalu orang yang menginputnya sendiri yang menyatakannya — *"wortel itu harga beli 9000 diinput oleh user"* — dan layarnya menunjukkan satu nota berisi tiga sayur berjumlah **Rp84.260.000**.

`0124` menggesernya:

```
line_total := unit_cost lama          (angka yang diketik orang)
unit_cost  := unit_cost lama / qty
```

Keduanya di **satu** pernyataan `update`. Di SQL seluruh sisi kanan memakai nilai lama barisnya, jadi tidak ada urutan yang bisa salah; dua pernyataan terpisah akan membaca `unit_cost` yang sudah berubah dan membaginya untuk kedua kalinya.

Tiga hal membuatnya aman dipakai, dan ketiganya tak terlihat dari layar kalau hilang: **hanya nota yang disebut** (nota yang harganya sudah benar akan rusak kalau ikut digeser), **sekali saja** (`harga_digeser_at`), dan **`stock_movements` ikut** — itu satu-satunya sumber biaya rata-rata bahan, jadi tanpa itu layar nota benar sementara laporan biayanya tetap puluhan juta.

Tidak ada tombol "geser semua tanpa melihat". Dialognya menampilkan **total sekarang** dan **total sesudahnya** untuk tiap nota, dan `total_jika_digeser` dihitung server di view yang sama — kalau klien menghitungnya sendiri, yang dilihat orang sebelum menekan tombol bisa berbeda dari yang terjadi.

Satu sabotase lolos dengan jujur: membuang pemeriksaan "nota lunas" **tetap** ditolak, oleh trigger `trg_tolak_ubah_nota_lunas` dari `0122`. Yang benar-benar milik `0124` adalah **sebabnya** — "nominal kasnya dihitung dari harga yang lama" — jadi itu yang diuji, bukan penolakannya.

- [x] **Geser harga nota lama ke harga beli** (`0124`) — per nota, dengan pratinjau sebelum/sesudah, sekali saja, dan biaya rata-rata ikut terkoreksi

## Batas tanpa pintu

> "di tab nota terakhir mitra plastik tidak ada, sedangkan di tab hutang supplier ada"

Riwayat nota menampilkan **15 baris teratas** dan berhenti di situ. Nota tanggal 1 September ada di database, muncul di tab Hutang Supplier lengkap dengan "6 barang belum berharga" — dan tombol Edit-nya tidak bisa dicapai dari mana pun. Harganya tidak bisa diisi, dan yang terbaca di layar cuma *"notanya tidak ada"*.

Batas 15 baris itu sendiri masuk akal: daftar ratusan baris di HP tidak berguna. Yang tidak boleh adalah **batas tanpa pintu**. Sekarang ada kotak cari (nomor / supplier / tanggal) dan tombol "Muat … nota lagi", dan auditnya menuntut keduanya ada selama daftarnya masih dipotong.

Dua hal lain yang datang dari laporan yang sama:

- **Isi harga langsung dari tab Hutang Supplier.** Di situlah nota tanpa harga justru terlihat; memaksa orangnya pindah tab lalu mencari nomor yang sama adalah pekerjaan yang tidak perlu ada — apalagi ketika daftar di tab sebelah memotongnya.
- **`set_jatuh_tempo_nota` tidak punya satu pun pemanggil di layar.** Ada di database sejak `0122`, dan nota yang terlanjur disimpan sebagai tempo tidak bisa diperbaiki dari mana pun. Tombol **Tunai/Tempo** sekarang ada di kedua tab. Arah sebaliknya tetap lewat "Batalkan pembayaran", karena itu menyentuh buku kas dan tidak boleh disamarkan sebagai penyuntingan biasa.

Dan satu papercut yang terlihat di tangkapan layarnya: **"Mitra Plastik" dan "Mitra plastik" tampil sebagai dua supplier** dengan dua total terpisah. Orang yang menagih membawa angka yang kurang, tanpa satu pun tanda bahwa sisanya ada beberapa kartu di bawah. Pengelompokannya sekarang mengabaikan huruf besar-kecil; ejaan yang ditampilkan yang pertama ditemui.

- [x] **Daftar nota bisa dicari & dimuat lebih banyak**, harga bisa diisi dari tab hutang, cara bayar bisa diubah setelah tersimpan, dan supplier beda ejaan tidak lagi terpecah

## Satu `undefined`, dan yang dipanggil jadi fungsi lain

> "Could not find the function public.ubah_nota_terima(p_id, p_invoice_no, p_items, p_notes, p_receipt_date, p_supplier) in the schema cache"

Tujuh argumen tertulis di kode; **enam** yang sampai. Penyebabnya satu baris:

```js
p_photo_path: photoPath      // undefined saat pemanggil tidak menyebut foto
```

`JSON.stringify` **membuang** kunci bernilai `undefined` — tanpa peringatan, tanpa error, tanpa jejak di sisi klien. Dan PostgREST memilih fungsi berdasarkan **himpunan nama argumen** yang diterimanya. Jadi satu `undefined` tidak berarti "argumen ini NULL"; ia berarti *"panggil fungsi lain"*.

Yang terjadi di sini adalah bentuk yang keras: tidak ada `ubah_nota_terima` berargumen enam, jadi galatnya menyebut fungsi yang tidak pernah ada dan tidak menyinggung sama sekali bahwa masalahnya satu kunci hilang di klien. Bentuk yang lebih buruk tinggal menunggu: kalau fungsi berargumen-kurang itu **kebetulan ada** — versi lama yang belum di-drop, atau yang parameternya ber-`DEFAULT` — panggilannya **berhasil**, mengerjakan hal yang berbeda, dan tidak ada satu pun error.

Yang pahit: komentar panjang tepat di atas baris itu ditulis khusus tentang `?? null` dan bahaya field yang tidak disebut — untuk `p_supplier`, `p_invoice_no`, dan `p_notes`. Ketiganya selamat. **Fotonya, yang jadi contoh di komentar itu, yang terlewat.**

### Kenapa auditnya tidak menyeluruh

Menuntut `?? null` pada setiap argumen RPC menyentuh **141 tempat** di repo ini, hampir semuanya id wajib yang tidak pernah `undefined`. Aturan sebising itu akan diabaikan, dan aturan yang diabaikan lebih buruk daripada tidak ada.

Jadi penjagaannya di `js/core/rpc-args.js` — `argumenRpc()` mengubah `undefined` jadi `null` di satu tempat — dan tesnya menirukan perjalanan yang sesungguhnya (`JSON.parse(JSON.stringify(...))`), termasuk satu pemeriksaan yang membuktikan bahwa tanpa penjagaan itu kuncinya **memang** hilang. Auditnya menuntut kedua RPC nota memakainya, dan `?? null` tetap ada sebagai lapis kedua: `argumenRpc` menjaga **bentuknya**, `?? null` menjaga **artinya** tetap "jangan sentuh" alih-alih string kosong yang berarti "hapus".

- [x] **Argumen RPC tidak bisa hilang di jalan** — `argumenRpc()`, diuji lewat `JSON.stringify` yang sesungguhnya

## Nota yang dibayar Pusat

> "bisakah, selain diambil dari kas outlet dia diambil dari Pusat, jadi ini dibayar oleh pusat tanpa berpengaruh ke kas manapun"

Sampai `0125`, melunasi nota **selalu** membuat satu entri kas keluar. Untuk tagihan yang dibayar kantor pusat lewat transfer bank, entri itu salah dua kali: kas pemegang berkurang padahal uangnya tidak pernah ada di tangannya, dan orang yang menghitung uang fisik di outlet menemukan selisih yang tidak pernah terjadi.

Sekarang `bayar_nota` punya **sumber**: `kas` atau `pusat`. Sumber `pusat` menandai lunas tanpa satu baris pun di `cash_entries`.

### Konsekuensinya dikatakan, bukan disembunyikan

Pembayaran Pusat tidak meninggalkan jejak di buku kas. Itu memang yang diminta, dan akibatnya nyata: **"berapa total uang keluar untuk supplier bulan ini" berhenti bisa dijawab dari buku kas saja.** Jawabannya harus dibaca dari nota. Kalimat itu ada di layar — di dialog, di tab hutang, dan di konfirmasinya — dan auditnya menuntut kalimat itu tetap ada.

Karena itu pula sumbernya **disimpan**, bukan dibiarkan sebagai "lunas tanpa entri kas". Tanpa `payment_source`, nota bertotal nol (barang sampel) dan tagihan Rp300.000 yang dibayar kantor pusat terlihat persis sama: dua hal yang sangat berbeda, satu tampilan.

Alternatif yang **tidak** dipilih: membuat kantong "Kas Pusat". Bukunya jadi konsisten, tapi saldonya minus terus-menerus dan ada orang yang harus merekonsiliasinya tiap bulan — pekerjaan baru yang tidak diminta siapa pun.

### Batas yang dilonggarkan, dan yang tidak

- **Lintas outlet: dilonggarkan.** Batas satu-outlet cuma punya satu sebab — `cash_entries.outlet_id` hanya satu nilai — dan pembayaran pusat tidak membuat entri kas. Menahannya di situ berarti melarang sesuatu tanpa alasan, sementara pusat justru biasanya melunasi satu supplier untuk beberapa outlet sekaligus.
- **Harga lengkap: tetap wajib.** Alasannya berbeda dari jalur kas. Di sana harga bolong membuat nominal yang keluar salah; di sini tidak ada nominal yang keluar sama sekali — tapi menandai lunas menghapus notanya dari daftar hutang, dan biayanya jadi tidak pernah tercatat. Hutangnya hilang dari layar tanpa pernah jadi angka.

### Dua tanda tangan, satu isi

`bayar_nota` 4-argumen dipertahankan sebagai pembungkus tipis yang meneruskan dengan sumber `kas`. Bukan demi kerapian: PostgREST memilih fungsi berdasarkan himpunan nama argumen, dan PWA di HP staff masih mengirim empat — menghapus yang lama membuat tombol Bayar mereka menjawab 42883. Isinya satu baris, jadi tidak ada dua perilaku yang bisa menyimpang diam-diam. Sabotase yang mengubah pembungkusnya jadi `'pusat'` ditangkap tesnya.

Dan di sisi klien, `bayarNota` mengirim `p_account: null` untuk pembayaran pusat — lewat `argumenRpc`, karena kunci yang hilang justru akan membuat PostgREST memilih pembungkus 4-argumen, yang artinya "bayar dari kas". Bug yang baru saja diperbaiki, tepat menunggu di jalur baru.

### Dua kotak untuk satu pertanyaan

Versi pertama memasang **dua** kotak: "Dibayar oleh" (kas / pusat), lalu "Bayar dari kas". Yang dilaporkan persis akibatnya — orang membuka daftar kasnya, mencari Pusat di situ, dan menyimpulkan fiturnya tidak ada. Pertanyaannya memang satu: *siapa yang membayar*. Jadi kotaknya juga satu, berisi seluruh kantong kas **plus "Pusat — tidak menyentuh kas"**.

Penandanya `'__pusat__'`, bukan string kosong: `formDialog` membaca nilai kosong sebagai "belum diisi" dan menolak pilihan yang sebenarnya sah — jebakan yang sudah menggigit pada `KAS_UTAMA` di layar Kas (`0063`).

Dan **Pusat dikeluarkan dari layar input nota.** Saat menyimpan hanya ada Tunai (selalu dari kas outlet) dan Tempo; siapa yang membayar baru ditentukan ketika notanya dilunasi. Keputusan yang diambil terlalu awal tidak punya tempat untuk diperbaiki kalau meleset — dan nota yang memang langsung dibayar pusat cukup disimpan sebagai Tempo lalu segera dilunasi atas nama Pusat.

Dialog cara-bayarnya juga berhenti memakai label **"Kalau Tunai, …"**. Kotak yang tampil tapi diabaikan dibaca orang sebagai kotak yang dipakai; yang tidak relevan sekarang disembunyikan.

- [x] **Nota bisa dilunasi Pusat** (`0125`) — tanpa menyentuh kas mana pun, boleh lintas outlet, dan sumbernya tercatat supaya bisa dibedakan dari nota bertotal nol
- [x] **Satu dropdown "Dibayar oleh"** — kantong kas + Pusat; Pusat tidak lagi muncul di layar input nota

## Rekap NBM kehilangan 31 Agustus — tiga sebab, satu gejala

> "ada case ab serpong salah jumlah, jadi staff filter tanggal 31 agus – 5 sept, tetapi yang muncul cuma tanggal 1 – 5 sept"

Satu layar, **tiga** cacat yang berdiri sendiri-sendiri. Ketiganya menghasilkan gejala yang sama persis: rekapnya tampil, totalnya terlihat wajar, dan sebagian orang tidak ada di sana.

### 1. Batas awal dan batas akhir memakai dua aturan berbeda

```js
dateFrom: new Date(from).toISOString()              // '2026-08-31'          -> UTC
dateTo:   new Date(to + 'T23:59:59').toISOString()  // '2026-09-05T23:59:59' -> LOKAL
```

`'YYYY-MM-DD'` polos dibaca sebagai **UTC**; begitu ada komponen jam, ia dibaca sebagai **waktu lokal**. Beda tata bahasa yang tidak akan pernah terlihat saat membaca kodenya. Akibatnya batas awal melompat ke **07:00 WIB**, dan setiap absensi sebelum jam itu di tanggal pertama lenyap.

Dan waktu lokal itu milik **browser**, bukan milik usahanya: admin yang laptopnya masih WITA melihat rentang yang berbeda dari rekannya untuk filter yang sama. `isoFrom`/`isoTo` sekarang memasang `+07:00` eksplisit, dan tesnya lulus di bawah `TZ=Asia/Makassar` maupun `TZ=America/New_York`.

### 2. Basis NBM disaring tanpa fallback yang dijanjikan skemanya

Migration `0011` menyatakannya hitam di atas putih: *"Nullable: baris lama / fallback → pakai lokasi fisik."* Fungsi SQL `0074` dan `0106` memakai `coalesce(...)`. Layar rekapnya memakai `r.nbm_outlet_id ?? r.outlet_id` **saat menghitung**.

Querynya tidak. Ia memakai `eq('nbm_business_unit_id', …)` polos — jadi layarnya menghitung fallback untuk baris yang tidak pernah sampai kepadanya. Yang menyakitkan: `report.service.js` sudah memakai bentuk `.or(...)` yang benar untuk pertanyaan yang **persis sama**. Dua layar, satu aturan, dua jawaban.

### 3. `.limit(500)` tanpa paginasi, diurutkan menurun

Yang terpotong justru bagian **tertua** dari rentangnya — tepat bagian yang paling mungkin sedang dicari orang. Dan potongan itu bukan error: jawabannya sukses, cuma kurang.

### Auditnya menemukan enam kejadian lain

Aturan barunya bukan "`.limit()` dilarang" — `.limit(20)` untuk "aktivitas terbaru" adalah batas yang **dimaksud**. Yang dilarang: `.limit(N ≥ 100)` pada query yang **juga menyaring rentang tanggal**. Begitu dipasang, ia langsung menunjuk **enam** tempat lain dengan cacat yang sama: ringkasan Owner, mutasi kas admin, riwayat kiriman (×2), mutasi stok, rekap presensi admin, dan rekap kebersihan. Semuanya sekarang lewat `ambilSemua`.

### Dan tiga kali audit itu salah tentang dirinya sendiri

- **Menuduh yang benar.** Aturan pertama menandai setiap `new Date(x).toISOString()` — termasuk enam tempat yang justru benar, karena mengubah sebuah *instant* memang begitu caranya. Dipersempit ke bentuk yang berbahaya: ketika yang masuk adalah tanggal **tanpa jam**.
- **Membaca komentar sebagai kode.** Ia menuduh `attendance.service.js` memakai `.limit(500)` — yang ditemukannya adalah komentar yang menjelaskan kenapa `.limit(500)` sudah dibuang. Kelemahan yang berulang di repo ini, dan komentarnya sekarang dibuang dulu.
- **Membuang pengecualiannya sendiri.** Begitu komentar dibersihkan, delapan pengecualian `baris-terbatas:` ikut hangus — pengecualiannya memang ditulis di komentar. Polanya dicari di teks bersih, pengecualiannya dibaca dari teks mentah.

Satu sabotase juga sempat "tertangkap" karena auditnya **belum ada** — `node` gagal, dan skripnya membaca kegagalan itu sebagai keberhasilan. Auditnya lalu benar-benar ditulis.

- [x] **Rekap NBM menghitung seluruh rentangnya** — batas WIB simetris, fallback basis dihormati di query, dan tujuh daftar berentang tanggal berhenti dipotong diam-diam

## Sentul beli es batu, dibayar kas Central Kitchen

> "setiap outlet bisa memakai kas dari outlet lain … outlet sentul membeli ice batu, lalu memakai kas CK"

`0120` membuka kantong kas untuk staff outlet **yang disebut kantong itu**. Staff Sentul tidak punya cakupan di Central Kitchen, jadi Kas CK tidak pernah muncul di daftarnya — dan kalaupun muncul, `boleh_membebani_kas` akan menolaknya. Yang tampil di layar: *"tidak ada kas yang bisa kamu bebani"*.

`0126` mengganti satu kata: `has_outlet_scope` → **`has_bu_scope`**. Sentul dan Central Kitchen adalah outlet BU yang sama, jadi keduanya saling menjangkau.

### Dua batas yang tetap berdiri

- **Kantong tanpa outlet tetap pribadi.** Itu janji `0120`, dan orang yang memakainya sebagai dompet sendiri tidak boleh mendapati saldonya berkurang karena keputusan yang tidak pernah ia ambil. Sabotase yang mencabutnya lewat pintu belakang ditangkap tesnya.
- **BU lain tetap ditolak.** Kas antar-BU menyangkut siapa menanggung biaya siapa antar badan usaha; jawabannya bukan "siapa saja yang kebetulan punya cakupan".

### Biayanya tidak ikut berpindah

Es batunya masuk stok Sentul, jadi bebannya **Sentul**. Yang berpindah cuma uangnya, dari kantong CK. Itu sudah bentuknya sejak awal — `bayar_nota` dan `catat_kas_di` mengambil `outlet_id` entri kas dari **notanya**, bukan dari kantongnya. Tidak ada satu baris pun di `0126` yang menyentuhnya, dan itu dicatat justru supaya tidak ada yang "merapikannya" nanti dengan mengikutkan outlet kantong.

### Harganya, dikatakan terus terang

Sesudah ini siapa pun yang bertugas di BU ini bisa mengurangi kas siapa pun yang kantongnya diberi outlet. Pemegangnya tetap yang menanggung selisih kalau uang fisiknya tidak cocok. Yang menahannya bukan izin melainkan **jejak**: tiap entri mencatat `created_by`, dan layar Kas menandai kantong yang terbuka. Labelnya pun berubah jadi *kantong — outlet — pemegang*, supaya terbaca **sebelum** tombolnya ditekan, bukan sesudah saldonya turun.

Satu sabotase lolos dengan jujur: `outlet_id is not null` di dalam kebijakan **baca** ternyata bukan penjaga — untuk kantong tanpa outlet, sub-query BU-nya menghasilkan NULL dan `has_bu_scope(uid, NULL)` sudah false dengan sendirinya. Ia dipertahankan sebagai pertahanan berlapis, dan sabotasenya diganti dengan yang benar-benar menggigit.

- [x] **Kas bisa dipakai lintas outlet se-BU** (`0126`) — kantong pribadi tetap tertutup, BU lain tetap ditolak, dan beban biayanya tetap ikut outlet yang menerima barangnya

## Satu baris cakupan, dan seluruh sesi salah tempat

> "modul produksi apakah hilang dari staff app central kitchen ya?"

Tidak hilang. Yang terjadi jauh lebih luas, dan modul Produksi cuma gejalanya yang paling terlihat.

```js
const scopesInBu = context.scopes.filter((s) => s.business_unit_id === activeBuId);
const activeScope = scopesInBu.find((s) => s.is_primary) ?? scopesInBu[0] ?? context.scopes[0];
//                                                                          ^^^^^^^^^^^^^^^^^^
```

Super admin melihat **seluruh** BU di pemilih atas — termasuk BU yang ia tidak punya baris cakupannya. Untuk BU seperti itu `scopesInBu` kosong, dan sesinya jatuh ke `context.scopes[0]`: cakupan milik **BU yang lain**.

Akun dengan satu cakupan **"Admin Divisi / Admin"** yang membuka **"Awal Bermula Cafe"** mendapat `outletId` = outlet Admin Divisi. Sesudah itu:

- **Produksi hilang** — outlet itu bukan central kitchen;
- **"tidak ada kas yang bisa kamu bebani"** — kantong dicari di outlet BU lain;
- **nota tersimpan di outlet BU lain**, lalu tidak muncul di riwayat karena riwayatnya menyaring BU yang sedang dibuka.

Tiga keluhan terpisah selama sesi ini, satu sebab. Dan tidak satu pun menghasilkan error — yang terlihat cuma modul yang hilang dan daftar yang kosong, dan itu terbaca sebagai aplikasi yang rusak.

### Yang diubah

Aturannya pindah ke `js/core/outlet-aktif.js` — murni, tanpa DOM, diuji tanpa browser. Outlet aktif **harus** milik BU yang sedang dibuka; kalau tidak ada yang cocok jawabannya `null`, bukan meminjam outlet BU lain.

Tiga hal yang menyertainya:

- **Pemilih outlet di header.** Sebelumnya tidak ada sama sekali — outlet ditentukan diam-diam oleh baris cakupan mana yang kebetulan pertama, dan orang yang bertugas di dua outlet tidak punya jalan berpindah. Muncul hanya kalau memang ada yang bisa dipilih; staff satu outlet tidak melihat perubahan apa pun.
- **Diingat per BU.** Satu kunci `localStorage` bersama akan membawa outlet BU sebelumnya ke BU berikutnya — bug yang sama, cuma lewat pintu lain. Dan pilihan tersimpan diabaikan kalau outletnya sudah tidak boleh diakses: `localStorage` tidak boleh jadi izin yang hidup lebih lama daripada pemberiannya.
- **"Outlet belum dipilih" dikatakan.** Keadaan ini dulu tidak pernah ada karena selalu ada outlet yang dipinjam. Sekarang ia nyata, dan layarnya menyebutkannya — modul yang butuh outlet akan menyimpan ke tempat yang salah kalau dibiarkan diam.

Peran outlet juga dibaca dari daftar outlet yang boleh, **bukan** dari embed `scope.outlets` — embed itu bisa `null` karena RLS `outlets_select` untuk outlet BU lain, dan peran `null` diam-diam berarti "tampilkan semua modul".

Satu koreksi pada auditnya sendiri: aturan pertama menuduh `availableBUs[0]?.id ?? context.scopes[0].business_unit_id` — baris yang memilih **BU default** dan tidak meminjam outlet apa pun. Audit yang menuduh kode benar akan dimatikan orang, dan sesudahnya ia tidak menjaga apa pun.

- [x] **Staff App tidak lagi meminjam outlet BU lain** — pemilih outlet ada, diingat per BU, dan keadaan "belum dipilih" dinyatakan

## Berjaya Hub jadi input utama, ESB tinggal menerima berkasnya

> "saya ingin berjaya hub sebagai input utama, lalu menghasilkan template yang sesuai dengan esb, jadi admin portal tinggal download excel yang sesuai dengan template esb, dan upload saja di esb"

Template **ESB Simple Purchase**: satu sheet datar, header di **baris 1**, 25 kolom. `Sequence` mengelompokkan beberapa baris jadi satu dokumen pembelian; `Type` membedakan `Item` dari `Cost`. Berjaya Hub hanya mengirim `Item`.

### Arti `Price` dibuktikan masternya sendiri, bukan ditebak

```
Almond Slice   KG   qty 1000   Base Price 88.000
Almond Slice   GR   qty    1   Base Price     88
```

`Price` selalu per satuan yang ditulis di kolom `Unit` baris itu. Karena Berjaya Hub menyimpan stok & harga dalam satuan dasar, Qty dan Price berangkat apa adanya — tanpa pembagian, tanpa selisih recehan. Ada tes yang **secara eksplisit menolak** angka Rp180.000 untuk beras 5.000 gr; angka itu adalah harga baris, dan mengirimkannya menggandakan nilai pembelian 5.000 kali. Kesalahan yang persis sama sudah melahirkan `0123` dan `0124`.

### Yang belum terpetakan menahan notanya

Branch, Location, Payment Method, COA, satuan, dan nama item harus cocok dengan master **di dalam** ESB — sementara nama di Berjaya Hub diketik sendiri. Sel yang dikosongkan karena belum dipetakan akan ditolak ESB jauh belakangan, atau lebih buruk: diterima sebagai data baru yang salah.

Jadi nota yang salah satu nilainya belum punya padanan **tidak ikut terunduh**, dan muncul di daftar "belum terpetakan" lengkap dengan nomor notanya. Satu baris bermasalah menahan **seluruh** notanya: dokumen separuh jadi di ESB harus dihapus lalu diunggah ulang.

### Dua tabel, karena umurnya berbeda

`esb_master` adalah salinan daftar induk ESB, diisi dengan **mengunggah berkas ekspor ESB itu sendiri** — bukan diketik ulang. 279 nama produk yang diketik tangan pasti melahirkan salah ketik, dan salah ketik di sini tidak muncul sebagai error.

`esb_map` adalah keputusan manusia. Digabung jadi satu tabel, satu impor master akan menghapus pekerjaan pemetaan berhari-hari — ada tesnya.

### Tiga koreksi terhadap asumsi saya sendiri

- **Location bukan salinan Branch.** Versi pertama menyalinnya. Daftar yang diberikan membuktikan sebaliknya: `HEAD OFFICE` → `Central Kitchen`, dan `Awal Bermula Cafe & Eatery Serpong` → `Outlet Awal Bermula Coffee & Eatery Serpong`. Salinan itu akan mengisi dropdown dengan nama yang **tidak ada** di ESB, dan pilihannya tampil seperti pilihan yang sah.
- **Nama Branch Serpong** yang diberikan (`Awal Bermula Cafe Serpong`) tidak sama dengan masternya (`… & Eatery Serpong`). Yang dipakai yang dari master.
- **`audit-outlet-tulis` menolak layar ini** karena menerima daftar outlet tanpa menyebut penjaga wewenang. Benar: pemetaan berskala **BU** (`is_bu_admin`), dan tanpa `sayaAdminBu()` admin outlet akan melihat editor lengkap yang tiap perubahannya ditolak RLS.

Pencocokan otomatis hanya menerima nama yang **sama persis** sesudah huruf besar-kecil dan tanda baca diabaikan. Yang mirip tapi tidak sama sengaja dibiarkan — "Telur" ~ "Telur Puyuh" adalah tebakan, dan tebakan di sini jadi pembelian yang tercatat atas barang yang salah.

- [x] **Ekspor pembelian ke ESB** (`0127`) — impor daftar induk, pemetaan dengan pencocokan otomatis, pratinjau, unduh, dan penanda supaya tidak terunggah dua kali

## Dokumen ESB kedua: Simple Transfer dari modul Pengiriman

> "sekarang lanjut ke bagian lain, di esb namanya simple transfer di berjaya hub kita pakai modul pengiriman"

13 kolom, header di **baris 1**, dan **tanpa satu pun kolom harga** — transfer memindahkan barang, bukan uang. `Sequence` mengelompokkan beberapa baris jadi satu dokumen, sama seperti Simple Purchase.

### Tidak ada pemetaan baru, dan itu keputusan

Origin/Destination Branch & Location sumbernya sama-sama **nama outlet** — persis yang sudah dipetakan untuk Purchase. Unit dan Product Name juga. Satu-satunya kolom yang belum pernah dipakai adalah `Product Code`, dan itu sudah tersimpan di `esb_master.kode` sejak impor Master Product Data.

Memberi transfer jenis pemetaan sendiri akan membuat "AB Sentul" dipetakan **dua kali**, lalu suatu hari yang satu diperbarui dan yang lain tidak. Dua jawaban untuk satu pertanyaan tidak pernah terlihat salah di layar; ia cuma membuat dua berkas ESB tidak konsisten. Auditnya menolak `peta.origin` / `peta.destination` secara eksplisit.

### Yang dikirim adalah yang DITERIMA

Tiga keputusan yang saling menopang, semuanya dari pengguna:

| | Dipakai | Bukan |
|---|---|---|
| Qty | `received_qty` | `sent_qty` |
| Tanggal | `received_at` (WIB) | `created_at` / `sent_at` |
| Status | hanya `received` | `draft`, `sent`, `cancelled` |

CK mengirim 10 kg, yang sampai 9 kg: ESB harus mencatat **9**. Memakai `sent_qty` membuat stok tujuan di ESB lebih besar daripada isi raknya, dan selisih seperti itu tidak muncul sebagai error — ia ketahuan saat opname berminggu-minggu kemudian, ketika asalnya sudah tidak bisa dilacak.

Aturan "hanya yang sudah diterima" ditegakkan **dua kali dengan sengaja**: di query layar (menentukan apa yang terlihat) dan di `tandai_kiriman_esb` (menentukan apa yang boleh ditandai). Kalau suatu hari query layarnya berubah, database tetap menolak.

Baris yang `received_qty`-nya **nol** dibuang — barangnya memang tidak sampai. Baris yang `received_qty`-nya **belum terisi** justru menahan seluruh kirimannya: barangnya sampai tapi jumlahnya tidak pernah dicatat, dan mengirimnya sebagai nol membuat stok tujuan kurang tanpa ada yang menyadarinya.

### `tanggalWIB` — dan kenapa `slice(0, 10)` salah

`received_at` bertipe `timestamptz` dan datang dalam UTC. Penerimaan pukul 00:30 WIB tersimpan sebagai `…T17:30:00Z` **hari sebelumnya**; memotong sepuluh huruf pertama melaporkannya ke ESB pada tanggal kemarin. Tanggalnya tetap tanggal yang masuk akal, cuma salah satu hari — dan baru terlihat saat stok dua hari itu dibandingkan.

Kebalikannya juga dijaga: `receipt_date` di nota bertipe **DATE**, jadi `notaUntukEsb` justru **tidak boleh** memakai `isoFrom`/`isoTo` — offset WIB pada kolom DATE menggeser batasnya sehari. Dua kolom, dua tipe, dua aturan yang berlawanan; auditnya memeriksa keduanya.

### Kiriman yang sudah diekspor dikunci isinya

Trigger `trg_tolak_ubah_kiriman_terekspor` menolak insert/update/delete pada `dispatch_items` milik kiriman yang sudah bertanda. Tanpa itu, qty terima bisa dikoreksi **sesudah** berkasnya diunggah, dan ESB menyimpan angka yang berbeda dari Berjaya Hub selamanya — tanpa satu pun baris yang terlihat aneh di kedua sistem. Jalan keluarnya ada dan memang jalan yang benar: batalkan tandanya, perbaiki, unggah ulang.

### Sabotase yang menemukan lubang di tempat lain

Satu sabotase dilaporkan "lolos": penyaring `esb_exported_at` dibuang, audit tetap hijau. Sebabnya bukan auditnya lemah — `String.replace` mengganti kecocokan **pertama**, dan baris yang identik itu ada dua kali di berkas yang sama. Yang dirusak ternyata `notaUntukEsb`, sisi **Purchase**, yang saat itu tidak dijaga audit mana pun. Jadi yang ditemukan bukan sabotase yang salah sasaran, melainkan lubang yang sudah ada sejak `0127`. Auditnya sekarang menjaga kedua fungsi.

- [x] **Ekspor pengiriman ke ESB** (`0128`) — Simple Transfer dari modul Pengiriman, satu layar & satu pemetaan bersama Simple Purchase

## Desktop memakai layarnya, mobile tidak disentuh

> "tampilan dekstop saya ingin lebih lebar sesuai dengan layar, untuk memudahkan pengisian di dekstop … jangan ubah tampilan di ukuran mobile, karena sudah pas"

`.staff-main` terkunci **760px** sejak awal, dan puluhan kartu membawa `style="max-width:820px"` sendiri. Di layar 1920px, dua pertiga layarnya kosong sementara isian qty surat jalan berdesak di kolom sempit.

Perbaikannya satu blok di ujung `css/styles.css`, dan **seluruhnya** di dalam satu media query.

### Syarat medianya cerminan persis aturan mobile

| Desktop | Mobile yang sudah ada |
|---|---|
| `min-width: 769px` | `max-width: 768px` |
| `min-height: 501px` | `max-height: 500px` |

Tidak ada ukuran yang masuk keduanya, dan tidak ada yang tidak masuk salah satunya. Syarat **tinggi** yang paling mudah terlupa: HP yang diputar mendatar jadi ~800px lebar dan lolos `min-width: 769px` padahal tingginya cuma ~360px — persis kondisi yang sudah ditangani baris 420 sejak lama. Tanpa itu, "jangan ubah tampilan mobile" dilanggar justru di perangkat yang paling sering dipakai sambil berdiri.

`!important` diperlukan karena batas kartu menempel sebagai atribut `style`, dan atribut selalu menang atas stylesheet — pola yang sama sudah dipakai aturan mobile untuk arah sebaliknya.

### Empat hal yang sengaja TIDAK ikut melebar

Melebarkan semuanya akan memenuhi permintaan secara harfiah sambil merugikan yang memakainya:

- **Kotak isian tunggal** (dibatasi 520px). `.field input` lebarnya 100%; di kartu 1800px, kotak "Nomor nota" jadi sepanjang meja dan mata harus menyeberangi layar untuk memastikan apa yang baru diketik. Isian yang memang berjajar (`display:flex`) tidak dibatasi — di sana lebarnya sudah dibagi saudaranya sendiri.
- **Paragraf penjelasan.** Batas ~700px pada teks bukan sisa ruang, melainkan panjang baris yang masih nyaman dibaca.
- **Dialog** (`.modal-card`). Ia mengambang di atas halaman; selebar layar, ia berhenti terlihat sebagai dialog.
- **Tabel yang membawa batasnya sendiri** — Rekap Penjualan (560px), Jadwal Shift (640px), dan kanvas tanda tangan (520px). Tabel empat kolom yang direntangkan ke 1900px memisahkan nama menu dari angkanya selebar meja.

Yang melebar: wadah halaman, kartu isi, dan tabel di dalamnya yang memang `width: 100%` — Pengiriman, Bahan, Ekspor ESB, Kas, dan seluruh layar Admin Portal.

### Auditnya menjaga sisi yang tidak terlihat

CSS tidak punya "hanya desktop"; yang ada hanya syarat media, dan syarat yang meleset satu piksel akan diam-diam mengenai HP tanpa error apa pun. `audit-lebar-desktop.cjs` mengunci batas 769/501, menolak properti non-lebar masuk blok itu, dan menolak `max-width: none !important` yang berkeliaran di luar media query. Dua kali audit itu menuduh kode yang benar — `display:` yang ia temukan ada di dalam pemilih `[style*="display:flex"]`, dan `.modal-card` yang ia laporkan ada di komentar penjelasnya; keduanya diperbaiki, karena audit yang menuduh kode benar akan dimatikan orang.

- [x] **Lebar desktop mengikuti layar** — 12 sabotase, termasuk "syarat tinggi dilepas" dan "pelebaran bocor ke lingkup global"

## Satu bahan, satu baris

> "didalam satu nomor order, jangan ada bahan dengan nama yang sama … staff a order bahan a 100gr, jika staff b juga ingin order bahan a sebanyak 150gr, maka dia harus menambahkan bahan a menjadi 250gr"

Sejak `0110` order milik **outlet**, bukan pembuatnya: bar mengisi sirup, kitchen menambah daging, ke satu nomor order yang sama. Layar edit menampilkan isi yang sudah ada lalu menyediakan "+ Tambah Produk" — dan tidak ada apa pun yang menahan orang kedua memilih barang yang sudah dipesan orang pertama.

Hasilnya dua baris untuk satu barang. Tidak ada error, tidak ada peringatan, keduanya terlihat wajar. Yang menemukannya adalah staff CK yang menyiapkan barang sambil membaca daftar — dan pada saat itu ia harus menebak apakah 100 dan 150 berarti 250, atau salah satunya salah ketik.

### Dijumlahkan, tapi di depan mata

Penjumlahan senyap ditolak dengan sengaja: staff B yang mengetik 150 harus **melihat** angkanya jadi 250 sebelum menyimpan, kalau tidak ia akan mengira memesan 150. Jadi barisnya ditandai merah begitu produknya dipilih, kotak penjelasnya menyebut nama bahan dan jumlah gabungannya, dan ada tombol **Gabungkan** — sementara Simpan benar-benar ditolak selama masih kembar. Kotak merah yang tetap bisa dilewati Simpan bukan penjagaan, cuma hiasan.

Berlaku di **lima** pemilih produk: Order ke CK, Kirim ke Outlet, isi Draft Surat Jalan, nota supplier baru, dan edit nota.

### Dua lapis, karena PWA-nya bisa tertinggal versi

Aplikasi ini terpasang di HP staff dan versinya bisa tertinggal berhari-hari — penjagaan yang hanya ada di layar tidak berlaku untuk HP itu, dan justru HP itulah yang paling sering dipakai di lapangan. Jadi ada unique index di ketiga tabel. Tapi unique index sendirian menghasilkan `duplicate key value violates unique constraint gri_produk_uk` di layar staff outlet: kalimat yang tidak menyebut bahan mana. Maka triggernya yang bicara, dengan nama produknya.

### Harga separuh lebih berbahaya daripada harga kosong

Di nota, penggabungan menjumlahkan qty **dan** harga, jadi biaya per satuannya rata-rata tertimbang yang benar. Tapi kalau salah satu baris belum berharga — 100gr@Rp5.000 + 150gr@(kosong) — harganya **dikosongkan**, bukan diambil dari baris yang kebetulan berharga. Menjumlahkan begitu saja menghasilkan 250gr seharga Rp5.000: biaya per gram anjlok dari 50 ke 20, dan angka itu masuk ke rata-rata biaya bahan seolah-olah pembelian sungguhan. Harga kosong ditahan `0122` sebelum nota bisa dilunasi; harga yang salah tidak ditahan siapa pun.

### Yang paling berbahaya di migration ini bukan bahan kembarnya

Menggabungkan data lama harus **mematikan** `trg_tolak_ubah_nota_lunas` (0122) dan `trg_tolak_ubah_kiriman_terekspor` (0128) untuk sesaat. Lupa menyalakannya lagi berarti nota yang sudah lunas bisa diubah siapa pun, selamanya, tanpa satu pun layar yang menunjukkannya. Auditnya menghitung `disable` versus `enable` dan memeriksa bahwa penggabungannya berada **di antara** keduanya; dua sabotase khusus menguji persis kegagalan itu.

### Dua sabotase yang lolos, dan sebabnya sama

`String.replace` mengganti kecocokan **pertama**. `bacaRupiah(e.line_total)` dan `pf-gabung` masing-masing muncul dua kali di `item-picker.js`, jadi sabotasenya merusak yang satu sementara audit menemukan yang lain dan tetap hijau. Auditnya sekarang memeriksa tempat yang spesifik: `bacaRupiah` **di dalam `isiTerbaca`** (fungsi yang memberi makan penggabungan, bukan `getItems`), dan tombol Gabungkan pada **markup maupun handler**-nya.

- [x] **Satu bahan satu baris** (`0129`) — di order, surat jalan, dan nota; 22 sabotase tertangkap

## "No bucket" — migration yang berhenti di tengah, berbulan-bulan lalu

> "di terima dari supplier masih tidak bisa upload foto nota, keterangan no bucket"

Bucket `receipt-photos` memang tidak ada. Yang menarik bukan perbaikannya — itu sepele — melainkan **kenapa ia bisa hilang tanpa ada yang tahu**.

```
0084  baris  71   create policy gr_select on goods_receipts      ← tanpa drop
      baris 263   insert into storage.buckets ... receipt-photos ← di ujung
```

`create policy` tanpa `drop policy if exists` gagal kalau kebijakannya sudah ada. Begitu `0084` dijalankan untuk kedua kalinya — hal yang wajar setelah sesuatu di tengah gagal — ia berhenti di baris 71 dan **tidak pernah sampai ke baris 263**.

Bentuk kegagalannya yang paling mahal: **semuanya bekerja** kecuali satu tombol. Tabelnya ada, layarnya ada, nota bisa disimpan, harga tercatat. Tidak ada tes yang bisa menangkapnya, karena tidak ada satu baris kode pun yang salah. Yang salah adalah keadaan server, dan keadaan server tidak punya penjaga.

`test-migrasi-0130` **mereproduksi** rangkaian itu lebih dulu — jalankan sekali, bucket ada; hapus, jalankan lagi, berhenti di `create policy`, bucket tidak lahir — sebelum membuktikan bahwa `0130` memperbaikinya. Tanpa reproduksi itu, "0130 memperbaiki masalah" cuma klaim.

### Yang dijaga sekarang

`audit-bucket-storage.cjs` memastikan tiap `storage.from(...)` di `js/` punya bucket yang benar-benar dibuat migration — **termasuk yang namanya lewat konstanta**. Pencarian yang cuma melihat string literal melewatkan `nota.service.js`, yang memakai `from(BUCKET)`; justru bucket itulah yang hilang. Audit yang sama menuntut migration baru (≥ 0130) idempotent: `on conflict do nothing`, dan tiap `create policy` didahului `drop`.

Satu koreksi pada auditnya sendiri: versi pertama menuduh `urlSementara(bucket, path)` dan `unduhBytes(bucket, path)` di `dokumen.service.js` — penolong yang memang menerima bucket mana pun dari pemanggilnya. Aturannya sekarang membedakan **KONSTANTA** (huruf besar, wajib bisa ditelusuri) dari **parameter** (huruf kecil, ditentukan pemanggil).

### Pesan yang bisa ditindaklanjuti, dan nota yang tidak tersandera

"Bucket not found" adalah jawaban yang benar dan sama sekali tidak berguna bagi staff yang sedang memegang nota kertas di depan supplier. Sekarang tiap sebab terdengar berbeda — wadah belum ada, ditolak izin, foto kebesaran, jaringan putus — dan galat yang tidak dikenali tetap ditampilkan apa adanya, supaya sebab yang baru masih bisa dilacak.

Yang terpenting: kalau sebabnya **server belum siap**, layar menawarkan **"Simpan tanpa foto"**. Tidak ada satu pun tindakan di layar yang bisa memperbaiki bucket yang hilang, dan menahan notanya berarti orang di outlet tidak bisa mencatat apa pun sampai admin turun tangan. Angka notanya jauh lebih penting daripada fotonya; fotonya menyusul lewat "+ Foto".

- [x] **Bucket foto nota dipastikan ada** (`0130`) — plus audit yang menjaga seluruh bucket; 14 sabotase tertangkap

## Salah input nota: satu aturan, tiga akibat

> "sediakan aksi untuk hapus juga di terima dari supplier ini, jadi saat dihapus maka juga berpengaruh kepada stock … di aksi edit juga bisa mengubah tanggal dan isi nota walaupun sudah lunas … atau bagaimana skema menurutmu yang simpel"

Skemanya satu kalimat: **nota tidak pernah dihapus — ia dibatalkan atau diperbaiki, dan tiap perubahan menarik stok, kas, dan jejaknya ikut serta.**

Tiga akibat yang harus selalu bergerak bersama, karena yang tertinggal tidak akan pernah mengeluh:

| | Caranya | Kalau tertinggal |
|---|---|---|
| **Stok** | pergerakan penyeimbang (mekanisme 0084) | barang hantu di gudang |
| **Kas** | entri penyesuaian sebesar selisihnya | kas dan nota bercerita berbeda |
| **Jejak** | siapa, kapan, **alasan wajib** | pembatalan tidak bisa dibedakan dari kesalahan sistem |

### Hapus = batalkan, dan itu keputusan

Nomor nota berurutan. Nota yang dibuang meninggalkan lompatan yang tidak bisa dijelaskan siapa pun enam bulan kemudian — dan pergerakan stok penyeimbangnya menunjuk ke nota yang sudah tidak ada, jadi "stok ini asalnya dari mana" berhenti bisa dijawab. Nota batal tetap tampil di riwayat, dicoret dan diredupkan, tanpa tombol aksi. Disembunyikan pun berbahaya: staff yang tidak menemukannya akan menginput ulang, sementara stoknya sudah ditarik.

### Nota lunas bisa diperbaiki — tapi hanya lewat satu pintu

`ubah_nota_terima` sudah ditulis ulang **empat kali** (0084 → 0118 → 0119 → 0123), dan 0122 sudah menuliskan kekhawatiran bahwa tiap penulisan ulang bisa menghilangkan penjagaan versi sebelumnya. Jadi fungsi itu tidak disentuh. `koreksi_nota` membungkusnya: baca total sebelum, panggil, baca total sesudah, sesuaikan kas.

Kunci "nota lunas" **dibuka**, bukan dihapus — lewat penanda sesi yang hanya dipasang `koreksi_nota`. PWA lama di HP staff yang memanggil `ubah_nota_terima` langsung tetap tertahan seperti sebelumnya. Kalau tidak, HP itu bisa mengubah nilai nota lunas tanpa kas bergerak sama sekali, dan itu jauh lebih buruk daripada tidak bisa mengedit.

Selisihnya **disebut angkanya** di toast: "Kas keluar tambahan Rp3.000" atau "Rp6.000 dikembalikan ke kas". "Nota diperbarui" saja memaksa orang membuka buku kas untuk tahu apa yang terjadi pada uangnya.

### Enam sabotase yang lolos, dan dua di antaranya jujur

Empat temuan pertama audit ini adalah audit yang menuduh kode benar — hitungan kemunculan `esb_exported_at` yang buta pada variabel, regex `rpc('...')` yang tidak menoleransi baris menurun, pemeriksaan tombol Edit yang polanya masih ada tapi artinya berubah, dan jendela pencarian yang berhenti tepat sebelum baris yang dicari. Semuanya diperbaiki, bukan dilonggarkan.

Dua sabotase yang lolos ternyata **benar-benar tidak bisa ditangkap tes**, dan itu dikatakan apa adanya di berkasnya:

- Penjaga `'pusat'` dan `'belum lunas'` di `sesuaikan_kas_nota` tidak menahan apa pun sendirian — keduanya tidak punya `payment_entry_id`, jadi pencarian entri aslinya yang menahan. Sabotasenya diganti: yang dicabut sekarang **seluruh rantainya**, dan tesnya membuktikan rantai itu load-bearing.
- `set_config(..., true)` berlaku sampai transaksinya selesai, dan tiap RPC adalah satu transaksi — jadi kuncinya menutup sendiri walau penutupan eksplisitnya dicabut. Penjagaannya dipindah ke audit, yang menghitung buka-versus-tutup.

Dan satu jebakan lama menggigit untuk ketiga kalinya: `String.replace` mengganti kecocokan **pertama**, dan `${danger ? 'btn-danger' : 'primary'}` ada dua kali di `ui.js`.

### `formDialog` akhirnya mengenal `danger`

Dialog pembatalan butuh isian (alasan wajib), jadi `confirmDialog` tidak bisa dipakai. Mengirim `danger: true` ke `formDialog` akan **diabaikan diam-diam** — persis bentuk kegagalan yang pernah menghapus kolom pemegang kas dari sebuah dialog tanpa satu pun tanda. Opsinya ditambahkan sungguhan, dan auditnya menjaga bahwa ia dipakai, bukan cuma diterima.

- [x] **Batal & koreksi nota** (`0131`) — stok ditarik, kas menyesuaikan, alasan wajib; 24 sabotase tertangkap

## "Outlet tidak pesan" versus "CK tidak kirim"

> "barang yang diorder tetapi tidak dikirim karena kosong di CK, tetap munculkan berapa order nya tetapi jumlah dikirim nya 0, ini untuk mengecek apakah outlet order barang itu atau CK yang tidak mengirimnya, jadi tidak ada saling menyalahkan"

Tiga permintaan yang datang bersamaan, dan ketiganya berasal dari **satu baris kode** di `0103`:

```sql
if v_pid is null or v_qty is null or v_qty <= 0 then continue; end if;
```

Baris ber-qty nol **dibuang**. Barang yang diorder tapi tidak dikirim bukan tercatat sebagai nol — ia lenyap, seolah-olah tidak pernah diminta. Di lapangan itu berubah jadi pertanyaan yang tidak bisa dijawab siapa pun: outlet yakin sudah memesan, CK yakin tidak ada di daftar, dan tidak ada satu pun dokumen yang menengahi.

Sesudah `0132`, **nol adalah jawaban, bukan ketiadaan**. "Diminta 10, dikirim 0, keterangan: stok CK habis" adalah tiga fakta yang menutup perdebatan itu — dan ketiganya muncul di layar CK, di layar outlet saat menerima, dan **di surat jalan yang dicetak**. Perselisihannya terjadi saat barang diserahkan; kalau kertasnya tidak memuat jawabannya, layar yang memuatnya tidak menolong siapa pun yang sedang berdiri di depan mobil.

### Kotak "Dikirim" sengaja kosong

> "ternyata di lapangan ada miss apabila stock muncul di textbox sesuai dengan jumlah order yang diminta outlet"

Kotak yang sudah berisi angka masuk akal tidak menuntut siapa pun memeriksanya — dan baris yang terlewat tetap berangkat sebagai angka yang **terlihat sengaja**. Sekarang kotaknya kosong, kosong dihitung 0, dan jumlah yang diminta tetap terbaca di kolom sebelahnya serta di tooltip kotaknya. Yang hilang cuma otomatisnya.

Kalau tidak ada satu pun yang bisa dikirim, layarnya menolak menerbitkan surat jalan dan mengarahkan ke **Tolak Order** beserta alasan — surat jalan bernilai nol tetap harus diterima outlet, dicetak, dan diarsipkan.

### Keterangan: pengirim menulis, penerima melengkapi

Outlet hanya bisa mengisi keterangan yang **masih kosong**. Keterangan dari CK adalah keterangan pengirim, dan penerima yang menimpanya menghapus tulisan orang lain tanpa ada yang tahu. Yang sudah terisi ditampilkan sebagai teks, bukan kotak isian — larangannya terlihat, bukan cuma ditegakkan server.

### Dua jebakan yang tertangkap tesnya sendiri

- **Batasan lama tidak jadi tercabut.** Migration-nya mencari constraint lewat teks `'> 0'`, padahal Postgres menyimpannya sebagai `CHECK ((sent_qty > (0)::numeric))`. Pencariannya tidak menemukan apa pun, migration lolos "berhasil" tanpa melakukan apa-apa, dan baris nol pertama ditolak database. Tesnya menirukan batasan produksi apa adanya, jadi ini ketahuan sebelum menyentuh server.
- **Menyunting draft menghapus dua kolom barunya.** `ubah_draft_kiriman` mengganti isi draft seutuhnya, dan PWA lama di HP staff hanya mengirim `{product_id, qty}` — satu kali "Simpan perubahan" dari HP itu akan menghapus seluruh keterangan dan jejak jumlah yang diminta. Nilai lamanya kini diselamatkan ke jsonb sebelum barisnya dihapus.

Satu sabotase lolos dan menemukan audit yang buta: mencari nama kelas `kirim-nol` tetap hijau walau sorotannya dipaksa mati, karena teksnya ada di dalam ternary. Auditnya sekarang memeriksa bahwa kelasnya **dihitung** dari `sent_qty`.

- [x] **Kiriman nol & keterangan** (`0132`) — di layar CK, layar outlet, dan surat jalan cetak; 22 sabotase tertangkap

## Cari nama bahan di dalam satu dokumen

> "berikan filter nama bahan juga di order yang masuk dan draft surat jalan … di sisi outlet terima barang juga berikan filter nama bahan juga"

Satu order dari outlet bisa berisi tiga puluh baris. Staff CK memegang satu karung dan harus menemukan barisnya di antara semuanya, di layar HP, sambil berdiri di depan rak. Kotak pencarian sekarang ada di tiga tempat: **Order Masuk**, **Draft Surat Jalan**, dan **Terima kiriman** di sisi outlet. Tanpa migration — seluruhnya di layar.

### Yang paling berbahaya di fitur ini bukan pencariannya

Baris di ketiga layar itu memuat kotak isian yang sudah diketik orang — jumlah kirim, jumlah terima, keterangan. Menyaring dengan **menggambar ulang** tabel berisi baris yang cocok saja akan menghapus angka yang sudah diketik untuk baris lain, dan — jauh lebih buruk — membuat baris yang tidak terlihat **tidak ikut terkirim ke server**, karena `querySelectorAll` hanya menemukan yang ada di DOM.

Itu persis kegagalan yang baru saja diperbaiki `0132`: barang yang lenyap dari surat jalan tanpa satu pun error. Menyaring dengan menggambar ulang akan menghidupkannya kembali lewat pintu yang tidak akan dicurigai siapa pun — fitur pencarian.

Jadi aturannya satu, dan seluruh `saring-tabel.js` ada demi menegakkannya: **menyembunyikan (`hidden`), tidak pernah membuang.** Auditnya menolak `remove()`, `innerHTML =`, dan `replaceChildren()` di berkas itu.

### Tiga keputusan kecil yang menentukan rasanya

- **Cocok per KATA, bukan satu potongan.** Orang mengetik "crispy cireng" untuk "BAHAN CIRENG CRISPY", dan pencocokan sebagai satu string tidak akan pernah menemukannya.
- **Kata kunci kosong = semua cocok.** Itu keadaan awal tiap layar, bukan kasus pinggiran — kalau kosong dianggap "tidak cocok", seluruh tabel menghilang begitu layarnya dibuka.
- **Keadaan nol hasil DIKATAKAN.** "Tidak ada bahan yang cocok — 30 bahan lainnya disembunyikan, bukan hilang." Tabel yang tiba-tiba kosong terbaca seperti datanya lenyap, dan orang yang menyimpulkan begitu akan menutup layarnya lalu mengetik ulang ordernya.

Di picker draft, baris yang produknya **belum dipilih** selalu terlihat — kalau ikut tersembunyi, "+ Tambah Produk" terasa tidak melakukan apa pun selama pencarian aktif.

Satu koreksi pada auditnya sendiri: versi pertama menuntut `terapkanSaringan()` dipanggil tiga kali, angka yang saya karang dari salah hitung — ia menuduh kode yang sudah lengkap. Sekarang diperiksa per tempat: `renderRows` dan `addRow`.

- [x] **Cari nama bahan** — di Order Masuk, Draft SJ, dan Terima kiriman; 17 sabotase tertangkap

## Salah kirim: Serpong harusnya retur ke CK, malah ke Hampton

> "cek di modul pengiriman fitur transfer antar outlet / retur ke CK, apakah sudah ada koneksi ke outlet atau ck di kiriman masuk? … lalu berikan solusi bila outlet salah kirim"

**Pertanyaan pertama: sudah terkoneksi.** `listIncomingDispatches` menyaring hanya dengan `to_outlet_id` + status `sent`, tanpa membedakan jenisnya — transfer antar outlet maupun retur ke CK sama-sama muncul di Kiriman Masuk outlet tujuan.

Yang ditemukan saat memeriksa jauh lebih penting:

```sql
-- 0022, sejak awal:
status text not null check (status in ('sent','received','cancelled'))
```

`cancelled` berdiri di sana sejak hari pertama dan **tidak ada satu pun fungsi yang pernah mengisinya**. Penerima juga tidak punya tombol "Tolak", hanya "Simpan (Terima)". Jadi kiriman yang salah alamat **wajib diterima** oleh outlet yang salah, lalu dikarang kiriman balik tanpa hubungan apa pun ke aslinya.

Bentuk kegagalan yang khas di repo ini: batasannya terlihat lengkap, layarnya terlihat wajar, dan yang menemukannya adalah orang yang sedang menghadapi masalahnya.

### Yang menentukan bukan siapa yang salah, tapi DI MANA BARANGNYA

| Keadaan | Jawaban | Kenapa |
|---|---|---|
| **Belum diterima** | **Batalkan** | Stok belum bergerak sama sekali (0103 menggesernya saat diterima). Pembatalannya bersih. |
| **Sudah diterima** | **Teruskan** | Barangnya sungguhan ada di Hampton. Membatalkannya membuat pembukuan berbohong sampai ada yang benar-benar mengantarkannya kembali. |

Menukar keduanya adalah kesalahan paling mahal yang bisa dibuat di sini, dan tidak satu pun dari keduanya melempar error saat terjadi. Dua sabotase khusus menguji persis pertukaran itu.

**Batalkan** boleh oleh **kedua sisi** — Serpong yang sadar sendiri, atau Hampton lewat tombol "Bukan untuk kami". Siapa pun yang lebih dulu sadar bisa langsung membetulkan; kiriman salah yang menggantung ikut menghalangi daftar kiriman yang benar di layar penerima. Alasan wajib.

**Teruskan** membuat **draft** surat jalan baru dari Hampton ke CK, sebanyak yang **benar-benar diterima** (bukan yang dikirim), tersambung ke kiriman aslinya lewat `koreksi_dari`. Bentuknya draft karena barangnya masih harus dinaikkan ke mobil — surat jalan yang sudah "terkirim" untuk barang yang masih di rak menyesatkan siapa pun yang memegangnya.

### Satu jebakan yang hampir terlewat

Sejak `0103` stok baru bergeser saat kiriman diterima — jadi membatalkan yang berstatus `sent` tidak perlu menyentuh apa pun. **Kecuali kiriman lama.** Sebelum `0103`, stok pengirim dipotong saat kiriman **dibuat**, dan `receive_dispatch` sampai hari ini masih memeriksanya (`v_ck_sudah`). Kiriman lama yang masih menggantung di `sent` sudah memotong stok pengirimnya; membatalkannya tanpa mengembalikan potongan itu **menghilangkan barangnya dari pembukuan untuk selamanya**.

Diperiksa dari buku besarnya sendiri, bukan dari tanggal atau kolom penanda yang bisa basi — dan pengembaliannya lewat pergerakan penyeimbang, bukan penghapusan.

### Pencegahannya: konfirmasi yang menyebut JENISnya dengan huruf besar

> "Ini **TRANSFER ANTAR OUTLET**."

Kesalahannya bukan salah memilih outlet, melainkan salah memilih **jenis** — dan dropdown tujuannya lalu berisi daftar yang berbeda tanpa ada yang menyadarinya. Dialog yang cuma menyebut nama outlet tidak akan menangkap itu.

- [x] **Kiriman salah alamat** (`0133`) — batalkan / teruskan / konfirmasi jenis; 21 sabotase tertangkap

## Draft order yang sudah ada harus TERLIHAT

> "jadi staff b tidak membuat draft order baru sekaligus nomor order baru bila masih ada draft order yang belum dikirim … karena ada case dimana staff a membuat draft order lalu staff b membuat draft order lagi"

Yang dijaga sudah ada, dan saya tidak membangunnya ulang. Sejak `0111`:

```sql
create unique index stock_orders_satu_draft
  on stock_orders(from_outlet_id, to_outlet_id) where status = 'draft';
```

plus `buat_atau_ambil_draft_order` yang **mengembalikan draft yang ada** alih-alih membuat nomor baru. Dua nomor draft sekaligus memang tidak mungkin — jaminannya di tempat yang benar, yaitu database.

**Yang tidak ada adalah tandanya di layar.** Staff B melihat tombol "Buka / Buat Draft Order" — dua kemungkinan dalam satu kalimat, dan yang membacanya tidak tahu mana yang akan terjadi. Ia menekannya, mendapat draft milik staff A yang sudah berisi setengah pesanan, dan tidak ada satu pun kalimat yang mengatakan itu bukan daftar kosong miliknya sendiri.

Jaminan yang bekerja diam-diam tetap terasa seperti tidak ada.

### Yang berubah

- **Peringatan di atas tombol**, bukan di paragraf penjelasan: *"Outlet ini SUDAH punya draft order OR-260910-AAAA, sudah berisi 7 bahan, dibuat Risma. Tambahkan pesananmu ke draft itu."* Kalimat "satu outlet hanya punya satu draft" sudah ada sejak `0111` — di dalam paragraf yang dibaca sekali lalu dilewati selamanya.
- **Label tombolnya mengikuti keadaan**: "📝 Buka draft OR-260910-AAAA" atau "📝 Buat Draft Order Baru". Menjawab sebelum ditekan.
- **Baris draft ditandai** di tabel Order Saya — ia satu-satunya baris yang masih bisa ditambahi di antara riwayat yang seluruhnya terkunci.

### Pintu kedua yang tidak diminta tapi lebih berbahaya

Draft bukan satu-satunya sumber dobel order. Kalau staff A sudah **mengirim** ordernya pagi tadi, draftnya tidak ada lagi — dan staff B yang membuat draft baru siang harinya benar-benar boleh, karena itu dua dokumen yang berbeda. Barangnya tetap dobel; yang menahan cuma ingatan orang, dan ingatan orang adalah hal pertama yang habis saat sedang sibuk.

Jadi order yang **masih menunggu diproses CK** juga disebut: *"Belum ada draft, tapi 1 order sudah dikirim ke CK dan belum diproses (OR-260909-BBBB). Periksa dulu isinya sebelum memesan lagi."*

### Keadaan yang seharusnya mustahil tetap punya jawaban

Kalau indeks unik `0111` suatu saat hilang — migration yang gagal separuh, restore dari cadangan lama — layar **tidak boleh** diam-diam memilih salah satu draft dan menyembunyikan yang lain. Dua nomor yang keduanya "benar" menurut layar adalah dobel order yang paling sulit dilacak. Modenya dikenali sendiri (`ada-draft-ganda`), warnanya merah, dan kalimatnya menyebut admin.

Auditnya juga memeriksa **`0111` itu sendiri**, walau bukan berkas yang diubah: seluruh fitur ini bersandar padanya, dan tanpa indeks itu peringatan di layar cuma hiasan di atas lubang yang sudah terbuka.

- [x] **Draft order outlet terlihat sebelum ditekan** — tanpa migration; 17 sabotase tertangkap

## Bongkar: membuka pack kembali jadi bahan bakunya

> "saya ingin ada fitur bongkar bahan setengah jadi menjadi bahan baku kembali. contoh : UDANG PACK ; resep = udang 50gr ; dibongkar bahan maka di stock UDANG PACK akan jadi udang 50gr"

### Ini kejadian baru, bukan penghapusan produksi

Godaan pertamanya adalah memakai `hapus_produksi` (`0092`). Itu keliru, dan kekeliruannya baru terlihat saat laporan bulanan dibaca. `hapus_produksi` menyatakan **produksi itu tidak pernah terjadi**; bongkar menyatakan sebaliknya — produksinya memang terjadi, packnya memang jadi, dan hari ini ia dibuka lagi. Packnya bahkan mungkin tidak pernah diproduksi di outlet ini: ia bisa datang lewat kiriman dari CK, dan tidak ada catatan produksi apa pun untuk dihapus.

Jadi bongkar punya nomornya sendiri (`BKR-…`), jejaknya sendiri, dan pembatalannya sendiri.

### Yang paling berbahaya: bongkar MENAMBAH stok

Tanpa batas atas, fitur ini adalah alat mencetak stok dari udara — ketik 5 pack keluar, 500 kg udang masuk. Stok yang dicetak begitu terlihat **persis** seperti stok yang sungguhan; tidak ada laporan yang bisa membedakannya, dan yang menemukannya adalah orang yang menghitung fisik di gudang berminggu-minggu kemudian.

Maka batasnya ditegakkan **di server**, bukan cuma di layar: tiap bahan paling banyak sebesar porsinya menurut resep, `qty_resep × (jumlah_dibongkar / yield)`. Rumusnya ditulis di kedua sisi dan diuji dua-duanya — layar memakainya supaya penolakannya tidak datang sesudah seluruh form diisi, server memakainya karena PWA di HP staff bisa tertinggal versi.

### Staff memilih baris mana yang kembali

Alasannya fisik: UDANG PACK berisi udang + tepung + bumbu. Udangnya bisa dipisahkan; tepung yang sudah menempel tidak. Resepnya ditampilkan dengan jumlah terisi otomatis sebesar porsinya, tapi tiap baris bisa dinolkan — dan **0 adalah jawaban yang sah**, bukan kesalahan isi. Mengembalikan seluruh resep otomatis akan menambah stok tepung yang sebenarnya sudah terbuang.

Bongkar yang tidak mengembalikan apa pun **ditolak** dan diarahkan ke Waste: membuang pack adalah tindakan berbeda, dengan laporan yang dibaca orang berbeda.

### Bahan yang kembali tidak membawa biaya

`unit_cost` adalah sumber tunggal biaya rata-rata bahan (`0118`), dan sejak `0123` hanya diisi oleh pembelian dari nota supplier. Kalau bahan hasil bongkar membawa biaya turunan dari packnya, ongkos olahan pack itu merembes ke rata-rata bahan bakunya — dan sesudah beberapa siklus produksi-bongkar, harga udang mentah di laporan tidak lagi ada hubungannya dengan harga udang di pasar.

### Tiga hal yang tertangkap verifikasinya sendiri

- **Sabotase "jumlah nol/minus diterima" lolos.** Tesnya cuma menuntut "ada error" — dan dengan qty 0 porsinya juga 0, jadi pemeriksa *batas atas* yang menolak, dengan pesan yang sama sekali berbeda. Tesnya sekarang memeriksa **sebabnya**.
- **Audit "panel ikut ditutup" buta.** Ia mencari nama panelnya di seluruh berkas, padahal nama itu juga muncul saat panelnya dibuka. Sekarang diperiksa **di dalam daftar penutupnya**.
- **`audit-baris-sejajar` menangkap kelas CSS yang bentrok** yang saya tulis sendiri — `baris-sejajar` dan `kartu-sempit` sekaligus, dua aturan `display` untuk sel yang sama.

Dan satu jebakan lama menggigit untuk **kelima** kalinya: satu backtick di dalam komentar HTML di dalam template literal mengakhiri literalnya. `audit-syntax` yang menemukannya.

- [x] **Bongkar bahan** (`0134`) — batas porsi ditegakkan server, hasilnya tanpa biaya; 23 sabotase tertangkap

## Kartu Penjualan di Staff App CK

> "di staff app CK juga sediakan card untuk penjualan, karena ada menu yang memang terjual dari CK seperti tumpeng dll"

Tidak ada yang perlu dibangun. Kemampuannya sudah ada, dan sudah lama:

```
0021 — outlets.allow_sales boolean not null default true
0025 — record_sales memeriksa allow_sales, dan TIDAK pernah memeriksa outlet_role
```

Admin Portal → Organisasi bahkan sudah punya centang **"Bisa melakukan penjualan (sales)"**, dan `sales.page.js` sudah menyaring outletnya dengan `allow_sales !== false`. Central Kitchen sudah boleh mencatat penjualan sejak Fase 8.

Satu-satunya yang menghalangi adalah **satu baris di layar**:

```js
if (kode === 'menu' || kode === 'sales' || kode === 'reservation')
  return outletRole !== 'central_kitchen';
```

Kartunya disembunyikan berdasarkan **peran**, mengabaikan setelan yang sudah disediakan khusus untuk pertanyaan itu. Bentuk kegagalan yang paling sering berulang di repo ini: **kemampuannya ada di database, jalannya tidak ada di layar.**

Sekarang `sales` mengikuti `allow_sales`. `menu` dan `reservation` sengaja tetap terkunci ke peran — keduanya soal melayani tamu **di tempat**, bukan soal boleh-tidaknya menjual; kalau CK memerlukannya nanti, itu permintaan tersendiri dengan setelannya sendiri.

### Dua arah, bukan satu

Setelan yang cuma bekerja saat bernilai `true` adalah setelan yang tidak bekerja. Kalau `false` diabaikan, centang di Admin Portal jadi hiasan — dan penolakan `record_sales` baru datang setelah staff mengisi seluruh keranjang. Ada tesnya untuk kedua arah, plus satu untuk `undefined` (outlet belum dipilih) yang berarti **boleh**: menyembunyikan modul karena satu bidang yang kebetulan kosong terbaca sebagai fitur yang hilang.

`bolehJual` dititipkan lewat `moduleCtx`, bukan dibaca langsung — `renderHome` adalah fungsi tingkat atas, dan `outletBoleh` tidak ada di sana. Membacanya dari situ akan melempar **saat dijalankan**, bukan saat dimuat. Auditnya menjaga bahwa nilainya benar-benar diteruskan: tanpa itu `bolehJual` selalu `undefined`, dan karena `undefined` berarti boleh, kartunya akan tampil di semua outlet tanpa satu pun error.

- [x] **Penjualan di Staff App CK** — mengikuti setelan `allow_sales`, bukan peran outlet; 17 sabotase tertangkap

## Tombol yang melebarkan halaman

> "ukuran tombol aksi harus disesuaikan / diperkecil saja karena berpengaruh pada ukuran halaman, jadi tidak pas harus digeser diperkecil halamannya agar terlihat tombol nya, cek juga di UI modul lain"

Di riwayat "Terima dari supplier", tombol merah **Hapus** terpotong di tepi kanan. Bukan tabelnya yang kelebaran — **halamannya**, dan itu petunjuk yang menunjuk ke tempat lain daripada yang disangka.

### Sebabnya satu baris yang ditulis untuk dialog

```css
@media (max-width: 768px) {
  .btn-inline, .btn-ghost, .btn-danger { width: 100% !important; }
}
```

Maksudnya tombol **dialog**: di layar sempit "Batal" dan "Simpan" ditumpuk selebar kartunya. Tapi selektornya tidak menyebut dialog sama sekali, jadi ia mengenai setiap `.btn-danger` di seluruh aplikasi — termasuk yang duduk di sel "Aksi" bersama empat tombol lain.

Di mode kartu sel itu `display:flex` **tanpa** `flex-wrap`, dengan 40% lebarnya sudah dipakai label kartu. Satu tombol yang menuntut 100% lebar tidak punya tempat untuk pergi: ia meluap ke kanan, melewati `.table-scroll` yang di mode kartu memang sengaja `overflow-x: visible`, lalu melebarkan halaman.

Dan `.btn-danger` memang tombol terbesar di sel itu bahkan tanpa paksaan lebar — 44px/0,95rem di antara tetangga 34px/0,85rem — karena gayanya ditulis untuk dialog, bukan karena tindakannya lebih penting.

### Jejak yang menunjukkan ini sudah lama berulang

Dua modul sudah menambal gejalanya sendiri dengan `style="min-height:38px"` inline — `bep.owner.js` dan `dokumen.admin.page.js` — tanpa pernah menemukan sebabnya. Tambalan inline itu dibuang; kalau dibiarkan, ia mengalahkan perbaikan bersama dan layar itu akan menyimpang sendiri lagi nanti.

### Yang berubah

- **Sel tabel dikecualikan** dari paksaan lebar penuh. Hanya lebarnya; ukuran sentuhnya tidak dikorbankan.
- **Ukuran seragam di dalam `.data-table td`**: 34px di layar lebar (penunjuknya tetikus), naik ke 40px di mode kartu (penunjuknya jempol). `button.primary` juga berhenti merebut lebar penuh di sana.
- **Jaring pengaman**: sel mode kartu boleh membungkus. Tidak mengubah apa pun selama isinya muat — yang berubah cuma nasib yang **tidak** muat.
- **Sel Aksi dapat barisnya sendiri, di semua modul.** Modul Produksi sudah lebih dulu memerlukan ini dan menyelesaikannya sendiri lewat kelas `.prod-aksi`; sepuluh modul dengan soal yang sama tidak kebagian. Aturannya sekarang dipilih lewat **bentuk isinya** (`td:has(button ~ button)`), bukan lewat kelas yang harus diingat orang untuk dipasang — pola "yang mengeluh diperbaiki, sisanya menunggu keluhan berikutnya" yang sudah pernah ditulis di `audit-lebar-baris`.
- Dua layar Penjualan memasang `white-space:nowrap` inline pada sel Aksi-nya; gaya inline mengalahkan stylesheet, jadi di mode kartu ia dikalahkan dengan `!important` — alasan yang sama dengan `min-width: 0 !important` di blok kartu.

`.menu-expand` sengaja **dikecualikan**: ia bukan tombol aksi melainkan nama menu yang dibuat bisa ditekan, dan chrome tombolnya memang sudah dilucuti.

Auditnya melarang ukuran inline pada tombol di dalam `<td>` hanya **satu arah** — yang membesarkan (tinggi ≥38px, lebar 100%). Tombol yang sengaja lebih kecil dari aturan bersama (bukti DP di Reservasi, `padding:2px 6px`) adalah kode yang benar, dan audit yang menuduh kode benar akan dimatikan orang.

### Auditnya sendiri sempat merah untuk CSS yang benar

Versi pertamanya memakai kecocokan **pertama**:

```js
css.match(/\.data-table td \.btn-danger\s*\{([^{}]*)\}/)
```

dan kecocokan pertama bukan blok ukurannya, melainkan blok pengecualian di dalam `@media (max-width: 768px)` — yang isinya memang cuma `width: auto !important` dan memang tidak seharusnya punya `min-height`.

Akibatnya jauh lebih buruk daripada satu pesan palsu. Selama audit merah **tanpa syarat**, seluruh sembilan sabotase yang bersandar padanya melaporkan "tertangkap" — karena pemeriksanya memang selalu gagal, dirusak atau tidak. Sembilan centang hijau yang tidak membuktikan apa pun: bentuk kegagalan yang sama dengan yang dijaga repo ini.

Aturannya sekarang mengumpulkan **semua** blok yang menyasar selektor itu dan menuntut **ada satu** yang memenuhi. Pola yang sama sudah dipakai untuk `.data-table.kartu-sempit td`, dengan sebab yang sama.

- [x] **Tombol aksi tidak lagi melebarkan halaman** — tanpa migration; 9 sabotase tertangkap

## Tujuan order terkunci selama draftnya berjalan

Lubang yang tersisa sesudah peringatan draft dipasang, dan bentuknya halus. Indeks unik `0111` berlaku per **pasangan**:

```sql
unique (from_outlet_id, to_outlet_id) where status = 'draft'
```

Untuk outlet tanpa `served_by_outlet_id` di BU yang punya dua Central Kitchen, memilih CK yang **berbeda** dari dropdown menghasilkan draft kedua yang sah menurut database. Dua nomor order sekaligus, tanpa satu pun error — persis yang hendak dicegah.

Peringatan di atas tombol tidak menutupnya: ia menjelaskan, tidak menghalangi. Sekarang selama draft masih berjalan, dropdown CK **hilang** (diganti kalimat yang menyebut tujuannya, supaya tidak terbaca sebagai pilihan yang raib) dan tujuannya diambil dari draft itu.

Urutannya sengaja menaruh draft **di depan** setelan outlet: kalau `served_by_outlet_id` baru diubah ke CK lain sementara draft lama masih hidup, menuruti setelan akan membuat nomor kedua. Draft yang hidup adalah fakta; setelan cuma niat.

### Dan tombolnya ternyata tidak pernah sampai ke draftnya

> "bila di tap dia tidak beralih ke draft ... tidak bisa isi bahan untuk order"

Panelnya sebenarnya **terbuka**. Yang salah bukan kode draftnya, melainkan tiga hal yang bertumpuk:

1. `#ord-edit-box` berada di **paling bawah** tab — sesudah kartu penjelasan, peringatan draft, tombol, dan seluruh tabel "Order Saya". Di HP ia lahir di luar layar.
2. `sekaliJalan` secara bawaan **mengembalikan posisi gulir** sesudah handlernya selesai (`pulihkanGulir`, dua frame kemudian). Untuk tombol ini artinya: panel dibuka di bawah, lalu layarnya ditarik kembali menjauh darinya.
3. Kalau barisnya tidak ketemu, `…?.click()` **menelan kegagalannya** — draft sudah dibuat di server, layar diam total.

Perilaku (2) benar untuk hampir semua tombol di aplikasi ini — admin yang menyimpan koreksi presensi baris ke-40 tidak boleh dilempar ke baris pertama. Ia salah persis untuk satu tombol yang seluruh gunanya adalah **memindahkan** orangnya. Jadi yang dimatikan cuma di sini (`jagaGulir: false`), panelnya menjemput layarnya sendiri (`scrollIntoView`), dan kegagalan mencari barisnya sekarang dikatakan.

Fitur yang sudah jadi tapi tidak bisa dicapai sama saja dengan tidak ada — dan tidak satu pun dari ketiganya menghasilkan error.

- [x] **Tujuan order terkunci ke draft yang berjalan + tombolnya benar-benar sampai** — tanpa migration

## Filter outlet yang cuma menyaring separuhnya

> "apabila saya filter outlet nya, tetap semua staff di BU tersebut akan tampil tetapi nilainya 0 semua"

Rekap Presensi & Disiplin menyaring **presensinya** per outlet, tapi daftar staffnya diambil per-BU. Satu outlet berisi 5 orang menampilkan 30 baris, 25 di antaranya nol semua.

Yang membuatnya bukan sekadar berisik: baris nol hari hadir punya **arti sendiri** di laporan disiplin — *"orang ini tidak pernah masuk"*. Begitu ia bercampur dengan orang yang memang bertugas di outlet lain, pembacanya kehilangan cara membedakan keduanya, dan laporan itu berhenti bisa dipakai menilai siapa pun.

`0139` menambahkan `p_outlet_id` pada `list_bu_staff_for_admin`. Dua keputusan di dalamnya:

- **Cakupan level BU tidak ikut** saat sebuah outlet dipilih. Orang seperti itu bisa ditugaskan ke outlet mana pun, jadi memasukkannya mengembalikan daftar panjang yang justru sedang dipersempit.
- **Tapi siapa pun yang punya presensi di outlet itu tetap muncul.** Tanpa bagian kedua, staff bercakupan BU yang memang bekerja di sana hilang dari laporan **beserta angkanya**, dan total di kartu ringkas berhenti cocok dengan isi tabelnya. Kalau daftar per-outletnya gagal dimuat, laporannya kembali menampilkan semua — tabel yang kelebihan baris masih bisa dibaca; yang kekurangan baris diam-diam tidak.

Bentuk lama `list_bu_staff_for_admin(uuid, boolean)` **dibuang**, bukan dibiarkan berdampingan. PostgREST memilih fungsi dari himpunan nama argumennya; dua bentuk yang hidup bersama membuat panggilan dua argumen jadi ambigu dan ditolak — yang mematikan **setiap** layar yang memakai daftar staff, bukan cuma laporannya. Migrationnya memeriksa sendiri bahwa sesudah dipasang hanya ada satu bentuk.

Dua laporan lain yang juga memakai `listBuStaff` — Rekap Penggajian dan Hak Cuti Pengganti — **tidak** kena bug ini: keduanya membangun barisnya dari presensi yang benar-benar ada, jadi daftar staff di sana cuma dipakai mencari nama.

- [x] **Rekap disiplin ikut menyaring staff per outlet** (`0139`) — 8 sabotase

## Istirahat, clock out otomatis, dan satu hari kerja yang melewati tengah malam

### Jam kerja dua tanggal: sudah benar, dan begini buktinya

> "cek lagi apakah 1 hari jam kerja bisa 2 tanggal, dalam 1 shift, contoh : clock in tanggal 12 sept jam 22.00, lalu clock out tanggal 13 sept jam 07.00"

Sudah, di ketiga lapisnya:

- `calculateNbm` memakai `toDateKey(clock_in_at)` — sesi itu **satu hari kerja** milik tanggal 12.
- Laporan presensi & NBM menyaring dengan `clock_in_at`, jadi barisnya jatuh di periode yang sama.
- Layar presensi mengenali sesi terbuka sampai **18 jam**, jadi tombol Clock Out tetap muncul di tanggal 13 — bug yang dulu membuat orangnya malah bisa clock in lagi, dan tesnya masih ada (`test-shift-lintas-hari.mjs`).

Aturan yang sama sekarang dipakai ulang oleh clock out otomatis: tanggal kerjanya diambil dari tanggal clock in menurut WIB.

### Istirahat sengaja tidak menyentuh apa pun

> "fitur ini tidak berpengaruh terhadap nbm sama sekali"

Itu dijaga secara **struktural**, bukan cuma diingat: istirahat punya tabelnya sendiri (`attendance_breaks`), bukan kolom di `attendance_records`. NBM membaca `attendance_records`; data yang tidak boleh dipakai lebih aman berada di tempat yang tidak dibaca. Berkas aturannya juga sengaja tidak mengekspor satu pun fungsi yang berbau "jam kerja bersih" — dan auditnya menolak kalau ada.

Godaan berikutnya — *"kan lebih adil kalau istirahat dipotong"* — akan datang dari orang yang tidak membaca permintaan aslinya, dan tidak ada satu pun error yang akan muncul kalau ia dituruti. Yang terjadi cuma gaji orang berkurang.

**Setelannya BU-dulu, outlet-menimpa, per kolom.** Outlet yang cuma ingin mengubah jam istirahatnya tidak kehilangan jam kerja standar milik BU-nya. Outlet tanpa barisnya sendiri berbunyi "mengikuti setelan BU" di layar — kolom kosong terbaca sebagai "belum aktif", padahal artinya "ikut yang di atas".

**Jendela jamnya ditegakkan server**, bukan cuma disembunyikan layar. Tombol yang disembunyikan tetap bisa ditembus PWA yang tertinggal versi — dan aturan yang cuma berlaku di tampilan bukan aturan. Jendela yang melewati tengah malam (23:00–01:00) ditangani di kedua sisi; shift malam ada di aplikasi ini.

**Kembali dari istirahat sengaja TIDAK dibatasi jendela.** Menolak orang yang kembali di luar jam hanya menggantung istirahatnya sampai ditutup otomatis 2 jam — hukuman untuk orang yang justru kembali lebih awal.

**Lupa kembali** ditutup di `mulai + 2 jam`, bukan di "sekarang", dan ditandai `otomatis`. Ditutup di "sekarang" membuat rekapnya berbeda dari batas yang dijanjikan ke staff di layarnya sendiri.

### Satu istirahat per hari kerja

> "istirahat hanya bisa dilakukan satu kali dalam satu hari jam kerja ya, apakah sudah seperti itu?"

Belum — dan bedanya halus. Yang dijaga semula cuma **satu istirahat yang berjalan**, lewat indeks unik parsial `where selesai_at is null`. Staff tetap bisa istirahat, kembali, lalu istirahat lagi, berulang kali sehari; rekapnya cuma bertambah panjang tanpa ada yang menyalahi aturan apa pun.

Indeksnya sekarang **penuh** pada `attendance_id`. Satu baris presensi adalah satu hari kerja — termasuk yang melewati tengah malam — jadi indeks itu menyatakan aturannya persis, sekaligus tetap menutup kasus yang dijaga versi parsialnya: dua ketukan tombol beruntun di sinyal lemah yang keduanya lolos pemeriksaan sebelum salah satunya menulis.

Dua keadaan diberi **dua pesan berbeda**: "istirahatmu masih berjalan — tekan Kembali dulu" dan "istirahat hanya sekali dalam satu hari kerja, dan kamu sudah memakainya hari ini". Satu pesan untuk keduanya akan membuat staff yang sudah selesai mencari tombol Kembali yang tidak ada.

Di layar, "sudah dipakai" diperiksa **sebelum** jendela jamnya. Kalau urutannya terbalik, staff yang jatahnya sudah habis akan dibilang "di luar jam istirahat", lalu menunggu sampai jamnya tiba dan ditolak lagi tanpa tahu sebabnya.

### Istirahat dijaga sekeras clock in

> "istirahat dan kembali dari istirahat juga memakai geofencing dan biometrik wajah, agar tidak disalahgunakan"

Betul, dan celahnya nyata: tanpa itu istirahat jadi **satu-satunya tombol presensi** yang bisa ditekan dari rumah dan atas nama orang lain — sementara ia justru tombol yang paling sering ditekan dalam sehari. Sekarang keduanya menuntut selfie, kecocokan wajah, dan berada di area outlet, persis seperti clock out. Fotonya wajib **di server** (`mulai_istirahat`/`selesai_istirahat` menolak tanpanya), dan bentuk lama yang berargumen satu **dibuang** — dua bentuk yang hidup berdampingan berarti PWA lama tetap punya pintu belakang tanpa foto.

Tiga hal yang sengaja **tidak** menolak: outlet yang koordinatnya belum diisi (geofence-nya memang belum aktif, aturan yang sama dengan clock in), sesi Tugas Luar, dan jarak yang masih dalam radius ditambah ketelitian GPS — menolak orang yang berdiri di dalam outlet karena sinyalnya meleset 30 meter akan membuat fitur ini dimatikan dalam seminggu. Tapi GPS yang **gagal dibaca** tetap menolak: kalau kegagalan GPS diloloskan, seluruh gerbang ini bisa dilewati cukup dengan mematikan izin lokasi.

### `create table if not exists` tidak menambahkan kolom

Kolom bukti di atas ditambahkan **sesudah** `0138` sempat dijalankan sekali. `create table if not exists` melewati tabel yang sudah ada begitu saja — jadi migrationnya berkata "berhasil", lalu tombol Kembali dari Istirahat gagal di HP staff dengan `column "foto_selesai" does not exist`.

Yang membuatnya pantas dicatat: jebakan ini sudah ditangani beberapa puluh baris di atas untuk `attendance_settings` (lewat `alter column … drop not null`), lalu terulang persis di tabel sebelahnya dalam berkas yang sama. Aturannya sekarang punya auditnya sendiri: **tiap kolom baru pada tabel ber-`if not exists` wajib punya pasangan `add column if not exists`.**

### Peringatan yang menekankan, bukan yang meremehkan

Kalimat pertama saya — *"kalau lupa menekan Kembali, kamu otomatis dianggap kembali 2 jam sesudah mulai"* — salah nadanya, dan iko yang menangkapnya. Ia membaca seperti **izin**: staff jadi tahu ada jaring pengamannya, lalu berhenti menekan tombol Kembali. Jaring itu untuk kelalaian, bukan untuk dipakai.

Ganti jadi: **"⚠️ Wajib absen kembali begitu istirahatmu selesai"**, dengan catatan bahwa kelalaiannya tercatat di rekap dan ditandai untuk atasan. Batas 2 jamnya tetap ada di server, hanya tidak lagi diiklankan.

### Saat istirahat, Clock Out hilang

Bukan sekadar dinonaktifkan — **digantikan** tombol "Kembali dari Istirahat" di tempat dan sorotan yang sama. Dua tombol utama berdampingan membuat orang menekan yang salah, dan di sini "yang salah" berarti pulang padahal ia cuma mau kembali bekerja.

### Dialog penegasan sesudah tiap aksi

Toast hilang sendiri dalam tiga detik, dan di HP yang dipegang sambil berjalan ia sering tidak terbaca sama sekali. Orangnya lalu menekan tombolnya lagi untuk memastikan — dan pada tombol presensi, "memastikan" itu mahal. Dialog menuntut satu ketukan sadar, dan ketukan itulah buktinya bahwa pesannya sampai.

Status **terlambat** ikut naik ke dialognya, bukan tinggal di toast: itu hal pertama yang perlu diketahui orangnya, dan yang paling mudah terlewat kalau cuma lewat.

**Istirahat tidak pernah menghalangi orang pulang** — dan pertanyaan iko soal itu menyingkap akibat yang belum tertangani. Kalau istirahatnya dibiarkan terbuka, penutup otomatis menutupnya di `mulai + 2 jam`, yang bisa jatuh **sesudah** jam pulangnya: rekapnya berbunyi *"clock out 17:00 · istirahat 16:30–18:30"*, dan total menit istirahat jadi lebih besar daripada jam kerjanya sendiri.

Jadi clock out ikut menutup istirahat yang berjalan, di mana pun yang lebih awal antara jam pulang dan batas 2 jam — pulang 30 menit sesudah mulai berarti 30 menit; pulang 5 jam sesudahnya tetap 2 jam, sesuai janji yang dibaca staff. Lewat **trigger**, bukan di dalam fungsi clock out di layar: jam pulang bisa terisi dari tiga jalan (tombol staff, penutup otomatis, koreksi admin), dan aturan yang ditulis di satu jalan saja akan terlewat di dua lainnya.

### 12 jam adalah pemicu, bukan jam pulang

> "dianggap masuk seperti biasa tanpa lembur"

Kalau barisnya ditutup **pada** jam pemicu, staff yang lupa clock out tercatat bekerja 12 jam — lembur yang tidak pernah terjadi, di sistem yang membayar lembur bertingkat (`0037`). Pemicu dan jam pulang adalah dua angka berbeda, dan menukarnya tidak menghasilkan error apa pun.

Jadi: sesi yang menggantung lewat batas ditutup di **jam pulang shift** staff hari itu; yang tanpa shift terjadwal ditutup setelah **jam kerja standar** (setelan, bawaan 8 jam). Shift yang melewati tengah malam pulang di hari berikutnya — tanpa itu jam keluar jatuh sebelum jam masuk, dan durasi negatif menghasilkan angka mustahil di NBM yang tetap tercetak rapi. Ada penjaga terakhir untuk itu: jam keluar yang mendahului jam masuk jatuh kembali ke jam kerja standar.

**Yang ditebak sistem ditandai.** `auto_closed_at` + alasannya, dan ⏱ di kolom Clock Out. "Pulang jam 5" dan "lupa clock out lalu ditebak jam 5" adalah dua hal berbeda — yang kedua adalah pertanyaan yang justru perlu ditanyakan ke orangnya.

Penjadwalannya lewat **pg_cron langsung**, bukan Edge Function: reminder presensi (`0008`) harus lewat HTTP karena mengirim Web Push ke luar, sedangkan penutup ini murni SQL — jadi tidak butuh URL project, service role key, maupun langkah manual apa pun. Gagal menjadwalkan pun tidak menggagalkan migrationnya; fiturnya tetap terpasang dan pesannya mengatakan apa yang perlu dijadwalkan manual.

- [x] **Istirahat + clock out otomatis** (`0138`) — 27 sabotase

## Nilai Opname, dan COGS dari barang yang benar-benar hilang dari rak

> "di opname tambahkan nilai opname, yaitu jumlah dihitung dikali hpp/satuan … lalu di modul laporan juga sediakan untuk COGS, yaitu stock awal (stock akhir bulan lalu) ditambah pembelian dikurangi stock akhir bulan ini"

### Nilai Opname ≠ Nilai Selisih

Laporan opname sudah punya kolom **Nilai Selisih** (selisih × HPP) yang menjawab *"berapa yang hilang atau lebih"*. Yang belum ada: **Nilai Opname** (dihitung × HPP) yang menjawab *"berapa nilai stok kita sekarang"*. Keduanya rupiah, keduanya dari HPP yang sama, dan menjawab pertanyaan yang berbeda — itu sebabnya keduanya perlu berdampingan, bukan saling menggantikan.

Satu efek samping yang harus ikut diperbaiki: penanda "sebagian bahan belum punya HPP" dulu hanya menyala untuk baris yang **berselisih**, dan itu benar selama satu-satunya kolom berduit adalah selisih. Sekarang baris berselisih **nol** pun menyumbang nilai — 20 kg beras yang cocok dengan sistem tetap barang yang ada di rak — jadi HPP kosong di situ mengecilkan total tanpa satu pun tanda. Yang tetap tidak ditandai: baris yang selisihnya nol **dan** dihitungnya nol, karena ia memang tidak menghilangkan angka apa pun.

### COGS berbeda arti dari Laba Kotor, dan itu justru gunanya

Laporan **Laba Kotor** yang sudah ada menghitung HPP dari **resep**: tiap menu terjual dikalikan takarannya. Itu HPP *teoretis* — ia menganggap tiap porsi memakai bahan sebanyak yang tertulis.

**COGS** menghitung dari barang yang **benar-benar hilang dari rak**:

```
COGS = stok awal + pembelian − stok akhir
```

Selisih antara keduanya adalah tumpahan, kelebihan takar, waste yang tidak tercatat, dan kehilangan — angka yang paling ingin diketahui pemilik, dan satu-satunya yang tidak bisa dilihat dari laporan berbasis resep.

Stok awal = nilai opname tertutup terakhir **sebelum** periode. Stok akhir = nilai opname tertutup terakhir **di dalam** periode. Pembelian = total nota terima, tanpa yang dibatalkan (`0131`).

### Versi pertamanya salah, dan sesi perbaikan yang menunjukkannya

> "stock akhir jangan diambil dari hasil opname yang paling akhir, tetapi semua sesi opname di bulan itu, karena ada case, perbaikan opname … jika ada salah jumlah bahan, saya akan buka sesi opname lagi, dan yang terisi hanya bahan yang salah saja, jadi nominalnya akan sangat kecil"

Versi pertama memakai **nilai satu sesi opname** sebagai stok akhir. Cacatnya mendasar: sebuah sesi opname hanya berisi bahan yang dihitung **di sesi itu**. Sesi perbaikan berisi satu bahan — Rp54.701 dipakai sebagai "nilai seluruh stok outlet", salah beberapa ratus kali lipat, dan laporannya tetap tercetak rapi.

Menggabungkan semua sesi dalam periode memperbaiki kasus itu, tapi tidak kasus yang lebih umum: bahan yang **tidak pernah** dihitung bulan itu tetap bernilai nol.

Jawabannya sudah ada bentuknya di repo ini. `stock_balances` (`0018`) adalah `sum(qty_delta)` dari `stock_movements`; yang kurang cuma batas tanggalnya. `0137` menambahkan `saldo_stok_pada(bu, tanggal, outlet)` — view yang sama, dilihat pada satu titik waktu.

Dan karena **menutup opname menulis penyesuaian ke `stock_movements`**, hasil tiap opname — termasuk sesi perbaikan — sudah ikut dengan sendirinya, tanpa perlu membaca sesinya sama sekali. Bahan yang tidak pernah dihitung tetap membawa saldo terakhirnya.

### Opname berubah peran, dari sumber jadi penanda

Opname tetap tampil di laporannya, tapi bukan lagi sumber angkanya: ia menandai apakah stok itu pernah **dikunci hitungan fisik**. Outlet yang belum pernah opname tetap punya COGS — hanya sebaik pencatatannya — dan barisnya berkata `(belum ada)` beserta peringatan. Perbedaan antara "sudah diverifikasi fisik" dan "baru menurut catatan" tidak terlihat dari angkanya sendiri, jadi ia harus ditulis.

Semua outlet ikut ke total, termasuk yang belum terkunci. Membuang barisnya membuat total tidak sama dengan jumlah kolomnya sendiri, dan yang membacanya akan mengira ada kesalahan penjumlahan. Berapa yang sudah terkunci disebut di kartu ringkasnya.

### Empat keputusan lain yang gagal diam-diam kalau salah

- Batas waktunya **akhir hari WIB**, bukan UTC. Tujuh jamnya memindahkan seluruh pergerakan sore ke tanggal berikutnya, dan stok akhir bulan tidak memuat pembelian sore tanggal terakhir.
- Saldo **negatif tetap dibawa**. Stok boleh menembus nol di aplikasi ini (`0020`/`0134`); membuangnya membuat nilai stok lebih besar dari kenyataan.
- Stok awal dari **sehari sebelum** periode. Memakai tanggal pertama periode membuat pembelian hari itu terhitung dua kali.
- `saldo_stok_pada` **`security invoker`**, sama seperti `stock_balances`. Tidak ada alasan melonggarkan RLS untuk laporan yang selalu dipanggil orang yang sudah berhak atas BU-nya.

Dan RPC-nya diambil dengan `ambilSemua`: RPC yang mengembalikan himpunan baris pun dipotong PostgREST di sekitar 1000 baris, sementara satu BU di sini punya 800+ produk di beberapa outlet — yang hilang cuma membuat stok akhirnya lebih kecil, tanpa satu pun error.

- [x] **Nilai Opname + laporan COGS** (`0137`) — 24 sabotase

## Waste / Spoil wajib berfoto, dan rekapnya bisa dipertanggungjawabkan

> "sediakan input foto bahan yang di spoil atau menu yang di waste, dan ini wajib, jika tidak diinput foto maka tidak bisa simpan … lalu di sisi admin portal sediakan rekap spoil waste berdasarkan rentang tanggal … export excel beserta foto yang sudah terkompress dan di embed ke kolom excel nya"

### Waste tidak pernah punya wujud sendiri

Sebelum ini spoil adalah **satu baris** `stock_movements`, dan waste menu adalah **beberapa baris** yang dibuat `record_menu_waste` (`0032`). Tidak ada apa pun yang menyatakan bahwa lima baris itu satu kejadian — jadi tidak ada tempat untuk menaruh foto, dan menempelkan `photo_path` ke tiap baris akan menyimpan gambar yang sama lima kali sambil tetap tidak bisa menjawab "berapa kali waste bulan ini".

`0135` memberi kejadiannya dokumen sendiri (`waste_runs` + `waste_items`), dan tiap pergerakan stok menunjuk balik ke dokumen itu lewat `waste_run_id`.

### "Wajib" ditegakkan di tiga lapis

Kewajiban yang hanya hidup di layar bertahan persis sampai PWA di HP staff tertinggal versi — dan waste tanpa foto **tidak menghasilkan error apa pun**: stoknya tetap berkurang, laporannya tetap rapi, yang hilang cuma satu-satunya bukti yang tersisa sesudah barangnya dibuang.

1. **Kolomnya** — `photo_path text not null check (btrim(photo_path) <> '')`. `not null` saja tidak cukup: string kosong lolos darinya, dan string kosong persis yang dikirim form yang bidangnya tidak diisi.
2. **RPC-nya** — `catat_waste` menolak lebih dulu dengan kalimat yang bisa ditindaklanjuti. Pesan constraint tidak memberi tahu apa yang harus dilakukan, dan yang membacanya sedang berdiri di dapur.
3. **Trigger** — `trg_waste_wajib_dokumen` menolak baris `stock_movements` bertipe `waste` yang tidak menunjuk dokumen. **Ini yang membuat kewajibannya berarti**: ia menutup insert langsung dari klien — jalan yang dipakai versi sebelumnya — sekaligus `record_menu_waste`.

`record_menu_waste` sendiri tidak dihapus, isinya diganti jadi penolakan yang menjelaskan. Dibiarkan apa adanya ia gagal lewat trigger dengan pesan yang membingungkan; dihapus, PWA lama mendapat `42883 function does not exist` yang tidak berarti apa-apa bagi staff.

Baris waste **lama** tidak disentuh — triggernya hanya berlaku untuk insert baru. Menyembunyikan sejarah yang sudah ada akan terbaca sebagai data yang hilang.

### Keterangan yang jadi intinya

Rekapnya satu baris per **bahan**, karena itu satuan yang sama dengan cara stoknya berkurang dan satu-satunya bentuk yang bisa dipivot. Kolom Keterangan yang memisahkan artinya:

| Bahan | Jumlah | Keterangan |
|---|---|---|
| Beras | 2,5 kg | Bahan mentah |
| Beras | 0,4 kg | Waste menu Nasi Goreng × 2 |
| Telur | 2 butir | Waste menu Nasi Goreng × 2 |

Tanpa kolom itu, "Beras 1,2 kg" tidak bisa dibedakan antara beras karungan yang kena air (masalah penyimpanan) dan nasi goreng gosong (masalah dapur). Keduanya memotong stok beras; keduanya menuntut tindakan yang berbeda.

Jumlah porsinya ikut disebut — "Waste menu Nasi Goreng" saja tidak memberi tahu apakah beras 1,2 kg itu dari dua porsi atau dua puluh, dan itu justru yang menentukan apakah angkanya masuk akal.

### Fotonya tertanam, bukan ditautkan

Excel-nya memakai `core/xlsx-foto.js` yang sudah ada (dibangun untuk Inventaris Aset), termasuk pembedaan yang sudah dipelajari di sana: sel kosong berarti **memang tidak berfoto**, `"(foto gagal dimuat)"` berarti berfoto tapi gambarnya tidak terambil. Kalau keduanya sama-sama dikosongkan, staff akan ditegur untuk sesuatu yang sudah ia lakukan.

Tautan bertanda tangan tidak dipakai karena berkasnya dikirim lewat WhatsApp dan dibuka orang yang tidak login — tautan yang kedaluwarsa dalam sejam membuat seluruh kolom buktinya kosong tepat saat dibaca.

Fotonya dikecilkan di HP sebelum diunggah (preset `aktivitas`, 900px) dan dikecilkan lagi jadi 220px saat disisipkan ke Excel. Foto waste bertambah tiap hari di tiap outlet; ukurannya menggerus kuota jauh lebih cepat daripada foto aset.

### Nilainya punya dua sumber, dan itu ketahuan dari laporan

> "danish cinnamon di master produk sudah ada HPP sedangkan di spoil/waste tidak muncul nilai rupiahnya di kolom nilai"

Versi pertama kolom Nilai hanya membaca `biaya_rata_bahan` (`0118`), yang diisi dari **harga di nota supplier**. Barang setengah jadi tidak pernah dibeli — ia **diproduksi** — jadi ia tidak akan pernah punya baris di sana. "Danish Cinnamon (WIP)" punya HPP Rp6.764/porsi dari resepnya dan nol baris biaya rata-rata, sehingga seluruh waste barang produksi berbunyi "-" sementara Master Produk menampilkan angkanya dengan jelas.

Urutannya sekarang: biaya nota → HPP resep → `null`. Nota menang karena itu uang yang **benar-benar keluar**; menilai kerugian dengan angka teoretis padahal angka sebenarnya ada adalah kemunduran.

Dan sumbernya **disebut** di kolomnya sendiri. Dua-duanya rupiah tapi artinya berbeda — uang yang keluar ke supplier vs ongkos membuat sendiri — dan menjumlahkan keduanya tanpa menyebutkan mana yang mana menghasilkan satu angka yang terlihat pasti dan tidak bisa dipertanggungjawabkan. Subjudulnya ikut menyebut berapa baris yang memakai HPP.

Kuncinya **memuat outlet**, karena harga beli beras di Sentul bukan harga beli beras di Serpong. Yang tidak punya keduanya ditulis "-" bukan Rp0: Rp0 membuat total kerugian terlihat lebih kecil daripada yang sebenarnya, dan itu tidak akan tampak salah.

Satu lagi yang ikut diperbaiki: pengambilan sumber nilainya dulu dibungkus `catch {}` kosong. Kalau ia gagal, **seluruh** kolom Nilai berbunyi "-" dan tidak ada apa pun yang membedakannya dari "memang belum ada harganya" — admin lalu mencari sebabnya di tempat yang salah. Sekarang kegagalannya dikatakan lewat toast, menyebut sumber mana yang tidak termuat.

### Dan rekapnya kosong, padahal Riwayat penuh

> "di riwayat saya cek ada waste, sedangkan di tab spoil/waste yang baru kamu buat tidak ada … admin tetap perlu data ini walaupun tidak ada foto"

Bug, dan saya yang membuatnya. `waste_rekap` hanya membaca `waste_runs`; waste yang dicatat sebelum `0135` hidup di `stock_movements` dengan `waste_run_id` kosong dan tidak punya satu pun jalan masuk ke view itu.

Yang membuatnya pantas dicatat: kepala berkas `0135` **sudah menulis peringatannya sendiri** — *"Menyembunyikan sejarah yang sudah ada akan terbaca sebagai data yang hilang"* — lalu viewnya di berkas yang sama melakukan persis itu.

Godaan memperbaikinya adalah **backfill**: membuat `waste_runs` untuk tiap baris lama. Itu menuntut `photo_path` boleh kosong — melonggarkan lapis pertama dari tiga lapis, secara permanen, demi kenyamanan sekali. Jadi datanya tidak disentuh sama sekali; `0136` cuma memperluas viewnya dengan `union all`.

Jenis dan nama menunya **dipulihkan dari `notes`**, yang bentuknya konsisten karena ditulis kode, bukan diketik orang:

```
0032 record_menu_waste : 'Waste menu: NASI PUTIH x1 — Spoil'
layar spoil lama       : 'Spoil: busuk'   (atau 'Spoil' saja)
```

Dan baris-baris satu waste menu lama dikelompokkan kembali jadi satu kejadian lewat `md5(outlet || created_at || notes)`: `now()` di Postgres adalah waktu **mulai transaksi**, jadi seluruh baris dari satu perulangan punya ketiganya identik. Tanpa itu, "berapa kali waste bulan ini" menghitung tiap bahan sebagai kejadian tersendiri.

Kolom `lama` menandainya di layar — **"sebelum foto diwajibkan"**, bukan "belum ada". Yang pertama menyatakan apa yang terjadi; yang kedua menuduh staffnya lupa memfoto sesuatu yang belum pernah diminta darinya.

- [x] **Waste/Spoil berfoto wajib + rekap Admin Portal** (`0135`) — 25 sabotase
- [x] **Rekap ikut menampilkan waste sebelum foto diwajibkan** (`0136`) — 8 sabotase

## Export bahan masuk satu rentang, bukan satu nota

> "sediakan export excel per range tanggal, jadi admin bisa export bahan apa saja yang masuk sesuai range tanggal yang dipilih tanpa export satu satu per nota"

Sebelum ini satu-satunya jalan adalah membuka rincian tiap nota lalu menekan "Unduh Excel" — **43 berkas untuk sepuluh hari**, lalu menyalin-tempel semuanya jadi satu. Selain lama, cara itu punya kegagalannya sendiri: satu nota yang terlewat tidak meninggalkan jejak apa pun di hasil gabungannya.

Tombolnya duduk bersebelahan dengan **Tampilkan** dan memakai filter yang sama persis — yang diekspor adalah yang sedang terlihat. Sengaja bukan dialog dengan rentang tersendiri: berkas yang isinya berbeda dari tabel di layarnya adalah kegagalan yang tidak akan pernah dicurigai.

### Dua sheet

**Rincian** — satu baris per bahan per nota: Tanggal, No. Nota, Outlet, Bahan, Jumlah, Satuan, Harga beli, Supplier. Menjawab "beras dari siapa, kapan, berapa".

**Rekap per Bahan** — satu baris per bahan, dengan total qty, total rupiah, jumlah nota, dan daftar suppliernya. Menjawab "bulan ini beras masuk berapa kilo". Bisa saja dibuat sendiri dengan pivot, tapi itu pertanyaan yang paling sering ditanyakan dan tidak semua orang membuat pivot.

Satu berkas, bukan dua. Dua berkas akan berpisah juga di folder unduhan — yang satu terkirim, yang satu tertinggal, dan tidak ada apa pun di dalamnya yang bisa dipakai memastikan keduanya dari rentang yang sama.

### Temuan di jalan: laporan layar dan server sudah menyimpang

`susunLaporanNota` masih menghitung `unit_cost × qty`, padahal sejak `0123` angka yang **diketik orang** adalah `line_total` dan `unit_cost` hanya turunannya. `nota_ringkas` dan `bayar_nota` di server sudah memakai `coalesce(line_total, qty * unit_cost)`; layarnya belum.

Untuk Rp100.000 dibagi 3 kg, `unit_cost` jadi 33.333 dan perkalian baliknya **99.999**. Seribu rupiah tidak terlihat salah di layar mana pun — ia terlihat salah di meja, saat admin menyandingkan laporan dengan tagihan dan angkanya meleset tanpa sebab yang bisa ditunjuk.

Jadi urutannya dipindahkan ke satu berkas (`harga-baris.js`) yang dipakai **kedua** laporan: `line_total` menang, `unit_cost × qty` untuk baris sebelum `0124`, HPP sebagai cadangan terakhir, dan `null` — bukan 0 — kalau memang belum berharga. Harga per satuan di laporan kini **diturunkan** dari nilai barisnya, supaya dua kolom di baris yang sama selalu saling mengalikan.

### Tiga hal yang dibuat berisik, bukan didiamkan

- **Nota batal tidak ikut** (`0131` — barangnya sudah ditarik dari stok), tapi jumlahnya disebut di subjudul berkas dan di toast. Penyaringan yang diam membuat orang mengira ada nota yang hilang.
- **Baris tanpa harga** ditulis "-" bukan Rp0, dan jumlahnya dilaporkan per bahan. Total yang rapi tapi lebih kecil dari seharusnya adalah kegagalan yang paling mungkin lolos di laporan pembelian.
- **Gagal mengambil isi nota membatalkan ekspornya.** Layar rincian per nota memakai `.catch(() => [])` — di sana benar, dialog kosong langsung kelihatan salah. Di sini artinya berkas yang kekurangan beberapa nota tanpa jejak, dan yang memakainya sedang mencocokkan tagihan.

Pengambilannya sendiri lewat `itemNotaBanyak`: satu permintaan bertahap dengan `ambilSemua` (PostgREST memotong diam-diam di ~1000 baris) dan id-nya dipotong per 100 (URL `in.(uuid,…)` yang kepanjangan ditolak 414, dengan pesan yang tidak menyinggung jumlah nota sama sekali).

### Satu sabotase lolos, dan sebabnya di alat ujinya

`JSON.stringify(Infinity)` adalah **`"null"`**. Begitu juga `NaN`.

Pembanding yang dipakai hampir seluruh tes di `tools/` berbentuk `JSON.stringify(dapat) !== JSON.stringify(harap)`. Saat penjaga `if (!qty) return null` dicabut, `hargaSatuanBaris` mengembalikan `Infinity` — dan pembandingnya menerjemahkannya jadi `null`, yang justru nilai yang diharapkan. Tesnya hijau untuk kode yang sudah rusak, dan sabotasenya dilaporkan "tertangkap" padahal tidak.

Angka tak-hingga sekarang diberi penanda lebih dulu lewat replacer `JSON.stringify`, plus satu pemeriksaan `=== null` yang berdiri sendiri kalau replacernya suatu saat ikut disederhanakan orang.

Lubang yang sama masih ada di berkas tes lain yang membandingkan dengan cara itu. Ia hanya berbahaya di tempat yang melakukan **pembagian** dan mengharapkan `null` — belum disapu, dan ditulis di sini supaya tidak dikira sudah.

- [x] **Export bahan masuk per rentang tanggal** — tanpa migration; 21 sabotase tertangkap

## Kolom baru yang menyandera seluruh layar

Kode yang meminta `payment_status` di-push lebih dulu daripada `0122` dijalankan. PostgREST menolak **seluruh** permintaan karena satu kolom tidak dikenal, dan layar "Terima dari Supplier" kehilangan bukan kolom status — melainkan **seluruh daftar notanya**, berikut tombol Lihat, Edit, dan + Foto. Laporannya: *"aksi edit ... tidak bisa, bahkan tambah foto di nota yang sudah pernah dibuat juga tidak bisa"*.

Jeda antara push dan menjalankan migration itu wajar dan akan terjadi lagi. `riwayatNota` sekarang mencoba dengan kolom barunya, dan kalau ditolak justru karena kolom itu, mengulang tanpa mereka — notanya tetap tampil, cuma tanpa status bayar. Tab Hutang Supplier memang mati total sebelum `0122` (view-nya belum ada), jadi yang diperbaiki di sana adalah **pesannya**: "migration 0122 belum dijalankan", bukan `relation nota_ringkas does not exist`.

## Nota bisa diedit, harganya berformat Rupiah — dan satu bug yang menghapus supplier

Tiga revisi yang diminta, plus satu temuan di jalan.

### Kotak harga: `Rp` + pemisah ribuan, tapi tetap boleh pecahan

`formatThousands` yang sudah ada membuang **semua** non-digit. Cocok untuk rupiah bulat, menghancurkan harga per satuan-pakai: cabai Rp13,80/gram tersimpan sebagai **Rp1.380** — seratus kali lipat, tanpa satu pun tanda. Jadi ada pasangan sendiri (`formatRibuanDesimal` / `bacaRupiah`) yang mempertahankan satu koma desimal.

Kotaknya `type="text"` + `inputmode="decimal"`, **bukan** `type="number"`. Kotak angka bawaan browser menolak titik ribuan: begitu `13.` diketik, isinya dianggap tidak sah dan `.value` jadi string kosong — seluruh angka yang sudah diketik lenyap. `inputmode` tetap memunculkan papan angka di HP, yang memang satu-satunya alasan `type="number"` menggoda.

Dan `bacaRupiah('')` mengembalikan **`null`, bukan 0**. Nol berarti barangnya gratis, dan itu ikut menimbang biaya rata-rata.

### Nota bisa diedit lewat pop up

Tombol **Edit** di riwayat, dialognya sebentuk dengan "Isi". Bisa mengubah jumlah, harga, supplier, dan no. invoice. Panel "Isi" sekarang juga menampilkan harga, subtotal, dan total notanya.

**Bentuk pertamanya salah, dan iko yang menunjukkannya.** Versi awal membuat sepasang field per barang lewat `formDialog` — "Telur Ayam — jumlah", "Telur Ayam — harga per gr", menurun. Untuk nota berisi enam barang itu dua belas kotak bertumpuk, judulnya mengulang nama bahan yang sama dua kali, dan di HP orangnya menggulir jauh hanya untuk memastikan sudah mengisi semuanya. Lebih menentukan lagi: jumlah fieldnya ditetapkan saat dialog dibuka, jadi **barang baru tidak bisa ditambahkan sama sekali** — batas yang sempat saya sebut "disengaja", padahal ia akibat dari bentuk yang saya pilih.

Sekarang dialognya menanam `createItemPicker` — komponen yang **sama** dengan layar buat nota. Satu langkah menjawab ketiganya: nama, jumlah, dan harga berjajar dalam satu baris; ada tombol "+ Tambah Produk"; dan barisnya membungkus sendiri di ruang sempit.

Dua tambahan kecil di `formDialog` yang memungkinkannya: field bertipe `html` (tempat menanam komponen di dalam form) dan `kumpulkan()` — cara komponen tertanam menyumbang nilai **saat Simpan ditekan**. Membacanya sesudah `await` sebenarnya *kebetulan* masih berhasil, karena `close()` menunda pembongkaran DOM 200 ms untuk animasi keluar. Bergantung pada jeda animasi adalah ketergantungan yang tidak terlihat di kode mana pun, dan patahnya berupa data yang hilang tanpa pesan.

Barang yang dihapus dari picker tidak ikut terkirim, dan **ketiadaannya** itulah yang dibaca server sebagai "dibatalkan" (`0084`). Mengirimnya sebagai jumlah 0 justru dilewati server tanpa efek apa pun: barangnya tetap ada, sementara orangnya sudah melihatnya hilang dari layar.

### Satu layar benar di desktop, salah di HP

iko membandingkan keduanya: dialog Edit Nota menampilkan daftar barang lengkap di desktop, tapi di HP hanya kotak kosong berlabel "Barang".

Bukan salah paham — dan bukan bug di layar itu. HP-nya masih memegang `js/core/ui.js` **versi lama** di cache HTTP (berkas di repo ini tidak punya penanda versi), sementara `nota-staff.js`-nya sudah baru dan meminta `type: 'html'`. `ui.js` lama tidak mengenal tipe itu, jatuh ke cabang terakhir, dan menggambarnya sebagai `<input type="html">` — yang browser perlakukan persis seperti `type="text"`.

Hasilnya kotak teks yang **terlihat sempurna wajar**. Tidak ada error di console, tidak ada baris merah, tidak ada apa pun yang menunjuk sebabnya. Dua perangkat, dua perilaku.

Yang saya kendalikan bukan cache-nya, melainkan **kediamannya**. Sekarang tipe yang tidak dikenal menolak menggambar dan menyebutkan alasannya, tombol Simpan menolak menyimpan dari dialog yang separuh tergambar (supaya tidak ada perubahan terkirim berdasarkan keadaan yang tidak pernah dilihat siapa pun), dan `onReady` memeriksa lebih dulu apakah wadah pickernya ada — karena lemparan di dalam `onReady` tidak terlihat di mana pun kecuali console, sementara dialognya tetap berdiri dan tombolnya tetap bisa ditekan.

Dua sabotase lolos di percobaan pertama, keduanya cacat yang sama: polanya cuma menuntut nama `TIPE_INPUT_BIASA` **ada** di berkas. Mengganti penjaganya jadi `if (false)` menyisakan namanya di deklarasi; mengganti nama deklarasinya menyisakan namanya di `.has()` yang kini menunjuk variabel yang tidak pernah ada. Keduanya mematikan penjaganya sepenuhnya.

Langkahnya di HP ada di DEPLOY.md §5g.

### Bentuk barisnya

Di dalam dialog, nama bahan **selalu** dapat barisnya sendiri. Aturan `@media` yang sudah ada melihat lebar **layar**, bukan lebar wadahnya — di dalam dialog 420px pada monitor 1440px ia tidak menyala, dan nama bahan tersisa ~110px setelah jumlah, harga, dan tombol hapus mengambil bagiannya. Yang menentukan di sini ruang wadahnya.

### Bug yang ditemukan di jalan: "+ Foto" menghapus nama supplier

`ubah_nota_terima` menimpa `supplier`, `invoice_no`, dan `notes` **tanpa syarat**. Layar yang cuma menambahkan foto tidak menyebut ketiganya, service mengubah `undefined` jadi `''`, dan `nullif('','')` menjadikannya NULL.

Jadi menekan "+ Foto" pada nota berisi *"Gerobak Telur"* menghapus nama supplier itu. Tombolnya bernama "+ Foto", toast-nya hijau, fotonya benar-benar tersimpan — dan satu-satunya yang berubah selain foto adalah tiga kolom yang tidak pernah disebut siapa pun. Baru ketahuan saat ada yang mencocokkan tagihan, dan pada saat itu nama yang terhapus sudah tidak bisa diketahui.

Aturannya sudah ada dan sudah benar untuk `photo_path` sejak `0084`. Yang salah: ia hanya dipakai pada **satu** kolom, sementara pemanggilnya memperlakukan keempatnya sama. `0119` menyamakannya, dan service berhenti mengubah `undefined` jadi `''` — keduanya diperlukan, karena PWA lama di HP staff masih memakai jalur lama sampai ia memperbarui diri.

Dua sabotase awalnya lolos, keduanya lubang di data tes saya: §4 memakai bahan yang sudah dibeli tiga kali di §1–§3 (jadi 33,75 justru benar, harapan tesnya yang salah), dan aturan `photo_path` **tidak pernah diuji sama sekali** — tidak ada satu kasus pun yang punya foto lalu diedit tanpa menyebut foto. Aturannya sudah benar sejak `0084`; yang tidak ada adalah tesnya.

- [x] **Kotak harga berformat Rupiah** dengan desimal koma — `type: 'rupiah'` di `formDialog`, dan `attachRupiahInput` di item picker
- [x] **Nota bisa diedit lewat pop up** — jumlah, harga, supplier, no. invoice, **dan barang baru bisa ditambahkan**; koreksi harga langsung menggeser biaya rata-rata
- [x] **`formDialog` bisa menanam komponen** — field `type: 'html'` + `kumpulkan()`, jadi layar tidak perlu menyalin dialognya sendiri
- [x] **Tipe isian yang tidak dikenal berteriak, bukan menyamar jadi kotak teks** — gejalanya muncul nyata: HP dengan `ui.js` lama di cache menampilkan dialog Edit Nota tanpa daftar barang, sementara desktop benar
- [x] **"+ Foto" berhenti menghapus supplier/invoice/catatan** (`0119`)

## Harga beli dari nota, dan biaya rata-rata bahan per outlet

> "di modul bahan, sisi staff app, apakah benar tidak ada input harga di terima dari supplier ... dan harga ini berpengaruh ke cost rata rata bahan"

Benar — dan bentuknya yang sudah berulang di repo ini: `goods_receipt_items.unit_cost` **sudah ada sejak `0084`**, RPC-nya sudah menerimanya, `laporan-nota.js` sudah membacanya. Yang tidak pernah ada cuma kotak isiannya, jadi kolom itu selalu NULL.

### Tiga keputusan, dan satu di antaranya membuat dua lainnya murah

Iko memilih: **per outlet**, **jadi pembanding dulu**, **rata-rata tertimbang stok**. Pilihan kedua yang membuat yang pertama murah — karena angkanya tidak masuk HPP, mesin HPP, Profitabilitas, BEP, dan halaman Owner semuanya tetap berskala BU dan **tidak disentuh sama sekali**.

HPP tetap memakai `purchase_price / purchase_qty` di Master Produk. Rata-rata nota ditampilkan di sebelahnya dengan selisih dan persennya; admin yang memutuskan kapan memperbarui master. Kalau ia langsung masuk HPP, satu salah ketik harga menggeser HPP, margin, dan pertimbangan harga jual seluruh menu yang memakai bahan itu — tanpa seorang pun menyetujuinya.

### Diputar ulang, bukan ditambahkan sedikit-sedikit

Rata-rata tertimbang bergantung pada urutan. Cara yang paling menggoda adalah memperbarui angkanya tiap kali nota disimpan — tapi nota **bisa diedit**, dan sesudah satu edit angka semacam itu tidak bisa diperbaiki tanpa mengulang seluruhnya. Yang terjadi adalah angka yang tetap terlihat wajar sambil diam-diam salah.

Jadi `hitung_biaya_rata()` memutar ulang dari `stock_movements` tiap kali. Untuk satu bahan di satu outlet itu murah, dan hasilnya selalu cocok dengan riwayat apa pun yang terjadi padanya.

Satu celah ditemukan saat menulis ini: kalau **hanya harganya** yang dikoreksi (jumlahnya tetap), `ubah_nota_terima` tidak membuat pergerakan apa pun — jadi `stock_movements` tetap memegang harga lama. Layar nota menampilkan harga yang sudah dibetulkan sementara biaya rata-ratanya masih dihitung dari yang salah. `0118` menulis ulang fungsi itu supaya koreksinya sampai.

### Pemotong komentar di audit ternyata memakan kode

Menambahkan audit baru membuka masalah yang sudah lama diam. Beberapa audit menyalin pemotong komentar dua-baris yang sama, dan pemotong itu memperlakukan `/*` **di dalam string** sebagai awal komentar:

```html
<input type="file" accept="image/*" />
```

`/*` itu menelan 37 baris kode sampai `*/` JSDoc berikutnya. Pengukuran pada empat berkas yang dipindai audit: **266, 292, 410, dan 776 karakter kode** dimakan diam-diam.

Arah kegagalannya yang membuatnya berbahaya. Pemeriksaan "harus ada X" jadi **merah** pada kode yang benar — menjengkelkan, tapi terlihat. Pemeriksaan **"X dilarang"** jadi **hijau** karena kodenya sudah terlanjur terhapus — larangannya berhenti berlaku dan tidak ada yang tahu. Persis bentuk kegagalan yang paling sering dikejar di repo ini.

Sekarang ada `tools/lib/tanpa-komentar.cjs`: pemindai karakter yang menghormati `'`, `"`, dan `` ` ``, dipakai bersama tiga audit. Batasnya ditulis terus terang — ia bukan parser JS dan tidak mengenali regex literal. Menulis penjelasannya sendiri sempat menutup blok JSDoc-nya dua kali, karena penjelasannya memuat urutan bintang-garis-miring.

- [x] **Harga satuan di nota terima** (Staff App) — opt-in di item picker, jadi transfer & retur tidak ikut punya kotak harga; total nota disebut beserta berapa baris yang belum berharga
- [x] **Biaya rata-rata bahan per outlet** (`0118`) — tertimbang stok, diputar ulang dari riwayat, tampil sebagai **pembanding** di tabel Bahan. **HPP tidak bergeser sedikit pun**
- [x] **Pemotong komentar audit diperbaiki** — versi lama memakan sampai 776 karakter kode per berkas, dan pada pemeriksaan larangan itu berarti lolos diam-diam

## Cuti: WhatsApp seisi Telegram, dan admin bisa mempersempit tanggalnya

Dua permintaan yang ternyata saling menyambung.

### WhatsApp dapat isi yang sama dengan Telegram

Telegram sudah mengirim nama, jenis cuti, rentang, jumlah hari, siapa yang memutuskan, dan catatannya. WhatsApp mengirim **satu kalimat**: *"Pengajuan cuti Anda (…) tanggal … telah DISETUJUI."*

Yang menerima WhatsApp adalah orang yang paling berkepentingan — staff yang mengajukan — dan justru dia yang mendapat versi paling miskin. Sekarang keduanya lahir dari satu modul (`pesan-cuti.js`); bedanya hanya penanda tebal (`<b>` vs `*`). Ditulis dua kali, keduanya akan menyimpang perlahan, dan yang menyimpang duluan selalu yang lebih jarang dibaca pengembangnya.

### Admin bisa menyetujui sebagian

> "rifki mengajukan tanggal 4 sampai 8, lalu yang di acc 6 sampai 8"

Sebelumnya persetujuan hanya punya dua jawaban. Kenyataannya sering di antara keduanya — dan tanpa jalan tengah, yang terjadi adalah admin menyetujui 4–8 lalu berpesan lisan "tanggal 4–5 kamu masuk ya". Kesepakatan itu tidak ada di mana pun: jadwal shift (`0113`) tetap memblokir 4–5, dan jatah cutinya terpotong 5 hari padahal yang dipakai 3.

**Hanya boleh dipersempit** (`0117`) — rentang yang disetujui wajib di dalam yang diajukan. Memperluas berarti memberi seseorang cuti pada tanggal yang tidak pernah ia minta, dan ia baru mengetahuinya dari pesan keputusan. Kalau tanggalnya harus digeser keluar: tolak, staff mengajukan ulang.

`day_count` **dihitung ulang** dari tanggal yang berlaku. Kalau ia tertinggal di angka pengajuan, jatah cuti terpotong sebesar hari yang tidak dipakai — dan baris tanggalnya sendiri sudah benar, jadi tidak ada yang terlihat janggal sampai jatahnya habis lebih cepat dari seharusnya.

Tanggal yang diajukan disalin ke kolom `*_awal` sebelum ditimpa, dan ditampilkan di **empat** tempat: daftar admin, riwayat staff, pesan WhatsApp, dan pesan Telegram. Bukan berlebihan — pesan WhatsApp bisa terlewat, terhapus, atau tidak pernah dikirim (membagikannya langkah terpisah yang bisa dibatalkan admin). Kalau layarnya sendiri cuma menulis "6–8 disetujui", staff yang mengajukan 4–8 akan mengira ia salah mengetik pengajuannya sendiri.

### Dua audit saya sendiri yang cacat

Auditnya sempat **melarang hal yang benar**: setiap `.update()` yang menyebut `status` ditolak, dan yang tertangkap adalah staff membatalkan pengajuannya sendiri — jalur sah yang tidak melewati penjagaan apa pun. Audit yang melarang hal benar akan dimatikan orang, dan audit yang dimatikan sama saja dengan tidak ada. Penandanya diganti `reviewed_by`, yang hanya ada di jalur persetujuan.

Dan dua sabotase lolos karena polanya cuma mencari kata `jejakUbah` — yang tetap ada **di deklarasinya** walau `${jejakUbah}` dibuang dari templat barisnya. Nilainya dihitung dengan benar lalu dibuang. Ironisnya komentar audit itu sudah menyebut "dihitung lalu dibuang" sebagai hal yang dijaganya.

- [x] **Teks WhatsApp = teks Telegram** untuk keputusan cuti (`pesan-cuti.js`, 13 pemeriksaan)
- [x] **Admin bisa menyetujui sebagian** (`0117`) — hanya boleh dipersempit, `day_count` dihitung ulang, tanggal asli tetap terbaca di semua layar

## Pintasan antar aplikasi jadi tautan sungguhan

> "saat saya klik kanan untuk buka di tab baru tidak bisa ... saya klik kanan tombol staff app untuk membuka staff app di tab baru, agar ada 2 yang terbuka sekaligus"

Pintasan Staff App ↔ Admin Portal ↔ Owner adalah `<button>` yang memanggil `window.location.href`. Untuk klik biasa ia bekerja sempurna, jadi tidak ada yang terasa salah — sampai seseorang mencoba membuka dua aplikasi berdampingan.

Yang hilang diam-diam pada `<button>`: klik kanan → "Buka tautan di tab baru" (menunya tidak muncul sama sekali), klik tengah, Ctrl/Cmd+klik, seret ke bilah tab, dan salin alamat tautan. Kelimanya didapat gratis dari `<a href>`, **tanpa satu baris JavaScript**.

Kedelapan pintasan sekarang `<a href>`, dan penangan kliknya **dibuang** — bukan sekadar dibiarkan. Menjadikannya tautan tapi tetap memasang `addEventListener('click', … location.href)` justru merusaknya lagi dengan cara yang lebih membingungkan daripada bug aslinya: penangan itu berjalan juga saat Ctrl/Cmd+klik, jadi tab **lama** ikut berpindah halaman sementara tab barunya terbuka — orangnya kehilangan layar yang sedang ia kerjakan.

Dua sabotase lolos di percobaan pertama, keduanya kelemahan substring yang sudah beberapa kali muncul di repo ini: `.app-switch a` masih cocok dengan `.app-switch a span` yang tetap ada walau aturan dasarnya dihapus, dan `\b` sesudah `.tombol-tautan` adalah batas kata **sebelum** tanda hubung — sehingga ia cocok dengan `.tombol-tautan-x` yang sudah tidak dipakai siapa pun. Auditnya sekarang menuntut selektornya diikuti `{` atau `,`, artinya benar-benar kepala sebuah aturan.

- [x] **Staff App / Admin Portal / Owner bisa dibuka di tab baru** — `<a href>` tanpa penangan klik, dikunci `audit-pindah-aplikasi.cjs`

## "Beras 17.280 gr, takaran 200 gr, tapi bahan habis"

> "kenapa di menu, bahan yang ada stock nya ... yaitu beras, tetapi dia jadi pembatas untuk menjadi menu ini dihitung sebagai bahan habis"

Dugaan awal iko — bahan itu dibagi ke resep menu yang tidak dijual di outlet ini — **tidak benar dalam bentuk yang ia sebut**, dan modul hitungnya dijalankan langsung untuk membuktikannya, bukan disimpulkan dari membaca:

| Keadaan | Hasil |
|---|---|
| Beras dipakai 3 menu, **tidak ada rencana** diisi | bisa **86** |
| Menu lain punya rencana 0 | bisa **86** |
| Menu lain diisi rencana 40 + 46 porsi | bisa **0** |

Berbagi resep tidak memakan stok sama sekali; yang memakan adalah **angka rencana yang diisi**. Tapi kekhawatirannya benar dalam bentuk yang lebih buruk: `rencana` diambil dari `menu_plans` **outlet ini, hari ini** — dan sebelum `0115`, seluruh 162 menu tampil di setiap outlet, jadi rencana untuk menu yang outletnya tidak jual sangat mudah terisi. Rencana itu tetap memotong stok setiap kali layar dibuka.

**Dan `0115` justru memperburuknya.** Setelah pembatasan outlet aktif, baris menu itu tidak muncul lagi — stoknya tetap termakan sementara penyebabnya tidak ada di layar mana pun untuk dilihat, apalagi dikosongkan. Pola yang sama yang berulang di repo ini, kali ini saya sendiri yang membuatnya.

### Tiga perbaikan, dan ketiganya diperlukan

1. **`petaPerkiraan` menerima `aktif`** — rencana menu yang tidak dijual di outlet itu berhenti dipotong. Ini yang membuat angkanya benar *sekarang*, tanpa menunggu apa pun. `aktif = null` (belum/gagal dimuat) sengaja **tidak menyaring**: menyaring dengan himpunan kosong membuat semua rencana lenyap dan tiap menu terlihat lebih longgar dari sebenarnya — terlalu optimis, arah kesalahan yang paling merugikan di layar ini.
2. **Panel bahan dapat kolom Sisa** (`rincianBahanMenu`). Sebelumnya kolom Stok menampilkan angka **mentah** sementara vonis "bahan habis" dan tanda "pembatas" dihitung dari **sisa** — dua angka untuk satu hal di layar yang sama, dan yang menentukan tidak pernah ditampilkan. Ditambah satu blok "Kenapa sisanya berkurang" yang menyebut **menu mana** yang memakannya, karena "sisa 120 gr" masih menyisakan pertanyaan yang tidak punya jawaban di layar mana pun.
3. **`0116` membersihkan datanya** — `set_menu_outlet` dan versi massalnya menghapus `menu_plans` yang sudah tidak berlaku, **hari ini dan ke depan saja**. Rencana tanggal lampau adalah catatan, dan pengaturan tampilan tidak boleh menulis ulang masa lalu (aturan yang sama seperti penjualan di `0115`).

Pembersihannya dipanggil **sesudah** pembatasannya tersimpan, dan menyapu **seluruh** outlet BU: yang perlu dibersihkan justru outlet yang baru saja *dikeluarkan* dari daftar, dan outlet itu menurut definisinya tidak ada di daftar yang dikirim.

Satu sabotase lolos di percobaan pertama, dan lagi-lagi cacat tesnya: pemeriksaan "menu itu sendiri tidak disebut sebagai pemakan" hijau karena menu itu **rencananya 0**, jadi barisnya tidak pernah sampai ke penjaga yang diuji. Data tesnya diperbaiki, bukan penjaganya.

- [x] **Perkiraan "bisa dibuat" tidak lagi dipotong menu yang tidak dijual di outlet itu** (`0116`) — plus kolom **Sisa** dan keterangan menu mana yang memakan bahan pembatasnya

## Menu bisa dibatasi ke outlet tertentu — tanpa mengubah apa pun yang sudah ada

> "di menu apakah bisa dipilih menu ini aktif di outlet mana saja, tetapi defaultnya aktif di semua outlet ... karena ada outlet yang tidak jual menu A dan outlet lain jual, agar staff tidak bingung"

Layar Penjualan menampilkan **seluruh 162 menu** milik BU, apa pun outletnya. Staff outlet yang tidak menjual sebagian besar di antaranya harus menyaringnya sendiri dengan ingatan, tiap hari.

### Daftar izin, bukan daftar larangan

`menu_outlet_aktif` (`0115`) menyimpan "menu M dijual di outlet O". Menu **tanpa satu baris pun** aktif di semua outlet. Bentuk ini dipilih karena tiga hal langsung didapat tanpa menulis satu baris data pun: 162 menu lama berperilaku persis seperti sebelumnya (tidak ada backfill — tempat kesalahan diam-diam paling sering lahir), menu **baru** otomatis muncul di mana-mana, dan outlet **baru** otomatis mendapat seluruh menu yang tidak dibatasi. Dengan daftar larangan, ketiganya harus didaftarkan manual, dan yang terlupa hilang tanpa jejak.

### Sisi tajamnya, dan di mana dijaga

"Kosong berarti semua" punya satu jebakan: **mencabut centang terakhir** membalik arti dari "hanya AB Sentul" jadi "semua outlet" — kebalikan persis dari maksud orang yang baru saja mencabutnya.

Penjagaannya sengaja **di layar, bukan di data**. Di tingkat data, "tidak ada baris" memang harus berarti "tidak dibatasi", kalau tidak ketiga keuntungan di atas runtuh. Layarnya yang menanyakan maksud secara terpisah — dua tombol, "Aktif di semua outlet" vs "Hanya outlet terpilih" — dan menolak menyimpan pilihan kedua tanpa satu pun outlet, dengan alasan yang menyebut akibatnya.

### Dua bug ditemukan oleh tesnya sendiri, bukan oleh saya

**Yang pertama, di `set_menu_outlet_massal`.** Menu yang hanya dijual di Sentul, lalu dicabut dari layar Sentul, saya ubah jadi "di semua outlet **kecuali** Sentul". Terbalik total: menu yang seharusnya berhenti dijual justru muncul di seluruh outlet yang tidak pernah menjualnya. Akarnya: ada satu keadaan yang model ini **tidak bisa nyatakan** — "tidak dijual di mana pun". Sekarang ditolak dengan menyebut nama menunya, sebelum satu baris pun berubah, bukan ditebak. Menonaktifkan menu sepenuhnya keputusan berbeda, dan tempatnya di Master Produk.

**Yang kedua tidak terlihat oleh `audit-syntax`.** `menu-outlet.admin.js` mengimpor `sayaAdminBu` dari berkas yang tidak mengekspornya. Sintaksnya sah, jadi 162 berkas lulus — ledakannya baru terjadi di browser saat tab itu dibuka, sebagai layar kosong tanpa penjelasan. Modul layar hanya dimuat ketika tabnya dibuka, jadi kesalahan seperti ini bisa duduk berminggu-minggu. `audit-import-ekspor.cjs` sekarang memeriksa 1.442 nama impor.

### Satu keputusan yang mudah dikira kelalaian

Layar admin per menu memakai `listOutletsForBu` — **seluruh** outlet BU, bukan `listOutletsSayaKelola`. Bukan karena mengabaikan `audit-outlet-tulis`: `set_menu_outlet` mengganti **seluruh** daftar dalam satu langkah, jadi kotak centang yang tidak lengkap akan **menghapus** outlet yang tidak terlihat dari daftar izin menu itu. Daftar tidak lengkap pada layar "ganti semuanya" bukan pembatasan izin — ia penghapusan data yang tidak terlihat siapa pun. Wewenangnya dijaga di tempat yang benar: `sayaAdminBu()` di layar, `is_bu_admin()` di dalam RPC.

Kalau daftar pembatasan gagal dimuat, kolom Outlet menulis `?` dan blok pengaturannya tidak ditampilkan sama sekali — menampilkan "Semua outlet" untuk menu yang sebenarnya dibatasi akan membuat admin menghapus pembatasan yang tidak pernah ia lihat. Di sisi Staff App kebalikannya: gagal memuat berarti daftar tampil **utuh**, karena layar penjualan yang kosong terbaca sebagai aplikasi rusak oleh orang yang sedang menutup shift.

- [x] **Menu aktif per outlet** (`0115`) — bawaannya semua outlet; bisa diatur per menu di tab Menu atau massal per outlet di tab **Menu per Outlet**; menu yang tidak aktif hilang dari Penjualan & modul Menu di Staff App, dan **penjualan yang sudah tercatat tidak tersentuh sama sekali**

## Order masuk yang sudah disiapkan tidak lagi menipu

> "saat nomor order masuk sudah dibuat menjadi draft ... tidak ada staff yang mengisi di tab order masuk, padahal sudah jadi draft, walaupun memang saat di tap buat draft akan ditolak, tetapi ini akan jadi pekerjaan sia sia"

`siapkan_order_jadi_draft` (`0103`) **sengaja** tidak menutup ordernya — draft belum berangkat, dan menutup order untuk barang yang masih di rak membuat outlet pemesan mengira pesanannya beres. Keputusan itu benar dan tidak diubah. Yang salah adalah layarnya: ordernya tetap tampil lengkap dengan kotak isian jumlah, staff CK bisa mengisi belasan baris, lalu baru **di detik terakhir** ditolak server.

Penolakannya sendiri load-bearing — ia yang mencegah dua nomor SJ untuk satu order. Tapi penjagaan yang benar di tempat yang terlambat tetap membuang pekerjaan orang.

Sekarang order yang sudah punya draft digambar sebagai **kartu yang sama sekali berbeda**: diredupkan, berlabel `SUDAH JADI DRAFT`, menyebut nomor SJ-nya dan siapa yang menyiapkan — dan **tanpa satu pun kotak isian**. Itu bagian yang menentukan: selama kotaknya masih ada, mengisinya tetap terasa seperti pekerjaan yang wajar. Satu-satunya jalan yang ditawarkan kartu itu adalah jalan yang benar, dan jalan itu **langsung membuka draftnya** — bukan sekadar memindahkan orang ke daftar draft yang harus ditelusuri lagi. Draft yang baru saja dibuat dari tombol "Siapkan & Buat Draft SJ" juga ikut terbuka sendiri.

Satu keputusan yang mudah terlewat: kalau daftar draft **gagal dimuat**, peta kosong — dan peta kosong tidak bisa dibedakan dari "belum ada draft". Menyamakan keduanya berarti layar berkata "silakan kerjakan" dengan yakin pada order yang sudah disiapkan, mengulang persis pekerjaan sia-sia yang sedang diperbaiki. Jadi ada keadaan ketiga, `'tidak-tahu'`, yang mengaku di kepala daftar.

Aturannya dipisah ke `order-draft.js` (9 pemeriksaan) dan kabelnya dikunci `audit-order-sudah-draft.cjs`; 9 sabotase, semuanya tertangkap. Auditnya sendiri sempat memarahi kode yang sudah benar — kata `return` yang ia temukan paling awal ada **di dalam komentar** yang menjelaskan penjaganya. Ini kali ketiga dalam beberapa putaran terakhir pemindai teks tersandung komentar; sekarang selalu dibuang lebih dulu.

- [x] **Order masuk menunjukkan mana yang sudah jadi draft** — kartunya berbeda, tanpa kotak isian, dan mengetuknya langsung membuka draft surat jalannya
- [x] **Cari nama produk di Riwayat Stok (Admin Portal)** — menyaring sambil diketik tanpa menyentuh jaringan, dan namanya diambil dari **baris pergerakannya**, bukan dari master: baris milik produk yang sudah dihapus tetap bisa ditemukan dengan mengetik nama yang tertulis di layar (`riwayat-cari.js`, 8 pemeriksaan, 3 sabotase)
- [x] **Ganti outlet mengganti semuanya** — `stockMap` dipasang ulang (bukan dibuang), panel opname ikut ditutup supaya hitungan tidak masuk ke sesi outlet lain, dan penggambaran panel yang ketinggalan berhenti sendiri alih-alih menimpa layar dengan sesi outlet lama
- [x] **Cuti terhubung ke jadwal shift** (`0113`) — cuti/sakit/PH yang disetujui muncul di Staff App maupun Admin Portal, dibaca dari pengajuan (bukan disalin, jadi pembatalan langsung terpantul), sel admin terkunci saat cuti disetujui, dan shift yang tertutup cuti tetap disebut supaya lubangnya terlihat
- [x] **Opname: stok sistem dibaca server** (`0114`) — layar tidak lagi mengirim potretnya sendiri, jadi peta stok yang basi tidak bisa lagi mengubah penyesuaian jadi penambahan (nanas 6.400 dihitung 4.600 sempat jadi 11.000); ditambah `opname_potret_basi()` untuk memeriksa sesi lama sebelum ditutup
- [x] **Tabel stok diurut dari yang paling sedikit** — minus di atas, stok tak diketahui di bawah, nama sebagai pemecah seri; satu aturan dipakai Staff App & Admin Portal
- [x] **Halaman Owner (`owner.html`)** — dibuka super admin, KPI empat kelompok, **BEP ditimbang bauran penjualan nyata**, Pricing Engine tiga metode, dan **tanda tangan online** dengan Lembar Pengesahan + tombol Tolak beralasan
- [x] **Kartu Inventory di Staff App jadi "Bahan"** — hanya labelnya, lewat `pakaiLabelStaff()`; nama di tabel `modules` tidak diubah karena juga dipakai layar admin

## Rincian mutasi kas: per item, bukan per nota

> "rincian mutasi kas, yaitu keluar masuk saldo, dengan rincian … saya filter pemegang kas iis, kantong kas kas iis ck, lalu disana akan muncul rincian per bahan dan per keluar, seperti lombok 1 kg 10.000, karcis parkir 1 5000, jadi bukan per nota, tetapi per item … saya ingin semua muncul dengan mapping, bahan bila dikeluarkan dari modul bahan, lalu bila keluar dari cash ledger sesuai dengan mapping nya"

Laporan **Kas per Pemegang** yang sudah ada menjawab pertanyaan lain: satu baris per **entri**. Pembayaran nota tampil sebagai *"Pembayaran nota NT-0012 — Rp1.240.000"*, dan isi belanjaannya tidak ada di sana sama sekali. Pertanyaan "bulan ini kas Iis habis untuk apa saja" karenanya hanya bisa dijawab dengan membuka nota satu per satu.

`0140` menambahkan `rincian_mutasi_kas()`, yang memecah tiap entri kas menjadi baris-baris itemnya:

| Sumber | Isinya | Mapping kategorinya |
| --- | --- | --- |
| **Bahan** | satu baris `goods_receipt_items` dari nota yang dilunasi entri itu | kategori kas entrinya, atau `Pembelian bahan` |
| **Kas** | entri buku kas yang tidak melunasi nota apa pun — parkir, bensin, setoran, transfer, pindah antar kantong, penyesuaian nota | kategori kas yang dipilih saat mencatat |

Filternya: **pemegang kas + kantong + outlet peruntukan + kategori + periode**, dengan Export PDF & Excel yang sudah ada di kerangka Laporan.

### Pembedanya `payment_entry_id`, bukan `untuk_nota`

Ada kolom `cash_entries.untuk_nota` yang kelihatannya persis untuk ini. Memakainya salah, dan salahnya senyap: entri **penyesuaian** dari `koreksi_nota`/`batalkan_nota` (`0131`) juga ber-`untuk_nota` true, padahal tidak ada nota yang menunjuknya. Ia akan ikut disaring keluar dari bagian kas-ledger sekaligus tidak punya baris bahan untuk dipecah — dan yang hilang dari laporan justru **koreksinya**, bagian yang paling perlu terlihat.

Jadi yang dipakai adalah pertanyaan sungguhannya: *apakah ada nota yang menunjuk entri ini lewat `payment_entry_id`?*

### Satu entri, dua nilai, dan lima belas ribu yang tidak pernah terjadi

Nota yang **dikoreksi sesudah dibayar** membuat tiga angka hidup bersamaan:

- entri pembayarannya bernilai total **lama** — uang yang benar-benar keluar hari itu;
- isi notanya sekarang bernilai total **baru**;
- selisihnya berjalan lewat entri **penyesuaian** tersendiri.

Menjumlahkan baris bahan begitu saja menghitung selisih itu **dua kali**: sekali di baris bahannya, sekali di entri penyesuaiannya. Nota Rp185.000 yang dikoreksi jadi Rp200.000 muncul sebagai Rp215.000 keluar — dan tidak ada satu pun angka di layar itu yang terlihat salah.

Karena itu RPC-nya ikut mengembalikan `entry_amount`, nominal entri induknya, dan `mutasi-kas.js` mencocokkan tiap kelompok baris bahan dengannya. Bedanya **ditulis sebagai baris tersendiri** yang menyebut sebabnya, bukan ditelan. Pada nota yang tidak pernah dikoreksi, baris itu tidak pernah muncul.

Satu perkecualian yang sengaja: kalau ada baris **belum berharga** di kelompok itu, rekonsiliasinya dibatalkan. Selisihnya sudah punya penjelasan — harganya memang belum diisi — dan menuliskannya sebagai "koreksi nota" berarti menuduh hal yang tidak terjadi. Jumlah baris tanpa harga disebut di catatan laporan.

### "Kas Utama" bukan "semua kantong"

Uang pemegang berjatah satu kantong berada di `account_id` **NULL**. NULL juga yang berarti "jangan saring kantongnya" — jadi satu parameter tidak bisa mewakili dua pertanyaan itu sekaligus. `p_tanpa_kantong boolean` yang membedakannya; layar mengirim penanda `'utama'` dari dropdown dan menerjemahkannya sebelum memanggil. Sentinel uuid nol **tidak** dipilih: ia terlihat seperti id sungguhan di log, di URL, dan di kepala orang yang membacanya enam bulan lagi.

Dropdown kantongnya diisi `kantong_kas_terlihat()` — diturunkan dari entri yang memang terlihat, bukan dari `daftar_kantong_kas()` (`0121`) yang super-admin saja. Daftarnya ikut menyempit saat pemegangnya dipilih; tanpa itu, kantong milik orang sebelumnya tetap terpilih dan hasilnya kosong tanpa sebab yang terlihat di layar.

### Yang sengaja tidak muncul di sini

Nota yang dilunasi **Pusat** (`payment_source = 'pusat'`, `0125`) tidak meninggalkan satu baris pun di `cash_entries`. Ia memang tidak menyentuh kas siapa pun, jadi ia bukan mutasi kas — pertanyaan "berapa total belanja bahan bulan ini" dijawab laporan **Bahan Masuk** di modul Bahan, dan catatan laporannya mengatakan itu alih-alih membiarkan orang menyimpulkan sendiri.

Aturan keterlihatannya ditarik ke `boleh_lihat_kas(holder, outlet)` dan dipakai bersama `laporan_kas_user` (`0063`) — bukan disalin. Dua salinan aturan izin cepat atau lambat berbeda, dan bedanya muncul sebagai baris yang hilang tanpa pesan apa pun.

- [x] **Rincian Mutasi Kas per item** (`0140`) — 30 sabotase

## Kas: kepala yang tinggal diam, dan nomor nota yang bisa diketuk

> "saya ingin header berisi saldo dan tombol tombol di freeze dan tabel riwayat saya bisa di scroll / lalu nomor nota di kolom keterangan saya ingin bisa di klik atau tap dan saat di klik muncul pop up rincian nota nya dan foto nota"

### Yang menggulir sekarang cuma riwayatnya

Saldo dan tombol Kas Masuk/Keluar/Transfer dipakai berulang kali; riwayatnya panjang. Sebelum ini, memeriksa riwayat lalu mencatat pengeluaran berarti menggulir balik ke atas tiap kali — dan saldo yang tidak terlihat saat menekan "Kas Keluar" justru angka yang sedang dipertimbangkan orangnya.

Tinggi wadah riwayat **diukur** (`ukurRiwayat`), bukan dipatok `60vh`: tinggi kepalanya berubah-ubah karena rincian kantong muncul kalau jatahnya lebih dari satu, dan panel Kelola Kas bisa dibuka. Angka tetap akan meninggalkan ruang kosong di satu keadaan dan memaksa halaman ikut menggulir di keadaan lain.

Judul kolomnya ikut dibekukan. Riwayat yang digulir tanpa itu kehilangan "Jumlah" dan "Outlet" sesudah sepuluh baris, dan angka tanpa judul kolom bisa dibaca sebagai kolom yang salah.

**Semuanya di dalam `@media (min-width: 561px)`.** Di bawah ambang itu barisnya sudah jadi kartu dan `.table-scroll` sengaja `overflow-x: visible`; menyetel `overflow-y` di sana memaksa `overflow-x` ikut jadi `auto` — persis jalan masuk bug "tombol melebarkan halaman" yang sudah pernah diperbaiki.

### Nomor notanya dicocokkan, bukan ditebak

Keterangan kas adalah teks bebas: *"Pembayaran nota TRM-260912-56F0"*, *"Pembayaran nota TRM-1, TRM-2"*, *"Penyesuaian nota TRM-3 — koreksi isi nota"*, atau kalimat yang diketik orangnya sendiri. Yang dicari **bukan polanya** melainkan kode nota yang memang terkait dengan entri itu — jadi tidak ada regex yang bisa salah mengenali.

Dua keputusan di `keterangan-nota.js`:

- **Kode terpanjang menang saat posisinya seri.** `TRM-1` adalah awalan `TRM-12`. Kalau yang pendek dicocokkan lebih dulu, ia memotong yang panjang di tengah dan sisanya (`2`) jadi teks biasa — yang terlihat cuma nomor yang sedikit terpotong, dan yang terbuka saat diketuk adalah **nota yang lain**.
- **Nota yang kodenya tidak tertulis tetap ditawarkan**, sebagai baris "Nota:" kecil di bawah keterangannya. Keterangan boleh diganti orangnya saat membayar ("Belanja mingguan"), dan satu entri bisa melunasi lima nota sementara kalimatnya menyebut dua.

### Dua jalur, dan kenapa satu saja tidak cukup

Entri yang **melunasi** nota ditunjuk lewat `goods_receipts.payment_entry_id`. Entri **koreksi** dari `koreksi_nota`/`batalkan_nota` (`0131`) menyebut notanya sendiri lewat `cash_entries.penyesuaian_nota` dan **tidak ditunjuk siapa pun**. Memakai jalur pertama saja membuat baris "Penyesuaian nota TRM-…" tidak punya nota untuk dibuka — padahal nomornya tertulis persis di layar. Kegagalannya senyap: tulisannya cuma tidak bisa diketuk.

### Dialognya dibuka dulu, fotonya menyusul

URL bertanda tangan butuh satu perjalanan ke server. Menunggunya sebelum membuka dialog berarti mengetuk nomor nota **tidak menghasilkan apa pun** selama satu-dua detik — dan orang akan mengetuknya lagi.

Foto yang tidak bisa dibuka **punya sebab, dan sebabnya dikatakan**: kebijakan `receipt-photos` (`0084`) menuntut wewenang di **outlet** notanya, bukan sekadar di BU-nya. Pemegang kas yang kantongnya dibebani staff outlet lain (`0120`/`0126`) memang bisa melihat notanya tapi tidak fotonya — keadaan yang sah, dan yang harus ditulis alih-alih ditampilkan sebagai ikon gambar rusak, yang terbaca seperti "notanya tidak ada".

Nilai tiap baris lewat `hargaBeliBaris()` — rumus yang sama dengan `nota_ringkas` di server. Dialog ini dibuka justru saat orang menyandingkan pengeluaran kasnya dengan tagihan supplier; mengalikan balik dari `unit_cost` meleset ribuan rupiah pada qty yang tidak membagi habis, dan tidak ada satu pun angka di layar yang akan terlihat salah.

Gagal mengambil notanya **tidak boleh mengosongkan riwayat kas**. Angka yang benar hilang demi tautan yang cuma pelengkap adalah pertukaran yang salah arah.

Satu sabotase sempat lolos, dan sebabnya sudah berulang di repo ini: auditnya cuma menuntut kata `photo_path` **muncul di berkasnya**, sementara `riwayatNota` dan parameter `p_photo_path` masih memuatnya beberapa ratus baris jauhnya. Pemeriksaannya kini dipersempit ke isi `KOLOM_NOTA_RINGKAS` saja, dan keempat kolom yang dibutuhkan dialog diperiksa satu per satu.

- [x] **Kepala Kas dibekukan & nomor nota bisa diketuk** — 39 sabotase

## Kolom Outlet yang kosong, dan kas yang akhirnya bisa dibetulkan

> "di staff app, ada kolom yang kosong, ini diinput oleh outlet diluar pemegang kas tapi memakai kantong kas dia … keluarkan modul kas dari tab modul user agar berdiri sendiri, dan bisa diakses selain super admin … buat aksi untuk edit dan hapus … dengan keterangan diedit atau dihapus oleh user siapa, tanpa melihat basis outlet"

### Kolomnya kosong karena izin, bukan karena data

Risma (Serpong) menerima barang untuk outletnya dan membayarnya dari kantong **Kas Iis CK**. `bayar_nota` menyimpan `outlet_id` = outlet **notanya**, jadi datanya benar: entri itu memang berperuntukan Serpong.

Yang salah adalah cara layar membacanya. Riwayat kas mengambil nama outlet lewat embed PostgREST (`outlets!outlet_id(name)`), dan `outlets_select` (`0001`) menuntut `has_outlet_scope`. Iis hanya bercakupan di Central Kitchen, jadi baris outlet Serpong **tidak terbaca olehnya** — PostgREST tidak menolak permintaannya, ia hanya mengembalikan `null` untuk embed itu.

Kolom kosong, tanpa satu pun error, untuk data yang lengkap. Jalan keluarnya bukan melonggarkan `outlets_select` — itu membuka seluruh daftar outlet demi satu kolom. `riwayat_kas_saya()` (`0141`) menyelesaikan namanya di server, persis seperti `laporan_kas_user` (`0063`) sudah melakukannya.

### "Hapus" berarti dicoret, dan itu bukan kompromi

Yang diminta adalah jejak *dihapus oleh siapa*. Baris yang benar-benar hilang tidak bisa menyimpan keterangan apa pun tentang dirinya sendiri — jadi hapus permanen dan permintaan itu saling meniadakan. Entri yang dicoret **tetap ada**, ditandai, dan berhenti menghitung saldo.

Konsekuensinya harus dikatakan: **setiap** tempat yang menjumlahkan `cash_entries.amount` wajib ikut menyaring `dicoret_at is null`. Satu yang terlewat tidak melempar error — ia cuma menjawab angka yang berbeda dari tetangganya, dan yang membacanya tidak punya cara tahu mana yang benar. Karena itu kelimanya dikerjakan sekaligus di `0141`: `cash_balances`, `cash_account_balances`, `daftar_kantong_kas` (`0121`), `laporan_kas_user` (`0063`), dan `rincian_mutasi_kas` (`0140`).

### Admin BU boleh — pembalikan sadar dari `0040`

`0040` menulis: *"Admin BU tidak lagi bisa melihat kas siapa pun — kas dianggap data tingkat organisasi."* Itu dibalik di sini, dan pembalikannya disengaja.

Cakupannya tetap sempit: admin BU melihat kas orang yang punya keanggotaan **di BU yang ia admini**, bukan seluruh organisasi. Yang berubah cuma satu — kas berhenti jadi rahasia super admin.

`boleh_koreksi_kas()` memakai `is_bu_admin` **tanpa menyebut outlet sama sekali**, dan auditnya melarang kata `outlet` muncul di dalamnya.

Alasan yang saya tulis pertama kali untuk larangan itu **salah**, dan sabotasenya yang membuktikannya. Saya menulis bahwa syarat outlet akan menutup kasus Seruni — lalu sabotase yang menambahkan `has_outlet_scope` ke fungsi itu **lolos**: `has_outlet_scope` (`0001`) ternyata sudah memperlakukan bu_admin sebagai bercakupan di **seluruh outlet BU-nya**, jadi syarat itu tidak mengubah apa pun untuk Seruni.

Alasan yang sebenarnya lebih dalam: **kas masuk tidak punya outlet peruntukan** (`0063`). Aturan apa pun yang menyeret outlet **entrinya** — kesalahan yang jauh lebih mudah dilakukan orang ("sekalian pastikan ia admin outletnya") — membuat `is_admin_of_outlet(x, NULL)` selalu false, dan **seluruh baris kas masuk** berhenti bisa dikoreksi siapa pun, termasuk pemegangnya sendiri. Kas keluar tetap jalan, jadi setengah fiturnya mati tanpa satu pun error. Sabotasenya sekarang menyasar itu, dan tertangkap.

Di menu, Kas dikeluarkan dari grup **User** dan `superAdminOnly`-nya dicabut. Dua-duanya perlu: grup User kini khusus super admin, jadi Kas yang duduk di dalamnya ikut tersembunyi dari orang yang justru sedang diberi aksesnya.

### Entri pembayaran nota tidak bisa disentuh dari modul Kas

Nominalnya milik notanya. Mengubahnya dari sini meninggalkan nota berstatus **LUNAS** dengan angka yang sudah tidak cocok, dan tidak ada satu pun layar yang akan menunjukkan ketidakcocokan itu.

Jalurnya sudah ada dan menangani stok sekalian: **Bahan → Nota Terima → Batalkan Pembayaran**. Penolakannya **menyebut jalur itu**, bukan sekadar berkata tidak boleh — penolakan tanpa jalan keluar terbaca sebagai aplikasi yang rusak. Hal yang sama berlaku untuk transfer & pindah antar kantong (berpasangan dengan baris di kas lain) dan entri penyesuaian nota (`0131`).

Tombolnya tetap **digambar, mati, dengan sebabnya di tooltip**. Menyembunyikannya berarti orang mencari tombol yang ada di baris sebelahnya, tidak menemukannya, dan menyimpulkan aplikasinya rusak.

### Satu jebakan yang hampir terulang

`ubah_kas` menulis **penuh** — tidak ada parameter yang berarti "jangan sentuh". Dialog admin hanya menyunting nominal, keterangan, dan outlet; kalau ia tidak mengirim ulang kategori, jumlah barang, dan satuannya, ketiganya akan **terhapus** saat orang membetulkan satu salah ketik. Itu bug `0119` ("+ Foto menghapus supplier") dalam bentuk lain, dan `listCashEntriesAdmin` karena itu mengambil kolom yang layarnya sendiri tidak tampilkan.

Satu sabotase sempat lolos, dan sebabnya kecil sekali: auditnya mencari kebijakan `cash_entries_select_bu_admin`, sementara sabotasenya menamainya `cash_entries_select_bu_admin_nonaktif` — nama yang dicari masih jadi **awalan** nama barunya, jadi `indexOf` tetap menemukannya dan seluruh pemeriksaan di bawahnya lulus untuk kebijakan yang sudah tidak ada. Sekarang namanya disebut lengkap sampai ` on cash_entries`.

- [x] **Koreksi kas + akses admin BU** (`0141`) — 44 sabotase

## Master Produk bisa diunduh — dan diunggah kembali

> "sediakan export excel di master produk, untuk saya mendownload data bahan dan produk dari berjaya hub"

**Tidak perlu migration.** Tombol **⇩ Export Excel** di Master Produk → Produk, di samping Template dan Import Excel.

### Sembilan kolom pertamanya bukan pilihan bebas

Kolom 1–9 sama persis dengan `template-produk.csv` — judulnya, urutannya, dan ejaan tipenya (*Bahan Baku* / *Setengah Jadi* / *Menu*, yang dikenali `TYPE_MAP` pengimpor).

Sebabnya: *"download data"* hampir selalu berarti *"sunting di Excel lalu masukkan lagi"*. Berkas ekspor yang judul kolomnya bergeser sedikit **tidak gagal dengan jelas** — ia terimpor sebagian, kolom yang judulnya tidak dikenali dibaca sebagai kosong, dan harga beli ratusan produk lenyap tanpa satu pun pesan.

Karena itu judulnya tidak ditulis dua kali: `KOLOM_PRODUK` memakai `KOLOM_IMPOR` apa adanya, dan audit membandingkan `KOLOM_IMPOR` **langsung dengan baris template di `product-import.js`** — bukan dengan daftar ketiga yang ditulis ulang di auditnya. Sabotase menjaga kedua arah: judul ekspor yang bergeser, **dan** template yang berubah lalu ekspornya tertinggal.

Kolom sesudahnya — HPP/Satuan, Margin, Margin %, Status, Catatan — turunan. Pengimpor mengabaikan kolom yang tidak dikenalnya, jadi keduanya aman dalam satu berkas.

### Kosong itu dua arti, dan keduanya tidak boleh tertukar

| Di mana | Kosong ditulis | Artinya |
| --- | --- | --- |
| Kolom 1–9 (bisa diimpor) | sel **kosong** | belum diisi |
| Kolom turunan | **"-"** | tidak bisa dihitung |

Menulis "-" di kolom impor membuat orang mengetiknya balik apa adanya lalu mengunggahnya. Mengosongkan kolom HPP membuatnya terlihat seperti isian yang terlupa, padahal ia memang tidak bisa dihitung — dan kolom **Catatan** menyebut sebabnya per baris: *"Harga beli belum diisi"*, *"Isi per Satuan Beli belum diisi"*, *"Belum punya resep, atau ada bahannya yang belum berharga"*, peringatan **harga terlihat terbalik** (dipakai apa adanya dari `harga-curiga.js`, bukan ditulis ulang), dan *"Produk nonaktif"*.

Catatan itu **tidak** memanggil `sebabHppKosong()`. Fungsi itu membangun ulang seluruh graf resep tiap panggilan; untuk 785 produk berarti 785 pembangunan graf, dan tabnya menggantung belasan detik tanpa satu pun tanda. Yang ditulis di berkas adalah sebab yang bisa dibaca dari barisnya sendiri — penjelasan berantainya tetap ada di layar.

### Berkasnya mengaku kalau ia sebagian

Ekspor **mengikuti saringan yang sedang aktif** — sama seperti export PDF di modul Kas, karena berkas yang isinya berbeda dari yang dilihat orangnya adalah perbedaan yang tidak akan pernah ia sadari. Saringannya dibaca dari kotak isiannya sendiri, bukan dari salinan di memori.

Dan subjudulnya menyebutnya: *"Saringan: Menu · Minuman · 2 dari 785 produk"*. Berkas 40 baris yang terkirim lewat WhatsApp tidak punya cara lain memberi tahu penerimanya bahwa ada saringan yang aktif.

Sheet kedua, **Rekap**, menjawab pertanyaan yang biasanya jadi alasan orang mengunduh master: *mana yang belum lengkap*. Per tipe × kategori: jumlah, nonaktif, belum ada HPP, menu tanpa harga jual, dan harga beli yang perlu dicek. Kategori kosong jadi kelompok sendiri — kalau ia menyatu dengan kategori lain, ia tidak akan pernah dibetulkan.

- [x] **Export Excel Master Produk** — 28 sabotase

## Satu judul kolom yang mengalikan HPP 1800 kali

> "sediakan juga export excel untuk bagian resep"

Tombolnya **sudah ada** — **⬇ Excel** di tab Resep, sejak lama. Yang ditemukan saat memeriksanya jauh lebih penting daripada menambah tombol kedua.

### Bug-nya

Pengimpor resep membaca kolom berdasarkan **nama**: `r['yield']`, `r['bahan']`, `r['jumlah']`. Kolom di berkas hasil ekspor bertuliskan **`Hasil/Yield`**.

Nama itu tidak pernah ditemukan. `num(undefined)` → `null`, dan `g.yield` tetap di nilai bawaannya: **1**.

Jadi berkas yang diunduh dari tab Resep, diisi, lalu diunggah kembali — untuk mengisi resep yang kosong karena penyimpanan terputus (`0082`), atau untuk menyalin resep ke BU baru — menyetel yield **1800 menjadi 1**. HPP produknya lalu 1800 kali lipat, dan harga jual ditentukan di atasnya.

Tidak ada error. Tidak ada baris merah. Impornya melaporkan berhasil.

Yang membuatnya bertahan lama: berkas itu **hampir** benar. Empat dari lima kolom yang dibaca pengimpor sudah cocok (`Produk`, `Varian`, `Bahan`, `Jumlah`), jadi resepnya memang masuk — cuma takarannya yang salah. Kegagalan yang separuh berhasil jauh lebih sulit terlihat daripada yang gagal total.

### Perbaikannya

`KOLOM_IMPOR_RESEP` sekarang konstanta tersendiri yang dibandingkan audit **langsung dengan baris `template-resep.csv`** di `product-import.js` — dan sabotasenya menjaga kedua arah: judul ekspor yang bergeser, dan template yang berubah lalu ekspornya tertinggal. Urutan kolom tetap boleh diatur demi keterbacaan, karena pengimpor membaca berdasarkan nama; yang tidak boleh adalah ejaannya.

Dua hal lain ikut dibetulkan:

- **Penanda resep kosong pindah dari kolom Bahan ke kolom Catatan.** Dulu ditulis `(resep kosong — bahannya tidak tersimpan)` di kolom Bahan, jadi berkas yang diunggah balik mencari bahan bernama itu — satu baris galat untuk tiap resep kosong, tepat pada berkas yang dipakai **memperbaiki** resep kosong.
- **Unduhannya mengikuti saringan yang tampil** dan mengakuinya di subjudul (*"Saringan: Menu · 1 dari 2 varian resep"*), sama seperti export Master Produk dan export PDF di modul Kas.

Ditambah kolom **Catatan** per baris (bahan yang harganya belum ada, bahan yang sudah dihapus dari master), sheet **Rekap** per tipe × varian, dan `Yield` & `Jumlah` ditandai `numeric` supaya bisa dipivot di Excel.

- [x] **Export Excel buku resep + perbaikan judul kolom Yield** — 24 sabotase

## Clock in di CK, clock out di Sentul

> "staff seharusnya bisa clock in CK dan clock out di Sentul misalnya … asal outlet ini geofencingnya sudah saya daftarkan, walaupun clock in di outlet A lalu clock out nya di outlet B / kecuali BU dengan mode tugas luar yang tanpa OTP"

**Tidak perlu migration.** Yang berubah hanya aturan di layar.

### Yang sudah benar sejak awal

NBM **memang** sudah mengikuti outlet basis. `clockIn` menyimpan dua kolom yang berbeda:

| Kolom | Isinya |
| --- | --- |
| `outlet_id` | outlet tempat orangnya **berdiri** saat clock in |
| `nbm_outlet_id` | outlet **basis** (★ di Master User) |

Dan seluruh laporan SDM membaca `nbm_outlet_id ?? outlet_id`. Jadi clock in di mana pun tidak pernah memindahkan NBM siapa pun — asumsi itu benar, dan tidak ada yang perlu diubah.

### Yang memang salah

Gerbang geofence untuk **clock out, istirahat, dan kembali** memeriksa jarak ke `sesi.outlet_id` — outlet tempat orangnya clock in. Jadi staff yang clock in di Central Kitchen lalu pulang lewat Sentul ditolak dengan *"Kamu 47501 m dari Central Kitchen Tangerang"*, padahal ia sedang **berdiri di dalam** outlet yang geofence-nya terdaftar.

Sekarang gerbangnya menerima **outlet terdaftar mana pun**. Tiga pengecualian dipertahankan dan diuji satu per satu: mode **Tugas Luar/Storing** (orangnya memang tidak di outlet), BU yang belum mendaftarkan geofence sama sekali, dan outlet sesi yang sendirinya belum ber-geofence — staffnya selama ini memang bebas, dan mempersempitnya diam-diam akan mengunci orang yang baik-baik saja di luar jam kerja admin. Yang **tetap** ditolak: GPS yang gagal dibaca, karena kalau itu diloloskan seluruh gerbangnya bisa dilewati cukup dengan mematikan izin lokasi.

### Satu aturan yang ternyata sudah jadi dua

Memeriksanya menemukan hal yang tidak dilaporkan siapa pun: aturan "apakah titik ini di dalam area outlet" **ditulis dua kali**, dan keduanya sudah menyimpang.

| | Kelonggaran ketelitian GPS |
| --- | --- |
| Deteksi **clock in** | `d − akurasi ≤ radius`, dibatasi 250 m |
| Gerbang **clock out** | `radius + min(akurasi, 50)` |

Artinya staff yang bisa clock in di sebuah outlet lewat kelonggaran ketelitian **belum tentu bisa clock out di outlet yang sama** — dan tidak ada apa pun di layar yang menjelaskan kenapa. Keduanya sekarang memanggil `area-outlet.js` yang sama.

### Tombol Clock Out yang muncul saat istirahat

Kodenya **sudah** mengganti Clock Out dengan "Kembali dari Istirahat" saat istirahat berjalan. Yang membuatnya tidak terjadi ada satu baris sebelumnya:

```js
const istirahat = await listIstirahat(openSession.id).catch(() => []);
```

Daftar kosong berarti `berjalan = null`, yang berarti **"tidak sedang istirahat"** — jadi kegagalan membaca (sinyal putus, atau migration `0138` yang belum dijalankan sehingga tabel `attendance_breaks` belum ada) terlihat persis sama dengan tidak istirahat, dan layar menggambar tombol yang tidak boleh ditekan.

Sekarang kegagalannya **mengaku**: peringatan merah yang menyuruh muat ulang sebelum menekan apa pun. Tombolnya **tidak** dikunci — clock out adalah satu-satunya aksi yang tidak boleh pernah terhalang, dan server sudah menutup istirahat yang menggantung dengan sendirinya saat clock out (`tutup_istirahat_saat_pulang`, `0138`).

- [x] **Clock out lintas outlet + status istirahat yang tidak lagi ditebak** — 26 sabotase

## Kotak yang sudah terisi sebelum ada yang menghitung

> "Di terima bahan dari CK di sisi outlet. Bagaimana solusinya bila staff melakukan pengecekan secara terpisah di satu waktu dalam satu SJ yang sama"

Yang ditanyakan adalah pengecekan yang dicicil. Yang ditemukan saat memeriksanya lebih besar.

### Bug yang sudah ada sebelum pertanyaannya

Kotak **"Diterima"** di layar terima sudah terisi angka kiriman sejak layarnya dibuka. Artinya **"belum dicek" tidak bisa dibedakan dari "sudah dicek dan pas"**: staff yang menekan Simpan tanpa menghitung apa pun menghasilkan catatan yang identik dengan staff yang menghitung seluruhnya dengan teliti.

Susutnya nol, laporannya rapi, dan selisihnya baru muncul berminggu-minggu kemudian sebagai angka opname yang tidak bisa dijelaskan siapa pun. Pengecekan terpisah hanya memperbesar peluangnya — bugnya sudah ada bahkan untuk satu orang.

### Tiga keadaan, bukan dua

| `dicek_qty` | Artinya |
| --- | --- |
| **NULL** | belum dicek — bukan nol, bukan "sesuai kiriman" |
| **0** | sudah dihitung, dan barangnya memang tidak datang |
| **> 0** | sudah dihitung sebanyak itu |

Perbedaan NULL versus 0 itulah seluruh isi `0142`. `Number('')` adalah **0**, jadi kalau pembedanya hilang, kotak yang dibiarkan kosong tercatat sebagai *"barangnya tidak datang sama sekali"* — salah ke arah yang berlawanan, dan sama diamnya.

Supaya kotak kosong tidak jadi siksaan: tombol **"Semua sesuai kiriman"** untuk seluruh SJ dan **"= dikirim"** per baris. Kiriman yang memang pas tetap selesai dalam satu ketukan — bedanya, ketukan itu sekarang **pernyataan**, bukan nilai bawaan yang tersimpan tanpa pernah ada yang melihatnya. Tombol borongan itu **tidak** menimpa baris yang sudah diisi orang lain.

### `received_qty` sengaja tidak dipakai menampung cicilan

Kolomnya sudah ada dan kosong sampai kiriman diterima, jadi ia kelihatan seperti tempat yang pas. Ia tidak dipakai: `received_qty` berarti satu hal yang tepat — *yang benar-benar diterima saat SJ ditutup* — dan itu dipakai menghitung susut, mencetak Bukti Terima, serta diekspor ke ESB. Menitipkan angka setengah jadi ke dalamnya membuat satu kolom punya dua arti tergantung status kirimannya, dan setiap pembacanya harus tahu bedanya. Yang lupa tidak akan mendapat error — ia akan mendapat angka.

### Kunci yang tidak ada ≠ nilai null

`simpan_cek_kiriman` menyimpan **per baris**, dan itu yang membuat dua staff bisa mengecek bagian berbeda tanpa saling menimpa. Tapi ada satu jebakan JSON di dalamnya:

```sql
if not (it ? 'dicek_qty') then continue; end if;
```

`it->>'dicek_qty'` menghasilkan NULL **baik saat nilainya JSON null maupun saat kuncinya tidak ada sama sekali**. Dua hal itu berbeda: yang pertama berarti *"batalkan ceknya"*, yang kedua berarti *"baris ini tidak sedang saya sentuh"*. Tanpa pembeda itu, staff kedua yang menyimpan bagiannya sendiri akan **menghapus hitungan staff pertama**.

### Jejak pengecek hanya berpindah kalau angkanya berubah

Staff B yang menyimpan seluruh formulir setelah A mengecek separuh akan ikut mengirim baris-baris A. Kalau `dicek_by` ditulis ulang tanpa syarat, nama A hilang dari baris yang ia hitung sendiri — justru nama yang dicari saat ada selisih. Jadi jejaknya hanya berpindah saat angkanya benar-benar berubah; itu hitungan baru, dan yang bertanggung jawab atasnya orang yang baru.

### Terima berhenti menebak

`receive_dispatch` **menolak** selama masih ada baris ber-`dicek_qty` NULL, dan **menyebut nama barangnya** — *"3 bahan belum dicek"* membuat orangnya menyisir ulang seluruh tabel. Layarnya bertanya lebih dulu dengan tiga pilihan: batal, tandai sesuai kiriman, atau tandai 0. Dua jawaban terakhir sama-sama sah; yang tidak sah adalah memilihkannya tanpa memberi tahu.

Stok tetap bergerak **sekali**, di `receive_dispatch`, seperti sebelumnya. Alternatif yang tidak dipilih: memindahkan stok per baris begitu dicek — benar-benar paralel, tapi SJ bisa berhenti di tengah selamanya, stok CK separuh terpotong dan separuh tidak, tanpa satu momen pun yang bisa disebut "diterima".

### Tiga sabotase lolos, dan ketiganya salah auditnya

1. **Muatan yang menyaring baris kosong** — auditnya mencocokkan bentuk objeknya, yang tidak berubah. Yang bisa melihat bedanya cuma menjalankan fungsinya; pemeriksanya dipindah ke tes murni.
2. **`coalesce(dicek_qty, sent_qty)`** — baris itu **tidak pernah tercapai** selama penjaga "belum dicek" di atasnya berdiri, jadi tesnya memang tidak merah, dan itu benar. Ia lapis kedua; auditlah satu-satunya yang bisa menjaganya, dan sekarang ia melakukannya.
3. **Kelas tombol diganti nama** jadi `btn-save-cek-nonaktif` — nama lama masih jadi **awalan** nama barunya, jadi `indexOf` tetap menemukannya. Jebakan yang persis sama sudah meloloskan sabotase kebijakan `cash_entries_select_bu_admin` di `0141`; auditnya kini menyebut kelasnya berikut tanda kutip penutupnya.

- [x] **Pengecekan kiriman bisa dicicil** (`0142`) — 30 sabotase

## Delapan baris di antara enam ratus empat puluh tujuh

> "yang bagian 'Unduh' saya ingin ada di paling atas, setelahnya 'Daftar induk ESB' lalu 'pemetaan'. dibagian pemetaan, saya ingin otomatis sort ke bagian yang belum dipetakan berada di paling atas, lalu berikan filter nama agar mudah mencari nama item nya"

**Tidak perlu migration.**

### Urutan langkah mengikuti seberapa sering dikerjakan

Impor daftar induk dan pemetaan adalah **penyiapan** — dikerjakan sekali, saat ESB berubah. Yang dikerjakan **tiap periode** adalah mengunduhnya. Menaruh dua langkah penyiapan di atasnya berarti menggulir melewati pekerjaan yang sudah selesai, setiap kali.

Urutannya kini **1. Unduh → 2. Daftar induk ESB → 3. Pemetaan**, dan kalimat *"pemetaan di langkah 2 tidak ikut terhapus"* ikut diperbarui jadi langkah 3 — nomor yang tertinggal menunjuk langkah yang salah, dan auditnya menjaga keduanya bergerak bersama.

### Lencananya sudah menyebut jumlahnya; yang kurang cara sampai ke barisnya

Kelompok Item berisi **647 baris**, dan yang belum dipetakan **delapan**. Lencana "8 belum dipetakan" sudah ada sejak dulu — tapi delapan baris yang tersebar di antara 639 baris lain praktis mustahil ditemukan dengan menggulir. Dan justru delapan itu yang membuat dokumennya tidak ikut terunduh.

Sekarang yang belum dipetakan **naik ke atas**, dan di dalam tiap kelompok diurut **alfabetis**. Alfabetisnya bukan hiasan: tanpa itu, 639 baris yang sudah dipetakan mengikuti urutan datangnya dari database — yang tidak dijamin sama antar pemuatan, jadi mencari satu nama berarti menyisir ulang seluruh daftar tiap kali.

**Diurut saat digambar, bukan saat dipetakan.** Baris yang baru saja dipilih padanannya **tidak melompat turun** — ia baru saja disentuh, dan barisnya lenyap dari bawah jari orangnya. Untuk 647 baris itu bukan gangguan kecil. Urutannya menyesuaikan diri saat halaman digambar ulang.

Ditambah sorotan merah di baris yang belum dipetakan: sesudah orangnya mengetik di kotak cari, hasilnya mencampur yang sudah dan belum — dan urutan saja tidak lagi cukup membedakan.

### Pencariannya menyembunyikan, bukan menggambar ulang

Kotak cari muncul di tiap kelompok yang lebih dari 8 baris, mencocokkan **kedua sisi** — nama Berjaya Hub maupun nama ESB-nya, tergantung mana yang sedang dipegang orangnya.

Ia memakai `saringTabel` dari modul Pengiriman, dan alasannya penting: penyaring itu **menyembunyikan** baris, tidak menggambar ulang tabelnya. Baris pemetaan memuat `<select>` yang sudah dipasangi penangan `change`; menggambar ulang akan membuangnya dari DOM, dan **pemetaan berhenti tersimpan tanpa satu pun error**. Sabotase untuk itu ada dan tertangkap.

- [x] **Ekspor ESB: Unduh di atas, yang belum dipetakan naik & bisa dicari** — 18 sabotase

## Kolom Date berisi tanggal, bukan tulisan

> "ada kendala saat saya coba import hasil berjaya hub ke esb, ini baru satu import yaitu purchased / 1. format tanggal tidak sesuai"

**Tidak perlu migration.**

### Yang dituntut ESB bukan format tulisan, melainkan tipe selnya

Template resmi ESB dibuka dan selnya diperiksa apa adanya:

| Template | Sel | Tipe | Format bawaan | Isi |
|---|---|---|---|---|
| Simple Purchase | `C2` | tanggal | `mm-dd-yy` | 1 Sep 2020 |
| Simple Transfer | `B2` | tanggal | `[$-409]d-mmm-yy` | 18 Mar 2019 |

Jadi `01/09/2020` yang terlihat di layar bukan isi selnya — itu cara Excel menampilkan sebuah **tanggal** menurut locale yang membukanya. Format bawaan templatenya sendiri justru bulan-dulu.

Berjaya Hub mengirim `"2026-09-01"` sebagai **tulisan**. Perbaikan yang paling mudah ditebak — menggantinya jadi tulisan `"01/09/2026"` — tidak menyelesaikan apa pun: ia tetap tulisan, dan menambah cara gagal yang baru, yaitu terbaca sebagai 9 Januari.

Ini juga berarti **Simple Transfer punya penyakit yang sama**, meski yang dikeluhkan baru Purchase. Keduanya diperbaiki sekaligus.

### Kenapa angkanya dihitung sendiri, bukan diserahkan ke SheetJS

SheetJS menerima objek `Date`. Hasilnya, diuji langsung di zona Asia/Jakarta:

```
new Date(2026, 8, 1)  ->  46266.00013888889
```

Bukan bilangan bulat. Selisih **12 detik** itu sisa LMT Jakarta (UTC+07:07:12) yang ikut terbawa, jadi selnya sebenarnya "1 Sep 2026 pukul 00:00:12". Apakah ESB peduli pada komponen jamnya tidak diketahui — dan "mungkin tidak masalah" bukan dasar yang baik untuk berkas yang ditolaknya secara diam-diam.

Nomor seri Excel adalah aritmetika murni: jumlah hari sejak **30 Desember 1899** (bukan 31 — Excel sengaja mempertahankan bug Lotus 1-2-3 yang menganggap 1900 kabisat). `js/modules/inventory/tanggal-excel.js` menghitungnya dari komponen tahun/bulan/hari lewat `Date.UTC`, jadi zona waktu mesin tidak pernah ikut campur. Diuji: hasilnya sama persis di Jakarta, UTC, New York dan Kiritimati.

Patokannya diambil dari templatenya sendiri, bukan dari hitungan saya: 1 Sep 2020 → **44075**, sama dengan isi `C2`. Berkas jadinya dibaca ulang dengan openpyxl dan keluar sebagai `type=d`, `datetime(2026, 9, 1, 0, 0)` — cocok bentuknya dengan template ESB.

### Tanggal yang tidak terbaca MENAHAN dokumennya

Sel `Date` yang kosong **tidak** ditolak ESB — ia diisi tanggal unggah. Nota bulan lalu akan masuk sebagai pembelian hari ini, dan laporan bulan yang sudah ditutup ikut bergeser tanpa satu pun pesan kesalahan. Maka nota atau kiriman yang tanggalnya gagal dibaca **tertahan**, dengan alasannya muncul di tabel yang sama dengan nilai yang belum dipetakan.

Tabel itu kini memberi label yang terbaca untuk alasan yang **bukan** pemetaan — "Tanggal nota (perbaiki di notanya)" — karena tidak ada dropdown yang bisa memperbaikinya, dan kalimat penutupnya tidak lagi menyuruh "petakan dulu" untuk semua baris.

Bentuk selain `YYYY-MM-DD` ditolak, tidak ditebak: menebak `01/09/2026` berarti memilih antara 1 September dan 9 Januari, dan tebakan itu tidak akan pernah terlihat salah di layar mana pun. Tanggal yang tidak ada (`2026-02-30`) juga ditolak — `Date.UTC` menggulirkannya ke 2 Maret tanpa mengeluh, dan yang mencocokkan dengan tagihan supplier tidak punya petunjuk apa pun.

### Tes lama yang hijau sambil membiarkan bug-nya lewat

`tools/test-esb-purchase.mjs` punya 19 pemeriksaan dan tidak satu pun pernah melihat isi kolom `Date`. Bug-nya baru ketahuan saat berkasnya ditolak ESB. Pemeriksaan ke-20 sekarang menutup lubang itu di tempatnya sendiri.

- [x] **Kolom Date Purchase & Transfer berisi tanggal sungguhan** — 19 sabotase

## Kolom yang sudah sembilan tahun bertuliskan "DEPRECATED"

> "coba cek, kenapa di mutasi kas ledger ada kas keluar selain bahan tetapi di ekspor esb tidak ada"

**Perlu migration `0150`.**

Mutasi Kas menampilkan `Risma · Transportasi · gojek makanan · −Rp30.000`. Layar ekspor di sebelahnya, rentang tanggal yang sama, berbunyi *"Tidak ada kas keluar baru di rentang itu."*

Sebabnya satu baris di `0149`:

```js
.eq('business_unit_id', businessUnitId)
```

Dan komentar kolom itu, ditulis di `0040`, mengatakannya dengan jelas:

> *'DEPRECATED sejak 0040 (kas ikut user). Hanya terisi pada baris lama, untuk audit riwayat.'*

Kas melekat pada **orang**, bukan BU — kalimat itu bahkan tercetak di kepala halaman Kas yang saya lihat tiap kali membukanya. Entri baru meninggalkan kolomnya NULL, jadi saringannya cocok dengan **nol baris**.

### Yang lebih buruk dari daftar kosong

Penjaga wewenangnya memakai kolom yang sama: `is_bu_admin(v_uid, c.business_unit_id)` → `is_bu_admin(uid, NULL)` → `false`. Jadi `tandai_kas_esb` **juga** mengembalikan 0.

Kalau bug pertama tidak ada — misalnya karena datanya kebetulan lama dan kolomnya terisi — yang terjadi: berkasnya terunduh, penandaannya diam-diam nol, dan dokumen yang sama terunggah lagi bulan depan. Dua kegagalan yang sama sekali tidak melempar apa pun, dan yang kedua baru terbaca berbulan-bulan kemudian.

`§0` di tes `0150` **mereproduksi keadaan itu dulu**, dengan fungsi `0149` apa adanya, sebelum memperbaikinya. Tanpa itu, `§1` bisa hijau hanya karena harness-nya kebetulan mengisi kolomnya.

### Sumbu yang benar sudah ada sejak `0063`

`outlet_id`. Ia bukan peninggalan: sejak `0063` ia **outlet peruntukan** kas keluar — *"uang ini dibelanjakan untuk outlet mana"* — dan constraint `cash_entries_outlet_wajib_saat_keluar` mewajibkannya. Kas keluar tanpa outlet tidak bisa dicatat sama sekali.

Dari outlet, BU-nya diturunkan lewat `is_admin_of_outlet` (`0003`) — fungsi yang sudah dipakai `rincian_mutasi_kas` untuk pertanyaan yang persis sama.

Sekalian: **penyaringannya pindah ke database** (`kas_untuk_esb`). Jalur klien harus menyusun daftar outletnya sendiri lalu mengirimkannya, dan daftar seperti itu bisa salah tanpa ada yang menyadarinya — outlet baru, outlet yang aksesnya dicabut, BU yang outletnya nol. Aturan "selain bahan" lalu hidup di satu tempat, dan `tandai_kas_esb` memakainya juga: daftar yang disusun satu aturan lalu ditandai dengan aturan lain akan menandai baris yang tidak pernah ikut terunduh.

Indeksnya juga pindah. `idx_kas_belum_esb` dibuat atas `(business_unit_id, entry_date)` — indeks atas kolom yang selalu NULL tidak pernah menolong siapa pun.

## Filter bahan / selain bahan di Mutasi Kas

> "di mutasi kas ini saya juga ingin ada filter pengeluaran untuk bahan dan selain bahan (disbursement)"

**Tidak perlu migration.**

Saringan baru di Admin Portal → Kas → Mutasi, plus satu baris ringkasan yang muncul **sebelum** memilih:

```
  Pengeluaran: 12 untuk bahan (Rp2.936.402) · 3 selain bahan (Rp23.000)
  — yang kedua inilah yang berangkat sebagai Disbursement.
```

Angkanya dihitung dari **seluruh** baris, bukan dari yang tersisa sesudah disaring. Kalau ikut menyusut, `12 · 3` berubah jadi `3 · 3` begitu salah satunya dipilih, dan yang membacanya kehilangan satu-satunya petunjuk berapa yang ada di sisi lain.

Aturannya ditaruh di modul murni `jenis-pengeluaran.js`, dan auditnya memaksa `kas_untuk_esb` memuat saringan yang sama. Kalau keduanya ditulis terpisah mereka akan menyimpang — dan menyimpangnya tidak terlihat seperti kesalahan: layar berkata "3 selain bahan", ekspornya mengirim 2, dan tidak ada satu pun layar yang bisa menjelaskan yang ketiga ke mana.

Dua hal kecil yang sengaja dibedakan: `selainBahan` **bukan** `!untukBahan` — kas masuk dan transfer juga bukan bahan, tapi mereka bukan pengeluaran. Dan nilai saringan yang tidak dikenal **tidak** mengosongkan daftarnya; daftar kosong karena salah ketik terlihat persis seperti "memang tidak ada datanya".

- [x] **Disbursement dicari lewat outlet + filter bahan/selain bahan** (`0150`) — 62 sabotase

### Saringannya digambar, dan tidak menyaring apa pun

> "filter pengeluaran di mutasi kas sepertinya belum jalan, karena di table nya saya lihat masih ada dokumen dengan nomor TRMxxx"

**Tidak perlu migration.**

Benar. Layarnya berbunyi *"Pengeluaran: **0** untuk bahan (Rp0) · **35** selain bahan"* — sambil menampilkan tautan **"Pembayaran nota TRM-260919-8B9A"** di kolom sebelahnya. Layar yang membantah dirinya sendiri, dalam satu tarikan napas.

Sebabnya: `untuk_nota` tidak ikut di `select` milik `listCashEntriesAdmin`. `entri.untuk_nota` selalu `undefined`, `untukBahan()` selalu `false`, jadi **seluruh** pembayaran nota tergolong "selain bahan".

Ini **ketiga** kalinya bentuk kegagalan yang sama muncul di sesi ini: sebuah kolom yang tidak diminta, dibaca sebagai *"tidak ada isinya"*. Tiga kali terlalu sering untuk terus mengandalkan ingatan, jadi kali ini penjagaannya dibuat mekanis:

- `jenis-pengeluaran.js` mengekspor **`KOLOM_DIBUTUHKAN`** — daftar kolom yang menentukan jawabannya;
- auditnya **membaca daftar itu dari modulnya** (bukan menulis ulang daftar kedua) dan memaksa `select` query-nya memuat seluruhnya;
- `lengkap(entri)` membedakan `undefined` (kolomnya tidak diminta) dari `null` (kolomnya ada, memang kosong).

Auditnya sendiri sempat lolos sekali: ia membaca berkasnya **mentah**, dan komentar yang menjelaskan *kenapa* `untuk_nota` harus ada membuat katanya tetap ketemu walau kolomnya sudah dicabut dari `select`. Sekarang ia membaca versi tanpa komentar.

### Nomor yang tidak menunjuk ke mana pun

> "dimana saya bisa mencari nomor kas yang terpengaruh di tabel mutasi kas tidak ada"

Layar ekspor menyebut `KAS-7E9CF9F2` di kolom "Dokumen terpengaruh". Nomor itu saya karang di `0149` untuk kolom `Additional Information` berkas ESB — dan **tidak pernah saya tampilkan di layar mana pun**. Yang membacanya tahu ada dua entri yang perlu dibereskan, dan tidak punya cara menemukannya di antara tiga puluh enam baris.

Sekarang: kolom **No. Kas** di tabel Mutasi Kas, plus kotak **Cari nomor kas** yang menerima nomor lengkap maupun sebagiannya. Rumusnya pindah ke `kode-kas.js` dan dipakai **dua** layar — dua salinan akan menghasilkan dua nomor berbeda untuk baris yang sama, dan pencariannya berhenti bekerja tanpa satu pun galat.

Satu hal yang saya buang alih-alih dijaga: klausa kedua di `cocokKodeKas` yang membuang awalan sebelum mencocokkan. Sabotasenya tidak bisa merusak apa pun — `"7E9CF9F2"` sudah substring dari `"KAS-7E9CF9F2"`, jadi klausa itu tidak pernah mengubah satu pun jawaban. Logika mati yang dijaga sabotase palsu lebih buruk daripada tidak dijaga sama sekali.

- [x] **Filter pengeluaran benar-benar menyaring + nomor kas bisa dicari** — 70 sabotase

## Template keempat yang membantah template pertama

> "yang saya lampirkan ini adalah template disbursement untuk import ke esb, ini berkaitan dengan kas keluar di berjaya hub"

**Perlu migration `0149`.**

Delapan belas kolom, header di baris 1. Dua hal langsung terlihat saat selnya diperiksa — bukan namanya, **selnya**:

```
  A2 Sequence       -> type=s, format='@'   '1'
  D2 Document Date  -> type=s, format='@'   '30/04/2026'
```

`@` adalah format **teks** di Excel. Template Simple Purchase menuntut sel tanggal sungguhan (`type=d`) dan menolak teks — itu sudah dicatat di repo ini, lengkap dengan angka serinya. Template ini menjawab sebaliknya, dan sama tegasnya.

Menyeragamkan keduanya "supaya rapi" adalah menebak. Yang dipakai selalu apa yang ada di templatenya, dan `tanggalTeksEsb` **meminjam penjaga `serialTanggalExcel`** alih-alih memeriksa sendiri — dua aturan untuk satu pekerjaan pasti menyimpang, dan yang menyimpang meloloskan 30 Februari.

### Dua kolom yang tidak punya padanan

| Kolom ESB | Keadaannya | Yang dilakukan |
|---|---|---|
| **Payment To** | kas keluar tidak punya "dibayar ke siapa" — yang ada Keterangan, teks bebas berisi "Bensin" | kolom baru, dropdown dari **daftar supplier yang sama dengan nota** (`0144`) — bukan daftar kedua |
| **Account** | nomor COA | dipetakan dari **Kategori biaya** lewat jenis `coa` yang sudah ada sejak `0127` — tidak ada tabel baru |

Lima kolom lain (`Supplier Bank Account Number`, `Cost Center`, `Project`, `Credit Terms`, `Supplier Invoice Number`) dikosongkan. Di contoh templatenya pun sebagiannya kosong, dan mengarang isinya jauh lebih buruk.

### "Hanya pengeluaran selain bahan" — dan itu tidak perlu ditebak

> "disbursement ini hanya untuk pengeluaran selain bahan, jadi di berjaya hub apa bisa dipisah juga"

Bisa, tepat. `untuk_nota` (`0122`) menandai entri yang membayar nota penerimaan barang, dan `penyesuaian_nota` (`0131`) menandai koreksinya. Keduanya dijaga **constraint trigger** yang menuntut notanya sungguh menunjuk entri itu — flag-nya tidak bisa dikarang dari klien.

Kalau keduanya ikut terkirim, pengeluaran yang **sama** tercatat dua kali di ESB: sekali lewat Simple Purchase, sekali di sini. Dua baris yang keduanya terlihat wajar.

### Kepala & rincian sama nilainya, dan itu pernyataan — bukan kemalasan

Templatenya memisahkan `Branch`/`Account` (kepala dokumen) dari `Branch Detail`/`Account Detail` (barisnya), dan contohnya memakai dua baris per `Sequence`. Berjaya Hub mengirim **satu baris per entri kas**: tiap kas keluar adalah pengeluaran yang berdiri sendiri dengan satu outlet dan satu kategori. Menggabungkannya jadi satu dokumen menuntut aturan pengelompokan yang tidak dimiliki datanya — dan kelompok yang ditebak tidak akan pernah terlihat salah di layar mana pun.

Konsekuensi lain dari "berdiri sendiri": satu entri bermasalah menahan **dirinya saja**, tidak seperti nota yang barisnya satu kesatuan.

### Bug 0119, bentuk ketiga

`ubah_kas` menulis **penuh** — kolom yang tidak dikirim terhapus. Menambah satu kolom berarti membuka lubang yang sama untuk ketiga kalinya, di tiga tempat sekaligus:

| Pintu | Kalau terlewat |
|---|---|
| dialog koreksi staff | kotaknya ada, isinya sampai |
| dialog koreksi admin | admin membetulkan satu huruf di Keterangan → **Payment To terhapus** |
| `riwayat_kas_saya` | RPC-nya tidak mengembalikan `supplier` → kotaknya tampil **kosong** untuk entri yang sudah terisi, lalu Simpan **menghapusnya** |

Yang ketiga paling senyap: tidak ada kode yang salah — yang kurang cuma satu kolom di daftar `returns table` sebuah fungsi yang ditulis delapan migration sebelumnya.

### Dan yang sudah diekspor terkunci

Penjaganya ditaruh di `alasan_tolak_koreksi_kas`, **bukan** di `ubah_kas`. Dari sanalah ketiga pintu membacanya: `ubah_kas`, `coret_kas`, dan layar yang memutuskan tombol mana digambar. Menaruhnya di satu pintu berarti dua pintu lain tetap terbuka.

Menulis ulang fungsi itu berarti **mengetik ulang seluruh isinya** — cara paling mudah menghapus satu penjaga tanpa sadar. Auditnya sekarang menghitung kelimanya satu per satu.

### Lima sabotase yang lolos

| Sabotase | Sebabnya |
|---|---|
| `entry_type = 'out'` dicabut | polanya ada di **dua** fungsi; `String.replace` cuma mengenai yang pertama |
| daftar induk supplier tidak dipakai | audit mencari `masterSupplier: petaSupplier(master)` yang **juga ada di cabang Simple Purchase** |
| jejak pengisi supplier ditulis ulang | tesnya memakai orang yang **sama** untuk kedua koreksi — `supplier_diisi_by` tetap sama entah jejaknya disentuh atau tidak |
| `drop function riwayat_kas_saya` dihapus | harness-nya tidak pernah membuat versi lamanya, jadi `drop` yang hilang tidak menghapus apa pun |
| pengganti yang bukan sabotase | menimpa hasilnya dengan nilai yang sama persis — operasi kosong yang "lolos" karena tidak merusak apa pun |

Dan satu jebakan lama, untuk **ketiga** kalinya di sesi ini: sebuah backtick di dalam komentar SQL yang tinggal di dalam template literal JavaScript, yang menutup literalnya lebih awal.

- [x] **Kas keluar non-bahan diekspor sebagai Disbursement** (`0149`) — 46 sabotase

## Satu aturan yang tinggal di tiga kepala, dan tertinggal di kepala keempat

> "coba kamu ingatkan lagi seharusnya ada berapa angka dibelakang koma agar bisa di import di esb"

**Tidak perlu migration.**

**Empat.** Angkanya datang dari pesan penolakan ESB sendiri, dua kali, dengan kata yang berbeda untuk kolom yang berbeda:

```
  "price cannot have more than 4 decimal places"
  "qty cannot have more than 4 decimal places"
```

Berkas yang benar-benar terunduh membawa `8270,724851` di kolom `Value per Unit`. **Enam desimal.**

### Bukan angkanya yang salah — jalurnya yang lupa memakainya

Aturan 4 desimal sudah hidup di repo ini sejak lama, dan bahkan sudah ditulis **dua kali**: `DESIMAL_HARGA_MAKS` di `esb-purchase.js`, `DESIMAL_QTY_MAKS` di `konversi-satuan.js`. Ekspor Item Journal ditulis sebagai jalur ketiga, dan tidak memakai satu pun dari keduanya.

Itu bentuk kegagalan yang berbeda dari "angkanya salah di satu tempat", dan tidak ada audit yang bisa menangkapnya selama pertanyaannya *"apakah konstantanya masih 4"* — jawabannya tetap ya, di dua berkas yang tidak dipakai.

Angkanya sekarang tinggal di **`desimal-esb.js`**, satu tempat untuk ketiga dokumen; dua konstanta lama menurunkannya dari sana dan namanya dipertahankan supaya pemanggil lamanya tidak perlu diubah. Auditnya berhenti mematok `= 4;` dan mulai mematok *"diturunkan dari satu tempat"*.

### Qty ikut, bukan cuma nilainya

Di screenshot-nya semua Qty kebetulan bulat — karena kedelapan waste itu **spoil bahan**. Waste **menu** berbeda: qty tiap bahannya hasil bagi resep (`qty bahan × porsi ÷ yield`), dan 1.000 gr ÷ 1.800 porsi × 2 = `1,111111…`. Berkas pertama yang memuat waste menu akan ditolak dengan pesan yang kedua.

### Yang lenyap karena dibulatkan ditahan

Qty `0,00004` yang jadi `0` berarti dokumennya menyatakan *"tidak ada yang terbuang"*; nilai `0,00004` yang jadi `0` berarti *"bahannya gratis"*. Keduanya diterima ESB tanpa keluhan, dan keduanya salah — jadi barisnya ditahan dengan alasan yang terbaca. Dalam data sungguhan ini menuntut bahan seberat sepersepuluh ribu gram; ia dijaga karena "hampir mustahil" bukan "tidak mungkin", dan karena kegagalannya diam. Nol yang **memang** nol tetap lewat.

Hasilnya, dari baris yang ditolak itu: `8270,724851` → `8270,7249`, dan qty `1,2222…` → `1,2222`.

- [x] **Empat desimal berlaku di ketiga dokumen ESB, dari satu tempat** — 8 sabotase baru (44 di rumpun Item Journal)

## Pelajaran yang sudah tertulis, dengan contoh produk yang sama, dan tetap saya ulangi

> "untuk waste spoil apakah dibutuhkan harga beli?"

**Tidak perlu migration.**

Pertanyaannya datang dari layar yang menunjukkan **8 waste siap 0 baris · 8 tertahan**, tujuh di antaranya *"Belum ada harga beli (input dulu notanya)"*. Baris pertamanya: **Danish Cinnamon (WIP)**.

Nama itu sudah ada di repo ini — di `laporan-waste.js`, ditulis saat rekap waste dibuat:

> *"Barang setengah jadi tidak pernah dibeli — ia DIPRODUKSI. 'Danish Cinnamon (WIP)' punya HPP Rp6.764/porsi di Master Produk, dihitung dari resepnya, dan TIDAK punya satu pun baris biaya rata-rata. Versi pertama laporan ini cuma melihat sumber pertama, jadi seluruh barang produksi berbunyi '-'."*

Ekspor Item Journal ditulis melihat satu sumber saja. Persis kesalahan yang sama, di layar sebelah, dengan produk contoh yang identik.

### Akibatnya bukan sekadar "kurang lengkap"

Dua layar menyebut angka yang berbeda untuk barang yang sama: Rekap Waste / Spoil menampilkan Rp6.764, ekspornya berkata "belum ada harga beli". Yang membacanya tidak punya cara tahu mana yang benar — dan sarannya, *"input dulu notanya"*, menyuruh orang membuat nota pembelian untuk barang yang memang tidak pernah dibeli. Pekerjaan yang tidak akan pernah menyelesaikan apa pun.

Sekarang keduanya memanggil **`hargaSatuanBahan()` yang sama**: biaya nota per outlet dulu, HPP resep sebagai cadangan, `null` terakhir — bukan 0. Satu fungsi untuk dua layar, bukan dua salinan yang perlahan menyimpang.

### Jawaban atas pertanyaannya

**Ya, kolomnya diisi** — tapi bukan "harga beli", melainkan **nilai per satuan**, dan sekarang hampir semuanya punya. Yang masih tertahan setelah ini hanya barang yang harga belinya **dan** resepnya sama-sama kosong di Master Produk; labelnya diubah supaya menyebut keduanya, bukan menyuruh membuat nota.

Yang **tidak** bisa saya buktikan: apakah ESB menolak berkas yang `Value per Unit`-nya kosong. Templatenya mengisi kolom itu di kedua baris contohnya, dan itu saja. Yang saya pegang adalah alasan yang lebih kuat: mengirim `0` berarti menyatakan "bahannya gratis" — pernyataan yang berbeda dari "belum tahu", yang ESB terima tanpa keluhan, dan yang membuat nilai kerugian lebih kecil dari yang sebenarnya sambil tetap terlihat wajar.

- [x] **Item Journal memakai HPP resep sebagai cadangan nilai** — 3 sabotase baru (36 total di rumpun waste)

## Jawaban "tidak" untuk pertanyaan yang diajukan, "ya" untuk yang tidak diajukan

> "di berjaya hub tiap item harus punya kode sama seperti esb, untuk import ke waste spoil nya, benar atau tidak?"

**Perlu migration `0148`.**

**Tidak.** Diperiksa di berkas Master Product Data-nya sendiri, bukan dikira-kira: **647 produk ESB semuanya punya `Product Code`**, dan nama → kode-nya 1:1 tanpa satu pun kembar. Kolom `Product Code` di berkas Item Journal sudah terisi hari ini — Berjaya Hub menariknya dari daftar induk ESB lewat nama hasil pemetaan. Ekspor waste jalan tanpa kolom baru apa pun.

Tapi kolomnya tetap dibuat, untuk alasan yang berbeda dari yang ditanyakan — dan itu yang dipilih setelah dibilang begitu.

### Satu-satunya jembatan hari ini adalah nama

`esb_map` kuncinya **nama lokal**. Ganti nama sebuah produk di Master Produk, dan pemetaannya putus tanpa satu pun pesan: produknya tetap ada, ekspornya tetap jalan, dan notanya mulai tertahan dengan alasan *"Item belum dipetakan"* — untuk barang yang sudah dipetakan bertahun-tahun. Kedua ujungnya memang berubah: orang membetulkan ejaan di sini, ESB merapikan namanya di sana.

Kode yang tersimpan di produknya sendiri tidak ikut berubah saat namanya berubah. `⚡ Cocokkan otomatis` sekarang mencoba **kode dulu**, nama sebagai cadangan, dan menyebut berapa yang cocok lewat kode.

### Sel kosong berarti "jangan diapa-apakan"

Aturan yang paling mudah ditulis terbalik, dan paling mahal kalau terbalik. Mengosongkan sel di Excel adalah cara paling wajar mengatakan *"yang ini belum saya urus"*. Kalau ia dibaca sebagai perintah menghapus, unggahan berikutnya membuang ratusan kode yang sudah diisi tangan — dan yang mengunggahnya melihat "berhasil".

Dijaga dua kali: modul murninya melewatinya, dan `ubah_sku_produk` menyaringnya lagi di SQL.

### Dicocokkan lewat ID, bukan nama

Templatenya membawa kolom `ID (jangan diubah)`. Itu bukan kerapian basis data yang bocor ke layar — itu satu-satunya cara unggahannya tidak salah sasaran. Template diunduh Senin, diisi sampai Kamis, dan di antaranya ada yang membetulkan satu nama. Lewat nama, baris itu mendarat di produk yang salah atau tidak mendarat sama sekali.

Yang lain: header **dicari**, bukan diasumsikan di baris pertama; kolom dibaca lewat **judulnya**, jadi kolom yang dipindah orang tetap terbaca; baris tanpa ID dihitung dan dilaporkan (*"fitur ini mengisi kode, tidak membuat produk"*) alih-alih hilang tanpa jejak.

### Dari 647 baris, yang dikirim belasan

Yang nilainya sudah sama tidak ikut dikirim. Mengirim semuanya berarti 647 `updated_at` berubah tanpa ada yang berubah, dan riwayat perubahan yang penuh baris palsu tidak bisa dibaca lagi. Beda huruf besar-kecil **tetap** dianggap perubahan: kalau ESB menulisnya `BCK 25-0110`, itulah yang harus tersimpan.

Bentrokan ditahan di dua tempat — di modul murninya (dua baris berkode sama di berkas yang sama, keduanya ditahan dan namanya disebut) dan di SQL (kode yang sudah dipakai produk lain). Diserahkan ke indeks uniknya, yang keluar `23505` yang menyebut nama indeks, bukan produk mana yang bertabrakan — dan karena seluruhnya satu transaksi, satu bentrokan membatalkan 646 baris lain tanpa penjelasan.

### `listProducts` dipakai belasan layar

Menambah satu kolom ke `select`-nya berarti: kalau `0148` belum dijalankan sementara kodenya sudah di-push, PostgREST menolak **seluruh** permintaan karena satu kolom tidak dikenal — dan yang mati bukan satu kolom, melainkan Master Produk, Bahan, Order, Pengiriman, Menu, dan rekap waste sekaligus. Pelajaran `0122`, dengan taruhan jauh lebih besar. Jadi permintaannya turun setingkat, dan galat yang **bukan** tentang `sku` dilempar apa adanya.

### Dua klaim saya yang ternyata salah

Sabotase menemukan enam lolos; dua di antaranya bukan lubang di kode, melainkan **kalimat saya yang tidak benar**:

| Klaim saya | Yang sebenarnya |
|---|---|
| "indeks uniknya harus parsial, kalau tidak produk kedua yang belum berkode ditolak" | Postgres menganggap tiap `NULL` **berbeda** — diperiksa langsung di PGlite: tiga baris ber-`sku` NULL lolos di indeks unik biasa. Parsialnya pilihan **ukuran**, bukan penjaga kebenaran |
| "pembatas BU pada `update` mencegah id nyasar menyentuh BU lain" | Pencarian nama di atasnya sudah menolaknya. Ia **lapis kedua**, dan sekarang ditulis begitu |

Keduanya tidak dihapus — komentarnya yang diperbaiki, dan sabotasenya dipindah ke audit dengan alasan yang jujur. Satu sabotase saya bahkan **bukan sabotase**: `const iHeader = 0 || isi.findIndex(…)` bernilai sama persis dengan aslinya, jadi "tertangkap" di sana tidak membuktikan apa pun.

Tiga sisanya jebakan yang sama seperti biasa — **sasaran yang ada di tempat lain**: `confirmDialog({` yang ditemukan di fitur hapus produk, `and p.business_unit_id = p_bu` yang ditemukan di pencarian nama, dan urutan dua baris yang tetap benar meski isinya sudah tidak mengerjakan apa-apa.

- [x] **Kode SKU produk: template unduh-isi-unggah + pemetaan lewat kode** (`0148`) — 32 sabotase

## Berkas yang membantah rancangan saya

> "pemetaan master purpose yang ada di esb, file nya saya lampirkan di chat ini, pemetaan nya sepertinya per kategori yaitu bahan bar, bahan kitchen dan packaging, silahkan di revisi"

**Perlu migration `0147`.**

`0146` memperlakukan Purpose sebagai **pemetaan**: jenis waste (`spoil` / `menu`) dipetakan ke satu nilai Purpose ESB. Berkas Master Purpose yang sesungguhnya membantah bentuk itu dalam tiga baris:

```
  Waste Kitchen    -> COGS - Food
  Waste Bar        -> COGS - Beverage
  Packaging Spoil  -> COGS - Other
```

Sumbunya **"dapur, bar, atau kemasan"** — bukan "rusak atau terbuang". Rancangan saya salah sumbu, dan salahnya tidak akan pernah terlihat di layar mana pun: tiap waste tetap berangkat membawa sebuah Purpose yang sah.

### Kategori produk juga bukan jawabannya

Dugaan berikutnya — turunkan dari kategori produk — dikejar sampai datanya diperiksa, lalu ditinggalkan. Di ESB kategorinya satu (`Bahan Baku`), sub-kategorinya dua puluh, dan tak satu pun terbelah bersih jadi tiga: `Dairy` bisa masuk dapur atau bar, `Utility` dan `Outlet` tidak jelas ke mana. Kategori di Berjaya Hub lebih lemah lagi — diketik sendiri, dan tidak pernah dibuat untuk pertanyaan ini.

Yang menentukan bukan barangnya, melainkan **di mana ia terbuang**. Gula yang sama terbuang di dapur hari ini dan di bar besok. Jadi yang memilihnya orang yang berdiri di depan barangnya, dan pilihannya disimpan apa adanya di `waste_runs.purpose`.

### Wajib — kecuali kalau belum mungkin

Satu aturan yang mudah ditulis terbalik: **wajib hanya kalau daftarnya ada.**

Sebelum admin mengimpor Master Purpose, daftarnya kosong. Kalau isiannya tetap wajib, staff berdiri di dapur dengan barang rusak di tangan dan tombol Simpan yang menolak — karena sebuah berkas Excel belum diunggah. Maka: daftarnya kosong → kolomnya tidak muncul, kejadiannya tersimpan tanpa Purpose, ekspor ESB yang menahannya, dan admin mengisinya belakangan. Sama persis dengan aturan supplier di `0144`, dan dijaga di tiga tempat yang berbeda.

### Mengisi mundur, dan yang tidak boleh diisi mundur

Seluruh waste yang sudah ada tidak punya Purpose — kolomnya baru lahir. Jadi rekap Waste / Spoil dapat kolom Purpose yang sekaligus **tombol**: yang kosong berbunyi "belum diisi — isi", dan dialognya memakai dropdown yang sama dengan form staff.

Tiga keadaan sengaja **tidak** diberi tombol, dan ketiganya berbunyi beda:

| Keadaan | Sebabnya | Tulisannya |
|---|---|---|
| baris sebelum `0135` | tidak punya `waste_runs` sama sekali — tidak akan pernah bisa diekspor | *tidak berlaku* |
| sudah diekspor ke ESB | berkasnya sudah berangkat membawa nilai lama | *terkunci — sudah diekspor* |
| daftar induk tak terbaca | masalahnya di tempat lain | *impor Master Purpose dulu* |

Menyamakan ketiganya jadi "tombolnya tidak ada" akan membuat admin menunggu sesuatu yang tidak akan datang.

### Angka pekerjaannya dihitung per kejadian

Satu waste menu melahirkan sepuluh baris bahan yang berbagi **satu** Purpose. Menghitungnya per baris membuat satu pekerjaan terbaca sebagai sepuluh — dan angka yang sepuluh kali lipat terlalu besar akan diabaikan orang, persis kebalikan dari yang diinginkan.

### Tanda tangan lama dibuang, bukan didampingi

`catat_waste` bertambah satu argumen. Tanda tangan enam-argumennya **dihapus**: PostgREST memilih overload lewat himpunan nama argumen, jadi permintaan yang kehilangan `p_purpose` akan diam-diam memilih yang lama dan tersimpan tanpa Purpose — tanpa satu pun pesan. Lebih baik PWA lama mendapat galat yang jelas.

### Empat sabotase yang lolos — satu di antaranya lubang sungguhan

| Sabotase | Apa yang sebenarnya terjadi |
|---|---|
| BU pemeriksanya diambil dari baris mana pun | **lubang nyata**: array campuran dua BU bisa membuat `limit 1` memilih waste milik BU lain yang daftarnya kosong — keadaan "belum diimpor" berlaku, nilai apa pun diterima, lalu ditulis ke baris milik BU sendiri. Tesnya ditambah |
| tabel tidak dimuat ulang sesudah diisi | audit mencari `await muat();` di seluruh berkas, dan kemunculannya yang lain masih ada |
| tanda tangan 6-argumen dibiarkan hidup | tes PGlite-nya tidak pernah membuat tanda tangan itu, jadi `drop` yang dihapus tidak menghapus apa pun. Harness-nya sekarang memasangnya lebih dulu |
| jangkar sabotasenya muncul dua kali | yang dirusak jalur staff, bukan jalur admin |

Dan satu bug yang saya buat sendiri saat menulisnya: **kunci kembar di satu objek literal**. `LABEL_JENIS` sempat punya dua `purpose:`, yang satu nama jenis daftar induk dan yang satu alasan penahan. JavaScript membolehkannya, yang belakangan menang, dan langkah "Daftar induk ESB" berbunyi *"5 Purpose kosong (isi di Rekap Waste / Spoil)"*. `node --check` diam. Auditnya sekarang menghitung kunci kembar.

- [x] **Purpose dipilih staff, diisi mundur oleh admin** (`0147`) — 47 sabotase

## Berkas yang tidak menyebut outlet mana pun

> "tambah ekspor esb untuk waste / spoil, template nya saya lampirkan, tolong di cek, bila ada yang kurang dari data berjaya hub silahkan di infokan"

**Perlu migration `0146`.**

`ESB_FNB_ITEM_JOURNAL_TEMPLATE.xlsx` dibuka dan diperiksa apa adanya — bukan dikira-kira dari namanya:

```
  baris 1 : ESB Item Journal Template   (judul)
  baris 2 : (kosong)
  baris 3 : No | Product Name | Product Code | Unit | Mode | Qty | Value per Unit | Purpose
```

Dua hal langsung berbeda dari Simple Purchase & Simple Transfer: **headernya di baris ke-3**, dan **tidak ada kolom Branch sama sekali**.

### Tidak ada kolom Branch — dan itu menular ke seluruh fitur

Kalau berkasnya tidak menyebut outlet, outletnya ditentukan **saat diimpor di ESB**. Artinya satu berkas = satu outlet, dan itu bukan preferensi: berkas gabungan dua outlet akan masuk **seluruhnya** ke outlet yang dipilih saat impor. Stok outlet lain berkurang di ESB tanpa pernah berkurang di sini, ESB **menerimanya tanpa satu pun keluhan**, dan salahnya baru terbaca saat opname berbulan-bulan kemudian.

Jadi aturannya dijaga **tiga kali**, di tiga lapis yang berbeda:

| Lapis | Yang dilakukan | Kalau lapis di atasnya lepas |
|---|---|---|
| Layar | pilihan "Semua outlet" **dicabut** dari dropdown | — |
| Pratinjau | menolak jalan kalau outletnya kosong | menangkap BU tanpa outlet, atau nilai yang dikosongkan |
| `barisEsbJournal` | **melempar** kalau waste-nya lebih dari satu outlet | menangkap jalan lain mana pun ke fungsi itu |

Penjaga yang hanya ada di layar adalah penjaga yang hilang begitu ada jalan lain ke fungsinya. Yang ketiga yang sebenarnya menjaga; dua yang pertama supaya orangnya tidak pernah sampai ke sana.

### Empat hal yang Berjaya Hub tidak punya — dan apa yang dilakukan untuk masing-masing

Ini jawaban atas *"bila ada yang kurang dari data berjaya hub silahkan di infokan"*:

| Kolom ESB | Di Berjaya Hub | Yang dilakukan |
|---|---|---|
| `Purpose` | tidak ada padanannya — hanya `jenis` (`spoil`/`menu`) dan catatan teks bebas | **dipetakan**, dua baris, diisi sekali |
| `Value per Unit` | ada, tapi hanya untuk bahan yang pernah masuk lewat nota berharga | barisnya **ditahan**, alasannya terbaca |
| `Product Code` | kode lokal, bukan kode ESB | diambil dari daftar induk ESB lewat nama hasil pemetaan |
| `Mode` | tidak ada — waste selalu mengurangi | dipatok `Deduct` |

Catatan staff sengaja **tidak** dipakai sebagai Purpose. Ia teks bebas yang ditulis untuk dibaca manusia; mengirimnya ke kolom bermaster membuat tiap baris membawa nilai yang berbeda-beda, dan ESB menolaknya satu per satu.

Begitu ESB bisa mengekspor daftar Purpose-nya, daftar itu diimpor ke `esb_master` dan **kotak isiannya berubah sendiri jadi dropdown** — layar pemetaan sudah begitu sejak `0127`. Tidak ada yang perlu diubah lagi saat daftarnya datang.

### Nol bukan "belum tahu"

`biaya_rata_bahan` (`0118`) hanya punya baris untuk bahan yang pernah masuk lewat nota berharga. Yang belum pernah **tidak punya angka** — dan mengirim `0` berarti menyatakan *"bahannya gratis"*, pernyataan yang berbeda, yang ESB terima tanpa keluhan. Nilai kerugiannya jadi lebih kecil dari yang sebenarnya, dan angkanya tetap terlihat wajar.

Maka barisnya ditahan dengan alasan **"Belum ada harga beli (input dulu notanya)"**. Harga yang memang tercatat nol tetap lewat — yang ditahan adalah yang **tidak ada**, bukan yang kebetulan nol.

### Satu angka, satu tempat

`unduhEsb` sekarang melayani tiga template yang bentuk kepalanya berbeda, jadi banyaknya baris kepala datang dari `BARIS_HEADER_JOURNAL` — satu tempat. `pasangFormatTanggal` ikut menerima angka itu: tanpa itu formatnya **meleset ke atas** sebanyak baris kepalanya, dua sel teratas tetap tampil sebagai angka mentah, dua sel terbawah tidak pernah diberi format, dan tidak ada satu pun galat. Item Journal memang tidak punya kolom `Date` hari ini — penjaganya dipasang karena template berikutnya belum tentu begitu.

Dua audit lama ikut diperbarui, bukan dilonggarkan: `audit-tanggal-esb.cjs` berhenti mematok angka `1` dan mematok *"bermula dari baris sesudah header"*; `audit-esb-transfer.cjs` berhenti mematok bentuk `[kolom, ...baris]` dan sekarang menjaga bahwa **Simple Transfer tidak punya `barisHeader` sama sekali**.

### Tiga sabotase yang lolos, dan apa yang ditambal

Putaran pertama 33 sabotase meloloskan tiga — ketiganya bentuk kegagalan yang sama: **auditnya hijau karena sasarannya ada di tempat lain.**

| Sabotase | Kenapa lolos |
|---|---|
| baris header ditulis ulang jadi angka tetap di pemanggil | audit mencari `barisHeader: BARIS_HEADER_JOURNAL`, dan kalimat itu masih ada di `DOKUMEN` |
| Item Journal dihapus dari dropdown **unduh** | audit mencari `value="journal"`, dan dropdown **batalkan tanda** masih memuatnya |
| jangkar sabotasenya sendiri muncul di tiga fungsi | yang dirusak jalur nota, bukan jalur waste |

Ketiganya diarahkan ke potongan yang benar — dropdown dicari di HTML-nya masing-masing, argumen dicari di pemanggilnya, jangkar sabotase diperpanjang sampai baris yang hanya dimiliki `wasteUntukEsb`.

- [x] **Ekspor waste/spoil ke ESB Item Journal** (`0146`) — 33 sabotase

## Keterangan yang diam-diam jadi bagian nama

> "apakah ada tambahan teks kode esb xxx di belakang nama supplier itu tidak pengaruh? atau apakah dia akan jadi nama supplier baru?"

**Berpengaruh. Ia akan jadi nama supplier baru** — dan bug ini saya yang buat, satu putaran sebelumnya.

Pada field `allowCreate`, isi kotak teks **itulah** nilainya: `blur` menyalin `input.value` ke input tersembunyi supaya nama yang diketik sendiri ikut tersimpan. Jadi begitu keterangan ditempel ke kotaknya, keterangan itu ikut jadi bagian nilainya.

Direproduksi di DOM sungguhan — kotaknya cukup **disentuh lalu ditinggalkan**, tanpa mengetik apa pun:

```
sesudah dialog dibuka:
   yang TERLIHAT : "CV BADANSA JAYA ABADI — kode ESB CK18"
   yang TERSIMPAN: "CV BADANSA JAYA ABADI"

sesudah disentuh & ditinggalkan:
   yang TERSIMPAN: "CV BADANSA JAYA ABADI — kode ESB CK18"   ← RUSAK
```

Daftarnya lalu menawarkan `+ Tambah "CV BADANSA JAYA ABADI — kode ESB CK18"` seolah itu supplier berbeda. Notanya tersimpan dengan nama itu, lalu **tertahan saat diekspor** dengan alasan "supplier tidak dikenal" — untuk nota yang suppliernya tidak pernah diubah siapa pun.

### Dua pekerjaan, satu kotak

Perbaikannya memisahkan dua hal yang sempat disatukan:

| | Teks di DAFTARNYA | Teks di KOTAKNYA |
|---|---|---|
| Pemilih barang (`allowCreate` mati) | nama + satuan beli | nama + satuan beli |
| Supplier (`allowCreate` hidup) | nama + kode ESB | **nama saja** |

Keterangan tetap menolong **memilih** di kedua mode. Ia hanya tidak pernah masuk ke kotak yang merangkap nilai.

### Diuji di DOM, bukan dibaca

Yang rusak di sini **interaksinya** — focus, blur, pilih dari daftar, ketik nama baru. Tidak ada regex yang bisa membuktikan itu. `test-search-select.mjs` menjalankannya di DOM sungguhan (linkedom) dan memeriksa nilai tersembunyinya di tiap langkah, termasuk bahwa tawaran "+ Tambah" tidak lagi muncul untuk supplier yang sudah terdaftar.

- [x] **Keterangan tidak lagi menempel ke nilai** — 8 sabotase

## Daftar supplier yang bisa dibaca, dan pintu kedua yang tidak dijaga

> "saya ingin kamu tambahkan daftar master supplier yang sudah terdaftar di berjaya hub di admin portal… lalu di aksi edit nota, input supplier masih belum dropdown"

**Tidak perlu migration.**

### Pintu kedua yang tidak dijaga

Dropdown supplier dipasang di form **tambah** nota — dan dialog **Edit** tetap kotak teks bebas. Nama yang sudah benar saat nota dibuat bisa berubah jadi ejaan lain saat diperbaiki, lalu notanya tertahan di ekspor ESB. Sebabnya justru perbaikan yang dimaksudkan menolong.

Ini bentuk yang sudah berulang di proyek ini: **kemampuan dipasang di satu jalur, jalur kembarnya terlewat.** Auditnya sekarang **menghitung**, bukan sekadar memeriksa keberadaan — `daftarSupplier.map(` harus muncul di dua tempat, dan `allowCreate: true` juga dua. Pemeriksaan "ada atau tidak" tetap hijau ketika salah satunya dimatikan, dan yang dimatikan bisa saja jalur yang dipakai staff tiap hari.

### Daftar yang menjawab pertanyaannya

Kelompok "Supplier" di layar pemetaan sengaja **hanya** memuat ejaan yang bermasalah. Akibatnya tidak ada satu tempat pun yang bisa menjawab *"supplier apa saja yang sudah terdaftar di sini?"* — yang tersisa membuka berkas ESB di Excel, dan itu bukan jawaban.

Langkah **4. Daftar supplier** menggabungkan dua sumber yang selama ini terpisah — `esb_master` dan nama yang dipakai nota — jadi satu daftar berstatus:

| Status | Artinya | Pekerjaannya |
|---|---|---|
| Sama dengan ESB | ada di ESB, dipakai nota | tidak ada |
| Dipetakan ke ESB | ejaan lama yang dijembatani | tahu saja; barisnya menyebut nama tujuannya |
| **Belum ada di ESB** | dipakai nota, tidak ada di ESB | **ini yang menahan ekspor** |
| Belum dipakai nota | ada di ESB, belum tersentuh | tidak ada |

Diurut mendahulukan yang menghambat, bukan alfabetis: dengan 35 supplier, satu nama bermasalah bisa ada di baris ke-30 dan tidak pernah terbaca. Kotaknya juga **membuka sendiri** kalau ada yang menahan — daftar tertutup yang menyimpan pekerjaan mendesak sama saja dengan tidak ada.

### Satu supplier, satu baris

Ejaan lama yang dipetakan dan nama ESB tujuannya adalah **satu** supplier. Tanpa penjagaan, "PD Es Cristal Glass" muncul sebagai *dipetakan* dan "PD. Es Cristal Glass" muncul lagi sebagai *belum dipakai* — satu supplier, dua baris, status berlawanan. Kodenya pun diambil dari nama tujuannya, bukan dikosongkan: kode kosong terbaca sebagai "belum terdaftar" padahal sudah dijembatani.

- [x] **Daftar master supplier + dropdown di Edit nota** — 39 sabotase (bersama `0144`)

### Dua audit yang ikut diperbaiki

`audit-batal-tanda-esb.cjs` menuntut nomor langkah menempel persis di belakang `>`. Begitu satu judul ditulis di baris sendiri (`<summary>`), ia berhenti terbaca dan melapor *"langkahnya tidak lengkap"* untuk layar yang utuh. Dan daftar nama langkahnya dikunci empat — sekarang lima. Keduanya diarahkan ke isinya, bukan ke cara HTML-nya dirapikan.

## U / D / A / N / G

> "ada tampilan seperti ini di HP, ini sangat tidak nyaman untuk user… lebih baik dikecilkan ukuran font nya atau diubah posisi per kolom nya"

**Tidak perlu migration.**

Layar Terima di HP mencetak nama bahan **satu huruf per baris**. `baris-sejajar` menaruh seluruh kolom dalam satu baris flex, dan tabel ini punya **lima** kolom — dua di antaranya berisi kotak isian:

```
[nama] [diminta] [dikirim] [kotak + "= dikirim"] [kotak keterangan]
```

Di 360px kelimanya menghabiskan ~330px. Yang tersisa untuk nama sekitar sepuluh piksel, dan `overflow-wrap: anywhere` menurutinya dengan patuh.

Nama barangnya masih **ada** di layar — jadi tidak ada satu pun pemeriksaan otomatis yang bisa menyebutnya rusak. Yang menemukannya orang yang harus mencocokkan 27 bahan dengan barang di depannya.

### Tiga baris, dibuat pasti

Nama di baris sendiri, angka pendukung jadi keterangan abu-abu berlabel, kotak isian di baris ketiga. Basis persen pada dua sel terakhir (58% + 34%) yang **memaksanya** turun bersama — bukan kebetulan ruang tersisa. Bentuk yang sama dengan `picker-row` di dalam dialog, dan alasannya sama.

### Satu nama, dua arti

`Dikirim` berperan berbeda di dua tabel: di **Terima** ia angka mati, di **Kirim** ia justru kotak isiannya. Aturan "jadikan keterangan abu-abu" yang menargetkan labelnya akan mengecilkan kotak isian layar Kirim jadi teks. Maka yang menentukan bukan label melainkan kelas `sel-isian` di markup — dan auditnya menjaga `:not(.sel-isian)` tetap ada.

`audit-baris-sejajar.cjs` kini juga menolak **tabel lima kolom berisi kotak isian yang memakai `baris-sejajar` tanpa `judul-sendiri`** — aturan umum, bukan daftar nama tabel, jadi tabel keenam yang lahir nanti ikut terjaga. Ketiganya diuji dengan merusaknya satu per satu.

- [x] **Nama bahan tidak lagi terperas di HP**

## Dua HP mengisi satu draft order, dan salah satunya lenyap

> "apakah bisa terjadi, bila draft diisi berbarengan dengan beberapa device yang berbeda, lalu di simpan selisih waktunya sebentar, lalu salah satu device tidak tersimpan?"

**Perlu migration `0145`.**

Bisa. Direproduksi di Postgres sungguhan sebelum satu baris kode pun ditulis:

```
  10:00:03  Bar menyimpan     -> draft berisi Sirup Vanila 2000
  10:00:09  Kitchen menyimpan -> draft berisi Daging Sapi 5000

  Sirup milik Bar HILANG tanpa pesan apa pun
  edited_by tercatat: Kitchen (penyimpan terakhir)
```

Sebabnya `update_stock_order` (0111): **`delete` seluruh isi, lalu `insert` ulang** dari daftar yang dikirim HP itu — dan daftar yang dikirim HP adalah apa yang dimuatnya **saat panel dibuka**, bukan isi terkini.

Tiga hal membuatnya nyaris mustahil disadari: tidak ada galat, kedua orang melihat toast hijau, dan jejaknya justru menunjuk orang yang tidak menghapus apa pun dengan sengaja.

Ironisnya inilah skenario yang `0110` rancang — komentar di `item-picker.js` sendiri berbunyi *"bar mengisi sirup, kitchen menambah daging, ke satu nomor order yang sama"*. Kepemilikan order sudah dipindah ke outlet; cara menyimpannya tidak ikut.

### Yang dikirim sekarang: selisih, bukan seluruhnya

HP mengirim hanya baris yang **ia** sentuh — `p_ubah` untuk yang ditambah/diubah, `p_hapus` untuk yang ia buang. Baris yang tidak disebut tidak disentuh.

### Baris yang cuma TERLIHAT juga tidak dikirim

Ini bagian yang membatalkan seluruh gunanya kalau salah, dan godaannya kuat: *"kirim semua baris di layar sebagai upsert, jangan hapus apa pun"*.

Itu tetap salah. Bar menaikkan Sirup 2000 → 3000 dan menyimpan. Layar Kitchen masih memegang Sirup 2000 yang **tidak ia sentuh** — mengirimnya sebagai upsert akan mengembalikannya ke 2000. **Bug yang sama persis, cuma pindah dari tingkat dokumen ke tingkat baris** — dan jauh lebih sulit dilihat, karena barisnya masih ada.

Jadi yang dikirim hanya yang **nilainya berbeda** dari saat panel dibuka. Konsekuensinya: menghapus tidak bisa dinyatakan dengan cara menghilangkan barisnya begitu saja, jadi ia disebut eksplisit — aturan yang sama dengan `dicek_qty` di `0142`.

Catatan mengikuti aturan yang sama: `null` berarti *"aku tidak menyentuh catatannya"*, bukan *"kosongkan"*. HP yang cuma menambah barang tidak boleh menghapus catatan yang baru ditulis rekannya.

### Jejak per baris

`stock_orders.edited_by` hanya menyebut penyimpan terakhir — itulah yang membuat kejadian aslinya sulit ditelusuri. `stock_order_items` kini punya `diubah_by`/`diubah_at`: siapa yang menaruh barang ini di sini.

### Hasilnya dilaporkan apa adanya

*"2 baris disimpan. Draft sekarang berisi 6 baris, termasuk 4 dari rekanmu."*

Tanpa kalimat itu, orangnya menyimpan dua baris lalu membuka draft dan menemukan enam — dan tebakan pertama yang wajar adalah *"aplikasinya menggandakan pesananku"*.

### Yang sengaja TIDAK dilakukan

`update_stock_order` lama **tidak dibuang**. Tab yang sudah lama terbuka masih memanggilnya, dan membuangnya membuat layar itu gagal total di tengah penyusunan order. Perilakunya sama seperti kemarin — tidak lebih buruk. Risiko sisanya disebut jujur: **tab lama yang menyimpan masih bisa menimpa tambahan orang lain**, dan memuat ulang halaman menghilangkannya (`sw.js` tidak menyimpan aset apa pun di cache).

Pola hapus-lalu-isi-ulang yang sama masih ada di `buat_draft_kiriman` (`0103`/`0132`) — **draft surat jalan punya risiko identik dan belum diperbaiki.**

- [x] **Draft order digabung per baris** (`0145`) — 17 sabotase

## Dua alat verifikasi yang ternyata rusak sejak lama

Ditemukan saat menyapu seluruh audit sesudah perubahan satuan beli — keduanya tidak ada hubungannya dengan pekerjaan itu:

**`test-migrasi-0139.mjs` tidak pernah bisa dijalankan.** Sebuah komentar SQL `-- Mantan (nonaktif)` tertulis di LUAR backtick penutup, jadi `--` terbaca sebagai operator JavaScript. Berkasnya `SyntaxError` sejak 14 September — tes yang bahkan tidak bisa diurai adalah tes yang tidak menjaga apa pun, dan tidak ada yang menyadarinya karena tidak ada yang menjalankan seluruh suite sekaligus.

**Tiga migration tertinggal dalam keadaan tersabotase.** Pemutaran `sabotase-01*.mjs` yang terhenti di tengah oleh batas waktu tidak sempat memulihkan berkasnya:

| Berkas | Yang tertinggal rusak | Akibatnya kalau dijalankan |
|---|---|---|
| `0133` | penjaga `v_d.status <> 'received'` di `teruskan_kiriman` hilang | kiriman yang belum diterima bisa "diteruskan" — memindahkan stok yang tidak pernah berpindah |
| `0122` | `if v_total > 0` jadi `>= 0` | nota bertotal Rp0 memaksa entri kas Rp0, dan `catat_kas_di` menolaknya |
| `0125` | `payment_source = v_sumber` jadi `= null` | setiap pembayaran kehilangan catatan sumbernya — kas atau pusat tidak bisa dibedakan lagi |

Ketiganya ditemukan audit & tes migration, bukan oleh pembacaan. Blok `0133` disusun ulang dari kontrak yang dipatok audit dan tesnya sendiri; ketiganya lalu diuji di Postgres sungguhan.

Ini pelajaran soal cara saya bekerja, bukan soal kodenya: pemutaran sabotase yang dihentikan paksa meninggalkan berkas yang rusak **di direktori kerja**, dan satu-satunya yang menangkapnya adalah menjalankan **seluruh** audit dan **seluruh** tes migration sesudahnya — bukan hanya yang berhubungan dengan pekerjaan hari itu.

## Ekspor ESB memakai satuan beli

> "untuk saat ini perbaiki ke satuan beli saja export nya"

**Tidak perlu migration.**

ESB menolak pembelian yang dikirim dalam satuan yang bukan satuan belinya: *"product must be set to purchasable"*. Berjaya Hub menyimpan segalanya dalam satuan kecil — 3 pack plastik tersimpan sebagai 300 pcs — jadi yang berangkat selama ini selalu pcs/gram.

Sejak sekarang, **hanya di titik ekspor**, tiga sel diubah:

```
300 pcs @Rp40/pcs      ->  3 PACK@100PCS  @Rp4.000/pack
496 gr  @Rp43,9012/gr  ->  0,496 KG       @Rp43.901,2097/kg
```

Stok, HPP, dan seluruh isi database **tidak tersentuh**.

### Pengalinya dari Berjaya Hub, bukan dari ESB

`purchase_qty` milik Master Produk — bukan kolom `Qty` pada Master Product Data ESB, yang terbukti terbalik pada **234 dari 647 produk**. Mengonversi dengan angka itu menghasilkan berkas yang **diterima** ESB dengan jumlah salah seribu kali lipat, dan kesalahan yang diterima jauh lebih mahal daripada kesalahan yang ditolak.

### Kegagalan termahalnya: konversi setengah jalan

Mengonversi qty tanpa harga menghasilkan `3 PACK @Rp40 = Rp120` untuk barang seharga Rp12.000. Sebaliknya: `300 PACK @Rp4.000 = Rp1,2 juta`. **ESB menerima keduanya tanpa keluhan** — selisihnya baru muncul saat dicocokkan dengan tagihan supplier.

Maka Unit, Qty, dan Price ketiganya wajib datang dari satu hasil `keSatuanBeli` yang sama, dan tiga sabotase terpisah menjaganya.

### Harga dihitung dari total baris, bukan dari `unit_cost × isi`

`unit_cost` sendiri sudah hasil bagi, jadi mengalikannya kembali menumpuk galat di atas galat:

```
10000 / 290 = 34.48275862068966
34.48275862068966 × 290 = 10000.000000000002
```

Dihitung dari `line_total` langsung, satu pack berharga persis Rp10.000. (Pembagi 62 yang dipakai di percobaan pertama **kebetulan** bulat pulang-pergi — pemeriksaannya jadi tidak membuktikan apa pun, dan diganti.)

### Dua keputusan, dan alasannya

| Keadaan | Keputusan |
|---|---|
| Produk tanpa satuan beli | berangkat dalam satuan kecil, persis seperti sebelumnya — sebagian bahan memang dibeli eceran |
| 100 pcs dari pack isi 62 | `1,6129 PACK`. Dibulatkan ke 2 pack berarti mengirim 124 pcs untuk barang yang diterima 100 — dan angkanya tetap terlihat wajar di ESB |

### Qty juga dibatasi 4 desimal — dan harganya harus menyusul

Versi pertama membatasi qty di **6** desimal, dengan alasan "jumlah lebih penting ketepatannya daripada harga". Itu bukan aturan ESB melainkan dugaan, dan ESB membantahnya: *"qty cannot have more than 4 decimal places"*.

Angkanya sekarang 4, sama dengan harga — datang dari pesan penolakannya, bukan dari penalaran tentang berapa yang pantas.

Tapi memotong qty saja belum selesai. **Urutannya yang menentukan:**

```
qty penuh   1,6129032258064515
qty dikirim 1,6129

harga dari qty PENUH   -> 12.000,0000  ->  1,6129 × 12.000,0000 = Rp19.354,80   ✗
harga dari qty BULAT   -> 12.000,0240  ->  1,6129 × 12.000,0240 = Rp19.354,84   ✓
```

Selisih Rp0,04 itu tidak pernah memicu error apa pun. Ia cuma membuat pembelian di ESB tidak pernah persis cocok dengan tagihan supplier — dan yang mencocokkannya berbulan-bulan kemudian tidak punya cara tahu sebabnya. Jadi harganya dihitung dari qty yang **sudah** dibulatkan.

Satu penjaga tambahan: qty yang membulat jadi **nol** (1 gram dari satuan beli isi 100.000 = 0,00001) tidak dikonversi sama sekali. Pembelian berjumlah nol akan diterima ESB dengan tenang sebagai barang yang tidak pernah datang.

Diperiksa sampai ke berkasnya: XML di dalam `.xlsx` memang berisi `1.6129`, bukan perluasan biner 16 digit. Itu pemeriksaan yang sama yang dulu membongkar jebakan `193.5484`.

### Dan yang nyaris jadi jalan buntu

Daftar pemetaan Unit di layar Ekspor ESB dibangun dari `base_unit`. Sejak ekspor memakai satuan beli, nilai yang dicari adalah `purchase_unit` — jadi setiap nota akan tertahan dengan alasan *"PACK@30PCS belum dipetakan"*, **di layar yang tidak punya baris `PACK@30PCS`**. Kemampuannya ada, jalannya tidak ada di layar; pola yang sudah beberapa kali muncul di proyek ini. `satuanPerluDipetakan()` memuat keduanya.

- [x] **Ekspor ESB dalam satuan beli** — 23 sabotase

## Empat desimal yang sebenarnya enam belas

> "kendala lainnya adalah 'price cannot have more than 4 decimal places', apakah ada yang bisa diperbaiki dari ini?"

**Tidak perlu migration.**

`unit_cost` adalah hasil bagi `line_total / qty` (0123), dan pembagian itu hampir selalu berulang:

```
Rp12.000 untuk 62 pcs  ->  193.5483870967742
Rp3.000  untuk 260 gr  ->  11.538461538461538
Rp20.000 untuk 1040 gr ->  19.23076923076923
```

Yang menipu: **Excel menampilkan `193.5484`** — empat desimal, terlihat persis memenuhi syarat. Yang tersimpan di selnya enam belas digit, dan itulah yang dibaca ESB. Jadi berkasnya terlihat benar bagi siapa pun yang memeriksanya sebelum mengunggah, lalu ditolak.

Harga kini dibulatkan ke 4 desimal di titik emisi. ESB menghitung sendiri `Amount = Qty × Price`, jadi pembulatannya menggeser total dokumen paling banyak setengah satuan desimal terakhir dikali qty — untuk 62 pcs itu 0,003 rupiah.

### `toFixed` vs `Math.round` — dan catatan yang salah

Versi pertama berkas ini menulis bahwa `Number(x.toFixed(4))` lebih unggul dari `Math.round(x * 1e4) / 1e4`, lengkap dengan contoh. Contohnya keliru. Keduanya memang berbeda pada nilai tepat-di-tengah — `2.00005` jadi `2` lewat yang pertama dan `2.0001` lewat yang kedua — tapi **tidak ada yang "benar"**: `2.00005` tidak bisa diwakili persis sebagai double, dan yang sungguh tersimpan `2.0000499999999999723`.

Tesnya karena itu tidak mengunci hasil pembulatan angka mana pun — itu berarti mengunci kebetulan representasi biner. Yang diuji **sifatnya**: hasilnya tidak lebih dari 4 desimal, dan tidak meleset lebih dari setengah satuan desimal terakhir.

Harga yang **belum diisi** tetap `null`, bukan 0. "Belum tahu harganya" dan "gratis" adalah dua hal berbeda, dan yang kedua ikut masuk ke biaya rata-rata bahan.

## Supplier punya daftar pasti, dan daftarnya datang dari ESB

> "kita lanjutkan untuk perihal supplier, jadi berjaya hub dibuat ada supplier pasti agar tidak berbeda dari esb, nama nama supplier akan saya samakan dengan esb"

**Perlu migration `0144`.**

### Tidak ada tabel `suppliers` baru

Godaan pertama adalah membuat tabel supplier sendiri lalu mengisinya dari nama-nama yang sudah terlanjur diketik. Itu salah arah: daftar yang benar bukan milik Berjaya Hub, melainkan milik **ESB**. Daftar buatan sendiri akan menyimpang dari ESB pada hari pertama supplier baru ditambahkan di sana.

Jadi yang dipakai `esb_master` — tabel yang memang untuk itu sejak `0127`, lengkap dengan alur impor, layar, dan aturan "diganti tiap impor". `0144` cuma memperlebar dua `check`. Berkas **Master Supplier With Bank** dari ESB diunggah apa adanya: 35 supplier terbaca, header di baris ke-6, kode ESB (`CK00`…`CK35`) ikut tersimpan.

Efek samping yang menguntungkan: tab **Hutang Supplier** mengelompokkan per teks nama. Hari ini "Pasar" dan "pasar " adalah dua kelompok hutang berbeda untuk satu supplier yang sama.

### Yang berangkat ke ESB nama DAFTARNYA, bukan yang diketik

`"toko beras ridho"` berangkat sebagai **`"Toko Beras Ridho"`**. Mengirim ejaan yang diketik berarti mengirim nama yang, bagi ESB, bukan nama yang sama — dan penolakannya terjadi di ESB, jauh dari layar yang mengetiknya.

Tiga keadaan, dan ketiganya harus bisa dibedakan:

| Keadaan | Artinya | Nasib notanya |
|---|---|---|
| `daftar` | ada di daftar induk ESB | berangkat |
| `dipetakan` | ejaan lama yang sudah dipetakan | berangkat sebagai nama ESB-nya |
| `tak-dikenal` | tidak ada di keduanya | **ditahan**, alasannya terbaca |

### Normalisasinya sengaja dangkal

Hanya huruf besar-kecil dan spasi berlebih. Titik, koma, dan "PT"/"CV" **tidak** dibuang: `PT KIMIA YASA` dan `CV KIMIA YASA` adalah dua badan hukum berbeda, dan mencocokkan keduanya akan menaruh pembelian di akun yang salah tanpa satu pun tanda di layar.

Konsekuensinya jujur: `PD Es Cristal Glass` (tanpa titik) **tidak** otomatis cocok dengan `PD. Es Cristal Glass`. Ia perlu dipetakan sekali — dan untuk itulah layar pemetaannya ada.

Aturan ini juga dipinjam `buatPeta`, yang dulu punya aturannya sendiri (`trim().toLowerCase()` tanpa merapikan spasi ganda). Dua aturan untuk satu pekerjaan pasti menyimpang: `"AB  Sentul"` hasil salin-tempel akan cocok di satu jalur dan tidak di jalur lain, dan tidak ada layar yang bisa menunjukkan bedanya.

### Nota lama tidak ditulis ulang

Teks di `goods_receipts.supplier` adalah catatan apa yang **dulu** diketik orang. Menimpanya menghapus jejak itu tanpa bisa dikembalikan. Jadi ejaan lama **dipetakan**, persis seperti nama outlet dipetakan ke Branch — dipetakan sekali, notanya utuh. Auditnya menolak `UPDATE` apa pun yang menyentuh kolom itu.

`nama_supplier_terpakai()` memberi tahu ejaan apa saja yang masih beredar, beserta **berapa notanya** dan **berapa yang belum diekspor**. Urutannya mendahulukan yang belum diekspor: ejaan dengan 40 nota yang semuanya sudah berangkat ke ESB adalah kerapian, bukan penghalang — ia turun di bawah ejaan dengan 1 nota yang masih menunggu.

Kelompok Supplier di layar pemetaan hanya memuat ejaan yang **tidak ada** di daftar induk. Menampilkan seluruh nama yang pernah dipakai akan membuat 30 baris yang sudah benar tampil sebagai "belum dipetakan", dan yang beberapa benar-benar bermasalah tenggelam di antaranya.

### Staff tidak dikunci

Kolom Supplier jadi dropdown dengan pencarian, **tapi nama baru tetap boleh diketik**. Memaksa memilih dari daftar berarti pembelian mendadak dari supplier baru tidak bisa dicatat sama sekali sampai admin sempat menambahkannya di ESB dan mengimpor ulang — dan yang memegang nota kertas di depan supplier jam 9 malam tidak bisa menunggu itu.

Notanya tersimpan; yang tertahan cuma ekspornya, dan alasannya terbaca di kedua sisi: keterangan di bawah kolomnya untuk staff, baris di tabel "belum dipetakan" untuk admin.

### Dua kelonggaran yang sengaja ada

**Daftar induk yang masih kosong melewati pemeriksaan sepenuhnya.** BU yang belum sempat mengimpor daftar supplier tidak boleh mendadak kehilangan seluruh notanya karena aturan yang baru dinyalakan. Sabotase untuk ini ada dan tertangkap.

**Pemetaan yang menunjuk nama yang sudah lenyap dari daftar induk tidak dianggap sah.** ESB bisa menonaktifkan supplier, lalu impor berikutnya menghapusnya — sementara pemetaannya tetap tinggal dan terus mengirim nama hantu yang ditolak ESB tanpa ada yang tahu sebabnya.

### Izin baca yang nyaris membuat seluruhnya sia-sia

Ditemukan saat mencoba mengetik "Super" di layar nota dan dropdown-nya tidak muncul.

Kebijakan RLS `esb_master` dari `0127` berbunyi `for all` dengan syarat `is_bu_admin`. Itu benar untuk **menulis** — daftar induk memang keputusan administratif. Tapi ia juga menutup **membaca**, dan yang perlu memilih supplier dari daftar justru **staff**.

Kegagalannya paling diam dari semua yang pernah ditemukan di proyek ini:

1. RLS yang menolak `SELECT` **tidak melempar galat** — ia mengembalikan nol baris.
2. Layar nota melihat daftar kosong dan menyimpulkan *"daftarnya belum diimpor"*.
3. Jalur cadangannya menyala: kotak teks bebas, persis seperti sebelum fitur ini ada.
4. Admin yang mengujinya sendiri **melihat dropdown yang berfungsi** — karena ia memang admin.

Tidak ada error di mana pun, dan satu-satunya orang yang bisa menemukannya adalah staff yang tidak punya cara melaporkannya selain "dropdown-nya tidak keluar".

`0144` menambah policy `esb_master_baca_anggota`: **hanya `SELECT`**, dan hanya untuk anggota BU-nya. Menulis tetap `is_bu_admin`. `esb_map` tidak ikut dibuka — isinya tidak pernah dibaca layar staff, dan membuka yang tidak perlu adalah kebiasaan yang mahal.

Tiga sabotase menjaganya: izin bacanya dicabut, izinnya jadi `for all`, dan izinnya dilonggarkan lintas BU.

- [x] **Master Supplier dari ESB, ejaan lama dipetakan** (`0144`) — 31 sabotase

### Dua sabotase yang lolos, dan kenapa

| Sabotase | Kenapa lolos |
|---|---|
| nama constraint ditebak, bukan dicari di katalog | ada **dua** blok `do $$`, dan `String.replace` cuma mengganti yang pertama — blok kedua masih memuat kalimat yang sama, jadi audit "ada atau tidak" tetap hijau. Sekarang jumlahnya dihitung, harus 2 |
| penyaring jenis di `petaSupplier` dicabut | fixture tesnya memakai nama yang **sudah ada** sebagai supplier, jadi baris itu dibuang aturan "nama kembar diabaikan" — bukan oleh penyaring yang sedang diuji. Namanya diganti jadi nama yang betul-betul lain |

Keduanya bentuk yang sama: **penjaga sebelah menutupi penjaga yang sedang diuji.**

## Tiga pack, tiga ratus pcs

> "di modul bahan, terima dari supplier, saya ingin di nama item nya ditampilkan juga satuan beli, agar staff yang input bisa mengetahui berapa jumlah yang diinput / tapi yang diinput tetap satuan kecilnya"

**Tidak perlu migration.**

### Angka yang ada di database dan tidak ada di layar

Plastik Pex dibeli per PACK isi 100 pcs, tapi Berjaya Hub selalu menyimpan satuan **kecil** — 3 pack masuk sebagai 300 pcs. Angka 100 itu sudah tersimpan di Master Produk sebagai `purchase_qty`, dan layar Terima dari Supplier tidak pernah menampilkannya.

Jadi staff yang memegang nota bertuliskan "3 pack" harus mengingat sendiri isi tiap pack untuk 279 barang. Kalau salah, 3 masuk sebagai 3 pcs: stok kurang 297, **tidak ada satu pun error**, angkanya masuk akal, notanya tersimpan rapi — dan selisihnya baru muncul saat stok opname.

Sekarang tiap baris menyebutnya sendiri: `1 PACK@100PCS = 100 pcs`.

### Angka pengalinya dari kolom, bukan dari nama

Bentuknya sengaja menyebut angkanya, bukan sekadar `PACK@100PCS`. Nama satuan beli diketik manusia dan tidak bisa dipercaya memuat angkanya — ada yang menulis `DUS`, `BALL`, `KARUNG`. Yang menentukan pengalinya selalu `purchase_qty`, jadi angka itulah yang ditampilkan.

Tiga hal sengaja **tidak** ditampilkan, dan alasannya sama: keterangan yang menyala saat semuanya normal berhenti dibaca dalam hitungan hari.

| Keadaan | Kenapa polos |
|---|---|
| `purchase_unit`/`purchase_qty` kosong | sebagian besar bahan memang dibeli per satuan kecil (gula per gram) — ratusan baris akan berlabel "belum diisi" padahal normal |
| isi = 1 | "1 BOTOL = 1 botol" benar tapi tidak ada yang perlu dikalikan |
| satuan beli = satuan kecil tapi isi ≠ 1 | datanya saling bertentangan; menampilkan "1 pcs = 100 pcs" justru mengajari staff mengalikan yang salah |

Kelengkapan datanya tetap terpantau di tempat yang memang untuk itu: catatan pada ekspor Master Produk dan `harga-curiga.js`.

### Yang TAMPIL dan yang DICARI dipisah — ini inti perubahannya

Pencarian di `search-select` mencocokkan `o.label`. Kalau keterangan satuan beli ikut masuk ke label, mengetik `100` akan memunculkan **setiap** barang yang isi pack-nya 100 — bukan barang yang namanya memuat 100. Untuk 279 bahan itu berarti kotak carinya berhenti menyaring apa pun, **tanpa satu pun error**, dan tidak ada yang akan menyebutnya kerusakan; ia cuma "jadi kurang enak dipakai".

Jadi opsi kini punya dua bidang: `label` untuk **mencocokkan**, `hint` untuk **menampilkan**. Tesnya membuktikan selisihnya nyata, bukan kebetulan:

```
ketik "100" lewat label   -> 2 dari 5 barang   (yang namanya memang memuat 100)
ketik "100" lewat tampilan -> 5 dari 5 barang  (kerusakan yang dicegah)
```

### Terlihat sesudah dipilih, bukan cuma di dropdown

Begitu barangnya dipilih, dropdown-nya tertutup — dan **justru sesudah itu** orangnya mengetik jumlahnya. Maka keterangannya ikut ke dalam kotaknya: `Plastik Pex Bawang Uk.10X30 (pcs) — 1 PACK@100PCS = 100 pcs`. Ia juga bertahan saat barisnya digambar ulang: ganti filter kategori, dan dialog **Edit Nota**.

Berlaku di semua layar yang memakai pemilih barang — Terima, Order ke CK, Kirim, Transfer, Draft SJ.

- [x] **Satuan beli tampil di pemilih barang** — 15 sabotase

### Dua sabotase yang lolos, dan kenapa

| Sabotase | Kenapa lolos |
|---|---|
| aturan "isi = 1" dicabut | fixture tesnya memakai `BOTOL`/`botol`, jadi yang menahannya **penjaga sebelah** ("satuan beli = satuan kecil"), bukan aturan yang sedang diuji. Fixture-nya diganti ke `PACK`/`pcs` |
| kelas `.ss-hint` diganti nama | auditnya mencari `/\.ss-hint/`, dan itu tetap cocok dengan `.ss-hint-nonaktif` — jebakan pencocokan awalan, untuk kesekian kalinya di proyek ini. Sekarang selektornya disebut lengkap sampai `{` |

## Jalan keluar yang ada di database dan tidak ada di layar

> "jika sudah di ekspor esb maka staff tidak bisa edit nota terima dari supplier, keterangannya hilangkan tanda ekspor esb dulu baru bisa ubah / tapi saya tidak bisa menemukan menghilangkan tanda ekspor esb nya, apakah memang belum dibuat?"

**Perlu migration `0143`.**

### Setengahnya sudah ada sejak 0127

Fungsi `batalkan_tanda_esb(uuid[])` ada sejak `0127`, izinnya sudah diberikan, pembungkusnya sudah ada di `esb.service.js`, bahkan saringan `termasukSudahEkspor` untuk menampilkan nota bertanda sudah ditulis. Yang tidak pernah ada: **satu pun tombol yang memanggilnya.**

Komentar di `0127` yang menjelaskan kenapa fungsi itu dibuat berbunyi:

> *"Tanpa ini, berkas yang ditolak ESB meninggalkan notanya tertandai selamanya dan satu-satunya jalan keluarnya lewat SQL Editor. Itu bukan jalan keluar; itu ketiadaan jalan keluar."*

Lalu layarnya tidak dibuat, jadi jalan keluarnya memang tetap SQL Editor — selama tiga migration, tanpa satu pun tes atau audit berubah warna. Fungsi yang ada tanpa layar yang memanggilnya sama saja dengan fungsi yang tidak ada; bedanya cuma, yang pertama membuat verifikasinya terlihat hijau.

Layarnya sekarang ada di **langkah 2** Ekspor ESB — bukan di dasar halaman. Yang membukanya sedang menunggu jawaban staff yang notanya terkunci.

### Membatalkan tanda TIDAK menghapus dokumennya di ESB

Ini yang membuat fitur ini bukan sekadar tombol. Kalau notanya benar-benar sudah masuk ESB, lalu tandanya dibuka, isinya diperbaiki, dan berkasnya diunggah ulang — ESB punya **dua** pembelian untuk barang yang sama, dan keduanya terlihat wajar. Selisihnya baru muncul berminggu-minggu kemudian sebagai stok yang tidak cocok.

Maka: peringatan itu terbaca di atas daftarnya **dan** diulang di kotak konfirmasi, dan **alasannya wajib** — minimal 10 huruf, ditegakkan di layar *dan* di server. Alasannya bukan birokrasi: ia yang membedakan *"ditolak ESB, belum masuk"* dari *"sudah masuk ESB, saya hapus manual di sana"*, dan itu satu-satunya keterangan yang akan tersedia saat selisihnya ditelusuri nanti. Jejaknya mencatat siapa, kapan, dan kenapa.

### Tanda tangan lamanya dibuang, bukan dibiarkan

`batalkan_tanda_esb(p_notas)` yang berparameter satu **di-`drop`**. Kalau ia dibiarkan hidup berdampingan dengan yang dua parameter, PostgREST memilih di antara keduanya berdasarkan **himpunan nama argumen** — dan satu panggilan yang `p_alasan`-nya `undefined` (yang dibuang `JSON.stringify` diam-diam) akan jatuh ke tanda tangan lama: berhasil, tanpa alasan, tanpa jejak. Persis bentuk kegagalan yang seluruh migration ini ada untuk mencegahnya.

### Jejaknya tidak dikosongkan saat diekspor ulang — dan itu sebuah jebakan

Kolom `esb_dibatalkan_at` sengaja dibiarkan terisi selamanya; ia catatan sejarah. Akibatnya sebuah baris bisa punya `esb_exported_at` **dan** `esb_dibatalkan_at` sekaligus, artinya *"pernah dibuka, lalu diekspor lagi"*. Layar yang cuma melihat `esb_dibatalkan_at is not null` akan melaporkan nota yang sehat sebagai nota yang tandanya sedang terbuka — dan orangnya akan membukanya lagi. Maka `keadaanTanda()` membandingkan **waktunya**, bukan ada-tidaknya.

### "Berhasil" tidak boleh berbohong

Database melewati baris milik BU lain, atau yang tandanya sudah dibuka orang lain sejak halaman dimuat, **tanpa melempar galat apa pun**. Jadi angka yang dikembalikannya selalu dibandingkan dengan jumlah yang dicentang: 3 dari 5 → peringatan dengan angkanya disebut, 0 → galat, bukan "berhasil".

### Pesan penolakannya menyebut siapa dan di mana

Pesan lama menyuruh *"batalkan tanda ekspornya dulu"* tanpa mengatakan bahwa staff tidak bisa melakukannya sendiri — jadi staff mencari tombol yang memang tidak ada di aplikasinya, lalu menyimpulkan aplikasinya rusak. Kalimatnya kini menyebut admin BU, layarnya, dan nama tombolnya — dan tinggal di **satu** fungsi (`tolak_karena_terekspor_esb`) yang dipanggil ketiga penjaga. Sebelumnya kalimat itu ditulis tiga kali di `0131`, dan dua di antaranya sudah berbeda kata.

- [x] **Batalkan tanda ekspor ESB, berjejak** (`0143`) — 23 sabotase

### Tiga alat verifikasi yang ternyata tidak memverifikasi

Ditemukan sambil mengerjakan ini, dan ikut dibereskan:

| Alat | Kenapa ia tidak menjaga apa pun |
|---|---|
| `audit-pemetaan-esb.cjs` | mencari `saringTabel(` **di mana pun** di `esb.admin.js`. Layar baru membawa pemanggilannya sendiri, jadi kotak cari pemetaan bisa dicabut sepenuhnya tanpa audit berubah warna |
| `audit-nama-tak-dikenal.cjs` | pola parameternya memakai `[^()]`, jadi parameter bernilai bawaan berupa fungsi (`fmt = (v) => …`) tidak pernah tercatat — tiga temuan palsu, dan temuan palsu adalah cara audit mati |
| `test-saringan-jalur.mjs` | menyebut kolom lewat nomor indeks. Satu kolom "Catatan" ditambahkan ke buku resep, dan empat pemeriksaannya merah tanpa ada yang rusak |

Ketiganya diarahkan ulang ke **sifat** yang dijaga, bukan ke ejaan atau posisi: pemanggilan yang spesifik, parameter bernilai bawaan, kolom dicari lewat judulnya.

### Satu audit lama yang merah tanpa ada yang rusak

`tools/audit-istirahat.cjs` mencari `pastikanDiAreaOutlet(openSession, 'Istirahat')` apa adanya. Saat clock out dibolehkan di outlet mana pun yang ber-geofence, gerbangnya berganti nama jadi `pastikanDiAreaPresensi` dan menerima objek — auditnya merah, padahal gerbangnya utuh. Audit merah yang tidak menunjuk kerusakan apa pun adalah audit yang lama-lama diabaikan, jadi ia diarahkan ulang: yang dicek sekarang gerbangnya **dipanggil** untuk aksi Istirahat, dan kalimat penolakan GPS dibaca di `area-outlet.js` tempat aturannya sekarang tinggal.

## Kolom akun yang salah, dan kotak isian yang tidak pernah digambar

> *"ada miss disini, ternyata COA untuk disbursement diambil dari kantong kas outlet"*

### `1 1 02 01` bukan akun biaya

`0149` memetakan kolom `Account` berkas Disbursement dari **kategori biaya** entri kasnya — Bahan, Beban Biaya, Transportasi. Itu salah baca terhadap templatenya sendiri. Keempat baris contoh di `ESB_FNB_DISBURSEMENT_TEMPLATE_INDEX.xlsx` berisi `1 1 02 01` dan `1 1 02 02`: akun **harta**. Kolom itu menyatakan dari mana uangnya keluar, bukan untuk apa dibelanjakan.

Pemetaan COANo yang sudah ada mengatakan hal yang sama, dan terlihat di layar sepanjang waktu: `kas → 1 1 01 01`, `pusat → 1 1 02 00`, `tempo → 1 1 02 00`. Ketiganya cara bayar — sumber dana. Kategori biaya ditempelkan ke daftar yang sama dan tidak pernah cocok dengan isinya.

**Yang membuatnya mahal:** tidak ada satu pun layar Berjaya Hub yang bisa menunjukkannya. Berkasnya terunduh rapi, ESB menerimanya tanpa keluhan, dan pengeluarannya mendarat di akun yang salah. Yang menemukannya membaca laporan ESB berminggu-minggu kemudian, saat tidak ada lagi yang ingat pengeluaran mana itu.

### Sumbernya: outlet MILIK KANTONG, bukan outlet peruntukan

Uang kas tinggal di **kantong** (`cash_accounts`, 0063), dan sejak `0120` sebuah kantong bisa ditempeli outlet. Outlet itulah yang punya akun kas di ESB.

Ini bukan `cash_entries.outlet_id`. Yang itu outlet **peruntukan** ("uang ini dibelanjakan untuk outlet mana") dan sudah jadi kolom `Branch`. Keduanya sering sama dan kadang tidak: staff Gading Serpong boleh membelanjakan uang untuk outlet lain, dan uangnya tetap keluar dari kantong Gading Serpong. Memakai satu untuk keduanya benar di sebagian besar baris — dan diam-diam salah persis di baris yang paling perlu diperiksa. Tes PGlite-nya sengaja memakai dua outlet yang **berbeda**, dan menegaskannya (`§1 INTI: keduanya BERBEDA — kalau sama, tes ini tidak membuktikan apa pun`).

### Yang tidak punya kantong ditahan, bukan ditebak

Pemegang berjatah satu kantong tidak punya baris `cash_accounts` sama sekali — uangnya hidup sebagai `account_id IS NULL`, yang di layar bernama "Kas Utama". Entri seperti itu tidak punya outlet kantong untuk dibaca.

Jalan yang mudah adalah jatuh kembali ke outlet peruntukannya. Jalan itu tidak diambil: ia menghasilkan nomor akun yang **terlihat benar** untuk entri yang sumber dananya tidak diketahui, dan tidak ada layar yang bisa menunjukkan mana yang ditebak. Entri seperti itu tertahan dengan alasannya sendiri — *"Kantong kasnya belum punya outlet (Kas → Kantong Kas)"* — bukan dengan `COANo (kosong)` yang menunjuk ke layar pemetaan, tempat pekerjaan itu memang tidak bisa diselesaikan.

Keduanya `left join` di `kas_untuk_esb`. `join` biasa akan **menghilangkan** entri tanpa kantong — dan hilang dari daftar berarti hilang dari daftar tertahan juga: layar berbunyi "1 siap, 0 tertahan" untuk tiga entri, dan dua sisanya tidak punya satu pun tempat untuk muncul.

### Kategori biaya dibuang dari layar pemetaan

Selama ia di sana, Ekspor ESB menampilkan tiga baris merah abadi untuk pekerjaan yang tidak dipakai berkas mana pun — di tabel yang gunanya justru menyebutkan pekerjaan yang perlu. Penggantinya: nama outlet, dari **dua** sumber. Outlet BU ini (supaya sudah siap dipetakan sebelum pengeluaran pertamanya) dan `outlet_kantong_kas_esb()`, yang menyebut outlet kantong yang sungguh pernah dipakai — termasuk yang berada di **BU lain**, karena kas melekat pada orang (0040). Tanpa yang kedua, nama seperti itu muncul sebagai alasan tertahan tanpa satu pun baris untuk memperbaikinya; pola yang sudah berulang kali berakhir di SQL Editor.

### Kotak Supplier yang tidak pernah digambar

> *"di form aksi edit kas ini saya tidak bisa menambahkan supplier"*

Kotaknya ada di kode sejak `0149`, dengan syarat: digambar kalau daftar supplier ESB-nya tidak kosong. Daftarnya dimuat lewat `listEsbMaster(r.business_unit_id, 'supplier')`.

`cash_entries.business_unit_id` **deprecated sejak 0040** dan selalu `NULL`. Jadi daftarnya selalu kosong, jadi kotaknya tidak pernah muncul — tanpa satu pun galat, di dialog yang terbuka lengkap. Aksi massal "Isi Supplier" kena kolom yang sama: ia selalu berhenti di *"Daftar supplier ESB belum diimpor"*, kalimat yang menyuruh mengimpor daftar yang sudah ada.

Ini kolom yang **sama persis** yang membuat `kas_untuk_esb` mengembalikan nol baris sebelum `0150`. Dua gejala, satu sebab, dan yang kedua tidak ketahuan saat yang pertama dibetulkan. Sekarang BU-nya diturunkan dari outlet lewat `buKasEntri()`, dan `listCashEntriesAdmin` ikut mengambil `outlets!outlet_id(name, business_unit_id)`.

### Supplier wajib, dan hanya dari daftar

> *"wajibkan staff untuk isi supplier sesuai dengan data supplier yang sudah terdaftar"*

`allowCreate` dicabut dari ketiga form. Versi pertama membiarkannya hidup supaya pengeluaran mendadak jam 9 malam tidak gagal dicatat, dan menyerahkan penyaringannya ke ekspor. Yang terjadi: nama bebas tersimpan, entrinya tertahan berminggu-minggu kemudian, dan yang membetulkannya bukan orang yang mengetiknya — ia sudah tidak ingat nota mana itu.

Dua kelonggaran yang **tetap ada**, keduanya karena tanpanya form ini jadi form yang tidak bisa disimpan:

- **Wajib hanya kalau daftar induknya ada.** Bentuk yang sama persis dengan Purpose (`0147`). "Sesuai data terdaftar" tidak bisa dipenuhi kalau belum ada yang terdaftar; BU yang belum mengimpor Master Supplier akan kehilangan seluruh kemampuan mencatat kas keluar.
- **Nilai lama di luar daftar tetap ditawarkan, dan tetap boleh disimpan.** Tanpa yang pertama, membuka dialog koreksi untuk membetulkan satu huruf di keterangan akan **menghapus** nama yang sudah tersimpan — bug 0119 dalam bentuknya yang keempat. Tanpa yang kedua, entri bersupplier "Toko Ani" tidak bisa dikoreksi sama sekali sampai seseorang menemukan padanan ESB untuknya. Ia tidak jadi sah karenanya: keterangan di pilihannya berbunyi *"di luar daftar ESB — akan tertahan saat diekspor"*.

Aturannya tinggal di satu modul (`supplier-kas.js`) yang dipakai ketiga form. Ditulis tiga kali, yang terjadi bukan galat melainkan celah: satu form mewajibkan, dua tidak, dan yang lolos lewat form yang longgar baru ketahuan sebagai baris tertahan.

### Lima alat verifikasi yang ternyata tidak memverifikasi

Semuanya bentuk yang sama — **hijau karena sasarannya ada di tempat lain** — dan tiga di antaranya sudah begitu sejak sebelum pekerjaan ini:

| Alat | Kenapa ia tidak menjaga apa pun |
|---|---|
| `audit-master-supplier.cjs` | mencari **satu** `masterSupplier: petaSupplier(master)`. Ada dua (Purchase & Disbursement), jadi daftarnya bisa dicabut dari salah satunya dan auditnya menemukan yang lain |
| `sabotase-0144.mjs` | tidak punya penjaga `>1 kali` sama sekali. Setelah ditambahkan, **dua** sabotase lain ikut ketahuan mengenai tempat yang salah selama ini |
| `sabotase-0128.mjs` | tiga polanya sudah tidak ada di berkasnya — bentuk kodenya berubah saat dokumen ketiga & keempat lahir. Sabotase yang tidak terpasang tidak membuktikan apa pun |
| `sabotase-0141.mjs` | daftar kolom `listCashEntriesAdmin` tumbuh di 0149; polanya tidak menunjuk ke mana pun lagi |
| `audit-disbursement.cjs` | jendela `slice(i, i + 2000)`-nya sebagian besar berisi spasi, karena `tanpaKomentar` **mengosongkan** komentar tanpa memendekkan berkasnya |

Yang baru dijaga dengan **hitungan**, bukan keberadaan: `periksaSupplierKas` harus muncul dua kali di tiap layar kas, `masterSupplier: petaSupplier(master)` dua kali di `esb.admin.js`. Pola yang muncul lebih dari sekali sekarang ditolak sabotase-nya sebelum dijalankan.

- [x] **COA Disbursement dari kantong + supplier kas wajib** (`0151`) — 33 sabotase

## Gerbang yang menjawab pertanyaan yang salah

> *"jadi apakah ada kemungkinan staff tidak memakai kantong kas, sehingga tidak tercatat?"*

Ya — dan bukan karena staff lalai. **Formnya tidak pernah bertanya.**

### `limit > 1` menjawab "berapa banyak", bukan "apakah perlu ditanya"

Pilihan kantong di form Kas Masuk & Kas Keluar digantung pada satu baris:

```js
const pakaiKantong = limit > 1;
```

`limit` adalah **jatah** — berapa banyak kantong seseorang boleh punya, diatur admin di Master User. Orang berjatah 1 yang sudah punya satu kantong justru yang paling jelas jawabannya, dan justru dia yang tidak pernah ditanya. `account_id` tinggal `NULL`, dan uangnya mendarat di "Kas Utama".

Sementara itu **pembayaran nota lewat modul Bahan selalu memilih kantong secara eksplisit**. Dua jalur menulis tabel yang sama; satu bertanya, satu tidak. Hasilnya angka yang mustahil di layar Kantong Kas:

```
Kas Serpong   Rp  -46.000    <- nota, membebani kantong
Kas Utama     Rp +101.600    <- kas masuk & keluar tanpa kantong
```

Saldo totalnya benar (Rp 55.600). Uangnya tercatat penuh — ada di Mutasi Kas, ada foto notanya, ada suppliernya. **Tidak ada satu pun angka di layar yang terlihat salah.** Yang rusak pembagiannya, dan sejak `0151` pembagian itulah kolom `Account` berkas Disbursement — jadi entri Kas Utama tertahan.

### Kas MASUK ikut ditanya, dan itu bukan tambahan yang bisa dilewat

Kalau hanya kas keluar yang diwajibkan, keadaannya justru **memburuk**: uang masuk terus menumpuk di Kas Utama sementara belanjanya membebani kantong, jadi kantongnya makin negatif setiap bulan. Persis bentuk angka di atas. Yang harus berhenti adalah uang masuk tanpa kantong.

### Dua kelonggaran yang sengaja tetap ada

- **Wajib hanya kalau ia punya kantong.** Bentuk yang sama dengan Purpose (`0147`) dan Supplier kas (`0151`). Menolak form orang yang belum punya kantong hanya membuat pengeluaran jam 9 malam tidak tercatat sama sekali — jauh lebih buruk daripada tercatat di Kas Utama, yang setidaknya bisa dipindahkan belakangan.
- **Kantong tanpa outlet tetap ditawarkan**, dengan keterangan *"belum punya outlet — akan tertahan saat diekspor ke ESB"*. Membuangnya akan membuat orang yang seluruh kantongnya belum ber-outlet menghadapi dropdown kosong yang wajib diisi.

"Kas Utama" sendiri **tidak** ditawarkan: ia bukan kantong, ia nama untuk ketiadaan kantong, dan menawarkannya berarti menawarkan keadaan yang sedang diperbaiki sebagai jawaban yang sah.

### ⇄ Pindah Kas tidak memperbaiki entri yang terlanjur

`pindah_kas()` (0063) memindahkan **saldo** dengan membuat sepasang entri baru. Entri belanja aslinya tetap ber-`account_id` NULL, jadi tetap tertahan saat diekspor. Yang perlu diubah adalah kantong pada entrinya sendiri — dan `cash.admin.page.js` justru berkata *"Pemegang, kantong, jenis, dan foto notanya tidak bisa diubah dari sini."*

Aturan itu tetap berlaku untuk entri yang **berpasangan dengan baris lain**: pembayaran nota, penyesuaian nota, transfer. Yang dibuka `ubah_kantong_kas` hanya entri kas yang berdiri sendiri — dan supaya "berdiri sendiri" tidak punya dua definisi, fungsinya **menumpang `alasan_tolak_koreksi_kas`** alih-alih menyalin daftar syaratnya. Tesnya membuktikan itu bukan sekadar niat: melonggarkan penjaganya sementara ikut melonggarkan aksi massalnya.

### Lubang NULL yang ditemukan tesnya sendiri

Menulis §4 tes 0152 memunculkan ini di `boleh_koreksi_kas` (0141):

```sql
select is_super_admin(auth.uid())
    or p_holder = auth.uid()      -- NULL saat tidak ada sesi
    or exists (…);
```

`false or NULL or false` adalah **NULL**, bukan false. Dan di pemanggilnya, `if not boleh_koreksi_kas(…) then return 'bukan wewenangmu'` — `not NULL` juga NULL, jadi **IF-nya tidak menyala**. `alasan_tolak_koreksi_kas` jatuh sampai `return null`, yang artinya "tidak ada alasan menolak": pemanggil tanpa sesi dinyatakan **boleh**.

Hari ini tidak bisa dicapai dari luar — `grant execute` hanya untuk `authenticated`, jadi PostgREST menolak anon sebelum fungsinya jalan. Tapi fungsi ini satu-satunya tempat jawaban "boleh atau tidak" tinggal, dan jawaban NULL dari sana akan diteruskan apa adanya oleh pemanggil berikutnya yang lupa mem-`coalesce`. Ditutup di sumbernya, sekali, dengan ketiga penjaga lamanya disalin apa adanya.

### Satu migration yang isinya sudah hilang tanpa ada yang tahu

`audit-esb-transfer.cjs` merah dengan alasan yang tidak ada hubungannya dengan pekerjaan ini: `tandai_kiriman_esb` di `0128` **kehilangan baris `and d.esb_exported_at is null`** — yang tersisa di berkasnya cuma baris kosong berisi lima spasi, persis di tempatnya. Kemungkinan besar satu sabotase lama mati sebelum sempat memulihkan berkasnya.

Tanpa penjaga itu, kiriman yang sudah bertanda ikut ditimpa stempel barunya, dan jejak kapan ia benar-benar berangkat ke ESB hilang — jejak yang jadi satu-satunya jawaban untuk "kenapa ini terunggah dua kali" berbulan-bulan kemudian. Dipulihkan, dan sabotase-nya diarahkan ke penjaga itu, bukan ke indeks parsial yang kebetulan memuat kata yang sama.

`sabotase-0128.mjs` juga punya satu sabotase yang **lolos karena namanya masih ada**: ia menyisipkan `const n = 0; void (…)` di depan rantai penandaan, dan `indexOf('tandaiKirimanEsb(')` milik auditnya tetap menemukannya sesudah `unduhEsb`. Yang dicabut sekarang pemanggilannya sendiri.

- [x] **Kantong wajib dipilih + entri bisa dipindahkan ke kantong** (`0152`) — 29 sabotase

## Izin yang ada di database dan tidak ada di layar — lagi

> *"untuk cash ledger, seharusnya kantong kas bisa ambil dari kantong kas outlet manapun ... termasuk bisa dibayar pusat, jadi tidak mengurangi jumlah kas outlet nya"*

### Bagian pertamanya sudah ada sejak `0126`

`boleh_membebani_kas` membuka kantong **ber-outlet** untuk siapa pun yang bertugas di BU outlet itu, dan `catat_kas_di` (0120) sudah menulisnya dengan `holder_id` = pemilik kantongnya. Modul Bahan memakai keduanya untuk pembayaran nota sejak lama.

Form Kas Keluar memanggil `listMyCashAccounts()` — kantong **sendiri**. Jadi Risma bisa membelanjakan kas Central Kitchen lewat modul Bahan, dan tidak bisa lewat modul Kas. Kemampuannya ada, jalannya tidak ada di layar; ini kesekian kalinya pola itu muncul di proyek ini.

Satu hal yang memang kurang di database: `catat_kas_di` lahir sebelum kolom `supplier` ada (`0149`). Lewat jalur itu Payment To akan diam-diam kosong, dan entrinya tertahan saat diekspor dengan alasan yang terlihat datang entah dari mana. Tanda tangan lamanya dibuang — PostgREST memilih overload lewat himpunan nama argumen, dan dua tanda tangan berarti permintaan lama memilih yang lama.

### "Dibayar Pusat": `0125` sudah menjawab, dan jawabannya tidak bisa dipakai

Untuk **nota**, pembayaran Pusat sengaja tidak meninggalkan satu baris pun di `cash_entries`; faktanya disimpan di notanya (`payment_source`). `0125` juga menolak membuat kantong "Kas Pusat", karena saldonya akan minus terus-menerus dan ada yang harus merekonsiliasinya.

Untuk Cash Ledger tidak ada nota yang bisa menyimpannya — entri kasnya sendiri satu-satunya catatan. Tanpa baris, pengeluarannya tidak tercatat di mana pun dan tidak bisa diekspor sebagai Disbursement.

Jadi barisnya **ada**, ditandai `dibayar_pusat`, dan dikecualikan dari setiap perhitungan saldo. Kolom `pusat` di pemetaan COANo sudah ada sejak lama (`pusat → 1 1 02 00`), jadi ekspornya sudah punya akun untuk dituju sebelum fitur ini ditulis.

### Satu tempat yang terlewat tidak melempar apa pun

Kalimat itu ditulis `0141` saat mengecualikan `dicoret_at`, dan ia mengerjakan seluruh tempatnya sekaligus. `0153` melakukan hal yang sama untuk `dibayar_pusat`:

| Tempat | Kalau terlewat |
|---|---|
| `cash_balances` | saldo pemegang berkurang oleh uang yang tak pernah ada di tangannya |
| `cash_account_balances` | saldo per kantong ikut salah |
| `pindah_kas` | uang yang **sungguh** ada di Kas Utama tidak bisa dipindahkan — "saldo tidak cukup" untuk angka yang terlihat jelas di layar sebelah |
| `daftar_kantong_kas` | layar Kantong Kas menyebut angka yang berbeda dari `cash_balances` |

`atur_kantong_kas` **tidak** ikut, dan itu disengaja: pemeriksaan "kantong masih berisi" di sana menyaring `account_id = p_id`, dan baris Pusat selalu ber-`account_id` NULL. Menambahkan saringan yang tidak bisa mengubah satu pun jawaban hanya membuat orang berikutnya mengira ia load-bearing.

### Tujuh tempat menulis `coalesce(ca.name, 'Kas Utama')`

Baris Pusat ber-`account_id` NULL, jadi ketujuhnya akan menyebutnya "Kas Utama" — laporan yang mengatakan uangnya keluar dari kas pemegangnya, padahal ia tidak pernah ada di tangannya. Satu fungsi (`label_kantong_kas`) dipakai semua yang menampilkan, bukan tujuh salinan `case when` yang cepat atau lambat berbeda.

### Lima fungsi DISALIN, bukan diketik ulang

`pindah_kas`, `daftar_kantong_kas`, `riwayat_kas_saya`, `laporan_kas_user`, `rincian_mutasi_kas` — semuanya panjang, dan semuanya harus berubah pada satu ekspresi saja. Mengetiknya ulang berarti mengetik ulang seluruh isinya; yang terlupa tidak melempar error, ia cuma menghilangkan satu penjaga.

Jadi isinya disalin mentah dari migration asalnya lewat skrip, lalu `audit-bayar-pusat.cjs` memeriksa tiap penjaga lamanya satu per satu — `boleh_lihat_kas`, saringan "milikku" di riwayat, jatah kantong, `sort_order`, rumus nilai baris nota. Sabotase-nya mencabut masing-masing dan memastikan auditnya merah.

**Dua di antaranya lolos di percobaan pertama**, keduanya bentuk yang sama — sasarannya ada di tempat lain:

- `daftar_kantong_kas` punya **dua** cabang `union all`, masing-masing dengan `is_super_admin(auth.uid())`-nya sendiri. Mencabut yang pertama tidak membuat auditnya merah: yang ketemu milik cabang kedua.
- pembersih foto yatim di `catatKasKeluar` bentuknya sama persis dengan yang ada di `recordCashEntry`. Mencabutnya tidak terlihat.

Keduanya sekarang dihitung atau diikat ke blok yang memuatnya.

- [x] **Kas keluar dari kantong outlet lain + Dibayar Pusat** (`0153`) — 48 sabotase

### Keterangan yang ditulis dengan hati-hati, lalu dibuang di baris terakhir

`formDialog` menggambar `type: 'select'` begini (`js/core/ui.js`):

```js
`<option value="${escapeAttr(o.value)}">${escapeHtml(o.label)}</option>`
```

**`o.hint` tidak dipakai sama sekali** — hanya `searchselect` yang membacanya. `opsiKantong` menaruh nama outletnya di `hint`, jadi dropdown Sumber dana menampilkan "Kas Serpong" dan "Kas CK": dua kantong, milik dua orang, di dua outlet, tidak bisa dibedakan. Penjelasan pilihan "Dibayar Pusat" ikut hilang di sana.

Tidak ada galat, dan tidak ada satu pun tes yang bisa menyebutnya rusak — `opsiKantong` mengembalikan persis apa yang diminta. Yang salah adalah anggapan tentang siapa yang membacanya.

Sekarang seluruh keterangannya ada di `label` (`Kas CK iis — Central Kitchen Tangerang (Iis)`), `hint` tetap diisi untuk `searchselect` di layar lain, dan `audit-bayar-pusat.cjs` ikut membaca `js/core/ui.js`: kalau penggambar `select` suatu saat MULAI memakai `hint`, catatan di `labelKantong` jadi salah — dan catatan yang salah lebih buruk daripada tidak ada catatan.

## Gambar Excel menempel pada koordinat, bukan pada baris

> *"di admin portal, saya ingin ada import excel untuk inventaris asset ini, beserta foto nya apakah bisa?"*

Bisa — dan yang membuatnya berbahaya bukan teknisnya, melainkan caranya gagal.

### Yang ada di dalam berkas .xlsx

Gambar disimpan sebagai berkas di `xl/media/`, dan posisinya ditulis di `xl/drawings/` sebagai **jangkar**: *"mulai di kolom 0, baris 7"*. Ia tidak menempel pada baris seperti isi sel. Kalau jangkarnya bergeser satu, kursi memakai foto meja dan meja memakai foto lemari — setiap barisnya terisi, setiap kolomnya wajar, dan **tidak ada satu pun kolom yang bisa dipakai memeriksanya**.

Karena itu dua hal jadi wajib, dan keduanya dijaga sabotase:

1. **Pratinjau sebelum simpan.** Foto yang salah barang hanya bisa ketahuan oleh mata orang yang punya barangnya. Layarnya menampilkan "baris 5 — Kursi Kayu — *foto ini*" lebih dulu; `saveAsset` tidak pernah dipanggil dari jalur baca.
2. **Foto melayang dilaporkan, bukan dibuang.** Gambar yang jatuh di luar baris data adalah tanda paling awal bahwa jangkarnya tidak sejalan lagi. Membuangnya diam-diam menghilangkan satu-satunya petunjuk yang ada.

Thumbnail di pratinjau dicocokkan lewat **nomor baris**, bukan urutan `querySelectorAll('img')[i]` — mencocokkan dua daftar lewat posisi adalah persis kesalahan yang sedang dijaga layar itu, dan pratinjau yang salah justru *membenarkan* foto yang salah.

### Diuji terhadap berkas .xlsx sungguhan

`tools/fixtures/contoh-impor-aset.xlsx` adalah berkas Excel asli dengan tiga gambar tertanam, dan `tools/lib/baca-xlsx.cjs` membacanya dengan `zlib` bawaan Node — tanpa satu pun dependensi.

Fixture yang ditulis tangan sebagai JSON akan **memantulkan kembali anggapan yang sedang diuji**: kalau saya salah mengira jangkarnya 1-based, fixture-nya pun saya tulis 1-based, dan tesnya hijau untuk kode yang salah. Berkas sungguhan tidak bisa berbohong: gambar di sel A5 menghasilkan baris 4, dan baris data pertama memang ada di `aoa[4]`.

(ExcelJS sengaja tidak dipakai di tesnya — `npm install` gagal di mesin ini dengan ENOTEMPTY saat rename di dalam folder yang di-mount, dan tes yang menuntut pustaka yang tidak bisa dipasang adalah tes yang tidak pernah dijalankan siapa pun.)

### `row.values` milik ExcelJS 1-based

`.slice(1)` yang hilang menggeser **seluruh** kolom satu langkah: nama barang terbaca sebagai ID, dan setiap baris ditolak dengan *"ID tidak ada di inventaris ini"* — pesan yang menuduh orangnya mengubah kolom yang tidak pernah ia sentuh.

### Tiga sabotase yang tidak menyabotase apa pun

Ditemukan saat menjalankan harness-nya pertama kali, dan ketiganya jenis yang sama — **pemeriksa yang menjaga ejaan, bukan sifat**:

| Sabotase | Kenapa ia tidak merusak |
|---|---|
| header dikenali dari satu judul | fixture-nya tidak punya baris palsu yang memuat "Nama Barang" — jadi mencabut syarat kedua tidak mengubah hasil apa pun |
| kolom dibaca lewat indeks tetap | auditnya melarang `row[0]`; penggantinya `row?.[KOLOM.indexOf(judul)]` adalah indeks tetap juga, dan lolos larangan itu |
| `angkaSel` menerima sel kosong | klausa `teks(v) === ''` **tidak pernah mengubah satu pun jawaban** — `''` maupun `'   '` sama-sama gagal di penjaga `/\d/` di bawahnya |

Yang ketiga dibuang dari kodenya alih-alih dijaga sabotase yang tidak bisa merusak apa pun. Dua yang lain diarahkan ke sifatnya: fixture yang benar-benar menjebak, dan bentuk positif `kolom[judul]`.

### Satu laporan yang diam-diam tidak lengkap

Ditemukan sambil menambahkan filter Catatan: kalimat "filter yang sedang aktif" ditulis di **tiga** tempat dan ketiganya sudah menyimpang. Subjudul PDF tidak menyebut kata pencarian sama sekali — jadi menyaring "kursi" lalu mengunduh PDF menghasilkan berkas berjudul *"Semua outlet · 3 jenis barang"* untuk data yang sudah disaring, dan yang menerimanya tidak punya cara tahu ia melihat sebagian. Sekarang satu fungsi (`saringan-aset.js`), dipakai ketiganya.

- [x] **Filter Catatan + impor Excel bergambar untuk Inventaris Aset** — 31 sabotase

## Unduhan yang menjawab pertanyaan tentang BARANG, bukan tentang dokumen

> *"cek di modul pengiriman, apakah ada download excel untuk barang yang sudah terkirim di outlet?"*

Tidak ada. Yang ada cuma ekspor **per satu surat jalan**, dan tabel di Admin Portal berisi *dokumen* — No. Surat Jalan, Waktu, Dari, Ke, Status. Untuk menjawab *"bulan ini Serpong menerima apa saja dari CK"* orang harus membuka surat jalan satu per satu dan menggabungkannya sendiri di Excel.

Sekarang ada dua tombol di halaman Pengiriman, plus saringan **Dari outlet** & **Ke outlet**. Satu berkas, dua sheet: **Rincian** per baris barang, dan **Rekap** yang menjumlahkannya per barang.

### `received_qty` NULL bukan NOL

Ini aturan terpenting di fitur ini.

Kiriman yang masih di jalan punya `received_qty` NULL. Menjumlahkannya sebagai 0 menghasilkan laporan yang berbunyi **"Dikirim 100, Diterima 40"** — dan yang membacanya akan mencari 60 kilo yang tidak pernah hilang. `Number(null)` adalah `0`, jadi kesalahan ini tidak melempar apa pun; ia cuma menulis angka yang salah dengan rapi.

Tiga hal yang mengikutinya:

- Baris yang belum diterima **mengosongkan** Diterima, Selisih & Nilai Diterima — kosongnya sendiri adalah informasi, dan aturan yang sama sudah dipakai `dokumen.js` untuk satu surat jalan.
- Rekap punya kolom **"Belum diterima (baris)"**. Angka itulah yang membuat dua kolom lainnya bisa dipercaya.
- Selisih dijumlahkan **per baris**, bukan dihitung dari `Diterima − Dikirim` atas kolomnya. Kolom Dikirim memuat seluruh baris termasuk yang masih di jalan; mengurangkannya menghasilkan angka minus besar yang terbaca sebagai kehilangan. Untuk 10 kirim / 9 terima / 90 masih di jalan, Selisih-nya **−1**, bukan −91.

Dan `received_qty` **nol sungguhan** tetap dibedakan dari NULL: barangnya dihitung, hasilnya nol, Selisih-nya −4.

### Kedua bentuk disusun bersama

`susunRekapKiriman` mengembalikan rincian **dan** rekap dari satu penelusuran. Disusun terpisah, keduanya akan menyimpang — dan yang terlihat bukan galat: sheet Rincian menjumlahkan 412 kg, sheet Rekap menulis 408 kg, dan tidak ada satu pun layar yang bisa menjelaskan empat kilo itu ke mana. Tesnya menegaskan totalnya identik.

Rekapnya dikelompokkan per **produk**, bukan per nama: dua produk boleh bernama sama dengan satuan berbeda, dan menggabungkannya lewat nama akan menjumlahkan kilogram dengan pack.

### "Nilai" berarti sama dengan di surat jalan

`dokumen.js` menghitung Nilai = HPP × **dikirim**. Berkas ini memakai arti yang sama persis, dan nilai versi penerima diberi nama sendiri — **Nilai Diterima**. Dua kolom bernama sama yang menghitung hal berbeda adalah cara paling halus membuat dua laporan saling membantah.

### Audit lama yang menangkap bug baru

`audit-kolom-tabel.cjs` merah begitu query-nya ditulis:

```
.order('created_at') pada tabel dispatch_items — kolom itu tidak ada di skema.
```

Benar, dan lebih dalam dari yang disebutkannya. Saya menulis `.order('created_at', { referencedTable: 'dispatches' })` — dan PostgREST **tidak** mengurutkan baris tingkat atas lewat kolom embed to-one. Akibatnya bukan sekadar urutan yang salah: `ambilSemua` memanggil `.range()` berulang, dan **paginasi tanpa urutan yang pasti** membuat halaman kedua memuat baris yang sudah terbawa halaman pertama sementara yang lain hilang sama sekali. Totalnya salah, tanpa satu pun galat.

Diurutkan lewat `id` milik `dispatch_items` untuk paginasinya, lalu urutan yang dilihat orang disusun di memori.

Sekalian dibuang: `round()` di `dispatch.admin.page.js` yang didefinisikan dan tidak pernah dipanggil.

- [x] **Unduhan barang terkirim: Rincian + Rekap per barang** — 29 sabotase

## Tautan yang mati diam-diam, dan izin yang tidak pernah diputuskan

> *"jika foto yang ditabel itu di tap jadi hitam … tapi hanya di beberapa staff saja, tidak semua, di saya bisa"*

Dua sebab berbeda bertumpuk di satu gejala, dan dua-duanya terlihat seperti "role" atau "sinyal" — dua dugaan pertama yang selalu muncul, dan dua-duanya salah.

### Sebab 1 — tautannya dibekukan saat halaman dimuat

Bucket foto privat, jadi satu-satunya jalan masuk adalah signed URL, dan signed URL punya `exp`. Layar sebelumnya membuat URL-nya **sekali** untuk seluruh baris, lalu menaruhnya di `img.src` dan `<a href>`. Gambarnya sudah terunduh dan tinggal di cache, jadi tabelnya tetap terlihat normal selamanya — tidak ada satu pun tanda bahwa tautannya sudah mati.

Yang membedakan antar-orang bukan **siapa** mereka, melainkan **berapa lama** halamannya dibiarkan terbuka. Staff yang berkeliling outlet sambil mencocokkan barang, atau yang berpindah aplikasi lalu kembali (Android mengembalikan halaman lama apa adanya, tanpa memuat ulang), menekan tautan berumur dua jam. Yang membuka lalu langsung menekan tidak pernah melihatnya. Itulah "hanya di beberapa staff".

Jawabannya bukan memperpanjang umurnya. Umur panjang adalah harga yang dibayar orang lain: tautan sejam yang terlanjur tersalin ke WhatsApp bisa dibuka **siapa pun** selama sejam — tanpa login, tanpa peran, tanpa jejak. Jadi arahnya sebaliknya — **dibuat saat diketuk, dan umurnya pendek**: 60 detik untuk ketukan, 600 detik untuk thumbnail (`loading="lazy"` memuatnya saat digulir, jadi ia harus hidup beberapa menit). Selama dibuat tepat sebelum dipakai, pendek tidak pernah mengganggu siapa pun.

### Sebab 2 — satu layar, dua aturan izin

|  | policy | penjaga |
|---|---|---|
| baris aset | `assets_select` (`0045`) | `has_bu_scope` |
| foto aset | `asset_photo_select` (`0050`) | `has_outlet_scope` |

Staff yang cakupannya di satu outlet **melihat** baris aset outlet tetangga se-BU, dan tidak bisa membuka fotonya. Bukan karena ada yang memutuskan begitu: `0050` menyamakan keempat policy-nya ke prefix path sekaligus, dan SELECT ikut terbawa tanpa pertanyaan tersendiri.

`0154` menyamakannya — **hanya SELECT**. INSERT dan UPDATE tetap `has_outlet_scope`, DELETE tetap `is_admin_of_outlet`. Melonggarkan menulis "sekalian saja, kan berkasnya sama" adalah cara paling sering sebuah izin melebar tanpa ada yang memutuskan.

### Policy tidak boleh membaca tabel langsung

Versi pertama `0154` menulis `exists (select 1 from outlets …)` di dalam `using`, dan tes PGlite-nya menjawab `42501 permission denied for table outlets`. Ekspresi policy dinilai dengan hak **pemanggilnya** — jadi setiap pembacaan foto ikut menuntut hak SELECT atas `outlets`, dan yang tidak punya mendapat galat yang jatuh pada query **fotonya**, tanpa menyebut `outlets` sama sekali.

Diperbaiki dengan `asset_photo_bu(text)` — `security definer`, meneruskan `asset_photo_outlet` satu langkah ke BU-nya. Ini bug migration sungguhan, bukan bug harness.

### `createSignedUrls` menolak per objek, bukan per permintaan

Path yang tidak berizin cuma **hilang** dari hasilnya: tidak ada galat, tidak ada peringatan. Layarnya lalu menggambar tombol "Lihat" untuk baris itu, persis seperti baris yang tautannya gagal karena jaringan. Yang membacanya menyimpulkan "fotonya belum diunggah" — dan memfoto ulang barang yang fotonya sudah ada sejak setahun lalu.

### Satu kalimat untuk tiga sebab

Semua kegagalan foto dulu memakai kalimat yang sama, dan kalimat itu menuduh **peran outlet**. Yang tautannya cuma kedaluwarsa pergi meminta hak akses yang sudah ia punya. Sekarang `pesanGagalFoto` membedakan tiga:

- `"exp" claim timestamp check failed` → *muat ulang halamannya* (dan ia diperiksa **sebelum** kode 403-nya — kalau urutannya terbalik, justru kasus yang paling sering yang salah dikenali)
- 403/401/**404** → izin. "Not found" ikut di sini karena Storage sengaja tidak membocorkan keberadaan berkas.
- sisanya → kalimat umum, tanpa menuduh apa pun.

### PGlite berjalan sebagai superuser

`alter table … force row level security` **tidak cukup** untuk menguji policy di PGlite: superuser melewati RLS sepenuhnya, jadi tes yang mengira sedang memeriksa penolakan sebenarnya memeriksa nol hal. Tes 0154 memakai `set role authenticated` untuk berperan sebagai staff dan `reset role` untuk menjalankan migration-nya.

### Sabotase yang lolos, lagi, dengan bentuk yang sama

`if (error) throw error;` ada di banyak fungsi `asset.service.js`. Mencabutnya dari `getAssetPhotoUrl` tidak membuat auditnya merah — yang ketemu milik fungsi lain. Diikat ke bloknya lewat `indexOf`.

Sekalian ketahuan saat sweep: fixture `contoh-impor-aset.xlsx` pernah terbuka di Excel dan tersimpan ulang, dan Excel menulis jangkar gambarnya `<xdr:oneCellAnchor>` — dengan awalan namespace — sementara openpyxl menulisnya polos. Pembaca fixture-nya jadi melihat **nol** gambar di berkas yang jelas-jelas bergambar. `baca-xlsx.cjs` sekarang menerima kedua bentuk.

- [x] **Foto aset terlihat se-BU + tautan dibuat saat diketuk** (`0154`) — 23 sabotase

## Memperbaiki opname yang sudah ditutup — dan tanggal mana yang diperbaiki

> *"setelah stock opname selesai dan ditutup, ada case staff masih salah input, apakah admin bisa mengubah hasil stock opname ini agar sesuai"*

Bisa. Yang menentukan bentuknya bukan teknisnya, melainkan satu pertanyaan yang mudah terlewat: koreksinya berlaku sejak **kapan**.

### Dua cara memperbaiki, dan keduanya bukan hal yang sama

Menutup opname (`0085`) menulis `adjustment` ke `stock_movements`, dan `created_at`-nya adalah sumbu waktu yang dipakai `saldo_stok_pada` (`0137`) — yaitu stok akhir periode pada laporan COGS.

| | saldo hari ini | saldo per tanggal opname | COGS bulan itu |
|---|---|---|---|
| koreksi bertanggal **hari ini** | benar | **tetap salah** | **tetap salah** |
| koreksi bertanggal **saat opname ditutup** | benar | benar | benar |

Dua-duanya berbunyi "berhasil" di layar. Hanya yang kedua menjawab *"agar sesuai"*, jadi `created_at` pergerakan koreksinya **disetel eksplisit** ke `closed_at` sesi aslinya.

Harganya ditulis terang-terangan di dialognya: laporan yang sudah diekspor sebelum revisi akan berbeda dari laporan yang sama kalau dicetak ulang. Itu sebabnya alasannya **wajib** dan angka lamanya disimpan — laporan yang berubah sendiri tanpa jejak tidak bisa dibedakan dari angka yang dikarang.

### `system_qty` tidak boleh dibaca ulang

Jebakan paling mahal di `0155`.

`system_qty` adalah potret stok menurut sistem **saat bahannya dihitung**, dan penyesuaiannya `dihitung − sistem`. Begitu sesinya ditutup, stok sekarang **sudah memuat** penyesuaian itu. Membacanya ulang saat revisi berarti menghitung selisih terhadap angka yang sudah mengandung hasil opname itu sendiri — dan koreksinya berlaku dua kali. Itu persis bentuk bug nanas di `0114`: 6.400 dihitung 4.600, hasilnya 11.000.

Jadi potretnya **dibekukan**, dan yang ditulis ke buku stok adalah:

| | delta |
|---|---|
| ubah angka | `counted_baru − counted_lama` |
| tambah bahan terlewat | `counted − stok saat sesi ditutup` |
| buang baris salah barang | `system_qty − counted_lama` |

Ketiganya menjawab satu pertanyaan yang sama — *"berapa yang harus ditambahkan supaya saldo pada saat itu menjadi seperti seharusnya"* — dan ketiganya benar tanpa peduli apakah penutupan dulu menulis pergerakan atau tidak (bahan yang cocok dengan sistem tidak menghasilkan pergerakan sama sekali).

Yang **buang** khususnya: stoknya pulih ke angka **sebelum opname**, bukan ke nol. `tutup_opname` sengaja tidak menyentuh bahan yang tidak dihitung, jadi membuang hitungannya harus mengembalikan keadaan itu persis.

### Hanya sesi tertutup terakhir per outlet

Opname yang sudah ketiban opname berikutnya angkanya sudah tergantikan hitungan fisik yang lebih sahih; menulis koreksi bertanggal lampau di bawahnya cuma menggeser saldo hari ini sebesar koreksi yang tidak relevan lagi.

Sesi yang **sedang berjalan** juga menghalangi, dan alasannya bukan kerapian: `catat_hitungan_opname` memotret stok sistem saat hitungannya disimpan, jadi revisi membuat potret yang sudah terisi di sesi itu basi — dan basinya tidak terlihat sampai sesinya ditutup dengan penyesuaian yang salah.

Jalur *"buka sesi opname perbaikan"* yang sudah dipakai sejak `0137` tetap berlaku dan tidak berubah; `0155` adalah pilihan kedua untuk kasus "angkanya salah ketik", bukan penggantinya.

### Jejaknya tidak menumpang `sebelumnya`

Kolom `stock_count_items.sebelumnya` sudah ada dan bentuknya cocok — tapi `laporan-opname.js` membacanya sebagai *"bahan ini pernah dihitung dua orang dengan angka berbeda, periksa dulu"* dan menghitungnya di `jumlahBentrok`.

Menumpang di sana akan membuat setiap bahan yang direvisi admin muncul sebagai pertengkaran antar-penghitung yang tidak pernah terjadi. Kolomnya tetap valid, laporannya tetap tergambar, tidak ada satu pun galat — yang rusak cuma **artinya**. Jadi revisi punya kolom sendiri.

### Tidak dihitung ≠ tidak ditampilkan

Baris yang dibuang dikecualikan dari setiap angka (termasuk Nilai Opname, yaitu stok akhir di COGS) tapi **tidak dihapus**, dan dialog "Lihat" tetap menampilkannya beserta siapa yang membuangnya. Hitungan di bahan yang salah adalah satu-satunya petunjuk bahwa ada rak lain yang mungkin belum dihitung; menghapusnya menyisakan sesi yang terlihat rapi.

Yang menemukan kekurangan ini bukan saya — `audit-embed-mubazir.cjs` yang sudah ada: ia melaporkan embed `pembuang:user_profiles` diminta tapi tidak pernah digambar. Embed yang gagal membatalkan seluruh query PostgREST, jadi embed yang tidak ditampilkan bukan sekadar mubazir; ia menambah cara untuk gagal. Pilihannya jadi "buang embednya" atau "tampilkan datanya", dan yang kedua ternyata memang yang kurang.

### Empat sabotase yang tidak menyabotase apa pun

Ditemukan saat menjalankan harness-nya, dan tiga di antaranya satu bentuk: **fixture-nya tidak menjebak**.

| Sabotase | Kenapa ia tidak merusak |
|---|---|
| potret bahan terlewat memakai stok hari ini | BERAS di fixture tidak punya pergerakan sesudah penutupan, jadi stok-hari-ini dan stok-saat-ditutup kebetulan sama |
| ringkasan menghitung baris dibuang sebagai "direvisi" | baris yang dibuang di fixture `revisi`-nya kosong, jadi angkanya tidak berubah |
| `closed_at` kosong dianggap "paling baru" | yang diuji satu sisi kosong — dan apa pun memang lebih besar dari string kosong; penjaganya baru bekerja kalau **dua-duanya** kosong, yaitu tepat keadaan saat `closed_at` lupa diminta dari PostgREST |
| dampak pergerakan tidak diperlihatkan sebelum disimpan | auditnya cuma menuntut `teksDelta(` ada di berkasnya, dan ia masih dipakai di toast sesudah tersimpan |

Yang keempat diperbaiki dengan **menghitung**: `teksDelta(d)` (delta pratinjau, berbeda dari `d2` yang ditulis server) harus muncul dua kali — sekali di dialog ubah, sekali di dialog buang.

### Komentar SQL bukan kode

Pemeriksa "`now()` tidak boleh ada di `catat_koreksi_opname`" berteriak pada kode yang justru benar, karena `tanpaKomentar()` dibuat untuk JavaScript dan komentar `--` di dalam blok `$$` lolos — termasuk catatan `-- BUKAN now().` yang menjelaskan aturannya.

Arah sebaliknya lebih berbahaya dan bentuknya sama: potongan yang dicari sebuah pemeriksa bisa ada **hanya di dalam komentar** yang menjelaskannya, sementara kodenya sendiri sudah hilang. Auditnya sekarang membuang `--` sampai akhir baris, kecuali yang berada di dalam string literal.

- [x] **Revisi hasil opname yang sudah ditutup** (`0155`) — 42 sabotase

## Harness sabotase yang mati sebelum memulihkan berkasnya

Ditemukan bukan dengan mencarinya: `test-migrasi-0153.mjs` merah pada migration yang tidak sedang disentuh siapa pun, berjam-jam sesudah pekerjaan di sana selesai.

`0153` masih memegang sabotase di disk:

```sql
if false then
  raise exception 'Kas keluar harus menyebut outlet peruntukannya.';
end if;
```

Setiap harness memulihkan berkasnya lewat `process.on('exit', pulih)`, yang menutup keluar normal, Ctrl-C, dan SIGTERM — **tapi tidak SIGKILL**. Dan SIGKILL bukan hal langka di sini: ia terjadi saat harness-nya kena batas waktu dari luar, dan saat beberapa PGlite berjalan sekaligus lalu kehabisan memori. Dua-duanya terjadi di sesi yang sama.

Yang tertinggal tidak terlihat sebagai apa pun. Migration-nya tetap sah, aplikasinya tetap jalan, dan `grep` untuk kalimat penjaganya tetap ketemu — kalimatnya memang masih di sana, cuma tidak pernah dijalankan lagi. Satu-satunya tanda adalah satu tes merah di tempat yang salah.

Memeriksa POLA sabotasenya tidak bisa jadi jawaban: bentuknya tidak terbatas, dan sabotase yang menghapus satu baris tidak meninggalkan jejak tekstual apa pun untuk dicari. Yang bisa adalah penanda **kehadiran** — satu berkas yang ditulis sebelum berkas pertama dirusak dan dibuang sesudah semuanya pulih, karena berkas di disk adalah satu-satunya hal yang bertahan melewati SIGKILL.

Keempat puluh sembilan harness sekarang menulisnya, dan `audit-sisa-sabotase.cjs` berteriak kalau ia tertinggal — berikut nama harness yang harus dijalankan ulang. Auditnya juga menghitung harness yang **tidak** memasang penanda: yang satu itu adalah lubang persis sebesar dirinya sendiri.

- [x] **Penanda "sabotase sedang terpasang" + `audit-sisa-sabotase`** — 49 harness

## Cron yang tidak pernah dipasang terlihat persis seperti cron yang sehat

> *"notifikasi reservasi masuk sudah aman selalu masuk, sedangkan notifikasi rekap reservasi setiap pagi … masih belum saya terima selama ini, apa yang salah?"*

Dua notifikasi itu berjalan di **dua jalur yang berbeda total**, dan itulah yang membuat yang satu hidup sementara yang lain diam tanpa satu pun galat:

| | pemicu | gagal berbunyi apa |
|---|---|---|
| Reservasi baru | trigger DB → `notify-reservation` | ada data, ada panggilan, ada error kalau gagal |
| Rekap harian | **cron** → `send-reservation-digest` | **tidak ada panggilan sama sekali** |

Dan tombol **Tes** yang sudah ada tidak bisa membedakannya. Tes itu memanggil `notify-telegram` langsung dari browser dan mengirim satu pesan karangan — ia membuktikan bot, chat_id, dan rutenya benar, lalu berhenti di situ. Ia hijau baik saat cron-nya terpasang maupun saat tidak pernah ada.

Jadi empat keadaan yang sangat berbeda semuanya terlihat sama dari dalam aplikasi:

1. cron belum pernah dipasang
2. cron terpasang tapi balasannya `401` karena header `Authorization` hilang — dan `cron.job_run_details` tetap melaporkan **`succeeded`**, karena bagi pg_net permintaannya memang terkirim
3. BU-nya belum mengaktifkan modul Reservasi, jadi function berhenti di baris pertama — sementara reservasi masuk tetap normal, karena **trigger tidak memeriksa `bu_modules`**
4. semuanya jalan, grupnya saja yang belum diatur untuk event ini

### Jawabannya: jalankan rekapnya dari dalam aplikasi

**👁 Pratinjau hari ini** memanggil `send-reservation-digest` sungguhan dengan `dry_run`, lalu menampilkan isi persis yang akan masuk ke tiap grup — berikut vonis per outlet. Yang penting bukan tombolnya, melainkan satu kalimat di ujungnya:

> Isi & tujuannya sudah benar. Kalau rekap paginya tetap tidak datang, yang kurang bukan di sini melainkan **CRON**-nya.

"Siap" di layar ini hanya berarti *"kalau ada yang memanggil, pesannya masuk"*. Ia tidak mengatakan apa pun tentang apakah ada yang memanggil — dan justru itu keadaan yang sedang dicari orangnya. Vonis yang berbunyi "semuanya beres" akan menutup satu-satunya sebab yang tersisa, jadi `audit-rekap-reservasi.cjs` menjaga kalimat itu secara khusus.

### Function yang hanya bisa dipanggil cron tidak bisa didiagnosa

Supaya tombolnya ada gunanya, `send-reservation-digest` perlu dibuka untuk pemanggil kedua:

- **CORS + `OPTIONS`.** Tanpa menjawab preflight, permintaannya mati sebelum sampai ke kode — dan yang muncul di layar adalah *"Failed to fetch"*, kalimat yang menuduh jaringan dan tidak menyebut CORS sama sekali.
- **Peran diperiksa sungguhan.** Gerbang Supabase hanya memastikan tokennya sah *sebagai token*; ia tidak tahu apa-apa tentang peran orangnya. Menganggap "lolos gerbang" sama dengan "dia admin" berarti setiap staff yang login bisa menyuruh bot membanjiri grup kapan saja. Jadi JWT-nya diverifikasi lewat `auth.getUser()` — dengan **anon key**, bukan service-role, karena service-role tidak memverifikasi siapa pun — lalu perannya dicari di `membership_scopes`.

### Rute yang dipilih urutan baris

Ditemukan sambil membaca: `cariRute` lama mengambil event `reservation_digest` **dan** `reservation` dalam satu query, lalu memakai baris pertama yang BU-nya cocok — tanpa melihat `event_key`. Jadi kalau sebuah BU punya kedua rute, grup tujuan rekapnya ditentukan urutan baris yang dikembalikan PostgREST: bisa benar hari ini dan berubah sendiri besok tanpa ada yang mengubah apa pun.

Itu tidak pernah menggigit selama kedua rutenya menunjuk grup yang sama — dan justru itu yang membuatnya berbahaya. Ia menunggu sampai orangnya memisahkan grup rekap dari grup reservasi baru, yaitu saat terakhir ia akan dicurigai. Sekarang urutannya ditulis eksplisit (`reservation_digest` ber-BU → `reservation_digest` umum → `reservation` ber-BU → `reservation` umum → secret cadangan), dan rute yang akhirnya dipakai **dilaporkan ke layar** — "jatuh ke rute Reservasi baru" tidak boleh jadi sesuatu yang harus disimpulkan sendiri.

### `insert` yang melempar sesudah pesannya terkirim

Penanda anti-kirim-ganda dulu ditulis dengan `insert`. Untuk cron itu benar. Untuk tombol "Kirim ulang paksa" ia salah dengan cara yang paling membingungkan: barisnya sudah ada, `insert` melanggar `unique (kind, ref)` dan melempar — **sesudah** pesannya masuk ke grup. Yang dilihat orangnya: Telegram berbunyi, layar bilang gagal. Sekarang `upsert` dengan `ignoreDuplicates`.

Dan `force` sengaja hanya dipakai tombol manual. Kalau cron bisa memaksa, dedupe-nya tidak berarti apa-apa lagi dan satu cron yang salah jadwal akan membanjiri grup.

### Tiga sabotase yang lolos — ketiganya bentuk yang sama

| Sabotase | Kenapa auditnya tetap hijau |
|---|---|
| rute yang dipakai tidak lagi diisi | `sumber_rute` muncul juga di blok dry-run dan di hasil kiriman |
| separuh jalur gagal berhenti memakai `diagnosaRekap` | ada **dua** `catch` — pratinjau & kirim; mencabut satu menyisakan yang lain |
| peringatan "`Authorization` wajib" dihapus dari DEPLOY.md | kata "Authorization" muncul di setiap potongan `jsonb_build_object` di sana |

Ketiganya diperbaiki dengan cara yang sama seperti sebelumnya: **mengikat ke tempat yang penting** (`sumber_rute: rute.sumber`), **menghitung** (harus 2 jalur), atau **menjaga kalimatnya**, bukan katanya.

- [x] **Rekap reservasi harian bisa dijalankan & didiagnosa dari Admin Portal** — 23 sabotase

## Dialog yang menampilkan tagnya sendiri

Ditemukan dari satu screenshot: dialog "Sudah tercatat terkirim hari ini" memampangkan

```
<p>Sudah dikirim untuk 2026-10-02.</p><p style="margin:6px 0 0">Kirim ulang paksa? …
```

`confirmDialog` memasang `message` lewat **`textContent`**. Itu default yang benar — isinya sering memuat nama barang, nama orang, dan catatan yang diketik staff, dan tak satu pun boleh berubah jadi HTML.

Masalahnya tidak ada pintu lain. Pemanggil yang perlu menebalkan satu angka menulis `<strong>` di sana, dan `textContent` dengan patuh menampilkannya sebagai teks. **Tidak ada galat di mana pun**: fungsinya mengerjakan persis apa yang diminta; yang salah adalah anggapan pemanggilnya, dan tidak ada apa pun yang memberitahunya.

Penyapuan seluruh `js/` menemukan **14 tempat** dengan bentuk yang sama — cleaning, nota staff, menu, master produk, ESB, opname, notifikasi. Sebagian sudah berbulan-bulan, dan tak satu pun pernah dilaporkan sebagai bug: tag yang terpampang di dialog terbaca sebagai "aplikasinya memang begitu". Itu kelas kegagalan yang paling mahal di repo ini — bukan yang meledak, melainkan yang dibaca orang sebagai normal.

### Dua pintu, dan yang berbahaya disebut namanya

`message` tetap `textContent`. `messageHtml` yang baru dipasang lewat `innerHTML`, jadi pemanggilnya wajib meng-escape sendiri apa pun yang berasal dari pengguna. Keduanya tidak pernah digabung: separuh kalimat ter-escape dan separuhnya tidak jauh lebih sulit dilihat daripada salah satunya saja.

Yang **tidak** dilakukan: melonggarkan `message` jadi `innerHTML` supaya keempat belas pemanggil lama ikut benar sekaligus. Itu memperbaiki tampilan dengan menukar satu dialog jelek jadi satu jalan masuk — nama barang yang memuat `<img onerror=…>` akan dieksekusi. `audit-dialog-html.cjs` menjaga arah itu secara khusus.

### Audit yang menghitung sasarannya sendiri

Dua penjaga kewarasan, keduanya karena audit ini mudah sekali jadi hijau-palsu:

- kalau `js/` terbaca kurang dari 50 berkas, ia berteriak — pembaca direktori yang salah jalan akan melaporkan "bersih" untuk nol berkas;
- kalau **nol** pemanggilan `confirmDialog({ message })` ketemu, ia juga berteriak — pembaca bloknya rusak, dan "tidak ada pelanggaran" di situ tidak berarti apa-apa.

Blok argumennya dibaca dengan **menghitung kurung kurawal**, bukan regex sampai `}` pertama: badan `confirmDialog` sering memuat objek lain, dan regex akan memotong nilainya di tengah lalu melaporkan bersih untuk teks yang belum selesai dibaca. Dan `message:` dicocokkan dengan penjaga batas kata — tanpa itu, `messageHtml:` ikut tertangkap, dan setiap perbaikan justru terbaca sebagai pelanggaran.

- [x] **`messageHtml` eksplisit + 14 pemanggil dipindahkan** — 8 sabotase

## Cuti dan presensi yang tidak pernah saling melihat

> *"apakah shift dan cuti sudah terkoneksi dengan presensi?"*

Dua dari tiga sambungan sudah ada; yang ketiga hampir tidak.

| | keadaan |
|---|---|
| shift ↔ presensi | **terhubung** — `late_status` dihitung saat clock in dari `shift_schedules` (`0034`), bisa dinilai ulang (`0074`), berjejak (`0106`), staff dikabari (`0107`) |
| shift ↔ cuti | **terhubung** — sel jadwal menampilkan cuti dan menguncinya (`0113`); cuti dibaca saat menggambar, tidak disalin, jadi cuti yang dibatalkan hilang sendiri |
| cuti ↔ presensi | **dua titik saja**, keduanya satu arah: reminder clock-in melewati yang sedang cuti, dan laporan rekap punya kolom "Cuti" |

Sampai `0156`, tidak ada satu pun migration yang menghubungkan `leave_requests` dengan `attendance_records`. Akibatnya:

**Staff yang cutinya disetujui lalu tetap masuk terhitung HADIR dan CUTI untuk hari yang sama.** Kolom Hadir dihitung dari `attendance_records`, kolom Cuti dari `leave_requests` — dua sumber yang tidak pernah saling melihat. Angkanya wajar dibaca, tidak melempar apa pun, dan baru ketahuan kalau ada yang menjumlahkan hari kerja seseorang dan hasilnya lebih banyak daripada jumlah hari di bulan itu.

### Yang sengaja TIDAK dikerjakan

Clock-in **tidak ditolak**. Ada kalanya orang yang sedang cuti memang dipanggil masuk, dan menolaknya memaksa dia absen lewat jalan lain — titip akun, atau minta admin mengoreksi belakangan. Dua-duanya menghasilkan catatan yang lebih tidak bisa dipercaya daripada presensi yang ditandai. Nada peringatannya pun bukan tuduhan, dan tesnya menjaga itu: kata "dilarang", "melanggar", "curang" tidak boleh muncul di sana.

`late_status` juga tidak diberi nilai baru. Ia potret penilaian terhadap **jadwal**, dan menyelipkan `cuti` ke sana memaksa setiap pembacanya — laporan, rekap, lencana — diperiksa ulang satu per satu.

### Penandanya diisi database, bukan layar

Peringatan di Staff App menjaga **orangnya**, bukan **datanya**. Clock-in adalah `insert` langsung, dan ada beberapa jalan masuk yang tidak lewat layar itu: koreksi presensi oleh admin, PWA lama yang masih di cache HP, dan siapa pun yang memanggil PostgREST sendiri. Kalau penandanya dikirim layar, semua jalan itu menghasilkan `NULL` — yang artinya *"tidak sedang cuti"*, persis sama dengan baris yang memang tidak sedang cuti. Tandanya jadi tidak bisa dipercaya untuk hal yang justru menjadi alasannya ada.

Di trigger `before insert`, satu-satunya cara menghindarinya adalah tidak membuat barisnya sama sekali.

### `::date` di atas `timestamptz` adalah jebakan shift pagi

`clock_in_at` adalah `timestamptz`, dan `::date` atasnya memakai zona server — UTC. Clock-in **06.30 WIB** berarti **23.30 UTC hari sebelumnya**, jadi cuti yang berlaku hari itu tidak ketemu.

Yang membuatnya mahal: ia hanya meleset untuk clock-in sebelum pukul 07.00 WIB — yaitu shift pagi, yaitu shift yang paling sering bertabrakan dengan cuti. Dan kesalahannya senyap sempurna: barisnya tetap tersimpan, tandanya saja yang kosong.

### Tes PGlite yang hampir tidak menguji apa pun

Percobaan pertama `test-migrasi-0156.mjs` membiarkan zona waktu PGlite apa adanya. Seluruh §2 — bagian yang dibuat khusus untuk menjebak kesalahan zona — lolos tanpa menguji apa pun, karena zona bawaan PGlite kebetulan sudah dekat WIB. Supabase memakai `TimeZone = UTC`, jadi tesnya sekarang memaksa `set time zone 'UTC'` lebih dulu.

Bentuknya sama dengan fixture impor aset: **tesnya hijau karena fixture-nya tidak menjebak**, bukan karena kodenya benar.

### Tombol yang mati permanen karena satu `return`

Penangan clock-in menyalakan kembali tombolnya **di dalam `catch`**. Itu benar selama satu-satunya jalan keluar lebih awal adalah `throw` — dan berhenti benar pada detik ada `return` di tengah, yaitu saat orang membatalkan peringatan cuti.

Akibatnya tombol presensi mati sampai halamannya dimuat ulang, pada orang yang baru saja memilih "Batal" dan berhak mencoba lagi. Tidak ada galat; tombolnya cuma tidak menjawab. Sekarang `finally`, supaya jalan keluar berikutnya tidak perlu mengingatnya.

### Peringatan sebelum unggah, bukan sesudah

Pemeriksaan cutinya terjadi **sebelum** selfie-nya diunggah. Kalau sesudah, orang yang membatalkan meninggalkan berkas di Storage yang tidak ditunjuk baris presensi mana pun, tidak pernah terlihat siapa pun, dan tidak pernah terhapus.

Auditnya mengikat perbandingan posisi itu ke **blok penangan clock in**, bukan ke seluruh berkas — `uploadAttendanceSelfie({` dipanggil juga oleh clock out, dan panggilan itu muncul lebih dulu. Membandingkan dengan kemunculan pertama berarti membandingkan dengan unggahan yang tidak ada hubungannya.

- [x] **Presensi saat cuti ditandai database + peringatan di Staff App** (`0156`) — 23 sabotase

## Kolom yang ada di database tapi tidak pernah ada di layar yang membutuhkannya

> *"cek dibagian pengiriman sisi staff app, apakah barang yang sedang disiapkan staff, yaitu yang sudah jadi draft, sudah ada keterangan catatan atau belum?"*

Kolomnya ada sejak `0132`, dan ia ikut tercetak di surat jalan. Kotaknya yang tidak ada — tepat di layar yang gunanya memeriksa:

| Layar | Keterangan per barang |
|---|---|
| Order dari Outlet → **Siapkan** (draft dibuat) | ada |
| **Draft Surat Jalan → Lihat isi** | **tidak ada** — hanya "Catatan surat jalan" untuk satu dokumen |
| Terima barang (sisi outlet) | ada, tapi `lengkapi_keterangan_kiriman` sengaja hanya mengisi yang **masih kosong** |

Jadi keterangan diketik sekali saat menyiapkan order, lalu hilang dari pandangan selama tahap draft, dan muncul lagi hanya di kertas surat jalan dan di layar penerima. Salah ketik di situ tidak bisa dibetulkan **siapa pun**: CK tidak punya kotaknya lagi, dan outlet hanya boleh mengisi yang kosong — keterangan pengirim bukan milik penerima.

Backend-nya sudah menerimanya sejak `0132`. Yang membuangnya adalah satu baris di layanan:

```js
p_items: items.map((i) => ({ product_id: i.product_id, qty: i.qty }))
```

### Penjaga yang benar saat ditulis, lalu berubah arti

`0132` menyelamatkan keterangan yang **tidak dikirim ulang** klien:

```sql
coalesce(nullif(btrim(coalesce(it->>'keterangan', '')), ''), v_lama -> v_pid::text ->> 'k')
```

Alasannya sah dan masih berlaku — PWA lama di HP staff tidak mengenal kolom itu, dan tanpa penyelamatan ini satu kali "Simpan perubahan" dari HP tersebut menghapus semuanya.

Tapi ekspresi itu tidak bisa membedakan dua hal yang artinya berlawanan:

| yang dikirim | artinya |
|---|---|
| kunci `keterangan` **tidak ada** | "aku tidak tahu kolom ini" |
| kunci **ada** tapi isinya kosong | "aku sengaja menghapusnya" |

Keduanya jatuh ke cabang yang sama. Jadi begitu kotaknya dipasang, staff yang menghapus keterangan salah ketik akan melihatnya **muncul kembali** sesudah menyimpan — tanpa galat, dan percobaan kedua & ketiga menghasilkan hal yang sama. Bentuk kegagalan yang paling melelahkan: layarnya menerima perintah, melaporkan sukses, lalu membatalkannya diam-diam.

`0157` memisahkannya dengan operator `?` (kunci ada atau tidak), yang menjawab pertanyaan berbeda dari "isinya kosong atau tidak". PWA lama tetap terlindungi; pengosongan yang disengaja sampai ke database.

`ordered_qty` sengaja **tidak** ikut diubah: tidak ada layar yang mengirimkannya saat menyunting draft, jadi cabang "sengaja dikosongkan" untuk kolom itu tidak pernah terjadi — dan jalan yang tidak pernah dilewati tidak pernah ikut teruji.

### `snapshot()` adalah satu-satunya jalan isian bertahan

Di `item-picker.js`, mengganti saringan kategori menggambar ulang seluruh baris lewat `snapshot()` → `renderRows()`. Apa pun yang tidak ikut disalin di sana **lenyap tanpa tanda** — dan lenyapnya terjadi tepat saat orang menyempitkan daftar tiga puluh baris supaya bisa mengetik lebih cepat.

Karena itu `keterangan` ikut di setiap snapshot, bahkan ketika `kolomKeterangan` mati (nilainya `undefined` di situ). Dua bentuk snapshot yang berbeda tergantung opsi adalah cara paling mudah kehilangan satu di antaranya.

### Dua baris kembar yang digabung

`gabungDuplikat` memakai spread `...it`, jadi keterangan baris **pertama** sudah ikut terbawa. Tapi kalau baris pertama kosong dan baris keduanya yang berisi, kalimatnya hilang — dan di surat jalan keterangan adalah satu-satunya tempat "stok CK habis" bisa ditulis. Sekarang yang pertama **terisi** yang menang, dan kolomnya tetap tidak muncul di dokumen yang tidak punya konsepnya (order, nota memakai picker yang sama).

Tidak digabung jadi satu teks panjang: dua kalimat dari dua orang yang disambung tanpa dipisah lebih sering membingungkan daripada menolong, dan penggabungannya terjadi di depan mata orangnya — ia bisa mengetik ulang kalau keduanya perlu.

### Pesan WhatsApp adalah dokumen yang dibaca DULU

> *"di template whatsapp atau text pesan yang akan dikirimkan atau dibagikan juga tambahkan keterangan/catatan itu di text nya juga"*

PDF menyusun catatan barisnya sendiri (`diminta 10 — stok CK habis`); teks WhatsApp hanya menulis nama dan jumlah. Dua dokumen untuk kiriman yang sama, dibaca orang yang sama, pada hari yang sama — dan yang satu memuat jawaban yang tidak ada di yang lain.

Yang membuatnya salah arah: pesan WhatsApp **dibaca lebih dulu**, biasanya sebelum mobilnya sampai. Kertasnya baru dibaca saat barang diserahkan. Jadi keterangan "barang ini tidak ikut karena stok CK habis" hilang justru dari dokumen yang paling cepat menolong — persis informasi yang membuat outlet tidak perlu menunggu lalu bertanya.

Penyusun catatan barisnya sekarang **satu** (`pesan-kiriman.js`), dipakai kertas maupun pesan. Yang sengaja **tidak** disatukan adalah pemotongan 60 karakter: lebar A5 adalah batas kertas, dan memotong pesan WhatsApp sepanjang itu berarti membuang kalimat yang muat hanya karena dokumen lain tidak muat. Jadi `potong` adalah pilihan pemanggil.

Dua hal yang ikut diperbaiki saat disatukan:

- **Catatannya di baris sendiri, menjorok.** WhatsApp membungkus baris panjang sendiri, dan `• Gula: 0 kg — diminta 5 kg — stok CK habis` yang terbungkus jadi dua baris tidak bisa dibedakan dari dua barang.
- **Barang yang tidak dikirim diringkas di bawah.** Di daftar tiga puluh baris, `0` di tengah tenggelam — dan justru baris itu yang perlu ditindaklanjuti hari itu juga. Ringkasannya tidak menggantikan barisnya; ia membuat barisnya ditemukan.

- [x] **Keterangan per barang bisa diperiksa & dibetulkan di layar draft, dan ikut di teks WhatsApp** (`0157`) — 25 sabotase

## Harness sabotase yang diam-diam berhenti menyabotase apa pun

Ditemukan saat memeriksa `sabotase-0132.mjs` sesudah teks WhatsApp dipindah: **tiga dari polanya sudah tidak cocok sejak `0142`**. `getDispatchItems` menambah kolom `dicek_*`, blok jalur cadangannya berubah bentuk — dan pola yang menyebut seluruh baris jadi tidak mengenai apa pun.

Tiga sabotase itu tidak menguji apa pun selama berbulan-bulan. Dan harness-nya **sudah melaporkannya dengan rapi** (`❌ SABOTASE TIDAK TERPASANG`) — laporannya saja yang tidak pernah dibaca, karena harness sabotase mahal: tiap satu sabotase menjalankan pemeriksanya sebagai proses baru, dan yang memakai PGlite butuh puluhan detik per sabotase. Ia tidak pernah ikut sweep rutin.

Jadi bentuk kegagalannya bukan "tidak ada yang mengecek", melainkan **"pengeceknya ada, jalannya mahal, jadi tidak pernah dijalankan"**.

### Mode periksa-pola

Tiap harness sekarang mengenali `SABOTASE_PERIKSA_POLA=1`: ia berhenti **tepat sesudah pola `dari` dipastikan cocok**, sebelum satu berkas pun disentuh dan tanpa menjalankan satu pemeriksa pun. `audit-sabotase-terpasang.cjs` menyapu seluruh 53 harness dengan itu — **1.379 pola, hitungan detik**.

Yang **tidak** dijawabnya: apakah pemeriksanya sungguh menggigit. Untuk itu harness-nya tetap harus dijalankan penuh. Audit ini menjawab pertanyaan yang lebih kecil tapi jauh lebih sering salah: apakah sabotasenya masih mengenai sesuatu.

Sapuan pertamanya langsung menemukan **sembilan** pola basi lagi di empat harness lain — `0122`, `0138`, `0149`, `0152` — semuanya karena pekerjaan sesudahnya menggeser kode yang mereka tunjuk:

| Harness | Yang menggesernya |
|---|---|
| `0122` | `0131` menambah `status, alasan_batal, dibatalkan_at` ke daftar kolom nota |
| `0138` | gerbang geofence berganti nama jadi `pastikanDiAreaPresensi` dan pindah ke `area-outlet.js` |
| `0149` | `0152` menyelipkan `semuaPerId` di antara tiga baris yang dulu berdampingan |
| `0152` | `0153` mengganti `accounts` jadi `bisaDibebani` dan labelnya jadi "Sumber dana" |

### Dan dua audit yang hijau karena sasarannya ada di tempat lain

Memperbaiki polanya memunculkan dua sabotase yang **lolos** — bentuk yang sudah berulang kali muncul di repo ini:

- `lengkapiKeteranganKiriman(` dipanggil di **dua** jalur penerimaan (Simpan Sementara & Konfirmasi Terima). Mencabut satu menyisakan yang lain.
- `if (n === ids.length)` ada di **dua** aksi massal Mutasi Kas (isi supplier & pindah kantong). Sama persis.

Keduanya sekarang **dihitung**, bukan dicari.

- [x] **Mode periksa-pola + `audit-sabotase-terpasang`** — 53 harness, 1.379 pola, 9 pola basi diperbaiki

## Dua HP, satu surat jalan, dan hitungan yang hilang

> *"staff bar pakai device a, dia cek hitung dan input bahan bar yang datang, begitu pula dengan staff kitchen dia memakai device b, lalu tap simpan sementara keduanya … masih ada isu salah satu dari mereka input nya tidak masuk"*

Penjaganya sudah ada di database sejak `0142`, dan komentarnya bahkan menyebut kasus ini dengan tepat:

```sql
-- `it->>'dicek_qty'` menghasilkan NULL baik saat nilainya JSON null MAUPUN
-- saat kuncinya tidak ada sama sekali. Dua hal itu berbeda: yang pertama
-- berarti "batalkan ceknya", yang kedua berarti "baris ini tidak sedang
-- saya sentuh". Tanpa `? 'dicek_qty'`, layar yang mengirim sebagian baris
-- akan MENGHAPUS hasil cek orang lain.
if not (it ? 'dicek_qty') then continue; end if;
```

Tapi layarnya **tidak pernah mengirim sebagian**. `muatanCek` menyertakan kunci `dicek_qty` untuk **setiap kotak di tabel**, dan berkomentar bahwa itu benar karena *"layar ini memang sedang menyentuh semua baris yang ditampilkannya"*.

Anggapan itu runtuh pada device kedua. Staff bar menekan Simpan Sementara → mengirim `null` untuk seluruh baris kitchen → **menghapus hitungan yang baru saja disimpan staff kitchen**. Tidak ada galat. Keduanya melihat "Tersimpan sementara", dan yang satu baru tahu pekerjaannya hilang saat menekan Terima.

Penjaga di server berdiri dengan benar; **kliennya yang mematahkannya** dengan selalu menyediakan kunci yang dimaksudkan opsional.

### Kenapa ia tidak selalu kelihatan

Urutan menentukan siapa yang kalah, dan kalau keduanya kebetulan menyimpan sebelum yang lain mulai mengisi, tidak ada yang hilang sama sekali. Laporan "kadang hilang, kadang tidak" untuk alur yang persis sama adalah tanda khas bug yang bergantung urutan.

### Pembandingnya: nilai saat baris DIGAMBAR

Tiap kotak sekarang membawa `data-awal` — hasil cek yang sudah ada di server waktu layar dimuat. `muatanCek` mengirim sebuah baris **hanya kalau nilainya berubah** terhadap itu:

| di layar | yang dikirim | artinya di server |
|---|---|---|
| kosong, sejak digambar kosong | **tidak dikirim** | baris ini bukan bagian saya |
| diisi angka | `dicek_qty: 10` | hitungan saya |
| tadinya berisi, sekarang dikosongkan | `dicek_qty: null` | batalkan ceknya |
| berisi, tidak disentuh | **tidak dikirim** | — |

Pembatalan cek yang disengaja tetap bisa dilakukan; yang hilang cuma pernyataan yang tidak pernah dibuat siapa pun.

### Layar yang paling basi tepat di saat paling genting

Cacat kedua ada di tombol **Terima**. Penyegaran otomatis tiap 15 detik sengaja **dilewati selama ada tabel yang sedang diisi** — kalau tidak, angka yang sedang diketik hilang di tengah jalan. Benar, tapi akibatnya layar paling basi justru pada detik orangnya menekan Terima.

Dialog *"n bahan belum dicek"* lalu menawarkan "tandai sesuai kiriman" atau "tandai 0" untuk baris yang **sudah dihitung device sebelah** — dan pilihan itu menimpanya.

Sekarang hasil cek terbaru diambil **tepat sebelum** keputusan itu, dan hanya kotak yang masih kosong di layar ini yang diisi dari sana. Yang sudah diketik orangnya tidak disentuh: hitungan yang sedang dipegang tidak boleh berubah di bawah tangannya.

### Bukti Terima tidak lagi mengunduh PDF

Yang menekan Terima adalah staff outlet yang baru selesai menghitung barang. Berkas PDF yang mendarat di HP-nya tidak dibutuhkan siapa pun di situ — yang perlu dikirim ke CK adalah angkanya, dan itu sudah ada di teks bagikannya (lengkap dengan keterangan tiap baris sejak `pesan-kiriman.js`). Yang tertinggal cuma folder Unduhan yang penuh berkas yang tidak pernah dibuka.

Surat jalan sisi CK — saat **mengirim** — tetap mengunduh: di sana kertasnya ikut berangkat bersama barang. Auditnya mengikat larangan itu ke dialog Bukti Terima saja, bukan ke seluruh berkas.

### Dua hal yang ditemukan pemeriksanya sendiri

**`audit-klik-ganda.cjs`** langsung merah pada perubahan di atas. Penangan tombol Terima dulu baru mengunci tombolnya menjelang `receiveDispatch` — aman selama tidak ada `await` sebelum titik itu. Pengambilan hasil cek terbaru yang baru saja ditambahkan membuat jendelanya nyata: dua ketukan cepat menghasilkan **dua penerimaan** untuk satu surat jalan, dan yang kedua menggerakkan stok untuk kedua kalinya. Sekarang dibungkus `sekaliJalan` — terkunci sejak ketukan pertama.

**`audit-import-ekspor.cjs`** mulai merah secara acak: *"mengimpor `REPORTS` … tapi berkas itu tidak mengekspornya"* untuk berkas yang isinya tidak pernah berubah sedetik pun. Dan ia hanya merah saat dijalankan **berbarengan** dengan audit lain.

Penyebabnya audit yang baru saja ditulis di bagian sebelumnya. Dalam mode periksa-pola, harness-nya berhenti sebelum merusak apa pun — tapi `pulih()` tetap berjalan saat keluar, dan `fs.writeFileSync` dengan isi yang **sama** tetap sebuah penulisan: berkasnya dipotong lebih dulu, lalu diisi ulang. Lima puluh tiga harness menulis ulang berkasnya sekaligus, dan proses lain yang membaca pada milidetik itu melihat berkas kosong atau separuh.

Jadi `pulih()` sekarang tidak memulihkan apa-apa dalam mode itu — karena memang tidak ada yang dirusak. Alat verifikasi yang punya efek samping adalah alat yang kebenarannya ikut diragukan.

- [x] **Dua device tidak lagi saling menghapus + Bukti Terima tanpa unduh PDF** — 9 sabotase baru

## Supplier yang diketik staff, lalu hilang

> *"ada case dimana staff menambahkan supplier baru di staff app saat input nota terima dari supplier, tetapi saat akan input lagi, supplier baru tersebut tidak muncul lagi di dropdown supplier"*

Bukan hilang: ia **tidak pernah jadi apa pun yang bisa dipilih lagi**.

Dropdown Supplier diisi dari `esb_master` jenis `supplier` — salinan daftar yang diimpor dari berkas ESB. Nama yang diketik staff disimpan sebagai teks bebas di `goods_receipts.supplier`, dan berakhir di situ. Satu-satunya tempat ia muncul kembali adalah layar Pemetaan ESB di Admin Portal, sebagai baris berstatus "belum terdaftar".

### Dua daftar yang tidak boleh dicampur

Menambahkan ketikan staff ke `esb_master` akan membuatnya berbohong: status *"sudah sama dengan ESB"* jadi tidak bisa dibedakan dari *"diketik staff tadi pagi"* — padahal membedakan keduanya adalah seluruh guna layar itu.

Maka master supplier jadi tabelnya sendiri (`suppliers`). `esb_master` tetap murni hasil impor; `suppliers` yang dipakai dropdown nota **dan** form kas keluar, dan ia menyimpan kode ESB-nya sendiri — diisi admin belakangan.

### Nota menunjuk ID, bukan teks

> *"setelah di edit supplier baru ini otomatis juga akan menyesuaikan di staff app nya"*

Supaya itu berlaku untuk **semua yang sudah tercatat** — nota lama, daftar hutang, laporan, ekspor ESB — bukan cuma dropdown ke depan.

Kolom teks `goods_receipts.supplier` dipertahankan, tapi **artinya berubah**: ia tidak lagi ditulis siapa pun, melainkan salinan yang dijaga database dari `suppliers.nama`. Itu membuat sepuluh lebih pembaca lama tetap bekerja apa adanya, dan ikut berubah sendiri saat namanya dibetulkan.

Ini salinan, dan salinan selalu bisa menyimpang. Yang membuatnya aman cuma satu hal: **ia hanya pernah ditulis oleh trigger**, tidak pernah oleh layar mana pun — dan trigger-nya menimpa apa pun yang dikirim klien, jadi PWA lama yang masih mengirim teks tidak bisa membuatnya berbeda dari induknya. Tesnya mencoba itu secara eksplisit (`§8 Teks basi dari klien`).

### Penautannya di database, lagi

Layar nota yang baru mengirim `supplier_id`. Tapi ada jalan masuk lain: PWA lama di cache HP, RPC `simpan_nota`/`ubah_nota`/`koreksi_nota` yang menerima `p_supplier text`, dan panggilan PostgREST langsung. Kalau penautannya diserahkan layar, semua jalan itu menghasilkan nota tanpa `supplier_id` — dan supplier barunya tetap tidak pernah muncul di dropdown, **yaitu keluhan aslinya, persis**.

### Gabung bukan fitur tambahan

Begitu supplier bisa lahir dari ketikan, "Toko Berkah", "Tk Berkah", dan "Toko Berkah Jaya" akan muncul dengan sendirinya dalam hitungan minggu — bukan karena ada yang ceroboh, tapi karena tiga orang mengetik nama yang sama dengan cara berbeda. Daftar master tanpa cara menemukan kembarannya akan berubah jadi daftar yang tidak ada gunanya dibaca, dan pada saat itu orang kembali ke Excel.

Deteksinya sengaja **tidak** mengukur kemiripan huruf — itu menghasilkan terlalu banyak tebakan. Yang dipakai: satu nama jadi **awalan** nama lain, putus di **batas kata**, dan panjang minimal 4 huruf. Tanpa batas kata, "PT Sari" dan "PT Sarinah" disarankan digabung — dan menggabungkannya memindahkan nota ke supplier yang salah. Tanpa batas panjang, "CV" jadi awalan hampir semua nama dan seluruh daftar saling ditandai.

### Dua hal yang ditemukan tesnya sendiri

**Migration-nya tidak idempoten.** `create policy` tidak punya `if not exists`, jadi menjalankan berkasnya dua kali berhenti di tengah dengan *"policy already exists"* — dan yang menjalankannya tidak tahu bagian mana yang sudah terpasang. Ditemukan §9 (dijalankan ulang), yang memang ada untuk itu.

**Dua sabotase lolos, keduanya bentuk yang sama.** Klausa `on conflict` yang dicari auditnya ada juga di dua `insert` backfill; dan `listSuppliers(bu, { semua: true })` dipanggil dua kali (muat awal & muat ulang sesudah edit). Keduanya sekarang **diikat ke bloknya** atau **dihitung**.

### Yang sengaja tidak disentuh

Jalur ekspor ESB tidak diubah sama sekali — pemetaan tetap di `esb_map`, dan layar "4. Daftar supplier" tetap menjawab pertanyaannya sendiri: ejaan mana yang belum cocok dengan ESB. Master Supplier menjawab pertanyaan yang berbeda: apa yang bisa dipilih staff. Menyatukannya terdengar rapi, tapi menghasilkan satu layar yang menjawab dua pertanyaan dan tidak menjawab keduanya.

`cash_entries.supplier` juga masih teks. Entri kas memilih dari daftar yang sama, jadi namanya tetap sah — tapi kalau admin membetulkan sebuah nama, entri kas lama **tidak** ikut berubah seperti nota. Itu asimetri yang masih terbuka.

- [x] **Master supplier: ketikan staff jadi baris master, admin membetulkannya, semua ikut** (`0158`) — 16 sabotase

## Pembayaran yang tidak punya supplier (`0159`)

> *"untuk pembayaran uang hadir staff di cash ledger yang memakai kas/kantong outlet baiknya bagaimana? karena ada pewajiban memasukkan supplier di kas keluar di cash ledger"*

### Yang gagal adalah sebuah kata

Kewajiban memilih supplier pada kas keluar (`0144`/`0151`) benar, dan tetap berlaku: tanpanya, barisnya tertahan saat diekspor ke ESB dengan alasan yang muncul berminggu-minggu kemudian. Yang salah adalah bahwa **sebagian pembayaran memang tidak punya supplier** — uang hadir staff, iuran, ganti uang pribadi.

Kasir yang membayar uang hadir staff membaca **"Supplier"**, tidak menemukan satu nama pun yang berarti *"staff saya"*, dan berhenti. Formnya terbuka lengkap. Kolomnya ada. Daftarnya terbaca. Tidak ada galat di mana pun — form itu hanya tidak bisa diselesaikan, dan uang yang sudah keluar dari kantong tidak tercatat.

Jadi yang diperbaiki adalah **namanya dan daftarnya**, bukan kewajibannya:

- labelnya jadi **"Dibayarkan ke"** di keempat form kas (tambah, ubah-sendiri, ubah-admin, isi-massal), dari satu konstanta;
- `suppliers` dapat kolom `jenis`: `'supplier'` (pihak luar yang menagih) dan `'internal'` (penerima yang bukan penjual apa pun);
- tiap BU dapat satu baris `'internal'` bawaan, **"Kas Operasional"**, tempat pembayaran semacam itu dibukukan.

Melonggarkan kewajibannya akan mengembalikan kolom teks bebas, dan dengan itu seluruh keluhan yang `0144` lahir untuk memperbaiki.

### Dua daftar, satu tabel — dan saringannya menghadap arah berlawanan

Kas keluar perlu **keduanya**; itu inti keluhannya. Nota terima barang hanya boleh `'supplier'`: membiarkan "Kas Operasional" muncul di dropdown nota berarti cepat atau lambat ada nota bahan yang tercatat datang dari kantong kasir sendiri — baris yang tidak bisa dicocokkan dengan tagihan siapa pun, ditemukan berbulan-bulan kemudian oleh orang yang merekonsiliasi pembelian.

Saringannya ada di `listSuppliers(bu, { jenis })`, bukan di komponen dropdown: *"layar ini tidak boleh melihat internal"* adalah sifat **permintaan datanya**, bukan sifat cara menggambarnya.

Dua kerusakan yang paling mungkin terjadi pada fitur ini adalah pasangan yang simetris, dan **keduanya terlihat seperti kerapian** — membuat dua pemanggilan `listSuppliers` jadi seragam:

| Yang dirapikan | Akibatnya |
| --- | --- |
| kas **mulai** menyaring `jenis` | keluhan aslinya kembali utuh, tanpa galat |
| nota **berhenti** menyaring | nota bahan dari kantong kasir sendiri, ketahuan berbulan-bulan kemudian |

Keduanya disabotase secara eksplisit di `tools/sabotase-penerima-kas.mjs`.

### Pencarian yang tidak boleh ikut disaring

`cari_atau_buat_supplier` — trigger yang melahirkan supplier dari teks nota — selalu membuat baris berjenis `'supplier'`. Tapi saat **mencari**, ia sengaja **tidak** menyaring jenis: indeks uniknya pada `(bu, nama)` saja, jadi pencarian yang tersaring tidak akan menemukan baris internal, `insert`-nya ditolak indeks, dan `supplier_id`-nya pulang NULL — diam-diam.

### Satu lagi yang jatuh dari sini: nama master dipilih dengan undian

Saat memverifikasi `0159`, `test-migrasi-0158.mjs` gagal **1 dari 3 kali** — di `§5`, pada pemeriksaan yang tidak ada hubungannya dengan ejaan.

Sebabnya di backfill `0158`: nota yang menyebut "Toko Berkah" dan "toko  berkah" melebur jadi satu baris master, dan **ejaan mana yang jadi nama barisnya** diserahkan ke `on conflict do nothing` — yaitu ke urutan yang tidak dijanjikan siapa pun. Nama itu lalu distempelkan ke seluruh nota, masuk laporan, dan ikut ke ekspor ESB. Tidak ada galat; cuma sebagian nama supplier terlihat seperti kesalahan ketik, di tempat yang paling dilihat orang luar.

Sekarang dipilih sengaja: **suara terbanyak** (ejaan yang dipakai paling banyak nota), lalu urutan huruf — yang mendahulukan ejaan berkapital.

Aturan ketiga sempat ada di antara keduanya, *"yang huruf kapitalnya paling banyak"*. Sabotasenya **lolos**, dan yang salah adalah aturannya: mencabutnya tidak mengubah satu pun jawaban, karena urutan huruf sudah mendahulukan huruf besar. Aturan yang tidak bisa dibuat gagal bukan aturan — ia hiasan yang harus dibaca orang berikutnya. Dibuang.

Dan `§10` yang menguji ini sempat menguji **jalur yang salah sambil terlihat benar**: ia memasukkan nota ke database yang sudah ber-`0158`, jadi barisnya lahir dari trigger, bukan dari backfill. Backfill hanya pernah mengurus data yang mendahuluinya — jadi tiap kasusnya sekarang dapat PGlite-nya sendiri, dengan notanya ditulis sebelum migrationnya terpasang.

*Tes yang kadang-kadang merah menemukan sesuatu. Yang dilonggarkan supaya hijau membuangnya.*

### Tiga hal yang ditemukan harness-nya sendiri

**BU yang lahir sesudah migration tidak punya penerima internal.** `insert` seed hanya mengurus BU yang ada saat migration dijalankan. BU berikutnya akan lahir tanpa "Kas Operasional", dan tidak ada yang tahu sampai ada staff di sana yang tertahan oleh form — yaitu keluhan ini, persis, berbulan-bulan kemudian, di tempat yang tidak dicurigai siapa pun. Diperbaiki dengan trigger `after insert on business_units`. Ditemukan §4 `test-migrasi-0159.mjs`, yang versi pertamanya justru **menegaskan keadaan salah itu sebagai "memang begitu"**.

**Auditnya hijau karena sasarannya ada di fungsi lain.** Pemeriksaan `if (jenis) q = q.eq('jenis', jenis);` dicari se-berkas — dan pola yang sama ada di `listEsbMaster` di berkas yang sama. Mencabut saringan `listSuppliers` tidak membuat auditnya merah. Sekarang diikat ke **blok** `listSuppliers`. Mode kegagalan yang sama sudah muncul berkali-kali di repo ini; ia tidak pernah tertangkap dengan membaca audit itu ulang, selalu oleh sabotase.

**Satu sabotase lolos karena kodenya lebih tahan dari yang saya kira.** Menyaring pencarian *pertama* saja di `cari_atau_buat_supplier` tidak merusak apa pun: `insert`-nya ditelan `on conflict do nothing`, lalu pencarian **cadangan** yang tidak tersaring menemukan barisnya. Sabotasenya diperbaiki untuk menyaring keduanya — dan di situ `supplier_id`-nya benar-benar NULL.

### Menggabungkan dua jenis tidak pernah ditawarkan

Satu-satunya aksi yang ditawarkan kekembaran nama adalah **Gabungkan**. Menggabungkan "Kas Operasional" ke sebuah supplier memindahkan seluruh notanya lalu **membubarkan tempat uang hadir staff dibukukan**, di seluruh BU, dengan satu ketukan yang terlihat sedang merapikan daftar. Jadi `calonKembar` menolak pasangan berjenis beda — dihalangi di tempat anggapannya lahir, bukan di tombolnya. Dua internal yang memang kembar tetap bisa digabungkan.

### Asimetri yang masih terbuka

`cash_entries.supplier` tetap teks bebas (lihat `0158`). Entri kas memilih dari daftar yang sama, jadi namanya sah — tapi kalau admin membetulkan sebuah nama, **entri kas lama tidak ikut berubah** seperti nota. Itu belum diperbaiki.

- [x] **Pembayaran yang tidak punya supplier: "Dibayarkan ke" + penerima internal** (`0159`) — 21 sabotase

## Tugas luar bisa dijadwalkan (`0160`)

> *"selain shift dan libur saya ingin ada pengaturan tugas luar di shift, jadi bisa atur tugas luar di modul shift"*

### Setengah fiturnya sudah ada — dan sudah berperilaku seperti yang diminta

Sebelum menulis apa pun, sisi presensinya disisir dulu. Ternyata Tugas Luar sudah berfungsi utuh sejak `0006`/`0064`: `attendance_records.is_storing`, `exit_method` (`'storing'`/`'otp'`), tabel `exit_task_otp_codes`, RPC `redeem_exit_otp`, setelan `business_units.exit_task_mode`, bahkan `nbm_settings.storing_bonus_amount` supaya uang hadirnya ikut.

Dan aturan yang diminta — *"tidak perlu minta OTP kalau masih clock in di outlet dan BU yang terdaftar; OTP hanya saat geofencing mendeteksi dia di luar outlet mana pun"* — **sudah berlaku hari ini**, karena `list_attendance_outlets()` adalah `security definer` **tanpa saringan scope**: ia memulangkan seluruh outlet aktif di seluruh BU. Prompt Tugas Luar + OTP baru muncul kalau GPS tidak menemukan satu pun area outlet.

Jadi `0160` tidak menyentuh satu pun dari itu. Yang belum ada cuma **merencanakannya**.

### Keadaan ketiga — yang `0113` pernah menolak

`0113` menolak menambah keadaan ketiga ke `shift_schedules` untuk cuti, dengan tiga alasan. Dua di antaranya tidak berlaku untuk tugas luar, dan itu seluruh bedanya:

| Alasan `0113` | Untuk cuti | Untuk tugas luar |
| --- | --- | --- |
| constraint cuma mengenal dua keadaan | berlaku | berlaku — itu pekerjaan `0160` |
| menyalin = menduplikasi kebenaran, bisa jadi "cuti hantu" | berlaku | **tidak** — tugas luar tidak punya sumber kebenaran di tabel lain |
| jadwal aslinya hilang saat disetujui | berlaku | **tidak** — tidak ada alur pengajuan sama sekali |

Tugas luar tidak diajukan, tidak disetujui, dan tidak bisa dibatalkan dari tempat lain. Sel jadwal itulah satu-satunya tempat ia pernah ada — jadi tidak ada yang perlu disinkronkan, dan tidak ada yang bisa jadi hantu.

Constraintnya **diganti**, bukan dilonggarkan: tiga cabang disebut satu-satu. Sel "tanpa shift dan tanpa keterangan" tetap mustahil ada, dan shift yang membawa jenis tugas luar juga ditolak.

### Pesan yang ditinggalkan `0109`, tiga tahun lebih awal

Keadaan ketiga di kolom lama adalah cara paling mudah membuat belasan pembaca salah baca tanpa bersuara. Seluruhnya disisir — dan hampir semuanya aman **bukan karena kebetulan**. `jadwal_belum_clock_in` (`0105`/`0107`/`0109`) memakai `is_off = false AND shift_id is not null`, dan komentar di `0109` menuliskan alasan pasangan itu dipertahankan:

> *"Dipertahankan berdua karena keduanya menyatakan maksud yang berbeda: 'bukan hari libur' dan 'punya shift'. Kalau suatu saat constraint-nya dilonggarkan, yang tersisa di sini tetap menahan."*

Hari ini constraintnya dilonggarkan, dan yang tersisa itu memang menahan. Tutup otomatis (`0138`) selamat karena alasan serupa — `join outlet_shifts on os.id = ss.shift_id` adalah inner join, jadi baris tugas luar gugur sendiri.

Sejak sekarang pasangan itu **bukan lagi redundansi**: `shift_id is not null` satu-satunya yang mengecualikan tugas luar. `audit-tugas-luar.cjs` menjaganya di ketiga berkas.

Yang tidak selamat cuma satu: `hitung_ulang_status_shift` (`0074`) mencatat hari tugas luar sebagai `no_schedule`. Itu tidak mencap orangnya terlambat — penjaga "tanpa jam mulai" di sana bekerja — tapi tetap keterangan yang salah, dan di rekap ia terbaca sebagai **kelalaian menyusun jadwal**: admin lalu mencari jadwal hilang yang sebenarnya tidak hilang. Sekarang ada status `'tugas_luar'` tersendiri.

### Jadwal hanya memberi keterangan, bukan melewati gerbang

Kalau hari ini dijadwalkan tugas luar, kotak *"Keterangan tugas luar"* terisi sendiri dari sel jadwalnya — masih bisa diubah. Itu **satu-satunya** yang diberikan jadwal. Geofence tetap berlaku, dan OTP tetap diminta sesuai `exit_task_mode`.

Alasannya: sel jadwal bisa ditetapkan berhari-hari di muka oleh orang yang tidak sedang melihat di mana staffnya berada. Membiarkannya melewati gerbang menukar satu kenyamanan dengan satu lubang. `audit-tugas-luar.cjs` menolak kode apa pun yang menyambungkan `is_tugas_luar` ke jalur OTP/geofence.

### Dua sabotase yang lolos — dan apa yang sebenarnya salah

**Sebuah komentar yang mengklaim penjaga lebih kuat dari kenyataannya.** Saya menulis bahwa urutan cabang di `nilaiSel` menentukan (tugas luar harus diperiksa sebelum `is_off`). Sabotasenya membalik urutan itu dan **lolos** — karena baris tugas luar ber-`is_off` false, dijamin constraint, jadi membalik urutannya tidak mengubah satu pun hasil. Komentarnya dibetulkan dan sabotasenya diganti dengan kegagalan yang nyata: cabangnya hilang sama sekali. *Komentar yang melebih-lebihkan sebuah penjaga membuat orang berikutnya mempercayai penjaga yang tidak ada.*

**PGlite berjalan sebagai superuser, jadi ia tidak bisa menguji `security definer`.** Sabotase yang mencabut `security definer` dari penjaga silang-BU lolos di tes PGlite — RLS tidak berlaku di sana sama sekali, jadi tesnya hijau untuk fungsi yang akan gagal di Supabase. Sabotasenya dipindah ke audit, yang memang memeriksa teksnya.

**Dan satu audit yang MERAH karena alasan yang salah.** Pemeriksa `setSchedule` memotong badan fungsinya di `\n}` pertama — yang ternyata penutup parameter terdestrukturisasinya, bukan penutup fungsinya. Ia melaporkan tiga kolom "tidak dikirim" untuk kode yang mengirimkannya dengan benar. Itu sama berbahayanya dengan hijau yang salah: ia mengajari orang mengabaikan auditnya.

### Warna & lebar sel — dan apa yang hanya terlihat dengan MELIHAT

> *"agar kotak shift nya tidak terlalu panjang … cukup jenis tugas luarnya saja … tugas luar diberi warna hijau agar tidak sama dengan warna cuti, lalu tiap shift juga warna nya berbeda"*

**Warnanya dikunci ke `shift.id`, bukan ke urutan di daftar.** Godaan pertamanya adalah mewarnai menurut urutan: yang pertama biru, kedua ungu. Itu ditolak — menambah satu shift baru bernama "DINI HARI" yang jatuh di urutan pertama akan **menggeser warna semua shift lain**, dan orang yang sudah hafal *"biru itu Pagi"* membaca jadwal yang sama dengan arti berbeda, tanpa apa pun di layar yang memberitahunya.

Paletnya berhenti di **lima**, dan itu bukan kemalasan: abu-abu sudah Libur, kuning sudah Cuti, hijau sudah Tugas Luar, dan merah berarti "ada yang salah" di seluruh aplikasi ini. Yang tersisa sian, biru, ungu, fuchsia, merah muda. Warna keenam berarti mengambil rona yang terlalu dekat dengan salah satunya — dan dua warna yang *nyaris* sama lebih buruk daripada dua yang jelas sama: yang pertama membuat orang mengira ia melihat perbedaan.

Tugas luar hijau, jauh dari kuning Cuti — keduanya berarti "orangnya tidak di outlet", tapi **akibatnya berlawanan**: cuti = timnya kurang orang, tugas luar = orangnya sedang bekerja di tempat lain. Admin yang salah membacanya mencari pengganti yang tidak perlu, atau tidak mencari yang perlu.

**Labelnya dipendekkan, artinya dipikul `<optgroup>`.** "Tugas Luar · Dinas Luar" jadi "Dinas Luar". Tapi membuang awalannya begitu saja membuat "Dinas Luar" berdiri sebaris dengan "PAGI" tanpa pembeda — dan nama jenis ditentukan admin sendiri, jadi tidak ada yang mencegah lahirnya "Siang Keliling". Judul grup yang memberi arti, dan ia tidak bisa dipilih.

**Dua hal yang hanya ketahuan dari screenshot.** Mock-nya dirender dan dilihat, bukan dihitung px-nya:

1. Sel 108px memotong namanya — "PAGI" jadi "PA", "Dinas Luar" jadi "Dina" — karena panah `<select>` bawaan memakan 18–22px yang tidak bisa diatur. Diganti caret SVG inline dengan `appearance: none`. *Mengecilkan kotak sampai isinya tidak terbaca bukan mengecilkan; itu memindahkan pekerjaan membaca jadwal ke tangan orang yang harus membuka tiap sel satu per satu.*

2. Aturan `@media` versi pertama melepas lebarnya di layar sempit, dan pada 360px tujuh kolom membuat tiap sel tinggal muat **satu huruf** — dua shift berbeda terbaca sama persis. Sekarang selnya diberi lebar minimum dan **gridnya yang menggeser**. Menggeser untuk melihat Sabtu jauh lebih murah daripada menebak isi sel dari satu huruf, dan warnanya tetap terbaca utuh tanpa digeser.

Satu jebakan CSS yang ikut dijaga: kelas warnanya memakai `background-color`, bukan shorthand `background` — shorthand-nya akan **menghapus caret SVG** dan selnya kehilangan panahnya tanpa galat.

- [x] **Tugas luar bisa dijadwalkan: keadaan ketiga di sel jadwal** (`0160`) — 40 sabotase

## Master Supplier punya tabnya sendiri, dan bisa dihapus (`0161`)

> *"di admin portal di master supplier saat ini jadi satu dengan tab ekspor esb, saya ingin dibedakan tab nya dan supplier yang sudah ditambahkan bisa dihapus"*
>
> *"di ekspor esb saya ingin semua kode yang terdaftar di berjaya hub … dicocokan dengan import dari esb, jika belum cocok berikan peringatan"*

### Dua layar, dua pertanyaan, dua saat yang berbeda

Master Supplier lahir di dalam Ekspor ESB (`0158`) karena di situlah daftar supplier pertama kali dibicarakan. Tapi keduanya menjawab hal yang berbeda, dan itu sudah tertulis sejak awal:

| | pertanyaannya | kapan dikerjakan |
| --- | --- | --- |
| Ekspor ESB | ejaan mana yang belum cocok dengan daftar ESB? | menjelang tutup bulan |
| Master Supplier | supplier apa saja yang terdaftar, mana yang belum diperiksa? | kapan saja — paling sering saat ada nama baru dari nota kemarin |

Mengubur yang kedua di dalam yang pertama berarti pekerjaan harian harus melewati layar tutup bulan: lima langkah, satu `<details>` yang tertutup. **Pekerjaan yang terlalu jauh dijangkau adalah pekerjaan yang tidak dikerjakan.** Itu sebabnya ia pindah — bukan karena tab barunya lebih rapi.

Yang tertinggal di layar ESB sengaja cuma penunjuk arah, bukan salinan kecil daftarnya. Satu temuan sampingan: `esb.admin.js` masih memuat `listSuppliers(..., { semua: true })` yang tidak dibaca siapa pun lagi — satu permintaan jaringan tiap kali layar dibuka untuk data yang langsung dibuang. Muatan yatim seperti itu tidak pernah terlihat sebagai bug; ia cuma membuat layar terasa lebih lambat tanpa sebab yang jelas.

### Hapus menolak, dan menolaknya dengan kalimat yang bisa dikerjakan

Ada **dua jalur kerusakan yang bentuknya berbeda**, dan keduanya sunyi:

- `goods_receipts.supplier_id` FK-nya **`on delete set null`**. Menghapus supplier yang dipakai 42 nota tidak menghasilkan galat apa pun — 42 nota diam-diam kehilangan induknya, dan ekspor ESB menahannya berminggu-minggu kemudian dengan alasan yang terlihat datang entah dari mana.
- `cash_entries.supplier` adalah **teks, bukan FK**. Database tidak tahu hubungannya sama sekali. Menghapus "Kas Operasional" tidak menyentuh satu pun baris kas — tapi form kas lalu menolak nilai yang sudah tersimpan di entri lama, dan membetulkan satu huruf di keterangannya jadi mustahil. Dicocokkan lewat `normal_nama_supplier`, karena entri lama ditulis sebelum daftarnya ada dan ejaannya berbeda tipis.

Kalimat penolakannya menyebut **jumlahnya dan jalan keluarnya** — Gabungkan untuk nama kembar, nonaktifkan untuk yang memang sudah tidak dipakai. Pesan yang cuma berbunyi *"tidak bisa dihapus"* meninggalkan orangnya di tempat yang sama persis.

Dan penjaganya tidak boleh bisa dilewati: policy `for all` dari `0158` **memuat `delete`**, jadi selama ia hidup, satu `DELETE /suppliers?id=eq.…` melewati seluruh pemeriksaan di atas tanpa menyentuhnya. Policy itu dipecah jadi insert + update, dan **`delete` tidak diberi policy sama sekali**. Satu-satunya jalan menghapus adalah lewat `hapus_supplier`.

Di layar, tombol Hapus **disembunyikan** untuk supplier yang dipakai, bukan ditampilkan lalu ditolak. Tombol yang selalu ada tapi hampir selalu menolak mengajari orang bahwa penolakan itu normal — dan pada ketukan yang benar-benar penting, pesannya tidak dibaca lagi.

### Banner kesiapan: dihitung sekali, dipakai dua kali

Lencana *"8 belum dipetakan"* per kelompok sudah ada sejak `0141`. Yang belum ada adalah jumlah seluruhnya, **di tempat yang terbaca sebelum orangnya menekan Unduh** — ia tidak membuka tujuh `<details>` satu per satu untuk memastikan semuanya hijau.

Angka banner **datang dari perhitungan yang sama** dengan lencana tiap kelompok. Kalau banner menghitung sendiri, keduanya cepat atau lambat menyimpang — dan menyimpangnya berbentuk banner *"semua sudah cocok"* di atas kelompok yang lencananya merah. Dari dua angka yang bertentangan di satu layar, orang berhenti mempercayai keduanya.

Dua sebab sengaja **tidak dilebur**, karena pekerjaannya berbeda: *daftar induknya belum diimpor* (langkah 3) versus *padanannya belum dipilih* (langkah 5). Melebur keduanya jadi "12 belum cocok" menyuruh orang memilih padanan dari daftar yang kosong — kalimat yang terlihat benar dan tidak bisa ditindaklanjuti.

Unduhan **tidak dihalangi**, dan bannernya mengatakan itu terus terang. Peringatan yang tidak menyebutkan akibatnya dibaca sebagai larangan — lalu orang yang sebenarnya boleh meneruskan berhenti, dan orang yang terbiasa mengabaikannya tidak membacanya lagi.

### Empat audit yang merah saat layarnya pindah — dan itu benar

`audit-master-supplier`, `audit-penerima-kas`, dan dua harness sabotasenya semua menunjuk `esb.admin.js`. Begitu layarnya pindah, keempatnya merah. **Yang salah penunjuknya, bukan pemeriksaannya** — jadi penunjuknya yang diperbarui. Audit yang dilonggarkan supaya hijau sesudah sebuah pemindahan berhenti menjaga apa pun, dan tidak ada yang akan tahu sampai fiturnya rusak.

### Tiga sabotase yang lolos

**Audit hijau karena sasarannya ada di baris definisi fungsinya.** Pemeriksa `gambarKesiapan(hitungan)` mencarinya se-berkas — dan teks yang sama ada di `function gambarKesiapan(hitungan) {`. Mencabut pemanggilannya tidak membuat auditnya merah. Mode kegagalan yang sama persis muncul di `audit-penerima-kas` dua hari sebelumnya; ia tidak pernah tertangkap dengan membaca audit itu ulang, selalu oleh sabotase.

**Sabotase yang merusak sintaks tidak menguji apa pun.** Versi pertama membypass `confirmDialog` dengan `true || (…`, meninggalkan kurung tak seimbang. Berkasnya tidak bisa di-parse, dan audit teksnya tetap hijau. Diganti dengan kegagalan yang nyata: dialognya tetap muncul, **jawabannya yang diabaikan** — menekan Batal tetap menghapus.

**Satu penjaga yang saya klaim lebih kuat dari kenyataannya**, lagi. `coalesce(btrim(supplier),'') <> ''` saya sebut sebagai yang mencegah "tidak ada satu supplier pun bisa dihapus". Sabotasenya membuktikan itu tidak benar — `normal_nama_supplier(null)` tidak pernah cocok dengan nama mana pun. Barisnya dipertahankan (murah, dan kegagalannya mahal), klaimnya diturunkan, dan sabotasenya dihapus: *sabotase yang tidak mewakili kegagalan nyata cuma melatih orang mengabaikan laporan harness-nya.*

- [x] **Master Supplier bertab sendiri, bisa dihapus + banner kesiapan ESB** (`0161`) — 24 sabotase

## Gagal yang terlihat seperti sedang bekerja

> *"modul ekspor esb hanya memuat, saya tunggu sekitar 5 menit tidak ada perubahan, apa ada yang salah"*

Layar Ekspor ESB menampilkan kerangka **"Memuat…"** selamanya. Bukan pesan galat, bukan layar kosong — kerangka yang terlihat seperti sedang bekerja.

Penyebab langsungnya belum ditemukan dan harus dikatakan terus terang: seluruh teori statis sudah habis (berkasnya ter-commit, service worker tidak menyimpan cache apa pun, tidak ada identifier yang hilang, strukturnya utuh, auditnya hijau). Yang tersisa adalah **permintaan jaringan yang tidak pernah selesai**.

Tapi di situ ada bug tersendiri, dan itu yang diperbaiki: **layarnya tidak punya cara memberitahu bahwa ia macet.**

Keenam pemuatannya sudah ber-`.catch()` sejak dulu, jadi kegagalan yang **melempar** selalu tertangani. Permintaan yang **menggantung** tidak melempar apa-apa — `try/catch` tidak menangkap apa pun, dan `await`-nya menunggu di belakang kerangka itu selamanya.

Repo ini sudah berkali-kali menulis tentang *"gagal yang terlihat seperti berhasil"*. Ini kebalikannya dan sama mahalnya: **gagal yang terlihat seperti sedang bekerja** — karena orang yang melihatnya menunggu, bukan melapor. Lima menit adalah ukuran kesabaran, bukan ukuran masalahnya.

`core/batas-waktu.js` memberi batas 25 detik per bagian, dan yang dilaporkan adalah **bagian mana yang macet** — bukan "Data tidak selesai dimuat". Enam permintaan dimuat bersamaan; tahu bahwa yang macet "Supplier yang dipakai nota" dan bukan "Daftar induk ESB" adalah bedanya antara satu menit dan satu sore. Ada tombol **Coba lagi**, dan batas waktunya tidak pernah menelan galat sungguhan — pesan "relation does not exist" jauh lebih berguna daripada "tidak selesai dalam 25 detik".

Harus jujur tentang batasnya: **ini tidak membuat permintaan yang menggantung jadi berhasil.** Ia mengubah kerangka abadi menjadi kalimat yang bisa ditindaklanjuti. Tanpa itu, satu-satunya orang yang bisa mendiagnosanya adalah yang tahu cara membuka DevTools — dan di aplikasi yang dipakai kasir dan admin outlet, orang itu tidak ada di tempat.

Dipasang di Ekspor ESB dan Master Supplier saja, bukan di 55 layar lain yang berpola sama. Menyebarkannya ke semuanya tanpa diminta adalah perubahan besar demi dugaan.

### Sebabnya: satu backtick di dalam komentar HTML

Konsol browser menjawabnya dalam satu baris:

```
ReferenceError: details is not defined
  at renderEsbAdmin (esb.admin.js:346)
```

Komentar HTML yang saya tulis di dalam template literal berbunyi *"ia tidak membuka tujuh `<details>` satu per satu"*. **Backtick pertama menutup template literalnya.** `<details>` lalu dibaca sebagai ekspresi JavaScript, dan backtick kedua membuka template baru.

Galatnya dilempar **sebelum** `container.innerHTML` diganti — jadi kerangka "Memuat…" bertahan di layar, dan tidak ada apa pun yang memberi tahu bahwa ada yang meledak.

**`audit-syntax` lulus**, dan itu bukan kelalaiannya: backticknya *berpasangan*, jadi berkasnya memang sah sebagai ES module. Yang hancur bukan sintaksnya melainkan artinya, dan itu baru meledak saat barisnya dijalankan.

**Ini sudah ketiga kalinya.** Pertama di `dispatch.page.js`, juga di komentar HTML, juga "diperbaiki" dengan menulis ulang komentarnya dan mencatat sebabnya di sana. Catatan di komentar bukan penjaga — dan tanpa penjaga, ia terulang. Sekarang ada `audit-backtick-komentar.cjs`: pemindai karakter yang melacak apakah ia sedang di dalam template literal, lalu menolak komentar HTML yang memuat backtick. Dibuktikan dengan memasang kembali bugnya — audit baru merah, `audit-syntax` tetap hijau.

Catatan kecil yang pantas ditinggalkan: versi pertama audit itu menulis contoh pembuka-penutup komentar blok apa adanya di dalam komentarnya sendiri, dan urutan itu menutup komentarnya di tengah jalan — **berkas tentang jebakan sintaks komentar, dirusak jebakan sintaks komentar.**

- [x] **Batas waktu pemuatan: kerangka abadi jadi pesan yang bisa dikerjakan** — 10 pemeriksaan
- [x] **Audit backtick liar di komentar HTML** — jebakan yang sama tidak bisa terulang keempat kalinya

## Nota sudah dibatalkan, suppliernya tetap tidak bisa dihapus (`0162`)

> *"nota dengan supplier sudah saya batalkan dari staff app, tetapi supplier yang dimaksud masih belum bisa dihapus, apa karena nota terima dari supplier yang sudah dihapus masih belum terhapus?"*

Tebakannya tepat arahnya. `batalkan_nota` **tidak menghapus** notanya — ia menandai `status = 'dibatalkan'`. Barisnya tetap ada dan tetap menunjuk suppliernya.

### Dua definisi "dipakai" di satu fitur

Yang membuatnya membingungkan bukan penolakannya, melainkan bahwa **layarnya berkata sebaliknya**:

| | aturannya | hasilnya |
| --- | --- | --- |
| `nama_supplier_terpakai` (`0144`) → kolom "Nota" di layar | `where status = 'aktif'` | **0 nota** → tombol Hapus muncul |
| `hapus_supplier` (`0161`) | seluruh baris, tanpa melihat status | **1 nota** → ditolak |

Tombol muncul, ditekan, ditolak. Dua aturan untuk satu pertanyaan, di satu fitur, ditulis berselang dua hari — dan yang terjepit di antaranya adalah orang yang sudah melakukan persis apa yang disuruh.

Sisi kas punya bentuk yang sama: `dicoret_at` (`0141`) adalah pembatalan entri kas, seluruh pembaca kas menyaringnya, dan `0161` tidak. Gejalanya belum dilaporkan siapa pun; sebabnya sama persis, jadi diperbaiki sekalian. Memperbaiki separuh dari satu kesalahan meninggalkan separuhnya untuk ditemukan orang lain bulan depan, sebagai keluhan yang terlihat baru.

### Dan satu rantai yang jauh lebih halus, ditemukan tesnya

Sesudah penyaringannya dibetulkan, tesnya masih merah — tapi bukan karena penghapusannya gagal. **Penghapusannya berhasil, lalu suppliernya hidup kembali dalam transaksi yang sama:**

1. `delete from suppliers`
2. FK `goods_receipts.supplier_id … on delete set null` melakukan **UPDATE** pada notanya
3. UPDATE itu memicu trigger `BEFORE UPDATE` `tautkan_supplier_nota`
4. Trigger melihat `supplier_id is null` dengan teks nama masih terisi, lalu memanggil `cari_atau_buat_supplier` — yang **membuatnya ulang** dengan id baru

Tidak ada galat di satu langkah pun. Dari layar: tombol Hapus yang ditekan berkali-kali tanpa hasil.

Butuh instrumentasi untuk melihatnya — assertion `select … where id = …` hijau (baris itu memang hilang), yang merah justru pencarian lewat **nama**. Kalau tesnya hanya mencari lewat id, ia akan hijau untuk fitur yang sama sekali tidak bekerja.

Perbaikannya sekaligus membetulkan artinya: trigger hanya membuat baris master untuk nota `status = 'aktif'`. Itu bukan tambalan — **dokumen yang dibatalkan bukan alasan sebuah supplier ada di daftar master.**

### Lima sabotase yang berhenti menguji apa pun

`0162` melakukan `create or replace` atas seluruh `hapus_supplier`. Lima sabotase yang menyasar versi `0161` karenanya mengenai **kode mati** — definisi terakhir yang berlaku, dan semuanya lolos.

Bentuk kegagalan yang sudah dikenal di repo ini (harness yang diam-diam berhenti menjaga), tapi lewat jalur baru: bukan polanya yang basi, melainkan **sasarannya yang sudah digantikan migration berikutnya**. Kelimanya diarahkan ke `0162`.

- [x] **Dokumen yang dibatalkan tidak lagi menahan penghapusan supplier** (`0162`) — 28 sabotase

---

## Konten Sosmed — pengambilan konten dibagi ke outlet (`0163`)

> *"untuk pengolahan sosmed masih banyak kendala, karena saya mengolah semua nya sendiri termasuk pengambilan konten … saya ingin membagi tugas saya kepada outlet juga, jadi perihal upload dan konsep konten dari saya, tetapi pengambilan konten dilakukan oleh staff outlet sendiri dan dijadwalkan setor kepada saya"*

Satu outlet, satu setoran per minggu: minimal 1 video + 1 foto, maksimal 3
berkas. Brief dari admin; kalau tidak ada brief, yang dipakai brief bawaan —
*"ambil minimal 1 video dan 1 foto, maksimal 3 berkas, bebas sebagus mungkin
dengan kreativitasmu"*.

Tidak ada alur persetujuan. Penilaian kualitas lewat WhatsApp, seperti yang
sudah berjalan — keputusan sadar, bukan yang belum dikerjakan. Alur
persetujuan di aplikasi berarti admin harus membuka layar untuk mengatakan
sesuatu yang lebih cepat ia katakan di grup, dan tombol "tolak" yang dipakai
tanpa penjelasan lebih buruk daripada tidak ada tombolnya.

### Berkasnya tidak di Supabase, dan itu bukan pilihan gaya

| | Angka |
|---|---|
| Batas per berkas, Supabase free | **50 MB** |
| 1 menit FHD 30fps, Motorola G57 Power (diukur sendiri) | **141 MB** |
| 1 menit 2K 30fps, HP yang sama | **270 MB** |

Jaraknya hampir tiga kali lipat — bukan sesuatu yang bisa ditutup dengan
membatasi durasi. HP itu bahkan **tidak punya pilihan 720p**, jadi "turunkan
kualitasnya" juga bukan jalan keluar.

Dan yang lebih menentukan: kuota 1 GB Supabase dipakai **bersama selfie
presensi harian**. Kalau konten mengisinya sampai penuh, yang berhenti bukan
modul konten — **yang berhenti adalah clock-in staff.** Satu fitur baru yang
mematikan fitur yang sudah dipakai 13 orang setiap hari.

Jadi berkasnya di **Cloudflare R2**: 10 GB-month gratis, dan egress **gratis**
— yang penting karena admin mengunduh setiap berkas yang masuk.

### Dua ide yang saya ajukan lalu tarik sendiri

**Kompres ke 50 MB lalu upscale dengan aplikasi pihak ketiga.** Saya
mengusulkannya sebelum tahu ukuran sebenarnya. Sesudah angka 141 MB dan 270 MB
masuk, rasio kompresinya jadi ~1:3 sampai 1:5 — dan upscaling tidak
mengembalikan detail yang sudah dibuang, ia menebaknya. Untuk konten yang
tujuannya terlihat bagus, itu kebalikan dari yang dibutuhkan. Saya katakan
bahwa saya berubah pikiran, bukan diam-diam beralih.

**Video selfie/joget untuk memperluas variasi.** Dibatalkan atas permintaan.

### Berkas 141 MB yang hanya ada satu salinannya

Seluruh desainnya ditentukan satu kenyataan: tidak ada salinan kedua di mana
pun, dan penyimpanannya akan menghapus sendiri. Jadi:

| Keputusan | Kalau tidak begitu |
|---|---|
| `XMLHttpRequest`, bukan `fetch` | `fetch` tidak bisa melaporkan kemajuan **unggah**. Staff melihat layar diam belasan menit, menyimpulkan aplikasinya menggantung, menutupnya — dan unggahannya hilang di 80%. |
| Baris dicatat **sesudah** PUT berhasil | Unggahan yang putus meninggalkan baris yang menunjuk objek yang tidak pernah ada. Layar menampilkannya sebagai berkas sah sampai ada yang mencoba memutarnya. |
| Kunci objek disusun **server** | Token R2-nya sama untuk semua orang. Kunci yang ditentukan browser = satu pemanggil bisa menimpa berkas outlet lain. |
| Dua input berkas ber-`accept` | Satu input gabungan membuat staff memilih foto saat yang diminta video — dan salahnya ketahuan **sesudah** 141 MB terkirim. |
| Konfirmasi "Selesai" menyebut penghapusan + 7 hari | Tanpa kalimat itu tombolnya terbaca seperti penanda biasa, dan sepekan kemudian berkasnya hilang. |

### Kebocoran yang baru ketahuan bertahun-tahun kemudian

Objek R2 yang barisnya hilang **tidak ditunjuk apa pun**, jadi tidak muncul di
layar mana pun, jadi tidak ada yang tahu ia ada — sementara ia tetap
menghitung kuota. Gejalanya, kalau pernah muncul: *"kenapa R2 saya penuh
padahal isinya sedikit"*.

Barisnya bisa hilang lewat **empat** jalan: staff membatalkan unggahannya,
admin menghapus, tugasnya dihapus dan cascade membawanya, atau pembersih
tugas selesai menghapusnya. Menambal keempatnya satu-satu berarti jalan kelima
nanti akan bocor diam-diam.

Yang dipasang: trigger `AFTER DELETE` pada `konten_berkas` yang mencatat
kuncinya ke `konten_berkas_sampah`, **apa pun jalan hilangnya barisnya**, dan
satu pekerjaan terjadwal yang menghabisinya. Triggernya `security definer` —
tanpa itu ia berjalan sebagai staff, yang tidak punya izin INSERT ke tabel
sampah, dan **penghapusan berkas staff gagal** dengan "permission denied" pada
tabel yang tidak pernah ia sebut. Itu terjadi di tes pertama.

`berkas_dihapus_at` hanya diisi kalau **semua** berkasnya terhapus. Satu yang
gagal lalu tugasnya ditandai bersih berarti berkas itu keluar dari antrean
selamanya — bocor tanpa jejak. Dibiarkan tanpa penanda, ia dicoba lagi besok.

### Tugas mingguannya lahir saat disentuh, bukan dibuat cron

Tenggatnya dihitung dari `hari_setor`, dan barisnya lahir saat layar pertama
kali dibuka. Cron yang mati diam-diam berarti **seluruh** outlet berhenti
punya tugas, dan gejalanya cuma layar kosong — yang tidak terlihat seperti
kerusakan. Itu sudah terjadi sekali di repo ini dengan rekap Telegram, yang
melaporkan `succeeded` berbulan-bulan sambil ditolak 401 setiap malam.

Indeks unik partial (`where jenis = 'mingguan'`) + `upsert … ignoreDuplicates`
menangani dua staff yang membuka layarnya pada detik yang sama: yang kedua
diam saja, bukan melempar galat ke orang yang tidak melakukan kesalahan apa pun.

### `XMLHttpRequest` yang ditolak auditnya sendiri

`audit-nama-tak-dikenal` menandainya sebagai nama tanpa asal-usul. Kali ini
yang salah **auditnya**, bukan kodenya: `XMLHttpRequest` global browser yang
belum ada di daftarnya. Daftarnya ditambah — bukan kodenya diubah, karena
alasan memakai XHR di sini load-bearing dan tertulis di tempatnya.

Bedanya dengan kasus `constructor()` beberapa hari lalu: di situ mengubah kode
lebih murah daripada mengajari audit soal anggota `class`. Di sini tidak ada
yang perlu diajarkan — cuma satu nama yang kurang.

### Tujuh sabotase yang lolos, dan satu yang saya cabut sendiri

Dari 45 sabotase, tujuh lolos pada percobaan pertama. **Semuanya bentuk yang
sama**: pemeriksanya hijau karena sasarannya ada di tempat lain.

| Sabotase | Kenapa auditnya hijau |
|---|---|
| trigger diberi `when (false)` | `after delete on konten_berkas` tetap utuh — trigger **terdaftar** ≠ trigger **jalan** |
| batas `>= 3` → `>= 300` | `v_jumlah >= 3` adalah **substring** dari `v_jumlah >= 300` |
| `if (!yakin) return;` dicabut dari Selesai | jendela 2200 karakter merembes ke aksi *Hapus berkas*, yang punya barisnya sendiri |
| pembacaan tabel sampah dialihkan | `update` di bawahnya masih menyebut nama tabel yang sama |
| `Deno.env.get('CRON_SECRET')` diganti nama | baris penjaganya masih memuat teks "CRON_SECRET" |
| `dryRun` dipaku `false` | objek `hasil` masih punya kunci `dry_run` |

Satu lagi lolos karena alasan yang berlawanan: sabotase `sumber ?? {}` →
`sumber || {}` tetap hijau, dan **tesnya benar** — untuk nilai yang sebenarnya
masuk ke fungsi itu, keduanya berperilaku identik. Yang salah sabotasenya: ia
merusak gaya tulis, bukan jawaban. Diganti dengan penjaga null yang dicabut
seluruhnya, dan alasannya dicatat di harness-nya. *"Sabotase yang lolos" dan
"sabotase yang tidak menguji apa pun" terlihat sama di layar dan artinya
berlawanan.*

Auditnya juga sempat **merah tanpa sebab** dua kali — jendela `blok()` yang
merembes dan menuduh `urlUnggah` melakukan apa yang dilakukan `urlTonton` di
bawahnya. Itu kebalikan dari mode kegagalan biasa, dan sama buruknya: audit
yang merah tanpa sebab akan dimatikan orang berikutnya, dan yang mati bukan
cuma pemeriksaan yang salah itu.

- [x] **Modul Konten Sosmed** (`0163`) — 28 tes PGlite, 24 tes murni, 45 sabotase

### `upsert` yang tidak pernah bisa bekerja, dan kalimat yang menyalahkan jadwal

Deploy pertama: jadwal outlet tersimpan benar di Admin Portal (Sabtu, brief
terisi, aktif), tapi Staff App menulis **"Jadwal setor outlet ini belum
lengkap."**

Sebabnya bukan jadwalnya. Indeks unik tugas mingguan itu **partial**
(`where jenis = 'mingguan'`), dan `ON CONFLICT` hanya bisa menyimpulkan indeks
partial kalau **predikatnya ikut disebut** — sesuatu yang PostgREST tidak punya
cara mengirimnya. Jadi `upsert({ onConflict: 'outlet_id,tenggat' })` selalu
ditolak Postgres dengan `42P10`.

Dibuktikan dulu sebelum apa pun diubah:

| Yang dijalankan | Hasil |
|---|---|
| `on conflict (outlet_id, tenggat) do nothing` — yang dikirim `upsert()` | ✘ *no unique or exclusion constraint matching* |
| `on conflict (outlet_id, tenggat) where jenis = 'mingguan' do nothing` | ✔ berhasil |

Tapi kegagalan itu sendiri bukan yang membuatnya sulit dilihat. Yang membuatnya
sulit: **galat `upsert`-nya tidak ditangkap** — `await supabase…upsert(…)` tanpa
membaca `error`. Jadi rantainya: insert ditolak diam-diam → pembacaan berikutnya
memulangkan `null` → dan `null` dipakai layar untuk **satu kalimat yang
mengartikan sesuatu yang lain sama sekali**.

Tiga perbaikan, bukan satu:

1. `insert` biasa menggantikan `upsert`. Ia tidak butuh penyimpulan indeks sama
   sekali; lomba antar-staff tetap ditangani indeks uniknya lewat `23505`, yang
   kita diamkan — baris yang kita inginkan memang sudah ada.
2. Galat pembuatan **dilempar**, kecuali `23505`.
3. `null` kini hanya berarti **satu** hal: tenggatnya tidak bisa dihitung, yaitu
   hari setornya belum diisi. "Dibuat tapi tidak terbaca" punya kalimatnya
   sendiri yang menunjuk izin akses, bukan jadwal.

Yang ketiga yang sebenarnya paling mahal kalau dilewatkan. Bug-nya satu baris;
yang memakan waktu adalah **kalimat yang mengirim orang memeriksa tempat yang
sudah benar**. Satu pesan untuk dua keadaan berbeda selalu berakhir begitu.

Tes PGlite §9 mengunci kedua sisinya, dan tiga sabotase baru menjaga ketiga
perbaikannya — termasuk satu yang mengembalikan `upsert`-nya persis.

- [x] **Tugas mingguan lahir lewat `insert`, bukan `upsert`** — 31 tes PGlite, 48 sabotase

### Pesan kedua yang menuduh tempat yang salah, beberapa jam sesudah yang pertama

Unggahan pertama gagal dengan *"Koneksi terputus saat mengunggah. Cek sinyal."*
— di wifi, lalu di paket data, dua-duanya.

`XMLHttpRequest.onerror` menyala untuk **dua hal yang browser sengaja tidak
bedakan** ke JavaScript: koneksi yang putus, dan permintaan yang diblokir CORS.
Dirahasiakan dengan alasan yang baik — supaya halaman tidak bisa menyelidiki
server lain lewat pesan galatnya. Tapi artinya kode di sini **tidak bisa tahu**,
dan kalimat saya mengaku tahu.

Sebab sebenarnya: bucket R2 belum punya CORS policy, jadi PUT dari
`berjayahub.github.io` ditolak browser sebelum satu byte pun terkirim. Yang
diperiksa orangnya: wifi yang baik-baik saja.

Ini **bentuk yang sama persis** dengan "jadwal setor belum lengkap" beberapa jam
sebelumnya, di modul yang sama, oleh saya: satu kalimat yang memilih salah satu
dari beberapa sebab, lalu dibaca sebagai diagnosis. Keduanya bukan bug logika —
keduanya bug *kalimat*, dan keduanya memakan waktu orang lain, bukan waktu
mesin.

Sekarang pesannya menyebut kedua sebab dan mengaku tidak bisa membedakannya,
plus memberi tanda yang bisa dipakai: *kalau wifi dan paket data sama-sama
gagal, sebabnya yang kedua*. Satu sabotase menjaganya, dan `K2b` di DEPLOY.md
memuat policy-nya beserta cara memastikan lewat DevTools Console — CORS selalu
mencetak barisnya sendiri, kegagalan jaringan mencetak `net::ERR_…`.

- [x] **Pesan galat unggah tidak lagi menuduh sinyal** — 48 sabotase

---

## Notifikasi Telegram setoran konten (`0164`)

> *"buat notifikasi telegram nya saat ada outlet yang upload setor konten"*

Dua event baru, rutenya diatur di Admin Portal seperti event lain:

| Event | Kapan | Pemicu |
|---|---|---|
| 🎬 `konten_setor` | tiap berkas masuk | Trigger DB pada `konten_berkas` |
| ⏰ `konten_belum_setor` | pagi hari tenggat, kalau masih ada yang belum | Cron `send-konten-reminders` |

### Pemicunya di `konten_berkas`, bukan `konten_tugas`

Baris `konten_tugas` **lahir saat layar dibuka** (0163) — staff yang sekadar
mengintip briefnya sudah membuatnya. Trigger di sana akan mengumumkan "Setoran
Konten" untuk outlet yang belum mengunggah apa pun, dan *pesan yang beberapa
kali ternyata bohong adalah pesan yang berhenti dibuka*.

`konten_berkas` hanya bertambah kalau berkasnya benar-benar sampai di R2 —
layanannya mencatat barisnya sesudah PUT berhasil. Satu baris = satu berkas
yang sungguh ada.

### Per berkas, dengan harga yang diterima sadar

Pilihan pemiliknya: notifikasi **tiap berkas**, sampai 3 pesan per outlet per
minggu. Varian "hanya saat lengkap" lebih tenang tapi punya lubang yang tidak
kelihatan — outlet yang mengunggah 1 video lalu berhenti tidak memunculkan
pesan apa pun, dan diamnya tidak bisa dibedakan dari "belum ada yang setor".

Supaya tiga pesan berturut-turut tidak terbaca sama, tiap pesan menyebut
keadaan setoran **sesudah** berkas itu — berapa video, berapa foto, apa yang
kurang. Dihitung dari database, bukan dari urutan pesan: dua staff yang
mengunggah bersamaan membuat urutan pesan berhenti mencerminkan isinya.

### Pengingat yang berbicara justru saat tidak ada yang terjadi

Notifikasi per berkas hanya berbunyi kalau ada yang menyetor. Outlet yang tidak
melakukan apa-apa tidak menghasilkan satu peristiwa pun — dan diamnya tidak
bisa dibedakan dari *"notifikasinya yang rusak"*. Itu bukan kekhawatiran
teoretis di repo ini: rekap Telegram pernah melaporkan `succeeded`
berbulan-bulan sambil ditolak 401 setiap malam.

`send-konten-reminders` membalik bebannya. Ia menyebut tiga keadaan yang
berbeda, karena bedanya menentukan apa yang ditanyakan ke outletnya:

- belum membuka modulnya sama sekali (barisnya belum lahir)
- sudah membuka, belum mengunggah apa pun
- baru sebagian — kurang video atau foto

Outlet yang sudah lengkap **tidak disebut**: daftar yang memuat yang sudah
beres memaksa orang membacanya untuk tahu siapa yang belum.

### Urutan trigger: klaim komentar yang diuji, bukan dipercaya

Komentar di 0164 mengklaim `trg_notify_konten_berkas` berjalan **sebelum**
`trg_tandai_tugas_disetor` karena Postgres mengurutkan trigger AFTER menurut
nama. Konsekuensinya: saat notifikasi berjalan, status tugasnya masih `belum` —
jadi pesannya tidak boleh dibangun dari status di dalam trigger.

Tes §3 membuktikannya dengan mencatat status yang terbaca **di dalam** trigger.
Kalau klaim itu salah, orang berikutnya akan membangun sesuatu di atasnya —
dan komentar yang melebih-lebihkan sebuah penjaga membuat orang berikutnya
mempercayai penjaga yang tidak ada.

### Dua sabotase yang lolos — keduanya bentuk yang sudah saya catat sendiri

| Sabotase | Kenapa auditnya hijau |
|---|---|
| trigger diberi `when (false)` | `after insert on konten_berkas` tetap utuh — terdaftar ≠ menyala |
| `Deno.env.get('CRON_SECRET')` diganti nama | baris penjaganya masih memuat teks "CRON_SECRET" |

Keduanya persis bentuk yang sudah diperbaiki beberapa jam sebelumnya di trigger
sampah 0163 dan di `purge-konten` — dan saya tetap menuliskan versi longgarnya
di berkas yang baru. Pelajaran yang dicatat di satu tempat tidak otomatis ikut
ke tempat berikutnya; yang menangkapnya tetap harness-nya, bukan ingatan.

- [x] **Notifikasi Telegram setoran konten** (`0164`) — 20 tes PGlite, 65 sabotase

---

## Saringan nama & ekspor berfoto (lima perubahan)

> *"tambahkan satu tab lagi … sisa cuti semua staff / filter nama staff dan filter tanggal / semua filter di modul presensi berikan filter nama, termasuk di nbm / cash ledger export excel dan pdf beserta kolom foto nota / tab nota terima tambahkan sheet per nota"*

### Satu bentuk kegagalan, lima tempat

Kelimanya menghasilkan **berkas atau layar yang isinya tidak sama dengan yang
dikira orang** — dan empat dari lima berkasnya dikirim ke orang lain (akuntan,
grup WhatsApp, lampiran tagihan). Kegagalannya karena itu tidak terlihat di
komputer yang membuatnya.

| Yang dijaga | Kalau tidak |
|---|---|
| Saringan nama diterapkan **sebelum** `lastRecords` | layar 1 orang, PDF 40 orang |
| Saringan masuk **judul** rekap NBM | rekap upah satu orang terbaca sebagai rekap seluruh outlet yang kehilangan orang |
| Unduhan kas memakai `rows`, bukan `semuaBaris` | berkas memuat baris yang tidak terlihat saat tombolnya ditekan |
| Nominal hanya di baris **pertama** tiap nota | kolom bernama "Nominal" berisi angka di tiap baris — dan kolom seperti itu **pasti** dijumlahkan orang |
| Nama sheet dibersihkan dari `: \ / ? * [ ]` | `INV/2026/09` membuat Excel menolak **seluruh berkasnya**, tanpa menyebut sheet mana |
| Batas 60 nota **menolak** | memotong diam-diam di nota ke-60 = separuh tagihan tidak tercocokkan |

### Tiga keadaan jatah cuti yang tidak boleh dilebur

`sisa` bernilai `null` untuk **dua** keadaan yang berbeda, dan layar yang hanya
membaca `sisa` menampilkan keduanya sama:

- **belum diberi** — staff belum didaftarkan di jenis cuti itu (admin lupa)
- **tanpa batas** — sudah didaftarkan, jatahnya sengaja belum dibatasi

Ditambah yang ketiga: jenis cuti yang memang **tidak memotong jatah**, di mana
"sisa" tidak punya arti sama sekali. Kalau ketiganya jadi satu angka, cuti
sakit terbaca "habis" dan staff ditolak mengajukan cuti yang belum dibatasi
siapa pun.

`Number(null)` adalah **0**, dan 0 hari adalah jatah yang sah — jadi null
diperiksa **sebelum** dikonversi, bukan sesudah. Jebakan yang sama sudah
menggigit dua kali di repo ini, dan tetap perlu dituliskan lagi di sini.

### Pengajuan tertunda dilaporkan terpisah, tidak dijumlahkan

Admin yang melihat "sisa 3" lalu menyetujui dua pengajuan tertunda @2 hari akan
membuat sisanya minus. Menambahkannya diam-diam ke `terpakai` memperbaiki itu —
tapi menghasilkan **sisa yang berbeda dari yang dilihat staff di aplikasinya
sendiri**, dan pertanyaan itu tidak bisa dijawab siapa pun. Jadi tertunda
ditampilkan sebagai `+n menunggu` di bawah angkanya.

### Rentang cuti memakai persinggungan, bukan "mulai di dalam rentang"

Cuti 28 Sep – 3 Okt **tidak mulai** di bulan Oktober. Dengan
`start_date >= dari`, ia hilang dari daftar Oktober — dan admin yang menyusun
shift Oktober melihat daftar bersih lalu menugaskan orang yang sedang cuti.
Syaratnya: `start_date <= sampai` **dan** `end_date >= dari`.

### `cash_entries` tidak punya daftar barang

Kaitan ke nota hanya ada dari arah sebaliknya: `goods_receipts.payment_entry_id`
menunjuk entri kas yang **membayar** nota itu. Jadi entri kas terbagi dua, dan
keduanya tetap terlihat — entri bernota dibentangkan jadi satu baris per barang,
entri lain (biaya, gaji, NBM) tetap satu baris berkolom barang kosong.

Yang kedua ikut dengan sengaja: menyaringnya keluar membuat total laporan tidak
pernah sama dengan saldo di layar Mutasi Kas, dan **laporan yang totalnya
berbeda tanpa penjelasan selalu disangka salah hitung, bukan disangka saringan.**

Nota yang ditunjuk `penyesuaian_nota` **tidak** dibentangkan — itu entri
koreksi, bukan pembayaran, dan membentangkannya membuat daftar barang yang sama
muncul dua kali.

### "Tepat satu kolom foto" yang tidak pernah benar

JSDoc `exportTableXLSXFoto` menyatakan hanya satu kolom boleh `foto: true`.
Perulangannya sebenarnya sudah memperlakukan tiap kolom foto sendiri-sendiri
sejak awal; yang mengunci cuma perhitungan tinggi baris, yang memakai
`findIndex` — **kolom foto kedua akan tergambar dengan benar tapi barisnya
terlalu pendek.** Gagal diam-diam, bukan menolak. Batasannya dicabut, bukan
"didokumentasikan ulang".

### Empat sabotase yang lolos — dua salah audit, dua salah sabotase

| Lolos | Sebab sebenarnya |
|---|---|
| `ambilSemua` dicabut dari `leave_requests` | audit mencari kata `ambilSemua` se-blok, dan menemukan milik `leave_entitlements` |
| `?? 'GAGAL'` dicabut di `siapkanLaporanKas` | audit mencarinya se-berkas, dan menemukan milik `unduhKasExcel` |
| `lastRecords = [...records]` | **sabotasenya** yang salah — menyalin array yang sudah disaring tidak mengubah apa pun |
| `const records` → `const recordsX` | **sabotasenya** yang salah — itu ReferenceError, bukan kerusakan yang sedang dijaga |

Dua yang pertama diperbaiki di auditnya; dua yang terakhir diganti dengan
sabotase yang benar-benar merusak, dan alasannya dicatat di harness-nya. *Yang
lolos karena auditnya longgar dan yang lolos karena sabotasenya tumpul terlihat
sama di layar, dan artinya berlawanan.*

Auditnya sendiri juga sempat **tidak bisa dimuat sama sekali**: polanya memuat
`/` dan `[`, yang di dalam regex literal butuh escape berlapis. Audit yang gagal
dijalankan tidak menjaga apa pun — dan hijaunya tidak akan pernah terlihat
mencurigakan.

### Satu merah lama yang dibereskan sekalian

`test-cuti-jadwal` merah sejak `0160` menambahkan keadaan ketiga `tugasLuar` ke
ringkasan baris jadwal; harapannya tidak ikut diperbarui. Kodenya benar, tesnya
yang basi. Dibetulkan karena **merah yang dibiarkan mengajari orang mengabaikan
merah, termasuk yang sungguhan.**

- [x] **Tab Sisa Cuti + saringan nama/tanggal + ekspor berfoto** — 58 tes murni, 45 sabotase

---

## Surat Jalan yang sudah diterima kini bisa direvisi (`0165`)

> *"cek di modul pengiriman, apakah SJ yang statusnya sudah diterima oleh outlet masih bisa diedit atau tidak? jika tidak bisa buat bisa, karena ada beberapa case membutuhkan ubah ini"*

### Jawaban pemeriksaannya: tidak bisa, oleh siapa pun

| Jalur | Setelah `received` |
|---|---|
| `ubah_draft_kiriman` | ❌ `boleh_kelola_draft` mensyaratkan `status = 'draft'` — bahkan yang baru *dikirim* pun sudah tidak bisa |
| `simpan_cek_kiriman` | ❌ *"Kiriman ini sudah diproses, hasil cek tidak bisa diubah lagi."* |
| `receive_dispatch` | ❌ hanya menerima `status = 'sent'` |
| `batalkan_kiriman` | ❌ menolak eksplisit |

Begitu outlet menekan Terima, SJ-nya beku permanen — dan yang terjadi di
lapangan adalah orang membuat SJ tandingan atau membiarkan angkanya salah.
Keduanya lebih buruk daripada revisi yang berjejak.

### Satu hal yang saya kira sebaliknya, dan tidak jadi kaprah karena ditanya

Pemiliknya bertanya balik: *"bukankah bila belum diterima oleh outlet maka stok
di CK tidak berkurang, walaupun statusnya dalam pengiriman?"*

Diperiksa, dan **benar**:

- `kirim_draft_kiriman` tidak menulis satu pun `stock_movements`
- `create_dispatch` — jalur lama yang memang memotong saat kirim — sudah tidak
  dipanggil kode mana pun di `js/`
- seluruh gerakan stok ditulis `receive_dispatch`: `transfer_out` −`sent_qty`
  di CK, `transfer_in` +`dicek_qty` di outlet

Itu yang menentukan seluruh bentuk `0165`:

| Yang diubah | Stok CK | Stok outlet |
|---|---|---|
| Jumlah **diterima** | tidak tersentuh — `transfer_out` memakai `sent_qty` yang tidak ikut berubah | dikoreksi |
| **Tambah barang** | berkurang `sent_qty` | bertambah `received_qty` |

Kalau bedanya dilebur jadi "pokoknya koreksi stok", penambahan barang akan
memotong stok CK dua kali atau tidak sama sekali — **tanpa galat di mana pun.**
Yang membacanya baru tahu saat opname berikutnya.

### Koreksi ditulis, bukan menimpa

Gerakan lama tidak disentuh; selisihnya ditulis sebagai `stock_movements` baru
yang menunjuk SJ yang sama. Polanya sama dengan revisi opname (`0155`): stok
sekarang jadi benar **dan** riwayat "apa yang terjadi hari itu" tetap utuh.
Menimpa gerakan lama membuat laporan periode lampau berubah sendiri
berbulan-bulan sesudah ditutup.

### Nama pelaku disimpan, bukan dicari belakangan — dan tesnya yang menemukan

Jejak revisi awalnya hanya menyimpan `by` (uuid). Tes PGlite yang menghapus
baris `user_profiles` membuat asersi header gagal: `direvisi_by`
ber-`on delete set null`, jadi penunjuknya **menguap**, dan header SJ berbunyi
"pernah direvisi, entah oleh siapa".

Jadi `by_nama` dan `direvisi_by_nama` ditulis **saat perubahan terjadi**. Nama
saat itu memang yang benar untuk catatan pertanggungjawaban, bukan nama hari
ini — dan jejaknya selamat dari staff yang keluar. Efek sampingnya: dialog
tidak perlu peta nama sama sekali, jadi satu parameter hilang.

### Dua temuan dari harness-nya sendiri

**Tes yang salah, bukan kodenya.** Helper saldo stok menjumlah *seluruh* SJ,
bukan satu SJ — hijau selama baru ada satu dokumen, merah begitu dokumen kedua
memakai barang yang sama di outlet yang sama. Kesalahannya menunjuk hal yang
benar: **angka stok tidak pernah milik satu dokumen.**

**Satu sabotase lolos, dan auditnya benar.** Mencabut penjaga
`status <> 'received'` tidak membuat satu tes pun merah — karena cabang draft
dan sent sudah menangkapnya lebih dulu, jadi penjaga itu **hanya** menjaga SJ
yang dibatalkan, dan tesnya tidak pernah mencoba keadaan itu. Lubang tesnya,
bukan sabotase yang tumpul.

### Lubang audit keempat dari sebab yang sama

`audit-nama-tak-dikenal` menandai `onSelesai()` sebagai nama tak dikenal. Pola
parameternya memakai `[^()]`, jadi ia berhenti pada `(` pertama **di dalam**
daftar parameter — `namaUser = new Map()` memutusnya, dan `onSelesai` yang
berdiri sesudahnya tidak pernah tercatat. Tambalan yang ada hanya menangkap
parameter *bernilai bawaan*.

Komentarnya sendiri sudah mencatat tiga temuan palsu dari sebab ini. Yang
keempat menutupnya: satu lapis kurung bersarang kini diizinkan — lalu diuji
dengan memasang pemanggilan palsu untuk memastikan ia belum jadi longgar
sampai berhenti menjaga.

- [x] **Revisi SJ yang sudah diterima** (`0165`) — 64 tes PGlite, 35 tes murni, 29 sabotase

---

## Laporan Laba Rugi Outlet — dan satu bug yang ditemukan sambil mencarinya

> *"laporan ini berisi barang masuk ke outlet melalui CK, dan beli bahan sendiri, lalu hasil opname dengan value, serta penjualan dengan value, satu lagi pengeluaran outlet selain bahan … keempat unsur ini ditampilkan detailnya lalu dibandingkan"*

### Namanya

Yang digambarkan adalah **Laba Rugi Outlet** — di akuntansi restoran: *outlet
P&L dengan rekonsiliasi stok*. Keempat unsurnya persis bagian-bagian satu
rumus:

```
Penjualan
− HPP  = stok awal + barang masuk (CK + supplier) − stok akhir
= Laba kotor
− Biaya operasional selain bahan
= Laba bersih outlet
```

### Yang sudah ada, dan yang kurang

| Laporan lama | Isinya | Yang kurang |
|---|---|---|
| **Laba Kotor** | omzet − HPP dari **resep** (teoretis) | tidak menyentuh barang masuk nyata, tidak ada biaya operasional |
| **COGS** | stok awal + pembelian − stok akhir | tidak menghitung kiriman CK, tidak ada penjualan, tidak ada biaya |

Tidak ada yang menggabungkan keempatnya, dan tidak ada yang menampilkan
rinciannya.

### Bug yang ditemukan saat memeriksa: COGS tidak menghitung kiriman CK

`buildCogs` mengambil "pembelian" dari view `nota_ringkas`. Definisinya
diperiksa: isinya **murni `goods_receipts`** — nota supplier saja. Sementara
stok awal & akhirnya dari `saldo_stok_pada`, yang menjumlahkan **seluruh**
`stock_movements`, termasuk `transfer_in` dari CK.

Barangnya menaikkan stok akhir tapi tidak pernah masuk sisi barang masuk:

```
stok awal 100 · kiriman CK 50 · beli supplier 30 · terpakai 60
stok akhir = 120

COGS seharusnya           : 60
COGS yang tercetak selama ini: 100 + 30 − 120 = 10
```

Outlet yang belanja sendiri saja tidak terkena; yang dipasok CK terkena telak —
dan itu sebagian besar outlet. **Tidak ada galat di mana pun**, angkanya
tercetak rapi, dan arah kesalahannya membuat biaya terlihat kecil — yaitu arah
yang paling tidak akan dipertanyakan siapa pun.

Diperbaiki, dan laporannya sekarang memuat kalimat bahwa **angkanya berubah**
beserta sebabnya. Rekap yang terlanjur dicetak memuat angka yang lama, dan
tanpa kalimat itu orang yang membandingkannya akan mengira salah satunya rusak.

### Tanggal terima, bukan tanggal kirim

Gerakan stok kiriman ditulis `receive_dispatch` **saat diterima**. Kiriman yang
berangkat 31 Agustus dan diterima 1 September menaikkan stok September —
menghitungnya di Agustus membuat **dua bulan salah sekaligus**, dan selisihnya
tidak akan pernah bisa dijelaskan.

### Yang dijaga di laporan barunya

| Keputusan | Kalau tidak |
|---|---|
| CK & supplier **tidak dilebur** | "belanja terlalu besar" ditindaklanjuti dengan memeriksa nota, "kiriman terlalu besar" dengan memeriksa order — satu angka tidak memberitahu ke mana melihat |
| HPP minus **dilaporkan apa adanya** + ditandai | stok akhir > awal + masuk berarti ada barang tanpa dokumen; dipotong ke nol, tandanya hilang dan angkanya terbaca sebagai untung luar biasa |
| Food cost `null` saat omzet nol | `Infinity%` dan `0%` sama-sama berbohong, dan dua-duanya tercetak rapi |
| Bahan tanpa HPP dihitung **terpisah** | dianggap nol membuat HPP kecil dan laba besar — arah yang tidak akan dipertanyakan |
| Nota dibatalkan & kas dicoret **tidak ikut** | barang yang sudah ditarik menaikkan HPP; biaya berbeda dari layar Kas |
| `untuk_nota` wajib ikut terambil | tanpa kolomnya, `untukBahan()` membaca `undefined` dan **seluruh** pembayaran nota terhitung dua kali — sekali sebagai barang masuk, sekali sebagai biaya |

Rincian per dokumen & rekap per bahan hanya digambar saat **satu outlet
dipilih**; di tingkat BU laporannya satu baris per outlet supaya bisa
dibandingkan. Enam outlet berincian penuh menghasilkan belasan halaman yang
tidak dibaca siapa pun.

### Kerangka laporan belajar satu hal baru

Halaman Laporan tetap tidak tahu isi laporan apa pun — yang ditambahkan cuma
kemampuan menggambar tabel **susulan** di bawah tabel utama, untuk laporan yang
memang punya rincian. Di Excel tiap bagian jadi **sheet sendiri**: menumpuknya
di satu sheet membuat kolom yang berbeda bertabrakan, dan `SUM` kolomnya jadi
campuran dua hal.

### Dan satu lagi yang ketahuan dari berkas Excel sungguhan

Laporan pertama yang diunduh memperlihatkan **food cost Central Kitchen
884,7%**. Bukan karena CK boros: laporannya **tidak punya unsur "barang
keluar" sama sekali**, jadi barang yang CK *kirim* terhitung sebagai barang
yang CK *pakai*.

```
CK awal 100, kirim 60, akhir 40   -> HPP 60, padahal CK tidak memakai apa pun
Outlet awal 0, masuk 60, akhir 10 -> HPP 50 (benar)
TOTAL BU                          -> 110, padahal grup cuma memakai 50
```

Kiriman internal terhitung **dua kali** di tingkat BU — sekali sebagai barang
yang hilang dari CK, sekali lagi lewat outlet penerimanya. Pada angka nyata
sesi ini, TOTAL HPP melebihi seharusnya sebesar **16.238.990**, persis nilai
kiriman internalnya.

Rumusnya sekarang `awal + masuk − keluar − akhir`, dan perbaikan yang sama
dipasang di laporan COGS.

**Keluar dinilai dari qty DITERIMA, bukan qty dikirim** — dan bedanya
menentukan ke mana susut perjalanan jatuh:

| kirim 60, diterima 50 | HPP pengirim | akibatnya |
|---|---|---|
| keluar = 60 | `100 − 40 − 60 = 0` | susut 10 **lenyap** dari laporan |
| keluar = 50 | `100 − 40 − 50 = 10` | susut jadi beban pengirim ✓ |

Satu hal teknis yang mudah salah: baris kiriman **tidak boleh disaring per
outlet di server**, karena satu baris yang sama adalah "masuk" bagi tujuannya
dan "keluar" bagi asalnya. Menyaringnya di server membuang sisi yang satunya,
dan outlet yang dipilih kehilangan sisi keluarnya.

- [x] **Laporan Laba Rugi Outlet + dua perbaikan COGS** — 40 tes murni, 35 sabotase

## Inventaris aset: master per BU, kerusakan, dan transfer (0168–0174)

Permintaannya sederhana: *"semua outlet yang tergabung dalam satu BU
mempunyai inventaris asset yang sama, yang membedakan hanya stock nya saja."*
Bentuk lamanya tidak bisa menampungnya — satu baris `assets` adalah satu
barang **di satu outlet**, jadi "Kursi Bar" di Serpong dan di Sentul adalah
dua barang yang tidak saling tahu, dan tidak ada tempat untuk menaruh kode
yang sama.

`0168` memecahnya jadi dua: `asset_items` (daftar barang **per BU**, berkode
otomatis `B001`/`K001` dari prefix kategori) dan `asset_stock` (jumlah **per
outlet**). `asset_stock.id` **mewarisi `assets.id` yang lama**, supaya setiap
foto yang sudah terunggah tetap ketemu — path-nya mengandung id itu.

### "Belum didata" bukan "0"

Outlet yang belum pernah menghitung barangnya **tidak punya baris**
`asset_stock`. Menyamakannya dengan nol menghilangkan satu-satunya tanda
bahwa belum ada yang melihat ke sana. Ini juga yang membuat template impor
menulis **sel kosong**, bukan `0`: template yang menulis nol untuk ratusan
barang yang belum dihitung akan, begitu diunggah kembali tanpa diubah,
menyatakan dengan percaya diri bahwa outlet itu tidak punya apa-apa.

### Kodenya tidak bisa diedit, kategorinya wajib

Kode dibuat `kode_aset_berikutnya()` yang mengunci baris prefix-nya
(`for update`) sebelum menaikkan nomor. Saat prefix bentrok, cadangannya
menambah **huruf** (`XA`, `XB`), bukan angka: `"X2" + "007"` tidak bisa dibaca
kembali — `X2007` bisa berarti dua hal, dan setiap pembaca harus menebak.

Kode **unik per BU**, jadi dua BU boleh sama-sama punya `B001`. Itu bukan bug;
tes pertama yang saya tulis justru salah karena menuntut sebaliknya.

### Foto acuan: Serpong memotret, Sentul melihat

`0171` membuat `asset_items.photo_path` sebagai **penunjuk** ke foto outlet
yang mendata lebih dulu — supaya outlet yang belum mendata mengenali barangnya
dari gambar, bukan cuma nama. Begitu outlet itu mengunggah fotonya sendiri,
foto itulah yang dipakai; foto Serpong tetap foto Serpong.

Bagian yang menuntut kehati-hatian: penunjuk bisa menggantung. Foto yang
terhapus akan menjadi tautan yang selalu gagal dibuka, dan di layar itu
**terbaca sama dengan "belum difoto"**. Trigger `segarkan_foto_item_aset`
berjalan juga pada DELETE, dan mengosongkan penunjuknya.

### Hapus item: cascade menghancurkan riwayat yang seharusnya mencatatnya

`asset_log` awalnya ber-FK `on delete cascade`. Artinya menghapus satu item
menghapus **persis catatan tentang penghapusan itu**. FK-nya diganti
`set null`, identitasnya disimpan sebagai teks (`item_kode`, `item_nama`,
`oleh_nama`), dan pencatatannya dipindah ke trigger BEFORE DELETE — supaya
`delete from asset_items` langsung pun tetap berjejak. Alasannya dibawa lewat
`current_setting('app.alasan_hapus_aset', true)`.

Satu jebakan lanjutannya: cascade menyalakan trigger anak **sesudah baris
induknya hilang**, jadi trigger yang menulis acuan ke induk itu gagal.
`hapus_item_aset` menghapus stok lebih dulu, dan triggernya menerima induk
yang sudah tidak ada.

### Transfer aset: tidak ada langkah terima (0173)

Diminta begitu — *"dikirim saja, stock otomatis bertambah atau berkurang."*
Stok berpindah pada detik Kirim ditekan, dan itu membuat layarnya lebih
berbahaya daripada kelihatannya: **tidak ada siapa pun di seberang yang akan
menghitung ulang dan menolak**. Karena itu ringkasan sebelum kirim menyebut
angkanya satu per satu, dan surat jalannya menyatakan terang-terangan
*"Stok sudah otomatis berpindah. Tidak perlu konfirmasi terima."* — tanpa itu,
yang menerimanya mencari tombol yang tidak pernah ada.

Tujuan **"lain-lain"** (di luar semua outlet) ditulis dengan penanda
`(di luar outlet)`. Menuliskannya seperti outlet biasa membuat orang mencari
barangnya di outlet, bukan menagihnya ke pihak yang meminjam.

### Revisi surat jalan: balikkan seluruhnya, lalu terapkan yang baru (0174)

Batal + kirim ulang menghasilkan **dua** surat jalan untuk satu perjalanan,
dan rekap "berapa yang pindah bulan ini" ikut menggelembung. Jadi revisi
memakai nomor yang sama.

Implementasinya **bukan** menambal selisih baris per baris. Menghitung delta
terdengar lebih hemat, tapi ia harus menangani baris hilang, baris bertambah,
jumlah naik, jumlah turun, **dan** outlet tujuan berpindah — lima kasus
bersilangan, masing-masing dengan penjaganya sendiri. Membalikkan dulu lalu
menerapkan ulang memakai dua jalur yang sudah ada dan sudah diuji; satu-satunya
hal baru yang perlu dipercaya adalah urutannya.

Tiga hal yang urutannya menentukan benar-salahnya, dan ketiganya dijaga
`tools/audit-revisi-transfer.cjs`:

1. **Seluruh pembalikan diperiksa dulu, sebelum satu pun stok bergerak.**
   Kalau barang ketiga sudah terpakai di outlet tujuan, revisinya harus gagal
   **utuh**. Membalikkan dua yang pertama lalu berhenti meninggalkan surat
   jalan yang isinya tidak cocok dengan stok outlet mana pun.
2. **Baris SJ dihapus sesudah stoknya dibalikkan.** Dibalik urutannya, jumlah
   lamanya hilang lebih dulu dan tidak ada lagi yang bisa dikembalikan.
3. **`revisi_ke` naik setiap kali.** Versi lama sudah beredar di WhatsApp dan
   tidak bisa ditarik; tanpa penanda, dua pesan berisi angka berbeda dengan
   **nomor yang sama** beredar berdampingan, dan yang membacanya tidak punya
   cara tahu mana yang berlaku. Penandanya dicetak di baris nomor SJ — di WA
   maupun di subjudul PDF, karena PDF-nya disusun di layar, bukan di modul
   pesan, jadi kertas di tangan supir bisa kehilangan penandanya sendirian.

### Batas jumlah di layar Revisi bukan stok outlet asal

Barang yang ada di surat jalan ini **sudah keluar** dari outlet asal. Memakai
stok asal saja sebagai batas membuat revisi yang hanya **menurunkan** jumlah
pun ditolak dengan *"tercatat cuma 0"* — padahal barangnya ada, hanya tercatat
di surat jalan yang sedang direvisi. Batasnya: sisa di outlet asal **ditambah**
yang sudah dibawa SJ ini. Asumsi itu diuji di sisi database juga
(`test-migrasi-0173` §8), supaya layar dan RPC tidak berselisih diam-diam.

Dan kotak jumlahnya **dibuka terisi**. Database membalikkan seluruh kiriman
lalu menerapkan daftar yang dikirim layar; kotak kosong berarti admin yang
cuma membetulkan satu baris mengirim daftar berisi satu baris — dan sisanya
terhapus dari surat jalan tanpa satu pun peringatan.

Dua dari 20 sabotase **lolos pada percobaan pertama**, keduanya karena
auditnya yang longgar, bukan karena sabotasenya lemah:
`direvisi_by_nama` dicabut masih tertutupi regex `direvisi_by\s*=`, dan
`p_alasan` yang dihilangkan dari `ubahTransferAset` masih ketemu di tempat
lain pada berkas yang sama (RPC kerusakan aset memakai nama argumen itu juga).
Auditnya sekarang memotong blok fungsinya dulu sebelum memeriksa argumen —
pemeriksa yang mencari pola di seluruh berkas berhenti menjaga tanpa satu pun
tanda.

- [x] **Master aset per BU + kode otomatis** (`0168`–`0169`) — 54 tes PGlite, 64 tes murni
- [x] **Catat rusak + riwayat perubahan + foto acuan + hapus item** (`0170`–`0172`) — 85 tes PGlite
- [x] **Transfer aset antar BU/outlet + revisi & batalkan surat jalan** (`0173`–`0174`) — 77 tes PGlite, 48 tes murni, 20 sabotase

### Memilih barang: foto dan satu kotak cari

Bentuk pertama dialog "Barang yang dikirim" adalah deretan kotak angka, satu
untuk tiap barang di outlet, tanpa gambar dan tanpa pencarian. Dengan 11 barang
itu masih terbaca. Dengan 80 ia jadi gulungan panjang berisi nama yang
mirip-mirip — **"Gelas Cocktail"** dan **"Gelas Coctail kaki pendek"**
berselang empat baris — dan yang mengisinya sedang berdiri di dekat barangnya,
terburu-buru.

Salah ketik satu baris di situ tidak menghasilkan galat. Ia menghasilkan barang
yang **berpindah**, tanpa penerima yang menghitung ulang dan menolak.

Tiga hal ditambahkan, ketiganya untuk sebab yang sama:

| | kenapa |
|---|---|
| foto 60px, diketuk jadi penuh | barangnya dikenali dari rupanya, bukan dari nama yang mirip |
| **satu** kotak cari | nama, kode, kategori, dan catatan sekaligus — yang mencari tidak tahu lebih dulu kata itu ada di bagian mana |
| baris "Dipilih: N jenis · M unit" | selalu di tempat yang sama, juga saat masih nol |

Layar utama Inventaris Aset punya empat saringan terpisah karena di sana orang
sedang **menelusuri**. Di dialog ini ia sedang **mencari satu barang** yang
sudah ada di kepalanya; empat kotak memaksanya menebak kotak mana dulu.

Kata pencariannya dipecah per kata dan digabung dengan **DAN**: `"gelas pendek"`
harus menemukan *"Gelas Coctail kaki pendek"*. Dicocokkan utuh, ia tidak ketemu
— dan orangnya akan menyimpulkan barangnya belum terdaftar, lalu mendaftarkan
kembar dengan nama versinya sendiri. Itu persis asal-usul satu barang bernama
tiga macam di tiga outlet. Digabung dengan **ATAU**, daftarnya nyaris tidak
menyusut, yang sama saja dengan tidak menyaring.

**Dua hal yang sudah pernah menggigit di layar lain, dan dijaga di sini:**

1. **Jumlahnya hidup di `Map`, bukan di kotak input.** Daftarnya digambar ulang
   tiap kali kata pencariannya berubah, dan kotak yang hidup di DOM ikut hilang.
   Mencari "botol" sesudah mengisi "gelas" akan menghapus angka gelas tanpa satu
   pun tanda — bentuk kegagalan yang sama persis dengan centang yang terlepas
   saat saringan berganti di layar pemindahan aset.
2. **Yang sudah diisi tidak pernah tersaring keluar.** Ia tetap di daftar walau
   tidak cocok dengan kata pencarian, dan tetap bisa dinolkan kembali. Pilihan
   yang menghilang dari layar akan dibaca sebagai pilihan yang batal.

Fotonya memakai jalur yang sama dengan layar utama: tautan thumbnail dibuat
**sekali untuk semua** (satu permintaan per baris membuat 80 permintaan
berbarengan dan sebagian tertolak — daftarnya lalu tampak "sebagian fotonya
rusak" padahal cuma kena antrean), tautan ukuran penuh dibuat **saat diketuk**,
dan foto acuan dari outlet lain tetap bergaris putus-putus dengan keterangan
*"foto outlet lain"*. Menyamarkannya sebagai milik sendiri membuat orang
memakainya sebagai bukti kondisi barang di outlet ini — padahal ia memotret
barang di gudang lain.

Dialog Kirim dan dialog Revisi memakai **satu** pemilih yang sama. Dua dialog
terpisah berarti foto, pencarian, dan penjaga di atas harus benar dua kali —
dan yang kedua biasanya tertinggal diam-diam; auditnya menghitung bahwa
keduanya memang memanggil pemilih yang sama.

- [x] **Pemilih barang berfoto + pencarian di Transfer Aset** — 31 tes murni, 30 sabotase

## Empat audit merah yang lama — dan apa yang ternyata ada di baliknya

Keempatnya merah sudah lama dan tidak pernah ditangani. Dikerjakan sekaligus
hari ini, dan yang menarik: **dua di antaranya ternyata temuan palsu, dan
justru itu yang paling berbahaya** — pemeriksa yang salah menuduh akan
dimatikan orang, dan pemeriksa yang salah mengarah bisa diam di tempat yang
benar-benar rusak.

### 1. `ambil-terpotong` — nota terkait entri kas

`notaTerkaitEntriKas()` membaca `goods_receipts` tanpa paginasi. Untuk jalur
`id` memang tidak mungkin lebih dari 100 baris; untuk `payment_entry_id`
**tidak** — satu entri kas bisa melunasi banyak nota, jadi 100 entri bisa
menarik jauh lebih banyak. Lewat ~1.000, PostgREST memotongnya tanpa galat,
dan nota yang terpotong cuma jadi nomor yang tidak bisa diketuk. Sekarang lewat
`ambilSemua()`, dan kegagalannya tetap tidak mematikan riwayat kas.

### 2. `html-escape` — temuan palsu, lalu masalah yang sebenarnya

Yang dituduh adalah `${ketHtml(r.notes, …)}`, dan `ketHtml` memang sudah
meng-escape seluruh isinya. Tapi memperbaiki auditnya dengan "fungsi
berakhiran `Html` boleh lewat" adalah lubang selebar apa pun yang mau lewat.

Jadi pengecualiannya disebut satu per satu, terbatas pada berkas tempat
fungsinya dipakai, dan **menuntut tesnya ada**. Itu karena audit berbasis pola
TIDAK BISA membuktikan sebuah fungsi meng-escape keluarannya: `esc(b.teks)`
yang berubah jadi `b.teks` di tengah rantai `map().join()` tidak terlihat beda
bagi regex mana pun. Yang membuktikannya `test-keterangan-nota-html.mjs` —
keterangan bermuatan markup dimasukkan, keluarannya diperiksa.

Yang ketahuan sambil jalan: **`ketHtml` ditulis dua kali**, identik, di Staff
App dan Admin Portal. Keterangan kas adalah teks yang diketik orang; salinan
yang lupa meng-escape tidak terlihat rusak sama sekali sampai ada yang menulis
`<`. Sekarang satu modul, `keterangan-nota-html.js`.

Aturan intinya juga diperketat: dulu ia memeriksa seluruh **baris** — asal ada
kata `esc(` di mana pun, barisnya lolos, termasuk baris yang memuat dua
interpolasi dan hanya satu yang dibungkus. Hari ini kebetulan tidak ada baris
seperti itu; yang berbahaya adalah auditnya tetap hijau pada hari pertama ada.

### 3. `fk-pelaku` — temuan palsu yang arah kebalikannya mahal

Auditnya melaporkan embed presensi sebagai milik `exit_task_otp_codes`.
Sebabnya: ia menentukan tabel asal dengan mengambil `.from()` **terdekat
sebelum** embed — dan embed itu hidup di konstanta yang ditulis di atas
fungsinya, jadi `.from()` terdekat adalah milik fungsi lain ratusan baris di
atas.

Temuan palsunya menjengkelkan. Kebalikannya yang mahal: embed yang
**benar-benar** rusak bisa ditimpakan ke tabel lain yang kebetulan punya FK
yang pas, dan auditnya diam. Sekarang tabel asalnya ditelusuri — rantai yang
sama, konstanta yang dipakai di `.select()`, atau konstanta yang dioper ke
pembungkus lokal — dan yang **tidak bisa dipastikan dilaporkan**, bukan
dilewati diam-diam.

Satu jebakan di tengah jalan: batas "rantai yang sama" memakai `;`, dan
komentar di repo ini penuh kalimat ber-titik-koma (*"Kodenya tidak berubah;
skemanya yang berubah."*). Titik koma di dalam komentar memotong rantainya.
Komentarnya dibuang dulu dengan `tanpaKomentar` (yang mengganti komentar
dengan spasi, jadi nomor barisnya tetap).

Hasilnya: 56 embed diperiksa terhadap 295 FK, semuanya benar.

### 4. `outlet-tulis` — dua layar, dan satu alasan pengecualian yang basi

`dispatch.admin.page.js` memang hanya membaca: dropdown outletnya saringan,
satu-satunya aksinya membuka & mencetak surat jalan. Didaftarkan beserta
alasannya.

`waste.admin.js` **menulis** — Edit Purpose — dan hanya dijaga `is_bu_admin()`
di dalam RPC-nya. Penolakannya bahkan bukan galat, melainkan `0 baris berubah`:
admin outlet membuka dialog, memilih Purpose, menekan Simpan, dan mendapat
"tidak ada yang berubah" tanpa pernah tahu bahwa ia memang tidak berhak.
Tombolnya sekarang digambar **mati dengan sebabnya**, dijaga `sayaAdminBu()`.

Lalu auditnya disuruh membuktikan klaimnya sendiri: tiap pengecualian yang
mengaku "hanya membaca" ditelusuri satu tingkat — fungsi yang diimpornya
dibuka, dan kalau badannya menulis, klaimnya gugur. Dua klaim langsung rontok:

| layar | klaimnya | kenyataannya |
|---|---|---|
| `sales.admin.page.js` | "Laporan penjualan — hanya menampilkan" | mengimpor `ubahPenjualan()`; tombol Ubah/Hapus digambar untuk semua orang padahal koreksi tanggal lampau wewenang Admin BU |
| `nbm-report.admin.page.js` | "cuma untuk memetakan id → nama" | dropdown **tujuan** koreksi outlet basis diisi daftar "boleh dilihat", padahal RPC-nya menolak dengan `is_admin_of_outlet()` atas outlet tujuan |

Keduanya diperbaiki di kodenya, bukan di daftar pengecualiannya.

`.rpc()` sendiri **tidak** dianggap menulis: sebagian besar bacaan di repo ini
juga lewat RPC karena perlu `security definer`. Yang menentukan isi fungsinya
di migration — kalau badannya memuat insert/update/delete, ia menulis.

Dan satu lubang lagi yang baru ketahuan dari sabotasenya sendiri: auditnya
mencari **nama** penjaga, bukan **panggilan**-nya. Jadi `const boleh = true;`
tetap lolos selama baris `import { sayaAdminBu }` dibiarkan di atas. Tiga dari
empat sabotase lolos sebelum tanda kurungnya ditambahkan.

- [x] **Empat audit merah lama diselesaikan** — 100 audit hijau, 3 harness sabotase baru (15 sabotase), 23 tes murni baru

## Kolom Saldo di riwayat kas (0175)

Diminta: kolom saldo rupiah di Cash Ledger, Staff App maupun Admin Portal,
*"untuk memudahkan membaca history dan trackingnya"*. Saldonya **per kantong**
— itu yang dicocokkan dengan uang fisik di laci.

### Kenapa dihitung di database, bukan dijumlahkan di layar

Menjumlahkan baris yang sedang tampil jauh lebih murah, dan ia salah persis
saat paling dipercaya. Kedua layar menyaring:

| layar | yang menyaring |
|---|---|
| Staff App | cuma 50 entri terakhir |
| Admin Portal | pemegang, jenis, rentang tanggal, bahan/selain bahan, nomor kas |

Saldo yang dijumlahkan dari baris tersaring bukan saldo — ia *"jumlah baris
yang kebetulan terlihat"*, dan tidak ada apa pun di layar yang membedakannya
dari saldo sungguhan. Jadi tiap entri membawa saldonya sendiri, dihitung atas
**seluruh** riwayat kantongnya, apa pun saringannya. Tesnya membuktikan itu
langsung: meminta satu id saja memberi angka yang sama dengan meminta
seluruhnya.

### Aturannya disalin dari `cash_account_balances`, ketiganya

View saldo kantong (0153) berbunyi `sum(amount) where dicoret_at is null and
not dibayar_pusat, group by holder_id, account_id`. Ketiganya ditiru. Kalau
satu saja menyimpang, baris terbaru menampilkan angka yang **berbeda dari
saldo kantong di kepala halaman yang sama** — dua angka untuk satu hal, di
satu layar, tanpa cara menebak mana yang benar. Tes PGlite-nya tidak menulis
angka harapan sebagai konstanta; ia membandingkan langsung dengan view-nya.

Satu jebakan SQL yang mahal: partisinya memakai `is not distinct from`, bukan
`=`. **Kas Utama berkantong NULL**, dan `=` tidak pernah cocok untuk NULL —
seluruh entri Kas Utama akan kehilangan saldonya tanpa satu pun galat, cuma
deretan "—" yang terlihat seperti fitur yang belum jalan.

### Urutannya tanggal entri, bukan waktu ketik

Uang berpindah pada tanggal entrinya, jadi entri yang diketik menyusul untuk
kemarin masuk di posisi kemarin. Daftar Staff App sendiri **tetap** urut waktu
ketik — kalau diubah, entri mundur yang baru saja disimpan bisa terlempar ke
luar 50 teratas dan orangnya mengira simpanannya gagal. Akibatnya, pada kasus
entri mundur kolom saldonya bisa terlihat tidak urut. Yang dijaga adalah tiap
angka BENAR untuk barisnya sendiri, bukan supaya kolomnya enak dipandang.

### "Tidak diketahui" bukan nol

Tiga keadaan, bukan dua — dan menyamakan dua yang terakhir adalah kekeliruan
paling mahal yang bisa dibuat kolom ini:

| keadaan | tampil | kenapa |
|---|---|---|
| ada angkanya | `Rp 650.000` | saldo kantong sesudah entri ini |
| tidak menyentuh kantong | `—` | entri dicoret, atau Dibayar Pusat |
| tidak diketahui | `—` | di luar wewenang, atau gagal dimuat |

Keduanya "—", dengan keterangan berbeda saat disentuh. Menuliskan **0** untuk
yang terakhir membuatnya terbaca *"kantongnya kosong"* — dan orang akan mulai
mencari uang yang tidak hilang.

Tes murninya langsung menemukan lubang itu di kode saya sendiri: `Number(null)`
adalah `0`, dan `0` itu berhingga, jadi saldo yang **tidak ada** dari server
tersimpan sebagai nol dan tampil "Rp 0". Penjaganya sekarang menolak
null/undefined/`''` sebelum `Number()`, dan sabotasenya mencoba mencabutnya
lagi.

Saldo minus diberi warna merah: itu bukan sekadar angka negatif, melainkan
tanda catatan dan uang di laci sudah tidak mungkin cocok.

### Dua hal kecil yang menahan diri

Sel saldonya digambar **satu** fungsi (`selSaldoHtml`) yang dipakai kedua
layar. Dua salinan berarti pertanyaan *"kenapa saldonya beda di admin"* yang
tidak bisa dijawab tanpa membandingkan dua berkas.

Dan kegagalan mengambil saldo tidak dilempar: riwayat kas yang hilang
seluruhnya karena satu query pelengkap gagal jauh lebih buruk daripada satu
kolom berisi "—". Pola yang sama dengan nota terkait.

Sabotasenya sendiri menemukan satu kelemahan audit: `<th>Saldo</th>` dicari
sendirian, padahal kata itu juga ada di tabel ringkasan saldo pemegang pada
layar yang sama — jadi kolomnya bisa dicabut dari tabel riwayat dan auditnya
tetap hijau. Sekarang dicari berpasangan dengan kolom Jumlah. Satu lagi:
kepala berkas migrationnya **mengutip** aturan view saldo apa adanya, dan
kutipan di komentar itu ikut menghijaukan audit — komentarnya dibuang dulu
sebelum diperiksa.

- [x] **Kolom saldo berjalan per kantong** (`0175`) — tes PGlite, 23 tes murni, 18 sabotase

## Transfer kas: pilih kantong, dan bisa direvisi (0176)

Dua permintaan, satu akar yang sama. `transfer_cash` ditulis di **0040** —
sebelum kantong kas ada (0063) — dan ia menulis kedua kakinya dengan
`account_id` NULL. Jadi staff yang uangnya ada di "Kas CK iis" tetap hanya
bisa mengirim dari Kas Utama, dan saldo kantongnya tidak pernah cocok dengan
uang fisiknya.

### Kantong asal, beserta saldonya

Saldo tiap kantong ditulis **di label pilihannya**, bukan di keterangan bawah
kotak: yang memilih sedang memutuskan dari laci mana uangnya diambil, dan
keputusan itu diambil sambil membaca daftarnya. Kantong bersaldo nol tetap
ditampilkan — menyembunyikannya membuat orang mengira kantongnya hilang lalu
membuat yang baru dengan nama sama.

Di sisi penerima uangnya **selalu** masuk ke Kas Utama-nya. Kantong adalah
urusan pemiliknya, dan pengirim tidak berhak menentukan isi laci orang lain.

Satu hal yang berubah diam-diam kalau tidak dijaga: **tanda tangan lama
`transfer_cash` dibuang**. PostgREST memilih fungsi lewat himpunan nama
argumen, jadi dua tanda tangan yang cuma beda satu argumen berarti pemanggilan
yang lupa mengirim kantong tetap "berhasil" — lewat jalur lama, memotong Kas
Utama. Persis bug yang sedang diperbaiki, tapi kali ini tanpa satu pun tanda.

### Revisi transfer: kedua kaki, atau tidak sama sekali

Sebelumnya transfer sama sekali tidak bisa dibetulkan. Penjaganya berbunyi
*"berpasangan dengan baris di kas lain, jadi tidak bisa dikoreksi sepotong.
Catat transfer balik kalau memang salah"* — benar untuk `ubah_kas`, yang hanya
menyentuh satu baris, tapi bagi yang salah pilih kantong itu berarti riwayat
kedua pihak memuat tiga baris untuk satu kekeliruan, dan tidak satu pun
menyebut bahwa itu kekeliruan.

**`alasan_tolak_koreksi_kas` sengaja TIDAK dilonggarkan.** Ia penjaga
`ubah_kas`; melonggarkannya berarti satu kaki transfer bisa berubah sendirian,
dan uang hilang di satu sisi tanpa muncul di sisi lain. Revisi transfer punya
penjaganya sendiri (`alasan_tolak_revisi_transfer`) dan jalurnya sendiri yang
memindahkan dua baris sekaligus.

Keputusan yang diambil pemakainya:

| | |
|---|---|
| yang boleh merevisi | pengirim + admin BU-nya. **Penerima tidak** — uang itu bukan miliknya untuk dikembalikan |
| saldo penerima | **boleh minus**. Menolaknya berarti salah alamat yang uangnya sudah terpakai tidak punya jalan keluar sama sekali |
| bentuknya | diubah di tempat, berjejak. `transfer_id`-nya tetap, jadi satu kekeliruan tetap satu transaksi |

### Yang dikatakan ke orang yang tidak sedang menatap layar

Mengganti tujuan membuat barisnya **hilang dari riwayat penerima lama** dan
saldonya turun. Keduanya memang diterima, tapi tidak boleh terjadi diam-diam,
jadi ringkasan sebelum simpan menyebut keduanya.

Angkanya tidak: **saldo penerima lama ada di kas orang lain**, dan RLS memang
tidak mengizinkan pengirim membacanya. Percobaan pertama modul murninya
menghitung `sisa = saldo − jumlah` dengan saldo yang tidak pernah diketahui
layar — cabang MINUS-nya **tidak akan pernah bisa menyala**. Peringatan yang
mustahil muncul lebih buruk daripada tidak ada: ia membuat yang membaca
kodenya yakin keadaan itu sudah dijaga. Sekarang peringatan sebelum simpan
menyebut yang pasti saja, dan angkanya menyusul dari jawaban server —
*"Saldo Iis sekarang MINUS 200.000. Beri tahu dia."*

### Satu aturan yang berbeda arah di dua tempat

Saldo **penerima** boleh minus; saldo **pengirim** tidak. Di sisi penerima
uangnya sudah terlanjur berpindah; di sisi pengirim tidak ada yang terlanjur,
jadi ia cuma salah ketik yang masih bisa ditolak. Dan saat menghitung saldo
pengirim, **kaki lama dikeluarkan dari hitungan** — kalau tidak, uang yang
sudah keluar terhitung dua kali dan revisi yang cuma menaikkan sedikit pun
ditolak dengan alasan yang salah. Bentuk yang sama persis dengan batas jumlah
di layar revisi surat jalan aset (0174).

### Empat sabotase lolos pada percobaan pertama

Keempatnya kelemahan pemeriksa, bukan sabotase yang lemah:

1. **Wewenang diukur ke baris yang diklik** — tesnya memakai penerima yang
   mengklik kaki PENGIRIM, yang ditolak oleh aturan mana pun. Satu-satunya
   bentuk yang membedakannya adalah penerima mengklik **kakinya sendiri**.
2. **Jejak revisi dibuang dari satu kaki** — auditnya memeriksa "ada di berkas
   ini", jadi satu kaki bisa kehilangan jejaknya diam-diam. Sekarang dihitung:
   harus ada di **kedua** kaki.
3. **`ubah_kas` dilonggarkan** — tes PGlite-nya memasang `ubah_kas` tiruan,
   jadi merusak migration aslinya tidak terasa di sana sama sekali. Sabotase
   yang menyasar pemeriksa yang buta selalu "tertangkap" tanpa memeriksa apa
   pun; diarahkan ke auditnya.
4. **Tombol revisi dicabut** — auditnya mencari nama kelasnya, yang masih ada
   di baris `querySelectorAll` yang menganggur.

- [x] **Transfer kas dari kantong pilihan + revisi transfer** (`0176`) — tes PGlite, 31 tes murni, 19 sabotase

## Kantong utama, dan dua bug yang ikut ketahuan (0177)

Tiga temuan dari lapangan sekaligus. Dua di antaranya bentuk kegagalan yang
sama: **layar yang berbohong dengan tenang**.

### (a) Tab Kantong Kas yang selamanya kosong

> *"saya menambahkan kantong ke user lain dengan scope superadmin saya, tetapi
> di user yang saya tambahkan kantongnya di admin portal user itu tidak ada
> kantong"*

`daftar_kantong_kas` (0153) berakhir dengan `where is_super_admin(auth.uid())`
pada **kedua** cabangnya, sementara tabnya sendiri sudah dibuka untuk admin BU
sejak 0141. Hasilnya: tab yang bisa dibuka, tombol **+ Tambah Kantong** yang
bisa ditekan, dan tabel yang selamanya berbunyi *"Belum ada kantong kas"*.
Tidak ada galat di mana pun.

Cakupannya sekarang `boleh_koreksi_kas(holder_id)` — sama dengan RLS kas
(0141): pemegangnya sendiri, admin BU tempat ia bernaung, atau super admin.

### (b) Satu modul, dua baris menu

`cash_ledger` terdaftar dua kali: di `CORE_ADMIN_MENU` sebagai **"Kas"**
(karena saldonya lintas BU dan tidak ikut toggle modul per BU), dan lagi lewat
`activeModules` sebagai **"Cash Ledger"** (namanya di tabel `modules`). Dua
menu bersebelahan membuka layar yang sama, dan yang membacanya mencari bedanya.

Disaring dengan **kode**, bukan nama: nama di tabel `modules` bisa diubah admin
kapan saja, dan penyaring berbasis nama akan diam-diam berhenti bekerja pada
hari itu.

### (c) Kas Utama yang membingungkan

> *"elsha dia hanya punya satu kantong kas sentul, maka kas utama nya diubah ke
> nama kas sentul ... iis juga demikian"*

"Kas Utama" bukan kantong. Ia nama untuk uang yang **tidak berada di kantong
mana pun** — keadaan sebelum kantong pertama dibuat (0063), dan yang masih
kebagian setiap kali ada jalur yang lupa bertanya kantong. Orang yang cuma
punya satu kantong tidak punya keputusan untuk diambil, tapi tetap melihat dua
baris dan tetap ditanya.

Yang ditambahkan: **satu kantong per orang ditandai utama**.

| | |
|---|---|
| kantong pertama seseorang | otomatis jadi utama — lewat **trigger**, bukan di dalam satu RPC: kantong dibuat dari beberapa jalur, dan aturan yang ditulis di salah satunya tertinggal di yang lain |
| satu utama per orang | dijaga **indeks unik parsial**. Dijaga di layar saja berarti dua tab yang terbuka bersamaan bisa menandai dua kantong, dan sejak itu "kantong utama" tidak berarti apa-apa |
| form kas | terisi kantong utama sendiri |
| transfer dari orang lain | mendarat di kantong utama penerima |
| Kas Utama | hanya muncul kalau **masih berisi uang** — bukan sebagai pilihan, melainkan sebagai sisa yang perlu dibereskan |

Ini membalik satu keputusan di 0176 ("kaki penerima selalu Kas Utama").
Alasannya di sana tetap benar — *kantong adalah urusan pemiliknya* — yang
salah kesimpulannya: mendaratkannya di Kas Utama bukan berarti tidak menyentuh
kantong orang lain, melainkan menaruhnya di tempat yang justru harus
dibereskan penerimanya. Kantong **utama** adalah kantong yang penerimanya
sendiri yang menentukan.

### Empat sabotase lolos, dan semuanya karena komentar saya sendiri

`tanpaKomentar` sudah dipakai beberapa audit lain; audit ini belum. Komentar di
repo ini **mengutip kode yang dijelaskannya** — *"`is_primary` IKUT: form kas
memakainya sebagai bawaan"* — jadi kolomnya bisa dicabut dari `.select()` dan
pemeriksanya tetap diam.

Tiga sisanya pola yang sama di bentuk berbeda:

| sabotase | kenapa lolos |
|---|---|
| `const akunTampil = saldoAkun;` | audit mencari **nama variabel**, bukan penyaringannya |
| bawaan tidak lagi `is_primary` | `a.is_primary` masih muncul di label pilihan (" · utama") |
| `utamaKosong` → `utamaKosongX` | pemakaiannya masih ada — menunjuk variabel yang **tidak ada**, melempar saat dialog dibuka, auditnya hijau |

Yang terakhir paling halus: memeriksa pemakaiannya saja membuat deklarasinya
bisa diganti nama; memeriksa deklarasinya saja membuatnya boleh ada tanpa
dipakai. Keduanya sekarang diperiksa.

### Dan satu kolom yang hilang dari skema tiruan

Backfill-nya mengurutkan dengan `created_at`, yang ADA di `cash_accounts`
sungguhan (0063) tapi tertinggal di skema tiruan beberapa tes PGlite. Arah
kesalahannya kebetulan aman — migrationnya gagal, dengan galat yang tidak
menyebut sebabnya. Kalau terbalik, ia justru membuat tes **hijau** untuk skema
yang tidak pernah ada di produksi. Kolomnya ditambahkan di kelima tes yang
memakai bentuk itu.

- [x] **Kantong utama + tab kantong untuk admin BU + menu ganda** (`0177`) — tes PGlite, 15 sabotase

## UI/UX: bilah bawah mobile & tampilan presensi

Dua permintaan tampilan, nol perubahan alur. Yang menarik: **semua cara
pekerjaan ini rusak tidak memunculkan galat sama sekali**, dan itu yang
menentukan bentuk pemeriksanya.

### Bilah bawah — hanya di HP

Beranda & Profil pindah dari header ke bilah bawah, di jangkauan ibu jari.
Di desktop tombolnya tetap di header: di sana kursor sudah berada di atas, dan
bilah tetap di layar lebar cuma memakan ruang kerja.

Latarnya memakai `--color-primary` — **variabel yang sama dengan headernya**,
bukan salinan kode warnanya. Tema BU dipasang saat aplikasi memuat, jadi bilah
yang warnanya dipatok akan tetap sama saat temanya diganti, dan bilah putih di
bawah header berwarna justru menonjol sebagai bagian yang "belum jadi". Teksnya
putih sebagian (abu-abu jadi kotor di atas latar berwarna), dan yang sedang
terbuka diberi garis putih di atasnya — beda terang-gelap saja tidak cukup
tegas pada tema yang warnanya sudah terang.

Dua hal yang mudah terlewat, keduanya berakhir sebagai layar yang "agak aneh"
tanpa satu pun error:

1. **`position: fixed` menutupi konten, tidak mendorongnya.** Tanpa
   `padding-bottom` pada `.staff-main`, baris terakhir tabel mana pun berada di
   balik bilahnya — dan terbaca seperti *"datanya memang habis di situ"*.
2. **`window.innerHeight` tidak berkurang karenanya.** `ukurRiwayat()` di Cash
   Ledger menghitung tinggi dari sisa layar; tinggi bilahnya sekarang ikut
   dikurangi, dan **diukur dari elemennya** — bukan angka tetap, karena
   `safe-area-inset-bottom` menambahnya di iPhone berlekuk.

Penanganan tombol header dan bilah bawah **satu fungsi**. Keduanya tidak pernah
terlihat bersamaan (CSS menyembunyikan salah satunya), jadi kalau disalin,
penyimpangannya tidak akan pernah terlihat.

### Presensi: warna, lencana, bunyi

Warna di sini bukan hiasan — ia dibaca lebih dulu daripada tulisannya:

| keadaan | warna | lencana |
|---|---|---|
| belum clock in | netral | ⏰ |
| sedang bekerja | biru halus | 💼 (berdenyut) |
| sedang istirahat | kuning halus | ☕ |
| selesai hari ini | kuning halus | ✅ |

Kartu Beranda dan layar modulnya membaca **modul yang sama**
(`tampilan-presensi.js`). Keduanya sudah pernah menyimpang — tulisan berbeda
untuk keadaan yang sama, warna yang sama untuk keadaan yang berbeda — dan
bedanya cuma terlihat kalau dua layar dibuka berdampingan, yang tidak pernah
terjadi di HP.

Tombolnya dibedakan: **Clock In hijau, Clock Out merah, Istirahat kuning,
Kembali biru**. Ketiganya ditekan dengan HP di satu tangan, sering sambil
berjalan; warna yang sama untuk tindakan berbeda berarti yang membedakannya
cuma tulisan kecil — dan "pulang" yang tertekan saat maksudnya "kembali dari
istirahat" mencatat hari kerja yang berakhir lebih awal.

Bunyinya dibangkitkan WebAudio, bukan berkas MP3: satu permintaan jaringan
lagi tepat pada detik paling genting adalah hal terakhir yang dibutuhkan
aplikasi yang dipakai di outlet bersinyal seadanya. **Masuk = nada NAIK,
pulang = nada TURUN** — arahnya yang membuat keduanya bisa dibedakan tanpa
dihafal, oleh orang yang tidak sedang menatap layar. Dua bunyi berbeda yang
sama-sama naik cuma terdengar seperti "bunyi aplikasi".

Dua aturan yang dijaga audit:

- **Bunyi SESUDAH tersimpan**, bukan saat tombolnya ditekan. Bunyi pada ketukan
  terdengar seperti "berhasil" padahal unggahan fotonya bisa gagal sedetik
  kemudian — dan di HP yang dipegang sambil berjalan, bunyi itulah yang
  dipercaya, bukan layarnya.
- **Galat audio ditelan.** Presensi tetap sah dengan atau tanpa bunyi;
  AudioContext yang tidak ada, diblokir, atau ditolak perangkat senyap tidak
  boleh berakhir sebagai clock in yang gagal.

### Satu jebakan CSS yang menelan warna tanpa bersuara

Aturan tombol sekunder memakai daftar `:not()` yang panjang —
`button:not(.primary):not(.tab-btn):not(.btn-ghost)…` — dan **tiap `:not(.x)`
menaikkan kekhususan selektornya**. Hasilnya ia mengalahkan aturan `.kelas`
tunggal mana pun yang ditulis belakangan.

Kartu presensi dan tombol Istirahat karena itu tetap **putih** walaupun
warnanya sudah ditulis. Tidak ada galat, tidak ada peringatan — dan kalau saya
tidak merendernya lalu melihatnya sendiri, pekerjaan ini akan dilaporkan
selesai dengan empat kartu yang terlihat sama persis. Keduanya sekarang
terdaftar di `:not()`-nya, dan auditnya memeriksa pendaftaran itu.

Sekalian ketahuan: tombol yang dikeluarkan dari aturan itu ikut kehilangan
padding & sudutnya, jadi `.btn-att-*` menyebut bentuknya sendiri.

### Dan sekali lagi: substring yang menghijaukan audit

Mengganti nama `.att-state-bekerja` jadi `.att-state-bekerja-mati` membuat
tidak ada lagi yang mendefinisikan warnanya — tapi `css.includes('.att-state-bekerja')`
tetap cocok, **dua kali**: dengan nama barunya, dan dengan
`.att-mini.att-state-bekerja` yang cuma MEMAKAI warnanya. Auditnya sekarang
mencari blok yang benar-benar mendefinisikan `--att-bg`/`--att-fg`, dengan
komentar CSS dibuang dulu supaya teks komentar di atas sebuah aturan tidak
ikut terbaca sebagai bagian selektornya.

- [x] **Bilah bawah mobile + tampilan & suara presensi** — 45 tes murni, 18 sabotase

## Revisi cuti & pesan keputusan yang lengkap (0178)

Dua permintaan: cuti yang sudah disetujui harus bisa direvisi admin, dan teks
WhatsApp-nya harus membawa **seluruh isi form, termasuk alasan cuti**.

### Pesan keputusan dulu justru yang paling miskin

`pesan-cuti.js` sudah menyatukan WhatsApp & Telegram sejak permintaan
sebelumnya — tapi yang disatukan adalah bentuk yang memang sudah kurang.
Pesan **"Pengajuan Baru"** di Telegram membawa lokasi, alasan staff, dan
keberadaan lampiran; pesan **keputusannya** tidak. Jadi pesan yang paling
penting — yang dikirim ke orang yang paling berkepentingan — justru yang
paling sedikit isinya, dan penerimanya harus membuka aplikasi untuk tahu cuti
yang mana yang sedang dibicarakan.

Sekarang keduanya membawa: nama, **lokasi BU · outlet**, jenis, rentang +
jumlah hari, jejak persempitan, **alasan yang ditulis staff**, **keberadaan
lampiran**, pemutus, catatan admin, dan penanda revisi.

Satu detail kecil yang menentukan: **ikon alasan staff dan catatan admin
dibedakan**. Keduanya dulu `💬` — di pesan "Pengajuan Baru" untuk alasan
staff, di pesan keputusan untuk catatan admin. Begitu keduanya muncul dalam
satu pesan, ikon yang sama membuat kalimat staff terbaca sebagai keputusan
atasannya.

### Revisi: pembatasan dilepas, jejaknya diperketat

`setujui_cuti` (0117) menolak pengajuan yang sudah diproses, dan hanya
mengizinkan tanggal **dipersempit** ke dalam rentang yang diajukan. Keduanya
benar untuk keputusan PERTAMA — admin sedang menjawab permintaan staff, dan
jawaban yang melebar berarti staff dicatatkan cuti pada hari yang tidak pernah
ia minta.

Revisi lain soalnya: acaranya digeser, staff ternyata masuk, cutinya
diperpanjang — dan itu baru diketahui **sesudah** keputusannya keluar. Semua
batas dilepas sesuai permintaan:

| | |
|---|---|
| tanggal | boleh keluar dari rentang yang diajukan |
| keputusan | boleh diubah, termasuk **dibatalkan** |
| cuti lampau | boleh direvisi, dengan peringatan bahwa jatahnya berubah **surut** |

Yang menyeimbangkannya: **alasan wajib**, nama perevisi disimpan sebagai teks
(FK-nya `set null` saat akun dihapus — tanpa nama tekstual, jejaknya hilang
persis saat orangnya keluar), dan `revisi_ke` yang naik lalu **dicetak di
pesannya**. Versi sebelumnya sudah beredar di chat dan tidak bisa ditarik.

Kolom `*_awal` **tidak** disentuh: ia permintaan asli staff, bukan "nilai
sebelum perubahan terakhir". Menimpanya menghapus satu-satunya jejak apa yang
sebenarnya diminta orangnya.

Telegram ikut mengabarkan revisi walau statusnya **tidak** berubah — cuti 4–8
yang direvisi jadi 6–12 tetap `approved`, dan dengan syarat lama grup tidak
pernah tahu tanggalnya berubah. Dipicu `revisi_ke` yang naik, bukan
`direvisi_at` yang terisi.

### Delapan sabotase lolos, dan empat di antaranya satu bug

**Empat tes PGlite lolos karena `gagalkan()` mengabaikan argumennya.** Bentuk
warisannya mengembalikan pesan galat dan membiarkan pemanggilnya memeriksa;
berkas tes ini memanggilnya dengan pola & nama sebagai argumen ke-2 dan ke-3 —
yang **diabaikan**. Jadi empat pemeriksaan "harus ditolak" (alasan wajib,
pending, wewenang, jenis BU lain) lulus **tanpa memeriksa apa pun**. Sabotase
mencabut keempat penjaganya satu per satu dan tesnya tetap hijau.

Dan begitu `gagalkan` benar-benar memeriksa, ia langsung menemukan cacat
desain saya sendiri: cuti yang sudah **dibatalkan** terkunci selamanya, karena
penjaganya berbunyi `status not in ('approved','rejected')`. Pembatalan adalah
keputusan seperti yang lain, dan keputusan yang keliru harus bisa dibetulkan —
penjaganya sekarang hanya menolak `pending`.

Empat sisanya pola yang sudah berulang di repo ini:

| sabotase | kenapa lolos |
|---|---|
| alasan staff dicabut dari Telegram | `r.reason` juga ada di `pesanCutiBaru` — auditnya memeriksa seluruh berkas |
| tombol Revisi dicabut | nama kelasnya masih ada di baris `querySelectorAll` yang menganggur |
| batas rentang dialog Setujui dicabut | kotak tanggalnya **dua**; audit mencari satu kemunculan |
| kolom jejak tidak diambil service | tidak ada yang memeriksanya sama sekali |

- [x] **Revisi cuti + pesan keputusan selengkap formnya** (`0178`) — tes PGlite, 21 tes murni, 20 sabotase

## Satuan beli sebagai acuan saat opname

> *"misal ada 1 dus lunch box, karena belum dibuka maka seharusnya isi satu dus
> itu masih utuh, mereka tidak perlu bongkar lagi untuk hitung per pcs nya"*

Opname diisi dalam **satuan kecil** — itu satuan yang dipakai resep, stok, dan
seluruh laporan. Tapi yang berdiri di depan rak melihat **dus**, bukan pcs.
Tanpa acuan, satu-satunya cara memastikan isi dus yang belum dibuka adalah
membukanya dan menghitung satu per satu — dan yang membuka dus demi opname
sering lupa menutupnya kembali.

Tiap kartu sekarang membawa satu baris abu-abu bergaris putus-putus:

```
📦 1 dus = 50 pcs · sistem ≈ 4 dus + 40 pcs
```

**Yang sengaja TIDAK diberikan: kotak isian dalam satuan beli.** Dua kotak
untuk satu angka berarti salah satunya akan terisi sendirian, dan tidak ada
cara mengetahui mana yang dimaksud orangnya. Satuan kecil tetap satu-satunya
yang diketik — karena itu ia ditebalkan dan diberi warna tema di sebelah kotak,
sementara acuannya diredupkan. Dua satuan yang tampil sama menonjol adalah cara
tercepat salah isi: "4" diketik untuk 4 dus, dan 200 pcs tercatat jadi 4.

Tiga hal kecil yang menentukan apakah baris ini membantu atau justru
mengganggu:

| | |
|---|---|
| `isi = 1` atau satuan yang sama | barisnya **tidak digambar**. "1 pack = 1 pcs" tidak memberi tahu apa pun, dan daftar opname bisa dua ratus baris |
| di bawah satu satuan beli | juga tidak digambar — "0 dus + 30 pcs" cuma menambah kata; yang terlihat di rak memang 30 pcs lepas |
| hasilnya dibulatkan 4 desimal | `240.3 % 50` menghasilkan `40.299999999999955`. Ekor seperti itu membuat orang ragu pada hitungan yang benar, dan keraguan itu berakhir dengan dus yang dibongkar — persis yang dihindari |

Tanda `≈` dipakai walau angkanya persis: yang mengikat tetap angka satuan
kecilnya, dan tanpa tanda itu "4 dus" terbaca seperti perintah mengisi 4.

### Auditnya langsung menemukan ketidaksepakatan

Versi pertama modul ini memakai ambang `isi <= 1`, sementara
`konversi-satuan.js` (yang dipakai ekspor ESB) memakai `isi <= 0 || isi === 1`.
Bedanya kecil dan nyata: **isi pecahan** — 1 pack = 0,5 kg, kemasan 500 gram
dengan satuan kecil kg — sah, dan `<= 1` membuangnya. Akibatnya produk yang
sama dianggap bersatuan beli saat diekspor ke ESB tapi tidak saat opname, tanpa
satu pun galat di mana pun. Ambangnya disamakan, dan auditnya sekarang menjaga
**kedua** berkas supaya tidak bergeser sendiri-sendiri.

Dua sabotase juga lolos pada percobaan pertama, keduanya bentuk yang sama:
`labelAcuan(p)` dan `teksAcuanStok(sys, p)` masing-masing muncul **dua kali** —
sekali sebagai penjaga `? :`, sekali sebagai isi templatnya. Auditnya mencari
namanya, jadi yang di dalam templat (yang menentukan apa yang benar-benar
TERBACA orang) bisa diganti diam-diam. Sekarang yang dituntut kemunculannya di
dalam markup.

- [x] **Acuan satuan beli di kartu opname** — 31 tes murni, 11 sabotase

## Foto ikut berpindah saat aset ditransfer antar BU (0179)

> *"item sudah masuk ke stock BU Admin, tetapi foto item yang ada di BU awal
> bermula tidak tampil di BU Admin"*

### Dua hal yang sama-sama menghalangi

Yang penting di sini: **memperbaiki salah satunya saja menghasilkan keadaan
yang lebih buruk daripada sekarang** — gambar yang SELALU gagal dimuat, yang
di layar terbaca persis seperti *"barangnya belum difoto"*.

1. **Penunjuknya tidak ada.** `asset_items.photo_path` (0171) dihitung ulang
   dari `asset_stock` milik item itu sendiri. Transfer lintas BU membuat item
   **baru** di BU tujuan, dan baris stok yang baru masuk belum punya foto —
   jadi tidak ada yang bisa dihitung.
2. **Berkasnya tidak boleh dibaca.** `asset_photo_select` (0154) mengizinkan
   foto yang prefix path-nya milik outlet di BU kita. Berkas aslinya ada di
   folder outlet BU asal.

### Kolom sendiri, bukan menumpang `photo_path`

Warisannya disimpan di `foto_asal_path`, bukan di `photo_path`. Kolom itu milik
trigger 0171, yang **mengosongkannya** kalau tidak ada satu pun foto di stok
BU-nya sendiri — jadi penunjuk warisan akan terhapus sendiri pada perubahan
foto berikutnya, tanpa meninggalkan jejak apa pun. Dengan kolom terpisah,
aturan 0171 tidak disentuh sama sekali: **foto BU sendiri selalu menang**,
warisan hanya dipakai saat belum ada.

Tiga lapis, urutannya: foto outlet ini → foto outlet lain se-BU (0171) → foto
warisan dari BU asal (0179). Layarnya menyebut asalnya dengan jujur: *"foto
outlet lain"* vs *"foto dari BU asal"* — keduanya bukan foto barang di sini,
tapi yang dari BU lain dipotret di gudang yang bahkan beda BU.

Tetap **menunjuk, bukan menyalin** — sama seperti 0171. Transfer berantai
(A→B→C) meneruskan berkas yang **sama**, bukan rantai penunjuk yang putus
begitu satu item di tengahnya dihapus. Dan ada backfill: kasus yang dilaporkan
sudah terjadi sebelum migration ini ada.

### Menulis ulang fungsi untuk menyisipkan satu baris

0179 harus menyisipkan satu `perform` ke dalam `kirim_transfer_aset` dan
`ubah_transfer_aset`. PL/pgSQL tidak bisa ditambal sepotong, jadi keduanya
ditulis ulang utuh — dan percobaan pertama saya menulisnya dari ingatan lalu
**kehilangan dua `insert into asset_log`**: riwayat aset berhenti menyebutkan
transfer sama sekali, tanpa satu pun galat.

Ketahuan karena hasilnya dibandingkan **baris demi baris** dengan aslinya,
bukan dibaca ulang. Sesudah diperbaiki, diff-nya tepat 6 baris per fungsi — 5
komentar + 1 `perform`. Auditnya sekarang melakukan perbandingan itu sendiri:
setiap baris non-komentar yang ada di 0173/0174 tapi hilang di 0179 dilaporkan.

### Dan harness yang dibangun lalu tidak dipakai

Tes PGlite-nya membuat tiruan `storage.objects` supaya policy barunya
benar-benar dijalankan — lalu versi pertamanya **tidak pernah memakainya**.
Sesudah §9 ditambahkan, dua pemeriksaan pertamanya lulus padahal seharusnya
tidak: `sebagai()` hanya memasang klaim JWT, sementara sambungannya tetap
berjalan sebagai **pemilik tabel**, yang melewati RLS bahkan dengan `FORCE`.
Policy-nya sendiri bertuliskan `to authenticated` — dijalankan sebagai peran
lain, ia tidak ikut dipertimbangkan sama sekali. Perlu `set role authenticated`
di sekeliling pembacaannya.

Dua sabotase juga lolos dulu: satu polanya cocok di dua fungsi sekaligus (dan
versi perbaikannya sempat menonaktifkan seluruh cabang lintas-BU — kerusakan
yang berbeda, yang kebetulan tidak tertangkap apa pun), satu lagi karena asal
foto disebut di **dua** tempat sementara auditnya memeriksa satu.

- [x] **Foto ikut berpindah saat transfer antar BU** (`0179`) — tes PGlite 9 bagian, 14 sabotase

## Daftar aset: yang ada di outlet ini di baris atas

> *"saya ingin sort nya bukan by urutan kode, tetapi item item yang stock nya 0
> ada di paling bawah, dan item yang ada jumlah stocknya ada di atas, tujuannya
> agar staff tidak bingung saat melihat daftar item, yang ada di outlet nya ada
> di baris atas atas"*

Daftar aset satu outlet memuat **seluruh** item BU — termasuk ratusan yang
outlet itu belum pernah menyentuhnya (lihat `gabungItemDenganStok`, dan kenapa
"belum didata" sengaja tetap muncul). Diurutkan kode saja, delapan barang yang
benar-benar ada di rak terselip di antara 135 baris kosong, dan yang
membukanya menggulir melewati barang milik outlet lain untuk menemukan
miliknya sendiri.

### Tiga kelompok, bukan dua

| kelompok | isinya | kenapa di situ |
| --- | --- | --- |
| 0 | `qty > 0` | yang benar-benar ada di outlet ini |
| 1 | `qty = 0`, sudah dihitung | nol yang **sudah dipastikan** — keterangan nyata tentang rak outlet ini |
| 2 | belum didata | barisnya ada cuma karena itemnya ada di BU |

Kelompok 1 dan 2 **tidak digabung**, walaupun keduanya menampilkan "tidak
ada". *"Habis"* adalah jawaban; *"belum didata"* adalah pertanyaan yang belum
dijawab siapa pun — dan yang belum dijawab jumlahnya bisa ratusan, jadi ia yang
paling bawah.

Di dalam tiap kelompok urutannya **tetap kode**, bukan jumlah. Diurutkan
menurut jumlah, barang berpindah baris tiap kali ada yang dipakai sebiji — dan
yang mencarinya tidak punya cara tahu bahwa letaknya berubah.

### Cara perubahan ini hilang tanpa terlihat hilang

Seluruhnya tentang urutan, dan **urutan yang salah tetap terlihat seperti
urutan**: tidak ada galat, tidak ada angka yang berubah, tidak ada yang kosong.
Satu `rows.sort(urutKode)` yang kembali — karena ada yang merapikan import,
atau menyalin `listAssets` dari versi lama — memulangkan keadaan lama **tanpa
satu pun tanda**. Karena itu yang dijaga bukan "apakah kodenya ada":

- `listAssets` harus mengembalikan `rows.sort(urutDaftarAset)`, diperiksa **di
  dalam badan fungsinya** — `urutKode` memang masih dipakai di tempat lain, dan
  mencari namanya di berkas utuh membuat pemeriksaan itu tidak pernah merah;
- **satu** pengurutan saja di `listAssets` — dua sort berarti yang terakhir
  menang dan yang pertama tinggal jadi bukti palsu;
- layar & ekspornya **tidak** mengurutkan ulang — satu `rows.sort(...)` di sana
  membatalkan semuanya tanpa menyentuh berkas mana pun yang diperiksa di atas;
- `qty` dibaca lewat `Number(...) || 0`: kolom `numeric` datang dari PostgREST
  sebagai **teks**, dan nilai cacat jadi `NaN` yang selalu kalah `> 0`;
- urutannya **tidak boleh bergantung urutan masuk** — diuji dengan mengacak
  larikannya 40 kali dan menuntut hasil yang sama persis.

- [x] **Daftar aset urut isi, bukan kode** — tes murni §8 (19 pemeriksaan), 12 sabotase

## Satu kode untuk satu barang, di seluruh BU (`0180`)

> *"apakah ini bug? ada kode yang sama tetapi itemnya berbeda, antara BU satu
> dengan yang lain... saya ingin semua kode di BU manapun selalu sama bila
> itemnya sama"*

Bukan bug — rancangan `0168`, yang bekerja persis seperti yang ditulis.

| yang berlaku sejak 0168 | akibatnya |
| --- | --- |
| `asset_items` unik per `(business_unit_id, kode)` | kode milik BU, bukan milik barang |
| prefix kategori disimpan per BU | "K" di satu BU tidak ada hubungannya dengan "K" di BU lain |
| `kode_aset_berikutnya()` menghitung nomor tertinggi **di BU itu saja** | dua BU sama-sama punya K001 |
| transfer lintas BU membuat item **baru** di BU tujuan | `K026 Mangkok Hitam Sup Kecil` mendarat sebagai `K004` — dan `K004` di BU asalnya adalah barang lain |

Tidak ada satu pun aturan yang dilanggar di rantai itu, jadi tidak ada galat
yang bisa muncul. Ketahuannya lewat mata orang yang membandingkan dua layar.

### Kode sekarang milik barang

`asset_kode_global` memetakan **nama + kategori** ke satu kode, berlaku di
semua BU. Satu indeks unik menjaga arah sebaliknya: satu kode hanya boleh
berarti satu barang.

Yang **tidak** dilakukan: menomori ulang semuanya. *"kode kode sudah masuk
catatan owner"* — jadi pemilik kode adalah item yang **duluan dibuat**
(`created_at`, lalu `id` supaya hasilnya sama tiap kali dijalankan), dan yang
menyesuaikan praktis hanyalah item hasil transfer di BU tujuan: item yang lahir
karena transfernya, yang kodenya belum pernah ada di catatan siapa pun sebelum
hari itu. Setiap perubahan disimpan di `asset_items.kode_lama` dan
`asset_kode_perubahan`, ditampilkan di kolom Kode sebagai *"dulu K004"*, dan
**ikut dicari** kotak "Cari kode" — yang memegang catatan lama mencari kode
lama, dan pencarian yang tidak menemukannya terbaca sebagai *"barangnya sudah
tidak ada"*.

### Trigger, bukan menambal empat fungsi

Ada **empat** jalur yang membuat `asset_items`: `tambah_item_aset` (0172),
`pindah_aset_ke_outlet` (0169), `kirim_transfer_aset` dan `ubah_transfer_aset`
(0179). Menulis ulang keempatnya untuk mengganti satu pemanggilan adalah cara
`0179` kehilangan dua `insert into asset_log` — dan jalur kelima yang
ditambahkan nanti tetap akan melewatkannya.

`before insert` di tabelnya menutup semuanya sekaligus, termasuk yang belum
ditulis. Ia juga satu-satunya tempat yang pasti tahu nama + kategori + BU pada
saat kode dibutuhkan. Harganya satu perubahan kecil di `tambah_item_aset`:
kodenya dibaca **balik** dari `returning`, karena kode yang dihitung sebelum
insert bukan lagi kode yang tersimpan — dan kode yang salah di layar adalah
kode yang terlanjur ditulis orang di bukunya.

### Yang harus diterima

**Nomor di satu BU tidak lagi rapat 001, 002, 003.** Nomor baru dihitung dari
seluruh BU, jadi BU yang baru mulai bisa langsung mendapat K063. Itu disengaja:
nomor yang rapat per BU adalah persis yang membuat satu kode berarti dua
barang. Kalau tetap per BU, bentroknya kembali — kali ini pada barang yang
tidak pernah ditransfer siapa pun, jadi tidak ada peristiwa yang bisa
disalahkan.

### Tiga hal yang baru kelihatan sesudah ditulis

1. **Ganti nama memutus hubungan barang dengan kodenya.** Satu item diganti
   namanya, dan BU lain yang kemudian mendata barang bernama baru itu mendapat
   kode berbeda — perbedaan yang lahir dari perbaikan ketikan. Jadi nama lama
   **tetap** menunjuk kode yang sama (`utama = false`), dan indeks uniknya
   dibuat **parsial** (`where utama`); tanpa itu, ganti nama kedua kalinya
   ditolak indeks di dalam trigger, dan yang terlihat orang cuma "gagal
   menyimpan nama". Ketahuan karena §7 tesnya menuntut nama lama masih
   menunjuk ke kode yang sama.
2. **Penyelarasan harus lewat kode sementara.** Di satu BU, A harus jadi K004
   sementara K004 masih dipegang B yang sendiri akan pindah ke K026.
   Dikerjakan langsung, separuh barisnya ditolak indeks unik dan BU-nya
   berhenti setengah jalan — sebagian berkode baru, sebagian lama, tanpa satu
   pun catatan tentang yang mana.
3. **Bentrok yang tidak bisa dicegah selamanya.** Kode pusat sebuah barang bisa
   saja sudah dipakai barang lain di BU tujuan. Yang baru **mengalah** dan
   dicatat di `asset_kode_perubahan`; merampas kode item yang sudah ada berarti
   mengubah kode yang mungkin sudah tertempel di barangnya.

Tesnya memastikan keadaan awalnya memang bentrok **sebelum** migrationnya
dipasang (§0). Tanpa itu, seluruh §1–§3 bisa hijau untuk migration yang tidak
mengerjakan apa pun.

- [x] **Satu kode untuk satu barang di semua BU** (`0180`) — tes PGlite 9 bagian (35 pemeriksaan), 17 sabotase

## Admin merevisi & membatalkan waste/spoil (`0181`)

> *"saya ingin ada edit dan hapus di bagian waste/spoil, tapi hanya disisi
> admin portal saja, tujuannya admin bisa edit atau hapus inputan spoil/waste
> bahan bila staff salah input jumlah atau item nya"*

### Kenapa ini bukan sekadar `update waste_runs`

Waste **sudah memotong stok** saat dicatat. Mengubah angkanya di `waste_runs`
saja menghasilkan keadaan yang jauh lebih buruk daripada salah input: laporan
waste menyebut 2 kg sementara stok berkurang 20 kg, keduanya tampil rapi, dan
tidak ada satu pun galat yang menghubungkan keduanya. Salah input masih bisa
dilihat orang; selisih yang tersembunyi di antara dua layar tidak.

Jadi setiap revisi **membongkar** potongan stoknya lalu memasangnya kembali
dari keadaan terbaru — dan untuk waste menu, bahan resepnya dihitung ulang
seluruhnya. Tesnya karena itu memeriksa **angka stok**, bukan angka di
`waste_runs`.

Potongannya **dihapus**, bukan ditambahi pergerakan lawan. Pergerakan lawan
jujur untuk kejadian yang benar-benar terjadi lalu berubah; yang ditangani di
sini adalah salah ketik — barangnya tidak pernah berkurang 20 kg. Menyimpan
potongan yang salah beserta pengembaliannya membuat laporan bulan itu memuat
dua baris yang keduanya tidak pernah terjadi.

### Keputusannya

| | |
| --- | --- |
| Boleh diubah | jumlah, item, catatan |
| Tidak boleh | foto, dan **jenis** (spoil ↔ menu) |
| "Hapus" | dibatalkan & berjejak — stok kembali, barisnya tetap ada, bisa dipulihkan |
| Sudah diekspor ke ESB | **boleh**, dengan peringatan |
| Siapa | admin BU **dan** admin outlet (`is_admin_of_outlet`) |

Foto tidak bisa diganti karena ia satu-satunya bukti kejadian ini dan admin
tidak menyaksikan barangnya — mengganti bukti atas kejadian yang tidak dilihat
sendiri bukan koreksi. Jenis tidak bisa diganti karena ia menentukan **arti**
`product_id`: pada spoil ia bahan yang rusak, pada menu ia menu yang terbuang
dan bahannya dihitung dari resep.

Berbeda dari Purpose (`0147`) yang **menolak** kejadian yang sudah diekspor:
Purpose adalah keterangan yang ikut berangkat, sementara ini membetulkan
**angka**. Angka yang salah dibiarkan hanya karena sudah terlanjur dikirim akan
salah di dua tempat selamanya. Yang dibatalkan juga berhenti ikut terekspor —
ikut berangkat, ia jadi baris di ESB untuk kejadian yang sudah dinyatakan tidak
pernah terjadi.

### Trigger di tabel, bukan tambalan di empat fungsi — dan satu fungsi pemotong

`catat_waste` (0147) dan revisi sama-sama harus menjabarkan resep lalu memotong
stok. Dua salinan aturan itu pasti menyimpang pada perbaikan berikutnya, dan
penyimpangannya tidak memunculkan galat — ia cuma membuat stok yang dipotong
revisi berbeda dari stok yang dipotong pencatatan. Jadi paruh kedua
`catat_waste` dipindahkan ke `pasang_waste`, dan fungsinya ditulis ulang.
Auditnya **membandingkan baris demi baris** dengan 0147 untuk paruh yang
disalin: setiap baris pemeriksaan yang hilang (foto wajib, wewenang outlet,
jenis, jumlah) dilaporkan — kekeliruan yang persis terjadi di `0179`.

### Satu kejadian, satu tombol

Rekap waste adalah tabel **satu baris per bahan**, sementara yang direvisi
adalah **kejadian**: satu waste menu "Latte ×2" menghasilkan dua baris (susu &
gula) yang menunjuk kejadian yang sama. Tombol di setiap baris membuat admin
yang menekan yang kedua mengira sedang merevisi "baris gula" — ia tidak.
`barisPemegangAksi` yang memutuskan itu, dan ia diuji tanpa browser.

### Satu assertion yang lolos padahal penjaganya dicabut

Sabotase "alasan revisi tidak lagi wajib" awalnya **tidak tertangkap**. Tesnya
mencari `/alasan/` di pesan galatnya — dan `waste_revisi.alasan` bertipe `not
null`, jadi yang muncul adalah `null value in column "alasan" … violates
not-null constraint`, yang juga memuat kata itu. Penjaganya hilang, pesannya
berubah jadi galat database mentah, dan tesnya tetap hijau. Diperbaiki dengan
menuntut **kalimatnya**, bukan katanya.

- [x] **Revisi & pembatalan waste/spoil** (`0181`) — tes PGlite 9 bagian (60 pemeriksaan), tes murni 36, 24 sabotase

## Opname menyeluruh: yang tidak diisi dianggap habis (`0182`)

> *"sekarang saya ingin bila yang tidak diisi maka dianggap 0"*

Sebelum ini (`0085`), hanya bahan yang **benar-benar dihitung** menghasilkan
penyesuaian; yang tidak disentuh mempertahankan stok sistemnya. Sekarang
kebalikannya: menutup sesi opname menolkan **seluruh bahan aktif di outlet itu**
yang tidak dihitung. Satu sesi = pernyataan menyeluruh tentang isi gudang.

### Yang harus diterima

**Opname sebagian tidak mungkin lagi.** Sesi yang dibuka untuk membetulkan tiga
bahan lalu ditutup akan menolkan semua bahan lain di outlet itu. Itu konsekuensi
yang diminta — tapi ia tidak boleh **diam**, jadi dipasang tiga tempat yang
mengatakannya:

- layar staff, di kepala panel opname, sebelum orang mulai menghitung;
- `pratinjau_tutup_opname` di dialog admin: *"37 bahan tidak dihitung dan akan
  dianggap habis (0): Gula, Tomat, …"* — **sebelum** tombolnya ditekan, karena
  penutupan tidak bisa dibatalkan;
- tiap penolan meninggalkan baris `stock_count_items` bertanda `otomatis = true`
  dan pergerakan stok bercatatan *"tidak dihitung, dianggap habis"*.

Kalimat lama di dialog admin berbunyi *"Bahan yang tidak dihitung tidak
disentuh"*. Sejak 0182 kalimat itu **bohong**, dan kalimat yang bohong di layar
yang tidak bisa dibatalkan lebih berbahaya daripada tidak ada kalimat sama
sekali — auditnya menolak kalau kalimat itu masih ada.

### Empat saringan yang menentukan apa yang lenyap

Ini satu-satunya tempat di aplikasi yang menghapus stok barang yang **tidak
disebut siapa pun**, jadi tiap saringan punya sabotasenya sendiri:

| saringan | kalau hilang |
| --- | --- |
| `sm.outlet_id = v_outlet` | stok gudang sebelah dibaca lalu "dinolkan" di sini — hasilnya minus untuk barang yang tidak pernah ada di outlet ini |
| `p.business_unit_id = v_bu` | bahan BU lain ikut dinolkan |
| `coalesce(p.is_active, true)` | produk arsip ikut dinolkan, padahal kotaknya tidak pernah ada di layar |
| `p.product_type <> 'finished'` | stok menu lenyap, padahal ia tidak dihitung lewat opname bahan |
| `not exists (… stock_count_items …)` | bahan yang **baru saja** dihitung ikut dinolkan — angkanya dibuang dan diganti nol |

Empat di antaranya sempat **lolos sabotase** pada percobaan pertama, bukan
karena penjaganya tidak ada melainkan karena data tesnya tidak punya baris yang
bisa membedakannya: tidak ada bahan yang stoknya hanya di outlet lain, tidak ada
menu yang punya stok, tidak ada bahan BU lain yang tercatat di outlet ini.
Penjagaan yang benar dengan tes yang tidak bisa membuktikannya sama saja dengan
tidak dijaga.

### Yang tetap tidak berubah

`batalkan_opname` tidak menyentuh stok sama sekali — termasuk tidak menolkan
apa pun. Itu jalan keluar untuk sesi yang terlanjur dibuka tapi tidak jadi
dikerjakan, dan satu-satunya cara membuka sesi baru tanpa akibat.

Stok sistem untuk penolan dibaca **saat menutup**, bukan dari potret saat sesi
dibuka: nota yang masuk di tengah sesi ikut dinolkan, sesuai arti "menyeluruh".

- [x] **Opname menyeluruh** (`0182`) — tes PGlite 29 pemeriksaan, 17 sabotase

## Foto acuan yang hilang di Admin Portal & ekspor

> *"foto asset yang tampil di BU asal sudah tampil di staff app, tetapi di
> admin portal tidak tampil, juga di export excel dan pdf nya foto foto itu
> tidak keluar"*

Satu gejala, **dua sebab yang berbeda** — dan keduanya bentuk kegagalan yang
sama: fotonya ada, cuma tidak pernah ditanyakan.

### 1. Admin Portal: cabangnya yang lain

`listAssets` punya dua cabang. Dengan satu outlet terpilih ia memakai
`gabungItemDenganStok`, yang menghitung tiga lapis foto (foto outlet ini → foto
outlet lain se-BU → warisan dari BU asal). Tanpa outlet — **bawaan Admin
Portal adalah "Semua outlet"** — ia menyusun barisnya sendiri, dan penyusun itu
cuma membawa `photo_path`.

Jadi foto yang sama tampil di Staff App (yang selalu memilih satu outlet) dan
kosong di Admin Portal. Tidak ada galat, dan yang melihatnya menyimpulkan
fotonya memang belum ada. Aturannya sekarang satu fungsi — `lapisFotoAset` —
dipakai kedua cabang, dan tesnya membandingkan keduanya langsung.

### 2. PDF & Excel: `photo_path` saja

Kedua ekspor memilih fotonya sendiri, dan keduanya melihat `photo_path`. Kolom
fotonya karena itu kosong **persis untuk barang hasil transfer** — barang yang
paling butuh dikenali lewat foto, di berkas yang justru dikirim ke orang yang
tidak bisa membuka aplikasinya. Keduanya sekarang memakai `fotoBerlaku()`.

Auditnya memeriksa **per ekspor, di dalam badan fungsinya**: mencari
`fotoBerlaku(` di seluruh berkas membuat pemeriksaannya tetap hijau selama
salah satu ekspor masih memakainya, sementara yang lain diam-diam kembali ke
`photo_path`. Dua sabotase pertama lolos persis karena itu.

### Asal fotonya ikut tertulis di dalam berkas

Kolom **"Asal foto"** muncul di PDF & Excel begitu ada satu baris yang fotonya
acuan: *"outlet ini"*, *"outlet lain"*, atau *"BU asal"*. Foto acuan yang
menyamar jadi milik sendiri akan dibaca sebagai bukti kondisi barang di outlet
ini — padahal ia memotret barang di gudang lain, yang mungkin mulus saat punya
sendiri sudah gompal. Di layar penandanya sudah ada sejak 0179; di berkas
belum.

### Yang sengaja TIDAK ikut: template impor

Template Impor Excel tetap memakai `photo_path` saja. Berkas itu **diunggah
kembali**, dan foto yang ada di kolomnya tersimpan sebagai foto outlet ini —
jadi mengisinya dengan foto acuan membuat satu kali impor diam-diam mengubah
foto pinjaman jadi foto sendiri, dan sesudah itu tidak ada lagi yang bisa
membedakannya. Auditnya menjaga arah itu juga.

- [x] **Foto acuan tampil di Admin Portal, PDF & Excel** — tes murni §10 (19 pemeriksaan), 4 sabotase tambahan

## Master Satuan untuk admin BU & admin outlet (`0183`)

> *"ada case user dengan 2 BU... dia tidak bisa menambahkan master satuan di
> modul inventory master produk... saat ini saya dengan scope super admin saja
> yang sementara saya tahu bisa"*

### Sebabnya bukan outlet basis

Dugaan awalnya: *"admin BU di BU yang bukan outlet basisnya tidak bisa"*.
Yang sebenarnya: **`units` tidak punya `business_unit_id` sama sekali.** Ia
tabel global, dan policy-nya sejak `0019` berbunyi `is_super_admin` — jadi
seluruh admin BU dan admin outlet ditolak, di BU mana pun, basis atau bukan.

Bedanya menentukan: kalau diperbaiki sebagai masalah basis, yang disentuh
adalah `membership_scopes`, dan satuannya **tetap** tidak bisa ditambah.

### Kenapa lewat RPC, bukan sekadar melonggarkan policy

Daftar ini dipakai semua BU. Membuka `insert` begitu saja membuat tiap salah
ketik jadi milik semua orang: "Kg", "kg", "KG", "kg " hidup berdampingan di
dropdown setiap BU, dan tidak ada galat yang menandainya.

`tambah_satuan` merapikan namanya (spasi tepi & spasi ganda) dan
mengembalikan satuan yang **sudah ada** kalau namanya sama tanpa peduli huruf
besar-kecil — bukan menolak. Penolakan membuat orang mengetik variasi lain
sampai lolos, dan itu persis cara daftar seperti ini jadi berantakan.

### Menghapus tetap lebih ketat daripada menambah

| siapa | boleh menghapus |
| --- | --- |
| super admin | apa pun |
| admin yang menambahkannya | hanya miliknya, dan hanya kalau belum dipakai produk mana pun |
| admin lain, staff | tidak |

Satuan yang dihapus hilang dari dropdown **semua BU**, sementara produk
menyimpan satuannya sebagai teks (`products.base_unit`) — barisnya tidak ikut
hilang, ia cuma tidak bisa dipilih lagi saat produk itu disunting, dan yang
menyuntingnya akan mengira datanya rusak. Satuan bawaan 0019 tidak punya
pembuat, jadi hanya super admin yang bisa membuangnya.

Policy tulis langsung **sengaja tidak dilonggarkan**: satu-satunya jalan masuk
adalah kedua RPC itu. Policy `insert` yang terbuka akan dilewati justru oleh
PWA lama — yang tidak tahu aturan barunya.

### Satu bug yang ikut ketahuan

`deleteUnit` memakai `.delete()` langsung, dan penolakan RLS pada DELETE
**tidak melempar galat** — ia membalas sukses dengan nol baris. Jadi admin BU
yang menekan Hapus melihat *"Satuan dihapus."*, lalu satuannya masih ada saat
layar dimuat ulang. Sekarang lewat RPC yang melempar kalimat yang menjelaskan.

### Master lain: mana yang masuk akal tetap dibatasi

| master | siapa yang boleh | wajar? |
| --- | --- | --- |
| Satuan (global) | **admin BU & outlet (0183)** | diperbaiki di sini |
| Kategori Kas | admin BU, per BU | ya — datanya milik BU |
| Jenis Cuti | admin BU untuk jenis BU-nya; global hanya super admin | ya |
| Supplier, Master ESB/Purpose | admin BU, per BU | ya |
| Divisi, Shift outlet | admin BU / admin outlet | ya |
| Modul, Organisasi, Izin tab admin | super admin | ya — mengatur aplikasinya sendiri |
| Setelan integrasi & rute Telegram | super admin | ya — memuat token |
| Toggle "staff boleh opname" | super admin | ya — melonggarkan siapa yang boleh mengubah stok |

Yang super-admin-only sisanya menyentuh **pengaturan aplikasi atau
kredensial**, bukan data kerja harian — jadi dibiarkan.

- [x] **Master Satuan untuk admin BU & outlet** (`0183`) — tes PGlite 36 pemeriksaan, 13 sabotase

## Mengubah jumlah di draft order selalu ditolak (`0184`)

> *"draft nya jeruk nipis 250 gr, lalu di draft ini di ubah menjadi 750 gr,
> setelah tap simpan perubahan muncul peringatan jeruk nipis sudah ada jangan
> membuat baris baru, padahal staff tidak membuat baris baru"*

Staffnya benar. Ia memang tidak menambah baris apa pun.

### `ON CONFLICT` tidak mendahului trigger

`ubah_draft_order` (`0145`) menyimpan tiap baris dengan upsert:

```sql
insert into stock_order_items(order_id, product_id, qty) values (...)
on conflict (order_id, product_id) do update set qty = excluded.qty;
```

Dan `0129` memasang trigger **BEFORE INSERT** `tolak_bahan_kembar_order` yang
melempar galat kalau produk itu sudah ada di order tersebut.

Di Postgres, trigger BEFORE INSERT berjalan **sebelum** bentrokan uniknya
diperiksa — jadi `on conflict do update` **tidak pernah kebagian giliran**.
Setiap penyimpanan baris yang sudah ada pasti melewati trigger itu lebih dulu,
dan pasti ditolak.

Yang membuatnya bertahan lama: ia hanya muncul di **satu** jalur. Menambah
barang baru selalu berhasil, jadi layarnya tampak bekerja — dan yang
melaporkannya terdengar seperti salah pakai, karena pesannya sendiri berkata
*"jangan tambah baris baru"*. Pesan yang salah menuduh lebih buruk daripada
pesan yang samar: ia membuat orang memeriksa dirinya sendiri, bukan kodenya.

Perbaikannya **ubah dulu, baru sisipkan**: `update ... where order_id and
product_id`, dan `insert` hanya kalau `not found`. UPDATE tidak menyentuh
`product_id`, jadi trigger (yang mengawasi `insert or update of product_id`)
memang tidak ikut berjalan — dan itu benar: baris yang jumlahnya diubah bukan
baris kembar. Triggernya sendiri **tidak disentuh**; ia yang menahan baris
kembar sungguhan dari enam penulis berbeda, dan melonggarkannya demi satu
pemanggil berarti membuka kembali persoalan yang jauh lebih sulit dilihat.

### Auditnya mencari POLANYA, bukan kejadian ini saja

`audit-upsert-vs-trigger.cjs` membaca seluruh migration, mendaftar tabel yang
punya trigger BEFORE INSERT (**18 tabel**), lalu memeriksa **definisi
terakhir** tiap fungsi (**241 fungsi**) — bukan sejarahnya, karena migration
bersifat tambah-terus dan 0145 akan selamanya memuat baris itu. Satu pun
`insert … on conflict do update` ke tabel terjaga akan merah.

Sweep pertamanya bersih selain 0145, jadi jebakan yang sama tidak sedang
menunggu di tempat lain — dan kalau ia ditulis lagi besok, yang menangkapnya
bukan laporan dari outlet.

### Bug-nya dibuktikan dulu, baru diperbaiki

§1 tesnya menjalankan `ubah_draft_order` versi **0145** di atas trigger 0129
dan **menuntutnya gagal**, lengkap dengan kalimat yang membingungkan itu.
Tanpa itu, seluruh §2–§8 bisa hijau untuk perbaikan yang tidak memperbaiki
apa pun.

- [x] **Ubah jumlah di draft order** (`0184`) — tes PGlite 35 pemeriksaan, audit pola 18 tabel × 241 fungsi, 9 sabotase

## Bengkel: jembatan Turboly ↔ Berjaya Hub (`0185`–`0188`)

> "intinya saya mau output yang hampir mirip dengan kedua link spreadsheet yang
>  saya kirim / jadi ada 2 output yaitu laporan penjualan dan pembelian / lalu
>  bisa di export excel / lalu inputnya dari import 2 kali yaitu detailed
>  service invoice dan detailed purchase order / lalu untuk korporate akan
>  diinput manual tanpa import dari turboly"

Turboly memegang penjualan pelanggan umum; pelanggan korporat ditagih kantor
dan tidak pernah lewat kasir Turboly. Berjaya Hub menyatukan keduanya menjadi
dua laporan yang bentuknya sama dengan sheet yang sudah dipakai sehari-hari.

### Seluruh modul ini punya SATU bentuk kegagalan

Angkanya tetap keluar, tetap rapi, tetap masuk akal — dan salah. Tidak ada
galat, tidak ada baris merah, tidak ada momen yang bisa ditunjuk sebagai saat
ia mulai salah. Daftar di bawah ini semuanya nyata, dari data Oktober si
pemakai sendiri:

| Yang halus | Akibatnya | Yang menahannya sekarang |
|---|---|---|
| `Cost` Turboly adalah **total per baris**, bukan per unit | HPP oli 4 liter jadi 1,8 juta, bukan 459 ribu | `test-baca-invoice-turboly`, audit |
| Modal tidak diketahui disimpan `0` | laba terbaca **100%**, tak bisa dibedakan dari laba sungguhan | kolom `numeric` NULL + `modal: '' ≠ 0` |
| Satu berkas memuat **beberapa store** | invoice store yang belum dipetakan dilewati diam-diam | `dilewati_store` dibalas RPC & wajib tampil |
| Outlet pembelian datang dari **`Deliver To`**, bukan `Warehouse` | seluruh pembelian cabang masuk ke cabang yang salah | pemetaan `jenis = 'kirim'` |
| Ekspor PO tingkat *store* **seluruh harganya 0** | pengeluaran terbaca nol, bukan "harga tidak terekspor" | `semuaHarganyaNol` + peringatan di layar |
| Impor ulang berkas yang sama | omzet **dua kali lipat** | penggantian per invoice / per PO |
| QTY diformat rupiah ("Rp191") | angka yang disalin dari kekeliruan sheet lama | tiap kolom angka wajib menyatakan `uang` |

### Satu yang lolos berbulan-bulan, dan apa yang akhirnya menangkapnya

`poUntukRpc` **tidak mengirim `kirim_ke`** ke server. Impornya berhasil, jumlah
barisnya benar, nilainya benar, dan layar impor tetap menampilkan daftar alamat
yang perlu dipetakan — karena ia membacanya dari **berkas**, bukan dari jawaban
server. Yang berubah cuma satu: seluruh pembelian masuk sebagai pembelian
pusat, dan penyaringan per outlet yang memang diminta tidak pernah bekerja
untuk satu baris pun.

Tidak ada tes yang merah, tidak ada layar yang kosong. Yang menangkapnya adalah
`audit-bengkel-turboly.cjs` — dipasang setelahnya, dan merah pada sweep
pertamanya. §7 `test-baca-po-turboly` sekarang menuntut kuncinya ikut terkirim.

### Pencocokan beli ↔ jual adalah TEBAKAN, dan dikatakan begitu

> "jadi dicocokan antara pembelian, penjualan dan tanggal"

FIFO per SKU, dengan penjagaan **tanggal beli ≤ tanggal jual**: barang tidak
bisa terjual sebelum dibeli, dan tanpa penjagaan itu pembelian bulan depan akan
"membiayai" penjualan bulan ini — labanya tetap terlihat masuk akal. Hasilnya
tiga tingkat (`cocok` / `sebagian` / `tidak ketemu`), dan kolom **Asal Harga
Beli** membedakan modal dari nota sungguhan dengan modal hasil tebakan. Pada
data Oktober: 91 dari 305 baris ketemu — angka yang rendah itu **informasi**,
bukan kegagalan, karena sisanya dibeli sebelum periode yang diimpor.

### Menarik kembali satu BERKAS, bukan satu dokumen

> "saya tetap disuruh memilih salah satu nomor dokumen bukan satu file import"

`bengkel_import_runs` mencatat tiap unggahan beserta **`nomor_dokumen`** —
dicatat **saat impor**, bukan dihitung belakangan dari baris yang masih ada:
dokumen yang sudah digantikan impor lain justru yang perlu ikut terhapus, dan ia
tidak akan pernah terdaftar kalau dihitung dari sisa. `tarik_impor_bengkel(…,
p_semua)` menyapunya, dengan satu batas keras: `sumber = 'turboly'` saja —
invoice korporat diketik orang, tidak berasal dari berkas mana pun, dan tidak
ada berkas untuk memulihkannya. Baris riwayatnya **tidak dihapus**: tanpa
jejaknya, "angkanya kok hilang" tidak punya jawaban di mana pun.

### Menunya digabung; DATANYA tidak

> "modul penjualan bengkel dan modul penjualan bengkel rinci apakah baiknya
>  digabung saja ya?"

Satu menu **Penjualan Bengkel** dengan tiga tab: *Omzet Harian* (nominal dari
staff), *Rinci & Impor* (per baris dari Turboly + korporat), dan *Cek Silang*.
Dua menu bernama nyaris sama adalah undangan untuk salah tempat.

Tapi `bengkel_sales` dan `bengkel_sale_lines` **tetap dua tabel**, dan itu
disengaja: keduanya mengaku mencatat penjualan yang sama dari dua jalur yang
berbeda. Dijumlahkan, omzetnya dua kali lipat — dan angkanya tetap terlihat
wajar, karena dua-duanya benar di tempat asalnya. Auditnya menolak berkas mana
pun selain layar cek silang yang membaca kedua sumber sekaligus.

### Cek Silang: dua jalur yang selama ini tidak pernah saling melihat

Omzet yang dilaporkan staff tiap sore disandingkan dengan penjualan Turboly,
per tanggal per outlet. Selama keduanya hidup terpisah, dua kebocoran bisa
bertahan bertahun-tahun: uang masuk yang tidak pernah dibukukan, dan transaksi
dibukukan yang uangnya tidak pernah dilaporkan. Dilihat dari satu sisi,
keduanya tampak wajar.

Empat keputusan yang membuat layarnya tetap dibaca orang:

- **Korporat tidak ikut dibandingkan** (tapi tetap ditampilkan di kolomnya
  sendiri). Ikut dijumlahkan, setiap hari yang ada invoice korporatnya tampak
  selisih — dan daftar yang selalu merah berhenti dibaca.
- **Toleransi Rp1.000** yang bisa diubah: pembulatan kasir bukan kebocoran.
- **Selisih per jenis** ikut dihitung: total yang kebetulan sama bisa
  menyembunyikan sparepart kelebihan yang ditutup jasa kekurangan — itu dua
  kesalahan yang saling menutupi, bukan nol kesalahan.
- **Selisih mutlak** di ringkasan: kelebihan dan kekurangan di hari berbeda
  saling menghapus, dan hasilnya nol yang membuat seluruh bulan terlihat beres.

"Belum diimpor" dan "staff belum lapor" punya statusnya sendiri — bukan selisih
sebesar seluruh omzet hari itu.

### Tab yang disaring keluar tidak meninggalkan jejak

`cek_silang_bengkel` tidak punya baris di tabel `modules`, jadi ia ikut
hidup-matinya modul rinci lewat `syaratModul`. Dan setiap kode tab di dalam
grup **wajib** terdaftar di `ADMIN_TAB_CATALOG`: begitu seorang admin punya
daftar izin, `canAccessTab` menolak kode yang tidak ada di sana — dan kode itu
tidak bisa dicentang siapa pun, karena `GRANTABLE_TABS` dibangun dari katalog
yang sama. Layarnya hilang, tanpa satu pun galat. Auditnya memeriksa ini untuk
**semua** grup, bukan cuma bengkel; sweep pertamanya menemukan `menu_per_outlet`
yang sudah lama begitu.

- [x] **Impor & laporan bengkel** (`0185`–`0188`) — tes murni 28+42+23+49+42+37 pemeriksaan, tes PGlite 40+25+40+29, audit 2 berkas, 34 sabotase

## Admin outlet bisa mengimpor Turboly (`0189`)

> "scope admin outlet juga bisa akses dan upload / import dari turboly
>  silahkan revisi"

### Kenapa ini bukan sekadar melonggarkan satu `if`

Dua sifat modul ini bertemu di satu titik:

1. satu berkas ekspor Turboly bisa memuat **beberapa store sekaligus** — bukan
   dugaan, berkas Oktober memang begitu;
2. impornya bekerja dengan cara **mengganti**: tiap invoice dan tiap PO dihapus
   isinya lalu diisi ulang, supaya impor ulang tidak menggandakan omzet.

Kalau `is_bu_admin` di fungsi impor diganti begitu saja jadi "admin outlet juga
boleh", admin outlet Malang yang mengunggah berkas berisi cabang lain akan
**menimpa dan menghapus data cabang lain**. Tanpa galat. Angkanya cuma
berpindah pemilik.

Jadi yang dilonggarkan bukan *siapa yang boleh memanggil*, tapi **baris mana
yang ikut diproses**:

| | Admin BU | Admin outlet |
|---|---|---|
| Impor | seluruh isi berkas | hanya baris outletnya; sisanya dilewati **dan dilaporkan** |
| Pembelian pusat | boleh | **boleh** (ia menambah, tidak menimpa) |
| Pemetaan store/alamat | semua outlet | hanya outletnya; tidak bisa memindahkan pemetaan outlet lain |
| Tarik kembali | semua impor | hanya unggahannya sendiri |
| Tarik **menyeluruh** (`p_semua`) | boleh | tidak — jangkauannya lintas outlet |
| Hapus satu dokumen | semua | hanya dokumen outletnya (pusat tidak termasuk) |

### Urutan, bukan cuma adanya penjagaan

Di `0188`, blok "PO pertama kali disentuh → hapus isi lamanya" berjalan
**sebelum** alamat kirim dibaca. Urutan itu tidak apa-apa selama yang mengimpor
adalah admin BU. Begitu admin outlet ikut boleh, ia menjadi lubang paling mahal
di seluruh modul: PO cabang lain dihapus lebih dulu, lalu seluruh barisnya
"dilewati karena outlet lain". **Laporan penghapusannya rapi; datanya tetap
hilang.** Auditnya karena itu memeriksa *posisi* penjagaannya, bukan cuma
keberadaannya — `indexOf` penjagaan harus lebih kecil dari `indexOf` tiap
`delete`/`update`.

Dua penjagaan lain yang lahir dari pertanyaan "bagaimana kalau ia pintar":

- **Invoice yang sudah ada milik outlet lain** ikut diperiksa. Tanpa itu, admin
  outlet cukup memetakan store baru ke outletnya sendiri lalu mengimpor nomor
  invoice cabang lain — invoicenya berpindah outlet beserta omzetnya, lewat
  jalan yang semuanya sah satu per satu.
- **PO yang isinya milik outlet lain** ditolak seluruhnya, bukan per baris.
  Alamat kirim yang dikosongkan bukan surat kuasa untuk menimpanya, dan menulis
  sebagiannya akan meninggalkan dokumen setengah — separuh dari berkas lama,
  separuh dari yang baru, tanpa apa pun di layar yang mengatakannya.

### "Dilewati karena outlet lain" ≠ "belum dipetakan"

Dua angka yang terpisah, dan sengaja: yang pertama perlu Admin BU, yang kedua
perlu pemetaan. Disamakan, orangnya akan **memetakan ulang store cabang lain ke
outletnya sendiri** untuk "membetulkannya".

Nomor dokumen yang dilewati juga **tidak** tercatat sebagai milik impor itu —
kalau ikut, "tarik menyeluruh" nanti akan menyapu invoice cabang lain yang tidak
pernah disentuh impor itu.

Dan pelaporannya tidak lewat toast: pesan yang hilang sendiri dalam tiga detik
bukan cara menyampaikan bahwa separuh berkasnya tidak masuk.

### Dua perbaikan ikutan

- **`jenis` tidak disaring saat mencari store.** Sejak `0186` tabel pemetaan
  memegang dua macam baris (nama Store dan alamat `Deliver To`), dan indeks
  uniknya `(bu, jenis, nama)` membolehkan satu nama hidup di keduanya.
  `select into` mengambil baris pertama **tanpa galat** — jadi penjualannya bisa
  masuk ke outlet yang salah dan tidak ada apa pun yang menandainya. Ikut
  diperbaiki di daftar "Pemetaan Store" di layar, yang tadinya memuat alamat
  kirim juga.
- **Dropdown outlet** di tiga tempat (pemetaan store, pemetaan alamat, invoice
  korporat) kini hanya berisi outlet yang jadi wewenangnya. Dropdown yang
  menawarkan pilihan yang pasti ditolak server membuat orangnya membaca
  penolakan atas daftar yang salah — dan menyangka dirinya yang salah. Kalau
  perannya gagal terbaca, daftarnya dibiarkan **utuh**: server tetap penjaga
  terakhirnya, dan daftar kosong akan memblokir orang yang justru berwenang.

- [x] **Admin outlet mengimpor Turboly** (`0189`) — tes PGlite 64 pemeriksaan, audit 1 berkas, 24 sabotase

## Penambahan aset punya jejaknya sendiri (`0190`)

> "tambahkan aksi tambah untuk menambahkan jumlah asset, apabila terjadi
>  pembelian baru, sehingga akan tercatat di history bukan cuma perubahan
>  angka tanpa ada riwayat nya"

### Angka yang berubah bukan riwayat

Menambah piring hasil pembelian dilakukan dengan membuka Edit dan mengetik 30
di tempat 28. Triggernya memang mencatat (`Jumlah: 28 → 30`), jadi secara
teknis ada jejaknya — tapi jejak itu tidak menjawab satu pun pertanyaan yang
benar-benar ditanyakan enam bulan kemudian:

- dibeli, dihibahkan, atau ternyata selama ini salah hitung?
- barangnya masuk kapan — hari diketik, atau minggu lalu?
- notanya mana?

Dan selama satu-satunya jalan adalah mengetik angka baru, `28 → 30` tidak bisa
dibedakan dari "yang mengetik salah lihat baris".

Bentuknya **meniru kerusakan aset (`0170`)**, bukan membuat pola baru:

| | kejadiannya | akibatnya |
|---|---|---|
| `asset_damage` | pecah 2 unit, ada fotonya | stok **berkurang** |
| `asset_penambahan` | beli 2 unit, nota 1123 | stok **bertambah** |

Triggernya tetap satu-satunya pencatat angka, dan RPC menambahkan **satu baris
log lagi** yang menjelaskan sebabnya — sehingga Riwayat memuat keduanya:
`Jumlah: 28 → 30` dan `Pembelian baru: +2 unit (28 → 30) — nota 1123`.

### Menambah, bukan menetapkan

`catat_stok_aset` (`0169`) menetapkan angka akhir (`qty = 30`). Untuk Edit itu
benar; untuk pembelian **tidak**. Dua orang yang sama-sama membuka layar saat
jumlahnya 28, lalu masing-masing mencatat pembelian 2 dan 3, akan saling
menimpa — yang terakhir menyimpan menang, dan pembelian satunya hilang tanpa
galat. Di sini `qty = qty + n` di atas baris yang sudah dikunci `for update`,
jadi keduanya masuk.

Formnya juga menanyakan **jumlah yang MASUK**, bukan jumlah akhir: itu angka
yang ada di notanya, dan tidak perlu menjumlah sendiri. Kotak seperti ini
pernah salah diisi dengan jumlah akhir di hampir setiap aplikasi yang punya
dua-duanya, jadi kalimatnya tegas dan toast-nya menyebut angka sesudahnya —
yang keliru melihatnya saat itu juga.

### Sumber adalah pilihan tetap, bukan teks bebas

`pembelian · hibah · temuan · kembali · lainnya`, dengan `check` di database,
bukan cuma dropdown — layar bukan satu-satunya jalan masuk. Teks bebas akan
berisi "beli", "pembelian", "Beli baru", dan rekap mana pun yang
mengelompokkannya salah tanpa terlihat salah. Catatan bebas tetap ada di
kolomnya sendiri (nomor nota, nama supplier).

Tanggalnya **tanggal masuk barang**, boleh mundur, tidak boleh maju — alasannya
sama dengan `0170`. Tanggal yang bukan hari ini ikut ditulis ke catatan log,
karena baris log hanya punya waktu pengetikan dan selisih keduanya justru yang
sering jadi pertanyaan.

### Edit sengaja tetap terbuka

Tombol Tambah adalah jalan yang lebih mudah, bukan satu-satunya jalan: salah
ketik jumlah awal harus tetap bisa dibetulkan. Yang dijaga adalah koreksi tidak
menyamar jadi pembelian — perubahan lewat Edit tetap tercatat sebagai `ubah`
dan tidak menambah baris `asset_penambahan`.

Penambahan yang salah bisa **dibatalkan** (admin outlet), dan yang dibatalkan
tetap terlihat beserta alasannya. Pembatalan yang melebihi sisa **ditolak**,
bukan dipaksakan: membatalkan pembelian 10 sementara sisanya tinggal 3 berarti
7-nya sudah terpakai, pecah, atau pindah — dan stok minus tidak pernah
diperiksa siapa pun karena ia terlihat seperti galat sistem.

- [x] **Penambahan aset** (`0190`) — tes PGlite 57 pemeriksaan, tes murni 114, audit 1 berkas, 25 sabotase

## Input manual bengkel, form gaya Turboly, & hapus massal (`0191`)

### Pencariannya SUDAH ada — hasilnya yang tidak terlihat

> "di pilihan SKU atau nama produk ini masih belum ada pencarian fuzzy saya lihat"

`fuzzyMatch` sudah terpasang di `wireSearchSelect` sejak lama, dan mengetik
"shell" memang menyaring seluruh master. Yang rusak adalah **tempat hasilnya
digambar**: `.ss-list` ber-`position: absolute` di dalam `.search-select`, dan
kotak itu berada di dalam `.table-scroll`. Satu sumbu `overflow: auto` membuat
sumbu satunya ikut memotong — jadi daftarnya terpotong **habis**.

Penyaringannya berjalan, hasilnya dihitung, dan yang mengetik melihat kosong.
Tidak ada galat, tidak ada petunjuk; satu-satunya kesimpulan yang masuk akal
baginya adalah *"pencariannya belum dibuat"*. Itu persis yang terjadi.

`position: fixed` saja **tidak cukup**: `.modal-card` punya `transform`, dan
elemen ber-transform menjadi containing block bagi keturunan `fixed` — wadah
yang memotong tadi tetap ada di antaranya. Jadi daftarnya benar-benar
**dipindah ke `<body>`** selama terbuka, diberi `z-index` di atas dialog, ikut
bergerak saat layar digulir, lalu dikembalikan.

### Form bergaya dokumen: melebar di desktop, menumpuk di HP

> "bila di HP maka kecil seperti sekarang oke, tapi bila di dekstop melebar
>  menyesuaikan ukuran dekstop … UI inputnya saya ingin kamu hampir samakan
>  dengan turboly"

`max-width: min(1100px, calc(100vw - 32px))` — satu aturan untuk keduanya,
bukan dua tata letak yang harus dijaga sejalan. Tata letaknya meniru layar PO
Turboly: kepala dokumen (label + isian) di atas, lalu tabel baris bernomor
dengan Qty, Harga, dan **Jumlah per baris** serta total di kanan bawah.

Di bawah 760px tabelnya berubah jadi **kartu bertumpuk** — delapan kolom di
layar 360px tidak akan pernah terbaca, dan menggulir mendatar untuk mengisi
satu baris adalah cara tercepat membuat orang berhenti memakainya.

Tabel barisnya sengaja **tidak** dibungkus wadah bergulir lagi: wadah itulah
yang memotong daftar pilihan sparepart.

### Dua jalur manual, satu layar

Tab **Korporat** jadi **Input Manual**, berisi dua daftar:

- **Penjualan korporat** — seperti sebelumnya, ditagih kantor;
- **Pembelian manual** (baru) — bon tulis tangan, beli langsung di toko.

Keduanya menjawab pertanyaan yang sama: *"yang tidak ada di Turboly, dicatat di
mana?"*. Dipisah ke dua menu, yang kedua tidak akan pernah ditemukan.

**Satu tabel, satu kolom pembeda** (`sumber`), bukan tabel baru: tabel kedua
berarti tiap laporan dan tiap pencocokan FIFO harus ingat membaca keduanya, dan
yang lupa tidak mendapat galat — ia mendapat angka yang lebih kecil, dan angka
yang lebih kecil terlihat seperti bulan yang sepi.

**Nomornya selalu berawalan `MAN/`**, dipaksakan di server. Impor Turboly
mengganti isi PO per nomor; nomor manual yang bertabrakan akan dihapus impor
berikutnya, dan tidak ada berkas mana pun untuk memulihkan bon yang diketik
orang. Impor pun melewati nomor yang sudah milik dokumen manual — **dan
menyebutkannya**, bukan melewatinya diam-diam.

Harga beli boleh **dikosongkan** (nota menyusul). Kosong tetap kosong di
database: nol adalah harga, dan laporan pengeluaran yang menjumlahkan nol
sebagai harga akan diam saja. Daftarnya menyebut "N baris belum berharga" di
samping nilainya.

### Hapus massal sparepart — dengan pratinjau

> "sediakan juga hapus massal di modul sparepart dan jasa ini"

Impor Turboly memasukkan ribuan baris; membersihkannya satu per satu bukan
pekerjaan yang bisa diselesaikan siapa pun. Tapi menghapus 1.900 baris dengan
satu tekanan tidak bisa dibatalkan, jadi ada **dua** fungsi: `dampak_...`
(tidak mengubah apa pun) lalu `hapus_...`.

Yang SKU-nya **masih dipakai invoice tidak ikut terhapus** — invoice lama akan
kehilangan rujukan ke barang yang pernah dijualnya — dan jumlah yang dilewati
disebut **sebelum** menekan, bukan sesudah: "20 terhapus" dari 25 yang dipilih
tanpa keterangan membuat orangnya mengulang penghapusan yang sama.

Pilihannya tinggal di `Set`, bukan di DOM: layar ini menggambar ulang seluruh
tabel tiap huruf yang diketik di kotak cari, dan 30 centang yang hilang pada
huruf berikutnya tidak punya penjelasan apa pun di layar.

### Impor memperbarui nama — sudah begitu sejak `0167`

> "bila saya import SKU yang sama … lalu nama nya sudah saya ubah di turboly
>  apakah akan berubah otomatis di berjaya hub"

Ya. `impor_sparepart` mencocokkan lewat `upper(btrim(sku))` dan `do update set
name = excluded.name`. Yang **tidak** ditimpa: `jenis` (tebakan dari nama tidak
boleh membatalkan koreksi admin), `is_active`, dan harga yang **tidak disebut**
berkas — sel kosong berarti "tidak disebut", bukan "gratis".

§9b di `test-migrasi-0166` sekarang membuktikannya dengan huruf kecil-besar
yang berbeda sekaligus, supaya jawabannya tidak perlu dipercaya begitu saja.

- [x] **Input manual & hapus massal** (`0191`) — tes PGlite 53 + 72 pemeriksaan, tes murni 35, audit 1 berkas, 33 sabotase

## Rekap NBM kurang untuk admin outlet (`0192`)

> "iis BU cafe dengan scope admin outlet, tarik rekap NBM outlet Central
>  Kitchen … Riyan 2 hari tidak absen di lokasi basis dia yaitu central
>  kitchen, tetapi dia absen di lokasi awal bermula serpong, tidak tercatat …
>  tapi saat saya tarik dengan scope super admin, jumlahnya sesuai"

Bug, dan bentuknya yang paling mahal: **angka yang lebih kecil, bukan galat.**

### Satu baris, dua outlet — dan yang menentukan bukan yang sama

Sejak `0011` tiap baris presensi memegang dua outlet:

| kolom | artinya |
|---|---|
| `outlet_id` | tempat orangnya **benar-benar absen** hari itu |
| `nbm_outlet_id` | outlet **basis** — yang membayar NBM-nya |

Rekap NBM memakai yang **kedua**; seluruh layarnya konsisten memakai
`coalesce(nbm_outlet_id, outlet_id)`.

RLS-nya tidak. Hanya ada dua pintu:

```
attendance_select_admin      -> is_admin_of_outlet(uid, outlet_id)       (FISIK)
attendance_select_admin_nbm  -> is_bu_admin(uid, nbm_business_unit_id)   (BU saja)
```

Untuk admin **outlet**, keduanya meleset pada kasus yang sangat biasa: staff
basis Central Kitchen yang hari itu membantu di Serpong. Barisnya
fisik-Serpong (pintu pertama tertutup) dan Iis bukan admin BU (pintu kedua
tertutup). Dua hari Riyan hilang → Rp88.000, bukan Rp132.000.

### Kenapa ini tidak pernah terlihat sebagai galat

Penolakan RLS pada `select` **bukan error** — ia mengembalikan baris lebih
sedikit. Rekapnya tetap tampil, nama Riyan tetap ada, kolomnya tetap rapi.
Tidak ada tanda, tidak ada baris merah, tidak ada yang bisa ditunjuk. Dan
karena super admin melihat angka yang **benar**, selisihnya hanya ketahuan
kalau ada yang kebetulan membandingkan dua layar yang sama dari dua akun yang
berbeda — persis yang akhirnya terjadi.

Yang membuatnya mahal: NBM adalah **uang yang dibayarkan**. Rekap yang kurang
dua hari dipakai menggaji orang, dan yang dirugikan tidak punya cara melihat
bahwa ia kurang.

### Perbaikannya: satu pintu lagi, sempit

```sql
create policy attendance_select_admin_outlet_basis on attendance_records
  for select using (
    nbm_outlet_id is not null and is_admin_of_outlet(auth.uid(), nbm_outlet_id)
  );
```

Persis definisi rekapnya sendiri, tidak lebih luas: admin CK tetap **tidak**
bisa membaca presensi orang yang basisnya di outlet lain, walau orang itu
kebetulan absen di CK (§2 tesnya menuntut itu).

**Fotonya ikut dibuka.** Path selfie berawalan outlet FISIK, jadi tanpa bagian
itu barisnya muncul dan fotonya tidak — dan kolom foto yang kosong terbaca
persis seperti *"orangnya tidak mengirim foto"*: satu-satunya kolom yang
dipakai menilai kecurangan absen berubah jadi tuduhan kosong. Pelajaran yang
sama dengan `0179`: penunjuk yang benar tanpa izin yang ikut dibuka tidak
memperbaiki apa pun.

**Hak tulis sengaja tidak ikut melebar.** Mengoreksi jam presensi tetap milik
admin outlet tempat absennya. Batas itu aman dibiarkan berbeda karena ia gagal
dengan **berisik**: jalur koreksi memeriksa jumlah baris terpengaruh dan
melempar "Koreksi tidak tersimpan — kamu bukan admin outlet presensi ini".

### Bugnya dibuktikan dulu, baru diperbaiki

§0 tesnya menjalankan skenario itu di atas policy **sebelum** 0192 dan menuntut
hasilnya **3 dari 5 hari**. Tanpa itu, §1–§7 bisa hijau untuk perbaikan yang
tidak memperbaiki apa pun.

### Apakah ada yang sejenis di modul lain?

`audit-rls-dua-outlet.cjs` menjawabnya secara struktural, bukan dengan
ingatan: ia mendaftar **setiap** tabel yang punya lebih dari satu kolom outlet
penentu kepemilikan, lalu menuntut semua kolom itu ikut diperiksa di policy
select-nya — tapi **hanya** untuk tabel yang izinnya per-OUTLET.

Tabel yang izinnya per-BU (`asset_transfer`, `dispatches`, `stock_orders`,
`stock_movements`) tidak kena aturan ini: admin outlet mana pun di BU itu sudah
bisa membaca seluruh barisnya, jadi tidak ada baris yang bisa hilang diam-diam.

Hasil sapuan pertamanya: **`attendance_records` satu-satunya** yang berbentuk
begitu. Kolom yang bukan penentu kepemilikan (`nbm_outlet_changed_by`,
`photo_outlet_id`, `ref_outlet_id`) dikecualikan satu per satu **beserta
alasannya** — daftar pengecualian tanpa alasan akan tumbuh tiap kali auditnya
merah, lalu berhenti menjaga apa pun.

- [x] **Presensi terlihat admin outlet basis** (`0192`) — tes PGlite+RLS 22 pemeriksaan, audit struktural, 6 sabotase

## Penjualan: koreksi yang tidak bisa dibuka, dan menu yang tidak bisa ditambah (`0193`)

> "admin portal butuh untuk koreksi atau mengubah, menambahkan mengurangi menu
>  yang terjual di hari tertentu apabila staff salah input, ini belum bisa"

Dua hal, dan yang pertama menutupi yang kedua.

### 1. `bolehKoreksi is not defined`

Tab **Transaksi & Koreksi** mati seluruhnya — pesan merah, tabel tidak pernah
tergambar. Sebabnya satu variabel di ruangan yang salah:

```js
export async function renderSalesAdminPage(...) {
  const bolehKoreksi = await sayaAdminBu(...);   // dideklarasikan DI SINI
}
async function gambarTransaksi(...) {
  ... bolehKoreksi ? ... : ...                   // dipakai DI SINI
}
```

`gambarTransaksi` adalah fungsi **tingkat berkas**, bukan fungsi bersarang —
jadi ia tidak melihat variabel milik `renderSalesAdminPage`. Berkasnya tetap
sah sebagai ES module, `node --check` hijau, `audit-syntax` hijau. Gagalnya
baru saat baris itu **dijalankan**, yaitu ketika orangnya menekan Tampilkan.

#### Kenapa audit yang ada tidak menangkapnya

`audit-nama-tak-dikenal` memang mencari nama tanpa asal-usul, tapi dua
keterbatasannya bertemu di sini: ia hanya memeriksa nama yang **dipanggil
sebagai fungsi** (`nama(`), dan ia mengumpulkan deklarasi **se-berkas** tanpa
memperhatikan lingkup. `bolehKoreksi` bukan panggilan fungsi, dan namanya
memang ada di berkas itu.

Auditnya sekarang punya **pemeriksaan kedua**: nama yang dideklarasikan
`const`/`let` di dalam satu fungsi tingkat berkas lalu dipakai di fungsi
tingkat berkas **lain**. Sempit dengan sengaja — nama yang cuma salah ketik
tetap urusan pemeriksaan pertama; di sini namanya pasti ada, cuma di ruangan
yang salah.

Dua hal membuatnya tidak banjir temuan palsu, dan keduanya baru ketahuan saat
sapuan pertama mengembalikan 33 temuan:

- **kedalaman kurung, bukan indentasi.** `muatMaster()` di `supplier.admin.js`
  ditulis rata kiri tapi lexically berada di dalam `renderSupplierAdmin()` yang
  belum ditutup — closure-nya sah, kodenya benar.
- **daftar parameternya dilewati dulu.** `function listSchedules({ from, to })`
  membuat `{` pertama adalah kurung **parameter**, bukan badan fungsinya.

Sapuan akhirnya bersih di 267 berkas, dan mengembalikan bugnya membuat auditnya
merah di baris yang tepat.

### 2. Menambah yang terlewat tidak punya jalan masuk

Yang sudah ada sejak `0101`: **ubah** jumlah (sekaligus "mengurangi"), dan
**hapus**. Yang tidak ada sama sekali: **menambah** menu yang lupa diinput
staff.

Tiga kesalahan input terlihat mirip di layar dan berbeda di data:

| yang terjadi | barisnya | perbaikannya |
|---|---|---|
| salah jumlah | ada | Ubah |
| tidak pernah terjadi | ada | Hapus |
| **lupa dicatat** | **tidak ada** | **ini (`0193`)** |

Tanpa yang ketiga, satu-satunya cara menambalnya adalah menaikkan jumlah menu
**lain** yang kebetulan punya baris. Omzetnya jadi benar, rekap per menunya
salah, dan tidak ada apa pun yang menandainya.

`catat_penjualan_susulan` menambah satu baris dengan tiga aturan yang tidak
boleh dilewati:

- **harga dari tanggal kejadiannya**, bukan harga hari ini — kalau tidak,
  menambal satu menu bulan lalu menggeser omzet periode yang sudah ditutup,
  dan selisihnya tidak bisa dijelaskan oleh baris mana pun;
- **stok bahan ikut terpotong** sesuai resep — menambal omzet tanpa memotong
  bahan melahirkan selisih *baru* yang baru ketahuan saat opname berikutnya;
- **alasan wajib untuk tanggal lampau**, dan barisnya **menandai dirinya
  sendiri** (`susulan_alasan`). Tanpa penanda itu, penjualan yang ditambahkan
  tiga minggu kemudian tidak bisa dibedakan dari yang dicatat staff hari itu.

Wewenangnya **Admin BU**, sama dengan koreksi tanggal lampau: orang yang tidak
boleh mengubah 10 jadi 12 tidak masuk akal boleh menambah baris berisi 2.
Menu tanpa resep tetap boleh dicatat, tapi layarnya **mengatakan** stoknya
tidak berubah — itu benar untuk air botolan dan salah untuk menu yang resepnya
belum diisi, dan yang tahu bedanya cuma orangnya.

- [x] **Penjualan susulan & lingkup `bolehKoreksi`** (`0193`) — tes PGlite 9 bagian, audit 2 berkas (termasuk pemeriksaan lingkup lintas fungsi di 267 berkas), 17 sabotase

## Harga yang telat didaftarkan mengunci penjualan tanggal sebelumnya (`0194`)

> "salmon en croute tanggal 3 terjual, tapi tanggal 4 baru disetting harganya
>  … sedangkan di harga per outlet tidak bisa mengubah tanggal berlaku harga
>  ke tanggal 3 agar bisa input penjualan tanggal 3"

Harga di `outlet_menu_prices` **ber-effective-dating** (`0096`): yang dipakai
mencatat penjualan adalah harga yang berlaku **pada tanggal transaksinya**.
Itu benar, dan itu yang menjaga omzet bulan lalu tidak bergeser setiap kali
harga naik.

Tapi harga yang didaftarkan tanggal 4 mulai berlaku tanggal 4. Penjualan
tanggal 3 ditolak — dengan benar — dan **tidak ada cara memperbaikinya**:

- "Ubah harga" membuat baris baru; memundurkannya bertabrakan dengan baris
  yang sudah ada dan ditolak trigger;
- "Perbaiki" menyunting baris yang berlaku, tapi **tidak memperlihatkan
  `effective_from`** sama sekali.

Jadi orangnya dikirim ke layar yang harganya sudah terisi, lalu kembali tanpa
jalan. Rekap tanggal 3 kurang selamanya, dan satu-satunya jejaknya adalah
ingatan orang.

### Dua perbaikan, dan keduanya perlu

**1. "Perbaiki" sekarang memuat "Berlaku mulai".** Mundur saja. Memajukannya
ditolak layar: penjualan yang sudah dicatat di antara dua tanggal itu akan
kehilangan harga yang melandasinya — barisnya tetap ada dengan `unit_price`
potretnya, tapi laporan mana pun yang membaca ulang harga aktif menemukan
lubang yang tidak bisa dijelaskan. Untuk memberlakukan harga baru mulai
tanggal lebih maju, "Ubah harga" memang tempatnya.

Transaksi yang **sudah** tercatat tidak ikut berubah: `sales.unit_price`
adalah potret harga saat dicatat, bukan rujukan ke baris harga.

**2. Penolakannya menunjuk jalan keluarnya.** Kalimat lama — *"Isi di Menu >
Harga per Outlet"* — mengirim orang ke layar yang harganya sudah ada. Sekarang
ada dua kalimat untuk dua keadaan yang berbeda:

| keadaan | kalimatnya |
|---|---|
| harga **belum pernah** ada | "Harga jual belum disetting… Isi di Menu > Harga per Outlet." |
| harga ada tapi **mulainya kesiangan** | "Harga X baru berlaku sejak 04-12-2026 (Rp185.000)… tekan **Perbaiki**, lalu mundurkan **Berlaku mulai** ke 03-12-2026 atau lebih awal." |

### Yang sengaja TIDAK dilakukan

Memakai harga terawal sebagai pengganti saat tanggalnya belum tercakup.
Itu godaan yang paling masuk akal — *"kan harganya ada"* — dan paling merusak:
penjualan tanggal 3 masuk memakai harga yang baru berlaku tanggal 4, omzet
periode lama bergeser, dan tidak ada satu pun baris yang menjelaskan kenapa.
Ada sabotase khusus untuk itu, dan tesnya menuntut penolakannya tetap berdiri.

- [x] **Tanggal berlaku harga & pesan yang menunjuk jalan** (`0194`) — §10 di tes PGlite 0193, audit diperluas, 24 sabotase

## Dua orang mengisi satu draft kiriman, yang satu hilang (`0195`)

> "user a input lalu simpan perubahan, user b juga input lalu simpan
>  perubahan, waktunya hampir sama, tapi user a lebih dulu, baru user b,
>  sedangkan yang masuk hanya inputan user b, apakah karena scope user b lebih
>  tinggi dari user a … atau karena memang hanya bug saja"

Bug. Dan **bukan soal wewenang** — `boleh_kelola_draft` cuma menjawab
boleh/tidak, dan keduanya boleh. Yang menentukan hasilnya adalah **siapa yang
menyimpan terakhir**.

### Cara menyimpannya yang salah

`ubah_draft_kiriman` menerima **seluruh daftar** dari layar penyimpannya, lalu:

```sql
delete from dispatch_items where dispatch_id = ...;
insert ...   -- seluruh baris dari p_items
```

Layar B dibuka **sebelum** A menyimpan, jadi salinan di layar B masih memuat
Tomat = 0:

```
11:29:40  A simpan  -> Tomat 300 masuk
11:29:53  B simpan  -> seluruh isi dihapus, diisi ulang dari layar B
                       (Tomat kembali 0, Bayam 375 masuk)
```

Tidak ada galat. Keduanya melihat "Draft diperbarui". Satu-satunya yang tahu
ada yang hilang adalah A — kalau ia kebetulan membuka draftnya lagi dan ingat
apa yang ia ketik.

### Perbaikannya sudah ada di rumah sendiri

Draft **order** pernah punya bug yang sama persis, dan sudah diperbaiki di
`0145`: yang dikirim bukan seluruh daftar, melainkan **selisihnya** — baris
yang benar-benar disentuh orang itu. Baris yang cuma terlihat di layarnya
tidak ikut, jadi ia tidak bisa mengembalikan angka yang baru diketik orang
lain. `0195` membawa pola itu ke draft kiriman.

Dua hal berbeda dari draft order, dan keduanya menghapus data kalau disalin
mentah:

| | draft order | draft kiriman |
|---|---|---|
| qty 0 | barisnya tidak ada | **jawaban**: "diminta 10, dikirim 0" (`0132`) |
| keterangan per baris | tidak ada | ada, bisa disunting (`0157`) |

Jadi `susunPerubahanKiriman` mempertahankan nol dan ikut membandingkan
keterangan. Memakai `petaQty` milik draft order akan membuang setiap baris
"tidak dikirim" ke daftar **hapus**.

Catatan draft ikut: `null` berarti "jangan sentuh", jadi penyimpanan satu orang
tidak menimpa catatan yang baru ditulis orang lain.

Fungsi lama sengaja **dibiarkan hidup** — tab yang sudah terbuka di HP masih
memanggilnya, dan membuangnya membuat layar itu gagal total di tengah
penyusunan surat jalan. Ia berhenti dipakai sendirinya setelah semua orang
memuat ulang.

### Bugnya dibuktikan dulu

§0 tesnya menjalankan skenario dua pengguna itu di atas fungsi **sebelum**
`0195` dan menuntut Tomat kembali 0. Tanpa itu, §1–§8 bisa hijau untuk
perbaikan yang tidak memperbaiki apa pun.

### Di modul lain?

`audit-timpa-serentak.cjs` mencarinya secara struktural: setiap fungsi yang
menerima daftar `jsonb`, menghapus **seluruh** baris anak satu dokumen, lalu
mengisinya ulang. Enam ditemukan, dan audit ini **tidak melarang polanya** —
ia menuntut tiap pemakainya terdaftar beserta **alasan tertulis** kenapa
menimpa aman untuknya:

| fungsi | alasannya |
|---|---|
| `ubah_draft_kiriman` | jalur lama; jalur baru berbasis selisih (`0195`) |
| `update_stock_order` | jalur lama; jalur baru `ubah_draft_order` (`0145`) |
| `simpan_resep_utuh` | satu resep, satu penyunting |
| `ubah_nota_terima` | satu nota, satu penginput; `items` boleh `null` |
| `ubah_transfer_aset` | revisi satu admin atas dokumen yang sudah dikirim |
| `simpan_invoice_korporat` | satu invoice, satu dialog |
| impor bengkel (3) | mengganti isi per dokumen memang maksudnya |

Fungsi baru berbentuk sama akan merah sampai seseorang menuliskan alasannya —
itulah gunanya: memaksa pertanyaan *"kalau dua orang membukanya sekaligus?"*
ditanyakan sekali, bukan ditemukan di lapangan.

Yang **sudah aman** dan diperiksa ikut: order ke CK (selisih sejak `0145`),
dan cek/terima kiriman di outlet (`simpan_cek_kiriman`, `0142`) yang memang
sudah menulis per baris — judul migrationnya sendiri berbunyi "cek kiriman
bisa dicicil".

- [x] **Draft kiriman berbasis selisih** (`0195`) — tes PGlite 33 pemeriksaan (§0 membuktikan bugnya), tes murni 25, audit struktural, 17 sabotase

### Stock opname: sudah aman, dan bukan kebetulan

Pertanyaan yang sama untuk opname — jawabannya **ya, memang bisa diisi
beberapa orang sekaligus**, dan tidak ada yang hilang. Tiga hal yang
membuatnya begitu, masing-masing dipasang dengan sengaja:

| penjaga | tanpa itu |
|---|---|
| indeks unik parsial: **satu sesi terbuka per outlet** (`0085`) | dua orang membuka dua sesi, keduanya ditutup, penyesuaian stok diterapkan **dua kali** |
| **satu baris per (sesi, bahan)** + simpan **per bahan** (`catat_hitungan_opname`) | menyimpan berarti mengirim seluruh daftar, dan orang kedua mengembalikan hitungan orang pertama |
| layar hanya mengirim yang **benar-benar diketik** (`draft`, isian kosong dilewati) | kotak yang terisi dari server ikut terkirim, menulis ulang angka yang baru diketik orang lain |

Tambahan yang membuat tabrakan sungguhan tetap bisa ditelusuri: kalau dua
orang menghitung **bahan yang sama**, angka yang pertama disimpan ke
`sebelumnya` — bukan lenyap. Dan hitungan yang terkirim terlambat ke sesi yang
sudah ditutup ditolak dengan **berisik**: *"Opname ini sudah ditutup — buka
sesi baru untuk menghitung ulang."*

`buka_opname` juga tidak membuat sesi kedua: kalau sudah ada yang terbuka, ia
mengembalikan nomor yang sama. Orang kedua otomatis ikut sesi yang sedang
berjalan.

**Satu jebakan operasional yang tetap ada** (perilaku yang disengaja, bukan
bug): sejak `0182`, menutup sesi memperlakukan bahan yang **belum diisi**
sebagai 0 (habis). Kalau satu orang masih menghitung dan belum menekan Simpan
saat admin menutup sesinya, bahan yang belum tersimpan akan tercatat habis.
`pratinjau_tutup_opname` menyebutkan jumlahnya sebelum tombol ditekan —
bacalah angka itu, bukan dilewati.

Ketiga penjaga di atas ikut dijaga `audit-timpa-serentak.cjs` dan punya
sabotasenya sendiri, karena ketiganya bisa dicabut tanpa memunculkan satu pun
galat — yang berubah cuma angka stok, beberapa hari kemudian.

### Sesi opname yang dibiarkan terbuka beberapa hari

> "opname diinput tanggal 31, masih berjalan sampai tanggal 2 dan baru
>  ditutup. Apakah stok yang sudah berubah di tanggal 1 karena penjualan atau
>  pengiriman akan menyesuaikan, atau berubah sesuai opname yang diinput
>  tanggal 31?"

Jawabannya **tergantung bahannya sudah dihitung atau belum**, dan dua
jawabannya sengaja berbeda. `test-opname-sesi-lintas-hari.mjs` menguncinya
dengan angka.

**Bahan yang DIHITUNG — yang diterapkan SELISIHnya, bukan angkanya.**

```
30 Nov  stok sistem Tomat          100
31 Nov  dihitung fisik              92   -> disimpan: potret 100, hitungan 92
 1 Des  penjualan −20, kiriman +50       -> stok sistem 130
 2 Des  sesi ditutup                     -> koreksi = 92 − 100 = −8
                                            stok akhir 130 − 8 = 122
```

Hasilnya **122, bukan 92**. Pergerakan tanggal 1 Des tetap utuh. Angka 92
adalah kenyataan tanggal 31; menetapkannya sebagai stok tanggal 2 akan
menghapus penjualan dan kiriman tanggal 1 tanpa satu pun baris yang
menjelaskannya.

Potretnya **diperbarui tiap kali bahan itu dihitung ulang**, jadi menghitung
ulang tanggal 2 memakai sistem tanggal 2 — selisihnya tetap sezaman dengan
hitungannya. Angka hitungan yang lama pindah ke `sebelumnya`, tidak hilang.

**Bahan yang TIDAK dihitung sama sekali — dinolkan dari keadaan TERAKHIR.**

```
30 Nov  Cabe 25
 1 Des  kiriman masuk +15                -> 40
 2 Des  ditutup, Cabe tidak pernah dihitung -> koreksi −40, stok 0
```

Yang dipakai **40 (saat penutupan)**, bukan 25 (saat sesi dibuka) — kiriman
tanggal 1 ikut terhapus. Itu memang arti "dianggap habis" di `0182`:
yang dinolkan adalah keadaan terakhir, bukan keadaan saat sesinya dibuka.

**Tanggal koreksinya = tanggal PENUTUPAN.** Saldo per 31 Nov dan 1 Des tidak
berubah surut; koreksinya muncul di 2 Des. Jadi menutup sesi di bulan
berikutnya membuat koreksinya jatuh di bulan berikutnya juga — COGS bulan yang
sudah lewat tidak ikut terkoreksi. (Berbeda dengan **revisi** hasil opname di
`0155`, yang sengaja bertanggal `closed_at` sesi aslinya.)

**Akibat praktisnya:** makin lama sesi dibiarkan terbuka, makin jauh jarak
antara potret dan kenyataan — dan yang paling mahal bukan bahan yang dihitung,
melainkan yang **terlewat**: ia dinolkan berdasarkan stok saat penutupan,
termasuk barang yang baru masuk kemarin. Baca angka di `pratinjau_tutup_opname`
sebelum menekan Tutup.

## Kenapa clock out otomatisnya 8 jam untuk satu orang, 10 jam untuk yang lain (`0196`)

> "astried clock out otomatis setelah 8 jam, sedangkan iko permadi setelah 10
>  jam … apa karena beberapa orang memiliki multi BU sedangkan yang lain hanya
>  BU Admin saja?"

Bukan multi-BU, dan bukan orangnya. **Yang menentukan adalah setelan outlet
tempat ia clock in.**

Buktinya ada di data yang dilaporkan sendiri — satu orang, dua hari
berturut-turut:

| | outlet | masuk | ditutup | durasi |
|---|---|---|---|---|
| iko, 1 Des | Cibubur | 12.27 | 20.27 | **8 jam** |
| iko, 2 Des | Central Kitchen | 06.20 | 16.20 | **10 jam** |

Orang yang sama. Yang berbeda cuma outletnya. Pola yang sama berlaku untuk
semua nama di layar itu: semua yang absen di Cibubur dapat 8 jam (Astried,
Mayda, iko), semua yang di Central Kitchen dapat 10 (Seruni, iko).

`tutup_presensi_tertinggal` membaca `setelan_presensi(r.outlet_id)` — outlet
**fisik**, bukan `nbm_outlet_id`. Itu disengaja: yang menentukan sepanjang apa
satu hari kerja adalah tempat orangnya benar-benar bekerja; outlet basis
menentukan siapa yang **membayar**, dan itu pertanyaan yang berbeda.

### Kenapa dugaan "multi-BU" muncul, dan itu salah layar

Layar Setelan yang terbuka saat pertanyaannya muncul menampilkan outlet
**Admin** dengan jam kerja standar **14** — dan 14 tidak muncul di mana pun
pada rekap itu, karena tidak seorang pun clock in secara fisik di outlet
Admin. Outlet Cibubur dan Central Kitchen ada di BU lain, dengan setelannya
sendiri. Jadi layar yang sedang dibaca memang bukan layar yang menentukan.

### Yang diperbaiki: bukan perilakunya, tapi cara melihatnya

Jam keluarnya, pemicunya, dan seluruh aturannya **persis sama** dengan `0138`.
Yang berubah hanya kalimatnya — dan sekarang kalimat itu ditulis di barisnya,
bukan disembunyikan di tooltip:

```
⏱ otomatis
ditutup setelah jam kerja standar 8 jam (setelan outlet Cibubur)
```

```
⏱ otomatis
ditutup di jam pulang shift Pagi (15:00)
```

Outlet yang belum punya setelan mengatakannya apa adanya ("bawaan sistem,
outlet X belum diatur") — bukan menyebut angka tanpa asal-usul. Panel Setelan
juga kini menyebut bahwa yang berlaku adalah setelan outlet **tempat absen**,
bukan outlet basis.

Tooltip lamanya hanya terbaca di desktop, dan hanya kalau kursornya kebetulan
berhenti di situ; di HP ia tidak pernah terbaca sama sekali.

### Tesnya menutup jalur "kebetulan benar"

§3 memberi outlet basis angka yang mencolok berbeda (14) lalu **menuntut tidak
satu pun baris ditutup pada 14 jam**. Tanpa pemeriksaan itu, 8 dan 10 bisa
saja benar karena sebab lain, dan perubahan yang diam-diam memakai outlet
basis tidak akan ketahuan.

- [x] **Alasan tutup otomatis menyebut angkanya** (`0196`) — tes PGlite 5 bagian, satu orang dua outlet sebagai buktinya

---

## Order Sayur: jalur supplier yang terpisah dari order CK (`0197`, `0198`)

> "outlet butuh order sayuran, pihak CK menerima order melalui fitur pengiriman
> di berjaya hub, sedangkan pembelian sayur ini langsung dikirim via WA oleh CK
> ke supplier … ini memakan waktu dan rawan miss, jadi saya ingin alurnya,
> outlet paham mana bahan yang diorderkan ke supplier oleh CK, lalu CK hanya
> perlu tarik kirim via whatsapp, dan teksnya langsung diteruskan ke whatsapp
> supplier"

### Yang dipindahkan satu keputusan, bukan satu tombol

Sebelum ini order outlet berisi dua hal yang tercampur: bahan yang **diambil
dari stok CK**, dan bahan yang **harus dibeli dulu ke supplier**. Satu daftar,
satu nomor dokumen, dan tidak ada apa pun yang membedakan keduanya.

Pemisahannya dikerjakan ulang setiap hari oleh orang CK — dari ingatan, sambil
mengerjakan hal lain, atas daftar yang ditulis orang lain. Itu bukan pekerjaan
yang bisa dibuat lebih cepat; ia pekerjaan yang **tidak seharusnya ada**, karena
yang paling tahu jawabannya adalah outlet yang memesannya.

Jadi yang dipindahkan adalah keputusan itu, dan ia harus terlihat sebagai
**dokumen yang berbeda sejak awal**. Satu centang "beli ke supplier" di pojok
form yang sama akan terlewat, dan pemilahannya jatuh kembali ke CK.

### Dua draft sekaligus, dan itu memerlukan perubahan indeks

Indeks 0111 mengikat pasangan `(outlet, CK)`:

```sql
unique (from_outlet_id, to_outlet_id) where status = 'draft'
```

Dibiarkan apa adanya, order sayur **ditolak** selama draft reguler masih hidup —
dan tombolnya akan berbunyi galat yang tidak bisa ditebak siapa pun. Jadi
indeksnya diganti, bukan ditambahi:

```sql
drop index if exists stock_orders_satu_draft;
create unique index stock_orders_satu_draft_per_jenis
  on stock_orders(from_outlet_id, to_outlet_id, jenis) where status = 'draft';
```

Satu draft **per jenis**: dua dokumen berjalan bersamaan, dan tetap tidak
mungkin ada dua nomor untuk satu pesanan. Nomornya ikut membedakan — `SY-` dan
`OR-` — karena dua dokumen yang berbeda maksudnya dan bernomor sepola adalah
cara tercepat keduanya tertukar saat disebut lewat WhatsApp.

### Daftar bahannya DISETEL, dan itu permintaannya sendiri

> "bahan yang tampil hanya di kategori Bahan Kitchen dan sub kategori fresh food
> (mungkin ini bisa diatur secara admin di admin portal, tidak di hardcode)"

Menulis saringannya di layar lebih singkat, dan salah. Hari ini "fresh food"
benar; begitu ada "sayur beku" atau "buah", Admin BU akan menambahnya di Master
Produk dan **tidak melihat apa pun berubah**. Setelan yang berpura-pura bekerja
adalah bentuk kebohongan yang paling mahal di repo ini.

Jadi daftarnya tinggal di `order_sayur_subkategori` (per BU), diubah lewat
`atur_subkategori_sayur()`, dan dibaca layar lewat `produk_sayur()`. Pencocokan
ke `products.subcategory` **tidak peka huruf besar-kecil**: daftar itu diketik
tangan, dan "Fresh Food" vs "fresh food" bukan perbedaan yang pantas membuat
staff melihat daftar kosong.

Panel setelannya di **Admin Portal → Pengiriman**, bukan di Master Produk: yang
disetel bukan sifat produknya melainkan **jalur pengadaannya**. Panelnya
menyebut **berapa bahan yang kena** sesudah disimpan, dan menyebut `0` sebagai
**masalah** — salah ketik (`freshfood`) tersimpan dengan sukses, dan tanpa angka
itu baru terasa di tangan staff berjam-jam kemudian.

### Pembatasannya di server, bukan di dropdown

Penyaring dropdown menolong orang yang memakainya; ia tidak menjaga datanya.
Satu PWA lama di HP staff, atau satu tab yang terbuka sebelum setelannya
berubah, dan bahan non-sayur masuk ke dokumen yang akan diteruskan ke supplier.

Trigger `tolak_bahan_bukan_sayur()` berjalan `before insert or update` di
`stock_order_items`. **UPDATE ikut**, dan itu bukan kelengkapan: tanpanya,
barisnya bisa dibuat di order reguler lalu `order_id`-nya dipindahkan — pintu
belakang yang terbuka lebar.

### Keterangan per baris (`0198`) — yang membuat teks supplier berguna

Order reguler tidak pernah memerlukannya: "Ayam 5 kg" dari stok CK sudah lengkap
artinya. Sayur tidak begitu. Yang membedakan order yang benar dari order yang
harus diulang adalah kalimat kecil di sebelah jumlahnya: *"jangan terlalu
matang"*, *"yang kecil saja"*, *"pisang kepok, bukan ambon"*.

Selama ini kalimat itu hidup di percakapan WhatsApp antara outlet dan CK — dan
justru percakapan itulah yang hendak dihapus. Tanpa kolom ini, teks yang
diteruskan CK ke supplier adalah daftar "nama + jumlah" yang kehilangan separuh
maksudnya, dan percakapan WA-nya kembali dengan sendirinya. Fiturnya akan
terlihat jalan, sementara pekerjaan yang hendak dihilangkan tetap ada.

`ubah_draft_order` memakai aturan yang sama dengan 0157 & 0195: kunci
`keterangan` yang **ADA** dipakai apa adanya (termasuk kosong = sengaja
dihapus), yang **TIDAK ADA** berarti *jangan sentuh*. Tanpa cabang itu, HP yang
cuma mengubah jumlah akan menghapus kalimat rekannya — lost update yang
bentuknya lebih halus daripada 0145, karena **jumlahnya tetap benar** dan yang
hilang cuma kalimatnya.

### Teks yang sampai ke supplier

`pesan-order-sayur.js` menyusunnya, dan tiga keputusannya lahir dari satu fakta:
yang membacanya sedang di pasar jam empat pagi, di WhatsApp, tanpa kolom dan
tanpa tooltip.

1. **Satuan wajib ikut.** "Tomat 3" bisa tiga buah atau tiga kilo, dan tebakan
   yang salah baru ketahuan saat barangnya sampai — sudah dibeli, sudah dibayar.
2. **Tanpa harga, kode internal, atau nama outlet.** Tiap baris yang supplier
   tidak perlukan menambah peluang baris yang ia perlukan terlewat.
3. **Catatan per baris ikut.** Lihat di atas.

Sebelum dikirim, layar menyebut berapa baris yang **belum berjumlah** dan berapa
yang **tanpa satuan** — pertanyaan yang tidak terjawab oleh teks pesannya
sendiri, karena di sana baris tanpa jumlah cuma tertulis `-` di antara puluhan
baris lain.

Tombolnya ada di **kedua sisi** (outlet & CK) dan **hanya pada order sayur**: di
order reguler tidak ada supplier yang perlu dikabari, dan tombol yang
menghasilkan teks tak berguna membuat yang di order sayur ikut tidak dipercaya.
Isinya **diambil ulang dari server** saat tombolnya ditekan — daftar yang sedang
tergambar bisa sudah tertinggal, dan teks yang kurang satu baris akan sampai ke
supplier tanpa ada yang tahu ada yang hilang.

### Di sisi CK, kartunya berbicara berbeda

Kalimat bawaan di kartu order masuk menyuruh CK mengisi "sebanyak yang
benar-benar berangkat" — dari stoknya. Di order sayur barangnya **belum ada**
saat kartu itu dibuka. Membiarkan kalimat yang sama berdiri di sana akan membuat
CK mengisi kotaknya lebih dulu lalu menyesuaikan belanjanya ke angka yang sudah
tertulis — kebalikan dari alur yang diminta. Jadi kartu sayur menyebut urutannya
sendiri: **kirim ke supplier dulu, timbang, baru isi "Dikirim"**.

Keterangan dari outlet masuk sebagai **nilai awal** kotak keterangan surat
jalan, bukan placeholder: placeholder hilang begitu kotaknya disentuh, dan yang
tercetak jadi kosong.

### Yang sengaja TIDAK dilakukan

Tidak ada nomor supplier yang disimpan, dan tidak ada pengiriman WhatsApp
otomatis. Yang diminta adalah **menyalin teks**; menyimpan daftar supplier
berarti satu master data baru beserta seluruh pertanyaan yang mengikutinya (siapa
yang mengubahnya, supplier mana untuk bahan apa, apa yang terjadi kalau
nomornya basi) untuk masalah yang tidak ada.

Barangnya tetap sampai ke outlet lewat **surat jalan CK** seperti biasa —
jalurnya `supplier → CK → outlet`, bukan jalur baru. Stok CK tidak dilewati dan
tidak dibuat pengecualian apa pun untuknya.

### Verifikasinya

- `tools/test-migrasi-0197.mjs` — 29 pemeriksaan: dua draft sekaligus, satu per
  jenis (termasuk insert langsung yang ditolak indeks), awalan `SY-`/`OR-`,
  penolakan server pada INSERT **dan** UPDATE, sub-kategori per BU tanpa peduli
  huruf besar-kecil, penolakan "belum disetel" yang menunjuk jalannya, wewenang,
  dan idempotensi.
- `tools/test-migrasi-0198.mjs` — 15 pemeriksaan, termasuk **kebocoran antar
  putaran loop**: baris pertama membawa keterangan, baris kedua tidak, dan yang
  kedua tidak boleh mewarisi kalimat yang pertama.
- `tools/test-pesan-order-sayur.mjs` — 14 pemeriksaan teksnya.
- `tools/audit-order-sayur.cjs` + `tools/sabotase-order-sayur.mjs` — 24 sabotase,
  semuanya tertangkap.

Empat audit lama ikut diperketat karena fitur ini membuat kebohongannya terlihat:
`audit-draft-gabung` dan `audit-keterangan-kiriman` mencari polanya di **seluruh
berkas** sementara jalurnya sudah ada dua — jadi satu jalur bisa dirusak
seluruhnya dan jalur lain menutupinya; `audit-draft-order-outlet` memeriksa isi
**berkas 0111** untuk indeks yang sudah digantikan 0197, dan hanya memeriksa satu
dari dua tombol pembuka draft; `audit-outlet-tulis` mempercayai alasan
pengecualian "menulis tapi dijaga" tanpa membuktikan penjaganya benar-benar
dipanggil.

### Revisi: sub-kategori DIPILIH, tidak diketik

> "saya ingin model dropdown untuk pemilihan sub kategori, dan tetap bisa lebih
> dari 1 sub kategori untuk memudahkan pemilihan"

Versi pertama panelnya satu kotak teks berkoma, dan kotak itu menuntut admin
**mengingat ejaan yang dipakai Master Produk**. `freshfood`, `Fresh  Food`,
`fresh-food` — semuanya tersimpan **dengan sukses**, dan semuanya menghasilkan
daftar bahan kosong di tangan staff berjam-jam kemudian. Daftar pilihan
menghapus seluruh kelas kesalahan itu: yang bisa dipilih hanyalah ejaan yang
memang ada di produk.

Dropdown ber-**centang**, bukan `<select multiple>`: di desktop, satu klik biasa
pada `<select multiple>` menghapus seluruh pilihan lain tanpa peringatan, dan
ctrl+klik bukan pengetahuan yang dimiliki semua orang.

Empat hal yang membuatnya tidak berbohong:

1. **Jumlah bahan per sub-kategori ikut di tiap baris.** `fresh food (24)` dan
   `fresh food (0)` adalah perbedaan antara setelan yang bekerja dan setelan
   yang *terlihat* bekerja — tanpa angkanya keduanya tampak sama persis.
   Jumlah totalnya berubah saat dicentang, **sebelum** disimpan: angka dari
   server baru datang sesudahnya, dan itu terlambat untuk pertanyaan "kalau aku
   centang ini, kena apa saja?".
2. **Pilihan tersimpan yang tidak ada lagi di Master Produk tetap muncul**,
   ditandai merah. Kalau ia dibuang dari daftar begitu saja, membuka layar lalu
   menekan Simpan tanpa menyentuh apa pun akan **menghapusnya diam-diam** — dan
   penyebab paling wajarnya bukan salah ketik, melainkan produknya yang baru
   dinonaktifkan.
3. **Gagal memuat mematikan tombol Simpan.** Menyimpan di atas daftar yang tidak
   lengkap menghapus setelan yang sudah ada; layarnya tidak digambar separuh.
4. **Mengosongkan daftar ditanyakan dulu.** Ia mematikan Order Sayur untuk
   seluruh outlet di BU ini, dan dari sisi layar terlihat sama saja dengan
   perubahan biasa: satu centang terakhir dilepas, satu tombol ditekan. Yang
   merasakannya adalah staff di outlet, besok pagi.

Produk **nonaktif** dan **produk jadi** tidak ikut dihitung — `produk_sayur()`
di server juga menyaring keduanya, dan angka yang menjanjikan bahan yang tidak
akan pernah muncul lebih buruk daripada tidak ada angka.

Diverifikasi `tools/test-pilihan-subkategori.mjs` (15 pemeriksaan) dan 10
sabotase tambahan di `tools/sabotase-order-sayur.mjs`.

- [x] **Order Sayur: jalur supplier terpisah** (`0197`) — dokumennya terpisah & dijaga indeks, daftar bahannya disetel per BU
- [x] **Sub-kategori dipilih dari daftar**, bukan diketik — jumlah bahannya terlihat sebelum disimpan
- [x] **Keterangan per baris di draft order** (`0198`) — kalimat yang menentukan barangnya benar ikut ke teks supplier

---

## Outlet bisa menumpuk order di meja CK (`0199`)

> "apakah outlet bisa membuat lebih dari 1 draft order apabila berbeda hari
> padahal draft order sebelumnya belum diproses oleh CK? … CK akan kebingungan
> memproses banyak nomor order … jika tgl 5 ada order, tgl 6 CK prepare, tgl 7
> pengiriman, maka bila di tanggal 6 masih ada order baru masuk maka prepare
> nya CK akan kacau"

**Bisa.** Dan buktinya ada di layar Order Masuk CK: `OR-261205-AA46` dan
`OR-261206-6E48`, dua-duanya dari AB Gading Serpong, dua-duanya menunggu.

### Kuncinya lepas tepat pada saat ia paling diperlukan

Indeks parsial 0111 (dan 0197) hanya mengikat status `draft`:

```sql
unique (from_outlet_id, to_outlet_id, jenis) where status = 'draft'
```

Begitu outlet menekan **Kirim ke CK**, statusnya pindah ke `open` dan barisnya
**keluar dari indeks**. Detik itu juga outlet bebas membuat draft baru.

Yang membuatnya berbahaya: ordernya baru jadi `fulfilled` saat **surat jalannya
dikirim** (0103) — bukan saat CK membacanya, bukan pula saat CK membuat draft
SJ. Sepanjang siklus `order tgl 5 → prepare tgl 6 → kirim tgl 7` ia berstatus
`open` selama tiga hari penuh. Persis jendela yang dipakai order kedua untuk
masuk, dan persis hari saat CK sedang menimbang barang untuk yang pertama.

Peringatannya sebenarnya sudah ada sejak 0145 — *"order sudah dikirim ke CK dan
belum diproses, periksa dulu isinya sebelum memesan lagi"* — berdiri tepat di
atas tombolnya, dan tetap dilewati. Wajar: orang yang memegang daftar kebutuhan
hari ini tidak punya pilihan lain selain menekannya. **Peringatan yang tidak
menawarkan jalan lain adalah peringatan yang dibaca sekali lalu dilewati
selamanya.**

### Penjagaannya: trigger, bukan indeks

Yang paling rapi secara bentuk adalah memperlebar indeksnya ke
`where status in ('draft','open')` — dan itu **tidak bisa dipasang**. Datanya
sudah memuat pelanggarannya (dua `open` sekaligus, keadaan yang memang sah
sampai hari ini), jadi `create unique index` akan gagal, migrationnya berhenti
separuh, dan satu-satunya jalan keluar adalah menghapus atau mengubah pesanan
orang diam-diam.

`trg_tolak_order_berjalan_ganda` menolak yang **baru** tanpa menyentuh yang
lama. Pelanggaran yang sudah terlanjur ada selesai sendiri begitu surat jalannya
dikirim; sampai itu terjadi, migrationnya **menyebutkannya lewat `raise notice`**
supaya yang menjalankannya tahu aturannya belum berlaku penuh di outlet itu.

Dua jalur ditutup, dan keduanya perlu:

| jalur | kenapa |
| --- | --- |
| `INSERT` draft baru | jalur utamanya |
| `UPDATE` draft → `open` | draft yang **sudah menggantung** sebelum 0199 tetap akan mendarat di meja CK sebagai nomor kedua |

Tanpa yang kedua, aturannya baru benar-benar berlaku entah kapan.

### Empat hal yang sengaja TIDAK ikut terkunci

1. **Draft yang sudah ada.** Ia justru tempat yang benar untuk menaruh pesanan
   berikutnya, dan tombolnya membukanya. Yang dikunci adalah membuat **nomor
   baru**.
2. **Outlet lain & CK lain.** Kuncinya per pasangan outlet–CK, bukan per CK.
3. **Order sayur vs reguler.** Dua jalur yang berbeda (dibelikan supplier vs
   diambil dari stok CK) dan tidak pernah disiapkan bersamaan oleh orang yang
   sama.
4. **Menyunting order yang sedang berjalan.** Trigger yang memeriksa setiap
   UPDATE akan menolak order berjalan karena keberadaan **dirinya sendiri** —
   layar edit dan catatan mati total tanpa ada yang mengerti kenapa.

Order lama yang belum punya kolom `jenis` di-`coalesce` ke `'reguler'` di kedua
sisi. Tanpa itu perbandingannya jadi NULL dan seluruh penjagaan diam-diam tidak
berlaku untuk mereka — bentuk kegagalan yang paling sulit dilihat.

### Di layar: tombolnya mati, dan mengatakan kenapa

```
🔒 Order OR-261205-AA46 belum selesai
```

Tombol kelabu tanpa sebab terbaca sebagai aplikasi yang rusak, dan yang
berikutnya terjadi adalah ditekan berkali-kali lalu menelepon admin. Kalimat di
atasnya menyebut **tiga hal**: apa yang sedang berjalan, kenapa dikunci, dan apa
yang bisa dilakukan sekarang — yang ketiga paling sering hilang, dan tanpanya
orangnya berhenti di layar itu tanpa tahu harus apa.

Jalan keluarnya tetap ada dan disebut di pesannya: tunggu surat jalannya
berangkat, minta CK menambahkan yang terlupa saat menyiapkan, atau **batalkan**
order itu dan susun ulang (tombol Batalkan sudah ada sejak 0111).

Keadaan kedua kartu kini dihitung **per jenis** (`saringJenis`) — sebelumnya
`keadaanOrderKeCk` menerima seluruh daftar, jadi draft sayur yang terbuka
membuat kartu order reguler mengaku sudah punya draft.

### Verifikasinya

`tools/test-migrasi-0199.mjs` — 31 pemeriksaan, dibuka dengan **membuktikan
celahnya dulu**: order kedua dibuat sebelum 0199 dipasang, dan harus berhasil.
Tanpa langkah itu, §2 bisa hijau karena indeks parsial lama yang kebetulan
menolak, bukan karena aturan barunya bekerja.

Ditambah `tools/audit-satu-order-berjalan.cjs`,
`tools/sabotase-satu-order-berjalan.mjs` (21 sabotase, semuanya tertangkap), dan
§L + §J di `tools/test-draft-outlet.mjs`.

Satu tes lama ikut dibereskan: `test-migrasi-0196` §5 menuntut durasi `2.00`
persis, padahal `end_time` bertipe `time` memotong detik — ia lulus atau gagal
tergantung detik ke berapa tes dijalankan. Merah yang berpindah-pindah adalah
merah yang lama-lama diabaikan.

- [x] **Satu order berjalan per outlet-CK-jenis** (`0199`) — kuncinya lepas saat surat jalan berangkat, bukan saat hari berganti
