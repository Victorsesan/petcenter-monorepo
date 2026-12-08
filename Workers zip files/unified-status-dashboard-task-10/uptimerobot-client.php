<?php
/**
 * TASK-10 START
 * uptimerobot-client.php — status.petcenterco.com
 * ---------------------------------------------------------------
 * Thin wrapper around UptimeRobot's v3 REST API
 * (https://api.uptimerobot.com/v3, Bearer-token auth). Required by
 * both uptime/admin/action.php (to delete a monitor when its domain
 * is removed) and uptime/admin/sync-uptimerobot.php (to register new
 * monitors and poll status) so neither caller re-implements the
 * HTTP/auth plumbing -- reuse over duplication (Rule 7).
 *
 * Every function fails soft (returns null/false and logs via
 * error_log()) instead of throwing. A temporary UptimeRobot outage or
 * API hiccup must never break this subdomain's own admin actions --
 * only mean "automated monitoring sits this one out until next run."
 */

require_once __DIR__ . '/uptimerobot-config.php';

/**
 * Low-level request helper. Returns the decoded JSON body (array) on
 * any 2xx response, or null on failure (key not configured, network
 * error, non-2xx status, or an unparseable body). $method is 'GET',
 * 'POST', or 'DELETE'; $body, if given, is JSON-encoded automatically.
 */
function uptimerobotRequest($method, $path, $body = null) {
    if (UPTIMEROBOT_API_KEY === '') {
        return null; // not configured yet -- inactive, not an error
    }

    $ch = curl_init(UPTIMEROBOT_API_BASE . $path);
    $opts = [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CUSTOMREQUEST  => $method,
        CURLOPT_HTTPHEADER     => [
            'Authorization: Bearer ' . UPTIMEROBOT_API_KEY,
            'Content-Type: application/json',
        ],
        CURLOPT_TIMEOUT => 15,
    ];
    if ($body !== null) {
        $opts[CURLOPT_POSTFIELDS] = json_encode($body);
    }
    curl_setopt_array($ch, $opts);

    $response = curl_exec($ch);
    $curlError = curl_error($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($response === false || $curlError !== '') {
        error_log('TASK-10 uptimerobotRequest: cURL error on ' . $method . ' ' . $path . ' -- ' . $curlError);
        return null;
    }
    if ($httpCode < 200 || $httpCode >= 300) {
        error_log('TASK-10 uptimerobotRequest: HTTP ' . $httpCode . ' on ' . $method . ' ' . $path . ' -- ' . $response);
        return null;
    }

    $decoded = $response !== '' ? json_decode($response, true) : [];
    return is_array($decoded) ? $decoded : null;
}

/**
 * Registers a new HTTP monitor for the given domain. Returns the new
 * monitor's numeric ID on success, or null on failure (including when
 * the API key isn't configured yet).
 */
function uptimerobotCreateMonitor($friendlyName, $url) {
    $result = uptimerobotRequest('POST', '/monitors', [
        'friendlyName' => $friendlyName,
        'type'         => 'HTTP',
        'url'          => $url,
        // 5-minute interval matches the free plan's own check
        // frequency -- no point asking for a shorter one it won't honor.
        'interval'     => 300,
        'timeout'      => 30,
    ]);
    return (is_array($result) && isset($result['id'])) ? (int) $result['id'] : null;
}

/**
 * Deletes a monitor by ID. Returns true if the request succeeded
 * (including "nothing to delete" cases like a null ID), false only on
 * an actual API/network failure -- either way the caller's own
 * domain-removal flow is never blocked on this.
 */
function uptimerobotDeleteMonitor($monitorId) {
    if ($monitorId === null) {
        return true; // nothing registered for this domain -- fine
    }
    $result = uptimerobotRequest('DELETE', '/monitors/' . (int) $monitorId);
    return $result !== null;
}

/**
 * Fetches current status for the given monitor IDs (UptimeRobot's own
 * numeric IDs, not this project's slug ids). Returns an associative
 * array of monitorId => raw status string ('UP'/'DOWN'/'LOOKS_DOWN'/
 * 'PAUSED'/'STARTED'/...), or an empty array if the call fails or no
 * IDs were given. Callers must treat a missing key as "no fresh data
 * this run", never as "down".
 */
function uptimerobotGetStatuses($monitorIds) {
    $monitorIds = array_values(array_filter($monitorIds, function ($id) {
        return $id !== null;
    }));
    if (empty($monitorIds)) {
        return [];
    }

    $wanted = array_flip($monitorIds);
    $statuses = [];
    $path = '/monitors?limit=200';
    $pagesFetched = 0;

    // The v3 list endpoint pages at up to 200 per call and has no
    // documented "ids=" filter -- page through and keep only the IDs
    // this project actually manages, rather than guessing at an
    // undocumented parameter. A hard page ceiling keeps a pagination
    // bug on either side from looping forever inside a cron-triggered
    // script.
    do {
        $result = uptimerobotRequest('GET', $path);
        if (!is_array($result) || !isset($result['data']) || !is_array($result['data'])) {
            break;
        }
        foreach ($result['data'] as $monitor) {
            if (isset($monitor['id']) && isset($wanted[(int) $monitor['id']])) {
                $statuses[(int) $monitor['id']] = $monitor['status'];
            }
        }

        // nextLink, when present, is a FULL URL (e.g.
        // "https://api.uptimerobot.com/v3/monitors?cursor=51&limit=200"),
        // not a bare cursor token -- convert it back into a path+query
        // relative to UPTIMEROBOT_API_BASE, since uptimerobotRequest()
        // prepends that base itself. An earlier version of this function
        // wrapped the whole URL into a new "cursor=" query value instead,
        // which would have built a broken, double-nested URL from page 2
        // onward -- fixed before this ever shipped against a real account.
        $nextLink = !empty($result['nextLink']) ? $result['nextLink'] : null;
        if ($nextLink !== null && strpos($nextLink, UPTIMEROBOT_API_BASE) === 0) {
            $path = substr($nextLink, strlen(UPTIMEROBOT_API_BASE));
        } else {
            $path = null; // no next page, or an unrecognized shape -- stop rather than guess
        }
        $pagesFetched++;
    } while ($path !== null && count($statuses) < count($monitorIds) && $pagesFetched < 25);

    return $statuses;
}

/**
 * Maps an UptimeRobot v3 monitor status string to this project's own
 * three-value Shared Data Contract ('up'/'down'/'degraded'). Returns
 * null for a status that carries no up/down signal yet (PAUSED,
 * STARTED) -- callers must leave the domain's stored status alone in
 * that case rather than overwrite it with a guess.
 */
function uptimerobotMapStatus($rawStatus) {
    switch (strtoupper((string) $rawStatus)) {
        case 'UP':
            return 'up';
        case 'DOWN':
            return 'down';
        case 'LOOKS_DOWN':
            // Unconfirmed/pending-retry down state -- maps to this
            // project's "degraded" rather than a hard "down" until
            // UptimeRobot itself confirms it.
            return 'degraded';
        default:
            return null; // PAUSED, STARTED, or an unrecognized value
    }
}
/** TASK-10 END */
