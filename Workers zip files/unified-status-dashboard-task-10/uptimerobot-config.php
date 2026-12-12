<?php
/**
 * TASK-10 START
 * uptimerobot-config.php — status.petcenterco.com
 * ---------------------------------------------------------------
 * Configuration for reaching UptimeRobot's v3 REST API
 * (https://api.uptimerobot.com/v3), used by uptimerobot-client.php
 * to register domains as monitors and poll their status.
 *
 * UPTIMEROBOT_API_KEY below is NOT a value this build can generate --
 * unlike notify-config.php's STATUS_NOTIFY_KEY (an internal shared
 * secret this project fully controls end to end), an UptimeRobot API
 * key is tied to a real UptimeRobot account that only the CEO can
 * create. Leaving it unset makes this feature a no-op (see
 * uptimerobot-client.php's guard) rather than breaking anything else
 * on this subdomain -- the manual admin dashboard from Tasks 8-9
 * works identically whether or not this is configured.
 *
 * Terms check (done before any of this was built, 2026-09-19):
 * UptimeRobot's current Terms of Service state the free plan is
 * available for commercial/business use, and the Fair Use Policy
 * that applies across all plans only restricts abusive automation
 * patterns -- normal polling at a sane interval is not one of them.
 * So no paid plan is required to activate this feature.
 *
 * To activate: sign up (or log in) at https://uptimerobot.com, open
 * "Integrations & API" from the dashboard sidebar, and create an
 * ACCOUNT-SPECIFIC API key -- a read-only key is not enough, since
 * this feature also creates and deletes monitors, not just lists
 * them. Then either:
 *   - set the UPTIMEROBOT_API_KEY environment variable on the
 *     server (preferred, keeps the key out of version control), or
 *   - fill in the constant below directly.
 */

if (!defined('UPTIMEROBOT_API_KEY')) {
    $envKey = getenv('UPTIMEROBOT_API_KEY');
    define('UPTIMEROBOT_API_KEY', $envKey !== false ? $envKey : '');
}

define('UPTIMEROBOT_API_BASE', 'https://api.uptimerobot.com/v3');
/** TASK-10 END */
