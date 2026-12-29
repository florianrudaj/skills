# qa

A second agent tests a change without knowing how it was built. It writes its test plan from the issue before there is any code, then uses the running app, and only then reads the diff.

| I type | I get | It won't |
|---|---|---|
| Nothing, `solve` or `orchestrate` decides | A verdict with the scenarios it tried and what failed | See the solution before it has tested the app |
| `/qa FLO-49` | The same for a change that already exists | Fix what it finds |

Whoever writes the code also knows which cases they had in mind, and tends to test those. The QA agent gets only the issue, so it brings its own cases. [`review`](../review/README.md) does a different job: it reads the diff and doesn't use the app.

1. **Plan.** It turns the issue into scenarios. The agent that writes the code never sees them.
2. **Exercise.** It gets a running app and tries every scenario, with the diff still closed.
3. **Inspect.** It reads the code and looks for branches its plan missed.
4. **Recheck.** After a fix, it tests the new version again.

## When it runs

[`solve`](../solve/README.md) decides for one issue before the first line of code, and [`orchestrate`](../orchestrate/README.md) can decide for its issues and for the finished feature. QA is meant for changes where a mistake could go unnoticed or cost data, like sync, time zones, permissions or migrations. A changed label doesn't need it. To decide yourself, add `--qa` or `--no-qa`.

It costs extra tokens. In one small bug fix, QA used more than the implementation and the review together, and found no defects. In a harder one, about clock changes in calendar imports, QA and `review` both found that the first fix was incomplete, and each found problems that the other missed.

---

[What the agent reads](SKILL.md) · [All eight skills](../../README.md)
