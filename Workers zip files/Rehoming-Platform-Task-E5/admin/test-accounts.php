<?php
/**
 * test-accounts.php - TASK E5 (new file, lives in /admin/ next to chat-config.php)
 *
 * Backend for the super admin "Test Accounts" panel in admin-dashboard.html.
 * Creates working test visitor/merchant accounts (is_test_account: true),
 * writes seeded Review records on test merchants (by hand or JSON import),
 * lists test accounts, and deletes them together with their seeded reviews.
 *
 * REUSE (Rule 7): auth is chat-config.php's chatRequireAdmin() and every
 * response goes out through chatRespond() - same as every other admin
 * endpoint in this folder. Nothing is re-implemented here.
 *
 * STORAGE: flat JSON inside test-accounts-data/. That folder is inside the
 * public /admin/ webroot and holds password hashes, so it gets the same
 * auto-written ".htaccess: Deny from all" guard chat-config.php gives
 * chat-uploads-temp/. All reads/writes happen under an exclusive flock so two
 * requests can never lose each other's write.
 *
 * ---- ASSUMPTIONS THAT NEED CEO CONFIRMATION (see completion file) ----
 * 1. No account-record schema/store exists in any document supplied for this
 *    task. The record below is built only from fields the task doc itself
 *    names. If the real account store is a different table/file, only the
 *    four e5*Accounts*/e5*Reviews* storage functions need to change.
 * 2. The Review record contract has no field for a reviewer's display name,
 *    but this task's spec requires one. Seeded reviews therefore carry ONE
 *    extra optional field, reviewer_display_name (reviewer_id stays null).
 *    Flagged as a contract deviation for Task C6 to reconcile.
 *
 * ACCOUNT RECORD
 *   account_id          "ACCT-" + 8 hex chars, unique
 *   account_type        "visitor" | "merchant"
 *   username            unique, auto-generated
 *   password_hash       password_hash(PASSWORD_DEFAULT); plaintext is returned
 *                       once by action=create and never stored
 *   country             US | CA | GB | AU
 *   is_test_account     true (SHARED CONTRACT field owned by this task)
 *   verification_status "verified" for test merchants, null for visitors
 *   created_at          ISO 8601
 *
 * REVIEW RECORD (SHARED CONTRACT, owned by C6) - fields written here
 *   review_id, merchant_id, reviewer_id (null), listing_id, thumb, review_text,
 *   created_at, merchant_reply, merchant_reply_at, visibility, is_seeded (true)
 *   + reviewer_display_name (flagged extra, see assumption 2)
 *
 * JSON IMPORT FORMAT (action=importReviews): an array of objects, max 200.
 *   thumb                   required  "up" | "down"
 *   reviewer_display_name   required  1-100 chars
 *   review_text             optional  empty, or 10-1000 chars (same rule as C6)
 *   created_at              optional  any date/time strtotime() can read
 *   listing_id              optional  string
 *   merchant_reply          optional  string (lets the reply UI be tested)
 *   merchant_reply_at       optional  date/time, defaults to created_at
 *   visibility              optional  "visible" (default) | "hidden"
 *   merchant_id/is_seeded/review_id in a row are ignored: the merchant is the
 *   account chosen in the panel and is_seeded is always true.
 *
 * Actions: list | create | delete | seedReview | importReviews
 */

require_once __DIR__ . '/chat-config.php';   // shared auth + chatRespond()
chatRequireAdmin();                          // 401 + exit for anyone without the admin token

// ---------------------------------------------------------------- constants
define('E5_DATA_DIR', __DIR__ . '/test-accounts-data/');
define('E5_ACCOUNTS_FILE', E5_DATA_DIR . 'accounts.json');
define('E5_REVIEWS_FILE', E5_DATA_DIR . 'seeded-reviews.json');
const E5_COUNTRIES = ['US', 'CA', 'GB', 'AU'];   // same four markets as A1's currency_code enum
const E5_MAX_IMPORT_ROWS = 200;

// ------------------------------------------------------------ storage layer
// Creates the data folder and its deny-all guard on first use.
function e5EnsureDataDir() {
    if (!is_dir(E5_DATA_DIR)) { mkdir(E5_DATA_DIR, 0755, true); }
    $guard = E5_DATA_DIR . '.htaccess';
    if (!file_exists($guard)) { file_put_contents($guard, "Deny from all\n"); }
}

