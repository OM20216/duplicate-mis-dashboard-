<?php
namespace WF;

/* DB-backed implementations for dashboard/tracker webhook endpoints that do
   not yet have n8n workflow JSON exports in this repository.

   These read the same MySQL database used by the n8n workflows and return the
   exact row shapes expected by the frontend JS. When a workflow JSON export is
   later added for a path, the workflow runner takes precedence for that path. */

class BuiltinEndpoints
{
    private const COMBINED_COLUMNS = [
        'Date' => 'report_date',
        'Process Name' => 'process_name',
        'Agent' => 'agent',
        'SIP' => 'sip',
        'Agent Mapped' => 'agent_mapped',
        'Login Time' => 'login_time',
        'Total Inbound Calls' => 'total_inbound_calls',
        'Inbound Answer' => 'inbound_answer',
        'Total IB Missed' => 'total_ib_missed',
        'Agent Missed(IB)' => 'agent_missed_ib',
        'Outbound All' => 'outbound_all',
        'OB Answer' => 'ob_answer',
        'Customer Missed' => 'customer_missed',
        'Agent Missed (OB)' => 'agent_missed_ob',
        'APT' => 'apt',
        'AHT' => 'aht',
        'Call Hangup With in 10 Sec-IB' => 'hangup_ib_10sec',
        'Call Hangup With in 10 Sec-OB' => 'hangup_ob_10sec',
        'Login Out' => 'login_out',
        'Break time' => 'break_time',
        'Hours' => 'hours',
        'CRM(Call)' => 'crm_call',
        'CRM(E-Mail)' => 'crm_email',
        'Email Received' => 'email_received',
        'Email Sent' => 'email_sent',
        'Email duration' => 'email_duration',
        'IB TT' => 'ib_tt',
        'OB TT' => 'ob_tt',
        'Non Trading' => 'non_trading',
        'Fresh CRM Case Lots' => 'fresh_crm_case_lots',
        'Queue Missed' => 'queue_missed',
        'IVR Missed' => 'ivr_missed',
        'Service Missed' => 'service_missed',
        'Appreciation' => 'appreciation',
        'Escalation' => 'escalation',
        'Callback on Missed Call' => 'callback_on_missed_call',
        'Appreciation Count' => 'appreciation_count',
        'Escalation Count' => 'escalation_count',
        'CRM Total Cases' => 'crm_total_cases',
        'CRM Inbound Cases' => 'crm_inbound_cases',
        'CRM Outbound Cases' => 'crm_outbound_cases',
        'Open' => 'crm_escalation_open',
        'Pending from field' => 'crm_escalation_pending_field',
        'Pending from RHC' => 'crm_escalation_pending_rhc',
        'Training Duration' => 'training_time',
        'Closed' => 'closed_cases',
        'Partial Closed' => 'partial_closed_cases',
        'Missed Working Hours' => 'missed_working_hours',
        'Missed Non-Working Hours' => 'missed_non_working_hours',
        'IB Offered Working Hours' => 'ib_offered_working_hours',
        'IB Offered Non-Working Hours' => 'ib_offered_non_working_hours',
        'IB Answered Working Hours' => 'ib_answered_working_hours',
        'SLA 15s Answered Working Hours' => 'sla_15s_answered_working_hours',
        'Pick Time Sum IB Sec' => 'pick_time_sum_ib_sec',
        'Pick Time Count IB' => 'pick_time_count_ib',
        'Pick Time Sum OB Sec' => 'pick_time_sum_ob_sec',
        'Pick Time Count OB' => 'pick_time_count_ob',
        'Queue Missed (WH)' => 'queue_missed_wh',
        'IVR Missed (WH)' => 'ivr_missed_wh',
        'Service Missed (WH)' => 'service_missed_wh',
        'Agent Missed IB (WH)' => 'agent_missed_ib_wh',
        'Agent Missed IB WH Total' => 'agent_missed_ib_wh_total',
    ];

    /* Endpoints handled here, in priority order over workflow JSON files. */
    public static function has(string $path): bool
    {
        return $path !== '' && in_array($path, self::paths(), true);
    }

    private static function paths(): array
    {
        return [
            'mis-dashboard', 'call-audit-export',
            'tracker-last-submissions', 'unified-tracker-form',
            'tracker-ondc-agent-names', 'resmed-flagged-tags',
            'tracker-training', 'tracker-quality', 'tracker-downtime',
            'tracker-conversion', 'tracker-ob-activity', 'tracker-hourly',
            'tracker-fresh-calls', 'tracker-stg-tagging',
            'tracker-email-productivity', 'tracker-appreciation-escalation',
            'tracker-psri-appointments', 'tracker-psri-ob-detail',
            'tracker-hst-summary', 'tracker-hst-allocation-report',
            'tracker-nps-feedback', 'tracker-complaints',
            'tracker-order-tracking', 'tracker-voc-rca',
            'vmm-productivity', 'infres-productivity', 'nihon-productivity',
            'psri-attendance',
        ];
    }

