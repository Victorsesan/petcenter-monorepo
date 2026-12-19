<?php
/**
 * chat-start.php
 *
 * Pre-chat gate handler. Called when a customer submits the "Chat Live"
 * form: name, email, reason, optional chat ID.
 *
 * Three possible outcomes, by design (P2P-CHAT-WIDGET-PLAN.md Sections 6 & 8):
 *  1. Explicit chat ID given, thread exists           -> resume that exact thread (any status,
 *                                                         including 'done' — they asked for it by name)
 *  2. No chat ID, but email matches a waiting/active   -> resume that thread automatically
 *     thread
 *  3. No match (new email, or email's only thread is   -> create a brand-new thread. If the only
 *     'done')                                             prior thread for this email was 'done',
 *                                                          link previous_chat_id back to it.
 *
 * A thread row is only ever created here, and only once — never speculatively
 * from a filled-but-unsubmitted form (no-orphan-threads rule, Section 4/7b).
 * The system auto-response (Section 8 reason map) is inserted as the first
 * message at the moment of creation, so it's real thread history, not a
 * client-side illusion.
 *
 * TASK-3 (PIN System) note: this file is also where PIN gating lives.
 * email+chatID lookup itself is NEVER blocked or throttled — Paths 1 & 2
 * below always resolve who the thread belongs to and always respond
 * success. What's gated is TOKEN ISSUANCE: if the resolved thread is
 * auth_tier='pin', a valid `pin` must also be present in this same
 * request before issue_token() is called — otherwise the response comes
 * back with authRequired=true and no sessionToken, and the widget must
 * re-submit this same endpoint with the PIN included once the customer
 * enters it (see AuthGate in chat-widget.js). This keeps the PIN gate
 * entirely inside chat-start.php (the only file Task 3 owns here) without
 * touching chat-poll.php or the chat_session_token table shape — a
 * caller can never get a session token for a PIN-protected thread
 * without the PIN, and every other hardened endpoint already refuses to
 * do anything without a valid token, so this one gate covers the whole
 * thread.
 */

header('Content-Type: application/json');
error_reporting(0);
@ini_set('display_errors', 0);

require_once __DIR__ . '/chat-config.php';
// TASK 11: live chat email notifications — see chat-mail.php for the two
// exact trigger scenarios (this file fires chatNotifyNewThread() below, at
// Path 3, the only place a genuinely new thread is created).
require_once __DIR__ . '/chat-mail.php';
/* TASK-1 START — session-token base layer
   chat-start.php is the single point where email+chatID lookup succeeds
   and a session token gets issued for the resulting thread. Every path
   below (explicit chatId resume, email-match resume, brand-new thread)
   now returns a sessionToken the client must send on every subsequent
   read/write call against that chat_id — see includes/chat-auth.php for
   why this closes the "email+chatID is a bare lookup, not a secret"
   vulnerability this task exists to fix. */
require_once __DIR__ . '/includes/chat-auth.php';
/* TASK-1 END */
// INTEGRATOR FIX — needed for chatVerifyPassword() and
// chatCheckRememberedDevice() in the password-tier gate branch below.
require_once __DIR__ . '/chat-password.php';
require_once __DIR__ . '/chat-remember-device.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    chatRespond(['success' => false, 'error' => 'POST required'], 405);
}

$input = chatJsonInput();
if (empty($input)) {
    $input = $_POST; // allow regular form POST too, not just JSON
}

$fullName  = trim($input['fullName'] ?? '');
$email     = trim($input['email'] ?? '');
$reason    = trim($input['reason'] ?? '');
$chatId    = trim($input['chatId'] ?? '');
$petContext = $input['petContext'] ?? null; // { name, petId, thumbUrl, pageUrl } or null, Section 7b
/* TASK-3 START — optional PIN input
   Dual-purpose depending on which path resolves below: on Path 1/2
   (resume) this is treated as a VERIFICATION attempt against an existing
   PIN; on Path 3 (brand-new thread) this is treated as the INITIAL PIN
   the customer is choosing to set, if they opted in on the pre-chat form.
   Never required — a thread with no PIN configured ignores this field
   entirely on every path. */
