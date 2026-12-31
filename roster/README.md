# MIS Command Center — Agent Roster

Roster module of the internal dashboard. Open it from the dashboard sidebar (`/roster/`), where the dashboard's sign-in and process access apply. The dashboard starts the Node server in this folder by itself, for this PC only. `start.bat` is only for using the roster without the dashboard: it opens port 8090 to the network **without any sign-in**, and does nothing while the dashboard's copy is running. It reads MIS through `../workflow-engine/config.local.php`.

## Run & share with your manager

- **Double-click `start.bat`** — starts the server and prints the shareable links (e.g. `http://172.16.0.229:8090/`), then opens `http://127.0.0.1:8090/` on this PC.
- **One-time firewall setup:** double-click `allow-firewall.bat` (approves the Windows UAC prompt) so other devices on the same Wi-Fi/network can reach port 8090.
- Send your manager the printed `http://<this-PC-IP>:8090/` link — they just click it in their browser; no installation needed. Keep this PC on and `start.bat` / the server running.
- If you're both connected to the same Tailscale network, the `http://100.85.141.63:8090/` link works remotely too.
- Or run `node server.js` in this folder (listens on `0.0.0.0:8090` by default; override with `HOST` / `PORT` env vars).

## Features

- **Separate roster for every process** (8 processes: Baxter, Infres, LOTS, Nihon, ONDC, PSRI, ResMed, VMM) — switch via the Process dropdown at the top. Each process has the **same format** and its own roster (own agents, backend shift options, Add/Edit/Delete, Generate Full Roster, and CSV export). Rosters are stored by **date + process** in the MIS MySQL table `roster`, and an agent can only be saved to their own process roster.
- **Date-wise roster table:** one row per agent and one column per date in the `From`-`To` range (default: 1st of the month to today), with Total Available / Week Offs / Leaves columns per agent on the right. Each cell shows the shift time or status; click it for full details, edit or delete, and future dates have a shift dropdown in the cell that saves for that one person and date. The **All Processes** option combines every process (view-only).
- **Add new agent:** in the Add New Roster form. Saved in `data/custom-agents.json`, never in MIS; attendance is matched by employee code and SIP from the day they are added. Remove them on the Agent Directory page (future rosters are deleted, past ones kept).
- **Carry forward:** changing a working shift (dropdown, or Add/Edit with the box ticked) also applies it to that person's next dates until the end of the month. It stops at a later date that already has a different shift and keeps week offs/leaves. Sundays become Week Off for Mon-to-Sat processes. Rules: `assets/js/carry.js`; API: `POST /api/roster/shift`.
- **Automatic fill from attendance:** at start and every 15 minutes the server reads MIS dialer logins (`login_events`) and biometric punches (`essl_attendance_logs`) through `backend/attendance.php`, and `backend/autofill.js` fills past days. Actual times are real; shifts, week offs and leaves are estimates (see Remarks). Rosters entered by a person keep their shift and status. Future dates are planned by hand.
- **Add New Roster:** pick a future date and either all agents of a process (default) or one agent. Agents who already have a roster that day are skipped, never overwritten.
- **Export:** the top CSV icon exports the table as shown; **Export All Rosters** exports full details for every process in the range.
- **Roster details popup (HH:MM:SS):** shift name, roster start/end, duration, break, status, actual login/logout, late by, remarks, employee code, SIP, and process.
- **Top date controls:** `From` / `To` sets the table's date columns; picking `Date` or `To` shows the 1st of that month up to that date, and `From` can then be changed. The `Date` picker (or a column heading) selects the roster day being viewed/edited for the selected process.
- **SIP, Process and Shift are backend-owned:** `backend/directory.php` reads the live MIS MySQL tables (`essl_agent_mapping`, `dim_process`, `process_shift_schedule`) and the server always resolves agent name, SIP, process and allowed shift windows from that directory — client-supplied values for those fields are ignored. Shift times can be any start and end time; times that do not match a process shift are saved as `Custom Shift`. If MySQL is unreachable, it falls back to the snapshot in `data/agents.json`.
- Full-details popup per roster; CSV export; light/dark theme toggle.
- **Freeze rule (enforced in UI + server API, IST):** today and the previous 2 days are **locked (read-only)**; **future dates are editable** so upcoming rosters can be prepared without touching recent history.
- **Late-by:** `max(0, actual login − roster start − 60s grace)` (MIS attendance convention).

## Files

| File | Purpose |
|---|---|
| `index.html` | MIS Command Center shell + Roster / Agent Directory / Edit Rules views |
| `assets/css/style.css` | Exact MIS Command Center theme copied from the live dashboard |
| `assets/css/roster.css` | Roster module styles extending the theme |
| `assets/js/roster.js` | Roster UI, filters, modals, lock logic, CSV export, offline fallback |
| `server.js` | Zero-dependency Node API + static file server; enforces the freeze rule and backend-owned directory fields |
| `backend/directory.php` | Backend directory service reading live MIS MySQL tables for SIP, process and shift windows |
| `data/agents.json` | Backend directory snapshot from MySQL `essl_agent_mapping` + `process_shift_schedule` (fallback) |
| `backend/schema.sql` | The MySQL tables: `roster` (saved rosters) and `roster_attendance` (planned shift against actual attendance per agent per day, empty for now; with `FILL_ATTENDANCE = true` in `server.js` it is refilled every 15 minutes for the last 5 weeks) |
| `backend/store.php` | Reads and writes those tables; each save is all or nothing |
| `data/rosters.json` | Local copy of the table (previous copy in `rosters.backup.json`), shown if MySQL is down; never saved from |
| `data/custom-agents.json` | Agents added in the app (still a file, not in MySQL) |
| `start.bat` | Starts the Node server and prints shareable LAN/Tailscale links |
| `allow-firewall.bat` | One-time admin step to allow inbound TCP 8090 through Windows Firewall |

## API (port 8090)

- `GET /api/bootstrap` — today, frozen range, editable-from date, process names, agent directory
- `GET /api/roster?date=YYYY-MM-DD&process=NAME` — that process's roster for the date + lock status (omit `process` for all entries)
- `GET /api/roster?from=&to=&process=NAME` — history rows by date + process
- `POST /api/roster` — add/upsert entries into a process roster (`{ date, process, entry }` or `{ date, process, entries }`)
- `PUT /api/roster/:id` — update an entry in its process roster
- `DELETE /api/roster/:id?date=YYYY-MM-DD&process=NAME` — delete an entry
- `POST /api/roster/generate` — generate a process's full roster for a future date (`{ date, process, overwrite }`)

All write endpoints return `403` for today or any past date, and `400` if the process does not match the backend directory or a time is invalid.
