#!/bin/bash
set -euo pipefail

# Claude Auto-Permission Installer
# Installs the hook scripts and skill into ~/.claude/

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
CLAUDE_DIR="$HOME/.claude"
HOOKS_DIR="$CLAUDE_DIR/hooks"
SKILLS_DIR="$CLAUDE_DIR/skills"

echo "Claude Auto-Permission Installer"
echo "================================="
echo ""

# ── Install hooks ──

mkdir -p "$HOOKS_DIR"

cp "$SCRIPT_DIR/hooks/selective-auto-permission.mjs" "$HOOKS_DIR/"
cp "$SCRIPT_DIR/hooks/permission-learner.mjs" "$HOOKS_DIR/"
chmod +x "$HOOKS_DIR/selective-auto-permission.mjs"
chmod +x "$HOOKS_DIR/permission-learner.mjs"

echo "[OK] Installed hooks to $HOOKS_DIR/"

# ── Install skill ──

mkdir -p "$SKILLS_DIR/learn-permissions"
cp "$SCRIPT_DIR/skills/learn-permissions/SKILL.md" "$SKILLS_DIR/learn-permissions/"

echo "[OK] Installed skill to $SKILLS_DIR/learn-permissions/"

# ── Summary ──

echo ""
echo "Installation complete!"
echo ""
echo "Next steps:"
echo ""
echo "  1. Add a per-repo config (.claude/auto-permission.json):"
echo ""
echo "     cp examples/auto-permission.fullstack-dev.json your-repo/.claude/auto-permission.json"
echo ""
echo "  2. Register the hook in your repo (.claude/settings.json):"
echo ""
echo "     You can use the setup-repo.sh helper:"
echo "       ./setup-repo.sh /path/to/your-repo fullstack-dev"
echo ""
echo "     Or manually add to .claude/settings.json:"
echo '     {'
echo '       "hooks": {'
echo '         "PreToolUse": [{'
echo '           "matcher": "",'
echo '           "hooks": [{'
echo '             "type": "command",'
echo '             "command": "sh -c '\''node \"$HOME/.claude/hooks/selective-auto-permission.mjs\"'\''",'
echo '             "timeout": 3'
echo '           }]'
echo '         }]'
echo '       }'
echo '     }'
echo ""
echo "  3. Use /learn-permissions in Claude Code to migrate existing approved permissions"
echo ""
