# review

Up to five reviewers read the same diff in parallel, each looking for one kind of problem: bugs, simplification, performance, security, and project conventions. The agent that started them then checks every finding in the code and throws out what isn't real.

<a href="https://florianrudaj.com/posts/the-seven-skills-my-agents-work-with/#review">
<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="../../assets/scenes/review-tall-dark.svg">
  <source media="(max-width: 600px)" srcset="../../assets/scenes/review-tall-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="../../assets/scenes/review-dark.svg">
  <img src="../../assets/scenes/review-light.svg" width="100%" alt="Animation: five agents read the same change in parallel, one each for bugs, simplification, performance, security and conventions. The main agent checks their findings in the code, drops one that isn't real, and the rest gets fixed.">
</picture>
</a>

| I type | I get | It won't |
|---|---|---|
| Nothing, `solve` starts it | A short list of issues ranked P0 to P2 | Report a finding it hasn't checked |

In the animation, all tests had passed before the review. It still found a server response the page didn't understand.

You can also start it yourself, with `/review` for your current branch or `/review <pr-url>` for a pull request. It only reports, unless you add `--fix`.

## A real report

This is from its review of [the pull request that prepared this repo for release](https://github.com/florianrudaj/skills/pull/7), shortened. The tests were all passing at that point. The full report is in the pull request.

> **Review Summary (14 findings: 3 P0, 6 P1, 5 P2)**
> - **[P0] `watch-pr.mjs:828`** — `fetchAllPages(...).catch(() => [])` turns any page failure into an empty list […] a failed jobs or statuses fetch hides a failing check. → Let these errors propagate […]
> - **[P1] `install.mjs:238-248`** — The "is this the source?" guard compares `realpathSync` strings, which do not canonicalise case on Windows or macOS. […] `rmSync` deletes the source skill. […] → Compare with `realpathSync.native` or `dev`+`ino` […]
> - **[P1] `watch-pr.mjs:173-188`** — The env token is sent to whatever host the PR URL names […] → Use the token only for `github.com`/`gitlab.com`, the `origin` host, `GITLAB_HOST`, or an explicit `--host`.

---

[What the agent reads](SKILL.md) · [All seven skills](../../README.md)
