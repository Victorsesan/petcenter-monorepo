# Your setup page — in plain words

> You do **not** need to know programming for any of this. Almost everything below is
> work Kilo does by itself. Your only jobs are: click **Allow** when Kilo asks,
> reply with **one word**, or do the three small things in Part 1.
> ⚠️ **Golden rule: never paste any password or token value into chat.** Kilo never
> needs to see values — it only checks that something exists.

---

## Part 1 — The only 3 things only YOU can do

### 1. Make your free GitHub "key" (token) — about 2 minutes, clicks only
Nobody can create this for you — it belongs to your account. (It's free.)

1. Open **github.com** in your browser and sign in (if not already).
2. Click your round profile picture (top-right) → **Settings**.
3. On the left menu, scroll down → **Developer settings**.
4. Click **Personal access tokens** → **Fine-grained tokens**.
5. Click the **Generate new token** button.
6. Name it anything (example: `Pet Center Kilo`). Set expiry to **No expiration** if
   you prefer not to redo this; otherwise pick a date you'll remember.
7. Under **Repository access**, choose **Only select repositories** and tick
   **petcenter-monorepo**.
8. Under **Permissions**, set these three to **Read and write**: **Contents**,
   **Pull requests**, **Issues**. Leave everything else as "No access".
9. Scroll to the bottom, click **Generate token**, and copy the code it shows you —
   it will be shown only once. Keep it somewhere safe (your own notes/password app).
10. **Do not paste it into chat. Ever.** Kilo does not need the value.

### 2. Tell your computer where that key is (one setting)
Kilo needs to find the key by its name: `GITHUB_TOKEN`.

- **If you use the Kilo cloud/workspace:** ask Kilo in chat *"please check if
  GITHUB_TOKEN is set"* — if it says no, follow the steps Kilo shows you for your
  workspace settings (usually: workspace settings → environment variables → add
  name `GITHUB_TOKEN` → paste value there → save). The value goes **only** in that
  settings box, never in chat.
- **If you run Kilo on your own computer:** Kilo will give you one short instruction
  for your operating system when you ask. It involves opening a terminal and pasting
  **one line** — Kilo writes the line for you; you only paste and press Enter.

Then reply in chat with exactly: **`token set`**

### 3. Drop in any reference file you want Kilo to match
Example: the HTML page your homepage must look exactly like.

1. Upload/drop the file into the workspace (same place you uploaded files before).
2. Tell Kilo its filename in one short message.

Kilo then checks the file is really there and remembers it for every future session.
If the file is missing, Kilo says so by name — it will never guess what should be in it.

---

## Part 2 — Kilo does these. You only click Allow or reply one word.

| What happens | Your part | Kilo's part |
|---|---|---|
| Safety hook on every commit | Nothing (or one Allow click) | Copies and switches on the checker; verifies it |
| PHP tools (checking + testing your PHP pages) | Nothing (one Allow click) | Installs PHP itself before checking/testing any PHP work — you will never hear "no PHP tool" from a session again |
| Free extra tools (memory, thinking, files, git, docs lookup, browser) | Reply one word: **`enable all`** | Writes all settings itself; installs the browser tool; checks each one works |
| Browser testing of pages | Click **Allow** when prompted | Installs the browser itself if missing, opens your pages, tests every page change live, and takes screenshots |
| Merging finished work into your main branch | Nothing — automatic (your standing rule) | Kilo merges to `main` immediately once work is verified complete, so every worker sees live code in `main`; if checks fail it fixes first or reports blocked with the exact error |
| Any command Kilo wants to run | Click **Allow** (or Deny) | Runs it, shows you the result; if denied, Kilo reports that step as blocked — no silent retries |

**Tool switch-ons still wait for your word — merges don't.** Kilo will not
install or switch tools on without `enable all` / `token set`. But merging
finished work into `main` now happens automatically the moment checks pass
(your standing rule, so every worker sees live code in `main` and stays in
sync), and Kilo proves each landing and quotes the merge commit.

---

## Part 3 — What you will see when it's working

- Every new Kilo session on this project is *instructed* to start by invoking the
  `session-foundation` skill and reading the shared status file
  (`SESSION_CONTEXT.md`). Honest limit (proven 2026-12-12): instructions being
  loaded does not force a session to follow them — one fresh session skipped
  orientation and only owned up when challenged. Two mechanical backstops exist:
  the safety hook blocks bad commits, and Kilo now also loads `AGENTS.md` (which
  repeats the "orient first" order) into every session. That same `AGENTS.md`
  now also carries the core of your standing orders from `Main-Prompt.txt`
  (reading order, search-first rule, "task not complete until…" checks,
  new-file/path rules), and every session is ordered to read the full
  `Main-Prompt.txt` first — and re-read it in long chats, when switching
  task, and before calling work done — so it stops being forgotten. If a session ever jumps
  straight into work without orienting, one line fixes the moment: *"Stop. Run
  session-foundation Phases 0–2 and report the deviation."* A good session will
  do it and tell you plainly — that honesty is part of the setup.
- Kilo checks its own code changes before calling anything "done" and shows you the
  check results.
- **Seeing a session's work visually — no hosting, no localhost:** just ask any
  session *"show me the page"*. It will test the page live in a real browser
  (Playwright), save a screenshot you can open from your downloads, and for
  self-contained pages also publish a copy that you open in your normal browser
  at `victorsesan.github.io/petcenter-monorepo/previews/<page>.html` (GitHub
  Pages, refreshed automatically each time work merges to `main`) — so you can
  see the result and give feedback immediately, with nothing to run or host
  yourself. Screenshots always work; the web link works for single-file pages.
  **One-time switch-on (about four clicks, once only):** the preview folder is
  already published in your repo — turning on the web link is repo
  *Settings → Pages → Deploy from a branch → Branch `main`, Folder `/docs` →
  Save*. (Kilo tried to switch this on through GitHub's programming interface
  three times and GitHub refused its key, so this single setting is yours.)
  After that one-time step, every future preview link works automatically.
- If two chats/sessions work at the same time, each announces which files it is
  working on so they don't overwrite each other.

## If something looks missing or goes wrong

- **"I lost my GitHub key (token)."** No problem — it cannot be recovered, and it
  doesn't need to be. Repeat Part 1 step 1 to make a new one, replace the old value
  in the same settings box (Part 1 step 2), and you can also delete/revoke the lost
  one in GitHub settings at any time. Then reply `token set`.
- **"Files or chats seem to have disappeared."** Kilo workspaces sometimes reset
  and wipe things that were never saved to GitHub. Saved work is safe in two
  places: the GitHub branch `kilo/lucid-meteor-pcv`, and your downloadable copies
  in `/artifacts/kilo-session-foundation/`. Kilo is required to tell you if
  anything was lost — it must never pretend nothing happened.
- **"Kilo says the merge/install is blocked."** That usually means one
  thing is missing (your word, your key, or an Allow click). Kilo must tell you
  in plain words exactly which step stopped and what single action unblocks it.
  Finished, checked work merges to `main` automatically the moment checks pass
  (your standing rule) — merges never wait for your word; only switching new
  tools on does.
- **"A merge went wrong."** Merges made through pull requests can be undone
  safely (Kilo uses the Undo/`revert` path). Tell Kilo what looks wrong —
  undoing is Kilo's job, not yours.
- **"One of the free extra tools failed to switch on."** The rest of the system
  still works without it — Kilo is designed that way. Kilo reports which tool
  failed; switching it off again is always safe.
- **"I clicked Deny by accident."** Just tell Kilo in chat. That step pauses;
  Kilo will ask again when it's actually needed. Nothing breaks permanently
  from a wrong click.
- **"I uploaded a screenshot/photo but Kilo says it can't see it."** The upload
  button accepting your picture does not mean every Kilo model can view images —
  some text-only models can't. Kilo is now required to first try reading the
  picture's text automatically (a free text-extraction tool), and to show you
  what it read as proof. If that fails too, Kilo will ask you to type the
  headings you see. You never need to re-upload the same picture over and over.
- **"I made a Kilo profile (example: 'Website Integrator') and pinned/defaulted
  it."** Good — pinning it to this repository means sessions for this repo load
  your profile automatically. Kilo still needs your three words below; the
  profile holds settings, the repo files hold the working rules.

## Words Kilo listens for from you

- `enable all` → Kilo switches on the free extra tools + browser testing.
- `token set` → Kilo checks (without seeing it) that your GitHub key is in place,
  then enables GitHub features.
- `merge` → no longer needed: merges to `main` happen automatically the moment
  work is verified complete; Kilo proves each landing and quotes the merge commit.

That's the whole list. Everything else is Kilo's typing, not yours.
