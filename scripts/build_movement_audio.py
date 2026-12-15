"""
Standalone Movement Challenge Audio Validator & Gemini 3.8 TTS Batch Builder
----------------------------------------------------------------------------
Reads scripts/movement_challenges_bank.json (90 trilingual movement challenges + 10 retry hints)
and prepares/synthesizes 44.1 kHz MPEG-1 Layer III MP3 clips merged into audio_cache/audio_bundle.json
under keys "{lang}|mv|{id}".

Usage:
  python scripts/build_movement_audio.py --dry-run      # Validate bank & show exact batch plan (0 API calls)
  python scripts/build_movement_audio.py --synthesize   # Synthesize + slice all missing clips via Gemini 3.8 TTS
  python scripts/build_movement_audio.py --synthesize --langs is
"""

import argparse
import base64
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(SCRIPT_DIR)
BANK_PATH = os.path.join(SCRIPT_DIR, "movement_challenges_bank.json")
AUDIO_DIR = os.path.join(ROOT_DIR, "audio_cache")
MASTERS_DIR = os.path.join(AUDIO_DIR, "movement_masters")
SLICED_DIR = os.path.join(AUDIO_DIR, "movement_sliced")
BUNDLE_PATH = os.path.join(AUDIO_DIR, "audio_bundle.json")

LANGS = ("is", "en", "da")
TTS_MODELS = ("gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts")
AUDIO_TOKENS_PER_SEC = 25.0
SAFETY_MARGIN_TOKENS = 1000
MAX_ITEMS_PER_SLICE_BATCH = 35  # Clean DP-slicer sweet spot well below output token limit
PAUSE_SEPARATOR = " <long pause> <long pause> <long pause> "
EXHAUSTED_MODELS = set()


