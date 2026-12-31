<?php
require_once __DIR__ . '/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * chat-logout.php
 *
 * CHAT-ISSUES TASK-3 (Claude), issue 32: server side of "End chat session".
 * POST {chatId, sessionToken}. Revokes that token.
 * CHAT-ISSUES TASK-4 (Claude): the remember-device step was removed with the password tier.
 * The reply is the same whether or not the token was valid.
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

chatRespond(['success' => true]);
