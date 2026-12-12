<?php
/**
 * TASK-8 START
 * api/uptime-status.php — status.petcenterco.com
 * ---------------------------------------------------------------
 * Public, read-only JSON endpoint for the uptime status record.
 * Mirrors Task 1's api/status.php pattern (Rule 7 -- reuse the
 * existing convention rather than inventing a new one): reads the
 * single source-of-truth data file, strips internal-only fields,
 * and returns the rest. Consumed by uptime.html (this task's public
 * page) and available for Task 1's homepage / Task 9 / Task 10 to
 * read from later without duplicating this logic.
 *
 * This is a non-HTML admin/API file, so Rule 5's clean-folder-URL
 * requirement doesn't apply to it -- served directly as
 * api/uptime-status.php, same as Task 1's sibling endpoint.
 *
 * Read-only: no admin actions happen here. Status changes go through
 * uptime/admin/action.php instead, which is Basic-Auth protected.
 */

header('Content-Type: application/json');
header('Cache-Control: no-store'); // never serve stale status data from a cache

$dataFile = __DIR__ . '/../data/uptime-status.json';

if (!file_exists($dataFile)) {
    http_response_code(503);
    echo json_encode([
        'success' => false,
        'message' => 'Uptime status data is temporarily unavailable.',
    ]);
    exit;
}

$raw = file_get_contents($dataFile);
$data = json_decode($raw, true);

if ($data === null) {
    // Never fabricate a plausible-looking result if the underlying file
    // is corrupt/unreadable -- report the real failure instead. Same
    // principle Task 1's status.php follows.
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Uptime status data could not be read.',
    ]);
    exit;
}

// Only expose the fields the public page/API actually need -- drop the
// internal "_comment" documentation field before returning it. Every
// other field (including history) is meant to be public per the task
// spec ("display it publicly per domain").
$domains = array_map(function ($d) {
    return [
        'id'         => $d['id'],
        'name'       => $d['name'],
        'url'        => $d['url'] ?? null,
        'status'     => $d['status'],
        'note'       => $d['note'] ?? '',
        'updated_at' => $d['updated_at'] ?? null,
        'history'    => $d['history'] ?? [],
    ];
}, $data['domains'] ?? []);

echo json_encode([
    'success' => true,
    'domains' => $domains,
], JSON_PRETTY_PRINT);
/** TASK-8 END */
