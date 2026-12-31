/* ══════════════════════════════════════════════════
   APP — Shared Dashboard Library
   Used by process.html and admin.html (and, for the
   login flow, index.html via index-init.js).
   No page-specific bootstrap lives here — see
   process-init.js / admin-init.js / index-init.js.
   ══════════════════════════════════════════════════ */

let isDark = false;

/* ── SET DEFAULT DATE INPUTS ── */
function setDateInputs() {
  const data = window.APP_DATA;
  const from = document.getElementById('globalDateFrom');
  const to = document.getElementById('globalDateTo');
  if (from) from.value = data.currentState.dateFrom;
  if (to) to.value = data.currentState.dateTo;
  const mf = document.getElementById('globalMonthFilter');
  if (mf) mf.value = data.currentState.dateFrom.slice(0, 7);
}

/* ── PERIOD SELECTOR (Daily / Weekly / Monthly) ── */
function setPeriod(period) {
  const data = window.APP_DATA;
  data.currentState.reportPeriod = period;
  if (period === 'monthly') {
    // Reset to the current month by default whenever this tab is clicked, so it
    // doesn't silently keep whatever single-day range Daily/testing left behind.
    const range = data.computeDefaultRange();
    data.currentState.dateFrom = range.from;
    data.currentState.dateTo = range.to;
    setDateInputs();
  } else if (period === 'daily') {
    // Clear any leftover date (from Weekly/Monthly, or a previously-picked day)
    // so the tab starts fresh at the latest active date — a manual pick via the
    // date filter while already on this tab still overrides it (see
    // getPeriodDateRange), this only resets on switching tabs.
    data.currentState.dateFrom = '';
    data.currentState.dateTo = '';
    setDateInputs();
  }
  document.querySelectorAll('.period-tab').forEach(t => t.classList.remove('active'));
  document.querySelector(`.period-tab[data-period="${period}"]`).classList.add('active');
  (window.reRenderActiveView || navigateTo)('dashboard');
}

function getPeriodDateRange(period) {
  const data = window.APP_DATA;
  const now = new Date();
  const y = new Date(now); y.setDate(y.getDate() - 1);
  const fmt = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;

  if (period === 'daily') {
    // If the user picked a specific date via the topbar date filter while on
    // this tab, honor it. Otherwise default to the most recent date with real
    // activity for this process, not literally "yesterday" — a process that
    // doesn't work Sundays (etc.) would otherwise show a misleading blank
    // snapshot every time yesterday happened to be a day off.
    if (data.currentState.dateFrom) return { from: data.currentState.dateFrom, to: data.currentState.dateTo || data.currentState.dateFrom };
    const processName = data.currentState.selectedProcess;
    const scoped = processName ? data.allRows.filter(r => r["Process Name"] === processName) : data.allRows;
    const latest = data.latestActiveDate(scoped);
    const day = latest || fmt(y);
    return { from: day, to: day };
  }
  if (period === 'weekly') {
    const w = new Date(now); w.setDate(w.getDate() - 7);
    return { from: fmt(w), to: fmt(y) };
  }
  // monthly — use existing filter dates
  const cs = data.currentState;
  return { from: cs.dateFrom, to: cs.dateTo };
}

/* Immediately-preceding range of the same length — used for trend badges */
function getPreviousRange(from, to) {
  const f = new Date(from + 'T00:00:00');
  const t = new Date(to + 'T00:00:00');
  const days = Math.max(1, Math.round((t - f) / 86400000) + 1);
  const prevTo = new Date(f); prevTo.setDate(prevTo.getDate() - 1);
  const prevFrom = new Date(prevTo); prevFrom.setDate(prevFrom.getDate() - (days - 1));
  const fmt = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  return { from: fmt(prevFrom), to: fmt(prevTo) };
}

/* ── ROSTER (roster/ app, loaded once and kept; called again when the theme changes) ── */
function renderRoster() {
  const view = document.getElementById('viewRoster');
  let frame = view.querySelector('iframe');
  if (!frame) {
    // follows the process selected on the dashboard; admin.html has none and shows all
    const proc = new URLSearchParams(location.search).get('process');
    const procs = proc === 'Facility' ? FACILITY_PROCESSES : proc ? [proc] : [];
    frame = document.createElement('iframe');
    frame.className = 'roster-frame';
    frame.title = 'Agent Roster';
    frame.src = 'roster/?embed=1' + procs.map(p => '&process=' + encodeURIComponent(p)).join('');
    const note = document.createElement('p');
    note.className = 'roster-loading';
    note.textContent = 'Loading roster…';
    frame.onload = () => note.remove();
    view.append(note, frame);
  }
  frame.contentDocument?.documentElement?.setAttribute('data-theme', isDark ? 'dark' : 'light');
}

/* ── NAVIGATION (process.html views: dashboard/agents/insights/chatbot) ── */
function navigateTo(view) {
  document.body.classList.toggle('roster-open', view === 'roster');
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  const navItem = document.querySelector(`.nav-item[data-view="${view}"]`);
  if (navItem) navItem.classList.add('active');

  document.querySelectorAll('.page-view').forEach(v => v.classList.remove('active'));
  const target = document.getElementById(`view${view.charAt(0).toUpperCase() + view.slice(1)}`);
  if (target) {
    target.classList.add('active');
    const state = window.APP_DATA.currentState;
    const breadcrumb = document.getElementById('breadcrumb');
    if (breadcrumb) {
      if (view === 'dashboard') {
        const label = state.selectedProcess ? state.selectedProcess : 'Overall Business Performance';
        breadcrumb.innerHTML = `<span>Dashboard</span> <i class="ti ti-chevron-right" style="font-size:10px;color:var(--muted);"></i> <span style="color:var(--accent);font-weight:600;">${label}</span>`;
      } else {
        breadcrumb.innerHTML = `<span>${view.charAt(0).toUpperCase() + view.slice(1)}</span>`;
      }
    }
  }
  // Period info/tabs are Dashboard-view-specific -- clear them out on other
  // tabs so stale "Daily Snapshot · ..." text doesn't linger in the topbar.
  if (view !== 'dashboard') {
    const topbarPeriodInfo = document.getElementById('topbarPeriodInfo');
    if (topbarPeriodInfo) topbarPeriodInfo.innerHTML = '';
  }

  switch (view) {
    case 'dashboard': renderDashboard(); break;
    case 'agents': renderAgents(); break;
    case 'insights': renderInsights(); break;
    case 'chatbot': renderChatbot(); break;
    case 'reports': renderReports(); break;
    case 'roster': renderRoster(); break;
  }
}

/* ── POPULATE DROPDOWNS (safe no-op if elements absent) ── */
function populateProcessDropdowns() {
  const procList = window.APP_DATA.processList;
  const options = procList.map(p => `<option value="${p}">${p}</option>`).join('');
  const globalFilter = document.getElementById('globalProcessFilter');
  if (globalFilter) {
    globalFilter.innerHTML = '<option value="">All Processes</option>' + options;
  }
  const loginSelect = document.getElementById('loginProcessSelect');
  if (loginSelect) {
    loginSelect.innerHTML = options;
  }
}

/* ── FILTERS ── */
function applyMonthFilter(value) {
  if (!value) return;
  const [year, month] = value.split('-').map(Number);
  const lastDay = new Date(year, month, 0).getDate();
  window.APP_DATA.currentState.dateFrom = `${value}-01`;
  window.APP_DATA.currentState.dateTo = `${value}-${String(lastDay).padStart(2, '0')}`;
  const from = document.getElementById('globalDateFrom');
  const to = document.getElementById('globalDateTo');
  if (from) from.value = window.APP_DATA.currentState.dateFrom;
  if (to) to.value = window.APP_DATA.currentState.dateTo;
  const active = document.querySelector('.page-view.active');
  if (active) {
    const view = active.id.replace('view', '').toLowerCase();
    (window.reRenderActiveView || navigateTo)(view);
  }
}

function applyDateFilter() {
  const mf = document.getElementById('globalMonthFilter');
  if (mf) mf.value = '';
  window.APP_DATA.currentState.dateFrom = document.getElementById('globalDateFrom').value || '';
  window.APP_DATA.currentState.dateTo = document.getElementById('globalDateTo').value || '';
  const active = document.querySelector('.page-view.active');
  if (active) {
    const view = active.id.replace('view', '').toLowerCase();
    (window.reRenderActiveView || navigateTo)(view);
  }
}

function refreshData() {
  showToast('Refreshing data...', 'info');
  (async () => {
    try {
      const prevProcess = window.APP_DATA.currentState.selectedProcess;
      // Preserve the same server-side process filter process-init.js applied
      // on load -- admins/admin.html still get the full dataset (userProcess
      // is only ever set on process.html for non-admins), everyone else keeps
      // getting just their own process instead of re-downloading everything.
      const filterProcess = window.AUTH.access.role === 'admin' ? null : window.APP_DATA.currentState.userProcess;
      await window.APP_DATA.fetchData(filterProcess);
      window.APP_DATA.currentState.selectedProcess = prevProcess;
      populateProcessDropdowns();
      const pf = document.getElementById('globalProcessFilter');
      if (pf) pf.value = prevProcess || '';
      const active = document.querySelector('.page-view.active');
      if (active) {
        const view = active.id.replace('view', '').toLowerCase();
        (window.reRenderActiveView || navigateTo)(view);
      }
      showToast('Data refreshed successfully', 'success');
    } catch (e) {
      showToast('Refresh failed: ' + e.message, 'error');
    }
  })();
}

/* ── THEME ── */
function toggleTheme() {
  isDark = !isDark;
  document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
  const icon = document.getElementById('themeIcon');
  if (icon) icon.className = isDark ? 'ti ti-sun' : 'ti ti-moon';
  const active = document.querySelector('.page-view.active');
  if (active) {
    const view = active.id.replace('view', '').toLowerCase();
    if (view !== 'chatbot') (window.reRenderActiveView || navigateTo)(view);
  }
}

function applyTheme() {
  isDark = false;
  document.documentElement.removeAttribute('data-theme');
  const icon = document.getElementById('themeIcon');
  if (icon) icon.className = 'ti ti-moon';
}

/* ── SIDEBAR ── */
function toggleSidebar() {
  document.getElementById('sidebar').classList.toggle('collapsed');
}

/* ── TOAST ── */
function showToast(msg, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.innerHTML = `<i class="ti ti-${type === 'success' ? 'check-circle' : type === 'error' ? 'alert-circle' : 'info-circle'}"></i> ${msg}`;
  container.appendChild(toast);
  setTimeout(() => { toast.style.opacity = '0'; toast.style.transform = 'translateX(20px)'; toast.style.transition = '0.3s'; setTimeout(() => toast.remove(), 300); }, 3000);
}

/* ── COUNTER ANIMATION ── */
function animateCounters() {
  document.querySelectorAll('.kpi-value:not(.no-count)').forEach(el => {
    const raw = el.getAttribute('data-count');
    if (raw === null || raw === undefined) return;
    const target = parseFloat(raw);
    if (!Number.isFinite(target) || target <= 0) return;

    const text = el.textContent.trim();
    if (/^\d{1,2}:\d{2}/.test(text)) return;

    const duration = 800;
    const start = performance.now();
    const isDecimal = target % 1 !== 0;

    function tick(now) {
      const p = Math.min((now - start) / duration, 1);
      const ease = 1 - Math.pow(1 - p, 3);
      const current = ease * target;
      el.textContent = isDecimal ? current.toFixed(1) : Math.round(current).toString();
      el.classList.add('counting');
      if (p < 1) requestAnimationFrame(tick);
      else el.classList.remove('counting');
    }
    el.textContent = isDecimal ? '0.0' : '0';
    requestAnimationFrame(tick);
  });
}

