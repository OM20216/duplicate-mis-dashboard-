<?php
namespace WF;

require_once __DIR__ . '/Mailer.php';
require_once __DIR__ . '/GraphMailer.php';

class Runner
{
    public Workflow $wf;
    public array $nodeOutputs = []; // nodeName => [items]
    public array $context = [];
    private ?array $expressionItems = null; // what $input.all() sees; null = the current item only
    private array $mergeArrived = []; // mergeNodeName => [fromNodeName => true]

    public function __construct(Workflow $wf, array $context = [])
    {
        $this->wf = $wf;
        $this->context = $context;
    }

    public function runWebhook(string $path, string $method, array $request): array
    {
        $start = $this->wf->getWebhookNode($path, $method);
        if (!$start) throw new \RuntimeException("No webhook node for $method $path");
        $triggerName = $start['name'];
        $items = [[ 'json' => [
            'headers' => $request['headers'] ?? [],
            'params' => $request['params'] ?? [],
            'query' => $request['query'] ?? [],
            'body' => $request['body'] ?? null,
        ] ]];
        $this->nodeOutputs[$triggerName] = $items;
        $response = $this->executeDownstream($triggerName, $items);
        return $response ?? ['ok' => true];
    }

    public function runFromNode(string $nodeName, array $items = []): void
    {
        if (!$items) $items = [['json' => new \stdClass()]];
        $this->nodeOutputs[$nodeName] = $items;
        $this->executeDownstream($nodeName, $items);
    }

    private function getIncomingSources(string $nodeName): array
    {
        $sources = [];
        foreach ($this->wf->connections as $from => $outputs) {
            foreach (($outputs['main'] ?? []) as $conns) {
                foreach ($conns as $conn) {
                    if (($conn['node'] ?? '') === $nodeName) $sources[] = $from;
                }
            }
        }
        return array_values(array_unique($sources));
    }

    private function executeDownstream(string $nodeName, array $items): ?array
    {
        $downstreams = $this->wf->connections[$nodeName]['main'] ?? [];
        $response = null;
        foreach ($downstreams as $outIndex => $conns) {
            foreach ($conns as $conn) {
                $targetName = $conn['node'] ?? null;
                if (!$targetName) continue;
                $node = $this->wf->getNodeByName($targetName);
                if (!$node) continue;
                if (!empty($node['disabled'])) continue;

                $type = $node['type'] ?? '';
                if ($type === 'n8n-nodes-base.merge') {
                    // Wait until all incoming branches have produced output.
                    $this->mergeArrived[$targetName][$nodeName] = true;
                    $sources = $this->getIncomingSources($targetName);
                    $allReady = true;
                    foreach ($sources as $s) {
                        if (!array_key_exists($s, $this->nodeOutputs)) { $allReady = false; break; }
                    }
                    if (!$allReady) {
                        continue; // will be triggered when last input arrives
                    }
                    // avoid re-running merge if already executed
                    if (array_key_exists($targetName, $this->nodeOutputs)) continue;
                }

                $out = $this->executeNode($node, $items);
                if (is_array($out) && isset($out['__response__'])) {
                    $response = $out['__response__'];
                }
                $outItems = (is_array($out) && isset($out['items'])) ? $out['items'] : (is_array($out) ? $out : []);
                $this->nodeOutputs[$targetName] = $outItems;
                $sub = $this->executeDownstream($targetName, $outItems);
                if ($sub !== null) $response = $sub;
            }
        }
        return $response;
    }

    private function executeNode(array $node, array $items): array
    {
        $type = $node['type'] ?? '';
        $name = $node['name'] ?? $type;
        $params = $node['parameters'] ?? [];
        switch ($type) {
            case 'n8n-nodes-base.webhook':
            case 'n8n-nodes-base.manualTrigger':
                return ['items' => $items];
            case 'n8n-nodes-base.code':
                return $this->runCodeNode($params['jsCode'] ?? '', $items, $name);
            case 'n8n-nodes-base.mySql':
                return $this->runMySqlNode($params, $items, $name, $node['credentials']['mySql']['name'] ?? '');
            case 'n8n-nodes-base.httpRequest':
                return $this->runHttpRequestNode($params, $items, $name);
            case 'n8n-nodes-base.merge':
                return $this->runMergeNode($node, $items);
            case 'n8n-nodes-base.respondToWebhook':
                return $this->runRespondNode($params, $items, $name);
            case 'n8n-nodes-base.scheduleTrigger':
                return ['items' => $items];
            case 'n8n-nodes-base.gmail':
            case 'n8n-nodes-base.microsoftOutlook':
                return $this->runMailNode($params, $items, $name, $type);
            default:
                throw new \RuntimeException("Unsupported node type: $type ($name)");
        }
    }

