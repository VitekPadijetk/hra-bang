# Velká vlaková loupež (The Great Train Robbery)

> Vytaženo z `CLAUDE.md`, aby se to nenačítalo do každé session. Konvence, mapa souborů a pravidlo „nejdřív doběhne efekt zahrané karty" zůstávají tam.
> Implementační plán (infrastruktura §2, karty §4, postavy §5, fáze V0–V8, rozhodnutí R1–R26, co se v které fázi odchýlilo): [docs/vlakova-loupez-plan.md](../vlakova-loupez-plan.md).
> Pravidlový podklad (texty 16 vagonů, 13 stanic, lokomotivy, 16 hracích karet a 8 postav, česká a mezinárodní upřesnění, rozdíly vydání): [docs/vlakova-loupez.md](../vlakova-loupez.md).

## Stav a rozhodnutí

**Hotové je celé rozšíření (fáze V0–V8)**: vlak, všech 13 stanic, lokomotiva (Ironhorse /
Leland), všech 16 vagonů, všech 16 hracích karet (14 druhů) i 8 postav má efekt, bot je umí
hrát a rozšíření jde zapnout v menu jako každé jiné (`MENU_EXPANSIONS`, klíč
`vlakova_loupez`). Že nápověda sedí s `GTR_CARDS_READY`/`GTR_READY`, hlídá test „V8"
v `test/gtr.setup.test.js`. Oba seznamy jsou dnes celé a zůstávají jen jako pojistka.

- **Vydání: české ve znění Dynamite Boxu** (R1) – s výjimkou cen dvou stanic,
  ty jdou podle českých artů: Yooma = `TWO_ANY`, Virginian City = `LOW` (rozhodl uživatel);
  strana lokomotivy se volí **sejmutím** (♣/♠ →
  Ironhorse). Rozhodnutí R1–R26 jsou v plánu §10; ta, na která se narazí nejčastěji, jsou
  níž u jednotlivých mechanismů.
- **Rozhodnutí uživatele:** Osobní vůz smí vzít kartu i od sebe; stanice se v kódu jmenují
  **svým jménem**, ne cenou (`boom_town`…, cenu nese `cost`); výchozí vzhled je na PC „celý
  stůl", na mobilu kompaktní (R23).
- **Art je dodaný celý** (hrací karty `assets/card_art/velka_vlakova_loupez/`, vagony,
  lokomotiva a stanice `assets/velka_vlakova_loupez_cards/{carriages,trains,stations}/`,
  ruby `assets/other_cards/velka_vlakova_loupez/`, portréty `assets/characters/063–070.webp`,
  značka `assets/card_marks/velka_vlakova_loupez.webp`). Karta s `art: null` by se upekla
  jako štítek (`buildGtrTextures`, view/train.js). Prázdná stanice `empty_station.webp` se
  nepoužívá (plán §9).

**Jména:** klíč `vlakova_loupez`, prefix **`gtr`/`GTR_`** – nikdy `train*` pro pole stavu,
`ghost*` (= duch Města duchů), `station*` bez prefixu ani `store*` (Hokynářství). Soubory
`logic/trainRobbery.js` (mixin), `core/trainRobbery.js` (zrcadlo + registr fází),
`core/trainAnim.js` (časování), `view/train.js` (stůl a okna). Data
`cards.vlakova_loupez.json` = `{ cards (id 1000–1015), railcars (1100–1115), locomotive
(1199), stations (13) }`, postavy id 63–70 (`TRAIN_CHARACTERS`). **Hrací karta
Nejhledanější se pozná jen přes `effect` (`GTR_MOST_WANTED`)** – jmenuje se stejně jako
mini-rozšíření.

## Vlak (V0–V2)

- **Stav:** `gtrStations` (N odkrytých, N = počet hráčů při startu, `gtrStationCount` se
  nemění – R4), `gtrStationPile` (zbytek, tajné pořadí), `gtrTrain = { pos, cars, loco }`,
  balíček vagonů `deck.railcars`, rozjetá konečná `pendingGtrEotl`, dávka animací `_gtrAnim`.
- **Dvojice stanice–vagon se počítá, nepamatuje**: `gtrCarStation(state, i) = pos − 1 − i`
  (záporné = vagon čeká vlevo od trati), inverze `gtrPairedCar`. Nemůže se rozjet.
