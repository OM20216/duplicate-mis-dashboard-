<?php
/* Read-only attendance feed for the roster auto-fill.
   login_events = dialer sessions, essl_attendance_logs = biometric punches.
   Usage: php attendance.php <path-to-config.local.php> <from> <to> [base64 JSON of agents added in the app]
   Prints one JSON object; exits 1 if the DB is unreachable. */
error_reporting(0);
ini_set('display_errors', '0');
[$configPath, $from, $to] = [$argv[1] ?? '', $argv[2] ?? '', $argv[3] ?? ''];
$isDate = fn($d) => preg_match('/^\d{4}-\d{2}-\d{2}$/', $d);
if (!is_file($configPath) || !$isDate($from) || !$isDate($to)) { fwrite(STDERR, "Bad arguments\n"); exit(1); }
$db = (require $configPath)['mysql'] ?? null;
if (!$db) { fwrite(STDERR, "MySQL config missing\n"); exit(1); }
try {
  $charset = $db['charset'] ?? 'utf8mb4';
  $pdo = new PDO("mysql:host={$db['host']};port={$db['port']};dbname={$db['database']};charset={$charset}",
    $db['username'], $db['password'],
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_NUM, PDO::ATTR_TIMEOUT => 8]);
  $pdo->exec('SET SESSION TRANSACTION READ ONLY');
  $run = function ($sql) use ($pdo, $from, $to) { $q = $pdo->prepare($sql); $q->execute([$from, $to]); return $q; };
  $data = [
    'days' => $run("SELECT DISTINCT event_date FROM login_events WHERE event_date BETWEEN ? AND ? ORDER BY 1")->fetchAll(PDO::FETCH_COLUMN),
    'events' => $run("SELECT CONCAT(m.employee_code,'-',m.service_id), e.event_date, TIME(e.period_start), TIME(e.period_end), e.duration_sec
      FROM essl_agent_mapping m JOIN login_events e ON e.sip = m.sip AND e.service_id = m.service_id
      WHERE e.event_date BETWEEN ? AND ? AND e.status <> 'Logout' ORDER BY 1,2,3")->fetchAll(),
    'punches' => $run("SELECT CONCAT(m.employee_code,'-',m.service_id), DATE(l.log_date), TIME(l.log_date)
      FROM essl_agent_mapping m JOIN essl_attendance_logs l ON l.user_id = m.employee_code
      WHERE l.log_date >= ? AND l.log_date < DATE_ADD(?, INTERVAL 1 DAY) ORDER BY 1,2,3")->fetchAll()
  ];
  foreach (json_decode(base64_decode($argv[4] ?? ''), true) ?: [] as $x) { // not in essl_agent_mapping
    $key = $x['code'] . '-' . (int) $x['sid'];
    if ($x['sip']) {
      $q = $pdo->prepare("SELECT ?, event_date, TIME(period_start), TIME(period_end), duration_sec FROM login_events
        WHERE sip = ? AND service_id = ? AND event_date BETWEEN ? AND ? AND status <> 'Logout' ORDER BY 2,3");
      $q->execute([$key, (int) $x['sip'], (int) $x['sid'], $from, $to]);
      array_push($data['events'], ...$q->fetchAll());
    }
    $q = $pdo->prepare('SELECT ?, DATE(log_date), TIME(log_date) FROM essl_attendance_logs
      WHERE user_id = ? AND log_date >= ? AND log_date < DATE_ADD(?, INTERVAL 1 DAY) ORDER BY 2,3');
    $q->execute([$key, $x['code'], $from, $to]);
    array_push($data['punches'], ...$q->fetchAll());
  }
  echo json_encode($data);
} catch (Throwable $e) { fwrite(STDERR, 'DB error: ' . $e->getMessage() . "\n"); exit(1); }
