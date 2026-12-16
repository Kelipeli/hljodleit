# Audit 11: Offline PWA Integrity, Resilient Storage, Privacy Diagnostics and Accessibility (WP5)

Baseline audited: GitHub v1.27.1 (commit af39dcf).
Implemented in: Local v1.27.8 (Work Package 5).

## Section 1: Prevent Fictitious GPS Recordings (Critical)
- Root cause: hasLiveGpsFixForRecording returned true whenever state.mode !== 'gps', and getCurrentEarthLatLon fell back to OSM_PRESETS.klambratun.
- Fix: Required state.mode === 'gps' plus trusted WP3 getGpsReadinessState({ forRecording: true }) and finite gpsLatestLatLon; added getCurrentEarthLatLon({ requireLiveFix: true }) returning null instead of fallback preset coordinates; guarded startCustomZoneRecording, markCustomZoneCorner, finalizeCustomZoneHome, moveCustomZoneHomeHere, startLinearRouteRecording, markLinearRoutePoint, and finishLinearRouteRecording while preserving existing drafts during temporary GPS loss.
- Files: game/app.js, game/i18n.js.

## Section 2: Resilient Storage Under Blocked or Full localStorage (Critical)
- Root cause: Failed localStorage.setItem writes left safeGet reading stale/empty storage, losing in-session discoveries, portal deliveries, story homecomings, and Chapter 1 unlocks.
- Fix: Added authoritative in-memory mirror (memCache), dirtyKeys retry queue, storage status tracking (durable, session_memory, unavailable), quota-only eviction of regenerable OSM cache (never player progress, settings, routes, or story), single session-only warning, and automatic recovery flush without duplicate rewards.
- Files: game/storage.js, game/app.js, game/i18n.js.

## Section 3 and 4: Service Worker App-Shell and Cached Audio Validation (Critical)
- Root cause: sw.js cached arbitrary HTTP 200 HTML responses (including captive portal login pages) as index.html, and returned cached binary audio packs without verifying manifest SHA-256 checksums; performCleanUpdateAndReset trusted any 200 response from manifest.json.
- Fix: Added isValidAppShellResponse checking status, redirects, content-type, and Hljodleit shell markers on install and navigation fetch (preserving last verified shell on failure); added per-SW-lifetime manifest SHA-256 verification on cached audio pack reads (detecting same-byte-length corruption, deleting corrupt entries, and repairing only the damaged pack or returning 503 — never serving corrupt bytes as 200 OK); hardened performCleanUpdateAndReset to validate both manifest.json and index.html markers before cleanup.
- Files: sw.js, game/app.js.

## Section 5, 10 and 11: Diagnostic Privacy Allowlist, Queue Reliability and Honest Feedback (Critical / High)
- Root cause: sanitizeBugReportPayload trusted any JSON object claiming schema safe-v2 without validating properties; buildTransmissibleDiagnostics read nonexistent state.permissions.geolocation and state.gpsHasFix; diag.getEvents() returned strings so eventCounts collapsed to generic "event"; inferReportCategory matched "voice" in "VoiceOver" as sound; queue silently evicted oldest report on 6th item and accepted HTML 200 acknowledgements.
- Fix: Reconstructed safe-v2 strictly from allowlisted fields and predefined event tags in both client (game/app.js, game/diagnostics.js) and Cloudflare Worker (cloudflare/bug-report-worker.js); added accessible 9-category selectors and clear privacy notices in both bug report forms; enforced non-evicting 5-report queue with accurate pending count, strict JSON { ok: true, id } acknowledgement check, and 400 dead-letter skip during flush.
- Files: game/app.js, game/diagnostics.js, cloudflare/bug-report-worker.js, index.html, game/i18n.js.

## Section 6, 7, 8, 9 and 12: Paused Challenges, Modal SR Routing, Focus Restoration, Headset Recording and A11y Cleanup (High / Medium)
- Fix: Added shared syncChallengePauseUI() updating Pause/Resume labels and disabling/re-enabling riddle and movement buttons on every pause transition; added #quickDrawerSrLive and #indoorRoomSrLive inside modal dialogs with exclusive single-region routing in announceSR() and #srLive isolation in syncModalIsolation(); restored focus to active paused challenges when returning from Settings and restored Indoor Quick Setup when cancelling Room Mapping; added narrowly scoped single-click headset exception for active outdoor recording inside Outdoor Quick Settings; localized #indoorRoomSizeGroup aria-label across is/en/da and set emoji-free aria-label on tabPlay, tabCollection, and tabSettings.
- Files: game/app.js, index.html, game/i18n.js.
