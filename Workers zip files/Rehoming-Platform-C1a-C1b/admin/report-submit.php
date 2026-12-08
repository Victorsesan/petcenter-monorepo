<?php
/* =============================================================================
   TASK-C1a — report-submit-v1.php  (deploy as /admin/report-submit.php)
   Public POST endpoint the Report modal calls. NEW FILE — no existing code to merge.
   Writes ONE Report record (source: user_report). Requires a signed-in account.
   Body (JSON): report_type (platform|welfare), target_type (listing|merchant),
                target_id, category, description, [country, region] (welfare only)
   Response: { success: true } — never returns the record, token, or merchant data.
   ============================================================================= */
require_once __DIR__ . '/reports-lib.php';

header('X-Content-Type-Options: nosniff');
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') pc_json(405, ['success' => false, 'error' => 'method']);

/* 1) Access gate, enforced server-side too: the modal only opens for logged-in visitors,
      but the endpoint must not trust the client. */
$acct = pc_current_account();
if (!$acct) pc_json(401, ['success' => false, 'error' => 'auth']);

/* 2) Parse + validate the payload (whitelists only — nothing client-supplied is stored raw). */
$in = json_decode((string)file_get_contents('php://input'), true);
if (!is_array($in)) pc_json(400, ['success' => false, 'error' => 'bad_json']);

$reportType = $in['report_type'] ?? '';
$targetType = $in['target_type'] ?? '';
$targetId   = (string)($in['target_id'] ?? '');
if (!in_array($reportType, ['platform', 'welfare'], true))  pc_json(400, ['success' => false, 'error' => 'report_type']);
if (!in_array($targetType, ['listing', 'merchant'], true))  pc_json(400, ['success' => false, 'error' => 'target_type']);
if (!preg_match('/^[A-Za-z0-9_-]{1,64}$/', $targetId))      pc_json(400, ['success' => false, 'error' => 'target_id']);

if ($reportType === 'platform') {
    $category = (string)($in['category'] ?? '');
    if (!isset(PC_REPORT_CATEGORIES[$category])) pc_json(400, ['success' => false, 'error' => 'category']);
    $description = trim((string)($in['description'] ?? ''));
    $len = function_exists('mb_strlen') ? mb_strlen($description) : strlen($description);
    if ($len < 20 || $len > 2000) pc_json(400, ['success' => false, 'error' => 'description']);   // min 20 chars per task doc
} else {
    // Welfare: no form, so the text is composed here from whitelisted values only.
    $category = 'welfare_concern';
    $country = in_array($in['country'] ?? '', ['US', 'CA', 'GB', 'AU'], true) ? $in['country'] : 'unknown';
    $region  = preg_match('/^[A-Z]{2,5}$/', (string)($in['region'] ?? '')) ? $in['region'] : '';
    $description = 'Animal welfare concern; hotline shown for country ' . $country . ($region ? ' / ' . $region : '') . '.';
}

/* 3) Light abuse guard: max 10 reports per account per hour. */
$since = gmdate('c', time() - 3600);
$recent = 0;
foreach (pc_report_list() as $r) {
    if (($r['reporter_id'] ?? null) === $acct['id'] && ($r['created_at'] ?? '') >= $since) $recent++;
}
if ($recent >= 10) pc_json(429, ['success' => false, 'error' => 'rate_limited']);

/* 4) is_test_account (SHARED CONTRACTS, owned by Task E5): if the TARGET merchant is a test
      account the visitor sees the normal success message but NOTHING is written, and nothing
      is emailed or queued. Checked server-side against the account record, never the client. */
$merchantId = pc_target_merchant_id($targetType, $targetId);
$merchant   = $merchantId ? pc_merchant_record($merchantId) : null;
if ($merchant && !empty($merchant['is_test_account'])) pc_json(200, ['success' => true]);

/* 5) Write the Report record (contract fields only). */
$rec = pc_report_create([
    'source'        => 'user_report',
    'report_type'   => $reportType,
    'target_type'   => $targetType,
    'target_id'     => $targetId,
    'category'      => $category,
    'description'   => $description,
    'reporter_id'   => $acct['id'],
    'holds_listing' => false,            // only C2's posting-velocity system flags hold a listing
]);
if (!$rec) pc_json(500, ['success' => false, 'error' => 'write_failed']);

/* 6) Merchant notification (C1b) — platform reports only; welfare records are record-only
      and never notify anyone. Failure is logged, never surfaced to the reporter. */
if ($reportType === 'platform') pc_report_notify_merchant($rec);

pc_json(200, ['success' => true]);
