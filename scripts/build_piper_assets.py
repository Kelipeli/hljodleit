import base64
import json
import os
import subprocess
import urllib.request
import wave
from piper import PiperVoice

AUDIO_DIR = "audio_cache"
SFX_DIR = os.path.join(AUDIO_DIR, "sfx")
PIPER_MODELS_DIR = "piper_models"
PIPER_OUT_DIR = os.path.join(AUDIO_DIR, "piper_tts")
os.makedirs(PIPER_MODELS_DIR, exist_ok=True)
os.makedirs(PIPER_OUT_DIR, exist_ok=True)

HF_BASE = "https://huggingface.co/rhasspy/piper-voices/resolve/main"

# Voice definitions (relative path on rhasspy/piper-voices)
VOICE_FILES = {
    "is_salka":  "is/is_IS/salka/medium/is_IS-salka-medium.onnx",
    "is_bui":    "is/is_IS/bui/medium/is_IS-bui-medium.onnx",
    "is_ugla":   "is/is_IS/ugla/medium/is_IS-ugla-medium.onnx",
    "is_steinn": "is/is_IS/steinn/medium/is_IS-steinn-medium.onnx",
    "en_amy":    "en/en_US/amy/medium/en_US-amy-medium.onnx",
    "en_bryce":  "en/en_US/bryce/medium/en_US-bryce-medium.onnx",
    "da_tale":   "da/da_DK/talesyntese/medium/da_DK-talesyntese-medium.onnx",
}

# Assign a distinct Piper voice (+ optional playful pitch/tempo factor) per creature & language
CREATURE_VOICE_MAP = {
    "is": {
        "cricket": ("is_salka",  1.05),
        "frog":    ("is_bui",    0.96),
        "chime":   ("is_ugla",   1.04),
        "owl":     ("is_steinn", 0.94),
    },
    "en": {
        "cricket": ("en_amy",    1.07),
        "frog":    ("en_bryce",  0.96),
        "chime":   ("en_amy",    1.02),
        "owl":     ("en_bryce",  0.92),
    },
    "da": {
        "cricket": ("da_tale",   1.08),
        "frog":    ("da_tale",   0.94),
        "chime":   ("da_tale",   1.04),
        "owl":     ("da_tale",   0.90),
    },
}

