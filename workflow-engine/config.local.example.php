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
    // Optional Microsoft Graph Mail.Send OAuth (takes precedence over SMTP):
    // 'graph' => [
    //     'sender' => 'sender@openmind.in',       // mailbox to send from
    //     'client_secret' => 'app-client-secret', // app-only Mail.Send (admin consent)
    //     // Or authorize once with tools/graph-auth.php for delegated Mail.Send:
    //     // 'auth_redirect' => 'http://127.0.0.1:8080/index.html',
    //     // 'refresh_token' => '',
    // ],
    // While testing: send every workflow email here instead of its real recipients.
    // 'mail_test_to' => 'you@example.com',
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
