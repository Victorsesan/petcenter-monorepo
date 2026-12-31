<?php
require_once __DIR__ . '/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * chat-rate.php
 * Submit or retrieve admin ratings from users after a chat is marked Done.
 * Saves to /admin/reviews/{chatId}.json on disk.
 */
header('Content-Type: application/json');
error_reporting(0);
@ini_set('display_errors', 0);

require_once __DIR__ . '/chat-config.php';
/* TASK-1 START — session-token base layer */
require_once __DIR__ . '/includes/chat-auth.php';
/* TASK-1 END */

$reviewsDir = __DIR__ . '/reviews/';
if (!is_dir($reviewsDir)) @mkdir($reviewsDir, 0755, true);

/* CHAT-ISSUES TASK-1B (Claude) START, issue 27: create the deny rule if it
   is missing, so a fresh install is protected too. Existing files are kept. */
if (!is_file($reviewsDir . '.htaccess')) {
    @file_put_contents($reviewsDir . '.htaccess', <<<'HTACCESS'
# CHAT-ISSUES TASK-1B (Claude), issue 27: saved reviews hold customer emails
# and comments. No web access; PHP still reads and writes these files.
<IfModule mod_authz_core.c>
    Require all denied
</IfModule>
<IfModule !mod_authz_core.c>
    Order allow,deny
    Deny from all
</IfModule>

HTACCESS, LOCK_EX);
}
/* CHAT-ISSUES TASK-1B (Claude) END */

$action = $_REQUEST['action'] ?? 'submit';

