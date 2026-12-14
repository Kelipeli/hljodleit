#!/usr/bin/env python3
"""Local speech-alignment recovery tool for Hljóðleit Phase 1 story audio.

Operates strictly offline against read-only WAV masters in audio_cache/story_masters/.
Makes ZERO Gemini API calls and never modifies original master WAV files.
"""

import argparse
import base64
import difflib
import hashlib
import html as html_lib
import json
import os
import re
import shutil
import subprocess
import sys
import unicodedata

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, SCRIPTS_DIR)

BANK_PATH = os.path.join(SCRIPTS_DIR, "story_content_bank.json")
AUDIO_CACHE_DIR = os.path.join(ROOT_DIR, "audio_cache")
BUNDLE_PATH = os.path.join(AUDIO_CACHE_DIR, "audio_bundle.json")
STORY_MANIFEST_PATH = os.path.join(AUDIO_CACHE_DIR, "story_manifest.json")
PORTABLE_MANIFEST_PATH = os.path.join(SCRIPTS_DIR, "story_audio_manifest.json")
STORY_MASTERS_DIR = os.path.join(AUDIO_CACHE_DIR, "story_masters")
STORY_SLICED_DIR = os.path.join(AUDIO_CACHE_DIR, "story_sliced")
DOCS_DIR = os.path.join(ROOT_DIR, "docs")

RECOVERY_DIR = os.path.join(AUDIO_CACHE_DIR, "recovery_v126")
BACKUP_DIR = os.path.join(RECOVERY_DIR, "backup")
TRANSCRIPTS_DIR = os.path.join(RECOVERY_DIR, "transcripts")
REPAIRED_MP3_DIR = os.path.join(RECOVERY_DIR, "repaired_mp3")
CONTEXT_MP3_DIR = os.path.join(RECOVERY_DIR, "context_mp3")
INVENTORY_PATH = os.path.join(RECOVERY_DIR, "backup_inventory.json")
REPORT_PATH = os.path.join(RECOVERY_DIR, "recovery_report.json")
CANDIDATE_BUNDLE_PATH = os.path.join(RECOVERY_DIR, "candidate_audio_bundle.json")
REVIEW_HTML_PATH = os.path.join(ROOT_DIR, "story-audio-review.html")

PROCESSING_VERSION = "asr-align-v1"
LANGS = ("is", "en", "da")

# Expected recovery statuses (Section 8)
STATUS_VERIFIED = "verified"
STATUS_NEEDS_REVIEW = "recovered_needs_review"
STATUS_UNCERTAIN = "uncertain_boundary"
STATUS_MISSING = "missing_dialogue"
STATUS_INCORRECT = "incorrect_performance"
STATUS_REGEN = "requires_regeneration"

STATUS_LABELS = {
    STATUS_VERIFIED: "Verified",
    STATUS_NEEDS_REVIEW: "Recovered, requires listening review",
    STATUS_UNCERTAIN: "Uncertain boundary",
    STATUS_MISSING: "Missing dialogue",
    STATUS_INCORRECT: "Incorrect performance",
    STATUS_REGEN: "Requires regeneration",
}


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def sha256_bytes(data):
    return hashlib.sha256(data).hexdigest()


