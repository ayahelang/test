/* Tes Pintar SMA v2.2 - Mode Hati-hati + Selebrasi + Score fix */
let bank = [], set = [], pos = 0, last = [], soundOn = true;
let currentUser = null;
let currentSubject = null;
let paidSubjects = [];
let paymentInfo = CONFIG.PAYMENT_INFO_FALLBACK;
let adminToken = null;
let classList = [];
let adminUsersCache = [];
let rekapRowsCache = [];
const cselectInstances = {};

let audio;

/* Mode Hati-hati & Selebrasi & Timer / Non-stop */
let carefulMode = localStorage.getItem("tps_careful") === "1";
let celebrateMode = localStorage.getItem("tps_celebrate") !== "0";
let quizSpeedMode = (function () {
  const v = localStorage.getItem("tps_speed_mode");
  if (v === "timer" || v === "nonstop") return v;
  return "";
})();
function isTimerLike() { return quizSpeedMode === "timer" || quizSpeedMode === "nonstop"; }
function isNonstop() { return quizSpeedMode === "nonstop"; }
let pendingAnswer = null;
let countdownTimer = null;
let countdownLeft = 0;
let lastTappedIndex = null;
let qAnswered = false;
let qTimerInterval = null;
let qTimerLeft = 0;
let qTimerTotal = 0;
let qStartedAt = 0;
let sessionTimeParts = [];
let sessionModeUsed = "";
let visitStats = { today: 0, total: 0 };

const $ = id => document.getElementById(id);

/* ===== Admin table helpers: sort + shift-click ===== */
const tableSortState = {};
function bindShiftCheckboxes(tableId) {
  const table = document.getElementById(tableId);
  if (!table) return;
  const tbody = table.querySelector("tbody");
  if (!tbody) return;
  // Remove previous listeners if re-binding (tbody may keep dataset after innerHTML)
  if (tbody._shiftClickHandler) {
    tbody.removeEventListener("click", tbody._shiftClickHandler, true);
    tbody.removeEventListener("mousedown", tbody._shiftMouseHandler, true);
  }
  if (typeof window.__shiftLastIdx !== "object" || window.__shiftLastIdx === null) window.__shiftLastIdx = {};
  if (window.__shiftLastIdx[tableId] == null) window.__shiftLastIdx[tableId] = null;

  // Track shift on mousedown WITHOUT preventDefault (preventDefault blocks checkbox toggle)
  tbody._shiftMouseHandler = (e) => {
    const cb = e.target.closest("input.row-check");
    if (!cb) return;
    tbody._pendingShift = !!e.shiftKey;
  };
  tbody.addEventListener("mousedown", tbody._shiftMouseHandler, true);

  tbody._shiftClickHandler = (e) => {
    const cb = e.target.closest("input.row-check");
    if (!cb) return;
    const boxes = [...tbody.querySelectorAll("input.row-check")];
    const idx = boxes.indexOf(cb);
    if (idx < 0) return;
    const shift = e.shiftKey || !!tbody._pendingShift;
    const last = window.__shiftLastIdx[tableId];
    if (shift && last != null && last !== idx && last >= 0 && last < boxes.length) {
      const [a, b] = idx > last ? [last, idx] : [idx, last];
      // Use the NEW state of the clicked checkbox (after native toggle)
      const state = cb.checked;
      for (let i = a; i <= b; i++) {
        if (boxes[i]) boxes[i].checked = state;
      }
      // Notify bulk-action buttons
      boxes[a].dispatchEvent(new Event("change", { bubbles: true }));
    }
    window.__shiftLastIdx[tableId] = idx;
    tbody._pendingShift = false;
  };
  tbody.addEventListener("click", tbody._shiftClickHandler, true);
  tbody.dataset.shiftBound = "1";
}

function sortValueForKey(row, key) {
  if (key === "score" || key === "time_sec") return Number(row[key]) || 0;
  if (key === "ratio") return (Number(row.total) || 0) ? (Number(row.correct) || 0) / (Number(row.total) || 1) : 0;
  if (key === "created_at" || key === "last_login") return row[key] ? new Date(row[key]).getTime() : 0;
  if (key === "unlocked") return (row.unlocked_paid && row.unlocked_paid.length) || 0;
  return String(row[key] || row.class_name || "").toLowerCase();
}

/** Single or multi-key sort. keys = [{key, dir}, ...] */
function sortRowsGeneric(rows, keyOrKeys, dir) {
  let keys;
  if (Array.isArray(keyOrKeys)) keys = keyOrKeys.filter(k => k && k.key);
  else if (keyOrKeys) keys = [{ key: keyOrKeys, dir: dir || "asc" }];
  else keys = [];
  if (!keys.length) return (rows || []).slice();
  return (rows || []).slice().sort((a, b) => {
    for (const { key, dir: d0 } of keys) {
      const d = d0 === "asc" ? 1 : -1;
      const va = sortValueForKey(a, key);
      const vb = sortValueForKey(b, key);
      if (va < vb) return -1 * d;
      if (va > vb) return 1 * d;
    }
    return 0;
  });
}

function defaultSortDir(key) {
  return (key === "name" || key === "subject" || key === "class_name" || key === "mode") ? "asc" : "desc";
}

function applySortHeaderUI(table, st) {
  table.querySelectorAll("th.sortable").forEach(h => {
    h.classList.remove("asc", "desc", "sort-primary", "sort-secondary");
    const ind = h.querySelector(".sort-ind");
    if (ind) ind.textContent = "";
  });
  if (st.key) {
    const th1 = table.querySelector('th.sortable[data-sort="' + st.key + '"]');
    if (th1) {
      th1.classList.add(st.dir, "sort-primary");
      const ind = th1.querySelector(".sort-ind");
      if (ind) ind.textContent = st.dir === "asc" ? " ▲" : " ▼";
    }
  }
  if (st.key2 && st.key2 !== st.key) {
    const th2 = table.querySelector('th.sortable[data-sort="' + st.key2 + '"]');
    if (th2) {
      th2.classList.add(st.dir2 || "asc", "sort-secondary");
      const ind = th2.querySelector(".sort-ind");
      if (ind) ind.textContent = (st.dir2 === "asc" ? " ▲" : " ▼") + "₂";
    }
  }
}

/**
 * Sort header: click = primary key; Ctrl/Cmd+click = secondary key.
 * onSort(keysArray) where keysArray = [{key,dir}, ...]
 * Backward-compatible: also calls onSort(primaryKey, primaryDir) if arity allows.
 */
function bindTableSort(tableId, onSort) {
  const table = $(tableId);
  if (!table || table._sortBound) return;
  table._sortBound = true;
  table.querySelectorAll("th.sortable").forEach(th => {
    th.title = (th.title || th.textContent.trim()) + " — klik: sort utama · Ctrl+klik: sort kedua";
    th.addEventListener("click", (e) => {
      const key = th.dataset.sort;
      if (!key) return;
      const st = tableSortState[tableId] || { key: "", dir: "asc", key2: "", dir2: "asc" };
      const multi = !!(e.ctrlKey || e.metaKey);

      if (multi && st.key && key !== st.key) {
        // Secondary key
        if (st.key2 === key) st.dir2 = st.dir2 === "asc" ? "desc" : "asc";
        else { st.key2 = key; st.dir2 = defaultSortDir(key); }
      } else if (multi && key === st.key) {
        // Ctrl on primary → just toggle primary
        st.dir = st.dir === "asc" ? "desc" : "asc";
      } else {
        // Primary key (reset secondary)
        if (st.key === key) st.dir = st.dir === "asc" ? "desc" : "asc";
        else { st.key = key; st.dir = defaultSortDir(key); }
        st.key2 = "";
        st.dir2 = "asc";
      }
      tableSortState[tableId] = st;
      applySortHeaderUI(table, st);

      const keys = [];
      if (st.key) keys.push({ key: st.key, dir: st.dir });
      if (st.key2 && st.key2 !== st.key) keys.push({ key: st.key2, dir: st.dir2 || "asc" });
      if (typeof onSort === "function") {
        if (onSort.length >= 2) onSort(st.key, st.dir, keys);
        else onSort(keys);
      }
    });
  });
}

function toCamelCaseName(s) {
  return String(s || "").trim().split(/\s+/).filter(Boolean).map(w => {
    const low = w.toLowerCase();
    return low.charAt(0).toUpperCase() + low.slice(1);
  }).join(" ");
}

function fmtDateTimeFull(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleString("id-ID", {
    day: "2-digit", month: "numeric", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit"
  });
}



async function api(action, body = {}) {
  if (!CONFIG.GAS_URL || CONFIG.GAS_URL.includes("YOUR_DEPLOYMENT")) {
    return { ok: false, offline: true, error: "Layanan sementara belum siap. Coba lagi nanti." };
  }
  try {
    const res = await fetch(CONFIG.GAS_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action, ...body })
    });
    return await res.json();
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

function page(id) {
  document.querySelectorAll(".screen").forEach(x => x.classList.remove("active"));
  $(id).classList.add("active");
  window.scrollTo({ top: 0, behavior: "smooth" });
}


function showLoading(msg) {
  const el = $("loadingOverlay");
  if (!el) return;
  $("loadingText").textContent = msg || "Mohon tunggu sebentar...";
  el.hidden = false;
  el.classList.add("show");
}
function hideLoading() {
  const el = $("loadingOverlay");
  if (!el) return;
  el.classList.remove("show");
  el.hidden = true;
}

function mix(a) {
  a = [...a];
  for (let i = a.length - 1; i > 0; i--) {
    let j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}


/* ========== Custom searchable select ========== */
function initCSelect(elOrId, { options = [], value = '', placeholder = 'Pilih...', onChange = null } = {}) {
  const root = typeof elOrId === 'string' ? $(elOrId) : elOrId;
  if (!root) return null;
  const id = root.id || ('cs_' + Math.random().toString(36).slice(2, 8));
  root.id = id;
  root.classList.add('cselect');
  const ph = placeholder || root.dataset.placeholder || 'Pilih...';

  root.innerHTML = `
    <button type="button" class="cselect-trigger" aria-haspopup="listbox">
      <span class="cs-label placeholder">${ph}</span>
      <span class="cs-arrow">▾</span>
    </button>
    <div class="cselect-panel">
      <input type="search" class="cselect-search" placeholder="Cari..." autocomplete="off">
      <div class="cselect-options"></div>
    </div>`;

  const trigger = root.querySelector('.cselect-trigger');
  const labelEl = root.querySelector('.cs-label');
  const panel = root.querySelector('.cselect-panel');
  const search = root.querySelector('.cselect-search');
  const optsBox = root.querySelector('.cselect-options');

  const state = { options: options.slice(), value: value || '', onChange };

  function renderOptions(filter = '') {
    const q = filter.trim().toLowerCase();
    const list = state.options.filter(o => !q || String(o.label).toLowerCase().includes(q) || String(o.value).toLowerCase().includes(q));
    if (!list.length) {
      optsBox.innerHTML = `<div class="cselect-empty">Tidak ada hasil</div>`;
      return;
    }
    optsBox.innerHTML = list.map(o => {
      const sel = String(o.value) === String(state.value) ? 'selected' : '';
      return `<button type="button" class="cselect-option ${sel}" data-v="${String(o.value).replace(/"/g, '&quot;')}">${o.label}</button>`;
    }).join('');
    optsBox.querySelectorAll('.cselect-option').forEach(btn => {
      btn.onclick = () => {
        setValue(btn.dataset.v);
        close();
      };
    });
  }

  function setValue(v, silent = false) {
    state.value = v == null ? '' : String(v);
    const found = state.options.find(o => String(o.value) === String(state.value));
    if (found) {
      labelEl.textContent = found.label;
      labelEl.classList.remove('placeholder');
    } else {
      labelEl.textContent = ph;
      labelEl.classList.add('placeholder');
    }
    if (!silent && state.onChange) state.onChange(state.value, found || null);
  }

  function setOptions(opts, keepValue = true) {
    state.options = opts.slice();
    if (!keepValue || !state.options.some(o => String(o.value) === String(state.value))) {
      state.value = '';
    }
    setValue(state.value, true);
    renderOptions(search.value);
  }

  function open() {
    document.querySelectorAll('.cselect.open').forEach(el => {
      if (el !== root) el.classList.remove('open');
    });
    root.classList.add('open');
    search.value = '';
    renderOptions();
    setTimeout(() => search.focus(), 30);
  }
  function close() { root.classList.remove('open'); }

  trigger.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (root.classList.contains('open')) close(); else open();
  };
  search.oninput = () => renderOptions(search.value);
  search.onclick = (e) => e.stopPropagation();

  if (!window.__cselectDocBound) {
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.cselect')) {
        document.querySelectorAll('.cselect.open').forEach(el => el.classList.remove('open'));
      }
    });
    window.__cselectDocBound = true;
  }

  setValue(state.value, true);
  renderOptions();

  const api = {
    getValue: () => state.value,
    setValue: (v) => setValue(v),
    setOptions,
    getOptions: () => state.options.slice(),
    el: root
  };
  cselectInstances[id] = api;
  return api;
}

function getCSelect(id) {
  return cselectInstances[id] || null;
}


let authMode = "login";

async function loadPublicClasses() {
  const res = await api('listClasses', {});
  if (res.ok && Array.isArray(res.classes)) {
    classList = res.classes;
  } else {
    classList = [];
  }
  const opts = [{ value: '', label: '— Pilih kelas —' }].concat(
    classList.map(c => ({ value: c.name, label: c.name }))
  );
  let cs = getCSelect('authClassSelect');
  if (cs) cs.setOptions(opts);
  else cs = initCSelect('authClassSelect', { options: opts, placeholder: 'Pilih kelas...' });
  if (cs && cs.onChange) { /* keep */ }
  // wire change
  const root = $('authClassSelect');
  if (root && !root._authClassWired) {
    root._authClassWired = true;
    // poll cselect value changes via click on options
    root.addEventListener('click', (e) => {
      if (e.target.closest('.cselect-option')) {
        setTimeout(() => onAuthClassChanged(), 30);
      }
    });
  }
}

async function onAuthClassChanged() {
  const cs = getCSelect('authClassSelect');
  const className = cs ? (cs.getValue() || '') : '';
  $("authError").textContent = "";
  if (authMode === 'login') {
    await loadNamesForLoginClass(className);
  }
}

