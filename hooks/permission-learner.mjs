#!/usr/bin/env node

// Permission Learner for Claude Code
// Reads .claude/settings.local.json approved permissions,
// classifies them as safe vs destructive, generalizes into glob patterns,
// and merges safe ones into .claude/auto-permission.json.
//
// Usage:
//   node ~/.claude/hooks/permission-learner.mjs [--dry-run] [--auto] [--repo /path/to/repo]
//
// Flags:
//   --dry-run   Show what would change without writing files
//   --auto      Skip interactive prompts, only merge safe commands
//   --repo      Specify repo path (defaults to cwd)

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { join } from 'path';

// ── Destructive patterns (always require manual approval) ──

const DESTRUCTIVE_PATTERNS = [
  // File deletion
  /^rm\s/,
  /^rmdir\s/,
  /^shred\s/,
  /\bxargs\s+rm\b/,
  /\bxargs\s+-0\s+rm\b/,
  // Git destructive
  /^git\s+push\s+--force/,
  /^git\s+push\s+-f\b/,
  /^git\s+reset\s+--hard/,
  /^git\s+clean\s+-f/,
  /^git\s+branch\s+-D\b/,
  /^git\s+checkout\s+\.\s*$/,
  /^git\s+restore\s+\.\s*$/,
  // Process killing
  /^kill\s+-9\b/,
  /^kill\s/,
  /^pkill\s/,
  /^killall\s/,
  // Database destructive
  /\bdrop\s+(table|database|schema|index)\b/i,
  /\btruncate\s+table\b/i,
  /\bdelete\s+from\b/i,
  // Docker destructive
  /^docker\s+system\s+prune/,
  /^docker\s+rm\b/,
  /^docker\s+rmi\b/,
  // Dangerous shell
  /^sudo\s/,
  /^chmod\s+777\b/,
  />\s*\/dev\//,
  /\bmkfs\b/,
  /\bdd\s+if=/,
];

// ── Pattern generalization rules ──

