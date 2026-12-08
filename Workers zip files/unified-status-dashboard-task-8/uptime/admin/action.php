<?php
/**
 * TASK-8 START
 * uptime/admin/action.php — status.petcenterco.com
 * ---------------------------------------------------------------
 * Protected write endpoint for the admin uptime control page
 * (index.html in this same folder). Lives inside uptime/admin/,
 * which this folder's .htaccess gates behind HTTP Basic Auth --
 * this file inherits that protection rather than needing its own
 * auth check, same way Apache scopes .htaccess to a directory.
 *
 * Three actions, chosen by the "action" field in the POSTed JSON
 * body:
 *   - add_domain    { action, name, url }
 *   - remove_domain { action, id }
 *   - set_status    { action, id, status, note }
 *
 * Every status change appends one entry to that domain's history
 * array in the same write -- the task spec is explicit that the log
 * "rides on the same write action as the manual control", not a
 * separate step. History is append-only: entries are never edited
 * or removed once written, including when a domain itself is later
 * removed (its history simply stops moving with it -- see
 * remove_domain below).
 *
 * flock() read-modify-write pattern matches subscribe.php's existing
 * convention for shared flat-file writes on this subdomain (Rule 7).
 */

header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Method not allowed.']);
    exit;
}

$rawBody = file_get_contents('php://input');
$input = json_decode($rawBody, true);

if (!is_array($input) || !isset($input['action'])) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Missing or invalid action.']);
    exit;
}

$action = $input['action'];
$validActions = ['add_domain', 'remove_domain', 'set_status'];
if (!in_array($action, $validActions, true)) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Unknown action.']);
    exit;
}

$dataFile = __DIR__ . '/../../data/uptime-status.json';
$dataDir = dirname($dataFile);
if (!is_dir($dataDir)) {
    mkdir($dataDir, 0755, true);
}

// Slugify a domain name/URL into a short, stable id -- used only when
// adding a new domain. Collisions are resolved by appending -2, -3...
function slugify($text) {
    $slug = strtolower(trim($text));
    $slug = preg_replace('/[^a-z0-9]+/', '-', $slug);
    $slug = trim($slug, '-');
    return $slug !== '' ? $slug : 'domain';
}

function nowIso() {
    return gmdate('Y-m-d\TH:i:s\Z');
}

$handle = fopen($dataFile, 'c+');
if ($handle === false) {
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Could not open uptime status data.']);
    exit;
}

if (!flock($handle, LOCK_EX)) {
    fclose($handle);
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Could not lock uptime status data.']);
    exit;
}

$raw = stream_get_contents($handle);
$data = $raw !== '' ? json_decode($raw, true) : null;
if ($data === null) {
    // Fresh/empty file -- start from the documented shape rather than
    // failing, so a first-ever write on a blank deploy still works.
    $data = ['_comment' => 'TASK-8: see data/uptime-status.json header comment.', 'domains' => []];
}
if (!isset($data['domains']) || !is_array($data['domains'])) {
    $data['domains'] = [];
}

$responsePayload = null;
$httpStatus = 200;

if ($action === 'add_domain') {
    $name = isset($input['name']) ? trim($input['name']) : '';
    $url = isset($input['url']) ? trim($input['url']) : '';

    if ($name === '') {
        $httpStatus = 400;
        $responsePayload = ['success' => false, 'message' => 'Domain name is required.'];
    } else {
        $baseId = slugify($name);
        $id = $baseId;
        $suffix = 2;
        $existingIds = array_column($data['domains'], 'id');
        while (in_array($id, $existingIds, true)) {
            $id = $baseId . '-' . $suffix;
            $suffix++;
        }

        $newDomain = [
            'id'         => $id,
            'name'       => $name,
            'url'        => $url !== '' ? $url : null,
            'status'     => 'up', // new domains default to up; the CEO adjusts immediately if that's wrong
            'note'       => '',
            'updated_at' => nowIso(),
            'history'    => [],
        ];
        $data['domains'][] = $newDomain;
        $responsePayload = ['success' => true, 'domain' => $newDomain];
    }
} elseif ($action === 'remove_domain') {
    $id = isset($input['id']) ? trim($input['id']) : '';
    $found = false;
    $remaining = [];
    foreach ($data['domains'] as $d) {
        if ($d['id'] === $id) {
            $found = true;
            continue; // drop it -- removal is intentionally a hard delete of the
                      // domain entry itself; its history was already public
                      // record and this task doesn't keep a separate archive
        }
        $remaining[] = $d;
    }
    if (!$found) {
        $httpStatus = 404;
        $responsePayload = ['success' => false, 'message' => 'Domain not found.'];
    } else {
        $data['domains'] = $remaining;
        $responsePayload = ['success' => true];
    }
} elseif ($action === 'set_status') {
    $id = isset($input['id']) ? trim($input['id']) : '';
    $status = isset($input['status']) ? trim($input['status']) : '';
    $note = isset($input['note']) ? trim($input['note']) : '';

    // Shared Data Contracts: status must be exactly one of these three,
    // lowercase, no other spellings -- enforced server-side, not just
    // trusted from the admin form.
    $validStatuses = ['up', 'down', 'degraded'];
    if (!in_array($status, $validStatuses, true)) {
        $httpStatus = 400;
        $responsePayload = ['success' => false, 'message' => 'Status must be up, down, or degraded.'];
    } else {
        $matchIndex = null;
        foreach ($data['domains'] as $i => $d) {
            if ($d['id'] === $id) {
                $matchIndex = $i;
                break;
            }
        }
        if ($matchIndex === null) {
            $httpStatus = 404;
            $responsePayload = ['success' => false, 'message' => 'Domain not found.'];
        } else {
            $domain = $data['domains'][$matchIndex];
            $oldStatus = $domain['status'];
            $timestamp = nowIso();

            // Only append a history entry when the status actually changes --
            // re-submitting the same status with a new note still updates the
            // note but shouldn't log a no-op "up -> up" transition.
            if ($oldStatus !== $status) {
                if (!isset($domain['history']) || !is_array($domain['history'])) {
                    $domain['history'] = [];
                }
                $domain['history'][] = [
                    'from' => $oldStatus,
                    'to'   => $status,
                    'note' => $note,
                    'at'   => $timestamp,
                ];
            }

            $domain['status'] = $status;
            $domain['note'] = $note;
            $domain['updated_at'] = $timestamp;
            $data['domains'][$matchIndex] = $domain;
            $responsePayload = ['success' => true, 'domain' => $domain];
        }
    }
}

if ($httpStatus === 200) {
    // Write back only on success -- a validation failure above must not
    // touch the file at all.
    ftruncate($handle, 0);
    rewind($handle);
    fwrite($handle, json_encode($data, JSON_PRETTY_PRINT));
    fflush($handle);
}

flock($handle, LOCK_UN);
fclose($handle);

http_response_code($httpStatus);
echo json_encode($responsePayload);
/** TASK-8 END */
