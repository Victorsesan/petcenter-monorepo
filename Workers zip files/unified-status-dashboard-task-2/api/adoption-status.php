<?php
/**
 * TASK-2 START
 * api/adoption-status.php — status.petcenterco.com
 * ---------------------------------------------------------------
 * Server-side proxy for the public Adoption Application Status
 * checker (adoption-status.html). Fetches application.json from
 * adopt.petcenterco.com SERVER-SIDE (avoids the CORS problem a
 * direct client-side cross-domain fetch would hit — no browser
 * involved in the adopt.petcenterco.com request, so there's
 * nothing for CORS to block) and returns only what the checker
 * page needs.
 *
 * Three things this endpoint exists to do, per Task 2's spec:
 *  1. Rate-limit lookups per IP.
 *  2. Require a second identifier (last name) matched HERE, server
 *     side, before any applicant data is returned — the adoption
 *     code alone is a ~1-billion-combination numeric space with no
 *     other protection today (AD-#####-####), so guessing a code
 *     alone must never be enough to pull someone's name/phone/
 *     address. (The deeper fix — hardening the live, direct-fetch
 *     exposure on adopt.petcenterco.com itself — is Task 3, a
 *     different file/domain, out of scope here.)
 *  3. Return a GENERIC "not found" for both "no such code" and
 *     "code exists but the name didn't match" — the two cases are
 *     deliberately indistinguishable in the response, so this
 *     endpoint can never be used to confirm whether a guessed code
 *     is real. Separately, a real cross-domain fetch FAILURE
 *     (network/timeout/5xx from adopt.petcenterco.com) is reported
 *     as "temporarily unavailable" instead — that's an honest
 *     "we couldn't check" state, not a security-relevant secret,
 *     so it's fine (and more honest to the user) to distinguish it
 *     from "not found".
 */

header('Content-Type: application/json');
header('Cache-Control: no-store'); // lookups must never be served stale/cached

// ── Only accept POST — this is a lookup action with sensitive output, ──────
// not something that should be bookmarkable/crawlable via GET.
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'error_type' => 'invalid', 'message' => 'Method not allowed.']);
    exit;
}

// ── Read and decode the JSON body sent by adoption-status.html ─────────────
$rawBody = file_get_contents('php://input');
$data = json_decode($rawBody, true);
$code = isset($data['code']) ? strtoupper(trim($data['code'])) : '';
$lastName = isset($data['last_name']) ? trim($data['last_name']) : '';

/**
 * ── Rate limiting (per IP, file-based) ──────────────────────────────────
 * Kept deliberately simple — a small JSON file keyed by a hashed IP,
 * flock()'d for the read-modify-write, matching the flat-file pattern
 * already used project-wide (see subscribe.php, Task 1) rather than
 * introducing a new storage layer for one small feature.
 *
 * Window: 10 lookups per 5 minutes per IP. Generous enough for a
 * legitimate applicant checking their own status a few times (and
 * retrying a mistyped code/name), tight enough to make brute-forcing
 * the ~1-billion-combination code space impractically slow.
 */
const RATE_LIMIT_MAX = 10;
const RATE_LIMIT_WINDOW_SECONDS = 300;

function rateLimitCheck() {
    $ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
    // Hash the IP before it ever touches disk — no reason to store raw IPs
    // in a flat file that isn't otherwise access-controlled.
    $ipHash = hash('sha256', $ip);

    $dir = __DIR__ . '/../data/ratelimit';
    if (!is_dir($dir)) {
        mkdir($dir, 0755, true);
    }
    $file = $dir . '/' . $ipHash . '.json';

    $handle = fopen($file, 'c+');
    if ($handle === false) {
        // If we can't open the rate-limit file, fail OPEN rather than
        // blocking every legitimate lookup because of a disk/permissions
        // problem unrelated to the requester.
        return true;
    }

    $allowed = true;
    if (flock($handle, LOCK_EX)) {
        $raw = stream_get_contents($handle);
        $record = $raw ? json_decode($raw, true) : null;
        $now = time();
        $timestamps = is_array($record['timestamps'] ?? null) ? $record['timestamps'] : [];

        // Drop timestamps outside the current window before counting.
        $timestamps = array_values(array_filter($timestamps, function ($t) use ($now) {
            return ($now - $t) < RATE_LIMIT_WINDOW_SECONDS;
        }));

        if (count($timestamps) >= RATE_LIMIT_MAX) {
            $allowed = false;
        } else {
            $timestamps[] = $now;
        }

        ftruncate($handle, 0);
        rewind($handle);
        fwrite($handle, json_encode(['timestamps' => $timestamps]));
        flock($handle, LOCK_UN);
    }
    fclose($handle);
    return $allowed;
}

