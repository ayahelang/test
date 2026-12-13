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
    try { return SpreadsheetApp.openById(id); } catch (e) {
      // Jangan buat spreadsheet baru otomatis jika ID ada tapi gagal dibuka —
      // agar data lama tidak "hilang" karena property tertimpa.
      throw new Error('Gagal membuka Spreadsheet ID: ' + id + ' — ' + e);
    }
  }
  const ss = SpreadsheetApp.create('Tes Pintar SMA - Database');
  PROP.setProperty(SS_KEY, ss.getId());
  bootstrapNewSpreadsheet_(ss);
  return ss;
}

/** Hanya untuk spreadsheet BARU (kosong). Jangan dipanggil pada DB yang sudah ada. */
function bootstrapNewSpreadsheet_(ss) {
  ensureSheetHeaders_(ss, 'Users', ['id', 'name', 'password', 'created_at', 'last_login', 'unlocked_paid', 'class_name']);
  ensureSheetHeaders_(ss, 'Visits', ['date', 'count', 'updated_at']);
  ensureSheetHeaders_(ss, 'Scores', ['id', 'user_id', 'name', 'subject', 'score', 'correct', 'total', 'created_at', 'class_name', 'mode', 'time_sec']);
  ensureSheetHeaders_(ss, 'HallOfFame', ['subject', 'name', 'score', 'user_id', 'achieved_at', 'note', 'correct', 'total']);
  ensureSheetHeaders_(ss, 'Classes', ['id', 'name', 'created_at']);
  ensureSheetHeaders_(ss, 'Config', ['key', 'value', 'updated_at']);
  ensureSheetHeaders_(ss, 'Questions', ['id', 'subject', 'topic', 'q', 'options_json', 'answer', 'explain', 'active', 'updated_at']);
  const cfg = ss.getSheetByName('Config');
  if (cfg.getLastRow() < 2) {
    cfg.appendRow(['paid_subjects', '[]', new Date().toISOString()]);
    cfg.appendRow(['payment_info', PROP.getProperty('PAYMENT_INFO') || 'Transfer ke rekening admin', new Date().toISOString()]);
    cfg.appendRow(['question_mode', 'client_json', new Date().toISOString()]);
  }
  const def = ss.getSheetByName('Sheet1');
  if (def && ss.getSheets().length > 1) ss.deleteSheet(def);
}

/** Buat sheet jika belum ada; jika sudah ada, JANGAN clear. Tambah header kolom yang kurang. */
function ensureSheetHeaders_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    return sh;
  }
  // Sheet sudah ada — pastikan header baris 1 cukup kolom (tanpa menghapus data)
  const lastCol = Math.max(sh.getLastColumn(), 1);
  const existing = sh.getRange(1, 1, 1, Math.max(lastCol, headers.length)).getValues()[0];
  for (let c = 0; c < headers.length; c++) {
    const cur = existing[c];
    if (cur === '' || cur == null) {
      sh.getRange(1, c + 1).setValue(headers[c]).setFontWeight('bold');
    }
  }
  return sh;
}

function ensureSheets() {
  const ss = getSS();
  ensureSheetHeaders_(ss, 'Users', ['id', 'name', 'password', 'created_at', 'last_login', 'unlocked_paid', 'class_name']);
  ensureSheetHeaders_(ss, 'Scores', ['id', 'user_id', 'name', 'subject', 'score', 'correct', 'total', 'created_at', 'class_name', 'mode', 'time_sec']);
  ensureSheetHeaders_(ss, 'HallOfFame', ['subject', 'name', 'score', 'user_id', 'achieved_at', 'note', 'correct', 'total']);
  ensureSheetHeaders_(ss, 'Classes', ['id', 'name', 'created_at']);
  ensureSheetHeaders_(ss, 'Config', ['key', 'value', 'updated_at']);
  ensureSheetHeaders_(ss, 'Questions', ['id', 'subject', 'topic', 'q', 'options_json', 'answer', 'explain', 'active', 'updated_at']);
  return ss;
}

