import base64
import json
import os
import sys
import time
import urllib.error
import urllib.request

from batch_gemini_tts import AUDIO_DIR, EXHAUSTED_MODELS, MASTERS_DIR, slice_master_to_clips

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

BUNDLE_PATH = os.path.join(AUDIO_DIR, "audio_bundle.json")
MANIFEST_PATH = os.path.join(AUDIO_DIR, "expanded_riddles_manifest.json")

STYLES = {
    "cricket": {
        "voice": "Puck",
        "style": "Tiny bouncing enchanted meadow cricket with joyful giggles, sparkly cartoon enthusiasm, crisp kid-friendly storytelling, and springy musical rhythm."
    },
    "frog": {
        "voice": "Fenrir",
        "style": "Goofy jovial boggy pond frog with bubbly ribbits, warm booming belly-chuckles, theatrical surprise, and clear playful delivery for children."
    },
    "chime": {
        "voice": "Zephyr",
        "style": "Magical glittering wind-chime fairy sprite with airy wonder, tinkling glee, dreamy storybook enchantment, and bright gentle warmth for kids."
    },
    "owl": {
        "voice": "Sulafat",
        "style": "Cozy whimsical storybook treehouse owl with dramatic gasps, playful wise professor excitement, cheerful charm, and crisp child-friendly diction."
    },
    "puffin": {
        "voice": "Aoede",
        "style": "Plucky waddling Icelandic seabird explorer with bouncy sailor excitement, happy squawky giggles, sunny seaside wonder, and cheerful storytelling."
    },
    "fox": {
        "voice": "Leda",
        "style": "Clever velvety twilight fairy-fox with tiptoeing mystery, mischievous delighted giggles, cozy storybook sparkle, and vivid diction for children."
    },
    "bee": {
        "voice": "Autonoe",
        "style": "Zippy fuzzy garden honey-bee heroine with fluttering hyper-happy buzzes, sweet giggling excitement, sunny meadow cheer, and super crisp articulation."
    }
}

