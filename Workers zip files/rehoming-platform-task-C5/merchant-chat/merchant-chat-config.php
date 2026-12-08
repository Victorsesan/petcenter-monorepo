<?php
/**
 * merchant-chat-config.php
 *
 * TASK-C5 START
 *
 * Shared config, helpers and the token-based access-control layer for the new
 * merchant<->visitor messaging system.
 *
 * This is a NEW file set, separate from the admin support-chat (chat-*.php).
 * Naming convention: every file in this system is prefixed `merchant-chat-`.
 *
 * PRINCIPAL SEMANTICS (deliberate, per Task C5)
 *   The principal is one persistent merchant OR visitor ACCOUNT, not one
 *   anonymous conversation. A token covers that account's whole inbox, every
 *   thread it is part of. Authorization to a specific thread is a second,
 *   separate check (the principal must be one of the thread's two participants).
 *
 * TOKEN CONTRACT (cross-project SHARED CONTRACTS pattern, own implementation)
 *   issue_token($principalType, $principalId)        -> raw token string
 *   verify_token($rawToken)                          -> ['type'=>..,'id'=>..] | null
 *   invalidate_all_tokens($principalType, $id)       -> void
 *   log_audit($principalType, $id, $action, $meta)   -> void
 *   Extra, this task only: revoke_token($rawToken)   -> void (single logout)
 *
 * SECURITY CHOICES (checked against the OWASP Session Management Cheat Sheet)
 *   - 256 bits of entropy from random_bytes(32); OWASP minimum is 64 bits.
 *   - Only a SHA-256 hash of the token is stored; a read-only leak of the
 *     tokens table cannot be replayed. Lookup is by hash, so there is no
 *     string comparison of secrets to time.
 *   - Token travels in the X-Merchant-Chat-Token header (or the request body
 *     for multipart uploads). It is never accepted from the URL query string.
 *   - Idle timeout AND absolute timeout (constants below, adjustable).
 *   - Renewal is throttled so the 2.5s poll loop does not write on every call.
 */

header('Content-Type: application/json');
error_reporting(0);
@ini_set('display_errors', 0);

// ── ADJUSTABLE CONSTANTS (kept together so they are easy to find) ────────
define('MERCHANT_CHAT_TOKEN_IDLE_SECONDS', 60 * 60 * 24);          // 24h with no activity -> token dies
define('MERCHANT_CHAT_TOKEN_ABSOLUTE_SECONDS', 60 * 60 * 24 * 14); // 14 days max, regardless of activity
define('MERCHANT_CHAT_TOKEN_RENEW_AFTER_SECONDS', 300);            // only push idle expiry forward if last seen >5 min ago
define('MERCHANT_CHAT_MAX_MESSAGE_CHARS', 4000);                   // hard cap on one text message
define('MERCHANT_CHAT_SEND_LIMIT', 30);                            // sends per principal ...
define('MERCHANT_CHAT_SEND_WINDOW_SECONDS', 60);                   // ... per this many seconds
define('MERCHANT_CHAT_SESSION_LIMIT', 20);                         // session requests per IP ...
define('MERCHANT_CHAT_SESSION_WINDOW_SECONDS', 600);               // ... per this many seconds

// ── STORAGE LOCATIONS (both folders carry a deny-all .htaccess) ───────────
define('MERCHANT_CHAT_UPLOAD_TEMP_DIR', __DIR__ . '/merchant-chat-uploads-temp/');
define('MERCHANT_CHAT_MEDIA_DIR', __DIR__ . '/merchant-chat-media/');
define('MERCHANT_CHAT_IMAGE_ALLOWED_MIME', ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'image/gif' => 'gif']);
define('MERCHANT_CHAT_IMAGE_MAX_BYTES', 8 * 1024 * 1024);          // 8MB, same ceiling as the admin chat image limit

// ── DB CONNECTION ─────────────────────────────────────────────────────────
// Production uses MySQL with the site-wide DB_* constants from config.php.
// MERCHANT_CHAT_DB_DSN may be defined BEFORE this file loads to point at a
// different PDO DSN (used only for local testing). No query in this system
// uses a MySQL-only function: every timestamp is generated in PHP.
function merchantChatDb() {
    static $db = null;
    if ($db === null) {
        if (defined('MERCHANT_CHAT_DB_DSN')) {
            $db = new PDO(MERCHANT_CHAT_DB_DSN);
        } else {
            require_once __DIR__ . '/config.php'; // site-wide DB_HOST / DB_NAME / DB_USER / DB_PASS
            $db = new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS);
        }
        $db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $db->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    }
    return $db;
}

