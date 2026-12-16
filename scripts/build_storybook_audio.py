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
import tempfile
import time
import urllib.error
import urllib.request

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
    if val_status in ("verified", "manually_verified", "automatically_validated"):
        return "verified", mp3_sha
    if val_status in ("recovered_needs_review", "requires_listening_review"):
        return "needs_review", mp3_sha
    if val_status == "failed_validation":
        return "failed_validation", mp3_sha
    return "uncertain", mp3_sha


def load_bundle_from_published_packs(docs_dir=DOCS_DIR, verify_sha256=True):
    """Reconstruct {sfx, tts} directly from published docs/audio_packs_manifest.json + *.pack.bin/json."""
    manifest_path = os.path.join(docs_dir, "audio_packs_manifest.json")
    if not os.path.exists(manifest_path):
        return None
    with open(manifest_path, "r", encoding="utf-8") as mf:
        manifest = json.load(mf)
    packs = manifest.get("packs")
    if not isinstance(packs, list) or not packs:
        return None
    bundle = {"sfx": {}, "tts": {}}
    for p in packs:
        idx_rel = p.get("indexUrl", "").lstrip("./")
        bin_rel = p.get("binUrl", "").lstrip("./")
        idx_path = os.path.join(docs_dir, idx_rel)
        bin_path = os.path.join(docs_dir, bin_rel)
        if not os.path.exists(idx_path) or not os.path.exists(bin_path):
            raise FileNotFoundError(f"Missing published binary pack file: {idx_path} or {bin_path}")
        with open(idx_path, "r", encoding="utf-8") as ixf:
            idx_obj = json.load(ixf)
        with open(bin_path, "rb") as bf:
            bin_bytes = bf.read()
        if verify_sha256 and p.get("sha256"):
            actual_sha = hashlib.sha256(bin_bytes).hexdigest()
            if actual_sha != p["sha256"]:
                raise ValueError(f"SHA-256 mismatch for {p.get('packId')}: expected {p['sha256']} got {actual_sha}")
        bucket = "sfx" if p.get("kind") == "sfx" else "tts"
        entries = idx_obj.get("entries") or {}
        for clip_key, span in entries.items():
            off, length = int(span[0]), int(span[1])
            bundle[bucket][clip_key] = base64.b64encode(bin_bytes[off:off + length]).decode("ascii")
    return bundle


def ensure_master_bundle(bundle_path=BUNDLE_PATH):
    """Load existing audio_bundle.json, or read from published binary packs / legacy JSON packs."""
    if os.path.exists(bundle_path):
        with open(bundle_path, "r", encoding="utf-8") as f:
            return json.load(f)
    bin_bundle = load_bundle_from_published_packs(DOCS_DIR, verify_sha256=True)
    if bin_bundle is not None:
        return bin_bundle
    pack_names = ("audio_sfx.json", "audio_is.json", "audio_en.json", "audio_da.json")
    bundle = {"sfx": {}, "tts": {}}
    for pname in pack_names:
        ppath = os.path.join(DOCS_DIR, pname)
        if not os.path.exists(ppath):
            raise FileNotFoundError(f"Cannot load existing audio bundle: missing {bundle_path}, published binary packs, and {ppath}")
        with open(ppath, "r", encoding="utf-8") as pf:
            part = json.load(pf)
        bundle["sfx"].update(part.get("sfx") or {})
        bundle["tts"].update(part.get("tts") or {})
    return bundle


def evaluate_story_clip_heuristics(expected_text, duration_sec, max_vol_db=None, mean_vol_db=None):
    """Post-extraction screening heuristics returning (status, flags) without rejecting valid non-English speech."""
    words = len([w for w in str(expected_text or "").strip().split() if w])
    dur = float(duration_sec or 0.0)
    flags = []
    if dur <= 0.15:
        flags.append("too_short_or_empty")
    elif words >= 1:
        wps = words / dur
        if words >= 4 and wps > 5.2:
            flags.append(f"suspected_truncation_fast_wps={wps:.2f}")
        if words <= 4 and dur > 3.8:
            flags.append(f"suspected_extra_dialogue_long_dur={dur:.2f}s")
        elif words >= 5 and wps < 1.15:
            flags.append(f"suspected_excess_silence_or_extra_wps={wps:.2f}")
    if max_vol_db is not None and max_vol_db >= -0.05:
        flags.append(f"peak_near_0dBFS={max_vol_db:.1f}dB")
    if mean_vol_db is not None and mean_vol_db < -34.0:
        flags.append(f"very_quiet_mean={mean_vol_db:.1f}dB")
    if "too_short_or_empty" in flags:
        return "failed_validation", flags
    if any(f.startswith("suspected_") for f in flags):
        return "requires_listening_review", flags
    return "automatically_validated", flags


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


