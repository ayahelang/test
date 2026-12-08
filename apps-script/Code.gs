/**
 * Tes Pintar SMA - Backend Google Apps Script
 * Teddy Mulyana / Silverhawk Network
 * Versi: 2.3 (admin CRUD + action alias)
 *
 * CARA DEPLOY:
 * 1. Buka https://script.google.com → project yang sama (atau New project)
 * 2. Ganti seluruh kode dengan file ini
 * 3. Project Settings → Script properties:
 *    - ADMIN_PASSWORD = password admin
 *    - PAYMENT_INFO   = teks rekening / e-wallet
 * 4. Deploy → New deployment → Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 *    ATAU: Manage deployments → Edit → Version: New → Deploy
 * 5. Pastikan URL Web App sama dengan yang di js/config.js (GAS_URL)
 */

const PROP = PropertiesService.getScriptProperties();
const SS_KEY = 'SPREADSHEET_ID';

/* ========== UTILITAS ========== */
function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getSS() {
  let id = PROP.getProperty(SS_KEY);
  if (id) {
    try { return SpreadsheetApp.openById(id); } catch (e) {}
  }
  const ss = SpreadsheetApp.create('Tes Pintar SMA - Database');
  PROP.setProperty(SS_KEY, ss.getId());
  initSheets_(ss);
  return ss;
}

function initSheets_(ss) {
  let sh = ss.getSheetByName('Users') || ss.insertSheet('Users');
  sh.clear();
  sh.getRange(1, 1, 1, 6).setValues([['id', 'name', 'password', 'created_at', 'last_login', 'unlocked_paid']]);
  sh.getRange(1, 1, 1, 6).setFontWeight('bold');

  sh = ss.getSheetByName('Scores') || ss.insertSheet('Scores');
  sh.clear();
  sh.getRange(1, 1, 1, 8).setValues([['id', 'user_id', 'name', 'subject', 'score', 'correct', 'total', 'created_at']]);
  sh.getRange(1, 1, 1, 8).setFontWeight('bold');

  sh = ss.getSheetByName('HallOfFame') || ss.insertSheet('HallOfFame');
  sh.clear();
  sh.getRange(1, 1, 1, 6).setValues([['subject', 'name', 'score', 'user_id', 'achieved_at', 'note']]);
  sh.getRange(1, 1, 1, 6).setFontWeight('bold');

  sh = ss.getSheetByName('Config') || ss.insertSheet('Config');
  sh.clear();
  sh.getRange(1, 1, 1, 3).setValues([['key', 'value', 'updated_at']]);
  sh.getRange(1, 1, 1, 3).setFontWeight('bold');
  sh.appendRow(['paid_subjects', '[]', new Date().toISOString()]);
  sh.appendRow(['payment_info', PROP.getProperty('PAYMENT_INFO') || 'Transfer ke Teddy Mulyana (hubungi admin)', new Date().toISOString()]);

  const def = ss.getSheetByName('Sheet1');
  if (def && ss.getSheets().length > 1) ss.deleteSheet(def);
}

function ensureSheets() {
  const ss = getSS();
  ['Users', 'Scores', 'HallOfFame', 'Config'].forEach(name => {
    if (!ss.getSheetByName(name)) initSheets_(ss);
  });
  return ss;
}

function hashPass(pw) {
  const raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, pw + 'tes-pintar-sma-salt');
  return raw.map(b => ('0' + (b & 0xFF).toString(16)).slice(-2)).join('');
}

function nowISO() {
  return new Date().toISOString();
}

function safeParseJson(v, fallback) {
  if (v == null || v === '') return fallback;
  if (typeof v === 'object') return v;
  try { return JSON.parse(String(v)); } catch (e) { return fallback; }
}

/** Normalisasi nama action agar case-insensitive & alias diterima */
function normalizeAction_(raw) {
  const a = String(raw || '').trim();
  if (!a) return '';
  const map = {
    ping: 'ping',
    register: 'register',
    login: 'login',
    submitscore: 'submitScore',
    halloffame: 'hallOfFame',
    myscores: 'myScores',
    getconfig: 'getConfig',
    adminlogin: 'adminLogin',
    adminsetpaid: 'adminSetPaid',
    adminlistusers: 'adminListUsers',
    adminunlock: 'adminUnlock',
    adminlock: 'adminLock',
    admindeleteuser: 'adminDeleteUser',
    admindeleteusers: 'adminDeleteUsers',
    adminupdateuser: 'adminUpdateUser',
    adminresetpassword: 'adminResetPassword',
    listscores: 'listScores',
    adminlistscores: 'listScores',
    admindeletescore: 'adminDeleteScore',
    admindeletescores: 'adminDeleteScores',
    adminupdatescore: 'adminUpdateScore',
    admindeletehall: 'adminDeleteHall'
  };
  const key = a.toLowerCase().replace(/[^a-z0-9]/g, '');
  return map[key] || a;
}

