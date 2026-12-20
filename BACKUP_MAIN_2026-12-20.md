# Protected backup of `main` — December 20, 2026

This document records the protected restore point created for the website after the verified update completed on December 20, 2026.

## Exact restore point

- Repository: `Victorsesan/petcenter-monorepo`
- Source branch: `main`
- Commit: `b6f3b6f083117413b59a6c840f6865a29e489df4`
- Commit date: `2026-12-20T14:46:21+00:00`
- Commit subject: docs(SESSION_CONTEXT): re-add 2026-12-18 final-round sweep section (dropped by shared-file rewrite)
- Full repository tree: `5f4c70fa51bdc6aaf0d3fcd9ce629217c5029a93`
- Website source: `adopt/`

## Protected references

- Backup branch: `backup/main-20261220-b6f3b6f`
- Backup tag: `backup-main-20261220-b6f3b6f`
- Documentation branch: `backup-docs/main-20261220-b6f3b6f`

The backup branch and tag point directly to commit `b6f3b6f083117413b59a6c840f6865a29e489df4`. They are the exact restore point. The documentation branch contains this file and is intentionally separate so the exact backup branch and tag remain byte-for-byte tied to the backed-up commit.

## What was not changed

- `main` was not modified.
- `adopt-deploy` was not modified by this backup operation.
- Existing historical backup and forensic references were not modified.
- No website files were edited as part of this backup operation.

## Restore instructions

To inspect the protected version without changing the active branch:

```bash
git fetch origin backup/main-20261220-b6f3b6f --tags
git show backup-main-20261220-b6f3b6f
git archive backup-main-20261220-b6f3b6f:adopt -o adopt-backup.tar
```

To restore `main` later, do not overwrite it casually. First create a safety backup of its then-current state, verify the required approval, and then use the protected tag:

```bash
git fetch origin backup/main-20261220-b6f3b6f --tags
git branch backup/main-before-restore-<date> origin/main
git switch main
git reset --hard backup-main-20261220-b6f3b6f
git push --force-with-lease origin main
```

The protected commit hash and tree hash above should be checked before any restoration.
