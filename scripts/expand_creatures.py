"""
Produce brand-new whimsical creatures (Wikimedia Commons SFX + batched 9-line
Gemini 3.8 TTS sessions + DP auto-slicing) until the Gemini TTS daily quota runs out.
"""

import base64
import json
import os
import re
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
import wave

from piper import PiperVoice
from batch_gemini_tts import generate_master_wav, slice_master_to_clips

AUDIO_DIR = "audio_cache"
SFX_DIR = os.path.join(AUDIO_DIR, "sfx")
PIPER_MODELS_DIR = "piper_models"
PIPER_FALLBACK_DIR = os.path.join(AUDIO_DIR, "piper_expanded")
os.makedirs(SFX_DIR, exist_ok=True)
os.makedirs(PIPER_FALLBACK_DIR, exist_ok=True)

WIKI_UA = "SoundSeekersEducationGame/1.0 (https://example.org/soundseekers; educational-om-game)"

NEW_CREATURES = [
    {
        "id": "puffin",
        "color": "#f87171",
        "intervalMs": 2400,
        "voice": "Aoede",
        "names": {"is": "Lundi Lúðrasveinn", "en": "Puddle Puffin", "da": "Lystig lunde"},
        "sfx": {
            "title": "File:Atlantic Puffin (Fratercula arctica) (W1CDR0001416 BD3).ogg",
            "start": "1.0",
            "duration": "2.4"
        },
        "style": (
            "breezy, giggly, cheerful Icelandic sea puffin performing a whimsical children's "
            "storybook voice, bubbly seaside energy, pausing silently between separate takes"
        ),
        "lines": {
            "is": [
                ("r0", "<giggle> Úúú, hæ hæ! <gasp> Þú fannst bjargið mitt! Hlustaðu á gátuna mína! Ég er hvítur, kaldur og dett mjúklega af himninum á veturna. Hvað er ég?"),
                ("r1", "<giggle> Hí hí, þú ert aftur komin! Hér er gul gáta! Ég er boginn og gulur ávöxtur sem þarf að flysja áður en maður borðar mig. Hvað er ég?"),
                ("m0", "<gasp> Frábært hjá þér! Hér er snúin gáta! Ég er með fjóra fætur en ég get hvorki gengið né hlaupið, og fólk borðar við mig. Hvað er ég?"),
                ("h0", "<giggle> <gasp> Vá, þú þorir í þessa! Ég er léttur eins og fjöður, en jafnvel sterkasta manneskja getur ekki haldið mér í tvær mínútur. Hvað er ég?"),
                ("win", "<gasp> <laugh> Jááá! Rétt hjá þér! Þú mátt fljúga með mér yfir hafið!"),
                ("win2", "<giggle> Vííí! <laugh> Þú ert algjör lundasnillingur!"),
                ("wrong", "<giggle> Úps, ekki alveg! <chuckle> Ég flýg yfir öldurnar á nýjan klett!"),
                ("wrong2", "<giggle> Hí hí, næstum því! Búbú, eltu mig með eyrunum!"),
                ("fact", "<giggle> Vissir þú þetta? Lundi getur haldið yfir tíu sílum í gogginum í einu og blakar vængjunum fjögur hundruð sinnum á mínútu!")
            ],
            "en": [
                ("r0", "<giggle> Ooooh, hi there! <gasp> You found my sea cliff! Listen to my riddle! I am white, soft, and cold, and I fall quietly from winter clouds. What am I?"),
                ("r1", "<giggle> Hee hee, welcome back! Here is a yummy riddle! I am curved and bright yellow, and you peel my coat before you eat me. What am I?"),
                ("m0", "<gasp> Nice tracking! Here is a tricky riddle! I have four legs, yet I can never walk or run, and families eat dinner on me. What am I?"),
                ("h0", "<giggle> <gasp> Ooh, brave choice! I am light as a feather, yet even the strongest person cannot hold me for two minutes. What am I?"),
                ("win", "<gasp> <laugh> Yeees! Spot on! Let us soar over the ocean waves!"),
                ("win2", "<giggle> Wheee! <laugh> You solved my cliffside riddle like a pro!"),
                ("wrong", "<giggle> Oops, not quite! <chuckle> I am flapping to a new sea rock!"),
                ("wrong2", "<giggle> Hee hee, close! Splashy flap, chase my voice again!"),
                ("fact", "<giggle> Puffin fact! Atlantic puffins can hold ten little fish in their colorful beaks at once and flap four hundred times a minute!")
            ],
            "da": [
                ("r0", "<giggle> Åååh, hej hej! <gasp> Du fandt min klippe! Lyt til min gåde! Jeg er hvid, blød og kold, og falder stille ned om vinteren. Hvad er jeg?"),
                ("r1", "<giggle> Hihi, der er du igen! Her er en lækker gåde! Jeg er krum og gul, og du skal skrælle mig før du spiser mig. Hvad er jeg?"),
                ("m0", "<gasp> Flot fundet! Her er en sværere gåde! Jeg har fire ben, men jeg kan hverken gå eller løbe, og man spiser ved mig. Hvad er jeg?"),
                ("h0", "<giggle> <gasp> Uh, modigt! Jeg er let som en fjer, men selv den stærkeste person kan ikke holde mig i to minutter. Hvad er jeg?"),
                ("win", "<gasp> <laugh> Jaaa! Helt rigtigt! Lad os flyve over bølgerne!"),
                ("win2", "<giggle> Juhu! <laugh> Du løste gåden som en ægte lunde-ven!"),
                ("wrong", "<giggle> Ups, ikke helt! <chuckle> Jeg basker hen til en ny klippe!"),
                ("wrong2", "<giggle> Hihi, næsten! Plask, find mig igen med ørerne!"),
                ("fact", "<giggle> Sjov fakta! Lunder kan holde ti små fisk i deres farverige næb på én gang og baske fire hundrede gange i minuttet!")
            ]
        },
        "riddles": {
            "is": {
                "easy": [
                    {"key": "r0", "q": "Ég er hvítur, kaldur og dett mjúklega af himninum á veturna. Hvað er ég?", "choices": ["Snjór", "Eldur", "Klukka"], "correct": 0},
                    {"key": "r1", "q": "Ég er boginn og gulur ávöxtur sem þarf að flysja áður en maður borðar mig. Hvað er ég?", "choices": ["Epli", "Banani", "Brauð"], "correct": 1}
                ],
                "medium": [
                    {"key": "m0", "q": "Ég er með fjóra fætur en ég get hvorki gengið né hlaupið, og fólk borðar við mig. Hvað er ég?", "choices": ["Hestur", "Borð", "Ský"], "correct": 1},
                    {"key": "r1", "q": "Ég er boginn og gulur ávöxtur sem þarf að flysja áður en maður borðar mig. Hvað er ég?", "choices": ["Epli", "Banani", "Brauð"], "correct": 1}
                ],
                "hard": [
                    {"key": "h0", "q": "Ég er léttur eins og fjöður, en jafnvel sterkasta manneskja getur ekki haldið mér í tvær mínútur. Hvað er ég?", "choices": ["Andardráttur", "Steinn", "Bók"], "correct": 0},
                    {"key": "m0", "q": "Ég er með fjóra fætur en ég get hvorki gengið né hlaupið, og fólk borðar við mig. Hvað er ég?", "choices": ["Hestur", "Borð", "Ský"], "correct": 1}
                ]
            },
            "en": {
                "easy": [
                    {"key": "r0", "q": "I am white, soft, and cold, and I fall quietly from winter clouds. What am I?", "choices": ["Snow", "Fire", "A Clock"], "correct": 0},
                    {"key": "r1", "q": "I am curved and bright yellow, and you peel my coat before you eat me. What am I?", "choices": ["An Apple", "A Banana", "Bread"], "correct": 1}
                ],
                "medium": [
                    {"key": "m0", "q": "I have four legs, yet I can never walk or run, and families eat dinner on me. What am I?", "choices": ["A Horse", "A Table", "A Cloud"], "correct": 1},
                    {"key": "r1", "q": "I am curved and bright yellow, and you peel my coat before you eat me. What am I?", "choices": ["An Apple", "A Banana", "Bread"], "correct": 1}
                ],
                "hard": [
                    {"key": "h0", "q": "I am light as a feather, yet even the strongest person cannot hold me for two minutes. What am I?", "choices": ["Your Breath", "A Rock", "A Book"], "correct": 0},
                    {"key": "m0", "q": "I have four legs, yet I can never walk or run, and families eat dinner on me. What am I?", "choices": ["A Horse", "A Table", "A Cloud"], "correct": 1}
                ]
            },
            "da": {
                "easy": [
                    {"key": "r0", "q": "Jeg er hvid, blød og kold, og falder stille ned om vinteren. Hvad er jeg?", "choices": ["Sne", "Ild", "Et ur"], "correct": 0},
                    {"key": "r1", "q": "Jeg er krum og gul, og du skal skrælle mig før du spiser mig. Hvad er jeg?", "choices": ["Et æble", "En banan", "Brød"], "correct": 1}
                ],
                "medium": [
                    {"key": "m0", "q": "Jeg har fire ben, men jeg kan hverken gå eller løbe, og man spiser ved mig. Hvad er jeg?", "choices": ["En hest", "Et bord", "En sky"], "correct": 1},
                    {"key": "r1", "q": "Jeg er krum og gul, og du skal skrælle mig før du spiser mig. Hvad er jeg?", "choices": ["Et æble", "En banan", "Brød"], "correct": 1}
                ],
                "hard": [
                    {"key": "h0", "q": "Jeg er let som en fjer, men selv den stærkeste person kan ikke holde mig i to minutter. Hvad er jeg?", "choices": ["Dit åndedræt", "En sten", "En bog"], "correct": 0},
                    {"key": "m0", "q": "Jeg har fire ben, men jeg kan hverken gå eller løbe, og man spiser ved mig. Hvad er jeg?", "choices": ["En hest", "Et bord", "En sky"], "correct": 1}
                ]
            }
        },
        "fact": {
            "is": "Lundi getur haldið yfir tíu sílum í gogginum í einu og blakar vængjunum fjögur hundruð sinnum á mínútu!",
            "en": "Atlantic puffins can hold ten little fish in their colorful beaks at once and flap four hundred times a minute!",
            "da": "Lunder kan holde ti små fisk i deres farverige næb på én gang og baske fire hundrede gange i minuttet!"
        }
    },
    {
        "id": "fox",
        "color": "#fb923c",
        "intervalMs": 2300,
        "voice": "Leda",
        "names": {"is": "Skógarrefur", "en": "Whisper Fox", "da": "Skovræv"},
        "sfx": {
            "title": "File:Vulpes vulpes, at Henclová, Slovakia XC108315.mp3",
            "start": "0.0",
            "duration": "2.2"
        },
        "style": (
            "youthful, clever, giggly mischievous fairy-tale forest fox speaking excitedly "
            "to a child, sparkling playful curiosity, pausing silently between separate takes"
        ),
        "lines": {
            "is": [
                ("r0", "<giggle> Hæ vinur! <gasp> Þú fannst refaholuna mína! Hlustaðu á gátuna! Ég skín silfraður á næturhimninum og breyti stundum um lögun. Hvað er ég?"),
                ("r1", "<giggle> Hí hí, þú fannst skottið mitt! Hvað er ég? Ég er mjúk og loðin, elska að mala og drekka mjólk úr skál."),
                ("m0", "<chuckle> Sniðugt! Hér er snúin gáta! Ég á fullt af tönnum en ég bít aldrei, og ég hjálpa þér að greiða hárið. Hvað er ég?"),
                ("h0", "<gasp> <giggle> Nú reynir á! Ég ferðast um allan heiminn þótt ég sitji alltaf fastur í sama horninu. Hvað er ég?"),
                ("win", "<laugh> Jibbí! Alveg hárrétt! Þú ert slægari en refur!"),
                ("win2", "<giggle> Vááá! <laugh> Skottið mitt dansar af gleði!"),
                ("wrong", "<giggle> Úps, ekki rétt! <chuckle> Svisj! Ég skýst bak við næsta runna!"),
                ("wrong2", "<giggle> Hí hí, næstum því! Ég læðist í nýjan felustað!"),
                ("fact", "<chuckle> Vissir þú þetta? Refir nota segulsvið jarðar til að reikna út hvar bráðin leynist undir djúpum snjó!")
            ],
            "en": [
                ("r0", "<giggle> Hi friend! <gasp> You found my cozy den! Listen to my riddle! I glow silver in the night sky and slowly change my shape. What am I?"),
                ("r1", "<giggle> Hee hee, you spotted my fluffy tail! What am I? I have soft whiskers, I love to purr, and I curl up for sunny naps."),
                ("m0", "<chuckle> Clever ears! Here is a tricky riddle! I have lots of teeth, yet I never take a bite, and I untangle your hair. What am I?"),
                ("h0", "<gasp> <giggle> Time for a brain teaser! I travel all around the world while staying stuck in one corner. What am I?"),
                ("win", "<laugh> Yippee! That is right! You are clever as a fox!"),
                ("win2", "<giggle> Woo-hoo! <laugh> My fluffy tail is wagging with joy!"),
                ("wrong", "<giggle> Oops, not quite! <chuckle> Swoosh! I am dashing behind a new bush!"),
                ("wrong2", "<giggle> Hee hee, nice try! Off I tiptoe into the woods!"),
                ("fact", "<chuckle> Fox fact! Foxes can sense Earth's magnetic field to aim their leaps at mice hidden deep under snow!")
            ],
            "da": [
                ("r0", "<giggle> Hej ven! <gasp> Du fandt min rævehule! Lyt til min gåde! Jeg lyser sølv på nattehimlen og skifter langsomt form. Hvad er jeg?"),
                ("r1", "<giggle> Hihi, du fandt min buskede hale! Hvad er jeg? Jeg har blød pels, knurhår og elsker at spinde i solen."),
                ("m0", "<chuckle> Kloge ører! Her er en sværere gåde! Jeg har masser af tænder men bider aldrig, og jeg reder dit hår. Hvad er jeg?"),
                ("h0", "<gasp> <giggle> Nu bliver det svært! Jeg rejser jorden rundt, selvom jeg altid sidder fast i et hjørne. Hvad er jeg?"),
                ("win", "<laugh> Jubii! Helt rigtigt! Du er lige så snu som en ræv!"),
                ("win2", "<giggle> Juhu! <laugh> Min hale logrer af glæde!"),
                ("wrong", "<giggle> Ups, ikke helt! <chuckle> Svup! Jeg smutter bag en ny busk!"),
                ("wrong2", "<giggle> Hihi, næsten! Jeg lister videre i skoven!"),
                ("fact", "<chuckle> Rævefakta! Ræve bruger jordens magnetfelt til at høre og ramme mus dybt under sneen!")
            ]
        },
        "riddles": {
            "is": {
                "easy": [
                    {"key": "r0", "q": "Ég skín silfraður á næturhimninum og breyti stundum um lögun. Hvað er ég?", "choices": ["Máninn", "Epli", "Tromma"], "correct": 0},
                    {"key": "r1", "q": "Ég er mjúk og loðin, elska að mala og drekka mjólk úr skál. Hvað er ég?", "choices": ["Köttur", "Fiskur", "Bíll"], "correct": 0}
                ],
                "medium": [
                    {"key": "m0", "q": "Ég á fullt af tönnum en ég bít aldrei, og ég hjálpa þér að greiða hárið. Hvað er ég?", "choices": ["Hákarl", "Greiða", "Steinn"], "correct": 1},
                    {"key": "r1", "q": "Ég er mjúk og loðin, elska að mala og drekka mjólk úr skál. Hvað er ég?", "choices": ["Köttur", "Fiskur", "Bíll"], "correct": 0}
                ],
                "hard": [
                    {"key": "h0", "q": "Ég ferðast um allan heiminn þótt ég sitji alltaf fastur í sama horninu. Hvað er ég?", "choices": ["Frímerki", "Flugvél", "Klukka"], "correct": 0},
                    {"key": "m0", "q": "Ég á fullt af tönnum en ég bít aldrei, og ég hjálpa þér að greiða hárið. Hvað er ég?", "choices": ["Hákarl", "Greiða", "Steinn"], "correct": 1}
                ]
            },
            "en": {
                "easy": [
                    {"key": "r0", "q": "I glow silver in the night sky and slowly change my shape. What am I?", "choices": ["The Moon", "An Apple", "A Drum"], "correct": 0},
                    {"key": "r1", "q": "I have soft whiskers, I love to purr, and I curl up for sunny naps. What am I?", "choices": ["A Cat", "A Fish", "A Car"], "correct": 0}
                ],
                "medium": [
                    {"key": "m0", "q": "I have lots of teeth, yet I never take a bite, and I untangle your hair. What am I?", "choices": ["A Shark", "A Comb", "A Rock"], "correct": 1},
                    {"key": "r1", "q": "I have soft whiskers, I love to purr, and I curl up for sunny naps. What am I?", "choices": ["A Cat", "A Fish", "A Car"], "correct": 0}
                ],
                "hard": [
                    {"key": "h0", "q": "I travel all around the world while staying stuck in one corner. What am I?", "choices": ["A Postage Stamp", "An Airplane", "A Clock"], "correct": 0},
                    {"key": "m0", "q": "I have lots of teeth, yet I never take a bite, and I untangle your hair. What am I?", "choices": ["A Shark", "A Comb", "A Rock"], "correct": 1}
                ]
            },
            "da": {
                "easy": [
                    {"key": "r0", "q": "Jeg lyser sølv på nattehimlen og skifter langsomt form. Hvad er jeg?", "choices": ["Månen", "Et æble", "En tromme"], "correct": 0},
                    {"key": "r1", "q": "Jeg har blød pels, knurhår og elsker at spinde i solen. Hvad er jeg?", "choices": ["En kat", "En fisk", "En bil"], "correct": 0}
                ],
                "medium": [
                    {"key": "m0", "q": "Jeg har masser af tænder men bider aldrig, og jeg reder dit hår. Hvad er jeg?", "choices": ["En haj", "En kam", "En sten"], "correct": 1},
                    {"key": "r1", "q": "Jeg har blød pels, knurhår og elsker at spinde i solen. Hvad er jeg?", "choices": ["En kat", "En fisk", "En bil"], "correct": 0}
                ],
                "hard": [
                    {"key": "h0", "q": "Jeg rejser jorden rundt, selvom jeg altid sidder fast i et hjørne. Hvad er jeg?", "choices": ["Et frimærke", "Et fly", "Et ur"], "correct": 0},
                    {"key": "m0", "q": "Jeg har masser af tænder men bider aldrig, og jeg reder dit hår. Hvad er jeg?", "choices": ["En haj", "En kam", "En sten"], "correct": 1}
                ]
            }
        },
        "fact": {
            "is": "Refir nota segulsvið jarðar til að reikna út hvar bráðin leynist undir djúpum snjó!",
            "en": "Foxes can sense Earth's magnetic field to aim their leaps at mice hidden deep under snow!",
            "da": "Ræve bruger jordens magnetfelt til at høre og ramme mus dybt under sneen!"
        }
    },
    {
        "id": "bee",
        "color": "#facc15",
        "intervalMs": 2100,
        "voice": "Autonoe",
        "names": {"is": "Hunangshumla", "en": "Honey Bumble", "da": "Honninghumle"},
        "sfx": {
            "title": "File:Bombus buzz.ogg",
            "start": "0.5",
            "duration": "2.2"
        },
        "style": (
            "bright, buzzy, giggly cheerful enchanted meadow bumblebee speaking happily to a child, "
            "sunny joyful storybook tone, pausing silently between separate takes"
        ),
        "lines": {
            "is": [
                ("r0", "<giggle> Bzzzz, hæ hæ! <gasp> Þú heyrðir suðið mitt! Hlustaðu á gátuna! Ég vex í garðinum, er litríkt og ilmar yndislega fyrir býflugur. Hvað er ég?"),
                ("r1", "<giggle> Bzzzz, velkomin aftur! Hvað er ég? Ég er gullið og sætt góðgæti sem býflugur búa til úr blómasafa."),
                ("m0", "<chuckle> Bzzzz, gott hjá þér! Hér er snúin gáta! Ég á háls en ekkert höfuð, og þú hellir vatni úr mér. Hvað er ég?"),
                ("h0", "<gasp> <giggle> Erfið humlugáta! Ég er lítil hvít fjársjóðskista sem verður að opna áður en hægt er að nota mig, en á enga læsingu. Hvað er ég?"),
                ("win", "<laugh> Bzzzz, jááá! Sætasta svarið í dag!"),
                ("win2", "<giggle> Húrra! <laugh> Þú dansar býflugudansinn eins og meistari!"),
                ("wrong", "<giggle> Bzzzz, úps, ekki alveg! <chuckle> Ég flýg yfir í næsta blómabeð!"),
                ("wrong2", "<giggle> Hí hí, næstum því! Bzzzz, reyndu að finna blómið mitt aftur!"),
                ("fact", "<giggle> Vissir þú þetta? Býflugur tala saman með því að dansa áttudans til að vísa vinkonum sínum á bestu blómin!")
            ],
            "en": [
                ("r0", "<giggle> Bzzzz, hi there! <gasp> You heard my happy buzz! Listen! I grow in gardens, have bright petals, and smell wonderful to bees. What am I?"),
                ("r1", "<giggle> Bzzzz, hello again! What am I? I am golden, sweet, and sticky, and busy bees make me from nectar."),
                ("m0", "<chuckle> Bzzzz, clever you! Here is a tricky riddle! I have a neck, yet I have no head, and you pour water from me. What am I?"),
                ("h0", "<gasp> <giggle> Tough bumble riddle! I must be broken before you can use me, yet I have no lock or key. What am I?"),
                ("win", "<laugh> Bzzzz, yeees! Sweetest answer ever!"),
                ("win2", "<giggle> Hooray! <laugh> You are doing the happy bee wiggle dance!"),
                ("wrong", "<giggle> Bzzzz, oops, not quite! <chuckle> Off I zoom to another flower patch!"),
                ("wrong2", "<giggle> Hee hee, almost! Bzzzz, follow my wings to find me!"),
                ("fact", "<giggle> Bee fact! Honeybees share directions to the best flowers by performing a figure-eight waggle dance!")
            ],
            "da": [
                ("r0", "<giggle> Bzzzz, hej hej! <gasp> Du hørte min summen! Lyt! Jeg vokser i haven, har smukke blade og dufter dejligt for bier. Hvad er jeg?"),
                ("r1", "<giggle> Bzzzz, hej igen! Hvad er jeg? Jeg er gylden og sød, og flittige bier laver mig af nektar."),
                ("m0", "<chuckle> Bzzzz, flot gået! Her er en sværere gåde! Jeg har en hals men intet hoved, og du hælder vand fra mig. Hvad er jeg?"),
                ("h0", "<gasp> <giggle> Svær humlegåde! Jeg skal knækkes før du kan bruge mig, men jeg har ingen lås. Hvad er jeg?"),
                ("win", "<laugh> Bzzzz, jaaa! Det sødeste svar i dag!"),
                ("win2", "<giggle> Hurra! <laugh> Du danser den glade bidans som en stjerne!"),
                ("wrong", "<giggle> Bzzzz, ups, ikke helt! <chuckle> Jeg summer hen til et nyt blomsterbed!"),
                ("wrong2", "<giggle> Hihi, næsten! Bzzzz, følg min summen igen!"),
                ("fact", "<giggle> Bifakta! Honningbier fortæller vej til de bedste blomster ved at danse en særlig vrikkedans!")
            ]
        },
        "riddles": {
            "is": {
                "easy": [
                    {"key": "r0", "q": "Ég vex í garðinum, er litríkt og ilmar yndislega fyrir býflugur. Hvað er ég?", "choices": ["Blóm", "Steinn", "Skór"], "correct": 0},
                    {"key": "r1", "q": "Ég er gullið og sætt góðgæti sem býflugur búa til úr blómasafa. Hvað er ég?", "choices": ["Salt", "Hunang", "Snjór"], "correct": 1}
                ],
                "medium": [
                    {"key": "m0", "q": "Ég á háls en ekkert höfuð, og þú hellir vatni úr mér. Hvað er ég?", "choices": ["Flaska", "Gíraffi", "Hattur"], "correct": 0},
                    {"key": "r1", "q": "Ég er gullið og sætt góðgæti sem býflugur búa til úr blómasafa. Hvað er ég?", "choices": ["Salt", "Hunang", "Snjór"], "correct": 1}
                ],
                "hard": [
                    {"key": "h0", "q": "Ég er lítil hvít fjársjóðskista sem verður að brjóta áður en hægt er að nota mig, en á enga læsingu. Hvað er ég?", "choices": ["Egg", "Kassi", "Lás"], "correct": 0},
                    {"key": "m0", "q": "Ég á háls en ekkert höfuð, og þú hellir vatni úr mér. Hvað er ég?", "choices": ["Flaska", "Gíraffi", "Hattur"], "correct": 0}
                ]
            },
            "en": {
                "easy": [
                    {"key": "r0", "q": "I grow in gardens, have bright petals, and smell wonderful to bees. What am I?", "choices": ["A Flower", "A Stone", "A Shoe"], "correct": 0},
                    {"key": "r1", "q": "I am golden, sweet, and sticky, and busy bees make me from nectar. What am I?", "choices": ["Salt", "Honey", "Snow"], "correct": 1}
                ],
                "medium": [
                    {"key": "m0", "q": "I have a neck, yet I have no head, and you pour water from me. What am I?", "choices": ["A Bottle", "A Giraffe", "A Hat"], "correct": 0},
                    {"key": "r1", "q": "I am golden, sweet, and sticky, and busy bees make me from nectar. What am I?", "choices": ["Salt", "Honey", "Snow"], "correct": 1}
                ],
                "hard": [
                    {"key": "h0", "q": "I must be broken before you can use me, yet I have no lock or key. What am I?", "choices": ["An Egg", "A Box", "A Lock"], "correct": 0},
                    {"key": "m0", "q": "I have a neck, yet I have no head, and you pour water from me. What am I?", "choices": ["A Bottle", "A Giraffe", "A Hat"], "correct": 0}
                ]
            },
            "da": {
                "easy": [
                    {"key": "r0", "q": "Jeg vokser i haven, har smukke blade og dufter dejligt for bier. Hvad er jeg?", "choices": ["En blomst", "En sten", "En sko"], "correct": 0},
                    {"key": "r1", "q": "Jeg er gylden og sød, og flittige bier laver mig af nektar. Hvad er jeg?", "choices": ["Salt", "Honning", "Sne"], "correct": 1}
                ],
                "medium": [
                    {"key": "m0", "q": "Jeg har en hals men intet hoved, og du hælder vand fra mig. Hvad er jeg?", "choices": ["En flaske", "En giraf", "En hat"], "correct": 0},
                    {"key": "r1", "q": "Jeg er gylden og sød, og flittige bier laver mig af nektar. Hvad er jeg?", "choices": ["Salt", "Honning", "Sne"], "correct": 1}
                ],
                "hard": [
                    {"key": "h0", "q": "Jeg skal knækkes før du kan bruge mig, men jeg har ingen lås. Hvad er jeg?", "choices": ["Et æg", "En kasse", "En lås"], "correct": 0},
                    {"key": "m0", "q": "Jeg har en hals men intet hoved, og du hælder vand fra mig. Hvad er jeg?", "choices": ["En flaske", "En giraf", "En hat"], "correct": 0}
                ]
            }
        },
        "fact": {
            "is": "Býflugur tala saman með því að dansa áttudans til að vísa vinkonum sínum á bestu blómin!",
            "en": "Honeybees share directions to the best flowers by performing a figure-eight waggle dance!",
            "da": "Honningbier fortæller vej til de bedste blomster ved at danse en særlig vrikkedans!"
        }
    },
    {
        "id": "raven",
        "color": "#c084fc",
        "intervalMs": 2700,
        "voice": "Charon",
        "names": {"is": "Gátuhrafn", "en": "Riddle Raven", "da": "Gåderavn"},
        "sfx": {
            "title": "File:Corvus corax - Northern Raven - XC110257, noisefiltered-cropped.oga",
            "start": "0.0",
            "duration": "2.3"
        },
        "style": (
            "playful, dramatic, chuckling storybook riddle-master raven who delights in cleverness "
            "and kids' games, warm theatrical voice, pausing silently between separate takes"
        ),
        "lines": {
            "is": [
                ("r0", "<chuckle> Krúnk krúnk! Hæ litli spekingur! Hlustaðu á gátuna! Ég er stór og blár, fullur af fiskum og öldum sem skella á ströndinni. Hvað er ég?"),
                ("r1", "<giggle> Krúnk, þú fannst hrafninn! Hvað er ég? Ég stend við götuna með rautt, gult og grænt ljós til að stýra bílunum."),
                ("m0", "<chuckle> Klárt! Hér er hvöss gáta! Ég á bara eitt auga en ég sé samt ekki neitt, og ég hjálpa til við að sauma föt. Hvað er ég?"),
                ("h0", "<gasp> <chuckle> Erfitt hrafnamál! Þetta tilheyrir þér einni, en allir aðrir nota það miklu oftar en þú sjálf. Hvað er það?"),
                ("win", "<laugh> Krúnk krúnk, stórkostlegt! Þú vannst hrafnagátuna!"),
                ("win2", "<chuckle> Húrra! <laugh> Þú ert jafn klár og Huginn og Muninn!"),
                ("wrong", "<chuckle> Krúnk, ekki alveg! <giggle> Ég svíf upp á annan hól!"),
                ("wrong2", "<giggle> Úps, næstum því! Krúnk krúnk, leitaðu að mér aftur!"),
                ("fact", "<chuckle> Vissir þú þetta? Hrafnar eru meðal gáfuðustu fugla heims og geta leyst þrautir og hermt eftir hljóðum!")
            ],
            "en": [
                ("r0", "<chuckle> Craaawk, hello clever explorer! Listen! I am huge and blue, full of fish, and waves splash on my sandy shores. What am I?"),
                ("r1", "<giggle> Craaawk, you found my perch! What am I? I shine red, yellow, and green lights at street corners to keep everyone safe."),
                ("m0", "<chuckle> Sharp thinking! Try this riddle! I have a single eye, yet I cannot see a thing, and I pull thread through cloth. What am I?"),
                ("h0", "<gasp> <chuckle> Master raven riddle! It belongs to you alone, yet your friends use it way more often than you do. What is it?"),
                ("win", "<laugh> Craaawk, brilliant! You outsmarted the riddle raven!"),
                ("win2", "<chuckle> Hooray! <laugh> Take a bow, clever sound detective!"),
                ("wrong", "<chuckle> Craaawk, not quite! <giggle> Watch me swoop to a new hilltop!"),
                ("wrong2", "<giggle> Oops, close! Craaawk, track my wings across the park!"),
                ("fact", "<chuckle> Raven fact! Ravens are among the smartest birds on Earth—they solve multi-step puzzles and mimic sounds!")
            ],
            "da": [
                ("r0", "<chuckle> Kraaa, hej lille tænker! Lyt! Jeg er kæmpestor og blå, fuld af fisk og bølger der slår mod stranden. Hvad er jeg?"),
                ("r1", "<giggle> Kraaa, du fandt min gren! Hvad er jeg? Jeg lyser rødt, gult og grønt ved vejen så alle kan krydse sikkert."),
                ("m0", "<chuckle> Klogt! Prøv denne gåde! Jeg har kun ét øje men kan ikke se, og jeg hjælper med at sy tøj. Hvad er jeg?"),
                ("h0", "<gasp> <chuckle> Mestergåde! Det tilhører kun dig, men dine venner bruger det meget oftere end du selv gør. Hvad er det?"),
                ("win", "<laugh> Kraaa, fantastisk! Du overlistede gåderavnen!"),
                ("win2", "<chuckle> Hurra! <laugh> Du er lige så klog som en rigtig ravn!"),
                ("wrong", "<chuckle> Kraaa, ikke helt! <giggle> Jeg svæver hen til en ny bakke!"),
                ("wrong2", "<giggle> Ups, næsten! Kraaa, lyt efter mig igen!"),
                ("fact", "<chuckle> Ravnefakta! Ravne er blandt verdens klogeste fugle og kan både løse gåder og efterligne lyde!")
            ]
        },
        "riddles": {
            "is": {
                "easy": [
                    {"key": "r0", "q": "Ég er stór og blár, fullur af fiskum og öldum sem skella á ströndinni. Hvað er ég?", "choices": ["Hafið", "Skógur", "Kaka"], "correct": 0},
                    {"key": "r1", "q": "Ég stend við götuna með rautt, gult og grænt ljós til að stýra bílunum. Hvað er ég?", "choices": ["Umferðarljós", "Tromma", "Tré"], "correct": 0}
                ],
                "medium": [
                    {"key": "m0", "q": "Ég á bara eitt auga en ég sé samt ekki neitt, og ég hjálpa til við að sauma föt. Hvað er ég?", "choices": ["Nál", "Köttur", "Sól"], "correct": 0},
                    {"key": "r1", "q": "Ég stend við götuna með rautt, gult og grænt ljós til að stýra bílunum. Hvað er ég?", "choices": ["Umferðarljós", "Tromma", "Tré"], "correct": 0}
                ],
                "hard": [
                    {"key": "h0", "q": "Þetta tilheyrir þér einni, en allir aðrir nota það miklu oftar en þú sjálf. Hvað er það?", "choices": ["Nafnið þitt", "Skórnir þínir", "Peningar"], "correct": 0},
                    {"key": "m0", "q": "Ég á bara eitt auga en ég sé samt ekki neitt, og ég hjálpa til við að sauma föt. Hvað er ég?", "choices": ["Nál", "Köttur", "Sól"], "correct": 0}
                ]
            },
            "en": {
                "easy": [
                    {"key": "r0", "q": "I am huge and blue, full of fish, and waves splash on my sandy shores. What am I?", "choices": ["The Ocean", "A Forest", "A Cake"], "correct": 0},
                    {"key": "r1", "q": "I shine red, yellow, and green lights at street corners to keep everyone safe. What am I?", "choices": ["A Traffic Light", "A Drum", "A Tree"], "correct": 0}
                ],
                "medium": [
                    {"key": "m0", "q": "I have a single eye, yet I cannot see a thing, and I pull thread through cloth. What am I?", "choices": ["A Needle", "A Cat", "The Sun"], "correct": 0},
                    {"key": "r1", "q": "I shine red, yellow, and green lights at street corners to keep everyone safe. What am I?", "choices": ["A Traffic Light", "A Drum", "A Tree"], "correct": 0}
                ],
                "hard": [
                    {"key": "h0", "q": "It belongs to you alone, yet your friends use it way more often than you do. What is it?", "choices": ["Your Name", "Your Shoes", "Money"], "correct": 0},
                    {"key": "m0", "q": "I have a single eye, yet I cannot see a thing, and I pull thread through cloth. What am I?", "choices": ["A Needle", "A Cat", "The Sun"], "correct": 0}
                ]
            },
            "da": {
                "easy": [
                    {"key": "r0", "q": "Jeg er kæmpestor og blå, fuld af fisk og bølger der slår mod stranden. Hvad er jeg?", "choices": ["Havet", "En skov", "En kage"], "correct": 0},
                    {"key": "r1", "q": "Jeg lyser rødt, gult og grønt ved vejen så alle kan krydse sikkert. Hvad er jeg?", "choices": ["Et lyskryds", "En tromme", "Et træ"], "correct": 0}
                ],
                "medium": [
                    {"key": "m0", "q": "Jeg har kun ét øje men kan ikke se, og jeg hjælper med at sy tøj. Hvad er jeg?", "choices": ["En nål", "En kat", "Solen"], "correct": 0},
                    {"key": "r1", "q": "Jeg lyser rødt, gult og grønt ved vejen så alle kan krydse sikkert. Hvad er jeg?", "choices": ["Et lyskryds", "En tromme", "Et træ"], "correct": 0}
                ],
                "hard": [
                    {"key": "h0", "q": "Det tilhører kun dig, men dine venner bruger det meget oftere end du selv gør. Hvad er det?", "choices": ["Dit navn", "Dine sko", "Penge"], "correct": 0},
                    {"key": "m0", "q": "Jeg har kun ét øje men kan ikke se, og jeg hjælper med at sy tøj. Hvad er jeg?", "choices": ["En nål", "En kat", "Solen"], "correct": 0}
                ]
            }
        },
        "fact": {
            "is": "Hrafnar eru meðal gáfuðustu fugla heims og geta leyst þrautir og hermt eftir hljóðum!",
            "en": "Ravens are among the smartest birds on Earth—they solve multi-step puzzles and mimic sounds!",
            "da": "Ravne er blandt verdens klogeste fugle og kan både løse gåder og efterligne lyde!"
        }
    },
    {
        "id": "plover",
        "color": "#34d399",
        "intervalMs": 2300,
        "voice": "Callirrhoe",
        "names": {"is": "Vorlóa", "en": "Spring Plover", "da": "Hjejle"},
        "sfx": {
            "title": "File:Pluvialis apricaria - European Golden Plover XC471077.mp3",
            "start": "0.0",
            "duration": "2.2"
        },
        "style": (
            "joyful, easy-going, musical spring songbird speaking warmly and playfully to a child, "
            "gentle cheerful giggles, pausing silently between separate takes"
        ),
        "lines": {
            "is": [
                ("r0", "<giggle> Dirrindí, hæ hæ! Þú fannst vorboðann! Hlustaðu! Ég stend fastur í jörðinni með brúnan stofn og þúsund græn lauf á greinunum. Hvað er ég?"),
                ("r1", "<giggle> Dirrindí, gaman að sjá þig! Hvað er ég? Ég á tvö hjól, hringi bjöllu og þú stígur á fótstigið til að þjóta áfram."),
                ("m0", "<chuckle> Vel hlustað! Hér er gáta! Ég á fullt af blöðum og sögum inni í mér, en ég er alls ekkert tré. Hvað er ég?"),
                ("h0", "<gasp> <giggle> Erfið vorgáta! Ég er alltaf á leiðinni til þín, en samt kem ég aldrei alveg í dag. Hvað er ég?"),
                ("win", "<laugh> Dirrindí, jááá! Vorið er komið með þér!"),
                ("win2", "<giggle> Frábært! <laugh> Þú syngur eins fallega og lóan í móanum!"),
                ("wrong", "<giggle> Úps, ekki alveg! <chuckle> Ég flögra yfir á næstu þúfu!"),
                ("wrong2", "<giggle> Dirrindí, næstum því! Elttu vorið mitt!"),
                ("fact", "<giggle> Vissir þú þetta? Lóan flýgur alla leið frá Afríku til Íslands á hverju vori og ber vorið með sér!")
            ],
            "en": [
                ("r0", "<giggle> Tweet-a-loo, hi friend! You found the spring bird! Listen! I stand tall in the park with roots underground and green leaves in the breeze. What am I?"),
                ("r1", "<giggle> Tweet-tweet, hello again! What am I? I have two spinning wheels, a ringing bell, and pedals that zoom you down the path."),
                ("m0", "<chuckle> Good ears! Try this riddle! I have lots of leaves and stories inside me, yet I am not a tree at all. What am I?"),
                ("h0", "<gasp> <giggle> Clever riddle time! I am always on my way to you, yet I never quite arrive today. What am I?"),
                ("win", "<laugh> Tweet-a-loo, yeees! Springtime cheers for you!"),
                ("win2", "<giggle> Splendid! <laugh> You have golden plover ears today!"),
                ("wrong", "<giggle> Oops, not quite! <chuckle> I am fluttering to a new meadow tuft!"),
                ("wrong2", "<giggle> Tweet-tweet, close! Come follow my spring whistle!"),
                ("fact", "<giggle> Plover fact! Golden plovers migrate thousands of miles each spring to bring cheerful bird songs back north!")
            ],
            "da": [
                ("r0", "<giggle> Piiip-di-li, hej ven! Du fandt forårsfuglen! Lyt! Jeg står fast i jorden med rødder og tusind grønne blade på grenene. Hvad er jeg?"),
                ("r1", "<giggle> Piiip, hej igen! Hvad er jeg? Jeg har to hjul, en klokke der ringer og pedaler du træder på."),
                ("m0", "<chuckle> Godt hørt! Prøv denne gåde! Jeg har masser af blade og historier indeni, men jeg er slet ikke et træ. Hvad er jeg?"),
                ("h0", "<gasp> <giggle> Svær gåde! Jeg er altid på vej til dig, men jeg kommer aldrig helt frem i dag. Hvad er jeg?"),
                ("win", "<laugh> Piiip-di-li, jaaa! Foråret jubler med dig!"),
                ("win2", "<giggle> Flot! <laugh> Du har ægte fugle-ører i dag!"),
                ("wrong", "<giggle> Ups, ikke helt! <chuckle> Jeg flakser hen til en ny tue!"),
                ("wrong2", "<giggle> Piiip, næsten! Følg min forårsfløjte!"),
                ("fact", "<giggle> Fuglefakta! Hjejler flyver tusindvis af kilometer hvert forår for at bringe sang tilbage mod nord!")
            ]
        },
        "riddles": {
            "is": {
                "easy": [
                    {"key": "r0", "q": "Ég stend fastur í jörðinni með brúnan stofn og þúsund græn lauf á greinunum. Hvað er ég?", "choices": ["Tré", "Fiskur", "Stóll"], "correct": 0},
                    {"key": "r1", "q": "Ég á tvö hjól, hringi bjöllu og þú stígur á fótstigið til að þjóta áfram. Hvað er ég?", "choices": ["Reiðhjól", "Bátur", "Kassi"], "correct": 0}
                ],
                "medium": [
                    {"key": "m0", "q": "Ég á fullt af blöðum og sögum inni í mér, en ég er alls ekkert tré. Hvað er ég?", "choices": ["Bók", "Blóm", "Ský"], "correct": 0},
                    {"key": "r1", "q": "Ég á tvö hjól, hringi bjöllu og þú stígur á fótstigið til að þjóta áfram. Hvað er ég?", "choices": ["Reiðhjól", "Bátur", "Kassi"], "correct": 0}
                ],
                "hard": [
                    {"key": "h0", "q": "Ég er alltaf á leiðinni til þín, en samt kem ég aldrei alveg í dag. Hvað er ég?", "choices": ["Morgundagurinn", "Snjórinn", "Vindurinn"], "correct": 0},
                    {"key": "m0", "q": "Ég á fullt af blöðum og sögum inni í mér, en ég er alls ekkert tré. Hvað er ég?", "choices": ["Bók", "Blóm", "Ský"], "correct": 0}
                ]
            },
            "en": {
                "easy": [
                    {"key": "r0", "q": "I stand tall in the park with roots underground and green leaves in the breeze. What am I?", "choices": ["A Tree", "A Fish", "A Chair"], "correct": 0},
                    {"key": "r1", "q": "I have two spinning wheels, a ringing bell, and pedals that zoom you down the path. What am I?", "choices": ["A Bicycle", "A Boat", "A Box"], "correct": 0}
                ],
                "medium": [
                    {"key": "m0", "q": "I have lots of leaves and stories inside me, yet I am not a tree at all. What am I?", "choices": ["A Book", "A Flower", "A Cloud"], "correct": 0},
                    {"key": "r1", "q": "I have two spinning wheels, a ringing bell, and pedals that zoom you down the path. What am I?", "choices": ["A Bicycle", "A Boat", "A Box"], "correct": 0}
                ],
                "hard": [
                    {"key": "h0", "q": "I am always on my way to you, yet I never quite arrive today. What am I?", "choices": ["Tomorrow", "Snow", "The Wind"], "correct": 0},
                    {"key": "m0", "q": "I have lots of leaves and stories inside me, yet I am not a tree at all. What am I?", "choices": ["A Book", "A Flower", "A Cloud"], "correct": 0}
                ]
            },
            "da": {
                "easy": [
                    {"key": "r0", "q": "Jeg står fast i jorden med rødder og tusind grønne blade på grenene. Hvad er jeg?", "choices": ["Et træ", "En fisk", "En stol"], "correct": 0},
                    {"key": "r1", "q": "Jeg har to hjul, en klokke der ringer og pedaler du træder på. Hvad er jeg?", "choices": ["En cykel", "En båd", "En kasse"], "correct": 0}
                ],
                "medium": [
                    {"key": "m0", "q": "Jeg har masser af blade og historier indeni, men jeg er slet ikke et træ. Hvad er jeg?", "choices": ["En bog", "En blomst", "En sky"], "correct": 0},
                    {"key": "r1", "q": "Jeg har to hjul, en klokke der ringer og pedaler du træder på. Hvad er jeg?", "choices": ["En cykel", "En båd", "En kasse"], "correct": 0}
                ],
                "hard": [
                    {"key": "h0", "q": "Jeg er altid på vej til dig, men jeg kommer aldrig helt frem i dag. Hvad er jeg?", "choices": ["I morgen", "Sne", "Vinden"], "correct": 0},
                    {"key": "m0", "q": "Jeg har masser af blade og historier indeni, men jeg er slet ikke et træ. Hvad er jeg?", "choices": ["En bog", "En blomst", "En sky"], "correct": 0}
                ]
            }
        },
        "fact": {
            "is": "Lóan flýgur alla leið frá Afríku til Íslands á hverju vori og ber vorið með sér!",
            "en": "Golden plovers migrate thousands of miles each spring to bring cheerful bird songs back north!",
            "da": "Hjejler flyver tusindvis af kilometer hvert forår for at bringe sang tilbage mod nord!"
        }
    },
    {
        "id": "cat",
        "color": "#f43f5e",
        "intervalMs": 2400,
        "voice": "Laomedeia",
        "names": {"is": "Malandi kisa", "en": "Purr Kitten", "da": "Spindekat"},
        "sfx": {
            "title": "File:Purring cat.oga",
            "start": "0.5",
            "duration": "2.4"
        },
        "style": (
            "upbeat, cozy, giggly adorable storybook kitten purring happily to a child, "
            "warm playful affection, pausing silently between separate takes"
        ),
        "lines": {
            "is": [
                ("r0", "<giggle> Mjááá, hæ vinur! Þú heyrðir mig mala! Hlustaðu! Ég er mjúk og hlý og þú breiðir mig yfir þig þegar þú ferð að sofa. Hvað er ég?"),
                ("r1", "<giggle> Mjá, gott að sjá þig! Hvað er ég? Ég á tungu en get ekki talað, og þú reimar mig á fótinn áður en þú ferð út."),
                ("m0", "<chuckle> Snjallt! Hér er gáta! Ég opnast eins og blóm þegar rignir á himninum til að halda þér þurri. Hvað er ég?"),
                ("h0", "<gasp> <giggle> Þung kisugáta! Gefðu mér mat og ég lifi glöð, en gefðu mér vatn og ég dey strax. Hvað er ég?"),
                ("win", "<laugh> Mjááá, purr purr, rétt hjá þér!"),
                ("win2", "<giggle> Æðislegt! <laugh> Þú átt skilið risastórt kisuknús!"),
                ("wrong", "<giggle> Mjá, ekki alveg! <chuckle> Ég skríð inn í annan mjúkan runna!"),
                ("wrong2", "<giggle> Hí hí, næstum því! Eltu malið mitt!"),
                ("fact", "<chuckle> Vissir þú þetta? Kettir mala á tíðni milli tuttugu og fimm og hundrað og fimmtíu hertz, sem róar bæði ketti og mannfólk!")
            ],
            "en": [
                ("r0", "<giggle> Meeeoow, hi friend! You heard my cozy purr! Listen! I am soft and warm, and you tuck me over you at bedtime. What am I?"),
                ("r1", "<giggle> Purr purr, hello again! What am I? I have a tongue, yet I cannot talk, and you lace me onto your feet before going outside."),
                ("m0", "<chuckle> Clever paws! Here is a riddle! I open wide like a flower when rain falls from the sky to keep you dry. What am I?"),
                ("h0", "<gasp> <giggle> Tricky kitten riddle! Feed me and I grow bright and lively, give me a drink of water and I vanish. What am I?"),
                ("win", "<laugh> Meeeoow, purr purr, you nailed it!"),
                ("win2", "<giggle> Purr-fect! <laugh> That deserves a giant cozy kitten hug!"),
                ("wrong", "<giggle> Meow, not quite! <chuckle> I am pouncing to a new sunny spot!"),
                ("wrong2", "<giggle> Hee hee, almost! Follow my happy purr again!"),
                ("fact", "<chuckle> Kitten fact! Cats purr at gentle frequencies that actually help calm both kittens and humans!")
            ],
            "da": [
                ("r0", "<giggle> Mjaaau, hej ven! Du hørte mig spinde! Lyt! Jeg er blød og varm, og du lægger mig over dig når du skal sove. Hvad er jeg?"),
                ("r1", "<giggle> Spind spind, hej igen! Hvad er jeg? Jeg har en tunge men kan ikke tale, og du binder mig på fødderne før du går ud."),
                ("m0", "<chuckle> Kloge poter! Her er en gåde! Jeg folder mig ud som en blomst når det regner, så du holder dig tør. Hvad er jeg?"),
                ("h0", "<gasp> <giggle> Svær kattegåde! Giv mig mad og jeg lever glad, giv mig vand at drikke og jeg forsvinder. Hvad er jeg?"),
                ("win", "<laugh> Mjaaau, spind spind, helt rigtigt!"),
                ("win2", "<giggle> Perfekt! <laugh> Du fortjener et kæmpe kattekram!"),
                ("wrong", "<giggle> Mjau, ikke helt! <chuckle> Jeg springer hen til et nyt gemmested!"),
                ("wrong2", "<giggle> Hihi, næsten! Følg min spinden igen!"),
                ("fact", "<chuckle> Kattefakta! Katte spinder med bløde vibrationer, der virker beroligende på både katte og mennesker!")
            ]
        },
        "riddles": {
            "is": {
                "easy": [
                    {"key": "r0", "q": "Ég er mjúk og hlý og þú breiðir mig yfir þig þegar þú ferð að sofa. Hvað er ég?", "choices": ["Sæng", "Steinn", "Skór"], "correct": 0},
                    {"key": "r1", "q": "Ég á tungu en get ekki talað, og þú reimar mig á fótinn áður en þú ferð út. Hvað er ég?", "choices": ["Skór", "Hattur", "Epli"], "correct": 0}
                ],
                "medium": [
                    {"key": "m0", "q": "Ég opnast eins og blóm þegar rignir á himninum til að halda þér þurri. Hvað er ég?", "choices": ["Regnhlíf", "Klukka", "Bók"], "correct": 0},
                    {"key": "r1", "q": "Ég á tungu en get ekki talað, og þú reimar mig á fótinn áður en þú ferð út. Hvað er ég?", "choices": ["Skór", "Hattur", "Epli"], "correct": 0}
                ],
                "hard": [
                    {"key": "h0", "q": "Gefðu mér mat og ég lifi glöð, en gefðu mér vatn og ég dey strax. Hvað er ég?", "choices": ["Eldur", "Fiskur", "Blóm"], "correct": 0},
                    {"key": "m0", "q": "Ég opnast eins og blóm þegar rignir á himninum til að halda þér þurri. Hvað er ég?", "choices": ["Regnhlíf", "Klukka", "Bók"], "correct": 0}
                ]
            },
            "en": {
                "easy": [
                    {"key": "r0", "q": "I am soft and warm, and you tuck me over you at bedtime. What am I?", "choices": ["A Blanket", "A Rock", "A Shoe"], "correct": 0},
                    {"key": "r1", "q": "I have a tongue, yet I cannot talk, and you lace me onto your feet before going outside. What am I?", "choices": ["A Shoe", "A Hat", "An Apple"], "correct": 0}
                ],
                "medium": [
                    {"key": "m0", "q": "I open wide like a flower when rain falls from the sky to keep you dry. What am I?", "choices": ["An Umbrella", "A Clock", "A Book"], "correct": 0},
                    {"key": "r1", "q": "I have a tongue, yet I cannot talk, and you lace me onto your feet before going outside. What am I?", "choices": ["A Shoe", "A Hat", "An Apple"], "correct": 0}
                ],
                "hard": [
                    {"key": "h0", "q": "Feed me and I grow bright and lively, give me a drink of water and I vanish. What am I?", "choices": ["Fire", "A Fish", "A Flower"], "correct": 0},
                    {"key": "m0", "q": "I open wide like a flower when rain falls from the sky to keep you dry. What am I?", "choices": ["An Umbrella", "A Clock", "A Book"], "correct": 0}
                ]
            },
            "da": {
                "easy": [
                    {"key": "r0", "q": "Jeg er blød og varm, og du lægger mig over dig når du skal sove. Hvad er jeg?", "choices": ["En dyne", "En sten", "En sko"], "correct": 0},
                    {"key": "r1", "q": "Jeg har en tunge men kan ikke tale, og du binder mig på fødderne før du går ud. Hvad er jeg?", "choices": ["En sko", "En hat", "Et æble"], "correct": 0}
                ],
                "medium": [
                    {"key": "m0", "q": "Jeg folder mig ud som en blomst når det regner, så du holder dig tør. Hvad er jeg?", "choices": ["En paraply", "Et ur", "En bog"], "correct": 0},
                    {"key": "r1", "q": "Jeg har en tunge men kan ikke tale, og du binder mig på fødderne før du går ud. Hvad er jeg?", "choices": ["En sko", "En hat", "Et æble"], "correct": 0}
                ],
                "hard": [
                    {"key": "h0", "q": "Giv mig mad og jeg lever glad, giv mig vand at drikke og jeg forsvinder. Hvad er jeg?", "choices": ["Ild", "En fisk", "En blomst"], "correct": 0},
                    {"key": "m0", "q": "Jeg folder mig ud som en blomst når det regner, så du holder dig tør. Hvad er jeg?", "choices": ["En paraply", "Et ur", "En bog"], "correct": 0}
                ]
            }
        },
        "fact": {
            "is": "Kettir mala á tíðni milli tuttugu og fimm og hundrað og fimmtíu hertz, sem róar bæði ketti og mannfólk!",
            "en": "Cats purr at gentle frequencies that actually help calm both kittens and humans!",
            "da": "Katte spinder med bløde vibrationer, der virker beroligende på både katte og mennesker!"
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
    file_url = None
    for p in data.get("query", {}).get("pages", {}).values():
        ii = p.get("imageinfo") or []
        if ii:
            file_url = ii[0].get("url")
    if not file_url:
        raise RuntimeError(f"Could not resolve URL for {spec['title']}")

    raw_path = os.path.join(SFX_DIR, f"{cid}_raw")
    print(f"[SFX] Downloading {cid} ({spec['title']})...", flush=True)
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

    dur = float(spec["duration"])
    fade_out_start = max(0.2, dur - 0.25)
    af = f"loudnorm=I=-16:TP=-1.5:LRA=11,afade=t=in:st=0:d=0.08,afade=t=out:st={fade_out_start:.2f}:d=0.25"
    subprocess.run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-ss", spec["start"], "-t", spec["duration"],
        "-i", raw_path,
        "-ac", "1", "-ar", "44100", "-af", af, "-b:a", "64k", mp3_path
    ], check=True)
    os.remove(raw_path)
    print(f"[SFX] Built {mp3_path} ({os.path.getsize(mp3_path)} bytes)", flush=True)
    return mp3_path


def synth_piper_fallback_clip(voice_obj, text_with_tags, out_mp3):
    if os.path.exists(out_mp3) and os.path.getsize(out_mp3) > 500:
        return
    clean_text = re.sub(r"<[^>]+>", "", text_with_tags).strip()
    tmp_wav = out_mp3 + ".tmp.wav"
    with wave.open(tmp_wav, "wb") as wf:
        voice_obj.synthesize_wav(clean_text, wf)
    subprocess.run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", tmp_wav, "-ac", "1", "-ar", "24000",
        "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-b:a", "36k", out_mp3
    ], check=True)
    os.remove(tmp_wav)


