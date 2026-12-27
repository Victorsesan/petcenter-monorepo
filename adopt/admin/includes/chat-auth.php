<?php
// CHAT-ISSUES TASK-4 (Claude): the password tier is removed. Comments below that mention
// passwords are history; the only second step is the PIN.
/**
 * includes/chat-auth.php
 *
 * Session-token authentication layer for the live chat system.
 * Admin Project #1 — Task 1: Session-Token Base Layer + Endpoint Hardening.
 *
 * THE PROBLEM THIS CLOSES: reopening a chat used to work on email + chat ID
 * alone, and neither was ever treated as a secret — both are guessable or
 * enumerable, so either one leaking was enough to expose a full
 * conversation. From this file forward, email + chat ID is a LOOKUP
 * mechanism only (chat-start.php still uses it to find/create a thread) —
 * it is never, by itself, sufficient to read or write anything in an
 * EXISTING thread. Every read/write endpoint that touches an existing
 * thread now requires a valid session token proving the caller already
 * completed that lookup once and was issued a token for it.
 *
 * principal_id, throughout this file and every caller of it, is always a
 * chat_threads.chat_id (one anonymous chat conversation) — see the "Reuse
 * notes for future adopters" in the Shared Contracts section of
 * Admin-Project-1-Worker-Task-Assignments.md for how a system with
 * persistent accounts should reinterpret principal_id instead.
 *
 * Depends on chat-config.php already being require_once'd by the caller
 * (chatDb(), chatRespond(), etc.) — every chat-*.php endpoint already does
 * this first, per the project's existing convention (rule 7: don't
 * reinvent what already exists).
 *
 * Function signatures below match the Shared Contract exactly:
 *   issue_token(principal_id): token_string
 *   verify_token(token_string, principal_id): bool
 *   invalidate_all_tokens(principal_id): void
 *   log_audit(principal_id, endpoint, result): void
 * The PIN throttle implementation below is the canonical Task 3 integration.
 * It lazily ensures the chat_auth table, enforces exponential lockout, and
 * records PIN verification outcomes through the shared audit log. It is not a
 * placeholder or always-allowed stub.
 *
 * chat_session_token TABLE and chat_auth_audit_log TABLE — lazily ensured
 * by pcw_session_token_table_ensure() / pcw_audit_log_table_ensure() below,
 * called from issue_token()/verify_token()/invalidate_all_tokens() and
 * log_audit() respectively. The standalone one-time setup script
 * chat-session-token-setup.php (same CREATE TABLE IF NOT EXISTS /
 * delete-after-running pattern as chat-setup.php) is NOT needed at runtime
 * once this file is loaded; it must be removed from the public web root
 * per main-report.md security guidance (one-time setup scripts are security
 * exposures left reachable indefinitely).
 */

// TASK-1 START — token lifetime constants
// Two independent expiries, per the Task 1 Recommended Enhancements
// (adopted — see Task-1-Completion.md "Enhancement Decisions"): a sliding
// idle expiry that resets on every successful verify_token() call, capped
// by a hard absolute ceiling from the moment of issuance that NO amount of
// activity can extend past. This means a token that's actively polled
// forever still dies eventually, while a token that's merely idle for a
// while (customer reading, not sending) doesn't die mid-session.
define('CHAT_TOKEN_TTL_IDLE_SECONDS', 60 * 60 * 4);       // 4 hours of inactivity
define('CHAT_TOKEN_TTL_ABSOLUTE_SECONDS', 60 * 60 * 24);  // 24 hour hard ceiling from issuance
// TASK-1 END

// TASK-1 START — issue_token()
/**
 * Issues a new opaque, cryptographically random session token for a
 * principal and stores only its SHA-256 hash server-side. The raw token is
 * returned ONCE for the client to store (e.g. localStorage, alongside the
 * existing pc_chat_active_id key) — it is never persisted anywhere in
 * recoverable form, matching how chatIsAdminAuthenticated() already
 * compares tokens without ever storing the admin token itself outside
 * .env.
 *
 * Deliberately opaque + DB-backed rather than a JWT (Recommended
 * Enhancement, adopted): a DB-backed token gets real revocation for free
 * (invalidate_all_tokens() just deletes rows) instead of needing a second
 * subsystem (a JWT blocklist) to fake revocation on top of a format that's
 * valid-until-expiry by design.
 */
