<?php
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
}
// TASK-1 END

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
// INTEGRATOR FIX (merge-conflict resolution — this copy was the PIN-only
// reconstruction; three functions below were extended to also cover the
// 'password' auth tier, and one new function was added, so that
// chat-password-auth.php's password-tier login/throttle/reset flow and
// chat-start.php's password-tier entry gate both work correctly against
// this same chat_auth table. See chat-start.php's own INTEGRATOR FIX for
// the matching gate change this depends on.
function check_pin_throttle($principal_id) {
    $row=chat_get_auth_row($principal_id);
    if (!$row || ($row['auth_tier'] !== 'pin' && $row['auth_tier'] !== 'password')) return ['allowed'=>true,'delay_seconds'=>0];
    if ((int)$row['locked_seconds_left'] > 0)
        return ['allowed'=>false,'delay_seconds'=>(int)$row['locked_seconds_left']];
    return ['allowed'=>true,'delay_seconds'=>0];
}
function record_pin_failure($principal_id) {
    $db=chatDb(); $row=chat_get_auth_row($principal_id); if (!$row) return;
    $failures=(int)$row['failed_attempts']+1; $delay=null;
    if ($failures > CHAT_PIN_FREE_ATTEMPTS) {
        $delay=min(CHAT_PIN_MAX_DELAY_SECONDS, 1 << min($failures-CHAT_PIN_FREE_ATTEMPTS,30));
    }
    // CHAT-ISSUES TASK-1A (Claude): a null delay gives a null locked_until (no lockout yet).
    $db->prepare('UPDATE chat_auth SET failed_attempts=?, locked_until=DATE_ADD(NOW(), INTERVAL ? SECOND) WHERE principal_id=?')->execute([$failures,$delay,$principal_id]);
    // Logs the real tier instead of hardcoding 'pin_verify' — a failed
    // password attempt was previously mislabeled, which would corrupt
    // Task 7's admin-facing auth-state badge for password-protected threads.
    log_audit($principal_id, $row['auth_tier'] === 'password' ? 'password_verify' : 'pin_verify', 'failed');
}
function reset_pin_failures($principal_id) {
    $row=chat_get_auth_row($principal_id); // read before clearing, purely so the audit label below is correct
    chatDb()->prepare('UPDATE chat_auth SET failed_attempts=0, locked_until=NULL WHERE principal_id=?')->execute([$principal_id]);
    $tier = $row['auth_tier'] ?? null;
    log_audit($principal_id, $tier === 'password' ? 'password_verify' : 'pin_verify', 'tier_verified');
}
function verify_pin($principal_id,$pin) {
    $row=chat_get_auth_row($principal_id);
    if (!$row || $row['auth_tier'] !== 'pin' || !$row['secret_hash']) return false;
    $ok=password_verify((string)$pin,$row['secret_hash']);
    if ($ok) reset_pin_failures($principal_id); else record_pin_failure($principal_id);
    return $ok;
}
/**
 * was_temp_password_just_consumed()
 * INTEGRATOR FIX: Task 6's forced-password-reset flow calls
 * chat-password-auth.php's action=set immediately after a temp password
 * verifies, with no "current password" field in that UI at all (the
 * customer only knows the now-consumed temp password). If action=set
 * ever requires the caller's current password to change an EXISTING one
 * (a reasonable hardening that may already be applied elsewhere in this
 * project), that check must be exempted for a reset that just happened,
 * or the forced-reset flow breaks with no way to proceed.
 * is_temp_password_pending() cannot be reused for this exemption — it
 * reports used_at IS NULL (still pending), and by the time action=set
 * runs, consume_temp_password() has already flipped that to used, so it
 * would always read false here. This checks the opposite condition: was
 * THIS principal's temp password consumed within a short, fixed grace
 * window (2 minutes — long enough for one normal verify->set round
 * trip, short enough it can't be revisited later as a standing bypass).
 */
