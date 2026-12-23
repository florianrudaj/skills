# issue-planning

The agent turns a plan into issues that other agents can work on without any prior context. It looks for duplicates, links what blocks what, and gives every issue acceptance criteria that can be checked.

<a href="https://florianrudaj.com/posts/the-seven-skills-my-agents-work-with/#issue-planning">
<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="../../assets/scenes/issue-planning-tall-dark.svg">
  <source media="(max-width: 600px)" srcset="../../assets/scenes/issue-planning-tall-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="../../assets/scenes/issue-planning-dark.svg">
  <img src="../../assets/scenes/issue-planning-light.svg" width="100%" alt="Animation: the agent searches the tracker for duplicates, splits the mockup I picked into six drafts, links what blocks what, writes down when each one is done, and files them after I approve.">
</picture>
</a>

| I type | I get | It won't |
|---|---|---|
| “I like B. Can you plan it in Linear” | A table to approve, then linked issues | File several issues before I've approved them |

“Can be checked” means that an agent can test it without asking anyone:

- **Good:** `POST /v1/keys returns 429 with Retry-After header after 60 req/min per tenant.`
- **Bad:** `Rate limiting works properly and feels responsive.`

It works with the tracker your project uses. A single, clearly described issue gets filed right away unless you add `--dry-run`.

---

[What the agent reads](SKILL.md) · [All seven skills](../../README.md)