/* ── SCROLL OBSERVER ── */
let scrollObserver = null;
function observeScroll() {
  if (scrollObserver) scrollObserver.disconnect();
  scrollObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('anim-fade-up');
        scrollObserver.unobserve(entry.target);
      }
    });
  }, { threshold: 0.1 });

  document.querySelectorAll('.panel:not(.anim-fade-up), .insight-card:not(.anim-fade-up)').forEach(el => {
    scrollObserver.observe(el);
  });
}

/* ══════════════════════════════════════════════════
   VIEW RENDERERS
   ══════════════════════════════════════════════════ */

/* ── DASHBOARD ── */
function renderDashboard() {
  const container = document.getElementById('viewDashboard');
  if (!container) return;
  const data = window.APP_DATA;
  if (!data.allRows || !data.allRows.length) {
    container.innerHTML = `<div style="text-align:center;padding:60px 20px;color:var(--muted);"><i class="ti ti-cloud-off" style="font-size:40px;display:block;margin-bottom:12px;"></i><p>No data loaded.</p></div>`;
    return;
  }

  const processName = data.currentState.selectedProcess;
  const period = data.currentState.reportPeriod || 'monthly';
  const range = getPeriodDateRange(period);
  const origFrom = data.currentState.dateFrom;
  const origTo = data.currentState.dateTo;

  data.currentState.dateFrom = range.from;
  data.currentState.dateTo = range.to;
  const processData = data.aggregateProcess(data.allRows, processName);

  const prevRange = getPreviousRange(range.from, range.to);
  data.currentState.dateFrom = prevRange.from;
  data.currentState.dateTo = prevRange.to;
  const prevData = data.aggregateProcess(data.allRows, processName);

  // Baxter's Closed & Partial Closed table tracks case backlog, not a
  // per-period snapshot. On the Monthly tab it follows whichever month is
  // selected (full month, or MTD-capped-at-yesterday if that month is the
  // current real month). On Daily/Weekly tabs, which don't carry a
  // month-scoped range, it stays pinned to current-month MTD.
  let baxterMtdData = null;
  if (processName === 'Baxter') {
    let mtdRange, isMtd;
    if (period === 'monthly') {
      const now = new Date();
      const curMonthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
      if (range.from === curMonthStart) {
        mtdRange = data.computeDefaultRange();
        isMtd = true;
      } else {
        mtdRange = { from: range.from, to: range.to };
        isMtd = false;
      }
    } else {
      mtdRange = data.computeDefaultRange();
      isMtd = true;
    }
    data.currentState.dateFrom = mtdRange.from;
    data.currentState.dateTo = mtdRange.to;
    baxterMtdData = { ...data.aggregateProcess(data.allRows, processName), mtdRange, isMtd };
  }

  data.currentState.dateFrom = range.from;
  data.currentState.dateTo = range.to;
  const isDarkNow = document.documentElement.getAttribute('data-theme') === 'dark';

  data.currentState.dateFrom = origFrom;
  data.currentState.dateTo = origTo;

  const cards = buildKPICards(processData, prevData, processName);
  const topGroups = buildTopStatGroups(processData, processName);
  const label = processName || 'Overall Business Performance';
  const periodLabel = period === 'daily' ? 'Daily Snapshot' : period === 'weekly' ? 'Weekly Summary' : 'Monthly Report';

  const topbarPeriodInfo = document.getElementById('topbarPeriodInfo');
  if (topbarPeriodInfo) {
    topbarPeriodInfo.innerHTML = `
      <span class="tpi-label"><i class="ti ti-calendar-stats"></i> ${periodLabel} — ${label} · ${range.from} → ${range.to}</span>
      <div class="period-tabs" style="display:flex;gap:4px;background:var(--surface2);padding:3px;border-radius:8px;border:1px solid var(--border);">
        <button class="period-tab ${period === 'daily' ? 'active' : ''}" data-period="daily" onclick="setPeriod('daily')">Daily</button>
        <button class="period-tab ${period === 'weekly' ? 'active' : ''}" data-period="weekly" onclick="setPeriod('weekly')">Weekly</button>
        <button class="period-tab ${period === 'monthly' ? 'active' : ''}" data-period="monthly" onclick="setPeriod('monthly')">Monthly</button>
      </div>`;
  }

  container.innerHTML = `
    <div class="section">
      <div class="kpi-grid">${cards}</div>
    </div>

    ${topGroups}

    <div class="panel">
      <div class="panel-header"><i class="ti ti-chart-bar"></i> Agent Productivity — Inbound Answered + Outbound + Email</div>
      <div class="panel-body"><div class="chart-container chart-container-lg" id="agentProductivityChart"></div></div>
    </div>

    <div class="grid-2">
      <div class="panel">
        <div class="panel-header"><i class="ti ti-coffee"></i> Break Duration vs 1-Hour Target — ${range.from === range.to ? 'Total for ' + range.from : 'Daily Average'}
          <span class="insight-badge red" style="margin-left:auto;">${processData.agents.filter(a => a.breakDaysCount > 0 && a.breakVsTargetSec > 0).length} exceeded</span>
        </div>
        <div class="panel-body">
          <div class="chart-container chart-container-sm" id="breakDurationChart"></div>
          ${buildBreakExceededTable(processData.agents)}
        </div>
      </div>

      <div class="panel">
        <div class="panel-header"><i class="ti ti-phone-x"></i> Agent Missed — Inbound (Working Hours) / Outbound</div>
        <div class="panel-body"><div class="chart-container chart-container-sm" id="agentMissedChart"></div></div>
      </div>
    </div>

    <div class="grid-2">
      <div class="panel">
        <div class="panel-header"><i class="ti ti-login-2"></i> Avg Login Duration — Agent Wise</div>
        <div class="panel-body"><div class="chart-container chart-container-sm" id="agentAvgLoginChart"></div></div>
      </div>

      <div class="panel">
        <div class="panel-header"><i class="ti ti-clock-hour-4"></i> Avg Talk Time — Agent Wise</div>
        <div class="panel-body"><div class="chart-container chart-container-sm" id="agentAhtChart"></div></div>
      </div>
    </div>

    ${processName === 'Baxter' ? `
    <div class="panel">
      <div class="panel-header"><i class="ti ti-checklist"></i> Closed &amp; Partial Closed — ${baxterMtdData.isMtd ? 'MTD' : 'Month'} (${baxterMtdData.mtdRange.from} → ${baxterMtdData.mtdRange.to})</div>
      <div class="panel-body">
        ${buildClosedPartialTable(baxterMtdData.agents)}
      </div>
    </div>` : ''}

    ${processName ? `
    <div class="grid-2">
      <div class="panel">
        <div class="panel-header"><i class="ti ti-school"></i> Training Duration &amp; Type — ${range.from === range.to ? range.from : `${range.from} → ${range.to}`}</div>
        <div class="panel-body" id="trainingInsightsBody"><div style="text-align:center;padding:20px;color:var(--muted);">Loading…</div></div>
      </div>

      <div class="panel">
        <div class="panel-header"><i class="ti ti-plug-connected-x"></i> Downtime — from Form Submissions</div>
        <div class="panel-body" id="downtimeInsightsBody"><div style="text-align:center;padding:20px;color:var(--muted);">Loading…</div></div>
      </div>
    </div>` : ''}

    ${processName === 'PSRI' ? `
    <div class="panel">
      <div class="panel-header"><i class="ti ti-calendar-event"></i> Attendance — Roster vs Actual Login (Agent Wise)</div>
      <div class="panel-body" id="attendanceInsightsBody"><div style="text-align:center;padding:20px;color:var(--muted);">Loading…</div></div>
    </div>` : ''}

    ${processName ? `
    <div class="grid-2">
      <div class="panel">
        <div class="panel-header"><i class="ti ti-star"></i> Audit Quality — Agent &amp; Channel Wise</div>
        <div class="panel-body" id="qualityInsightsBody"><div style="text-align:center;padding:20px;color:var(--muted);">Loading…</div></div>
      </div>
      <div class="panel">
        <div class="panel-header"><i class="ti ti-heart-handshake"></i> Appreciation &amp; Escalation — Agent Wise</div>
        <div class="panel-body">
          <div class="chart-container chart-container-sm" id="appreciationEscalationChart"></div>
          <div id="appreciationEscalationTableBody">${buildAppreciationEscalationTable(processData.agents)}</div>
        </div>
      </div>
    </div>` : ''}

    ${processName === 'ResMed' ? `
    <div class="panel">
      <div class="panel-header"><i class="ti ti-phone-outgoing"></i> Outbound Activity — Agent &amp; Activity Wise Connectivity</div>
      <div class="panel-body" id="obActivityInsightsBody"><div style="text-align:center;padding:20px;color:var(--muted);">Loading…</div></div>
    </div>

    <div class="panel">
      <div class="panel-header"><i class="ti ti-shopping-cart"></i> Conversions — Product &amp; Agent Wise</div>
      <div class="panel-body" id="conversionInsightsBody"><div style="text-align:center;padding:20px;color:var(--muted);">Loading…</div></div>
    </div>

    <div class="panel">
      <div class="panel-header"><i class="ti ti-clock-hour-8"></i> Hourly Missed Calls — Bifurcation by Type</div>
      <div class="panel-body" style="height:300px;"><canvas id="hourlyMissedChart"></canvas></div>
    </div>` : ''}

    ${processName === 'PSRI' ? `
    <div class="panel">
      <div class="panel-header"><i class="ti ti-calendar-event"></i> IB Calls vs CRM Cases vs Appointments — Agent Wise</div>
      <div class="panel-body" style="height:300px;"><canvas id="ibCasesAppointmentsChart"></canvas></div>
    </div>

    <div class="grid-3">
      <div class="panel">
        <div class="panel-header"><i class="ti ti-users"></i> Leads Management — Agent Wise</div>
        <div class="panel-body"><div class="chart-container" id="psriLeadsByAgentChart"></div></div>
      </div>

      <div class="panel">
        <div class="panel-header"><i class="ti ti-calendar-x"></i> No Show — Agent Wise</div>
        <div class="panel-body"><div class="chart-container" id="psriNoShowByAgentChart"></div></div>
      </div>

      <div class="panel">
        <div class="panel-header"><i class="ti ti-phone-outgoing"></i> OB Follow-ups on IB Calls — Agent Wise</div>
        <div class="panel-body"><div class="chart-container" id="psriObFollowupsByAgentChart"></div></div>
      </div>
    </div>` : ''}


    <div class="grid-2">
      ${processData.agents.some(a => (a.hangupIB || 0) + (a.hangupOB || 0) > 0) ? `
      <div class="panel">
        <div class="panel-header"><i class="ti ti-phone-pause"></i> Agent Hangup — Inbound / Outbound (≤10s)</div>
        <div class="panel-body"><div class="chart-container chart-container-sm" id="agentHangupChart"></div></div>
      </div>` : ''}
      ${processName === 'LOTS' ? `
      <div class="panel">
        <div class="panel-header"><i class="ti ti-git-compare"></i> Fresh Calls — CDR Notes vs CRM Logged</div>
        <div class="panel-body"><div class="chart-container chart-container-sm" id="freshCallsChart"></div></div>
      </div>` : ''}
    </div>

    ${['Facility', 'VMM', 'Nihon', 'Infres'].includes(processName) ? `
    <div class="grid-2">
      <div class="panel">
        <div class="panel-header"><i class="ti ti-phone-incoming"></i> Answered Calls vs CRM Case Logged — Agent Wise</div>
        <div class="panel-body" style="height:300px;"><canvas id="facilityCallCasesChart"></canvas></div>
      </div>
      <div class="panel">
        <div class="panel-header"><i class="ti ti-mail"></i> E-mail vs CRM E-mail Case Logged — Agent Wise</div>
        <div class="panel-body" style="height:300px;"><canvas id="facilityEmailCasesChart"></canvas></div>
      </div>
    </div>` : ''}

    ${['Facility', 'VMM', 'Nihon'].includes(processName) ? `
    <div class="panel">
      <div class="panel-header"><i class="ti ti-send"></i> Email Sent — Agent Wise</div>
      <div class="panel-body" style="height:280px;"><canvas id="emailSentAgentChart"></canvas></div>
    </div>` : ''}

    ${processName === 'ResMed' ? `
    <div class="grid-2">
      <div class="panel">
        <div class="panel-header"><i class="ti ti-bed"></i> HST Counts — Lead Source Wise</div>
        <div class="panel-body" style="height:380px;"><canvas id="hstCountsChart"></canvas></div>
      </div>

      <div class="panel">
        <div class="panel-header"><i class="ti ti-table"></i> HST Allocation Report — Open Count (Agent & Month Wise)</div>
        <div class="panel-body" style="height:380px;overflow-y:auto;" id="hstAllocationOpenTable"></div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-header"><i class="ti ti-phone-outgoing"></i> HST Follow Up Status</div>
      <div class="panel-body" style="height:460px;"><canvas id="hstFollowUpChart"></canvas></div>
    </div>

    <div class="panel">
      <div class="panel-header"><i class="ti ti-alert-triangle"></i> Closed — Conversion Issues</div>
      <div class="panel-body" style="height:340px;"><canvas id="hstConversionIssuesChart"></canvas></div>
    </div>` : ''}`;

  // Exposes when this render's async work (chart batch + tracker-insights
  // fetch) has actually finished, so a screenshot/PDF export triggered right
  // after navigating here can wait instead of capturing mid-render (blank
  // charts, "No X logged" showing before data has even arrived).
  const chartsReady = new Promise((resolveCharts) => {
  setTimeout(() => {
    const charts = window.CHARTS;
    const obNoAnswer = Math.max(0, (processData.outboundAll || 0) - (processData.obAnswered || 0));
    // Working-hours-only, same reasoning as Missed Call % -- a call that
    // arrived outside working hours isn't a real IB offer to bifurcate.
    charts.renderStatBar('statChartIB', ['Total', 'Answered', 'Missed'],
      [(processData.inboundAnswered || 0) + (processData.missedWorkingHours || 0), processData.inboundAnswered || 0, processData.missedWorkingHours || 0],
      ['rgba(37,99,235,0.75)', 'rgba(5,150,105,0.75)', 'rgba(220,38,38,0.75)'], isDarkNow);
    const obDialedTotal = processData.outboundAll || 1;
    charts.renderStatBar('statChartOB', ['Dialed', 'Answered', 'No Answer'],
      [processData.outboundAll || 0, processData.obAnswered || 0, obNoAnswer],
      ['rgba(37,99,235,0.75)', 'rgba(5,150,105,0.75)', 'rgba(217,119,6,0.75)'], isDarkNow,
      (v, i) => i === 0 ? v : `${v} (${Math.round(v / obDialedTotal * 100)}%)`);
    charts.renderStatBar('statChartAHTAvg', ['IB Avg', 'OB Avg'],
      [processData.ahtInboundSec || 0, processData.ahtOutboundSec || 0],
      ['rgba(37,99,235,0.75)', 'rgba(234,88,12,0.75)'], isDarkNow, v => secondsToHms(v));
    charts.renderStatBar('statChartAHTTotal', ['IB Total', 'OB Total'],
      [processData.ibTalkTimeSec || 0, processData.obTalkTimeSec || 0],
      ['rgba(37,99,235,0.75)', 'rgba(234,88,12,0.75)'], isDarkNow, v => secondsToHms(v));
    // Working-hours-only, same scoping as Missed Call % -- a call that arrived
    // when nobody was supposed to be working isn't a real Agent/IVR/Queue/
    // Service failure to attribute.
    const missedDetailVals = [processData.agentMissedIbWh || 0, processData.ivrMissedWh || 0, processData.queueMissedWh || 0, processData.serviceMissedWh || 0];
    // % is out of IB Offered (Working Hours) -- the working-hours-scoped
    // denominator, not the sum of these 4 missed types -- e.g. 3 agent-missed
    // out of 84 working-hours-offered calls is 4%, not 10%.
    const missedDetailDenominator = processData.ibOfferedWorkingHours || 1;
    charts.renderStatBar('statChartMissed', ['Agent', 'IVR', 'Queue', 'Service'],
      missedDetailVals,
      ['rgba(220,38,38,0.75)', 'rgba(217,119,6,0.75)', 'rgba(124,58,237,0.75)', 'rgba(8,145,178,0.75)'], isDarkNow,
      v => `${v} (${Math.round(v / missedDetailDenominator * 100)}%)`);
    charts.renderStatBar('statChartMissedHours', ['WH', 'NWH'],
      [processData.missedWorkingHours || 0, processData.missedNonWorkingHours || 0],
      ['rgba(220,38,38,0.75)', 'rgba(107,114,128,0.75)'], isDarkNow);
    charts.renderAgentProductivity('agentProductivityChart', processData.agents, isDarkNow);
    charts.renderBreakDuration('breakDurationChart', processData.agents, isDarkNow);
    charts.renderAgentMissed('agentMissedChart', processData.agentMissedBreakdown, isDarkNow);
    charts.renderAgentAvgLogin('agentAvgLoginChart', processData.agents, isDarkNow);
    charts.renderAgentAht('agentAhtChart', processData.agents, isDarkNow);
    if (document.getElementById('agentHangupChart')) charts.renderAgentHangup('agentHangupChart', processData.agents, isDarkNow);
    if (document.getElementById('emailSentAgentChart')) charts.renderEmailSentAgentWise('emailSentAgentChart', processData.agents, isDarkNow);
    if (document.getElementById('appreciationEscalationChart')) charts.renderAppreciationEscalation('appreciationEscalationChart', processData.agents, isDarkNow);
    animateCounters();
    observeScroll();
    resolveCharts();
  }, 80);
  });

  // Agent Productivity is fed by up to 3 independent async sources (initial
  // combined_summary render, live email-productivity override, a
  // process-specific extras webhook) that can resolve in any order -- track
  // their contributions in shared state and re-render from here each time
  // one arrives, so whichever finishes last never clobbers what an earlier
  // one already added.
  let liveEmailAgents = null;
  let productivityExtras = null;
  function renderProductivityChart() {
    if (!document.getElementById('agentProductivityChart')) return;
    window.CHARTS.renderAgentProductivity('agentProductivityChart', liveEmailAgents || processData.agents, isDarkNow, productivityExtras || undefined);
  }

  // Training/Downtime tables below still show range totals (unchanged) -- only
  // the two "Avg ... by Agent" charts need a per-day average, computed here by
  // dividing each row's durationSec by that agent's active-day count from
  // processData.agents (same dayCount Avg Break/Login already use) before
  // handing off to the chart, which just sums what it's given.
  const dayCountByAgent = new Map(processData.agents.map(a => [a.agent, a.breakDaysCount || 1]));
  const toAvgRows = rows => (rows || []).map(r => ({ ...r, durationSec: r.durationSec / (dayCountByAgent.get(r.agent) || 1) }));

  const insightsReady = processName
    ? data.fetchTrackerInsights(processName, range.from, range.to).then(insights => {
      const trainingEl = document.getElementById('trainingInsightsBody');
      const qualityEl = document.getElementById('qualityInsightsBody');
      const downtimeEl = document.getElementById('downtimeInsightsBody');
      const conversionEl = document.getElementById('conversionInsightsBody');
      const obActivityEl = document.getElementById('obActivityInsightsBody');
      if (trainingEl) {
        trainingEl.innerHTML = buildTrainingInsights(insights.training);
        if (insights.training && insights.training.length) window.CHARTS.renderTrainingByAgent('trainingByAgentChart', toAvgRows(insights.training), isDarkNow);
      }
      if (qualityEl) {
        qualityEl.innerHTML = buildQualityInsights(insights.quality, insights.qualityBreakdown);
        if (insights.quality && insights.quality.length) window.CHARTS.renderQualityRatio('qualityRatioChart', insights.quality, isDarkNow);
      }
      if (downtimeEl) {
        downtimeEl.innerHTML = buildDowntimeInsights(insights.downtime);
        if (insights.downtime && insights.downtime.length) window.CHARTS.renderDowntimeByAgent('downtimeByAgentChart', toAvgRows(insights.downtime), isDarkNow);
      }
      if (conversionEl) conversionEl.innerHTML = buildConversionInsights(insights.conversions);
      if (obActivityEl) {
        obActivityEl.innerHTML = buildObActivityInsights(insights.obActivity);
        if (insights.obActivity && insights.obActivity.length) renderObActivityCharts(insights.obActivity, isDarkNow);
      }
      // Live email counts (from email_tagged_daily, no next-day lag) override the
      // Sheet-sourced emailsHandled per agent wherever they're available, feeding
      // both the Agent Productivity chart and the Emails Handled KPI card.
      if (insights.emailProductivity && insights.emailProductivity.length) {
        const liveEmailByAgent = new Map(insights.emailProductivity.map(e => [e.agent, e.totalEmails]));
        liveEmailAgents = processData.agents.map(a =>
          liveEmailByAgent.has(a.agent) ? { ...a, emailsHandled: liveEmailByAgent.get(a.agent) } : a
        );
        renderProductivityChart();
        const liveTotal = insights.emailProductivity.reduce((s, e) => s + e.totalEmails, 0);
        const countEl = document.getElementById('emailsHandledCount');
        if (countEl) countEl.textContent = liveTotal;
      }
      if (document.getElementById('hourlyMissedChart')) window.CHARTS.renderHourlyMissed('hourlyMissedChart', insights.hourlyMissed, isDarkNow);
      if (document.getElementById('freshCallsChart')) window.CHARTS.renderFreshCallsComparison('freshCallsChart', insights.freshCallsComparison, isDarkNow);
      if (document.getElementById('facilityCallCasesChart')) window.CHARTS.renderFacilityCallCases('facilityCallCasesChart', processData.agents, insights.stgTagging, isDarkNow);
      if (document.getElementById('facilityEmailCasesChart')) window.CHARTS.renderFacilityEmailCases('facilityEmailCasesChart', processData.agents, isDarkNow);
      if (document.getElementById('ibCasesAppointmentsChart')) window.CHARTS.renderIBCasesAppointments('ibCasesAppointmentsChart', processData.agents, insights.psriAppointments, insights.psriCrmCases, insights.psriIncompleteCases, isDarkNow);
      // Appreciation/Escalation counts override combined_summary's precomputed
      // ones with this live activity_tracker read (see fetchTrackerInsights) --
      // CRM escalation sub-breakdown (Open/Pending Field/Pending RHC) stays
      // from processData.agents since that's sourced from crm_daily_summary,
      // not activity_tracker, and this endpoint doesn't touch it.
      if ((insights.appreciation && insights.appreciation.length) || (insights.escalation && insights.escalation.length)) {
        const apprByAgent = new Map((insights.appreciation || []).map(a => [a.agent, a.count]));
        const escByAgent = new Map((insights.escalation || []).map(a => [a.agent, a.count]));
        const liveAeAgents = processData.agents.map(a => ({
          ...a,
          appreciationCount: apprByAgent.has(a.agent) ? apprByAgent.get(a.agent) : (a.appreciationCount || 0),
          escalationCount: escByAgent.has(a.agent) ? escByAgent.get(a.agent) : (a.escalationCount || 0)
        }));
        const aeTableEl = document.getElementById('appreciationEscalationTableBody');
        if (aeTableEl) aeTableEl.innerHTML = buildAppreciationEscalationTable(liveAeAgents);
        if (document.getElementById('appreciationEscalationChart')) window.CHARTS.renderAppreciationEscalation('appreciationEscalationChart', liveAeAgents, isDarkNow);
      }
    })
    : Promise.resolve();

  // PSRI Leads Management / No Show / OB Follow-ups -- agent-wise, separate
  // fetch since it comes from its own 3 tables (synced from Excel, not
  // combined_summary), scoped to the dashboard's selected date range.
  const psriObDetailReady = processName === 'PSRI'
    ? data.fetchPsriObDetail(range.from, range.to).then(rows => {
      renderPsriObDetailPanel('psriLeadsByAgentChart', rows, 'Leads', ['Total', 'Connected', 'Booked+Visited'], isDarkNow);
      renderPsriObDetailPanel('psriNoShowByAgentChart', rows, 'No Show', ['Total', 'Connected', 'Already Visited', 'Rescheduled'], isDarkNow);
      renderPsriObDetailPanel('psriObFollowupsByAgentChart', rows, 'OB Followups', ['Total', 'Connected', 'Booked+Already Visited'], isDarkNow);
    })
    : Promise.resolve();

  // PSRI Attendance -- Roster vs actual login, read live from Excel on every
  // request (no staging table, see psri_attendance_webhook.json/fetchPsriAttendance).
  const psriAttendanceReady = processName === 'PSRI'
    ? data.fetchPsriAttendance(range.from, range.to).then(attendance => {
      const attendanceEl = document.getElementById('attendanceInsightsBody');
      if (attendanceEl) attendanceEl.innerHTML = buildAttendanceInsights(attendance);
      // Override the KPI card's fixed-9:30 count/label with the roster-based figure.
      if (attendance && attendance.length) {
        const lateDays = attendance.reduce((s, a) => s + (a.isLate ? a.count : 0), 0);
        const shiftDays = attendance.reduce((s, a) => s + (a.isLate !== null ? a.count : 0), 0);
        const countEl = document.getElementById('lateLoginCount');
        const subEl = document.getElementById('lateLoginSub');
        if (countEl) countEl.textContent = lateDays;
        if (subEl) subEl.textContent = `${lateDays} of ${shiftDays} shift-days · vs each day's own roster start`;

        // Total Rostered / Total Logged In / Late Logins -- rostered-days
        // count (excludes Week Off/Leave rows with no real shift window),
        // not headcount, so a multi-day range sums agent-days the same way
        // shiftDays/lateDays above do. Logged In is scoped to rostered
        // people only (hasShift && loggedIn) -- a logged-in agent with no
        // roster shift entered that day (TL data-entry gap) shouldn't be
        // able to push this above Rostered.
        const totalRostered = attendance.reduce((s, a) => s + (a.hasShift ? a.count : 0), 0);
        const totalLoggedIn = attendance.reduce((s, a) => s + (a.hasShift && a.loggedIn ? a.count : 0), 0);
        if (document.getElementById('statChartAttendance')) {
          window.CHARTS.renderStatBar('statChartAttendance', ['Rostered', 'Logged In', 'Late'],
            [totalRostered, totalLoggedIn, lateDays],
            ['rgba(37,99,235,0.75)', 'rgba(5,150,105,0.75)', 'rgba(220,38,38,0.75)'], isDarkNow);
        }
      }
    })
    : Promise.resolve();

  // HST Fulfilment (ResMed only) -- separate fetch/render chain since its data
  // shape doesn't fit the generic tracker-insights pipeline above.
  // Only "HST Counts -- Lead Source Wise" is scoped to the dashboard's
  // selected date range (by Create Date); Follow Up Status and Closed --
  // Conversion Issues always show all-time data, so fetch everything once
  // unfiltered and date-slice client-side just for the Counts chart.
  const hstReady = processName === 'ResMed'
    ? data.fetchHstSummary().then(hstRows => {
      const hstRowsInRange = hstRows.filter(r => r.date && r.date >= range.from && r.date <= range.to);
      if (document.getElementById('hstCountsChart')) window.CHARTS.renderHstCountsByLeadSource('hstCountsChart', hstRowsInRange, isDarkNow);
      if (document.getElementById('hstFollowUpChart')) window.CHARTS.renderHstFollowUpStatus('hstFollowUpChart', hstRows, isDarkNow);
      if (document.getElementById('hstConversionIssuesChart')) window.CHARTS.renderHstClosedConversionIssues('hstConversionIssuesChart', hstRows, isDarkNow);
    })
    : Promise.resolve();

  // HST Allocation Report — Open Count (Agent & Month wise), a separate
  // sheet/webhook from the HST Fulfilment charts above. Always all-time
  // (not scoped to the dashboard's date range) since it's a month-over-month
  // view, not a single-period one. Table only -- no chart version (removed
  // per request, the pivot table replaced it in the side-by-side row).
  const hstAllocationReady = processName === 'ResMed'
    ? data.fetchHstAllocationReport().then(rows => {
      buildHstOpenAgentMonthTable('hstAllocationOpenTable', rows);
    })
    : Promise.resolve();

  // VMM Agent Productivity extras (Case Update / Case Logged Email /
  // Resolved / Reminder) -- live from VMM's own CRM database, VMM only.
  const vmmProductivityReady = processName === 'VMM'
    ? data.fetchVmmProductivity(range.from, range.to).then(rows => {
      const byAgent = new Map();
      rows.forEach(r => {
        const cur = byAgent.get(r.agent) || { caseUpdate: 0, caseLoggedEmail: 0, resolved: 0, reminder: 0 };
        cur.caseUpdate += Number(r.caseUpdate) || 0;
        cur.caseLoggedEmail += Number(r.caseLoggedEmail) || 0;
        cur.resolved += Number(r.resolved) || 0;
        cur.reminder += Number(r.reminder) || 0;
        byAgent.set(r.agent, cur);
      });
      productivityExtras = {
        byAgent, removeEmailHandled: true,
        fields: [
          { key: 'caseUpdate', label: 'Case Update', color: 'rgba(124,58,237,0.75)' },
          { key: 'caseLoggedEmail', label: 'Case Logged (Email)', color: 'rgba(220,38,38,0.75)' },
          { key: 'resolved', label: 'Resolved/Closed', color: 'rgba(16,185,129,0.75)' },
          { key: 'reminder', label: 'Reminder', color: 'rgba(245,158,11,0.75)' },
          { key: 'nonTrading', label: 'Non Trading', color: 'rgba(107,114,128,0.75)' }
        ]
      };
      renderProductivityChart();
    })
    : Promise.resolve();

  // Nihon Agent Productivity extras (Resolved / Cases Logged (Email) /
  // Reassigned / Case Update) -- live from Nihon's own MySQL database
  // (Case Update reads from calls.crm_daily_summary, which already combines
  // both Nihon CRMs), Nihon only.
  const nihonProductivityReady = processName === 'Nihon'
    ? data.fetchNihonProductivity(range.from, range.to).then(rows => {
      const byAgent = new Map();
      rows.forEach(r => {
        const cur = byAgent.get(r.agent) || { caseLoggedEmail: 0, resolved: 0, reassigned: 0, caseUpdate: 0 };
        cur.caseLoggedEmail += Number(r.caseLoggedEmail) || 0;
        cur.resolved += Number(r.resolved) || 0;
        cur.reassigned += Number(r.reassigned) || 0;
        cur.caseUpdate += Number(r.caseUpdate) || 0;
        byAgent.set(r.agent, cur);
      });
      productivityExtras = {
        byAgent, removeEmailHandled: false,
        fields: [
          { key: 'resolved', label: 'Resolved', color: 'rgba(16,185,129,0.75)' },
          { key: 'caseLoggedEmail', label: 'Cases Logged (Email)', color: 'rgba(220,38,38,0.75)' },
          { key: 'caseUpdate', label: 'Case Update', color: 'rgba(37,99,235,0.75)' },
          { key: 'reassigned', label: 'Reassigned', color: 'rgba(124,58,237,0.75)' }
        ]
      };
      renderProductivityChart();
    })
    : Promise.resolve();

  // Infres Agent Productivity extras (Cases Logged (Email) / Case Update) --
  // live from Infres's own MySQL database, Infres only.
  const infresProductivityReady = processName === 'Infres'
    ? data.fetchInfresProductivity(range.from, range.to).then(rows => {
      const byAgent = new Map();
      rows.forEach(r => {
        const cur = byAgent.get(r.agent) || { caseLoggedEmail: 0, caseUpdate: 0 };
        cur.caseLoggedEmail += Number(r.caseLoggedEmail) || 0;
        cur.caseUpdate += Number(r.caseUpdate) || 0;
        byAgent.set(r.agent, cur);
      });
      productivityExtras = {
        byAgent, removeEmailHandled: false,
        fields: [
          { key: 'caseLoggedEmail', label: 'Cases Logged (Email)', color: 'rgba(220,38,38,0.75)' },
          { key: 'caseUpdate', label: 'Case Update', color: 'rgba(124,58,237,0.75)' }
        ]
      };
      renderProductivityChart();
    })
    : Promise.resolve();

  data.dashboardRenderReady = Promise.all([chartsReady, insightsReady, psriObDetailReady, psriAttendanceReady, hstReady, hstAllocationReady, vmmProductivityReady, nihonProductivityReady, infresProductivityReady]);
}

