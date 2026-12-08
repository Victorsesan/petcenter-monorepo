<?php
/**
 * merchant-chat-start.php
 *
 * TASK-C5 START
 *
 * Called when a visitor opens the compose UI from a listing ("Message this
 * merchant"). Cloned pattern: chat-start.php's find-an-existing-thread step,
 * adapted from "resume by guest email" to "resume by logged-in account pair".
 *
 * Deliberately creates NOTHING. A thread row is created by
 * merchant-chat-send.php on the first real message, so a visitor who opens
 * the compose box and walks away never leaves an empty thread in a
 * merchant's inbox (same no-orphan-threads rule chat-start.php states).
 *
 * Returns:
 *   threadId   existing thread id for this visitor+merchant pair, or null
 *   autoDraft  first-enquiry draft text (pet ID, name, species), or null.
 *              This is a SUGGESTION for the client to place in the compose
 *              box, editable before sending. Nothing is sent from here.
 */

require_once __DIR__ . '/merchant-chat-config.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    merchantChatRespond(['success' => false, 'error' => 'POST required'], 405);
}

$principal = merchantChatRequireAuth();
if ($principal['type'] !== 'visitor') {
    merchantChatRespond(['success' => false, 'error' => 'Only visitor accounts can start an enquiry.'], 403);
}

$input      = merchantChatInput();
$merchantId = (int)($input['merchantId'] ?? 0);
$petId      = mb_substr(trim((string)($input['petId'] ?? '')), 0, 64);
$petName    = mb_substr(trim((string)($input['petName'] ?? '')), 0, 120);
$petSpecies = mb_substr(trim((string)($input['petSpecies'] ?? '')), 0, 60);

if ($merchantId <= 0 || !merchantChatAccountExists('merchant', $merchantId)) {
    merchantChatRespond(['success' => false, 'error' => 'Merchant not found'], 404);
}

$db = merchantChatDb();
$stmt = $db->prepare("SELECT id, status FROM merchant_chat_threads WHERE merchant_id = ? AND visitor_id = ? LIMIT 1");
$stmt->execute([$merchantId, $principal['id']]);
$thread = $stmt->fetch();

// First-enquiry auto-draft: only when the visitor has never written to this
// merchant (no thread yet) and the listing context was supplied.
$autoDraft = null;
if (!$thread && $petId !== '') {
    $label = implode(', ', array_filter([$petName, $petSpecies]));
    $descriptor = $label !== '' ? $label . ' (ID: ' . $petId . ')' : 'pet ID ' . $petId;
    $autoDraft = "Hi, I'm interested in {$descriptor}. Is this pet still available?";
}

merchantChatRespond([
    'success'      => true,
    'threadId'     => $thread ? (int)$thread['id'] : null,
    'threadStatus' => $thread ? $thread['status'] : null,
    'autoDraft'    => $autoDraft,
]);

/* TASK-C5 END */
