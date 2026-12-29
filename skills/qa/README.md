# qa

A second agent tests a feature without knowing how it was built. It writes its test plan from the issue before there is any code, then uses the running app like a demanding user. It never reads the code.

| I type | I get | It won't |
|---|---|---|
| `/solve FLO-49 --qa` | The feature, and a verdict with the scenarios QA tried and what failed | See the code |
| `/qa FLO-49` | The same verdict for a change that already exists | Fix what it finds |

Whoever writes the code also knows which cases they had in mind, and tends to test those. The QA agent gets only the issue, so it brings its own cases. [`review`](../review/README.md) does a different job: it reads the diff and doesn't use the app.

1. **Plan.** It turns the issue into scenarios. The agent that writes the code never sees them.
2. **Exercise.** It gets a running app and tries every scenario, plus what real people do: go back, reload, or change the same thing on two devices.
3. **Recheck.** After a fix, it tests the new version again.

## When it runs

It's off by default. [`solve`](../solve/README.md) and [`orchestrate`](../orchestrate/README.md) start it for a larger feature that people operate, with several views or devices. To decide yourself, add `--qa` or `--no-qa`.

That limit comes from two bug fixes where I tried a longer version that also read the code. QA added 50% and 84% to the cost of implementation and review, and nothing that only QA found changed the code. Whether it pays off for larger features is still open. The pull request says what only QA found, so you can judge for yourself.

---

[What the agent reads](SKILL.md) · [All eight skills](../../README.md)
