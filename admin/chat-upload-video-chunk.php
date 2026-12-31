<?php
require_once __DIR__ . '/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * chat-upload-video-chunk.php
 *
 * Chunked video upload endpoint for the chat widget (both customer and admin
 * sides). Mirrors upload-video-chunk.php's mechanism but saves into the
 * chat-uploads-temp/ staging area using the token pattern, so chat-send.php
 * and chat-admin-reply.php can find and move it to chat-media/{chatId}/ on send.
 *
 * The VideoUploadManager.js handles chunking on the admin side.
 * The chat widget's built-in uploadVideoChunked() handles it on the public side.
 */

error_reporting(0);
@ini_set('display_errors', 0);
header('Content-Type: application/json');

require_once __DIR__ . '/chat-config.php';
/* TASK-1 START — session-token base layer */
require_once __DIR__ . '/includes/chat-auth.php';
/* TASK-1 END */

$action    = $_POST['action'] ?? 'upload';
$uploadId  = $_POST['uploadId'] ?? '';
$sessionId = $_POST['sessionId'] ?? '';

if (!$uploadId) {
    echo json_encode(['success' => false, 'error' => 'Missing uploadId']);
    exit;
}

/* WEBSITE-ISSUES TASK-28A (Claude, worker 28) START, issue 34: same rule as chat-upload-temp.php. Every chunk
   and the finalize step belong to one chat: the admin names the open chat, a customer proves the
   session (TASK-1). */
chatRequireTextFields($_POST, ['chatId', 'sessionToken', 'uploadId', 'sessionId']);
$uploadChatId = trim($_POST['chatId'] ?? '');
if (chatIsAdminAuthenticated()) {
    if ($uploadChatId === '') {
        chatRespond(['success' => false, 'error' => 'chatId is required. Reload the dashboard and try again.'], 400);
    }
    $uploadOwner = chatStagedOwner('admin', $uploadChatId);
    log_audit('admin', 'chat-upload-video-chunk', $action . '_admin');
} else {
    chatRequireSessionToken($uploadChatId, trim($_POST['sessionToken'] ?? ''));
    $uploadOwner = chatStagedOwner('user', $uploadChatId);
    log_audit($uploadChatId, 'chat-upload-video-chunk', $action);
}
/* WEBSITE-ISSUES TASK-28A (Claude, worker 28) END */

$chunkDir = CHAT_UPLOAD_TEMP_DIR . 'chunks/';
if (!is_dir($chunkDir)) @mkdir($chunkDir, 0755, true);

// CHAT-ISSUES TASK-9A (Claude), issue 33: an id with no usable characters would point at chunks/ itself.
$sessionName = preg_replace('/[^A-Za-z0-9_\-]/', '', $sessionId ?: $uploadId);
if ($sessionName === '') {
    chatRespond(['success' => false, 'error' => 'Invalid uploadId'], 400);
}
$sessionDir = $chunkDir . $sessionName;
if (!is_dir($sessionDir)) @mkdir($sessionDir, 0755, true);

// WEBSITE-ISSUES TASK-28A (Claude, worker 28), issue 34: the first request owns the upload. 'x' mode
// creates the file only if it is missing, so two chats cannot both claim one upload.
$ownerFile = $sessionDir . '/owner.txt';
if ($handle = @fopen($ownerFile, 'x')) {
    fwrite($handle, $uploadOwner);
    fclose($handle);
} elseif (@file_get_contents($ownerFile) !== $uploadOwner) {
    chatRespond(['success' => false, 'error' => 'This upload belongs to another chat.'], 403);
}

// CHAT-ISSUES TASK-9A (Claude) START, issue 33: total size and real file type.
define('CHAT_VIDEO_REAL_MIME', ['video/mp4', 'video/x-m4v', 'video/quicktime', 'video/webm', 'video/x-matroska',
    'video/ogg', 'application/ogg', 'video/x-msvideo', 'video/avi', 'video/vnd.avi', 'video/msvideo',
    'video/mpeg', 'video/3gpp', 'video/3gpp2']);

function chatDiscardUpload($sessionDir) {
    foreach (glob($sessionDir . '/*') ?: [] as $f) @unlink($f);
    @rmdir($sessionDir);
}

function chatRefuseVideo($sessionDir, $error, $status) {
    chatDiscardUpload($sessionDir);
    chatRespond(['success' => false, 'error' => $error], $status);
}

function chatVideoTooLargeMessage() {
    return 'Video too large. Max: ' . round(CHAT_VIDEO_MAX_BYTES / 1024 / 1024) . 'MB';
}
// CHAT-ISSUES TASK-9A (Claude) END

