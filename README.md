# Tes Pintar SMA (Multi-User)

Aplikasi latihan soal multi mata pelajaran untuk siswa **SMA**.

**Domain:** https://test.silverhawk.web.id

## Mata Pelajaran (contoh awal)

1. **Web Design** — 25 soal (dari paket CBT Silverhawk)
2. **Social Media Marketing** — contoh singkat (bisa diperluas)
3. **Informatika** — contoh singkat (bisa diperluas)

## Fitur Utama

- Multi-user: siapa saja bisa daftar dengan nama + password
- Skor & riwayat disimpan di **Google Sheet** via **Apps Script**
- **Hall of Fame** (skor tertinggi per mapel + nama + tanggal)
- Share link ke WhatsApp
- Materi berbayar (opsional) → transfer ke Teddy Mulyana, admin unlock
- Proteksi source code (Silverhawk Lock ultimate)
- Secrets (password admin, dsb.) hanya di **Script Properties**, tidak di GitHub
- Tema dewasa (navy / indigo) cocok untuk usia SMA

## Struktur Folder

```
├── index.html
├── CNAME                    → test.silverhawk.web.id
├── css/style.css
├── js/
│   ├── config.js            ← GANTI GAS_URL di sini
│   └── app.js
├── data/
│   ├── questions-webdesign.json
│   ├── questions-smm.json
│   └── questions-informatika.json
└── apps-script/
    └── Code.gs              ← Deploy ke Google Apps Script
```

## Cara Deploy Frontend (GitHub Pages)

1. Upload semua file ke root repo **ayahelang/test**
2. Pastikan CNAME berisi `test.silverhawk.web.id`
3. Settings → Pages → Deploy from branch `main` / root
4. Arahkan custom domain (DNS CNAME ke `ayahelang.github.io`)

## Cara Deploy Backend (Google Apps Script)

1. Buka [script.google.com](https://script.google.com) → **New project**
2. Hapus kode default, paste seluruh isi `apps-script/Code.gs`
3. **Project Settings** (ikon roda gigi) → **Script properties** → Add:
   - `ADMIN_PASSWORD` = password admin kamu (rahasia)
   - `PAYMENT_INFO` = teks rekening / e-wallet / instruksi transfer ke Teddy Mulyana
4. **Deploy** → **New deployment** → Type: **Web app**
   - Description: Tes Pintar SMA API
   - Execute as: **Me**
   - Who has access: **Anyone**
5. Copy **Web app URL**
6. Paste URL tersebut ke `js/config.js` pada baris `GAS_URL`
7. Commit & push. Selesai.

Script **otomatis membuat** Spreadsheet baru + sheet:

- Users
- Scores
- HallOfFame
- Config

saat pertama kali dipanggil.

## Admin

Setelah login admin (via API `adminLogin`), bisa:

- Menandai mapel sebagai berbayar (`adminSetPaid`)
- Melihat daftar user (`adminListUsers`)
- Unlock akses berbayar untuk user tertentu (`adminUnlock`)

Contoh (bisa pakai Postman / fetch):

```js
// Login admin
fetch(GAS_URL, {
  method: "POST",
  body: JSON.stringify({ action: "adminLogin", password: "PASSWORD_ADMIN" })
})

// Set mapel berbayar
fetch(GAS_URL, {
  method: "POST",
  body: JSON.stringify({
    action: "adminSetPaid",
    token: "TOKEN_DARI_LOGIN",
    paid_subjects: ["smm", "informatika"]
  })
})
```

## Menambah / Mengganti Soal

1. Edit atau buat file JSON di folder `data/` dengan format:

```json
[
  {
    "id": 1,
    "topic": "Nama Topik",
    "q": "Teks pertanyaan...",
    "options": ["A", "B", "C", "D"],
    "answer": 0,
    "explain": "Pembahasan singkat."
  }
]
```

`answer` = index jawaban benar (0 = opsi pertama).

2. Daftarkan di `js/config.js` → array `SUBJECTS`.

## Catatan Keamanan

- Password user di-hash SHA-256 + salt (bukan plain text)
- Tidak ada secret di repository GitHub
- Silverhawk Lock (mode ultimate) memblokir klik kanan, DevTools, dll.
- Soal saat ini masih di JSON (cepat). Kunci jawaban ada di client untuk UX.

Jika ingin lebih ketat, soal bisa dipindah penuh ke Sheet dan dinilai server-side.

---

Dibuat untuk Silverhawk Network • Teddy Mulyana  
Versi SMA dari Petualangan Pintar (repo `tes`)
