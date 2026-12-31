<?php
require_once __DIR__ . '/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * chat-send.php
 *
 * Customer sends a message turn: any combination of text, an image token,
 * an audio token, and a video token, submitted together from one Send
 * action. Written as one or more chat_messages rows sharing a single
 * group_id (Tier 1 item 12 — grouped multi-media send), inside one DB
 * transaction so the group is atomic: either the whole turn is saved, or
 * none of it is.
 *
 * Each token (image/audio/video) refers to a file already staged by
 * chat-upload-temp.php (image/audio) or upload-video-chunk.php's finalize
 * step (video) — this endpoint's job is only to move that staged file into
 * the thread's permanent chat-media folder and record it, never to handle
 * raw file uploads itself.
 */

header('Content-Type: application/json');
error_reporting(0);
@ini_set('display_errors', 0);

require_once __DIR__ . '/chat-config.php';
// TASK 11: live chat email notifications — see chat-mail.php for the two
// exact trigger scenarios (this file fires chatNotifyReopenedThread() at the
// done->waiting state transition below, not after the message finishes
// saving — see the inline comment at that call site for why).
require_once __DIR__ . '/chat-mail.php';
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

// CHAT-ISSUES TASK-2C (Claude), issue 43
chatRequireTextFields($input, ['chatId', 'text', 'imageToken', 'audioToken', 'videoToken', 'idempotencyKey', 'sessionToken']);
foreach (['imageTokens', 'videoTokens'] as $listName) {
    $list = $input[$listName] ?? [];
    if (!is_array($list) || count(array_filter($list, 'is_string')) !== count($list)) {
        chatRespond(['success' => false, 'error' => 'Invalid value for ' . $listName . '.'], 400);
    }
}
if (isset($input['replyToId']) && !is_scalar($input['replyToId'])) {
    chatRespond(['success' => false, 'error' => 'Invalid value for replyToId.'], 400);
}

$chatId         = trim($input['chatId'] ?? '');
$text           = trim($input['text'] ?? '');
// Accept both old single-token and new array formats
$imageTokens    = $input['imageTokens'] ?? (($input['imageToken'] ?? '') !== '' ? [$input['imageToken']] : []);
$audioToken     = trim($input['audioToken'] ?? '');
$videoTokens    = $input['videoTokens'] ?? (($input['videoToken'] ?? '') !== '' ? [$input['videoToken']] : []);
$replyToId      = $input['replyToId'] ?? null;
$idempotencyKey = trim($input['idempotencyKey'] ?? '');
/* TASK-1 START */
$sessionToken   = trim($input['sessionToken'] ?? '');
/* TASK-1 END */

// Ensure arrays
if (!is_array($imageTokens)) $imageTokens = [];
if (!is_array($videoTokens)) $videoTokens = [];
// Enforce limits server-side
$imageTokens = array_slice(array_filter($imageTokens), 0, 10);
$videoTokens = array_slice(array_filter($videoTokens), 0, 5);

if ($chatId === '') {
    chatRespond(['success' => false, 'error' => 'chatId is required'], 400);
}

// CHAT-ISSUES TASK-8B (Claude), issue 42
if (chatTextTooLong($text)) {
    chatRespond(['success' => false, 'error' => chatTooLongError()], 400);
}

$db = chatDb();

// CHAT-ISSUES TASK-8B (Claude), issue 47: answers "already saved" for a retry that arrives while the
// first attempt is still being written. The row lock makes this wait for that attempt to finish.
function chatSendStopIfSaved(PDO $db, $threadId, $key) {
    if ($key === '') return;
    $db->beginTransaction();
    $db->prepare('SELECT id FROM chat_threads WHERE id = ? FOR UPDATE')->execute([$threadId]);
    $stmt = $db->prepare('SELECT id FROM chat_messages WHERE thread_id = ? AND group_id = ? LIMIT 1');
    $stmt->execute([$threadId, $key]);
    $saved = (bool)$stmt->fetch();
    $db->commit();
    if ($saved) chatRespond(['success' => true, 'duplicate' => true, 'groupId' => $key]);
}

// ── Idempotency guard against accidental double-sends ───────────────────
if ($idempotencyKey !== '') {
    $stmt = $db->prepare(
        "SELECT id FROM chat_messages WHERE thread_id = (SELECT id FROM chat_threads WHERE chat_id = ?)
         AND group_id = ? LIMIT 1"
    );
    $stmt->execute([$chatId, $idempotencyKey]);
    if ($stmt->fetch()) {
        chatRespond(['success' => true, 'duplicate' => true, 'groupId' => $idempotencyKey]);
    }
}

// A turn needs at least ONE piece of content
if ($text === '' && empty($imageTokens) && $audioToken === '' && empty($videoTokens)) {
    chatRespond(['success' => false, 'error' => 'Message is empty'], 400);
}

$stmt = $db->prepare("SELECT * FROM chat_threads WHERE chat_id = ? LIMIT 1");
$stmt->execute([$chatId]);
$thread = $stmt->fetch();

if (!$thread) {
    chatRespond(['success' => false, 'error' => 'Chat not found'], 404);
}

