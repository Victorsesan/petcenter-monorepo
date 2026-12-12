<?php
/**
 * merchant-chat-poll.php
 *
 * TASK-C5 START
 *
 * Poll/receive for one thread. Cloned pattern: chat-poll.php
 * (messages-since-lastMessageId, mark-other-side-seen, clear own unread).
 * Typing/recording indicators and the events stream are intentionally not
 * cloned (out of this task's narrowed scope).
 *
 * Difference from chat-poll.php: that endpoint treats chatId as the
 * credential. This one needs a verified token (merchantChatRequireAuth) AND
 * confirms the token's account is a participant of the requested thread
 * (merchantChatRequireThread). Neither check can be skipped.
 *
 * GET ?threadId=&lastMessageId=   (token in the X-Merchant-Chat-Token header)
 */

require_once __DIR__ . '/merchant-chat-config.php';

$principal = merchantChatRequireAuth();

$threadId      = (int)($_GET['threadId'] ?? 0);
$lastMessageId = (int)($_GET['lastMessageId'] ?? 0);
if ($threadId <= 0) {
    merchantChatRespond(['success' => false, 'error' => 'threadId is required'], 400);
}

$thread = merchantChatRequireThread($principal, $threadId);
$db = merchantChatDb();

// Read receipts: mark the OTHER side's messages seen. Bot messages count as
// the merchant side, so a visitor polling marks them seen too.
$otherTypes = $principal['type'] === 'visitor' ? ['merchant', 'bot'] : ['visitor'];
$ph = implode(',', array_fill(0, count($otherTypes), '?'));
$db->prepare("UPDATE merchant_chat_messages SET status = 'seen' WHERE thread_id = ? AND from_type IN ($ph) AND status != 'seen' AND deleted_at IS NULL")
   ->execute(array_merge([$threadId], $otherTypes));

// Clear this principal's own unread flag.
$unreadColumn = $principal['type'] === 'visitor' ? 'unread_for_visitor' : 'unread_for_merchant';
if ((int)$thread[$unreadColumn] === 1) {
    $db->prepare("UPDATE merchant_chat_threads SET {$unreadColumn} = 0 WHERE id = ?")->execute([$threadId]);
}

$stmt = $db->prepare(
    "SELECT id, from_type, msg_type, body, media_path, status, created_at
     FROM merchant_chat_messages
     WHERE thread_id = ? AND id > ? AND deleted_at IS NULL
     ORDER BY id ASC LIMIT 200"
);
$stmt->execute([$threadId, $lastMessageId]);
$messages = $stmt->fetchAll();

// The internal media_path is never exposed. Images are fetched through the
// authenticated merchant-chat-media.php endpoint instead.
foreach ($messages as &$m) {
    $m['id'] = (int)$m['id'];
    $m['media_url'] = ($m['msg_type'] === 'image' && $m['media_path']) ? 'merchant-chat-media.php?messageId=' . $m['id'] : null;
    unset($m['media_path']);
}
unset($m);

// Sender names so the client can label bubbles without a second request.
$merchantName = merchantChatAccountDisplayName('merchant', (int)$thread['merchant_id']);
$visitorName  = merchantChatAccountDisplayName('visitor', (int)$thread['visitor_id']);

merchantChatRespond([
    'success'      => true,
    'status'       => $thread['status'],
    'messages'     => $messages,
    'merchantName' => $merchantName,
    'visitorName'  => $visitorName,
]);

/* TASK-C5 END */