// Current server time as a DB-ready string (see note above on why not NOW()).
function merchantChatNow($offsetSeconds = 0) {
    return gmdate('Y-m-d H:i:s', time() + $offsetSeconds);
}

// ── RESPONSE / INPUT HELPERS ─────────────────────────────────────────────
// Sends JSON and exits, same call-and-exit shape as chatRespond().
function merchantChatRespond($payload, $httpCode = 200) {
    http_response_code($httpCode);
    echo json_encode($payload);
    exit;
}

// Reads a JSON request body (cached, since php://input can only be read once
// per request and several helpers below need the same body).
function merchantChatJsonInput() {
    static $cached = null;
    if ($cached === null) {
        $decoded = json_decode((string)file_get_contents('php://input'), true);
        $cached = is_array($decoded) ? $decoded : [];
    }
    return $cached;
}

// JSON body first, then regular form POST (used by multipart uploads).
function merchantChatInput() {
    $in = merchantChatJsonInput();
    return !empty($in) ? $in : $_POST;
}

// ── PLATFORM ADAPTERS ────────────────────────────────────────────────────
// The platform's login/registration system is outside this project's scope.
// These three functions are the ONLY places this system touches it. Each is
// wrapped in function_exists() so the platform can define its own version
// before this file loads. Defaults assume a PHP session with account_id and
// account_type ('visitor' | 'merchant'), and an `accounts` table with
// id, account_type, display_name. Confirm both against the real system at
// the integration checkpoint.
if (!function_exists('merchantChatCurrentAccount')) {
    function merchantChatCurrentAccount() {
        if (session_status() !== PHP_SESSION_ACTIVE) @session_start();
        $id = (int)($_SESSION['account_id'] ?? 0);
        $type = $_SESSION['account_type'] ?? '';
        if ($id <= 0 || !in_array($type, ['visitor', 'merchant'], true)) return null;
        return ['type' => $type, 'id' => $id];
    }
}
if (!function_exists('merchantChatAccountDisplayName')) {
    function merchantChatAccountDisplayName($type, $id) {
        $stmt = merchantChatDb()->prepare("SELECT display_name FROM accounts WHERE id = ? AND account_type = ? LIMIT 1");
        $stmt->execute([$id, $type]);
        $name = $stmt->fetchColumn();
        return $name !== false && $name !== null && $name !== '' ? $name : null;
    }
}
if (!function_exists('merchantChatAccountExists')) {
    function merchantChatAccountExists($type, $id) {
        $stmt = merchantChatDb()->prepare("SELECT 1 FROM accounts WHERE id = ? AND account_type = ? LIMIT 1");
        $stmt->execute([$id, $type]);
        return (bool)$stmt->fetchColumn();
    }
}

// ── TOKEN CONTRACT ────────────────────────────────────────────────────────
function merchantChatHashToken($rawToken) {
    return hash('sha256', $rawToken);
}

// Issues a new token for a principal. The raw token is returned ONCE and is
// never stored; only its hash is.
function issue_token($principalType, $principalId) {
    if (!in_array($principalType, ['visitor', 'merchant'], true)) {
        throw new InvalidArgumentException('Invalid principal type');
    }
    $raw = bin2hex(random_bytes(32)); // 64 hex chars = 256 bits
    $idleExpiry = merchantChatNow(MERCHANT_CHAT_TOKEN_IDLE_SECONDS);
    $absExpiry  = merchantChatNow(MERCHANT_CHAT_TOKEN_ABSOLUTE_SECONDS);
    merchantChatDb()->prepare(
        "INSERT INTO merchant_chat_tokens (token_hash, principal_type, principal_id, issued_at, last_seen_at, expires_at, absolute_expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)"
    )->execute([merchantChatHashToken($raw), $principalType, $principalId, merchantChatNow(), merchantChatNow(), $idleExpiry, $absExpiry]);
    log_audit($principalType, $principalId, 'token_issued', ['idle_expires_at' => $idleExpiry, 'absolute_expires_at' => $absExpiry]);
    return $raw;
}

// Returns the principal a raw token belongs to, or null if the token is
// missing, malformed, unknown, revoked, idle-expired or absolute-expired.
function verify_token($rawToken) {
    if (!is_string($rawToken) || !preg_match('/^[a-f0-9]{64}$/', $rawToken)) return null;
    $db = merchantChatDb();
    $hash = merchantChatHashToken($rawToken);
    $now = merchantChatNow();
    $stmt = $db->prepare(
        "SELECT principal_type, principal_id, last_seen_at FROM merchant_chat_tokens
         WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ? AND absolute_expires_at > ? LIMIT 1"
    );
    $stmt->execute([$hash, $now, $now]);
    $row = $stmt->fetch();
    if (!$row) return null;

    // Throttled sliding idle window: only write if last seen a while ago.
    if (strtotime($row['last_seen_at'] . ' UTC') < time() - MERCHANT_CHAT_TOKEN_RENEW_AFTER_SECONDS) {
        $db->prepare("UPDATE merchant_chat_tokens SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?")
           ->execute([$now, merchantChatNow(MERCHANT_CHAT_TOKEN_IDLE_SECONDS), $hash]);
    }
    return ['type' => $row['principal_type'], 'id' => (int)$row['principal_id']];
}

