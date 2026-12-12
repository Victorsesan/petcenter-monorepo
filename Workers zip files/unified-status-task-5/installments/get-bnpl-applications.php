<?php
// get-bnpl-applications.php
// TASK-5: Admin read endpoint for the BNPL Applications panel. No task has
// built a "list all BNPL submissions" endpoint before this -- Task 4 only
// built the per-submission_id status backend (bnpl-status-lib.php,
// update-bnpl-status.php). This endpoint is the missing read side the
// panel needs, confirmed as in-scope for Task 5 rather than guessed.
//
// It does not duplicate Task 4's schema or locking -- it requires Task 4's
// library for the validated, race-free per-submission read (bnpl_read_status())
// and this task's own library for staff notes (bnpl_read_notes()), per
// Warning & Instructions rule 7. The only new logic here is: (1) enumerate
// which submission_ids exist by reading installment_submissions.log (the
// one place submit-installment.php already records every accepted
// submission), and (2) join each one with its current status + staff note.
//
// Path assumptions below reflect BNPL-Path-Sync.md (CEO-confirmed): this
// file, submit-installment.php, and all of Task 4's BNPL files live
// self-contained under /installments/ on adopt.petcenterco.com -- no
// separate payment subdomain is involved.
session_start();
header('Content-Type: application/json');

require_once __DIR__ . '/bnpl-notes-lib.php'; // also pulls in bnpl-status-lib.php

// TASK-5 START: admin .env token auth. Per BNPL-Path-Sync.md (CEO-confirmed,
// finalized layout), this file lives in /installments/ alongside Task 4's
// files, and /admin/.env is a sibling of /installments/ under /adopt/ --
// so the lookup is pinned to the one real path, matching Task 4's own
// update-bnpl-status.php/bnpl-status-read.php exactly (copied, not
// re-derived, per rule 7), not the earlier 3-candidate guess.
$ADMIN_ENV_CANDIDATES = [
    dirname(__DIR__) . '/admin/.env',
];

function bnpl_list_find_admin_token($candidates) {
    foreach ($candidates as $envFile) {
        if (file_exists($envFile)) {
            preg_match('/ADMIN_TOKEN=(.+)/', file_get_contents($envFile), $m);
            $token = isset($m[1]) ? trim($m[1]) : null;
            if ($token) return $token;
        }
    }
    return null;
}

function bnpl_list_isAuthenticated($candidates) {
    $admin_token = bnpl_list_find_admin_token($candidates);
    if (!$admin_token) return false;
    // Accept the token from POST (matches update-bnpl-status.php) or GET
    // (a plain list fetch has no reason to require a POST body, but POST
    // is honored too so the frontend can use one consistent fetch style
    // for every BNPL admin endpoint).
    $provided = $_POST['token'] ?? $_GET['token'] ?? null;
    if ($provided === $admin_token) {
        $_SESSION['admin_token'] = $provided;
        return true;
    }
    return false;
}
// TASK-5 END

if (!bnpl_list_isAuthenticated($ADMIN_ENV_CANDIDATES)) {
    http_response_code(401);
    die(json_encode(['success' => false, 'message' => 'Unauthorized']));
}

// TASK-5 START: exact copy of submit-installment.php's sanitize_folder(),
// per rule 7 ("copy the exact same code for consistency") -- files are
// saved under a per-applicant subfolder named by this function, and the
// log only records the bare filename + email, not the subfolder itself.
// Without reproducing this exact transform, a preview link would 404 for
// any submission whose folder isn't literally the raw email string.
function bnpl_sanitize_folder($email) {
    $e = strtolower(trim($email));
    $e = str_replace(['@', '.'], '__', $e);
    $e = preg_replace('/[^a-z0-9_]/', '_', $e);
    return $e;
}

// Per BNPL-Path-Sync.md: submit-installment.php, and therefore its
// uploads/ folder, lives at /installments/ on adopt.petcenterco.com (no
// separate payment subdomain). File URLs below are built site-root-relative
// (e.g. "/installments/uploads/installments/{folder}/{file}"), matching how
// Task 7's proxy doc gives bnpl-status-read.php's own URL --
// root-relative so the link works regardless of which /admin/ page calls it.
define('BNPL_UPLOAD_URL_BASE', '/installments/uploads/installments/');
// TASK-5 END

// TASK-5 START: parse installment_submissions.log into one row per
// submission_id. Two real line shapes exist in production (confirmed
// against the actual supplied log): an older 4-field shape
// ("date | sid | email | filenames") from before plan_label/amount were
// added to the log line, and the current 6-field shape
// ("date | sid | email | plan_label | $amount | filenames"). Both are
// handled so older submissions don't silently disappear from the panel --
// plan_label/amount just render as "--" for those rows.
define('BNPL_LOG_FILE', __DIR__ . '/installment_submissions.log');

