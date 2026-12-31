<?php
require_once __DIR__ . '/../admin/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * Rehoming Platform — Account System — Shared Configuration
 *
 * This is the real signup/login backend for adopt.petcenterco.com, replacing
 * every "no account/session mechanism exists yet" stub left across the
 * Rehoming Platform tasks (B1's verify flow, E1's merchant dashboard, E5's
 * test-account tool, F1's visitor account area all explicitly deferred to
 * this). Every one of those pages' stand-in localStorage flags / hardcoded
 * IDs is replaced by the real `rehoming_accounts` table and a real PHP
 * session, set here.
 *
 * DB CONNECTION — reuses admin/chat-config.php's chatDb() (same MySQL
 * database the live chat widget already uses) rather than duplicating a
 * second copy of the DB_HOST/DB_NAME/DB_USER/DB_PASSWORD constants in a
 * second file. Two independent copies of the same credentials is exactly
 * the kind of thing that quietly drifts out of sync the next time a
 * password is rotated; a single owner (chat-config.php) avoids that. If a
 * dedicated database is ever preferred instead, point DB_NAME in
 * chat-config.php at it, or fork this require into its own chatDb()-style
 * function — the four functions below (account*) are the only callers
 * that would need to change.
 */

error_reporting(E_ALL);

require_once __DIR__ . '/../admin/chat-config.php'; // chatDb(), chatCheckRateLimit(), chatValidEmail()
require_once __DIR__ . '/../apply/config.php';      // SMTP_* constants + PHPMailer (sendPdfEmail() not used here,
                                                     // but this is the one place those SMTP credentials already live)

use PHPMailer\PHPMailer\PHPMailer;
use PHPMailer\PHPMailer\Exception;

// ============================================
// ACCOUNT TYPES / STATUSES — single source of truth, read by every
// signup/login/verify endpoint below instead of re-typing string literals.
// ============================================
define('ACCOUNT_TYPES', ['visitor', 'merchant']);

// Merchant-only verification status. 'pending' / 'verified' / 'rejected'
// are NOT this file's own invention -- they are Task B2's actual locked
// contract ("`verification_status` is a shared contract I own: `pending` |
// `verified` | `rejected`", Task-B2-Completion.md), the same three values
// Task E1's merchant dashboard already renders literally. An earlier draft
// of this file used 'approved' here, which would never have matched what
// B2 actually writes -- fixed to use the real contract value 'verified'.
// 'not_submitted' (never entered the verify flow) and 'not_applicable'
// (visitors; never move out of it) are this account system's own two
// pre-submission states layered in front of B1/B2's three.
define('MERCHANT_VERIFICATION_STATUSES', ['not_applicable', 'not_submitted', 'pending', 'verified', 'rejected']);

define('ACCOUNT_SESSION_COOKIE_NAME', 'PC_ACCOUNT_SESSION');
define('ACCOUNT_REMEMBER_ME_DAYS', 30);
define('ACCOUNT_SESSION_DEFAULT_HOURS', 12);

// Profile image upload — same limits as the rest of the site
// (contact-us/contact-config.php UPLOAD_MAX_SIZE_MB / UPLOAD_ALLOWED_*),
// so this doesn't invent a second, inconsistent image policy.
define('ACCOUNT_UPLOAD_MAX_SIZE_MB', 5);
define('ACCOUNT_UPLOAD_ALLOWED_TYPES', ['image/jpeg', 'image/png']);
define('ACCOUNT_UPLOAD_ALLOWED_EXT', ['jpg', 'jpeg', 'png']);
define('ACCOUNT_PROFILE_IMAGE_DIR', __DIR__ . '/profile-images/');
define('ACCOUNT_PROFILE_IMAGE_URL_BASE', '/signin/profile-images/');

if (!is_dir(ACCOUNT_PROFILE_IMAGE_DIR)) {
    @mkdir(ACCOUNT_PROFILE_IMAGE_DIR, 0755, true);
}

