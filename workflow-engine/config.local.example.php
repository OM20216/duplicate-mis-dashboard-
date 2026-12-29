<?php
// Copy this file to workflow-engine/config.local.php and fill in real values.
// config.local.php is gitignored.

return [
    'mysql' => [
        'host' => '127.0.0.1',
        'port' => '3306',
        'database' => 'calls',
        'username' => 'db_user',
        'password' => 'db_password',
        'charset' => 'utf8mb4',
    ],
    // Full offline mode (no upstream n8n proxy):
    // 'webhook_upstream' => '',
    // 'schedule_timezone' => 'Asia/Kolkata',
    // Optional SMTP delivery for workflow mail nodes (leave unset to stub mail):
    // 'smtp' => [
    //     'host' => 'smtp.gmail.com',
    //     'port' => 587,
    //     'user' => 'sender@example.com',
    //     'pass' => 'app-password',
    //     'from' => 'sender@example.com',
    //     'from_name' => 'MIS Reports',
    //     'security' => 'starttls', // starttls | ssl | none
    // ],
    // Optional:
    // 'node_bin' => 'node',
    // 'workflows_dir' => realpath(__DIR__ . '/..'),
];
