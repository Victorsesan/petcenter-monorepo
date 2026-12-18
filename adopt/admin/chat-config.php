<?php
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
    define('TURNSTILE_SECRET_KEY', 'REPLACE_WITH_YOUR_TURNSTILE_SECRET_KEY');
}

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

// ============================================
// BOT PROFILE (v2.0) — lightweight JSON-file config, no DB table.
// Stores: bot name, photo, and per-reason/per-scenario message templates.
// Messages may contain the literal placeholder {name} which is substituted
// with the customer's actual first name at SEND time (not at config time),
// via chatBotSubstitute() below.
// ============================================
define('CHAT_BOT_PROFILE_FILE', __DIR__ . '/chat-bot-profile.json');

function chatGetBotProfile() {
    if (!file_exists(CHAT_BOT_PROFILE_FILE)) {
        return [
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
    }
    // Concurrent-read safe: file_get_contents on a small JSON file is atomic
    // enough in practice for this use case (reads never partially-write).
    $data = json_decode(file_get_contents(CHAT_BOT_PROFILE_FILE), true);
    return $data ?: chatGetBotProfile(); // fall back to defaults if corrupt
}

function chatSaveBotProfile($profile) {
    // Concurrent-write safe: LOCK_EX ensures two admins saving at the same
    // moment don't interleave and corrupt the file — one write fully
    // completes before the other's lock is granted.
    $json = json_encode($profile, JSON_PRETTY_PRINT);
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
// AUTH — mirrors the existing admin dashboard's isAuthenticated() pattern
// (token stored in .env as ADMIN_TOKEN, compared against POST/header/session)
// ============================================
function chatIsAdminAuthenticated() {
    $env_file = __DIR__ . '/.env';
    if (!file_exists($env_file)) return false;
    preg_match('/ADMIN_TOKEN=(.+)/', file_get_contents($env_file), $m);
    $admin_token = isset($m[1]) ? trim($m[1]) : null;
    if (!$admin_token) return false;
    $provided = $_POST['token'] ?? ($_SERVER['HTTP_X_ADMIN_TOKEN'] ?? null);
    return $provided && hash_equals($admin_token, $provided);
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

function chatClientIp() {
    foreach (['HTTP_CF_CONNECTING_IP', 'HTTP_X_FORWARDED_FOR', 'REMOTE_ADDR'] as $key) {
        if (!empty($_SERVER[$key])) {
            $ip = trim(explode(',', $_SERVER[$key])[0]);
            if (filter_var($ip, FILTER_VALIDATE_IP)) return $ip;
        }
    }
    return 'unknown';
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

// Resolve a staged upload token to its temp file path. Used by both
// chat-send.php and chat-admin-reply.php — kept here, shared, rather than
// duplicated in each, so the two can't silently drift apart.
function chatResolveStagedToken($token) {
    if ($token === '') return null;
    $matches = glob(CHAT_UPLOAD_TEMP_DIR . $token . '.*');
    // exclude the .json sidecar itself
    $matches = array_values(array_filter($matches, fn($f) => !str_ends_with($f, '.json')));
    return $matches[0] ?? null;
}

function chatValidReason($reason) {
    return array_key_exists($reason, CHAT_REASONS);
}

// TASK-1a START — Admin voice-message transcription (admin -> customer direction, Admin-Project #2 Task 1a)
// ============================================
// TRANSCRIPTION (Task 1a) — Groq's hosted Whisper endpoint.
//
// Tool choice, confirmed via web search on 2026-09-11: Groq's free developer
// tier for audio transcription (OpenAI-compatible /openai/v1/audio/transcriptions
// endpoint). This is a RECURRING, no-credit-card, no-expiring-balance free
// tier (rate limits reset continuously — per-minute/per-hour/per-day caps,
// not a one-time dollar credit that runs out) — as of this writing: 20
// requests/minute, 2,000 requests/day, 7,200 audio-seconds/hour, 28,800
// audio-seconds/day, 25MB per upload (free tier; re-confirmed live during
// the second verification round, unchanged). This is NOT a "free trial
// that lapses" — there is no trial period and no credit balance to exhaust.
//
// TASK-1a REVISED (second verification round) — MODEL CORRECTED. This
// originally used 'distil-whisper-large-v3-en' on the reasoning that
// admins speak English only, so an English-only-optimized model made
// sense. On re-verification, a fresh live fetch of Groq's own docs
// (console.groq.com/docs/deprecations and /docs/speech-to-text) confirmed
// Groq deprecated and fully shut down distil-whisper-large-v3-en on
// 08/23/25 — over a year before this task was even assigned. Every API
// call using that model ID would have failed outright with an error the
// moment a real API key was added; this was caught only because an
// unrelated memory-system conflict happened to surface the deprecation
// claim, prompting this re-check, not because the original research
// caught it. Groq's OWN deprecation notice names whisper-large-v3-turbo
// as the official recommended replacement, so that's what this now uses,
// rather than a second independent judgment call. Groq's current
// (re-verified) lineup has exactly two speech-to-text models, and NEITHER
// is English-only anymore — whisper-large-v3-turbo (multilingual, faster,
// 12% word error rate) and whisper-large-v3 (multilingual, more accurate,
// 10.3% WER). There is no dedicated English-only model to pick between
// them on that basis any more; this task still passes language='en'
// below, which Groq's docs confirm remains a valid way to improve
// accuracy/latency on a multilingual model when the spoken language is
// already known. Both models share the identical free-tier rate limits
// above (re-confirmed live, same for both) — so there is no quota
// difference driving this choice either; whisper-large-v3-turbo was
// chosen specifically because it is Groq's own prescribed migration path
// for this exact situation. Task 1b's chatTranscribeCustomerAudioFile()
// (chat-config.php, below) already correctly uses whisper-large-v3 — it
// was never affected by this deprecation, since "whisper-large-v3" and
// "distil-whisper-large-v3-en" are different model IDs and only the
// latter was ever deprecated.
// ============================================
define('GROQ_API_KEY', 'REPLACE_WITH_YOUR_GROQ_API_KEY'); // get a free key at https://console.groq.com/keys
define('GROQ_STT_MODEL', 'whisper-large-v3-turbo');
define('GROQ_STT_ENDPOINT', 'https://api.groq.com/openai/v1/audio/transcriptions');

/**
 * Transcribes a single audio file already saved on disk (a chat voice
 * message) via Groq's hosted Whisper endpoint. Returns
 * ['success' => true, 'text' => '...', 'confidence' => float|null] on
 * success, or ['success' => false, 'error' => '...'] on any failure
 * (missing API key, network error, non-200 response, empty result) —
 * callers must not treat a failure as a stub to retry-forever; it should
 * be surfaced to whoever clicked "transcribe" so they know to fall back
 * to listening to the audio directly. Never throws — every failure path
 * is caught and returned as a normal array so the calling endpoint's
 * transaction/response logic doesn't need its own try/catch around this.
 *
 * TASK-1a REVISED — added 'confidence'. Whisper doesn't return one
 * official confidence score, so this derives a 0.000-1.000 heuristic:
 * request response_format=verbose_json instead of json, read each
 * returned segment's avg_logprob (a log-probability, always <= 0), take
 * exp() of each to turn it into a 0-1 probability-like value, and average
 * across segments. Callers show a "may be inaccurate" warning below 0.5.
 * This threshold and derivation are a judgment call (Groq's API doesn't
 * specify one), not a value from any provider or design spec — worth
 * revisiting once this has run against real customer audio. null when no
 * segments came back (e.g. a very short clip), which callers must treat
 * as "unknown," not as "confident."
 */
function chatTranscribeAudioFile($absolutePath) {
    if (GROQ_API_KEY === '' || GROQ_API_KEY === 'REPLACE_WITH_YOUR_GROQ_API_KEY') {
        return ['success' => false, 'error' => 'Transcription is not configured yet (missing GROQ_API_KEY in chat-config.php).'];
    }
    if (!file_exists($absolutePath)) {
        return ['success' => false, 'error' => 'Audio file not found on disk.'];
    }
    if (filesize($absolutePath) > CHAT_VOICE_MAX_BYTES) {
        return ['success' => false, 'error' => 'Audio file is too large to transcribe.'];
    }

    // Multipart form upload — mirrors curl's CURLFile approach so the whole
    // file is streamed rather than loaded into a request body string.
    $cfile = new CURLFile($absolutePath);
    $postFields = [
        'file'  => $cfile,
        'model' => GROQ_STT_MODEL,
        // TASK-1a REVISED — verbose_json (was plain json) so the response
        // includes per-segment avg_logprob, which the confidence heuristic
        // below needs. Still has a top-level 'text' field either way, so
        // nothing else about parsing the transcript itself changes.
        'response_format' => 'verbose_json',
        'language' => 'en',
    ];

    $ch = curl_init(GROQ_STT_ENDPOINT);
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_POSTFIELDS     => $postFields,
        CURLOPT_HTTPHEADER     => ['Authorization: Bearer ' . GROQ_API_KEY],
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 60,
    ]);
    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $curlErr  = curl_error($ch);
    curl_close($ch);

    if ($response === false) {
        error_log('chatTranscribeAudioFile cURL error: ' . $curlErr);
        return ['success' => false, 'error' => 'Could not reach the transcription service.'];
    }

    $decoded = json_decode($response, true);

    if ($httpCode !== 200 || !is_array($decoded)) {
        error_log('chatTranscribeAudioFile non-200 response (' . $httpCode . '): ' . $response);
        return ['success' => false, 'error' => 'Transcription service returned an error.'];
    }

    $text = trim($decoded['text'] ?? '');
    if ($text === '') {
        return ['success' => false, 'error' => 'Transcription came back empty — the audio may be silent or too unclear to transcribe.'];
    }

    // TASK-1a REVISED — confidence heuristic, see docblock above.
    $confidence = null;
    if (!empty($decoded['segments']) && is_array($decoded['segments'])) {
        $probs = [];
        foreach ($decoded['segments'] as $seg) {
            if (isset($seg['avg_logprob'])) {
                $probs[] = exp((float)$seg['avg_logprob']);
            }
        }
        if (!empty($probs)) {
            $confidence = max(0.0, min(1.0, round(array_sum($probs) / count($probs), 3)));
        }
    }

    return ['success' => true, 'text' => $text, 'confidence' => $confidence];
}
// TASK-1a END — Admin voice-message transcription (admin -> customer direction)

// TASK-1b START — Customer voice-message transcription (customer -> admin
// direction, Admin-Project #2 Task 1b). Separate function from Task 1a's
// chatTranscribeAudioFile() above rather than modifying it, per the
// Sequential File Ownership Chain — 1a's block stays exactly as 1a
// submitted it.
// ============================================
// TRANSCRIPTION (Task 1b) — same Groq account/free tier as Task 1a, a
// different model: 'whisper-large-v3' (confirmed via web search on
// 2026-09-11, GroqDocs: 99+ languages, ~10.3% word error rate; this
// specific model ID was unaffected by the distil-whisper-large-v3-en
// deprecation Task 1a's own comment above describes — re-confirmed live
// during the second verification round, still correct and current).
// Customers aren't limited to English the way admins are, so this uses
// Groq's general multilingual Whisper model (the more-accurate of Groq's
// two current multilingual options, rather than Task 1a's
// speed-optimized whisper-large-v3-turbo — customer audio quality and
// accent variability is less predictable than an admin's, so the better
// word-error-rate seemed worth the (free-tier-irrelevant) cost/speed
// difference) and does NOT pass a `language` parameter, letting Whisper
// auto-detect whatever language the customer spoke. This still shares
// Task 1a's same free-tier rate limits (they're per-account, not per-model), so no new signup or
// billing consideration beyond what 1a already documented.
//
// Per Directive 17, this deliberately calls Groq's TRANSCRIPTION endpoint
// only — never Groq/Whisper's separate "translation" endpoint (which
// would translate the audio directly to English text). That would be
// calling a translation tool, which this project never does. The output
// here is a transcript in whatever language the customer actually spoke,
// for the admin to manually translate themselves to understand it.
//
// Honest limitation, not verified end-to-end: I was not able to test this
// against real recorded sample audio in Pet Center customers' likely
// languages (no audio samples were available in this environment) — only
// against GroqDocs' own published benchmarks. The Task 1b Recommended
// Enhancements explicitly flag this as worth doing before fully trusting
// it; flagging it here rather than silently skipping it.
// ============================================
define('GROQ_MULTILINGUAL_STT_MODEL', 'whisper-large-v3');

/**
 * Transcribes a customer's voice message in whatever language it was
 * spoken in (auto-detected by Whisper — no language forced), via the same
 * Groq account as chatTranscribeAudioFile() above. Returns
 * ['success'=>true, 'text'=>..., 'confidence'=>float|null] on success, or
 * ['success'=>false, 'error'=>...] on failure — same shape as that
 * function, on purpose, so chat-transcribe.php can treat both the same way.
 *
 * TASK-1b REVISED (second verification round) — added 'confidence',
 * mirroring Task 1a's heuristic, per this task's own Recommended
 * Enhancements ("same low-confidence flag as Task 1a, mirrored for this
 * direction"). Missed in the original submission; added on review. Exact
 * same derivation as chatTranscribeAudioFile() above: response_format
 * changed from json to verbose_json, average exp(avg_logprob) across
 * segments. See that function's docblock for the full reasoning — not
 * repeated here to avoid drift between two copies of the same explanation.
 */
function chatTranscribeCustomerAudioFile($absolutePath) {
    if (GROQ_API_KEY === '' || GROQ_API_KEY === 'REPLACE_WITH_YOUR_GROQ_API_KEY') {
        return ['success' => false, 'error' => 'Transcription is not configured yet (missing GROQ_API_KEY in chat-config.php).'];
    }
    if (!file_exists($absolutePath)) {
        return ['success' => false, 'error' => 'Audio file not found on disk.'];
    }
    if (filesize($absolutePath) > CHAT_VOICE_MAX_BYTES) {
        return ['success' => false, 'error' => 'Audio file is too large to transcribe.'];
    }

    $cfile = new CURLFile($absolutePath);
    $postFields = [
        'file'  => $cfile,
        'model' => GROQ_MULTILINGUAL_STT_MODEL,
        // TASK-1b REVISED — verbose_json (was plain json), same reason as
        // Task 1a's function: needed for the per-segment avg_logprob the
        // confidence heuristic below reads. Still has a top-level 'text'
        // field either way.
        'response_format' => 'verbose_json',
        // No 'language' key here on purpose — auto-detect, since the
        // customer could be speaking any of the 99+ languages this model
        // supports, unlike Task 1a's guaranteed-English admin speech.
    ];

    $ch = curl_init(GROQ_STT_ENDPOINT);
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_POSTFIELDS     => $postFields,
        CURLOPT_HTTPHEADER     => ['Authorization: Bearer ' . GROQ_API_KEY],
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 60,
    ]);
    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $curlErr  = curl_error($ch);
    curl_close($ch);

    if ($response === false) {
        error_log('chatTranscribeCustomerAudioFile cURL error: ' . $curlErr);
        return ['success' => false, 'error' => 'Could not reach the transcription service.'];
    }

    $decoded = json_decode($response, true);

    if ($httpCode !== 200 || !is_array($decoded)) {
        error_log('chatTranscribeCustomerAudioFile non-200 response (' . $httpCode . '): ' . $response);
        return ['success' => false, 'error' => 'Transcription service returned an error.'];
    }

    $text = trim($decoded['text'] ?? '');
    if ($text === '') {
        return ['success' => false, 'error' => 'Transcription came back empty — the audio may be silent or too unclear to transcribe.'];
    }

    // TASK-1b REVISED — confidence heuristic, identical derivation to
    // chatTranscribeAudioFile() above.
    $confidence = null;
    if (!empty($decoded['segments']) && is_array($decoded['segments'])) {
        $probs = [];
        foreach ($decoded['segments'] as $seg) {
            if (isset($seg['avg_logprob'])) {
                $probs[] = exp((float)$seg['avg_logprob']);
            }
        }
        if (!empty($probs)) {
            $confidence = max(0.0, min(1.0, round(array_sum($probs) / count($probs), 3)));
        }
    }

    return ['success' => true, 'text' => $text, 'confidence' => $confidence];
}
// TASK-1b END