/** Kompatibilitas: jangan clear apapun */
function initSheets_(ss) {
  bootstrapNewSpreadsheet_(ss);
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
    recordvisit: 'recordVisit',
    getsubjectstats: 'getSubjectStats',
    getvisitstats: 'getVisitStats',
    submitscore: 'submitScore',
    halloffame: 'hallOfFame',
    myscores: 'myScores',
    getconfig: 'getConfig',
    adminlogin: 'adminLogin',
    adminsetpaid: 'adminSetPaid',
    adminlistusers: 'adminListUsers',
    adminbulkaddusers: 'adminBulkAddUsers',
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
    admindeletehall: 'adminDeleteHall',
    getquestions: 'getQuestions',
    scoreanswers: 'scoreAnswers',
    adminuploadquestions: 'adminUploadQuestions',
    adminsetquestionmode: 'adminSetQuestionMode',
    admincountquestions: 'adminCountQuestions',
    listclasses: 'listClasses',
    listnamesbyclass: 'listNamesByClass',
    changepassword: 'changePassword',
    adminbulkresetpassword: 'adminBulkResetPassword',
    adminlistquestions: 'adminListQuestions',
    admindeletequestions: 'adminDeleteQuestions',
    adminsetclasssubjects: 'adminSetClassSubjects',
    adminsetusersubjects: 'adminSetUserSubjects',
    adminlistclasses: 'adminListClasses',
    adminaddclass: 'adminAddClass',
    admindeleteclass: 'adminDeleteClass',
    adminupdateclass: 'adminUpdateClass',
    adminrekap: 'adminRekap'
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
      case 'recordVisit': return recordVisit_(body);
      case 'getSubjectStats': return getSubjectStats_(body);
      case 'getVisitStats': return getVisitStats_(body);
      case 'submitScore':        return submitScore_(body);
      case 'hallOfFame':         return hallOfFame_(body);
      case 'myScores':           return myScores_(body);
      case 'getConfig':          return getConfig_();
      case 'adminLogin':         return adminLogin_(body);
      case 'adminSetPaid':       return adminSetPaid_(body);
      case 'adminListUsers':     return adminListUsers_(body);
      case 'adminBulkAddUsers':  return adminBulkAddUsers_(body);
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
      case 'getQuestions':         return getQuestions_(body);
      case 'scoreAnswers':         return scoreAnswers_(body);
      case 'adminUploadQuestions': return adminUploadQuestions_(body);
      case 'adminSetQuestionMode': return adminSetQuestionMode_(body);
      case 'adminCountQuestions':  return adminCountQuestions_(body);
      case 'listClasses':        return listClasses_(body);
      case 'listNamesByClass':   return listNamesByClass_(body);
      case 'changePassword':     return changePassword_(body);
      case 'adminBulkResetPassword': return adminBulkResetPassword_(body);
      case 'adminListQuestions': return adminListQuestions_(body);
      case 'adminDeleteQuestions': return adminDeleteQuestions_(body);
      case 'adminSetClassSubjects': return adminSetClassSubjects_(body);
      case 'adminSetUserSubjects': return adminSetUserSubjects_(body);
      case 'adminListClasses':   return adminListClasses_(body);
      case 'adminAddClass':      return adminAddClass_(body);
      case 'adminDeleteClass':   return adminDeleteClass_(body);
      case 'adminUpdateClass':   return adminUpdateClass_(body);
      case 'adminRekap':         return adminRekap_(body);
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

  const className = String(body.className || body.class_name || '').trim();
  const id = Utilities.getUuid();
  sh.appendRow([id, name, hashPass(password), nowISO(), '', '[]', className]);
  return jsonOut({ ok: true, user: { id, name, unlocked_paid: [], class_name: className }, msg: 'Pendaftaran berhasil!' });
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
      const className = data[i].length > 6 ? String(data[i][6] || '') : '';
      return jsonOut({
        ok: true,
        user: { id: data[i][0], name: data[i][1], unlocked_paid: unlocked, class_name: className }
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
  const mode = String(body.mode || '').trim();
  const timeSec = Number(body.time_sec) || 0;

  if (!userId || !name || !subject) return jsonOut({ ok: false, error: 'Data tidak lengkap' });
  if (score < 0 || score > 100) return jsonOut({ ok: false, error: 'Skor tidak valid' });

  let className = String(body.className || body.class_name || '').trim();
  const ss = getSS();
  // fallback: ambil kelas dari Users
  if (!className) {
    const ush = ss.getSheetByName('Users');
    const udata = ush.getDataRange().getValues();
    for (let i = 1; i < udata.length; i++) {
      if (String(udata[i][0]) === String(userId)) {
        className = udata[i].length > 6 ? String(udata[i][6] || '') : '';
        break;
      }
    }
  }
  const sh = ss.getSheetByName('Scores');
  const id = Utilities.getUuid();
  const ts = nowISO();
  // Kolom: id, user_id, name, subject, score, correct, total, created_at, class_name, mode, time_sec
  ensureSheetHeaders_(ss, 'Scores', ['id','user_id','name','subject','score','correct','total','created_at','class_name','mode','time_sec']);
  sh.appendRow([id, userId, name, subject, score, correct, total, ts, className, mode, timeSec]);
  updateHallOfFame_(ss, subject, name, score, userId, ts, correct, total);
  return jsonOut({ ok: true, msg: 'Skor tersimpan', id, score });
}

function updateHallOfFame_(ss, subject, name, score, userId, ts, correct, total) {
  const sh = ss.getSheetByName('HallOfFame');
  const data = sh.getDataRange().getValues();
  const rows = [];
  for (let i = 1; i < data.length; i++) {
    if (data[i][0] === subject && String(data[i][3]) === String(userId)) {
      rows.push({ row: i + 1, score: Number(data[i][2]) || 0 });
    }
  }
  correct = Number(correct) || 0;
  total = Number(total) || 0;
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
          // name, score, user_id, achieved_at, note, correct, total  (cols 2-8)
          sh.getRange(i + 1, 2, i + 1, 8).setValues([[name, score, userId, ts, '', correct, total]]);
          break;
        }
      }
    }
  } else {
    sh.appendRow([subject, name, score, userId, ts, '', correct, total]);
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
    note: r[5],
    correct: r.length > 6 ? (Number(r[6]) || 0) : 0,
    total: r.length > 7 ? (Number(r[7]) || 0) : 0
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
  const classSubjects = safeParseJson(cfg.class_subjects, {});
  return jsonOut({
    ok: true,
    paid_subjects: paid,
    class_subjects: classSubjects,
    question_mode: getQuestionMode_(),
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
    unlocked_paid: safeParseJson(r[5], []),
    class_name: r.length > 6 ? String(r[6] || '') : ''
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

  // Build userId -> class_name map for fallback (skor lama tanpa class_name)
  const userClass = {};
  const ush = ss.getSheetByName('Users');
  if (ush) {
    const udata = ush.getDataRange().getValues();
    for (let i = 1; i < udata.length; i++) {
      const uid = String(udata[i][0] || '');
      const cn = udata[i].length > 6 ? String(udata[i][6] || '') : '';
      if (uid) userClass[uid] = cn;
    }
  }

  const rows = data.slice(1).map(r => {
    let cn = r.length > 8 ? String(r[8] || '') : '';
    // Jika kolom 8 ternyata mode (bukan kelas), atau kosong → ambil dari Users
    if (!cn || cn === 'practice' || cn === 'exam' || cn === 'quiz' || cn === 'timed') {
      const uid = String(r[1] || '');
      cn = userClass[uid] || '';
    }
    return {
      id: r[0],
      userId: r[1],
      name: r[2],
      subject: r[3],
      score: r[4],
      correct: r[5],
      total: r[6],
      created_at: r[7],
      class_name: cn
    };
  }).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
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


/* ========== CLASSES ========== */
function listClasses_(body) {
  const ss = getSS();
  const sh = ss.getSheetByName('Classes');
  if (!sh) return jsonOut({ ok: true, classes: [] });
  const data = sh.getDataRange().getValues();
  const classes = data.slice(1).filter(r => r[0]).map(r => ({
    id: r[0], name: String(r[1] || ''), created_at: r[2] || ''
  })).sort((a, b) => String(a.name).localeCompare(String(b.name), 'id'));
  return jsonOut({ ok: true, classes: classes });
}

function adminListClasses_(body) {
  if (!checkAdmin_(body.token)) return jsonOut({ ok: false, error: 'Unauthorized' });
  const ss = getSS();
  const sh = ss.getSheetByName('Classes');
  const ush = ss.getSheetByName('Users');
  const udata = ush.getDataRange().getValues();
  const membersByClass = {};
  for (let i = 1; i < udata.length; i++) {
    const cn = udata[i].length > 6 ? String(udata[i][6] || '') : '';
    if (!cn) continue;
    if (!membersByClass[cn]) membersByClass[cn] = [];
    membersByClass[cn].push({ id: udata[i][0], name: udata[i][1] });
  }
  const data = sh ? sh.getDataRange().getValues() : [['id','name','created_at']];
  const classes = data.slice(1).filter(r => r[0]).map(r => {
    const name = String(r[1] || '');
    const members = membersByClass[name] || [];
    return {
      id: r[0],
      name: name,
      created_at: r[2] || '',
      member_count: members.length,
      members: members
    };
  }).sort((a, b) => String(a.name).localeCompare(String(b.name), 'id'));
  return jsonOut({ ok: true, classes: classes });
}

function adminAddClass_(body) {
  if (!checkAdmin_(body.token)) return jsonOut({ ok: false, error: 'Unauthorized' });
  const name = String(body.name || '').trim();
  if (name.length < 1) return jsonOut({ ok: false, error: 'Nama kelas wajib' });
  const ss = getSS();
  const sh = ss.getSheetByName('Classes');
  const data = sh.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][1]).toLowerCase() === name.toLowerCase()) {
      return jsonOut({ ok: false, error: 'Kelas sudah ada' });
    }
  }
  const id = Utilities.getUuid();
  sh.appendRow([id, name, nowISO()]);
  return jsonOut({ ok: true, class: { id: id, name: name } });
}

