# Pending Blockers — Remediation Plan

Date: 2026-12-24 · Repo: petcenter-monorepo (`adopt/`) · Mode: plan (no source edits made)

## Current verified state (evidence, not claims)

- **Rate-limiter fix** (`check-pet-match-status.php`) is LIVE and byte-exact on `main`
  (commit `8b5c04a` restored `cb5e632`; sha256 `ff068358…` == `cb5e632`). Functional:
  20 allowed → 429 from #21, clean no-leak body, fail-open works. Baseline
  `run-checks.sh --all adopt` → PASS=144 FAIL=0 SKIP=0. This is NOT a blocker.
- **Account system**: canonical files exist only in `Reports New/new-files-account1/signin/`
  (all lint clean). Live `adopt/signin/` has only a placeholder `index.html`
  ("List a Pet — coming soon"); `adopt/apply/config.php` **never existed** (not in git,
  not in Reports New/Workers). Canonical `account-config.php:28` unguardedly requires it.
  Live `signup-submit.php:22` + `verify-email.php` currently **fatal** on the missing
  `signin/account-config.php`.
- **STATUS_NOTIFY_KEY**: source files in `Workers zip files/unified-status-dashboard-task-9/`
  (`notify-config.php`, `api/badge.php`) and `.../task-9/CROSS-SITE_.../installments/send-status-notification.php`.
  Key is read from `.env` (never hardcoded). Value documented in Task-9-Completion.md —
  **must not be copied into repo/chat/commits**.
- **B5/B6**: `adopt/account/settings/index.html` and `adopt/merchants/index.html` are
  **NOT deployed** (glob: no files). B5 = localStorage stub, doc says on hold pending D1.
  B6 = base shell with reserved anchor sections for B4/G1/C6/C1a.
- **pet-match aria-live**: matched badges ALREADY live with `aria-live="polite"` on 7
  category pages + detail (TASK-7a anchors). `aria-atomic` appears in **no** live file
  (commit 77a7081 not in working tree).
- **DB**: no MySQL/MariaDB server in sandbox; prod-DB E2E = SKIP/unknown unless a local
  DB is provisioned.

---

## Blocker 1 — Account system deployment (Worker 06/CEO + live-DB)

**Gate**: `adopt/apply/config.php` is missing and required (unguarded) by the canonical
`signin/account-config.php`. This is the one cross-file blocker; everything else is
deployment + live-DB.

1. **Resolve `apply/config.php` (OPEN DECISION — see bottom).**
   - Option A (recommended, fast): integrator creates `adopt/apply/config.php` as a thin
     loader that requires the existing `adopt/contact-us/contact-config.php` (which already
     defines `SMTP_*` and loads `contact-us/vendor/autoload.php` for PHPMailer). No secret
     is duplicated into the new file. Follow-up ticket: move SMTP creds to `.env` and have
     `apply/config.php` read them from env (see security note).
   - Option B: wait for Worker 06 to supply a correct `apply/config.php` (keeps Reports New
     pristine; slower).
2. Deploy canonical files to live paths (exact, per Reports New rule):
   `adopt/signin/{account-config,account-setup,csrf-token,login-submit,logout,resend-verification,reset-password,forgot-password-submit}.php`
   and `adopt/signup/{index,signup-submit,verify-email}.php`.
3. Replace live `adopt/signup/index.html` with the canonical wired version
   (it posts to `/signin/csrf-token.php` + `/signup/signup-submit.php`; the live one is a
   dead form with no submit wiring).
4. One-time `adopt/signin/account-setup.php` (CREATE TABLE) against the **live** DB —
   CEO/ops only (needs live DB creds; cannot be run from sandbox, never commit creds).
5. Deploy downstream pages that depend on the account system: `adopt/verify/index.html`
   (B1) and `adopt/account/index.html` (F1) — only after step 2/4 exist.
6. E2E: signup → email verify → login → reset, against local (sandbox) and/or live DB.

**Validation**: `php -l` on all deployed PHP; functional E2E signup-submit returns 200
(not fatal) with a created account + verification mail queued; login/reset flows;
Playwright on `/signup/` and `/signin/`; `run-checks.sh --all adopt`.

**Security note**: `adopt/contact-us/contact-config.php` currently holds a **plaintext SMTP
password** (tracked). Rotating it and moving SMTP to `.env` is a separate CEO/security item;
do not print/commit the value (presence-check only).

---

