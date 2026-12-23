# babysit-pr

The agent goes to sleep on an open pull request and wakes up when CI fails, a comment comes in or the branch conflicts. Then it fixes the cause and goes back to sleep.

<a href="https://florianrudaj.com/posts/the-seven-skills-my-agents-work-with/#babysit-pr">
<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="../../assets/scenes/babysit-pr-tall-dark.svg">
  <source media="(max-width: 600px)" srcset="../../assets/scenes/babysit-pr-tall-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="../../assets/scenes/babysit-pr-dark.svg">
  <img src="../../assets/scenes/babysit-pr-light.svg" width="100%" alt="Animation: the agent sleeps next to a pull request while three checks run. The unit tests fail, it wakes up, finds a timer that goes off a fraction early, fixes it, and goes back to sleep until everything is green.">
</picture>
</a>

| I type | I get | It won't |
|---|---|---|
| Nothing, `solve` starts it | A green pull request, or a message that it's stuck | Weaken a test to make it pass, or try the same failure more than three times |

A small watcher script does the waiting, so the session burns no tokens while checks are running. The guardrails matter just as much as the loop: without them, it's too easy for an agent chasing a green checkmark to loosen a test or spin on the same failure.

You can also start it yourself on any GitHub pull request or GitLab merge request, with `/babysit-pr <pr-url>`.

## The watcher script

[`watch-pr.mjs`](scripts/watch-pr.mjs) blocks until something needs attention, prints it as JSON, and exits. It has no dependencies and needs Node.js 18 or newer and either the `gh`/`glab` CLI or `GITHUB_TOKEN`/`GITLAB_TOKEN`. You can use it without the skill:

```bash
node skills/babysit-pr/scripts/watch-pr.mjs [pr-url-or-number] \
  [--vcs github|gitlab] [--interval 30] [--timeout 1800] [--once] \
  [--require-approval] [--ignore-authors bot1,bot2] [--trust-authors user1,user2]
```

| Exit code | Meaning |
|---|---|
| `0` | Something happened: `ci_failed`, `ci_passed`, `new_comments`, `changes_requested`, `approved`, `merge_conflict`, `ready`, `pr_merged` or `pr_closed` |
| `10` | Nothing happened before the timeout |
| `1` | Error |

It passes on comments only from you, people with a role in the repo, and installed bots. Anyone else shows up in `untrustedComments` with their name and a link, without the text.

GitHub shows people who keep their organization membership private as outsiders to anyone not in that organization. If a maintainer's comments end up in `untrustedComments`, add them with `--trust-authors`.

---

[What the agent reads](SKILL.md) · [All seven skills](../../README.md)
