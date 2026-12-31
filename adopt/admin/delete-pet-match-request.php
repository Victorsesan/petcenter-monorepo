<?php
require_once __DIR__ . '/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * delete-pet-match-request.php
 *
 * TASK-6b (Project 5: Pet-Match Request feature, Admin Detail Modal &
 * Actions, DETAIL-MODAL zone) — integrator copy of the delivered
 * Project-5-Task-6b file, with one fix applied during Task 6 integration:
 * storage path corrected to __DIR__ . '/../adoptions/pet-match-requests/'
 * (the delivered file omitted the '..'; admin/ and adoptions/ are siblings,
 * same fix as live delete-application.php). Everything else is as delivered.
 *
 * Direct sibling of delete-application.php. Permanent delete only, no
 * archive — the same precedent documented there for adoption applications.
 * Single-item delete only: Task 6a's listing bulk bar is count-only and
 * Task 6b's scope is the detail modal's single-request Remove, so no bulk
 * endpoint is built here.
 */

header('Content-Type: application/json');

function pmdGetAdminToken(): ?string {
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

function pmdRemoveDir(string $dir): bool {
    if (!is_dir($dir)) {
        return false;
    }
    $items = scandir($dir);
    foreach ($items as $item) {
        if ($item === '.' || $item === '..') {
            continue;
        }
        $path = $dir . '/' . $item;
        if (is_dir($path)) {
            pmdRemoveDir($path);
        } else {
            unlink($path);
        }
    }
    return rmdir($dir);
}

$storedToken = pmdGetAdminToken();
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

if (!in_array($category, $validCategories, true)) {
    echo json_encode(['success' => false, 'message' => 'Invalid or missing category']);
    exit;
}
if ($requestCode === '') {
    echo json_encode(['success' => false, 'message' => 'Missing request_code']);
    exit;
}

// Reject path-traversal attempts in request_code before it touches the
// filesystem (request codes are PM-00000-0000 shaped; this endpoint deletes
// a folder, so it validates that shape defensively).
if (!preg_match('/^[A-Za-z0-9\-]+$/', $requestCode)) {
    echo json_encode(['success' => false, 'message' => 'Invalid request_code format']);
    exit;
}

// TASK-6 INTEGRATION FIX: '/../adoptions/...' (admin/ sibling of adoptions/).
$requestDir = __DIR__ . '/../adoptions/pet-match-requests/' . $category . '/' . $requestCode;
if (!is_dir($requestDir)) {
    echo json_encode(['success' => false, 'message' => 'Request not found']);
    exit;
}

if (!pmdRemoveDir($requestDir)) {
    echo json_encode(['success' => false, 'message' => 'Failed to delete request']);
    exit;
}

echo json_encode(['success' => true]);
