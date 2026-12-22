<img src="assets/icon.svg" width="64" height="64" alt="">

# skills

Token-dense, project-agnostic [Agent Skills](https://agentskills.io) for end-to-end agentic software development—usable as skills or `/commands` across Claude Code, OpenAI Codex, Cursor, Antigravity / Gemini CLI, OpenCode, and GitHub Copilot.

## Skills

| Command / Skill | Purpose |
|---|---|
| [`solve`](skills/solve/SKILL.md) | Claim issue (`@me`, In Progress) → clarify ambiguities → implement in dedicated worktree → drive change in real app → `review` → PR (+ attached evidence if direct) → `babysit-pr` → clean up worktree on merge (never self-merge). |
| [`review`](skills/review/SKILL.md) | Parallel specialist code review (bugs, simplification/reuse, performance, security, conventions) with cross-verification to filter false positives. |
| [`babysit-pr`](skills/babysit-pr/SKILL.md) | Event-driven PR/MR monitor via [`watch-pr.mjs`](skills/babysit-pr/scripts/watch-pr.mjs) (GitHub & GitLab) that wakes on CI pass/fail, conflicts, and reviewer comments, and cleans up the PR worktree on merge. |
| [`orchestrate`](skills/orchestrate/SKILL.md) | Recursively orchestrate epics/parent issues into parallel child `orchestrate` + `solve` sessions (each in its own worktree) with branch hierarchy, single-point escalation, post-merge worktree cleanup, and final integration evidence. |
| [`proposal`](skills/proposal/SKILL.md) | Product-faithful, interactive, low-text HTML prototype with multiple options and before/after comparisons. |
| [`issue-planning`](skills/issue-planning/SKILL.md) | Deduplicated, dependency-linked, assigned Feature & Bug issues with agent-verifiable acceptance criteria; bulk filing with real-id dependency lines and post-filing verification. |
| [`catch-up`](skills/catch-up/SKILL.md) | Ultra-concise delta brief since your last message + numbered decisions with recommended defaults. |

## Install

### Option 1: Universal CLI (`npx skills`)
Works with Claude Code, Codex, Cursor, OpenCode, Antigravity, Gemini CLI, Copilot, and 30+ harnesses:
```bash
npx skills add florianrudaj/skills
```

### Option 2: Claude Code Plugin Marketplace
```text
/plugin marketplace add florianrudaj/skills
/plugin install agentic-dev-skills@agentic-dev-skills
```

### Option 3: Built-in Zero-Dep Installer (Skills + `/slash` Command Wrappers)
Clone this repo and install globally or into any project (symlinks with automatic copy fallback on Windows):
```bash
# Install globally for Agent Skills standard + Claude Code
node scripts/install.mjs --global

# Install into a specific project for all supported harnesses + slash-command wrappers
node scripts/install.mjs --project /path/to/repo --harness all

# Pick specific harnesses: agents, claude, cursor, codex, opencode, gemini, copilot
node scripts/install.mjs --global --harness claude,cursor,codex,opencode,gemini
```

| Harness | Skills Path | Slash Command Invocation |
|---|---|---|
| **Claude Code** | `.claude/skills/<name>/SKILL.md` | `/solve`, `/review`, `/babysit-pr`, `/orchestrate`, `/proposal`, `/issue-planning`, `/catch-up` |
| **Codex** | `.agents/skills/` or `~/.codex/skills/` | `$solve` / `/skills` |
| **Antigravity / Gemini CLI** | `.agents/skills/` + `.gemini/commands/*.toml` | Skill discovery or `/solve`, `/review`, ... |
| **Cursor** | `.cursor/skills/` + `.cursor/commands/*.md` | `/solve`, `/review`, ... |
| **OpenCode** | `.opencode/skills/` + `.opencode/commands/*.md` | `/solve`, `/review`, ... |
| **GitHub Copilot** | `.github/skills/` + `.github/prompts/*.prompt.md` | `/solve`, `/review`, ... |

## Project Configuration (`AGENTS.md`)

Harnesses inject `AGENTS.md` into context automatically before any skill runs, so the skills stay project-agnostic without wasting tokens re-reading config files. Document your project's tracker, VCS, testing/TDD workflow, and verification/evidence tooling briefly in your repo's `AGENTS.md`.

On GitHub, `solve` and `orchestrate` attach screenshots and videos to the PR with `gh pr create --attach`, which needs `gh` 2.99 or newer. To keep evidence elsewhere, name the place in `AGENTS.md`.

Before a skill is loaded, an agent sees only its name and one-line description, so a detailed brief can tempt it (or a delegated child) to skip the skill. `AGENTS.md` is in context for every agent, which makes it the place to require loading: keep a **Skills** section that maps each kind of work to its skill and tells delegators to name the skill instead of restating its rules.

See [`examples/AGENTS.example.md`](examples/AGENTS.example.md) for a template with that **Skills** map, configured for **Linear (via Linear MCP)**, **GitHub**, **Playwright** evidence, and **TDD**. Copy it to your repo root as `AGENTS.md` (symlink `CLAUDE.md -> AGENTS.md` if needed) and replace the `<placeholders>`.

## PR Watcher Script (`watch-pr.mjs`)

`babysit-pr` bundles a cross-platform, zero-dependency Node.js (>= 18) watcher supporting **GitHub** (`gh` CLI or `GITHUB_TOKEN`) and **GitLab** (`glab` CLI or `GITLAB_TOKEN`):

```bash
node skills/babysit-pr/scripts/watch-pr.mjs [pr-url-or-number] \
  [--vcs github|gitlab] [--interval 30] [--timeout 1800] \
  [--require-approval] [--ignore-authors bot1,bot2] [--once]
```

Exits `0` with compact delta JSON on actionable events (`ci_failed`, `ci_passed`, `new_comments`, `changes_requested`, `approved`, `merge_conflict`, `ready`, `pr_merged`, `pr_closed`), `10` on timeout, `1` on error.

## Validation & Tests

```bash
npm run check   # Validates agentskills.io compliance, token budgets, manifests, and unit tests
```
