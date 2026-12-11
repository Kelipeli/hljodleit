import base64
import hashlib
import json
import os
import subprocess
import wave
from piper import PiperVoice

AUDIO_DIR = "audio_cache"
PIPER_MODELS_DIR = "piper_models"
EXTRA_DIR = os.path.join(AUDIO_DIR, "piper_extra")
BUNDLE_PATH = os.path.join(AUDIO_DIR, "audio_bundle.json")
os.makedirs(EXTRA_DIR, exist_ok=True)

VOICES_ONNX = {
    "is_salka": os.path.join(PIPER_MODELS_DIR, "is_IS-salka-medium.onnx"),
    "is_bui": os.path.join(PIPER_MODELS_DIR, "is_IS-bui-medium.onnx"),
    "is_ugla": os.path.join(PIPER_MODELS_DIR, "is_IS-ugla-medium.onnx"),
    "is_steinn": os.path.join(PIPER_MODELS_DIR, "is_IS-steinn-medium.onnx"),
    "en_amy": os.path.join(PIPER_MODELS_DIR, "en_US-amy-medium.onnx"),
    "en_bryce": os.path.join(PIPER_MODELS_DIR, "en_US-bryce-medium.onnx"),
    "da_tale": os.path.join(PIPER_MODELS_DIR, "da_DK-talesyntese-medium.onnx"),
}

SYS_VOICE_MAP = {
    "is": ("is_ugla", 1.0),
    "en": ("en_amy", 1.0),
    "da": ("da_tale", 1.0),
}

CREATURE_VOICE_MAP = {
    "is": {
        "cricket": ("is_salka", 1.06),
        "frog": ("is_bui", 0.95),
        "chime": ("is_ugla", 1.04),
        "owl": ("is_steinn", 0.93),
        "puffin": ("is_salka", 1.01),
        "fox": ("is_ugla", 0.97),
        "bee": ("is_salka", 1.09),
    },
    "en": {
        "cricket": ("en_amy", 1.07),
        "frog": ("en_bryce", 0.95),
        "chime": ("en_amy", 1.02),
        "owl": ("en_bryce", 0.91),
        "puffin": ("en_amy", 1.04),
        "fox": ("en_amy", 0.98),
        "bee": ("en_amy", 1.09),
    },
    "da": {
        "cricket": ("da_tale", 1.07),
        "frog": ("da_tale", 0.94),
        "chime": ("da_tale", 1.03),
        "owl": ("da_tale", 0.91),
        "puffin": ("da_tale", 1.01),
        "fox": ("da_tale", 0.97),
        "bee": ("da_tale", 1.09),
    },
}

