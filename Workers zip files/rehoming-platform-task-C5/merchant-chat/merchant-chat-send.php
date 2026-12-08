<?php
/**
 * merchant-chat-send.php
 *
 * TASK-C5 START
 *
 * Sends one message: text, one optional staged image, or both. Cloned
 * pattern: chat-send.php (idempotency guard, resolve staged tokens BEFORE the
 * transaction, one atomic transaction, bot message fired inside the same
 * transaction so it lands chronologically after the triggering message).
 * Trimmed from its grouped multi-media arrays to ONE optional image.
 *
 * Token-gated from the first line. Two ways to address the message:
 *   - {threadId}                       reply or continue in an existing thread
 *   - {merchantId, petId, petName, petSpecies}   visitor's first message:
 *                                      the thread row is created here
 *
 * POST JSON (token in X-Merchant-Chat-Token header):
 *   threadId?, merchantId?, petId?, petName?, petSpecies?,
 *   text?, imageToken?, idempotencyKey?
 */

require_once __DIR__ . '/merchant-chat-config.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    merchantChatRespond(['success' => false, 'error' => 'POST required'], 405);
}

$principal = merchantChatRequireAuth();
$input = merchantChatInput();

$threadId   = (int)($input['threadId'] ?? 0);
$merchantId = (int)($input['merchantId'] ?? 0);
$text       = trim((string)($input['text'] ?? ''));
$imageToken = trim((string)($input['imageToken'] ?? '')); // ONE image per message by design
$idemKey    = mb_substr(trim((string)($input['idempotencyKey'] ?? '')), 0, 64);

if ($text === '' && $imageToken === '') {
    merchantChatRespond(['success' => false, 'error' => 'Message is empty'], 400);
}
if (mb_strlen($text) > MERCHANT_CHAT_MAX_MESSAGE_CHARS) {
    merchantChatRespond(['success' => false, 'error' => 'Message is too long (max ' . MERCHANT_CHAT_MAX_MESSAGE_CHARS . ' characters)'], 400);
}
if (!merchantChatCheckRateLimit('send:' . $principal['type'] . ':' . $principal['id'], MERCHANT_CHAT_SEND_LIMIT, MERCHANT_CHAT_SEND_WINDOW_SECONDS)) {
    log_audit($principal['type'], $principal['id'], 'send_rate_limited', []);
    merchantChatRespond(['success' => false, 'error' => 'You are sending messages too quickly. Please wait a moment.'], 429);
}

$db = merchantChatDb();
$thread = null;

if ($threadId > 0) {
    $thread = merchantChatRequireThread($principal, $threadId); // participant check
} else {
    // No thread yet: only a visitor can open one, and only toward a real merchant.
    if ($principal['type'] !== 'visitor') {
        merchantChatRespond(['success' => false, 'error' => 'threadId is required'], 400);
    }
    if ($merchantId <= 0 || !merchantChatAccountExists('merchant', $merchantId)) {
        merchantChatRespond(['success' => false, 'error' => 'Merchant not found'], 404);
    }
    $stmt = $db->prepare("SELECT * FROM merchant_chat_threads WHERE merchant_id = ? AND visitor_id = ? LIMIT 1");
    $stmt->execute([$merchantId, $principal['id']]);
    $thread = $stmt->fetch() ?: null;
}

// A closed thread (set by Task E2 when a merchant account is suspended or
// deleted) accepts no new messages.
if ($thread && $thread['status'] !== 'active') {
    merchantChatRespond(['success' => false, 'error' => 'This conversation is closed.', 'code' => 'closed'], 409);
}

// Idempotency guard against accidental double-sends (retry button, flaky network).
if ($thread && $idemKey !== '') {
    $stmt = $db->prepare("SELECT id FROM merchant_chat_messages WHERE thread_id = ? AND client_key = ? LIMIT 1");
    $stmt->execute([$thread['id'], $idemKey]);
    $dupe = $stmt->fetchColumn();
    if ($dupe) {
        merchantChatRespond(['success' => true, 'duplicate' => true, 'messageId' => (int)$dupe, 'threadId' => (int)$thread['id']]);
    }
}

// Validate the staged image token shape up front (it later becomes part of a file path).
if ($imageToken !== '' && !merchantChatValidStageToken($imageToken)) {
    merchantChatRespond(['success' => false, 'error' => 'Image upload not found or expired'], 410);
}

