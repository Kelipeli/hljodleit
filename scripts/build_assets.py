import base64
import concurrent.futures
import hashlib
import json
import os
import subprocess
import time
import urllib.parse
import urllib.request

WIKI_UA = "SoundSeekersEducationGame/1.0 (https://example.org/soundseekers; educational-om-game)"

AUDIO_DIR = "audio_cache"
SFX_DIR = os.path.join(AUDIO_DIR, "sfx")
TTS_DIR = os.path.join(AUDIO_DIR, "tts")
os.makedirs(SFX_DIR, exist_ok=True)
os.makedirs(TTS_DIR, exist_ok=True)

# 1. Real Wikimedia Commons Creature SFX (trimmed & normalized to compact mono MP3)
SFX_SOURCES = {
    "cricket": {
        "title": "File:Field cricket Gryllus pennsylvanicus.ogg",
        "start": "0",
        "duration": "2.2",
        "credit": "Field cricket (Wikimedia Commons, CC BY-SA 3.0)"
    },
    "frog": {
        "title": "File:Single Frog Croak.oga",
        "start": "0",
        "duration": "2.0",
        "credit": "Single Frog Croak (Wikimedia Commons, CC BY-SA 4.0)"
    },
    "chime": {
        "title": "File:Windglockenspiel.Koshi.ogg",
        "start": "1.0",
        "duration": "2.6",
        "credit": "Koshi Wind Chimes (Wikimedia Commons, CC0)"
    },
    "owl": {
        "title": "File:Strix aluco - Tawny Owl XC494801.mp3",
        "start": "0.5",
        "duration": "2.4",
        "credit": "Tawny Owl (Wikimedia Commons, CC BY-SA 4.0)"
    }
}

