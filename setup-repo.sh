#!/bin/bash
set -euo pipefail

# Set up auto-permission for a single repo
# Usage: ./setup-repo.sh /path/to/repo [preset]
#
# Presets: node-dev, python-dev, fullstack-dev, safe-read, full-trust
# Default: fullstack-dev

REPO_PATH="${1:?Usage: ./setup-repo.sh /path/to/repo [preset]}"
PRESET="${2:-fullstack-dev}"

CLAUDE_DIR="$REPO_PATH/.claude"
AUTO_PERM="$CLAUDE_DIR/auto-permission.json"
SETTINGS="$CLAUDE_DIR/settings.json"

VALID_PRESETS="node-dev python-dev fullstack-dev safe-read full-trust"
if ! echo "$VALID_PRESETS" | grep -qw "$PRESET"; then
  echo "Error: Invalid preset '$PRESET'"
  echo "Valid presets: $VALID_PRESETS"
  exit 1
fi

mkdir -p "$CLAUDE_DIR"

# ── Create auto-permission.json ──

if [ -f "$AUTO_PERM" ]; then
  echo "[SKIP] $AUTO_PERM already exists"
else
  cat > "$AUTO_PERM" <<EOF
{
  "preset": "$PRESET",
  "tools": { "allow": [], "deny": [] },
  "bash": { "allow": [], "deny": [] },
  "mcp": { "allow": [], "deny": [] },
  "webfetch": { "allow": [], "deny": [] }
}
EOF
  echo "[OK] Created $AUTO_PERM (preset: $PRESET)"
fi

# ── Add hook to settings.json ──

HOOK_CMD="sh -c 'node \"\$HOME/.claude/hooks/selective-auto-permission.mjs\"'"

if [ -f "$SETTINGS" ]; then
  if grep -q "selective-auto-permission" "$SETTINGS" 2>/dev/null; then
    echo "[SKIP] Hook already registered in $SETTINGS"
    exit 0
  fi

  # Merge hook into existing settings.json using node
  node -e "
    const fs = require('fs');
    const settings = JSON.parse(fs.readFileSync('$SETTINGS', 'utf-8'));
    settings.hooks = settings.hooks || {};
    settings.hooks.PreToolUse = settings.hooks.PreToolUse || [];
    settings.hooks.PreToolUse.unshift({
      matcher: '',
      hooks: [{
        type: 'command',
        command: \"$HOOK_CMD\",
        timeout: 3
      }]
    });
    fs.writeFileSync('$SETTINGS', JSON.stringify(settings, null, 2) + '\n');
  "
  echo "[OK] Added hook to existing $SETTINGS"
else
  cat > "$SETTINGS" <<EOF
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "",
        "hooks": [
          {
            "type": "command",
            "command": "sh -c 'node \"\\\$HOME/.claude/hooks/selective-auto-permission.mjs\"'",
            "timeout": 3
          }
        ]
      }
    ]
  }
}
EOF
  echo "[OK] Created $SETTINGS with hook"
fi

echo ""
echo "Done! Repo '$REPO_PATH' is now configured with preset '$PRESET'."
echo "Customize by editing $AUTO_PERM"
