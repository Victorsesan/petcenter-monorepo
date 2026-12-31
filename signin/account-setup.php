<?php
require_once __DIR__ . '/../admin/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * Rehoming Platform — Account System — One-Time Database Setup
 *
 * Visit this file's URL ONCE (it uses the same MySQL database/credentials
 * already configured in admin/chat-config.php — nothing new to fill in
 * here). Creates every table this feature needs using CREATE TABLE IF NOT
 * EXISTS, so re-running it is safe and won't destroy existing data. Mirrors
 * admin/chat-setup.php's exact structure/output style on purpose, so this
 * codebase has one consistent "how we set up a new DB feature" pattern
 * instead of two different ones.
 *
 * AFTER RUNNING SUCCESSFULLY: delete this file or move it outside the web
 * root, same as chat-setup.php's own instruction.
 */

error_reporting(E_ALL);
header('Content-Type: text/plain; charset=utf-8');

require_once __DIR__ . '/account-config.php';

if (DB_NAME === 'REPLACE_WITH_YOUR_DB_NAME' || DB_USER === 'REPLACE_WITH_YOUR_DB_USER') {
    die("admin/chat-config.php still has placeholder database credentials.\n" .
        "Fill in the real Hostinger MySQL details there first (this feature shares that same database), then reload this page.\n");
}

$pdo = chatDb();

$statements = [

    'rehoming_accounts' => "
        CREATE TABLE IF NOT EXISTS rehoming_accounts (
            id                          INT AUTO_INCREMENT PRIMARY KEY,
            account_type                ENUM('visitor','merchant') NOT NULL,
            first_name                  VARCHAR(100) NOT NULL,
            last_name                   VARCHAR(100) NOT NULL,
            username                    VARCHAR(30) UNIQUE NOT NULL,
            email                       VARCHAR(255) UNIQUE NOT NULL,
            mobile_number               VARCHAR(30) NOT NULL,
            country                     VARCHAR(100) NULL,
            gender                      VARCHAR(30) NULL,
            date_of_birth               DATE NULL,
            password_hash               VARCHAR(255) NOT NULL,
            profile_image               VARCHAR(255) NULL,
            email_verified              TINYINT(1) NOT NULL DEFAULT 0,
            verification_token          VARCHAR(64) NULL,
            verification_token_sent_at  TIMESTAMP NULL,
            /* Merchant-only identity-verification status. 'pending' /
               'verified' / 'rejected' are Task B2's own locked contract
               values (its completion file states this explicitly), the
               same three Task E1's merchant dashboard already renders
               literally -- NOT 'approved', which an earlier draft of this
               schema used and would never have matched what B2 actually
               writes. Visitors stay 'not_applicable' forever -- see
               MERCHANT_VERIFICATION_STATUSES in account-config.php, the
               single source of truth for these five values. */
            verification_status         ENUM('not_applicable','not_submitted','pending','verified','rejected') NOT NULL DEFAULT 'not_applicable',
            remember_token_hash         VARCHAR(64) NULL,
            remember_token_expires_at   TIMESTAMP NULL,
            /* Lets the super admin's test-account tooling (Task E5) mark
               accounts it generates so real reporting/analytics can filter
               them out -- this is the real column E5's tool was built
               against a placeholder guess for. */
            is_test_account             TINYINT(1) NOT NULL DEFAULT 0,
            created_at                  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at                  TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX (email), INDEX (username), INDEX (account_type), INDEX (verification_status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    ",

    'rehoming_password_resets' => "
        CREATE TABLE IF NOT EXISTS rehoming_password_resets (
            id            INT AUTO_INCREMENT PRIMARY KEY,
            account_id    INT NOT NULL,
            token_hash    VARCHAR(64) NOT NULL,
            expires_at    TIMESTAMP NOT NULL,
            used_at       TIMESTAMP NULL,
            created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (account_id) REFERENCES rehoming_accounts(id) ON DELETE CASCADE,
            INDEX (token_hash)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    ",

];

echo "Rehoming Platform Account System — Database Setup\n";
echo "===================================================\n\n";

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
