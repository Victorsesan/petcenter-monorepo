<?php
/* ==========================================================================
   TASK-4 START — chat-lock.php (new file)
   Live Chat Security & Session Overhaul — Task 4 (Lock Toggle)
   --------------------------------------------------------------------------
   Handles: storing a customer's lock preference (enabled/mode/delay),
   recording the server-side idle clock when the widget panel closes, and
   unlocking. CHAT-ISSUES TASK-6A (Claude): the idle window is checked in
   includes/chat-auth.php on every token-checked request. A locked chat refuses
   every token; unlock revokes them all and issues a new one.

   This file is genuinely new — it does not modify chat-config.php,
   chat-widget.js, or includes/chat-auth.php. It only *calls into* the
   published contract functions in includes/chat-auth.php (owned by
   Task 1/Task 3), per the build-against-contract model.

   AUTH MODEL (added in the review pass — see Task-4-Completion.md, "Review
   pass findings"). principalId is a chat ID, which this whole project treats
   as a LOOKUP key, never an authorization secret. So each action below falls
   into exactly one of three classes:
     1. TOKEN-GATED (set_preference, get_preference, panel_closed,
        panel_opened): these change or reveal the lock configuration, so they
        require a currently-valid session token bound to this principalId.
        Without that gate, anyone who knew a chat ID could switch a victim's
        lock off (no PIN needed) or tamper with the idle clock.
     2. NO TOKEN (check_lock): reveals only a boolean, and for a chat ID with no
        row it returns the same answer as a chat with the feature off.
     3. TOKEN AND PIN (unlock): throttled per principal AND per IP.
   ========================================================================== */

require_once __DIR__ . '/chat-config.php';       // shared DB connection + constants (existing v2.0 foundation, reused per rule 7)
require_once __DIR__ . '/includes/chat-auth.php'; // Shared Contract: issue_token/verify_token/invalidate_all_tokens/log_audit/check_pin_throttle

header('Content-Type: application/json');

/* TASK-4 START — allowed delay values (seconds). Must match
   LOCK_DELAY_OPTIONS_SECONDS in chat-widget.js. The delay is a security
   setting, so the server validates it against this whitelist instead of
   trusting any integer a client sends (0, negative, or absurdly large
   values would otherwise be stored as-is). */
const PCW_LOCK_DELAY_OPTIONS = [60, 300, 900];
const PCW_LOCK_DELAY_DEFAULT = 300;
/* TASK-4 END */

/**
 * pcw_lock_table_ensure()
 * One-time, idempotent CREATE TABLE for this feature's own storage.
 * Kept local to this file (not chat-setup.php) since this is new-file-only
 * scope for Task 4 — flagged in the completion file as a note for whoever
 * runs the project-wide schema setup, rather than editing chat-setup.php
 * directly (Scope Lock).
 */
function pcw_lock_table_ensure(PDO $db) {
    $db->exec("CREATE TABLE IF NOT EXISTS chat_lock_prefs (
        principal_id VARCHAR(64) PRIMARY KEY,
        enabled TINYINT(1) NOT NULL DEFAULT 0,
        mode ENUM('delay','immediate') NOT NULL DEFAULT 'delay',
        delay_seconds INT NOT NULL DEFAULT 300,
        panel_closed_at DATETIME NULL,
        locked TINYINT(1) NOT NULL DEFAULT 0,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )");
}

/* TASK-4 START — pcw_lock_require_token()
   Session-token gate for the token-gated actions (class 1 in the header).
   Uses the published Shared Contract verify_token(token, principal_id): bool
   directly rather than an internal helper, so this file depends only on the
   documented contract. The token arrives in the JSON body as `sessionToken`
   (chat-widget.js's apiPost() attaches it automatically). On failure it
   exits via chatRespond() with HTTP 401 — nothing after it runs. */
function pcw_lock_require_token($input, $principalId) {
    $token = is_array($input) ? (string) ($input['sessionToken'] ?? '') : '';
    if ($token === '' || !verify_token($token, $principalId)) {
        chatRespond(['success' => false, 'reason' => 'auth_required'], 401);
    }
}
/* TASK-4 END */

/**
 * pcw_lock_get_prefs($db, $principalId)
 * Reads the stored preference row, or returns sane defaults if the
 * customer has never set one (feature defaults to off).
 */
function pcw_lock_get_prefs(PDO $db, $principalId) {
    $stmt = $db->prepare("SELECT * FROM chat_lock_prefs WHERE principal_id = ?");
    $stmt->execute([$principalId]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$row) {
        return ['enabled' => false, 'mode' => 'delay', 'delaySeconds' => PCW_LOCK_DELAY_DEFAULT, 'locked' => false];
    }
    return [
        'enabled' => (bool) $row['enabled'],
        'mode' => $row['mode'],
        'delaySeconds' => (int) $row['delay_seconds'],
        'locked' => (bool) $row['locked']
    ];
}

