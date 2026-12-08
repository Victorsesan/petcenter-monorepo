<?php
/**
 * merchant-chat-session.php
 *
 * TASK-C5 START
 *
 * Starts or ends a messaging session. This is the ONLY endpoint that does
 * not require a token, because it is where one is issued. It issues a token
 * only for an account the platform already considers logged in (via
 * merchantChatCurrentAccount(), the single adapter to the platform's login
 * system). A logged-out caller gets 401 and nothing else.
 *
 *   POST {action:'begin'}  -> issues (or reuses) a token for the logged-in
 *                             account: {success, sessionToken, principal}
 *   POST {action:'end'}    -> revokes the token sent in the header (logout)
 *
 * One token covers the account's whole inbox (account-level principal).
 */

require_once __DIR__ . '/merchant-chat-config.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    merchantChatRespond(['success' => false, 'error' => 'POST required'], 405);
}

$input  = merchantChatInput();
$action = $input['action'] ?? 'begin';

// Throttle by IP so this cannot be used to mint tokens in bulk.
$ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
if (!merchantChatCheckRateLimit('session_ip:' . $ip, MERCHANT_CHAT_SESSION_LIMIT, MERCHANT_CHAT_SESSION_WINDOW_SECONDS)) {
    merchantChatRespond(['success' => false, 'error' => 'Too many attempts. Please wait a few minutes.'], 429);
}

if ($action === 'end') {
    // Ending a session never reveals whether the token was valid.
    revoke_token(merchantChatReadToken());
    merchantChatRespond(['success' => true]);
}

if ($action !== 'begin') {
    merchantChatRespond(['success' => false, 'error' => 'Unknown action'], 400);
}

// Identity comes from the platform session, never from anything the client sends.
$account = merchantChatCurrentAccount();
if (!$account) {
    merchantChatRespond(['success' => false, 'error' => 'Please log in to use messaging.', 'code' => 'login'], 401);
}

// Reuse the caller's existing token when it is still valid and belongs to
// this same account; otherwise issue a fresh one. A token that belongs to a
// DIFFERENT account (account switched in the same browser) is revoked.
$existing = merchantChatReadToken();
$verified = $existing !== '' ? verify_token($existing) : null;
if ($verified && $verified['type'] === $account['type'] && $verified['id'] === $account['id']) {
    $token = $existing;
} else {
    if ($verified) revoke_token($existing);
    $token = issue_token($account['type'], $account['id']);
}

merchantChatRespond([
    'success'      => true,
    'sessionToken' => $token,
    'principal'    => ['type' => $account['type'], 'id' => $account['id']],
]);

/* TASK-C5 END */
