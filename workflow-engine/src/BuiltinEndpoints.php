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
        'Agent' => 'agent',
        'SIP' => 'sip',
        'Process Name' => 'process_name',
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
        'Fresh CRM Case(LOTS)' => 'fresh_crm_case_lots',
        'Queue Missed' => 'queue_missed',
        'IVR Missed' => 'ivr_missed',
        'Service Missed' => 'service_missed',
        'Appreciation' => 'appreciation_count',
        'Escalation' => 'escalation_count',
        'Call Back on Missed Call' => 'callback_on_missed_call',
        'Training Duration' => 'training_time',
        'Closed' => 'closed_cases',
        'Partial Closed' => 'partial_closed_cases',
        'Case Logged Counts' => 'crm_total_cases',
        'Open' => 'crm_escalation_open',
        'Pending from field' => 'crm_escalation_pending_field',
        'Pending from RHC' => 'crm_escalation_pending_rhc',
        'Missed Working Hours' => 'missed_working_hours',
        'Missed Non-Working Hours' => 'missed_non_working_hours',
        'IB Offered Working Hours' => 'ib_offered_working_hours',
        'IB Offered Non-Working Hours' => 'ib_offered_non_working_hours',
        'IB Answered Working Hours' => 'ib_answered_working_hours',
        'SLA 15s Answered Working Hours' => 'sla_15s_answered_working_hours',
        'Queue Missed (WH)' => 'queue_missed_wh',
        'IVR Missed (WH)' => 'ivr_missed_wh',
        'Service Missed (WH)' => 'service_missed_wh',
        'Agent Missed IB (WH)' => 'agent_missed_ib_wh',
        'Agent Missed IB WH Total' => 'agent_missed_ib_wh_total',
        'CRM Inbound Cases' => 'crm_inbound_cases',
        'CRM Outbound Cases' => 'crm_outbound_cases',
        'Pick Time Sum IB Sec' => 'pick_time_sum_ib_sec',
        'Pick Time Count IB' => 'pick_time_count_ib',
        'Pick Time Sum OB Sec' => 'pick_time_sum_ob_sec',
        'Pick Time Count OB' => 'pick_time_count_ob',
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
                return self::submitTrackerForm($body, $method);

            case 'tracker-ondc-agent-names':
                return DB::query('SELECT sparktg_agent_name, salesforce_agent_name FROM ondc_agent_name_mapping ORDER BY sparktg_agent_name');

            case 'resmed-flagged-tags':
                return self::resmedFlaggedTags($from, $to);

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

            /* HST SharePoint/Excel feeds staged as local snapshots by
               workflow-engine/tools/import-hst-snapshots.php. Upstream n8n
               ignores from/to/process for both endpoints and returns all rows;
               the dashboard filters by agent/date client-side, so returning
               the full snapshot preserves exact upstream numbers offline. */
            case 'tracker-hst-summary':
                return self::hstSnapshot(
                    'hst_summary_snapshot',
                    '`date`, agent, leadSource, `status`, rawHstStatus, conversionIssue'
                );

            case 'tracker-hst-allocation-report':
                return self::hstSnapshot(
                    'hst_allocation_report_snapshot',
                    '`date`, month, agent, `status`'
                );

            /* Unused endpoints (no upstream n8n webhook / no local source). */
            default:
                return [];
        }
    }

    private static function hstSnapshot(string $table, string $columns): array
    {
        try {
            return DB::query("SELECT $columns FROM `$table` ORDER BY id");
        } catch (\Throwable $e) {
            // Snapshot table not imported yet -- degrade cleanly to empty list.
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
        $rows = DB::query("SELECT * FROM combined_summary $where ORDER BY report_date, process_name, agent", $params);
        $out = [];
        foreach ($rows as $r) {
            $row = [];
            foreach (self::COMBINED_COLUMNS as $label => $col) {
                $v = $r[$col] ?? null;
                if ($col === 'report_date' && $v) $v = substr((string) $v, 0, 10);
                $row[$label] = $v;
            }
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

        // The export builds one column per score, so it needs an object, not JSON text.
        $audits = DB::query($q1, $p1);
        foreach ($audits as &$row) $row['scores'] = json_decode((string) ($row['scores'] ?? ''), true) ?: new \stdClass();
        unset($row);

        return [
            'qualityAudits' => $audits,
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

    /* ResMed calls whose note category contradicts the call direction and that
       nobody has corrected yet (same rule as
       resmed_tag_correction_notification_email.json). */
    private static function resmedFlaggedTags(?string $from, ?string $to): array
    {
        $params = [];
        $sql = "SELECT cd.txn_id, cd.call_date, cd.start_time, cd.call_type, cd.received_by,
                       SUBSTRING_INDEX(cd.note, ',', 1) AS category, cd.recording_url
                FROM call_disposition cd
                LEFT JOIN call_tag_corrections ctc ON ctc.txn_id = cd.txn_id
                WHERE cd.service_id = 1702 AND ctc.txn_id IS NULL
                  AND ((cd.call_type = 'OUTBOUND' AND SUBSTRING_INDEX(cd.note, ',', 1) IN
                        ('Sales Lead','Service Query','Rewards & Registration','Non Customer Query','Other Inbound','Handled by Sales Team'))
                    OR (cd.call_type = 'INBOUND' AND cd.note LIKE 'OB -%'))";
        $sql .= self::dateFilterSql('cd.call_date', $from, $to, $params);
        return DB::query($sql . ' ORDER BY cd.call_date DESC, cd.start_time DESC', $params);
    }

    /* Saves one tracker-form.html submission. Throws InvalidArgumentException
       (HTTP 400) on bad input so the form shows an error, not a false success. */
    private static function submitTrackerForm(array $b, string $method): array
    {
        if ($method !== 'POST') throw new \InvalidArgumentException('POST required');
        $str = static function (string $key) use ($b): ?string {
            $v = $b[$key] ?? null;
            return is_scalar($v) && trim((string) $v) !== '' ? trim((string) $v) : null;
        };
        $need = static function (string $key, string $label) use ($str): string {
            return $str($key) ?? throw new \InvalidArgumentException("$label is required");
        };

        $type = $need('trackerType', 'Tracker Type');
        $process = $need('processName', 'Process Name');
        $sid = array_search($process, self::processNameMap(), true);
        if ($sid === false) throw new \InvalidArgumentException("Unknown process: $process");
        $auditedBy = $need('auditedBy', 'Signed-in user');

        if ($type === 'Agent Name Mapping') {
            self::saveOndcMappings(is_array($b['mappings'] ?? null) ? $b['mappings'] : [], $auditedBy);
            return ['ok' => true, 'tracker_type' => $type];
        }
        if ($type === 'Call Tag Correction') {
            DB::query(
                'INSERT INTO call_tag_corrections (submitted_at, service_id, txn_id, call_date, call_type, original_category, corrected_category, corrected_by, remarks)
                 VALUES (NOW(), ?, ?, ?, ?, ?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE submitted_at = NOW(), corrected_category = VALUES(corrected_category),
                   corrected_by = VALUES(corrected_by), remarks = VALUES(remarks)',
                [$sid, $need('txnId', 'Call'), $str('callDate'), $str('callType'), $str('originalCategory'),
                 $need('correctedCategory', 'Corrected Category'), $auditedBy, $str('remarks')]
            );
            return ['ok' => true, 'tracker_type' => $type];
        }

        $agent = $need('agentName', 'Agent Name');
        $date = $need('date', 'Date');
        if (!self::dateParam(['d' => $date], 'd')) throw new \InvalidArgumentException('Date must be YYYY-MM-DD');

        switch ($type) {
            case 'Downtime':
                $start = $need('startTime', 'Start Time');
                $end = $need('endTime', 'End Time');
                DB::query(
                    'INSERT INTO activity_tracker (submitted_at, service_id, type, report_date, agent_name, start_time, end_time, downtime_duration_sec, reason_category, reason_detail, audited_by)
                     VALUES (NOW(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    [$sid, $type, $date, $agent, $start, $end, self::durationSec($start, $end), $str('reasonCategory'), $str('reasonDetail'), $auditedBy]
                );
                break;
            case 'Appreciation':
            case 'Escalation':
                DB::query(
                    'INSERT INTO activity_tracker (submitted_at, service_id, type, report_date, agent_name, contact_number, recording_url, transaction_id, received_via, audited_by, appreciation_received_from, escalation_received_from, remarks, count, subject)
                     VALUES (NOW(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    [$sid, $type, $date, $agent, $str('contactNumber'), $str('recordingUrl'), $str('transactionId'), $str('receivedVia'), $auditedBy,
                     $str('appreciationReceivedFrom'), $str('escalationReceivedFrom'), $str('remarks'), max(1, (int) $str('count')), $str('subject')]
                );
                break;
            case 'Quality':
                $scores = is_array($b['scores'] ?? null) ? $b['scores'] : [];
                $fatal = strcasecmp((string) $str('fatalError'), 'Yes') === 0;
                [$overall, $percentage] = self::qualityScore($scores, $str('hangupBy'), $fatal);
                DB::query(
                    'INSERT INTO quality_audit (submitted_at, service_id, agent_name, date_of_call, date_of_audit, audited_by, recording_url, type_of_call, call_regarding, hangup_by, fatal_error, overall_score, percentage, areas_of_improvement, training_requirement, remarks, scores, transaction_id, mail_received_from, complaint_number)
                     VALUES (NOW(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    [$sid, $agent, $date, $need('dateOfAudit', 'Date of Audit'), $auditedBy, $str('recordingUrl'), $str('typeOfCall'), $str('callRegarding'),
                     $str('hangupBy'), $fatal ? 'Yes' : 'No', $overall, $percentage, $str('areasOfImprovement'), $str('trainingRequirement'), $str('remarks'),
                     json_encode($scores ?: new \stdClass(), JSON_UNESCAPED_UNICODE), $str('transactionId'), $str('mailReceivedFrom'), $str('complaintNumber')]
                );
                break;
            case 'Training':
                $start = $need('startTime', 'Start Time');
                $end = $need('endTime', 'End Time');
                DB::query(
                    'INSERT INTO training_tracker (submitted_at, service_id, training_date, agent_name, type_of_training, start_time, end_time, duration_sec, description, audited_by)
                     VALUES (NOW(), ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    [$sid, $date, $agent, $str('typeOfTraining'), $start, $end, self::durationSec($start, $end), $str('description'), $auditedBy]
                );
                break;
            case 'Conversion':
                DB::query(
                    'INSERT INTO resmed_conversion (submitted_at, service_id, payment_date, closure_type, mobile_no, email, agent_name, audited_by)
                     VALUES (NOW(), ?, ?, ?, ?, ?, ?, ?)',
                    [$sid, $date, $need('closureType', 'Closure Type'), $str('conversionMobile'), $str('conversionEmail'), $agent, $auditedBy]
                );
                break;
            case 'Email Productivity':
                DB::query(
                    'INSERT INTO email_tagged_daily (service_id, report_date, agent_name, email_count) VALUES (?, ?, ?, ?)
                     ON DUPLICATE KEY UPDATE email_count = VALUES(email_count)',
                    [$sid, $date, $agent, (int) $need('emailCount', 'Emails Sent')]
                );
                break;
            default:
                throw new \InvalidArgumentException('Unknown Tracker Type: ' . $type);
        }
        return ['ok' => true, 'tracker_type' => $type];
    }

    private static function saveOndcMappings(array $mappings, string $submittedBy): void
    {
        if (!$mappings) throw new \InvalidArgumentException('No agent name changes to save');
        foreach ($mappings as $m) {
            $from = trim((string) ($m['sparktgAgentName'] ?? ''));
            $to = trim((string) ($m['salesforceAgentName'] ?? ''));
            if ($from === '' || $to === '') throw new \InvalidArgumentException('Both agent names are required');
            if (DB::query('SELECT id FROM ondc_agent_name_mapping WHERE sparktg_agent_name = ? LIMIT 1', [$from])) {
                DB::query('UPDATE ondc_agent_name_mapping SET salesforce_agent_name = ?, submitted_by = ? WHERE sparktg_agent_name = ?', [$to, $submittedBy, $from]);
            } else {
                DB::query('INSERT INTO ondc_agent_name_mapping (sparktg_agent_name, salesforce_agent_name, submitted_by) VALUES (?, ?, ?)', [$from, $to, $submittedBy]);
            }
        }
    }

    private static function durationSec(string $start, string $end): int
    {
        $sec = strtotime("1970-01-01 $end UTC") - strtotime("1970-01-01 $start UTC");
        return $sec < 0 ? $sec + 86400 : $sec; // ran past midnight
    }

    /* Mirrors computeQualityScore() in tracker-form.html: numeric scores out of
       10, plus 10 when the customer hung up and 0 when the agent did. */
    private static function qualityScore(array $scores, ?string $hangupBy, bool $fatal): array
    {
        if ($fatal) return [0, 0];
        unset($scores['First Response Time']); // free text, not a score
        $values = array_map('floatval', array_filter($scores, 'is_numeric'));
        if ($hangupBy !== null) $values[] = strcasecmp($hangupBy, 'Agent') === 0 ? 0 : 10;
        if (!$values) return [null, null];
        $sum = array_sum($values);
        return [$sum, round($sum / (count($values) * 10), 4)];
    }

    /* ── Tracker insight feeds ──
       Rebuilt from the data and checked row by row against the live n8n
       webhooks (Sep, Nov and Dec 2026). */

    private static function metricRow(string $type, ?string $process, ?string $agent, $value, $cnt = null, $score = null, $category = null): array
    {
        return [
            'metric_type' => $type,
            'process_name' => $process,
            'agent_name' => $agent,
            'category' => $category,
            'score' => $score,
            'value' => $value,
            'cnt' => $cnt,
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

    private static function metricRows(string $type, string $sql, array $params): array
    {
        $out = [];
        foreach (DB::query($sql, $params) as $r) {
            $out[] = self::metricRow($type, $r['process_name'], $r['agent_name'] ?? null, $r['value'], $r['cnt'] ?? null, $r['score'] ?? null, $r['category'] ?? null);
        }
        return $out;
    }

    /* SparkTG login status codes. Matched by code because names were cut to 20
       characters until early Sep 2026 ("Audit / Quality Feed"). */
    private const TRAINING_STATUS = [
        5 => 'Training', 9 => 'ACW', 11 => 'Quality Feedback', 12 => 'TL Feedback', 16 => 'Process Training', 17 => 'Process Huddle', 18 => 'Discussion / Meeting / Guidance',
        19 => 'Operational / CRM Work', 20 => 'Audit / Quality Feedback', 21 => 'HR / Admin', 22 => 'Office Activity',
        23 => 'Soft Skill Session', 29 => 'Worked in other process',
    ];
    private const DOWNTIME_STATUS = [
        24 => 'Application / Portal Issue', 25 => 'Calling / Telephony Issue', 26 => 'System / Network Connectivity Issue',
        27 => 'Power / Electricity Issue', 28 => 'External / Other',
    ];

    /* Sums form entries plus login-status time per process, agent and category. */
    private static function formAndStatusRows(string $type, string $formSql, string $dateCol, array $statuses, string $p, ?string $from, ?string $to, string $statusFilter = ''): array
    {
        $params = [];
        $formSql .= self::processFilterSql('f', $p, $params) . self::dateFilterSql($dateCol, $from, $to, $params);
        $rows = DB::query($formSql, $params);
        $params = [];
        $sql = 'SELECT d.process_name, e.agent_name, e.status_code, SUM(e.duration_sec) AS value, COUNT(*) AS cnt
                FROM login_events e JOIN dim_process d ON d.service_id = e.service_id
                WHERE e.status_code IN (' . implode(',', array_keys($statuses)) . ")
                  AND e.status NOT LIKE 'Break %'" . $statusFilter;
        $sql .= self::processFilterSql('e', $p, $params) . self::dateFilterSql('e.event_date', $from, $to, $params);
        foreach (DB::query($sql . ' GROUP BY d.process_name, e.agent_name, e.status_code', $params) as $r) {
            $rows[] = ['category' => $statuses[(int) $r['status_code']]] + $r;
        }
        $agg = [];
        foreach ($rows as $r) {
            $agent = trim((string) $r['agent_name']);
            $k = $r['process_name'] . '|' . $agent . '|' . $r['category'];
            $agg[$k] ??= self::metricRow($type, $r['process_name'], $agent, 0, 0, null, $r['category']);
            $agg[$k]['value'] += (int) $r['value'];
            $agg[$k]['cnt'] += (int) $r['cnt'];
        }
        return array_values($agg);
    }

    private static function trackerTraining(string $p, ?string $from, ?string $to): array
    {
        return self::formAndStatusRows('training',
            'SELECT d.process_name, f.agent_name, f.type_of_training AS category, f.duration_sec AS value, 1 AS cnt
             FROM training_tracker f JOIN dim_process d ON d.service_id = f.service_id WHERE 1=1',
            'f.training_date', self::TRAINING_STATUS, $p, $from, $to,
            // Until mid Aug 2026 the same sessions were also entered in the form.
            " AND NOT EXISTS (SELECT 1 FROM training_tracker t WHERE t.service_id = e.service_id AND t.training_date = e.event_date
                AND t.agent_name COLLATE utf8mb4_unicode_ci = e.agent_name COLLATE utf8mb4_unicode_ci AND t.duration_sec = e.duration_sec)");
    }

    /* score is a 0-1 fraction; audits count towards the day they were audited. */
    private static function trackerQuality(string $p, ?string $from, ?string $to): array
    {
        $params = [];
        $category = "CASE WHEN q.type_of_call REGEXP '^(Inbound|Outbound|IB|OB)' THEN 'Call'
                          WHEN q.type_of_call = 'Chat' THEN 'Chat'
                          WHEN q.type_of_call IN ('Email','Closed','Logged','Reminder','Update') THEN 'Email'
                          ELSE 'Other' END";
        $sql = "SELECT d.process_name, TRIM(q.agent_name) AS agent_name, $category AS category,
                       AVG(q.percentage) AS score, SUM(q.overall_score) AS value, COUNT(*) AS cnt
                FROM quality_audit q JOIN dim_process d ON d.service_id = q.service_id WHERE 1=1";
        $sql .= self::processFilterSql('q', $p, $params);
        $sql .= self::dateFilterSql('q.date_of_audit', $from, $to, $params);
        return self::metricRows('quality', $sql . " GROUP BY d.process_name, TRIM(q.agent_name), $category", $params);
    }

    private static function trackerDowntime(string $p, ?string $from, ?string $to): array
    {
        return self::formAndStatusRows('downtime',
            "SELECT d.process_name, f.agent_name, f.reason_category AS category, f.downtime_duration_sec AS value, 1 AS cnt
             FROM activity_tracker f JOIN dim_process d ON d.service_id = f.service_id WHERE f.type = 'Downtime'",
            'f.report_date', self::DOWNTIME_STATUS, $p, $from, $to);
    }

    private static function trackerConversion(string $p, ?string $from, ?string $to): array
    {
        $params = [];
        $sql = 'SELECT d.process_name, c.agent_name, c.closure_type AS category, COUNT(*) AS value, COUNT(*) AS cnt
                FROM resmed_conversion c JOIN dim_process d ON d.service_id = c.service_id WHERE 1=1';
        $sql .= self::processFilterSql('c', $p, $params);
        $sql .= self::dateFilterSql('c.payment_date', $from, $to, $params);
        return self::metricRows('conversion', $sql . ' GROUP BY d.process_name, c.agent_name, c.closure_type', $params);
    }

    /* value = answered, cnt = dialled, per note category. */
    private static function trackerObActivity(string $p, ?string $from, ?string $to): array
    {
        $agg = [];
        foreach (self::notedCalls($p, $from, $to, "c.call_type = 'OUTBOUND'") as $r) {
            $k = $r['process_name'] . '|' . $r['agent'] . '|' . $r['category'];
            $agg[$k] ??= self::metricRow('ob_activity', $r['process_name'], $r['agent'], 0, 0, null, $r['category']);
            $agg[$k]['value'] += (int) $r['answered'];
            $agg[$k]['cnt'] += (int) $r['n'];
        }
        return array_values($agg);
    }

    /* Calls grouped by the first part of their note, with the SIP resolved to an
       agent. Calls on numbers that are not an agent's SIP are left out. */
    private static function notedCalls(string $p, ?string $from, ?string $to, string $where, string $noteCol = "SUBSTRING_INDEX(c.note, ',', 1)"): array
    {
        $params = [];
        $sql = "SELECT c.service_id, d.process_name, c.agent_number, c.call_date, $noteCol AS category,
                       COUNT(*) AS n, SUM(c.disposition = 'Answer') AS answered
                FROM call_disposition c JOIN dim_process d ON d.service_id = c.service_id
                WHERE c.note IS NOT NULL AND c.note <> '' AND $where";
        $sql .= self::processFilterSql('c', $p, $params);
        $sql .= self::dateFilterSql('c.call_date', $from, $to, $params);
        $sql .= ' GROUP BY c.service_id, d.process_name, c.agent_number, c.call_date, category';
        $out = [];
        $names = self::sipNames($from, $to);
        foreach (DB::query($sql, $params) as $r) {
            $sid = $r['service_id'];
            $date = substr((string) $r['call_date'], 0, 10);
            $r['agent'] = $names["$sid|$date|{$r['agent_number']}"] ?? null;
            if ($r['agent'] !== null) $out[] = $r;
        }
        return $out;
    }

    /* service|date|SIP -> agent. Per day, because SIPs get handed over. */
    private static function sipNames(?string $from, ?string $to): array
    {
        $params = [];
        $names = [];
        $sql = 'SELECT service_id, report_date, agent_sip, agent_name FROM daywise_summary WHERE 1=1' . self::dateFilterSql('report_date', $from, $to, $params);
        foreach (DB::query($sql, $params) as $r) {
            $names[$r['service_id'] . '|' . substr((string) $r['report_date'], 0, 10) . '|' . $r['agent_sip']] = $r['agent_name'];
        }
        return $names;
    }

    /* score carries the hour of day. */
    private static function trackerHourly(string $p, ?string $from, ?string $to): array
    {
        $params = [];
        $sql = "SELECT d.process_name, c.disposition AS category, HOUR(c.start_time) AS score, COUNT(*) AS value
                FROM call_disposition c JOIN dim_process d ON d.service_id = c.service_id
                WHERE c.call_type = 'INBOUND' AND c.disposition <> 'Answer'";
        $sql .= self::processFilterSql('c', $p, $params);
        $sql .= self::dateFilterSql('c.call_date', $from, $to, $params);
        return self::metricRows('hourly_missed', $sql . ' GROUP BY d.process_name, c.disposition, HOUR(c.start_time)', $params);
    }

    private static function trackerFreshCalls(string $p, ?string $from, ?string $to): array
    {
        $agg = [];
        foreach (self::notedCalls($p, $from, $to, "c.note LIKE '%Fresh%'") as $r) {
            $cat = stripos($r['category'], 'OB on missed') === 0 ? 'Call Back on Missed' : 'Fresh Inbound';
            $k = $r['process_name'] . '|' . $r['agent'] . '|' . $cat;
            $agg[$k] ??= self::metricRow('fresh_calls_cdr', $r['process_name'], $r['agent'], 0, null, null, $cat);
            $agg[$k]['value'] += (int) $r['n'];
        }
        $params = [];
        $sql = 'SELECT d.process_name, m.agent_name, SUM(m.inbound_cases) AS fresh, SUM(m.outbound_cases) AS callback
                FROM crm_daily_summary m JOIN dim_process d ON d.service_id = m.service_id WHERE 1=1';
        $sql .= self::processFilterSql('m', $p, $params);
        $sql .= self::dateFilterSql('m.report_date', $from, $to, $params);
        foreach (DB::query($sql . ' GROUP BY d.process_name, m.agent_name', $params) as $r) {
            $agg[] = self::metricRow('fresh_calls_crm', $r['process_name'], $r['agent_name'], $r['fresh'], null, null, 'Fresh Inbound');
            $agg[] = self::metricRow('fresh_calls_crm', $r['process_name'], $r['agent_name'], $r['callback'], null, null, 'Call Back on Missed');
        }
        return array_values($agg);
    }

    /* Facility only. Notes read "Case Logged,N": N cases on that call, 1 when
       there is no number, 0 for "Case Logged,More...". */
    private static function trackerStgTagging(string $p, ?string $from, ?string $to): array
    {
        $agg = [];
        foreach (self::notedCalls($p, $from, $to, "c.service_id IN (295, 338, 741) AND c.note LIKE 'Case Logged%'", "SUBSTRING_INDEX(c.note, ',', 2)") as $r) {
            $k = $r['process_name'] . '|' . $r['agent'];
            $agg[$k] ??= self::metricRow('stg_tagging', $r['process_name'], $r['agent'], 0, 0);
            $parts = explode(',', $r['category'], 2);
            $agg[$k]['value'] += (isset($parts[1]) ? (int) trim($parts[1]) : 1) * (int) $r['n'];
            $agg[$k]['cnt'] += (int) $r['n'];
        }
        return array_values($agg);
    }

    /* PSRI Leads / No Show come from the staging tables; OB Followups moved into
       the CRM's prospect_activity_log in Dec 2026 (same rules as Build Query G1
       in psri_daily_report_email.json). */
    private static function trackerPsriObDetail(?string $from, ?string $to): array
    {
        $specs = [
            ['Leads', 'psri_leads_by_agent', ['Total' => 'total_count', 'Connected' => 'connected_count', 'Booked+Visited' => 'booked_visited_count']],
            ['No Show', 'psri_no_show_by_agent', ['Total' => 'total_count', 'Connected' => 'connected_count',
                'Already Visited' => 'already_visited_count', 'Rescheduled' => 'rescheduled_count']],
        ];
        $out = [];
        foreach ($specs as [$source, $table, $metrics]) {
            $params = [];
            $cols = implode(', ', array_map(fn($c) => "SUM($c) AS $c", $metrics));
            $sql = "SELECT agent_name, $cols FROM `$table` WHERE 1=1" . self::dateFilterSql('report_date', $from, $to, $params);
            foreach (DB::query($sql . ' GROUP BY agent_name', $params) as $r) {
                foreach ($metrics as $label => $col) $out[] = ['source' => $source, 'metric_type' => $label, 'agent_name' => $r['agent_name'], 'value' => $r[$col]];
            }
        }
        $params = [];
        $sql = "SELECT agent_name,
                  CASE WHEN action = 'call_attempt' THEN 'Total'
                       WHEN action = 'status_change' AND field_changed = 'call_status' AND new_value = 'Connected' THEN 'Connected'
                       WHEN action = 'status_change' AND field_changed = 'lead_status'
                            AND new_value IN ('Appointment Booked','Already Visited in our Hospital') THEN 'Booked+Already Visited' END AS metric_type,
                  COUNT(*) AS value
                FROM psri.prospect_activity_log WHERE 1=1" . self::dateFilterSql('DATE(created)', $from, $to, $params);
        foreach (DB::query($sql . ' GROUP BY 1, 2 HAVING metric_type IS NOT NULL', $params) as $r) $out[] = ['source' => 'OB Followups'] + $r;
        return $out;
    }

    private static function trackerEmailProductivity(string $p, ?string $from, ?string $to): array
    {
        $params = [];
        // MySQL groups names case-insensitively, merging "sachin yadav" and "Sachin Yadav".
        $sql = "SELECT d.process_name, MIN(e.agent_name) AS agent_name, SUM(e.email_count) AS value, COUNT(*) AS cnt
                FROM email_tagged_daily e JOIN dim_process d ON d.service_id = e.service_id WHERE e.agent_name <> 'Testing'";
        $sql .= self::processFilterSql('e', $p, $params);
        $sql .= self::dateFilterSql('e.report_date', $from, $to, $params);
        return self::metricRows('email_productivity', $sql . ' GROUP BY d.process_name, e.agent_name', $params);
    }

    /* Same rules as tracker_appreciation_escalation_webhook.json. */
    private static function trackerAppreciationEscalation(string $p, ?string $from, ?string $to): array
    {
        $params = [];
        $agent = "CASE WHEN a.service_id = 1702 AND TRIM(a.agent_name) IN ('Admin','Sagarika') THEN 'Sagarika Bose'
                       WHEN a.service_id = 1702 AND TRIM(a.agent_name) = 'Gulshan' THEN 'Gulshan Khan'
                       WHEN a.service_id = 1702 AND TRIM(a.agent_name) = 'Avijit' THEN 'Avijit Dey'
                       ELSE TRIM(a.agent_name) END";
        $sql = "SELECT a.type, d.process_name, $agent AS agent_name, SUM(COALESCE(a.count, 1)) AS value, COUNT(*) AS cnt
                FROM activity_tracker a JOIN dim_process d ON d.service_id = a.service_id
                WHERE (a.type = 'Escalation' OR (a.type = 'Appreciation' AND (a.final_status IS NULL OR a.final_status <> 'No')))";
        $sql .= self::processFilterSql('a', $p, $params);
        $sql .= self::dateFilterSql('a.report_date', $from, $to, $params);
        $out = [];
        foreach (DB::query($sql . " GROUP BY a.type, d.process_name, $agent", $params) as $r) {
            $out[] = self::metricRow(strtolower($r['type']), $r['process_name'], $r['agent_name'], $r['value'], $r['cnt']);
        }
        return $out;
    }

    /* psri.cases.created is already IST; live n8n dropped its +330 minute shift
       between 24 and 29 Dec 2026. */
    private static function trackerPsriAppointments(string $p, ?string $from, ?string $to): array
    {
        $params = [];
        $sql = "SELECT COALESCE(u.name, c.assigned_to) AS agent_name,
                       SUM(c.is_appointment = 1 AND c.appointment_status <> '' AND c.status <> 'Incomplete') AS appointments,
                       SUM(c.type_of_call = 'Inbound' AND c.status <> 'Incomplete') AS crm_cases,
                       SUM(c.status = 'Incomplete') AS incomplete
                FROM psri.cases c LEFT JOIN psri.users u ON u.user_id = c.assigned_to
                WHERE c.channel <> 'Web'" . self::dateFilterSql('DATE(c.created)', $from, $to, $params);
        $rows = DB::query($sql . ' GROUP BY COALESCE(u.name, c.assigned_to)', $params);
        $out = [];
        foreach (['psri_appointments' => 'appointments', 'psri_crm_cases' => 'crm_cases', 'psri_incomplete_cases' => 'incomplete'] as $type => $col) {
            foreach ($rows as $r) $out[] = self::metricRow($type, 'PSRI', $r['agent_name'], (int) $r[$col]);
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
            // n8n's VMM feed only lists days with activity it reports on.
            if ($process === 'VMM' && !((int) $r['case_logged_email'] + (int) $r['resolved_cases'] + (int) $r['case_update'] + (int) $r['reminder'])) continue;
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