if (!rateLimitCheck()) {
    http_response_code(429);
    echo json_encode([
        'success' => false,
        'error_type' => 'rate_limited',
        'message' => 'Too many lookups. Please wait a few minutes and try again.',
    ]);
    exit;
}

// ── Validate the code format server-side — the real gate, not just the ────
// client-side pattern check on the page (which is only a fast first-pass
// UX signal, never trusted on its own). Same format used sitewide:
// AD-#####-#### (see adoption-website-project-summary.md Section 4).
if (!preg_match('/^AD-\d{5}-\d{4}$/', $code) || $lastName === '') {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'error_type' => 'invalid',
        'message' => 'Please enter both a valid adoption code and the last name used on the application.',
    ]);
    exit;
}

// Cap last-name length defensively before it's used in any comparison.
if (strlen($lastName) > 100) {
    http_response_code(400);
    echo json_encode(['success' => false, 'error_type' => 'invalid', 'message' => 'Please enter a valid last name.']);
    exit;
}

/**
 * ── Server-to-server fetch of application.json from adopt.petcenterco.com ──
 * Uses cURL (not file_get_contents) so a connection failure/timeout can be
 * told apart from a clean HTTP 404 — the two need different responses
 * ("temporarily unavailable" vs. the generic "not found").
 */
$sourceUrl = 'https://adopt.petcenterco.com/adoptions/applications/' . rawurlencode($code) . '/application.json';

$ch = curl_init($sourceUrl);
curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_CONNECTTIMEOUT => 5,
    CURLOPT_TIMEOUT => 8,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_SSL_VERIFYPEER => true,
]);
$body = curl_exec($ch);
$curlErrno = curl_errno($ch);
$httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
curl_close($ch);

// A real network-level failure (timeout, DNS, refused connection, TLS
// error, etc.) — the cross-domain call itself failed, not "no such
// application". Report this distinctly, per Task 2's spec.
if ($curlErrno !== 0) {
    http_response_code(502);
    echo json_encode([
        'success' => false,
        'error_type' => 'unavailable',
        'message' => 'Status lookup is temporarily unavailable. Please try again shortly.',
    ]);
    exit;
}

// A clean HTTP-level failure (404 = no such application folder, or any
// other non-2xx) is treated the SAME as a second-identifier mismatch
// below — both fall through to the identical generic "not found"
// response so this endpoint can never be used to confirm a code is real.
$applicationData = null;
if ($httpCode >= 200 && $httpCode < 300 && $body !== false) {
    $decoded = json_decode($body, true);
    if (is_array($decoded)) {
        $applicationData = $decoded;
    }
}

function genericNotFound() {
    http_response_code(404);
    echo json_encode([
        'success' => false,
        'error_type' => 'not_found',
        'message' => 'We could not find an application matching that code and last name. Please double-check both and try again.',
    ]);
    exit;
}

if ($applicationData === null) {
    genericNotFound();
}

/**
 * ── Second-identifier check (the real access gate) ──────────────────────
 * application.json stores one full-name string (applicant_name), not
 * separate first/last-name fields (confirmed against
 * adoption-application.php — there is no dedicated last_name field
 * anywhere in the pipeline). So the "last name" match here is done by
 * taking the final whitespace-separated token of applicant_name and
 * comparing it case-insensitively against what the user typed — the
 * same approach a human checking "does this name match" would use.
 */
$applicantFullName = trim((string) ($applicationData['applicant_name'] ?? ''));
$nameParts = preg_split('/\s+/', $applicantFullName);
$storedLastName = $nameParts ? end($nameParts) : '';

if ($storedLastName === '' || strcasecmp($storedLastName, $lastName) !== 0) {
    // Deliberately identical to the "no such code" path above — see
    // genericNotFound()'s own comment.
    genericNotFound();
}

