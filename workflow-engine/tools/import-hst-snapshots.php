<?php
/**
 * Load the HST SharePoint/Excel snapshot data into local MySQL tables so the
 * dashboard's HST endpoints work with WEBHOOK_UPSTREAM='' (full offline mode).
 *
 * Usage:
 *   php workflow-engine/tools/import-hst-snapshots.php            # import committed .json.gz snapshots
 *   php workflow-engine/tools/import-hst-snapshots.php --refresh  # re-fetch from upstream, refresh snapshots + DB
 */
require __DIR__ . '/../src/DB.php';

use WF\DB;

$root = dirname(__DIR__);
$snapDir = $root . '/snapshots';

$specs = [
    'tracker-hst-summary' => [
        'table' => 'hst_summary_snapshot',
        'columns' => ['date', 'agent', 'leadSource', 'status', 'rawHstStatus', 'conversionIssue'],
        'ddl' => "CREATE TABLE IF NOT EXISTS hst_summary_snapshot (
            id INT AUTO_INCREMENT PRIMARY KEY,
            `date` DATE NULL,
            agent VARCHAR(255) NULL,
            leadSource VARCHAR(255) NULL,
            status VARCHAR(255) NULL,
            rawHstStatus VARCHAR(255) NULL,
            conversionIssue VARCHAR(255) NULL,
            KEY idx_date_agent (`date`, agent)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
    ],
    'tracker-hst-allocation-report' => [
        'table' => 'hst_allocation_report_snapshot',
        'columns' => ['date', 'month', 'agent', 'status'],
        'ddl' => "CREATE TABLE IF NOT EXISTS hst_allocation_report_snapshot (
            id INT AUTO_INCREMENT PRIMARY KEY,
            `date` DATE NULL,
            month VARCHAR(32) NULL,
            agent VARCHAR(255) NULL,
            status VARCHAR(255) NULL,
            KEY idx_date_agent (`date`, agent)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4",
    ],
];

$refresh = in_array('--refresh', $argv, true);
foreach ($specs as $path => $spec) {
    $gzFile = $snapDir . '/' . $path . '.json.gz';
    if ($refresh) {
        $url = 'https://automation.openmindhelpline.com/webhook/' . $path;
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true, CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_CONNECTTIMEOUT => 5, CURLOPT_TIMEOUT => 60,
        ]);
        $raw = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);
        if ($raw === false || $code < 200 || $code >= 300) {
            throw new RuntimeException("Upstream fetch failed for $path (HTTP $code, $err)");
        }
        if ($raw === '') $raw = '[]';
        if (!is_array(json_decode($raw, true))) {
            throw new RuntimeException("Invalid JSON from upstream for $path");
        }
        file_put_contents($gzFile, gzencode($raw, 9));
        echo "refreshed snapshot $path (" . strlen($raw) . " bytes)\n";
    }
    if (!is_file($gzFile)) throw new RuntimeException("Missing snapshot: $gzFile");
    $rows = json_decode(gzdecode(file_get_contents($gzFile)), true);
    if (!is_array($rows)) throw new RuntimeException("Invalid snapshot JSON: $gzFile");

    $pdo = DB::pdo();
    $pdo->exec($spec['ddl']);
    $pdo->exec('DELETE FROM `' . $spec['table'] . '`');
    $cols = $spec['columns'];
    $rowPlaceholder = '(' . implode(',', array_fill(0, count($cols), '?')) . ')';
    $batchSize = 500;
    $batches = array_chunk($rows, $batchSize);
    foreach ($batches as $batch) {
        $sql = 'INSERT INTO `' . $spec['table'] . '` (`' . implode('`,`', $cols) . '`) VALUES '
            . implode(',', array_fill(0, count($batch), $rowPlaceholder));
        $stmt = $pdo->prepare($sql);
        $vals = [];
        foreach ($batch as $r) {
            foreach ($cols as $c) {
                $v = $r[$c] ?? '';
                $vals[] = ($v === null || $v === '') ? '' : (string) $v;
            }
        }
        $stmt->execute($vals);
    }
    echo "imported " . count($rows) . " rows into {$spec['table']} (" . count($batches) . " batches)\n";
}