// Revokes ONE token (explicit logout of this browser).
function revoke_token($rawToken) {
    if (!is_string($rawToken) || !preg_match('/^[a-f0-9]{64}$/', $rawToken)) return;
    merchantChatDb()->prepare("UPDATE merchant_chat_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL")
        ->execute([merchantChatNow(), merchantChatHashToken($rawToken)]);
}

// Revokes EVERY token a principal holds, covering the whole inbox in one
// call. This is the function password-change and account-suspension flows
// (Task E2) call.
function invalidate_all_tokens($principalType, $principalId) {
    merchantChatDb()->prepare(
        "UPDATE merchant_chat_tokens SET revoked_at = ? WHERE principal_type = ? AND principal_id = ? AND revoked_at IS NULL"
    )->execute([merchantChatNow(), $principalType, $principalId]);
    log_audit($principalType, $principalId, 'tokens_invalidated_all', []);
}

function log_audit($principalType, $principalId, $action, $meta) {
    try {
        merchantChatDb()->prepare(
            "INSERT INTO merchant_chat_audit_log (principal_type, principal_id, action, meta, ip, created_at) VALUES (?, ?, ?, ?, ?, ?)"
        )->execute([$principalType, $principalId, $action, json_encode($meta), $_SERVER['REMOTE_ADDR'] ?? null, merchantChatNow()]);
    } catch (Exception $e) {
        error_log('merchant-chat audit log failed: ' . $e->getMessage()); // an audit failure must never break the request itself
    }
}

// Reads the raw token off the request: header first (preferred), then the
// request body (multipart uploads). Never the URL query string.
function merchantChatReadToken() {
    $hdr = $_SERVER['HTTP_X_MERCHANT_CHAT_TOKEN'] ?? '';
    if ($hdr !== '') return trim($hdr);
    $in = merchantChatInput();
    return trim((string)($in['sessionToken'] ?? ''));
}

// The single choke point: every endpoint except merchant-chat-session.php
// calls this first and gets either a verified principal or a 401.
function merchantChatRequireAuth() {
    $principal = verify_token(merchantChatReadToken());
    if (!$principal) {
        merchantChatRespond(['success' => false, 'error' => 'Invalid or expired session.', 'code' => 'auth'], 401);
    }
    return $principal;
}

// Loads a thread and confirms the principal is one of its two participants.
// Returns the thread row, or ends the request with 404/403. Used by every
// per-thread endpoint so the participant rule lives in exactly one place.
function merchantChatRequireThread($principal, $threadId) {
    $stmt = merchantChatDb()->prepare("SELECT * FROM merchant_chat_threads WHERE id = ? LIMIT 1");
    $stmt->execute([$threadId]);
    $thread = $stmt->fetch();
    if (!$thread) merchantChatRespond(['success' => false, 'error' => 'Thread not found'], 404);
    $isParticipant =
        ($principal['type'] === 'visitor'  && (int)$thread['visitor_id']  === $principal['id']) ||
        ($principal['type'] === 'merchant' && (int)$thread['merchant_id'] === $principal['id']);
    if (!$isParticipant) {
        log_audit($principal['type'], $principal['id'], 'thread_access_denied', ['threadId' => $threadId]);
        merchantChatRespond(['success' => false, 'error' => 'Not authorized for this thread'], 403);
    }
    return $thread;
}

// Sliding-window rate limiter backed by merchant_chat_rate_limits.
function merchantChatCheckRateLimit($key, $max, $windowSeconds) {
    $db = merchantChatDb();
    $now = time();
    $stmt = $db->prepare("SELECT attempts, window_start FROM merchant_chat_rate_limits WHERE rate_key = ?");
    $stmt->execute([$key]);
    $row = $stmt->fetch();
    if (!$row || strtotime($row['window_start'] . ' UTC') < $now - $windowSeconds) {
        if ($row) {
            $db->prepare("UPDATE merchant_chat_rate_limits SET attempts = 1, window_start = ? WHERE rate_key = ?")->execute([merchantChatNow(), $key]);
        } else {
            $db->prepare("INSERT INTO merchant_chat_rate_limits (rate_key, attempts, window_start) VALUES (?, 1, ?)")->execute([$key, merchantChatNow()]);
        }
        return true;
    }
    if ((int)$row['attempts'] >= $max) return false;
    $db->prepare("UPDATE merchant_chat_rate_limits SET attempts = attempts + 1 WHERE rate_key = ?")->execute([$key]);
    return true;
}

