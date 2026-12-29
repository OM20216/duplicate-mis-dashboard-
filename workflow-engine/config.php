<?php
// Minimal config. Set credentials via environment variables (recommended) or a local
// untracked file: workflow-engine/config.local.php (see config.local.example.php).
$local = __DIR__ . '/config.local.php';
$localCfg = is_file($local) ? (require $local) : [];

$authTenantId = '6fb82fad-19c7-41e5-b5e1-e7e1b02b0323';
$authClientId = 'b8cda595-fd20-4d3c-a0e4-9cdf62af2028';

$cfg = [
    'mysql' => [
        'host' => getenv('DB_HOST') ?: '127.0.0.1',
        'port' => getenv('DB_PORT') ?: '3306',
        'database' => getenv('DB_NAME') ?: 'calls',
        'username' => getenv('DB_USER') ?: '',
        'password' => getenv('DB_PASS') ?: '',
        'charset' => 'utf8mb4',
    ],
    // Microsoft sign-in: only accounts from this company tenant are accepted.
    'auth' => [
        'client_id' => $authClientId,
        'tenant_id' => $authTenantId,
    ],
    // n8n credential name => database on the same MySQL server. Workflow nodes
    // using any other credential run against mysql.database above.
    'credential_databases' => [
        'Nihon' => 'nihondb',
        'MySQL - Nihon' => 'nihondb',
        'Nihon newcrm' => 'nkcrmdb',
    ],
    // Directory containing n8n-exported workflow JSON files (unchanged).
    'workflows_dir' => realpath(__DIR__ . '/..'),
    // Node binary used to execute n8n "Code" (JavaScript) nodes.
    'node_bin' => getenv('NODE_BIN') ?: 'node',
    // Upstream n8n webhook base used for endpoints whose data source (SharePoint
    // Excel, external CRM DBs, etc.) is not staged in the local MySQL server.
    // Set to '' to disable proxying and rely on local handlers/workflows only.
    'webhook_upstream' => getenv('WEBHOOK_UPSTREAM') ?: 'https://automation.openmindhelpline.com/webhook/',
    // Timezone for n8n scheduleTrigger "at hour" rules (all exported daily
    // workflows are scheduled in IST). Override with SCHEDULE_TIMEZONE if needed.
    'schedule_timezone' => getenv('SCHEDULE_TIMEZONE') ?: 'Asia/Kolkata',
    // While testing: send every workflow email here instead of its real recipients.
    'mail_test_to' => getenv('MAIL_TEST_TO') ?: '',
    // Optional SMTP delivery for workflow mail nodes (gmail / microsoftOutlook).
    // Leave host empty to keep mail nodes stubbed.
    'smtp' => [
        'host' => getenv('SMTP_HOST') ?: '',
        'port' => (int) (getenv('SMTP_PORT') ?: 587),
        'user' => getenv('SMTP_USER') ?: '',
        'pass' => getenv('SMTP_PASS') ?: '',
        'from' => getenv('SMTP_FROM') ?: '',
        'from_name' => getenv('SMTP_FROM_NAME') ?: 'MIS Reports',
        'security' => getenv('SMTP_SECURITY') ?: 'starttls', // starttls | ssl | none
    ],
    // Microsoft Graph Mail.Send OAuth (alternative to SMTP; takes precedence).
    // Set graph.client_secret for app-only Mail.Send, or authorize once via
    // tools/graph-auth.php for delegated Mail.Send. Leave sender empty to disable.
    'graph' => [
        'tenant_id' => $authTenantId,
        'client_id' => $authClientId,
        'client_secret' => getenv('GRAPH_CLIENT_SECRET') ?: '',
        'sender' => getenv('GRAPH_SENDER') ?: '',
        'refresh_token' => getenv('GRAPH_REFRESH_TOKEN') ?: '',
    ],
];

if (isset($localCfg['mysql']) && is_array($localCfg['mysql'])) {
    $cfg['mysql'] = array_merge($cfg['mysql'], $localCfg['mysql']);
}
if (isset($localCfg['smtp']) && is_array($localCfg['smtp'])) {
    $cfg['smtp'] = array_merge($cfg['smtp'], $localCfg['smtp']);
}
if (isset($localCfg['graph']) && is_array($localCfg['graph'])) {
    $cfg['graph'] = array_merge($cfg['graph'], $localCfg['graph']);
}
foreach (['mail_test_to', 'workflows_dir', 'node_bin', 'webhook_upstream', 'schedule_timezone'] as $k) {
    if (isset($localCfg[$k]) && $localCfg[$k] !== '') $cfg[$k] = $localCfg[$k];
}

return $cfg;
