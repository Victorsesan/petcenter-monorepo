# Admin Project 1 — Task 3 (PIN System) — Integration Verification & Fix

- Project: `Core docs/Admin-Project-1-Worker-Task-Assignments-2.md`
- Scoped task: Admin-Project-1-Task-3 (PIN Protection / chat_auth system)
- Worker completion doc: `Workers zip files/Admin-Project-1-Task-3/Task-3-Completion.md`
- Report: `reports/task-admin-project-1-task-3.md`
- Status: Integration gaps found and fixed; all code now lints clean and passes functional tests

## Purpose

Verify that the Task 3 PIN system, documented by the worker as complete and
delivered, was actually merged correctly into the live site files, and
resolve every item in that doc's "Pending/doubtful", "Bugs Found Outside
Task Scope", and integrator-related sections.

## What was actually found (integration had NOT happened)

Despite the completion doc describing the work as fully delivered and
verified in two rounds, none of Task 3's code existed in the live `admin/`
tree before this pass:

1. **`admin/includes/chat-auth.php`** — had no `TASK-3` block at all. Later
   tasks (Task 5a/6) had already been merged on top of where it should have
   been, and the file's own header docblock still said *"check_pin_throttle()
   is NOT implemented here... Task 3's to add"* — a leftover note nobody
   updated, which is what exposed the gap.
2. **`admin/chat-start.php`** — had no PIN input parsing, no per-IP PIN
   throttle, no `chat_gate_and_issue_token()` helper, and Path 1/2/3 still
   issued tokens unconditionally — a PIN-gated thread could never actually
   be gated.
3. **`admin/chat-widget.js`** — the prechat PIN block existed in the file,
   but was misplaced **inside `buildOptionsSheet()`** instead of the
   prechat-gate function, so `pinField` was built but never appended to the
   prechat `form`, and the submit handler had no PIN validation, no
   `pin` in its payload, and no `authRequired` response handling. Separately,
   the options-panel's "PIN Protection" section (`pinRow`, `pinPanel`,
   set/change/remove UI) was referenced in the section-order array but never
   defined anywhere — this would throw `pinRow is not defined` the first
   time any admin opened the live-thread options sheet, a bug that would
   have surfaced immediately in production. No CSS existed for either
   section either.
4. **`admin/chat-pin-setup.php`** (the one-time `chat_auth` table creation
   script) had never been deployed — without it, every PIN function would
   fail with "table doesn't exist" the first time anything tried to use the
   PIN system.

`admin/chat-lock.php` and `admin/chat-pin-manage.php` were the two files
that *had* been integrated correctly and completely.

## Fixes applied

- `admin/includes/chat-auth.php`: inserted the full `TASK-3` block
  (`check_pin_throttle`, `record_pin_failure`/`reset_pin_failures`,
  `verify_pin`, `set_pin`, `remove_pin`, `chat_requires_pin`) immediately
  after `// TASK-1 END`, using the corrected capped-exponent backoff
  (`1 << min($failures - CHAT_PIN_FREE_ATTEMPTS, 30)`) from the worker's
  second verification round. Updated the stale header docblock.
- `admin/chat-start.php`: added `$pin` parsing + 6-digit format validation,
  a per-IP PIN throttle (`pin_ip:` rate-limit key), the
  `chat_gate_and_issue_token()` helper, and wired it into Path 1, Path 2
  (resume), and Path 3 (optional initial PIN on a brand-new thread).
- `admin/chat-widget.js`:
  - Removed the misplaced PIN block from `buildOptionsSheet()` and replaced
    it with the actual missing options-panel "PIN Protection" section
    (`pinRow`/`pinPanel`, status check via `chat-pin-manage.php`'s real
    `status`/`set`/`change`/`remove` actions and real field names
    `newPin`/`currentPin`/`authTier`).
  - Added the prechat PIN field-building block to the real prechat-gate
    function and appended `pinField` to the form after `chatIdField`.
  - Added submit-handler PIN validation (6-digit match, confirm match),
    the risk-acknowledgment warning gate, `pin` in the `chat-start.php`
    payload, and `authRequired` response handling via a new
    `renderPreChatAuthGate()` that reuses the existing `pcwRenderAuthGate`
    component (same pattern Task 4/6 use for lock-unlock).
  - Added both missing CSS blocks (`.pcw-pin-panel` for the options section,
    `.pcw-prechat-pin-*` for the prechat section).
