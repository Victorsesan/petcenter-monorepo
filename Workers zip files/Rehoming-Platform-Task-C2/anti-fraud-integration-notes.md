# TASK C2 — Integration call sites (apply once real files are confirmed)

These are **not edits to any existing file** — the listing-upload handler and
chat message handler were not confirmed to exist at the time of this task
(see completion file). Each block below is the exact snippet to paste into
the real file, at the point described, once it's identified. This keeps C2's
own file (`anti-fraud-detectors.php`) the only thing actually touched today,
per Scope Lock.

## 1 & 2 — Listing-upload handler (after a listing's photos and fields are saved)

```php
require_once __DIR__ . '/anti-fraud-detectors.php';

// Detector 1 — run once per newly uploaded photo, after it's saved to its
// final listing folder. $existingPhotos is every other listing's photo
// paths + merchant_id + listing_id (build by scanning CF_LISTINGS_DIR, or
// however the real handler already indexes listings).
cfDetectDuplicatePhoto($newPhotoPath, $merchantId, $newListingId, $existingPhotos);

// Detector 2 — run once per newly published listing, right after it's
// written to disk. $recentListingPaths = every pet.json path this merchant
// has published in the last 24 hours, including the one just created.
cfDetectPostingVelocity($merchantId, $recentListingPaths);
```

## 3 — Chat message handler (after a message is saved, before/after delivery — doesn't block either way)

```php
require_once __DIR__ . '/anti-fraud-detectors.php';

// $messageIndexInThread = count of messages in this thread so far, including
// this one (1 for the first message). The function itself no-ops past 5,
// so it's safe to call unconditionally on every message.
cfDetectOffPlatformContact($messageText, $messageIndexInThread, $threadId, $senderAccountId);
```

## 4 — Scheduled job (new file, cleared under "new files are the exception to Scope Lock")

`anti-fraud-reputation-cron.php` — a thin wrapper, not duplicated logic:

```php
<?php
require_once __DIR__ . '/anti-fraud-detectors.php';
$result = cfRunReputationAnomalyCheck();
error_log('[anti-fraud-reputation-cron] ' . json_encode($result));
```

Wire this into whichever cron mechanism A2/B3 already use (same pattern,
per the task's own "can share the same cron pattern as A2/B3" note) — confirm
the real crontab/scheduler entry point at integration time.

## Open items for the real handlers, once named

- Confirm `$existingPhotos`'s real source (how the listing-upload handler
  indexes every photo across every merchant) — this module only consumes
  the list, it doesn't build it.
- Confirm whether the chat message handler already tracks a per-thread
  message index, or whether C2 needs to compute it from message count.
- Reconcile storage: if C1b (Report record) or C6 (Review record) choose a
  DB table instead of flat-file JSON, replace `cfWriteReportRecord()`,
  `cfListReportRecords()`, and `cfListReviewRecords()` in
  `anti-fraud-detectors.php` with the real implementation — nothing else in
  the file needs to change, since every detector calls only those three
  functions for storage.
