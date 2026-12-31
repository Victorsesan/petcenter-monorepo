<?php
require_once __DIR__ . '/../admin/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * Rehoming Platform — Account System — Login Endpoint
 *
 * JSON POST: { email, password, remember_me, csrf_token }. On success,
 * starts the real session (replacing every stub this project's other
 * tasks were left waiting on -- see account-config.php's header) and
 * returns { success: true, redirect } via accountPostLoginRedirect(),
 * which is the single place that decides where a visitor vs. a merchant
 * (verified or not) actually lands.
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
$password = $input['password'] ?? '';
$rememberMe = !empty($input['remember_me']);

if ($email === '' || $password === '') {
    $fieldErrors = [];
    if ($email === '') $fieldErrors['email'] = 'Email is required.';
    if ($password === '') $fieldErrors['password'] = 'Password is required.';
    accountRespond(['success' => false, 'errors' => $fieldErrors], 422);
}

// Rate-limit per IP AND per email, so one attacker can't brute-force a
// single account from many IPs, and one noisy IP can't lock out every
// other account's legitimate attempts.
if (!accountCheckRateLimit('login-ip:' . accountClientIp(), 20, 600)
    || !accountCheckRateLimit('login-email:' . strtolower($email), 8, 600)) {
    accountRespond(['success' => false, 'error' => 'Too many login attempts. Please wait a few minutes and try again.'], 429);
}

$stmt = chatDb()->prepare("SELECT id, account_type, username, email, country, password_hash, email_verified, verification_status FROM rehoming_accounts WHERE email = ?");
$stmt->execute([$email]);
$account = $stmt->fetch();

// Same generic message whether the email doesn't exist or the password is
// wrong -- never reveal which one it was (standard practice; confirming a
// registered email exists is itself a minor information leak).
if (!$account || !password_verify($password, $account['password_hash'])) {
    accountRespond(['success' => false, 'error' => 'Incorrect email or password.'], 401);
}

accountLogIn($account['id'], $account['account_type'], $rememberMe);

accountRespond([
    'success' => true,
    'redirect' => accountPostLoginRedirect($account),
]);
