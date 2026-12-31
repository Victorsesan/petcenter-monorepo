<?php
require_once __DIR__ . '/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * get-pet-match-requests.php
 *
 * TASK-6a (Project 5: Pet-Match Request feature, Admin Listing & Filtering
 * Structure, LISTING-CORE zone) — integrator copy of the delivered
 * Project-5-Task-6a file, with these fixes applied during Task 6 integration:
 *   1. Storage path corrected to __DIR__ . '/../adoptions/pet-match-requests/'
 *      (the delivered file omitted the '..'; admin/ and adoptions/ are
 *      siblings — same bug Task 9 reported, same fix as live siblings
 *      get-applications.php / update-adoption.php).
 *   2. Worker 13 Fix 5: the 7 resolution fields (fulfilled_by,
 *      fulfilled_by_position, fulfilled_pet_note, fulfilled_at,
 *      matched_pet_id, closed_notes, closed_at) added to the allowlist so
 *      the detail modal can display what update-pet-match-request.php
 *      already writes.
 *   3. Worker 13 Fix 2 (read side): reference_image_url derived from the
 *      stored server-generated reference_image filename (basename()-guarded)
 *      so the admin modal can show a real, resolvable image. The submit-side
 *      temp-file promotion lives in pet-match-submit.php (Tasks 9/11, out of
 *      this integration's scope) and stores that bare filename.
 *
 * Built as a direct sibling of get-applications.php, reusing its shape:
 *   - Same token-validation style as the pet-management family: read
 *     ADMIN_TOKEN from .env, compare against the incoming token, accepting
 *     it from either the POST body or the X-Admin-Token header.
 *   - Storage shape: /adoptions/pet-match-requests/{category}/{code}/request.json
 *     (one folder per submission, mirroring /adoptions/applications/).
 *   - Field names match pet-match-submit.php's actual request.json write
 *     block (reference_code, created_at, age_min_years/age_max_years, ...),
 *     corrected after the Task-9 bug report against the older completion-doc
 *     description. Never returns visitor hardening fields (honeypot,
 *     turnstile_token, form_rendered_at) — the allowlist below is explicit.
 */
header('Content-Type: application/json');

function pmGetAdminToken(): ?string {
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

$storedToken = pmGetAdminToken();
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

if (!in_array($category, $validCategories, true)) {
    echo json_encode(['success' => true, 'requests' => []]);
    exit;
}

// TASK-6 INTEGRATION FIX 1: '/../adoptions/...' — admin/ and adoptions/ are
// siblings (see get-applications.php: __DIR__ . '/../adoptions/applications').
$baseDir = __DIR__ . '/../adoptions/pet-match-requests/' . $category;
$requests = [];

if (is_dir($baseDir)) {
    $entries = scandir($baseDir);
    foreach ($entries as $entry) {
        if ($entry === '.' || $entry === '..') {
            continue;
        }
        $requestFile = $baseDir . '/' . $entry . '/request.json';
        if (!file_exists($requestFile)) {
            continue;
        }
        $raw = file_get_contents($requestFile);
        $data = json_decode($raw, true);
        if (!is_array($data)) {
            continue;
        }
        // Worker 13 Fix 2 (read side): resolve the stored server-generated
        // reference_image filename into a web URL. basename() guards against
        // a tampered stored value ever escaping this request's own folder.
        $referenceImageUrl = null;
        if (!empty($data['reference_image'])) {
            $referenceImageUrl = '/adoptions/pet-match-requests/' . $category . '/' . $entry . '/' . basename($data['reference_image']);
        }
        $requests[] = [
            'request_code'              => $data['reference_code']           ?? $entry,
            'full_name'                 => $data['full_name']                ?? '',
            'email'                     => $data['email']                    ?? '',
            'phone'                     => $data['phone']                    ?? '',
            'visitor_location'          => $data['visitor_location']         ?? '',
            'category'                  => $data['category']                 ?? $category,
            'pet_name_preference'       => $data['pet_name_preference']      ?? '',
            'breed'                     => $data['breed']                    ?? '',
            'breed_purebred'            => $data['breed_purebred']           ?? false,
            'breed_crossbred'           => $data['breed_crossbred']          ?? false,
            'pedigree_certified'        => $data['pedigree_certified']       ?? '',
            'age_min_years'             => $data['age_min_years']            ?? null,
            'age_max_years'             => $data['age_max_years']            ?? null,
            'size_preference'           => $data['size_preference']          ?? '',
            'gender_preference'         => $data['gender_preference']        ?? '',
            'budget_max'                => $data['budget_max']               ?? null,
            'personality_preference'    => $data['personality_preference']   ?? '',
            'compatible_kids'           => $data['compatible_kids']          ?? 'unknown',
            'compatible_dogs'           => $data['compatible_dogs']          ?? 'unknown',
            'compatible_cats'           => $data['compatible_cats']          ?? 'unknown',
            'compatible_other_pets'     => $data['compatible_other_pets']    ?? 'unknown',
            'additional_detail'         => $data['additional_detail']        ?? '', // stored as Quill HTML by the submit endpoint; admin renders via pmSanitizeRichText()
            'reference_image_token'     => $data['reference_image_token']    ?? null,
            'reference_image_url'       => $referenceImageUrl,
            'status'                    => $data['status']                   ?? 'new',
            'submitted_at'              => $data['created_at']               ?? '',
            // TASK-9 fields
            'is_duplicate_flag'         => $data['is_duplicate_flag']        ?? false,
            'duplicate_of_request_id'   => $data['duplicate_of_request_id']  ?? null,
            // Worker 13 Fix 5 — resolution metadata written by
            // update-pet-match-request.php, displayed by the detail modal.
            'fulfilled_by'              => $data['fulfilled_by']             ?? '',
            'fulfilled_by_position'     => $data['fulfilled_by_position']    ?? '',
            'fulfilled_pet_note'        => $data['fulfilled_pet_note']       ?? '',
            'fulfilled_at'              => $data['fulfilled_at']             ?? '',
            'matched_pet_id'            => $data['matched_pet_id']           ?? null,
            'closed_notes'              => $data['closed_notes']             ?? '',
            'closed_at'                 => $data['closed_at']                ?? '',
        ];
    }
}

echo json_encode(['success' => true, 'requests' => $requests]);
