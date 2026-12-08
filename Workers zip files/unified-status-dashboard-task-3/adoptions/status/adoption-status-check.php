<?php
// TASK-3 START
// adoption-status-check.php
//
// Security-hardening endpoint for the public adoption status checker
// (status-2.html / adoptions/status/index.html). Before this file existed,
// status-2.html fetched /adoptions/applications/{code}/application.json
// directly, client-side, with:
//   - no authentication of any kind
//   - no rate limiting
//   - the full application record exposed (name, phone, home address,
//     ID number, employer, vet info, etc.) even though the public page
//     only ever displays a small subset of it
// against a code space (AD-#####-####) that is only ~1 billion
// combinations -- practically brute-forceable at scale.
//
// This endpoint replaces that direct fetch. It:
//   1. Rate-limits lookups per IP (file-based, flock()'d -- same pattern
//      documented project-wide for this kind of lightweight limiter).
//   2. Requires a second identifier (last name) that must match the
//      applicant's name on file before any data is returned -- consistent
//      with Task 2's approach on status.petcenterco.com, per the task spec's
//      explicit instruction to match that for consistency.
//   3. Returns a single, generic "not found" for every failure case (bad
//      code, code that doesn't exist, name that doesn't match) -- so a
//      caller can never use a different response shape/message to tell
//      those cases apart and narrow down a guess.
//   4. Returns only the fields the public dashboard (status-2.html) actually
//      renders, not the raw application.json record -- this alone removes
//      id_number, full address, employer, vet info, and every narrative
//      answer from ever reaching the browser for a public lookup, which is
//      a real reduction in exposure even for a legitimate, fully-verified
//      request.
//
// Preserves the current UX/response shape closely enough that
// status-2.html only needs to change how it fetches (POST here instead of
// a raw GET of the JSON file) and add the one new required input (last
// name) -- everything it already renders (pet info, status, approval
// details, checkout link, rejection notes, additional pets) is still
// present in this endpoint's response, just filtered.

ob_start();
ini_set('display_errors', 0);
ini_set('log_errors', 1);
error_reporting(E_ALL);

register_shutdown_function(function () {
    $err = error_get_last();
    if ($err && in_array($err['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR])) {
        ob_clean();
        header('Content-Type: application/json; charset=utf-8');
        error_log('adoption-status-check.php FATAL: ' . $err['message'] . ' in ' . $err['file'] . ':' . $err['line']);
        // Even a fatal error must not leak whether the code/name pair was
        // valid -- respond with the exact same generic shape as any other
        // failure, never a distinct "server error" message here.
        echo json_encode(['success' => false, 'error_type' => 'not_found', 'message' => 'No application found matching that code and last name.']);
    }
});

// ── Helpers ─────────────────────────────────────────────────────────────

// json_out(): single exit point for every response so every code path
// (success, generic not-found, rate-limited) goes through the same
// header/format logic -- reduces the chance of an inconsistent response
// shape accidentally leaking which failure case actually happened.
function json_out($data, $httpCode = 200) {
    ob_clean();
    http_response_code($httpCode);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data);
    exit;
}

// genericNotFound(): the one and only "it didn't work" response for bad
// code format, nonexistent code, AND a code that exists but whose last
// name doesn't match. Deliberately identical every time -- this is the
// whole point of requiring a second identifier: a caller who tries a
// random code learns nothing about whether that code is real.
function genericNotFound() {
    json_out(['success' => false, 'error_type' => 'not_found', 'message' => 'No application found matching that code and last name.'], 404);
}

// rateLimited(): distinct from not-found on purpose -- a legitimate user
// who is simply searching too fast should see "try again shortly", not a
// message that implies their code/name might be wrong.
function rateLimited($retryAfterSeconds) {
    header('Retry-After: ' . $retryAfterSeconds);
    json_out(['success' => false, 'error_type' => 'rate_limited', 'message' => 'Too many lookups. Please wait a moment and try again.'], 429);
}

// getClientIp(): best-effort real client IP behind a proxy/load balancer.
// Falls back through the common headers to REMOTE_ADDR. Not perfectly
// spoof-proof (X-Forwarded-For can be forged by the client itself if the
// server isn't actually behind a trusted proxy), but this is a rate-limit
// signal, not an authentication decision, so best-effort is the right bar
// here -- same reasoning already applied to this pattern elsewhere on this
// project (Task 1/2's per-IP limiters).
function getClientIp() {
    foreach (['HTTP_CF_CONNECTING_IP', 'HTTP_X_FORWARDED_FOR', 'HTTP_CLIENT_IP', 'REMOTE_ADDR'] as $key) {
        if (!empty($_SERVER[$key])) {
            $ip = trim(explode(',', $_SERVER[$key])[0]);
            if (filter_var($ip, FILTER_VALIDATE_IP)) return $ip;
        }
    }
    return $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
}

// normalizeNamePart(): lowercases and strips everything but letters, so
// "O'Brien", "o'brien", and " O'BRIEN " all compare equal -- matches the
// spirit of Task 2's normalization without needing a shared code file
// between two different domains/tasks.
function normalizeNamePart($s) {
    $s = strtolower((string)$s);
    return preg_replace('/[^a-z]/', '', $s);
}

// ── Config ──────────────────────────────────────────────────────────────

// Applications live one level up from this file's own folder
// (adoptions/status/) at adoptions/applications/ -- same base path
// status-2.html always used, this endpoint just reads it server-side
// instead of exposing it directly over HTTP.
$APPLICATIONS_BASE = realpath(__DIR__ . '/../applications');
if ($APPLICATIONS_BASE === false) {
    // Directory itself is missing/misconfigured -- fail generically rather
    // than a 500 that would confirm "the server has a real problem here",
    // which is itself a (very small) information leak about server state.
    genericNotFound();
}

// Rate limit: 10 lookups per 10 minutes per IP. Deliberately a bit
// stricter than Task 2's 10-per-5-minutes, since this endpoint (unlike
// Task 2's cross-domain proxy) is the very last line of defense in front
// of the live, original production data -- Task 2's proxy on a different
// domain is a second, independent layer in front of the *same* underlying
// record, not a substitute for this one being tight.
define('RATE_LIMIT_MAX_ATTEMPTS', 10);
define('RATE_LIMIT_WINDOW_SECONDS', 600);
$RATE_LIMIT_DIR = __DIR__ . '/rate-limit-data';

// Failed-lookup counter: a single running number, not a full audit trail
// -- gives the CEO a cheap signal that this endpoint is being probed,
// without the overhead of a per-attempt log. Recommended Enhancement from
// the task tracker, included since it's genuinely low-cost alongside the
// rate limiter already being built.
$FAILED_LOOKUP_COUNTER_FILE = __DIR__ . '/rate-limit-data/failed-lookup-count.txt';

// ── Method check ────────────────────────────────────────────────────────

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    json_out(['success' => false, 'error_type' => 'bad_request', 'message' => 'Invalid request method.'], 405);
}

