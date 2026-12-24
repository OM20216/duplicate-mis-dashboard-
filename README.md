# internal-dashboard

Internal MIS dashboard (static HTML/CSS/JS) for Open Mind Services, plus n8n workflow exports used by the project and a new PHP + React Flow workflow engine prototype.

## Project structure

- `index.html` — launcher/sign-in page (Microsoft MSAL). Redirects to admin/process dashboard based on allowlisted account in `assets/js/auth.js`.
- `admin.html` — admin rollup view (overview, leaderboard, AI insights, chatbot).
- `process.html` — process dashboard (dashboard, agent benchmark, AI insights, chatbot, reports/export).
- `tracker-form.html` — tracker submission form (separate flow).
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
| `resmed-send-daily-report` | Runs JSON workflow (`resmed_daily_report_email.json`) against `calls` report data | Builds report; Gmail send node is stubbed without credentials. |

Not fetched locally (no DB source/shape wired): `tracker-hst-summary`, `tracker-hst-allocation-report` (HST SharePoint/Excel), and unused `tracker-nps-feedback/complaints/order-tracking/voc-rca`. |

## n8n workflow exports in this repo (loaded in React Flow engine)

All 9 are loaded by `workflow-engine` and visible in `/app.html`.

| File | Workflow | Trigger / Webhook | Current runtime note |
|---|---|---|---|
| `combined_summary_daily_job.json` | Combined Summary Daily Job | Schedule daily 09:30 + manual | Runnable via `/api/run` / `/api/run-schedule` (DB-writing). |
| `combined_summary_backfill_range.json` | Combined Summary Backfill (Date Range - Fast) | Manual | Runnable via `/api/run` (DB-writing). |
| `crm_nihon_mysql.json` | Nihon CRM to MySQL | Schedule daily 08:00 | Runnable via engine (needs source/creds as configured). |
| `nihon_productivity_webhook.json` | Tracker Nihon Productivity Webhook | `GET /webhook/nihon-productivity` | Loaded in React Flow; webhook currently served by DB-backed handler for local reliability. |
| `psri_attendance_webhook.json` | PSRI attendance webhook | `GET /webhook/psri-attendance` + manual | Loaded in React Flow; webhook currently served by DB-backed handler (original needs Graph/SharePoint OAuth). |
| `psri_daily_report_email.json` | PSRI Daily Report Email | Schedule daily 10:00 IST (active `Daily at 10am`; `Daily at 10am1` disabled) | Runs end-to-end via JSON workflow against local MySQL: builds daily email HTML + `PSRI_Monthly_Matrix_<MonYYYY>.csv`; Gmail send is stubbed until `gmailOAuth2` credentials are configured. |
| `resmed_daily_report_email.json` | ResMed Daily Report Email | Schedule daily 10:00 + `GET /webhook/resmed-send-daily-report` | Runs via JSON workflow; report builds, Gmail send stubbed until credentials configured. |
| `resmed_tag_correction_notification_email.json` | ResMed Call Tag Correction Notification Email | Schedule daily 09:00 | Loaded/runnable; mail send needs credentials. |
| `tracker_appreciation_escalation_webhook.json` | Tracker Appreciation Escalation Webhook | `GET /webhook/tracker-appreciation-escalation` | Loaded in React Flow; webhook currently served by DB-backed handler. |

Note: Some webhook endpoints used by the frontend do not have JSON exports in this repo. Missing dashboard/tracker endpoints are served by `workflow-engine/src/BuiltinEndpoints.php` (DB-backed) where possible.

## What was added (n8n -> PHP + React Flow engine)

A new `workflow-engine/` was added to run/visualize the existing n8n workflow JSON files **without changing the workflow JSONs**.

### Added files

- `workflow-engine/public/index.php` — API + webhook front controller
- `workflow-engine/public/app.html` — React Flow UI (visual workflow viewer)
- `workflow-engine/src/Workflow.php` — loads n8n JSON and converts to React Flow graph
- `workflow-engine/src/Runner.php` — executes workflow nodes
- `workflow-engine/src/node_runner.js` — executes n8n Code-node JS with n8n-like shim (`$input`, `$()`, `$json`, `items`, etc.)
- `workflow-engine/src/DB.php` — MySQL execution via PDO
- `workflow-engine/src/Scheduler.php` — basic due-schedule runner
- `workflow-engine/config.php` — DB/node config
- `workflow-engine/README.md` — engine-specific notes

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

