<?php
require_once __DIR__ . '/../admin/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * Rehoming Platform — Account System — Signup Endpoint
 *
 * Handles the Create Account form in signup/index.html. multipart/form-data
 * (not JSON) because of the profile image file field. Returns JSON.
 *
 * Flow: validate -> check username/email uniqueness -> hash password ->
 * store profile image (optional) -> insert account row (email_verified=0,
 * verification_status 'not_applicable' for visitors / 'not_submitted' for
 * merchants) -> generate + email a verification link -> log the new
 * account in immediately (so a merchant who closes the "check your email"
 * screen and clicks a nav link is still recognized, and so verify/index.html
 * -- which needs username/country/email in its URL per Task B1's locked
 * entry contract -- can be reached via the normal post-login redirect
 * without making email verification a precondition for merchants to START
 * their identity verification; it IS required before the merchant
 * dashboard, enforced in accountPostLoginRedirect()).
 */

error_reporting(E_ALL);
require_once __DIR__ . '/../signin/account-config.php';

header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    accountRespond(['success' => false, 'error' => 'Invalid request method.'], 405);
}

if (!accountCsrfCheck($_POST['csrf_token'] ?? '')) {
    accountRespond(['success' => false, 'error' => 'Your session expired — please reload the page and try again.'], 419);
}

if (!accountCheckRateLimit('signup:' . accountClientIp(), 10, 600)) {
    accountRespond(['success' => false, 'error' => 'Too many signup attempts. Please try again in a few minutes.'], 429);
}

// ---- Collect + trim ----
$accountType   = trim($_POST['account_type'] ?? '');
$firstName     = trim($_POST['first_name'] ?? '');
$lastName      = trim($_POST['last_name'] ?? '');
$username      = trim($_POST['username'] ?? '');
$email         = trim($_POST['email'] ?? '');
$mobileNumber  = trim($_POST['mobile_number'] ?? '');
$country       = trim($_POST['country'] ?? '');
$gender        = trim($_POST['gender'] ?? '');
$dob           = trim($_POST['date_of_birth'] ?? '');
$password      = $_POST['password'] ?? '';
$confirmPassword = $_POST['confirm_password'] ?? '';
$agreedTerms   = !empty($_POST['agree_terms']);

// ---- Validate ----
$errors = [];

if (!in_array($accountType, ACCOUNT_TYPES, true)) {
    $errors['account_type'] = 'Please choose an account role.';
}
if ($firstName === '') $errors['first_name'] = 'First name is required.';
if ($lastName === '')  $errors['last_name']  = 'Last name is required.';
if (!accountValidUsername($username)) {
    $errors['username'] = 'Username must be 3-30 characters (letters, numbers, underscore, period only).';
}
if (!chatValidEmail($email)) {
    $errors['email'] = 'Please enter a valid email address.';
}
if ($mobileNumber === '') $errors['mobile_number'] = 'Mobile number is required.';
if ($gender === '') $errors['gender'] = 'Please select a gender.';
if ($dob === '' || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $dob)) {
    $errors['date_of_birth'] = 'Please enter a valid date of birth.';
} else {
    $age = (int)((strtotime('today') - strtotime($dob)) / 31556952);
    if ($age < 13) $errors['date_of_birth'] = 'You must be at least 13 years old to create an account.';
}
// Merchant accounts feed Task B1's verify flow, which requires a country
// in its locked entry-contract URL (?verify=true&username=&country=&email=) --
// visitors don't need one for anything built so far, so it's optional for them.
if ($accountType === 'merchant' && $country === '') {
    $errors['country'] = 'Country is required for a merchant account.';
}
if (!accountValidPassword($password)) {
    $errors['password'] = 'Password must be at least 8 characters and include a letter and a number.';
}
if ($password !== $confirmPassword) {
    $errors['confirm_password'] = 'Passwords do not match.';
}
if (!$agreedTerms) {
    $errors['agree_terms'] = 'You must agree to the Terms & Conditions.';
}

if (!empty($errors)) {
    accountRespond(['success' => false, 'errors' => $errors], 422);
}

$db = chatDb();