/* ========== API ROUTER ========== */
function doGet(e) {
  return handle_(e, 'GET');
}

function doPost(e) {
  return handle_(e, 'POST');
}

function handle_(e, method) {
  try {
    ensureSheets();
    let body = {};
    if (method === 'POST' && e.postData && e.postData.contents) {
      try { body = JSON.parse(e.postData.contents || '{}'); } catch (err) { body = {}; }
    } else {
      body = e.parameter || {};
    }
    // action bisa dari query param ATAU body
    const rawAction = (e.parameter && e.parameter.action) || body.action || '';
    const action = normalizeAction_(rawAction);

    switch (action) {
      case 'ping':               return jsonOut({ ok: true, msg: 'Tes Pintar SMA API siap', time: nowISO(), version: '2.3' });
      case 'register':           return register_(body);
      case 'login':              return login_(body);
      case 'submitScore':        return submitScore_(body);
      case 'hallOfFame':         return hallOfFame_(body);
      case 'myScores':           return myScores_(body);
      case 'getConfig':          return getConfig_();
      case 'adminLogin':         return adminLogin_(body);
      case 'adminSetPaid':       return adminSetPaid_(body);
      case 'adminListUsers':     return adminListUsers_(body);
      case 'adminUnlock':        return adminUnlock_(body);
      case 'adminLock':          return adminLock_(body);
      case 'adminDeleteUser':    return adminDeleteUser_(body);
      case 'adminDeleteUsers':   return adminDeleteUsers_(body);
      case 'adminUpdateUser':    return adminUpdateUser_(body);
      case 'adminResetPassword': return adminResetPassword_(body);
      case 'listScores':         return listScores_(body);
      case 'adminDeleteScore':   return adminDeleteScore_(body);
      case 'adminDeleteScores':  return adminDeleteScores_(body);
      case 'adminUpdateScore':   return adminUpdateScore_(body);
      case 'adminDeleteHall':    return adminDeleteHall_(body);
      default:
        return jsonOut({
          ok: false,
          error: 'Action tidak dikenal: ' + rawAction,
          hint: 'Coba action=ping. Deploy ulang Code.gs versi 2.3 dari repo.'
        });
    }
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

/* ========== USER ========== */
function register_(body) {
  const name = String(body.name || '').trim();
  const password = String(body.password || '').trim();
  if (name.length < 2) return jsonOut({ ok: false, error: 'Nama minimal 2 karakter' });
  if (password.length < 4) return jsonOut({ ok: false, error: 'Password minimal 4 karakter' });

  const ss = getSS();
  const sh = ss.getSheetByName('Users');
  const data = sh.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][1]).toLowerCase() === name.toLowerCase()) {
      return jsonOut({ ok: false, error: 'Nama sudah terdaftar. Silakan login.' });
    }
  }

  const id = Utilities.getUuid();
  sh.appendRow([id, name, hashPass(password), nowISO(), '', '[]']);
  return jsonOut({ ok: true, user: { id, name, unlocked_paid: [] }, msg: 'Pendaftaran berhasil!' });
}

function login_(body) {
  const name = String(body.name || '').trim();
  const password = String(body.password || '').trim();
  if (!name || !password) return jsonOut({ ok: false, error: 'Nama dan password wajib' });

  const ss = getSS();
  const sh = ss.getSheetByName('Users');
  const data = sh.getDataRange().getValues();
  const h = hashPass(password);

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][1]).toLowerCase() === name.toLowerCase() && data[i][2] === h) {
      sh.getRange(i + 1, 5).setValue(nowISO());
      const unlocked = safeParseJson(data[i][5], []);
      return jsonOut({
        ok: true,
        user: { id: data[i][0], name: data[i][1], unlocked_paid: unlocked }
      });
    }
  }
  return jsonOut({ ok: false, error: 'Nama atau password salah' });
}

