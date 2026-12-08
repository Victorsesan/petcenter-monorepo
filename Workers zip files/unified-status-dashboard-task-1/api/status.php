<?php
/**
 * TASK-1 START
 * api/status.php — status.petcenterco.com
 * ---------------------------------------------------------------
 * Plain JSON endpoint mirroring the homepage's category status
 * summary, as required by Task 1. Reads the exact same data file
 * index.html's fetch() call reads (data/status-categories.json) so
 * the homepage tiles and this API can never drift out of sync with
 * each other -- one source of truth, two presentations.
 *
 * Rule 5 (clean folder-path URLs) applies to deployed HTML pages;
 * this is a JSON API response, not an HTML page, so it is served
 * directly as api/status.php and exposed at the clean URL
 * /api/status.json via the sibling .htaccess rewrite rule instead.
 */

// Suppress raw PHP error/warning/notice output -- this endpoint only ever
// returns JSON, matching the project's documented Security Features
// convention ("PHP errors suppressed (only JSON output)").
error_reporting(0);
ini_set('display_errors', '0');

header('Content-Type: application/json');
header('Cache-Control: no-store'); // status data should never be served stale from a browser/proxy cache

$dataFile = __DIR__ . '/../data/status-categories.json';

if (!file_exists($dataFile)) {
    http_response_code(503);
    echo json_encode([
        'success' => false,
        'message' => 'Status data is temporarily unavailable.',
    ]);
    exit;
}

$raw = file_get_contents($dataFile);
$data = json_decode($raw, true);

if ($data === null) {
    // Never fabricate a plausible-looking result if the underlying file
    // is corrupt/unreadable -- report the real failure instead.
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Status data could not be read.',
    ]);
    exit;
}

// Only expose the fields the public summary actually needs -- drop the
// internal "_comment" documentation field before returning it.
$categories = array_map(function ($cat) {
    return [
        'id' => $cat['id'],
        'name' => $cat['name'],
        'state' => $cat['available'] ? $cat['state'] : 'unavailable',
        'available' => $cat['available'],
    ];
}, $data['categories'] ?? []);

echo json_encode([
    'success' => true,
    'last_generated' => $data['last_generated'] ?? null,
    'categories' => $categories,
], JSON_PRETTY_PRINT);
/** TASK-1 END */
