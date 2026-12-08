<?php
/* =============================================================================
   TASK-C1b — reports-lib-v1.php  (deploy as /admin/reports-lib.php)
   Shared helpers for report-submit.php, reports-admin.php, report-respond.php.
   NEW FILE — no existing code to merge.

   STORAGE CHOICE (documented per the Report record contract): one JSON file per
   record in /admin/reports/{report_id}.json, written with LOCK_EX. This mirrors
   the existing pattern the admin dashboard already uses for comparable
   record-style data (/admin/reviews/{chatId}.json, /admin/chat-bot-profile.json —
   see ADMIN_DASHBOARD_PROJECT_SUMMARY.md). The directory is closed to the web
   with an .htaccess created on first use. Task C2 writes system_flag records
   through pc_report_create() below so both writers share one code path.

   Field names/enums are the locked Report record contract — never renamed here.
   ============================================================================= */

/* ---- Constants ------------------------------------------------------------ */
define('PC_REPORTS_DIR', __DIR__ . '/reports');            // one JSON file per record
define('PC_REPORT_SITE_URL', 'https://adopt.petcenterco.com'); // base for the merchant response link
define('PC_REPORT_TOKEN_TTL_DAYS', 30);                    // response-link expiry (this task's call; see completion file)
define('PC_REPORT_CATEGORIES', [                           // user-report categories (form dropdown values -> labels)
    'fake_or_misleading_listing' => 'Fake or misleading listing',
    'suspected_scam'             => 'Suspected scam',
    'inappropriate_behavior'     => 'Inappropriate behavior',
    'other'                      => 'Other',
]);
define('PC_REPORT_STATUSES', ['open', 'reviewed', 'actioned', 'dismissed']);

/* ---- JSON response helper -------------------------------------------------- */
function pc_json($code, $data) {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data);
    exit;
}

/* ---- Storage --------------------------------------------------------------- */

/* Ensure the reports directory exists and is closed to direct web access. */
function pc_reports_dir() {
    if (!is_dir(PC_REPORTS_DIR)) {
        @mkdir(PC_REPORTS_DIR, 0755, true);
        @file_put_contents(PC_REPORTS_DIR . '/.htaccess', "Deny from all\n");   // matches the platform's existing private-dir pattern exactly
    }
    return PC_REPORTS_DIR;
}

/* New unique record ID, e.g. RPT-9F3A1C0B7D. */
function pc_report_new_id() {
    return 'RPT-' . strtoupper(bin2hex(random_bytes(5)));
}

/* Read one record by ID (validated against path tricks). Returns array|null. */
function pc_report_read($id) {
    if (!preg_match('/^RPT-[A-F0-9]{10}$/', (string)$id)) return null;
    $f = pc_reports_dir() . '/' . $id . '.json';
    if (!is_file($f)) return null;
    $j = json_decode((string)file_get_contents($f), true);
    return is_array($j) ? $j : null;
}

/* Write one record atomically-enough for this scale (LOCK_EX, same as other admin JSON). */
function pc_report_write(array $rec) {
    $f = pc_reports_dir() . '/' . $rec['report_id'] . '.json';
    return file_put_contents($f, json_encode($rec, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES), LOCK_EX) !== false;
}

/* All records, newest first. */
function pc_report_list() {
    $out = [];
    foreach (glob(pc_reports_dir() . '/RPT-*.json') ?: [] as $f) {
        $j = json_decode((string)file_get_contents($f), true);
        if (is_array($j)) $out[] = $j;
    }
    usort($out, function ($a, $b) { return strcmp($b['created_at'] ?? '', $a['created_at'] ?? ''); });
    return $out;
}

/* Build + store a Report record. Used by C1a (user_report) and by Task C2 (system_flag).
   $f keys: source, report_type, target_type, target_id, category, description,
            reporter_id (null for system flags), holds_listing (bool). */
