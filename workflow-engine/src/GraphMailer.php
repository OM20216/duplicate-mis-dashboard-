<?php
namespace WF;

/* Microsoft Graph Mail.Send delivery for local workflow mail nodes.
   Supports two OAuth modes:
     1) Application (client credentials): graph.client_secret + graph.sender,
        requires Application permission Mail.Send with admin consent.
     2) Delegated (auth code + PKCE / refresh token): graph.refresh_token
        (or storage/graph_token.json from tools/graph-auth.php), requires
        Delegated permission Mail.Send (and offline_access).
   Tokens are cached in gitignored workflow-engine/storage/graph_token.json. */
class GraphMailer
{
    private const GRAPH = 'https://graph.microsoft.com/v1.0';

    public static function configured(array $cfg): bool
    {
        $g = $cfg['graph'] ?? [];
        if (empty($g['client_id']) || empty($g['tenant_id']) || empty($g['sender'])) return false;
        return !empty($g['client_secret']) || !empty($g['refresh_token']) || is_file(self::tokenFile($g));
    }

    /**
     * @param list<array{filename:string,data:string,contentType?:string}> $attachments
     */
    public static function send(array $cfg, string $to, string $subject, string $html, array $attachments = []): void
    {
        $g = $cfg['graph'];
        $token = self::accessToken($g);
        $recipients = [];
        foreach (array_filter(array_map('trim', explode(',', $to))) as $addr) {
            if (!preg_match('/^[^\s<>]+@[^\s<>]+$/', $addr)) {
                throw new \RuntimeException("Invalid recipient address: $addr");
            }
            $recipients[] = ['emailAddress' => ['address' => $addr]];
        }
        $message = [
            'subject' => $subject,
            'body' => ['contentType' => 'HTML', 'content' => $html],
            'toRecipients' => $recipients,
        ];
        $size = 0;
        foreach ($attachments as $a) {
            $data = (string) ($a['data'] ?? '');
            $size += strlen($data);
            $message['attachments'][] = [
                '@odata.type' => '#microsoft.graph.fileAttachment',
                'name' => basename((string) ($a['filename'] ?? 'attachment')),
                'contentType' => (string) ($a['contentType'] ?? 'application/octet-stream'),
                'contentBytes' => base64_encode($data),
            ];
        }
        if ($size > 3 * 1024 * 1024) {
            throw new \RuntimeException('Graph sendMail attachments exceed the 3 MB limit');
        }

        $url = self::GRAPH . '/users/' . rawurlencode($g['sender']) . '/sendMail';
        $body = json_encode(['message' => $message, 'saveToSentItems' => true], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $res = self::http($url, 'POST', $body, [
            'Authorization: Bearer ' . $token,
            'Content-Type: application/json',
        ]);
        if ($res['code'] < 200 || $res['code'] >= 300) {
            throw new \RuntimeException('Graph sendMail failed (HTTP ' . $res['code'] . '): ' . substr($res['body'], 0, 600));
        }
    }

    public static function accessToken(array $g): string
    {
        $cached = self::readToken($g);
        if (!empty($cached['access_token']) && ($cached['expires_at'] ?? 0) > time() + 60) {
            return $cached['access_token'];
        }
        $tokenUrl = 'https://login.microsoftonline.com/' . rawurlencode($g['tenant_id']) . '/oauth2/v2.0/token';

        if (!empty($g['client_secret'])) {
            $resp = self::http($tokenUrl, 'POST', http_build_query([
                'client_id' => $g['client_id'],
                'client_secret' => $g['client_secret'],
                'scope' => 'https://graph.microsoft.com/.default',
                'grant_type' => 'client_credentials',
            ]), ['Content-Type: application/x-www-form-urlencoded']);
            $data = json_decode($resp['body'], true);
            if ($resp['code'] !== 200 || empty($data['access_token'])) {
                throw new \RuntimeException('Graph client_credentials failed (HTTP ' . $resp['code'] . '): ' . substr($resp['body'], 0, 600));
            }
            $cached['access_token'] = $data['access_token'];
            $cached['expires_at'] = time() + (int) ($data['expires_in'] ?? 3600);
            self::writeToken($g, $cached);
            return $cached['access_token'];
        }

        $refresh = $g['refresh_token'] ?? ($cached['refresh_token'] ?? '');
        if ($refresh === '') {
            throw new \RuntimeException('Graph OAuth not authorized yet; run tools/graph-auth.php first');
        }
        $resp = self::http($tokenUrl, 'POST', http_build_query([
            'client_id' => $g['client_id'],
            'refresh_token' => $refresh,
            'scope' => 'Mail.Send offline_access',
            'grant_type' => 'refresh_token',
        ]), ['Content-Type: application/x-www-form-urlencoded']);
        $data = json_decode($resp['body'], true);
        if ($resp['code'] !== 200 || empty($data['access_token'])) {
            throw new \RuntimeException('Graph refresh_token failed (HTTP ' . $resp['code'] . '): ' . substr($resp['body'], 0, 600));
        }
        $cached['access_token'] = $data['access_token'];
        $cached['expires_at'] = time() + (int) ($data['expires_in'] ?? 3600);
        if (!empty($data['refresh_token'])) $cached['refresh_token'] = $data['refresh_token'];
        self::writeToken($g, $cached);
        return $cached['access_token'];
    }

    /** Authorization URL for one-time delegated consent (PKCE, no client secret). */
    public static function authorizeUrl(array $g, string $redirectUri, string $codeVerifier, string $state): string
    {
        return 'https://login.microsoftonline.com/' . rawurlencode($g['tenant_id']) . '/oauth2/v2.0/authorize?' . http_build_query([
            'client_id' => $g['client_id'],
            'response_type' => 'code',
            'redirect_uri' => $redirectUri,
            'scope' => 'Mail.Send offline_access',
            'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $codeVerifier, true)), '+/', '-_'), '='),
            'code_challenge_method' => 'S256',
            'state' => $state,
            'prompt' => 'select_account',
        ]);
    }

    public static function exchangeCode(array $g, string $code, string $redirectUri, string $codeVerifier): array
    {
        $tokenUrl = 'https://login.microsoftonline.com/' . rawurlencode($g['tenant_id']) . '/oauth2/v2.0/token';
        $resp = self::http($tokenUrl, 'POST', http_build_query([
            'client_id' => $g['client_id'],
            'code' => $code,
            'redirect_uri' => $redirectUri,
            'code_verifier' => $codeVerifier,
            'grant_type' => 'authorization_code',
            'scope' => 'Mail.Send offline_access',
        ]), ['Content-Type: application/x-www-form-urlencoded']);
        $data = json_decode($resp['body'], true);
        if ($resp['code'] !== 200 || empty($data['access_token'])) {
            throw new \RuntimeException('Graph authorization_code failed (HTTP ' . $resp['code'] . '): ' . substr($resp['body'], 0, 600));
        }
        $cached = [
            'access_token' => $data['access_token'],
            'expires_at' => time() + (int) ($data['expires_in'] ?? 3600),
            'refresh_token' => $data['refresh_token'] ?? '',
        ];
        self::writeToken($g, $cached);
        return $cached;
    }

    public static function storageDir(array $g): string
    {
        if (!empty($g['storage_dir'])) return $g['storage_dir'];
        return dirname(__DIR__) . '/storage';
    }

    private static function tokenFile(array $g): string
    {
        return self::storageDir($g) . '/graph_token.json';
    }

    private static function readToken(array $g): array
    {
        $f = self::tokenFile($g);
        return is_file($f) ? (json_decode((string) file_get_contents($f), true) ?: []) : [];
    }

    private static function writeToken(array $g, array $data): void
    {
        $dir = self::storageDir($g);
        if (!is_dir($dir)) @mkdir($dir, 0700, true);
        file_put_contents(self::tokenFile($g), json_encode($data, JSON_PRETTY_PRINT), LOCK_EX);
        chmod(self::tokenFile($g), 0600);
    }

    private static function http(string $url, string $method, string $body, array $headers): array
    {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_CUSTOMREQUEST => $method,
            CURLOPT_POSTFIELDS => $body,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_TIMEOUT => 60,
        ]);
        $raw = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err = curl_error($ch);
        curl_close($ch);
        return ['code' => $code, 'body' => is_string($raw) ? $raw : ('cURL error: ' . $err)];
    }
}
