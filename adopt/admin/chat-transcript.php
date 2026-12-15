<?php
/**
 * chat-transcript.php
 *
 * Handles voice message transcriptions:
 * - GET: retrieve existing transcript for a message
 * - POST: generate/save transcript for a message (runs client-side STT via Transformers.js,
 *         this endpoint just persists the result)
 *
 * Admin Project 2, Task 1a: Transcription Build (Admin -> Customer Direction)
 * Task 1b will use the same endpoint for Customer -> Admin direction.
 */

header('Content-Type: application/json');
error_reporting(0);
@ini_set('display_errors', 0);

require_once __DIR__ . '/chat-config.php';
/* TASK-1 START — session-token base layer */
require_once __DIR__ . '/includes/chat-auth.php';
/* TASK-1 END */

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    // GET: retrieve transcript for a message
    $messageId = (int)($_GET['messageId'] ?? 0);
    $chatId = trim($_GET['chatId'] ?? '');
    $sessionToken = trim($_GET['sessionToken'] ?? '');

    if (!$messageId || $chatId === '') {
        chatRespond(['success' => false, 'error' => 'messageId and chatId are required'], 400);
    }

    $db = chatDb();

    // Verify thread exists and session token is valid
    $stmt = $db->prepare("SELECT * FROM chat_threads WHERE chat_id = ? LIMIT 1");
    $stmt->execute([$chatId]);
    $thread = $stmt->fetch();

    if (!$thread) {
        chatRespond(['success' => false, 'error' => 'Chat not found'], 404);
    }

    /* TASK-1 START — enforce session token */
    chatRequireSessionToken($chatId, $sessionToken);
    /* TASK-1 END */

    // Get the message and its transcript
    $stmt = $db->prepare("SELECT id, transcript, msg_type, from_type, media_path FROM chat_messages WHERE id = ? AND thread_id = ? AND deleted_at IS NULL LIMIT 1");
    $stmt->execute([$messageId, $thread['id']]);
    $message = $stmt->fetch();

    if (!$message) {
        chatRespond(['success' => false, 'error' => 'Message not found'], 404);
    }

    if ($message['msg_type'] !== 'audio') {
        chatRespond(['success' => false, 'error' => 'Message is not a voice message'], 400);
    }

    chatRespond([
        'success' => true,
        'transcript' => $message['transcript'],
        'messageId' => $message['id'],
        'preferred_chat_language' => $thread['preferred_chat_language'] ?? 'en',
    ]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    // POST: save transcript for a message (generated client-side via Transformers.js)
    $input = chatJsonInput();
    if (empty($input)) {
        $input = $_POST;
    }

    $messageId = (int)($input['messageId'] ?? 0);
    $chatId = trim($input['chatId'] ?? '');
    $transcript = trim($input['transcript'] ?? '');
    $sessionToken = trim($input['sessionToken'] ?? '');
    $adminId = (int)($input['adminId'] ?? 0);

    if (!$messageId || $chatId === '' || $transcript === '') {
        chatRespond(['success' => false, 'error' => 'messageId, chatId, and transcript are required'], 400);
    }

    $db = chatDb();

    // Verify thread exists
    $stmt = $db->prepare("SELECT * FROM chat_threads WHERE chat_id = ? LIMIT 1");
    $stmt->execute([$chatId]);
    $thread = $stmt->fetch();

    if (!$thread) {
        chatRespond(['success' => false, 'error' => 'Chat not found'], 404);
    }

    // For customer-side requests, enforce session token
    if (!$adminId) {
        /* TASK-1 START — enforce session token for customer requests */
        chatRequireSessionToken($chatId, $sessionToken);
        /* TASK-1 END */
    } else {
        // For admin requests, enforce admin auth
        chatRequireAdmin();
        if (!chatValidateAdminId($adminId)) {
            chatRespond(['success' => false, 'error' => 'Invalid admin profile'], 400);
        }
        // Verify admin owns this message or is assigned to thread
        if ((int)$thread['assigned_admin_id'] !== $adminId) {
            chatRespond(['success' => false, 'error' => 'Not authorized for this chat'], 403);
        }
    }

    // Verify message exists and is audio
    $stmt = $db->prepare("SELECT id, msg_type FROM chat_messages WHERE id = ? AND thread_id = ? AND deleted_at IS NULL LIMIT 1");
    $stmt->execute([$messageId, $thread['id']]);
    $message = $stmt->fetch();

    if (!$message) {
        chatRespond(['success' => false, 'error' => 'Message not found'], 404);
    }

    if ($message['msg_type'] !== 'audio') {
        chatRespond(['success' => false, 'error' => 'Message is not a voice message'], 400);
    }

    // Save transcript
    $stmt = $db->prepare("UPDATE chat_messages SET transcript = ? WHERE id = ?");
    $stmt->execute([$transcript, $messageId]);

    chatRespond([
        'success' => true,
        'messageId' => $messageId,
    ]);
    exit;
}

chatRespond(['success' => false, 'error' => 'Method not allowed'], 405);