$pin = trim((string)($input['pin'] ?? ''));
/* TASK-3 END */
/* TASK-3 START — PIN format validation (only when one was actually submitted)
   6-digit numeric, fixed length — see "Enhancement Decisions" below for why
   6 over 4 (more guess-resistant given the throttle below has a finite
   free-attempt budget, still short enough to enter on a phone keypad
   without friction). */
if ($pin !== '' && !preg_match('/^\d{6}$/', $pin)) chatRespond(['success'=>false,'error'=>'PIN must be exactly 6 digits.']);
/* TASK-3 END */
// INTEGRATOR FIX (merge-conflict resolution — CRITICAL SECURITY FIX):
// this copy's chat_gate_and_issue_token() only ever checked
// chat_requires_pin($chatId) — a thread with auth_tier='password'
// (Task 5a's own feature) had NO entry-point gate at all here: it would
// resume fully, with a valid sessionToken, on bare chatId or email, with
// zero password check. Confirmed live against the real unmodified file
// before this fix. Mirrors $pin's parsing above exactly — a thread with
// no password configured ignores this field entirely, same as $pin.
$password = (string)($input['password'] ?? '');

$preferredLanguage = trim($input['preferredLanguage'] ?? '');
if (!chatValidLanguage($preferredLanguage)) {
    $preferredLanguage = CHAT_DEFAULT_LANGUAGE;
}

// ── Validation ───────────────────────────────────────────────────────────
if ($fullName === '' || mb_strlen($fullName) > 255) {
    chatRespond(['success' => false, 'error' => 'A valid name is required.']);
}
if (!chatValidEmail($email)) {
    chatRespond(['success' => false, 'error' => 'A valid email is required.']);
}
if (!chatValidReason($reason)) {
    chatRespond(['success' => false, 'error' => 'Please select a reason for contacting us.']);
}

// Basic rate limiting by IP — prevents trivial flood of new threads
$ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
if (!chatCheckRateLimit('start_ip:' . $ip, 10, 600)) { // 10 attempts / 10 minutes
    chatRespond(['success' => false, 'error' => 'Too many attempts. Please wait a few minutes and try again.'], 429);
}

/* TASK-3 START — coarse per-IP throttle on PIN attempts specifically
   (Recommended Enhancement from the task brief, adopted). check_pin_throttle()
   above is per-principal_id (one specific chat thread) and is the primary,
   required defense; this is a second, coarser layer catching an attacker
   who spreads guesses across MANY different chat IDs from one IP rather
   than hammering a single one — reuses the exact existing chatCheckRateLimit()
   helper (already required via chat-config.php), nothing new invented. Only
   consulted when a PIN is actually being submitted, so it never affects
   the plain lookup case. */
if ($pin !== '' && !chatCheckRateLimit('pin_ip:' . $ip, 20, 600)) {
    chatRespond(['success'=>false,'error'=>'Too many PIN attempts from this connection. Please wait a few minutes and try again.'],429);
}
/* TASK-3 END */
// INTEGRATOR FIX — same coarse per-IP throttle, for the password tier's
// entry-point attempts specifically.
if ($password !== '' && !chatCheckRateLimit('pw_ip:' . $ip, 20, 600)) {
    chatRespond(['success'=>false,'error'=>'Too many attempts from this connection. Please wait a few minutes and try again.'],429);
}
$db = chatDb();