async function loadNamesForLoginClass(className) {
  const nameInput = $('authName');
  const nameSelect = $('authNameSelect');
  if (!className) {
    if (nameSelect) nameSelect.style.display = 'none';
    if (nameInput) { nameInput.style.display = 'block'; nameInput.value = ''; nameInput.placeholder = 'Pilih kelas dulu'; nameInput.disabled = true; }
    return;
  }
  if (authMode !== 'login') return;
  if (nameInput) nameInput.style.display = 'none';
  if (nameSelect) nameSelect.style.display = 'block';
  const res = await api('listNamesByClass', { className });
  const names = (res.ok && res.names) ? res.names : [];
  const opts = [{ value: '', label: names.length ? '— Pilih nama —' : 'Belum ada siswa di kelas ini' }].concat(
    names.map(n => ({ value: n.name, label: n.name }))
  );
  let ns = getCSelect('authNameSelect');
  if (ns) ns.setOptions(opts);
  else ns = initCSelect('authNameSelect', { options: opts, placeholder: 'Pilih nama di kelas...' });
}

function setAuthNameMode(mode) {
  const nameInput = $('authName');
  const nameSelect = $('authNameSelect');
  if (mode === 'login') {
    if (nameInput) { nameInput.style.display = 'none'; nameInput.disabled = false; }
    if (nameSelect) nameSelect.style.display = 'block';
    if ($('authNameLabel')) $('authNameLabel').textContent = 'Nama (pilih dari kelas)';
  } else {
    if (nameSelect) nameSelect.style.display = 'none';
    if (nameInput) {
      nameInput.style.display = 'block';
      nameInput.disabled = false;
      nameInput.placeholder = 'Ketik nama lengkap untuk daftar';
      nameInput.value = '';
    }
    if ($('authNameLabel')) $('authNameLabel').textContent = 'Nama (ketik untuk daftar)';
  }
}

function getAuthNameValue() {
  if (authMode === 'login') {
    const ns = getCSelect('authNameSelect');
    return ns ? (ns.getValue() || '') : '';
  }
  return ($('authName') && $('authName').value || '').trim();
}

function showAuth(mode = "login") {
  authMode = mode === "register" ? "register" : "login";
  $("authTitle").textContent = authMode === "login" ? "Masuk" : "Daftar Baru";
  $("authBtn").textContent = authMode === "login" ? "Masuk" : "Daftar";
  setAuthNameMode(authMode);
  loadPublicClasses().then(() => {
    const cs = getCSelect('authClassSelect');
    if (cs) {
      // reset class selection visual if needed
    }
    onAuthClassChanged();
  });
  $("authSwitch").innerHTML = authMode === "login"
    ? `Belum punya akun? <a href="#" id="toRegister">Daftar di sini</a>`
    : `Sudah punya akun? <a href="#" id="toLogin">Masuk di sini</a>`;
  $("authError").textContent = "";
  $("authPass").value = "";
  page("auth");
  $("toRegister") && ($("toRegister").onclick = e => { e.preventDefault(); showAuth("register"); });
  $("toLogin") && ($("toLogin").onclick = e => { e.preventDefault(); showAuth("login"); });
  $("authBtn").onclick = () => doAuth(authMode);


  // Chip akun terakhir di HP ini (teman bergantian)
  let box = document.getElementById("recentAccounts");
  if (!box) {
    box = document.createElement("div");
    box.id = "recentAccounts";
    box.className = "recent-accounts";
    const card = document.querySelector(".auth-card");
    if (card) card.insertBefore(box, $("authSwitch"));
  }
  try {
    const rec = JSON.parse(localStorage.getItem("tps_recent_accounts") || "[]");
    if (rec.length && mode === "login") {
      box.innerHTML = `<small>Akun di HP ini:</small><div class="chips">` +
        rec.map(r => `<button type="button" class="chip" data-n="${r.name.replace(/"/g,"")}">${r.name}</button>`).join("") +
        `</div>`;
      box.querySelectorAll(".chip").forEach(c => {
        c.onclick = () => { $("authName").value = c.dataset.n; $("authPass").focus(); };
      });
      box.style.display = "block";
    } else {
      box.innerHTML = "";
      box.style.display = "none";
    }
  } catch (e) { box.innerHTML = ""; }
}

async function doAuth(mode) {
  const classSel = getCSelect('authClassSelect');
  const className = classSel ? (classSel.getValue() || '') : '';
  const name = getAuthNameValue();
  const password = $("authPass").value.trim();
  $("authError").textContent = "";
  if (!className) { $("authError").textContent = "Pilih kelas terlebih dahulu"; return; }
  if (name.length < 2) { $("authError").textContent = mode === "login" ? "Pilih nama dari daftar kelas" : "Nama minimal 2 karakter"; return; }
  if (password.length < 4) { $("authError").textContent = "Password minimal 4 karakter"; return; }

  $("authBtn").disabled = true;
  $("authBtn").textContent = "Memproses...";

  const action = mode === "login" ? "login" : "register";
  const payload = { name, password, className };
  const res = await api(action, payload);

  $("authBtn").disabled = false;
  $("authBtn").textContent = mode === "login" ? "Masuk" : "Daftar";

  if (res.offline) {
    const classSelOff = getCSelect('authClassSelect');
    currentUser = {
      id: "local-" + name.toLowerCase().replace(/\s+/g, "-"),
      name,
      class_name: classSelOff ? (classSelOff.getValue() || '') : '',
      unlocked_paid: JSON.parse(localStorage.getItem("tps_unlocked_" + name) || "[]")
    };
    localStorage.setItem("tps_last_name", name);
    localStorage.setItem("tps_user", JSON.stringify(currentUser));
    try {
      let rec = JSON.parse(localStorage.getItem("tps_recent_accounts") || "[]");
      rec = rec.filter(x => x.name.toLowerCase() !== name.toLowerCase());
      rec.unshift({ name });
      localStorage.setItem("tps_recent_accounts", JSON.stringify(rec.slice(0, 8)));
    } catch (e) {}
    enterApp();
    return;
  }

  if (!res.ok) {
    $("authError").textContent = res.error || "Gagal";
    return;
  }

  currentUser = res.user;
  localStorage.setItem("tps_last_name", name);
  localStorage.setItem("tps_user", JSON.stringify(currentUser));
  // Simpan daftar akun terakhir di HP ini (untuk teman bergantian)
  try {
    let rec = JSON.parse(localStorage.getItem("tps_recent_accounts") || "[]");
    rec = rec.filter(x => x.name.toLowerCase() !== name.toLowerCase());
    rec.unshift({ name });
    localStorage.setItem("tps_recent_accounts", JSON.stringify(rec.slice(0, 8)));
  } catch (e) {}
  enterApp();
}

function logout() {
  currentUser = null;
  localStorage.removeItem("tps_user");
  showAuth("login");
}

function enterApp() {
  $("userName").textContent = currentUser.name;
  $("brandName").textContent = currentUser.name;
  loadConfig();
  renderSubjects();
  page("home");
  loadHall();
}


/* ========== Question source modes ========== */
let questionMode = (typeof CONFIG !== 'undefined' && CONFIG.QUESTION_MODE_DEFAULT) ? CONFIG.QUESTION_MODE_DEFAULT : 'client_json';
let examModeActive = false; // hybrid: true when user chose Mode Ujian
let secureBankMeta = []; // for server scoring: [{id, choice}]

async function refreshQuestionModeFromServer() {
  const res = await api('getConfig');
  if (res.ok && res.question_mode) questionMode = res.question_mode;
  else if (CONFIG.QUESTION_MODE_DEFAULT) questionMode = CONFIG.QUESTION_MODE_DEFAULT;
  updateExamButtonVisibility();
  return questionMode;
}

function updateExamButtonVisibility() {
  const btn = $('btnExam');
  if (!btn) return;
  btn.style.display = (questionMode === 'hybrid') ? '' : 'none';
}

function usesSheetSource(forExam) {
  if (questionMode === 'sheet_full' || questionMode === 'sheet_secure') return true;
  if (questionMode === 'hybrid') return !!forExam; // exam -> sheet secure; practice can try sheet first then json
  return false;
}

function isSecureScoring(forExam) {
  if (questionMode === 'sheet_secure') return true;
  if (questionMode === 'hybrid' && forExam) return true;
  return false;
}

async function loadQuestionBank(subjectId, forExam) {
  examModeActive = !!forExam;
  secureBankMeta = [];
  // Prefer sheet when mode requires it
  if (usesSheetSource(forExam) || questionMode === 'hybrid' || questionMode === 'sheet_full') {
    const res = await api('getQuestions', {
      subject: subjectId,
      exam: !!forExam,
      secure: isSecureScoring(forExam),
      forceSheet: questionMode !== 'client_json'
    });
    if (res.ok && Array.isArray(res.questions) && res.questions.length) {
      // Normalize field names
      const list = res.questions.map(q => ({
        id: q.id,
        topic: q.topic || '',
        q: q.q || q.question || '',
        options: q.options || [],
        answer: q.answer,
        explain: q.explain || ''
      }));
      return { list, secure: !!res.secure, source: res.source || 'sheet' };
    }
    // hybrid practice fallback to JSON if sheet empty
    if (questionMode === 'hybrid' && !forExam) {
      /* fall through to JSON */
    } else if (questionMode === 'sheet_full' || questionMode === 'sheet_secure') {
      throw new Error(res.error || 'Soal di Sheet kosong. Upload dulu lewat panel admin.');
    }
  }
  // client_json or hybrid fallback
  const sub = CONFIG.SUBJECTS.find(s => s.id === subjectId);
  if (!sub) throw new Error('Mapel tidak ditemukan');
  const r = await fetch(sub.file);
  if (!r.ok) throw new Error('Gagal memuat JSON soal');
  const list = await r.json();
  return { list, secure: false, source: 'client_json' };
}

async function finishSecureIfNeeded() {
  if (!isSecureScoring(examModeActive)) return null;
  // last[] entries may not have answer; send choices to server
  const answers = last.map((item, idx) => ({
    id: item.q.id != null ? item.q.id : idx,
    choice: item.choice
  }));
  const res = await api('scoreAnswers', {
    subject: currentSubject.id,
    answers
  });
  return res;
}

async function saveQuestionMode() {
  const el = document.querySelector('input[name="qmode"]:checked');
  if (!el) { $('qmodeMsg').textContent = 'Pilih metode dulu'; return; }
  const res = await api('adminSetQuestionMode', { token: adminToken, mode: el.value });
  $('qmodeMsg').textContent = res.ok ? 'Metode disimpan: ' + el.value : (res.error || 'Gagal');
  if (res.ok) {
    questionMode = el.value;
    updateExamButtonVisibility();
  }
}

function loadQModeRadios() {
  document.querySelectorAll('input[name="qmode"]').forEach(r => {
    r.checked = (r.value === questionMode);
  });
}

function setupUploadSubjectSelect() {
  const opts = (CONFIG.SUBJECTS || []).map(s => ({ value: s.id, label: (s.emoji ? s.emoji + ' ' : '') + s.name }));
  let cs = typeof getCSelect === 'function' ? getCSelect('uploadSubjectSelect') : null;
  if (cs) cs.setOptions(opts);
  else if (typeof initCSelect === 'function') initCSelect('uploadSubjectSelect', { options: opts, placeholder: 'Pilih mapel...' });
}

async function uploadQuestionsToSheet() {
  const cs = typeof getCSelect === 'function' ? getCSelect('uploadSubjectSelect') : null;
  const subject = cs ? cs.getValue() : '';
  const fileInput = $('uploadJsonFile');
  if (!subject) { $('uploadMsg').textContent = 'Pilih mapel tujuan'; return; }
  if (!fileInput || !fileInput.files || !fileInput.files[0]) {
    $('uploadMsg').textContent = 'Pilih file JSON';
    return;
  }
  $('uploadMsg').textContent = 'Membaca file...';
  try {
    const text = await fileInput.files[0].text();
    const questions = JSON.parse(text);
    if (!Array.isArray(questions)) throw new Error('JSON harus berupa array soal');
    const replace = $('uploadReplace') ? $('uploadReplace').checked : true;
    $('uploadMsg').textContent = 'Mengunggah ' + questions.length + ' soal...';
    const res = await api('adminUploadQuestions', {
      token: adminToken,
      subject,
      questions,
      replace
    });
    if (res.ok) {
      $('uploadMsg').textContent = 'Berhasil upload ' + res.added + ' soal ke mapel ' + subject;
      refreshSheetCounts();
      loadSheetQuestionList();
    } else {
      $('uploadMsg').textContent = res.error || 'Gagal upload';
    }
  } catch (e) {
    $('uploadMsg').textContent = 'Error: ' + e.message;
  }
}

async function refreshSheetCounts() {
  const res = await api('adminCountQuestions', { token: adminToken });
  const el = $('sheetCounts');
  if (!el) return;
  if (!res.ok) { el.textContent = ''; return; }
  const counts = res.counts || {};
  const parts = Object.keys(counts).map(k => k + ': ' + counts[k]);
  el.textContent = parts.length ? ('Isi Sheet → ' + parts.join(' · ')) : 'Sheet Questions masih kosong';
  if (res.question_mode) {
    questionMode = res.question_mode;
    loadQModeRadios();
  }
}

async function loadConfig() {
  const res = await api("getConfig");
  if (res.ok) {
    paidSubjects = res.paid_subjects || [];
    window._runtimeClassSubjects = res.class_subjects || {};
    paymentInfo = res.payment_info || CONFIG.PAYMENT_INFO_FALLBACK;
    if (res.question_mode) questionMode = res.question_mode;
    updateExamButtonVisibility();
  }
}

function isPaid(subjectId) { return paidSubjects.includes(subjectId); }
function isUnlocked(subjectId) {
  if (!isPaid(subjectId)) return true;
  return (currentUser.unlocked_paid || []).includes(subjectId);
}


function subjectAllowedForUser(subjectId) {
  if (!currentUser) return false;
  const map = window._runtimeClassSubjects || {};
  const cn = currentUser.class_name || "";
  if (cn && Array.isArray(map[cn]) && map[cn].length) {
    if (!map[cn].includes(subjectId)) return false;
  }
  // paid gate
  const paid = paidSubjects || [];
  if (paid.includes(subjectId)) {
    const unlocked = currentUser.unlocked_paid || [];
    if (!unlocked.includes(subjectId)) return false;
  }
  return true;
}

