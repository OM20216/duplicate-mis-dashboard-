/* MIS Command Center — Roster standalone server (zero dependencies)
   Run: node server.js   (or double-click start.bat)
   Stores rosters in the MIS MySQL table `roster` (backend/store.php); data/rosters.json is a copy.
   Edit-lock rule: TODAY and the previous 2 days (IST) are frozen (read-only).
   Only FUTURE dates (tomorrow onwards) can be created/edited. */

const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { autoFill, attendanceRows } = require('./backend/autofill');
const { planCarry } = require('./assets/js/carry');

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const ROSTERS_FILE = path.join(DATA_DIR, 'rosters.json');
const BACKUP_FILE = path.join(DATA_DIR, 'rosters.backup.json');
const AGENTS_FILE = path.join(DATA_DIR, 'agents.json');
const STORE_PHP = path.join(ROOT, 'backend', 'store.php');
const DIRECTORY_PHP = path.join(ROOT, 'backend', 'directory.php');
const MIS_CONFIG = process.env.MIS_CONFIG || path.resolve(ROOT, '..', 'workflow-engine', 'config.local.php');
const PHP_CANDIDATES = [
  process.env.PHP_BIN,
  'C:\\Users\\Admin\\AppData\\Local\\Microsoft\\WinGet\\Packages\\PHP.PHP.8.3_Microsoft.Winget.Source_8wekyb3d8bbwe\\php.exe',
  'php'
].filter(Boolean);
const PORT = Number(process.env.PORT || 8090);
const HOST = process.env.HOST || '0.0.0.0'; // listens on localhost + LAN so others on the network can open the link
const FREEZE_DAYS = 2; // today + last 2 days are frozen (read-only); future is editable
const TZ = 'Asia/Kolkata';

/* ─── Date helpers (IST, YYYY-MM-DD) ─────────────────────────────────────── */
function todayIST() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
}
function isValidDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
function addDays(s, n) {
  const d = new Date(s + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function diffDays(a, b) { // a - b in days
  return Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000);
}
function editWindow() {
  const today = todayIST();
  return {
    today,
    frozenFrom: addDays(today, -FREEZE_DAYS), // today + last 2 days = locked
    editableFrom: addDays(today, 1),          // tomorrow onwards = editable
    minBrowseDate: addDays(today, -365),
    maxBrowseDate: addDays(today, 365)
  };
}
function lockStatus(date) {
  const w = editWindow();
  if (date <= w.today) {
    const days = diffDays(w.today, date);
    let reason;
    if (days === 0) reason = "Locked — today's roster is frozen. Only future dates can be edited.";
    else if (days <= FREEZE_DAYS) reason = `Locked — last ${FREEZE_DAYS} days are frozen. Only future dates can be edited.`;
    else reason = 'Locked — past roster is frozen. Only future dates can be edited.';
    return { editable: false, reason };
  }
  return { editable: true, reason: '' };
}

/* ─── Time helpers (HH:MM:SS) ────────────────────────────────────────────── */
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d):([0-5]\d)$/;
function toSec(t) {
  if (!TIME_RE.test(t || '')) return null;
  const [h, m, s] = t.split(':').map(Number);
  return h * 3600 + m * 60 + s;
}
function fmtSec(total) {
  const s = Math.max(0, Math.round(total));
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60]
    .map(v => String(v).padStart(2, '0')).join(':');
}
function normalizeTime(v, allowNull = false) {
  if (v === null || v === undefined || v === '') {
    if (allowNull) return null;
    throw new Error('Time is required in HH:MM:SS format');
  }
  if (!TIME_RE.test(String(v))) throw new Error(`Invalid time "${v}" — use HH:MM:SS (hours:minutes:seconds)`);
  return String(v);
}

/* ─── Storage ────────────────────────────────────────────────────────────── */
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { return fallback; }
}
function writeJson(file, obj) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}
/* Rosters live in MySQL and are kept in memory as DATE -> PROCESS -> entries.
   The file is a copy of the last known state, shown (never saved from) if MySQL is down. */
