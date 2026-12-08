<?php
// brevo-mailer.php
// TASK-6: Reusable Brevo transactional-email helper for the Pet Center platform.
//
// IMPORTANT — READ BEFORE EDITING:
//   This file is the ONE AND ONLY email integration for all status-change
//   notifications across this project. Do NOT create a second Brevo client
//   or a second email-send function anywhere else (Task 9, Task 12, or any
//   future task). Always require_once this file and call brevo_send_email().
//
// Uses Brevo's REST API v3 (POST https://api.brevo.com/v3/smtp/email) via raw
// PHP cURL -- no Composer or SDK required. The BREVO_API_KEY constant is
// defined in config.php and must be loaded by the caller before this file is
// required.
//
// Function signature:
//   brevo_send_email(string $to_email, string $to_name, string $subject,
//                    string $html_body [, string $text_body]) : array
//
// Returns:
//   ['success' => bool, 'message' => string, 'message_id' => string|null]
//
// Failure is always non-blocking: the function catches every exception and
// network error, logs via error_log(), and returns success=false. It never
// throws and never kills the calling request -- mirroring the pattern used by
// sendContactEmail() in contact-config.php and sendPdfEmail() in config.php.
//
// TASK-6: Callers in this project:
//   - update-bnpl-status.php  (approve / reject a BNPL installment submission)
//   - update-bnpl-status.php  companion: brevo_lookup_applicant_email() below
//   - Task 9 uptime endpoint  (notify subscribers when service status changes)
//   - Task 12 adoption flow   (if/when assigned -- approved/rejected adoption)

// ============================================================
// BREVO API CONSTANTS
// ============================================================

// TASK-6: Brevo REST endpoint for sending a single transactional email.
// Docs: https://developers.brevo.com/reference/sendtransacemail
if (!defined('BREVO_API_ENDPOINT')) define('BREVO_API_ENDPOINT', 'https://api.brevo.com/v3/smtp/email');

// TASK-6: Sender identity registered and verified in the Brevo dashboard.
// Must match a domain with SPF + DKIM configured. Update if the verified
// sender address changes.
if (!defined('BREVO_SENDER_EMAIL')) define('BREVO_SENDER_EMAIL', 'noreply@petcenterco.com');
if (!defined('BREVO_SENDER_NAME'))  define('BREVO_SENDER_NAME',  'Pet Center');

// TASK-6: cURL timeout for the Brevo API call, in seconds.
// Short enough to avoid hanging a synchronous admin request; Brevo's API
// typically responds well under 2 s on a cold start.
if (!defined('BREVO_CURL_TIMEOUT')) define('BREVO_CURL_TIMEOUT', 10);


// ============================================================
// brevo_send_email()
// ============================================================

/**
 * Send a transactional email via the Brevo API v3.
 *
 * TASK-6: Core reusable helper. All status-notification emails in this
 * project funnel through here. Never duplicate this logic elsewhere.
 *
 * @param string $to_email   Recipient email address (validated before the API call).
 * @param string $to_name    Recipient display name (may be empty string).
 * @param string $subject    Email subject line.
 * @param string $html_body  HTML body. Must be valid HTML; Brevo renders it as-is.
 * @param string $text_body  Optional plain-text fallback. Auto-stripped from
 *                           $html_body when omitted (good enough for simple alerts).
 *
 * @return array {
 *   'success'    => bool,         // true only on HTTP 201 from Brevo
 *   'message'    => string,       // human-readable success/error description
 *   'message_id' => string|null   // Brevo messageId on success, null on failure
 * }
 */
