<?php
/**
 * PIN System (Task 3) — One-Time Database Setup
 *
 * Visit this file's URL ONCE to create the chat_auth table this feature
 * needs, using CREATE TABLE IF NOT EXISTS — re-running it is safe and
 * won't destroy existing data. Same run-once-then-delete convention as
 * the project's other one-time setup scripts (chat-setup.php,
 * chat-session-token-setup.php).
 *
 * chat-session-token-setup.php (Task 1) must already have been run before
 * this one, since the PIN system's functions (includes/chat-auth.php)
 * share that file's token/audit infrastructure.
 *
 * AFTER RUNNING SUCCESSFULLY: delete this file or move it outside the web
 * root. Leaving a setup script reachable indefinitely is unnecessary
 * surface area once the table exists.
 */

error_reporting(E_ALL);
header('Content-Type: text/plain; charset=utf-8');

require_once __DIR__ . '/chat-config.php';

if (DB_NAME === 'REPLACE_WITH_YOUR_DB_NAME' || DB_USER === 'REPLACE_WITH_YOUR_DB_USER') {
    die("chat-config.php still has placeholder database credentials.\n" .
        "Open chat-config.php, replace DB_HOST / DB_NAME / DB_USER / DB_PASSWORD with your real Hostinger MySQL details, then reload this page.\n");
}

$pdo = chatDb();

// principal_id is VARCHAR(20) to match chat_threads.chat_id exactly (same
// column width, since every principal_id this project uses for chat is
// that chat_id). salt is created per the published Shared Contract shape
// but left unpopulated for the PIN tier — password_hash() already
// self-salts internally, so a second manual salt is redundant here; Task
// 5a's password tier decides independently whether it populates it.
$statements = [

    'chat_auth' => "
        CREATE TABLE IF NOT EXISTS chat_auth (
            id              INT AUTO_INCREMENT PRIMARY KEY,
            principal_id    VARCHAR(20) NOT NULL,
            auth_tier       ENUM('none','pin','password') NOT NULL DEFAULT 'none',
            secret_hash     VARCHAR(255) NULL,
            salt            VARCHAR(255) NULL,
            failed_attempts INT NOT NULL DEFAULT 0,
            locked_until    TIMESTAMP NULL DEFAULT NULL,
            created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY uniq_principal (principal_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    ",

];

echo "PIN System — Database Setup\n";
echo "============================\n\n";

$allOk = true;

foreach ($statements as $table => $sql) {
    try {
        $pdo->exec($sql);
        echo "[OK]   $table\n";
    } catch (PDOException $e) {
        $allOk = false;
        echo "[FAIL] $table — " . $e->getMessage() . "\n";
    }
}

echo "\n";

if ($allOk) {
    echo "All tables created successfully (or already existed).\n";
    echo "Next: delete this file, or move it outside the web root.\n";
} else {
    echo "One or more tables failed. Fix the error above and reload this page — it is safe to re-run.\n";
}
