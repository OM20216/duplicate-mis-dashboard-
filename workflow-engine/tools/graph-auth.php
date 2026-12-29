<?php
/**
 * One-time delegated Microsoft Graph OAuth (PKCE) setup for Mail.Send.
 * Requires Delegated permission Mail.Send (+ offline_access) on the app
 * registration, and the redirect URI registered as a Single-page application.
 *
 * Usage:
 *   php workflow-engine/tools/graph-auth.php url [redirectUri]
 *   php workflow-engine/tools/graph-auth.php complete <auth-code> [redirectUri]
 *   php workflow-engine/tools/graph-auth.php status
 */
require __DIR__ . '/../src/GraphMailer.php';

$cfg = require __DIR__ . '/../config.php';
$g = $cfg['graph'] ?? [];
$dir = WF\GraphMailer::storageDir($g);
if (!is_dir($dir)) @mkdir($dir, 0700, true);
$authFile = $dir . '/graph_auth.json';
$defaultRedirect = $g['auth_redirect'] ?? 'http://127.0.0.1:8080/index.html';
$cmd = $argv[1] ?? 'status';

if ($cmd === 'status') {
    $tok = is_file($dir . '/graph_token.json') ? (json_decode((string) file_get_contents($dir . '/graph_token.json'), true) ?: []) : [];
    echo "tenant_id:      " . ($g['tenant_id'] ?? '') . "\n";
    echo "client_id:      " . ($g['client_id'] ?? '') . "\n";
    echo "sender:         " . ($g['sender'] ?? '(not set)') . "\n";
    echo "client_secret:  " . (!empty($g['client_secret']) ? 'set (app-only)' : 'not set') . "\n";
    echo "refresh_token:  " . (!empty($g['refresh_token']) || !empty($tok['refresh_token']) ? 'present' : 'not authorized yet') . "\n";
    echo "redirect_uri:   $defaultRedirect\n";
    exit(0);
}

if ($cmd === 'url') {
    $redirect = $argv[2] ?? $defaultRedirect;
    $verifier = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    $state = bin2hex(random_bytes(12));
    file_put_contents($authFile, json_encode(['code_verifier' => $verifier, 'state' => $state, 'redirect_uri' => $redirect]), LOCK_EX);
    chmod($authFile, 0600);
    echo WF\GraphMailer::authorizeUrl($g, $redirect, $verifier, $state) . "\n";
    exit(0);
}

if ($cmd === 'complete') {
    $code = $argv[2] ?? '';
    if ($code === '') { fwrite(STDERR, "Usage: graph-auth.php complete <auth-code> [redirectUri]\n"); exit(1); }
    $pending = is_file($authFile) ? (json_decode((string) file_get_contents($authFile), true) ?: []) : [];
    if (empty($pending['code_verifier'])) { fwrite(STDERR, "Run 'graph-auth.php url' first.\n"); exit(1); }
    $redirect = $argv[3] ?? ($pending['redirect_uri'] ?? $defaultRedirect);
    WF\GraphMailer::exchangeCode($g, $code, $redirect, $pending['code_verifier']);
    unlink($authFile);
    echo "Authorized. Refresh token saved in $dir/graph_token.json\n";
    exit(0);
}

fwrite(STDERR, "Unknown command: $cmd\n");
exit(1);