## Blocker 2 — `STATUS_NOTIFY_KEY` activation (API key + `.env`, live)

1. Deploy source files to correct roots (files are in the Workers zip, not in-repo):
   - `notify-config.php` → `status.petcenterco.com` root
   - `api/badge.php` → `status.petcenterco.com/api/badge.php`
   - `send-status-notification.php` → `adopt.petcenterco.com/installments/send-status-notification.php`
2. Add `STATUS_NOTIFY_KEY=<value>` to **two** live `.env` files:
   - `status.petcenterco.com/.env` (new)
   - `/adopt/admin/.env` (existing, alongside `BNPL_INTERNAL_READ_KEY`)
   Value is documented in `Task-9-Completion.md` (§ activation item). **Do not copy it into
   the repo, chat, or any commit** — place it directly on the servers.
3. Validate: `notify-config.php` loads the key (no placeholder); `send-status-notification.php`
   accepts `X-Status-Notify-Key` via `hash_equals` and rejects a wrong/absent key with 401.

**Owner**: live-server/.env edits are CEO/ops (no live access from sandbox). Integrator
prepares/verifies files; CEO/ops applies keys.

---

## Blocker 3a — Rehoming B5/B6 stub pages (not deployed)

- **B5 `account/settings/index.html`**: localStorage stub, doc states it is **on hold**
  pending D1 account system; enquiry-attachment explicitly not started. **Recommendation: HOLD**
  — do not present a non-functional localStorage page as live account settings.
- **B6 `merchants/index.html`**: base shell with reserved anchor-commented sections for
  B4/G1/C6/C1a. **Recommendation**: deploy the base shell only if the CEO wants the route
  live as a placeholder; listings-grid + reserved sections stay pending their tasks.
- Validation (if deployed): HTML load returns 200; reserved sections render as empty
  anchors; Playwright screenshot; do **not** claim functional.

---

## Blocker 3b — pet-match `aria-live` enhancement (`aria-atomic`)

The matched badges are already live with `aria-live="polite"`; only `aria-atomic` is missing.
This is **self-contained front-end** on existing live elements — it does **not** need the
account system (prior "blocked on account system" label appears incorrect).

1. Add `aria-atomic="true"` to the matched-badge live regions on 7 category pages + detail
   (`pc-pet-card__matched-badge`, `pc-rec-card__matched-badge`, `heroMatchedBadge`).
2. Validate: Playwright — badge update announces; `grep aria-atomic` present on all targets;
   `run-checks.sh --all adopt`; inline-JS `node --check` where touched.

---

## Blocker 4 — Production-DB / live-DB E2E (no DB in sandbox)

Split into two, do not conflate:

- **4a. Sandbox local-DB E2E (recommended, actionable):** provision MariaDB locally
  (`apt-get install -y mariadb-server`), create a scratch DB, load schema via
  `chat-setup.php` / `account-setup.php` (`CREATE TABLE IF NOT EXISTS`), then run functional
  E2E against `localhost` (rate limit, signup/login/reset, pet-match lookup). This converts
  the current SKIP/unknown into a real pass **without production data**.
- **4b. Prod-DB E2E:** CEO/ops only (live DB + credentials they control). Cannot be done
  from sandbox; never commit or print credentials. Mark SKIP=unknown for anything not run.

---

## Cross-cutting rules

- Secrets: never print/commit; presence-check only (`test -n "$NAME"`). The STATUS_NOTIFY_KEY
  and SMTP password go on servers, not in repo.
- Reports New rule: use existing files exactly; only create files that exist nowhere (the
  `apply/config.php` shim qualifies; do not rebuild Reports New files).
- Merge to `main` immediately when verified (no owner word); direct-push fallback if PR
  token-refused. Update `SESSION_CONTEXT.md` (shared file — other sessions rewrite it; re-check
  before relying on it) and re-run the byte-verify script after any restore.
- Re-run `run-checks.sh --all adopt` after every file batch.

## Open decision (the one that changes step 1 of Blocker 1)

**`adopt/apply/config.php`:** Option A — integrator creates a thin loader shim requiring the
existing `adopt/contact-us/contact-config.php` (fast unblock; account system reuses contact
form's SMTP creds; follow-up to move SMTP to `.env`). Option B — wait for Worker 06 to supply
a correct `apply/config.php` (keeps deps clean; slower). **Recommended: A**, with the SMTP
`→ .env` follow-up ticket.
