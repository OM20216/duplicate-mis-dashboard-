/* ══════════════════════════════════════════════════
   DATA LAYER — Fetch, Aggregate, Transform
   Supports all 29 columns from source data
   ══════════════════════════════════════════════════ */

const WEBHOOK_BASE = (window.WEBHOOK_BASE || "https://automation.openmindhelpline.com/webhook/").replace(/\/?$/, "/");
const API_URL = WEBHOOK_BASE + "mis-dashboard";

let allRows = [];
let processList = [];

// "Facility" is a combined pseudo-process (not a real "Process Name" value in
// the source data) that rolls up Infres, VMM, and Nihon together, agent-wise.
const FACILITY_PROCESSES = ['Infres', 'VMM', 'Nihon'];
function matchesProcess(row, processName) {
  if (!processName) return true;
  if (processName === 'Facility') return FACILITY_PROCESSES.includes(row["Process Name"]);
  return row["Process Name"] === processName;
}

// Compute safe default date range (handles 1st-of-month edge case)
function computeDefaultRange() {
  const now = new Date();
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  // If yesterday is in the same month, show 1st→yesterday
  // If yesterday is prev month (today is 1st), show prev month
  let from, to;
  if (now.getDate() === 1) {
    // Show previous full month
    const pm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const ld = new Date(now.getFullYear(), now.getMonth(), 0).getDate();
    from = `${pm.getFullYear()}-${String(pm.getMonth()+1).padStart(2,'0')}-01`;
    to = `${pm.getFullYear()}-${String(pm.getMonth()+1).padStart(2,'0')}-${String(ld).padStart(2,'0')}`;
  } else {
    from = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-01`;
    to = `${y.getFullYear()}-${String(y.getMonth()+1).padStart(2,'0')}-${String(y.getDate()).padStart(2,'0')}`;
  }
  return { from, to };
}

const STORAGE_KEY = 'mis_dashboard_state';

function saveState() {
  try {
    const keep = { ...currentState };
    // Don't persist dateFrom/dateTo — always compute fresh on load. Don't persist
    // reportPeriod either — every visit should default to the Daily/yesterday
    // view, not silently reopen on whatever tab (e.g. Monthly) was last clicked
    // in a previous session.
    delete keep.dateFrom;
    delete keep.dateTo;
    delete keep.reportPeriod;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(keep));
  } catch (_) {}
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved.role) currentState.role = saved.role;
    if (saved.userProcess !== undefined) currentState.userProcess = saved.userProcess;
    if (saved.selectedProcess !== undefined) currentState.selectedProcess = saved.selectedProcess;
    if (saved.theme) currentState.theme = saved.theme;
  } catch (_) {}
}

let currentState = {
  selectedProcess: '',
  // Empty on purpose -- the default view is Daily (below), which resolves its
  // own date fresh each render (see getPeriodDateRange). Seeding these with the
  // Monthly-style 1st-of-month default here made the very first render treat
  // that leftover date as if the user had manually picked it as a single day.
  dateFrom: '',
  dateTo: '',
  reportPeriod: 'daily',
  role: 'admin',
  userProcess: '',
  theme: 'light'
};
// Merge persisted values over defaults
loadState();

/* ── HELPERS ── */
function toNumber(v) {
  if (v === undefined || v === null || v === '') return 0;
  const n = Number(String(v).replace(/[% ,]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function parseTimeToSeconds(v) {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).trim();
  // HH:MM:SS or HH:MM
  const m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (m) {
    const h = parseInt(m[1]), min = parseInt(m[2]), sec = m[3] ? parseInt(m[3]) : 0;
    return h * 3600 + min * 60 + sec;
  }
  // Excel decimal day
  const n = Number(s.replace(/[% ,]/g, ''));
  return Number.isFinite(n) && n > 0 ? n * 86400 : null;
}

function excelDayToSeconds(v) {
  const secs = parseTimeToSeconds(v);
  return secs !== null && secs > 0 ? secs : 0;
}

function toSeconds(v) {
  const secs = parseTimeToSeconds(v);
  return secs !== null ? secs : 0;
}

function secondsToHms(s) {
  if (!Number.isFinite(s) || s <= 0) return '—';
  const total = Math.round(s);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  return [h, m, sec].map(p => String(p).padStart(2, '0')).join(':');
}

function avgSeconds(rows, key, formattedKey) {
  const vals = rows.map(r => excelDayToSeconds(r[key])).filter(v => v > 0);
  if (vals.length) return secondsToHms(vals.reduce((a, b) => a + b, 0) / vals.length);
  if (formattedKey) {
    const f = rows.map(r => r[formattedKey]).find(v => v !== undefined && v !== null && v !== '');
    if (f) return String(f);
  }
  return '—';
}

function sumSeconds(rows, key, formattedKey) {
  const total = rows.reduce((s, r) => s + excelDayToSeconds(r[key]), 0);
  if (total > 0) return secondsToHms(total);
  if (formattedKey) {
    const f = rows.map(r => r[formattedKey]).find(v => v !== undefined && v !== null && v !== '');
    if (f) return String(f);
  }
  return '—';
}

/* Raw seconds total for a per-row time field (HH:MM:SS or Excel decimal day).
   Unlike sumNumber(), this parses each row's time value correctly instead of
   returning 0 for "HH:MM:SS" strings that Number() can't parse. */
function sumSecondsRaw(rows, key) {
  return rows.reduce((s, r) => s + excelDayToSeconds(r[key]), 0);
}

function avgNumber(rows, key) {
  const vals = rows.map(r => toNumber(r[key])).filter(v => v > 0);
  return vals.length ? (vals.reduce((a, b) => a + b, 0) / vals.length) : 0;
}

function sumNumber(rows, key) {
  return rows.reduce((s, r) => s + toNumber(r[key]), 0);
}

/* Some legacy fields (e.g. "Total Inbound Calls", "Total IB Missed") are constant
   at the (process, date) grain and repeated identically on every agent row for
   that process+day — summing them per row would multiply the true total by
   however many agents worked that day. This takes one value per (process, date)
   instead, then sums across dates/processes. */
function sumProcessDayConstant(rows, key) {
  const perGroup = new Map();
  rows.forEach(r => {
    if (!r.Date) return;
    const groupKey = (r["Process Name"] || '') + '||' + r.Date;
    if (!perGroup.has(groupKey)) perGroup.set(groupKey, toNumber(r[key]));
  });
  let total = 0;
  perGroup.forEach(v => { total += v; });
  return total;
}

/* Same process-day dedup as sumProcessDayConstant, but for a time-string field
   (e.g. "Call Back on Missed Call") averaged across the distinct days in range,
   since summing an average-duration metric across days would be meaningless. */
function avgProcessDayConstantSeconds(rows, key) {
  const perGroup = new Map();
  rows.forEach(r => {
    if (!r.Date) return;
    const groupKey = (r["Process Name"] || '') + '||' + r.Date;
    if (!perGroup.has(groupKey)) perGroup.set(groupKey, excelDayToSeconds(r[key]));
  });
  const vals = [...perGroup.values()].filter(v => v > 0);
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
}

/* Baxter started tagging Sent emails by agent (Outlook category) on this date —
   "Email Sent"/"Email duration" are genuinely per-agent from here on, but before
   this they're still process-day-constant (broadcast to every agent row that day,
   same as Total Inbound Calls). Any aggregation of these two fields has to branch
   on this date or it will either double-count (treating old broadcast rows as
   per-agent) or under-count (treating new per-agent rows as a once-per-day constant). */
const EMAIL_TAGGING_START_DATE = '2026-08-01';

/* Combined (process-wide) email-sent count, correct across the tagging cutover:
   one value per (process, date) before the cutover, genuinely summed per row after. */
function sumEmailSentCount(rows) {
  const pre = rows.filter(r => !r.Date || r.Date < EMAIL_TAGGING_START_DATE);
  const post = rows.filter(r => r.Date >= EMAIL_TAGGING_START_DATE);
  return sumProcessDayConstant(pre, "Email Sent") + sumNumber(post, "Email Sent");
}

/* Same cutover-aware logic as sumEmailSentCount, but for the duration field
   (in seconds) — "Email duration" was also broadcast-then-per-agent. */
function sumEmailSentDurationSec(rows) {
  const pre = rows.filter(r => !r.Date || r.Date < EMAIL_TAGGING_START_DATE);
  const post = rows.filter(r => r.Date >= EMAIL_TAGGING_START_DATE);
  const perGroup = new Map();
  pre.forEach(r => {
    const groupKey = (r["Process Name"] || '') + '||' + r.Date;
    if (!perGroup.has(groupKey)) perGroup.set(groupKey, excelDayToSeconds(r["Email duration"]));
  });
  let preSec = 0;
  perGroup.forEach(v => { preSec += v; });
  return preSec + sumSecondsRaw(post, "Email duration");
}

/* Per-agent email count. "Email Received" is still process-day-constant (broadcast
   to every agent row that day, same as Total Inbound Calls) so it's NOT genuinely
   attributable to one agent. "Email Sent" is the same story UNTIL the tagging
   cutover above, after which it's real per-agent data and safe to sum per row.
   CRM(E-Mail)/CRM(Call) have always been real per-agent counts (from crm_daily_summary). */
function emailHandled(r) {
  const base = toNumber(r["Emails Handled"]) + toNumber(r["Email Handled"]) + toNumber(r["E-Mail Handled"])
    || toNumber(r["CRM(E-Mail)"]) + toNumber(r["CRM(Call)"]);
  const taggedEmailSent = (r.Date && r.Date >= EMAIL_TAGGING_START_DATE) ? toNumber(r["Email Sent"]) : 0;
  return base + taggedEmailSent;
}

// ResMed only tracks these agents as real people — "Admin" in the raw data is
// actually Sagarika Bose's login identity, and every other ResMed agent name in
// the data is noise that shouldn't appear in any agent-wise breakdown. Different
// source tables spell these differently too (resmed_conversion uses first names
// only, e.g. "Avijit" instead of "Avijit Dey") — all normalized to the full name.
// Mohit Kumar replaced Kumkum going forward (Oct 2026); Kumkum stays in the
// allowlist so her existing historical rows keep showing correctly.
const RESMED_AGENT_ALLOWLIST = new Set(['Gulshan Khan', 'Kumkum', 'Mohit Kumar', 'Avijit Dey', 'Sagarika Bose']);
// HST charts' agent roster -- was OM-team-only excluding departed agents
// like Kumkum, but per a later explicit request Kumkum is back in (to see
// her still-pending HST leads so the team can decide on reassignment), and
// Snehil Sonkar is now included too. The two HST webhooks (allocation
// report / summary) already scope to their own specific rosters server-side
// -- this is just a safety net that must not be narrower than either of them.
const RESMED_HST_OM_TEAM = new Set(['Gulshan Khan', 'Avijit Dey', 'Mohit Kumar', 'Sagarika Bose', 'Snehil Sonkar', 'Kumkum']);
// Per-process short-name/misspelling -> canonical-name maps. ResMed's picks the
// full name; other processes pick whichever spelling has the higher row count
// (e.g. Baxter's "Rashmi" has far more rows across trackers than "Rashmi Gusain").
const AGENT_ALIASES = {
  ResMed: {
    'Admin': 'Sagarika Bose', 'Sagarika': 'Sagarika Bose',
    'Gulshan': 'Gulshan Khan', 'Avijit': 'Avijit Dey'
  },
  Baxter: {
    'Rashmi Gusain': 'Rashmi'
  },
  PSRI: {
    'Abhishek': 'Abhishek Sharma',
    'Monika': 'Monika Rani',
    'Anchal': 'Anchal Singh',
    'Anchal singh': 'Anchal Singh',
    'Kavneet': 'Kavneet Kaur',
    'Shivani': 'Shivani khandelwal',
    'Shivani Khandelwal': 'Shivani khandelwal'
  }
};
function normalizeAgentName(processName, rawAgentName) {
  const map = AGENT_ALIASES[processName];
  if (map && map[rawAgentName]) return map[rawAgentName];
  return rawAgentName;
}
function passesResmedAllowlist(processName, agentDisplayName) {
  return processName !== 'ResMed' || RESMED_AGENT_ALLOWLIST.has(agentDisplayName);
}

function agentName(r) {
  const raw = r.Agent || r["Agent Mapped"] || 'Unassigned';
  return normalizeAgentName(r["Process Name"], raw);
}

// Queue/department/system labels that show up in the raw CDR data as if they
// were an agent (e.g. transferred/forwarded calls land under a destination
// label instead of a real name) — these aren't people and shouldn't appear in
// any agent-wise breakdown, on any process. Two catch-alls plus an explicit
// list: "Trans_AKD Reception"/"trans_NSP_Reception" (transfer prefix) and
// "FWD_POST_BH1"/"DUMMY_CALL_WAITING" (underscored system codes) are caught
// structurally; "Emergency"/"Insurance"/"Ambulance" (PSRI's queue names) have
// no structural signal distinguishing them from a real short name, so they're
// just listed explicitly — extend this list as more turn up on other processes.
const NON_AGENT_LABELS = new Set([
  'Emergency', 'Insurance', 'Ambulance', 'Reception',
  'Hospital lines', 'Hospital Lines', 'PSRI team', 'PSRI Team', 'Team',
  'Testing', 'Test', 'Testin', 'POSTMAN_TEST',
  // PSRI department/extension labels turned up by the Aug 2026 agent-name audit --
  // no structural prefix (trans_/underscore) to catch these automatically.
  'A Block OPD Extension ground floor', 'Corporate desk', 'Dialysis Billing',
  'Echo Lab', 'Harshita PHC Lab', 'TPA Dispatch Extension'
]);
// ResMed shares its SparkTG line with several names that aren't our agents
// (ResMed's own in-house team) -- unlike the pseudo-agent labels above,
// these are real-looking person names with no structural pattern to catch
// them, so they need an explicit roster instead. 'Admin' and 'Sagarika Bose'
// are both listed because SparkTG hasn't been relabeled from 'Admin' yet for
// that extension; 'Kumkum' and 'Mohit Kumar' share one SIP mid-handover.
// Used only for the two "Agent Missed" views (the KPI card's Agent bucket
// and the Agent Missed bar chart) -- everything else on the ResMed
// dashboard is intentionally left unscoped.
const RESMED_OUR_AGENTS = new Set(['Admin', 'Sagarika Bose', 'Avijit Dey', 'Gulshan Khan', 'Kumkum', 'Mohit Kumar']);
// PSRI shares its SparkTG line with the hospital's own internal department
// extensions (Emergency, Insurance, dozens of doctor-coordinator/nursing-
// station lines, etc. -- confirmed via essl_agent_mapping vs daywise_summary
// comparison). Same "Agent Missed" scoping as ResMed above, same reason:
// the residual Agent-missed count otherwise includes every one of those.
// Kavneet Kaur / Anchal Singh are the departed agents Kajal Koshyari / Pooja
// replaced (Oct 2026) -- kept here too so their earlier-in-month history
// stays attributed to them instead of collapsing into "Non OM Agents". Same
// reasoning for Sameer, replaced by Mukul Chand, and for Abhishek Raj /
// Abhishek Sharma, replaced by Chetan Yogi / Kokil respectively (Nov 2026).
const PSRI_OUR_AGENTS = new Set(['Abhishek Raj', 'Abhishek Sharma', 'Chetan Yogi', 'Kajal Koshyari', 'Kavneet Kaur', 'Kokil', 'Monika Rani', 'Mukul Chand', 'Pooja', 'Anchal Singh', 'Sameer', 'Shivani khandelwal', 'Suraj']);
// Looked up by processName wherever a metric needs to be restricted to a
// process's own known roster instead of everyone sharing its telephony
// line -- add an entry here (and build the matching Set above) as each
// process's "Agent Missed" scoping gets confirmed, rather than hardcoding
// another processName === 'X' branch per process.
const OUR_AGENTS_BY_PROCESS = { ResMed: RESMED_OUR_AGENTS, PSRI: PSRI_OUR_AGENTS };
function isTransferPseudoAgent(name) {
  // Some rows carry a literal "&nbsp;" (or other stray HTML entity) baked into
  // the raw CRM export -- e.g. "Corporate desk&nbsp;" -- which fails an exact
  // match against NON_AGENT_LABELS even though it's the same label. Strip
  // those before matching/trimming.
  const n = String(name || '').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').trim();
  if (!n) return false;
  // "trans_"/"tarns_" (the latter a real typo found in PSRI's data, e.g.
  // "Tarns_MRD (Mr. Pradeep)") both mean a call transferred to a department.
  if (/^t[ra][ra]ns/i.test(n)) return true;
  if (/_/.test(n)) return true;
  // A parenthesis reliably marks a department/coordinator descriptor ("Mr. Manav
  // (IHLD dept. coordinator)") rather than a person's name in this data.
  if (/\(/.test(n)) return true;
  if (NON_AGENT_LABELS.has(n)) return true;
  return false;
}

function hasActivity(r) {
  return toNumber(r["Inbound Answer"]) > 0 || toNumber(r["Outbound All"]) > 0 ||
    emailHandled(r) > 0 || excelDayToSeconds(r.AHT) > 0;
}

function parseLoginHour(v) {
  const m = String(v || '').match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (!m) return null;
  let h = Number(m[1]), min = Number(m[2]);
  if (m[3]?.toUpperCase() === 'PM' && h < 12) h += 12;
  if (m[3]?.toUpperCase() === 'AM' && h === 12) h = 0;
  return h + min / 60;
}

function formatPercent(v) {
  if (v === undefined || v === null || v === '') return '—';
  const n = Number(v);
  if (!Number.isFinite(n)) return v;
  const pct = n > 0 && n <= 1 ? n * 100 : n;
  return pct.toFixed(2) + '%';
}

/* ── DATE FILTERING ── */
function rowsInRange(rows, from, to) {
  if (!from && !to) return rows;
  return rows.filter(r => {
    if (!r.Date) return false;
    if (from && r.Date < from) return false;
    if (to && r.Date > to) return false;
    return true;
  });
}

function latestActiveDate(rows) {
  const dates = rows.filter(hasActivity).map(r => r.Date).filter(Boolean).sort();
  return dates.length ? dates.at(-1) : '';
}

/* ── AGGREGATE PROCESS DATA ── */
function aggregateProcess(rows, processName) {
  const { dateFrom, dateTo } = currentState;
  const scoped = processName ? rows.filter(r => matchesProcess(r, processName)) : rows;
  const ranged = rowsInRange(scoped, dateFrom, dateTo);
  const latest = latestActiveDate(scoped);
  const daily = dateFrom || dateTo ? ranged : (latest ? scoped.filter(r => r.Date === latest) : scoped);
  // Every genuinely per-agent-attributable sum below must exclude transfer/
  // department/dummy pseudo-agent rows (TRANS_*, FWD_*, Emergency, Insurance,
  // etc.) -- same rule aggregateAgents/aggregateAgentMissed already apply.
  // Without this, a transferred call's department-leg row adds a second
  // "Inbound Answer" on top of the agent's own leg, so this process-level
  // total can exceed totalCalls (a true process-day-constant) and disagree
  // with the agent table, which already excludes these rows. Fields pulled
  // via sumProcessDayConstant (totalCalls, totalMissed, queueMissed, etc.)
  // are untouched -- that function dedupes to one value per (process, date)
  // regardless of which row it reads it from, so filtering wouldn't change
  // their result.
  const realAgentDaily = daily.filter(r => !isTransferPseudoAgent(agentName(r)));
  // ResMed-only: several metrics below (OB Bifurcation, OB Answer Rate, Hangup
  // Rate, Emails Handled, and Total Productivity's OB/email components) must
  // reflect only our own agents, same reasoning as the Agent Missed/AHT/APT
  // overrides already applied elsewhere in this function -- ResMed's shared
  // SparkTG line carries several names that are ResMed's own in-house team,
  // not ours. Missed Call % and IB Bifurcation are deliberately left on the
  // unfiltered realAgentDaily/process-day-constants (explicit request).
  const resmedScopedDaily = processName === 'ResMed'
    ? realAgentDaily.filter(r => RESMED_AGENT_ALLOWLIST.has(agentName(r)))
    : realAgentDaily;

  const reportLabel = dateFrom && dateTo ? (dateFrom === dateTo ? dateFrom : `${dateFrom} → ${dateTo}`)
    : dateFrom ? `${dateFrom} onward` : dateTo ? `up to ${dateTo}` : latest || '';

  /* Core metrics */
  // ib stays unfiltered -- IB Bifurcation's "Answered" must show the full
  // shared-line total, per explicit request. ibScoped is a roster-filtered
  // twin used only inside productivityTotal below.
  const ib = sumNumber(realAgentDaily, "Inbound Answer");
  const ibScoped = processName === 'ResMed' ? sumNumber(resmedScopedDaily, "Inbound Answer") : ib;
  const ob = sumNumber(resmedScopedDaily, "Outbound All");
  const obAns = sumNumber(resmedScopedDaily, "OB Answer");
  // Email Received is a process-wide daily total (broadcast to every agent row
  // for that process+day, same as Total Inbound Calls) — take one value per
  // (process, date), not a per-row sum -- this part can't be agent-scoped
  // either way, same as Missed Call %. Email Sent is the same story before the
  // tagging cutover, genuinely per-agent after it — sumEmailSentCount() branches
  // on that date. CRM(E-Mail)/CRM(Call) are genuinely per-agent, so a plain sum.
  const email = sumNumber(resmedScopedDaily, "Emails Handled") + sumNumber(resmedScopedDaily, "Email Handled") + sumNumber(resmedScopedDaily, "E-Mail Handled")
    + sumProcessDayConstant(daily, "Email Received") + sumEmailSentCount(resmedScopedDaily)
    + sumNumber(resmedScopedDaily, "CRM(E-Mail)") + sumNumber(resmedScopedDaily, "CRM(Call)");
  const totalCalls = sumProcessDayConstant(daily, "Total Inbound Calls") || sumNumber(realAgentDaily, "Inbound Offered") || sumNumber(realAgentDaily, "Calls Offered") || sumNumber(realAgentDaily, "Offered");
  const totalMissed = sumProcessDayConstant(daily, "Total IB Missed");
  const agentMissedIb = sumNumber(realAgentDaily, "Agent Missed(IB)");
  const agentMissedOb = sumNumber(realAgentDaily, "Agent Missed (OB)");
  const customerMissed = sumNumber(realAgentDaily, "Customer Missed");
  // Queue/IVR/Service Missed are process-day-constant (same as Total Inbound
  // Calls) — these aren't attributable to a specific agent, process-level only.
  const queueMissed = sumProcessDayConstant(daily, "Queue Missed");
  const ivrMissed = sumProcessDayConstant(daily, "IVR Missed");
  const serviceMissed = sumProcessDayConstant(daily, "Service Missed");
  // Working-hours-only versions (Step14/15) -- the Missed Details card is
  // scoped to working hours only, same reasoning as Missed Call % above: a
  // call that arrived when nobody was supposed to be working isn't a real
  // service failure to attribute to Agent/IVR/Queue/Service.
  const queueMissedWh = sumProcessDayConstant(daily, "Queue Missed (WH)");
  const ivrMissedWh = sumProcessDayConstant(daily, "IVR Missed (WH)");
  const serviceMissedWh = sumProcessDayConstant(daily, "Service Missed (WH)");
  // Same process-day-constant pattern — a call that came in outside working
  // hours (no agent logged in) isn't attributable to any one agent either.
  const missedWorkingHours = sumProcessDayConstant(daily, "Missed Working Hours");
  // Agent Missed WH as a residual of the total, not a direct read of "Agent
  // Missed IB (WH)" -- that column only counts calls attributable to a real
  // agent row in combined_summary, so it silently drops calls that landed on
  // a dummy/forward target (e.g. FWD_POST_BH1, DUMMY_CALL_WAITING) with no
  // agent row to attach to. call_disposition only ever has 4 non-Answer
  // values (Agent/Queue/IVR/Service Missed, confirmed no 5th category
  // exists), and "Missed Working Hours" already sums all 4 under the same
  // working-hours filter as Queue/IVR/Service below -- so backing Agent out
  // as the remainder is exact, using only fields already in the sheet.
  //
  // Roster override: the residual above counts ANY agent's missed calls,
  // including every other name sharing this process's telephony line (the
  // client's own in-house team, or in PSRI's case dozens of hospital
  // department extensions). For a process with a known roster in
  // OUR_AGENTS_BY_PROCESS, this card should only reflect missed calls our
  // own agents are responsible for -- so it's a direct sum over that roster
  // instead of the residual, even though that means dummy/forward-target
  // calls with no agent row (which the residual approach exists to capture)
  // are excluded here too, same as any other non-our-agent miss.
  const ourAgents = OUR_AGENTS_BY_PROCESS[processName];
  const agentMissedIbWh = ourAgents
    ? sumNumber(daily.filter(r => ourAgents.has(agentName(r))), "Agent Missed IB (WH)")
    : missedWorkingHours - queueMissedWh - ivrMissedWh - serviceMissedWh;
  const missedNonWorkingHours = sumProcessDayConstant(daily, "Missed Non-Working Hours");
  // Working-hours-only version of totalCalls (Step12) -- the correct
  // denominator for a working-hours-scoped Missed Call %, since totalCalls
  // includes calls that arrived outside working hours too.
  const ibOfferedWorkingHours = sumProcessDayConstant(daily, "IB Offered Working Hours");
  const ibOfferedNonWorkingHours = sumProcessDayConstant(daily, "IB Offered Non-Working Hours");
  // SLA (Step13) -- numerator is calls actually answered (by a real agent,
  // any time of day -- despite the "Working Hours" column name, the live
  // query no longer restricts to shift hours) that had a QUEUE wait
  // (queue_duration_raw, the telephony provider's own queue-in -> queue-out
  // duration -- NOT ring_start_time -> start_time, which is the separate
  // Avg Pick Time metric below) of 15 seconds or less. The denominator
  // (sla15sPercent below, near the return) is Answer + Queue Missed (WH) +
  // Agent Missed (WH) -- excludes IVR Missed and Service Missed (WH), per
  // explicit request (those never reached a human/queue decision point).
  const ibAnsweredWorkingHours = sumProcessDayConstant(daily, "IB Answered Working Hours");
  const sla15sAnsweredWorkingHours = sumProcessDayConstant(daily, "SLA 15s Answered Working Hours");
  // Process-wide (unfiltered) twin of agentMissedIbWh above -- needed for the
  // SLA denominator below, which must stay on the same unfiltered basis as
  // ibAnsweredWorkingHours/sla15sAnsweredWorkingHours (both computed straight
  // off the CDR, with no per-agent-row filtering). agentMissedIbWh itself is
  // roster-scoped for processes like PSRI/ResMed (see OUR_AGENTS_BY_PROCESS
  // above) specifically so KPI cards attribute missed calls to OUR agents
  // only -- mixing that roster-scoped figure into the SLA ratio undercounts
  // the denominator for any process that shares its line with non-roster
  // extensions, which is exactly what caused SLA% > 100 for PSRI.
  const agentMissedIbWhTotal = sumProcessDayConstant(daily, "Agent Missed IB WH Total");
  // Avg Pick Time (Step16) -- ring_start_time -> start_time per real agent
  // (matched by SIP against daywise_summary, same as AHT/Step5 -- excludes
  // transferred/queue/department pseudo-agent rows), covering both IB and
  // OB. Genuinely per-agent now (not a process-day-constant broadcast like
  // SLA above), so these are plain sums across rows, not deduped -- and
  // sum+count are stored rather than a precomputed average so a multi-day
  // date range averages correctly (weighted by call volume) instead of
  // just averaging daily averages together.
  const pickTimeRows = daily.filter(r => !isTransferPseudoAgent(agentName(r)));
  const pickTimeSumIb = sumNumber(pickTimeRows, "Pick Time Sum IB Sec");
  const pickTimeCountIb = sumNumber(pickTimeRows, "Pick Time Count IB");
  const pickTimeSumOb = sumNumber(pickTimeRows, "Pick Time Sum OB Sec");
  const pickTimeCountOb = sumNumber(pickTimeRows, "Pick Time Count OB");
  const avgPickTimeIbSec = pickTimeCountIb > 0 ? Math.round(pickTimeSumIb / pickTimeCountIb) : 0;
  const avgPickTimeObSec = pickTimeCountOb > 0 ? Math.round(pickTimeSumOb / pickTimeCountOb) : 0;
  const avgPickTimeSec = (pickTimeCountIb + pickTimeCountOb) > 0
    ? Math.round((pickTimeSumIb + pickTimeSumOb) / (pickTimeCountIb + pickTimeCountOb)) : 0;

  /* Time metrics — these fields arrive as "HH:MM:SS" strings, so they must be
     summed per-row via sumSecondsRaw(), not sumNumber() (which can't parse them). */
  const breakSec = sumSecondsRaw(realAgentDaily, "Break time");
  const loginSec = sumSecondsRaw(realAgentDaily, "Login Out");
  const workSec = sumSecondsRaw(realAgentDaily, "Hours");
  const ibTTSec = sumSecondsRaw(realAgentDaily, "IB TT");
  const obTTSec = sumSecondsRaw(realAgentDaily, "OB TT");
  const talkSec = ibTTSec + obTTSec;
  // Total/Avg AHT stat charts are agent-wise metrics too — for ResMed they must
  // reflect only the 4 allowlisted agents on top of the pseudo-agent exclusion
  // every other process here already gets via realAgentDaily.
  const ahtRows = processName === 'ResMed' ? realAgentDaily.filter(r => RESMED_AGENT_ALLOWLIST.has(agentName(r))) : realAgentDaily;
  const ahtIbTTSec = sumSecondsRaw(ahtRows, "IB TT");
  const ahtObTTSec = sumSecondsRaw(ahtRows, "OB TT");
  const ahtIbAnswered = sumNumber(ahtRows, "Inbound Answer");
  const ahtObAnswered = sumNumber(ahtRows, "OB Answer");

  /* Quality metrics */
  const hangupIB = sumNumber(resmedScopedDaily, "Call Hangup With in 10 Sec-IB");
  const hangupOB = sumNumber(resmedScopedDaily, "Call Hangup With in 10 Sec-OB");
  const totalHangup = hangupIB + hangupOB;
  const emailDurationSec = sumEmailSentDurationSec(realAgentDaily);
  const emailDuration = secondsToHms(emailDurationSec);
  const crmCall = sumNumber(realAgentDaily, "CRM(Call)");
  const crmEmail = sumNumber(realAgentDaily, "CRM(E-Mail)");
  const nonTrading = sumNumber(realAgentDaily, "Non Trading");

  /* Derived metrics */
  const lateCount = realAgentDaily.filter(r => { const h = parseLoginHour(r["Login Time"]); return h !== null && h > 9.5; }).length;
  // Facility spans 3 real processes, so its agent table should show the Process
  // column too, same as the true "all processes" admin view.
  const showProcessColumn = !processName || processName === 'Facility';
  const agents = aggregateAgents(daily, showProcessColumn);
  const agentMissedBreakdown = aggregateAgentMissed(daily, processName);
  // NOTE: charts.js's renderAgentMissed deliberately excludes the "Non OM
  // Agents" entry from the chart (real agents only, per explicit request) --
  // so the top-up below currently has no visible effect on that chart. It's
  // kept because the KPI card's own agentMissedIbWh (the residual computed
  // above) is what actually needs to be correct, and this block just keeps
  // agentMissedBreakdown's data internally consistent with that KPI in case
  // a future view (e.g. a table) wants the Non OM Agents total surfaced
  // again without recomputing it. Same underlying gap as agentMissedIbWh
  // above -- "Agent Missed IB (WH)" only counts calls attributable to a
  // real agent row, so calls on a dummy/forward target with no such row are
  // invisible to aggregateAgentMissed too.
  const matchedIbWhTotal = agentMissedBreakdown.reduce((s, a) => s + (a.agentMissedIbWh || 0), 0);
  const unattributedIbWh = agentMissedIbWh - matchedIbWhTotal;
  if (unattributedIbWh > 0) {
    const nonOm = agentMissedBreakdown.find(a => a.agent === 'Non OM Agents');
    if (nonOm) {
      nonOm.agentMissedIbWh += unattributedIbWh;
    } else {
      agentMissedBreakdown.push({ agent: 'Non OM Agents', agentMissedIbWh: unattributedIbWh, agentMissedOb: 0, inboundAnswered: 0, outboundAll: 0, totalCalls: unattributedIbWh });
    }
  }

  return {
    processName, reportLabel, isOverall: showProcessColumn,
    agentCount: new Set(realAgentDaily.map(agentName).filter(Boolean)).size,
    /* Volume */
    totalCalls, inboundAnswered: ib, outboundAll: ob, obAnswered: obAns, emailsHandled: email,
    obAnswerPercent: ob > 0 ? obAns / ob : 0,
    productivityTotal: ibScoped + ob + email,
    /* Missed */
    totalMissed, agentMissed: agentMissedIb + agentMissedOb, agentMissedInbound: agentMissedIb, customerMissed,
    // Missed Call % is scoped to working hours on both sides -- a call that
    // arrived outside working hours (no agent logged in) shouldn't count as a
    // missed call OR as an offered call in this ratio, since it was never
    // genuinely answerable in the first place.
    missedCallPercent: ibOfferedWorkingHours > 0 ? missedWorkingHours / ibOfferedWorkingHours : 0,
    agentMissedPercent: totalCalls > 0 ? (agentMissedIb + agentMissedOb) / totalCalls : 0,
    customerMissedPercent: ob > 0 ? customerMissed / ob : 0,
    queueMissed, ivrMissed, serviceMissed,
    queueMissedWh, ivrMissedWh, serviceMissedWh, agentMissedIbWh,
    missedWorkingHours, missedNonWorkingHours, ibOfferedWorkingHours, ibOfferedNonWorkingHours,
    ibAnsweredWorkingHours, sla15sAnsweredWorkingHours,
    // SLA denominator is OFFERED, not answered-only -- offered = Answered
    // (working hours) + queueMissedWh + agentMissedIbWhTotal. Deliberately
    // excludes IVR Missed and Service Missed (WH): those never reached a
    // human/queue decision point, so they shouldn't count against the 15s
    // SLA ratio. Previously this used the full missedWorkingHours
    // (Queue+IVR+Service+Agent) -- changed per explicit request to Answer +
    // Queue Missed + Agent Missed only.
    //
    // Uses ibAnsweredWorkingHours/agentMissedIbWhTotal (process-wide,
    // unfiltered CDR totals), NOT ib/agentMissedIbWh (filtered to real-agent
    // rows, and roster-scoped for PSRI/ResMed) -- sla15sAnsweredWorkingHours
    // is itself unfiltered, so pairing it with a filtered denominator could
    // (and for PSRI, did: 256/251 = 102%) push the ratio over 100% whenever
    // a process shares its line with non-agent/non-roster extensions that
    // still get answered calls. Both inputs go through the same date-range/
    // process selection as everywhere else on the dashboard, so this still
    // matches what's on screen.
    sla15sOfferedForPercent: ibAnsweredWorkingHours + queueMissedWh + agentMissedIbWhTotal,
    sla15sPercent: (ibAnsweredWorkingHours + queueMissedWh + agentMissedIbWhTotal) > 0
      ? sla15sAnsweredWorkingHours / (ibAnsweredWorkingHours + queueMissedWh + agentMissedIbWhTotal) : 0,
    // Process-level Avg Pick Time (ring_start_time -> start_time), replacing
    // the Sheet-sourced APT KPI card -- blended across IB+OB, with the IB/OB
    // split shown alongside it. `apt` (Sheet-sourced, per-agent) is left
    // untouched below for the agent table/chatbot, which still use it.
    avgPickTimeSec, avgPickTimeIbSec, avgPickTimeObSec,
    avgPickTime: secondsToHms(avgPickTimeSec),
    avgPickTimeIb: secondsToHms(avgPickTimeIbSec),
    avgPickTimeOb: secondsToHms(avgPickTimeObSec),
    /* Time */
    shrinkage: loginSec > 0 ? breakSec / loginSec : 0,
    occupancy: workSec > 0 ? talkSec / workSec : 0,
    productivity: loginSec > 0 ? workSec / loginSec : 0,
    aht: avgSeconds(realAgentDaily, "AHT", "AHT (formatted)"),
    // Pick time is a per-agent metric like AHT -- ahtRows is already pseudo-
    // agent-filtered (via realAgentDaily), narrowed further to the 4-agent
    // allowlist for ResMed.
    apt: avgSeconds(ahtRows, "APT", "APT (formatted)"),
    ibTalkTime: sumSeconds(realAgentDaily, "IB TT", "IB TT (formatted)"),
    obTalkTime: sumSeconds(realAgentDaily, "OB TT", "OB TT (formatted)"),
    ibTalkTimeSec: ahtIbTTSec,
    obTalkTimeSec: ahtObTTSec,
    /* AHT split by direction: total talk time on that side / calls answered on that side */
    ahtInbound: ahtIbAnswered > 0 ? secondsToHms(ahtIbTTSec / ahtIbAnswered) : '—',
    ahtOutbound: ahtObAnswered > 0 ? secondsToHms(ahtObTTSec / ahtObAnswered) : '—',
    ahtInboundSec: ahtIbAnswered > 0 ? Math.round(ahtIbTTSec / ahtIbAnswered) : 0,
    ahtOutboundSec: ahtObAnswered > 0 ? Math.round(ahtObTTSec / ahtObAnswered) : 0,
    // Matches Agent Productivity's "Email" bar exactly (sum of each agent's
    // emailsHandled) rather than sumEmailSentCount(), which only counts real
    // tagged-email data and shows 0 for processes without Outlook tagging
    // access even when agents clearly have email-related work via CRM counts.
    emailSentCount: agents.reduce((sum, a) => sum + (a.emailsHandled || 0), 0),
    emailDuration,
    /* Quality */
    hangupIB, hangupOB, totalHangup,
    hangupRate: (ibScoped + ob) > 0 ? totalHangup / (ibScoped + ob) : 0,
    crmCall, crmEmail, crmTotal: crmCall + crmEmail,
    nonTrading,
    callbackOnMissedCall: secondsToHms(avgProcessDayConstantSeconds(daily, "Call Back on Missed Call")),
    /* People */
    lateLogin: lateCount,
    agents,
    agentMissedBreakdown,
    daily
  };
}

/* ── AGGREGATE AGENT MISSED (Inbound Working-Hours + Outbound, per label) ──
   Real agents get their own bar for both Inbound and Outbound; every
   transfer/department/dummy pseudo-agent label (trans_*, DUMMY_CALL_WAITING,
   Emergency, Insurance, etc.) is rolled into one combined "Non OM Agents"
   bucket rather than shown individually or dropped -- so this array's
   Inbound total still sums to the unfiltered Agent Missed IB (WH) KPI
   above, and Outbound (agent_missed_ob, sourced from daywise_summary's
   APR report) isn't silently missing that volume either.
   Kept as its own lightweight pass rather than folded into aggregateAgents
   so every other metric there keeps excluding pseudo-agents entirely as
   before -- this is scoped to the Agent Missed chart only. */
function aggregateAgentMissed(rows, processName) {
  const map = new Map();
  rows.forEach(r => {
    const rawAgent = agentName(r);
    // For a process with a known roster in OUR_AGENTS_BY_PROCESS, anyone not
    // in it also collapses into "Non OM Agents" in addition to the usual
    // pseudo-agent check -- same bucket the chart already excludes, so this
    // is the only change needed to keep those names off the "Agent Missed"
    // bar chart (ResMed's own in-house team, PSRI's hospital extensions, etc).
    const ourAgentsForMissed = OUR_AGENTS_BY_PROCESS[processName];
    const isNonOurs = isTransferPseudoAgent(rawAgent)
      || (ourAgentsForMissed && !ourAgentsForMissed.has(rawAgent));
    const agent = isNonOurs ? 'Non OM Agents' : rawAgent;
    const cur = map.get(agent) || { agent, agentMissedIbWh: 0, agentMissedOb: 0, inboundAnswered: 0, outboundAll: 0 };
    cur.agentMissedIbWh += toNumber(r["Agent Missed IB (WH)"]);
    cur.agentMissedOb += toNumber(r["Agent Missed (OB)"]);
    cur.inboundAnswered += toNumber(r["Inbound Answer"]);
    cur.outboundAll += toNumber(r["Outbound All"]);
    map.set(agent, cur);
  });
  return [...map.values()].map(a => ({ ...a, totalCalls: a.inboundAnswered + a.agentMissedIbWh }));
}

/* ── AGGREGATE AGENTS (per-agent metrics) ── */
function aggregateAgents(rows, includeProcess) {
  const map = new Map();
  rows.forEach(r => {
    const proc = r["Process Name"] || 'Unassigned';
    const agent = agentName(r);
    if (isTransferPseudoAgent(agent)) return;
    const key = includeProcess ? `${proc}||${agent}` : agent;
    const cur = map.get(key) || {
      agent, sip: r.SIP || '', process: proc,
      inboundAnswered: 0, outboundAll: 0, obAnswered: 0, emailsHandled: 0,
      agentMissed: 0, agentMissedIb: 0, agentMissedOb: 0, agentMissedIbWh: 0, customerMissed: 0,
      hangupIB: 0, hangupOB: 0, crmCall: 0, crmEmail: 0, crmTotalCases: 0, crmInboundCases: 0, crmOutboundCases: 0,
      nonTrading: 0, closedCases: 0, partialClosedCases: 0,
      appreciationCount: 0, escalationCount: 0,
      crmEscalationOpen: 0, crmEscalationPendingField: 0, crmEscalationPendingRhc: 0,
      emailSentTagged: 0, rows: []
    };
    cur.inboundAnswered += toNumber(r["Inbound Answer"]);
    cur.outboundAll += toNumber(r["Outbound All"]);
    cur.obAnswered += toNumber(r["OB Answer"]);
    cur.emailsHandled += emailHandled(r);
    // Isolated tagged Email Sent count (post-cutover, genuinely per-agent) --
    // kept separate from emailsHandled above, which also folds in CRM email/call
    // counts, so this can be charted on its own (Email Sent, agent-wise).
    cur.emailSentTagged += (r.Date && r.Date >= EMAIL_TAGGING_START_DATE) ? toNumber(r["Email Sent"]) : 0;
    cur.agentMissed += toNumber(r["Agent Missed(IB)"]) + toNumber(r["Agent Missed (OB)"]);
    cur.agentMissedIb += toNumber(r["Agent Missed(IB)"]);
    cur.agentMissedOb += toNumber(r["Agent Missed (OB)"]);
    // Inbound + working-hours-only slice, matching the "Missed Details (Working
    // Hours)" summary card's Agent bucket exactly -- used by the per-agent
    // Agent Missed chart so its bars sum to that card's total (req: the two
    // panels must reconcile, not just both be individually defensible).
    cur.agentMissedIbWh += toNumber(r["Agent Missed IB (WH)"]);
    cur.customerMissed += toNumber(r["Customer Missed"]);
    cur.hangupIB += toNumber(r["Call Hangup With in 10 Sec-IB"]);
    cur.hangupOB += toNumber(r["Call Hangup With in 10 Sec-OB"]);
    cur.crmCall += toNumber(r["CRM(Call)"]);
    cur.crmEmail += toNumber(r["CRM(E-Mail)"]);
    // PSRI's CRM source only reports a combined total ("Case Logged Counts"),
    // not a Call/E-Mail split like LOTS/Infres/VMM/Nihon do -- kept as its own
    // field rather than folded into crmCall so it isn't double-counted anywhere.
    cur.crmTotalCases += toNumber(r["Case Logged Counts"]);
    // Inbound-only slice of the same PSRI CRM source (Total_Cases includes
    // both inbound and outbound calls) -- used for the IB Calls vs CRM Cases
    // vs Appointments chart, which should only count inbound-originated cases.
    cur.crmInboundCases += toNumber(r["CRM Inbound Cases"]);
    cur.crmOutboundCases += toNumber(r["CRM Outbound Cases"]);
    cur.nonTrading += toNumber(r["Non Trading"]);
    cur.closedCases += toNumber(r["Closed"]);
    cur.partialClosedCases += toNumber(r["Partial Closed"]);
    cur.appreciationCount += toNumber(r["Appreciation"]);
    cur.escalationCount += toNumber(r["Escalation"]);
    cur.crmEscalationOpen += toNumber(r["Open"]);
    cur.crmEscalationPendingField += toNumber(r["Pending from field"]);
    cur.crmEscalationPendingRhc += toNumber(r["Pending from RHC"]);
    cur.rows.push(r);
    map.set(key, cur);
  });

  const BREAK_TARGET_SEC = 3600; // 1 hour
  return [...map.values()].map(a => {
    const ibSec = sumSecondsRaw(a.rows, "IB TT");
    const obSec = sumSecondsRaw(a.rows, "OB TT");
    const hrsSec = sumSecondsRaw(a.rows, "Hours");
    const breakSecTotal = sumSecondsRaw(a.rows, "Break time");
    const dayCount = new Set(a.rows.map(r => r.Date).filter(Boolean)).size || 1;
    // Rounded to match secondsToHms's own rounding -- otherwise averaging across
    // multiple days can leave a sub-second fractional remainder (e.g. 3600.4s)
    // that silently flags "exactly 1 hour" as exceeding the target, even though
    // the displayed HH:MM:SS shows exactly 1:00:00.
    const breakSecForTarget = Math.round(dayCount > 1 ? breakSecTotal / dayCount : breakSecTotal);
    // Avg Login Duration / Avg Training Duration per day -- same dayCount
    // denominator as Avg Break above, for the Agent Averages panel. Avg Login
    // Duration is net working time -- "Hours" (login to logout) minus Break
    // and Training, not the raw logged-in span, so it isn't inflated by time
    // the agent wasn't actually working.
    const trainingSecTotal = sumSecondsRaw(a.rows, "Training Duration");
    const netLoginSec = Math.max(0, hrsSec - breakSecTotal - trainingSecTotal);
    const avgLoginSec = Math.round(netLoginSec / dayCount);
    const avgTrainingSec = Math.round(trainingSecTotal / dayCount);
    // Breaks exceeded -- per real day (not averaged): how many individual
    // days this agent's break went over the 1-hour target, and the total
    // excess time summed across just those over-target days.
    const breakExceededRows = a.rows.filter(r => excelDayToSeconds(r["Break time"]) > BREAK_TARGET_SEC);
    const breakExceededDaysCount = breakExceededRows.length;
    const breakExceededTotalSec = breakExceededRows.reduce((s, r) => s + (excelDayToSeconds(r["Break time"]) - BREAK_TARGET_SEC), 0);
    // First Login / Last Logout across the whole date range -- earliest
    // "Login Time" and latest "Login Out" clock-of-day value seen for this
    // agent, used by the Agent Login Window (Gantt-style) chart. These are
    // clock times (seconds since midnight), not durations, so min/max across
    // rows is the right reduction, unlike the duration fields above which sum.
    const loginTimesSec = a.rows.map(r => parseTimeToSeconds(r["Login Time"])).filter(v => v !== null && v > 0);
    const logoutTimesSec = a.rows.map(r => parseTimeToSeconds(r["Login Out"])).filter(v => v !== null && v > 0);
    const firstLoginSec = loginTimesSec.length ? Math.min(...loginTimesSec) : null;
    const lastLogoutSec = logoutTimesSec.length ? Math.max(...logoutTimesSec) : null;
    return {
      ...a,
      productivityTotal: a.inboundAnswered + a.outboundAll + a.emailsHandled,
      aht: avgSeconds(a.rows, "AHT", "AHT (formatted)"),
      apt: avgSeconds(a.rows, "APT", "APT (formatted)"),
      ibTalkTime: sumSeconds(a.rows, "IB TT", "IB TT (formatted)"),
      obTalkTime: sumSeconds(a.rows, "OB TT", "OB TT (formatted)"),
      // Avg talk time (AHT) per call direction, for Answered calls only —
      // distinct from the blended "AHT" column which mixes IB+OB.
      ahtInboundSec: a.inboundAnswered > 0 ? Math.round(ibSec / a.inboundAnswered) : 0,
      ahtOutboundSec: a.obAnswered > 0 ? Math.round(obSec / a.obAnswered) : 0,
      // Total talk time (IB+OB combined) for the Avg Talk Time chart's overlay
      // line, averaged per day (same dayCount denominator as Avg Login/Break
      // above) -- for a single-day selection this equals that day's total, and
      // for a month it's the typical daily total rather than a lump sum that
      // would dwarf the per-call AHT bars it's plotted alongside.
      totalTalkTimeSec: Math.round((ibSec + obSec) / dayCount),
      firstLoginSec, lastLogoutSec,
      loginDuration: sumSeconds(a.rows, "Hours", "Hours (formatted)"),
      breakDuration: sumSeconds(a.rows, "Break time", "Break time (formatted)"),
      breakDaysCount: dayCount,
      breakSecForTarget,
      breakVsTargetSec: breakSecForTarget - BREAK_TARGET_SEC,
      breakExceededDaysCount, breakExceededTotalSec,
      avgLoginSec, avgTrainingSec,
      trainingDuration: sumSeconds(a.rows, "Training Duration", "Training Duration (formatted)"),
      // Calls actually routed to this specific agent (answered by them or missed by them) —
      // NOT "Total Inbound Calls", which is a process-wide broadcast value repeated on every
      // agent's row and would make every agent look like they handled the whole process's volume.
      totalCalls: a.inboundAnswered + a.agentMissedIb,
      missedRate: (a.inboundAnswered + a.agentMissedIb) > 0 ? a.agentMissedIb / (a.inboundAnswered + a.agentMissedIb) : 0,
      hangupTotal: a.hangupIB + a.hangupOB,
      hangupRate: (a.inboundAnswered + a.outboundAll) > 0 ? (a.hangupIB + a.hangupOB) / (a.inboundAnswered + a.outboundAll) : 0,
      occupancy: hrsSec > 0 ? (ibSec + obSec) / hrsSec : 0
    };
  }).filter(a => passesResmedAllowlist(a.process, a.agent))
    .sort((a, b) => b.productivityTotal - a.productivityTotal);
}

/* ── PROCESS TIME-SERIES ── */
function getTimeSeries(rows, processName) {
  const scoped = processName ? rows.filter(r => matchesProcess(r, processName)) : rows;
  const dateMap = new Map();
  scoped.forEach(r => {
    if (!r.Date) return;
    const cur = dateMap.get(r.Date) || {
      date: r.Date, ib: 0, ob: 0, obAns: 0, email: 0, missed: 0, aht: 0,
      hangup: 0, crm: 0, nonTrading: 0, count: 0
    };
    cur.ib += toNumber(r["Inbound Answer"]);
    cur.ob += toNumber(r["Outbound All"]);
    cur.obAns += toNumber(r["OB Answer"]);
    cur.email += emailHandled(r);
    cur.missed += toNumber(r["Total IB Missed"]);
    cur.aht += excelDayToSeconds(r.AHT);
    cur.hangup += toNumber(r["Call Hangup With in 10 Sec-IB"]) + toNumber(r["Call Hangup With in 10 Sec-OB"]);
    cur.crm += toNumber(r["CRM(Call)"]) + toNumber(r["CRM(E-Mail)"]);
    cur.nonTrading += toNumber(r["Non Trading"]);
    cur.count += hasActivity(r) ? 1 : 0;
    dateMap.set(r.Date, cur);
  });
  return [...dateMap.values()]
    .filter(d => d.count > 0)
    .map(d => ({ ...d, aht: d.count > 0 ? d.aht / d.count : 0 }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/* ── BENCHMARK ALL AGENTS ACROSS PROCESSES ── */
function getBenchmarkData(rows) {
  const allAgents = aggregateAgents(rows, true);
  const processStats = new Map();
  allAgents.forEach(a => {
    const cur = processStats.get(a.process) || { process: a.process, agents: [], totalProductivity: 0, count: 0 };
    cur.agents.push(a);
    cur.totalProductivity += a.productivityTotal;
    cur.count++;
    processStats.set(a.process, cur);
  });

  const topOverall = [...allAgents].sort((a, b) => b.productivityTotal - a.productivityTotal).slice(0, 10);

  processStats.forEach(p => {
    p.avgProductivity = p.count > 0 ? p.totalProductivity / p.count : 0;
    p.topAgent = [...p.agents].sort((a, b) => b.productivityTotal - a.productivityTotal)[0];
  });

  const allRanked = [...allAgents]
    .sort((a, b) => b.productivityTotal - a.productivityTotal)
    .map((a, i) => ({ ...a, globalRank: i + 1 }));

  return { processStats: [...processStats.values()], topOverall, allRanked };
}

/* ── COMPUTE LEAN SIX SIGMA METRICS ── */
function computeSixSigma(processData) {
  const defects = processData.agentMissed + processData.totalMissed + processData.totalHangup;
  const opportunities = processData.totalCalls + processData.outboundAll || 1;
  const rawDpm = (defects / opportunities) * 1e6;
  const dpm = Math.round(rawDpm);

  const sigmaTable = [[3.4, 6], [233, 5], [6210, 4], [66807, 3], [308537, 2], [691462, 1]];
  let sigmaLevel = 1;
  for (const [d, s] of sigmaTable) {
    if (dpm <= d) { sigmaLevel = s; break; }
  }

  const yield_ = opportunities > 0 ? ((opportunities - defects) / opportunities * 100).toFixed(2) : 0;

  return { dpm, sigmaLevel, yield: yield_, defects, opportunities, dpmo: dpm };
}

/* ── FETCH ──
   processFilter, when given, asks the webhook to return only that process's
   rows (or Infres+VMM+Nihon for "Facility") instead of the full ~13MB
   company-wide dataset -- used by process.html for non-admin single-process
   users, since they never need any other process's data. Admin/cross-process
   callers (admin.html, refreshData for admins) omit it and get everything,
   same as before. */
async function fetchData(processFilter) {
  const url = processFilter ? `${API_URL}?process=${encodeURIComponent(processFilter)}` : API_URL;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`API ${res.status}`);
  const data = await res.json();
  allRows = Array.isArray(data) ? data : (Array.isArray(data.data) ? data.data : []);
  // A filtered fetch legitimately returning zero rows means "this process has
  // no data" (handled by the caller as a not-found case), not a real failure --
  // only the unfiltered case should hard-fail on an empty result.
  if (!allRows.length && !processFilter) throw new Error('No data');
  processList = [...new Set(allRows.map(r => r["Process Name"]).filter(Boolean))].sort();
  APP_DATA.allRows = allRows;
  APP_DATA.processList = processList;
  return { allRows, processList };
}

/* ── TRACKER INSIGHTS (Training Type / Quality Ratio / Downtime / etc.) ──
   Separate data source: training_tracker / quality_audit / activity_tracker / etc.
   were never wired into the Sheet26 pipeline the main dashboard reads from, so
   this hits 8 independent webhooks, each querying its own MySQL table(s) — split
   apart from a single 12-branch UNION query so one bad branch (e.g. a collation
   mismatch) can't take down every insights panel at once; each endpoint fails
   on its own and the others still populate. */
const INSIGHTS_BASE = WEBHOOK_BASE;
const INSIGHTS_ENDPOINTS = [
  'tracker-training', 'tracker-quality', 'tracker-downtime', 'tracker-conversion',
  'tracker-ob-activity', 'tracker-hourly', 'tracker-fresh-calls', 'tracker-stg-tagging',
  'tracker-email-productivity', 'tracker-appreciation-escalation'
];

/* Feeds that take several seconds: the local server answers 202 while it is
   still fetching them in the background, so ask again until the rows arrive. */
async function fetchSlowFeed(url) {
  for (let i = 0; i < 25; i++) {
    const res = await fetch(url);
    if (res.status !== 202) return res;
    await new Promise(r => setTimeout(r, 2000));
  }
  throw new Error('timed out: ' + url);
}

/* HST Fulfilment summary (ResMed only) -- separate fetch since its row shape
   (date/agent/leadSource/status/conversionIssue) doesn't match the generic
   metric_type/agent_name/value shape every other tracker-insight endpoint uses.
   from/to are optional -- omit both to get every row, unfiltered (used by the
   two HST charts that are not scoped to the dashboard's selected date). */
async function fetchHstSummary(from, to) {
  try {
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    const qs = params.toString();
    const url = `${INSIGHTS_BASE}tracker-hst-summary${qs ? '?' + qs : ''}`;
    const res = await fetchSlowFeed(url);
    if (!res.ok) throw new Error(`tracker-hst-summary ${res.status}`);
    const data = await res.json();
    const rows = Array.isArray(data) ? data : (Array.isArray(data.data) ? data.data : []);
    return rows.filter(r => RESMED_HST_OM_TEAM.has(r.agent));
  } catch (err) {
    console.error('fetchHstSummary failed:', err);
    return [];
  }
}

/* HST Allocation Report (ResMed only) -- separate report/sheet/webhook from
   fetchHstSummary above (that one reads "Resmed HST"; this one reads the new
   "HST Allocation Report" tab). Row shape: {date, month, agent, status}.
   Always fetched unfiltered -- the chart itself filters to Patient Status
   'Open' and buckets by agent/month client-side, same pattern as the other
   HST charts (renderHstNestedBar). */
async function fetchHstAllocationReport() {
  try {
    const res = await fetchSlowFeed(`${INSIGHTS_BASE}tracker-hst-allocation-report`);
    if (!res.ok) throw new Error(`tracker-hst-allocation-report ${res.status}`);
    const data = await res.json();
    const rows = Array.isArray(data) ? data : (Array.isArray(data.data) ? data.data : []);
    return rows.filter(r => RESMED_HST_OM_TEAM.has(r.agent));
  } catch (err) {
    console.error('fetchHstAllocationReport failed:', err);
    return [];
  }
}

/* PSRI Leads Management / No Show / OB Follow-ups on IB Calls -- agent-wise
   breakdown of the 3 Excel-sourced activity sheets, date-range scoped (by
   report_date, via the dashboard's from/to). PSRI only. Long format rows:
   {source, metric_type, agent_name, value}, same shape convention as the
   rest of tracker-insights so the frontend pivots it client-side. */
async function fetchPsriObDetail(from, to) {
  try {
    const params = new URLSearchParams({ from, to });
    const res = await fetch(`${INSIGHTS_BASE}tracker-psri-ob-detail?${params.toString()}`);
    if (!res.ok) throw new Error(`tracker-psri-ob-detail ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? data : (Array.isArray(data.data) ? data.data : []);
  } catch (err) {
    console.error('fetchPsriObDetail failed:', err);
    return [];
  }
}