/* ── AGENT BENCHMARK ── */
function renderAgents() {
  const container = document.getElementById('viewAgents');
  if (!container) return;
  const data = window.APP_DATA;
  const processName = data.currentState.selectedProcess;
  const processData = data.aggregateProcess(data.allRows, processName);
  const benchmark = data.getBenchmarkData(data.allRows);
  const isDarkNow = document.documentElement.getAttribute('data-theme') === 'dark';

  const topIntra = processData.agents?.slice(0, 8) || [];
  const topCross = benchmark.topOverall || [];

  container.innerHTML = `
    <div class="grid-2 mb-4">
      <div class="panel">
        <div class="panel-header"><i class="ti ti-crown"></i> Intra-Process: Top Agents (${processName || 'All'})</div>
        <div class="panel-body"><div class="chart-container" id="intraAgentChart"></div></div>
      </div>
      <div class="panel">
        <div class="panel-header"><i class="ti ti-globe"></i> Cross-Process: Global Top 10</div>
        <div class="panel-body"><div class="chart-container" id="crossAgentChart"></div></div>
      </div>
    </div>

    <div class="grid-2 mb-4">
      <div class="panel">
        <div class="panel-header"><i class="ti ti-heatmap"></i> Occupancy Heatmap</div>
        <div class="panel-body"><div class="chart-container" id="occupancyHeatmap"></div></div>
      </div>
      <div class="panel">
        <div class="panel-header"><i class="ti ti-heatmap"></i> Missed Rate Heatmap</div>
        <div class="panel-body"><div class="chart-container" id="missedHeatmap"></div></div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-header"><i class="ti ti-chart-infographic"></i> Global Agent Ranking (All Processes)</div>
      <div class="panel-body" style="max-height:400px;overflow-y:auto;">
        ${buildGlobalRankingTable(benchmark.allRanked)}
      </div>
    </div>`;

  setTimeout(() => {
    const charts = window.CHARTS;
    charts.renderAgentRanking('intraAgentChart', topIntra, isDarkNow);
    charts.renderAgentRanking('crossAgentChart', topCross, isDarkNow);
    charts.renderAgentHeatmap('occupancyHeatmap', topIntra, 'occupancy', 'Occupancy %', isDarkNow);
    charts.renderAgentHeatmap('missedHeatmap', topIntra, 'missedRate', 'Missed Rate %', isDarkNow);
    observeScroll();
  }, 50);
}