function was_temp_password_just_consumed($principal_id) {
    ensure_chat_password_resets_table();
    $db = chatDb();
    $stmt = $db->prepare(
        // CHAT-ISSUES TASK-1A (Claude): age measured by the database clock.
        'SELECT used_at, TIMESTAMPDIFF(SECOND, used_at, NOW()) AS used_age FROM chat_password_resets WHERE principal_id = ? AND used_at IS NOT NULL ORDER BY requested_at DESC LIMIT 1'
    );
    $stmt->execute([$principal_id]);
    $row = $stmt->fetch();
    if (!$row || $row['used_at'] === null) {
        return false;
    }
    return (int)$row['used_age'] <= 120;
}
function set_pin($principal_id,$pin) {
    pcw_pin_table_ensure(); $hash=password_hash((string)$pin,PASSWORD_DEFAULT);
    chatDb()->prepare("INSERT INTO chat_auth (principal_id,auth_tier,secret_hash,failed_attempts,locked_until) VALUES (?,'pin',?,0,NULL) ON DUPLICATE KEY UPDATE auth_tier='pin',secret_hash=VALUES(secret_hash),failed_attempts=0,locked_until=NULL")->execute([$principal_id,$hash]);
    invalidate_all_tokens($principal_id); log_audit($principal_id,'pin_set','pin_set');
}
function remove_pin($principal_id) {
    pcw_pin_table_ensure(); chatDb()->prepare("UPDATE chat_auth SET auth_tier='none',secret_hash=NULL,failed_attempts=0,locked_until=NULL WHERE principal_id=?")->execute([$principal_id]);
    invalidate_all_tokens($principal_id); log_audit($principal_id,'pin_remove','pin_removed');
}
function chat_requires_pin($principal_id) {
    $row=chat_get_auth_row($principal_id); return $row && $row['auth_tier']==='pin';
}
// TASK-3 END

/**
 * generate_temp_password()
 * Produces a random, human-typeable temporary password for the reset
 * flow. Uses random_int() (CSPRNG-backed) rather than mt_rand(), and
 * excludes visually ambiguous characters (0/O, 1/l/I) since this string
 * has to be read from an email and typed back in by hand. At the
 * project's chosen length (14), against this 55-character alphabet,
 * that's 14 * log2(55) ~= 81 bits of entropy -- well above the
 * 12-character minimum the CEO's password policy requires, and far
 * beyond what's brute-forceable inside the temp password's short
 * expiry window.
 *
 * @param int $length Number of characters to generate (default 14).
 * @return string
 */
function generate_temp_password(int $length = 14): string
{
    $alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    $max = strlen($alphabet) - 1;
    $password = '';
    for ($i = 0; $i < $length; $i++) {
        $password .= $alphabet[random_int(0, $max)];
    }
    return $password;
}

/**
 * set_password_secret_hash()
 * The ONLY write Task 6 performs against the chat_auth table itself,
 * exactly matching the Shared Contract's limit. Called once per issued
 * reset, from chat-password-reset-request.php.
 *
 * @param string $principalId
 * @param string $secretHash  Output of password_hash() -- never the
 *                             plaintext temp password.
 * @return void
 */
function set_password_secret_hash(string $principalId, string $secretHash): void
{
    $db = chatDb();
    $stmt = $db->prepare('UPDATE chat_auth SET secret_hash = ?, updated_at = NOW() WHERE principal_id = ?');
    $stmt->execute([$secretHash, $principalId]);
}

/**
 * check_pin_throttle_reset_exempt()
 * Named, greppable stand-in for check_pin_throttle() that the password
 * reset-request flow calls instead of the real throttle. Always reports
 * "allowed" -- an active PIN/password throttle must never block the
 * recovery flow itself (a self-service recovery path that can be
 * throttled defeats its own purpose). Exists purely so that exemption is
 * explicit in code rather than an easy-to-miss "we just never call the
 * throttle here" -- a future edit that accidentally wires
 * check_pin_throttle() into the reset-request endpoint would be an
 * obvious, visible regression against this function's presence.
 *
 * Every other caller in the codebase must keep calling
 * check_pin_throttle() directly, unmodified -- this function must never
 * be used anywhere except the reset-request flow.
 *
 * @param string $principalId Unused -- kept to mirror check_pin_throttle()'s
 *                             signature so the two stay interchangeable.
 * @return array{allowed: bool, delay_seconds: int}
 */
function check_pin_throttle_reset_exempt(string $principalId): array
{
    return ['allowed' => true, 'delay_seconds' => 0];
}

