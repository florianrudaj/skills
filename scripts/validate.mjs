#!/usr/bin/env node
/**
 * Repository validator:
 * - Strict agentskills.io SKILL.md frontmatter compliance
 * - Token-density ceiling checks for descriptions and skill bodies
 * - Local script/reference link checks
 * - Claude Code plugin/marketplace JSON validation
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKILLS_DIR = join(REPO_ROOT, "skills");

const ALLOWED_FRONTMATTER_KEYS = new Set([
  "name",
  "description",
  "license",
  "compatibility",
  "metadata",
  "allowed-tools",
]);

const PLUGIN_COMPONENT_KEYS = ["skills", "commands", "agents", "hooks", "mcpServers", "lspServers"];

const MAX_DESC_CHARS = 400;
const MAX_BODY_LINES = 180;
const MAX_BODY_EST_TOKENS = 1500;

function estimateTokens(text) {
  return Math.ceil(text.length / 4);
}

function parseFrontmatterStrict(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match) {
    return { error: "Missing or malformed YAML frontmatter block" };
  }
  const [, yamlText, body] = match;
  const lines = yamlText.split(/\r?\n/);
  const keys = [];
  const data = {};
  let currentKey = null;
  let blockScalar = false;
  let inMetadata = false;

  for (const line of lines) {
    if (!line.trim()) continue;
    if (inMetadata && /^\s{2,}/.test(line)) {
      const m = line.trim().match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
      if (m) {
        data.metadata[m[1]] = m[2].trim();
      }
      continue;
    }
    if (blockScalar && /^\s+/.test(line)) {
      data[currentKey] = `${data[currentKey] ? `${data[currentKey]} ` : ""}${line.trim()}`;
      continue;
    }
    blockScalar = false;
    inMetadata = false;

    const kv = line.match(/^([a-zA-Z0-9_-]+):\s*(.*)$/);
    if (!kv) return { error: `Invalid YAML line: "${line}"` };
    const [, key, raw] = kv;
    keys.push(key);
    currentKey = key;

    if (key === "metadata" && raw === "") {
      inMetadata = true;
      data.metadata = {};
    } else if ([">", ">-", "|", "|-"].includes(raw)) {
      blockScalar = true;
      data[key] = "";
    } else {
      data[key] = raw.replace(/^["']|["']$/g, "");
    }
  }

  return { keys, data, body };
}

export function validateRepo(rootDir = REPO_ROOT) {
  const errors = [];
  const summary = [];
  const skillsDir = join(rootDir, "skills");

  if (!existsSync(skillsDir)) {
    return { ok: false, errors: ["Missing skills/ directory"], summary };
  }

  const dirs = readdirSync(skillsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  if (dirs.length === 0) {
    errors.push("No skill directories found in skills/");
  }

  for (const dirName of dirs) {
    const skillDir = join(skillsDir, dirName);
    const skillFile = join(skillDir, "SKILL.md");
    if (!existsSync(skillFile)) {
      errors.push(`${dirName}: missing SKILL.md`);
      continue;
    }

    const raw = readFileSync(skillFile, "utf8");
    const parsed = parseFrontmatterStrict(raw);
    if (parsed.error) {
      errors.push(`${dirName}/SKILL.md: ${parsed.error}`);
      continue;
    }

    const { keys, data } = parsed;
    // Count LF line endings only, so a CRLF checkout (Windows) measures the same as CI.
    const body = parsed.body.replace(/\r\n/g, "\n");

    for (const k of keys) {
      if (!ALLOWED_FRONTMATTER_KEYS.has(k)) {
        errors.push(`${dirName}/SKILL.md: unauthorized frontmatter key "${k}"`);
      }
    }

    if (!data.name) {
      errors.push(`${dirName}/SKILL.md: missing required "name"`);
    } else {
      if (data.name !== dirName) {
        errors.push(`${dirName}/SKILL.md: name "${data.name}" does not match folder "${dirName}"`);
      }
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(data.name) || data.name.length > 64) {
        errors.push(`${dirName}/SKILL.md: invalid kebab-case name "${data.name}"`);
      }
    }

    if (!data.description || !data.description.trim()) {
      errors.push(`${dirName}/SKILL.md: missing required "description"`);
    } else {
      if (data.description.length > MAX_DESC_CHARS) {
        errors.push(
          `${dirName}/SKILL.md: description too long (${data.description.length} chars > ${MAX_DESC_CHARS} budget)`
        );
      }
      if (!/\b(use|trigger|invoke)\s+when\b/i.test(data.description)) {
        errors.push(
          `${dirName}/SKILL.md: description must include auto-trigger guidance (e.g. "Use when ...")`
        );
      }
    }

    const bodyLines = body.trim().split(/\r?\n/).length;
    const descTokens = estimateTokens(data.description || "");
    const bodyTokens = estimateTokens(body);

    if (bodyLines > MAX_BODY_LINES) {
      errors.push(`${dirName}/SKILL.md: body too long (${bodyLines} lines > ${MAX_BODY_LINES} budget)`);
    }
    if (bodyTokens > MAX_BODY_EST_TOKENS) {
      errors.push(
        `${dirName}/SKILL.md: estimated body tokens too high (${bodyTokens} > ${MAX_BODY_EST_TOKENS} budget)`
      );
    }

    // Verify referenced local scripts exist
    const scriptMatches = body.matchAll(/scripts\/([a-zA-Z0-9._-]+)/g);
    for (const m of scriptMatches) {
      const scriptPath = join(skillDir, "scripts", m[1]);
      if (!existsSync(scriptPath)) {
        errors.push(`${dirName}/SKILL.md: references missing script scripts/${m[1]}`);
      }
    }

    summary.push({
      name: dirName,
      descChars: (data.description || "").length,
      descTokens,
      bodyLines,
      bodyTokens,
    });
  }

  // Validate Claude plugin manifests if present
  const pluginJsonPath = join(rootDir, ".claude-plugin", "plugin.json");
  if (existsSync(pluginJsonPath)) {
    try {
      const p = JSON.parse(readFileSync(pluginJsonPath, "utf8"));
      if (!p.name || !/^[a-z0-9-]+$/.test(p.name)) {
        errors.push(".claude-plugin/plugin.json: invalid or missing kebab-case name");
      }
      const packageJsonPath = join(rootDir, "package.json");
      if (existsSync(packageJsonPath)) {
        const { version } = JSON.parse(readFileSync(packageJsonPath, "utf8"));
        if (p.version !== version) {
          errors.push(`.claude-plugin/plugin.json: version ${p.version} differs from package.json (${version})`);
        }
      }
    } catch (err) {
      errors.push(`.claude-plugin/plugin.json: invalid JSON (${err.message})`);
    }
  }

  const marketplacePath = join(rootDir, ".claude-plugin", "marketplace.json");
  if (existsSync(marketplacePath)) {
    try {
      const mp = JSON.parse(readFileSync(marketplacePath, "utf8"));
      for (const plugin of mp.plugins || []) {
        // Claude Code installs such a plugin but then refuses to load it ("conflicting manifests").
        const components = PLUGIN_COMPONENT_KEYS.filter((k) => k in plugin);
        const hasOwnManifest =
          typeof plugin.source === "string" &&
          existsSync(resolve(rootDir, plugin.source, ".claude-plugin", "plugin.json"));
        if (plugin.strict === false && components.length > 0 && hasOwnManifest) {
          errors.push(
            `.claude-plugin/marketplace.json: "${plugin.name}" has its own plugin.json, so with "strict": false it can't set ${components.join(", ")}`
          );
        }
        for (const relSkill of plugin.skills || []) {
          const full = resolve(rootDir, relSkill, "SKILL.md");
          if (!existsSync(full)) {
            errors.push(`.claude-plugin/marketplace.json: missing skill at ${relSkill}`);
          }
        }
      }
    } catch (err) {
      errors.push(`.claude-plugin/marketplace.json: invalid JSON (${err.message})`);
    }
  }

  return { ok: errors.length === 0, errors, summary };
}

const selfPath = fileURLToPath(import.meta.url);
const argPath = process.argv[1] ? resolve(process.argv[1]) : "";
const isDirectRun =
  Boolean(argPath) &&
  (process.platform === "win32"
    ? selfPath.toLowerCase() === argPath.toLowerCase()
    : selfPath === argPath);

if (isDirectRun) {
  const res = validateRepo();
  console.log("Skill Token Budget Report:");
  console.log("Skill".padEnd(18) + "Desc(tok)".padEnd(12) + "Lines".padEnd(8) + "Body(~tok)");
  console.log("-".repeat(48));
  let totalDesc = 0;
  let totalBody = 0;
  for (const s of res.summary) {
    totalDesc += s.descTokens;
    totalBody += s.bodyTokens;
    console.log(
      s.name.padEnd(18) +
        String(s.descTokens).padEnd(12) +
        String(s.bodyLines).padEnd(8) +
        String(s.bodyTokens)
    );
  }
  console.log("-".repeat(48));
  console.log(
    "TOTAL".padEnd(18) + String(totalDesc).padEnd(12) + "".padEnd(8) + String(totalBody)
  );

  if (!res.ok) {
    console.error("\nValidation FAILED:");
    for (const e of res.errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log("\nAll skills and manifests passed validation.");
}