- **Jediná cesta posunu je `_gtrAdvance(steps, ctx)`** – šerif, posun zdarma, Zippy Roy,
  Příští stanice, Plnou parou vpřed. `pos` nikdy nepřeleze N (víc kroků se zarazí na
  konečné). Po posunu, který nekončí na konečné, zařadí Shade O'Connora (`_gtrShadeQueue`).
- **Šerifův posun je krok 4 krokovače startu tahu** (`_gtrSheriffAdvance` v `_runBeginTurn`,
  logic/highNoon.js) – hned po odkrytí události a platnosti schopností, před okamžitými
  efekty událostí a sejmutím (R2; tabulka kroků je v
  [fistful-udalosti.md](fistful-udalosti.md)). „Šerifa" určuje `_eventFlipperIdx()` (hra
  pro 3, vyřazený šerif). **Na tahu navíc se vlak neposouvá** (`_extraTurn`, R3 – Vendeta,
  Expresní vůz).

## Hromádky: vagon nikdy do odhozu ani do ruky (V0–V1)

- **Balíček vagonů jen přes `Deck`**: `drawRailcar`, `railcarToBottom`, `reshuffleRailcars`.
  **`Deck.discard` vagon sám přesměruje pod balíček vagonů** – je to jediný trychtýř každého
  odhozu (Cat Balou, Rvačka, platba, použití, pozůstalost…), takže `discardTop()`
  /`takeFromDiscard()` vagon nikdy neuvidí (Pedro Ramirez, Pytel peněz, Dobytčák).
  Doplňování vlaku na 3 vagony je synchronní přes háček `Deck._onRailcar` → `_gtrRefill`
  (průběžně, R6).
- **Odložený vagon leží dole LÍCEM NAHORU** (`card._gtrFaceUp`, rozhodl uživatel podle
  vybavení Zlaté horečky; pravidla ho dávají lícem dolů). Jakmile je lícový vagon navrchu,
  `drawRailcar` celý balíček otočí a zamíchá (`reshuffleRailcars` příznak shodí). Pole zůstává jedno, `railcars[0]` je pořád spodek.
- **Konečná míchá všechno** (podle pravidel, rozhodl uživatel 2026-12-25; ruší hlášení 121):
  `_gtrRestart` zamíchá všechny stanice i všechny vagony z vlaku a z balíčku (ne ty před
  hráči) a rozdá z vrchu. V `gtr_restart` je proto `stShuffle` / `carShuffle` vždy 0
  (míchá se před první kartou). Mezi konečnými platí `_gtrFaceUp` výš, míchání při
  doplnění nese `refillShuffle` v `gtr_take`.
- **Krádež bere vagon na stůl, ne do ruky**: hlavní cesty (Panika/Ragtime/Krytý vůz
  v `resolveCardSelection`, Pat Brennan, Vulture Sam, Squaw, Osobní vůz) volají
  **`_gtrTake(p, card)`** místo `hand.push`, animace dostane `toBoard: true`.
- **Vyložení vagonu má jedinou cestu `_gtrPlaceCar`** (braní, Salonní vůz, krádež, předání);
  kdo smí co dostat, říká `gtrCarSeatOk` (core).
- **Pojistka `_gtrNormalize`** v `beforeBroadcast` (server/anim.js) vagon, který přesto
  skončil v ruce, vyloží a zaloguje chybu. Je to záchranná síť, ne řešení – zátěž hlídá,
  že v ruce ani v odhozu vagon nikdy není.

## Braní a platba (V1)

- **Akce `gtr_take { carIdx, advance, pay, placeOn, mode }` je jedna a atomická** – posun
  zdarma a vzetí jdou v jedné zprávě (kdo posune, MUSÍ vzít; nic se mezi ně nevloží).
  `mode`: `pay` (běžné), `water` (Vodojem: libovolný vagon, zdarma, bez posunu, mimo limit),
  `sancho` (zdarma, posun smí, do limitu se počítá), `eotl` (šance na konečné).
  Provádí `takeRailcar`.
- **Limit 1×/tah** (`gtrTakeLimitOk`, `p._gtrTakes = { turn, n }`), Benny Brawler bez limitu;
  posun zdarma 1×/tah i pro Bennyho (`gtrFreeAdvanceOk`, `_gtrFreeAdvTurn`).
