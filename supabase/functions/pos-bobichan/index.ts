// supabase/functions/pos-bobichan/index.ts
// Deploy: supabase functions deploy pos-bobichan --no-verify-jwt
//
// =========================================================
// SATU-SATUNYA PINTU POS BOBICHAN KE BERJAYA HUB
// =========================================================
//
// Bobichan adalah halaman statis di Netlify yang dipakai tanpa login. Supaya
// bisa menulis ke Berjaya Hub, ia selama ini menyimpan email + password akun
// service DI DALAM `index.html` — berkas yang dikirim utuh ke browser setiap
// orang yang membuka alamatnya. Siapa pun yang menekan "view source" membaca
// kredensialnya dalam hitungan detik, tanpa alat apa pun.
//
// Dan akun itu ternyata ber-role `bu_admin` di BU Cafe. Jadi yang terbuka
// bukan cuma "mencatat penjualan": harga, resep beserta takarannya, produk,
// seluruh riwayat omzet, kas yang terbaca admin BU, dan kode OTP tugas luar —
// semuanya bisa dibaca dan sebagian bisa diubah, dari mana saja.
//
// Fungsi ini memindahkan kredensial itu ke server. Yang sampai ke browser
// tinggal alamat fungsi ini dan beberapa kata kerja yang sempit:
// menu, stok, catat, batal, laporan — semuanya terkunci pada satu outlet.
//
// =========================================================
// KENAPA LOGIN, BUKAN SERVICE ROLE
// =========================================================
//
// Pola lazim di repo ini (`submit-reservation`) memakai service role, yang
// MELEWATI seluruh RLS. Di sini sengaja tidak: fungsi ini login memakai akun
// POS yang sama seperti sebelumnya, lalu memanggil RPC dengan tokennya.
//
// Akibatnya seluruh aturan yang sudah ada tetap berlaku apa adanya —
// `record_sales` tetap memeriksa scope dan `allow_sales`, `hapus_penjualan`
// tetap memeriksa `boleh_ubah_penjualan`, dan `created_by` tetap terisi akun
// POS, bukan "sistem". Kalau besok akunnya diturunkan jadi `staff` di outlet
// CK saja, pembatasan itu langsung berlaku di sini tanpa satu baris pun
// berubah.
//
// Service role akan membuat fungsi ini lebih berkuasa daripada yang
// digantikannya — kebalikan dari maksudnya.
//
// =========================================================
// YANG TIDAK DIJANJIKAN FUNGSI INI
// =========================================================
//
// Alamat fungsi ini tetap ada di kode halaman Bobichan, dan `POS_APP_KEY` di
// bawah ikut terbaca di sana. Jadi kunci itu BUKAN rahasia: ia hanya
// menyaring orang yang menemukan alamat fungsinya tanpa pernah membuka
// halamannya (dari log jaringan, tangkapan layar, atau pemindai alamat).
//
// Yang benar-benar berubah adalah BESAR KERUSAKANNYA. Sebelumnya: seluruh
// kekuasaan admin BU Cafe. Sesudahnya: paling jauh menyisipkan atau
// membatalkan penjualan di satu outlet, pada rentang hari yang dibatasi.
// Resep, harga, kas, dan outlet lain tidak terjangkau sama sekali — bahkan
// oleh orang yang menyalin seluruh isi halaman Bobichan.
//
// Kalau suatu hari jejak "siapa yang mencatat" dibutuhkan, jawabannya tetap
// login kasir — bukan fungsi ini.

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;

// Kredensial akun POS. HANYA ada di sini, tidak pernah dikirim ke browser.
const POS_EMAIL = Deno.env.get('POS_EMAIL') ?? '';
const POS_PASSWORD = Deno.env.get('POS_PASSWORD') ?? '';

// Batas wilayah fungsi ini. Dipasang sebagai setelan, bukan diterima dari
// pemanggil: badan permintaan datang dari browser dan bisa ditulis ulang
// siapa pun. BU/outlet yang datang dari luar berarti fungsi ini bisa dipakai
// menulis ke outlet mana pun di seluruh organisasi.
const POS_BU_ID = Deno.env.get('POS_BU_ID') ?? '';
const POS_OUTLET_ID = Deno.env.get('POS_OUTLET_ID') ?? '';

// Penyaring kasar, bukan rahasia — lihat catatan di kepala berkas.
const POS_APP_KEY = Deno.env.get('POS_APP_KEY') ?? '';