// CHAT-ISSUES TASK-6A (Claude): the decision whether a chat is locked moved to
// chat_lock_is_locked() in includes/chat-auth.php, which every token-checked endpoint uses.

$input = json_decode(file_get_contents('php://input'), true);
if (!is_array($input)) $input = []; // TASK-4 FIX — malformed/empty body no longer relies on null-offset behavior below
$action = $input['action'] ?? '';
$principalId = $input['principalId'] ?? '';

/* TASK-4 FIX START — principalId must be a plain string within the column
   width. Previously an array/object here would reach PDO and throw. */
if (!is_string($principalId) || $principalId === '' || strlen($principalId) > 64) {
    http_response_code(400);
    echo json_encode(['success' => false, 'reason' => 'missing_principal_id']);
    exit;
}
/* TASK-4 FIX END */

$db = chatDb(); // existing lazy PDO singleton from chat-config.php — reused, not reimplemented
pcw_lock_table_ensure($db);

switch ($action) {

    case 'set_preference':
        // CHAT-ISSUES TASK-6A (Claude): a locked chat cannot have its lock switched off.
        chatRequireSessionToken($principalId, (string) ($input['sessionToken'] ?? ''));

        $prefs = $input['prefs'] ?? [];
        $enabled = !empty($prefs['enabled']) ? 1 : 0;
        $mode = ($prefs['mode'] ?? 'delay') === 'immediate' ? 'immediate' : 'delay';
        $delaySeconds = isset($prefs['delaySeconds']) ? (int) $prefs['delaySeconds'] : PCW_LOCK_DELAY_DEFAULT;
        if (!in_array($delaySeconds, PCW_LOCK_DELAY_OPTIONS, true)) {
            $delaySeconds = PCW_LOCK_DELAY_DEFAULT; // TASK-4 FIX — whitelist, see PCW_LOCK_DELAY_OPTIONS
        }

        /* TASK-4 FIX START — refuse to ENABLE the lock on a thread with no
           PIN. The lock is released with the PIN, so enabling it without one
           would strand the customer behind the locked overlay. The widget
           reads reason 'pin_required' and tells the customer to set a PIN
           first. Disabling is always allowed. */
        if ($enabled && !chat_requires_pin($principalId)) {
            echo json_encode(['success' => false, 'reason' => 'pin_required', 'error' => 'Set a PIN first (PIN Protection above), then turn on the lock.']);
            break;
        }
        /* TASK-4 FIX END */

        $stmt = $db->prepare(
            "INSERT INTO chat_lock_prefs (principal_id, enabled, mode, delay_seconds)
             VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), mode = VALUES(mode), delay_seconds = VALUES(delay_seconds),
                 panel_closed_at = NULL"
        );
        $stmt->execute([$principalId, $enabled, $mode, $delaySeconds]);
        echo json_encode(['success' => true]);
        break;

    case 'get_preference':
        chatRequireSessionToken($principalId, (string) ($input['sessionToken'] ?? '')); // CHAT-ISSUES TASK-6A
        echo json_encode(['success' => true, 'prefs' => pcw_lock_get_prefs($db, $principalId)]);
        break;

    case 'panel_closed':
        pcw_lock_require_token($input, $principalId); // TASK-4 FIX — class 1: token-gated
        // Records the server-side idle clock start. This timestamp — not
        // anything the client reports later — is what every future idle
        // check is measured against.
        // CHAT-ISSUES TASK-6A (Claude): a clock already running is not restarted.
        $stmt = $db->prepare("UPDATE chat_lock_prefs SET panel_closed_at = COALESCE(panel_closed_at, NOW()) WHERE principal_id = ?");
        $stmt->execute([$principalId]);
        // Immediate mode locks right away rather than waiting for a later request.
        echo json_encode(['success' => true, 'locked' => chat_lock_is_locked($principalId)]);
        break;

    case 'panel_opened':
        pcw_lock_require_token($input, $principalId); // TASK-4 FIX — class 1: token-gated
        // CHAT-ISSUES TASK-6A (Claude), issue 21: opening the panel stops the clock only if the
        // delay has not already passed.
        $locked = chat_lock_is_locked($principalId);
        if (!$locked) {
            $db->prepare("UPDATE chat_lock_prefs SET panel_closed_at = NULL
                WHERE principal_id = ? AND locked = 0 AND (enabled = 0 OR panel_closed_at IS NULL
                  OR (mode <> 'immediate' AND panel_closed_at > DATE_SUB(NOW(), INTERVAL delay_seconds SECOND)))")
               ->execute([$principalId]);
        }
        echo json_encode(['success' => true, 'locked' => $locked]);
        break;

    case 'check_lock':
        // class 2 (no token — see header). Reveals only a boolean.
        echo json_encode(['success' => true, 'locked' => chat_lock_is_locked($principalId)]);
        break;

    case 'unlock':
        // class 3 (PIN-gated — see header).
        // CHAT-ISSUES TASK-6A (Claude): unlock also needs a still-valid session token. Without it,
        // a chat ID and PIN alone would sign in and skip the emailed code.
        pcw_lock_require_token($input, $principalId);
        $secret = $input['secret'] ?? '';
        if (!is_string($secret) || $secret === '') {
            // No result string in the proposed vocabulary covers a failed
            // attempt — 'unlock_failed' is this file's own choice for that
            // case only; the success path below uses the exact vocabulary
            // string ('unlocked'), not this naming.
            log_audit($principalId, 'chat-lock.php', 'unlock_failed');
            echo json_encode(['success' => false, 'reason' => 'missing_secret']);
            break;
        }
        /* TASK-3 START — integration: replaces the $verified = true stub
           above with the real PIN-verification path, per this file's own
           TODO explicitly inviting a one-line swap once check_pin_throttle()/
           verify_pin() existed (includes/chat-auth.php, Task 3). Mirrors
           chat-start.php's resume gate exactly: throttle is checked BEFORE
           the secret is ever compared, so a blocked attempt never reaches
           password_verify() at all — not just slowed, genuinely untried. */
        if (!chat_requires_pin($principalId)) {
            // No PIN configured for this thread at all — nothing to verify
            // against. Not this file's call whether that's a reachable
            // state (Task 4 owns set_preference/enable logic) — the safe
            // default here is to refuse rather than silently unlock
            // against an unconfigured PIN.
            log_audit($principalId, 'chat-lock.php', 'unlock_failed');
            echo json_encode(['success' => false, 'reason' => 'no_pin_configured']);
            break;
        }

        /* TASK-4 FIX START — same 6-digit format check chat-start.php applies
           before any PIN comparison. Rejected here without touching
           verify_pin(), so a malformed value never counts as a failed
           attempt against the real customer's throttle. */
        if (!preg_match('/^\d{6}$/', $secret)) {
            echo json_encode(['success' => false, 'reason' => 'bad_format', 'error' => 'PIN must be exactly 6 digits.']);
            break;
        }

        /* This endpoint can mint a session token on a correct PIN, exactly
           like chat-start.php's resume gate, so it needs the same coarse
           per-IP guard against distributed guessing across many chat IDs.
           It deliberately shares chat-start.php's 'pin_ip:' bucket and limits
           (20 attempts / 10 minutes / IP) so alternating between the two
           endpoints cannot double an attacker's budget. REMOTE_ADDR is used
           because chat-start.php's own $ip derivation is not visible to this
           task — see Task-4-Completion.md, Bugs Found Outside Task Scope. */
        $pcwIp = chatClientIp();
        if (!chatCheckRateLimit('pin_ip:' . $pcwIp, 20, 600)) {
            echo json_encode(['success' => false, 'reason' => 'ip_throttled', 'error' => 'Too many PIN attempts from this connection. Please wait a few minutes and try again.']);
            break;
        }
        /* TASK-4 FIX END */

        $throttle = check_pin_throttle($principalId);
        if (!$throttle['allowed']) {
            // No attempt recorded — check_pin_throttle() is read-only by
            // design (see its own docblock); an attempt made WHILE already
            // throttled must not push the wait out further.
            echo json_encode(['success' => false, 'throttled' => true, 'delaySeconds' => $throttle['delay_seconds'], 'reason' => 'throttled']);
            break;
        }

        $verified = verify_pin($principalId, $secret); // also records success/failure + resets/advances the throttle internally
        /* TASK-3 END */
        if ($verified) {
            $stmt = $db->prepare("UPDATE chat_lock_prefs SET locked = 0, panel_closed_at = NULL WHERE principal_id = ?");
            $stmt->execute([$principalId]);
            // Exact string 'unlocked' per Worker-Sync-Notice-Post-Task1-Task7.md's
            // proposed audit vocabulary table.
            log_audit($principalId, 'chat-lock.php', 'unlocked');
            // CHAT-ISSUES TASK-6A (Claude): other tabs and devices are signed out.
            invalidate_all_tokens($principalId);
            /* TASK-3 START — every earlier token was just revoked, so the unlocking
               browser gets a new one and the chat keeps working. */
            $freshToken = issue_token($principalId);
            echo json_encode(['success' => true, 'sessionToken' => $freshToken]);
            /* TASK-3 END */
        } else {
            log_audit($principalId, 'chat-lock.php', 'unlock_failed');
            echo json_encode(['success' => false, 'reason' => 'invalid_secret']);
        }
        break;

    default:
        http_response_code(400);
        echo json_encode(['success' => false, 'reason' => 'unknown_action']);
}
/* TASK-4 END — chat-lock.php (new file) */
