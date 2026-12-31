<?php
require_once __DIR__ . '/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * chat-message-delete.php
 *
 * The missing write-side trigger for message deletion (Tier 2 7a / NEXT UP).
 * Schema (deleted_at) and read-side filtering already existed in
 * chat-poll.php and chat-history.php before this file was written — this
 * endpoint only sets the column, with ownership + time-window validation.
 *
 * Two callers, same endpoint:
 *  - Customer deleting their own message: identified by chatId (no admin
 *    auth), can only delete their own from_type='user' messages.
 *  - Admin deleting their own reply: requires admin auth + adminId,
 *    can only delete their own from_type='admin' messages where
 *    admin_id matches.
 *
 * Neither side can delete the other's messages, and neither can delete
 * 'system' messages (the automated first response) — that's permanent
 * thread history by design.
 */

header('Content-Type: application/json');
error_reporting(0);
@ini_set('display_errors', 0);

require_once __DIR__ . '/chat-config.php';
/* TASK-1 START — session-token base layer */
require_once __DIR__ . '/includes/chat-auth.php';
/* TASK-1 END */

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    chatRespond(['success' => false, 'error' => 'POST required'], 405);
}

$input = chatJsonInput();
if (empty($input)) {
    $input = $_POST;
}

$chatId    = trim($input['chatId'] ?? '');
$messageId = (int)($input['messageId'] ?? 0);
$adminId   = (int)($input['adminId'] ?? 0); // only present for admin-side deletes
/* TASK-1 START */
$sessionToken = trim($input['sessionToken'] ?? '');
/* TASK-1 END */

if ($chatId === '' || !$messageId) {
    chatRespond(['success' => false, 'error' => 'chatId and messageId are required'], 400);
}

$db = chatDb();

$stmt = $db->prepare("SELECT id FROM chat_threads WHERE chat_id = ? LIMIT 1");
$stmt->execute([$chatId]);
$threadId = $stmt->fetchColumn();

if (!$threadId) {
    chatRespond(['success' => false, 'error' => 'Chat not found'], 404);
}

$stmt = $db->prepare("SELECT * FROM chat_messages WHERE id = ? AND thread_id = ?");
$stmt->execute([$messageId, $threadId]);
$message = $stmt->fetch();

if (!$message) {
    chatRespond(['success' => false, 'error' => 'Message not found'], 404);
}

if ($message['deleted_at']) {
    chatRespond(['success' => true, 'alreadyDeleted' => true]);
}

if ($message['from_type'] === 'system') {
    chatRespond(['success' => false, 'error' => 'This message cannot be deleted'], 403);
}

// ── Ownership check ──────────────────────────────────────────────────────
if ($adminId) {
    chatRequireAdmin();
    if (!chatValidateAdminId($adminId)) {
        chatRespond(['success' => false, 'error' => 'That admin profile no longer exists or is inactive.'], 400);
    }
    if ($message['from_type'] !== 'admin' || (int)$message['admin_id'] !== $adminId) {
        chatRespond(['success' => false, 'error' => 'You can only delete your own messages'], 403);
    }
} else {
    if ($message['from_type'] !== 'user') {
        chatRespond(['success' => false, 'error' => 'You can only delete your own messages'], 403);
    }
    /* TASK-1 START — same gap as chat-message-edit.php's customer branch:
       previously anyone who knew a chatId + messageId could delete that
       customer's own message with no proof they actually own the
       conversation. A valid session token for this exact chatId is now
       required. */
    chatRequireSessionToken($chatId, $sessionToken);
    /* TASK-1 END */
}

// ── Time window check ────────────────────────────────────────────────────
// CHAT-ISSUES TASK-1A (Claude): message age comes from the database clock.
$ageStmt = chatDb()->prepare("SELECT TIMESTAMPDIFF(SECOND, created_at, NOW()) FROM chat_messages WHERE id = ?");
$ageStmt->execute([$message['id']]);
$minutesSinceSent = (int)$ageStmt->fetchColumn() / 60;
if (CHAT_EDIT_DELETE_WINDOW_MINUTES > 0 && $minutesSinceSent > CHAT_EDIT_DELETE_WINDOW_MINUTES) {
    chatRespond(['success' => false, 'error' => 'This message is too old to delete (window: ' . CHAT_EDIT_DELETE_WINDOW_MINUTES . ' minutes)'], 403);
}

$db->prepare("UPDATE chat_messages SET deleted_at = NOW() WHERE id = ?")->execute([$messageId]);
// WEBSITE-ISSUES TASK-16A (Claude, worker 16), issue 1: tell open chats on both sides.
chatRecordMessageEvent($db, $threadId, 'message_deleted', $messageId, $adminId);

chatRespond(['success' => true, 'messageId' => $messageId]);