SYS_CLIPS = {
    "is": {
        "clk_1": "á klukkan eitt",
        "clk_2": "á klukkan tvö",
        "clk_3": "á klukkan þrjú",
        "clk_4": "á klukkan fjögur",
        "clk_5": "á klukkan fimm",
        "clk_6": "fyrir aftan þig, klukkan sex",
        "clk_7": "á klukkan sjö",
        "clk_8": "á klukkan átta",
        "clk_9": "á klukkan níu",
        "clk_10": "á klukkan tíu",
        "clk_11": "á klukkan ellefu",
        "clk_12": "beint áfram, klukkan tólf",
        "dir_ahead": "beint áfram",
        "dir_slight_right": "aðeins til hægri",
        "dir_right": "til hægri",
        "dir_slight_left": "aðeins til vinstri",
        "dir_left": "til vinstri",
        "dir_behind": "fyrir aftan þig",
        "near": "Veran er rétt hjá þér! Ýttu á Segja hæ eða hristu símann!",
        "boundary": "Þú ert komin út fyrir leiksvæðið! Snúðu við í átt að miðjunni:",
        "hurry": "Flýttu þér, tíminn er að renna út!",
        "levelup": "Til hamingju! Þú komst upp á næsta stig!",
        "escaped": "Úps! Veran slapp í burtu. Ný vera birtist bráðum!",
        "home_beacon": "Heimakall! Fylgdu bjöllunni til baka í miðjuna.",
        "sound_match": "Hlustaðu vel! Hvaða vera gefur frá sér þetta hljóð?",
        "caught": "Vel gert! Þú fannst veruna!",
        "cal_done": "Áttaviti stilltur beint áfram!",
        "riddles_unlocked": "Gátur eru nú virkar! Hlustaðu vel.",
        "num_1": "Eitt:",
        "num_2": "Tvö:",
        "num_3": "Þrjú:",
        "name_cricket": "Fliss-engispretta",
        "name_frog": "Bólufroskur",
        "name_chime": "Vindhörpuálfur",
        "name_owl": "Skógarugla",
        "name_puffin": "Lundi Lúðrasveinn",
        "name_fox": "Skógarrefur",
        "name_bee": "Hunangshumla",
        "beckoned": "kom aðeins nær",
        "dist_very_close": "mjög nálægt",
        "dist_pretty_close": "nokkuð nálægt",
        "dist_far": "langt í burtu",
        "m_1": "einn metri",
        "m_2": "tveir metrar",
        "m_3": "þrír metrar",
        "m_4": "fjórir metrar",
        "m_5": "fimm metrar",
        "m_6": "sex metrar",
        "m_7": "sjö metrar",
        "m_8": "átta metrar",
        "m_9": "níu metrar",
        "m_10": "tíu metrar",
        "m_11": "ellefu metrar",
        "m_12": "tólf metrar",
        "m_13": "þrettán metrar",
        "m_14": "fjórtán metrar",
        "m_15": "fimmtán metrar",
        "m_16": "sextán metrar",
        "m_17": "sautján metrar",
        "m_18": "átján metrar",
        "m_19": "nítján metrar",
        "m_20": "tuttugu metrar",
        "m_25": "tuttugu og fimm metrar",
        "m_30": "þrjátíu metrar",
        "m_35": "þrjátíu og fimm metrar",
        "m_40": "fjörutíu metrar",
        "m_45": "fjörutíu og fimm metrar",
        "m_50": "fimmtíu metrar",
        "m_60": "sextíu metrar",
        "m_70": "sjötíu metrar",
        "m_80": "áttatíu metrar",
        "m_90": "níutíu metrar",
        "m_100": "hundrað metrar",
        "m_over100": "yfir hundrað metrar",
        "turn_left_ahead": "Næsta beygja er til vinstri.",
        "turn_right_ahead": "Næsta beygja er til hægri.",
        "off_trail": "Þú ert utan við gönguleiðina. Farðu til baka á stíginn:",
        "route_end": "Endi gönguleiðar náð. Snúðu við til að ganga til baka.",
        "boundary_indoor": "Þú ert komin út fyrir herbergið. Miðjan er:",
        "home_checkin": "Heimareitur staðfestur. Skrefaskekkja hreinsuð.",
        "room_start": "Kortlagning herbergis hafin. Gakktu að horni tvö og ýttu á Merkja horn tvö.",
        "room_corner2": "Horn tvö merkt. Snúðu níutíu gráður meðfram næsta vegg og ýttu á Ljúka herbergi.",
        "room_done": "Herbergi kortlagt og vistað!",
        "call_home_off": "Heimakalli hætt. Ævintýrið heldur áfram!",
        "gps_recovered": "GPS merki komið aftur.",
        "zone_near_start": "Þú ert komin aftur nálægt fyrsta horni. Þú getur lokið svæðinu.",
        "stride_cal_start": "Skreflengdarmæling hafin. Gakktu fimm metra beint áfram og ýttu á Ljúka mælingu.",
        "stride_cal_done": "Skreflengd mæld og vistuð!",
        "start_round": "Hljóðleitin er hafin! Hlustaðu vel eftir verunum!",
        "resume_round": "Leikur haldið áfram! Hlustaðu eftir verunum.",
        "paused_hint": "Leikurinn er í pásu. Ýttu á Spila til að halda áfram.",
        "gps_wait": "Bíð eftir GPS merki. Gakktu nokkur skref undir berum himni.",
        "gps_denied": "GPS aðgangi var hafnað. Nota innanhúss ham í staðinn.",
        "motion_denied": "Hreyfiskynjara var hafnað. Hreyfihnappar á skjá eru nú virkir.",
        "all_found": "Allar verur fundnar! Nýjar verur birtast bráðum.",
        "report_sent": "Villuskýrsla send! Engin GPS hnit voru send.",
        "report_offline": "Ekkert netsamband. Villuskýrslan var vistuð og sendist sjálfkrafa þegar netsamband kemur aftur.",
    },
    "en": {
        "clk_1": "at 1 o'clock",
        "clk_2": "at 2 o'clock",
        "clk_3": "at 3 o'clock",
        "clk_4": "at 4 o'clock",
        "clk_5": "at 5 o'clock",
        "clk_6": "behind you, at 6 o'clock",
        "clk_7": "at 7 o'clock",
        "clk_8": "at 8 o'clock",
        "clk_9": "at 9 o'clock",
        "clk_10": "at 10 o'clock",
        "clk_11": "at 11 o'clock",
        "clk_12": "straight ahead, at 12 o'clock",
        "dir_ahead": "straight ahead",
        "dir_slight_right": "slightly right",
        "dir_right": "to your right",
        "dir_slight_left": "slightly left",
        "dir_left": "to your left",
        "dir_behind": "behind you",
        "near": "Right next to you! Tap Say Hello or shake your phone!",
        "boundary": "You stepped outside the play area! Turn back toward center:",
        "hurry": "Hurry, almost out of time!",
        "levelup": "Level up! Awesome job!",
        "escaped": "Oops! That creature slipped away. Another is respawning soon!",
        "home_beacon": "Call home beacon! Follow the bell back to center.",
        "sound_match": "Listen closely! Which creature makes this sound?",
        "caught": "Awesome catch!",
        "cal_done": "Forward direction calibrated!",
        "riddles_unlocked": "Riddles are now unlocked!",
        "num_1": "One:",
        "num_2": "Two:",
        "num_3": "Three:",
        "name_cricket": "Giggle Cricket",
        "name_frog": "Bubble Frog",
        "name_chime": "Wind Chime Sprite",
        "name_owl": "Melody Owl",
        "name_puffin": "Puddle Puffin",
        "name_fox": "Whisper Fox",
        "name_bee": "Honey Bumble",
        "beckoned": "came a step closer",
        "dist_very_close": "very close",
        "dist_pretty_close": "pretty close",
        "dist_far": "far away",
        "m_1": "1 meter",
        "m_2": "2 meters",
        "m_3": "3 meters",
        "m_4": "4 meters",
        "m_5": "5 meters",
        "m_6": "6 meters",
        "m_7": "7 meters",
        "m_8": "8 meters",
        "m_9": "9 meters",
        "m_10": "10 meters",
        "m_11": "11 meters",
        "m_12": "12 meters",
        "m_13": "13 meters",
        "m_14": "14 meters",
        "m_15": "15 meters",
        "m_16": "16 meters",
        "m_17": "17 meters",
        "m_18": "18 meters",
        "m_19": "19 meters",
        "m_20": "20 meters",
        "m_25": "25 meters",
        "m_30": "30 meters",
        "m_35": "35 meters",
        "m_40": "40 meters",
        "m_45": "45 meters",
        "m_50": "50 meters",
        "m_60": "60 meters",
        "m_70": "70 meters",
        "m_80": "80 meters",
        "m_90": "90 meters",
        "m_100": "100 meters",
        "m_over100": "over 100 meters",
        "turn_left_ahead": "Left turn coming up.",
        "turn_right_ahead": "Right turn coming up.",
        "off_trail": "You drifted off the trail. Head back toward the path:",
        "route_end": "End of trail reached. Turn around to walk back.",
        "boundary_indoor": "You stepped outside the indoor room. Center is:",
        "home_checkin": "Home Base checked in. Step drift cleared.",
        "room_start": "Room mapping started. Walk along wall one to corner two and tap Mark Corner two.",
        "room_corner2": "Corner two marked. Turn ninety degrees along wall two and tap Finish Room.",
        "room_done": "Room mapped and saved!",
        "call_home_off": "Call home stopped. Adventure resumed!",
        "gps_recovered": "GPS signal recovered.",
        "zone_near_start": "You are back near corner one. You can finish the boundary now.",
        "stride_cal_start": "Stride calibration started. Walk five meters straight ahead and tap Finish Calibration.",
        "stride_cal_done": "Stride length measured and saved!",
        "start_round": "The sound hunt has started! Listen closely for the creatures!",
        "resume_round": "Game resumed! Listen for the creatures.",
        "paused_hint": "The game is paused. Tap Play to continue.",
        "gps_wait": "Waiting for a GPS signal. Take a few steps outdoors.",
        "gps_denied": "GPS permission was denied. Using indoor mode instead.",
        "motion_denied": "Motion sensor permission was denied. On-screen movement buttons are now active.",
        "all_found": "All creatures found! New creatures will appear soon.",
        "report_sent": "Error report sent! No GPS coordinates were shared.",
        "report_offline": "You are offline. The report was saved and will send automatically once you are back online.",
    },
    "da": {
        "clk_1": "klokken et",
        "clk_2": "klokken to",
        "clk_3": "klokken tre",
        "clk_4": "klokken fire",
        "clk_5": "klokken fem",
        "clk_6": "bag dig, klokken seks",
        "clk_7": "klokken syv",
        "clk_8": "klokken otte",
        "clk_9": "klokken ni",
        "clk_10": "klokken ti",
        "clk_11": "klokken elleve",
        "clk_12": "lige frem, klokken tolv",
        "dir_ahead": "lige frem",
        "dir_slight_right": "lidt til højre",
        "dir_right": "til højre",
        "dir_slight_left": "lidt til venstre",
        "dir_left": "til venstre",
        "dir_behind": "bag dig",
        "near": "Lige ved siden af dig! Tryk på Sig hej eller ryst telefonen!",
        "boundary": "Du er uden for spilleområdet! Drej tilbage mod midten:",
        "hurry": "Skynd dig, tiden løber snart ud!",
        "levelup": "Nyt niveau! Super godt gået!",
        "escaped": "Ups! Væsnet slap væk. Et nyt kommer snart!",
        "home_beacon": "Hjemme-fyr! Følg klokken tilbage til midten.",
        "sound_match": "Lyt godt! Hvilket væsen laver denne lyd?",
        "caught": "Sejt fanget!",
        "cal_done": "Retning fremad kalibreret!",
        "riddles_unlocked": "Gåder er nu aktive!",
        "num_1": "Et:",
        "num_2": "To:",
        "num_3": "Tre:",
        "name_cricket": "Fnise-græshoppe",
        "name_frog": "Boblefrø",
        "name_chime": "Vindspils-alf",
        "name_owl": "Skovugle",
        "name_puffin": "Lystig lunde",
        "name_fox": "Skovræv",
        "name_bee": "Honninghumle",
        "beckoned": "kom lidt tættere på",
        "dist_very_close": "meget tæt på",
        "dist_pretty_close": "ret tæt på",
        "dist_far": "langt væk",
        "m_1": "en meter",
        "m_2": "2 meter",
        "m_3": "3 meter",
        "m_4": "4 meter",
        "m_5": "5 meter",
        "m_6": "6 meter",
        "m_7": "7 meter",
        "m_8": "8 meter",
        "m_9": "9 meter",
        "m_10": "10 meter",
        "m_11": "11 meter",
        "m_12": "12 meter",
        "m_13": "13 meter",
        "m_14": "14 meter",
        "m_15": "15 meter",
        "m_16": "16 meter",
        "m_17": "17 meter",
        "m_18": "18 meter",
        "m_19": "19 meter",
        "m_20": "20 meter",
        "m_25": "25 meter",
        "m_30": "30 meter",
        "m_35": "35 meter",
        "m_40": "40 meter",
        "m_45": "45 meter",
        "m_50": "50 meter",
        "m_60": "60 meter",
        "m_70": "70 meter",
        "m_80": "80 meter",
        "m_90": "90 meter",
        "m_100": "100 meter",
        "m_over100": "over 100 meter",
        "turn_left_ahead": "Næste sving er til venstre.",
        "turn_right_ahead": "Næste sving er til højre.",
        "off_trail": "Du er kommet af stien. Gå tilbage mod stien:",
        "route_end": "Enden af ruten er nået. Vend om for at gå tilbage.",
        "boundary_indoor": "Du er uden for rummet. Midten er:",
        "home_checkin": "Hjemmebase bekræftet. Skridtafvigelse nulstillet.",
        "room_start": "Kortlægning af rum startet. Gå langs væg et til hjørne to og tryk på Marker hjørne to.",
        "room_corner2": "Hjørne to markeret. Drej halvfems grader langs næste væg og tryk på Afslut rum.",
        "room_done": "Rum kortlagt og gemt!",
        "call_home_off": "Kald hjem stoppet. Eventyret fortsætter!",
        "gps_recovered": "GPS-signalet er tilbage.",
        "zone_near_start": "Du er tilbage tæt på første hjørne. Du kan afslutte området nu.",
        "stride_cal_start": "Skridtmåling startet. Gå fem meter lige frem og tryk på Afslut måling.",
        "stride_cal_done": "Skridtlængde målt og gemt!",
        "start_round": "Lydjagten er begyndt! Lyt godt efter væsnerne!",
        "resume_round": "Spillet fortsætter! Lyt efter væsnerne.",
        "paused_hint": "Spillet er på pause. Tryk på Spil for at fortsætte.",
        "gps_wait": "Venter på GPS-signal. Gå et par skridt udendørs.",
        "gps_denied": "GPS-adgang blev afvist. Bruger indendørs tilstand i stedet.",
        "motion_denied": "Bevægelsessensor blev afvist. Bevægelsesknapper på skærmen er nu aktive.",
        "all_found": "Alle væsner fundet! Nye væsner dukker snart op.",
        "report_sent": "Fejlrapport sendt! Ingen GPS-koordinater blev delt.",
        "report_offline": "Du er offline. Rapporten blev gemt og sendes automatisk, når du er online igen.",
    },
}