let cache = null;     // last state read from or written to MySQL
let cacheAt = 0;
let queue = Promise.resolve();
/* Changes and re-reads run one at a time, so none overwrites another. */
function inTurn(fn) { const run = queue.then(fn); queue = run.catch(() => {}); return run; }
function store(payload) {
  return new Promise((resolve, reject) => {
    const attempt = (i, last) => {
      if (i >= PHP_CANDIDATES.length) {
        console.error('Roster database:', last);
        const err = new Error('The roster database cannot be reached. Nothing was saved. Please try again.');
        err.status = 503;
        return reject(err);
      }
      const child = execFile(PHP_CANDIDATES[i], [STORE_PHP, MIS_CONFIG], { timeout: 30000, windowsHide: true, maxBuffer: 256 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (err && err.code === 'ENOENT') return attempt(i + 1, err.message);
        if (err) return attempt(PHP_CANDIDATES.length, stderr || err.message);
        try { resolve(JSON.parse(stdout)); } catch (e) { attempt(PHP_CANDIDATES.length, 'unreadable reply'); }
      });
      child.stdin.on('error', () => {});
      child.stdin.end(JSON.stringify(payload));
    };
    attempt(0, 'PHP not found');
  });
}
function saveCopy(rosters) {
  try {
    if (fs.existsSync(ROSTERS_FILE)) fs.copyFileSync(ROSTERS_FILE, BACKUP_FILE);
    writeJson(ROSTERS_FILE, rosters);
  } catch (e) { console.error('Roster copy not written:', e.message); }
}
async function readFromDb() { // call only inside inTurn
  const { entries } = await store({ op: 'load' });
  const fresh = {};
  for (const e of entries) ((fresh[e.date] ??= {})[e.process] ??= []).push(e);
  for (const day of Object.values(fresh)) for (const list of Object.values(day)) list.sort((x, y) => x.agentName.localeCompare(y.agentName));
  const changed = JSON.stringify(fresh) !== JSON.stringify(cache);
  cache = fresh;
  cacheAt = Date.now();
  if (changed && entries.length) saveCopy(fresh);
}
/* For viewing: memory is used at once and refreshed behind the scenes after 30 seconds. */
async function prepareRead() {
  if (cache && Date.now() - cacheAt < 30000) return;
  const refresh = inTurn(() => (cache && Date.now() - cacheAt < 30000 ? null : readFromDb())).catch(() => {});
  if (!cache) await refresh;
}
function loadRosters() { return structuredClone(cache || readJson(ROSTERS_FILE, {})); }
/* Writes only what differs from MySQL's last known state. Throws if it was not saved. */
async function saveRosters(rosters) { // call only inside inTurn, after readFromDb
  const byId = all => new Map(Object.values(all).flatMap(day => Object.values(day).flat()).map(e => [e.id, e]));
  const before = byId(cache), after = byId(rosters);
  const upserts = [...after.values()].filter(e => JSON.stringify(e) !== JSON.stringify(before.get(e.id)));
  const deletes = [...before.keys()].filter(id => !after.has(id));
  if (!upserts.length && !deletes.length) return;
  await store({ op: 'save', upserts, deletes });
  cache = structuredClone(rosters);
  cacheAt = Date.now();
  saveCopy(cache);
}
function processNames(dir) {
  return (dir.processes || []).map(p => p.process_name).sort();
}
function assertProcess(dir, process) {
  const names = processNames(dir);
  if (!process || !names.includes(process)) {
    const err = new Error(`Unknown process "${process || ''}". Valid processes: ${names.join(', ')}`);
    err.status = 400;
    throw err;
  }
  return process;
}
function entriesFor(rosters, date, process) {
  const day = rosters[date];
  if (!day) return [];
  if (Array.isArray(day)) return process ? day.filter(e => e.process === process) : day;
  if (process) return Array.isArray(day[process]) ? day[process] : [];
  return Object.values(day).flat();
}
/* Backend directory: SIP, Process and Shift timings come from the MIS MySQL DB.
   Falls back to data/agents.json (snapshot of the same tables) if MySQL is down. */
let dirCache = { data: null, at: 0, source: 'file' };
/* Agents added in this app (data/custom-agents.json). MIS is never written to; once MIS
   has the same employee code in the same process, the MIS record is used instead. */
