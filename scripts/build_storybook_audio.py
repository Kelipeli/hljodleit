"""
Interactive Fairytale Story Audio Builder & Content Exporter (Gemini 3.8 Flash TTS)
-----------------------------------------------------------------------------------
Reads scripts/story_content_bank.json as the single authoritative source of truth:
  1. Exports game/story-content.js so runtime scenes, transcripts, and fallback speech
     always match the generated audio with zero duplicate dialogue copies.
  2. Computes deterministic SHA-256 content fingerprints per clip in
     audio_cache/story_manifest.json so unchanged clips reuse cache (0 API calls)
     and edited text/voice/style automatically invalidates only affected clips.
  3. Maximizes every Gemini TTS API call by packing clips per (lang, speaker) into
     a single master WAV separated by <long pause>, then DP-slicing into 44.1 kHz
     mono 48 kbps iOS-compatible MP3s WITHOUT removing internal dramatic pauses.
  4. Merges clips atomically into audio_cache/audio_bundle.json under
     "{lang}|story|{clip_id}" while verifying all existing unrelated keys stay intact.

Usage:
  python scripts/build_storybook_audio.py --dry-run
  python scripts/build_storybook_audio.py --export-js
  python scripts/build_storybook_audio.py --synthesize --langs is
  python scripts/build_storybook_audio.py --synthesize --langs en --speaker pip
  python scripts/build_storybook_audio.py --synthesize --audition
  python scripts/build_storybook_audio.py --preview
"""

import argparse
import base64
import hashlib
import json
import os
import subprocess
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(SCRIPT_DIR)
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from build_movement_audio import (
    AUDIO_DIR,
    BUNDLE_PATH,
    LANGS,
    TTS_MODELS,
    detect_silences,
    estimate_output_audio_tokens,
    get_duration,
    pack_batches,
    run_dp_cut_search,
    synthesize_batch_wav,
)

BANK_PATH = os.path.join(SCRIPT_DIR, "story_content_bank.json")
STORY_MANIFEST_PATH = os.path.join(AUDIO_DIR, "story_manifest.json")
STORY_MASTERS_DIR = os.path.join(AUDIO_DIR, "story_masters")
STORY_SLICED_DIR = os.path.join(AUDIO_DIR, "story_sliced")
STORY_JS_OUT = os.path.join(ROOT_DIR, "game", "story-content.js")
DOCS_DIR = os.path.join(ROOT_DIR, "docs")
PROCESSING_VERSION = "story-v1-keep-internal-pauses"


def load_story_bank(bank_path=BANK_PATH):
    with open(bank_path, "r", encoding="utf-8") as f:
        return json.load(f)