// ---- Uniqueness ----
$stmt = $db->prepare("SELECT id FROM rehoming_accounts WHERE username = ? OR email = ?");
$stmt->execute([$username, $email]);
$existing = $stmt->fetch();
if ($existing) {
    accountRespond(['success' => false, 'errors' => ['email' => 'That username or email is already registered. Try signing in instead.']], 409);
}

// ---- Profile image (optional) ----
$profileImagePath = null;
if (!empty($_FILES['profile_image']) && $_FILES['profile_image']['error'] !== UPLOAD_ERR_NO_FILE) {
    $file = $_FILES['profile_image'];
    if ($file['error'] !== UPLOAD_ERR_OK) {
        accountRespond(['success' => false, 'errors' => ['profile_image' => 'Profile image failed to upload.']], 422);
    }
    if ($file['size'] > ACCOUNT_UPLOAD_MAX_SIZE_MB * 1024 * 1024) {
        accountRespond(['success' => false, 'errors' => ['profile_image' => 'Profile image must be under ' . ACCOUNT_UPLOAD_MAX_SIZE_MB . 'MB.']], 422);
    }
    $finfo = finfo_open(FILEINFO_MIME_TYPE);
    $mime = finfo_file($finfo, $file['tmp_name']);
    finfo_close($finfo);
    if (!in_array($mime, ACCOUNT_UPLOAD_ALLOWED_TYPES, true)) {
        accountRespond(['success' => false, 'errors' => ['profile_image' => 'Profile image must be a JPG or PNG.']], 422);
    }
    $ext = $mime === 'image/png' ? 'png' : 'jpg';
    $filename = 'profile-' . bin2hex(random_bytes(12)) . '.' . $ext;
    if (!move_uploaded_file($file['tmp_name'], ACCOUNT_PROFILE_IMAGE_DIR . $filename)) {
        accountRespond(['success' => false, 'errors' => ['profile_image' => 'Could not save profile image.']], 500);
    }
    $profileImagePath = ACCOUNT_PROFILE_IMAGE_URL_BASE . $filename;
}

// ---- Create account ----
$passwordHash = password_hash($password, PASSWORD_DEFAULT);
$verificationToken = accountGenerateToken();
$verificationStatus = $accountType === 'merchant' ? 'not_submitted' : 'not_applicable';

$stmt = $db->prepare("
    INSERT INTO rehoming_accounts
        (account_type, first_name, last_name, username, email, mobile_number, country, gender, date_of_birth,
         password_hash, profile_image, email_verified, verification_token, verification_token_sent_at, verification_status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, NOW(), ?)
");
$stmt->execute([
    $accountType, $firstName, $lastName, $username, $email, $mobileNumber,
    $country !== '' ? $country : null, $gender, $dob,
    $passwordHash, $profileImagePath, $verificationToken, $verificationStatus,
]);
$accountId = (int)$db->lastInsertId();

// ---- Send verification email ----
$verifyUrl = (isset($_SERVER['HTTPS']) ? 'https://' : 'http://') . $_SERVER['HTTP_HOST']
    . '/signup/verify-email.php?token=' . $verificationToken . '&email=' . rawurlencode($email);

$emailResult = accountSendEmail(
    $email,
    $firstName,
    'Confirm your Pet Center account',
    accountEmailWrapper(
        'Welcome to Pet Center',
        'Hi ' . htmlspecialchars($firstName) . ',<br><br>Please confirm your email address to finish setting up your account.',
        $verifyUrl,
        'Confirm Email Address'
    )
);
if (!$emailResult['success']) {
    error_log('signup-submit: verification email failed for account ' . $accountId . ': ' . $emailResult['message']);
    // Don't fail the whole signup over a mail-send hiccup -- the account
    // was created successfully; surface a resend path instead of losing it.
}

// ---- Log the new account in right away ----
accountLogIn($accountId, $accountType, false);

$account = [
    'id' => $accountId,
    'account_type' => $accountType,
    'username' => $username,
    'email' => $email,
    'country' => $country,
    'verification_status' => $verificationStatus,
    'email_verified' => 0, // always 0 right at signup; accountPostLoginRedirect() sends this straight back to the "check your email" screen
];

accountRespond([
    'success' => true,
    'message' => $emailResult['success']
        ? 'Account created. Check your email to confirm your address.'
        : 'Account created, but the confirmation email could not be sent — you can request a new one from your account.',
    'redirect' => accountPostLoginRedirect($account),
]);
