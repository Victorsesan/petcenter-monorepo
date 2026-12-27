<?php
/**
 * chat-password-reset-request.php
 * TASK 6 — Password Reset Flow (new file, full ownership: Task 6)
 *
 * Public endpoint (no admin auth — this IS the customer recovery path).
 * A customer who set a password on a chat (Task 5a) but forgot it can use
 * this endpoint to confirm the recovery contact (email — see the TASK-6
 * BUGFIX comment below the DB lookup for why phone isn't matched here)
 * already on file for their chat thread, and receive a single-use,
 * time-limited temporary password by email.
 *
 * Hard requirements this file exists to satisfy (see
 * Admin-Project-1-Worker-Task-Assignments.md, Task 6):
 *   - Confirms the RECOVERY CONTACT on file, never the chat ID alone.
 *   - Identical response, in identical (padded) time, whether or not the
 *     recovery contact actually matches an account — this is the same
 *     class of vulnerability (identity confirmable via response
 *     behavior) the whole project exists to close.
 *   - The email never contains chat content or account detail beyond the
 *     temp password itself.
 *   - Temp password expires in 30-60 minutes and is single-use regardless
 *     of whether the window elapsed.
 *   - An active PIN/password throttle must never block this flow.
 *   - Reuses the existing admin-to-user email automation pattern
 *     (chat-mail.php / contact-config.php's mailer) rather than building
 *     a new email-sending path.
 */

require_once __DIR__ . '/chat-config.php';
require_once __DIR__ . '/includes/chat-auth.php';

// Lazily creates chat_password_resets on first use (IF NOT EXISTS —
// harmless if it already exists). See the function's own doc block in
// includes/chat-auth.php for why this lives here instead of
// chat-setup.php.
ensure_chat_password_resets_table();

// TASK-6 START: fixed minimum response time (ms) every request is padded
// to, regardless of which branch below actually ran. This is what makes
// "found + matched" and "not found / no match" indistinguishable by
// timing, per the task's explicit anti-enumeration requirement.
define('CHAT_PW_RESET_MIN_RESPONSE_MS', 1500);

// How long a temp password stays valid. Task requires 30-60 minutes;
// 45 is the midpoint and gives a comfortable margin either way.
define('CHAT_PW_RESET_EXPIRY_MINUTES', 45);

// Anti-spam throttle on THIS endpoint, keyed by recovery contact, not by
// chatId and not the PIN/password throttle — separate from that throttle
// on purpose (see the Recommended Enhancement for Task 6, adopted below).
// This limits how many reset emails a single contact can be made to
// receive, it does not gate identity in any way.
define('CHAT_PW_RESET_RATE_MAX', 5);
define('CHAT_PW_RESET_RATE_WINDOW_SECONDS', 3600);
// TASK-6 END

$__task6_startTime = microtime(true);

/**
 * TASK-6: send_password_reset_email()
 * Sends the temp-password email. Per Warning & Instructions rule 7 this
 * reuses the project's existing mail pattern rather than standing up a
 * second mail system: ADMIN_DASHBOARD_PROJECT_SUMMARY.md documents
 * chat-mail.php reusing contact-us/contact-config.php's mailer setup,
 * wrapping every send in try/catch with error_log() so a mail failure
 * can never break the request itself. `contact-config.php`'s real
 * `sendContactEmail($recipients, $subject, $htmlBody, $attachments = [])`
 * helper (PHPMailer over Hostinger SMTP) is used directly below —
 * confirmed against the real, supplied source rather than guessed.
 *
 * @param string $to      Recovery contact email on file.
 * @param string $tempPassword Plaintext temp password (never logged).
 * @return void
 */
