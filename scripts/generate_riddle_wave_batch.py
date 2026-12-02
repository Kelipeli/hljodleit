"""
Gemini 3.8 Batched Riddle Generator + Token-Budgeted TTS Slicer for SoundSeekers (Hljóðleit)
--------------------------------------------------------------------------------------------
1. Loads existing riddles from index.html and any unfinished riddles from scripts/expand_riddles_gemini.py.
2. Uses Gemini 3.8 Flash (Interactions API) to generate brand-new, blind-friendly, kid-safe riddles
   in Icelandic (is), English (en), and Danish (da) with zero duplicates against existing answers.
3. Queries live published token limits for gemini-3.8-flash-tts (inputTokenLimit=8192, outputTokenLimit=16384),
   packs riddles one after another up to (published_limit - 1000) tokens per request, generates one
   master WAV per packed batch, slices it into verified 44.1kHz MPEG-1 Layer III MP3 chunks using
   silence detection + global DP duration alignment, and merges them into audio_cache/audio_bundle.json
   and index.html.

Usage:
  python scripts/generate_riddle_wave_batch.py --generate-text
  python scripts/generate_riddle_wave_batch.py --synthesize --langs is --creatures cricket
  python scripts/generate_riddle_wave_batch.py --synthesize
  python scripts/generate_riddle_wave_batch.py --apply-to-html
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

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(SCRIPT_DIR)
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from build_movement_audio import (
    AUDIO_DIR,
    EXHAUSTED_MODELS,
    LANGS,
    detect_silences,
    get_duration,
    run_dp_cut_search,
)

MASTERS_DIR = os.path.join(AUDIO_DIR, "gemini_masters")
SLICED_DIR = os.path.join(AUDIO_DIR, "gemini_sliced")
CREATURE_ORDER = ("cricket", "frog", "chime", "owl", "puffin", "fox", "bee")
STYLES = {
    "cricket": {"voice": "Puck", "style": "Cheerful playful meadow cricket voice"},
    "frog": {"voice": "Fenrir", "style": "Goofy friendly pond frog voice"},
    "chime": {"voice": "Aoede", "style": "Gentle magical wind-chime fairy voice"},
    "owl": {"voice": "Charon", "style": "Cozy wise forest owl voice"},
    "puffin": {"voice": "Kore", "style": "Plucky seaside puffin voice"},
    "fox": {"voice": "Leda", "style": "Clever woodland fox voice"},
    "bee": {"voice": "Zephyr", "style": "Zippy sunny garden bee voice"},
}
WAVES = {}

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BUNDLE_PATH = os.path.join(ROOT_DIR, AUDIO_DIR, "audio_bundle.json")
PLAN_PATH = os.path.join(ROOT_DIR, AUDIO_DIR, "new_riddles_batch_plan.json")
STATE_PATH = os.path.join(ROOT_DIR, AUDIO_DIR, "new_riddles_batch_state.json")
INDEX_HTML_PATH = os.path.join(ROOT_DIR, "index.html")

TTS_MODELS = ("gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts")
TEXT_MODEL = "gemini-3.8-flash"
AUDIO_TOKENS_PER_SEC = 25.0
SAFETY_MARGIN_TOKENS = 1000
PAUSE_SEPARATOR = " <long pause> <long pause> <long pause> "

CREATURE_THEMES = {
    "cricket": "cheerful meadow cricket (sounds, backyard nature, everyday kid objects, playful springy tone; Icelandic catchphrase like 'Krí-krí!', English 'Chirp-chirp!', Danish 'Krik-krik!')",
    "frog": "goofy pond frog (water, ponds, weather, animals, playful splashing tone; Icelandic 'Kvakk!', English 'Ribbit!', Danish 'Kvæk!')",
    "chime": "magical wind-chime fairy (music, wind, sky, light, air, soft chimes; Icelandic 'Kling-kling!', English 'Ting-aling!', Danish 'Kling-kling!')",
    "owl": "cozy wise forest owl (nighttime, home, cozy things, bedtime, nature, clever riddles; Icelandic 'Ú-hú!', English 'Hoot-hoot!', Danish 'U-hu!')",
    "puffin": "plucky Icelandic seaside puffin (ocean, boats, beaches, coastal animals, travel; Icelandic 'Lundi hér!', English 'Ahoy!', Danish 'Ohøj!')",
    "fox": "clever woodland fairy-fox (forest, clothes, tools, household items, clever wordplay; Icelandic 'Refur hér!', English 'Foxy riddle!', Danish 'Rævegåde!')",
    "bee": "zippy garden honey-bee (fruits, food, garden plants, kitchen items, sweet sunny cheer; Icelandic 'Bzzzz!', English 'Buzz-buzz!', Danish 'Bzzzz!')",
}


def load_json(path, default):
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    return default


def save_json_atomic(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def save_json_compact_atomic(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def load_existing_creatures_from_html():
    """Parse current CREATURES array via Node so we get exact existing keys and answers."""
    node_code = (
        "const fs=require('fs');"
        "const html=fs.readFileSync('index.html','utf8');"
        "const m=html.match(/const CREATURES = (\\[[\\s\\S]*?\\n      \\]);/);"
        "const CREATURES=eval(m[1]);"
        "console.log(JSON.stringify(CREATURES.map(c=>({id:c.id,riddles:c.riddles}))));"
    )
    res = subprocess.run(["node", "-e", node_code], cwd=ROOT_DIR, capture_output=True, text=True, check=True)
    return json.loads(res.stdout)


def get_published_tts_limits(model_name="gemini-3.8-flash-tts"):
    api_key = os.environ["GEMINI_API_KEY"]
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}"
    req = urllib.request.Request(url, headers={"x-goog-api-key": api_key})
    with urllib.request.urlopen(req, timeout=20) as resp:
        meta = json.loads(resp.read().decode("utf-8"))
    in_lim = int(meta.get("inputTokenLimit", 8192))
    out_lim = int(meta.get("outputTokenLimit", 16384))
    return in_lim, out_lim


def count_tts_input_tokens(model_name, text):
    api_key = os.environ["GEMINI_API_KEY"]
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:countTokens"
    payload = {"contents": [{"parts": [{"text": text}]}]}
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    return int(data.get("totalTokens", len(text) // 3))


def estimate_output_audio_tokens(lines):
    """Conservative upper-bound estimate of generated audio tokens (25 tok/sec).
    Each spoken riddle averages ~12 chars/sec (~8-10s) plus ~2.4s for triple <long pause>.
    """
    est_sec = 0.0
    for idx, (_, text) in enumerate(lines):
        clean = re.sub(r"<[^>]+>", "", text).strip()
        tags = len(re.findall(r"<[^>]+>", text))
        # Conservative slow expressive delivery (~11 chars/sec + 0.6s per vocal tag + 1.5s margin)
        est_sec += max(4.5, len(clean) / 11.0 + tags * 0.6 + 1.5)
        if idx < len(lines) - 1:
            est_sec += 2.4
    return int(est_sec * AUDIO_TOKENS_PER_SEC)


def pack_lines_by_token_budget(model_name, lines, input_budget, output_budget):
    """Pack riddles sequentially into batches staying under (published_limit - 1000) for BOTH input & output tokens."""
    batches = []
    cur = []
    for item in lines:
        cand = cur + [item]
        joined = PAUSE_SEPARATOR.join(t for _, t in cand)
        est_out = estimate_output_audio_tokens(cand)
        # Quick heuristic first, verify exact input tokens via API when close or finalizing
        est_in = len(joined) // 2
        if cur and (est_out > output_budget or est_in > input_budget):
            batches.append(cur)
            cur = [item]
        else:
            cur = cand
    if cur:
        batches.append(cur)

    # Verify exact API countTokens for each batch; split in half if exact count ever exceeds input_budget
    verified = []
    queue = list(batches)
    while queue:
        batch = queue.pop(0)
        joined = PAUSE_SEPARATOR.join(t for _, t in batch)
        exact_in = count_tts_input_tokens(model_name, joined)
        est_out = estimate_output_audio_tokens(batch)
        if exact_in > input_budget and len(batch) > 1:
            mid = len(batch) // 2
            queue.insert(0, batch[mid:])
            queue.insert(0, batch[:mid])
            continue
        verified.append((batch, exact_in, est_out))
    return verified


def shuffle_choices_deterministically(key, cid, langs_dict):
    """Ensure correct answer is spread evenly across slots 0, 1, 2 (identical index across is/en/da)."""
    h = int(hashlib.sha256(f"{cid}:{key}".encode("utf-8")).hexdigest()[:8], 16)
    target_idx = h % 3
    if target_idx == 0:
        return 0, langs_dict
    out = {}
    for lang, entry in langs_dict.items():
        ch = list(entry["choices"])
        # Original correct answer is at index 0; swap index 0 with target_idx
        ch[0], ch[target_idx] = ch[target_idx], ch[0]
        out[lang] = {**entry, "choices": ch}
    return target_idx, out


def call_gemini_text_for_riddles(cid, count_per_tier, existing_answers_en):
    """Generate brand-new trilingual kid-friendly riddles via Gemini 3.8 Flash Interactions API."""
    api_key = os.environ["GEMINI_API_KEY"]
    url = "https://generativelanguage.googleapis.com/v1beta/interactions"
    theme = CREATURE_THEMES[cid]
    avoid_list = ", ".join(sorted(existing_answers_en)[:180])

    prompt = f"""You are writing joyful, clever children's riddles (ages 6 to 12) for a 3D-audio game for blind and low-vision kids called Hljóðleit / SoundSeekers.