const CUSTOM_AGENTS_FILE = path.join(DATA_DIR, 'custom-agents.json');
function withCustomAgents(base) {
  const agents = base.agents.filter(a => !a.custom);
  for (const c of readJson(CUSTOM_AGENTS_FILE, [])) {
    const proc = base.processes.find(p => p.service_id === c.serviceId);
    if (!proc || agents.some(a => a.employeeCode === c.employeeCode && a.serviceId === c.serviceId)) continue;
    const first = (base.shiftsByProcess[String(c.serviceId)] || [])[0] || { start: proc.shiftStart, end: proc.shiftEnd };
    agents.push({ id: `${c.employeeCode}-${c.serviceId}`, ...c, process: proc.process_name,
      defaultShiftStart: first.start, defaultShiftEnd: first.end, custom: true });
  }
  return { ...base, agents };
}
function addCustomAgent(dir, input) {
  const fail = msg => { throw new Error(msg); };
  const agentName = String(input.agentName || '').trim().replace(/\s+/g, ' ');
  const employeeCode = String(input.employeeCode || '').trim().toUpperCase();
  const sipText = String(input.sip == null ? '' : input.sip).trim();
  const proc = dir.processes.find(p => p.process_name === input.process);
  if (agentName.length < 2 || agentName.length > 60) fail('Enter the agent name (2 to 60 characters)');
  if (!/^[A-Z0-9_-]{2,20}$/.test(employeeCode)) fail('Enter a valid employee code, for example OM23060 (letters and numbers only)');
  if (!proc) fail('Select a process');
  if (sipText && !/^\d{3,12}$/.test(sipText)) fail('SIP must be a number of 3 to 12 digits');
  const sip = sipText ? Number(sipText) : null;
  const team = dir.agents.filter(a => a.serviceId === proc.service_id);
  const same = team.find(a => a.employeeCode === employeeCode);
  if (same) fail(`${employeeCode} is already in ${proc.process_name} (${same.agentName})`);
  const sipOwner = sip && team.find(a => Number(a.sip) === sip);
  if (sipOwner) fail(`SIP ${sip} is already used by ${sipOwner.agentName}`);
  const agent = { employeeCode, agentName, serviceId: proc.service_id, sip, addedOn: todayIST() };
  writeJson(CUSTOM_AGENTS_FILE, [...readJson(CUSTOM_AGENTS_FILE, []), agent]);
  dirCache.data = withCustomAgents(dirCache.data);
  return agent;
}
/* Removes an agent added in this app and their future rosters; past rosters are kept. */
async function removeCustomAgent(employeeCode, serviceId) {
  const all = readJson(CUSTOM_AGENTS_FILE, []);
  const is = x => x.employeeCode === employeeCode && x.serviceId === serviceId;
  if (!all.some(is)) { const e = new Error('Only agents added in this app can be removed here'); e.status = 404; throw e; }
  const rosters = loadRosters();
  let removed = 0;
  for (const [d, day] of Object.entries(rosters)) {
    if (!lockStatus(d).editable) continue;
    for (const p of Object.keys(day)) { const n = day[p].length; day[p] = day[p].filter(e => !is(e)); removed += n - day[p].length; }
  }
  if (removed) await saveRosters(rosters);
  writeJson(CUSTOM_AGENTS_FILE, all.filter(x => !is(x)));
  dirCache.data = withCustomAgents(dirCache.data);
  return removed;
}
function shiftsFromProcesses(processes) {
  const out = {};
  for (const p of processes) {
    const s = toSec(p.shiftStart || '09:00:00');
    const e = toSec(p.shiftEnd || '18:00:00');
    out[String(p.service_id)] = (e - s >= 11 * 3600)
      ? [
          { name: 'Shift A', start: fmtSec(s), end: fmtSec(s + 9 * 3600) },
          { name: 'Shift B', start: fmtSec(e - 9 * 3600), end: fmtSec(e) }
        ]
      : [{ name: 'General Shift', start: fmtSec(s), end: fmtSec(e) }];
  }
  return out;
}
function fileDirectory() {
  const d = readJson(AGENTS_FILE, { processes: [], agents: [] });
  const processes = d.processes || [];
  return {
    source: 'file',
    processes,
    agents: d.agents || [],
    shiftsByProcess: d.shiftsByProcess || shiftsFromProcesses(processes)
  };
}
function fetchMySqlDirectory() {
  return new Promise(resolve => {
    if (!fs.existsSync(MIS_CONFIG) || !fs.existsSync(DIRECTORY_PHP)) return resolve(null);
    let idx = 0;
    const tryNext = () => {
      if (idx >= PHP_CANDIDATES.length) return resolve(null);
      execFile(PHP_CANDIDATES[idx++], [DIRECTORY_PHP, MIS_CONFIG], { timeout: 8000, windowsHide: true }, (err, stdout) => {
        if (err || !stdout) return tryNext();
        try {
          const parsed = JSON.parse(stdout);
          if (parsed && Array.isArray(parsed.agents) && parsed.agents.length) {
            return resolve({ ...parsed, source: 'mysql' });
          }
        } catch (e) {}
        tryNext();
      });
    };
    tryNext();
  });
}
async function getDirectory(force = false) {
  if (!force && dirCache.data && Date.now() - dirCache.at < 60000) return dirCache.data;
  const live = await fetchMySqlDirectory();
  if (live) {
    dirCache = { data: withCustomAgents(live), at: Date.now(), source: 'mysql' };
  } else {
    dirCache = { data: withCustomAgents(fileDirectory()), at: Date.now(), source: 'file' };
  }
  return dirCache.data;
}