function send_password_reset_email(string $to, string $tempPassword): void
{
    try {
        // Reuse the site's existing mailer setup rather than building a
        // second one (rule 7). Path mirrors chat-mail.php's own reuse of
        // this same file, per ADMIN_DASHBOARD_PROJECT_SUMMARY.md.
        require_once __DIR__ . '/../contact-us/contact-config.php';

        // sendContactEmail() checks EMAIL_ENABLED itself via PHPMailer
        // construction failing gracefully if misconfigured, but this
        // flow specifically must never let a disabled/broken mailer
        // surface as anything other than the identical generic
        // response — the guard below is belt-and-suspenders on top of
        // sendContactEmail()'s own internal try/catch.
        if (!defined('EMAIL_ENABLED') || !EMAIL_ENABLED) {
            error_log('chat-password-reset-request.php: EMAIL_ENABLED is off, temp password NOT sent for a pending reset.');
            return;
        }

        $subject = 'Your Pet Center chat password reset';

        // Deliberately minimal: the temp password and nothing else about
        // the account or any chat content, per the task's hard
        // requirement. Matches the site's existing email conventions
        // (logo path, docs.petcenterco.com footer links) documented in
        // adoption-website-project-summary.md Section 6.2.
        $htmlBody = '<div style="font-family:Sora,Arial,sans-serif;color:#10214b;">'
            . '<img src="https://adopt.petcenterco.com/assets/images/logo-petcenter.png" alt="Pet Center" style="height:40px;margin-bottom:16px;">'
            . '<p>A password reset was requested for your Pet Center chat.</p>'
            . '<p style="font-size:20px;font-weight:bold;letter-spacing:1px;">' . htmlspecialchars($tempPassword) . '</p>'
            . '<p>This temporary password expires in ' . CHAT_PW_RESET_EXPIRY_MINUTES . ' minutes and can only be used once. '
            . 'You will be asked to set a new password immediately after signing in with it.</p>'
            . '<p>If you did not request this, you can safely ignore this email.</p>'
            . '<hr style="border:none;border-top:1px solid #d7bd88;margin:16px 0;">'
            . '<p style="font-size:12px;color:#666;">'
            . '<a href="https://docs.petcenterco.com/privacy-policy/">Privacy Policy</a> | '
            . '<a href="https://docs.petcenterco.com/contact-us">Contact Us</a></p>'
            . '</div>';

        // Real call, matching contact-config.php's actual signature:
        // sendContactEmail($recipients, $subject, $htmlBody, $attachments = []).
        // $to is a single recovery-contact email address; sendContactEmail()
        // accepts a bare string and normalizes it to a one-element array
        // internally, so no wrapping is needed here.
        $sendResult = sendContactEmail($to, $subject, $htmlBody);

        if (empty($sendResult['success'])) {
            // sendContactEmail() never throws on a normal SMTP failure —
            // it returns success=false instead — so that case has to be
            // checked explicitly here, on top of the try/catch below
            // which only covers require_once/class-loading failures.
            error_log('chat-password-reset-request.php: sendContactEmail failed: ' . ($sendResult['message'] ?? 'unknown error'));
        }
    } catch (\Throwable $e) {
        // Never let a mail failure surface to the client or break the
        // timing-padded response, per chat-mail.php's documented pattern.
        error_log('chat-password-reset-request.php: mail send failed: ' . $e->getMessage());
    }
}

/**
 * TASK-6: pad_and_respond()
 * Sleeps for whatever's left of CHAT_PW_RESET_MIN_RESPONSE_MS, then sends
 * the one and only response shape this endpoint ever returns for a
 * well-formed request, regardless of whether a match was found.
 */
function pad_and_respond(float $startTime): void
{
    $elapsedMs = (microtime(true) - $startTime) * 1000;
    $remainingMs = CHAT_PW_RESET_MIN_RESPONSE_MS - $elapsedMs;
    if ($remainingMs > 0) {
        usleep((int) ($remainingMs * 1000));
    }

    chatRespond([
        'success' => true,
        'message' => 'If that chat ID and contact information are on file, a temporary password has been sent to the contact on file.',
    ], 200);
}

