# Project Agent Instructions

Copy this file to the root of your repository as `AGENTS.md` (and symlink `CLAUDE.md -> AGENTS.md` if needed) and replace the `<placeholders>`. Every harness loads it automatically into context before any skill runs.

---

## Tooling & Workflow
- **Issue Tracker**: **Linear** via the **Linear MCP** (Team: `<TEAM_KEY>`).
- **VCS & PRs**: **GitHub**. Prefer `gh` CLI over the GitHub MCP.
- **Verification & Evidence**: **Playwright** — drive changes in the real running app and capture Playwright screenshots, videos, or traces covering both default flows and edge cases. On the same machine it is possible that other agents are running the app as well. So make sure that there are no port collisions.

## Engineering Practices: TDD (Mandatory)
Follow strict **Test-Driven Development (Red → Green → Refactor)** for all behavior changes and bug fixes:
1. **Red**: Write the smallest failing unit/integration (or Playwright) test proving the missing feature or bug reproduction first. Run it and confirm it fails for the expected reason.
2. **Green**: Write the minimal production code required to make the test pass.
3. **Refactor**: Clean up duplication and structure while keeping the entire test suite green.
4. **Drive the real app**: After tests pass, exercise the change once in the actual running application via Playwright (or real API/CLI) before opening/updating a PR.