    public static function handle(string $path, string $method, array $get, array $body = []): array
    {
        $p = (string) ($get['process'] ?? '');
        $from = self::dateParam($get, 'from');
        $to = self::dateParam($get, 'to');
        $agent = (string) ($get['agent'] ?? '');

        switch ($path) {
            case 'mis-dashboard':
                return self::misDashboard($p);

            case 'call-audit-export':
                return self::callAuditExport($p, $from, $to, $agent);

            case 'tracker-last-submissions':
                return self::lastSubmissions((string) ($get['auditedBy'] ?? ''));

            case 'unified-tracker-form':
                return self::submitTrackerForm($body ?: $get, $method);

            case 'tracker-ondc-agent-names':
                return DB::query('SELECT sparktg_agent_name, salesforce_agent_name FROM ondc_agent_name_mapping ORDER BY sparktg_agent_name');

            case 'resmed-flagged-tags':
                return DB::query(
                    "SELECT c.* FROM call_tag_corrections c
                     LEFT JOIN dim_process d ON d.service_id = c.service_id
                     WHERE d.process_name = 'ResMed' OR c.service_id IS NULL
                     ORDER BY c.submitted_at DESC LIMIT 500"
                );

            case 'tracker-training':
                return self::trackerTraining($p, $from, $to);

            case 'tracker-quality':
                return self::trackerQuality($p, $from, $to);

            case 'tracker-downtime':
                return self::trackerDowntime($p, $from, $to);

            case 'tracker-conversion':
                return self::trackerConversion($p, $from, $to);

            case 'tracker-ob-activity':
                return self::trackerObActivity($p, $from, $to);

            case 'tracker-hourly':
                return self::trackerHourly($p, $from, $to);

            case 'tracker-fresh-calls':
                return self::trackerFreshCalls($p, $from, $to);

            case 'tracker-stg-tagging':
                return self::trackerStgTagging($p, $from, $to);

            case 'tracker-email-productivity':
                return self::trackerEmailProductivity($p, $from, $to);

            case 'tracker-appreciation-escalation':
                return self::trackerAppreciationEscalation($p, $from, $to);

            case 'tracker-psri-appointments':
                return self::trackerPsriAppointments($p, $from, $to);

            case 'tracker-psri-ob-detail':
                return self::trackerPsriObDetail($from, $to);

            case 'vmm-productivity':
            case 'infres-productivity':
            case 'nihon-productivity':
                $label = $path === 'vmm-productivity' ? 'VMM' : ($path === 'infres-productivity' ? 'Infres' : 'Nihon');
                return self::crmProductivity($label, $from, $to);

            case 'psri-attendance':
                return self::psriAttendance($from, $to);

            /* No local source table for these Excel/SharePoint/external-CRM feeds.
               Return an empty list instead of 404 so the UI degrades cleanly
               until their JSON workflow exports + credentials are provided. */
            default:
                return [];
        }
    }

