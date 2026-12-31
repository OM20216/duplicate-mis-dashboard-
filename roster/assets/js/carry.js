/* Carry a changed shift forward for one person. Used by the server and by offline mode.
   Starting the day after `date`, up to `until`:
   - empty date          -> gets the new shift (Sunday = Week Off for Mon-to-Sat processes)
   - same shift as before -> changed to the new shift
   - Week Off, Leave etc. -> status kept, only its stored shift follows
   - a different shift    -> stop: it was set on purpose and applies from there on
   Returns [{ date, status, isNew }]. */
function planCarry({ date, until, start, end, old, getEntry, sundayOff }) {
  const plan = [];
  const day = new Date(date + 'T00:00:00Z');
  for (;;) {
    day.setUTCDate(day.getUTCDate() + 1);
    const d = day.toISOString().slice(0, 10);
    if (d > until) return plan;
    const e = getEntry(d);
    if (!e) {
      plan.push({ date: d, status: sundayOff && day.getUTCDay() === 0 ? 'Week Off' : 'Present', isNew: true });
      continue;
    }
    const is = s => s && e.shiftStart === s.shiftStart && e.shiftEnd === s.shiftEnd;
    if (is({ shiftStart: start, shiftEnd: end })) continue;
    if (e.status === 'Present' && !is(old)) return plan;
    plan.push({ date: d, status: e.status, isNew: false });
  }
}
if (typeof module !== 'undefined') module.exports = { planCarry };