function adminDeleteClass_(body) {
  if (!checkAdmin_(body.token)) return jsonOut({ ok: false, error: 'Unauthorized' });
  const id = body.id;
  const name = String(body.name || '').trim();
  if (!id && !name) return jsonOut({ ok: false, error: 'id atau name wajib' });
  const ss = getSS();
  const sh = ss.getSheetByName('Classes');
  const data = sh.getDataRange().getValues();
  for (let i = data.length - 1; i >= 1; i--) {
    if ((id && String(data[i][0]) === String(id)) || (name && String(data[i][1]).toLowerCase() === name.toLowerCase())) {
      sh.deleteRow(i + 1);
      return jsonOut({ ok: true });
    }
  }
  return jsonOut({ ok: false, error: 'Kelas tidak ditemukan' });
}

function adminUpdateClass_(body) {
  if (!checkAdmin_(body.token)) return jsonOut({ ok: false, error: 'Unauthorized' });
  const id = body.id;
  const newName = String(body.name || '').trim();
  if (!id || !newName) return jsonOut({ ok: false, error: 'id & name wajib' });
  const ss = getSS();
  const sh = ss.getSheetByName('Classes');
  const data = sh.getDataRange().getValues();
  let oldName = '';
  let row = -1;
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(id)) {
      oldName = String(data[i][1] || '');
      row = i + 1;
      break;
    }
  }
  if (row < 0) return jsonOut({ ok: false, error: 'Kelas tidak ditemukan' });
  sh.getRange(row, 2).setValue(newName);
  // rename on users
  if (oldName && oldName !== newName) {
    const ush = ss.getSheetByName('Users');
    const udata = ush.getDataRange().getValues();
    for (let i = 1; i < udata.length; i++) {
      if (udata[i].length > 6 && String(udata[i][6]) === oldName) {
        ush.getRange(i + 1, 7).setValue(newName);
      }
    }
  }
  return jsonOut({ ok: true, name: newName });
}

