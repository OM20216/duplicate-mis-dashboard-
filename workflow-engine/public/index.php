<?php
// Simple front controller / API for the workflow engine.
// Routes:
//   GET  /                              -> Dashboard UI (index.html)
//   GET  /admin.html|process.html|...   -> Dashboard static files
//   GET  /app.html                      -> React Flow workflow viewer
//   GET  /api/workflows                 -> list workflows
//   GET  /api/workflow?file=...         -> workflow as React Flow nodes/edges
//   POST /api/run?file=...&trigger=...  -> run from a node (manual)
//   POST /api/run-schedule              -> run due scheduled workflows
//   ANY  /webhook/<path>                -> execute workflow by webhook path (same as n8n)
//   GET  /roster/                       -> Agent Roster page (roster/ folder)
//   ANY  /roster/api/*                  -> roster server (roster/server.js), signed-in users only

require __DIR__ . '/../src/DB.php';
require __DIR__ . '/../src/Workflow.php';
require __DIR__ . '/../src/Runner.php';
require __DIR__ . '/../src/Scheduler.php';
require __DIR__ . '/../src/BuiltinEndpoints.php';
require __DIR__ . '/../src/Auth.php';

use WF\Workflow;
use WF\Runner;
use WF\Scheduler;
use WF\BuiltinEndpoints;
use WF\Auth;

// mis-dashboard returns every row since launch and outgrows PHP's 128M default.
ini_set('memory_limit', '512M');
// Manual runs and webhook workflows can take over 30s against the remote MySQL.
set_time_limit(0);

$cfg = require __DIR__ . '/../config.php';
$workflowsDir = $cfg['workflows_dir'];
$projectRoot = realpath(__DIR__ . '/..' . '/..');

function json_out($data, int $status = 200): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

/* Proxy selected webhooks to the upstream n8n instance so the dashboard keeps
   showing the exact same numbers/outcomes for endpoints whose source data is not
   staged locally (SharePoint/Excel HST & PSRI attendance, external CRM DBs, etc.).
   Returns true when a response was sent, false on network/config failure. */
function proxy_webhook(string $path, string $method, array $cfg, string $qs): bool
{
    $upstream = rtrim((string) ($cfg['webhook_upstream'] ?? ''), '/');
    if ($upstream === '' || !function_exists('curl_init')) return false;
    $url = $upstream . '/' . rawurlencode($path) . ($qs !== '' ? '?' . $qs : '');
    $body = file_get_contents('php://input');
    $ch = curl_init($url);
    $headers = ['Accept: application/json'];
    if ($body !== '' && $body !== false) $headers[] = 'Content-Type: ' . ($_SERVER['CONTENT_TYPE'] ?? 'application/json');
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_POSTFIELDS => ($method === 'GET' || $method === 'HEAD') ? null : $body,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => 30,
    ]);
    $resp = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $ctype = (string) curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
    $err = curl_error($ch);
    curl_close($ch);
    if ($resp === false || $status <= 0 || $status >= 500) {
        header('X-Proxy-Fail: status=' . $status . ' err=' . $err);
        return false;
    }
    // Upstream n8n sometimes returns 200 with an empty body for "no rows".
    // Normalise to [] so the frontend's res.json() succeeds cleanly.
    if ($resp === '' && $status >= 200 && $status < 300) $resp = '[]';
    http_response_code($status);
    header('Content-Type: ' . ($ctype !== '' ? $ctype : 'application/json; charset=utf-8'));
    header('Cache-Control: no-store');
    echo $resp;
    return true;
}

/* Slow n8n feeds under `php -S`: fetched by a background process, because this server
   answers one request at a time. Sends the rows if they are under 10 minutes old,
   otherwise 202 so the page asks again. Returns only when the fetch failed. */