- `admin/chat-pin-setup.php`: copied from the worker's folder into
  `admin/` (final corrected `VARCHAR(20)`/`TIMESTAMP` column shape) since
  nothing else creates the `chat_auth` table.
- `admin/chat-manage.php`: fixed Bugs-Found item 2 — permanent thread
  delete left orphaned `chat_auth`/`chat_lock_prefs`/`chat_password_resets`
  rows behind (they're keyed on `principal_id`, not a DB foreign key, so
  cascade never touched them). Added explicit deletes inside the existing
  transaction, each guarded against the table not existing yet (those three
  tables are created lazily on first use).

## Bugs Found Outside Task Scope — resolution of all 11 items

| # | Item | Resolution |
|---|------|------------|
| 1 | Lock enabled without a PIN | Already fixed in `chat-lock.php` (a `TASK-4 FIX`) — verified end-to-end, server refuses + widget rolls back with a notice. No action needed. |
| 2 | Orphaned `chat_auth` rows on thread delete | **Fixed** — see `chat-manage.php` above. |
| 3 | Font consistency (Sora vs Bitter) | Verified: no Bitter import exists anywhere in the widget, so Sora is correctly the only option. Not a bug. |
| 4 | `remove_pin` audit vocabulary | Verified against Task 7's completion doc: the badge logic only reads the 5 CEO-confirmed `result` values and silently ignores anything else by design. Not a bug. |
| 5 | (n/a in final doc numbering) | — |
| 6 | Setup script deploy order | **Fixed** — `chat-pin-setup.php` deployed to `admin/`. |
| 7 | Reconcile widget merge with language-preference task | Verified: all `AP4-TASK-3` (language) anchors are intact and undisturbed by this fix. |
| 8 | Task 6 is last owner of `chat-auth.php` | Informational note for future work, not an open bug. |
| 9 | No forgot-PIN recovery | Explicitly out of scope per the doc, deferred to Task 5a/6. |
| 10 | PIN length consistency (3 places) | Verified consistent: `chat-start.php`, `chat-pin-manage.php`, and all `chat-widget.js` inputs all enforce exactly 6 digits. |
| 11 | (documented as by-design) | No action needed. |

## Testing

No MySQL/MariaDB server was reachable in this environment (network
allowlist blocks the apt mirrors), so two independent test layers were
used instead of skipping verification:

1. **Backend logic** — a harness (`/tmp/.../pin_test/harness.php` +
   `test_scenarios.php`) that `require`s the real, unedited
   `admin/includes/chat-auth.php` against a SQLite-backed `chatDb()` stub
   (schema translated 1:1 from the real MySQL tables, including a
   `NOW()` shim and an `ON DUPLICATE KEY UPDATE` → `ON CONFLICT` rewrite for
   the one statement that needs it). All 20 scenarios passed: PIN set/verify/
   remove, throttle growth and reset, the exponent-clamp bugfix, read-only
   `check_pin_throttle()`, token invalidation on set/remove, and audit
   vocabulary.
2. **Widget UI** — a Playwright headless-browser test
   (`run_widget_test.js`) serving the real, unedited `chat-widget.js` and
   mocking only the network endpoints. All 9 checks passed: no runtime JS
   errors, the prechat PIN field renders/expands and is submitted with the
   form, and — critically — the options panel's "PIN Protection" row now
   opens without the `pinRow is not defined` crash that existed before this
   fix.

All touched PHP files pass `php -l`; `chat-widget.js` passes `node --check`.

## Files changed

- `admin/includes/chat-auth.php`
- `admin/chat-start.php`
- `admin/chat-widget.js`
- `admin/chat-manage.php`
- `admin/chat-pin-setup.php` (new file, copied from the worker's delivered
  folder to its documented live path — not authored fresh)
