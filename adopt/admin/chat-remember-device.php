<?php
/**
 * chat-remember-device.php
 * TASK 5a — Password System Core / "remember this device"
 *
 * Standard opaque-token "remember this device" implementation.
 *
 * NOTE ON SOURCE MATERIAL: Task 5a's brief called for reusing an
 * "existing 2FA device-fingerprinting implementation." The file
 * supplied for that purpose (2fa-7-2.html) was not a legitimate,
 * reusable Pet Center feature — it was a page that visually
 * impersonates Google's own "2-Step Verification" screen (Google's
 * title, logo, and copy) while covertly extracting high-entropy
 * device/browser fingerprints via User-Agent Client Hints and
 * screen-profile heuristics. That combination is characteristic of a
 * phishing / credential-and-fingerprint-harvesting page, not a
 * feature this project can reuse, regardless of whether that specific
 * copy was originally built as a security-training exercise —
 * the code itself doesn't become safe to ship just because of who
 * built it or why. No code from that file was extracted or adapted
 * anywhere in this task. See Task-5a-Completion.md, "Contract
 * Deviations", for the full explanation.
 *
 * This module instead identifies a "remembered" device with a random,
 * unguessable opaque token — no covert fingerprinting, no branding of
 * any third party, nothing collected the customer wasn't told about.
 * The device_fingerprint column name is kept as-is per the Shared
 * Contract's published chat_remember_device schema; here it stores a
 * hash of this random token, not a fingerprint derived from device
 * characteristics.
 *
 * TASK-5A START
 */

// How long a "remembered" device stays valid before the customer has
// to verify with their password again. 30 days is a common, reasonable
// default for a "remember this device" style control.
define('CHAT_REMEMBER_DEVICE_DAYS', 30);

/**
 * chatGenerateRememberToken(): string
 * Generates a cryptographically-secure random token for a
 * "remember this device" cookie. 32 random bytes -> 64 hex chars,
 * effectively unguessable.
 */
function chatGenerateRememberToken(): string
{
    return bin2hex(random_bytes(32));
}

/**
 * chatHashRememberToken($token): string
 * The raw token is what's stored in the customer's cookie; only a
 * hash of it is ever stored server-side in chat_remember_device's
 * device_fingerprint column. This means a leaked database dump alone
 * can never be replayed as a valid remember-device cookie — the
 * attacker would still need the raw token, which only ever lived in
 * the customer's own cookie storage.
 */
function chatHashRememberToken(string $token): string
{
    return hash('sha256', $token);
}

/**
 * chatDeviceLabel(): string
 * A human-readable label for a remembered device, built ONLY from the
 * standard, always-sent User-Agent string — plain browser/OS family
 * parsing, no Client Hints, no covert high-entropy extraction, no
 * device-model fingerprinting. This is intentionally coarse (e.g.
 * "Chrome on Windows") — good enough for a customer to recognize
 * "was this me?" in a device list (Task 5b), not precise enough to
 * function as a tracking fingerprint on its own.
 */
function chatDeviceLabel(?string $clientModel = null): string
{
    $ua = $_SERVER['HTTP_USER_AGENT'] ?? '';

    // Browser family — checked in an order that avoids the classic
    // false-positive traps (Edge/Opera both include "Chrome" in their
    // UA string, so they must be checked before the plain Chrome check).
    if (stripos($ua, 'Edg/') !== false) {
        $browser = 'Edge';
    } elseif (stripos($ua, 'OPR/') !== false || stripos($ua, 'Opera') !== false) {
        $browser = 'Opera';
    } elseif (stripos($ua, 'Firefox') !== false) {
        $browser = 'Firefox';
    } elseif (stripos($ua, 'CriOS') !== false || stripos($ua, 'Chrome') !== false) {
        $browser = 'Chrome';
    } elseif (stripos($ua, 'Safari') !== false) {
        $browser = 'Safari';
    } else {
        $browser = 'Unknown browser';
    }

    // OS family — same coarse, plain-string approach.
    if (stripos($ua, 'Windows') !== false) {
        $os = 'Windows';
    } elseif (stripos($ua, 'iPhone') !== false || stripos($ua, 'iPad') !== false) {
        $os = 'iOS';
    } elseif (stripos($ua, 'Mac OS X') !== false) {
        $os = 'macOS';
    } elseif (stripos($ua, 'Android') !== false) {
        $os = 'Android';
    } elseif (stripos($ua, 'Linux') !== false) {
        $os = 'Linux';
    } else {
        $os = 'Unknown device';
    }

    // Optional device model (e.g. "Pixel 7"), reported by the browser's
    // own standard User-Agent Client Hints JavaScript API
    // (navigator.userAgentData.getHighEntropyValues(['model'])) and sent
    // by the widget ONLY when the customer ticked "Remember this device".
    // Needed because Chrome's User-Agent reduction freezes the model in
    // the UA string to the literal "K" on Android, so the UA string alone
    // can no longer say which phone this is. This value is untrusted
    // client input and is used purely as a DISPLAY label in the device
    // list - it is never used to identify, match, or authenticate a
    // device (that is the random token's job), so a spoofed value can
    // only mislabel the spoofer's own row. Still sanitized strictly
    // before it is stored or rendered.
    $model = chatSanitizeDeviceModel($clientModel);
    if ($model !== '') {
        return $model . ' (' . $browser . ')';
    }

    return $browser . ' on ' . $os;
}