SCRIPTS = {
    "cricket": {
        "is": {
            "r0": "Hæ hæ! Þú fannst mig! Hlustaðu á gátuna mína: Ég er gul á himninum, hlý og björt á daginn, en fel mig á nóttunni. Hvað er ég?",
            "r1": "Hæ aftur! Hér er ný gáta: Ég dett niður úr skýjunum og geri grasið blautt og grænt. Hvað er ég?",
            "m0": "Hæ hæ! Þú náðir mér! Hér er snúin gáta: Ég hef hendur en get ekki klappað, og ég segi þér hvað tímanum líður. Hvað er ég?",
            "h0": "Vá, þú ert snögg! Hér er þung gáta: Því meira sem ég þurrka, því blautari verð ég. Hvað er ég?",
            "win": "Já! Alveg hárrétt! Þú ert algjör hljóðsnillingur!",
            "wrong": "Úps, ekki alveg! Ég ætla að hoppa í nýjan felustað! Bæ bæ!"
        },
        "en": {
            "r0": "Hi there! You found me! Here is my riddle: I shine bright and warm in the sky all day, and hide away at night. What am I?",
            "r1": "Hee hee, you caught up! Try this riddle: I fall from the clouds and help the grass and flowers drink. What am I?",
            "m0": "Hi there! You caught me! Here is a tricky riddle: I have hands that cannot clap, and I tell you the time. What am I?",
            "h0": "Whoa, you are fast! Try this hard riddle: The more I dry, the wetter I get. What am I?",
            "win": "Yes! You got it right! You are a super sound explorer!",
            "wrong": "Oops, not quite! I am hopping to a brand new hiding spot! Catch me!"
        },
        "da": {
            "r0": "Hej hej! Du fandt mig! Lyt til min gåde: Jeg er gul og varm på himlen om dagen, men gemmer mig om natten. Hvad er jeg?",
            "r1": "Hihi, der er du! Prøv denne gåde: Jeg falder ned fra skyerne og giver græsset og blomsterne vand. Hvad er jeg?",
            "m0": "Hej hej! Du fangede mig! Her er en sværere gåde: Jeg har visere men ingen fingre, og jeg viser dig hvad klokken er. Hvad er jeg?",
            "h0": "Hold da op, du er hurtig! Prøv denne svære gåde: Jo mere jeg tørrer, jo vådere bliver jeg. Hvad er jeg?",
            "win": "Ja! Helt rigtigt! Du er en rigtig lyddetektiv!",
            "wrong": "Ups, ikke helt! Jeg hopper hen til et nyt gemmested! Fang mig!"
        }
    },
    "frog": {
        "is": {
            "r0": "Blúbb blúbb! Hæ vinur! Getur þú leyst þessa? Ég er grænn, elska tjarnir og hoppa hátt með sterkum fótum. Hvað er ég?",
            "r1": "Blúbb! Þú fannst tjörnina mína! Hvað er ég? Ég á enga fætur en ég syndi um allan sjóinn með uggum.",
            "m0": "Blúbb! Góður eltingaleikur! Hér er gáta: Ég fylgi þér alltaf í sólskini en hverf alveg í myrkri. Hvað er ég?",
            "h0": "Blúbb blúbb, vel gert! Hér er erfið gáta: Ég á rúm en sef aldrei, ég á munn en tala aldrei, og ég hleyp alltaf áfram. Hvað er ég?",
            "win": "Blúbb blúbb, rétt hjá þér! Þú mátt koma með mér í ævintýri!",
            "wrong": "Ó nei, ekki rétt! Plask! Ég sting mér í nýja tjörn!"
        },
        "en": {
            "r0": "Bloop bloop! Hello friend! Can you solve this? I am green, I love lily pads, and I jump super high. What am I?",
            "r1": "Splish splash! You found my pond! What am I? I have no legs, but I have shiny fins and swim in the water.",
            "m0": "Bloop! Great chase! Here is a riddle: I follow you everywhere in the sunshine, but disappear in the dark. What am I?",
            "h0": "Bloop bloop, nice job! Hard riddle time: I have a bed but never sleep, a mouth but never speak, and I always run. What am I?",
            "win": "Ribbit! That is right! Hop along with me!",
            "wrong": "Oh no, not quite! Splash! I am diving to a new pond!"
        },
        "da": {
            "r0": "Blub blub! Hej ven! Kan du gætte denne? Jeg er grøn, elsker vandpytter og hopper rigtig højt. Hvad er jeg?",
            "r1": "Plask! Du fandt min dam! Hvad er jeg? Jeg har ingen ben, men jeg har finner og svømmer i vandet.",
            "m0": "Blub! God jagt! Her er en gåde: Jeg følger dig overalt i solskin, men forsvinder i mørket. Hvad er jeg?",
            "h0": "Blub blub, godt gået! Svær gåde: Jeg har en seng men sover aldrig, en mund men taler aldrig, og jeg løber hele tiden. Hvad er jeg?",
            "win": "Kvæk kvæk! Helt rigtigt! Du er super dygtig!",
            "wrong": "Åh nej, ikke helt! Plask! Jeg hopper til en ny dam!"
        }
    },
    "chime": {
        "is": {
            "r0": "Ó, þú heyrðir í mér! Hlustaðu vel: Þú getur ekki séð mig, en ég blæs í laufin og syng í vindhörpum. Hvað er ég?",
            "r1": "Sæl og blessuð! Hér kemur litagáta: Ég er með sjö fallega liti á himninum þegar sólin skín í rigningunni. Hvað er ég?",
            "m0": "Töfrandi! Þú eltir mig uppi! Hlustaðu: Ég tala án munns og heyri án eyrna, og ég svara þegar þú kallar í fjöllunum. Hvað er ég?",
            "h0": "Vel hlustað! Hér er erfið töfragáta: Ég er með lykla sem opna engar dyr, en ég get búið til fallega tónlist. Hvað er ég?",
            "win": "Töfrandi! Þú leystir gátuna mína!",
            "wrong": "Næstum því! Vindurinn blæs mér á nýjan stað! Reyndu aftur!"
        },
        "en": {
            "r0": "Oh, you heard my chimes! Listen closely: You cannot see me, but I tickle the leaves and ring the wind chimes. What am I?",
            "r1": "Hello, little explorer! Here is a colorful riddle: I paint seven bright colors in the sky when sunshine meets the rain. What am I?",
            "m0": "Magical! You tracked me down! Listen: I speak without a mouth and answer when you shout in the mountains. What am I?",
            "h0": "Sharp ears! Try this hard riddle: I have many keys that open no doors, yet I make beautiful music. What am I?",
            "win": "Magical! You solved my riddle!",
            "wrong": "Almost! The breeze is whisking me to a new hiding spot! Try again!"
        },
        "da": {
            "r0": "Åh, du hørte mit vindspil! Lyt godt: Du kan ikke se mig, men jeg puster i bladene og får vindspil til at synge. Hvad er jeg?",
            "r1": "Hej lille opdagelsesrejsende! Her er min gåde: Jeg har syv smukke farver på himlen, når solen skinner i regnen. Hvad er jeg?",
            "m0": "Magisk! Du fandt mig! Lyt: Jeg taler uden mund og svarer, når du råber i bjergene. Hvad er jeg?",
            "h0": "Gode ører! Prøv denne svære gåde: Jeg har tangenter og nøgler der ikke åbner døre, men jeg laver smuk musik. Hvad er jeg?",
            "win": "Magisk! Du løste min gåde!",
            "wrong": "Næsten! Vinden blæser mig hen til et nyt sted! Prøv igen!"
        }
    },
    "owl": {
        "is": {
            "r0": "Ú-hú! Velkomin, litli vinur. Hlustaðu á kvöldgátuna mína: Ég er með fjaðrir og vængi, ég sit í trjám og kalla ú-hú á kvöldin. Hvað er ég?",
            "r1": "Ú-hú, þú fannst tréð mitt! Hvað er ég? Ég blikka hátt uppi á næturhimninum ásamt þúsund systkinum mínum.",
            "m0": "Ú-hú, þú ert klár! Hér er gáta: Ég hef borgir en engin hús, fjöll en engin tré, og höf en ekkert vatn. Hvað er ég?",
            "h0": "Ú-hú! Fyrir sannan snilling: Því meira sem þú tekur burt frá mér, því stærri verð ég. Hvað er ég?",
            "win": "Ú-hú! Alveg rétt! Þú ert bæði klár og hugrökk!",
            "wrong": "Ú-hú, ekki alveg! Ég flýg í annað tré. Hlustaðu eftir mér!"
        },
        "en": {
            "r0": "Hoo-hoo! Welcome, little friend. Listen to my cozy riddle: I have soft feathers and wings, I perch in trees, and I hoot at night. What am I?",
            "r1": "Hoo-hoo, you found my tree! What am I? I twinkle high in the night sky with thousands of sparkling friends.",
            "m0": "Hoo-hoo, clever tracker! Riddle time: I have cities without houses, mountains without trees, and oceans without water. What am I?",
            "h0": "Hoo-hoo! For a true master: The more you take away from me, the bigger I become. What am I?",
            "win": "Hoo-hoo! Wise answer! You are so clever!",
            "wrong": "Hoo-hoo, not quite! I am gliding to another tree. Listen for me!"
        },
        "da": {
            "r0": "U-hu! Velkommen, lille ven. Lyt til min gåde: Jeg har bløde fjer og vinger, sidder i træerne og siger u-hu om aftenen. Hvad er jeg?",
            "r1": "U-hu, du fandt mit træ! Hvad er jeg? Jeg blinker højt oppe på nattehimlen sammen med tusind venner.",
            "m0": "U-hu, dygtigt fundet! Her er en gåde: Jeg har byer uden huse, bjerge uden træer og have uden vand. Hvad er jeg?",
            "h0": "U-hu! Til en rigtig mester: Jo mere du fjerner fra mig, jo større bliver jeg. Hvad er jeg?",
            "win": "U-hu! Helt rigtigt! Hvor er du klog!",
            "wrong": "U-hu, ikke helt! Jeg flyver til et andet træ. Lyt efter mig!"
        }
    }
}


