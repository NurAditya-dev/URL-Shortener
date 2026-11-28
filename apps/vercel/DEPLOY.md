# Deploy Pintas ke Vercel

Target deployment ada di `apps/vercel`. Endpoint pembuatan, redirect, dan analitik memakai Next.js App Router, TypeScript, serta runtime Node.js 24. Dashboard statis berasal dari `public/` di akar repositori. PostgreSQL menyimpan tautan dan klik, sedangkan Upstash Redis menyimpan pemetaan URL dan penghitung rate limit. Pilih satu penyedia PostgreSQL. Kode yang sama mendukung Neon dan Supabase.

## 1. Siapkan PostgreSQL

| Penyedia | Koneksi aplikasi di Vercel | Koneksi administrasi |
| --- | --- | --- |
| Neon | Salin connection string **Pooled** dari dialog **Connect** untuk branch dan basis data yang benar. Host pooled biasanya mengandung `-pooler`. | Gunakan SQL Editor atau koneksi langsung dengan akun pemilik skema. |
| Supabase | Di **Connect**, pilih **Transaction pooler** untuk fungsi serverless. Pertahankan host, port, nama database, dan format username yang diberikan. Untuk role khusus, username pooler biasanya berbentuk `pintas_runtime.<project-ref>`. | Gunakan SQL Editor atau koneksi langsung/session pooler untuk migrasi. |