/* TASK-1 START — this was the customer's own message-send endpoint, and
   previously the single biggest piece of the vulnerability this task
   exists to close: anyone who guessed/enumerated a chatId could send
   messages into that customer's conversation with no proof of ownership
   at all. Enforced here, right after the thread lookup (so an unknown
   chatId still gets the existing, more specific 404) and before anything
   below reads or mutates thread/message state. */
chatRequireSessionToken($chatId, $sessionToken);
/* TASK-1 END */

// CHAT-ISSUES TASK-2C (Claude), issue 37. Counted after the token check, so only the chat's owner uses
// up the allowance. Fixed one-minute window.
if (!chatCheckRateLimit('send:' . $chatId, 20, 60)) {
    chatRespond(['success' => false, 'error' => 'You are sending messages too quickly. Please wait a minute and try again.'], 429);
}

// WEBSITE-ISSUES TASK-19A (Claude, worker 19): set only if this request reopens the chat.
$reopenedHere = false;

// CHAT-ISSUES TASK-8B (Claude), issue 44: a reply may only point to a message in this chat.
if ($replyToId === '' || $replyToId === 0 || $replyToId === '0') $replyToId = null;
if ($replyToId !== null) {
    $found = false;
    if (ctype_digit((string)$replyToId)) {
        $stmt = $db->prepare('SELECT 1 FROM chat_messages WHERE id = ? AND thread_id = ?');
        $stmt->execute([(int)$replyToId, $thread['id']]);
        $found = (bool)$stmt->fetchColumn();
    }
    if (!$found) {
        chatRespond(['success' => false, 'error' => 'The message you are replying to is not in this chat.'], 400);
    }
    $replyToId = (int)$replyToId;
}

if ($thread['status'] === 'done') {
    // Sending into a Done thread re-opens it into the waiting queue.
    // The message for a return from the start screen is sent by chat-verify-code.php;
    // the reply to the customer's first message after a reopen is sent below, after
    // that message is inserted.
    // WEBSITE-ISSUES TASK-19A (Claude, worker 19): one request wins the reopen.
    $reopenedHere = chatReopenThread($db, $thread['id']);
}
if ($reopenedHere) {
    // TASK 11: Scenario 2 of the two email-notification triggers — admin-only
    // notification that a done thread was just reopened. Fired HERE, right
    // at the actual state transition, not after the message below finishes
    // saving: the UPDATE above is a standalone statement that commits
    // immediately, independent of the transaction further down in this file.
    // If it were gated behind that later transaction instead, an expired/
    // invalid upload token (chatResolveStagedToken() below can exit early
    // via chatRespond()) would skip the notification entirely — and since
    // the thread is already 'waiting' by then, no later request could ever
    // re-trigger it for this reopen event. Firing here guarantees exactly
    // one notification per genuine done-to-waiting transition, matching
    // what actually happened in the database, regardless of whether this
    // specific message payload goes on to save successfully.
    chatNotifyReopenedThread([
        'chat_id'   => $chatId,
        'email'     => $thread['email'],
        'full_name' => $thread['full_name'],
        'reason'    => $thread['reason'],
    ]);
}

$mediaDir = CHAT_MEDIA_DIR . $chatId . '/';
if (!is_dir($mediaDir)) {
    @mkdir($mediaDir, 0755, true);
}

// ── Resolve all tokens to staged temp files BEFORE the transaction ──────
// WEBSITE-ISSUES TASK-28A (Claude, worker 28), issue 34: only uploads staged by this side for this chat.
$stagedOwner = chatStagedOwner('user', $thread['chat_id']);
$resolved = []; // [ ['kind'=>'image','path'=>'...'], ... ]

foreach ($imageTokens as $tok) {
    $path = chatResolveStagedToken($tok, $stagedOwner);
    if (!$path) { chatSendStopIfSaved($db, $thread['id'], $idempotencyKey); chatRespond(['success' => false, 'error' => "Image upload not found or expired (token: $tok)"], 410); }
    $resolved[] = ['kind' => 'image', 'path' => $path];
}
if ($audioToken !== '') {
    $path = chatResolveStagedToken($audioToken, $stagedOwner);
    if (!$path) { chatSendStopIfSaved($db, $thread['id'], $idempotencyKey); chatRespond(['success' => false, 'error' => "Audio upload not found or expired"], 410); }
    $resolved[] = ['kind' => 'audio', 'path' => $path];
}
foreach ($videoTokens as $tok) {
    $path = chatResolveStagedToken($tok, $stagedOwner);
    if (!$path) { chatSendStopIfSaved($db, $thread['id'], $idempotencyKey); chatRespond(['success' => false, 'error' => "Video upload not found or expired (token: $tok)"], 410); }
    $resolved[] = ['kind' => 'video', 'path' => $path];
}

$groupId = $idempotencyKey !== '' ? $idempotencyKey : chatGenerateGroupId();
$insertStmt = $db->prepare(
    "INSERT INTO chat_messages (thread_id, from_type, msg_type, body, media_path, reply_to_id, group_id, status)
     VALUES (?, 'user', ?, ?, ?, ?, ?, 'sent')"
);

