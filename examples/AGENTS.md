# Project Agent Instructions

Copy this file to the root of your repository as `AGENTS.md` (and symlink `CLAUDE.md -> AGENTS.md` if needed) and replace the `<placeholders>`. Every harness loads it automatically into context before any skill runs.

---

## Tooling & Workflow
- **Issue Tracker**: **Linear** via the **Linear MCP** (Team: `<TEAM_KEY>`, states: `Todo` → `In Progress` → `In Review` → `Done`). Link PRs to Linear issues (`<TEAM_KEY>-123`).
- **VCS & PRs**: **GitHub** (`<owner>/<repo>`, default branch `main`). Prefer GitHub MCP or `gh` CLI.
- **Review Conventions**: Wait for required CI checks and automated/human reviewers (`<@team-or-bot>`); reply to every review comment with the fix commit and resolve addressed threads.
- **Verification & Evidence**: **Playwright** — drive changes in the real running app (`<dev-url>`, e.g. `http://localhost:3000`) and capture Playwright screenshots, videos, or traces covering both default flows and edge cases.

## Engineering Practices: TDD (Mandatory)
Follow strict **Test-Driven Development (Red → Green → Refactor)** for all behavior changes and bug fixes:
1. **Red**: Write the smallest failing unit/integration (or Playwright) test proving the missing feature or bug reproduction first. Run it and confirm it fails for the expected reason.
2. **Green**: Write the minimal production code required to make the test pass.
3. **Refactor**: Clean up duplication and structure while keeping the entire test suite green.
4. **Drive the real app**: After tests pass, exercise the change once in the actual running application via Playwright (or real API/CLI) before opening/updating a PR.

## Commands
- Dev server: `<pnpm dev>`
- Unit / integration tests: `<pnpm test>`
- Playwright E2E / evidence: `<pnpm exec playwright test>`
- Lint & typecheck: `<pnpm lint && pnpm typecheck>`
