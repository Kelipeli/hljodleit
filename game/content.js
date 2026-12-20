/**
 * @module game/content
 * Creature catalog, movement challenges, hints, and OSM preset definitions.
 */
(function (root) {
  'use strict';

      const CREATURES = [
        {
          id: 'cricket',
          icon: '🦗',
          color: '#4ade80',
          intervalMs: 2200,
          names: { is: 'Fliss-engispretta', en: 'Giggle Cricket', da: 'Fnise-græshoppe' },
          riddles: {
            is: {
              easy: [
                { key: 'r0', q: 'Ég er gul á himninum, hlý og björt á daginn, en fel mig á nóttunni. Hvað er ég?', choices: ['Sólin', 'Snjókall', 'Regnhlíf'], correct: 0 },
                { key: 'r1', q: 'Ég dett niður úr skýjunum og geri grasið blautt og grænt. Hvað er ég?', choices: ['Sandur', 'Rigning', 'Koddi'], correct: 1 },
                { key: 'r2', q: 'Ég er kringlóttur og hoppa hátt þegar þú kastar mér í leik. Hvað er ég?', choices: ['Bolti', 'Skór', 'Epli'], correct: 0 },
                { key: 'r3', q: "Ég spinn fína silfurvefi á milli greina og tel átta fætur. Hver er ég?", choices: ["Fiskur", "Könguló", "Fugl"], correct: 1 },
                { key: 'r4', q: "Ég vex appelsínugul undir moldinni með grænan topp og kanínur elska að narta í mig. Hvað er ég?", choices: ["Epli", "Brauð", "Gulrót"], correct: 2 },
                { key: 'r5', q: "Ég er agnarlítil, skærrauð með svörtum doppum og skríð gætilega eftir grænum laufum. Hver er ég?", choices: ["Maríubjalla", "Mús", "Önd"], correct: 0 },
                { key: 'r6', q: "Ég á tvö snúningshjól, hringjandi bjöllu á stýrinu og pedala fyrir fætur þína. Hvað er ég?", choices: ["Lest", "Reiðhjól", "Kajakk"], correct: 1 },
                { key: 'r7', q: "Mjúku hárin mín og freyðandi myntukremið bursta glansandi hvítt bros á hverju kvöldi. Hvað er ég?", choices: ["Tannbursti", "Gaffall", "Skeið"], correct: 0 },
                { key: 'r8', q: "Stígðu upp á mig og hoppaðu hátt upp í loftið — gormarnir mínir skjóta þér upp aftur og aftur! Hvað er ég?", choices: ["Stóll", "Trampólín", "Teppi"], correct: 1 },
                { key: 'r9', q: "Settu annan fótinn á brettið mitt, spyrntu með hinum og renndu hratt eftir gangstéttinni! Hvað er ég?", choices: ["Sófi", "Hlaupahjól", "Skápur"], correct: 1 }
              ],
              medium: [
                { key: 'm0', q: 'Ég hef hendur en get ekki klappað, og ég segi þér hvað tímanum líður. Hvað er ég?', choices: ['Klukka', 'Tré', 'Skór'], correct: 0 },
                { key: 'r1', q: 'Ég dett niður úr skýjunum og geri grasið blautt og grænt. Hvað er ég?', choices: ['Sandur', 'Rigning', 'Koddi'], correct: 1 },
                { key: 'r2', q: 'Ég er kringlóttur og hoppa hátt þegar þú kastar mér í leik. Hvað er ég?', choices: ['Bolti', 'Skór', 'Epli'], correct: 0 },
                { key: 'm1', q: "Ég opnast eins og þak þegar rigningin dettur en sef samanbrotið þegar sólin skín. Hvað er ég?", choices: ["Flugdreki", "Hattur", "Regnhlíf"], correct: 2 },
                { key: 'm2', q: "Ég á einn þumal og fjóra fingur til að halda hita á þér, þótt ég sé ekki með neitt hjarta. Hvað er ég?", choices: ["Hanski", "Húfa", "Trefill"], correct: 0 },
                { key: 'm3', q: "Ég minnka og bráðna því lengur sem ég stend og lýsi upp dimmt herbergi með hlýjum loga. Hvað er ég?", choices: ["Tré", "Kerti", "Vasaljós"], correct: 1 },
                { key: 'm4', q: "Ég ber krullaða litla kotið mitt beint á bakinu hvert sem ég skríð hægt og rólega. Hver er ég?", choices: ["Ormur", "Maur", "Snigill"], correct: 2 },
                { key: 'm5', q: "Gríptu í spottann minn! Full af lofti dansa ég glöð í loftinu en skrepp saman ef mér er sleppt. Hvað er ég?", choices: ["Bók", "Múrsteinn", "Blaðra"], correct: 2 },
                { key: 'm6', q: "Ég passa í vasann þinn, og þegar þú blæst og andar inn í gegnum litlu götin mín hljómar fjörug tónlist! Hvað er ég?", choices: ["Kambur", "Munnharpa", "Lykill"], correct: 1 },
                { key: 'm7', q: "Bittu endana mína á milli tveggja trjáa, leggstu í mig og vaggaðu rólega í sumarblænum! Hvað er ég?", choices: ["Stigi", "Hengirúm", "Skúffa"], correct: 1 }
              ],
              hard: [
                { key: 'h0', q: 'Því meira sem ég þurrka, því blautari verð ég. Hvað er ég?', choices: ['Sólin', 'Handklæði', 'Vindur'], correct: 1 },
                { key: 'h1', q: 'Ég á fjóra fætur en get ekki gengið, og þú situr á mér. Hvað er ég?', choices: ['Stóll', 'Hundur', 'Fjall'], correct: 0 },
                { key: 'm0', q: 'Ég hef hendur en get ekki klappað, og ég segi þér hvað tímanum líður. Hvað er ég?', choices: ['Klukka', 'Tré', 'Skór'], correct: 0 },
                { key: 'h2', q: "Ég á eitt pínulítið silfurauga en ég get samt aldrei nokkru sinni séð neitt. Hvað er ég?", choices: ["Saumnál", "Ugla", "Kartafla"], correct: 0 },
                { key: 'h3', q: "Ég á fullt af blöðum en er samt ekki tré, og ég segi sögur án þess að tala. Hvað er ég?", choices: ["Koddi", "Bók", "Runni"], correct: 1 },
                { key: 'h4', q: "Ég skil eftir dökka línu þar sem ég dansa yfir blað og styttist eftir því sem ég ydda mig snjallari. Hvað er ég?", choices: ["Skeið", "Laufblað", "Blýantur"], correct: 2 },
                { key: 'h5', q: "Ef þú brosir til mín brosi ég strax á móti; ef þú veifar veifa ég til baka án eigin handa. Hvað er ég?", choices: ["Spegill", "Skuggi", "Koddi"], correct: 0 },
                { key: 'h6', q: "Ég hef mörg augu neðanjarðar í garðbeðinu en get samt aldrei nokkru sinni blikkað. Hvað er ég?", choices: ["Laukur", "Gulrót", "Kartafla"], correct: 2 },
                { key: 'h7', q: "Ég á tvo hringi fyrir fingurna þína og tvö málmblöð sem bíta í pappír en verða aldrei södd! Hvað er ég?", choices: ["Hamar", "Gaffall", "Skæri"], correct: 2 },
                { key: 'h8', q: "Ég á tólf mánuði og yfir þrjú hundruð daga, en samt verð ég nýtt á hverju einasta ári! Hvað er ég?", choices: ["Dagatal", "Teppi", "Bíll"], correct: 0 }
              ]
            },
            en: {
              easy: [
                { key: 'r0', q: 'I shine bright and warm in the sky all day, and hide away at night. What am I?', choices: ['The Sun', 'A Snowman', 'An Umbrella'], correct: 0 },
                { key: 'r1', q: 'I fall from the clouds and help the grass and flowers drink. What am I?', choices: ['Sand', 'Rain', 'A Pillow'], correct: 1 },
                { key: 'r2', q: 'I am round and bounce high when you play catch with me. What am I?', choices: ['A Ball', 'A Shoe', 'An Apple'], correct: 0 },
                { key: 'r3', q: "I spin shiny silver webs between branches and have eight tiny legs. What am I?", choices: ["A Fish", "A Spider", "A Bird"], correct: 1 },
                { key: 'r4', q: "I grow bright orange underground with leafy green hair, and bunnies crunch me happily. What am I?", choices: ["An Apple", "Bread", "A Carrot"], correct: 2 },
                { key: 'r5', q: "I am tiny, bright crimson red with neat black spots, crawling gently along sunny leaves. What am I?", choices: ["A Ladybug", "A Mouse", "A Duck"], correct: 0 },
                { key: 'r6', q: "I roll fast on two spinning wheels, ring a shiny silver bell, and have pedals for your feet! What am I?", choices: ["A Train", "A Bicycle", "A Canoe"], correct: 1 },
                { key: 'r7', q: "My soft tiny bristles swirl foamy paste every morning to keep your smile sparkling! What am I?", choices: ["A Toothbrush", "A Fork", "A Spoon"], correct: 0 },
                { key: 'r8', q: "Bounce on my stretchy mat and my springs launch you high into the air again and again! What am I?", choices: ["A Chair", "A Trampoline", "A Rug"], correct: 1 },
                { key: 'r9', q: "Put one foot on my narrow deck, push off with the other, and glide smoothly down the path! What am I?", choices: ["A Sofa", "A Scooter", "A Cabinet"], correct: 1 }
              ],
              medium: [
                { key: 'm0', q: 'I have hands that cannot clap, and I tell you the time. What am I?', choices: ['A Clock', 'A Tree', 'A Shoe'], correct: 0 },
                { key: 'r1', q: 'I fall from the clouds and help the grass and flowers drink. What am I?', choices: ['Sand', 'Rain', 'A Pillow'], correct: 1 },
                { key: 'r2', q: 'I am round and bounce high when you play catch with me. What am I?', choices: ['A Ball', 'A Shoe', 'An Apple'], correct: 0 },
                { key: 'm1', q: "I pop open like a little roof when rain falls, and nap folded tight in sunshine. What am I?", choices: ["A Kite", "A Hat", "An Umbrella"], correct: 2 },
                { key: 'm2', q: "I have one thumb and four cozy fingers to keep you warm, yet I am not alive at all. What am I?", choices: ["A Glove", "A Hat", "A Scarf"], correct: 0 },
                { key: 'm3', q: "I grow shorter and shorter the longer I stand warming dark rooms with my dancing flame! What am I?", choices: ["A Tree", "A Candle", "A Flashlight"], correct: 1 },
                { key: 'm4', q: "I pack my cozy curly house right upon my own back wherever I glide slowly along! What am I?", choices: ["A Worm", "An Ant", "A Snail"], correct: 2 },
                { key: 'm5', q: "Grab my string! Full of warm air I bob happily above—or zoom wildly if untied! What am I?", choices: ["A Book", "A Brick", "A Balloon"], correct: 2 },
                { key: 'm6', q: "I fit right in your pocket, and blowing or breathing through my tiny slots plays cheerful music! What am I?", choices: ["A Comb", "A Harmonica", "A Key"], correct: 1 },
                { key: 'm7', q: "Tie my two ends between shady trees, climb aboard, and sway gently in the breeze! What am I?", choices: ["A Ladder", "A Hammock", "A Drawer"], correct: 1 }
              ],
              hard: [
                { key: 'h0', q: 'The more I dry, the wetter I get. What am I?', choices: ['The Sun', 'A Towel', 'The Wind'], correct: 1 },
                { key: 'h1', q: 'I have four legs yet cannot walk, and you sit upon me. What am I?', choices: ['A Chair', 'A Puppy', 'A Mountain'], correct: 0 },
                { key: 'm0', q: 'I have hands that cannot clap, and I tell you the time. What am I?', choices: ['A Clock', 'A Tree', 'A Shoe'], correct: 0 },
                { key: 'h2', q: "I have one tiny silver eye, yet I can never see anything at all. What am I?", choices: ["A Sewing Needle", "An Owl", "A Potato"], correct: 0 },
                { key: 'h3', q: "I have hundreds of leaves yet I am not a tree, and I tell wild stories without a voice. What am I?", choices: ["A Pillow", "A Book", "A Bush"], correct: 1 },
                { key: 'h4', q: "I leave dark winding trails dancing over paper, growing shorter the sharper I stay! What am I?", choices: ["A Spoon", "A Leaf", "A Pencil"], correct: 2 },
                { key: 'h5', q: "Smile at me and I beam right back! Wave hello and I wave too—yet I have no hands! What am I?", choices: ["A Mirror", "A Shadow", "A Pillow"], correct: 0 },
                { key: 'h6', q: "I grow many little eyes underground in sunny garden soil, yet I can never blink! What am I?", choices: ["An Onion", "A Carrot", "A Potato"], correct: 2 },
                { key: 'h7', q: "Slip your fingers in my twin loops and my two sharp blades chomp through paper without ever getting full! What am I?", choices: ["A Hammer", "A Fork", "Scissors"], correct: 2 },
                { key: 'h8', q: "I hold twelve months and more than three hundred days, yet I start brand new every winter! What am I?", choices: ["A Calendar", "A Blanket", "A Car"], correct: 0 }
              ]
            },
            da: {
              easy: [
                { key: 'r0', q: 'Jeg er gul og varm på himlen om dagen, men gemmer mig om natten. Hvad er jeg?', choices: ['Solen', 'En snemand', 'En paraply'], correct: 0 },
                { key: 'r1', q: 'Jeg falder ned fra skyerne og giver græsset og blomsterne vand. Hvad er jeg?', choices: ['Sand', 'Regn', 'En pude'], correct: 1 },
                { key: 'r2', q: 'Jeg er rund og hopper højt når du kaster mig i leg. Hvad er jeg?', choices: ['En bold', 'En sko', 'Et æble'], correct: 0 },
                { key: 'r3', q: "Jeg spinder fine sølvnet mellem grene og har otte små ben. Hvad er jeg?", choices: ["En fisk", "En edderkop", "En fugl"], correct: 1 },
                { key: 'r4', q: "Jeg vokser orange under jorden med grøn top, og kaniner elsker at gnaske i mig. Hvad er jeg?", choices: ["Et æble", "Brød", "En gulerod"], correct: 2 },
                { key: 'r5', q: "Jeg er lillebitte, knaldrød med fine sorte prikker og kravler stille hen over grønne blade. Hvad er jeg?", choices: ["En mariehøne", "En mus", "En and"], correct: 0 },
                { key: 'r6', q: "Jeg har to snurrende hjul, en lille ringeklokke på styret og pedaler til dine fødder! Hvad er jeg?", choices: ["Et tog", "En cykel", "En kano"], correct: 1 },
                { key: 'r7', q: "Mine bløde børster hvirvler skummende myntepasta rundt så dit smil skinner hvidt! Hvad er jeg?", choices: ["En tandbørste", "En gaffel", "En ske"], correct: 0 },
                { key: 'r8', q: "Hop op på min stramme dug, så sender mine fjedre dig højt op i luften igen og igen! Hvad er jeg?", choices: ["En stol", "En trampolin", "Et tæppe"], correct: 1 },
                { key: 'r9', q: "Sæt den ene fod på mit smalle bræt, skub fra med den anden og sus af sted ad stien! Hvad er jeg?", choices: ["En sofa", "Et løbehjul", "Et skab"], correct: 1 }
              ],
              medium: [
                { key: 'm0', q: 'Jeg har visere men ingen fingre, og jeg viser dig hvad klokken er. Hvad er jeg?', choices: ['Et ur', 'Et træ', 'En sko'], correct: 0 },
                { key: 'r1', q: 'Jeg falder ned fra skyerne og giver græsset og blomsterne vand. Hvad er jeg?', choices: ['Sand', 'Regn', 'En pude'], correct: 1 },
                { key: 'r2', q: 'Jeg er rund og hopper højt når du kaster mig i leg. Hvad er jeg?', choices: ['En bold', 'En sko', 'Et æble'], correct: 0 },
                { key: 'm1', q: "Jeg åbner mig som et tag i regnvejr, men sover foldet sammen når solen skinner. Hvad er jeg?", choices: ["En drage", "En hat", "En paraply"], correct: 2 },
                { key: 'm2', q: "Jeg har en tommelfinger og fire fingre til at varme dig, selvom jeg slet ikke lever. Hvad er jeg?", choices: ["En handske", "En hue", "Et halstørklæde"], correct: 0 },
                { key: 'm3', q: "Jeg bliver kortere og kortere jo længere jeg lyser et mørkt rum op med min varme flamme! Hvad er jeg?", choices: ["Et træ", "Et stearinlys", "En lommelygte"], correct: 1 },
                { key: 'm4', q: "Jeg bærer mit eget hyggelige, snoede hus lige på ryggen uanset hvor langsomt jeg glider frem! Hvad er jeg?", choices: ["En orm", "En myre", "En snegl"], correct: 2 },
                { key: 'm5', q: "Grib min snor! Fuld af luft svæver jeg glad i vejret — og fiser af sted hvis du giver slip! Hvad er jeg?", choices: ["En bog", "En mursten", "En ballon"], correct: 2 },
                { key: 'm6', q: "Jeg passer lige i din lomme, og når du puster gennem mine små huller spiller jeg glad musik! Hvad er jeg?", choices: ["En kam", "En mundharmonika", "En nøgle"], correct: 1 },
                { key: 'm7', q: "Bind mine to ender mellem to træer, læg dig op og vug blidt i sommervinden! Hvad er jeg?", choices: ["En stige", "En hængekøje", "En skuffe"], correct: 1 }
              ],
              hard: [
                { key: 'h0', q: 'Jo mere jeg tørrer, jo vådere bliver jeg. Hvad er jeg?', choices: ['Solen', 'Et håndklæde', 'Vinden'], correct: 1 },
                { key: 'h1', q: 'Jeg har fire ben men kan ikke gå, og du sidder på mig. Hvad er jeg?', choices: ['En stol', 'En hund', 'Et bjerg'], correct: 0 },
                { key: 'm0', q: 'Jeg har visere men ingen fingre, og jeg viser dig hvad klokken er. Hvad er jeg?', choices: ['Et ur', 'Et træ', 'En sko'], correct: 0 },
                { key: 'h2', q: "Jeg har ét lillebitte sølvøje, men jeg kan aldrig nogensinde se noget. Hvad er jeg?", choices: ["En synål", "En ugle", "En kartoffel"], correct: 0 },
                { key: 'h3', q: "Jeg har mange blade men er ikke et træ, og jeg fortæller eventyr uden en stemme. Hvad er jeg?", choices: ["En pude", "En bog", "En busk"], correct: 1 },
                { key: 'h4', q: "Jeg sætter mørke streger når jeg danser på papir, og bliver kortere jo spidsere jeg bliver! Hvad er jeg?", choices: ["En ske", "Et blad", "En blyant"], correct: 2 },
                { key: 'h5', q: "Smiler du til mig, smiler jeg straks igen; vinker du, vinker jeg tilbage uden selv at have hænder! Hvad er jeg?", choices: ["Et spejl", "En skygge", "En pude"], correct: 0 },
                { key: 'h6', q: "Jeg har mange små øjne under jorden i køkkenhaven, men jeg kan aldrig blinke med dem! Hvad er jeg?", choices: ["Et løg", "En gulerod", "En kartoffel"], correct: 2 },
                { key: 'h7', q: "Stik fingrene i mine to ringe, så bider mine skarpe blade gennem papir uden nogensinde at blive mætte! Hvad er jeg?", choices: ["En hammer", "En gaffel", "En saks"], correct: 2 },
                { key: 'h8', q: "Jeg har tolv måneder og over tre hundrede dage, men alligevel begynder jeg forfra hvert nytår! Hvad er jeg?", choices: ["En kalender", "Et tæppe", "En bil"], correct: 0 }
              ]
            }
          }
        },
        {
          id: 'frog',
          icon: '🐸',
          color: '#38bdf8',
          intervalMs: 2500,
          names: { is: 'Bólufroskur', en: 'Bubble Frog', da: 'Boblefrø' },
          riddles: {
            is: {
              easy: [
                { key: 'r0', q: 'Ég er grænn, elska tjarnir og hoppa hátt með sterkum fótum. Hvað er ég?', choices: ['Fiskur', 'Froskur', 'Hundur'], correct: 1 },
                { key: 'r1', q: 'Ég á enga fætur en ég syndi um allan sjóinn með uggum. Hvað er ég?', choices: ['Fiskur', 'Fugl', 'Köttur'], correct: 0 },
                { key: 'r2', q: 'Ég hef vængi úr fiðri, byggi hreiður í trjám og syng á morgnana. Hvað er ég?', choices: ['Fugl', 'Fiskur', 'Skjaldbaka'], correct: 0 },
                { key: 'r3', q: "Ég segi bra-bra á tjörninni, á appelsínugula sundfit og elska að busla í vatninu. Hver er ég?", choices: ["Broddgöltur", "Önd", "Kanína"], correct: 1 },
                { key: 'r4', q: "Klæddu þig í okkur áður en þú hoppar ofan í stóra drullupolla svo sokkarnir haldist þurrir. Hvað erum við?", choices: ["Hanskar", "Sólgleraugu", "Gúmmístígvél"], correct: 2 },
                { key: 'r5', q: "Ég er snjóhvítur fugl með tignarlegan langan háls sem svífur mjúklega um vötn. Hver er ég?", choices: ["Svanur / Álft", "Maur", "Ugla"], correct: 0 },
                { key: 'r6', q: "Þegar þú hallar stútnum mínum eins og fílsrana skvettist ljúf væta yfir þyrst blómin. Hvað er ég?", choices: ["Stóll", "Vatnskanna", "Hamar"], correct: 1 },
                { key: 'r7', q: "Renndu mér upp í dembunni svo hver einasti regndropi renni beint af öxlunum. Hvað er ég?", choices: ["Teppi", "Sundskýla", "Regnjakki"], correct: 2 },
                { key: 'r8', q: "Ég flýt glaður með þér í volga baðkarinu og tísti hátt ef þú kreistir magann minn! Hvað er ég?", choices: ["Baðönd", "Tannbursti", "Handklæði"], correct: 0 },
                { key: 'r9', q: "Ég birtist á gangstéttinni eftir rigningu og skvetti hátt þegar stígvél stökkva í mig! Hvað er ég?", choices: ["Pollur", "Klettur", "Bekkur"], correct: 0 }
              ],
              medium: [
                { key: 'm0', q: 'Ég fylgi þér alltaf í sólskini en hverf alveg í myrkri. Hvað er ég?', choices: ['Hundur', 'Skuggi', 'Ský'], correct: 1 },
                { key: 'r1', q: 'Ég á enga fætur en ég syndi um allan sjóinn með uggum. Hvað er ég?', choices: ['Fiskur', 'Fugl', 'Köttur'], correct: 0 },
                { key: 'r2', q: 'Ég hef vængi úr fiðri, byggi hreiður í trjám og syng á morgnana. Hvað er ég?', choices: ['Fugl', 'Fiskur', 'Skjaldbaka'], correct: 0 },
                { key: 'm1', q: "Ég er lítill og flatur á ströndinni og get fleytt kerlingar þvert yfir tjörnina. Hvað er ég?", choices: ["Fjöður", "Ský", "Flatur steinn"], correct: 2 },
                { key: 'm2', q: "Ég syndi rólega um tjörnina og kippi hausnum inn í harða skel ef ég fæ hroll. Hver er ég?", choices: ["Skjaldbaka", "Snákur", "Refur"], correct: 0 },
                { key: 'm3', q: "Ég teygi sterka boga yfir lækinn svo þurrir skór geti gengið áhyggjulausir yfir vatnið. Hvað er ég?", choices: ["Brú", "Stigi", "Girðing"], correct: 0 },
                { key: 'm4', q: "Fyrst sprikla ég í tjörninni með lítinn hala áður en mér vaxa stökkfætur og ég læri að kvaka. Hver er ég?", choices: ["Hvolpur", "Halakerta", "Býfluga"], correct: 1 },
                { key: 'm5', q: "Ég sökkvi þungt niður á kyrrlátan hafsbotn til að halda bátum öruggum á einum stað. Hvað er ég?", choices: ["Flugdreki", "Akkeri", "Fjöður"], correct: 1 },
                { key: 'm6', q: "Ég er eins og stór málmhvalur með sjónpípu sem kafar alveg niður á hafsbotn með fólk inni! Hvað er ég?", choices: ["Kafbátur", "Flugvél", "Lest"], correct: 0 },
                { key: 'm7', q: "Ég naga niður greinar með sterkum framtönnum og smíða þétta stíflu þvert yfir ána með flata halanum! Hver er ég?", choices: ["Hestur", "Köttur", "Bjór"], correct: 2 }
              ],
              hard: [
                { key: 'h0', q: 'Ég á rúm en sef aldrei, ég á munn en tala aldrei, og ég hleyp alltaf áfram. Hvað er ég?', choices: ['Á / Fljót', 'Stóll', 'Snjókall'], correct: 0 },
                { key: 'h1', q: 'Ég er fullur af götum en samt get ég haldið miklu vatni. Hvað er ég?', choices: ['Sigti', 'Svampur', 'Fata'], correct: 1 },
                { key: 'm0', q: 'Ég fylgi þér alltaf í sólskini en hverf alveg í myrkri. Hvað er ég?', choices: ['Hundur', 'Skuggi', 'Ský'], correct: 1 },
                { key: 'h2', q: "Ég hangi á hvolfi undir þakskegginu á veturna eins og glær kristalsgulrót úr frosti. Hvað er ég?", choices: ["Grýlukerti", "Steinn", "Laufblað"], correct: 0 },
                { key: 'h3', q: "Ég svíf um garðinn í regnbogalituðum kjól þar til popp! Ég hverf á augabragði. Hvað er ég?", choices: ["Steinn", "Sápukúla", "Ský"], correct: 1 },
                { key: 'h4', q: "Ég klingi eins og gler í köldum drykk þar til ég bráðna alveg út í vatnið. Hvað er ég?", choices: ["Glerkúla", "Ísmoli", "Mynt"], correct: 1 },
                { key: 'h5', q: "Ég steypist stanslaust fram af háum klettum með miklum nið og stoppa aldrei til að ná andanum. Hvað er ég?", choices: ["Girðing", "Ský", "Foss"], correct: 2 },
                { key: 'h6', q: "Ég glitra eins og örlítill demantur á morgungrasi en hverf þegar sólin yljar stráin. Hvað er ég?", choices: ["Dögg", "Akarn", "Mosi"], correct: 0 },
                { key: 'h7', q: "Ég krauma hljóðlega í heitri íslenskri jörðu þar til ég þeyti rjúkandi vatnssúlu hátt upp í himininn! Hvað er ég?", choices: ["Goshver", "Snjóskafl", "Skógur"], correct: 0 },
                { key: 'h8', q: "Kringlóttu grænu laufblöðin mín fljóta ofan á kyrrri tjörn og bjóða froskum sæti við ilmandi krónublöð! Hvað er ég?", choices: ["Eik", "Kaktus", "Vatnalilja"], correct: 2 }
              ]
            },
            en: {
              easy: [
                { key: 'r0', q: 'I am green, I love lily pads, and I jump super high. What am I?', choices: ['A Fish', 'A Frog', 'A Puppy'], correct: 1 },
                { key: 'r1', q: 'I have no legs, but I have shiny fins and swim in the water. What am I?', choices: ['A Fish', 'A Bird', 'A Cat'], correct: 0 },
                { key: 'r2', q: 'I have feathers and wings, build a cozy nest, and sing in the morning. What am I?', choices: ['A Bird', 'A Fish', 'A Turtle'], correct: 0 },
                { key: 'r3', q: "I say quack-quack, paddle with orange webbed feet, and love splashing in puddles. What am I?", choices: ["A Hedgehog", "A Duck", "A Bunny"], correct: 1 },
                { key: 'r4', q: "Pull us on before jumping into muddy puddles so your cozy socks stay dry. What are we?", choices: ["Mittens", "Sunglasses", "Rain Boots"], correct: 2 },
                { key: 'r5', q: "I am a snowy-white water bird with a graceful curved neck gliding smoothly across lakes. What am I?", choices: ["A Swan", "An Ant", "An Owl"], correct: 0 },
                { key: 'r6', q: "Tip my long spout like an elephant trunk to sprinkle cool droplets on thirsty flowers! What am I?", choices: ["A Chair", "A Watering Can", "A Hammer"], correct: 1 },
                { key: 'r7', q: "Zip me up when stormy skies pour so glistening raindrops slide right off your shoulders! What am I?", choices: ["A Blanket", "Swim Trunks", "A Raincoat"], correct: 2 },
                { key: 'r8', q: "I bob cheerfully beside you in a warm bubble bath and squeak aloud whenever you squeeze my tummy! What am I?", choices: ["A Rubber Duck", "A Toothbrush", "A Towel"], correct: 0 },
                { key: 'r9', q: "I appear right on the sidewalk after rain and make a loud splash when rain boots jump in! What am I?", choices: ["A Puddle", "A Boulder", "A Bench"], correct: 0 }
              ],
              medium: [
                { key: 'm0', q: 'I follow you everywhere in the sunshine, but disappear in the dark. What am I?', choices: ['A Puppy', 'A Shadow', 'A Cloud'], correct: 1 },
                { key: 'r1', q: 'I have no legs, but I have shiny fins and swim in the water. What am I?', choices: ['A Fish', 'A Bird', 'A Cat'], correct: 0 },
                { key: 'r2', q: 'I have feathers and wings, build a cozy nest, and sing in the morning. What am I?', choices: ['A Bird', 'A Fish', 'A Turtle'], correct: 0 },
                { key: 'm1', q: "Skip me flat across the shimmering pond! I sink if I stop, and I wear mossy coats. What am I?", choices: ["A Feather", "A Cloud", "A Pebble"], correct: 2 },
                { key: 'm2', q: "I paddle slowly along and tuck my shy nose right inside a bumpy shield on my back. What am I?", choices: ["A Turtle", "A Snake", "A Fox"], correct: 0 },
                { key: 'm3', q: "I stretch strong arms from bank to bank so dry shoes can stroll smoothly over rushing streams. What am I?", choices: ["A Bridge", "A Ladder", "A Fence"], correct: 0 },
                { key: 'm4', q: "First I wiggle in ponds with just a tiny tail before growing springy legs to hop and croak! What am I?", choices: ["A Puppy", "A Tadpole", "A Bee"], correct: 1 },
                { key: 'm5', q: "I plunge down deep to rest upon the quiet sea floor holding big boats safely steady! What am I?", choices: ["A Kite", "An Anchor", "A Feather"], correct: 1 },
                { key: 'm6', q: "I dive straight beneath the ocean waves like a giant metal whale carrying explorers safely inside! What am I?", choices: ["A Submarine", "An Airplane", "A Train"], correct: 0 },
                { key: 'm7', q: "I nibble branches with strong front teeth and build a sturdy wooden dam across the stream with my flat tail! What am I?", choices: ["A Horse", "A Cat", "A Beaver"], correct: 2 }
              ],
              hard: [
                { key: 'h0', q: 'I have a bed but never sleep, a mouth but never speak, and I always run. What am I?', choices: ['A River', 'A Chair', 'A Snowman'], correct: 0 },
                { key: 'h1', q: 'I am full of tiny holes, yet I hold lots of water. What am I?', choices: ['A Net', 'A Sponge', 'A Fork'], correct: 1 },
                { key: 'm0', q: 'I follow you everywhere in the sunshine, but disappear in the dark. What am I?', choices: ['A Puppy', 'A Shadow', 'A Cloud'], correct: 1 },
                { key: 'h2', q: "I hang upside down from frosty roofs in winter like a gleaming crystal carrot. What am I?", choices: ["An Icicle", "A Stone", "A Leaf"], correct: 0 },
                { key: 'h3', q: "I float through the sunny yard wearing shimmering rainbow colors until—pop! I vanish. What am I?", choices: ["A Rock", "A Soap Bubble", "A Cloud"], correct: 1 },
                { key: 'h4', q: "I bob merrily in cold drinks clinking like glass—until I vanish completely into water! What am I?", choices: ["A Marble", "An Ice Cube", "A Coin"], correct: 1 },
                { key: 'h5', q: "I tumble forever down tall mossy cliffs with a mighty roar, never pausing to catch my breath! What am I?", choices: ["A Fence", "A Cloud", "A Waterfall"], correct: 2 },
                { key: 'h6', q: "I sparkle like a tiny morning diamond on blades of grass, then vanish in warm sunshine! What am I?", choices: ["A Dewdrop", "An Acorn", "Moss"], correct: 0 },
                { key: 'h7', q: "I bubble deep inside hot volcanic ground until I blast a roaring fountain of warm steam high into the sky! What am I?", choices: ["A Geyser", "A Snowbank", "A Forest"], correct: 0 },
                { key: 'h8', q: "My round flat pads float peacefully atop still water, giving frogs a cozy seat beside my fragrant petals! What am I?", choices: ["An Oak Tree", "A Cactus", "A Water Lily"], correct: 2 }
              ]
            },
            da: {
              easy: [
                { key: 'r0', q: 'Jeg er grøn, elsker vandpytter og hopper rigtig højt. Hvad er jeg?', choices: ['En fisk', 'En frø', 'En hund'], correct: 1 },
                { key: 'r1', q: 'Jeg har ingen ben, men jeg har finner og svømmer i vandet. Hvad er jeg?', choices: ['En fisk', 'En fugl', 'En kat'], correct: 0 },
                { key: 'r2', q: 'Jeg har fjer og vinger, bygger rede og synger om morgenen. Hvad er jeg?', choices: ['En fugl', 'En fisk', 'En skildpadde'], correct: 0 },
                { key: 'r3', q: "Jeg siger rap-rap, padler med orange svømmefødder og elsker at plaske i vandpytter. Hvad er jeg?", choices: ["Et pindsvin", "En and", "En kanin"], correct: 1 },
                { key: 'r4', q: "Tag os på før du hopper i mudrede vandpytter, så dine strømper holder sig tørre. Hvad er vi?", choices: ["Vanter", "Solbriller", "Gummistøvler"], correct: 2 },
                { key: 'r5', q: "Jeg er en snehvid fugl med en yndefuld lang hals der glider roligt hen over søer. Hvad er jeg?", choices: ["En svane", "En myre", "En ugle"], correct: 0 },
                { key: 'r6', q: "Vip min tud som en elefantsnabel for at drysse kølige dråber ud over tørstige blomster! Hvad er jeg?", choices: ["En stol", "En vandkande", "En hammer"], correct: 1 },
                { key: 'r7', q: "Lyn mig helt op i regnvejr, så alle regndråberne preller lige af dine skuldre! Hvad er jeg?", choices: ["Et tæppe", "Et par badebukser", "En regnjakke"], correct: 2 },
                { key: 'r8', q: "Jeg flyder glad rundt med dig i det varme badekar og piber højt når du klemmer på min mave! Hvad er jeg?", choices: ["En badeand", "En tandbørste", "Et håndklæde"], correct: 0 },
                { key: 'r9', q: "Jeg dukker op på fortovet efter regnvejr og sprøjter højt når gummistøvler hopper i mig! Hvad er jeg?", choices: ["En vandpyt", "En klippe", "En bænk"], correct: 0 }
              ],
              medium: [
                { key: 'm0', q: 'Jeg følger dig overalt i solskin, men forsvinder i mørket. Hvad er jeg?', choices: ['En hund', 'En skygge', 'En sky'], correct: 1 },
                { key: 'r1', q: 'Jeg har ingen ben, men jeg har finner og svømmer i vandet. Hvad er jeg?', choices: ['En fisk', 'En fugl', 'En kat'], correct: 0 },
                { key: 'r2', q: 'Jeg har fjer og vinger, bygger rede og synger om morgenen. Hvad er jeg?', choices: ['En fugl', 'En fisk', 'En skildpadde'], correct: 0 },
                { key: 'm1', q: "Slå smut med mig hen over dammen! Jeg synker hvis jeg hviler og bærer ofte mosfrakke. Hvad er jeg?", choices: ["En fjer", "En sky", "En flad sten"], correct: 2 },
                { key: 'm2', q: "Jeg padler langsomt rundt og trækker hovedet ind i et hårdt skjold på ryggen når jeg bliver genert. Hvad er jeg?", choices: ["En skildpadde", "En slange", "En ræv"], correct: 0 },
                { key: 'm3', q: "Jeg strækker mig sikkert fra bred til bred, så tørre sko kan krydse lige hen over bækken. Hvad er jeg?", choices: ["En bro", "En stige", "Et hegn"], correct: 0 },
                { key: 'm4', q: "Først vrikker jeg i dammen med kun en lille hale før jeg får springben og lærer at kvække! Hvad er jeg?", choices: ["En hvalp", "En haletudse", "En bi"], correct: 1 },
                { key: 'm5', q: "Jeg synker ned på den stille havbund for at holde både trygt og sikkert på ét sted! Hvad er jeg?", choices: ["En drage", "Et anker", "En fjer"], correct: 1 },
                { key: 'm6', q: "Jeg dykker helt ned under havets bølger som en kæmpe metalhval med opdagere trygt indeni! Hvad er jeg?", choices: ["En ubåd", "Et fly", "Et tog"], correct: 0 },
                { key: 'm7', q: "Jeg gnaver grene med skarpe fortænder og bygger en stærk dæmning tværs over åen med min flade hale! Hvad er jeg?", choices: ["En hest", "En kat", "En bæver"], correct: 2 }
              ],
              hard: [
                { key: 'h0', q: 'Jeg har en seng men sover aldrig, en mund men taler aldrig, og jeg løber hele tiden. Hvad er jeg?', choices: ['En flod', 'En stol', 'En snemand'], correct: 0 },
                { key: 'h1', q: 'Jeg er fuld af huller, og alligevel holder jeg på meget vand. Hvad er jeg?', choices: ['Et net', 'En svamp', 'En gaffel'], correct: 1 },
                { key: 'm0', q: 'Jeg følger dig overalt i solskin, men forsvinder i mørket. Hvad er jeg?', choices: ['En hund', 'En skygge', 'En sky'], correct: 1 },
                { key: 'h2', q: "Jeg hænger på hovedet fra taget om vinteren som en skinnende krystalgulerod af frost. Hvad er jeg?", choices: ["En istap", "En sten", "Et blad"], correct: 0 },
                { key: 'h3', q: "Jeg svæver gennem haven i skinnende regnbuefarver indtil—pop! Så er jeg væk. Hvad er jeg?", choices: ["En sten", "En sæbeboble", "En sky"], correct: 1 },
                { key: 'h4', q: "Jeg flyder rundt i kolde drikke og klirrer som glas — indtil jeg smelter helt til vand! Hvad er jeg?", choices: ["En glaskugle", "En isterning", "En mønt"], correct: 1 },
                { key: 'h5', q: "Jeg styrter uendeligt ned ad høje mosklipper med et brus og stopper aldrig for at få vejret! Hvad er jeg?", choices: ["Et hegn", "En sky", "Et vandfald"], correct: 2 },
                { key: 'h6', q: "Jeg glimter som en lille bitte diamant på morgenvådt græs og forsvinder når solen varmer! Hvad er jeg?", choices: ["En dugdråbe", "Et agern", "Mos"], correct: 0 },
                { key: 'h7', q: "Jeg bobler dybt i varm vulkansk jord indtil jeg skyder en brølende søjle af varmt vand højt op i himlen! Hvad er jeg?", choices: ["En gejser", "En snedrive", "En skov"], correct: 0 },
                { key: 'h8', q: "Mine runde blade flyder stille på vandet og giver frøer et hyggeligt sæde lige ved min duftende blomst! Hvad er jeg?", choices: ["Et egetræ", "En kaktus", "En åkande"], correct: 2 }
              ]
            }
          }
        },
        {
          id: 'chime',
          icon: '🎐',
          color: '#f472b6',
          intervalMs: 2800,
          names: { is: 'Vindhörpuálfur', en: 'Wind Chime Sprite', da: 'Vindspils-alf' },
          riddles: {
            is: {
              easy: [
                { key: 'r0', q: 'Þú getur ekki séð mig, en ég blæs í laufin og syng í vindhörpum. Hvað er ég?', choices: ['Steinn', 'Vindurinn', 'Epli'], correct: 1 },
                { key: 'r1', q: 'Ég er með sjö fallega liti á himninum þegar sólin skín í rigningunni. Hvað er ég?', choices: ['Regnbogi', 'Snjókorn', 'Máninn'], correct: 0 },
                { key: 'r2', q: 'Ég er mjúkur og kaldur á veturna og þú getur búið til kúlur úr mér. Hvað er ég?', choices: ['Snjór', 'Sandur', 'Gras'], correct: 0 },
                { key: 'r3', q: "Ég er mjúk, kitlandi og létt og svíf hægt niður þegar fugl hristir vængina. Hvað er ég?", choices: ["Segull", "Fjöður", "Múrsteinn"], correct: 1 },
                { key: 'r4', q: "Haltu fast í spottann minn! Vindurinn lyftir litríka halanum mínum hátt upp á himininn. Hvað er ég?", choices: ["Reiðhjól", "Ketill", "Flugdreki"], correct: 2 },
                { key: 'r5', q: "Bankaðu létt á strengda skinnið mitt með kjuðum og ég duna búmm-búmm-búmm. Hvað er ég?", choices: ["Skeið", "Flauta", "Tromma"], correct: 2 },
                { key: 'r6', q: "Stóru hvítu vængirnir mínir grípa blæinn og ýta mér mjúklega áfram yfir bláan sjóinn. Hvað er ég?", choices: ["Kafbátur", "Seglbátur", "Bíll"], correct: 1 },
                { key: 'r7', q: "Ýttu mér hátt upp í skýin og finndu vindinn þjóta fram hjá strigaskónum þínum. Hvað er ég?", choices: ["Róla", "Sófi", "Rúm"], correct: 0 },
                { key: 'r8', q: "Ég á langan háls og sex strekkta strengi sem syngja hlýja hljóma þegar fingur þínir strjúka yfir þá! Hvað er ég?", choices: ["Gítar", "Skeið", "Koddi"], correct: 0 },
                { key: 'r9', q: "Hristu kringlótta hringinn minn eða sláðu létt í hann og litlu málmdiskarnir mínir glamra í takt! Hvað er ég?", choices: ["Tambúrína", "Bók", "Hattur"], correct: 0 }
              ],
              medium: [
                { key: 'm0', q: 'Ég tala án munns og heyri án eyrna, og ég svara þegar þú kallar í fjöllunum. Hvað er ég?', choices: ['Bergmál', 'Ský', 'Laufblað'], correct: 0 },
                { key: 'r1', q: 'Ég er með sjö fallega liti á himninum þegar sólin skín í rigningunni. Hvað er ég?', choices: ['Regnbogi', 'Snjókorn', 'Máninn'], correct: 0 },
                { key: 'r2', q: 'Ég er mjúkur og kaldur á veturna og þú getur búið til kúlur úr mér. Hvað er ég?', choices: ['Snjór', 'Sandur', 'Gras'], correct: 0 },
                { key: 'm1', q: "Hristu handfangið mitt blíðlega og gullna hjartað mitt syngur björtum tónum. Hvað er ég?", choices: ["Koddi", "Lykill", "Bjalla"], correct: 2 },
                { key: 'm2', q: "Blástu létt á litríku pappírsvængina mína og sjáðu þá snúast í regnbogahring. Hvað er ég?", choices: ["Vindmylla", "Bók", "Klukka"], correct: 0 },
                { key: 'm3', q: "Snúðu litla lyklinum undir mér, opnaðu lokið og hlustaðu á blítt töfralag leika. Hvað er ég?", choices: ["Spiladós", "Brauðrist", "Bursti"], correct: 0 },
                { key: 'm4', q: "Ég dansa í glitrandi grænum og fjólubláum borðum þvert yfir kaldan stjörnuhimininn. Hvað er ég?", choices: ["Norðurljós", "Varðeldur", "Regnbogi"], correct: 0 },
                { key: 'm5', q: "Hlýr eldur fyllir stóra litríka belg minn svo ég lyfti körfum blíðlega yfir græna hóla. Hvað er ég?", choices: ["Loftbelgur", "Akkeri", "Vagn"], correct: 0 },
                { key: 'm6', q: "Ég sit efst uppi á húsþaki og snýst um leið og vindurinn skiptir um átt svo allir viti hvaðan blæs! Hvað er ég?", choices: ["Gluggi", "Skorsteinn", "Vindhani"], correct: 2 },
                { key: 'm7', q: "Ég er rólegt og hlýtt lag sem sungið er lágt við rúmstokkinn svo þreytt augu lokist rólega! Hvað er ég?", choices: ["Vögguvísa", "Flugeldur", "Vekjaraklukka"], correct: 0 }
              ],
              hard: [
                { key: 'h0', q: 'Ég er með lykla sem opna engar dyr, en ég get búið til fallega tónlist. Hvað er ég?', choices: ['Lás', 'Píanó', 'Hjól'], correct: 1 },
                { key: 'h1', q: 'Ég stækka því meira sem þú tekur af mér. Hvað er ég?', choices: ['Hola', 'Kaka', 'Lækur'], correct: 0 },
                { key: 'm0', q: 'Ég tala án munns og heyri án eyrna, og ég svara þegar þú kallar í fjöllunum. Hvað er ég?', choices: ['Bergmál', 'Ský', 'Laufblað'], correct: 0 },
                { key: 'h2', q: "Ég á hvorki lungu né raddbönd, en ég kalla samt hátt og skært um leið og andardráttur þýtur í gegn. Hvað er ég?", choices: ["Flauta", "Tromma", "Skál"], correct: 0 },
                { key: 'h3', q: "Ég svíf hljóðlaust hátt yfir hausnum eins og bómullarær sem bera faldar regnfötur. Hvað er ég?", choices: ["Eik", "Ský", "Fjall"], correct: 1 },
                { key: 'h4', q: "Ég duna hátt í dimmum skýjum rétt á eftir skæru eldingaleiftri. Hvað er ég?", choices: ["Þruma", "Hvísl", "Snjókorn"], correct: 0 },
                { key: 'h5', q: "Um leið og einhver gerir mig í syfjuðum hóp smitast allir og gera nákvæmlega eins! Hvað er ég?", choices: ["Geispi", "Hattur", "Lykill"], correct: 0 },
                { key: 'h6', q: "Ég vef trén og túnin í hljóðlátt mjúkt hvítt teppi sem leysist upp þegar sólin hlær. Hvað er ég?", choices: ["Rigning", "Þoka", "Frost"], correct: 1 },
                { key: 'h7', q: "Sláðu tveimur málmörmum mínum létt við hendina og ég syng einn tæran hreinan tón til að stilla hljóðfæri! Hvað er ég?", choices: ["Skeið", "Tónkvísl", "Nál"], correct: 1 },
                { key: 'h8', q: "Ég stend hár og gylltur eins og boginn þríhyrningur með tugum strekktra strengja sem hljóma eins og rennandi lækur! Hvað er ég?", choices: ["Harpa", "Trompet", "Tromma"], correct: 0 }
              ]
            },
            en: {
              easy: [
                { key: 'r0', q: 'You cannot see me, but I tickle the leaves and ring the wind chimes. What am I?', choices: ['A Rock', 'The Wind', 'An Apple'], correct: 1 },
                { key: 'r1', q: 'I paint seven bright colors in the sky when sunshine meets the rain. What am I?', choices: ['A Rainbow', 'A Snowflake', 'The Moon'], correct: 0 },
                { key: 'r2', q: 'I am cold and white in winter, and you can roll me into a snowman. What am I?', choices: ['Snow', 'Sand', 'Grass'], correct: 0 },
                { key: 'r3', q: "I am soft, tickly, and super light, floating lazily through the breeze from a bird's wing. What am I?", choices: ["A Magnet", "A Feather", "A Brick"], correct: 1 },
                { key: 'r4', q: "Hold tight to my long string! Gusty breezes lift my ribbon tail dancing high in the sky. What am I?", choices: ["A Bicycle", "A Kettle", "A Kite"], correct: 2 },
                { key: 'r5', q: "Tap my round stretched top with wooden sticks and watch me rumble boom-boom-boom! What am I?", choices: ["A Spoon", "A Flute", "A Drum"], correct: 2 },
                { key: 'r6', q: "My tall white cloth wings catch invisible wind gusts to glide smoothly across lakes. What am I?", choices: ["A Submarine", "A Sailboat", "A Car"], correct: 1 },
                { key: 'r7', q: "Pump your legs higher toward the clouds and feel fresh breezes zoom past your sneakers! What am I?", choices: ["A Swing", "A Sofa", "A Bed"], correct: 0 },
                { key: 'r8', q: "I have a wooden belly and six tight strings that sing warm songs whenever your fingers strum across! What am I?", choices: ["A Guitar", "A Spoon", "A Pillow"], correct: 0 },
                { key: 'r9', q: "Shake my round hoop or tap my rim and my tiny metal jingles ring out a merry rhythm! What am I?", choices: ["A Tambourine", "A Book", "A Hat"], correct: 0 }
              ],
              medium: [
                { key: 'm0', q: 'I speak without a mouth and answer when you shout in the mountains. What am I?', choices: ['An Echo', 'A Cloud', 'A Leaf'], correct: 0 },
                { key: 'r1', q: 'I paint seven bright colors in the sky when sunshine meets the rain. What am I?', choices: ['A Rainbow', 'A Snowflake', 'The Moon'], correct: 0 },
                { key: 'r2', q: 'I am cold and white in winter, and you can roll me into a snowman. What am I?', choices: ['Snow', 'Sand', 'Grass'], correct: 0 },
                { key: 'm1', q: "Give my little handle a gentle wiggle and my golden throat sings merrily across the yard. What am I?", choices: ["A Pillow", "A Key", "A Bell"], correct: 2 },
                { key: 'm2', q: "Blow softly on my bright paper sails and watch rainbow stripes spin round and round. What am I?", choices: ["A Pinwheel", "A Book", "A Clock"], correct: 0 },
                { key: 'm3', q: "Twist my tiny brass key, open my lid, and a twirling dancer plays a lullaby! What am I?", choices: ["A Music Box", "A Toaster", "A Brush"], correct: 0 },
                { key: 'm4', q: "I drape shimmering ribbons of emerald green and violet silk dancing across frosty night skies! What am I?", choices: ["Northern Lights", "A Campfire", "A Rainbow"], correct: 0 },
                { key: 'm5', q: "Gentle warm air fills my giant colorful silk dome so I lift baskets smoothly over green hills! What am I?", choices: ["A Hot Air Balloon", "An Anchor", "A Wagon"], correct: 0 },
                { key: 'm6', q: "I perch high atop a rooftop and spin smoothly whenever the breeze shifts to show which way the wind blows! What am I?", choices: ["A Window", "A Chimney", "A Weathervane"], correct: 2 },
                { key: 'm7', q: "I am a gentle, slow melody sung softly at bedtime to help sleepy listeners drift into cozy dreams! What am I?", choices: ["A Lullaby", "A Firework", "An Alarm Clock"], correct: 0 }
              ],
              hard: [
                { key: 'h0', q: 'I have many keys that open no doors, yet I make beautiful music. What am I?', choices: ['A Padlock', 'A Piano', 'A Bicycle'], correct: 1 },
                { key: 'h1', q: 'The more you take away from me, the larger I become. What am I?', choices: ['A Hole', 'A Cake', 'A Stream'], correct: 0 },
                { key: 'm0', q: 'I speak without a mouth and answer when you shout in the mountains. What am I?', choices: ['An Echo', 'A Cloud', 'A Leaf'], correct: 0 },
                { key: 'h2', q: "I have no lungs or throat at all, yet I sing bright sharp notes whenever your breath rushes through. What am I?", choices: ["A Whistle", "A Drum", "A Bowl"], correct: 0 },
                { key: 'h3', q: "I drift silently overhead like fluffy cotton sheep carrying hidden buckets of rain. What am I?", choices: ["An Oak Tree", "A Cloud", "A Mountain"], correct: 1 },
                { key: 'h4', q: "I rumble dramatically through dark stormy skies right after jagged bright lightning flashes! What am I?", choices: ["Thunder", "A Whisper", "A Snowflake"], correct: 0 },
                { key: 'h5', q: "Once somebody starts me inside a sleepy room, everyone catches me right away! What am I?", choices: ["A Yawn", "A Hat", "A Key"], correct: 0 },
                { key: 'h6', q: "I wrap sleepy trees and hills in a cozy soft white cloud-blanket that clears by noon! What am I?", choices: ["Rain", "Fog", "Frost"], correct: 1 },
                { key: 'h7', q: "Tap my two metal prongs gently and I vibrate with one crystal-clear note to help musicians tune up! What am I?", choices: ["A Spoon", "A Tuning Fork", "A Needle"], correct: 1 },
                { key: 'h8', q: "I stand tall in a graceful triangle strung with dozens of delicate strings that ripple like sparkling water! What am I?", choices: ["A Harp", "A Trumpet", "A Drum"], correct: 0 }
              ]
            },
            da: {
              easy: [
                { key: 'r0', q: 'Du kan ikke se mig, men jeg puster i bladene og får vindspil til at synge. Hvad er jeg?', choices: ['En sten', 'Vinden', 'Et æble'], correct: 1 },
                { key: 'r1', q: 'Jeg har syv smukke farver på himlen, når solen skinner i regnen. Hvad er jeg?', choices: ['En regnbue', 'Et snefnug', 'Månen'], correct: 0 },
                { key: 'r2', q: 'Jeg er kold og hvid om vinteren, og du kan trille mig til en snemand. Hvad er jeg?', choices: ['Sne', 'Sand', 'Græs'], correct: 0 },
                { key: 'r3', q: "Jeg er blød, kildende og fjerlet og svæver stille ned fra en fugls vinge. Hvad er jeg?", choices: ["En magnet", "En fjer", "En mursten"], correct: 1 },
                { key: 'r4', q: "Hold godt fast i min snor! Blæsten løfter min farverige hale højt op på himlen. Hvad er jeg?", choices: ["En cykel", "En kedel", "En drage"], correct: 2 },
                { key: 'r5', q: "Slå blidt på mit runde skind med små stikker, så brummer jeg glad bum-bum-bum! Hvad er jeg?", choices: ["En ske", "En fløjte", "En tromme"], correct: 2 },
                { key: 'r6', q: "Mine høje hvide sejl fanger den usynlige vind og skubber mig blidt hen over blå bølger. Hvad er jeg?", choices: ["En ubåd", "En sejlbåd", "En bil"], correct: 1 },
                { key: 'r7', q: "Sving benene højt op mod skyerne og mærk vinden bruse blidt forbi dine sko! Hvad er jeg?", choices: ["En gynge", "En sofa", "En seng"], correct: 0 },
                { key: 'r8', q: "Jeg har en træmave og seks stramme strenge der synger varme toner når dine fingre stryger hen over dem! Hvad er jeg?", choices: ["En guitar", "En ske", "En pude"], correct: 0 },
                { key: 'r9', q: "Ryst min runde ring eller bank let på mig, så klirrer mine små metalbjælder i glad rytme! Hvad er jeg?", choices: ["En tamburin", "En bog", "En hat"], correct: 0 }
              ],
              medium: [
                { key: 'm0', q: 'Jeg taler uden mund og svarer, når du råber i bjergene. Hvad er jeg?', choices: ['Et ekko', 'En sky', 'Et blad'], correct: 0 },
                { key: 'r1', q: 'Jeg har syv smukke farver på himlen, når solen skinner i regnen. Hvad er jeg?', choices: ['En regnbue', 'Et snefnug', 'Månen'], correct: 0 },
                { key: 'r2', q: 'Jeg er kold og hvid om vinteren, og du kan trille mig til en snemand. Hvad er jeg?', choices: ['Sne', 'Sand', 'Græs'], correct: 0 },
                { key: 'm1', q: "Ryst mit håndtag blidt, så synger min gyldne hals med klare toner ud over haven. Hvad er jeg?", choices: ["En pude", "En nøgle", "En klokke"], correct: 2 },
                { key: 'm2', q: "Pust blidt på mine farvede papirsejl og se mig hvirvle rundt som en lille regnbue. Hvad er jeg?", choices: ["En vindmølle", "En bog", "Et ur"], correct: 0 },
                { key: 'm3', q: "Drej min lille nøgle i bunden, løft låget og lyt til en fin lille melodi! Hvad er jeg?", choices: ["En spilledåse", "En brødrister", "En børste"], correct: 0 },
                { key: 'm4', q: "Jeg danser i skinnende grønne og violette bånd tværs over den kolde nattehimmel! Hvad er jeg?", choices: ["Nordlys", "Et bål", "En regnbue"], correct: 0 },
                { key: 'm5', q: "Varm luft fylder min store farvede kuppel så jeg svæver stille hen over grønne bakker! Hvad er jeg?", choices: ["En varmluftballon", "Et anker", "En vogn"], correct: 0 },
                { key: 'm6', q: "Jeg sidder øverst på taget og drejer rundt så snart blæsten skifter retning, så alle kan se hvor vinden kommer fra! Hvad er jeg?", choices: ["Et vindue", "En skorsten", "En vejrhane"], correct: 2 },
                { key: 'm7', q: "Jeg er en rolig og varm sang der nynnes blidt ved sengekanten for at hjælpe trætte øjne i søvn! Hvad er jeg?", choices: ["En vuggevise", "Et fyrværkeri", "Et vækkeur"], correct: 0 }
              ],
              hard: [
                { key: 'h0', q: 'Jeg har tangenter der ikke åbner døre, men jeg laver smuk musik. Hvad er jeg?', choices: ['En lås', 'Et klaver', 'En cykel'], correct: 1 },
                { key: 'h1', q: 'Jo mere du fjerner fra mig, jo større bliver jeg. Hvad er jeg?', choices: ['Et hul', 'En kage', 'En bæk'], correct: 0 },
                { key: 'm0', q: 'Jeg taler uden mund og svarer, når du råber i bjergene. Hvad er jeg?', choices: ['Et ekko', 'En sky', 'Et blad'], correct: 0 },
                { key: 'h2', q: "Jeg har hverken lunger eller stemmebånd, men jeg synger klart så snart din luft suser igennem mig. Hvad er jeg?", choices: ["En fløjte", "En tromme", "En skål"], correct: 0 },
                { key: 'h3', q: "Jeg driver lydløst hen over himlen som bløde bomuldsfår med skjulte spande fulde af regn. Hvad er jeg?", choices: ["Et egetræ", "En sky", "Et bjerg"], correct: 1 },
                { key: 'h4', q: "Jeg ruller højt gennem mørke skyer lige efter et lyn blinker på himlen! Hvad er jeg?", choices: ["Torden", "En hvisken", "Et snefnug"], correct: 0 },
                { key: 'h5', q: "Så snart én begynder på mig i et søvnigt rum, bliver alle smittet med det samme! Hvad er jeg?", choices: ["Et gab", "En hat", "En nøgle"], correct: 0 },
                { key: 'h6', q: "Jeg svøber træer og bakker ind i et lydløst hvidt skytæppe der letter op ad dagen! Hvad er jeg?", choices: ["Regn", "Tåge", "Frost"], correct: 1 },
                { key: 'h7', q: "Slå blidt på mine to metalben, så synger jeg én helt ren tone der hjælper musikere med at stemme! Hvad er jeg?", choices: ["En ske", "En stemmegaffel", "En nål"], correct: 1 },
                { key: 'h8', q: "Jeg står højt som en buet trekant med snesevis af fine strenge der klinger som rislende vand! Hvad er jeg?", choices: ["En harpe", "En trompet", "En tromme"], correct: 0 }
              ]
            }
          }
        },
        {
          id: 'owl',
          icon: '🦉',
          color: '#fbbf24',
          intervalMs: 3000,
          names: { is: 'Skógarugla', en: 'Melody Owl', da: 'Skovugle' },
          riddles: {
            is: {
              easy: [
                { key: 'r0', q: 'Ég er með fjaðrir og vængi, ég sit í trjám og kalla ú-hú á kvöldin. Hvað er ég?', choices: ['Björn', 'Ugla', 'Refur'], correct: 1 },
                { key: 'r1', q: 'Ég blikka hátt uppi á næturhimninum ásamt þúsund systkinum mínum. Hvað er ég?', choices: ['Stjarna', 'Bíll', 'Blóm'], correct: 0 },
                { key: 'r2', q: 'Ég ljóma hátt á næturhimninum og breyti stundum um lögun eins og ostsneið. Hvað er ég?', choices: ['Tunglið', 'Tré', 'Steinn'], correct: 0 },
                { key: 'r3', q: "Klæddu þig í mig eftir gott bað áður en þú skríður undir hlýja sæng. Hvað er ég?", choices: ["Stígvél", "Náttföt", "Snjógalli"], correct: 1 },
                { key: 'r4', q: "Smelltu á takkann minn í myrkrinu og ég lýsi þér leiðina með skærum geisla. Hvað er ég?", choices: ["Teppi", "Gaffall", "Vasaljós"], correct: 2 },
                { key: 'r5', q: "Hristu mig vel upp svo ég verði mjúkur — ég geymi þreyttan kollinn þinn alla nóttina. Hvað er ég?", choices: ["Koddi", "Stígvél", "Hjálmur"], correct: 0 },
                { key: 'r6', q: "Ég þýt upp háar trjágreinar með loðinn stóran hala og fel stökkar hnetur fyrir veturinn. Hver er ég?", choices: ["Gullfiskur", "Íkorni", "Hvalur"], correct: 1 },
                { key: 'r7', q: "Ég á hnappaugu og saumað nef, alltaf tilbúinn í stórt háttatíma-faðmlag. Hver er ég?", choices: ["Lykill", "Reiðhjól", "Bangsi"], correct: 2 },
                { key: 'r8', q: "Breiddu mig yfir axlirnar á köldu kvöldi svo þér hlýni alveg niður í tær! Hvað er ég?", choices: ["Teppi", "Diskur", "Steinn"], correct: 0 },
                { key: 'r9', q: "Ég sit hljóðlát á náttborðinu alla nóttina en hringi skært á morgnana svo þú vaknir á réttum tíma! Hvað er ég?", choices: ["Vekjaraklukka", "Koddi", "Bók"], correct: 0 }
              ],
              medium: [
                { key: 'm0', q: 'Ég hef borgir en engin hús, fjöll en engin tré, og höf en ekkert vatn. Hvað er ég?', choices: ['Bók', 'Landakort', 'Ský'], correct: 1 },
                { key: 'r1', q: 'Ég blikka hátt uppi á næturhimninum ásamt þúsund systkinum mínum. Hvað er ég?', choices: ['Stjarna', 'Bíll', 'Blóm'], correct: 0 },
                { key: 'r2', q: 'Ég ljóma hátt á næturhimninum og breyti stundum um lögun eins og ostsneið. Hvað er ég?', choices: ['Tunglið', 'Tré', 'Steinn'], correct: 0 },
                { key: 'm1', q: "Sama hvernig þú snýrð þér í hringi vísar töfranál mín alltaf rakleiðis í norður. Hvað er ég?", choices: ["Skeið", "Reglustika", "Áttaviti"], correct: 2 },
                { key: 'm2', q: "Ég blikka eins og agnarlítil gyllt ljósker í háu grasi á hlýjum sumarkvöldum. Hver er ég?", choices: ["Eldfluga", "Steinn", "Íkorni"], correct: 0 },
                { key: 'm3', q: "Settu tvöföldu gleraugun mín upp að nefinu og fjarlægar krákur í trjátoppum hoppa alveg að þér! Hvað er ég?", choices: ["Heyrnatól", "Skeið", "Kíkir"], correct: 2 },
                { key: 'm4', q: "Beindu langa stjörnurörinu mínu upp í myrkrið til að sjá gíga á tunglinu. Hvað er ég?", choices: ["Stjörnukíkir", "Skeið", "Ketill"], correct: 0 },
                { key: 'm5', q: "Glóandi neistar dansa upp í nóttina á meðan vinir rista sykurpúða við hlýja birtuna mína. Hvað er ég?", choices: ["Varðeldur", "Ísskápur", "Snjókall"], correct: 0 },
                { key: 'm6', q: "Ég sef á hvolfi í helli á daginn en flýg í myrkrinu og finn leiðina með því að hlusta á bergmál! Hver er ég?", choices: ["Leðurblaka", "Kanína", "Skjaldbaka"], correct: 0 },
                { key: 'm7', q: "Renndu upp rennilásnum á litla dúkhúsinu mínu úti í skógi og hlustaðu á regndropana tifa á þakinu! Hvað er ég?", choices: ["Stóll", "Bátur", "Tjald"], correct: 2 }
              ],
              hard: [
                { key: 'h0', q: 'Því meira sem þú tekur burt frá mér, því stærri verð ég. Hvað er ég?', choices: ['Hola', 'Kaka', 'Steinn'], correct: 0 },
                { key: 'h1', q: 'Ég á greinar og lauf en engan ávöxt, samt get ég kveikt hlýjan eld. Hvað er ég?', choices: ['Tré', 'Ský', 'Snjór'], correct: 0 },
                { key: 'm0', q: 'Ég hef borgir en engin hús, fjöll en engin tré, og höf en ekkert vatn. Hvað er ég?', choices: ['Bók', 'Landakort', 'Ský'], correct: 1 },
                { key: 'h2', q: "Ég sýni þér kastala, fljúgandi hvali og ævintýri á meðan augu þín eru lokuð. Hvað er ég?", choices: ["Draumur", "Spegill", "Sjónvarp"], correct: 0 },
                { key: 'h3', q: "Ég sprett upp á einni nóttu eftir rigningu eins og lítil kremhvít regnhlíf í skógarbotninum. Hvað er ég?", choices: ["Fífill", "Sveppur", "Múrsteinn"], correct: 1 },
                { key: 'h4', q: "Því fleiri skref sem þú tekur í mjúkum nýföllnum snjónum, því fleiri slíka skilurðu eftir. Hvað erum við?", choices: ["Fótspor", "Stjörnur", "Hattar"], correct: 0 },
                { key: 'h5', q: "Í hljóðlátum hillum mínum geymi ég þúsundir ævintýra sem bíða eftir forvitnum lesendum. Hvað er ég?", choices: ["Bílskúr", "Bókasafn", "Leikvöllur"], correct: 1 },
                { key: 'h6', q: "Ég er svo viðkvæm að ef þú hvíslaðir bara nafninu mínu upphátt brotna ég samstundis! Hvað er ég?", choices: ["Þögn", "Epli", "Bjalla"], correct: 0 },
                { key: 'h7', q: "Við erum heil fjölskylda af stjörnum sem teikna saman myndir eins og björn eða veiðimann á næturhimninum! Hvað erum við?", choices: ["Ský", "Stjörnumerki", "Fjallgarður"], correct: 1 },
                { key: 'h8', q: "Ég hvíli kyrr á milli tveggja blaðsíðna í lokaðri bók svo þú týnir aldrei hvar sagan hélt áfram! Hvað er ég?", choices: ["Bókamerki", "Lykill", "Skeið"], correct: 0 }
              ]
            },
            en: {
              easy: [
                { key: 'r0', q: 'I have soft feathers and wings, I perch in trees, and I hoot at night. What am I?', choices: ['A Bear', 'An Owl', 'A Fox'], correct: 1 },
                { key: 'r1', q: 'I twinkle high in the night sky with thousands of sparkling friends. What am I?', choices: ['A Star', 'A Car', 'A Flower'], correct: 0 },
                { key: 'r2', q: 'I glow softly in the night sky and change from a circle to a silver crescent. What am I?', choices: ['The Moon', 'A Tree', 'A Rock'], correct: 0 },
                { key: 'r3', q: "Slip me on right after a warm bath before diving under your cozy bedtime covers. What am I?", choices: ["Boots", "Pyjamas", "A Snowsuit"], correct: 1 },
                { key: 'r4', q: "Press my button in the dark and I beam a bright friendly pathway right ahead. What am I?", choices: ["A Blanket", "A Fork", "A Flashlight"], correct: 2 },
                { key: 'r5', q: "Fluff me nice and soft! I cradle your sleepy head snugly all through the starry night. What am I?", choices: ["A Pillow", "Boots", "A Helmet"], correct: 0 },
                { key: 'r6', q: "I zip up tall oak trunks waving a big fluffy tail while hiding crunchy nuts for chilly winter! What am I?", choices: ["A Goldfish", "A Squirrel", "A Whale"], correct: 1 },
                { key: 'r7', q: "I wear shiny button eyes and a stitched smile, ready every night for cozy bedtime cuddles! What am I?", choices: ["A Key", "A Bicycle", "A Teddy Bear"], correct: 2 },
                { key: 'r8', q: "Pull my soft woven fabric snugly over your shoulders on a chilly evening to stay toasty warm! What am I?", choices: ["A Blanket", "A Plate", "A Stone"], correct: 0 },
                { key: 'r9', q: "I sit quietly on your bedside table all night, then ring out bright and early to wake you up! What am I?", choices: ["An Alarm Clock", "A Pillow", "A Book"], correct: 0 }
              ],
              medium: [
                { key: 'm0', q: 'I have cities without houses, mountains without trees, and oceans without water. What am I?', choices: ['A Book', 'A Map', 'A Cloud'], correct: 1 },
                { key: 'r1', q: 'I twinkle high in the night sky with thousands of sparkling friends. What am I?', choices: ['A Star', 'A Car', 'A Flower'], correct: 0 },
                { key: 'r2', q: 'I glow softly in the night sky and change from a circle to a silver crescent. What am I?', choices: ['The Moon', 'A Tree', 'A Rock'], correct: 0 },
                { key: 'm1', q: "No matter how you spin around, my magic red needle always points true North. What am I?", choices: ["A Spoon", "A Ruler", "A Compass"], correct: 2 },
                { key: 'm2', q: "I blink softly like a tiny floating golden lantern over tall grass on summer evenings. What am I?", choices: ["A Firefly", "A Stone", "A Squirrel"], correct: 0 },
                { key: 'm3', q: "Hold my twin glass tubes up to your eyes and distant treetops jump right up close! What am I?", choices: ["Headphones", "A Spoon", "Binoculars"], correct: 2 },
                { key: 'm4', q: "Aim my long glass tube up at dark skies to count shiny silver craters upon the Moon! What am I?", choices: ["A Telescope", "A Spoon", "A Kettle"], correct: 0 },
                { key: 'm5', q: "Orange sparks dance starry upward while happy campers roast sweet marshmallows around my glow! What am I?", choices: ["A Campfire", "A Fridge", "A Snowman"], correct: 0 },
                { key: 'm6', q: "I nap upside down by day, then zoom through the night sky finding my way by listening to tiny echoes! What am I?", choices: ["A Bat", "A Rabbit", "A Turtle"], correct: 0 },
                { key: 'm7', q: "Zip shut my cozy fabric walls outdoors and listen to soft raindrops patter overhead while you camp! What am I?", choices: ["A Chair", "A Boat", "A Tent"], correct: 2 }
              ],
              hard: [
                { key: 'h0', q: 'The more you take away from me, the bigger I become. What am I?', choices: ['A Hole', 'A Cake', 'A Stone'], correct: 0 },
                { key: 'h1', q: 'I have bark like a puppy but cannot bark at all, and I shade the park. What am I?', choices: ['A Tree', 'A Cloud', 'A Frog'], correct: 0 },
                { key: 'm0', q: 'I have cities without houses, mountains without trees, and oceans without water. What am I?', choices: ['A Book', 'A Map', 'A Cloud'], correct: 1 },
                { key: 'h2', q: "I show you castles, flying whales, and wild quests—all while your eyes stay shut! What am I?", choices: ["A Dream", "A Mirror", "A Television"], correct: 0 },
                { key: 'h3', q: "I pop up overnight after gentle rain like a tiny creamy umbrella beneath shady trees. What am I?", choices: ["A Daisy", "A Mushroom", "A Brick"], correct: 1 },
                { key: 'h4', q: "The more bouncy steps you take across soft powder snow, the more of us you leave behind! What are we?", choices: ["Footprints", "Stars", "Hats"], correct: 0 },
                { key: 'h5', q: "Every quiet wooden shelf inside me holds thousands of adventures waiting for curious readers! What am I?", choices: ["A Garage", "A Library", "A Playground"], correct: 1 },
                { key: 'h6', q: "I am so delicate that merely speaking my name aloud breaks me right away! What am I?", choices: ["Silence", "An Apple", "A Bell"], correct: 0 },
                { key: 'h7', q: "Connect our twinkling dots across the dark night sky to trace ancient shapes like a great bear or hunter! What am I?", choices: ["A Cloud", "A Constellation", "A Mountain Range"], correct: 1 },
                { key: 'h8', q: "I wait patiently tucked flat between two pages so you never lose your spot in a bedtime story! What am I?", choices: ["A Bookmark", "A Key", "A Spoon"], correct: 0 }
              ]
            },
            da: {
              easy: [
                { key: 'r0', q: 'Jeg har bløde fjer og vinger, sidder i træerne og siger u-hu om aftenen. Hvad er jeg?', choices: ['En bjørn', 'En ugle', 'En ræv'], correct: 1 },
                { key: 'r1', q: 'Jeg blinker højt oppe på nattehimlen sammen med tusind venner. Hvad er jeg?', choices: ['En stjerne', 'En bil', 'En blomst'], correct: 0 },
                { key: 'r2', q: 'Jeg lyser på nattehimlen og skifter form fra en rund skive til en lille båd. Hvad er jeg?', choices: ['Månen', 'Et træ', 'En sten'], correct: 0 },
                { key: 'r3', q: "Tag mig på lige efter et varmt bad, før du kryber ind under din lune dyne. Hvad er jeg?", choices: ["Støvler", "En pyjamas", "En flyverdragt"], correct: 1 },
                { key: 'r4', q: "Tryk på min knap i mørket, så lyser jeg en klar, venlig sti lige foran dig. Hvad er jeg?", choices: ["Et tæppe", "En gaffel", "En lommelygte"], correct: 2 },
                { key: 'r5', q: "Ryst mig blød og fin — jeg passer på dit søvnige hoved hele den stjerneklare nat! Hvad er jeg?", choices: ["En hovedpude", "Støvler", "En hjelm"], correct: 0 },
                { key: 'r6', q: "Jeg piler op ad høje træstammer med en busket hale og gemmer sprøde nødder til vinteren! Hvad er jeg?", choices: ["En guldfisk", "Et egern", "En hval"], correct: 1 },
                { key: 'r7', q: "Jeg har knapøjne og en lille syet snude, altid klar til et blødt godnatkram! Hvad er jeg?", choices: ["En nøgle", "En cykel", "En bamse"], correct: 2 },
                { key: 'r8', q: "Træk mit bløde stof godt op over skuldrene på en kølig aften, så holder du varmen helt ud i tæerne! Hvad er jeg?", choices: ["Et tæppe", "En tallerken", "En sten"], correct: 0 },
                { key: 'r9', q: "Jeg står helt stille på natbordet hele natten, men ringer klart om morgenen så du vågner til tiden! Hvad er jeg?", choices: ["Et vækkeur", "En pude", "En bog"], correct: 0 }
              ],
              medium: [
                { key: 'm0', q: 'Jeg har byer uden huse, bjerge uden træer og have uden vand. Hvad er jeg?', choices: ['En bog', 'Et landkort', 'En sky'], correct: 1 },
                { key: 'r1', q: 'Jeg blinker højt oppe på nattehimlen sammen med tusind venner. Hvad er jeg?', choices: ['En stjerne', 'En bil', 'En blomst'], correct: 0 },
                { key: 'r2', q: 'Jeg lyser på nattehimlen og skifter form fra en rund skive til en lille båd. Hvad er jeg?', choices: ['Månen', 'Et træ', 'En sten'], correct: 0 },
                { key: 'm1', q: "Uanset hvordan du drejer dig rundt, peger min magiske røde nål altid mod nord. Hvad er jeg?", choices: ["En ske", "En lineal", "Et kompas"], correct: 2 },
                { key: 'm2', q: "Jeg blinker blidt som en lille svævende guldlantærne over højt græs på sommeraftener. Hvad er jeg?", choices: ["En ildflue", "En sten", "Et egern"], correct: 0 },
                { key: 'm3', q: "Hold mine tvillingeglas op for øjnene, så hopper fjerne trætoppe helt tæt på dig! Hvad er jeg?", choices: ["Høretelefoner", "En ske", "En kikkert"], correct: 2 },
                { key: 'm4', q: "Ret mit lange glasrør mod den mørke himmel for at tælle kratere på Månen! Hvad er jeg?", choices: ["Et teleskop", "En ske", "En kedel"], correct: 0 },
                { key: 'm5', q: "Gyldne gnister danser op i natten mens venner rister skumfiduser ved min varme glød! Hvad er jeg?", choices: ["Et lejrbål", "Et køleskab", "En snemand"], correct: 0 },
                { key: 'm6', q: "Jeg sover på hovedet om dagen, men flyver i mørket og finder vej ved at lytte til fine ekkoer! Hvad er jeg?", choices: ["En flagermus", "En kanin", "En skildpadde"], correct: 0 },
                { key: 'm7', q: "Lyn mit lille stofhus i skoven til og lyt til regndråberne der trommer blidt på taget mens du sover! Hvad er jeg?", choices: ["En stol", "En båd", "Et telt"], correct: 2 }
              ],
              hard: [
                { key: 'h0', q: 'Jo mere du fjerner fra mig, jo større bliver jeg. Hvad er jeg?', choices: ['Et hul', 'En kage', 'En sten'], correct: 0 },
                { key: 'h1', q: 'Jeg har bark men kan ikke gø, og jeg giver skygge i parken. Hvad er jeg?', choices: ['Et træ', 'En sky', 'En frø'], correct: 0 },
                { key: 'm0', q: 'Jeg har byer uden huse, bjerge uden træer og have uden vand. Hvad er jeg?', choices: ['En bog', 'Et landkort', 'En sky'], correct: 1 },
                { key: 'h2', q: "Jeg viser dig slotte, flyvende hvaler og eventyr—mens dine øjne er helt lukkede. Hvad er jeg?", choices: ["En drøm", "Et spejl", "Et fjernsyn"], correct: 0 },
                { key: 'h3', q: "Jeg skyder op på én nat efter regnvejr som en lille cremefarvet paraply under skyggefulde træer. Hvad er jeg?", choices: ["En tusindfryd", "En svamp", "En mursten"], correct: 1 },
                { key: 'h4', q: "Jo flere skridt du tager i blød nysne, jo flere af os efterlader du bag dig! Hvad er vi?", choices: ["Fodspor", "Stjerner", "Hatte"], correct: 0 },
                { key: 'h5', q: "På mine stille hylder venter tusindvis af eventyr på nysgerrige læsere! Hvad er jeg?", choices: ["En garage", "Et bibliotek", "En legeplads"], correct: 1 },
                { key: 'h6', q: "Jeg er så skrøbelig at bare det at sige mit navn højt straks ødelægger mig! Hvad er jeg?", choices: ["Stilhed", "Et æble", "En klokke"], correct: 0 },
                { key: 'h7', q: "Forbind vores blinkende lys på nattehimlen for at tegne gamle billeder som en stor bjørn eller jæger! Hvad er jeg?", choices: ["En sky", "Et stjernebillede", "En bjergkæde"], correct: 1 },
                { key: 'h8', q: "Jeg ligger helt fladt mellem to sider i en lukket bog, så du aldrig mister stedet i din historie! Hvad er jeg?", choices: ["Et bogmærke", "En nøgle", "En ske"], correct: 0 }
              ]
            }
          }
        },
        {
          id: 'puffin',
          icon: '🐧',
          color: '#f87171',
          intervalMs: 2400,
          names: { is: 'Lundi Lúðrasveinn', en: 'Puddle Puffin', da: 'Lystig lunde' },
          riddles: {
            is: {
              easy: [
                { key: 'r0', q: 'Ég er hvítur, kaldur og dett mjúklega af himninum á veturna. Hvað er ég?', choices: ['Snjór', 'Eldur', 'Klukka'], correct: 0 },
                { key: 'r1', q: 'Ég er boginn og gulur ávöxtur sem þarf að flysja áður en maður borðar mig. Hvað er ég?', choices: ['Epli', 'Banani', 'Brauð'], correct: 1 },
                { key: 'r2', q: 'Ég sigli á öldunum, hef segl og ferðast yfir bláa hafið. Hvað er ég?', choices: ['Bátur', 'Bíll', 'Skór'], correct: 0 },
                { key: 'r3', q: "Taktu mig upp á sandströndinni og leggðu hvirfilinn minn upp að eyranu til að heyra öldugjálfrið. Hvað er ég?", choices: ["Smákaka", "Kuðungur / Skel", "Skeið"], correct: 1 },
                { key: 'r4', q: "Ég er stærsti ljúfi sundkappi hafsins og blæs háum vatnsgosum upp í loftið. Hver er ég?", choices: ["Kanína", "Býfluga", "Hvalur"], correct: 2 },
                { key: 'r5', q: "Ég flýt hægt um köld norðursjóin og fel stærsta hlutann af ískalda kroppnum undir yfirborðinu. Hvað er ég?", choices: ["Laufblað", "Ísjaki", "Strætó"], correct: 1 },
                { key: 'r6', q: "Dýfðu flata tréblaðinu mínu í vatnið og togaðu til að sigla kajaknum áfram. Hvað er ég?", choices: ["Trefill", "Ár", "Bók"], correct: 1 },
                { key: 'r7', q: "Settu glæru gleraugun mín yfir augun til að sjá litskrúðuga steina á botninum án þess að klæja. Hvað er ég?", choices: ["Sundgleraugu", "Vettlingar", "Kóróna"], correct: 0 },
                { key: 'r8', q: "Spenntu sylgjurnar mínar á þig áður en þú stígur um borð í bát svo ég haldi þér örugglega á floti! Hvað er ég?", choices: ["Stígvél", "Trefill", "Björgunarvesti"], correct: 2 },
                { key: 'r9', q: "Ég svíf yfir höfninni á breiðum vængjum, kalla skært yfir öldurnar og elska að fylgja fiskibátum! Hver er ég?", choices: ["Íkorni", "Refur", "Mávur"], correct: 2 }
              ],
              medium: [
                { key: 'm0', q: 'Ég er með fjóra fætur en ég get hvorki gengið né hlaupið, og fólk borðar við mig. Hvað er ég?', choices: ['Hestur', 'Borð', 'Ský'], correct: 1 },
                { key: 'r1', q: 'Ég er boginn og gulur ávöxtur sem þarf að flysja áður en maður borðar mig. Hvað er ég?', choices: ['Epli', 'Banani', 'Brauð'], correct: 1 },
                { key: 'r2', q: 'Ég sigli á öldunum, hef segl og ferðast yfir bláa hafið. Hvað er ég?', choices: ['Bátur', 'Bíll', 'Skór'], correct: 0 },
                { key: 'm1', q: "Ég stend hnarreistur á bröttu nesi og sný skæru ljósi svo skip rekist ekki á sker. Hvað er ég?", choices: ["Blöðrur", "Bekkur", "Viti"], correct: 2 },
                { key: 'm2', q: "Ég á fimm sanduga arma á steinum í fjörupollum og kíki aldrei á klukku. Hver er ég?", choices: ["Krossfiskur", "Ugla", "Hjól"], correct: 0 },
                { key: 'm3', q: "Leyndarmál og sjóræningjakort velkjast um öldurnar inni í glært glasmaganum mínum. Hvað er ég?", choices: ["Skór", "Flöskuskeyti", "Brauðrist"], correct: 1 },
                { key: 'm4', q: "Tvisvar á dag læðist ég upp sandströndina til að kitla tærnar áður en ég renni út á ný. Hvað er ég?", choices: ["Tré", "Fjall", "Flóð og fjara"], correct: 2 },
                { key: 'm5', q: "Bláar hafsöldur faðma alla fjóra kanta á græna klettaheimilinu mínu úti í miðju hafi. Hvað er ég?", choices: ["Á", "Eyja", "Fjall"], correct: 1 },
                { key: 'm6', q: "Ég klappa með loðnum hreifum á klettum við sjóinn, á langt veiðihár og syndi eldsnjallt í köldu hafi! Hver er ég?", choices: ["Hani", "Selur", "Mús"], correct: 1 },
                { key: 'm7', q: "Ég veltist upp og niður bundin við sjávarbotninn og hringi oft bjöllu til að merkja örugga siglingaleið! Hvað er ég?", choices: ["Bauja", "Steinn", "Ský"], correct: 0 }
              ],
              hard: [
                { key: 'h0', q: 'Ég er léttur eins og fjöður, en jafnvel sterkasta manneskja getur ekki haldið mér í tvær mínútur. Hvað er ég?', choices: ['Andardráttur', 'Steinn', 'Bók'], correct: 0 },
                { key: 'h1', q: 'Ég hef enga vængi en gríp vindinn í þríhyrnt segl og svíf yfir hafið. Hvað er ég?', choices: ['Seglbátur', 'Hvalur', 'Steinn'], correct: 0 },
                { key: 'm0', q: 'Ég er með fjóra fætur en ég get hvorki gengið né hlaupið, og fólk borðar við mig. Hvað er ég?', choices: ['Hestur', 'Borð', 'Ský'], correct: 1 },
                { key: 'h2', q: "Skóflur og fötur byggja háu turnana mína í fjörunni — þar til flóðið skolar mér sléttum. Hvað er ég?", choices: ["Sandkastali", "Steinhús", "Fjall"], correct: 0 },
                { key: 'h3', q: "Ég hleyp þvert á ská yfir steinana í fjörunni með tvær stórar klær á undan mér. Hver er ég?", choices: ["Panda", "Krabbi", "Gíraffi"], correct: 1 },
                { key: 'h4', q: "Ég geymi gljáandi hvítar perlur öruggar inni í harðri grárri tvíburaskel. Hver er ég?", choices: ["Jarðarber", "Ostra", "Tromma"], correct: 1 },
                { key: 'h5', q: "Ég krýni brotnandi bláar öldur hvítum blúndubólum áður en ég bráðna aftur í hafið. Hvað er ég?", choices: ["Akarn", "Múrsteinn", "Sjávarfroða"], correct: 2 },
                { key: 'h6', q: "Þú sérð mig ekki uppleyst í tærum hafsbárum, en ég glitra hvítt þegar sjávarpollur þornar. Hvað er ég?", choices: ["Mosi", "Leir", "Salt"], correct: 2 },
                { key: 'h7', q: "Þegar þykk þoka hylur ströndina blæs ég djúpum, þrumandi tóni út á hafið svo skip heyri hvar landið er! Hvað er ég?", choices: ["Bjalla", "Fiðla", "Þokulúður"], correct: 2 },
                { key: 'h8', q: "Ég er skjólgóð vík með bryggjum þar sem þreyttir bátar hvílast kyrrir á meðan stormur geisar úti á hafi! Hvað er ég?", choices: ["Höfn", "Eyðimörk", "Jökull"], correct: 0 }
              ]
            },
            en: {
              easy: [
                { key: 'r0', q: 'I am white, soft, and cold, and I fall quietly from winter clouds. What am I?', choices: ['Snow', 'Fire', 'A Clock'], correct: 0 },
                { key: 'r1', q: 'I am curved and bright yellow, and you peel my coat before you eat me. What am I?', choices: ['An Apple', 'A Banana', 'Bread'], correct: 1 },
                { key: 'r2', q: 'I glide across sea waves with wind in my sails and carry explorers to islands. What am I?', choices: ['A Sailboat', 'A Bus', 'A Shoe'], correct: 0 },
                { key: 'r3', q: "Pick me up along the sandy shore—hold my spiral shell near your ear to hear ocean waves! What am I?", choices: ["A Cookie", "A Seashell", "A Spoon"], correct: 1 },
                { key: 'r4', q: "I am the biggest gentle swimmer in the deep ocean and spout tall water fountains into the air. What am I?", choices: ["A Rabbit", "A Bee", "A Whale"], correct: 2 },
                { key: 'r5', q: "I drift slowly through cold Arctic seas hiding most of my giant chilly tummy underwater! What am I?", choices: ["A Leaf", "An Iceberg", "A Bus"], correct: 1 },
                { key: 'r6', q: "Dip my flat wooden blade down into water and pull smoothly to glide a canoe forward! What am I?", choices: ["A Scarf", "A Paddle", "A Book"], correct: 1 },
                { key: 'r7', q: "Strap me gently over your eyes to spot shiny pebbles underwater crystal clear! What am I?", choices: ["Swim Goggles", "Mittens", "A Crown"], correct: 0 },
                { key: 'r8', q: "Buckle my puffy straps snugly before stepping into a boat so I keep you bobbing safely on the waves! What am I?", choices: ["Boots", "A Scarf", "A Life Jacket"], correct: 2 },
                { key: 'r9', q: "I glide over breezy harbors on wide wings, calling loud above the waves as I follow fishing boats! What am I?", choices: ["A Squirrel", "A Fox", "A Seagull"], correct: 2 }
              ],
              medium: [
                { key: 'm0', q: 'I have four legs, yet I can never walk or run, and families eat dinner on me. What am I?', choices: ['A Horse', 'A Table', 'A Cloud'], correct: 1 },
                { key: 'r1', q: 'I am curved and bright yellow, and you peel my coat before you eat me. What am I?', choices: ['An Apple', 'A Banana', 'Bread'], correct: 1 },
                { key: 'r2', q: 'I glide across sea waves with wind in my sails and carry explorers to islands. What am I?', choices: ['A Sailboat', 'A Bus', 'A Shoe'], correct: 0 },
                { key: 'm1', q: "I stand tall on rocky cliffs, spinning a bright warning beam so boats steer clear of rocks. What am I?", choices: ["A Balloon", "A Bench", "A Lighthouse"], correct: 2 },
                { key: 'm2', q: "I stretch five sandy arms across rocky tidepools and never check a wristwatch! What am I?", choices: ["A Starfish", "An Owl", "A Bike"], correct: 0 },
                { key: 'm3', q: "Tiny rolled treasure notes bob safely over sea waves inside my clear glass belly! What am I?", choices: ["Shoes", "A Message in a Bottle", "A Toaster"], correct: 1 },
                { key: 'm4', q: "Twice each day I creep up sandy shores to tickle toes, then glide smoothly back to sea! What am I?", choices: ["A Tree", "A Mountain", "Ocean Tide"], correct: 2 },
                { key: 'm5', q: "Ocean waves hug every single sandy shore around my grassy home right in the sea! What am I?", choices: ["A River", "An Island", "A Mountain"], correct: 1 },
                { key: 'm6', q: "I lounge on rocky shores with bouncy whiskers, clap my flippers, and zoom gracefully through chilly seas! What am I?", choices: ["A Rooster", "A Seal", "A Mouse"], correct: 1 },
                { key: 'm7', q: "Tethered to the ocean floor, I bob up and down in the waves—often clanging a bell to mark safe water! What am I?", choices: ["A Buoy", "A Rock", "A Cloud"], correct: 0 }
              ],
              hard: [
                { key: 'h0', q: 'I am light as a feather, yet even the strongest person cannot hold me for two minutes. What am I?', choices: ['Your Breath', 'A Rock', 'A Book'], correct: 0 },
                { key: 'h1', q: 'I glide over tall ocean waves without fins, carrying wind inside a triangle of cloth. What am I?', choices: ['A Sailboat', 'A Whale', 'A Stone'], correct: 0 },
                { key: 'm0', q: 'I have four legs, yet I can never walk or run, and families eat dinner on me. What am I?', choices: ['A Horse', 'A Table', 'A Cloud'], correct: 1 },
                { key: 'h2', q: "Toy buckets and shovels build my tall seaside towers—until the rising ocean tide melts me flat! What am I?", choices: ["A Sandcastle", "A Brick House", "A Mountain"], correct: 0 },
                { key: 'h3', q: "I scuttle sideways across wet stones with two snappy pincers. What am I?", choices: ["A Panda", "A Crab", "A Giraffe"], correct: 1 },
                { key: 'h4', q: "I tuck gleaming white pearl jewels snug inside my rugged gray double-door shell! What am I?", choices: ["A Strawberry", "An Oyster", "A Drum"], correct: 1 },
                { key: 'h5', q: "I crown tumbling blue ocean waves with lacy white bubbles before vanishing into spray! What am I?", choices: ["An Acorn", "A Brick", "Sea Foam"], correct: 2 },
                { key: 'h6', q: "You cannot spot me hidden inside cold ocean waves, yet I sparkle crisp white when tidepools dry! What am I?", choices: ["Moss", "Mud", "Salt"], correct: 2 },
                { key: 'h7', q: "When thick mist hides the rocky coast, I blast a deep booming call across the waves to warn ships by sound! What am I?", choices: ["A Bell", "A Violin", "A Foghorn"], correct: 2 },
                { key: 'h8', q: "I am a sheltered seaside nook lined with docks where tired boats rest calmly out of stormy ocean winds! What am I?", choices: ["A Harbor", "A Desert", "A Glacier"], correct: 0 }
              ]
            },
            da: {
              easy: [
                { key: 'r0', q: 'Jeg er hvid, blød og kold, og falder stille ned om vinteren. Hvad er jeg?', choices: ['Sne', 'Ild', 'Et ur'], correct: 0 },
                { key: 'r1', q: 'Jeg er krum og gul, og du skal skrælle mig før du spiser mig. Hvad er jeg?', choices: ['Et æble', 'En banan', 'Brød'], correct: 1 },
                { key: 'r2', q: 'Jeg glider hen over bølgerne med vind i sejlene. Hvad er jeg?', choices: ['En sejlbåd', 'En bus', 'En sko'], correct: 0 },
                { key: 'r3', q: "Saml mig op på sandstranden—hold min snoede skal op til øret for at høre havets bølger! Hvad er jeg?", choices: ["En småkage", "En muslingeskal", "En ske"], correct: 1 },
                { key: 'r4', q: "Jeg er havets største blide svømmer og blæser høje vandspringvand op i luften. Hvad er jeg?", choices: ["En kanin", "En bi", "En hval"], correct: 2 },
                { key: 'r5', q: "Jeg driver roligt i kolde nordlige have og gemmer størstedelen af min kolde krop under bølgerne! Hvad er jeg?", choices: ["Et blad", "Et isbjerg", "En bus"], correct: 1 },
                { key: 'r6', q: "Dyp mit flade træblad ned i vandet og træk for at få en kano til at glide fremad! Hvad er jeg?", choices: ["Et halstørklæde", "En pagaj", "En bog"], correct: 1 },
                { key: 'r7', q: "Spænd mig blidt over øjnene så du kan se skinnende småsten under vandet helt klart! Hvad er jeg?", choices: ["Et par svømmebriller", "Vanter", "En krone"], correct: 0 },
                { key: 'r8', q: "Spænd mine klikspænder godt fast før du går om bord på en båd, så holder jeg dig trygt flydende på vandet! Hvad er jeg?", choices: ["Støvler", "Et halstørklæde", "En redningsvest"], correct: 2 },
                { key: 'r9', q: "Jeg svæver over havnen på brede vinger, råber højt over bølgerne og elsker at følge fiskerbåde! Hvad er jeg?", choices: ["Et egern", "En ræv", "En måge"], correct: 2 }
              ],
              medium: [
                { key: 'm0', q: 'Jeg har fire ben, men jeg kan hverken gå eller løbe, og man spiser ved mig. Hvad er jeg?', choices: ['En hest', 'Et bord', 'En sky'], correct: 1 },
                { key: 'r1', q: 'Jeg er krum og gul, og du skal skrælle mig før du spiser mig. Hvad er jeg?', choices: ['Et æble', 'En banan', 'Brød'], correct: 1 },
                { key: 'r2', q: 'Jeg glider hen over bølgerne med vind i sejlene. Hvad er jeg?', choices: ['En sejlbåd', 'En bus', 'En sko'], correct: 0 },
                { key: 'm1', q: "Jeg står højt på klipperne og drejer et klart lys, så skibe styrer sikkert udenom rev. Hvad er jeg?", choices: ["En ballon", "En bænk", "Et fyrtårn"], correct: 2 },
                { key: 'm2', q: "Jeg har fem sandede arme på stenene i tidevandsbassiner og kigger aldrig på et ur! Hvad er jeg?", choices: ["En søstjerne", "En ugle", "En cykel"], correct: 0 },
                { key: 'm3', q: "Små hemmelige skattekort vipper sikkert hen over havets bølger inde i min klare glasmave! Hvad er jeg?", choices: ["Sko", "En flaskepost", "En brødrister"], correct: 1 },
                { key: 'm4', q: "To gange om dagen lister jeg op ad stranden for at kilde tæer før jeg glider ud igen! Hvad er jeg?", choices: ["Et træ", "Et bjerg", "Tidevandet"], correct: 2 },
                { key: 'm5', q: "Havets blå bølger krammer hver eneste kant af mit grønne hjem midt ude i havet! Hvad er jeg?", choices: ["En flod", "En ø", "Et bjerg"], correct: 1 },
                { key: 'm6', q: "Jeg hviler på klipperne ved havet med lange knurhår, klapper med lufferne og svømmer lynhurtigt i koldt vand! Hvad er jeg?", choices: ["En hane", "En sæl", "En mus"], correct: 1 },
                { key: 'm7', q: "Bundet til havbunden vipper jeg op og ned i bølgerne og ringer ofte med en klokke for at vise sikker vej! Hvad er jeg?", choices: ["En bøje", "En sten", "En sky"], correct: 0 }
              ],
              hard: [
                { key: 'h0', q: 'Jeg er let som en fjer, men selv den stærkeste person kan ikke holde mig i to minutter. Hvad er jeg?', choices: ['Dit åndedræt', 'En sten', 'En bog'], correct: 0 },
                { key: 'h1', q: 'Jeg har sejl men ingen vinger og glider over havet med vinden. Hvad er jeg?', choices: ['En sejlbåd', 'En hval', 'En sten'], correct: 0 },
                { key: 'm0', q: 'Jeg har fire ben, men jeg kan hverken gå eller løbe, og man spiser ved mig. Hvad er jeg?', choices: ['En hest', 'Et bord', 'En sky'], correct: 1 },
                { key: 'h2', q: "Spande og skovle bygger mine høje tårne på stranden — indtil højvandet skyller mig flad igen! Hvad er jeg?", choices: ["Et sandslot", "Et murstenshus", "Et bjerg"], correct: 0 },
                { key: 'h3', q: "Jeg piler sidelæns hen over våde strandsten med to rappe klosakse. Hvad er jeg?", choices: ["En panda", "En krabbe", "En giraf"], correct: 1 },
                { key: 'h4', q: "Jeg gemmer skinnende hvide perler trygt inde i min grå dobbeltskal på havbunden! Hvad er jeg?", choices: ["Et jordbær", "En østers", "En tromme"], correct: 1 },
                { key: 'h5', q: "Jeg kroner brusende blå bølger med hvide blondebobler før jeg forsvinder ned i sandet! Hvad er jeg?", choices: ["Et agern", "En mursten", "Havskum"], correct: 2 },
                { key: 'h6', q: "Du ser mig ikke skjult i de klare bølger, men jeg glimter kridhvidt når en vandpyt ved stranden tørrer! Hvad er jeg?", choices: ["Mos", "Mudder", "Salt"], correct: 2 },
                { key: 'h7', q: "Når tyk tåge skjuler kysten, blæser jeg en dyb, rungende tone ud over havet så skibe kan høre hvor land er! Hvad er jeg?", choices: ["En klokke", "En violin", "Et tågehorn"], correct: 2 },
                { key: 'h8', q: "Jeg er en rolig bugt med moler, hvor trætte både hviler i læ mens stormen raser ude på havet! Hvad er jeg?", choices: ["En havn", "En ørken", "En gletsjer"], correct: 0 }
              ]
            }
          }
        },
        {
          id: 'fox',
          icon: '🦊',
          color: '#fb923c',
          intervalMs: 2300,
          names: { is: 'Skógarrefur', en: 'Whisper Fox', da: 'Skovræv' },
          riddles: {
            is: {
              easy: [
                { key: 'r0', q: 'Ég skín silfraður á næturhimninum og breyti stundum um lögun. Hvað er ég?', choices: ['Máninn', 'Epli', 'Tromma'], correct: 0 },
                { key: 'r1', q: 'Ég er mjúk og loðin, elska að mala og drekka mjólk úr skál. Hvað er ég?', choices: ['Köttur', 'Fiskur', 'Bíll'], correct: 0 },
                { key: 'r2', q: 'Ég vex hátt upp til himins með brúnan stofn og græn lauf á sumrin. Hvað er ég?', choices: ['Tré', 'Fiskur', 'Bók'], correct: 0 },
                { key: 'r3', q: "Renndu hvasstönntum málminum mínum í lásinn, snúðu létt og smell! Hurðin opnast. Hvað er ég?", choices: ["Gulrót", "Lykill", "Fjöður"], correct: 1 },
                { key: 'r4', q: "Vefðu hlýjum prjónalykkjunum mínum um hálsinn þegar napur vindurinn blæs. Hvað er ég?", choices: ["Hjálmur", "Skeið", "Trefill"], correct: 2 },
                { key: 'r5', q: "Ég held öllum fjórum fingrunum hlýjum saman inni í einum mjúkum ullarvasa með þumli. Hvað er ég?", choices: ["Bolli", "Vettlingur", "Skeið"], correct: 1 },
                { key: 'r6', q: "Lyftu litla lokinu mínu við dyrnar til að mata mig á gleðibréfum og póstkortum. Hvað er ég?", choices: ["Póstkassi", "Fuglahús", "Blómapottur"], correct: 0 },
                { key: 'r7', q: "Gægstu í gegnum kúpta glerið mitt og agnarsmáar bjöllur líta út eins og risastór skrímsli! Hvað er ég?", choices: ["Diskur", "Spegill", "Stækkunargler"], correct: 2 },
                { key: 'r8', q: "Renndu tveimur ólunum mínum upp á axlirnar og ég ber nestið þitt og bækur hvert sem þú gengur! Hvað er ég?", choices: ["Trefill", "Stóll", "Bakpoki"], correct: 2 },
                { key: 'r9', q: "Ég á tungu en get ekki talað, ég á reimar og vernda fæturna þína í hverju einasta skrefi! Hvað er ég?", choices: ["Húfa", "Skór", "Vettlingur"], correct: 1 }
              ],
              medium: [
                { key: 'm0', q: 'Ég á fullt af tönnum en ég bít aldrei, og ég hjálpa þér að greiða hárið. Hvað er ég?', choices: ['Hákarl', 'Greiða', 'Steinn'], correct: 1 },
                { key: 'r1', q: 'Ég er mjúk og loðin, elska að mala og drekka mjólk úr skál. Hvað er ég?', choices: ['Köttur', 'Fiskur', 'Bíll'], correct: 0 },
                { key: 'r2', q: 'Ég vex hátt upp til himins með brúnan stofn og græn lauf á sumrin. Hvað er ég?', choices: ['Tré', 'Fiskur', 'Bók'], correct: 0 },
                { key: 'm1', q: "Dragðu litla málmflipann upp á úlpunni og pínu-tennurnar mínar krækja saman í röð. Hvað er ég?", choices: ["Stigi", "Kústur", "Rennilás"], correct: 2 },
                { key: 'm2', q: "Ég vef mig saman í lítinn broddóttan bolta undir haustlaufunum þegar ég fæ mér lúr. Hver er ég?", choices: ["Broddgöltur", "Önd", "Gullfiskur"], correct: 0 },
                { key: 'm3', q: "Með löng flauelseyru og kippótt bleikt nef skoppa ég frá greni mínu í grasi. Hver er ég?", choices: ["Skjaldbaka", "Kráka", "Kanína"], correct: 2 },
                { key: 'm4', q: "Beygjur til vinstri, krappir stígar til hægri — getur þú rakið slóðina út úr græna runnagarðinum mínum? Hvað er ég?", choices: ["Völundarhús", "Borð", "Gluggi"], correct: 0 },
                { key: 'm5', q: "Inni í pínu-litla viðarbollanum mínum leynist loforð um risavaxið þúsund ára eikartré. Hvað er ég?", choices: ["Epli", "Akarn", "Baun"], correct: 1 },
                { key: 'm6', q: "Á snævi þaktri brekku renn ég eins og elding niður á tveimur sleðum án nokkurs mótors! Hvað er ég?", choices: ["Sleði", "Reiðhjól", "Bátur"], correct: 0 },
                { key: 'm7', q: "Skrúfaðu tappann af mér úti í kuldanum og ég helli rjúkandi heitu kakói í bollann þinn löngu síðar! Hvað er ég?", choices: ["Hitabrúsi", "Diskur", "Körfubolti"], correct: 0 }
              ],
              hard: [
                { key: 'h0', q: 'Ég ferðast um allan heiminn þótt ég sitji alltaf fastur í sama horninu. Hvað er ég?', choices: ['Frímerki', 'Flugvél', 'Klukka'], correct: 0 },
                { key: 'h1', q: 'Ég á tennur sem tyggja ekkert og tennurnar mínar halda hurðum lokuðum. Hvað er ég?', choices: ['Lykill', 'Epli', 'Snjókall'], correct: 0 },
                { key: 'm0', q: 'Ég á fullt af tönnum en ég bít aldrei, og ég hjálpa þér að greiða hárið. Hvað er ég?', choices: ['Hákarl', 'Greiða', 'Steinn'], correct: 1 },
                { key: 'h2', q: "Ég hangi eins og tréskroppur með hreistur á greinum grenitrjáa og opnast í þurrki. Hvað er ég?", choices: ["Kögull", "Kartafla", "Rófa"], correct: 0 },
                { key: 'h3', q: "Ég teppa skuggsæla steina eins og þykkt grænt flauel án þess að nokkur sláttuvél sjáist. Hvað er ég?", choices: ["Aska", "Mosi", "Sandur"], correct: 1 },
                { key: 'h4', q: "Ég á höfuð á annarri hliðinni og hala á hinni — en enga fætur til að ganga á! Hvað er ég?", choices: ["Mynt / Peningur", "Refur", "Lest"], correct: 0 },
                { key: 'h5', q: "Ég geymi leyniskúffur rígfasta þar til réttu málmtennurnar koma og snúa mér upp. Hvað er ég?", choices: ["Greiða", "Lás", "Hnappur"], correct: 1 },
                { key: 'h6', q: "Þetta tilheyrir bara þér einum — samt nota allir vinir þínir það miklu oftar en þú sjálfur! Hvað er ég?", choices: ["Hjólið þitt", "Húfan þín", "Nafnið þitt"], correct: 2 },
                { key: 'h7', q: "Ég snerti gangstéttina rétt á undan fótunum þínum og segi þér með hljóði og snertingu hvort tröppur eða hindranir séu fram undan! Hvað er ég?", choices: ["Göngustafur", "Hattur", "Spegill"], correct: 0 },
                { key: 'h8', q: "Ég er hlaðinn úr steini inni í stofu, knastra glaðlega af viðarkubbum og sendi reykinn upp um skorsteininn! Hvað er ég?", choices: ["Vaskur", "Ísskápur", "Arinn"], correct: 2 }
              ]
            },
            en: {
              easy: [
                { key: 'r0', q: 'I glow silver in the night sky and slowly change my shape. What am I?', choices: ['The Moon', 'An Apple', 'A Drum'], correct: 0 },
                { key: 'r1', q: 'I have soft whiskers, I love to purr, and I curl up for sunny naps. What am I?', choices: ['A Cat', 'A Fish', 'A Car'], correct: 0 },
                { key: 'r2', q: 'I stand tall in the forest with a wooden trunk, deep roots, and rustling leaves. What am I?', choices: ['A Tree', 'A Fish', 'A Book'], correct: 0 },
                { key: 'r3', q: "Slip my jagged brass teeth into a lock, give a gentle twist, and click! Open goes the door. What am I?", choices: ["A Carrot", "A Key", "A Feather"], correct: 1 },
                { key: 'r4', q: "Wrap my long woolly knitted loops snugly round your neck on frosty mornings. What am I?", choices: ["A Helmet", "A Spoon", "A Scarf"], correct: 2 },
                { key: 'r5', q: "I cuddle four fingers together inside one warm knitted wool pocket beside a cozy thumb! What am I?", choices: ["A Cup", "A Mitten", "A Spoon"], correct: 1 },
                { key: 'r6', q: "Always hungry for cheerful postcards and letters—lift my flap to drop mail inside! What am I?", choices: ["A Mailbox", "A Birdhouse", "A Flower Pot"], correct: 0 },
                { key: 'r7', q: "Peek through my curved clear window and tiny meadow beetles look big as friendly dinosaurs! What am I?", choices: ["A Plate", "A Mirror", "A Magnifying Glass"], correct: 2 },
                { key: 'r8', q: "Slip my twin straps onto your shoulders and I carry your snacks and books wherever you explore! What am I?", choices: ["A Scarf", "A Chair", "A Backpack"], correct: 2 },
                { key: 'r9', q: "I have a tongue that never talks, laces you can tie, and I protect your feet on every step! What am I?", choices: ["A Hat", "A Shoe", "A Mitten"], correct: 1 }
              ],
              medium: [
                { key: 'm0', q: 'I have lots of teeth, yet I never take a bite, and I untangle your hair. What am I?', choices: ['A Shark', 'A Comb', 'A Rock'], correct: 1 },
                { key: 'r1', q: 'I have soft whiskers, I love to purr, and I curl up for sunny naps. What am I?', choices: ['A Cat', 'A Fish', 'A Car'], correct: 0 },
                { key: 'r2', q: 'I stand tall in the forest with a wooden trunk, deep roots, and rustling leaves. What am I?', choices: ['A Tree', 'A Fish', 'A Book'], correct: 0 },
                { key: 'm1', q: "Pull my little tab up your jacket and two neat rows of shiny metal teeth lock right together! What am I?", choices: ["A Ladder", "A Broom", "A Zipper"], correct: 2 },
                { key: 'm2', q: "I curl into a cozy spiky ball hidden beneath crisp autumn leaves while I nap! What am I?", choices: ["A Hedgehog", "A Duck", "A Goldfish"], correct: 0 },
                { key: 'm3', q: "With long velvety ears and a fluffy cotton tail, I thump happily beside grassy burrows! What am I?", choices: ["A Turtle", "A Crow", "A Rabbit"], correct: 2 },
                { key: 'm4', q: "Green hedges turn left and right around winding paths—can you find the way back out? What am I?", choices: ["A Maze", "A Table", "A Window"], correct: 0 },
                { key: 'm5', q: "Tucked inside my cute little wooden hat sleeps the promise of a giant towering oak tree! What am I?", choices: ["An Apple", "An Acorn", "A Pea"], correct: 1 },
                { key: 'm6', q: "On a snowy hillside I zip downhill fast on smooth runners without any engine or pedals at all! What am I?", choices: ["A Sled", "A Bicycle", "A Boat"], correct: 0 },
                { key: 'm7', q: "Unscrew my lid outdoors in frosty air and I still pour steaming hot cocoa hours after you packed me! What am I?", choices: ["A Thermos", "A Plate", "A Basketball"], correct: 0 }
              ],
              hard: [
                { key: 'h0', q: 'I travel all around the world while staying stuck in one corner. What am I?', choices: ['A Postage Stamp', 'An Airplane', 'A Clock'], correct: 0 },
                { key: 'h1', q: 'I have teeth that never bite, and turning me lets you open a locked treasure door. What am I?', choices: ['A Key', 'An Apple', 'A Snowman'], correct: 0 },
                { key: 'm0', q: 'I have lots of teeth, yet I never take a bite, and I untangle your hair. What am I?', choices: ['A Shark', 'A Comb', 'A Rock'], correct: 1 },
                { key: 'h2', q: "I hang like tiny wooden dragon scales from pine trees and open my flaps in dry sunshine. What am I?", choices: ["A Pinecone", "A Potato", "A Turnip"], correct: 0 },
                { key: 'h3', q: "I carpet shady woodland rocks like lush green velvet without ever needing a lawnmower. What am I?", choices: ["Ashes", "Moss", "Sand"], correct: 1 },
                { key: 'h4', q: "I wear a shiny head on one side and a tail on the flip side, yet zero legs to walk! What am I?", choices: ["A Coin", "A Fox", "A Train"], correct: 0 },
                { key: 'h5', q: "I guard diary drawers tight shut until matching brass teeth come to twist me open! What am I?", choices: ["A Comb", "A Lock", "A Button"], correct: 1 },
                { key: 'h6', q: "I belong completely to you, yet every single friend uses me way more often than you do! What am I?", choices: ["Your Bike", "Your Hat", "Your Name"], correct: 2 },
                { key: 'h7', q: "I glide ahead of your footsteps, telling you through sound and touch whenever curbs, stairs, or bumps wait ahead! What am I?", choices: ["A Walking Cane", "A Hat", "A Mirror"], correct: 0 },
                { key: 'h8', q: "Built of stone indoors, I warm cold fingers with crackling logs and send my smoke straight up the chimney! What am I?", choices: ["A Sink", "A Fridge", "A Fireplace"], correct: 2 }
              ]
            },
            da: {
              easy: [
                { key: 'r0', q: 'Jeg lyser sølv på nattehimlen og skifter langsomt form. Hvad er jeg?', choices: ['Månen', 'Et æble', 'En tromme'], correct: 0 },
                { key: 'r1', q: 'Jeg har blød pels, knurhår og elsker at spinde i solen. Hvad er jeg?', choices: ['En kat', 'En fisk', 'En bil'], correct: 0 },
                { key: 'r2', q: 'Jeg står højt i skoven med stamme, rødder og raslende blade. Hvad er jeg?', choices: ['Et træ', 'En fisk', 'En bog'], correct: 0 },
                { key: 'r3', q: "Stik mine takkede tænder ind i låsen, drej blidt og klik! Så går døren op. Hvad er jeg?", choices: ["En gulerod", "En nøgle", "En fjer"], correct: 1 },
                { key: 'r4', q: "Vikl mine bløde strikkede løkker lunt om halsen når vinterblæsten bider. Hvad er jeg?", choices: ["En hjelm", "En ske", "Et halstørklæde"], correct: 2 },
                { key: 'r5', q: "Jeg holder fire fingre lunt sammen i én blød uldlomme med en lille tommelfinger ved siden af! Hvad er jeg?", choices: ["En kop", "En vante", "En ske"], correct: 1 },
                { key: 'r6', q: "Altid sulten efter glade breve og postkort — løft min lille klap og put post ind i mig! Hvad er jeg?", choices: ["En postkasse", "Et fuglehus", "En urtepotte"], correct: 0 },
                { key: 'r7', q: "Kig gennem mit buede klare glas, så ser små biller lige så store ud som venlige dinosaurer! Hvad er jeg?", choices: ["En tallerken", "Et spejl", "Et forstørrelsesglas"], correct: 2 },
                { key: 'r8', q: "Tag mine to stropper over skuldrene, så bærer jeg din madpakke og dine bøger overalt hvor du går! Hvad er jeg?", choices: ["Et halstørklæde", "En stol", "En rygsæk"], correct: 2 },
                { key: 'r9', q: "Jeg har en pløs som en tunge, snørebånd du kan binde, og jeg beskytter dine fødder på hvert skridt! Hvad er jeg?", choices: ["En hue", "En sko", "En vante"], correct: 1 }
              ],
              medium: [
                { key: 'm0', q: 'Jeg har masser af tænder men bider aldrig, og jeg reder dit hår. Hvad er jeg?', choices: ['En haj', 'En kam', 'En sten'], correct: 1 },
                { key: 'r1', q: 'Jeg har blød pels, knurhår og elsker at spinde i solen. Hvad er jeg?', choices: ['En kat', 'En fisk', 'En bil'], correct: 0 },
                { key: 'r2', q: 'Jeg står højt i skoven med stamme, rødder og raslende blade. Hvad er jeg?', choices: ['Et træ', 'En fisk', 'En bog'], correct: 0 },
                { key: 'm1', q: "Træk i min lille metaldims på jakken, og mine to rækker af små tænder fletter sig sammen! Hvad er jeg?", choices: ["En stige", "En kost", "En lynlås"], correct: 2 },
                { key: 'm2', q: "Jeg ruller mig sammen til en lille pigget kugle under efterårsblade når jeg tager en lur! Hvad er jeg?", choices: ["Et pindsvin", "En and", "En guldfisk"], correct: 0 },
                { key: 'm3', q: "Med lange fløjlsører og en lille uldhale hopper jeg muntert rundt i højt græs! Hvad er jeg?", choices: ["En skildpadde", "En krage", "En kanin"], correct: 2 },
                { key: 'm4', q: "Grønne hække drejer til højre og venstre på snoede stier — kan du finde ud igen? Hvad er jeg?", choices: ["En labyrint", "Et bord", "Et vindue"], correct: 0 },
                { key: 'm5', q: "Inde i min lille søde træhat gemmer sig et helt stort og stærkt egetræ! Hvad er jeg?", choices: ["Et æble", "Et agern", "En ært"], correct: 1 },
                { key: 'm6', q: "Ned ad en snedækket bakke glider jeg lynhurtigt på mine meder helt uden motor eller pedaler! Hvad er jeg?", choices: ["En kælk", "En cykel", "En båd"], correct: 0 },
                { key: 'm7', q: "Skru låget af mig ude i vinterkulden, så hælder jeg stadig rygende varm kakao i din kop mange timer senere! Hvad er jeg?", choices: ["En termokande", "En tallerken", "En basketball"], correct: 0 }
              ],
              hard: [
                { key: 'h0', q: 'Jeg rejser jorden rundt, selvom jeg altid sidder fast i et hjørne. Hvad er jeg?', choices: ['Et frimærke', 'Et fly', 'Et ur'], correct: 0 },
                { key: 'h1', q: 'Jeg har tænder der aldrig bider, og når du drejer mig åbner jeg en låst dør. Hvad er jeg?', choices: ['En nøgle', 'Et æble', 'En snemand'], correct: 0 },
                { key: 'm0', q: 'Jeg har masser af tænder men bider aldrig, og jeg reder dit hår. Hvad er jeg?', choices: ['En haj', 'En kam', 'En sten'], correct: 1 },
                { key: 'h2', q: "Jeg hænger som små træ-drageskæl på fyrretræer og åbner mine flige i tørt solskin. Hvad er jeg?", choices: ["En grankogle", "En kartoffel", "En roe"], correct: 0 },
                { key: 'h3', q: "Jeg dækker skyggefulde sten i skoven som blødt grønt fløjl uden nogensinde at bruge plæneklipper. Hvad er jeg?", choices: ["Aske", "Mos", "Sand"], correct: 1 },
                { key: 'h4', q: "Jeg har et hoved på den ene side og en møntside på den anden — men ingen ben at gå på! Hvad er jeg?", choices: ["En mønt", "En ræv", "Et tog"], correct: 0 },
                { key: 'h5', q: "Jeg passer på skuffens hemmeligheder indtil den helt rigtige tand kommer og drejer mig op! Hvad er jeg?", choices: ["En kam", "En lås", "En knap"], correct: 1 },
                { key: 'h6', q: "Jeg tilhører helt dig alene, men alle dine venner bruger mig meget oftere end du selv gør! Hvad er jeg?", choices: ["Din cykel", "Din hue", "Dit navn"], correct: 2 },
                { key: 'h7', q: "Jeg mærker stien lige foran dine fødder og fortæller dig med lyd og berøring om kantsten, trapper eller forhindringer! Hvad er jeg?", choices: ["En blindestok", "En hat", "Et spejl"], correct: 0 },
                { key: 'h8', q: "Bygget af sten inde i stuen varmer jeg kolde fingre med knitrende brænde og sender røgen op gennem skorstenen! Hvad er jeg?", choices: ["En vask", "Et køleskab", "En pejs"], correct: 2 }
              ]
            }
          }
        },
        {
          id: 'bee',
          icon: '🐝',
          color: '#facc15',
          intervalMs: 2100,
          names: { is: 'Hunangshumla', en: 'Honey Bumble', da: 'Honninghumle' },
          riddles: {
            is: {
              easy: [
                { key: 'r0', q: 'Ég vex í garðinum, er litríkt og ilmar yndislega fyrir býflugur. Hvað er ég?', choices: ['Blóm', 'Steinn', 'Skór'], correct: 0 },
                { key: 'r1', q: 'Ég er gullið og sætt góðgæti sem býflugur búa til úr blómasafa. Hvað er ég?', choices: ['Salt', 'Hunang', 'Snjór'], correct: 1 },
                { key: 'r2', q: 'Ég á fjögur litrík vængi og flýg hljóðlega á milli blóma á sumrin. Hvað er ég?', choices: ['Fiðrildi', 'Hundur', 'Bíll'], correct: 0 },
                { key: 'r3', q: "Ég er skærrauð sumarbúða með pínu-gylltum kornum utan á mér og bragðast dásamlega sætt. Hvað er ég?", choices: ["Brauð", "Jarðarber", "Laukur"], correct: 1 },
                { key: 'r4', q: "Bittu í græna eða rauða hýðið mitt og njóttu ferskra safaríkra bita innst í hjartanu. Hvað er ég?", choices: ["Kartafla", "Egg", "Epli"], correct: 2 },
                { key: 'r5', q: "Ég vex á lágum lyngrunnum í móum og færi þér sæt fjólublá ber í pönnukökuna. Hvað er ég?", choices: ["Gulrót", "Bláber", "Laukur"], correct: 1 },
                { key: 'r6', q: "Hundruð suðandi nágranna vinna saman við að fylla gylta vaxkastalann minn af hunangi. Hvað er ég?", choices: ["Hundahús", "Býflugnabú", "Hreiður"], correct: 1 },
                { key: 'r7', q: "Undir röndótta græna skálminu mínu leynist bleikur safaríkur ávöxtur fullur af svörtum fræjum. Hvað er ég?", choices: ["Vatnsmelóna", "Egg", "Brauð"], correct: 0 },
                { key: 'r8', q: "Ég byrja sem hörð lítil gyllt korn í potti þar til popp-popp! Ég spring í hvíta, stökka bíó-bita! Hvað er ég?", choices: ["Ostur", "Súpa", "Poppkorn"], correct: 2 },
                { key: 'r9', q: "Ég er þunn, kringlótt og gyllt á pönnunni, ilma dásamlega og er best upprúlluð með sykri eða sultu! Hvað er ég?", choices: ["Pönnukaka", "Gulrót", "Egg"], correct: 0 }
              ],
              medium: [
                { key: 'm0', q: 'Ég á háls en ekkert höfuð, og þú hellir vatni úr mér. Hvað er ég?', choices: ['Flaska', 'Gíraffi', 'Hattur'], correct: 0 },
                { key: 'r1', q: 'Ég er gullið og sætt góðgæti sem býflugur búa til úr blómasafa. Hvað er ég?', choices: ['Salt', 'Hunang', 'Snjór'], correct: 1 },
                { key: 'r2', q: 'Ég á fjögur litrík vængi og flýg hljóðlega á milli blóma á sumrin. Hvað er ég?', choices: ['Fiðrildi', 'Hundur', 'Bíll'], correct: 0 },
                { key: 'm1', q: "Ég teygi mig hærra en girðingar með stór gyllt blöð og sný andlitinu alltaf á eftir sólinni. Hvað er ég?", choices: ["Sveppur", "Kögull", "Sólblóm"], correct: 2 },
                { key: 'm2', q: "Fyrst skín ég skærgulur í túninu en svo breytist ég í hvíta dúnkúlu sem þú blæst ósk út í bláinn. Hvað er ég?", choices: ["Fífill", "Rós", "Kaktus"], correct: 0 },
                { key: 'm3', q: "Ég narta í græn laufblöð þangað til ég spinn silkisvefnpoka og vakna með litaða vængi! Hver er ég?", choices: ["Könguló", "Fiðrildalirfa", "Froskur"], correct: 1 },
                { key: 'm4', q: "Kreistu skærgulu kinnarnar mínar og smakkaðu hressandi súran neista á tungunni. Hvað er ég?", choices: ["Mjólk", "Sykur", "Sítróna"], correct: 2 },
                { key: 'm5', q: "Brjóttu grænu úlpuna mína í sundur og sjáðu bústnar grænar kúlur raðast snyrtilega í röð. Hvað er ég?", choices: ["Gulrót", "Baunabelgur", "Tómatur"], correct: 1 },
                { key: 'm6', q: "Ég sit á eldavélinni fullur af vatni og flauta hátt um leið og drykkurinn er orðinn sjóðandi heitur! Hvað er ég?", choices: ["Bakki", "Skál", "Teketill"], correct: 2 },
                { key: 'm7', q: "Ýttu mjúkum brauðsneiðum ofan í rifurnar mínar og eftir smá stund skýt ég þeim stökkum og heitum upp! Hvað er ég?", choices: ["Brauðrist", "Skeið", "Krukka"], correct: 0 }
              ],
              hard: [
                { key: 'h0', q: 'Ég er lítil hvít fjársjóðskista sem verður að brjóta áður en hægt er að nota mig, en á enga læsingu. Hvað er ég?', choices: ['Egg', 'Kassi', 'Lás'], correct: 0 },
                { key: 'h1', q: 'Ég er léttur eins og fjöður, en jafnvel sterkasti maður getur ekki haldið mér lengi. Hvað er ég?', choices: ['Andardráttur', 'Hamarr', 'Fjall'], correct: 0 },
                { key: 'm0', q: 'Ég á háls en ekkert höfuð, og þú hellir vatni úr mér. Hvað er ég?', choices: ['Flaska', 'Gíraffi', 'Hattur'], correct: 0 },
                { key: 'h2', q: "Flettu af mér pappírsþunnu gylltu lögunum og passaðu þig — ég gæti látið þig tárfella í eldhúsinu! Hvað er ég?", choices: ["Laukur", "Hunang", "Smákaka"], correct: 0 },
                { key: 'h3', q: "Flettu þykkum appelsínugulum jakkanum mínum af og finndu sæta báta sem raðast í hring. Hvað er ég?", choices: ["Epli", "Appelsína", "Gulrót"], correct: 1 },
                { key: 'h4', q: "Leggðu mig djúpt í hlýja moldina með dropa af regni og út skýst lítill grænn sproti. Hvað er ég?", choices: ["Smásteinn", "Fræ", "Hnappur"], correct: 1 },
                { key: 'h5', q: "Ég ber stóra broddótta græna kórónu ofan á gylltum skráp sem geymir safaríka sætu. Hvað er ég?", choices: ["Rófa", "Kartafla", "Ananas"], correct: 2 },
                { key: 'h6', q: "Hristu loðnu brúnu kúluna mína eins og hristu til að heyra svalar mjólkuroldur skvettast inni! Hvað er ég?", choices: ["Epli", "Kókoshneta", "Laukur"], correct: 1 },
                { key: 'h7', q: "Ég kem úr upprúlluðum hlýjum trjáberki og gef snúðum og jólagraut sinn ljúffengasta kryddilm! Hvað er ég?", choices: ["Kanill", "Salt", "Mjólk"], correct: 0 },
                { key: 'h8', q: "Undir hvítum pappírsjakka fel ég marga litla rif-báta með sterkum kryddilmi sem gerir súpur ljúffengar! Hvað er ég?", choices: ["Sykur", "Jarðarber", "Hvítlaukur"], correct: 2 }
              ]
            },
            en: {
              easy: [
                { key: 'r0', q: 'I grow in gardens, have bright petals, and smell wonderful to bees. What am I?', choices: ['A Flower', 'A Stone', 'A Shoe'], correct: 0 },
                { key: 'r1', q: 'I am golden, sweet, and sticky, and busy bees make me from nectar. What am I?', choices: ['Salt', 'Honey', 'Snow'], correct: 1 },
                { key: 'r2', q: 'I flutter silently on four colorful wings from flower to flower in summer. What am I?', choices: ['A Butterfly', 'A Puppy', 'A Car'], correct: 0 },
                { key: 'r3', q: "I am bright ruby-red, wear my tiny golden seeds right on the outside, and taste sunny sweet! What am I?", choices: ["Bread", "A Strawberry", "An Onion"], correct: 1 },
                { key: 'r4', q: "Bite right into my crisp green or rosy skin and find sweet juicy fruit waiting inside! What am I?", choices: ["A Potato", "An Egg", "An Apple"], correct: 2 },
                { key: 'r5', q: "I grow on sunny low meadow bushes in tiny plump purple-blue berries yummy for pancakes! What am I?", choices: ["A Carrot", "A Blueberry", "An Onion"], correct: 1 },
                { key: 'r6', q: "Hundreds of busy fuzzy neighbors pack golden honey jars inside my cozy wax castle! What am I?", choices: ["A Doghouse", "A Beehive", "A Bird Nest"], correct: 1 },
                { key: 'r7', q: "Beneath my striped green summer jacket hides juicy rosy fruit dotted with black seeds! What am I?", choices: ["A Watermelon", "An Egg", "Bread"], correct: 0 },
                { key: 'r8', q: "I start as tiny hard golden kernels in a warm pot until pop-pop! I burst into fluffy crunchy movie snacks! What am I?", choices: ["Cheese", "Soup", "Popcorn"], correct: 2 },
                { key: 'r9', q: "Flip me high in a sizzling pan! I am flat, golden, smell sweet, and taste wonderful rolled with jam or syrup! What am I?", choices: ["A Pancake", "A Carrot", "An Egg"], correct: 0 }
              ],
              medium: [
                { key: 'm0', q: 'I have a neck, yet I have no head, and you pour water from me. What am I?', choices: ['A Bottle', 'A Giraffe', 'A Hat'], correct: 0 },
                { key: 'r1', q: 'I am golden, sweet, and sticky, and busy bees make me from nectar. What am I?', choices: ['Salt', 'Honey', 'Snow'], correct: 1 },
                { key: 'r2', q: 'I flutter silently on four colorful wings from flower to flower in summer. What am I?', choices: ['A Butterfly', 'A Puppy', 'A Car'], correct: 0 },
                { key: 'm1', q: "I tower above garden fences with giant golden petals and follow the sunshine across the sky! What am I?", choices: ["A Mushroom", "A Pinecone", "A Sunflower"], correct: 2 },
                { key: 'm2', q: "First I glow sunny yellow in grass, then turn into a fluffy white ball you blow for wishes! What am I?", choices: ["A Dandelion", "A Rose", "A Cactus"], correct: 0 },
                { key: 'm3', q: "I wiggle and nibble leaves before spinning a silky sleeping bag—then wake up with wings! What am I?", choices: ["A Spider", "A Caterpillar", "A Frog"], correct: 1 },
                { key: 'm4', q: "Give my bright sunny yellow cheeks a squeeze and taste a super-tingly sour sparkle! What am I?", choices: ["Milk", "Sugar", "A Lemon"], correct: 2 },
                { key: 'm5', q: "Snap open my cozy green pod-jacket and spot plump bright green marbles lined neatly in a row! What am I?", choices: ["A Carrot", "A Pea Pod", "A Tomato"], correct: 1 },
                { key: 'm6', q: "Fill my round belly with water, warm me up, and I whistle loud the moment boiling water is ready for tea! What am I?", choices: ["A Tray", "A Bowl", "A Teakettle"], correct: 2 },
                { key: 'm7', q: "Lower soft slices of bread into my warm slots and moments later I pop them back up crisp and golden! What am I?", choices: ["A Toaster", "A Spoon", "A Jar"], correct: 0 }
              ],
              hard: [
                { key: 'h0', q: 'I must be broken before you can use me, yet I have no lock or key. What am I?', choices: ['An Egg', 'A Box', 'A Lock'], correct: 0 },
                { key: 'h1', q: 'I am as light as a feather, yet even the strongest giant cannot hold me for long. What am I?', choices: ['Your Breath', 'A Hammer', 'A Mountain'], correct: 0 },
                { key: 'm0', q: 'I have a neck, yet I have no head, and you pour water from me. What am I?', choices: ['A Bottle', 'A Giraffe', 'A Hat'], correct: 0 },
                { key: 'h2', q: "Peel back my papery golden jackets and watch out—I just might make your eyes water! What am I?", choices: ["An Onion", "Honey", "A Cookie"], correct: 0 },
                { key: 'h3', q: "Zip off my bumpy citrus jacket and find sweet juicy segments tucked cozily side by side! What am I?", choices: ["An Apple", "An Orange", "A Carrot"], correct: 1 },
                { key: 'h4', q: "Tuck me snugly into warm damp garden soil with rain—and out pops a tiny green leaf! What am I?", choices: ["A Pebble", "A Seed", "A Button"], correct: 1 },
                { key: 'h5', q: "I wear a spiky leafy green crown atop bumpy golden armor guarding juicy sweetness! What am I?", choices: ["A Turnip", "A Potato", "A Pineapple"], correct: 2 },
                { key: 'h6', q: "Jiggle my fuzzy brown shell like a maraca to hear cool sweet milky waves splash inside! What am I?", choices: ["An Apple", "A Coconut", "An Onion"], correct: 1 },
                { key: 'h7', q: "I curl up from sweet fragrant tree bark and give warm rolls and porridge their coziest spicy aroma! What am I?", choices: ["Cinnamon", "Salt", "Milk"], correct: 0 },
                { key: 'h8', q: "Inside my crisp papery white bulb hide tiny savory cloves with a bold aroma that makes soups delicious! What am I?", choices: ["Sugar", "A Strawberry", "Garlic"], correct: 2 }
              ]
            },
            da: {
              easy: [
                { key: 'r0', q: 'Jeg vokser i haven, har smukke blade og dufter dejligt for bier. Hvad er jeg?', choices: ['En blomst', 'En sten', 'En sko'], correct: 0 },
                { key: 'r1', q: 'Jeg er gylden og sød, og flittige bier laver mig af nektar. Hvad er jeg?', choices: ['Salt', 'Honning', 'Sne'], correct: 1 },
                { key: 'r2', q: 'Jeg flagrer stille på fire farverige vinger fra blomst til blomst. Hvad er jeg?', choices: ['En sommerfugl', 'En hund', 'En bil'], correct: 0 },
                { key: 'r3', q: "Jeg er knaldrød, bærer mine små gyldne frø på ydersiden og smager af dejlig sommer! Hvad er jeg?", choices: ["Brød", "Et jordbær", "Et løg"], correct: 1 },
                { key: 'r4', q: "Bid i mit sprøde grønne eller røde skind og find saftig sødme gemt inden i! Hvad er jeg?", choices: ["En kartoffel", "Et æg", "Et æble"], correct: 2 },
                { key: 'r5', q: "Jeg vokser på solrige buske i små runde blå-lilla bær som smager skønt på pandekager! Hvad er jeg?", choices: ["En gulerod", "Et blåbær", "Et løg"], correct: 1 },
                { key: 'r6', q: "Hundredvis af travle summende naboer fylder gyldne honningkrukker i mit hyggelige voksslot! Hvad er jeg?", choices: ["Et hundehus", "En bikube", "En fuglerede"], correct: 1 },
                { key: 'r7', q: "Inde bag min grønstribede skal gemmer sig saftig rød frugt fyldt med små sorte kerner! Hvad er jeg?", choices: ["En vandmelon", "Et æg", "Brød"], correct: 0 },
                { key: 'r8', q: "Jeg begynder som små hårde gyldne kerner i en varm gryde indtil pop-pop! Så springer jeg ud som sprøde biografsnacks! Hvad er jeg?", choices: ["Ost", "Suppe", "Popcorn"], correct: 2 },
                { key: 'r9', q: "Vend mig højt på panden! Jeg er tynd, rund og gylden, dufter skønt og smager dejligt rullet med syltetøj! Hvad er jeg?", choices: ["En pandekage", "En gulerod", "Et æg"], correct: 0 }
              ],
              medium: [
                { key: 'm0', q: 'Jeg har en hals men intet hoved, og du hælder vand fra mig. Hvad er jeg?', choices: ['En flaske', 'En giraf', 'En hat'], correct: 0 },
                { key: 'r1', q: 'Jeg er gylden og sød, og flittige bier laver mig af nektar. Hvad er jeg?', choices: ['Salt', 'Honning', 'Sne'], correct: 1 },
                { key: 'r2', q: 'Jeg flagrer stille på fire farverige vinger fra blomst til blomst. Hvad er jeg?', choices: ['En sommerfugl', 'En hund', 'En bil'], correct: 0 },
                { key: 'm1', q: "Jeg rækker over havehegn med store gyldne blade og drejer ansigtet efter solen hele dagen! Hvad er jeg?", choices: ["En svamp", "En grankogle", "En solsikke"], correct: 2 },
                { key: 'm2', q: "Først lyser jeg solgul i græsset, så bliver jeg til en blød hvid fnugkugle du blæser ønsker på! Hvad er jeg?", choices: ["En mælkebøtte", "En rose", "En kaktus"], correct: 0 },
                { key: 'm3', q: "Jeg vrikker og spiser grønne blade før jeg spinder en silkepose og vågner op med vinger! Hvad er jeg?", choices: ["En edderkop", "En sommerfuglelarve", "En frø"], correct: 1 },
                { key: 'm4', q: "Klem mine solgule kinder og smag et sprudlende syrligt pift på tungen! Hvad er jeg?", choices: ["Mælk", "Sukker", "En citron"], correct: 2 },
                { key: 'm5', q: "Åbn min grønne jakke og find små runde grønne kugler stillet pænt op på rad og række! Hvad er jeg?", choices: ["En gulerod", "En ærtebælg", "En tomat"], correct: 1 },
                { key: 'm6', q: "Fyld min runde mave med vand, varm mig op, og jeg fløjter højt så snart vandet koger til te! Hvad er jeg?", choices: ["En bakke", "En skål", "En tekedel"], correct: 2 },
                { key: 'm7', q: "Tryk bløde skiver brød ned i mine riller, og et øjeblik senere skyder jeg dem sprøde og varme op igen! Hvad er jeg?", choices: ["En brødrister", "En ske", "Et glas"], correct: 0 }
              ],
              hard: [
                { key: 'h0', q: 'Jeg skal knækkes før du kan bruge mig, men jeg har ingen lås. Hvad er jeg?', choices: ['Et æg', 'En kasse', 'En lås'], correct: 0 },
                { key: 'h1', q: 'Jeg er let som en fjer, men selv den stærkeste kan ikke holde mig længe. Hvad er jeg?', choices: ['Dit åndedræt', 'En hammer', 'Et bjerg'], correct: 0 },
                { key: 'm0', q: 'Jeg har en hals men intet hoved, og du hælder vand fra mig. Hvad er jeg?', choices: ['En flaske', 'En giraf', 'En hat'], correct: 0 },
                { key: 'h2', q: "Pil mine tynde gyldne lag af et efter et — pas på, jeg kan få dine øjne til at løbe i vand! Hvad er jeg?", choices: ["Et løg", "Honning", "En småkage"], correct: 0 },
                { key: 'h3', q: "Kræng min tykke orange jakke af og find søde, saftige både pakket tæt sammen i en ring! Hvad er jeg?", choices: ["Et æble", "En appelsin", "En gulerod"], correct: 1 },
                { key: 'h4', q: "Put mig dybt i lun havejord med et skvæt regn, så titter et lille grønt skud frem! Hvad er jeg?", choices: ["En lille sten", "Et frø", "En knap"], correct: 1 },
                { key: 'h5', q: "Jeg bærer en pigget grøn kongekrone oven på gylden rustning fuld af saftig sødme! Hvad er jeg?", choices: ["En roe", "En kartoffel", "En ananas"], correct: 2 },
                { key: 'h6', q: "Ryst min lodne brune skal som en rasle for at høre kølige mælkebølger skvulpe indeni! Hvad er jeg?", choices: ["Et æble", "En kokosnød", "Et løg"], correct: 1 },
                { key: 'h7', q: "Jeg er rullet af sød, velduftende træbark og giver snegle og risengrød deres allerbedste krydrede duft! Hvad er jeg?", choices: ["Kanel", "Salt", "Mælk"], correct: 0 },
                { key: 'h8', q: "Inde under min tynde hvide papirsskal gemmer sig små stærke fed der dufter kraftigt og gør suppe dejlig! Hvad er jeg?", choices: ["Sukker", "Et jordbær", "Et hvidløg"], correct: 2 }
              ]
            }
          }
        }
      ];

      const CREATURE_FACTS = {
        cricket: {
          is: 'Engisprettur syngja með því að nudda vængjunum saman — og þær heyra með fótunum!',
          en: 'Crickets make music by rubbing their wings together—and they actually hear with their front legs!',
          da: 'Græshopper synger ved at gnide vingerne mod hinanden—og de hører faktisk med deres forben!'
        },
        frog: {
          is: 'Froskar geta stokkið yfir tuttugufalda eigin lengd og blása út hljóðbelg til að syngja hátt.',
          en: 'Frogs can leap over twenty times their body length and puff up a vocal sac to amplify their song!',
          da: 'Frøer kan hoppe over tyve gange deres egen længde og puster en kvækkepose op for at synge højt!'
        },
        chime: {
          is: 'Vindhörpur breyta ósýnilegum vindhviðum í hljóma svo hægt er að heyra úr hvaða átt vindurinn blæs.',
          en: 'Wind chimes turn invisible breezes into musical notes so you can hear which direction the wind is blowing!',
          da: 'Vindspil forvandler usynlige vindpust til musik, så man kan høre hvilken retning vinden blæser fra!'
        },
        owl: {
          is: 'Uglur eru með eyru í mismunandi hæð á höfðinu til að heyra nákvæmlega hvar hljóð koma frá í 3D!',
          en: 'Owls have ears at slightly different heights on their heads to pinpoint sounds in 3D—just like your headphones!',
          da: 'Ugler har ører i lidt forskellig højde på hovedet, så de kan høre præcis hvor lyde kommer fra i 3D!'
        },
        puffin: {
          is: 'Lundi getur haldið yfir tíu sílum í gogginum í einu og blakar vængjunum fjögur hundruð sinnum á mínútu!',
          en: 'Atlantic puffins can hold ten little fish in their colorful beaks at once and flap four hundred times a minute!',
          da: 'Lunder kan holde ti små fisk i deres farverige næb på én gang og baske fire hundrede gange i minuttet!'
        },
        fox: {
          is: 'Refir nota segulsvið jarðar til að reikna út hvar bráðin leynist undir djúpum snjó!',
          en: "Foxes can sense Earth's magnetic field to aim their leaps at mice hidden deep under snow!",
          da: 'Ræve bruger jordens magnetfelt til at høre og ramme mus dybt under sneen!'
        },
        bee: {
          is: 'Býflugur tala saman með því að dansa áttudans til að vísa vinkonum sínum á bestu blómin!',
          en: 'Honeybees share directions to the best flowers by performing a figure-eight waggle dance!',
          da: 'Honningbier fortæller vej til de bedste blomster ved at danse en særlig vrikkedans!'
        }
      };

      const MOVEMENT_HINTS = {"mv_hint_jump":{"is":"Prófaðu að hoppa upp í loftið!","en":"Try jumping up in the air!","da":"Prøv at hoppe op i luften!"},"mv_hint_steps":{"is":"Prófaðu að taka skref, eða stíga á staðnum!","en":"Try taking steps, or marching in place!","da":"Prøv at tage skridt, eller marchere på stedet!"},"mv_hint_left":{"is":"Úps, þetta var til hægri — prófaðu að snúa þér til vinstri!","en":"Oops, that was right — try turning left!","da":"Ups, det var til højre — prøv at dreje til venstre!"},"mv_hint_right":{"is":"Úps, þetta var til vinstri — prófaðu að snúa þér til hægri!","en":"Oops, that was left — try turning right!","da":"Ups, det var til venstre — prøv at dreje til højre!"},"mv_hint_try_left":{"is":"Prófaðu að snúa þér til vinstri!","en":"Try turning to your left!","da":"Prøv at dreje til venstre!"},"mv_hint_try_right":{"is":"Prófaðu að snúa þér til hægri!","en":"Try turning to your right!","da":"Prøv at dreje til højre!"},"mv_hint_more_jumps":{"is":"Flott! Hoppaðu aðeins oftar!","en":"Nice! Jump a few more times!","da":"Flot! Hop et par gange mere!"},"mv_hint_more_steps":{"is":"Flott! Taktu aðeins fleiri skref!","en":"Nice! Take a few more steps!","da":"Flot! Tag et par skridt mere!"},"mv_hint_more_left":{"is":"Vel gert! Snúðu þér aftur til vinstri!","en":"Great! Turn left again!","da":"Godt klaret! Drej til venstre igen!"},"mv_hint_more_right":{"is":"Vel gert! Snúðu þér aftur til hægri!","en":"Great! Turn right again!","da":"Godt klaret! Drej til højre igen!"}};

      const MOVEMENT_CHALLENGES = [{"id":"mv_e_j1","tier":"easy","action":"jump","targetCount":1,"calmSafe":false,"langs":{"is":"Hoppaðu einu sinni upp í loftið!","en":"Jump up in the air once!","da":"Hop op i luften én gang!"}},{"id":"mv_e_j2","tier":"easy","action":"jump","targetCount":1,"calmSafe":false,"langs":{"is":"Hoppaðu einu sinni eins og glaður froskur!","en":"Jump once like a happy frog!","da":"Hop én gang som en glad frø!"}},{"id":"mv_e_j3","tier":"easy","action":"jump","targetCount":2,"calmSafe":false,"langs":{"is":"Hoppaðu tvisvar! Einn, tveir!","en":"Jump two times! One, two!","da":"Hop to gange! En, to!"}},{"id":"mv_e_j4","tier":"easy","action":"jump","targetCount":2,"calmSafe":false,"langs":{"is":"Gerðu tvö lítil kanínuhopp!","en":"Do two little bunny hops!","da":"Lav to små kaninhop!"}},{"id":"mv_e_j5","tier":"easy","action":"jump","targetCount":3,"calmSafe":false,"langs":{"is":"Hoppaðu þrisvar sinnum! Einn, tveir, þrír!","en":"Jump three times! One, two, three!","da":"Hop tre gange! En, to, tre!"}},{"id":"mv_e_j6","tier":"easy","action":"jump","targetCount":3,"calmSafe":false,"langs":{"is":"Hoppaðu þrjú fjörug hopp til að fanga veruna!","en":"Do three bouncy jumps to catch the creature!","da":"Lav tre muntre hop for at fange væsnet!"}},{"id":"mv_e_s1","tier":"easy","action":"steps","targetCount":2,"calmSafe":true,"langs":{"is":"Taktu tvö skref — eða stígðu tvisvar á staðnum!","en":"Take two steps — or march twice in place!","da":"Tag to skridt — eller marchér to gange på stedet!"}},{"id":"mv_e_s2","tier":"easy","action":"steps","targetCount":2,"calmSafe":true,"langs":{"is":"Stígðu tvö stór fílaskref!","en":"Take two big elephant steps!","da":"Tag to store elefantskridt!"}},{"id":"mv_e_s3","tier":"easy","action":"steps","targetCount":3,"calmSafe":true,"langs":{"is":"Taktu þrjú skref — einn, tveir, þrír!","en":"Take three steps — one, two, three!","da":"Tag tre skridt — en, to, tre!"}},{"id":"mv_e_s4","tier":"easy","action":"steps","targetCount":3,"calmSafe":true,"langs":{"is":"Stígðu þrisvar á staðnum eins og lítil mörgæs!","en":"March three times in place like a little penguin!","da":"Marchér tre gange på stedet som en lille pingvin!"}},{"id":"mv_e_s5","tier":"easy","action":"steps","targetCount":4,"calmSafe":true,"langs":{"is":"Taktu fjögur skref — eða stígðu fjórum sinnum á staðnum!","en":"Take four steps — or march four times in place!","da":"Tag fire skridt — eller marchér fire gange på stedet!"}},{"id":"mv_e_s6","tier":"easy","action":"steps","targetCount":1,"calmSafe":true,"langs":{"is":"Taktu eitt öruggt skref!","en":"Take one steady step!","da":"Tag ét roligt skridt!"}},{"id":"mv_e_l1","tier":"easy","action":"turn_left","targetCount":1,"calmSafe":true,"langs":{"is":"Snúðu þér til vinstri!","en":"Turn to your left!","da":"Drej til venstre!"}},{"id":"mv_e_l2","tier":"easy","action":"turn_left","targetCount":1,"calmSafe":true,"langs":{"is":"Snúðu þér einu sinni til vinstri!","en":"Make one turn to your left!","da":"Drej én gang til venstre!"}},{"id":"mv_e_l3","tier":"easy","action":"turn_left","targetCount":1,"calmSafe":true,"langs":{"is":"Vinstri beygja! Snúðu þér til vinstri!","en":"Left turn! Turn to your left!","da":"Venstresving! Drej til venstre!"}},{"id":"mv_e_l4","tier":"easy","action":"turn_left","targetCount":2,"calmSafe":true,"langs":{"is":"Snúðu þér tvisvar til vinstri!","en":"Turn left two times!","da":"Drej til venstre to gange!"}},{"id":"mv_e_l5","tier":"easy","action":"turn_left","targetCount":1,"calmSafe":true,"langs":{"is":"Snúðu þér rólega til vinstri eins og ugla!","en":"Turn slowly to your left like an owl!","da":"Drej langsomt til venstre som en ugle!"}},{"id":"mv_e_l6","tier":"easy","action":"turn_left","targetCount":2,"calmSafe":true,"langs":{"is":"Gerðu tvær beygjur til vinstri — alla leið aftur á bak!","en":"Make two turns to your left — all the way behind you!","da":"Lav to sving til venstre — helt om bag dig!"}},{"id":"mv_e_r1","tier":"easy","action":"turn_right","targetCount":1,"calmSafe":true,"langs":{"is":"Snúðu þér til hægri!","en":"Turn to your right!","da":"Drej til højre!"}},{"id":"mv_e_r2","tier":"easy","action":"turn_right","targetCount":1,"calmSafe":true,"langs":{"is":"Snúðu þér einu sinni til hægri!","en":"Make one turn to your right!","da":"Drej én gang til højre!"}},{"id":"mv_e_r3","tier":"easy","action":"turn_right","targetCount":1,"calmSafe":true,"langs":{"is":"Hægri beygja! Snúðu þér til hægri!","en":"Right turn! Turn to your right!","da":"Højresving! Drej til højre!"}},{"id":"mv_e_r4","tier":"easy","action":"turn_right","targetCount":2,"calmSafe":true,"langs":{"is":"Snúðu þér tvisvar til hægri!","en":"Turn right two times!","da":"Drej til højre to gange!"}},{"id":"mv_e_r5","tier":"easy","action":"turn_right","targetCount":1,"calmSafe":true,"langs":{"is":"Snúðu þér rólega til hægri eins og refur!","en":"Turn slowly to your right like a fox!","da":"Drej langsomt til højre som en ræv!"}},{"id":"mv_e_r6","tier":"easy","action":"turn_right","targetCount":2,"calmSafe":true,"langs":{"is":"Gerðu tvær beygjur til hægri — alla leið aftur á bak!","en":"Make two turns to your right — all the way behind you!","da":"Lav to sving til højre — helt om bag dig!"}},{"id":"mv_m_j1","tier":"medium","action":"jump","targetCount":4,"calmSafe":false,"langs":{"is":"Hoppaðu jafn oft og hundur er með lappir!","en":"Jump the same number of times as a dog has legs!","da":"Hop lige så mange gange som en hund har ben!"}},{"id":"mv_m_j2","tier":"medium","action":"jump","targetCount":2,"calmSafe":false,"langs":{"is":"Hoppaðu jafn oft og fugl hefur vængi!","en":"Jump as many times as a bird has wings!","da":"Hop lige så mange gange som en fugl har vinger!"}},{"id":"mv_m_j3","tier":"medium","action":"jump","targetCount":1,"calmSafe":false,"langs":{"is":"Hvernig kemst froskur á milli tjarnarblaða án þess að ganga? Sýndu mér einu sinni!","en":"How does a frog cross between lily pads without walking? Show me once!","da":"Hvordan kommer en frø mellem åkandeblade uden at gå? Vis mig det én gang!"}},{"id":"mv_m_j4","tier":"medium","action":"jump","targetCount":3,"calmSafe":false,"langs":{"is":"Hoppaðu jafn oft og þríhyrningur hefur horn!","en":"Jump as many times as a triangle has corners!","da":"Hop lige så mange gange som en trekant har hjørner!"}},{"id":"mv_m_j5","tier":"medium","action":"jump","targetCount":2,"calmSafe":false,"langs":{"is":"Hoppaðu jafn oft og þú ert með fætur!","en":"Jump as many times as you have feet!","da":"Hop lige så mange gange som du har fødder!"}},{"id":"mv_m_j6","tier":"medium","action":"jump","targetCount":4,"calmSafe":false,"langs":{"is":"Hoppaðu jafn oft og bíll er með hjól!","en":"Jump as many times as a car has wheels!","da":"Hop lige så mange gange som en bil har hjul!"}},{"id":"mv_m_j7","tier":"medium","action":"jump","targetCount":1,"calmSafe":false,"langs":{"is":"Hoppaðu jafn oft og kisa er með rófu!","en":"Jump as many times as a cat has a tail!","da":"Hop lige så mange gange som en kat har en hale!"}},{"id":"mv_m_j8","tier":"medium","action":"jump","targetCount":3,"calmSafe":false,"langs":{"is":"Hoppaðu jafn oft og þríhjól er með hjól!","en":"Jump as many times as a tricycle has wheels!","da":"Hop lige så mange gange som en trehjulet cykel har hjul!"}},{"id":"mv_m_j9","tier":"medium","action":"jump","targetCount":2,"calmSafe":false,"langs":{"is":"Hoppaðu jafn oft og kanína hefur löng eyru!","en":"Jump as many times as a rabbit has long ears!","da":"Hop lige så mange gange som en kanin har lange ører!"}},{"id":"mv_m_s1","tier":"medium","action":"steps","targetCount":3,"calmSafe":true,"langs":{"is":"Taktu jafn mörg skref og þríhjól er með hjól!","en":"Take as many steps as a tricycle has wheels!","da":"Tag lige så mange skridt som en trehjulet cykel har hjul!"}},{"id":"mv_m_s2","tier":"medium","action":"steps","targetCount":4,"calmSafe":true,"langs":{"is":"Taktu jafn mörg skref og hestur er með fætur!","en":"Take as many steps as a horse has legs!","da":"Tag lige så mange skridt som en hest har ben!"}},{"id":"mv_m_s3","tier":"medium","action":"steps","targetCount":5,"calmSafe":true,"langs":{"is":"Taktu jafn mörg skref og fingur eru á einni hendi!","en":"Take as many steps as there are fingers on one hand!","da":"Tag lige så mange skridt som der er fingre på én hånd!"}},{"id":"mv_m_s4","tier":"medium","action":"steps","targetCount":2,"calmSafe":true,"langs":{"is":"Taktu jafn mörg skref og reiðhjól er með hjól!","en":"Take as many steps as a bicycle has wheels!","da":"Tag lige så mange skridt som en cykel har hjul!"}},{"id":"mv_m_s5","tier":"medium","action":"steps","targetCount":4,"calmSafe":true,"langs":{"is":"Taktu jafn mörg skref og stóll er venjulega með fætur!","en":"Take as many steps as a chair usually has legs!","da":"Tag lige så mange skridt som en stol normalt har ben!"}},{"id":"mv_m_s6","tier":"medium","action":"steps","targetCount":2,"calmSafe":true,"langs":{"is":"Taktu jafn mörg skref og þú ert með hendur!","en":"Take as many steps as you have hands!","da":"Tag lige så mange skridt som du har hænder!"}},{"id":"mv_m_s7","tier":"medium","action":"steps","targetCount":1,"calmSafe":true,"langs":{"is":"Taktu jafn mörg skref og þú ert með nef!","en":"Take as many steps as you have noses!","da":"Tag lige så mange skridt som du har næser!"}},{"id":"mv_m_s8","tier":"medium","action":"steps","targetCount":3,"calmSafe":true,"langs":{"is":"Taktu jafn mörg skref og birnirnir eru í ævintýrinu um Gullbrá!","en":"Take as many steps as there are bears in Goldilocks!","da":"Tag lige så mange skridt som der er bjørne i Guldlok!"}},{"id":"mv_m_s9","tier":"medium","action":"steps","targetCount":5,"calmSafe":true,"langs":{"is":"Taktu jafn mörg skref og tær eru á öðrum fætinum!","en":"Take as many steps as there are toes on one foot!","da":"Tag lige så mange skridt som der er tæer på én fod!"}},{"id":"mv_m_l1","tier":"medium","action":"turn_left","targetCount":2,"calmSafe":true,"langs":{"is":"Snúðu þér til vinstri jafn oft og hundur hefur eyru!","en":"Turn left the same number of times as a dog has ears!","da":"Drej til venstre lige så mange gange som en hund har ører!"}},{"id":"mv_m_l2","tier":"medium","action":"turn_left","targetCount":1,"calmSafe":true,"langs":{"is":"Snúðu þér til vinstri jafn oft og hundur er með skott!","en":"Turn left the same number of times as a dog has a tail!","da":"Drej til venstre lige så mange gange som en hund har en hale!"}},{"id":"mv_m_l3","tier":"medium","action":"turn_left","targetCount":1,"calmSafe":true,"langs":{"is":"Snúðu þér til vinstri jafn oft og fíll er með rana!","en":"Turn left as many times as an elephant has a trunk!","da":"Drej til venstre lige så mange gange som en elefant har en snabel!"}},{"id":"mv_m_l4","tier":"medium","action":"turn_left","targetCount":2,"calmSafe":true,"langs":{"is":"Snúðu þér til vinstri jafn oft og þú ert með olnboga!","en":"Turn left as many times as you have elbows!","da":"Drej til venstre lige så mange gange som du har albuer!"}},{"id":"mv_m_l5","tier":"medium","action":"turn_left","targetCount":1,"calmSafe":true,"langs":{"is":"Klukkan níu er á annarri hliðinni við þig — snúðu þér þangað einu sinni!","en":"Nine o'clock is on one side of you — turn toward it once!","da":"Klokken ni er på den ene side af dig — drej mod den én gang!"}},{"id":"mv_m_l6","tier":"medium","action":"turn_left","targetCount":2,"calmSafe":true,"langs":{"is":"Snúðu þér til vinstri jafn oft og reiðhjól er með pedala!","en":"Turn left as many times as a bicycle has pedals!","da":"Drej til venstre lige så mange gange som en cykel har pedaler!"}},{"id":"mv_m_l7","tier":"medium","action":"turn_left","targetCount":3,"calmSafe":true,"langs":{"is":"Snúðu þér til vinstri jafn oft og þríhyrningur hefur hliðar!","en":"Turn left as many times as a triangle has sides!","da":"Drej til venstre lige så mange gange som en trekant har sider!"}},{"id":"mv_m_l8","tier":"medium","action":"turn_left","targetCount":1,"calmSafe":true,"langs":{"is":"Snúðu þér til vinstri jafn oft og sólin er á himninum!","en":"Turn left as many times as there are suns in our sky!","da":"Drej til venstre lige så mange gange som der er sole på vores himmel!"}},{"id":"mv_m_l9","tier":"medium","action":"turn_left","targetCount":2,"calmSafe":true,"langs":{"is":"Snúðu þér til vinstri jafn oft og þú ert með þumalfingur!","en":"Turn left as many times as you have thumbs!","da":"Drej til venstre lige så mange gange som du har tommelfingre!"}},{"id":"mv_m_r1","tier":"medium","action":"turn_right","targetCount":2,"calmSafe":true,"langs":{"is":"Snúðu þér til hægri jafn oft og köttur hefur eyru!","en":"Turn right the same number of times as a cat has ears!","da":"Drej til højre lige så mange gange som en kat har ører!"}},{"id":"mv_m_r2","tier":"medium","action":"turn_right","targetCount":1,"calmSafe":true,"langs":{"is":"Snúðu þér til hægri jafn oft og þú ert með munn!","en":"Turn right as many times as you have a mouth!","da":"Drej til højre lige så mange gange som du har en mund!"}},{"id":"mv_m_r3","tier":"medium","action":"turn_right","targetCount":1,"calmSafe":true,"langs":{"is":"Klukkan þrjú er á annarri hliðinni við þig — snúðu þér þangað einu sinni!","en":"Three o'clock is on one side of you — turn toward it once!","da":"Klokken tre er på den ene side af dig — drej mod den én gang!"}},{"id":"mv_m_r4","tier":"medium","action":"turn_right","targetCount":2,"calmSafe":true,"langs":{"is":"Snúðu þér til hægri jafn oft og þú ert með hné!","en":"Turn right as many times as you have knees!","da":"Drej til højre lige så mange gange som du har knæ!"}},{"id":"mv_m_r5","tier":"medium","action":"turn_right","targetCount":1,"calmSafe":true,"langs":{"is":"Snúðu þér til hægri jafn oft og tunglið er á næturhimninum!","en":"Turn right as many times as there are moons orbiting Earth!","da":"Drej til højre lige så mange gange som Jorden har måner!"}},{"id":"mv_m_r6","tier":"medium","action":"turn_right","targetCount":2,"calmSafe":true,"langs":{"is":"Snúðu þér til hægri jafn oft og fugl hefur fætur!","en":"Turn right as many times as a bird has legs!","da":"Drej til højre lige så mange gange som en fugl har ben!"}},{"id":"mv_m_r7","tier":"medium","action":"turn_right","targetCount":3,"calmSafe":true,"langs":{"is":"Snúðu þér til hægri jafn oft og helstu máltíðirnar eru á dag: morgunmatur, hádegismatur og kvöldmatur!","en":"Turn right as many times as the main meals in a day: breakfast, lunch, and dinner!","da":"Drej til højre lige så mange gange som dagens hovedmåltider: morgenmad, frokost og aftensmad!"}},{"id":"mv_m_r8","tier":"medium","action":"turn_right","targetCount":1,"calmSafe":true,"langs":{"is":"Snúðu þér til hægri jafn oft og einhyrningur er með horn!","en":"Turn right as many times as a unicorn has a horn!","da":"Drej til højre lige så mange gange som en enhjørning har et horn!"}},{"id":"mv_m_r9","tier":"medium","action":"turn_right","targetCount":2,"calmSafe":true,"langs":{"is":"Snúðu þér til hægri jafn oft og dagar eru í helginni!","en":"Turn right as many times as there are days in a weekend!","da":"Drej til højre lige så mange gange som der er dage i en weekend!"}},{"id":"mv_h_j1","tier":"hard","action":"jump","targetCount":4,"calmSafe":false,"langs":{"is":"Hversu margar árstíðir eru í árinu? Hoppaðu jafn oft!","en":"How many seasons are in a year? Jump that many times!","da":"Hvor mange årstider er der på et år? Hop så mange gange!"}},{"id":"mv_h_j2","tier":"hard","action":"jump","targetCount":4,"calmSafe":false,"langs":{"is":"Hversu marga strengi hefur venjuleg fiðla? Hoppaðu jafn oft!","en":"How many strings does a standard violin have? Jump that many times!","da":"Hvor mange strenge har en almindelig violin? Hop så mange gange!"}},{"id":"mv_h_j3","tier":"hard","action":"jump","targetCount":3,"calmSafe":false,"langs":{"is":"Hversu mörg slög eru í einum takti í valsi? Hoppaðu jafn oft!","en":"How many beats are in a measure of a waltz? Jump that many times!","da":"Hvor mange slag er der i en valsetakt? Hop så mange gange!"}},{"id":"mv_h_j4","tier":"hard","action":"jump","targetCount":2,"calmSafe":false,"langs":{"is":"Hversu margir hljóðfæraleikarar eru í dúett? Hoppaðu jafn oft!","en":"How many musicians are in a duet? Jump that many times!","da":"Hvor mange musikere er der i en duet? Hop så mange gange!"}},{"id":"mv_h_j5","tier":"hard","action":"jump","targetCount":3,"calmSafe":false,"langs":{"is":"Hversu margir mánuðir eru í einum ársfjórðungi? Hoppaðu jafn oft!","en":"How many months are in a quarter of a year? Jump that many times!","da":"Hvor mange måneder er der i et kvartal? Hop så mange gange!"}},{"id":"mv_h_j6","tier":"hard","action":"jump","targetCount":4,"calmSafe":false,"langs":{"is":"Hversu margar eru höfuðáttirnar á áttavita? Hoppaðu jafn oft!","en":"How many cardinal directions are on a compass? Jump that many times!","da":"Hvor mange hovedverdenshjørner er der på et kompas? Hop så mange gange!"}},{"id":"mv_h_j7","tier":"hard","action":"jump","targetCount":2,"calmSafe":false,"langs":{"is":"Hversu marga helminga þarf til að gera einn heilan? Hoppaðu jafn oft!","en":"How many halves make one whole? Jump that many times!","da":"Hvor mange halve går der på én hel? Hop så mange gange!"}},{"id":"mv_h_j8","tier":"hard","action":"jump","targetCount":3,"calmSafe":false,"langs":{"is":"Hvað eru níu deilt með þremur? Hoppaðu jafn oft!","en":"What is nine divided by three? Jump that many times!","da":"Hvad er ni divideret med tre? Hop så mange gange!"}},{"id":"mv_h_s1","tier":"hard","action":"steps","targetCount":4,"calmSafe":true,"langs":{"is":"Hversu mörg horn hefur ferningur? Taktu jafn mörg skref!","en":"How many corners does a square have? Take that many steps!","da":"Hvor mange hjørner har et kvadrat? Tag så mange skridt!"}},{"id":"mv_h_s2","tier":"hard","action":"steps","targetCount":5,"calmSafe":true,"langs":{"is":"Hversu margir vinnudagar eru í venjulegri viku? Taktu jafn mörg skref!","en":"How many weekdays are in a standard week? Take that many steps!","da":"Hvor mange hverdage er der i en almindelig uge? Tag så mange skridt!"}},{"id":"mv_h_s3","tier":"hard","action":"steps","targetCount":4,"calmSafe":true,"langs":{"is":"Kónguló hefur átta fætur — dragðu fjóra frá og taktu jafn mörg skref!","en":"A spider has eight legs — subtract four and take that many steps!","da":"En edderkop har otte ben — træk fire fra og tag så mange skridt!"}},{"id":"mv_h_s4","tier":"hard","action":"steps","targetCount":3,"calmSafe":true,"langs":{"is":"Hversu margir spila saman í tríói? Taktu jafn mörg skref!","en":"How many players perform in a trio? Take that many steps!","da":"Hvor mange spiller sammen i en trio? Tag så mange skridt!"}},{"id":"mv_h_s5","tier":"hard","action":"steps","targetCount":5,"calmSafe":true,"langs":{"is":"Hversu mörg eru helstu skilningarvitin okkar? Taktu jafn mörg skref!","en":"How many main human senses are there? Take that many steps!","da":"Hvor mange hovedsanser har mennesket? Tag så mange skridt!"}},{"id":"mv_h_s6","tier":"hard","action":"steps","targetCount":4,"calmSafe":true,"langs":{"is":"Hversu margir spila saman í kvartett? Taktu jafn mörg skref!","en":"How many musicians perform in a quartet? Take that many steps!","da":"Hvor mange musikere spiller i en kvartet? Tag så mange skridt!"}},{"id":"mv_h_s7","tier":"hard","action":"steps","targetCount":3,"calmSafe":true,"langs":{"is":"Hvað eru tólf mínus níu? Taktu jafn mörg skref!","en":"What is twelve minus nine? Take that many steps!","da":"Hvad er tolv minus ni? Tag så mange skridt!"}},{"id":"mv_h_s8","tier":"hard","action":"steps","targetCount":2,"calmSafe":true,"langs":{"is":"Hversu margar hliðar hefur ein mynt? Taktu jafn mörg skref!","en":"How many faces does a coin have? Take that many steps!","da":"Hvor mange sider har en mønt? Tag så mange skridt!"}},{"id":"mv_h_l1","tier":"hard","action":"turn_left","targetCount":1,"calmSafe":true,"langs":{"is":"Ef þú horfir í norður, þá er vestur á annarri hliðinni við þig — snúðu þér í vestur einu sinni!","en":"If you face north, west is to one side — turn toward west once!","da":"Hvis du kigger mod nord, ligger vest til den ene side — drej mod vest én gang!"}},{"id":"mv_h_l2","tier":"hard","action":"turn_left","targetCount":2,"calmSafe":true,"langs":{"is":"Þú horfir á klukkan tólf — snúðu þér rangsælis í fjórðungsbeygjum þar til þú horfir á klukkan sex!","en":"Facing twelve o'clock, make quarter-turns counterclockwise until you face six o'clock!","da":"Du kigger mod klokken tolv — drej mod uret i kvartsving indtil du kigger mod klokken seks!"}},{"id":"mv_h_l3","tier":"hard","action":"turn_left","targetCount":1,"calmSafe":true,"langs":{"is":"Snúðu þér níutíu gráður rangsælis!","en":"Turn ninety degrees counterclockwise!","da":"Drej halvfems grader mod uret!"}},{"id":"mv_h_l4","tier":"hard","action":"turn_left","targetCount":2,"calmSafe":true,"langs":{"is":"Snúðu þér til vinstri jafn oft og pólar eru á jörðinni!","en":"Turn left as many times as Earth has geographic poles!","da":"Drej til venstre lige så mange gange som Jorden har poler!"}},{"id":"mv_h_l5","tier":"hard","action":"turn_left","targetCount":3,"calmSafe":true,"langs":{"is":"Snúðu þér til vinstri jafn oft og nótur eru í einföldum þríhljómi!","en":"Turn left as many times as there are notes in a musical triad!","da":"Drej til venstre lige så mange gange som der er toner i en treklang!"}},{"id":"mv_h_l6","tier":"hard","action":"turn_left","targetCount":1,"calmSafe":true,"langs":{"is":"Ef þú horfir á klukkan þrjú og snýrð þér á klukkan tólf — í hvora áttina snýrðu þér? Gerðu það einu sinni!","en":"Facing three o'clock, which way do you turn to face twelve? Do it once!","da":"Du kigger mod klokken tre — hvilken vej drejer du for at kigge mod klokken tolv? Gør det én gang!"}},{"id":"mv_h_l7","tier":"hard","action":"turn_left","targetCount":2,"calmSafe":true,"langs":{"is":"Hversu margar fjórðungsbeygjur gera hálfan hring? Snúðu þér jafn oft rangsælis!","en":"How many quarter-turns make a half-circle? Turn counterclockwise that many times!","da":"Hvor mange kvartsving giver en halvcirkel? Drej mod uret så mange gange!"}},{"id":"mv_h_r1","tier":"hard","action":"turn_right","targetCount":1,"calmSafe":true,"langs":{"is":"Ef þú horfir í norður, þá rís sólin í austri á annarri hliðinni við þig — snúðu þér í austur einu sinni!","en":"If you face north, east is to one side — turn toward east once!","da":"Hvis du kigger mod nord, ligger øst til den ene side — drej mod øst én gang!"}},{"id":"mv_h_r2","tier":"hard","action":"turn_right","targetCount":2,"calmSafe":true,"langs":{"is":"Þú horfir á klukkan tólf — snúðu þér réttsælis í fjórðungsbeygjum þar til þú horfir á klukkan sex!","en":"Facing twelve o'clock, make quarter-turns clockwise until you face six o'clock!","da":"Du kigger mod klokken tolv — drej med uret i kvartsving indtil du kigger mod klokken seks!"}},{"id":"mv_h_r3","tier":"hard","action":"turn_right","targetCount":1,"calmSafe":true,"langs":{"is":"Snúðu þér níutíu gráður réttsælis!","en":"Turn ninety degrees clockwise!","da":"Drej halvfems grader med uret!"}},{"id":"mv_h_r4","tier":"hard","action":"turn_right","targetCount":2,"calmSafe":true,"langs":{"is":"Hversu margar hendur eru á venjulegri úrskífu, klukkustunda- og mínútuvísir? Snúðu þér jafn oft til hægri!","en":"How many main hands does an analog clock have, hour and minute? Turn right that many times!","da":"Hvor mange hovedvisere har et klassisk ur, time- og minutviser? Drej til højre så mange gange!"}},{"id":"mv_h_r5","tier":"hard","action":"turn_right","targetCount":3,"calmSafe":true,"langs":{"is":"Hvað eru fimm mínus tveir? Snúðu þér jafn oft til hægri!","en":"What is five minus two? Turn right that many times!","da":"Hvad er fem minus to? Drej til højre så mange gange!"}},{"id":"mv_h_r6","tier":"hard","action":"turn_right","targetCount":1,"calmSafe":true,"langs":{"is":"Ef þú horfir á klukkan níu og snýrð þér á klukkan tólf — í hvora áttina snýrðu þér? Gerðu það einu sinni!","en":"Facing nine o'clock, which way do you turn to face twelve? Do it once!","da":"Du kigger mod klokken ni — hvilken vej drejer du for at kigge mod klokken tolv? Gør det én gang!"}},{"id":"mv_h_r7","tier":"hard","action":"turn_right","targetCount":2,"calmSafe":true,"langs":{"is":"Hversu margar fjórðungsbeygjur gera hálfan hring? Snúðu þér jafn oft réttsælis!","en":"How many quarter-turns make a half-circle? Turn clockwise that many times!","da":"Hvor mange kvartsving giver en halvcirkel? Drej med uret så mange gange!"}}];

      const STORYBOOK_CHAPTERS = [
        {
          id: 'ch1',
          need: 1,
          title: { is: '1. kafli — Hvíslhliðið', en: 'Chapter 1 — The Whispering Portal', da: 'Kapitel 1 — Den hviskende portal' },
          text: {
            is: 'Þegar fyrsti vinurinn þinn komst heim um Ævintýrahliðið kviknaði hlý ljóskerjalukt við stíginn inn í Ævintýraland.',
            en: 'When your very first friend crossed the Fairytale Portal, a warm golden lantern flickered to life along the meadow path.',
            da: 'Da din allerførste ven kom hjem gennem Eventyrporten, tændtes en varm gylden lanterne langs stien ind i Eventyrland.'
          }
        },
        {
          id: 'ch2',
          need: 3,
          title: { is: '2. kafli — Sönglækurinn', en: 'Chapter 2 — The Singing Brook', da: 'Kapitel 2 — Den syngende bæk' },
          text: {
            is: 'Með þrjá vini heima í dalnum byrjaði lækurinn aftur að syngja mjúkt lag sem vísar týndum verum heim.',
            en: 'With three friends safely home in the valley, the willow brook began to hum again, guiding lost creatures from afar.',
            da: 'Med tre venner trygt hjemme i dalen begyndte bækken igen at nynne en blid melodi, der viser vej hjem.'
          }
        },
        {
          id: 'ch3',
          need: 5,
          title: { is: '3. kafli — Ljóskerjalundurinn', en: 'Chapter 3 — The Lantern Grove', da: 'Kapitel 3 — Lanternelunden' },
          text: {
            is: 'Fimm vinir safnast saman undir glóandi birkitrjánum og segja sögur af hugrökku hlustandanum sem fann þá.',
            en: 'Five rescued companions gathered beneath the glowing birch trees, sharing stories of the brave listener who found them.',
            da: 'Fem reddede venner samledes under de lysende birketræer og fortalte historier om den modige lytter, der fandt dem.'
          }
        },
        {
          id: 'ch4',
          need: 8,
          title: { is: '4. kafli — Stjörnubrúin', en: 'Chapter 4 — The Starlight Bridge', da: 'Kapitel 4 — Stjernebroen' },
          text: {
            is: 'Átta töfraverur byggja brú úr gullnum bjöllum yfir Ævintýradalinn svo allar raddir rati heim.',
            en: 'Eight magical friends built a bridge of golden chimes across Fairytale Valley so every voice could find its way home.',
            da: 'Otte magiske venner byggede en bro af gyldne klokker over Eventyrdalen, så hver eneste stemme kan finde hjem.'
          }
        },
        {
          id: 'ch5',
          need: 12,
          title: { is: '5. kafli — Stóri kórinn í Ævintýralandi', en: 'Chapter 5 — The Grand Chorus', da: 'Kapitel 5 — Det store kor i Eventyrland' },
          text: {
            is: 'Tólf bjarganir hafa fullkomnað hringinn! Allar verurnar syngja saman í þakklæti til meistarans í Hljóðleit.',
            en: 'Twelve rescues completed the circle! All the creatures sang together in harmony, thanking their master SoundSeeker.',
            da: 'Tolv redninger fuldendte cirklen! Alle væsnerne sang sammen i harmoni som tak til mesteren i Lydjagt.'
          }
        }
      ];

      const OSM_PRESETS = {
        klambratun: { lat: 64.1381, lon: -21.9144 },
        laugardalur: { lat: 64.1422, lon: -21.8780 },
        tjornin: { lat: 64.1424, lon: -21.9422 },
        vedurstofuhaed: { lat: 64.1277, lon: -21.9045 },
        raudavatn: { lat: 64.1145, lon: -21.7636, radiusM: 3000, hasOfflinePaths: true },
        oskjuhlid: { lat: 64.1292, lon: -21.9190, radiusM: 3000, hasOfflinePaths: true }
      };

      const SOUND_CATEGORIES = [
        { id: 'essential', lessonIds: ['creature_call', 'alignment_chime', 'near_chirp', 'catch_fanfare', 'home_guidance', 'boundary_warn'] },
        { id: 'creatures', isCreatureLibrary: true, lessonIds: [] },
        { id: 'finding', lessonIds: ['alignment_chime', 'near_chirp', 'beckon_chime', 'scurry_sound', 'respawn_chime'] },
        { id: 'home_portal', lessonIds: ['home_anchor', 'home_guidance', 'portal_beacon', 'portal_delivered', 'home_checkin'] },
        { id: 'movement', lessonIds: ['footstep_tick', 'compass_tick', 'movement_step', 'movement_mismatch', 'headset_ack'] },
        { id: 'warnings', lessonIds: ['boundary_warn', 'off_trail_warn', 'gps_lost_demo', 'gps_recovered_demo', 'turn_ahead_warn', 'trail_end_chime', 'timer_tick'] },
        { id: 'rewards', lessonIds: ['catch_fanfare', 'level_up_fanfare', 'portal_delivered'] },
        { id: 'outdoor_trail', lessonIds: ['turn_ahead_warn', 'trail_end_chime', 'room_corner', 'room_finish'] }
      ];

      const SOUND_LESSONS = [
        { id: 'creature_call', category: 'essential', soundType: 'creature', creatureId: 'cricket', relatedSkill: 'find_direction' },
        { id: 'alignment_chime', category: 'essential', soundType: 'pack', fn: 'playAlignmentChime', relatedSkill: 'turn_to_sound' },
        { id: 'near_chirp', category: 'essential', soundType: 'pack', fn: 'playNearExcitementChirp', relatedSkill: 'walk_to_sound' },
        { id: 'catch_fanfare', category: 'essential', soundType: 'pack', fn: 'playCelebrationFanfare', relatedSkill: 'practice_adventure' },
        { id: 'home_guidance', category: 'home_portal', soundType: 'home_beacon', relatedSkill: 'find_home' },
        { id: 'boundary_warn', category: 'warnings', soundType: 'pack', fn: 'playBoundaryRustle', relatedSkill: null, isSafety: true },
        { id: 'beckon_chime', category: 'finding', soundType: 'pack', fn: 'playBeckonChime', relatedSkill: 'walk_to_sound' },
        { id: 'scurry_sound', category: 'finding', soundType: 'pack', fn: 'playScurrySound', relatedSkill: 'turn_to_sound' },
        { id: 'respawn_chime', category: 'finding', soundType: 'pack', fn: 'playRespawnChime', relatedSkill: 'find_direction' },
        { id: 'home_anchor', category: 'home_portal', soundType: 'home_brook', relatedSkill: 'find_home' },
        { id: 'portal_beacon', category: 'home_portal', soundType: 'portal_beacon', relatedSkill: 'find_home' },
        { id: 'portal_delivered', category: 'home_portal', soundType: 'pack', fn: 'playFairytalePortalOpenFanfare', relatedSkill: 'practice_adventure' },
        { id: 'home_checkin', category: 'home_portal', soundType: 'pack', fn: 'playHomeCheckInChime', relatedSkill: 'find_home' },
        { id: 'footstep_tick', category: 'movement', soundType: 'pack', fn: 'playFootstepSound', relatedSkill: 'walk_to_sound' },
        { id: 'compass_tick', category: 'movement', soundType: 'pack', fn: 'playCompassTick', relatedSkill: 'turn_to_sound' },
        { id: 'movement_step', category: 'movement', soundType: 'pack', fn: 'playMovementStepNote', args: [2], relatedSkill: 'movement_practice' },
        { id: 'movement_mismatch', category: 'movement', soundType: 'pack', fn: 'playMovementMismatchTone', relatedSkill: 'movement_practice' },
        { id: 'headset_ack', category: 'movement', soundType: 'pack', fn: 'playHeadsetAck', args: ['confirm'], relatedSkill: 'turn_to_sound' },
        { id: 'off_trail_warn', category: 'warnings', soundType: 'pack', fn: 'playBoundaryRustle', relatedSkill: null, isSafety: true },
        { id: 'gps_lost_demo', category: 'warnings', soundType: 'spoken_demo', demoKey: 'gps_lost', relatedSkill: null, isSafety: true },
        { id: 'gps_recovered_demo', category: 'warnings', soundType: 'spoken_demo', demoKey: 'gps_recovered', relatedSkill: null, isSafety: true },
        { id: 'turn_ahead_warn', category: 'warnings', soundType: 'pack', fn: 'playLinearTurnAheadChime', args: [true], relatedSkill: 'clock_directions', isSafety: true },
        { id: 'trail_end_chime', category: 'warnings', soundType: 'pack', fn: 'playLinearEndChime', relatedSkill: null, isSafety: true },
        { id: 'timer_tick', category: 'warnings', soundType: 'pack', fn: 'playTimerTick', relatedSkill: null, isSafety: true },
        { id: 'level_up_fanfare', category: 'rewards', soundType: 'pack', fn: 'playLevelUpFanfare', relatedSkill: 'practice_adventure' },
        { id: 'room_corner', category: 'outdoor_trail', soundType: 'pack', fn: 'playRoomCornerChime', relatedSkill: 'walk_to_sound' },
        { id: 'room_finish', category: 'outdoor_trail', soundType: 'pack', fn: 'playRoomFinishChord', relatedSkill: 'walk_to_sound' }
      ];

      const SOUND_QUIZ_ITEMS = [
        { id: 'q_align', lessonId: 'alignment_chime', tier: 1, distractors: ['home_guidance', 'scurry_sound'] },
        { id: 'q_near', lessonId: 'near_chirp', tier: 1, distractors: ['boundary_warn', 'catch_fanfare'] },
        { id: 'q_catch', lessonId: 'catch_fanfare', tier: 1, distractors: ['movement_mismatch', 'boundary_warn'] },
        { id: 'q_home', lessonId: 'home_guidance', tier: 1, distractors: ['alignment_chime', 'beckon_chime'] },
        { id: 'q_boundary', lessonId: 'boundary_warn', tier: 1, distractors: ['near_chirp', 'catch_fanfare'] },
        { id: 'q_portal', lessonId: 'portal_beacon', tier: 2, distractors: ['home_anchor', 'trail_end_chime'] },
        { id: 'q_beckon', lessonId: 'beckon_chime', tier: 2, distractors: ['trail_end_chime', 'scurry_sound'] },
        { id: 'q_trail_end', lessonId: 'trail_end_chime', tier: 2, distractors: ['beckon_chime', 'turn_ahead_warn'] },
        { id: 'q_mismatch', lessonId: 'movement_mismatch', tier: 2, distractors: ['movement_step', 'alignment_chime'] },
        { id: 'q_level', lessonId: 'level_up_fanfare', tier: 2, distractors: ['portal_delivered', 'respawn_chime'] }
      ];

      const PRACTICE_EXERCISES = [
        { id: 'find_direction', order: 1, requiresWalking: false, relatedSound: 'creature_call' },
        { id: 'turn_to_sound', order: 2, requiresWalking: false, relatedSound: 'alignment_chime' },
        { id: 'clock_directions', order: 3, requiresWalking: false, relatedSound: 'alignment_chime' },
        { id: 'near_far', order: 4, requiresWalking: false, relatedSound: 'creature_call' },
        { id: 'walk_to_sound', order: 5, requiresWalking: true, relatedSound: 'near_chirp' },
        { id: 'find_home', order: 6, requiresWalking: true, relatedSound: 'home_guidance' },
        { id: 'spatial_memory', order: 7, requiresWalking: false, relatedSound: 'creature_call' },
        { id: 'selective_listening', order: 8, requiresWalking: false, relatedSound: 'creature_call' },
        { id: 'movement_practice', order: 9, requiresWalking: false, relatedSound: 'movement_step' },
        { id: 'practice_adventure', order: 10, requiresWalking: true, relatedSound: 'portal_beacon' }
      ];

  const DEFAULT_COLLECTION_ID = 'core';

  function getCreatureById(id, catalog) {
    const list = Array.isArray(catalog) ? catalog : CREATURES;
    if (!id) return null;
    for (let i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) return list[i];
    }
    return null;
  }

  function getEligibleCreatures(catalog, opts) {
    const list = Array.isArray(catalog) ? catalog : CREATURES;
    const cfg = (opts && typeof opts === 'object') ? opts : {};
    const enabled = Array.isArray(cfg.enabledCollections) && cfg.enabledCollections.length
      ? new Set(cfg.enabledCollections)
      : null;
    return list.filter((c) => {
      if (!c || !c.id) return false;
      if (c.status === 'draft' && !cfg.includeDrafts) return false;
      if (enabled) {
        const colId = c.collection || DEFAULT_COLLECTION_ID;
        if (!enabled.has(colId)) return false;
      }
      return true;
    });
  }

  var api = {
    CREATURES: CREATURES,
    CREATURE_FACTS: CREATURE_FACTS,
    DEFAULT_COLLECTION_ID: DEFAULT_COLLECTION_ID,
    getCreatureById: getCreatureById,
    getEligibleCreatures: getEligibleCreatures,
    MOVEMENT_HINTS: MOVEMENT_HINTS,
    MOVEMENT_CHALLENGES: MOVEMENT_CHALLENGES,
    STORYBOOK_CHAPTERS: STORYBOOK_CHAPTERS,
    OSM_PRESETS: OSM_PRESETS,
    SOUND_CATEGORIES: SOUND_CATEGORIES,
    SOUND_LESSONS: SOUND_LESSONS,
    SOUND_QUIZ_ITEMS: SOUND_QUIZ_ITEMS,
    PRACTICE_EXERCISES: PRACTICE_EXERCISES
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.HljodleitContent = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this));