// ============================================
// SESSION BOOTSTRAP
// ============================================
function accountStartSession() {
    if (session_status() === PHP_SESSION_ACTIVE) return;
    session_name(ACCOUNT_SESSION_COOKIE_NAME);
    session_set_cookie_params([
        'lifetime' => 0, // browser-session cookie by default; "Remember me" extends this at login time (see accountIssueRememberMeCookie)
        'path'     => '/',
        'secure'   => true,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
}

/**
 * Logs an account in for this request: sets the session, and (if
 * $rememberMe) a long-lived signed cookie so the session survives the
 * browser closing. Called by login-submit.php and by signup-submit.php
 * right after a successful registration that doesn't require email
 * verification before first use (visitors can browse immediately;
 * merchants still need verification before the merchant dashboard, but
 * are logged in so verify/index.html knows who they are).
 */
function accountLogIn($accountId, $accountType, $rememberMe = false) {
    accountStartSession();
    session_regenerate_id(true); // prevent session fixation across the login boundary
    $_SESSION['account_id'] = (int)$accountId;
    $_SESSION['account_type'] = $accountType;
    $_SESSION['logged_in_at'] = time();

    if ($rememberMe) {
        accountIssueRememberMeCookie($accountId);
    }
}

function accountLogOut() {
    accountStartSession();
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(session_name(), '', time() - 42000, $params['path'], $params['domain'], $params['secure'], $params['httponly']);
    }
    session_destroy();
    setcookie('PC_REMEMBER_TOKEN', '', time() - 42000, '/', '', true, true);
}

/**
 * Remember-me: a random token (not the session ID itself, so a stolen
 * cookie can't be replayed as a live session without also hitting the DB)
 * stored hashed in rehoming_accounts.remember_token_hash, checked by
 * accountResumeFromRememberCookie() on requests with no active session.
 */
function accountIssueRememberMeCookie($accountId) {
    $token = bin2hex(random_bytes(32));
    $hash = hash('sha256', $token);
    $stmt = chatDb()->prepare("UPDATE rehoming_accounts SET remember_token_hash = ?, remember_token_expires_at = DATE_ADD(NOW(), INTERVAL ? DAY) WHERE id = ?");
    $stmt->execute([$hash, ACCOUNT_REMEMBER_ME_DAYS, $accountId]);
    setcookie('PC_REMEMBER_TOKEN', $accountId . ':' . $token, time() + (ACCOUNT_REMEMBER_ME_DAYS * 86400), '/', '', true, true);
}

function accountResumeFromRememberCookie() {
    if (empty($_COOKIE['PC_REMEMBER_TOKEN']) || strpos($_COOKIE['PC_REMEMBER_TOKEN'], ':') === false) return false;
    [$accountId, $token] = explode(':', $_COOKIE['PC_REMEMBER_TOKEN'], 2);
    if (!ctype_digit($accountId)) return false;
    $hash = hash('sha256', $token);
    $stmt = chatDb()->prepare("SELECT id, account_type FROM rehoming_accounts WHERE id = ? AND remember_token_hash = ? AND remember_token_expires_at > NOW()");
    $stmt->execute([$accountId, $hash]);
    $row = $stmt->fetch();
    if (!$row) return false;
    accountLogIn($row['id'], $row['account_type'], true); // re-issue, sliding expiry
    return true;
}

/**
 * Resolves the current visitor/merchant, if any: an active session first,
 * else a valid remember-me cookie. Every account-aware endpoint (and
 * eventually B1/E1/F1 once reconciled onto this real system) should call
 * this instead of reading $_SESSION directly, so the remember-me fallback
 * isn't silently missed by a future caller.
 */
function accountCurrent() {
    accountStartSession();
    if (!empty($_SESSION['account_id'])) {
        return ['id' => $_SESSION['account_id'], 'account_type' => $_SESSION['account_type']];
    }
    if (accountResumeFromRememberCookie()) {
        return ['id' => $_SESSION['account_id'], 'account_type' => $_SESSION['account_type']];
    }
    return null;
}

function accountRequireLogin() {
    $current = accountCurrent();
    if (!$current) {
        http_response_code(401);
        die(json_encode(['success' => false, 'error' => 'Not logged in']));
    }
    return $current;
}

// ============================================
// CSRF — one token per session, checked on every state-changing POST
// (signup, login, forgot/reset password). Mirrors no prior pattern on this
// site (nothing else here has a multi-user form to protect), so this is a
// standard double-submit-style token: generated into the session, echoed
// into a hidden form field, compared with hash_equals() on submit.
// ============================================
function accountCsrfToken() {
    accountStartSession();
    if (empty($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf_token'];
}

function accountCsrfCheck($submitted) {
    accountStartSession();
    return !empty($_SESSION['csrf_token']) && !empty($submitted) && hash_equals($_SESSION['csrf_token'], $submitted);
}

// ============================================
// VALIDATION HELPERS
// ============================================
function accountValidUsername($username) {
    // Letters, numbers, underscores, periods; 3-30 chars. Kept simple and
    // readable rather than matching any one external convention, since no
    // existing part of this site defines a username format to match.
    return (bool)preg_match('/^[a-zA-Z0-9_.]{3,30}$/', $username);
}

function accountValidPassword($password) {
    // At least 8 characters with at least one letter and one number. Not
    // maximal security theater (no forced special-character rule, which
    // mostly just pushes people toward "Password1!" and a sticky note) but
    // enough to rule out trivially weak passwords.
    return strlen($password) >= 8 && preg_match('/[A-Za-z]/', $password) && preg_match('/[0-9]/', $password);
}

function accountGenerateToken() {
    return bin2hex(random_bytes(32));
}

// ============================================
// EMAIL — plain HTML transactional email (verification links, password
// resets). apply/config.php's sendPdfEmail() always renders + attaches a
// PDF via Dompdf, which these emails don't need; this is a lighter sibling
// that reuses the exact same SMTP_* credentials/PHPMailer setup rather than
// building a second mail configuration.
// ============================================
function accountSendEmail($toEmail, $toName, $subject, $htmlBody) {
    if (!EMAIL_ENABLED) {
        error_log('accountSendEmail: EMAIL_ENABLED is false, not sending to ' . $toEmail);
        return ['success' => false, 'message' => 'Email sending is disabled.'];
    }
    if (!class_exists('\\PHPMailer\\PHPMailer\\PHPMailer')) {
        return ['success' => false, 'message' => 'PHPMailer not installed.'];
    }
    try {
        $mail = new PHPMailer(true);
        $mail->isSMTP();
        $mail->Host = SMTP_HOST;
        $mail->SMTPAuth = true;
        $mail->Username = SMTP_USERNAME;
        $mail->Password = SMTP_PASSWORD;
        // Same encryption-constant handling as apply/config.php's sendPdfEmail()
        // (kept identical rather than reinvented, so both mailers behave the
        // same way if the installed PHPMailer version ever changes).
        if (defined('PHPMailer\\PHPMailer\\PHPMailer::ENCRYPTION_SMTPS')) {
            $mail->SMTPSecure = SMTP_ENCRYPTION === 'ssl' ? PHPMailer::ENCRYPTION_SMTPS : PHPMailer::ENCRYPTION_STARTTLS;
        } else {
            $mail->SMTPSecure = SMTP_ENCRYPTION;
        }
        $mail->Port = SMTP_PORT;
        $mail->setFrom(SMTP_FROM_EMAIL, SMTP_FROM_NAME);
        $mail->addReplyTo('support@petcenterco.com', 'Pet Center Support');
        $mail->addAddress($toEmail, $toName);
        $mail->Subject = $subject;
        $mail->isHTML(true);
        $mail->Body = $htmlBody;
        $mail->AltBody = strip_tags($htmlBody);
        $mail->send();
        return ['success' => true, 'message' => 'Email sent.'];
    } catch (Exception $e) {
        error_log('accountSendEmail PHPMailer error: ' . $e->getMessage());
        return ['success' => false, 'message' => 'PHPMailer Exception: ' . $e->getMessage()];
    } catch (\Throwable $t) {
        error_log('accountSendEmail error: ' . $t->getMessage());
        return ['success' => false, 'message' => 'Error: ' . $t->getMessage()];
    }
}

function accountEmailWrapper($title, $bodyHtml, $ctaUrl = null, $ctaLabel = null) {
    $cta = '';
    if ($ctaUrl) {
        $cta = '<p style="margin:28px 0;"><a href="' . htmlspecialchars($ctaUrl) . '" style="background:#10214b;color:#ffffff;text-decoration:none;font-family:Sora,sans-serif;font-weight:600;font-size:15px;padding:13px 28px;border-radius:9px;display:inline-block;">' . htmlspecialchars($ctaLabel) . '</a></p>';
    }
    return '<div style="font-family:Sora,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;color:#2c2416;">'
        . '<h1 style="font-family:\'Cormorant Garamond\',serif;color:#10214b;font-size:28px;margin:0 0 20px;">' . htmlspecialchars($title) . '</h1>'
        . '<div style="font-size:15px;line-height:1.7;">' . $bodyHtml . '</div>'
        . $cta
        . '<p style="font-size:12px;color:#7a6d5f;margin-top:32px;">Pet Center &middot; 235-269 N Beverly Dr, Beverly Hills, CA</p>'
        . '</div>';
}

// ============================================
// RATE LIMITING — reuses chatCheckRateLimit() / chat_rate_limits (already
// defined in admin/chat-config.php) rather than standing up a second,
// parallel rate-limit table. Keys are namespaced with an "account:" prefix
// so they never collide with the chat widget's own keys in the same table.
// ============================================
function accountCheckRateLimit($key, $maxAttempts, $windowSeconds) {
    return chatCheckRateLimit('account:' . $key, $maxAttempts, $windowSeconds);
}

function accountClientIp() {
    return $_SERVER['HTTP_X_FORWARDED_FOR'] ?? $_SERVER['REMOTE_ADDR'] ?? 'unknown';
}

function accountJsonInput() {
    $raw = file_get_contents('php://input');
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

function accountRespond($payload, $httpCode = 200) {
    http_response_code($httpCode);
    header('Content-Type: application/json');
    echo json_encode($payload);
    exit;
}

/**
 * Where to send an account right after a successful login, given its type
 * and (for merchants) verification_status. Single source of truth so
 * login-submit.php, signup-submit.php, and verify-email.php never have to
 * repeat/risk drifting on this logic in three places.
 *
 * - Visitor                       -> /account/           (Task F1's visitor account area)
 * - Merchant, not yet verified     -> /verify/?verify=true&username=..&country=..&email=.. (Task B1's locked entry contract)
 * - Merchant, pending review       -> same /verify/ URL — that page already renders its own
 *                                     "under review" state for a resubmission with status=pending
 * - Merchant, verified             -> /merchant/          (Task E1's merchant dashboard; 'verified'
 *                                     is B2's actual contract value, not 'approved')
 *
 * Checked FIRST, ahead of all of the above: an account with email_verified
 * = 0 (either type) always lands back on the sign-in page with a
 * "check your email" banner and a resend option, never its real
 * destination -- so neither a visitor nor a merchant can reach the
 * verify/account/merchant pages on an email nobody has confirmed yet.
 */
function accountPostLoginRedirect($account) {
    if (empty($account['email_verified'])) {
        return '/signin/?unverified=1&email=' . rawurlencode($account['email']);
    }
    if ($account['account_type'] === 'merchant') {
        if ($account['verification_status'] === 'verified') {
            return '/merchant/';
        }
        return '/verify/?verify=true'
            . '&username=' . rawurlencode($account['username'])
            . '&country=' . rawurlencode($account['country'] ?? '')
            . '&email=' . rawurlencode($account['email']);
    }
    return '/account/';
}
