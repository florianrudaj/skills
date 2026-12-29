---
name: orchestrate
description: >-
  Recursively orchestrate an epic, parent issue, or project into parallel child
  orchestrate/solve worktrees with branch hierarchy and evidence. Use when
  asked to orchestrate, coordinate, or parallelize multiple sub-issues/tickets.
metadata:
  arguments: "<epic-or-parent-id> [--base <branch>] [--parent <session>]"
---

# Orchestrate

Decompose a multi-issue artifact into recursive `orchestrate` (branch) and `solve` (leaf) agents, each in its own git worktree, with hierarchical branches, single-point escalation, post-merge worktree cleanup, and integrated evidence.

## 1. Decompose & Schedule
1. Read `<epic-or-parent-id>` and descendant items from the configured tracker.
2. Classify each direct child: **has sub-issues** → child `orchestrate`; **leaf issue** → child `solve`; **done/closed** → skip.
3. Build parallelizable **waves** (DAG) from tracker blockers and code/schema overlap.

## 2. Branch Hierarchy
- **Target branch**: `main` (repo default) for root; parent orchestrator's integration branch for children.
- **Cohesive feature**: Create integration branch `feat/<id>-<slug>` off `target` in its **own dedicated worktree**. All children branch from and PR into it; PR/merge to `target` ONLY after every child is merged and integrated verification passes.
- **Unrelated issues**: Decide whether merging solver PRs directly to `target` or grouping on an integration branch is cleaner; justify in plan.

## 3. Approval Gate
- **Root orchestrator**: Before pushing any branch or spawning children, present a concise plan and wait for approval, because children run in parallel at real cost and pushed branches are visible to others. A go-ahead in the request covers only the actions it names. The plan covers:
  1. Tree (`orchestrate` vs `solve`) and parallel wave DAG
  2. Branch/merge strategy (integration branch vs direct; root merge vs handoff)
  3. Remote session mode (if supported) + integrated evidence plan
  4. **Solver model/effort**: ask which `solve` agents use; suggest a `(Recommended)` pick by leaf complexity (e.g., fast mid-tier model, medium effort for well-specified issues; root's model, high effort for complex ones). Child orchestrators always use the root's model.
  5. **Independent QA**: whether the integrated feature gets it, and any leaf where you decide instead of its solver. Off by default. Suggest it for a larger feature that people operate, with several views or devices or simultaneous changes. Prefer QA of the integrated feature to QA of its leaves.
- **Child orchestrator**: Never prompt the user; report only to `parent-session`.

## 4. Spawn Workers (Own Worktree + Remote Access)
1. Push integration branch (if used) before launching children. If the integrated feature gets QA, load the `qa` skill and get its plan for the parent issue first.
2. Persist compact state (waves, child links, PR URLs, worktree paths & branches, QA decisions & session, but never the QA plan) in a scratch file or parent tracker comment to survive compaction/restarts.
3. Launch ready-wave children **in parallel**, **each in its own git worktree**:
   - Prefer remotely accessible sessions when supported (Claude remote control, T3 Code threads/delegates, Codex cloud) and record links; else native subagents.
   - **Child contract**: name the skill the child loads first (`orchestrate`|`solve`); pass item ID, `orchestrated: true`, `base-branch`, `parent-session`, solver `model`/`effort` (`solve` children run on it; `orchestrate` children forward it), `--qa`/`--no-qa` if you decided it (else the solver does), and rules: own worktree only, escalate only to parent, skip heavy E2E PR evidence (but attach any evidence the project's instructions require for the change, e.g. visual comparisons), never self-merge, return `worktree-path` + `branch`.
   - **Review stays with the child**: `solve` runs its self-review in its own thread. Say in the brief that it may start the `review` skill's parallel reviewers and the `qa` skill's workers as subagents, since some harnesses forbid nested agents unless the task allows them. It returns what was found, fixed, and left open.

## 5. Escalation Funnel
- Children escalate ONLY to their direct orchestrator. Resolve from epic spec, siblings, or codebase first; bubble unresolvable decisions up to root → user. Batch root escalations with crisp options + `(Recommended)` defaults so the user interacts with **one session** only; route answers back down.

## 6. Integrate, Clean Up & Verify
1. When a child PR is green and the child reports its review as done, and any QA passed on that SHA: verify acceptance criteria without starting a second review (send gaps back to the child's thread), merge into this orchestrator's branch (request child rebase on non-trivial conflicts), **immediately remove the merged child's worktree & local branch** (`git worktree remove`, `git branch -D` once the PR shows as merged, since `-d` refuses after a squash merge, `git worktree prune`), and launch unblocked wave items.
2. Once all children are merged, run full build/tests in this orchestrator's worktree and produce **integrated evidence** (screenshots, video, CLI/API/test logs, or bundle) proving **both default flows and edge cases** work end-to-end. With QA, continue at its **Exercise** step on this build. Give each confirmed defect to a new `solve` child, merge it, and get the `recheck` before step 3.
3. Open integration PR → `target` with child PR summary + evidence (attached to the PR unless the project's instructions name another place, on GitHub with `gh pr create --attach <file>`: `gh` 2.99+, images and videos only, logs as text; never pushed to the repo) and run `babysit-pr`:
   - **Child**: report ready PR + evidence + `worktree-path`/`branch` to `parent-session` (parent cleans up on merge; do not self-merge).
   - **Root**: deliver final PR, evidence, and child links to user (merge to `main` only if approved). Remove own integration worktree & branch once merged.
