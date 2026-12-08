<?php
/**
 * merchant-chat-upload-image.php
 *
 * TASK-C5 START
 *
 * Stages ONE image before it is attached to a message by
 * merchant-chat-send.php. Cloned pattern: chat-upload-temp.php's image
 * branch (validate, random token filename, JSON sidecar, 2h expiry,
 * probabilistic cleanup). The audio/video branches and the `kind` parameter
 * are removed entirely: this endpoint can only ever stage an image.
 *
 * Differences from chat-upload-temp.php:
 *   - requires a verified token (that file has no auth);
 *   - records WHO staged the file in the sidecar, and merchant-chat-send.php
 *     only accepts a staging token for the principal that created it;
 *   - the file extension comes from the sniffed MIME type, never from the
 *     client's filename.
 *
 * TASK C4 HOOK: image moderation attaches at merchant-chat-send.php, where a
 * staged file becomes a message (merchantChatResolveStagedImage), and at
 * merchant-chat-media.php, which is the only way a recipient can read it.
 *
 * POST multipart: file   (token in X-Merchant-Chat-Token header or sessionToken field)
 */

require_once __DIR__ . '/merchant-chat-config.php';

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    merchantChatRespond(['success' => false, 'error' => 'POST required'], 405);
}

$principal = merchantChatRequireAuth();

if (empty($_FILES['file'])) {
    merchantChatRespond(['success' => false, 'error' => 'No file provided'], 400);
}
$file = $_FILES['file'];

if ($file['error'] !== UPLOAD_ERR_OK) {
    $errors = [
        UPLOAD_ERR_INI_SIZE   => 'File exceeds server max upload size',
        UPLOAD_ERR_FORM_SIZE  => 'File exceeds form max size',
        UPLOAD_ERR_PARTIAL    => 'File partially uploaded',
        UPLOAD_ERR_NO_FILE    => 'No file selected',
        UPLOAD_ERR_NO_TMP_DIR => 'Server temp directory missing',
        UPLOAD_ERR_CANT_WRITE => 'Server could not write file',
        UPLOAD_ERR_EXTENSION  => 'Upload blocked by server configuration',
    ];
    merchantChatRespond(['success' => false, 'error' => $errors[$file['error']] ?? 'Unknown upload error'], 400);
}
if ($file['size'] > MERCHANT_CHAT_IMAGE_MAX_BYTES) {
    merchantChatRespond(['success' => false, 'error' => 'File too large. Max: ' . round(MERCHANT_CHAT_IMAGE_MAX_BYTES / 1048576) . 'MB'], 413);
}

// Sniff the real MIME type from the bytes, not the client's claim.
$finfo = finfo_open(FILEINFO_MIME_TYPE);
$mime = finfo_file($finfo, $file['tmp_name']);
finfo_close($finfo);
if (!isset(MERCHANT_CHAT_IMAGE_ALLOWED_MIME[$mime])) {
    merchantChatRespond(['success' => false, 'error' => 'Only JPG, PNG, WebP or GIF images are allowed'], 415);
}
$ext = MERCHANT_CHAT_IMAGE_ALLOWED_MIME[$mime];

if (!is_dir(MERCHANT_CHAT_UPLOAD_TEMP_DIR)) @mkdir(MERCHANT_CHAT_UPLOAD_TEMP_DIR, 0755, true);

$token = bin2hex(random_bytes(16)); // 32 hex chars, the shape merchantChatValidStageToken() enforces
$tempPath = MERCHANT_CHAT_UPLOAD_TEMP_DIR . $token . '.' . $ext;
if (!is_uploaded_file($file['tmp_name']) || !move_uploaded_file($file['tmp_name'], $tempPath)) {
    merchantChatRespond(['success' => false, 'error' => 'Failed to save file'], 500);
}
@chmod($tempPath, 0644);

@file_put_contents(MERCHANT_CHAT_UPLOAD_TEMP_DIR . $token . '.json', json_encode([
    'token'      => $token,
    'extension'  => $ext,
    'mime'       => $mime,
    'size'       => $file['size'],
    'uploadedBy' => $principal['type'] . ':' . $principal['id'],
    'created_at' => merchantChatNow(),
    'expires_at' => merchantChatNow(7200), // 2 hours, same convention as the admin chat upload
]));

// Probabilistic cleanup of expired staged uploads (1% of requests), run
// before the response because merchantChatRespond() exits.
if (rand(1, 100) <= 1) {
    foreach (glob(MERCHANT_CHAT_UPLOAD_TEMP_DIR . '*.json') ?: [] as $metaFile) {
        $meta = json_decode((string)@file_get_contents($metaFile), true);
        if (!empty($meta['expires_at']) && strtotime($meta['expires_at'] . ' UTC') < time()) {
            foreach (glob(substr($metaFile, 0, -5) . '.*') ?: [] as $f) @unlink($f);
        }
    }
}

merchantChatRespond(['success' => true, 'token' => $token, 'name' => basename($file['name']), 'size' => (int)$file['size']]);

/* TASK-C5 END */
