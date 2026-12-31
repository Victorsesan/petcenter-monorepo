<?php
require_once __DIR__ . '/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * Live Chat Widget — Shared Configuration
 *
 * MySQL connection (via PDO), shared constants, and helper functions used
 * by every other chat-*.php endpoint in this feature.
 *
 * Per P2P-CHAT-WIDGET-PLAN.md Section 2 — this is the ONLY part of the admin
 * dashboard ecosystem backed by MySQL. Pets and applications remain on the
 * existing JSON-file system and are untouched by this file.
 */

error_reporting(E_ALL);

// ============================================
// DATABASE CONFIGURATION — REPLACE PLACEHOLDERS
// ============================================
// Create the MySQL database in Hostinger first, then replace these four
// values with the real credentials. Nothing in this feature will connect
// until DB_NAME / DB_USER / DB_PASSWORD are real.
define('DB_HOST', 'localhost');
define('DB_NAME', 'u127878628_chat_widget_db');
define('DB_USER', 'u127878628_chat_widget_us');
define('DB_PASSWORD', 'Godisgood8z$');
define('DB_CHARSET', 'utf8mb4');


// ============================================
// PDO CONNECTION (lazy singleton)
// ============================================
function chatDb() {
    static $pdo = null;
    if ($pdo !== null) {
        return $pdo;
    }
    try {
        $dsn = 'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=' . DB_CHARSET;
        $pdo = new PDO($dsn, DB_USER, DB_PASSWORD, [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
        ]);
        return $pdo;
    } catch (PDOException $e) {
        error_log('Chat DB connection failed: ' . $e->getMessage());
        http_response_code(500);
        die(json_encode(['success' => false, 'error' => 'Database connection failed. Check chat-config.php credentials.']));
    }
}

// ============================================
// PATHS
// ============================================
define('CHAT_MEDIA_DIR', __DIR__ . '/chat-media/');           // chat-media/{chatId}/...
define('CHAT_UPLOAD_TEMP_DIR', __DIR__ . '/chat-uploads-temp/'); // staged tokens before a message attaches them

if (!is_dir(CHAT_MEDIA_DIR)) {
    @mkdir(CHAT_MEDIA_DIR, 0755, true);
}
if (!is_dir(CHAT_UPLOAD_TEMP_DIR)) {
    @mkdir(CHAT_UPLOAD_TEMP_DIR, 0755, true);
    @file_put_contents(CHAT_UPLOAD_TEMP_DIR . '.htaccess', "Deny from all\n");
}

// CHAT-ISSUES TASK-9A (Claude) START, issue 29: media is served only through chat-media.php.
// Recreated if missing, so a fresh install is protected too. An existing file is kept.
if (!is_file(CHAT_MEDIA_DIR . '.htaccess')) {
    @file_put_contents(CHAT_MEDIA_DIR . '.htaccess', "# CHAT-ISSUES TASK-9A (Claude), issue 29: no direct access, chat-media.php serves these files.\n"
        . "<IfModule mod_authz_core.c>\n    Require all denied\n</IfModule>\n"
        . "<IfModule !mod_authz_core.c>\n    Order allow,deny\n    Deny from all\n</IfModule>\n", LOCK_EX);
}
define('CHAT_MEDIA_LINK_TTL_SECONDS', 3600);
define('CHAT_MEDIA_PATH_PATTERN', '#^chat-media/[A-Za-z0-9\-]+/[A-Za-z0-9_\-]+\.[A-Za-z0-9]{1,5}$#D');

