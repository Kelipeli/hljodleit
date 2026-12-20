# Gameplay Flow

This document traces the SoundSeekers 2.0 player journey from cold launch through complete multi-creature hunts and portal delivery.

## 1. Cold Launch and Onboarding (`game/flow-onboarding.js`, `game/app.js`)

- `game/app.js` initializes `storage` (with TDZ-safe `_diagSink`), `diagnostics`, `core-event-tap`, `state` (via `game/core-state-schema.js`), and all Layer-1 and Layer-2 controllers.
- `loadPrefs()` restores saved preferences with v2/v3 schema migrations and legacy personal-stride migration while keeping `p.<key>` references intact.
- First-time players land on the Welcome Card with focus on `#welcomeTitle`, exposing language (`is`/`en`/`da`), age profile (`under6`/`age6to12`/`adult`), Screen Reader Mode, and Ready without burying critical controls in collapsed options.
- Returning players move directly to Play with their previous indoor/outdoor configuration and saved calibration intact.

## 2. Tutorial (`game/flow-tutorial.js`)

- Optional 4-step guided tutorial teaches listening, turning toward spatial sound, approaching, catching, riddles, and portal delivery.
- Supports Repeat Instruction, Skip, Pause/Resume mid-timer, and separate indoor/outdoor flows.
- Skipping the tutorial preserves valid physical position and heading rather than zeroing them unexpectedly.

## 3. Starting a Hunt (`game/play-modes.js`, `game/play-spawn.js`)

- Players select Indoor, Outdoor GPS, or Simulation mode (dev only for sim helpers).
- Indoor mode validates room or radius calibration before starting; invalid calibration opens the accessible setup prompt instead of launching broken play.
- `game/play-spawn.js` places creatures strictly inside calibrated room/radius or active outdoor zone/park/linear boundaries while respecting safe spots, placement margins, and spread protocols.
- Live room resizing uses the same geometry validation rules as initial spawning and never lets capture radius override room walls.

## 4. Active Hunt Loop (`game/play-tick.js`)

- Implemented as a zero-allocation class-free frame pipeline (Challenger D, max own CC 21) running on a 65 ms periodic tick while active:
  - Evaluates indoor sensor watchdogs and GPS freshness/readiness gates.
  - Evaluates indoor and outdoor boundary safety warnings BEFORE target auto-announcements (including during audio recovery, completion screens, and Call Home).
  - Advances respawn and catch-speed timers when unpaused and not inside a modal, riddle, movement challenge, or full portal escort.
  - Steps creature wandering via `engine/audio-world.js` with explicit `isIndoor` mode isolation.
  - Updates `HeadShadowPanner` positions for creatures and the home-base anchor, handles tutorial auto-progression, and triggers throttled UI/radar rendering.

## 5. Encounters, Lures, and Rewards (`game/play-encounter.js`, `game/play-riddle.js`, `game/play-movement.js`)

- Players can greet/catch a creature when within capture range, or use manual Beckon lure (assisted rescues are flagged for accurate O&M reporting).
- Depending on level, difficulty (`DIFFICULTY_PROFILES` in `game/rules.js`), age profile, and toggles, catching may trigger a trilingual riddle or a calm-mode-safe movement challenge (turn or step recognition).
- Wrong riddle answers keep progress honest and scurry creatures only inside valid permitted areas.

## 6. Carrying and Portal Delivery (`game/play-portal.js`)

- When Home Portal is active, caught creatures enter `state.carriedCreatures` up to the configured carry capacity (1 indoor/tutorial/under6, up to 3 outdoor).
- Call Home guidance directs the player back to the portal using cardinal/relative cues relative to current heading.
- Delivering at the portal records homecomings separately from discoveries, awards bonus points, unlocks fairytale story chapters (`game/story-player.js`), releases `deferredPortalRespawn`, and intentionally preserves indoor player coordinates and room center rather than zeroing indoor drift.
- When Home Portal is disabled, rescues complete immediately without inflating `portalDelivered`.

## 7. Pause, Restart, Exit, and Recovery (`game/play-controls.js`)

- Pause freezes timers and suspends movement scoring while tracking unobserved motion during pause.
- Direct Restart while paused or interrupted still evaluates unresolved tracking interruptions instead of bypassing position confirmation.
- Exit Hunt cleanly stops active SFX/timers and returns focus safely to the primary play control.
- All 7 lifecycle events (`hunt_started`, `creature_caught`, `creature_escaped`, `portal_delivered`, `mode_changed`, `position_recovery`, `audio_recovery`) emit live through `game/core-event-tap.js`.