// Accept either a JSON body or classic form POST, matching the dual
// pattern already used across this project's endpoints. Confirmed
// against the real chat-config.php: chatJsonInput() always returns an
// array (an empty one if the body is missing/invalid JSON), so the only
// real condition to handle is "JSON body was empty" -> fall back to
// $_POST for a classic form submission.
$input = chatJsonInput();
if (empty($input)) {
    $input = $_POST;
}

$chatIdRaw = isset($input['chatId']) ? (string) $input['chatId'] : '';
$recoveryContactRaw = isset($input['recoveryContact']) ? (string) $input['recoveryContact'] : '';

// Missing-field validation is a plain client error, not an identity
// question, so it is safe to answer immediately without padding.
if (trim($chatIdRaw) === '' || trim($recoveryContactRaw) === '') {
    chatRespond(['success' => false, 'error' => 'chatId and recoveryContact are required'], 400);
}

// Sanitize chatId the same way delete-application.php sanitizes
// application codes: alphanumeric + hyphen only, upper-cased to match
// the PC-XXXXXXXX generator format. This is what makes any path- or
// query-injection via a crafted chatId impossible before it ever
// reaches a query.
$chatId = strtoupper(preg_replace('/[^A-Za-z0-9\-]/', '', $chatIdRaw));
$recoveryContact = trim($recoveryContactRaw);

// Anti-spam throttle, keyed by the recovery contact (not chatId), per
// the adopted Recommended Enhancement for Task 6. This is intentionally
// NOT the check_pin_throttle()/lockout mechanism — see the note below
// and the matching TASK-6 addition in includes/chat-auth.php.
// TASK-6 BUGFIX (Round 3 — confirmed against the real chat-config.php):
// chatCheckRateLimit($key, $maxAttempts, $windowSeconds) returns a plain
// bool — true if the attempt is allowed (and records it), false if the
// window's cap is already hit. It is NOT an array and has no 'allowed'
// key. The previous version of this code guessed at an {'allowed' => bool}
// shape (by analogy with check_pin_throttle()'s published contract) and
// defensively failed open when that guess didn't match — which, since
// chatCheckRateLimit() really does return a bool, meant `is_array($rate)`
// was always false and the throttle was silently never being enforced at
// all. Now using the real, confirmed signature directly.
$rateKey = 'pwreset:' . strtolower($recoveryContact);
$rateAllowed = chatCheckRateLimit($rateKey, CHAT_PW_RESET_RATE_MAX, CHAT_PW_RESET_RATE_WINDOW_SECONDS);
if (!$rateAllowed) {
    // Symmetric for real and fake contacts alike (the limit only depends
    // on request frequency for that contact string, never on whether an
    // account exists), so this does not reopen the enumeration gap the
    // rest of this file closes.
    chatRespond(['success' => false, 'error' => 'Too many reset requests. Please try again later.'], 429);
}

// TASK-6: explicit, self-documenting exemption from the PIN/password
// throttle. This call's result is intentionally unused — its purpose is
// to make it obvious in code (and in any future diff) that the recovery
// flow deliberately never gates on check_pin_throttle(), rather than
// looking like an oversight. See includes/chat-auth.php for the function
// itself and Admin-Project-1-Worker-Task-Assignments.md Task 6 for why.
check_pin_throttle_reset_exempt($chatId);

$matched = false;
$principalId = null;
$recoveryTarget = null; // the actual on-file contact the email gets sent to

