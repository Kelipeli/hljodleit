# Event and Interface Contracts

This document describes the module interfaces, lifecycle hooks, listener cleanup, and read-only event seam used across SoundSeekers 2.0.

## Controller Construction Contract

- Every extracted controller factory (`createXxxController(deps)`) requires a non-null `deps` object and throws synchronously if omitted.
- Modules created in Waves 3 through 5C expose flat top-level helper functions plus an ES6 `class XxxController` wrapped in a UMD shell (`module.exports` in Node.js, `window.SoundSeekersModules.<ModKey>` in browsers).
- Injected dependency objects use `_d` as the parameter name inside module helpers so local loop variables such as `d` cannot shadow injected references.
- Mutable getter/setter wires (`get_<name>` / `set_<name>`) always return the assigned value from `set_<name>(v)` so callers using sequence counters (such as `const mySeq = _d.set_gpsSessionSeq(...)`) receive the updated value.

## Lifecycle Contract (`reset()` / `dispose()`)

- Forty-one of fifty-four core modules expose `reset()` and/or `dispose()`.
- `game/ui-a11y.js` exports `createListenerRegistry()` with `on(target, type, listener, options)`, idempotent per-listener `off()`, `size()`, and `dispose()` / `reset()` calling `removeEventListener` symmetrically for every active listener.
- `game/ui-gameplay-bindings.js` (46 listeners) and `game/ui-settings-bindings.js` (159 listeners) route all DOM registrations through the shared `ListenerRegistry`.
- `engine/sensor-provider.js` tracks and detaches all motion/orientation listeners symmetrically.
- `engine/spatial-audio.js` `HeadShadowPanner.dispose()` disconnects `input`, `wetSend`, and `merger` nodes.
- `engine/voice-player.js` `dispose()` and `reset()` call `stopAll()` and clear `ttsCache`.
- `game/storage.js` `reset()` and `dispose()` clear `memCache` and `dirtyKeys` without wiping durable storage.
- `game/diagnostics.js` exposes `reset` and `dispose` as aliases of `clear()`.

## Read-Only Event Tap Seam (`game/core-event-tap.js`)

- Provides a zero-allocation fast path when no subscribers are attached.
- Subscribers receive event snapshots isolated by `try/catch` so a faulty observer cannot interrupt gameplay. Note: payloads are NOT currently deep-frozen or cloned, so observers must treat events as read-only by convention.
- Unsubscribe functions are idempotent, and `dispose()` detaches all subscribers.
- Status as of Wave 6D: `eventTap` is instantiated in `game/app.js` as a clean standalone scaffold with zero live `.emit()` or `.subscribe()` calls yet. Wiring a future Session Recorder will require adding read-only `.emit()` calls in core gameplay sites (such as `game/app.js`, `game/play-encounter.js`, and `game/play-portal.js`) without changing gameplay decisions.

## External Validator Contracts

- `whole-game-lab-8c1/contract-validator.js` verifies all runtime state properties, methods, return types, and preference keys referenced by automated simulation suites.
- `game/app.js` MUST retain `function loadPrefs(` referencing `p.<key>` directly so static preference-key extraction remains accurate.
- Development inspection API (`window.__SOUNDSEEKERS_DEV__`, implemented in `game/ops-dev-api.js`) is only mounted when `DEV_SIM_ENABLED` is true.
- Note on sensors: `engine/sensor-provider.js` is loaded and exported as a reusable Layer-2 abstraction, but the live runtime has not yet replaced direct `window` listener wiring in `game/play-sensors.js`, `game/play-modes.js`, and `game/ui-gameplay-bindings.js`.

## Privacy and Share-Link Contracts

- Bug reports conform strictly to allowlist schema `safe-v2` (constructed and re-sanitized in `game/ops-dev-bridge.js` and `game/ops-bug-reporter.js`). No GPS coordinates, street addresses, or free-text user notes ever leave the device.
- Share links v2 (codec in `engine/spatial-geometry.js`, UI orchestration in `game/ops-share-links.js`) export relative meter geometry only, while remaining backwards-compatible with legacy v1 payloads after bounds and self-intersection validation.
- Overpass/OSM queries enforce the public preset allowlist with `referrerPolicy: "no-referrer"` and `credentials: "omit"`.
