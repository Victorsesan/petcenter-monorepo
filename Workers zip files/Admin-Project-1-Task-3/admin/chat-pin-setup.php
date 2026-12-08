<?php
/**
 * chat-pin-setup.php
 *
 * ONE-TIME setup script for the `chat_auth` table — Admin Project #1,
 * Task 3 (PIN System). Same CREATE TABLE IF NOT EXISTS / run-once-then-
 * delete pattern as the existing chat-setup.php and
 * chat-session-token-setup.php (Task 1) — nothing new invented here.
 *
 * Full Shared Contract shape (Admin-Project-1-Worker-Task-Assignments.md):
 *   principal_id, auth_tier, secret_hash, salt, failed_attempts,
 *   locked_until, created_at, updated_at
 *
 * auth_tier: enum('none','pin','password') — 'none' means no row is
 * actually needed (a thread with no chat_auth row IS auth_tier 'none' by
 * absence), but the enum still includes it for any row a later task
 * writes explicitly (e.g. after a PIN/password is removed, Task 3/5a set
 * the row back to 'none' rather than deleting it, preserving
 * failed_attempts history for audit purposes rather than resetting it).
 *
 * PIN fields (secret_hash via password_hash(), failed_attempts,
 * locked_until) are ACTIVE as of this task. The `salt` column exists in
 * the schema per the published contract shape but is NOT populated by
 * the PIN tier — password_hash() already self-salts internally, so a
 * second manual salt would be redundant for PIN. Left NULL here
 * deliberately; Task 5a decides independently whether the password tier
 * needs it. See Task-3-Completion.md "Contract Deviations" for the full
 * reasoning — this is a usage decision, not a schema deviation, the
 * column itself is created exactly as published.
 *
 * DELETE THIS FILE after running it once, same as every other one-time
 * *-setup.php script in this project.
 */

header('Content-Type: text/plain');
require_once __DIR__ . '/chat-config.php';

$db = chatDb();

$db->exec(
    "CREATE TABLE IF NOT EXISTS chat_auth (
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
);

echo "chat_auth table created (or already existed). Delete this file now.\n";
