<?php
/**
 * TASK-1 START
 * subscribe.php — status.petcenterco.com
 * ---------------------------------------------------------------
 * Collects an email address submitted from index.html's subscribe
 * form and appends it to a simple newline-delimited list file
 * (data/subscribers.txt). This task ONLY collects/stores the list --
 * it does not send any notification email. Task 9 (Uptime Dashboard
 * Extras) is responsible for reading this same file and actually
 * notifying subscribers when a status changes.
 *
 * Kept deliberately simple (a flat file, not a database) since the
 * rest of this platform is already flat-file/JSON based -- matching
 * existing architecture rather than introducing a new storage layer
 * for a single small feature.
 */

// Suppress raw PHP error/warning/notice output -- this endpoint only ever
// returns JSON, matching the project's documented Security Features
// convention ("PHP errors suppressed (only JSON output)"). Without this,
// a misconfigured PHP install could leak a warning or a file path into
// the response body ahead of the JSON.
error_reporting(0);
ini_set('display_errors', '0');

header('Content-Type: application/json');

// Only accept POST -- this is a write endpoint, not something to be
// fetched/browsed directly.
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Method not allowed.']);
    exit;
}

// Read and decode the JSON body sent by index.html's fetch() call.
$rawBody = file_get_contents('php://input');
$data = json_decode($rawBody, true);
$email = isset($data['email']) ? trim($data['email']) : '';

// Server-side validation is the real gate -- the client-side check in
// index.html is only there for a fast first-pass UX signal, it is never
// trusted on its own.
if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Please enter a valid email address.']);
    exit;
}

// Cap length defensively -- filter_var already rejects most malformed
// input, but an extremely long "technically valid" address is still
// worth capping before it ever touches disk.
if (strlen($email) > 254) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Please enter a valid email address.']);
    exit;
}

$subscribersFile = __DIR__ . '/data/subscribers.txt';

// Ensure the data directory exists (it does in this build, but this
// guards against the file being deployed before the folder is created
// on the live server).
$dataDir = dirname($subscribersFile);
if (!is_dir($dataDir)) {
    mkdir($dataDir, 0755, true);
}

// Normalize for the duplicate check (case-insensitive), but store the
// email as the user typed it so the on-file record still displays the
// original casing.
$emailLower = strtolower($email);

$handle = fopen($subscribersFile, 'c+');
if ($handle === false) {
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Could not save your subscription right now.']);
    exit;
}

// flock() prevents a race if two subscribe requests land at nearly the
// same moment -- same pattern the project's standing rules require for
// any shared read-modify-write against a flat file.
if (flock($handle, LOCK_EX)) {
    $existingLines = [];
    while (($line = fgets($handle)) !== false) {
        $existingLines[] = trim($line);
    }

    $alreadySubscribed = false;
    foreach ($existingLines as $line) {
        if (strtolower($line) === $emailLower) {
            $alreadySubscribed = true;
            break;
        }
    }

    if (!$alreadySubscribed) {
        fwrite($handle, $email . "\n");
    }

    flock($handle, LOCK_UN);
    fclose($handle);

    // Whether they were already subscribed or newly added, respond the
    // same way -- this also avoids letting the endpoint be used to probe
    // which emails are already on the list.
    echo json_encode(['success' => true]);
} else {
    fclose($handle);
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Could not save your subscription right now.']);
}
/** TASK-1 END */