const GENERALIZATION_RULES = [
  { match: /^git\s+(add|commit|push|pull|fetch|merge|rebase|checkout|switch|branch|stash|show|log|diff|status|remote|tag|worktree|rev-parse|rm|mv|cherry-pick|revert)\b/, generalize: (m) => `git ${m[1]} *` },
  { match: /^npm\s+(run|install|test|ci|start|build|exec|init|pack|publish|version|audit|outdated|list|ls|prune|dedupe|cache|config|set|get|view|info|search|link|unlink|update|uninstall|remove)\b/, generalize: (m) => `npm ${m[1]} *` },
  { match: /^npx\s+(\S+)/, generalize: (m) => `npx ${m[1]} *` },
  { match: /^python3?\s/, generalize: () => 'python3 *' },
  { match: /^pip3?\s+install\b/, generalize: () => 'pip install *' },
  { match: /^pip3?\s+(\w+)/, generalize: (m) => `pip ${m[1]} *` },
  { match: /^uv\s+(run|pip|add|sync|remove|lock|venv|init|self|tool|cache|python)\b/, generalize: (m) => `uv ${m[1]} *` },
  { match: /^pytest\b/, generalize: () => 'pytest *' },
  { match: /^ruff\b/, generalize: () => 'ruff *' },
  { match: /^mypy\b/, generalize: () => 'mypy *' },
  { match: /^docker\s+compose\s+(up|down|logs|ps|build|exec|run|restart|stop|start|pull|push|config|create|events|images|kill|pause|unpause|port|top|version)\b/, generalize: (m) => `docker compose ${m[1]} *` },
  { match: /^docker\s+(build|run|exec|logs|ps|images|pull|push|tag|inspect|network|volume|compose)\b/, generalize: (m) => `docker ${m[1]} *` },
  { match: /^cargo\s+(build|test|run|check|clippy|fmt|bench|doc|clean|update|add|remove|install|publish|new|init)\b/, generalize: (m) => `cargo ${m[1]} *` },
  { match: /^hugo\b/, generalize: () => 'hugo *' },
  { match: /^make\b/, generalize: () => 'make *' },
  { match: /^curl\b/, generalize: () => 'curl *' },
  { match: /^wget\b/, generalize: () => 'wget *' },
  { match: /^gh\s+(issue|pr|repo|api|run|release|gist|auth|config|label|project|search|status|workflow|codespace|extension)\b/, generalize: (m) => `gh ${m[1]} *` },
  { match: /^ls\b/, generalize: () => 'ls *' },
  { match: /^cat\b/, generalize: () => 'cat *' },
  { match: /^find\b/, generalize: () => 'find *' },
  { match: /^grep\b/, generalize: () => 'grep *' },
  { match: /^head\b/, generalize: () => 'head *' },
  { match: /^tail\b/, generalize: () => 'tail *' },
  { match: /^wc\b/, generalize: () => 'wc *' },
  { match: /^sort\b/, generalize: () => 'sort *' },
  { match: /^sed\b/, generalize: () => 'sed *' },
  { match: /^awk\b/, generalize: () => 'awk *' },
  { match: /^mkdir\b/, generalize: () => 'mkdir *' },
  { match: /^touch\b/, generalize: () => 'touch *' },
  { match: /^cp\b/, generalize: () => 'cp *' },
  { match: /^mv\b/, generalize: () => 'mv *' },
  { match: /^echo\b/, generalize: () => 'echo *' },
  { match: /^du\b/, generalize: () => 'du *' },
  { match: /^file\b/, generalize: () => 'file *' },
  { match: /^chmod\b/, generalize: () => 'chmod *' },
  { match: /^which\b/, generalize: () => 'which *' },
  { match: /^env\b/, generalize: () => 'env *' },
  { match: /^export\b/, generalize: () => 'export *' },
  { match: /^pwd$/, generalize: () => 'pwd' },
  { match: /^osascript\b/, generalize: () => 'osascript *' },
  { match: /^sqlite3\b/, generalize: () => 'sqlite3 *' },
  { match: /^ssh\b/, generalize: () => 'ssh *' },
  { match: /^sips\b/, generalize: () => 'sips *' },
  { match: /^brew\b/, generalize: () => 'brew *' },
  { match: /^defaults\s+(read|write|delete)\b/, generalize: (m) => `defaults ${m[1]} *` },
  { match: /^firecrawl\b/, generalize: () => 'firecrawl *' },
  { match: /^xmllint\b/, generalize: () => 'xmllint *' },
  { match: /^ps\b/, generalize: () => 'ps *' },
  { match: /^sh\s+-c\b/, generalize: () => 'sh -c *' },
  { match: /^bash\b/, generalize: () => 'bash *' },
  { match: /^node\b/, generalize: () => 'node *' },
  { match: /^xargs\b/, generalize: () => 'xargs *' },
];

// ── Parse a Claude Code permission string ──

function parsePermission(perm) {
  const bashMatch = perm.match(/^Bash\((.+?)(?::(\*))??\)$/);
  if (bashMatch) {
    return { type: 'bash', command: bashMatch[1], raw: perm };
  }

  const webFetchMatch = perm.match(/^WebFetch\(domain:(.+)\)$/);
  if (webFetchMatch) {
    return { type: 'webfetch', domain: webFetchMatch[1], raw: perm };
  }

  const skillMatch = perm.match(/^Skill\((.+)\)$/);
  if (skillMatch) {
    return { type: 'skill', name: skillMatch[1], raw: perm };
  }

  const mcpMatch = perm.match(/^(mcp__.+)$/);
  if (mcpMatch) {
    return { type: 'mcp', tool: mcpMatch[1], raw: perm };
  }

  const readMatch = perm.match(/^Read\(\/(.+)\)$/);
  if (readMatch) {
    return { type: 'read_path', path: readMatch[1], raw: perm };
  }

  return { type: 'tool', name: perm, raw: perm };
}

