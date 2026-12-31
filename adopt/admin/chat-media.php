<?php
require_once __DIR__ . '/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * chat-media.php - CHAT-ISSUES TASK-9A (Claude), issue 29.
 *
 * The only way to read a file in chat-media/. A link is signed and expires after one hour; links are
 * made only by the endpoints that have already checked the chat's session token or the admin token.
 */
error_reporting(0);
@ini_set('display_errors', 0);

require_once __DIR__ . '/chat-config.php';

function chatMediaRefuse($status, $error) {
    header('Content-Type: application/json');
    header('Cache-Control: no-store');
    chatRespond(['success' => false, 'error' => $error], $status);
}

$method  = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$path    = $_GET['f'] ?? '';
$expires = $_GET['exp'] ?? '';
$sig     = $_GET['sig'] ?? '';

if ($method !== 'GET' && $method !== 'HEAD') chatMediaRefuse(405, 'GET required');
if (!is_string($path) || !is_string($expires) || !is_string($sig) || $sig === ''
    || !ctype_digit($expires) || !preg_match(CHAT_MEDIA_PATH_PATTERN, $path)
    || !hash_equals(chatMediaSignature($path, $expires), $sig)) {
    chatMediaRefuse(403, 'This link is not valid.');
}
if ((int)$expires < time()) chatMediaRefuse(403, 'This link has expired.');

$file = realpath(__DIR__ . '/' . $path);
$base = realpath(CHAT_MEDIA_DIR);
if (!$file || !$base || strpos($file, $base . DIRECTORY_SEPARATOR) !== 0 || !is_file($file)) {
    chatMediaRefuse(404, 'File not found');
}

// Stored names start with the message kind, which tells a voice note from a video in the same container.
$isAudio = strpos(basename($file), 'audio_') === 0;
$types = [
    'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png',
    'mp4' => $isAudio ? 'audio/mp4' : 'video/mp4',
    'webm' => $isAudio ? 'audio/webm' : 'video/webm',
    'ogg' => $isAudio ? 'audio/ogg' : 'video/ogg',
    'mp3' => 'audio/mpeg', 'm4a' => 'audio/mp4', 'wav' => 'audio/wav',
    'mov' => 'video/quicktime', 'avi' => 'video/x-msvideo', 'mkv' => 'video/x-matroska',
    'mpeg' => 'video/mpeg', 'mpg' => 'video/mpeg',
];
$ext = strtolower(pathinfo($file, PATHINFO_EXTENSION));

$size  = filesize($file);
$start = 0;
$end   = $size - 1;
$status = 200;
// Single byte ranges: needed to seek in audio and video, and required by Safari to play them at all.
if (preg_match('/^bytes=(\d*)-(\d*)$/', $_SERVER['HTTP_RANGE'] ?? '', $m) && ($m[1] !== '' || $m[2] !== '')) {
    if ($m[1] === '') {
        $start = max(0, $size - (int)$m[2]);
    } else {
        $start = (int)$m[1];
        if ($m[2] !== '') $end = min($end, (int)$m[2]);
    }
    if ($start > $end) {
        header('Content-Range: bytes */' . $size);
        chatMediaRefuse(416, 'Invalid range');
    }
    $status = 206;
}

http_response_code($status);
header('Content-Type: ' . ($types[$ext] ?? 'application/octet-stream'));
header('Content-Disposition: ' . (isset($types[$ext]) ? 'inline' : 'attachment') . '; filename="' . basename($file) . '"');
header('Content-Length: ' . ($end - $start + 1));
header('Accept-Ranges: bytes');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header('Cache-Control: private, max-age=' . max(0, (int)$expires - time()));
if ($status === 206) header("Content-Range: bytes $start-$end/$size");
if ($method === 'HEAD') exit;

@set_time_limit(0);
while (ob_get_level()) ob_end_clean();
$fp = fopen($file, 'rb');
fseek($fp, $start);
for ($left = $end - $start + 1; $left > 0 && !feof($fp) && !connection_aborted(); $left -= strlen($chunk)) {
    $chunk = fread($fp, min(65536, $left));
    if ($chunk === false || $chunk === '') break;
    echo $chunk;
    flush();
}
fclose($fp);
