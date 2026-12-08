<?php
// bnpl-notes-lib.php
// TASK-5: Shared library for BNPL admin "staff notes" -- an internal,
// staff-only free-text note per submission_id, separate from the
// applicant-facing rejection_notes field. The Shared Data Contracts
// section (Unified Status Dashboard Task Tracker) locks the BNPL status
// record's field names (submission_id, status, approved_by, approved_at,
// rejection_notes, history) for Tasks 4/5/6/7 -- staff notes is a new
// concept that field list was never meant to cover, and Task 4's write
// endpoint (update-bnpl-status.php) is explicitly Task 4's own file that
// later tasks read from / call, not edit (see Task 4's completion file,
// "Files Changed" table). So this lives in its own small file/store,
// entirely inside Task 5's own scope, rather than adding a field to
// Task 4's locked schema or editing Task 4's endpoint.
//
// Mirrors bnpl-status-lib.php's validate-then-flock pattern for
// consistency (Warning & Instructions rule 7) -- reuses that file's
// bnpl_validate_submission_id() rather than re-implementing the same
// regex check a second time.
require_once __DIR__ . '/bnpl-status-lib.php';

// TASK-5 START: on-disk location for BNPL staff-notes records.
// One flat JSON file per submission_id, in its own directory so it never
// collides with Task 4's bnpl_status/ directory or its file-locking.
define('BNPL_NOTES_DIR', __DIR__ . '/bnpl_notes');

function bnpl_notes_path($sid) {
    // Caller MUST validate $sid with bnpl_validate_submission_id() before
    // calling this -- this function does not re-validate, matching
    // bnpl_status_path()'s own contract in bnpl-status-lib.php.
    return rtrim(BNPL_NOTES_DIR, '/\\') . DIRECTORY_SEPARATOR . $sid . '.json';
}

function bnpl_ensure_notes_dir() {
    if (!is_dir(BNPL_NOTES_DIR)) {
        return @mkdir(BNPL_NOTES_DIR, 0755, true);
    }
    return true;
}
// TASK-5 END

// TASK-5 START: race-free write of a submission's staff notes.
// Uses the same open-with-'c'-then-flock(LOCK_EX) discipline as
// bnpl_create_initial_status() in bnpl-status-lib.php, so two admins
// saving a note on the same submission close together can't corrupt the
// file -- consistent locking discipline across both status and notes
// stores, per rule 7, even though this is a separate file/store.
function bnpl_write_notes($sid, $text) {
    if (!bnpl_validate_submission_id($sid)) {
        return ['ok' => false, 'error' => 'Invalid submission_id format.'];
    }
    if (!bnpl_ensure_notes_dir()) {
        return ['ok' => false, 'error' => 'Could not create notes storage.'];
    }

    $path = bnpl_notes_path($sid);
    $fh = fopen($path, 'c+'); // create if missing, do not truncate on open
    if (!$fh) {
        return ['ok' => false, 'error' => 'Could not open notes record.'];
    }

    $result = ['ok' => false, 'error' => 'Unknown error.'];
    if (flock($fh, LOCK_EX)) {
        $record = [
            'submission_id' => $sid,
            'staff_notes'   => (string)$text,
            'updated_at'    => date('Y-m-d H:i:s'),
        ];
        rewind($fh);
        ftruncate($fh, 0);
        fwrite($fh, json_encode($record, JSON_PRETTY_PRINT));
        fflush($fh);
        $result = ['ok' => true, 'record' => $record];
        flock($fh, LOCK_UN);
    } else {
        $result = ['ok' => false, 'error' => 'Could not lock notes record.'];
    }
    fclose($fh);
    return $result;
}
// TASK-5 END

// TASK-5 START: plain read (shared lock) of a submission's staff notes.
// Returns '' (not null) when no note has ever been saved, so callers
// (get-bnpl-applications.php) can always safely treat the result as a
// string without an extra null-check at every call site.
function bnpl_read_notes($sid) {
    if (!bnpl_validate_submission_id($sid)) return '';
    $path = bnpl_notes_path($sid);
    if (!file_exists($path)) return '';

    $fh = fopen($path, 'r');
    if (!$fh) return '';

    $text = '';
    if (flock($fh, LOCK_SH)) {
        $raw = stream_get_contents($fh);
        $decoded = json_decode($raw, true);
        if (is_array($decoded) && isset($decoded['staff_notes'])) {
            $text = (string)$decoded['staff_notes'];
        }
        flock($fh, LOCK_UN);
    }
    fclose($fh);
    return $text;
}
// TASK-5 END
