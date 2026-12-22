<?php
// Minimal config. Set credentials via environment variables (recommended) or a local
// untracked file: workflow-engine/config.local.php (see config.local.example.php).
$local = __DIR__ . '/config.local.php';
$localCfg = is_file($local) ? (require $local) : [];

$cfg = [
    'mysql' => [
        'host' => getenv('DB_HOST') ?: '127.0.0.1',
        'port' => getenv('DB_PORT') ?: '3306',
        'database' => getenv('DB_NAME') ?: 'calls',
        'username' => getenv('DB_USER') ?: '',
        'password' => getenv('DB_PASS') ?: '',
        'charset' => 'utf8mb4',
    ],
    // Directory containing n8n-exported workflow JSON files (unchanged).
    'workflows_dir' => realpath(__DIR__ . '/..'),
    // Node binary used to execute n8n "Code" (JavaScript) nodes.
    'node_bin' => getenv('NODE_BIN') ?: 'node',
];

if (isset($localCfg['mysql']) && is_array($localCfg['mysql'])) {
    $cfg['mysql'] = array_merge($cfg['mysql'], $localCfg['mysql']);
}
foreach (['workflows_dir', 'node_bin'] as $k) {
    if (isset($localCfg[$k]) && $localCfg[$k] !== '') $cfg[$k] = $localCfg[$k];
}

return $cfg;
