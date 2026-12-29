<?php
/**
 * Run a workflow's mail-producing chain and deliver its generated email over SMTP.
 * Usage: php workflow-engine/tools/send-workflow-mail.php <workflow.json> "<trigger>" [recipient]
 * Recipient overrides the workflow's Send Gmail "sendTo" without editing the JSON.
 */
require __DIR__ . '/../src/DB.php';
require __DIR__ . '/../src/Workflow.php';
require __DIR__ . '/../src/Runner.php';
require_once __DIR__ . '/../src/Mailer.php';
require_once __DIR__ . '/../src/GraphMailer.php';

$cfg = require __DIR__ . '/../config.php';
if (!WF\GraphMailer::configured($cfg) && !WF\Mailer::configured($cfg)) {
    fwrite(STDERR, "No mail transport configured. Set 'graph' (OAuth) or 'smtp' in workflow-engine/config.local.php.\n");
    exit(1);
}

$file = basename($argv[1] ?? 'psri_daily_report_email.json');
$trigger = $argv[2] ?? 'Daily at 10:30am';
$to = $argv[3] ?? '';
$path = ($cfg['workflows_dir'] ?? realpath(__DIR__ . '/../..')) . DIRECTORY_SEPARATOR . $file;
if (!is_file($path)) { fwrite(STDERR, "Workflow not found: $path\n"); exit(1); }

$wf = WF\Workflow::loadFromFile($path);
$context = [];
if ($to !== '') $context['mail_to'] = $to;
$runner = new WF\Runner($wf, $context);
$runner->runFromNode($trigger, [['json' => ['scheduled' => true, 'at' => date('c')]]]);

$sent = $runner->context['mail_sent'] ?? [];
if (!$sent) {
    fwrite(STDERR, "No mail was sent. " . implode('; ', $runner->context['mail_skipped'] ?? ['The workflow did not reach a mail node.']) . "\n");
    exit(1);
}
foreach ($sent as $s) {
    echo "Sent to {$s['to']} | {$s['subject']} | attachments: {$s['attachments']}\n";
}