const SLOW_FEEDS = ['psri-attendance', 'tracker-hst-summary', 'tracker-hst-allocation-report'];
function slow_feed(string $feed, string $qs): void
{
    $dir = __DIR__ . '/../storage/slow-feeds';
    if (!is_dir($dir)) mkdir($dir, 0700, true);
    foreach (glob("$dir/*") as $old) if (time() - (int) @filemtime($old) > 86400) @unlink($old);
    $base = realpath($dir) . DIRECTORY_SEPARATOR . $feed . '-' . md5($qs);
    clearstatcache();
    $age = fn($f) => is_file($f) ? time() - filemtime($f) : PHP_INT_MAX;
    if ($age("$base.json") < 600) {
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        readfile("$base.json");
        exit;
    }
    if ($age("$base.fail") < 60) return;
    if ($age("$base.busy") > 45) {
        touch("$base.busy");
        $null = PHP_OS_FAMILY === 'Windows' ? 'NUL' : '/dev/null';
        // not closed on purpose: proc_close would wait for it to finish
        $GLOBALS['slowFeedJob'] = proc_open([PHP_BINARY, realpath(__DIR__ . '/../tools/fetch-slow-feed.php'), $feed, base64_encode($qs), $base],
            [['file', $null, 'r'], ['file', $null, 'w'], ['file', $null, 'w']], $pipes);
    }
    json_out(['pending' => true], 202);
}

/* Agent Roster: serves the page and its assets, and passes API calls to the local
   roster server with the processes this user may see. Always ends the request. */
function handle_roster(string $projectRoot, string $rawPath, string $method): void {
    if ($rawPath === '/roster') { header('Location: /roster/' . (($_SERVER['QUERY_STRING'] ?? '') !== '' ? '?' . $_SERVER['QUERY_STRING'] : '')); http_response_code(302); exit; }
    if (strpos($rawPath, '/roster/api/') !== 0) {
        $dir = realpath($projectRoot . '/roster');
        $isPage = in_array($rawPath, ['/roster/', '/roster/index.html'], true);
        $full = $dir ? realpath($dir . ($isPage ? '/index.html' : substr(rawurldecode($rawPath), strlen('/roster')))) : false;
        // only the page itself and files really inside roster/assets
        if (!$full || !is_file($full) || (!$isPage && strpos($full, $dir . DIRECTORY_SEPARATOR . 'assets' . DIRECTORY_SEPARATOR) !== 0)) json_out(['error' => 'Not found'], 404);
        $mime = ['html' => 'text/html', 'css' => 'text/css', 'js' => 'application/javascript'];
        header('Content-Type: ' . ($mime[strtolower(pathinfo($full, PATHINFO_EXTENSION))] ?? 'application/octet-stream') . '; charset=utf-8');
        header('Cache-Control: no-cache');
        readfile($full);
        exit;
    }
    $user = Auth::user();
    if (!$user) json_out(['error' => 'Please sign in again'], 401);
    if (!$user['access']) json_out(['error' => 'Your account does not have access to the roster'], 403);
    $headers = ['Content-Type: application/json', 'Expect:'];
    // Only admins may change rosters; everyone else can view them.
    $canEdit = Auth::isAdmin($user);
    header('X-Roster-Can-Edit: ' . ($canEdit ? '1' : '0'));
    if (!$canEdit && $method !== 'GET') json_out(['error' => 'View only: only an admin can change the roster'], 403);
    // Processes the user may see, narrowed to the one selected on the dashboard.
    $allowed = Auth::isAdmin($user) ? null : array_values($user['access']['processes'] ?? []);
    $chosen = json_decode($_SERVER['HTTP_X_ROSTER_SELECTED'] ?? '', true);
    if (is_array($chosen)) {
        $chosen = array_values(array_filter($chosen, 'is_string'));
        $allowed = $allowed === null ? $chosen : array_values(array_intersect($allowed, $chosen));
    }
    if ($allowed !== null) $headers[] = 'X-Roster-Processes: ' . json_encode($allowed);
    $base = rtrim(getenv('ROSTER_URL') ?: 'http://127.0.0.1:8090', '/');
    $qs = $_SERVER['QUERY_STRING'] ?? '';
    $ch = curl_init($base . substr($rawPath, strlen('/roster')) . ($qs !== '' ? '?' . $qs : ''));
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_PROXY => '',
        CURLOPT_CONNECTTIMEOUT => 3,
        CURLOPT_TIMEOUT => 60,
    ]);
    if (in_array($method, ['POST', 'PUT'], true)) curl_setopt($ch, CURLOPT_POSTFIELDS, (string) file_get_contents('php://input'));
    $body = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    if ($body === false || $status === 0) json_out(['error' => 'The roster server is not running. It starts by itself within a minute, so please refresh shortly.'], 503);
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo $body;
    exit;
}

