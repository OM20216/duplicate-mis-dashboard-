# internal-dashboard

Internal MIS dashboard (static HTML/CSS/JS) for Open Mind Services, plus n8n workflow exports used by the project and a new PHP + React Flow workflow engine prototype.

## Project structure

- `index.html` — launcher/sign-in page (Microsoft MSAL). Redirects to admin/process dashboard based on allowlisted account in `assets/js/auth.js`.
- `admin.html` — admin rollup view (overview, leaderboard, AI insights, chatbot).
- `process.html` — process dashboard (dashboard, agent benchmark, AI insights, chatbot, reports/export).
- `tracker-form.html` — tracker submission form (separate flow).
- `roster/` — Agent Roster (own Node server, see `roster/README.md`). Shown inside the dashboard by the sidebar's Roster item (`renderRoster()` in `assets/js/app.js` loads `/roster/?embed=1` in a frame); `/roster/` also works as a full page. `workflow-engine/public/index.php` serves the page and passes `/roster/api/*` to `http://127.0.0.1:8090` (override with `ROSTER_URL`) for signed-in users; non-admins only view the processes listed for them in `access.php`; only admins can add, change or delete. On Windows the `MIS Workflow Scheduler` task starts it when it is not running (this PC only, log in `workflow-engine/storage/roster-server.log`); on the Mac launchd runs it (`in.openmind.mis.roster`). Rosters are saved in the MySQL table `roster` in the `calls` database; `roster/data/` (not in git) holds a local copy.
- `assets/js/` — frontend logic (`auth.js`, `data.js`, `app.js`, charts/insights/chatbot/export/init scripts).
- `*.json` — n8n workflow exports (kept unchanged).

## Opening the dashboard (important)

This app uses Microsoft sign-in (MSAL) with:

```js
redirectUri: window.location.origin + window.location.pathname
```

So it must be opened from a URL that is registered as a redirect URI in the Azure AD app (`b8cda595-fd20-4d3c-a0e4-9cdf62af2028`).

- **Do not open via `file://...`** — causes `AADSTS500111` (invalid scheme).
- **Localhost / 127.0.0.1 dev mode:** loopback origins are not registered as SPA redirect URIs in Azure, so MSAL there would fail with `AADSTS50011`. `assets/js/auth.js` and `tracker-form.html` automatically use a local dev session (default `inder@openmind.in`, admin) on `localhost`/`127.0.0.1` only; all hosted origins still use real Microsoft sign-in unchanged. To test another allowlisted role locally, add `?devUser=amandeep@openmind.in` to the URL.
- **To use real Azure sign-in locally instead**, add the exact page URL(s) (e.g. `http://127.0.0.1:8080/`, `http://127.0.0.1:8080/index.html`, `http://127.0.0.1:8080/admin.html`, `http://127.0.0.1:8080/process.html`, `http://127.0.0.1:8080/tracker-form.html`) under Azure Portal > App Registrations > `b8cda595-fd20-4d3c-a0e4-9cdf62af2028` > Authentication > Single-page application.
- For full n8n replacement, host this dashboard on the same PHP engine origin (so `/webhook/*` is available). The Azure redirect URI must match that hosted URL.

## Backend/webhooks used by frontend

Frontend webhook base is configurable via `assets/js/config.js`:

```js
window.WEBHOOK_BASE = window.WEBHOOK_BASE || '/webhook/'; // local PHP engine (default)
```

Rollback to n8n: set `window.WEBHOOK_BASE = 'https://automation.openmindhelpline.com/webhook/';`

Main dashboard (`assets/js/data.js`, `assets/js/audit-export.js`): `mis-dashboard`, `call-audit-export`, `psri-attendance`, `vmm-productivity`, `nihon-productivity`, `infres-productivity`, `tracker-hst-summary`, `tracker-hst-allocation-report`, `tracker-psri-ob-detail`, `tracker-email-productivity`, `tracker-appreciation-escalation`, plus insight endpoints (`tracker-training`, `tracker-quality`, `tracker-downtime`, `tracker-conversion`, `tracker-ob-activity`, `tracker-hourly`, `tracker-fresh-calls`, `tracker-stg-tagging`, `tracker-psri-appointments`).

Tracker form (`tracker-form.html`): `unified-tracker-form` (POST), `tracker-last-submissions`, `tracker-ondc-agent-names`, `resmed-flagged-tags`, `resmed-send-daily-report`.

Note: `tracker-nps-feedback`, `tracker-complaints`, `tracker-order-tracking`, `tracker-voc-rca`, `tracker-sdr-detail`, `tracker-mdr-detail` are present in older docs/engine stubs but are not referenced by current frontend JS.

## What the replacement fetches (data sources)

The PHP replacement reads from MySQL (`DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASS`, default DB `calls`) instead of Google Sheets/n8n runtime data.