function brevo_send_email(
    string $to_email,
    string $to_name,
    string $subject,
    string $html_body,
    string $text_body = ''
): array {

    // Default return shape -- failure until proven otherwise.
    $result = [
        'success'    => false,
        'message'    => '',
        'message_id' => null,
    ];

    try {

        // TASK-6: Guard 1 -- BREVO_API_KEY must be defined in config.php.
        // If it is missing the caller forgot to require config.php first.
        if (!defined('BREVO_API_KEY') || BREVO_API_KEY === '' || BREVO_API_KEY === 'YOUR_BREVO_API_KEY_HERE') {
            $result['message'] = 'Brevo API key not configured (BREVO_API_KEY missing in config.php).';
            error_log('brevo_send_email: BREVO_API_KEY not defined -- require config.php before this file.');
            return $result;
        }

        // TASK-6: Guard 2 -- basic email format check before hitting the network.
        if (!filter_var($to_email, FILTER_VALIDATE_EMAIL)) {
            $result['message'] = 'Invalid recipient email address: ' . htmlspecialchars($to_email, ENT_QUOTES, 'UTF-8');
            error_log('brevo_send_email: invalid recipient address "' . $to_email . '"');
            return $result;
        }

        // TASK-6: Guard 2b -- the PHP cURL extension must be present; calling
        // curl_init() without it is an uncatchable fatal "undefined function" on
        // some PHP versions, which would take the whole request down.
        if (!function_exists('curl_init')) {
            $result['message'] = 'PHP cURL extension is not available on this server.';
            error_log('brevo_send_email: cURL extension missing -- cannot call Brevo API.');
            return $result;
        }

        // TASK-6: Guard 3 -- reject obviously empty subject or body; both are
        // required fields in the Brevo API and would produce a 400 anyway.
        if (trim($subject) === '' || trim($html_body) === '') {
            $result['message'] = 'Subject and html_body must not be empty.';
            error_log('brevo_send_email: subject or html_body is empty -- nothing sent.');
            return $result;
        }

        // TASK-6: Build plain-text fallback. strip_tags() is intentionally simple --
        // good enough for the short status-alert emails this helper sends.
        // Pass an explicit $text_body if you need something more readable.
        $plain = ($text_body !== '') ? $text_body : strip_tags($html_body);

        // TASK-6: Assemble the Brevo v3 request body.
        // Shape matches POST /v3/smtp/email exactly -- no extra fields,
        // no template references, no batch versions (single recipient per call).
        $payload = [
            'sender'      => [
                'email' => BREVO_SENDER_EMAIL,
                'name'  => BREVO_SENDER_NAME,
            ],
            'to'          => [
                [
                    'email' => $to_email,
                    'name'  => ($to_name !== '') ? $to_name : $to_email,
                ],
            ],
            'subject'     => $subject,
            'htmlContent' => $html_body,
            'textContent' => $plain,
        ];

        $payload_json = json_encode($payload);

        // TASK-6: json_encode returns false on invalid UTF-8 (e.g. a malformed
        // character in a name/subject); bail out cleanly instead of POSTing "false".
        if ($payload_json === false) {
            $result['message'] = 'Could not encode the email payload as JSON: ' . json_last_error_msg();
            error_log('brevo_send_email: json_encode failed -- ' . json_last_error_msg());
            return $result;
        }

        // TASK-6: cURL call to Brevo REST API. No SDK, no Composer requirement --
        // matches the hosting environment that already uses raw cURL / PHPMailer
        // without extra dependencies.
        $ch = curl_init(BREVO_API_ENDPOINT);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,     // return response as string
            CURLOPT_POST           => true,
            CURLOPT_POSTFIELDS     => $payload_json,
            CURLOPT_TIMEOUT        => BREVO_CURL_TIMEOUT,
            CURLOPT_CONNECTTIMEOUT => 5,        // fail fast if Brevo is unreachable
            CURLOPT_FOLLOWLOCATION => false,    // never follow redirects with the API key header attached
            CURLOPT_SSL_VERIFYPEER => true,     // keep TLS verification explicitly on
            CURLOPT_HTTPHEADER     => [
                'api-key: '      . BREVO_API_KEY,   // Brevo auth header (not "Authorization: Bearer")
                'Content-Type: application/json',
                'Accept: application/json',
            ],
        ]);

        $response_body = curl_exec($ch);
        $http_code     = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curl_error    = curl_error($ch);
        curl_close($ch);

        // TASK-6: Handle cURL-level network failure (DNS, timeout, etc.)
        if ($response_body === false || $curl_error !== '') {
            $result['message'] = 'Network error contacting Brevo API: ' . $curl_error;
            error_log('brevo_send_email: cURL error for ' . $to_email . ' -- ' . $curl_error);
            return $result;
        }

        // TASK-6: Parse Brevo response. HTTP 201 = accepted and queued for delivery.
        // Any other code is an error (400 bad payload, 401 bad key, 402 credits, 429 rate limit).
        $decoded = json_decode($response_body, true);

        if ($http_code === 201) {
            // Success -- Brevo returns {"messageId": "<...>"} on 201.
            $result['success']    = true;
            $result['message']    = 'Email sent successfully via Brevo.';
            $result['message_id'] = $decoded['messageId'] ?? null;
        } else {
            // TASK-6: Map common Brevo error codes to actionable messages so
            // error_log() entries are immediately useful without opening the docs.
            $api_msg = $decoded['message'] ?? $response_body;
            switch ($http_code) {
                case 400:
                    $detail = 'Bad request -- check sender address verification and payload shape.';
                    break;
                case 401:
                    $detail = 'Unauthorized -- BREVO_API_KEY is wrong or revoked.';
                    break;
                case 402:
                    $detail = 'Insufficient Brevo credits or plan limit reached.';
                    break;
                case 429:
                    $detail = 'Brevo rate limit exceeded (free plan: 300/day). Retry later.';
                    break;
                default:
                    $detail = 'Unexpected HTTP ' . $http_code . '.';
            }
            $result['message'] = $detail . ' Brevo says: ' . $api_msg;
            error_log(
                'brevo_send_email: HTTP ' . $http_code
                . ' sending to "' . $to_email . '" -- ' . $detail
                . ' | Brevo: ' . $api_msg
            );
        }

    } catch (Throwable $t) {
        // TASK-6: Catch-all -- nothing in this function should be able to crash
        // the calling request (admin approve/reject must succeed even if email fails).
        $result['message'] = 'Unexpected error in brevo_send_email: ' . $t->getMessage();
        error_log('brevo_send_email: uncaught throwable -- ' . $t->getMessage());
    }

    return $result;
}