/* PSRI Attendance -- Roster vs actual (SparkTG + biometric) login, read LIVE
   from the SharePoint Attendance Tracker Excel on every call (no staging
   table -- see psri_attendance_webhook.json) scoped to the dashboard's
   selected date range. One row per agent per tracked day. status is that
   day's ATTN value (P/WO/A/HD...); isLate is true/false only on days with a
   real roster shift window and null on Week off/Training/NA days (nothing to
   be late against), so the late-rate denominator is days with isLate !== null,
   not every tracked day. PSRI only. */
async function fetchPsriAttendance(from, to) {
  try {
    const params = new URLSearchParams({ from, to });
    const res = await fetchSlowFeed(`${INSIGHTS_BASE}psri-attendance?${params.toString()}`);
    if (!res.ok) throw new Error(`psri-attendance ${res.status}`);
    const data = await res.json();
    const rows = Array.isArray(data) ? data : (Array.isArray(data.data) ? data.data : []);
    // The webhook returns a {debug:true, ...} diagnostic object instead of real
    // rows when no sheet rows match the requested date range (e.g. the TL
    // hasn't updated the roster past that date yet) -- that's useful when
    // testing the webhook directly in a browser, but it must never reach the
    // dashboard as if it were a real attendance row (it has no agentName, and
    // was silently rendering as a fake "0 of 0 shift-days" entry).
    return rows.filter(r => r && !r.debug && r.agentName).map(r => ({
      agent: normalizeAgentName('PSRI', r.agentName),
      date: r.reportDate || null,
      status: r.attnStatus || null,
      isLate: (r.isLate === null || r.isLate === undefined) ? null : Number(r.isLate) > 0,
      // Seconds past roster start the login landed (1-minute grace already
      // applied server-side before isLate is set) -- used to show how late,
      // not just whether late.
      lateBySec: (r.lateBySec === null || r.lateBySec === undefined) ? null : Number(r.lateBySec),
      // hasShift: a real roster window was parsed for this day (excludes
      // Week Off/Leave/NA rows, which have a Roster cell but not a "HH:MM to
      // HH:MM" shift). loggedIn: they actually have a SparkTG login time
      // that day, shift or not. Used for the Total Rostered / Total Logged
      // In / Late Logins stat bar.
      hasShift: !!r.rosterStart,
      loggedIn: !!r.actualLogin,
      rosterStart: r.rosterStart || null,
      actualLogin: r.actualLogin || null,
      count: 1
    }));
  } catch (err) {
    console.error('fetchPsriAttendance failed:', err);
    return [];
  }
}