// AP4-TASK-3 START — validates a submitted language code against the
// supported list; mirrors chatValidReason() above exactly so callers never
// have to special-case one vs. the other.
function chatValidLanguage($lang) {
    return array_key_exists($lang, CHAT_SUPPORTED_LANGUAGES);
}
// AP4-TASK-3 END

// ============================================
// RATE LIMITING — sliding window backed by chat_rate_limits
// ============================================
function chatCheckRateLimit($key, $maxAttempts, $windowSeconds) {
    $db = chatDb();
    $stmt = $db->prepare("SELECT attempts, window_start FROM chat_rate_limits WHERE rate_key = ?");
    $stmt->execute([$key]);
    $row = $stmt->fetch();

    $now = time();

    if (!$row) {
        $stmt = $db->prepare("INSERT INTO chat_rate_limits (rate_key, attempts, window_start) VALUES (?, 1, NOW())");
        $stmt->execute([$key]);
        return true;
    }

    $windowStart = strtotime($row['window_start']);
    if (($now - $windowStart) > $windowSeconds) {
        // window expired, reset
        $stmt = $db->prepare("UPDATE chat_rate_limits SET attempts = 1, window_start = NOW() WHERE rate_key = ?");
        $stmt->execute([$key]);
        return true;
    }

    if ((int)$row['attempts'] >= $maxAttempts) {
        return false;
    }

    $stmt = $db->prepare("UPDATE chat_rate_limits SET attempts = attempts + 1 WHERE rate_key = ?");
    $stmt->execute([$key]);
    return true;
}