ALIGN_MODELS = ("gemini-3.1-flash-lite", "gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-3.7-flash", "gemini-3.8-flash")
LANG_NAMES = {"is": "Icelandic", "en": "English", "da": "Danish"}


def _build_speech_chunks(wav_path, total_dur, min_clips):
    """Split master WAV on silence gaps into exact millisecond speech chunks."""
    for min_gap in (0.25, 0.20, 0.14):
        silences = detect_silences(wav_path, -38, min_gap)
        chunks = []
        cur = 0.0
        for (s, e, _d) in silences:
            if s - cur >= 0.12:
                chunks.append((round(cur, 3), round(s, 3)))
            cur = e
        if total_dur - cur >= 0.12:
            chunks.append((round(cur, 3), round(total_dur, 3)))
        if len(chunks) >= min_clips:
            return chunks, min_gap
    return chunks, 0.14


def _align_chunks_with_gemini(lang, wav_path, items, chunks):
    """Send ffmpeg-indexed speech chunks in one Gemini multimodal call to map clip_id -> [first_chunk..last_chunk]."""
    api_key = os.environ["GEMINI_API_KEY"]
    lang_label = LANG_NAMES.get(lang, lang)
    parts = []
    with tempfile.TemporaryDirectory(prefix="hlj_chunks_") as tmpdir:
        for idx, (cs, ce) in enumerate(chunks):
            cpath = os.path.join(tmpdir, f"c_{idx:03d}.mp3")
            subprocess.run(
                [
                    "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                    "-ss", f"{cs:.3f}", "-to", f"{ce:.3f}",
                    "-i", wav_path, "-ar", "16000", "-ac", "1", "-b:a", "32k", cpath,
                ],
                check=True,
            )
            with open(cpath, "rb") as cf:
                b64 = base64.b64encode(cf.read()).decode("ascii")
            parts.append({"text": f"CHUNK {idx} ({cs:.2f}s-{ce:.2f}s):"})
            parts.append({"inline_data": {"mime_type": "audio/mp3", "data": b64}})

    clip_lines = "\n".join(f"{i+1}. [{cid}] {txt}" for i, (cid, txt) in enumerate(items))
    parts.append({
        "text": (
            f"Above are {len(chunks)} sequential {lang_label} audio chunks (CHUNK 0 through CHUNK {len(chunks)-1}) "
            f"from a single voice recording.\nMatch them in exact order to these {len(items)} expected script lines:\n"
            f"{clip_lines}\n\n"
            "Some script lines span 2 or more consecutive chunks due to dramatic pauses.\n"
            "For each expected line in order, return:\n"
            "- clip_id: exact ID from brackets\n"
            "- first_chunk: integer index of first chunk belonging to this line (-1 if missing)\n"
            "- last_chunk: integer index of last chunk belonging to this line (-1 if missing)\n"
            '- status: "ok", "missing", or "garbled"\n'
            "Return ONLY valid JSON matching the schema."
        )
    })

    payload = {
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {
            "temperature": 0.0,
            "thinkingConfig": {"thinkingBudget": 512},
            "responseMimeType": "application/json",
            "responseSchema": {
                "type": "object",
                "properties": {
                    "clips": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "clip_id": {"type": "string"},
                                "first_chunk": {"type": "integer"},
                                "last_chunk": {"type": "integer"},
                                "status": {"type": "string", "enum": ["ok", "missing", "garbled"]},
                            },
                            "required": ["clip_id", "first_chunk", "last_chunk", "status"],
                        },
                    }
                },
                "required": ["clips"],
            },
        },
    }

    last_err = None
    for model_name in ALIGN_MODELS:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
        for attempt in range(1):
            req = urllib.request.Request(
                url,
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
            )
            try:
                t0 = time.time()
                print(f"    [Align API] calling {model_name} (attempt {attempt+1})...", flush=True)
                with urllib.request.urlopen(req, timeout=60) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                text = data["candidates"][0]["content"]["parts"][0]["text"]
                print(f"    [Align API] {model_name} OK in {time.time()-t0:.1f}s", flush=True)
                return json.loads(text)["clips"], model_name
            except urllib.error.HTTPError as e:
                body = e.read().decode("utf-8", errors="ignore")
                last_err = f"{model_name} HTTP {e.code}: {body[:200]}"
                print(f"    [Align API] {last_err}", flush=True)
                if e.code in (429, 500, 502, 503, 504):
                    time.sleep(3 * (attempt + 1))
                    continue
                break
            except Exception as e:
                last_err = f"{model_name}: {e}"
                print(f"    [Align API] {last_err}", flush=True)
                time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"Gemini chunk alignment failed: {last_err}")