/* Backend-authoritative entry builder.
   SIP, agent name, process and shift options are ALWAYS resolved from the backend
   directory (MIS MySQL / agents.json snapshot); client-supplied values for those
   fields are ignored. Shift times may be any start/end (saved as "Custom Shift" when
   they do not match a process shift); the end must be after the start. */
function nowStamp() {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).format(new Date()).replace('T', ' ');
}

async function buildEntry(date, input, existing) {
  const dir = await getDirectory();
  const employeeCode = String(input.employeeCode || '').trim();
  const explicitSid = input.serviceId !== undefined && input.serviceId !== null && input.serviceId !== ''
    ? Number(input.serviceId) : null;
  if (!employeeCode) throw new Error('Select an agent from the backend directory');

  const matches = dir.agents.filter(a => a.employeeCode === employeeCode &&
    (explicitSid === null || a.serviceId === explicitSid));
  if (!matches.length) throw new Error(`Unknown agent "${employeeCode}" — not in backend directory`);
  if (matches.length > 1) throw new Error(`Ambiguous agent "${employeeCode}" — specify serviceId`);
  const known = matches[0];
  // Every process keeps its own roster — an agent cannot be placed in another process's roster
  if (input.process && String(input.process) !== known.process) {
    const err = new Error(`Agent belongs to "${known.process}" roster, not "${input.process}"`);
    err.status = 400;
    throw err;
  }

  const options = (dir.shiftsByProcess && dir.shiftsByProcess[String(known.serviceId)]) || [
    { name: 'General Shift', start: known.defaultShiftStart || '09:00:00', end: known.defaultShiftEnd || '18:00:00' }
  ];
  const preset = input.shiftName ? options.find(o => o.name === input.shiftName) : null;

  let shiftStart = input.shiftStart ? normalizeTime(input.shiftStart) : (preset ? preset.start : options[0].start);
  let shiftEnd = input.shiftEnd ? normalizeTime(input.shiftEnd) : (preset ? preset.end : options[0].end);
  if (toSec(shiftEnd) <= toSec(shiftStart)) throw new Error('Shift end must be after shift start');
  const exact = options.find(o => o.start === shiftStart && o.end === shiftEnd);
  const shiftName = exact ? exact.name : 'Custom Shift';

  const breakDuration = normalizeTime(input.breakDuration || '00:00:00');
  const status = String(input.status || 'Present').trim();
  const actualLogin = normalizeTime(input.actualLogin, true);
  const actualLogout = normalizeTime(input.actualLogout, true);
  const startSec = toSec(shiftStart);
  const lateBySec = (status === 'Present' && actualLogin)
    ? Math.max(0, toSec(actualLogin) - startSec - 60) // 60s grace, same as PSRI attendance pipeline
    : 0;
  const remarks = String(input.remarks || '').trim();

  return {
    id: `${date}|${known.employeeCode}-${known.serviceId}`,
    date,
    employeeCode: known.employeeCode,
    agentName: known.agentName,
    process: known.process,
    serviceId: known.serviceId,
    sip: known.sip,
    shiftName,
    shiftStart,
    shiftEnd,
    duration: fmtSec(toSec(shiftEnd) - toSec(shiftStart)),
    breakDuration,
    status,
    actualLogin,
    actualLogout,
    lateBy: fmtSec(lateBySec),
    isLate: lateBySec > 0,
    remarks,
    createdAt: (existing && existing.createdAt) || nowStamp(),
    updatedAt: nowStamp()
  };
}