// INTEGRATOR FIX (merge-conflict resolution — CRITICAL SECURITY FIX):
// added the entire auth_tier==='password' branch below. Previously this
// function only ever checked chat_requires_pin($chatId) and fell through
// straight to issuing a token for anything else — meaning a
// password-protected thread resumed with ZERO password check. See the
// $password docblock above for the full context and how this was found.
function chat_gate_and_issue_token($thread) {
    global $db;
    $chatId=$thread['chat_id'];
    $authRow = chat_get_auth_row($chatId);
    $tier = $authRow['auth_tier'] ?? 'none';

    if ($tier === 'none') {
        return ['token'=>issue_token($chatId),'authRequired'=>false];
    }

    if ($tier === 'password') {
        global $password;
        // Remember-device skip: chatCheckRememberedDevice() reads the
        // pc_chat_remember cookie directly off this very request — a
        // recognized device skips the prompt entirely, one round trip.
        if ($password === '' && chatCheckRememberedDevice($db, $chatId)) {
            return ['token'=>issue_token($chatId),'authRequired'=>false];
        }
        if ($password === '') {
            return ['token'=>null,'authRequired'=>true,'authTier'=>'password'];
        }
        $throttle = check_pin_throttle($chatId); // shared throttle, tier-agnostic by design
        if (!$throttle['allowed']) {
            chatRespond(['success'=>true,'authRequired'=>true,'authTier'=>'password','throttled'=>true,'delaySeconds'=>$throttle['delay_seconds'],'chatId'=>$chatId,'status'=>$thread['status'],'error'=>'Too many attempts. Please wait before trying again.']);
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
                $st = $db->prepare('SELECT expires_at, used_at FROM chat_password_resets WHERE principal_id = ? ORDER BY requested_at DESC LIMIT 1');
                $st->execute([$chatId]);
                $latest = $st->fetch();
                if ($latest && $latest['used_at'] === null && strtotime($latest['expires_at']) < time()) {
                    record_pin_failure($chatId);
                    chatRespond(['success'=>true,'authRequired'=>true,'authTier'=>'password','chatId'=>$chatId,'status'=>$thread['status'],'error'=>'Incorrect password. Please try again.']);
                }
            }
            reset_pin_failures($chatId);
            return ['token'=>issue_token($chatId),'authRequired'=>false,'tempPasswordJustUsed'=>$tempJustUsed];
        }
        record_pin_failure($chatId);
        chatRespond(['success'=>true,'authRequired'=>true,'authTier'=>'password','chatId'=>$chatId,'status'=>$thread['status'],'error'=>'Incorrect password. Please try again.']);
    }

    /* TASK-3 START — PIN tier of the shared gate helper
       $tier === 'pin' from here on — unchanged from this file's existing
       PIN logic (Task 3). The password tier above (lines 122-177) is
       Task 5a's contribution and is NOT part of this block. */
    global $pin;
    if ($pin==='') return ['token'=>null,'authRequired'=>true,'authTier'=>'pin'];
    $throttle=check_pin_throttle($chatId);
    if (!$throttle['allowed']) chatRespond(['success'=>true,'authRequired'=>true,'authTier'=>'pin','throttled'=>true,'delaySeconds'=>$throttle['delay_seconds'],'chatId'=>$chatId,'status'=>$thread['status'],'error'=>'Too many attempts. Please wait before trying again.']);
    if (verify_pin($chatId,$pin)) return ['token'=>issue_token($chatId),'authRequired'=>false];
    chatRespond(['success'=>true,'authRequired'=>true,'authTier'=>'pin','chatId'=>$chatId,'status'=>$thread['status'],'error'=>'Incorrect PIN. Please try again.']);
    /* TASK-3 END */
}

// ── Path 1: explicit chat ID given ──────────────────────────────────────
if ($chatId !== '') {
    $stmt = $db->prepare("SELECT * FROM chat_threads WHERE chat_id = ? LIMIT 1");
    $stmt->execute([$chatId]);
    $thread = $stmt->fetch();

    if ($thread) {
        // v2.0 Scenario B reason-change detection: if the customer went back
        // through the pre-chat gate and picked a DIFFERENT reason than the
        // thread's original one, AND the thread is currently done, fire the
        // Scenario B per-reason welcome message once, right now. This never
        // changes the thread's own stored reason — it's purely a one-time
        // trigger comparison, exactly as specified: "tell the bot the reason
        // changed, fire that reason's message" and nothing else.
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

        /* TASK-1 START — issue a fresh session token on every successful
           resume (Path 1: explicit chat ID). A fresh token is issued on
           each resume rather than trying to reuse/return a prior one —
           simpler, and it means a customer resuming on a new device/browser
           naturally gets their own valid token without needing to reason
           about whether an old one is still around. */
        /* TASK-3 START — PIN gate before token issuance (Path 1) */
        $gate=chat_gate_and_issue_token($thread);
        if ($gate['authRequired']) chatRespond(['success'=>true,'authRequired'=>true,'authTier'=>$gate['authTier'] ?? 'pin','chatId'=>$thread['chat_id'],'status'=>$thread['status']]);
        $sessionToken=$gate['token'];
        /* TASK-3 END */
        /* TASK-1 END */
    if ($preferredLanguage !== ($thread['preferred_chat_language'] ?? null)) {
        $db->prepare("UPDATE chat_threads SET preferred_chat_language = ? WHERE id = ?")
           ->execute([$preferredLanguage, $thread['id']]);
    }

        chatRespond([
            'success'      => true,
            'resumed'      => true,
            'chatId'       => $thread['chat_id'],
            'status'       => $thread['status'],
            'fullName'     => $thread['full_name'],
            'email'        => $thread['email'],
            /* TASK-1 START — sessionToken in the response payload */
            'sessionToken' => $sessionToken,
            'tempPasswordJustUsed' => !empty($gate['tempPasswordJustUsed']),
            /* TASK-1 END */
            'preferredLanguage' => $preferredLanguage,
        ]);
    }

    // Chat ID given but not found — fall through to email lookup rather than
    // hard-failing, since the customer may have mistyped but still has a
    // valid email on file.
}

