<?php
// bnpl-status-lib.php
// TASK-4: Shared library for the BNPL (installment plan) status backend.
// Defines the on-disk JSON schema for a BNPL status record and provides
// safe, race-free read/write helpers around it. Any other task that needs
// to read or write a BNPL status record (Task 5's admin panel, Task 6's
// email trigger, Task 7's public checker) should require_once this file
// and use these functions rather than re-implementing file I/O -- this is
// the single source of truth for the on-disk shape, matching the field
// names fixed in the project's Shared Data Contracts section (submission_id,
// status, approved_by, approved_at, rejection_notes, history[]).

// TASK-4 START: submission_id format lock.
// submit-installment.php generates IDs as 'IP-' + strtoupper(bin2hex(random_bytes(6)))
// (or, on the extremely rare random_bytes() failure, 'IP-' + strtoupper(substr(md5(uniqid()),0,12))) --
// both paths always produce exactly 12 uppercase hex characters after "IP-". This regex is
// intentionally strict and is checked before a submission_id is ever used to build a file
// path, so a malformed or hostile value can never escape the intended status-file directory
// (e.g. via "../" or unexpected characters).
define('BNPL_SID_PATTERN', '/^IP-[0-9A-F]{12}$/');

function bnpl_validate_submission_id($sid) {
    return is_string($sid) && preg_match(BNPL_SID_PATTERN, $sid) === 1;
}
// TASK-4 END

// TASK-4 START: on-disk location for BNPL status records.
// One flat JSON file per submission_id -- no per-id subfolder is needed here since a
// status record has no attached media of its own (the uploaded documents already live
// under uploads/installments/{user_folder}/, written by submit-installment.php).
define('BNPL_STATUS_DIR', __DIR__ . '/bnpl_status');

function bnpl_status_path($sid) {
    // Caller MUST validate $sid with bnpl_validate_submission_id() before calling this --
    // this function does not re-validate, so it must never be handed unvalidated input.
    return rtrim(BNPL_STATUS_DIR, '/\\') . DIRECTORY_SEPARATOR . $sid . '.json';
}

function bnpl_ensure_status_dir() {
    if (!is_dir(BNPL_STATUS_DIR)) {
        return @mkdir(BNPL_STATUS_DIR, 0755, true);
    }
    return true;
}
// TASK-4 END

// TASK-4 START: create the initial "pending" record at submission time.
// Called once, from submit-installment.php, right after a submission is fully accepted
// (all validation and file uploads already succeeded). Uses flock(LOCK_EX) even though
// this is normally a brand-new file, purely for consistency with bnpl_write_status()'s
// locking discipline and to make a duplicate-create (e.g. a retried request reusing the
// same id) a safe no-op instead of a race.
function bnpl_create_initial_status($sid) {
    if (!bnpl_validate_submission_id($sid)) return false;
    if (!bnpl_ensure_status_dir()) return false;

    $path = bnpl_status_path($sid);
    $fh = fopen($path, 'c'); // 'c' = create if missing, do not truncate if it already exists
    if (!$fh) return false;

    $ok = false;
    if (flock($fh, LOCK_EX)) {
        clearstatcache(true, $path);
        $size = filesize($path);
        if ($size === 0) {
            // Genuinely new file -- write the initial pending record + first audit entry.
            $now = date('Y-m-d H:i:s');
            $record = [
                'submission_id'   => $sid,
                'status'          => 'pending',
                'approved_by'     => '',
                'approved_at'     => null,
                'rejection_notes' => '',
                'history'         => [
                    ['from' => null, 'to' => 'pending', 'by' => 'system', 'at' => $now],
                ],
            ];
            ftruncate($fh, 0);
            rewind($fh);
            fwrite($fh, json_encode($record, JSON_PRETTY_PRINT));
            fflush($fh);
            $ok = true;
        } else {
            // Record already exists (e.g. a retried request with the same id) -- leave it alone.
            $ok = true;
        }
        flock($fh, LOCK_UN);
    }
    fclose($fh);
    return $ok;
}
// TASK-4 END

// TASK-4 START: race-free read-modify-write for status transitions.
// $mutator receives the current decoded record (array) and must return the full new
// record to write, or false to abort without writing (e.g. if the requested transition
// is invalid). The whole read + mutate + write happens under a single exclusive lock so
// two admin actions landing close together on the same submission_id can never interleave
// and corrupt the file -- this is the flock()-around-read-modify-write Task 4 requires.
function bnpl_write_status($sid, callable $mutator) {
    if (!bnpl_validate_submission_id($sid)) {
        return ['ok' => false, 'error' => 'Invalid submission_id format.'];
    }

    $path = bnpl_status_path($sid);
    if (!file_exists($path)) {
        return ['ok' => false, 'error' => 'No status record found for this submission_id.'];
    }

    $fh = fopen($path, 'r+');
    if (!$fh) {
        return ['ok' => false, 'error' => 'Could not open status record.'];
    }

    $result = ['ok' => false, 'error' => 'Unknown error.'];

    if (flock($fh, LOCK_EX)) {
        $raw = stream_get_contents($fh);
        $current = json_decode($raw, true);
        if (!is_array($current)) {
            $result = ['ok' => false, 'error' => 'Status record is corrupted.'];
        } else {
            $updated = $mutator($current);
            if ($updated === false) {
                $result = ['ok' => false, 'error' => 'Invalid status transition.'];
            } else {
                rewind($fh);
                ftruncate($fh, 0);
                fwrite($fh, json_encode($updated, JSON_PRETTY_PRINT));
                fflush($fh);
                $result = ['ok' => true, 'record' => $updated];
            }
        }
        flock($fh, LOCK_UN);
    } else {
        $result = ['ok' => false, 'error' => 'Could not lock status record.'];
    }

    fclose($fh);
    return $result;
}
// TASK-4 END

// TASK-4 START: plain read (shared lock) for callers that only need to display status
// (e.g. Task 7's public checker) and don't need the read-modify-write guarantee.
function bnpl_read_status($sid) {
    if (!bnpl_validate_submission_id($sid)) return null;
    $path = bnpl_status_path($sid);
    if (!file_exists($path)) return null;

    $fh = fopen($path, 'r');
    if (!$fh) return null;

    $data = null;
    if (flock($fh, LOCK_SH)) {
        $raw = stream_get_contents($fh);
        $decoded = json_decode($raw, true);
        if (is_array($decoded)) $data = $decoded;
        flock($fh, LOCK_UN);
    }
    fclose($fh);
    return $data;
}
// TASK-4 END
