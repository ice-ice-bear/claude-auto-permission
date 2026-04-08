#!/usr/bin/env node

// Selective Auto-Permission Hook for Claude Code
// Standalone script — no VSCode extension required.
//
// Reads .claude/auto-permission.json from the current project directory.
// Supports presets (node-dev, python-dev, fullstack-dev, safe-read, full-trust)
// and custom allow/deny overrides per tool, Bash command, MCP tool, and WebFetch domain.
//
// Hook protocol: reads tool use context from stdin, outputs permissionDecision
// or exits silently to let normal prompting happen.
// Deny wins: if a command matches both allow and deny, it is denied.

import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';

// ── Presets ──

const PRESETS = {
  'node-dev': {
    tools: ['Read', 'Glob', 'Grep', 'Edit', 'Write'],
    bash: {
      allow: [
        'npm run *', 'npm install *', 'npm test *', 'npm ci',
        'npx tsc *', 'npx vitest *', 'npx eslint *', 'npx vite *',
        'node *',
        'git status', 'git status *', 'git log *', 'git diff *',
        'git add *', 'git commit *', 'git branch *',
        'ls *', 'cat *', 'find *', 'cd *',
      ],
      deny: [
        'rm -rf *',
        'git push --force *',
        'git reset --hard *',
      ],
    },
    mcp: { allow: [], deny: [] },
    webfetch: { allow: [], deny: [] },
  },

  'python-dev': {
    tools: ['Read', 'Glob', 'Grep', 'Edit', 'Write'],
    bash: {
      allow: [
        'python *', 'python3 *',
        'uv run *', 'uv pip *', 'uv add *', 'uv sync *',
        'pip install *', 'pip3 install *',
        'pytest *', 'python -m pytest *',
        'ruff *', 'mypy *',
        'git status', 'git status *', 'git log *', 'git diff *',
        'git add *', 'git commit *', 'git branch *',
        'ls *', 'cat *', 'find *', 'cd *',
      ],
      deny: [
        'rm -rf *',
        'git push --force *',
        'git reset --hard *',
      ],
    },
    mcp: { allow: [], deny: [] },
    webfetch: { allow: [], deny: [] },
  },

  'fullstack-dev': {
    tools: ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Agent', 'WebSearch'],
    bash: {
      allow: [
        // Node/frontend
        'npm run *', 'npm install *', 'npm test *', 'npm ci',
        'npx tsc *', 'npx vitest *', 'npx eslint *', 'npx vite *',
        'node *',
        // Python/backend
        'python *', 'python3 *',
        'uv run *', 'uv pip *', 'uv add *', 'uv sync *',
        'pip install *', 'pip3 install *',
        'pytest *', 'python -m pytest *',
        'ruff *', 'mypy *',
        // Dev tools
        'make *', 'sqlite3 *', 'curl *', 'sleep *',
        'grep *', 'wc *', 'sort *', 'head *', 'tail *',
        // Git
        'git status', 'git status *', 'git log *', 'git diff *',
        'git add *', 'git commit *', 'git branch *',
        'git worktree *', 'git merge *', 'git checkout *',
        'git stash *', 'git show *', 'git rev-parse *',
        // Shell
        'ls *', 'cat *', 'find *', 'cd *', 'pwd',
        'mkdir *', 'touch *', 'cp *', 'mv *',
        'echo *', 'which *', 'env *', 'export *',
        // Hook scripts
        'sh -c *', 'bash *',
      ],
      deny: [
        'rm -rf *',
        'git push --force *',
        'git reset --hard *',
        'git clean -f*',
      ],
    },
    mcp: {
      allow: [
        'mcp__plugin_playwright_playwright__browser_*',
        'mcp__plugin_context7_context7__*',
      ],
      deny: [],
    },
    webfetch: {
      allow: [
        'github.com',
        'raw.githubusercontent.com',
        'api.github.com',
      ],
      deny: [],
    },
  },

  'safe-read': {
    tools: ['Read', 'Glob', 'Grep'],
    bash: {
      allow: [
        'ls *', 'cat *', 'find *',
        'git status', 'git status *', 'git log *', 'git diff *',
      ],
      deny: [],
    },
    mcp: { allow: [], deny: [] },
    webfetch: { allow: [], deny: [] },
  },

  'full-trust': {
    tools: ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Agent', 'WebSearch', 'WebFetch'],
    bash: {
      allow: ['*'],
      deny: [],
    },
    mcp: {
      allow: ['*'],
      deny: [],
    },
    webfetch: {
      allow: ['*'],
      deny: [],
    },
  },
};