EXTRA_RIDDLES = {
    "cricket": {
        "is": {
            "r2": "Ég er kringlóttur og hoppa hátt þegar þú kastar mér í leik. Hvað er ég?",
            "h1": "Ég á fjóra fætur en get ekki gengið, og þú situr á mér. Hvað er ég?",
        },
        "en": {
            "r2": "I am round and bounce high when you play catch with me. What am I?",
            "h1": "I have four legs yet cannot walk, and you sit upon me. What am I?",
        },
        "da": {
            "r2": "Jeg er rund og hopper højt når du kaster mig i leg. Hvad er jeg?",
            "h1": "Jeg har fire ben men kan ikke gå, og du sidder på mig. Hvad er jeg?",
        },
    },
    "frog": {
        "is": {
            "r2": "Ég hef vængi úr fiðri, byggi hreiður í trjám og syng á morgnana. Hvað er ég?",
            "h1": "Ég er fullur af götum en samt get ég haldið miklu vatni. Hvað er ég?",
        },
        "en": {
            "r2": "I have feathers and wings, build a cozy nest, and sing in the morning. What am I?",
            "h1": "I am full of tiny holes, yet I hold lots of water. What am I?",
        },
        "da": {
            "r2": "Jeg har fjer og vinger, bygger rede og synger om morgenen. Hvad er jeg?",
            "h1": "Jeg er fuld af huller, og alligevel holder jeg på meget vand. Hvad er jeg?",
        },
    },
    "chime": {
        "is": {
            "r2": "Ég er mjúkur og kaldur á veturna og þú getur búið til kúlur úr mér. Hvað er ég?",
            "h1": "Ég stækka því meira sem þú tekur af mér. Hvað er ég?",
        },
        "en": {
            "r2": "I am cold and white in winter, and you can roll me into a snowman. What am I?",
            "h1": "The more you take away from me, the larger I become. What am I?",
        },
        "da": {
            "r2": "Jeg er kold og hvid om vinteren, og du kan trille mig til en snemand. Hvad er jeg?",
            "h1": "Jo mere du fjerner fra mig, jo større bliver jeg. Hvad er jeg?",
        },
    },
    "owl": {
        "is": {
            "r2": "Ég ljóma hátt á næturhimninum og breyti stundum um lögun eins og ostsneið. Hvað er ég?",
            "h1": "Ég á greinar og lauf en engan ávöxt, samt get ég kveikt hlýjan eld. Hvað er ég?",
        },
        "en": {
            "r2": "I glow softly in the night sky and change from a circle to a silver crescent. What am I?",
            "h1": "I have bark like a puppy but cannot bark at all, and I shade the park. What am I?",
        },
        "da": {
            "r2": "Jeg lyser på nattehimlen og skifter form fra en rund skive til en lille båd. Hvad er jeg?",
            "h1": "Jeg har bark men kan ikke gø, og jeg giver skygge i parken. Hvad er jeg?",
        },
    },
    "puffin": {
        "is": {
            "r2": "Ég sigli á öldunum, hef segl og ferðast yfir bláa hafið. Hvað er ég?",
            "h1": "Ég kem einu sinni í mínútu og tvisvar í andartaki, en aldrei í þúsund árum. Hvaða stafur er ég?",
        },
        "en": {
            "r2": "I glide across sea waves with wind in my sails and carry explorers to islands. What am I?",
            "h1": "I glide over tall ocean waves without fins, carrying wind inside a triangle of cloth. What am I?",
        },
        "da": {
            "r2": "Jeg glider hen over bølgerne med vind i sejlene. Hvad er jeg?",
            "h1": "Jeg har sejl men ingen vinger og glider over havet med vinden. Hvad er jeg?",
        },
    },
    "fox": {
        "is": {
            "r2": "Ég vex hátt upp til himins með brúnan stofn og græn lauf á sumrin. Hvað er ég?",
            "h1": "Ég á tennur sem tyggja ekkert og tennurnar mínar halda hurðum lokuðum. Hvað er ég?",
        },
        "en": {
            "r2": "I stand tall in the forest with a wooden trunk, deep roots, and rustling leaves. What am I?",
            "h1": "I have teeth that never bite, and turning me lets you open a locked treasure door. What am I?",
        },
        "da": {
            "r2": "Jeg står højt i skoven med stamme, rødder og raslende blade. Hvad er jeg?",
            "h1": "Jeg har tænder der aldrig bider, og når du drejer mig åbner jeg en låst dør. Hvad er jeg?",
        },
    },
    "bee": {
        "is": {
            "r2": "Ég á fjögur litrík vængi og flýg hljóðlega á milli blóma á sumrin. Hvað er ég?",
            "h1": "Ég er léttur eins og fjöður, en jafnvel sterkasti maður getur ekki haldið mér lengi. Hvað er ég?",
        },
        "en": {
            "r2": "I flutter silently on four colorful wings from flower to flower in summer. What am I?",
            "h1": "I am as light as a feather, yet even the strongest giant cannot hold me for long. What am I?",
        },
        "da": {
            "r2": "Jeg flagrer stille på fire farverige vinger fra blomst til blomst. Hvad er jeg?",
            "h1": "Jeg er let som en fjer, men selv den stærkeste kan ikke holde mig længe. Hvad er jeg?",
        },
    },
}