// ── Submit a rating ─────────────────────────────────────────────────────
if ($action === 'submit' && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $input = chatJsonInput();
    if (empty($input)) $input = $_POST;

    $chatId    = trim($input['chatId']   ?? '');
    $email     = trim($input['email']    ?? '');
    // CHAT-ISSUES TASK-9B (Claude), issue 55: any adminId or adminName sent by the browser is ignored.
    $rating    = (int)($input['rating']  ?? 0);
    $comment   = mb_substr(trim($input['comment'] ?? ''), 0, 500);

    if ($chatId === '' || !chatValidEmail($email)) {
        chatRespond(['success' => false, 'error' => 'chatId and valid email are required'], 400);
    }
    if ($rating < 1 || $rating > 5) {
        chatRespond(['success' => false, 'error' => 'Rating must be 1–5'], 400);
    }

    /* TASK-1 START — submitting a rating was previously completely open:
       anyone who knew a chatId (and could supply any syntactically valid
       email — the submitted email is never checked against the thread's
       actual email) could post a fake rating attributed to a real admin
       for a real conversation that wasn't theirs. A valid session token
       for this exact chatId is now required, same as every other
       customer-facing write in this task. The separate pre-existing
       gap that $email isn't cross-checked against the thread's stored
       email (logged under "Bugs Found Outside Task Scope" in
       Task-1-Completion.md) is closed by the INTEGRATOR FIX block
       immediately below, added during Task-1 integration. */
    $sessionToken = trim($input['sessionToken'] ?? '');
    chatRequireSessionToken($chatId, $sessionToken);
    /* TASK-1 END */

    /* INTEGRATOR FIX START — Task-1-Completion.md "Bugs Found Outside
       Task Scope," item 1: the submitted email was never cross-checked
       against the thread's stored email, so a rating could be filed
       under any syntactically valid email once a token was held. The
       token proves possession of the session; this proves the rating
       is attributed to the thread's own customer address. Comparison
       is case-insensitive on trimmed values (the widget sends
       state.email, the address the thread was created/resumed with).
       A token for a since-deleted thread also lands here and is
       rejected the same way. */
    $rateThreadStmt = chatDb()->prepare("SELECT id, email FROM chat_threads WHERE chat_id = ? LIMIT 1");
    $rateThreadStmt->execute([$chatId]);
    $rateThread = $rateThreadStmt->fetch();
    if (!$rateThread || mb_strtolower(trim((string)$rateThread['email'])) !== mb_strtolower($email)) {
        chatRespond(['success' => false, 'error' => 'Email does not match this chat.'], 403);
    }
    /* INTEGRATOR FIX END */

    /* CHAT-ISSUES TASK-9B (Claude) START, issue 55: one rating for each time a ticket is closed,
       credited to the admin who closed it (taken from the closing event). */
    $db = chatDb();
    $closedStmt = $db->prepare(
        "SELECT e.id, e.admin_id, e.created_at, a.name AS admin_name
         FROM chat_events e LEFT JOIN chat_admin_profiles a ON a.id = e.admin_id
         WHERE e.thread_id = ? AND e.event_type = 'ticket_closed'
         ORDER BY e.id DESC LIMIT 1");
    $closedStmt->execute([$rateThread['id']]);
    $closed = $closedStmt->fetch();
    if (!$closed) {
        chatRespond(['success' => false, 'error' => 'A conversation can be rated after it is closed.', 'code' => 'NOT_CLOSED'], 409);
    }
    /* WEBSITE-ISSUES TASK-20 (Claude, worker 20), issue 6: a review belongs to the closing whose
       prompt it was written in. A prompt left over from an earlier closing cannot rate a later one.
       Widgets cached from before this change send no closureId and rate the latest closing. */
    $closureId = (int)($input['closureId'] ?? 0);
    if ($closureId > 0 && $closureId !== (int)$closed['id']) {
        chatRespond(['success' => false, 'error' => 'This conversation was closed again since this review was opened.', 'code' => 'STALE_CLOSURE'], 409);
    }
    $adminId   = (int)($closed['admin_id'] ?? 0);
    $adminName = (string)($closed['admin_name'] ?? '');
    $alreadyRated = ['success' => false, 'error' => 'You have already rated this conversation.', 'code' => 'ALREADY_RATED'];

    // Ratings saved before this change have no claim row below; their time shows which closing they were for.
    $oldStmt = $db->prepare('SELECT 1 FROM chat_ratings WHERE chat_id = ? AND created_at >= ? LIMIT 1');
    $oldStmt->execute([$chatId, $closed['created_at']]);
    if ($oldStmt->fetchColumn()) chatRespond($alreadyRated, 409);

    // The primary key lets exactly one request claim this closing, even if several arrive together.
    $db->exec("CREATE TABLE IF NOT EXISTS chat_rating_claims (
        event_id INT PRIMARY KEY, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    $claim = $db->prepare('INSERT IGNORE INTO chat_rating_claims (event_id) VALUES (?)');
    $claim->execute([$closed['id']]);
    if ($claim->rowCount() !== 1) chatRespond($alreadyRated, 409);
    /* CHAT-ISSUES TASK-9B (Claude) END */

    $file = $reviewsDir . preg_replace('/[^A-Za-z0-9\-]/', '', $chatId) . '.json';
    $reviews = [];
    if (file_exists($file)) {
        $reviews = json_decode(file_get_contents($file), true) ?: [];
    }

    $entry = [
        'chatId'    => $chatId,
        'closureId' => (int)$closed['id'], // WEBSITE-ISSUES TASK-20 (Claude, worker 20)
        'email'     => $email,
        'adminId'   => $adminId,
        'adminName' => $adminName,
        'rating'    => $rating,
        'comment'   => $comment,
        'createdAt' => date('Y-m-d H:i:s'),
    ];
    $reviews[] = $entry;

    if (file_put_contents($file, json_encode($reviews, JSON_PRETTY_PRINT), LOCK_EX) === false) {
        // CHAT-ISSUES TASK-9B (Claude): nothing was saved, so the customer may try again.
        $db->prepare('DELETE FROM chat_rating_claims WHERE event_id = ?')->execute([$closed['id']]);
        chatRespond(['success' => false, 'error' => 'Failed to save review'], 500);
    }

    // Also insert into DB for dashboard queries
    try {
        $db = chatDb();
        $db->prepare("INSERT INTO chat_ratings (chat_id, email, admin_id, admin_name, rating, comment)
                      VALUES (?, ?, ?, ?, ?, ?)")
           ->execute([$chatId, $email, $adminId ?: null, $adminName ?: null, $rating, $comment]);
    } catch (Exception $e) {
        // Non-fatal — JSON file already saved
        error_log('chat-rate.php DB insert failed: ' . $e->getMessage());
    }

    chatRespond(['success' => true]);
}

// ── List all reviews (admin only) ───────────────────────────────────────
if ($action === 'list') {
    chatRequireAdmin();
    $files = glob($reviewsDir . '*.json') ?: [];
    $all = [];
    foreach ($files as $f) {
        $data = json_decode(file_get_contents($f), true) ?: [];
        foreach ($data as $r) $all[] = $r;
    }
    usort($all, fn($a, $b) => strcmp($b['createdAt'] ?? '', $a['createdAt'] ?? ''));
    chatRespond(['success' => true, 'reviews' => $all]);
}

// ── Get one review file (admin only) ────────────────────────────────────
if ($action === 'get') {
    chatRequireAdmin();
    $chatId = preg_replace('/[^A-Za-z0-9\-]/', '', trim($_GET['chatId'] ?? ''));
    $file = $reviewsDir . $chatId . '.json';
    if (!file_exists($file)) chatRespond(['success' => false, 'error' => 'Not found'], 404);
    chatRespond(['success' => true, 'reviews' => json_decode(file_get_contents($file), true) ?: []]);
}

// ── Delete one review file (admin only) ─────────────────────────────────
if ($action === 'delete') {
    chatRequireAdmin();
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') chatRespond(['success' => false, 'error' => 'POST required'], 405);
    $input = chatJsonInput();
    if (empty($input)) $input = $_POST;
    $chatId = preg_replace('/[^A-Za-z0-9\-]/', '', trim($input['chatId'] ?? ''));
    $file = $reviewsDir . $chatId . '.json';
    if (file_exists($file)) @unlink($file);
    chatRespond(['success' => true]);
}

chatRespond(['success' => false, 'error' => 'Unknown action'], 400);
