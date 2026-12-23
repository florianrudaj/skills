#!/usr/bin/env node
/**
 * Cross-harness installer for agentic-dev-skills.
 * Installs skills (symlink with Windows copy fallback) and thin slash-command wrappers.
 * Never overwrites or removes a skill or command it did not install, unless --force is given,
 * which moves the existing one to a backup folder first.
 * Zero external dependencies. Requires Node.js >= 18.
 */

import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKILLS_SRC = join(REPO_ROOT, "skills");
const COPY_MARKER = ".agentic-dev-skills";
const BACKUP_DIR = ".agentic-dev-skills-backup";

export const HARNESS_TARGETS = {
  agents: {
    label: "Agent Skills standard (Codex / Antigravity / OpenCode / Copilot / Cursor)",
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
    globalSkills: ".agents/skills",
  },
  antigravity: {
    label: "Google Antigravity (skills double as /slash commands)",
    projectSkills: ".agents/skills",
    globalSkills: ".agents/skills",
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
    label: "Gemini CLI, replaced by Antigravity (skills + .gemini/commands/*.toml)",
    projectSkills: ".agents/skills",
    globalSkills: ".agents/skills",
    projectCommands: ".gemini/commands",
    globalCommands: ".gemini/commands",
    commandFormat: "gemini-toml",
  },
  copilot: {
    label: "GitHub Copilot (skills + .github/prompts/*.prompt.md)",
    projectSkills: ".github/skills",
    globalSkills: ".agents/skills",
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
      content: `---\nagent: agent\ndescription: ${JSON.stringify(skill.description)}\n---\nUse the \`${skill.name}\` skill to execute this task.${argHint}\n\n\${input:args:Arguments for ${skill.name}}\n`,
    };
  }
  return null;
}

function lstatOrNull(path) {
  try {
    return lstatSync(path);
  } catch (err) {
    if (err.code === "ENOENT" || err.code === "ENOTDIR") return null;
    throw err;
  }
}

/** True if both paths lead to the same folder, however they are spelled (links, upper/lower case). */
function isSameEntry(a, b) {
  try {
    const [x, y] = [a, b].map((path) => statSync(path, { bigint: true }));
    return x.dev === y.dev && x.ino === y.ino;
  } catch {
    return false; // e.g. a broken link
  }
}

/** Content hash of a skill folder, ignoring the marker file. */
function hashDir(dir) {
  const hash = createHash("sha256");
  const walk = (current) => {
    const entries = readdirSync(current, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const entry of entries) {
      const full = join(current, entry.name);
      const rel = relative(dir, full).replace(/\\/g, "/");
      if (rel === COPY_MARKER) continue;
      if (entry.isDirectory()) {
        hash.update(`dir:${rel}\0`);
        walk(full);
      } else {
        const bytes = entry.isFile() ? readFileSync(full) : Buffer.from("not a regular file");
        hash.update(`file:${rel}\0${bytes.length}\0`).update(bytes);
      }
    }
  };
  walk(dir);
  return hash.digest("hex");
}

/**
 * What is at a skill destination: "none", "ours" (safe to replace or remove), "foreign", or
 * "source" (this repo's own folder, reached because the skills root links to it).
 * Ours means a link to this repo's skill, or a copy whose marker shows it is unchanged since this
 * tool made it. A copy without a marker came from somewhere else, even if its content is the same.
 */
function inspectSkillDest(src, dest) {
  const stat = lstatOrNull(dest);
  if (!stat) return "none";
  const isSource = isSameEntry(src, dest);
  if (stat.isSymbolicLink()) return isSource ? "ours" : "foreign";
  if (isSource) return "source";
  if (!stat.isDirectory()) return "foreign";

  const marker = join(dest, COPY_MARKER);
  if (!existsSync(marker)) return "foreign";
  return readFileSync(marker, "utf8").trim() === hashDir(dest) ? "ours" : "foreign";
}

