<?php
/* =============================================================================
   TASK-C1b — reports-admin-v1.php  (deploy as /admin/reports-admin.php)
   Admin-only endpoint behind the dashboard's new Reports section.
   NEW FILE — no existing code to merge.
     GET  ?action=list                       -> { success, reports: [...] } newest first
     POST action=update, report_id, status   -> { success, report, hold_cleared }
   Auth: chatRequireAdmin() from chat-config.php — the same gate every chat/application
   admin endpoint uses (X-Admin-Token header or `token` field).
   ============================================================================= */
require_once __DIR__ . '/chat-config.php';   // provides chatRequireAdmin() (documented in ADMIN_DASHBOARD_PROJECT_SUMMARY.md)
require_once __DIR__ . '/reports-lib.php';

chatRequireAdmin();                          // 401 + exit if the token is missing/wrong

$action = $_GET['action'] ?? ($_POST['action'] ?? '');

/* Add display-only fields the queue rows need (never stored on the record). */
function pc_report_view(array $r) {
    $r['target_label']  = pc_target_label($r['target_type'], $r['target_id']);
    $r['category_label'] = PC_REPORT_CATEGORIES[$r['category']] ?? $r['category'];
    unset($r['context_token']);              // the merchant's private link token is never sent to the browser
    return $r;
}

if ($action === 'list') {
    $out = array_map('pc_report_view', pc_report_list());
    pc_json(200, ['success' => true, 'reports' => $out]);
}

if ($action === 'update' && ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    $id     = $_POST['report_id'] ?? '';
    $status = $_POST['status'] ?? '';
    if (!in_array($status, PC_REPORT_STATUSES, true)) pc_json(400, ['success' => false, 'error' => 'status']);
    $r = pc_report_read($id);
    if (!$r) pc_json(404, ['success' => false, 'error' => 'not_found']);

    // Welfare records are record-only — never triaged (Report record contract).
    if (($r['report_type'] ?? '') === 'welfare') pc_json(400, ['success' => false, 'error' => 'welfare_not_triaged']);

    $r['status'] = $status;
    if (!pc_report_write($r)) pc_json(500, ['success' => false, 'error' => 'write_failed']);

    // Dismiss-clears-hold: an admin dismissing a report whose holds_listing is true releases the
    // listing (Task C2's held_for_review field). Any other status change leaves the hold in place.
    $holdCleared = null;
    if ($status === 'dismissed' && !empty($r['holds_listing'])) {
        $holdCleared = pc_listing_clear_hold($r['target_id']);
    }
    pc_json(200, ['success' => true, 'report' => pc_report_view($r), 'hold_cleared' => $holdCleared]);
}

pc_json(400, ['success' => false, 'error' => 'bad_action']);
