<?php
require_once __DIR__ . '/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * chat-language-pref.php
 *
 * Handles customer's chat language preference:
 * - GET: retrieve current preferred_chat_language for a thread
 * - POST: update preferred_chat_language for a thread (customer-side)
 *
 * Admin Project 2, Task 3: Chat Language Preference Selection & Notice
 */

header('Content-Type: application/json');
error_reporting(0);
@ini_set('display_errors', 0);

require_once __DIR__ . '/chat-config.php';
/* TASK-1 START — session-token base layer */
require_once __DIR__ . '/includes/chat-auth.php';
/* TASK-1 END */

// CHAT-ISSUES TASK-11 (Claude): languages are checked with chatValidLanguage(), the same
// list the widget and chat-update-language.php use. Inputs must be text, and the session
// token is checked before the thread lookup, so unknown chat IDs are not revealed.

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    // GET: retrieve current language preference for a thread
    chatRequireTextFields($_GET, ['chatId', 'sessionToken']); // CHAT-ISSUES TASK-11 (Claude)
    $chatId = trim($_GET['chatId'] ?? '');
    $sessionToken = trim($_GET['sessionToken'] ?? '');

    if ($chatId === '') {
        chatRespond(['success' => false, 'error' => 'chatId is required'], 400);
    }

    /* TASK-1 START — enforce session token */
    chatRequireSessionToken($chatId, $sessionToken);
    /* TASK-1 END */

    $db = chatDb();

    // Verify thread exists and session token is valid
    $stmt = $db->prepare("SELECT * FROM chat_threads WHERE chat_id = ? LIMIT 1");
    $stmt->execute([$chatId]);
    $thread = $stmt->fetch();

    if (!$thread) {
        chatRespond(['success' => false, 'error' => 'Chat not found'], 404);
    }

    chatRespond([
        'success' => true,
        'preferred_chat_language' => $thread['preferred_chat_language'] ?? 'en',
    ]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    // POST: update language preference for a thread
    $input = chatJsonInput();
    if (empty($input)) {
        $input = $_POST;
    }

    chatRequireTextFields($input, ['chatId', 'preferredLanguage', 'sessionToken']); // CHAT-ISSUES TASK-11 (Claude)
    $chatId = trim($input['chatId'] ?? '');
    $preferredLanguage = trim($input['preferredLanguage'] ?? '');
    $sessionToken = trim($input['sessionToken'] ?? '');

    if ($chatId === '' || $preferredLanguage === '') {
        chatRespond(['success' => false, 'error' => 'chatId and preferredLanguage are required'], 400);
    }

    if (!chatValidLanguage($preferredLanguage)) {
        chatRespond(['success' => false, 'error' => 'Invalid language code'], 400);
    }

    /* TASK-1 START — enforce session token for customer requests */
    chatRequireSessionToken($chatId, $sessionToken);
    /* TASK-1 END */

    $db = chatDb();

    // Verify thread exists
    $stmt = $db->prepare("SELECT * FROM chat_threads WHERE chat_id = ? LIMIT 1");
    $stmt->execute([$chatId]);
    $thread = $stmt->fetch();

    if (!$thread) {
        chatRespond(['success' => false, 'error' => 'Chat not found'], 404);
    }

    // Update language preference
    $stmt = $db->prepare("UPDATE chat_threads SET preferred_chat_language = ? WHERE chat_id = ?");
    $stmt->execute([$preferredLanguage, $chatId]);

    chatRespond([
        'success' => true,
        'preferred_chat_language' => $preferredLanguage,
    ]);
    exit;
}

chatRespond(['success' => false, 'error' => 'Method not allowed'], 405);