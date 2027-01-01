<?php
// Image folders: /assets/images/folders/<folder> shows whatever picture is inside that folder.
// If several are there, the most recently modified one wins.
$slot = isset($_GET['slot']) && is_string($_GET['slot']) ? $_GET['slot'] : '';
$dir = __DIR__ . '/' . $slot;
$best = null;
$bestTime = 0;
if (preg_match('/^[a-z0-9-]+\z/', $slot) && is_dir($dir)) {
    foreach (scandir($dir) as $name) {
        if ($name[0] === '.' || !preg_match('/\.(jpe?g|png|gif|webp|avif|svg)\z/i', $name) || !is_file("$dir/$name")) {
            continue;
        }
        $time = filemtime("$dir/$name");
        if ($best === null || $time > $bestTime) {
            $best = $name;
            $bestTime = $time;
        }
    }
}
header('Cache-Control: no-cache');
if ($best === null) {
    http_response_code(404);
    exit;
}
header('Location: /assets/images/folders/' . $slot . '/' . rawurlencode($best) . '?v=' . $bestTime, true, 302);
