<?php
require_once __DIR__ . '/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * chat-pin-reset.php
 *
 * CHAT-ISSUES TASK-5A (Claude): "Forgot PIN" (issues 9, 10). Uses the emailed-code
 * functions from TASK-2A with their own purpose, so a sign-in code cannot be used here
 * and a reset code cannot be used to sign in.
 *
 *   {action:'request', email, chatId?}  emails a code. Same reply for every address.
 *   {action:'verify',  requestId, code} checks the code (10 minutes, once, 5 tries).
 *   {action:'save',    requestId, newPin} replaces the PIN. Only after 'verify'.
 *
 * Nothing changes unless the code was sent and verified. No session token is issued:
 * the client signs in afterwards with the new PIN through chat-verify-code.php.
 */

header('Content-Type: application/json');
error_reporting(0);
@ini_set('display_errors', 0);

require_once __DIR__ . '/chat-config.php';
require_once __DIR__ . '/chat-mail.php';
require_once __DIR__ . '/includes/chat-auth.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    chatRespond(['success' => false, 'error' => 'POST required'], 405);
}

$input = chatJsonInput();
if (empty($input)) {
    $input = $_POST;
}
chatRequireTextFields($input, ['action', 'email', 'chatId', 'requestId', 'code', 'newPin', 'sessionToken']);

$action    = trim($input['action'] ?? '');
$requestId = trim($input['requestId'] ?? '');
$expired   = ['success' => false, 'code' => 'CODE_EXPIRED', 'error' => 'This code is no longer valid. Please request a new one.'];

if ($action === 'request') {
    $email  = trim($input['email'] ?? '');
    $chatId = trim($input['chatId'] ?? '');
    if (!chatValidEmail($email)) {
        chatRespond(['success' => false, 'error' => 'A valid email is required.']);
    }
    // The per-email and per-IP code limits are shared with sign-in (chat_code_create).
    $result = chat_code_create('pinreset', $email, ['chatId' => $chatId], 'chatSendSignInCode');
    if (!$result['ok']) {
        if ($result['reason'] === 'limit') {
            chatRespond(['success' => false, 'error' => 'Too many codes were requested. Please wait and try again.'], 429);
        }
        chatRespond(['success' => false, 'error' => 'We could not send the code. Your PIN has not changed.'], 503);
    }
    chatRespond(['success' => true, 'codeRequired' => true, 'requestId' => $result['requestId']]);
}

if ($action === 'verify') {
    $code = trim($input['code'] ?? '');
    if (!preg_match('/^\d{6}$/', $code)) {
        chatRespond(['success' => false, 'code' => 'BAD_CODE', 'error' => 'The code is 6 digits.']);
    }
    $check = chat_code_verify('pinreset', $requestId, $code);
    if ($check['status'] === 'wrong') {
        $n = $check['triesLeft'];
        chatRespond(['success' => false, 'code' => 'BAD_CODE', 'error' => 'That code is not correct. ' . $n . ($n === 1 ? ' try' : ' tries') . ' left.']);
    }
    if ($check['status'] !== 'ok') chatRespond($expired);
    chatRespond(['success' => true]);
}

if ($action === 'save') {
    $row = chat_code_verified_row('pinreset', $requestId);
    if (!$row) chatRespond($expired);

    // Checked before the code is spent, so a typing mistake can be corrected.
    $newPin = trim($input['newPin'] ?? '');
    if (!preg_match('/^\d{6}$/', $newPin)) {
        chatRespond(['success' => false, 'error' => 'PIN must be exactly 6 digits.']);
    }

    // Same choice of chat as chat-verify-code.php: the given chat ID if it belongs to the
    // verified email, otherwise the latest chat for that email.
    $data   = json_decode($row['payload'], true) ?: [];
    $chatId = (string)($data['chatId'] ?? '');
    $db     = chatDb();
    $thread = null;
    if ($chatId !== '') {
        $stmt = $db->prepare('SELECT chat_id FROM chat_threads WHERE chat_id = ? AND email = ? LIMIT 1');
        $stmt->execute([$chatId, $row['email']]);
        $thread = $stmt->fetch();
    }
    if (!$thread) {
        $stmt = $db->prepare('SELECT chat_id FROM chat_threads WHERE email = ? ORDER BY created_at DESC, id DESC LIMIT 1');
        $stmt->execute([$row['email']]);
        $thread = $stmt->fetch();
    }
    // Told only to someone who has proved they own the email address.
    if (!$thread || !chat_requires_pin($thread['chat_id'])) {
        chatRespond(['success' => false, 'code' => 'NO_PIN', 'error' => 'There is no PIN to reset. Please sign in again.']);
    }

    if (!chat_code_consume($row['id'])) chatRespond($expired);
    // CHAT-ISSUES TASK-6B (Claude): "Forgot PIN?" on the lock screen. A browser that still holds a
    // valid session for this chat, and has now also proved the email, is signed back in.
    $token = (string)($input['sessionToken'] ?? '');
    $reopen = !empty($input['unlock']) && $token !== '' && verify_token($token, $thread['chat_id']);
    set_pin($thread['chat_id'], $newPin); // also clears failed attempts and revokes all tokens
    log_audit($thread['chat_id'], 'chat-pin-reset.php', 'pin_reset');

    // A conversation lock was opened by the old PIN; the owner has just proved who they are.
    try {
        $db->prepare('UPDATE chat_lock_prefs SET locked = 0, panel_closed_at = NULL WHERE principal_id = ?')
           ->execute([$thread['chat_id']]);
    } catch (PDOException $e) {
        // chat_lock_prefs does not exist until the lock feature has been used once.
    }
    chatRespond($reopen
        ? ['success' => true, 'sessionToken' => issue_token($thread['chat_id'])]
        : ['success' => true]);
}

chatRespond(['success' => false, 'error' => 'Invalid request.'], 400);