function adminRekap_(body) {
  if (!checkAdmin_(body.token)) return jsonOut({ ok: false, error: 'Unauthorized' });
  const filterClass = String(body.className || body.class_name || '').trim();
  const filterSubject = String(body.subject || '').trim();
  const ss = getSS();
  const sh = ss.getSheetByName('Scores');
  const data = sh.getDataRange().getValues();

  const userClass = {};
  const ush = ss.getSheetByName('Users');
  if (ush) {
    const udata = ush.getDataRange().getValues();
    for (let i = 1; i < udata.length; i++) {
      const uid = String(udata[i][0] || '');
      const cn = udata[i].length > 6 ? String(udata[i][6] || '') : '';
      if (uid) userClass[uid] = cn;
    }
  }

  let rows = data.slice(1).filter(r => r[0]).map(r => {
    let cn = r.length > 8 ? String(r[8] || '') : '';
    if (!cn || cn === 'practice' || cn === 'exam' || cn === 'quiz' || cn === 'timed') {
      cn = userClass[String(r[1] || '')] || '';
    }
    return {
      id: r[0],
      userId: r[1],
      name: String(r[2] || ''),
      subject: String(r[3] || ''),
      score: Number(r[4]) || 0,
      correct: Number(r[5]) || 0,
      total: Number(r[6]) || 0,
      created_at: r[7] || '',
      class_name: cn
    };
  });
  if (filterClass) rows = rows.filter(r => r.class_name === filterClass);
  if (filterSubject) rows = rows.filter(r => r.subject === filterSubject);
  rows.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  // summary
  const byUser = {};
  rows.forEach(r => {
    const key = r.userId + '|' + r.subject;
    if (!byUser[key] || r.score > byUser[key].score) byUser[key] = r;
  });
  const best = Object.values(byUser);
  const avg = best.length ? Math.round(best.reduce((s, r) => s + r.score, 0) / best.length) : 0;
  return jsonOut({
    ok: true,
    rows: rows.slice(0, 500),
    summary: {
      total_records: rows.length,
      unique_students: new Set(rows.map(r => r.userId)).size,
      average_best: avg,
      filter_class: filterClass,
      filter_subject: filterSubject
    }
  });
}


/* ========== QUESTION BANK & MODE ========== */
/*
  Modes (Config key: question_mode):
  - client_json   : soal dari file JSON di GitHub Pages (cepat, kunci di client)
  - sheet_full    : soal dari Sheet, kunci ikut dikirim, nilai di client
  - sheet_secure  : soal dari Sheet TANPA kunci, nilai di server (GAS)
  - hybrid        : Latihan = sheet_full/json; Ujian = sheet_secure
*/

function ensureQuestionsSheet_(ss) {
  return ensureSheetHeaders_(ss, 'Questions', ['id', 'subject', 'topic', 'q', 'options_json', 'answer', 'explain', 'active', 'updated_at']);
}

function getQuestionMode_() {
  var ss = getSS();
  var sh = ss.getSheetByName('Config');
  if (!sh) return 'client_json';
  var data = sh.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === 'question_mode') {
      var m = String(data[i][1] || 'client_json').trim();
      if (['client_json', 'sheet_full', 'sheet_secure', 'hybrid'].indexOf(m) >= 0) return m;
      return 'client_json';
    }
  }
  return 'client_json';
}

function setConfigValue_(key, value) {
  var ss = getSS();
  var sh = ss.getSheetByName('Config');
  var data = sh.getDataRange().getValues();
  for (var i = 1; i < data.length; i++) {
    if (data[i][0] === key) {
      sh.getRange(i + 1, 2, i + 1, 3).setValues([[String(value), nowISO()]]);
      return;
    }
  }
  sh.appendRow([key, String(value), nowISO()]);
}

