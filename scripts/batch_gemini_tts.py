"""
Batched Gemini 3.8 TTS Studio + DP Auto-Slicer for SoundSeekers (Hljóðleit)
--------------------------------------------------------------------------
Generates ALL speech lines for each (language, creature) in ONE super-expressive,
giggly, whimsical Gemini 3.8 TTS session (12 calls total across IS + EN + DA -> 108 clips),
saves raw master WAVs, slices them via a globally optimal DP silence+duration aligner,
and merges them into audio_cache/audio_bundle.json.

Usage:
  python batch_gemini_tts.py --dry-run
  python batch_gemini_tts.py --langs is --creatures cricket
  python batch_gemini_tts.py --langs is en da
  python batch_gemini_tts.py --reslice-only --langs is en da
"""

import argparse
import base64
import json
import math
import os
import re
import subprocess
import time
import urllib.error
import urllib.request

AUDIO_DIR = "audio_cache"
MASTERS_DIR = os.path.join(AUDIO_DIR, "gemini_masters")
SLICED_DIR = os.path.join(AUDIO_DIR, "gemini_sliced")

os.makedirs(MASTERS_DIR, exist_ok=True)
os.makedirs(SLICED_DIR, exist_ok=True)

# Note: Keep <short pause>/<long pause> OUT of individual lines; join lines with
# triple <long pause> so the DP slicer cleanly separates all 9 clips per session.
SESSIONS = {
    "cricket": {
        "voice": "Puck",
        "style": (
            "hyper-expressive, giggly, bubbly tiny enchanted forest cricket bursting with "
            "playful fairytale joy and giggles, bright child-friendly storytelling voice, "
            "pausing silently between separate takes"
        ),
        "lines": {
            "is": [
                ("r0", "<giggle> Hæ hæ! <gasp> Þú fannst mig! Hlustaðu á gátuna mína! Ég er gul á himninum, hlý og björt á daginn, en fel mig á nóttunni. Hvað er ég?"),
                ("r1", "<giggle> Hí hí, hæ aftur! Hér kemur ný gáta! Ég dett niður úr skýjunum og geri grasið blautt og grænt. Hvað er ég?"),
                ("m0", "<gasp> Hæ hæ, þú náðir mér! Hér er snúin gáta! Ég hef hendur en get ekki klappað, og ég segi þér hvað tímanum líður. Hvað er ég?"),
                ("h0", "<gasp> <giggle> Vá, þú ert snögg! Hér er þung gáta! Því meira sem ég þurrka, því blautari verð ég. Hvað er ég?"),
                ("win", "<gasp> <laugh> Jááá! Alveg hárrétt! Þú ert algjör hljóðsnillingur!"),
                ("win2", "<giggle> Húrra, húrra! <laugh> Þú leystir gátuna eins og sannur töframaður!"),
                ("wrong", "<giggle> Úps, ekki alveg! <chuckle> Ég ætla að hoppa í nýjan felustað! Bæ bæ!"),
                ("wrong2", "<giggle> Hí hí, næstum því! Búing, búing, reyndu að elta mig aftur!"),
                ("fact", "<giggle> Vissir þú þetta? Engisprettur syngja með því að nudda vængjunum saman, og þær heyra með fótunum!")
            ],
            "en": [
                ("r0", "<giggle> Hi there! <gasp> You found me! Listen to my riddle! I shine bright and warm in the sky all day, and hide away at night. What am I?"),
                ("r1", "<giggle> Hee hee, you caught up! Try this riddle! I fall from the clouds and help the grass and flowers drink. What am I?"),
                ("m0", "<gasp> Hi there, you caught me! Here is a tricky riddle! I have hands that cannot clap, and I tell you the time. What am I?"),
                ("h0", "<gasp> <giggle> Whoa, you are fast! Hard riddle time! The more I dry, the wetter I get. What am I?"),
                ("win", "<gasp> <laugh> Yeees! You got it right! You are a super sound explorer!"),
                ("win2", "<giggle> Hooray, hooray! <laugh> You cracked my riddle like a sound wizard!"),
                ("wrong", "<giggle> Oops, not quite! <chuckle> I am hopping to a brand new hiding spot! Catch me!"),
                ("wrong2", "<giggle> Hee hee, nice try! Boing, boing, come chase me again!"),
                ("fact", "<giggle> Did you know? Crickets make music by rubbing their wings together, and they actually hear with their front legs!")
            ],
            "da": [
                ("r0", "<giggle> Hej hej! <gasp> Du fandt mig! Lyt til min gåde! Jeg er gul og varm på himlen om dagen, men gemmer mig om natten. Hvad er jeg?"),
                ("r1", "<giggle> Hihi, der er du! Prøv denne gåde! Jeg falder ned fra skyerne og giver græsset og blomsterne vand. Hvad er jeg?"),
                ("m0", "<gasp> Hej hej, du fangede mig! Her er en sværere gåde! Jeg har visere men ingen fingre, og jeg viser dig hvad klokken er. Hvad er jeg?"),
                ("h0", "<gasp> <giggle> Hold da op, du er hurtig! Prøv denne svære gåde! Jo mere jeg tørrer, jo vådere bliver jeg. Hvad er jeg?"),
                ("win", "<gasp> <laugh> Jaaa! Helt rigtigt! Du er en rigtig lyddetektiv!"),
                ("win2", "<giggle> Hurra, hurra! <laugh> Du løste min gåde som en ægte troldmand!"),
                ("wrong", "<giggle> Ups, ikke helt! <chuckle> Jeg hopper hen til et nyt gemmested! Fang mig!"),
                ("wrong2", "<giggle> Hihi, næsten! Boing, boing, prøv at fange mig igen!"),
                ("fact", "<giggle> Vidste du det? Græshopper synger ved at gnide vingerne mod hinanden, og de hører faktisk med deres forben!")
            ]
        }
    },
    "frog": {
        "voice": "Fenrir",
        "style": (
            "bouncy, theatrical, goofy, super-cheerful magical pond frog giggling and chuckling "
            "excitedly in a children's fairytale, warm playful charm, pausing silently between separate takes"
        ),
        "lines": {
            "is": [
                ("r0", "<chuckle> Blúbb blúbb! Hæ vinur! Getur þú leyst þessa gátu? Ég er grænn, elska tjarnir og hoppa hátt með sterkum fótum. Hvað er ég?"),
                ("r1", "<giggle> Blúbb! Þú fannst tjörnina mína! Hvað er ég? Ég á enga fætur en ég syndi um allan sjóinn með uggum."),
                ("m0", "<chuckle> Blúbb! Góður eltingaleikur! Hér er gáta! Ég fylgi þér alltaf í sólskini en hverf alveg í myrkri. Hvað er ég?"),
                ("h0", "<gasp> Blúbb blúbb, vel gert! Hér er erfið gáta! Ég á rúm en sef aldrei, ég á munn en tala aldrei, og ég hleyp alltaf áfram. Hvað er ég?"),
                ("win", "<laugh> Blúbb blúbb, rétt hjá þér! Þú mátt koma með mér í ævintýri!"),
                ("win2", "<giggle> Kvak kvak, frábært! <laugh> Þú ert besti tjarnarvinur í heimi!"),
                ("wrong", "<chuckle> Ó nei, ekki rétt! <giggle> Plask! Ég sting mér í nýja tjörn!"),
                ("wrong2", "<giggle> Blúbb blúbb, ekki alveg! Sullum busl, ég hoppa í burtu!"),
                ("fact", "<chuckle> Vissir þú þetta? Froskar geta stokkið yfir tuttugufalda eigin lengd og blása út hljóðbelg til að syngja hátt!")
            ],
            "en": [
                ("r0", "<chuckle> Bloop bloop! Hello friend! Can you solve this? I am green, I love lily pads, and I jump super high. What am I?"),
                ("r1", "<giggle> Splish splash! You found my pond! What am I? I have no legs, but I have shiny fins and swim in the water."),
                ("m0", "<chuckle> Bloop! Great chase! Here is a riddle! I follow you everywhere in the sunshine, but disappear in the dark. What am I?"),
                ("h0", "<gasp> Bloop bloop, nice job! Hard riddle time! I have a bed but never sleep, a mouth but never speak, and I always run. What am I?"),
                ("win", "<laugh> Ribbit! That is right! Hop along with me!"),
                ("win2", "<giggle> Croak croak, awesome! <laugh> You are the coolest pond explorer ever!"),
                ("wrong", "<chuckle> Oh no, not quite! <giggle> Splash! I am diving to a new pond!"),
                ("wrong2", "<giggle> Bloop bloop, almost! Splish splash, try catching me over there!"),
                ("fact", "<chuckle> Fun frog fact! Frogs can leap over twenty times their body length and puff up a vocal sac to amplify their song!")
            ],
            "da": [
                ("r0", "<chuckle> Blub blub! Hej ven! Kan du gætte denne? Jeg er grøn, elsker vandpytter og hopper rigtig højt. Hvad er jeg?"),
                ("r1", "<giggle> Plask! Du fandt min dam! Hvad er jeg? Jeg har ingen ben, men jeg har finner og svømmer i vandet."),
                ("m0", "<chuckle> Blub! God jagt! Her er en gåde! Jeg følger dig overalt i solskin, men forsvinder i mørket. Hvad er jeg?"),
                ("h0", "<gasp> Blub blub, godt gået! Svær gåde! Jeg har en seng men sover aldrig, en mund men taler aldrig, og jeg løber hele tiden. Hvad er jeg?"),
                ("win", "<laugh> Kvæk kvæk! Helt rigtigt! Du er super dygtig!"),
                ("win2", "<giggle> Blub blub, fantastisk! <laugh> Du er den sejeste frøven nogensinde!"),
                ("wrong", "<chuckle> Åh nej, ikke helt! <giggle> Plask! Jeg hopper til en ny dam!"),
                ("wrong2", "<giggle> Kvæk, ikke helt! Plask plask, find mig igen!"),
                ("fact", "<chuckle> Sjov fakta! Frøer kan hoppe over tyve gange deres egen længde og puster en kvækkepose op for at synge højt!")
            ]
        }
    },
    "chime": {
        "voice": "Zephyr",
        "style": (
            "sparkling, dreamy, giggly enchanted wind-chime fairy sprite bursting with wonder "
            "and musical delight for children, airy joyful storybook delivery, pausing silently between separate takes"
        ),
        "lines": {
            "is": [
                ("r0", "<gasp> Ó, þú heyrðir í mér! Hlustaðu vel! Þú getur ekki séð mig, en ég blæs í laufin og syng í vindhörpum. Hvað er ég?"),
                ("r1", "<giggle> Sæl og blessuð! Hér kemur litagáta! Ég er með sjö fallega liti á himninum þegar sólin skín í rigningunni. Hvað er ég?"),
                ("m0", "<giggle> Töfrandi! Þú eltir mig uppi! Hlustaðu! Ég tala án munns og heyri án eyrna, og ég svara þegar þú kallar í fjöllunum. Hvað er ég?"),
                ("h0", "<gasp> <giggle> Vel hlustað! Hér er erfið töfragáta! Ég er með lykla sem opna engar dyr, en ég get búið til fallega tónlist. Hvað er ég?"),
                ("win", "<gasp> <giggle> Töfrandi! Þú leystir gátuna mína!"),
                ("win2", "<laugh> Glæsilegt! <giggle> Vindhörpurnar syngja fyrir þig í dag!"),
                ("wrong", "<sigh> Næstum því! <giggle> Vindurinn blæs mér á nýjan stað! Reyndu aftur!"),
                ("wrong2", "<giggle> Hí hí, vindhviðan tekur mig með sér! Elttu sönginn minn!"),
                ("fact", "<giggle> Töfrafróðleikur! Vindhörpur breyta ósýnilegum vindhviðum í hljóma svo hægt er að heyra úr hvaða átt vindurinn blæs!")
            ],
            "en": [
                ("r0", "<gasp> Oh, you heard my chimes! Listen closely! You cannot see me, but I tickle the leaves and ring the wind chimes. What am I?"),
                ("r1", "<giggle> Hello, little explorer! Here is a colorful riddle! I paint seven bright colors in the sky when sunshine meets the rain. What am I?"),
                ("m0", "<giggle> Magical! You tracked me down! Listen! I speak without a mouth and answer when you shout in the mountains. What am I?"),
                ("h0", "<gasp> <giggle> Sharp ears! Try this hard riddle! I have many keys that open no doors, yet I make beautiful music. What am I?"),
                ("win", "<gasp> <giggle> Magical! You solved my riddle!"),
                ("win2", "<laugh> Sparkling job! <giggle> The silver chimes are dancing just for you!"),
                ("wrong", "<sigh> Almost! <giggle> The breeze is whisking me to a new hiding spot! Try again!"),
                ("wrong2", "<giggle> Wheee, a playful gust is carrying me away! Follow my bells!"),
                ("fact", "<giggle> Magical fact! Wind chimes turn invisible breezes into musical notes so you can hear which direction the wind is blowing!")
            ],
            "da": [
                ("r0", "<gasp> Åh, du hørte mit vindspil! Lyt godt! Du kan ikke se mig, men jeg puster i bladene og får vindspil til at synge. Hvad er jeg?"),
                ("r1", "<giggle> Hej lille opdagelsesrejsende! Her er min gåde! Jeg har syv smukke farver på himlen, når solen skinner i regnen. Hvad er jeg?"),
                ("m0", "<giggle> Magisk! Du fandt mig! Lyt! Jeg taler uden mund og svarer, når du råber i bjergene. Hvad er jeg?"),
                ("h0", "<gasp> <giggle> Gode ører! Prøv denne svære gåde! Jeg har tangenter der ikke åbner døre, men jeg laver smuk musik. Hvad er jeg?"),
                ("win", "<gasp> <giggle> Magisk! Du løste min gåde!"),
                ("win2", "<laugh> Vidunderligt! <giggle> Alle klokkerne klinger af glæde for dig!"),
                ("wrong", "<sigh> Næsten! <giggle> Vinden blæser mig hen til et nyt sted! Prøv igen!"),
                ("wrong2", "<giggle> Hihi, et vindpust flyver mig væk! Følg min klokkeklang!"),
                ("fact", "<giggle> Magisk fakta! Vindspil forvandler usynlige vindpust til musik, så man kan høre hvilken retning vinden blæser fra!")
            ]
        }
    },
    "owl": {
        "voice": "Sulafat",
        "style": (
            "warm, cozy, twinkling, chuckling storybook forest owl with playful grandfatherly whimsy "
            "for children, expressive gentle delight, pausing silently between separate takes"
        ),
        "lines": {
            "is": [
                ("r0", "<chuckle> Ú-hú! Velkomin, litli vinur! Hlustaðu á kvöldgátuna mína! Ég er með fjaðrir og vængi, ég sit í trjám og kalla ú-hú á kvöldin. Hvað er ég?"),
                ("r1", "<chuckle> Ú-hú, þú fannst tréð mitt! Hvað er ég? Ég blikka hátt uppi á næturhimninum ásamt þúsund systkinum mínum."),
                ("m0", "<giggle> Ú-hú, þú ert klár! Hér er gáta! Ég hef borgir en engin hús, fjöll en engin tré, og höf en ekkert vatn. Hvað er ég?"),
                ("h0", "<gasp> Ú-hú! Fyrir sannan snilling! Því meira sem þú tekur burt frá mér, því stærri verð ég. Hvað er ég?"),
                ("win", "<laugh> Ú-hú! Alveg rétt! Þú ert bæði klár og hugrökk!"),
                ("win2", "<chuckle> Ú-hú, dásamlegt! <giggle> Þú heyrir eins vel og skógarugla!"),
                ("wrong", "<chuckle> Ú-hú, ekki alveg! Ég flýg í annað tré. Hlustaðu eftir mér!"),
                ("wrong2", "<giggle> Ú-hú, næstum því! Fjaðrirnar mínar flögra á nýjan stað!"),
                ("fact", "<chuckle> Vissir þú þetta? Uglur eru með eyru í mismunandi hæð á höfðinu til að heyra nákvæmlega hvar hljóð koma frá í þrívídd!")
            ],
            "en": [
                ("r0", "<chuckle> Hoo-hoo! Welcome, little friend! Listen to my cozy riddle! I have soft feathers and wings, I perch in trees, and I hoot at night. What am I?"),
                ("r1", "<chuckle> Hoo-hoo, you found my tree! What am I? I twinkle high in the night sky with thousands of sparkling friends."),
                ("m0", "<giggle> Hoo-hoo, clever tracker! Riddle time! I have cities without houses, mountains without trees, and oceans without water. What am I?"),
                ("h0", "<gasp> Hoo-hoo! For a true master! The more you take away from me, the bigger I become. What am I?"),
                ("win", "<laugh> Hoo-hoo! Wise answer! You are so clever!"),
                ("win2", "<chuckle> Hoo-hoo, splendid! <giggle> You have sharp owl ears today!"),
                ("wrong", "<chuckle> Hoo-hoo, not quite! I am gliding to another tree. Listen for me!"),
                ("wrong2", "<giggle> Hoo-hoo, nice try! Off I flutter to a cozy new branch!"),
                ("fact", "<chuckle> Wise owl fact! Owls have ears at slightly different heights on their heads to pinpoint sounds in 3D, just like your headphones!")
            ],
            "da": [
                ("r0", "<chuckle> U-hu! Velkommen, lille ven! Lyt til min gåde! Jeg har bløde fjer og vinger, sidder i træerne og siger u-hu om aftenen. Hvad er jeg?"),
                ("r1", "<chuckle> U-hu, du fandt mit træ! Hvad er jeg? Jeg blinker højt oppe på nattehimlen sammen med tusind venner."),
                ("m0", "<giggle> U-hu, dygtigt fundet! Her er en gåde! Jeg har byer uden huse, bjerge uden træer og have uden vand. Hvad er jeg?"),
                ("h0", "<gasp> U-hu! Til en rigtig mester! Jo mere du fjerner fra mig, jo større bliver jeg. Hvad er jeg?"),
                ("win", "<laugh> U-hu! Helt rigtigt! Hvor er du klog!"),
                ("win2", "<chuckle> U-hu, hvor flot! <giggle> Du lytter lige så skarpt som en skovugle!"),
                ("wrong", "<chuckle> U-hu, ikke helt! Jeg flyver til et andet træ. Lyt efter mig!"),
                ("wrong2", "<giggle> U-hu, næsten! Jeg svæver hen til en ny gren, lyt efter mig!"),
                ("fact", "<chuckle> Klog uglefakta! Ugler har ører i lidt forskellig højde på hovedet, så de kan høre præcis hvor lyde kommer fra i 3D!")
            ]
        }
    }
}

