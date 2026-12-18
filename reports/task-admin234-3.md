# Task 3 — Chat Language Preference Selection & Notice

## Task Number

"Task 3 — Chat Language Preference Selection & Notice" (from
`ADMIN_PROJECTS_2_3_4_TASK_ASSIGNMENTS-1.md`, Admin-Project #4 of the
"Admin-Projects 2, 3, 4" tracker). Tagged `AP4-TASK-3` in code comments
(a bare `TASK-admin234-3` would be ambiguous because Admin-Project #1's
own differently-numbered Task 3 — PIN — writes to the same shared options
panel file; see cross-project coordination below).

## Branch / Report

- **Branch:** `task/admin234-3`
- **Report:** `reports/task-admin234-3.md` (this file)

## What Was Required

Before the chat panel opens, the customer selects their preferred chat
language from a dropdown listing each language by its own native name
("Español," not "Spanish"). The picker is pre-selected using the Shared
Data Contract priority order:

1. This browser's own last explicit choice (`localStorage` key
   `pc_chat_preferred_language`) — a returning customer's own prior pick
   always wins over re-detecting.
2. The sitewide Settings Widget's saved preference,
   `JSON.parse(localStorage.getItem('preferences')).lang`, guarded against
   a missing/malformed key.
3. Browser-detected language (`navigator.language`), reduced to a
   supported code — `zh-Hant`/`zh-TW`/bare `zh` all resolve to `zh-Hans`
   since Traditional Chinese isn't separately offered.
4. Configured default (`en`).

The customer can still change it manually. The selection is persisted
permanently against the customer's chat ID and email (not just the
current session) via `chat-start.php` (pre-chat gate) and
`chat-update-language.php` (options-panel re-picker inside an open
thread). The admin side can see the customer's selected language, stored
and exposed under the exact field name `preferred_chat_language` per the
Shared Data Contract — not renamed, so Tasks 1a/1b can read it alongside
a transcript.

Immediately after selecting a language, the customer is told they can
change it later from the same options panel that holds PIN and lock
settings, and that a change there also updates what the admin side sees.
Directly beneath that, the exact verbatim disclosure sentence is shown:

> "We always try our absolute best to provide ease of communications to
> our user's of all nationality, however on some occasions during peak
> hours we might have mostly English speaking customer care on standby
> whom might be able to chat with your selected language only through
> text(via our auto-translate) and not verbally."

Per Directive 16, this task only stores and displays the selected
language — it does not build or call a translation tool.

## Files Changed

