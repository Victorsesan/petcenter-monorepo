<?php
// Site pictures: /media/<folder> sends whatever picture is inside assets/images/folders/<folder>.
// The folder path and file name never appear in the address. If several pictures are
// there, the most recently modified one wins.

// Same rule as the hotlink block in .htaccess: other websites may not embed our pictures.
$referer = $_SERVER['HTTP_REFERER'] ?? '';
if ($referer !== '') {
    $from = strtolower((string) parse_url($referer, PHP_URL_HOST));
    $here = strtolower(preg_replace('/:\d+\z/', '', $_SERVER['HTTP_HOST'] ?? ''));
    if ($from !== $here && !preg_match('/(^|\.)petcenterco\.com\z/', $from)) {
        http_response_code(403);
        exit;
    }
}

$slot = isset($_GET['slot']) && is_string($_GET['slot']) ? $_GET['slot'] : '';
$dir = __DIR__ . '/assets/images/folders/' . $slot;
$types = ['jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png', 'gif' => 'image/gif',
          'webp' => 'image/webp', 'avif' => 'image/avif', 'svg' => 'image/svg+xml'];
$best = null;
$bestTime = 0;
$bestType = '';
if (preg_match('/^[a-z0-9-]+\z/', $slot) && is_dir($dir)) {
    foreach (scandir($dir) as $name) {
        $ext = strtolower(pathinfo($name, PATHINFO_EXTENSION));
        if ($name[0] === '.' || !isset($types[$ext]) || !is_file("$dir/$name")) {
            continue;
        }
        $time = filemtime("$dir/$name");
        if ($best === null || $time > $bestTime) {
            $best = "$dir/$name";
            $bestTime = $time;
            $bestType = $types[$ext];
        }
    }
}
header('Cache-Control: no-cache');
header('Vary: Referer');
if ($best === null) {
    http_response_code(404);
    exit;
}
$etag = '"' . md5($best . '|' . $bestTime . '|' . filesize($best)) . '"';
header('ETag: ' . $etag);
header('X-Content-Type-Options: nosniff');
if (strpos($_SERVER['HTTP_IF_NONE_MATCH'] ?? '', $etag) !== false) {
    http_response_code(304);
    exit;
}
header('Content-Type: ' . $bestType);
header('Content-Length: ' . filesize($best));
readfile($best);
