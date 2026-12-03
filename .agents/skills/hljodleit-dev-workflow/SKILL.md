---
name: hljodleit-dev-workflow
description: >-
  End-to-end development, accessibility auditing, focus-group testing, copy polishing,
  and release workflow for Hljóðleit / SoundSeekers (offline 3D-audio O&M PWA game).
  Use for any feature build, bug fix, Icelandic/English/Danish copy polish, live
  browser a11y or memory check, Ponytail audit, focus group review, or GitHub Pages
  release in this repository.
---

# Hljóðleit / SoundSeekers Development Workflow

## Overview

Coordinates the repository's zero-dependency single-file PWA build and all free installed specialist skills (`ponytail`, `ponytail-review`, `ponytail-audit`, `a11y-debugging`, `chrome-devtools`, `memory-leak-debugging`, `personal-writing-editor`, `modern-web-guidance`, and `android-cli` / `android-device-hub`) into one consistent development and release loop.

## Dependencies (Free Installed Skills Referenced)

Do not reimplement what these installed skills already cover — invoke or read them at the matching stage:

- **ponytail** / **ponytail-review** / **ponytail-audit**: Keeps every edit minimal, catches bugs, memory/scale issues, and deletes dead code.
- **modern-web-guidance**: Ensures Web Audio, Service Worker, PWA Manifest, Geolocation, and DeviceMotion/Orientation code follows current browser standards.
- **personal-writing-editor**: Polishes natural Icelandic and English phrasing for riddles, Storybook chapters, manuals, and spoken hints while preserving meaning and voice.
- **a11y-debugging**: Runs live Chrome DevTools accessibility audits (ARIA names, focus order, tap target sizes, high-contrast / CVI contrast).
- **chrome-devtools**: Inspects live Service Worker caching, offline audio pack loading, and console output in Chrome.
- **memory-leak-debugging**: Captures and compares heap snapshots to verify Web Audio nodes and the 40-clip `ttsBuffers` LRU cache stay bounded during long sessions.
- **android-cli** / **android-device-hub**: Mirrors a connected Android phone or emulator to verify TalkBack focus, layout tree, and PWA install on Android when a device is available.
- **gemini-api-dev** (optional, only when generating new TTS MP3 clips): Generates new neural voice lines for `audio_cache/audio_bundle.json` (requires a Gemini API key when invoked).

## Quick Start

1. Inspect only the target area of `index.html` (or `motion-lab.html`), apply the smallest complete fix following `ponytail` principles.
2. Run the full automated test suite:
   `node --test tests/game_simulation.test.js tests/motion_lab.test.js`
3. Run the relevant specialist check(s) from the Workflow below.
4. Build and ship with `python embed_audio.py --bump patch` (or `minor` / `major`), commit, tag, and push.

## Workflow

### 1. Plan & Implement (Lean + Modern Web)
- Follow `ponytail` (smallest change that completely solves the task; no speculative layers or external runtime dependencies).
- Consult `modern-web-guidance` when touching Service Workers (`sw.js`), `manifest.json`, Web Audio, Wake Lock, MediaSession, or DeviceOrientation/DeviceMotion APIs.
- Keep `index.html` strictly phone-first: never introduce keyboard or desktop control mentions anywhere in UI, manuals, or docs.
- Mirror any sensor-engine changes consciously (note the existing `shortcut:` comment between `index.html` and `motion-lab.html`).

### 2. Trilingual Copy & Voice Polish (`is`, `en`, `da`)
- Whenever adding or editing Icelandic or English text (riddles, Storybook chapters, Welcome Card, manuals, spoken prompts), apply `personal-writing-editor` so phrasing sounds natural when read aloud by VoiceOver or neural TTS.
- Keep 100% translation key parity across `is`, `en`, and `da` (verified automatically by Suite 1).
- Remind players accurately: playable right on the phone speaker (thanks to the front-facing chime) and works best with head-tracking headphones.
- If new spoken MP3 clips are required, use `gemini-api-dev` to generate iOS-compatible MPEG-1 Layer III clips and rebuild `audio_cache/audio_bundle.json`.

