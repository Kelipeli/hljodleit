/**
 * @module game/core-event-tap
 * Read-only post-commit observation tap for SoundSeekers 2.0 (ADR-001).
 *
 * Emits non-blocking post-commit observation events for future optional consumers
 * (such as Session Recorder, diagnostics ring buffers, or DevSim spies) WITHOUT
 * routing gameplay control flow, audio unlock, or VoiceOver focus order through an
 * event bus. Zero-allocation fast path when no subscribers are registered.
 *
 * Exports:
 *   - EVENT_TYPES
 *   - freezeReadOnlyPayload(value) -> frozen value
 *   - createEventTap(opts?) -> { subscribe, emit, subscriberCount, reset, dispose }
 */
(function (root) {
  'use strict';

  const EVENT_TYPES = Object.freeze({
    HUNT_STARTED: 'hunt_started',
    CREATURE_CAUGHT: 'creature_caught',
    CREATURE_ESCAPED: 'creature_escaped',
    PORTAL_DELIVERED: 'portal_delivered',
    MODE_CHANGED: 'mode_changed',
    POSITION_RECOVERY: 'position_recovery',
    AUDIO_RECOVERY: 'audio_recovery'
  });

  function isPlainObjectOrArray(val) {
    if (Array.isArray(val)) return true;
    if (typeof val !== 'object' || val === null) return false;
    const proto = Object.getPrototypeOf(val);
    return proto === null || proto === Object.prototype || Object.getPrototypeOf(proto) === null;
  }

  /**
   * Recursively freeze plain objects and arrays so observers cannot mutate payload state.
   * Cycle-safe via WeakSet; skips non-plain objects, DOM nodes, Buffers, TypedArrays, etc.
   * @param {any} value
   * @returns {any}
   */
  function freezeReadOnlyPayload(value) {
    if (!isPlainObjectOrArray(value)) return value;
    const seen = new WeakSet();

    function walk(cur) {
      if (!isPlainObjectOrArray(cur) || seen.has(cur)) return;
      seen.add(cur);
      if (Array.isArray(cur)) {
        for (let i = 0; i < cur.length; i += 1) {
          walk(cur[i]);
        }
      } else {
        const keys = Object.keys(cur);
        for (let i = 0; i < keys.length; i += 1) {
          const desc = Object.getOwnPropertyDescriptor(cur, keys[i]);
          if (desc && Object.prototype.hasOwnProperty.call(desc, 'value')) {
            walk(desc.value);
          }
        }
      }
      if (!Object.isFrozen(cur)) {
        Object.freeze(cur);
      }
    }

    walk(value);
    return value;
  }

  /**
   * Create an isolated, zero-dependency read-only observation tap.
   * @param {{ onError?: (err: Error, type: string) => void }} [opts]
   */
  function createEventTap(opts) {
    const cfg = (opts && typeof opts === 'object') ? opts : {};
    const onError = typeof cfg.onError === 'function' ? cfg.onError : null;
    /** @type {Set<(event: { type: string, payload: any, tsMs: number }) => void> | null} */
    let subscribers = null;
    let disposed = false;

    /**
     * Subscribe to post-commit read-only observation events.
     * @param {(event: { type: string, payload: any, tsMs: number }) => void} handler
     * @returns {() => void} unsubscribe callback
     */
    function subscribe(handler) {
      if (disposed || typeof handler !== 'function') return function noop() {};
      if (!subscribers) subscribers = new Set();
      subscribers.add(handler);
      return function unsubscribe() {
        if (!subscribers) return;
        subscribers.delete(handler);
        if (subscribers.size === 0) subscribers = null;
      };
    }

    /**
     * Emit a post-commit observation event. Zero-allocation fast path when no
     * subscribers are registered. When subscribers are active, freezes both the
     * event envelope and plain-object/array payload so observers cannot mutate it.
     * Observer failures are isolated so gameplay control flow is never interrupted.
     * @param {string} type
     * @param {any} payload
     * @param {number} [tsMs]
     */
    function emit(type, payload, tsMs) {
      if (disposed || !subscribers || subscribers.size === 0) return;
      const evt = Object.freeze({
        type: String(type || ''),
        payload: payload === undefined ? null : freezeReadOnlyPayload(payload),
        tsMs: Number.isFinite(tsMs) ? tsMs : Date.now()
      });
      for (const fn of subscribers) {
        try {
          fn(evt);
        } catch (err) {
          if (onError) {
            try { onError(err, evt.type); } catch (_) { void _; /* expected optional API / best-effort teardown */ }
          }
        }
      }
    }

    function subscriberCount() {
      return subscribers ? subscribers.size : 0;
    }

    function reset() {
      if (subscribers) {
        subscribers.clear();
        subscribers = null;
      }
    }

    function dispose() {
      disposed = true;
      reset();
    }

    return {
      subscribe,
      emit,
      subscriberCount,
      reset,
      dispose
    };
  }

  const api = {
    EVENT_TYPES,
    freezeReadOnlyPayload,
    createEventTap
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.CoreEventTap = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));
