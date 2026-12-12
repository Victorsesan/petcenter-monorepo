# PET CENTER — INTEGRATOR GUIDE FOR REPLIT AGENT

**You know nothing about this project yet. Read this whole file first. Then do the job below, and nothing else.**

---

## 1. WHO WE ARE AND WHAT YOU ARE FOR

Pet Center is an animal rescue and adoption organization with a live website (`adopt.petcenterco.com`) and an internal admin dashboard. The site is plain hand-written **HTML, CSS, JavaScript and PHP** on Hostinger shared hosting. There is **no framework, no build step, no package manager**. Every page carries its own CSS and JS inline. Data is flat JSON files, not a database. It is not a Node or Replit app; **do not try to run, preview, build, convert or "fix" it** (the `server.js` file in the repo is irrelevant to you).

The CEO (Victor) had many separate AI workers each build one improvement ("Task") on their own, unable to see each other's work. **All of them are already finished, and every zip is already uploaded to `intake/` — this is a large batch, not a trickle.** Each worker delivered **one zip per task**, named after their project and task number (for example `project-x-task-3.zip`), containing:
- a **completion file** (`Task-[id]-Completion.md`) at the top of the zip, listing every change to an existing file as **old code + new code**, wrapped in anchor comments; and
- any **brand-new files** the worker created, each at the live path the worker chose — workers could not see each other's choices, so two workers may have picked two different paths for related new work. You are the only one with every zip and both summary docs in front of you at once, so deciding the real final path for these is your call to make, not to ask about (section 4b).

**This is round one only: unzip, organize, and get every worker's code into the GitHub repository, in the right paths, pushed to `main`.** The CEO then publishes to the live server himself. You are **not** asked to write features, redesign, fix cross-worker bugs, or resolve "Bugs Found Outside Task Scope" in this round — that is a deliberate, separate round two later, once the CEO reviews each project against what its own manager actually required. For round one: apply what each worker documented, precisely, choose and make consistent the real paths for new files, and record everything else you notice rather than touching it.

Worker-side rules are in `WORKER-DELIVERY-GUIDE.md` (the CEO may also give you that file; you do not need it to work, but it explains what a valid zip, completion file and new file look like, including that workers were told to flag any path not found in the project summaries).

---

## 2. HARD RULES (NEVER BREAK THESE)

1. **Exact text only.** Change files only by exact find-and-replace of the documented old text with the documented new text, using a script or an edit tool. Never retype or "regenerate" a file. Never reformat, re-indent, re-wrap, change line endings, rename, or "clean up" anything without flagging first. Keep every comment and anchor exactly as written. However during the second round when fixing bugs and solving pending issues, only then are you allowed to do all these.
2. **If something doesn't match, stop that task and report it.** Never force it, never guess, never write a substitute except you're absolutely sure based on all the files and codes you have. An old snippet that is not found exactly once, a "new file" that is missing from the zip, a path you can't map: stop that task, leave the repo unchanged for it, and put it in your report.
3. **Secrets and private data.** Never open, print, copy, change or commit: `.env`, `config.php`, `pet.json`, anything under `applications/`, `uploads/`, `chat-media/`, `logs/`. Never print the GitHub token. If a command's output contains the token, do not repeat that output.
4. **Git safety.** Never force-push. Never rewrite history. Never delete branches. Never `git add -A` or `git add .`: add only the exact paths you changed. Never push to any branch except `main`. **Never touch the `adopt-deploy` branch**; the CEO publishes it.
5. **Start testing the site in first round.** In order to make sure they're no 404's make sure to launch the website and start verifying each navigation. 
6. **Do not commit Replit's own files** (`.replit`, `replit.nix`, `.config/`, `.cache/`, `.upm/`, `replit.md`, `node_modules/`, `__pycache__/`, anything in `intake/`). See setup step 5.
7. **Do not fix anything you weren't given, and do not fix bugs.** This round is unzip, organize, and push only. Workers flagged bugs, pending items, and doubts in their completion files precisely so nobody acts on them yet — collect every one of those into your report (section 6) and leave the code as given. A second, full round will go through each project against its manager's original requirements, bugs included; that is not this round.
8. **Setup needed tools in your environment.** Setup every recommended tools it has in its environment to ease this project and make it very efficient and accurate before touching anything.