| Endpoint | Source (MySQL) | Notes |
|---|---|---|
| `mis-dashboard` | `calls.combined_summary` (+ process filter) | Mapped to frontend column names (`Date`, `Process Name`, inbound/OB/AHT/APT/CRM/email/missed/SLA/pick-time fields). |
| `call-audit-export` | `calls.quality_audit`, `calls.activity_tracker`, `calls.dim_process` | Returns `{qualityAudits, appreciationEscalation}`. |
| `tracker-training` | `calls.training_tracker` + `dim_process` | Aggregated to `metric_type=training`. |
| `tracker-quality` | `calls.quality_audit` + `dim_process` | Aggregated to quality score rows (+ Baxter breakdown). |
| `tracker-downtime` | `calls.activity_tracker` (`type='Downtime'`) | Aggregated by reason/category. |
| `tracker-conversion` | `calls.resmed_conversion` | Aggregated by closure type. |
| `tracker-ob-activity` | `calls.call_disposition` (OUTBOUND) | Agent mapped by SIP prefix/service mapping. |
| `tracker-hourly` | `calls.call_disposition` (missed/abandon inbound) | Hourly missed summary. |
| `tracker-fresh-calls` | `calls.call_disposition`, `calls.crm_daily_summary` | Fresh/callback comparison rows. |
| `tracker-stg-tagging` | `calls.call_disposition` (`Case Logged,N` notes) + `agent_alt_numbers`/`daywise_summary`/`essl_agent_mapping` | Facility STG/case-logged counts; SIP resolved to agent name. |
| `tracker-email-productivity` | `calls.email_tagged_daily` | Live email counts. |
| `tracker-appreciation-escalation` | `calls.activity_tracker` (`Appreciation`/`Escalation`) | Live counts. |
| `tracker-psri-appointments` | `calls.crm_daily_summary` | PSRI appointment/CRM/incomplete case metrics. |
| `tracker-psri-ob-detail` | `calls.psri_leads_by_agent`, `calls.psri_no_show_by_agent`, `calls.psri_ob_followups_by_agent` | Long-format rows for PSRI charts. |
| `psri-attendance` | `calls.essl_daily_attendance` | DB-backed replacement (original JSON workflow uses SharePoint/Graph). |
| `vmm-productivity` / `infres-productivity` / `nihon-productivity` | `calls.crm_daily_summary` | DB-backed CRM productivity rows. |
| `tracker-last-submissions` | `activity_tracker`, `quality_audit`, `training_tracker`, `resmed_conversion` | Recent submissions by `audited_by`. |
| `unified-tracker-form` (POST) | Inserts into tracker tables (`activity_tracker`/`quality_audit`/`training_tracker`/`resmed_conversion`) | Basic local form-write handler. |
| `tracker-ondc-agent-names` | `calls.ondc_agent_name_mapping` | Name mapping rows. |
| `resmed-flagged-tags` | `calls.call_tag_corrections` | ResMed flagged tag rows. |
| `resmed-send-daily-report` | Runs JSON workflow (`resmed_daily_report_email.json`) against `calls` report data | Builds report; mail send works when Graph/SMTP is configured, otherwise stubbed. |

Not wired to a live local source (returns `[]` unless proxied/imported): unused `tracker-nps-feedback`, `tracker-complaints`, `tracker-order-tracking`, `tracker-voc-rca` (not referenced by current frontend JS; upstream n8n returns 404). `tracker-hst-summary` / `tracker-hst-allocation-report` are served locally from staged snapshot tables (`hst_summary_snapshot`, `hst_allocation_report_snapshot`) when imported.

## n8n workflow exports in this repo (loaded in React Flow engine)

All 12 are loaded by `workflow-engine` and visible in `/app.html`.

