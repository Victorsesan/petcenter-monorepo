<?php
/**
 * chat-logout.php
 *
 * CHAT-ISSUES TASK-3 (Claude), issue 32: server side of "End chat session".
 * POST {chatId, sessionToken}. Revokes that token and forgets this browser's
 * remember-device cookie. The reply is the same whether or not the token was valid.
 * It deliberately does not require an unlocked chat: signing out is always allowed.
 */

header('Content-Type: application/json');
error_reporting(0);
@ini_set('display_errors', 0);

require_once __DIR__ . '/chat-config.php';
require_once __DIR__ . '/includes/chat-auth.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    chatRespond(['success' => false, 'error' => 'POST required'], 405);
}

$input  = chatJsonInput();
$chatId = isset($input['chatId']) && is_string($input['chatId']) ? trim($input['chatId']) : '';
$token  = isset($input['sessionToken']) && is_string($input['sessionToken']) ? $input['sessionToken'] : '';

if ($chatId !== '' && $token !== '') {
    revoke_token($token, $chatId);
}

// Forget the remembered device. Written inline so it does not depend on the password files,
// which Task 4 removes; on an install without the table there is nothing to delete.
$remember = $_COOKIE['pc_chat_remember'] ?? '';
if (is_string($remember) && $remember !== '') {
    try {
        chatDb()->prepare('DELETE FROM chat_remember_device WHERE device_fingerprint = ?')
                ->execute([hash('sha256', $remember)]);
    } catch (PDOException $e) {
        error_log('chat-logout.php: could not remove remembered device: ' . $e->getMessage());
    }
    setcookie('pc_chat_remember', '', [
        'expires' => time() - 3600, 'path' => '/', 'secure' => true, 'httponly' => true, 'samesite' => 'Lax',
    ]);
}

chatRespond(['success' => true]);