try {
    $db->beginTransaction();

    // ── Create the thread on a visitor's first message ────────────────────
    $isNewThread = false;
    if (!$thread) {
        $petId      = mb_substr(trim((string)($input['petId'] ?? '')), 0, 64);
        $petName    = mb_substr(trim((string)($input['petName'] ?? '')), 0, 120);
        $petSpecies = mb_substr(trim((string)($input['petSpecies'] ?? '')), 0, 60);
        $now = merchantChatNow();
        try {
            $db->prepare(
                "INSERT INTO merchant_chat_threads (merchant_id, visitor_id, pet_id, pet_name, pet_species, status, created_at, last_activity_at, unread_for_merchant, unread_for_visitor)
                 VALUES (?, ?, ?, ?, ?, 'active', ?, ?, 0, 0)"
            )->execute([$merchantId, $principal['id'], $petId ?: null, $petName ?: null, $petSpecies ?: null, $now, $now]);
            $isNewThread = true;
        } catch (PDOException $e) {
            // Two first-sends racing: the UNIQUE(merchant_id, visitor_id) key rejects the loser. Fall through and use the winner's row.
        }
        $stmt = $db->prepare("SELECT * FROM merchant_chat_threads WHERE merchant_id = ? AND visitor_id = ? LIMIT 1");
        $stmt->execute([$merchantId, $principal['id']]);
        $thread = $stmt->fetch();
    }
    $tid = (int)$thread['id'];

    // ── Resolve the staged image (must belong to this principal) ───────────
    $mediaPath = null;
    if ($imageToken !== '') {
        $mediaPath = merchantChatResolveStagedImage($imageToken, $tid, $principal);
        if (!$mediaPath) {
            $db->rollBack();
            merchantChatRespond(['success' => false, 'error' => 'Image upload not found or expired'], 410);
        }
    }

    // Is this the visitor's first-ever message in this thread? Counted BEFORE
    // this send's own insert, same ordering as chat-send.php.
    $isFirstVisitorMessage = false;
    if ($principal['type'] === 'visitor') {
        $stmt = $db->prepare("SELECT COUNT(*) FROM merchant_chat_messages WHERE thread_id = ? AND from_type = 'visitor'");
        $stmt->execute([$tid]);
        $isFirstVisitorMessage = ((int)$stmt->fetchColumn() === 0);
    }

    $now = merchantChatNow();
    $db->prepare(
        "INSERT INTO merchant_chat_messages (thread_id, from_type, msg_type, body, media_path, client_key, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'sent', ?)"
    )->execute([$tid, $principal['type'], $imageToken !== '' ? 'image' : 'text', $text !== '' ? $text : null, $mediaPath, $idemKey !== '' ? $idemKey : null, $now]);
    $messageId = (int)$db->lastInsertId();

    // Touch activity and flag the OTHER side as unread.
    $otherUnread = $principal['type'] === 'visitor' ? 'unread_for_merchant' : 'unread_for_visitor';
    $db->prepare("UPDATE merchant_chat_threads SET last_activity_at = ?, {$otherUnread} = 1 WHERE id = ?")->execute([$now, $tid]);

    // ── Bot-scenario firing: the merchant's configured 'enquiry_received'
    //    message, once, right after the visitor's first message. ───────────
    $botFired = false;
    if ($isFirstVisitorMessage) {
        $template = getMerchantBotMessage((int)$thread['merchant_id'], 'enquiry_received');
        if ($template !== null) {
            $body = merchantChatBotSubstitute($template, merchantChatAccountDisplayName('visitor', (int)$thread['visitor_id']));
            $db->prepare(
                "INSERT INTO merchant_chat_messages (thread_id, from_type, msg_type, body, status, created_at) VALUES (?, 'bot', 'text', ?, 'sent', ?)"
            )->execute([$tid, $body, $now]);
            $botFired = true;
        }
    }

    $db->commit();
} catch (Exception $e) {
    if ($db->inTransaction()) $db->rollBack();
    error_log('merchant-chat-send.php transaction failed: ' . $e->getMessage());
    merchantChatRespond(['success' => false, 'error' => 'Failed to send message. Please try again.'], 500);
}

log_audit($principal['type'], $principal['id'], 'message_sent', ['threadId' => $tid, 'messageId' => $messageId, 'image' => $mediaPath !== null, 'newThread' => $isNewThread, 'bot' => $botFired]);

merchantChatRespond([
    'success'   => true,
    'threadId'  => $tid,
    'messageId' => $messageId,
    'newThread' => $isNewThread,
]);

/* TASK-C5 END */