// ── Path 2: email lookup — any status, most recent thread wins ──────────
// Done threads are now included: email is always sufficient to return to
// ANY previous thread, same as providing the explicit chat ID. The user
// reported that using their email after a Done thread created a new chatId
// instead of resuming — this was the bug.
$stmt = $db->prepare(
    "SELECT * FROM chat_threads WHERE email = ? ORDER BY created_at DESC LIMIT 1"
);
$stmt->execute([$email]);
$existing = $stmt->fetch();

if ($existing) {
    // Same v2.0 Scenario B reason-change detection as Path 1 above.
    if ($existing['status'] === 'done' && $reason !== '' && $reason !== $existing['reason']) {
        $botProfile = chatGetBotProfile();
        $reopenBody = null;
        if (!empty($botProfile['active']) && !empty($botProfile['reopenMessages'][$reason])) {
            $reopenBody = chatBotSubstitute($botProfile['reopenMessages'][$reason], $existing['full_name']);
        } elseif (!empty($botProfile['active']) && !empty($botProfile['reopenFallback'])) {
            $reopenBody = chatBotSubstitute($botProfile['reopenFallback'], $existing['full_name']);
        }
        if ($reopenBody !== null) {
            $db->prepare("INSERT INTO chat_messages (thread_id, from_type, msg_type, body, status) VALUES (?, 'bot', 'text', ?, 'sent')")
               ->execute([$existing['id'], $reopenBody]);
        }
    }

    /* TASK-1 START — issue a fresh session token on every successful
       resume (Path 2: email match). Same reasoning as Path 1 above. */
    /* TASK-3 START — PIN gate before token issuance (Path 2) */
    $gate=chat_gate_and_issue_token($existing);
    if ($gate['authRequired']) chatRespond(['success'=>true,'authRequired'=>true,'authTier'=>$gate['authTier'] ?? 'pin','chatId'=>$existing['chat_id'],'status'=>$existing['status']]);
    $sessionToken=$gate['token'];
    /* TASK-3 END */
    /* TASK-1 END */
    if ($preferredLanguage !== ($existing['preferred_chat_language'] ?? null)) {
        $db->prepare("UPDATE chat_threads SET preferred_chat_language = ? WHERE id = ?")
           ->execute([$preferredLanguage, $existing['id']]);
    }

    chatRespond([
        'success'      => true,
        'resumed'      => true,
        'chatId'       => $existing['chat_id'],
        'status'       => $existing['status'],
        'fullName'     => $existing['full_name'],
        'email'        => $existing['email'],
        /* TASK-1 START — sessionToken in the response payload */
        'sessionToken' => $sessionToken,
        'tempPasswordJustUsed' => !empty($gate['tempPasswordJustUsed']),
        /* TASK-1 END */
            'preferredLanguage' => $preferredLanguage,
    ]);
}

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

/* TASK-3 START — optional initial PIN on a brand-new thread
   Only meaningful here on Path 3: a fresh thread has no prior PIN to
   verify against, so any `pin` present at this point is the customer's
   own choice to set one up right now (surfaced by the pre-chat form's
   optional PIN section — see chat-widget.js). Placed after the thread
   row exists (needs the real chat_id) but before notification/response,
   same "only after the thing it depends on is committed" ordering the
   rest of this path already follows. */
if ($pin !== '') {
    set_pin($newChatId, $pin);
}
/* TASK-3 END */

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
