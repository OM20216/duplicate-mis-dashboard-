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

require __DIR__ . '/../src/DB.php';
require __DIR__ . '/../src/Workflow.php';
require __DIR__ . '/../src/Runner.php';
require __DIR__ . '/../src/Scheduler.php';
require __DIR__ . '/../src/BuiltinEndpoints.php';

use WF\Workflow;
use WF\Runner;
use WF\Scheduler;
use WF\BuiltinEndpoints;

$cfg = require __DIR__ . '/../config.php';
$workflowsDir = $cfg['workflows_dir'];
$projectRoot = realpath(__DIR__ . '/..' . '/..');

function json_out($data, int $status = 200): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Access-Control-Allow-Origin: *');
    header('Access-Control-Allow-Headers: Content-Type');
    header('Access-Control-Allow-Methods: GET,POST,OPTIONS');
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
    header('Access-Control-Allow-Origin: *');
    echo $resp;
    return true;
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
$uri = rtrim($uri, '/') ?: '/';

// React Flow workflow viewer
if ($uri === '/app.html' && $method === 'GET') {
    header('Content-Type: text/html; charset=utf-8');
    readfile(__DIR__ . '/app.html');
    exit;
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
    $pack = Scheduler::dueWorkflows($workflowsDir, $stateFile);
    $ran = [];
    foreach ($pack['due'] as $job) {
        $wf = Workflow::loadFromFile($workflowsDir . DIRECTORY_SEPARATOR . $job['file']);
        $runner = new Runner($wf);
        $runner->runFromNode($job['trigger'], [['json' => ['scheduled' => true, 'at' => date('c')]]]);
        Scheduler::markDone($pack['stateFile'], $pack['state'], $job['key']);
        $ran[] = $job;
    }
    json_out(['ok' => true, 'ran' => $ran, 'checkedAt' => date('c')]);
}

// Webhook dispatch: /webhook/<path>  (matches n8n webhook base used by the dashboard)
if (preg_match('#^/webhook/(.+)$#', $uri, $m)) {
    $hookPath = $m[1];
    // Endpoints whose local DB-backed output has been verified against the
    // upstream n8n webhook (or which only work locally). Serve these first so
    // the main dashboard does not depend on the upstream server.
    $localFirst = [
        'mis-dashboard', 'call-audit-export', 'tracker-last-submissions',
        'resmed-flagged-tags', 'unified-tracker-form',
    ];
    if (in_array($hookPath, $localFirst, true) && BuiltinEndpoints::has($hookPath)) {
        try {
            $body = json_decode(file_get_contents('php://input'), true);
            json_out(BuiltinEndpoints::handle($hookPath, $method, $_GET, is_array($body) ? $body : []));
        } catch (Throwable $e) {
            json_out(['error' => $e->getMessage(), 'endpoint' => $hookPath], 500);
        }
    }
    // All other endpoints: proxy to upstream n8n to preserve exact numbers
    // (HST summary, PSRI attendance, tracker insights, CRM productivity).
    $qs = $_SERVER['QUERY_STRING'] ?? '';
    if (proxy_webhook($hookPath, $method, $cfg, $qs)) exit;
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
    json_out(['ok' => true, 'engine' => 'php-reactflow-workflow-engine', 'workflowsDir' => $workflowsDir]);
}

// Static dashboard UI/assets (so same origin serves UI + /webhook/*)
if ($projectRoot && serve_static($projectRoot, $uri)) {
    exit;
}

json_out(['error' => 'Not found', 'uri' => $uri, 'method' => $method], 404);
