---
name: issue-planning
description: >-
  Plan, file, or edit tracker issues: deduplicated, linked by real ids,
  verifiable acceptance criteria. Use when creating or editing any issue or
  ticket: breaking work down, drafting, or bulk-filing drafts someone else
  wrote, even from a step-by-step brief.
metadata:
  arguments: "<feature-or-bug-description> [--parent <id>] [--dry-run]"
---

# Issue Planning

Create and edit high-signal, agent-ready issues without duplicates or missing dependencies. Applies to every issue write, including filing drafts someone else wrote.

## 1. Pre-Creation Checks (Mandatory)
Use the project's configured issue tracker (follow project tool preferences).
1. **Deduplicate**: Search open and recently closed issues by keywords/components. If a duplicate or overlapping issue exists, stop and propose updating, linking, or narrowing scope instead of creating a duplicate.
2. **Map Dependencies**: Check existing issues and planned siblings for prerequisites (`blocked-by`) and downstream work (`blocks`). Record native tracker links (or explicit `Blocked by: #<id>` lines if unsupported).
3. **Right-Size Scope**: Each leaf issue should map cleanly to one reviewable PR. If a request spans multiple independent subsystems or tracks, propose a parent issue/epic + linked child issues.
4. **Determine Assignee**: Assign on creation when clear from user request, `CODEOWNERS`, recent git history on touched files, or team conventions; otherwise leave unassigned or note who should triage.

## 2. Issue Templates

### Feature Template
```markdown
## What
<Concrete behavior/change, affected surfaces/modules, and explicit out-of-scope boundaries.>

## Why
<Problem solved, user/system impact. Include evidence if available: links, metrics, logs, screenshots, code refs.>

## Acceptance Criteria
- [ ] <Objective, agent-verifiable condition — happy path>
- [ ] <Objective, agent-verifiable condition — edge case / error handling>
- [ ] <Automated test / verification expectation>

## Dependencies
- Blocked by: <issue-ids or None>
- Blocks: <issue-ids or None>
```

### Bug Template
```markdown
## What
<Concise defect summary, scope, and minimal reproduction steps.>

## Expected
<Exact intended behavior.>

## Actual
<Observed broken behavior with concrete evidence: error output, stack trace, screenshot, failing test, or `file:line` ref.>

## Acceptance Criteria
- [ ] <Defect no longer reproduces under the reported steps>
- [ ] <Regression test fails before fix and passes after fix>
- [ ] <Edge cases verified without regressing adjacent behavior>

## Dependencies
- Blocked by: <issue-ids or None>
- Blocks: <issue-ids or None>
```

## 3. Acceptance Criteria Quality Bar
Every checkbox MUST be objectively verifiable by an autonomous agent (via test, CLI command, API call, or UI inspection).
- **Good**: `POST /v1/keys returns 429 with Retry-After header after 60 req/min per tenant.`
- **Bad**: `Rate limiting works properly and feels responsive.`

## 4. Execution
- **Single well-defined issue** (and no `--dry-run`): create after passing duplicate check, link dependencies/parent, set labels/assignee, and return issue key + URL.
- **Multi-issue breakdown** (or `--dry-run`): present a compact summary table (Title, Type, Depends On, Assignee, Key AC) for user confirmation before bulk-creating.
- **Bulk creation**: file in dependency order (blockers first) so each `Blocked by:` holds real ids on creation. `Blocks:` targets do not exist yet, so once all issues exist make a **second pass** filling every `Blocks:` line with real ids. Never leave titles or placeholders in a dependency line.
- **Delegated filing**: the brief names this skill and passes the approved table/drafts, not restated or overriding rules; the child loads the skill before its first tracker write and reports brief/skill conflicts instead of choosing silently.

## 5. Verify After Filing (Mandatory)
Re-read every created or edited issue from the tracker and fix deviations before reporting:
- Template sections complete; no leftover `<placeholders>`.
- Both dependency lines hold real ids (or `None`) and match the native links in both directions (A `Blocks` B ⇔ B `Blocked by` A).
- Parent, labels, and assignee as planned.
- Issue count equals the approved table.
