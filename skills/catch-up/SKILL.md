---
name: catch-up
description: >-
  Give a concise, scannable delta brief since the user's last message plus
  numbered decisions needed. Use when asked to catch up, summarize progress, or
  what they missed or need to decide.
metadata:
  arguments: "[--include-subagents]"
---

# Catch Up

Re-orient a context-switching user in under 15 seconds.

## Rules
1. **Delta only**: Cover only what changed since the user's last substantive message (never re-summarize earlier history).
2. **Verify live state first**: Quickly inspect any running background tasks, subagents, open PRs, or pending questions before responding so the brief reflects reality right now.
3. **No walls of text**: Target <= 18 lines total (expand only if there are many distinct blocking decisions). Zero raw logs, zero code dumps, zero step-by-step narration.
4. **Make action effortless**: For every needed decision, give crisp options with a `(Recommended)` default so the user can reply in a few words (e.g., `"1A, 2B"`). Include direct links to PRs, issues, previews, or files they need to inspect.

## Output Format (Use Exact Sections)

```markdown
**TL;DR:** <1 sentence: current state and whether work is blocked or running.>

### Since your last message
- **<Done | In progress | Blocked>:** <concise outcome + clickable link if relevant>
- ... *(max 5 bullets; group related commits/edits into 1 bullet)*

### Needs your input
1. **<Short decision/action title>** — <1-line context>
   - **A (Recommended):** <option + consequence>
   - **B:** <option + consequence>
   *(Reply e.g. `1A` — or if external action required, give exact command/link.)*

### Next up
- <What happens immediately once you reply, or while background work finishes.>
```

- If nothing requires user action, replace the **Needs your input** list with: `None — ready for your next instruction.` (or `None — waiting on <running task>.`).
- If an interactive question tool is available and there are multiple concrete decisions, you may pair this brief with structured choice prompts after showing the summary.