**Windows (PHP installed):**
```powershell
php -S 127.0.0.1:8080 -t workflow-engine/public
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
- **Done (local run):** engine runs on this PC (PHP 8.3 ZTS on Windows / PHP 8.5 + Node 22 in WSL). `/api/health` responds OK and `/api/workflows` lists the 9 exported workflows.
- **Done (DB-backed webhooks):** `workflow-engine/src/BuiltinEndpoints.php` serves the dashboard/tracker endpoints directly from the configured MySQL database using the exact row shapes the frontend expects (`mis-dashboard`, `call-audit-export`, tracker insights, `tracker-last-submissions`, `unified-tracker-form`, `tracker-ondc-agent-names`, `resmed-flagged-tags`, `psri-attendance`, etc.). Verified locally: `admin.html` loads 14,470 rows across all 8 processes with no API errors.
- **Local sign-in:** loopback origins (`localhost`/`127.0.0.1`) use a local dev session to avoid `AADSTS50011`; hosted origins use real MSAL sign-in.
- **Runner fixes:** n8n `{{ ... }}` expressions inside SQL strings now resolve, primitive expression results are handled, and `respondToWebhook` expressions are evaluated. `mySql` result rows are emitted one item per row based on `DB::query()`'s result shape (so SELECTs preceded by `--` comments work, e.g. `PSRI Daily Report Email` monthly matrix CSV). `Scheduler` ignores disabled triggers and uses configurable `schedule_timezone` (default `Asia/Kolkata`, override `SCHEDULE_TIMEZONE`). `resmed-send-daily-report` and `psri_daily_report_email.json` execute their JSON workflows end-to-end (Gmail node is stubbed until mail credentials are configured).
- **DB audit (checked all 13 DBs on the MySQL server):** `tracker-psri-ob-detail` is now served from real tables (`calls.psri_leads_by_agent`, `psri_no_show_by_agent`, `psri_ob_followups_by_agent`). `tracker-stg-tagging` is now served from `calls.call_disposition` `Case Logged,N` notes (Facility SIPs resolved via `agent_alt_numbers`/`daywise_summary`/`essl_agent_mapping`).
- **Still no local DB source (local handler returns `[]`; upstream proxy serves live data where available):** `tracker-hst-summary` and `tracker-hst-allocation-report` (ResMed HST sheets - no HST table in any DB; only unstructured HST mentions in `call_disposition.note`). `tracker-nps-feedback`, `tracker-complaints`, `tracker-order-tracking`, `tracker-voc-rca` are not referenced by current frontend JS and have no matching dashboard-shaped table mapping. These need workflow export + credentials/source table for full local independence.
- **Endpoint status (verified):** 23 endpoints return real data (HTTP 200), 6 return empty `[]` (HTTP 200, missing source), 0 API 404/500. All 9 workflow JSONs load in React Flow. Dashboard/tracker/React Flow UI smoke-tested.
- **Accuracy parity with live n8n (verified):** `/webhook/mis-dashboard` is served directly from local MySQL (`BuiltinEndpoints::COMBINED_COLUMNS` aligned to upstream n8n) and returns all 14,545 rows / 65 columns matching `https://automation.openmindhelpline.com/webhook/mis-dashboard` (sorted-row identical; 0 value mismatches; frontend `aggregateProcess`/`aggregateAgents` identical for all processes). Verified in browser on `admin.html`, `process.html?process=ResMed`, and `tracker-form.html`.
- **Server-side sign-in:** `workflow-engine/src/Auth.php` verifies the Microsoft ID token (company tenant only) and issues a session cookie. Every `/webhook/*` and `/api/*` data route needs it. Who sees which process is set in `workflow-engine/access.php` (replaces `ACCESS_MAP` in `auth.js`). `php -S` on localhost still signs in as a local dev admin.
- **24/7 hosting on a Mac:** see `deploy/mac/README.md`.
- **Served by PHP, no n8n (2026-12-24):** every dashboard feed except the four below. The tracker insight feeds in `BuiltinEndpoints.php` were rebuilt from the database and match live n8n row for row (Aug, Sep, Nov, Dec 2026). Known difference: 12 `nihon-productivity` rows from late Sep 2026 (`caseLoggedEmail`).
- **Still proxied to n8n:** `tracker-hst-summary`, `tracker-hst-allocation-report`, `psri-attendance` (SharePoint) and `resmed-send-daily-report` (Gmail). `config.php` ignores a blank `webhook_upstream`, so the proxy stays on until these have their logins.
- **Nihon CRM job is blocked on purpose:** its `Sent yesterday5` node reads an Outlook mailbox that is not connected. Running without it would overwrite `email_tags` with zeros.
- **Upstream proxy (still in use):** `workflow-engine/config.php` still supports `webhook_upstream` (env `WEBHOOK_UPSTREAM`, default upstream URL) for deployments that haven't imported the HST snapshots. `mis-dashboard`, `call-audit-export`, `tracker-last-submissions`, `resmed-flagged-tags`, and `unified-tracker-form` always use the local DB handler first. Empty 200 upstream responses are normalized to `[]`.
- **Auto-scheduling (active on this PC):** Windows Task Scheduler task `MIS Workflow Scheduler` runs `php workflow-engine/tools/run-schedule.php` every minute, calling `POST /api/run-schedule`. `Scheduler` evaluates due `scheduleTrigger` nodes once per day in `Asia/Kolkata` (`SCHEDULE_TIMEZONE` override), skips disabled triggers, and stores state in gitignored `workflow-engine/storage_schedule.json`; task run log in `workflow-engine/storage_schedule_task.log`.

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
   - Serves real MySQL data in the exact frontend shapes for: `mis-dashboard`, `call-audit-export`, `tracker-last-submissions`, `unified-tracker-form` (POST), `tracker-ondc-agent-names`, `resmed-flagged-tags`, `psri-attendance`, `vmm-productivity`, `infres-productivity`, `nihon-productivity`, `tracker-psri-ob-detail`, `tracker-stg-tagging`, and tracker insight endpoints (`tracker-training`, `tracker-quality`, `tracker-downtime`, `tracker-conversion`, `tracker-ob-activity`, `tracker-hourly`, `tracker-fresh-calls`, `tracker-email-productivity`, `tracker-appreciation-escalation`, `tracker-psri-appointments`).

