<?php
/* Backend source of truth for SIP, Process and Shift timings.
   Reads live from the MIS dashboard MySQL database (calls.essl_agent_mapping,
   dim_process, process_shift_schedule) via the dashboard's config.local.php.
   Usage: php directory.php <path-to-config.local.php>
   Prints a single JSON object to stdout; exits 1 if the DB is unreachable. */

error_reporting(0);
ini_set('display_errors', '0');

$configPath = $argv[1] ?? '';
if (!$configPath || !is_file($configPath)) {
  fwrite(STDERR, "MIS config.local.php not found\n");
  exit(1);
}
$cfg = require $configPath;
$db = $cfg['mysql'] ?? null;
if (!$db) { fwrite(STDERR, "MySQL config missing\n"); exit(1); }

function fmtSec($s) {
  $s = max(0, (int) $s);
  return sprintf('%02d:%02d:%02d', intdiv($s, 3600), intdiv($s % 3600, 60), $s % 60);
}
function toSec($t) {
  if (!$t) return 0;
  $p = array_map('intval', explode(':', $t));
  return ($p[0] ?? 0) * 3600 + ($p[1] ?? 0) * 60 + ($p[2] ?? 0);
}

try {
  $charset = $db['charset'] ?? 'utf8mb4';
  $pdo = new PDO(
    "mysql:host={$db['host']};port={$db['port']};dbname={$db['database']};charset={$charset}",
    $db['username'],
    $db['password'],
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]
  );

  $processes = [];
  foreach ($pdo->query("SELECT p.service_id, p.process_name, s.login_time, s.logout_time, s.days_pattern
                        FROM dim_process p
                        LEFT JOIN process_shift_schedule s ON s.service_id = p.service_id
                        ORDER BY p.process_name") as $r) {
    $start = $r['login_time'] ?: '09:00:00';
    $end = $r['logout_time'] ?: '18:00:00';
    $processes[] = [
      'service_id' => (int) $r['service_id'],
      'process_name' => $r['process_name'],
      'shiftStart' => $start,
      'shiftEnd' => $end,
      'daysPattern' => $r['days_pattern'] ?: 'All days'
    ];
  }
  $procById = [];
  foreach ($processes as $p) $procById[$p['service_id']] = $p;

  // Shift options are derived server-side from process_shift_schedule.
  $shiftsByProcess = [];
  foreach ($processes as $p) {
    $s = toSec($p['shiftStart']);
    $e = toSec($p['shiftEnd']);
    if ($e - $s >= 11 * 3600) {
      $shiftsByProcess[(string) $p['service_id']] = [
        ['name' => 'Shift A', 'start' => fmtSec($s), 'end' => fmtSec($s + 9 * 3600)],
        ['name' => 'Shift B', 'start' => fmtSec($e - 9 * 3600), 'end' => fmtSec($e)]
      ];
    } else {
      $shiftsByProcess[(string) $p['service_id']] = [
        ['name' => 'General Shift', 'start' => fmtSec($s), 'end' => fmtSec($e)]
      ];
    }
  }

  $agents = [];
  foreach ($pdo->query("SELECT * FROM essl_agent_mapping ORDER BY service_id, agent_name") as $r) {
    $sid = (int) $r['service_id'];
    $proc = $procById[$sid] ?? ['process_name' => 'Unknown', 'shiftStart' => '09:00:00', 'shiftEnd' => '18:00:00'];
    $first = $shiftsByProcess[(string) $sid][0] ?? ['name' => 'General Shift', 'start' => $proc['shiftStart'], 'end' => $proc['shiftEnd']];
    $agents[] = [
      'id' => $r['employee_code'] . '-' . $sid,
      'employeeCode' => $r['employee_code'],
      'agentName' => $r['agent_name'],
      'process' => $proc['process_name'],
      'serviceId' => $sid,
      'sip' => $r['sip'] !== null ? (int) $r['sip'] : null,
      'defaultShiftStart' => $first['start'],
      'defaultShiftEnd' => $first['end']
    ];
  }

  echo json_encode([
    'source' => 'mysql',
    'processes' => $processes,
    'shiftsByProcess' => $shiftsByProcess,
    'agents' => $agents
  ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
} catch (Throwable $e) {
  fwrite(STDERR, 'DB error: ' . $e->getMessage() . "\n");
  exit(1);
}