Character: {cid} — {theme}.

Generate EXACTLY {count_per_tier * 3} brand-new, completely unique riddles:
- {count_per_tier} with diff="easy" (short, concrete, ages 6-8)
- {count_per_tier} with diff="medium" (fun everyday logic, ages 8-10)
- {count_per_tier} with diff="hard" (classic clever brain-teasers, ages 10-12)

CRITICAL QUALITY RULES:
1. Blind & low-vision friendly: focus on sound, touch, smell, taste, motion, weather, function, and story clues (never rely ONLY on color).
2. ZERO overlap with any of these already-used answers (or close synonyms): {avoid_list}.
3. Every riddle must have natural, idiomatic Icelandic ("is"), English ("en"), and Danish ("da") translations of the SAME riddle and SAME 3 choices.
4. For every language, put the CORRECT answer FIRST in "choices" (index 0) and 2 plausible fun wrong answers at index 1 and 2 (my script will shuffle consistently across languages).
5. "q" is clean display/screen-reader text ending with "Hvað er ég?" / "Hver er ég?" (is), "What am I?" (en), "Hvad er jeg?" (da).
6. "spoken" is the expressive TTS script: start with 1 short vocal tag (<giggle>, <chuckle>, <gasp>, or <laugh>) + a tiny 2-3 word creature greeting + the riddle text. NEVER put <pause>, <short pause>, or <long pause> inside "spoken". Keep each "spoken" line concise (110 to 175 characters).

