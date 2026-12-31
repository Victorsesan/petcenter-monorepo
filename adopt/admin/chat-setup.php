<?php
require_once __DIR__ . '/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * Live Chat Widget — One-Time Database Setup
 *
 * Visit this file's URL ONCE after filling in real MySQL credentials in
 * chat-config.php. It creates every table this feature needs using
 * CREATE TABLE IF NOT EXISTS, so re-running it is safe and won't destroy
 * existing data.
 *
 * AFTER RUNNING SUCCESSFULLY: delete this file or move it outside the web
 * root. Leaving a setup script reachable indefinitely is unnecessary
 * surface area once the tables exist.
 */

error_reporting(E_ALL);
header('Content-Type: text/plain; charset=utf-8');

require_once __DIR__ . '/chat-config.php';

if (DB_NAME === 'REPLACE_WITH_YOUR_DB_NAME' || DB_USER === 'REPLACE_WITH_YOUR_DB_USER') {
    die("chat-config.php still has placeholder database credentials.\n" .
        "Open chat-config.php, replace DB_HOST / DB_NAME / DB_USER / DB_PASSWORD with your real Hostinger MySQL details, then reload this page.\n");
}

$pdo = chatDb();

$statements = [

    'chat_threads' => "
        CREATE TABLE IF NOT EXISTS chat_threads (
            id                  INT AUTO_INCREMENT PRIMARY KEY,
            chat_id             VARCHAR(20) UNIQUE NOT NULL,
            email               VARCHAR(255) NOT NULL,
            full_name           VARCHAR(255) NOT NULL,
            phone               VARCHAR(30) NULL,
            bot_reopen_ack_pending TINYINT(1) NOT NULL DEFAULT 0, -- WEBSITE-ISSUES TASK-19A (Claude, worker 19)
            reason              VARCHAR(50),
            pet_context         JSON NULL,
            status              ENUM('waiting','active','done') DEFAULT 'waiting',
            assigned_admin_id   INT NULL,
            previous_chat_id    VARCHAR(20) NULL,
            preferred_chat_language VARCHAR(10) NULL,
            created_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            last_activity_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            unread_for_admin    TINYINT(1) DEFAULT 1,
            unread_for_user     TINYINT(1) DEFAULT 0,
            archived            TINYINT(1) NOT NULL DEFAULT 0,
            INDEX (email), INDEX (status), INDEX (chat_id), INDEX (archived)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    ",

    'chat_messages' => "
        CREATE TABLE IF NOT EXISTS chat_messages (
            id            INT AUTO_INCREMENT PRIMARY KEY,
            thread_id     INT NOT NULL,
            from_type     ENUM('user','admin','system','bot') NOT NULL,
            admin_id      INT NULL,
            msg_type      ENUM('text','image','audio','video') NOT NULL,
            body          TEXT NULL,
            media_path    VARCHAR(500) NULL,
            status        ENUM('sent','delivered','seen') DEFAULT 'sent',
            reply_to_id   INT NULL,
            reaction      VARCHAR(20) NULL,
            group_id      VARCHAR(40) NULL,
            edited_at     TIMESTAMP NULL,
            original_body TEXT NULL,
            deleted_at    TIMESTAMP NULL,
            transcript    TEXT NULL,
            transcript_status      ENUM('none','pending','done','failed') NOT NULL DEFAULT 'none',
            transcript_confidence  DECIMAL(4,3) NULL,
            transcript_started_at  TIMESTAMP NULL,
            created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (thread_id) REFERENCES chat_threads(id) ON DELETE CASCADE,
            INDEX (thread_id, created_at),
            INDEX (group_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    ",

    'chat_events' => "
        CREATE TABLE IF NOT EXISTS chat_events (
            id            INT AUTO_INCREMENT PRIMARY KEY,
            thread_id     INT NOT NULL,
            /* WEBSITE-ISSUES TASK-16A (Claude, worker 16): two message event types and message_id. */
            event_type    ENUM('admin_joined','admin_left_done','ticket_closed','message_edited','message_deleted') NOT NULL,
            admin_id      INT NULL,
            message_id    INT NULL,
            created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (thread_id) REFERENCES chat_threads(id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    ",

    'chat_admin_profiles' => "
        CREATE TABLE IF NOT EXISTS chat_admin_profiles (
            id            INT AUTO_INCREMENT PRIMARY KEY,
            name          VARCHAR(255) NOT NULL,
            position      VARCHAR(255) NOT NULL,
            photo_url     VARCHAR(500) NULL,
            blue_check    TINYINT(1) DEFAULT 0,
            active        TINYINT(1) DEFAULT 1,
            created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    ",

    'chat_typing' => "
        CREATE TABLE IF NOT EXISTS chat_typing (
            thread_id     INT NOT NULL,
            /* BUGFIX-1 START — Task 8b's recording-in-progress ping (chat-typing.php,
               chat-poll.php, chat-admin-poll.php, chat-widget.js, admin-dashboard.html)
               sends who='user_recording'/'admin_recording' in addition to the original
               'user'/'admin' typing values. Widened here for any fresh install so the
               feature works out of the box; see chat-migrate.php for the matching ALTER
               that fixes this on a database that already has this table (that's every
               currently-deployed database, so the migration is the one that actually
               matters in practice — this CREATE TABLE only ever runs on a brand-new DB). */
            who           ENUM('user','admin','user_recording','admin_recording') NOT NULL,
            /* BUGFIX-1 END */
            expires_at    TIMESTAMP NOT NULL,
            PRIMARY KEY (thread_id, who)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    ",

    'chat_rate_limits' => "
        CREATE TABLE IF NOT EXISTS chat_rate_limits (
            rate_key      VARCHAR(255) PRIMARY KEY,
            attempts      INT DEFAULT 1,
            window_start  TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    ",

    'chat_ratings' => "
        CREATE TABLE IF NOT EXISTS chat_ratings (
            id            INT AUTO_INCREMENT PRIMARY KEY,
            chat_id       VARCHAR(20) NOT NULL,
            email         VARCHAR(255) NOT NULL,
            admin_id      INT NULL,
            admin_name    VARCHAR(255) NULL,
            rating        TINYINT NOT NULL COMMENT '1=bad 2=poor 3=okay 4=good 5=perfect',
            comment       TEXT NULL,
            created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX (chat_id), INDEX (admin_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    ",

    'chat_drafts' => "
        CREATE TABLE IF NOT EXISTS chat_drafts (
            draft_key     VARCHAR(64) PRIMARY KEY,
            body          TEXT NOT NULL,
            updated_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    ",

    /* INTEGRATOR FIX (filed under Admin-Project-1-Task-4 verification):
       added here per Task 3's AND Task 4's own completion docs, both of
       which flagged this table as self-created-on-first-use inside
       includes/chat-auth.php (chat_auth) and admin/chat-lock.php
       (chat_lock_prefs) respectively, rather than here, "flagged for
       whoever owns the project-wide schema." Both files keep their own
       lazy CREATE TABLE IF NOT EXISTS too (harmless -- idempotent, and a
       real safety net for a database that predates this addition and
       never gets this file re-run against it), so adding them here only
       means a BRAND NEW install gets every table up front in one pass
       instead of implicitly on first feature use. Column shapes copied
       verbatim from includes/chat-auth.php's pcw_pin_table_ensure() and
       admin/chat-lock.php's pcw_lock_table_ensure() -- keep both in sync
       if either ever changes. */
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

    'chat_lock_prefs' => "
        CREATE TABLE IF NOT EXISTS chat_lock_prefs (
            principal_id VARCHAR(64) PRIMARY KEY,
            enabled TINYINT(1) NOT NULL DEFAULT 0,
            mode ENUM('delay','immediate') NOT NULL DEFAULT 'delay',
            delay_seconds INT NOT NULL DEFAULT 300,
            panel_closed_at DATETIME NULL,
            locked TINYINT(1) NOT NULL DEFAULT 0,
            updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    ",

    /* TASK-5a: chat_remember_device table — previously created only by the
       standalone one-time chat-remember-device-setup.php, which must not
       stay publicly exposed; folded in here so the single installer covers
       every chat table. Column shape copied verbatim from that script. */
    'chat_remember_device' => "
        CREATE TABLE IF NOT EXISTS chat_remember_device (
            id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
            principal_id       VARCHAR(191)    NOT NULL,
            device_fingerprint CHAR(64)        NOT NULL,
            label              VARCHAR(120)    NOT NULL DEFAULT '',
            last_used_at       DATETIME        NOT NULL,
            created_at         DATETIME        NOT NULL,
            PRIMARY KEY (id),
            UNIQUE KEY uq_principal_device (principal_id, device_fingerprint),
            KEY idx_principal (principal_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    ",

    /* INTEGRATOR FIX (Admin-Project-1 Task 1/7 dependency): add the two
       tables that Task 1's includes/chat-auth.php writes to and Task 7's
       chatFetchAuditBadges() reads from, so a fresh install gets them
       in one pass instead of relying on a one-time setup script that
       must not stay publicly exposed. Column shapes copied verbatim
       from Workers zip files/Admin-Project-1-Task-1/admin/chat-session-token-setup.php
       and kept in sync with includes/chat-auth.php's log_audit() and
       chatFetchAuditBadges() in chat-admin-list.php. */
    'chat_session_token' => "
        CREATE TABLE IF NOT EXISTS chat_session_token (
            id            INT AUTO_INCREMENT PRIMARY KEY,
            token_hash    CHAR(64) NOT NULL,
            principal_id  VARCHAR(20) NOT NULL,
            issued_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            expires_at    TIMESTAMP NOT NULL,
            INDEX (token_hash),
            INDEX (principal_id),
            INDEX (expires_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    ",

    'chat_auth_audit_log' => "
        CREATE TABLE IF NOT EXISTS chat_auth_audit_log (
            id            INT AUTO_INCREMENT PRIMARY KEY,
            principal_id  VARCHAR(20) NOT NULL,
            endpoint      VARCHAR(100) NOT NULL,
            result        VARCHAR(50) NOT NULL,
            created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            INDEX (principal_id, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    ",

    /* INTEGRATOR FIX (Admin-Project-1 Task 6 dependency): add the
       chat_password_resets table that Task 6's password reset flow uses.
       Column shapes copied verbatim from includes/chat-auth.php's
       ensure_chat_password_resets_table() function. */
    'chat_password_resets' => "
        CREATE TABLE IF NOT EXISTS chat_password_resets (
            id INT UNSIGNED NOT NULL AUTO_INCREMENT,
            principal_id VARCHAR(64) NOT NULL,
            requested_at DATETIME NOT NULL,
            expires_at DATETIME NOT NULL,
            used_at DATETIME NULL,
            request_ip VARCHAR(45) NULL,
            PRIMARY KEY (id),
            INDEX idx_principal_id (principal_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    ",

    /* CHAT-ISSUES TASK-8A (Claude), issue 64: previously created on first use by
       includes/chat-auth.php (emailed one-time codes). Keep both shapes in sync. */
    'chat_email_codes' => "
        CREATE TABLE IF NOT EXISTS chat_email_codes (
            id           INT AUTO_INCREMENT PRIMARY KEY,
            request_hash CHAR(64) NOT NULL,
            purpose      VARCHAR(20) NOT NULL,
            email        VARCHAR(255) NOT NULL,
            ip           VARCHAR(45) NOT NULL,
            code_hash    VARCHAR(255) NOT NULL,
            payload      TEXT NOT NULL,
            attempts     INT NOT NULL DEFAULT 0,
            created_at   DATETIME NOT NULL,
            expires_at   DATETIME NOT NULL,
            verified_at  DATETIME NULL,
            used_at      DATETIME NULL,
            UNIQUE KEY uniq_request (request_hash),
            INDEX (email, created_at),
            INDEX (ip, created_at)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    ",
];

echo "Live Chat Widget — Database Setup\n";
echo "==================================\n\n";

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

/* CHAT-ISSUES TASK-12B START (Claude), issue 36: CREATE TABLE IF NOT EXISTS does not change a table that
   already exists, so add the phone column to an existing database. Safe to re-run. */
try {
    if (!$pdo->query("SHOW COLUMNS FROM chat_threads LIKE 'phone'")->fetch()) {
        $pdo->exec("ALTER TABLE chat_threads ADD COLUMN phone VARCHAR(30) NULL");
    }
    echo "[OK]   chat_threads.phone\n";
} catch (PDOException $e) {
    $allOk = false;
    echo "[FAIL] chat_threads.phone — " . $e->getMessage() . "\n";
}
/* CHAT-ISSUES TASK-12B END */

/* WEBSITE-ISSUES TASK-16A START (Claude, worker 16), issue 1: upgrade an existing chat_events table. */
try {
    chatEnsureMessageEventSchema($pdo);
    echo "[OK]   chat_events message events\n";
} catch (PDOException $e) {
    $allOk = false;
    echo "[FAIL] chat_events message events — " . $e->getMessage() . "\n";
}
/* WEBSITE-ISSUES TASK-16A END */

/* WEBSITE-ISSUES TASK-18A START (Claude, worker 18), issue 2: saved transcripts and translations. */
try {
    require_once __DIR__ . '/includes/chat-groq.php';
    chatEnsureTranscriptSchema($pdo);
    echo "[OK]   transcripts and translations\n";
} catch (PDOException $e) {
    $allOk = false;
    echo "[FAIL] transcripts — " . $e->getMessage() . "\n";
}
/* WEBSITE-ISSUES TASK-18A END */

/* WEBSITE-ISSUES TASK-27A START (Claude, worker 27), issue 33: saved typed message translations. */
try {
    chatEnsureTranslationSchema($pdo);
    echo "[OK]   message translations\n";
} catch (PDOException $e) {
    $allOk = false;
    echo "[FAIL] message translations — " . $e->getMessage() . "\n";
}
/* WEBSITE-ISSUES TASK-27A END */

echo "\n";

if ($allOk) {
    echo "All tables created successfully (or already existed).\n";
    echo "Next: delete this file, or move it outside the web root.\n";
} else {
    echo "One or more tables failed. Fix the error above and reload this page — it is safe to re-run.\n";
}