try {
    $db->beginTransaction();
    // CHAT-ISSUES TASK-2C (Claude): lock the thread row first, so parallel sends to one chat
    // queue instead of deadlocking (message insert, then thread update).
    // WEBSITE-ISSUES TASK-19A (Claude, worker 19): the row read under the lock decides the bot reply.
    $lockStmt = $db->prepare('SELECT * FROM chat_threads WHERE id = ? FOR UPDATE');
    $lockStmt->execute([$thread['id']]);
    $current = $lockStmt->fetch();

    // CHAT-ISSUES TASK-8B (Claude), issue 47: checked again under the lock, so two attempts with one
    // idempotency key can never both be saved.
    if ($idempotencyKey !== '') {
        $stmt = $db->prepare('SELECT id FROM chat_messages WHERE thread_id = ? AND group_id = ? LIMIT 1');
        $stmt->execute([$thread['id'], $idempotencyKey]);
        if ($stmt->fetch()) {
            $db->rollBack();
            chatRespond(['success' => true, 'duplicate' => true, 'groupId' => $idempotencyKey]);
        }
    }

    // Is this the customer's first-ever message in this thread? Counted under the lock and before
    // this turn's insert, so two quick first messages cannot both get the bot reply.
    $stmtCount = $db->prepare("SELECT COUNT(*) FROM chat_messages WHERE thread_id = ? AND from_type = 'user'");
    $stmtCount->execute([$thread['id']]);
    $isFirstUserMessage = ((int)$stmtCount->fetchColumn() === 0);

    $insertedIds = [];

    if ($text !== '') {
        $insertStmt->execute([$thread['id'], 'text', $text, null, $replyToId, $groupId]);
        $insertedIds[] = $db->lastInsertId();
    }

    foreach ($resolved as $item) {
        $kind     = $item['kind'];
        $tempPath = $item['path'];
        $ext = pathinfo($tempPath, PATHINFO_EXTENSION);
        $finalName = $kind . '_' . bin2hex(random_bytes(6)) . '.' . $ext;
        $finalPath = $mediaDir . $finalName;

        if (!chatMoveStagedFile($tempPath, $finalPath)) {
            throw new Exception("Failed to move staged $kind file into thread folder");
        }
        @unlink(preg_replace('/\.[a-zA-Z0-9]+$/', '.json', $tempPath)); // clean up the sidecar

        $relativePath = 'chat-media/' . $chatId . '/' . $finalName;
        $insertStmt->execute([$thread['id'], $kind, null, $relativePath, $replyToId, $groupId]);
        $insertedIds[] = $db->lastInsertId();
    }

    // Touch thread activity + unread flag for admins
    $db->prepare("UPDATE chat_threads SET last_activity_at = NOW(), unread_for_admin = 1 WHERE id = ?")
       ->execute([$thread['id']]);

    // WEBSITE-ISSUES TASK-19A START (Claude, worker 19), issue 5: at most one bot reply per message.
    // Scenario B: the first message after a reopen gets reopenFirstMessageAck, whether the message
    // or a return from the start screen reopened the chat. Scenario A: otherwise the first-ever
    // message gets firstMessageAck. The two are separate fields and never share a message.
    $reopenReplyDue = array_key_exists('bot_reopen_ack_pending', $current)
        ? !empty($current['bot_reopen_ack_pending'])
        : $reopenedHere;
    $ackField = null;
    if ($reopenReplyDue) {
        // No bot reply if an admin has already picked the chat up.
        if ($current['status'] === 'waiting') $ackField = 'reopenFirstMessageAck';
        if (array_key_exists('bot_reopen_ack_pending', $current)) {
            $db->prepare('UPDATE chat_threads SET bot_reopen_ack_pending = 0 WHERE id = ?')->execute([$thread['id']]);
        }
    } elseif ($isFirstUserMessage) {
        $ackField = 'firstMessageAck';
    }
    if ($ackField !== null) {
        $botProfile = chatGetBotProfile();
        if (!empty($botProfile['active']) && !empty($botProfile[$ackField])) {
            $ackBody = chatBotSubstitute($botProfile[$ackField], $thread['full_name']);
            $db->prepare("INSERT INTO chat_messages (thread_id, from_type, msg_type, body, status) VALUES (?, 'bot', 'text', ?, 'sent')")
               ->execute([$thread['id'], $ackBody]);
        }
    }
    // WEBSITE-ISSUES TASK-19A END

    // Clear any draft now that the message actually sent (Tier 1 item 14)
    $db->prepare("DELETE FROM chat_drafts WHERE draft_key = ?")->execute([$chatId]);

    $db->commit();

} catch (Exception $e) {
    $db->rollBack();
    error_log('chat-send.php transaction failed: ' . $e->getMessage());
    chatRespond(['success' => false, 'error' => 'Failed to send message. Please try again.'], 500);
}

chatRespond([
    'success'   => true,
    'groupId'   => $groupId,
    'messageIds' => $insertedIds,
]);
