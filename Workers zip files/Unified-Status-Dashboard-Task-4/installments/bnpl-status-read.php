<?php
// bnpl-status-read.php
// TASK-4 (extension — requested by Task 7's worker): internal, machine-to-machine,
// read-only lookup of one BNPL status record by submission_id. Exists specifically so
// Task 7's proxy on status.petcenterco.com (very likely a different domain from wherever
// this file and bnpl-status-lib.php actually live -- see the note in Task-4-Completion.md's
// SECOND VERIFICATION ROUND) can fetch a record over HTTPS, the same way Task 2's proxy
// fetches application.json -- PHP can't require_once a file across servers, so this is
// the cross-domain read path Task 7 needs.
//
// Deliberately NOT the same trust level as update-bnpl-status.php: this endpoint only
// ever reads, never writes, and authenticates with its own dedicated shared secret
// (BNPL_INTERNAL_READ_KEY) rather than the admin ADMIN_TOKEN -- so if this one
// machine-to-machine credential is ever compromised, it can only be used to read a
// submission's status, never to approve/reject it. The record it returns is exactly
// Task 4's shared, non-PII schema (submission_id/status/approved_by/approved_at/
// rejection_notes/history) -- no name/email/phone/address fields exist on this record
// to begin with, so nothing sensitive is newly exposed by making this readable
// cross-domain.

header('Content-Type: application/json');

require_once __DIR__ . '/bnpl-status-lib.php';

// TASK-4 START: locate the internal read key.
// Confirmed, canonical location (CEO-confirmed folder layout, not a guess): this file
// lives at /adopt/installments/bnpl-status-read.php, and admin/.env (same file
// ADMIN_TOKEN already lives in, at /adopt/admin/.env) additionally holds a new
// BNPL_INTERNAL_READ_KEY=... line, added specifically for this endpoint.
define('BNPL_ADMIN_ENV_PATH', dirname(__DIR__) . '/admin/.env');

function bnpl_find_internal_read_key() {
    if (defined('BNPL_INTERNAL_READ_KEY')) return BNPL_INTERNAL_READ_KEY;
    if (!file_exists(BNPL_ADMIN_ENV_PATH)) return null;
    preg_match('/BNPL_INTERNAL_READ_KEY=(.+)/', file_get_contents(BNPL_ADMIN_ENV_PATH), $m);
    $key = isset($m[1]) ? trim($m[1]) : null;
    return $key ?: null;
}
// TASK-4 END

// TASK-4 START: auth -- accept the key via a custom header (preferred, doesn't land in
// server access logs the way a query string does) or a `key` query param as a fallback
// for proxies that can't easily set custom headers. hash_equals() is used instead of
// `===` so the comparison is timing-safe, the same care update-bnpl-status.php's
// underlying token check already assumes at the framework level.
$provided_key = $_SERVER['HTTP_X_BNPL_INTERNAL_KEY'] ?? ($_GET['key'] ?? null);
$expected_key = bnpl_find_internal_read_key();

if (!$expected_key || !$provided_key || !hash_equals($expected_key, $provided_key)) {
    http_response_code(401);
    die(json_encode(['success' => false, 'message' => 'Unauthorized']));
}
// TASK-4 END

$submission_id = $_GET['submission_id'] ?? null;

if (!$submission_id) {
    http_response_code(400);
    die(json_encode(['success' => false, 'message' => 'submission_id is required']));
}

// TASK-4 START: same strict format check update-bnpl-status.php uses, required before
// this value is ever used to build a file path (bnpl_read_status() re-checks too, but
// failing fast here with a clear 400 is friendlier than a generic 404).
if (!bnpl_validate_submission_id($submission_id)) {
    http_response_code(400);
    die(json_encode(['success' => false, 'message' => 'Invalid submission_id format.']));
}
// TASK-4 END

$record = bnpl_read_status($submission_id);

if ($record === null) {
    http_response_code(404);
    die(json_encode(['success' => false, 'message' => 'No status record found for this submission_id.']));
}

echo json_encode(['success' => true, 'record' => $record]);
