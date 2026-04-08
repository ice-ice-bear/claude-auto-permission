---
name: learn-permissions
description: |
  Learn and consolidate Claude Code auto-permissions from approved tool uses. Reads settings.local.json,
  classifies safe vs destructive commands, generalizes patterns, and merges into auto-permission.json.
  Use when the user says "learn permissions", "update permissions", "sync permissions",
  "clean up permissions", or wants to consolidate approved tool permissions.
allowed-tools:
  - Bash(node ~/.claude/hooks/permission-learner.mjs *)
  - Bash(cat */.claude/settings.local.json)
  - Bash(cat */.claude/auto-permission.json)
  - Bash(ls *)
---

# Learn Permissions

Consolidates manually-approved Claude Code permissions into the hook-based auto-permission system.

## What It Does

1. Reads `.claude/settings.local.json` (where Claude Code stores your "yes" approvals)
2. Classifies each permission as **safe** or **destructive**
3. Generalizes specific commands into glob patterns (e.g., `git commit -m 'fix'` -> `git commit *`)
4. Merges safe patterns into `.claude/auto-permission.json`
5. Cleans up `settings.local.json` (removes migrated entries)
6. Reports destructive commands for manual review

## How to Run

### Single repo (current directory):
```bash
node ~/.claude/hooks/permission-learner.mjs --repo /path/to/repo
```

### Dry run (preview without changes):
```bash
node ~/.claude/hooks/permission-learner.mjs --dry-run --repo /path/to/repo
```

### All repos at once:
Run against each repo directory that has a `.claude/settings.local.json`.

## Workflow

When invoked:

1. **Ask the user** which scope: current repo, specific directory, or all repos
2. **Dry-run first** — show summary of what will change
3. **Get confirmation** before writing
4. **Apply** — merge safe patterns, report destructive ones
5. **Show summary** — what was added, what was flagged

## Destructive Commands (Always Flagged)

These are NEVER auto-approved:
- `rm`, `rmdir`, `shred`
- `git push --force`, `git reset --hard`, `git clean -f`, `git branch -D`
- `kill`, `pkill`, `killall`
- `sudo`, `dd`, `mkfs`
- SQL: `DROP`, `TRUNCATE`, `DELETE FROM`
- `docker system prune`, `docker rm`, `docker rmi`

## Output Format

The script outputs JSON with:
- `toAdd` — patterns that will be added to auto-permission.json
- `destructive` — commands that were flagged and skipped
- `alreadyCovered` — count of entries already handled by existing patterns
- `removableFromLocal` — entries that can be cleaned from settings.local.json
