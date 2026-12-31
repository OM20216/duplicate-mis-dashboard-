<?php
/**
 * Minute-by-minute scheduler trigger for the local PHP + React Flow engine.
 * Invoked by Windows Task Scheduler ("MIS Workflow Scheduler").
 * Calls POST /api/run-schedule, which runs any due n8n scheduleTrigger workflows
 * once per day in Asia/Kolkata (IST).
 */
require __DIR__ . '/../src/Auth.php';

/* Windows: start the roster server (roster/server.js) whenever it is not running.
   It has no sign-in of its own, so it listens on this PC only and people reach it
   through the dashboard. On the Mac, launchd runs it (deploy/mac). */
function ensure_roster_server(): void {
    if (PHP_OS_FAMILY !== 'Windows' || getenv('ROSTER_URL')) return;
    $probe = @fsockopen('127.0.0.1', 8090, $errno, $errstr, 1);
    if ($probe) { fclose($probe); return; }
    $dir = realpath(__DIR__ . '/../../roster');
    if (!$dir || !is_file($dir . '/server.js')) return;
    putenv('HOST=127.0.0.1');
    putenv('PORT=8090');
    putenv('ROSTER_DIR=' . $dir);
    putenv('ROSTER_LOG=' . realpath(__DIR__ . '/..') . '\\storage\\roster-server.log');
    $ps = "Start-Process -FilePath cmd.exe -WindowStyle Hidden -WorkingDirectory \$env:ROSTER_DIR "
        . "-ArgumentList '/c node server.js >> \"%ROSTER_LOG%\" 2>&1'";
    exec('powershell.exe -NoProfile -NonInteractive -EncodedCommand ' . base64_encode(mb_convert_encoding($ps, 'UTF-16LE', 'UTF-8')));
}
ensure_roster_server();

$url = getenv('SCHEDULER_URL') ?: 'http://127.0.0.1:8080/api/run-schedule';
$ch = curl_init($url);
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => '{}',
    CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'X-Scheduler-Token: ' . WF\Auth::schedulerToken()],
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_CONNECTTIMEOUT => 5,
    CURLOPT_TIMEOUT => 600,
]);
$resp = curl_exec($ch);
$code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
$err = curl_error($ch);
curl_close($ch);

$line = '[' . date('c') . '] HTTP ' . $code . ' ' . (is_string($resp) ? $resp : ('cURL error: ' . $err)) . PHP_EOL;
$log = __DIR__ . '/../storage_schedule_task.log';
file_put_contents($log, $line, FILE_APPEND);
if ($resp === false || $code < 200 || $code >= 300) {
    fwrite(STDERR, $line);
    exit(1);
}
echo $line;
