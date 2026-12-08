<?php
// update-bnpl-notes.php
// TASK-5: Admin write endpoint for a BNPL submission's internal staff
// notes -- separate from Task 4's update-bnpl-status.php (approve/
// reject), since staff notes isn't part of the locked BNPL status
// schema (Shared Data Contracts section) and Task 4's own write
// endpoint is documented as not to be edited by later tasks. This is a
// new, small, Task-5-owned endpoint instead.
session_start();
header('Content-Type: application/json');

require_once __DIR__ . '/bnpl-notes-lib.php'; // pulls in bnpl-status-lib.php too, for validation

// TASK-5 START: admin .env token auth -- mirrors update-bnpl-status.php's
// own isAuthenticated()/bnpl_find_admin_token() pattern exactly (copied,
// not re-derived) for consistency, per rule 7. Per BNPL-Path-Sync.md
// (CEO-confirmed, finalized layout), this file lives in /installments/
// alongside Task 4's files, with /admin/.env as a sibling of /installments/
// under /adopt/ -- pinned to that one real path now, not the earlier
// 3-candidate guess.
$ADMIN_ENV_CANDIDATES = [
    dirname(__DIR__) . '/admin/.env',
];

function bnpl_notes_find_admin_token($candidates) {
    foreach ($candidates as $envFile) {
        if (file_exists($envFile)) {
            preg_match('/ADMIN_TOKEN=(.+)/', file_get_contents($envFile), $m);
            $token = isset($m[1]) ? trim($m[1]) : null;
            if ($token) return $token;
        }
    }
    return null;
}

function bnpl_notes_isAuthenticated($candidates) {
    $admin_token = bnpl_notes_find_admin_token($candidates);
    if (!$admin_token) return false;
    $provided = $_POST['token'] ?? null;
    if ($provided === $admin_token) {
        $_SESSION['admin_token'] = $provided;
        return true;
    }
    return false;
}
// TASK-5 END

if (!bnpl_notes_isAuthenticated($ADMIN_ENV_CANDIDATES)) {
    http_response_code(401);
    die(json_encode(['success' => false, 'message' => 'Unauthorized']));
}

$submission_id = $_POST['submission_id'] ?? null;
// Staff notes is intentionally allowed to be an empty string (clearing a
// note is a valid action) -- only submission_id is required.
$staff_notes   = isset($_POST['staff_notes']) ? trim($_POST['staff_notes']) : '';

if (!$submission_id) {
    http_response_code(400);
    die(json_encode(['success' => false, 'message' => 'submission_id is required']));
}

// TASK-5 START: strict format validation before this value is ever used to
// build a file path -- same discipline bnpl_write_notes() itself applies,
// checked again here first for a clear 400 instead of a generic failure.
if (!bnpl_validate_submission_id($submission_id)) {
    http_response_code(400);
    die(json_encode(['success' => false, 'message' => 'Invalid submission_id format.']));
}
// TASK-5 END

// TASK-5 START: cap length so a runaway paste can't create an
// unreasonably large flat file -- 5000 chars is generous for an internal
// staff note while still bounding worst-case file size.
if (mb_strlen($staff_notes) > 5000) {
    http_response_code(400);
    die(json_encode(['success' => false, 'message' => 'Staff notes must be 5000 characters or fewer.']));
}
// TASK-5 END

$result = bnpl_write_notes($submission_id, $staff_notes);

if (!$result['ok']) {
    http_response_code(409);
    die(json_encode(['success' => false, 'message' => $result['error']]));
}

echo json_encode([
    'success' => true,
    'message' => 'Staff notes saved',
    'record'  => $result['record'],
]);