EXHAUSTED_MODELS = set()


def generate_master_wav(lang, cid, spec, preferred_model="gemini-3.8-flash-tts"):
    master_wav = os.path.join(MASTERS_DIR, f"{lang}_{cid}_master.wav")
    if os.path.exists(master_wav) and os.path.getsize(master_wav) > 20000:
        print(f"[Master] Reusing {master_wav} ({os.path.getsize(master_wav) / 1024:.1f} KB)")
        return master_wav, "cached"

    # Triple <long pause> forces clear interior pauses between the 9 takes
    combined_text = " <long pause> <long pause> <long pause> ".join(text for _, text in spec["lines"][lang])
    api_key = os.environ["GEMINI_API_KEY"]
    url = "https://generativelanguage.googleapis.com/v1beta/interactions"

    models = [preferred_model] + [m for m in ("gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts") if m != preferred_model]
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
                        "style": spec["style"]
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
                print(f"[Gemini TTS] Generating {lang}/{cid} ({spec['voice']}, {len(combined_text)} chars) via {model_name}...", flush=True)
                req = urllib.request.Request(
                    url,
                    data=json.dumps(payload).encode("utf-8"),
                    headers={"Content-Type": "application/json", "x-goog-api-key": api_key}
                )
                with urllib.request.urlopen(req, timeout=120) as resp:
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
                    if "perday" in low or "per day" in low or "daily" in low:
                        print(f"[Gemini TTS] Daily cap reached on {model_name}; switching model...", flush=True)
                        EXHAUSTED_MODELS.add(model_name)
                        break
                    wait = 15 * (attempt + 1)
                    print(f"[Gemini TTS] RPM 429 on {model_name}, sleeping {wait}s...", flush=True)
                    time.sleep(wait)
                    continue
                if e.code == 503 and attempt < 2:
                    time.sleep(10 * (attempt + 1))
                    continue
                raise RuntimeError(f"HTTP {e.code} on {model_name}: {body[:240]}")
        if data is not None:
            break

    if data is None:
        raise RuntimeError(f"Quota exhausted generating {lang}/{cid}")

    audio_b64 = None
    for step in data.get("steps", []):
        if step.get("type") == "model_output":
            for part in step.get("content", []):
                if part.get("type") == "audio" and part.get("data"):
                    audio_b64 = part["data"]
    if not audio_b64:
        raise RuntimeError(f"No audio returned for {lang}/{cid}")

    with open(master_wav, "wb") as f:
        f.write(base64.b64decode(audio_b64))
    print(f"[Master] Saved {master_wav} ({os.path.getsize(master_wav) / 1024:.1f} KB, model={used_model})", flush=True)
    time.sleep(7.0)
    return master_wav, used_model


