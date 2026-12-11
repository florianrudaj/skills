#!/usr/bin/env node
/**
 * Cross-harness installer for agentic-dev-skills.
 * Installs skills (symlink with Windows copy fallback) and thin slash-command wrappers.
 * Zero external dependencies. Requires Node.js >= 18.
 */

import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKILLS_SRC = join(REPO_ROOT, "skills");

export const HARNESS_TARGETS = {
  agents: {
    label: "Agent Skills standard (Antigravity / Codex / Gemini / OpenCode / Cursor)",
    projectSkills: ".agents/skills",
    globalSkills: ".agents/skills",
  },
  claude: {
    label: "Claude Code (skills double as /slash commands)",
    projectSkills: ".claude/skills",
    globalSkills: ".claude/skills",
  },
  cursor: {
    label: "Cursor (skills + .cursor/commands/*.md)",
    projectSkills: ".cursor/skills",
    globalSkills: ".cursor/skills",
    projectCommands: ".cursor/commands",
    globalCommands: ".cursor/commands",
    commandFormat: "markdown",
  },
  codex: {
    label: "OpenAI Codex",
    projectSkills: ".agents/skills",
    globalSkills: ".codex/skills",
  },
  opencode: {
    label: "OpenCode (skills + .opencode/commands/*.md)",
    projectSkills: ".opencode/skills",
    globalSkills: ".config/opencode/skills",
    projectCommands: ".opencode/commands",
    globalCommands: ".config/opencode/commands",
    commandFormat: "opencode-md",
  },
  gemini: {
    label: "Gemini CLI / Antigravity (skills + .gemini/commands/*.toml)",
    projectSkills: ".agents/skills",
    globalSkills: ".gemini/config/skills",
    projectCommands: ".gemini/commands",
    globalCommands: ".gemini/commands",
    commandFormat: "gemini-toml",
  },
  copilot: {
    label: "GitHub Copilot (skills + .github/prompts/*.prompt.md)",
    projectSkills: ".github/skills",
    globalSkills: null,
    projectCommands: ".github/prompts",
    globalCommands: null,
    commandFormat: "copilot-prompt",
  },
};

export function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};
  const lines = match[1].split(/\r?\n/);
  const result = {};
  let currentKey = null;
  let blockScalar = false;
  let inMetadata = false;

  for (const line of lines) {
    if (inMetadata && /^\s{2,}[a-zA-Z0-9_-]+:/.test(line)) {
      const m = line.trim().match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
      if (m) {
        result.metadata = result.metadata || {};
        result.metadata[m[1]] = unquote(m[2]);
      }
      continue;
    }

    if (blockScalar && /^\s+/.test(line)) {
      result[currentKey] = `${result[currentKey] ? `${result[currentKey]} ` : ""}${line.trim()}`;
      continue;
    }

    blockScalar = false;
    inMetadata = false;

    const kv = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    const [, key, rawVal] = kv;
    currentKey = key;

    if (key === "metadata" && rawVal === "") {
      inMetadata = true;
      result.metadata = {};
    } else if (rawVal === ">" || rawVal === ">-" || rawVal === "|" || rawVal === "|-") {
      blockScalar = true;
      result[key] = "";
    } else {
      result[key] = unquote(rawVal);
    }
  }
  return result;
}

function unquote(v) {
  const s = v.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  return s;
}