def ensure_voice(voice_key):
    rel = VOICE_FILES[voice_key]
    onnx_local = os.path.join(PIPER_MODELS_DIR, os.path.basename(rel))
    json_local = onnx_local + ".json"

    for remote_rel, local_path in [(rel, onnx_local), (rel + ".json", json_local)]:
        if not (os.path.exists(local_path) and os.path.getsize(local_path) > 100):
            url = f"{HF_BASE}/{remote_rel}"
            print(f"[Piper] Downloading {os.path.basename(local_path)}...", flush=True)
            urllib.request.urlretrieve(url, local_path)
    return onnx_local


def synth_clip(voice_obj, text, pitch_factor, out_mp3):
    if os.path.exists(out_mp3) and os.path.getsize(out_mp3) > 500:
        return
    tmp_wav = out_mp3 + ".tmp.wav"
    with wave.open(tmp_wav, "wb") as wf:
        voice_obj.synthesize_wav(text, wf)

    # Subtle pitch character + loudness normalization -> compact mono MP3
    sr = voice_obj.config.sample_rate
    if abs(pitch_factor - 1.0) > 0.01:
        af = f"asetrate={int(sr * pitch_factor)},aresample=24000,atempo={1.0 / pitch_factor:.4f},loudnorm=I=-16:TP=-1.5:LRA=11"
    else:
        af = "aresample=24000,loudnorm=I=-16:TP=-1.5:LRA=11"

    subprocess.run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", tmp_wav, "-ac", "1", "-af", af, "-b:a", "40k", out_mp3
    ], check=True)
    os.remove(tmp_wav)