function adminSetQuestionMode_(body) {
  if (typeof checkAdmin_ === 'function') {
    if (!checkAdmin_(body.token)) return jsonOut({ ok: false, error: 'Unauthorized' });
  } else if (typeof requireAdmin_ === 'function') {
    var deny = requireAdmin_(body);
    if (deny) return deny;
  } else {
    return jsonOut({ ok: false, error: 'Admin auth tidak tersedia' });
  }
  var mode = String(body.mode || '').trim();
  if (['client_json', 'sheet_full', 'sheet_secure', 'hybrid'].indexOf(mode) < 0) {
    return jsonOut({ ok: false, error: 'Mode tidak valid' });
  }
  setConfigValue_('question_mode', mode);
  return jsonOut({ ok: true, question_mode: mode });
}

function getQuestions_(body) {
  var subject = String(body.subject || '').trim();
  if (!subject) return jsonOut({ ok: false, error: 'subject wajib' });
  var mode = getQuestionMode_();
  var wantSecure = !!body.secure || body.exam === true || body.exam === 'true';
  // hybrid: secure only when exam flag
  var stripAnswers = (mode === 'sheet_secure') || (mode === 'hybrid' && wantSecure);
  // client_json should not use this endpoint for normal flow, but if called:
  if (mode === 'client_json' && !body.forceSheet) {
    return jsonOut({
      ok: true,
      source: 'client_json',
      question_mode: mode,
      message: 'Gunakan file JSON lokal',
      questions: []
    });
  }

  var ss = getSS();
  ensureQuestionsSheet_(ss);
  var sh = ss.getSheetByName('Questions');
  var data = sh.getDataRange().getValues();
  var list = [];
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][1]) !== subject) continue;
    if (data[i][7] === false || data[i][7] === 'FALSE' || data[i][7] === 0) continue;
    var opts = safeParseJson(data[i][4], []);
    if (!Array.isArray(opts)) opts = [];
    var item = {
      id: data[i][0],
      topic: String(data[i][2] || ''),
      q: String(data[i][3] || ''),
      options: opts
    };
    if (!stripAnswers) {
      item.answer = Number(data[i][5]);
      if (isNaN(item.answer)) item.answer = 0;
      item.explain = String(data[i][6] || '');
    }
    list.push(item);
  }
  return jsonOut({
    ok: true,
    source: 'sheet',
    question_mode: mode,
    secure: stripAnswers,
    count: list.length,
    questions: list
  });
}

function scoreAnswers_(body) {
  // Server-side scoring for sheet_secure / hybrid exam
  var subject = String(body.subject || '').trim();
  var answers = body.answers; // [{ id, choice }] choice = index
  if (!subject || !Array.isArray(answers)) {
    return jsonOut({ ok: false, error: 'subject & answers wajib' });
  }
  var ss = getSS();
  ensureQuestionsSheet_(ss);
  var sh = ss.getSheetByName('Questions');
  var data = sh.getDataRange().getValues();
  var keyMap = {};
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][1]) !== subject) continue;
    keyMap[String(data[i][0])] = {
      answer: Number(data[i][5]) || 0,
      explain: String(data[i][6] || ''),
      q: String(data[i][3] || ''),
      options: safeParseJson(data[i][4], []),
      topic: String(data[i][2] || '')
    };
  }
  var details = [];
  var correct = 0;
  for (var j = 0; j < answers.length; j++) {
    var a = answers[j];
    var meta = keyMap[String(a.id)];
    if (!meta) {
      details.push({ id: a.id, ok: false, missing: true });
      continue;
    }
    var ok = Number(a.choice) === meta.answer;
    if (ok) correct++;
    details.push({
      id: a.id,
      ok: ok,
      choice: Number(a.choice),
      answer: meta.answer,
      explain: meta.explain,
      q: meta.q,
      options: meta.options,
      topic: meta.topic
    });
  }
  var total = answers.length;
  var score = total ? Math.round(correct / total * 100) : 0;
  return jsonOut({
    ok: true,
    score: score,
    correct: correct,
    total: total,
    details: details
  });
}