function bnpl_parse_log() {
    $rows = [];
    if (!file_exists(BNPL_LOG_FILE)) return $rows;

    $lines = @file(BNPL_LOG_FILE, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if (!$lines) return $rows;

    foreach ($lines as $line) {
        // Every field is separated by " | " (submit-installment.php writes
        // this exact separator) -- split on it rather than a bare "|" so a
        // stray "|" inside a filename (extremely unlikely given
        // safe_name()'s character whitelist, but defensive) can't
        // misalign columns.
        $parts = explode(' | ', $line);
        if (count($parts) < 4) continue; // malformed line -- skip rather than guess

        $submitted_at = $parts[0];
        $submission_id = $parts[1];
        $email = $parts[2];

        if (count($parts) >= 6) {
            // Current 6-field shape. submit-installment.php writes this field as
            // "\${$amount}" -- i.e. the log line already contains a literal "$"
            // (confirmed against the real supplied log, e.g. "... | $450 | ...").
            // Stripped here so every consumer gets a bare numeric string and can
            // apply its own "$" prefix once, instead of every caller needing to
            // know the log's literal format or risking a double "$$450".
            $plan_label = $parts[3];
            $amount     = ltrim($parts[4], '$');
            $files_raw  = $parts[5];
        } else {
            // Older 4-field shape -- no plan_label/amount were logged yet.
            $plan_label = '';
            $amount     = '';
            $files_raw  = $parts[3];
        }

        $filenames = $files_raw !== '' ? explode(',', $files_raw) : [];
        $filenames = array_values(array_filter($filenames));

        // Guard against a corrupted/hostile log line producing a
        // submission_id that doesn't match the real format -- skip it
        // rather than passing something invalid on to bnpl_read_status()/
        // bnpl_read_notes() (both already re-validate internally, but
        // failing fast here keeps a malformed row out of the response
        // entirely instead of surfacing as a blank/broken entry).
        if (!bnpl_validate_submission_id($submission_id)) continue;

        // Each file lives at BNPL_UPLOAD_URL_BASE/{sanitize_folder(email)}/{filename}
        // -- the log never stored the subfolder itself, so it's re-derived here
        // with the exact same function submit-installment.php used to create it.
        $user_folder = bnpl_sanitize_folder($email);
        $files = array_map(function ($name) use ($user_folder) {
            return [
                'name' => $name,
                'url'  => BNPL_UPLOAD_URL_BASE . $user_folder . '/' . rawurlencode($name),
            ];
        }, $filenames);

        $rows[$submission_id] = [
            'submission_id' => $submission_id,
            'submitted_at'  => $submitted_at,
            'email'         => $email,
            'plan_label'    => $plan_label,
            'amount'        => $amount,
            'files'         => $files,
        ];
    }
    return $rows;
}
// TASK-5 END

// TASK-5 START: join each parsed log row with its current status record
// (Task 4's bnpl_read_status()) and staff note (this task's
// bnpl_read_notes()). A submission that appears in the log but somehow
// has no status record yet (e.g. bnpl_create_initial_status() failed at
// submission time) still shows up, defaulted to "pending", rather than
// silently vanishing from the admin's view.
$log_rows = bnpl_parse_log();

$only_id = $_POST['submission_id'] ?? $_GET['submission_id'] ?? null;
if ($only_id !== null && !bnpl_validate_submission_id($only_id)) {
    http_response_code(400);
    die(json_encode(['success' => false, 'message' => 'Invalid submission_id format.']));
}

$applications = [];
foreach ($log_rows as $sid => $row) {
    if ($only_id !== null && $sid !== $only_id) continue;

    $status_record = bnpl_read_status($sid);
    $status_record = is_array($status_record) ? $status_record : [
        'status'          => 'pending',
        'approved_by'     => '',
        'approved_at'     => null,
        'rejection_notes' => '',
        'history'         => [],
    ];

    $applications[] = array_merge($row, [
        'status'          => $status_record['status']          ?? 'pending',
        'approved_by'     => $status_record['approved_by']     ?? '',
        'approved_at'     => $status_record['approved_at']     ?? null,
        'rejection_notes' => $status_record['rejection_notes'] ?? '',
        'history'         => $status_record['history']         ?? [],
        'staff_notes'     => bnpl_read_notes($sid),
    ]);
}
// TASK-5 END

if ($only_id !== null) {
    echo json_encode([
        'success'     => true,
        'application' => $applications[0] ?? null,
    ]);
} else {
    echo json_encode([
        'success'      => true,
        'applications' => $applications,
    ]);
}
