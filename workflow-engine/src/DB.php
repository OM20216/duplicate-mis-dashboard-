<?php
namespace WF;

class DB
{
    /** @var array<string,\PDO> one connection per database */
    private static array $pdos = [];

    public static function pdo(?string $database = null): \PDO
    {
        $key = $database ?? '';
        if (isset(self::$pdos[$key])) return self::$pdos[$key];
        $cfg = require __DIR__ . '/../config.php';
        $m = $cfg['mysql'];
        // Without this a dropped connection hangs the request, and the scheduler, for good.
        ini_set('mysqlnd.net_read_timeout', '120');
        $dbName = $database ?? $m['database'];
        $dsn = "mysql:host={$m['host']};port={$m['port']};dbname={$dbName};charset={$m['charset']}";
        return self::$pdos[$key] = new \PDO($dsn, $m['username'], $m['password'], [
            \PDO::ATTR_TIMEOUT => 10, // connect
            \PDO::MYSQL_ATTR_COMPRESS => true, // remote server: large result sets load several times faster
            \PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION,
            \PDO::ATTR_DEFAULT_FETCH_MODE => \PDO::FETCH_ASSOC,
        ]);
    }

    public static function query(string $sql, array $params = [], ?string $database = null): array
    {
        $stmt = self::pdo($database)->prepare($sql);
        $stmt->execute($params);
        // For SELECT return rows; for INSERT/UPDATE return affected rows meta.
        if ($stmt->columnCount() > 0) {
            return $stmt->fetchAll();
        }
        return ['affected' => $stmt->rowCount()];
    }
}
