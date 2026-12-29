import assert from "node:assert/strict";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { discoverSkills, installSkills } from "../scripts/install.mjs";
import { validateRepo } from "../scripts/validate.mjs";

const EXPECTED_SKILLS = [
  "babysit-pr",
  "catch-up",
  "issue-planning",
  "orchestrate",
  "proposal",
  "qa",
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

describe("plugin manifests", () => {
  it("rejects a marketplace entry that conflicts with plugin.json", () => {
    const root = mkdtempSync(join(tmpdir(), "skills-manifest-test-"));
    try {
      for (const dir of ["skills", ".claude-plugin"]) {
        cpSync(new URL(`../${dir}`, import.meta.url), join(root, dir), { recursive: true });
      }
      assert.deepEqual(validateRepo(root).errors, []);

      const file = join(root, ".claude-plugin", "marketplace.json");
      const manifest = JSON.parse(readFileSync(file, "utf8"));
      Object.assign(manifest.plugins[0], { strict: false, skills: ["./skills/solve"] });
      writeFileSync(file, JSON.stringify(manifest));
      assert.match(validateRepo(root).errors.join("\n"), /strict.*can't set skills/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("example AGENTS.md", () => {
  it("maps every skill folder in its Skills section", () => {
    const example = readFileSync(new URL("../examples/AGENTS.example.md", import.meta.url), "utf8");
    const section = example.split(/^## /m).find((s) => s.split("\n")[0].trim() === "Skills");
    assert.ok(section, 'examples/AGENTS.example.md: missing "## Skills" section');

    const unmapped = discoverSkills()
      .map((s) => s.dirName)
      .filter((name) => !section.includes(`\`${name}\``));
    assert.deepEqual(unmapped, [], "skills missing from the Skills map");
  });
});

describe("READMEs", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const readmes = ["README.md", ...EXPECTED_SKILLS.map((name) => `skills/${name}/README.md`)];
  const links = readmes.flatMap((file) => {
    const text = readFileSync(join(root, file), "utf8").replace(/^```[\s\S]*?^```/gm, "");
    return [...text.matchAll(/\]\(([^)\s]+)\)|(?:src|srcset|href)="([^"]+)"/g)]
      .map(([, markdown, html]) => markdown ?? html)
      .filter((target) => !/^(https?:|#)/.test(target))
      .map((target) => ({ file, target, path: resolve(root, dirname(file), target.split("#")[0]) }));
  });

  it("link only to files that exist", () => {
    const broken = links.filter(({ path }) => !existsSync(path)).map(({ file, target }) => `${file}: ${target}`);
    assert.deepEqual(broken, []);
  });

  it("show every picture in assets/scenes", () => {
    const shown = new Set(links.map(({ path }) => path));
    const unused = readdirSync(join(root, "assets", "scenes")).filter((f) => !shown.has(join(root, "assets", "scenes", f)));
    assert.deepEqual(unused, []);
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
      assert.match(copilotCmd, /^agent: agent$/m);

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

describe("installer leaves other people's files alone", () => {
  const withHome = (fn) => () => {
    const home = mkdtempSync(join(tmpdir(), "skills-home-test-"));
    try {
      fn(home);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  };
  const put = (path, content) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  };
  const install = (home, opts = {}) =>
    installSkills({ global: true, homeDir: home, harnesses: ["claude", "cursor"], ...opts });
  const typesFor = (actions, dest) => actions.filter((a) => a.dest === dest).map((a) => a.type);

  it("skips an existing skill and command it did not install, and installs the rest", withHome((home) => {
    const skill = join(home, ".claude", "skills", "review", "SKILL.md");
    const command = join(home, ".cursor", "commands", "review.md");
    put(skill, "my own review skill");
    put(command, "my own review command");

    const actions = install(home);
    assert.equal(readFileSync(skill, "utf8"), "my own review skill");
    assert.equal(readFileSync(command, "utf8"), "my own review command");
    assert.match(typesFor(actions, dirname(skill))[0], /^skip/);
    assert.match(typesFor(actions, command)[0], /^skip/);
    assert.ok(existsSync(join(home, ".claude", "skills", "solve", "SKILL.md")));
  }));

  it("uninstall removes only what it installed", withHome((home) => {
    const skill = join(home, ".claude", "skills", "review", "SKILL.md");
    const command = join(home, ".cursor", "commands", "review.md");
    put(skill, "my own review skill");
    put(command, "my own review command");
    install(home);

    install(home, { uninstall: true });
    assert.equal(readFileSync(skill, "utf8"), "my own review skill");
    assert.equal(readFileSync(command, "utf8"), "my own review command");
    assert.deepEqual(readdirSync(join(home, ".claude", "skills")), ["review"]);
    assert.deepEqual(readdirSync(join(home, ".cursor", "commands")), ["review.md"]);
  }));

  it("--force backs the existing files up before replacing them", withHome((home) => {
    put(join(home, ".claude", "skills", "review", "SKILL.md"), "my own review skill");
    put(join(home, ".cursor", "commands", "review.md"), "my own review command");

    const backups = install(home, { force: true }).filter((a) => a.type === "backup").map((a) => a.dest);
    assert.equal(backups.length, 2);
    assert.equal(readFileSync(join(backups[0], "SKILL.md"), "utf8"), "my own review skill");
    assert.equal(readFileSync(backups[1], "utf8"), "my own review command");
    assert.match(readFileSync(join(home, ".claude", "skills", "review", "SKILL.md"), "utf8"), /name: review/);
  }));

  it("--dry-run changes nothing, even with --force", withHome((home) => {
    const skill = join(home, ".claude", "skills", "review", "SKILL.md");
    put(skill, "my own review skill");
    install(home, { force: true, dryRun: true });
    assert.equal(readFileSync(skill, "utf8"), "my own review skill");
    assert.deepEqual(readdirSync(home), [".claude"]);
    assert.deepEqual(readdirSync(join(home, ".claude", "skills")), ["review"]);
  }));

  it("updates its own copies and wrappers, but keeps a copy the user edited", withHome((home) => {
    // An older version of the repo, installed with --copy.
    const oldSrc = join(home, "old-repo-skills");
    cpSync(new URL("../skills", import.meta.url), oldSrc, { recursive: true });
    for (const name of ["review", "solve"]) {
      const file = join(oldSrc, name, "SKILL.md");
      writeFileSync(file, readFileSync(file, "utf8").replace(/^ {2}\S.*$/m, "  Older description."));
    }
    const harnesses = ["claude", "opencode"];
    install(home, { copy: true, srcDir: oldSrc, harnesses });
    const review = join(home, ".claude", "skills", "review", "SKILL.md");
    const solve = join(home, ".claude", "skills", "solve", "SKILL.md");
    const wrapper = join(home, ".config", "opencode", "commands", "solve.md");
    assert.match(readFileSync(wrapper, "utf8"), /Older description/);
    writeFileSync(review, "edited by the user");

    install(home, { copy: true, harnesses });
    assert.equal(readFileSync(review, "utf8"), "edited by the user");
    assert.doesNotMatch(readFileSync(solve, "utf8"), /Older description/);
    assert.doesNotMatch(readFileSync(wrapper, "utf8"), /Older description/);
  }));

  it("never deletes the source when the skills root links to it", withHome((home) => {
    const src = join(home, "repo", "skills");
    cpSync(new URL("../skills", import.meta.url), src, { recursive: true });
    mkdirSync(join(home, ".claude"));
    symlinkSync(src, join(home, ".claude", "skills"), process.platform === "win32" ? "junction" : "dir");

    // Windows and macOS accept a path in any case, so the source can be spelled differently
    const spellings = existsSync(src.toUpperCase()) ? [src, src.toUpperCase()] : [src];
    for (const srcDir of spellings) {
      install(home, { srcDir, harnesses: ["claude"], force: true });
      install(home, { srcDir, harnesses: ["claude"], uninstall: true });
      assert.deepEqual(readdirSync(src), EXPECTED_SKILLS);
    }
  }));

  it("does not claim an identical copy that came from somewhere else", withHome((home) => {
    const skills = join(home, ".claude", "skills");
    cpSync(new URL("../skills", import.meta.url), skills, { recursive: true });
    install(home, { harnesses: ["claude"] });
    install(home, { harnesses: ["claude"], uninstall: true });
    assert.deepEqual(readdirSync(skills), EXPECTED_SKILLS);
  }));

  it("recognizes every wrapper format it generates", withHome((home) => {
    const harnesses = ["cursor", "opencode", "gemini", "copilot"];
    const opts = { global: false, projectDir: home, harnesses };
    install(home, opts);
    const prompt = join(home, ".github", "prompts", "solve.prompt.md");
    writeFileSync(prompt, readFileSync(prompt, "utf8").replace("agent: agent", "mode: agent")); // 1.0.0 wrote this
    const again = install(home, opts);
    assert.deepEqual(again.filter((a) => a.type.startsWith("skip")), []);
    assert.match(readFileSync(prompt, "utf8"), /^agent: agent$/m);
  }));
});