    private static function dateParam(array $get, string $key): ?string
    {
        $v = trim((string) ($get[$key] ?? ''));
        return preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) ? $v : null;
    }

    private static function processIds(string $process): array
    {
        if ($process === '') return [];
        $names = $process === 'Facility' ? ['Infres', 'VMM', 'Nihon'] : [$process];
        $ph = implode(',', array_fill(0, count($names), '?'));
        return array_column(DB::query("SELECT service_id FROM dim_process WHERE process_name IN ($ph)", $names), 'service_id');
    }

    private static function processFilterSql(string $alias, string $process, array &$params): string
    {
        $ids = self::processIds($process);
        if (!$ids) return '';
        $ph = implode(',', array_fill(0, count($ids), '?'));
        foreach ($ids as $id) $params[] = $id;
        return " AND $alias.service_id IN ($ph)";
    }

    private static function dateFilterSql(string $col, ?string $from, ?string $to, array &$params): string
    {
        $sql = '';
        if ($from) { $sql .= " AND $col >= ?"; $params[] = $from; }
        if ($to) { $sql .= " AND $col <= ?"; $params[] = $to; }
        return $sql;
    }

    private static function misDashboard(string $process): array
    {
        $params = [];
        $where = 'WHERE 1=1';
        if ($process !== '') {
            if ($process === 'Facility') {
                $where .= " AND process_name IN ('Infres','VMM','Nihon')";
            } else {
                $where .= ' AND process_name = ?';
                $params[] = $process;
            }
        }
        $rows = DB::query("SELECT * FROM combined_summary $where", $params);
        $out = [];
        foreach ($rows as $r) {
            $row = [];
            foreach (self::COMBINED_COLUMNS as $label => $col) {
                $v = $r[$col] ?? null;
                if ($col === 'report_date' && $v) $v = substr((string) $v, 0, 10);
                $row[$label] = $v;
            }
            $row['Email Handled'] = $r['email_sent'] ?? 0;
            $row['E-Mail Handled'] = $r['email_received'] ?? 0;
            $out[] = $row;
        }
        return $out;
    }

    private static function callAuditExport(string $process, ?string $from, ?string $to, string $agent): array
    {
        $p1 = [];
        $q1 = 'SELECT q.*, d.process_name FROM quality_audit q LEFT JOIN dim_process d ON d.service_id = q.service_id WHERE 1=1';
        $q1 .= self::processFilterSql('q', $process, $p1);
        $q1 .= self::dateFilterSql('q.date_of_call', $from, $to, $p1);
        if ($agent && $agent !== 'All') { $q1 .= ' AND q.agent_name = ?'; $p1[] = $agent; }
        $q1 .= ' ORDER BY q.submitted_at DESC LIMIT 2000';

        $p2 = [];
        $q2 = 'SELECT a.*, d.process_name FROM activity_tracker a LEFT JOIN dim_process d ON d.service_id = a.service_id WHERE 1=1';
        $q2 .= self::processFilterSql('a', $process, $p2);
        $q2 .= self::dateFilterSql('a.report_date', $from, $to, $p2);
        if ($agent && $agent !== 'All') { $q2 .= ' AND a.agent_name = ?'; $p2[] = $agent; }
        $q2 .= ' ORDER BY a.submitted_at DESC LIMIT 2000';

        return [
            'qualityAudits' => DB::query($q1, $p1),
            'appreciationEscalation' => DB::query($q2, $p2),
        ];
    }

    private static function lastSubmissions(string $auditedBy): array
    {
        $out = [];
        $like = '%' . trim($auditedBy) . '%';
        foreach ([
            ['activity_tracker', 'activity_tracker', 'agent_name', 'reason_detail'],
            ['quality_audit', 'quality_audit', 'agent_name', 'remarks'],
            ['training_tracker', 'training_tracker', 'agent_name', 'description'],
            ['resmed_conversion', 'conversion', 'agent_name', 'closure_type'],
        ] as [$table, $type, $agentCol, $detailCol]) {
            $sql = "SELECT t.submitted_at, d.process_name, t.$agentCol AS agent_name, t.$detailCol AS detail
                    FROM `$table` t LEFT JOIN dim_process d ON d.service_id = t.service_id
                    WHERE t.audited_by LIKE ? ORDER BY t.submitted_at DESC LIMIT 20";
            foreach (DB::query($sql, [$like]) as $r) {
                $r['tracker_type'] = $type;
                $out[] = $r;
            }
        }
        usort($out, fn($a, $b) => strcmp((string) ($b['submitted_at'] ?? ''), (string) ($a['submitted_at'] ?? '')));
        return $out;
    }

    private static function submitTrackerForm(array $b, string $method): array
    {
        if ($method !== 'POST') return ['ok' => false, 'error' => 'POST required'];
        $type = (string) ($b['tracker_type'] ?? $b['type'] ?? '');
        $sid = (int) ($b['service_id'] ?? 0);
        $agent = (string) ($b['agent_name'] ?? '');
        $auditedBy = (string) ($b['audited_by'] ?? '');
        $reportDate = (string) ($b['report_date'] ?? date('Y-m-d'));
        if ($sid <= 0 || $agent === '') return ['ok' => false, 'error' => 'service_id and agent_name are required'];

        switch ($type) {
            case 'Downtime':
            case 'Appreciation':
            case 'Escalation':
                DB::query(
                    'INSERT INTO activity_tracker (submitted_at, service_id, type, report_date, agent_name, reason_detail, audited_by, remarks, count)
                     VALUES (NOW(), ?, ?, ?, ?, ?, ?, ?, ?)',
                    [$sid, $type, $reportDate, $agent, $b['detail'] ?? $b['reason_detail'] ?? null, $auditedBy, $b['remarks'] ?? null, (int) ($b['count'] ?? 1)]
                );
                break;
            case 'Quality':
                DB::query(
                    'INSERT INTO quality_audit (submitted_at, service_id, agent_name, date_of_call, date_of_audit, audited_by, type_of_call, remarks, scores)
                     VALUES (NOW(), ?, ?, ?, ?, ?, ?, ?, ?)',
                    [$sid, $agent, $reportDate, date('Y-m-d'), $auditedBy, $b['type_of_call'] ?? null, $b['remarks'] ?? null, json_encode($b['scores'] ?? new \stdClass())]
                );
                break;
            case 'Training':
                DB::query(
                    'INSERT INTO training_tracker (submitted_at, service_id, training_date, agent_name, type_of_training, trainer_name, reason_for_training, remarks, audited_by)
                     VALUES (NOW(), ?, ?, ?, ?, ?, ?, ?, ?)',
                    [$sid, $reportDate, $agent, $b['type_of_training'] ?? null, $b['trainer_name'] ?? null, $b['reason_for_training'] ?? null, $b['remarks'] ?? null, $auditedBy]
                );
                break;
            case 'Conversion':
                DB::query(
                    'INSERT INTO resmed_conversion (submitted_at, service_id, payment_date, closure_type, agent_name, audited_by)
                     VALUES (NOW(), ?, ?, ?, ?, ?)',
                    [$sid, $reportDate, $b['closure_type'] ?? null, $agent, $auditedBy]
                );
                break;
            default:
                return ['ok' => false, 'error' => 'Unknown tracker_type: ' . $type];
        }
        return ['ok' => true, 'tracker_type' => $type];
    }

    private static function metricRow(string $type, string $process, string $agent, $value, $cnt = 0, $score = 0, $category = ''): array
    {
        return [
            'metric_type' => $type,
            'process_name' => $process,
            'agent_name' => $agent,
            'value' => $value,
            'cnt' => $cnt,
            'score' => $score,
            'category' => $category,
        ];
    }

    private static function processNameMap(): array
    {
        static $map = null;
        if ($map === null) {
            $map = [];
            foreach (DB::query('SELECT service_id, process_name FROM dim_process') as $r) {
                $map[(int) $r['service_id']] = $r['process_name'];
            }
        }
        return $map;
    }

    private static function trackerTraining(string $p, ?string $from, ?string $to): array
    {
        $params = [];
        $sql = 'SELECT t.*, d.process_name FROM training_tracker t LEFT JOIN dim_process d ON d.service_id = t.service_id WHERE 1=1';
        $sql .= self::processFilterSql('t', $p, $params);
        $sql .= self::dateFilterSql('t.training_date', $from, $to, $params);
        $agg = [];
        foreach (DB::query($sql, $params) as $r) {
            $k = ($r['process_name'] ?? '') . '|' . ($r['agent_name'] ?? '') . '|' . ($r['type_of_training'] ?? 'Unspecified');
            $sec = (int) ($r['duration_sec'] ?? 0);
            if (!$sec && $r['start_time'] && $r['end_time']) {
                $sec = max(0, strtotime((string) $r['end_time']) - strtotime((string) $r['start_time']));
            }
            if (!isset($agg[$k])) $agg[$k] = ['p' => $r['process_name'] ?? '', 'a' => $r['agent_name'] ?? '', 'c' => $r['type_of_training'] ?? 'Unspecified', 'v' => 0, 'n' => 0];
            $agg[$k]['v'] += $sec;
            $agg[$k]['n']++;
        }
        $out = [];
        foreach ($agg as $x) $out[] = self::metricRow('training', $x['p'], $x['a'], $x['v'], $x['n'], 0, $x['c']);
        return $out;
    }

    private static function trackerQuality(string $p, ?string $from, ?string $to): array
    {
        $params = [];
        $sql = 'SELECT q.*, d.process_name FROM quality_audit q LEFT JOIN dim_process d ON d.service_id = q.service_id WHERE 1=1';
        $sql .= self::processFilterSql('q', $p, $params);
        $sql .= self::dateFilterSql('q.date_of_call', $from, $to, $params);
        $agg = [];
        $break = [];
        foreach (DB::query($sql, $params) as $r) {
            $pn = $r['process_name'] ?? '';
            $an = $r['agent_name'] ?? '';
            $k = $pn . '|' . $an;
            $pct = (float) ($r['percentage'] ?? 0);
            if ($pct <= 1) $pct *= 100;
            if (!isset($agg[$k])) $agg[$k] = ['p' => $pn, 'a' => $an, 'score' => 0, 'val' => 0, 'n' => 0];
            $agg[$k]['score'] += $pct;
            $agg[$k]['val'] += (float) ($r['overall_score'] ?? 0);
            $agg[$k]['n']++;
            $scores = json_decode((string) ($r['scores'] ?? ''), true);
            if (is_array($scores)) {
                foreach ($scores as $param => $val) {
                    $bk = $k . '|' . $param;
                    if (!isset($break[$bk])) $break[$bk] = ['p' => $pn, 'a' => $an, 'param' => $param, 'sum' => 0, 'n' => 0];
                    $break[$bk]['sum'] += (float) $val;
                    $break[$bk]['n']++;
                }
            }
        }
        $out = [];
        foreach ($agg as $x) $out[] = self::metricRow('quality', $x['p'], $x['a'], round($x['val'] / $x['n'], 2), $x['n'], round($x['score'] / $x['n'], 2));
        if ($p === 'Baxter') {
            foreach ($break as $x) $out[] = self::metricRow('quality_breakdown', $x['p'], $x['a'], 0, $x['n'], round($x['sum'] / $x['n'], 2), $x['param']);
        }
        return $out;
    }

    private static function trackerDowntime(string $p, ?string $from, ?string $to): array
    {
        $params = [];
        $sql = "SELECT a.*, d.process_name FROM activity_tracker a LEFT JOIN dim_process d ON d.service_id = a.service_id
                WHERE a.type = 'Downtime'";
        $sql .= self::processFilterSql('a', $p, $params);
        $sql .= self::dateFilterSql('a.report_date', $from, $to, $params);
        $agg = [];
        foreach (DB::query($sql, $params) as $r) {
            $k = ($r['process_name'] ?? '') . '|' . ($r['agent_name'] ?? '') . '|' . ($r['reason_category'] ?? 'Unspecified');
            if (!isset($agg[$k])) $agg[$k] = ['p' => $r['process_name'] ?? '', 'a' => $r['agent_name'] ?? '', 'c' => $r['reason_category'] ?? 'Unspecified', 'v' => 0, 'n' => 0];
            $agg[$k]['v'] += (int) ($r['downtime_duration_sec'] ?? 0);
            $agg[$k]['n']++;
        }
        $out = [];
        foreach ($agg as $x) $out[] = self::metricRow('downtime', $x['p'], $x['a'], $x['v'], $x['n'], 0, $x['c']);
        return $out;
    }

    private static function trackerConversion(string $p, ?string $from, ?string $to): array
    {
        $params = [];
        $sql = 'SELECT c.*, d.process_name FROM resmed_conversion c LEFT JOIN dim_process d ON d.service_id = c.service_id WHERE 1=1';
        $sql .= self::processFilterSql('c', $p, $params);
        $sql .= self::dateFilterSql('c.payment_date', $from, $to, $params);
        $agg = [];
        foreach (DB::query($sql, $params) as $r) {
            $k = ($r['process_name'] ?? '') . '|' . ($r['agent_name'] ?? '') . '|' . ($r['closure_type'] ?? 'Unspecified');
            if (!isset($agg[$k])) $agg[$k] = ['p' => $r['process_name'] ?? '', 'a' => $r['agent_name'] ?? '', 'c' => $r['closure_type'] ?? 'Unspecified', 'n' => 0];
            $agg[$k]['n']++;
        }
        $out = [];
        foreach ($agg as $x) $out[] = self::metricRow('conversion', $x['p'], $x['a'], $x['n'], $x['n'], 0, $x['c']);
        return $out;
    }

    private static function trackerObActivity(string $p, ?string $from, ?string $to): array
    {
        $params = [];
        $map = self::processNameMap();
        $sql = "SELECT agent_number, disposition, COUNT(*) n FROM call_disposition WHERE call_type = 'OUTBOUND'";
        $sql .= self::dateFilterSql('call_date', $from, $to, $params);
        $sql .= ' GROUP BY agent_number, disposition';
        $agg = [];
        foreach (DB::query($sql, $params) as $r) {
            $sid = (int) preg_replace('/\D+/', '', (string) $r['agent_number']);
            $pn = $map[$sid] ?? $p;
            $an = (string) $r['agent_number'];
            $k = $pn . '|' . $an;
            if (!isset($agg[$k])) $agg[$k] = ['p' => $pn, 'a' => $an, 'connected' => 0, 'total' => 0];
            $agg[$k]['total'] += (int) $r['n'];
            if (stripos((string) $r['disposition'], 'Answer') !== false || stripos((string) $r['disposition'], 'Connect') !== false) {
                $agg[$k]['connected'] += (int) $r['n'];
            }
        }
        $out = [];
        foreach ($agg as $x) {
            if ($p !== '' && $x['p'] !== $p && $p !== 'Facility') continue;
            $out[] = self::metricRow('ob_activity', $x['p'], $x['a'], $x['connected'], $x['total']);
        }
        return $out;
    }

    private static function trackerHourly(string $p, ?string $from, ?string $to): array
    {
        $params = [];
        $map = self::processNameMap();
        $sql = "SELECT agent_number, HOUR(start_time) hr, disposition, COUNT(*) n FROM call_disposition
                WHERE call_type = 'INBOUND' AND (disposition LIKE '%Miss%' OR disposition LIKE '%Abandon%')";
        $sql .= self::dateFilterSql('call_date', $from, $to, $params);
        $sql .= ' GROUP BY agent_number, HOUR(start_time), disposition';
        $agg = [];
        foreach (DB::query($sql, $params) as $r) {
            $sid = (int) preg_replace('/\D+/', '', (string) $r['agent_number']);
            $pn = $map[$sid] ?? $p;
            if ($p !== '' && $pn !== $p && !($p === 'Facility' && in_array($pn, ['Infres','VMM','Nihon'], true))) continue;
            $k = $r['hr'] . '|' . $r['disposition'];
            if (!isset($agg[$k])) $agg[$k] = ['hr' => (int) $r['hr'], 'type' => (string) $r['disposition'], 'n' => 0];
            $agg[$k]['n'] += (int) $r['n'];
        }
        $out = [];
        foreach ($agg as $x) $out[] = self::metricRow('hourly_missed', $p, '', $x['n'], 0, $x['hr'], $x['type']);
        return $out;
    }

    private static function trackerFreshCalls(string $p, ?string $from, ?string $to): array
    {
        $params = [];
        $sql = "SELECT agent_number, note, COUNT(*) n FROM call_disposition
                WHERE call_type = 'INBOUND' AND note IS NOT NULL AND note <> ''";
        $sql .= self::dateFilterSql('call_date', $from, $to, $params);
        $sql .= ' GROUP BY agent_number, note';
        $out = [];
        foreach (DB::query($sql, $params) as $r) {
            $n = strtolower((string) $r['note']);
            $cat = (strpos($n, 'call back') !== false || strpos($n, 'callback') !== false) ? 'Call Back on Missed' : 'Fresh Inbound';
            $out[] = self::metricRow('fresh_calls_cdr', $p, (string) $r['agent_number'], (int) $r['n'], 0, 0, $cat);
        }
        $params2 = [];
        $sql2 = 'SELECT agent_name, inbound_cases, case_logged_call FROM crm_daily_summary WHERE 1=1';
        $sql2 .= self::dateFilterSql('report_date', $from, $to, $params2);
        foreach (DB::query($sql2, $params2) as $r) {
            $out[] = self::metricRow('fresh_calls_crm', $p, (string) $r['agent_name'], (int) ($r['inbound_cases'] ?? 0), 0, 0, 'Fresh Inbound');
            $out[] = self::metricRow('fresh_calls_crm', $p, (string) $r['agent_name'], (int) ($r['case_logged_call'] ?? 0), 0, 0, 'Call Back on Missed');
        }
        return $out;
    }

    /* Facility "Cases as per STg Tagging" -- CDR notes tagged "Case Logged,N"
       where N is the number of cases logged on that call. Resolve the CDR
       agent_number (SIP / alt number) to the same agent name used by
       combined_summary so the chart's process||agent join matches. */
    private static function trackerStgTagging(string $p, ?string $from, ?string $to): array
    {
        $params = [];
        $sql = "SELECT c.service_id, d.process_name, c.agent_number,
                       COALESCE(aan.sip, c.agent_number) AS resolved_sip, c.call_date, c.note
                FROM call_disposition c
                LEFT JOIN dim_process d ON d.service_id = c.service_id
                LEFT JOIN agent_alt_numbers aan
                  ON aan.service_id = c.service_id AND aan.alt_number = c.agent_number
                WHERE c.service_id IN (295, 338, 741) AND c.note LIKE 'Case Logged%'";
        $sql .= self::dateFilterSql('c.call_date', $from, $to, $params);
        $sql .= ' ORDER BY c.call_date';

        // SIP -> agent name, preferring the day's daywise_summary attribution,
        // then essl_agent_mapping (same mapping as combined_summary_daily_job).
        $dayAgent = [];
        foreach (DB::query('SELECT service_id, report_date, agent_sip, agent_name FROM daywise_summary') as $r) {
            $dayAgent[$r['service_id'] . '|' . substr((string) $r['report_date'], 0, 10) . '|' . $r['agent_sip']] = $r['agent_name'];
        }
        $sipAgent = [];
        foreach (DB::query('SELECT service_id, sip, agent_name FROM essl_agent_mapping') as $r) {
            $k = $r['service_id'] . '|' . $r['sip'];
            if (!isset($sipAgent[$k])) $sipAgent[$k] = $r['agent_name'];
        }

        $agg = [];
        foreach (DB::query($sql, $params) as $r) {
            $sid = (int) $r['service_id'];
            $sip = (string) $r['resolved_sip'];
            $date = substr((string) $r['call_date'], 0, 10);
            $agent = $dayAgent[$sid . '|' . $date . '|' . $sip]
                ?? ($sipAgent[$sid . '|' . $sip] ?? null)
                ?? $sip;
            $note = (string) $r['note'];
            $cnt = 1;
            if (preg_match('/Case Logged\s*,\s*(\d+)/i', $note, $m)) $cnt = max(1, (int) $m[1]);
            elseif (preg_match('/(\d+)\s*$/', $note, $m)) $cnt = max(1, (int) $m[1]);
            $pn = (string) ($r['process_name'] ?? '');
            if ($p !== '' && $p !== 'Facility' && $pn !== $p) continue;
            $k = $pn . '|' . $agent;
            if (!isset($agg[$k])) $agg[$k] = ['p' => $pn, 'a' => $agent, 'v' => 0, 'n' => 0];
            $agg[$k]['v'] += $cnt;
            $agg[$k]['n'] += 1;
        }
        $out = [];
        foreach ($agg as $x) $out[] = self::metricRow('stg_tagging', $x['p'], $x['a'], $x['v'], $x['n']);
        return $out;
    }

    /* PSRI Leads Management / No Show / OB Follow-ups -- long-format rows
       (source, metric_type, agent_name, value) consumed by the three PSRI
       agent-wise charts, read from the staging tables built by the PSRI sync. */
    private static function trackerPsriObDetail(?string $from, ?string $to): array
    {
        $specs = [
            ['Leads', 'psri_leads_by_agent', [
                ['Total', 'total_count'], ['Connected', 'connected_count'], ['Booked+Visited', 'booked_visited_count'],
            ]],
            ['No Show', 'psri_no_show_by_agent', [
                ['Total', 'total_count'], ['Connected', 'connected_count'],
                ['Already Visited', 'already_visited_count'], ['Rescheduled', 'rescheduled_count'],
            ]],
            ['OB Followups', 'psri_ob_followups_by_agent', [
                ['Total', 'total_count'], ['Connected', 'connected_count'], ['Booked+Already Visited', 'booked_already_visited_count'],
            ]],
        ];
        $out = [];
        foreach ($specs as [$source, $table, $metrics]) {
            $params = [];
            $sql = "SELECT * FROM `$table` WHERE 1=1" . self::dateFilterSql('report_date', $from, $to, $params);
            foreach (DB::query($sql, $params) as $r) {
                $agent = trim((string) ($r['agent_name'] ?? ''));
                if ($agent === '') continue;
                foreach ($metrics as [$label, $col]) {
                    $out[] = [
                        'source' => $source,
                        'metric_type' => $label,
                        'agent_name' => $agent,
                        'value' => (int) ($r[$col] ?? 0),
                    ];
                }
            }
        }
        return $out;
    }

    private static function trackerEmailProductivity(string $p, ?string $from, ?string $to): array
    {
        $params = [];
        $sql = 'SELECT e.agent_name, e.email_count, d.process_name FROM email_tagged_daily e LEFT JOIN dim_process d ON d.service_id = e.service_id WHERE 1=1';
        $sql .= self::processFilterSql('e', $p, $params);
        $sql .= self::dateFilterSql('e.report_date', $from, $to, $params);
        $agg = [];
        foreach (DB::query($sql, $params) as $r) {
            $k = ($r['process_name'] ?? '') . '|' . ($r['agent_name'] ?? '');
            if (!isset($agg[$k])) $agg[$k] = ['p' => $r['process_name'] ?? '', 'a' => $r['agent_name'] ?? '', 'v' => 0, 'n' => 0];
            $agg[$k]['v'] += (int) ($r['email_count'] ?? 0);
            $agg[$k]['n']++;
        }
        $out = [];
        foreach ($agg as $x) $out[] = self::metricRow('email_productivity', $x['p'], $x['a'], $x['v'], $x['n']);
        return $out;
    }

    private static function trackerAppreciationEscalation(string $p, ?string $from, ?string $to): array
    {
        $params = [];
        $sql = "SELECT a.type, a.agent_name, a.count, d.process_name FROM activity_tracker a
                LEFT JOIN dim_process d ON d.service_id = a.service_id
                WHERE a.type IN ('Appreciation','Escalation')";
        $sql .= self::processFilterSql('a', $p, $params);
        $sql .= self::dateFilterSql('a.report_date', $from, $to, $params);
        $agg = [];
        foreach (DB::query($sql, $params) as $r) {
            $k = strtolower((string) $r['type']) . '|' . ($r['process_name'] ?? '') . '|' . ($r['agent_name'] ?? '');
            if (!isset($agg[$k])) $agg[$k] = ['t' => strtolower((string) $r['type']), 'p' => $r['process_name'] ?? '', 'a' => $r['agent_name'] ?? '', 'v' => 0];
            $agg[$k]['v'] += (int) ($r['count'] ?? 1);
        }
        $out = [];
        foreach ($agg as $x) $out[] = self::metricRow($x['t'], $x['p'], $x['a'], $x['v']);
        return $out;
    }

    private static function trackerPsriAppointments(string $p, ?string $from, ?string $to): array
    {
        $params = [];
        $sql = 'SELECT agent_name, inbound_cases, outbound_cases, extra FROM crm_daily_summary WHERE 1=1';
        $sql .= self::dateFilterSql('report_date', $from, $to, $params);
        $agg = [];
        foreach (DB::query($sql, $params) as $r) {
            $a = (string) $r['agent_name'];
            if (!isset($agg[$a])) $agg[$a] = ['crm' => 0, 'incomplete' => 0];
            $agg[$a]['crm'] += (int) ($r['inbound_cases'] ?? 0) + (int) ($r['outbound_cases'] ?? 0);
            $extra = json_decode((string) ($r['extra'] ?? ''), true);
            if (is_array($extra)) $agg[$a]['incomplete'] += (int) ($extra['escalation_open'] ?? 0);
        }
        $out = [];
        foreach ($agg as $a => $x) {
            $out[] = self::metricRow('psri_crm_cases', 'PSRI', $a, $x['crm']);
            $out[] = self::metricRow('psri_incomplete_cases', 'PSRI', $a, $x['incomplete']);
        }
        return $out;
    }

    private static function crmProductivity(string $process, ?string $from, ?string $to): array
    {
        $nameMap = ['Prince' => 'Prince Kumar Singh', 'Sachin' => 'Sachin Yadav', 'yakoob' => 'Yakoob'];
        $params = [];
        $sql = 'SELECT c.* FROM crm_daily_summary c WHERE 1=1';
        $ids = self::processIds($process);
        if ($ids) {
            $sql .= ' AND c.service_id IN (' . implode(',', array_fill(0, count($ids), '?')) . ')';
            foreach ($ids as $id) $params[] = $id;
        }
        $sql .= self::dateFilterSql('c.report_date', $from, $to, $params);
        $sql .= ' ORDER BY c.report_date ASC, c.agent_name ASC';
        $out = [];
        foreach (DB::query($sql, $params) as $r) {
            $agent = (string) ($r['agent_name'] ?? '');
            if (isset($nameMap[$agent])) $agent = $nameMap[$agent];
            elseif (isset($nameMap[strtolower($agent)])) $agent = $nameMap[strtolower($agent)];
            $out[] = [
                'date' => substr((string) $r['report_date'], 0, 10),
                'agent' => $agent,
                'caseLoggedEmail' => (int) ($r['case_logged_email'] ?? 0),
                'caseLoggedCall' => (int) ($r['case_logged_call'] ?? 0),
                'resolved' => (int) ($r['resolved_cases'] ?? 0),
                'reassigned' => (int) ($r['reassigned'] ?? 0),
                'caseUpdate' => (int) ($r['case_update'] ?? 0),
                'reminder' => (int) ($r['reminder'] ?? 0),
            ];
        }
        return $out;
    }

    private static function psriAttendance(?string $from, ?string $to): array
    {
        $params = [];
        $sql = 'SELECT attendance_date, employee_name, in_time, late_by, status, shift FROM essl_daily_attendance WHERE 1=1';
        $sql .= self::dateFilterSql('attendance_date', $from, $to, $params);
        $sql .= ' ORDER BY attendance_date, employee_name';
        $out = [];
        foreach (DB::query($sql, $params) as $r) {
            $lateBy = (string) ($r['late_by'] ?? '00:00');
            $lateSec = 0;
            if (preg_match('/^(\d{1,2}):(\d{2})/', $lateBy, $m)) $lateSec = ((int) $m[1] * 60 + (int) $m[2]) * 60;
            $status = (string) ($r['status'] ?? '');
            if (strpos($status, '½') !== false) $status = 'HD';
            elseif (stripos($status, 'Present') !== false) $status = 'P';
            elseif (stripos($status, 'Absent') !== false) $status = 'A';
            $out[] = [
                'agentName' => $r['employee_name'],
                'reportDate' => substr((string) $r['attendance_date'], 0, 10),
                'attnStatus' => $status,
                'isLate' => $lateSec > 0 ? 1 : 0,
                'lateBySec' => $lateSec,
                'rosterStart' => $r['shift'] ? '09:00:00' : null,
                'actualLogin' => $r['in_time'] ?: null,
            ];
        }
        return $out;
    }
}