function adminUploadQuestions_(body) {
  if (typeof checkAdmin_ === 'function') {
    if (!checkAdmin_(body.token)) return jsonOut({ ok: false, error: 'Unauthorized' });
  } else if (typeof requireAdmin_ === 'function') {
    var deny = requireAdmin_(body);
    if (deny) return deny;
  } else {
    return jsonOut({ ok: false, error: 'Admin auth tidak tersedia' });
  }
  var subject = String(body.subject || '').trim();
  var questions = body.questions;
  var replace = body.replace !== false; // default replace subject
  if (!subject) return jsonOut({ ok: false, error: 'subject wajib' });
  if (!Array.isArray(questions) || !questions.length) {
    return jsonOut({ ok: false, error: 'questions harus array tidak kosong' });
  }
  var ss = getSS();
  var sh = ensureQuestionsSheet_(ss);
  if (replace) {
    var data = sh.getDataRange().getValues();
    // delete from bottom
    for (var i = data.length - 1; i >= 1; i--) {
      if (String(data[i][1]) === subject) sh.deleteRow(i + 1);
    }
  }
  var added = 0;
  var ts = nowISO();
  for (var k = 0; k < questions.length; k++) {
    var q = questions[k];
    var opts = q.options;
    if (!Array.isArray(opts)) continue;
    var id = q.id != null ? String(q.id) : Utilities.getUuid();
    var topic = String(q.topic || '');
    var text = String(q.q || q.question || '');
    var answer = Number(q.answer);
    if (isNaN(answer)) answer = 0;
    var explain = String(q.explain || '');
    sh.appendRow([id, subject, topic, text, JSON.stringify(opts), answer, explain, true, ts]);
    added++;
  }
  return jsonOut({ ok: true, added: added, subject: subject, replace: replace });
}

function adminCountQuestions_(body) {
  if (typeof checkAdmin_ === 'function') {
    if (!checkAdmin_(body.token)) return jsonOut({ ok: false, error: 'Unauthorized' });
  } else if (typeof requireAdmin_ === 'function') {
    var deny = requireAdmin_(body);
    if (deny) return deny;
  }
  var ss = getSS();
  ensureQuestionsSheet_(ss);
  var sh = ss.getSheetByName('Questions');
  var data = sh.getDataRange().getValues();
  var counts = {};
  for (var i = 1; i < data.length; i++) {
    var sub = String(data[i][1] || '');
    if (!sub) continue;
    counts[sub] = (counts[sub] || 0) + 1;
  }
  return jsonOut({ ok: true, counts: counts, question_mode: getQuestionMode_() });
}

/* ========== ADMIN BULK ADD USERS ========== */
function adminBulkAddUsers_(body) {
  const denyBulk = requireAdmin_(body);
  if (denyBulk) return denyBulk;
  const users = body.users;
  if (!Array.isArray(users) || !users.length) {
    return jsonOut({ ok: false, error: 'Kirim array users (minimal 1)' });
  }
  if (users.length > 500) {
    return jsonOut({ ok: false, error: 'Maksimal 500 user per batch' });
  }

  const ss = getSS();
  const sh = ss.getSheetByName('Users');
  const data = sh.getDataRange().getValues();
  const existing = {};
  for (let i = 1; i < data.length; i++) {
    existing[String(data[i][1]).toLowerCase()] = true;
  }

  const added = [];
  const skipped = [];
  const errors = [];

  users.forEach(function (u, idx) {
    try {
      const name = String((u && u.name) || '').trim();
      const password = String((u && (u.password || u.pass)) || '').trim();
      const className = String((u && (u.class_name || u.className || u.kelas)) || '').trim();
      if (name.length < 2) {
        errors.push({ index: idx, name: name, error: 'Nama minimal 2 karakter' });
        return;
      }
      if (password.length < 4) {
        errors.push({ index: idx, name: name, error: 'Password minimal 4 karakter' });
        return;
      }
      if (existing[name.toLowerCase()]) {
        skipped.push({ name: name, reason: 'Sudah terdaftar' });
        return;
      }
      const id = Utilities.getUuid();
      sh.appendRow([id, name, hashPass(password), nowISO(), '', '[]', className]);
      if (className) ensureClassExists_(ss, className);
      existing[name.toLowerCase()] = true;
      added.push({ id: id, name: name, class_name: className });
    } catch (e) {
      errors.push({ index: idx, error: String(e) });
    }
  });

  return jsonOut({
    ok: true,
    added: added.length,
    skipped: skipped.length,
    errors: errors.length,
    details: { added: added, skipped: skipped, errors: errors }
  });
}

/* ========== LIST NAMES BY CLASS (public for login) ========== */
function listNamesByClass_(body) {
  const className = String(body.className || body.class_name || '').trim();
  if (!className) return jsonOut({ ok: false, error: 'Kelas wajib' });
  const ss = getSS();
  const sh = ss.getSheetByName('Users');
  const data = sh.getDataRange().getValues();
  const names = [];
  for (let i = 1; i < data.length; i++) {
    const cn = data[i].length > 6 ? String(data[i][6] || '') : '';
    if (cn === className) {
      names.push({ id: data[i][0], name: String(data[i][1] || '') });
    }
  }
  names.sort((a, b) => a.name.localeCompare(b.name, 'id'));
  return jsonOut({ ok: true, class_name: className, names: names });
}

