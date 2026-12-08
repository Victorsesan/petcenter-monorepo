<?php
/**
 * chat-password.php
 * TASK 5a — Password System Core
 *
 * Shared password-policy helpers for the chat password system:
 *  - hashing / verification (password_hash / password_verify, per Shared
 *    Contract's chat_auth.secret_hash column)
 *  - CEO-mandated policy check (12-char minimum, no composition rules)
 *  - breached-password check via the HaveIBeenPwned Pwned Passwords Range
 *    API using k-anonymity (only the first 5 chars of the SHA-1 hash of
 *    the password ever leave this server — the real password/full hash
 *    never does)
 *  - a server-side strength score (length + entropy based, NOT a
 *    composition checklist) that mirrors what the client-side live meter
 *    shows, so the client and server never disagree about how strong a
 *    password is
 *
 * This file has no dependency on the real chat-config.php contents —
 * it only needs whatever chat-config.php already exposes per the
 * Shared Contract (chatRespond, chatJsonInput, chatDb). At integration
 * time this file is require_once'd by chat-config.php's real source
 * exactly the same way any other chat-*.php file requires it.
 *
 * TASK-5A START
 */

// Minimum password length. CEO decision: 12-char minimum, no upper
// limit, no forced composition rules (no mandatory upper/number/symbol).
// This constant is the single source of truth for that number — never
// hardcode "12" anywhere else in the password flow.
define('CHAT_PASSWORD_MIN_LENGTH', 12);

/**
 * chatHashPassword($plainPassword): string
 * Hashes a plaintext password for storage in chat_auth.secret_hash.
 * Uses PHP's native password_hash() with PASSWORD_DEFAULT so the
 * algorithm automatically upgrades (bcrypt -> argon2id, etc.) as PHP's
 * own default improves over time, without this file needing to change.
 */
function chatHashPassword(string $plainPassword): string
{
    return password_hash($plainPassword, PASSWORD_DEFAULT);
}

/**
 * chatVerifyPassword($plainPassword, $storedHash): bool
 * Verifies a plaintext password against a stored hash. password_verify()
 * runs in constant time internally, so this is safe against timing
 * attacks without any extra work here.
 */
function chatVerifyPassword(string $plainPassword, string $storedHash): bool
{
    return password_verify($plainPassword, $storedHash);
}

/**
 * chatPasswordNeedsRehash($storedHash): bool
 * True if the stored hash was made with older/weaker parameters than
 * PHP's current PASSWORD_DEFAULT. Call this right after a successful
 * chatVerifyPassword() on login, and if true, re-hash the same
 * plaintext and overwrite secret_hash — this is how a password's
 * stored hash strength quietly improves over time without forcing
 * every user to reset.
 */
function chatPasswordNeedsRehash(string $storedHash): bool
{
    return password_needs_rehash($storedHash, PASSWORD_DEFAULT);
}

/**
 * chatCheckPasswordLength($plainPassword): array{ok: bool, reason?: string}
 * Enforces the CEO's settled policy: 12-character minimum, no upper
 * limit, all characters allowed, no forced composition rules. This is
 * the only *structural* rule in the whole policy — everything else
 * (entropy scoring, breach check) is separate and additive.
 */
function chatCheckPasswordLength(string $plainPassword): array
{
    if (strlen($plainPassword) < CHAT_PASSWORD_MIN_LENGTH) {
        return [
            'ok' => false,
            'reason' => 'Password must be at least ' . CHAT_PASSWORD_MIN_LENGTH . ' characters long.',
        ];
    }
    return ['ok' => true];
}

/**
 * chatIsPasswordBreached($plainPassword): bool
 * Checks the password against the HaveIBeenPwned Pwned Passwords Range
 * API using k-anonymity: only the first 5 hex characters of the
 * password's SHA-1 hash are ever sent over the network. HIBP returns
 * every suffix that shares that 5-char prefix, along with how many
 * times each has been seen in a breach; we compare suffixes locally.
 * The real password, and its full hash, never leave this server.
 *
 * Fails CLOSED on a network/API error: if the breach check itself
 * can't be completed, this function throws rather than silently
 * treating the password as clean, so the caller can decide how to
 * degrade (see chatEvaluatePassword() below for how that's handled —
 * a network failure here does not block signup/change outright, but
 * is logged so the gap is visible rather than silent).
 */
function chatIsPasswordBreached(string $plainPassword): bool
{
    $sha1 = strtoupper(sha1($plainPassword));
    $prefix = substr($sha1, 0, 5);
    $suffix = substr($sha1, 5);

    $ch = curl_init('https://api.pwnedpasswords.com/range/' . $prefix);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_TIMEOUT, 4); // fail fast rather than hang the signup/change request
    curl_setopt($ch, CURLOPT_HTTPHEADER, ['Add-Padding: true']); // padded response, resists response-size correlation
    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $curlErr = curl_error($ch);
    curl_close($ch);

    if ($response === false || $httpCode !== 200) {
        // Network/API failure — cannot confirm either way.
        throw new RuntimeException('Breach check unavailable: ' . ($curlErr ?: ('HTTP ' . $httpCode)));
    }

    foreach (explode("\r\n", $response) as $line) {
        $parts = explode(':', trim($line));
        if (count($parts) !== 2) {
            continue;
        }
        [$candidateSuffix, $count] = $parts;
        if (strcasecmp($candidateSuffix, $suffix) === 0 && (int)$count > 0) {
            return true; // real match, not a zero-count padding row
        }
    }
    return false;
}

