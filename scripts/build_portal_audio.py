"""
Fairytale Portal Home Base Audio Builder (Gemini 3.8 Flash TTS)
---------------------------------------------------------------
Synthesizes 6 magical Fairytale Portal narration clips across is, en, da (18 clips total)
and merges them into audio_cache/audio_bundle.json under keys "{lang}|portal|{id}".
"""

import argparse
import json
import os
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from build_movement_audio import (
    BUNDLE_PATH,
    LANGS,
    slice_batch_to_mp3s,
    synthesize_batch_wav,
)

VOICE_CFG = {
    "name": "Aoede",
    "style": "Warm, gentle, magical fairytale storyteller voice speaking clearly to a child in a 3D audio adventure game, pausing cleanly and silently between each separate line",
}

PORTAL_CLIPS = {
    "is": [
        ("carry_1", "Frábært! Veran er nú hjá þér. Fylgdu töfratónlistinni til baka að Ævintýrahliðinu!"),
        ("bag_full", "Töfrapokinn er fullur! Fylgdu Ævintýrahliðinu til að hjálpa vinum þínum heim!"),
        ("delivered_1", "Ævintýrahliðið opnast! Vinur þinn er kominn heill heim í Ævintýraland!"),
        ("delivered_many", "Ævintýrahliðið ljómar! Allir vinir þínir eru komnir heilir heim í Ævintýraland!"),
        ("near", "Þú ert komin að Ævintýrahliðinu! Hjálpaðu verunni heim!"),
        ("hint", "Ævintýrahliðið er heimamiðjan þín. Hlustaðu eftir töfrabjöllunum!"),
    ],
    "en": [
        ("carry_1", "Awesome! Your new friend is with you. Follow the shimmering music back to the Fairytale Portal!"),
        ("bag_full", "Your magic satchel is full! Follow the Fairytale Portal to help your friends get home!"),
        ("delivered_1", "The Fairytale Portal opens! Your friend is safely home in Fairytale Land!"),
        ("delivered_many", "The Fairytale Portal glows! All your friends are safely home in Fairytale Land!"),
        ("near", "You reached the Fairytale Portal! Send your friend home!"),
        ("hint", "The Fairytale Portal is at your home base. Listen for the magic chimes!"),
    ],
    "da": [
        ("carry_1", "Flot! Din nye ven er med dig. Følg den magiske musik tilbage til Eventyrporten!"),
        ("bag_full", "Din magiske taske er fuld! Følg Eventyrporten for at hjælpe dine venner hjem!"),
        ("delivered_1", "Eventyrporten åbner sig! Din ven er trygt hjemme i Eventyrland!"),
        ("delivered_many", "Eventyrporten lyser op! Alle dine venner er trygt hjemme i Eventyrland!"),
        ("near", "Du er ved Eventyrporten! Send din ven hjem!"),
        ("hint", "Eventyrporten er ved din hjemmebase. Lyt efter de magiske klokker!"),
    ],
}


def main():
    parser = argparse.ArgumentParser(description="Synthesize 18 Fairytale Portal clips (is/en/da) via Gemini 3.8 TTS.")
    parser.add_argument("--dry-run", action="store_true", help="Print plan without calling Gemini API.")
    parser.add_argument("--synthesize", action="store_true", help="Synthesize missing clips and merge into audio_bundle.json.")
    args = parser.parse_args()

    bundle = {"sfx": {}, "tts": {}}
    if os.path.exists(BUNDLE_PATH):
        with open(BUNDLE_PATH, "r", encoding="utf-8") as f:
            bundle = json.load(f)

    total_missing = 0
    for lang in LANGS:
        items = PORTAL_CLIPS[lang]
        missing = [(k, txt) for (k, txt) in items if f"{lang}|portal|{k}" not in bundle.get("tts", {})]
        total_missing += len(missing)
        print(f"[{lang}] {len(missing)}/{len(items)} portal clips missing")
        if args.synthesize and not args.dry_run and missing:
            wav = synthesize_batch_wav(lang, 90, VOICE_CFG, [(f"portal_{k}", txt) for k, txt in missing])
            raw_clips = slice_batch_to_mp3s(lang, wav, [(f"portal_{k}", txt) for k, txt in missing])
            for raw_key, b64 in raw_clips.items():
                # raw_key is "{lang}|mv|portal_{k}" -> remap to "{lang}|portal|{k}"
                k = raw_key.split("|mv|portal_", 1)[1]
                bundle.setdefault("tts", {})[f"{lang}|portal|{k}"] = b64
            tmp = BUNDLE_PATH + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(bundle, f, ensure_ascii=False, separators=(",", ":"))
            os.replace(tmp, BUNDLE_PATH)
            print(f"  merged +{len(raw_clips)} portal clips for {lang} (total TTS: {len(bundle['tts'])})", flush=True)

    print(f"Done. Missing before run: {total_missing}")


if __name__ == "__main__":
    main()
