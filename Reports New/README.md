# Reports New — index

Source: owner's `Reports New2` zip (received 2026-12-15), recursively unzipped.
Replaced the previous `Reports New/` contents in full (34 worker files) with
this set (38 worker files) — the 6 previous provenance subfolders are unchanged
in content; 2 new subfolders were added (`geo-filter-newfile (1)`, `new-files`).

Layout rule (unchanged): each inner zip's contents are preserved exactly under
a subfolder named after that zip. **Before building any new file mentioned in a
report, search this folder first — if the file exists here, upload/use it
exactly; never build your own version** (see `Workers zip files/Main-Prompt.txt`
strict rule). The integrator still makes the final path decision where worker
paths conflict or are mixed up.

| Subfolder (source zip) | Files |
|---|---|
| `geo-filter-newfile (1)/` ← `geo-filter-newfile (1).zip` (new 2026-12-14) | `adoptions/pets/geo-filter.php` |
| `new-file-htaccess/` ← `new-file-htaccess.zip` | `adoptions/pet-match-status-rate-limits/.htaccess` |
| `new-files/` ← `new-files.zip` (new 2026-12-14) | `admin/chat-pin-setup.php`, `admin/chat-session-token-setup.php`, `admin/includes/.htaccess` |
| `new_files/` ← `new_files.zip` | `chat-pin-setup.php`, `task-admin-project-1-task-3.md` |
| `new-files-account-1/` ← `new-files-account-1.zip` | `admin/chat-pin-setup.php` |
| `new-files-account1/` ← `new-files-account1.zip` | `signin/account-config.php`, `signin/account-setup.php`, `signin/csrf-token.php`, `signin/forgot-password-submit.php`, `signin/login-submit.php`, `signin/logout.php`, `signin/resend-verification.php`, `signin/reset-password.php`, `signup/index.html`, `signup/signup-submit.php`, `signup/verify-email.php` |
| `new-files-claude-session-1/` ← `new-files-claude-session-1.zip` | `admin/includes/.htaccess` |
| `WEB-PROJECTS-1-2-Task1-reconstruction-new-files/` ← `WEB-PROJECTS-1-2-Task1-reconstruction-new-files.zip` | `ar/index.html`, `en/index.html`, `es/index.html`, `fr/index.html`, `pt/index.html`, `zh/index.html`, `assets/i18n/{ar,es,fr,pt,zh}/{common,index}.json` (10), `assets/js/i18n-core.js`, `assets/js/lang-redirect.js` |

Total: 38 worker files + this README = 39 tracked files.