function renderSubjects() {
  const box = $("subjects");
  box.innerHTML = CONFIG.SUBJECTS.map(s => {
    const map = window._runtimeClassSubjects || {};
    const cn = (currentUser && currentUser.class_name) || "";
    const classBlocked = cn && Array.isArray(map[cn]) && map[cn].length && !map[cn].includes(s.id);
    const paidLocked = isPaid(s.id) && !isUnlocked(s.id);
    const locked = classBlocked || paidLocked;
    let badge = "";
    if (classBlocked) badge = '<span class="lock-badge">🚫 Tidak untuk kelas ini</span>';
    else if (paidLocked) badge = '<span class="lock-badge">🔒 Berbayar</span>';
    const plays = (window.__subjectPlays && window.__subjectPlays[s.id]) ? window.__subjectPlays[s.id] : 0;
    return `<button class="subject-card ${locked ? "locked" : ""}" data-id="${s.id}">
      <span class="emoji">${s.emoji}</span>
      <strong>${s.name}</strong>
      <small>${s.desc}</small>
      ${badge}
      <span class="subj-plays">🔥 ${plays}x dimainkan</span>
    </button>`;
  }).join("");
  box.querySelectorAll(".subject-card").forEach(btn => {
    btn.onclick = () => selectSubject(btn.dataset.id);
  });
}

async function loadSubjectPlays() {
  try {
    const res = await api("getSubjectStats", {});
    if (res && res.ok && res.plays) window.__subjectPlays = res.plays;
  } catch (e) {}
}

async function selectSubject(id) {
  const sub0 = CONFIG.SUBJECTS.find(s => s.id === id);
  if (!sub0) return;
  const map = window._runtimeClassSubjects || {};
  const cn = (currentUser && currentUser.class_name) || "";
  if (cn && Array.isArray(map[cn]) && map[cn].length && !map[cn].includes(id)) {
    alert("Mapel ini belum dibuka untuk kelas " + cn + ". Hubungi admin.");
    return;
  }
  const sub = CONFIG.SUBJECTS.find(s => s.id === id);
  if (!sub) return;
  if (isPaid(id) && !isUnlocked(id)) { showPaidModal(sub); return; }
  currentSubject = sub;
  examModeActive = false;
  try {
    showLoading('Memuat soal...');
    await refreshQuestionModeFromServer();
    const pack = await loadQuestionBank(id, false);
    hideLoading();
    bank = pack.list;
    bank._secure = pack.secure;
    bank._source = pack.source;
    $("subjectTitle").textContent = (sub.emoji ? sub.emoji + " " : "") + sub.name;
    $("bankCount").textContent = bank.length + " soal · sumber: " + (pack.source || "?");
    const topics = [...new Set(bank.map(q => q.topic).filter(Boolean))];
    $("topics").innerHTML = topics.map(t => {
      const count = bank.filter(q => q.topic === t).length;
      return `<button class="topic" data-t="${t}"><strong>${t}</strong><small>${count} soal</small></button>`;
    }).join("") || "<p class='muted'>Tidak ada topik — mulai semua soal saja.</p>";
    document.querySelectorAll(".topic").forEach(b => {
      b.onclick = () => start(bank.filter(q => q.topic === b.dataset.t), b.dataset.t);
    });
    updateExamButtonVisibility();
    page("subjectHome");
  } catch (e) {
    hideLoading();
    alert(e.message || "Gagal memuat soal.");
  }
}

function showPaidModal(sub) {
  $("paidTitle").textContent = sub.name + " adalah materi berbayar";
  $("paidInfo").textContent = paymentInfo;
  $("paidModal").classList.add("show");
  $("paidClose").onclick = () => $("paidModal").classList.remove("show");
}

function shuffleOptions(q) {
  // Acak posisi pilihan jawaban setiap kali soal dimuat
  const pairs = q.options.map((text, i) => ({ text, correct: i === q.answer }));
  for (let i = pairs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pairs[i], pairs[j]] = [pairs[j], pairs[i]];
  }
  return {
    ...q,
    options: pairs.map(p => p.text),
    answer: pairs.findIndex(p => p.correct)
  };
}

function start(list, label) {
  if (!list.length) return;
  // Acak urutan soal + acak posisi jawaban tiap soal
  set = mix(list).map(shuffleOptions);
  pos = 0; last = [];
  $("topic").textContent = label || currentSubject.name;
  page("quiz"); draw();
}


function getQuestionSeconds(q) {
  if (!q) return 15;
  let sec = Number(q.time_sec);
  if (Number.isFinite(sec) && sec > 0) return Math.max(5, Math.min(120, Math.round(sec)));
  const texts = [String(q.q || "")];
  (q.options || []).forEach(o => texts.push(typeof o === "object" ? (o.text || "") : String(o)));
  const words = texts.join(" ").trim().split(/\s+/).filter(Boolean).length;
  return Math.max(8, Math.min(90, Math.round(words / 1.6) + 6));
}
function recordQuestionTime() {
  if (!qStartedAt) return;
  const now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
  let sec = Math.max(0, Math.round((now - qStartedAt) / 1000));
  sec = Math.min(sec, Math.max(30, (qTimerTotal || 20) * 2));
  sessionTimeParts.push(sec);
  qStartedAt = 0;
}
function totalSessionSeconds() {
  return (sessionTimeParts || []).reduce((a, b) => a + (Number(b) || 0), 0);
}
function formatDuration(sec) {
  sec = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(sec / 60), s = sec % 60;
  return m <= 0 ? (s + " detik") : (m + " menit " + s + " detik");
}
function modeLabel(mode) {
  if (mode === "nonstop") return "Non-stop Timer";
  if (mode === "timer") return "Mode Timer";
  return "";
}
function modeIcon(mode) {
  if (mode === "nonstop") return "⚡🏆";
  if (mode === "timer") return "⏱️🏅";
  return "";
}
function clearQTimer() {
  if (qTimerInterval) { clearInterval(qTimerInterval); qTimerInterval = null; }
  qTimerLeft = 0; qTimerTotal = 0;
  const bar = $("qTimerBar"), fill = $("qTimerFill");
  if (bar) bar.hidden = true;
  if (fill) { fill.style.width = "100%"; fill.classList.remove("urgent"); }
}
function timerBeep(remaining, longBeep) {
  if (!soundOn) return;
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume();
    const o = audio.createOscillator(), g = audio.createGain();
    const t = audio.currentTime;
    const base = 820 + (5 - Math.max(1, Math.min(5, remaining))) * 140;
    o.frequency.value = longBeep ? base + 200 : base;
    o.type = "square";
    const peak = longBeep ? 0.22 : 0.14;
    const dur = longBeep ? 0.38 : 0.09;
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(audio.destination);
    o.start(t); o.stop(t + dur + 0.02);
  } catch (e) {}
}
function startQTimer(q) {
  clearQTimer();
  if (!isTimerLike() || !q) return;
  const total = getQuestionSeconds(q);
  qTimerTotal = total; qTimerLeft = total;
  const bar = $("qTimerBar"), fill = $("qTimerFill"), num = $("qTimerNum");
  if (bar) bar.hidden = false;
  if (num) num.textContent = String(qTimerLeft);
  if (fill) { fill.style.width = "100%"; fill.classList.remove("urgent"); }
  qTimerInterval = setInterval(() => {
    qTimerLeft--;
    if (num) num.textContent = String(Math.max(0, qTimerLeft));
    if (fill && qTimerTotal > 0) {
      fill.style.width = Math.max(0, (qTimerLeft / qTimerTotal) * 100) + "%";
      if (qTimerLeft <= Math.max(3, Math.floor(qTimerTotal * 0.2))) fill.classList.add("urgent");
    }
    if (isNonstop() && qTimerLeft > 0 && qTimerLeft <= 5) timerBeep(qTimerLeft, qTimerLeft === 1);
    if (qTimerLeft <= 0) {
      clearQTimer();
      if (!qAnswered) {
        recordQuestionTime();
        qAnswered = true;
        const cur = set[pos];
        if (cur) {
          last.push({ q: cur, choice: -1, ok: false });
          document.querySelectorAll(".choice").forEach(b => { b.disabled = true; });
          $("feedback").className = "feedback no";
          $("feedback").textContent = "⏱️ Waktu habis! " + (cur.explain || "");
          tone("no");
        }
      }
      setTimeout(() => goNextQuestion(true), isNonstop() ? 280 : 650);
    }
  }, 1000);
}
function goNextQuestion() {
  clearQTimer();
  clearCountdown();
  if (pos + 1 < set.length) { pos++; draw(); }
  else finish();
}
async function recordVisitOnce() {
  try {
    if (sessionStorage.getItem("tps_visit_recorded") === "1") return;
    sessionStorage.setItem("tps_visit_recorded", "1");
    const res = await api("recordVisit", { page: "home", app: "sma" });
    if (res && res.ok) {
      visitStats.today = Number(res.today) || 0;
      visitStats.yesterday = Number(res.yesterday) || 0;
      visitStats.total = Number(res.total) || 0;
      updateVisitsLabel();
    }
  } catch (e) {}
}
async function refreshVisitStats() {
  try {
    const res = await api("getVisitStats", {});
    if (res && res.ok) {
      visitStats.today = Number(res.today) || 0;
      visitStats.yesterday = Number(res.yesterday) || 0;
      visitStats.total = Number(res.total) || 0;
      updateVisitsLabel();
    }
  } catch (e) {}
}
function updateVisitsLabel() {
  const lab = $("visitsLabel");
  if (!lab) return;
  if (!visitStats.total && !visitStats.today && !visitStats.yesterday) {
    lab.textContent = "Kunjungan …";
    return;
  }
  lab.textContent = "Total " + (visitStats.total||0) + " · Hari ini " + (visitStats.today||0) + " · Kemarin " + (visitStats.yesterday||0);
}
function clampFloatEl(el) {
  if (!el) return;
  const w = el.offsetWidth || 120, h = el.offsetHeight || 48;
  const maxL = Math.max(4, window.innerWidth - w - 4);
  const maxT = Math.max(4, window.innerHeight - h - 4);
  let left = parseFloat(el.style.left), top = parseFloat(el.style.top);
  if (isNaN(left) || isNaN(top)) {
    const r = el.getBoundingClientRect();
    left = r.left; top = r.top;
  }
  left = Math.max(4, Math.min(maxL, left));
  top = Math.max(4, Math.min(maxT, top));
  el.style.left = left + "px";
  el.style.top = top + "px";
  el.style.right = "auto";
  el.style.bottom = "auto";
  try { localStorage.setItem("tps_float_v2_" + el.id, JSON.stringify({ left: el.style.left, top: el.style.top })); } catch (e) {}
}


function clearCountdown() {
  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
  pendingAnswer = null;
  countdownLeft = 0;
  lastTappedIndex = null;
  const bar = $("countdownBar");
  if (bar) {
    bar.hidden = true;
    bar.classList.remove("show");
  }
}

function draw() {
  clearCountdown();
  clearQTimer();
  qAnswered = false;
  const q = set[pos];
  $("counter").textContent = `${pos + 1} / ${set.length}`;
  $("number").textContent = `PERTANYAAN ${pos + 1}`;
  $("question").textContent = q.q;
  $("fill").style.width = (pos / set.length * 100) + "%";
  $("choices").innerHTML = q.options.map((v, i) =>
    `<button class="choice" data-i="${i}"><span class="letter">${"ABCD"[i]}</span>${v}</button>`
  ).join("");
  $("feedback").className = "feedback";
  $("feedback").textContent = "";
  $("next").disabled = true;
  $("next").textContent = isTimerLike() ? (isNonstop() ? "Jawab (A–D) — auto lanjut" : "Jawab (A–D) atau Spasi skip") : "Pilih jawaban terlebih dahulu";
  document.querySelectorAll(".choice").forEach(b => b.onclick = () => onChoiceTap(+b.dataset.i));
  qStartedAt = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
  if (isTimerLike()) startQTimer(q);
}

/** Saat user menekan pilihan jawaban */
function onChoiceTap(i) {
  // Jika mode hati-hati OFF → langsung jawab
  if (!carefulMode) {
    revealAnswer(i);
    return;
  }

  // Double-tap jawaban yang sama → skip countdown, langsung reveal
  if (pendingAnswer === i && lastTappedIndex === i) {
    clearCountdown();
    revealAnswer(i);
    return;
  }

  // Jika sedang countdown untuk jawaban lain, batalkan & ganti
  if (pendingAnswer !== null && pendingAnswer !== i) {
    clearCountdown();
  }

  // Mulai / restart countdown 5 detik
  pendingAnswer = i;
  lastTappedIndex = i;
  countdownLeft = 5;

  // Highlight pilihan yang dipilih (sementara, tanpa benar/salah)
  document.querySelectorAll(".choice").forEach(b => {
    b.classList.remove("selected", "correct", "wrong");
    if (+b.dataset.i === i) b.classList.add("selected");
  });

  const bar = $("countdownBar");
  const num = $("countdownNum");
  if (bar && num) {
    num.textContent = countdownLeft;
    bar.hidden = false;
    bar.classList.add("show");
  }
  $("feedback").className = "feedback";
  $("feedback").textContent = "";
  $("next").disabled = true;
  $("next").textContent = "Menunggu konfirmasi…";

  clearInterval(countdownTimer);
  countdownTimer = setInterval(() => {
    countdownLeft--;
    if (num) num.textContent = countdownLeft;
    if (countdownLeft <= 0) {
      clearCountdown();
      revealAnswer(i);
    }
  }, 1000);
}

/** Tampilkan kunci + feedback + selebrasi/penyemangat */
function revealAnswer(i) {
  if (qAnswered) return;
  clearCountdown();
  clearQTimer();
  recordQuestionTime();
  qAnswered = true;
  const q = set[pos];
  const ok = (typeof q.answer === "number") ? (i === q.answer) : false;
  last.push({ q, choice: i, ok });

  document.querySelectorAll(".choice").forEach(b => {
    b.disabled = true;
    b.classList.remove("selected");
    const idx = +b.dataset.i;
    if (idx === q.answer) b.classList.add("correct");
    else if (idx === i) b.classList.add("wrong");
  });

  $("feedback").className = "feedback " + (ok ? "ok" : "no");
  $("feedback").textContent = ok ? "Benar. " + q.explain : "Belum tepat. " + q.explain;
  $("next").disabled = false;
  $("next").textContent = pos + 1 < set.length ? "Lanjutkan →" : "Lihat Hasil";

  // Suara dasar (selalu, kalau soundOn)
  tone(ok ? "yes" : "no");

  // Selebrasi / penyemangat meriah (jika toggle ON)
  if (celebrateMode) {
    if (ok) playCelebration();
    else playEncouragement();
  }
  if (isNonstop()) {
    $("next").disabled = true;
    $("next").textContent = "Lanjut otomatis…";
    setTimeout(() => goNextQuestion(true), 420);
  }
}