function serve_static(string $projectRoot, string $uri): bool {
    $map = [
        '/' => '/index.html',
        '/index.html' => '/index.html',
        '/admin.html' => '/admin.html',
        '/process.html' => '/process.html',
        '/tracker-form.html' => '/tracker-form.html',
        '/app.html' => null, // handled separately (workflow viewer)
    ];

    $rel = $map[$uri] ?? $uri;
    if ($rel === null) return false;
    // allow /assets/*
    if (!isset($map[$uri]) && strpos($rel, '/assets/') !== 0) return false;

    $full = realpath($projectRoot . str_replace('/', DIRECTORY_SEPARATOR, $rel));
    $root = realpath($projectRoot);
    if (!$full || !$root || strpos($full, $root) !== 0 || !is_file($full)) return false;

    $ext = strtolower(pathinfo($full, PATHINFO_EXTENSION));
    $mime = [
        'html' => 'text/html; charset=utf-8',
        'css' => 'text/css; charset=utf-8',
        'js' => 'application/javascript; charset=utf-8',
        'json' => 'application/json; charset=utf-8',
        'png' => 'image/png',
        'jpg' => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'svg' => 'image/svg+xml',
        'ico' => 'image/x-icon',
        'map' => 'application/json; charset=utf-8',
        'woff' => 'font/woff',
        'woff2' => 'font/woff2',
    ];
    header('Content-Type: ' . ($mime[$ext] ?? 'application/octet-stream'));
    readfile($full);
    return true;
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method === 'OPTIONS') { json_out(['ok' => true]); }

$uri = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$rawPath = $uri;
$uri = rtrim($uri, '/') ?: '/';

if ($rawPath === '/roster' || strpos($rawPath, '/roster/') === 0) handle_roster((string) $projectRoot, $rawPath, $method);

// React Flow workflow viewer
if ($uri === '/app.html' && $method === 'GET') {
    header('Content-Type: text/html; charset=utf-8');
    readfile(__DIR__ . '/app.html');
    exit;
}

// API: session (sign in / who am I / sign out)
if ($uri === '/api/session') {
    if ($method === 'DELETE') { Auth::signOut(); json_out(['ok' => true]); }
    try {
        $user = $method === 'POST'
            ? Auth::signIn(json_decode(file_get_contents('php://input'), true) ?: [], $cfg)
            : Auth::user();
    } catch (RuntimeException $e) {
        json_out(['message' => $e->getMessage()], 401);
    }
    if (!$user) json_out(['message' => 'Not signed in'], 401);
    json_out(['user' => ['name' => $user['name'], 'email' => $user['email']], 'access' => $user['access']]);
}

// Everything below that returns data or starts a job needs a signed-in user.
$user = null;
if ($uri === '/api/run-schedule') {
    if (!Auth::isScheduler()) json_out(['error' => 'Forbidden'], 403);
} elseif (strpos($uri, '/webhook/') === 0 || in_array($uri, ['/api/workflows', '/api/workflow', '/api/run'], true)) {
    $user = Auth::user();
    if (!$user) json_out(['error' => 'Not signed in', 'message' => 'Please sign in again'], 401);
    $allowed = strpos($uri, '/webhook/') === 0
        ? Auth::mayUseWebhook($user, substr($uri, strlen('/webhook/')), (string) ($_GET['process'] ?? ''))
        : Auth::isAdmin($user);
    if (!$allowed) json_out(['error' => 'Forbidden', 'message' => 'Your account does not have access to this'], 403);
}