/* ========== SCORE ========== */
function submitScore_(body) {
  const userId = body.userId;
  const name = String(body.name || '').trim();
  const subject = String(body.subject || '').trim();
  const score = Number(body.score) || 0;
  const correct = Number(body.correct) || 0;
  const total = Number(body.total) || 0;

  if (!userId || !name || !subject) return jsonOut({ ok: false, error: 'Data tidak lengkap' });
  if (score < 0 || score > 100) return jsonOut({ ok: false, error: 'Skor tidak valid' });

  const ss = getSS();
  const sh = ss.getSheetByName('Scores');
  const id = Utilities.getUuid();
  const ts = nowISO();
  sh.appendRow([id, userId, name, subject, score, correct, total, ts]);
  updateHallOfFame_(ss, subject, name, score, userId, ts);
  return jsonOut({ ok: true, msg: 'Skor tersimpan', id, score });
}

function updateHallOfFame_(ss, subject, name, score, userId, ts) {
  const sh = ss.getSheetByName('HallOfFame');
  const data = sh.getDataRange().getValues();
  const rows = [];
  for (let i = 1; i < data.length; i++) {
    if (data[i][0] === subject && String(data[i][3]) === String(userId)) {
      rows.push({ row: i + 1, score: Number(data[i][2]) || 0 });
    }
  }
  if (rows.length) {
    rows.sort((a, b) => b.score - a.score);
    const best = rows[0].score;
    for (let i = 1; i < rows.length; i++) {
      sh.deleteRow(rows[i].row);
    }
    if (score > best) {
      const data2 = sh.getDataRange().getValues();
      for (let i = 1; i < data2.length; i++) {
        if (data2[i][0] === subject && String(data2[i][3]) === String(userId)) {
          sh.getRange(i + 1, 2, i + 1, 5).setValues([[name, score, userId, ts]]);
          break;
        }
      }
    }
  } else {
    sh.appendRow([subject, name, score, userId, ts, '']);
  }
}

function hallOfFame_(body) {
  const subject = body.subject || '';
  const ss = getSS();
  const sh = ss.getSheetByName('HallOfFame');
  const data = sh.getDataRange().getValues();
  let rows = data.slice(1).map(r => ({
    subject: r[0],
    name: r[1],
    score: r[2],
    userId: r[3],
    achieved_at: r[4],
    note: r[5]
  }));
  if (subject) rows = rows.filter(r => r.subject === subject);
  rows.sort((a, b) => b.score - a.score || new Date(b.achieved_at) - new Date(a.achieved_at));
  return jsonOut({ ok: true, hall: rows.slice(0, 50) });
}

function myScores_(body) {
  const userId = body.userId;
  if (!userId) return jsonOut({ ok: false, error: 'userId wajib' });
  const ss = getSS();
  const sh = ss.getSheetByName('Scores');
  const data = sh.getDataRange().getValues();
  const rows = data.slice(1)
    .filter(r => r[1] === userId)
    .map(r => ({
      id: r[0], subject: r[3], score: r[4], correct: r[5], total: r[6], created_at: r[7]
    }))
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  return jsonOut({ ok: true, scores: rows.slice(0, 100) });
}

/* ========== CONFIG & PAID ========== */
function getConfig_() {
  const ss = getSS();
  const sh = ss.getSheetByName('Config');
  const data = sh.getDataRange().getValues();
  const cfg = {};
  data.slice(1).forEach(r => { cfg[r[0]] = r[1]; });
  const paid = safeParseJson(cfg.paid_subjects, []);
  return jsonOut({
    ok: true,
    paid_subjects: paid,
    payment_info: cfg.payment_info || PROP.getProperty('PAYMENT_INFO') || 'Hubungi admin untuk pembayaran'
  });
}

/* ========== ADMIN AUTH ========== */
function adminLogin_(body) {
  const pw = String(body.password || '');
  const adminPw = PROP.getProperty('ADMIN_PASSWORD');
  if (!adminPw) return jsonOut({ ok: false, error: 'Admin belum dikonfigurasi (set ADMIN_PASSWORD di Script properties)' });
  if (pw === adminPw) {
    return jsonOut({ ok: true, token: Utilities.base64Encode(adminPw + '|' + Date.now()) });
  }
  return jsonOut({ ok: false, error: 'Password admin salah' });
}

function checkAdmin_(token) {
  const adminPw = PROP.getProperty('ADMIN_PASSWORD');
  if (!adminPw || !token) return false;
  try {
    const decoded = Utilities.newBlob(Utilities.base64Decode(token)).getDataAsString();
    return decoded.startsWith(adminPw + '|');
  } catch (e) { return false; }
}

function requireAdmin_(body) {
  if (!checkAdmin_(body.token)) return jsonOut({ ok: false, error: 'Unauthorized — login admin dulu' });
  return null;
}

