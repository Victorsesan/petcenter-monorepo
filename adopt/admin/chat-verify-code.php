<?php
/**
 * chat-verify-code.php
 *
 * CHAT-ISSUES TASK-2A (Claude): second step of signing in (issues 6, 34, 49).
 * POST {requestId, code} checks the emailed code. If the chat has a PIN the reply is
 * authRequired and the client then sends {requestId, pin}. Only after that is a chat
 * resumed or created, a message posted and a session token issued.
 *
 * Note for Task 6A: the PIN gate that used to be in chat-start.php is now here.
 */

header('Content-Type: application/json');
error_reporting(0);
@ini_set('display_errors', 0);

require_once __DIR__ . '/chat-config.php';
require_once __DIR__ . '/chat-mail.php';
require_once __DIR__ . '/includes/chat-auth.php';
// Password tier (until Task 4 removes it).
require_once __DIR__ . '/chat-password.php';
require_once __DIR__ . '/chat-remember-device.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    chatRespond(['success' => false, 'error' => 'POST required'], 405);
}

$input = chatJsonInput();
if (empty($input)) {
    $input = $_POST;
}
$field = function ($name) use ($input) {
    return isset($input[$name]) && is_string($input[$name]) ? $input[$name] : '';
};
$requestId = trim($field('requestId'));
$code      = trim($field('code'));
$pin       = trim($field('pin'));
$password  = $field('password');
$expired   = ['success' => false, 'code' => 'CODE_EXPIRED', 'error' => 'This code is no longer valid. Please request a new one.'];

if ($code !== '') {
    if (!preg_match('/^\d{6}$/', $code)) {
        chatRespond(['success' => false, 'code' => 'BAD_CODE', 'error' => 'The code is 6 digits.']);
    }
    $check = chat_code_verify('signin', $requestId, $code);
    if ($check['status'] === 'wrong') {
        $n = $check['triesLeft'];
        chatRespond(['success' => false, 'code' => 'BAD_CODE', 'error' => 'That code is not correct. ' . $n . ($n === 1 ? ' try' : ' tries') . ' left.']);
    }
    if ($check['status'] !== 'ok') chatRespond($expired);
    $row = $check['row'];
} else {
    $row = chat_code_verified_row('signin', $requestId);
    if (!$row) chatRespond($expired);
}

if ($pin !== '' && !preg_match('/^\d{6}$/', $pin)) {
    chatRespond(['success' => true, 'authRequired' => true, 'authTier' => 'pin', 'requestId' => $requestId, 'error' => 'PIN must be exactly 6 digits.']);
}
$ip = chatClientIp();
if ($pin !== '' && !chatCheckRateLimit('pin_ip:' . $ip, 20, 600)) {
    chatRespond(['success' => false, 'error' => 'Too many PIN attempts from this connection. Please wait a few minutes and try again.'], 429);
}
if ($password !== '' && !chatCheckRateLimit('pw_ip:' . $ip, 20, 600)) {
    chatRespond(['success' => false, 'error' => 'Too many attempts from this connection. Please wait a few minutes and try again.'], 429);
}

$data              = json_decode($row['payload'], true) ?: [];
$email             = $row['email'];
$fullName          = (string)($data['fullName'] ?? '');
$reason            = (string)($data['reason'] ?? '');
$chatId            = (string)($data['chatId'] ?? '');
$petContext        = $data['petContext'] ?? null;
$preferredLanguage = (string)($data['preferredLanguage'] ?? CHAT_DEFAULT_LANGUAGE);
$db = chatDb();

// A token is granted only once per verified code.
$grant = function ($forChatId) use ($row, $expired) {
    if (!chat_code_consume($row['id'])) chatRespond($expired);
    return issue_token($forChatId);
};

