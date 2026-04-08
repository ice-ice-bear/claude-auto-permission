# Claude Auto-Permission

A hook-based auto-permission system for [Claude Code](https://docs.anthropic.com/en/docs/claude-code). Manages tool permissions per-repo using presets and customizable allow/deny lists, so you don't have to approve every `git add` and `npm run build` manually.

## How It Works

```
~/.claude/hooks/selective-auto-permission.mjs   <-- shared hook (installed once)
~/.claude/hooks/permission-learner.mjs          <-- learns from your approvals
~/.claude/skills/learn-permissions/              <-- Claude Code skill wrapper
your-repo/.claude/auto-permission.json          <-- per-repo config
your-repo/.claude/settings.json                 <-- registers the hook
```

When Claude Code uses a tool, the hook:
1. Finds the nearest `.claude/auto-permission.json` (walks up from cwd)
2. Resolves the preset + custom overrides
3. Checks deny list first (deny always wins)
4. Returns `allow` if matched, or exits silently (normal prompting)

## Quick Start

### 1. Install the hooks and skill

```bash
git clone https://github.com/ice-ice-bear/claude-auto-permission.git
cd claude-auto-permission
chmod +x install.sh setup-repo.sh
./install.sh
```

### 2. Set up a repo

```bash
./setup-repo.sh /path/to/your-repo fullstack-dev
```

Or set up multiple repos at once:

```bash
for repo in ~/projects/*/; do
  ./setup-repo.sh "$repo" fullstack-dev
done
```

### 3. Start using Claude Code

Claude Code will auto-approve safe tools and commands defined by the preset. Destructive commands always prompt.

## Presets

| Preset | Tools | Bash Commands |
|--------|-------|---------------|
| `node-dev` | Read, Glob, Grep, Edit, Write | npm, npx, node, tsc, vitest, eslint, git (safe), shell basics |
| `python-dev` | Read, Glob, Grep, Edit, Write | python, uv, pip, pytest, ruff, mypy, git (safe), shell basics |
| `fullstack-dev` | + Agent, WebSearch | All of node + python + make, curl, docker, extended git |
| `safe-read` | Read, Glob, Grep | ls, cat, find, git status/log/diff (read-only) |
| `full-trust` | All tools | Everything (**use with caution**) |

All presets deny: `rm -rf`, `git push --force`, `git reset --hard`, `git clean -f`

## Customizing Per-Repo

Edit `.claude/auto-permission.json` in your repo:

```json
{
  "preset": "node-dev",
  "tools": {
    "allow": ["WebFetch"],
    "deny": ["Write"]
  },
  "bash": {
    "allow": ["docker compose *", "terraform plan *"],
    "deny": ["docker system prune *"]
  },
  "mcp": {
    "allow": ["mcp__plugin_playwright_playwright__*"],
    "deny": []
  },
  "webfetch": {
    "allow": ["github.com", "docs.python.org"],
    "deny": []
  }
}
```

- `tools.allow/deny` — add/remove Claude Code tools from the preset
- `bash.allow/deny` — add/block bash command patterns
- `mcp.allow/deny` — allow/block MCP tool patterns (supports wildcards)
- `webfetch.allow/deny` — allow/block WebFetch domains

## Pattern Syntax

Bash patterns use glob matching with `*` as wildcard:

| Pattern | Matches | Does NOT match |
|---------|---------|----------------|
| `npm run *` | `npm run build`, `npm run test` | `npmx`, `npm-run` |
| `git status` | `git status` (exact) | `git status -s` |
| `git status *` | `git status -s`, `git status --short` | `git statusx` |
| `*` | Everything | -- |

**Important**: Space before `*` matters! `ls*` matches `lsof`. `ls *` only matches `ls` + arguments.

## Permission Learner

When you approve a tool in Claude Code, it's saved to `.claude/settings.local.json`. Over time this file grows messy. The permission learner consolidates these into your `auto-permission.json`:

### Via Claude Code skill

Say `/learn-permissions` in Claude Code.

### Via command line

```bash
# Dry run (preview changes)
node ~/.claude/hooks/permission-learner.mjs --dry-run --repo /path/to/repo

# Apply
node ~/.claude/hooks/permission-learner.mjs --repo /path/to/repo

# Batch all repos
for repo in ~/projects/*/; do
  node ~/.claude/hooks/permission-learner.mjs --repo "$repo"
done
```

### What it does

1. Reads `settings.local.json` approved permissions
2. Classifies each as **safe** or **destructive**
3. Generalizes into glob patterns (`git commit -m 'fix bug'` -> `git commit *`)
4. Deduplicates redundant patterns (`git add *` dropped when `git *` exists)
5. Collapses MCP tools into wildcards (`mcp__plugin_playwright_playwright__*`)
6. Merges safe patterns into `auto-permission.json`
7. Cleans up `settings.local.json`

### Always flagged as destructive (never auto-approved)

- `rm`, `rmdir`, `shred`, `xargs rm`
- `git push --force`, `git reset --hard`, `git clean -f`, `git branch -D`
- `kill`, `pkill`, `killall`
- `sudo`, `dd`, `mkfs`, `chmod 777`
- SQL: `DROP TABLE`, `TRUNCATE`, `DELETE FROM`
- `docker system prune`, `docker rm`, `docker rmi`

## Deny Wins

If a command matches both allow and deny, **deny wins**. This applies at all levels:
- Within your config (deny overrides allow)
- Across Claude Code's settings layers (project deny overrides global allow)

## No Config = No Auto-Permission

If a repo has no `.claude/auto-permission.json`, the hook exits silently and Claude Code prompts normally. Repos are opt-in.

## File Structure

```
claude-auto-permission/
  hooks/
    selective-auto-permission.mjs   # Main hook (PreToolUse)
    permission-learner.mjs          # Learns from approved commands
  skills/
    learn-permissions/
      SKILL.md                      # Claude Code skill wrapper
  examples/
    auto-permission.fullstack-dev.json
    auto-permission.python-dev.json
    auto-permission.node-dev.json
    auto-permission.safe-read.json
  install.sh                        # Installs hooks + skill to ~/.claude/
  setup-repo.sh                     # Sets up a single repo
  README.md
```

## Testing

Test the hook manually from any repo directory:

```bash
cd /path/to/your-repo

# Should output allow JSON:
echo '{"tool_name":"Bash","tool_input":{"command":"npm run build"}}' \
  | sh -c 'node "$HOME/.claude/hooks/selective-auto-permission.mjs"'

# Should output nothing (denied pattern):
echo '{"tool_name":"Bash","tool_input":{"command":"rm -rf /"}}' \
  | sh -c 'node "$HOME/.claude/hooks/selective-auto-permission.mjs"'

# Should output nothing (not in allowlist):
echo '{"tool_name":"Bash","tool_input":{"command":"docker run evil"}}' \
  | sh -c 'node "$HOME/.claude/hooks/selective-auto-permission.mjs"'
```

## License

MIT
