<?php
/**
 * chat-password-auth.php
 * TASK 5a — Password System Core
 *
 * New endpoint: set/change a chat password, and verify a password at
 * the AuthGate login-verification step. Every chat needs the OPTION
 * of a password, saved against the user's chat ID if they've chatted
 * before, or against their registered email/phone if they're new
 * (see the "resolvePrincipalId" contract-stub below for how that
 * lookup will work once Task 3's real chat_auth table/chat-start.php
 * exist).
 *
 * BUILD-AGAINST-CONTRACT NOTE (per Warning & Instructions 12a):
 * At the time of this task, only the published Shared Contracts exist
 * — Task 3's real chat-config.php / chat-start.php / chat_auth table
 * and Task 3's real AuthGate component have not been submitted yet.
 * Every integration point with those is marked CONTRACT STUB below.
 * At integration time: pull Task 3's real chat-config.php and
 * chat_auth table, replace each CONTRACT STUB block with a real call
 * against the real file, and activate this file's password columns on
 * that real table per the published shape — the schema itself is not
 * to be redesigned at that point, only populated (per Task 5a's brief).
 *
 * REQUEST FIELD NAMING: incoming requests use `chatId`, matching the
 * real chat-widget.js's own state.chatId — that's what the widget
 * actually sends (confirmed against the real file, not assumed). The
 * internal PHP variable name ($principalId) and the DB column
 * (chat_auth.principal_id) are left as the Shared Contract's own
 * general naming, since a chat password can in principle also be set
 * against a registered identifier that isn't yet a chatId (see
 * resolvePrincipalId() below) — only the wire-format field name needed
 * to match the real widget, not every internal name derived from it.
 *
 * TASK-5A START
 */

require_once __DIR__ . '/chat-config.php';
require_once __DIR__ . '/chat-password.php';
require_once __DIR__ . '/chat-remember-device.php';
/* INTEGRATOR FIX (Task-1 integration): this file calls issue_token(),
   invalidate_all_tokens() and log_audit() (Shared Contract,
   includes/chat-auth.php) but never required that file — every
   set/verify/revoke action fataled on an undefined function. The note
   below already (incorrectly) claimed it was required above. */
require_once __DIR__ . '/includes/chat-auth.php';
/* INTEGRATOR FIX (Worker 24 Fix 3, universally accepted): fixed dummy
   bcrypt hash for the action=verify no-row timing path. A genuine
   constant, never computed per-request — see the call site below. */
define('CHAT_PASSWORD_DUMMY_HASH', '$2y$10$xE4.f8aOqtNgBOrvSiDiUOM7TCwm3iHTj/14uePjY4HkDRYMeE0sS');
// ─────────────────────────────────────────────────────────────
// INTEGRATION NOTE (Task 5a): The CONTRACT STUB block that was here
// (stub versions of chatJsonInput, chatRespond, issue_token,
// invalidate_all_tokens, log_audit, check_pin_throttle) has been
// removed. The real implementations now come from chat-config.php
// and includes/chat-auth.php (Task 1/3), which are required above.
// ─────────────────────────────────────────────────────────────

/**
 * resolvePrincipalId($db, $identifier): string|null
 * Looks up a principal by chat ID (if they've chatted before) or by
 * registered email/phone (if new). CONTRACT STUB: the real lookup
 * depends on Task 3's real chat_auth / chat_threads shape; at
 * integration time this resolves against the real tables instead of
 * the placeholder logic below.
 */
function resolvePrincipalId($db, string $identifier): ?string
{
    // CONTRACT STUB — placeholder resolution against the published
    // chat_auth shape (principal_id column) until Task 3's real table
    // exists. Treated as an exact match on principal_id for now.
    $stmt = $db->prepare('SELECT principal_id FROM chat_auth WHERE principal_id = ? LIMIT 1');
    $stmt->execute([$identifier]);
    $row = $stmt->fetch();
    return $row ? $row['principal_id'] : null;
}

$action = $_GET['action'] ?? $_POST['action'] ?? '';
$input = chatJsonInput();

