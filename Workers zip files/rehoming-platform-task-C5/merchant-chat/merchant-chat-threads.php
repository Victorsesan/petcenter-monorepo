<?php
/**
 * merchant-chat-threads.php
 *
 * TASK-C5 START
 *
 * Conversation-thread listing: the inbox list for the calling account.
 *
 * Why this is NOT a clone of chat-admin-list.php: that endpoint is built
 * around the admin support queue (waiting / mine / others' / done / archived
 * tabs, claim state, bulk archive, lookup by chat ID or email). None of those
 * concepts exist here: there is one thread per merchant+visitor pair, no
 * claiming, and archive was explicitly excluded from this task. What IS
 * reused is its core shape: a newest-activity-first list with a preview line
 * and an unread flag per row. The query is a plain filter on the caller's own
 * side of the thread table.
 *
 * Works for both principal types: a visitor sees threads where visitor_id is
 * theirs; a merchant sees threads where merchant_id is theirs. The caller's
 * identity comes only from the verified token, never from a request field,
 * so an account cannot list someone else's inbox.
 *
 * GET ?limit=&offset=   (token in the X-Merchant-Chat-Token header)
 */

require_once __DIR__ . '/merchant-chat-config.php';

$principal = merchantChatRequireAuth();

$limit  = max(1, min(100, (int)($_GET['limit'] ?? 50)));
$offset = max(0, (int)($_GET['offset'] ?? 0));

$myColumn     = $principal['type'] === 'visitor' ? 'visitor_id' : 'merchant_id';
$theirColumn  = $principal['type'] === 'visitor' ? 'merchant_id' : 'visitor_id';
$theirType    = $principal['type'] === 'visitor' ? 'merchant' : 'visitor';
$unreadColumn = $principal['type'] === 'visitor' ? 'unread_for_visitor' : 'unread_for_merchant';

$db = merchantChatDb();

$stmt = $db->prepare(
    "SELECT id, merchant_id, visitor_id, pet_id, pet_name, pet_species, status, last_activity_at, {$unreadColumn} AS unread
     FROM merchant_chat_threads
     WHERE {$myColumn} = ?
     ORDER BY last_activity_at DESC, id DESC
     LIMIT {$limit} OFFSET {$offset}"
);
$stmt->execute([$principal['id']]);
$threads = $stmt->fetchAll();

// Last-message preview, one lookup per row (page size is capped at 100).
$lastStmt = $db->prepare(
    "SELECT from_type, msg_type, body, created_at FROM merchant_chat_messages
     WHERE thread_id = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1"
);

$out = [];
foreach ($threads as $t) {
    $lastStmt->execute([$t['id']]);
    $last = $lastStmt->fetch();
    $preview = '';
    if ($last) {
        $preview = $last['msg_type'] === 'image' && !$last['body'] ? 'Photo' : mb_substr((string)$last['body'], 0, 90);
    }
    $out[] = [
        'threadId'       => (int)$t['id'],
        'counterpart'    => [
            'type' => $theirType,
            'id'   => (int)$t[$theirColumn],
            'name' => merchantChatAccountDisplayName($theirType, (int)$t[$theirColumn]),
        ],
        'pet'            => $t['pet_id'] ? ['id' => $t['pet_id'], 'name' => $t['pet_name'], 'species' => $t['pet_species']] : null,
        'status'         => $t['status'],
        'unread'         => (int)$t['unread'] === 1,
        'lastActivityAt' => $t['last_activity_at'],
        'preview'        => $preview,
        'lastFromType'   => $last ? $last['from_type'] : null,
    ];
}

// Total unread across the WHOLE inbox (not just this page), for a nav badge.
$stmt = $db->prepare("SELECT COUNT(*) FROM merchant_chat_threads WHERE {$myColumn} = ? AND {$unreadColumn} = 1");
$stmt->execute([$principal['id']]);

merchantChatRespond([
    'success'     => true,
    'threads'     => $out,
    'unreadCount' => (int)$stmt->fetchColumn(),
]);

/* TASK-C5 END */