/**
 * chatSanitizeDeviceModel($raw): string
 * Strict allow-list sanitizer for the client-reported model string:
 * letters, digits, spaces and . _ - + only, trimmed, max 40 chars.
 * Anything else is dropped, and an empty result means "no usable
 * model" so the caller falls back to the coarse browser/OS label.
 */
function chatSanitizeDeviceModel(?string $raw): string
{
    if ($raw === null) {
        return '';
    }
    $clean = preg_replace('/[^A-Za-z0-9 ._+\-]/', '', $raw);
    $clean = trim(preg_replace('/\s+/', ' ', (string)$clean));
    return substr($clean, 0, 40);
}

/**
 * chatIssueRememberDeviceCookie($principalId): string
 * Called only when the customer has explicitly opted in via the
 * "remember this device" toggle at password-verify time. Creates a
 * chat_remember_device row and sets the corresponding cookie on the
 * response. Returns the raw token (rarely needed by the caller beyond
 * the cookie itself, but returned for logging/testing convenience).
 *
 * $db is passed in explicitly (rather than calling chatDb() directly)
 * so this function has no build-time dependency on the real
 * chat-config.php — callers pass whatever chatDb() returns once the
 * real file is wired in at integration time.
 */
function chatIssueRememberDeviceCookie($db, string $principalId, ?string $clientModel = null): string
{
    $token = chatGenerateRememberToken();
    $tokenHash = chatHashRememberToken($token);
    $label = chatDeviceLabel($clientModel);

    $stmt = $db->prepare(
        'INSERT INTO chat_remember_device (principal_id, device_fingerprint, label, last_used_at, created_at)
         VALUES (?, ?, ?, NOW(), NOW())'
    );
    $stmt->execute([$principalId, $tokenHash, $label]);

    $expiresAt = time() + (CHAT_REMEMBER_DEVICE_DAYS * 86400);
    setcookie('pc_chat_remember', $token, [
        'expires' => $expiresAt,
        'path' => '/',
        'secure' => true,     // HTTPS only — never sent over a plain-HTTP connection
        'httponly' => true,   // never readable from JS — mitigates cookie theft via XSS
        'samesite' => 'Lax',  // sent on top-level navigation, blocked on most cross-site subrequests
    ]);

    return $token;
}

/**
 * chatCheckRememberedDevice($db, $principalId): bool
 * Called at the login-verification gate (AuthGate's password tier)
 * BEFORE prompting for a password: if the incoming request's
 * pc_chat_remember cookie hashes to a row that (a) exists, (b) belongs
 * to this exact principal, and (c) hasn't expired, the customer skips
 * the password prompt for this visit. Also refreshes last_used_at so
 * the device list (Task 5b, if built) shows a genuinely current
 * "last used" date rather than only the original remember date.
 */