| Source file name | Live path | Changed or New | Shared with another task? |
|---|---|---|---|
| `chat-config.php` | `adopt/admin/chat-config.php` | Changed | No |
| `chat-widget.js` | `adopt/admin/chat-widget.js` | Changed | Yes — also written by Admin-Project #1's Task 1 (session tokens), Task 3 (PIN), Task 4 (Lock Toggle), Task 5a (password) |
| `admin/index.html` | `adopt/admin/index.html` | Changed | No (admin dashboard; the tracker's `admin-dashboard.html` name maps to this live `index.html` path) |
| `chat-update-language.php` | `adopt/admin/chat-update-language.php` | New | No |

`chat-setup.php` and `chat-migrate.php` already carried the
`preferred_chat_language` column and migration from a prior merge — not
re-edited here. `chat-start.php` already carried the `preferredLanguage`
read/sync/response on all three paths (explicit chat ID, email match, new
thread) — not re-edited here. `chat-poll.php`, `chat-admin-poll.php`, and
`chat-transcript.php` already expose `preferred_chat_language` — not
re-edited here.

## Code Changes

### `adopt/admin/chat-config.php`

Added (wrapped in `// AP4-TASK-3 START / END`):

- `CHAT_SUPPORTED_LANGUAGES` — array of ISO 639-1 codes (except Chinese,
  which uses `zh-Hans`) mapped to each language's own NATIVE name.
- `CHAT_DEFAULT_LANGUAGE` = `'en'`.
- `chatValidLanguage($lang)` — mirrors `chatValidReason()` exactly,
  validates a submitted language code against `CHAT_SUPPORTED_LANGUAGES`.

These are required because `chat-start.php` (already integrated) calls
`chatValidLanguage()` and `CHAT_DEFAULT_LANGUAGE` on every path — without
them the backend would fail with undefined function/constant.

### `adopt/admin/chat-widget.js`

Added (wrapped in `<!-- AP4-TASK-3 START / END -->` / `// AP4-TASK-3 START / END`):

- `SUPPORTED_LANGUAGES`, `DEFAULT_LANGUAGE`, `LANGUAGE_STORAGE_KEY`
  (`pc_chat_preferred_language`) constants mirroring chat-config.php.
- `resolveDefaultLanguage()` — implements the 4-step priority order from
  the Shared Data Contract.
- `state.preferredLanguage` — widget state field.
- CSS: `.pcw-accessibility-panel.ap4-lang-panel.open { max-height: 260px; }`
  — the language re-picker reuses `.pcw-accessibility-panel`'s collapse/
  expand mechanics with its own open-state height.
- **Pre-chat gate (`renderPreChatGate`):** language dropdown using the
  existing `CUSTOM_DROPDOWN_DESIGN_DOCUMENTATION` custom-dropdown pattern
  (hidden input + custom div UI, same as the reason dropdown),
  pre-selected via `resolveDefaultLanguage()`, plus the verbatim notice
  paragraph directly under the picker. `languageField` appended to the
  form after `pinField`. `preferredLanguage: selectedLanguage` added to
  the submit payload. `state.preferredLanguage = json.preferredLanguage ||
  selectedLanguage` synced on success. `closeLangDropdown` listener
  cleaned up on submit.
- **Pre-chat gate error/retry (`renderPreChatGateWithError`):** same
  language dropdown + `languageField`, `preferredLanguage` added to
  `retryPayload`, state synced on success.
- **Options panel (`buildOptionsSheet`):** self-contained language
  re-picker section (own `languageRow` + own `languagePanel` expandable
  sub-panel) appended after Task 4's Lock Toggle section, never
  interleaved with PIN's or Lock's sections. Calls
  `chat-update-language.php` to persist against the open thread.
- `document.addEventListener('click', closeLangDropdown)` for outside-
  click dismissal.

### `adopt/admin/index.html` (admin dashboard)

Added (wrapped in `<!-- AP4-TASK-3 START / END -->`):

- `chatAdmin.activeThreadMeta: null` — shared-state field holding the full
  thread row (incl. `preferred_chat_language`) for the currently open
  thread, readable by Task 1a/1b's transcription features.
- Reset `chatAdmin.activeThreadMeta = null` in `openThreadDetail()` on
  thread switch.
- `AP4_CHAT_LANGUAGES` constant mirroring chat-config.php's
  `CHAT_SUPPORTED_LANGUAGES` (same keys/native-name values).
- Language display in `buildAdminBanner()`'s meta line:
  `&middot; Language: <native name or code or '—'>`, same `&middot;`
  -separated style as Chat ID / Reason.
- `chatAdmin.activeThreadMeta = thread` in `loadThreadMeta()` so the raw
  row is available on shared state, not just rendered into banner HTML.

### `adopt/admin/chat-update-language.php` (NEW)

Small single-purpose endpoint that lets a customer change their
`preferred_chat_language` from within an already-open thread (the options
panel's re-picker), since `chat-start.php` only runs from the pre-chat
gate. Hardened to call `chatRequireSessionToken()` per Admin-Project #1
Task 1's contract. Validates the language via `chatValidLanguage()`.
Returns `{success, chatId, preferredLanguage}`.

## Undocumented path

`adopt/chat-update-language.php` requires
`adopt/admin/includes/chat-auth.php` at runtime
(`require_once __DIR__ . '/includes/chat-auth.php'`).

`admin/includes/` does not appear in `ADMIN_DASHBOARD_PROJECT_SUMMARY.md`'s
documented file-structure tree. This folder and `chat-auth.php` were
introduced by Admin-Project #1's Task 1 (session tokens) and Task 3 (PIN),
which this task merged against — not by this task. Verified present in
the live tree (`adopt/admin/includes/chat-auth.php` exists, 25,664 bytes),
so `chat-update-language.php` will not fail at runtime.

## Cross-project coordination

The options panel file (`adopt/admin/chat-widget.js`) is shared across
three tasks from two trackers: Admin-Project #1's Task 3 (PIN), Task 4
(Lock Toggle), and this task (Admin-Project #4's Task 3, Chat Language
Preference). Per the project file's merge-order instruction
(Admin-Project #1's Task 3 first, then Task 4 and this task in parallel;
whichever finishes second does the final integration/lint pass), this
task's language section is appended after Task 4's Lock Toggle section,
as a self-contained block with its own heading/anchor and settings row,
never interleaved with PIN's or Lock's.

Anchor-comment naming for this shared file: Admin-Project #1 also has a
"Task 3" writing into this file, so a bare `TASK-admin234-3` would be
ambiguous. This task's options-panel additions use `AP4-TASK-3` anchors
(`<!-- AP4-TASK-3 START / END -->` / `// AP4-TASK-3 START / END`).
Admin-Project #1's task numbers explicitly named: Task 3 (PIN) and Task 4
(Lock Toggle).

DOM namespace: new element IDs/classes in the shared panel are not
prefixed here (the existing `pcw-` convention is used consistently across
PIN/Lock/language rows per the shared-panel structural contract).

## Shared Data Contract

Canonical field name: `preferred_chat_language`. Format: ISO 639-1
two-letter code, lowercase, with the confirmed exception `zh-Hans` for
Simplified Chinese (not bare `zh`). Default source priority:
`preferences.lang` from `localStorage` → browser-detected → configured
default (`en`). Task 3 stores and exposes this under the exact name
`preferred_chat_language`; Task 1a/1b read it for transcript display.
No translation is built or called by this task (Directive 16).

## Bugs Found Outside Task Scope

None. `chat-admin-list.php` was reviewed (every query uses `SELECT
t.*`/`t.*`, so `preferred_chat_language` reaches it automatically) and
needs no changes.

## Verification

- `php -l adopt/admin/chat-config.php` → No syntax errors
- `php -l adopt/admin/chat-update-language.php` → No syntax errors
- `node --check adopt/admin/chat-widget.js` → Syntax OK
- `adopt/admin/index.html` — HTML with embedded JS; visually reviewed
  against the completion doc's `admin-dashboard.html` blocks (applied to
  the live `index.html` path per the actual file on disk)
- Backend paths already integrated and verified present:
  `chat-setup.php` (`preferred_chat_language VARCHAR(10) NULL` column),
  `chat-migrate.php` (`ADD COLUMN IF NOT EXISTS preferred_chat_language`),
  `chat-start.php` (preferredLanguage read/sync/response on all 3 paths),
  `chat-poll.php` / `chat-admin-poll.php` / `chat-transcript.php`
  (`preferred_chat_language` in response)

## Report location

`reports/task-admin234-3.md` — this file, per the task assignment's
required report path.
