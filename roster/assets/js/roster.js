/* MIS Command Center — Agent Roster (standalone)
   Exact MIS theme, HH:MM:SS shift timings.
   Freeze rule: today + last 2 days are locked (read-only); future dates are editable.
   Works with Node server API, and falls back to browser localStorage when opened directly. */

'use strict';

const TZ = 'Asia/Kolkata';
const FREEZE_DAYS = 2;
const BASE = location.pathname.replace(/[^/]*$/, ''); // '/' on its own, '/roster/' inside the dashboard
const IN_DASHBOARD = BASE === '/roster/';
const EMBEDDED = IN_DASHBOARD && window.parent !== window && new URLSearchParams(location.search).has('embed');
if (EMBEDDED) document.documentElement.classList.add('embedded');
// The process selected on the dashboard (three for Facility, none on the admin page).
// Sent with every request, so the server returns and accepts only these.
const SELECTED = EMBEDDED ? new URLSearchParams(location.search).getAll('process').filter(Boolean) : [];
const LS_DATA = 'mis_roster_local_data';
const LS_THEME = 'mis_dashboard_theme';
const CUSTOM_SHIFT = 'Custom Shift||';
const LATE_SHIFT = { start: '14:00:00', end: '23:59:00' }; // offered in every process
const VIEW_ONLY = 'View only. Only an admin can change the roster.';
const ALL = 'All Processes'; // combined read-only view of every process roster

let state = {
  useApi: location.protocol !== 'file:',
  apiDown: false,
  canEdit: true, // the dashboard says no for everyone but admins, and refuses their changes too
  today: '',
  frozenFrom: '',
  editableFrom: '',
  minBrowseDate: '',
  maxBrowseDate: '',
  directory: { processes: [], agents: [] },
  processes: [],
  currentProcess: '',
  allRosters: {},
  currentDate: '',
  fromDate: '',
  toDate: '',
  entries: [],
  editable: false,
  lockReason: '',
  selectedEntryId: null
};