async function generateForDate(date, process, overwrite) {
  const dir = await getDirectory();
  assertProcess(dir, process);
  const rosters = loadRosters();
  const day = rosters[date] || (rosters[date] = {});
  const existing = Array.isArray(day[process]) ? day[process].slice() : [];
  if (existing.length && !overwrite) {
    const err = new Error(`A ${process} roster already exists for this date. Choose "Replace existing roster" to regenerate.`);
    err.status = 409;
    throw err;
  }
  const kept = overwrite ? [] : existing.slice();
  const keptKeys = new Set(kept.map(e => e.employeeCode + '|' + e.serviceId));
  const agents = dir.agents.filter(a => a.process === process);
  const options = (dir.shiftsByProcess && dir.shiftsByProcess[String(agents[0] ? agents[0].serviceId : '')]) || [];

  for (let i = 0; i < agents.length; i++) {
    const a = agents[i];
    const key = a.employeeCode + '|' + a.serviceId;
    if (keptKeys.has(key)) continue;
    const myOpts = (dir.shiftsByProcess && dir.shiftsByProcess[String(a.serviceId)]) || options;
    const shift = myOpts.length ? myOpts[i % myOpts.length]
      : { name: 'General Shift', start: a.defaultShiftStart || '09:00:00', end: a.defaultShiftEnd || '18:00:00' };
    kept.push(await buildEntry(date, {
      process,
      employeeCode: a.employeeCode,
      serviceId: a.serviceId,
      shiftName: shift.name,
      breakDuration: '00:30:00',
      status: 'Present',
      remarks: ''
    }));
  }
  kept.sort((x, y) => x.agentName.localeCompare(y.agentName));
  day[process] = kept;
  await saveRosters(rosters);
  return kept;
}

/* ─── Attendance auto-fill ─── reads MIS logins/punches at start and every 15 minutes */
const ATTENDANCE_PHP = path.join(ROOT, 'backend', 'attendance.php');
const AUTOFILL_START = '2026-12-01'; // never create rosters before this date
const AUTOFILL_EVERY_MS = 15 * 60 * 1000;
let autoFillStatus = { ok: null, lastRun: null, filledTo: null, message: 'Not run yet' };
function fetchAttendance(from, to, agents) {
  const extra = Buffer.from(JSON.stringify(agents.filter(a => a.custom)
    .map(a => ({ code: a.employeeCode, sid: a.serviceId, sip: a.sip })))).toString('base64');
  return new Promise((resolve, reject) => {
    const attempt = i => {
      if (i >= PHP_CANDIDATES.length) return reject(new Error('MIS attendance is not reachable'));
      execFile(PHP_CANDIDATES[i], [ATTENDANCE_PHP, MIS_CONFIG, from, to, extra],
        { timeout: 30000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 }, (err, stdout) => {
          if (err) return attempt(i + 1);
          try { resolve(JSON.parse(stdout)); } catch (e) { attempt(i + 1); }
        });
    };
    attempt(0);
  });
}
/* Keeps the roster_attendance table in step: sends only rows that changed since the last run. */
const FILL_ATTENDANCE = false; // off for now: the table stays empty until this is true
let sentAttendance = new Map();
async function saveAttendance(rows) {
  const key = r => `${r.date}|${r.employeeCode}-${r.serviceId}`;
  const upserts = rows.filter(r => sentAttendance.get(key(r)) !== JSON.stringify(r));
  if (upserts.length) await store({ op: 'attendance', upserts });
  sentAttendance = new Map(rows.map(r => [key(r), JSON.stringify(r)]));
  return upserts.length;
}
async function runAutoFill() {
  try {
    const today = todayIST();
    let from = addDays(today, -35);
    from = addDays(from, -((new Date(from + 'T00:00:00Z').getUTCDay() + 6) % 7)); // whole weeks, from Monday
    if (from < AUTOFILL_START) from = AUTOFILL_START;
    const dir = await getDirectory();
    const raw = await fetchAttendance(from, today, dir.agents);
    const { changed, filledTo } = await inTurn(async () => {
      await readFromDb();
      const rosters = loadRosters();
      const result = autoFill({ dir, raw, rosters, today, stamp: nowStamp(), fmtSec });
      if (result.changed) await saveRosters(rosters);
      if (FILL_ATTENDANCE) {
        const sent = await saveAttendance(attendanceRows({ dir, raw, rosters, from, today, fmtSec }));
        console.log(`Attendance table: ${sent} rows sent`);
      }
      return result;
    });
    autoFillStatus = { ok: true, lastRun: nowStamp(), filledTo, message: `${changed} entries updated` };
  } catch (e) {
    autoFillStatus = { ...autoFillStatus, ok: false, lastRun: nowStamp(), message: e.message };
  }
  console.log(`Attendance auto-fill: ${autoFillStatus.message} (filled to ${autoFillStatus.filledTo || '-'})`);
}