/* ── AI INSIGHTS ── */
function renderInsights() {
  const container = document.getElementById('viewInsights');
  if (!container) return;
  const data = window.APP_DATA;
  const processName = data.currentState.selectedProcess;
  const processData = data.aggregateProcess(data.allRows, processName);
  const benchmark = data.getBenchmarkData(data.allRows);
  const timeSeries = data.getTimeSeries(data.allRows, processName);
  const insights = window.AI_INSIGHTS.generateAll(processData, benchmark, timeSeries);

  const sixSigma = insights.sixSigma || {};
  const sigmaPct = Math.min((sixSigma.sigmaLevel || 1) / 6 * 100, 100);
  const sigmaColor = sixSigma.sigmaLevel >= 5 ? 'var(--accent2)' : sixSigma.sigmaLevel >= 4 ? 'var(--accent3)' : 'var(--accent4)';

  const leadershipHtml = (insights.leadership || []).map(l => `
    <div class="insight-card">
      <div class="insight-icon" style="background:rgba(124,58,237,0.1);color:var(--accent5);"><i class="ti ti-brain"></i></div>
      <h4>${l.framework}</h4>
      <p>${l.insight}</p>
    </div>`).join('');

  const trainingHtml = (insights.training || []).map(t => `
    <div class="insight-card" style="${t.priority === 'High' ? 'border-left:3px solid var(--accent4);' : t.priority === 'Medium' ? 'border-left:3px solid var(--accent3);' : 'border-left:3px solid var(--accent);'}">
      <div class="flex flex-between mb-2">
        <h4><i class="ti ti-${t.priority === 'High' ? 'alert-triangle' : t.priority === 'Medium' ? 'clock' : 'info-circle'}" style="color:${t.priority === 'High' ? 'var(--accent4)' : t.priority === 'Medium' ? 'var(--accent3)' : 'var(--accent)'};"></i> ${t.issue}</h4>
        <span class="insight-badge ${t.priority === 'High' ? 'red' : t.priority === 'Medium' ? 'amber' : 'blue'}">${t.priority}</span>
      </div>
      <p style="font-size:12px;margin-bottom:4px;"><strong>Agent(s):</strong> ${t.agent}</p>
      <p style="font-size:11px;color:var(--muted);">${t.desc}</p>
    </div>`).join('');

  const wasteHtml = (insights.leanWaste || []).map(w => `
    <div class="insight-card">
      <h4><i class="ti ti-trash" style="color:var(--accent4);"></i> ${w.type}</h4>
      <p>${w.desc}</p>
    </div>`).join('');

  const factRows = (insights.facts || []).map(f => `
    <div class="insight-card" style="display:flex;align-items:flex-start;gap:10px;padding:12px 14px;">
      <i class="ti ${f.icon}" style="font-size:18px;color:${f.type === 'danger' ? 'var(--accent4)' : f.type === 'warning' ? 'var(--accent3)' : f.type === 'success' ? 'var(--accent2)' : 'var(--accent)'};flex-shrink:0;margin-top:1px;"></i>
      <div><h4 style="font-size:12px;">${f.title}</h4><p style="font-size:11px;color:var(--muted);">${f.desc}</p></div>
    </div>`).join('');

  const swot = insights.swot || {};
  const swotHtml = `
    <div class="grid-2" style="grid-template-columns:1fr 1fr;">
      <div class="insight-card" style="border-left:3px solid var(--accent2);">
        <h4 style="color:var(--accent2);">✅ Strengths</h4>
        <ul style="font-size:11px;color:var(--muted);padding-left:14px;margin-top:6px;">${(swot.strengths || []).map(s => `<li style="margin-bottom:3px;">${s}</li>`).join('')}</ul>
      </div>
      <div class="insight-card" style="border-left:3px solid var(--accent4);">
        <h4 style="color:var(--accent4);">⚠️ Weaknesses</h4>
        <ul style="font-size:11px;color:var(--muted);padding-left:14px;margin-top:6px;">${(swot.weaknesses || []).map(s => `<li style="margin-bottom:3px;">${s}</li>`).join('')}</ul>
      </div>
      <div class="insight-card" style="border-left:3px solid var(--accent);">
        <h4 style="color:var(--accent);">💡 Opportunities</h4>
        <ul style="font-size:11px;color:var(--muted);padding-left:14px;margin-top:6px;">${(swot.opportunities || []).map(s => `<li style="margin-bottom:3px;">${s}</li>`).join('')}</ul>
      </div>
      <div class="insight-card" style="border-left:3px solid var(--accent3);">
        <h4 style="color:var(--accent3);">🔴 Threats</h4>
        <ul style="font-size:11px;color:var(--muted);padding-left:14px;margin-top:6px;">${(swot.threats || []).map(s => `<li style="margin-bottom:3px;">${s}</li>`).join('')}</ul>
      </div>
    </div>`;

  container.innerHTML = `
    <div class="section">
      <div class="section-header">
        <div class="section-title"><i class="ti ti-chart-infographic"></i> Lean Six Sigma Dashboard</div>
      </div>
      <div class="grid-2 mb-4">
        <div class="panel">
          <div class="panel-header"><i class="ti ti-target"></i> Six Sigma Metrics</div>
          <div class="panel-body">
            <div style="display:flex;align-items:center;gap:24px;">
              <div class="sigma-meter">
                <div class="sigma-ring">
                  <svg width="120" height="120">
                    <circle cx="60" cy="60" r="52" fill="none" stroke="var(--surface3)" stroke-width="8"/>
                    <circle cx="60" cy="60" r="52" fill="none" stroke="${sigmaColor}" stroke-width="8"
                      stroke-dasharray="${sigmaPct} ${100 - sigmaPct}"
                      stroke-dashoffset="25" stroke-linecap="round"/>
                  </svg>
                  <span class="sigma-value" style="color:${sigmaColor};">${sixSigma.sigmaLevel || '—'}σ</span>
                </div>
                <span class="sigma-label">Sigma Level</span>
                <div class="sigma-scale">
                  ${[1,2,3,4,5,6].map(s => `<div class="sigma-step" style="background:${s <= (sixSigma.sigmaLevel || 1) ? sigmaColor : 'var(--surface3)'};"></div>`).join('')}
                </div>
              </div>
              <div style="flex:1;">
                <div class="stat-ring mb-3">
                  <div class="stat-ring-circle" style="background:rgba(5,150,105,0.1);color:var(--accent2);">${sixSigma.yield || 0}%</div>
                  <div class="stat-ring-info">
                    <h3>${sixSigma.yield || 0}%</h3>
                    <p>Process Yield</p>
                  </div>
                </div>
                <div><strong>DPMO:</strong> ${(sixSigma.dpmo || 0).toLocaleString()} defects per million opportunities</div>
                <div><strong>Defects:</strong> ${sixSigma.defects || 0} out of ${sixSigma.opportunities || 0} opportunities</div>
              </div>
            </div>
          </div>
        </div>
        <div class="panel">
          <div class="panel-header"><i class="ti ti-trending-up"></i> Forecast & Projection</div>
          <div class="panel-body">
            <p>${insights.forecast?.summary || 'Insufficient data for forecasting.'}</p>
            ${insights.forecast?.nextMonth !== null ? `
            <div class="stat-ring" style="margin-top:12px;">
              <div class="stat-ring-circle" style="background:rgba(37,99,235,0.1);color:var(--accent);font-size:16px;">${insights.forecast.nextMonth}</div>
              <div class="stat-ring-info">
                <h3>${insights.forecast.nextMonth}</h3>
                <p>Projected inbound (next period)</p>
              </div>
            </div>` : ''}
            <div style="margin-top:8px;font-size:11px;color:var(--muted);">
              ${insights.forecast?.trend ? `Trend: ${insights.forecast.trend} | R²: ${insights.forecast.r2}%` : ''}
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="section">
      <div class="section-header">
        <div class="section-title"><i class="ti ti-bulb"></i> AI-Generated Facts</div>
      </div>
      <div class="grid-2" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr));">${factRows}</div>
    </div>

    <div class="section">
      <div class="section-header">
        <div class="section-title"><i class="ti ti-brain"></i> Leadership Methodology Insights</div>
      </div>
      <div class="grid-2" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr));">${leadershipHtml}</div>
    </div>

    <div class="section">
      <div class="section-header">
        <div class="section-title"><i class="ti ti-school"></i> Training Needs Analysis</div>
      </div>
      <div class="grid-2" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr));">${trainingHtml || '<p>No training needs identified.</p>'}</div>
    </div>

    <div class="grid-2 mb-4">
      <div class="panel">
        <div class="panel-header"><i class="ti ti-trash"></i> Lean Waste (MUDA) Analysis</div>
        <div class="panel-body">
          <div class="grid-2" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));">${wasteHtml || '<p>No waste identified.</p>'}</div>
        </div>
      </div>
      <div class="panel">
        <div class="panel-header"><i class="ti ti-arrows-shuffle"></i> Benchmark Comparisons</div>
        <div class="panel-body">
          ${(insights.comparisons || []).map(c => `<div class="insight-card mb-2" style="padding:10px 12px;"><h4 style="font-size:12px;">${c.title}</h4><p style="font-size:11px;color:var(--muted);">${c.desc}</p></div>`).join('')}
        </div>
      </div>
    </div>

    <div class="section">
      <div class="section-header">
        <div class="section-title"><i class="ti ti-analyze"></i> SWOT Analysis</div>
      </div>
      ${swotHtml}
    </div>`;

  setTimeout(() => observeScroll(), 50);
}