/* VMM Agent Productivity extras (Case Update / Case Logged Email / Resolved /
   Reminder) -- queried live from VMM's own CRM database (a separate MySQL
   instance from combined_summary), keyed by date+agent name the same way the
   HST summary is, so it's merged client-side rather than needing its own
   dashboard section. VMM only. */
async function fetchVmmProductivity(from, to) {
  try {
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    const url = `${INSIGHTS_BASE}vmm-productivity?${params.toString()}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`vmm-productivity ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? data : (Array.isArray(data.data) ? data.data : []);
  } catch (err) {
    console.error('fetchVmmProductivity failed:', err);
    return [];
  }
}

/* Nihon Agent Productivity extras (Cases Logged (Email) / Resolved /
   Reassigned) -- same pattern as fetchVmmProductivity, queried live from
   Nihon's own MySQL database. Nihon only. */
async function fetchNihonProductivity(from, to) {
  try {
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    const url = `${INSIGHTS_BASE}nihon-productivity?${params.toString()}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`nihon-productivity ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? data : (Array.isArray(data.data) ? data.data : []);
  } catch (err) {
    console.error('fetchNihonProductivity failed:', err);
    return [];
  }
}

/* Infres Agent Productivity extras (Cases Logged (Email) / Case Update) --
   same pattern as fetchVmmProductivity, queried live from Infres's own
   MySQL database. Infres only. */