// API: list workflows
if ($uri === '/api/workflows' && $method === 'GET') {
    json_out(['workflows' => Workflow::listWorkflows($workflowsDir)]);
}

// API: get workflow graph
if ($uri === '/api/workflow' && $method === 'GET') {
    $file = basename($_GET['file'] ?? '');
    if (!$file) json_out(['error' => 'file is required'], 400);
    $path = $workflowsDir . DIRECTORY_SEPARATOR . $file;
    if (!is_file($path)) json_out(['error' => 'workflow not found'], 404);
    $wf = Workflow::loadFromFile($path);
    json_out($wf->toReactFlow());
}

// API: run a workflow manually (from a named node, default first manualTrigger)
if ($uri === '/api/run' && $method === 'POST') {
    $file = basename($_GET['file'] ?? '');
    $path = $workflowsDir . DIRECTORY_SEPARATOR . $file;
    if (!$file || !is_file($path)) json_out(['error' => 'workflow not found'], 404);
    $wf = Workflow::loadFromFile($path);
    $triggerName = $_GET['trigger'] ?? '';
    if (!$triggerName) {
        foreach ($wf->nodes as $n) { if (($n['type'] ?? '') === 'n8n-nodes-base.manualTrigger') { $triggerName = $n['name']; break; } }
    }
    if (!$triggerName) json_out(['error' => 'no manual trigger found'], 400);
    $body = json_decode(file_get_contents('php://input'), true);
    $items = $body['items'] ?? [['json' => $body['json'] ?? new stdClass()]];
    $runner = new Runner($wf);
    try {
        $runner->runFromNode($triggerName, $items);
        json_out(['ok' => true, 'ran' => $triggerName, 'outputs' => array_keys($runner->nodeOutputs)]);
    } catch (Throwable $e) {
        json_out(['ok' => false, 'error' => $e->getMessage()], 500);
    }
}

// API: run due schedules
if ($uri === '/api/run-schedule' && $method === 'POST') {
    $stateFile = __DIR__ . '/../storage_schedule.json';
    // A run can outlast the one-minute trigger; never let two overlap.
    set_time_limit(0);
    ignore_user_abort(true);
    $lock = fopen($stateFile . '.lock', 'c');
    if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) json_out(['ok' => true, 'ran' => [], 'busy' => true]);
    $pack = Scheduler::dueWorkflows($workflowsDir, $stateFile);
    $ran = [];
    $failed = [];
    foreach ($pack['due'] as $job) {
        try {
            $wf = Workflow::loadFromFile($workflowsDir . DIRECTORY_SEPARATOR . $job['file']);
            $runner = new Runner($wf);
            $runner->runFromNode($job['trigger'], [['json' => ['scheduled' => true, 'at' => date('c')]]]);
            Scheduler::markDone($pack['stateFile'], $job['key']);
            $ran[] = $job + array_intersect_key($runner->context, ['mail_sent' => 1, 'mail_skipped' => 1]);
        } catch (Throwable $e) {
            // One broken workflow must not block the others.
            Scheduler::markFailed($pack['stateFile'], $job['key'], $e->getMessage());
            $failed[] = $job + ['error' => $e->getMessage()];
        }
    }
    json_out(['ok' => !$failed, 'ran' => $ran, 'failed' => $failed, 'checkedAt' => date('c')]);
}