# 2. All Creature Speech Lines (matching index.html CREATURES exactly)
CREATURE_VOICES = [
    {
        "id": "cricket",
        "voice": "Puck",
        "style": "whimsical, giggly, tiny playful forest cricket speaking excitedly to a child",
        "lines": {
            "is": [
                "<giggle> Hæ hæ! Þú fannst mig! <short pause> Hlustaðu á gátuna mína: Ég er gul á himninum, hlý og björt á daginn, en fel mig á nóttunni. <short pause> Hvað er ég?",
                "<giggle> Hæ aftur! <short pause> Hér er ný gáta: Ég dett niður úr skýjunum og geri grasið blautt og grænt. <short pause> Hvað er ég?",
                "<gasp> <laugh> Jááá! Alveg hárrétt! Þú ert algjör hljóðsnillingur!",
                "<giggle> Úps, ekki alveg! <short pause> Ég ætla að hoppa í nýjan felustað! Bæ bæ!"
            ],
            "en": [
                "<giggle> Hi there! You found me! <short pause> Here is my riddle: I shine bright and warm in the sky all day, and hide away at night. <short pause> What am I?",
                "<giggle> Hee hee, you caught up! <short pause> Try this riddle: I fall from the clouds and help the grass and flowers drink. <short pause> What am I?",
                "<gasp> <laugh> Yeees! You got it right! You are a super sound explorer!",
                "<giggle> Oops, not quite! <short pause> I am hopping to a brand new hiding spot! Catch me!"
            ],
            "da": [
                "<giggle> Hej hej! Du fandt mig! <short pause> Lyt til min gåde: Jeg er gul og varm på himlen om dagen, men gemmer mig om natten. <short pause> Hvad er jeg?",
                "<giggle> Hihi, der er du! <short pause> Prøv denne gåde: Jeg falder ned fra skyerne og giver græsset og blomsterne vand. <short pause> Hvad er jeg?",
                "<gasp> <laugh> Jaaa! Helt rigtigt! Du er en rigtig lyd-detektiv!",
                "<giggle> Ups, ikke helt! <short pause> Jeg hopper hen til et nyt gemmested! Fang mig!"
            ]
        }
    },
    {
        "id": "frog",
        "voice": "Fenrir",
        "style": "bouncy, cheerful, friendly pond frog talking playfully to a child",
        "lines": {
            "is": [
                "<chuckle> Blúbb blúbb! Hæ vinur! <short pause> Getur þú leyst þessa? Ég er grænn, elska tjarnir og hoppa hátt með sterkum fótum. <short pause> Hvað er ég?",
                "<giggle> Blúbb! Þú fannst tjörnina mína! <short pause> Hvað er ég? Ég á enga fætur en ég syndi um allan sjóinn með uggum.",
                "<laugh> Blúbb blúbb, rétt hjá þér! <short pause> Þú mátt koma með mér í ævintýri!",
                "<chuckle> Ó nei, ekki rétt! <short pause> Plask! Ég sting mér í nýja tjörn!"
            ],
            "en": [
                "<chuckle> Bloop bloop! Hello friend! <short pause> Can you solve this? I am green, I love lily pads, and I jump super high. <short pause> What am I?",
                "<giggle> Splish splash! You found my pond! <short pause> What am I? I have no legs, but I have shiny fins and swim in the water.",
                "<laugh> Ribbit! That is right! <short pause> Hop along with me!",
                "<chuckle> Oh no, not quite! <short pause> Splash! I am diving to a new pond!"
            ],
            "da": [
                "<chuckle> Blub blub! Hej ven! <short pause> Kan du gætte denne? Jeg er grøn, elsker vandpytter og hopper rigtig højt. <short pause> Hvad er jeg?",
                "<giggle> Plask! Du fandt min dam! <short pause> Hvad er jeg? Jeg har ingen ben, men jeg har finner og svømmer i vandet.",
                "<laugh> Kvæk kvæk! Helt rigtigt! <short pause> Du er super dygtig!",
                "<chuckle> Åh nej, ikke helt! <short pause> Plask! Jeg hopper til en ny dam!"
            ]
        }
    },
    {
        "id": "chime",
        "voice": "Zephyr",
        "style": "airy, sparkling, magical fairy sprite speaking warmly and gently to a child",
        "lines": {
            "is": [
                "<gasp> Ó, þú heyrðir í mér! <short pause> Hlustaðu vel: Þú getur ekki séð mig, en ég blæs í laufin og syng í vindhörpum. <short pause> Hvað er ég?",
                "<giggle> Sæl og blessuð! <short pause> Hér kemur litagáta: Ég er með sjö fallega liti á himninum þegar sólin skín í rigningunni. <short pause> Hvað er ég?",
                "<gasp> <giggle> Töfrandi! Þú leystir gátuna mína!",
                "<sigh> Næstum því! <giggle> Vindurinn blæs mér á nýjan stað! Reyndu aftur!"
            ],
            "en": [
                "<gasp> Oh, you heard my chimes! <short pause> Listen closely: You cannot see me, but I tickle the leaves and ring the wind chimes. <short pause> What am I?",
                "<giggle> Hello, little explorer! <short pause> Here is a colorful riddle: I paint seven bright colors in the sky when sunshine meets the rain. <short pause> What am I?",
                "<gasp> <giggle> Magical! You solved my riddle!",
                "<sigh> Almost! <giggle> The breeze is whisking me to a new hiding spot! Try again!"
            ],
            "da": [
                "<gasp> Åh, du hørte mit vindspil! <short pause> Lyt godt: Du kan ikke se mig, men jeg puster i bladene og får vindspil til at synge. <short pause> Hvad er jeg?",
                "<giggle> Hej lille opdagelsesrejsende! <short pause> Her er min gåde: Jeg har syv smukke farver på himlen, når solen skinner i regnen. <short pause> Hvad er jeg?",
                "<gasp> <giggle> Magisk! Du løste min gåde!",
                "<sigh> Næsten! <giggle> Vinden blæser mig hen til et nyt sted! Prøv igen!"
            ]
        }
    },
    {
        "id": "owl",
        "voice": "Sulafat",
        "style": "warm, cozy, gentle storybook forest owl speaking kindly to a child",
        "lines": {
            "is": [
                "<chuckle> Ú-hú! Velkomin, litli vinur. <short pause> Hlustaðu á kvöldgátuna mína: Ég er með fjaðrir og vængi, ég sit í trjám og kalla ú-hú á kvöldin. <short pause> Hvað er ég?",
                "<chuckle> Ú-hú, þú fannst tréð mitt! <short pause> Hvað er ég? Ég blikka hátt uppi á næturhimninum ásamt þúsund systkinum mínum.",
                "<laugh> Ú-hú! Alveg rétt! Þú ert bæði klár og hugrökk!",
                "<chuckle> Ú-hú, ekki alveg! <short pause> Ég flýg í annað tré. Hlustaðu eftir mér!"
            ],
            "en": [
                "<chuckle> Hoo-hoo! Welcome, little friend. <short pause> Listen to my cozy riddle: I have soft feathers and wings, I perch in trees, and I hoot at night. <short pause> What am I?",
                "<chuckle> Hoo-hoo, you found my tree! <short pause> What am I? I twinkle high in the night sky with thousands of sparkling friends.",
                "<laugh> Hoo-hoo! Wise answer! You are so clever!",
                "<chuckle> Hoo-hoo, not quite! <short pause> I am gliding to another tree. Listen for me!"
            ],
            "da": [
                "<chuckle> U-hu! Velkommen, lille ven. <short pause> Lyt til min gåde: Jeg har bløde fjer og vinger, sidder i træerne og siger u-hu om aftenen. <short pause> Hvad er jeg?",
                "<chuckle> U-hu, du fandt mit træ! <short pause> Hvad er jeg? Jeg blinker højt oppe på nattehimlen sammen med tusind venner.",
                "<laugh> U-hu! Helt rigtigt! Hvor er du klog!",
                "<chuckle> U-hu, ikke helt! <short pause> Jeg flyver til et andet træ. Lyt efter mig!"
            ]
        }
    }
]