/* ── CHATBOT ── */
function renderChatbot() {
  const container = document.getElementById('viewChatbot');
  if (!container) return;
  container.innerHTML = `
    <div class="chatbot-container">
      <div class="chatbot-header">
        <i class="ti ti-message-chatbot"></i>
        <div>
          <h2>Analytics Assistant</h2>
          <p>Ask anything about your call center data</p>
        </div>
      </div>
      <div class="chatbot-messages" id="chatMessages"></div>
      <div class="chatbot-suggestions" id="chatSuggestions"></div>
      <div class="chatbot-input">
        <input type="text" id="chatInput" placeholder="Ask a question..." autocomplete="off">
        <button onclick="sendChatMessage()"><i class="ti ti-arrow-up"></i></button>
      </div>
    </div>`;

  window.CHATBOT.chartCounter = 0;
  window.CHATBOT.init();

  const suggestions = ['Top 5 agents', 'Compare processes', 'Show missed call trend', 'Training needs', 'Six Sigma metrics', 'Performance storyboard', 'Forecast next month', 'SWOT analysis'];
  const sugContainer = document.getElementById('chatSuggestions');
  sugContainer.innerHTML = suggestions.map(s => `<span class="chat-suggestion" onclick="document.getElementById('chatInput').value='${s}';sendChatMessage();">${s}</span>`).join('');

  document.getElementById('chatInput').addEventListener('keydown', e => {
    if (e.key === 'Enter') sendChatMessage();
  });
}

function sendChatMessage() {
  const input = document.getElementById('chatInput');
  const msg = input.value.trim();
  if (!msg) return;
  input.value = '';
  window.CHATBOT.process(msg);
}

/* ══════════════════════════════════════════════════
   BUILDERS
   ══════════════════════════════════════════════════ */

/* Status classifier for a 0-100 percentage metric against a green/amber/red target */
function pctStatus(pct, { good, warn, higherIsBetter }) {
  if (higherIsBetter) {
    if (pct >= good) return 'green';
    if (pct >= warn) return 'amber';
    return 'red';
  }
  if (pct <= good) return 'green';
  if (pct <= warn) return 'amber';
  return 'red';
}

/* Trend badge for metrics with no fixed target — compares to the previous equal-length period */
function trendBadge(current, previous) {
  if (previous === null || previous === undefined || previous <= 0) return { arrow: '—', pct: null, cls: 'neutral' };
  const change = ((current - previous) / previous) * 100;
  if (change > 0.5) return { arrow: '▲', pct: change.toFixed(1), cls: 'up' };
  if (change < -0.5) return { arrow: '▼', pct: Math.abs(change).toFixed(1), cls: 'down' };
  return { arrow: '—', pct: '0.0', cls: 'neutral' };
}

const STATUS_COLORS = { green: 'var(--accent2)', amber: 'var(--accent3)', red: 'var(--accent4)' };
const STATUS_BG = { green: 'rgba(5,150,105,0.08)', amber: 'rgba(217,119,6,0.08)', red: 'rgba(220,38,38,0.08)' };
const STATUS_ICON = { green: 'circle-check', amber: 'alert-triangle', red: 'alert-octagon' };

