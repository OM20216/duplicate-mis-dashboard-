<?php
/**
 * Minute-by-minute scheduler trigger for the local PHP + React Flow engine.
 * Invoked by Windows Task Scheduler ("MIS Workflow Scheduler").
 * Calls POST /api/run-schedule, which runs any due n8n scheduleTrigger workflows
 * once per day in Asia/Kolkata (IST).
 */
require __DIR__ . '/../src/Auth.php';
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