// The signing key is random, made on first use and kept only in the database.
function chatMediaSecret() {
    static $secret = null;
    if ($secret !== null) return $secret;
    $db = chatDb();
    $read = "SELECT value FROM chat_app_secrets WHERE name = 'media_link'";
    try {
        $value = $db->query($read)->fetchColumn();
    } catch (PDOException $e) {
        if ($e->getCode() !== '42S02') throw $e;
        $db->exec("CREATE TABLE IF NOT EXISTS chat_app_secrets (
            name VARCHAR(40) PRIMARY KEY, value CHAR(64) NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        $value = false;
    }
    if (!$value) {
        // INSERT IGNORE then re-read: parallel first requests all end up with the same key.
        $db->prepare("INSERT IGNORE INTO chat_app_secrets (name, value) VALUES ('media_link', ?)")
           ->execute([bin2hex(random_bytes(32))]);
        $value = $db->query($read)->fetchColumn();
    }
    return $secret = $value;
}

function chatMediaSignature($path, $expires) {
    return hash_hmac('sha256', $path . '|' . $expires, chatMediaSecret());
}

// Call only after the caller is known to be the chat's owner or an admin.
function chatMediaUrl($path) {
    if (!is_string($path) || !preg_match(CHAT_MEDIA_PATH_PATTERN, $path)) return null;
    $expires = time() + CHAT_MEDIA_LINK_TTL_SECONDS;
    return '/admin/chat-media.php?' . http_build_query(
        ['f' => $path, 'exp' => $expires, 'sig' => chatMediaSignature($path, $expires)], '', '&');
}

function chatAddMediaUrls(array $messages) {
    foreach ($messages as &$m) {
        if (!empty($m['media_path']) && empty($m['deleted_at'])) $m['media_url'] = chatMediaUrl($m['media_path']);
    }
    unset($m);
    return $messages;
}
// CHAT-ISSUES TASK-9A (Claude) END

// ============================================
// LIMITS (per P2P-CHAT-WIDGET-PLAN.md Section 8)
// ============================================
define('CHAT_VOICE_MAX_SECONDS', 600);        // 10 minutes
define('CHAT_VOICE_MAX_BYTES', 20 * 1024 * 1024); // 20MB
define('CHAT_IMAGE_MAX_BYTES', 5 * 1024 * 1024);  // matches existing site-wide image constraint (contact-config.php UPLOAD_MAX_SIZE_MB = 5)
define('CHAT_IMAGE_ALLOWED_MIME', ['image/jpeg', 'image/png']); // matches contact-config.php UPLOAD_ALLOWED_TYPES exactly
define('CHAT_IMAGE_ALLOWED_EXT', ['jpg', 'jpeg', 'png']);        // matches contact-config.php UPLOAD_ALLOWED_EXT exactly
define('CHAT_VIDEO_MAX_BYTES', 50 * 1024 * 1024); // matches existing pet-video ceiling

// ============================================
// CLOUDFLARE TURNSTILE — REPLACE PLACEHOLDER (TASK-5b)
// ============================================
// Required by pet-match-submit.php to verify the Turnstile token submitted
// by pet-match/index.html's Form Hardening layer (Task 5b). Was previously
// undefined anywhere in the project, which meant every real Pet Match
// Request submission failed closed with "Verification failed" in
// production. Register the adopt.petcenterco.com site at
// https://dash.cloudflare.com/?to=/:account/turnstile to get a real
// sitekey/secret pair (Invisible mode), then replace both this value AND
// the matching data-sitekey="YOUR_TURNSTILE_SITE_KEY" placeholder in
// pet-match/index.html with the real sitekey. Nothing in this feature will
// actually verify until both are real. Guarded with defined() so a future
// environment-provided value cannot collide with this placeholder.
if (!defined('TURNSTILE_SECRET_KEY')) {
    define('TURNSTILE_SECRET_KEY', '0x4AAAAAAHLPTv6hvjxIQaYsWo5uMsp3vJQ');
}

// ============================================
// GROQ SPEECH-TO-TEXT (Task 1a + 1b — Voice Transcription)
// Free-tier Whisper transcription via Groq's hosted endpoint.
// https://console.groq.com/keys
// ============================================
// WEBSITE-ISSUES TASK-27 (Claude, worker 27): the key is kept in chat-secrets.php, which exists only on
// the server. This repository is public, so a key written here can be read by anyone and revoked.
if (is_file(__DIR__ . '/chat-secrets.php')) require_once __DIR__ . '/chat-secrets.php';
if (!defined('GROQ_API_KEY')) define('GROQ_API_KEY', 'REPLACE_WITH_YOUR_GROQ_API_KEY');
define('GROQ_STT_MODEL', 'whisper-large-v3-turbo');
define('GROQ_STT_ENDPOINT', 'https://api.groq.com/openai/v1/audio/transcriptions');
define('GROQ_MULTILINGUAL_STT_MODEL', 'whisper-large-v3');
// WEBSITE-ISSUES TASK-18A (Claude, worker 18): free text model that translates transcripts.
// Groq retires models; if translation stops, change the name here (console.groq.com/docs/models).
define('GROQ_TEXT_MODEL', 'openai/gpt-oss-120b');
define('GROQ_CHAT_ENDPOINT', 'https://api.groq.com/openai/v1/chat/completions');

define('CHAT_NO_ANSWER_MINUTES', 15);          // "we typically reply within a few hours" threshold
define('CHAT_STALE_CLAIM_HOURS', 24);          // staleness resurfacing threshold
define('CHAT_EDIT_DELETE_WINDOW_MINUTES', 0);  // 0 = unlimited, no time restriction on editing/deleting own messages

// ============================================
// REASON CATEGORIES + AUTOMATED FIRST RESPONSE
// Editable here without touching any endpoint logic.
// ============================================
define('CHAT_REASONS', [
    'adoption' => 'Adoption inquiry',
    'shipping' => 'Shipping question',
    'health'   => 'Health / medical',
    'general'  => 'General / other',
]);

define('CHAT_AUTO_RESPONSES', [
    'adoption' => "Thanks for reaching out about adopting! Hold tight — one of our adoption team will be with you shortly.",
    'shipping' => "Thanks for your patience — for shipping questions, most are resolved within 24 hours. An admin will follow up shortly.",
    'health'   => "Thanks for letting us know — health-related messages get priority. Someone will be with you as soon as possible.",
    'general'  => "Thanks for reaching out! We'll be with you shortly.",
]);

define('CHAT_NO_ANSWER_MESSAGE', "Our team typically replies within a few hours. We'll get back to you as soon as we can.");

// ============================================
// AP4-TASK-3 START — Chat Language Preference
// Supported language codes for the pre-chat / options-panel language picker.
// Keys are ISO 639-1 two-letter codes, EXCEPT Chinese, which uses 'zh-Hans'
// (Simplified) per the Shared Data Contract with the sitewide translation
// project's preferences.lang codes — plain 'zh' is intentionally not a key.
// Values are each language's own NATIVE name (never the English name), since
// the picker must be readable by a speaker of that language, not of English.
// Editable here without touching any endpoint or front-end logic.
// ============================================
define('CHAT_SUPPORTED_LANGUAGES', [
    'en'      => 'English',
    'es'      => 'Español',
    'fr'      => 'Français',
    'de'      => 'Deutsch',
    'pt'      => 'Português',
    'it'      => 'Italiano',
    'zh-Hans' => '中文（简体）',
    'ja'      => '日本語',
    'ko'      => '한국어',
    'ar'      => 'العربية',
    'hi'      => 'हिन्दी',
    'vi'      => 'Tiếng Việt',
    'tl'      => 'Filipino',
    'ru'      => 'Русский',
]);

define('CHAT_DEFAULT_LANGUAGE', 'en');
// AP4-TASK-3 END

// CHAT-ISSUES TASK-2A (Claude): limits for the emailed 6-digit code.
define('CHAT_CODE_TTL_SECONDS', 600);          // a code expires after 10 minutes
define('CHAT_CODE_MAX_TRIES', 5);              // wrong or right, per code
define('CHAT_CODE_PER_EMAIL_PER_HOUR', 3);
define('CHAT_CODE_PER_IP', 10);                // per CHAT_CODE_IP_WINDOW_SECONDS
define('CHAT_CODE_IP_WINDOW_SECONDS', 600);

// ============================================
// BOT PROFILE (v2.0) — lightweight JSON-file config, no DB table.
// Stores: bot name, photo, and per-reason/per-scenario message templates.
// Messages may contain the literal placeholder {name} which is substituted
// with the customer's actual first name at SEND time (not at config time),
// via chatBotSubstitute() below.
// ============================================
define('CHAT_BOT_PROFILE_FILE', __DIR__ . '/chat-bot-profile.json');

// WEBSITE-ISSUES TASK-19C (Claude, worker 19), issue 5: the per-reason messages must be lists keyed by
// reason. A file that stored them as JSON text is read correctly (and repaired by chatGetBotProfile).
function chatBotReasonMap($value) {
    for ($i = 0; $i < 2 && is_string($value); $i++) $value = json_decode($value, true);
    if (!is_array($value)) return [];
    return array_filter(array_intersect_key($value, CHAT_REASONS), 'is_string');
}

function chatGetBotProfile() {
    $defaults = [
        'name' => 'Pet Center Bot',
        'photoUrl' => null,
        'active' => true,
        'welcomeMessages' => [], // keyed by reason: adoption/shipping/health/general
        'welcomeFallback' => '',
        'firstMessageAck' => '', // sent once, right after the customer's first-ever message in a thread
        'reopenMessages' => [],  // keyed by reason
        'reopenFallback' => '',
        'reopenFirstMessageAck' => '', // Scenario B's own separate first-message-ack, fired when a done thread is reopened by a message
    ];
    if (!file_exists(CHAT_BOT_PROFILE_FILE)) return $defaults;
    // Concurrent-read safe: file_get_contents on a small JSON file is atomic
    // enough in practice for this use case (reads never partially-write).
    $data = json_decode((string)file_get_contents(CHAT_BOT_PROFILE_FILE), true);
    // WEBSITE-ISSUES TASK-19C (Claude, worker 19): a corrupt file gives the defaults (it used to recurse forever).
    if (!is_array($data) || !$data) return $defaults;

    $profile = array_merge($defaults, $data);
    $repair = false;
    foreach (['welcomeMessages', 'reopenMessages'] as $key) {
        $map = chatBotReasonMap($profile[$key]);
        // Only rewrite when the text really decoded, so nothing the admin typed is lost.
        if (is_string($profile[$key]) && $map) $repair = true;
        $profile[$key] = $map;
    }
    if ($repair) chatSaveBotProfile($profile);
    return $profile;
}

function chatSaveBotProfile($profile) {
    // Concurrent-write safe: LOCK_EX ensures two admins saving at the same
    // moment don't interleave and corrupt the file — one write fully
    // completes before the other's lock is granted.
    $json = json_encode($profile, JSON_PRETTY_PRINT);
    if ($json === false) return false; // WEBSITE-ISSUES TASK-19C (Claude, worker 19): never empty the file
    return file_put_contents(CHAT_BOT_PROFILE_FILE, $json, LOCK_EX) !== false;
}

/**
 * Substitutes the {name} placeholder in a bot message template with the
 * customer's actual first name. Called at SEND time (when the message is
 * about to be inserted for a specific customer), never at config-save time,
 * since the same template is reused across every customer who triggers it.
 * Falls back to "there" if no name is available (e.g. malformed data),
 * so a message never renders literally as "{name}" to a real customer.
 */
function chatBotSubstitute($template, $fullName) {
    $firstName = trim(explode(' ', trim($fullName))[0] ?? '');
    if ($firstName === '') $firstName = 'there';
    return str_replace('{name}', $firstName, $template);
}

// ============================================
// WEBSITE-ISSUES TASK-19A START (Claude, worker 19), issues 5 and 23: reopening a closed chat.
// ============================================
// bot_reopen_ack_pending marks a reopened chat whose first message has not had its bot reply yet.
// Added here if an existing database does not have it. Call before a transaction (ALTER commits).
function chatEnsureBotReopenColumn(PDO $db) {
    static $ready = null;
    if ($ready !== null) return $ready;
    try {
        $db->query('SELECT bot_reopen_ack_pending FROM chat_threads LIMIT 0');
        return $ready = true;
    } catch (PDOException $e) {
        try {
            if ($e->getCode() !== '42S22') throw $e; // 42S22: unknown column
            $db->exec('ALTER TABLE chat_threads ADD COLUMN bot_reopen_ack_pending TINYINT(1) NOT NULL DEFAULT 0');
            return $ready = true;
        } catch (PDOException $failed) {
            if ($failed->getCode() === '42S21') return $ready = true; // added by a parallel request
            error_log('chat: bot_reopen_ack_pending column unavailable: ' . $failed->getMessage());
            return $ready = false;
        }
    }
}

// Moves a closed chat back to Waiting. True only for the one request that made the change, so the
// team is told once and the bot speaks once. $reason replaces the chat's reason when given.
function chatReopenThread(PDO $db, $threadId, $reason = null) {
    $set = "status = 'waiting', assigned_admin_id = NULL, unread_for_admin = 1";
    $args = [];
    if (chatEnsureBotReopenColumn($db)) $set .= ', bot_reopen_ack_pending = 1';
    if ($reason !== null) {
        $set .= ', reason = ?';
        $args[] = $reason;
    }
    $args[] = $threadId;
    $stmt = $db->prepare("UPDATE chat_threads SET $set WHERE id = ? AND status = 'done'");
    $stmt->execute($args);
    return $stmt->rowCount() === 1;
}
// WEBSITE-ISSUES TASK-19A END

// ============================================
// AUTH — mirrors the existing admin dashboard's isAuthenticated() pattern
// (token stored in .env as ADMIN_TOKEN, compared against POST/header/session)
// ============================================
function chatIsAdminAuthenticated() {
    $env_file = __DIR__ . '/.env';
    if (!file_exists($env_file)) return false;
    preg_match('/ADMIN_TOKEN=(.+)/', file_get_contents($env_file), $m);
    $admin_token = isset($m[1]) ? trim($m[1]) : null;
    if (!$admin_token) return false;
    // WEBSITE-ISSUES TASK-28A (Claude, worker 28), issue 36: header only. A form field is never read.
    $provided = $_SERVER['HTTP_X_ADMIN_TOKEN'] ?? '';
    return $provided !== '' && hash_equals($admin_token, $provided);
}

function chatRequireAdmin() {
    if (!chatIsAdminAuthenticated()) {
        http_response_code(401);
        die(json_encode(['success' => false, 'error' => 'Unauthorized']));
    }
}

// Admin identity (per-tab selection, Section 8) is NOT validated as a security
// boundary here — it's an attribution control. We only confirm the chosen
// admin_id exists and is active, so a stale/deleted profile can't silently
// keep claiming chats.
function chatValidateAdminId($adminId) {
    if (!$adminId) return false;
    $stmt = chatDb()->prepare("SELECT id FROM chat_admin_profiles WHERE id = ? AND active = 1");
    $stmt->execute([$adminId]);
    return (bool)$stmt->fetch();
}

// ============================================
// HELPERS
// ============================================

// Unique, human-shareable chat ID with collision retry (Section 4 note)
function chatGenerateChatId() {
    $db = chatDb();
    do {
        $id = 'PC-' . strtoupper(bin2hex(random_bytes(4))); // PC-XXXXXXXX, 8 hex chars
        $stmt = $db->prepare("SELECT id FROM chat_threads WHERE chat_id = ?");
        $stmt->execute([$id]);
        $exists = (bool)$stmt->fetch();
    } while ($exists);
    return $id;
}

// Token for staged temp uploads (images/audio/video pre-message)
function chatGenerateUploadToken() {
    return bin2hex(random_bytes(16));
}

// Group ID shared by messages sent together in one Send action (grouped multi-media send)
function chatGenerateGroupId() {
    return bin2hex(random_bytes(12));
}

function chatJsonInput() {
    $raw = file_get_contents('php://input');
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

// CHAT-ISSUES TASK-2C (Claude), issue 43: refuse non-text fields instead of crashing on them.
function chatRequireTextFields($input, array $names) {
    foreach ($names as $name) {
        if (isset($input[$name]) && !is_string($input[$name])) {
            chatRespond(['success' => false, 'error' => 'Invalid value for ' . $name . '.'], 400);
        }
    }
}

function chatRespond($payload, $httpCode = 200) {
    http_response_code($httpCode);
    echo json_encode($payload);
    exit;
}

// Move a staged temp file into its permanent location. Tries the fast path
// (rename, same filesystem) first; falls back to copy+unlink if that fails,
// since some hosting setups don't guarantee temp/final dirs share a
// filesystem and rename() can silently fail across mount points.
function chatMoveStagedFile($from, $to) {
    if (@rename($from, $to)) {
        return true;
    }
    if (@copy($from, $to)) {
        @unlink($from);
        return true;
    }
    return false;
}

function chatValidEmail($email) {
    return filter_var($email, FILTER_VALIDATE_EMAIL) !== false;
}

// WEBSITE-ISSUES TASK-28A (Claude, worker 28) START, issue 34: a staged upload belongs to the side and chat that
// made it. The owner is written to the upload's .json sidecar and checked before it is attached.
function chatStagedOwner($side, $chatId) {
    return $side . ':' . strtoupper($chatId); // $side is 'user' or 'admin'
}

// Resolve a staged upload token to its temp file path. Used by both
// chat-send.php and chat-admin-reply.php — kept here, shared, rather than
// duplicated in each, so the two can't silently drift apart.
// Returns null for an unknown token and for another owner's token alike, so a refusal tells
// the caller nothing about other chats.
function chatResolveStagedToken($token, $owner) {
    // The exact shape chatGenerateUploadToken() makes. Without this, glob() would accept "*".
    if (!is_string($token) || !preg_match('/^[a-f0-9]{32}$/D', $token)) return null;
    $meta = json_decode((string)@file_get_contents(CHAT_UPLOAD_TEMP_DIR . $token . '.json'), true);
    if (!is_array($meta) || !hash_equals($owner, (string)($meta['owner'] ?? ''))) return null;
    $matches = glob(CHAT_UPLOAD_TEMP_DIR . $token . '.*');
    // exclude the .json sidecar itself
    $matches = array_values(array_filter($matches, fn($f) => !str_ends_with($f, '.json')));
    return $matches[0] ?? null;
}
// WEBSITE-ISSUES TASK-28A (Claude, worker 28) END

function chatValidReason($reason) {
    return array_key_exists($reason, CHAT_REASONS);
}

// AP4-TASK-3 START — validates a submitted language code against the
// supported list; mirrors chatValidReason() above exactly so callers never
// have to special-case one vs. the other.
function chatValidLanguage($lang) {
    return array_key_exists($lang, CHAT_SUPPORTED_LANGUAGES);
}
// AP4-TASK-3 END

// CHAT-ISSUES TASK-8B (Claude) START, issue 42: longest text a customer can send or edit to.
// Counted in characters (not bytes), the same way chat-widget.js counts them.
if (!defined('CHAT_MESSAGE_MAX_CHARS')) define('CHAT_MESSAGE_MAX_CHARS', 4000);
function chatTextTooLong($text) {
    $length = function_exists('mb_strlen') ? mb_strlen($text, 'UTF-8') : preg_match_all('/./su', $text);
    return $length > CHAT_MESSAGE_MAX_CHARS;
}
function chatTooLongError() {
    return 'Messages are limited to ' . number_format(CHAT_MESSAGE_MAX_CHARS) . ' characters. Please shorten it or send it in parts.';
}
// CHAT-ISSUES TASK-8B (Claude) END

// CHAT-ISSUES TASK-8C (Claude), issue 23: the only message fields a customer may receive.
// original_body and deleted_at are deliberately not listed.
function chatCustomerMessage(array $row) {
    static $allowed = ['id', 'from_type', 'admin_id', 'msg_type', 'body', 'media_path', 'media_url', 'media_placeholder',
        'status', 'reply_to_id', 'reaction', 'group_id', 'edited_at', 'transcript', 'transcript_status',
        'created_at', 'admin_name', 'admin_position', 'admin_photo', 'admin_blue_check'];
    return array_intersect_key($row, array_flip($allowed));
}

// WEBSITE-ISSUES TASK-16A (Claude, worker 16) START, issue 1: edits and deletions are events in
// chat_events, so both pollers can report them to an already open chat. The event stores only the
// message id; the text is read from the message row when polled.

// Upgrades an existing chat_events table. Safe to re-run. The column is added last, so when it
// exists the two new event types exist too.
function chatEnsureMessageEventSchema(PDO $db) {
    $type = $db->query("SHOW COLUMNS FROM chat_events LIKE 'event_type'")->fetch();
    if ($type && strpos($type['Type'], "'message_deleted'") === false) {
        $db->exec("ALTER TABLE chat_events MODIFY event_type
            ENUM('admin_joined','admin_left_done','ticket_closed','message_edited','message_deleted') NOT NULL");
    }
    if (!$db->query("SHOW COLUMNS FROM chat_events LIKE 'message_id'")->fetch()) {
        $db->exec("ALTER TABLE chat_events ADD COLUMN message_id INT NULL");
    }
}

// Never throws: the edit or deletion is already saved when this runs. A database that chat-setup.php
// has not been re-run against is upgraded on the first failed insert.
function chatRecordMessageEvent(PDO $db, $threadId, $eventType, $messageId, $adminId = null) {
    for ($attempt = 1; $attempt <= 2; $attempt++) {
        try {
            $db->prepare("INSERT INTO chat_events (thread_id, event_type, admin_id, message_id) VALUES (?, ?, ?, ?)")
               ->execute([$threadId, $eventType, $adminId ?: null, $messageId]);
            return true;
        } catch (PDOException $e) {
            if ($attempt === 2) {
                error_log('Chat message event not recorded: ' . $e->getMessage());
                return false;
            }
            try {
                chatEnsureMessageEventSchema($db);
            } catch (PDOException $schemaError) {
                error_log('Chat events upgrade failed: ' . $schemaError->getMessage());
            }
        }
    }
    return false;
}

// Adds the current message to each edit event. A message that has since been deleted is reported as
// deleted, with no text. Customers only receive the columns allowed by chatCustomerMessage().
function chatAttachEventMessages(PDO $db, $threadId, array $events, $forCustomer) {
    $ids = [];
    foreach ($events as $event) {
        if (!empty($event['message_id'])) $ids[(int)$event['message_id']] = true;
    }
    if (!$ids) return $events;

    $marks = implode(',', array_fill(0, count($ids), '?'));
    $stmt = $db->prepare(
        "SELECT m.*, a.name AS admin_name, a.position AS admin_position, a.photo_url AS admin_photo, a.blue_check AS admin_blue_check
         FROM chat_messages m
         LEFT JOIN chat_admin_profiles a ON a.id = m.admin_id
         WHERE m.thread_id = ? AND m.id IN ($marks)"
    );
    $stmt->execute(array_merge([$threadId], array_keys($ids)));
    $rows = [];
    foreach ($stmt->fetchAll() as $row) $rows[(int)$row['id']] = $row;

    foreach ($events as &$event) {
        if (empty($event['message_id'])) continue;
        $row = $rows[(int)$event['message_id']] ?? null;
        if (!$row || $row['deleted_at']) {
            $event['event_type'] = 'message_deleted';
            continue;
        }
        $row = chatAddMediaUrls([$row])[0];
        $event['message'] = $forCustomer ? chatCustomerMessage($row) : $row;
    }
    unset($event);
    return $events;
}
// WEBSITE-ISSUES TASK-16A END

// CHAT-ISSUES TASK-1A (Claude), issue 8: called by chat-lock.php, the admin claim/reply
// endpoints and both upload endpoints, but was never defined (fatal error).
// REMOTE_ADDR only: forwarded-for headers can be forged by the caller.
if (!function_exists('chatClientIp')) {
    function chatClientIp() {
        return $_SERVER['REMOTE_ADDR'] ?? 'unknown';
    }
}

// ============================================
// RATE LIMITING — sliding window backed by chat_rate_limits
// ============================================
function chatCheckRateLimit($key, $maxAttempts, $windowSeconds) {
    // CHAT-ISSUES TASK-2C (Claude), issue 25: each step is a single statement, so parallel requests
    // cannot pass the limit or collide on the first insert.
    $db = chatDb();
    $db->prepare("INSERT IGNORE INTO chat_rate_limits (rate_key, attempts, window_start) VALUES (?, 0, NOW())")
       ->execute([$key]);
    $window = (int)$windowSeconds;
    $expired = "(window_start IS NULL OR window_start < NOW() - INTERVAL $window SECOND)";
    // attempts is assigned first, while window_start still holds its old value.
    $stmt = $db->prepare("UPDATE chat_rate_limits
        SET attempts = IF($expired, 1, attempts + 1), window_start = IF($expired, NOW(), window_start)
        WHERE rate_key = ? AND ($expired OR attempts < ?)");
    $stmt->execute([$key, (int)$maxAttempts]);
    return $stmt->rowCount() > 0;
}