/** Matches any wrapper this installer has generated for a skill, whatever its description was then. */
function generatedWrapperPattern(skill, format) {
  const { content } = renderCommandWrapper(
    { name: skill.name, description: "DESCSLOT", arguments: "ARGSLOT" },
    format
  );
  const source = content
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(" Arguments: `ARGSLOT`\\.", "(?: Arguments: `[^`\\n]*`\\.)?")
    .replace("DESCSLOT", "[^\\n]*")
    .replace("\nagent: agent\n", "\n(?:agent|mode): agent\n");
  return new RegExp(`^${source}$`);
}

function inspectCommandDest(skill, format, dest) {
  const stat = lstatOrNull(dest);
  if (!stat) return "none";
  if (!stat.isFile()) return "foreign";
  const content = readFileSync(dest, "utf8").replace(/\r\n/g, "\n");
  return generatedWrapperPattern(skill, format).test(content) ? "ours" : "foreign";
}

/** Moves an existing file or folder out of the way, outside any folder a harness scans for skills. */
function moveToBackup(baseRoot, dest, stamp) {
  const backup = join(baseRoot, BACKUP_DIR, stamp, relative(baseRoot, dest));
  mkdirSync(dirname(backup), { recursive: true });
  renameSync(dest, backup);
  return backup;
}

function linkOrCopyDir(src, dest, { copy = false } = {}) {
  mkdirSync(dirname(dest), { recursive: true });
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
  writeFileSync(join(dest, COPY_MARKER), `${hashDir(dest)}\n`, "utf8");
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
    force = false,
    skillFilter = null,
    srcDir = SKILLS_SRC,
    homeDir = homedir(),
  } = options;

  const baseRoot = isGlobal ? homeDir : resolve(projectDir);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const allSkills = discoverSkills(srcDir);
  const skills = skillFilter
    ? allSkills.filter((s) => skillFilter.includes(s.name))
    : allSkills;

  const actions = [];
  const seenSkillDest = new Set();
  const seenCmdDest = new Set();

  /** Clears dest for this install or uninstall. Returns false if something there must stay. */
  const clearDest = (state, dest, info) => {
    if (state === "none") return true;
    if (state === "ours") {
      if (!dryRun) rmSync(dest, { recursive: true, force: true });
      return true;
    }
    if (uninstall || !force) {
      actions.push({ type: "skip (not installed by this tool)", ...info, dest });
      return false;
    }
    const backup = dryRun ? join(baseRoot, BACKUP_DIR) : moveToBackup(baseRoot, dest, stamp);
    actions.push({ type: "backup", ...info, dest: backup });
    return true;
  };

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
          const info = { harness: h, skill: skill.name };
          const state = inspectSkillDest(skill.dir, dest);
          if (state === "source" || (uninstall && state === "none")) continue;
          if (!clearDest(state, dest, info)) continue;
          if (uninstall) {
            actions.push({ type: "remove-skill", ...info, dest });
          } else {
            const planned = copy ? "copy" : "link";
            const mode = dryRun ? planned : linkOrCopyDir(skill.dir, dest, { copy });
            actions.push({ type: `install-skill (${mode})`, ...info, dest });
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
          const info = { harness: h, skill: skill.name };
          const state = inspectCommandDest(skill, spec.commandFormat, dest);
          if (uninstall && state === "none") continue;
          if (!clearDest(state, dest, info)) continue;
          if (uninstall) {
            actions.push({ type: "remove-command", ...info, dest });
          } else {
            if (!dryRun) {
              mkdirSync(cmdsRoot, { recursive: true });
              writeFileSync(dest, rendered.content, "utf8");
            }
            actions.push({ type: "install-command", ...info, dest });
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
    force: false,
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
    else if (a === "--force") opts.force = true;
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
    .map(([k, v]) => `  ${k.padEnd(12)} ${v.label}`)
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
  --uninstall             Remove skills and command wrappers this tool installed
  --force                 Replace skills or commands this tool did not install,
                          after moving them to ${BACKUP_DIR}/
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
    const skipped = actions.filter((a) => a.type.startsWith("skip")).length;
    console.log(`\nDone (${actions.length - skipped} operations, ${skipped} skipped).`);
    if (skipped > 0) {
      console.log(
        opts.uninstall
          ? "Skipped items were not installed by this tool, or were changed since. Remove them by hand if you want them gone."
          : "Skipped items already exist and were not installed by this tool, or were changed since. Use --force to back them up and replace them."
      );
    }
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}