function buildStatusCard(c) {
  return `<div class="kpi-card status-${c.status}">
      <div class="kpi-accent" style="background:${STATUS_COLORS[c.status]};"></div>
      <div class="kpi-header">
        <div class="kpi-icon-wrap" style="background:${STATUS_BG[c.status]};color:${STATUS_COLORS[c.status]};"><i class="ti ${c.icon}"></i></div>
        <span class="kpi-badge ${c.status === 'green' ? 'up' : c.status === 'red' ? 'down' : 'neutral'}"><i class="ti ti-${STATUS_ICON[c.status]}"></i> ${c.status.toUpperCase()}</span>
      </div>
      <div class="kpi-label">${c.label}</div>
      <div class="kpi-value">${c.value}</div>
      <div class="kpi-sub">${c.sub}</div>
    </div>`;
}

function buildKPICards(d, prevData, processName) {
  const missedPct = (d.missedCallPercent || 0) * 100;
  const hangupPct = (d.hangupRate || 0) * 100;
  const obAnsPct = (d.obAnswerPercent || 0) * 100;
  const sla15sPct = (d.sla15sPercent || 0) * 100;

  const statusCards = [
    {
      label: 'Missed Call %', icon: 'ti-phone-x',
      value: missedPct.toFixed(1) + '%',
      status: pctStatus(missedPct, { good: 5, warn: 10, higherIsBetter: false }),
      sub: `${d.missedWorkingHours || 0} missed of ${d.ibOfferedWorkingHours || 0} offered (working hours) · Target ≤5%`
    },
    {
      label: 'Hangup Rate', icon: 'ti-phone-pause',
      value: hangupPct.toFixed(1) + '%',
      status: pctStatus(hangupPct, { good: 3, warn: 7, higherIsBetter: false }),
      sub: `${d.hangupIB || 0} IB · ${d.hangupOB || 0} OB ≤10s · Target ≤3%`
    },
    {
      label: 'OB Answer Rate', icon: 'ti-phone-call',
      value: obAnsPct.toFixed(1) + '%',
      status: pctStatus(obAnsPct, { good: 40, warn: 25, higherIsBetter: true }),
      sub: `Target ≥40%`
    },
    {
      label: 'SLA — Answered ≤15s', icon: 'ti-clock-bolt',
      value: sla15sPct.toFixed(1) + '%',
      status: pctStatus(sla15sPct, { good: 90, warn: 70, higherIsBetter: true }),
      sub: `${d.sla15sAnsweredWorkingHours || 0} of ${d.sla15sOfferedForPercent || 0} offered ≤15s · Target ≥90%`
    }
  ];

  const statusHtml = statusCards.map(buildStatusCard).join('');

  const trend = trendBadge(d.productivityTotal || 0, prevData ? prevData.productivityTotal : null);
  const trendHtml = `<div class="kpi-card status-neutral">
      <div class="kpi-accent" style="background:var(--accent);"></div>
      <div class="kpi-header">
        <div class="kpi-icon-wrap" style="background:rgba(37,99,235,0.08);color:var(--accent);"><i class="ti ti-bolt"></i></div>
        <span class="kpi-badge ${trend.cls}">${trend.arrow}${trend.pct !== null ? ' ' + trend.pct + '%' : ''}</span>
      </div>
      <div class="kpi-label">Total Productivity</div>
      <div class="kpi-value" data-count="${d.productivityTotal || 0}">${d.productivityTotal || 0}</div>
      <div class="kpi-sub">IB Answered ${d.inboundAnswered || 0} · OB Dialed ${d.outboundAll || 0} · Email ${d.emailsHandled || 0} · vs previous period</div>
    </div>`;

  const callbackHtml = `<div class="kpi-card status-neutral">
      <div class="kpi-accent" style="background:var(--accent);"></div>
      <div class="kpi-header">
        <div class="kpi-icon-wrap" style="background:rgba(37,99,235,0.08);color:var(--accent);"><i class="ti ti-phone-call"></i></div>
      </div>
      <div class="kpi-label">Callback on Missed Call</div>
      <div class="kpi-value">${d.callbackOnMissedCall || '—'}</div>
      <div class="kpi-sub">Avg. working-hours gap between a missed call and the callback</div>
    </div>`;

  // Reverted to the original APT (Agent Performance API "apt" field) source
  // while the ring_start_time/start_time-based per-agent calc is still being
  // worked out on the backend (CDR's ring/start pair turned out to reflect the
  // customer-facing leg, not the agent's own pickup -- see the Leg Report
  // investigation). d.avgPickTimeIbSec/ObSec are left untouched in data.js so
  // that work can resume without redoing the backend pipeline.
  const pickTimeHtml = `<div class="kpi-card status-neutral">
      <div class="kpi-accent" style="background:var(--accent);"></div>
      <div class="kpi-header">
        <div class="kpi-icon-wrap" style="background:rgba(37,99,235,0.08);color:var(--accent);"><i class="ti ti-clock-play"></i></div>
      </div>
      <div class="kpi-label">Avg Pick Time</div>
      <div class="kpi-value">${d.apt || '—'}</div>
    </div>`;

  // Based on Login Time crossing 9:30am per day/agent -- counts whatever
  // attendance data (Login Time) is currently present in combined_summary.
  // Not meaningful for PSRI, which has its own roster-based attendance
  // panel/stat bar (see psriAttendanceReady in renderDashboard) comparing
  // each day's actual login against THAT DAY's own roster start time
  // instead of a fixed company-wide 9:30 threshold -- so this card starts
  // blank for PSRI and is filled in only from that roster data, never from
  // the fixed-9:30 fallback below.
  const lateLoginValue = processName === 'PSRI' ? '—' : (d.lateLogin || 0);
  const lateLoginSub = processName === 'PSRI' ? 'Awaiting roster sync' : 'Logins after 9:30 AM';
  const lateLoginHtml = `<div class="kpi-card status-neutral">
      <div class="kpi-accent" style="background:var(--accent);"></div>
      <div class="kpi-header">
        <div class="kpi-icon-wrap" style="background:rgba(217,119,6,0.08);color:#d97706;"><i class="ti ti-clock-exclamation"></i></div>
      </div>
      <div class="kpi-label">Total Late Login</div>
      <div class="kpi-value" id="lateLoginCount">${lateLoginValue}</div>
      <div class="kpi-sub" id="lateLoginSub">${lateLoginSub}</div>
    </div>`;

  return statusHtml + trendHtml + pickTimeHtml + callbackHtml + lateLoginHtml;
}

/* Top-of-dashboard stat groups. */
function buildTopStatGroups(d, processName) {
  const obNoAnswer = Math.max(0, (d.outboundAll || 0) - (d.obAnswered || 0));
  return `<div class="stat-group-row">
    <div class="stat-group-card">
      <div class="stat-group-title"><i class="ti ti-phone-incoming"></i> IB Bifurcation</div>
      <div class="stat-group-chart" id="statChartIB"></div>
    </div>
    <div class="stat-group-card">
      <div class="stat-group-title"><i class="ti ti-phone-outgoing"></i> OB Bifurcation</div>
      <div class="stat-group-chart" id="statChartOB"></div>
    </div>
    <div class="stat-group-card">
      <div class="stat-group-title"><i class="ti ti-clock-hour-4"></i> AHT - Avg. &amp; Total</div>
      <div class="stat-group-split">
        <div class="stat-group-chart-sm" id="statChartAHTAvg"></div>
        <div class="stat-group-chart-sm" id="statChartAHTTotal"></div>
      </div>
    </div>
    <div class="stat-group-card">
      <div class="stat-group-title"><i class="ti ti-phone-x"></i> Missed Details (Working Hours)</div>
      <div class="stat-group-chart" id="statChartMissed"></div>
    </div>
    <div class="stat-group-card">
      <div class="stat-group-title"><i class="ti ti-clock-off"></i> Missed — Working / Non-Working Hours</div>
      <div class="stat-group-chart" id="statChartMissedHours"></div>
    </div>${processName === 'PSRI' ? `
    <div class="stat-group-card">
      <div class="stat-group-title"><i class="ti ti-calendar-event"></i> Attendance — Roster vs Login</div>
      <div class="stat-group-chart" id="statChartAttendance"></div>
    </div>` : ''}${processName !== 'PSRI' ? `
    <div class="stat-group-card">
      <div class="stat-group-title"><i class="ti ti-mail"></i> Emails Handled</div>
      <div id="emailsHandledCount" style="font-size:26px;font-weight:800;letter-spacing:-0.02em;line-height:1;">${d.emailSentCount || 0}</div>${processName !== 'LOTS' ? `
      <div class="stat-group-values" style="margin-top:6px;">
        <div class="stat-group-item"><div class="v">0</div><div class="l">Duration</div></div>
      </div>` : ''}
    </div>` : ''}
  </div>`;
}

/* HST Allocation Report -- Open Count pivot table (Agent x Month), same
   shape as the reference Excel pivot: months as columns in calendar order,
   a Grand Total column per agent and a Grand Total row across all agents.
   Blank cells (not "0") for an agent/month with no Open records, matching
   the reference. Renders into a plain <div id="containerId"> (not a canvas
   -- this is a real HTML table, not a Chart.js chart). */
function buildHstOpenAgentMonthTable(containerId, hstAllocationRows) {
  const el = document.getElementById(containerId);
  if (!el) return;

  const MONTH_ORDER = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const rows = (hstAllocationRows || []).filter(r => r.status === 'Open');

  if (!rows.length) {
    el.innerHTML = '<div style="text-align:center;padding:30px;color:var(--muted);">No Open records found.</div>';
    return;
  }

  const months = MONTH_ORDER.filter(m => rows.some(r => r.month === m));
  const agents = [...new Set(rows.map(r => r.agent))].sort((a, b) => String(a).localeCompare(String(b)));

  const counts = new Map();
  rows.forEach(r => {
    const key = r.agent + '||' + r.month;
    counts.set(key, (counts.get(key) || 0) + 1);
  });

  const colTotals = {};
  months.forEach(m => { colTotals[m] = 0; });
  let grandTotal = 0;

  const bodyRows = agents.map(agent => {
    let rowTotal = 0;
    const cells = months.map(m => {
      const c = counts.get(agent + '||' + m) || 0;
      rowTotal += c;
      colTotals[m] += c;
      return `<td style="text-align:center;">${c || ''}</td>`;
    }).join('');
    grandTotal += rowTotal;
    return `<tr><td>${agent}</td>${cells}<td style="text-align:center;font-weight:600;">${rowTotal}</td></tr>`;
  }).join('');

  const totalRow = `<tr style="font-weight:700;">
      <td>Grand Total</td>
      ${months.map(m => `<td style="text-align:center;">${colTotals[m]}</td>`).join('')}
      <td style="text-align:center;">${grandTotal}</td>
    </tr>`;

  el.innerHTML = `<div class="table-wrap">
    <table>
      <thead><tr>
        <th>Row Labels</th>
        ${months.map(m => `<th style="text-align:center;">${m}</th>`).join('')}
        <th style="text-align:center;">Grand Total</th>
      </tr></thead>
      <tbody>${bodyRows}${totalRow}</tbody>
    </table>
  </div>`;
}

/* PSRI Leads/No Show/OB Followups -- agent-wise grouped-bar chart from the
   long-format (source, metric_type, agent_name, value) rows
   tracker-psri-ob-detail returns. Agent names normalized through PSRI's
   alias map (data.normalizeAgentName) since these come straight from the
   raw Excel sheets, unlike the rest of the dashboard's agent names which
   are already normalized upstream. */