    private function runMailNode(array $params, array $items, string $name, string $type): array
    {
        // Reading mail feeds data into later nodes: passing input through
        // would save wrong numbers (e.g. zero email_tags), so stop here.
        if (($params['operation'] ?? 'send') === 'getAll') {
            throw new \RuntimeException("Node '$name' reads a mailbox, which is not connected yet");
        }
        $cfg = require __DIR__ . '/../config.php';
        $useGraph = GraphMailer::configured($cfg);
        if (!$useGraph && !Mailer::configured($cfg)) {
            // Connector node: preserve workflow but require external connector config.
            $this->context['mail_skipped'][] = "$name: mail is not configured";
            return ['items' => $items, '__warning__' => "Connector node '$name' ($type) not executed; configure connector."];
        }
        // Explicit recipient (send tool), else the test inbox from config, else the workflow's own.
        $overrideTo = (string) ($this->context['mail_to'] ?? '') ?: (string) ($cfg['mail_test_to'] ?? '');
        foreach ($items as $item) {
            $to = $overrideTo !== ''
                ? $overrideTo
                : trim((string) $this->resolveExpressions($params['sendTo'] ?? ($params['to'] ?? ''), $item, $name));
            if ($to === '' || preg_match('/FILL_IN|@example\.(com|org|net)\b/i', $to)) {
                $this->context['mail_skipped'][] = "$name: no real recipient set in the workflow";
                continue;
            }
            $subject = (string) $this->resolveExpressions($params['subject'] ?? '', $item, $name);
            $html = (string) $this->resolveExpressions($params['message'] ?? ($params['html'] ?? ''), $item, $name);
            $attachments = [];
            foreach ($item['binary'] ?? [] as $b) {
                $attachments[] = [
                    'filename' => (string) ($b['fileName'] ?? $b['filename'] ?? 'attachment'),
                    'data' => base64_decode((string) ($b['data'] ?? '')),
                    'contentType' => (string) ($b['mimeType'] ?? 'application/octet-stream'),
                ];
            }
            if ($useGraph) GraphMailer::send($cfg, $to, $subject, $html, $attachments);
            else Mailer::send($cfg['smtp'], $to, $subject, $html, $attachments);
            $this->context['mail_sent'][] = ['node' => $name, 'to' => $to, 'subject' => $subject, 'attachments' => count($attachments)];
        }
        return ['items' => $items];
    }

    private function resolveExpressions($value, array $item, string $currentNodeName)
    {
        if (is_array($value)) {
            $out = [];
            foreach ($value as $k => $v) $out[$k] = $this->resolveExpressions($v, $item, $currentNodeName);
            return $out;
        }
        if (!is_string($value)) return $value;
        // n8n expression mode: "={{ ... }}" or "{{ ... }}"
        $expr = (strlen($value) > 0 && $value[0] === '=') ? substr($value, 1) : $value;
        if (strpos($expr, '{{') === false) return $value;
        if (preg_match('/^\{\{\s*(.+)\s*\}\}$/s', $expr, $m)) {
            return $this->evalExpression($m[1], $item, $currentNodeName);
        }
        return preg_replace_callback('/\{\{\s*(.+?)\s*\}\}/s', function($m) use ($item, $currentNodeName) {
            $v = $this->evalExpression($m[1], $item, $currentNodeName);
            if (is_scalar($v) || $v === null) return (string)$v;
            return json_encode($v);
        }, $expr);
    }

    private function evalExpression(string $expr, array $item, string $currentNodeName)
    {
        // Wrapped so lists and objects come back whole instead of as n8n items.
        $code = "return [{ json: { value: (" . $expr . ") } }];";
        $res = $this->runJs($code, $this->expressionItems ?? [$item], $currentNodeName);
        return $res['items'][0]['json']['value'] ?? null;
    }

    private function runCodeNode(string $code, array $items, string $nodeName): array
    {
        $res = $this->runJs($code, $items, $nodeName);
        if (isset($res['error'])) throw new \RuntimeException("Code node '$nodeName' error: " . $res['error']);
        return ['items' => $res['items'] ?? []];
    }

