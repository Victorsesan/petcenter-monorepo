<?php
/**
 * chat-manage.php
 *
 * Bulk archive / unarchive / permanent-delete for chat threads. Requires
 * admin auth. Accepts an array of chat IDs for bulk actions (or a single
 * chatId for convenience).
 *
 * archive:   sets archived=1 — thread is hidden from the normal tab views
 *            (Waiting/My Active/Others Active/Done) but its data is untouched.
 * unarchive: sets archived=0 — thread returns to its normal tab based on
 *            its current status.
 * delete:    PERMANENTLY removes the thread row (CASCADE deletes its
 *            messages and events via the FK), plus deletes its media folder
 *            and any staged review JSON file. This cannot be undone.
 */

header('Content-Type: application/json');
error_reporting(0);
@ini_set('display_errors', 0);

require_once __DIR__ . '/chat-config.php';

chatRequireAdmin();

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    chatRespond(['success' => false, 'error' => 'POST required'], 405);
}

$input = chatJsonInput();
if (empty($input)) $input = $_POST;

$action = trim($input['action'] ?? '');
if (!in_array($action, ['archive', 'unarchive', 'delete'], true)) {
    chatRespond(['success' => false, 'error' => "action must be 'archive', 'unarchive', or 'delete'"], 400);
}

$chatIds = $input['chatIds'] ?? ($input['chatId'] ?? null);
if (is_string($chatIds)) $chatIds = [$chatIds];
if (!is_array($chatIds) || empty($chatIds)) {
    chatRespond(['success' => false, 'error' => 'chatIds (array) or chatId (string) required'], 400);
}

$db = chatDb();
$succeeded = [];
$failed = [];

function rrmdirChat($dir) {
    if (!is_dir($dir)) return true; // nothing to remove is not a failure
    $items = scandir($dir);
    foreach ($items as $item) {
        if ($item === '.' || $item === '..') continue;
        $path = $dir . '/' . $item;
        is_dir($path) ? rrmdirChat($path) : @unlink($path);
    }
    return @rmdir($dir);
}

foreach ($chatIds as $chatId) {
    $chatId = trim((string)$chatId);
    if ($chatId === '') { $failed[] = $chatId; continue; }

    $stmt = $db->prepare("SELECT id FROM chat_threads WHERE chat_id = ? LIMIT 1");
    $stmt->execute([$chatId]);
    $threadId = $stmt->fetchColumn();

    if (!$threadId) { $failed[] = $chatId; continue; }

    // TASK-2 fix (bulk-action validation): archive/unarchive previously
    // called ->execute() with no try/catch, unlike the delete branch below.
    // chatDb() sets PDO::ERRMODE_EXCEPTION, so a transient DB error on any
    // one ID (lock timeout, deadlock, etc.) would throw uncaught mid-loop
    // and crash the whole request with no JSON response — silently
    // breaking this file's own documented contract that "one bad ID never
    // aborts the rest of the batch" (see the file's top comment and
    // ADMIN_DASHBOARD_PROJECT_SUMMARY.md's chat-manage.php doc). Wrapping
    // these two branches in try/catch, matching the delete branch's
    // existing pattern, makes that guarantee actually hold for all three
    // actions instead of just one.
    if ($action === 'archive') {
        try {
            $ok = $db->prepare("UPDATE chat_threads SET archived = 1 WHERE id = ?")->execute([$threadId]);
        } catch (Exception $e) {
            error_log('chat-manage.php archive failed for ' . $chatId . ': ' . $e->getMessage());
            $ok = false;
        }
    } elseif ($action === 'unarchive') {
        try {
            $ok = $db->prepare("UPDATE chat_threads SET archived = 0 WHERE id = ?")->execute([$threadId]);
        } catch (Exception $e) {
            error_log('chat-manage.php unarchive failed for ' . $chatId . ': ' . $e->getMessage());
            $ok = false;
        }
    } else { // delete — permanent, cannot be undone
        try {
            $db->beginTransaction();
            // INTEGRATOR FIX START (Worker 24 Fix 4, main-report.md —
            // applied verbatim during Task-1 integration because it owns
            // the chat_auth_audit_log orphan): none of the five
            // auth-adjacent tables below has any FK to chat_threads, so
            // the cascade comment below never covered them — permanent
            // delete orphaned their rows forever. chat_lock_prefs /
            // chat_password_resets are guarded because those tables are
            // created lazily by their own features and may not exist.
            $db->prepare("DELETE FROM chat_auth WHERE principal_id = ?")->execute([$chatId]);
            $db->prepare("DELETE FROM chat_auth_audit_log WHERE principal_id = ?")->execute([$chatId]);
            // SYNC FIX (live-test 2026-12-15): chat_remember_device joins the
            // guarded lazy list below — it is created lazily by
            // chat-remember-device.php, so on a database where no device was
            // ever remembered the unguarded DELETE threw, rolled back, and
            // made EVERY permanent thread delete fail. Guarded identically.
            foreach (['chat_remember_device', 'chat_lock_prefs', 'chat_password_resets'] as $lazyTable) {
                $tableExists = $db->query("SHOW TABLES LIKE " . $db->quote($lazyTable))->fetch();
                if ($tableExists) {
                    $db->prepare("DELETE FROM {$lazyTable} WHERE principal_id = ?")->execute([$chatId]);
                }
            }
            // INTEGRATOR FIX END
            // chat_messages and chat_events both have ON DELETE CASCADE on
            // thread_id, so deleting the thread row removes all of its
            // messages and events automatically at the database level.
            $db->prepare("DELETE FROM chat_threads WHERE id = ?")->execute([$threadId]);

            // INTEGRATOR FIX (Admin-Project-1 Task 3/4/5/6): orphaned-row
            // cleanup on permanent delete. These five auth-adjacent tables
            // are keyed by principal_id (which equals chat_id in this
            // project) and have no FK back to chat_threads, so they would
            // leak orphan rows if not explicitly cleaned up here. This
            // matches Worker 24's Fix 4 (broader version covering all five
            // tables) and Worker 16's narrower version (chat_auth,
            // chat_lock_prefs, chat_password_resets). Both agree on the
            // pattern — delete inside the same transaction so it either all
            // succeeds or all rolls back.
            $db->prepare("DELETE FROM chat_auth WHERE principal_id = ?")->execute([$chatId]);
            $db->prepare("DELETE FROM chat_auth_audit_log WHERE principal_id = ?")->execute([$chatId]);
            $db->prepare("DELETE FROM chat_remember_device WHERE principal_id = ?")->execute([$chatId]);
            $db->prepare("DELETE FROM chat_lock_prefs WHERE principal_id = ?")->execute([$chatId]);
            $db->prepare("DELETE FROM chat_password_resets WHERE principal_id = ?")->execute([$chatId]);

            $db->commit();

            // Clean up the media folder and any saved review file — these
            // live on disk, not in the database, so the FK cascade above
            // doesn't touch them.
            $safeChatId = preg_replace('/[^A-Za-z0-9\-]/', '', $chatId);
            rrmdirChat(CHAT_MEDIA_DIR . $safeChatId);
            $reviewFile = __DIR__ . '/reviews/' . $safeChatId . '.json';
            if (file_exists($reviewFile)) @unlink($reviewFile);

            $ok = true;
        } catch (Exception $e) {
            if ($db->inTransaction()) $db->rollBack();
            $ok = false;
        }
    }

    if ($ok) $succeeded[] = $chatId;
    else $failed[] = $chatId;
}

chatRespond([
    'success'   => count($failed) === 0,
    'succeeded' => $succeeded,
    'failed'    => $failed,
]);
