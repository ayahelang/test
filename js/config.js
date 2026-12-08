// ========== KONFIGURASI - Tes Pintar SMA ==========
// Ganti GAS_URL dengan URL Web App hasil deploy Apps Script kamu
// Contoh: https://script.google.com/macros/s/AKfycb.../exec

const CONFIG = {
  GAS_URL: "https://script.google.com/macros/s/AKfycbyewEqWG4a_kjnn1LR-sc7KYU4zGGHopxuX3avYlXVWUlSp0ILmGwjL0N0_IWVQC4mUVg/exec",  // <-- GANTI INI setelah deploy

  // Subject yang tersedia
  SUBJECTS: [
    {
      id: "asas2026",
      name: "ASAS 2026",
      emoji: "🦅",
      file: "data/questions-asas2026.json",
      desc: "Asesmen Web Design & literasi digital 2026 — 50 soal, fokus berpikir kritis"
    },
    {
      id: "webdesign",
      name: "Web Design",
      emoji: "💻",
      file: "data/questions-webdesign.json",
      desc: "Literasi digital, AI tools, HTML/CSS/JS, GitHub Pages"
    },
    {
      id: "smm",
      name: "Social Media Marketing",
      emoji: "📱",
      file: "data/questions-smm.json",
      desc: "Copywriting, hashtag, metrik, content calendar, etika digital"
    },
    {
      id: "informatika",
      name: "Informatika",
      emoji: "🖥️",
      file: "data/questions-informatika.json",
      desc: "Dasar komputer, jaringan, keamanan digital"
    }
  ],

  // Info pembayaran (fallback jika GAS belum siap)
  PAYMENT_INFO_FALLBACK: "Transfer ke Teddy Mulyana (Silverhawk Network). Hubungi admin setelah transfer untuk dibuka aksesnya.",

  // Versi
  VERSION: "1.0.0-sma"
,

  // Metode penyimpanan/penyajian soal (bisa diubah admin lewat panel → tersimpan di Sheet Config)
  // client_json  = file JSON di GitHub Pages (paling cepat, kunci di client)
  // sheet_full   = Google Sheet, kunci ikut ke browser, nilai di client
  // sheet_secure = Google Sheet, tanpa kunci di browser, nilai di server
  // hybrid       = Latihan cepat (json/sheet+kunci); tombol Ujian pakai sheet_secure
  QUESTION_MODE_DEFAULT: "client_json",
};
