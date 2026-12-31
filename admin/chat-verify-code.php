<?php
require_once __DIR__ . '/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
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

$data              = json_decode($row['payload'], true) ?: [];
$email             = $row['email'];
$fullName          = (string)($data['fullName'] ?? '');
$reason            = (string)($data['reason'] ?? '');
$chatId            = (string)($data['chatId'] ?? '');
$petContext        = $data['petContext'] ?? null;
$preferredLanguage = (string)($data['preferredLanguage'] ?? CHAT_DEFAULT_LANGUAGE);
$phone             = (string)($data['phone'] ?? ''); // CHAT-ISSUES TASK-12B (Claude)
$db = chatDb();

/* CHAT-ISSUES TASK-12B START (Claude), issue 36: keep the phone number. Called only after the emailed code
   (and the PIN, if any). An empty field leaves the stored number as it is. If an existing
   database has no phone column yet, it is added here; a failure is logged and never blocks
   signing in. last_activity_at is kept so saving a number does not reorder the admin list. */
function chatSavePhone($db, $chatId, $phone) {
    if ($phone === '') return;
    $save = function () use ($db, $chatId, $phone) {
        $db->prepare('UPDATE chat_threads SET phone = ?, last_activity_at = last_activity_at WHERE chat_id = ?')
           ->execute([$phone, $chatId]);
    };
    try {
        $save();
    } catch (PDOException $e) {
        try {
            if ($e->getCode() !== '42S22') throw $e; // 42S22: unknown column
            try {
                $db->exec('ALTER TABLE chat_threads ADD COLUMN phone VARCHAR(30) NULL');
            } catch (PDOException $alter) {
                if ($alter->getCode() !== '42S21') throw $alter; // 42S21: added by a parallel request
            }
            $save();
        } catch (PDOException $failed) {
            error_log('chat-verify-code: phone number not saved: ' . $failed->getMessage());
        }
    }
}
/* CHAT-ISSUES TASK-12B END */

// A token is granted only once per verified code.
$grant = function ($forChatId) use ($row, $expired) {
    if (!chat_code_consume($row['id'])) chatRespond($expired);
    return issue_token($forChatId);
};

// CHAT-ISSUES TASK-2A (Claude): moved here from chat-start.php; runs only after the emailed code.
// CHAT-ISSUES TASK-4 (Claude): only the PIN is a second step. A chat that had a password is treated
// like a chat with no PIN; the emailed code protects it.
function chat_gate_and_issue_token($thread) {
    global $grant, $pin;
    $chatId = $thread['chat_id'];

    if (!chat_requires_pin($chatId)) return ['token'=>$grant($chatId),'authRequired'=>false];

    if ($pin==='') return ['token'=>null,'authRequired'=>true,'authTier'=>'pin'];
    $throttle=check_pin_throttle($chatId);
    if (!$throttle['allowed']) chatRespond(['success'=>true,'authRequired'=>true,'authTier'=>'pin','throttled'=>true,'delaySeconds'=>$throttle['delay_seconds'],'requestId'=>$GLOBALS['requestId'],'error'=>'Too many attempts. Please wait before trying again.']);
    if (verify_pin($chatId,$pin)) {
        // CHAT-ISSUES TASK-6A (Claude), issue 22: a correct PIN clears the conversation lock.
        global $row, $expired;
        if (!chat_code_consume($row['id'])) chatRespond($expired);
        chat_lock_release_for_sign_in($chatId);
        return ['token'=>issue_token($chatId),'authRequired'=>false];
    }
    chatRespond(['success'=>true,'authRequired'=>true,'authTier'=>'pin','requestId'=>$GLOBALS['requestId'],'error'=>'Incorrect PIN. Please try again.']);
}

// Find the chat. A chat ID counts only if it belongs to the verified email; otherwise
// the latest chat for that email is used.
// CHAT-ISSUES TASK-10B (Claude), issue 57: a requested new chat resumes nothing. It gets its own
// chat ID and shares no history or PIN with earlier chats.
$newChat = !empty($data['newChat']);
if ($newChat) $chatId = '';
$thread = null;
if ($chatId !== '') {
    $stmt = $db->prepare('SELECT * FROM chat_threads WHERE chat_id = ? AND email = ? LIMIT 1');
    $stmt->execute([$chatId, $email]);
    $thread = $stmt->fetch();
}
if (!$thread && !$newChat) {
    $stmt = $db->prepare('SELECT * FROM chat_threads WHERE email = ? ORDER BY created_at DESC, id DESC LIMIT 1');
    $stmt->execute([$email]);
    $thread = $stmt->fetch();
}

if ($thread) {
    $gate = chat_gate_and_issue_token($thread);
    if ($gate['authRequired']) {
        chatRespond(['success' => true, 'authRequired' => true, 'authTier' => $gate['authTier'], 'requestId' => $requestId]);
    }
    chatSavePhone($db, $thread['chat_id'], $phone); // CHAT-ISSUES TASK-12B (Claude)

    // WEBSITE-ISSUES TASK-19A START (Claude, worker 19), issues 5 and 23: a return from the start screen
    // to a closed chat, with any reason, reopens it: one bot message (reopen message for the reason,
    // else the reopen fallback), status Waiting, reason updated, team told. Only after the code and
    // PIN have passed. (Before, only a different reason posted a message and the chat stayed closed.)
    if ($thread['status'] === 'done') {
        chatEnsureBotReopenColumn($db);
        $reopened = false;
        try {
            $db->beginTransaction(); // status and message appear together
            $reopened = chatReopenThread($db, $thread['id'], $reason);
            if ($reopened) {
                $botProfile = chatGetBotProfile();
                $template = ($botProfile['reopenMessages'][$reason] ?? '') ?: $botProfile['reopenFallback'];
                if (!empty($botProfile['active']) && !empty($template)) {
                    $db->prepare("INSERT INTO chat_messages (thread_id, from_type, msg_type, body, status) VALUES (?, 'bot', 'text', ?, 'sent')")
                       ->execute([$thread['id'], chatBotSubstitute($template, $thread['full_name'])]);
                }
            }
            $db->commit();
        } catch (PDOException $e) {
            if ($db->inTransaction()) $db->rollBack();
            $reopened = false;
            error_log('chat-verify-code: closed chat not reopened: ' . $e->getMessage()); // sign-in still succeeds
        }
        if ($reopened) {
            $thread['status'] = 'waiting';
            $thread['reason'] = $reason;
            chatNotifyReopenedThread([
                'chat_id'   => $thread['chat_id'],
                'email'     => $thread['email'],
                'full_name' => $thread['full_name'],
                'reason'    => $reason,
            ], 'reopened by the customer from the start screen');
        }
    }
    // WEBSITE-ISSUES TASK-19A END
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
chatSavePhone($db, $newChatId, $phone); // CHAT-ISSUES TASK-12B (Claude)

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