// ── UPLOAD CHUNK ─────────────────────────────────────────────────────────────
if ($action === 'upload') {
    if (!isset($_FILES['chunk'])) {
        echo json_encode(['success' => false, 'error' => 'No chunk provided']);
        exit;
    }

    $chunkIndex  = (int)($_POST['chunkIndex'] ?? -1);
    $totalChunks = (int)($_POST['totalChunks'] ?? 0);
    $fileName    = basename($_POST['fileName'] ?? 'video.mp4');
    $fileSize    = (int)($_POST['fileSize'] ?? 0);

    if ($chunkIndex < 0 || $totalChunks <= 0) {
        echo json_encode(['success' => false, 'error' => 'Invalid chunk parameters']);
        exit;
    }

    // Store filename for finalize
    file_put_contents($sessionDir . '/filename.txt', $fileName);

    $chunk = $_FILES['chunk'];
    if ($chunk['error'] !== UPLOAD_ERR_OK) {
        echo json_encode(['success' => false, 'error' => 'Chunk upload error: ' . $chunk['error']]);
        exit;
    }

    if ($chunk['size'] > 6 * 1024 * 1024) {
        echo json_encode(['success' => false, 'error' => 'Chunk too large (max 6MB per chunk)']);
        exit;
    }

    $chunkFile = $sessionDir . '/chunk_' . str_pad($chunkIndex, 4, '0', STR_PAD_LEFT);
    // CHAT-ISSUES TASK-9A (Claude), issue 33: stop as soon as the stored chunks would pass the limit.
    $storedBytes = 0;
    foreach (glob($sessionDir . '/chunk_*') ?: [] as $f) {
        if ($f !== $chunkFile) $storedBytes += filesize($f);
    }
    if ($storedBytes + $chunk['size'] > CHAT_VIDEO_MAX_BYTES) {
        chatRefuseVideo($sessionDir, chatVideoTooLargeMessage(), 413);
    }
    if (!move_uploaded_file($chunk['tmp_name'], $chunkFile)) {
        echo json_encode(['success' => false, 'error' => 'Failed to save chunk']);
        exit;
    }

    $uploaded = count(glob($sessionDir . '/chunk_*'));
    echo json_encode([
        'success'        => true,
        'chunkIndex'     => $chunkIndex,
        'chunksReceived' => $uploaded,
        'totalChunks'    => $totalChunks,
    ]);
    exit;
}

// ── FINALIZE — assemble chunks into a staged token file ──────────────────────
if ($action === 'finalize') {
    $totalChunks = (int)($_POST['totalChunks'] ?? 0);
    $fileName    = basename(file_exists($sessionDir . '/filename.txt')
        ? trim(file_get_contents($sessionDir . '/filename.txt'))
        : ($_POST['fileName'] ?? 'video.mp4'));

    if ($totalChunks <= 0) {
        echo json_encode(['success' => false, 'error' => 'Invalid totalChunks']);
        exit;
    }

    // Verify all chunks present
    // CHAT-ISSUES TASK-9A (Claude), issue 33: add up the real sizes before assembling.
    $totalBytes = 0;
    for ($i = 0; $i < $totalChunks; $i++) {
        $f = $sessionDir . '/chunk_' . str_pad($i, 4, '0', STR_PAD_LEFT);
        if (!file_exists($f)) {
            echo json_encode(['success' => false, 'error' => 'Missing chunk ' . $i]);
            exit;
        }
        $totalBytes += filesize($f);
    }
    if ($totalBytes > CHAT_VIDEO_MAX_BYTES) {
        chatRefuseVideo($sessionDir, chatVideoTooLargeMessage(), 413);
    }

    $ext = strtolower(pathinfo($fileName, PATHINFO_EXTENSION));
    if (!in_array($ext, ['mp4', 'webm', 'mov', 'avi', 'mkv', 'ogg'])) $ext = 'mp4';

    $token    = chatGenerateUploadToken();
    $destFile = CHAT_UPLOAD_TEMP_DIR . $token . '.' . $ext;

    $fp = fopen($destFile, 'wb');
    if (!$fp) {
        echo json_encode(['success' => false, 'error' => 'Cannot create assembled file']);
        exit;
    }

    for ($i = 0; $i < $totalChunks; $i++) {
        $chunkFile = $sessionDir . '/chunk_' . str_pad($i, 4, '0', STR_PAD_LEFT);
        $data = file_get_contents($chunkFile);
        fwrite($fp, $data);
        @unlink($chunkFile);
    }
    fclose($fp);

    // CHAT-ISSUES TASK-9A (Claude): also removes any chunk beyond totalChunks.
    chatDiscardUpload($sessionDir);
    @chmod($destFile, 0644);

    // CHAT-ISSUES TASK-9A (Claude), issue 33: the file's content decides, not its name.
    $finfo = finfo_open(FILEINFO_MIME_TYPE);
    $mimeType = finfo_file($finfo, $destFile);
    finfo_close($finfo);
    if (!in_array($mimeType, CHAT_VIDEO_REAL_MIME, true)) {
        @unlink($destFile);
        chatRespond(['success' => false, 'error' => 'This file is not a supported video.'], 415);
    }

    // Write sidecar JSON (same pattern as chat-upload-temp.php)
    $meta = [
        'token'      => $token,
        'owner'      => $uploadOwner, // WEBSITE-ISSUES TASK-28A (Claude, worker 28)
        'kind'       => 'video',
        'original'   => $fileName,
        'mime'       => $mimeType, // CHAT-ISSUES TASK-9A (Claude): the detected type
        'size'       => $totalBytes,
        'extension'  => $ext,
        'created_at' => date('Y-m-d H:i:s'),
        'expires_at' => date('Y-m-d H:i:s', time() + 7200),
    ];
    file_put_contents(CHAT_UPLOAD_TEMP_DIR . $token . '.json', json_encode($meta));

    echo json_encode([
        'success'   => true,
        'token'     => $token,
        'kind'      => 'video',
        'name'      => $fileName,
        'extension' => $ext,
    ]);
    exit;
}

echo json_encode(['success' => false, 'error' => 'Invalid action']);
