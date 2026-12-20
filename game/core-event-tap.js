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
 *   - createEventTap(opts?) -> { subscribe, emit, subscriberCount, reset, dispose }
 */
(function (root) {
  'use strict';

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
     * Emit a post-commit observation event. Observer failures are isolated so
     * gameplay control flow is never interrupted by a listener.
     * @param {string} type
     * @param {any} payload
     * @param {number} [tsMs]
     */
    function emit(type, payload, tsMs) {
      if (disposed || !subscribers || subscribers.size === 0) return;
      const evt = {
        type: String(type || ''),
        payload: payload === undefined ? null : payload,
        tsMs: Number.isFinite(tsMs) ? tsMs : Date.now()
      };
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

  const api = { createEventTap };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.SoundSeekersModules = root.SoundSeekersModules || {};
    root.SoundSeekersModules.CoreEventTap = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));
