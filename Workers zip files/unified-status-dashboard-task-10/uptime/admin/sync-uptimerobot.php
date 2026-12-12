<?php
/**
 * TASK-10 START
 * uptime/admin/sync-uptimerobot.php — status.petcenterco.com
 * ---------------------------------------------------------------
 * Automated Uptime Monitoring Integration. Run periodically (see
 * "How to schedule this" below) to:
 *
 *   1. Register an UptimeRobot monitor for any domain in
 *      data/uptime-status.json that has a URL but no monitor_id yet
 *      (covers both newly-added domains and any added before this
 *      script existed).
 *   2. Poll UptimeRobot for the current status of every domain that
 *      now has a monitor_id.
 *   3. Reconcile: for each domain NOT currently under manual_override
 *      (see action.php's set_status / resume_auto_monitoring), write
 *      UptimeRobot's reported status into this domain's own record --
 *      same history-append + notification behavior action.php's
 *      set_status already gives a human-driven change, so the public
 *      page and subscriber emails behave identically either way.
 *      Domains under manual_override are left untouched: the CEO's
 *      forced status always wins over whatever UptimeRobot reports,
 *      exactly as Task 10's spec requires.
 *
 * Domains with no URL are never registered (nothing to poll) and are
 * always left under manual control -- there's no automated signal for
 * a domain UptimeRobot can't reach.
 *
 * Verified before building this (2026-09-19): UptimeRobot's current
 * Terms of Service and Fair Use Policy allow commercial use of the
 * free plan and only restrict abusive automation patterns -- this
 * script's default 5-minute-interval polling of a handful of domains
 * is well within that.
 *
 * ---------------------------------------------------------------
 * How to schedule this
 * ---------------------------------------------------------------
 * Preferred: a real cron job calling this over the CLI, e.g. a
 * crontab entry (most hosts, including shared hosting via cPanel's
 * "Cron Jobs" page, support this):
 *
 *   every 5 minutes ->
 *   php /full/path/to/uptime/admin/sync-uptimerobot.php
 *
 * CLI runs bypass Apache entirely, so uptime/admin/'s HTTP Basic Auth
 * (.htaccess) never comes into play there.
 *
 * Fallback for hosts without shell/cron access: an external URL-ping
 * cron service (e.g. cron-job.org) hitting this script's URL directly.
 * Since this file lives inside uptime/admin/, it inherits that
 * folder's HTTP Basic Auth the same way action.php already does --
 * most such services accept credentials embedded in the URL
 * (https://USER:PASS@status.petcenterco.com/uptime/admin/sync-uptimerobot.php).
 * No separate secret/auth mechanism was added here, to avoid a second
 * protection scheme alongside the one this folder already has.
 *
 * Either way, this script produces no HTML output -- it's meant to be
 * hit by a scheduler, not a browser.
 */

header('Content-Type: application/json');

require_once __DIR__ . '/../../uptimerobot-config.php';
require_once __DIR__ . '/../../uptimerobot-client.php';
require_once __DIR__ . '/../../uptime-notify-helpers.php';

function nowIso() {
    return gmdate('Y-m-d\TH:i:s\Z');
}

$dataFile = __DIR__ . '/../../data/uptime-status.json';

if (UPTIMEROBOT_API_KEY === '') {
    // Feature not configured yet (see uptimerobot-config.php) -- exit
    // cleanly rather than erroring, so an already-scheduled cron job
    // doesn't spam logs before the CEO adds a real API key.
    echo json_encode(['success' => true, 'message' => 'UptimeRobot not configured -- nothing to do.']);
    exit;
}

// ---------------------------------------------------------------
// Phase 1: read the current domain list (briefly locked), figure out
// what needs registering and what needs polling, then release the
// lock before making any outbound network calls -- same reasoning
// action.php's own notify-after-unlock pattern already establishes:
// never hold the file lock across a network round trip.
// ---------------------------------------------------------------
$handle = fopen($dataFile, 'c+');
if ($handle === false) {
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Could not open uptime status data.']);
    exit;
}
if (!flock($handle, LOCK_SH)) {
    fclose($handle);
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Could not lock uptime status data.']);
    exit;
}
$raw = stream_get_contents($handle);
flock($handle, LOCK_UN);
fclose($handle);

$data = $raw !== '' ? json_decode($raw, true) : null;
if (!is_array($data) || !isset($data['domains']) || !is_array($data['domains'])) {
    echo json_encode(['success' => true, 'message' => 'No domains to sync yet.']);
    exit;
}

$toRegister = []; // id => [name, url]
$toPoll = [];     // id => monitor_id

foreach ($data['domains'] as $d) {
    if (empty($d['url'])) {
        continue; // nothing to monitor automatically
    }
    if (empty($d['monitor_id'])) {
        $toRegister[$d['id']] = ['name' => $d['name'], 'url' => $d['url']];
    } else {
        $toPoll[$d['id']] = (int) $d['monitor_id'];
    }
}