- **Platbu ověřuje `gtrPayOk`** (server, klient i bot): přesně `CardType` (Calamity Janet
  smí zaměnit BANG!/Vedle!, **Elena Fuente ne**, Kaktus ani K zemi! ne – R8), barva přes
  **`_effSuit`**, `HIGH`/`LOW` podle hodnoty, `BLUE` přes `isBlueCard` (vagon ano,
  Nebezpečná ne), `TWO_ANY` = 2 karty, `LIFE` (Tombrock) = ztráta života přes
  **`_afterLifeLost`**, ne `handleDamage` a ne brána Obětavého skoku (R9). Platí se z ruky
  i zpředu, **vybavení Zlaté horečky ne**. Platba jde `_gtrPay`.
- Po vzetí `_processSpecialQueue()` – Suzy, která zaplatila poslední kartou, si lízne až teď.

## Konečná (V2)

- **Krokovač `pendingGtrEotl = { step, times, done, ret, playerIdx, cause, chance, exempt }`**:
  `_gtrStartEotl` → `_gtrRunEotl`: příjezd (Manuelita líže 2, Shade O'Connor) → **šance
  vzít vagon** (fáze `GTR_EOTL_TAKE`, jen když `gtrEotlChanceOk`; ne po posunu zdarma
  uvnitř braní) → Sgt. Blaze (fáze `GTR_BLAZE`) → efekt × `times` (Plnou parou 0 / 2) →
  `_gtrRestart` → návrat `ret` (`BEGIN_TURN` / `PLAY`). Pořadí je R14.
- **Pokračování po frontě** má vlastní druhy v `AFTER_QUEUE` (logic/characters.js):
  `GTR_EOTL` (krokovač konečné), `GTR_WANTED` (Nejhledanější), `GTR_ROBBERY` (Vlaková
  loupež). Vnější návrat drží krokovač v `ret` ve stejném slovníku.
- **Ironhorse jde cestou zásahů Fistful of Cards**, ne `_advanceMassAttack`:
  `_beginBangResolution(null, cíl, false, 'Ironhorse')` → `_afterFistfulHit` → `_gtrAfterHit`
  → další z `_gtrIronhorse.queue`. Bez útočníka: žádná odměna, valoun ani El Gringo.
  **Vyřazení Ironhorsem nemá zabijáka** (`handlePlayerDeath(…, null)`). Duch a hráči mimo
  hru se přeskočí (R15), Soukromý vagon nechrání (není to karta BANG!).
- **Leland** = Hokynářství s návratem přes trychtýř **`_storeDone()`** (`_storeOnDone =
  'GTR_EOTL'`); `pickFromStore` už PLAY natvrdo nenastavuje.
- **Výhra se během efektu nevyhodnocuje** (`_gtrDeferWin`, R5) – `checkWinCondition` vrací
  hned; `evaluateWinner` umí „nikdo ve hře → Bandité vyhráli!". Platí i pro Nejhledanějšího.
  Padl-li hráč na tahu, tah se posune až po konci efektu.
- **Restart:** 13 stanic se zamíchá → nová řada N, vagony vlaku zpět do balíčku (zamíchat),
  lokomotiva otočená na druhou stranu na první stanici.

## Vagony (V1, V3)

- **Vagon je modrá karta**: `isBlueCard` ho bere (`card.railcar`), predikát `isGtrRailcar`
  (core/cardRules.js). José Delgado ho nikdy nepoužije (není v ruce), bot má vlastní ceník
  (`gtrCarValue`). Každý vagon je jen jednou.
- **Trvalé** (Plošinový, Vyhlídkový – `computeDistance`; Soukromý – `computeCanHit`, jen
  karta BANG! s prázdnou rukou, hlídá ho i `sniperTargetOk`; Vězeňský – Indiáni/Duel;
  Jídelní – sejmutí `pendingCheckDraw.reason = 'GTR_DINING'` branou `_gtrDiningGate` před
  líznutím i před přeskočením tahu Vězením).
- **„Odhoď" vagony jdou cestou zelených karet Dodge City**: klik → `activate_green_card`
  → `activateGreenCard` → **`gtrUseCar`**; doplňky v `target` (`gtr` režim Zavazadlového
  vozu, `gtrPay` platba Spacího vozu). Co je platné, říká jediný predikát **`gtrUseOk`**.
  Smí se hned v tahu, kdy ho hráč získal (R11). Fáze `GTR_CATTLE`, `GTR_MAIL`, `GTR_LOUNGE`,
  Cirkusácký vagon znovu používá výběr karty jako Daltonové (`_gtrCircus`), Vagon s uhlím
  `gtrRailOnly`, Expresní vůz bránu v `nextTurn` (`_gtrExpressCheck` → tah navíc; v něm už
  žádný další tah navíc nejde získat – `_gtrExpressDone` hlídá i Vendetu, Dona Bella a kartu
  Zlatá horečka, ta jen doléčí a ukončí tah;
  Suzy Lafayette si po odhozu ruky napřed lízne, pokračování `GTR_EXPRESS`).
- **Obranné vagony** (Zavazadlový jako Vedle!/BANG!, Služební, Spací 1×/tah) jdou akcí
  `respond_to_card { boardCardId: platba, gtrVia: vagon }`; nabídku dává `gtrReactOptions`.
  **Platí se i modrou kartou z ruky** (`gtrBlueSources`) – její `boardCardId` pak leží v ruce.
  BANG! z vagonu jde mimo limit.
- **Osobní vůz a Vagon s uhlím cílí přes `_enterTargetSelection` bez `opts.card`** – okno
  úniku ani Ms. Abigail se jich netýká (nejsou to hnědé karty, R10). Zavazadlový vůz „jako
  Panika / Cat Balou" okno úniku otevře.
- **Laso a Belle Star** vagony vypínají (`_boardDead` / `_belleIgnoresBoard`), Léčka ne
  (modifikátory se počítají od jedničky dál, V7a).

## Vagon duchů = Duch z Údolí stínů (V4)

- **Žádný druhý mechanismus**: `hasDuchCard(p)` (core/distance.js) bere i `GTR_GHOST_CAR`,
  takže `isVosGhost`/`staysInPlay`/`isInPlay`, tabulka `LIFE_OK` i `_vosGhostSettle` platí
  beze změny. Jméno `hasDuchCard` zůstává (R17).
- **Záchrana** je `_gtrGhostCarSave` v `handlePlayerDeath` hned za Teren Killem: hráč
  zůstane s nulou a `_vosWasGhost`, bez odměny, Vulture Sama i odhalení role. Pod Lasem
  a v tahu Belle Star nezachrání.
- **Rozdíly od Ducha** se řeší u vyložení: jde na kohokoli **kromě šerifa** (i na živého
  a na sebe); na vyřazeného ho vrací do hry. Šerif, který ho získá krádeží, ho musí předat
  – fronta `GTR_GHOST_GIVE` → fáze `GTR_GHOST_GIVE` (`queueOwned`, `pendingGtrGhost`,
  akce `gtr_ghost_give`), jediný příjemce = bez otázky.
- Duch Města duchů, který si ho vyložil ve svém tahu, zůstává ve hře natrvalo (`_teardownGhost`).

## Hrací karty (V2, V5)

- **Příští stanice** líže jednotnou cestou (`drawPhaseState.gtrNextStop`), posun
  v `_finishDraw`. **Plnou parou vpřed** volí 2× / vůbec se zahráním (`play_card
  { fullSteam }`, R16). **Vodojem** = okno „Vlak" v režimu `water`.
- **Dragoon** zvedá limit (`gtrDragoonExtra` v `bangLimitFor` i `_bangBase`), Laso ho vypíná.
- **Pokladna** (a Jimmy Texas) líže na konci tahu branou **`_gtrEndDraws`** v `nextTurn`
  (i po Vězení a Expresním voze, R20); zdroje `gtrEndDrawSources`.
- **Kaktus a K zemi!** se počítají za Vedle! v `playsAsMissed`, kartami Vedle! ale nejsou.
  **K zemi! bere kartu synchronně na konci výstřelu** (`_gtrShotEnd` z trychtýře
  `_adShotEnd`), ne frontou – položka fronty, která nic nerozeběhne, zasekla konečnou.
  Kterou kartu vzít, říká **`vos.gtrCardId`** (`_gtrCardVos`): umí i Springfield, zelené karty,
  Houfnici, Rychlopalbu, Roztříštěnou kulku, Pytel peněz a Zavazadlový vůz (vagon se vyloží
  před obránce, `takeRailcar` + `_gtrTake`).
- **Revolver s nožem** se míří jako BANG!, ale `playBang` ho předá `_gtrPlayKnife`; čerpá
  limit, kartou BANG! není (R13). Sejmutí `GTR_KNIFE` jde do fronty **před** ostatní;
  neplatná sejmutí vyhazuje `_pruneSuzyQueue` (`_gtrCheckValid`).
- **Nejhledanější** (`_gtrPlayWanted`) – sejmutí po stole (`_gtrWanted.queue`), ♠ = klikaný
  zásah bez útočníka (R7), přeskočí se, kdo život ztratit nemůže.
- **Vlaková loupež** (`play_special` → `_gtrPlayRobbery`, cíl `gtrRobberyTargetOk`): okno
  úniku, cíl pak kartu po kartě ve fázi `GTR_ROBBERY` (`gtr_robbery { cardId, bang }`).
- **Mapa** je brána `_gtrMapGate` ve `startDrawPhase` (za Jídelním vozem a Johnem Painem);
  karty se líznou `Deck.draw` (míchání uprostřed řeší sám) a čekají v `pendingGtrMap`.
- **Odškodnění** je jeden hák **`_gtrRefund(victimIdx, byIdx, card)`** – volá ho
  `resolveCardSelection` (i Cirkusácký vagon), Pat Brennan, Jesse Jones, El Gringo, Youl
  Grinner, Flint Westwood (za každou kartu), Brokovnice a vynucený odhoz vybavení. Vlaková
  loupež ani Divoká banda ne – tam si cíl vybírá mezi kartou a životem.
- **Výhybka** má vlastní akci `gtr_switch` (`gtrPlaySwitch`, zrcadlo `gtrSwitchOk` /
  `gtrSwitchPairs`): okno úniku → Henry Block → `_gtrSwitchDo` (znovu ověří). Vybírá se
  klikem na kartu na stole: nejdřív moje, pak cizí.
- **Pytel peněz** (`_gtrPlayBag`) kopíruje vrchní hnědou kartu odhozu deskriptorem
  `gtrBagSpec`/`gtrCardSpec` – **stejný tvar jako paměť Lee Van Kliffa** (test je porovná
  pro každý druh hnědé karty) – a spouští ho `_repeatBrownEffect`. Výjimka
  jsou čtyři druhy, které LVK neumí a Pytel ano (`GTR_KINDS.*.bag`): Revolver s nožem, Vodojem,
  Plnou parou vpřed (volba jde v `play_card` jako u originálu) a Výhybka (`gtr_switch`). Štíty
  Soukromého a Vězeňského vagonu platí i na kopii (`repeatAimOk`).
- **Co smí Zuřivá Doroty poručit a Lee Van Kliff zopakovat, říká jen tabulka `GTR_KINDS`**
  (core/trainRobbery.js, vzor `AD_KINDS`); každý druh z dat v ní musí mít řádek. Doroty
  **Výhybku nesmí** (volba dvou karet nemá v poručení kanál – odchylka od R13), Plnou parou
  ani Vodojem taky ne.

## Postavy (V6)

| Postava | Kde |
|---|---|
| Benny Brawler | `gtrTakeLimitOk` (bez limitu braní, posun zdarma dál 1×); na konečné může brát opakovaně |
| Evan Babbit | `gtr_evan { cardId, toIdx }` v obraně; jen KARTA BANG! (`vos.gtrBang`), jen dokud nepadlo Vedle!; Big Fifty vypíná |
| Jimmy Texas | brána `_gtrEndDraws` (jako Pokladna) |
| Manuelita | krok `arrive` konečné, 2× `UHYB_DRAW` s `label` (slévají se do jedné fáze lízání) |
| Sancho | `gtr_take { mode: 'sancho' }`, 1×/tah, i na konečné |
| Sgt. Blaze | volba `exempt` se zahráním → `_gtrBlazeIdx`; **každý hromadný efekt si ji bere přes jediný vstup `_blazeTake()`** (strukturální test je vyjmenuje); na konečné fáze `GTR_BLAZE` |
| Shade O'Connor | fronta `GTR_SHADE` → fáze `GTR_SHADE` (`queueOwned`), jen mimo jeho tah a s kartou v ruce |
| Zippy Roy | akce `gtr_zippy` (`gtrZippyOk`), tlačítko ve slotu schopnosti |

## Redakce, server, kronika

- **Redakce** (`redactState`, server/rooms.js): `deck.railcars` a `gtrStationPile` jen
  počet; `pendingGtrMap.cards` jen majiteli (**i pod Sacagaway**); `pendingGtrMail.cards`
  jen majiteli. `gtrTrain`, `gtrStations` a `pendingGtrCattle` jsou veřejné.
- **Akce** (`server/guard.js`, fail-closed): `gtr_take`, `gtr_eotl_pass`, `gtr_zippy`,
  `gtr_cattle`, `gtr_mail`, `gtr_lounge`, `gtr_ghost_give`, `gtr_shade`, `gtr_blaze`,
  `gtr_map`, `gtr_robbery`, `gtr_switch`, `gtr_evan`. Vagony „odhoď" jdou přes
  `activate_green_card`, obrana přes `respond_to_card` – vlastní `gtr_use` není.
- **Fáze** mají descriptory v registru (`registerPhase` v core/trainRobbery.js):
  `GTR_EOTL_TAKE`, `GTR_CATTLE`, `GTR_MAIL`, `GTR_LOUNGE`, `GTR_GHOST_GIVE`, `GTR_SHADE`,
  `GTR_BLAZE`, `GTR_MAP`, `GTR_ROBBERY`.
- **Lady Růže:** sedadla `_gtrBlazeIdx`, `_gtrExpressIdx`, `evadedIdx` a sedadla v `pendingGtr*`
  jsou v `SEAT_KEYS` (logic/wildWest.js); nové pole se sedadlem tam musí taky.
- **Animace** zapisují pravidla do `_gtrAnim`, posílá `flushGtrAnim` (server/anim.js);
  boty drží společný `room._vosBlockUntil`. Časování v core/trainAnim.js: `gtr_advance`,
  `gtr_take`, `gtr_restart`, `gtr_deal`, `gtr_mail`. Vagon do balíčku vagonů letí jako
  `board_to_discard` / `catbalou_sequence`, ale **zasune se POD balíček** (`gtrFlyUnder` →
  `_flyUnderPile`, totéž co vybavení Zlaté horečky), i při vyřazení hráče; k Vulture Samovi
  letí na stůl. **Konečná** (`playGtrRestart`, časy jen v `gtrRestartTimes`): stanice se
  shrnou na hromádku a zajedou pod balíček, totéž vagony, lokomotiva se zvětší přes
  obrazovku, otočí a vrátí na start, pak se rozdají stanice a vagony (překlopení jako
  v hokynářství).
- **Kronika** drží typ `gtr` (pohyb vlaku = `event`; `take`/`use`/`react`/`cattle`/
  `express`/`lounge`/`mail` = `play`). **Ledger** se učí z Evana, Výhybky a Sgt. Blaze
  (`_blazeTake` nese `wi`/`ti`/`good`, `ledgerFromRuleEvent`).

## Klient: dva vzhledy stolu

Nastavení **„Stůl"** je čistě zobrazovací a osobní (`bangTableMode` v localStorage, R22):

- **A. Celý stůl** (výchozí na PC): stanice a vlak celými kartami v pásu uprostřed stolu.
  Jeviště naroste o `D` (`tableBand`/`withTableBand`, `computeStage(…, extraTop)`
  v core/layout.js), soupeři s kotvou nad y 400 se posunou o `tableShift` (positions.js)
  a celá scéna se oddálí jedním poměrem (R24). Na mobilu
  jde zapnout ručně (`tableBandSupported`, V7c). Invarianty v `test/tableBand.test.js`.
  Balíček stanic (`stX`) leží vlevo od balíčku vagonů (`deckX`), nepřekrývají se; nad
  dobíracím balíčkem zbývá `GTR_BAND.pileStack` na jeho plnou výšku. Kolej, rámeček,
  sloupec „konečná" ani průhlednost karet v pásu nejsou (hlášení 118–120).
  Napravo od vlaku leží obchod Zlaté horečky (view/shop.js, zlata-horecka.md „Celý stůl").
- **B. Kompaktní** (výchozí na mobilu): pás z ořezů spodního pruhu karet (`GTR_TRAIN_CROP`,
  `trainStrip`), na mobilu jízdní řád; celé karty v okně „Vlak" (`renderGtrTrainOverlay`,
  hloubka `TRAIN_DEPTH`).
- Okno „Vlak" otevírá klik na pás/jízdní řád; **samo jen na konečné** (R21). Po vzetí
  vagonu se zavře (zakrylo by let vagonu na stůl). Okno má jen to,
  co na stole neleží: `renderGtrPickOverlay` (Dobytčák, Poštovní, Salonní),
  `renderGtrMapOverlay`, `renderGtrShadeOverlay`, `renderGtrEvanOverlay`.
- **Všechno, co na stole leží, se vybírá klikem na stole** (hlášení 110): vagon v pásu,
  platba kartou z ruky nebo ze stolu (`gtrPayingCost`, `gtrTableRole`), život klikem na
  životy, Výhybka, Vlaková loupež (tlačítka ODHODIT KARTU / NECHAT SI – BANG!), příjemce
  vagonu, Vagon duchů i Sgt. Blaze klikem na postavu (`gtrAimRole`/`gtrAimClick` – i na
  vyřazeného). Co se právě vybírá, píše banner `gtrTableHint`; stav výběru srovnává
  `gtrTrainSync` před vykreslením desky. V kompaktním vzhledu se v okně „Vlak" vybírá
  jen vagon, platí se už na stole.
- **Sgt. Blaze nemá tlačítko**: vybraná hromadná karta (`gtrBlazeKind`, tabulka
  `GTR_BLAZE_KINDS` v core/trainRobbery.js, společná s botem) dovolí klikem na postavu
  přepnout, koho efekt mine; zrušený výběr karty volbu smaže.
- **Ruská ruleta (Fistful):** jako karta Vedle! poslouží Zavazadlový vůz a Služební vůz
  (platí jinou modrou kartou) – `gtrMissOptions`, `roulette_discard { gtrVia }`. Spací vůz
  ne, ten je jen BANG!.
- Volbu Sgt. Blaze (`App.gtrBlazeExempt`) k akcím přibalí obal `socket.emit`
  (view/train.js) – nemusí se sahat na každé místo, odkud se hraje.

## Bot

- Ceník vagonů `gtrCarValue`, platba nejlevnější kartou, která cenu splní; vlastní užitečný
  vagon stojí při platbě aspoň svou hodnotu ve vlaku (jinak smyčka Bennyho Brawlera, V7b).
- **Konečná s Ironhorse má jednu odpověď `gtrIronGood`** (víc nepřátel než spojenců, aspoň
  jeden, sám ≥ 3 životy) pro Příští stanici, Plnou parou, Zippyho i posun zdarma při braní.
  Výhodný Ironhorse je k braní jen přídavek – braní se musí vyplatit samo.
- Sgt. Blaze `gtrBotBlazeWrap`, šerif dává Vagon duchů spojenci s nejmíň životy
  (`gtrGhostTarget`).

## Testy a zátěž

- `test/gtr.setup|train|eotl|cars|ghost|cards|chars|compat.test.js` – data, vlak, konečná,
  vagony, Vagon duchů, hrací karty, postavy, spolupráce s rozšířeními (tabulka plánu §2.17;
  řádky pokryté už ve V1–V6 se neopakují).
- `test/gtr.load.test.js` – deterministický vzorek her botů (vlak + náhodná kombinace
  ostatních rozšíření, 3–8 hráčů) s invarianty vlaku po každé akci (vagon nikdy v ruce
  ani v odhozu, ≤ 3 vagony, `pos ≤ N` mimo rozjetou konečnou). Vlastní soubor kvůli
  paralelnímu běhu.
- **Soak se semínkem** (po V8): `Math.random` přepsaný na seedovaný generátor zvlášť pro
  každou hru, takže se nalezená hra dá zopakovat. 12 000 her (8 hráčů se vším) našlo tři
  a po opravě 0:
  - **Revolver s nožem pod Zúčtováním** (seed 2501, 3719): „jako BANG!" (`showdownBangOk`
    / `lematBangOk`) ho pouštěl i bez cíle v dostřelu, Právo západu ho pak vynutilo jako
    výstřel na sebe a `gtrKnifeTargetOk` ho odmítl → bot posílal odmítaný `play_bang`,
    `end_turn` zamykalo Právo západu. Revolver se míří sám, „jako BANG!" pro něj neplatí
    (stejně jako u Bandalíru); `lawSelfShootOnly` u něj nepočítá se Soukromým vagonem.
  - **Smyčka duchů s Lady Růží** (seed 6072) – mimo vlak, viz
    [divoky-zapad.md](divoky-zapad.md).
