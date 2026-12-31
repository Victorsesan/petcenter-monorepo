<?php
require_once __DIR__ . '/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * chat-pin-manage.php
 *
 * TASK-3 (PIN System) — new file, not shared with any other task.
 *
 * Lets an already-verified customer set, change, or remove the PIN on
 * their OWN thread from the widget's options panel (see chat-widget.js
 * "PIN Protection" section). Requires a valid session token exactly like
 * every other hardened customer-facing endpoint in this project
 * (chatRequireSessionToken(), from includes/chat-auth.php, Task 1) — a
 * customer who can already read/write this thread is the only one
 * allowed to change its PIN.
 *
 * Actions:
 *   'status' — read-only, returns { authTier } for the current thread so
 *              the widget's options panel knows whether to render "Set
 *              PIN" or "Change / Remove PIN" without needing a separate
 *              endpoint or extra state threaded through chat-start.php's
 *              response shape.
 *   'set'    — thread currently has no PIN (auth_tier='none'). Requires
 *              only { newPin }.
 *   'change' — thread currently has a PIN. Requires { currentPin, newPin }
 *              — verified via verify_pin() (throttled via
 *              check_pin_throttle(), same as chat-start.php's resume
 *              gate) before the change is allowed, so a stolen/guessed
 *              session token alone can't silently take over a
 *              PIN-protected thread from underneath the real owner.
 *   'remove' — requires { currentPin }, same throttled verification as
 *              'change'.
 *
 * set_pin()/remove_pin() (includes/chat-auth.php) already call
 * invalidate_all_tokens() internally, which means THIS request's own
 * session token is also revoked by the time the response is sent. That's
 * intentional (same reasoning as Task 4's lock trigger) — the response
 * below returns a FRESH token in the same call so the widget's current
 * tab keeps working without forcing an extra round trip, while any other
 * open tab/device is correctly signed out and must re-verify.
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
if (empty($input)) {
    $input = $_POST;
}

$chatId     = trim($input['chatId'] ?? '');
$action     = trim($input['action'] ?? '');
$currentPin = trim($input['currentPin'] ?? '');
$newPin     = trim($input['newPin'] ?? '');
$token      = trim($input['sessionToken'] ?? ''); // falls back to X-Chat-Token header inside chatRequireSessionToken()

if ($chatId === '' || !in_array($action, ['status', 'set', 'change', 'remove'], true)) {
    chatRespond(['success' => false, 'error' => 'Invalid request.']);
}

// Same gate every other hardened endpoint in this project uses.
chatRequireSessionToken($chatId, $token);

if ($action === 'status') {
    chatRespond(['success' => true, 'authTier' => chat_requires_pin($chatId) ? 'pin' : 'none']);
}

$ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
if (!chatCheckRateLimit('pin_manage_ip:' . $ip, 20, 600)) {
    chatRespond(['success' => false, 'error' => 'Too many attempts. Please wait a few minutes and try again.'], 429);
}

$pinFormat = '/^\d{6}$/';

if ($action === 'set') {
    if (chat_requires_pin($chatId)) {
        chatRespond(['success' => false, 'error' => 'A PIN is already set for this chat. Use "change" instead.']);
    }
    if (!preg_match($pinFormat, $newPin)) {
        chatRespond(['success' => false, 'error' => 'PIN must be exactly 6 digits.']);
    }
    set_pin($chatId, $newPin);
    chatRespond(['success' => true, 'authTier' => 'pin', 'sessionToken' => issue_token($chatId)]);
}

// 'change' and 'remove' both require proving the CURRENT PIN first.
if (!chat_requires_pin($chatId)) {
    chatRespond(['success' => false, 'error' => 'No PIN is currently set for this chat.']);
}

$throttle = check_pin_throttle($chatId);
if (!$throttle['allowed']) {
    chatRespond([
        'success'      => false,
        'throttled'    => true,
        'delaySeconds' => $throttle['delay_seconds'],
        'error'        => 'Too many attempts. Please wait before trying again.',
    ]);
}

if (!verify_pin($chatId, $currentPin)) {
    chatRespond(['success' => false, 'error' => 'Current PIN is incorrect.']);
}

if ($action === 'change') {
    if (!preg_match($pinFormat, $newPin)) {
        chatRespond(['success' => false, 'error' => 'New PIN must be exactly 6 digits.']);
    }
    set_pin($chatId, $newPin);
    chatRespond(['success' => true, 'authTier' => 'pin', 'sessionToken' => issue_token($chatId)]);
}

// $action === 'remove'
remove_pin($chatId);
chatRespond(['success' => true, 'authTier' => 'none', 'sessionToken' => issue_token($chatId)]);