def _clip_cache_path(prefix, vkey, pitch_factor, text):
    sig = hashlib.sha256(f"{vkey}|{pitch_factor:.3f}|{text}".encode("utf-8")).hexdigest()[:8]
    return os.path.join(EXTRA_DIR, f"{prefix}_{sig}.mp3")


def synth_clip(voice_obj, text, pitch_factor, out_mp3):
    if os.path.exists(out_mp3) and os.path.getsize(out_mp3) > 400:
        return
    tmp_wav = out_mp3 + ".tmp.wav"
    with wave.open(tmp_wav, "wb") as wf:
        voice_obj.synthesize_wav(text, wf)

    sr = voice_obj.config.sample_rate
    if abs(pitch_factor - 1.0) > 0.01:
        af = f"asetrate={int(sr * pitch_factor)},aresample=44100,atempo={1.0 / pitch_factor:.4f},loudnorm=I=-16:TP=-1.5:LRA=11"
    else:
        af = "aresample=44100,loudnorm=I=-16:TP=-1.5:LRA=11"

    subprocess.run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", tmp_wav, "-ac", "1", "-ar", "44100", "-af", af, "-b:a", "48k", out_mp3
    ], check=True)
    os.remove(tmp_wav)


def main(force_keys=None):
    force_set = set(force_keys or [])
    with open(BUNDLE_PATH, "r", encoding="utf-8") as f:
        bundle = json.load(f)

    orig_sfx = len(bundle["sfx"])
    orig_tts = len(bundle["tts"])
    assert orig_sfx == 7, f"Expected 7 SFX, found {orig_sfx}"
    assert orig_tts >= 189, f"Expected >=189 TTS, found {orig_tts}"
    orig_keys = set(bundle["tts"].keys())

    loaded_voices = {}
    def get_voice(vkey):
        if vkey not in loaded_voices:
            print(f"[Piper] Loading {vkey}...", flush=True)
            loaded_voices[vkey] = PiperVoice.load(VOICES_ONNX[vkey])
        return loaded_voices[vkey]

    added = 0
    # 1. Offline System Clips (is/en/da) — synthesize missing or explicitly forced keys (text-hashed cache prevents stale audio)
    for lang, mapping in SYS_CLIPS.items():
        vkey, pitch = SYS_VOICE_MAP[lang]
        for skey, text in mapping.items():
            clip_id = f"{lang}|sys|{skey}"
            if clip_id in orig_keys and clip_id not in force_set and skey not in force_set:
                continue
            vobj = get_voice(vkey)
            out_mp3 = _clip_cache_path(f"{lang}_sys_{skey}", vkey, pitch, text)
            synth_clip(vobj, text, pitch, out_mp3)
            with open(out_mp3, "rb") as f:
                bundle["tts"][clip_id] = base64.b64encode(f.read()).decode("ascii")
            added += 1

    # 2. Extra Riddles r2 & h1 per creature per language (skip any already present unless forced)
    for cid, lang_map in EXTRA_RIDDLES.items():
        for lang, rmap in lang_map.items():
            vkey, pitch = CREATURE_VOICE_MAP[lang][cid]
            for lkey, text in rmap.items():
                clip_id = f"{lang}|{cid}|{lkey}"
                if clip_id in orig_keys and clip_id not in force_set:
                    continue
                vobj = get_voice(vkey)
                out_mp3 = _clip_cache_path(f"{lang}_{cid}_{lkey}", vkey, pitch, text)
                synth_clip(vobj, text, pitch, out_mp3)
                with open(out_mp3, "rb") as f:
                    bundle["tts"][clip_id] = base64.b64encode(f.read()).decode("ascii")
                added += 1

    # Verify zero original Gemini/SFX keys lost
    assert set(bundle["sfx"].keys()) == {'bee', 'chime', 'cricket', 'fox', 'frog', 'owl', 'puffin'}
    assert orig_keys.issubset(bundle["tts"].keys())

    tmp_bundle = BUNDLE_PATH + ".tmp"
    with open(tmp_bundle, "w", encoding="utf-8") as f:
        json.dump(bundle, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp_bundle, BUNDLE_PATH)

    print(f"[DONE] Preserved {orig_sfx} SFX + {orig_tts} existing clips; synthesized {added} Piper clips -> {len(bundle['tts'])} total TTS ({os.path.getsize(BUNDLE_PATH)/1024:.1f} KB)")


if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser(description="Build offline Piper system audio clips and merge into audio_cache/audio_bundle.json.")
    ap.add_argument("--force", nargs="*", default=[], help="Clip keys or full IDs (e.g. near or is|sys|near) to re-synthesize even if already present.")
    args = ap.parse_args()
    main(force_keys=args.force)
