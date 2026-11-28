# Pintas

Untuk deployment serverless dengan Next.js App Router, Upstash Redis, serta PostgreSQL Neon atau Supabase, ikuti [panduan Vercel](apps/vercel/DEPLOY.md).

Pemendek URL dengan redirect HTTP 302 dan analitik klik asinkron. Antarmuka berbahasa Indonesia menyediakan tautan berkedaluwarsa, salin URL, riwayat lokal di browser, serta grafik dan rincian klik per tautan.

## Menjalankan dengan Docker Compose

```sh
docker compose up --build -d
```

Buka [Pintas di localhost](http://localhost:4173). Compose menjalankan migrasi sebelum API dan worker, lalu menyimpan data PostgreSQL dan Redis pada volume. Untuk menghentikan layanan dan mempertahankan data, jalankan `docker compose down`.

## Menjalankan dengan Node.js

Gunakan Node.js 22.12+ serta PostgreSQL 17 dan Redis 7.4+ yang dapat diakses. Buat basis data kosong dan pengguna PostgreSQL yang memiliki izin membuat tabel. Salin `.env.example` menjadi `.env`, lalu isi `DATABASE_URL`, `REDIS_URL` dan `PUBLIC_BASE_URL` sesuai instalasi.

```sh
npm ci
npm run migrate
npm start
```

Di terminal kedua, jalankan `npm run worker`. Nilai `PUBLIC_BASE_URL` menentukan domain pada tautan yang dibagikan. Sesuaikan juga nilai ini bila mengganti port. Untuk pemakaian di balik reverse proxy, isi `TRUST_PROXY` dengan IP atau CIDR proxy yang mengatur header penerusan. Secara bawaan, alamat klien berasal dari koneksi TCP.

## Alur permintaan

```mermaid
flowchart LR
    C[Pengunjung] -->|GET /kode| A[Fastify]
    A -->|Cari tujuan| R[(Cache Redis)]
    A -->|Cache miss| P[(PostgreSQL)]
    A -->|302 + Location| C
    A -.->|Event klik| Q[(Antrean BullMQ di Redis)]
    Q --> W[Worker]
    W -->|GeoIP lokal dan User-Agent| P
```

- **Pembuatan.** Fastify membatasi 10 permintaan per IP per jendela 60 detik. Satu skrip Lua menjalankan `INCR` dan pemasangan TTL secara atomik. Kode acak Base62 tujuh karakter disimpan dengan constraint unik. Konflik memicu percobaan ulang.
- **Redirect.** Cache hit hanya membaca pemetaan Redis. Cache miss membaca PostgreSQL lalu mengisi Redis. Pemetaan memiliki TTL maksimum 24 jam, dibatasi waktu kedaluwarsa tautan. Kode yang tidak ditemukan memiliki cache negatif 60 detik. `HEAD` dapat memeriksa tujuan tanpa menambah klik.
- **Analitik.** API memulai enqueue tanpa menunggu worker. Worker mengenali perangkat dan browser dengan Bowser, membaca negara dari MMDB lokal, lalu menyimpan klik. ID event unik membuat pengulangan job aman. BullMQ mencoba kembali job gagal hingga delapan percobaan. Jumlah worker dapat ditambah dengan `docker compose up -d --scale worker=3`.
- **Gangguan layanan.** Saat cache gagal, redirect beralih ke PostgreSQL. Pembuatan tautan mengembalikan 503 jika limiter gagal. Worker yang berhenti dapat mengejar job yang telah masuk antrean. Klik dapat terlewat jika enqueue gagal, API mati sebelum Redis menerima event, atau 2.048 enqueue masih tertunda di satu proses API. Kegagalan enqueue dicatat di log.

Untuk Redis antrean terpisah pada instalasi Node, isi `QUEUE_REDIS_URL` pada API dan worker. Compose menggunakan satu Redis dengan AOF dan kebijakan `noeviction`.

## API

| Metode | Endpoint | Hasil |
| --- | --- | --- |
| POST | `/api/shorten` | 201, kode pendek, URL pendek, tujuan, dan waktu pembuatan/kedaluwarsa |
| GET | `/{short_code}` | 302 dengan header `Location`, atau 404 jika kode tidak aktif |
| GET | `/api/analytics/{short_code}?days=7` | 200, ringkasan klik, atau 404 jika kode tidak dikenal |

Body berikut membuat tautan dengan waktu kedaluwarsa.

```json
{
  "url": "https://example.org/artikel",
  "expires_at": "2030-06-01T00:00:00Z"
}
```

`expires_at` opsional. Gunakan waktu mendatang dengan zona waktu. URL tujuan mendukung HTTP dan HTTPS. Respons 429 menyertakan `Retry-After` dalam detik.

Analitik mengembalikan `total_clicks`, `daily`, `devices`, `countries`, dan `browsers`. Periode 7 atau 30 hari berlaku untuk grafik harian UTC, termasuk hari tanpa klik. Total, persentase perangkat, negara teratas (maksimum lima), dan browser mencakup seluruh riwayat. Siapa pun yang memiliki kode dapat melihat agregat. IP disimpan pada tabel klik dan tidak ditampilkan di respons analitik.

### Lokasi pengunjung

Untuk Compose, letakkan berkas berlisensi `GeoLite2-Country.mmdb` di folder `geoip/` dan atur `GEOIP_DB_PATH=/opt/geoip/GeoLite2-Country.mmdb` dalam `.env`. Jalankan kembali `docker compose up -d worker`. Untuk instalasi Node, gunakan path lokal berkas tersebut dan mulai ulang worker. Worker menyimpan kode negara ISO atau `Unknown` jika negara tidak tersedia. Dashboard menerjemahkan kode negara ke bahasa Indonesia.

## Verifikasi

```sh
npm test
npm run test:integration
npm run benchmark
```

Pengujian integrasi membutuhkan PostgreSQL dan Redis. Ia membuat skema, key Redis, dan antrean tersendiri, lalu menjalankan proses worker sungguhan. Pada Compose, gunakan `docker compose exec api npm test`, `docker compose exec api npm run test:integration`, dan `docker compose exec api npm run benchmark`.

Benchmark menggunakan API loopback serta worker aktif. Skrip membuat satu tautan uji berumur satu jam, mengirim 32 redirect pemanasan, lalu mengukur 1.000 respons 302 pada konkurensi 16. Pengukur waktu mencakup perjalanan HTTP klien–API. Setelah selesai, skrip memeriksa jumlah klik yang tersimpan, termasuk pemanasan.

| Pengukuran lokal | Uji pertama | Uji kedua |
| --- | ---: | ---: |
| Throughput | 1.893 redirect/detik | 1.429 redirect/detik |
| Latensi p50 / p95 / p99 | 7,26 / 16,73 / 27,02 ms | 9,58 / 23,17 / 39,22 ms |
| Klik tersimpan | 1.032 dari 1.032 | 1.032 dari 1.032 |

Pengukuran menggunakan Windows x64, 16 CPU logis, Node.js 26.4, PostgreSQL 17, dan Redis 8 lokal. Kapasitas produksi perlu diukur pada perangkat, jaringan, dan pola trafik deployment yang dituju.
