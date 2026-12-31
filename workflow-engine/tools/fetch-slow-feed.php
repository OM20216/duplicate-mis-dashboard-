<?php
/* Fetches one slow feed from n8n into storage/slow-feeds/. Started by slow_feed() in
   public/index.php under `php -S`, which answers one request at a time: these feeds take
   6 to 12 seconds and would hold up every other page meanwhile.
   Usage: php fetch-slow-feed.php <feed> <base64 query string> <output path without extension> */
if (PHP_SAPI !== 'cli' || count($argv) !== 4) exit(1);
[, $feed, $qs, $base] = $argv;
$qs = (string) base64_decode($qs, true);
$cfg = require __DIR__ . '/../config.php';
$upstream = rtrim((string) ($cfg['webhook_upstream'] ?? ''), '/');
$body = false;
$status = 0;
if ($upstream !== '') {
    $ch = curl_init("$upstream/" . rawurlencode($feed) . ($qs !== '' ? "?$qs" : ''));
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_HTTPHEADER => ['Accept: application/json'], CURLOPT_CONNECTTIMEOUT => 5, CURLOPT_TIMEOUT => 30]);
    $body = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
}
if ($body === '') $body = '[]'; // n8n sends an empty body for "no rows"
if ($status >= 200 && $status < 300 && is_array(json_decode((string) $body, true))) {
    file_put_contents("$base.tmp", $body);
    rename("$base.tmp", "$base.json");
    @unlink("$base.fail");
} else {
    file_put_contents("$base.fail", "HTTP $status");
}
@unlink("$base.busy");
