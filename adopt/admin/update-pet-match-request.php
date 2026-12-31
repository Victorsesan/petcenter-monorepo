<?php
require_once __DIR__ . '/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * update-pet-match-request.php
 *
 * TASK-6b (Project 5: Pet-Match Request feature, Admin Detail Modal &
 * Actions, DETAIL-MODAL zone) — integrator copy of the delivered
 * Project-5-Task-6b file, with these fixes applied during Task 6 integration:
 *   1. Storage path corrected to __DIR__ . '/../adoptions/pet-match-requests/'
 *      (delivered file omitted the '..'; admin/ and adoptions/ are siblings,
 *      same fix as live update-adoption.php).
 *   2. Task 7a extension merged here (it edits this same file): optional
 *      matched_pet_id linking a FULFILLED request to a real pet.json,
 *      validated against this request's own category, plus a non-blocking
 *      'warning' in the response when it does not resolve. Per Task 7a's own
 *      corrected path: __DIR__ . '/../adoptions/pets/{category}/{id}/pet.json'.
 *   3. Integrator hardening: request_code and matched_pet_id are
 *      charset-validated (letters/digits/hyphen only, the same guard
 *      delete-pet-match-request.php already applies to request_code) before
 *      either touches a filesystem path — path traversal can never reach
 *      the pet.json lookup or the request.json read/write.
 *
 * Direct sibling of update-adoption.php: same token-validation style, same
 * read-modify-write-JSON flow, adapted to this feature's single request.json
 * and its own status vocabulary (FULFILLED/CLOSED). fulfilled_at/closed_at
 * are written server-side, never trusted from the client.
 */

header('Content-Type: application/json');

function pmuGetAdminToken(): ?string {
    $envPath = __DIR__ . '/.env';
    if (!file_exists($envPath)) {
        return null;
    }
    $lines = file($envPath, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    foreach ($lines as $line) {
        if (strpos(trim($line), 'ADMIN_TOKEN=') === 0) {
            return substr(trim($line), strlen('ADMIN_TOKEN='));
        }
    }
    return null;
}

$storedToken = pmuGetAdminToken();
if ($storedToken === null) {
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => '.env file missing or ADMIN_TOKEN not set']);
    exit;
}

// WEBSITE-ISSUES TASK-28A (Claude, worker 28), issue 36: header only
$incomingToken = $_SERVER['HTTP_X_ADMIN_TOKEN'] ?? null;
if ($incomingToken === null || !hash_equals($storedToken, $incomingToken)) {
    http_response_code(401);
    echo json_encode(['success' => false, 'message' => 'Invalid token']);
    exit;
}

$validCategories = ['dogs', 'cats', 'birds', 'reptiles', 'small-mammals', 'livestocks', 'aquariums'];
$category = $_POST['category'] ?? '';
$requestCode = $_POST['request_code'] ?? '';
$status = strtoupper($_POST['status'] ?? '');

if (!in_array($category, $validCategories, true)) {
    echo json_encode(['success' => false, 'message' => 'Invalid or missing category']);
    exit;
}
if ($requestCode === '') {
    echo json_encode(['success' => false, 'message' => 'Missing request_code']);
    exit;
}
// Charset guard before $requestCode touches a path (same guard
// delete-pet-match-request.php applies; request codes are PM-… shaped).
if (!preg_match('/^[A-Za-z0-9\-]+$/', $requestCode)) {
    echo json_encode(['success' => false, 'message' => 'Invalid request_code format']);
    exit;
}
if (!in_array($status, ['FULFILLED', 'CLOSED'], true)) {
    echo json_encode(['success' => false, 'message' => 'Invalid or missing status']);
    exit;
}

// TASK-6 INTEGRATION FIX 1: '/../adoptions/...' (admin/ sibling of adoptions/).
$requestFile = __DIR__ . '/../adoptions/pet-match-requests/' . $category . '/' . $requestCode . '/request.json';
if (!file_exists($requestFile)) {
    echo json_encode(['success' => false, 'message' => 'Request not found']);
    exit;
}

$raw = file_get_contents($requestFile);
$data = json_decode($raw, true);
if (!is_array($data)) {
    echo json_encode(['success' => false, 'message' => 'Stored request data is corrupted']);
    exit;
}

$data['status'] = $status;
$matchedPetIdNotFound = false;

if ($status === 'FULFILLED') {
    $data['fulfilled_by'] = trim($_POST['fulfilled_by'] ?? '');
    $data['fulfilled_by_position'] = trim($_POST['fulfilled_by_position'] ?? '');
    $data['fulfilled_pet_note'] = trim($_POST['fulfilled_pet_note'] ?? '');
    $data['fulfilled_at'] = date('c');
    // TASK-7a START — Optional structured link to a real pet.json record,
    // added alongside the existing free-text fulfilled_pet_note rather than
    // replacing it. Left unset if staff don't supply one, or if it doesn't
    // resolve — the fulfillment itself still saves (see $response below).
    $matchedPetId = trim($_POST['matched_pet_id'] ?? '');
    if ($matchedPetId !== '') {
        // Charset guard before the ID touches a path: pet IDs are
        // PC-#####-##-XX shaped (letters/digits/hyphen only).
        if (!preg_match('/^[A-Za-z0-9\-]+$/', $matchedPetId)) {
            $matchedPetIdNotFound = true;
        } else {
            $matchedPetFile = __DIR__ . '/../adoptions/pets/' . $category . '/' . $matchedPetId . '/pet.json';
            if (is_file($matchedPetFile)) {
                $data['matched_pet_id'] = $matchedPetId;
            } else {
                $matchedPetIdNotFound = true;
            }
        }
    }
    // TASK-7a END
} elseif ($status === 'CLOSED') {
    $data['closed_notes'] = trim($_POST['closed_notes'] ?? '');
    $data['closed_at'] = date('c');
}

$written = file_put_contents($requestFile, json_encode($data, JSON_PRETTY_PRINT));
if ($written === false) {
    echo json_encode(['success' => false, 'message' => 'Failed to save updated request']);
    exit;
}

// TASK-7a: success stays true even when matched_pet_id didn't resolve —
// the request itself saved fine either way — but a warning is included so
// the admin dashboard can flag it rather than silently drop the mismatch.
$response = ['success' => true];
if (!empty($matchedPetIdNotFound)) {
    $response['warning'] = 'Matched Pet ID was not found and was not saved. The request was still marked fulfilled.';
}
echo json_encode($response);