5. **Runner/engine fixes**
   - Fixed UTF-8 BOM issue in engine PHP/JS files (caused 500/"namespace must be first statement"/broken JSON).
   - Fixed n8n expression handling in SQL strings (`{{ ... }}` inside queries), primitive expression return values, and `respondToWebhook` `responseBody` expression evaluation.

6. **Security/config**
   - Removed hardcoded DB credentials from tracked config; `workflow-engine/config.php` now reads env vars / local override.
   - Added `workflow-engine/config.local.example.php`; gitignored `workflow-engine/config.local.php` and `workflow-engine/storage_schedule.json`.

7. **Verification (local)**
   - Engine: `http://127.0.0.1:8080/api/health` OK; `/api/workflows` lists 9 workflows.
   - Dashboard: `admin.html` loads 14,470 rows across 8 processes; process/tracker pages load with no API 404/500.
   - Webhook status: 23 endpoints return real data; 6 return `[]` (no local source/shape).

## What is still needed for full n8n replacement

1. **HST source freshness & 4 unused endpoints**
   - `tracker-hst-summary`, `tracker-hst-allocation-report` — now served offline from staged snapshot tables; run `php workflow-engine/tools/import-hst-snapshots.php --refresh` periodically (or wire Graph/SharePoint OAuth + workflow export) to refresh with newer Excel/SharePoint data.
   - `tracker-nps-feedback`, `tracker-complaints`, `tracker-order-tracking`, `tracker-voc-rca` — unused by current frontend JS; upstream n8n returns 404 too. Add only if needed (requires export/expected payload).

2. **Wire credentials not stored in n8n JSON exports**
   - Microsoft Graph / SharePoint / Excel OAuth for `httpRequest` nodes (e.g. original PSRI attendance SharePoint fetch).
   - Gmail / Microsoft Outlook credentials for mail nodes (`resmed-send-daily-report` executes but send is stubbed).
   - MySQL credentials must be provided via env vars or local `workflow-engine/config.local.php` (gitignored).

3. **Deploy on a working PHP host (same origin as dashboard)**
   - Serve dashboard + `workflow-engine/public` from the same domain.
   - Keep `WEBHOOK_BASE='/webhook/'` (or set full URL if separate host).

4. **Azure AD redirect URI**
   - Add the exact deployed dashboard URL(s) as SPA redirect URIs for app `b8cda595-fd20-4d3c-a0e4-9cdf62af2028` (MSAL uses current page URL).

5. **Scheduling (done on this PC)**
   - Windows Task Scheduler task `MIS Workflow Scheduler` calls `POST /api/run-schedule` every minute. On a different host, schedule `php workflow-engine/tools/run-schedule.php` (or POST `/api/run-schedule`) every minute.

## Notes / current limitations

- Workflow JSON files are the n8n exports, except: both `combined_summary_*` files were updated on 2026-12-24 to the rules live in n8n (the exports were outdated), and the date reference in `resmed_tag_correction_notification_email.json` was fixed.
- Windows PHP 8.3 (winget) installed on this PC but could not start (UCRT/runtime issue); PHP worked in WSL.
- `psri-attendance` webhook execution was tested on the local PHP engine and failed at the Microsoft Graph/SharePoint step because OAuth credentials are not wired (expected until credentials are configured).
- n8n credentials (OAuth/Gmail/Outlook) are not exported in workflow JSON; they must be configured in the PHP environment/engine.
- For scheduled workflows, trigger `POST /api/run-schedule` periodically (e.g. Windows Task Scheduler / cron every minute).