function playCelebration() {
  // Confetti mini + overlay emoji meriah
  miniConfetti(true);
  showReactOverlay("🎉", "Hebat sekali!", "correct");
  // Nada ekstra meriah
  setTimeout(() => tone("win"), 180);
}

function playEncouragement() {
  miniConfetti(false);
  showReactOverlay("💪", "Semangat! Coba lagi nanti ya", "encourage");
}

function showReactOverlay(emoji, text, kind) {
  let el = $("reactOverlay");
  if (!el) return;
  el.innerHTML = `<div class="react-bubble ${kind}"><span class="react-emoji">${emoji}</span><span class="react-text">${text}</span></div>`;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 1800);
}

function miniConfetti(isWin) {
  const box = $("confetti");
  if (!box) return;
  box.innerHTML = "";
  const icons = isWin
    ? ["🎉", "⭐", "✨", "🌟", "💚", "🏆", "🎈"]
    : ["💪", "🌱", "✨", "💚", "🌟", "🙌"];
  const count = isWin ? 36 : 22;
  for (let i = 0; i < count; i++) {
    const s = document.createElement("span");
    s.className = "piece";
    s.textContent = icons[Math.random() * icons.length | 0];
    s.style.left = Math.random() * 100 + "%";
    s.style.animationDelay = (Math.random() * 0.6) + "s";
    s.style.fontSize = 14 + Math.random() * 16 + "px";
    box.appendChild(s);
  }
  setTimeout(() => { if (box) box.innerHTML = ""; }, 2800);
}

function next() {
  clearQTimer();
  clearCountdown();
  goNextQuestion();
}

async function finish() {
  const good = last.filter(x => x.ok).length;
  const bad = last.length - good;
  const score = Math.round(good / last.length * 100);
  const star = score === 100 ? 5 : score >= 80 ? 4 : score >= 60 ? 3 : score >= 40 ? 2 : 1;

  $("score").textContent = score;
  $("right").textContent = good;
  $("wrong").textContent = bad;
  $("earned").textContent = "⭐".repeat(star);
  $("resultTitle").textContent = score === 100 ? `Sempurna, ${currentUser.name}`
    : score >= 80 ? `Sangat baik, ${currentUser.name}`
    : score >= 60 ? `Cukup baik, ${currentUser.name}`
    : `Terus tingkatkan, ${currentUser.name}`;
  $("message").textContent = score === 100 ? "Semua jawaban benar. Pertahankan konsistensi belajarmu."
    : score >= 80 ? "Hasil yang solid. Sedikit lagi menuju nilai sempurna."
    : score >= 60 ? "Sudah menguasai sebagian besar materi. Perbaiki bagian yang kurang."
    : "Gunakan pembahasan untuk memperbaiki pemahaman. Kamu bisa lebih baik.";

  $("retry").textContent = bad ? `Ulangi ${bad} soal yang kurang tepat` : "Semua benar — Mulai lagi";
  $("retry").disabled = !bad;

  const modeUsed = sessionModeUsed || "";
  const timeSec = totalSessionSeconds();
  const badge = $("resultModeBadge");
  const timeEl = $("resultTimeSpent");
  if (badge) {
    if (modeUsed === "timer" || modeUsed === "nonstop") {
      badge.hidden = false;
      badge.className = "result-mode-badge mode-" + modeUsed;
      badge.innerHTML = `<span>${modeIcon(modeUsed)}</span><span>${modeLabel(modeUsed)}</span>`;
    } else {
      badge.hidden = true; badge.innerHTML = ""; badge.className = "result-mode-badge";
    }
  }
  if (timeEl) {
    if ((modeUsed === "timer" || modeUsed === "nonstop") && timeSec > 0) {
      timeEl.hidden = false;
      timeEl.textContent = "⏳ Total waktu: " + formatDuration(timeSec);
    } else { timeEl.hidden = true; timeEl.textContent = ""; }
  }

  const keyBest = `tps_best_${currentUser.id}_${currentSubject.id}`;
  if (score > +(localStorage.getItem(keyBest) || 0)) localStorage.setItem(keyBest, score);

  showLoading("Sedang menghitung & menyimpan hasilmu...");
  await new Promise(r => setTimeout(r, 400));
  try {
    await api("submitScore", {
      userId: currentUser.id, name: currentUser.name, subject: currentSubject.id,
      score, correct: good, total: last.length,
      className: currentUser.class_name || '',
      mode: modeUsed || "",
      time_sec: timeSec || 0
    });
  } catch (e) {}
  hideLoading();

  page("result");
  if (score >= 80) { confetti(); tone("win"); } else tone("finish");
  loadHall();
}

function review() {
  $("reviews").innerHTML = last.map((a, i) => `
    <article class="review ${a.ok ? "ok" : ""}">
      <span class="tag">${a.ok ? "BENAR" : "PERLU DIPERBAIKI"} • ${a.q.topic}</span>
      <h3>${i + 1}. ${a.q.q}</h3>
      <p><b>Jawaban ${currentUser.name}:</b> ${a.q.options[a.choice]}</p>
      ${a.ok ? "" : `<p><b>Jawaban benar:</b> <b style="color:#176b55">${a.q.options[a.q.answer]}</b></p>`}
      <p>${a.q.explain}</p>
    </article>`).join("");
  page("reviewPage");
}

async function loadHall() {
  const res = await api("hallOfFame", {});
  const box = $("hallList");
  if (!res.ok || !res.hall || !res.hall.length) {
    box.innerHTML = "<p class='muted'>Belum ada rekor. Jadilah yang pertama mencatatkan skor.</p>";
    return;
  }
  const bySub = {};
  res.hall.forEach(h => {
    if (!bySub[h.subject]) bySub[h.subject] = [];
    bySub[h.subject].push(h);
  });
  let html = "";
  CONFIG.SUBJECTS.forEach(s => {
    const list = (bySub[s.id] || []).slice(0, 5);
    if (!list.length) return;
    html += `<div class="hall-group"><h4>${s.emoji} ${s.name}</h4><ol>`;
    list.forEach(h => {
      let t = "";
      if (h.achieved_at) {
        const d = new Date(h.achieved_at);
        if (!isNaN(d)) {
          t = d.toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
        }
      }
      const correct = (h.correct != null && h.correct !== "") ? Number(h.correct) : null;
      const total = (h.total != null && h.total !== "") ? Number(h.total) : null;
      let detail = "";
      if (total != null && total > 0 && correct != null) {
        detail = ` · ${correct}/${total} benar`;
      }
      html += `<li><b>${esc(h.name)}</b> — skor <b>${h.score}</b>${detail}` +
        (t ? ` <small class="hall-time">${t}</small>` : "") + `</li>`;
    });
    html += `</ol></div>`;
  });
  box.innerHTML = html || "<p class='muted'>Belum ada rekor.</p>";
}

function shareWA() {
  const text = encodeURIComponent(
    `Halo! Aku baru saja latihan di *Tes Pintar SMA*\nNama: ${currentUser ? currentUser.name : ""}\nYuk ikut belajar juga!\n👉 https://tes.silverhawk.web.id`
  );
  window.open(`https://wa.me/?text=${text}`, "_blank");
}

function tone(kind) {
  if (!soundOn) return;
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume();
    // Volume lebih besar + pola selebrasi lebih jelas
    let seq, peak, gap, dur;
    if (kind === "yes") {
      seq = [523, 659, 784]; peak = 0.28; gap = 0.11; dur = 0.22;
    } else if (kind === "win") {
      seq = [523, 659, 784, 1046, 784, 1046]; peak = 0.32; gap = 0.13; dur = 0.25;
    } else if (kind === "no") {
      seq = [392, 330]; peak = 0.22; gap = 0.14; dur = 0.2;
    } else {
      seq = [440, 554]; peak = 0.2; gap = 0.12; dur = 0.18;
    }
    seq.forEach((f, i) => {
      const o = audio.createOscillator(), g = audio.createGain();
      const t = audio.currentTime + i * gap;
      o.frequency.value = f;
      o.type = kind === "no" ? "triangle" : "sine";
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(audio.destination);
      o.start(t); o.stop(t + dur + 0.02);
    });
  } catch (e) {}
}

function confetti() {
  const box = $("confetti");
  box.innerHTML = "";
  const icons = ["🎉", "⭐", "✨", "🌟", "💚", "🏆"];
  for (let i = 0; i < 55; i++) {
    const s = document.createElement("span");
    s.className = "piece";
    s.textContent = icons[Math.random() * icons.length | 0];
    s.style.left = Math.random() * 100 + "%";
    s.style.animationDelay = Math.random() + "s";
    s.style.fontSize = 15 + Math.random() * 17 + "px";
    box.appendChild(s);
  }
  setTimeout(() => box.innerHTML = "", 3500);
}

/* ADMIN */
function showAdmin() {
  adminToken = sessionStorage.getItem("tps_admin_token") || null;
  $("adminLoginBox").style.display = adminToken ? "none" : "block";
  $("adminDash").style.display = adminToken ? "block" : "none";
  page("admin");
  if (adminToken) { loadAdminUsers().then(refreshUnlockSelects); loadAdminConfig(); refreshQuestionModeFromServer().then(loadQModeRadios); setupUploadSubjectSelect(); refreshSheetCounts(); loadAdminClasses(); }
}

async function doAdminLogin() {
  const pw = $("adminPass").value;
  $("adminError").textContent = "";
  const res = await api("adminLogin", { password: pw });
  if (!res.ok) { $("adminError").textContent = res.error || "Gagal login"; return; }
  adminToken = res.token;
  sessionStorage.setItem("tps_admin_token", adminToken);
  $("adminLoginBox").style.display = "none";
  $("adminDash").style.display = "block";
  loadAdminUsers().then(refreshUnlockSelects); loadAdminConfig(); refreshQuestionModeFromServer().then(loadQModeRadios); setupUploadSubjectSelect(); refreshSheetCounts(); loadAdminClasses();
}

function adminLogout() {
  adminToken = null;
  sessionStorage.removeItem("tps_admin_token");
  showAuth("login");
}

function esc(s) {
  const d = document.createElement("div");
  d.textContent = s || "";
  return d.innerHTML;
}

function unlockedText(u) {
  let arr = u.unlocked_paid;
  if (typeof arr === "string") {
    try { arr = JSON.parse(arr || "[]"); } catch (e) { arr = []; }
  }
  if (!Array.isArray(arr)) arr = [];
  return arr.length ? arr.join(", ") : "-";
}

function syncBulkBtn(tableId, btnId, checkAllId) {
  const boxes = document.querySelectorAll(`#${tableId} tbody .row-check`);
  const n = [...boxes].filter(c => c.checked).length;
  const btn = $(btnId);
  if (btn) {
    btn.disabled = n === 0;
    btn.textContent = n ? `🗑️ Hapus terpilih (${n})` : "🗑️ Hapus terpilih";
  }
  const all = $(checkAllId);
  if (all && boxes.length) {
    all.checked = n === boxes.length;
    all.indeterminate = n > 0 && n < boxes.length;
  } else if (all) {
    all.checked = false;
    all.indeterminate = false;
  }
}

function wireRowChecks(tableId, btnId, checkAllId) {
  const tbody = $(tableId).querySelector("tbody");
  // allow shift-bind again if tbody content rebuilt (same node keeps dataset)
  tbody.querySelectorAll(".row-check").forEach(c => {
    c.onchange = () => syncBulkBtn(tableId, btnId, checkAllId);
  });
  const all = $(checkAllId);
  if (all) {
    all.checked = false;
    all.indeterminate = false;
    all.onchange = () => {
      tbody.querySelectorAll(".row-check").forEach(c => { c.checked = all.checked; });
      syncBulkBtn(tableId, btnId, checkAllId);
    };
  }
  syncBulkBtn(tableId, btnId, checkAllId);
}


function renderAdminUsersRows(allUsers, q) {
  const tbody = $("usersTable").querySelector("tbody");
  if (!tbody) return;
  q = (q || "").toLowerCase();
  const users = (allUsers || []).filter(u => !q || (u.name || "").toLowerCase().includes(q));
  tbody.innerHTML = users.map(u => {
    const created = u.created_at ? new Date(u.created_at).toLocaleDateString("id-ID") : "-";
    const last = u.last_login ? fmtDateTimeFull(u.last_login) : "-";
    const kelas = u.class_name || "—";
    return `<tr data-uid="${esc(u.id)}">
      <td class="td-check"><input type="checkbox" class="row-check" value="${esc(u.id)}"></td>
      <td><b>${esc(u.name)}</b><br><small class="mono">${esc((u.id || "").slice(0, 8))}…</small></td>
      <td>${esc(kelas)}</td>
      <td>${created}</td>
      <td>${last}</td>
      <td>${esc(unlockedText(u))}</td>
      <td class="aksi-cell">
        <button class="mini" data-unlock="${esc(u.id)}" title="Unlock mapel">🔓</button>
        <button class="mini" data-rename="${esc(u.id)}" data-name="${esc(u.name)}" title="Ubah nama">✏️</button>
        <button class="mini" data-resetpw="${esc(u.id)}" data-name="${esc(u.name)}" title="Reset password">🔑</button>
        <button class="mini danger" data-deluser="${esc(u.id)}" data-name="${esc(u.name)}" title="Hapus user">🗑️</button>
      </td>
    </tr>`;
  }).join("") || `<tr><td colspan="7">Belum ada user</td></tr>`;
  wireRowChecks("usersTable", "btnDeleteUsers", "checkAllUsers");
  bindShiftCheckboxes("usersTable");
  // re-bind row action buttons by reusing loadAdminUsers handlers via event delegation once
  bindUserRowActions(tbody);
}

function bindUserRowActions(tbody) {
  if (!tbody || tbody._actionsBound) return;
  tbody._actionsBound = true;
  tbody.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.rename) {
      const name = prompt("Nama baru:", b.dataset.name);
      if (!name || !name.trim()) return;
      const r = await api("adminUpdateUser", { token: adminToken, userId: b.dataset.rename, name: name.trim() });
      alert(r.ok ? "✅ Nama diperbarui" : (r.error || "Gagal"));
      if (r.ok) loadAdminUsers();
    } else if (b.dataset.resetpw) {
      const pw = prompt("Password baru untuk " + b.dataset.name + " (min 4):");
      if (!pw || pw.length < 4) return;
      const r = await api("adminResetPassword", { token: adminToken, userId: b.dataset.resetpw, password: pw });
      alert(r.ok ? "✅ Password direset" : (r.error || "Gagal"));
    } else if (b.dataset.deluser) {
      if (!confirm("Hapus user " + b.dataset.name + "?")) return;
      const r = await api("adminDeleteUser", { token: adminToken, userId: b.dataset.deluser });
      alert(r.ok ? "✅ User dihapus" : (r.error || "Gagal"));
      if (r.ok) loadAdminUsers();
    } else if (b.dataset.unlock) {
      // existing unlock flow if any
      const mapel = prompt("ID mapel yang di-unlock (contoh webdesign):");
      if (!mapel) return;
      const r = await api("adminUnlockSubject", { token: adminToken, userId: b.dataset.unlock, subjectId: mapel.trim() });
      alert(r.ok ? "✅ Unlock OK" : (r.error || "Gagal"));
      if (r.ok) loadAdminUsers();
    }
  });
}