### 3. Automated Regression Verification
- Add or update a targeted test in `tests/game_simulation.test.js` (or `tests/motion_lab.test.js` for motion/PDR changes).
- Use `doc.activeElement && doc.activeElement.id` (never raw `SimElement` objects) in `assert.equal` calls so Node assertion diffs never stall on circular DOM trees.
- Run the complete suite:
  `node --test tests/game_simulation.test.js tests/motion_lab.test.js`
- Require 100% pass (0 failures) across all suites before proceeding.

### 4. Specialist Browser, Accessibility, Memory & Device Checks (As Needed)
- **Live Accessibility Audit:** Use `a11y-debugging` + `chrome-devtools` on a local preview or `https://kelipeli.github.io/hljodleit/` to inspect ARIA landmarks, focus states, tap target sizing, and High-Contrast / CVI colors.
- **Long-Session Memory Check:** Use `memory-leak-debugging` after audio, Storybook, or language-switching changes to verify `ttsBuffers` (40-clip LRU) and Web Audio nodes do not accumulate.
- **Android Hardware / Emulator Check:** When an Android device or AVD is connected, use `android-cli` / `android-device-hub` (`android layout` accessibility tree and TalkBack checks) to verify layout and TalkBack focus — never link screenshots to the user; summarize findings in plain text.

### 5. Ponytail Code Review & Focus Group Gate
- Run `ponytail-review` on the diff (or `ponytail-audit` for whole-repo passes) to check correctness, safety, memory bounds, missing tests, and dead code.
- When running a Focus Group evaluation, score the target area (or whole game) across the five recurring personas:
  1. O&M Mobility Specialist
  2. Blind Child (age 8, VoiceOver user)
  3. Parent of a 5-year-old (Under-6 Calm Mode)
  4. Low-Vision / CVI Teen (CVI Focus + Sunlight High Contrast)
  5. Blind Adult Explorer (white cane + Explorer tone)
- If the user requested an iterative loop (e.g., reach 9.0 or above in all categories), fix every sub-9 finding, add regression tests, and re-run until every category meets the threshold.

### 6. Build, Tag & Release
- Run the build script (reuses unchanged 44 MB `docs/audio_*.json` packs automatically via `last_audio_sha` and syncs icons, `docs/`, `soundseekers-poc.html`, Downloads, and Google Drive):
  `python embed_audio.py --bump patch` (use `minor` for new features, `major` for breaking changes).
- Stage modified source, tests, `version.json`, and `docs/` files, commit, tag `vX.Y.Z`, and push using PowerShell-safe chaining:
  `git add ...; if ($LASTEXITCODE -eq 0) { git commit -m "vX.Y.Z: ..." }; if ($LASTEXITCODE -eq 0) { git tag vX.Y.Z }; if ($LASTEXITCODE -eq 0) { git push origin main --tags }`
- Present results in screen-reader-friendly plain text (no markdown tables, no decorative emojis, no screenshots or image links) with clickable `file:///` links to touched code files, live URL `https://kelipeli.github.io/hljodleit/`, and an honest `Not checked:` line.

## Common Mistakes
- **Comparing `SimElement` objects in `assert.equal`:** Causes Node to hang printing circular DOM diffs. Always compare `.id` strings or use `assert.ok(a === b)`.
- **Putting `.hidden` directly on a `<button>`:** Breaks Suite 6 accessible-name checks. Wrap conditional buttons in a hidden container `<div>` or `<span>`.
- **Using `&&` in Windows PowerShell 5.1:** Fails with a parser error. Always chain with `; if ($LASTEXITCODE -eq 0) { ... }`.
- **Leaving keyboard/desktop strings in I18N or manuals:** Always grep `index.html`, `README.md`, and `motion-lab.html` for `keyboard|lyklabor|tastatur|WASD|desktop|computer` after UI edits.