// ── Pattern matching ──

function matchesPattern(value, pattern) {
  if (pattern === '*') return true;

  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`).test(value);
}

function matchesAnyPattern(value, patterns) {
  return patterns.some((p) => matchesPattern(value, p));
}

// ── Config resolution ──

function findConfigPath() {
  let dir = process.cwd();
  while (true) {
    const candidate = join(dir, '.claude', 'auto-permission.json');
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function loadConfig() {
  const configPath = findConfigPath();
  if (!configPath) return null;

  try {
    return JSON.parse(readFileSync(configPath, 'utf-8'));
  } catch {
    return null;
  }
}

function mergeArrays(...arrays) {
  return [...new Set(arrays.flat())];
}

function resolveConfig(config) {
  const preset = PRESETS[config.preset] || {
    tools: [], bash: { allow: [], deny: [] },
    mcp: { allow: [], deny: [] }, webfetch: { allow: [], deny: [] },
  };

  const tools = mergeArrays(preset.tools, config.tools?.allow || [])
    .filter((t) => !(config.tools?.deny || []).includes(t));

  const bashAllow = mergeArrays(preset.bash?.allow || [], config.bash?.allow || []);
  const bashDeny = mergeArrays(preset.bash?.deny || [], config.bash?.deny || []);

  const mcpAllow = mergeArrays(preset.mcp?.allow || [], config.mcp?.allow || []);
  const mcpDeny = mergeArrays(preset.mcp?.deny || [], config.mcp?.deny || []);

  const webfetchAllow = mergeArrays(preset.webfetch?.allow || [], config.webfetch?.allow || []);
  const webfetchDeny = mergeArrays(preset.webfetch?.deny || [], config.webfetch?.deny || []);

  return { tools, bashAllow, bashDeny, mcpAllow, mcpDeny, webfetchAllow, webfetchDeny };
}

// ── Main ──

function main() {
  let input = '';
  try {
    input = readFileSync(0, 'utf-8');
  } catch {
    process.exit(0);
  }

  const config = loadConfig();
  if (!config) {
    process.exit(0);
  }

  let toolName = '';
  let toolInput = {};
  try {
    const data = JSON.parse(input);
    toolName = data.tool_name || '';
    toolInput = data.tool_input || {};
  } catch {
    process.exit(0);
  }

  if (!toolName) {
    process.exit(0);
  }

  const resolved = resolveConfig(config);

  if (toolName === 'Bash') {
    const command = toolInput.command || '';
    if (matchesAnyPattern(command, resolved.bashDeny)) {
      process.exit(0);
    }
    if (matchesAnyPattern(command, resolved.bashAllow)) {
      outputAllow();
      return;
    }
    process.exit(0);
  }

  if (toolName === 'WebFetch') {
    const url = toolInput.url || '';
    let domain = '';
    try {
      domain = new URL(url).hostname;
    } catch {
      domain = url;
    }
    if (matchesAnyPattern(domain, resolved.webfetchDeny)) {
      process.exit(0);
    }
    if (matchesAnyPattern(domain, resolved.webfetchAllow)) {
      outputAllow();
      return;
    }
    process.exit(0);
  }

  if (toolName.startsWith('mcp__')) {
    if (matchesAnyPattern(toolName, resolved.mcpDeny)) {
      process.exit(0);
    }
    if (matchesAnyPattern(toolName, resolved.mcpAllow)) {
      outputAllow();
      return;
    }
    process.exit(0);
  }

  if (resolved.tools.includes(toolName)) {
    outputAllow();
    return;
  }

  process.exit(0);
}

function outputAllow() {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'allow',
    },
  }));
  process.exit(0);
}

main();