def fetch_commons_sfx(cid, spec):
    mp3_path = os.path.join(SFX_DIR, f"{cid}.mp3")
    if os.path.exists(mp3_path) and os.path.getsize(mp3_path) > 1000:
        print(f"[SFX] Reusing {mp3_path}")
        return mp3_path

    api_url = "https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode({
        "action": "query",
        "titles": spec["title"],
        "prop": "imageinfo",
        "iiprop": "url",
        "format": "json"
    })
    req = urllib.request.Request(api_url, headers={"User-Agent": WIKI_UA})
    with urllib.request.urlopen(req, timeout=20) as r:
        data = json.loads(r.read().decode())
    pages = data.get("query", {}).get("pages", {})
    file_url = None
    for p in pages.values():
        ii = p.get("imageinfo") or []
        if ii:
            file_url = ii[0].get("url")
    if not file_url:
        raise RuntimeError(f"Could not resolve URL for {spec['title']}")

    raw_path = os.path.join(SFX_DIR, f"{cid}_raw")
    print(f"[SFX] Downloading {cid} from Wikimedia Commons...")
    time.sleep(2.5)
    for attempt in range(3):
        try:
            req2 = urllib.request.Request(file_url, headers={"User-Agent": WIKI_UA})
            with urllib.request.urlopen(req2, timeout=30) as r2, open(raw_path, "wb") as f:
                f.write(r2.read())
            break
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < 2:
                time.sleep(5 * (attempt + 1))
                continue
            raise

    # Convert to clean mono MP3 with gentle fade-in/out & normalization
    dur = float(spec["duration"])
    fade_out_start = max(0.2, dur - 0.25)
    af = f"loudnorm=I=-16:TP=-1.5:LRA=11,afade=t=in:st=0:d=0.08,afade=t=out:st={fade_out_start:.2f}:d=0.25"
    subprocess.run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-ss", spec["start"], "-t", spec["duration"],
        "-i", raw_path,
        "-ac", "1", "-ar", "44100", "-af", af,
        "-b:a", "64k", mp3_path
    ], check=True)
    os.remove(raw_path)
    print(f"[SFX] Built {mp3_path} ({os.path.getsize(mp3_path)} bytes)")
    return mp3_path