// ============================================================
// brevo_lookup_applicant_email()
// ============================================================

/**
 * Look up the applicant email address for a given BNPL submission_id.
 *
 * TASK-6: The shared BNPL status record (bnpl-status-lib.php / Shared Data
 * Contract) intentionally stores NO email field. This function retrieves the
 * address by scanning the pipe-delimited installment_submissions.log file that
 * submit-installment.php writes to:
 *
 *   date('c') . " | {$sid} | {$user_email} | {$plan_label} | ${$amount} | files"
 *
 * Why log-parsing and not a separate metadata file:
 *   - The log already exists and is authoritative (written atomically with LOCK_EX).
 *   - Adding an email field to the shared status schema would break the cross-task
 *     contract that Tasks 4/5/7 all depend on -- that change is not mine to make.
 *   - A per-submission metadata file would require changes to submit-installment.php,
 *     which is Task 4's file and outside my scope.
 *
 * @param string $submission_id  Validated "IP-XXXXXXXXXXXX" identifier.
 * @param string $log_file       Absolute path to installment_submissions.log.
 *                               Defaults to same directory as this helper file.
 *
 * @return string|null  Email address string on success, null if not found or
 *                      if the log is unreadable.
 */
function brevo_lookup_applicant_email(
    string $submission_id,
    string $log_file = ''
): ?string {

    // TASK-6: Default log path: same directory as submit-installment.php, which
    // is confirmed by reading that file -- $LOG_FILE = __DIR__ . '/installment_submissions.log'.
    // This helper lives in the same directory, so __DIR__ resolves identically.
    if ($log_file === '') {
        $log_file = __DIR__ . '/installment_submissions.log';
    }

    // TASK-6: Unreadable log -- not a crash condition. The caller handles null gracefully.
    if (!is_readable($log_file)) {
        error_log('brevo_lookup_applicant_email: log not readable at ' . $log_file);
        return null;
    }

    // TASK-6: Read line by line to avoid loading a potentially large file into memory
    // all at once (SplFileObject is available on any PHP 5.1+ / 7.x / 8.x install).
    $handle = @fopen($log_file, 'r');
    if ($handle === false) {
        error_log('brevo_lookup_applicant_email: could not open ' . $log_file);
        return null;
    }

    $found_email = null;

    while (($line = fgets($handle)) !== false) {
        // TASK-6: Log line format (from submit-installment.php, field indices 0-5):
        //   [0] date('c')   [1] submission_id   [2] user_email
        //   [3] plan_label  [4] $amount          [5] filenames (comma-separated)
        $parts = explode(' | ', trim($line));

        if (count($parts) < 3) {
            // Malformed or empty line -- skip without aborting.
            continue;
        }

        $log_sid   = trim($parts[1]);
        $log_email = trim($parts[2]);

        // TASK-6: Exact match on submission_id (case-sensitive -- all IDs are
        // uppercase hex per BNPL_SID_PATTERN: ^IP-[0-9A-F]{12}$).
        if ($log_sid === $submission_id && filter_var($log_email, FILTER_VALIDATE_EMAIL)) {
            $found_email = $log_email;
            // Keep reading: a duplicate re-submission would produce a later line
            // with the same sid -- take the LAST valid match so we get the most
            // recent email address if it was ever corrected.
            // (In practice duplicate sids should not exist, but defensive is fine.)
        }
    }

    fclose($handle);

    if ($found_email === null) {
        error_log('brevo_lookup_applicant_email: no valid email found for sid "' . $submission_id . '" in ' . $log_file);
    }

    return $found_email;
}


// ============================================================
// brevo_build_bnpl_email_body()
// ============================================================