// ── Rate limiting (per IP, file-based, flock()'d) ──────────────────────

if (!is_dir($RATE_LIMIT_DIR)) {
    @mkdir($RATE_LIMIT_DIR, 0755, true);
}

$clientIp = getClientIp();
// Hash the IP for the filename rather than writing raw dotted-quad/IPv6
// text as a filename -- avoids odd characters (IPv6 colons) breaking the
// filename and avoids storing a plainly-readable IP list on disk.
$ipHash = hash('sha256', $clientIp);
$rateLimitFile = $RATE_LIMIT_DIR . '/' . $ipHash . '.json';

$now = time();
$attempts = [];

$fp = @fopen($rateLimitFile, 'c+');
if ($fp && flock($fp, LOCK_EX)) {
    $existing = stream_get_contents($fp);
    if ($existing) {
        $decoded = json_decode($existing, true);
        if (is_array($decoded)) $attempts = $decoded;
    }
    // Drop any attempt timestamps outside the current rolling window
    // before counting -- this is what makes it a rolling window rather
    // than a fixed reset-every-N-minutes bucket.
    $attempts = array_values(array_filter($attempts, function ($t) use ($now) {
        return ($now - $t) < RATE_LIMIT_WINDOW_SECONDS;
    }));

    if (count($attempts) >= RATE_LIMIT_MAX_ATTEMPTS) {
        $oldest = min($attempts);
        $retryAfter = RATE_LIMIT_WINDOW_SECONDS - ($now - $oldest);
        flock($fp, LOCK_UN);
        fclose($fp);
        rateLimited(max(1, $retryAfter));
    }

    // Record this attempt now, before we even know if it succeeds -- a
    // failed attempt must count against the limit just as much as a
    // successful one, or the limiter is trivially bypassed by only ever
    // guessing (never succeeding).
    $attempts[] = $now;
    ftruncate($fp, 0);
    rewind($fp);
    fwrite($fp, json_encode($attempts));
    flock($fp, LOCK_UN);
    fclose($fp);
} else {
    // If the lock/file itself can't be obtained, fail closed on the side
    // of availability rather than blocking every legitimate user because
    // of a filesystem hiccup -- but this path is logged so it's visible
    // if it starts happening often (would indicate a real problem with
    // the rate-limit directory, not a security bypass by itself since the
    // second-identifier check below still applies regardless).
    if ($fp) fclose($fp);
    error_log('adoption-status-check.php: could not acquire rate-limit lock for IP hash ' . $ipHash);
}

// ── Input validation ────────────────────────────────────────────────────

$rawInput = json_decode(file_get_contents('php://input'), true);
$code = '';
$lastName = '';
if (is_array($rawInput)) {
    $code = isset($rawInput['code']) ? trim((string)$rawInput['code']) : '';
    $lastName = isset($rawInput['last_name']) ? trim((string)$rawInput['last_name']) : '';
} else {
    // Also accept classic form-encoded POST, in case a non-JS fallback or
    // a future caller submits it that way.
    $code = isset($_POST['code']) ? trim((string)$_POST['code']) : '';
    $lastName = isset($_POST['last_name']) ? trim((string)$_POST['last_name']) : '';
}

