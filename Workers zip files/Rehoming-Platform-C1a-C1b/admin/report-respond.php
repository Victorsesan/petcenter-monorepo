<?php
/* =============================================================================
   TASK-C1b — report-respond-v1.php  (deploy as /admin/report-respond.php)
   Public endpoint behind the merchant response page. NEW FILE.
   The 32-hex context_token in the emailed link IS the credential (128 bits of randomness).
     GET  ?token=...                      -> { success, valid, target_label, category_label, created_at, already_responded }
     POST JSON { token, text }            -> { success }
   Never exposes the reporter, the report description, or any other record.
   A response is additional context only: it changes merchant_context and nothing else —
   status, holds, and admin actions are untouched (it neither pauses nor blocks enforcement).
   ============================================================================= */
require_once __DIR__ . '/reports-lib.php';

$method = $_SERVER['REQUEST_METHOD'] ?? '';

if ($method === 'GET') {
    $r = pc_report_by_token($_GET['token'] ?? '');
    if (!$r || ($r['report_type'] ?? '') !== 'platform') pc_json(404, ['success' => false, 'error' => 'invalid']);
    if (pc_report_token_expired($r)) pc_json(410, ['success' => false, 'error' => 'expired']);
    pc_json(200, [
        'success' => true,
        'target_label'   => pc_target_label($r['target_type'], $r['target_id']),
        'target_type'    => $r['target_type'],
        'category_label' => PC_REPORT_CATEGORIES[$r['category']] ?? $r['category'],
        'created_at'     => $r['created_at'],
        'already_responded' => $r['merchant_context'] !== null,
    ]);
}

if ($method === 'POST') {
    $in = json_decode((string)file_get_contents('php://input'), true);
    if (!is_array($in)) pc_json(400, ['success' => false, 'error' => 'bad_json']);
    $r = pc_report_by_token($in['token'] ?? '');
    if (!$r || ($r['report_type'] ?? '') !== 'platform') pc_json(404, ['success' => false, 'error' => 'invalid']);
    if (pc_report_token_expired($r)) pc_json(410, ['success' => false, 'error' => 'expired']);
    if ($r['merchant_context'] !== null) pc_json(409, ['success' => false, 'error' => 'already_responded']);

    $text = trim((string)($in['text'] ?? ''));
    $len = function_exists('mb_strlen') ? mb_strlen($text) : strlen($text);
    if ($len < 1 || $len > 2000) pc_json(400, ['success' => false, 'error' => 'text']);

    $r['merchant_context'] = $text;          // shown to the admin in the Reports queue
    if (!pc_report_write($r)) pc_json(500, ['success' => false, 'error' => 'write_failed']);
    pc_json(200, ['success' => true]);
}

pc_json(405, ['success' => false, 'error' => 'method']);