/**
 * Build the HTML and plain-text email body for a BNPL status-change notification.
 *
 * TASK-6: Produces two strings -- an HTML version (rendered in email clients)
 * and a plain-text fallback -- for the approve or reject outcome. Kept in this
 * helper file so Task 9 / Task 12 workers can see the pattern and write their
 * own body builders alongside their own logic without touching this function.
 *
 * @param string $new_status      "approved" or "rejected" (lowercase, already validated).
 * @param string $submission_id   The submission reference, e.g. "IP-1A2B3C4D5E6F".
 * @param string $approved_by     Staff name (only meaningful when $new_status === 'approved').
 * @param string $rejection_notes Reason text  (only meaningful when $new_status === 'rejected').
 *
 * @return array { 'html' => string, 'text' => string, 'subject' => string }
 */
function brevo_build_bnpl_email_body(
    string $new_status,
    string $submission_id,
    string $approved_by     = '',
    string $rejection_notes = ''
): array {

    // TASK-6: Safe-encode values that come from POST data before embedding in HTML.
    $sid_safe   = htmlspecialchars($submission_id,   ENT_QUOTES, 'UTF-8');
    $by_safe    = htmlspecialchars($approved_by,      ENT_QUOTES, 'UTF-8');
    $notes_safe = htmlspecialchars($rejection_notes,  ENT_QUOTES, 'UTF-8');

    if ($new_status === 'approved') {

        $subject = 'Your Pet Center Payment Plan Application Has Been Approved';

        $html = '<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>' . $subject . '</title>
</head>
<body style="font-family:Arial,Helvetica,sans-serif;color:#222;max-width:600px;margin:0 auto;padding:24px;">
  <p style="font-size:16px;">Hello,</p>
  <p style="font-size:16px;">
    Great news! Your installment plan application (reference: <strong>' . $sid_safe . '</strong>)
    has been <strong style="color:#2a7a2a;">approved</strong> by ' . ($by_safe !== '' ? $by_safe : 'our team') . '.
  </p>
  <p style="font-size:16px;">
    Our team will be in touch with the next steps for your payment plan. Please keep
    your reference number handy if you contact us.
  </p>
  <p style="font-size:16px;">
    If you have any questions, please contact us at
    <a href="mailto:sales@petcenterco.com">sales@petcenterco.com</a>.
  </p>
  <p style="font-size:16px;margin-top:32px;">
    Warm regards,<br>
    The Pet Center Team
  </p>
</body>
</html>';

        $text = "Hello,\n\n"
            . "Great news! Your installment plan application (reference: {$submission_id}) "
            . "has been APPROVED by " . ($approved_by !== '' ? $approved_by : 'our team') . ".\n\n"
            . "Our team will be in touch with the next steps for your payment plan. "
            . "Please keep your reference number handy if you contact us.\n\n"
            . "If you have questions, contact sales@petcenterco.com.\n\n"
            . "Warm regards,\nThe Pet Center Team";

    } else {
        // rejected

        $subject = 'Update on Your Pet Center Payment Plan Application';

        $html = '<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>' . $subject . '</title>
</head>
<body style="font-family:Arial,Helvetica,sans-serif;color:#222;max-width:600px;margin:0 auto;padding:24px;">
  <p style="font-size:16px;">Hello,</p>
  <p style="font-size:16px;">
    Thank you for applying for an installment payment plan with Pet Center.
    After reviewing your application (reference: <strong>' . $sid_safe . '</strong>),
    we are unfortunately unable to approve it at this time.
  </p>'
    . ($notes_safe !== '' ? '
  <p style="font-size:16px;">
    <strong>Reason:</strong> ' . $notes_safe . '
  </p>' : '')
    . '
  <p style="font-size:16px;">
    If you have questions or would like to discuss other options, please contact us at
    <a href="mailto:sales@petcenterco.com">sales@petcenterco.com</a>.
  </p>
  <p style="font-size:16px;margin-top:32px;">
    Warm regards,<br>
    The Pet Center Team
  </p>
</body>
</html>';

        $text = "Hello,\n\n"
            . "Thank you for applying for an installment payment plan with Pet Center. "
            . "After reviewing your application (reference: {$submission_id}), "
            . "we are unfortunately unable to approve it at this time.\n"
            . ($rejection_notes !== '' ? "\nReason: {$rejection_notes}\n" : '')
            . "\nIf you have questions or would like to discuss other options, "
            . "please contact sales@petcenterco.com.\n\n"
            . "Warm regards,\nThe Pet Center Team";
    }

    return [
        'subject' => $subject,
        'html'    => $html,
        'text'    => $text,
    ];
}
