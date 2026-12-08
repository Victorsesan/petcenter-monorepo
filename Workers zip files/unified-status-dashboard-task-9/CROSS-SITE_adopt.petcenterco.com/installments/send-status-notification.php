<?php
/**
 * TASK-9 START
 * installments/send-status-notification.php — adopt.petcenterco.com
 * ---------------------------------------------------------------
 * Thin internal proxy so status.petcenterco.com (a separate
 * subdomain -- see BNPL-Path-Sync.md) can trigger a subscriber
 * notification email without ever reimplementing Task 6's Brevo
 * integration. Mirrors bnpl-status-read.php's existing pattern for
 * the same cross-domain problem: shared-secret header, not open to
 * the public.
 *
 * This file intentionally contains NO email-sending logic of its
 * own -- it validates the caller, validates the payload shape, and
 * hands off to brevo_send_email(). All real Brevo logic (retries,
 * error mapping, payload construction) stays in brevo-mailer.php
 * per that file's own "ONE AND ONLY email integration" rule.
 *
 * Deploy path: /adopt/installments/send-status-notification.php
 * (colocated with brevo-mailer.php and config.php, same directory
 * as update-bnpl-status.php per BNPL-Path-Sync.md's finalized
 * layout).
 *
 * Auth: shared secret via X-Status-Notify-Key header, checked
 * against STATUS_NOTIFY_KEY in /adopt/admin/.env -- same
 * dirname(__DIR__) . '/admin/.env' lookup bnpl-status-read.php
 * already uses for BNPL_INTERNAL_READ_KEY, so this needs no new
 * .env-loading code, just a new key in the same file.
 */

header('Content-Type: application/json');

require_once __DIR__ . '/config.php';        // defines BREVO_API_KEY (Task 6)
require_once __DIR__ . '/brevo-mailer.php';  // brevo_send_email() (Task 6)

// TASK-9: Load STATUS_NOTIFY_KEY the same way bnpl-status-read.php loads
// BNPL_INTERNAL_READ_KEY -- from /adopt/admin/.env, not hardcoded here.
// The defined() guard means this works standalone whether or not
// config.php separately exposes .env values as constants -- if it
// does, this is a few harmless redundant lines, not a conflict.
if (!defined('STATUS_NOTIFY_KEY')) {
    $envPath = dirname(__DIR__) . '/admin/.env';
    $envKey = null;
    if (is_readable($envPath)) {
        $envLines = file($envPath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
        foreach ($envLines as $line) {
            if (strpos(trim($line), 'STATUS_NOTIFY_KEY=') === 0) {
                $envKey = substr(trim($line), strlen('STATUS_NOTIFY_KEY='));
                break;
            }
        }
    }
    define('STATUS_NOTIFY_KEY', $envKey ?? '');
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Method not allowed.']);
    exit;
}

$providedKey = $_SERVER['HTTP_X_STATUS_NOTIFY_KEY'] ?? '';
if (STATUS_NOTIFY_KEY === '' || !hash_equals(STATUS_NOTIFY_KEY, $providedKey)) {
    http_response_code(401);
    echo json_encode(['success' => false, 'message' => 'Invalid or missing notify key.']);
    exit;
}

$rawBody = file_get_contents('php://input');
$input = json_decode($rawBody, true);

if (!is_array($input)) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Invalid JSON body.']);
    exit;
}

$toEmail = isset($input['to_email']) ? trim($input['to_email']) : '';
$toName = isset($input['to_name']) ? trim($input['to_name']) : '';
$subject = isset($input['subject']) ? trim($input['subject']) : '';
$htmlBody = isset($input['html_body']) ? $input['html_body'] : '';
$textBody = isset($input['text_body']) ? $input['text_body'] : '';

if (!filter_var($toEmail, FILTER_VALIDATE_EMAIL) || $subject === '' || trim($htmlBody) === '') {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'to_email, subject, and html_body are required.']);
    exit;
}

// TASK-9: Straight hand-off -- brevo_send_email() already returns the
// exact { success, message, message_id } shape this endpoint should
// pass through as-is.
$result = brevo_send_email($toEmail, $toName, $subject, $htmlBody, $textBody);

http_response_code($result['success'] ? 200 : 502);
echo json_encode($result);
/** TASK-9 END */
