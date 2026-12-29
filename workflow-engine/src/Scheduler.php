<?php
namespace WF;

class Scheduler
{
    private const MAX_ATTEMPTS = 3;
    private const RETRY_AFTER_SEC = 600;
    // A monthly job missed because the computer was off still runs within this many days.
    private const MONTHLY_CATCH_UP_DAYS = 7;

    // Simple file-based "run once per day at HH:MM" scheduler.
    public static function dueWorkflows(string $workflowsDir, string $stateFile, ?\DateTimeImmutable $now = null): array
    {
        $state = self::readState($stateFile);
        $cfg = require dirname(__DIR__) . '/config.php';
        $tzName = $cfg['schedule_timezone'] ?? 'Asia/Kolkata';
        try { $tz = new \DateTimeZone($tzName); } catch (\Exception $e) { $tz = new \DateTimeZone('UTC'); }
        $now = ($now ?? new \DateTimeImmutable('now'))->setTimezone($tz);
        $today = $now->format('Y-m-d');
        $due = [];
        foreach (Workflow::listWorkflows($workflowsDir) as $meta) {
            $wf = Workflow::loadFromFile(rtrim($workflowsDir,'/\\') . DIRECTORY_SEPARATOR . $meta['file']);
            foreach ($wf->nodes as $n) {
                if (($n['type'] ?? '') !== 'n8n-nodes-base.scheduleTrigger') continue;
                if (!empty($n['disabled'])) continue; // n8n ignores disabled triggers
                $intervals = $n['parameters']['rule']['interval'] ?? [];
                foreach ($intervals as $interval) {
                    $hour = isset($interval['triggerAtHour']) ? (int)$interval['triggerAtHour'] : null;
                    $minute = isset($interval['triggerAtMinute']) ? (int)$interval['triggerAtMinute'] : 0;
                    if ($hour === null) continue; // cron-style not handled in this minimal runner
                    $period = $today;
                    $daysLate = 0;
                    if (($interval['field'] ?? '') === 'months') {
                        $dom = (int) ($interval['triggerAtDayOfMonth'] ?? 1);
                        $daysLate = (int) $now->format('j') - $dom;
                        if ($daysLate < 0 || $daysLate >= self::MONTHLY_CATCH_UP_DAYS) continue;
                        $period = $now->format('Y-m'); // once per month
                    }
                    $key = $meta['file'] . '|' . ($n['name'] ?? 'schedule') . '|' . $period . '|' . $hour . ':' . $minute;
                    $target = $now->modify("-$daysLate days")->setTime($hour, $minute, 0);
                    // Failed jobs wait before retrying and stop after MAX_ATTEMPTS.
                    $fail = $state['failed|' . $key] ?? null;
                    if ($fail && ($fail['attempts'] >= self::MAX_ATTEMPTS
                        || time() - $fail['at'] < self::RETRY_AFTER_SEC)) continue;
                    if ($now >= $target && empty($state[$key])) {
                        $due[] = ['file' => $meta['file'], 'name' => $meta['name'], 'trigger' => $n['name'], 'key' => $key];
                    }
                }
            }
        }
        return ['due' => $due, 'stateFile' => $stateFile];
    }

    public static function markDone(string $stateFile, string $key): void
    {
        $state = self::readState($stateFile);
        unset($state['failed|' . $key]);
        $state[$key] = date('c');
        self::writeState($stateFile, $state);
    }

    public static function markFailed(string $stateFile, string $key, string $error): void
    {
        $state = self::readState($stateFile);
        $attempts = ($state['failed|' . $key]['attempts'] ?? 0) + 1;
        $state['failed|' . $key] = ['attempts' => $attempts, 'at' => time(), 'error' => substr($error, 0, 500)];
        self::writeState($stateFile, $state);
    }

    private static function readState(string $stateFile): array
    {
        return file_exists($stateFile) ? (json_decode(file_get_contents($stateFile), true) ?: []) : [];
    }

    private static function writeState(string $stateFile, array $state): void
    {
        // keep state small
        if (count($state) > 500) $state = array_slice($state, -200, null, true);
        file_put_contents($stateFile, json_encode($state, JSON_PRETTY_PRINT | JSON_INVALID_UTF8_SUBSTITUTE));
    }
}