// INTEGRATOR FIX (merge-conflict resolution — CRITICAL SECURITY FIX):
// CHAT-ISSUES TASK-2A (Claude): moved here from chat-start.php; runs only after the emailed code.
// added the entire auth_tier==='password' branch below. Previously this
// function only ever checked chat_requires_pin($chatId) and fell through
// straight to issuing a token for anything else — meaning a
// password-protected thread resumed with ZERO password check. See the
// $password docblock above for the full context and how this was found.
function chat_gate_and_issue_token($thread) {
    global $db, $grant;
    $chatId=$thread['chat_id'];
    $authRow = chat_get_auth_row($chatId);
    $tier = $authRow['auth_tier'] ?? 'none';

    if ($tier === 'none') {
        return ['token'=>$grant($chatId),'authRequired'=>false];
    }

    if ($tier === 'password') {
        global $password;
        // Remember-device skip: chatCheckRememberedDevice() reads the
        // pc_chat_remember cookie directly off this very request — a
        // recognized device skips the prompt entirely, one round trip.
        if ($password === '' && chatCheckRememberedDevice($db, $chatId)) {
            return ['token'=>$grant($chatId),'authRequired'=>false];
        }
        if ($password === '') {
            return ['token'=>null,'authRequired'=>true,'authTier'=>'password'];
        }
        $throttle = check_pin_throttle($chatId); // shared throttle, tier-agnostic by design
        if (!$throttle['allowed']) {
            chatRespond(['success'=>true,'authRequired'=>true,'authTier'=>'password','throttled'=>true,'delaySeconds'=>$throttle['delay_seconds'],'requestId'=>$GLOBALS['requestId'],'error'=>'Too many attempts. Please wait before trying again.']);
        }
        $ok = $authRow['secret_hash'] !== null && chatVerifyPassword($password, $authRow['secret_hash']);
        if ($ok) {
            // SYNC FIX (Task-6 temp-password lifecycle, 2026-12-15): the
            // reset flow's contract (chat-auth.php) requires the login
            // endpoint to call consume_temp_password() exactly once after
            // a successful temp verification, and a temp password must stop
            // working after its 45-minute expiry even though its hash still
            // matches. Neither was wired here — temp logins were reusable
            // forever and never expired. Now: active-pending temp login is
            // consumed + flagged (tempPasswordJustUsed, for the widget's
            // future force-change step); expired-unused temp is rejected
            // like a wrong password (recovery = a fresh reset request,
            // which chat-password-reset-request.php always allows).
            // SYNC NOTE (still open, joint design): single-use hashing
            // rotation + widget force-change UI are not implemented — after
            // consume, secret_hash is still the temp hash until the user
            // sets a new password via chat-password-auth.php?action=set,
            // so a consumed temp can technically log in again until then.
            // Closing that needs the widget force-change flow + set-action
            // reset-row cleanup agreed with the Task 5a/6 owners.
            $tempJustUsed = false;
            $pending = is_temp_password_pending($chatId);
            if (!empty($pending['is_temp'])) {
                consume_temp_password($chatId);
                $tempJustUsed = true;
            } else {
                ensure_chat_password_resets_table();
                $st = $db->prepare('SELECT used_at, (expires_at < NOW()) AS is_expired FROM chat_password_resets WHERE principal_id = ? ORDER BY requested_at DESC LIMIT 1');
                $st->execute([$chatId]);
                $latest = $st->fetch();
                // CHAT-ISSUES TASK-1A (Claude): expiry compared in the database.
                if ($latest && $latest['used_at'] === null && (int)$latest['is_expired'] === 1) {
                    record_pin_failure($chatId);
                    chatRespond(['success'=>true,'authRequired'=>true,'authTier'=>'password','requestId'=>$GLOBALS['requestId'],'error'=>'Incorrect password. Please try again.']);
                }
            }
            reset_pin_failures($chatId);
            return ['token'=>$grant($chatId),'authRequired'=>false,'tempPasswordJustUsed'=>$tempJustUsed];
        }
        record_pin_failure($chatId);
        chatRespond(['success'=>true,'authRequired'=>true,'authTier'=>'password','requestId'=>$GLOBALS['requestId'],'error'=>'Incorrect password. Please try again.']);
    }

    // $tier === 'pin' from here on — unchanged from this file's existing logic.
    global $pin;
    if ($pin==='') return ['token'=>null,'authRequired'=>true,'authTier'=>'pin'];
    $throttle=check_pin_throttle($chatId);
    if (!$throttle['allowed']) chatRespond(['success'=>true,'authRequired'=>true,'authTier'=>'pin','throttled'=>true,'delaySeconds'=>$throttle['delay_seconds'],'requestId'=>$GLOBALS['requestId'],'error'=>'Too many attempts. Please wait before trying again.']);
    if (verify_pin($chatId,$pin)) return ['token'=>$grant($chatId),'authRequired'=>false];
    chatRespond(['success'=>true,'authRequired'=>true,'authTier'=>'pin','requestId'=>$GLOBALS['requestId'],'error'=>'Incorrect PIN. Please try again.']);
}

// Find the chat. A chat ID counts only if it belongs to the verified email; otherwise
// the latest chat for that email is used.
$thread = null;
if ($chatId !== '') {
    $stmt = $db->prepare('SELECT * FROM chat_threads WHERE chat_id = ? AND email = ? LIMIT 1');
    $stmt->execute([$chatId, $email]);
    $thread = $stmt->fetch();
}
if (!$thread) {
    $stmt = $db->prepare('SELECT * FROM chat_threads WHERE email = ? ORDER BY created_at DESC, id DESC LIMIT 1');
    $stmt->execute([$email]);
    $thread = $stmt->fetch();
}