/* ========== CHANGE PASSWORD (siswa) ========== */
function changePassword_(body) {
  const userId = body.userId;
  const oldPassword = String(body.oldPassword || body.password || '').trim();
  const newPassword = String(body.newPassword || '').trim();
  if (!userId) return jsonOut({ ok: false, error: 'userId wajib' });
  if (newPassword.length < 4) return jsonOut({ ok: false, error: 'Password baru minimal 4 karakter' });
  const ss = getSS();
  const sh = ss.getSheetByName('Users');
  const data = sh.getDataRange().getValues();
  const hOld = hashPass(oldPassword);
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(userId)) {
      if (String(data[i][2]) !== hOld) {
        return jsonOut({ ok: false, error: 'Password lama salah' });
      }
      sh.getRange(i + 1, 3).setValue(hashPass(newPassword));
      return jsonOut({ ok: true, msg: 'Password berhasil diubah' });
    }
  }
  return jsonOut({ ok: false, error: 'User tidak ditemukan' });
}

/* ========== ADMIN BULK RESET PASSWORD ========== */
function adminBulkResetPassword_(body) {
  const deny = requireAdmin_(body);
  if (deny) return deny;
  const newPassword = String(body.password || body.newPassword || '').trim();
  if (newPassword.length < 4) return jsonOut({ ok: false, error: 'Password baru minimal 4 karakter' });
  let ids = Array.isArray(body.userIds) ? body.userIds.map(String) : [];
  const className = String(body.className || body.class_name || '').trim();
  const ss = getSS();
  const sh = ss.getSheetByName('Users');
  const data = sh.getDataRange().getValues();
  const h = hashPass(newPassword);
  let updated = 0;
  if (className && !ids.length) {
    // reset all in class
    for (let i = 1; i < data.length; i++) {
      const cn = data[i].length > 6 ? String(data[i][6] || '') : '';
      if (cn === className) {
        sh.getRange(i + 1, 3).setValue(h);
        updated++;
      }
    }
  } else {
    if (!ids.length) return jsonOut({ ok: false, error: 'userIds atau className wajib' });
    const set = {};
    ids.forEach(id => { set[id] = true; });
    for (let i = 1; i < data.length; i++) {
      if (set[String(data[i][0])]) {
        sh.getRange(i + 1, 3).setValue(h);
        updated++;
      }
    }
  }
  return jsonOut({ ok: true, updated: updated, msg: updated + ' password direset' });
}

/* ========== ADMIN LIST / DELETE QUESTIONS ========== */
function adminListQuestions_(body) {
  const deny = requireAdmin_(body);
  if (deny) return deny;
  const subject = String(body.subject || '').trim();
  const ss = getSS();
  ensureQuestionsSheet_(ss);
  const sh = ss.getSheetByName('Questions');
  const data = sh.getDataRange().getValues();
  const list = [];
  for (let i = 1; i < data.length; i++) {
    if (subject && String(data[i][1]) !== subject) continue;
    list.push({
      id: data[i][0],
      subject: String(data[i][1] || ''),
      topic: String(data[i][2] || ''),
      q: String(data[i][3] || '').slice(0, 160),
      options_count: (safeParseJson(data[i][4], []) || []).length,
      answer: data[i][5],
      active: data[i][7] !== false && data[i][7] !== 'FALSE' && data[i][7] !== 0,
      updated_at: data[i][8] || ''
    });
  }
  // summary by subject
  const counts = {};
  for (let i = 1; i < data.length; i++) {
    const sub = String(data[i][1] || '');
    if (!sub) continue;
    counts[sub] = (counts[sub] || 0) + 1;
  }
  return jsonOut({ ok: true, questions: list.slice(0, 500), counts: counts, total: list.length });
}

function adminDeleteQuestions_(body) {
  const deny = requireAdmin_(body);
  if (deny) return deny;
  const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
  const subject = String(body.subject || '').trim();
  const ss = getSS();
  ensureQuestionsSheet_(ss);
  const sh = ss.getSheetByName('Questions');
  const data = sh.getDataRange().getValues();
  let deleted = 0;
  if (ids.length) {
    const set = {};
    ids.forEach(id => { set[id] = true; });
    for (let i = data.length - 1; i >= 1; i--) {
      if (set[String(data[i][0])]) {
        sh.deleteRow(i + 1);
        deleted++;
      }
    }
  } else if (subject) {
    for (let i = data.length - 1; i >= 1; i--) {
      if (String(data[i][1]) === subject) {
        sh.deleteRow(i + 1);
        deleted++;
      }
    }
  } else {
    return jsonOut({ ok: false, error: 'ids atau subject wajib' });
  }
  return jsonOut({ ok: true, deleted: deleted });
}