async function loadAdminUsers() {
  const tbody = $("usersTable").querySelector("tbody");
  const msg = $("usersMsg");
  if (msg) msg.textContent = "Memuat…";
  const res = await api("adminListUsers", { token: adminToken });
  if (!res.ok) {
    const err = res.error || "Gagal memuat";
    if (msg) msg.innerHTML = `<span style="color:#ef4444">${esc(err)}</span>`;
    const isUnauth = /unauthor/i.test(err);
    tbody.innerHTML = `<tr><td colspan="7"><b style="color:#ef4444">${esc(err)}</b><br><small>${
      isUnauth
        ? "Sesi admin habis atau Code.gs belum di-deploy versi terbaru. Klik <b>Keluar Admin</b> lalu login admin lagi. Pastikan Apps Script sudah Deploy → New version."
        : "Cek koneksi / deploy ulang apps-script/Code.gs."
    }</small></td></tr>`;
    if (isUnauth) {
      adminToken = null;
      sessionStorage.removeItem("tps_admin_token");
    }
    syncBulkBtn("usersTable", "btnDeleteUsers", "checkAllUsers");
    return;
  }
  if (msg) msg.textContent = (res.users || []).length + " user";
  const q = ($("userSearch").value || "").toLowerCase();
  const users = (res.users || []).filter(u => !q || (u.name || "").toLowerCase().includes(q));
  adminUsersCache = res.users || [];
  window.__adminUsersCache = adminUsersCache.slice();
  refreshUnlockSelects();
  tbody.innerHTML = users.map(u => {
    const created = u.created_at ? new Date(u.created_at).toLocaleDateString("id-ID") : "-";
    const last = u.last_login ? fmtDateTimeFull(u.last_login) : "-";
    const kelas = u.class_name || "—";
    return `<tr data-uid="${esc(u.id)}">
      <td class="td-check"><input type="checkbox" class="row-check" value="${esc(u.id)}"></td>
      <td><b>${esc(u.name)}</b><br><small class="mono">${esc((u.id || "").slice(0, 8))}…</small></td>
      <td>${esc(kelas)}</td>
      <td>${created}</td>
      <td>${last}</td>
      <td>${esc(unlockedText(u))}</td>
      <td class="aksi-cell">
        <button class="mini" data-unlock="${esc(u.id)}" title="Unlock mapel">🔓</button>
        <button class="mini" data-rename="${esc(u.id)}" data-name="${esc(u.name)}" title="Ubah nama">✏️</button>
        <button class="mini" data-resetpw="${esc(u.id)}" data-name="${esc(u.name)}" title="Reset password">🔑</button>
        <button class="mini danger" data-deluser="${esc(u.id)}" data-name="${esc(u.name)}" title="Hapus user">🗑️</button>
      </td>
    </tr>`;
  }).join("") || `<tr><td colspan="7">Belum ada user</td></tr>`;

  wireRowChecks("usersTable", "btnDeleteUsers", "checkAllUsers");
  bindTableSort("usersTable", (key, dir, keys) => {
    const k = keys && keys.length ? keys : [{ key, dir }];
    adminUsersCache = sortRowsGeneric(window.__adminUsersCache || adminUsersCache, k);
    const q = ($("userSearch") && $("userSearch").value) || "";
    renderAdminUsersRows(adminUsersCache, q);
  });
  // also enable bulk reset when selection changes
  const syncReset = () => {
    const n = document.querySelectorAll("#usersTable tbody .row-check:checked").length;
    const br = $("btnBulkResetPw");
    if (br) { br.disabled = n === 0; br.textContent = n ? `🔑 Reset password terpilih (${n})` : "🔑 Reset password terpilih"; }
  };
  document.querySelectorAll("#usersTable tbody .row-check").forEach(c => {
    c.addEventListener("change", syncReset);
  });
  const ca = $("checkAllUsers");
  if (ca) ca.addEventListener("change", () => setTimeout(syncReset, 0));
  syncReset();

  tbody.querySelectorAll("[data-unlock]").forEach(b => {
    b.onclick = () => {
      document.querySelector('.tab[data-tab="config"]').click();
      setTimeout(() => {
        const us = getCSelect('unlockUserSelect');
        if (us) us.setValue(b.dataset.unlock);
      }, 50);
    };
  });
  tbody.querySelectorAll("[data-rename]").forEach(b => {
    b.onclick = async () => {
      const name = prompt("Nama baru untuk " + b.dataset.name + ":", b.dataset.name);
      if (!name || name.trim().length < 2) return;
      const r = await api("adminUpdateUser", { token: adminToken, userId: b.dataset.rename, name: name.trim() });
      alert(r.ok ? "✅ Nama diperbarui" : (r.error || "Gagal"));
      if (r.ok) loadAdminUsers();
    };
  });
  tbody.querySelectorAll("[data-resetpw]").forEach(b => {
    b.onclick = async () => {
      const pw = prompt("Password baru untuk " + b.dataset.name + " (min 4 karakter):");
      if (!pw || pw.length < 4) return;
      const r = await api("adminResetPassword", { token: adminToken, userId: b.dataset.resetpw, password: pw });
      alert(r.ok ? "✅ Password direset" : (r.error || "Gagal"));
    };
  });
  tbody.querySelectorAll("[data-deluser]").forEach(b => {
    b.onclick = async () => {
      if (!confirm("Hapus user \"" + b.dataset.name + "\"? Tidak bisa dibatalkan.")) return;
      const r = await api("adminDeleteUser", { token: adminToken, userId: b.dataset.deluser });
      alert(r.ok ? "✅ User dihapus" : (r.error || "Gagal"));
      if (r.ok) loadAdminUsers();
    };
  });
}

async function bulkDeleteUsers() {
  const ids = [...document.querySelectorAll("#usersTable tbody .row-check:checked")].map(c => c.value);
  if (!ids.length) return;
  if (!confirm(`Hapus ${ids.length} user terpilih? Tidak bisa dibatalkan.`)) return;
  const btn = $("btnDeleteUsers");
  if (btn) { btn.disabled = true; btn.textContent = "Menghapus…"; }
  const res = await api("adminDeleteUsers", { token: adminToken, userIds: ids });
  if (res.ok) {
    alert(`✅ ${res.deleted || ids.length} user dihapus`);
    loadAdminUsers();
  } else {
    // fallback: hapus satu per satu
    let ok = 0;
    for (const id of ids) {
      const r = await api("adminDeleteUser", { token: adminToken, userId: id });
      if (r.ok) ok++;
    }
    alert(ok ? `✅ ${ok}/${ids.length} user dihapus` : (res.error || "Gagal"));
    loadAdminUsers();
  }
}


function renderAdminScoresRows(rows) {
  const tbody = $("scoresTable").querySelector("tbody");
  if (!tbody) return;
  tbody.innerHTML = (rows || []).map(r => {
    const t = r.created_at ? new Date(r.created_at).toLocaleString("id-ID") : "-";
    return `<tr data-sid="${esc(r.id)}">
      <td class="td-check"><input type="checkbox" class="row-check" value="${esc(r.id)}"></td>
      <td>${esc(r.name)}</td>
      <td>${esc(r.class_name || "—")}</td>
      <td>${esc(r.subject)}</td>
      <td><b>${r.score}</b></td>
      <td>${r.correct}/${r.total}</td>
      <td>${t}</td>
      <td class="aksi-cell">
        <button class="mini" data-editscore="${esc(r.id)}" data-score="${r.score}" data-correct="${r.correct}" data-total="${r.total}" title="Ubah skor">✏️</button>
        <button class="mini danger" data-delscore="${esc(r.id)}" data-name="${esc(r.name)}" title="Hapus skor">🗑️</button>
      </td>
    </tr>`;
  }).join("") || `<tr><td colspan="8">Belum ada data</td></tr>`;
  wireRowChecks("scoresTable", "btnDeleteScores", "checkAllScores");
  bindShiftCheckboxes("scoresTable");
  tbody.querySelectorAll("[data-editscore]").forEach(b => {
    b.onclick = async () => {
      const score = prompt("Skor baru (0–100):", b.dataset.score);
      if (score == null || score === "") return;
      const n = Number(score);
      if (isNaN(n) || n < 0 || n > 100) { alert("Skor tidak valid"); return; }
      const r = await api("adminUpdateScore", { token: adminToken, id: b.dataset.editscore, score: n });
      alert(r.ok ? "✅ Skor diperbarui" : (r.error || "Gagal"));
      if (r.ok) loadAdminScores();
    };
  });
  tbody.querySelectorAll("[data-delscore]").forEach(b => {
    b.onclick = async () => {
      if (!confirm("Hapus skor " + b.dataset.name + "?")) return;
      const r = await api("adminDeleteScore", { token: adminToken, id: b.dataset.delscore });
      alert(r.ok ? "✅ Skor dihapus" : (r.error || "Gagal"));
      if (r.ok) loadAdminScores();
    };
  });
}


async function loadAdminScores() {
  const tbody = $("scoresTable").querySelector("tbody");
  const msg = $("scoresMsg");
  if (msg) msg.textContent = "Memuat…";
  const res = await api("listScores", { token: adminToken });
  if (!res.ok) {
    if (msg) msg.textContent = "";
    const h = await api("hallOfFame", {});
    if (!h.ok) {
      tbody.innerHTML = `<tr><td colspan="7"><b style="color:#c0392b">${esc(res.error || "Gagal")}</b><br><small>Deploy ulang Code.gs & login admin lagi.</small></td></tr>`;
      syncBulkBtn("scoresTable", "btnDeleteScores", "checkAllScores");
      return;
    }
    if (msg) msg.textContent = "Fallback Hall of Fame (listScores gagal: " + (res.error || "") + ")";
    const rows = (h.hall || []).slice(0, 50);
    tbody.innerHTML = rows.map(r => {
      const t = r.achieved_at ? new Date(r.achieved_at).toLocaleString("id-ID") : "-";
      return `<tr><td></td><td>${esc(r.name)}</td><td>${esc(r.subject)}</td><td><b>${r.score}</b></td><td>-</td><td>${t}</td><td>-</td></tr>`;
    }).join("") || `<tr><td colspan="7">Belum ada data</td></tr>`;
    syncBulkBtn("scoresTable", "btnDeleteScores", "checkAllScores");
    return;
  }
  window.__adminScoresCache = (res.scores || []).slice(0, 300);
  if (msg) msg.textContent = window.__adminScoresCache.length + " skor";
  renderAdminScoresRows(window.__adminScoresCache);
  bindTableSort("scoresTable", (key, dir, keys) => {
    const k = keys && keys.length ? keys : [{ key, dir }];
    window.__adminScoresCache = sortRowsGeneric(window.__adminScoresCache, k);
    renderAdminScoresRows(window.__adminScoresCache);
  });
}

async function bulkDeleteScores() {
  const ids = [...document.querySelectorAll("#scoresTable tbody .row-check:checked")].map(c => c.value);
  if (!ids.length) return;
  if (!confirm(`Hapus ${ids.length} skor terpilih? Tidak bisa dibatalkan.`)) return;
  const btn = $("btnDeleteScores");
  if (btn) { btn.disabled = true; btn.textContent = "Menghapus…"; }
  const res = await api("adminDeleteScores", { token: adminToken, ids: ids });
  if (res.ok) {
    alert(`✅ ${res.deleted || ids.length} skor dihapus`);
    loadAdminScores();
  } else {
    let ok = 0;
    for (const id of ids) {
      const r = await api("adminDeleteScore", { token: adminToken, id });
      if (r.ok) ok++;
    }
    alert(ok ? `✅ ${ok}/${ids.length} skor dihapus` : (res.error || "Gagal"));
    loadAdminScores();
  }
}