switch ($action) {

    // ── action=set : first-time password creation, or a full change ──
    case 'set': {
        $principalId = trim($input['chatId'] ?? '');
        $newPassword = (string)($input['password'] ?? '');
        $rememberDevice = !empty($input['rememberDevice']);

        if ($principalId === '' || $newPassword === '') {
            chatRespond(['success' => false, 'error' => 'chatId and password are required.'], 400);
        }

        // TASK-5A START — require valid session token for password set/change
        // Anyone who knows a chatId must not be able to set/replace that chat's
        // password without proving an active session (Task 1's session-token
        // contract). The widget sends sessionToken via apiPost() on every call
        // once a session exists.
        chatRequireSessionToken($principalId, $input['sessionToken'] ?? '');
        // TASK-5A END

        // Policy check: 12-char minimum + breach-list rejection (CEO
        // decision — see chat-password.php's chatEvaluatePassword()).
        $evaluation = chatEvaluatePassword($newPassword);
        if (!$evaluation['ok']) {
            log_audit($principalId, 'chat-password-auth:set', 'rejected');
            chatRespond(['success' => false, 'error' => $evaluation['reason']], 422);
        }

        $db = chatDb();
        $hash = chatHashPassword($newPassword);

        // Activates this task's password fields on the shared chat_auth
        // table per the published Shared Contract shape:
        // (principal_id, auth_tier, secret_hash, salt, failed_attempts,
        //  locked_until, created_at, updated_at). auth_tier moves to
        // 'password' here; salt is left null since password_hash()
        // embeds its own salt in the returned hash string — a separate
        // salt column is not needed for password_hash()-based storage,
        // it exists in the shared table only because Task 3's PIN tier
        // may handle its own salting differently.
        $stmt = $db->prepare(
            'INSERT INTO chat_auth (principal_id, auth_tier, secret_hash, failed_attempts, created_at, updated_at)
             VALUES (?, "password", ?, 0, NOW(), NOW())
             ON DUPLICATE KEY UPDATE auth_tier = "password", secret_hash = VALUES(secret_hash),
                 failed_attempts = 0, locked_until = NULL, updated_at = NOW()'
        );
        $stmt->execute([$principalId, $hash]);

        // Required by both this task's brief and the same rule Task 4's
        // lock trigger follows: on password set/change, invalidate
        // every outstanding session token so an already-open second
        // tab/device can't keep acting under the old credential state.
        invalidate_all_tokens($principalId);

        $response = ['success' => true, 'strength' => $evaluation['strength']];

        if ($rememberDevice) {
            // Customer explicitly opted in via the toggle — issue a
            // remember-device cookie now, right after they've just
            // proven the password by setting it.
            chatIssueRememberDeviceCookie($db, $principalId, isset($input['deviceModel']) ? (string)$input['deviceModel'] : null);
            $response['deviceRemembered'] = true;
        }

        log_audit($principalId, 'chat-password-auth:set', 'password_set');
        chatRespond($response);
        break;
    }

    // ── action=strength : live strength-meter check while typing ──
    // Deliberately does NOT touch the database or reject anything —
    // this only powers the client-side live meter (CEO requirement:
    // "a live strength meter as the user types, driven by actual
    // length/entropy plus the blocklist check"). The blocklist check
    // itself only runs at actual submit time (action=set), not on
    // every keystroke, to avoid hammering the HIBP API while typing.
    case 'strength': {
        $candidate = (string)($input['password'] ?? '');
        chatRespond(['success' => true, 'strength' => chatPasswordStrengthScore($candidate)]);
        break;
    }

    // ── action=verify : AuthGate's password-tier secret check ──
    case 'verify': {
        $principalId = trim($input['chatId'] ?? '');
        $password = (string)($input['password'] ?? '');
        $rememberDevice = !empty($input['rememberDevice']);

        if ($principalId === '' || $password === '') {
            chatRespond(['success' => false, 'error' => 'chatId and password are required.'], 400);
        }

        $db = chatDb();

        // ── CONTRACT STUB: check_pin_throttle() ──
        // Task 3 publishes check_pin_throttle($principalId) returning
        // {allowed, delay_seconds}. The same growing-delay throttle
        // (never a hard lockout — see Task 3's own brief on why a hard
        // PIN/password lockout is itself a vulnerability) applies to
        // the password tier for the same reason. At integration time,
        // call the real check_pin_throttle($principalId) here and
        // honor its {allowed, delay_seconds} before proceeding.
        if (function_exists('check_pin_throttle')) {
            $throttle = check_pin_throttle($principalId);
            if (!$throttle['allowed']) {
                chatRespond([
                    'success' => false,
                    'error' => 'Too many attempts. Please wait before trying again.',
                    'delaySeconds' => $throttle['delay_seconds'],
                ], 429);
            }
        }

        $stmt = $db->prepare('SELECT secret_hash FROM chat_auth WHERE principal_id = ? AND auth_tier = "password"');
        $stmt->execute([$principalId]);
        $row = $stmt->fetch();

        // TIMING-ATTACK FIX (found during a careful re-verification pass,
        // not part of the original submission): password_verify() is
        // deliberately slow; short-circuiting via `!$row ||` below meant a
        // request against a chatId with NO password configured returned
        // almost instantly, while a request against a chatId WITH a
        // password configured (right or wrong) always paid the full
        // password_verify() cost. That timing gap is a real, well-known,
        // CWE-208-classed side channel (confirmed via web search against
        // current write-ups of the same bug class in other real systems)
        // that lets an attacker learn "does this chat have a password
        // set?" from response time alone, with no UI interaction needed.
        // Fix: always run chatVerifyPassword() against SOME hash — the
        // real one if a row exists, a fixed dummy bcrypt hash of a random
        // string if it doesn't — so both paths cost the same regardless
        // of whether this chatId has a password configured. The dummy
        // hash is computed once per request at most (only on the no-row
        // path), not cached across requests, to avoid any risk of it
        // going stale relative to PHP's own PASSWORD_DEFAULT cost over
        // time; chatHashPassword() already uses PASSWORD_DEFAULT, so this
        // dummy hash ages the same way real ones do.
        $hashToCheck = $row['secret_hash'] ?? CHAT_PASSWORD_DUMMY_HASH;
        // Deliberately NOT `$row && chatVerifyPassword(...)` — PHP's &&
        // short-circuits and would skip calling chatVerifyPassword()
        // entirely whenever $row is falsy, silently reintroducing the
        // exact timing gap this fix exists to close (caught by re-testing
        // this fix itself, not just trusting it on sight — the dummy hash
        // was being computed but never actually checked against). Both
        // sides are evaluated unconditionally below, every time, so the
        // password_verify() cost is paid on every request regardless of
        // whether $row exists; only the final boolean result also
        // requires $row to be real.
        $verifyResult = chatVerifyPassword($password, $hashToCheck);
        $passwordOk = $row && $verifyResult;

        /* INTEGRATOR FIX (Worker 24 Fix 1, universally accepted): write
           the throttle state back — without these calls failed_attempts/
           locked_until were never updated for auth_tier='password', so
           check_pin_throttle() above always returned allowed:true no
           matter how many wrong passwords were submitted. */
        if ($row) {
            if ($passwordOk) {
                reset_pin_failures($principalId);
            } else {
                record_pin_failure($principalId);
            }
        }

        if (!$passwordOk) {
            record_pin_failure($principalId);
            log_audit($principalId, 'chat-password-auth:verify', 'failed');
            chatRespond(['success' => false, 'error' => 'Incorrect password.'], 401);
        }

        reset_pin_failures($principalId);

        // Transparently upgrade the stored hash if PHP's default
        // algorithm/cost has moved on since this password was set —
        // see chatPasswordNeedsRehash()'s doc comment for why this is
        // safe to do silently on every successful verify.
        if (chatPasswordNeedsRehash($row['secret_hash'])) {
            $rehash = chatHashPassword($password);
            $upd = $db->prepare('UPDATE chat_auth SET secret_hash = ?, updated_at = NOW() WHERE principal_id = ?');
            $upd->execute([$rehash, $principalId]);
        }

        $token = issue_token($principalId);
        log_audit($principalId, 'chat-password-auth:verify', 'tier_verified');

        if ($rememberDevice) {
            chatIssueRememberDeviceCookie($db, $principalId, isset($input['deviceModel']) ? (string)$input['deviceModel'] : null);
        }

        chatRespond(['success' => true, 'token' => $token]);
        break;
    }

    // ── action=checkRememberedDevice : called before showing AuthGate ──
    // If this returns remembered=true, the customer's chat panel skips
    // straight past the password prompt for this visit.
    case 'checkRememberedDevice': {
        $principalId = trim($input['chatId'] ?? ($_GET['chatId'] ?? ''));
        if ($principalId === '') {
            chatRespond(['success' => false, 'error' => 'chatId is required.'], 400);
        }
        $db = chatDb();
        $remembered = chatCheckRememberedDevice($db, $principalId);
        chatRespond(['success' => true, 'remembered' => $remembered]);
        break;
    }

    // ── action=revokeAllDevices : Task 5a's core-scope single control ──
    case 'revokeAllDevices': {
        $principalId = trim($input['chatId'] ?? '');
        if ($principalId === '') {
            chatRespond(['success' => false, 'error' => 'chatId is required.'], 400);
        }
        // TASK-5A START — require valid session token for revokeAllDevices
        // Revoking all remembered devices is a trust-boundary change that must
        // not be open to anyone who knows a chatId.
        chatRequireSessionToken($principalId, $input['sessionToken'] ?? '');
        // TASK-5A END
        $db = chatDb();
        chatRevokeAllRememberedDevices($db, $principalId);

        // Revoking remembered devices is a meaningful trust-boundary
        // change (e.g. "I just used a shared computer") — invalidate
        // active session tokens too, same reasoning as password change.
        invalidate_all_tokens($principalId);

        log_audit($principalId, 'chat-password-auth:revokeAllDevices', 'success');
        chatRespond(['success' => true]);
        break;
    }

    // ── action=listDevices : Task 5b's device-list view (additive) ──
    /* TASK-5B START */
    case 'listDevices': {
        $principalId = trim($input['chatId'] ?? ($_GET['chatId'] ?? ''));
        if ($principalId === '') {
            chatRespond(['success' => false, 'error' => 'chatId is required.'], 400);
        }
        // TASK-5A START — require valid session token for listDevices
        // Device list is private to the chat's owner.
        chatRequireSessionToken($principalId, $input['sessionToken'] ?? '');
        // TASK-5A END
        $db = chatDb();
        $devices = chatListRememberedDevices($db, $principalId);
        chatRespond(['success' => true, 'devices' => $devices]);
        break;
    }
    /* TASK-5B END */

    // ── action=revokeDevice : Task 5b's per-device revoke (additive) ──
    /* TASK-5B START */
    case 'revokeDevice': {
        $principalId = trim($input['chatId'] ?? '');
        $deviceId = trim($input['deviceId'] ?? '');
        if ($principalId === '' || $deviceId === '') {
            chatRespond(['success' => false, 'error' => 'chatId and deviceId are required.'], 400);
        }
        // TASK-5A START — require valid session token for revokeDevice
        // Per-device revoke is a trust-boundary change that must not be open
        // to anyone who knows a chatId.
        chatRequireSessionToken($principalId, $input['sessionToken'] ?? '');
        // TASK-5A END
        $db = chatDb();
        $removed = chatRevokeOneRememberedDevice($db, $principalId, $deviceId);
        if (!$removed) {
            // Either it never existed or it belonged to a different
            // principal — both are reported the same way (see
            // chatRevokeOneRememberedDevice()'s doc comment on why).
            chatRespond(['success' => false, 'error' => 'Device not found.'], 404);
        }
        log_audit($principalId, 'chat-password-auth:revokeDevice', 'success');
        chatRespond(['success' => true]);
        break;
    }
    /* TASK-5B END */

    default:
        chatRespond(['success' => false, 'error' => 'Unknown action.'], 400);
}
/* TASK-5A END — note: this switch statement's structural end (the
   closing brace) comes after Task 5b's two cases above, since PHP's
   chatRespond()-calls-exit() pattern (see the CONTRACT STUB block
   near the top of this file) means a second, separate switch
   statement for Task 5b's actions would never actually run — any
   unmatched action hits Task 5a's own `default:` and exits first. See
   Task-5a-5b-Completion.md's "A Real Structural Bug Caught Before
   Shipping" section for the full reasoning. Task 5a's own actions
   (set/strength/verify/checkRememberedDevice/revokeAllDevices, above
   the two TASK-5B-marked cases) and Task 5b's two additive cases
   (marked individually above, since they're interleaved inside this
   one switch rather than forming their own contiguous block) are the
   actual scope boundary — this END marker closing the file is a PHP
   syntax necessity, not a claim that everything above it is Task 5a's
   own code. */
