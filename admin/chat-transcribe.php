<?php
/**
 * chat-transcribe.php
 *
 * TASK-1a START (Admin-Project #2 Task 1a — Transcription Build, admin ->
 * customer direction)
 *
 * On-demand transcription of a single admin-sent voice message. Called by
 * BOTH the customer widget (chat-widget.js) and the admin dashboard
 * (admin-dashboard.html) when either side clicks "View transcript" under
 * an admin audio bubble — same endpoint, same cached result, so the
 * customer and the admin always see identical text for the same message.
 *
 * Deliberately NOT run automatically at send time (chat-admin-reply.php is
 * untouched by this task): transcribing only when actually requested avoids
 * burning free-tier transcription quota on voice messages nobody ever asks
 * to read, per this task's "cache the transcription" recommendation.
 *
 * Scope: originally (Task 1a) this endpoint only transcribed
 * from_type='admin' audio messages. Task 1b (see TASK-1b anchor comments
 * throughout this file) has since extended it to also transcribe
 * from_type='user' audio messages — a customer's own voice message, for
 * the admin to read. Same endpoint, same caching behavior, same response
 * shape either way; only the Groq model used and whether
 * preferred_chat_language is included in the response differ by
 * direction (see the TASK-1b blocks below for exactly where and why).
 *
 * No admin-token auth is required here: a customer must be able to call
 * this with only their own chatId (the same trust model chat-poll.php and
 * chat-send.php already use — anyone with a chat's ID can already fetch its
 * raw audio file directly from chat-media/, so gating the transcript text
 * of that same file behind a login would not add any real protection, only
 * friction for the legitimate customer using their own chat).
 *
 * Per Directive 17 (this project never translates text, and never builds a
 * stand-in for a translation API): this endpoint returns the transcript
 * exactly as Groq's speech-to-text API returns it, plus the customer's
 * preferred_chat_language (if Task 3 has landed and a value exists) purely
 * so whoever reads this response knows which language a human should
 * manually translate the text into. Nothing here translates anything.
 */

header('Content-Type: application/json');
error_reporting(0);
@ini_set('display_errors', 0);

require_once __DIR__ . '/chat-config.php';
require_once __DIR__ . '/includes/chat-auth.php'; // CHAT-ISSUES TASK-6A (Claude)

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    chatRespond(['success' => false, 'error' => 'POST required'], 405);
}

$input = chatJsonInput();
if (empty($input)) {
    $input = $_POST;
}

$chatId    = trim($input['chatId'] ?? '');
$messageId = (int)($input['messageId'] ?? 0);

if ($chatId === '' || !$messageId) {
    chatRespond(['success' => false, 'error' => 'chatId and messageId are required'], 400);
}

// TASK-1a REVISED (second verification round, part 2) — rate limit by IP,
// using this project's own existing chatCheckRateLimit() helper the same way
// chat-start.php does. This endpoint is deliberately unauthenticated (a
// customer must be able to call it with only their chatId) and each uncached
// call spends real free-tier transcription quota (2,000 requests/day for the
// whole account). Failed transcriptions are never cached, so without a limit
// anyone holding a chatId could loop a failing request and drain the day's
// quota for every other customer and admin. 40 requests per 10 minutes per IP
// is far above what anyone reading transcripts would hit, including several
// admins behind one office IP.
$ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
if (!chatCheckRateLimit('transcribe_ip:' . $ip, 40, 600)) {
    chatRespond(['success' => false, 'error' => 'Too many transcript requests — please wait a few minutes and try again.'], 429);
}

// CHAT-ISSUES TASK-6A (Claude), issue 21: this endpoint takes no session
// token, so check the conversation lock here. Admins are not affected.
if (!chatIsAdminAuthenticated() && chat_lock_is_locked($chatId)) {
    chatRespond(['success' => false, 'error' => 'This conversation is locked.', 'code' => 'CHAT_LOCKED'], 423);
}

$db = chatDb();