def detect_silences(wav_path, noise_db, min_dur):
    cmd = [
        "ffmpeg", "-hide_banner", "-i", wav_path,
        "-af", f"silencedetect=noise={noise_db}dB:d={min_dur}",
        "-f", "null", "-"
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
        capture_output=True, text=True, check=True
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
        min_d = max(0.95, 0.32 * exp_d) if enforce_bounds else 0.55
        max_d = (2.6 * exp_d + 3.0) if enforce_bounds else 1e9

        # Final segment must end at the last point (total_dur); earlier segments must end strictly inside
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


def slice_master_to_clips(lang, cid, master_wav, line_specs):
    n_segs = len(line_specs)
    expected_cuts = n_segs - 1
    total_dur = get_duration(master_wav)

    interior = []
    for noise_db, min_dur, edge in [(-36, 0.35, 0.35), (-32, 0.22, 0.30), (-28, 0.14, 0.25)]:
        silences = detect_silences(master_wav, noise_db=noise_db, min_dur=min_dur)
        interior = [s for s in silences if s[0] > edge and s[1] < total_dur - edge]
        if len(interior) >= expected_cuts:
            break

    if len(interior) < expected_cuts:
        raise RuntimeError(f"Only found {len(interior)} interior pauses in {master_wav} (need {expected_cuts})")

    # Relative duration weights (spoken chars + vocal tag time)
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
    print(f"  {'Key':<7} {'Range':<15} {'Clip':>6} {'Exp':>6} {'Gap':>6} {'Bytes':>7}")
    for idx, (line_key, _) in enumerate(line_specs):
        i0, i1 = cut_indices[idx], cut_indices[idx + 1]
        t0, t1 = pts[i0], pts[i1]
        out_mp3 = os.path.join(SLICED_DIR, f"{lang}_{cid}_{line_key}.mp3")
        af = "silenceremove=start_periods=1:start_threshold=-42dB:stop_periods=-1:stop_duration=0.25:stop_threshold=-42dB,loudnorm=I=-16:TP=-1.5:LRA=11"
        subprocess.run([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-ss", f"{t0:.3f}", "-to", f"{t1:.3f}",
            "-i", master_wav,
            "-ac", "1", "-ar", "44100", "-af", af, "-b:a", "40k",
            "-id3v2_version", "3", "-write_xing", "0", out_mp3
        ], check=True)
        clip_dur = get_duration(out_mp3)
        gap_after = gap_durs[i1] if idx < n_segs - 1 else 0.0
        size_b = os.path.getsize(out_mp3)
        print(f"  {line_key:<7} {t0:5.2f}s–{t1:5.2f}s   {clip_dur:5.2f}s {expected_durs[idx]:5.2f}s {gap_after:5.2f}s {size_b:7d}")
        with open(out_mp3, "rb") as f:
            out_clips[f"{lang}|{cid}|{line_key}"] = base64.b64encode(f.read()).decode("ascii")

    return out_clips


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--langs", nargs="+", default=["is", "en", "da"], choices=["is", "en", "da"])
    parser.add_argument("--creatures", nargs="+", default=["cricket", "frog", "chime", "owl"], choices=list(SESSIONS.keys()))
    parser.add_argument("--model", default="gemini-3.8-flash-tts")
    parser.add_argument("--reslice-only", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    total_calls = len(args.langs) * len(args.creatures)
    total_lines = sum(len(SESSIONS[c]["lines"][l]) for l in args.langs for c in args.creatures)
    print(f"Batch plan: {total_calls} Gemini TTS sessions -> {total_lines} clips ({', '.join(args.langs)} | {', '.join(args.creatures)})")

    if args.dry_run:
        for lang in args.langs:
            for cid in args.creatures:
                spec = SESSIONS[cid]
                keys = [k for k, _ in spec["lines"][lang]]
                chars = sum(len(tx) for _, tx in spec["lines"][lang])
                print(f"  [{lang}/{cid}] voice={spec['voice']} lines={len(keys)} ({chars} chars): {keys}")
        return

    bundle_path = os.path.join(AUDIO_DIR, "audio_bundle.json")
    if os.path.exists(bundle_path):
        with open(bundle_path, "r", encoding="utf-8") as f:
            bundle = json.load(f)
    else:
        bundle = {"sfx": {}, "tts": {}}

    generated_counts = {l: 0 for l in args.langs}
    for lang in args.langs:
        for cid in args.creatures:
            spec = SESSIONS[cid]
            master_wav = os.path.join(MASTERS_DIR, f"{lang}_{cid}_master.wav")
            if args.reslice_only:
                if not os.path.exists(master_wav):
                    print(f"[Skip] Missing master {master_wav}")
                    continue
            else:
                master_wav, _ = generate_master_wav(lang, cid, spec, preferred_model=args.model)

            clips = slice_master_to_clips(lang, cid, master_wav, spec["lines"][lang])
            bundle["tts"].update(clips)
            generated_counts[lang] += len(clips)

    with open(bundle_path, "w", encoding="utf-8") as f:
        json.dump(bundle, f)
    print(f"[DONE] Saved {bundle_path} ({os.path.getsize(bundle_path) / 1024:.1f} KB). Gemini clips updated: {generated_counts}")


if __name__ == "__main__":
    main()