// Pembatalan dibatasi beberapa hari ke belakang.
//
// Tanpa batas ini, satu permintaan berulang bisa menghapus seluruh riwayat
// penjualan outlet itu — dan penghapusannya sah secara aturan, jadi tidak ada
// yang menghalangi. Koreksi yang lebih lama dari ini memang sudah seharusnya
// lewat Admin Portal, tempat jejaknya ikut tercatat.
const BATAS_BATAL_HARI = 7;

// Satu transaksi kasir tidak masuk akal berisi ratusan baris. Batas ini
// menutup permintaan raksasa yang menghabiskan waktu fungsi.
const MAKS_ITEM = 100;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-pos-key',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json', ...CORS } });

// ---------------------------------------------------------
// Token akun POS, di-cache selama isolate-nya hidup.
// ---------------------------------------------------------
let token: string | null = null;
let tokenExpiry = 0;

async function posToken(): Promise<string> {
  const now = Date.now();
  // Disegarkan 60 detik SEBELUM kedaluwarsa: token yang kedaluwarsa di tengah
  // jalan membuat penjualan gagal pada saat kasir menekan tombol, dan itu
  // kegagalan yang paling tidak bisa diperbaiki oleh orangnya sendiri.
  if (token && now < tokenExpiry - 60_000) return token;

  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: POS_EMAIL, password: POS_PASSWORD })
  });
  if (!res.ok) {
    // Isi balasannya TIDAK diteruskan ke pemanggil: ia bisa menyebutkan
    // keberadaan akun. Yang keluar cuma kalimat umum; sebab aslinya ke log.
    console.error('pos-bobichan: login akun POS gagal', res.status, await res.text());
    throw new Error('Backend presensi/penjualan sedang tidak bisa dihubungi.');
  }
  const data = await res.json();
  token = data.access_token as string;
  tokenExpiry = now + Number(data.expires_in ?? 3600) * 1000;
  return token!;
}

async function rpc(nama: string, args: Record<string, unknown>) {
  const t = await posToken();
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${nama}`, {
    method: 'POST',
    headers: {
      apikey: ANON_KEY,
      Authorization: `Bearer ${t}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(args)
  });
  const teks = await res.text();
  let hasil: unknown;
  try {
    hasil = teks ? JSON.parse(teks) : null;
  } catch {
    hasil = teks;
  }
  if (!res.ok) {
    // Pesan dari database SENGAJA diteruskan apa adanya ke kasir.
    //
    // Kalimat-kalimatnya memang ditulis untuk dibaca orang ("Harga jual belum
    // disetting untuk outlet ini: Ayam Kecombrang"), dan menggantinya dengan
    // "terjadi kesalahan" akan membuang satu-satunya petunjuk yang bisa
    // ditindaklanjuti kasir saat itu juga.
    const pesan =
      (hasil as { message?: string; error?: string } | null)?.message ??
      (hasil as { error?: string } | null)?.error ??
      (typeof hasil === 'string' ? hasil : 'Permintaan ditolak database.');
    throw new Error(pesan);
  }
  return hasil;
}

