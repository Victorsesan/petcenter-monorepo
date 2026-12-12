<?php
/**
 * TASK-A2 START
 * needs-extra-love-check.php
 *
 * Scheduled (daily cron / Hostinger cron job) script that sets the
 * "Needs Extra Love" flag on active pet listings that have had zero
 * inquiries for more than a threshold number of days.
 *
 * ── Why this file exists as a brand-new pattern ──
 * Both adoption-website-project-summary.md and ADMIN_DASHBOARD_PROJECT_
 * SUMMARY.md were searched in full for any existing cron/scheduled-job
 * file or pattern to reuse (per Rule 7 / Directive "confirm before
 * creating a new one"). None was found. This script therefore
 * establishes the platform's first scheduled-job pattern rather than
 * reusing one — flagged explicitly, not presented as reuse of something
 * that doesn't exist. Whoever next needs a scheduled job on this
 * platform (e.g. Task B3's daily activity-tier recalculation) can reuse
 * this file's structure (constants block, per-pet-json iteration,
 * write-only-on-change, run log) as its own now-established pattern.
 *
 * ── How to schedule it (Hostinger) ──
 * Deployed alongside every other backend PHP utility in /admin/ (per
 * ADMIN_DASHBOARD_PROJECT_SUMMARY.md's "File Structure on Server":
 * publish-pet.php, update-pet.php, get-pets.php, etc. all live flat in
 * public_html/adopt/admin/ — there is no separate "scripts" folder
 * anywhere in the real structure, so this doesn't invent one). Hostinger's
 * hPanel → Advanced → Cron Jobs → add a job running:
 *   php /home/USERNAME/domains/petcenterco.com/public_html/adopt/admin/needs-extra-love-check.php
 * once daily (e.g. 03:00 server time, low-traffic window). No CLI flags
 * required — every setting below is a named constant.
 *
 * (Audit note: an earlier draft of this file assumed a non-existent
 * /adoptions/scripts/ folder and pointed PETS_ROOT_DIR at `../pets`
 * accordingly — that would have resolved to public_html/adopt/pets/,
 * which doesn't exist, and the script would have silently found and
 * processed zero files every run. Caught on re-review against
 * ADMIN_DASHBOARD_PROJECT_SUMMARY.md's actual server folder structure,
 * not caught by the earlier logic testing, since the fixture test ran
 * against a local test-pets/ folder passed in directly rather than the
 * real computed path — a reminder that fixture tests validate the
 * decision logic, not the path it's pointed at.)
 *
 * ── "date_listed" field name, confirmed not guessed ──
 * The task spec compares `last_inquiry_date` against a "date_listed"
 * field. No field literally named `date_listed` exists anywhere in the
 * real schema — but `published_date` is confirmed (not just assumed) to
 * be the same thing: ADMIN_DASHBOARD_PROJECT_SUMMARY.md's publish-pet.php
 * section states outright that `published_date` "is now surfaced as a
 * visible 'Posted on' date on every pet card and on pet-detail.html,"
 * and cats.html / pet-detail.html both already read `p.published_date`
 * for exactly that "Posted on [date]" caption. That's the same real-world
 * fact the spec calls "date_listed" under a different name, not a
 * different field. DATE_LISTED_FIELD below exists as a single named
 * constant in case this is ever renamed on the real schema, not because
 * the current mapping is in doubt.
 *
 * ── Listing-status handling, also flagged ──
 * The canonical `status` enum (active / pending_placement / ... ) is
 * owned by Task D1 and not yet implemented on this shared file — the
 * real pet.json still uses the pre-existing adoption-side value
 * ("Available"). This script treats both "active" (new enum, once D1
 * lands) and "Available" (current real value) as "counts as an active
 * listing eligible for the flag" so it works correctly today AND after
 * D1's reconciliation, without needing a rewrite. Anything else (sold,
 * adopted, pending, rejected, etc.) is skipped.
 */

// ── Adjustable settings (Directive: no hardcoded magic numbers) ───────────
define('NEEDS_EXTRA_LOVE_THRESHOLD_DAYS', 21);   // task spec's starting threshold — tune here, not in the logic below
define('DATE_LISTED_FIELD', 'published_date');    // see "Assumption flagged" note above
define('PETS_ROOT_DIR', __DIR__ . '/../adoptions/pets');     // this script lives in /admin/ (sibling of /adoptions/, same as every other backend PHP utility — see header comment); adoption-website-project-summary.md Section 1 confirms the real path is public_html/adopt/adoptions/pets/{category}/{PET_ID}/pet.json
define('LOG_FILE', __DIR__ . '/needs-extra-love-check.log');