| File | Workflow | Trigger / Webhook | Current runtime note |
|---|---|---|---|
| `combined_summary_daily_job.json` | Combined Summary Daily Job | Schedule daily 09:30 + manual | Runnable via `/api/run` / `/api/run-schedule` (DB-writing). |
| `combined_summary_backfill_range.json` | Combined Summary Backfill (Date Range - Fast) | Manual | Runnable via `/api/run` (DB-writing). |
| `crm_cases_daily_load.json` | CRM Cases Daily Load (VMM, Infres, Baxter) | Schedule daily 09:05, **disabled until approved**; manual trigger | Replaces the n8n loads of `crm_daily_summary` for these three. Rules rebuilt from the CRM databases and checked against 1-28 Dec 2026 (temporary table): VMM 621/624, Infres 137/138, Baxter 1032/1088 values equal; Baxter differences are statuses that changed after the original load. LOTS still needs its Vtiger login. Set `MANUAL_FROM`/`MANUAL_TO` in `Compute Dates` to reload past days. |
| `crm_nihon_mysql.json` | Nihon CRM to MySQL | Schedule daily 08:00 | Runnable via engine (needs source/creds as configured). |
| `nihon_productivity_webhook.json` | Tracker Nihon Productivity Webhook | `GET /webhook/nihon-productivity` | Loaded in React Flow; webhook currently served by DB-backed handler for local reliability. |
| `ondc.json` | ONDC Productivity Report Email | Manual Trigger + `POST /webhook/ondc-generate-report` (body `{"date":"YYYY-MM-DD"}`) | Imported from `C:\Users\Admin\Downloads\ondc.json` (recipients updated to `inder@openmind.in, intern@openmind.in`, CC empty); runs end-to-end against local MySQL (10 queries → merge → aggregate → HTML report → Gmail stub). Subject `Productivity Report <date>`; Gmail send stubbed until mail login is configured. |
| `psri_attendance_webhook.json` | PSRI attendance webhook | `GET /webhook/psri-attendance` + manual | Loaded in React Flow; webhook currently served by DB-backed handler (original needs Graph/SharePoint OAuth). |
| `psri_daily_report_email.json` | PSRI Daily Report Email | Schedule daily 10:30 IST (active `Daily at 10:30am`, sent to `intern@openmind.in` and `inder@openmind.in`; `Daily at 10am1` disabled) | Runs end-to-end via JSON workflow against local MySQL: builds daily email HTML + `PSRI_Monthly_Matrix_<MonYYYY>.csv`; Gmail send is stubbed until `gmailOAuth2` credentials are configured. |
| `psri_monthly_report_email.json` | PSRI Monthly Report Email | Schedule 1st of each month 10:30 IST (catches up for 7 days) | Same layout and rules as the daily report with whole-month totals, plus a day-by-day CSV. To rebuild a month, set `MANUAL_MONTH_OVERRIDE` in `Compute Dates`. Needs the same mail login as the daily report. |
| `resmed_daily_report_email.json` | ResMed Daily Report Email | Schedule daily 10:00 + `GET /webhook/resmed-send-daily-report` | Runs via JSON workflow; report builds, Gmail send stubbed until credentials configured. |
| `resmed_tag_correction_notification_email.json` | ResMed Call Tag Correction Notification Email | Schedule daily 09:00 | Loaded/runnable; mail send needs credentials. |
| `tracker_appreciation_escalation_webhook.json` | Tracker Appreciation Escalation Webhook | `GET /webhook/tracker-appreciation-escalation` | Loaded in React Flow; webhook currently served by DB-backed handler. |

Note: Some webhook endpoints used by the frontend do not have JSON exports in this repo. Missing dashboard/tracker endpoints are served by `workflow-engine/src/BuiltinEndpoints.php` (DB-backed) where possible.

## What was added (n8n -> PHP + React Flow engine)

A new `workflow-engine/` was added to run/visualize the existing n8n workflow JSON files **without changing the workflow JSONs**.

### Added files