# Waves -> creature_id -> list of riddle specs:
# (key, diff, correct_idx, {lang: ( spoken_text, q_display, choices_list )})
WAVES = {
    1: {
        "cricket": [
            ("r3", "easy", 0, {
                "is": ("<giggle> Krí-krí! Hér kemur skemmtileg gáta! Ég spinn fína silfurvefi á milli greina og tel átta fætur. Hver er ég?",
                       "Ég spinn fína silfurvefi á milli greina og tel átta fætur. Hver er ég?", ["Könguló", "Fugl", "Fiskur"]),
                "en": ("<giggle> Chirp-chirp! Try this one! I spin shiny silver webs between branches and have eight tiny legs. What am I?",
                       "I spin shiny silver webs between branches and have eight tiny legs. What am I?", ["A Spider", "A Bird", "A Fish"]),
                "da": ("<giggle> Krik-krik! Prøv den her! Jeg spinder fine sølvnet mellem grene og har otte små ben. Hvad er jeg?",
                       "Jeg spinder fine sølvnet mellem grene og har otte små ben. Hvad er jeg?", ["En edderkop", "En fugl", "En fisk"])
            }),
            ("r4", "easy", 0, {
                "is": ("<chuckle> Krí-krí! Hlustaðu vel! Ég vex appelsínugul undir moldinni með grænan topp og kanínur elska að narta í mig. Hvað er ég?",
                       "Ég vex appelsínugul undir moldinni með grænan topp og kanínur elska að narta í mig. Hvað er ég?", ["Gulrót", "Epli", "Brauð"]),
                "en": ("<chuckle> Chirp! Listen close! I grow bright orange underground with leafy green hair, and bunnies crunch me happily. What am I?",
                       "I grow bright orange underground with leafy green hair, and bunnies crunch me happily. What am I?", ["A Carrot", "An Apple", "Bread"]),
                "da": ("<chuckle> Krik! Lyt godt! Jeg vokser orange under jorden med grøn top, og kaniner elsker at gnaske i mig. Hvad er jeg?",
                       "Jeg vokser orange under jorden med grøn top, og kaniner elsker at gnaske i mig. Hvad er jeg?", ["En gulerod", "Et æble", "Brød"])
            }),
            ("m1", "medium", 0, {
                "is": ("<gasp> Krí-krí! Smá þraut! Ég opnast eins og þak þegar rigningin dettur en sef samanbrotið þegar sólin skín. Hvað er ég?",
                       "Ég opnast eins og þak þegar rigningin dettur en sef samanbrotið þegar sólin skín. Hvað er ég?", ["Regnhlíf", "Flugdreki", "Hattur"]),
                "en": ("<gasp> Chirpy riddle time! I pop open like a little roof when rain falls, and nap folded tight in sunshine. What am I?",
                       "I pop open like a little roof when rain falls, and nap folded tight in sunshine. What am I?", ["An Umbrella", "A Kite", "A Hat"]),
                "da": ("<gasp> Krik-krik! Tid til en gåde! Jeg åbner mig som et tag i regnvejr, men sover foldet sammen når solen skinner. Hvad er jeg?",
                       "Jeg åbner mig som et tag i regnvejr, men sover foldet sammen når solen skinner. Hvad er jeg?", ["En paraply", "En drage", "En hat"])
            }),
            ("m2", "medium", 0, {
                "is": ("<giggle> Krí-krí! Gettu þessa! Ég á einn þumal og fjóra fingur til að halda hita á þér, þótt ég sé ekki með neitt hjarta. Hvað er ég?",
                       "Ég á einn þumal og fjóra fingur til að halda hita á þér, þótt ég sé ekki með neitt hjarta. Hvað er ég?", ["Hanski", "Húfa", "Trefill"]),
                "en": ("<giggle> Hee-hee! Guess me! I have one thumb and four cozy fingers to keep you warm, yet I am not alive at all. What am I?",
                       "I have one thumb and four cozy fingers to keep you warm, yet I am not alive at all. What am I?", ["A Glove", "A Hat", "A Scarf"]),
                "da": ("<giggle> Hi-hi! Gæt mig! Jeg har en tommelfinger og fire fingre til at varme dig, selvom jeg slet ikke lever. Hvad er jeg?",
                       "Jeg har en tommelfinger og fire fingre til at varme dig, selvom jeg slet ikke lever. Hvad er jeg?", ["En handske", "En hue", "Et halstørklæde"])
            }),
            ("h2", "hard", 0, {
                "is": ("<gasp> Krí-krí! Snúin gáta! Ég á eitt pínulítið silfurauga en ég get samt aldrei nokkru sinni séð neitt. Hvað er ég?",
                       "Ég á eitt pínulítið silfurauga en ég get samt aldrei nokkru sinni séð neitt. Hvað er ég?", ["Saumnál", "Ugla", "Kartafla"]),
                "en": ("<gasp> Ooooh! A tricky cricket brain-teaser! I have one tiny silver eye, yet I can never see anything at all. What am I?",
                       "I have one tiny silver eye, yet I can never see anything at all. What am I?", ["A Sewing Needle", "An Owl", "A Potato"]),
                "da": ("<gasp> Uuuuh! En drilsk græshoppegåde! Jeg har ét lillebitte sølvøje, men jeg kan aldrig nogensinde se noget. Hvad er jeg?",
                       "Jeg har ét lillebitte sølvøje, men jeg kan aldrig nogensinde se noget. Hvad er jeg?", ["En synål", "En ugle", "En kartoffel"])
            }),
            ("h3", "hard", 0, {
                "is": ("<laugh> Krí-krí! Ein góð í viðbót! Ég á fullt af blöðum en er samt ekki tré, og ég segi sögur án þess að tala. Hvað er ég?",
                       "Ég á fullt af blöðum en er samt ekki tré, og ég segi sögur án þess að tala. Hvað er ég?", ["Bók", "Runni", "Koddi"]),
                "en": ("<laugh> Chirp-chirp! Try this! I have hundreds of leaves yet I am not a tree, and I tell wild stories without a voice. What am I?",
                       "I have hundreds of leaves yet I am not a tree, and I tell wild stories without a voice. What am I?", ["A Book", "A Bush", "A Pillow"]),
                "da": ("<laugh> Krik-krik! Prøv den! Jeg har mange blade men er ikke et træ, og jeg fortæller eventyr uden en stemme. Hvad er jeg?",
                       "Jeg har mange blade men er ikke et træ, og jeg fortæller eventyr uden en stemme. Hvad er jeg?", ["En bog", "En busk", "En pude"])
            })
        ],
        "frog": [
            ("r3", "easy", 0, {
                "is": ("<chuckle> Kvakk! Ég segi bra-bra á tjörninni, á appelsínugula sundfit og elska að busla í vatninu. Hver er ég?",
                       "Ég segi bra-bra á tjörninni, á appelsínugula sundfit og elska að busla í vatninu. Hver er ég?", ["Önd", "Kanína", "Broddgöltur"]),
                "en": ("<chuckle> Ribbit! I say quack-quack, paddle with orange webbed feet, and love splashing in puddles. What am I?",
                       "I say quack-quack, paddle with orange webbed feet, and love splashing in puddles. What am I?", ["A Duck", "A Bunny", "A Hedgehog"]),
                "da": ("<chuckle> Kvæk! Jeg siger rap-rap, padler med orange svømmefødder og elsker at plaske i vandpytter. Hvad er jeg?",
                       "Jeg siger rap-rap, padler med orange svømmefødder og elsker at plaske i vandpytter. Hvad er jeg?", ["En and", "En kanin", "Et pindsvin"])
            }),
            ("r4", "easy", 0, {
                "is": ("<laugh> Kvakk-kvakk! Klæddu þig í okkur áður en þú hoppar ofan í stóra drullupolla svo sokkarnir haldist þurrir. Hvað erum við?",
                       "Klæddu þig í okkur áður en þú hoppar ofan í stóra drullupolla svo sokkarnir haldist þurrir. Hvað erum við?", ["Gúmmístígvél", "Hanskar", "Sólgleraugu"]),
                "en": ("<laugh> Ribbit-Splash! Pull us on before jumping into muddy puddles so your cozy socks stay dry. What are we?",
                       "Pull us on before jumping into muddy puddles so your cozy socks stay dry. What are we?", ["Rain Boots", "Mittens", "Sunglasses"]),
                "da": ("<laugh> Kvæk-plask! Tag os på før du hopper i mudrede vandpytter, så dine strømper holder sig tørre. Hvad er vi?",
                       "Tag os på før du hopper i mudrede vandpytter, så dine strømper holder sig tørre. Hvad er vi?", ["Gummistøvler", "Vanter", "Solbriller"])
            }),
            ("m1", "medium", 0, {
                "is": ("<giggle> Kvakk! Ég er lítill og flatur á ströndinni og get fleytt kerlingar þvert yfir tjörnina. Hvað er ég?",
                       "Ég er lítill og flatur á ströndinni og get fleytt kerlingar þvert yfir tjörnina. Hvað er ég?", ["Flatur steinn", "Fjöður", "Ský"]),
                "en": ("<giggle> Plop! Skip me flat across the shimmering pond! I sink if I stop, and I wear mossy coats. What am I?",
                       "Skip me flat across the shimmering pond! I sink if I stop, and I wear mossy coats. What am I?", ["A Pebble", "A Feather", "A Cloud"]),
                "da": ("<giggle> Plop! Slå smut med mig hen over dammen! Jeg synker hvis jeg hviler og bærer ofte mosfrakke. Hvad er jeg?",
                       "Slå smut med mig hen over dammen! Jeg synker hvis jeg hviler og bærer ofte mosfrakke. Hvad er jeg?", ["En flad sten", "En fjer", "En sky"])
            }),
            ("m2", "medium", 0, {
                "is": ("<chuckle> Kvakk! Ég syndi rólega um tjörnina og kippi hausnum inn í harða skel ef ég fæ hroll. Hver er ég?",
                       "Ég syndi rólega um tjörnina og kippi hausnum inn í harða skel ef ég fæ hroll. Hver er ég?", ["Skjaldbaka", "Snákur", "Refur"]),
                "en": ("<chuckle> Ribbit! I paddle slowly along and tuck my shy nose right inside a bumpy shield on my back. What am I?",
                       "I paddle slowly along and tuck my shy nose right inside a bumpy shield on my back. What am I?", ["A Turtle", "A Snake", "A Fox"]),
                "da": ("<chuckle> Kvæk! Jeg padler langsomt rundt og trækker hovedet ind i et hårdt skjold på ryggen når jeg bliver genert. Hvad er jeg?",
                       "Jeg padler langsomt rundt og trækker hovedet ind i et hårdt skjold på ryggen når jeg bliver genert. Hvad er jeg?", ["En skildpadde", "En slange", "En ræv"])
            }),
            ("h2", "hard", 0, {
                "is": ("<gasp> Bólukvakk! Ég hangi á hvolfi undir þakskegginu á veturna eins og glær kristalsgulrót úr frosti. Hvað er ég?",
                       "Ég hangi á hvolfi undir þakskegginu á veturna eins og glær kristalsgulrót úr frosti. Hvað er ég?", ["Grýlukerti", "Steinn", "Laufblað"]),
                "en": ("<gasp> Ribbit-brrr! I hang upside down from frosty roofs in winter like a gleaming crystal carrot. What am I?",
                       "I hang upside down from frosty roofs in winter like a gleaming crystal carrot. What am I?", ["An Icicle", "A Stone", "A Leaf"]),
                "da": ("<gasp> Kvæk-brrr! Jeg hænger på hovedet fra taget om vinteren som en skinnende krystalgulerod af frost. Hvad er jeg?",
                       "Jeg hænger på hovedet fra taget om vinteren som en skinnende krystalgulerod af frost. Hvad er jeg?", ["En istap", "En sten", "Et blad"])
            }),
            ("h3", "hard", 0, {
                "is": ("<giggle> Blúbb-blúbb! Ég svíf um garðinn í regnbogalituðum kjól þar til popp! Ég hverf á augabragði. Hvað er ég?",
                       "Ég svíf um garðinn í regnbogalituðum kjól þar til popp! Ég hverf á augabragði. Hvað er ég?", ["Sápukúla", "Ský", "Steinn"]),
                "en": ("<giggle> Bloop-bloop! I float through the sunny yard wearing shimmering rainbow colors until—pop! I vanish. What am I?",
                       "I float through the sunny yard wearing shimmering rainbow colors until—pop! I vanish. What am I?", ["A Soap Bubble", "A Cloud", "A Rock"]),
                "da": ("<giggle> Blop-blop! Jeg svæver gennem haven i skinnende regnbuefarver indtil—pop! Så er jeg væk. Hvad er jeg?",
                       "Jeg svæver gennem haven i skinnende regnbuefarver indtil—pop! Så er jeg væk. Hvad er jeg?", ["En sæbeboble", "En sky", "En sten"])
            })
        ],
        "chime": [
            ("r3", "easy", 0, {
                "is": ("<giggle> Kling-kling! Ég er mjúk, kitlandi og létt og svíf hægt niður þegar fugl hristir vængina. Hvað er ég?",
                       "Ég er mjúk, kitlandi og létt og svíf hægt niður þegar fugl hristir vængina. Hvað er ég?", ["Fjöður", "Múrsteinn", "Segull"]),
                "en": ("<giggle> Ting-aling! I am soft, tickly, and super light, floating lazily through the breeze from a bird's wing. What am I?",
                       "I am soft, tickly, and super light, floating lazily through the breeze from a bird's wing. What am I?", ["A Feather", "A Brick", "A Magnet"]),
                "da": ("<giggle> Kling-kling! Jeg er blød, kildende og fjerlet og svæver stille ned fra en fugls vinge. Hvad er jeg?",
                       "Jeg er blød, kildende og fjerlet og svæver stille ned fra en fugls vinge. Hvad er jeg?", ["En fjer", "En mursten", "En magnet"])
            }),
            ("r4", "easy", 0, {
                "is": ("<laugh> Kling! Haltu fast í spottann minn! Vindurinn lyftir litríka halanum mínum hátt upp á himininn. Hvað er ég?",
                       "Haltu fast í spottann minn! Vindurinn lyftir litríka halanum mínum hátt upp á himininn. Hvað er ég?", ["Flugdreki", "Reiðhjól", "Ketill"]),
                "en": ("<laugh> Swoosh! Hold tight to my long string! Gusty breezes lift my ribbon tail dancing high in the sky. What am I?",
                       "Hold tight to my long string! Gusty breezes lift my ribbon tail dancing high in the sky. What am I?", ["A Kite", "A Bicycle", "A Kettle"]),
                "da": ("<laugh> Svush! Hold godt fast i min snor! Blæsten løfter min farverige hale højt op på himlen. Hvad er jeg?",
                       "Hold godt fast i min snor! Blæsten løfter min farverige hale højt op på himlen. Hvad er jeg?", ["En drage", "En cykel", "En kedel"])
            }),
            ("m1", "medium", 0, {
                "is": ("<chuckle> Kling-klong! Hristu handfangið mitt blíðlega og gullna hjartað mitt syngur björtum tónum. Hvað er ég?",
                       "Hristu handfangið mitt blíðlega og gullna hjartað mitt syngur björtum tónum. Hvað er ég?", ["Bjalla", "Koddi", "Lykill"]),
                "en": ("<chuckle> Ding-dong! Give my little handle a gentle wiggle and my golden throat sings merrily across the yard. What am I?",
                       "Give my little handle a gentle wiggle and my golden throat sings merrily across the yard. What am I?", ["A Bell", "A Pillow", "A Key"]),
                "da": ("<chuckle> Kling-klong! Ryst mit håndtag blidt, så synger min gyldne hals med klare toner ud over haven. Hvad er jeg?",
                       "Ryst mit håndtag blidt, så synger min gyldne hals med klare toner ud over haven. Hvad er jeg?", ["En klokke", "En pude", "En nøgle"])
            }),
            ("m2", "medium", 0, {
                "is": ("<giggle> Fsss-kling! Blástu létt á litríku pappírsvængina mína og sjáðu þá snúast í regnbogahring. Hvað er ég?",
                       "Blástu létt á litríku pappírsvængina mína og sjáðu þá snúast í regnbogahring. Hvað er ég?", ["Vindmylla", "Bók", "Klukka"]),
                "en": ("<giggle> Whirrr! Blow softly on my bright paper sails and watch rainbow stripes spin round and round. What am I?",
                       "Blow softly on my bright paper sails and watch rainbow stripes spin round and round. What am I?", ["A Pinwheel", "A Book", "A Clock"]),
                "da": ("<giggle> Snurrr! Pust blidt på mine farvede papirsejl og se mig hvirvle rundt som en lille regnbue. Hvad er jeg?",
                       "Pust blidt på mine farvede papirsejl og se mig hvirvle rundt som en lille regnbue. Hvad er jeg?", ["En vindmølle", "En bog", "Et ur"])
            }),
            ("h2", "hard", 0, {
                "is": ("<gasp> Kling-tónn! Ég á hvorki lungu né raddbönd, en ég kalla samt hátt og skært um leið og andardráttur þýtur í gegn. Hvað er ég?",
                       "Ég á hvorki lungu né raddbönd, en ég kalla samt hátt og skært um leið og andardráttur þýtur í gegn. Hvað er ég?", ["Flauta", "Tromma", "Skál"]),
                "en": ("<gasp> Wheee! I have no lungs or throat at all, yet I sing bright sharp notes whenever your breath rushes through. What am I?",
                       "I have no lungs or throat at all, yet I sing bright sharp notes whenever your breath rushes through. What am I?", ["A Whistle", "A Drum", "A Bowl"]),
                "da": ("<gasp> Piiiift! Jeg har hverken lunger eller stemmebånd, men jeg synger klart så snart din luft suser igennem mig. Hvad er jeg?",
                       "Jeg har hverken lunger eller stemmebånd, men jeg synger klart så snart din luft suser igennem mig. Hvad er jeg?", ["En fløjte", "En tromme", "En skål"])
            }),
            ("h3", "hard", 0, {
                "is": ("<chuckle> Silfurhljómur! Ég svíf hljóðlaust hátt yfir hausnum eins og bómullarær sem bera faldar regnfötur. Hvað er ég?",
                       "Ég svíf hljóðlaust hátt yfir hausnum eins og bómullarær sem bera faldar regnfötur. Hvað er ég?", ["Ský", "Fjall", "Eik"]),
                "en": ("<chuckle> Shhh-chime! I drift silently overhead like fluffy cotton sheep carrying hidden buckets of rain. What am I?",
                       "I drift silently overhead like fluffy cotton sheep carrying hidden buckets of rain. What am I?", ["A Cloud", "A Mountain", "An Oak Tree"]),
                "da": ("<chuckle> Kling-stille! Jeg driver lydløst hen over himlen som bløde bomuldsfår med skjulte spande fulde af regn. Hvad er jeg?",
                       "Jeg driver lydløst hen over himlen som bløde bomuldsfår med skjulte spande fulde af regn. Hvad er jeg?", ["En sky", "Et bjerg", "Et egetræ"])
            })
        ],
        "owl": [
            ("r3", "easy", 0, {
                "is": ("<chuckle> Ú-hú! Klæddu þig í mig eftir gott bað áður en þú skríður undir hlýja sæng. Hvað er ég?",
                       "Klæddu þig í mig eftir gott bað áður en þú skríður undir hlýja sæng. Hvað er ég?", ["Náttföt", "Snjógalli", "Stígvél"]),
                "en": ("<chuckle> Hoot-hoot! Slip me on right after a warm bath before diving under your cozy bedtime covers. What am I?",
                       "Slip me on right after a warm bath before diving under your cozy bedtime covers. What am I?", ["Pyjamas", "A Snowsuit", "Boots"]),
                "da": ("<chuckle> U-hu! Tag mig på lige efter et varmt bad, før du kryber ind under din lune dyne. Hvad er jeg?",
                       "Tag mig på lige efter et varmt bad, før du kryber ind under din lune dyne. Hvad er jeg?", ["En pyjamas", "En flyverdragt", "Støvler"])
            }),
            ("r4", "easy", 0, {
                "is": ("<giggle> Ú-hú! Smelltu á takkann minn í myrkrinu og ég lýsi þér leiðina með skærum geisla. Hvað er ég?",
                       "Smelltu á takkann minn í myrkrinu og ég lýsi þér leiðina með skærum geisla. Hvað er ég?", ["Vasaljós", "Teppi", "Gaffall"]),
                "en": ("<giggle> Whoo-click! Press my button in the dark and I beam a bright friendly pathway right ahead. What am I?",
                       "Press my button in the dark and I beam a bright friendly pathway right ahead. What am I?", ["A Flashlight", "A Blanket", "A Fork"]),
                "da": ("<giggle> U-hu klik! Tryk på min knap i mørket, så lyser jeg en klar, venlig sti lige foran dig. Hvad er jeg?",
                       "Tryk på min knap i mørket, så lyser jeg en klar, venlig sti lige foran dig. Hvad er jeg?", ["En lommelygte", "Et tæppe", "En gaffel"])
            }),
            ("m1", "medium", 0, {
                "is": ("<gasp> Ú-hú, vitur þraut! Sama hvernig þú snýrð þér í hringi vísar töfranál mín alltaf rakleiðis í norður. Hvað er ég?",
                       "Sama hvernig þú snýrð þér í hringi vísar töfranál mín alltaf rakleiðis í norður. Hvað er ég?", ["Áttaviti", "Skeið", "Reglustika"]),
                "en": ("<gasp> Hoot! Wise explorer test! No matter how you spin around, my magic red needle always points true North. What am I?",
                       "No matter how you spin around, my magic red needle always points true North. What am I?", ["A Compass", "A Spoon", "A Ruler"]),
                "da": ("<gasp> U-hu! Klog opdagergåde! Uanset hvordan du drejer dig rundt, peger min magiske røde nål altid mod nord. Hvad er jeg?",
                       "Uanset hvordan du drejer dig rundt, peger min magiske røde nål altid mod nord. Hvad er jeg?", ["Et kompas", "En ske", "En lineal"])
            }),
            ("m2", "medium", 0, {
                "is": ("<giggle> Ú-hú! Ég blikka eins og agnarlítil gyllt ljósker í háu grasi á hlýjum sumarkvöldum. Hver er ég?",
                       "Ég blikka eins og agnarlítil gyllt ljósker í háu grasi á hlýjum sumarkvöldum. Hver er ég?", ["Eldfluga", "Steinn", "Íkorni"]),
                "en": ("<giggle> Ooo-glow! I blink softly like a tiny floating golden lantern over tall grass on summer evenings. What am I?",
                       "I blink softly like a tiny floating golden lantern over tall grass on summer evenings. What am I?", ["A Firefly", "A Stone", "A Squirrel"]),
                "da": ("<giggle> U-hu lys! Jeg blinker blidt som en lille svævende guldlantærne over højt græs på sommeraftener. Hvad er jeg?",
                       "Jeg blinker blidt som en lille svævende guldlantærne over højt græs på sommeraftener. Hvad er jeg?", ["En ildflue", "En sten", "Et egern"])
            }),
            ("h2", "hard", 0, {
                "is": ("<gasp> Ú-hú! Djúp kvöldgáta! Ég sýni þér kastala, fljúgandi hvali og ævintýri á meðan augu þín eru lokuð. Hvað er ég?",
                       "Ég sýni þér kastala, fljúgandi hvali og ævintýri á meðan augu þín eru lokuð. Hvað er ég?", ["Draumur", "Spegill", "Sjónvarp"]),
                "en": ("<gasp> Hoooot! A nighttime wonder! I show you castles, flying whales, and wild quests—all while your eyes stay shut! What am I?",
                       "I show you castles, flying whales, and wild quests—all while your eyes stay shut! What am I?", ["A Dream", "A Mirror", "A Television"]),
                "da": ("<gasp> U-hu! En natlig undren! Jeg viser dig slotte, flyvende hvaler og eventyr—mens dine øjne er helt lukkede. Hvad er jeg?",
                       "Jeg viser dig slotte, flyvende hvaler og eventyr—mens dine øjne er helt lukkede. Hvad er jeg?", ["En drøm", "Et spejl", "Et fjernsyn"])
            }),
            ("h3", "hard", 0, {
                "is": ("<chuckle> Ú-hú! Ég sprett upp á einni nóttu eftir rigningu eins og lítil kremhvít regnhlíf í skógarbotninum. Hvað er ég?",
                       "Ég sprett upp á einni nóttu eftir rigningu eins og lítil kremhvít regnhlíf í skógarbotninum. Hvað er ég?", ["Sveppur", "Múrsteinn", "Fífill"]),
                "en": ("<chuckle> Hoot! I pop up overnight after gentle rain like a tiny creamy umbrella beneath shady trees. What am I?",
                       "I pop up overnight after gentle rain like a tiny creamy umbrella beneath shady trees. What am I?", ["A Mushroom", "A Brick", "A Daisy"]),
                "da": ("<chuckle> U-hu! Jeg skyder op på én nat efter regnvejr som en lille cremefarvet paraply under skyggefulde træer. Hvad er jeg?",
                       "Jeg skyder op på én nat efter regnvejr som en lille cremefarvet paraply under skyggefulde træer. Hvad er jeg?", ["En svamp", "En mursten", "En tusindfryd"])
            })
        ],
        "puffin": [
            ("r3", "easy", 0, {
                "is": ("<giggle> Kvak-kvak! Taktu mig upp á sandströndinni og leggðu hvirfilinn minn upp að eyranu til að heyra öldugjálfrið. Hvað er ég?",
                       "Taktu mig upp á sandströndinni og leggðu hvirfilinn minn upp að eyranu til að heyra öldugjálfrið. Hvað er ég?", ["Kuðungur / Skel", "Skeið", "Smákaka"]),
                "en": ("<giggle> Ahoy! Pick me up along the sandy shore—hold my spiral shell near your ear to hear ocean waves! What am I?",
                       "Pick me up along the sandy shore—hold my spiral shell near your ear to hear ocean waves! What am I?", ["A Seashell", "A Spoon", "A Cookie"]),
                "da": ("<giggle> Ohøj! Saml mig op på sandstranden—hold min snoede skal op til øret for at høre havets bølger! Hvad er jeg?",
                       "Saml mig op på sandstranden—hold min snoede skal op til øret for at høre havets bølger! Hvad er jeg?", ["En muslingeskal", "En ske", "En småkage"])
            }),
            ("r4", "easy", 0, {
                "is": ("<laugh> Blúbb-splash! Ég er stærsti ljúfi sundkappi hafsins og blæs háum vatnsgosum upp í loftið. Hver er ég?",
                       "Ég er stærsti ljúfi sundkappi hafsins og blæs háum vatnsgosum upp í loftið. Hver er ég?", ["Hvalur", "Kanína", "Býfluga"]),
                "en": ("<laugh> Splash-ahoy! I am the biggest gentle swimmer in the deep ocean and spout tall water fountains into the air. What am I?",
                       "I am the biggest gentle swimmer in the deep ocean and spout tall water fountains into the air. What am I?", ["A Whale", "A Rabbit", "A Bee"]),
                "da": ("<laugh> Plask-ohøj! Jeg er havets største blide svømmer og blæser høje vandspringvand op i luften. Hvad er jeg?",
                       "Jeg er havets største blide svømmer og blæser høje vandspringvand op i luften. Hvad er jeg?", ["En hval", "En kanin", "En bi"])
            }),
            ("m1", "medium", 0, {
                "is": ("<gasp> Útsýnisvakt! Ég stend hnarreistur á bröttu nesi og sný skæru ljósi svo skip rekist ekki á sker. Hvað er ég?",
                       "Ég stend hnarreistur á bröttu nesi og sný skæru ljósi svo skip rekist ekki á sker. Hvað er ég?", ["Viti", "Blöðrur", "Bekkur"]),
                "en": ("<gasp> Aye-aye! I stand tall on rocky cliffs, spinning a bright warning beam so boats steer clear of rocks. What am I?",
                       "I stand tall on rocky cliffs, spinning a bright warning beam so boats steer clear of rocks. What am I?", ["A Lighthouse", "A Balloon", "A Bench"]),
                "da": ("<gasp> Ohøj kaptajn! Jeg står højt på klipperne og drejer et klart lys, så skibe styrer sikkert udenom rev. Hvad er jeg?",
                       "Jeg står højt på klipperne og drejer et klart lys, så skibe styrer sikkert udenom rev. Hvad er jeg?", ["Et fyrtårn", "En ballon", "En bænk"])
            }),
            ("m2", "medium", 0, {
                "is": ("<giggle> Lundi hlær! Ég á fimm sanduga arma á steinum í fjörupollum og kíki aldrei á klukku. Hver er ég?",
                       "Ég á fimm sanduga arma á steinum í fjörupollum og kíki aldrei á klukku. Hver er ég?", ["Krossfiskur", "Ugla", "Hjól"]),
                "en": ("<giggle> Puffin giggle! I stretch five sandy arms across rocky tidepools and never check a wristwatch! What am I?",
                       "I stretch five sandy arms across rocky tidepools and never check a wristwatch! What am I?", ["A Starfish", "An Owl", "A Bike"]),
                "da": ("<giggle> Lunde-fnis! Jeg har fem sandede arme på stenene i tidevandsbassiner og kigger aldrig på et ur! Hvad er jeg?",
                       "Jeg har fem sandede arme på stenene i tidevandsbassiner og kigger aldrig på et ur! Hvad er jeg?", ["En søstjerne", "En ugle", "En cykel"])
            }),
            ("h2", "hard", 0, {
                "is": ("<chuckle> Sjávarspaug! Skóflur og fötur byggja háu turnana mína í fjörunni — þar til flóðið skolar mér sléttum. Hvað er ég?",
                       "Skóflur og fötur byggja háu turnana mína í fjörunni — þar til flóðið skolar mér sléttum. Hvað er ég?", ["Sandkastali", "Steinhús", "Fjall"]),
                "en": ("<chuckle> Splash! Toy buckets and shovels build my tall seaside towers—until the rising ocean tide melts me flat! What am I?",
                       "Toy buckets and shovels build my tall seaside towers—until the rising ocean tide melts me flat! What am I?", ["A Sandcastle", "A Brick House", "A Mountain"]),
                "da": ("<chuckle> Plask! Spande og skovle bygger mine høje tårne på stranden — indtil højvandet skyller mig flad igen! Hvad er jeg?",
                       "Spande og skovle bygger mine høje tårne på stranden — indtil højvandet skyller mig flad igen! Hvad er jeg?", ["Et sandslot", "Et murstenshus", "Et bjerg"])
            }),
            ("h3", "hard", 0, {
                "is": ("<giggle> Klikk-klakk! Ég hleyp þvert á ská yfir steinana í fjörunni með tvær stórar klær á undan mér. Hver er ég?",
                       "Ég hleyp þvert á ská yfir steinana í fjörunni með tvær stórar klær á undan mér. Hver er ég?", ["Krabbi", "Gíraffi", "Panda"]),
                "en": ("<giggle> Click-clack! Watch out for your toes! I scuttle sideways across wet stones with two snappy pincers. What am I?",
                       "I scuttle sideways across wet stones with two snappy pincers. What am I?", ["A Crab", "A Giraffe", "A Panda"]),
                "da": ("<giggle> Klik-klak! Pas på tæerne! Jeg piler sidelæns hen over våde strandsten med to rappe klosakse. Hvad er jeg?",
                       "Jeg piler sidelæns hen over våde strandsten med to rappe klosakse. Hvad er jeg?", ["En krabbe", "En giraf", "En panda"])
            })
        ],
        "fox": [
            ("r3", "easy", 0, {
                "is": ("<giggle> Típ-típ! Renndu hvasstönntum málminum mínum í lásinn, snúðu létt og smell! Hurðin opnast. Hvað er ég?",
                       "Renndu hvasstönntum málminum mínum í lásinn, snúðu létt og smell! Hurðin opnast. Hvað er ég?", ["Lykill", "Fjöður", "Gulrót"]),
                "en": ("<giggle> Clink! Slip my jagged brass teeth into a lock, give a gentle twist, and click! Open goes the door. What am I?",
                       "Slip my jagged brass teeth into a lock, give a gentle twist, and click! Open goes the door. What am I?", ["A Key", "A Feather", "A Carrot"]),
                "da": ("<giggle> Klik! Stik mine takkede tænder ind i låsen, drej blidt og klik! Så går døren op. Hvad er jeg?",
                       "Stik mine takkede tænder ind i låsen, drej blidt og klik! Så går døren op. Hvad er jeg?", ["En nøgle", "En fjer", "En gulerod"])
            }),
            ("r4", "easy", 0, {
                "is": ("<chuckle> Mjúkt kvöldtrix! Vefðu hlýjum prjónalykkjunum mínum um hálsinn þegar napur vindurinn blæs. Hvað er ég?",
                       "Vefðu hlýjum prjónalykkjunum mínum um hálsinn þegar napur vindurinn blæs. Hvað er ég?", ["Trefill", "Hjálmur", "Skeið"]),
                "en": ("<chuckle> Cozy trick! Wrap my long woolly knitted loops snugly round your neck on frosty mornings. What am I?",
                       "Wrap my long woolly knitted loops snugly round your neck on frosty mornings. What am I?", ["A Scarf", "A Helmet", "A Spoon"]),
                "da": ("<chuckle> Hyggeligt! Vikl mine bløde strikkede løkker lunt om halsen når vinterblæsten bider. Hvad er jeg?",
                       "Vikl mine bløde strikkede løkker lunt om halsen når vinterblæsten bider. Hvad er jeg?", ["Et halstørklæde", "En hjelm", "En ske"])
            }),
            ("m1", "medium", 0, {
                "is": ("<gasp> Zzzzz-zip! Dragðu litla málmflipann upp á úlpunni og pínu-tennurnar mínar krækja saman í röð. Hvað er ég?",
                       "Dragðu litla málmflipann upp á úlpunni og pínu-tennurnar mínar krækja saman í röð. Hvað er ég?", ["Rennilás", "Stigi", "Kústur"]),
                "en": ("<gasp> Zip-zip! Pull my little tab up your jacket and two neat rows of shiny metal teeth lock right together! What am I?",
                       "Pull my little tab up your jacket and two neat rows of shiny metal teeth lock right together! What am I?", ["A Zipper", "A Ladder", "A Broom"]),
                "da": ("<gasp> Lyn-op! Træk i min lille metaldims på jakken, og mine to rækker af små tænder fletter sig sammen! Hvad er jeg?",
                       "Træk i min lille metaldims på jakken, og mine to rækker af små tænder fletter sig sammen! Hvad er jeg?", ["En lynlås", "En stige", "En kost"])
            }),
            ("m2", "medium", 0, {
                "is": ("<giggle> Skógarpúki! Ég vef mig saman í lítinn broddóttan bolta undir haustlaufunum þegar ég fæ mér lúr. Hver er ég?",
                       "Ég vef mig saman í lítinn broddóttan bolta undir haustlaufunum þegar ég fæ mér lúr. Hver er ég?", ["Broddgöltur", "Önd", "Gullfiskur"]),
                "en": ("<giggle> Sniff-sniff! I curl into a cozy spiky ball hidden beneath crisp autumn leaves while I nap! What am I?",
                       "I curl into a cozy spiky ball hidden beneath crisp autumn leaves while I nap! What am I?", ["A Hedgehog", "A Duck", "A Goldfish"]),
                "da": ("<giggle> Snif-snif! Jeg ruller mig sammen til en lille pigget kugle under efterårsblade når jeg tager en lur! Hvad er jeg?",
                       "Jeg ruller mig sammen til en lille pigget kugle under efterårsblade når jeg tager en lur! Hvad er jeg?", ["Et pindsvin", "En and", "En guldfisk"])
            }),
            ("h2", "hard", 0, {
                "is": ("<chuckle> Skógarleyndarmál! Ég hangi eins og tréskroppur með hreistur á greinum grenitrjáa og opnast í þurrki. Hvað er ég?",
                       "Ég hangi eins og tréskroppur með hreistur á greinum grenitrjáa og opnast í þurrki. Hvað er ég?", ["Kögull", "Kartafla", "Rófa"]),
                "en": ("<chuckle> Sly forest riddle! I hang like tiny wooden dragon scales from pine trees and open my flaps in dry sunshine. What am I?",
                       "I hang like tiny wooden dragon scales from pine trees and open my flaps in dry sunshine. What am I?", ["A Pinecone", "A Potato", "A Turnip"]),
                "da": ("<chuckle> Lumske skovgåde! Jeg hænger som små træ-drageskæl på fyrretræer og åbner mine flige i tørt solskin. Hvad er jeg?",
                       "Jeg hænger som små træ-drageskæl på fyrretræer og åbner mine flige i tørt solskin. Hvad er jeg?", ["En grankogle", "En kartoffel", "En roe"])
            }),
            ("h3", "hard", 0, {
                "is": ("<giggle> Mjúkt spor! Ég teppa skuggsæla steina eins og þykkt grænt flauel án þess að nokkur sláttuvél sjáist. Hvað er ég?",
                       "Ég teppa skuggsæla steina eins og þykkt grænt flauel án þess að nokkur sláttuvél sjáist. Hvað er ég?", ["Mosi", "Sandur", "Aska"]),
                "en": ("<giggle> Tiptoe soft! I carpet shady woodland rocks like lush green velvet without ever needing a lawnmower. What am I?",
                       "I carpet shady woodland rocks like lush green velvet without ever needing a lawnmower. What am I?", ["Moss", "Sand", "Ashes"]),
                "da": ("<giggle> Listefod! Jeg dækker skyggefulde sten i skoven som blødt grønt fløjl uden nogensinde at bruge plæneklipper. Hvad er jeg?",
                       "Jeg dækker skyggefulde sten i skoven som blødt grønt fløjl uden nogensinde at bruge plæneklipper. Hvad er jeg?", ["Mos", "Sand", "Aske"])
            })
        ],
        "bee": [
            ("r3", "easy", 0, {
                "is": ("<giggle> Bzzzz-nammi! Ég er skærrauð sumarbúða með pínu-gylltum kornum utan á mér og bragðast dásamlega sætt. Hvað er ég?",
                       "Ég er skærrauð sumarbúða með pínu-gylltum kornum utan á mér og bragðast dásamlega sætt. Hvað er ég?", ["Jarðarber", "Laukur", "Brauð"]),
                "en": ("<giggle> Buzz-yum! I am bright ruby-red, wear my tiny golden seeds right on the outside, and taste sunny sweet! What am I?",
                       "I am bright ruby-red, wear my tiny golden seeds right on the outside, and taste sunny sweet! What am I?", ["A Strawberry", "An Onion", "Bread"]),
                "da": ("<giggle> Bzzzz-mums! Jeg er knaldrød, bærer mine små gyldne frø på ydersiden og smager af dejlig sommer! Hvad er jeg?",
                       "Jeg er knaldrød, bærer mine små gyldne frø på ydersiden og smager af dejlig sommer! Hvad er jeg?", ["Et jordbær", "Et løg", "Brød"])
            }),
            ("r4", "easy", 0, {
                "is": ("<laugh> Bzzzz-krunsh! Bittu í græna eða rauða hýðið mitt og njóttu ferskra safaríkra bita innst í hjartanu. Hvað er ég?",
                       "Bittu í græna eða rauða hýðið mitt og njóttu ferskra safaríkra bita innst í hjartanu. Hvað er ég?", ["Epli", "Kartafla", "Egg"]),
                "en": ("<laugh> Crunch-buzz! Bite right into my crisp green or rosy skin and find sweet juicy fruit waiting inside! What am I?",
                       "Bite right into my crisp green or rosy skin and find sweet juicy fruit waiting inside! What am I?", ["An Apple", "A Potato", "An Egg"]),
                "da": ("<laugh> Bzzzz-knas! Bid i mit sprøde grønne eller røde skind og find saftig sødme gemt inden i! Hvad er jeg?",
                       "Bid i mit sprøde grønne eller røde skind og find saftig sødme gemt inden i! Hvad er jeg?", ["Et æble", "En kartoffel", "Et æg"])
            }),
            ("m1", "medium", 0, {
                "is": ("<gasp> Szzzz-ljós! Ég teygi mig hærra en girðingar með stór gyllt blöð og sný andlitinu alltaf á eftir sólinni. Hvað er ég?",
                       "Ég teygi mig hærra en girðingar með stór gyllt blöð og sný andlitinu alltaf á eftir sólinni. Hvað er ég?", ["Sólblóm", "Sveppur", "Kögull"]),
                "en": ("<gasp> Bzzzz-bright! I tower above garden fences with giant golden petals and follow the sunshine across the sky! What am I?",
                       "I tower above garden fences with giant golden petals and follow the sunshine across the sky! What am I?", ["A Sunflower", "A Mushroom", "A Pinecone"]),
                "da": ("<gasp> Bzzzz-strålende! Jeg rækker over havehegn med store gyldne blade og drejer ansigtet efter solen hele dagen! Hvad er jeg?",
                       "Jeg rækker over havehegn med store gyldne blade og drejer ansigtet efter solen hele dagen! Hvad er jeg?", ["En solsikke", "En svamp", "En grankogle"])
            }),
            ("m2", "medium", 0, {
                "is": ("<giggle> Púff-bzzzz! Fyrst skín ég skærgulur í túninu en svo breytist ég í hvíta dúnkúlu sem þú blæst ósk út í bláinn. Hvað er ég?",
                       "Fyrst skín ég skærgulur í túninu en svo breytist ég í hvíta dúnkúlu sem þú blæst ósk út í bláinn. Hvað er ég?", ["Fífill", "Rós", "Kaktus"]),
                "en": ("<giggle> Puff-buzz! First I glow sunny yellow in grass, then turn into a fluffy white ball you blow for wishes! What am I?",
                       "First I glow sunny yellow in grass, then turn into a fluffy white ball you blow for wishes! What am I?", ["A Dandelion", "A Rose", "A Cactus"]),
                "da": ("<giggle> Pust-bzzzz! Først lyser jeg solgul i græsset, så bliver jeg til en blød hvid fnugkugle du blæser ønsker på! Hvad er jeg?",
                       "Først lyser jeg solgul i græsset, så bliver jeg til en blød hvid fnugkugle du blæser ønsker på! Hvad er jeg?", ["En mælkebøtte", "En rose", "En kaktus"])
            }),
            ("h2", "hard", 0, {
                "is": ("<chuckle> Sniff-bzzzz! Flettu af mér pappírsþunnu gylltu lögunum og passaðu þig — ég gæti látið þig tárfella í eldhúsinu! Hvað er ég?",
                       "Flettu af mér pappírsþunnu gylltu lögunum og passaðu þig — ég gæti látið þig tárfella í eldhúsinu! Hvað er ég?", ["Laukur", "Hunang", "Smákaka"]),
                "en": ("<chuckle> Sniffle-buzz! Peel back my papery golden jackets and watch out—I just might make your eyes water! What am I?",
                       "Peel back my papery golden jackets and watch out—I just might make your eyes water! What am I?", ["An Onion", "Honey", "A Cookie"]),
                "da": ("<chuckle> Snøft-bzzzz! Pil mine tynde gyldne lag af et efter et — pas på, jeg kan få dine øjne til at løbe i vand! Hvad er jeg?",
                       "Pil mine tynde gyldne lag af et efter et — pas på, jeg kan få dine øjne til at løbe i vand! Hvad er jeg?", ["Et løg", "Honning", "En småkage"])
            }),
            ("h3", "hard", 0, {
                "is": ("<giggle> Szzzz-safaríkt! Flettu þykkum appelsínugulum jakkanum mínum af og finndu sæta báta sem raðast í hring. Hvað er ég?",
                       "Flettu þykkum appelsínugulum jakkanum mínum af og finndu sæta báta sem raðast í hring. Hvað er ég?", ["Appelsína", "Gulrót", "Epli"]),
                "en": ("<giggle> Zesty buzz! Zip off my bumpy citrus jacket and find sweet juicy segments tucked cozily side by side! What am I?",
                       "Zip off my bumpy citrus jacket and find sweet juicy segments tucked cozily side by side! What am I?", ["An Orange", "A Carrot", "An Apple"]),
                "da": ("<giggle> Frisk bzzzz! Kræng min tykke orange jakke af og find søde, saftige både pakket tæt sammen i en ring! Hvad er jeg?",
                       "Kræng min tykke orange jakke af og find søde, saftige både pakket tæt sammen i en ring! Hvad er jeg?", ["En appelsin", "En gulerod", "Et æble"])
            })
        ]
    },
    2: {
        "cricket": [
            ("r5", "easy", 0, {
                "is": ("<giggle> Krí! Ég er agnarlítil, skærrauð með svörtum doppum og skríð gætilega eftir grænum laufum. Hver er ég?",
                       "Ég er agnarlítil, skærrauð með svörtum doppum og skríð gætilega eftir grænum laufum. Hver er ég?", ["Maríubjalla", "Mús", "Önd"]),
                "en": ("<giggle> Chirp! I am tiny, bright crimson red with neat black spots, crawling gently along sunny leaves. What am I?",
                       "I am tiny, bright crimson red with neat black spots, crawling gently along sunny leaves. What am I?", ["A Ladybug", "A Mouse", "A Duck"]),
                "da": ("<giggle> Krik! Jeg er lillebitte, knaldrød med fine sorte prikker og kravler stille hen over grønne blade. Hvad er jeg?",
                       "Jeg er lillebitte, knaldrød med fine sorte prikker og kravler stille hen over grønne blade. Hvad er jeg?", ["En mariehøne", "En mus", "En and"])
            }),
            ("r6", "easy", 0, {
                "is": ("<laugh> Ding-ding! Ég á tvö snúningshjól, hringjandi bjöllu á stýrinu og pedala fyrir fætur þína. Hvað er ég?",
                       "Ég á tvö snúningshjól, hringjandi bjöllu á stýrinu og pedala fyrir fætur þína. Hvað er ég?", ["Reiðhjól", "Kajakk", "Lest"]),
                "en": ("<laugh> Ring-ring! I roll fast on two spinning wheels, ring a shiny silver bell, and have pedals for your feet! What am I?",
                       "I roll fast on two spinning wheels, ring a shiny silver bell, and have pedals for your feet! What am I?", ["A Bicycle", "A Canoe", "A Train"]),
                "da": ("<laugh> Ring-ring! Jeg har to snurrende hjul, en lille ringeklokke på styret og pedaler til dine fødder! Hvad er jeg?",
                       "Jeg har to snurrende hjul, en lille ringeklokke på styret og pedaler til dine fødder! Hvad er jeg?", ["En cykel", "En kano", "Et tog"])
            }),
            ("m3", "medium", 0, {
                "is": ("<gasp> Krí-glóð! Ég minnka og bráðna því lengur sem ég stend og lýsi upp dimmt herbergi með hlýjum loga. Hvað er ég?",
                       "Ég minnka og bráðna því lengur sem ég stend og lýsi upp dimmt herbergi með hlýjum loga. Hvað er ég?", ["Kerti", "Vasaljós", "Tré"]),
                "en": ("<gasp> Glow-chirp! I grow shorter and shorter the longer I stand warming dark rooms with my dancing flame! What am I?",
                       "I grow shorter and shorter the longer I stand warming dark rooms with my dancing flame! What am I?", ["A Candle", "A Flashlight", "A Tree"]),
                "da": ("<gasp> Glød-krik! Jeg bliver kortere og kortere jo længere jeg lyser et mørkt rum op med min varme flamme! Hvad er jeg?",
                       "Jeg bliver kortere og kortere jo længere jeg lyser et mørkt rum op med min varme flamme! Hvad er jeg?", ["Et stearinlys", "En lommelygte", "Et træ"])
            }),
            ("m4", "medium", 0, {
                "is": ("<chuckle> Krí-krí! Ég ber krullaða litla kotið mitt beint á bakinu hvert sem ég skríð hægt og rólega. Hver er ég?",
                       "Ég ber krullaða litla kotið mitt beint á bakinu hvert sem ég skríð hægt og rólega. Hver er ég?", ["Snigill", "Ormur", "Maur"]),
                "en": ("<chuckle> Hee-hee! I pack my cozy curly house right upon my own back wherever I glide slowly along! What am I?",
                       "I pack my cozy curly house right upon my own back wherever I glide slowly along! What am I?", ["A Snail", "A Worm", "An Ant"]),
                "da": ("<chuckle> Hi-hi! Jeg bærer mit eget hyggelige, snoede hus lige på ryggen uanset hvor langsomt jeg glider frem! Hvad er jeg?",
                       "Jeg bærer mit eget hyggelige, snoede hus lige på ryggen uanset hvor langsomt jeg glider frem! Hvad er jeg?", ["En snegl", "En orm", "En myre"])
            }),
            ("h4", "hard", 0, {
                "is": ("<giggle> Krí-skrif! Ég skil eftir dökka línu þar sem ég dansa yfir blað og styttist eftir því sem ég ydda mig snjallari. Hvað er ég?",
                       "Ég skil eftir dökka línu þar sem ég dansa yfir blað og styttist eftir því sem ég ydda mig snjallari. Hvað er ég?", ["Blýantur", "Skeið", "Laufblað"]),
                "en": ("<giggle> Scribble-chirp! I leave dark winding trails dancing over paper, growing shorter the sharper I stay! What am I?",
                       "I leave dark winding trails dancing over paper, growing shorter the sharper I stay! What am I?", ["A Pencil", "A Spoon", "A Leaf"]),
                "da": ("<giggle> Skrible-krik! Jeg sætter mørke streger når jeg danser på papir, og bliver kortere jo spidsere jeg bliver! Hvad er jeg?",
                       "Jeg sætter mørke streger når jeg danser på papir, og bliver kortere jo spidsere jeg bliver! Hvad er jeg?", ["En blyant", "En ske", "Et blad"])
            }),
            ("h5", "hard", 0, {
                "is": ("<gasp> Krí-töfrar! Ef þú brosir til mín brosi ég strax á móti; ef þú veifar veifa ég til baka án eigin handa. Hvað er ég?",
                       "Ef þú brosir til mín brosi ég strax á móti; ef þú veifar veifa ég til baka án eigin handa. Hvað er ég?", ["Spegill", "Skuggi", "Koddi"]),
                "en": ("<gasp> Magic chirp! Smile at me and I beam right back! Wave hello and I wave too—yet I have no hands! What am I?",
                       "Smile at me and I beam right back! Wave hello and I wave too—yet I have no hands! What am I?", ["A Mirror", "A Shadow", "A Pillow"]),
                "da": ("<gasp> Magisk krik! Smiler du til mig, smiler jeg straks igen; vinker du, vinker jeg tilbage uden selv at have hænder! Hvad er jeg?",
                       "Smiler du til mig, smiler jeg straks igen; vinker du, vinker jeg tilbage uden selv at have hænder! Hvad er jeg?", ["Et spejl", "En skygge", "En pude"])
            })
        ],
        "frog": [
            ("r5", "easy", 0, {
                "is": ("<chuckle> Kvakk! Ég er snjóhvítur fugl með tignarlegan langan háls sem svífur mjúklega um vötn. Hver er ég?",
                       "Ég er snjóhvítur fugl með tignarlegan langan háls sem svífur mjúklega um vötn. Hver er ég?", ["Svanur / Álft", "Maur", "Ugla"]),
                "en": ("<chuckle> Splish! I am a snowy-white water bird with a graceful curved neck gliding smoothly across lakes. What am I?",
                       "I am a snowy-white water bird with a graceful curved neck gliding smoothly across lakes. What am I?", ["A Swan", "An Ant", "An Owl"]),
                "da": ("<chuckle> Plask! Jeg er en snehvid fugl med en yndefuld lang hals der glider roligt hen over søer. Hvad er jeg?",
                       "Jeg er en snehvid fugl med en yndefuld lang hals der glider roligt hen over søer. Hvad er jeg?", ["En svane", "En myre", "En ugle"])
            }),
            ("r6", "easy", 0, {
                "is": ("<giggle> Úrhelli! Þegar þú hallar stútnum mínum eins og fílsrana skvettist ljúf væta yfir þyrst blómin. Hvað er ég?",
                       "Þegar þú hallar stútnum mínum eins og fílsrana skvettist ljúf væta yfir þyrst blómin. Hvað er ég?", ["Vatnskanna", "Stóll", "Hamar"]),
                "en": ("<giggle> Pour-splash! Tip my long spout like an elephant trunk to sprinkle cool droplets on thirsty flowers! What am I?",
                       "Tip my long spout like an elephant trunk to sprinkle cool droplets on thirsty flowers! What am I?", ["A Watering Can", "A Chair", "A Hammer"]),
                "da": ("<giggle> Hæld-plask! Vip min tud som en elefantsnabel for at drysse kølige dråber ud over tørstige blomster! Hvad er jeg?",
                       "Vip min tud som en elefantsnabel for at drysse kølige dråber ud over tørstige blomster! Hvad er jeg?", ["En vandkande", "En stol", "En hammer"])
            }),
            ("m3", "medium", 0, {
                "is": ("<gasp> Kvakk-hopp! Ég teygi sterka boga yfir lækinn svo þurrir skór geti gengið áhyggjulausir yfir vatnið. Hvað er ég?",
                       "Ég teygi sterka boga yfir lækinn svo þurrir skór geti gengið áhyggjulausir yfir vatnið. Hvað er ég?", ["Brú", "Stigi", "Girðing"]),
                "en": ("<gasp> Ribbit! I stretch strong arms from bank to bank so dry shoes can stroll smoothly over rushing streams. What am I?",
                       "I stretch strong arms from bank to bank so dry shoes can stroll smoothly over rushing streams. What am I?", ["A Bridge", "A Ladder", "A Fence"]),
                "da": ("<gasp> Kvæk! Jeg strækker mig sikkert fra bred til bred, så tørre sko kan krydse lige hen over bækken. Hvad er jeg?",
                       "Jeg strækker mig sikkert fra bred til bred, så tørre sko kan krydse lige hen over bækken. Hvad er jeg?", ["En bro", "En stige", "Et hegn"])
            }),
            ("m4", "medium", 0, {
                "is": ("<laugh> Bólukvakk! Fyrst sprikla ég í tjörninni með lítinn hala áður en mér vaxa stökkfætur og ég læri að kvaka. Hver er ég?",
                       "Fyrst sprikla ég í tjörninni með lítinn hala áður en mér vaxa stökkfætur og ég læri að kvaka. Hver er ég?", ["Halakerta", "Hvolpur", "Býfluga"]),
                "en": ("<laugh> Bloop-ribbit! First I wiggle in ponds with just a tiny tail before growing springy legs to hop and croak! What am I?",
                       "First I wiggle in ponds with just a tiny tail before growing springy legs to hop and croak! What am I?", ["A Tadpole", "A Puppy", "A Bee"]),
                "da": ("<laugh> Blop-kvæk! Først vrikker jeg i dammen med kun en lille hale før jeg får springben og lærer at kvække! Hvad er jeg?",
                       "Først vrikker jeg i dammen med kun en lille hale før jeg får springben og lærer at kvække! Hvad er jeg?", ["En haletudse", "En hvalp", "En bi"])
            }),
            ("h4", "hard", 0, {
                "is": ("<giggle> Klaka-kvakk! Ég klingi eins og gler í köldum drykk þar til ég bráðna alveg út í vatnið. Hvað er ég?",
                       "Ég klingi eins og gler í köldum drykk þar til ég bráðna alveg út í vatnið. Hvað er ég?", ["Ísmoli", "Glerkúla", "Mynt"]),
                "en": ("<giggle> Clink-splash! I bob merrily in cold drinks clinking like glass—until I vanish completely into water! What am I?",
                       "I bob merrily in cold drinks clinking like glass—until I vanish completely into water! What am I?", ["An Ice Cube", "A Marble", "A Coin"]),
                "da": ("<giggle> Klink-plask! Jeg flyder rundt i kolde drikke og klirrer som glas — indtil jeg smelter helt til vand! Hvad er jeg?",
                       "Jeg flyder rundt i kolde drikke og klirrer som glas — indtil jeg smelter helt til vand! Hvad er jeg?", ["En isterning", "En glaskugle", "En mønt"])
            }),
            ("h5", "hard", 0, {
                "is": ("<gasp> Súper-kvakk! Ég steypist stanslaust fram af háum klettum með miklum nið og stoppa aldrei til að ná andanum. Hvað er ég?",
                       "Ég steypist stanslaust fram af háum klettum með miklum nið og stoppa aldrei til að ná andanum. Hvað er ég?", ["Foss", "Ský", "Girðing"]),
                "en": ("<gasp> Whoaa-splash! I tumble forever down tall mossy cliffs with a mighty roar, never pausing to catch my breath! What am I?",
                       "I tumble forever down tall mossy cliffs with a mighty roar, never pausing to catch my breath! What am I?", ["A Waterfall", "A Cloud", "A Fence"]),
                "da": ("<gasp> Wooow-plask! Jeg styrter uendeligt ned ad høje mosklipper med et brus og stopper aldrig for at få vejret! Hvad er jeg?",
                       "Jeg styrter uendeligt ned ad høje mosklipper med et brus og stopper aldrig for at få vejret! Hvad er jeg?", ["Et vandfald", "En sky", "Et hegn"])
            })
        ],
        "chime": [
            ("r5", "easy", 0, {
                "is": ("<laugh> Búmm-kling! Bankaðu létt á strengda skinnið mitt með kjuðum og ég duna búmm-búmm-búmm. Hvað er ég?",
                       "Bankaðu létt á strengda skinnið mitt með kjuðum og ég duna búmm-búmm-búmm. Hvað er ég?", ["Tromma", "Flauta", "Skeið"]),
                "en": ("<laugh> Boom-ting! Tap my round stretched top with wooden sticks and watch me rumble boom-boom-boom! What am I?",
                       "Tap my round stretched top with wooden sticks and watch me rumble boom-boom-boom! What am I?", ["A Drum", "A Flute", "A Spoon"]),
                "da": ("<laugh> Bum-kling! Slå blidt på mit runde skind med små stikker, så brummer jeg glad bum-bum-bum! Hvad er jeg?",
                       "Slå blidt på mit runde skind med små stikker, så brummer jeg glad bum-bum-bum! Hvad er jeg?", ["En tromme", "En fløjte", "En ske"])
            }),
            ("r6", "easy", 0, {
                "is": ("<giggle> Kling-vindur! Stóru hvítu vængirnir mínir grípa blæinn og ýta mér mjúklega áfram yfir bláan sjóinn. Hvað er ég?",
                       "Stóru hvítu vængirnir mínir grípa blæinn og ýta mér mjúklega áfram yfir bláan sjóinn. Hvað er ég?", ["Seglbátur", "Kafbátur", "Bíll"]),
                "en": ("<giggle> Breezy-ting! My tall white cloth wings catch invisible wind gusts to glide smoothly across lakes. What am I?",
                       "My tall white cloth wings catch invisible wind gusts to glide smoothly across lakes. What am I?", ["A Sailboat", "A Submarine", "A Car"]),
                "da": ("<giggle> Vind-kling! Mine høje hvide sejl fanger den usynlige vind og skubber mig blidt hen over blå bølger. Hvad er jeg?",
                       "Mine høje hvide sejl fanger den usynlige vind og skubber mig blidt hen over blå bølger. Hvad er jeg?", ["En sejlbåd", "En ubåd", "En bil"])
            }),
            ("m3", "medium", 0, {
                "is": ("<chuckle> Kling-tónn! Snúðu litla lyklinum undir mér, opnaðu lokið og hlustaðu á blítt töfralag leika. Hvað er ég?",
                       "Snúðu litla lyklinum undir mér, opnaðu lokið og hlustaðu á blítt töfralag leika. Hvað er ég?", ["Spiladós", "Brauðrist", "Bursti"]),
                "en": ("<chuckle> Twinkle-chime! Twist my tiny brass key, open my lid, and a twirling dancer plays a lullaby! What am I?",
                       "Twist my tiny brass key, open my lid, and a twirling dancer plays a lullaby! What am I?", ["A Music Box", "A Toaster", "A Brush"]),
                "da": ("<chuckle> Glimt-kling! Drej min lille nøgle i bunden, løft låget og lyt til en fin lille melodi! Hvad er jeg?",
                       "Drej min lille nøgle i bunden, løft låget og lyt til en fin lille melodi! Hvad er jeg?", ["En spilledåse", "En brødrister", "En børste"])
            }),
            ("m4", "medium", 0, {
                "is": ("<gasp> Töfrakling! Ég dansa í glitrandi grænum og fjólubláum borðum þvert yfir kaldan stjörnuhimininn. Hvað er ég?",
                       "Ég dansa í glitrandi grænum og fjólubláum borðum þvert yfir kaldan stjörnuhimininn. Hvað er ég?", ["Norðurljós", "Varðeldur", "Regnbogi"]),
                "en": ("<gasp> Shimmer-ah! I drape shimmering ribbons of emerald green and violet silk dancing across frosty night skies! What am I?",
                       "I drape shimmering ribbons of emerald green and violet silk dancing across frosty night skies! What am I?", ["Northern Lights", "A Campfire", "A Rainbow"]),
                "da": ("<gasp> Funkle-kling! Jeg danser i skinnende grønne og violette bånd tværs over den kolde nattehimmel! Hvad er jeg?",
                       "Jeg danser i skinnende grønne og violette bånd tværs over den kolde nattehimmel! Hvad er jeg?", ["Nordlys", "Et bål", "En regnbue"])
            }),
            ("h4", "hard", 0, {
                "is": ("<gasp> Rummm-kling! Ég duna hátt í dimmum skýjum rétt á eftir skæru eldingaleiftri. Hvað er ég?",
                       "Ég duna hátt í dimmum skýjum rétt á eftir skæru eldingaleiftri. Hvað er ég?", ["Þruma", "Hvísl", "Snjókorn"]),
                "en": ("<gasp> Kaboom-ting! I rumble dramatically through dark stormy skies right after jagged bright lightning flashes! What am I?",
                       "I rumble dramatically through dark stormy skies right after jagged bright lightning flashes! What am I?", ["Thunder", "A Whisper", "A Snowflake"]),
                "da": ("<gasp> Bulder-kling! Jeg ruller højt gennem mørke skyer lige efter et lyn blinker på himlen! Hvad er jeg?",
                       "Jeg ruller højt gennem mørke skyer lige efter et lyn blinker på himlen! Hvad er jeg?", ["Torden", "En hvisken", "Et snefnug"])
            }),
            ("h5", "hard", 0, {
                "is": ("<giggle> Aaaah-kling! Um leið og einhver gerir mig í syfjuðum hóp smitast allir og gera nákvæmlega eins! Hvað er ég?",
                       "Um leið og einhver gerir mig í syfjuðum hóp smitast allir og gera nákvæmlega eins! Hvað er ég?", ["Geispi", "Hattur", "Lykill"]),
                "en": ("<giggle> Yaaawn-chime! Once somebody starts me inside a sleepy room, everyone catches me right away! What am I?",
                       "Once somebody starts me inside a sleepy room, everyone catches me right away! What am I?", ["A Yawn", "A Hat", "A Key"]),
                "da": ("<giggle> Gaaab-kling! Så snart én begynder på mig i et søvnigt rum, bliver alle smittet med det samme! Hvad er jeg?",
                       "Så snart én begynder på mig i et søvnigt rum, bliver alle smittet med det samme! Hvad er jeg?", ["Et gab", "En hat", "En nøgle"])
            })
        ],
        "owl": [
            ("r5", "easy", 0, {
                "is": ("<chuckle> Ú-hú! Hristu mig vel upp svo ég verði mjúkur — ég geymi þreyttan kollinn þinn alla nóttina. Hvað er ég?",
                       "Hristu mig vel upp svo ég verði mjúkur — ég geymi þreyttan kollinn þinn alla nóttina. Hvað er ég?", ["Koddi", "Stígvél", "Hjálmur"]),
                "en": ("<chuckle> Cozy-hoot! Fluff me nice and soft! I cradle your sleepy head snugly all through the starry night. What am I?",
                       "Fluff me nice and soft! I cradle your sleepy head snugly all through the starry night. What am I?", ["A Pillow", "Boots", "A Helmet"]),
                "da": ("<chuckle> Hygge-u-hu! Ryst mig blød og fin — jeg passer på dit søvnige hoved hele den stjerneklare nat! Hvad er jeg?",
                       "Ryst mig blød og fin — jeg passer på dit søvnige hoved hele den stjerneklare nat! Hvad er jeg?", ["En hovedpude", "Støvler", "En hjelm"])
            }),
            ("r6", "easy", 0, {
                "is": ("<giggle> Ú-hú-hlæ! Ég þýt upp háar trjágreinar með loðinn stóran hala og fel stökkar hnetur fyrir veturinn. Hver er ég?",
                       "Ég þýt upp háar trjágreinar með loðinn stóran hala og fel stökkar hnetur fyrir veturinn. Hver er ég?", ["Íkorni", "Gullfiskur", "Hvalur"]),
                "en": ("<giggle> Hoot! I zip up tall oak trunks waving a big fluffy tail while hiding crunchy nuts for chilly winter! What am I?",
                       "I zip up tall oak trunks waving a big fluffy tail while hiding crunchy nuts for chilly winter! What am I?", ["A Squirrel", "A Goldfish", "A Whale"]),
                "da": ("<giggle> U-hu! Jeg piler op ad høje træstammer med en busket hale og gemmer sprøde nødder til vinteren! Hvad er jeg?",
                       "Jeg piler op ad høje træstammer med en busket hale og gemmer sprøde nødder til vinteren! Hvad er jeg?", ["Et egern", "En guldfisk", "En hval"])
            }),
            ("m3", "medium", 0, {
                "is": ("<gasp> Ú-hú-kík! Settu tvöföldu gleraugun mín upp að nefinu og fjarlægar krákur í trjátoppum hoppa alveg að þér! Hvað er ég?",
                       "Settu tvöföldu gleraugun mín upp að nefinu og fjarlægar krákur í trjátoppum hoppa alveg að þér! Hvað er ég?", ["Kíkir", "Skeið", "Heyrnatól"]),
                "en": ("<gasp> Hoot-zoom! Hold my twin glass tubes up to your eyes and distant treetops jump right up close! What am I?",
                       "Hold my twin glass tubes up to your eyes and distant treetops jump right up close! What am I?", ["Binoculars", "A Spoon", "Headphones"]),
                "da": ("<gasp> U-hu zoom! Hold mine tvillingeglas op for øjnene, så hopper fjerne trætoppe helt tæt på dig! Hvad er jeg?",
                       "Hold mine tvillingeglas op for øjnene, så hopper fjerne trætoppe helt tæt på dig! Hvad er jeg?", ["En kikkert", "En ske", "Høretelefoner"])
            }),
            ("m4", "medium", 0, {
                "is": ("<gasp> Ú-hú-stjörnufræði! Beindu langa stjörnurörinu mínu upp í myrkrið til að sjá gíga á tunglinu. Hvað er ég?",
                       "Beindu langa stjörnurörinu mínu upp í myrkrið til að sjá gíga á tunglinu. Hvað er ég?", ["Stjörnukíkir", "Skeið", "Ketill"]),
                "en": ("<gasp> Wise owl-hoot! Aim my long glass tube up at dark skies to count shiny silver craters upon the Moon! What am I?",
                       "Aim my long glass tube up at dark skies to count shiny silver craters upon the Moon! What am I?", ["A Telescope", "A Spoon", "A Kettle"]),
                "da": ("<gasp> U-hu stjerne! Ret mit lange glasrør mod den mørke himmel for at tælle kratere på Månen! Hvad er jeg?",
                       "Ret mit lange glasrør mod den mørke himmel for at tælle kratere på Månen! Hvad er jeg?", ["Et teleskop", "En ske", "En kedel"])
            }),
            ("h4", "hard", 0, {
                "is": ("<chuckle> Ú-hú-sporið! Því fleiri skref sem þú tekur í mjúkum nýföllnum snjónum, því fleiri slíka skilurðu eftir. Hvað erum við?",
                       "Því fleiri skref sem þú tekur í mjúkum nýföllnum snjónum, því fleiri slíka skilurðu eftir. Hvað erum við?", ["Fótspor", "Stjörnur", "Hattar"]),
                "en": ("<chuckle> Hoot-clues! The more bouncy steps you take across soft powder snow, the more of us you leave behind! What are we?",
                       "The more bouncy steps you take across soft powder snow, the more of us you leave behind! What are we?", ["Footprints", "Stars", "Hats"]),
                "da": ("<chuckle> U-hu spor! Jo flere skridt du tager i blød nysne, jo flere af os efterlader du bag dig! Hvad er vi?",
                       "Jo flere skridt du tager i blød nysne, jo flere af os efterlader du bag dig! Hvad er vi?", ["Fodspor", "Stjerner", "Hatte"])
            }),
            ("h5", "hard", 0, {
                "is": ("<giggle> Ú-hú! Í hljóðlátum hillum mínum geymi ég þúsundir ævintýra sem bíða eftir forvitnum lesendum. Hvað er ég?",
                       "Í hljóðlátum hillum mínum geymi ég þúsundir ævintýra sem bíða eftir forvitnum lesendum. Hvað er ég?", ["Bókasafn", "Bílskúr", "Leikvöllur"]),
                "en": ("<giggle> Hoot-hooray! Every quiet wooden shelf inside me holds thousands of adventures waiting for curious readers! What am I?",
                       "Every quiet wooden shelf inside me holds thousands of adventures waiting for curious readers! What am I?", ["A Library", "A Garage", "A Playground"]),
                "da": ("<giggle> U-hu hurra! På mine stille hylder venter tusindvis af eventyr på nysgerrige læsere! Hvad er jeg?",
                       "På mine stille hylder venter tusindvis af eventyr på nysgerrige læsere! Hvad er jeg?", ["Et bibliotek", "En garage", "En legeplads"])
            })
        ],
        "puffin": [
            ("r5", "easy", 0, {
                "is": ("<gasp> Kvak-brrr! Ég flýt hægt um köld norðursjóin og fel stærsta hlutann af ískalda kroppnum undir yfirborðinu. Hvað er ég?",
                       "Ég flýt hægt um köld norðursjóin og fel stærsta hlutann af ískalda kroppnum undir yfirborðinu. Hvað er ég?", ["Ísjaki", "Laufblað", "Strætó"]),
                "en": ("<gasp> Brrr-ahoy! I drift slowly through cold Arctic seas hiding most of my giant chilly tummy underwater! What am I?",
                       "I drift slowly through cold Arctic seas hiding most of my giant chilly tummy underwater! What am I?", ["An Iceberg", "A Leaf", "A Bus"]),
                "da": ("<gasp> Brrr-ohøj! Jeg driver roligt i kolde nordlige have og gemmer størstedelen af min kolde krop under bølgerne! Hvad er jeg?",
                       "Jeg driver roligt i kolde nordlige have og gemmer størstedelen af min kolde krop under bølgerne! Hvad er jeg?", ["Et isbjerg", "Et blad", "En bus"])
            }),
            ("r6", "easy", 0, {
                "is": ("<laugh> Róa-róa! Dýfðu flata tréblaðinu mínu í vatnið og togaðu til að sigla kajaknum áfram. Hvað er ég?",
                       "Dýfðu flata tréblaðinu mínu í vatnið og togaðu til að sigla kajaknum áfram. Hvað er ég?", ["Ár", "Trefill", "Bók"]),
                "en": ("<laugh> Row-ahoy! Dip my flat wooden blade down into water and pull smoothly to glide a canoe forward! What am I?",
                       "Dip my flat wooden blade down into water and pull smoothly to glide a canoe forward! What am I?", ["A Paddle", "A Scarf", "A Book"]),
                "da": ("<laugh> Ro-ohøj! Dyp mit flade træblad ned i vandet og træk for at få en kano til at glide fremad! Hvad er jeg?",
                       "Dyp mit flade træblad ned i vandet og træk for at få en kano til at glide fremad! Hvad er jeg?", ["En pagaj", "Et halstørklæde", "En bog"])
            }),
            ("m3", "medium", 0, {
                "is": ("<giggle> Popp-sjór! Leyndarmál og sjóræningjakort velkjast um öldurnar inni í glært glasmaganum mínum. Hvað er ég?",
                       "Leyndarmál og sjóræningjakort velkjast um öldurnar inni í glært glasmaganum mínum. Hvað er ég?", ["Flöskuskeyti", "Skór", "Brauðrist"]),
                "en": ("<giggle> Cork-pop! Tiny rolled treasure notes bob safely over sea waves inside my clear glass belly! What am I?",
                       "Tiny rolled treasure notes bob safely over sea waves inside my clear glass belly! What am I?", ["A Message in a Bottle", "Shoes", "A Toaster"]),
                "da": ("<giggle> Prop-af! Små hemmelige skattekort vipper sikkert hen over havets bølger inde i min klare glasmave! Hvad er jeg?",
                       "Små hemmelige skattekort vipper sikkert hen over havets bølger inde i min klare glasmave! Hvad er jeg?", ["En flaskepost", "Sko", "En brødrister"])
            }),
            ("m4", "medium", 0, {
                "is": ("<chuckle> Fjörugaldur! Tvisvar á dag læðist ég upp sandströndina til að kitla tærnar áður en ég renni út á ný. Hvað er ég?",
                       "Tvisvar á dag læðist ég upp sandströndina til að kitla tærnar áður en ég renni út á ný. Hvað er ég?", ["Flóð og fjara", "Fjall", "Tré"]),
                "en": ("<chuckle> Squawk-tide! Twice each day I creep up sandy shores to tickle toes, then glide smoothly back to sea! What am I?",
                       "Twice each day I creep up sandy shores to tickle toes, then glide smoothly back to sea! What am I?", ["Ocean Tide", "A Mountain", "A Tree"]),
                "da": ("<chuckle> Kvak-tidevande! To gange om dagen lister jeg op ad stranden for at kilde tæer før jeg glider ud igen! Hvad er jeg?",
                       "To gange om dagen lister jeg op ad stranden for at kilde tæer før jeg glider ud igen! Hvad er jeg?", ["Tidevandet", "Et bjerg", "Et træ"])
            }),
            ("h4", "hard", 0, {
                "is": ("<gasp> Kvak-fjársjóður! Ég geymi gljáandi hvítar perlur öruggar inni í harðri grárri tvíburaskel. Hver er ég?",
                       "Ég geymi gljáandi hvítar perlur öruggar inni í harðri grárri tvíburaskel. Hver er ég?", ["Ostra", "Jarðarber", "Tromma"]),
                "en": ("<gasp> Treasure ahoy! I tuck gleaming white pearl jewels snug inside my rugged gray double-door shell! What am I?",
                       "I tuck gleaming white pearl jewels snug inside my rugged gray double-door shell! What am I?", ["An Oyster", "A Strawberry", "A Drum"]),
                "da": ("<gasp> Skatte-ohøj! Jeg gemmer skinnende hvide perler trygt inde i min grå dobbeltskal på havbunden! Hvad er jeg?",
                       "Jeg gemmer skinnende hvide perler trygt inde i min grå dobbeltskal på havbunden! Hvad er jeg?", ["En østers", "Et jordbær", "En tromme"])
            }),
            ("h5", "hard", 0, {
                "is": ("<giggle> Froðulundi! Ég krýni brotnandi bláar öldur hvítum blúndubólum áður en ég bráðna aftur í hafið. Hvað er ég?",
                       "Ég krýni brotnandi bláar öldur hvítum blúndubólum áður en ég bráðna aftur í hafið. Hvað er ég?", ["Sjávarfroða", "Múrsteinn", "Akarn"]),
                "en": ("<giggle> Fizz-splash! I crown tumbling blue ocean waves with lacy white bubbles before vanishing into spray! What am I?",
                       "I crown tumbling blue ocean waves with lacy white bubbles before vanishing into spray! What am I?", ["Sea Foam", "A Brick", "An Acorn"]),
                "da": ("<giggle> Skum-plask! Jeg kroner brusende blå bølger med hvide blondebobler før jeg forsvinder ned i sandet! Hvad er jeg?",
                       "Jeg kroner brusende blå bølger med hvide blondebobler før jeg forsvinder ned i sandet! Hvad er jeg?", ["Havskum", "En mursten", "Et agern"])
            })
        ],
        "fox": [
            ("r5", "easy", 0, {
                "is": ("<giggle> Mjúkt kvöldtrix! Ég held öllum fjórum fingrunum hlýjum saman inni í einum mjúkum ullarvasa með þumli. Hvað er ég?",
                       "Ég held öllum fjórum fingrunum hlýjum saman inni í einum mjúkum ullarvasa með þumli. Hvað er ég?", ["Vettlingur", "Bolli", "Skeið"]),
                "en": ("<giggle> Snug fox! I cuddle four fingers together inside one warm knitted wool pocket beside a cozy thumb! What am I?",
                       "I cuddle four fingers together inside one warm knitted wool pocket beside a cozy thumb! What am I?", ["A Mitten", "A Cup", "A Spoon"]),
                "da": ("<giggle> Lun ræv! Jeg holder fire fingre lunt sammen i én blød uldlomme med en lille tommelfinger ved siden af! Hvad er jeg?",
                       "Jeg holder fire fingre lunt sammen i én blød uldlomme med en lille tommelfinger ved siden af! Hvad er jeg?", ["En vante", "En kop", "En ske"])
            }),
            ("r6", "easy", 0, {
                "is": ("<laugh> Póstgáta! Lyftu litla lokinu mínu við dyrnar til að mata mig á gleðibréfum og póstkortum. Hvað er ég?",
                       "Lyftu litla lokinu mínu við dyrnar til að mata mig á gleðibréfum og póstkortum. Hvað er ég?", ["Póstkassi", "Fuglahús", "Blómapottur"]),
                "en": ("<laugh> Post-fox! Always hungry for cheerful postcards and letters—lift my flap to drop mail inside! What am I?",
                       "Always hungry for cheerful postcards and letters—lift my flap to drop mail inside! What am I?", ["A Mailbox", "A Birdhouse", "A Flower Pot"]),
                "da": ("<laugh> Post-ræv! Altid sulten efter glade breve og postkort — løft min lille klap og put post ind i mig! Hvad er jeg?",
                       "Altid sulten efter glade breve og postkort — løft min lille klap og put post ind i mig! Hvad er jeg?", ["En postkasse", "Et fuglehus", "En urtepotte"])
            }),
            ("m3", "medium", 0, {
                "is": ("<chuckle> Hopp-hljótt! Með löng flauelseyru og kippótt bleikt nef skoppa ég frá greni mínu í grasi. Hver er ég?",
                       "Með löng flauelseyru og kippótt bleikt nef skoppa ég frá greni mínu í grasi. Hver er ég?", ["Kanína", "Kráka", "Skjaldbaka"]),
                "en": ("<chuckle> Twitch-nose! With long velvety ears and a fluffy cotton tail, I thump happily beside grassy burrows! What am I?",
                       "With long velvety ears and a fluffy cotton tail, I thump happily beside grassy burrows! What am I?", ["A Rabbit", "A Crow", "A Turtle"]),
                "da": ("<chuckle> Vrik-snude! Med lange fløjlsører og en lille uldhale hopper jeg muntert rundt i højt græs! Hvad er jeg?",
                       "Med lange fløjlsører og en lille uldhale hopper jeg muntert rundt i højt græs! Hvad er jeg?", ["En kanin", "En krage", "En skildpadde"])
            }),
            ("m4", "medium", 0, {
                "is": ("<gasp> Villuleikur! Beygjur til vinstri, krappir stígar til hægri — getur þú rakið slóðina út úr græna runnagarðinum mínum? Hvað er ég?",
                       "Beygjur til vinstri, krappir stígar til hægri — getur þú rakið slóðina út úr græna runnagarðinum mínum? Hvað er ég?", ["Völundarhús", "Borð", "Gluggi"]),
                "en": ("<gasp> Clever twists! Green hedges turn left and right around winding paths—can you find the way back out? What am I?",
                       "Green hedges turn left and right around winding paths—can you find the way back out? What am I?", ["A Maze", "A Table", "A Window"]),
                "da": ("<gasp> Lumsk rute! Grønne hække drejer til højre og venstre på snoede stier — kan du finde ud igen? Hvad er jeg?",
                       "Grønne hække drejer til højre og venstre på snoede stier — kan du finde ud igen? Hvad er jeg?", ["En labyrint", "Et bord", "Et vindue"])
            }),
            ("h4", "hard", 0, {
                "is": ("<giggle> Glans-skot! Ég á höfuð á annarri hliðinni og hala á hinni — en enga fætur til að ganga á! Hvað er ég?",
                       "Ég á höfuð á annarri hliðinni og hala á hinni — en enga fætur til að ganga á! Hvað er ég?", ["Mynt / Peningur", "Refur", "Lest"]),
                "en": ("<giggle> Foxy riddle! I wear a shiny head on one side and a tail on the flip side, yet zero legs to walk! What am I?",
                       "I wear a shiny head on one side and a tail on the flip side, yet zero legs to walk! What am I?", ["A Coin", "A Fox", "A Train"]),
                "da": ("<giggle> Rævegåde! Jeg har et hoved på den ene side og en møntside på den anden — men ingen ben at gå på! Hvad er jeg?",
                       "Jeg har et hoved på den ene side og en møntside på den anden — men ingen ben at gå på! Hvad er jeg?", ["En mønt", "En ræv", "Et tog"])
            }),
            ("h5", "hard", 0, {
                "is": ("<chuckle> Smell! Ég geymi leyniskúffur rígfasta þar til réttu málmtennurnar koma og snúa mér upp. Hvað er ég?",
                       "Ég geymi leyniskúffur rígfasta þar til réttu málmtennurnar koma og snúa mér upp. Hvað er ég?", ["Lás", "Greiða", "Hnappur"]),
                "en": ("<chuckle> Secret click! I guard diary drawers tight shut until matching brass teeth come to twist me open! What am I?",
                       "I guard diary drawers tight shut until matching brass teeth come to twist me open! What am I?", ["A Lock", "A Comb", "A Button"]),
                "da": ("<chuckle> Hemmeligt klik! Jeg passer på skuffens hemmeligheder indtil den helt rigtige tand kommer og drejer mig op! Hvad er jeg?",
                       "Jeg passer på skuffens hemmeligheder indtil den helt rigtige tand kommer og drejer mig op! Hvad er jeg?", ["En lås", "En kam", "En knap"])
            })
        ],
        "bee": [
            ("r5", "easy", 0, {
                "is": ("<giggle> Bzzzz-blátt! Ég vex á lágum lyngrunnum í móum og færi þér sæt fjólublá ber í pönnukökuna. Hvað er ég?",
                       "Ég vex á lágum lyngrunnum í móum og færi þér sæt fjólublá ber í pönnukökuna. Hvað er ég?", ["Bláber", "Gulrót", "Laukur"]),
                "en": ("<giggle> Buzz-berry! I grow on sunny low meadow bushes in tiny plump purple-blue berries yummy for pancakes! What am I?",
                       "I grow on sunny low meadow bushes in tiny plump purple-blue berries yummy for pancakes! What am I?", ["A Blueberry", "A Carrot", "An Onion"]),
                "da": ("<giggle> Bzzzz-bær! Jeg vokser på solrige buske i små runde blå-lilla bær som smager skønt på pandekager! Hvad er jeg?",
                       "Jeg vokser på solrige buske i små runde blå-lilla bær som smager skønt på pandekager! Hvad er jeg?", ["Et blåbær", "En gulerod", "Et løg"])
            }),
            ("r6", "easy", 0, {
                "is": ("<laugh> Bzzzz-heim! Hundruð suðandi nágranna vinna saman við að fylla gylta vaxkastalann minn af hunangi. Hvað er ég?",
                       "Hundruð suðandi nágranna vinna saman við að fylla gylta vaxkastalann minn af hunangi. Hvað er ég?", ["Býflugnabú", "Hundahús", "Hreiður"]),
                "en": ("<laugh> Buzz-hooray! Hundreds of busy fuzzy neighbors pack golden honey jars inside my cozy wax castle! What am I?",
                       "Hundreds of busy fuzzy neighbors pack golden honey jars inside my cozy wax castle! What am I?", ["A Beehive", "A Doghouse", "A Bird Nest"]),
                "da": ("<laugh> Bzzzz-hjem! Hundredvis af travle summende naboer fylder gyldne honningkrukker i mit hyggelige voksslot! Hvad er jeg?",
                       "Hundredvis af travle summende naboer fylder gyldne honningkrukker i mit hyggelige voksslot! Hvad er jeg?", ["En bikube", "Et hundehus", "En fuglerede"])
            }),
            ("m3", "medium", 0, {
                "is": ("<giggle> Namm-namm-bzzzz! Ég narta í græn laufblöð þangað til ég spinn silkisvefnpoka og vakna með litaða vængi! Hver er ég?",
                       "Ég narta í græn laufblöð þangað til ég spinn silkisvefnpoka og vakna með litaða vængi! Hver er ég?", ["Fiðrildalirfa", "Könguló", "Froskur"]),
                "en": ("<giggle> Munch-buzz! I wiggle and nibble leaves before spinning a silky sleeping bag—then wake up with wings! What am I?",
                       "I wiggle and nibble leaves before spinning a silky sleeping bag—then wake up with wings! What am I?", ["A Caterpillar", "A Spider", "A Frog"]),
                "da": ("<giggle> Gnask-bzzzz! Jeg vrikker og spiser grønne blade før jeg spinder en silkepose og vågner op med vinger! Hvad er jeg?",
                       "Jeg vrikker og spiser grønne blade før jeg spinder en silkepose og vågner op med vinger! Hvad er jeg?", ["En sommerfuglelarve", "En edderkop", "En frø"])
            }),
            ("m4", "medium", 0, {
                "is": ("<gasp> Súper-súrt bzzzz! Kreistu skærgulu kinnarnar mínar og smakkaðu hressandi súran neista á tungunni. Hvað er ég?",
                       "Kreistu skærgulu kinnarnar mínar og smakkaðu hressandi súran neista á tungunni. Hvað er ég?", ["Sítróna", "Sykur", "Mjólk"]),
                "en": ("<gasp> Bzzzz-zing! Give my bright sunny yellow cheeks a squeeze and taste a super-tingly sour sparkle! What am I?",
                       "Give my bright sunny yellow cheeks a squeeze and taste a super-tingly sour sparkle! What am I?", ["A Lemon", "Sugar", "Milk"]),
                "da": ("<gasp> Bzzzz-syrlig! Klem mine solgule kinder og smag et sprudlende syrligt pift på tungen! Hvad er jeg?",
                       "Klem mine solgule kinder og smag et sprudlende syrligt pift på tungen! Hvad er jeg?", ["En citron", "Sukker", "Mælk"])
            }),
            ("h4", "hard", 0, {
                "is": ("<chuckle> Bzzzz-galdur! Leggðu mig djúpt í hlýja moldina með dropa af regni og út skýst lítill grænn sproti. Hvað er ég?",
                       "Leggðu mig djúpt í hlýja moldina með dropa af regni og út skýst lítill grænn sproti. Hvað er ég?", ["Fræ", "Smásteinn", "Hnappur"]),
                "en": ("<chuckle> Buzz-sprout! Tuck me snugly into warm damp garden soil with rain—and out pops a tiny green leaf! What am I?",
                       "Tuck me snugly into warm damp garden soil with rain—and out pops a tiny green leaf! What am I?", ["A Seed", "A Pebble", "A Button"]),
                "da": ("<chuckle> Bzzzz-spire! Put mig dybt i lun havejord med et skvæt regn, så titter et lille grønt skud frem! Hvad er jeg?",
                       "Put mig dybt i lun havejord med et skvæt regn, så titter et lille grønt skud frem! Hvad er jeg?", ["Et frø", "En lille sten", "En knap"])
            }),
            ("h5", "hard", 0, {
                "is": ("<laugh> Bzzzz-konungur! Ég ber stóra broddótta græna kórónu ofan á gylltum skráp sem geymir safaríka sætu. Hvað er ég?",
                       "Ég ber stóra broddótta græna kórónu ofan á gylltum skráp sem geymir safaríka sætu. Hvað er ég?", ["Ananas", "Kartafla", "Rófa"]),
                "en": ("<laugh> Royal buzz! I wear a spiky leafy green crown atop bumpy golden armor guarding juicy sweetness! What am I?",
                       "I wear a spiky leafy green crown atop bumpy golden armor guarding juicy sweetness! What am I?", ["A Pineapple", "A Potato", "A Turnip"]),
                "da": ("<laugh> Konge-bzzzz! Jeg bærer en pigget grøn kongekrone oven på gylden rustning fuld af saftig sødme! Hvad er jeg?",
                       "Jeg bærer en pigget grøn kongekrone oven på gylden rustning fuld af saftig sødme! Hvad er jeg?", ["En ananas", "En kartoffel", "En roe"])
            })
        ]
    },
    3: {
        "cricket": [
            ("r7", "easy", 0, {
                "is": ("<giggle> Krí-glans! Mjúku hárin mín og freyðandi myntukremið bursta glansandi hvítt bros á hverju kvöldi. Hvað er ég?",
                       "Mjúku hárin mín og freyðandi myntukremið bursta glansandi hvítt bros á hverju kvöldi. Hvað er ég?", ["Tannbursti", "Gaffall", "Skeið"]),
                "en": ("<giggle> Minty chirp! My soft tiny bristles swirl foamy paste every morning to keep your smile sparkling! What am I?",
                       "My soft tiny bristles swirl foamy paste every morning to keep your smile sparkling! What am I?", ["A Toothbrush", "A Fork", "A Spoon"]),
                "da": ("<giggle> Frisk krik! Mine bløde børster hvirvler skummende myntepasta rundt så dit smil skinner hvidt! Hvad er jeg?",
                       "Mine bløde børster hvirvler skummende myntepasta rundt så dit smil skinner hvidt! Hvad er jeg?", ["En tandbørste", "En gaffel", "En ske"])
            }),
            ("m5", "medium", 0, {
                "is": ("<laugh> Svíf-krí! Gríptu í spottann minn! Full af lofti dansa ég glöð í loftinu en skrepp saman ef mér er sleppt. Hvað er ég?",
                       "Gríptu í spottann minn! Full af lofti dansa ég glöð í loftinu en skrepp saman ef mér er sleppt. Hvað er ég?", ["Blaðra", "Múrsteinn", "Bók"]),
                "en": ("<laugh> Floaty chirp! Grab my string! Full of warm air I bob happily above—or zoom wildly if untied! What am I?",
                       "Grab my string! Full of warm air I bob happily above—or zoom wildly if untied! What am I?", ["A Balloon", "A Brick", "A Book"]),
                "da": ("<laugh> Svæve-krik! Grib min snor! Fuld af luft svæver jeg glad i vejret — og fiser af sted hvis du giver slip! Hvad er jeg?",
                       "Grib min snor! Fuld af luft svæver jeg glad i vejret — og fiser af sted hvis du giver slip! Hvad er jeg?", ["En ballon", "En mursten", "En bog"])
            }),
            ("h6", "hard", 0, {
                "is": ("<giggle> Moldarkrí! Ég hef mörg augu neðanjarðar í garðbeðinu en get samt aldrei nokkru sinni blikkað. Hvað er ég?",
                       "Ég hef mörg augu neðanjarðar í garðbeðinu en get samt aldrei nokkru sinni blikkað. Hvað er ég?", ["Kartafla", "Gulrót", "Laukur"]),
                "en": ("<giggle> Earthy chirp! I grow many little eyes underground in sunny garden soil, yet I can never blink! What am I?",
                       "I grow many little eyes underground in sunny garden soil, yet I can never blink! What am I?", ["A Potato", "A Carrot", "An Onion"]),
                "da": ("<giggle> Jord-krik! Jeg har mange små øjne under jorden i køkkenhaven, men jeg kan aldrig blinke med dem! Hvad er jeg?",
                       "Jeg har mange små øjne under jorden i køkkenhaven, men jeg kan aldrig blinke med dem! Hvad er jeg?", ["En kartoffel", "En gulerod", "Et løg"])
            })
        ],
        "frog": [
            ("r7", "easy", 0, {
                "is": ("<laugh> Skvett-kvakk! Renndu mér upp í dembunni svo hver einasti regndropi renni beint af öxlunum. Hvað er ég?",
                       "Renndu mér upp í dembunni svo hver einasti regndropi renni beint af öxlunum. Hvað er ég?", ["Regnjakki", "Sundskýla", "Teppi"]),
                "en": ("<laugh> Splash-ribbit! Zip me up when stormy skies pour so glistening raindrops slide right off your shoulders! What am I?",
                       "Zip me up when stormy skies pour so glistening raindrops slide right off your shoulders! What am I?", ["A Raincoat", "Swim Trunks", "A Blanket"]),
                "da": ("<laugh> Plask-kvæk! Lyn mig helt op i regnvejr, så alle regndråberne preller lige af dine skuldre! Hvad er jeg?",
                       "Lyn mig helt op i regnvejr, så alle regndråberne preller lige af dine skuldre! Hvad er jeg?", ["En regnjakke", "Et par badebukser", "Et tæppe"])
            }),
            ("m5", "medium", 0, {
                "is": ("<chuckle> Djúp-kvakk! Ég sökkvi þungt niður á kyrrlátan hafsbotn til að halda bátum öruggum á einum stað. Hvað er ég?",
                       "Ég sökkvi þungt niður á kyrrlátan hafsbotn til að halda bátum öruggum á einum stað. Hvað er ég?", ["Akkeri", "Flugdreki", "Fjöður"]),
                "en": ("<chuckle> Plop! I plunge down deep to rest upon the quiet sea floor holding big boats safely steady! What am I?",
                       "I plunge down deep to rest upon the quiet sea floor holding big boats safely steady! What am I?", ["An Anchor", "A Kite", "A Feather"]),
                "da": ("<chuckle> Plop! Jeg synker ned på den stille havbund for at holde både trygt og sikkert på ét sted! Hvad er jeg?",
                       "Jeg synker ned på den stille havbund for at holde både trygt og sikkert på ét sted! Hvad er jeg?", ["Et anker", "En drage", "En fjer"])
            }),
            ("h6", "hard", 0, {
                "is": ("<giggle> Morgundögg! Ég glitra eins og örlítill demantur á morgungrasi en hverf þegar sólin yljar stráin. Hvað er ég?",
                       "Ég glitra eins og örlítill demantur á morgungrasi en hverf þegar sólin yljar stráin. Hvað er ég?", ["Dögg", "Akarn", "Mosi"]),
                "en": ("<giggle> Shimmer-ribbit! I sparkle like a tiny morning diamond on blades of grass, then vanish in warm sunshine! What am I?",
                       "I sparkle like a tiny morning diamond on blades of grass, then vanish in warm sunshine! What am I?", ["A Dewdrop", "An Acorn", "Moss"]),
                "da": ("<giggle> Morgendug! Jeg glimter som en lille bitte diamant på morgenvådt græs og forsvinder når solen varmer! Hvad er jeg?",
                       "Jeg glimter som en lille bitte diamant på morgenvådt græs og forsvinder når solen varmer! Hvad er jeg?", ["En dugdråbe", "Et agern", "Mos"])
            })
        ],
        "chime": [
            ("r7", "easy", 0, {
                "is": ("<laugh> Svif-kling! Ýttu mér hátt upp í skýin og finndu vindinn þjóta fram hjá strigaskónum þínum. Hvað er ég?",
                       "Ýttu mér hátt upp í skýin og finndu vindinn þjóta fram hjá strigaskónum þínum. Hvað er ég?", ["Róla", "Sófi", "Rúm"]),
                "en": ("<laugh> Swoosh-ting! Pump your legs higher toward the clouds and feel fresh breezes zoom past your sneakers! What am I?",
                       "Pump your legs higher toward the clouds and feel fresh breezes zoom past your sneakers! What am I?", ["A Swing", "A Sofa", "A Bed"]),
                "da": ("<laugh> Sus-kling! Sving benene højt op mod skyerne og mærk vinden bruse blidt forbi dine sko! Hvad er jeg?",
                       "Sving benene højt op mod skyerne og mærk vinden bruse blidt forbi dine sko! Hvad er jeg?", ["En gynge", "En sofa", "En seng"])
            }),
            ("m5", "medium", 0, {
                "is": ("<gasp> Himna-kling! Hlýr eldur fyllir stóra litríka belg minn svo ég lyfti körfum blíðlega yfir græna hóla. Hvað er ég?",
                       "Hlýr eldur fyllir stóra litríka belg minn svo ég lyfti körfum blíðlega yfir græna hóla. Hvað er ég?", ["Loftbelgur", "Akkeri", "Vagn"]),
                "en": ("<gasp> Wonder chime! Gentle warm air fills my giant colorful silk dome so I lift baskets smoothly over green hills! What am I?",
                       "Gentle warm air fills my giant colorful silk dome so I lift baskets smoothly over green hills! What am I?", ["A Hot Air Balloon", "An Anchor", "A Wagon"]),
                "da": ("<gasp> Himmel-kling! Varm luft fylder min store farvede kuppel så jeg svæver stille hen over grønne bakker! Hvad er jeg?",
                       "Varm luft fylder min store farvede kuppel så jeg svæver stille hen over grønne bakker! Hvad er jeg?", ["En varmluftballon", "Et anker", "En vogn"])
            }),
            ("h6", "hard", 0, {
                "is": ("<chuckle> Huld-kling! Ég vef trén og túnin í hljóðlátt mjúkt hvítt teppi sem leysist upp þegar sólin hlær. Hvað er ég?",
                       "Ég vef trén og túnin í hljóðlátt mjúkt hvítt teppi sem leysist upp þegar sólin hlær. Hvað er ég?", ["Þoka", "Rigning", "Frost"]),
                "en": ("<chuckle> Whispery fog! I wrap sleepy trees and hills in a cozy soft white cloud-blanket that clears by noon! What am I?",
                       "I wrap sleepy trees and hills in a cozy soft white cloud-blanket that clears by noon! What am I?", ["Fog", "Rain", "Frost"]),
                "da": ("<chuckle> Hviske-kling! Jeg svøber træer og bakker ind i et lydløst hvidt skytæppe der letter op ad dagen! Hvad er jeg?",
                       "Jeg svøber træer og bakker ind i et lydløst hvidt skytæppe der letter op ad dagen! Hvad er jeg?", ["Tåge", "Regn", "Frost"])
            })
        ],
        "owl": [
            ("r7", "easy", 0, {
                "is": ("<chuckle> Ú-hú-knús! Ég á hnappaugu og saumað nef, alltaf tilbúinn í stórt háttatíma-faðmlag. Hver er ég?",
                       "Ég á hnappaugu og saumað nef, alltaf tilbúinn í stórt háttatíma-faðmlag. Hver er ég?", ["Bangsi", "Reiðhjól", "Lykill"]),
                "en": ("<chuckle> Hoot-hug! I wear shiny button eyes and a stitched smile, ready every night for cozy bedtime cuddles! What am I?",
                       "I wear shiny button eyes and a stitched smile, ready every night for cozy bedtime cuddles! What am I?", ["A Teddy Bear", "A Bicycle", "A Key"]),
                "da": ("<chuckle> U-hu kram! Jeg har knapøjne og en lille syet snude, altid klar til et blødt godnatkram! Hvad er jeg?",
                       "Jeg har knapøjne og en lille syet snude, altid klar til et blødt godnatkram! Hvad er jeg?", ["En bamse", "En cykel", "En nøgle"])
            }),
            ("m5", "medium", 0, {
                "is": ("<giggle> Ú-hú-glóð! Glóandi neistar dansa upp í nóttina á meðan vinir rista sykurpúða við hlýja birtuna mína. Hvað er ég?",
                       "Glóandi neistar dansa upp í nóttina á meðan vinir rista sykurpúða við hlýja birtuna mína. Hvað er ég?", ["Varðeldur", "Ísskápur", "Snjókall"]),
                "en": ("<giggle> Crackle-hoot! Orange sparks dance starry upward while happy campers roast sweet marshmallows around my glow! What am I?",
                       "Orange sparks dance starry upward while happy campers roast sweet marshmallows around my glow! What am I?", ["A Campfire", "A Fridge", "A Snowman"]),
                "da": ("<giggle> Knitre-u-hu! Gyldne gnister danser op i natten mens venner rister skumfiduser ved min varme glød! Hvad er jeg?",
                       "Gyldne gnister danser op i natten mens venner rister skumfiduser ved min varme glød! Hvad er jeg?", ["Et lejrbål", "Et køleskab", "En snemand"])
            }),
            ("h6", "hard", 0, {
                "is": ("<gasp> Ú-hú-galdur! Ég er svo viðkvæm að ef þú hvíslaðir bara nafninu mínu upphátt brotna ég samstundis! Hvað er ég?",
                       "Ég er svo viðkvæm að ef þú hvíslaðir bara nafninu mínu upphátt brotna ég samstundis! Hvað er ég?", ["Þögn", "Epli", "Bjalla"]),
                "en": ("<gasp> Shhh-hoot! Wise riddle! I am so delicate that merely speaking my name aloud breaks me right away! What am I?",
                       "I am so delicate that merely speaking my name aloud breaks me right away! What am I?", ["Silence", "An Apple", "A Bell"]),
                "da": ("<gasp> Shhh-u-hu! Klog gåde! Jeg er så skrøbelig at bare det at sige mit navn højt straks ødelægger mig! Hvad er jeg?",
                       "Jeg er så skrøbelig at bare det at sige mit navn højt straks ødelægger mig! Hvad er jeg?", ["Stilhed", "Et æble", "En klokke"])
            })
        ],
        "puffin": [
            ("r7", "easy", 0, {
                "is": ("<laugh> Blúbb-kík! Settu glæru gleraugun mín yfir augun til að sjá litskrúðuga steina á botninum án þess að klæja. Hvað er ég?",
                       "Settu glæru gleraugun mín yfir augun til að sjá litskrúðuga steina á botninum án þess að klæja. Hvað er ég?", ["Sundgleraugu", "Vettlingar", "Kóróna"]),
                "en": ("<laugh> Dive-ahoy! Strap me gently over your eyes to spot shiny pebbles underwater crystal clear! What am I?",
                       "Strap me gently over your eyes to spot shiny pebbles underwater crystal clear! What am I?", ["Swim Goggles", "Mittens", "A Crown"]),
                "da": ("<laugh> Dyk-ohøj! Spænd mig blidt over øjnene så du kan se skinnende småsten under vandet helt klart! Hvad er jeg?",
                       "Spænd mig blidt over øjnene så du kan se skinnende småsten under vandet helt klart! Hvad er jeg?", ["Et par svømmebriller", "Vanter", "En krone"])
            }),
            ("m5", "medium", 0, {
                "is": ("<giggle> Útsýniskvak! Bláar hafsöldur faðma alla fjóra kanta á græna klettaheimilinu mínu úti í miðju hafi. Hvað er ég?",
                       "Bláar hafsöldur faðma alla fjóra kanta á græna klettaheimilinu mínu úti í miðju hafi. Hvað er ég?", ["Eyja", "Á", "Fjall"]),
                "en": ("<giggle> Puffin view! Ocean waves hug every single sandy shore around my grassy home right in the sea! What am I?",
                       "Ocean waves hug every single sandy shore around my grassy home right in the sea! What am I?", ["An Island", "A River", "A Mountain"]),
                "da": ("<giggle> Lunde-udsyn! Havets blå bølger krammer hver eneste kant af mit grønne hjem midt ude i havet! Hvad er jeg?",
                       "Havets blå bølger krammer hver eneste kant af mit grønne hjem midt ude i havet! Hvad er jeg?", ["En ø", "En flod", "Et bjerg"])
            }),
            ("h6", "hard", 0, {
                "is": ("<gasp> Sjávardulúð! Þú sérð mig ekki uppleyst í tærum hafsbárum, en ég glitra hvítt þegar sjávarpollur þornar. Hvað er ég?",
                       "Þú sérð mig ekki uppleyst í tærum hafsbárum, en ég glitra hvítt þegar sjávarpollur þornar. Hvað er ég?", ["Salt", "Leir", "Mosi"]),
                "en": ("<gasp> Ahoy-magic! You cannot spot me hidden inside cold ocean waves, yet I sparkle crisp white when tidepools dry! What am I?",
                       "You cannot spot me hidden inside cold ocean waves, yet I sparkle crisp white when tidepools dry! What am I?", ["Salt", "Mud", "Moss"]),
                "da": ("<gasp> Ohøj-trylleri! Du ser mig ikke skjult i de klare bølger, men jeg glimter kridhvidt når en vandpyt ved stranden tørrer! Hvad er jeg?",
                       "Du ser mig ikke skjult i de klare bølger, men jeg glimter kridhvidt når en vandpyt ved stranden tørrer! Hvad er jeg?", ["Salt", "Mudder", "Mos"])
            })
        ],
        "fox": [
            ("r7", "easy", 0, {
                "is": ("<gasp> Rannsóknar-refur! Gægstu í gegnum kúpta glerið mitt og agnarsmáar bjöllur líta út eins og risastór skrímsli! Hvað er ég?",
                       "Gægstu í gegnum kúpta glerið mitt og agnarsmáar bjöllur líta út eins og risastór skrímsli! Hvað er ég?", ["Stækkunargler", "Spegill", "Diskur"]),
                "en": ("<gasp> Clue-fox! Peek through my curved clear window and tiny meadow beetles look big as friendly dinosaurs! What am I?",
                       "Peek through my curved clear window and tiny meadow beetles look big as friendly dinosaurs! What am I?", ["A Magnifying Glass", "A Mirror", "A Plate"]),
                "da": ("<gasp> Spion-ræv! Kig gennem mit buede klare glas, så ser små biller lige så store ud som venlige dinosaurer! Hvad er jeg?",
                       "Kig gennem mit buede klare glas, så ser små biller lige så store ud som venlige dinosaurer! Hvad er jeg?", ["Et forstørrelsesglas", "Et spejl", "En tallerken"])
            }),
            ("m5", "medium", 0, {
                "is": ("<giggle> Skógargjöf! Inni í pínu-litla viðarbollanum mínum leynist loforð um risavaxið þúsund ára eikartré. Hvað er ég?",
                       "Inni í pínu-litla viðarbollanum mínum leynist loforð um risavaxið þúsund ára eikartré. Hvað er ég?", ["Akarn", "Epli", "Baun"]),
                "en": ("<giggle> Woodland secret! Tucked inside my cute little wooden hat sleeps the promise of a giant towering oak tree! What am I?",
                       "Tucked inside my cute little wooden hat sleeps the promise of a giant towering oak tree! What am I?", ["An Acorn", "An Apple", "A Pea"]),
                "da": ("<giggle> Skovhemmelighed! Inde i min lille søde træhat gemmer sig et helt stort og stærkt egetræ! Hvad er jeg?",
                       "Inde i min lille søde træhat gemmer sig et helt stort og stærkt egetræ! Hvad er jeg?", ["Et agern", "Et æble", "En ært"])
            }),
            ("h6", "hard", 0, {
                "is": ("<laugh> Refapróf! Þetta tilheyrir bara þér einum — samt nota allir vinir þínir það miklu oftar en þú sjálfur! Hvað er ég?",
                       "Þetta tilheyrir bara þér einum — samt nota allir vinir þínir það miklu oftar en þú sjálfur! Hvað er ég?", ["Nafnið þitt", "Húfan þín", "Hjólið þitt"]),
                "en": ("<laugh> Foxy classic! I belong completely to you, yet every single friend uses me way more often than you do! What am I?",
                       "I belong completely to you, yet every single friend uses me way more often than you do! What am I?", ["Your Name", "Your Hat", "Your Bike"]),
                "da": ("<laugh> Ræve-klassiker! Jeg tilhører helt dig alene, men alle dine venner bruger mig meget oftere end du selv gør! Hvad er jeg?",
                       "Jeg tilhører helt dig alene, men alle dine venner bruger mig meget oftere end du selv gør! Hvad er jeg?", ["Dit navn", "Din hue", "Din cykel"])
            })
        ],
        "bee": [
            ("r7", "easy", 0, {
                "is": ("<laugh> Bzzzz-nammi! Undir röndótta græna skálminu mínu leynist bleikur safaríkur ávöxtur fullur af svörtum fræjum. Hvað er ég?",
                       "Undir röndótta græna skálminu mínu leynist bleikur safaríkur ávöxtur fullur af svörtum fræjum. Hvað er ég?", ["Vatnsmelóna", "Egg", "Brauð"]),
                "en": ("<laugh> Sweet-buzz! Beneath my striped green summer jacket hides juicy rosy fruit dotted with black seeds! What am I?",
                       "Beneath my striped green summer jacket hides juicy rosy fruit dotted with black seeds! What am I?", ["A Watermelon", "An Egg", "Bread"]),
                "da": ("<laugh> Søde bzzzz! Inde bag min grønstribede skal gemmer sig saftig rød frugt fyldt med små sorte kerner! Hvad er jeg?",
                       "Inde bag min grønstribede skal gemmer sig saftig rød frugt fyldt med små sorte kerner! Hvad er jeg?", ["En vandmelon", "Et æg", "Brød"])
            }),
            ("m5", "medium", 0, {
                "is": ("<giggle> Popp-bzzzz! Brjóttu grænu úlpuna mína í sundur og sjáðu bústnar grænar kúlur raðast snyrtilega í röð. Hvað er ég?",
                       "Brjóttu grænu úlpuna mína í sundur og sjáðu bústnar grænar kúlur raðast snyrtilega í röð. Hvað er ég?", ["Baunabelgur", "Gulrót", "Tómatur"]),
                "en": ("<giggle> Pop-buzz! Snap open my cozy green pod-jacket and spot plump bright green marbles lined neatly in a row! What am I?",
                       "Snap open my cozy green pod-jacket and spot plump bright green marbles lined neatly in a row! What am I?", ["A Pea Pod", "A Carrot", "A Tomato"]),
                "da": ("<giggle> Knæk-bzzzz! Åbn min grønne jakke og find små runde grønne kugler stillet pænt op på rad og række! Hvad er jeg?",
                       "Åbn min grønne jakke og find små runde grønne kugler stillet pænt op på rad og række! Hvad er jeg?", ["En ærtebælg", "En gulerod", "En tomat"])
            }),
            ("h6", "hard", 0, {
                "is": ("<gasp> Rista-bzzzz! Hristu loðnu brúnu kúluna mína eins og hristu til að heyra svalar mjólkuroldur skvettast inni! Hvað er ég?",
                       "Hristu loðnu brúnu kúluna mína eins og hristu til að heyra svalar mjólkuroldur skvettast inni! Hvað er ég?", ["Kókoshneta", "Epli", "Laukur"]),
                "en": ("<gasp> Shake-buzz! Jiggle my fuzzy brown shell like a maraca to hear cool sweet milky waves splash inside! What am I?",
                       "Jiggle my fuzzy brown shell like a maraca to hear cool sweet milky waves splash inside! What am I?", ["A Coconut", "An Apple", "An Onion"]),
                "da": ("<gasp> Ryst-bzzzz! Ryst min lodne brune skal som en rasle for at høre kølige mælkebølger skvulpe indeni! Hvad er jeg?",
                       "Ryst min lodne brune skal som en rasle for at høre kølige mælkebølger skvulpe indeni! Hvad er jeg?", ["En kokosnød", "Et æble", "Et løg"])
            })
        ]
    }
}

