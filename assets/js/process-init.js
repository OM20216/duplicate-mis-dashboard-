/* ══════════════════════════════════════════════════
   PROCESS-INIT — Bootstrap for process.html
   Locks the dashboard to the ?process= in the URL.
   ══════════════════════════════════════════════════ */

(async function init() {
  const setLoad = (pct, msg) => {
    const bar = document.getElementById('loaderBar');
    const txt = document.getElementById('loaderText');
    if (bar) bar.style.width = pct + '%';
    if (txt) txt.textContent = msg;
  };

  const fail = (msg) => {
    document.getElementById('preloader').innerHTML = `<div style="text-align:center;color:var(--accent4);max-width:360px;padding:0 20px;"><i class="ti ti-alert-circle" style="font-size:36px;"></i><p style="margin-top:10px;">${msg}</p><a class="btn btn-primary" href="index.html" style="margin-top:12px;display:inline-flex;"><i class="ti ti-arrow-left"></i> Back to launcher</a></div>`;
  };

  const params = new URLSearchParams(location.search);
  const proc = params.get('process') || '';

  const authorized = await window.AUTH.guardPage(access => {
    if (access.role === 'admin') return true;
    if (access.processes.includes(proc)) return true;
    return 'process.html?process=' + encodeURIComponent(access.processes[0]);
  });
  if (!authorized) return; // gate is showing sign-in / access-denied UI

  const access = window.AUTH.access;
  // Admins keep the full dataset -- their switcher below lets them jump to
  // any process from here, so they still need every process's rows. Everyone
  // else is permanently locked to one process, so filter server-side instead
  // of downloading the whole ~13MB company-wide payload just to show one.
  const filterProcess = access.role === 'admin' ? null : proc;

  setLoad(15, 'Connecting to API...');
  try {
    await window.APP_DATA.fetchData(filterProcess);
    setLoad(55, 'Processing data...');

    const processList = window.APP_DATA.processList;
    // "Facility" is a synthetic combined process (Infres/VMM/Nihon) -- it never
    // appears as a real "Process Name" value, so it won't be in processList.
    // For a filtered (non-admin) fetch, the webhook already scoped the rows to
    // just this process, so any non-empty result is by definition valid.
    const isValidProcess = filterProcess
      ? window.APP_DATA.allRows.length > 0
      : (proc === 'Facility' || processList.includes(proc));

    if (!proc || !isValidProcess) {
      fail(proc
        ? `Process "${proc}" was not found in the current data. It may have been renamed or has no data yet.`
        : 'No process specified. Open this page as <code>process.html?process=NAME</code>.');
      return;
    }

    window.APP_DATA.currentState.selectedProcess = proc;
    window.APP_DATA.currentState.userProcess = proc;
    window.APP_DATA.currentState.role = 'user';

    document.title = `${proc} — MIS Command Center`;
    document.getElementById('sidebarProcessName').textContent = proc;
    document.getElementById('userAvatar').textContent = window.AUTH.user.name.charAt(0).toUpperCase();
    document.getElementById('userName').textContent = window.AUTH.user.name;

    // Users with access to more than one process (e.g. amandeep/naveen: Baxter +
    // ResMed) get a small pill switcher here. Admins get a dropdown covering
    // every process instead -- previously they had no way back except editing
    // the URL by hand once they'd jumped here from admin.html's "Jump to a
    // process" selector, which navigates away rather than filtering in place.
    const switcherEl = document.getElementById('processSwitcher');
    if (switcherEl && access.role === 'admin') {
      const allProcesses = [...processList, 'Facility'].sort();
      const options = ['<option value="__admin__">← Admin Overview</option>']
        .concat(allProcesses.map(p => `<option value="${p}" ${p === proc ? 'selected' : ''}>${p}</option>`));
      switcherEl.innerHTML = `<select class="form-select w-full" id="adminProcessSwitcherSelect" onchange="const v=this.value; location.href = v==='__admin__' ? 'admin.html' : processUrl(v);">${options.join('')}</select>`;
      switcherEl.style.display = 'flex';
    } else if (switcherEl && access.processes.length > 1) {
      // Dropdown instead of a row of pill buttons -- with several processes
      // assigned, the buttons pushed the rest of the topbar into a cramped,
      // compacted layout. A single select stays a fixed width regardless of
      // how many processes the user has access to.
      const options = access.processes.map(p => `<option value="${p}" ${p === proc ? 'selected' : ''}>${p}</option>`);
      switcherEl.innerHTML = `<select class="form-select w-full" id="userProcessSwitcherSelect" onchange="location.href=processUrl(this.value);">${options.join('')}</select>`;
      switcherEl.style.display = 'flex';
    }

    setDateInputs();
    applyTheme();
    setLoad(85, 'Preparing dashboard...');
    await new Promise(r => setTimeout(r, 250));
    setLoad(100, 'Ready!');
    await new Promise(r => setTimeout(r, 150));
    document.getElementById('preloader').classList.add('hide');
    document.getElementById('appShell').style.display = 'flex';

    const openRoster = location.hash === '#roster';
    history.replaceState(null, '', location.pathname + location.search);
    navigateTo(openRoster ? 'roster' : 'dashboard');
  } catch (e) {
    fail(`Failed to load data: ${e.message}`);
  }
})();

/* Switching process while the roster is open opens the new process's roster. */
function processUrl(proc) {
  return 'process.html?process=' + encodeURIComponent(proc)
    + (document.body.classList.contains('roster-open') ? '#roster' : '');
}

async function handleLogout() {
  await window.AUTH.signOut();
  location.href = 'index.html';
}
