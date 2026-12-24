<?php
namespace WF;

class Scheduler
{
    // Simple file-based "run once per day at HH:MM" scheduler.
    public static function dueWorkflows(string $workflowsDir, string $stateFile): array
    {
        $state = file_exists($stateFile) ? (json_decode(file_get_contents($stateFile), true) ?: []) : [];
        $cfg = require dirname(__DIR__) . '/config.php';
        $tzName = $cfg['schedule_timezone'] ?? 'Asia/Kolkata';
        try { $tz = new \DateTimeZone($tzName); } catch (\Exception $e) { $tz = new \DateTimeZone('UTC'); }
        $now = new \DateTimeImmutable('now', $tz);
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
                    $key = $meta['file'] . '|' . ($n['name'] ?? 'schedule') . '|' . $today . '|' . $hour . ':' . $minute;
                    $target = $now->setTime($hour, $minute, 0);
                    if ($now >= $target && empty($state[$key])) {
                        $due[] = ['file' => $meta['file'], 'name' => $meta['name'], 'trigger' => $n['name'], 'key' => $key];
                    }
                }
            }
        }
        return ['due' => $due, 'state' => $state, 'stateFile' => $stateFile];
    }

    public static function markDone(string $stateFile, array $state, string $key): void
    {
        $state[$key] = date('c');
        // keep state small
        if (count($state) > 500) $state = array_slice($state, -200, null, true);
        file_put_contents($stateFile, json_encode($state, JSON_PRETTY_PRINT));
    }
}