def load_bank():
    with open(BANK_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def validate_bank(bank):
    errors = []
    valid_tiers = {"easy", "medium", "hard"}
    valid_actions = {"jump", "steps", "turn_left", "turn_right"}
    seen_ids = set()
    seen_texts = {lang: set() for lang in LANGS}

    hints = bank.get("hints", [])
    challenges = bank.get("challenges", [])
    if not hints:
        errors.append("hints array is empty")
    if not challenges:
        errors.append("challenges array is empty")

    for h in hints:
        hid = h.get("id", "")
        if not hid or hid in seen_ids:
            errors.append(f"Invalid or duplicate hint id: {hid}")
        seen_ids.add(hid)
        for lang in LANGS:
            txt = (h.get(lang) or "").strip()
            if len(txt) < 6:
                errors.append(f"Hint {hid}/{lang} is missing or too short")

    tier_counts = {t: 0 for t in valid_tiers}
    action_counts = {a: 0 for a in valid_actions}
    for ch in challenges:
        cid = ch.get("id", "")
        if not cid or cid in seen_ids:
            errors.append(f"Invalid or duplicate challenge id: {cid}")
        seen_ids.add(cid)
        tier = ch.get("tier")
        action = ch.get("action")
        count = ch.get("targetCount")
        calm = ch.get("calmSafe")
        if tier not in valid_tiers:
            errors.append(f"{cid}: invalid tier {tier}")
        else:
            tier_counts[tier] += 1
        if action not in valid_actions:
            errors.append(f"{cid}: invalid action {action}")
        else:
            action_counts[action] += 1
        if not isinstance(count, int) or count < 1 or count > 5:
            errors.append(f"{cid}: targetCount must be int 1..5, got {count}")
        if action in ("turn_left", "turn_right") and count > 3:
            errors.append(f"{cid}: turn targetCount should be 1..3, got {count}")
        if action == "jump" and calm is not False:
            errors.append(f"{cid}: jump challenge must have calmSafe=false")
        if action != "jump" and calm is not True:
            errors.append(f"{cid}: non-jump challenge must have calmSafe=true")
        langs = ch.get("langs", {})
        for lang in LANGS:
            txt = (langs.get(lang) or "").strip()
            if len(txt) < 10:
                errors.append(f"{cid}/{lang}: prompt missing or too short")
            key = txt.lower()
            if key in seen_texts[lang]:
                errors.append(f"{cid}/{lang}: duplicate prompt text: {txt}")
            seen_texts[lang].add(key)
        # Ensure IS/EN/DA texts are distinct
        if langs.get("is") == langs.get("en") or langs.get("da") == langs.get("en") or langs.get("is") == langs.get("da"):
            errors.append(f"{cid}: identical text across languages")

    return errors, tier_counts, action_counts


def collect_lang_items(bank, lang):
    items = []
    for h in bank["hints"]:
        items.append((h["id"], h[lang].strip()))
    for ch in bank["challenges"]:
        items.append((ch["id"], ch["langs"][lang].strip()))
    return items


def estimate_output_audio_tokens(items):
    est_sec = 0.0
    for idx, (_, text) in enumerate(items):
        clean = re.sub(r"<[^>]+>", "", text).strip()
        est_sec += max(3.2, len(clean) / 11.5 + 1.2)
        if idx < len(items) - 1:
            est_sec += 2.2
    return int(est_sec * AUDIO_TOKENS_PER_SEC)


def pack_batches(items, input_budget=7192, output_budget=15384):
    batches = []
    cur = []
    for item in items:
        cand = cur + [item]
        joined = PAUSE_SEPARATOR.join(t for _, t in cand)
        est_out = estimate_output_audio_tokens(cand)
        est_in = len(joined) // 2
        if cur and (len(cand) > MAX_ITEMS_PER_SLICE_BATCH or est_out > output_budget or est_in > input_budget):
            batches.append((cur, est_in, estimate_output_audio_tokens(cur)))
            cur = [item]
        else:
            cur = cand
    if cur:
        joined = PAUSE_SEPARATOR.join(t for _, t in cur)
        batches.append((cur, len(joined) // 2, estimate_output_audio_tokens(cur)))
    return batches


def get_published_tts_limits(model_name="gemini-3.8-flash-tts"):
    api_key = os.environ["GEMINI_API_KEY"]
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}"
    req = urllib.request.Request(url, headers={"x-goog-api-key": api_key})
    with urllib.request.urlopen(req, timeout=20) as resp:
        meta = json.loads(resp.read().decode("utf-8"))
    return int(meta.get("inputTokenLimit", 8192)), int(meta.get("outputTokenLimit", 16384))


def detect_silences(wav_path, noise_db, min_dur):
    cmd = [
        "ffmpeg", "-hide_banner", "-i", wav_path,
        "-af", f"silencedetect=noise={noise_db}dB:d={min_dur}",
        "-f", "null", "-",
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    silences = []
    cur_start = None
    for line in res.stderr.splitlines():
        m_start = re.search(r"silence_start:\s*([0-9.]+)", line)
        m_end = re.search(r"silence_end:\s*([0-9.]+)\s*\|\s*silence_duration:\s*([0-9.]+)", line)
        if m_start:
            cur_start = float(m_start.group(1))
        elif m_end and cur_start is not None:
            silences.append((cur_start, float(m_end.group(1)), float(m_end.group(2))))
            cur_start = None
    return silences


def get_duration(media_path):
    res = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", media_path],
        capture_output=True, text=True, check=True,
    )
    return float(res.stdout.strip())


def run_dp_cut_search(pts, gap_durs, expected_durs, enforce_bounds=True):
    n_segs = len(expected_durs)
    n_pts = len(pts)
    inf = 1e18
    dp = [[inf] * n_pts for _ in range(n_segs + 1)]
    parent = [[-1] * n_pts for _ in range(n_segs + 1)]
    dp[0][0] = 0.0

    for seg in range(1, n_segs + 1):
        exp_d = expected_durs[seg - 1]
        min_d = max(0.8, 0.30 * exp_d) if enforce_bounds else 0.50
        max_d = (2.6 * exp_d + 3.0) if enforce_bounds else 1e9
        j_range = [n_pts - 1] if seg == n_segs else range(seg, n_pts - (n_segs - seg))
        for j in j_range:
            best_cost = inf
            best_i = -1
            for i in range(seg - 1, j):
                if dp[seg - 1][i] >= inf:
                    continue
                seg_dur = pts[j] - pts[i]
                if seg_dur < min_d or seg_dur > max_d:
                    continue
                dur_cost = ((seg_dur - exp_d) / max(1.5, exp_d)) ** 2 * 3.5
                pause_bonus = min(gap_durs[j], 3.0) * 2.8 if seg < n_segs else 0.0
                cand = dp[seg - 1][i] + dur_cost - pause_bonus
                if cand < best_cost:
                    best_cost = cand
                    best_i = i
            dp[seg][j] = best_cost
            parent[seg][j] = best_i

    if dp[n_segs][n_pts - 1] >= inf:
        return None
    cuts = [n_pts - 1]
    cur = n_pts - 1
    for seg in range(n_segs, 0, -1):
        prev = parent[seg][cur]
        cuts.append(prev)
        cur = prev
    cuts.reverse()
    return cuts


def synthesize_batch_wav(lang, batch_idx, voice_cfg, items, master_wav_override=None, preferred_model=None):
    os.makedirs(MASTERS_DIR, exist_ok=True)
    # Content-hash the exact ordered clip keys so resuming after a partial failure never reuses an old batch's WAV
    batch_sig = hashlib.sha256("|".join(k for k, _ in items).encode("utf-8")).hexdigest()[:10]
    master_wav = master_wav_override or os.path.join(MASTERS_DIR, f"{lang}_mv_{batch_sig}_master.wav")
    os.makedirs(os.path.dirname(master_wav), exist_ok=True)
    if os.path.exists(master_wav) and os.path.getsize(master_wav) > 30000:
        print(f"  [Master] Reusing {master_wav} ({os.path.getsize(master_wav) / 1024:.1f} KB)", flush=True)
        return master_wav

    combined_text = PAUSE_SEPARATOR.join(text for _, text in items)
    api_key = os.environ["GEMINI_API_KEY"]
    url = "https://generativelanguage.googleapis.com/v1beta/interactions"

    ordered_models = ([preferred_model] + [m for m in TTS_MODELS if m != preferred_model]) if preferred_model else list(TTS_MODELS)
    models = [m for m in ordered_models if m not in EXHAUSTED_MODELS]
    if not models:
        raise RuntimeError("Daily quota exhausted on all Gemini 3.8 TTS models.")

    audio_b64 = None
    used_model = None
    for model_name in models:
        payload = {
            "model": model_name,
            "input": [{
                "type": "user_input",
                "content": [{
                    "type": "text",
                    "text": combined_text,
                    "annotations": [{"type": "speech_metadata", "style": voice_cfg["style"]}],
                }],
            }],
            "response_format": {"type": "audio"},
            "generation_config": {"speech_config": [{"voice": voice_cfg["name"]}]},
        }
        for attempt in range(3):
            try:
                print(f"  [Gemini 3.8 TTS] {lang} batch#{batch_idx}: {len(items)} clips (voice={voice_cfg['name']}, model={model_name})...", flush=True)
                req = urllib.request.Request(
                    url,
                    data=json.dumps(payload).encode("utf-8"),
                    headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
                )
                with urllib.request.urlopen(req, timeout=240) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                for step in data.get("steps", []):
                    if step.get("type") == "model_output":
                        for part in step.get("content", []):
                            if part.get("type") == "audio" and part.get("data"):
                                audio_b64 = part["data"]
                                used_model = model_name
                                break
                    if audio_b64:
                        break
                if not audio_b64:
                    for out in data.get("outputs", []):
                        if out.get("type") == "audio" and out.get("data"):
                            audio_b64 = out["data"]
                            used_model = model_name
                            break
                if audio_b64:
                    break
            except urllib.error.HTTPError as e:
                body = e.read().decode("utf-8", errors="ignore")
                if e.code == 429:
                    if "PerDay" in body or "Daily" in body or "per day" in body.lower() or "quota" in body.lower():
                        EXHAUSTED_MODELS.add(model_name)
                        break
                    time.sleep(20 * (attempt + 1))
                elif e.code >= 500:
                    time.sleep(6 * (attempt + 1))
                else:
                    raise RuntimeError(f"HTTP {e.code}: {body[:250]}")
        if audio_b64:
            break

    if not audio_b64:
        raise RuntimeError(f"Failed to synthesize {lang} batch#{batch_idx}")

    with open(master_wav, "wb") as f:
        f.write(base64.b64decode(audio_b64))
    print(f"  [Master] Saved {master_wav} ({os.path.getsize(master_wav) / 1024:.1f} KB, model={used_model})", flush=True)
    time.sleep(6.0)
    return master_wav


def slice_batch_to_mp3s(lang, master_wav, items):
    os.makedirs(SLICED_DIR, exist_ok=True)
    n_segs = len(items)
    expected_cuts = n_segs - 1
    total_dur = get_duration(master_wav)

    interior = []
    for noise_db, min_dur, edge in [(-34, 0.20, 0.25), (-32, 0.16, 0.22), (-28, 0.12, 0.20)]:
        silences = detect_silences(master_wav, noise_db=noise_db, min_dur=min_dur)
        interior = [s for s in silences if s[0] > edge and s[1] < total_dur - edge]
        if len(interior) >= expected_cuts:
            break
    if len(interior) < expected_cuts:
        raise RuntimeError(f"Only found {len(interior)} interior pauses in {master_wav} (need {expected_cuts})")

    weights = [max(12, len(text)) for _, text in items]
    total_w = sum(weights)
    est_pause = sum(sorted([g[2] for g in interior], reverse=True)[:expected_cuts])
    active_dur = max(4.0, total_dur - est_pause)
    expected_durs = [active_dur * (w / total_w) for w in weights]

    pts = [0.0] + [0.5 * (s[0] + s[1]) for s in interior] + [total_dur]
    gap_durs = [0.0] + [s[2] for s in interior] + [0.0]
    cuts = run_dp_cut_search(pts, gap_durs, expected_durs, enforce_bounds=True) or run_dp_cut_search(pts, gap_durs, expected_durs, enforce_bounds=False)
    if not cuts:
        raise RuntimeError(f"DP cut alignment failed for {master_wav}")

    out_clips = {}
    for idx, (clip_key, _) in enumerate(items):
        t0 = pts[cuts[idx]]
        t1 = pts[cuts[idx + 1]]
        mp3_path = os.path.join(SLICED_DIR, f"{lang}_mv_{clip_key}.mp3")
        subprocess.run([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-ss", f"{t0:.3f}", "-to", f"{t1:.3f}", "-i", master_wav,
            "-af", "silenceremove=start_periods=1:start_duration=0.05:start_threshold=-40dB:stop_periods=-1:stop_duration=0.25:stop_threshold=-40dB,loudnorm=I=-16:TP=-1.5:LRA=11",
            "-ar", "44100", "-ac", "1", "-b:a", "48k", mp3_path,
        ], check=True)
        with open(mp3_path, "rb") as f:
            out_clips[f"{lang}|mv|{clip_key}"] = base64.b64encode(f.read()).decode("ascii")
    return out_clips


def main():
    parser = argparse.ArgumentParser(description="Validate & synthesize trilingual Movement Challenge clips.")
    parser.add_argument("--dry-run", action="store_true", help="Validate bank & print batch plan (0 API calls).")
    parser.add_argument("--synthesize", action="store_true", help="Synthesize missing clips via Gemini 3.8 TTS.")
    parser.add_argument("--langs", nargs="+", default=list(LANGS), choices=list(LANGS))
    args = parser.parse_args()

    bank = load_bank()
    errors, tier_counts, action_counts = validate_bank(bank)
    if errors:
        print("VALIDATION FAILED:")
        for e in errors:
            print("  -", e)
        sys.exit(1)

    total_per_lang = len(bank["hints"]) + len(bank["challenges"])
    print(f"Bank OK: {len(bank['challenges'])} challenges + {len(bank['hints'])} hints = {total_per_lang} clips/lang ({total_per_lang * 3} total)")
    print(f"  Tiers:   {tier_counts}")
    print(f"  Actions: {action_counts}")

    in_budget, out_budget = 8192 - SAFETY_MARGIN_TOKENS, 16384 - SAFETY_MARGIN_TOKENS
    if args.synthesize and not args.dry_run:
        in_lim, out_lim = get_published_tts_limits(TTS_MODELS[0])
        in_budget = in_lim - SAFETY_MARGIN_TOKENS
        out_budget = out_lim - SAFETY_MARGIN_TOKENS
        print(f"Live published limits: in={in_lim} (budget {in_budget}), out={out_lim} (budget {out_budget})")

    bundle = {"sfx": {}, "tts": {}}
    if os.path.exists(BUNDLE_PATH):
        with open(BUNDLE_PATH, "r", encoding="utf-8") as f:
            bundle = json.load(f)

    total_calls = 0
    for lang in args.langs:
        items = collect_lang_items(bank, lang)
        missing = [(k, txt) for (k, txt) in items if f"{lang}|mv|{k}" not in bundle.get("tts", {})]
        batches = pack_batches(missing, in_budget, out_budget)
        total_calls += len(batches)
        print(f"  [{lang}] {len(missing)}/{len(items)} clips to synthesize -> {len(batches)} API call(s):")
        for bi, (b_items, est_in, est_out) in enumerate(batches):
            print(f"     batch #{bi}: {len(b_items)} clips (est_in~{est_in} tok, est_out~{est_out} tok / {out_budget})")
            if args.synthesize and not args.dry_run:
                wav = synthesize_batch_wav(lang, bi, bank["voice"], b_items)
                clips = slice_batch_to_mp3s(lang, wav, b_items)
                bundle.setdefault("tts", {}).update(clips)
                tmp = BUNDLE_PATH + ".tmp"
                with open(tmp, "w", encoding="utf-8") as f:
                    json.dump(bundle, f, ensure_ascii=False, separators=(",", ":"))
                os.replace(tmp, BUNDLE_PATH)
                print(f"     merged +{len(clips)} clips into audio_bundle.json (total TTS: {len(bundle['tts'])})", flush=True)

    print(f"Planned total Gemini 3.8 TTS API calls: {total_calls}")


if __name__ == "__main__":
    main()
