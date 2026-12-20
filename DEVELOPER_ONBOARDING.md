# Developer Onboarding

This guide gets a new contributor running SoundSeekers 2.0 tests and understanding where changes belong within ten minutes.

## Prerequisites

- Node.js 20 or newer (verified on Node.js 24.19.0) for the JavaScript test suite, syntax checks, and architecture tools.
- Python 3.11 or newer for the audio catalog, creature catalog, and `embed_audio.py` checks. Always pass `-X utf8=0` on Windows when running Python tests to match repository verification standards.
- No `npm install`, bundler, or external runtime dependency is required.

## First Commands to Run

- Run the full JavaScript test suite (uses a concurrency limit of 2 to keep DOM-harness tests deterministic): `node --test --test-concurrency=2 tests/*.test.js`.
- Run the Python unit tests: `python -X utf8=0 -m unittest discover -s tests -p "test_*.py"`.
- Validate the audio catalog: `python -X utf8=0 scripts/validate_audio_catalog.py`.
- Validate the creature catalog: `python -X utf8=0 scripts/validate_creatures.py`.
- Check syntax of a single module: `node --check game/<module>.js`.
- Review the proposed (inactive) GitHub Actions workflow template at `quality/ci/github-actions-ci.proposed.yml` (kept under `quality/ci/` rather than `.github/workflows/`).

## Where to Look First

- System overview and layering: read `ARCHITECTURE.md` and `MODULE_INDEX.md`.
- State keys, 15 ownership domains, and persistence: read `STATE_OWNERSHIP.md`.
- Event tap, narrow ports, sensor provider, and lifecycle contracts: read `EVENT_AND_INTERFACE_CONTRACTS.md`.
- Speech, VoiceOver/TalkBack focus, and Web Audio: read `AUDIO_LIFECYCLE.md`.
- Indoor PDR, outdoor GPS, and tracking confidence: read `SENSOR_LIFECYCLE.md`.
- Gameplay loop from launch to portal delivery: read `GAMEPLAY_FLOW.md`.
- Adding content: read `ADDING_A_CREATURE.md` or `ADDING_AN_ADVENTURE.md`.
- Known debt, frozen caps, licensing/provenance gaps, and rejected prototypes: read `TECHNICAL_DEBT.md`.

## Key Repository Rules

- Never modify `docs/` unless you are explicitly executing a release publish step; `docs/` holds the live GitHub Pages deployment.
- Never regenerate audio files or call paid APIs during routine code changes.
- Preserve complete trilingual parity across Icelandic (`is`), English (`en`), and Danish (`da`). Run `node --test tests/game_content.test.js` after touching any UI text or `t().<key>` reference.
- Keep all interaction phone-first and zero-keyboard. Do not add desktop-only shortcuts or rely on mouse hover.
- Keep `function loadPrefs(` inside `game/app.js` referencing `p.<key>` directly so external contract validators continue to extract every persisted preference key.
- When extracting or editing controller modules, use `_d` as the injected deps parameter so single-letter loop variables such as `d` cannot shadow it, and return the assigned value from any `set_*` setter.
- Never alter movement, GPS filtering, or wandering mathematics inside `engine/audio-world.js`, `engine/gps-navigator.js`, `engine/pdr-motion.js`, `engine/spatial-geometry.js`, or `engine/tracking-confidence.js` during unrelated refactors.

## Safe Local Workflow

- Create a feature branch before editing.
- Make small changes, add or update a direct Node unit test in `tests/`, and run `node --test tests/<relevant>.test.js` while iterating.
- Before committing, run the full JavaScript suite, Python suite, and both catalog validators.
- Leave untracked preview HTML files untouched unless explicitly requested.