function adminSetPaid_(body) {
  const deny = requireAdmin_(body);
  if (deny) return deny;
  const paid = Array.isArray(body.paid_subjects) ? body.paid_subjects : [];
  const ss = getSS();
  const sh = ss.getSheetByName('Config');
  const data = sh.getDataRange().getValues();
  let row = -1;
  for (let i = 1; i < data.length; i++) {
    if (data[i][0] === 'paid_subjects') { row = i + 1; break; }
  }
  if (row > 0) {
    sh.getRange(row, 2, row, 3).setValues([[JSON.stringify(paid), nowISO()]]);
  } else {
    sh.appendRow(['paid_subjects', JSON.stringify(paid), nowISO()]);
  }
  return jsonOut({ ok: true, paid_subjects: paid });
}

/* ========== ADMIN USERS CRUD ========== */
function adminListUsers_(body) {
  const deny = requireAdmin_(body);
  if (deny) return deny;
  const ss = getSS();
  const sh = ss.getSheetByName('Users');
  const data = sh.getDataRange().getValues();
  const users = data.slice(1).map(r => ({
    id: r[0],
    name: r[1],
    created_at: r[3],
    last_login: r[4],
    unlocked_paid: safeParseJson(r[5], [])
  }));
  return jsonOut({ ok: true, users: users });
}

function adminUnlock_(body) {
  const deny = requireAdmin_(body);
  if (deny) return deny;
  const userId = body.userId;
  const subject = body.subject;
  if (!userId || !subject) return jsonOut({ ok: false, error: 'userId & subject wajib' });

  const ss = getSS();
  const sh = ss.getSheetByName('Users');
  const data = sh.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(userId)) {
      let unlocked = safeParseJson(data[i][5], []);
      if (!unlocked.includes(subject)) unlocked.push(subject);
      sh.getRange(i + 1, 6).setValue(JSON.stringify(unlocked));
      return jsonOut({ ok: true, unlocked: unlocked });
    }
  }
  return jsonOut({ ok: false, error: 'User tidak ditemukan' });
}

function adminLock_(body) {
  const deny = requireAdmin_(body);
  if (deny) return deny;
  const userId = body.userId;
  const subject = body.subject;
  if (!userId) return jsonOut({ ok: false, error: 'userId wajib' });

  const ss = getSS();
  const sh = ss.getSheetByName('Users');
  const data = sh.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(userId)) {
      let unlocked = safeParseJson(data[i][5], []);
      if (subject) {
        unlocked = unlocked.filter(s => s !== subject);
      } else {
        unlocked = [];
      }
      sh.getRange(i + 1, 6).setValue(JSON.stringify(unlocked));
      return jsonOut({ ok: true, unlocked: unlocked });
    }
  }
  return jsonOut({ ok: false, error: 'User tidak ditemukan' });
}

function adminDeleteUser_(body) {
  const deny = requireAdmin_(body);
  if (deny) return deny;
  const userId = body.userId;
  if (!userId) return jsonOut({ ok: false, error: 'userId wajib' });

  const ss = getSS();
  const sh = ss.getSheetByName('Users');
  const data = sh.getDataRange().getValues();
  for (let i = data.length - 1; i >= 1; i--) {
    if (String(data[i][0]) === String(userId)) {
      sh.deleteRow(i + 1);
      return jsonOut({ ok: true, msg: 'User dihapus' });
    }
  }
  return jsonOut({ ok: false, error: 'User tidak ditemukan' });
}

function adminDeleteUsers_(body) {
  const deny = requireAdmin_(body);
  if (deny) return deny;
  const ids = Array.isArray(body.userIds) ? body.userIds.map(String) : [];
  if (!ids.length) return jsonOut({ ok: false, error: 'userIds wajib (array)' });
  const set = {};
  ids.forEach(id => { set[id] = true; });
  const ss = getSS();
  const sh = ss.getSheetByName('Users');
  const data = sh.getDataRange().getValues();
  let deleted = 0;
  for (let i = data.length - 1; i >= 1; i--) {
    if (set[String(data[i][0])]) {
      sh.deleteRow(i + 1);
      deleted++;
    }
  }
  return jsonOut({ ok: true, deleted: deleted });
}

function adminUpdateUser_(body) {
  const deny = requireAdmin_(body);
  if (deny) return deny;
  const userId = body.userId;
  const newName = String(body.name || '').trim();
  if (!userId || newName.length < 2) return jsonOut({ ok: false, error: 'userId & nama (min 2) wajib' });

  const ss = getSS();
  const sh = ss.getSheetByName('Users');
  const data = sh.getDataRange().getValues();
  // cek nama duplikat
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) !== String(userId) && String(data[i][1]).toLowerCase() === newName.toLowerCase()) {
      return jsonOut({ ok: false, error: 'Nama sudah dipakai user lain' });
    }
  }
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(userId)) {
      sh.getRange(i + 1, 2).setValue(newName);
      return jsonOut({ ok: true, msg: 'Nama diperbarui', name: newName });
    }
  }
  return jsonOut({ ok: false, error: 'User tidak ditemukan' });
}