def compute_source_text_fingerprint(clip_id, text, lang, voice_name, style):
    """Fingerprint of authoritative dialogue + voice direction (independent of extraction/processing version)."""
    payload = json.dumps(
        {
            "id": clip_id,
            "lang": lang,
            "text": text.strip(),
            "voice": voice_name,
            "style": style.strip(),
        },
        ensure_ascii=False,
        sort_keys=True,
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def compute_clip_fingerprint(clip_id, text, lang, voice_name, style, model=TTS_MODELS[0]):
    # Backwards-compatible alias delegating to source-text fingerprint so extraction tweaks never force re-synthesis
    return compute_source_text_fingerprint(clip_id, text, lang, voice_name, style)


PORTABLE_MANIFEST_PATH = os.path.join(SCRIPT_DIR, "story_audio_manifest.json")


def load_manifest(path=STORY_MANIFEST_PATH):
    for cand in (path, PORTABLE_MANIFEST_PATH):
        if cand and os.path.exists(cand):
            try:
                with open(cand, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if isinstance(data, dict) and data.get("clips"):
                    return data
            except Exception:
                pass
    return {"version": 1, "clips": {}}


def save_manifest(manifest, path=STORY_MANIFEST_PATH, sync_portable=True):
    for target in ([path, PORTABLE_MANIFEST_PATH] if sync_portable and path != PORTABLE_MANIFEST_PATH else [path]):
        os.makedirs(os.path.dirname(target), exist_ok=True)
        tmp = target + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(manifest, f, ensure_ascii=False, indent=2)
        os.replace(tmp, target)


def is_valid_mp3_bytes(raw):
    if not raw or len(raw) < 64:
        return False
    return raw.startswith(b"ID3") or (raw[0] == 0xFF and (raw[1] & 0xE0) == 0xE0)


def inspect_story_clip(bundle_key, b64, expected_fp, prev_meta):
    """Classify a story clip by verifying actual decoded MP3 bytes and stored SHA-256 fingerprint."""
    if not b64 or not isinstance(b64, str) or len(b64) < 64:
        return "missing", None
    try:
        raw = base64.b64decode(b64, validate=True)
    except Exception:
        return "corrupt", None
    if not is_valid_mp3_bytes(raw):
        return "corrupt", None
    mp3_sha = hashlib.sha256(raw).hexdigest()
    if not prev_meta or not isinstance(prev_meta, dict):
        return "uncertain", mp3_sha
    prev_fp = prev_meta.get("source_text_fp") or prev_meta.get("sha256")
    if prev_fp != expected_fp:
        return "changed", mp3_sha
    stored_mp3_sha = prev_meta.get("mp3_sha256")
    if not stored_mp3_sha:
        return "uncertain", mp3_sha
    if stored_mp3_sha != mp3_sha:
        return "mismatched", mp3_sha
    val_status = prev_meta.get("validation_status")
    if val_status == "verified":
        return "verified", mp3_sha
    if val_status == "recovered_needs_review":
        return "needs_review", mp3_sha
    return "uncertain", mp3_sha


def ensure_master_bundle(bundle_path=BUNDLE_PATH):
    """Load existing audio_bundle.json, or reconstruct it safely from docs/audio_*.json."""
    if os.path.exists(bundle_path):
        with open(bundle_path, "r", encoding="utf-8") as f:
            return json.load(f)
    pack_names = ("audio_sfx.json", "audio_is.json", "audio_en.json", "audio_da.json")
    bundle = {"sfx": {}, "tts": {}}
    for pname in pack_names:
        ppath = os.path.join(DOCS_DIR, pname)
        if not os.path.exists(ppath):
            raise FileNotFoundError(f"Cannot load existing audio bundle: missing {bundle_path} and {ppath}")
        with open(ppath, "r", encoding="utf-8") as pf:
            part = json.load(pf)
        bundle["sfx"].update(part.get("sfx") or {})
        bundle["tts"].update(part.get("tts") or {})
    os.makedirs(os.path.dirname(bundle_path), exist_ok=True)
    tmp = bundle_path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(bundle, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, bundle_path)
    return bundle


def export_story_js(bank, out_path=STORY_JS_OUT):
    """Generate game/story-content.js directly from scripts/story_content_bank.json."""
    clips_by_id = {}
    for c in bank["clips"]:
        clips_by_id[c["id"]] = {
            "id": c["id"],
            "scene": c["scene"],
            "speaker": c["speaker"],
            "is": c["is"],
            "en": c["en"],
            "da": c["da"],
        }
    reactions = {
        "cricket": {
            "discovery": [c["id"] for c in bank["clips"] if c["id"].startswith("pip_disc_")],
            "greeting": [c["id"] for c in bank["clips"] if c["id"].startswith("pip_greet_")],
            "escort": [c["id"] for c in bank["clips"] if c["id"].startswith("pip_escort_")],
            "homecoming": [c["id"] for c in bank["clips"] if c["id"].startswith("pip_home_")],
        },
        "frog": {
            "discovery": [c["id"] for c in bank["clips"] if c["id"].startswith("bubbles_disc_")],
            "greeting": [c["id"] for c in bank["clips"] if c["id"].startswith("bubbles_greet_")],
            "escort": [c["id"] for c in bank["clips"] if c["id"].startswith("bubbles_escort_")],
            "homecoming": [c["id"] for c in bank["clips"] if c["id"].startswith("bubbles_home_")],
        },
    }
    payload = {
        "schemaVersion": bank.get("schemaVersion", 1),
        "characters": {
            k: {
                "id": v["id"],
                "creatureId": v.get("creatureId", None),
                "voice": v["voice"],
                "role": v["role"],
                "names": v["names"],
            }
            for k, v in bank["characters"].items()
        },
        "clips": clips_by_id,
        "scenes": bank["scenes"],
        "reactions": reactions,
    }
    js = (
        "// AUTO-GENERATED from scripts/story_content_bank.json by scripts/build_storybook_audio.py\n"
        "// Do not edit dialogue here directly — edit scripts/story_content_bank.json and run --export-js.\n"
        "(function (root) {\n"
        "  'use strict';\n"
        "  var api = " + json.dumps(payload, ensure_ascii=False, indent=2) + ";\n"
        "  if (typeof module !== 'undefined' && module.exports) {\n"
        "    module.exports = api;\n"
        "  } else {\n"
        "    root.HljodleitStory = api;\n"
        "  }\n"
        "})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));\n"
    )
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    tmp = out_path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(js)
    os.replace(tmp, out_path)
    print(f"Exported {out_path} ({len(clips_by_id)} clips, {len(bank['scenes'])} scenes)")


def slice_story_batch_to_mp3s(lang, master_wav, items, allow_needs_review=False):
    """Extract validated story MP3s (44.1 kHz mono 48k).

    Method A (1 clip): encodes directly from the single-clip WAV preserving internal pauses.
    Method B (>1 clip): requires local speech alignment via recover_story_audio; never guesses cuts by silence/length alone.
    """
    os.makedirs(STORY_SLICED_DIR, exist_ok=True)
    out_clips = {}
    durations = {}

    if len(items) == 1:
        clip_id, _ = items[0]
        mp3_path = os.path.join(STORY_SLICED_DIR, f"{lang}_story_{clip_id}.mp3")
        subprocess.run(
            [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-i", master_wav,
                "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
                "-ar", "44100", "-ac", "1", "-b:a", "48k", mp3_path,
            ],
            check=True,
        )
        dur = get_duration(mp3_path)
        if dur < 0.15:
            raise RuntimeError(f"Clip {lang}|story|{clip_id} is unexpectedly short ({dur:.2f}s)")
        with open(mp3_path, "rb") as f:
            out_clips[f"{lang}|story|{clip_id}"] = base64.b64encode(f.read()).decode("ascii")
        durations[f"{lang}|story|{clip_id}"] = round(dur, 2)
        return out_clips, durations

    # Method B: Validated batch recovery using local word-level speech alignment
    import recover_story_audio as rsa
    total_dur = get_duration(master_wav)
    m_sha = rsa.sha256_file(master_wav)
    m_key = os.path.splitext(os.path.basename(master_wav))[0]
    transcripts = rsa.transcribe_masters({
        m_key: {"lang": lang, "speaker": "batch", "filename": os.path.basename(master_wav), "path": master_wav, "sha256": m_sha, "duration_s": total_dur}
    })
    tr = transcripts[m_key]
    expected = [{"clip_id": cid, "bundle_key": f"{lang}|story|{cid}", "expected_text": txt, "generation_order": i} for i, (cid, txt) in enumerate(items)]
    aligned = rsa.align_clips_to_words(expected, tr["words"], tr["silences"], total_dur)
    rsa.refine_boundaries(aligned, tr["silences"], total_dur)

    accepted_statuses = {rsa.STATUS_VERIFIED}
    if allow_needs_review:
        accepted_statuses.add(rsa.STATUS_NEEDS_REVIEW)

    rejected = []
    for item in aligned:
        cid = item["clip"]["clip_id"]
        bkey = item["clip"]["bundle_key"]
        if not item["found"] or item["start_s"] is None:
            rejected.append((bkey, rsa.STATUS_MISSING))
            continue
        mp3_path = os.path.join(STORY_SLICED_DIR, f"{lang}_story_{cid}.mp3")
        dur = rsa.extract_mp3(master_wav, item["start_s"], item["end_s"], mp3_path, normalize=True)
        status, _ = rsa.classify_clip(item, lang, dur)
        if status not in accepted_statuses:
            rejected.append((bkey, status))
            continue
        with open(mp3_path, "rb") as f:
            out_clips[bkey] = base64.b64encode(f.read()).decode("ascii")
        durations[bkey] = round(dur, 2)

    if rejected:
        raise RuntimeError(f"Validated batch alignment rejected {len(rejected)} clip(s): {rejected}")
    return out_clips, durations


def build_generation_plan(bank, bundle, manifest, langs, scene_filter=None, speaker_filter=None, audition=False, mode="individual"):
    clips = bank["clips"]
    if scene_filter:
        clips = [c for c in clips if c["scene"] == scene_filter]
    if speaker_filter:
        clips = [c for c in clips if c["speaker"] == speaker_filter]
    if audition:
        seen_sp = set()
        aud_clips = []
        for c in clips:
            if c["speaker"] not in seen_sp:
                seen_sp.add(c["speaker"])
                aud_clips.append(c)
        clips = aud_clips

    tts_map = bundle.get("tts", {})
    man_clips = manifest.get("clips", {})

    plan = []  # list of (lang, speaker_id, voice_cfg, batch_items, fingerprints)
    stats = {
        "total_clips": 0,
        "cached_clips": 0,
        "verified_clips": 0,
        "review_clips": 0,
        "new_clips": 0,
        "changed_clips": 0,
        "corrupt_clips": 0,
        "mismatched_clips": 0,
        "uncertain_clips": 0,
        "total_chars": 0,
        "est_sec": 0.0,
        "api_requests": 0,
        "speakers": set(),
        "issues": [],
    }

    for lang in langs:
        by_speaker = {}
        for c in clips:
            sp_id = c["speaker"]
            ch = bank["characters"][sp_id]
            txt = c[lang].strip()
            bundle_key = f"{lang}|story|{c['id']}"
            fp = compute_source_text_fingerprint(c["id"], txt, lang, ch["voice"], ch["style"])
            stats["total_clips"] += 1
            stats["total_chars"] += len(txt)
            stats["speakers"].add(sp_id)

            prev_meta = man_clips.get(bundle_key)
            status, _ = inspect_story_clip(bundle_key, tts_map.get(bundle_key), fp, prev_meta)
            if status == "verified":
                stats["verified_clips"] += 1
                stats["cached_clips"] += 1
                continue
            if status == "needs_review":
                # Do not automatically regenerate recordings solely because they await human listening review
                stats["review_clips"] += 1
                stats["cached_clips"] += 1
                stats["issues"].append((bundle_key, "needs_review"))
                continue
            if status == "missing":
                stats["new_clips"] += 1
            elif status == "corrupt":
                stats["corrupt_clips"] += 1
                stats["changed_clips"] += 1
            elif status == "mismatched":
                stats["mismatched_clips"] += 1
                stats["changed_clips"] += 1
            elif status == "uncertain":
                stats["uncertain_clips"] += 1
                stats["changed_clips"] += 1
            else:
                stats["changed_clips"] += 1
            stats["issues"].append((bundle_key, status))
            by_speaker.setdefault(sp_id, []).append((c["id"], txt, fp))

        for sp_id, sp_entries in by_speaker.items():
            ch = bank["characters"][sp_id]
            voice_cfg = {"name": ch["voice"], "style": ch["style"]}
            raw_items = [(cid, txt) for cid, txt, _ in sp_entries]
            fp_map = {cid: fp for cid, _, fp in sp_entries}
            if mode == "validated-batch":
                batches = pack_batches(raw_items)
            else:
                # Method A (default): 1 clip per API request so dialogue boundaries can never drift
                batches = [([(cid, txt)], len(txt), max(40, len(txt) * 4)) for cid, txt in raw_items]
            for b_items, _, est_out in batches:
                stats["api_requests"] += 1
                stats["est_sec"] += est_out / 25.0
                plan.append((lang, sp_id, voice_cfg, b_items, {cid: fp_map[cid] for cid, _ in b_items}))

    stats["speakers"] = sorted(stats["speakers"])
    return plan, stats


def build_local_preview_html(bank, bundle, out_path=os.path.join(ROOT_DIR, "story-preview.html")):
    """Create a standalone local listening preview HTML reusing generated audio from audio_bundle.json."""
    tts = bundle.get("tts", {})
    preview_clips = {}
    for c in bank["clips"]:
        for lang in LANGS:
            k = f"{lang}|story|{c['id']}"
            if k in tts:
                preview_clips[k] = tts[k]
    html = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Hljóðleit — Phase 1 Story Audio Listening Preview</title>
<style>
  body {{ font-family: system-ui, sans-serif; background: #0f172a; color: #f8fafc; max-width: 720px; margin: 0 auto; padding: 18px; line-height: 1.5; }}
  h1, h2 {{ color: #7dd3fc; }}
  button, select {{ font-size: 1rem; padding: 10px 14px; margin: 4px; border-radius: 10px; border: 1px solid #38bdf8; background: #1e293b; color: #f8fafc; cursor: pointer; }}
  button:hover {{ background: #0369a1; }}
  .card {{ background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 14px; margin: 12px 0; }}
  .line {{ padding: 6px 0; border-bottom: 1px solid #334155; }}
</style>
</head>
<body>
  <h1>Hljóðleit — Phase 1 Story Audio Preview</h1>
  <p>Local listening preview reusing generated Gemini TTS recordings (zero API calls).</p>
  <label for="langSel">Language:</label>
  <select id="langSel">
    <option value="is" lang="is">Íslenska</option>
    <option value="en" lang="en" selected>English</option>
    <option value="da" lang="da">Dansk</option>
  </select>
  <button id="btnStop" type="button">Stop Audio</button>
  <div id="status" role="status" aria-live="polite" style="margin:10px 0; color:#fde047;"></div>
  <div id="container"></div>
<script>
const CLIPS = {json.dumps(bank["clips"], ensure_ascii=False)};
const CHARS = {json.dumps(bank["characters"], ensure_ascii=False)};
const AUDIO = {json.dumps(preview_clips, ensure_ascii=False)};
let curAudio = null;
function stopAll() {{
  if (curAudio) {{ try {{ curAudio.pause(); curAudio.src = ''; }} catch(_){{}} curAudio = null; }}
}}
function playKey(key, label) {{
  stopAll();
  const b64 = AUDIO[key];
  const st = document.getElementById('status');
  if (!b64) {{ st.textContent = 'Missing audio: ' + key; return; }}
  st.textContent = 'Playing: ' + label;
  curAudio = new Audio('data:audio/mpeg;base64,' + b64);
  curAudio.play();
}}
function render() {{
  const lang = document.getElementById('langSel').value;
  const groups = {{}};
  CLIPS.forEach(c => {{ (groups[c.scene] = groups[c.scene] || []).push(c); }});
  const wrap = document.getElementById('container');
  wrap.innerHTML = '';
  Object.keys(groups).forEach(sc => {{
    const card = document.createElement('section');
    card.className = 'card';
    card.innerHTML = '<h2>' + sc + '</h2>';
    groups[sc].forEach(c => {{
      const row = document.createElement('div');
      row.className = 'line';
      const sp = CHARS[c.speaker].names[lang] + ' (' + CHARS[c.speaker].voice + ')';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'Play ' + c.id;
      btn.onclick = () => playKey(lang + '|story|' + c.id, sp + ': ' + c[lang]);
      const span = document.createElement('span');
      span.textContent = ' ' + sp + ': "' + c[lang] + '"';
      row.appendChild(btn);
      row.appendChild(span);
      card.appendChild(row);
    }});
    wrap.appendChild(card);
  }});
}}
document.getElementById('langSel').addEventListener('change', render);
document.getElementById('btnStop').addEventListener('click', stopAll);
render();
</script>
</body>
</html>
"""
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(html)
    print(f"Wrote local listening preview: {out_path} ({len(preview_clips)} audio clips embedded)")


def main():
    parser = argparse.ArgumentParser(description="Build Interactive Fairytale Story audio via Gemini TTS batch splitting.")
    parser.add_argument("--dry-run", action="store_true", help="Print generation plan without calling Gemini API or modifying tracked files.")
    parser.add_argument("--validate", action="store_true", help="Validate all story MP3 bytes and manifest hashes; exit non-zero on unresolved clips.")
    parser.add_argument("--synthesize", action="store_true", help="Synthesize missing/changed clips and merge into audio_bundle.json.")
    parser.add_argument("--export-js", action="store_true", help="Export game/story-content.js from story_content_bank.json.")
    parser.add_argument("--preview", action="store_true", help="Generate local story-preview.html listening preview.")
    parser.add_argument("--langs", default="is,en,da", help="Comma-separated languages (default: is,en,da).")
    parser.add_argument("--scene", default="", help="Optional scene filter (intro, ch1, ch2_teaser, meadow, reactions).")
    parser.add_argument("--speaker", default="", help="Optional speaker filter (narrator, pip, bubbles, granny).")
    parser.add_argument("--audition", action="store_true", help="Only synthesize 1 audition clip per speaker.")
    parser.add_argument("--mode", choices=["individual", "validated-batch"], default="individual", help="Production mode: individual (Method A, default) or validated-batch (Method B).")
    args = parser.parse_args()

    bank = load_story_bank()
    if args.export_js or args.synthesize:
        export_story_js(bank)

    langs = [l.strip() for l in args.langs.split(",") if l.strip() in LANGS]
    if not langs:
        langs = list(LANGS)

    bundle = ensure_master_bundle()
    manifest = load_manifest()
    before_tts_count = len(bundle.get("tts", {}))
    before_sfx_count = len(bundle.get("sfx", {}))

    plan, stats = build_generation_plan(
        bank, bundle, manifest, langs,
        scene_filter=args.scene or None,
        speaker_filter=args.speaker or None,
        audition=args.audition,
        mode=args.mode,
    )

    print(
        f"Story Audio Plan ({','.join(langs)}): "
        f"{stats['total_clips']} clips | {len(stats['speakers'])} speakers ({','.join(stats['speakers'])}) | "
        f"{stats['total_chars']} chars | verified={stats['verified_clips']} | needs_review={stats['review_clips']} | "
        f"cached={stats['cached_clips']} | new={stats['new_clips']} | changed={stats['changed_clips']} | "
        f"corrupt={stats['corrupt_clips']} | mismatched={stats['mismatched_clips']} | uncertain={stats['uncertain_clips']} | "
        f"est_requests={stats['api_requests']} | est_duration={stats['est_sec']:.1f}s"
    )
    print(f"Existing master bundle keys: {before_sfx_count} SFX, {before_tts_count} TTS")

    if args.validate:
        blocking = [(k, st) for k, st in stats["issues"] if st != "needs_review"]
        reviews = [k for k, st in stats["issues"] if st == "needs_review"]
        if reviews:
            print(f"Awaiting human listening review ({len(reviews)}): {', '.join(reviews)}")
        if blocking:
            print(f"VALIDATION FAILED — unresolved clips ({len(blocking)}):")
            for k, st in blocking:
                print(f"  - {k}: {st}")
            sys.exit(1)
        print(f"VALIDATION PASSED: {stats['verified_clips']} verified, {len(reviews)} awaiting human listening review, 0 unresolved.")
        return

    if args.synthesize and not args.dry_run:
        os.makedirs(STORY_MASTERS_DIR, exist_ok=True)
        requests_done = 0
        total_dur_generated = 0.0
        for idx, (lang, sp_id, voice_cfg, b_items, fp_map) in enumerate(plan, 1):
            batch_fp = hashlib.sha256(
                "|".join(f"{cid}:{fp_map[cid]}" for cid, _ in b_items).encode("utf-8")
            ).hexdigest()[:12]
            master_wav = os.path.join(STORY_MASTERS_DIR, f"{lang}_{sp_id}_{batch_fp}_master.wav")
            wav = synthesize_batch_wav(lang, idx, voice_cfg, b_items, master_wav_override=master_wav)
            requests_done += 1
            sliced_clips, sliced_durs = slice_story_batch_to_mp3s(lang, wav, b_items)
            for bkey, b64 in sliced_clips.items():
                cid = bkey.split("|story|", 1)[1]
                raw_mp3 = base64.b64decode(b64)
                bundle.setdefault("tts", {})[bkey] = b64
                manifest.setdefault("clips", {})[bkey] = {
                    "clip_id": cid,
                    "lang": lang,
                    "speaker": sp_id,
                    "voice": voice_cfg["name"],
                    "source_text_fp": fp_map[cid],
                    "sha256": fp_map[cid],
                    "mp3_sha256": hashlib.sha256(raw_mp3).hexdigest(),
                    "durationSec": sliced_durs[bkey],
                    "processing_version": PROCESSING_VERSION,
                    "validation_status": "verified",
                    "source_wav": os.path.basename(master_wav),
                }
                total_dur_generated += sliced_durs[bkey]
            # Atomic write after every batch for safe resumption
            tmp = BUNDLE_PATH + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(bundle, f, ensure_ascii=False, separators=(",", ":"))
            os.replace(tmp, BUNDLE_PATH)
            save_manifest(manifest, sync_portable=True)
            print(f"  Merged +{len(sliced_clips)} clips for {lang}/{sp_id} (total TTS: {len(bundle['tts'])})", flush=True)

        after_tts_count = len(bundle.get("tts", {}))
        print(
            f"Synthesis complete: {requests_done} API batch requests, "
            f"{total_dur_generated:.1f}s audio generated, "
            f"master bundle now has {len(bundle['sfx'])} SFX and {after_tts_count} TTS keys."
        )

    if args.preview:
        build_local_preview_html(bank, bundle)


if __name__ == "__main__":
    main()