$code = strtoupper($code);

// Same format used everywhere else on this project for an adoption code.
// An invalid format never even reaches the filesystem/name-match step --
// it just falls straight into the identical generic not-found response.
if (!preg_match('/^AD-\d{5}-\d{4}$/', $code) || $lastName === '') {
    incrementFailedCounter($FAILED_LOOKUP_COUNTER_FILE);
    genericNotFound();
}

// incrementFailedCounter(): defined below the point it's first called
// above is fine in PHP (functions are hoisted), kept near its related
// logic for readability rather than up in the Helpers block.
function incrementFailedCounter($file) {
    $fp = @fopen($file, 'c+');
    if (!$fp) return; // best-effort only -- never let this block a real response
    if (flock($fp, LOCK_EX)) {
        $current = (int)trim((string)stream_get_contents($fp));
        $current++;
        ftruncate($fp, 0);
        rewind($fp);
        fwrite($fp, (string)$current);
        flock($fp, LOCK_UN);
    }
    fclose($fp);
}

// ── Path safety ─────────────────────────────────────────────────────────
// Belt-and-suspenders even though the regex above already restricts $code
// to a fixed alphanumeric-plus-dash shape: build the path, then confirm
// the resolved real path is still genuinely inside $APPLICATIONS_BASE.
// Mirrors the same two-layer approach documented for delete-application.php
// (sanitize, then re-verify with realpath()+strpos()).

$appDir = $APPLICATIONS_BASE . DIRECTORY_SEPARATOR . $code;
$realAppDir = realpath($appDir);

// TASK-3: compare against the base WITH a trailing separator -- without it,
// strpos() would also accept a sibling directory that merely starts with
// the same string (e.g. a hypothetical "applications-evil" next to
// "applications"), not just genuine descendants of $APPLICATIONS_BASE.
// Caught on a second, careful re-review pass -- fixed here.
if ($realAppDir === false || strpos($realAppDir, $APPLICATIONS_BASE . DIRECTORY_SEPARATOR) !== 0) {
    incrementFailedCounter($FAILED_LOOKUP_COUNTER_FILE);
    genericNotFound();
}

$jsonPath = $realAppDir . DIRECTORY_SEPARATOR . 'application.json';
if (!file_exists($jsonPath)) {
    incrementFailedCounter($FAILED_LOOKUP_COUNTER_FILE);
    genericNotFound();
}

$raw = @file_get_contents($jsonPath);
$record = $raw ? json_decode($raw, true) : null;
if (!is_array($record)) {
    incrementFailedCounter($FAILED_LOOKUP_COUNTER_FILE);
    genericNotFound();
}

// ── Second-identifier check (last name) ────────────────────────────────
// application.json has no dedicated last-name field -- applicant_name is
// one full-name string, captured from the form's single `name` field (see
// adoption-application.php's $applicationData['applicant_name']). Matching
// the last whitespace-separated token mirrors exactly the approach already
// built for Task 2's proxy, per this task's own instruction to stay
// consistent with that.
$fullName = isset($record['applicant_name']) ? (string)$record['applicant_name'] : '';
$parts = preg_split('/\s+/', trim($fullName));
$recordLastName = $parts ? end($parts) : '';

if (normalizeNamePart($recordLastName) === '' || normalizeNamePart($recordLastName) !== normalizeNamePart($lastName)) {
    incrementFailedCounter($FAILED_LOOKUP_COUNTER_FILE);
    genericNotFound();
}

// ── Success: return only the fields the public dashboard renders ───────
// This is the exposure-reduction piece of the fix -- everything NOT
// listed here (id_number, full address/apartment/city/state/zip, spouse,
// employment_status, vet name/address/phone, household_list, every
// narrative RTE answer, uploaded_files, signature_file, etc.) never
// leaves the server for a public lookup, even a fully-verified one.
$response = [
    'success'            => true,
    'adoption_code'      => $record['adoption_code']    ?? $code,
    'status'             => $record['status']           ?? 'PENDING',
    'pet_name'           => $record['pet_name']          ?? '',
    'pet_breed'          => $record['pet_breed']         ?? '',
    'pet_age'            => $record['pet_age']           ?? '',
    'pet_image_url'      => $record['pet_image_url']     ?? '',
    'adoption_fee'       => $record['adoption_fee']      ?? '',
    'applicant_name'     => $record['applicant_name']    ?? '',
    'applicant_email'    => $record['applicant_email']   ?? '',
    'applicant_phone'    => $record['applicant_phone']   ?? '',
    'applied_at'         => $record['applied_at']        ?? null,
    'approved_by'        => $record['approved_by']       ?? null,
    'approved_position'  => $record['approved_position'] ?? null,
    'approved_at'        => $record['approved_at']       ?? null,
    'checkout_url'       => $record['checkout_url']      ?? null,
    'rejection_notes'    => $record['rejection_notes']   ?? null,
    'additional_pet_ids' => $record['additional_pet_ids'] ?? [],
];

json_out($response, 200);
// TASK-3 END