function adminResetPassword_(body) {
  const deny = requireAdmin_(body);
  if (deny) return deny;
  const userId = body.userId;
  const password = String(body.password || '').trim();
  if (!userId || password.length < 4) return jsonOut({ ok: false, error: 'userId & password (min 4) wajib' });

  const ss = getSS();
  const sh = ss.getSheetByName('Users');
  const data = sh.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(userId)) {
      sh.getRange(i + 1, 3).setValue(hashPass(password));
      return jsonOut({ ok: true, msg: 'Password direset' });
    }
  }
  return jsonOut({ ok: false, error: 'User tidak ditemukan' });
}

/* ========== ADMIN SCORES CRUD ========== */
function listScores_(body) {
  const deny = requireAdmin_(body);
  if (deny) return deny;
  const ss = getSS();
  const sh = ss.getSheetByName('Scores');
  const data = sh.getDataRange().getValues();
  const rows = data.slice(1).map(r => ({
    id: r[0],
    userId: r[1],
    name: r[2],
    subject: r[3],
    score: r[4],
    correct: r[5],
    total: r[6],
    created_at: r[7]
  })).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  return jsonOut({ ok: true, scores: rows.slice(0, 300) });
}

function adminDeleteScore_(body) {
  const deny = requireAdmin_(body);
  if (deny) return deny;
  const id = body.id || body.scoreId;
  if (!id) return jsonOut({ ok: false, error: 'id skor wajib' });

  const ss = getSS();
  const sh = ss.getSheetByName('Scores');
  const data = sh.getDataRange().getValues();
  for (let i = data.length - 1; i >= 1; i--) {
    if (String(data[i][0]) === String(id)) {
      sh.deleteRow(i + 1);
      return jsonOut({ ok: true, msg: 'Skor dihapus' });
    }
  }
  return jsonOut({ ok: false, error: 'Skor tidak ditemukan' });
}

function adminDeleteScores_(body) {
  const deny = requireAdmin_(body);
  if (deny) return deny;
  const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
  if (!ids.length) return jsonOut({ ok: false, error: 'ids wajib (array)' });
  const set = {};
  ids.forEach(id => { set[id] = true; });
  const ss = getSS();
  const sh = ss.getSheetByName('Scores');
  const data = sh.getDataRange().getValues();
  let deleted = 0;
  for (let i = data.length - 1; i >= 1; i--) {
    if (set[String(data[i][0])]) {
      sh.deleteRow(i + 1);
      deleted++;
    }
  }
  return jsonOut({ ok: true, deleted: deleted });
}

function adminUpdateScore_(body) {
  const deny = requireAdmin_(body);
  if (deny) return deny;
  const id = body.id || body.scoreId;
  if (!id) return jsonOut({ ok: false, error: 'id skor wajib' });
  const score = body.score != null ? Number(body.score) : null;
  const correct = body.correct != null ? Number(body.correct) : null;
  const total = body.total != null ? Number(body.total) : null;

  const ss = getSS();
  const sh = ss.getSheetByName('Scores');
  const data = sh.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(id)) {
      if (score != null && !isNaN(score)) sh.getRange(i + 1, 5).setValue(score);
      if (correct != null && !isNaN(correct)) sh.getRange(i + 1, 6).setValue(correct);
      if (total != null && !isNaN(total)) sh.getRange(i + 1, 7).setValue(total);
      return jsonOut({ ok: true, msg: 'Skor diperbarui' });
    }
  }
  return jsonOut({ ok: false, error: 'Skor tidak ditemukan' });
}

function adminDeleteHall_(body) {
  const deny = requireAdmin_(body);
  if (deny) return deny;
  const subject = body.subject;
  const userId = body.userId;
  const ss = getSS();
  const sh = ss.getSheetByName('HallOfFame');
  const data = sh.getDataRange().getValues();
  let deleted = 0;
  for (let i = data.length - 1; i >= 1; i--) {
    const matchSub = !subject || data[i][0] === subject;
    const matchUser = !userId || String(data[i][3]) === String(userId);
    if (matchSub && matchUser) {
      sh.deleteRow(i + 1);
      deleted++;
    }
  }
  return jsonOut({ ok: true, deleted: deleted });
}
