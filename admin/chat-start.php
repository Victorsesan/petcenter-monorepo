<?php
require_once __DIR__ . '/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * chat-start.php
 *
 * CHAT-ISSUES TASK-2A (Claude): first step of signing in. Takes the "Chat Live" form
 * (name, email, reason, optional chat ID), stores it and emails a 6-digit code.
 * It creates no chat, posts no message, issues no token and does not look up whether
 * the email or chat ID has a chat, so the reply is the same for every address.
 * chat-verify-code.php does the rest once the code is entered.
 */

header('Content-Type: application/json');
error_reporting(0);
@ini_set('display_errors', 0);

require_once __DIR__ . '/chat-config.php';
// TASK 11: chat-mail.php also sends the sign-in code (CHAT-ISSUES TASK-2A).
require_once __DIR__ . '/chat-mail.php';
require_once __DIR__ . '/includes/chat-auth.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    chatRespond(['success' => false, 'error' => 'POST required'], 405);
}

$input = chatJsonInput();
if (empty($input)) {
    $input = $_POST; // allow regular form POST too, not just JSON
}

// CHAT-ISSUES TASK-2C (Claude)
chatRequireTextFields($input, ['fullName', 'email', 'phone', 'reason', 'chatId', 'preferredLanguage']); // CHAT-ISSUES TASK-12B (Claude): phone added
if (isset($input['petContext']) && !is_array($input['petContext'])) {
    chatRespond(['success' => false, 'error' => 'Invalid value for petContext.'], 400);
}

$fullName  = trim($input['fullName'] ?? '');
$email     = trim($input['email'] ?? '');
$reason    = trim($input['reason'] ?? '');
$chatId    = trim($input['chatId'] ?? '');
$phone     = trim($input['phone'] ?? ''); // CHAT-ISSUES TASK-12B (Claude), issue 36: optional, shown to admins only
$petContext = $input['petContext'] ?? null; // { name, petId, thumbUrl, pageUrl } or null, Section 7b

$preferredLanguage = trim($input['preferredLanguage'] ?? '');
if (!chatValidLanguage($preferredLanguage)) {
    $preferredLanguage = CHAT_DEFAULT_LANGUAGE;
}

// ── Validation ───────────────────────────────────────────────────────────
if ($fullName === '') {
    chatRespond(['success' => false, 'error' => 'A valid name is required.']);
}
if (mb_strlen($fullName) > 80) {
    chatRespond(['success' => false, 'error' => 'Please keep your name to 80 characters or fewer.'], 400);
}
// CHAT-ISSUES TASK-2C (Claude): the name appears in emails and messages, so it may not carry a link.
if (preg_match('~(://|www\.|[\p{L}\p{N}-]\.(com|net|org|info|biz|io|co|ru|xyz|ly|me|app|dev|ng|uk|site|online|shop|top|link|click)(?![\p{L}\p{N}]))~iu', $fullName)) {
    chatRespond(['success' => false, 'error' => 'Please enter your name without links.'], 400);
}
// CHAT-ISSUES TASK-12B (Claude): same 30-character limit as the form field and the database column.
if (mb_strlen($phone) > 30) {
    chatRespond(['success' => false, 'error' => 'Please keep your phone number to 30 characters or fewer.'], 400);
}
if (!chatValidEmail($email)) {
    chatRespond(['success' => false, 'error' => 'A valid email is required.']);
}
if (!chatValidReason($reason)) {
    chatRespond(['success' => false, 'error' => 'Please select a reason for contacting us.']);
}

// CHAT-ISSUES TASK-2A (Claude): the code limits (3 per email per hour, 10 per IP in
// 10 minutes) replace the old start_ip limit and are enforced inside chat_code_create().
$result = chat_code_create('signin', $email, [
    'fullName'          => $fullName,
    'phone'             => $phone, // CHAT-ISSUES TASK-12B (Claude): saved by chat-verify-code.php after the code
    'reason'            => $reason,
    'chatId'            => $chatId,
    'petContext'        => $petContext,
    'preferredLanguage' => $preferredLanguage,
    // CHAT-ISSUES TASK-10B (Claude), issue 57: "Start new chat" on the closed card.
    'newChat'           => ($input['newChat'] ?? false) === true,
], 'chatSendSignInCode');

if (!$result['ok']) {
    if ($result['reason'] === 'limit') {
        chatRespond(['success' => false, 'error' => 'Too many codes were requested. Please wait and try again.'], 429);
    }
    chatRespond(['success' => false, 'error' => 'We could not send the code. Please try again later.'], 503);
}

chatRespond([
    'success'          => true,
    'codeRequired'     => true,
    'requestId'        => $result['requestId'],
    'expiresInSeconds' => CHAT_CODE_TTL_SECONDS,
]);