async function fetchInfresProductivity(from, to) {
  try {
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    const url = `${INSIGHTS_BASE}infres-productivity?${params.toString()}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`infres-productivity ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? data : (Array.isArray(data.data) ? data.data : []);
  } catch (err) {
    console.error('fetchInfresProductivity failed:', err);
    return [];
  }
}

async function fetchTrackerInsights(processName, from, to) {
  // tracker-psri-appointments is PSRI-only (reads psri.cases live for both
  // appointment totals and CRM cases logged, which only exists for PSRI)
  // -- calling it for every other process would just be a
  // guaranteed-to-error wasted request.
  const endpoints = processName === 'PSRI' ? [...INSIGHTS_ENDPOINTS, 'tracker-psri-appointments'] : INSIGHTS_ENDPOINTS;
  try {
    const results = await Promise.all(endpoints.map(async (endpoint) => {
      try {
        const url = `${INSIGHTS_BASE}${endpoint}?process=${encodeURIComponent(processName)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`${endpoint} ${res.status}`);
        const data = await res.json();
        return Array.isArray(data) ? data : (Array.isArray(data.data) ? data.data : []);
      } catch (err) {
        console.error(`fetchTrackerInsights: ${endpoint} failed:`, err);
        return [];
      }
    }));
    return aggregateTrackerInsights(results.flat());
  } catch (err) {
    console.error('fetchTrackerInsights failed:', err);
    return { training: [], quality: [], qualityBreakdown: [], downtime: [], conversions: [], obActivity: [], hourlyMissed: [], freshCallsComparison: [], stgTagging: [], psriAppointments: [], psriCrmCases: [], psriIncompleteCases: [], emailProductivity: [], appreciation: [], escalation: [] };
  }
}

function aggregateTrackerInsights(rows) {
  const training = rows.filter(r => r.metric_type === 'training').map(r => ({
    agent: normalizeAgentName(r.process_name, r.agent_name), process: r.process_name, category: r.category || 'Unspecified',
    durationSec: Number(r.value) || 0, count: Number(r.cnt) || 0
  })).filter(o => passesResmedAllowlist(o.process, o.agent) && !isTransferPseudoAgent(o.agent));
  const quality = rows.filter(r => r.metric_type === 'quality').map(r => ({
    agent: normalizeAgentName(r.process_name, r.agent_name), process: r.process_name, avgPercentage: Number(r.score) || 0,
    totalScore: Number(r.value) || 0, count: Number(r.cnt) || 0, category: r.category || 'Call'
  })).filter(o => passesResmedAllowlist(o.process, o.agent) && !isTransferPseudoAgent(o.agent));
  // Agent-wise average of each individual rubric parameter (e.g. Script
  // Adherence, CRM Tagging), pulled from quality_audit.scores server-side --
  // only populated for processes tracker_quality_webhook.json's
  // SCORE_PARAMS_BY_PROCESS lists (Baxter for now). Empty array for every
  // other process, same as any other tracker-insight metric_type with no rows.
  const qualityBreakdown = rows.filter(r => r.metric_type === 'quality_breakdown').map(r => ({
    agent: normalizeAgentName(r.process_name, r.agent_name), process: r.process_name,
    parameter: r.category, avgScore: Number(r.score) || 0, count: Number(r.cnt) || 0
  })).filter(o => passesResmedAllowlist(o.process, o.agent) && !isTransferPseudoAgent(o.agent));
  const downtime = rows.filter(r => r.metric_type === 'downtime').map(r => ({
    agent: normalizeAgentName(r.process_name, r.agent_name), process: r.process_name, category: r.category || 'Unspecified',
    durationSec: Number(r.value) || 0, count: Number(r.cnt) || 0
  })).filter(o => passesResmedAllowlist(o.process, o.agent) && !isTransferPseudoAgent(o.agent));
  const conversions = rows.filter(r => r.metric_type === 'conversion').map(r => ({
    agent: normalizeAgentName(r.process_name, r.agent_name), process: r.process_name, category: r.category || 'Unspecified', count: Number(r.cnt) || 0
  })).filter(o => passesResmedAllowlist(o.process, o.agent) && !isTransferPseudoAgent(o.agent));
  const obActivity = rows.filter(r => r.metric_type === 'ob_activity').map(r => ({
    agent: normalizeAgentName(r.process_name, r.agent_name), process: r.process_name, category: r.category || 'Unspecified',
    connected: Number(r.value) || 0, total: Number(r.cnt) || 0
  })).filter(o => passesResmedAllowlist(o.process, o.agent) && !isTransferPseudoAgent(o.agent));
  // score carries the hour here (category is the missed-disposition type instead).
  const hourlyMissed = rows.filter(r => r.metric_type === 'hourly_missed').map(r => ({
    hour: Number(r.score), type: r.category || 'Unspecified', count: Number(r.value) || 0
  }));
  // Merge the independently-sourced series (CDR notes vs CRM logging) onto a
  // single agent axis -- either side can have agents the other doesn't. CDR
  // notes carry two distinct "Fresh" flavors (Fresh Inbound Call vs OB on
  // missed call - Fresh Call, i.e. a callback on a missed call) -- kept split
  // so the chart can show that breakdown, not just a combined CDR total.
  const ibFreshByAgent = new Map();
  const callbackFreshByAgent = new Map();
  rows.filter(r => r.metric_type === 'fresh_calls_cdr').forEach(r => {
    const map = r.category === 'Call Back on Missed' ? callbackFreshByAgent : ibFreshByAgent;
    map.set(r.agent_name, (map.get(r.agent_name) || 0) + (Number(r.value) || 0));
  });
  const crmIbByAgent = new Map();
  const crmCbByAgent = new Map();
  rows.filter(r => r.metric_type === 'fresh_calls_crm').forEach(r => {
    const map = r.category === 'Call Back on Missed' ? crmCbByAgent : crmIbByAgent;
    map.set(r.agent_name, (map.get(r.agent_name) || 0) + (Number(r.value) || 0));
  });
  const freshAgents = [...new Set([...ibFreshByAgent.keys(), ...callbackFreshByAgent.keys(), ...crmIbByAgent.keys(), ...crmCbByAgent.keys()])].filter(a => !isTransferPseudoAgent(a)).sort();
  const freshCallsComparison = freshAgents.map(agent => ({
    agent, ibFreshCount: ibFreshByAgent.get(agent) || 0, callbackFreshCount: callbackFreshByAgent.get(agent) || 0,
    crmIbCount: crmIbByAgent.get(agent) || 0, crmCbCount: crmCbByAgent.get(agent) || 0
  }));
  // Agent-wise "STg tagging" case count (from CDR notes) -- Facility only.
  const stgTagging = rows.filter(r => r.metric_type === 'stg_tagging').map(r => ({
    agent: r.agent_name, process: r.process_name, count: Number(r.value) || 0, calls: Number(r.cnt) || 0
  })).filter(o => !isTransferPseudoAgent(o.agent));
  // Agent-wise total Appointments (Booked+Cancelled+Rescheduled+Walkin summed)
  // and CRM Cases Logged, both queried live from psri.cases (the in-house
  // CRM) -- PSRI only. Replaces the old crm_daily_summary.extra/
  // crm_inbound_cases sources, which both stopped getting PSRI rows after
  // 2026-10-31 (broken VTiger sync) -- querying live here also means no
  // next-day batch-job lag, same reasoning as Email Productivity below.
  // Both exclude status='Incomplete' (a case the agent never actually
  // finished working) -- psriIncompleteCases is the mirror-image count, so
  // nothing silently disappears from the dashboard.
  const psriAppointments = rows.filter(r => r.metric_type === 'psri_appointments').map(r => ({
    agent: normalizeAgentName(r.process_name, r.agent_name), count: Number(r.value) || 0
  })).filter(o => !isTransferPseudoAgent(o.agent));
  const psriCrmCases = rows.filter(r => r.metric_type === 'psri_crm_cases').map(r => ({
    agent: normalizeAgentName(r.process_name, r.agent_name), count: Number(r.value) || 0
  })).filter(o => !isTransferPseudoAgent(o.agent));
  const psriIncompleteCases = rows.filter(r => r.metric_type === 'psri_incomplete_cases').map(r => ({
    agent: normalizeAgentName(r.process_name, r.agent_name), count: Number(r.value) || 0
  })).filter(o => !isTransferPseudoAgent(o.agent));
  // Live agent-wise Email Productivity (email_tagged_daily), queried directly
  // rather than via the combined_summary daily-job pipeline -- that pipeline
  // processes "yesterday" once a day, so today's/very-recent submissions were
  // invisible on the dashboard until the next morning's run. This endpoint has
  // no such lag.
  const emailProductivity = rows.filter(r => r.metric_type === 'email_productivity').map(r => ({
    agent: normalizeAgentName(r.process_name, r.agent_name), process: r.process_name,
    totalEmails: Number(r.value) || 0, daysLogged: Number(r.cnt) || 0
  })).filter(o => !isTransferPseudoAgent(o.agent));
  // Live agent-wise Appreciation/Escalation (activity_tracker), queried
  // directly rather than via combined_summary's precomputed columns -- same
  // no-next-day-lag reasoning as emailProductivity above: a submission made
  // today for yesterday's report_date needs to show up immediately, not wait
  // for the next combined_summary_daily_job run.
  const appreciation = rows.filter(r => r.metric_type === 'appreciation').map(r => ({
    agent: normalizeAgentName(r.process_name, r.agent_name), process: r.process_name, count: Number(r.value) || 0
  })).filter(o => passesResmedAllowlist(o.process, o.agent) && !isTransferPseudoAgent(o.agent));
  const escalation = rows.filter(r => r.metric_type === 'escalation').map(r => ({
    agent: normalizeAgentName(r.process_name, r.agent_name), process: r.process_name, count: Number(r.value) || 0
  })).filter(o => passesResmedAllowlist(o.process, o.agent) && !isTransferPseudoAgent(o.agent));
  return { training, quality, qualityBreakdown, downtime, conversions, obActivity, hourlyMissed, freshCallsComparison, stgTagging, psriAppointments, psriCrmCases, psriIncompleteCases, emailProductivity, appreciation, escalation };
}

/* ── EXPORT GLOBALLY ── */
const APP_DATA = {
  allRows, processList, currentState, API_URL,
  aggregateProcess, getTimeSeries, getBenchmarkData, computeSixSigma,
  fetchData, toNumber, formatPercent, excelDayToSeconds, secondsToHms,
  avgSeconds, sumSeconds, toSeconds, parseTimeToSeconds, computeDefaultRange,
  agentName, hasActivity, rowsInRange, latestActiveDate, parseLoginHour, emailHandled, normalizeAgentName,
  fetchTrackerInsights, fetchHstSummary, fetchHstAllocationReport, fetchPsriObDetail, fetchPsriAttendance, fetchVmmProductivity, fetchNihonProductivity, fetchInfresProductivity
};
// sumNumber/avgNumber/sumSecondsRaw are used internally but also exposed for app.js
APP_DATA.sumNumber = sumNumber;
APP_DATA.avgNumber = avgNumber;
APP_DATA.sumSecondsRaw = sumSecondsRaw;
window.APP_DATA = APP_DATA;
