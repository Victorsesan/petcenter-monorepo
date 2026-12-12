<?php
/**
 * review-store.php  (TASK C6)
 *
 * Shared storage + helper layer for the Review record, used by review-api.php (public) and
 * review-admin.php (admin moderation). Owns the Review record contract (SHARED CONTRACTS, owner C6):
 *
 *   review_id, merchant_id, reviewer_id, listing_id (optional), thumb ('up'|'down'),
 *   review_text (may be empty), created_at, merchant_reply (null until the merchant replies),
 *   merchant_reply_at, visibility ('visible'|'hidden'), is_seeded (bool)
 *
 * STORAGE CHOICE (documented per the contract's "document the choice" rule): a single flat JSON file,
 *   /admin/merchant-reviews/reviews.json  =>  {"reviews": [ Review record, ... ]}
 * This matches the platform's existing pattern for comparable data (flat-file JSON written with LOCK_EX,
 * as chat-bot-profile.json and testimonials.json do) - no database table is introduced.
 * The folder is protected from direct browser access with an auto-written .htaccess (same approach as
 * chat-uploads-temp/), so the file is only reachable through the PHP endpoints.
 *
 * WHO ELSE TOUCHES THIS FILE (the file/format IS the integration contract):
 *   Task E1b writes merchant_reply + merchant_reply_at on an existing record (never any other field).
 *   Task E5  appends seeded records with is_seeded:true and deletes them when a test account is deleted.
 *   Task C2  reads records for the reputation-anomaly detector.
 * Anyone writing here must hold the same exclusive lock (see rv_store_mutate) to avoid lost updates.
 */

// TASK-C6 START ------------------------------------------------------------------------------------

define('RV_STORE_DIR',  __DIR__ . '/merchant-reviews');
define('RV_STORE_FILE', RV_STORE_DIR . '/reviews.json');

// Limits from the task spec: optional written review, 10 to 1000 characters when provided.
define('RV_TEXT_MIN', 10);
define('RV_TEXT_MAX', 1000);

/** Single JSON exit point: sets status, encodes, sends, stops. Nothing after a call runs. */
function rv_respond($payload, $code = 200) {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store'); // review counts must never be served stale
    echo json_encode($payload, JSON_UNESCAPED_UNICODE);
    exit;
}

/** Create the storage folder, its access-deny file and an empty store the first time anything needs them. */
function rv_store_ensure() {
    if (!is_dir(RV_STORE_DIR)) {
        @mkdir(RV_STORE_DIR, 0755, true);
    }
    $ht = RV_STORE_DIR . '/.htaccess';
    if (!is_file($ht)) {
        // Works on both Apache 2.4 (Require) and 2.2 (Deny) - Hostinger runs either depending on plan.
        @file_put_contents($ht, "<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\nDeny from all\n</IfModule>\n");
    }
    if (!is_file(RV_STORE_FILE)) {
        @file_put_contents(RV_STORE_FILE, json_encode(['reviews' => []], JSON_PRETTY_PRINT));
    }
}

/**
 * Fill every contract field with a safe default so records written by other tasks (E5 imports, E1b replies)
 * can never break a reader by omitting a field. An unrecognised visibility FAILS CLOSED to 'hidden' - an
 * ambiguous review must not appear publicly or be counted.
 */
function rv_normalize($r) {
    $thumb = (($r['thumb'] ?? '') === 'down') ? 'down' : 'up';
    $vis   = $r['visibility'] ?? 'visible';
    return [
        'review_id'         => (string)($r['review_id'] ?? ''),
        'merchant_id'       => (string)($r['merchant_id'] ?? ''),
        'reviewer_id'       => (string)($r['reviewer_id'] ?? ''),
        'listing_id'        => (isset($r['listing_id']) && $r['listing_id'] !== '') ? (string)$r['listing_id'] : null,
        'thumb'             => $thumb,
        'review_text'       => (string)($r['review_text'] ?? ''),
        'created_at'        => (string)($r['created_at'] ?? ''),
        'merchant_reply'    => (isset($r['merchant_reply']) && $r['merchant_reply'] !== '') ? (string)$r['merchant_reply'] : null,
        'merchant_reply_at' => (isset($r['merchant_reply_at']) && $r['merchant_reply_at'] !== '') ? (string)$r['merchant_reply_at'] : null,
        'visibility'        => in_array($vis, ['visible', 'hidden'], true) ? $vis : 'hidden',
        'is_seeded'         => !empty($r['is_seeded']),
    ];
}

/** Read every review (normalised) under a shared lock. */
function rv_store_read() {
    rv_store_ensure();
    $fp = @fopen(RV_STORE_FILE, 'r');
    if (!$fp) {
        return [];
    }
    flock($fp, LOCK_SH);
    $raw = stream_get_contents($fp);
    flock($fp, LOCK_UN);
    fclose($fp);
    $data = json_decode((string)$raw, true);
    if (!is_array($data) || !isset($data['reviews']) || !is_array($data['reviews'])) {
        return [];
    }
    return array_map('rv_normalize', $data['reviews']);
}

/**
 * Read-modify-write under one exclusive lock (same discipline as vote-helpful.php, so two simultaneous
 * submissions cannot overwrite each other). $fn receives the review list BY REFERENCE and returns the
 * value this function returns; the file is rewritten afterwards. Returns null on a storage failure.
 */
function rv_store_mutate(callable $fn) {
    rv_store_ensure();
    $fp = @fopen(RV_STORE_FILE, 'c+');
    if (!$fp || !flock($fp, LOCK_EX)) {
        if ($fp) { fclose($fp); }
        return null;
    }
    $data = json_decode((string)stream_get_contents($fp), true);
    $reviews = (is_array($data) && isset($data['reviews']) && is_array($data['reviews']))
        ? array_map('rv_normalize', $data['reviews'])
        : [];
    $result = $fn($reviews);
    ftruncate($fp, 0);
    rewind($fp);
    fwrite($fp, json_encode(['reviews' => array_values($reviews)], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
    fflush($fp);
    flock($fp, LOCK_UN);
    fclose($fp);
    return $result;
}

/** New unique review id, e.g. RV-3FA9C21B. Caller passes the current list to guarantee uniqueness. */
function rv_new_id($reviews) {
    $existing = array_column($reviews, 'review_id');
    do {
        $id = 'RV-' . strtoupper(bin2hex(random_bytes(4)));
    } while (in_array($id, $existing, true));
    return $id;
}

/** Strip markup, normalise line endings and trim - review text is stored as plain text. */
function rv_clean_text($s) {
    $s = strip_tags((string)$s);
    $s = str_replace(["\r\n", "\r"], "\n", $s);
    return trim($s);
}

/** Merchant/listing ids are alphanumeric plus - and _ only (no path or markup characters ever pass). */
function rv_valid_id($s) {
    return is_string($s) && preg_match('/^[A-Za-z0-9_\-]{1,64}$/', $s) === 1;
}

/** Thumb counts for one merchant. Hidden reviews NEVER count (spec). */
function rv_counts($reviews, $merchantId) {
    $up = 0; $down = 0;
    foreach ($reviews as $r) {
        if ($r['merchant_id'] !== (string)$merchantId || $r['visibility'] !== 'visible') {
            continue;
        }
        if ($r['thumb'] === 'up') { $up++; } else { $down++; }
    }
    return ['up' => $up, 'down' => $down, 'total' => $up + $down];
}

// TASK-C6 END --------------------------------------------------------------------------------------
