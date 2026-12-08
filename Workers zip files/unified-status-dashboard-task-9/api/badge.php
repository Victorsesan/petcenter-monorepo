<?php
/**
 * TASK-9 START
 * api/badge.php — status.petcenterco.com
 * ---------------------------------------------------------------
 * Public, read-only embeddable status badge (SVG). Companion to
 * Task 8's api/uptime-status.php -- reads the same data file, adds
 * no new data source or write path. Meant to be dropped into other
 * sites via a plain <img> tag; placing it on adopt.petcenterco.com
 * is a separate, unassigned task, so this endpoint's job is only to
 * exist and render correctly, with a copyable snippet surfaced on
 * the admin page (uptime/admin/index.html) for whoever picks that up.
 *
 * Same "non-HTML file, clean-folder-URL rule doesn't apply" reasoning
 * as api/uptime-status.php -- served directly at api/badge.php.
 *
 * Default (no query string): aggregate status, worst-status-wins
 * across every tracked domain (down > degraded > up) -- a single
 * glance answer to "is anything wrong right now". ?id=<domain-id>
 * renders one domain's badge instead, for embedding a single
 * service's status rather than the whole platform's.
 */

header('Content-Type: image/svg+xml');
// TASK-9: A short public cache (unlike api/uptime-status.php's
// no-store) -- an embedded badge on a third-party page doesn't need
// second-by-second freshness, and a short cache avoids every page
// that embeds it hammering this endpoint on every load.
header('Cache-Control: public, max-age=300');

$dataFile = __DIR__ . '/../data/uptime-status.json';

/**
 * Render a small pill-shaped SVG badge: a colored dot + label, on the
 * navy design-system background. Width is a rough per-character
 * estimate -- good enough for a small text badge, not meant to be
 * pixel-perfect kerning.
 */
function badgeSvg($label, $color) {
    $labelSafe = htmlspecialchars($label, ENT_QUOTES, 'UTF-8');
    $textWidth = 9 + strlen($label) * 6.4;
    $totalWidth = (int) round($textWidth + 20);
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' . $totalWidth . '" height="20" role="img" aria-label="Pet Center Status: ' . $labelSafe . '">'
        . '<rect width="' . $totalWidth . '" height="20" rx="3" fill="#10214b"/>'
        . '<circle cx="12" cy="10" r="4" fill="' . $color . '"/>'
        . '<text x="22" y="14" font-family="-apple-system,Segoe UI,Roboto,sans-serif" font-size="11" fill="#e7eaf3">' . $labelSafe . '</text>'
        . '</svg>';
}

// An embed must never render as a broken image, even when the backing
// data is missing or corrupt -- always return 200 with a valid SVG,
// just with a label describing the problem.
if (!file_exists($dataFile)) {
    echo badgeSvg('Status Unavailable', '#7a6d5f');
    exit;
}

$raw = file_get_contents($dataFile);
$data = json_decode($raw, true);
$domains = (is_array($data) && isset($data['domains']) && is_array($data['domains'])) ? $data['domains'] : [];

$requestedId = isset($_GET['id']) ? trim($_GET['id']) : '';
$colors = ['up' => '#10b981', 'degraded' => '#f59e0b', 'down' => '#ef4444'];

if ($requestedId !== '') {
    $match = null;
    foreach ($domains as $d) {
        if (isset($d['id']) && $d['id'] === $requestedId) {
            $match = $d;
            break;
        }
    }
    if ($match === null) {
        echo badgeSvg('Unknown Domain', '#7a6d5f');
        exit;
    }
    $status = $match['status'] ?? 'down';
    $shortLabels = ['up' => 'Up', 'degraded' => 'Degraded', 'down' => 'Down'];
    echo badgeSvg($shortLabels[$status] ?? $status, $colors[$status] ?? '#7a6d5f');
    exit;
}

if (empty($domains)) {
    echo badgeSvg('No Data', '#7a6d5f');
    exit;
}

// Aggregate: worst-status-wins across all tracked domains.
$rank = ['up' => 0, 'degraded' => 1, 'down' => 2];
$status = 'up';
$worst = 0;
foreach ($domains as $d) {
    $s = $d['status'] ?? 'up';
    $r = $rank[$s] ?? 0;
    if ($r > $worst) {
        $worst = $r;
        $status = $s;
    }
}

$aggregateLabels = ['up' => 'All Systems Operational', 'degraded' => 'Degraded Performance', 'down' => 'System Outage'];
echo badgeSvg($aggregateLabels[$status] ?? $status, $colors[$status] ?? '#7a6d5f');
/** TASK-9 END */