export function discoverSkills(srcDir = SKILLS_SRC) {
  if (!existsSync(srcDir)) return [];
  return readdirSync(srcDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(srcDir, d.name, "SKILL.md")))
    .map((d) => {
      const dir = join(srcDir, d.name);
      const md = readFileSync(join(dir, "SKILL.md"), "utf8");
      const fm = parseFrontmatter(md);
      return {
        name: fm.name || d.name,
        dirName: d.name,
        dir,
        description: fm.description || "",
        arguments: fm.metadata?.arguments || "",
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function renderCommandWrapper(skill, format) {
  const argHint = skill.arguments ? ` Arguments: \`${skill.arguments}\`.` : "";
  if (format === "markdown") {
    return {
      filename: `${skill.name}.md`,
      content: `Use the \`${skill.name}\` skill to handle this request.${argHint}\n\n$ARGUMENTS\n`,
    };
  }
  if (format === "opencode-md") {
    return {
      filename: `${skill.name}.md`,
      content: `---\ndescription: ${JSON.stringify(skill.description)}\n---\nLoad and follow the \`${skill.name}\` skill.${argHint}\n\n$ARGUMENTS\n`,
    };
  }
  if (format === "gemini-toml") {
    const desc = skill.description.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    const prompt = `Load and execute the \`${skill.name}\` skill.${argHint}\\n\\nInput: {{args}}`;
    return {
      filename: `${skill.name}.toml`,
      content: `description = "${desc}"\nprompt = "${prompt}"\n`,
    };
  }
  if (format === "copilot-prompt") {
    return {
      filename: `${skill.name}.prompt.md`,
      content: `---\nmode: agent\ndescription: ${JSON.stringify(skill.description)}\n---\nUse the \`${skill.name}\` skill to execute this task.${argHint}\n\n\${input:args:Arguments for ${skill.name}}\n`,
    };
  }
  return null;
}

function linkOrCopyDir(src, dest, { copy = false, dryRun = false } = {}) {
  if (dryRun) return copy ? "copy" : "link";

  mkdirSync(dirname(dest), { recursive: true });
  if (existsSync(dest)) {
    rmSync(dest, { recursive: true, force: true });
  } else {
    try {
      lstatSync(dest);
      rmSync(dest, { recursive: true, force: true });
    } catch {
      // Nothing at dest
    }
  }

  if (!copy) {
    try {
      const linkType = process.platform === "win32" ? "junction" : "dir";
      symlinkSync(src, dest, linkType);
      return "link";
    } catch {
      // Windows without symlink permissions: fall back to copy
    }
  }
  cpSync(src, dest, { recursive: true });
  return "copy";
}

export function installSkills(options) {
  const {
    harnesses = ["agents", "claude"],
    global: isGlobal = false,
    projectDir = process.cwd(),
    copy = false,
    commands = true,
    uninstall = false,
    dryRun = false,
    skillFilter = null,
    srcDir = SKILLS_SRC,
  } = options;

  const baseRoot = isGlobal ? homedir() : resolve(projectDir);
  const allSkills = discoverSkills(srcDir);
  const skills = skillFilter
    ? allSkills.filter((s) => skillFilter.includes(s.name))
    : allSkills;

  const actions = [];
  const seenSkillDest = new Set();
  const seenCmdDest = new Set();

  for (const h of harnesses) {
    const spec = HARNESS_TARGETS[h];
    if (!spec) throw new Error(`Unknown harness "${h}". Valid: ${Object.keys(HARNESS_TARGETS).join(", ")}`);

    const relSkills = isGlobal ? spec.globalSkills : spec.projectSkills;
    if (relSkills) {
      const skillsRoot = join(baseRoot, relSkills);
      if (!seenSkillDest.has(skillsRoot)) {
        seenSkillDest.add(skillsRoot);
        for (const skill of skills) {
          const dest = join(skillsRoot, skill.name);
          if (uninstall) {
            if (!dryRun && existsSync(dest)) rmSync(dest, { recursive: true, force: true });
            actions.push({ type: "remove-skill", harness: h, skill: skill.name, dest });
          } else {
            const mode = linkOrCopyDir(skill.dir, dest, { copy, dryRun });
            actions.push({ type: `install-skill (${mode})`, harness: h, skill: skill.name, dest });
          }
        }
      }
    }

    const relCmds = isGlobal ? spec.globalCommands : spec.projectCommands;
    if (commands && relCmds && spec.commandFormat) {
      const cmdsRoot = join(baseRoot, relCmds);
      if (!seenCmdDest.has(cmdsRoot)) {
        seenCmdDest.add(cmdsRoot);
        for (const skill of skills) {
          const rendered = renderCommandWrapper(skill, spec.commandFormat);
          if (!rendered) continue;
          const dest = join(cmdsRoot, rendered.filename);
          if (uninstall) {
            if (!dryRun && existsSync(dest)) rmSync(dest, { force: true });
            actions.push({ type: "remove-command", harness: h, skill: skill.name, dest });
          } else {
            if (!dryRun) {
              mkdirSync(cmdsRoot, { recursive: true });
              writeFileSync(dest, rendered.content, "utf8");
            }
            actions.push({ type: "install-command", harness: h, skill: skill.name, dest });
          }
        }
      }
    }
  }

  return actions;
}

function parseCliArgs(argv) {
  const opts = {
    harnesses: ["agents", "claude"],
    global: false,
    projectDir: process.cwd(),
    copy: false,
    commands: true,
    uninstall: false,
    dryRun: false,
    skillFilter: null,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") opts.help = true;
    else if (a === "-g" || a === "--global") opts.global = true;
    else if (a === "--copy") opts.copy = true;
    else if (a === "--no-commands") opts.commands = false;
    else if (a === "--uninstall") opts.uninstall = true;
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--project") opts.projectDir = argv[++i];
    else if (a === "--harness") {
      const raw = argv[++i] || "";
      opts.harnesses =
        raw === "all"
          ? Object.keys(HARNESS_TARGETS)
          : raw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    } else if (a === "--skills") {
      opts.skillFilter = (argv[++i] || "").split(",").map((s) => s.trim()).filter(Boolean);
    } else {
      throw new Error(`Unknown option: ${a}`);
    }
  }
  return opts;
}

function printHelp() {
  const list = Object.entries(HARNESS_TARGETS)
    .map(([k, v]) => `  ${k.padEnd(10)} ${v.label}`)
    .join("\n");
  console.log(`Usage: node scripts/install.mjs [options]

Install skills and slash-command wrappers into any coding harness.

Options:
  -g, --global            Install to user home directory instead of a project
  --project <dir>         Target project directory (default: cwd)
  --harness <csv|all>     Harnesses to target (default: agents,claude)
  --skills <csv>          Install only specific skill names
  --copy                  Copy files instead of symlinking/junctioning
  --no-commands           Skip generating thin slash-command wrappers
  --uninstall             Remove installed skills and command wrappers
  --dry-run               Print planned operations without writing files
  -h, --help              Show this help

Harnesses:
${list}`);
}

const selfPath = fileURLToPath(import.meta.url);
const argPath = process.argv[1] ? resolve(process.argv[1]) : "";
const isDirectRun =
  Boolean(argPath) &&
  (process.platform === "win32"
    ? selfPath.toLowerCase() === argPath.toLowerCase()
    : selfPath === argPath);

if (isDirectRun) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help) {
      printHelp();
      process.exit(0);
    }
    const actions = installSkills(opts);
    for (const act of actions) {
      const prefix = opts.dryRun ? "[dry-run] " : "";
      console.log(`${prefix}${act.type}: ${act.skill} -> ${act.dest}`);
    }
    console.log(`\nDone (${actions.length} operations).`);
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}