Driver `pg` menggunakan parameter posisi tanpa named prepared statement. Setiap instance fungsi memakai hingga tiga koneksi ke pooler, dengan batas waktu koneksi tiga detik dan batas tunggu kueri lima detik. Koneksi ke penyedia wajib memverifikasi sertifikat TLS. Bila penyedia memakai CA khusus, masukkan sertifikat CA dari dashboard ke `DATABASE_CA_PEM`. [Pooling Neon](https://neon.com/docs/connect/connection-pooling) · [Koneksi dan mode pooler Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres)

1. Buat database atau branch **Preview** terpisah dari **Production**. Pilih region yang dekat dengan Vercel Functions dan lokasi Upstash.
2. Sebagai pemilik database, jalankan [001_schema.sql](db/001_schema.sql). Semua tabel berada di skema `pintas_web`. Pada Supabase, pertahankan skema ini sebagai skema privat di pengaturan Data API.
3. Buat login khusus aplikasi dengan `CREATE ROLE pintas_runtime LOGIN;` satu kali. Tetapkan password acak melalui fasilitas pengelolaan kredensial penyedia atau dengan `\password pintas_runtime` di sesi `psql` pemilik. Masukkan kredensial ini ke URL pooler. Lakukan percent-encoding pada karakter khusus dalam username atau password.
4. Jalankan [002_runtime_grants.sql](db/002_runtime_grants.sql) sebagai pemilik. Role aplikasi mendapat akses untuk membuat dan membaca tautan, menyisipkan klik, serta membaca kolom agregasi. Kolom `ip_hash` hanya perlu dibaca oleh administrator. Untuk membatasi kueri yang tetap berjalan setelah klien timeout, tetapkan batas server seperti `ALTER ROLE pintas_runtime SET statement_timeout = '5s';` dan periksa penerapannya lewat pooler.
5. Simpan kredensial pemilik pada alat migrasi atau akun administrator. Isi `DATABASE_URL` Vercel dengan kredensial runtime. Jalankan migrasi sekali per lingkungan sebelum mengirim trafik. Build dan cold start aplikasi tidak menjalankan DDL.

**Jika domain sebelumnya digunakan oleh versi Fastify**, siapkan data sebelum memindahkan domain. Migrasi di atas membuat skema baru. Ekspor `short_code`, `original_url`, `created_at`, dan `expires_at` dari `urls` lama, validasi URL dengan aturan domain dan panjang pada versi ini, lalu impor mapping yang lolos dengan mempertahankan kode serta tanggal aslinya. Tinjau konflik kode dengan tujuan berbeda. Bandingkan jumlah mapping yang diterima dan uji tautan aktif serta kedaluwarsa di Preview. Salin perubahan terakhir tepat sebelum cutover. Riwayat klik lama mengandung IP mentah dan membutuhkan keputusan retensi atau migrasi privasi tersendiri.

## 2. Buat Upstash Redis dan tentukan domain

Buat database Redis untuk setiap lingkungan. Dari panel koneksi, ambil **REST URL** HTTPS dan **token baca-tulis**. Aplikasi menggunakan `GET`, `SET`, dan `EVAL` untuk operasi cache dan limiter. Pilih region dekat database utama dan tempat fungsi dieksekusi; jika tersedia, nonaktifkan eviction untuk deployment ini dan pantau kapasitas supaya penghitung aktif tidak terbuang. [Upstash Redis REST](https://upstash.com/docs/redis/features/restapi) · [Region Vercel Functions](https://vercel.com/docs/functions/configuring-functions/region)

Tentukan satu origin publik, misalnya `https://go.perusahaan.id`. Gunakan origin itu untuk membuka dashboard, membuat short URL, dan menguji CORS. Daftarkan alias milik aplikasi, termasuk domain `www`, domain lama, domain `vercel.app` yang masih aktif, serta domain produksi di konfigurasi Preview. URL deployment, branch, dan project production yang disediakan Vercel juga dimasukkan ke daftar blokir. Perbarui daftar ini setiap kali menambahkan domain.

## 3. Isi environment variables

Gunakan [template environment](.env.example). Masukkan nilai melalui **Project → Settings → Environment Variables**. Terapkan nilai masing-masing pada Preview dan Production, lalu redeploy setelah perubahan. Semua variabel dibaca di server. Simpan token, URL database berpassword, dan kunci HMAC sebagai secret. [Environment variables Vercel](https://vercel.com/docs/environment-variables) · [System environment variables](https://vercel.com/docs/environment-variables/system-environment-variables)

| Variabel | Kewajiban | Nilai atau fungsi |
| --- | --- | --- |
| `APP_ORIGIN` | Wajib Production dan lokal | Origin persis, termasuk skema dan port bila ada. Production wajib HTTPS, tanpa path, query, atau fragment. Lokal misalnya `http://localhost:3000`. |
| `APP_ALIAS_HOSTS` | Isi bila ada alias | Hostname tambahan dipisahkan koma, tanpa skema atau path. Pemblokiran tujuan mengabaikan kapitalisasi, port, dan titik akhir hostname. |
| `DATABASE_URL` | Wajib | Connection string PostgreSQL pooled dengan login runtime. |
| `DATABASE_CA_PEM` | Opsional | Root CA resmi penyedia jika rantai TLS memerlukannya. Boleh multiline atau memakai pemisah literal `\n`. |
| `UPSTASH_REDIS_REST_URL` | Wajib | Endpoint HTTPS REST database Upstash. |
| `UPSTASH_REDIS_REST_TOKEN` | Wajib | Token server untuk operasi baca dan tulis. |
| `IP_HASH_SECRET` | Wajib | Tepat 64 karakter heksadesimal dari 32 byte acak. Buat nilai berbeda untuk tiap lingkungan. |

Buat kunci HMAC di perangkat tepercaya, lalu salin hasilnya langsung ke penyimpanan secret.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Pada **Preview**, kosongkan `APP_ORIGIN` jika ingin memakai URL deployment unik. Aktifkan ketersediaan system environment variables Vercel, lalu buka URL persis dari `VERCEL_URL`. Untuk QA melalui domain Preview tetap, tetapkan domain tersebut sebagai `APP_ORIGIN`. Satu deployment melayani API dashboard untuk satu origin kanonis. Vercel menyediakan `VERCEL`, `VERCEL_ENV`, `VERCEL_URL`, `VERCEL_BRANCH_URL`, dan `VERCEL_PROJECT_PRODUCTION_URL`; jangan meniru ingress Vercel dengan menetapkan flag tersebut pada server publik lain.

## 4. Build dan deploy

1. Dari akar repositori, jalankan pemeriksaan berikut dengan Node.js 24. `npm ci` menggunakan lockfile target Vercel. Build dan pengujian unit dapat berjalan tanpa kredensial cloud.

   ```sh
   cd apps/vercel
   npm ci
   npm test
   npm run typecheck
   npm run build
   ```

2. Untuk pengujian lokal dengan data pengembangan, salin `.env.example` menjadi `.env.local` di `apps/vercel`, isi koneksi pengembangan, lalu jalankan `npm run dev`. Buka origin persis yang dikonfigurasi. Semua pengunjung localhost memakai satu bucket pengujian. Gunakan `npm start` untuk menjalankan hasil build produksi lokal.
3. Impor **seluruh repositori** ke Vercel. Pilih preset **Next.js**, tetapkan **Root Directory** ke `apps/vercel`, Node.js **24.x**, Install Command `npm ci`, dan **Build Command `npm run build`**. Biarkan output directory mengikuti preset. Aktifkan **Include source files outside of the Root Directory in the Build Step**. Tahap `prebuild` mengambil dashboard dan aset dari `../../public`. [Konfigurasi build Vercel](https://vercel.com/docs/builds/configure-a-build) · [Sumber bersama di monorepo](https://vercel.com/docs/monorepos/monorepo-faq)
4. Di pengaturan **Functions**, pilih region yang dekat dengan kedua penyimpanan. Tambahkan domain di **Domains**, pasang DNS yang ditunjukkan Vercel, dan tunggu HTTPS aktif. Periksa scope environment dan skema database sebelum mempromosikan deployment. [Domain Vercel](https://vercel.com/docs/domains/working-with-domains/add-domain)
5. Uji deployment Preview terlebih dahulu. Setelah lulus, deploy branch produksi dengan variabel **Production**, buka origin kanonis produksi, dan ulangi smoke test. Simpan deployment terakhir yang lulus untuk rollback. Rollback aplikasi tidak memulihkan isi database atau Redis.

## 5. Perilaku keamanan dan kegagalan

| Jalur | Kontrol yang diterapkan | Perilaku yang terlihat |
| --- | --- | --- |
| `POST /api/shorten` | Validasi server memakai WHATWG `URL`. Wajib HTTP(S) absolut; karakter kontrol, spasi mentah, backslash, kredensial URL, dan hostname aplikasi ditolak. Input serta hasil serialisasi dibatasi 2.048 karakter. Body JSON dibatasi 16 KiB selama pembacaan stream. | 201 untuk tautan baru, 400 untuk URL atau waktu kedaluwarsa yang salah, 413 untuk body terlalu besar, 415 untuk media type yang tidak sesuai. |
| Rate limiter | Satu skrip Lua menjalankan `INCR`, memasang TTL 60 detik pada hit pertama, dan membaca sisa TTL secara atomik. Kunci berisi HMAC IP dan namespace origin. Timeout REST 1,2 detik dan retry SDK dimatikan agar mutasi ambigu tidak menghitung dua kali. | Maksimum 10 permintaan per IP per jendela, termasuk input tidak valid yang sudah lolos pemeriksaan origin. Permintaan ke-11 mendapat 429 dengan `Retry-After`. Kegagalan limiter atau identitas IP mendapat 503 dan `Retry-After: 5`. |
| `GET /{code}` | Hanya kode Base62 1–10 karakter yang mencapai penyimpanan. Target dibaca dari Redis, lalu PostgreSQL saat cache miss. Target tersimpan divalidasi ulang terhadap kebijakan URL terkini. TTL positif maksimum 24 jam dan dibatasi waktu kedaluwarsa link. | 302 dengan `Location` dan `Cache-Control: private, no-store`. Saat Redis gagal, PostgreSQL melayani redirect. Jika sumber data yang dibutuhkan gagal, hasilnya 503. |
| Kode tidak ditemukan | Hanya hasil kosong dari kueri PostgreSQL yang berhasil menghasilkan cache negatif. `SET … EX 60 NX` mencegah cache negatif menimpa mapping yang sudah diisi secara bersamaan. | 404. Pengulangan kode yang sama terlayani Redis selama 60 detik. Kode acak yang berbeda masih dapat menyebabkan cache miss. |
| Penulisan PostgreSQL | Semua nilai permintaan melewati parameter `$1`, `$2`, dan seterusnya. Nama skema, tabel, dan kolom tetap. Primary key mencegah benturan kode, dan insert pembuatan diulang jika terjadi konflik. | Nilai pengguna diperlakukan sebagai data. Respons error dan log aplikasi memakai pesan umum. |
| Analitik klik | `waitUntil` dari `@vercel/functions` mendaftarkan pekerjaan klik. Parsing User-Agent, hashing, dan penulisan berjalan setelah giliran event loop saat ini. HMAC-SHA-256 menggunakan kunci server dan scope tanggal UTC. Scope limiter terpisah. PostgreSQL menyimpan hash, negara, kelas perangkat, browser, waktu, dan kode. | Redirect segera dikirim. `HEAD` tidak dihitung. Tanpa IP tepercaya, klik dapat menyimpan `NULL` pada `ip_hash`. Respons analitik hanya berisi agregat dan metadata tautan. |

**Batas kepercayaan IP.** Pada Vercel, aplikasi memprioritaskan `x-vercel-forwarded-for`, lalu `x-forwarded-for` atau `x-real-ip`. Nilainya harus satu alamat IP valid. Rantai proxy dan nilai ambigu ditolak untuk pembuatan. Vercel mendokumentasikan bahwa ingress biasa menimpa forwarded IP dari luar. Bila memasang CDN lain di depan Vercel, verifikasi identitas pengunjung lewat pengaturan trusted proxy yang didukung; jika tidak, sekumpulan pengunjung dapat berbagi bucket IP proxy. [Header permintaan Vercel](https://vercel.com/docs/headers/request-headers)

**CORS dan akses.** Origin dibandingkan secara persis, termasuk protokol dan port. Preflight hanya mengizinkan metode endpoint dan header `Content-Type`. GET browser yang tidak menyertakan `Origin` harus memiliki `Sec-Fetch-Site: same-origin` dan mengarah ke host serta protokol kanonis. Origin asing mendapat 403 tanpa `Access-Control-Allow-Origin`. Header `Vary` memisahkan varian kebijakan. Untuk klien CLI, kirim `Origin` kanonis. CORS memberi batas pada browser; aplikasi publik ini tidak mengautentikasi pemanggil API. Laporan yang harus dirahasiakan memerlukan autentikasi dan pemeriksaan kepemilikan tautan.

**CSP dan redirect.** [next.config.ts](next.config.ts) mengizinkan skrip, gaya, font, gambar, dan koneksi dari origin sendiri. Dashboard memakai aset eksternal satu origin serta `textContent` untuk data dinamis, sehingga CSP produksi dapat menolak skrip inline dan `eval`. `frame-ancestors 'none'` dan `X-Frame-Options: DENY` menolak embedding, `nosniff` membatasi penafsiran MIME, `no-referrer` mengurangi kebocoran URL, dan HSTS berlaku satu tahun pada host HTTPS. Bila dashboard kelak diubah menjadi halaman React yang memakai skrip inline untuk hidrasi, terapkan nonce per respons. [Panduan CSP Next.js](https://nextjs.org/docs/app/guides/content-security-policy)

Pemendek URL publik memang mengalihkan pengunjung ke situs eksternal. Validasi ini membatasi skema tujuan dan mencegah loop langsung ke domain aplikasi yang dikenal. Kelayakan atau reputasi domain eksternal serta rantai redirect di situs tujuan berada di luar pemeriksaan tersebut. Untuk layanan yang hanya boleh menautkan situs mitra, tambahkan allowlist hostname pada fungsi `destination`.

**Privasi dan jaminan pengiriman.** Hash IP dengan kunci rahasia merupakan pseudonim. Scope harian membatasi korelasi hash klik antarhari. Rotasi `IP_HASH_SECRET` juga mengganti bucket limiter sehingga lakukan saat dampak jendela 60 detik dapat diterima. Log aplikasi tidak menulis header, body, URL tujuan, IP mentah, hash, atau kredensial. Tinjau juga retensi log Vercel, PostgreSQL, serta log drain secara terpisah. `waitUntil` mengikuti batas durasi fungsi. Timeout atau kegagalan insert dapat menghilangkan klik, ditandai `pintas.analytics.write_failed`. Jika setiap klik harus dapat diputar ulang, diperlukan antrean persisten dan konsumen idempoten. [Semantik waitUntil di Vercel](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package)

## 6. Pre-flight dan verifikasi setelah live

- [ ] Pastikan lockfile, kode `apps/vercel`, dan `public/` di akar tersedia di repositori build. Build log harus memuat `prebuild`, `next build`, serta tiga route dinamis.
- [ ] Periksa domain kanonis dan semua alias, scope Preview/Production, kelengkapan sertifikat TLS, serta lokasi fungsi. Pastikan token dan URL berpassword hanya ada di server.
- [ ] Uji role runtime dengan Preview. Konfirmasi bahwa UI bisa membuat tautan, menyalin hasilnya, dan menampilkan analitik. Verifikasi grafik juga bekerja pada GET browser tanpa header Origin.
- [ ] Buka tab **Network** dan **Console**. Periksa CSP, HSTS, `DENY`, `nosniff`, dan `no-referrer` pada HTML maupun API, serta pastikan aset dashboard tidak diblokir CSP.
- [ ] Jalankan smoke test dari `apps/vercel` terhadap origin deployment milik Anda. Skrip membuat satu tautan berumur 10 menit, memeriksa header dan preflight, membaca 302 tanpa mengikuti tujuan, menguji pembatasan origin, lalu menunggu satu klik muncul. Gunakan production publik atau Preview yang dapat diakses oleh klien uji. Pada Preview yang dilindungi login, lakukan pemeriksaan UI melalui sesi yang telah masuk.

  ```sh
  npm run smoke -- https://go.perusahaan.id
  ```

- [ ] Pada Preview terisolasi, pastikan URL ke domain sendiri, skema selain HTTP(S), dan input lebih dari 2.048 karakter menerima 400. Dalam jendela baru, periksa respons ke-11 dari IP yang sama adalah 429, kemudian tunggu `Retry-After` dan pastikan permintaan normal kembali diterima.
- [ ] Untuk negative caching, buka satu kode Base62 khusus QA yang belum ada dua kali. Periksa 404 dan TTL mendekati 60 detik pada key `pintas:v1:<origin>:url:<kode>` di konsol Redis. Periksa 404 juga setelah tautan uji kedaluwarsa.
- [ ] Uji gangguan pada **Preview saja**. Buat satu tautan, ganti token Upstash Preview dengan token uji yang tidak valid dan redeploy. Tautan yang tersimpan harus tetap menghasilkan 302 dari PostgreSQL; pembuatan harus mendapat 503. Pulihkan token Preview, redeploy, dan ulangi smoke test.
- [ ] Sebagai administrator, jalankan kueri di bawah. Kolom hash yang terisi harus sesuai format 64 digit heksadesimal. Kueri menghasilkan hitungan tanpa menampilkan nilai hash.

  ```sql
  SELECT count(*) AS clicks,
         count(*) FILTER (WHERE ip_hash ~ '^[0-9a-f]{64}$') AS hashed,
         count(*) FILTER (WHERE ip_hash IS NULL) AS missing_ip
  FROM pintas_web.clicks;
  ```

- [ ] Pantau p95 redirect, rasio 429/503, timeout data store, koneksi pooler, serta `pintas.cache.read_failed` dan `pintas.analytics.write_failed` pada log fungsi. Bandingkan klik terhadap trafik GET berhasil dengan memperhitungkan pemrosesan asinkron. Ukur throughput pada Preview dengan data representatif sebelum menetapkan target kapasitas. Pada tautan dengan jutaan klik, agregasi seluruh riwayat dapat memerlukan tabel ringkasan harian.