/* ─── HTTP helpers ───────────────────────────────────────────────────────── */
function send(res, status, payload) {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': typeof payload === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > 2 * 1024 * 1024) { reject(new Error('Request body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch (e) { reject(new Error('Invalid JSON body')); }
    });
    req.on('error', reject);
  });
}
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.csv': 'text/csv; charset=utf-8'
};
function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
  const full = path.resolve(ROOT, '.' + rel);
  if (!full.startsWith(ROOT + path.sep) && full !== ROOT) return send(res, 403, 'Forbidden');
  // Never expose raw data files or server source over static routes
  if (full.startsWith(DATA_DIR) || full === __filename) return send(res, 403, 'Forbidden');
  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(full).pipe(res);
  });
}

function findEntry(rosters, id, dateHint, processHint) {
  const dates = dateHint ? [dateHint] : Object.keys(rosters).sort().reverse();
  for (const d of dates) {
    const day = rosters[d];
    if (!day) continue;
    if (Array.isArray(day)) {
      const idx = day.findIndex(e => e.id === id && (!processHint || e.process === processHint));
      if (idx >= 0) return { date: d, process: day[idx].process, idx, list: day };
      continue;
    }
    const procs = processHint ? [processHint] : Object.keys(day);
    for (const pr of procs) {
      const list = day[pr];
      if (!Array.isArray(list)) continue;
      const idx = list.findIndex(e => e.id === id);
      if (idx >= 0) return { date: d, process: pr, idx, list };
    }
  }
  return null;
}

/* The dashboard sends X-Roster-Processes for users limited to some processes.
   Everything outside that list is then invisible and cannot be changed. */
function scopeDirectory(dir, req) {
  const header = req.headers['x-roster-processes'];
  if (header === undefined) return dir;
  let allowed = [];
  try { allowed = JSON.parse(header); } catch (e) {}
  const processes = dir.processes.filter(p => Array.isArray(allowed) && allowed.includes(p.process_name));
  const ids = new Set(processes.map(p => p.service_id));
  return {
    ...dir, processes, agents: dir.agents.filter(a => ids.has(a.serviceId)),
    shiftsByProcess: Object.fromEntries(Object.entries(dir.shiftsByProcess || {}).filter(([id]) => ids.has(Number(id))))
  };
}

