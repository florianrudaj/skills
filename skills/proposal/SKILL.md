---
name: proposal
description: >-
  Create a product-faithful interactive HTML prototype with design options and
  before/after views. Use when asked to visualize, mock up, prototype, compare
  UI options, or show how a feature/change will look.
metadata:
  arguments: "<feature-or-change-description> [--options <n>]"
---

# Proposal

Show—don't describe—how a planned feature or UI change will look and feel inside the real product.

## 1. Extract Real Product Design Language
Before writing HTML, inspect the actual codebase so the mockup is indistinguishable from the real app:
- Design tokens & styling: CSS variables, Tailwind/theme config, dark/light palettes, radii, shadows, borders, spacing scale, typography/fonts.
- Real layout & components: navigation shell, headers, buttons, forms, tables, modals, empty states, iconography style, and copy tone.
- If modifying an existing screen/flow: read the current component implementation so the **Before** view accurately mirrors today's UI.

## 2. Choose Options & Comparison Structure
- **Uncertain / greenfield change**: Design **2–3 distinct, realistic options** (not trivial color tweaks—meaningfully different layout, interaction, or workflow approaches that fit the product's architecture).
- **Change to an existing screen**: Include a **Before / After** switch (and option selector if multiple directions exist) anchored on the exact same realistic sample data.
- **Interactive realism**: Wire lightweight vanilla JS so the user can actually click tabs, open drawers/modals, switch states (`Default`, `Empty`, `Loading`, `Error`, `Edge Case`), and test flows.

## 3. Visual-First, Low-Text Rules
- **No walls of text.** Never write long paragraphs explaining what the UI already shows.
- Use inline visual cues instead of prose:
  - Subtle numbered hotspots/callouts (toggleable via an `Annotations` switch so users can inspect the clean UI too).
  - Compact SVG flow/state diagrams when explaining multi-step logic or architecture changes.
  - Ultra-short pill badges for trade-offs (e.g., `Low effort`, `Breaks muscle memory`, `Scales to 100+ items`).
- End with a tight **Decision Matrix** (one row per option: Option, Best for, Key trade-off) so the user can pick in seconds.

## 4. Build & Deliver
1. Output a **single self-contained HTML file** (inline `<style>` and `<script>`, zero build step, no external server required).
   - Reuse real static assets/icons inline (SVG) where helpful; use realistic domain data (never `Lorem ipsum` or `Item 1`).
   - Support responsive width cleanly (desktop + narrow viewport if relevant).
2. Save it where git won't pick it up: the session's scratch directory, or a path `.gitignore` covers. Never commit it to tracked source unless asked.
3. **Presentation**:
   - If the active harness provides an inline HTML preview/render tool, preview and render it directly in the thread (obeying the harness's layout rules).
   - Otherwise, report the exact file path and a 2-line guide to the options included so the user can open it directly in their browser.