/* ─── Utilities ──────────────────────────────────────────────────────────── */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function todayIST() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
}
function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function diffDays(a, b) {
  return Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000);
}
function isValidDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
function windowInfo() {
  const today = todayIST();
  return {
    today,
    frozenFrom: addDays(today, -FREEZE_DAYS),
    editableFrom: addDays(today, 1),
    minBrowseDate: addDays(today, -365),
    maxBrowseDate: addDays(today, 365)
  };
}
function lockStatus(date) {
  if (!state.canEdit) return { editable: false, reason: VIEW_ONLY };
  const w = windowInfo();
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
function toSec(t) {
  const m = /^(\d{1,2}):([0-5]\d):([0-5]\d)$/.exec(String(t || '').trim());
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}
function fmtSec(s) {
  s = Math.max(0, Math.round(Number(s) || 0));
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map(v => String(v).padStart(2, '0')).join(':');
}
function inputTime(raw) {
  let v = String(raw || '').trim();
  if (!v) return '';
  if (/^\d{1,2}:\d{2}$/.test(v)) v += ':00';
  if (!/^\d{1,2}:[0-5]\d:[0-5]\d$/.test(v)) {
    throw new Error(`"${raw}" is not a valid time — use HH:MM:SS (e.g. 09:30:00)`);
  }
  const [h, m, s] = v.split(':').map(Number);
  if (h > 23) throw new Error(`"${raw}" has an invalid hour — use 00 to 23`);
  return fmtSec(h * 3600 + m * 60 + s);
}
function prettyDate(d) {
  const dt = new Date(d + 'T00:00:00Z');
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric'
  }).format(dt);
}
function processNames() {
  return state.processes.length ? state.processes :
    [...new Set((state.directory.agents || []).map(a => a.process))].sort();
}
function localEntries(date, process) {
  const day = state.allRosters[date];
  if (!day) return [];
  if (Array.isArray(day)) return process ? day.filter(e => e.process === process) : day;
  if (process) return Array.isArray(day[process]) ? day[process] : [];
  return Object.values(day).flat();
}
function setLocalEntries(date, process, list) {
  const day = state.allRosters[date] || (state.allRosters[date] = {});
  if (Array.isArray(day)) {
    const byProc = {};
    for (const e of day) (byProc[e.process] = byProc[e.process] || []).push(e);
    state.allRosters[date] = byProc;
  }
  state.allRosters[date][process] = list;
}
function processOptions() {
  state.processes = processNames();
  if (state.currentProcess !== ALL && !state.processes.includes(state.currentProcess)) {
    state.currentProcess = state.processes[0] || '';
  }
  renderProcessBar();
}
function renderProcessBar() {
  const agents = state.directory.agents || [];
  const count = p => p === ALL ? agents.length : agents.filter(a => a.process === p).length;
  const sel = document.getElementById('selectProcess');
  sel.innerHTML = [ALL, ...state.processes].map(p =>
    `<option value="${esc(p)}">${esc(p)} (${count(p)})</option>`).join('');
  sel.value = state.currentProcess;
}
function toast(msg, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<i class="ti ${type === 'error' ? 'ti-alert-circle' : type === 'success' ? 'ti-circle-check' : 'ti-info-circle'}"></i><span>${esc(msg)}</span>`;
  document.getElementById('toastContainer').appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; setTimeout(() => el.remove(), 300); }, 4200);
}

/* ─── Local fallback store ───────────────────────────────────────────────── */
function localStore() {
  try {
    const raw = localStorage.getItem(LS_DATA);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  const seed = (window.ROSTER_SEED || {});
  const data = { directory: seed.directory || { processes: [], agents: [] }, rosters: seed.rosters || {} };
  localStorage.setItem(LS_DATA, JSON.stringify(data));
  return data;
}
function localSave(rosters) {
  const data = localStore();
  data.rosters = rosters;
  localStorage.setItem(LS_DATA, JSON.stringify(data));
}
async function api(path, options = {}) {
  if (!state.useApi || state.apiDown) throw new Error('API_UNAVAILABLE');
  try {
    const res = await fetch(BASE + path.replace(/^\//, ''), {
      headers: { 'Content-Type': 'application/json', ...(SELECTED.length ? { 'X-Roster-Selected': JSON.stringify(SELECTED) } : {}) },
      ...options
    });
    const canEdit = res.headers.get('X-Roster-Can-Edit');
    if (canEdit !== null) {
      state.canEdit = canEdit === '1';
      document.documentElement.classList.toggle('view-only', !state.canEdit);
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && IN_DASHBOARD) { window.top.location.href = '/index.html'; throw new Error('Please sign in again'); }
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  } catch (err) {
    if (err.message === 'Failed to fetch' || err instanceof TypeError) {
      throw new Error('The roster server cannot be reached. Nothing was saved.');
    }
    throw err;
  }
}

/* ─── Shell controls ─────────────────────────────────────────────────────── */
function toggleSidebar() {
  document.getElementById('sidebar').classList.toggle('collapsed');
}
function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  const next = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem(LS_THEME, next);
  document.getElementById('themeIcon').className = next === 'dark' ? 'ti ti-sun' : 'ti ti-moon';
}
function navigateTo(view) {
  document.querySelectorAll('.nav-item, .embed-tab').forEach(a => a.classList.toggle('active', a.dataset.view === view));
  document.querySelectorAll('.page-view').forEach(v => v.classList.remove('active'));
  document.getElementById('view' + view[0].toUpperCase() + view.slice(1)).classList.add('active');
  const labels = { roster: 'Roster', directory: 'Agent Directory', rules: 'Edit Rules' };
  document.getElementById('breadcrumb').innerHTML = `Dashboard &rsaquo; <strong>${labels[view] || view}</strong>`;
  if (view === 'directory') renderDirectory();
  if (view === 'rules') renderRules();
}
function closeModal(id) { document.getElementById(id).classList.remove('open'); }
function openModal(id) { document.getElementById(id).classList.add('open'); }
document.addEventListener('click', e => {
  if (e.target.classList.contains('modal-backdrop')) e.target.classList.remove('open');
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') document.querySelectorAll('.modal-backdrop.open').forEach(m => m.classList.remove('open'));
});

/* ─── Boot & data loading ────────────────────────────────────────────────── */
async function boot() {
  const theme = EMBEDDED ? (window.parent.document.documentElement.getAttribute('data-theme') || 'light')
    : (localStorage.getItem(LS_THEME) || 'light');
  document.documentElement.setAttribute('data-theme', theme);
  document.getElementById('themeIcon').className = theme === 'dark' ? 'ti ti-sun' : 'ti ti-moon';
  document.getElementById('loaderBar').style.width = '35%';

  try {
    const b = await api('/api/bootstrap');
    state.today = b.today;
    state.frozenFrom = b.frozenFrom;
    state.editableFrom = b.editableFrom;
    state.minBrowseDate = b.minBrowseDate;
    state.maxBrowseDate = b.maxBrowseDate;
    state.directory = b.directory;
    state.processes = b.processNames || processNames();
  } catch (err) {
    if (state.useApi) throw err; // never show sample or browser-only data as if it were real
    const w = windowInfo();
    state.today = w.today;
    state.frozenFrom = w.frozenFrom;
    state.editableFrom = w.editableFrom;
    state.minBrowseDate = w.minBrowseDate;
    state.maxBrowseDate = w.maxBrowseDate;
    const local = localStore();
    state.directory = local.directory;
    state.allRosters = local.rosters;
  }

  const wanted = new URLSearchParams(location.search).get('process');
  if (SELECTED.length && !processNames().length) throw new Error(`there is no roster for ${SELECTED.join(', ')}`);
  if (SELECTED.length > 1) state.currentProcess = ALL;
  else if (processNames().includes(wanted)) state.currentProcess = wanted;
  document.documentElement.classList.toggle('one-process', SELECTED.length === 1);
  processOptions();
  const dateInput = document.getElementById('rosterDate');
  dateInput.min = state.minBrowseDate;
  dateInput.max = state.maxBrowseDate;
  state.fromDate = monthStart(state.today); // 1st of the month to the selected date
  state.toDate = state.today;
  const fromEl = document.getElementById('filterFrom');
  const toEl = document.getElementById('filterTo');
  if (fromEl) { fromEl.min = state.minBrowseDate; fromEl.max = state.maxBrowseDate; fromEl.value = state.fromDate; }
  if (toEl) { toEl.min = state.minBrowseDate; toEl.max = state.maxBrowseDate; toEl.value = state.toDate; }
  document.getElementById('topbarPeriodInfo').innerHTML =
    !state.canEdit ? '<span class="tpi-label"><strong>View only</strong></span>' :
    `<span class="tpi-label">Frozen (IST): <strong>${state.frozenFrom}</strong> &rarr; <strong>${state.today}</strong> · Editable: <strong>${state.editableFrom}</strong> onwards</span>`;
  document.getElementById('loaderBar').style.width = '70%';

  state.currentDate = state.today;
  await refreshAll();
  document.getElementById('loaderBar').style.width = '100%';
  document.getElementById('preloader').classList.add('hide');
  setTimeout(() => {
    document.getElementById('preloader').style.display = 'none';
    document.getElementById('appShell').style.display = 'flex';
  }, 220);
}

function monthStart(d) { return d.slice(0, 8) + '01'; }
/* Date / To pickers: show the 1st of that month up to the picked date */
async function pickDate(date) {
  if (!isValidDate(date)) date = state.toDate;
  state.fromDate = monthStart(date);
  state.toDate = date;
  state.currentDate = date;
  document.getElementById('filterFrom').value = state.fromDate;
  document.getElementById('filterTo').value = state.toDate;
  await refreshAll();
}
async function applyDateRange() {
  const fromEl = document.getElementById('filterFrom');
  const toEl = document.getElementById('filterTo');
  let from = fromEl && fromEl.value ? fromEl.value : state.fromDate;
  let to = toEl && toEl.value ? toEl.value : state.toDate;
  if (!isValidDate(from)) from = state.fromDate;
  if (!isValidDate(to)) to = state.toDate;
  if (from > to) { const t = from; from = to; to = t; }
  state.fromDate = from;
  state.toDate = to;
  if (state.currentDate < from || state.currentDate > to) state.currentDate = to;
  if (fromEl) fromEl.value = from;
  if (toEl) toEl.value = to;
  await refreshAll();
}

async function refreshAll() {
  try {
    const from = state.fromDate || addDays(state.today, -30);
    const to = state.toDate || addDays(state.today, 90);
    const h = await api(`/api/roster?from=${from}&to=${to}`);
    state.autoFill = h.autoFill || null;
    state.allRosters = {};
    const dates = [...new Set((h.rows || []).map(r => r.date))].sort().reverse();
    for (const d of dates) {
      const r = await api(`/api/roster?date=${d}`);
      const byProc = {};
      for (const p of processNames()) {
        const list = (r.entries || []).filter(e => e.process === p);
        if (list.length) byProc[p] = list;
      }
      state.allRosters[d] = byProc;
    }
  } catch (err) {
    if (state.useApi) { toast(err.message, 'error'); return; }
    state.allRosters = localStore().rosters;
  }
  await loadDate(state.currentDate || state.editableFrom);
  renderProcessBar();
  renderDirectory();
  renderRules();
}
async function loadDate(date) {
  if (!isValidDate(date)) return;
  state.currentDate = date;
  document.getElementById('rosterDate').value = date;
  await loadCurrentProcess();
  renderProcessBar();
}
async function selectProcess(proc) {
  if (proc !== ALL && !state.processes.includes(proc)) return;
  state.currentProcess = proc;
  document.getElementById('selectProcess').value = proc;
  await loadCurrentProcess();
  renderProcessBar();
}
function byProcessThenAgent(x, y) {
  return x.process.localeCompare(y.process) || x.agentName.localeCompare(y.agentName);
}
async function loadCurrentProcess() {
  const date = state.currentDate;
  const proc = state.currentProcess;
  const lock = lockStatus(date);
  state.editable = lock.editable;
  state.lockReason = lock.reason;
  const all = proc === ALL;
  if (all && state.editable) {
    state.editable = false;
    state.lockReason = 'All Processes is view-only. Choose a process to add, edit or generate.';
  }
  try {
    const r = await api(`/api/roster?date=${date}${all ? '' : `&process=${encodeURIComponent(proc)}`}`);
    state.entries = r.entries || [];
  } catch (err) {
    state.entries = localEntries(date, all ? '' : proc).slice();
  }
  if (all) state.entries.sort(byProcessThenAgent);
  renderDateStrip();
  renderTable();
}

/* ─── Renderers ──────────────────────────────────────────────────────────── */
function renderDateStrip() {
  /* date strip removed */
}

function statusClass(entry) {
  if (entry.isLate || (entry.lateBy && toSec(entry.lateBy) > 0)) return 'late';
  const s = String(entry.status || '').toLowerCase().replace(/\s+/g, '-');
  return ['present', 'week-off', 'leave', 'training', 'absent'].includes(s) ? s : 'present';
}
function statusLabel(entry) {
  const late = entry.isLate || (entry.lateBy && toSec(entry.lateBy) > 0);
  if (late && entry.status === 'Present') return 'Present · Late';
  return entry.status || 'Present';
}

/* Dates shown as columns: the From-To range, plus the selected date if it is outside */
function gridDates() {
  const dates = [];
  for (let d = state.fromDate; d <= state.toDate; d = addDays(d, 1)) dates.push(d);
  if (!dates.includes(state.currentDate)) { dates.push(state.currentDate); dates.sort(); }
  return dates;
}
/* One row per agent, with that agent's entry for each date */
function gridData() {
  const proc = state.currentProcess === ALL ? '' : state.currentProcess;
  const dates = gridDates();
  const agents = new Map();
  const add = x => {
    const key = `${x.employeeCode}|${x.serviceId}`;
    if (!agents.has(key)) {
      agents.set(key, { employeeCode: x.employeeCode, serviceId: x.serviceId, agentName: x.agentName, process: x.process, days: {} });
    }
    return agents.get(key);
  };
  (state.directory.agents || []).filter(x => !proc || x.process === proc).forEach(add);
  for (const d of dates) {
    const list = d === state.currentDate ? state.entries : localEntries(d, proc);
    for (const e of list) add(e).days[d] = e;
  }
  return { dates, rows: [...agents.values()].sort(byProcessThenAgent) };
}
/* Per-agent totals over the dates shown. Available = rostered to work (status Present). */
const TOTALS = [['Total Available', 'Present'], ['Total Week Offs', 'Week Off'], ['Total Leaves', 'Leave']];
function agentTotals(row) {
  const list = Object.values(row.days);
  return TOTALS.map(([, status]) => list.filter(e => (e.status || 'Present') === status).length);
}
function shortTime(t) { return String(t || '').replace(/^(\d\d:\d\d):00$/, '$1'); }
function rosterText(e) {
  if (!e) return '';
  return e.status && e.status !== 'Present' ? e.status : `${shortTime(e.shiftStart)} - ${shortTime(e.shiftEnd)}`;
}
function dayHeading(d) {
  const f = opts => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...opts }).format(new Date(d + 'T00:00:00Z'));
  return `${f({ day: '2-digit', month: 'short' })}<span class="agent-sub">${d === state.today ? 'Today' : f({ weekday: 'short' })}</span>`;
}

function renderTable() {
  const { dates, rows } = gridData();
  const sel = d => d === state.currentDate ? ' selected-day' : '';
  document.getElementById('rosterTableHead').innerHTML = `<tr><th class="agent-col">Agent</th><th class="code-col">Code</th>${dates.map(d =>
    `<th class="day-col${sel(d)}" onclick="loadDate('${d}')" title="Select ${d}">${dayHeading(d)}</th>`).join('')}${TOTALS.map(([label], i) => `<th class="total-col t${i}">${label}</th>`).join('')}</tr>`;

  let lastProcess = '';
  document.getElementById('rosterTableBody').innerHTML = rows.map(r => {
    let group = '';
    if (state.currentProcess === ALL && r.process !== lastProcess) {
      lastProcess = r.process;
      group = `<tr class="group-row"><td class="agent-col">${esc(r.process)}</td><td colspan="${dates.length + 1 + TOTALS.length}"></td></tr>`;
    }
    return `${group}<tr class="agent-row"><td class="agent-col">${esc(r.agentName)}</td><td class="code-col time-val">${esc(r.employeeCode)}</td>${dates.map(d => {
      const e = r.days[d];
      if (state.currentProcess !== ALL && lockStatus(d).editable) return `<td class="day-col${sel(d)}">${shiftSelect(r, d, e)}</td>`;
      const off = e && e.status && e.status !== 'Present';
      const label = e
        ? (off ? `<span class="status-pill ${statusClass(e)}">${esc(e.status)}</span>` : esc(rosterText(e)))
        : '—';
      return e
        ? `<td class="day-col${sel(d)}"><button class="day-cell" onclick="openCell('${d}','${esc(r.employeeCode)}','${r.serviceId}')" title="View details - ${esc(r.agentName)}, ${d}">${label}</button></td>`
        : `<td class="day-col${sel(d)}"><span class="day-none">${label}</span></td>`;
    }).join('')}${agentTotals(r).map((n, i) => `<td class="total-col t${i}">${n}</td>`).join('')}</tr>`;
  }).join('') || `<tr><td colspan="${dates.length + 2 + TOTALS.length}">No agents in this process.</td></tr>`;

  document.getElementById('rosterTableFooter').innerHTML =
    `<strong>${rows.length}</strong> ${esc(state.currentProcess)} agents, <strong>${dates[0]}</strong> to <strong>${dates[dates.length - 1]}</strong>. Selected date: <strong>${state.currentDate}</strong>. Click a roster to see full details.${autoFillText()}`;
}
/* Future dates: a dropdown in the cell changes that one person's shift on that one date */
const QUICK_SHIFTS = []; // 9-hour shifts starting every half hour, 07:00 to 13:00
for (let t = 7 * 3600; t <= 13 * 3600; t += 1800) QUICK_SHIFTS.push({ start: fmtSec(t), end: fmtSec(t + 9 * 3600) });
QUICK_SHIFTS.push(LATE_SHIFT);
function shiftSelect(r, date, e) {
  const same = (a, b) => a.start === b.start && a.end === b.end;
  const own = shiftOptionsFor(r.serviceId);
  const others = QUICK_SHIFTS.filter(q => !own.some(o => same(o, q)));
  let current = '';
  if (e) current = !e.status || e.status === 'Present' ? `S|${e.shiftStart}|${e.shiftEnd}` : `T|${e.status}`;
  const values = [...own, ...others].map(o => `S|${o.start}|${o.end}`).concat('T|Week Off', 'T|Leave');
  const opt = (value, label) => `<option value="${esc(value)}"${value === current ? ' selected' : ''}>${esc(label)}</option>`;
  const time = o => opt(`S|${o.start}|${o.end}`, `${shortTime(o.start)} - ${shortTime(o.end)}`);
  const known = values.includes(current);
  const cls = !e ? 'empty' : (current.startsWith('T|') ? 'off' : '');
  return `<select class="day-select ${cls}" data-cell="${date}|${esc(r.employeeCode)}|${r.serviceId}" onchange="onShiftPick(this)"
    aria-label="Shift for ${esc(r.agentName)} on ${date}" title="Change shift - ${esc(r.agentName)}, ${date}">
    ${known ? '' : `<option value="" selected>${e ? esc(rosterText(e)) : '+'}</option>`}
    <optgroup label="${esc(r.process)} shifts">${own.map(time).join('')}</optgroup>
    <optgroup label="Not working">${opt('T|Week Off', 'Week Off')}${opt('T|Leave', 'Leave')}</optgroup>
    <optgroup label="Other shifts">${others.map(time).join('')}</optgroup>
    <optgroup label="More">${opt('more', e ? 'Details, edit or delete...' : 'Type a custom time...')}</optgroup></select>`;
}
function monthEnd(d) { return new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0)).toISOString().slice(0, 10); }
/* Saves a shift for these agents on `date` and carries it to their next dates, up to the end
   of the month (or the last date shown, if later). Returns the last date that was changed. */
async function saveShiftForward(date, agents, payload) {
  const proc = agents[0].process;
  const until = [monthEnd(date), state.toDate].sort()[1];
  let days = {};
  if (state.useApi && !state.apiDown) {
    try {
      days = (await api('/api/roster/shift', { method: 'POST', body: JSON.stringify({
        date, until, process: proc, entries: agents.map(t => ({ ...payload, employeeCode: t.employeeCode, serviceId: t.serviceId }))
      }) })).days;
    } catch (err) {
      if (err.message === 'Roster entry not found') throw new Error('Not saved: the app needs a restart. Close "MIS Roster Server", then open start.bat.');
      throw err;
    }
    for (const [d, list] of Object.entries(days)) setLocalEntries(d, proc, list);
  } else {
    const sundayOff = (state.directory.processes.find(p => p.process_name === proc) || {}).daysPattern === 'Mon to Sat';
    for (const t of agents) {
      const find = d => localEntries(d, proc).find(x => x.employeeCode === t.employeeCode && x.serviceId === t.serviceId);
      const put = (d, data, prev) => {
        const built = localEntry(t, { ...data, date: d }, prev && prev.id);
        setLocalEntries(d, proc, localEntries(d, proc).filter(x => x !== prev).concat(built).sort(byProcessThenAgent));
        days[d] = true;
      };
      const old = find(date);
      const plan = planCarry({ date, until, start: payload.shiftStart, end: payload.shiftEnd, old, getEntry: find, sundayOff });
      put(date, payload, old);
      const shift = { shiftName: payload.shiftName, shiftStart: payload.shiftStart, shiftEnd: payload.shiftEnd };
      for (const step of plan) {
        const prev = find(step.date);
        put(step.date, { ...(prev || { ...payload, actualLogin: null, actualLogout: null, remarks: '' }), ...shift, status: step.status }, prev);
      }
    }
    localSave(state.allRosters);
  }
  if (days[state.currentDate] && state.currentProcess === proc) state.entries = localEntries(state.currentDate, proc).slice();
  return Object.keys(days).sort().pop() || date;
}
let shiftSaves = Promise.resolve(); // one save at a time, in the order picked
function onShiftPick(sel) {
  const [date, code, sid] = sel.dataset.cell.split('|');
  const value = sel.value;
  if (value === 'more') { renderTable(); openCell(date, code, sid); return shiftSaves; }
  sel.disabled = true;
  shiftSaves = shiftSaves.then(() => saveShiftPick(date, code, sid, value));
  return shiftSaves;
}
async function saveShiftPick(date, code, sid, value) {
  const a = (state.directory.agents || []).find(x => x.employeeCode === code && String(x.serviceId) === sid);
  try {
    if (!a) throw new Error('This agent is no longer in the directory.');
    const lock = lockStatus(date);
    if (!lock.editable) throw new Error(lock.reason);
    const old = localEntries(date, a.process).find(x => x.employeeCode === code && x.serviceId === a.serviceId);
    const [kind, one, two] = value.split('|');
    const usual = shiftOptionsFor(a.serviceId)[0];
    const start = kind === 'S' ? one : (old ? old.shiftStart : usual.start);
    const end = kind === 'S' ? two : (old ? old.shiftEnd : usual.end);
    const named = shiftOptionsFor(a.serviceId).find(o => o.start === start && o.end === end);
    const payload = {
      date, process: a.process, employeeCode: code, serviceId: a.serviceId,
      shiftName: named ? named.name : 'Custom Shift', shiftStart: start, shiftEnd: end,
      breakDuration: old ? old.breakDuration : '00:30:00', status: kind === 'S' ? 'Present' : one,
      actualLogin: old ? old.actualLogin : null, actualLogout: old ? old.actualLogout : null,
      remarks: old ? old.remarks : ''
    };
    if (kind === 'S') { // a working shift continues on the next dates
      const last = await saveShiftForward(date, [a], payload);
      toast(`${a.agentName}: ${shortTime(start)} - ${shortTime(end)} saved for ${date}${last > date ? ` and carried forward to ${last}` : ''}.`, 'success');
      return;
    }
    let list;
    if (state.useApi && !state.apiDown) {
      const res = old
        ? await api(`/api/roster/${encodeURIComponent(old.id)}`, { method: 'PUT', body: JSON.stringify(payload) })
        : await api('/api/roster', { method: 'POST', body: JSON.stringify({ date, process: a.process, entry: payload }) });
      list = res.entries || localEntries(date, a.process).map(x => x.id === old.id ? res.entry : x);
      setLocalEntries(date, a.process, list);
    } else {
      list = localEntries(date, a.process).filter(x => x !== old).concat(localEntry(a, payload, old && old.id));
      list.sort((x, y) => x.agentName.localeCompare(y.agentName));
      setLocalEntries(date, a.process, list);
      localSave(state.allRosters);
    }
    if (date === state.currentDate && state.currentProcess === a.process) state.entries = list.slice();
    toast(`${a.agentName}, ${date}: ${one} saved.`, 'success');
  } catch (err) {
    toast(err.message === 'API_UNAVAILABLE' ? 'Server unavailable. The shift was not saved.' : err.message, 'error');
  } finally {
    renderTable(); // also puts the old value back if the save failed
    const again = [...document.querySelectorAll('.day-select')].find(x => x.dataset.cell === `${date}|${code}|${sid}`);
    if (again && document.activeElement === document.body) again.focus({ preventScroll: true });
  }
}
function autoFillText() {
  const f = state.autoFill;
  if (!f || f.ok == null) return '';
  return f.ok ? ` Attendance filled automatically up to <strong>${esc(f.filledTo || '-')}</strong>.`
    : ` <strong>Automatic attendance fill failed:</strong> ${esc(f.message)}.`;
}
async function openCell(date, code, sid) {
  if (date !== state.currentDate) await loadDate(date);
  const e = state.entries.find(x => x.employeeCode === code && String(x.serviceId) === sid);
  if (e) { showDetail(e.id); return; }
  if (!state.editable) { toast(state.lockReason, 'error'); return; }
  openEntryModal(null, date);
  document.getElementById('fAgent').value = `${code}|${sid}`;
  onAgentSelect();
}

function renderDirectory() {
  const dir = state.directory;
  const src = document.getElementById('directorySource');
  if (src) {
    const live = dir.source === 'mysql';
    src.innerHTML = `<span class="status-pill ${live ? 'present' : 'late'}"><i class="ti ${live ? 'ti-database' : 'ti-file'}"></i> ${live ? 'Live MIS MySQL' : 'File fallback'}</span>`;
  }
  document.getElementById('directoryBody').innerHTML = (dir.agents || []).map(a => `
    <tr>
      <td>${esc(a.agentName)}${a.custom ? ` <span class="status-pill editable">Added here</span> <button class="btn btn-secondary btn-sm" onclick="removeAgent('${esc(a.employeeCode)}','${a.serviceId}')" title="Remove this agent"><i class="ti ti-trash"></i></button>` : ''}</td>
      <td class="time-val">${esc(a.employeeCode)}</td>
      <td class="time-val">${esc(a.sip || '—')}</td>
      <td>${esc(a.process)}</td>
      <td class="num time-val">${esc(a.defaultShiftStart)}</td>
      <td class="num time-val">${esc(a.defaultShiftEnd)}</td>
      <td class="num time-val">${fmtSec((toSec(a.defaultShiftEnd) || 0) - (toSec(a.defaultShiftStart) || 0))}</td>
    </tr>`).join('');
}
function renderRules() {
  document.getElementById('rulesBody').innerHTML = `
    <p style="font-weight:700;margin-bottom:8px;">Roster Freeze Policy (IST)</p>
    <ul style="padding-left:20px;margin-bottom:14px;">
      <li><strong>Today and the last ${FREEZE_DAYS} days are frozen</strong> (${state.frozenFrom} to ${state.today}) — they can be viewed &amp; exported, but cannot be created, edited or deleted.</li>
      <li><strong>Future dates are editable</strong> (${state.editableFrom} onwards) — create, edit, delete or generate full rosters ahead of time.</li>
      <li>The lock is enforced in both the UI and the server API, so direct requests for frozen dates are rejected.</li>
      <li><strong>Every process has its own roster</strong> with the same format, stored separately by <strong>date + process</strong>. Switch processes using the dropdown at the top; an agent can only be saved to their own process roster.</li>
      <li><strong>SIP, Process and Shift are backend-owned:</strong> resolved by the server from the MIS database (<code>essl_agent_mapping</code> + <code>process_shift_schedule</code>) — client-supplied values are ignored. Shift timings can be any start and end time; times that do not match a process shift are saved as Custom Shift.</li>
      <li>All shift start, end, duration, break, login, logout and late-by values are stored and displayed to the second (<strong>HH:MM:SS</strong>).</li>
      <li>Late calculation follows the existing MIS attendance pipeline: <strong>max(0, actual login − roster start − 60s grace)</strong>.</li>
    </ul>
    <div class="modal-note" style="margin:0;"><i class="ti ti-database"></i>
      Backend directory: <strong>${state.directory.source === 'mysql' ? 'live MIS MySQL' : 'data/agents.json fallback'}</strong> ·
      Roster storage: <strong>${state.useApi && !state.apiDown ? 'MIS MySQL, table <code>roster</code>' : 'browser localStorage (offline mode)'}</strong> ·
      Timezone: <strong>${TZ}</strong>.</div>`;
}

/* ─── Entry modal ────────────────────────────────────────────────────────── */
function fillAgentSelect(selectedCode, selectedSid) {
  const sel = document.getElementById('fAgent');
  const agents = (state.directory.agents || [])
    .filter(a => state.currentProcess === ALL || a.process === state.currentProcess)
    .sort(byProcessThenAgent);
  // "*|serviceId" = every agent of that process (Add only)
  const groups = selectedCode != null ? [] : (state.directory.processes || [])
    .map(p => ({ p, n: agents.filter(a => a.serviceId === p.service_id).length })).filter(g => g.n);
  sel.innerHTML = groups.map(({ p, n }) =>
    `<option value="*|${p.service_id}">All ${esc(p.process_name)} agents (${n})</option>`).join('') + agents.map(a =>
    `<option value="${esc(a.employeeCode)}|${a.serviceId}">${state.currentProcess === ALL ? `${esc(a.process)} - ` : ''}${esc(a.agentName)} (${esc(a.employeeCode)})</option>`).join('');
  if (selectedCode != null) sel.value = `${selectedCode}|${selectedSid}`;
}
function shiftOptionsFor(sid) {
  const map = state.directory.shiftsByProcess || {};
  if (map[String(sid)] && map[String(sid)].length) return map[String(sid)];
  const proc = (state.directory.processes || []).find(p => p.service_id === Number(sid));
  return [{ name: 'General Shift', start: proc ? proc.shiftStart : '09:00:00', end: proc ? proc.shiftEnd : '18:00:00' }];
}
/* Add works from any view: a locked selected date falls back to the first editable date */
function openEntryModal(entryId, date) {
  if (!state.canEdit) { toast(VIEW_ONLY, 'error'); return; }
  if (entryId && !state.editable) { toast(state.lockReason, 'error'); return; }
  const entry = entryId ? state.entries.find(x => x.id === entryId) : null;
  document.getElementById('entryModalTitle').textContent =
    `${entry ? 'Edit' : 'Add'} ${state.currentProcess === ALL ? '' : state.currentProcess + ' '}Roster Entry`;
  document.getElementById('fId').value = entry ? entry.id : '';
  const dateEl = document.getElementById('fDate');
  dateEl.min = state.editableFrom;
  dateEl.max = state.maxBrowseDate;
  dateEl.value = entry ? entry.date : (date || (lockStatus(state.currentDate).editable ? state.currentDate : state.editableFrom));
  document.getElementById('fCarry').checked = true;
  toggleNewAgent(false);
  document.getElementById('btnNewAgent').style.display = entry ? 'none' : '';
  dateEl.disabled = !!entry; // an entry keeps its date and agent
  document.getElementById('fAgent').disabled = !!entry;
  fillAgentSelect(entry ? entry.employeeCode : null, entry ? entry.serviceId : null);
  onAgentSelect(); // backend-owned SIP, process, shift options
  if (entry) {
    const opts = shiftOptionsFor(entry.serviceId);
    const exact = opts.find(o => o.start === entry.shiftStart && o.end === entry.shiftEnd);
    const sel = document.getElementById('fShiftOption');
    document.getElementById('fShiftOption').value = exact ? `${exact.name}|${exact.start}|${exact.end}` : CUSTOM_SHIFT;
    document.getElementById('fStart').value = entry.shiftStart;
    document.getElementById('fEnd').value = entry.shiftEnd;
    onShiftTimeInput();
  }
  document.getElementById('fBreak').value = entry ? (entry.breakDuration || '00:30:00') : '00:30:00';
  document.getElementById('fStatus').value = entry ? entry.status : 'Present';
  document.getElementById('fActualLogin').value = entry ? (entry.actualLogin || '') : '';
  document.getElementById('fActualLogout').value = entry ? (entry.actualLogout || '') : '';
  document.getElementById('fRemarks').value = entry ? (entry.remarks || '') : '';
  updateLiveDuration();
  openModal('entryModal');
}
/* Add an agent who is not in the MIS directory */
function toggleNewAgent(show) {
  document.getElementById('newAgentPanel').style.display = show ? '' : 'none';
  if (!show) return;
  for (const id of ['naName', 'naCode', 'naSip']) document.getElementById(id).value = '';
  const sel = document.getElementById('naProcess');
  sel.innerHTML = state.processes.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('');
  if (state.currentProcess !== ALL) sel.value = state.currentProcess;
  document.getElementById('naName').focus();
}
async function saveNewAgent() {
  const val = id => document.getElementById(id).value.trim();
  const btn = document.getElementById('btnSaveAgent');
  if (btn.disabled) return;
  if (!state.useApi || state.apiDown) { toast('Agents can only be added while the server is running.', 'error'); return; }
  btn.disabled = true;
  try {
    const process = val('naProcess');
    const res = await api('/api/agents', { method: 'POST', body: JSON.stringify({
      agentName: val('naName'), employeeCode: val('naCode'), sip: val('naSip'), process
    }) });
    state.directory = res.directory;
    if (state.currentProcess !== ALL && state.currentProcess !== process) await selectProcess(process);
    renderProcessBar(); renderTable(); renderDirectory();
    document.getElementById('entryModalTitle').textContent = `Add ${state.currentProcess === ALL ? '' : state.currentProcess + ' '}Roster Entry`;
    fillAgentSelect();
    document.getElementById('fAgent').value = `${res.agent.employeeCode}|${res.agent.serviceId}`;
    onAgentSelect();
    toggleNewAgent(false);
    toast(`${res.agent.agentName} added to ${process}. Now choose the shift and save the roster.`, 'success');
  } catch (err) {
    toast(err.message === 'Unknown API endpoint' ? 'The app needs a restart before agents can be added.' : err.message, 'error');
  } finally {
    btn.disabled = false;
  }
}
async function removeAgent(code, sid) {
  const a = state.directory.agents.find(x => x.employeeCode === code && String(x.serviceId) === sid);
  if (!a || !confirm(`Remove ${a.agentName} (${code}) from ${a.process}? Their future rosters will be deleted. Past rosters are kept.`)) return;
  try {
    const res = await api(`/api/agents?employeeCode=${encodeURIComponent(code)}&serviceId=${sid}`, { method: 'DELETE' });
    state.directory = res.directory;
    await refreshAll();
    toast(`${a.agentName} removed.`, 'success');
  } catch (err) { toast(err.message, 'error'); }
}
function onAgentSelect() {
  const val = document.getElementById('fAgent').value;
  const [code, sid] = val.split('|');
  const a = (state.directory.agents || []).find(x => x.employeeCode === code && String(x.serviceId) === sid);
  const proc = (state.directory.processes || []).find(p => p.service_id === Number(sid));
  const bulk = code === '*';
  document.getElementById('fSip').value = bulk ? 'Each agent\'s own SIP' : (a && a.sip != null ? a.sip : '—');
  for (const f of ['fActualLogin', 'fActualLogout']) { // actual times belong to one person
    const el = document.getElementById(f);
    el.disabled = bulk;
    if (bulk) el.value = '';
  }
  document.getElementById('fProcess').value = a ? a.process : (proc ? proc.process_name : '');
  document.getElementById('fShiftWindow').value = proc ? `${proc.shiftStart} – ${proc.shiftEnd}` : '—';
  const opts = shiftOptionsFor(sid);
  document.getElementById('fShiftOption').innerHTML = opts.map(o =>
    `<option value="${esc(o.name)}|${o.start}|${o.end}">${esc(o.name)} (${o.start} – ${o.end})</option>`).join('') + `<option value="Custom Shift|${LATE_SHIFT.start}|${LATE_SHIFT.end}">Late Shift (${LATE_SHIFT.start} – ${LATE_SHIFT.end})</option>`
    + `<option value="${CUSTOM_SHIFT}">Custom Shift (type your own times)</option>`;
  onShiftOptionSelect();
}
function onShiftOptionSelect() {
  const value = document.getElementById('fShiftOption').value;
  const [name, start, end] = value.split('|');
  document.getElementById('fShiftName').value = name;
  if (value === CUSTOM_SHIFT) { // keep the current times and let the user type new ones
    const el = document.getElementById('fStart');
    el.focus();
    el.select();
  } else {
    document.getElementById('fStart').value = start;
    document.getElementById('fEnd').value = end;
  }
  updateLiveDuration();
}
/* Typing a time picks the matching process shift, or Custom Shift */
function onShiftTimeInput() {
  const sel = document.getElementById('fShiftOption');
  const times = `|${inputTimeSafe(document.getElementById('fStart').value)}|${inputTimeSafe(document.getElementById('fEnd').value)}`;
  const match = [...sel.options].find(o => o.value !== CUSTOM_SHIFT && o.value.endsWith(times));
  sel.value = match ? match.value : CUSTOM_SHIFT;
  document.getElementById('fShiftName').value = sel.value.split('|')[0];
  updateLiveDuration();
}
function updateLiveDuration() {
  const s = toSec(inputTimeSafe(document.getElementById('fStart').value));
  const e = toSec(inputTimeSafe(document.getElementById('fEnd').value));
  document.getElementById('liveDuration').textContent = (s != null && e != null && e > s) ? fmtSec(e - s) : '—';
}
function inputTimeSafe(v) {
  try { return inputTime(v); } catch (e) { return ''; }
}

/* Offline mode only: the server builds entries itself */
function localEntry(agent, payload, id) {
  const lateSec = payload.status === 'Present' && payload.actualLogin
    ? Math.max(0, toSec(payload.actualLogin) - toSec(payload.shiftStart) - 60) : 0;
  return {
    ...payload, id: id || `${payload.date}|${agent.employeeCode}-${agent.serviceId}`,
    employeeCode: agent.employeeCode, serviceId: agent.serviceId,
    agentName: agent.agentName, process: agent.process, sip: agent.sip,
    duration: fmtSec(toSec(payload.shiftEnd) - toSec(payload.shiftStart)),
    lateBy: fmtSec(lateSec), isLate: lateSec > 0,
    updatedAt: new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date()).replace('T', ' ')
  };
}
async function saveEntry() {
  const id = document.getElementById('fId').value;
  const date = document.getElementById('fDate').value;
  if (!isValidDate(date)) { toast('Select a roster date.', 'error'); return; }
  const lock = lockStatus(date);
  if (!lock.editable) { toast(lock.reason, 'error'); return; }
  const [employeeCode, sid] = document.getElementById('fAgent').value.split('|');
  const targets = (state.directory.agents || []).filter(t => String(t.serviceId) === sid && (employeeCode === '*' || t.employeeCode === employeeCode));
  if (!targets.length) { toast('Select an agent from the directory.', 'error'); return; }
  const a = targets[0];
  const proc = a.process;
  let payload;
  try {
    payload = {
      date,
      process: proc,
      employeeCode: a.employeeCode,
      serviceId: a.serviceId,
      shiftName: document.getElementById('fShiftName').value.trim() || 'General Shift',
      shiftStart: inputTime(document.getElementById('fStart').value),
      shiftEnd: inputTime(document.getElementById('fEnd').value),
      breakDuration: inputTime(document.getElementById('fBreak').value) || '00:00:00',
      status: document.getElementById('fStatus').value,
      actualLogin: inputTime(document.getElementById('fActualLogin').value) || null,
      actualLogout: inputTime(document.getElementById('fActualLogout').value) || null,
      remarks: document.getElementById('fRemarks').value.trim()
    };
  } catch (err) { toast(err.message, 'error'); return; }
  if (toSec(payload.shiftEnd) <= toSec(payload.shiftStart)) {
    toast('Shift end must be after shift start.', 'error'); return;
  }
  if (id) payload.id = id;

  const btn = document.getElementById('btnSaveEntry');
  if (btn.disabled) return; // a save is already running
  btn.disabled = true;
  let adding = targets;
  try {
    const useServer = state.useApi && !state.apiDown;
    if (!id) { // Add never overwrites a roster that already exists
      const day = useServer
        ? (await api(`/api/roster?date=${date}&process=${encodeURIComponent(proc)}`)).entries || []
        : localEntries(date, proc);
      adding = targets.filter(t => !day.some(x => x.employeeCode === t.employeeCode && x.serviceId === t.serviceId));
      if (!adding.length) {
        toast(`${targets.length > 1 ? `All ${proc} agents already have` : `${a.agentName} already has`} a roster on ${date}. Click it in the table to edit.`, 'error');
        return;
      }
    }
    const carry = payload.status === 'Present' && document.getElementById('fCarry').checked;
    let last = date;
    if (carry) {
      last = await saveShiftForward(date, adding, payload);
    } else if (useServer) {
      const res = id
        ? await api(`/api/roster/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) })
        : await api('/api/roster', { method: 'POST', body: JSON.stringify({
            date, process: proc, entries: adding.map(t => ({ ...payload, employeeCode: t.employeeCode, serviceId: t.serviceId }))
          }) });
      setLocalEntries(date, proc, res.entries || localEntries(date, proc).map(x => x.id === id ? res.entry : x));
    } else {
      const list = localEntries(date, proc).slice();
      for (const t of adding) {
        const built = localEntry(t, payload, id);
        const idx = list.findIndex(x => x.id === built.id);
        if (idx >= 0) list[idx] = built; else list.push(built);
      }
      list.sort((x, y) => x.agentName.localeCompare(y.agentName));
      setLocalEntries(date, proc, list);
      localSave(state.allRosters);
    }
    closeModal('entryModal');
    const skipped = targets.length - adding.length;
    toast(targets.length > 1
      ? `${proc}, ${date}${last > date ? ` to ${last}` : ''}: roster added for ${adding.length} agents${skipped ? `, ${skipped} skipped (already had one)` : ''}.`
      : `${a.agentName}, ${date}${last > date ? ` to ${last}` : ''}: ${id ? 'roster entry updated.' : 'new roster entry added.'}`, 'success');
    // show the saved roster, moving the date range if it is outside
    if (date >= state.fromDate && date <= state.toDate) await loadDate(date);
    else await pickDate(date);
  } catch (err) {
    toast(err.message === 'API_UNAVAILABLE' ? 'Server unavailable.' : err.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

async function deleteEntry(id) {
  if (!state.editable) { toast(state.lockReason, 'error'); return; }
  const e = state.entries.find(x => x.id === id);
  if (!e || !confirm(`Remove ${e.agentName} from the ${state.currentProcess} roster for ${state.currentDate}?`)) return;
  try {
    if (state.useApi && !state.apiDown) {
      await api(`/api/roster/${encodeURIComponent(id)}?date=${state.currentDate}&process=${encodeURIComponent(state.currentProcess)}`, { method: 'DELETE' });
      state.entries = state.entries.filter(x => x.id !== id);
      setLocalEntries(state.currentDate, state.currentProcess, state.entries.slice());
    } else {
      state.entries = state.entries.filter(x => x.id !== id);
      setLocalEntries(state.currentDate, state.currentProcess, state.entries.slice());
      localSave(state.allRosters);
    }
    toast(`${state.currentProcess}: roster entry removed.`, 'success');
    renderTable(); renderProcessBar();
  } catch (err) { toast(err.message, 'error'); }
}

function showDetail(id) {
  const e = state.entries.find(x => x.id === id);
  if (!e) return;
  state.selectedEntryId = id;
  document.getElementById('detailModalTitle').textContent = `${e.agentName} — ${prettyDate(e.date)}`;
  const fields = [
    ['Roster Date', e.date, false], ['Status', statusLabel(e), false], ['Process', e.process, false],
    ['Employee Code', e.employeeCode, true], ['SIP', e.sip || '—', true], ['Shift Name', e.shiftName || 'General Shift', false],
    ['Roster Start', e.shiftStart, true], ['Roster End', e.shiftEnd, true], ['Shift Duration', e.duration || fmtSec((toSec(e.shiftEnd) || 0) - (toSec(e.shiftStart) || 0)), true],
    ['Break Duration', e.breakDuration || '00:00:00', true], ['Actual Login', e.actualLogin || '—', true], ['Actual Logout', e.actualLogout || '—', true],
    ['Late By', (e.isLate || (e.lateBy && toSec(e.lateBy) > 0)) ? e.lateBy : '00:00:00', true],
    ['Edit Window', lockStatus(e.date).editable ? 'Editable (future date)' : 'Locked (today / last 2 days / past)', false],
    ['Remarks', e.remarks || '—', false], ['Last Updated', e.updatedAt || '—', true], ['Entry ID', e.id, true]
  ];
  document.getElementById('detailGrid').innerHTML = fields.map(([l, v, mono]) =>
    `<div class="detail-item"><div class="l">${esc(l)}</div><div class="v ${mono ? 'mono' : ''}">${esc(v)}</div></div>`).join('');
  document.getElementById('detailEditBtn').disabled = !state.editable;
  document.getElementById('detailDeleteBtn').disabled = !state.editable;
  openModal('detailModal');
}
function deleteFromDetail() {
  closeModal('detailModal');
  if (state.selectedEntryId) deleteEntry(state.selectedEntryId);
}
function editFromDetail() {
  const id = state.selectedEntryId;
  closeModal('detailModal');
  if (id) openEntryModal(id);
}

/* ─── Generate full roster ───────────────────────────────────────────────── */
function openGenerateModal() {
  if (!state.editable) { toast(state.lockReason, 'error'); return; }
  const count = (state.directory.agents || []).filter(a => a.process === state.currentProcess).length;
  document.getElementById('genProcessLabel').textContent = state.currentProcess;
  document.getElementById('genProcessLabel2').textContent = state.currentProcess;
  document.getElementById('genDateLabel').textContent = prettyDate(state.currentDate);
  document.getElementById('genCount').textContent = count;
  document.getElementById('genOverwrite').checked = false;
  openModal('generateModal');
}
async function generateFullRoster() {
  if (!state.editable) { toast(state.lockReason, 'error'); return; }
  const overwrite = document.getElementById('genOverwrite').checked;
  if (state.entries.length && !overwrite) {
    toast(`A ${state.currentProcess} roster already exists for this date — tick "Replace existing roster" to regenerate.`, 'error');
    return;
  }
  try {
    if (state.useApi && !state.apiDown) {
      const res = await api('/api/roster/generate', {
        method: 'POST', body: JSON.stringify({ date: state.currentDate, process: state.currentProcess, overwrite })
      });
      state.entries = res.entries;
      setLocalEntries(state.currentDate, state.currentProcess, state.entries.slice());
    } else {
      const agents = (state.directory.agents || []).filter(a => a.process === state.currentProcess);
      state.entries = agents.map((a, i) => {
        const opts = shiftOptionsFor(a.serviceId);
        const shift = opts[i % opts.length];
        const start = toSec(shift.start);
        const end = toSec(shift.end);
        return {
          id: `${state.currentDate}|${a.employeeCode}-${a.serviceId}`,
          date: state.currentDate, employeeCode: a.employeeCode, agentName: a.agentName,
          process: a.process, serviceId: a.serviceId, sip: a.sip, shiftName: shift.name,
          shiftStart: shift.start, shiftEnd: shift.end,
          duration: fmtSec(end - start), breakDuration: '00:30:00', status: 'Present',
          actualLogin: null, actualLogout: null, lateBy: '00:00:00', isLate: false, remarks: '',
          updatedAt: new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date()).replace('T', ' ')
        };
      }).sort((x, y) => x.agentName.localeCompare(y.agentName));
      setLocalEntries(state.currentDate, state.currentProcess, state.entries);
      localSave(state.allRosters);
    }
    closeModal('generateModal');
    toast(`Generated ${state.currentProcess} roster for ${state.currentDate} (${state.entries.length} agents).`, 'success');
    renderTable(); renderProcessBar();
  } catch (err) { toast(err.message, 'error'); }
}

/* ─── CSV export ─────────────────────────────────────────────────────────── */
function exportCsv() { // the date-wise table as shown
  const { dates, rows } = gridData();
  const all = state.currentProcess === ALL;
  const head = [...(all ? ['Process'] : []), 'Agent Name', 'Employee Code', ...dates, ...TOTALS.map(t => t[0])];
  const body = rows.map(r => [...(all ? [r.process] : []), r.agentName, r.employeeCode, ...dates.map(d => rosterText(r.days[d])), ...agentTotals(r)]);
  saveCsv([head, ...body], `mis_roster_${state.currentProcess.replace(/[^A-Za-z0-9]+/g, '_')}_${dates[0]}_to_${dates[dates.length - 1]}.csv`);
}
/* Every process roster for every date in the From-To range, in one file */
function exportAllRosters() {
  const rows = Object.keys(state.allRosters)
    .filter(d => d >= state.fromDate && d <= state.toDate).sort()
    .flatMap(d => localEntries(d, '').slice().sort(byProcessThenAgent));
  if (!rows.length) { toast('No rosters found between the From and To dates.', 'error'); return; }
  downloadCsv(rows, `mis_roster_ALL_${state.fromDate}_to_${state.toDate}.csv`);
}
function downloadCsv(entries, filename) {
  const cols = ['date','agentName','employeeCode','sip','process','shiftName','shiftStart','shiftEnd','duration','breakDuration','status','actualLogin','actualLogout','lateBy','remarks'];
  const headers = ['Date','Agent Name','Employee Code','SIP','Process','Shift','Roster Start (HH:MM:SS)','Roster End (HH:MM:SS)','Duration (HH:MM:SS)','Break (HH:MM:SS)','Status','Actual Login (HH:MM:SS)','Actual Logout (HH:MM:SS)','Late By (HH:MM:SS)','Remarks'];
  saveCsv([headers, ...entries.map(e => cols.map(c => e[c]))], filename);
}
function saveCsv(rows, filename) {
  const csv = rows.map(r => r.map(v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
  toast('Roster exported as CSV.', 'success');
}

function dashboardLink(a) {
  a.href = state.currentProcess === ALL ? '../index.html' : `../process.html?process=${encodeURIComponent(state.currentProcess)}`;
}
if (IN_DASHBOARD) document.getElementById('navDashboard').style.display = '';

/* ─── Start ──────────────────────────────────────────────────────────────── */
boot().catch(err => {
  console.error(err);
  document.getElementById('loaderText').textContent = 'Failed to initialize — ' + err.message;
});