/* ─── API router ─────────────────────────────────────────────────────────── */
async function handleApi(req, res, url) {
  const p = url.pathname;
  const q = url.searchParams;
  const w = editWindow();
  const dir = scopeDirectory(await getDirectory(q.get('refresh') === '1'), req);
  const visible = new Set(processNames(dir));

  if (req.method === 'GET' && p === '/api/bootstrap') {
    return send(res, 200, {
      ...w,
      freezeDays: FREEZE_DAYS,
      timezone: TZ,
      processes: dir.processes,
      processNames: processNames(dir),
      directory: dir,
      lockRule: 'Today and the last 2 days are frozen; future dates are editable.',
      rosterScope: 'Separate roster per process, keyed by date + process.'
    });
  }
  if (req.method === 'GET' && p === '/api/agents') {
    return send(res, 200, dir);
  }
  if (req.method === 'POST' && p === '/api/agents') {
    const agent = addCustomAgent(dir, await readBody(req));
    return send(res, 200, { agent, directory: scopeDirectory(await getDirectory(), req) });
  }
  if (req.method === 'DELETE' && p === '/api/agents') {
    if (!dir.processes.some(x => x.service_id === Number(q.get('serviceId')))) return send(res, 403, { error: 'You do not have access to this process' });
    const removed = await removeCustomAgent(q.get('employeeCode'), Number(q.get('serviceId')));
    return send(res, 200, { removedRosters: removed, directory: scopeDirectory(await getDirectory(), req) });
  }
  if (req.method === 'GET' && p === '/api/roster') {
    const rosters = loadRosters();
    if (q.has('from') || q.has('to')) {
      const from = q.get('from') || w.frozenFrom;
      const to = q.get('to') || w.maxBrowseDate;
      if (!isValidDate(from) || !isValidDate(to)) return send(res, 400, { error: 'Invalid date range' });
      const only = q.get('process') ? assertProcess(dir, q.get('process')) : null;
      const rows = [];
      for (const d of Object.keys(rosters).filter(x => x >= from && x <= to).sort().reverse()) {
        const day = rosters[d];
        const procs = only ? [only] : (Array.isArray(day) ? [...new Set(day.map(e => e.process))] : Object.keys(day || {})).filter(x => visible.has(x));
        for (const pr of procs.sort()) {
          const entries = entriesFor(rosters, d, pr);
          if (!entries.length) continue;
          rows.push({
            date: d, process: pr,
            count: entries.length,
            present: entries.filter(e => e.status === 'Present').length,
            late: entries.filter(e => e.isLate).length,
            ...lockStatus(d)
          });
        }
      }
      return send(res, 200, { ...w, process: only, rows, autoFill: autoFillStatus });
    }
    const date = q.get('date') || w.today;
    if (!isValidDate(date)) return send(res, 400, { error: 'Invalid date — use YYYY-MM-DD' });
    const process = q.get('process') ? assertProcess(dir, q.get('process')) : null;
    const entries = entriesFor(rosters, date, process).filter(e => visible.has(e.process));
    const byProcess = {};
    for (const pr of processNames(dir)) {
      const list = entriesFor(rosters, date, pr);
      if (list.length) byProcess[pr] = list.length;
    }
    return send(res, 200, { date, process, entries, byProcess, processes: processNames(dir), ...w, ...lockStatus(date) });
  }
  if (req.method === 'POST' && p === '/api/roster/generate') {
    const body = await readBody(req);
    const date = body.date;
    if (!isValidDate(date)) return send(res, 400, { error: 'Invalid date — use YYYY-MM-DD' });
    assertProcess(dir, body.process);
    const lock = lockStatus(date);
    if (!lock.editable) return send(res, 403, { error: lock.reason });
    const entries = await generateForDate(date, body.process, !!body.overwrite);
    return send(res, 200, { date, process: body.process, entries, ...lockStatus(date) });
  }
  // Save a shift for one or more agents and carry it forward to their following dates
  if (req.method === 'POST' && p === '/api/roster/shift') {
    const { date, until, process, entries } = await readBody(req);
    if (!isValidDate(date) || !isValidDate(until)) return send(res, 400, { error: 'Invalid date — use YYYY-MM-DD' });
    if (until > w.maxBrowseDate) return send(res, 400, { error: 'End date is too far ahead' });
    assertProcess(dir, process);
    const lock = lockStatus(date);
    if (!lock.editable) return send(res, 403, { error: lock.reason });
    if (!Array.isArray(entries) || !entries.length) return send(res, 400, { error: 'No roster entries supplied' });
    const sundayOff = dir.processes.find(x => x.process_name === process).daysPattern === 'Mon to Sat';
    const rosters = loadRosters();
    const touched = new Set();
    const listFor = d => { const day = rosters[d] || (rosters[d] = {}); return day[process] || (day[process] = []); };
    const put = (d, built) => {
      const list = listFor(d);
      const idx = list.findIndex(e => e.employeeCode === built.employeeCode && e.serviceId === built.serviceId);
      if (idx >= 0) list[idx] = built; else list.push(built);
      list.sort((x, y) => x.agentName.localeCompare(y.agentName));
      touched.add(d);
    };
    for (const input of entries) {
      const find = d => entriesFor(rosters, d, process).find(e => e.employeeCode === input.employeeCode && e.serviceId === Number(input.serviceId));
      const old = find(date);
      const built = await buildEntry(date, { ...input, process }, old);
      const plan = planCarry({ date, until, start: built.shiftStart, end: built.shiftEnd, old, getEntry: find, sundayOff });
      put(date, built);
      for (const step of plan) {
        const prev = find(step.date);
        const next = await buildEntry(step.date, {
          ...(prev || { breakDuration: built.breakDuration }), process, employeeCode: built.employeeCode, serviceId: built.serviceId,
          shiftName: built.shiftName, shiftStart: built.shiftStart, shiftEnd: built.shiftEnd, status: step.status
        }, prev);
        if (step.isNew || (prev && prev.carried)) next.carried = true; // attendance may later correct its status
        put(step.date, next);
      }
    }
    await saveRosters(rosters);
    const days = {};
    for (const d of [...touched].sort()) days[d] = rosters[d][process];
    return send(res, 200, { process, days });
  }
  if (req.method === 'POST' && p === '/api/roster') {
    const body = await readBody(req);
    const date = body.date;
    if (!isValidDate(date)) return send(res, 400, { error: 'Invalid date — use YYYY-MM-DD' });
    assertProcess(dir, body.process);
    const lock = lockStatus(date);
    if (!lock.editable) return send(res, 403, { error: lock.reason });
    const inputs = Array.isArray(body.entries) ? body.entries :
      (body.entry ? [body.entry] : (body.employeeCode || body.agentName ? [body] : []));
    if (!inputs.length) return send(res, 400, { error: 'No roster entries supplied' });
    const rosters = loadRosters();
    const day = rosters[date] || (rosters[date] = {});
    const list = Array.isArray(day[body.process]) ? day[body.process].slice() : [];
    const added = [];
    for (const input of inputs) {
      const built = await buildEntry(date, { ...input, process: body.process });
      const idx = list.findIndex(e => e.id === built.id || (e.employeeCode === built.employeeCode && e.serviceId === built.serviceId));
      if (idx >= 0) list[idx] = built; else list.push(built);
      added.push(built);
    }
    list.sort((x, y) => x.agentName.localeCompare(y.agentName));
    day[body.process] = list;
    await saveRosters(rosters);
    return send(res, 200, { date, process: body.process, entries: list, saved: added.length, ...lockStatus(date) });
  }
  const m = p.match(/^\/api\/roster\/([^/]+)$/);
  if (m) {
    const id = decodeURIComponent(m[1]);
    const body = req.method === 'PUT' ? await readBody(req) : {};
    const rosters = loadRosters();
    const found = findEntry(rosters, id, body.date || q.get('date'), body.process || q.get('process'));
    if (!found || !visible.has(found.process)) return send(res, 404, { error: 'Roster entry not found' });
    const lock = lockStatus(found.date);
    if (!lock.editable) return send(res, 403, { error: lock.reason });
    if (req.method === 'PUT') {
      const built = await buildEntry(found.date, { ...(body.entry || body), process: found.process }, found.list[found.idx]);
      built.id = id;
      built.createdAt = found.list[found.idx].createdAt;
      found.list[found.idx] = built;
      await saveRosters(rosters);
      return send(res, 200, { date: found.date, process: found.process, entry: built, ...lockStatus(found.date) });
    }
    if (req.method === 'DELETE') {
      found.list.splice(found.idx, 1);
      await saveRosters(rosters);
      return send(res, 200, { date: found.date, process: found.process, deleted: id, ...lockStatus(found.date) });
    }
  }
  return send(res, 404, { error: 'Unknown API endpoint' });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || `${HOST}:${PORT}`}`);
  if (url.pathname.startsWith('/api/')) {
    const run = req.method === 'GET'
      ? prepareRead().then(() => handleApi(req, res, url))
      : inTurn(async () => { await readFromDb(); await handleApi(req, res, url); });
    run.catch(err => send(res, err.status || 400, { error: err.message || 'Server error' }));
    return;
  }
  serveStatic(req, res, url.pathname);
});

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const n of list || []) {
      if (n.family === 'IPv4' && !n.internal && !n.address.startsWith('169.254.')) out.push(n.address);
    }
  }
  return out;
}

server.listen(PORT, HOST, async () => {
  const d = await getDirectory(true);
  console.log(`MIS Roster running locally at http://localhost:${PORT}/`);
  for (const ip of lanAddresses()) console.log(`Shareable link: http://${ip}:${PORT}/`);
  const w = editWindow();
  console.log(`Frozen (IST): ${w.frozenFrom} .. ${w.today} (today + last ${FREEZE_DAYS} days) | Editable: ${w.editableFrom} onwards`);
  console.log(`Backend directory: ${d.source === 'mysql' ? 'live MIS MySQL' : 'data/agents.json fallback'} (${d.agents.length} agents, ${d.processes.length} processes)`);
  await runAutoFill();
  setInterval(runAutoFill, AUTOFILL_EVERY_MS);
});