def main():
    # Load existing Wikimedia SFX
    sfx_bundle = {}
    for cid in ["cricket", "frog", "chime", "owl"]:
        p = os.path.join(SFX_DIR, f"{cid}.mp3")
        with open(p, "rb") as f:
            sfx_bundle[cid] = base64.b64encode(f.read()).decode("ascii")

    loaded_voices = {}
    tts_bundle = {}
    total = 0

    for lang in ["is", "en", "da"]:
        for cid, lang_map in SCRIPTS.items():
            vkey, pitch = CREATURE_VOICE_MAP[lang][cid]
            if vkey not in loaded_voices:
                model_path = ensure_voice(vkey)
                print(f"[Piper] Loading {vkey}...", flush=True)
                loaded_voices[vkey] = PiperVoice.load(model_path)
            vobj = loaded_voices[vkey]

            for line_key, text in lang_map[lang].items():
                clip_id = f"{lang}|{cid}|{line_key}"
                out_mp3 = os.path.join(PIPER_OUT_DIR, f"{lang}_{cid}_{line_key}.mp3")
                synth_clip(vobj, text, pitch, out_mp3)
                with open(out_mp3, "rb") as f:
                    tts_bundle[clip_id] = base64.b64encode(f.read()).decode("ascii")
                total += 1
        print(f"[Piper] Finished language: {lang.upper()} ({total}/48 clips)", flush=True)

    out_bundle = os.path.join(AUDIO_DIR, "audio_bundle.json")
    with open(out_bundle, "w", encoding="utf-8") as f:
        json.dump({"sfx": sfx_bundle, "tts": tts_bundle}, f)
    print(f"[DONE] Saved {out_bundle} ({os.path.getsize(out_bundle) / 1024:.1f} KB — {len(sfx_bundle)} SFX + {len(tts_bundle)} Piper TTS clips)", flush=True)


if __name__ == "__main__":
    main()