// Read-modify-write one JSON file under an exclusive lock.
// $mutate receives the decoded array and returns [newArray, result].
function e5Locked($file, $mutate) {
    e5EnsureDataDir();
    $fh = fopen($file, 'c+');
    if (!$fh) { chatRespond(['success' => false, 'error' => 'Storage unavailable'], 500); }
    flock($fh, LOCK_EX);
    $raw = stream_get_contents($fh);
    $data = $raw === '' ? [] : json_decode($raw, true);
    if (!is_array($data)) { $data = []; }
    [$new, $result] = $mutate($data);
    if ($new !== null) {
        ftruncate($fh, 0);
        rewind($fh);
        fwrite($fh, json_encode(array_values($new), JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
        fflush($fh);
    }
    flock($fh, LOCK_UN);
    fclose($fh);
    return $result;
}

// Read-only snapshot of a JSON file (shared lock).
function e5Read($file) {
    e5EnsureDataDir();
    if (!file_exists($file)) { return []; }
    $fh = fopen($file, 'r');
    flock($fh, LOCK_SH);
    $raw = stream_get_contents($fh);
    flock($fh, LOCK_UN);
    fclose($fh);
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

// ----------------------------------------------------------------- helpers
// Random credentials. Username is checked against existing accounts by the caller.
function e5Credentials($type) {
    $username = ($type === 'merchant' ? 'testmerchant_' : 'testvisitor_') . bin2hex(random_bytes(3));
    $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'; // no look-alike characters
    $password = '';
    for ($i = 0; $i < 12; $i++) { $password .= $alphabet[random_int(0, strlen($alphabet) - 1)]; }
    return [$username, $password];
}

// Normalises a date/time string to ISO 8601 UTC, or null when unreadable.
function e5Date($value) {
    $value = trim((string)$value);
    if ($value === '') { return gmdate('c'); }
    $ts = strtotime($value);
    return $ts === false ? null : gmdate('c', $ts);
}

// Returns the test-merchant account with this id, or null.
function e5FindTestMerchant($accountId) {
    foreach (e5Read(E5_ACCOUNTS_FILE) as $a) {
        if ($a['account_id'] === $accountId && $a['account_type'] === 'merchant' && !empty($a['is_test_account'])) { return $a; }
    }
    return null;
}

// Builds one validated Review record from loose input, or returns an error string.
function e5BuildReview($merchantId, $in) {
    $thumb = $in['thumb'] ?? '';
    if (!in_array($thumb, ['up', 'down'], true)) { return 'thumb must be "up" or "down"'; }
    $name = trim((string)($in['reviewer_display_name'] ?? ''));
    if ($name === '' || mb_strlen($name) > 100) { return 'reviewer_display_name is required (max 100 characters)'; }
    $text = trim((string)($in['review_text'] ?? ''));
    if ($text !== '' && (mb_strlen($text) < 10 || mb_strlen($text) > 1000)) { return 'review_text must be empty or 10-1000 characters'; }
    $created = e5Date($in['created_at'] ?? '');
    if ($created === null) { return 'created_at is not a readable date'; }
    $visibility = $in['visibility'] ?? 'visible';
    if (!in_array($visibility, ['visible', 'hidden'], true)) { return 'visibility must be "visible" or "hidden"'; }
    $reply = trim((string)($in['merchant_reply'] ?? ''));
    $replyAt = null;
    if ($reply !== '') {
        $replyAt = e5Date($in['merchant_reply_at'] ?? $created);
        if ($replyAt === null) { return 'merchant_reply_at is not a readable date'; }
    }
    return [
        'review_id' => 'REV-' . strtoupper(bin2hex(random_bytes(4))),
        'merchant_id' => $merchantId,
        'reviewer_id' => null,                       // no real reviewer account behind a seeded review
        'reviewer_display_name' => $name,            // flagged extra field (assumption 2)
        'listing_id' => isset($in['listing_id']) && $in['listing_id'] !== '' ? (string)$in['listing_id'] : null,
        'thumb' => $thumb,
        'review_text' => $text,
        'created_at' => $created,
        'merchant_reply' => $reply !== '' ? $reply : null,
        'merchant_reply_at' => $replyAt,
        'visibility' => $visibility,
        'is_seeded' => true,                         // the contract flag this task owns
    ];
}

// Appends already-validated reviews to the seeded-reviews store.
function e5AppendReviews($reviews) {
    e5Locked(E5_REVIEWS_FILE, function ($all) use ($reviews) { return [array_merge($all, $reviews), null]; });
}

// ----------------------------------------------------------------- dispatch
$action = $_POST['action'] ?? $_GET['action'] ?? '';

switch ($action) {

    // Every test account, newest first, never including password_hash.
    case 'list':
        $accounts = e5Read(E5_ACCOUNTS_FILE);
        $counts = [];
        foreach (e5Read(E5_REVIEWS_FILE) as $r) { $counts[$r['merchant_id']] = ($counts[$r['merchant_id']] ?? 0) + 1; }
        usort($accounts, function ($a, $b) { return strcmp($b['created_at'], $a['created_at']); });
        foreach ($accounts as &$a) {
            unset($a['password_hash']);
            $a['seeded_review_count'] = $counts[$a['account_id']] ?? 0;
        }
        unset($a);
        chatRespond(['success' => true, 'accounts' => $accounts]);
        break;

    // Creates the account; the plaintext password is in this response only.
    case 'create':
        $type = $_POST['account_type'] ?? '';
        $country = $_POST['country'] ?? '';
        if (!in_array($type, ['visitor', 'merchant'], true)) { chatRespond(['success' => false, 'error' => 'account_type must be visitor or merchant'], 400); }
        if (!in_array($country, E5_COUNTRIES, true)) { chatRespond(['success' => false, 'error' => 'country must be one of ' . implode(', ', E5_COUNTRIES)], 400); }
        $out = e5Locked(E5_ACCOUNTS_FILE, function ($accounts) use ($type, $country) {
            // Regenerate until both username and account_id are unused (checked inside the lock).
            $taken = array_merge(array_column($accounts, 'username'), array_column($accounts, 'account_id'));
            do {
                [$username, $password] = e5Credentials($type);
                $id = 'ACCT-' . strtoupper(bin2hex(random_bytes(4)));
            } while (in_array($username, $taken, true) || in_array($id, $taken, true));
            $record = [
                'account_id' => $id,
                'account_type' => $type,
                'username' => $username,
                'password_hash' => password_hash($password, PASSWORD_DEFAULT),
                'country' => $country,
                'is_test_account' => true,
                'verification_status' => $type === 'merchant' ? 'verified' : null,
                'created_at' => gmdate('c'),
            ];
            $accounts[] = $record;
            return [$accounts, ['record' => $record, 'password' => $password]];
        });
        unset($out['record']['password_hash']);
        chatRespond(['success' => true, 'account' => $out['record'], 'username' => $out['record']['username'], 'password' => $out['password']]);
        break;

    // Deletes the account and every seeded review written on it.
    case 'delete':
        $id = preg_replace('/[^A-Za-z0-9\-]/', '', $_POST['account_id'] ?? '');
        $found = e5Locked(E5_ACCOUNTS_FILE, function ($accounts) use ($id) {
            $keep = array_filter($accounts, function ($a) use ($id) { return $a['account_id'] !== $id; });
            return count($keep) === count($accounts) ? [null, false] : [$keep, true];
        });
        if (!$found) { chatRespond(['success' => false, 'error' => 'Test account not found'], 404); }
        e5Locked(E5_REVIEWS_FILE, function ($all) use ($id) {
            return [array_filter($all, function ($r) use ($id) { return !($r['merchant_id'] === $id && !empty($r['is_seeded'])); }), null];
        });
        chatRespond(['success' => true]);
        break;

    // One hand-entered review on a test merchant.
    case 'seedReview':
        $merchantId = preg_replace('/[^A-Za-z0-9\-]/', '', $_POST['merchant_id'] ?? '');
        if (!e5FindTestMerchant($merchantId)) { chatRespond(['success' => false, 'error' => 'Reviews can only be seeded on a test merchant account'], 400); }
        $review = e5BuildReview($merchantId, [
            'thumb' => $_POST['thumb'] ?? '',
            'reviewer_display_name' => $_POST['reviewer_name'] ?? '',
            'review_text' => $_POST['review_text'] ?? '',
            'created_at' => $_POST['date'] ?? '',
        ]);
        if (is_string($review)) { chatRespond(['success' => false, 'error' => $review], 400); }
        e5AppendReviews([$review]);
        chatRespond(['success' => true, 'review' => $review]);
        break;

    // Bulk import; rows that fail validation are reported, valid rows still import.
    case 'importReviews':
        $merchantId = preg_replace('/[^A-Za-z0-9\-]/', '', $_POST['merchant_id'] ?? '');
        if (!e5FindTestMerchant($merchantId)) { chatRespond(['success' => false, 'error' => 'Reviews can only be imported onto a test merchant account'], 400); }
        $rows = json_decode($_POST['reviews_json'] ?? '', true);
        if (!is_array($rows) || $rows === [] || array_keys($rows) !== range(0, count($rows) - 1)) {
            chatRespond(['success' => false, 'error' => 'reviews_json must be a non-empty JSON array of objects'], 400);
        }
        if (count($rows) > E5_MAX_IMPORT_ROWS) { chatRespond(['success' => false, 'error' => 'Maximum ' . E5_MAX_IMPORT_ROWS . ' reviews per import'], 400); }
        $good = [];
        $errors = [];
        foreach ($rows as $i => $row) {
            $built = is_array($row) ? e5BuildReview($merchantId, $row) : 'row is not an object';
            if (is_string($built)) { $errors[] = 'Row ' . ($i + 1) . ': ' . $built; } else { $good[] = $built; }
        }
        if ($good) { e5AppendReviews($good); }
        chatRespond(['success' => true, 'imported' => count($good), 'skipped' => count($errors), 'errors' => array_slice($errors, 0, 20)]);
        break;

    default:
        chatRespond(['success' => false, 'error' => 'Unknown action'], 400);
}
