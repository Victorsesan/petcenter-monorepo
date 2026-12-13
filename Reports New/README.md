# Reports New — new files created by worker reports

Uploaded 2026-12-13 from the owner's `Report New` zip. The outer zip contained
6 inner zips; every inner zip was unzipped (recursively — no deeper nesting
existed) and its contents are preserved **exactly as they were inside its zip**,
under a subfolder named after that zip. Provenance is kept on purpose: the zip
name is the only link back to the report/worker that created the files, and
per `Workers zip files/Main-Prompt.txt` the integrator — not the uploader —
makes the final placement decision (paths inside worker zips are not always
100% accurate and may be mixed up between related workers).

Per Main-Prompt: a report is **not complete** till its new files mentioned in
`Workers zip files/main-report.md` have been uploaded to the website at their
correct paths (to prevent 404s). Before implementing any report, STOP and read
`Workers zip files/report-fix.txt`.

| Subfolder (source zip) | Files | Intended site-relative paths inside |
|---|---|---|
| `new-file-htaccess/` | 1 | `adoptions/pet-match-status-rate-limits/.htaccess` |
| `new-files-account-1/` | 1 | `admin/chat-pin-setup.php` |
| `new-files-account1/` | 11 | `signin/` (8 php) + `signup/` (index.html, signup-submit.php, verify-email.php) |
| `new-files-claude-session-1/` | 1 | `admin/includes/.htaccess` |
| `new_files/` | 2 | `chat-pin-setup.php`, `task-admin-project-1-task-3.md` |
| `WEB-PROJECTS-1-2-Task1-reconstruction-new-files/` | 18 | `ar|en|es|fr|pt|zh/index.html`, `assets/i18n/<lang>/{common,index}.json`, `assets/js/{i18n-core,lang-redirect}.js` |

Total: 34 files. No file collisions occur if the tree were ever flattened;
flattening was deliberately not done (would destroy provenance) — say the word
and it can be restructured.
