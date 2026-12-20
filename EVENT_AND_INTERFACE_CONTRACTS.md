# Event and Interface Contracts

This document describes the module interfaces, lifecycle hooks, listener cleanup, sensor provider contract, and live read-only event seam used across SoundSeekers 2.0.

## Controller Construction Contract

- Every extracted controller factory (`createXxxController(deps)`) requires a non-null `deps` object and throws synchronously if omitted.
- Controllers expose flat helper functions plus a UMD shell (`module.exports` in Node.js, `window.SoundSeekersModules.<ModKey>` in browsers).
- Injected dependency objects use `_d` as the parameter name inside module helpers so local loop variables such as `d` cannot shadow injected references.
- Mutable getter/setter wires (`get_<name>` / `set_<name>`) always return the assigned value from `set_<name>(v)` so callers using sequence counters (such as `const mySeq = _d.set_gpsSessionSeq(...)`) receive the updated value.
- Narrow UI ports: `game/ui-language.js`, `game/ui-hud.js`, and `game/ui-settings-bindings.js` receive narrow `dom` and `a11y` ports rather than flat bags of hundreds of element refs (total supplied props reduced from 2,228 to 1,941 with 0 unused).

## Lifecycle Contract (`reset()` / `dispose()`)

- Forty-three of fifty-four core modules expose `dispose()` (36 non-trivial teardown implementations and 7 noop pure-delegation forwarders).
- `game/ui-a11y.js` exports `createListenerRegistry()` with `on(target, type, listener, options)`, idempotent per-listener `off()`, `size()`, and `dispose()` / `reset()` calling `removeEventListener` symmetrically for every active listener.
- Each UI/component controller owns its own isolated `ListenerRegistry` instance so disposing one controller never detaches another controller's listeners.
- `game/ui-gameplay-bindings.js`, `game/ui-settings-bindings.js`, `game/ui-hud.js`, `game/learn-audio-practice.js`, `game/learn-hub-controller.js`, `game/story-player.js`, `game/ops-bug-reporter.js`, `game/play-riddle.js`, `game/play-custom-zone.js`, `game/play-linear-route.js`, and `game/app.js` (`appListenerRegistry`) route event listeners symmetrically through registries (247 `_reg.on(...)` call sites; 0 raw `addEventListener` sites in `game/app.js`).
- `dispose()` idempotency was verified in the isolated-process Phase 6 stress suite: 11 of 11 tested modules passed double-dispose with 0 leaked listeners (up from 2 of 11 on incumbent `3c2470f`).
- `engine/sensor-provider.js` tracks and detaches all motion/orientation listeners symmetrically.
- `engine/spatial-audio.js` `HeadShadowPanner.dispose()` disconnects `input`, `wetSend`, and `merger` nodes.
- `engine/voice-player.js` `dispose()` and `reset()` call `stopAll()` and clear `ttsCache`.
- `game/storage.js` `reset()` and `dispose()` clear `memCache` and `dirtyKeys` without wiping durable storage.
- `game/diagnostics.js` exposes `reset` and `dispose` as aliases of `clear()`.

## Read-Only Event Tap Seam (`game/core-event-tap.js`)

- Provides a zero-allocation fast path when no subscribers are attached (`subscriberCount() === 0`).
- Exports canonical `EVENT_TYPES`: `hunt_started`, `creature_caught`, `creature_escaped`, `portal_delivered`, `mode_changed`, `position_recovery`, and `audio_recovery`.
- `game/app.js` emits all 7 lifecycle events live via `emitLifecycleEvent()`, and exposes read-only subscription via `window.__SOUNDSEEKERS_DEV__.subscribeEvents` (available only when `DEV_SIM_ENABLED` is true).
- When at least one subscriber is attached, `freezeReadOnlyPayload()` recursively freezes the event envelope and nested plain objects/arrays (cycle-safe via `WeakSet`, cross-realm-safe via `Object.getPrototypeOf(proto) === null`, fixed in Wave E3 so Node `vm.runInNewContext()` payloads stay frozen just like same-realm objects). Non-plain objects such as DOM nodes, `Date`, Buffers, and TypedArrays are skipped without invoking getters.
- Subscriber exceptions are isolated by `try/catch` and routed to an optional `onError` callback so a faulty observer cannot interrupt gameplay.
- Unsubscribe functions are idempotent, and `dispose()` detaches all subscribers.

## Sensor Provider Interface (`engine/sensor-provider.js`)

- Live-wired through `game/play-sensors.js` (4+ live uses) for symmetric attachment and detachment of `deviceorientationabsolute`, `deviceorientation`, and `devicemotion`.
- When a caller injects a custom `deps.sensorProvider` into `PlaySensorsController`, ownership remains with the caller (`PlaySensorsController.dispose()` detaches its own listener registrations without disposing a caller-injected provider).

## External Validator Contracts

- `whole-game-lab-8c1/contract-validator.js` verifies all runtime state properties, methods, return types, and preference keys referenced by automated simulation suites (0 violations across 12 files).
- `game/app.js` MUST retain `function loadPrefs(` referencing `p.<key>` directly so static preference-key extraction remains accurate.
- Development inspection API (`window.__SOUNDSEEKERS_DEV__`, implemented in `game/ops-dev-api.js`) is only mounted when `DEV_SIM_ENABLED` is true.

## Privacy and Share-Link Contracts

- Bug reports conform strictly to allowlist schema `safe-v2` (constructed and re-sanitized in `game/ops-dev-bridge.js` and `game/ops-bug-reporter.js`). No GPS coordinates, street addresses, or free-text user notes ever leave the device.
- Share links v2 (codec in `engine/spatial-geometry.js`, UI orchestration in `game/ops-share-links.js`) export relative meter geometry only, while remaining backwards-compatible with legacy v1 payloads after bounds and self-intersection validation.
- Overpass/OSM queries enforce the public preset allowlist with `referrerPolicy: "no-referrer"` and `credentials: "omit"`.