function pc_report_create(array $f) {
    $isPlatform = ($f['report_type'] ?? '') === 'platform';
    $rec = [
        'report_id'      => pc_report_new_id(),
        'source'         => $f['source'],                       // user_report | system_flag
        'report_type'    => $f['report_type'],                  // platform | welfare
        'target_type'    => $f['target_type'],                  // listing | merchant
        'target_id'      => $f['target_id'],
        'category'       => $f['category'],
        'description'    => $f['description'],
        'reporter_id'    => $f['reporter_id'] ?? null,
        'created_at'     => gmdate('c'),
        'status'         => 'open',
        'holds_listing'  => !empty($f['holds_listing']),
        // The merchant response link only exists for platform-policy reports the merchant can answer.
        // Welfare records are record-only and never notify anyone, so they carry no token.
        'context_token'  => $isPlatform ? bin2hex(random_bytes(16)) : null,
        'merchant_context' => null,
    ];
    return pc_report_write($rec) ? $rec : null;
}

/* Find a record by its context_token (constant-time compare). */
function pc_report_by_token($token) {
    if (!preg_match('/^[a-f0-9]{32}$/', (string)$token)) return null;
    foreach (pc_report_list() as $r) {
        if (!empty($r['context_token']) && hash_equals($r['context_token'], $token)) return $r;
    }
    return null;
}

/* Has the response link expired? (created_at + PC_REPORT_TOKEN_TTL_DAYS) */
function pc_report_token_expired(array $r) {
    $t = strtotime($r['created_at'] ?? '');
    return !$t || (time() > $t + PC_REPORT_TOKEN_TTL_DAYS * 86400);
}

/* ---- Listing data (pet.json) ----------------------------------------------- */
/* Listings live at {docroot}/adoptions/pets/{category}/{pet_id}/pet.json (see
   pet-detail.html's loader). We don't know the category from target_id alone, so
   glob the category folders. */
function pc_listing_file($listingId) {
    if (!preg_match('/^[A-Za-z0-9_-]{1,64}$/', (string)$listingId)) return null;
    $root = rtrim($_SERVER['DOCUMENT_ROOT'] ?? dirname(__DIR__), '/');
    $hits = glob($root . '/adoptions/pets/*/' . $listingId . '/pet.json');
    return $hits ? $hits[0] : null;
}
function pc_listing_read($listingId) {
    $f = pc_listing_file($listingId);
    if (!$f) return null;
    $j = json_decode((string)file_get_contents($f), true);
    return is_array($j) ? $j : null;
}

/* Clear held_for_review on a listing (Task C2's contract field). Called when an
   admin dismisses a report whose holds_listing is true. Returns true if the flag is
   now false (including "was already false"), false if the listing couldn't be found/written. */
function pc_listing_clear_hold($listingId) {
    $f = pc_listing_file($listingId);
    if (!$f) return false;
    $j = json_decode((string)file_get_contents($f), true);
    if (!is_array($j)) return false;
    if (!empty($j['held_for_review'])) {
        $j['held_for_review'] = false;
        return file_put_contents($f, json_encode($j, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), LOCK_EX) !== false;
    }
    return true;
}

/* ---- STUBS for systems owned elsewhere (reconcile at integration) ----------- */
/* The account record store belongs to the account system (out of scope; schema is
   requested by Task E5). Until its real location/format is confirmed we read
   {PC_ACCOUNTS_DIR}/{merchant_id}.json expecting: display_name, email, is_test_account. */
define('PC_ACCOUNTS_DIR', __DIR__ . '/accounts');

function pc_merchant_record($merchantId) {
    if (!preg_match('/^[A-Za-z0-9_-]{1,64}$/', (string)$merchantId)) return null;
    $f = PC_ACCOUNTS_DIR . '/' . $merchantId . '.json';
    if (!is_file($f)) return null;
    $j = json_decode((string)file_get_contents($f), true);
    return is_array($j) ? $j : null;
}

