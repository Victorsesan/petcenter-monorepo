<?php
/**
 * TASK-F3 START
 * unsubscribe.php
 *
 * Minimal one-click unsubscribe handler for the weekly digest email.
 *
 * ── Scope note, flagged rather than silently assumed ──
 * F3's named File Zone is "listing page (share links), new scheduled
 * digest-compile script." This file is new, not an edit to any other
 * task's file, and exists only because F3's own spec text requires
 * "opt-out link required in every email" — a digest email with no
 * working unsubscribe link would not actually satisfy this task's own
 * scope. Treated as part of "the digest email feature" rather than a
 * new unrelated page. Flagged explicitly here (and in this task's
 * completion file) rather than built and left unmentioned, per
 * Directive 1 (self-question before/after) — if the CEO/VDM would
 * rather this live under Task F1's account-area file zone instead
 * (since it ultimately needs to flip a real per-visitor flag F1 owns),
 * that's a one-file move, not a logic rewrite.
 *
 * ── What it actually does today ──
 * Verifies the token against the same hash digest-compile.php builds,
 * then flips digest_opt_out to true on that visitor's record in the
 * same STUB file digest-compile.php reads from (VISITOR_SAVED_
 * SEARCHES_STUB_FILE) — since Task F1's real visitor-account file
 * doesn't exist yet. Once F1's completion file exists, the one
 * function below (set_visitor_opt_out) is what gets pointed at the
 * real file/record instead of the stub — the token-verification and
 * request-handling logic above it doesn't need to change.
 *
 * ── Deployed location (corrected in second verification round) ──
 * Deploys as adoptions/unsubscribe.php — a sibling of adoptions/
 * scripts/ and adoptions/pets/ under the site root — so the link sent
 * in every digest email reads .../adoptions/unsubscribe.php?... rather
 * than exposing the scripts/ folder name (meant for cron-invoked
 * files, not public links) in an email a visitor clicks.
 */

define('VISITOR_SAVED_SEARCHES_STUB_FILE', __DIR__ . '/scripts/visitor-saved-searches-stub.json'); // this file lives in adoptions/, the stub (same one digest-compile.php reads) lives in adoptions/scripts/
define('UNSUBSCRIBE_TOKEN_SALT', 'CHANGE_ME_BEFORE_PRODUCTION'); // must match digest-compile.php's constant exactly

function esc($value) {
    return htmlspecialchars((string)$value, ENT_QUOTES, 'UTF-8');
}

/**
 * Recomputes the expected token for this email the same way
 * digest-compile.php's build_unsubscribe_url() does, and compares it
 * using a timing-safe comparison (hash_equals) rather than == , so an
 * attacker can't use response-timing differences to guess a valid
 * token character-by-character.
 */
function is_valid_unsubscribe_token($email, $token) {
    $expected = hash('sha256', $email . UNSUBSCRIBE_TOKEN_SALT);
    return hash_equals($expected, (string)$token);
}

/**
 * Flips digest_opt_out to true for the matching visitor record and
 * rewrites the (stub) file. Returns true on success, false if the
 * email wasn't found. See header comment — this is the one function
 * that gets repointed at Task F1's real file once it exists.
 */
function set_visitor_opt_out($email) {
    if (!is_file(VISITOR_SAVED_SEARCHES_STUB_FILE)) return false;
    $raw = file_get_contents(VISITOR_SAVED_SEARCHES_STUB_FILE);
    $visitors = json_decode($raw, true);
    if (!is_array($visitors)) return false;

    $found = false;
    foreach ($visitors as &$visitor) {
        if (isset($visitor['email']) && strcasecmp($visitor['email'], $email) === 0) {
            $visitor['digest_opt_out'] = true;
            $found = true;
        }
    }
    unset($visitor);

    if ($found) {
        file_put_contents(VISITOR_SAVED_SEARCHES_STUB_FILE, json_encode($visitors, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
    }
    return $found;
}

$email = isset($_GET['email']) ? $_GET['email'] : '';
$token = isset($_GET['token']) ? $_GET['token'] : '';

$message = 'This unsubscribe link is invalid or has expired.';
if ($email !== '' && $token !== '' && is_valid_unsubscribe_token($email, $token)) {
    $didUnsubscribe = set_visitor_opt_out($email);
    $message = $didUnsubscribe
        ? 'You have been unsubscribed from the Pet Center weekly digest.'
        : 'We could not find a matching subscription for that address.';
}
?><!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Unsubscribe — Pet Center</title>
</head>
<body style="font-family:Sora,Arial,sans-serif;max-width:480px;margin:80px auto;text-align:center;color:#2c2416;">
<div style="border-top:4px solid #ED7624;padding-top:24px;"><!-- mandatory Orange brand-anchor accent, Section 1 — zero flexibility -->
<h2 style="font-family:'Cormorant Garamond',Georgia,serif;color:#10214b;">Pet Center</h2>
<p><?php echo esc($message); ?></p>
</div>
</body>
</html>
<?php
// TASK-F3 END
