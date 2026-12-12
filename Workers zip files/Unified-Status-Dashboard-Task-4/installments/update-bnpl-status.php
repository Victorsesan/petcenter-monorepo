<?php
// update-bnpl-status.php
// TASK-4: Admin write endpoint for BNPL status transitions -- analogous to
// update-adoption.php, but for installment-plan (BNPL) submissions. Uses the
// schema and locking helpers defined in bnpl-status-lib.php so the on-disk
// record shape stays exactly what the project's Shared Data Contracts section
// fixes for Tasks 4/5/6/7 to all rely on.
session_start();
header('Content-Type: application/json');

require_once __DIR__ . '/bnpl-status-lib.php';

// TASK-4 START: locate the admin .env for token auth.
// Confirmed, canonical location (CEO-confirmed folder layout, not a guess): this file
// lives at /adopt/installments/update-bnpl-status.php, and the admin .env holding
// ADMIN_TOKEN lives at /adopt/admin/.env -- one level up from this file's own directory,
// into admin/. Mirrors update-adoption.php's own isAuthenticated() pattern exactly
// (compare POST token against .env's ADMIN_TOKEN).
define('BNPL_ADMIN_ENV_PATH', dirname(__DIR__) . '/admin/.env');

function bnpl_find_admin_token() {
    if (!file_exists(BNPL_ADMIN_ENV_PATH)) return null;
    preg_match('/ADMIN_TOKEN=(.+)/', file_get_contents(BNPL_ADMIN_ENV_PATH), $m);
    $token = isset($m[1]) ? trim($m[1]) : null;
    return $token ?: null;
}

function isAuthenticated() {
    $admin_token = bnpl_find_admin_token();
    if (!$admin_token) return false;
    $provided = $_POST['token'] ?? null;
    if ($provided === $admin_token) {
        $_SESSION['admin_token'] = $provided;
        return true;
    }
    return false;
}
// TASK-4 END

if (!isAuthenticated()) {
    http_response_code(401);
    die(json_encode(['success' => false, 'message' => 'Unauthorized']));
}

$submission_id   = $_POST['submission_id']         ?? null;
$new_status_raw  = $_POST['status']                ?? null;
$approved_by     = isset($_POST['approved_by'])     ? trim($_POST['approved_by'])     : '';
$rejection_notes = isset($_POST['rejection_notes']) ? trim($_POST['rejection_notes']) : '';

if (!$submission_id || !$new_status_raw) {
    http_response_code(400);
    die(json_encode(['success' => false, 'message' => 'submission_id and status are required']));
}

// TASK-4 START: strict format validation, required before this value is ever used to
// build a file path (bnpl_write_status() re-checks too, but failing fast here with a
// clear 400 is friendlier than letting it fall through to a generic 409).
if (!bnpl_validate_submission_id($submission_id)) {
    http_response_code(400);
    die(json_encode(['success' => false, 'message' => 'Invalid submission_id format.']));
}
// TASK-4 END

// Shared Data Contract: status values are lowercase "pending"/"approved"/"rejected" only --
// this endpoint only ever performs the two admin-initiated transitions.
$new_status = strtolower(trim($new_status_raw));
if (!in_array($new_status, ['approved', 'rejected'], true)) {
    http_response_code(400);
    die(json_encode(['success' => false, 'message' => 'status must be "approved" or "rejected"']));
}

if ($new_status === 'approved' && $approved_by === '') {
    http_response_code(400);
    die(json_encode(['success' => false, 'message' => 'approved_by is required when approving.']));
}
if ($new_status === 'rejected' && $rejection_notes === '') {
    http_response_code(400);
    die(json_encode(['success' => false, 'message' => 'rejection_notes is required when rejecting.']));
}

// TASK-4 START: atomic read-modify-write with audit-trail append.
// bnpl_write_status() holds a single exclusive lock across the whole read + mutate +
// write, so this is the flock()-guarded read-modify-write the task requires -- two
// admin actions on the same submission_id landing close together can't interleave.
$result = bnpl_write_status($submission_id, function ($current) use ($new_status, $approved_by, $rejection_notes) {
    $from = $current['status'] ?? 'pending';
    $now  = date('Y-m-d H:i:s');

    $current['status'] = $new_status;
    if ($new_status === 'approved') {
        $current['approved_by']     = $approved_by;
        $current['approved_at']     = $now;
        $current['rejection_notes'] = '';
    } else { // rejected
        $current['rejection_notes'] = $rejection_notes;
        $current['approved_by']     = $current['approved_by'] ?? '';
        $current['approved_at']     = $current['approved_at'] ?? null;
    }

    // Append-only audit trail: who changed it, old -> new, and when. Never overwritten,
    // only ever appended to -- this is what makes it a real audit trail rather than just
    // the latest status.
    if (!isset($current['history']) || !is_array($current['history'])) $current['history'] = [];
    $current['history'][] = [
        'from' => $from,
        'to'   => $new_status,
        'by'   => $approved_by !== '' ? $approved_by : 'admin',
        'at'   => $now,
    ];

    return $current;
});
// TASK-4 END

if (!$result['ok']) {
    http_response_code(409);
    die(json_encode(['success' => false, 'message' => $result['error']]));
}

echo json_encode([
    'success' => true,
    'message' => 'BNPL status updated successfully',
    'record'  => $result['record'],
]);