// ── Look up the thread, so a messageId can never be probed against a
//    chatId it doesn't actually belong to. ────────────────────────────────
$stmt = $db->prepare("SELECT id FROM chat_threads WHERE chat_id = ? LIMIT 1");
$stmt->execute([$chatId]);
$thread = $stmt->fetch();

if (!$thread) {
    chatRespond(['success' => false, 'error' => 'Chat not found'], 404);
}

// ── Look up the message. Must belong to this thread, be an audio message
//    from either direction this file now supports, and not be deleted. ───
$stmt = $db->prepare(
    "SELECT id, media_path, msg_type, from_type, transcript, transcript_status, transcript_confidence
     FROM chat_messages
     WHERE id = ? AND thread_id = ? AND deleted_at IS NULL LIMIT 1"
);
$stmt->execute([$messageId, $thread['id']]);
$message = $stmt->fetch();

if (!$message) {
    chatRespond(['success' => false, 'error' => 'Message not found'], 404);
}
// TASK-1b START — widen this check from admin-only (Task 1a's original
// direction) to also accept from_type='user' (a customer's own voice
// message), since this same endpoint now serves both directions rather
// than 1b duplicating a near-identical second file.
if ($message['msg_type'] !== 'audio' || !in_array($message['from_type'], ['admin', 'user'], true)) {
    chatRespond(['success' => false, 'error' => 'This message cannot be transcribed here.'], 400);
}
// TASK-1b END

// ── Best-effort lookup of the customer's preferred_chat_language, so
//    whoever is going to manually translate this transcript knows which
//    language to translate into. Wrapped defensively: Task 3 (the sole
//    owner of this field, per the Shared Data Contract) may not have shipped
//    yet on a given database, in which case the column simply doesn't exist
//    — that must never break transcription itself. ────────────────────────
// TASK-1b START — only look this up for the admin -> customer direction
// (Task 1a). For the customer -> admin direction (Task 1b), the target
// language is always English (admins are English-only) — the task
// explicitly says preferred_chat_language isn't needed here, so this
// stays null and gets left out of the response entirely below rather
// than sending a value nobody asked for.
$preferredChatLanguage = null;
if ($message['from_type'] === 'admin') {
    try {
        $langStmt = $db->prepare("SELECT preferred_chat_language FROM chat_threads WHERE id = ?");
        $langStmt->execute([$thread['id']]);
        $langRow = $langStmt->fetch();
        $preferredChatLanguage = $langRow['preferred_chat_language'] ?? null;
    } catch (PDOException $e) {
        // Column doesn't exist yet on this database (Task 3 not deployed here
        // yet) — not an error condition for this endpoint, just means the
        // language tag is omitted from the response below.
        $preferredChatLanguage = null;
    }
}
// TASK-1b END

// ── Cache hit: already transcribed, return immediately without calling
//    the transcription API again. ──────────────────────────────────────────
if ($message['transcript_status'] === 'done' && trim((string)$message['transcript']) !== '') {
    $cachedPayload = [
        'success'    => true,
        'transcript' => $message['transcript'],
        'cached'     => true,
        // TASK-1a REVISED — cached confidence heuristic (see
        // chatTranscribeAudioFile() in chat-config.php for the derivation).
        // Cast to float since PDO returns DECIMAL columns as strings; stays
        // null if it was never computed (a customer-authored message, or an
        // admin one with no usable segments).
        'confidence' => $message['transcript_confidence'] !== null ? (float)$message['transcript_confidence'] : null,
    ];
    // TASK-1b START — only add this key for the admin -> customer
    // direction; omitting it entirely for a customer's own voice message
    // (rather than sending it as null) lets the front-end tell "this
    // direction has no language concept" apart from "language not chosen
    // yet," which a null value alone couldn't distinguish.
    if ($message['from_type'] === 'admin') {
        $cachedPayload['preferredChatLanguage'] = $preferredChatLanguage;
    }
    // TASK-1b END
    chatRespond($cachedPayload);
}

