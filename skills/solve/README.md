# solve

The agent takes one issue to a finished pull request. Questions come before the code, tests come before the implementation, and before it calls anything done it has to use the running app to check that the change works end to end.

<a href="https://florianrudaj.com/posts/the-seven-skills-my-agents-work-with/#solve">
<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="../../assets/scenes/solve-tall-dark.svg">
  <source media="(max-width: 600px)" srcset="../../assets/scenes/solve-tall-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="../../assets/scenes/solve-dark.svg">
  <img src="../../assets/scenes/solve-light.svg" width="100%" alt="Animation: the agent takes an issue onto its own branch, asks me a question, writes failing tests, implements until they pass, plays the feature in three browsers, has the change reviewed, and opens a pull request without merging it.">
</picture>
</a>

| I type | I get | It won't |
|---|---|---|
| `/solve FLO-49` | A pull request with screenshots and videos | Merge without approval from me or the orchestrating agent |

1. It claims the issue, reads the code, and asks only what it can't find out itself.
2. It works in its own git worktree and writes the failing test first.
3. It runs the change in the real app, including edge cases.
4. It hands its own diff to [`review`](../review/README.md) and fixes what turns out to be real.
5. It opens a pull request with screenshots, recordings or logs as evidence.
6. It stays on the pull request with [`babysit-pr`](../babysit-pr/README.md) until CI is green and the review comments are handled.
7. It stops there. Merging is up to you.

Anyone can write an issue on a public tracker, so read a stranger's issue before you hand it to `solve`. There's more on this under [Security](../../README.md#security).

---

[What the agent reads](SKILL.md) · [All seven skills](../../README.md)
