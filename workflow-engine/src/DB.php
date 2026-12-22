<?php
namespace WF;

class DB
{
    private static ?\PDO $pdo = null;

    public static function pdo(): \PDO
    {
        if (self::$pdo) return self::$pdo;
        $cfg = require __DIR__ . '/../config.php';
        $m = $cfg['mysql'];
        $dsn = "mysql:host={$m['host']};port={$m['port']};dbname={$m['database']};charset={$m['charset']}";
        self::$pdo = new \PDO($dsn, $m['username'], $m['password'], [
            \PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION,
            \PDO::ATTR_DEFAULT_FETCH_MODE => \PDO::FETCH_ASSOC,
        ]);
        return self::$pdo;
    }

    public static function query(string $sql, array $params = []): array
    {
        $stmt = self::pdo()->prepare($sql);
        $stmt->execute($params);
        // For SELECT return rows; for INSERT/UPDATE return affected rows meta.
        if ($stmt->columnCount() > 0) {
            return $stmt->fetchAll();
        }
        return ['affected' => $stmt->rowCount()];
    }
}