// Webhook dispatch: /webhook/<path>  (matches n8n webhook base used by the dashboard)
if (preg_match('#^/webhook/(.+)$#', $uri, $m)) {
    $hookPath = $m[1];
    // Entries are recorded under the signed-in name, not whatever was posted.
    if ($hookPath === 'tracker-last-submissions') $_GET['auditedBy'] = $user['name'];
    // Endpoints whose local DB-backed output has been verified against the
    // upstream n8n webhook (or which only work locally). Serve these first so
    // the main dashboard does not depend on the upstream server.
    $localFirst = [
        'mis-dashboard', 'call-audit-export', 'tracker-last-submissions',
        'resmed-flagged-tags', 'unified-tracker-form',
        'tracker-training', 'tracker-quality', 'tracker-downtime', 'tracker-ob-activity',
        'tracker-hourly', 'tracker-fresh-calls', 'tracker-stg-tagging',
        'tracker-psri-appointments', 'tracker-psri-ob-detail',
        'tracker-email-productivity', 'tracker-appreciation-escalation', 'tracker-conversion',
        'vmm-productivity', 'infres-productivity', 'nihon-productivity',
    ];
    if (in_array($hookPath, $localFirst, true) && BuiltinEndpoints::has($hookPath)) {
        try {
            $body = json_decode(file_get_contents('php://input'), true);
            $body = is_array($body) ? $body : [];
            if ($hookPath === 'unified-tracker-form') $body['auditedBy'] = $user['name'];
            json_out(BuiltinEndpoints::handle($hookPath, $method, $_GET, $body));
        } catch (InvalidArgumentException $e) {
            json_out(['ok' => false, 'message' => $e->getMessage()], 400);
        } catch (Throwable $e) {
            json_out(['error' => $e->getMessage(), 'message' => 'Could not save or load data', 'endpoint' => $hookPath], 500);
        }
    }
    // Still on n8n: feeds that need a Microsoft/Gmail login the engine does not
    // have yet (HST sheets, PSRI attendance, sending the ResMed report).
    // ONDC always runs from its local workflow JSON in the React Flow engine.
    $qs = $_SERVER['QUERY_STRING'] ?? '';
    $background = PHP_SAPI === 'cli-server' && $method === 'GET' && in_array($hookPath, SLOW_FEEDS, true);
    if ($background) slow_feed($hookPath, $qs);
    if (!$background && $hookPath !== 'ondc-generate-report' && proxy_webhook($hookPath, $method, $cfg, $qs)) exit;
    // Fallback when upstream is unavailable: use the local DB-backed handler.
    if (BuiltinEndpoints::has($hookPath)) {
        try {
            $body = json_decode(file_get_contents('php://input'), true);
            json_out(BuiltinEndpoints::handle($hookPath, $method, $_GET, is_array($body) ? $body : []));
        } catch (Throwable $e) {
            json_out(['error' => $e->getMessage(), 'endpoint' => $hookPath], 500);
        }
    }
    $found = null; $foundFile = null;
    foreach (glob($workflowsDir . '/*.json') as $file) {
        $wf = Workflow::loadFromFile($file);
        $node = $wf->getWebhookNode($hookPath, $method);
        if ($node) { $found = $wf; $foundFile = $file; break; }
        if (!$node && $method === 'GET') { $node = $wf->getWebhookNode($hookPath, 'GET'); if ($node) { $found = $wf; $foundFile = $file; break; } }
    }
    if (!$found) {
        json_out(['error' => 'No workflow webhook found for path', 'path' => $hookPath, 'method' => $method], 404);
    }
    $request = [
        'headers' => function_exists('getallheaders') ? getallheaders() : [],
        'params' => $_GET,
        'query' => $_GET,
        'body' => json_decode(file_get_contents('php://input'), true),
    ];
    $runner = new Runner($found);
    try {
        $result = $runner->runWebhook($hookPath, $method, $request);
        json_out($result);
    } catch (Throwable $e) {
        json_out(['error' => $e->getMessage(), 'workflow' => basename($foundFile)], 500);
    }
}

// Health
if ($uri === '/api/health') {
    json_out(['ok' => true, 'engine' => 'php-reactflow-workflow-engine']);
}

// Static dashboard UI/assets (so same origin serves UI + /webhook/*)
if ($projectRoot && serve_static($projectRoot, $uri)) {
    exit;
}

json_out(['error' => 'Not found', 'uri' => $uri, 'method' => $method], 404);