/* The signed-in account for this request, or null when logged out. STUB: reads
   $_SESSION['pc_account'] = ['id'=>..., ...]. Replace with the real session check. */
function pc_current_account() {
    if (session_status() !== PHP_SESSION_ACTIVE) @session_start();
    $a = $_SESSION['pc_account'] ?? null;
    return (is_array($a) && !empty($a['id'])) ? $a : null;
}

/* Which merchant owns a report target? listing -> pet.json merchant id; merchant -> itself. */
function pc_target_merchant_id($targetType, $targetId) {
    if ($targetType === 'merchant') return $targetId;
    $l = pc_listing_read($targetId);
    if (!$l) return null;
    return $l['merchant']['id'] ?? ($l['merchant_id'] ?? null);
}

/* Human label for a target (listing name / merchant display name). */
function pc_target_label($targetType, $targetId) {
    if ($targetType === 'listing') {
        $l = pc_listing_read($targetId);
        return $l ? ($l['name'] ?? $targetId) : $targetId;
    }
    $m = pc_merchant_record($targetId);
    return $m ? ($m['display_name'] ?? $targetId) : $targetId;
}

/* ---- Mail ------------------------------------------------------------------- */
/* ADAPTER. Directive 7 says reuse the platform's existing email sending (chat-mail.php
   -> contact-config.php's mailer setup). Those files were not part of this task's
   file request, so their call signature is unknown to us. This ONE function is the
   only place to change: replace its body with the same send call chat-mail.php uses.
   Every call site wraps it in try/catch + error_log, exactly like chat-mail.php, so
   a mail failure can never break the report request itself. */
function pc_reports_send_mail($to, $subject, $htmlBody) {
    $headers  = "MIME-Version: 1.0\r\nContent-Type: text/html; charset=UTF-8\r\n";
    $headers .= "From: Pet Center <no-reply@petcenterco.com>\r\n";
    return @mail($to, $subject, $htmlBody, $headers);
}

/* Build + send the merchant notification for a platform report. NEVER includes the
   reporter's identity or the report text. Returns bool sent. */
function pc_report_notify_merchant(array $rec) {
    try {
        $merchantId = pc_target_merchant_id($rec['target_type'], $rec['target_id']);
        $m = $merchantId ? pc_merchant_record($merchantId) : null;
        if (!$m || empty($m['email'])) { error_log('[reports] no merchant email for ' . $rec['report_id']); return false; }

        // Plain-text description of the target for the email heading (typographic quotes, UTF-8).
        $what = $rec['target_type'] === 'listing'
              ? 'your listing “' . pc_target_label('listing', $rec['target_id']) . '”'
              : 'your account';
        $link   = PC_REPORT_SITE_URL . '/report/respond/?token=' . $rec['context_token'];   // clean folder path (Rule 5)
        $subject = 'A report has been filed regarding ' . ($rec['target_type'] === 'listing' ? 'your listing' : 'your account');
        $days   = PC_REPORT_TOKEN_TTL_DAYS;
        $html = '<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#2c2416;">'
              . '<h2 style="font-family:Georgia,serif;color:#10214b;">A report has been filed regarding ' . htmlspecialchars($what) . '</h2>'
              . '<p>Our team reviews every report. You can add context that our reviewers will see alongside the report before any action is taken.</p>'
              . '<p style="margin:24px 0;"><a href="' . htmlspecialchars($link) . '" style="background:#10214b;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold;">Add your response</a></p>'
              . '<p style="font-size:13px;color:#7a6d5f;">Responding does not pause or delay our review. This link works for ' . (int)$days . ' days. We never share who filed a report.</p>'
              . '</div>';
        return (bool)pc_reports_send_mail($m['email'], $subject, $html);
    } catch (\Throwable $e) {
        error_log('[reports] merchant notify failed: ' . $e->getMessage());
        return false;
    }
}
