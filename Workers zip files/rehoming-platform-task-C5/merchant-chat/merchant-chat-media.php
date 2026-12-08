<?php
/**
 * merchant-chat-media.php
 *
 * TASK-C5 START
 *
 * Streams a chat image to a verified participant of its thread. Chat media is
 * stored in merchant-chat-media/, which has a deny-all .htaccess, so this
 * endpoint is the ONLY way to read it. That is what makes an image as private
 * as the conversation it belongs to, instead of being reachable by anyone who
 * learns or guesses a file URL. (The admin chat serves its media from public
 * paths; that was not cloned.)
 *
 * The browser cannot attach a custom header to an <img src>, so the client
 * fetches this URL with the token header and shows the result as a blob URL.
 *
 * GET ?messageId=   (token in the X-Merchant-Chat-Token header)
 *
 * TASK C4 HOOK: a "pending review" state is enforced here, by refusing to
 * stream (or streaming a placeholder) for a held image.
 */

require_once __DIR__ . '/merchant-chat-config.php';

$principal = merchantChatRequireAuth();
$messageId = (int)($_GET['messageId'] ?? 0);
if ($messageId <= 0) {
    merchantChatRespond(['success' => false, 'error' => 'messageId is required'], 400);
}

$stmt = merchantChatDb()->prepare("SELECT thread_id, msg_type, media_path FROM merchant_chat_messages WHERE id = ? AND deleted_at IS NULL LIMIT 1");
$stmt->execute([$messageId]);
$msg = $stmt->fetch();
if (!$msg || $msg['msg_type'] !== 'image' || !$msg['media_path']) {
    merchantChatRespond(['success' => false, 'error' => 'Not found'], 404);
}

merchantChatRequireThread($principal, (int)$msg['thread_id']); // participant check

// Resolve strictly inside the media folder: realpath both sides so a crafted
// media_path can never escape it.
$base = realpath(MERCHANT_CHAT_MEDIA_DIR);
$full = realpath(__DIR__ . '/' . $msg['media_path']);
if ($base === false || $full === false || strpos($full, $base . DIRECTORY_SEPARATOR) !== 0 || !is_file($full)) {
    merchantChatRespond(['success' => false, 'error' => 'Not found'], 404);
}

$mime = array_search(strtolower(pathinfo($full, PATHINFO_EXTENSION)), MERCHANT_CHAT_IMAGE_ALLOWED_MIME, true);
if ($mime === false) {
    merchantChatRespond(['success' => false, 'error' => 'Not found'], 404);
}

header_remove('Content-Type');
header('Content-Type: ' . $mime);
header('Content-Length: ' . filesize($full));
header('X-Content-Type-Options: nosniff');
header('Cache-Control: private, max-age=3600');
readfile($full);
exit;

/* TASK-C5 END */