/* ========== CLASS / USER SUBJECT ACCESS ========== */
function adminSetClassSubjects_(body) {
  const deny = requireAdmin_(body);
  if (deny) return deny;
  // body.class_subjects = { "51": ["asas2026","webdesign"], "52": ["asas2026"] }
  // empty array or missing class = semua mapel non-paid terbuka
  const map = body.class_subjects && typeof body.class_subjects === 'object' ? body.class_subjects : null;
  if (!map) return jsonOut({ ok: false, error: 'class_subjects objek wajib' });
  const ss = getSS();
  const sh = ss.getSheetByName('Config');
  const data = sh.getDataRange().getValues();
  let row = -1;
  for (let i = 1; i < data.length; i++) {
    if (data[i][0] === 'class_subjects') { row = i + 1; break; }
  }
  const val = JSON.stringify(map);
  if (row > 0) {
    sh.getRange(row, 2).setValue(val);
    sh.getRange(row, 3).setValue(nowISO());
  } else {
    sh.appendRow(['class_subjects', val, nowISO()]);
  }
  return jsonOut({ ok: true, class_subjects: map });
}

function adminSetUserSubjects_(body) {
  const deny = requireAdmin_(body);
  if (deny) return deny;
  const userId = body.userId;
  // subjects = array of subject ids the user may open (also used as unlocked_paid)
  const subjects = Array.isArray(body.subjects) ? body.subjects : null;
  if (!userId || !subjects) return jsonOut({ ok: false, error: 'userId & subjects (array) wajib' });
  const ss = getSS();
  const sh = ss.getSheetByName('Users');
  const data = sh.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(userId)) {
      sh.getRange(i + 1, 6).setValue(JSON.stringify(subjects));
      return jsonOut({ ok: true, unlocked_paid: subjects });
    }
  }
  return jsonOut({ ok: false, error: 'User tidak ditemukan' });
}

function ensureClassExists_(ss, className) {
  className = String(className || '').trim();
  if (!className) return;
  const sh = ss.getSheetByName('Classes');
  if (!sh) return;
  const data = sh.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][1]).toLowerCase() === className.toLowerCase()) return;
  }
  sh.appendRow([Utilities.getUuid(), className, nowISO()]);
}


/* ========== Visit counter ========== */
function visitTodayKey_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd');
}
function recordVisit_(body) {
  const lock = LockService.getScriptLock();
  try { lock.waitLock(5000); } catch (e) {}
  try {
    const ss = getSS();
    ensureSheetHeaders_(ss, 'Visits', ['date', 'count', 'updated_at']);
    const sh = ss.getSheetByName('Visits');
    const today = visitTodayKey_();
    const data = sh.getDataRange().getValues();
    let found = false;
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]) === today) {
        const c = (Number(data[i][1]) || 0) + 1;
        sh.getRange(i + 1, 2).setValue(c);
        sh.getRange(i + 1, 3).setValue(nowISO());
        found = true;
        break;
      }
    }
    if (!found) sh.appendRow([today, 1, nowISO()]);
    const data2 = sh.getDataRange().getValues();
    let todayCount = 0, total = 0;
    for (let i = 1; i < data2.length; i++) {
      const c = Number(data2[i][1]) || 0;
      total += c;
      if (String(data2[i][0]) === today) todayCount = c;
    }
    try { CacheService.getScriptCache().put('visit_stats', JSON.stringify({ today: todayCount, total: total, date: today }), 30); } catch (e) {}
    return jsonOut({ ok: true, today: todayCount, total: total, date: today });
  } finally {
    try { lock.releaseLock(); } catch (e) {}
  }
}
function getVisitStats_(body) {
  try {
    const cached = CacheService.getScriptCache().get('visit_stats');
    if (cached) {
      const o = JSON.parse(cached);
      if (o && o.date === visitTodayKey_()) return jsonOut({ ok: true, today: o.today, total: o.total, cached: true });
    }
  } catch (e) {}
  const ss = getSS();
  ensureSheetHeaders_(ss, 'Visits', ['date', 'count', 'updated_at']);
  const sh = ss.getSheetByName('Visits');
  const data = sh.getDataRange().getValues();
  const today = visitTodayKey_();
  let todayCount = 0, total = 0;
  for (let i = 1; i < data.length; i++) {
    const c = Number(data[i][1]) || 0;
    total += c;
    if (String(data[i][0]) === today) todayCount = c;
  }
  try { CacheService.getScriptCache().put('visit_stats', JSON.stringify({ today: todayCount, total: total, date: today }), 30); } catch (e) {}
  var yDate = new Date(); yDate.setDate(yDate.getDate()-1);
  var yKey = Utilities.formatDate(yDate, Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd');
  var yesterday = 0;
  for (var i = 1; i < data.length; i++) { if (String(data[i][0]) === yKey) yesterday = Number(data[i][1]) || 0; }
  return jsonOut({ ok: true, today: todayCount, yesterday: yesterday, total: total });
}

function getSubjectStats_(body) {
  const ss = getSS();
  const sh = ss.getSheetByName('Scores');
  if (!sh) return jsonOut({ ok: true, plays: {} });
  const data = sh.getDataRange().getValues();
  const plays = {};
  for (let i = 1; i < data.length; i++) {
    const sub = String(data[i][3] || '');
    if (!sub) continue;
    plays[sub] = (plays[sub] || 0) + 1;
  }
  return jsonOut({ ok: true, plays: plays });
}