async function loadAdminClasses() {
  const res = await api('adminListClasses', { token: adminToken });
  const tbody = $('classesTable') && $('classesTable').querySelector('tbody');
  if (!tbody) return;
  if (!res.ok) {
    tbody.innerHTML = `<tr><td colspan="4">${res.error || 'Gagal memuat'}</td></tr>`;
    return;
  }
  const list = res.classes || [];
  classList = list.map(c => ({ id: c.id, name: c.name }));
  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="4" class="muted">Belum ada kelas. Tambahkan di atas.</td></tr>`;
    return;
  }
  tbody.innerHTML = list.map(c => {
    const members = (c.members || []).map(m => `<span class="chip">${m.name}</span>`).join(' ') || '<span class="muted">—</span>';
    return `<tr>
      <td><b>${c.name}</b></td>
      <td>${c.member_count || 0}</td>
      <td>
        <div class="member-list" id="mem-${c.id}">${members}</div>
        <button type="button" class="member-toggle" data-mem="mem-${c.id}">▾ Tampilkan anggota</button>
      </td>
      <td class="col-aksi">
        <button class="mini" data-rename="${c.id}" data-name="${c.name.replace(/"/g,'&quot;')}">Rename</button>
        <button class="mini danger" data-delclass="${c.id}">Hapus</button>
      </td>
    </tr>`;
  }).join('');
  tbody.querySelectorAll('.member-toggle').forEach(btn => {
    btn.onclick = () => {
      const el = document.getElementById(btn.dataset.mem);
      if (!el) return;
      const open = el.classList.toggle('open');
      btn.textContent = open ? '▴ Sembunyikan anggota' : '▾ Tampilkan anggota';
    };
  });
  tbody.querySelectorAll('[data-delclass]').forEach(btn => {
    btn.onclick = async () => {
      if (!confirm('Hapus kelas ini? Siswa tetap ada, hanya label kelas yang dihapus dari daftar.')) return;
      const r = await api('adminDeleteClass', { token: adminToken, id: btn.dataset.delclass });
      $('classMsg').textContent = r.ok ? 'Kelas dihapus' : (r.error || 'Gagal');
      loadAdminClasses();
      loadPublicClasses();
    };
  });
  tbody.querySelectorAll('[data-rename]').forEach(btn => {
    btn.onclick = async () => {
      const n = prompt('Nama kelas baru:', btn.dataset.name);
      if (!n || !n.trim()) return;
      const r = await api('adminUpdateClass', { token: adminToken, id: btn.dataset.rename, name: n.trim() });
      $('classMsg').textContent = r.ok ? 'Kelas diperbarui' : (r.error || 'Gagal');
      loadAdminClasses();
      loadPublicClasses();
    };
  });
}

async function addClass() {
  const name = ($('newClassName').value || '').trim();
  if (!name) { $('classMsg').textContent = 'Isi nama kelas'; return; }
  const res = await api('adminAddClass', { token: adminToken, name });
  $('classMsg').textContent = res.ok ? 'Kelas ditambahkan' : (res.error || 'Gagal');
  if (res.ok) {
    $('newClassName').value = '';
    loadAdminClasses();
    loadPublicClasses();
  }
}

function refreshUnlockSelects() {
  const userOpts = (adminUsersCache || []).map(u => ({
    value: u.id,
    label: u.class_name ? `${u.name} (${u.class_name})` : u.name
  }));
  const subOpts = (CONFIG.SUBJECTS || []).map(s => ({ value: s.id, label: s.name }));
  let us = getCSelect('unlockUserSelect');
  if (us) us.setOptions(userOpts);
  else us = initCSelect('unlockUserSelect', { options: userOpts, placeholder: 'Pilih user...' });
  let ss = getCSelect('unlockSubjectSelect');
  if (ss) ss.setOptions(subOpts);
  else initCSelect('unlockSubjectSelect', { options: subOpts, placeholder: 'Pilih mapel...' });
}

async function loadRekap() {
  const cls = getCSelect('rekapClassSelect');
  const sub = getCSelect('rekapSubjectSelect');
  const className = cls ? cls.getValue() : '';
  const subject = sub ? sub.getValue() : '';
  $('rekapMsg').textContent = 'Memuat...';
  const res = await api('adminRekap', { token: adminToken, className, subject });
  if (!res.ok) {
    $('rekapMsg').textContent = res.error || 'Gagal';
    return;
  }
  rekapRowsCache = res.rows || [];
  const sum = res.summary || {};
  $('rekapSummary').innerHTML = `
    <div class="rekap-card"><b>${sum.total_records || 0}</b><span>Total attempt</span></div>
    <div class="rekap-card"><b>${sum.unique_students || 0}</b><span>Siswa unik</span></div>
    <div class="rekap-card"><b>${sum.average_best || 0}</b><span>Rata-rata skor terbaik</span></div>`;
  const tbody = $('rekapTable').querySelector('tbody');
  if (!rekapRowsCache.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="muted">Tidak ada data untuk filter ini</td></tr>`;
  } else {
    renderRekapRows(rekapRowsCache);
  }
  $('rekapMsg').textContent = `${rekapRowsCache.length} baris ditampilkan`;
  bindTableSort('rekapTable', (key, dir, keys) => {
    const k = keys && keys.length ? keys : [{ key, dir }];
    rekapRowsCache = sortRowsGeneric(rekapRowsCache, k);
    renderRekapRows(rekapRowsCache);
  });
}

function renderRekapRows(rows) {
  const tbody = $('rekapTable').querySelector('tbody');
  if (!tbody) return;
  tbody.innerHTML = (rows || []).map((r, i) => {
    const t = r.created_at ? new Date(r.created_at).toLocaleString('id-ID') : '';
    const id = r.id || ('r' + i);
    return `<tr>
      <td class="td-check"><input type="checkbox" class="row-check" value="${id}" data-idx="${i}"></td>
      <td>${esc(r.name)}</td>
      <td>${esc(r.class_name || '—')}</td>
      <td>${esc(r.subject)}</td>
      <td><b>${r.score}</b></td>
      <td>${r.correct}/${r.total}</td>
      <td>${t}</td>
    </tr>`;
  }).join('') || `<tr><td colspan="7" class="muted">Tidak ada data</td></tr>`;
  wireRowChecks('rekapTable', 'btnExportRekapSelected', 'checkAllRekap');
  bindShiftCheckboxes('rekapTable');
}


function exportRekapSelectedCsv() {
  const boxes = [...document.querySelectorAll('#rekapTable tbody .row-check:checked')];
  if (!boxes.length) { alert('Pilih baris dulu (centang)'); return; }
  const idxs = boxes.map(b => Number(b.dataset.idx)).filter(n => !isNaN(n));
  const rows = idxs.map(i => rekapRowsCache[i]).filter(Boolean);
  if (!rows.length) { alert('Tidak ada baris valid'); return; }
  const header = ['Nama', 'Kelas', 'Mapel', 'Skor', 'Benar', 'Total', 'Tanggal'];
  const lines = [header.join(',')];
  rows.forEach(r => {
    const t = r.created_at ? new Date(r.created_at).toLocaleString('id-ID') : '';
    const row = [r.name, r.class_name || '', r.subject, r.score, r.correct, r.total, t]
      .map(v => `"${String(v).replace(/"/g, '""')}"`);
    lines.push(row.join(','));
  });
  const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'rekap-terpilih-sma.csv';
  a.click();
  URL.revokeObjectURL(a.href);
}

async function camelCaseSelectedUsers() {
  const ids = [...document.querySelectorAll("#usersTable tbody .row-check:checked")].map(c => c.value);
  if (!ids.length) {
    alert("Centang dulu user yang mau diubah ke Camel Case.\nTip: klik satu checkbox, lalu Shift+klik checkbox lain untuk memilih rentang.");
    return;
  }
  if (!confirm(`Ubah ${ids.length} nama terpilih menjadi Camel Case?\nContoh: "PUTRI DONITA" → "Putri Donita"\nPerubahan disimpan ke Google Sheet.`)) return;
  const users = window.__adminUsersCache || adminUsersCache || [];
  const map = {};
  users.forEach(u => { map[String(u.id)] = u; });
  let ok = 0, skip = 0, fail = 0;
  showLoading("Mengubah nama…");
  for (const id of ids) {
    const u = map[String(id)];
    if (!u) { fail++; continue; }
    const neu = toCamelCaseName(u.name);
    if (!neu || neu === u.name) { skip++; continue; }
    try {
      const r = await api("adminUpdateUser", { token: adminToken, userId: u.id, name: neu });
      if (r && r.ok) ok++; else fail++;
    } catch (e) { fail++; }
  }
  hideLoading();
  alert(`Selesai Camel Case.\nBerhasil: ${ok}\nSudah rapi/dilewati: ${skip}\nGagal: ${fail}`);
  loadAdminUsers();
}

async function camelCaseAllUsers() {
  if (!confirm('Ubah SEMUA nama user menjadi Camel Case? Contoh: "PUTRI DONITA" → "Putri Donita"')) return;
  // select all visible checks then reuse selected
  document.querySelectorAll("#usersTable tbody .row-check").forEach(c => { c.checked = true; });
  const all = $("checkAllUsers");
  if (all) all.checked = true;
  await camelCaseSelectedUsers();
}

function exportRekapCsv() {
  if (!rekapRowsCache.length) { alert('Tampilkan rekap dulu'); return; }
  const header = ['Nama', 'Kelas', 'Mapel', 'Skor', 'Benar', 'Total', 'Tanggal'];
  const lines = [header.join(',')];
  rekapRowsCache.forEach(r => {
    const t = r.created_at ? new Date(r.created_at).toLocaleString('id-ID') : '';
    const row = [r.name, r.class_name || '', r.subject, r.score, r.correct, r.total, t]
      .map(v => `"${String(v).replace(/"/g, '""')}"`);
    lines.push(row.join(','));
  });
  const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'rekap-nilai-tes-pintar-sma.csv';
  a.click();
  URL.revokeObjectURL(a.href);
}

function exportRekapPdf() {
  if (!rekapRowsCache.length) { alert('Tampilkan rekap dulu'); return; }
  const w = window.open('', '_blank');
  if (!w) { alert('Pop-up diblokir. Izinkan pop-up untuk download PDF.'); return; }
  const cls = getCSelect('rekapClassSelect');
  const sub = getCSelect('rekapSubjectSelect');
  const titleClass = (cls && cls.getValue()) || 'Semua kelas';
  const titleSub = (sub && sub.getValue()) || 'Semua mapel';
  const rows = rekapRowsCache.map(r => {
    const t = r.created_at ? new Date(r.created_at).toLocaleString('id-ID') : '';
    return `<tr>
      <td>${r.name}</td><td>${r.class_name || '—'}</td><td>${r.subject}</td>
      <td>${r.score}</td><td>${r.correct}/${r.total}</td><td>${t}</td>
    </tr>`;
  }).join('');
  w.document.write(`<!doctype html><html><head><title>Rekap Nilai</title>
    <style>
      body{font-family:system-ui,sans-serif;padding:24px;color:#111}
      h1{font-size:18px;margin:0 0 4px}
      p{color:#555;margin:0 0 16px;font-size:13px}
      table{width:100%;border-collapse:collapse;font-size:12px}
      th,td{border:1px solid #ddd;padding:8px;text-align:left}
      th{background:#f3f4f6}
      @media print{button{display:none}}
    </style></head><body>
    <h1>Rekap Nilai — Tes Pintar SMA</h1>
    <p>Kelas: ${titleClass} · Mapel: ${titleSub} · Dicetak: ${new Date().toLocaleString('id-ID')}</p>
    <table><thead><tr><th>Nama</th><th>Kelas</th><th>Mapel</th><th>Skor</th><th>Benar/Total</th><th>Tanggal</th></tr></thead>
    <tbody>${rows}</tbody></table>
    <p style="margin-top:16px"><button onclick="window.print()">Cetak / Simpan PDF</button></p>
    </body></html>`);
  w.document.close();
  setTimeout(() => { try { w.print(); } catch(e){} }, 400);
}

function setupRekapFilters() {
  const classOpts = [{ value: '', label: 'Semua kelas' }].concat(
    (classList || []).map(c => ({ value: c.name, label: c.name }))
  );
  const subOpts = [{ value: '', label: 'Semua mapel' }].concat(
    (CONFIG.SUBJECTS || []).map(s => ({ value: s.id, label: s.name }))
  );
  let rc = getCSelect('rekapClassSelect');
  if (rc) rc.setOptions(classOpts);
  else initCSelect('rekapClassSelect', { options: classOpts, placeholder: 'Semua kelas' });
  let rs = getCSelect('rekapSubjectSelect');
  if (rs) rs.setOptions(subOpts);
  else initCSelect('rekapSubjectSelect', { options: subOpts, placeholder: 'Semua mapel' });
}

async function loadAdminConfig() {
  const res = await api("getConfig");
  const paid = (res.ok && res.paid_subjects) ? res.paid_subjects : [];
  paidSubjects = paid;
  const box = $("paidSubjectsList");
  if (box) {
    box.innerHTML = (CONFIG.SUBJECTS || []).map(s =>
      `<label class="check"><input type="checkbox" class="paid-sub-cb" value="${esc(s.id)}" ${paid.includes(s.id) ? "checked" : ""}> ${esc(s.emoji || "")} ${esc(s.name)} <small class="mono">(${esc(s.id)})</small></label>`
    ).join("") || "<p class='fine'>Belum ada mapel di config.</p>";
  }
  // class access map
  window._classSubjectsMap = (res.ok && res.class_subjects) ? res.class_subjects : {};
  renderClassAccessEditor();
}

async function savePaid() {
  const paid = [...document.querySelectorAll(".paid-sub-cb:checked")].map(el => el.value);
  const res = await api("adminSetPaid", { token: adminToken, paid_subjects: paid });
  if ($("configMsg")) $("configMsg").textContent = res.ok ? "✅ Tersimpan" : (res.error || "Gagal");
  if (res.ok) paidSubjects = paid;
}

function renderClassAccessEditor() {
  const ed = $("classAccessEditor");
  if (!ed) return;
  const map = window._classSubjectsMap || {};
  const classes = (classList && classList.length) ? classList : [];
  // also collect classes from users cache
  const fromUsers = [...new Set((adminUsersCache || []).map(u => u.class_name).filter(Boolean))];
  const allC = [...new Set(classes.map(c => c.name || c).concat(fromUsers))].filter(Boolean).sort();
  if (!allC.length) {
    ed.innerHTML = "<p class='fine'>Belum ada kelas. Tambah kelas di tab Kelas atau bulk user dulu.</p>";
    return;
  }
  ed.innerHTML = allC.map(cn => {
    const selected = Array.isArray(map[cn]) ? map[cn] : [];
    const checks = (CONFIG.SUBJECTS || []).map(s =>
      `<label class="check"><input type="checkbox" data-class-access="${esc(cn)}" value="${esc(s.id)}" ${selected.includes(s.id) ? "checked" : ""}> ${esc(s.name)}</label>`
    ).join("");
    return `<div class="panel" style="margin:0 0 10px;padding:12px"><b>Kelas ${esc(cn)}</b><div class="check-list" style="margin-top:8px">${checks}</div></div>`;
  }).join("");
}

async function saveClassAccess() {
  const map = {};
  document.querySelectorAll("[data-class-access]").forEach(cb => {
    const cn = cb.getAttribute("data-class-access");
    if (!map[cn]) map[cn] = [];
    if (cb.checked) map[cn].push(cb.value);
  });
  const res = await api("adminSetClassSubjects", { token: adminToken, class_subjects: map });
  if ($("classAccessMsg")) $("classAccessMsg").textContent = res.ok ? "✅ Akses kelas tersimpan" : (res.error || "Gagal — deploy Code.gs terbaru");
  if (res.ok) window._classSubjectsMap = map;
}

async function doUnlock() {
  const us = getCSelect('unlockUserSelect');
  const ss = getCSelect('unlockSubjectSelect');
  const userId = us ? us.getValue() : '';
  const subject = ss ? ss.getValue() : '';
  if (!userId) { $("unlockMsg").textContent = "Pilih user terlebih dahulu"; return; }
  if (!subject) { $("unlockMsg").textContent = "Pilih mapel terlebih dahulu"; return; }
  const res = await api("adminUnlock", { token: adminToken, userId, subject });
  $("unlockMsg").textContent = res.ok ? "Unlocked: " + (res.unlocked || []).join(", ") : (res.error || "Gagal");
  if (res.ok) loadAdminUsers();
}