---

## 3. ONE-TIME SETUP

**Before anything: the CEO must make sure this Repl is private.** The repository contains private customer application data. A public project would expose it. If the project is public, stop and tell the CEO.

Free-plan storage is limited (about 2 GB), and the full repository is about 640 MB, mostly photos and videos. So you use a **light clone**: about 25 MB on disk, all branches and history included, with media left out. Do not make a full clone.

1. **Token.** The CEO adds a Replit Secret named `GITHUB_TOKEN` (value: his GitHub access token). Secrets appear as environment variables. Check it exists **without printing it**: `[ -n "$GITHUB_TOKEN" ] && echo token-present || echo token-missing`.
2. **Check git:** `git --version` (needs 2.30 or newer; Replit has this).
3. **Light clone** (run exactly; one at a time, wait for it to finish):
```bash
cd ~/workspace
REPO_URL="https://Victorsesan:${GITHUB_TOKEN}@github.com/Victorsesan/petcenter-monorepo.git"
git clone --filter=blob:limit=1m --no-checkout "$REPO_URL" petcenter-monorepo
cd petcenter-monorepo
git sparse-checkout init --no-cone
printf '/*\n!*.mp4\n!*.jpg\n!*.jpeg\n!*.png\n!*.webp\n!*.ttf\n!*.afm\n!*.ufm\n' | git sparse-checkout set --no-cone --stdin
git checkout main
git remote set-url origin https://github.com/Victorsesan/petcenter-monorepo.git
git config user.name "Pet Center Integrator"
git config user.email "integrator@petcenterco.com"
```
   The last `remote set-url` removes the token from the saved settings, so the token never sits in a file. From now on, whenever you fetch or push, use the URL variable (set it again in each new shell with the first line above): `git pull --rebase "$REPO_URL" main` and `git push "$REPO_URL" HEAD:main`.
   If the clone says HTTP 429, wait 10 seconds and retry once. If it says the host is not allowed, stop and tell the CEO.
