<?php
/**
 * review-admin.php  (TASK C6)
 *
 * Admin moderation endpoint behind the "Merchant Reviews" panel in admin-dashboard.html.
 * Auth reuses chatRequireAdmin() from chat-config.php, exactly as delete-application.php and the other
 * dashboard endpoints do (token via X-Admin-Token header or POST token field, checked against .env ADMIN_TOKEN).
 *
 *   GET  ?action=list                       every Review record (visible AND hidden) for the moderation list
 *   POST action=set_visibility              review_id, visibility (visible|hidden)
 *
 * HIDE ONLY: this file has no delete action and never will - admins can hide or unhide, nothing removes a
 * review, and merchants have no route here at all (merchant_reply is written by Task E1b, never visibility).
 */

require_once __DIR__ . '/chat-config.php';        // chatRequireAdmin() - the project's shared admin gate
require_once __DIR__ . '/review-store.php';
require_once __DIR__ . '/review-integration.php';

// TASK-C6 START ------------------------------------------------------------------------------------

chatRequireAdmin(); // responds 401 and halts if the admin token is missing/wrong

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $_GET['action'] ?? ($_POST['action'] ?? '');

// ---------------------------------------------------------------------------------------------------
// ACTION: list - everything, newest first, with readable merchant/reviewer labels for the moderator
// ---------------------------------------------------------------------------------------------------
if ($method === 'GET' && $action === 'list') {
    $all = rv_store_read();
    usort($all, function ($a, $b) { return strcmp($b['created_at'], $a['created_at']); });
    $out = array_map(function ($r) {
        $m = rv_get_account($r['merchant_id']);
        $v = rv_get_account($r['reviewer_id']);
        $r['merchant_name'] = $m ? (($m['display_name'] ?? '') !== '' ? $m['display_name'] : ($m['username'] ?? $r['merchant_id'])) : $r['merchant_id'];
        // Moderators see the real username (not the shortened public name) so they can trace a bad review.
        $r['reviewer_name'] = $v ? ($v['username'] ?? $r['reviewer_id']) : $r['reviewer_id'];
        return $r;
    }, $all);
    rv_respond(['success' => true, 'reviews' => $out]);
}

// ---------------------------------------------------------------------------------------------------
// ACTION: set_visibility - the ONLY write this endpoint performs
// ---------------------------------------------------------------------------------------------------
if ($method === 'POST' && $action === 'set_visibility') {
    $reviewId   = (string)($_POST['review_id'] ?? '');
    $visibility = (string)($_POST['visibility'] ?? '');
    if (!preg_match('/^RV-[A-Za-z0-9]{1,32}$/', $reviewId) && !rv_valid_id($reviewId)) {
        rv_respond(['success' => false, 'error' => 'invalid_review'], 400);
    }
    if (!in_array($visibility, ['visible', 'hidden'], true)) {
        rv_respond(['success' => false, 'error' => 'invalid_visibility'], 400);
    }

    $found = null;
    $ok = rv_store_mutate(function (&$reviews) use ($reviewId, $visibility, &$found) {
        foreach ($reviews as &$r) {
            if ($r['review_id'] === $reviewId) {
                $r['visibility'] = $visibility; // the only field this endpoint ever changes
                $found = $r;
                return true;
            }
        }
        return false;
    });
    if ($ok === null) {
        rv_respond(['success' => false, 'error' => 'storage_failed'], 500);
    }
    if (!$found) {
        rv_respond(['success' => false, 'error' => 'not_found'], 404);
    }
    rv_respond(['success' => true, 'review' => $found]);
}

// Deliberately no 'delete' branch: reviews are hide-only.
rv_respond(['success' => false, 'error' => 'unknown_action'], 400);

// TASK-C6 END --------------------------------------------------------------------------------------