def generate_tts_clip(task):
    lang, voice, style, text = task
    cache_key = f"{lang}|{voice}|{style}|{text}"
    h = hashlib.sha256(cache_key.encode("utf-8")).hexdigest()[:16]
    wav_path = os.path.join(TTS_DIR, f"{lang}_{voice}_{h}.wav")
    mp3_path = os.path.join(TTS_DIR, f"{lang}_{voice}_{h}.mp3")

    if not (os.path.exists(mp3_path) and os.path.getsize(mp3_path) > 500):
        if not (os.path.exists(wav_path) and os.path.getsize(wav_path) > 500):
            api_key = os.environ["GEMINI_API_KEY"]
            url = "https://generativelanguage.googleapis.com/v1beta/interactions"
            payload = {
                "model": "gemini-3.8-flash-tts",
                "input": [{
                    "type": "user_input",
                    "content": [{
                        "type": "text",
                        "text": text,
                        "annotations": [{
                            "type": "speech_metadata",
                            "style": style
                        }]
                    }]
                }],
                "response_format": {"type": "audio"},
                "generation_config": {
                    "speech_config": [{"voice": voice}]
                }
            }
            models_to_try = ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts"]
            data = None
            last_err = None
            for model_name in models_to_try:
                payload["model"] = model_name
                for attempt in range(3):
                    try:
                        req = urllib.request.Request(
                            url,
                            data=json.dumps(payload).encode("utf-8"),
                            headers={
                                "Content-Type": "application/json",
                                "x-goog-api-key": api_key
                            }
                        )
                        with urllib.request.urlopen(req, timeout=60) as resp:
                            data = json.loads(resp.read().decode("utf-8"))
                        break
                    except urllib.error.HTTPError as e:
                        last_err = e
                        body = ""
                        try: body = e.read().decode("utf-8", errors="ignore")[:220]
                        except Exception: pass
                        if e.code in (429, 503):
                            if "PerDay" in body or "daily" in body.lower():
                                print(f"[TTS] Daily quota hit on {model_name}, trying fallback...")
                                break
                            if attempt < 2:
                                wait = 15 * (attempt + 1)
                                print(f"[TTS] Rate limited ({e.code}) on {model_name}, waiting {wait}s...")
                                time.sleep(wait)
                                continue
                        print(f"[TTS] HTTP {e.code} on {model_name}: {body}")
                        break
                if data is not None:
                    break
            if data is None:
                print(f"[TTS] Skipping clip (quota exhausted): {lang}/{voice}")
                return None, None
            time.sleep(2.5)
            audio_b64 = None
            for step in data.get("steps", []):
                if step.get("type") == "model_output":
                    for part in step.get("content", []):
                        if part.get("type") == "audio" and part.get("data"):
                            audio_b64 = part["data"]
            if not audio_b64:
                raise RuntimeError(f"No audio returned for {cache_key[:60]}")
            with open(wav_path, "wb") as f:
                f.write(base64.b64decode(audio_b64))

        # Compress WAV to crisp mono MP3 for lightweight HTML embedding
        subprocess.run([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", wav_path,
            "-ac", "1", "-ar", "24000", "-b:a", "48k", mp3_path
        ], check=True)
        print(f"[TTS] Generated {lang}/{voice}: {os.path.getsize(mp3_path)} bytes")
    else:
        print(f"[TTS] Reusing {mp3_path}")

    with open(mp3_path, "rb") as f:
        b64 = base64.b64encode(f.read()).decode("ascii")
    return cache_key, b64


def main():
    sfx_bundle = {}
    for cid, spec in SFX_SOURCES.items():
        mp3_path = fetch_commons_sfx(cid, spec)
        with open(mp3_path, "rb") as f:
            sfx_bundle[cid] = base64.b64encode(f.read()).decode("ascii")

    tasks = []
    for lang in ["is", "en", "da"]:
        for c in CREATURE_VOICES:
            for line in c["lines"][lang]:
                tasks.append((lang, c["voice"], c["style"], line))

    print(f"[TTS] Generating/reusing {len(tasks)} Gemini 3.8 TTS clips (rate-limit friendly)...")
    tts_bundle = {}
    consecutive_skips = 0
    for idx, task in enumerate(tasks, 1):
        k, b64 = generate_tts_clip(task)
        if k and b64:
            tts_bundle[k] = b64
            consecutive_skips = 0
        else:
            consecutive_skips += 1
            if consecutive_skips >= 3:
                print("[TTS] Stopping early due to quota exhaustion; bundling all generated clips so far.")
                break
        if idx % 8 == 0:
            print(f"[TTS] Progress: {idx}/{len(tasks)} checked ({len(tts_bundle)} bundled)")

    bundle = {"sfx": sfx_bundle, "tts": tts_bundle}
    out_path = os.path.join(AUDIO_DIR, "audio_bundle.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(bundle, f)
    print(f"[DONE] Saved {out_path} ({os.path.getsize(out_path) / 1024:.1f} KB total, {len(sfx_bundle)} SFX + {len(tts_bundle)} TTS clips)")


if __name__ == "__main__":
    main()
