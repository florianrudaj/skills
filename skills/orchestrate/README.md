# orchestrate

One agent runs a large feature. It plans the order, starts a `solve` session per issue in its own worktree, answers their questions and merges their work into one branch.

<a href="https://florianrudaj.com/posts/the-seven-skills-my-agents-work-with/#orchestrate">
<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="../../assets/scenes/orchestrate-tall-dark.svg">
  <source media="(max-width: 600px)" srcset="../../assets/scenes/orchestrate-tall-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="../../assets/scenes/orchestrate-dark.svg">
  <img src="../../assets/scenes/orchestrate-light.svg" width="100%" alt="Animation: after I approve the plan, a main agent sends out one agent per issue in four waves, merges their work into a shared branch, plays the whole feature, and opens one pull request.">
</picture>
</a>

| I type | I get | It won't |
|---|---|---|
| “orchestrate fixing FLO-141 to FLO-150” | A plan to approve, and later the finished feature | Start agents before I've approved the plan |

The largest run so far had 13 issues, and they came back as one pull request with about 25,000 added lines.

The plan shows which issues run at the same time, how the branches come back together, and which model the `solve` agents would use. Every one of them costs tokens, so this is the moment to change the model or drop issues.

It works best on issues that say what blocks what and when each one is done, which is what [`issue-planning`](../issue-planning/README.md) writes.

---

[What the agent reads](SKILL.md) · [All seven skills](../../README.md)
