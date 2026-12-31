<?php
/**
 * chat-translate.php
 *
 * WEBSITE-ISSUES TASK-27A (Claude, worker 27), issue 33: translates typed chat messages.
 * POST {chatId, messageIds: [..]} with either a customer session token for that chat, or the admin
 * token (X-Admin-Token) plus an optional targetLanguage. Each side gets only the other side's
 * messages: customers in their chat language, admins in their "Translate to" language (English by
 * default). Results are saved, so Groq is asked once per message text and language.
 *
 * Reply: results[] of {messageId, translated, text?, sourceLanguage?}, {messageId, error} when the
 * message could not be translated (show the original), or {messageId, more: true} (ask again).
 */

header('Content-Type: application/json');
header('Cache-Control: no-store');
require_once __DIR__ . '/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): shared security headers
error_reporting(0);
@ini_set('display_errors', 0);

require_once __DIR__ . '/chat-config.php';
require_once __DIR__ . '/includes/chat-auth.php';
require_once __DIR__ . '/includes/chat-groq.php';

const CHAT_TRANSLATE_MAX_IDS = 30;     // messages looked at per call
const CHAT_TRANSLATE_MAX_CHARS = 6000; // text sent to Groq per call (one longer message goes alone)

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    chatRespond(['success' => false, 'error' => 'POST required'], 405);
}

$input = chatJsonInput();
if (empty($input)) $input = $_POST;
chatRequireTextFields($input, ['chatId', 'sessionToken', 'targetLanguage']);

$chatId = trim($input['chatId'] ?? '');
$ids = is_array($input['messageIds'] ?? null) ? $input['messageIds'] : [];
$ids = array_values(array_unique(array_filter(array_map(
    fn($id) => is_scalar($id) ? (int)$id : 0, $ids), fn($id) => $id > 0)));
$ids = array_slice($ids, 0, CHAT_TRANSLATE_MAX_IDS);
if ($chatId === '' || !$ids) {
    chatRespond(['success' => false, 'error' => 'chatId and messageIds are required'], 400);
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

$target = $isAdmin ? trim($input['targetLanguage'] ?? '') : (string)$thread['preferred_chat_language'];
if (!chatValidLanguage($target)) $target = CHAT_DEFAULT_LANGUAGE;

chatEnsureTranslationSchema($db);

$from = $isAdmin ? "m.from_type = 'user'" : "m.from_type IN ('admin', 'bot')";
$marks = implode(',', array_fill(0, count($ids), '?'));
$stmt = $db->prepare("SELECT m.id, m.body, t.source_hash, t.source_language, t.body AS translation
    FROM chat_messages m
    LEFT JOIN chat_translations t ON t.message_id = m.id AND t.language = ?
    WHERE m.thread_id = ? AND m.id IN ($marks) AND m.msg_type = 'text' AND m.deleted_at IS NULL AND $from
    ORDER BY m.id DESC"); // newest first: those are on screen
$stmt->execute(array_merge([$target, $thread['id']], $ids));

function chatTranslationResult($id, $translation, $source) {
    if ($translation === null) return ['messageId' => $id, 'translated' => false];
    return ['messageId' => $id, 'translated' => true, 'text' => $translation, 'sourceLanguage' => $source];
}

$results = [];
$batch = [];
$chars = 0;
foreach ($stmt->fetchAll() as $row) {
    $id = (int)$row['id'];
    $text = (string)$row['body'];
    if ($row['source_hash'] === hash('sha256', $text)) {
        $results[] = chatTranslationResult($id, $row['translation'], $row['source_language']);
    } elseif (!chatNeedsTranslation($text, $target)) {
        $results[] = chatTranslationResult($id, null, null);
    } elseif ($batch && $chars + strlen($text) > CHAT_TRANSLATE_MAX_CHARS) {
        $results[] = ['messageId' => $id, 'more' => true];
    } else {
        $batch[$id] = $text;
        $chars += strlen($text);
    }
}

if ($batch) {
    // Only calls that reach Groq count; saved results are free.
    $key = 'translate_' . ($isAdmin ? 'admin' : 'ip') . ':' . chatClientIp();
    $answer = chatCheckRateLimit($key, $isAdmin ? 60 : 30, 600)
        ? chatGroqTranslateBatch($batch, $target)
        : ['ok' => false, 'error' => CHAT_BUSY_MESSAGE];

    $save = $db->prepare("INSERT INTO chat_translations (message_id, language, source_hash, source_language, body)
        VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE source_hash = VALUES(source_hash),
        source_language = VALUES(source_language), body = VALUES(body)");
    foreach ($batch as $id => $text) {
        $item = $answer['ok'] ? ($answer['items'][$id] ?? null) : null;
        if (!$item) {
            $results[] = ['messageId' => $id, 'error' => $answer['ok'] ? 'Translation is not available right now.' : $answer['error']];
            continue;
        }
        // Already in the reader's language: remembered with no text, so it is not asked again.
        $same = strcasecmp($item['language'], $target) === 0 || $item['text'] === trim($text);
        $translation = $same ? null : $item['text'];
        try {
            $save->execute([$id, $target, hash('sha256', $text), $item['language'], $translation]);
        } catch (PDOException $e) {
            error_log('Translation not saved: ' . $e->getMessage()); // e.g. deleted while translating
        }
        $results[] = chatTranslationResult($id, $translation, $item['language']);
    }
}

chatRespond(['success' => true, 'targetLanguage' => $target, 'results' => $results]);