function issue_token($principal_id) {
    pcw_session_token_table_ensure();
    $db = chatDb();
    $raw = bin2hex(random_bytes(32)); // 64 hex chars — 256 bits of entropy, opaque and unguessable
    $hash = hash('sha256', $raw);     // see "Why SHA-256, not bcrypt/Argon2" note below verify_token()
    $stmt = $db->prepare(
        "INSERT INTO chat_session_token (token_hash, principal_id, issued_at, expires_at)
         VALUES (?, ?, NOW(), DATE_ADD(NOW(), INTERVAL ? SECOND))"
    );
    // CHAT-ISSUES TASK-1A (Claude), issue 38: expiry is computed by the database clock.
    $stmt->execute([$hash, $principal_id, CHAT_TOKEN_TTL_ABSOLUTE_SECONDS]);

    log_audit($principal_id, 'issue_token', 'issued');

    return $raw;
}
// TASK-1 END

// TASK-1 START — verify_token()
/**
 * Why SHA-256 here and NOT the same slow/salted algorithm Task 5a will use
 * for passwords (this was a Recommended Enhancement — "store as a hash
 * using the same hash/verify helper Task 5a will use for passwords" —
 * that this implementation deliberately MODIFIES; see Task-1-Completion.md
 * "Enhancement Decisions" for the full reasoning, summarized here):
 * a session token is already a 256-bit cryptographically random secret
 * with no brute-forceable structure, looked up by an exact WHERE
 * token_hash = ? match on every single poll request (every 2.5s per open
 * chat panel) — SHA-256 is the correct tool for that: fast, deterministic,
 * and the token's own entropy (not hash slowness) is what makes it
 * unguessable. A password is the opposite case: low-entropy, human-chosen,
 * and exactly why it needs a deliberately SLOW, salted algorithm
 * (password_hash()'s bcrypt/Argon2i, confirmed still current best practice
 * via web search) to resist offline brute force. Sharing one "helper"
 * between these two would either make every poll request pathologically
 * slow (running bcrypt every 2.5 seconds) or make password storage
 * brute-forceable (running fast SHA-256 on a low-entropy secret) —
 * genuinely the wrong tool for one of the two jobs no matter which
 * algorithm was picked. Task 5a should use PHP's own password_hash()/
 * password_verify() independently, not this function.
 *
 * Validates that a token exists, is unexpired, and belongs to the given
 * principal. On a successful verification, also refreshes the token's
 * idle window (capped by the absolute ceiling from original issuance) so
 * an actively-used token doesn't die out from under an open conversation,
 * while a genuinely abandoned one still expires on schedule.
 */
function verify_token($token_string, $principal_id) {
    if ($token_string === '' || $token_string === null || $principal_id === '' || $principal_id === null) {
        pcw_audit_log_table_ensure();
        log_audit($principal_id ?: 'unknown', 'verify_token', 'missing_input');
        return false;
    }

    pcw_session_token_table_ensure();
    $db = chatDb();
    $hash = hash('sha256', $token_string);

    $stmt = $db->prepare(
        "SELECT id FROM chat_session_token
         WHERE token_hash = ? AND principal_id = ? AND expires_at > NOW()
         LIMIT 1"
    );
    $stmt->execute([$hash, $principal_id]);
    $row = $stmt->fetch();

    if (!$row) {
        log_audit($principal_id, 'verify_token', 'invalid_or_expired');
        return false;
    }

    // Sliding idle expiry, never extended past the absolute ceiling computed
    // from the token's original issued_at.
    // CHAT-ISSUES TASK-1A (Claude), issue 38: both sides are computed in the database.
    $db->prepare(
        "UPDATE chat_session_token
         SET expires_at = LEAST(DATE_ADD(NOW(), INTERVAL ? SECOND), DATE_ADD(issued_at, INTERVAL ? SECOND))
         WHERE id = ?"
    )->execute([CHAT_TOKEN_TTL_IDLE_SECONDS, CHAT_TOKEN_TTL_ABSOLUTE_SECONDS, $row['id']]);

    /* No audit row on the success path — pending item 5 of
       Task-1-Completion.md. Every successful poll used to write one
       chat_auth_audit_log row (~1,400/hour per open chat, with no
       pruning). Only failures and state-changing events are logged now:
       'missing_input'/'invalid_or_expired' below, plus issue/revoke/lock/
       tier events via log_audit() in this file and the PIN/password
       tiers. Legacy 'verified' rows may still exist in the table; Task 7's
       chatFetchAuditBadges() excludes verify_token rows entirely, so they
       are inert. To restore success logging, re-add the log_audit()
       call for a 'verify_token'/'verified' result here. */
    return true;
}
// TASK-1 END

