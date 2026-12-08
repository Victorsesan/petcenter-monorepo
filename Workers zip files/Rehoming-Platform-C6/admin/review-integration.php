<?php
/**
 * review-integration.php  (TASK C6)
 *
 * THE ONLY FILE IN TASK C6 THAT TOUCHES OTHER TASKS' DATA.
 * Every dependency on a system C6 does not own is isolated in the three functions below, each
 * written as a STUB against a published contract. When the owning task's completion file exists,
 * reconciliation is a swap of the function bodies in THIS file only - review-api.php and
 * review-admin.php never need to change.
 *
 *   rv_current_account()            who is logged in right now
 *                                   -> stub of the platform's account/session system (signup/login are
 *                                      built separately by the CEO and are out of scope for every task)
 *   rv_get_account($id)             read one account record (merchant or visitor), incl. is_test_account
 *                                   -> stub of Task E5's account record store (E5 owns is_test_account)
 *   rv_thread_exists($visitor, $m)  has this visitor exchanged messages with this merchant
 *                                   -> stub of Task C5's merchant-visitor messaging thread store
 *
 * Contracts built against (SHARED CONTRACTS in the task document):
 *   - Review record            (owned by C6, defined in review-api.php)
 *   - Account is_test_account  (owned by E5)
 */

// TASK-C6 START ------------------------------------------------------------------------------------

/**
 * STUB 1 - current logged-in account.
 * Expected shape (document this to whoever owns the real session):
 *   $_SESSION['pc_account'] = ['account_id' => string, 'account_type' => 'visitor'|'merchant', 'username' => string]
 * Returns that array, or null when nobody is logged in.
 */
function rv_current_account() {
    // Start the session only if nobody else has (the platform's real session may already be active).
    if (session_status() === PHP_SESSION_NONE) {
        @session_start();
    }
    $a = $_SESSION['pc_account'] ?? null;
    // A usable account needs an id and a recognised type; anything else is treated as logged out.
    if (!is_array($a) || empty($a['account_id']) || !in_array($a['account_type'] ?? '', ['visitor', 'merchant'], true)) {
        return null;
    }
    return $a;
}

/**
 * STUB 2 - read one account record by id.
 * Expected store (stub): /admin/accounts/accounts.json  =>  {"accounts": [ {account record}, ... ]}
 * Fields C6 reads from a record:
 *   account_id, account_type, username, display_name (optional), is_test_account (bool, Task E5 contract)
 * Returns the record array, or null if no such account.
 */
function rv_get_account($accountId) {
    $file = __DIR__ . '/accounts/accounts.json';
    if (!is_file($file)) {
        return null;
    }
    $data = json_decode((string)file_get_contents($file), true);
    if (!is_array($data) || !isset($data['accounts']) || !is_array($data['accounts'])) {
        return null;
    }
    foreach ($data['accounts'] as $acc) {
        if (isset($acc['account_id']) && (string)$acc['account_id'] === (string)$accountId) {
            return $acc;
        }
    }
    return null;
}

/**
 * STUB 3 - does an enquiry thread exist between this visitor and this merchant?
 * Expected store (stub): /admin/merchant-chat/threads.json  =>  {"threads": [ {"thread_id":..,"merchant_id":..,"visitor_id":..}, ... ]}
 * Task C5 builds the real merchant-visitor messaging system; when its completion file exists, replace
 * this body with a call to C5's thread lookup. The eligibility RULE (a thread must exist) stays the same.
 */
function rv_thread_exists($visitorId, $merchantId) {
    $file = __DIR__ . '/merchant-chat/threads.json';
    if (!is_file($file)) {
        return false; // no thread store yet means nobody is eligible - the safe default
    }
    $data = json_decode((string)file_get_contents($file), true);
    if (!is_array($data) || !isset($data['threads']) || !is_array($data['threads'])) {
        return false;
    }
    foreach ($data['threads'] as $t) {
        if ((string)($t['visitor_id'] ?? '') === (string)$visitorId && (string)($t['merchant_id'] ?? '') === (string)$merchantId) {
            return true;
        }
    }
    return false;
}

/**
 * Public-safe display name for an account: "First L." when a full name exists, otherwise the username,
 * otherwise a generic label. The Review record contract has no name field (see completion file note),
 * so the name is always derived from reviewer_id at read time, never stored on the review.
 */
function rv_display_name($account) {
    if (!is_array($account)) {
        return 'Pet Center visitor';
    }
    $name = trim((string)($account['display_name'] ?? ''));
    if ($name === '') {
        $name = trim((string)($account['username'] ?? ''));
    }
    if ($name === '') {
        return 'Pet Center visitor';
    }
    $parts = preg_split('/\s+/', $name);
    if (count($parts) > 1) {
        // "Jane Smith" -> "Jane S."
        return $parts[0] . ' ' . strtoupper(mb_substr(end($parts), 0, 1)) . '.';
    }
    return $name;
}

// TASK-C6 END --------------------------------------------------------------------------------------