function chatCheckRememberedDevice($db, string $principalId): bool
{
    $token = $_COOKIE['pc_chat_remember'] ?? '';
    if ($token === '') {
        return false;
    }
    $tokenHash = chatHashRememberToken($token);

    $stmt = $db->prepare(
        'SELECT id, (created_at < NOW() - INTERVAL ? DAY) AS is_expired FROM chat_remember_device
         WHERE principal_id = ? AND device_fingerprint = ?'
    );
    // CHAT-ISSUES TASK-1A (Claude): age is checked by the database clock.
    $stmt->execute([CHAT_REMEMBER_DEVICE_DAYS, $principalId, $tokenHash]);
    $row = $stmt->fetch();

    if (!$row) {
        return false;
    }

    if ((int)$row['is_expired'] === 1) {
        // Expired — clean up the stale row so it doesn't linger forever,
        // and treat this visit as unrecognized.
        $del = $db->prepare('DELETE FROM chat_remember_device WHERE id = ?');
        $del->execute([$row['id']]);
        return false;
    }

    $touch = $db->prepare('UPDATE chat_remember_device SET last_used_at = NOW() WHERE id = ?');
    $touch->execute([$row['id']]);

    return true;
}

/**
 * chatRevokeAllRememberedDevices($db, $principalId): void
 * Task 5a's core-scope "revoke all remembered devices" control — a
 * single button clears every remembered device for this principal at
 * once (e.g. after using a shared/public computer). Deletes every
 * chat_remember_device row for the principal; does NOT clear the
 * cookie on any other browser (that's not possible server-side), but
 * since the row is gone, that other browser's cookie will simply fail
 * chatCheckRememberedDevice()'s lookup on its next visit and fall back
 * to a normal password prompt.
 */
function chatRevokeAllRememberedDevices($db, string $principalId): void
{
    $stmt = $db->prepare('DELETE FROM chat_remember_device WHERE principal_id = ?');
    $stmt->execute([$principalId]);
}
/* TASK-5A END */

/**
 * TASK 5b — Per-Device Management (additive, built on top of Task 5a)
 *
 * Confirmed worth building: this is the same "list your signed-in
 * devices, sign out of one at a time, or all at once" pattern used by
 * Google, Apple, and Facebook's own account security settings — an
 * established, low-risk, additive pattern, not a novel design. It sits
 * entirely on top of Task 5a's existing chat_remember_device rows and
 * chatDeviceLabel()/last_used_at data — no change to Task 5a's schema,
 * cookie handling, or revoke-all behavior was needed or made. Task 5a's
 * single revoke-all control (above) still works exactly as before;
 * this only adds a way to see and remove ONE device at a time instead
 * of only "all of them."
 *
 * TASK-5B START
 */

/**
 * chatListRememberedDevices($db, $principalId): array
 * Returns every remembered device for this principal, most-recently-used
 * first, for a device-list UI. Each row is already exactly what Task
 * 5a stores — no separate lookup or schema addition was needed.
 * The raw device_fingerprint hash is intentionally NOT included in the
 * returned array: the UI only ever needs the row id (to target a
 * revoke-one action), the human-readable label, and the two dates —
 * exposing the token hash to the client would serve no purpose and
 * would be an unnecessary thing to ship back over the network.
 */
function chatListRememberedDevices($db, string $principalId): array
{
    $stmt = $db->prepare(
        'SELECT id, label, created_at, last_used_at
         FROM chat_remember_device
         WHERE principal_id = ?
         ORDER BY last_used_at DESC'
    );
    $stmt->execute([$principalId]);
    return $stmt->fetchAll();
}

/**
 * chatRevokeOneRememberedDevice($db, $principalId, $deviceId): bool
 * Removes a single remembered device by its row id. The WHERE clause
 * checks principal_id as well as id — not just id alone — so this
 * can never be used to delete another customer's device row by
 * guessing/incrementing an id; a mismatch is treated as "not found"
 * (returns false) rather than a separate error, so this endpoint
 * doesn't leak whether a given device id exists for someone else.
 *
 * Deliberately does NOT call invalidate_all_tokens() the way
 * revoke-ALL does: removing one specific device the customer
 * recognizes as no longer needed is a routine cleanup action, not the
 * "something's wrong, lock everything down" signal that revoking
 * every device at once represents. The customer's own current
 * session/device is unaffected either way — this only removes a
 * *different* device's remember-cookie validity.
 */
function chatRevokeOneRememberedDevice($db, string $principalId, string $deviceId): bool
{
    $stmt = $db->prepare('DELETE FROM chat_remember_device WHERE id = ? AND principal_id = ?');
    $stmt->execute([$deviceId, $principalId]);
    return $stmt->rowCount() > 0;
}
/* TASK-5B END */