4. **Folders.** Keep incoming files **outside** the clone, in `~/workspace/intake/` (the CEO uploads each worker's zip there, named `[project-name]-task-[number].zip`). Keep a progress ledger at `~/workspace/intake/PROGRESS.md` (see section 7), and a running paths ledger at `~/workspace/intake/PATHS.md` (see section 4) — the second one matters even more than usual here, since workers picked their own paths for new files without seeing each other's choices.
5. **Keep Replit's own files out of git** (local only, not committed):
```bash
cd ~/workspace/petcenter-monorepo
printf '.replit\nreplit.nix\nreplit.md\n.config/\n.cache/\n.upm/\nnode_modules/\n__pycache__/\n.local/\n' >> .git/info/exclude
```
6. Confirm the layout: `ls adopt` should show `index.html`, `pets`, `admin`, `blog`, `apply`, and more. **The whole site lives inside the `adopt/` folder.** `adopt/` in the repo = `public_html/adopt/` on the server = the live site root.
7. **Check your own environment before touching any zip.** This is a large batch (many zips, many files), on a free plan, and accuracy matters more than speed. Before processing anything:
   - Confirm what's actually installed and its version: `python3 --version`, `php --version` (or `--help` if that fails), `node --version`, `unzip -v`, `jq --version`, `rsync --version`. Note what's missing.
   - If `php` or `node` are missing and you have permission to install packages in this environment (Replit's Nix package manager, or the Universal/multi-language Repl template), install them now, so the syntax checks in section 5G actually run instead of being skipped. If you can't install them, say so once in your first report rather than silently skipping every check.
   - Prefer `jq` for reading/diffing JSON task data if you generate any, and `rsync -a` over manual `cp` loops when copying many new files into the repo at once, since it's less error-prone for bulk copies.
   - Do this once, at the start, not per task.

---

## 4. WHERE EVERY FILE GOES, AND DECIDING FINAL PATHS FOR NEW FILES

### 4a. Existing files: source name → repo path

Completion files name existing pages by their **source** names. The repo uses **folder paths**. This is the verified mapping (all paths are inside `adopt/`):

| Source name in completion files | Repo path |
|---|---|
| `index.html` | `adopt/index.html` |
| `pets.html` | `adopt/pets/index.html` |
| `cats.html`, `dogs.html`, `birds.html`, `reptiles.html`, `small-mammals.html`, `livestocks.html`, `aquariums.html` | `adopt/pets/<name>/index.html` (for example `adopt/pets/cats/index.html`) |
| `pet-detail.html` | `adopt/pets/detail/index.html` |
| `blog-home.html` | `adopt/blog/index.html` |
| `blog-single.html` | `adopt/blog/post/index.html` |
| `blogs-data.js` | `adopt/blog/blogs-data.js` and `adopt/blog/post/blogs-data.js` (two copies; apply to the one the completion file names, and if it doesn't say, stop and ask) |
| `status.html` | `adopt/adoptions/status/index.html` |
| `adoption-application.html` | `adopt/apply/index.html` |
| `adoption-application.php`, `upload-temp.php` | `adopt/apply/<same name>` |
| `signin.html` (older name `rehome.html`, retired) | `adopt/signin/index.html` |
| `services.html` | `adopt/services/index.html` |
| `Testimonials.html` | `adopt/testimonials/index.html` |
| `contact-us.html` | `adopt/contact-us/index.html` |
| `admin-dashboard.html` | `adopt/admin/index.html` |
| any admin PHP/JS: `chat-*.php`, `chat-widget.js`, `stats.php`, `publish-pet.php`, `update-pet.php`, `get-pets.php`, … | `adopt/admin/<same name>` |

The repo also contains **leftover copies you must never edit**: anything in an `Old/` folder, and files like `Cats.html`, `Dogs.html`, `index8.html`, `inde8x.html`, `detail/index8.html`, `testimonia8ls.json`, `save-testimoni7al.php`. The live page is always the `index.html` at the mapped path.

If a completion file names an existing file that is not in the table: look for exactly one file with that name (`git ls-files | grep`). Exactly one match: use it. Zero or several: stop and ask.

### 4b. New files: you decide the one final path per project, because workers couldn't see each other

Workers built new files without seeing one another's work, so two workers on the same project may have put related new files at two different paths, or invented a path the project summaries never mention. **You, not any one worker, decide the single real path each new thing lives at**, and you keep every file's code pointed at that final path consistently. Do this once per project, before pushing that project's tasks:

1. **Gather every new-file claim for the project first.** Read every task's completion file for that project (Files Changed → "New file" rows, plus any path the worker flagged as not in the summary docs) before placing anything. Don't place task 1's new files, then discover task 3 assumed a different path for the same feature.
2. **Prefer a path already documented** in `adoption-website-project-summary.md` or `ADMIN_DASHBOARD_PROJECT_SUMMARY.md`. If one worker used the documented path and another invented a different one for what is clearly the same new page or feature, the documented path wins; note the discrepancy.
3. **If no summary doc covers it and workers disagree, decide it yourself and move on.** You are the one holding every worker's zip, every completion file, and both summary docs at once — nobody else in this process has that full picture, so this decision is yours to make, not to hand back. Pick the path that best fits the site's existing pattern (every page is `name/index.html`; backend files sit beside the feature's other files) and that the majority of that project's workers assumed, when there is a majority. On a genuine coin-flip, pick the more conventional-looking option and keep going. **Do not stop the task or wait for an answer over a path decision** — record it (step 5) and proceed.
4. **Make every reference consistent.** If you place a new page at a path different from what a worker's own code assumed internally (a link, a `fetch()` URL, a form `action`, an `include`/`require`), update those references inside that worker's new file to the path you chose, using the same exact-text-match discipline as section 5D. Do not leave a new file's own code pointing at a path you didn't use.
5. **Record every decision** in `intake/PATHS.md`: project, feature, the path you chose, which worker(s) assumed it, which worker(s) you had to remap, and your one-line reason. This ledger is the record of what you decided and why — not a queue of open questions. The CEO reads it in round two; it does not block round one.

A completion file's own "Live path" column is that worker's opinion only; your decision in this section is final.

---

## 5. HOW TO PROCESS ONE PROJECT'S TASKS (DO THIS FOR EACH ZIP, IN ORDER)

Process one project at a time, tasks within it in the order the CEO gives (default: ascending task number). **Shared files matter:** when two tasks in the same project change the same file, apply them one after the other in that order; the later one's old code may already contain the earlier one's new code, which is normal. If two old snippets overlap the same lines in a way that cannot both apply, **stop and flag the conflict** rather than guessing which one should win — report it exactly as it is, with both tasks named, and move to the next task.

**A. Unzip everything up front, once, into its own labeled folder.** Don't unzip one task right before processing it — with this many zips, do a single bulk pass first so nothing gets mixed up partway through:
```bash
cd ~/workspace/intake
for z in *.zip; do
  name="${z%.zip}"
  mkdir -p "tmp/$name"
  unzip -q "$z" -d "tmp/$name"
done
ls tmp/     # one folder per zip, same name as the zip — this is your map of everything you have
```
Each `tmp/[project-name]-task-[number]/` folder now holds that task's completion file at the top, and any new files at the paths the worker chose. Build a quick inventory before processing any of it: `for d in tmp/*/; do echo "$d: $(find "$d" -name 'Task-*-Completion.md')"; done` — this catches a zip with no completion file, or a wrongly-named one, before you've started applying anything.

**B. Check the task isn't already in the repo.** Run `git fetch "$REPO_URL" 'refs/heads/*:refs/remotes/origin/*'` and `git branch -r`. Some work was already pushed to branches (for example `origin/task/3` and `origin/task/rehoming-E2`), and tasks 1 through 11 of the original Super Project already have their anchors merged into `main` (check with `git grep -n "TASK-N START"` before assuming a task is new). If a branch exists for the task you were given, or its anchors already appear in the target files, **do not apply it again**. Report it and let the CEO decide. Skip that task.

**C. Read the completion file.** Confirm it has: Task Number, Files Changed table (with the Live-path column), Code Changes with old/new blocks and anchors, Bugs Found Outside Task Scope, and the pending/doubtful section. Note which files are **changed** and which are **new**, and which new-file paths the worker flagged as undocumented. Do not read other tasks' files for this step.

**D. Apply each existing-file change.** For every file named under Code Changes:
1. Map it to its repo path (section 4a). Confirm it exists.
2. For each block, take the old snippet and the new snippet **exactly** as written inside the code fences (no fence markers, no `Old code:`/`New code:` labels). The old snippet must occur **exactly once** in the target file. Zero or more than one: stop this task.
3. Replace old with new, with a script (Python `str.replace` on the exact text, count must equal 1) rather than by hand. **Check the file's line endings first** (`file path`): if it uses Windows (CRLF) endings, convert the snippets to match before replacing, and keep the file in CRLF. Never change a file's encoding or line endings.
4. If a block's format is unusual and your script can't parse it, do that block with a careful exact edit and note it in the report. Never skip it silently.
5. Large files (100 KB or more) are normal. Do **not** read them whole into your chat. Use `grep -n`, `sed -n 'A,Bp'` and scripts.

**E. Place new files at their final path.** For every file in the zip besides the completion file:
1. Decide its final repo path using section 4b (not necessarily the path the zip used, if you had to reconcile it against another worker's assumption).
2. **Refuse that file** if its chosen path: resolves outside `adopt/`, contains `..`, is `.env`, `config.php` or `pet.json`, sits under `applications/`, `uploads/`, `chat-media/` or `logs/`, or has an extension that is not one of: `html php js css json svg png jpg jpeg webp gif ico mp4 webm woff woff2 txt htaccess`. Report refused files; do not silently drop the whole task for one bad file.
3. Compare the zip's file list with the "New file" entries in the completion file. **They must match.** A listed new file missing from the zip, or an unlisted extra file: stop and report. **Never create a missing file yourself.**
4. If a target path **already exists** in the repo, it is not new: stop and report (the worker should have documented it as a change, not a new file).
5. Copy the files into `adopt/…` at the final path, fixing any internal reference as described in section 4b step 4.

**F. Sitewide consistency check.** Certain elements must be identical everywhere they appear: header, footer, and hamburger menu (canonical form documented in `adoption-website-project-summary.md`), and any shared file path. If this task's change touches one of these shared elements but the worker only applied it on their task's own page(s), **do not silently copy it to other pages yourself** — that is bug-fixing territory, deferred to round two. Instead, list every other page that should carry the same change in your report (section 6), so the CEO can see the inconsistency and assign it.

**G. Check.** For every `.php` file you changed or added: `php -l <file>` (if `php` is installed; otherwise say so in the report). For every `.js` file: `node --check <file>`. For every file you changed: every `TASK-… START` anchor has its matching `END` (a short script is fine). `git diff --stat` should show only the files you meant to change, with a plausible number of lines. Anything surprising: stop and look.

**H. Commit and push, one task at a time.**
```bash
git add <each changed file path>
git add --sparse <each new image/video path>     # media needs --sparse in this light clone (tested)
git status --short                               # confirm only intended files
git commit -m "Task [id]: merge [project-name] completion file ([n] changed, [m] new files)"
git push "$REPO_URL" HEAD:main
```
If the push is rejected, run `git pull --rebase "$REPO_URL" main`, then push again. If the rebase reports a conflict, **stop**: run `git rebase --abort`, and report. Never force.

**I. Record it** in `intake/PROGRESS.md`: task id, status (applied / stopped / skipped), the commit hash, one line of reason when not applied. Record any new-file path decision in `intake/PATHS.md` as described in section 4b.

---

## 6. THINGS TO COLLECT, NOT ACT ON

This whole round is collect-and-report for anything beyond mechanical apply-and-push. None of this gets fixed now; it is exactly what round two is for.

- **Bugs Found Outside Task Scope** from each completion file: copy them into your report as a list (task id, file, what, where). **Do not fix them.**
- **Pending/doubtful items** workers flagged in their completion files: copy these in too (task id, what they were unsure about).
- **Shared header/footer/menu changes**: if a task changed something that should be identical sitewide, do not copy it to other pages. List which pages would need it.
- **Conflicts between two tasks' documented changes** that could not both apply to the same lines: list both task ids, the file, and what each one wanted.
- **New-file path decisions you made**, especially any you had to resolve against disagreement between workers or that weren't in either summary doc: this is `intake/PATHS.md`, carried into the report as a record, not a question.
- Any mismatch between a completion file and the task it claims. You can't see the task assignments; just report anything odd (a file touched that the Files Changed table doesn't list, and so on).

---

## 7. USING YOUR CREDITS WELL (FREE PLAN)

- Work through shell scripts and `grep`/`sed`, not by pasting files into chat. Don't open the webview or preview.
- Keep chat replies to one or two lines per task. Do the full report once, at the end of a batch.
- Do tasks in small batches. After each task, `intake/PROGRESS.md` is the memory: if your credits run out or a new session starts, read it first and carry on from the first task not marked applied. Never redo an applied task.
- Don't ask the CEO questions you can answer from this file. Do ask when a rule here says "stop and ask".

---

## 8. YOUR REPORT TO THE CEO (AFTER EACH BATCH)

Short and in this shape:

1. **Table:** task id | result (applied / stopped / skipped) | commit hash | files changed | new files.
2. **Stopped or skipped:** for each, the exact reason (which snippet wasn't found in which file, which zip path was refused, which branch already exists, and so on).
3. **New-file path decisions:** the `intake/PATHS.md` list — feature, path chosen, who assumed what, your reason.
4. **Bugs found outside scope, and pending/doubtful items:** the collected list from both.
5. **Conflicts between tasks:** the collected list.
6. **Sitewide-consistency notes:** the pages you did not touch but that may need the same change.
7. A last line: "Pushed to `main`. Not published, not bug-fixed — round one only. Run your publish step; round two handles the collected items above."

You do not publish. The CEO runs the publish step to the live server after reading your report.
