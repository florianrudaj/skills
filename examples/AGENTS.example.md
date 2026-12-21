# Project Agent Instructions

Copy this file to the root of your repository as `AGENTS.md` (and symlink `CLAUDE.md -> AGENTS.md` if needed) and replace the `<placeholders>`. Every harness loads it automatically into context before any skill runs.

---

## Skills
Every agent — delegated children included — loads the matching skill **before the first action of that kind**, even when a brief already lists the steps or the content is already drafted. The skill list shows only a name and one line; the rules live in the skill body, and a detailed brief does not replace them.

| Work | Skill |
|---|---|
| Plan, draft, create, edit, or bulk-file issues | `issue-planning` |
| Solve one issue | `solve` |
| Coordinate several issues or an epic | `orchestrate` |
| Review a diff or PR | `review` |
| Monitor a PR (CI, conflicts, comments) | `babysit-pr` |
| Prototype or mock up UI | `proposal` |
| Summarize progress or pending decisions | `catch-up` |

- **Conflict**: If a brief conflicts with a skill, report the conflict instead of choosing silently.
- **Delegating**: Name the skill the child must load; do not restate or override the skill's rules in the brief.
- **Only exception**: A worker that a loaded skill spawns for one of its own sub-steps (e.g. a single `review` lens) does not load that skill again — its brief must say so.

## Tooling & Workflow
- **Issue Tracker**: **Linear** via the **Linear MCP** (Team: `<TEAM_KEY>`).
- **VCS & PRs**: **GitHub**. Prefer `gh` CLI over the GitHub MCP.
- **Verification & Evidence**: **Playwright** — drive changes in the real running app and capture Playwright screenshots, videos, or traces covering both default flows and edge cases. On the same machine it is possible that other agents are running the app as well. So make sure that there are no port collisions.
  - **Evidence lives in the PR**: attach screenshots and videos with `gh pr create --attach <file>` (also `gh pr edit` and `gh pr comment`; `gh` 2.99+). It takes only images and videos; paste the part of a log that matters as text. Never push evidence to the repo, on any branch.

## Engineering Practices: TDD
Follow strict **Test-Driven Development (Red → Green → Refactor)** for all behavior changes and bug fixes:
1. **Red**: Write the smallest failing unit/integration (or Playwright) test proving the missing feature or bug reproduction first. Run it and confirm it fails for the expected reason.
2. **Green**: Write the minimal production code required to make the test pass.
3. **Refactor**: Clean up duplication and structure while keeping the entire test suite green.
4. **Drive the real app**: After tests pass, exercise the change once in the actual running application via Playwright (or real API/CLI) before opening/updating a PR.
