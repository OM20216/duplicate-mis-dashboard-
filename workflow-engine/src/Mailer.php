<?php
namespace WF;

/* Minimal SMTP sender used by local workflow mail nodes and demo reports.
   Uses core PHP streams (no PEAR or ext-sockets required). Configure via
   config.local.php 'smtp' or SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS /
   SMTP_FROM / SMTP_SECURITY environment variables. */
class Mailer
{
    public static function configured(array $cfg): bool
    {
        $s = $cfg['smtp'] ?? [];
        // A user name without its password means setup is not finished yet.
        return !empty($s['host']) && !empty($s['from']) && (empty($s['user']) || !empty($s['pass']));
    }

    /**
     * @param array{host:string,port:int,user:string,pass:string,from:string,from_name?:string,security?:string} $smtp
     * @param list<array{filename:string,data:string,contentType?:string}> $attachments
     */
    public static function send(array $smtp, string $to, string $subject, string $html, array $attachments = []): void
    {
        $host = (string) ($smtp['host'] ?? '');
        $port = (int) ($smtp['port'] ?? 587);
        $user = (string) ($smtp['user'] ?? '');
        $pass = (string) ($smtp['pass'] ?? '');
        $from = (string) ($smtp['from'] ?? '');
        $fromName = (string) ($smtp['from_name'] ?? 'MIS Reports');
        $security = strtolower((string) ($smtp['security'] ?? 'starttls'));
        if ($host === '' || $from === '' || $to === '') {
            throw new \RuntimeException('SMTP host, From and To are required');
        }

        $transport = $security === 'ssl' ? 'ssl' : 'tcp';
        $ctx = stream_context_create(['ssl' => ['verify_peer' => true, 'verify_peer_name' => true]]);
        $fp = @stream_socket_client("$transport://$host:$port", $errno, $errstr, 20, STREAM_CLIENT_CONNECT, $ctx);
        if (!$fp) throw new \RuntimeException("SMTP connect to $host:$port failed: $errstr ($errno)");
        stream_set_timeout($fp, 30);

        try {
            self::expect($fp, '220');
            $caps = self::command($fp, 'EHLO ' . self::heloHost(), '250');

            if ($security === 'starttls') {
                self::command($fp, 'STARTTLS', '220');
                if (!@stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) {
                    throw new \RuntimeException('SMTP STARTTLS negotiation failed');
                }
                $caps = self::command($fp, 'EHLO ' . self::heloHost(), '250');
            }

            if ($user !== '') {
                if (stripos($caps, 'AUTH') !== false) {
                    self::command($fp, 'AUTH LOGIN', '334');
                    self::command($fp, base64_encode($user), '334');
                    self::command($fp, base64_encode($pass), '235');
                } else {
                    throw new \RuntimeException('SMTP server did not advertise AUTH');
                }
            }

            self::command($fp, 'MAIL FROM:<' . $from . '>', '250');
            foreach (array_filter(array_map('trim', explode(',', $to))) as $rcpt) {
                if (!preg_match('/^[^\s<>]+@[^\s<>]+$/', $rcpt)) {
                    throw new \RuntimeException("Invalid recipient address: $rcpt");
                }
                self::command($fp, 'RCPT TO:<' . $rcpt . '>', ['250', '251']);
            }
            self::command($fp, 'DATA', '354');

            $boundary = '----=_MIS_' . bin2hex(random_bytes(10));
            $headers = [
                'From: ' . self::encodeHeader($fromName) . " <$from>",
                'To: ' . $to,
                'Subject: ' . self::encodeHeader($subject),
                'Date: ' . date('r'),
                'Message-ID: <' . bin2hex(random_bytes(12)) . '@' . self::heloHost() . '>',
                'MIME-Version: 1.0',
            ];
            $body = '';
            if ($attachments) {
                $headers[] = 'Content-Type: multipart/mixed; boundary="' . $boundary . '"';
                $body .= "--$boundary\r\n";
                $body .= "Content-Type: text/html; charset=UTF-8\r\n";
                // base64: report HTML has lines longer than SMTP's 998-character limit.
                $body .= "Content-Transfer-Encoding: base64\r\n\r\n";
                $body .= chunk_split(base64_encode($html), 76, "\r\n");
                foreach ($attachments as $att) {
                    $filename = basename((string) ($att['filename'] ?? 'attachment'));
                    $mime = (string) ($att['contentType'] ?? 'application/octet-stream');
                    $body .= "--$boundary\r\n";
                    $body .= 'Content-Type: ' . $mime . '; name="' . $filename . "\"\r\n";
                    $body .= "Content-Transfer-Encoding: base64\r\n";
                    $body .= 'Content-Disposition: attachment; filename="' . $filename . "\"\r\n\r\n";
                    $body .= chunk_split(base64_encode((string) ($att['data'] ?? '')), 76, "\r\n") . "\r\n";
                }
                $body .= "--$boundary--\r\n";
            } else {
                $headers[] = 'Content-Type: text/html; charset=UTF-8';
                $headers[] = 'Content-Transfer-Encoding: base64';
                $body = chunk_split(base64_encode($html), 76, "\r\n");
            }

            $raw = implode("\r\n", $headers) . "\r\n\r\n" . $body;
            // Dot-stuff lines beginning with a period; ensure terminating CRLF.
            $raw = str_replace("\r\n.", "\r\n..", $raw);
            if (substr($raw, -2) !== "\r\n") $raw .= "\r\n";
            fwrite($fp, $raw . ".\r\n");
            self::expect($fp, '250');
            fwrite($fp, "QUIT\r\n");
        } finally {
            fclose($fp);
        }
    }

    private static function heloHost(): string
    {
        return gethostname() ?: 'localhost';
    }

    private static function encodeHeader(string $s): string
    {
        return preg_match('/^[\x20-\x7E]*$/', $s) ? $s : '=?UTF-8?B?' . base64_encode($s) . '?=';
    }

    private static function command($fp, string $cmd, $expected): string
    {
        fwrite($fp, $cmd . "\r\n");
        return self::expect($fp, $expected);
    }

    private static function expect($fp, $codes): string
    {
        $codes = (array) $codes;
        $resp = self::lastResponse($fp);
        $code = (int) substr($resp, 0, 3);
        if (!in_array($code, array_map('intval', $codes), true)) {
            throw new \RuntimeException('SMTP error: ' . trim($resp));
        }
        return $resp;
    }

    private static function lastResponse($fp): string
    {
        $lines = [];
        while (($line = fgets($fp, 4096)) !== false) {
            $lines[] = $line;
            if (isset($line[3]) && $line[3] === ' ') break;
        }
        if (!$lines) throw new \RuntimeException('SMTP server closed the connection');
        return implode('', $lines);
    }
}