    private function runJs(string $code, array $items, string $nodeName): array
    {
        $cfg = require __DIR__ . '/../config.php';
        $nodeBin = $cfg['node_bin'] ?? 'node';
        $runner = __DIR__ . '/node_runner.js';
        $payload = json_encode([
            'code' => $code,
            'items' => array_values($items),
            'nodeOutputs' => $this->nodeOutputs,
            'extra' => ['currentNode' => $nodeName],
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        $descriptorspec = [0 => ['pipe','r'], 1 => ['pipe','w'], 2 => ['pipe','w']];
        $proc = proc_open([$nodeBin, $runner], $descriptorspec, $pipes, dirname($this->wf->file),
            // Workflow code derives day boundaries from the process timezone.
            // UTC gives whole calendar days whatever the host is set to.
            ['TZ' => 'UTC'] + getenv());
        if (!is_resource($proc)) throw new \RuntimeException('Failed to start node for code execution');
        fwrite($pipes[0], $payload);
        fclose($pipes[0]);
        $stdout = stream_get_contents($pipes[1]); fclose($pipes[1]);
        $stderr = stream_get_contents($pipes[2]); fclose($pipes[2]);
        $exit = proc_close($proc);
        $decoded = json_decode($stdout, true);
        if (!is_array($decoded)) {
            throw new \RuntimeException("Code node '$nodeName' produced invalid output (exit $exit): " . substr($stdout . ' ' . $stderr, 0, 1000));
        }
        if ($exit !== 0 && isset($decoded['error'])) {
            return $decoded;
        }
        return $decoded;
    }

    private function runMySqlNode(array $params, array $items, string $nodeName, string $credential = ''): array
    {
        $cfg = require __DIR__ . '/../config.php';
        $database = $cfg['credential_databases'][$credential] ?? null;
        $operation = $params['operation'] ?? 'executeQuery';
        $items = $items ?: [['json' => new \stdClass()]];
        $allRows = [];
        foreach ($items as $item) {
            $query = $this->resolveExpressions($params['query'] ?? '', $item, $nodeName);
            if (!is_string($query)) $query = strval($query);
            $query = trim($query);
            if ($query === '') continue;
            // DB::query() returns row arrays for result sets (including SELECTs
            // preceded by -- comments or WITH clauses) and ['affected' => n] for
            // statements without a result set. n8n's MySQL node emits one item
            // per row, so never pack a whole result set into a single item.
            $res = DB::query($query, [], $database);
            if (is_array($res) && isset($res['affected'])) {
                $allRows[] = ['json' => $res];
            } else {
                foreach ((array)$res as $r) $allRows[] = ['json' => $r];
            }
        }
        return ['items' => $allRows ?: [['json' => ['ok' => true]]]];
    }

    private function runHttpRequestNode(array $params, array $items, string $nodeName): array
    {
        $items = $items ?: [['json' => new \stdClass()]];
        $results = [];
        foreach ($items as $item) {
            $url = $this->resolveExpressions($params['url'] ?? '', $item, $nodeName);
            $method = strtoupper($params['method'] ?? 'GET');
            $headers = [];
            $hdrs = $params['headerParameters']['parameters'] ?? [];
            foreach ($hdrs as $h) {
                $headers[] = ($h['name'] ?? '') . ': ' . $this->resolveExpressions($h['value'] ?? '', $item, $nodeName);
            }
            $ch = curl_init($url);
            curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
            curl_setopt($ch, CURLOPT_CUSTOMREQUEST, $method);
            curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);
            curl_setopt($ch, CURLOPT_TIMEOUT, 120);
            if ($headers) curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
            $sendBody = $params['sendBody'] ?? false;
            if ($sendBody) {
                $body = $this->resolveExpressions($params['body'] ?? $params['jsonBody'] ?? '', $item, $nodeName);
                if (is_array($body)) $body = json_encode($body);
                curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
            }
            $body = curl_exec($ch);
            $err = curl_error($ch);
            $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
            curl_close($ch);
            if ($body === false) throw new \RuntimeException("HTTP node '$nodeName' failed: $err");
            $json = json_decode($body, true);
            $results[] = ['json' => is_array($json) ? $json : ['data' => $body, 'status' => $status]];
        }
        return ['items' => $results];
    }

    private function runMergeNode(array $node, array $items): array
    {
        $name = $node['name'];
        $all = [];
        foreach ($this->wf->connections as $from => $outputs) {
            foreach (($outputs['main'] ?? []) as $conns) {
                foreach ($conns as $conn) {
                    if (($conn['node'] ?? '') === $name) {
                        foreach (($this->nodeOutputs[$from] ?? []) as $it) $all[] = $it;
                    }
                }
            }
        }
        if (!$all) $all = $items;
        return ['items' => $all];
    }

    private function runRespondNode(array $params, array $items, string $nodeName = ''): array
    {
        $respondWith = $params['respondWith'] ?? 'firstIncomingItem';
        $body = null;
        $this->expressionItems = $items ?: null;
        if ($respondWith === 'allIncomingItems') {
            $body = array_map(fn($i) => $i['json'] ?? $i, $items);
        } elseif ($respondWith === 'json') {
            $body = isset($params['responseBody'])
                ? $this->resolveExpressions($params['responseBody'], $items[0] ?? ['json' => []], $nodeName)
                : ($items[0]['json'] ?? []);
        } else {
            $body = $items[0]['json'] ?? [];
        }
        $this->expressionItems = null;
        if (!is_array($body)) $body = ['data' => $body];
        return ['items' => $items, '__response__' => $body];
    }
}