function renderPsriObDetailPanel(chartId, allRows, source, metricTypes, isDark) {
  if (!document.getElementById(chartId)) return;
  const data = window.APP_DATA;

  const rows = (allRows || []).filter(r => r.source === source);
  const byAgent = new Map();
  rows.forEach(r => {
    const agent = data.normalizeAgentName('PSRI', r.agent_name);
    if (!byAgent.has(agent)) byAgent.set(agent, {});
    byAgent.get(agent)[r.metric_type] = (byAgent.get(agent)[r.metric_type] || 0) + (Number(r.value) || 0);
  });
  const agents = [...byAgent.keys()].sort((a, b) => String(a).localeCompare(String(b)));

  window.CHARTS.renderPsriObDetailChart(chartId, agents, byAgent, metricTypes, isDark);
}

/* Top 2-3 headline facts, promoted above the KPI grid */
function buildHighlightsStrip(facts) {
  if (!facts || !facts.length) return '';
  const top = facts.slice(0, 3);
  const typeColor = { danger: 'red', warning: 'amber', success: 'green', info: 'blue' };
  return `<div class="highlights-strip">
    ${top.map(f => `<div class="highlight-pill ${typeColor[f.type] || 'blue'}">
      <i class="ti ${f.icon}"></i>
      <div><strong>${f.title}</strong><span>${f.desc}</span></div>
    </div>`).join('')}
  </div>`;
}

/* Agent-wise + type-wise training duration. Source is a UNION of training_tracker
   (historical Excel backfill + whatever form submissions exist) and login_events
   (agents can select the same reason-level statuses as the form's Type of Training
   dropdown — e.g. "Process Training", "Operational / CRM Work" — which is the
   authoritative source now that the form isn't reliably filled in). Both are
   merged server-side in tracker_insights_webhook.json, so this just renders
   whatever comes back, grouped by agent. */
function buildTrainingInsights(training) {
  if (!training || !training.length) return '<div style="text-align:center;padding:30px;color:var(--muted);">No training entries logged for this range.</div>';
  const totalSec = training.reduce((s, t) => s + t.durationSec, 0);
  const totalCount = training.reduce((s, t) => s + t.count, 0);
  const rows = [...training].sort((a, b) => b.durationSec - a.durationSec);
  return `
    <div class="stat-group-row" style="margin-bottom:14px;">
      <div class="stat-group-card">
        <div class="stat-group-title"><i class="ti ti-clock"></i> Total Training Duration (All Agents)</div>
        <div class="stat-group-values">
          <div class="stat-group-item"><div class="v">${secondsToHms(totalSec)}</div><div class="l">Total Duration</div></div>
          <div class="stat-group-item"><div class="v">${totalCount}</div><div class="l">Sessions</div></div>
        </div>
      </div>
    </div>
    <div class="chart-container" id="trainingByAgentChart" style="height:${Math.max(200, new Set(training.map(t => t.agent)).size * 40)}px;margin-bottom:14px;"></div>
    ${detailsWrap('Training detail — agent &amp; type wise', `<div class="table-wrap">
      <table>
        <thead><tr><th>Agent</th><th>Training Type</th><th>Sessions</th><th>Total Duration</th></tr></thead>
        <tbody>${rows.map(t => `<tr><td>${t.agent}</td><td>${t.category}</td><td>${t.count}</td><td>${secondsToHms(t.durationSec)}</td></tr>`).join('')}</tbody>
      </table>
    </div>`)}`;
}

/* Agent + channel wise Audit Quality (Call/Email/Chat), from quality_audit via
   the tracker-quality webhook. Blending every audit type into one ratio per
   agent hid the fact that a Call audit (10-pt rubric) and an Email audit (40-pt
   rubric covering different things) aren't the same measurement -- the category
   breakdown (added server-side in tracker_quality_webhook.json) keeps them
   visibly separate instead of averaging them together.
   'Other' isn't a real audit channel -- it's the fallback bucket for rows with
   a blank type_of_call or one where a recording URL got pasted into that field
   by mistake. It's excluded from the summary cards and chart (so real data
   doesn't get crowded out by noise) but still counted in the detail table,
   with a note below the chart if any exist. */
const AUDIT_CHANNEL_ICON = { Call: 'ti-phone', Email: 'ti-mail', Chat: 'ti-message-circle' };
const AUDIT_CHANNEL_ORDER = ['Call', 'Email', 'Chat'];
/* Agent-wise average per rubric parameter (e.g. Script Adherence, CRM
   Tagging), not just the overall quality %. Only populated for processes
   tracker_quality_webhook.json's SCORE_PARAMS_BY_PROCESS lists (Baxter for
   now) -- empty/undefined for everyone else, so this renders nothing then. */
