<?php
/**
 * chat-remember-device-setup.php
 * TASK 5a — one-time creation of the `chat_remember_device` table.
 *
 * WHY THIS FILE EXISTS: Task 5a's brief says the real `chat_remember_device`
 * table is one this task creates ("which you create — no dependency
 * there"). chat-password-auth.php / chat-remember-device.php read and
 * write it, but nothing created it until this file.
 *
 * Follows the same pattern as the project's existing chat-setup.php:
 * visit it once as a URL, read the plain-text report, then DELETE IT.
 * Every statement uses CREATE TABLE IF NOT EXISTS, so running it twice
 * is harmless (it reports "already exists" and changes nothing).
 *
 * Schema = exactly the published Shared Contract shape, no extra
 * columns: id, principal_id, device_fingerprint, label, last_used_at,
 * created_at. Only two indexes were added, because the code's own
 * queries need them: a UNIQUE (principal_id, device_fingerprint) for the
 * remember-cookie lookup, and an index on principal_id for list/revoke.
 *
 * MUST BE DELETED IMMEDIATELY AFTER RUNNING (same security reason as
 * chat-setup.php: a reachable schema script is an exposure).
 *
 * TASK-5A START
 */

require_once __DIR__ . '/chat-config.php';

header('Content-Type: text/plain; charset=utf-8');

// Column notes: principal_id = chat ID, or registered email/phone for a new
// user. device_fingerprint = SHA-256 hex of the random remember-cookie token
// (it is NOT a device fingerprint; column name is kept per the Shared
// Contract). label = e.g. 'Chrome on Windows' or 'Pixel 7 (Chrome)'.
$sql = "CREATE TABLE IF NOT EXISTS chat_remember_device (
    id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    principal_id       VARCHAR(191)    NOT NULL,
    device_fingerprint CHAR(64)        NOT NULL,
    label              VARCHAR(120)    NOT NULL DEFAULT '',
    last_used_at       DATETIME        NOT NULL,
    created_at         DATETIME        NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_principal_device (principal_id, device_fingerprint),
    KEY idx_principal (principal_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci";

try {
    $db = chatDb();
    $db->exec($sql);
    echo "chat_remember_device: OK (created, or already existed)\n";
    echo "\nDONE. Now DELETE this file (chat-remember-device-setup.php) from the server.\n";
} catch (Throwable $e) {
    http_response_code(500);
    echo "chat_remember_device: FAILED - " . $e->getMessage() . "\n";
    echo "\nCheck the DB_* constants in chat-config.php, then re-run. Delete this file when finished.\n";
}
/* TASK-5A END */