async function pilih(path: string) {
  const t = await posToken();
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${t}` }
  });
  if (!res.ok) throw new Error(await res.text());
  return await res.json();
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TANGGAL = /^\d{4}-\d{2}-\d{2}$/;

/** Selisih hari antara tanggal ISO dan hari ini menurut WIB. */
function umurHari(tgl: string): number {
  const hariIni = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  return Math.round((Date.parse(hariIni) - Date.parse(tgl)) / 86_400_000);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  // Setelan yang belum lengkap TIDAK boleh diam-diam berjalan sebagian.
  //
  // Tanpa pemeriksaan ini, `POS_OUTLET_ID` yang lupa diisi membuat seluruh
  // permintaan ditolak dengan kalimat yang menunjuk ke arah yang salah
  // ("outlet tidak valid"), dan yang dicari orang adalah datanya — bukan
  // setelan fungsinya.
  for (const [nama, nilai] of [
    ['POS_EMAIL', POS_EMAIL],
    ['POS_PASSWORD', POS_PASSWORD],
    ['POS_BU_ID', POS_BU_ID],
    ['POS_OUTLET_ID', POS_OUTLET_ID]
  ]) {
    if (!nilai) {
      console.error(`pos-bobichan: secret ${nama} belum diisi`);
      return json({ error: `Fungsi POS belum disetel lengkap (${nama}). Hubungi admin.` }, 500);
    }
  }

  if (POS_APP_KEY && req.headers.get('x-pos-key') !== POS_APP_KEY) {
    return json({ error: 'Aplikasi tidak dikenali.' }, 401);
  }

  // deno-lint-ignore no-explicit-any
  let b: any;
  try {
    b = await req.json();
  } catch {
    return json({ error: 'Format permintaan tidak valid.' }, 400);
  }

  const aksi = String(b?.aksi ?? '');

  try {
    // -----------------------------------------------------
    // STOK — hanya baca, hanya outlet ini.
    // -----------------------------------------------------
    if (aksi === 'stok') {
      const ids: string[] = Array.isArray(b.product_ids) ? b.product_ids.filter((x: unknown) => UUID.test(String(x))) : [];
      if (!ids.length) return json({ error: 'Daftar produk kosong.' }, 400);
      if (ids.length > MAKS_ITEM) return json({ error: 'Daftar produk terlalu panjang.' }, 400);

      const rows = (await pilih(
        `stock_movements?outlet_id=eq.${POS_OUTLET_ID}&product_id=in.(${ids.join(',')})&select=product_id,qty_delta`
      )) as Array<{ product_id: string; qty_delta: string }>;

      const stok: Record<string, number> = {};
      for (const r of rows) stok[r.product_id] = (stok[r.product_id] ?? 0) + Number(r.qty_delta);
      return json({ stok });
    }

    // -----------------------------------------------------
    // MENU — daftar menu + harga kanalnya, untuk layar kasir.
    //
    // Hanya produk ber-`tampil_pos` yang sudah punya harga berlaku. Aturan
    // harganya (kanal dulu, lalu jatuh ke harga dasar) dikerjakan `menu_pos`
    // di database — bukan disalin ke POS, supaya tidak ada dua tempat yang
    // harus selalu sepakat soal harga mana yang berlaku.
    // -----------------------------------------------------
    if (aksi === 'menu') {
      const tanggal = String(b.tanggal ?? '');
      const kanal = b.kanal == null ? null : String(b.kanal);
      const menu = await rpc('menu_pos', {
        p_outlet: POS_OUTLET_ID,
        p_kanal: kanal,
        p_tanggal: TANGGAL.test(tanggal) ? tanggal : null
      });
      // Kanal ikut dikirim supaya tombol jenis order di kasir memakai nama dan
      // urutan yang diatur admin — bukan daftar yang dipatok di dalam POS dan
      // menyimpang diam-diam begitu ada kanal baru.
      const kanalAktif = await pilih(
        `sales_channels?business_unit_id=eq.${POS_BU_ID}&aktif=is.true&select=kode,nama,komisi_percent,urutan&order=urutan.asc,nama.asc`
      );
      return json({ menu, kanal: kanalAktif });
    }

    // -----------------------------------------------------
    // LAPORAN — rekap satu tanggal di outlet ini.
    // -----------------------------------------------------
    if (aksi === 'laporan') {
      const tanggal = String(b.tanggal ?? '');
      if (!TANGGAL.test(tanggal)) return json({ error: 'Tanggal tidak sah.' }, 400);

      const rows = (await pilih(
        `sales?outlet_id=eq.${POS_OUTLET_ID}&sale_date=eq.${tanggal}` +
          `&select=qty,unit_price,revenue,revenue_bersih,komisi_percent,products!product_id(name),sales_channels!channel_id(nama)`
      )) as Array<{
        qty: string;
        unit_price: string;
        revenue: string;
        revenue_bersih: string;
        products?: { name?: string } | null;
        sales_channels?: { nama?: string } | null;
      }>;

      // Digabungkan per (menu, kanal), bukan per baris: kasir membaca rekap
      // untuk tahu "hari ini terjual berapa", bukan untuk menelusuri setiap
      // transaksi — itu urusan Admin Portal.
      const peta = new Map<string, { nama: string; kanal: string; qty: number; kotor: number; bersih: number }>();
      for (const r of rows) {
        const nama = r.products?.name ?? '(menu terhapus)';
        const kanal = r.sales_channels?.nama ?? 'Tanpa kanal';
        const k = `${nama}||${kanal}`;
        const a = peta.get(k) ?? { nama, kanal, qty: 0, kotor: 0, bersih: 0 };
        a.qty += Number(r.qty);
        a.kotor += Number(r.revenue ?? 0);
        a.bersih += Number(r.revenue_bersih ?? r.revenue ?? 0);
        peta.set(k, a);
      }
      const baris = [...peta.values()].sort((x, y) => x.nama.localeCompare(y.nama));
      return json({
        baris,
        total_kotor: baris.reduce((a, r) => a + r.kotor, 0),
        total_bersih: baris.reduce((a, r) => a + r.bersih, 0)
      });
    }

    // -----------------------------------------------------
    // CATAT — satu transaksi kasir.
    // -----------------------------------------------------
    if (aksi === 'catat') {
      const ref = String(b.ref ?? '');
      const tanggal = String(b.tanggal ?? '');
      if (!UUID.test(ref)) return json({ error: 'Penanda transaksi tidak sah.' }, 400);
      if (!TANGGAL.test(tanggal)) return json({ error: 'Tanggal tidak sah.' }, 400);

      // Tanggal masa depan ditolak: ia menggeser penjualan ke periode yang
      // belum ditutup dan tidak akan pernah ketahuan dari rekap harian.
      if (umurHari(tanggal) < 0) return json({ error: 'Tanggal penjualan tidak boleh di masa depan.' }, 400);

      const items = Array.isArray(b.items) ? b.items : [];
      if (!items.length) return json({ error: 'Tidak ada item yang dijual.' }, 400);
      if (items.length > MAKS_ITEM) return json({ error: 'Terlalu banyak item dalam satu transaksi.' }, 400);

      const bersih = items.map((it: { product_id?: unknown; qty?: unknown }) => {
        const pid = String(it?.product_id ?? '');
        const qty = Number(it?.qty);
        if (!UUID.test(pid)) throw new Error('Ada menu dengan penanda tidak sah.');
        if (!Number.isFinite(qty) || qty <= 0) throw new Error('Jumlah terjual harus lebih dari 0.');
        return { product_id: pid, qty };
      });

      const kanal = b.kanal == null ? null : String(b.kanal);

      const hasil = await rpc('record_sales', {
        p_bu: POS_BU_ID,
        p_outlet: POS_OUTLET_ID,
        p_date: tanggal,
        p_items: bersih,
        p_ref: ref,
        p_kanal: kanal
      });
      return json({ hasil });
    }

    // -----------------------------------------------------
    // BATAL — membatalkan penjualan satu transaksi (atau satu menu di
    // dalamnya), dibatasi outlet ini dan beberapa hari ke belakang.
    // -----------------------------------------------------
    if (aksi === 'batal') {
      const ref = String(b.ref ?? '');
      if (!UUID.test(ref)) return json({ error: 'Penanda transaksi tidak sah.' }, 400);
      const alasan = String(b.alasan ?? '').slice(0, 300);
      const produk = b.product_id == null ? null : String(b.product_id);
      if (produk !== null && !UUID.test(produk)) return json({ error: 'Penanda menu tidak sah.' }, 400);

      // Barisnya dicari DENGAN saringan outlet, bukan hanya dengan `ref`.
      //
      // `ref` datang dari browser. Tanpa saringan outlet, penanda kiriman
      // milik outlet lain — yang tinggal ditebak atau dibaca dari layar lain —
      // bisa dibatalkan lewat pintu ini.
      const saringProduk = produk ? `&product_id=eq.${produk}` : '';
      const rows = (await pilih(
        `sales?submission_id=eq.${ref}&outlet_id=eq.${POS_OUTLET_ID}${saringProduk}&select=id,sale_date`
      )) as Array<{ id: string; sale_date: string }>;

      if (!rows.length) return json({ dibatalkan: 0, catatan: 'Tidak ada baris yang cocok.' });

      for (const r of rows) {
        const umur = umurHari(r.sale_date);
        if (umur > BATAS_BATAL_HARI) {
          return json(
            {
              error:
                `Penjualan ${r.sale_date} sudah lebih dari ${BATAS_BATAL_HARI} hari. ` +
                'Pembatalannya lewat Admin Portal Berjaya Hub supaya jejaknya tercatat.'
            },
            400
          );
        }
      }

      let n = 0;
      for (const r of rows) {
        await rpc('hapus_penjualan', { p_sale: r.id, p_alasan: alasan || 'Dibatalkan dari POS Bobichan' });
        n++;
      }
      return json({ dibatalkan: n });
    }

    return json({ error: 'Aksi tidak dikenali.' }, 400);
  } catch (e) {
    const pesan = e instanceof Error ? e.message : 'Terjadi kesalahan.';
    console.error('pos-bobichan:', aksi, pesan);
    return json({ error: pesan }, 400);
  }
});