function buildQualityBreakdownTable(breakdown) {
  if (!breakdown || !breakdown.length) return '';
  const parameters = [];
  breakdown.forEach(b => { if (!parameters.includes(b.parameter)) parameters.push(b.parameter); });
  const byAgent = new Map();
  breakdown.forEach(b => {
    if (!byAgent.has(b.agent)) byAgent.set(b.agent, {});
    byAgent.get(b.agent)[b.parameter] = b;
  });
  const agents = [...byAgent.keys()].sort();
  const rows = agents.map(agent => {
    const cells = parameters.map(p => {
      const cell = byAgent.get(agent)[p];
      return `<td>${cell ? cell.avgScore.toFixed(1) + ' / 10' : '-'}</td>`;
    }).join('');
    const auditCount = Math.max(...parameters.map(p => (byAgent.get(agent)[p] || {}).count || 0));
    return `<tr><td>${agent}</td>${cells}<td>${auditCount}</td></tr>`;
  }).join('');
  return `
    <div style="font-weight:600;margin:18px 0 8px;">Parameter-wise breakdown — agent average</div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Agent</th>${parameters.map(p => `<th>${p}</th>`).join('')}<th>Audits</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}
function buildQualityInsights(quality, qualityBreakdown) {
  if (!quality || !quality.length) return '<div style="text-align:center;padding:30px;color:var(--muted);">No quality audits logged for this range.</div>';

  const chartRows = quality.filter(q => AUDIT_CHANNEL_ORDER.includes(q.category));
  const otherRows = quality.filter(q => !AUDIT_CHANNEL_ORDER.includes(q.category));

  const byChannel = new Map();
  chartRows.forEach(q => {
    if (!byChannel.has(q.category)) byChannel.set(q.category, []);
    byChannel.get(q.category).push(q);
  });
  const channels = AUDIT_CHANNEL_ORDER.filter(c => byChannel.has(c));

  const summaryCards = channels.map(c => {
    const rows = byChannel.get(c);
    const totalAudits = rows.reduce((s, q) => s + q.count, 0);
    const weightedAvg = totalAudits ? rows.reduce((s, q) => s + q.avgPercentage * q.count, 0) / totalAudits : 0;
    return `<div class="stat-group-card">
      <div class="stat-group-title"><i class="ti ${AUDIT_CHANNEL_ICON[c] || 'ti-clipboard-check'}"></i> ${c} Audits</div>
      <div class="stat-group-values">
        <div class="stat-group-item"><div class="v">${totalAudits}</div><div class="l">Audits</div></div>
        <div class="stat-group-item"><div class="v">${(weightedAvg * 100).toFixed(1)}%</div><div class="l">Avg Quality</div></div>
      </div>
    </div>`;
  }).join('');

  const otherCount = otherRows.reduce((s, q) => s + q.count, 0);
  const otherNote = otherCount
    ? `<div style="font-size:12px;color:var(--muted);margin:-4px 0 14px;">+ ${otherCount} audit${otherCount === 1 ? '' : 's'} with an unrecognized/blank call type, not shown above — see the detail table.</div>`
    : '';

  const sorted = [...quality].sort((a, b) => AUDIT_CHANNEL_ORDER.indexOf(a.category) - AUDIT_CHANNEL_ORDER.indexOf(b.category) || b.avgPercentage - a.avgPercentage);
  const agentCount = new Set(chartRows.map(q => q.agent)).size;
  const rowsPerAgent = Math.max(1, channels.length);
  return `
    <div class="stat-group-row" style="margin-bottom:14px;">${summaryCards}</div>
    <div class="chart-container" id="qualityRatioChart" style="height:${Math.max(180, agentCount * rowsPerAgent * 26)}px;margin-bottom:4px;"></div>
    ${otherNote}
    ${buildQualityBreakdownTable(qualityBreakdown)}
    ${detailsWrap('Quality detail — agent &amp; channel wise', `<div class="table-wrap">
      <table>
        <thead><tr><th>Agent</th><th>Channel</th><th>Audits</th><th>Quality Ratio</th></tr></thead>
        <tbody>${sorted.map(q => `<tr><td>${q.agent}</td><td>${q.category}</td><td>${q.count}</td><td>${(q.avgPercentage * 100).toFixed(1)}%</td></tr>`).join('')}</tbody>
      </table>
    </div>`)}`;
}

/* Agent-wise attendance (PSRI first), from calls.attendance_summary via the
   tracker-insights webhook -- one row per agent per tracked day, synced from
   the TL-maintained SharePoint Attendance Tracker (see psri_attendance_sync.json).
   status is that day's ATTN value (P/WO/A/HD...); isLate is true/false only on
   days with a real roster shift window and null on Week off/Training/NA days
   (nothing to be late against) -- so the late-rate denominator (shiftDays) is
   days with a non-null isLate, not every tracked day. */
function buildAttendanceInsights(attendance) {
  if (!attendance || !attendance.length) return '<div style="text-align:center;padding:30px;color:var(--muted);">No attendance data synced for this range.</div>';

  const byAgent = new Map();
  attendance.forEach(a => {
    if (!byAgent.has(a.agent)) byAgent.set(a.agent, { agent: a.agent, daysTracked: 0, shiftDays: 0, lateDays: 0, statusCounts: {} });
    const g = byAgent.get(a.agent);
    g.daysTracked += a.count;
    if (a.isLate !== null) { g.shiftDays += a.count; if (a.isLate) g.lateDays += a.count; }
    const key = a.status || 'Unspecified';
    g.statusCounts[key] = (g.statusCounts[key] || 0) + a.count;
  });
  const agents = [...byAgent.values()].sort((a, b) => b.lateDays - a.lateDays);

  const totalShiftDays = agents.reduce((s, a) => s + a.shiftDays, 0);
  const totalLateDays = agents.reduce((s, a) => s + a.lateDays, 0);
  const totalTracked = agents.reduce((s, a) => s + a.daysTracked, 0);
  const presentDays = agents.reduce((s, a) => s + (a.statusCounts['P'] || 0), 0);
  const lateRate = totalShiftDays > 0 ? (totalLateDays / totalShiftDays * 100) : 0;
  const attendanceRate = totalTracked > 0 ? (presentDays / totalTracked * 100) : 0;

  const allStatuses = [...new Set(attendance.map(a => a.status || 'Unspecified'))];

  // Late-login instances -- agent + date + how late, one row per late
  // shift-day (not aggregated per agent like the table below), sorted worst
  // first. lateBySec comes from the webhook's roster-start comparison
  // (1-minute grace already applied there), so every row here is a real
  // late login, not sync/keystroke-lag noise.
  const lateInstances = attendance.filter(a => a.isLate).sort((a, b) => (b.lateBySec || 0) - (a.lateBySec || 0));
  const lateBySecToStr = sec => {
    if (sec === null || sec === undefined) return '-';
    const m = Math.floor(sec / 60), s = sec % 60;
    return `${m}m ${s}s`;
  };

  return `
    <div class="stat-group-row" style="margin-bottom:14px;">
      <div class="stat-group-card">
        <div class="stat-group-title"><i class="ti ti-calendar-check"></i> Attendance — Roster vs Actual Login</div>
        <div class="stat-group-values">
          <div class="stat-group-item"><div class="v">${attendanceRate.toFixed(1)}%</div><div class="l">Present Rate</div></div>
          <div class="stat-group-item"><div class="v">${lateRate.toFixed(1)}%</div><div class="l">Late Rate (of shift days)</div></div>
          <div class="stat-group-item"><div class="v">${totalLateDays}</div><div class="l">Late Days</div></div>
        </div>
      </div>
    </div>
    ${lateInstances.length ? `<div class="table-wrap" style="margin-bottom:14px;">
      <table>
        <thead><tr><th>Agent</th><th>Date</th><th>Roster Start vs Login</th><th>Late By</th></tr></thead>
        <tbody>${lateInstances.map(a => `<tr><td>${a.agent}</td><td>${a.date || '-'}</td><td>${a.rosterStart || '-'} → ${a.actualLogin || '-'}</td><td>${lateBySecToStr(a.lateBySec)}</td></tr>`).join('')}</tbody>
      </table>
    </div>` : ''}
    ${detailsWrap('Attendance detail — agent wise', `<div class="table-wrap">
      <table>
        <thead><tr><th>Agent</th><th>Days Tracked</th>${allStatuses.map(s => `<th>${s}</th>`).join('')}<th>Late Days</th><th>Late %</th></tr></thead>
        <tbody>${agents.map(a => `<tr><td>${a.agent}</td><td>${a.daysTracked}</td>${allStatuses.map(s => `<td>${a.statusCounts[s] || 0}</td>`).join('')}<td>${a.lateDays}</td><td>${a.shiftDays > 0 ? (a.lateDays / a.shiftDays * 100).toFixed(1) + '%' : '-'}</td></tr>`).join('')}</tbody>
      </table>
    </div>`)}`;
}

/* Agent-wise + reason-wise Downtime, from activity_tracker (form submissions)
   via the tracker-insights webhook. Downtime reasons (Application/Portal Issue,
   Calling/Telephony Issue, System/Network Connectivity Issue, Power/Electricity
   Issue, External/Other) are system/technical issues with no equivalent status
   in login_events — Meal/Short Break/Bio-Break are a separate "Breaks" category,
   not Downtime, and must not be conflated with it. The form is the sole source. */
function buildDowntimeInsights(downtime) {
  if (!downtime || !downtime.length) return '<div style="text-align:center;padding:30px;color:var(--muted);">No downtime logged for this range.</div>';
  const totalSec = downtime.reduce((s, d) => s + d.durationSec, 0);
  const rows = [...downtime].sort((a, b) => b.durationSec - a.durationSec);
  return `
    <div class="stat-group-row" style="margin-bottom:14px;">
      <div class="stat-group-card">
        <div class="stat-group-title"><i class="ti ti-clock"></i> Total Downtime</div>
        <div class="stat-group-values">
          <div class="stat-group-item"><div class="v">${secondsToHms(totalSec)}</div><div class="l">Total Duration</div></div>
        </div>
      </div>
    </div>
    <div class="chart-container chart-container-sm" id="downtimeByAgentChart" style="margin-bottom:14px;"></div>
    ${detailsWrap('Downtime detail — agent &amp; reason wise', `<div class="table-wrap">
      <table>
        <thead><tr><th>Agent</th><th>Reason</th><th>Instances</th><th>Total Duration</th></tr></thead>
        <tbody>${rows.map(d => `<tr><td>${d.agent}</td><td>${d.category}</td><td>${d.count}</td><td>${secondsToHms(d.durationSec)}</td></tr>`).join('')}</tbody>
      </table>
    </div>`)}`;
}

/* Product + agent wise Conversions (ResMed only), from resmed_conversion via
   the tracker-insights webhook. */
function buildConversionInsights(conversions) {
  if (!conversions || !conversions.length) return '<div style="text-align:center;padding:30px;color:var(--muted);">No conversions logged for this range.</div>';
  const byProduct = new Map();
  conversions.forEach(c => byProduct.set(c.category, (byProduct.get(c.category) || 0) + c.count));
  const productCards = [...byProduct.entries()].sort((a, b) => b[1] - a[1])
    .map(([product, count]) => `<div class="stat-group-item"><div class="v">${count}</div><div class="l">${product}</div></div>`).join('');
  const totalCount = conversions.reduce((s, c) => s + c.count, 0);
  const rows = [...conversions].sort((a, b) => b.count - a.count);
  return `
    <div class="stat-group-row" style="margin-bottom:14px;">
      <div class="stat-group-card">
        <div class="stat-group-title"><i class="ti ti-shopping-cart"></i> Total Conversions</div>
        <div class="stat-group-values">
          <div class="stat-group-item"><div class="v">${totalCount}</div><div class="l">Total</div></div>
        </div>
      </div>
      <div class="stat-group-card">
        <div class="stat-group-title"><i class="ti ti-tag"></i> By Product</div>
        <div class="stat-group-values">${productCards}</div>
      </div>
    </div>
    ${detailsWrap('Conversion detail — agent &amp; product wise', `<div class="table-wrap">
      <table>
        <thead><tr><th>Agent</th><th>Product</th><th>Conversions</th></tr></thead>
        <tbody>${rows.map(c => `<tr><td>${c.agent}</td><td>${c.category}</td><td>${c.count}</td></tr>`).join('')}</tbody>
      </table>
    </div>`)}`;
}

/* Agent + activity wise outbound connectivity (ResMed only), parsed from
   call_disposition's note field ("Activity,Status") via the tracker-insights
   webhook. "Connected" = disposition = 'Answer' (the same objective definition
   used everywhere else), not the free-text status in the note. */
function buildObActivityInsights(obActivity) {
  if (!obActivity || !obActivity.length) return '<div style="text-align:center;padding:30px;color:var(--muted);">No outbound activity logged for this range.</div>';

  // Chart-container skeleton only -- renderObActivityCharts() (called right
  // after this HTML is injected) does the actual grouping + Chart.js render,
  // same two-step pattern as Training/Quality/Downtime above. Both charts sit
  // side by side in one row -- by-activity-type on the left, all agents
  // summarized in a single chart on the right (not one chart per agent).
  return `
    <div class="stat-group-row">
      <div class="stat-group-card">
        <div class="stat-group-title">By Activity Type — All Agents</div>
        <div class="stat-group-chart" id="obActivityTypeChart" style="height:280px;"></div>
      </div>
      <div class="stat-group-card">
        <div class="stat-group-title">By Agent — All Activities</div>
        <div class="stat-group-chart" id="obActivityAgentChart" style="height:280px;"></div>
      </div>
    </div>`;
}

/* Groups obActivity rows two ways -- by activity type across all agents, and
   by agent across all their activities -- and renders one combo chart for
   each. Must run after buildObActivityInsights()'s HTML is already in the DOM. */
function renderObActivityCharts(obActivity, isDark) {
  if (!obActivity || !obActivity.length) return;

  const byType = new Map();
  const byAgent = new Map();
  obActivity.forEach(r => {
    const t = byType.get(r.category) || { category: r.category, total: 0, connected: 0 };
    t.total += r.total; t.connected += r.connected;
    byType.set(r.category, t);

    const a = byAgent.get(r.agent) || { category: r.agent, total: 0, connected: 0 };
    a.total += r.total; a.connected += r.connected;
    byAgent.set(r.agent, a);
  });
  window.CHARTS.renderObActivityCombo('obActivityTypeChart', [...byType.values()], isDark, 'By Activity Type');
  window.CHARTS.renderObActivityCombo('obActivityAgentChart', [...byAgent.values()], isDark, 'By Agent');
}

function buildClosedPartialTable(agents) {
  if (!agents || !agents.length) return '<div style="text-align:center;padding:30px;color:var(--muted);">No data available.</div>';
  const rows = agents
    .map(a => {
      const total = (a.closedCases || 0) + (a.partialClosedCases || 0);
      const closedRatio = total > 0 ? (a.closedCases / total) * 100 : 0;
      return { agent: a.agent, closedCases: a.closedCases || 0, partialClosedCases: a.partialClosedCases || 0, total, closedRatio };
    })
    .filter(a => a.total > 0)
    .sort((a, b) => b.total - a.total);
  if (!rows.length) return '<div style="text-align:center;padding:30px;color:var(--muted);">No Closed/Partial Closed cases logged this month.</div>';
  return `<div class="table-wrap">
    <table>
      <thead><tr>
        <th>Agent</th>
        <th>Closed</th>
        <th>Partial Closed</th>
        <th>Total</th>
        <th>Closed Ratio</th>
      </tr></thead>
      <tbody>${rows.map(a => `<tr>
        <td>${a.agent}</td>
        <td>${a.closedCases}</td>
        <td>${a.partialClosedCases}</td>
        <td><strong>${a.total}</strong></td>
        <td>${a.closedRatio.toFixed(1)}%</td>
      </tr>`).join('')}</tbody>
    </table>
  </div>`;
}

/* Agent-wise Appreciation/Escalation, standalone summary table. */
/* Wraps a detail table (sitting below a chart/summary cards) in a native
   <details> disclosure so it's collapsed by default instead of always
   taking up space -- used for every secondary breakdown table across the
   dashboard, not the one or two tables that ARE a panel's whole content. */
function detailsWrap(summaryLabel, innerHtml) {
  return `<details class="tbl-details"><summary>${summaryLabel}</summary>${innerHtml}</details>`;
}

function buildBreakExceededTable(agents) {
  if (!agents || !agents.length) return '';
  const rows = agents
    .filter(a => (a.breakExceededDaysCount || 0) > 0)
    .sort((a, b) => (b.breakExceededDaysCount || 0) - (a.breakExceededDaysCount || 0));
  if (!rows.length) return '';
  return detailsWrap('Breaks exceeded — agent wise', `<div class="table-wrap" style="margin-top:10px;">
    <table>
      <thead><tr>
        <th>Agent</th>
        <th>Times Exceeded (&gt;1h)</th>
        <th>Total Excess Time</th>
      </tr></thead>
      <tbody>${rows.map(a => `<tr>
        <td>${a.agent}</td>
        <td>${a.breakExceededDaysCount}</td>
        <td>${secondsToHms(a.breakExceededTotalSec || 0)}</td>
      </tr>`).join('')}</tbody>
    </table>
  </div>`);
}

function buildAppreciationEscalationTable(agents) {
  if (!agents || !agents.length) return '<div style="text-align:center;padding:30px;color:var(--muted);">No data available.</div>';
  const rows = agents
    .filter(a => (a.appreciationCount || 0) + (a.escalationCount || 0) > 0)
    .sort((a, b) => (b.appreciationCount || 0) - (a.appreciationCount || 0));
  if (!rows.length) return '<div style="text-align:center;padding:30px;color:var(--muted);">No Appreciation or Escalation logged this month.</div>';
  return detailsWrap('Appreciation &amp; Escalation detail — agent wise', `<div class="table-wrap">
    <table>
      <thead><tr>
        <th>Agent</th>
        <th>Appreciation</th>
        <th>Escalation</th>
      </tr></thead>
      <tbody>${rows.map(a => `<tr>
        <td>${a.agent}</td>
        <td>${a.appreciationCount || 0}</td>
        <td>${a.escalationCount || 0}</td>
      </tr>`).join('')}</tbody>
    </table>
  </div>`);
}

function buildGlobalRankingTable(allRanked) {
  if (!allRanked || !allRanked.length) return '<div style="text-align:center;padding:30px;color:var(--muted);">No ranking data.</div>';
  return `<div class="table-wrap">
    <table>
      <thead><tr><th>Global Rank</th><th>Agent</th><th>Process</th><th>Productivity</th><th>AHT</th><th>Missed</th><th>Occupancy</th></tr></thead>
      <tbody>${allRanked.map((a, i) => `<tr>
        <td><span class="rank-badge ${i < 3 ? `rank-${i+1}` : 'rank-other'}">${i+1}</span></td>
        <td><strong>${a.agent}</strong></td>
        <td>${a.process}</td>
        <td>${a.productivityTotal}</td>
        <td>${a.aht}</td>
        <td>${a.agentMissed}</td>
        <td>${(a.occupancy * 100).toFixed(1)}%</td>
      </tr>`).join('')}</tbody>
    </table>
  </div>`;
}
