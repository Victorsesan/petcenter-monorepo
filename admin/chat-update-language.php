<?php
require_once __DIR__ . '/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * chat-update-language.php
 *
 * AP4-TASK-3 (Chat Language Preference).
 *
 * Small, single-purpose endpoint — same shape as chat-typing.php /
 * chat-draft.php — that lets a customer change their preferred_chat_language
 * from WITHIN an already-open thread (the options panel's re-picker), since
 * chat-start.php only ever runs from the pre-chat gate before a thread's
 * session is live. This is the only other place that column is written.
 *
 * Hardened per Admin-Project #1 Task 1's session-token contract (see
 * includes/chat-auth.php): this writes to an EXISTING thread, exactly the
 * case that contract exists to protect, so it requires a valid session
 * token the same way every other hardened endpoint does — chat-start.php
 * itself is the only endpoint that's allowed to hand a token out; every
 * other endpoint touching an existing chat_id, this one included, must
 * already have one.
 */

header('Content-Type: application/json');
error_reporting(0);
@ini_set('display_errors', 0);

require_once __DIR__ . '/chat-config.php';
require_once __DIR__ . '/includes/chat-auth.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    chatRespond(['success' => false, 'error' => 'POST required'], 405);
}

$input = chatJsonInput();
// CHAT-ISSUES TASK-11 (Claude): a non-text value gets a 400, not a PHP fatal error from trim().
chatRequireTextFields($input, ['chatId', 'preferredLanguage', 'sessionToken']);
$chatId = trim($input['chatId'] ?? '');
$language = trim($input['preferredLanguage'] ?? '');
// apiPost() (chat-widget.js) auto-attaches state.sessionToken as
// 'sessionToken' on every call — same field name chatRequireSessionToken()
// expects across every other hardened endpoint in this project.
$providedToken = trim($input['sessionToken'] ?? '');

if ($chatId === '') {
    chatRespond(['success' => false, 'error' => 'chatId is required'], 400);
}
if (!chatValidLanguage($language)) {
    chatRespond(['success' => false, 'error' => 'Unsupported language.'], 400);
}

// Halts with a 401 + SESSION_REQUIRED via chatRespond() if the token is
// missing/invalid — same behavior as every other hardened endpoint's gate.
chatRequireSessionToken($chatId, $providedToken);

$db = chatDb();
$stmt = $db->prepare("UPDATE chat_threads SET preferred_chat_language = ? WHERE chat_id = ?");
$stmt->execute([$language, $chatId]);

if ($stmt->rowCount() === 0) {
    // Either the chatId doesn't exist, or the value was already identical —
    // both are harmless, but a nonexistent chatId is worth distinguishing
    // from a real no-op so the widget doesn't silently trust a bad chatId.
    // Note: a bad chatId would already have failed chatRequireSessionToken()
    // above (no valid token could exist for a principal_id that was never
    // issued one), so this branch is now effectively unreachable for that
    // case — kept only for the harmless "value unchanged" no-op, per
    // defense-in-depth rather than assuming the gate above is infallible.
    $check = $db->prepare("SELECT id FROM chat_threads WHERE chat_id = ?");
    $check->execute([$chatId]);
    if (!$check->fetch()) {
        chatRespond(['success' => false, 'error' => 'Chat not found.'], 404);
    }
}

chatRespond(['success' => true, 'chatId' => $chatId, 'preferredLanguage' => $language]);