// TASK-1 START — invalidate_all_tokens()
/**
 * Revokes every outstanding token for a principal. Required by Task 4 (on
 * lock trigger), Task 5a (on password set/change), and Task 6 (on
 * successful password reset) — without this, an already-open second tab
 * or a leaked token stays valid past a lock/password-change, which
 * defeats the entire point of those actions.
 *
 * Implemented as a real DELETE, not a soft "revoked_at" flag: the Shared
 * Contract's chat_session_token shape is exactly token_hash, principal_id,
 * issued_at, expires_at — no revoked_at column — so a row's mere
 * existence in an unexpired state IS its validity. Deleting the row is
 * therefore the correct (and only) way to revoke under the published
 * shape, with zero schema deviation to flag.
 */
function invalidate_all_tokens($principal_id) {
    pcw_session_token_table_ensure();
    $db = chatDb();
    $db->prepare("DELETE FROM chat_session_token WHERE principal_id = ?")
       ->execute([$principal_id]);
    log_audit($principal_id, 'invalidate_all_tokens', 'revoked_all');
}
// TASK-1 END

// CHAT-ISSUES TASK-3 (Claude), issue 32: logout revokes only the presented token, so other
// signed-in devices stay signed in. Returns true if a token was removed.
function revoke_token($token_string, $principal_id) {
    pcw_session_token_table_ensure();
    $st = chatDb()->prepare('DELETE FROM chat_session_token WHERE token_hash = ? AND principal_id = ?');
    $st->execute([hash('sha256', $token_string), $principal_id]);
    if ($st->rowCount() < 1) return false;
    log_audit($principal_id, 'logout', 'logout');
    return true;
}

// TASK-1 START — log_audit()
/**
 * Writes one audit row per verification failure and per state-changing
 * auth event (called automatically by issue_token()/
 * invalidate_all_tokens() and by the PIN/password tier helpers above — no
 * other file needs to call those events manually). A successful
 * verify_token() poll deliberately writes no row: polling is
 * high-frequency and would grow the table without bound (pending item 5
 * of Task-1-Completion.md). This function is also available for any later
 * task to log its own auth-state changes through this same
 * function (e.g. Task 3 logging a 'pin_set' result, Task 5a logging a
 * 'password_set' result, Task 4 logging a 'locked' result) so every
 * auth-related state change in this project lands in one place.
 *
 * This is what makes Task 7's admin-facing auth-state badge (none / PIN
 * set / password set / currently locked / verified-this-session) possible
 * at all — it's explicitly scoped as read-only display work sourced
 * entirely from this table, with no logging of its own.
 *
 * Required, non-optional per the task brief: every downstream lock/
 * password/reset action depends on invalidate_all_tokens() existing, and
 * Task 7's whole feature depends on this table existing and being
 * populated from day one — not something to add later once it's "needed."
 */
function log_audit($principal_id, $endpoint, $result) {
    pcw_audit_log_table_ensure();
    $db = chatDb();
    $db->prepare(
        "INSERT INTO chat_auth_audit_log (principal_id, endpoint, result, created_at) VALUES (?, ?, ?, NOW())"
    )->execute([$principal_id !== null && $principal_id !== '' ? $principal_id : 'unknown', $endpoint, $result]);
}
// TASK-1 END

// TASK-1 START — chatRequireSessionToken()
/**
 * The single gate every hardened customer-facing chat endpoint below
 * calls, mirroring how chatRequireAdmin() (chat-config.php) is the single
 * gate every admin endpoint already calls — same pattern, same shape,
 * different tier. On failure, responds 401 and halts via chatRespond(),
 * exactly like chatRequireAdmin() does.
 *
 * $providedToken is passed in explicitly by the calling endpoint (pulled
 * from wherever that endpoint already parses its input — chatJsonInput(),
 * $_POST, or $_GET, depending on the file) rather than this function
 * guessing at superglobals itself, since different endpoints in this
 * project take GET vs POST vs JSON-body input inconsistently already.
 * Falls back to the X-Chat-Token header if no token was explicitly passed,
 * mirroring chatIsAdminAuthenticated()'s own dual POST-field/header
 * pattern for the admin token.
 */