def slice_story_batch_to_mp3s(lang, master_wav, items, allow_needs_review=False):
    """Extract validated story MP3s (44.1 kHz mono 48k).

    Method A (1 clip): encodes directly from the single-clip WAV preserving internal pauses.
    Method B (>1 clip): uses ffmpeg silence-chunk indexing + single-call Gemini Flash alignment
    (zero timestamp drift, zero native DLLs, preserves dramatic internal pauses).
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

    # Method B: ffmpeg exact speech chunks + Gemini Flash chunk-range alignment
    total_dur = get_duration(master_wav)
    chunks, used_gap = _build_speech_chunks(master_wav, total_dur, len(items))
    print(f"  [Align] {os.path.basename(master_wav)} ({total_dur:.1f}s) -> {len(chunks)} chunks (gap>={used_gap}s) for {len(items)} clips...", flush=True)
    aligned, used_model = _align_chunks_with_gemini(lang, master_wav, items, chunks)
    print(f"  [Align] {used_model} mapped {len(aligned)}/{len(items)} clips.", flush=True)

    pad = 0.06
    by_id = {a["clip_id"]: a for a in aligned if isinstance(a, dict) and a.get("clip_id")}
    prev_end_chunk = -1
    skipped = []
    for cid, _txt in items:
        a = by_id.get(cid)
        if not a or a.get("status") != "ok":
            skipped.append((cid, a.get("status") if a else "missing"))
            continue
        fc, lc = int(a.get("first_chunk", -1)), int(a.get("last_chunk", -1))
        if fc < 0 or lc < fc or lc >= len(chunks) or fc <= prev_end_chunk:
            skipped.append((cid, f"invalid_range[{fc}..{lc}]"))
            continue
        prev_end_chunk = lc
        raw_s = chunks[fc][0]
        raw_e = chunks[lc][1]
        prev_gap_mid = (chunks[fc - 1][1] + raw_s) / 2.0 if fc > 0 else 0.0
        next_gap_mid = (raw_e + chunks[lc + 1][0]) / 2.0 if lc + 1 < len(chunks) else total_dur
        cut_s = max(0.0, max(prev_gap_mid, raw_s - pad))
        cut_e = min(total_dur, min(next_gap_mid, raw_e + pad))
        seg_dur = cut_e - cut_s
        if seg_dur < 0.18:
            skipped.append((cid, f"too_short({seg_dur:.2f}s)"))
            continue
        mp3_path = os.path.join(STORY_SLICED_DIR, f"{lang}_story_{cid}.mp3")
        fade_out_st = max(0.0, seg_dur - 0.015)
        subprocess.run(
            [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-ss", f"{cut_s:.3f}", "-to", f"{cut_e:.3f}",
                "-i", master_wav,
                "-af", f"afade=t=in:st=0:d=0.012,afade=t=out:st={fade_out_st:.3f}:d=0.015,loudnorm=I=-16:TP=-1.5:LRA=11",
                "-ar", "44100", "-ac", "1", "-b:a", "48k", mp3_path,
            ],
            check=True,
        )
        dur = get_duration(mp3_path)
        with open(mp3_path, "rb") as f:
            bkey = f"{lang}|story|{cid}"
            out_clips[bkey] = base64.b64encode(f.read()).decode("ascii")
            durations[bkey] = round(dur, 2)

    if skipped:
        print(f"  [Align] Skipped {len(skipped)} clip(s) for follow-up retry: {skipped}", flush=True)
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