function makeDraggable(el) {
  if (!el) return;
  let startX, startY, origX, origY, dragging = false, moved = false;
  const THRESH = 8; // px — di bawah ini dianggap klik, bukan drag

  const onStart = (e) => {
    // Hanya mulai drag dari area tombol, biarkan klik tetap jalan
    const t = e.touches ? e.touches[0] : e;
    dragging = true;
    moved = false;
    startX = t.clientX;
    startY = t.clientY;
    const rect = el.getBoundingClientRect();
    origX = rect.left;
    origY = rect.top;
    el.style.transition = "none";
  };
  const onMove = (e) => {
    if (!dragging) return;
    const t = e.touches ? e.touches[0] : e;
    const dx = t.clientX - startX;
    const dy = t.clientY - startY;
    if (!moved && Math.abs(dx) < THRESH && Math.abs(dy) < THRESH) return;
    moved = true;
    el.dataset.wasDragged = "1";
    e.preventDefault();
    let nx = origX + dx;
    let ny = origY + dy;
    nx = Math.max(4, Math.min(window.innerWidth - el.offsetWidth - 4, nx));
    ny = Math.max(4, Math.min(window.innerHeight - el.offsetHeight - 4, ny));
    el.style.left = nx + "px";
    el.style.top = ny + "px";
    el.style.right = "auto";
    el.style.bottom = "auto";
  };
  const onEnd = () => {
    if (!dragging) return;
    dragging = false;
    el.style.transition = "";
    if (moved) {
      try {
        localStorage.setItem("tps_float_v2_" + el.id, JSON.stringify({
          left: el.style.left, top: el.style.top
        }));
      } catch (err) {}
      // Cegah click setelah drag
      setTimeout(() => { delete el.dataset.wasDragged; }, 50);
    }
  };
  el.addEventListener("mousedown", onStart);
  el.addEventListener("touchstart", onStart, { passive: true });
  window.addEventListener("mousemove", onMove);
  window.addEventListener("touchmove", onMove, { passive: false });
  window.addEventListener("mouseup", onEnd);
  window.addEventListener("touchend", onEnd);

  try {
    const saved = JSON.parse(localStorage.getItem("tps_float_v2_" + el.id) || "null");
    if (saved && saved.left && saved.top) {
      el.style.left = saved.left;
      el.style.top = saved.top;
      el.style.right = "auto";
      el.style.bottom = "auto";
    }
  } catch (err) {}
  requestAnimationFrame(() => clampFloatEl(el));
  if (!window.__floatClampResizeBound) {
    window.__floatClampResizeBound = true;
    let rt = null;
    window.addEventListener("resize", () => {
      clearTimeout(rt);
      rt = setTimeout(() => clampFloatEl($("floatMode")), 80);
    });
  }
}

function updateToggleUI() {
  const cBtn = $("toggleCareful");
  const sBtn = $("toggleCelebrate");
  if (cBtn) {
    cBtn.classList.toggle("on", carefulMode);
    cBtn.setAttribute("aria-pressed", carefulMode ? "true" : "false");
    cBtn.querySelector(".tg-label").textContent = carefulMode ? "Hati-hati ON" : "Hati-hati OFF";
  }
  if (sBtn) {
    sBtn.classList.toggle("on", celebrateMode);
    sBtn.setAttribute("aria-pressed", celebrateMode ? "true" : "false");
    sBtn.querySelector(".tg-label").textContent = celebrateMode ? "Selebrasi ON" : "Selebrasi OFF";
  }
}

function init() {
  try {
    const saved = localStorage.getItem("tps_user");
    if (saved) { currentUser = JSON.parse(saved); enterApp(); }
    else showAuth("login");
  } catch (e) { showAuth("login"); }

  // Floating toggles
  updateToggleUI();
  makeDraggable($("floatMode"));
  recordVisitOnce();

  $("btnModeMenu") && ($("btnModeMenu").onclick = (e) => {
    if ($("floatMode") && $("floatMode").dataset.wasDragged) return;
    const panel = $("modePanel");
    const btn = $("btnModeMenu");
    if (!panel) return;
    const open = panel.hidden;
    panel.hidden = !open;
    if (btn) btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) refreshVisitStats();
  });
  $("toggleCareful") && ($("toggleCareful").onclick = () => {
    carefulMode = !carefulMode;
    localStorage.setItem("tps_careful", carefulMode ? "1" : "0");
    updateToggleUI();
    if (!carefulMode) clearCountdown();
  });
  $("toggleCelebrate") && ($("toggleCelebrate").onclick = () => {
    celebrateMode = !celebrateMode;
    localStorage.setItem("tps_celebrate", celebrateMode ? "1" : "0");
    updateToggleUI();
  });
  $("toggleTimer") && ($("toggleTimer").onclick = () => {
    quizSpeedMode = (quizSpeedMode === "timer") ? "" : "timer";
    localStorage.setItem("tps_speed_mode", quizSpeedMode);
    updateToggleUI();
    if ($("quiz") && $("quiz").classList.contains("active") && set.length) {
      if (isTimerLike() && !qAnswered) startQTimer(set[pos]); else clearQTimer();
    }
  });
  $("toggleNonstop") && ($("toggleNonstop").onclick = () => {
    quizSpeedMode = (quizSpeedMode === "nonstop") ? "" : "nonstop";
    localStorage.setItem("tps_speed_mode", quizSpeedMode);
    updateToggleUI();
    if ($("quiz") && $("quiz").classList.contains("active") && set.length) {
      if (isTimerLike() && !qAnswered) startQTimer(set[pos]); else clearQTimer();
    }
  });
  $("btnVisits") && ($("btnVisits").onclick = (e) => { e.preventDefault(); refreshVisitStats(); });

  // Keyboard A–D + Space
  if (!window.__quizKeysBound) {
    window.__quizKeysBound = true;
    document.addEventListener("keydown", (e) => {
      const quiz = $("quiz");
      if (!quiz || !quiz.classList.contains("active")) return;
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || e.target.isContentEditable) return;
      const k = e.key;
      if ("abcdABCD".includes(k)) {
        e.preventDefault();
        if (qAnswered) return;
        const map = { a:0,b:1,c:2,d:3,A:0,B:1,C:2,D:3 };
        const idx = map[k];
        const q = set[pos];
        if (!q || !q.options || idx >= q.options.length) return;
        onChoiceTap(idx);
        return;
      }
      if (k === " " || e.code === "Space") {
        e.preventDefault();
        if (isTimerLike()) {
          if (!qAnswered) {
            const q = set[pos];
            if (q) {
              recordQuestionTime();
              qAnswered = true;
              clearQTimer();
              last.push({ q, choice: -1, ok: false });
              if (celebrateMode) try { tone("no"); } catch (err) {}
            }
          }
          goNextQuestion(true);
        } else if (qAnswered) {
          goNextQuestion(false);
        }
      }
    });
  }

  $("sound").onclick = () => {
    soundOn = !soundOn;
    $("sound").textContent = soundOn ? "🔊" : "🔇";
    if (soundOn) tone("yes");
  };
  $("btnShare").onclick = shareWA;
  $("btnLogout").onclick = logout;
  $("btnGuide").onclick = () => page("guide");
  $("btnGuideBack").onclick = () => currentUser ? page("home") : showAuth("login");

  $("btnHall").onclick = () => { loadHall(); page("hall"); };
  $("btnHallBack").onclick = () => page("home");
  $("btnDonate").onclick = () => page("donate");
  $("btnDonateBack").onclick = () => page("home");

  $("btnAll").onclick = () => start(bank, "Semua Materi " + currentSubject.name);
  $("btnTen").onclick = () => start(mix(bank).slice(0, 10), "Tantangan 10 Soal");
  $("btnBackSubject").onclick = () => page("home");
  $("homeBtn").onclick = () => {
    if (confirm("Kembali ke beranda? Latihan ini akan diakhiri.")) page("subjectHome");
  };

  $("next").onclick = next;
  $("review").onclick = review;
  $("retry").onclick = () => start(last.filter(x => !x.ok).map(x => x.q), "Ulangi Soal yang Salah");
  $("again").onclick = () => start(bank, "Semua Materi");
  $("back").onclick = () => page("result");
  $("return").onclick = () => page("subjectHome");

  $("btnAdminEntry").onclick = showAdmin;
  $("btnAdminLogin").onclick = doAdminLogin;
  $("btnAdminCancel").onclick = () => showAuth("login");
  $("btnAdminLogout").onclick = adminLogout;
  $("btnRefreshUsers").onclick = loadAdminUsers;
  $("btnCamelCaseUsers") && ($("btnCamelCaseUsers").onclick = camelCaseSelectedUsers);
  $("btnCamelCaseAllUsers") && ($("btnCamelCaseAllUsers").onclick = camelCaseAllUsers);
  $("btnExportRekapSelected") && ($("btnExportRekapSelected").onclick = exportRekapSelectedCsv);
  $("btnRefreshScores").onclick = loadAdminScores;
  $("btnDeleteUsers") && ($("btnDeleteUsers").onclick = bulkDeleteUsers);
  $("btnDeleteScores") && ($("btnDeleteScores").onclick = bulkDeleteScores);
  $("btnSavePaid").onclick = savePaid;
  $("btnUnlock").onclick = doUnlock;
  $("btnSaveQMode") && ($("btnSaveQMode").onclick = saveQuestionMode);
  $("btnUploadQuestions") && ($("btnUploadQuestions").onclick = uploadQuestionsToSheet);
  $("btnExam") && ($("btnExam").onclick = async () => {
    if (!currentSubject) return;
    try {
      showLoading('Memuat soal ujian (aman)...');
      const pack = await loadQuestionBank(currentSubject.id, true);
      hideLoading();
      bank = pack.list;
      bank._secure = pack.secure;
      bank._source = pack.source;
      $("bankCount").textContent = bank.length + " soal · Mode UJIAN · " + (pack.source || "");
      start(bank, "Ujian " + currentSubject.name);
    } catch (e) {
      hideLoading();
      alert(e.message || 'Gagal memuat mode ujian');
    }
  });
  $("userSearch") && ($("userSearch").oninput = () => loadAdminUsers());
  $("btnAddClass") && ($("btnAddClass").onclick = addClass);
  $("btnRefreshClasses") && ($("btnRefreshClasses").onclick = loadAdminClasses);
  $("btnLoadRekap") && ($("btnLoadRekap").onclick = loadRekap);
  $("btnExportCsv") && ($("btnExportCsv").onclick = exportRekapCsv);
  $("btnExportPdf") && ($("btnExportPdf").onclick = exportRekapPdf);

  
  // Toggle mata password
  document.querySelectorAll(".eye-btn").forEach(btn => {
    btn.onclick = () => {
      const inp = $(btn.dataset.target);
      if (!inp) return;
      const show = inp.type === "password";
      inp.type = show ? "text" : "password";
      btn.textContent = show ? "🙈" : "👁️";
      btn.setAttribute("aria-label", show ? "Sembunyikan password" : "Tampilkan password");
    };
  });

  wireBulkAddUI();
  initCollapseToggles();

  $("btnChangePw") && ($("btnChangePw").onclick = openChangePw);
  $("pwSave") && ($("pwSave").onclick = saveChangePw);
  $("pwCancel") && ($("pwCancel").onclick = closeChangePw);
  $("btnBulkResetPw") && ($("btnBulkResetPw").onclick = bulkResetPasswords);
  $("btnSaveClassAccess") && ($("btnSaveClassAccess").onclick = saveClassAccess);
  $("btnImportGithubJson") && ($("btnImportGithubJson").onclick = importGithubJsonToSheet);
  $("btnRefreshQList") && ($("btnRefreshQList").onclick = loadSheetQuestionList);

  document.querySelectorAll(".admin-tabs .tab").forEach(tab => {
    tab.onclick = () => {
      document.querySelectorAll(".admin-tabs .tab").forEach(t => t.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
      tab.classList.add("active");
      $("tab-" + tab.dataset.tab).classList.add("active");
      if (tab.dataset.tab === "scores") loadAdminScores();
      if (tab.dataset.tab === "users") loadAdminUsers();
      if (tab.dataset.tab === "classes") loadAdminClasses();
      if (tab.dataset.tab === "rekap") { loadAdminClasses().then(setupRekapFilters); }
      if (tab.dataset.tab === "config") { loadAdminUsers().then(() => { refreshUnlockSelects(); loadAdminClasses().then(() => { loadAdminConfig(); renderClassAccessEditor(); }); }); refreshQuestionModeFromServer().then(loadQModeRadios); setupUploadSubjectSelect(); refreshSheetCounts(); loadSheetQuestionList(); }
    };
  });
}


/* ===== Progressive disclosure: collapse toggles ===== */
function initCollapseToggles(root) {
  (root || document).querySelectorAll(".collapse-toggle").forEach(btn => {
    if (btn._collapseBound) return;
    btn._collapseBound = true;
    btn.onclick = () => {
      const id = btn.dataset.collapse;
      const body = id ? document.getElementById(id) : btn.nextElementSibling;
      if (!body) return;
      const open = body.hasAttribute("hidden");
      if (open) body.removeAttribute("hidden");
      else body.setAttribute("hidden", "");
      btn.setAttribute("aria-expanded", open ? "true" : "false");
    };
  });
}

/* ===== Bulk add users ===== */
function downloadTextFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime || "text/plain;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

function bulkTemplateCsv() {
  return "nama,password,kelas\nAhmad Fauzi,pass1234,XII IPA 1\nSiti Aminah,pass1234,XII IPA 1\nBudi Santoso,belajar99,XII IPS 2\n";
}
function bulkTemplateJson() {
  return JSON.stringify([
    { "name": "Ahmad Fauzi", "password": "pass1234", "class_name": "XII IPA 1" },
    { "name": "Siti Aminah", "password": "pass1234", "class_name": "XII IPA 1" },
    { "name": "Budi Santoso", "password": "belajar99", "class_name": "XII IPS 2" }
  ], null, 2);
}
function bulkTemplateText() {
  return "nama,password,kelas\nAhmad Fauzi,pass1234,XII IPA 1\nSiti Aminah,pass1234,XII IPA 1\nBudi Santoso,belajar99,XII IPS 2";
}

function parseCsvLine(line) {
  const out = [];
  let cur = "", inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQ) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') inQ = false;
      else cur += c;
    } else {
      if (c === '"') inQ = true;
      else if (c === ',') { out.push(cur); cur = ""; }
      else cur += c;
    }
  }
  out.push(cur);
  return out.map(s => s.trim());
}