// ---------------------------------------------------------------
// Phase 2: network calls, all outside any file lock.
// ---------------------------------------------------------------
$newMonitorIds = []; // id => monitor_id, for domains just registered
foreach ($toRegister as $id => $info) {
    $monitorId = uptimerobotCreateMonitor($info['name'], $info['url']);
    if ($monitorId !== null) {
        $newMonitorIds[$id] = $monitorId;
        $toPoll[$id] = $monitorId; // poll it in this same run too
    }
    // A failed registration just means "try again next run" -- the
    // domain still has no monitor_id, so it's picked up again next time.
}

$statuses = uptimerobotGetStatuses(array_values($toPoll)); // monitor_id => raw status

// ---------------------------------------------------------------
// Phase 3: re-acquire the lock, write monitor_id assignments and any
// reconciled status changes in one pass, then release before firing
// notifications -- mirrors action.php's own lock-then-notify-after
// structure exactly.
// ---------------------------------------------------------------
$handle = fopen($dataFile, 'c+');
if ($handle === false) {
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Could not reopen uptime status data.']);
    exit;
}
if (!flock($handle, LOCK_EX)) {
    fclose($handle);
    http_response_code(500);
    echo json_encode(['success' => false, 'message' => 'Could not lock uptime status data for writing.']);
    exit;
}
$raw = stream_get_contents($handle);
$data = $raw !== '' ? json_decode($raw, true) : null;
if (!is_array($data) || !isset($data['domains']) || !is_array($data['domains'])) {
    flock($handle, LOCK_UN);
    fclose($handle);
    echo json_encode(['success' => true, 'message' => 'No domains to sync (data changed during run).']);
    exit;
}

// TASK-10: same self-documentation self-heal as action.php -- keeps
// the data file's "_comment" field current even during stretches
// where only this automated sync, not a manual admin action, is
// writing to the file.
if (!isset($data['_comment']) || strpos($data['_comment'], 'TASK-10') === false) {
    $data['_comment'] = (isset($data['_comment']) ? $data['_comment'] : '')
        . ' TASK-10 adds two more per-domain fields: "monitor_id" (UptimeRobot\'s '
        . 'numeric monitor ID, or null if not yet registered or the domain has '
        . 'no url) and "manual_override" (true once the CEO has explicitly '
        . 'forced a status via set_status -- sync-uptimerobot.php skips any '
        . 'domain with this set to true until resume_auto_monitoring clears it).';
}

$pendingNotifications = [];
$changedCount = 0;

foreach ($data['domains'] as $i => $d) {
    $id = $d['id'];

    // Self-heal, same as action.php -- covers a domain written before
    // Task 10 shipped, in case this script runs before action.php's
    // own request-time self-heal ever fires for it.
    if (!array_key_exists('monitor_id', $d)) {
        $data['domains'][$i]['monitor_id'] = null;
    }
    if (!array_key_exists('manual_override', $d)) {
        $data['domains'][$i]['manual_override'] = false;
    }

    if (isset($newMonitorIds[$id])) {
        $data['domains'][$i]['monitor_id'] = $newMonitorIds[$id];
    }

    if (!empty($data['domains'][$i]['manual_override'])) {
        continue; // CEO's forced status always wins -- never touched here
    }

    $monitorId = $data['domains'][$i]['monitor_id'];
    if ($monitorId === null || !isset($statuses[$monitorId])) {
        continue; // not registered yet, or no fresh status this run
    }

    $mapped = uptimerobotMapStatus($statuses[$monitorId]);
    if ($mapped === null) {
        continue; // PAUSED/STARTED/unrecognized -- no signal to act on
    }

    $oldStatus = $data['domains'][$i]['status'];
    if ($mapped === $oldStatus) {
        continue; // no change -- don't log a no-op transition
    }

    $timestamp = nowIso();
    $note = 'Automated: UptimeRobot check';

    if (!isset($data['domains'][$i]['history']) || !is_array($data['domains'][$i]['history'])) {
        $data['domains'][$i]['history'] = [];
    }
    $data['domains'][$i]['history'][] = [
        'from' => $oldStatus,
        'to'   => $mapped,
        'note' => $note,
        'at'   => $timestamp,
    ];
    $data['domains'][$i]['status'] = $mapped;
    $data['domains'][$i]['note'] = $note;
    $data['domains'][$i]['updated_at'] = $timestamp;
    $changedCount++;

    $pendingNotifications[] = [
        'domainName' => $data['domains'][$i]['name'],
        'oldStatus'  => $oldStatus,
        'newStatus'  => $mapped,
        'note'       => $note,
    ];
}

ftruncate($handle, 0);
rewind($handle);
fwrite($handle, json_encode($data, JSON_PRETTY_PRINT));
fflush($handle);
flock($handle, LOCK_UN);
fclose($handle);

// Same reasoning as action.php: fire notifications only after the
// lock is fully released.
foreach ($pendingNotifications as $n) {
    notifySubscribersOfStatusChange($n['domainName'], $n['oldStatus'], $n['newStatus'], $n['note']);
}

echo json_encode([
    'success'        => true,
    'registered'     => count($newMonitorIds),
    'polled'         => count($toPoll),
    'statusChanges'  => $changedCount,
]);
/** TASK-10 END */