/**
 * is_temp_password_pending()
 * Reports whether a principal's CURRENT chat_auth.secret_hash is still
 * an unused, unexpired temp password issued by the reset flow, versus a
 * normal standing password. This does not verify any password itself --
 * it only answers "is the secret currently sitting in chat_auth a
 * pending reset, or not."
 *
 * INTEGRATION DEPENDENCY FOR TASK 5A (flagged in Task-6-Completion.md,
 * not built by Task 6 -- outside this task's Scope Lock): whichever file
 * performs password_verify() against chat_auth.secret_hash for a login
 * attempt must, immediately after a successful verify, call this
 * function. If it returns is_temp = true, the login just succeeded using
 * a temp password: that endpoint must call consume_temp_password() below
 * and require the user to set a new password before granting full
 * access, rather than treating it as a normal successful login. This
 * satisfies the task requirement to "force a password change on next
 * successful login" with the temp password, without Task 6 needing to
 * touch Task 5a's login-verification file.
 *
 * @param string $principalId
 * @return array{is_temp: bool, expires_at: ?string}
 */
function is_temp_password_pending(string $principalId): array
{
    // TASK-6 BUGFIX (Round 2): this function is meant to be called from
    // Task 5a's login-verification code on every password login, not
    // just from chat-password-reset-request.php. On a fresh install
    // where no reset has ever been requested yet, chat_password_resets
    // wouldn't exist, and this function would throw "table doesn't
    // exist" on PDO's ERRMODE_EXCEPTION -- breaking every normal
    // password login, not just reset ones. Calling this here (cheap and
    // idempotent -- CREATE TABLE IF NOT EXISTS) makes this function
    // self-sufficient instead of silently depending on the
    // reset-request endpoint having run first.
    ensure_chat_password_resets_table();

    $db = chatDb();
    $stmt = $db->prepare(
        // CHAT-ISSUES TASK-1A (Claude): expiry compared in the database.
        'SELECT expires_at, used_at, (expires_at < NOW()) AS is_expired FROM chat_password_resets WHERE principal_id = ? ORDER BY requested_at DESC LIMIT 1'
    );
    $stmt->execute([$principalId]);
    $row = $stmt->fetch();

    if (!$row || $row['used_at'] !== null) {
        return ['is_temp' => false, 'expires_at' => null];
    }

    if ((int)$row['is_expired'] === 1) {
        return ['is_temp' => false, 'expires_at' => null];
    }

    return ['is_temp' => true, 'expires_at' => $row['expires_at']];
}

/**
 * consume_temp_password()
 * Marks the principal's most recent pending reset row as used, enforcing
 * single-use regardless of whether the expiry window has elapsed (an
 * already-expired row is simply never returned as "pending" by
 * is_temp_password_pending() above, so this only ever needs to handle
 * the still-valid case). Must be called exactly once, by the login
 * endpoint, immediately after a successful temp-password verification --
 * see the integration dependency note above.
 *
 * @param string $principalId
 * @return void
 */
function consume_temp_password(string $principalId): void
{
    // TASK-6: same self-sufficiency reasoning as is_temp_password_pending()
    // above -- cheap, idempotent, and removes any ordering dependency on
    // the reset-request endpoint having run first.
    ensure_chat_password_resets_table();

    $db = chatDb();
    $stmt = $db->prepare(
        'UPDATE chat_password_resets SET used_at = NOW() WHERE principal_id = ? AND used_at IS NULL ORDER BY requested_at DESC LIMIT 1'
    );
    $stmt->execute([$principalId]);
}

/**
 * ensure_chat_password_resets_table()
 * Lazily creates the chat_password_resets table on first use, mirroring
 * the IF NOT EXISTS idempotent pattern chat-setup.php already uses for
 * every other chat table. This table is entirely new and owned by Task
 * 6 -- it is NOT part of the locked chat_auth shape, so creating it does
 * not conflict with "no further schema changes [to chat_auth] past this
 * point, by anyone." Called at the top of chat-password-reset-request.php
 * and defensively from the two functions above, before any
 * INSERT/SELECT against it.
 *
 * NOTE for CEO/Dev Manager: chat-setup.php is outside Task 6's file
 * scope, so this table is not registered there. Functionally
 * self-sufficient as-is; folding the CREATE TABLE below into
 * chat-setup.php's own migration list at some point would be a
 * reasonable follow-up, not a requirement.
 *
 * @return void
 */
function ensure_chat_password_resets_table(): void
{
    $db = chatDb();
    $db->exec(
        'CREATE TABLE IF NOT EXISTS chat_password_resets (
            id INT UNSIGNED NOT NULL AUTO_INCREMENT,
            principal_id VARCHAR(64) NOT NULL,
            requested_at DATETIME NOT NULL,
            expires_at DATETIME NOT NULL,
            used_at DATETIME NULL,
            request_ip VARCHAR(45) NULL,
            PRIMARY KEY (id),
            INDEX idx_principal_id (principal_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'
    );
}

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
