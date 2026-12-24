<?php
namespace WF;

/* Server-side sign-in. The browser signs in with Microsoft, posts the ID token
   to /api/session, and gets an HttpOnly session cookie once it is verified.
   Any company account may use the tracker form; dashboard data also needs an
   entry in access.php. */
class Auth
{
    private const SESSION_HOURS = 12;

    // Used by tracker-form.html: open to every signed-in company account.
    private const FORM_ENDPOINTS = [
        'unified-tracker-form', 'tracker-last-submissions', 'tracker-ondc-agent-names',
        'resmed-flagged-tags', 'resmed-send-daily-report',
    ];
    // Endpoints that always return one process, whatever ?process= says.
    private const ENDPOINT_PROCESSES = [
        'psri-attendance' => ['PSRI'],
        'tracker-psri-appointments' => ['PSRI'],
        'tracker-psri-ob-detail' => ['PSRI'],
        'tracker-hst-summary' => ['ResMed'],
        'tracker-hst-allocation-report' => ['ResMed'],
        'vmm-productivity' => ['VMM', 'Facility'],
        'infres-productivity' => ['Infres', 'Facility'],
        'nihon-productivity' => ['Nihon', 'Facility'],
    ];

    /* Local development only: `php -S` opened on this computer itself. Never
       true under PHP-FPM, so a hosted dashboard always needs a real sign-in. */
    public static function isLocalDev(): bool
    {
        $host = preg_replace('/:\d+$/', '', $_SERVER['HTTP_HOST'] ?? '');
        return PHP_SAPI === 'cli-server'
            && in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true)
            && in_array($host, ['localhost', '127.0.0.1', '[::1]'], true);
    }

    /** @return array{email:string,name:string,access:?array}|null */
    public static function user(): ?array
    {
        self::startSession(true);
        $user = $_SESSION['user'] ?? null;
        if ($user && ($user['expires'] ?? 0) < time()) $user = null;
        if (!$user && self::isLocalDev()) $user = ['email' => 'inder@openmind.in', 'name' => 'inder'];
        if (!$user) return null;
        // Looked up on every request, so removing someone takes effect at once.
        return ['email' => $user['email'], 'name' => $user['name'], 'access' => self::accessFor($user['email'])];
    }

    public static function signIn(array $body, array $cfg): array
    {
        if (self::isLocalDev() && isset($body['devUser'])) {
            $email = strtolower(trim((string) $body['devUser']));
            $user = ['email' => $email, 'name' => explode('@', $email)[0]];
        } else {
            $claims = self::verifyIdToken((string) ($body['idToken'] ?? ''), $cfg['auth']);
            $email = strtolower(trim((string) ($claims['preferred_username'] ?? '')));
            if ($email === '') throw new \RuntimeException('Token has no user name');
            $user = ['email' => $email, 'name' => (string) ($claims['name'] ?? $email)];
        }
        self::startSession(false);
        session_regenerate_id(true);
        $_SESSION['user'] = $user + ['expires' => time() + self::SESSION_HOURS * 3600];
        session_write_close();
        return $user + ['access' => self::accessFor($email)];
    }

    public static function signOut(): void
    {
        self::startSession(false);
        $_SESSION = [];
        session_destroy();
    }

    public static function mayUseWebhook(array $user, string $path, string $process): bool
    {
        if (in_array($path, self::FORM_ENDPOINTS, true)) return true;
        $access = $user['access'];
        if (!$access) return false;
        if ($access['role'] === 'admin') return true;
        $needed = self::ENDPOINT_PROCESSES[$path] ?? [$process];
        return (bool) array_intersect($needed, $access['processes'] ?? []);
    }

    public static function isAdmin(?array $user): bool
    {
        return ($user['access']['role'] ?? '') === 'admin';
    }

    public static function isScheduler(): bool
    {
        if (self::isLocalDev()) return true;
        $token = self::schedulerToken();
        return $token !== '' && hash_equals($token, (string) ($_SERVER['HTTP_X_SCHEDULER_TOKEN'] ?? ''));
    }

    /* Shared secret between tools/run-schedule.php and the web server. */
    public static function schedulerToken(): string
    {
        $file = self::storageDir() . '/scheduler_token';
        return is_file($file) ? trim((string) file_get_contents($file)) : '';
    }

    private static function accessFor(string $email): ?array
    {
        $map = require __DIR__ . '/../access.php';
        return $map[$email] ?? null;
    }

    private static function storageDir(): string
    {
        $dir = dirname(__DIR__) . '/storage';
        if (!is_dir($dir)) @mkdir($dir, 0700, true);
        return $dir;
    }

    private static function startSession(bool $readOnly): void
    {
        if (session_status() === PHP_SESSION_ACTIVE) return;
        $dir = self::storageDir() . '/sessions';
        if (!is_dir($dir)) @mkdir($dir, 0700, true);
        session_save_path($dir);
        session_name('MISSESSION');
        session_start([
            'cookie_httponly' => true,
            'cookie_samesite' => 'Lax',
            'cookie_secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off',
            'use_strict_mode' => true,
            'gc_maxlifetime' => self::SESSION_HOURS * 3600,
            'gc_probability' => 1,
            'gc_divisor' => 100,
            // Release the lock at once: a page fires ~15 requests in parallel.
            'read_and_close' => $readOnly,
        ]);
    }

    /* Validates signature, app, company tenant and expiry of a Microsoft ID token. */
    public static function verifyIdToken(string $jwt, array $auth, ?array $keys = null): array
    {
        $parts = explode('.', $jwt);
        if (count($parts) !== 3) throw new \RuntimeException('Sign-in token missing');
        $header = json_decode(self::b64($parts[0]), true);
        $claims = json_decode(self::b64($parts[1]), true);
        if (!is_array($header) || !is_array($claims) || ($header['alg'] ?? '') !== 'RS256') throw new \RuntimeException('Sign-in token not valid');

        $kid = (string) ($header['kid'] ?? '');
        $cert = self::findCert($keys ?? self::microsoftKeys($auth['tenant_id'], false), $kid);
        // Microsoft rotates keys: refetch once when the key is unknown.
        if (!$cert && $keys === null) $cert = self::findCert(self::microsoftKeys($auth['tenant_id'], true), $kid);
        if (!$cert) throw new \RuntimeException('Sign-in token signed with an unknown key');
        if (openssl_verify($parts[0] . '.' . $parts[1], self::b64($parts[2]), $cert, OPENSSL_ALGO_SHA256) !== 1) {
            throw new \RuntimeException('Sign-in token signature not valid');
        }

        $now = time();
        if (($claims['aud'] ?? '') !== $auth['client_id']) throw new \RuntimeException('Sign-in token is for another app');
        if (($claims['tid'] ?? '') !== $auth['tenant_id']
            || ($claims['iss'] ?? '') !== "https://login.microsoftonline.com/{$auth['tenant_id']}/v2.0") {
            throw new \RuntimeException('Please sign in with your company Microsoft account');
        }
        if (($claims['exp'] ?? 0) < $now - 300 || ($claims['nbf'] ?? 0) > $now + 300) throw new \RuntimeException('Sign-in token expired');
        return $claims;
    }

    private static function findCert(array $keys, string $kid): ?string
    {
        foreach ($keys as $k) {
            if (($k['kid'] ?? null) === $kid && !empty($k['x5c'][0])) {
                return "-----BEGIN CERTIFICATE-----\n" . chunk_split($k['x5c'][0], 64, "\n") . "-----END CERTIFICATE-----\n";
            }
        }
        return null;
    }

    private static function microsoftKeys(string $tenantId, bool $refresh): array
    {
        $cache = self::storageDir() . '/microsoft_keys.json';
        $fresh = is_file($cache) && time() - filemtime($cache) < ($refresh ? 60 : 86400);
        if (!$fresh) {
            $ch = curl_init("https://login.microsoftonline.com/$tenantId/discovery/v2.0/keys");
            curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 5, CURLOPT_TIMEOUT => 15]);
            $raw = curl_exec($ch);
            if (is_string($raw) && isset(json_decode($raw, true)['keys'])) file_put_contents($cache, $raw, LOCK_EX);
        }
        return is_file($cache) ? (json_decode((string) file_get_contents($cache), true)['keys'] ?? []) : [];
    }

    private static function b64(string $s): string
    {
        return (string) base64_decode(strtr($s, '-_', '+/'));
    }
}