// ── Resolve the audio file's real path on disk and transcribe. ────────────
$absolutePath = __DIR__ . '/' . $message['media_path'];

// TASK-1a REVISED (second verification round) — atomic claim, not a plain
// UPDATE. Both sides of a direction (the customer and the admin, for an
// admin-authored message; or just the admin, twice, for a customer-
// authored one) can click "View transcript" on the same message within
// the same few seconds, before either request's Groq round-trip has
// finished. A plain unconditional UPDATE here would let both requests
// read past the (not yet 'done') cache check above and both call Groq for
// the same audio — wasted free-tier quota, and whichever response lands
// second silently overwrites the first in the database. The
// `WHERE transcript_status != 'pending'` clause makes only ONE of two
// simultaneous requests actually claim the row (MySQL serializes
// concurrent UPDATEs to the same row); the loser sees 0 affected rows and
// is told to retry rather than placing its own Groq call.
// TASK-1a REVISED (second verification round, part 2) — the claim now also
// treats a 'pending' row as claimable once it is more than 120 seconds old.
// Groq's call has a 60-second cURL timeout, so a request legitimately still
// in flight can never be older than that; a 'pending' row older than 120s
// can only be one whose request died hard (PHP fatal, server restart, killed
// worker) before it could write 'done' or 'failed'. Without this, such a row
// would answer "already transcribing" to every future click, forever, with
// no way for anyone to retry short of editing the database by hand.
$claimStmt = $db->prepare(
    "UPDATE chat_messages
        SET transcript_status = 'pending', transcript_started_at = NOW()
      WHERE id = ?
        AND (transcript_status != 'pending'
             OR transcript_started_at IS NULL
             OR transcript_started_at < (NOW() - INTERVAL 120 SECOND))"
);
$claimStmt->execute([$message['id']]);
if ($claimStmt->rowCount() === 0) {
    chatRespond(['success' => false, 'error' => 'Already transcribing this message — please try again in a few seconds.'], 409);
}

// TASK-1b START — branch which Groq model/function handles this message,
// based on which direction it's coming from. Task 1a's admin-authored
// audio keeps using its own English-only-optimized function unchanged;
// a customer's audio (this task) uses the new multilingual one added to
// chat-config.php above, since the customer could be speaking any
// supported language.
if ($message['from_type'] === 'admin') {
    $result = chatTranscribeAudioFile($absolutePath);
} else {
    $result = chatTranscribeCustomerAudioFile($absolutePath);
}
// TASK-1b END

if (!$result['success']) {
    $db->prepare("UPDATE chat_messages SET transcript_status = 'failed' WHERE id = ?")
       ->execute([$message['id']]);
    chatRespond(['success' => false, 'error' => $result['error']], 502);
}

$db->prepare("UPDATE chat_messages SET transcript = ?, transcript_status = 'done', transcript_confidence = ? WHERE id = ?")
   ->execute([$result['text'], $result['confidence'] ?? null, $message['id']]);

$freshPayload = [
    'success'    => true,
    'transcript' => $result['text'],
    'cached'     => false,
    // TASK-1a REVISED — see the cache-hit branch above for what this is.
    // Both chatTranscribeAudioFile() (Task 1a) and
    // chatTranscribeCustomerAudioFile() (Task 1b, mirrored in its own
    // second verification round) compute this the same way and always
    // return the key, so the ?? null here is just defensive — it only
    // matters if a result shape ever changes in the future.
    'confidence' => $result['confidence'] ?? null,
];
// TASK-1b START — same reasoning as the cache-hit branch above: only the
// admin -> customer direction carries a preferred_chat_language concept.
if ($message['from_type'] === 'admin') {
    $freshPayload['preferredChatLanguage'] = $preferredChatLanguage;
}
// TASK-1b END
chatRespond($freshPayload);

// TASK-1a END (see TASK-1b blocks above and inline for this file's Task 1b additions)
