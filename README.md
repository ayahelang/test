# Tes Pintar SMA (Multi-User)

Aplikasi latihan soal multi mata pelajaran untuk siswa **SMA**.

**Domain:** https://test.silverhawk.web.id  
**Powered by:** [Silverhawk Network](https://silverhawk.web.id)

## Mata Pelajaran

0. **ASAS 2026** — 50 soal asesmen Web Design & literasi digital (≈50% analitik/berpikir kritis)


1. **Web Design** — literasi digital, HTML/CSS/JS, GitHub Pages
2. **Social Media Marketing** — copywriting, metrik, etika digital
3. **Informatika** — dasar komputer, jaringan, keamanan digital

## Fitur Utama

- Multi-user: daftar dengan nama + password
- Skor & riwayat di **Google Sheet** via **Apps Script**
- **Hall of Fame** — nama, skor, benar/total soal, tanggal & jam
- **Admin panel** (Users/Scores: shift-klik multi-select + sort header) — kelola user, kelas, skor, rekap, config
- **Tambah user massal (bulk)** — CSV / JSON / text / Google Sheet + template unduhan
- Collapsible UI (fitur dibuka saat diklik, hemat ruang)
- Share link ke WhatsApp
- Materi berbayar (opsional) + unlock admin
- Proteksi source (Silverhawk Lock ultimate)
- Secrets hanya di Script Properties (tidak di GitHub)

## Struktur Folder

```
├── index.html
├── CNAME                    → test.silverhawk.web.id
├── robots.txt
├── sitemap.xml
├── css/style.css
├── js/
│   ├── config.js            ← GANTI GAS_URL di sini
│   └── app.js
├── data/
│   ├── questions-webdesign.json
│   ├── questions-smm.json
│   └── questions-informatika.json
├── assets/
└── apps-script/
    └── Code.gs              ← Deploy ke Google Apps Script
```

## Deploy Frontend (GitHub Pages)

1. Upload file ke root repo `ayahelang/test`
2. Pastikan `CNAME` = `test.silverhawk.web.id`
3. Settings → Pages → branch `main` / root
4. DNS CNAME mengarah ke `ayahelang.github.io`

## Deploy Backend (Google Apps Script)

1. [script.google.com](https://script.google.com) → New project
2. Paste isi `apps-script/Code.gs`
3. Script properties:
   - `ADMIN_PASSWORD` = password admin
   - `PAYMENT_INFO` = instruksi transfer / rekening
4. Deploy → Web app → Execute as **Me** → Anyone
5. Copy URL → tempel di `js/config.js` (`GAS_URL`)
6. Commit & push

Sheet otomatis: `Users`, `Scores`, `HallOfFame`, `Classes`, `Config`, `Questions`.

## Admin (ringkas)

Setelah login admin di web:
- Users: cari, rename, reset password, hapus, **bulk add**
- Kelas, Scores, Rekap nilai (CSV/PDF)
- Config: mapel berbayar, metode soal, upload JSON→Sheet, unlock user

## SEO

- `robots.txt` + `sitemap.xml` ikut di root
- Meta description, Open Graph, Twitter Card di `index.html`
- Last update konten SEO: **2026-12-08**

## Catatan Keamanan

- Password di-hash SHA-256 + salt
- Tidak ada secret di repository
- Silverhawk Lock (ultimate) memblokir klik kanan / DevTools
- Mode soal bisa diganti admin (JSON cepat ↔ Sheet aman)

---

Powered by [Silverhawk Network](https://silverhawk.web.id)
