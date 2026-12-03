# Hljóðleit / SoundSeekers — Workspace Rules

Follow these project rules in every session inside this repository:

## 1. Communication Format
- Always reply in strictly screen-reader-friendly plain text: **no markdown tables**, **no decorative emojis**, and **no screenshots or image links** (the user is blind — report layout, focus, and accessibility-tree results in plain text instead). Use clean headings, short paragraphs, and plain bullet lists.
- Keep responses concise, explain technical terms in plain English, include clickable `file:///` links to touched code files, and end with an honest one-line `Not checked:` note when relevant.

## 2. Product Identity & Hard Constraints
- **Phone-first, zero-keyboard audio game:** Hljóðleit / SoundSeekers is played on a phone (speaker-playable thanks to the front-facing chime, and works best with head-tracking headphones). **Never mention keyboards, WASD, or desktop play** in UI copy, manuals, README, or user-facing summaries.
- **Zero external runtime dependencies:** Keep all runtime code self-contained in `index.html` (and companion `motion-lab.html`) with no bundler or CDN dependencies.
- **Trilingual parity (`is`, `en`, `da`):** Every new UI label, hint, or spoken prompt must exist in Icelandic (default), English, and Danish with 100% key parity.
- **Accessibility invariants:**
  - Zero duplicate HTML element IDs.
  - Zero decorative emojis inside screen-reader accessible names (wrap decorative glyphs in `<span aria-hidden="true">` or keep accessible names plain text).
  - Never put `.hidden` directly on a `<button>` — wrap conditional buttons in a hidden container `<div>` or `<span>` so accessible names remain valid.
  - Never mutate `#indoorSensorStatus`, `#srLive`, or Play-tab DOM during active play (`state.running === true`) while Quick Settings or Settings is open (protects VoiceOver focus).
  - Keep `ttsBuffers` bounded (LRU cap 40) and prune inactive web audio language packs on language switch.

## 3. Workflow & Tooling
- Activate the workspace skill `hljodleit-dev-workflow` (`.agents/skills/hljodleit-dev-workflow/SKILL.md`) for all feature work, bug fixes, copy edits, focus groups, audits, and releases.
- Use PowerShell-safe command chaining (`; if ($LASTEXITCODE -eq 0) { ... }`) instead of `&&`.
- Never ship or push without running `node --test tests/game_simulation.test.js tests/motion_lab.test.js` and confirming 100% pass.
