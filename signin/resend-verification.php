<?php
require_once __DIR__ . '/../admin/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * Rehoming Platform — Account System — Resend Verification Email
 *
 * JSON POST: { email, csrf_token }. Always returns the same generic
 * success message regardless of whether the email matches an account or
 * is already verified, so this can't be used to probe which emails are
 * registered. Generates a fresh token (invalidating any older link still
 * sitting in an old email) rather than resending the original.
 */

error_reporting(E_ALL);
require_once __DIR__ . '/account-config.php';

header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    accountRespond(['success' => false, 'error' => 'Invalid request method.'], 405);
}

$input = accountJsonInput();

if (!accountCsrfCheck($input['csrf_token'] ?? '')) {
    accountRespond(['success' => false, 'error' => 'Your session expired — please reload the page and try again.'], 419);
}

$email = trim($input['email'] ?? '');
$generic = ['success' => true, 'message' => 'If that email has a pending account, a new confirmation link has been sent.'];

if ($email === '' || !chatValidEmail($email)) {
    accountRespond($generic);
}

if (!accountCheckRateLimit('resend-verify:' . strtolower($email), 5, 900)) {
    accountRespond($generic); // still generic -- don't reveal rate-limiting state to a prober either
}

$stmt = chatDb()->prepare("SELECT id, first_name, email_verified FROM rehoming_accounts WHERE email = ?");
$stmt->execute([$email]);
$account = $stmt->fetch();

if ($account && (int)$account['email_verified'] === 0) {
    $token = accountGenerateToken();
    $update = chatDb()->prepare("UPDATE rehoming_accounts SET verification_token = ?, verification_token_sent_at = NOW() WHERE id = ?");
    $update->execute([$token, $account['id']]);

    $verifyUrl = (isset($_SERVER['HTTPS']) ? 'https://' : 'http://') . $_SERVER['HTTP_HOST']
        . '/signup/verify-email.php?token=' . $token . '&email=' . rawurlencode($email);

    accountSendEmail(
        $email,
        $account['first_name'],
        'Confirm your Pet Center account',
        accountEmailWrapper(
            'Confirm your email',
            'Hi ' . htmlspecialchars($account['first_name']) . ',<br><br>Here is a new confirmation link for your Pet Center account.',
            $verifyUrl,
            'Confirm Email Address'
        )
    );
}

accountRespond($generic);
