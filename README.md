<img src="assets/icon.svg" width="64" height="64" alt="">

# Agentic Dev Skills

Seven [Agent Skills](https://agentskills.io) that take a coding agent from an issue to a reviewed, green pull request. You answer the open questions and decide on the merge.

Coding agents are good at writing the change and tend to stop there. Running it in the real app, reviewing the diff, waiting for CI, and answering review comments is left to you. These skills make the agent do that part too.

```text
/solve 123
```

1. Claims the issue, reads the code, and asks only what it can't find out itself.
2. Works in its own git worktree and writes the failing test first.
3. Runs the change in the real app, including edge cases.
4. Reviews its own diff with several reviewers in parallel, checks their findings, and fixes the real ones.
5. Opens a PR with screenshots, recordings, or logs as evidence.
6. Stays on the PR until CI is green and the review comments are handled.
7. Stops there. It never merges its own PR.

They are plain Markdown plus one dependency-free Node script, and work in Claude Code, OpenAI Codex, Cursor, Google Antigravity, OpenCode, and GitHub Copilot. All seven together keep about 400 tokens in context; a skill's full text (0.5k to 1.2k tokens) loads only when it is used.

## Skills

| Skill | What it does |
|---|---|
| [`solve`](skills/solve/SKILL.md) | Takes one issue to a green PR, as above. |
| [`review`](skills/review/SKILL.md) | Reviews a diff or PR for bugs, needless complexity, performance, security, and project conventions, and verifies each finding before reporting it. |
| [`babysit-pr`](skills/babysit-pr/SKILL.md) | Watches a GitHub PR or GitLab MR, fixes failing CI and conflicts, and handles review comments. |
| [`orchestrate`](skills/orchestrate/SKILL.md) | Splits an epic into parallel `solve` sessions, each in its own worktree, and merges them into one integration PR. Shows you the plan before it starts. |
| [`issue-planning`](skills/issue-planning/SKILL.md) | Writes issues without duplicates, with linked dependencies and acceptance criteria an agent can check. |
| [`proposal`](skills/proposal/SKILL.md) | Builds a clickable HTML mockup in your product's own design, with options and before/after views. |
| [`catch-up`](skills/catch-up/SKILL.md) | Sums up what changed since your last message and which decisions it needs from you. |

### Example: `review`

From its review of [the pull request that prepared this repo for release](https://github.com/florianrudaj/skills/pull/7), shortened. The tests were all passing at that point. The full report is in the PR.

> **Review Summary (14 findings: 3 P0, 6 P1, 5 P2)**
> - **[P0] `watch-pr.mjs:828`** — `fetchAllPages(...).catch(() => [])` turns any page failure into an empty list […] a failed jobs or statuses fetch hides a failing check. → Let these errors propagate […]
> - **[P1] `install.mjs:238-248`** — The "is this the source?" guard compares `realpathSync` strings, which do not canonicalise case on Windows or macOS. […] `rmSync` deletes the source skill. […] → Compare with `realpathSync.native` or `dev`+`ino` […]
> - **[P1] `watch-pr.mjs:173-188`** — The env token is sent to whatever host the PR URL names […] → Use the token only for `github.com`/`gitlab.com`, the `origin` host, `GITLAB_HOST`, or an explicit `--host`.

## Install

### Any harness
```bash
npx skills add florianrudaj/skills
```

### Claude Code plugin
```text
/plugin marketplace add florianrudaj/skills
/plugin install agentic-dev-skills@agentic-dev-skills
```
Plugin skills carry the plugin's name: `/agentic-dev-skills:solve` instead of `/solve`.

### From a clone, with slash commands
Links the skills, so `git pull` updates them (it copies them where links aren't possible), and adds command files for harnesses that need them:
```bash
# For your user account: Claude Code, plus ~/.agents/skills for everything that reads it
node scripts/install.mjs --global

# For one project, all harnesses
node scripts/install.mjs --project /path/to/repo --harness all

# Only some harnesses: agents, claude, cursor, codex, antigravity, opencode, gemini, copilot
node scripts/install.mjs --global --harness claude,cursor,opencode
```

If you already have a skill or command with the same name, the installer skips it and says so. `--force` moves yours to `.agentic-dev-skills-backup/` and installs over it. `--uninstall` removes only what the installer put there. `--dry-run` shows what would happen.

| Harness | Project skills | How to call them |
|---|---|---|
| **Claude Code** | `.claude/skills/` | `/solve` |
| **Codex** | `.agents/skills/` | `$solve` or `/skills` |
| **Antigravity** | `.agents/skills/` | `/solve` |
| **Cursor** | `.cursor/skills/` + `.cursor/commands/*.md` | `/solve` |
| **OpenCode** | `.opencode/skills/` + `.opencode/commands/*.md` | `/solve` |
| **GitHub Copilot** | `.github/skills/` + `.github/prompts/*.prompt.md` | `/solve` |
| **Gemini CLI** (replaced by Antigravity) | `.agents/skills/` + `.gemini/commands/*.toml` | `/solve` |

You can also just ask, e.g. "solve issue 123": each skill's description tells the agent when to use it.

## Set up your project (`AGENTS.md`)

The skills don't assume a tracker, test setup, or way of running your app. Say in your repo's `AGENTS.md` which ones you use. [`examples/AGENTS.example.md`](examples/AGENTS.example.md) is a template for Linear, GitHub, Playwright, and TDD: copy it to your repo root as `AGENTS.md` (symlink `CLAUDE.md -> AGENTS.md` if needed) and replace the `<placeholders>`.

- **Keep its Skills section.** Until a skill is loaded, an agent sees only its name and description, so a detailed brief can tempt it, or an agent it delegates to, to skip the skill. `AGENTS.md` is always in context, which makes it the place to require loading.
- **Evidence** is attached to the PR with `gh pr create --attach`, which needs `gh` 2.99 or newer. To keep it elsewhere, name the place in `AGENTS.md`.

## Security

These skills let an agent run commands, push branches, and answer comments with your credentials, and part of what it reads was written by other people.

- **PR comments:** anyone can comment on a public repo. The PR watcher passes on comments only from you, people with a role in the repo, and installed bots. Comments from anyone else are listed by author and URL, without their text, and can't hold up or approve a PR. `--trust-authors` lets someone in. A bot can still quote a stranger.
- **Credentials:** the watcher only talks to github.com, gitlab.com, your repo's own host, and hosts you name yourself, so a lookalike PR link can't collect your token.
- **Issues, diffs, and CI logs** do reach the agent. The skills tell it to treat them as information and to ask you before doing anything beyond the fix. That lowers the risk of prompt injection but does not remove it, so read a stranger's issue before you hand it to `solve`, and use your harness's sandbox and permission settings.
- **Merging** stays with you. `orchestrate` merges child PRs into its own integration branch, and into `main` only if you approve.

## Limits

- The skills are instructions, so how well they are followed depends on the model and harness.
- There is no benchmark against a plain prompt yet.
- `solve` and `orchestrate` run several agents and can use a lot of tokens. `orchestrate` asks which model to use for the workers.

## The PR watcher (`watch-pr.mjs`)

`babysit-pr` comes with a script that polls the PR so the agent doesn't have to: it blocks until something needs attention, prints it as JSON, and exits. It needs Node.js 18 or newer and either the `gh`/`glab` CLI or `GITHUB_TOKEN`/`GITLAB_TOKEN`. You can also use it on its own:

```bash
node skills/babysit-pr/scripts/watch-pr.mjs [pr-url-or-number] \
  [--vcs github|gitlab] [--interval 30] [--timeout 1800] [--once] \
  [--require-approval] [--ignore-authors bot1,bot2] [--trust-authors user1,user2]
```

It exits with `0` on an event (`ci_failed`, `ci_passed`, `new_comments`, `changes_requested`, `approved`, `merge_conflict`, `ready`, `pr_merged`, `pr_closed`), `10` on timeout, and `1` on error.

GitHub shows people who keep their organization membership private as outsiders to anyone not in that organization. If a maintainer's comments end up in `untrustedComments`, add them with `--trust-authors`.

## Development

```bash
npm run check   # Skill format, size budgets, manifests, and unit tests
```

## License

[MIT](LICENSE)