// Listing-status values that count as "active" for this check (see note above).
$activeStatusValues = ['active', 'Available'];

/**
 * Parses a date string in either of the two real formats seen in the
 * platform's data ("Y-m-d H:i:s" for published_date/updated_date, or
 * ISO 8601 for created_at/updated_at) into a Unix timestamp.
 * Returns null if the value is missing/unparseable rather than throwing,
 * so one malformed record can't crash the whole scheduled run.
 */
function parse_pc_date($value) {
    if (empty($value)) return null;
    $ts = strtotime($value);
    return $ts === false ? null : $ts;
}

/**
 * Recursively finds every pet.json under PETS_ROOT_DIR — mirrors the
 * folder-per-pet structure documented in adoption-website-project-summary.md
 * (/adoptions/pets/<category>/<PET_ID>/pet.json).
 */
function find_all_pet_json_files($rootDir) {
    $found = [];
    if (!is_dir($rootDir)) return $found;
    $iterator = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($rootDir, FilesystemIterator::SKIP_DOTS)
    );
    foreach ($iterator as $file) {
        if ($file->getFilename() === 'pet.json') {
            $found[] = $file->getPathname();
        }
    }
    return $found;
}

function run_needs_extra_love_check() {
    global $activeStatusValues;

    $now = time();
    $thresholdSeconds = NEEDS_EXTRA_LOVE_THRESHOLD_DAYS * 86400;
    $petFiles = find_all_pet_json_files(PETS_ROOT_DIR);

    $checked = 0;
    $flaggedTrue = 0;
    $flaggedFalse = 0;
    $skippedInactive = 0;
    $skippedNoDate = 0;
    $errors = [];

    foreach ($petFiles as $filePath) {
        $raw = file_get_contents($filePath);
        $pet = json_decode($raw, true);
        if ($pet === null) {
            $errors[] = "Could not parse JSON: $filePath";
            continue;
        }

        $status = isset($pet['status']) ? $pet['status'] : null;
        if (!in_array($status, $activeStatusValues, true)) {
            $skippedInactive++;
            continue; // not an active listing — never flagged regardless of inquiry history
        }

        $listedTs = parse_pc_date($pet[DATE_LISTED_FIELD] ?? null);
        if ($listedTs === null) {
            $skippedNoDate++;
            continue; // can't evaluate age without a listed date — skip rather than guess
        }

        $checked++;
        $hasZeroInquiries = empty($pet['last_inquiry_date']); // null/missing/"" all count as zero inquiries
        $isOverThreshold = ($now - $listedTs) > $thresholdSeconds;
        $shouldBeFlagged = $hasZeroInquiries && $isOverThreshold;

        $currentlyFlagged = !empty($pet['needs_extra_love']);
        if ($shouldBeFlagged !== $currentlyFlagged) {
            // Reversible by design: if a listing gets its first inquiry
            // after being flagged, the next run correctly clears the flag
            // rather than leaving a stale "Needs Extra Love" badge on a
            // listing that's now getting attention.
            $pet['needs_extra_love'] = $shouldBeFlagged;
            $written = file_put_contents($filePath, json_encode($pet, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
            if ($written === false) {
                $errors[] = "Failed to write: $filePath";
                continue;
            }
            if ($shouldBeFlagged) $flaggedTrue++; else $flaggedFalse++;
        }
        // If unchanged, don't rewrite the file — avoids needless disk writes
        // and avoids bumping any file-modified timestamp for no reason.
    }

    $summary = sprintf(
        "[%s] needs-extra-love-check: %d checked, %d newly flagged true, %d newly cleared, %d skipped (inactive), %d skipped (no listed date), %d errors\n",
        date('Y-m-d H:i:s'),
        $checked,
        $flaggedTrue,
        $flaggedFalse,
        $skippedInactive,
        $skippedNoDate,
        count($errors)
    );
    foreach ($errors as $e) {
        $summary .= "  ERROR: $e\n";
    }

    file_put_contents(LOG_FILE, $summary, FILE_APPEND);
    echo $summary; // also visible in Hostinger's cron job output/email if configured
}

run_needs_extra_love_check();
// TASK-A2 END