Return ONLY valid JSON matching this exact schema (no markdown fences):
{{
  "riddles": [
    {{
      "diff": "easy",
      "is": {{"spoken": "...", "q": "...", "choices": ["Correct", "Wrong1", "Wrong2"]}},
      "en": {{"spoken": "...", "q": "...", "choices": ["Correct", "Wrong1", "Wrong2"]}},
      "da": {{"spoken": "...", "q": "...", "choices": ["Correct", "Wrong1", "Wrong2"]}}
    }}
  ]
}}"""

    payload = {
        "model": TEXT_MODEL,
        "input": prompt,
        "generation_config": {"temperature": 0.9},
        "response_format": {
            "type": "text",
            "mime_type": "application/json",
            "schema": {
                "type": "object",
                "properties": {
                    "riddles": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "diff": {"type": "string", "enum": ["easy", "medium", "hard"]},
                                "is": {
                                    "type": "object",
                                    "properties": {
                                        "spoken": {"type": "string"},
                                        "q": {"type": "string"},
                                        "choices": {"type": "array", "items": {"type": "string"}},
                                    },
                                    "required": ["spoken", "q", "choices"],
                                },
                                "en": {
                                    "type": "object",
                                    "properties": {
                                        "spoken": {"type": "string"},
                                        "q": {"type": "string"},
                                        "choices": {"type": "array", "items": {"type": "string"}},
                                    },
                                    "required": ["spoken", "q", "choices"],
                                },
                                "da": {
                                    "type": "object",
                                    "properties": {
                                        "spoken": {"type": "string"},
                                        "q": {"type": "string"},
                                        "choices": {"type": "array", "items": {"type": "string"}},
                                    },
                                    "required": ["spoken", "q", "choices"],
                                },
                            },
                            "required": ["diff", "is", "en", "da"],
                        },
                    }
                },
                "required": ["riddles"],
            },
        },
    }

    text_models = ("gemini-3.1-pro-preview", "gemini-3.8-flash")
    for model_name in text_models:
        payload["model"] = model_name
        for attempt in range(2):
            try:
                req = urllib.request.Request(
                    url,
                    data=json.dumps(payload).encode("utf-8"),
                    headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
                )
                with urllib.request.urlopen(req, timeout=120) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                text_out = ""
                for step in data.get("steps", []):
                    if step.get("type") == "model_output":
                        for part in step.get("content", []):
                            if part.get("type") == "text" and part.get("text"):
                                text_out += part["text"]
                text_out = text_out.strip()
                if text_out.startswith("```"):
                    text_out = re.sub(r"^```[a-zA-Z]*\s*|\s*```$", "", text_out).strip()
                parsed = json.loads(text_out)
                print(f"  [Text Gen] Generated {len(parsed['riddles'])} riddles for {cid} via {model_name}", flush=True)
                return parsed["riddles"]
            except urllib.error.HTTPError as e:
                body = e.read().decode("utf-8", errors="ignore")[:240]
                print(f"  [Text Gen] {model_name} attempt {attempt + 1} HTTP {e.code} for {cid}: {body}", flush=True)
                if e.code == 503:
                    break  # immediately fall back to next model on high-demand 503
                time.sleep(4 * (attempt + 1))
            except Exception as e:
                print(f"  [Text Gen] {model_name} attempt {attempt + 1} failed for {cid}: {e}", flush=True)
                time.sleep(4 * (attempt + 1))
    raise RuntimeError(f"Failed generating text riddles for {cid}")


def build_riddle_plan(count_per_tier=4, force_regen=False):
    existing_creatures = load_existing_creatures_from_html()
    existing_by_cid = {}
    existing_answers_en = set()
    for c in existing_creatures:
        cid = c["id"]
        keys = set()
        for tier in ("easy", "medium", "hard"):
            for r in c["riddles"]["en"][tier]:
                keys.add(r["key"])
                ans = r["choices"][r["correct"]].strip().lower()
                existing_answers_en.add(re.sub(r"^(a |an |the )", "", ans))
        existing_by_cid[cid] = keys

    plan = load_json(PLAN_PATH, {"creatures": {}}) if not force_regen else {"creatures": {}}

    for cid in CREATURE_ORDER:
        if cid in plan["creatures"] and len(plan["creatures"][cid]) >= 12:
            print(f"[Plan] Reusing {cid} ({len(plan['creatures'][cid])} planned riddles)")
            for item in plan["creatures"][cid]:
                ans = item["langs"]["en"]["choices"][item["correct"]].strip().lower()
                existing_answers_en.add(re.sub(r"^(a |an |the )", "", ans))
            continue

        entries = []
        used_keys = set(existing_by_cid[cid])

        # 1. Include any already-written unfinished riddles from expand_riddles_gemini.py Waves 2 & 3
        for wave_num in sorted(WAVES.keys()):
            for (r_key, diff, correct_idx, lang_map) in WAVES[wave_num].get(cid, []):
                if r_key in used_keys:
                    continue
                langs_dict = {
                    lang: {
                        "spoken": re.sub(r"<(short|long)\s+pause>", "", lang_map[lang][0]).strip(),
                        "q": lang_map[lang][1].strip(),
                        "choices": list(lang_map[lang][2]),
                    }
                    for lang in LANGS
                }
                # Ensure correct_idx is 0 before shuffling
                if correct_idx != 0:
                    for lang in LANGS:
                        ch = langs_dict[lang]["choices"]
                        ch[0], ch[correct_idx] = ch[correct_idx], ch[0]
                shuf_idx, langs_shuf = shuffle_choices_deterministically(r_key, cid, langs_dict)
                ans = langs_dict["en"]["choices"][0].strip().lower()
                existing_answers_en.add(re.sub(r"^(a |an |the )", "", ans))
                used_keys.add(r_key)
                entries.append({"key": r_key, "diff": diff, "correct": shuf_idx, "langs": langs_shuf})

        # 2. Generate brand-new riddles via Gemini 3.8 Flash
        print(f"[Plan] Asking {TEXT_MODEL} for +{count_per_tier * 3} brand-new unique riddles for {cid}...", flush=True)
        generated = call_gemini_text_for_riddles(cid, count_per_tier, existing_answers_en)

        # Find next sequential key index per tier
        def next_key(diff):
            prefix = {"easy": "r", "medium": "m", "hard": "h"}[diff]
            n = 0
            while f"{prefix}{n}" in used_keys:
                n += 1
            k = f"{prefix}{n}"
            used_keys.add(k)
            return k

        added_gen = 0
        for item in generated:
            diff = item["diff"]
            if diff not in ("easy", "medium", "hard"):
                continue
            if any(len(item[l]["choices"]) != 3 for l in LANGS):
                continue
            ans_en = re.sub(r"^(a |an |the )", "", item["en"]["choices"][0].strip().lower())
            if not ans_en or ans_en in existing_answers_en:
                print(f"  [Skip dup] {cid} duplicate answer: {ans_en}")
                continue
            existing_answers_en.add(ans_en)
            r_key = next_key(diff)
            langs_dict = {
                lang: {
                    "spoken": re.sub(r"<(short|long)\s+pause>", "", item[lang]["spoken"]).strip(),
                    "q": item[lang]["q"].strip(),
                    "choices": [c.strip() for c in item[lang]["choices"][:3]],
                }
                for lang in LANGS
            }
            shuf_idx, langs_shuf = shuffle_choices_deterministically(r_key, cid, langs_dict)
            entries.append({"key": r_key, "diff": diff, "correct": shuf_idx, "langs": langs_shuf})
            added_gen += 1

        plan["creatures"][cid] = entries
        save_json_atomic(PLAN_PATH, plan)
        print(f"[Plan] Saved {cid}: {len(entries)} total new riddles ({added_gen} freshly generated)", flush=True)
        time.sleep(1.5)

    total_new = sum(len(v) for v in plan["creatures"].values())
    print(f"[Plan DONE] Total planned new unique riddles across 7 creatures: {total_new} ({total_new * 3} clips)")
    return plan


def generate_batch_master_wav(lang, cid, batch_idx, spec, lines_list, exact_in, est_out, preferred_model="gemini-3.8-flash-tts"):
    os.makedirs(MASTERS_DIR, exist_ok=True)
    master_wav = os.path.join(MASTERS_DIR, f"{lang}_{cid}_megabatch{batch_idx}_master.wav")
    if os.path.exists(master_wav) and os.path.getsize(master_wav) > 30000:
        print(f"  [Master] Reusing {master_wav} ({os.path.getsize(master_wav) / 1024:.1f} KB)", flush=True)
        return master_wav, "cached"

    combined_text = PAUSE_SEPARATOR.join(text for _, text in lines_list)
    api_key = os.environ["GEMINI_API_KEY"]
    url = "https://generativelanguage.googleapis.com/v1beta/interactions"

    models = [preferred_model] + [m for m in TTS_MODELS if m != preferred_model]
    models = [m for m in models if m not in EXHAUSTED_MODELS]
    if not models:
        raise RuntimeError("Daily quota exhausted on all Gemini 3.8 TTS models.")

    data = None
    used_model = None
    for model_name in models:
        payload = {
            "model": model_name,
            "input": [{
                "type": "user_input",
                "content": [{
                    "type": "text",
                    "text": combined_text,
                    "annotations": [{
                        "type": "speech_metadata",
                        "style": spec["style"] + ", pausing cleanly and silently between each separate riddle take"
                    }]
                }]
            }],
            "response_format": {"type": "audio"},
            "generation_config": {
                "speech_config": [{"voice": spec["voice"]}]
            }
        }
        for attempt in range(3):
            try:
                print(
                    f"  [Gemini 3.8 TTS] {lang}/{cid} batch#{batch_idx}: {len(lines_list)} riddles "
                    f"(in={exact_in} tok, est_out={est_out} tok, voice={spec['voice']}, model={model_name})...",
                    flush=True,
                )
                req = urllib.request.Request(
                    url,
                    data=json.dumps(payload).encode("utf-8"),
                    headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
                )
                with urllib.request.urlopen(req, timeout=240) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                used_model = model_name
                break
            except urllib.error.HTTPError as e:
                body = ""
                try:
                    body = e.read().decode("utf-8", errors="ignore")
                except Exception:
                    pass
                if e.code == 429:
                    low = body.lower()
                    if "perday" in low or "per day" in low or "daily" in low or "limit: 0" in low:
                        print(f"  [Gemini TTS] Daily quota reached on {model_name}; falling back...", flush=True)
                        EXHAUSTED_MODELS.add(model_name)
                        break
                    wait = 20 * (attempt + 1)
                    print(f"  [Gemini TTS] RPM 429 on {model_name}, sleeping {wait}s...", flush=True)
                    time.sleep(wait)
                    continue
                if e.code in (500, 502, 503, 504) and attempt < 2:
                    time.sleep(12 * (attempt + 1))
                    continue
                raise RuntimeError(f"HTTP {e.code} on {model_name}: {body[:300]}")
        if data is not None:
            break

    if data is None:
        raise RuntimeError(f"Quota exhausted generating {lang}/{cid} batch#{batch_idx}")

    usage = data.get("usage") or {}
    audio_b64 = None
    for step in data.get("steps", []):
        if step.get("type") == "model_output":
            for part in step.get("content", []):
                if part.get("type") == "audio" and part.get("data"):
                    audio_b64 = part["data"]
    if not audio_b64:
        raise RuntimeError(f"No audio returned for {lang}/{cid} batch#{batch_idx}")

    with open(master_wav, "wb") as f:
        f.write(base64.b64decode(audio_b64))
    dur = get_duration(master_wav)
    print(
        f"  [Master] Saved {master_wav} ({os.path.getsize(master_wav) / 1024:.1f} KB, "
        f"{dur:.1f}s, model={used_model}, usage={usage})",
        flush=True,
    )
    time.sleep(6.0)
    return master_wav, used_model


def slice_batch_wav(lang, cid, master_wav, line_specs):
    """Slice a long multi-riddle WAV into verified 44.1kHz MPEG-1 Layer III MP3 clips (32k mono)."""
    n_segs = len(line_specs)
    expected_cuts = n_segs - 1
    total_dur = get_duration(master_wav)

    interior = []
    # Start with finer silence candidates (-34dB, 0.20s) so the global DP aligner never misses a 0.35s boundary
    for noise_db, min_dur, edge in [(-34, 0.20, 0.25), (-30, 0.14, 0.20), (-26, 0.10, 0.18)]:
        silences = detect_silences(master_wav, noise_db=noise_db, min_dur=min_dur)
        interior = [s for s in silences if s[0] > edge and s[1] < total_dur - edge]
        if len(interior) >= expected_cuts:
            break

    if len(interior) < expected_cuts:
        raise RuntimeError(f"Only found {len(interior)} pauses in {master_wav} (need {expected_cuts})")

    weights = []
    for _, text in line_specs:
        spoken_len = len(re.sub(r"<[^>]+>", "", text).strip())
        tag_count = len(re.findall(r"<[^>]+>", text))
        weights.append(spoken_len + 16 * tag_count)
    total_w = sum(weights)

    est_pause_total = sum(sorted([g[2] for g in interior], reverse=True)[:expected_cuts])
    active_dur = max(5.0, total_dur - est_pause_total)
    expected_durs = [active_dur * (w / total_w) for w in weights]

    pts = [0.0] + [(g[0] + g[1]) / 2.0 for g in interior] + [total_dur]
    gap_durs = [0.0] + [g[2] for g in interior] + [0.0]

    cut_indices = run_dp_cut_search(pts, gap_durs, expected_durs, enforce_bounds=True)
    if cut_indices is None:
        print(f"  [Slicer] Relaxing duration bounds for {lang}/{cid}...", flush=True)
        cut_indices = run_dp_cut_search(pts, gap_durs, expected_durs, enforce_bounds=False)
    if cut_indices is None:
        raise RuntimeError(f"DP slicer could not align {n_segs} segments in {master_wav}")

    out_clips = {}
    os.makedirs(SLICED_DIR, exist_ok=True)
    print(f"  {'Key':<6} {'Range':<16} {'Clip':>6} {'Exp':>6} {'Gap':>6} {'Bytes':>7}")
    for idx, (line_key, _) in enumerate(line_specs):
        i0, i1 = cut_indices[idx], cut_indices[idx + 1]
        t0, t1 = pts[i0], pts[i1]
        out_mp3 = os.path.join(SLICED_DIR, f"{lang}_{cid}_{line_key}.mp3")
        af = "silenceremove=start_periods=1:start_threshold=-42dB:stop_periods=-1:stop_duration=0.25:stop_threshold=-42dB,loudnorm=I=-16:TP=-1.5:LRA=11"
        subprocess.run([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-ss", f"{t0:.3f}", "-to", f"{t1:.3f}",
            "-i", master_wav,
            "-ac", "1", "-ar", "44100", "-af", af, "-b:a", "32k",
            "-id3v2_version", "3", "-write_xing", "0", out_mp3
        ], check=True)
        clip_dur = get_duration(out_mp3)
        gap_after = gap_durs[i1] if idx < n_segs - 1 else 0.0
        size_b = os.path.getsize(out_mp3)
        if clip_dur < 1.5 or size_b < 2000:
            raise RuntimeError(f"Suspicious clip {out_mp3}: dur={clip_dur:.2f}s size={size_b}B")
        print(f"  {line_key:<6} {t0:6.2f}s–{t1:6.2f}s  {clip_dur:5.2f}s {expected_durs[idx]:5.2f}s {gap_after:5.2f}s {size_b:7d}")
        with open(out_mp3, "rb") as f:
            raw = f.read()
        out_clips[f"{lang}|{cid}|{line_key}"] = base64.b64encode(raw).decode("ascii")
    return out_clips


def synthesize_planned_riddles(langs, creatures, model_name="gemini-3.8-flash-tts"):
    plan = load_json(PLAN_PATH, None)
    if not plan or not plan.get("creatures"):
        raise RuntimeError(f"No plan found at {PLAN_PATH}. Run --generate-text first.")

    in_lim, out_lim = get_published_tts_limits(model_name)
    in_budget = max(1000, in_lim - SAFETY_MARGIN_TOKENS)
    out_budget = max(2000, out_lim - SAFETY_MARGIN_TOKENS)
    print(
        f"[Budget] {model_name} published limits: input={in_lim}, output={out_lim} "
        f"-> target budgets (limit - {SAFETY_MARGIN_TOKENS}): input<={in_budget}, output<={out_budget} tokens (~{out_budget / AUDIO_TOKENS_PER_SEC:.0f}s)",
        flush=True,
    )

    bundle = load_json(BUNDLE_PATH, {"sfx": {}, "tts": {}})
    state = load_json(STATE_PATH, {"completed_creatures": []})

    for cid in creatures:
        entries = plan["creatures"].get(cid, [])
        if not entries:
            continue
        spec = STYLES[cid]
        pending_clips = {}
        all_langs_done = True

        for lang in langs:
            missing_entries = [e for e in entries if not bundle["tts"].get(f"{lang}|{cid}|{e['key']}")]
            if not missing_entries:
                print(f"[Synth] Skipping {lang}/{cid} (all {len(entries)} clips already in bundle)", flush=True)
                continue

            line_specs = [(e["key"], e["langs"][lang]["spoken"]) for e in missing_entries]
            batches = pack_lines_by_token_budget(model_name, line_specs, in_budget, out_budget)
            print(f"[Synth] {lang}/{cid}: {len(line_specs)} riddles packed into {len(batches)} request(s)", flush=True)

            for b_idx, (batch_lines, exact_in, est_out) in enumerate(batches):
                master_wav, _ = generate_batch_master_wav(lang, cid, b_idx, spec, batch_lines, exact_in, est_out, preferred_model=model_name)
                sliced = slice_batch_wav(lang, cid, master_wav, batch_lines)
                pending_clips.update(sliced)

        if pending_clips:
            bundle["tts"].update(pending_clips)
            save_json_compact_atomic(BUNDLE_PATH, bundle)
            print(
                f"[Synth] Saved +{len(pending_clips)} clips for {cid} -> total TTS={len(bundle['tts'])} "
                f"({os.path.getsize(BUNDLE_PATH) / (1024 * 1024):.2f} MB)",
                flush=True,
            )

        # Mark creature complete only if ALL 3 languages have all clips in bundle
        all_present = all(
            bundle["tts"].get(f"{l}|{cid}|{e['key']}")
            for l in LANGS
            for e in entries
        )
        if all_present and cid not in state["completed_creatures"]:
            state["completed_creatures"].append(cid)
            save_json_atomic(STATE_PATH, state)


def js_str(s):
    return json.dumps(s, ensure_ascii=False)


def apply_completed_riddles_to_html():
    """Insert all completed 3-language riddles from PLAN_PATH into index.html cleanly (idempotent)."""
    plan = load_json(PLAN_PATH, None)
    bundle = load_json(BUNDLE_PATH, {"sfx": {}, "tts": {}})
    if not plan or not plan.get("creatures"):
        raise RuntimeError(f"Missing {PLAN_PATH}")

    existing_creatures = load_existing_creatures_from_html()
    existing_keys_by_cid = {}
    for c in existing_creatures:
        ks = set()
        for tier in ("easy", "medium", "hard"):
            for r in c["riddles"]["is"][tier]:
                ks.add(r["key"])
        existing_keys_by_cid[c["id"]] = ks

    with open(INDEX_HTML_PATH, "r", encoding="utf-8") as f:
        html = f.read()

    c_start = html.index("const CREATURES = [")
    c_end = html.index("const LEVEL_CONFIGS =", c_start)
    creatures_block = html[c_start:c_end]

    inserted_riddles = 0
    for cid in CREATURE_ORDER:
        entries = plan["creatures"].get(cid, [])
        ready = [
            e for e in entries
            if e["key"] not in existing_keys_by_cid.get(cid, set())
            and all(bundle["tts"].get(f"{l}|{cid}|{e['key']}") for l in LANGS)
        ]
        if not ready:
            continue

        # Locate this creature's slice inside creatures_block
        cid_marker = f"id: '{cid}'"
        pos = creatures_block.index(cid_marker)
        next_pos = len(creatures_block)
        for other in CREATURE_ORDER:
            if other == cid:
                continue
            m = creatures_block.find(f"id: '{other}'", pos + 10)
            if m != -1 and m < next_pos:
                next_pos = m

        sub = creatures_block[pos:next_pos]

        for lang in LANGS:
            # Find the lang block inside riddles: { is: { ... }, en: { ... }, da: { ... } }
            lang_m = re.search(rf"\b{lang}:\s*\{{", sub)
            if not lang_m:
                raise RuntimeError(f"Could not find {lang} block for {cid}")
            lang_start = lang_m.start()
            # Find where this lang block ends (next lang or closing brace of riddles)
            next_lang_pos = len(sub)
            for other_l in LANGS:
                if other_l == lang:
                    continue
                om = re.search(rf"\b{other_l}:\s*\{{", sub[lang_start + 5:])
                if om and (lang_start + 5 + om.start()) < next_lang_pos:
                    next_lang_pos = lang_start + 5 + om.start()
            lang_sub = sub[lang_start:next_lang_pos]

            for tier in ("easy", "medium", "hard"):
                tier_items = [e for e in ready if e["diff"] == tier]
                if not tier_items:
                    continue
                # Match the tier array: `tier: [ ... ]`
                tm = re.search(rf"({tier}:\s*\[)([\s\S]*?)(\n\s*\])", lang_sub)
                if not tm:
                    raise RuntimeError(f"Could not find {cid}.{lang}.{tier} array")
                body = tm.group(2)
                indent = "                "
                new_lines = []
                for e in tier_items:
                    le = e["langs"][lang]
                    ch_str = "[" + ", ".join(js_str(c) for c in le["choices"]) + "]"
                    new_lines.append(
                        f"{indent}{{ key: '{e['key']}', q: {js_str(le['q'])}, choices: {ch_str}, correct: {e['correct']} }}"
                    )
                sep = ",\n" if body.rstrip().endswith("}") else "\n"
                replacement = tm.group(1) + body.rstrip() + sep + ",\n".join(new_lines) + tm.group(3)
                lang_sub = lang_sub[:tm.start()] + replacement + lang_sub[tm.end():]

            sub = sub[:lang_start] + lang_sub + sub[next_lang_pos:]

        creatures_block = creatures_block[:pos] + sub + creatures_block[next_pos:]
        inserted_riddles += len(ready)
        print(f"[HTML] Added +{len(ready)} riddles to {cid} (is/en/da)", flush=True)

    if inserted_riddles > 0:
        new_html = html[:c_start] + creatures_block + html[c_end:]
        with open(INDEX_HTML_PATH, "w", encoding="utf-8", newline="") as f:
            f.write(new_html)
        print(f"[HTML DONE] Inserted {inserted_riddles} new unique riddles across all 3 languages into index.html!")
    else:
        print("[HTML DONE] No new completed riddles to insert.")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--generate-text", action="store_true")
    parser.add_argument("--count-per-tier", type=int, default=4, help="Fresh Gemini riddles per tier per creature (x3 tiers)")
    parser.add_argument("--force-regen", action="store_true")
    parser.add_argument("--synthesize", action="store_true")
    parser.add_argument("--langs", nargs="+", default=list(LANGS), choices=list(LANGS))
    parser.add_argument("--creatures", nargs="+", default=list(CREATURE_ORDER), choices=list(CREATURE_ORDER))
    parser.add_argument("--model", default="gemini-3.8-flash-tts")
    parser.add_argument("--apply-to-html", action="store_true")
    args = parser.parse_args()

    if args.generate_text:
        build_riddle_plan(count_per_tier=args.count_per_tier, force_regen=args.force_regen)
    if args.synthesize:
        synthesize_planned_riddles(args.langs, args.creatures, model_name=args.model)
    if args.apply_to_html:
        apply_completed_riddles_to_html()


if __name__ == "__main__":
    main()