function chatRequireSessionToken($principal_id, $providedToken = null) {
    $token = ($providedToken !== null && $providedToken !== '')
        ? $providedToken
        : ($_SERVER['HTTP_X_CHAT_TOKEN'] ?? '');

    if ($token === '' || !verify_token($token, $principal_id)) {
        chatRespond([
            'success' => false,
            'error'   => 'A valid chat session is required. Please reopen this chat from the start screen.',
            'code'    => 'SESSION_REQUIRED',
        ], 401);
    }
    // CHAT-ISSUES TASK-6A (Claude), issue 21: every read and write obeys the conversation lock.
    if (chat_lock_is_locked($principal_id)) {
        chatRespond([
            'success' => false,
            'error'   => 'This conversation is locked. Enter your PIN to continue.',
            'code'    => 'CHAT_LOCKED',
        ], 423);
    }
}
// TASK-1 END

// CHAT-ISSUES TASK-6A (Claude) START: the conversation lock, decided by the database clock.
/**
 * True if the chat is locked. Engages the lock first when the delay since the panel closed has
 * passed. Tokens are kept (all of them are refused while locked), so that unlock can require
 * one; unlock and sign-in then revoke them.
 */
function chat_lock_is_locked($principal_id): bool {
    $db = chatDb();
    try {
        $st = $db->prepare('SELECT enabled, locked FROM chat_lock_prefs WHERE principal_id = ?');
        $st->execute([$principal_id]);
        $row = $st->fetch();
    } catch (PDOException $e) {
        if ($e->getCode() === '42S02') return false; // the lock has never been used: no table yet
        throw $e;
    }
    if (!$row || (!$row['enabled'] && !$row['locked'])) return false;
    // A lock cannot exist without a PIN to undo it.
    if (!chat_requires_pin($principal_id)) { chat_lock_reset($principal_id); return false; }
    if ($row['locked']) return true;

    $due = $db->prepare("UPDATE chat_lock_prefs SET locked = 1
        WHERE principal_id = ? AND enabled = 1 AND locked = 0 AND panel_closed_at IS NOT NULL
          AND (mode = 'immediate' OR panel_closed_at <= DATE_SUB(NOW(), INTERVAL delay_seconds SECOND))");
    $due->execute([$principal_id]);
    if ($due->rowCount() > 0) { log_audit($principal_id, 'chat-lock', 'locked'); return true; }
    // A parallel request may have engaged it between the two statements.
    $st->execute([$principal_id]);
    $row = $st->fetch();
    return $row && $row['locked'];
}

/** Switches the lock off completely (the PIN was removed). */
function chat_lock_reset($principal_id): void {
    try {
        chatDb()->prepare('UPDATE chat_lock_prefs SET enabled = 0, locked = 0, panel_closed_at = NULL WHERE principal_id = ?')
            ->execute([$principal_id]);
    } catch (PDOException $e) {
        if ($e->getCode() !== '42S02') throw $e;
    }
}

/**
 * Issue 22: called after a correct PIN at sign-in, before the new token is issued. If a lock is
 * engaged or counting down, older sessions are revoked so that clearing it does not reopen them.
 */
function chat_lock_release_for_sign_in($principal_id): void {
    try {
        $st = chatDb()->prepare('UPDATE chat_lock_prefs SET locked = 0, panel_closed_at = NULL
            WHERE principal_id = ? AND (locked = 1 OR panel_closed_at IS NOT NULL)');
        $st->execute([$principal_id]);
    } catch (PDOException $e) {
        if ($e->getCode() === '42S02') return;
        throw $e;
    }
    if ($st->rowCount() > 0) {
        invalidate_all_tokens($principal_id);
        log_audit($principal_id, 'chat-verify-code', 'unlocked');
    }
}
// CHAT-ISSUES TASK-6A (Claude) END

// TASK-3 START — PIN authentication tier
if (!defined('CHAT_PIN_FREE_ATTEMPTS')) define('CHAT_PIN_FREE_ATTEMPTS', 3);
if (!defined('CHAT_PIN_MAX_DELAY_SECONDS')) define('CHAT_PIN_MAX_DELAY_SECONDS', 900);
function pcw_pin_table_ensure(): void {
    $db = chatDb();
    $db->exec("CREATE TABLE IF NOT EXISTS chat_auth (
        id INT AUTO_INCREMENT PRIMARY KEY,
        principal_id VARCHAR(20) NOT NULL,
        auth_tier ENUM('none','pin','password') NOT NULL DEFAULT 'none',
        secret_hash VARCHAR(255) NULL,
        salt VARCHAR(255) NULL,
        failed_attempts INT NOT NULL DEFAULT 0,
        locked_until TIMESTAMP NULL DEFAULT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_principal (principal_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}
function pcw_session_token_table_ensure(): void {
    $db = chatDb();
    $db->exec("CREATE TABLE IF NOT EXISTS chat_session_token (
        id            INT AUTO_INCREMENT PRIMARY KEY,
        token_hash    CHAR(64) NOT NULL,
        principal_id  VARCHAR(20) NOT NULL,
        issued_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        expires_at    TIMESTAMP NOT NULL,
        INDEX (token_hash),
        INDEX (principal_id),
        INDEX (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}
function pcw_audit_log_table_ensure(): void {
    $db = chatDb();
    $db->exec("CREATE TABLE IF NOT EXISTS chat_auth_audit_log (
        id            INT AUTO_INCREMENT PRIMARY KEY,
        principal_id  VARCHAR(20) NOT NULL,
        endpoint      VARCHAR(100) NOT NULL,
        result        VARCHAR(50) NOT NULL,
        created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX (principal_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}
function chat_get_auth_row($principal_id) {
    pcw_pin_table_ensure();
    // CHAT-ISSUES TASK-1A (Claude): lock time left is measured by the database clock.
    $stmt=chatDb()->prepare('SELECT *, TIMESTAMPDIFF(SECOND, NOW(), locked_until) AS locked_seconds_left FROM chat_auth WHERE principal_id = ? LIMIT 1');
    $stmt->execute([$principal_id]); return $stmt->fetch() ?: null;
}
function check_pin_throttle($principal_id) {
    $row=chat_get_auth_row($principal_id);
    if (!$row || $row['auth_tier'] !== 'pin') return ['allowed'=>true,'delay_seconds'=>0];
    if ((int)$row['locked_seconds_left'] > 0)
        return ['allowed'=>false,'delay_seconds'=>(int)$row['locked_seconds_left']];
    return ['allowed'=>true,'delay_seconds'=>0];
}
// CHAT-ISSUES TASK-2C (Claude), issue 25: every PIN check is counted BEFORE the PIN is compared,
// in one statement that matches no row while a delay is running. A correct PIN then
// clears the count.
function claim_pin_attempt($principal_id) {
    $free = (int)CHAT_PIN_FREE_ATTEMPTS; $max = (int)CHAT_PIN_MAX_DELAY_SECONDS;
    // MariaDB/MySQL assign left to right: locked_until reads the old failed_attempts.
    $st = chatDb()->prepare("UPDATE chat_auth SET
        locked_until = IF(failed_attempts + 1 > $free,
            DATE_ADD(NOW(), INTERVAL LEAST($max, POW(2, LEAST(failed_attempts + 1 - $free, 30))) SECOND), NULL),
        failed_attempts = failed_attempts + 1
        WHERE principal_id = ? AND (locked_until IS NULL OR locked_until <= NOW())");
    $st->execute([$principal_id]);
    return $st->rowCount() > 0;
}
function reset_pin_failures($principal_id) {
    chatDb()->prepare('UPDATE chat_auth SET failed_attempts=0, locked_until=NULL WHERE principal_id=?')->execute([$principal_id]);
    log_audit($principal_id, 'pin_verify', 'tier_verified');
}
function verify_pin($principal_id,$pin) {
    $row=chat_get_auth_row($principal_id);
    if (!$row || $row['auth_tier'] !== 'pin' || !$row['secret_hash']) return false;
    if (!claim_pin_attempt($principal_id)) return false; // a delay is running: do not compare
    $ok=password_verify((string)$pin,$row['secret_hash']);
    if ($ok) reset_pin_failures($principal_id); else log_audit($principal_id, 'pin_verify', 'failed');
    return $ok;
}

function set_pin($principal_id,$pin) {
    pcw_pin_table_ensure(); $hash=password_hash((string)$pin,PASSWORD_DEFAULT);
    chatDb()->prepare("INSERT INTO chat_auth (principal_id,auth_tier,secret_hash,failed_attempts,locked_until) VALUES (?,'pin',?,0,NULL) ON DUPLICATE KEY UPDATE auth_tier='pin',secret_hash=VALUES(secret_hash),failed_attempts=0,locked_until=NULL")->execute([$principal_id,$hash]);
    invalidate_all_tokens($principal_id); log_audit($principal_id,'pin_set','pin_set');
}
function remove_pin($principal_id) {
    pcw_pin_table_ensure(); chatDb()->prepare("UPDATE chat_auth SET auth_tier='none',secret_hash=NULL,failed_attempts=0,locked_until=NULL WHERE principal_id=?")->execute([$principal_id]);
    chat_lock_reset($principal_id); // CHAT-ISSUES TASK-6A (Claude): no lock without a PIN
    invalidate_all_tokens($principal_id); log_audit($principal_id,'pin_remove','pin_removed');
}
function chat_requires_pin($principal_id) {
    $row=chat_get_auth_row($principal_id); return $row && $row['auth_tier']==='pin';
}
// TASK-3 END

// CHAT-ISSUES TASK-2A (Claude) START - emailed one-time codes (issues 6, 34, 49).
// Written to be reused: Task 5A (forgotten PIN) calls the same functions with its own $purpose.
// The browser holds a random request id; only its SHA-256 and a password_hash() of the code are stored.
// Every time comparison is done by the database clock.
function pcw_code_table_ensure(): void {
    chatDb()->exec("CREATE TABLE IF NOT EXISTS chat_email_codes (
        id           INT AUTO_INCREMENT PRIMARY KEY,
        request_hash CHAR(64) NOT NULL,
        purpose      VARCHAR(20) NOT NULL,
        email        VARCHAR(255) NOT NULL,
        ip           VARCHAR(45) NOT NULL,
        code_hash    VARCHAR(255) NOT NULL,
        payload      TEXT NOT NULL,
        attempts     INT NOT NULL DEFAULT 0,
        created_at   DATETIME NOT NULL,
        expires_at   DATETIME NOT NULL,
        verified_at  DATETIME NULL,
        used_at      DATETIME NULL,
        UNIQUE KEY uniq_request (request_hash),
        INDEX (email, created_at),
        INDEX (ip, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}

/**
 * Creates a code and hands it to $send($email, $code): bool.
 * Returns ['ok'=>true,'requestId'=>...] or ['ok'=>false,'reason'=>'limit'|'send_failed'].
 * A code that could not be sent is deleted again, so a mail failure changes nothing.
 */
function chat_code_create(string $purpose, string $email, array $payload, callable $send): array {
    pcw_code_table_ensure();
    $db = chatDb();
    $ip = chatClientIp();
    $email = trim($email);
    $db->exec('DELETE FROM chat_email_codes WHERE created_at < DATE_SUB(NOW(), INTERVAL 1 DAY)');

    // Named locks make "count, then insert" atomic, so parallel requests cannot pass the limits.
    // Always taken in the same order (IP, then email) so two requests cannot deadlock.
    $locks = ['pcw_code_ip_' . md5($ip), 'pcw_code_em_' . md5(strtolower($email))];
    $held = [];
    $id = null;
    try {
        foreach ($locks as $name) {
            $st = $db->prepare('SELECT GET_LOCK(?, 5)');
            $st->execute([$name]);
            if ((int)$st->fetchColumn() !== 1) return ['ok' => false, 'reason' => 'limit'];
            $held[] = $name;
        }
        $st = $db->prepare('SELECT COUNT(*) FROM chat_email_codes WHERE email = ? AND created_at > DATE_SUB(NOW(), INTERVAL 1 HOUR)');
        $st->execute([$email]);
        if ((int)$st->fetchColumn() >= CHAT_CODE_PER_EMAIL_PER_HOUR) return ['ok' => false, 'reason' => 'limit'];
        $st = $db->prepare('SELECT COUNT(*) FROM chat_email_codes WHERE ip = ? AND created_at > DATE_SUB(NOW(), INTERVAL ? SECOND)');
        $st->execute([$ip, CHAT_CODE_IP_WINDOW_SECONDS]);
        if ((int)$st->fetchColumn() >= CHAT_CODE_PER_IP) return ['ok' => false, 'reason' => 'limit'];

        $requestId = bin2hex(random_bytes(32));
        $code = str_pad((string)random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        $db->prepare(
            'INSERT INTO chat_email_codes (request_hash, purpose, email, ip, code_hash, payload, created_at, expires_at)
             VALUES (?, ?, ?, ?, ?, ?, NOW(), DATE_ADD(NOW(), INTERVAL ? SECOND))'
        )->execute([hash('sha256', $requestId), $purpose, $email, $ip, password_hash($code, PASSWORD_DEFAULT),
                    json_encode($payload), CHAT_CODE_TTL_SECONDS]);
        $id = $db->lastInsertId();
    } finally {
        foreach ($held as $name) $db->prepare('SELECT RELEASE_LOCK(?)')->execute([$name]);
    }

    if (!$send($email, $code)) {
        $db->prepare('DELETE FROM chat_email_codes WHERE id = ?')->execute([$id]);
        return ['ok' => false, 'reason' => 'send_failed'];
    }
    return ['ok' => true, 'requestId' => $requestId];
}

function chat_code_row(string $purpose, string $requestId): ?array {
    pcw_code_table_ensure();
    $st = chatDb()->prepare('SELECT * FROM chat_email_codes WHERE request_hash = ? AND purpose = ? LIMIT 1');
    $st->execute([hash('sha256', $requestId), $purpose]);
    return $st->fetch() ?: null;
}

/**
 * Checks a code. Works once. Returns ['status'=>'ok','row'=>...], ['status'=>'wrong','triesLeft'=>n]
 * or ['status'=>'dead'] (unknown, expired, already used or out of tries).
 */
function chat_code_verify(string $purpose, string $requestId, string $code): array {
    $row = chat_code_row($purpose, $requestId);
    if (!$row) return ['status' => 'dead'];
    $db = chatDb();
    // The try is counted before the code is compared, in one statement, so parallel guesses cannot exceed the limit.
    $st = $db->prepare('UPDATE chat_email_codes SET attempts = attempts + 1
                        WHERE id = ? AND verified_at IS NULL AND expires_at > NOW() AND attempts < ?');
    $st->execute([$row['id'], CHAT_CODE_MAX_TRIES]);
    if ($st->rowCount() !== 1) return ['status' => 'dead'];

    if (!password_verify($code, $row['code_hash'])) {
        $st = $db->prepare('SELECT attempts FROM chat_email_codes WHERE id = ?');
        $st->execute([$row['id']]);
        $left = CHAT_CODE_MAX_TRIES - (int)$st->fetchColumn();
        return $left > 0 ? ['status' => 'wrong', 'triesLeft' => $left] : ['status' => 'dead'];
    }
    $st = $db->prepare('UPDATE chat_email_codes SET verified_at = NOW() WHERE id = ? AND verified_at IS NULL');
    $st->execute([$row['id']]);
    return $st->rowCount() === 1 ? ['status' => 'ok', 'row' => $row] : ['status' => 'dead'];
}

/** A request whose code was already accepted and is waiting for the next step (the PIN). */
function chat_code_verified_row(string $purpose, string $requestId): ?array {
    pcw_code_table_ensure();
    $st = chatDb()->prepare('SELECT * FROM chat_email_codes WHERE request_hash = ? AND purpose = ? AND used_at IS NULL
                             AND verified_at > DATE_SUB(NOW(), INTERVAL ? SECOND) LIMIT 1');
    $st->execute([hash('sha256', $requestId), $purpose, CHAT_CODE_TTL_SECONDS]);
    return $st->fetch() ?: null;
}

/** Spends a verified request. True for exactly one caller. */
function chat_code_consume($id): bool {
    $st = chatDb()->prepare('UPDATE chat_email_codes SET used_at = NOW() WHERE id = ? AND verified_at IS NOT NULL AND used_at IS NULL');
    $st->execute([$id]);
    return $st->rowCount() === 1;
}
// CHAT-ISSUES TASK-2A (Claude) END
