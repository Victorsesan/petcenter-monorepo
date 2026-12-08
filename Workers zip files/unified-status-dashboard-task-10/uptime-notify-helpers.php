<?php
/**
 * TASK-10 START
 * uptime-notify-helpers.php — status.petcenterco.com
 * ---------------------------------------------------------------
 * buildStatusChangeEmail() and notifySubscribersOfStatusChange(),
 * moved out of uptime/admin/action.php so BOTH the manual admin
 * write path (action.php's set_status) and the new automated sync
 * path (sync-uptimerobot.php) can trigger the exact same subscriber
 * notification -- reuse over a second copy of this logic (Rule 7).
 * Originally written for TASK-9; relocated verbatim for TASK-10.
 *
 * require_once notify-config.php is done here rather than by every
 * caller, since anything that needs these functions also needs the
 * proxy URL/secret they use.
 */

require_once __DIR__ . '/notify-config.php';

/**
 * Build the subject/html/text for a status-change notification
 * email. Kept in this file (not brevo-mailer.php) since it's uptime-
 * specific content, not a reusable cross-task helper the way
 * brevo_send_email() itself is -- same reasoning brevo-mailer.php's
 * own header gives for keeping brevo_build_bnpl_email_body()
 * BNPL-specific.
 */
function buildStatusChangeEmail($domainName, $oldStatus, $newStatus, $note) {
    $labels = ['up' => 'Up', 'degraded' => 'Degraded', 'down' => 'Down'];
    $oldLabel = $labels[$oldStatus] ?? $oldStatus;
    $newLabel = $labels[$newStatus] ?? $newStatus;
    $nameSafe = htmlspecialchars($domainName, ENT_QUOTES, 'UTF-8');
    $noteSafe = htmlspecialchars($note, ENT_QUOTES, 'UTF-8');

    $subject = 'Pet Center Status Update: ' . $domainName . ' is now ' . $newLabel;

    $html = '<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><title>' . htmlspecialchars($subject, ENT_QUOTES, 'UTF-8') . '</title></head>
<body style="font-family:Arial,Helvetica,sans-serif;color:#222;max-width:600px;margin:0 auto;padding:24px;">
  <p style="font-size:16px;">Hello,</p>
  <p style="font-size:16px;">
    <strong>' . $nameSafe . '</strong> changed from <strong>' . $oldLabel . '</strong>
    to <strong>' . $newLabel . '</strong>.
  </p>'
    . ($noteSafe !== '' ? '
  <p style="font-size:16px;"><strong>Note:</strong> ' . $noteSafe . '</p>' : '')
    . '
  <p style="font-size:16px;">
    View the full status page at
    <a href="https://status.petcenterco.com/">status.petcenterco.com</a>.
  </p>
  <p style="font-size:13px;color:#666;margin-top:32px;">
    You are receiving this because you subscribed to status updates at
    status.petcenterco.com.
  </p>
</body>
</html>';

    $text = "Hello,\n\n"
        . "{$domainName} changed from {$oldLabel} to {$newLabel}.\n"
        . ($note !== '' ? "\nNote: {$note}\n" : '')
        . "\nView the full status page at https://status.petcenterco.com/\n\n"
        . "You are receiving this because you subscribed to status updates at status.petcenterco.com.";

    return ['subject' => $subject, 'html' => $html, 'text' => $text];
}

/**
 * Notify every subscriber in data/subscribers.txt (Task 1's file --
 * read only, never written here) of a status change, via the
 * adopt.petcenterco.com proxy that wraps Task 6's brevo_send_email().
 *
 * Callers must invoke this AFTER their own data file's flock() is
 * released -- holding an exclusive file lock across a series of
 * outbound network calls would block every other admin action and
 * every public page read for as long as Brevo takes to respond.
 *
 * Non-blocking by design, matching brevo_send_email()'s own contract:
 * one subscriber's email failing must never surface as a failure of
 * the status-change action itself, and must never stop the remaining
 * subscribers from being notified.
 */
function notifySubscribersOfStatusChange($domainName, $oldStatus, $newStatus, $note) {
    $subscribersFile = __DIR__ . '/data/subscribers.txt';
    if (!is_readable($subscribersFile)) {
        return; // no subscribers file yet -- nothing to notify, not an error
    }

    $emails = [];
    $handle = @fopen($subscribersFile, 'r');
    if ($handle === false) {
        error_log('TASK-9 notifySubscribersOfStatusChange: could not open ' . $subscribersFile);
        return;
    }
    while (($line = fgets($handle)) !== false) {
        $email = trim($line);
        if ($email !== '' && filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $emails[] = $email;
        }
    }
    fclose($handle);

    if (empty($emails)) {
        return;
    }

    $body = buildStatusChangeEmail($domainName, $oldStatus, $newStatus, $note);

    foreach ($emails as $email) {
        $payload = json_encode([
            'to_email'  => $email,
            'to_name'   => '',
            'subject'   => $body['subject'],
            'html_body' => $body['html'],
            'text_body' => $body['text'],
        ]);

        $ch = curl_init(ADOPT_NOTIFY_ENDPOINT);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_POST           => true,
            CURLOPT_POSTFIELDS     => $payload,
            CURLOPT_TIMEOUT        => 8,
            CURLOPT_HTTPHEADER     => [
                'Content-Type: application/json',
                'X-Status-Notify-Key: ' . STATUS_NOTIFY_KEY,
            ],
        ]);
        $response = curl_exec($ch);
        $curlError = curl_error($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        if ($response === false || $curlError !== '' || $httpCode >= 300) {
            error_log(
                'TASK-9 notifySubscribersOfStatusChange: failed to notify '
                . $email . ' -- HTTP ' . $httpCode . ' ' . $curlError
            );
        }
    }
}
/** TASK-10 END */
