<?php
require_once __DIR__ . '/../admin/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * Rehoming Platform — Account System — Forgot Password: Request Reset Link
 *
 * JSON POST: { email, csrf_token }. Always returns the same generic
 * message (doesn't reveal whether the email is registered). Stores only a
 * SHA-256 hash of the reset token in rehoming_password_resets, same
 * pattern as the remember-me cookie in account-config.php -- a stolen DB
 * row alone can't be replayed as a working reset link.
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
$generic = ['success' => true, 'message' => 'If that email has an account, a reset link has been sent.'];

if ($email === '' || !chatValidEmail($email)) {
    accountRespond($generic);
}

if (!accountCheckRateLimit('forgot-pw:' . strtolower($email), 5, 900) || !accountCheckRateLimit('forgot-pw-ip:' . accountClientIp(), 15, 900)) {
    accountRespond($generic);
}

$stmt = chatDb()->prepare("SELECT id, first_name, email FROM rehoming_accounts WHERE email = ?");
$stmt->execute([$email]);
$account = $stmt->fetch();

if ($account) {
    $token = accountGenerateToken();
    $tokenHash = hash('sha256', $token);

    $insert = chatDb()->prepare("INSERT INTO rehoming_password_resets (account_id, token_hash, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 1 HOUR))");
    $insert->execute([$account['id'], $tokenHash]);

    $resetUrl = (isset($_SERVER['HTTPS']) ? 'https://' : 'http://') . $_SERVER['HTTP_HOST']
        . '/signin/reset-password.php?token=' . $token . '&email=' . rawurlencode($account['email']);

    accountSendEmail(
        $account['email'],
        $account['first_name'],
        'Reset your Pet Center password',
        accountEmailWrapper(
            'Reset Your Password',
            'Hi ' . htmlspecialchars($account['first_name']) . ',<br><br>We received a request to reset your password. This link expires in 1 hour. If you didn\'t request this, you can safely ignore this email.',
            $resetUrl,
            'Reset Password'
        )
    );
}

accountRespond($generic);