function parseBulkUsers(raw) {
  const text = String(raw || "").trim();
  if (!text) return [];
  // JSON array?
  if (text.startsWith("[")) {
    const arr = JSON.parse(text);
    if (!Array.isArray(arr)) throw new Error("JSON harus berupa array");
    return arr.map(u => ({
      name: String(u.name || u.nama || "").trim(),
      password: String(u.password || u.pass || u.kata_sandi || "").trim(),
      class_name: String(u.class_name || u.className || u.kelas || u.class || "").trim()
    })).filter(u => u.name);
  }
  // CSV / TSV / one-per-line
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  let start = 0;
  let headers = null;
  const first = parseCsvLine(lines[0].replace(/\t/g, ","));
  const lower = first.map(h => h.toLowerCase());
  if (lower.includes("nama") || lower.includes("name") || lower.includes("password") || lower.includes("pass")) {
    headers = lower;
    start = 1;
  }
  const users = [];
  for (let i = start; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i].replace(/\t/g, ","));
    let name = "", password = "", class_name = "";
    if (headers) {
      const idx = (keys) => {
        for (const k of keys) {
          const j = headers.indexOf(k);
          if (j >= 0) return j;
        }
        return -1;
      };
      const ni = idx(["nama", "name"]);
      const pi = idx(["password", "pass", "kata_sandi"]);
      const ci = idx(["kelas", "class_name", "classname", "class"]);
      name = ni >= 0 ? cols[ni] || "" : (cols[0] || "");
      password = pi >= 0 ? cols[pi] || "" : (cols[1] || "");
      class_name = ci >= 0 ? cols[ci] || "" : (cols[2] || "");
    } else {
      name = cols[0] || "";
      password = cols[1] || "";
      class_name = cols[2] || "";
    }
    name = String(name).trim();
    password = String(password).trim();
    class_name = String(class_name).trim();
    if (name) users.push({ name, password, class_name });
  }
  return users;
}

function showBulkPreview(users) {
  const box = $("bulkPreview");
  const tbody = $("bulkPreviewTable") && $("bulkPreviewTable").querySelector("tbody");
  if (!box || !tbody) return;
  if (!users.length) {
    box.setAttribute("hidden", "");
    tbody.innerHTML = "";
    return;
  }
  tbody.innerHTML = users.slice(0, 100).map((u, i) =>
    `<tr><td>${i + 1}</td><td>${esc(u.name)}</td><td>${esc(u.password)}</td><td>${esc(u.class_name || "")}</td></tr>`
  ).join("") + (users.length > 100 ? `<tr><td colspan="4">… dan ${users.length - 100} baris lagi</td></tr>` : "");
  box.removeAttribute("hidden");
}

async function readBulkFile(file) {
  const text = await file.text();
  return text;
}

function sheetUrlToCsvExport(url) {
  const u = String(url || "").trim();
  if (!u) return "";
  // already export
  if (/export\?format=csv/i.test(u) || /output=csv/i.test(u)) return u;
  // docs.google.com/spreadsheets/d/ID/...
  const m = u.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (m) {
    const gidM = u.match(/[?#&]gid=([0-9]+)/);
    const gid = gidM ? gidM[1] : "0";
    return `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv&gid=${gid}`;
  }
  return u;
}

async function getBulkUsersFromInputs() {
  const fileEl = $("bulkFile");
  if (fileEl && fileEl.files && fileEl.files[0]) {
    const text = await readBulkFile(fileEl.files[0]);
    return parseBulkUsers(text);
  }
  const text = ($("bulkText") && $("bulkText").value) || "";
  return parseBulkUsers(text);
}

async function doBulkPreview() {
  const msg = $("bulkMsg");
  try {
    if (msg) msg.textContent = "Memparse...";
    const users = await getBulkUsersFromInputs();
    showBulkPreview(users);
    if (msg) msg.textContent = users.length ? `Preview ${users.length} user` : "Tidak ada data";
  } catch (e) {
    if (msg) msg.textContent = e.message || String(e);
  }
}

async function doBulkAdd() {
  const msg = $("bulkMsg");
  if (!adminToken) {
    if (msg) msg.textContent = "Login admin dulu";
    return;
  }
  try {
    const users = await getBulkUsersFromInputs();
    if (!users.length) {
      if (msg) msg.textContent = "Tidak ada data user";
      return;
    }
    const invalid = users.filter(u => !u.password || u.password.length < 4);
    if (invalid.length) {
      if (msg) msg.textContent = `${invalid.length} baris password kosong/<4 karakter. Perbaiki dulu.`;
      showBulkPreview(users);
      return;
    }
    if (!confirm(`Tambah ${users.length} user sekarang?`)) return;
    if (msg) msg.textContent = "Mengirim ke server...";
    showLoading("Menambah user massal...");
    const res = await api("adminBulkAddUsers", { token: adminToken, users });
    hideLoading();
    if (!res.ok) {
      if (msg) msg.textContent = res.error || "Gagal";
      return;
    }
    const d = res.details || {};
    if (msg) {
      msg.innerHTML = `Berhasil: <b>${res.added || 0}</b> ditambah, <b>${res.skipped || 0}</b> dilewati, <b>${res.errors || 0}</b> error. ` +
        (d.skipped && d.skipped.length ? `<br><small>Dilewati: ${d.skipped.slice(0, 5).map(s => esc(s.name)).join(", ")}${d.skipped.length > 5 ? "…" : ""}</small>` : "");
    }
    loadAdminUsers();
  } catch (e) {
    hideLoading();
    if (msg) msg.textContent = e.message || String(e);
  }
}

async function fetchBulkFromSheet() {
  const msg = $("bulkMsg");
  const raw = ($("bulkSheetUrl") && $("bulkSheetUrl").value) || "";
  const url = sheetUrlToCsvExport(raw);
  if (!url) {
    if (msg) msg.textContent = "Isi URL Google Sheet dulu";
    return;
  }
  try {
    if (msg) msg.textContent = "Mengambil CSV dari Google Sheet...";
    showLoading("Mengambil data Sheet...");
    const resp = await fetch(url);
    hideLoading();
    if (!resp.ok) throw new Error("Gagal fetch (" + resp.status + "). Pastikan sheet di-share 'Anyone with the link'.");
    const text = await resp.text();
    if ($("bulkText")) $("bulkText").value = text;
    const users = parseBulkUsers(text);
    showBulkPreview(users);
    if (msg) msg.textContent = `Sheet: ${users.length} baris user terdeteksi`;
  } catch (e) {
    hideLoading();
    if (msg) msg.textContent = e.message || String(e);
  }
}


/* ===== Student change password ===== */
function openChangePw() {
  if (!currentUser) return;
  const m = $("pwModal");
  if (!m) return;
  $("pwOld").value = "";
  $("pwNew").value = "";
  $("pwMsg").textContent = "";
  m.classList.add("show");
}
function closeChangePw() {
  const m = $("pwModal");
  if (m) m.classList.remove("show");
}
async function saveChangePw() {
  const oldP = ($("pwOld").value || "").trim();
  const newP = ($("pwNew").value || "").trim();
  if (newP.length < 4) { $("pwMsg").textContent = "Password baru minimal 4 karakter"; return; }
  showLoading("Mengubah password...");
  const res = await api("changePassword", {
    userId: currentUser.id,
    name: currentUser.name,
    oldPassword: oldP,
    newPassword: newP
  });
  hideLoading();
  if (!res.ok) { $("pwMsg").textContent = res.error || "Gagal"; return; }
  $("pwMsg").textContent = "✅ Password berhasil diubah";
  setTimeout(closeChangePw, 800);
}

/* ===== Admin bulk reset password ===== */
async function bulkResetPasswords() {
  const boxes = [...document.querySelectorAll("#usersTable tbody .row-check:checked")];
  if (!boxes.length) return;
  const pw = prompt("Password baru seragam untuk " + boxes.length + " user terpilih (min. 4 karakter):", "belajar2026");
  if (pw == null) return;
  if (String(pw).trim().length < 4) { alert("Password minimal 4 karakter"); return; }
  if (!confirm("Reset password " + boxes.length + " user menjadi \"" + pw + "\"?")) return;
  showLoading("Reset password massal...");
  const ids = boxes.map(b => b.value);
  const res = await api("adminBulkResetPassword", { token: adminToken, userIds: ids, password: String(pw).trim() });
  hideLoading();
  if (!res.ok) {
    alert(res.error || "Gagal. Deploy Code.gs terbaru jika action belum ada.");
    if (/unauthor/i.test(res.error || "")) { adminToken = null; sessionStorage.removeItem("tps_admin_token"); }
    return;
  }
  alert("✅ " + (res.updated || ids.length) + " password direset.");
  loadAdminUsers();
}

/* ===== Sheet questions list + GitHub import ===== */
async function loadSheetQuestionList() {
  const box = $("sheetQuestionList");
  if (!box) return;
  const us = getCSelect("uploadSubjectSelect");
  const subject = us ? us.getValue() : "";
  box.innerHTML = "<p class='fine'>Memuat daftar soal di Sheet...</p>";
  const res = await api("adminListQuestions", { token: adminToken, subject: subject || "" });
  if (!res.ok) {
    box.innerHTML = `<p class="fine" style="color:#ef4444">${esc(res.error || "Gagal memuat")}. Deploy Code.gs jika endpoint belum ada.</p>`;
    return;
  }
  const rows = res.questions || [];
  const bySub = {};
  rows.forEach(q => {
    const s = q.subject || "(tanpa mapel)";
    if (!bySub[s]) bySub[s] = [];
    bySub[s].push(q);
  });
  let html = "";
  Object.keys(bySub).sort().forEach(s => {
    const list = bySub[s];
    const subMeta = (CONFIG.SUBJECTS || []).find(x => x.id === s);
    const label = subMeta ? `${subMeta.emoji || ""} ${subMeta.name}` : s;
    html += `<div style="margin-bottom:12px"><b>${esc(label)}</b> <small class="mono">(${esc(s)})</small> — ${list.length} soal
      <button type="button" class="mini danger" data-del-sub-q="${esc(s)}" style="margin-left:8px">Hapus semua mapel ini</button>
      <table style="margin-top:6px;width:100%;font-size:0.82rem"><thead><tr><th>#</th><th>Topik</th><th>Pertanyaan</th><th></th></tr></thead><tbody>`;
    list.slice(0, 80).forEach((q, i) => {
      html += `<tr><td>${i + 1}</td><td>${esc(q.topic || "")}</td><td>${esc((q.q || "").slice(0, 80))}${(q.q || "").length > 80 ? "…" : ""}</td>
        <td><button type="button" class="mini danger" data-del-qid="${esc(q.id)}" data-del-qsub="${esc(s)}">🗑️</button></td></tr>`;
    });
    if (list.length > 80) html += `<tr><td colspan="4">… ${list.length - 80} soal lagi</td></tr>`;
    html += `</tbody></table></div>`;
  });
  box.innerHTML = html || "<p class='fine'>Belum ada soal di Google Sheet. Upload JSON mapel dulu.</p>";
  box.querySelectorAll("[data-del-sub-q]").forEach(b => {
    b.onclick = async () => {
      if (!confirm("Hapus SEMUA soal mapel " + b.dataset.delSubQ + " di Sheet?")) return;
      const r = await api("adminDeleteQuestions", { token: adminToken, subject: b.dataset.delSubQ });
      alert(r.ok ? "Terhapus" : (r.error || "Gagal"));
      loadSheetQuestionList(); refreshSheetCounts();
    };
  });
  box.querySelectorAll("[data-del-qid]").forEach(b => {
    b.onclick = async () => {
      if (!confirm("Hapus soal ini?")) return;
      const r = await api("adminDeleteQuestions", { token: adminToken, ids: [b.dataset.delQid] });
      alert(r.ok ? "Terhapus" : (r.error || "Gagal"));
      loadSheetQuestionList(); refreshSheetCounts();
    };
  });
}

async function importGithubJsonToSheet() {
  const us = getCSelect("uploadSubjectSelect");
  const subject = us ? us.getValue() : "";
  if (!subject) { if ($("uploadMsg")) $("uploadMsg").textContent = "Pilih mapel tujuan dulu"; return; }
  const sub = (CONFIG.SUBJECTS || []).find(s => s.id === subject);
  if (!sub || !sub.file) { if ($("uploadMsg")) $("uploadMsg").textContent = "Mapel ini tidak punya file JSON di config"; return; }
  try {
    if ($("uploadMsg")) $("uploadMsg").textContent = "Mengambil " + sub.file + " ...";
    showLoading("Mengambil JSON dari GitHub Pages...");
    const resp = await fetch(sub.file + "?t=" + Date.now());
    hideLoading();
    if (!resp.ok) throw new Error("Gagal fetch " + sub.file + " (" + resp.status + ")");
    const questions = await resp.json();
    if (!Array.isArray(questions) || !questions.length) throw new Error("JSON kosong / bukan array");
    showLoading("Mengunggah ke Sheet...");
    const res = await api("adminUploadQuestions", {
      token: adminToken,
      subject,
      questions,
      replace: ($("uploadReplace") ? $("uploadReplace").checked : true)
    });
    hideLoading();
    if ($("uploadMsg")) $("uploadMsg").textContent = res.ok
      ? `✅ ${res.added || questions.length} soal diunggah ke mapel ${subject}`
      : (res.error || "Gagal");
    if (res.ok) { refreshSheetCounts(); loadSheetQuestionList(); }
  } catch (e) {
    hideLoading();
    if ($("uploadMsg")) $("uploadMsg").textContent = e.message || String(e);
  }
}


function wireBulkAddUI() {
  initCollapseToggles();
  const dlCsv = $("btnDlTplCsv");
  const dlJson = $("btnDlTplJson");
  const fill = $("btnFillExample");
  if (dlCsv) dlCsv.onclick = () => downloadTextFile("template-user-bulk.csv", bulkTemplateCsv(), "text/csv;charset=utf-8");
  if (dlJson) dlJson.onclick = () => downloadTextFile("template-user-bulk.json", bulkTemplateJson(), "application/json");
  if (fill) fill.onclick = () => {
    if ($("bulkText")) $("bulkText").value = bulkTemplateText();
    doBulkPreview();
  };
  const prev = $("btnBulkPreview");
  const add = $("btnBulkAdd");
  const fetchBtn = $("btnFetchSheet");
  if (prev) prev.onclick = doBulkPreview;
  if (add) add.onclick = doBulkAdd;
  if (fetchBtn) fetchBtn.onclick = fetchBulkFromSheet;
  const file = $("bulkFile");
  if (file) file.onchange = async () => {
    try {
      const text = await readBulkFile(file.files[0]);
      if ($("bulkText")) $("bulkText").value = text;
      doBulkPreview();
    } catch (e) {
      if ($("bulkMsg")) $("bulkMsg").textContent = e.message || String(e);
    }
  };
}

document.addEventListener("DOMContentLoaded", init);
