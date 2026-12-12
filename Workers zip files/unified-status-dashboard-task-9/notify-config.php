<?php
/**
 * TASK-9 START
 * notify-config.php — status.petcenterco.com
 * ---------------------------------------------------------------
 * Configuration for reaching Task 6's Brevo email helper
 * (brevo-mailer.php), which lives self-contained on
 * adopt.petcenterco.com (see BNPL-Path-Sync.md) -- a different
 * subdomain from this one. uptime/admin/action.php cannot
 * require_once brevo-mailer.php directly across that boundary, so
 * it calls a thin proxy endpoint over HTTPS instead, mirroring the
 * exact pattern already established for this same cross-domain
 * problem: Task 7's public BNPL checker calling
 * adopt.petcenterco.com/installments/bnpl-status-read.php with a
 * shared-secret header rather than a filesystem include.
 *
 * The proxy this points at (send-status-notification.php) is a thin
 * wrapper that itself calls brevo_send_email() -- it does NOT
 * reimplement the Brevo integration, so this does not violate
 * brevo-mailer.php's "ONE AND ONLY email integration" rule.
 *
 * STATUS_NOTIFY_KEY is read from a local .env file at this site's
 * root (status.petcenterco.com/.env, same directory as this file),
 * NOT hardcoded here -- this file is handed in inside a zip, and
 * secrets never go in the zip. The real, already-generated working
 * value for that .env line is given in Task-9-Completion.md, which
 * does not travel inside the zip the same way.
 */

define('ADOPT_NOTIFY_ENDPOINT', 'https://adopt.petcenterco.com/installments/send-status-notification.php');

$statusEnvPath = __DIR__ . '/.env';
$statusNotifyKey = '';
if (is_readable($statusEnvPath)) {
    $envLines = file($statusEnvPath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    foreach ($envLines as $line) {
        if (strpos(trim($line), 'STATUS_NOTIFY_KEY=') === 0) {
            $statusNotifyKey = substr(trim($line), strlen('STATUS_NOTIFY_KEY='));
            break;
        }
    }
}
define('STATUS_NOTIFY_KEY', $statusNotifyKey);
/** TASK-9 END */