if ($thread) {
    $gate = chat_gate_and_issue_token($thread);
    if ($gate['authRequired']) {
        chatRespond(['success' => true, 'authRequired' => true, 'authTier' => $gate['authTier'], 'requestId' => $requestId]);
    }

    // Reason-change welcome-back message for a closed chat. Posted only after the
    // code and the PIN have passed (issue 34).
    if ($thread['status'] === 'done' && $reason !== '' && $reason !== $thread['reason']) {
        $botProfile = chatGetBotProfile();
        $reopenBody = null;
        if (!empty($botProfile['active']) && !empty($botProfile['reopenMessages'][$reason])) {
            $reopenBody = chatBotSubstitute($botProfile['reopenMessages'][$reason], $thread['full_name']);
        } elseif (!empty($botProfile['active']) && !empty($botProfile['reopenFallback'])) {
            $reopenBody = chatBotSubstitute($botProfile['reopenFallback'], $thread['full_name']);
        }
        if ($reopenBody !== null) {
            $db->prepare("INSERT INTO chat_messages (thread_id, from_type, msg_type, body, status) VALUES (?, 'bot', 'text', ?, 'sent')")
               ->execute([$thread['id'], $reopenBody]);
        }
    }
    if ($preferredLanguage !== ($thread['preferred_chat_language'] ?? null)) {
        $db->prepare('UPDATE chat_threads SET preferred_chat_language = ? WHERE id = ?')
           ->execute([$preferredLanguage, $thread['id']]);
    }

    chatRespond([
        'success'               => true,
        'resumed'               => true,
        'chatId'                => $thread['chat_id'],
        'status'                => $thread['status'],
        'fullName'              => $thread['full_name'],
        'email'                 => $thread['email'],
        'sessionToken'          => $gate['token'],
        'tempPasswordJustUsed'  => !empty($gate['tempPasswordJustUsed']),
        'preferredLanguage'     => $preferredLanguage,
    ]);
}

// Spend the code before creating anything, so two parallel requests cannot create two chats.
if (!chat_code_consume($row['id'])) chatRespond($expired);

// ── Path 3: genuinely new email — create a new thread ───────────────────
$newChatId = chatGenerateChatId();

$stmt = $db->prepare(
    "INSERT INTO chat_threads (chat_id, email, full_name, reason, pet_context, status, unread_for_admin, preferred_chat_language)
     VALUES (?, ?, ?, ?, ?, 'waiting', 0, ?)"
);
$stmt->execute([
    $newChatId,
    $email,
    $fullName,
    $reason,
    $petContext ? json_encode($petContext) : null,
    $preferredLanguage,
]);

$threadId = $db->lastInsertId();

// Insert the reason-aware automated first response as real thread history
// (Section 8 — content-aware per reason, not generic).
// v2.0: the bot profile overrides this when active and a message is
// configured for this specific reason; falls back to the CHAT_AUTO_RESPONSES
// constant when the bot is off or has no message set for this reason.
$botProfile = chatGetBotProfile();
$useBotForWelcome = !empty($botProfile['active']) && !empty($botProfile['welcomeMessages'][$reason]);

if ($useBotForWelcome) {
    $rawBody = $botProfile['welcomeMessages'][$reason];
    $autoBody = chatBotSubstitute($rawBody, $fullName);
    $fromType = 'bot';
} elseif (!empty($botProfile['active']) && !empty($botProfile['welcomeFallback'])) {
    // Bot is active with a general fallback message but no message set for
    // this specific reason — use the fallback rather than dropping to the
    // hardcoded constant, since the admin explicitly configured the bot.
    $autoBody = chatBotSubstitute($botProfile['welcomeFallback'], $fullName);
    $fromType = 'bot';
} else {
    $autoBody = CHAT_AUTO_RESPONSES[$reason] ?? CHAT_AUTO_RESPONSES['general'];
    $fromType = 'system';
}

$stmt = $db->prepare(
    "INSERT INTO chat_messages (thread_id, from_type, msg_type, body, status) VALUES (?, ?, 'text', ?, 'sent')"
);
$stmt->execute([$threadId, $fromType, $autoBody]);

// TASK 11: Scenario 1 of the two email-notification triggers — a genuinely
// new chat thread was just created (this is Path 3, the only path where
// that's true). Notifies the admin address AND the customer's own prechat
// email. Called only after every insert above succeeded, and wrapped
// internally (see chat-mail.php) so a mail failure can never break the
// customer's chat from actually starting.
chatNotifyNewThread([
    'chat_id'   => $newChatId,
    'email'     => $email,
    'full_name' => $fullName,
    'reason'    => $reason,
]);

/* TASK-1 START — issue the very first session token for a brand-new thread.
   Placed after chatNotifyNewThread() deliberately: notification failure is
   already non-fatal (wrapped internally in chat-mail.php), and token issuance
   should happen last, immediately before the response, so nothing after it
   can fail and leave a token issued for a request that never actually
   completed. */
$sessionToken = issue_token($newChatId);
/* TASK-1 END */

chatRespond([
    'success'      => true,
    'resumed'      => false,
    'chatId'       => $newChatId,
    'status'       => 'waiting',
    'fullName'     => $fullName,
    'email'        => $email,
    /* TASK-1 START — sessionToken in the response payload */
    'sessionToken' => $sessionToken,
    /* TASK-1 END */
            'preferredLanguage' => $preferredLanguage,
]);
