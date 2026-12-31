<?php
require_once __DIR__ . '/../admin/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * Rehoming Platform — Account System — Reset Password Page
 *
 * A self-contained PHP page (not a folder+index.html "site page" -- this
 * is a one-time link target reached only from the forgot-password email,
 * like verify-submit.php and verify-email.php are elsewhere on this site)
 * that renders its own small form on GET and processes the new password
 * on POST, all in one file so the token in the URL never has to round-trip
 * through a separate static .html page first.
 */

error_reporting(E_ALL);
require_once __DIR__ . '/account-config.php';

$token = $_GET['token'] ?? ($_POST['token'] ?? '');
$email = $_GET['email'] ?? ($_POST['email'] ?? '');
$error = '';
$success = false;

function resetLookupValidToken($email, $token) {
    if ($token === '' || $email === '') return null;
    $stmt = chatDb()->prepare("
        SELECT pr.id AS reset_id, pr.token_hash, pr.expires_at, pr.used_at, a.id AS account_id
        FROM rehoming_password_resets pr
        JOIN rehoming_accounts a ON a.id = pr.account_id
        WHERE a.email = ?
        ORDER BY pr.id DESC LIMIT 1
    ");
    $stmt->execute([$email]);
    $row = $stmt->fetch();
    if (!$row) return null;
    if ($row['used_at'] !== null) return null;
    if (strtotime($row['expires_at']) < time()) return null;
    if (!hash_equals($row['token_hash'], hash('sha256', $token))) return null;
    return $row;
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!accountCsrfCheck($_POST['csrf_token'] ?? '')) {
        $error = 'Your session expired — please request a new reset link.';
    } else {
        $newPassword = $_POST['password'] ?? '';
        $confirmPassword = $_POST['confirm_password'] ?? '';
        $resetRow = resetLookupValidToken($email, $token);

        if (!$resetRow) {
            $error = 'This reset link is invalid or has expired. Please request a new one.';
        } elseif (!accountValidPassword($newPassword)) {
            $error = 'Password must be at least 8 characters and include a letter and a number.';
        } elseif ($newPassword !== $confirmPassword) {
            $error = 'Passwords do not match.';
        } else {
            $hash = password_hash($newPassword, PASSWORD_DEFAULT);
            $db = chatDb();
            $db->prepare("UPDATE rehoming_accounts SET password_hash = ? WHERE id = ?")->execute([$hash, $resetRow['account_id']]);
            $db->prepare("UPDATE rehoming_password_resets SET used_at = NOW() WHERE id = ?")->execute([$resetRow['reset_id']]);
            $success = true;
        }
    }
} else {
    if (!resetLookupValidToken($email, $token)) {
        $error = 'This reset link is invalid or has expired. Please request a new one from the Sign In page.';
    }
}

$csrfToken = accountCsrfToken();
?>
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Reset Password — Pet Center</title>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@700&family=Sora:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
  *,*::before,*::after{box-sizing:border-box;margin:0;padding:0;}
  body{font-family:'Sora',sans-serif;background:linear-gradient(135deg,#f9f7f4 0%,#f0ebe4 100%);display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;}
  .card{background:#fff;border-radius:16px;padding:40px;max-width:420px;width:100%;box-shadow:0 8px 48px rgba(16,33,75,0.10);}
  h1{font-family:'Cormorant Garamond',serif;color:#10214b;font-size:26px;margin-bottom:8px;}
  p.sub{color:#7a6d5f;font-size:13.5px;margin-bottom:22px;line-height:1.6;}
  .field{display:flex;flex-direction:column;gap:6px;margin-bottom:18px;}
  .field label{font-size:13px;font-weight:600;color:#10214b;text-transform:uppercase;letter-spacing:0.04em;}
  .field input{background:#fff;border:1.5px solid rgba(16,33,75,0.12);border-radius:9px;padding:11px 14px;font-size:14px;color:#10214b;font-family:inherit;outline:none;width:100%;}
  .field input:focus{border-color:#d7bd88;background:#fafaf8;box-shadow:0 0 0 3px rgba(215,189,136,0.15);}
  .btn{width:100%;background:#10214b;color:#fff;border:none;border-radius:10px;height:48px;font-weight:700;font-size:15px;cursor:pointer;}
  .btn:hover{background:#1a2f5c;}
  .banner{border-radius:10px;padding:14px 18px;font-size:13.5px;margin-bottom:20px;}
  .banner--error{background:#fef2f2;color:#b91c1c;}
  .banner--success{background:#f0fbf6;color:#0d7c4a;}
  a.back{display:inline-block;margin-top:18px;color:#10214b;font-weight:600;text-decoration:none;font-size:13px;}
  a.back:hover{color:#ED7624;}
</style>
</head>
<body>
<div class="card">
  <h1>Reset Password</h1>
  <?php if ($success): ?>
    <div class="banner banner--success">Your password has been reset. You can now sign in with your new password.</div>
    <a class="back" href="/signin/">&larr; Back to Sign In</a>
  <?php elseif ($error && !resetLookupValidToken($email, $token)): ?>
    <p class="sub"></p>
    <div class="banner banner--error"><?php echo htmlspecialchars($error); ?></div>
    <a class="back" href="/signin/">&larr; Back to Sign In</a>
  <?php else: ?>
    <p class="sub">Choose a new password for your account.</p>
    <?php if ($error): ?><div class="banner banner--error"><?php echo htmlspecialchars($error); ?></div><?php endif; ?>
    <form method="POST">
      <input type="hidden" name="token" value="<?php echo htmlspecialchars($token); ?>">
      <input type="hidden" name="email" value="<?php echo htmlspecialchars($email); ?>">
      <input type="hidden" name="csrf_token" value="<?php echo htmlspecialchars($csrfToken); ?>">
      <div class="field">
        <label>New Password</label>
        <input type="password" name="password" required>
      </div>
      <div class="field">
        <label>Confirm New Password</label>
        <input type="password" name="confirm_password" required>
      </div>
      <button type="submit" class="btn">Reset Password</button>
    </form>
  <?php endif; ?>
</div>
</body>
</html>
