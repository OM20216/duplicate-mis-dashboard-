<?php
/* Reads and writes rosters in the MIS MySQL tables `roster` and `roster_attendance` (see schema.sql).
   Usage: php store.php <path-to-config.local.php>, with one JSON object on stdin:
     {"op":"load"}                                  -> {"entries":[...]}
     {"op":"save","upserts":[entry],"deletes":[id]} -> {"ok":true}, all or nothing
     {"op":"attendance","upserts":[row]}            -> {"ok":true}, all or nothing
   Exits 1 with a message on stderr if anything fails. */
error_reporting(0);
ini_set('display_errors', '0');
ini_set('memory_limit', '512M');
const COLS = ['roster_date' => 'date', 'service_id' => 'serviceId', 'employee_code' => 'employeeCode', 'agent_name' => 'agentName',
  'process_name' => 'process', 'sip' => 'sip', 'shift_name' => 'shiftName', 'shift_start' => 'shiftStart', 'shift_end' => 'shiftEnd',
  'break_duration' => 'breakDuration', 'status' => 'status', 'actual_login' => 'actualLogin', 'actual_logout' => 'actualLogout',
  'late_by' => 'lateBy', 'is_late' => 'isLate', 'remarks' => 'remarks', 'is_auto' => 'auto', 'is_carried' => 'carried',
  'auto_times' => 'autoTimes', 'created_at' => 'createdAt', 'updated_at' => 'updatedAt'];
const ATTENDANCE_COLS = ['attendance_date' => 'date', 'service_id' => 'serviceId', 'employee_code' => 'employeeCode', 'agent_name' => 'agentName',
  'process_name' => 'process', 'sip' => 'sip', 'shift_start' => 'shiftStart', 'shift_end' => 'shiftEnd', 'roster_status' => 'rosterStatus',
  'attendance_status' => 'attendanceStatus', 'actual_login' => 'actualLogin', 'actual_logout' => 'actualLogout', 'total_time' => 'totalTime',
  'late_by' => 'lateBy', 'is_late' => 'isLate', 'source' => 'source', 'remarks' => 'remarks'];
const FLAGS = ['isLate', 'auto', 'carried', 'autoTimes'];
function secs(string $t): int { [$h, $m, $s] = array_map('intval', explode(':', $t)); return $h * 3600 + $m * 60 + $s; }
/* The first three columns are the key of both tables. */
function upsert(PDO $pdo, string $table, array $cols, array $entries): void {
  $names = array_keys($cols);
  $update = implode(',', array_map(fn($c) => "$c=VALUES($c)", array_slice($names, 3)));
  foreach (array_chunk($entries, 200) as $rows) {
    $values = [];
    foreach ($rows as $e) foreach ($cols as $key) $values[] = in_array($key, FLAGS, true) ? (int) !empty($e[$key]) : ($e[$key] ?? null);
    $marks = implode(',', array_fill(0, count($rows), '(' . implode(',', array_fill(0, count($names), '?')) . ')'));
    $pdo->prepare("INSERT INTO $table (" . implode(',', $names) . ") VALUES $marks ON DUPLICATE KEY UPDATE $update")->execute($values);
  }
}

$pdo = null;
try {
  $in = json_decode((string) stream_get_contents(STDIN), true);
  $db = is_file($argv[1] ?? '') ? ((require $argv[1])['mysql'] ?? null) : null;
  if (!$db || !is_array($in)) throw new RuntimeException('Bad arguments');
  $pdo = new PDO("mysql:host={$db['host']};port={$db['port']};dbname={$db['database']};charset=utf8mb4", $db['username'], $db['password'],
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_TIMEOUT => 8, PDO::MYSQL_ATTR_COMPRESS => true]);
  $pdo->exec("SET SESSION sql_mode='STRICT_ALL_TABLES'"); // never shorten a value silently

  if ($in['op'] === 'load') {
    $entries = [];
    foreach ($pdo->query('SELECT ' . implode(',', array_keys(COLS)) . ' FROM roster ORDER BY roster_date, process_name, agent_name') as $r) {
      $e = [
        'id' => "{$r['roster_date']}|{$r['employee_code']}-{$r['service_id']}", 'date' => $r['roster_date'],
        'employeeCode' => $r['employee_code'], 'agentName' => $r['agent_name'], 'process' => $r['process_name'],
        'serviceId' => (int) $r['service_id'], 'sip' => $r['sip'] === null ? null : (int) $r['sip'],
        'shiftName' => $r['shift_name'], 'shiftStart' => $r['shift_start'], 'shiftEnd' => $r['shift_end'],
        'duration' => gmdate('H:i:s', max(0, secs($r['shift_end']) - secs($r['shift_start']))), 'breakDuration' => $r['break_duration'],
        'status' => $r['status'], 'actualLogin' => $r['actual_login'], 'actualLogout' => $r['actual_logout'],
        'lateBy' => $r['late_by'], 'isLate' => (bool) $r['is_late'], 'remarks' => $r['remarks'],
      ];
      // Same key order as autofill.js builds, which compares entries as text.
      if ($r['is_auto']) $e['auto'] = true;
      if ($r['created_at'] !== null) $e['createdAt'] = $r['created_at'];
      if ($r['updated_at'] !== null) $e['updatedAt'] = $r['updated_at'];
      if ($r['is_carried']) $e['carried'] = true;
      if ($r['auto_times']) $e['autoTimes'] = true;
      $entries[] = $e;
    }
    $out = json_encode(['entries' => $entries], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
  } elseif ($in['op'] === 'save') {
    $pdo->beginTransaction();
    $del = $pdo->prepare('DELETE FROM roster WHERE roster_date = ? AND employee_code = ? AND service_id = ?');
    foreach ($in['deletes'] as $id) {
      if (!preg_match('/^(\d{4}-\d{2}-\d{2})\|(.+)-(\d+)$/', $id, $m)) throw new RuntimeException("Bad entry id $id");
      $del->execute([$m[1], $m[2], $m[3]]);
    }
    upsert($pdo, 'roster', COLS, $in['upserts']);
    $pdo->commit();
    $out = '{"ok":true}';
  } elseif ($in['op'] === 'attendance') {
    $pdo->beginTransaction();
    upsert($pdo, 'roster_attendance', ATTENDANCE_COLS, $in['upserts']);
    $pdo->commit();
    $out = '{"ok":true}';
  } else throw new RuntimeException('Unknown op');
  echo $out;
} catch (Throwable $e) {
  if ($pdo && $pdo->inTransaction()) $pdo->rollBack();
  fwrite(STDERR, 'DB error: ' . $e->getMessage() . "\n");
  exit(1);
}