def sha256_str(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def atomic_write_json(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def atomic_write_text(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(tmp, path)


def get_duration(path):
    out = subprocess.check_output(
        [
            "ffprobe", "-v", "error", "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1", path,
        ],
        text=True,
    ).strip()
    return float(out) if out else 0.0


def detect_silences(wav_path, noise_db=-40, min_dur=0.14):
    proc = subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-i", wav_path,
            "-af", f"silencedetect=noise={noise_db}dB:d={min_dur}",
            "-f", "null", "-",
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    silences = []
    start = None
    for line in proc.stderr.splitlines():
        m1 = re.search(r"silence_start:\s*([0-9.]+)", line)
        if m1:
            start = float(m1.group(1))
            continue
        m2 = re.search(r"silence_end:\s*([0-9.]+)\s*\|\s*silence_duration:\s*([0-9.]+)", line)
        if m2 and start is not None:
            silences.append((start, float(m2.group(1)), float(m2.group(2))))
            start = None
    if start is not None:
        tot = get_duration(wav_path)
        if tot > start:
            silences.append((start, tot, tot - start))
    return silences


def load_bank():
    with open(BANK_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def load_bundle(path=BUNDLE_PATH):
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def find_master_files():
    """Locate original read-only WAV masters in audio_cache/story_masters."""
    masters = {}
    if not os.path.isdir(STORY_MASTERS_DIR):
        return masters
    for fname in sorted(os.listdir(STORY_MASTERS_DIR)):
        if not fname.endswith("_master.wav"):
            continue
        parts = fname.split("_")
        if len(parts) < 4:
            continue
        lang, speaker = parts[0], parts[1]
        full = os.path.join(STORY_MASTERS_DIR, fname)
        masters[(lang, speaker)] = {
            "lang": lang,
            "speaker": speaker,
            "filename": fname,
            "path": full,
            "size_bytes": os.path.getsize(full),
            "sha256": sha256_file(full),
            "duration_s": round(get_duration(full), 3),
        }
    return masters


def normalize_for_match(text):
    """Normalize text for fuzzy ASR matching only; never modifies authoritative text."""
    s = (text or "").lower()
    # Fold Nordic letters gently for ASR tolerance
    s = (
        s.replace("þ", "th")
        .replace("ð", "d")
        .replace("æ", "ae")
        .replace("ø", "o")
        .replace("ö", "o")
        .replace("å", "a")
    )
    s = unicodedata.normalize("NFKD", s)
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = re.sub(r"[^a-z0-9\s]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def tokenize_match(text):
    norm = normalize_for_match(text)
    return norm.split() if norm else []


def token_sim(a, b):
    if a == b:
        return 1.0
    if not a or not b:
        return 0.0
    return difflib.SequenceMatcher(None, a, b).ratio()


def phrase_sim(expected_text, recognized_text):
    a = normalize_for_match(expected_text)
    b = normalize_for_match(recognized_text)
    if not a and not b:
        return 1.0
    if not a or not b:
        return 0.0
    char_ratio = difflib.SequenceMatcher(None, a, b).ratio()
    atoks = a.split()
    btoks = b.split()
    if not atoks or not btoks:
        return char_ratio
    matched = 0.0
    for w in atoks:
        best = max((token_sim(w, bw) for bw in btoks), default=0.0)
        matched += best
    tok_ratio = matched / len(atoks)
    return 0.55 * char_ratio + 0.45 * tok_ratio


def create_backup_and_inventory(force=False):
    """Step 2-4: Preserve current production state read-only and build recovery inventory."""
    os.makedirs(BACKUP_DIR, exist_ok=True)
    if os.path.exists(INVENTORY_PATH) and not force:
        with open(INVENTORY_PATH, "r", encoding="utf-8") as f:
            inv = json.load(f)
        print(f"Reusing existing backup inventory: {INVENTORY_PATH} ({len(inv['masters'])} masters, {len(inv['clips'])} clips)")
        return inv

    # Copy backups without touching originals
    for src, rel_dst in [
        (BUNDLE_PATH, "audio_bundle.json"),
        (STORY_MANIFEST_PATH, "story_manifest.json"),
        (BANK_PATH, "story_content_bank.json"),
        (os.path.join(DOCS_DIR, "audio_sfx.json"), os.path.join("docs", "audio_sfx.json")),
        (os.path.join(DOCS_DIR, "audio_is.json"), os.path.join("docs", "audio_is.json")),
        (os.path.join(DOCS_DIR, "audio_en.json"), os.path.join("docs", "audio_en.json")),
        (os.path.join(DOCS_DIR, "audio_da.json"), os.path.join("docs", "audio_da.json")),
    ]:
        if os.path.exists(src):
            dst = os.path.join(BACKUP_DIR, rel_dst)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            if not os.path.exists(dst):
                shutil.copy2(src, dst)

    sliced_bak = os.path.join(BACKUP_DIR, "story_sliced")
    if os.path.isdir(STORY_SLICED_DIR) and not os.path.exists(sliced_bak):
        shutil.copytree(STORY_SLICED_DIR, sliced_bak)

    bank = load_bank()
    bundle = load_bundle()
    masters = find_master_files()

    story_clip_ids = {c["id"] for c in bank["clips"]}
    sfx_hashes = {k: sha256_str(v) for k, v in sorted(bundle.get("sfx", {}).items())}
    unrelated_tts_hashes = {}
    story_tts_hashes = {}
    for k, v in sorted(bundle.get("tts", {}).items()):
        parts = k.split("|")
        if len(parts) == 3 and parts[1] == "story" and parts[2] in story_clip_ids:
            story_tts_hashes[k] = sha256_str(v)
        else:
            unrelated_tts_hashes[k] = sha256_str(v)

    clip_inventory = []
    for lang in LANGS:
        by_speaker = {}
        for c in bank["clips"]:
            by_speaker.setdefault(c["speaker"], []).append(c)
        for sp_id, sp_clips in by_speaker.items():
            m_info = masters.get((lang, sp_id))
            for gen_idx, c in enumerate(sp_clips):
                bkey = f"{lang}|story|{c['id']}"
                mp3_path = os.path.join(STORY_SLICED_DIR, f"{lang}_story_{c['id']}.mp3")
                cur_dur = round(get_duration(mp3_path), 3) if os.path.exists(mp3_path) else 0.0
                clip_inventory.append({
                    "bundle_key": bkey,
                    "lang": lang,
                    "character": sp_id,
                    "scene": c["scene"],
                    "master_filename": m_info["filename"] if m_info else None,
                    "master_sha256": m_info["sha256"] if m_info else None,
                    "clip_id": c["id"],
                    "expected_text": c[lang].strip(),
                    "generation_order": gen_idx,
                    "current_duration_s": cur_dur,
                    "current_b64_sha256": story_tts_hashes.get(bkey),
                    "status": "pending",
                })

    inv = {
        "schema_version": 1,
        "masters": {f"{k[0]}_{k[1]}": v for k, v in sorted(masters.items())},
        "counts": {
            "sfx": len(sfx_hashes),
            "unrelated_tts": len(unrelated_tts_hashes),
            "story_tts": len(story_tts_hashes),
            "total_tts": len(unrelated_tts_hashes) + len(story_tts_hashes),
        },
        "unrelated_hashes": {
            "sfx": sfx_hashes,
            "tts": unrelated_tts_hashes,
        },
        "clips": clip_inventory,
    }
    atomic_write_json(INVENTORY_PATH, inv)
    print(
        f"Backup complete: {len(masters)} masters hashed, "
        f"{inv['counts']['sfx']} SFX, {inv['counts']['unrelated_tts']} unrelated TTS, "
        f"{inv['counts']['story_tts']} story TTS protected."
    )
    return inv


def patch_whisper_repetition_loops(info, words, model_name):
    """If Whisper hits a token repetition loop (e.g. 'Hallåååå...'), re-transcribe the dropped window cleanly."""
    bad_idxs = [i for i, w in enumerate(words) if len(w.get("word", "")) > 30]
    if not bad_idxs:
        return words
    tmp_16k_dir = os.path.join(RECOVERY_DIR, "tmp_16k")
    os.makedirs(tmp_16k_dir, exist_ok=True)
    patched = list(words)
    for bi in reversed(bad_idxs):
        t_start = max(0.0, float(patched[bi]["start"]) + 1.0)
        t_end = float(patched[bi + 1]["start"]) + 0.5 if bi + 1 < len(patched) else info["duration_s"]
        if t_end - t_start < 1.5:
            continue
        sub_wav = os.path.join(tmp_16k_dir, f"{info['lang']}_{info['speaker']}_patch_{bi}.wav")
        sub_json = os.path.join(tmp_16k_dir, f"{info['lang']}_{info['speaker']}_patch_{bi}.json")
        subprocess.run(
            [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-ss", f"{t_start:.3f}", "-to", f"{t_end:.3f}",
                "-i", info["path"], "-ar", "16000", "-ac", "1", "-sample_fmt", "s16", sub_wav,
            ],
            check=True,
        )
        subprocess.run(
            ["node", os.path.join(SCRIPTS_DIR, "whisper_local_asr.mjs"), sub_wav, info["lang"], sub_json, model_name],
            check=True,
        )
        with open(sub_json, "r", encoding="utf-8") as f:
            sub_asr = json.load(f)
        sub_words = []
        for w in sub_asr.get("words", []):
            if len(w.get("word", "")) > 30:
                continue
            ws = round(t_start + float(w["start"]), 3)
            we = round(t_start + float(w["end"]), 3)
            if bi + 1 < len(patched) and ws >= float(patched[bi + 1]["start"]) - 0.05:
                continue
            sub_words.append({
                "word": w["word"],
                "norm": normalize_for_match(w["word"]),
                "start": ws,
                "end": max(ws, we),
                "prob": round(float(w.get("prob", 1.0)), 3),
            })
        # Replace the hallucinated loop token with the clean sub-window words (keeping the pre-loop word)
        patched[bi : bi + 1] = sub_words
    return patched


def transcribe_masters(masters, model_name="onnx-community/whisper-small_timestamped", force=False):
    """Step 5-6: Transcribe all read-only WAV masters locally with word timestamps via local Whisper."""
    os.makedirs(TRANSCRIPTS_DIR, exist_ok=True)
    tmp_16k_dir = os.path.join(RECOVERY_DIR, "tmp_16k")
    os.makedirs(tmp_16k_dir, exist_ok=True)
    safe_model = re.sub(r"[^a-zA-Z0-9_-]", "_", model_name)
    to_run = []
    results = {}
    for key, info in sorted(masters.items()):
        out_path = os.path.join(TRANSCRIPTS_DIR, f"{key}_{safe_model}.json")
        if os.path.exists(out_path) and not force:
            with open(out_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            if data.get("master_sha256") == info["sha256"]:
                if any(len(w.get("word", "")) > 30 for w in data.get("words", [])):
                    print(f"  Patching Whisper repetition loop in cached transcript {key}...")
                    data["words"] = patch_whisper_repetition_loops(info, data["words"], model_name)
                    atomic_write_json(out_path, data)
                results[key] = data
                continue
        to_run.append((key, info, out_path))

    if to_run:
        batch_jobs = []
        raw_outs = {}
        for key, info, out_path in to_run:
            wav16 = os.path.join(tmp_16k_dir, f"{key}.wav")
            subprocess.run(
                [
                    "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                    "-i", info["path"], "-ar", "16000", "-ac", "1", "-sample_fmt", "s16", wav16,
                ],
                check=True,
            )
            raw_json = os.path.join(tmp_16k_dir, f"{key}_raw.json")
            batch_jobs.append({"wav": wav16, "lang": info["lang"], "out": raw_json})
            raw_outs[key] = (info, out_path, raw_json)

        batch_manifest = os.path.join(tmp_16k_dir, "batch_jobs.json")
        atomic_write_json(batch_manifest, batch_jobs)
        print(f"Transcribing {len(batch_jobs)} master WAVs locally with {model_name}...")
        subprocess.run(
            ["node", os.path.join(SCRIPTS_DIR, "whisper_local_asr.mjs"), "--batch", batch_manifest, model_name],
            check=True,
        )

        for key, (info, out_path, raw_json) in raw_outs.items():
            with open(raw_json, "r", encoding="utf-8") as f:
                asr = json.load(f)
            words = []
            for w in asr.get("words", []):
                words.append({
                    "word": w["word"],
                    "norm": normalize_for_match(w["word"]),
                    "start": round(float(w["start"]), 3),
                    "end": round(float(w["end"]), 3),
                    "prob": round(float(w.get("prob", 1.0)), 3),
                })
            silences = detect_silences(info["path"], noise_db=-40, min_dur=0.14)
            payload = {
                "key": key,
                "lang": info["lang"],
                "speaker": info["speaker"],
                "filename": info["filename"],
                "master_sha256": info["sha256"],
                "duration_s": info["duration_s"],
                "model": model_name,
                "detected_language": info["lang"],
                "text": asr.get("text", ""),
                "words": words,
                "silences": [[round(a, 3), round(b, 3), round(c, 3)] for a, b, c in silences],
            }
            atomic_write_json(out_path, payload)
            results[key] = payload
    return results


def align_clips_to_words(expected_clips, asr_words, silences, total_dur):
    """Monotonic global alignment of expected clip tokens to ASR words with missing-clip tolerance.

    Returns list of dicts per expected clip: {word_start_idx, word_end_idx, start_s, end_s, sim, recognized, found}.
    """
    n_clips = len(expected_clips)
    if n_clips == 1:
        rec = " ".join(w["word"] for w in asr_words).strip()
        w_start = asr_words[0]["start"] if asr_words else 0.0
        w_end = asr_words[-1]["end"] if asr_words else total_dur
        sim = phrase_sim(expected_clips[0]["expected_text"], rec)
        return [{
            "clip": expected_clips[0],
            "word_start_idx": 0 if asr_words else None,
            "word_end_idx": (len(asr_words) - 1) if asr_words else None,
            "raw_start_s": w_start,
            "raw_end_s": w_end,
            "recognized_text": rec,
            "similarity": round(sim, 3),
            "found": bool(asr_words and sim >= 0.25),
        }]

    # Flatten expected words while tracking which clip owns each expected token
    exp_tokens = []
    clip_token_ranges = []
    for ci, clip in enumerate(expected_clips):
        toks = tokenize_match(clip["expected_text"])
        start_ti = len(exp_tokens)
        for tok in toks:
            exp_tokens.append((ci, tok))
        clip_token_ranges.append((start_ti, len(exp_tokens)))

    obs_tokens = []
    obs_word_idx = []
    for wi, w in enumerate(asr_words):
        for sub in tokenize_match(w["word"]):
            obs_tokens.append(sub)
            obs_word_idx.append(wi)

    E = len(exp_tokens)
    O = len(obs_tokens)

    # Banded Needleman-Wunsch DP on token sequences
    # Match/sub score: sim*2 - 0.6; gap_exp (missing expected word): -0.55; gap_obs (extra ASR word): -0.45
    INF = -1e9
    dp = [[INF] * (O + 1) for _ in range(E + 1)]
    bt = [[0] * (O + 1) for _ in range(E + 1)]  # 1=diag, 2=up(skip exp), 3=left(skip obs)
    dp[0][0] = 0.0
    for i in range(1, E + 1):
        dp[i][0] = dp[i - 1][0] - 0.55
        bt[i][0] = 2
    for j in range(1, O + 1):
        dp[0][j] = dp[0][j - 1] - 0.45
        bt[0][j] = 3

    for i in range(1, E + 1):
        ew = exp_tokens[i - 1][1]
        row_dp = dp[i]
        prev_dp = dp[i - 1]
        row_bt = bt[i]
        for j in range(1, O + 1):
            sim = token_sim(ew, obs_tokens[j - 1])
            s_diag = prev_dp[j - 1] + (2.0 * sim - 0.55 if sim >= 0.45 else -0.85)
            s_up = prev_dp[j] - 0.55
            s_left = row_dp[j - 1] - 0.45
            if s_diag >= s_up and s_diag >= s_left:
                row_dp[j] = s_diag
                row_bt[j] = 1
            elif s_up >= s_left:
                row_dp[j] = s_up
                row_bt[j] = 2
            else:
                row_dp[j] = s_left
                row_bt[j] = 3

    # Backtrack token pairs
    clip_matched_widx = [[] for _ in range(n_clips)]
    i, j = E, O
    while i > 0 or j > 0:
        move = bt[i][j]
        if move == 1 and i > 0 and j > 0:
            ci, ew = exp_tokens[i - 1]
            if token_sim(ew, obs_tokens[j - 1]) >= 0.42:
                clip_matched_widx[ci].append(obs_word_idx[j - 1])
            i -= 1
            j -= 1
        elif move == 2 and i > 0:
            i -= 1
        else:
            j -= 1

    # Convert matched word indices to monotonic clip spans
    aligned = []
    for ci, clip in enumerate(expected_clips):
        widxs = sorted(set(clip_matched_widx[ci]))
        if widxs:
            ws = widxs[0]
            we = widxs[-1]
            rec = " ".join(asr_words[k]["word"] for k in range(ws, we + 1)).strip()
            sim = phrase_sim(clip["expected_text"], rec)
            aligned.append({
                "clip": clip,
                "word_start_idx": ws,
                "word_end_idx": we,
                "raw_start_s": asr_words[ws]["start"],
                "raw_end_s": asr_words[we]["end"],
                "recognized_text": rec,
                "similarity": round(sim, 3),
                "found": True,
            })
        else:
            aligned.append({
                "clip": clip,
                "word_start_idx": None,
                "word_end_idx": None,
                "raw_start_s": None,
                "raw_end_s": None,
                "recognized_text": "",
                "similarity": 0.0,
                "found": False,
            })

    # Rescue short / 1-word unmatched clips (e.g., "Oof!", "Oh.") if an unassigned speech island or word sits strictly between neighbors
    speech_islands = build_speech_islands(silences, total_dur)
    for ci, item in enumerate(aligned):
        if item["found"]:
            continue
        prev_end = 0.0
        for p in range(ci - 1, -1, -1):
            if aligned[p]["found"]:
                prev_end = aligned[p]["raw_end_s"]
                break
        next_start = total_dur
        for nxt in range(ci + 1, n_clips):
            if aligned[nxt]["found"]:
                next_start = aligned[nxt]["raw_start_s"]
                break
        # Check unassigned ASR words strictly inside (prev_end, next_start)
        between_w = [
            wi for wi, w in enumerate(asr_words)
            if w["start"] >= prev_end - 0.02 and w["end"] <= next_start + 0.02
            and not any(
                other["found"] and other["word_start_idx"] is not None
                and other["word_start_idx"] <= wi <= other["word_end_idx"]
                for other in aligned
            )
        ]
        if between_w:
            ws, we = between_w[0], between_w[-1]
            rec = " ".join(asr_words[k]["word"] for k in range(ws, we + 1)).strip()
            sim = phrase_sim(item["clip"]["expected_text"], rec)
            item["word_start_idx"] = ws
            item["word_end_idx"] = we
            item["raw_start_s"] = asr_words[ws]["start"]
            item["raw_end_s"] = asr_words[we]["end"]
            item["recognized_text"] = rec
            item["similarity"] = round(sim, 3)
            item["found"] = True
            item["rescued_between_neighbors"] = True
            continue
        # Otherwise check acoustic speech islands strictly inside (prev_end + 0.15, next_start - 0.15)
        toks = tokenize_match(item["clip"]["expected_text"])
        if len(toks) <= 2:
            cands = [
                isl for isl in speech_islands
                if isl[0] > prev_end + 0.12 and isl[1] < next_start - 0.12 and (isl[1] - isl[0]) >= 0.12
            ]
            if len(cands) == 1:
                item["raw_start_s"] = cands[0][0]
                item["raw_end_s"] = cands[0][1]
                item["found"] = True
                item["acoustic_island_only"] = True

    return aligned


def build_speech_islands(silences, total_dur):
    islands = []
    cur = 0.0
    for s0, s1, _ in sorted(silences):
        if s0 > cur + 0.05:
            islands.append((round(cur, 3), round(s0, 3)))
        cur = max(cur, s1)
    if total_dur > cur + 0.05:
        islands.append((round(cur, 3), round(total_dur, 3)))
    return islands


def refine_boundaries(aligned, silences, total_dur, pad_start=0.08, pad_end=0.12):
    """Snap clip boundaries into surrounding silence gaps without crossing neighbor midpoints."""
    n = len(aligned)
    for i, item in enumerate(aligned):
        if not item["found"] or item["raw_start_s"] is None:
            item["start_s"] = None
            item["end_s"] = None
            item["gap_before_s"] = None
            item["gap_after_s"] = None
            continue

        prev_end = 0.0
        for p in range(i - 1, -1, -1):
            if aligned[p]["found"] and aligned[p]["raw_end_s"] is not None:
                prev_end = aligned[p]["raw_end_s"]
                break
        next_start = total_dur
        for nxt in range(i + 1, n):
            if aligned[nxt]["found"] and aligned[nxt]["raw_start_s"] is not None:
                next_start = aligned[nxt]["raw_start_s"]
                break

        raw_s = item["raw_start_s"]
        raw_e = item["raw_end_s"]
        gap_before = max(0.0, raw_s - prev_end)
        gap_after = max(0.0, next_start - raw_e)

        # Safe midpoint limits so neighboring words can never bleed in
        min_s = 0.0 if prev_end == 0.0 else (prev_end + raw_s) * 0.5
        max_e = total_dur if next_start == total_dur else (raw_e + next_start) * 0.5

        # Prefer snapping to nearest silence edge inside [min_s, raw_s] and [raw_e, max_e]
        s_pad = max(min_s, raw_s - pad_start)
        e_pad = min(max_e, raw_e + pad_end)

        for sil0, sil1, _ in silences:
            if sil0 <= raw_s <= sil1 + 0.18 and sil1 >= min_s:
                s_pad = max(min_s, min(s_pad, sil1 - min(pad_start, (sil1 - sil0) * 0.4)))
            if sil0 - 0.18 <= raw_e <= sil1 and sil0 <= max_e:
                e_pad = min(max_e, max(e_pad, sil0 + min(pad_end, (sil1 - sil0) * 0.4)))

        item["start_s"] = round(max(0.0, s_pad), 3)
        item["end_s"] = round(min(total_dur, max(item["start_s"] + 0.05, e_pad)), 3)
        item["gap_before_s"] = round(gap_before, 3)
        item["gap_after_s"] = round(gap_after, 3)


def extract_mp3(master_wav, start_s, end_s, out_mp3, normalize=True):
    os.makedirs(os.path.dirname(out_mp3), exist_ok=True)
    cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-ss", f"{start_s:.3f}", "-to", f"{end_s:.3f}",
        "-i", master_wav,
    ]
    if normalize:
        cmd += ["-af", "loudnorm=I=-16:TP=-1.5:LRA=11"]
    cmd += ["-ar", "44100", "-ac", "1", "-b:a", "48k", out_mp3]
    subprocess.run(cmd, check=True)
    return round(get_duration(out_mp3), 3)


def classify_clip(item, lang, dur_s, total_in_master=None):
    """Assign one of the 6 required recovery statuses and diagnostic flags."""
    flags = []
    text = item["clip"]["expected_text"]
    n_chars = len(text)
    n_words = len(tokenize_match(text))
    sim = item["similarity"]
    gen_ord = item["clip"]["generation_order"]
    is_last = total_in_master is not None and gen_ord >= total_in_master - 1

    if not item["found"] or item["start_s"] is None:
        return STATUS_MISSING, ["not_found_in_master"]

    if dur_s < 0.15:
        flags.append("too_short_under_150ms")
        return STATUS_REGEN, flags

    cps = n_chars / max(0.1, dur_s)
    if n_chars >= 20 and dur_s < 1.0:
        flags.append("suspicious_short_for_length")
    if n_words >= 3 and cps > 28.0:
        flags.append(f"high_speech_rate_{cps:.1f}_cps")
    if n_words >= 3 and cps < 3.0:
        flags.append(f"low_speech_rate_{cps:.1f}_cps")
    if item.get("gap_before_s") is not None and item["gap_before_s"] < 0.12 and gen_ord > 0:
        flags.append("tight_leading_gap")
    if item.get("gap_after_s") is not None and item["gap_after_s"] < 0.12 and not is_last:
        flags.append("tight_trailing_gap")
    if item.get("acoustic_island_only"):
        flags.append("acoustic_island_without_asr_text")
    if item.get("rescued_between_neighbors"):
        flags.append("rescued_between_neighbors")

    # Language-calibrated automatic verification thresholds (Icelandic ASR has lower baseline confidence)
    ver_thr = {"en": 0.72, "da": 0.58, "is": 0.48}.get(lang, 0.65)
    rev_thr = {"en": 0.42, "da": 0.32, "is": 0.22}.get(lang, 0.35)

    if n_words <= 2:
        # Short exclamations like "Oof!" / "Granny!" / "Oh." should never be auto-rejected solely on duration
        if item.get("acoustic_island_only"):
            return STATUS_NEEDS_REVIEW, flags
        if sim >= ver_thr and not any(f.startswith("tight_") for f in flags):
            return STATUS_VERIFIED, flags
        if sim >= 0.25 or item.get("rescued_between_neighbors"):
            return STATUS_NEEDS_REVIEW, flags
        flags.append("short_clip_low_asr_match")
        return STATUS_UNCERTAIN, flags

    if "suspicious_short_for_length" in flags:
        return STATUS_UNCERTAIN, flags
    if sim < 0.18:
        flags.append("very_low_text_match")
        return STATUS_INCORRECT, flags
    if any(f.startswith("tight_") for f in flags):
        return STATUS_UNCERTAIN, flags
    if sim >= ver_thr and not flags:
        return STATUS_VERIFIED, flags
    if sim >= rev_thr:
        return STATUS_NEEDS_REVIEW, flags
    flags.append("low_text_match")
    return STATUS_UNCERTAIN, flags


def run_alignment_and_extract(inv, transcripts, pad_start=0.08, pad_end=0.12):
    """Step 6-8: Align all 12 masters, extract repaired + context MP3s, and run quality checks."""
    os.makedirs(REPAIRED_MP3_DIR, exist_ok=True)
    os.makedirs(CONTEXT_MP3_DIR, exist_ok=True)

    bank = load_bank()
    clips_by_master = {}
    for c in inv["clips"]:
        mkey = f"{c['lang']}_{c['character']}"
        clips_by_master.setdefault(mkey, []).append(c)

    all_results = []
    master_summaries = {}

    for mkey, expected_clips in sorted(clips_by_master.items()):
        expected_clips.sort(key=lambda x: x["generation_order"])
        m_info = inv["masters"][mkey]
        tr = transcripts[mkey]
        lang = m_info["lang"]
        total_dur = m_info["duration_s"]

        aligned = align_clips_to_words(expected_clips, tr["words"], tr["silences"], total_dur)
        refine_boundaries(aligned, tr["silences"], total_dur, pad_start=pad_start, pad_end=pad_end)

        # Check duplicate audio hashes inside this master
        seen_mp3_hashes = {}
        master_counts = {s: 0 for s in STATUS_LABELS}

        for item in aligned:
            c = item["clip"]
            cid = c["clip_id"]
            bkey = c["bundle_key"]
            repaired_mp3 = os.path.join(REPAIRED_MP3_DIR, f"{lang}_story_{cid}.mp3")
            context_mp3 = os.path.join(CONTEXT_MP3_DIR, f"{lang}_story_{cid}_ctx.mp3")

            dur_s = 0.0
            mp3_sha = None
            ctx_dur_s = 0.0
            if item["found"] and item["start_s"] is not None:
                dur_s = extract_mp3(m_info["path"], item["start_s"], item["end_s"], repaired_mp3, normalize=True)
                mp3_sha = sha256_file(repaired_mp3)
                ctx_s = max(0.0, item["start_s"] - 1.5)
                ctx_e = min(total_dur, item["end_s"] + 1.5)
                ctx_dur_s = extract_mp3(m_info["path"], ctx_s, ctx_e, context_mp3, normalize=False)

            status, flags = classify_clip(item, lang, dur_s, total_in_master=len(expected_clips))
            if mp3_sha and mp3_sha in seen_mp3_hashes:
                flags.append(f"duplicate_of_{seen_mp3_hashes[mp3_sha]}")
                if status == STATUS_VERIFIED:
                    status = STATUS_UNCERTAIN
            elif mp3_sha:
                seen_mp3_hashes[mp3_sha] = cid

            master_counts[status] += 1
            ch_meta = bank["characters"][c["character"]]
            all_results.append({
                "bundle_key": bkey,
                "lang": lang,
                "character": c["character"],
                "voice": ch_meta["voice"],
                "scene": c["scene"],
                "clip_id": cid,
                "generation_order": c["generation_order"],
                "expected_text": c["expected_text"],
                "recognized_text": item["recognized_text"],
                "similarity": item["similarity"],
                "master_filename": m_info["filename"],
                "master_sha256": m_info["sha256"],
                "start_s": item["start_s"],
                "end_s": item["end_s"],
                "gap_before_s": item["gap_before_s"],
                "gap_after_s": item["gap_after_s"],
                "original_duration_s": c["current_duration_s"],
                "repaired_duration_s": dur_s,
                "context_duration_s": ctx_dur_s,
                "chars_per_sec": round(len(c["expected_text"]) / max(0.1, dur_s), 2) if dur_s > 0 else 0.0,
                "repaired_mp3_sha256": mp3_sha,
                "status": status,
                "flags": flags,
                "processing_version": PROCESSING_VERSION,
                "asr_model": tr["model"],
            })

        master_summaries[mkey] = {
            "filename": m_info["filename"],
            "duration_s": total_dur,
            "asr_words": len(tr["words"]),
            "expected_clips": len(expected_clips),
            "detected_language": tr["detected_language"],
            "status_counts": master_counts,
        }
        print(
            f"  Aligned {mkey:12s}: verified={master_counts[STATUS_VERIFIED]}, "
            f"needs_review={master_counts[STATUS_NEEDS_REVIEW]}, "
            f"uncertain={master_counts[STATUS_UNCERTAIN]}, "
            f"missing={master_counts[STATUS_MISSING]}, "
            f"incorrect={master_counts[STATUS_INCORRECT]}, "
            f"regen={master_counts[STATUS_REGEN]}"
        )

    totals = {s: 0 for s in STATUS_LABELS}
    for r in all_results:
        totals[r["status"]] += 1

    report = {
        "schema_version": 1,
        "processing_version": PROCESSING_VERSION,
        "masters": master_summaries,
        "totals": totals,
        "total_clips": len(all_results),
        "clips": all_results,
    }
    atomic_write_json(REPORT_PATH, report)
    print(f"Recovery report written: {REPORT_PATH}")
    print(f"Totals across {len(all_results)} clips: {json.dumps(totals)}")
    return report


def build_review_html(report, inv):
    """Step 9: Build self-contained accessible story-audio-review.html (NVDA/VoiceOver/TalkBack ready)."""
    bank = load_bank()
    orig_bundle = load_bundle(os.path.join(BACKUP_DIR, "audio_bundle.json"))
    orig_tts = orig_bundle.get("tts", {})

    embedded_items = []
    for r in report["clips"]:
        bkey = r["bundle_key"]
        lang = r["lang"]
        cid = r["clip_id"]
        rep_path = os.path.join(REPAIRED_MP3_DIR, f"{lang}_story_{cid}.mp3")
        ctx_path = os.path.join(CONTEXT_MP3_DIR, f"{lang}_story_{cid}_ctx.mp3")
        rep_b64 = ""
        ctx_b64 = ""
        if os.path.exists(rep_path):
            with open(rep_path, "rb") as f:
                rep_b64 = base64.b64encode(f.read()).decode("ascii")
        if os.path.exists(ctx_path):
            with open(ctx_path, "rb") as f:
                ctx_b64 = base64.b64encode(f.read()).decode("ascii")
        embedded_items.append({
            "bundle_key": bkey,
            "lang": lang,
            "character": r["character"],
            "scene": r["scene"],
            "clip_id": cid,
            "expected_text": r["expected_text"],
            "recognized_text": r["recognized_text"],
            "status": r["status"],
            "status_label": STATUS_LABELS.get(r["status"], r["status"]),
            "flags": r["flags"],
            "original_duration_s": r["original_duration_s"],
            "repaired_duration_s": r["repaired_duration_s"],
            "start_s": r["start_s"],
            "end_s": r["end_s"],
            "similarity": r["similarity"],
            "orig_b64": orig_tts.get(bkey, ""),
            "rep_b64": rep_b64,
            "ctx_b64": ctx_b64,
        })

    data_json = json.dumps(
        {
            "clips": embedded_items,
            "scenes": bank["scenes"],
            "characters": bank["characters"],
            "totals": report["totals"],
        },
        ensure_ascii=False,
    ).replace("</", "<\\/")

    html_doc = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hljóðleit — Story Audio Recovery Review</title>
<style>
  body {{ font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; margin: 0; padding: 16px; line-height: 1.5; }}
  main {{ max-width: 820px; margin: 0 auto; }}
  section {{ background: #1e293b; border: 1px solid #334155; border-radius: 10px; padding: 16px; margin-bottom: 16px; }}
  h1, h2, h3 {{ margin-top: 0; }}
  .row {{ display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 10px; }}
  label {{ font-weight: 600; }}
  select, button {{ font-size: 1rem; padding: 10px 14px; min-height: 44px; border-radius: 8px; border: 1px solid #64748b; background: #0f172a; color: #f8fafc; cursor: pointer; }}
  button.primary {{ background: #1d4ed8; border-color: #60a5fa; font-weight: 700; }}
  button.good {{ background: #15803d; border-color: #4ade80; font-weight: 700; }}
  button.warn {{ background: #b45309; border-color: #fbbf24; font-weight: 700; }}
  button:focus-visible, select:focus-visible {{ outline: 3px solid #facc15; outline-offset: 2px; }}
  .box {{ background: #0f172a; border: 1px solid #475569; border-radius: 8px; padding: 12px; margin: 8px 0; }}
  textarea {{ width: 100%; min-height: 120px; background: #0f172a; color: #e2e8f0; border: 1px solid #475569; border-radius: 8px; padding: 8px; font-family: monospace; }}
  .sr-only {{ position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }}
</style>
</head>
<body>
<main>
  <h1>Hljóðleit — Story Audio Recovery Review</h1>
  <p>Local offline listening review tool. Compare original sliced clips, repaired clips, and master audio with surrounding context. Zero network requests.</p>
  <div id="srStatus" class="sr-only" role="status" aria-live="polite" aria-atomic="true"></div>

  <section aria-labelledby="filterHeading">
    <h2 id="filterHeading">Filters</h2>
    <div class="row">
      <label for="selLang">Language</label>
      <select id="selLang">
        <option value="all">All languages</option>
        <option value="is">Icelandic (is)</option>
        <option value="en">English (en)</option>
        <option value="da">Danish (da)</option>
      </select>
      <label for="selChar">Character</label>
      <select id="selChar">
        <option value="all">All characters</option>
        <option value="narrator">Narrator</option>
        <option value="granny">Granny Moss</option>
        <option value="pip">Pip</option>
        <option value="bubbles">Bubbles</option>
      </select>
      <label for="selScene">Scene</label>
      <select id="selScene">
        <option value="all">All scenes</option>
        <option value="intro">Intro</option>
        <option value="ch1">Chapter 1</option>
        <option value="ch2_teaser">Chapter 2 Teaser</option>
        <option value="meadow">Fairytale Meadow</option>
        <option value="reactions">Rescue Reactions</option>
      </select>
      <label><input type="checkbox" id="chkSuspicious"> Suspicious or needs review only</label>
    </div>
    <p id="countSummary" aria-live="polite"></p>
  </section>

  <section aria-labelledby="clipHeading">
    <h2 id="clipHeading">Current Recording</h2>
    <div class="box">
      <p><strong id="clipMeta"></strong></p>
      <p><strong>Expected dialogue:</strong> <span id="expectedText"></span></p>
      <p><strong>Recognized speech:</strong> <span id="recognizedText"></span></p>
      <p><strong>Recovery status:</strong> <span id="statusText"></span></p>
      <p><strong>Details:</strong> <span id="detailText"></span></p>
      <p><strong>Your decision:</strong> <span id="decisionText">Not reviewed yet</span></p>
    </div>
    <div class="row">
      <button id="btnPlayOrig" type="button">Play original sliced</button>
      <button id="btnPlayRep" class="primary" type="button">Play repaired</button>
      <button id="btnPlayCtx" type="button">Play master with context</button>
      <button id="btnReplay" type="button">Replay last</button>
      <button id="btnStop" type="button">Stop audio</button>
    </div>
    <div class="row">
      <button id="btnPrev" type="button">Previous recording</button>
      <button id="btnNext" type="button">Next recording</button>
      <button id="btnMarkOk" class="good" type="button">Mark acceptable</button>
      <button id="btnMarkRegen" class="warn" type="button">Mark for regeneration</button>
    </div>
    <audio id="player" controls style="width:100%; margin-top:8px;"></audio>
  </section>

  <section aria-labelledby="storyModeHeading">
    <h2 id="storyModeHeading">Continuous Story Listening Mode</h2>
    <div class="row">
      <label for="selStoryLang">Language</label>
      <select id="selStoryLang">
        <option value="is">Icelandic (is)</option>
        <option value="en">English (en)</option>
        <option value="da">Danish (da)</option>
      </select>
      <label for="selStoryScene">Scene</label>
      <select id="selStoryScene">
        <option value="intro">Intro — The Great Fairytale Mix-Up</option>
        <option value="ch1_pip">Chapter 1 (Pip first)</option>
        <option value="ch1_other">Chapter 1 (Other creature first)</option>
        <option value="ch2_teaser">Chapter 2 Teaser</option>
      </select>
      <label for="selStoryBranch">Chapter 1 branch</label>
      <select id="selStoryBranch">
        <option value="knock_back">Knock back</option>
        <option value="ask_who">Ask who is there</option>
        <option value="let_pip">Let Pip investigate</option>
      </select>
    </div>
    <div class="row">
      <button id="btnPlayStorySeq" class="primary" type="button">Play scene in story order (repaired)</button>
      <button id="btnStopStorySeq" type="button">Stop story playback</button>
    </div>
    <p id="storySeqNow" aria-live="polite"></p>
  </section>

  <section aria-labelledby="exportHeading">
    <h2 id="exportHeading">Export Review Decisions</h2>
    <div class="row">
      <button id="btnExport" type="button">Export review decisions (JSON)</button>
    </div>
    <label for="exportOut">Exported JSON</label>
    <textarea id="exportOut" readonly></textarea>
  </section>
</main>
<script>
const DATA = {data_json};
const decisions = JSON.parse(localStorage.getItem('hljodleit_story_review_decisions_v1') || '{{}}');
let filtered = DATA.clips.slice();
let idx = 0;
let lastKind = 'rep';
let storyQueue = [];
let storyPlaying = false;

const $ = (id) => document.getElementById(id);
const player = $('player');

function announce(msg) {{ $('srStatus').textContent = msg; }}

function saveDecisions() {{
  try {{ localStorage.setItem('hljodleit_story_review_decisions_v1', JSON.stringify(decisions)); }} catch (_) {{}}
}}

function applyFilters() {{
  const lang = $('selLang').value;
  const ch = $('selChar').value;
  const sc = $('selScene').value;
  const susp = $('chkSuspicious').checked;
  filtered = DATA.clips.filter((c) => {{
    if (lang !== 'all' && c.lang !== lang) return false;
    if (ch !== 'all' && c.character !== ch) return false;
    if (sc !== 'all' && c.scene !== sc) return false;
    if (susp && c.status === 'verified') return false;
    return true;
  }});
  idx = 0;
  renderClip();
}}

function renderClip() {{
  if (!filtered.length) {{
    $('countSummary').textContent = '0 recordings match the current filter.';
    $('clipMeta').textContent = 'No matching recordings';
    $('expectedText').textContent = '';
    $('recognizedText').textContent = '';
    $('statusText').textContent = '';
    $('detailText').textContent = '';
    $('decisionText').textContent = '';
    return;
  }}
  const c = filtered[idx];
  $('countSummary').textContent = `Recording ${{idx + 1}} of ${{filtered.length}} (total library: ${{DATA.clips.length}})`;
  $('clipMeta').textContent = `${{c.bundle_key}} — ${{c.character}} — scene: ${{c.scene}}`;
  $('expectedText').textContent = c.expected_text;
  $('recognizedText').textContent = c.recognized_text || '(none)';
  $('statusText').textContent = `${{c.status_label}}${{c.flags.length ? ' [' + c.flags.join(', ') + ']' : ''}}`;
  $('detailText').textContent = `Original: ${{c.original_duration_s}}s | Repaired: ${{c.repaired_duration_s}}s | Window: ${{c.start_s}}s to ${{c.end_s}}s | Match score: ${{c.similarity}}`;
  $('decisionText').textContent = decisions[c.bundle_key] || 'Not reviewed yet';
}}

function playB64(b64, label) {{
  storyPlaying = false;
  if (!b64) {{ announce('No audio available for ' + label); return; }}
  player.onended = null;
  player.src = 'data:audio/mpeg;base64,' + b64;
  player.play().catch(() => {{}});
  announce('Playing ' + label);
}}

function playCurrent(kind) {{
  if (!filtered.length) return;
  lastKind = kind;
  const c = filtered[idx];
  if (kind === 'orig') playB64(c.orig_b64, 'original ' + c.clip_id);
  else if (kind === 'ctx') playB64(c.ctx_b64, 'master context ' + c.clip_id);
  else playB64(c.rep_b64, 'repaired ' + c.clip_id);
}}

$('selLang').addEventListener('change', applyFilters);
$('selChar').addEventListener('change', applyFilters);
$('selScene').addEventListener('change', applyFilters);
$('chkSuspicious').addEventListener('change', applyFilters);
$('btnPlayOrig').addEventListener('click', () => playCurrent('orig'));
$('btnPlayRep').addEventListener('click', () => playCurrent('rep'));
$('btnPlayCtx').addEventListener('click', () => playCurrent('ctx'));
$('btnReplay').addEventListener('click', () => playCurrent(lastKind));
$('btnStop').addEventListener('click', () => {{ storyPlaying = false; player.pause(); announce('Stopped'); }});
$('btnPrev').addEventListener('click', () => {{ if (filtered.length) {{ idx = (idx - 1 + filtered.length) % filtered.length; renderClip(); }} }});
$('btnNext').addEventListener('click', () => {{ if (filtered.length) {{ idx = (idx + 1) % filtered.length; renderClip(); }} }});
$('btnMarkOk').addEventListener('click', () => {{
  if (!filtered.length) return;
  decisions[filtered[idx].bundle_key] = 'acceptable';
  saveDecisions();
  renderClip();
  announce('Marked acceptable');
}});
$('btnMarkRegen').addEventListener('click', () => {{
  if (!filtered.length) return;
  decisions[filtered[idx].bundle_key] = 'regenerate';
  saveDecisions();
  renderClip();
  announce('Marked for regeneration');
}});

function buildStorySequence(lang, mode, branchId) {{
  const sceneKey = mode.startsWith('ch1') ? 'ch1' : mode;
  const scene = DATA.scenes[sceneKey];
  if (!scene) return [];
  const pipFirst = mode === 'ch1_pip';
  const ids = [];
  (scene.events || []).forEach((ev) => {{
    if (ev.type === 'dialogue') ids.push(ev.clip);
    else if (ev.type === 'branch_if_pip_first') {{
      const list = pipFirst ? (ev.pipEvents || []) : (ev.otherEvents || []);
      list.forEach((sub) => {{ if (sub.type === 'dialogue') ids.push(sub.clip); }});
    }} else if (ev.type === 'choice') {{
      const opt = (ev.options || []).find((o) => o.id === branchId) || (ev.options || [])[0];
      if (opt) (opt.events || []).forEach((sub) => {{ if (sub.type === 'dialogue') ids.push(sub.clip); }});
    }}
  }});
  const byKey = new Map(DATA.clips.map((c) => [c.bundle_key, c]));
  return ids.map((id) => byKey.get(`${{lang}}|story|${{id}}`)).filter(Boolean);
}}

function playNextStoryClip() {{
  if (!storyPlaying || !storyQueue.length) {{
    storyPlaying = false;
    $('storySeqNow').textContent = 'Story playback finished.';
    return;
  }}
  const clip = storyQueue.shift();
  $('storySeqNow').textContent = `${{clip.character}}: ${{clip.expected_text}}`;
  if (!clip.rep_b64) {{ playNextStoryClip(); return; }}
  player.src = 'data:audio/mpeg;base64,' + clip.rep_b64;
  player.onended = () => playNextStoryClip();
  player.play().catch(() => {{}});
}}

$('btnPlayStorySeq').addEventListener('click', () => {{
  storyQueue = buildStorySequence($('selStoryLang').value, $('selStoryScene').value, $('selStoryBranch').value);
  storyPlaying = true;
  playNextStoryClip();
}});
$('btnStopStorySeq').addEventListener('click', () => {{
  storyPlaying = false;
  player.onended = null;
  player.pause();
  $('storySeqNow').textContent = 'Story playback stopped.';
}});

$('btnExport').addEventListener('click', () => {{
  const payload = {{
    exported_at: new Date().toISOString(),
    decisions,
    regenerate: Object.keys(decisions).filter((k) => decisions[k] === 'regenerate'),
    acceptable: Object.keys(decisions).filter((k) => decisions[k] === 'acceptable'),
  }};
  const txt = JSON.stringify(payload, null, 2);
  $('exportOut').value = txt;
  try {{
    const blob = new Blob([txt], {{ type: 'application/json' }});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'story-audio-review-decisions.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }} catch (_) {{}}
  announce('Exported ' + Object.keys(decisions).length + ' review decisions');
}});

applyFilters();
</script>
</body>
</html>
"""
    atomic_write_text(REVIEW_HTML_PATH, html_doc)
    size_mb = os.path.getsize(REVIEW_HTML_PATH) / (1024 * 1024)
    print(f"Wrote accessible review tool: {REVIEW_HTML_PATH} ({size_mb:.2f} MB)")


def merge_safely(report, inv, include_needs_review=True):
    """Step 11-12: Stage candidate bundle, verify 100% unrelated preservation, and atomically merge."""
    orig_bundle = load_bundle(os.path.join(BACKUP_DIR, "audio_bundle.json"))
    candidate = {
        "sfx": dict(orig_bundle.get("sfx", {})),
        "tts": dict(orig_bundle.get("tts", {})),
    }

    merge_statuses = {STATUS_VERIFIED}
    if include_needs_review:
        merge_statuses.add(STATUS_NEEDS_REVIEW)

    merged_keys = []
    staged_uncertain = []
    bank = load_bank()
    clips_by_id = {c["id"]: c for c in bank["clips"]}

    portable_manifest = {
        "schema_version": 2,
        "processing_version": PROCESSING_VERSION,
        "clips": {},
    }

    for r in report["clips"]:
        bkey = r["bundle_key"]
        lang = r["lang"]
        cid = r["clip_id"]
        c_bank = clips_by_id[cid]
        ch = bank["characters"][c_bank["speaker"]]
        source_fp = sha256_str(json.dumps({
            "id": cid, "lang": lang, "text": c_bank[lang].strip(),
            "voice": ch["voice"], "style": ch["style"],
        }, ensure_ascii=False, sort_keys=True))

        rep_path = os.path.join(REPAIRED_MP3_DIR, f"{lang}_story_{cid}.mp3")
        merged = False
        if r["status"] in merge_statuses and os.path.exists(rep_path):
            with open(rep_path, "rb") as f:
                candidate["tts"][bkey] = base64.b64encode(f.read()).decode("ascii")
            merged_keys.append(bkey)
            merged = True
        else:
            staged_uncertain.append(bkey)

        portable_manifest["clips"][bkey] = {
            "clip_id": cid,
            "lang": lang,
            "voice": r["voice"],
            "source_text_fp": source_fp,
            "synthesis_model": "gemini-3.8-flash-tts",
            "master_sha256": r["master_sha256"],
            "start_s": r["start_s"],
            "end_s": r["end_s"],
            "processing_version": PROCESSING_VERSION,
            "mp3_sha256": r["repaired_mp3_sha256"] if merged else None,
            "validation_status": r["status"],
            "duration_s": r["repaired_duration_s"] if merged else r["original_duration_s"],
        }

    # Strict byte-for-byte check of all 7 SFX and 1,344 unrelated TTS keys
    for k, expected_hash in inv["unrelated_hashes"]["sfx"].items():
        actual_hash = sha256_str(candidate["sfx"].get(k, ""))
        if actual_hash != expected_hash:
            raise RuntimeError(f"Unrelated SFX key {k} changed! Aborting merge.")
    for k, expected_hash in inv["unrelated_hashes"]["tts"].items():
        actual_hash = sha256_str(candidate["tts"].get(k, ""))
        if actual_hash != expected_hash:
            raise RuntimeError(f"Unrelated TTS key {k} changed! Aborting merge.")

    assert len(candidate["sfx"]) == inv["counts"]["sfx"], "SFX count mismatch"
    assert len(candidate["tts"]) == inv["counts"]["total_tts"], "Total TTS count mismatch"

    atomic_write_json(CANDIDATE_BUNDLE_PATH, candidate)
    atomic_write_json(BUNDLE_PATH, candidate)
    atomic_write_json(PORTABLE_MANIFEST_PATH, portable_manifest)

    # Also update audio_cache/story_manifest.json with validation metadata while keeping backward compatibility
    local_man = {"schemaVersion": 2, "clips": {}}
    for bkey, meta in portable_manifest["clips"].items():
        local_man["clips"][bkey] = dict(meta)
        # Only mark sha256 as validated when status is verified or needs_review (never mark broken clips as cached!)
        if meta["validation_status"] in (STATUS_VERIFIED, STATUS_NEEDS_REVIEW):
            local_man["clips"][bkey]["sha256"] = meta["source_text_fp"]
    atomic_write_json(STORY_MANIFEST_PATH, local_man)

    print(
        f"Safe merge complete: {len(merged_keys)} clips merged, {len(staged_uncertain)} staged separately. "
        f"Verified {len(inv['unrelated_hashes']['sfx'])} SFX and {len(inv['unrelated_hashes']['tts'])} unrelated TTS byte-for-byte unchanged."
    )
    return merged_keys, staged_uncertain


def main():
    parser = argparse.ArgumentParser(description="Offline speech-alignment recovery for Hljóðleit story audio.")
    parser.add_argument("--backup", action="store_true", help="Back up current audio state and hash all masters")
    parser.add_argument("--transcribe", action="store_true", help="Transcribe all WAV masters locally via faster-whisper")
    parser.add_argument("--align", action="store_true", help="Align dialogue, refine boundaries, extract MP3s, and classify")
    parser.add_argument("--review-html", action="store_true", help="Generate accessible story-audio-review.html")
    parser.add_argument("--merge", action="store_true", help="Verify unrelated keys and atomically merge validated clips")
    parser.add_argument("--all", action="store_true", help="Run backup, transcribe, align, review-html, and merge")
    parser.add_argument("--model", default="onnx-community/whisper-small_timestamped", help="Local Whisper model ID")
    parser.add_argument("--pad-start", type=float, default=0.08, help="Leading speech padding in seconds")
    parser.add_argument("--pad-end", type=float, default=0.12, help="Trailing speech padding in seconds")
    parser.add_argument("--force-transcribe", action="store_true", help="Re-run local ASR even if transcript cache exists")
    args = parser.parse_args()

    if not any([args.backup, args.transcribe, args.align, args.review_html, args.merge, args.all]):
        parser.print_help()
        return

    inv = create_backup_and_inventory()
    transcripts = None
    report = None

    if args.transcribe or args.align or args.all:
        transcripts = transcribe_masters(inv["masters"], model_name=args.model, force=args.force_transcribe)

    if args.align or args.all:
        report = run_alignment_and_extract(inv, transcripts, pad_start=args.pad_start, pad_end=args.pad_end)
    elif os.path.exists(REPORT_PATH):
        with open(REPORT_PATH, "r", encoding="utf-8") as f:
            report = json.load(f)

    if (args.review_html or args.all) and report:
        build_review_html(report, inv)

    if (args.merge or args.all) and report:
        merge_safely(report, inv, include_needs_review=True)


if __name__ == "__main__":
    main()