LANGS = ("is", "en", "da")
CREATURE_ORDER = ("cricket", "frog", "chime", "owl", "puffin", "fox", "bee")


class QuotaExhaustedError(RuntimeError):
    pass


def load_json(path, default):
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    return default


def save_json_atomic(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def generate_wave_master_wav(lang, cid, wave_num, spec, lines_list):
    os.makedirs(MASTERS_DIR, exist_ok=True)
    master_wav = os.path.join(MASTERS_DIR, f"{lang}_{cid}_riddlewave{wave_num}_master.wav")
    if os.path.exists(master_wav) and os.path.getsize(master_wav) > 15000:
        print(f"[Wave {wave_num}][Master] Reusing {master_wav} ({os.path.getsize(master_wav) / 1024:.1f} KB)", flush=True)
        return master_wav, "cached"

    combined_text = " <long pause> <long pause> <long pause> ".join(text for _, text in lines_list)
    api_key = os.environ["GEMINI_API_KEY"]
    url = "https://generativelanguage.googleapis.com/v1beta/interactions"

    models = [m for m in ("gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts") if m not in EXHAUSTED_MODELS]
    if not models:
        raise QuotaExhaustedError("Daily quota exhausted on all Gemini 3.8 TTS models.")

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
                print(f"[Wave {wave_num}][Gemini TTS] Generating {lang}/{cid} ({spec['voice']}, {len(combined_text)} chars) via {model_name}...", flush=True)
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
                    if "perday" in low or "per day" in low or "daily" in low or "limit: 0" in low or "quota" in low and attempt >= 1:
                        print(f"[Wave {wave_num}][Gemini TTS] Daily/hard cap reached on {model_name}; switching model...", flush=True)
                        EXHAUSTED_MODELS.add(model_name)
                        break
                    wait = 16 * (attempt + 1)
                    print(f"[Wave {wave_num}][Gemini TTS] RPM 429 on {model_name}, sleeping {wait}s...", flush=True)
                    time.sleep(wait)
                    continue
                if e.code in (500, 502, 503, 504) and attempt < 2:
                    time.sleep(10 * (attempt + 1))
                    continue
                raise RuntimeError(f"HTTP {e.code} on {model_name}: {body[:240]}")
        if data is not None:
            break

    if data is None:
        raise QuotaExhaustedError(f"Quota exhausted generating {lang}/{cid} wave {wave_num}")

    audio_b64 = None
    for step in data.get("steps", []):
        if step.get("type") == "model_output":
            for part in step.get("content", []):
                if part.get("type") == "audio" and part.get("data"):
                    audio_b64 = part["data"]
    if not audio_b64:
        raise RuntimeError(f"No audio returned for {lang}/{cid} wave {wave_num}")

    with open(master_wav, "wb") as f:
        f.write(base64.b64decode(audio_b64))
    print(f"[Wave {wave_num}][Master] Saved {master_wav} ({os.path.getsize(master_wav) / 1024:.1f} KB, model={used_model})", flush=True)
    time.sleep(7.0)
    return master_wav, used_model


def main():
    if "GEMINI_API_KEY" not in os.environ or not os.environ["GEMINI_API_KEY"].strip():
        print("ERROR: GEMINI_API_KEY not found in environment.", file=sys.stderr)
        sys.exit(1)

    bundle = load_json(BUNDLE_PATH, {"sfx": {}, "tts": {}})
    manifest = load_json(MANIFEST_PATH, {"completed": [], "riddles": {}})
    completed_set = set(tuple(x) for x in manifest.get("completed", []))

    new_clips_added = 0
    waves_done = []

    try:
        for wave_num in sorted(WAVES.keys()):
            for cid in CREATURE_ORDER:
                riddle_specs = WAVES[wave_num][cid]
                expected_keys = [
                    f"{lang}|{cid}|{r_key}"
                    for (r_key, _, _, _) in riddle_specs
                    for lang in LANGS
                ]
                if (wave_num, cid) in completed_set and all(bundle["tts"].get(k) for k in expected_keys):
                    print(f"[Wave {wave_num}] Skipping {cid} (already complete in bundle + manifest)", flush=True)
                    waves_done.append((wave_num, cid))
                    continue

                spec = STYLES[cid]
                temp_clips = {}
                all_langs_ok = True
                for lang in LANGS:
                    line_specs = [(r_key, lang_map[lang][0]) for (r_key, _, _, lang_map) in riddle_specs]
                    master_wav, _ = generate_wave_master_wav(lang, cid, wave_num, spec, line_specs)
                    sliced = slice_master_to_clips(lang, cid, master_wav, line_specs)
                    if len(sliced) != len(line_specs) or any(not v for v in sliced.values()):
                        print(f"[Wave {wave_num}][WARN] Incomplete slice for {lang}/{cid}: got {len(sliced)}/{len(line_specs)}", flush=True)
                        all_langs_ok = False
                        break
                    temp_clips.update(sliced)

                if all_langs_ok:
                    bundle["tts"].update(temp_clips)
                    new_clips_added += len(temp_clips)
                    if (wave_num, cid) not in completed_set:
                        completed_set.add((wave_num, cid))
                        manifest["completed"].append([wave_num, cid])
                    c_manifest = manifest["riddles"].setdefault(cid, [])
                    existing_rkeys = {entry["key"] for entry in c_manifest}
                    for (r_key, diff, correct_idx, lang_map) in riddle_specs:
                        if r_key in existing_rkeys:
                            continue
                        c_manifest.append({
                            "key": r_key,
                            "diff": diff,
                            "correct": correct_idx,
                            "langs": {
                                lang: {
                                    "q": lang_map[lang][1],
                                    "choices": lang_map[lang][2]
                                }
                                for lang in LANGS
                            }
                        })
                    save_json_atomic(BUNDLE_PATH, bundle)
                    save_json_atomic(MANIFEST_PATH, manifest)
                    waves_done.append((wave_num, cid))
                    print(f"[Wave {wave_num}] Committed {cid} (+{len(temp_clips)} clips; total TTS={len(bundle['tts'])})", flush=True)

    except QuotaExhaustedError as qe:
        print(f"[Quota Stop] {qe}", flush=True)

    print("=== EXPANSION SUMMARY ===")
    print(f"Completed sets ({len(manifest['completed'])}):", manifest["completed"])
    print(f"New clips added this run: {new_clips_added} | Total TTS in bundle: {len(bundle['tts'])}")


if __name__ == "__main__":
    main()
