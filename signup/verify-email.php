<?php
require_once __DIR__ . '/../admin/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * Rehoming Platform — Account System — Email Verification Link Handler
 *
 * The link sent by signup-submit.php (and by the "resend" action on
 * signin/index.html) lands here: /signup/verify-email.php?token=...&email=...
 * On success, marks the account verified, logs it in, and sends the
 * browser on to its real destination via accountPostLoginRedirect() --
 * the visitor account area, Task B1's verify flow for a merchant, or the
 * merchant dashboard if somehow already verified.
 *
 * A flat .php endpoint rather than a folder+index.html page: like
 * verify-submit.php and the other transactional PHP endpoints already on
 * this site, this is a one-time link target, not a page anyone navigates
 * to directly or links to from a nav menu.
 */

error_reporting(E_ALL);
require_once __DIR__ . '/../signin/account-config.php';

$token = $_GET['token'] ?? '';
$email = $_GET['email'] ?? '';

function verifyEmailFail($message) {
    http_response_code(400);
    header('Content-Type: text/html; charset=utf-8');
    echo '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><title>Verification — Pet Center</title>'
        . '<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@700&family=Sora:wght@400;600&display=swap" rel="stylesheet">'
        . '<style>body{font-family:Sora,sans-serif;background:#f9f7f4;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;}'
        . '.card{background:#fff;border-radius:16px;padding:40px;max-width:440px;text-align:center;box-shadow:0 8px 48px rgba(16,33,75,0.1);}'
        . 'h1{font-family:"Cormorant Garamond",serif;color:#10214b;font-size:26px;margin:0 0 12px;}'
        . 'p{color:#7a6d5f;font-size:14px;line-height:1.7;margin:0 0 20px;}'
        . 'a{color:#10214b;font-weight:600;text-decoration:none;}</style></head><body>'
        . '<div class="card"><h1>Verification link problem</h1><p>' . htmlspecialchars($message) . '</p>'
        . '<a href="/signin/">&larr; Back to Sign In</a></div></body></html>';
    exit;
}

if ($token === '' || $email === '') {
    verifyEmailFail('This verification link is missing some information. Please use the link from your email, or sign in to request a new one.');
}

$db = chatDb();
$stmt = $db->prepare("SELECT id, account_type, username, email, country, verification_status, verification_token, email_verified FROM rehoming_accounts WHERE email = ?");
$stmt->execute([$email]);
$account = $stmt->fetch();

if (!$account) {
    verifyEmailFail('We could not find an account for this email address.');
}

if ((int)$account['email_verified'] === 1) {
    // Already verified (e.g. link clicked twice) -- not an error, just
    // continue them on to wherever they belong rather than showing a dead end.
    accountLogIn($account['id'], $account['account_type'], false);
    $account['email_verified'] = 1;
    header('Location: ' . accountPostLoginRedirect($account));
    exit;
}

if (!hash_equals((string)$account['verification_token'], $token)) {
    verifyEmailFail('This verification link is invalid or has already been used. Please sign in to request a new one.');
}

$update = $db->prepare("UPDATE rehoming_accounts SET email_verified = 1, verification_token = NULL WHERE id = ?");
$update->execute([$account['id']]);

accountLogIn($account['id'], $account['account_type'], false);
$account['email_verified'] = 1;

$destination = accountPostLoginRedirect($account);
$destination .= (strpos($destination, '?') !== false ? '&' : '?') . 'just_verified=1';
header('Location: ' . $destination);
exit;
