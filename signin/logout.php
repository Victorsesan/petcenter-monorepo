<?php
require_once __DIR__ . '/../admin/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * Rehoming Platform — Account System — Logout
 *
 * Destroys the session and remember-me cookie/token, then sends the
 * browser back to the Sign In page. Linked from wherever a logged-in
 * account's nav/menu lives (Task F1's visitor account area, Task E1's
 * merchant dashboard) once those are reconciled onto this real system.
 */

error_reporting(E_ALL);
require_once __DIR__ . '/account-config.php';

$current = accountCurrent();
if ($current) {
    // Clear the DB-side remember-me token too, not just the cookie, so a
    // copy of the old cookie value can't resurrect the session later.
    chatDb()->prepare("UPDATE rehoming_accounts SET remember_token_hash = NULL, remember_token_expires_at = NULL WHERE id = ?")
        ->execute([$current['id']]);
}

accountLogOut();
header('Location: /signin/');
exit;