// ── Classify and generalize ──

function isDestructive(command) {
  return DESTRUCTIVE_PATTERNS.some(pattern => pattern.test(command));
}

function generalizeBashCommand(command) {
  for (const rule of GENERALIZATION_RULES) {
    const match = command.match(rule.match);
    if (match) {
      return rule.generalize(match);
    }
  }
  const firstWord = command.split(/\s+/)[0];
  if (firstWord) return `${firstWord} *`;
  return command;
}

function matchesGlob(value, pattern) {
  if (pattern === '*') return true;
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`).test(value);
}

function isCoveredBy(pattern, existingPatterns) {
  return existingPatterns.some(existing => matchesGlob(pattern, existing));
}

function generalizeMcpTool(toolName) {
  const match = toolName.match(/^(mcp__[^_]+_[^_]+_[^_]+__)/);
  if (match) {
    return `${match[1]}*`;
  }
  const parts = toolName.split('__');
  if (parts.length >= 3) {
    return parts.slice(0, -1).join('__') + '__*';
  }
  return toolName;
}

// ── Main ──

function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const repoIdx = args.indexOf('--repo');
  const repoPath = repoIdx !== -1 ? args[repoIdx + 1] : process.cwd();

  const settingsLocalPath = join(repoPath, '.claude', 'settings.local.json');
  const autoPermPath = join(repoPath, '.claude', 'auto-permission.json');

  if (!existsSync(settingsLocalPath)) {
    console.log(JSON.stringify({ status: 'skip', repo: repoPath, reason: 'No settings.local.json found' }));
    process.exit(0);
  }

  let settingsLocal;
  try {
    settingsLocal = JSON.parse(readFileSync(settingsLocalPath, 'utf-8'));
  } catch (e) {
    console.error(`Failed to parse ${settingsLocalPath}: ${e.message}`);
    process.exit(1);
  }

  const permissions = settingsLocal?.permissions?.allow || [];
  if (permissions.length === 0) {
    console.log(JSON.stringify({ status: 'skip', repo: repoPath, reason: 'No permissions in settings.local.json' }));
    process.exit(0);
  }

  let autoPerm = {
    preset: 'fullstack-dev',
    tools: { allow: [], deny: [] },
    bash: { allow: [], deny: [] },
    mcp: { allow: [], deny: [] },
    webfetch: { allow: [], deny: [] },
  };

  if (existsSync(autoPermPath)) {
    try {
      autoPerm = JSON.parse(readFileSync(autoPermPath, 'utf-8'));
    } catch (e) {
      console.error(`Failed to parse ${autoPermPath}: ${e.message}`);
      process.exit(1);
    }
  }

  autoPerm.tools = autoPerm.tools || { allow: [], deny: [] };
  autoPerm.bash = autoPerm.bash || { allow: [], deny: [] };
  autoPerm.mcp = autoPerm.mcp || { allow: [], deny: [] };
  autoPerm.webfetch = autoPerm.webfetch || { allow: [], deny: [] };

  const parsed = permissions.map(parsePermission);
  const safeToAdd = { tools: [], bash: [], mcp: [], webfetch: [] };
  const destructive = [];
  const alreadyCovered = [];
  const readPaths = [];

  for (const entry of parsed) {
    switch (entry.type) {
      case 'bash': {
        if (isDestructive(entry.command)) {
          destructive.push(entry);
          break;
        }
        const generalized = generalizeBashCommand(entry.command);
        if (isCoveredBy(generalized, autoPerm.bash.allow || [])) {
          alreadyCovered.push({ ...entry, generalized });
        } else {
          safeToAdd.bash.push({ ...entry, generalized });
        }
        break;
      }
      case 'tool': {
        if ((autoPerm.tools?.allow || []).includes(entry.name)) {
          alreadyCovered.push(entry);
        } else {
          safeToAdd.tools.push(entry);
        }
        break;
      }
      case 'webfetch': {
        if (isCoveredBy(entry.domain, autoPerm.webfetch?.allow || [])) {
          alreadyCovered.push(entry);
        } else {
          safeToAdd.webfetch.push(entry);
        }
        break;
      }
      case 'mcp': {
        const generalized = generalizeMcpTool(entry.tool);
        if (isCoveredBy(entry.tool, autoPerm.mcp?.allow || [])) {
          alreadyCovered.push({ ...entry, generalized });
        } else {
          safeToAdd.mcp.push({ ...entry, generalized });
        }
        break;
      }
      case 'skill': {
        safeToAdd.tools.push({ ...entry, name: `Skill(${entry.name})` });
        break;
      }
      case 'read_path': {
        readPaths.push(entry);
        break;
      }
    }
  }

  let bashPatternsRaw = [...new Set(safeToAdd.bash.map(e => e.generalized))];
  const bashPatternsToAdd = bashPatternsRaw.filter(pattern => {
    return !bashPatternsRaw.some(other => other !== pattern && matchesGlob(pattern, other));
  });

  const mcpPatternsToAdd = [...new Set(safeToAdd.mcp.map(e => e.generalized))];
  const toolsToAdd = [...new Set(safeToAdd.tools.map(e => e.name))];
  const domainsToAdd = [...new Set(safeToAdd.webfetch.map(e => e.domain))];

  const result = {
    status: 'ok',
    repo: repoPath,
    dryRun,
    totalPermissions: permissions.length,
    alreadyCovered: alreadyCovered.length,
    readPaths: readPaths.length,
    toAdd: {
      bash: bashPatternsToAdd,
      tools: toolsToAdd,
      mcp: mcpPatternsToAdd,
      webfetch: domainsToAdd,
    },
    destructive: destructive.map(e => e.raw),
    removableFromLocal: [],
  };

  if (!dryRun) {
    let changed = false;

    if (bashPatternsToAdd.length > 0) {
      autoPerm.bash.allow = [...new Set([...(autoPerm.bash.allow || []), ...bashPatternsToAdd])];
      changed = true;
    }
    if (toolsToAdd.length > 0) {
      autoPerm.tools.allow = [...new Set([...(autoPerm.tools.allow || []), ...toolsToAdd])];
      changed = true;
    }
    if (mcpPatternsToAdd.length > 0) {
      autoPerm.mcp.allow = [...new Set([...(autoPerm.mcp.allow || []), ...mcpPatternsToAdd])];
      changed = true;
    }
    if (domainsToAdd.length > 0) {
      autoPerm.webfetch.allow = [...new Set([...(autoPerm.webfetch.allow || []), ...domainsToAdd])];
      changed = true;
    }

    if (changed) {
      mkdirSync(join(repoPath, '.claude'), { recursive: true });
      writeFileSync(autoPermPath, JSON.stringify(autoPerm, null, 2) + '\n');
    }

    const removable = permissions.filter(perm => {
      const entry = parsePermission(perm);
      if (entry.type === 'read_path') return false;
      if (entry.type === 'bash' && isDestructive(entry.command)) return false;
      return true;
    });

    result.removableFromLocal = removable;

    if (removable.length > 0) {
      const keepEntries = permissions.filter(p => !removable.includes(p));
      if (keepEntries.length === 0) {
        delete settingsLocal.permissions;
      } else {
        settingsLocal.permissions = { ...settingsLocal.permissions, allow: keepEntries };
      }
      if (Object.keys(settingsLocal).length > 0) {
        writeFileSync(settingsLocalPath, JSON.stringify(settingsLocal, null, 2) + '\n');
      }
    }
  }

  console.log(JSON.stringify(result, null, 2));
}

main();
