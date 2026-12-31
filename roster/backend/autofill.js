/* Fills rosters from MIS attendance (see attendance.php). Pure logic, no I/O.
   - Auto entries (auto: true) are recalculated on every run, so late-arriving data corrects them.
   - Old sample entries (no createdAt) are replaced.
   - Rosters entered by a person keep their shift, status and remarks; only empty actual times are filled.
   - Carried-forward entries (carried: true) keep their shift; attendance decides Present / Week Off / Leave.
   MIS holds no planned shifts, week offs or leaves, so those are estimates and say so in Remarks. */
'use strict';
const NO_RECORD = 'No login or punch in MIS';
const SHIFT = 9 * 3600;
const sec = t => t.split(':').reduce((n, v) => n * 60 + Number(v), 0);

function weekday(d) { return (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7; } // Mon = 0 .. Sun = 6
function addDays(d, n) { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }

function attendanceByAgent(dir, raw) {
  const group = rows => { const o = {}; for (const [k, d, ...r] of rows) ((o[k] ??= {})[d] ??= []).push(r); return o; };
  // a session starting exactly at 00:00:00 was left open from the day before
  const events = group(raw.events.filter(r => r[2] !== '00:00:00')), punches = group(raw.punches);
  const sipUsers = {};
  for (const a of dir.agents) { const k = `${a.serviceId}|${a.sip}`; sipUsers[k] = (sipUsers[k] || 0) + 1; }
  const out = {};
  for (const a of dir.agents) {
    const key = `${a.employeeCode}-${a.serviceId}`, mine = out[key] = {};
    const shared = sipUsers[`${a.serviceId}|${a.sip}`] > 1; // dialer data cannot tell the agents apart
    for (const d of new Set([...Object.keys(events[key] || {}), ...Object.keys(punches[key] || {})])) {
      const ev = shared ? [] : (events[key]?.[d] || []), pu = (punches[key]?.[d] || []).map(r => sec(r[0]));
      if (ev.reduce((n, r) => n + Number(r[2]), 0) >= 1800) {
        const ends = ev.map(r => sec(r[1])).filter(Boolean); // 0 = still open at midnight
        mine[d] = { login: sec(ev[0][0]), logout: ends.length ? Math.max(...ends) : null, source: 'dialer' };
      } else if (pu.length) {
        const last = pu[pu.length - 1];
        mine[d] = { login: pu[0], logout: last - pu[0] > 1800 ? last : null, source: 'punch' };
      }
    }
  }
  return out;
}

/* Changes `rosters` in place. Returns the number of entries added or changed. */
function autoFill({ dir, raw, rosters, today, stamp, fmtSec }) {
  const attendance = attendanceByAgent(dir, raw);
  const complete = new Set(raw.days.filter(d => d < today)); // finished days that MIS has loaded
  const dates = [...new Set([...raw.days, ...raw.punches.map(r => r[1])])].filter(d => d <= today).sort();
  let changed = 0;

  for (const a of dir.agents) {
    const key = `${a.employeeCode}-${a.serviceId}`, got = attendance[key];
    const proc = dir.processes.find(p => p.service_id === a.serviceId);
    if (!proc) continue;
    const from = sec(proc.shiftStart), to = sec(proc.shiftEnd);
    const shifts = (dir.shiftsByProcess[String(a.serviceId)] || []).map(o => ({ name: o.name, s: sec(o.start), e: sec(o.end), penalty: 0 }));
    if (!shifts.length) shifts.push({ name: 'General Shift', s: from, e: to, penalty: 0 });
    for (let s = from; s + SHIFT <= to; s += 1800) {
      if (!shifts.some(c => c.s === s && c.e === s + SHIFT)) shifts.push({ name: 'Custom Shift', s, e: s + SHIFT, penalty: 1500 });
    }

    const away = date => {
      const monday = addDays(date, -weekday(date)), sunday = addDays(monday, 6);
      const missed = [0, 1, 2, 3, 4, 5, 6].map(n => addDays(monday, n)).filter(d => complete.has(d) && !got[d] && !(a.addedOn && d < a.addedOn));
      return date === (missed.includes(sunday) ? sunday : missed[0])
        ? { status: 'Week Off', remarks: 'Assumed weekly off: no login or punch in MIS' }
        : { status: 'Leave', remarks: 'To confirm: no login or punch in MIS' };
    };
    for (const date of dates) {
      if (a.addedOn && date < a.addedOn) continue; // not in the roster yet
      const g = got[date];
      if (!g && !complete.has(date)) continue; // day not finished: do not guess
      const day = rosters[date] ??= {}, list = day[a.process] ??= [];
      const idx = list.findIndex(e => e.employeeCode === a.employeeCode && e.serviceId === a.serviceId);
      const old = list[idx];

      if (old && old.createdAt && !old.auto) { // entered by a person
        const next = { ...old };
        if (old.carried) Object.assign(next, g ? { status: 'Present', remarks: '' } : away(date));
        if (g && (!old.actualLogin || old.autoTimes)) {
          const late = next.status === 'Present' ? Math.max(0, g.login - sec(old.shiftStart) - 60) : 0;
          Object.assign(next, { actualLogin: fmtSec(g.login), actualLogout: g.logout == null ? null : fmtSec(g.logout), lateBy: fmtSec(late), isLate: late > 0, autoTimes: true });
          if (next.remarks === NO_RECORD) next.remarks = '';
        } else if (!g && !old.carried && old.status === 'Present' && !old.actualLogin && !old.remarks) next.remarks = NO_RECORD;
        if (JSON.stringify(next) !== JSON.stringify(old)) { list[idx] = { ...next, updatedAt: stamp }; changed++; }
        continue;
      }

      let shift = shifts[0], status = 'Present', remarks, late = 0;
      if (g) {
        const full = g.logout != null && g.logout - g.login >= 7 * 3600;
        const cost = c => Math.abs(g.login - c.s) + (full ? Math.abs(g.logout - c.e) : 0) + c.penalty;
        shift = shifts.reduce((best, c) => cost(c) < cost(best) ? c : best);
        const usual = full && g.login - shift.s <= 3600;
        if (usual) late = Math.max(0, g.login - shift.s - 60);
        remarks = usual ? `Actual ${g.source} times from MIS; shift estimated from login/logout`
          : `To confirm: short or unusual day, late not calculated. Actual ${g.source} times from MIS`;
      } else { // one week off per Mon-Sun week (Sunday if away then, else the first day away); the rest = Leave
        ({ status, remarks } = away(date));
      }
      const entry = {
        id: `${date}|${key}`, date, employeeCode: a.employeeCode, agentName: a.agentName, process: a.process,
        serviceId: a.serviceId, sip: a.sip, shiftName: shift.name, shiftStart: fmtSec(shift.s), shiftEnd: fmtSec(shift.e),
        duration: fmtSec(shift.e - shift.s), breakDuration: '00:00:00', status,
        actualLogin: g ? fmtSec(g.login) : null, actualLogout: g && g.logout != null ? fmtSec(g.logout) : null,
        lateBy: fmtSec(late), isLate: late > 0, remarks, auto: true,
        createdAt: old && old.auto ? old.createdAt : stamp, updatedAt: old && old.auto ? old.updatedAt : stamp
      };
      if (old && JSON.stringify(entry) === JSON.stringify(old)) continue;
      entry.updatedAt = stamp;
      if (idx >= 0) list[idx] = entry; else list.push(entry);
      list.sort((x, y) => x.agentName.localeCompare(y.agentName));
      changed++;
    }
  }
  return { changed, filledTo: [...complete].sort().pop() || null };
}
/* Rows for the roster_attendance table: planned shift against what happened, up to today.
   Unfinished days get a row only once the person has logged in. */
function attendanceRows({ dir, raw, rosters, from, today, fmtSec }) {
  const attendance = attendanceByAgent(dir, raw);
  const complete = new Set(raw.days.filter(d => d < today));
  const rows = [];
  for (const date of Object.keys(rosters).filter(d => d >= from && d <= today).sort()) {
    for (const e of Object.values(rosters[date]).flat()) {
      if (!e.createdAt) continue; // original sample entry with made-up times; autoFill replaces it
      if (!e.actualLogin && !complete.has(date)) continue;
      const g = attendance[`${e.employeeCode}-${e.serviceId}`]?.[date];
      const fromMis = g && fmtSec(g.login) === e.actualLogin;
      const total = e.actualLogin && e.actualLogout ? sec(e.actualLogout) - sec(e.actualLogin) : -1;
      rows.push({
        date, serviceId: e.serviceId, employeeCode: e.employeeCode, agentName: e.agentName, process: e.process, sip: e.sip,
        shiftStart: e.shiftStart, shiftEnd: e.shiftEnd, rosterStatus: e.status,
        attendanceStatus: e.actualLogin ? 'Present' : e.status === 'Present' ? 'Absent' : e.status,
        actualLogin: e.actualLogin, actualLogout: e.actualLogout, totalTime: total >= 0 ? fmtSec(total) : null,
        lateBy: e.lateBy, isLate: e.isLate, source: !e.actualLogin ? null : !fromMis ? 'manual' : g.source === 'punch' ? 'biometric' : 'dialer',
        remarks: e.remarks || ''
      });
    }
  }
  return rows;
}
module.exports = { autoFill, attendanceRows };
