# PHP + React Flow Workflow Engine (n8n-compatible)

This folder adds a PHP backend + React Flow UI that **reads the existing n8n workflow JSON files as-is** (no workflow conversion required).

## What it does
- Serves a React Flow UI to visualize workflow JSON files from the repo root.
- Executes workflows via the same webhook paths the dashboard already uses (`/webhook/<path>`).
- Can also serve the dashboard UI itself from the same origin (so frontend `/webhook/*` calls work with no CORS/URL split).
- Supports node types used in these workflows: `webhook`, `manualTrigger`, `scheduleTrigger` (basic), `code` (JS via Node shim), `mySql`, `httpRequest`, `merge`, `respondToWebhook`.
- `gmail` / `microsoftOutlook` nodes are recognized but require real credentials/connectors to actually send/fetch.

## Run locally
1. Configure DB credentials via environment variables (`DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASS`) **or** copy `workflow-engine/config.local.example.php` to `workflow-engine/config.local.php` (gitignored) and fill values.
2. Start PHP server from repo root:

```powershell
php -S 127.0.0.1:8080 -t workflow-engine/public
```

3. Open dashboard (served by PHP engine, uses same-origin `/webhook/*`):
- http://127.0.0.1:8080/

4. Open React Flow workflow viewer:
- http://127.0.0.1:8080/app.html

5. Webhook endpoints (n8n-compatible path shape):
- http://127.0.0.1:8080/webhook/psri-attendance?from=2026-04-01&to=2026-04-26
- http://127.0.0.1:8080/webhook/nihon-productivity?from=...&to=...

## Frontend config
`assets/js/config.js` sets:

```js
window.WEBHOOK_BASE = window.WEBHOOK_BASE || '/webhook/';
```

- Same-origin PHP engine deployment: keep `/webhook/`.
- Different host: set to full URL like `https://your-domain/webhook/`.

The workflow JSON files remain unchanged.

## Scheduling
`scheduleTrigger` is represented in the UI; to actually run due schedules, call:

```powershell
curl -X POST http://127.0.0.1:8080/api/run-schedule
```

(or run it from Windows Task Scheduler every minute).

## Notes / limits
- `n8n-nodes-base.code` runs using `node` (`workflow-engine/src/node_runner.js`) with an n8n-like shim (`$input`, `$()`, `$json`, `items`).
- `httpRequest` nodes that rely on n8n stored OAuth2 credentials (e.g. Microsoft Graph) need credentials wiring.
- MySQL credentials are not stored in workflow JSON; configure via env vars or local `config.local.php`.
- PHP was not installed on the local machine used for this setup, so runtime execution was not verified here.