// ── BOT-SCENARIO MESSAGES (interface published for Task E1b) ─────────────
// Scenario keys the system can currently fire. E1b should render its
// settings form FROM this list, so adding a scenario later is a change here
// plus a firing hook, with no settings-UI rewrite.
function getMerchantBotScenarios() {
    return [
        'enquiry_received' => [
            'label'       => 'When a visitor sends their first message',
            'description' => 'Sent once, right after a visitor\'s first message in a new conversation with you. Use {name} for the visitor\'s name.',
        ],
    ];
}

// READ: the merchant's configured message for a scenario, or null when none
// is set. No hardcoded fallback: null means "send nothing".
function getMerchantBotMessage($merchantId, $scenario) {
    $stmt = merchantChatDb()->prepare("SELECT message FROM merchant_chat_bot_settings WHERE merchant_id = ? AND scenario = ? LIMIT 1");
    $stmt->execute([(int)$merchantId, $scenario]);
    $msg = $stmt->fetchColumn();
    return ($msg === false || trim((string)$msg) === '') ? null : $msg;
}

// WRITE: what E1b's settings form calls on save. Empty message clears it.
// Returns true on success, or a string error message on validation failure.
function setMerchantBotMessage($merchantId, $scenario, $message) {
    if (!array_key_exists($scenario, getMerchantBotScenarios())) return 'Unknown scenario';
    $message = trim((string)$message);
    if (mb_strlen($message) > 1000) return 'Message is too long (max 1000 characters)';
    $db = merchantChatDb();
    $db->prepare("DELETE FROM merchant_chat_bot_settings WHERE merchant_id = ? AND scenario = ?")->execute([(int)$merchantId, $scenario]);
    if ($message !== '') {
        $db->prepare("INSERT INTO merchant_chat_bot_settings (merchant_id, scenario, message, updated_at) VALUES (?, ?, ?, ?)")
           ->execute([(int)$merchantId, $scenario, $message, merchantChatNow()]);
    }
    return true;
}

// Same {name} placeholder convention as the admin bot profile.
function merchantChatBotSubstitute($template, $visitorName) {
    return str_replace('{name}', $visitorName ?: 'there', $template);
}

// ── SINGLE-IMAGE STAGING ─────────────────────────────────────────────────
// Same token + JSON sidecar pattern as chat-upload-temp.php, image only.
// Staging tokens are 32 hex chars and are validated against that exact shape
// before they ever touch a file path (path-traversal guard).
function merchantChatValidStageToken($token) {
    return is_string($token) && preg_match('/^[a-f0-9]{32}$/', $token) === 1;
}

// Moves a staged upload into the thread's media folder and returns the
// relative path to store, or null when the token is invalid, expired, or was
// staged by a different principal (an upload token is not transferable).
function merchantChatResolveStagedImage($token, $threadId, $principal) {
    if (!merchantChatValidStageToken($token)) return null;
    $metaFile = MERCHANT_CHAT_UPLOAD_TEMP_DIR . $token . '.json';
    if (!is_file($metaFile)) return null;
    $meta = json_decode((string)@file_get_contents($metaFile), true);
    if (!is_array($meta) || empty($meta['extension']) || !in_array($meta['extension'], array_values(MERCHANT_CHAT_IMAGE_ALLOWED_MIME), true)) return null;
    if (($meta['uploadedBy'] ?? '') !== $principal['type'] . ':' . $principal['id']) return null;
    if (strtotime($meta['expires_at'] . ' UTC') < time()) {
        foreach (glob(MERCHANT_CHAT_UPLOAD_TEMP_DIR . $token . '.*') ?: [] as $f) @unlink($f);
        return null;
    }
    $tempPath = MERCHANT_CHAT_UPLOAD_TEMP_DIR . $token . '.' . $meta['extension'];
    if (!is_file($tempPath)) return null;

    $dir = MERCHANT_CHAT_MEDIA_DIR . (int)$threadId . '/';
    if (!is_dir($dir)) @mkdir($dir, 0755, true);
    $finalName = 'image_' . bin2hex(random_bytes(8)) . '.' . $meta['extension'];
    if (!@rename($tempPath, $dir . $finalName)) return null;
    @chmod($dir . $finalName, 0644);
    @unlink($metaFile);
    return 'merchant-chat-media/' . (int)$threadId . '/' . $finalName;
}

/* TASK-C5 END */