/**
 * chatPasswordStrengthScore($plainPassword): array{score:int, label:string}
 * Server-side strength score — length + character-variety-derived
 * entropy, NOT a composition checklist (per CEO policy: no rule that
 * *requires* uppercase/number/symbol, but variety still legitimately
 * increases entropy and should be reflected in the score if present).
 * Score is 0-4 (weak -> excellent), mirrored by the client-side live
 * meter so what the user sees while typing matches what the server
 * will ultimately accept.
 *
 * This intentionally does NOT reject anything by itself — length and
 * breach status are the only hard gates (see chatEvaluatePassword()).
 * This score is informational, driving the live meter's fill/label.
 */
function chatPasswordStrengthScore(string $plainPassword): array
{
    $length = strlen($plainPassword);

    // Approximate character-set size based on which classes are present,
    // used to estimate entropy bits (length * log2(poolSize)) — a rough
    // but reasonable proxy for actual randomness, without requiring any
    // of these classes to be present.
    $poolSize = 0;
    if (preg_match('/[a-z]/', $plainPassword)) $poolSize += 26;
    if (preg_match('/[A-Z]/', $plainPassword)) $poolSize += 26;
    if (preg_match('/[0-9]/', $plainPassword)) $poolSize += 10;
    if (preg_match('/[^a-zA-Z0-9]/', $plainPassword)) $poolSize += 33;
    if ($poolSize === 0) $poolSize = 1; // empty password guard

    // Penalize low actual character variety (e.g. "aaaaaaaaaaaa" or
    // "abababababab") using the ratio of unique characters to total
    // length as a multiplier. Without this, a long low-variety string
    // scored the same as a genuinely random string of the same length
    // and pool size — caught during boundary-case testing (a 60-char
    // string of the same repeated letter was scoring "Excellent"
    // before this fix; see Task-5a-Completion.md for the before/after).
    $uniqueChars = count(array_unique(str_split($plainPassword)));
    $varietyRatio = $length > 0 ? ($uniqueChars / $length) : 0;

    $entropyBits = $length * log($poolSize, 2) * $varietyRatio;

    // Thresholds tuned around the 12-char minimum: a bare 12-char
    // lowercase-only password sits low-Fair; longer/more varied
    // passwords climb toward Excellent.
    if ($length < CHAT_PASSWORD_MIN_LENGTH) {
        $score = 0;
        $label = 'Too short';
    } elseif ($entropyBits < 55) {
        $score = 1;
        $label = 'Weak';
    } elseif ($entropyBits < 70) {
        $score = 2;
        $label = 'Fair';
    } elseif ($entropyBits < 90) {
        $score = 3;
        $label = 'Strong';
    } else {
        $score = 4;
        $label = 'Excellent';
    }

    return ['score' => $score, 'label' => $label, 'entropyBits' => round($entropyBits, 1)];
}

/**
 * chatEvaluatePassword($plainPassword): array
 * The single entry point used by the set/change-password endpoint.
 * Runs the length gate, then the breach check, and returns a uniform
 * result the caller can act on directly. This is where "reject a
 * match" against the breach list (per CEO decision) is actually
 * enforced — not left to the caller to remember to call separately.
 */
function chatEvaluatePassword(string $plainPassword): array
{
    $lengthCheck = chatCheckPasswordLength($plainPassword);
    if (!$lengthCheck['ok']) {
        return ['ok' => false, 'reason' => $lengthCheck['reason']];
    }

    try {
        if (chatIsPasswordBreached($plainPassword)) {
            return [
                'ok' => false,
                'reason' => 'This password has appeared in a known data breach. Please choose a different one.',
            ];
        }
    } catch (RuntimeException $e) {
        // Breach check service unreachable. Per Warning & Instructions
        // rule 1 ("don't assume it worked because it didn't error"),
        // this failure is logged rather than swallowed, but does not
        // block the user from setting a password that otherwise meets
        // the length policy — an unreachable third-party API should
        // not be able to lock a customer out of securing their own
        // chat with a password. This is a deliberate fail-open choice
        // scoped ONLY to the breach-list check; the length gate above
        // still fails closed unconditionally.
        error_log('[chat-password] Breach check unavailable, proceeding without it: ' . $e->getMessage());
    }

    return ['ok' => true, 'strength' => chatPasswordStrengthScore($plainPassword)];
}
/* TASK-5A END */
