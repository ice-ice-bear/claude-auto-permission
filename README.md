# Claude Auto-Permission

A hook-based auto-permission system for [Claude Code](https://docs.anthropic.com/en/docs/claude-code). Manages tool permissions per-repo using presets and customizable allow/deny lists, so you stop approving every `git add` and `npm run build` manually — while destructive commands always prompt.

## The Problem

Claude Code asks permission for every tool use. You end up clicking "yes" hundreds of times for safe operations like reading files, running tests, and committing code. The built-in `settings.local.json` accumulates one-off approvals that become a mess across repos and don't transfer to other devices.

## The Solution

A single shared hook + per-repo config files:

```
~/.claude/                                         # Shared across all repos
  hooks/
    selective-auto-permission.mjs                   # PreToolUse hook
    permission-learner.mjs                          # Learns from your approvals
  skills/
    learn-permissions/SKILL.md                      # /learn-permissions skill

your-repo/.claude/                                  # Per-repo config
  auto-permission.json                              # Preset + custom rules
  settings.json                                     # Registers the hook
```

## Prerequisites

- **Node.js** >= 18 (the hooks are ES modules)
- **Claude Code** >= 1.0 (needs PreToolUse hook support)
- **macOS or Linux** (Windows untested but should work with Git Bash)

Verify:
```bash
node --version    # v18+ required
claude --version  # Claude Code installed
```

## End-to-End Setup

### Step 1: Clone and install

```bash
git clone https://github.com/ice-ice-bear/claude-auto-permission.git
cd claude-auto-permission
chmod +x install.sh setup-repo.sh
./install.sh
```

This copies the hook scripts to `~/.claude/hooks/` and the skill to `~/.claude/skills/`. Nothing in your repos is touched yet.

### Step 2: Set up your repos

**Single repo:**
```bash
./setup-repo.sh /path/to/your-repo fullstack-dev
```

**All repos in a directory:**
```bash
for repo in ~/projects/*/; do
  ./setup-repo.sh "$repo" fullstack-dev
done
```

**With different presets per repo:**
```bash
./setup-repo.sh ~/projects/my-api python-dev
./setup-repo.sh ~/projects/my-frontend node-dev
./setup-repo.sh ~/projects/my-fullstack fullstack-dev
./setup-repo.sh ~/projects/legacy-code safe-read
```

This creates two files in each repo's `.claude/` directory:
- `auto-permission.json` — the preset + your custom rules
- `settings.json` — registers the hook (merges with existing hooks if present)

### Step 3: Verify it works

```bash
cd /path/to/your-repo

# Should print JSON with permissionDecision: "allow"
echo '{"tool_name":"Bash","tool_input":{"command":"git status"}}' \
  | sh -c 'node "$HOME/.claude/hooks/selective-auto-permission.mjs"'

# Should print nothing (not allowed, falls through to normal prompting)
echo '{"tool_name":"Bash","tool_input":{"command":"rm -rf /"}}' \
  | sh -c 'node "$HOME/.claude/hooks/selective-auto-permission.mjs"'

# Should print nothing (unknown command, prompts user)
echo '{"tool_name":"Bash","tool_input":{"command":"some-unknown-tool --flag"}}' \
  | sh -c 'node "$HOME/.claude/hooks/selective-auto-permission.mjs"'
```

### Step 4: Start Claude Code

Open Claude Code in any configured repo. You'll notice:
- File reads, edits, greps — auto-approved (no prompt)
- `git add`, `git commit`, `npm run build` — auto-approved
- `rm -rf`, `git push --force` — still prompts you
- Unknown commands — still prompts you (and gets learned for next time)

## How the Permission Lifecycle Works

```
  Claude Code wants to run a tool
          |
          v
  ┌─────────────────────────────┐
  │  PreToolUse Hook fires      │
  │  (selective-auto-permission)│
  └─────────────┬───────────────┘
                |
        ┌───────┴────────┐
        |                |
   In deny list?    In allow list?
        |                |
       YES              YES
        |                |
   Exit silently    Output "allow"
   (prompt user)    (auto-approved)
        |
        v
  User sees prompt
        |
   ┌────┴────┐
   |         |
  "Yes"     "No"
   |         |
   v         v
  Saved to   Denied
  settings.local.json
   |
   v
  ┌───────────────────────────────┐
  │  /learn-permissions           │
  │  (run periodically)           │
  │                               │
  │  1. Read settings.local.json  │
  │  2. Classify safe/destructive │
  │  3. Generalize patterns       │
  │  4. Merge → auto-permission   │
  │  5. Clean settings.local.json │
  └───────────────────────────────┘
          |
          v
  Next time: auto-approved!
```

The system **learns over time**. Commands you approve get consolidated into `auto-permission.json` via the learner, so they're auto-approved from then on.

## Presets

| Preset | Tools Auto-Approved | Bash Commands Auto-Approved |
|--------|-------|---------------|
| `node-dev` | Read, Glob, Grep, Edit, Write | npm, npx, node, tsc, vitest, eslint, git (safe), ls/cat/find |
| `python-dev` | Read, Glob, Grep, Edit, Write | python, uv, pip, pytest, ruff, mypy, git (safe), ls/cat/find |
| `fullstack-dev` | + Agent, WebSearch | All of node + python + make, curl, docker, extended git, shell utils |
| `safe-read` | Read, Glob, Grep | ls, cat, find, git status/log/diff only |
| `full-trust` | All tools | Everything (**use with caution**) |

**Every preset denies:** `rm -rf *`, `git push --force *`, `git reset --hard *`, `git clean -f*`

### Choosing a preset

- **Building a Node/React/Next.js app?** → `node-dev`
- **Building a Python/FastAPI/Django app?** → `python-dev`
- **Full-stack with Docker, multiple languages?** → `fullstack-dev`
- **Just reading/exploring someone else's code?** → `safe-read`
- **Your own sandbox where you trust everything?** → `full-trust`

## Customizing Per-Repo

Edit `.claude/auto-permission.json` in your repo. The preset provides the base; your overrides layer on top.

```json
{
  "preset": "node-dev",
  "tools": {
    "allow": ["WebFetch", "Agent"],
    "deny": ["Write"]
  },
  "bash": {
    "allow": ["docker compose *", "terraform plan *", "aws s3 *"],
    "deny": ["docker system prune *", "terraform destroy *"]
  },
  "mcp": {
    "allow": ["mcp__plugin_playwright_playwright__*"],
    "deny": []
  },
  "webfetch": {
    "allow": ["github.com", "docs.python.org", "stackoverflow.com"],
    "deny": []
  }
}
```

### How overrides work

| Field | Effect |
|-------|--------|
| `tools.allow` | Adds tools to the preset's list |
| `tools.deny` | Removes tools from the preset's list |
| `bash.allow` | Adds command patterns to the preset's allowlist |
| `bash.deny` | Adds patterns that **block even if allowed by preset** |
| `mcp.allow/deny` | Same logic for MCP server tools |
| `webfetch.allow/deny` | Same logic for WebFetch domains |

### Pattern syntax

Bash and MCP patterns use glob matching with `*` as wildcard:

| Pattern | Matches | Does NOT match |
|---------|---------|----------------|
| `npm run *` | `npm run build`, `npm run test` | `npmx`, `npm-run` |
| `git status` | `git status` (exact) | `git status -s` |
| `git status *` | `git status -s`, `git status --short` | `git statusx` |
| `docker compose *` | `docker compose up -d`, `docker compose logs` | `docker run` |
| `mcp__plugin_playwright_playwright__*` | Any Playwright MCP tool | Other MCP tools |
| `*` | Everything | -- |

**Important**: Space before `*` matters! `ls*` matches `lsof`. `ls *` only matches `ls` + arguments.

## Permission Learner

When you approve a tool in Claude Code, it saves the permission to `.claude/settings.local.json`. Over time this file accumulates hundreds of specific, one-off entries. The permission learner consolidates them.

### What it does

```
settings.local.json                    auto-permission.json
─────────────────                      ────────────────────
Bash(git commit -m 'fix login':*)  →   git commit *
Bash(git commit -m 'update deps':*)    (generalized)
Bash(git add src/app.ts:*)         →   (dropped — covered by "git *"
Bash(npm run build:*)              →   npm run *
Bash(npm run test -- --watch:*)        (generalized)
Bash(pkill -f "node server":*)    →   FLAGGED as destructive
Bash(rm -rf dist:*)               →   FLAGGED as destructive
```

### Using the learner

**Via Claude Code skill (recommended):**
```
/learn-permissions
```

**Via command line:**
```bash
# Preview what would change (safe, no writes)
node ~/.claude/hooks/permission-learner.mjs --dry-run --repo /path/to/repo

# Apply changes
node ~/.claude/hooks/permission-learner.mjs --repo /path/to/repo

# Batch — all repos in a directory
for repo in ~/projects/*/; do
  node ~/.claude/hooks/permission-learner.mjs --repo "$repo"
done
```

### Destructive commands (never auto-approved)

The learner flags these and leaves them for manual review:

| Category | Commands |
|----------|----------|
| File deletion | `rm`, `rmdir`, `shred`, `xargs rm` |
| Git destructive | `git push --force`, `git reset --hard`, `git clean -f`, `git branch -D`, `git checkout .` |
| Process killing | `kill`, `pkill`, `killall` |
| Database | `DROP TABLE`, `TRUNCATE`, `DELETE FROM` |
| Docker | `docker system prune`, `docker rm`, `docker rmi` |
| System | `sudo`, `dd`, `mkfs`, `chmod 777` |

## How the Three Config Files Coexist

Claude Code uses a layered permission system. This project works alongside it:

| File | Scope | Who writes it | Purpose |
|------|-------|--------------|---------|
| `.claude/auto-permission.json` | Per-repo | You (+ learner) | Preset-based rules for the hook |
| `.claude/settings.json` | Per-repo | You (+ setup script) | Registers the hook + other hooks |
| `.claude/settings.local.json` | Per-repo | Claude Code | Stores your manual "yes" approvals |

**Flow:**
1. The **hook** reads `auto-permission.json` and auto-approves matching commands
2. Commands not matched fall through to **normal prompting**
3. When you say "yes", Claude Code saves it to `settings.local.json`
4. Periodically, the **learner** migrates safe entries from `settings.local.json` → `auto-permission.json`
5. `settings.local.json` gets cleaned up (only destructive/path entries remain)

**They never conflict** — the hook adds auto-approval on top, it never blocks what `settings.local.json` already allows.

## Day-to-Day Workflow

### Week 1: Initial setup
1. Run `install.sh` and `setup-repo.sh` for your repos
2. Use Claude Code normally — most common operations are already covered by presets
3. When prompted for something new, say "yes" if it's safe

### Ongoing: Periodic learning
Every few days (or when `settings.local.json` feels bloated):
```
/learn-permissions
```
This consolidates your recent approvals into the preset config.

### When adding a new repo
```bash
./setup-repo.sh /path/to/new-repo python-dev
```

### When you need a new pattern
Edit `auto-permission.json` directly:
```json
{
  "bash": {
    "allow": ["terraform plan *", "aws s3 ls *"]
  }
}
```

## Multi-Device Setup

This is the primary use case for this repo. Your `auto-permission.json` files live in each project repo (committed or gitignored — your choice). The hooks live in `~/.claude/` on each device.

### On a new device

```bash
# 1. Install hooks (one time)
git clone https://github.com/ice-ice-bear/claude-auto-permission.git
cd claude-auto-permission
./install.sh

# 2. Set up repos (auto-permission.json may already exist if committed)
for repo in ~/projects/*/; do
  ./setup-repo.sh "$repo" fullstack-dev
done
```

### Keeping devices in sync

**Option A: Commit `auto-permission.json` to each repo** (recommended for personal repos)
- Permissions travel with the repo
- `git pull` on the other device picks them up
- Add `.claude/settings.local.json` to `.gitignore` (device-specific)

**Option B: Keep `auto-permission.json` in `.gitignore`** (recommended for team repos)
- Each developer manages their own permissions
- Run `setup-repo.sh` on each device independently

**Option C: Dotfiles repo**
- Symlink `~/.claude/hooks/` from your dotfiles
- Carry hook scripts across devices automatically

### What transfers vs. what doesn't

| Transfers (via this repo) | Doesn't transfer (device-specific) |
|--------------------------|-------------------------------------|
| Hook scripts | `settings.local.json` (manual approvals) |
| Skill definitions | Read path overrides (absolute paths) |
| `auto-permission.json` (if committed) | Destructive command approvals |

## Updating

When this repo gets new presets or learner improvements:

```bash
cd claude-auto-permission
git pull
./install.sh    # Re-copies hooks + skill
```

Your per-repo `auto-permission.json` files are untouched.

## Uninstalling

```bash
# Remove hooks and skill
rm ~/.claude/hooks/selective-auto-permission.mjs
rm ~/.claude/hooks/permission-learner.mjs
rm -rf ~/.claude/skills/learn-permissions

# Remove per-repo configs (optional)
rm your-repo/.claude/auto-permission.json
# Edit your-repo/.claude/settings.json to remove the PreToolUse hook entry
```

Claude Code will fall back to normal prompting for everything.

## Troubleshooting

### Hook not firing (still prompted for everything)

1. Check `.claude/settings.json` has the hook registered:
   ```bash
   cat your-repo/.claude/settings.json | grep "selective-auto-permission"
   ```
2. Check `.claude/auto-permission.json` exists:
   ```bash
   cat your-repo/.claude/auto-permission.json
   ```
3. Test the hook manually:
   ```bash
   cd your-repo
   echo '{"tool_name":"Read","tool_input":{}}' \
     | sh -c 'node "$HOME/.claude/hooks/selective-auto-permission.mjs"'
   ```
   Should output JSON with `permissionDecision: "allow"`.

### Hook errors in Claude Code

If you see hook timeout errors:
- Check Node.js is in your PATH: `which node`
- The hook timeout is 3 seconds — should be plenty, but increase in `settings.json` if needed

### Permission learner says "No settings.local.json found"

This means Claude Code hasn't saved any manual approvals yet for that repo. Use Claude Code in the repo first, approve some tools, then run the learner.

### Auto-permission.json has too many entries

Run the learner with `--dry-run` to review, then clean up manually. Remove patterns that are already covered by the preset (e.g., `git add *` is redundant if you're using `fullstack-dev` which already has it).

## File Structure

```
claude-auto-permission/
  hooks/
    selective-auto-permission.mjs   # Main PreToolUse hook
    permission-learner.mjs          # Learns from approved commands
  skills/
    learn-permissions/
      SKILL.md                      # Claude Code /learn-permissions skill
  examples/
    auto-permission.fullstack-dev.json
    auto-permission.python-dev.json
    auto-permission.node-dev.json
    auto-permission.safe-read.json
  install.sh                        # Installs hooks + skill to ~/.claude/
  setup-repo.sh                     # Sets up a single repo
  README.md
  LICENSE
```

## License

MIT