/**
 * ── Return only what the checker page needs to render ───────────────────
 * Passing through the same field set adoption-status.html's renderer
 * uses (mirrors adoptions/status/index.html's own field usage — see
 * adoption-website-project-summary.md Section 7.2/7.3) rather than the
 * entire raw file, so this proxy doesn't become a second, looser copy
 * of whatever else ends up in application.json over time.
 */
$safeFields = [
    'status', 'applied_at', 'approved_at', 'checkout_url', 'rejection_notes',
    'approved_by', 'approved_position',
    'pet_id', 'pet_name', 'pet_image_url', 'pet_category', 'pet_breed', 'pet_age',
    'adoption_fee', 'applicant_name', 'additional_pet_ids',
];
$response = [];
foreach ($safeFields as $field) {
    $response[$field] = $applicationData[$field] ?? null;
}

/**
 * ── TASK-2 FIX (second verification round) ───────────────────────────────
 * Multi-pet applications: the EXISTING on-domain checker (status.html,
 * living on adopt.petcenterco.com itself) resolves each additional pet's
 * name/breed/age/photo with its own client-side fetch of
 * /adoptions/pets/{category}/{petId}/pet.json — a SAME-origin request
 * there. This page is on a different origin (status.petcenterco.com), so
 * replicating that fetch client-side would hit the exact cross-domain/CORS
 * problem this whole proxy exists to avoid for application.json. Missed
 * in the first pass (adoption-status.html only showed a bare pet count for
 * multi-pet applications) — fixed here by resolving each additional pet's
 * pet.json SERVER-SIDE too, through this same trusted proxy, and handing
 * the frontend ready-to-render data instead of a URL it would have to
 * fetch itself.
 *
 * Category-prefix map copied verbatim from status.html's own catMap (its
 * own TASK-2-anchored comment there notes LVS/AQU were added to match
 * adoption-application.html's categoryMap) — this must stay byte-for-byte
 * in sync with that map, since it decodes the same petId prefix convention
 * adopt.petcenterco.com uses for its URL structure.
 */
$catMap = ['DOG' => 'dogs', 'CAT' => 'cats', 'BIRD' => 'birds', 'REP' => 'reptiles', 'SM' => 'small-mammals', 'LVS' => 'livestocks', 'AQU' => 'aquariums'];

$additionalPets = [];
$additionalIds = is_array($response['additional_pet_ids']) ? array_values(array_filter($response['additional_pet_ids'])) : [];
// Defensive cap — a corrupted/tampered application.json shouldn't be able
// to make this endpoint fire an unbounded number of outbound requests.
$additionalIds = array_slice($additionalIds, 0, 10);

foreach ($additionalIds as $petId) {
    $prefix = explode('-', $petId)[0];
    $cat = $catMap[$prefix] ?? null;

    if (!$cat) {
        $additionalPets[] = ['id' => $petId, 'error' => true];
        continue;
    }

    $petUrl = 'https://adopt.petcenterco.com/adoptions/pets/' . rawurlencode($cat) . '/' . rawurlencode($petId) . '/pet.json';
    $petCh = curl_init($petUrl);
    curl_setopt_array($petCh, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => 8,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_SSL_VERIFYPEER => true,
    ]);
    $petBody = curl_exec($petCh);
    $petErrno = curl_errno($petCh);
    $petHttpCode = curl_getinfo($petCh, CURLINFO_HTTP_CODE);
    curl_close($petCh);

    // One additional pet failing to resolve should degrade gracefully, not
    // fail the whole lookup — the primary application data is still good.
    if ($petErrno !== 0 || $petHttpCode < 200 || $petHttpCode >= 300 || $petBody === false) {
        $additionalPets[] = ['id' => $petId, 'error' => true];
        continue;
    }
    $petDecoded = json_decode($petBody, true);
    if (!is_array($petDecoded)) {
        $additionalPets[] = ['id' => $petId, 'error' => true];
        continue;
    }

    $additionalPets[] = [
        'id' => $petId,
        'name' => $petDecoded['name'] ?? null,
        'breed' => $petDecoded['breed'] ?? null,
        'age_years' => $petDecoded['age_years'] ?? null,
        'single_image_url' => $petDecoded['single_image_url'] ?? null,
        'adoption_fee' => $petDecoded['adoption_fee'] ?? null,
    ];
}
$response['additional_pets'] = $additionalPets;
/** TASK-2 FIX END */

echo json_encode(['success' => true, 'data' => $response]);
/** TASK-2 END */