- `workflow-engine/public/index.php` - API + webhook front controller
- `workflow-engine/public/app.html` - React Flow UI (visual workflow viewer)
- `workflow-engine/src/Workflow.php` - loads n8n JSON and converts to React Flow graph
- `workflow-engine/src/Runner.php` - executes workflow nodes
- `workflow-engine/src/node_runner.js` - executes n8n Code-node JS with n8n-like shim (`, `, `, `items`, etc.)
- `workflow-engine/src/DB.php` - MySQL execution via PDO
- `workflow-engine/src/Scheduler.php` - due-schedule runner (IST, disabled-trigger aware)
- `workflow-engine/src/BuiltinEndpoints.php` - DB-backed dashboard/tracker webhook handlers
- `workflow-engine/src/Auth.php` - Microsoft sign-in/session auth for `/api/*` and `/webhook/*`
- `workflow-engine/src/Mailer.php` - SMTP mail sender (optional)
- `workflow-engine/src/GraphMailer.php` - Microsoft Graph `Mail.Send` OAuth sender (optional)
- `workflow-engine/tools/run-schedule.php` / `run-schedule.cmd` - Task Scheduler entrypoint
- `workflow-engine/tools/import-hst-snapshots.php` - import/refresh staged HST snapshot tables
- `workflow-engine/tools/send-workflow-mail.php` - manual workflow mail send/test
- `workflow-engine/tools/graph-auth.php` - one-time delegated Graph OAuth setup
- `workflow-engine/config.php` - DB/node/mail/auth config (local secrets via gitignored `config.local.php`)
### Engine routes

- `GET /api/workflows` — list workflow JSON files
- `GET /api/workflow?file=...` — workflow as React Flow nodes/edges
- `POST /api/run?file=...` — run from manual trigger
- `POST /api/run-schedule` — run due scheduled workflows
- `ANY /webhook/<path>` — execute matching workflow webhook (n8n-style path)

### Supported n8n node types (current)

- `n8n-nodes-base.webhook`
- `n8n-nodes-base.manualTrigger`
- `n8n-nodes-base.scheduleTrigger` (basic hour/minute interval)
- `n8n-nodes-base.code` (runs via Node shim)
- `n8n-nodes-base.mySql` (`executeQuery`)
- `n8n-nodes-base.httpRequest`
- `n8n-nodes-base.merge`
- `n8n-nodes-base.respondToWebhook`

Recognized but requires real credential/connector wiring:
- `n8n-nodes-base.gmail`
- `n8n-nodes-base.microsoftOutlook`
- OAuth-based `httpRequest` calls (e.g. Microsoft Graph) need credentials/token setup

## Run the workflow engine locally

1. Configure DB credentials (do not commit secrets):
   - Preferred: set env vars `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS`
   - Or copy `workflow-engine/config.local.example.php` to `workflow-engine/config.local.php` (gitignored) and fill values.

2. Start PHP server from repo root.

**Windows (PHP 8.3 ZTS recommended on this PC):**
```powershell
# Use the ZTS build on this machine (NTS php.exe is blocked by Application Control)
& "C:\Users\Admin\AppData\Local\Microsoft\WinGet\Packages\PHP.PHP.8.3_Microsoft.Winget.Source_8wekyb3d8bbwe\php.exe" -S 127.0.0.1:8080 -t workflow-engine/public
```

**WSL (used on this machine):**
```bash
wsl.exe -e sh -lc "cd '/mnt/c/Users/Admin/Desktop/MIS automation/internal-dashboard' && php -S 127.0.0.1:8080 -t workflow-engine/public"
```

3. Open:
- Dashboard (served by PHP engine, same-origin `/webhook/*`): `http://127.0.0.1:8080/`
- React Flow workflow viewer: `http://127.0.0.1:8080/app.html`
- Health check: `http://127.0.0.1:8080/api/health`

4. Test webhook (example):
- `http://127.0.0.1:8080/webhook/psri-attendance?from=2026-04-01&to=2026-04-02`

## Switching frontend from n8n to this engine

Frontend webhook base is now configurable in `assets/js/config.js`:

```js
window.WEBHOOK_BASE = window.WEBHOOK_BASE || '/webhook/';
```

- **Same-origin PHP engine (recommended for replacement):** keep `/webhook/` and serve the dashboard + engine from the same host.
- **Engine on another host:** set `window.WEBHOOK_BASE` to the full engine URL, e.g. `https://your-domain/webhook/`.
- **Rollback to n8n:** set `window.WEBHOOK_BASE = 'https://automation.openmindhelpline.com/webhook/';`

Files using this config:
- `assets/js/config.js`
- `assets/js/data.js`
- `assets/js/audit-export.js`
- `tracker-form.html` (and config is included by `index.html`, `admin.html`, `process.html`, `tracker-form.html`)

## Current status (PHP + React Flow replacement)

- **Done (code):** frontend webhook URLs are configurable and default to same-origin `/webhook/`; PHP engine added (`workflow-engine/`) to load existing n8n JSON workflows and serve `/webhook/<path>` + React Flow UI.
- **Done (local run, verified 2026-12-30):** engine runs on this PC with **PHP 8.3.38 ZTS** (`C:\Users\Admin\AppData\Local\Microsoft\WinGet\Packages\PHP.PHP.8.3_Microsoft.Winget.Source_8wekyb3d8bbwe\php.exe`) + Node.js `v24.21.0`; required PHP extensions enabled (`pdo_mysql`, `mysqli`, `openssl`, `curl`, `mbstring`, `fileinfo`). The NTS `php.exe` from the same winget source is blocked by Windows Application Control on this machine, so the ZTS build is the working runtime. `/api/health` responds OK and `/api/workflows` lists 12 workflows.
- **Done (React Flow verified):** `workflow-engine/public/app.html` loads `reactflow@11.11.4` (UMD), `Workflow::toReactFlow()` renders graphs, all 12 `/api/workflow?file=...` endpoints return nodes/edges (PSRI daily = 50 nodes / 48 edges; ONDC = 29 nodes / 37 edges). Dashboard/engine pages served 200 locally (`/index.html`, `/admin.html`, `/process.html?process=PSRI`, `/app.html`).
- **Done (DB-backed webhooks):** `workflow-engine/src/BuiltinEndpoints.php` serves dashboard/tracker endpoints directly from the configured MySQL database using the exact row shapes the frontend expects (`mis-dashboard`, `call-audit-export`, tracker insights, `tracker-last-submissions`, `unified-tracker-form`, `tracker-ondc-agent-names`, `resmed-flagged-tags`, `psri-attendance`, etc.).
- **Accuracy parity (no math/logic changes):** `/webhook/mis-dashboard` is served from local MySQL with `BuiltinEndpoints::COMBINED_COLUMNS` aligned to upstream n8n. Local-vs-upstream parity sweep (27 endpoints): **23/27 exact row-for-row after sort**, 4 explained local-first diffs (`tracker-hst-summary`/`tracker-hst-allocation-report` now served from staged local HST snapshots; `tracker-email-productivity`/`tracker-appreciation-escalation` differ only where local DB is fresher than upstream for 2026-12-24). Frontend aggregation checks: **75/75 identical** on local vs upstream payloads (`aggregateProcess`/`aggregateAgents` across processes). No changes were made to `assets/js/*`, dashboard HTML/JSON, or engine JS/PHP workflow runner/graph logic for this parity pass.
- **HST offline mode (done 2026-12-29):** `tracker-hst-summary` and `tracker-hst-allocation-report` are served from local MySQL snapshot tables (`hst_summary_snapshot`, `hst_allocation_report_snapshot`) imported from staged exports (`workflow-engine/snapshots/tracker-hst-summary.json.gz`, `tracker-hst-allocation-report.json.gz`; gitignored). Import/refresh tool: `php workflow-engine/tools/import-hst-snapshots.php` (`--refresh` pulls upstream). These endpoints are local-first, so they work offline.
- **Auto-scheduling (fixed & active on this PC, re-verified 2026-12-30):** Windows Task Scheduler task `MIS Workflow Scheduler` runs every minute and calls `POST /api/run-schedule` via `workflow-engine/tools/run-schedule.php` (ZTS `php.exe`, quoted absolute paths, working dir = repo root). Scheduler reports `LastTaskResult 0` and recent logs show `HTTP 200 {"ok":true,"ran":[],"failed":[]...}`. `Scheduler` evaluates due `scheduleTrigger` nodes once per day in `Asia/Kolkata` (`SCHEDULE_TIMEZONE` override), skips disabled triggers, and stores state in `workflow-engine/storage_schedule.json` (log: `workflow-engine/storage_schedule_task.log`, both gitignored by default but local copies were committed on 2026-12-30 by explicit request).
- **Mail delivery (code ready, credentials not configured):** workflow mail nodes (`gmail` / Microsoft Outlook send) can now send via **Microsoft Graph `Mail.Send` OAuth** (`workflow-engine/src/GraphMailer.php`, preferred for company mail) or **SMTP** (`workflow-engine/src/Mailer.php`). Graph supports app-only client credentials (`Mail.Send` application permission + admin consent) or delegated auth-code/refresh-token flow (`tools/graph-auth.php`). Configure only in gitignored `workflow-engine/config.local.php` (`graph`/`smtp`) or env vars; see `workflow-engine/config.local.example.php`. Mail nodes remain stubbed when unconfigured (no behavior change). Demo send tool: `php workflow-engine/tools/send-workflow-mail.php <workflow.json> <trigger> <to>`.
- **ONDC report (verified 2026-12-30):** `ondc.json` runs in the local React Flow/PHP engine (webhook bypasses upstream n8n). Recipients are restricted to `inder@openmind.in, intern@openmind.in` (no CC). ONDC has **no `scheduleTrigger`** by design right now, so it is **not sent daily** and runs only on manual trigger or `POST /webhook/ondc-generate-report`. No calculations/logic were changed from the original export.
- **PSRI daily report (verified 2026-12-29):** `psri_daily_report_email.json` (same as `C:\Users\Admin\Downloads\PSRI Daily Report Email.json`) runs end-to-end against local MySQL. Manual run: `POST /api/run?file=psri_daily_report_email.json&trigger=Daily+at+10:30am` (200). Generated `PSRI Call Center Daily Report 28th Dec'26 (Auto)` HTML + `PSRI_Monthly_Matrix.csv` (59 rows) with verified totals (28 Dec Total Calls 909 / MTD 19,690; High Value unique 4 day / 105 MTD). A demo mail containing the PSRI report (HTML + CSV) was sent to `inder@openmind.in` via the signed-in Outlook session and verified in Sent Items (manual demo; engine auto-send still requires Graph/SMTP credentials).
- **PSRI email matches n8n (2026-12-29):** sent end to end through a local test SMTP server; all 62 report lines equal the n8n email of 28 Dec, with `PSRI_Monthly_Matrix_Dec2026.csv` attached. `psri.cases.created` is already IST, so the `+330 MINUTE` shift was removed from `Build Query D` and `Build Monthly Matrix Query2` (the export was older than live n8n).
- **Mail safety:** `mail_test_to` in `config.local.php` redirects every workflow email to one inbox while testing. Mail nodes whose recipient is still `FILL_IN...@example.com` (both ResMed workflows) are skipped. `/api/run-schedule` reports `mail_sent` / `mail_skipped`.
- **Mail login still needed:** n8n sends from a Gmail account, so SMTP (`smtp.gmail.com`, port 587, app password) keeps the same sender. The delegated flow in `tools/graph-auth.php` is untested; for Graph use the app-only client secret.
- **Local sign-in:** loopback origins (`localhost`/`127.0.0.1`) use a local dev session to avoid `AADSTS50011`; hosted origins use real MSAL sign-in.
- **Server-side sign-in:** `workflow-engine/src/Auth.php` verifies the Microsoft ID token (company tenant only) and issues a session cookie. Every `/webhook/*` and `/api/*` data route needs it. Who sees which process is set in `workflow-engine/access.php` (replaces `ACCESS_MAP` in `auth.js`). `php -S` on localhost still signs in as a local dev admin.
- **Known blocker (by design):** `crm_nihon_mysql.json` node `Sent yesterday5` reads a mailbox that is not connected; do not run it until credentials/source are wired (it would overwrite `email_tags` with zeros).
- **Upstream proxy:** `config.php` ignores an empty `webhook_upstream` in `config.local.php`, so the default upstream n8n proxy remains active for feeds not staged locally (notably `psri-attendance`, which reads a SharePoint Excel sheet). `mis-dashboard`, `call-audit-export`, `tracker-last-submissions`, `resmed-flagged-tags`, `unified-tracker-form`, the two HST snapshot feeds, and `ondc-generate-report` always use local handlers/workflows first. Fully disabling the proxy requires an explicit change in `config.php` plus staging the remaining sources locally.

## Work completed (summary)

1. **n8n -> PHP + React Flow engine (workflow JSONs unchanged)**
   - Added `workflow-engine/` (`public/index.php`, `public/app.html`, `src/Workflow.php`, `Runner.php`, `node_runner.js`, `DB.php`, `Scheduler.php`, `config.php`).
   - Engine loads the existing n8n JSON exports, renders them as React Flow graphs, and executes webhook/manual/schedule flows.

2. **Frontend wired to local engine**
   - Added `assets/js/config.js` (`window.WEBHOOK_BASE = window.WEBHOOK_BASE || '/webhook/'`).
   - Updated `assets/js/data.js`, `assets/js/audit-export.js`, and tracker/dashboard HTML pages to use the configured base (n8n URL kept as fallback/rollback).

3. **Local dev sign-in fixed**
   - `assets/js/auth.js` + `tracker-form.html`: loopback origins (`localhost`/`127.0.0.1`) use a local dev session (default `inder@openmind.in`, admin; override with `?devUser=`) to avoid `AADSTS50011`. Hosted origins still use real Microsoft MSAL.

4. **DB-backed webhook handlers (no JSON export required)**
   - Added `workflow-engine/src/BuiltinEndpoints.php` and hooked it into `workflow-engine/public/index.php`.
   - Serves real MySQL data in the exact frontend shapes for dashboard/tracker endpoints (including `mis-dashboard`, `call-audit-export`, tracker insight endpoints, PSRI OB detail, STG tagging, attendance/productivity, etc.).

5. **Runner/engine fixes**
   - Fixed UTF-8 BOM issue in engine PHP/JS files (caused 500/"namespace must be first statement"/broken JSON).
   - Fixed n8n expression handling in SQL strings (`{{ ... }}` inside queries), primitive expression return values, and `respondToWebhook` `responseBody` expression evaluation.
   - `mySql` result rows emitted one item per row (SELECTs preceded by `--` comments work). `Scheduler` ignores disabled triggers and uses configurable IST timezone (`SCHEDULE_TIMEZONE`, default `Asia/Kolkata`).

6. **Security/config**
   - Removed hardcoded DB credentials from tracked config; `workflow-engine/config.php` now reads env vars / local override.
   - Added `workflow-engine/config.local.example.php`; gitignored `workflow-engine/config.local.php`, `workflow-engine/storage_schedule.json`, and staged HST snapshot files.

7. **Work completed today (2026-12-29)**
   - **Runtime/setup:** confirmed working runtime is PHP 8.3.38 ZTS (winget) with `pdo_mysql`/`mysqli`/`openssl`/`curl`/`mbstring`/`fileinfo`; NTS `php.exe` is blocked by Windows Application Control on this machine.
   - **React Flow/engine verification:** confirmed `reactflow@11.11.4` UI, `Workflow::toReactFlow()`, 9 workflows listed at the time, all workflow graph endpoints return nodes/edges; PSRI graph = 50 nodes / 48 edges.
   - **Accuracy/parity (no math/logic changes):** aligned `BuiltinEndpoints::COMBINED_COLUMNS` to upstream n8n `mis-dashboard`; parity sweep 23/27 exact row-for-row after sort, 4 explained local-first diffs; frontend aggregation checks 75/75 identical local vs upstream. No changes to `assets/js/*`, dashboard HTML/JSON, or engine JS/PHP workflow runner/graph logic.
   - **HST full offline mode:** staged HST snapshots (`workflow-engine/snapshots/*.json.gz`, gitignored), added importer `workflow-engine/tools/import-hst-snapshots.php`, created `hst_summary_snapshot` / `hst_allocation_report_snapshot` tables, and served `tracker-hst-summary` / `tracker-hst-allocation-report` from local DB.
   - **PSRI workflow verification:** imported/validated `psri_daily_report_email.json` (byte-identical to `C:\Users\Admin\Downloads\PSRI Daily Report Email.json`); manual run endpoint verified (`POST /api/run?file=psri_daily_report_email.json&trigger=Daily+at+10:30am` => 200). Active chain generated PSRI daily HTML + `PSRI_Monthly_Matrix.csv` (59 rows) with verified values (28 Dec Total Calls 909 / MTD 19,690; High Value unique 4 day / 105 MTD).
   - **Auto-scheduling fixed:** repaired broken Windows Task Scheduler action for `MIS Workflow Scheduler` (quoted ZTS PHP path + quoted script arg + correct working dir). Task now runs every minute with `LastTaskResult 0`; log shows `HTTP 200 {"ok":true,"ran":[],"failed":[]...}`.
   - **Mail delivery support added (no secrets committed):** added `workflow-engine/src/Mailer.php` (SMTP), `workflow-engine/src/GraphMailer.php` (Microsoft Graph `Mail.Send`, app-only client credentials or delegated PKCE refresh token), config/example updates, `workflow-engine/tools/graph-auth.php`, and `workflow-engine/tools/send-workflow-mail.php`. `Runner` now sends mail nodes via Graph/SMTP when configured; otherwise keeps existing stub behavior.
   - **Demo mail sent:** sent a demo PSRI report mail (HTML + CSV attachment) to `inder@openmind.in` via the signed-in Outlook session and verified in Sent Items (manual demo send; engine auto-send pending Graph/SMTP credentials).
   - **Git (today):** commits pushed on `php-engine-without-n8n` include `46eaf8b` (optional SMTP delivery), `906f7ff` (Microsoft Graph Mail.Send OAuth option), `4569cce` (send tool require fix). (`315a9fb` PSRI import and `2cd0abe` local DB-backed engine work were also part of this effort.)

8. **Work completed on 2026-12-30**
   - **Manual-run timeout fixed (`1b58806`):** added `set_time_limit(0);` in `workflow-engine/public/index.php` so long `/api/run` jobs (e.g. PSRI daily/monthly against remote MySQL) no longer hit PHP's 30s default. Verified PSRI daily (`Daily at 10:30am`) and PSRI monthly (`Monthly on 1st at 10:30am`) both returned 200 with all nodes executed. README workflow count updated to 12.
   - **ONDC workflow added to React Flow (`b2098ec`):** copied `C:\Users\Admin\Downloads\ondc.json` into the repo (original import byte-identical to the Downloads export; later only the Send Gmail recipient fields were changed by explicit request). `/api/workflows` lists 12 workflows and `/api/workflow?file=ondc.json` renders 29 nodes / 37 edges.
   - **ONDC end-to-end verification (no logic/math changes):** `POST /webhook/ondc-generate-report` with `{}`, `{"date":"2026-12-29"}` and `{"date":"2026-12-28"}` returned 200 with the expected `report_date`; `POST /api/run?file=ondc.json&trigger=Manual+Trigger` completed all 27 active nodes (~3.9s), executed all 10 MySQL queries, and generated `Productivity Report 2026-12-29` HTML (15,506 chars, 6 tables, no `undefined`/`NaN`/`Infinity`/`null` artifacts). Direct-SQL cross-checks matched: IB answered 34, OB dialed 37, missed/abandon 3, unique handled chats 402, pending cases 81 (MTD 1,672), chat-vs-unique-order 82.0% (332/405), Email-origin conversations 232; day totals 64 calls / 189 tickets / 402 chats / 90% utilization; MTD totals 1,474 calls / 3,717 tickets / 10,462 chats / 80% utilization.
   - **ONDC routing fix (`c45dba3`):** discovered `config.php` ignores an empty `webhook_upstream` in `config.local.php`, so ONDC webhook calls were being forwarded to hosted n8n instead of the local React Flow JSON. Disabling the proxy globally broke `psri-attendance` (SharePoint source still upstream; local `essl_daily_attendance` only went to 2026-11-16), so the global proxy was restored and only `ondc-generate-report` now bypasses the proxy in `workflow-engine/public/index.php`. Other un-staged feeds still use upstream n8n.
   - **ONDC email recipients changed by explicit request (`a776341`):** `Send Gmail` updated to `sendTo = inder@openmind.in, intern@openmind.in` and `ccList = ""` (no other To/CC). All 29 nodes, connections, pinData, Code nodes, SQL queries, HTML, triggers and expressions remain unchanged except those two recipient fields.
   - **ONDC scheduling confirmed:** `ondc.json` has **0 `scheduleTrigger` nodes** (Manual Trigger + `POST /webhook/ondc-generate-report` only), so the Windows scheduler will not auto-run it. No ONDC daily report was generated during checks.
   - **Full local state added to git, excluding credentials (`202e317`, `45b7b95`):** force-added 320 ignored local files (2 HST snapshot `.json.gz` files, 315 `workflow-engine/storage/` files including PSRI demo previews/CSV/PDF + session files, `storage_schedule.json`, `.lock`, scheduler task log). `workflow-engine/config.local.php` (live DB password) was intentionally excluded and remains gitignored locally.
   - **Full end-of-day verification (2026-12-30):** PHP lint 0 failures across `workflow-engine/*.php`; Node `v24.21.0`; `/api/health` 200; all UI pages 200; `window.WEBHOOK_BASE = '/webhook/'`; all 12 workflow graphs load; 23 dashboard/tracker webhooks returned 200 with expected rows (`mis-dashboard` 15,007, HST 27,363 / 14,865, `psri-attendance` 196, etc.); Windows task `MIS Workflow Scheduler` Ready with `LastTaskResult 0` and last checks `HTTP 200 {"ok":true,"ran":[],"failed":[]}`. No daily report was generated.

## What is still needed for full n8n replacement

1. **Mail credentials (to enable automatic workflow emails)**
   - Configure **Microsoft Graph Mail.Send** (preferred for company mailbox) or SMTP in gitignored `workflow-engine/config.local.php` (`graph`/`smtp`) / env vars.
   - Graph app-only setup: app `b8cda595-fd20-4d3c-a0e4-9cdf62af2028` needs **Application permission Mail.Send + admin consent**, a client secret, and `sender` mailbox. Delegated setup: use `php workflow-engine/tools/graph-auth.php url|complete|status`.
   - Until configured, mail nodes remain stubbed (reports still generate).
   - ONDC auto-send is additionally waiting for the exact IST schedule time (and days) the user will provide; do **not** add a daily `scheduleTrigger` until that is confirmed. ONDC recipients are fixed to `inder@openmind.in, intern@openmind.in` only (no CC).

2. **HST source freshness & 4 unused endpoints**
   - `tracker-hst-summary`, `tracker-hst-allocation-report` are served offline from staged snapshot tables; refresh with `php workflow-engine/tools/import-hst-snapshots.php --refresh` (or wire Graph/SharePoint OAuth + workflow export).
   - `tracker-nps-feedback`, `tracker-complaints`, `tracker-order-tracking`, `tracker-voc-rca` are unused by current frontend JS and upstream n8n returns 404; add only if needed.

3. **Wire remaining credentials not stored in n8n JSON exports**
   - Microsoft Graph / SharePoint / Excel OAuth for `httpRequest` nodes (e.g. original PSRI attendance SharePoint fetch) if you want live SharePoint instead of DB-backed/local snapshot handling.
   - `crm_nihon_mysql.json` mailbox read (`Sent yesterday5`) remains blocked until Outlook/mailbox credentials/source are connected.

4. **Deploy on a working PHP host (same origin as dashboard)**
   - Serve dashboard + `workflow-engine/public` from the same domain.
   - Keep `WEBHOOK_BASE='/webhook/'` (or set full URL if separate host).

5. **Azure AD redirect URI**
   - Add the exact deployed dashboard URL(s) as SPA redirect URIs for app `b8cda595-fd20-4d3c-a0e4-9cdf62af2028` (MSAL uses current page URL).

6. **Scheduling**
   - Done on this PC (`MIS Workflow Scheduler` every minute). On another host, schedule `php workflow-engine/tools/run-schedule.php` (or POST `/api/run-schedule`) every minute.

## Notes / current limitations

- Workflow JSON files are n8n exports. `psri_daily_report_email.json` was imported from the provided Downloads export (IST date fix applied to two active nodes on 2026-12-29); `ondc.json` was imported from `C:\Users\Admin\Downloads\ondc.json` on 2026-12-30 (only `Send Gmail` recipients/CC changed to `inder@openmind.in, intern@openmind.in`, no CC). `combined_summary_*` were updated on 2026-12-24 to the rules live in n8n; `resmed_tag_correction_notification_email.json` date reference was fixed.
- **No frontend/math/logic changes:** dashboard calculation/aggregation logic and workflow business logic were not changed for the parity/offline/scheduling/mail wiring work; changes were limited to engine endpoints/config/runtime/mail transport and docs.
- Windows NTS `php.exe` may be blocked by Application Control on this PC; use the PHP 8.3 ZTS build.
- n8n credentials (Graph/SMTP/Gmail/Outlook/SharePoint OAuth) are not exported in workflow JSON; configure via env vars or gitignored `workflow-engine/config.local.php`.
- `webhook_upstream` remains enabled for feeds without local staged data (e.g. `psri-attendance`); ONDC's `ondc-generate-report` bypasses the proxy and always runs locally.
- For scheduled workflows, `POST /api/run-schedule` is triggered every minute by Task Scheduler on this PC.