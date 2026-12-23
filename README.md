<img src="assets/seven-skills.jpg" width="100%" alt="Seven colored bricks, each printed with the name of a skill: proposal, issue-planning, solve, review, babysit-pr, catch-up and orchestrate. They carry three white model buildings, each with a few bricks in the colors of the skills.">

# Agentic Dev Skills

Seven small Markdown files I use to ship large features with coding agents. They work in Claude Code, Codex, Cursor, Antigravity, OpenCode, and GitHub Copilot.

```bash
npx skills add florianrudaj/skills
```

A skill has instructions for one kind of job. In every session, the agent sees only its name and a short description, about 400 tokens for all seven. When a task matches, or when I type the name as a command like `/solve`, the agent reads the whole file (0.5k to 1.2k tokens) and follows it.

## How they fit together

This is one feature on its way from an idea to main. An agent takes on the color of the skill it's using, and I show up where I have to decide something.

<a href="https://florianrudaj.com/posts/the-seven-skills-my-agents-work-with/#how-they-fit-together">
<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="assets/scenes/map-tall-dark.svg">
  <source media="(max-width: 600px)" srcset="assets/scenes/map-tall-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="assets/scenes/map-dark.svg">
  <img src="assets/scenes/map-light.svg" width="100%" alt="Animation: one feature goes from a mockup through issue-planning and orchestrate to two parallel solve agents. Each one has its work reviewed and watches its pull request, then both come back together, catch-up tells me where things stand, and I merge into main.">
</picture>
</a>

The skills call each other. If I ask for one issue to be solved, `solve` loads `review` and `babysit-pr` by itself. If I ask for a large feature, `orchestrate` starts one `solve` session per issue.

Each skill has its own page with an animation of it at work:

| Skill | What it does | I type |
|---|---|---|
| [`proposal`](skills/proposal/README.md) | Builds a clickable mockup of the real product, with options to choose from. | “Please create a proposal” |
| [`issue-planning`](skills/issue-planning/README.md) | Turns a plan into linked issues that say when each one is done. | “I like B. Can you plan it in Linear” |
| [`orchestrate`](skills/orchestrate/README.md) | Runs a large feature: one `solve` session per issue, one branch, one pull request. | “orchestrate fixing FLO-141 to FLO-150” |
| [`solve`](skills/solve/README.md) | Takes one issue to a pull request: questions, tests, code, real app. It never merges its own work. | `/solve FLO-49` |
| [`review`](skills/review/README.md) | Has up to five agents read a diff in parallel. Every finding gets checked before it counts. | Nothing, `solve` starts it |
| [`babysit-pr`](skills/babysit-pr/README.md) | Sleeps next to a pull request and wakes up when CI fails, a comment comes in or the branch conflicts. | Nothing, `solve` starts it |
| [`catch-up`](skills/catch-up/README.md) | Tells me what changed since my last message and what it needs from me. | `/catch-up` |

## One week with these skills

All examples are from [Winter Post](https://playwinterpost.com), a multiplayer browser game I built. This is the first week of building it. I got 156 pull requests merged, about 22 a day.

<a href="https://florianrudaj.com/posts/the-seven-skills-my-agents-work-with/#one-week-with-these-skills">
<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="assets/scenes/week-tall-dark.svg">
  <source media="(max-width: 600px)" srcset="assets/scenes/week-tall-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="assets/scenes/week-dark.svg">
  <img src="assets/scenes/week-light.svg" width="100%" alt="Chart of merged pull requests over the first week, rising from 0 to 156. Six bigger features are marked: Browse open matches (6 issues), New upgrades (13), Computer players (13), Edit the whole course (7), Servers in two regions (13) and Less network traffic (3).">
</picture>
</a>

A pull request isn't a fixed amount of work, so I've marked the six bigger features as well. Each one was planned, split up and put back together by these skills. There's more about it in [the post on my site](https://florianrudaj.com/posts/the-seven-skills-my-agents-work-with/).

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

- **PR comments:** anyone can comment on a public repo. The [PR watcher](skills/babysit-pr/README.md#the-watcher-script) passes on comments only from you, people with a role in the repo, and installed bots. Comments from anyone else are listed by author and URL, without their text, and can't hold up or approve a PR. `--trust-authors` lets someone in. A bot can still quote a stranger.
- **Credentials:** the watcher only talks to github.com, gitlab.com, your repo's own host, and hosts you name yourself, so a lookalike PR link can't collect your token.
- **Issues, diffs, and CI logs** do reach the agent. The skills tell it to treat them as information and to ask you before doing anything beyond the fix. That lowers the risk of prompt injection but does not remove it, so read a stranger's issue before you hand it to `solve`, and use your harness's sandbox and permission settings.
- **Merging** stays with you. `orchestrate` merges child PRs into its own integration branch, and into `main` only if you approve.

## Limits

- The skills are instructions, so how well they are followed depends on the model and harness.
- There is no benchmark against a plain prompt yet.
- `solve` and `orchestrate` run several agents and can use a lot of tokens. `orchestrate` asks which model to use for the workers.

## Development

```bash
npm run check   # Skill format, size budgets, manifests, and unit tests
```

## License

[MIT](LICENSE)
