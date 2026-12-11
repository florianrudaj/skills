import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { discoverSkills, installSkills } from "../scripts/install.mjs";
import { validateRepo } from "../scripts/validate.mjs";

const EXPECTED_SKILLS = [
  "babysit-pr",
  "catch-up",
  "issue-planning",
  "orchestrate",
  "proposal",
  "review",
  "solve",
];

describe("repository validation", () => {
  it("passes strict agentskills.io, token budget, and manifest validation", () => {
    const res = validateRepo();
    assert.deepEqual(res.errors, []);
    assert.equal(res.ok, true);
    assert.deepEqual(
      res.summary.map((s) => s.name),
      EXPECTED_SKILLS
    );
  });
});

describe("example AGENTS.md", () => {
  it("maps every skill folder in its Skills (Mandatory) section", () => {
    const example = readFileSync(new URL("../examples/AGENTS.example.md", import.meta.url), "utf8");
    const section = example.split(/^## /m).find((s) => s.startsWith("Skills (Mandatory)"));
    assert.ok(section, 'examples/AGENTS.example.md: missing "## Skills (Mandatory)" section');

    const unmapped = discoverSkills()
      .map((s) => s.dirName)
      .filter((name) => !section.includes(`\`${name}\``));
    assert.deepEqual(unmapped, [], "skills missing from the Skills (Mandatory) map");
  });
});

describe("cross-harness installer", () => {
  it("discovers all skills and installs skills + command wrappers into a temp project", () => {
    const discovered = discoverSkills();
    assert.deepEqual(
      discovered.map((s) => s.name),
      EXPECTED_SKILLS
    );

    const tmpProject = mkdtempSync(join(tmpdir(), "skills-install-test-"));
    try {
      const actions = installSkills({
        harnesses: ["agents", "claude", "cursor", "opencode", "gemini", "copilot"],
        projectDir: tmpProject,
        copy: true,
        commands: true,
      });
      assert.ok(actions.length > 0);

      // Verify skills installed
      assert.ok(existsSync(join(tmpProject, ".agents", "skills", "solve", "SKILL.md")));
      assert.ok(existsSync(join(tmpProject, ".claude", "skills", "babysit-pr", "scripts", "watch-pr.mjs")));
      assert.ok(existsSync(join(tmpProject, ".cursor", "skills", "review", "SKILL.md")));
      assert.ok(existsSync(join(tmpProject, ".github", "skills", "orchestrate", "SKILL.md")));

      // Verify thin slash-command wrappers generated
      const cursorCmd = readFileSync(join(tmpProject, ".cursor", "commands", "solve.md"), "utf8");
      assert.match(cursorCmd, /`solve` skill/);
      assert.match(cursorCmd, /\$ARGUMENTS/);

      const geminiCmd = readFileSync(join(tmpProject, ".gemini", "commands", "catch-up.toml"), "utf8");
      assert.match(geminiCmd, /description = "/);
      assert.match(geminiCmd, /\{\{args\}\}/);

      const copilotCmd = readFileSync(join(tmpProject, ".github", "prompts", "proposal.prompt.md"), "utf8");
      assert.match(copilotCmd, /mode: agent/);

      // Verify uninstall cleans up
      installSkills({
        harnesses: ["agents", "claude", "cursor", "opencode", "gemini", "copilot"],
        projectDir: tmpProject,
        uninstall: true,
      });
      assert.equal(existsSync(join(tmpProject, ".claude", "skills", "solve")), false);
      assert.equal(existsSync(join(tmpProject, ".cursor", "commands", "solve.md")), false);
    } finally {
      rmSync(tmpProject, { recursive: true, force: true });
    }
  });
});
