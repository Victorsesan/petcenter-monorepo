<?php
require_once __DIR__ . '/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * chat-transcript.php
 *
 * WEBSITE-ISSUES TASK-18A (Claude, worker 18), issue 2: the one voice transcription endpoint.
 * POST {chatId, messageId} with either a customer session token for that chat, or the admin token
 * (X-Admin-Token) plus an optional targetLanguage. The server transcribes with Groq, translates into
 * the reader's language when the spoken one differs, and saves both, so Groq is asked only once per
 * message and language. Customers read their chat language; admins default to English.
 */

header('Content-Type: application/json');
header('Cache-Control: no-store');
error_reporting(0);
@ini_set('display_errors', 0);

require_once __DIR__ . '/chat-config.php';
require_once __DIR__ . '/includes/chat-auth.php';
require_once __DIR__ . '/includes/chat-groq.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    chatRespond(['success' => false, 'error' => 'POST required'], 405);
}

$input = chatJsonInput();
if (empty($input)) $input = $_POST;
chatRequireTextFields($input, ['chatId', 'sessionToken', 'targetLanguage']);

$chatId    = trim($input['chatId'] ?? '');
$messageId = (int)($input['messageId'] ?? 0);
if ($chatId === '' || $messageId <= 0) {
    chatRespond(['success' => false, 'error' => 'chatId and messageId are required'], 400);
}

$isAdmin = chatIsAdminAuthenticated();
if (!$isAdmin) {
    // Also refuses a locked chat (423).
    chatRequireSessionToken($chatId, trim($input['sessionToken'] ?? ''));
}

$db = chatDb();
$stmt = $db->prepare("SELECT id, preferred_chat_language FROM chat_threads WHERE chat_id = ? LIMIT 1");
$stmt->execute([$chatId]);
$thread = $stmt->fetch();
if (!$thread) chatRespond(['success' => false, 'error' => 'Chat not found'], 404);

chatEnsureTranscriptSchema($db);

$stmt = $db->prepare("SELECT id, msg_type, media_path, transcript, transcript_status, transcript_language
    FROM chat_messages WHERE id = ? AND thread_id = ? AND deleted_at IS NULL LIMIT 1");
$stmt->execute([$messageId, $thread['id']]);
$message = $stmt->fetch();
if (!$message) chatRespond(['success' => false, 'error' => 'Message not found'], 404);
if ($message['msg_type'] !== 'audio') {
    chatRespond(['success' => false, 'error' => 'Message is not a voice message'], 400);
}

$target = $isAdmin ? trim($input['targetLanguage'] ?? '') : (string)$thread['preferred_chat_language'];
if (!chatValidLanguage($target)) $target = CHAT_DEFAULT_LANGUAGE;

// Only requests that reach Groq count against the limit; saved results are free.
function chatTranscriptAllowGroq() {
    static $allowed = null;
    if ($allowed === null) $allowed = chatCheckRateLimit('transcribe_ip:' . chatClientIp(), 40, 600);
    return $allowed;
}

// 'done' marks a server transcript. Text left by the old in-browser engine has another status.
$original = $message['transcript_status'] === 'done' ? trim((string)$message['transcript']) : '';
$spoken = $message['transcript_language'];

if ($original === '') {
    $path = (string)$message['media_path'];
    if (!preg_match(CHAT_MEDIA_PATH_PATTERN, $path) || !is_file(__DIR__ . '/' . $path)
        || filesize(__DIR__ . '/' . $path) === 0 || filesize(__DIR__ . '/' . $path) > CHAT_VOICE_MAX_BYTES) {
        chatRespond(['success' => false, 'error' => 'Recording unavailable'], 404);
    }
    if (!chatTranscriptAllowGroq()) chatRespond(['success' => false, 'error' => CHAT_BUSY_MESSAGE], 429);

    // One request at a time per message; a claim older than 120s belongs to a request that died.
    $claim = $db->prepare("UPDATE chat_messages SET transcript_status = 'pending', transcript_started_at = NOW()
        WHERE id = ? AND (transcript_status != 'pending' AND transcript_status != 'done'
            OR transcript_status = 'pending' AND (transcript_started_at IS NULL OR transcript_started_at < NOW() - INTERVAL 120 SECOND))");
    $claim->execute([$messageId]);
    if ($claim->rowCount() === 0) {
        chatRespond(['success' => false, 'error' => 'Still transcribing, try again in a few seconds'], 409);
    }

    $result = chatGroqTranscribe(__DIR__ . '/' . $path);
    if (!$result['ok']) {
        $db->prepare("UPDATE chat_messages SET transcript_status = 'failed' WHERE id = ?")->execute([$messageId]);
        chatRespond(['success' => false, 'error' => $result['error']], $result['busy'] ? 429 : 502);
    }
    $original = $result['text'];
    $spoken = $result['language'];
    $db->prepare("UPDATE chat_messages SET transcript = ?, transcript_status = 'done', transcript_language = ? WHERE id = ?")
       ->execute([$original, $spoken, $messageId]);
}

$reply = ['success' => true, 'messageId' => $messageId, 'transcript' => $original,
    'language' => $spoken ?: $target, 'targetLanguage' => $target, 'translated' => false];

if ($spoken !== $target) {
    $stmt = $db->prepare("SELECT body FROM chat_transcripts WHERE message_id = ? AND language = ?");
    $stmt->execute([$messageId, $target]);
    $translation = $stmt->fetchColumn();
    if ($translation === false) {
        $result = chatTranscriptAllowGroq()
            ? chatGroqTranslate($original, $target)
            : ['ok' => false, 'error' => CHAT_BUSY_MESSAGE];
        if ($result['ok']) {
            $translation = $result['text'];
            $db->prepare("INSERT IGNORE INTO chat_transcripts (message_id, language, body) VALUES (?, ?, ?)")
               ->execute([$messageId, $target, $translation]);
        } else {
            // The original is still shown, with a button to try the translation again.
            $reply['notice'] = $result['error'];
        }
    }
    if ($translation !== false) {
        $reply['transcript'] = $translation;
        $reply['language'] = $target;
        $reply['translated'] = $translation !== $original;
    }
}

chatRespond($reply);
