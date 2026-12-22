<?php
namespace WF;

class Workflow
{
    public array $raw;
    public string $name;
    public array $nodes = [];
    public array $connections = [];
    public string $file;

    public static function loadFromFile(string $file): self
    {
        $json = json_decode(file_get_contents($file), true);
        if (!is_array($json)) throw new \RuntimeException("Invalid workflow JSON: $file");
        $w = new self();
        $w->raw = $json;
        $w->file = $file;
        $w->name = $json['name'] ?? basename($file, '.json');
        $w->nodes = $json['nodes'] ?? [];
        $w->connections = $json['connections'] ?? [];
        return $w;
    }

    public static function listWorkflows(string $dir): array
    {
        $out = [];
        foreach (glob(rtrim($dir, '/\\') . '/*.json') as $file) {
            $json = json_decode(file_get_contents($file), true);
            if (!is_array($json) || !isset($json['nodes'])) continue;
            $webhooks = [];
            foreach (($json['nodes'] ?? []) as $n) {
                if (($n['type'] ?? '') === 'n8n-nodes-base.webhook') {
                    $webhooks[] = [
                        'path' => $n['parameters']['path'] ?? null,
                        'method' => $n['parameters']['httpMethod'] ?? 'GET',
                        'name' => $n['name'] ?? '',
                    ];
                }
            }
            $out[] = [
                'file' => basename($file),
                'name' => $json['name'] ?? basename($file, '.json'),
                'active' => $json['active'] ?? null,
                'webhooks' => $webhooks,
                'nodeCount' => count($json['nodes'] ?? []),
            ];
        }
        usort($out, fn($a,$b)=>strcmp($a['name'],$b['name']));
        return $out;
    }

    public function getNodeByName(string $name): ?array
    {
        foreach ($this->nodes as $n) if (($n['name'] ?? '') === $name) return $n;
        return null;
    }

    public function getNodeById(string $id): ?array
    {
        foreach ($this->nodes as $n) if (($n['id'] ?? '') === $id) return $n;
        return null;
    }

    public function getWebhookNode(string $path, string $method = 'GET'): ?array
    {
        foreach ($this->nodes as $n) {
            if (($n['type'] ?? '') !== 'n8n-nodes-base.webhook') continue;
            $p = $n['parameters']['path'] ?? '';
            $m = strtoupper($n['parameters']['httpMethod'] ?? 'GET');
            if ($p === $path && $m === strtoupper($method)) return $n;
        }
        return null;
    }

    public function getDownstream(string $nodeName, string $output = 'main', int $index = 0): array
    {
        $c = $this->connections[$nodeName][$output][$index] ?? [];
        return $c; // list of {node,type,index}
    }

    /** Convert n8n workflow to React Flow nodes/edges for UI. */
    public function toReactFlow(): array
    {
        $nodes = [];
        foreach ($this->nodes as $n) {
            $pos = $n['position'] ?? [0,0];
            $nodes[] = [
                'id' => $n['name'],
                'type' => 'n8nNode',
                'position' => ['x' => $pos[0] ?? 0, 'y' => $pos[1] ?? 0],
                'data' => [
                    'label' => $n['name'],
                    'nodeType' => $n['type'] ?? '',
                    'parameters' => $n['parameters'] ?? new \stdClass(),
                    'disabled' => $n['disabled'] ?? false,
                    'notes' => $n['notes'] ?? '',
                ],
            ];
        }
        $edges = [];
        $i = 0;
        foreach ($this->connections as $from => $outputs) {
            foreach (($outputs['main'] ?? []) as $outIndex => $conns) {
                foreach ($conns as $conn) {
                    $to = $conn['node'] ?? null;
                    if (!$to) continue;
                    $edges[] = [
                        'id' => 'e' . ($i++),
                        'source' => $from,
                        'target' => $to,
                        'sourceHandle' => 'main-' . $outIndex,
                        'targetHandle' => 'main-' . ($conn['index'] ?? 0),
                        'animated' => false,
                        'label' => $outIndex > 0 ? (string)$outIndex : '',
                    ];
                }
            }
        }
        return ['nodes' => $nodes, 'edges' => $edges, 'name' => $this->name, 'file' => basename($this->file)];
    }
}