try {
    $db = chatDb();

    // TASK-6 BUGFIX (Second Verification Round): this used to also
    // SELECT a `phone` column. chat_threads' authoritative Database
    // Schema table (ADMIN_DASHBOARD_PROJECT_SUMMARY.md) lists only
    // chat_id, email, full_name, reason, status, assigned_admin_id,
    // previous_chat_id, unread_for_admin, unread_for_user,
    // last_activity_at, archived — no phone column. The v2.2 prechat
    // widget note only says the WIDGET now collects an optional phone
    // number; it never says it's persisted to chat_threads, or where.
    // Selecting a nonexistent column threw on every single call (PDO
    // is configured with ERRMODE_EXCEPTION), which the catch block
    // below silently turned into "no match" every time — i.e. this
    // endpoint could never have issued a single real reset. Recovery
    // contact confirmation is email-only until a real, confirmed
    // storage location for the phone number is published.
    //
    // Lookup only — never authorization on its own, consistent with this
    // whole project's stance that chat ID + email is a lookup mechanism,
    // not a secret (see Task 1's framing in the task assignments doc).
    $stmt = $db->prepare('SELECT chat_id, email FROM chat_threads WHERE chat_id = ? LIMIT 1');
    $stmt->execute([$chatId]);
    $thread = $stmt->fetch();

    if ($thread) {
        $contactMatches = !empty($thread['email']) && strcasecmp(trim($thread['email']), $recoveryContact) === 0;

        if ($contactMatches) {
            // Only an account that actually set a password (Task 5a) has
            // anything here to reset.
            $authStmt = $db->prepare('SELECT auth_tier FROM chat_auth WHERE principal_id = ? LIMIT 1');
            $authStmt->execute([$thread['chat_id']]);
            $authRow = $authStmt->fetch();

            if ($authRow && $authRow['auth_tier'] === 'password') {
                $matched = true;
                $principalId = $thread['chat_id'];
                $recoveryTarget = $thread['email'];
            }
        }
    }
} catch (\Throwable $e) {
    // A DB error must never leak into a different response shape than
    // the "no match" case, or it becomes its own oracle. Log internally,
    // fall through to the identical generic response below.
    error_log('chat-password-reset-request.php: lookup failed: ' . $e->getMessage());
    $matched = false;
}

if ($matched && $principalId !== null) {
    // Generate the temp password, hash it, and write ONLY secret_hash on
    // chat_auth, per the Shared Contract ("Task 6 only ever writes to
    // secret_hash — no further schema changes past this point, by
    // anyone"). failed_attempts/locked_until are deliberately left
    // untouched — Task 3's PIN/password throttle is a growing delay, not
    // a hard lockout, so it never fully blocks the ensuing login with
    // the temp password, and Task 6 has no standing contract permission
    // to write those columns.
    $tempPassword = generate_temp_password(14);
    $secretHash = password_hash($tempPassword, PASSWORD_DEFAULT);

    try {
        $db = chatDb();
        $db->beginTransaction();

        set_password_secret_hash($principalId, $secretHash);

        $insertStmt = $db->prepare(
            'INSERT INTO chat_password_resets (principal_id, requested_at, expires_at, used_at, request_ip) VALUES (?, NOW(), DATE_ADD(NOW(), INTERVAL ? MINUTE), NULL, ?)'
        );
        // CHAT-ISSUES TASK-1A (Claude), issue 38: expiry computed by the database.
        $insertStmt->execute([$principalId, CHAT_PW_RESET_EXPIRY_MINUTES, $_SERVER['REMOTE_ADDR'] ?? null]);

        $db->commit();

        // Required: a successful reset invalidates every outstanding
        // session token for this principal, same as Task 4's lock
        // trigger and Task 5a's password-change requirement.
        invalidate_all_tokens($principalId);

        log_audit($principalId, 'chat-password-reset-request.php', 'issued');

        send_password_reset_email($recoveryTarget, $tempPassword);
    } catch (\Throwable $e) {
        if ($db->inTransaction()) {
            $db->rollBack();
        }
        error_log('chat-password-reset-request.php: reset write failed: ' . $e->getMessage());
        // Fall through — response stays identical either way.
    }
} else {
    // No match: burn comparable CPU time to the real branch's
    // password_hash() call so the "not found" path is not
    // distinguishable from the "found" path by CPU-bound timing either,
    // on top of the wall-clock padding below.
    password_hash('chat-password-reset-dummy', PASSWORD_DEFAULT);
    log_audit($chatId !== '' ? $chatId : 'unknown', 'chat-password-reset-request.php', 'not_found_or_no_match');
}

pad_and_respond($__task6_startTime);
