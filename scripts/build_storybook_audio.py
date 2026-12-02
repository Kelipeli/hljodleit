"""
Fairytale Storybook Audio Builder (Gemini 3.8 Flash TTS)
--------------------------------------------------------
Synthesizes 5 magical Fairytale Land story chapters across is, en, da (15 clips total)
and merges them into audio_cache/audio_bundle.json under keys "{lang}|story|ch1..ch5".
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
    "style": "Warm, gentle, magical fairytale storyteller voice reading a short storybook chapter clearly to a child, pausing cleanly and silently between each separate chapter",
}

STORY_CLIPS = {
    "is": [
        ("ch1", "Fyrsti kafli: Hvíslhliðið. Þegar fyrsti vinurinn þinn komst heim um Ævintýrahliðið kviknaði hlý ljóskerjalukt við stíginn inn í Ævintýraland."),
        ("ch2", "Annar kafli: Sönglækurinn. Með þrjá vini heima í dalnum byrjaði lækurinn aftur að syngja mjúkt lag sem vísar týndum verum heim."),
        ("ch3", "Þriðji kafli: Ljóskerjalundurinn. Fimm vinir safnast saman undir glóandi birkitrjánum og segja sögur af hugrökku hlustandanum sem fann þá."),
        ("ch4", "Fjórði kafli: Stjörnubrúin. Átta töfraverur byggja brú úr gullnum bjöllum yfir Ævintýradalinn svo allar raddir rati heim."),
        ("ch5", "Fimmti kafli: Stóri kórinn í Ævintýralandi. Tólf bjarganir hafa fullkomnað hringinn! Allar verurnar syngja saman í þakklæti til meistarans í Hljóðleit."),
    ],
    "en": [
        ("ch1", "Chapter One: The Whispering Portal. When your very first friend crossed the Fairytale Portal, a warm golden lantern flickered to life along the meadow path."),
        ("ch2", "Chapter Two: The Singing Brook. With three friends safely home in the valley, the willow brook began to hum again, guiding lost creatures from afar."),
        ("ch3", "Chapter Three: The Lantern Grove. Five rescued companions gathered beneath the glowing birch trees, sharing stories of the brave listener who found them."),
        ("ch4", "Chapter Four: The Starlight Bridge. Eight magical friends built a bridge of golden chimes across Fairytale Valley so every voice could find its way home."),
        ("ch5", "Chapter Five: The Grand Chorus. Twelve rescues completed the circle! All the creatures sang together in harmony, thanking their master SoundSeeker."),
    ],
    "da": [
        ("ch1", "Kapitel et: Den hviskende portal. Da din allerførste ven kom hjem gennem Eventyrporten, tændtes en varm gylden lanterne langs stien ind i Eventyrland."),
        ("ch2", "Kapitel to: Den syngende bæk. Med tre venner trygt hjemme i dalen begyndte bækken igen at nynne en blid melodi, der viser vej hjem."),
        ("ch3", "Kapitel tre: Lanternelunden. Fem reddede venner samledes under de lysende birketræer og fortalte historier om den modige lytter, der fandt dem."),
        ("ch4", "Kapitel fire: Stjernebroen. Otte magiske venner byggede en bro af gyldne klokker over Eventyrdalen, så hver eneste stemme kan finde hjem."),
        ("ch5", "Kapitel fem: Det store kor i Eventyrland. Tolv redninger fuldendte cirklen! Alle væsnerne sang sammen i harmoni som tak til mesteren i Lydjagt."),
    ],
}


def main():
    parser = argparse.ArgumentParser(description="Synthesize 15 Fairytale Storybook chapter clips (is/en/da) via Gemini 3.8 TTS.")
    parser.add_argument("--dry-run", action="store_true", help="Print plan without calling Gemini API.")
    parser.add_argument("--synthesize", action="store_true", help="Synthesize missing clips and merge into audio_bundle.json.")
    args = parser.parse_args()

    bundle = {"sfx": {}, "tts": {}}
    if os.path.exists(BUNDLE_PATH):
        with open(BUNDLE_PATH, "r", encoding="utf-8") as f:
            bundle = json.load(f)

    total_missing = 0
    for lang in LANGS:
        items = STORY_CLIPS[lang]
        missing = [(k, txt) for (k, txt) in items if f"{lang}|story|{k}" not in bundle.get("tts", {})]
        total_missing += len(missing)
        print(f"[{lang}] {len(missing)}/{len(items)} storybook clips missing")
        if args.synthesize and not args.dry_run and missing:
            wav = synthesize_batch_wav(lang, 95, VOICE_CFG, [(f"story_{k}", txt) for k, txt in missing])
            raw_clips = slice_batch_to_mp3s(lang, wav, [(f"story_{k}", txt) for k, txt in missing])
            for raw_key, b64 in raw_clips.items():
                k = raw_key.split("|mv|story_", 1)[1]
                bundle.setdefault("tts", {})[f"{lang}|story|{k}"] = b64
            tmp = BUNDLE_PATH + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(bundle, f, ensure_ascii=False, separators=(",", ":"))
            os.replace(tmp, BUNDLE_PATH)
            print(f"  merged +{len(raw_clips)} storybook clips for {lang} (total TTS: {len(bundle['tts'])})", flush=True)

    print(f"Done. Missing before run: {total_missing}")


if __name__ == "__main__":
    main()