def main():
    bundle_path = os.path.join(AUDIO_DIR, "audio_bundle.json")
    with open(bundle_path, "r", encoding="utf-8") as f:
        bundle = json.load(f)

    produced = []
    quota_exhausted = False

    for c in NEW_CREATURES:
        if quota_exhausted:
            break
        cid = c["id"]
        spec = {"voice": c["voice"], "style": c["style"], "lines": c["lines"]}
        gemini_langs = []
        piper_fallback_langs = []
        new_clips = {}

        for lang in ("is", "en", "da"):
            try:
                master_wav, used_model = generate_master_wav(
                    lang, cid, spec, preferred_model="gemini-3.8-flash-lite-tts"
                )
                clips = slice_master_to_clips(lang, cid, master_wav, c["lines"][lang])
                new_clips.update(clips)
                gemini_langs.append(f"{lang}:{used_model}")
            except RuntimeError as e:
                msg = str(e)
                print(f"[Stop Gemini] {cid}/{lang}: {msg}", flush=True)
                if "quota" in msg.lower() or "cap" in msg.lower() or "exhausted" in msg.lower():
                    quota_exhausted = True
                    break
                raise

        # Require at least Icelandic via Gemini to include the creature
        if not any(x.startswith("is:") for x in gemini_langs):
            print(f"[Skip] {cid} did not complete Icelandic Gemini session before quota stop.")
            break

        # Download & normalize real Wikimedia Commons SFX
        sfx_mp3 = fetch_commons_sfx(cid, c["sfx"])
        with open(sfx_mp3, "rb") as f:
            bundle["sfx"][cid] = base64.b64encode(f.read()).decode("ascii")

        # Fill any remaining en/da languages for partially completed creature using local Piper fallback
        piper_models = {
            "en": os.path.join(PIPER_MODELS_DIR, "en_US-amy-medium.onnx"),
            "da": os.path.join(PIPER_MODELS_DIR, "da_DK-talesyntese-medium.onnx")
        }
        got_langs = {x.split(":")[0] for x in gemini_langs}
        for missing_lang in ("en", "da"):
            if missing_lang not in got_langs and os.path.exists(piper_models[missing_lang]):
                vobj = PiperVoice.load(piper_models[missing_lang])
                for line_key, text in c["lines"][missing_lang]:
                    out_mp3 = os.path.join(PIPER_FALLBACK_DIR, f"{missing_lang}_{cid}_{line_key}.mp3")
                    synth_piper_fallback_clip(vobj, text, out_mp3)
                    with open(out_mp3, "rb") as f:
                        new_clips[f"{missing_lang}|{cid}|{line_key}"] = base64.b64encode(f.read()).decode("ascii")
                piper_fallback_langs.append(missing_lang)
                print(f"[Piper Fallback] Filled {missing_lang}/{cid} (9 clips)", flush=True)

        bundle["tts"].update(new_clips)
        produced.append({
            "id": cid,
            "color": c["color"],
            "intervalMs": c["intervalMs"],
            "voice": c["voice"],
            "names": c["names"],
            "riddles": c["riddles"],
            "fact": c["fact"],
            "gemini_langs": gemini_langs,
            "piper_fallback_langs": piper_fallback_langs
        })
        print(f"[Creature Ready] {cid}: gemini={gemini_langs}, piper_fallback={piper_fallback_langs}", flush=True)

    with open(bundle_path, "w", encoding="utf-8") as f:
        json.dump(bundle, f)

    summary_path = os.path.join(AUDIO_DIR, "expanded_creatures.json")
    with open(summary_path, "w", encoding="utf-8") as f:
        json.dump({"produced_creatures": produced}, f, ensure_ascii=False, indent=2)

    print(
        f"\n[SUMMARY] Produced {len(produced)} new creatures: {[x['id'] for x in produced]}. "
        f"Total bundle: {len(bundle['sfx'])} SFX, {len(bundle['tts'])} TTS clips ({os.path.getsize(bundle_path) / 1024:.1f} KB).",
        flush=True
    )


if __name__ == "__main__":
    main()
