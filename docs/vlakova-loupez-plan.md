# Velká vlaková loupež (The Great Train Robbery) — implementační plán

Podklad: [`docs/vlakova-loupez.md`](vlakova-loupez.md) (texty všech 16 vagonů, 13 stanic,
lokomotivy, 16 hracích karet a 8 postav, česká a mezinárodní upřesnění, rozdíly vydání,
co pravidla neřeší).

**Stav (2026-12-22): rozšíření je HOTOVÉ – fáze V0–V8.** Vlak, 13 stanic, lokomotiva,
16 vagonů, 16 hracích karet (14 druhů) i 8 postav mají efekt, bot je umí hrát a rozšíření
jde zapnout v menu (`MENU_EXPANSIONS`, klíč `vlakova_loupez`, nápověda už bez
„rozpracované"). **Popis toho, co v kódu skutečně je (háky, pasti, odchylky od tohoto
plánu), je v [docs/pravidla/vlakova-loupez.md](pravidla/vlakova-loupez.md)** – tenhle
plán zůstává jako historie návrhu: §2–§7 popisují záměr, co se v které fázi odchýlilo, je
v §8 pod tabulkou, a kde se to liší, platí §8 a docs/pravidla. Rozhodnutí z §10 jsou
implementovaná tak, jak jsou navržená (odchylky uvádí §8). Assety jsou dodané všechny (§11).

---

## 0. V čem je tohle rozšíření jiné než všechna dosavadní

Dosavadní rozšíření přidávala karty do balíčku, postavy, balíčky událostí nebo zdroj na
hráči (valouny, žetony). Velká vlaková loupež přidává **sdílený objekt uprostřed stolu,
který se hýbe**:

1. **Vlak jede po trati stanic.** Řada stanic (tolik, kolik je hráčů) a pod ní vlak:
   lokomotiva + 3 vagony. Na začátku každého šerifova tahu se posune o stanici doprava.
   Když přejede poslední stanici (**konečná**), lokomotiva vyhodnotí svůj efekt (Ironhorse
   = BANG! na každého, Leland = Hokynářství), trať se zamíchá a vlak začne znovu
   s lokomotivou otočenou na druhou stranu. Je to **hodiny celé hry**. Tikají jednou za kolo
   a každých N kol přijde hromadný efekt.
2. **Druhý balíček karet, který nikdy nejde do ruky.** Vagony leží před hráči jako modré
   karty (Panika, Cat Balou, Vulture Sam…), ale **odhozený vagon jde pod balíček vagonů**,
   ne do odhozu, a **do ruky se nedostane nikdy**: kdo by si ho měl vzít, vyloží ho. Dnes
   každá krádež bere „kartu do ruky" (§2.5).
3. **Nákup za kartu se stanovenou vlastností.** Vagon se platí odhozením karty, kterou
   určuje stanice (BANG!, piková karta, modrá karta, hodnota 10–A, 1 život…). Rozhoduje,
   kterou kartu hráč obětuje, ne kolik čeho má (§2.8).
4. **Efekt mimo tah, spouštěný pohybem vlaku.** Shade O'Connor reaguje na každý posun mimo
   svůj tah, Manuelita na příjezd na konečnou a na konečné dostane šanci vzít vagon i hráč,
   jehož tah teprve začal (§2.9).
5. **Prostorově je to největší věc na stole** (až 8 stanic + 3 čekající vagony + konečná
   = 12 sloupců karet). Celé karty se doprostřed stolu nevejdou. Plán proto kreslí na stůl
   **pás z ořezů** (spodní pruhy karet tvoří souvislý vlak a trať) a celé karty ukazuje
   v okně „Vlak" (§2.13).

Hodně z toho, co karty dělají, už umí existující infrastruktura. Plán ji používá a nestaví
vedle ní druhou:

| Potřeba | Existující mechanismus |
|---|---|
| Vagon duchů | **Duch z Údolí stínů** (`hasDuchCard`/`isVosGhost`/`staysInPlay`, `_vosGhostSettle`) – skoro totéž pravidlo |
| Leland | **Hokynářství** (`openStore`/`pickFromStore`) s návratem jinam než do fáze PLAY |
| Ironhorse | hromadný útok s **vlastním seznamem cílů** (vzor Šípu `_adArrow`) bez útočníka (vzor Fistful of Cards `_beginBangResolution(null, …)`) |
| posun vlaku na začátku šerifova tahu | **krokovač startu tahu** `_runBeginTurn` (logic/highNoon.js) a `_eventFlipperIdx()` |
| Odškodnění | **body, kde se spouští Henry Block** (výběr karty, Jesse Jones / Pat Brennan, donucení odhodit vybavení) |
| Pytel peněz | **kopírování hnědé karty Lee Van Kliffem** a tabulky druhů (`AD_KINDS`/`VOS_KINDS`) |
| Mapa | soukromé odkrytí karet **Kita Carlsona** + míchání uprostřed (vzor `_revealAnim`) |
| sejmutí (Jídelní vůz, Kaktus, Nejhledanější, Revolver s nožem) | existující sejmutí (Lucky Duke, Požehnání/Prokletí, Stepní běžec) |

---

## 1. Co rozšíření obsahuje

| Skupina | Karty | Mechanismus | Fáze (§8) |
|---|---|---|---|
| trať | 13 stanic, lokomotiva | stav vlaku, posun, konečná bez efektu | V0 |
| braní vagonů | – | platba, posun zdarma, limit 1×/tah, doplňování | V1 |
| trvalé vagony | Plošinový, Vyhlídkový, Vězeňský, Soukromý, Jídelní | vzdálenost, imunita, sejmutí na začátku tahu | V1 |
| konečná | Ironhorse, Leland | hromadný BANG! bez útočníka, Hokynářství s návratem, restart | V2 |
| karty, které hýbou vlakem | Příští stanice, Plnou parou vpřed, Vodojem | posun, konečná, vagon zdarma | V2 |
| vagony „odhoď" | Zavazadlový, Dobytčák, Cirkusácký, Vagon s uhlím, Expresní, Salonní, Poštovní, Osobní | aktivace odhozením, výběry | V3 |
| vagony jako reakce | Služební, Spací (+ Zavazadlový jako Vedle!) | obrana mimo tah | V3 |
| Vagon duchů | – | Duch z Údolí stínů | V4 |
| hrací karty | Dragoon, Pokladna, Mapa, Odškodnění, Výhybka, Vlaková loupež, Kaktus, K zemi!, Nejhledanější, Revolver s nožem, Pytel peněz | různé | V5 |
| postavy | Benny Brawler, Sancho, Zippy Roy, Manuelita, Shade O'Connor | vlak | V6 |
| postavy | Evan Babbit, Jimmy Texas, Sgt. Blaze | obrana, konec tahu, hromadné efekty | V6 |

---

## 2. Infrastruktura

### 2.1 Data

- **Nový soubor `cards.vlakova_loupez.json`**, tvar jako `cards.ozbrojeni.json`, ale se
  čtyřmi sekcemi: `{ cards, railcars, locomotive, stations }`.
  - **`cards`** (16 hracích karet, **id 1000–1015**): `{id, name, type, suit, value, art,
    exp:"vlakova_loupez", border:"brown"|"blue", text, props}`. Rozsahy 900–999 i 800–899
    používají ručně stavěné karty v testech; od 1000 nahoru je volno (vybavení Zlaté horečky
    má 6000+).
  - **`railcars`** (16 vagonů, **id 1100–1115**): `{id, name, nameEn, art, text, props:
    { railcar: true, use: 'permanent'|'discard'|'react', placeAny?: true, notSheriff?:
    true, effect: 'GTR_…' }}`. Vagony nemají barvu ani hodnotu. **Sejmutí je nikdy
    neotočí** (nejsou v hlavním balíčku), takže to nevadí.
  - **`locomotive`**: `{ id: 1199, sides: { IRONHORSE: {art, text}, LELAND: {art, text} } }`.
  - **`stations`** (13): `{ key, name, nameEn, art, cost, text }`. **Klíčem je JMÉNO
    stanice** (rozhodl uživatel, §10 „Uživatel"): `boom_town`, `callico`, `cripple_crack`,
    `silverado`, `deathwood`, `dodgeville`, `fort_woth`, `st_francis`, `oathman`,
    `santa_fe`, `tombrock`, `yooma`, `virginian_city` – stejně se jmenuje i soubor artu.
    Cenu nese **`cost`** (`BANG`, `PANIC_CATBALOU`, `SPADES`, `BEER`, `BLUE`, `MISSED`,
    `HIGH`, `CLUBS`, `DIAMONDS`, `HEARTS`, `LIFE`, `LOW`, `TWO_ANY`) a pravidla se ptají
    jen na ni. Ceny Yoomy a Virginian City jdou podle českých artů
    (Yooma = `TWO_ANY`, Virginian City = `LOW`, podklad §7) a test to hlídá.
- **`props.effect`** s prefixem **`GTR_`** (`GTR_DRAGOON`, `GTR_GHOST_CAR`,
  `GTR_MOST_WANTED`, …), jako `ZH_`/`VOS_`/`AD_`. **Hrací karta Nejhledanější se pozná jen
  přes `effect`**, protože se jmenuje stejně jako mini-rozšíření Nejhledanější (podklad §9).
- **`CardType`** v [logic/entities.js](../logic/entities.js): nové klíče pro nezbraňové
  hrací karty (`GTR_STRONGBOX: 'Pokladna'`, …). Dragoon je `type: "WEAPON"` s `range: 2`.
  Vagony mají společný `CardType.GTR_RAILCAR: 'Vagon'` a identitu nese `effect`. Unikátnost
  řetězců hlídá existující test (`test/vos.setup.test.js`).
- **Konstruktor `Card`** kopíruje jen vyjmenované klíče. Přidat `railcar`, `use`,
  `placeAny`, `notSheriff`. Totéž v `initializeStandardDeck`, `distinctCardKinds`
  a `debugGiveCard`.
- **Postavy** do `characters.json` jako **id 63–70** abecedně: 63 Benny Brawler, 64 Evan
  Babbit, 65 Jimmy Texas, 66 Manuelita, 67 Sancho, 68 Sgt. Blaze, 69 Shade O'Connor,
  70 Zippy Roy. Seznamy `TRAIN_CHARACTERS` / `GTR_READY` v logic/entities.js (+ shim
  v logic.js). Životy: Sancho **3**, Sgt. Blaze a Zippy Roy **5** → `HIGH_HEALTH_CHARS`
  v [core/roles.js](../core/roles.js), ostatní 4 (default). **Sancho se 3 životy je nový
  případ**, ověřit, že `maxHealth` a karta životů umí méně než 4 (základní hra má
  Paula Regreta a další se 3).
- **`GTR_CARDS_READY`** (seznam v core/trainRobbery.js, vzor `AD_CARDS_READY`): do balíčku
  jdou jen hrací karty, které už mají efekt. Vagony se do balíčku vagonů dávají **všechny
  od V1**, ale nehotové „odhoď" vagony do V3 nejdou použít (jen leží a dají se platit
  a ukrást). Je to poctivější než vlak s polovinou vagonů.
- Server načte data v `server.js` a předá je `gs.gtrData` v `server/lifecycle.js`. Zapojit
  i `server/rooms.js` (debug katalog), `server/handlers.debug.js`, `test/_botHarness.js`
  a klientský preload v `game.js` (`cards_vlakova_loupez_data`). Slévání hracích karet do
  balíčku: `_deckDataFor(options)` v [logic/setup.js](../logic/setup.js).

### 2.2 Zapnutí

- **`options.expansions.vlakova_loupez`**. Řádek už leží v `MENU_EXPANSIONS_SOON`
  ([core/menuModel.js](../core/menuModel.js)). **Ve V0 dostane `debug: true`**, takže ho
  debug hra (S16) nabídne k zapnutí. Server ho přečte v `server/handlers.debug.js`
  (`data.vlakovaLoupez`). Ve V2 se přestěhuje do `MENU_EXPANSIONS` s nápovědou
  „rozpracované…". `test/menuModel.test.js` má výčet klíčů natvrdo, je potřeba ho doplnit.
- **`EXPANSION_LOADERS.vlakova_loupez`** v game.js **musí existovat od V0**. Server čeká na
  `expansion_ready` za každý zapnutý klíč a bez loaderu by start hry visel do
  `ASSET_WAIT_MS`.
- Postavy do výběru pouští `_characterPool` jen se zapnutým rozšířením.

### 2.3 Mixin, zrcadlo, jména

| Soubor | Co |
|---|---|
| `logic/trainRobbery.js` | mixin `TrainRobberyMixin`: stav vlaku, posun, braní a placení, konečná, vagony, nové karty, postavy |
| `core/trainRobbery.js` | zrcadlo nad prostým stavem: `gtrOn`, `gtrPairedCar`, `gtrCarStation`, `gtrStationCostOk`, `gtrPayOk`, `gtrTakeOk`, `gtrTakeLimitOk`, `gtrFreeAdvanceOk`, `gtrUseOk`, `gtrReactOptions`, `GTR_KINDS`, `GTR_CARDS_READY` … |
| `core/trainAnim.js` | časování cinematik (`GTR_ANIM`, `gtrAnimMs`) pro klienta, frontu animací i držení botů |
| `view/train.js` | pás vlaku na stole a mobilní tabulka, vzor `view/board.js` (sub-renderer s `ctx`-destructuringem) |
| okno „Vlak" | ve [view/screens.js](../view/screens.js), vlastní hloubka `TRAIN_DEPTH` (konvence `GEAR_DEPTH`) |

**Prefix v kódu `gtr`/`GTR_`** (Great Train Robbery), vzor `vos`/`ad`. Je úplně volný.
**Nepoužívat**: `train*` pro pole stavu (příliš obecné, mate se s „trénovat"),
`ghost*` (= duch Města duchů), `station*` bez prefixu, `store*` (Hokynářství).

### 2.4 Stav vlaku

```js
gtrStationCount: N,              // délka řady (R4: počet hráčů při startu)
gtrStations: ['BANG', 'SPADES', …],   // N odkrytých stanic zleva doprava (klíče = ceny)
gtrStationPile: [...],           // zbytek lícem dolů; pořadí je tajné → redakce
gtrTrain: {
    pos: 0,                      // index stanice, pod kterou stojí lokomotiva; pos === N = za poslední (konečná)
    cars: [car, car, car],       // cars[0] hned za lokomotivou (pod stanicí pos-1), cars[i] pod pos-1-i
    loco: 'IRONHORSE'|'LELAND',
},
deck.railcars: [...],            // balíček vagonů lícem dolů (Deck, viz §2.5)
pendingGtrEotl: { step, times, exempt, ret, by } | null,   // rozjetá konečná (§2.9)
_gtrAnim: [],                    // dávka animací k odeslání (vzor _vosAnim / flushVosAnim)
```

- **Dvojice stanice–vagon se nepamatuje, počítá se:** `gtrCarStation(state, i) =
  pos − 1 − i` (záporné = vagon zatím čeká vlevo od trati, vzít nejde).
  `gtrPairedCar(state, s)` je inverze. Díky tomu nemůže dvojice nikdy nesedět.
- **Kdo vzal vagon v tomhle tahu:** `p._gtrTakes = { turn, n }` (porovnává se s `turnId`,
  vzor zelených karet). Další jednorázové značky: `_gtrFreeAdvTurn` (posun zdarma),
  `_gtrZippyTurn`, `_gtrSanchoTurn`, `_gtrSleeperTurn`.
- **Lady Růže** (Divoký západ) přesouvá sedadla. Každé nové pole se sedadlem (`pendingGtr*`,
  `ret.seat`, `exempt`, `by`) musí do `SEAT_KEYS`/`SEAT_LIST_KEYS`/`NOT_SEAT_KEYS`
  ([logic/wildWest.js](../logic/wildWest.js)), hlídá to strukturální test.

### 2.5 Hromádky: balíček vagonů jde přes `Deck` a vagon nikdy do ruky

**Balíček vagonů žije v `Deck`** (`deck.railcars`) a platí pro něj stejná dohoda jako pro
ostatní hromádky: **sahá se na něj jen přes metody `Deck`**:

- `drawRailcar()` – vrch (pop z konce),
- `railcarToBottom(card)` – lícem dolů **pod** balíček (unshift),
- `reshuffleRailcars(cards)` – konečná: vagony z vlaku se zamíchají zpátky.

**`Deck.discard(...cards)` přesměruje vagon sám.** Karta s `railcar: true` nejde na odhoz,
ale `railcarToBottom`. Je to jediný trychtýř, kudy chodí každý odhoz: Cat Balou, Rvačka,
Daltonové, Bič, platba stanice, použití vagonu, pozůstalost vyřazeného, nová zbraň… Díky
tomu žádná cesta nemůže vagon omylem poslat do odhozu. `discardTop()`/`takeFromDiscard()`
vagon nikdy neuvidí, a to je správně (Pedro Ramirez, Pytel peněz, Dobytčák). Test:
po zátěžové hře se v `discardPile` nesmí objevit `railcar`.

**„Vagon nikdy do ruky."** Každá krádež dnes končí `hand.push(card)` (Panika, Pat Brennan,
Ragtime, Krytý vůz, Squaw, Osobní vůz, Vulture Sam…). Dvě vrstvy:

1. **Hlavní cesty** (Panika/Ragtime/Krytý vůz v `resolveCardSelection`, Pat Brennan
   v `drawCard`, Vulture Sam při vyřazení, Squaw, Osobní vůz) volají `_gtrTake(p, card)`
   místo `hand.push`. Vagon položí do `p.board`, ostatní karty do ruky. Animace dostane
   `toBoard: true`, takže klient pošle kartu na stůl, ne do vějíře.
2. **Pojistka před broadcastem** (vzor `_vosGhostSettle` v háku před broadcastem):
   `_gtrNormalize()` projde ruce a vagon, který tam přesto skončil, vyloží před majitele.
   Strukturální test v zátěži hlídá, že po každé akci je `hand.some(c => c.railcar)`
   nepravda **ještě před** pojistkou. Pojistka je jen záchranná síť pro cestu, na kterou se
   zapomnělo, ne řešení.

Šerif, který by takhle dostal **Vagon duchů** (Vulture Sam, Salonní vůz, Výhybka ne – ta
ho šerifovi vůbec nedovolí), ho musí vyložit před jiného hráče (podklad §11). To zakládá
fázi `GTR_GHOST_GIVE` (§2.10).

### 2.6 Vagon je modrá karta (predikáty)

Pravidla: „S vagony se zachází jako s kartami ve hře s modrým okrajem."

| Predikát | Vagon | Kdo se ptá |
|---|---|---|
| `isBlueCard(card)` | **ano** (`card.railcar`) | stanice Deathwood, Služební/Spací vůz („jiná modrá karta včetně vagonu"), Tuco the Franciscan (mini-rozšíření Nejhledanější), dobití za modrou (Ozbrojení) |
| „leží na stole" (cíl Paniky/Cat Balou/Biče/Squaw, Vulture Sam, Pat Brennan, Laso, Belle Star, Soudce) | ano | beze změny, vagon leží v `p.board` |
| `isGtrRailcar(card)` (nový, core/cardRules.js) | ano | hromádka (§2.5), „nikdy do ruky", stanice, Vagon s uhlím / Salonní vůz |
| `isBrownCard` | ne | Ms. Abigail, Lee Van Kliff, Pytel peněz |

**Pozor na místa, kde „modrá" znamená „z hlavního balíčku":** José Delgado (odhazuje
modrou z ruky, takže vagon nikdy) a `boardCardValue` bota (vagon má vlastní ceník, §6).
**Oranžová Nebezpečná karta modrá není** (rozhodnutí 2 Ozbrojení), Deathwood ji nebere.

**Duplicita jmen:** každý vagon je jen jednou, pravidlo „dvě karty stejného jména" se ho
netýká. Dragoon je zbraň: nová zbraň odhodí starou (Výhybka to říká výslovně).

### 2.7 Posun vlaku: jediná cesta `_gtrAdvance(steps, ctx)`

Všechno, co hýbe vlakem, jde přes jednu metodu: šerif na začátku tahu, posun zdarma, Zippy
Roy, Příští stanice, Plnou parou vpřed (`steps = N − pos`). `ctx = { cause, by, deferEotl }`.

1. `pos += steps`, zapíše animaci `gtr_advance` (o kolik sloupců).
2. **Shade O'Connor:** posun mimo jeho tah a v ruce má kartu → do fronty odložených akcí
   `GTR_SHADE` (§5). Jednou za posun, i když jich Plnou parou bylo víc (je to jeden pohyb).
3. **`pos >= N` → konečná.** Když `deferEotl` (posun zdarma uvnitř braní vagonu), jen si
   ji poznamená a spustí ji braní po vzetí vagonu. Jinak hned `_gtrStartEotl(ctx)`.

**Šerifův posun** je nový krok krokovače `_runBeginTurn`
([logic/highNoon.js](../logic/highNoon.js)), **hned po `_applyAbilitiesOnEnter`** (R2).
„Šerifa" určuje `_eventFlipperIdx()` (šerif vyřazen → první další v pořadí; hra pro 3 bez
šerifa). Na **tahu navíc** se vlak neposouvá (`_extraTurn`, R3). Krokovač se kvůli tomu
stane desetikrokovým. **Pořadí je pravidlo**, takže se musí opravit tabulka v
[docs/pravidla/fistful-udalosti.md](pravidla/fistful-udalosti.md) a všechny
`_beginTurnStep--` (Fistful of Cards se vrací na svůj krok).

```
 0. _deadManReturn
 1. _boneOrchardReturn
 2. _flipEvent
 3. _applyAbilitiesOnEnter
 4. _gtrSheriffAdvance      ← NOVÉ (Velká vlaková loupež): posun, případně celá konečná
 5. _applyEventOnEnter
 6. _applyFfEventOnEnter
 7. _vosGhostTurnStep
 8. _noonDamage
 9. _fistfulHits
10. _newIdentityOffer
11. _startBloodBrothers
12. _greygoryOffer
13. _startValentine
```

(Hotovo ve V0; tabulka v docs/pravidla/fistful-udalosti.md je opravená.) Konečná uvnitř kroku 4 může chtít rozhodnutí (šance vzít vagon, Hokynářství, obrana
proti Ironhorse). Krokovač se pozastaví a dojede přes `_continueAfterQueue('BEGIN_TURN')`, přesně
jako Daltonové.

### 2.8 Braní vagonu: akce, platba, limit

**Akce `gtr_take { carIdx, pay: [cardId…], advance, placeOn, mode }`**, jedna a atomická.
Posun zdarma a vzetí jdou v jedné zprávě, takže nevznikne stav „posunul a nezaplatil"
(pravidla: kdo posune, MUSÍ vzít). Zároveň to splní italské „ma non durante": jiný
posouvající efekt (Zippy Roy, Příští stanice) nejde vložit mezi posun zdarma a zaplacení.

`mode`:
- `'pay'` – běžné braní: vagon v dvojici se stanicí, zaplatit její cenu;
- `'water'` – Vodojem: libovolný vagon vlaku (i čekající), zdarma, **bez posunu**, nepočítá
  se do limitu;
- `'sancho'` – Sancho: libovolný vagon, zdarma, **posun smí**, do limitu se počítá;
- `'eotl'` – šance na konečné (§2.9): jako `'pay'`, ale z fáze `GTR_EOTL_TAKE`.

`takeRailcar(playerIdx, opts)` v logic/trainRobbery.js:

1. Ověří fázi (`PLAY`, u `'eotl'` `GTR_EOTL_TAKE`), hráče na tahu a limit
   (`gtrTakeLimitOk`: 1×/tah; Benny Brawler bez limitu; Vodojem a Salonní vůz se
   nepočítají).
2. `advance` → `gtrFreeAdvanceOk` (1×/tah, i pro Bennyho; ne u Vodojemu) →
   `_gtrAdvance(1, { cause: 'free', deferEotl: true })`.
3. Vagon a jeho stanice **po posunu**. U `'pay'` ověří `gtrPayOk` a zaplatí.
4. Vyjme vagon, vagony za ním se dosunou, `_gtrRefill()` doplní konec z balíčku
   (animace `gtr_take`).
5. Vyloží: `placeAny` (Vagon duchů, Plošinový vůz) před `placeOn` (u Vagonu duchů ne
   šerif), jinak před hráče. Vagon duchů před vyřazeného ho vrací do hry (§2.11).
6. Započte braní (`_gtrTakes`), kromě Vodojemu.
7. Poznamenaná konečná → `_gtrStartEotl`.
8. `_processSpecialQueue()` (Suzy Lafayette zaplatila poslední kartou → lízne si až teď;
   „nejdřív doběhne efekt").

**Platba (`gtrPayOk` v core – ptá se server, klient i bot):**

| Cena | Platí |
|---|---|
| `BANG`, `MISSED`, `BEER`, `PANIC_CATBALOU` | **přesně ten `CardType`**. Calamity Janet smí zaměnit BANG! ↔ Vedle! (české pravidlo, R8). Kaktus, K zemi!, Úhyb, zelené Vedle!, Barel ani Elena Fuente **ne** |
| `SPADES`, `CLUBS`, `DIAMONDS`, `HEARTS` | barva přes **`_effSuit`** (Požehnání = všechno ♥, Prokletí = všechno ♠) |
| `HIGH` / `LOW` | `card.value` ∈ {10, J, Q, K, A} / {2…9} |
| `BLUE` | `isBlueCard` (modré z Dodge City, vagony; ne oranžové, ne zelené) |
| `TWO_ANY` | právě 2 různé karty |
| `LIFE` | žádná karta; hráč má ≥ 2 životy a život ztratit smí (ne Duch, ne stín, ne duch Města duchů). Jde přes `_afterLifeLost` (Bart Cassidy si lízne), **ne přes `handleDamage`** (není to zranění, valoun ani odměna) a **ne přes bránu Obětavého skoku** (R9) |

Platí se **z ruky i zpředu** (zbraň, modré, zelené, vagony, oranžové). **Vybavení Zlaté
horečky ne**, není to karta ve hře. Vagon, který se právě bere, zaplatit nejde.
Odhozené karty jdou `deck.discard` (vagony samy pod balíček vagonů). Henry Block ani
Odškodnění se nespouští, platí si hráč sám.

### 2.9 Konečná: krokovač a návrat

Konečná je víc kroků a několik z nich čeká na hráče. Proto má vlastní krokovač
`pendingGtrEotl = { step, times, exempt, ret, by }`. `ret` říká, kam se vrátit:
`'BEGIN_TURN'` (krokovač startu tahu), nebo `'PLAY'`.

```
a. příjezd       – animace: vlak vyjede za poslední stanici
b. Manuelita     – každá Manuelita ve hře si lízne 2 (jednotné líznutí, fronta odložených akcí)
c. Shade O'Connor – výměna karty, pokud to není jeho tah (GTR_SHADE)
d. šance vzít vagon – hráč na tahu, pokud mu to limit dovolí (GTR_EOTL_TAKE); když dojel
                   posun zdarma uvnitř braní, šance už byla
e. Sgt. Blaze    – je-li to jeho tah: koho z efektu vyjme (GTR_BLAZE)
f. efekt × times – Ironhorse / Leland; times = 1, u Plnou parou 0 nebo 2
g. restart       – zamíchat 13 stanic → nová řada N; vagony vlaku do balíčku, zamíchat;
                   lokomotiva na první stanici OTOČENÁ; 3 vagony vlevo od ní
h. návrat        – ret
```

Pořadí b → c → d → e je rozhodnutí R14 (pravidla říkají jen „před efektem").

- **Ironhorse:** cíle od hráče na tahu po směru, **včetně něj**. Útok bez útočníka
  (`_beginBangResolution(null, idx)` jako Fistful of Cards, takže žádná odměna, El Gringo
  nekrade a valoun nikomu). Funguje Barel, Vedle!, zelené Vedle!, Pivo na posledním životě
  i Obětavý skok (jde to přes `_vosSaveGate`). **Duch se přeskočí** (nesmí ztratit život).
  Soukromý vagon nechrání (není to karta BANG!). Seznam cílů nese `_gtrIronhorse.queue`
  a zpracovává ho větev v `_advanceMassAttack` (vzor `_adArrowNext`), takže se nepíše
  druhá smyčka obrany.
- **Leland:** `openStore({ from: hráč na tahu, exempt, onDone: 'GTR_EOTL' })`. Dnes
  `pickFromStore` po posledním výběru natvrdo nastaví `phase = "PLAY"`. Nově to jde přes
  trychtýř `_storeDone()`, který podle `onDone` buď vrátí PLAY, nebo pokračuje krokovačem
  konečné. Sgt. Blaze: o kartu méně, vyjmutý nevybírá.
- **Výhra se během efektu nevyhodnocuje** (`_gtrDeferWin`, R5). `handlePlayerDeath`
  vyřazení provede (karty, odměny), ale `checkWinCondition` počká na krok g. Nikdo živý
  → „Bandité vyhráli!" (nová větev v `evaluateWinner`, dnes s nulou živých nepočítá).
- **Smrt hráče na tahu uprostřed konečné:** krokovač doběhne (ostatní cíle, restart)
  a teprve krok h posune tah (`_turnOwnerGone`, vzor `_fistfulHits`).
- **Prázdný balíček vagonů:** vlak se postaví z toho, co je (i jen lokomotiva). Každé
  `railcarToBottom` pak volá `_gtrRefill()`, který vlak průběžně doplní až na 3 (R6).

**Pokračování po frontě** (CLAUDE.md, tabulka `AFTER_QUEUE` v logic/characters.js):
konečná dostane vlastní druh **`GTR_EOTL`** (krokovač pokračuje po frontě – Manuelita si
v kroku b líže frontou). Vnější pokračování drží krokovač v `ret` **ve stejném slovníku**
(`'BEGIN_TURN'`, nebo `'PLAY'` = nic): konečná uvnitř startu tahu nastaví
`ret: 'BEGIN_TURN'` a po kroku h ho předá `_continueAfterQueue(ret)` / `_runAfterQueue(ret)`.
„Žádné dva naráz" hlídá jeden slot sám (srážky `_afterQueueClash`), zvláštní
strukturální test není potřeba.

### 2.10 Použití vagonů

| Druh | Kdy | Akce |
|---|---|---|
| **trvalý** | sám, dokud leží (dotazy v `computeDistance`, `computeCanHit`, Indiáni/Duel, start tahu) | – |
| **odhoď** | ve svém tahu ve fázi PLAY, **i v tahu, kdy ho hráč získal** (R11) | `gtr_use { cardId, … }` |
| **reakce** | mimo tah v obraně: Zavazadlový vůz jako Vedle! nebo jako BANG! (Duel, Indiáni); Služební vůz (jiná modrá karta jako Vedle!); Spací vůz (jiná modrá jako BANG!, 1×/tah) | rozšířený `respond_to_card` (`gtrCar`, `gtrPayCard`) |

- **Laso** (Fistful) a **Belle Star** (v jejím tahu cizí karty): vagony bez efektu.
  Trvalé neplatí, „odhoď" ani reakce nejdou použít. Dotaz `_boardDead()` / `_belleIgnoresBoard`,
  stejně jako u zelených karet.
- Fáze, které vagony zakládají: `GTR_CATTLE` (Dobytčák: 1 ze 3 vrchních karet odhozu),
  `GTR_MAIL` (Poštovní: komu dát kterou ze 3 líznutých), `GTR_LOUNGE` (Salonní: který ze 2
  vagonů komu), `GTR_CIRCUS` (Cirkusácký: ostatní postupně od souseda vlevo vybírají kartu
  ve hře), `GTR_GHOST_GIVE` (šerif musí Vagon duchů dát jinému).
- Osobní vůz a Vagon s uhlím cílí **přes `_enterTargetSelection`** (jediný vstup do
  `SELECTING_TARGET_CARD`). **Okno úniku se neotevře**, vagon není hnědá karta (bez
  `opts.card`, R10).
- Každá nová fáze potřebuje **descriptor v registru fází** – `registerPhase` v
  core/trainRobbery.js (aktér, čekací štítek, nouzová akce `safeAction`, u fází fronty
  `queueOwned`; viz [core/phases.js](../core/phases.js)) – a rozhodnutí bota.
  **Strukturální testy** (`test/phases.test.js`, „bot má větev pro každý kind") spadnou
  dřív, než na chybějící zrcadlo přijde zátěž.

### 2.11 Vagon duchů = Duch z Údolí stínů

Pravidlo je skoro totožné: hráč ve hře s nulou životů, nesmí získat ani ztratit život, na
konci tahu odhodí ruku, odchází ze hry ztrátou karty, bez odměny a bez Vulture Sama.
**Žádný druhý mechanismus:**

- `hasDuchCard(p)` ([core/distance.js](../core/distance.js)) vezme i `effect ===
  'GTR_GHOST_CAR'`. Celá trojice `isVosGhost`/`staysInPlay`/`isInPlay`, tabulka `LIFE_OK`
  a úklid `_vosGhostSettle` pak platí beze změny.
- **Rozdíly** (ošetřit u vyložení, ne v predikátech):
  - Vagon duchů jde **na kohokoli kromě šerifa**, i na živého a na sebe (Duch jen na
    vyřazeného). Živý držitel je normální hráč. Duchem se stane až místo vyřazení:
    `handlePlayerDeath` se zeptá `hasDuchCard` a hráč zůstane ve hře.
  - Na vyřazeného ho **vrací do hry** s nulou (stejná cesta jako Duch).
  - **Výhybka:** kdo Vagon duchů ztratí s nulou životů, vypadává hned. To už umí
    `_vosGhostSettle`. Šerif ho Výhybkou získat nesmí (`gtrSwitchOk`).
  - **Na Ducha se nestřílí** (`computeCanHit`), stejně jako u Údolí stínů.
- Jméno zůstává `hasDuchCard`, mění se jen komentář. Přejmenování by šlo napříč celým
  Údolím stínů bez užitku.

### 2.12 Redakce stavu

| Pole | Redakce |
|---|---|
| `deck.railcars` | jen počet (lícem dolů, pořadí tajné) |
| `gtrStationPile` | jen počet (pořadí tajné; obsah je veřejný: všech 13 mínus odkryté) |
| `pendingGtrMap.cards` | jen vlastníkovi (Mapa kouká potají) |
| `pendingGtrMail.cards` | jen vlastníkovi (karty jsou v jeho ruce, redakce ruky to řeší sama) |
| `pendingGtrCattle.cards` | veřejné (odhoz leží lícem nahoru) |
| `gtrTrain`, `gtrStations` | veřejné |

`redactState` v [server/rooms.js](../server/rooms.js) + test v `test/server.rooms.test.js`
(vzor redakce `gearDeck`).

### 2.13 Vzhled na stole: dvě varianty (nastavení „Stůl")

Hráč si v nastavení volí, jak se vlak (a obchod Zlaté horečky) ukáže:

| Varianta | Co je na stole | Cena |
|---|---|---|
| **A. Celý stůl** (výchozí na PC) | všechno jako ve fyzické hře: **řada karet stanic a pod ní řada karet vlaku** (lokomotiva + vagony, celé karty), vedle **obchod Zlaté horečky** (rub + 3 nabídky lícem nahoru) | celá scéna se rovnoměrně zmenší, a to tím víc, čím víc toho v pásu je (tabulka níž) |
| **B. Kompaktní** (výchozí na mobilu) | souvislý pás z ořezů karet vlaku, tlačítka **„🚂 VLAK"** a **„💰 OBCHOD"**, celé karty v překryvném okně | nic se nezmenšuje |

Nastavení je **čistě zobrazovací a osobní**: pravidla ani server se ho netýkají, každý
hráč u stolu může mít jiné. Ukládá se jako `bangTableMode` (`'full'` | `'compact'`)
v localStorage, stejně jako přepínač PC/mobil (`bangUiMode`). Přepnout jde v menu
Nastavení i za hry v herním menu ☰. Přepíná se za běhu jako `setUiMode` (game.js):
`applyStage()` → přepočet jeviště a `renderUI()`.

#### A. Celý stůl

**Princip: pás uprostřed stolu, horní polovina se odsune, celek se oddálí.** Nic se
nezmenšuje zvlášť. Jeviště jen naroste o výšku `D`, kterou pás potřebuje, a kamera ho
celé zobrazí. Všechno ostatní se tak zmenší jedním poměrem `1080 / (1080 + D)`: soupeři,
moje zóna, balíčky, tlačítka, texty. Všechny dnešní invarianty rozložení i animace
zůstávají v platnosti, protože se pracuje pořád ve stejných souřadnicích.

**Kde jde stolem řez.** Ověřeno skriptem nad skutečnými pozicemi (desktop 16:9, soupeři
s plnou rukou, 6 kartami na stole a 5 životy, 3–8 hráčů):

- **Rovný vodorovný řez nejde.** Desky bočních soupeřů leží na výšku přes y 290–415,
  takže by je každá přímka přeťala.
- **Jde ale posun po celých místech u stolu:** soupeři s kotvou nad y 400 (všichni horní
  a u 5–8 hráčů i horní boční) se posunou o `D` nahoru **jako celek**, se vším, co k nim
  patří (stůl, ruka, portrét, životy, jmenovka). Ostatní zůstanou. Protože se posouvá
  kotva, stačí na to jedno místo v `positions.js` (`_stretchAnchors` / nová
  `_tableShift(anchor)`), ze kterého se odvozuje všechno ostatní.

| Hráčů | Horní skupina končí na | Dolní skupina a balíčky začínají na | Šířka pásu |
|---|---|---|---|
| 3 | 363 | 455 (balíček) | **celé jeviště** (oba soupeři sedí nahoře) |
| 4 | 363 | 455 (balíček) | **jen mezi bočními soupeři, x ≈ 400–1520** (sedí v půli výšky, y 326–900) |
| 5 | 363 | 420 (portrét dolního bočního) | celé jeviště |
| 6–7 | 407 (portrét horního bočního) | 445 | celé jeviště |
| 8 | 396 | 456 | celé jeviště |

Balíčky událostí High Noon + Fistful srovnané nad sebou mají vrch už na y 370, takže by
pás uprostřed přetnuly. V režimu A se proto **řadí vedle sebe** (`eventStack:
'horizontal'`, stejně jako dnes na mobilu): Fistful vlevo od dobíracího balíčku, Divoký
západ o krok dál. Celá řada balíčků pak začíná na y 455.

**Co je v pásu** (karty na výšku v měřítku balíčku `scaleDeck` 0,30, tj. 97 × 150 px,
sloupec 105 px):

```
  pás vlaku (N + 5 sloupců)                                                  obchod (4 sloupce)
  ┌────┬────┬────┬────┬────┬────┬────┬────┬────┬────┬────┬────┬────┐  ┌────┬────┬────┬────┐
  │    │    │    │    │STAN│STAN│STAN│STAN│STAN│STAN│STAN│STAN│ ┃  │  │    │    │    │    │
  │    │    │    │    │ 1  │ 2  │ 3  │ 4  │ 5  │ 6  │ 7  │ 8  │ ┃K │  │    │NAB.│NAB.│NAB.│
  │rub │čeká│čeká│čeká├────┼────┼────┼────┤    │    │    │    │ ┃O │  │ rub│ 1  │ 2  │ 3  │
  │vag.│    │    │    │VAG │VAG │VAG │LOKO│    │    │    │    │ ┃N │  │vyb.│    │    │    │
  │    │    │    │    │    │    │    │    │    │    │    │    │ ┃E │  │    │    │    │    │
  └────┴────┴────┴────┴────┴────┴────┴────┴────┴────┴────┴────┴────┘  └────┴────┴────┴────┘
   řada stanic nahoře; řada vlaku o 100 px níž, takže vagon překryje spodní třetinu stanice
   (cena v horní části karty stanice zůstane vidět, jako ve fyzické hře)
```

- **Výška pásu:** stanice 150 + posun řady vlaku 100 + popisky ≈ **260 px**.
- **Šířka:** vlak má `N + 5` sloupců (balíček vagonů, 3 čekající, N stanic, konečná), tedy
  8 hráčů 13 × 105 = 1365 px. Obchod má 4 sloupce + mezeru ≈ 450 px. Dohromady 1815 px:
  vejde se to vedle sebe do 1880 px šířky jeviště.
- **4 hráči** (pás jen ~1120 px): vlak sám se vejde (9 sloupců, 945 px). S obchodem vedle
  ne, takže se oba zúží na měřítko ~0,23. Stohovat je pod sebe by stálo dalších 170 px
  výšky a oddálilo by to celou scénu víc, než zúžení zmenší karty v pásu.
- **Jen obchod** (Zlatá horečka bez vlaku): pás vysoký ~170 px. **Nic z toho:** `D = 0`
  a stůl je pixelově dnešní.

**Výsledné oddálení scény** (desktop 16:9, odhad z měření; přesná čísla dá geometrie
`tableBand` a hlídá je test):

| V pásu je | 3 hráči | 4 hráči | 5–8 hráčů |
|---|---|---|---|
| nic | 1,00 | 1,00 | 1,00 |
| obchod | ~0,93 | ~0,93 | ~0,90 |
| vlak | ~0,86 | ~0,86 | ~0,82 |
| vlak + obchod | ~0,86 | ~0,90 (karty pásu 0,23) | ~0,82 |

Při 0,82 má karta soupeře na monitoru 1080p asi 72 px místo dnešních 88. Podržení
kurzoru (`startCardZoom`) ukáže kteroukoli kartu celou, takže čitelnost textu karty
neutrpí. **Na vyšších displejích (16:10, 4:3) je nahoře a dole volné místo už dnes**
(`computeStage` dává `dy`). Pás ho spotřebuje dřív, než začne scénu zmenšovat. Na 16:10
(jeviště 1920 × 1200) je volných 120 px, takže se scéna oddálí jen o zbytek `D − 120`.
Na 4:3 (1920 × 1440) se pás vejde celý a nic se nezmenší.

**Jak se to postaví (vše čisté, v `core/layout.js`, testovatelné v Node):**

- `tableBand(L, total, content)` → `{ D, rect, cols, trainScale, train: {...}, shop: {...} }`.
  `content` = `{ train: N | 0, shop: bool }`. Vrací `D = 0`, když se nic nekreslí nebo
  když je režim B.
- `computeStage(vw, vh, extraTop = 0)`: návrhová výška je
  `max(1080 + D, výška z poměru stran)`. Volné místo, které jeviště na vyšším displeji
  má už dnes, se tak použije jako první. Horní okraj leží o `D` výš (`top − D`), dolní
  zůstává. Kamera (applyStage v game.js) centruje na střed nové výšky.
- `_tableShift(anchor)` v `positions.js`: kotva s `y < 400` dostane `y − D`. Všechny
  pozice soupeře (stůl, ruka, portrét, životy, statusy, mrtvá role, Greygory, vybavení,
  Lucky Duke) se odvozují od kotvy, takže se posunou samy.
- **Audit pevných `y < 400`**, které nejsou soupeři (bannery fáze, info o kole, tlačítka
  u horního okraje, intro): co se má držet horního okraje, se přepíše na
  `stageTop() + offset`. Ostatní zůstává. Seznam vznikne grepem v rámci fáze S0.
- `D` závisí na počtu hráčů a zapnutých rozšířeních. `applyStage()` se proto volá i tehdy,
  když `room_update` změní klíč `(tableMode, total, gtr, zlata_horecka)`, typicky na
  začátku hry a při další hře. Uprostřed hry se `D` nemění: vyřazený hráč místo
  u stolu drží.
- Intro cinematika drží pozice jako hotové souřadnice → po přepnutí režimu
  `_introRelayoutPlaced()` (jako u `setUiMode`).
- **Hokynářství zvedá balíčky o 120 px (`storeLift`), tedy přímo do pásu.** Celý pás
  (vlak i obchod) proto po dobu cinematiky zprůhlední, stejně jako pás v režimu B (tween
  souběžný s `animatePileLift`). Hlídá to invariant v `test/tableBand.test.js`: zvednutá
  řada balíčků smí pás překrýt jen tehdy, když je pás skrytý.

**Ovládání v režimu A (bez okna):**

- **Vagon:** klik na zaplatitelný vagon (zelený obrys, jen u `!App.blockInput`) ho zvedne
  a nad pásem se ukáže **platební lišta**. Je to tatáž komponenta jako spodek okna
  „Vlak" z režimu B, jen ukotvená nad pásem: čím se dá zaplatit, „+ POSUNOUT ZDARMA"
  s náhledem posunu a „ZRUŠIT". Platit jde i klikem rovnou na zvýrazněnou kartu v ruce.
- **Obchod:** klik na nabídku = koupit. Nekoupitelná je zašedlá a důvod
  (`gearBuyReason`) se ukáže v tooltipu. Nákupní logika se z `renderGearShopOverlay`
  vytáhne do sdíleného `gearBuyClick(card)`, ať ji volají obě varianty.
- Okno „Vlak" ani okno obchodu se v režimu A neotevírají (není co ukázat navíc).
  Vodojem, Sancho, Benny, Vagon duchů a Plošinový vůz fungují stejně, jen se kliká
  rovnou do pásu.

**Animace v režimu A** (§2.15) jsou tytéž události, jen s jinými souřadnicemi. Odpadá
krok „ořez se zvětší v celou kartu", karta už celá je. `gtr_restart` překlopí celé karty
stanic (`animateCardFlip` ve vlně). Nákup v obchodě letí z políčka nabídky a nová nabídka
přijede z rubu balíčku vybavení s překlopením. Všechny pozice berou animace z
`tableBand`/`trainSlots`, takže kód je pro obě varianty jeden.

**Mobil:** režim A jde zapnout i tam, jen není výchozí. Na mobilu je to dokonce
jednodušší: soupeři sedí v jedné kompaktní řadě nahoře (y 12–440), takže se posune
**celá řada** a pás vznikne mezi ní a balíčky (vrch 455) přes celou šířku jeviště, i při
4 hráčích. Pás potřebuje ~260 px a volných je jen 15, takže `D ≈ 255` a scéna se oddálí
asi na **0,81**. Na telefonu je to znát (karty soupeřů jsou na mobilu už tak malé). Proto
u volby v nastavení stojí poznámka „na malém displeji budou karty drobné – celé je ukáže
podržení prstu". Ruka (y 962, měřítko 0,46) se oddálí stejně jako všechno ostatní, takže
zůstane největší věcí na obrazovce.

**Pořadí:** mechanismus režimu A **nezávisí na vlaku**. Dá se postavit a vyzkoušet
předem na obchodu Zlaté horečky, který ve hře už je (fáze S0–S1, §8). Vlak pak do
hotového pásu jen přibude.

Schéma: [`docs/vlakova-loupez-stul-cely.svg`](vlakova-loupez-stul-cely.svg) (8 hráčů,
vlak + obchod).

#### B. Kompaktní stůl (hybrid)

Dosavadní návrh: pás z ořezů, mobilní tabulka a okno „Vlak". Navíc jsou tu **tlačítka
„🚂 VLAK" a „💰 OBCHOD"** na levém konci pásu (na mobilu v tabulce). Dnes se obchod otevírá
jen klikem na rub balíčku vybavení. To zůstane, tlačítko ho jen zviditelní.

**Co je k dispozici.** Ověřeno skriptem nad `tableRects` z `test/positions.test.js`
(soupeři s plným stolem i rukou, 3–8 hráčů, všechny tři balíčky událostí, obchod Zlaté
horečky):

| Profil | Volné místo pro vlak | Proč tam |
|---|---|---|
| desktop (16:9, široké, vysoké) | **x 395–1115, y 366–454** (≈ 720 × 88 px) | mezi spodkem 2. řady stolu horních soupeřů (363) a vrchem plného balíčku (455); vpravo končí před srovnanými balíčky událostí High Noon + Fistful (x 1121) |
| mobil | **x 30–362, y 446–650** (≈ 330 × 200 px) | vlevo od balíčků; Divoký západ na mobilu sedí na x 371–579 |

Celé karty se tam nevejdou: 12 sloupců karet na výšku by při 88 px výšky měřilo 57 px
na sloupec a karta by byla vysoká 88 px, tedy bez místa na stanice. **Proto tři vrstvy:**

**1. Pás na stole (desktop): ořezy, které tvoří souvislý vlak.**

Karty vagonů i lokomotivy kreslí ve spodním pruhu vlak na kolejích (podklad §1). Položené
vedle sebe tvoří souvislý vlak. Pás proto ukazuje jen **ořez spodního pruhu** každé karty
(Phaser `setCrop`, obdélník `GTR_TRAIN_CROP` v core/layout.js, laditelný podle dodaného
artu). Nad ním leží **cedule stanic**: malá dřevěná tabulka s cenou kreslená textem
(`BANG!`, `♠`, `Pivo`, `10–A`, `2–9`, `Modrá`, `Vedle!`, `Panika / Cat`, `−1 ♥`, `2 karty`).
Ořez artu stanice by byl při 55 px nečitelný.

```
 y 363 ── spodek 2. řady stolu horních soupeřů ──────────────────────────────────────────
         x 400                                                                    x 1110
 y 368  ┌───┬────────────────────────────────────────────────────────────────────┬────┐
        │▓▓▓│                     [BANG!] [ ♠ ] [Pivo] [10–A] [2–9] [ ♥ ]       ┃KO- │ cedule stanic
        │▓▓▓│                       ┊       ┊      ┊      ┊      ┊      ┊        ┃NEČ-│
        │▓▓▓│  ▭▭▭▭▭  ▭▭▭▭▭  ▭▭▭▭▭ ▣▣▣▣▣                                       ┃NÁ  │ vlak = ořezy
        │▓▓▓│ ═════════════════════════════════════════════════════════════════  ┃    │ kolej
 y 452  └───┴────────────────────────────────────────────────────────────────────┴────┘
          ↑      ↑ 3 čekající vagony   ↑ lokomotiva pod 1. stanicí (začátek hry)
   balíček vagonů (rub)
 y 465               [balíček] [odhoz]      [HN rub] [HN akt.] [vybavení]
```

Stůl režimu B s 8 hráči a vlakem uprostřed hry (lokomotiva pod 4. stanicí) je ve schématu
[`docs/vlakova-loupez-stul.svg`](vlakova-loupez-stul.svg). Pás vlaku, volné místo a balíčky
jsou tam ve skutečných souřadnicích, obrysy soupeřů jen přibližně.

- **Sloupce:** 3 čekající + N stanic + 1 konečná. Šířka sloupce
  `min(92, (710 − 48) / (N + 4))`: 4 hráči 82 px, 6 hráčů 66 px, 8 hráčů 55 px. Ořez vagonu
  je vysoký zhruba 0,4 × šířka sloupce, cedule ~28 px, takže se to vejde i při 8 hráčích.
- **Balíček vagonů** je malý rub vlevo na začátku pásu. Odtud vagony přijíždějí a sem
  jdou odhozené.
- **Konečná** je zarážka vpravo (svislá čára + nápis). Lokomotiva, která ji přejede,
  zmizí za ní.
- **Stavy:** čekající vagony (vlevo od 1. stanice) mají alfa 0,55. Vagon, který si hráč na
  tahu může vzít a zaplatit, má zelený obrys (jen u `!App.blockInput`, konvence). Ostatní
  vagony v dvojici jsou bez obrysu.
- **Zoom:** podržení kurzoru nad ořezem ukáže celou kartu (`startCardZoom`). Karty jsou na
  výšku, takže dnešní zoom funguje beze změny. Nad cedulí se ukáže celá karta stanice.
- **Klik na pás otevře okno „Vlak"** (vrstva 3), u vagonu rovnou s ním vybraným.
- Během cinematiky **Hokynářství** se balíčky zvednou o 120 px a pás by přikryly. Pás
  proto po dobu cinematiky zprůhlední (alfa 0, tween se zvednutím, vzor
  `animatePileLift`). Leland je jediné místo, kde se to potká s vlakem, a vlak tou dobou
  stejně stojí na konečné.
- Geometrie `trainStrip(L, n)` v [core/layout.js](../core/layout.js), invarianty
  v `test/positions.test.js`: pás minul soupeře, balíčky, události, obchod, zásobu žetonů
  a řadu Pokeru pro 3–8 hráčů na všech pěti variantách jeviště (vzor testu Pokeru).

**2. Mobilní tabulka: místo pásu jen „jízdní řád".**

Na mobilu je volná kapsa vlevo od balíčků úzká (330 px). Pás by měl sloupce po 25 px.
Místo něj **tabulka**:

```
 x 40                           x 360
 ┌──────────────────────────────┐ y 450
 │ ▣▣▣▣ Ironhorse                │  ořez lokomotivy + strana
 │ ● ● ● ○ ○ ○    stanice 3 / 6  │  tečky = stanice, plná = projetá
 │ ▭▭▭ ▭▭▭ ▭▭▭  (vlak, ořezy)    │  3 vagony za lokomotivou
 │ [  VZÍT VAGON  ]              │  jen v mém tahu, když to jde
 └──────────────────────────────┘ y 640
```

Ťuknutí otevře okno „Vlak". Geometrie `trainWidget(L)`, stejné invarianty.

**3. Okno „Vlak": celé karty, výběr a platba (oba profily).**

Překryvné okno jako obchod Zlaté horečky (`renderGearShopOverlay`), vlastní hloubka
`TRAIN_DEPTH`. Otevírá se klikem na pás nebo tabulku, ve svém tahu i tlačítkem
**„🚂 VLAK"** ve slotu `abilExtraSlot`.

```
┌─────────────────────── 🚂 Vlak · stanice 3 z 6 · lokomotiva Ironhorse ───────────────────────┐
│                                                                                              │
│                         [Boom ][Cripp][Silve][Fort ][Yooma][Santa]   ┃                       │
│                         [Town ][Crack][rado ][Woth ][     ][ Fe  ]   ┃ KONEČNÁ               │
│     [čeká ][čeká ]      [Služ.][Sou- ][LOKO ]                        ┃                       │
│     [     ][     ]      [vůz ✓][kromý]                               ┃                       │
│                                                                                              │
│ ─ Zaplať za Služební vůz · Boom Town: karta BANG! ────────────────────────────────────────── │
│     z ruky: [BANG!] [BANG!]        zpředu: –                                                 │
│     [ POSUNOUT ZDARMA ]                                                     [ ZAVŘÍT ]       │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

- Stanice jako celé karty (měřítko ~0,36). Vagon pod stanicí ji překrývá zhruba od
  poloviny dolů, takže cena (horní polovina karty stanice) zůstane vidět. Totéž dělá
  fyzická hra.
- **Klik na vagon v dvojici** → spodní lišta ukáže, čím se dá zaplatit (karty z ruky
  i zepředu, podle `gtrPayOk`). Klik na kartu odešle `gtr_take` (u `TWO_ANY` dvě karty,
  pak „ZAPLATIT"). Nezaplatitelný vagon je šedý a v liště je důvod („nemáš pikovou kartu").
- **„POSUNOUT ZDARMA"** je přepínač s náhledem: vlak se v okně posune o sloupec (dvojice se
  přepočítají) a lišta to zohlední. Odešle se až s braním (atomicky, §2.8).
- **Vodojem / Sancho:** klikat jde na všechny vagony včetně čekajících, lišta nechce platbu.
- **Benny Brawler:** okno po vzetí zůstane otevřené.
- **Vagon duchů / Plošinový vůz:** po kliku na vagon se okno zavře a hráč klikne na hráče
  na stole (zvýraznění cílů, banner „Komu dáš Vagon duchů?", šerif nesvítí). Teprve pak
  odejde `gtr_take` s `placeOn`.
- Mimo svůj tah (nebo divák) je okno jen ke čtení.
- `App.blockInput = true` po každém odeslání. Zvýraznění se odvozuje i od `!App.blockInput`.
  Okno se odesláním zavře a příchozí `room_update` ho překreslí, jen když zůstává otevřené
  (Benny).

**Vagony před hráči** jsou obyčejné karty na výšku. Sedí do pásu vyložených karet
(`boardBand`) beze změny geometrie. U soupeřů po stranách se otáčí jako ostatní karty.

Po každé změně renderu **požádat uživatele o ověření v prohlížeči** (canvas nevidím).

### 2.14 Ovládání mimo okno

- Vagon „odhoď" ve vlastním pásu karet: klik → `gtr_use` (s cílem, když je potřeba:
  Osobní, Vagon s uhlím, Zavazadlový jako Panika/Cat Balou/BANG!). Vzor `ad_use`.
- **Zippy Roy:** tlačítko „POSUNOUT VLAK" ve slotu schopností (1×/tah).
- **Plnou parou vpřed:** po výběru karty dvě tlačítka „ZDVOJNÁSOBIT" / „ZRUŠIT" (vzor
  přepínače „ZAHRÁT JAKO BANG!"). Volba jde se zahráním (`fullSteam: 'double'|'cancel'`),
  strana lokomotivy je vidět. Nová fáze tedy není potřeba.
- **Výhybka:** výběr své karty a pak cizí karty klikem. Posílá se `{ mine, theirs }`.
- **Vlaková loupež:** cíl kdokoli (bez dostřelu). Cíl pak v liště u každé své karty ve
  hře volí „ODHODIT" / „BANG!" (fáze `GTR_ROBBERY`, karta po kartě).
- **Evan Babbit:** v obraně proti kartě BANG! tlačítko „ODKLONIT (♠)", pak klik na hráče ve
  vzdálenosti 1 (§5).
- **Sgt. Blaze:** u hromadné karty po výběru karty „VYJMOUT HRÁČE" a klik (posílá se
  `exempt`). Na konečné ve svém tahu fáze `GTR_BLAZE`.

### 2.15 Animace: `core/trainAnim.js`

**Úroveň jako dosud: karty se posouvají, otáčejí a překlápějí.** Žádné částice, záblesky,
kouř ani kreslené sprity. Nové je jen to, co ve hře dřív nebylo: **jedoucí vlak** a **let
vagonu mezi pásem, stolem a balíčkem vagonů**.

Časování na jednom místě (vzor `core/vosAnim.js`/`core/armedAnim.js`). Klient je přehrává
(`net/handlers.js`), fronta animací podle nich drží stav (`ANIM_MS`/`_animDurationMs`)
a server o stejnou dobu drží boty (`room._gtrBlockUntil`). Pravidla zapisují do
`_gtrAnim` a posílá to `flushGtrAnim` (server/anim.js), vzor `_vosAnim`.

**Nové animace:**

| Animace | Co je vidět | ~ms |
|---|---|---|
| `gtr_advance` | celý vlak (lokomotiva + vagony) **sjede o sloupec doprava** (ease in-out); cedule stanic stojí. Víc sloupců (Plnou parou vpřed) = jeden plynulý pohyb, 150 ms na sloupec | 600 |
| `gtr_take` | ① ořez vagonu se zvedne a **přejde v celou kartu** (karta na výšku v šířce sloupce, ořez pod ní zmizí); ② karta **přeletí do pásu vyložených karet** hráče (`startScale` = šířka sloupce / 325, `endScale` = `sideScale(idx)`, `exactAngle` k boku soupeře); ③ vagony za ním se **dosunou o sloupec**; ④ z balíčku vagonů **vyjede nový** na konec vlaku a cestou se otočí lícem (flip) | 500 + 300 + 450 |
| `gtr_to_rail_deck` | vagon, který opouští hru (Cat Balou, platba, použití, vyřazení, Vagon s uhlím), letí z pásu karet **na balíček vagonů** a v půli letu se **překlopí rubem** | 450 |
| `gtr_eotl_arrive` | vlak vyjede za poslední stanici a **zajede za zarážku konečné** (ořezy se postupně ořízne o zarážku, žádné prolínání) | 600 |
| `gtr_restart` | ① cedule stanic se **překlopí** (scaleX → 0) ve vlně zleva doprava a vrátí se s novou cenou; ② balíček vagonů se krátce **zamíchá** (posun vrchních karet tam a zpět, vzor míchání balíčku); ③ lokomotiva vyjede z levého okraje na 1. stanici a cestou se **otočí na druhou stranu** (flip Ironhorse ↔ Leland); ④ 3 vagony vyjedou z balíčku vagonů na čekající místa (s odstupem) | 700 + 400 + 450 + 600 |
| `gtr_switch` | dvě karty si **prohodí místa**, letí křížem současně (`exactAngle`, start/end podle stran) | 600 |

**Existující animace (beze změny, jen nový spouštěč):**

| Situace | Animace |
|---|---|
| platba stanice z ruky / zepředu | `hand_to_discard` / `board_to_discard` (vagon `gtr_to_rail_deck`); Tombrock = posun po kartě životů |
| Ironhorse | každý cíl jako zásah Fistful of Cards (banner „Ironhorse: BANG!"); ztráta života posunem |
| Leland | celá cinematika Hokynářství (pás po tu dobu zprůhlední) |
| Vagon duchů / Plošinový vůz na jiného hráče | `gtr_take`, jen cílem je jiný hráč |
| Salonní vůz | 2× vyjetí z balíčku vagonů a let celé karty k hráčům (jako `gtr_take` ④ + ②) |
| Osobní vůz | `panic_sequence` se `stolenIndex`; vagon ze stolu `toBoard: true` |
| Vagon s uhlím | jednotné líznutí + `gtr_to_rail_deck` z cizího stolu |
| Dobytčák | 3 vrchní karty odhozu se zvednou nad odhoz lícem nahoru, vybraná letí do ruky, zbylé dosednou zpět (vzor řady Kita Carlsona, ale z odhozu) |
| Poštovní vůz | jednotné líznutí 3 karet, pak let jedné karty z ruky do cizí ruky (vzor `grinner_give`) |
| Cirkusácký vagon, Vlaková loupež (odhoz) | `board_to_discard` / `gtr_to_rail_deck` karta po kartě |
| Expresní vůz | `gtr_to_rail_deck`, odhoz ruky (existující let do odhozu), banner nového tahu |
| Mapa | 2 karty z balíčku se zvednou: vlastník je vidí překlopené, ostatní rub (vzor Kita Carlsona). Odhozená letí do odhozu, druhá se vrátí na balíček. **Míchání uprostřed** (méně než 2 karty) jako `_revealAnim` |
| Kaktus, Jídelní vůz, Nejhledanější, Revolver s nožem | existující animace sejmutí (umí míchání uprostřed), léčení/ztráta posunem po kartě životů |
| K zemi! | karta BANG! letí z odhozu do ruky bránícího (let z odhozu jako u Úhybu proti Slabovi) |
| Revolver s nožem J–A | karta letí z odhozu zpátky do ruky střelce (vzor Thunderer) |
| Pokladna, Jimmy Texas, Manuelita, Příští stanice, Shade O'Connor, Odškodnění | **jednotné líznutí**, žádná vlastní animace (paměť „Líznutí jsou jednotná") |
| Pytel peněz | animace kopírovaného efektu |

Letící karty startují ve velikosti zdroje a dosedají ve velikosti cíle
(`startScale`/`endScale`). Karta lícem nahoru z bočního stolu má `exactAngle: true`
(konvence z CLAUDE.md).

### 2.16 Server: akce, guard, ledger, log, kronika

- **Nové akce:** `gtr_take`, `gtr_use`, `gtr_eotl_pass` (vzdát se šance na konečné),
  `gtr_shade`, `gtr_blaze`, `gtr_robbery`, `gtr_circus`, `gtr_map`, `gtr_cattle`,
  `gtr_mail`, `gtr_lounge`, `gtr_ghost_give`, `gtr_zippy`. **Rozšířené payloady:**
  `play_card`/`play_special` (`fullSteam`, `exempt`, `mine`/`theirs`), `respond_to_card`
  (`gtrCar`, `gtrPayCard`, `evanDivert`).
- **Guard** (`server/guard.js`): akce do `TURN_ACTIONS`/`SELF_ACTIONS` podle aktéra.
  Guard je fail-closed – nezařazená akce shodí registraci handleru.
  `GTR_SHADE`, `GTR_ROBBERY`, `GTR_CIRCUS` jedná někdo jiný než hráč na tahu, takže větev
  `pendingActor`. Test `test/server.handlers.test.js` má počet eventů natvrdo, je potřeba
  ho upravit.
- **Ledger** (`server/ledger.js`): Vlaková loupež, Revolver s nožem, Osobní vůz a Vagon s uhlím na
  X = nepřátelské; Plošinový vůz na X = nepřátelské; Vagon duchů na X = přátelské; Poštovní
  vůz dá X kartu = přátelské; Salonní vůz dá X vagon podle ceníku; Výhybka podle rozdílu
  hodnot prohozených karet; Evan odkloní na X = nepřátelské; Sgt. Blaze vyjme X = přátelské.
- **Log:** `glog.rule` pro každý posun (odkud, kam, proč), braní (kdo, co, stanice, čím
  zaplatil), konečnou (efekt, ×times, vyjmutý) a restart (nové stanice, strana lokomotivy).
- **Kronika** ([core/chronicle.js](../core/chronicle.js), `CHRONICLE_TYPES`): nové veřejné
  záznamy `train` (posun, konečná, restart) a `railcar` (vzal / použil / odhodil). Platba je
  veřejná (karta jde lícem do odhozu). Mapa a Poštovní vůz jen „podíval se", „dal kartu".

### 2.17 Spolupráce s ostatními rozšířeními

| Rozšíření / karta | Chování |
|---|---|
| **Dodge City** | Pat Brennan ukradne vagon do hry (`_gtrTake`); José Delgado vagon nikdy (není v ruce); Belle Star vypíná cizí vagony; Apache Kid: Ironhorse nemá barvu, takže ho zasáhne; Elena Fuente stanici Dodgeville nezaplatí (R8); Chuck Wengam s Vagonem duchů a nulou životů schopnost nepoužije (nesmí ztratit život); Vera Custer smí kopírovat nové postavy |
| **High Noon** | Kocovina: schopnosti nových postav neplatí (ani Zippy, Sancho, Benny); Požehnání/Prokletí: barvy stanic a sejmutí přes `_effSuit`; Daltonové: vagon odhodit NEJDE (výjimka, rozhodl uživatel 24. 12.); Město duchů: duch smí ve svém tahu vagon vzít, Tombrock nezaplatí; událost se odkryje **před** posunem vlaku (R2) |
| **Fistful** | Soudce: vzít vagon smí (není to vyložení karty z ruky, R10); Laso: vagony bez efektu; Vendeta: na tahu navíc se vlak neposouvá (R3); Odražená střela: smí zničit vagon (jde pod balíček vagonů); Opuštěný důl: Mapa kouká na dobírací balíček (R19); Léčka: vagony se počítají od jedničky dál jako Mustang/Hledí (konvence hry, docs/pravidla/fistful-udalosti.md); Odstřelovač: dvě karty BANG! → Soukromý vůz chrání (`sniperTargetOk`) |
| **Divoký západ** | Sacagaway: nic nového; Zuřivá Doroty / Lee Van Kliff: tabulka `GTR_KINDS` (vzor `AD_KINDS`) říká, co smí poručit a zopakovat (Výhybka, Vlaková loupež, Příští stanice ano; Plnou parou vpřed a Vodojem ne, R13); Lady Růže: pole se sedadlem do `SEAT_KEYS`; Hřbitov / Helena: vagony zůstávají ležet |
| **Zlatá horečka** | vybavení není karta ve hře (stanice, Výhybka, Vlaková loupež, Cirkusácký vagon ho nevidí); Ironhorse nikdo nezpůsobil, takže valoun způsobiteli nikdo; stín (Stínoví pistolníci) Tombrock nezaplatí |
| **Údolí stínů** | Vagon duchů = Duch (§2.11); Henry Block střílí na toho, kdo mu Osobním vozem / Vagonem s uhlím vozem bere vagon nebo kartu (stejné body háku jako Odškodnění); Obětavý skok platí na Ironhorse a Nejhledanějšího, ne na Tombrock (R9); Útěk/Mick Defender: Vlaková loupež, Revolver s nožem a Výhybka jsou hnědé karty na jediný cíl, takže okno úniku se otevře (karta jde v `opts.card`); vagony ne (R10) |
| **Ozbrojení** | oranžová není modrá (Deathwood); Nebezpečnými kartami se platit smí jako kartou ve hře (žetony se vrátí do zásoby samy, zásoba se počítá); Ms. Abigail ignoruje Vlakovou loupež / Revolver s nožem / Výhybku (jediný cíl); Stepní běžec smí opakovat sejmutí nových karet; Doroty/LVK: `GTR_KINDS` |
| **Hra pro 3** | bez šerifa → vlak posouvá `_eventFlipperIdx()`; Vagon duchů smí kdokoli; 3 stanice |
| **Hra pro 8** | 8 stanic, pás má 12 sloupců po 55 px |

---

## 3. Přehled háků

| Kde | Co přibude |
|---|---|
| `logic/entities.js` | `CardType.GTR_*`, kopírování `railcar`/`use`/`placeAny`/`notSheriff` v `Card`; `Deck`: `railcars`, `drawRailcar`, `railcarToBottom`, `reshuffleRailcars`; **`discard` přesměruje vagon**; `TRAIN_CHARACTERS`/`GTR_READY` |
| `logic.js` | shimy globálů nového zrcadla, require mixinu; `openStore(opts)` + trychtýř `_storeDone()`; `tryEndTurn`/`nextTurn`: líznutí na konci tahu (Pokladna, Jimmy Texas) i ve Vězení; `checkWinCondition` respektuje `_gtrDeferWin` |
| `logic/highNoon.js` | krok `_gtrSheriffAdvance` v `_runBeginTurn`; `_bangLimit` +1 za Dragoon |
| `logic/draw.js` | Mapa: fáze `GTR_MAP` po sejmutí, před schopnostmi (`_drawCountFor` se nemění) |
| `logic/checks.js` | Jídelní vůz: sejmutí na začátku tahu (vedle Dynamitu/Vězení, po nich); Vězení: Pokladna/Jimmy si líznou i při ztraceném tahu |
| `logic/play.js` | Vlaková loupež, Revolver s nožem, Výhybka, Nejhledanější, Pytel peněz, Plnou parou, Příští stanice, Vodojem; `_advanceMassAttack` větev `_gtrIronhorse`; Sgt. Blaze `exempt` ve všech hromadných vstupech |
| `logic/response.js` | Kaktus, K zemi!, Zavazadlový/Služební/Spací vůz jako reakce; Evan Babbit (odklonění = nový cíl téhož výstřelu); Vězeňský vagon (Indiáni/Duel) |
| `logic/combat.js` | `handlePlayerDeath`: vagony vyřazeného pod balíček vagonů, Vulture Sam je bere do hry (šerif + Vagon duchů → `GTR_GHOST_GIVE`); `_gtrDeferWin` |
| `logic/characters.js` | fronta odložených akcí: `GTR_SHADE`, `MANUELITA_DRAW`, `GTR_GHOST_GIVE`; `_pruneSuzyQueue` vyhazuje neplatné položky (Shade bez karty, vyřazený). Fáze vzniklé jen z fronty dostanou v descriptoru `queueOwned: true` (a do seznamu v `test/phases.test.js`) |
| `logic/valley.js` | `hasDuchCard` přes core; `_vosGhostSettle` beze změny |
| `logic/wildWest.js` | `SEAT_KEYS` nová pole; Doroty/LVK přes `GTR_KINDS` |
| `logic/trainRobbery.js` | **nový mixin** – všechno ostatní |
| `core/distance.js` | Plošinový vůz (+1 ke všem), Vyhlídkový vůz (−1 já, +1 na mě) v `computeDistance`; Soukromý vagon v `computeCanHit` (jen karta BANG!, prázdná ruka); `hasDuchCard` + Vagon duchů |
| `core/cardRules.js` | `isGtrRailcar`; `isBlueCard` bere vagon |
| `core/playability.js` | hratelnost nových karet (Pytel peněz jen ve svém tahu a s hnědou kartou navrchu odhozu; Revolver s nožem ne jako reakce v Duelu/proti Indiánům; Výhybka/Vlaková loupež cíle) |
| `core/trainRobbery.js` (registr fází) | `registerPhase` pro všechny nové fáze (aktér, štítek, `safeAction`, `queueOwned`); core/pending.js ani server/bots.js se nemění |
| `core/winCondition.js` | nikdo živý → „Bandité vyhráli!" |
| `core/layout.js` | `trainStrip`, `trainWidget`, `trainOverlay`, `GTR_TRAIN_CROP` |
| `core/botPolicy.js` | braní a ceník vagonů, platba, použití, reakce, fáze (§6) |
| `core/chronicle.js` | `train`, `railcar` |
| `server/rooms.js` | redakce (§2.12) |
| `server/anim.js` | `flushGtrAnim`, držení botů `_gtrBlockUntil` |
| `server/handlers.game.js` | nové akce; `toBoard` u krádeží vagonu |
| `server/guard.js`, `server/ledger.js`, `server/gamelog.js` | §2.16 |
| `view/train.js` | **nový** – pás, tabulka |
| `view/screens.js` | okno „Vlak", volby fází (`GTR_LOUNGE`, `GTR_MAIL`, `GTR_CATTLE`, `GTR_MAP`, `GTR_ROBBERY`, `GTR_SHADE`, `GTR_BLAZE`) |
| `view/board.js` | tlačítka (VLAK, POSUNOUT VLAK, ZDVOJNÁSOBIT/ZRUŠIT, ODKLONIT, VYJMOUT HRÁČE), zvýraznění cílů |
| `net/handlers.js` | přehrávání animací §2.15, cíl `board_to_discard` u vagonu = balíček vagonů |
| `game.js` | loader `EXPANSION_LOADERS.vlakova_loupez`, štítky (dokud chybí art), `CARD_LABEL_BORDER` beze změny (modrá/hnědá) |
| `index.html` | `logic/trainRobbery.js` po `logic.js`; `core/trainRobbery.js`, `core/trainAnim.js` mezi core; `view/train.js` po `view/board.js` |

---

## 4. Karty po jedné

### Stanice (V1)

Ceny v §2.8. Tombrock (`LIFE`) je jediná, která nebere kartu. „Uber si 1 život (nemůžeš
takto ztratit svůj poslední)" → nabízí se jen s ≥ 2 životy.

### Lokomotiva (V0 restart, V2 efekty)

Strana na startu **sejmutím** (české pravidlo, R1): ♣ nebo ♠ → Ironhorse, jinak Leland
(barva přes `_effSuit`, i když na startu hry žádná událost ještě neplatí). Sejmutá karta
jde do odhozu jako každé sejmutí. Animace: existující
sejmutí, pak flip lokomotivy na pásu.

### Trvalé vagony (V1)

- **Plošinový vůz** – „na kohokoli": `placeOn` při braní. `computeDistance`: držitel vidí
  všechny o +1 (jako by měli Mustang, ale počítá se k držiteli). Sčítá se s Mustangem
  i Skrýší.
- **Vyhlídkový vůz** – držitel −1 ke všem (Hledí), ostatní k němu +1 (Mustang). Sčítá se
  s vlastním Hledím/Mustangem (jsou to jiná jména).
- **Vězeňský vagon** – Indiáni a Duel **zahrané ostatními** ho míjejí: hromadný útok ho
  přeskočí (jako Apache Kid), Duel na něj nejde vyhlásit (`cardPlayability` cíle). Šíp
  (Ozbrojení) jede cestou Indiánů, ale je to jiná karta, takže ho nemíjí.
- **Soukromý vagon** – s prázdnou rukou ho **karta BANG!** nesmí vzít za cíl
  (`computeCanHit` + `isBangCardPlay`). Kulomet, Revolver s nožem, Evanovo odklonění,
  Ironhorse ani Vlaková loupež ne (pravidla). Odklonění Evanem na hráče s prázdnou rukou
  a Soukromým vagonem jde (pravidla: „nechrání před schopností Evana Babbita").
- **Jídelní vůz** – na začátku tahu sejmi: ♥ → +1 život (`canHeal`). Krok
  v `handleStartOfTurnChecks` **po** Dynamitu a Vězení, v pořadí Dynamit, Vězení, Jídelní
  vůz. Sejme se i tehdy, když Vězení tah vezme: „na začátku svého tahu" proběhnou všechna
  sejmutí.

### Vagony „odhoď" (V3)

- **Zavazadlový vůz** – ve svém tahu jako Panika (**se vzdáleností 1**: „považuje se za
  použití karty Panika!"), Cat Balou, nebo BANG! **mimo limit** (cíl v dostřelu). Mimo tah jako Vedle!, v Duelu a proti Indiánům
  jako BANG!. Je to použití karty, takže Slab, Belle Star a podobně se ptají jako u pravé
  karty. **Není to ale karta BANG!** pro Soukromý vagon (R13).
- **Dobytčák** – `GTR_CATTLE`: 3 vrchní karty odhozu (méně, když jich tolik není),
  1 do ruky. Pod Opuštěným dolem beze změny.
- **Cirkusácký vagon** – `GTR_CIRCUS`: ostatní po směru od souseda vlevo odhodí kartu ve
  hře podle **vlastní volby**. Kdo nemá kartu ve hře, přeskočí se. Sgt. Blaze smí jednoho
  vyjmout. Odškodnění se nespouští (odhazuje majitel sám), Henry Block taky ne.
- **Vagon s uhlím** – jednotné líznutí 1 a odhoď vagon ve hře **před kýmkoli** (i před sebou).
  Cíl `_enterTargetSelection` (jen vagony). Odškodnění a Henry Block ano.
- **Expresní vůz** – tah hned končí (bez fáze 3), odhodí se celá ruka, **pak další tah**
  téhož hráče. `_extraTurn` + nový příznak `_gtrExpressUsed` (druhý Expresní vůz na
  tahu navíc nic nedá). Na tahu navíc se vlak neposouvá (R3), událost se neodkrývá
  (stávající pravidlo). Pokladna/Jimmy Texas na konci přerušeného tahu: tah skončil, takže
  si líznou (R20).
- **Salonní vůz** – 2 vagony z balíčku (ne z vlaku), `GTR_LOUNGE`: jeden před sebe, druhý
  před jiného hráče. Nepočítá se do limitu. Šerif s Vagonem duchů ho musí dát jinému. Kam
  který vagon přijde, určuje Salonní vůz: „na kohokoli" Plošinového vozu se tu neuplatní.
- **Poštovní vůz** – líznutí 3, `GTR_MAIL`: 1 z nich dej hráči podle volby.
- **Osobní vůz** – vezmi 1 kartu (z ruky naslepo, nebo ze stolu) jinému hráči **bez
  ohledu na vzdálenost**. **Rozhodl uživatel (2026-12-22): „od libovolného hráče" i od
  sebe** – český art říká „od **libovolného** hráče" (anglický „any **other** player"),
  platí český: hráč si smí vzít i vlastní kartu ve hře (ze svého stolu), cíl tedy smí
  být i on sám. Cesta Paniky (`_enterTargetSelection`, `panic_sequence`
  se `stolenIndex`). Vagon ze stolu jde do hry (`_gtrTake`).

### Vagony jako reakce (V3)

- **Služební vůz** – kdykoli smí odhodit **jinou** svou modrou kartu nebo vagon jako
  Vedle!. Bez omezení počtu (německý tisk má chybu, podklad §12). V obraně se nabídne
  vedle Vedle! (`gtrReactOptions`), pak výběr karty.
- **Spací vůz** – 1×/tah odhodit jinou modrou kartu nebo vagon jako BANG! **navíc**
  (mimo limit) ve svém tahu. Jednou za tah taky jako BANG! v Duelu / proti Indiánům.

### Vagon duchů (V4)

§2.11. Před šerifa nikdy (při braní, Salonním voze, Vulture Samovi i Výhybce).

### Hrací karty (V5)

- **Dragoon** (J♠, zbraň 2) – `_bangLimit` +1 (vzor Bandalíru: dva BANG! za tah). Laso
  a Belle Star zbraň vypínají (dostřel 1, limit základní).
- **Pokladna** (9♥, modrá) – na konci tahu líznutí 1 (po fázi 3), i ve Vězení. Hák
  `_endOfTurnDraws(p)` na obou koncích tahu (`tryEndTurn` → `nextTurn` a přeskočený tah ve
  Vězení). Duch nejdřív odhodí ruku, pak si lízne.
- **Mapa** (3♦, modrá) – `GTR_MAP` na začátku fáze lízání **po** sejmutí a **před**
  schopnostmi (Kit Carlson, Black Jack, Pedro, Jesse Jones…). Potají 2 vrchní karty, smí
  1 odhodit, druhá zůstane navrchu. Míchání uprostřed (paměť „Odkrytí víc karet musí řešit
  míchání uprostřed"). Pod Opuštěným dolem kouká na dobírací balíček (R19).
- **Odškodnění** (3♠, modrá) – jiný hráč vezme nebo odhodí **jinou** jeho kartu → líznutí 1.
  Hák ve stejných bodech jako Henry Block (`SELECTION`, `DRAW`, `GEAR`) + Osobní vůz a
  Vagon s uhlím. Ne Vlaková loupež (pravidla), El Gringo, Vulture Sam, Divoká banda (R12). Líznutí
  frontou odložených akcí (po efektu, „nejdřív doběhne efekt").
- **Výhybka** (6♥) – `{ mine, theirs }`: vyměň svou kartu ve hře za cizí kartu ve hře
  (bez vzdálenosti, ne vlak). Zbraň za zbraň OK. Získaná zbraň odhodí vlastní starou.
  Stejné jméno (2 Barely) nejde. Šerif nezíská Vagon duchů ani Vězení. Ztráta Vagonu
  duchů s nulou životů = vyřazení (`_vosGhostSettle`). Hnědá karta na jediný cíl → okno
  úniku a Ms. Abigail (`opts.card`). Henry Block: bere jeho kartu → střílí.
- **Vlaková loupež** (4♦, J♣) – počítá se do limitu BANG!. Cíl **kdokoli**.
  `GTR_ROBBERY`: cíl karta po kartě (všechny karty ve hře včetně zbraně a vagonů) volí
  ODHODIT / BANG!. Každý BANG! zvlášť a normálně (Vedle!, Barel, Pivo). Útočník je hráč,
  který kartu zahrál (odměna, El Gringo, valoun). Cíl bez karet ve hře → nic. **Není to
  karta BANG!** (Soukromý vagon, Slab, Zúčtování, R13). Odškodnění ne.
- **Kaktus** (7♥) – Vedle! + sejmi: ♥/♦ → +1 život. Je to obrana jako Vedle!, ale **ne karta
  Vedle!** pro stanici. Proti Slabovi se počítá jako jedno Vedle!.
- **K zemi!** (Q♣) – Vedle! + vezmi si kartu, proti které jsi ho použil, z odhozu do ruky.
  Jen když byla zahraná skutečná karta: proti Ironhorse, Fistful of Cards ani výstřelu
  Henryho Blocka ne, proti BANG! odkloněnému Evanem ano (karta zahraná byla). Proti
  Revolveru s nožem jen tehdy, když se Revolver nevrátí majiteli (nejdřív se sejme za
  Revolver). Proti Kulometu vezme Kulomet první, kdo K zemi! zahraje.
- **Nejhledanější** (K♠) – každý ve hře od hráče na tahu po směru sejme: ♠ → −1 život
  (nikdo ho nezpůsobil, R7). Sgt. Blaze vyjme jednoho. Duch se přeskočí. Výhra se
  vyhodnotí po posledním (R5).
- **Revolver s nožem** (5♦) – počítá se do limitu, cíl v dostřelu, obrana jako proti
  BANG!. Po vyhodnocení sejmi: J/Q/K/A → zpátky do ruky. **Není to karta BANG!** (pravidla
  u Soukromého vagonu) a nejde použít v Duelu ani proti Indiánům.
- **Pytel peněz** (Q♣) – jen ve svém tahu, když je navrchu odhozu hnědá karta. Zkopíruje
  její efekt cestou Lee Van Kliffa (tabulka `GTR_KINDS` + existující kopírovací cesta).
  Kopie BANG! se počítá do limitu jako BANG!. Pytel peněz navrchu (sám sebe) kopírovat
  nejde.
- **Plnou parou vpřed** (2♠) – `_gtrAdvance(N − pos)` a konečná s `times` 0/2 podle volby.
  Šance vzít vagon na konečné platí normálně.
- **Příští stanice** (2♦, K♣) – nejdřív líznutí 1, pak `_gtrAdvance(1)` (karta se líže
  před konečnou).
- **Vodojem** (8♥) – `gtr_take` s `mode: 'water'`.

---

## 5. Postavy po jedné

- **Benny Brawler** (4) – `gtrTakeLimitOk` bez limitu, platí každý vagon. Posun zdarma
  1×/tah. Okno „Vlak" po vzetí zůstane otevřené.
- **Evan Babbit** (4) – cílem **karty BANG!** (`isBangCardPlay`, takže Revolver s nožem,
  Vlaková loupež ani Kulomet ne): v obraně „ODKLONIT" = odhoď z ruky kartu **stejné barvy**
  jako ta karta BANG! (`_effSuit` obou), vyber hráče ve **vzdálenosti 1 od sebe**, ne
  střelce. Výstřel se přesměruje (`pendingResponse.targetIdx`), střelcem zůstává původní
  hráč (odměna, El Gringo). Nový cíl se brání normálně (i on může být Evan, třeba po Vera
  Custer). Soukromý vagon nového cíle nechrání (pravidla). Při dvou hráčích nemá koho
  zvolit. Kazatel (HN) schopnost nevypíná. Kocovina ano.
- **Jimmy Texas** (4) – `_endOfTurnDraws` (jako Pokladna, obojí se sčítá), i ve Vězení.
- **Manuelita** (4) – krok b konečné: líznutí 2 před efektem. Pokaždé, i dvakrát v tahu.
- **Sancho** (3) – 1×/tah `gtr_take` `mode: 'sancho'`: libovolný vagon zdarma, posun smí,
  do limitu se počítá. Bez dalšího braní v tom tahu (kromě Vodojemu).
- **Sgt. Blaze** (5) – hromadné efekty, které hraje / spouští on: Kulomet, Indiáni, Šíp
  (Ozbrojení), Nejhledanější, Cirkusácký vagon, Saloon, Rvačka (Dodge City), Hokynářství,
  Divoká banda / Tornádo / Poker (Údolí stínů), konečná ve svém tahu (Ironhorse i Leland).
  Volba `exempt` jde se zahráním. Na konečné fáze `GTR_BLAZE`. Jeden vstup
  `_blazeExempt(list)` v každém hromadném vstupu. Strukturální test vyjmenuje vstupy
  hromadných efektů a ověří, že se ho ptají.
- **Shade O'Connor** (4) – posun mimo jeho tah a karta v ruce → `GTR_SHADE`
  (odhoď 1 → lízni 1, nebo nech být). Na konečné před efektem (krok c). Pauza jen tehdy,
  když reagovat jde (vzor R4 Údolí stínů).
- **Zippy Roy** (5) – tlačítko „POSUNOUT VLAK" 1×/tah (`gtr_zippy`) → `_gtrAdvance(1)`.
  Vagon tím nezíská. Konečná se vyhodnotí hned (s šancí vzít vagon).

---

## 6. Bot

- **Ceník vagonů** (`gtrCarValue(state, idx, car)` v core/botPolicy.js): trvalé podle
  situace (Vyhlídkový vůz vysoko, Soukromý vagon jen s malou rukou, Vězeňský vagon podle
  počtu nepřátel s Indiány v historii, Jídelní vůz podle chybějících životů, Vagon duchů
  vysoko pro sebe, pokud není šerif, jinak pro spojence s nejmíň životy). Plošinový vůz
  na nejnebezpečnějšího nepřítele. „Odhoď" vagony podle hodnoty efektu v tu chvíli.
- **Platba:** nejlevnější karta, která cenu splní (`cardKeepValue`). Tombrock jen s
  ≥ 3 životy a když vagon za to stojí. Nikdy ne poslední Vedle! v ohrožení.
- **Posun zdarma:** když po posunu leží v dvojici lepší vagon, který jde zaplatit. Když
  posun vyvolá konečnou, zváží Ironhorse (kolik nepřátel/spojenců na 1 životě) a Leland.
- **Zippy Roy / Příští stanice / Plnou parou:** přiblížit konečnou, když efekt lokomotivy
  pomůže víc nepřátelům než spojencům. Plnou parou zdvojí / zruší podle téhož.
- **Šance na konečné, Shade, Mapa, Dobytčák, Poštovní, Salonní, Cirkusácký, Vlaková loupež
  jako cíl** (odhodit levné karty, BANG! brát jen s Vedle!/Barelem a ≥ 2 životy), Evan
  (odklonit na nepřítele, když má kartu barvy navíc), Sgt. Blaze (vyjmout spojence /
  sebe), Výhybka (vyměnit svou nejhorší za nepřítelovu nejlepší, Vězení na nepřítele).
- **Dedukce rolí** (`core/beliefs.js`): nové položky ledgeru (§2.16).
- **Zrcadlo každé fáze** v `decideBotAction`, strukturální testy to vynutí.

---

## 7. Testy

| Soubor | Co |
|---|---|
| `test/gtr.setup.test.js` | data (16+16+13+1, id, `effect` unikátní, česká jména stanic podle ceny), setup řady a vlaku, sejmutí strany lokomotivy, `Deck.discard` přesměruje vagon, redakce |
| `test/gtr.train.test.js` | posun na začátku šerifova tahu (i první tah, ne na tahu navíc, šerif vyřazen, hra pro 3), pořadí v krokovači vůči High Noonu/Fistfulu, dvojice stanice–vagon, braní (limit, posun zdarma, atomicita, Vodojem, Sancho, Benny), platba (každá cena, Calamity ano, Kaktus/Elena ne, `_effSuit`, Tombrock), doplňování, prázdný balíček vagonů |
| `test/gtr.eotl.test.js` | konečná: Manuelita, Shade, šance vzít vagon, Sgt. Blaze, Ironhorse (včetně hráče na tahu, Duch se přeskočí, žádná odměna), Leland (návrat do startu tahu i do PLAY), Plnou parou ×0/×2, odložená výhra a „nikdo živý → Bandité", smrt hráče na tahu uprostřed, restart (13 stanic, otočení lokomotivy) |
| `test/gtr.cars.test.js` | každý vagon zvlášť; „nikdy do ruky" (Panika, Pat Brennan, Osobní vůz, Vulture Sam); Laso/Belle Star; Vagon duchů (= Duch, rozdíly §2.11) |
| `test/gtr.cards.test.js` | každá hrací karta; „nejdřív doběhne efekt" (Suzy platí stanici poslední kartou → 1 líznutí po vzetí; Odškodnění po krádeži) |
| `test/gtr.chars.test.js` | 8 postav |
| `test/gtr.load.test.js` | zátěž: hra jen botů 3–8 hráčů, samo i se vším, invariant „vagon nikdy v ruce ani v odhozu" po každé akci, vlak vždy ≤ 3 vagony a `pos ≤ N` mimo rozjetou konečnou; vlastní soubor kvůli paralelnímu běhu (vzor `test/vos.load.test.js`) |
| `test/positions.test.js` | `trainStrip`, `trainWidget`, `trainOverlay` (§2.13 B) |
| `test/tableBand.test.js` | režim A (§2.13 A): `tableBand` pro 3–8 hráčů × {nic, obchod, vlak, vlak + obchod} × pět variant jeviště × oba profily (desktop i mobil). Invarianty: pás minul posunutou horní skupinu, dolní soupeře, řadu balíčků (i High Noon + Fistful + Divoký západ vedle sebe), zásobu žetonů, řadu Pokeru a hokynářství; s `D = 0` je rozložení **identické** s dnešním (porovnání všech pozic); posunuli se právě soupeři s kotvou nad 400; `computeStage` nejdřív spotřebuje volné `dy`; nic nevyčuhuje z jeviště |
| `test/server.*.test.js` | guard, akce, redakce, počet eventů |

Hru stavět ručně (`mkGame`/`mkCard`). Pro deterministický vlak nastavit `gtrStations`,
`gtrTrain` a `deck.railcars` přímo. Setup a výběr postav ověřit smoke skriptem (CLAUDE.md).

---

## 8. Pořadí prací

| Fáze | Obsah | Hratelné |
|---|---|---|
| **S0 celý stůl: mechanismus** (nezávislé na vlaku, jde udělat hned) | nastavení `bangTableMode` (menu Nastavení + ☰; na mobilu s poznámkou o drobných kartách), `tableBand`, `computeStage(…, extraTop)`, `_tableShift` v positions.js, `eventStack: 'horizontal'` v režimu A, audit pevných `y < 400`, přepočet při změně klíče `(režim, hráči, rozšíření)`, `test/tableBand.test.js` | ve hře beze změny (pás je prázdný, `D = 0`) |
| **S1 celý stůl: obchod Zlaté horečky** | 3 nabídky + rub v pásu, `gearBuyClick` sdílený s oknem, animace nákupu z políčka nabídky, tlačítko „💰 OBCHOD" v režimu B; **prosba o ověření v prohlížeči** (oddálení, posun horních soupeřů, intro) | Zlatá horečka hratelná v obou režimech |
| **V0 kostra** | data, `CardType`, postavy jako jmenovky, zapnutí (`debug: true` v `MENU_EXPANSIONS_SOON`), mixin + zrcadlo, stav vlaku, setup, `Deck` (balíček vagonů, přesměrování odhozu), posun na začátku šerifova tahu, konečná **jen s restartem** (bez efektu), režim A: řada stanic a řada vlaku v pásu; režim B: pás z ořezů + tabulka (obojí statické, bez animací), loader se štítky, redakce | debug: vlak jezdí |
| **V1 braní** | `gtr_take`, platba, posun zdarma, limit, doplňování, „nikdy do ruky", trvalé vagony, platební lišta (režim A) a okno „Vlak" (režim B) nad jednou komponentou, animace `gtr_advance`/`gtr_take`/`gtr_to_rail_deck`, bot bere vagony, kronika | debug: vagony se berou |
| **V2 konečná** | Ironhorse, Leland (trychtýř `_storeDone`), šance na konečné, odložená výhra, `gtr_eotl_arrive`/`gtr_restart`, Příští stanice, Plnou parou vpřed, Vodojem; **přesun do `MENU_EXPANSIONS`** („rozpracované – vlak, bez většiny karet a postav") | běžná hra |
| **V3 vagony** | „odhoď" vagony, reakce (Služební, Spací, Zavazadlový), nové fáze, bot | |
| **V4 Vagon duchů** | sjednocení s Duchem z Údolí stínů | |
| **V5 hrací karty** | 11 zbývajících druhů, `GTR_KINDS` (Doroty/LVK/Pytel peněz) | |
| **V6 postavy** | 8 postav (portréty od uživatele) | |
| **V7 spolupráce** | tabulka §2.17 jako testy, zátěž se vším, mobil, ladění bota | |
| **V8 dokončení** ✔ | nápověda v menu bez „rozpracované", `docs/pravidla/vlakova-loupez.md`, řádek do tabulky v CLAUDE.md, mapa-souboru, úklid plánu | hotovo |

Každá fáze: `node --check`, `npm test`, boot serveru, HTTP 200 na změněné soubory, commit
a push, a po renderu prosba o ověření v prohlížeči.

**Co se ve V0 odchýlilo od tabulky:**

- **Režim A (celý stůl) ve V0 není** – stojí na mechanismu S0 (`tableBand`, posun horních
  soupeřů), který ještě neexistuje. Kreslí se jen režim B: pás z ořezů na desktopu
  a jízdní řád na mobilu (`drawGtrTrain`, view/train.js; geometrie `trainStrip`,
  invariant v test/positions.test.js). Klik na pás ani okno „Vlak" zatím nejsou (V1).
- **Doplňování při odhozu vagonu** (`railcarToBottom` → `_gtrRefill`) čeká na V1: ve V0
  vagon vlak neopouští jinak než restartem. `Deck.discard` vagon už přesměrovává.
- **Kronika** zapisuje pohyb vlaku už teď (typ `gtr` → druh `event`, karta „Vlak"):
  test kroniky chce rozhodnutí pro každý typ události. Plánované `train`/`railcar` (§2.16)
  ho ve V1 nahradí.
- Sejmutí strany lokomotivy je v přípravě hry (`_setupTrain`), takže odhoz má od začátku
  jednu kartu. Animace sejmutí a otočení lokomotivy přijde s animacemi (V1/V2).

**Co se ve V1 odchýlilo od tabulky:**

- **Režim A (celý stůl) je hotový pro vlak** (uživatel ho chtěl na PC rovnou, bez
  proklikávání): `tableBand` / `withTableBand` v core/layout.js, `computeStage(…, extraTop)`,
  posun kotev v `getOpponentAnchors` (positions.js), `applyStage` v game.js (přepočet,
  když se změní klíč `_tableKey` = režim, hráči, stanice), pás `_drawGtrBand` a platební
  lišta `renderGtrPayBar` (view/train.js, tatáž komponenta `_gtrPayPanel` jako okno),
  přepínač v ☰ → Nastavení (view/gameMenu.js) a čip v hlavním menu. Invarianty
  v `test/tableBand.test.js`. Bannery fáze nahoře se posouvají s horní skupinou
  (`_shiftTopBanners`, view/board.js); celoplošné závoje se kreslí do `stageCX/stageCY`.
  **Obchod Zlaté horečky v pásu (S1) ještě není** – obchod zůstává oknem. Na mobilu byl
  režim A vypnutý (`tableBandSupported` jen pro okruh) – zapnutý ve V7c.
  Odchylky od návrhu: pás je u 3 a 5–8 hráčů přes celou šířku, u 4 hráčů jen mezi bočními
  soupeři (x 400–1520); balíčky událostí vlevo jsou o 10 px přisunuté (na 4:3 se čtyřmi
  hráči by Divoký západ ležel na levém soupeři). Oddálení na 16:9: 0,86 (3–4 hráči),
  0,84 (5, 8), 0,83 (6–7).

- **Platební lišta (režim A) není** – režim A pořád čeká na S0. Braní jde jen přes okno
  „Vlak" (`renderGtrTrainOverlay`, view/train.js, hloubka `TRAIN_DEPTH` jako obchod):
  stanice a vlak celými kartami, zeleně orámované vagony jde vzít, přepínač „Posun zdarma"
  posune vlak v okně o sloupec (dvojice se přepočítají), dole výběr platby
  (`gtrPayCandidates`, Virginian City 2 karty, Tombrock poznámka o životě) a u Plošinového
  vozu / Vagonu duchů komu vagon vyložit. „VZÍT VAGON" posílá jednu atomickou akci
  `gtr_take { carIdx, advance, pay, placeOn }`; okno se zavře, jakmile fáze opustí PLAY.
- **Kronika drží typ `gtr`** (ne plánované `train`/`railcar`): `act: 'take'` → druh `play`
  (hráč, vagon, stanice, čím platil, „posun zdarma"); pohyb vlaku zůstává `event`.
- **Animace:** `gtr_advance` (dočasné sprity vlaku sjedou o sloupce; jízdu na konečnou
  vystřídá restart, ta se nepřehrává – V2) a `gtr_take` (zvednutí ořezu, let na stůl,
  dosunutí a vyjetí nového vagonu, bez flipu). Samostatné `gtr_to_rail_deck` není:
  `board_to_discard` / druhá noha `catbalou_sequence` u vagonu míří místo odhozu na rub
  balíčku vagonů (`gtrRailDeckPos`). Časování v core/trainAnim.js, boty drží
  `room._vosBlockUntil` (společný zámek, ne vlastní `_gtrBlockUntil`).
- **Vagon z Paniky, Pata Brennana a Vulture Sama** jde pravidlově na stůl (`_gtrTake`),
  ale animace pořád letí do ruky (`panic_sequence` bez `toBoard`) – dorovná se s Osobním
  vozem ve V3.
- **Vagon duchů pro šerifa** (sebraný Panikou / Vulture Samem) jde zatím pod balíček
  vagonů; předání jinému hráči (`GTR_GHOST_GIVE`) přijde s Vagonem duchů ve V4.
- **Soukromý vůz** se hlídá jen v `playBang` (karta BANG! z ruky, ne `bangEffect`);
  Odstřelovač, Doc Holyday a zelené karty ho neruší – srovná se ve V5 s hracími kartami.
- **Jídelní vůz** sejme přes `pendingCheckDraw.reason = 'GTR_DINING'` na začátku tahu
  (`_gtrDiningGate` před líznutím a před přeskočením tahu Vězením), vzor Vendety.
- **Hlídač „vagon nikdy do ruky"** je `_gtrNormalize` v `beforeBroadcast` (zaloguje chybu
  a vagon vyloží); doplňování vlaku je synchronní přes háček `Deck._onRailcar`.

**Co se ve V2 odchýlilo od tabulky:**

- **Krokovač konečné** je `pendingGtrEotl = { step, times, done, ret, playerIdx, cause,
  chance }` (logic/trainRobbery.js: `_gtrStartEotl` → `_gtrRunEotl`, kroky `chance` →
  `effect` × times → `restart` → návrat `_gtrEotlReturn(ret)`). Kroky Manuelita, Shade
  O'Connor a Sgt. Blaze (b, c, e) přijdou s postavami ve V6. Po frontě pokračuje druh
  `GTR_EOTL` (`_gtrResumeEotl`, rank 6 v `AFTER_QUEUE`).
- **Šance vzít vagon** je fáze `GTR_EOTL_TAKE` (registr v core/trainRobbery.js, nouzová
  akce `gtr_eotl_pass`); nabídne se jen, když je čím platit a limit tahu to dovolí
  (`gtrEotlChanceOk`), a ne po posunu zdarma uvnitř braní (`chance: cause !== 'free'`);
  po Příští stanici, Plnou parou i šerifově posunu se nabízí. Braní na konečné se počítá do
  limitu tahu. Okno „Vlak" se hráči samo otevře, zavírací tlačítko je „✕ Nebrat vagon".
- **Ironhorse nejde přes `_advanceMassAttack`**, ale cestou zásahů Fistful of Cards:
  `_beginBangResolution(null, cíl, false, 'Ironhorse')` a po obraně `_afterFistfulHit`
  → `_gtrAfterHit` → další cíl z `_gtrIronhorse.queue`. Duch (Údolí stínů) a hráči mimo
  hru se přeskočí. Vyřazení Ironhorsem **nemá zabijáka** (`handleDamage` předá
  `handlePlayerDeath(…, null)`, když běží `_gtrIronhorse` a útočník není) – jinak by se
  odměna za banditu připsala hráči na tahu.
- **Leland** jde přes nový trychtýř `_storeDone()` v `pickFromStore` (`_storeOnDone =
  'GTR_EOTL'`); bot se Lelandu na konečné nevyhýbá aktivně, jen u Plnou parou volí „vůbec",
  když by Ironhorse škodil spoluhráčům víc než soupeřům.
- **Odložená výhra (R5):** `checkWinCondition` vrací hned, dokud je `_gtrDeferWin`;
  `evaluateWinner` umí „nikdo ve hře → Bandité vyhráli!".
- **Animace `gtr_eotl_arrive` samostatně není** – posun na konečnou je obyčejné
  `gtr_advance` do sloupce N (dřív se nepřehrával). `gtr_restart`: starý vlak odjede,
  v režimu A se stanice postupně otočí, nová lokomotiva přijede zleva a vagony vyjedou
  z balíčku vagonů. Časy `restart*` v core/trainAnim.js. Otočení stanic v režimu B
  (pás z ořezů, jízdní řád) se nehraje – překreslí se.
- **Plnou parou vpřed:** volba „efekt 2× / VŮBEC" je přepínač ve slotu schopnosti
  (view/board.js, `selectedState.gtrSteam`), karta se hraje klikem na odhoz s
  `play_card { fullSteam }`. **Příští stanice** líže jednotnou cestou (fáze DRAW,
  `drawPhaseState.gtrNextStop`) a posun proběhne v `_finishDraw`. **Vodojem** otevře okno
  „Vlak" v režimu `water` (všechny vagony včetně čekajících, bez platby a posunu, mimo
  limit) a posílá `play_card { index, gtrCar, placeOn }`.

**Co se ve V3 odchýlilo od tabulky:**

- **Vagony se používají cestou zelených karet Dodge City**, ne vlastní akcí `gtr_use`:
  klik na vagon → `activate_green_card` → `activateGreenCard` → `gtrUseCar` (je-li
  `card.railcar`). Doplňky jdou v `target`: `gtr` (režim Zavazadlového vozu
  `bang`/`panic`/`catbalou`), `gtrPay` (modrá karta, kterou Spací vůz odhodí). Co je
  platné, říká jediný predikát `gtrUseOk` (core/trainRobbery.js), pro server, klienta
  i bota; míření klienta vybírá `gtrUseKind`, server `gtrGreenActivate` (animace).
  Použitý vagon jde pod balíček vagonů (`deck.discard`), Spací vůz zůstává (je trvalý).
- **Obrana** jde akcí `respond_to_card { boardCardId: platba, gtrVia: vagon }`:
  `gtrReactOptions` vrací dvojice „čím platím / čí efekt", Zavazadlový vůz platí sám
  sebou, Služební a Spací vůz jinou modrou kartou nebo zbraní (místo zbraně pak Colt).
  Spací vůz 1× za tah (`_gtrSleeperTurn`). Na stole svítí přímo karty, kterými jde platit.
- **BANG! z vagonu** (Zavazadlový, Spací) jde `_beginBangResolution` mimo limit BANG!.
  Panika / Cat Balou ze Zavazadlového a Osobního vozu jdou bránou úniku
  `_enterTargetSelection` (únik jen u Zavazadlového – Osobní vůz není hnědá karta).
- **Cirkusácký vagon** znovu používá výběr karty na vlastním stole jako Daltonové
  (`SELECTING_TARGET_CARD`, `isGtrCircus`, `_gtrCircus = { byIdx, queue }`), hráči
  odhazují po řadě. **Vagon s uhlím** = líznutí (`UHYB_DRAW`) + výběr s `gtrRailOnly`.
- **Expresní vůz** odhodí celou ruku a ukončí tah; další tah stejného hráče zařídí brána
  v `nextTurn` za Zvonem (`_gtrExpressCheck` → `_vendettaExtraTurn`, `_extraTurn` =
  vlak se neposouvá, R3). Sedadlo `_gtrExpressIdx` je v `SEAT_KEYS`.
- **Poštovní vůz** líže jednotnou cestou (fáze DRAW, `drawPhaseState.gtrMail`) a v
  `_finishDraw` přejde do `GTR_MAIL`; líznuté karty jsou v redakci jen pro majitele
  a animace `gtr_mail` jde soukromě (`emitAnimPrivate` dárci a obdarovanému).
- **Nové fáze** `GTR_CATTLE`, `GTR_MAIL`, `GTR_LOUNGE` (registr v core/trainRobbery.js,
  akce `gtr_cattle`/`gtr_mail`/`gtr_lounge` v `TURN_ACTIONS`), jedno okno
  `renderGtrPickOverlay` (view/train.js). Salonní vůz s jediným vagonem k ponechání
  rozhodne sám.
- **Animace:** ukradený vagon (Panika, Osobní vůz) letí na stůl zloděje (`panic_sequence`
  s `toBoard`), použitý vagon na rub balíčku vagonů; nové `gtr_deal` (Salonní vůz)
  a `gtr_mail` (let Ragtimu), `discard_to_hand` pro Dobytčák.
- **Kronika:** `gtr` s `act` `use`/`react`/`cattle`/`express`/`lounge`/`mail` → druh `play`.

**Co se ve V4 odchýlilo od tabulky:**

- **Záchrana** je `_gtrGhostCarSave` v `handlePlayerDeath` hned za Teren Killem (ten má
  přednost – nechá hráče na 1 životě): hráč zůstane s nulou a `_vosWasGhost`, žádná
  odměna, Vulture Sam ani odhalení role. Volající se ptají `isVosGhost`: `handleDamage`
  pak pokračuje jako u přežitého zásahu (Bart Cassidy, El Gringo), klikaný zásah
  (dynamit, Bomba…) zahodí zbylé zásahy a jde cestou přežití, Pravé poledne se ptá
  `isInPlay` místo `health <= 0`. Pod Lasem a v tahu Belle Star vagon nezachrání.
- **Vyložení vagonu** jde jedinou cestou `_gtrPlaceCar` (braní, Salonní vůz, krádež,
  předání); Vagon duchů před vyřazeného ho vrací do hry. Kdo smí co dostat, říká
  `gtrCarSeatOk` (core/trainRobbery.js) – ptá se `gtrPlaceTargets`, Salonní vůz i klient.
- **Šerif a Vagon duchů:** `_gtrTake` dá vagon do fronty odložených akcí
  (`GTR_GHOST_GIVE` s kartou), fáze `GTR_GHOST_GIVE` (`queueOwned`, `pendingGtrGhost`,
  akce `gtr_ghost_give { toIdx }`) se zeptá komu; jediný příjemce = bez otázky. Animace
  `gtr_deal` s `fromIdx` (let lícem ze šerifova stolu). Okno je `renderGtrPickOverlay`.
- **Duch Města duchů**, který si Vagon duchů vyložil ve svém tahu, zůstává po tahu ve hře
  natrvalo (`_teardownGhost`).
- Bot si Vagon duchů vykládá sám, šerif ho dává spojenci s nejmíň životy (`gtrGhostTarget`).
  Zátěž `test/gtr.load.test.js` má běh s Vagonem duchů ve hře od začátku; testy
  pravidel jsou v `test/gtr.ghost.test.js`.
- **Ruby** balíčku vagonů a stanic (`carriage_back`, `station_back`) jsou dodané:
  `GTR_CAR_BACK` / `GTR_ST_BACK` (view/train.js) kreslí balíček vagonů v pásu, start letu
  Salonního vozu a otočení stanic při restartu (stará → rub → nová).

**Co se ve V5 odchýlilo od tabulky (průběžně):**

- **Dragoon** zvedá limit přes `gtrDragoonExtra` (core/trainRobbery.js) v `bangLimitFor`
  i `_bangBase` v `playBang` – vzor Bandalíru bez platby; Laso ho vypíná.
- **Pokladna** líže na konci tahu branou `_gtrEndDraws` v `nextTurn` (za Zuzanou, před
  Vendetou), takže i po přeskočeném tahu ve Vězení a po Expresním voze (R20). Líznutí jde
  frontou jako `UHYB_DRAW` s `label: 'Pokladna'` (štítek fáze ho čte) a tah posune
  pokračování `NEXT_TURN`. Jimmy Texas (V6) přičte do `gtrEndDrawCount`.
- **Kaktus a K zemi!** se počítají za Vedle! v `playsAsMissed` (kartami Vedle! nejsou –
  stanice, Calamity Janet). Kaktus sejme frontou (`GTR_CACTUS` → `CHECK_DRAW`, štítky
  v `AD_CHECK_LABEL` / `adCheckVerdict` / kronice / `core/pending.js`). K zemi! bere kartu
  **synchronně na konci výstřelu** (`_gtrShotEnd` z trychtýře `_adShotEnd`), ne frontou:
  položka fronty, která nic nerozeběhne, rozbila pokračování po frontě (zasekla se
  konečná). ID zahrané karty nese kontext výstřelu `vos.gtrCardId` (playBang), u Kulometu
  `_massAttackCardId`.
- **Revolver s nožem** se míří jako BANG! (`SHOOT`, `play_bang`), ale `playBang` ho předá
  vlastní cestě `_gtrPlayKnife` – resolution jako bang-efekt (Slab, Soukromý vagon,
  Kazatel ne), limit čerpá. Sejmutí `GTR_KNIFE` jde na konci výstřelu do fronty **před**
  ostatní (`unshift`); K zemi! obránce si sejmutí nese (`evadedIdx` – v `SEAT_KEYS`).
  Neplatná sejmutí vyhazuje `_pruneSuzyQueue` (`_gtrCheckValid`).
- **Nejhledanější** (`_gtrPlayWanted`, efekt `GTR_MOST_WANTED`) se odhodí hned a sejmutí
  jedou po stole od hráče na tahu (`_gtrWanted.queue`, `CHECK_DRAW` s `reason
  'GTR_WANTED'`). Přeskočí se, kdo život ztratit nemůže (Duch z Údolí stínů, duch Města
  duchů, stín). ♠ = klikaný zásah bez útočníka (`pendingDynamiteDamage`, `resume
  'GTR_WANTED'`) – Obětavý skok i Bart Cassidy fungují, odměna ani pokuta ne (R7). Výhra
  se vyhodnotí až po posledním (`_gtrDeferWin`, R5); padl-li hráč na tahu, posune se tah
  až po konci efektu. Pokračování po frontě: `AFTER_QUEUE.GTR_WANTED`.
- **Vlaková loupež** jde přes `play_special` (akce `'Vlaková loupež'`, cíl kdokoli jiný ve
  hře – `gtrRobberyTargetOk`), `playSpecialCard` ji hned předá `_gtrPlayRobbery`. Čerpá
  limit, kartou BANG! není. Brána úniku (`resume.kind 'GTR_ROBBERY'`) i Ms. Abigail.
  Cíl rozhoduje ve fázi `GTR_ROBBERY` (`pendingGtrRobbery`, akce `gtr_robbery {cardId,
  bang}`) kartu po kartě o zbrani a stole (vagony padají pod balíček vagonů přes
  `_gtrPay`). BANG! = `_beginBangResolution` se střelcem = kdo loupež zahrál, a po jeho
  doběhnutí další karta přes `_gtrAfterHit` (`_gtrRobbery.shooting`) → `AFTER_QUEUE.GTR_ROBBERY`.
  Bot nastaví kůži jen za cennou kartu, má-li čím uhnout a aspoň 3 životy. Klient: cílení
  přes `adAimRole`, okno `renderGtrRobberyOverlay` (view/train.js).
- **Mapa** je brána `_gtrMapGate` ve `startDrawPhase` hned za Jídelním vozem a Johnem
  Painem (před Youlem Grinnerem, Verou, Peyote a schopnostmi lízání), jednou za tah
  (`_gtrMapTurn`). Vrchní 2 karty se **líznou** (`Deck.draw` – míchání uprostřed řeší sám)
  a čekají v `pendingGtrMap` (fáze `GTR_MAP`, akce `gtr_map { discardId }`); ponechané se
  vrátí `returnToTop` v původním pořadí. Karty zná jen majitel (`redactState`, i pod
  Sacagaway). Okno `renderGtrMapOverlay`.
- **Odškodnění** je jeden hák `_gtrRefund(victimIdx, byIdx, card)` → `UHYB_DRAW` s
  `label: 'Odškodnění'` ve frontě. Volá ho `resolveCardSelection` (všechno, co jde výběrem
  karty: Panika, Cat Balou, Rvačka, Ragtime, Osobní/Zavazadlový vůz, Vagon s uhlím, LVK,
  Doroty – ne Daltonové, Cirkusácký vagon a dělení mezi Vulture Samy), Pat Brennan, Jesse
  Jones a vynucený odhoz vybavení (i po výstřelu Henryho Blocka). Vlaková loupež ho
  nevolá (pravidla).
- **Výhybka** má vlastní akci `gtr_switch { cardIdx, mineId, targetIdx, theirsId }`
  (`gtrPlaySwitch`), zrcadlo `gtrSwitchOk` / `gtrSwitchPairs` (core/trainRobbery.js) –
  ptá se jím hratelnost, okno `renderGtrSwitchOverlay` i bot. Okno úniku (`resume.kind
  'GTR_SWITCH'`), pak Henry Block (`_henrySuspend` kind `GTR_SWITCH`), pak výměna
  (`_gtrSwitchDo` – znovu ověří, karty se mezitím mohly pohnout). Zbraň jde do slotu
  zbraně (stará do odhozu), vagon přes `_gtrPlaceCar`; Odškodnění cíle se spouští; odchod
  Vagonu duchů / Ducha od hráče s nulou životů dorovná `_vosGhostSettle`. **Odchylka od
  R13:** Doroty Výhybku zatím poroučet nesmí (volba dvou karet nemá v poručení kanál) –
  řeší `GTR_KINDS`.
- **`GTR_KINDS`** (core/trainRobbery.js, vzor `AD_KINDS`) říká pro každý druh hrací
  karty, co smí Doroty poručit (`gtrDorothyOk` v `dorothyCommandable`) a Lee Van Kliff
  zopakovat (`gtrRepeatOk` v `_brownRepeatSpec`). LVK opakuje Vlakovou loupež (`aim
  'robbery'`), Nejhledanějšího a Příští stanici; `_repeatBrownEffect` je spouští
  `_gtrRobberyStart` / `_gtrWantedStart` / `_gtrPlayNextStop`. Doroty poroučí Vlakovou
  loupež (`DOROTHY_AIMED`), Příští stanici, Nejhledanějšího, Revolver s nožem a modré
  karty. Strukturální test: každý druh z dat má v tabulce řádek.
- **Pytel peněz** (`_gtrPlayBag`): deskriptor kopie vrchní hnědé karty odhozu dává
  `gtrBagSpec` / `gtrCardSpec` (core/trainRobbery.js) – stejný tvar, jaký si pamatuje Lee
  Van Kliff, a test ho porovná s `_brownRepeatSpec` pro každý druh hnědé karty ze všech
  balíčků. Efekt jede `_repeatBrownEffect` (bez ceny „odhoď další kartu"). Kopie karty
  BANG!, bang-efektu a Vlakové loupeže čerpá limit (`gtrBagCountsBang`). Barva a hodnota
  jsou Pytle (Apache Kid, Ms. Abigail). Bez cíle jde `play_card`, s cílem `play_special`
  (cíl `gtrBagTargetOk` = sdílené `repeatAimOk` s LVK); klient volí akci podle deskriptoru
  (`core/selection.js`).
- **Srovnáno ve V7a:** Soukromý vůz hlídá `playBang` a Odstřelovač (`sniperTargetOk`
  v core/playability.js – server, nabídka, bot i zvýraznění cíle). Doc Holyday a zelené
  karty kartou BANG! nejsou, ty ho neruší (text karty).

**Co se ve V6 odchýlilo od tabulky (průběžně):**

- **V6a – Benny Brawler** ruší limit v `gtrTakeLimitOk` (posun zdarma hlídá dál
  `_gtrFreeAdvTurn`). **Okno „Vlak" po vzetí nezůstává otevřené** – zakrylo by let
  vagonu na stůl; Benny ho otevře znovu klikem na pás.
- **Jimmy Texas** jde stejnou branou jako Pokladna (`_gtrEndDraws`); zdroje líznutí
  vrací `gtrEndDrawSources` (štítky `Pokladna` / `Jimmy Texas`, počet `gtrEndDrawCount`).
- **Manuelita** je krok `arrive` krokovače konečné (před šancí vzít vagon): 2× `UHYB_DRAW`
  s `label: 'Manuelita'` do fronty, pokračování `GTR_EOTL`. Dvě líznutí se slévají do jedné
  fáze lízání na 2 karty – slévání (`_processSpecialQueue`) teď do `queuedDraw` bere
  `label` položky, ne jen druh.
- **Sancho** je `gtr_take { mode: 'sancho' }` (`gtrSanchoOk` / `gtrSanchoOptions`):
  libovolný vagon vlaku včetně čekajících (jako Vodojem), bez platby, posun zdarma smí,
  do limitu se počítá, 1× za tah (`_gtrSanchoTurn`); i na konečné (`gtrEotlChanceOk`).
  Klient (`_gtrSanchoMode`, view/train.js) dokud schopnost platí, nabízí místo platby
  „VZÍT ZDARMA".
- **Zippy Roy** je akce `gtr_zippy` (`gtrZippyOk`, `gtrZippy` → `_gtrAdvance(1, { cause:
  'zippy', ret: 'PLAY' })`), tlačítko ve slotu schopnosti (view/board.js). Bot posouvá,
  jen když tím vlak dojede na konečnou a Ironhorse se vyplatí (vzor Příští stanice).
- **V6b – Shade O'Connor** reaguje frontou odložených akcí (`GTR_SHADE`, fáze `GTR_SHADE`
  s `queueOwned`, `pendingGtrShade`, akce `gtr_shade { cardId | null }`): `_gtrAdvance`
  ho zařadí po každém posunu, který nekončí na konečné (`_gtrShadeQueue` – jen mimo jeho
  tah a s kartou v ruce, R4 Údolí stínů; pročištění `_gtrShadeValid`), takže reaguje, až
  doběhne efekt, který vlak posunul (braní s posunem zdarma, Zippy, Příští stanice).
  Šerifův posun na začátku tahu pokračuje po frontě (`BEGIN_TURN`). Na konečné jde
  v kroku `arrive` hned za Manuelitou. Odhoz → `UHYB_DRAW` s `label` na začátek fronty
  (jednotné líznutí). Okno `renderGtrShadeOverlay` (view/train.js).
- **V6c – Evan Babbit:** karta BANG! si v kontextu výstřelu nese sama sebe (`vos.gtrBang`,
  playBang – jen KARTA BANG!, R13), takže bang-efekty, Revolver s nožem, Vlaková loupež,
  Ironhorse ani Kulomet odklonit nejdou. Akce `gtr_evan { cardId, toIdx }` v obraně
  (RESPOND, `gtrEvanOk` / `gtrEvanCards` / `gtrEvanTargets`): jen dokud nepadlo žádné
  Vedle! (`missesPlayed`, `partialMisses`), Big Fifty ji vypíná. Odklon = odhoz karty
  + `_beginBangResolution` od téhož střelce s týmž `vos` na nový cíl (Barel a Slab se
  vyhodnotí znovu; limit se nečerpá podruhé). Odklon před Barelem nejde
  (Barel se snímá dřív, než je RESPOND). Kronika: původní výstřel `unik` s poznámkou.
  Klient: tlačítko ve slotu schopnosti → okno `renderGtrEvanOverlay` (view/train.js).
- **V6d – Sgt. Blaze:** volba jde se zahráním (`exempt` v `play_card`, `play_special`,
  `activate_green_card`, `discard_extra_choose` → `gtrBlazePick`, ověří `gtrBlazePickOk`)
  a drží ji `_gtrBlazeIdx`, dokud si ji nevezme první hromadný efekt přes jediný vstup
  `_blazeTake()` (spotřebuje ji; nespotřebovaná propadá v `nextTurn`). Ptají se ho Kulomet
  a Indiáni (`_advanceMassAttack(…, start)` → `_massAttackSkip` do konce útoku), Šíp
  (jen z víc cílů), Rvačka (`_startBrawl`), Hokynářství (`openStore`: o kartu míň,
  `_storeSkipIdx` + `_storeNextPicker`, platí i pro Lelanda), kolečko Údolí stínů
  (`_startVosRound`), Nejhledanější, Cirkusácký vagon, Ironhorse (`_gtrLocoEffect`)
  a Salon (`playCard`) – strukturální test je vyjmenuje. Sedadla jsou v `SEAT_KEYS`.
  Na konečné ve svém tahu krok `blaze` (za šancí vzít vagon, R14): fáze `GTR_BLAZE`,
  akce `gtr_blaze { exempt }`, platí pro oba průchody Plnou parou (`pendingGtrEotl.exempt`).
  Klient: přepínač „🎖 BLAZE vyjme: …" ve slotu schopnosti (`App.gtrBlazeExempt`), volbu
  k akcím přibalí obal `socket.emit` (view/train.js) – nemusí se sahat na každé místo,
  odkud se hraje. Okno konečné `renderGtrBlazeOverlay`. Bot (`gtrBotBlazeWrap`): ze
  škodlivého efektu vyjme sebe / spojence s nejmíň životy, z prospěšného nepřítele.
  Nápověda v menu (core/menuModel.js) už nelže „bez postav", „rozpracované" drželo do V8.


**Co se ve V7 odchýlilo od tabulky (průběžně):**

- **V7a – tabulka §2.17 jako testy** (`test/gtr.compat.test.js`; řádky, které už měly
  testy z fází V1–V6, se neopakují). Kód držel všude kromě Odstřelovače se Soukromým vozem
  (viz výš). Dvě opravy tabulky: **Léčka** vagony nevypíná – modifikátory se v celé hře
  počítají od jedničky dál; **okno úniku** neotevřou Osobní vůz a Vagon s uhlím (R10),
  Zavazadlový vůz „jako Panika / Cat Balou" ano (je to použití té karty, V3).
- **V7b – zátěž se vším:** soak 4000 her botů (vlak + náhodná kombinace ostatních
  rozšíření, třetina se vším, 3–8 hráčů, invarianty vlaku po každé akci) – žádné
  zaseknutí ani pád, ale dvě smyčky bota, které chytil stall guard (~1 hra z 300):
  **Revolver s nožem se zapnutým Bandalírem** (bot se rozhoduje s limitem +1, Revolver
  ale kartou BANG! není – `decideBotAction` teď drží `band` jen u karty z `adBandCards`
  a `_adBandCardOk` Revolver nebere ani pod Zúčtováním/Lematem) a **Benny Brawler platící
  vagonem za stejně cenný vagon** (platba se oceňovala `3 × boardCardValue`, braní
  `2 × gtrCarValue` – vlastní užitečný vagon teď stojí při platbě aspoň svou hodnotu ve
  vlaku). Po opravách 4000 her bez stallu. Do sady přibyl deterministický vzorek téhož
  mixu (40 her, `test/gtr.load.test.js`).
- **V7c – mobil:** režim A „celý stůl" jde zapnout i na mobilu (R23 – výchozí tam dál
  zůstává kompaktní jízdní řád). `tableBandSupported` bere i kompaktní profil; pás leží
  mezi kompaktní řadou (končí na 440) a balíčky (455) přes celou šířku, `D = 252`,
  oddálení 0,81 (jak plán odhadoval). Kotvy se neposouvají – řada se počítá od
  `stageTop()`, takže `compactMetrics` jen odečte `tableShift` od její výšky. Balíčky
  událostí si mobil nechává své (`withTableBand` je na kompaktním profilu nepřepisuje).
  Přepínač v ☰ → Nastavení má poznámku o drobných kartách a podržení prstu, čip v hlavním
  menu je vidět i na mobilu. Invarianty v `test/tableBand.test.js` (telefon 844×390, 16:9,
  4:3). Okna fází (Vlaková loupež, Mapa, Výhybka…) jsou celoplošná na jevišti 1920×1080,
  takže se na mobilu chovají stejně jako na PC.
- **V7d – ladění bota:** (1) **ledger chování** se učí i z vlakových akcí, které dosud
  míjel: Evan Babbit (přesměrování výstřelu = nepřátelství k novému cíli), Výhybka
  (Vězení/Dynamit/Chřestýš/Odměnu nebo Plošinový vůz soupeři za neškodnou kartu =
  nepřátelství, škodlivou kartu od něj převzatá = pomoc) a Sgt. Blaze (vynětí ze
  škodlivého efektu = pomoc, z prospěšného – Salon, Hokynářství, Leland – = nepřátelství;
  pravidlový záznam `_blazeTake` nese `wi`/`ti`/`good` a do ledgeru ho pouští
  `ledgerFromRuleEvent` přes `attachRuleSink`). (2) **Konečná s Ironhorse** má jednu
  odpověď `gtrIronGood` (víc nepřátel než spojenců, aspoň jeden, a sám ≥ 3 životy) pro
  Příští stanici, Plnou parou vpřed, Zippyho i **posun zdarma při braní vagonu** – ten
  z předposlední stanice dřív bot dělal bez rozmyslu a střílel tím i na sebe a spojence.
  Výhodný Ironhorse je k braní jen přídavek (braní se musí vyplatit samo, jinak by se
  vrátila smyčka Bennyho Brawlera z V7b). Testy v `test/gtr.chars.test.js`
  a `test/gtr.eotl.test.js`. Zbylé drobnosti §6 (Vězeňský vagon podle historie Indiánů,
  vlastní ocenění vagonů „odhoď") zůstávají na výchozí hodnotě – v zátěži se neprojevily.
  Soak po V7d: ~9800 her, jediná se zacyklila (8 hráčů se vším, stall guard na fázi PLAY,
  ~1 z 10 000); hra míchá přes `Math.random`, takže se zopakovat nepodařila – stall guard
  ji drží, ale příčina zůstává otevřená.

**V8 – dokončení:**

- Nápověda v menu je „16 karet, 16 vagonů a 8 postav; vlak jede po stanicích a vagony se
  kupují" – test „V8" v `test/gtr.setup.test.js` hlídá, že čísla sedí s daty a že
  `GTR_CARDS_READY` / `GTR_READY` jsou celé (vzor A7 Ozbrojení).
- Popis hotového rozšíření: [docs/pravidla/vlakova-loupez.md](pravidla/vlakova-loupez.md),
  řádek v tabulce CLAUDE.md, sekce „Rozšíření Velká vlaková loupež — hotové" s pojistkami
  a druhy `GTR_WANTED` / `GTR_ROBBERY` v tabulce pokračování po frontě. Mapa souborů
  (`logic/trainRobbery.js`, `core/trainRobbery.js`, `core/trainAnim.js`, `view/train.js`)
  popisuje stav po V8.
- **Zacyklení z V7d vyřešené**: soak se semínkem (Math.random seedovaný per hra) ho
  zopakoval – Revolver s nožem pod Zúčtováním a Právem západu (seed 2501, 3719) a mimo
  vlak smyčka duchů Města duchů s Lady Růží (seed 6072). Po opravě 12 000 her bez
  problému; podrobně docs/pravidla/vlakova-loupez.md, „Testy a zátěž".
- **S1 hotové (2026-12-25):** obchod Zlaté horečky leží v pásu „celého stolu", s vlakem
  i bez něj ([view/shop.js](../view/shop.js)). Odchylky od §2.13 A: klik nabídku jen vybere
  a koupí až tlačítko pod ní (na dotyku začíná zvětšení karty stejným stiskem), nekoupitelná
  karta se nezašeďuje (důvod řekne výběr), u 4 hráčů vedle vlaku je obchod 2×2.

---

## 9. Co plán vědomě nedělá

- **Prázdnou kartu stanice** (vlastní stanice hráčů) – plán ji nepoužívá.
- **Zmenšování jednotlivých prvků** v režimu A – oddaluje se celá scéna jedním poměrem
  (§2.13 A). Zmenšovat zvlášť soupeře, ruku nebo tlačítka by rozbilo invarianty
  rozložení a měřítka animací (`startScale`/`endScale`).
- **Kouř, záblesky, zvuk pískání** – úroveň animací zůstává jako dosud (posun, otočení,
  překlopení).
- **Mezinárodní jména stanic** – platí česká (data je nesou jako `nameEn` jen pro
  dohledání v FAQ).

---

## 10. Rozhodnutí

### Navržená (ke schválení – kde pravidla mlčí nebo se vydání liší)

| # | Otázka | Návrh | Proč |
|---|---|---|---|
| **R1** | Které vydání | **České ve znění Dynamite Boxu**: český text karet a česká pravidla (Dynamite Box opravuje Yoomu a upřesňuje Revolver s nožem a Vlakovou loupež), mezinárodní upřesnění tam, kde česká mlčí. Strana lokomotivy **sejmutím**: ♣/♠ → Ironhorse, jinak Leland | Stejná volba jako u Údolí stínů („česká mechanika ve znění Dynamite Boxu"). Projekt má „zdroj pravdy = český text na artu" (Divoký západ) a české vydání je originál (nápady na karty jsou od českých autorů). Art dodá uživatel česky |
| **R2** | Kdy v šerifově tahu se vlak posune | **Nový krok krokovače hned po odkrytí události a platnosti schopností** (před okamžitými efekty událostí, Pravým polednem, Fistfulem, Pokrevními bratry a sejmutím). Posune se tedy i tehdy, když šerif vzápětí ve Vězení tah ztratí | Žádné vydání pořadí neurčuje. „Na začátku tahu Šerifa" je stejná chvíle jako odkrytí události. Kocovina tak platí i pro Manuelitu a Shade O'Connora, kteří na posun reagují. Vlak jsou hodiny kola, takže Vězení je zastavit nemá |
| **R3** | Posun na tahu navíc (Expresní vůz, Vendeta) | **Neposouvá se** | Stejně jako High Noon na tahu navíc neodkrývá událost (`_extraTurn`). Vlak jsou hodiny kola, ne tahu |
| **R4** | Kolik stanic má nová řada po konečné | **Počet hráčů při startu** (`gtrStationCount` se nemění) | Pravidla počet znovu neříkají. Stejná délka = konečná zůstává každých N kol. S počtem živých by se konec hry zrychloval Ironhorsem |
| **R5** | „Všichni zabiti naráz → Bandité" (Ironhorse, Nejhledanější) | **Výhra se vyhodnotí až po doběhnutí celého efektu** (`_gtrDeferWin`) | Jinak by věta neměla smysl: smrt šerifa by hru ukončila dřív, než by „všichni" vypadli |
| **R6** | Doplňování vlaku | **Průběžně**: kdykoli se vagon vrátí do balíčku a vlak má méně než 3 | České, německé i italské znění se shodují. Anglický rozpor je chyba překladu (podklad §5) |
| **R7** | Kdo způsobil ztrátu života u Nejhledanějšího | **Nikdo** (jako Dynamit): bez odměny, bez pokuty šerifovi, valoun nikomu | Je to sejmutí jako u Dynamitu. U Ironhorse to pravidla říkají výslovně |
| **R8** | „Přesně ta karta" u platby | `CardType` + **Calamity Janet** smí zaměnit BANG!/Vedle!. **Elena Fuente ne** | Česká pravidla jmenují Calamity. Elena dává „efekt Vedle!", jako Jourdonnais a Barel, které příklad výslovně vylučuje |
| **R9** | Tombrock | Přes `_afterLifeLost` (Bart Cassidy si lízne), ne `handleDamage`, **ne brána Obětavého skoku** | Je to platba, ne zranění. Platbu nejde přenést na jiného hráče |
| **R10** | Soudce, okno úniku, Ms. Abigail a vagony | Vzít vagon **není vyložení karty**: Soudce ho nezakazuje a okno úniku ani Ms. Abigail se na vyložení Vagonu duchů / Plošinového vozu ani na Osobní/Vagon s uhlím nevztahují (nejsou to hnědé karty) | Pravidla mluví o „zahrání" karty z ruky |
| **R11** | Kdy jde použít „odhoď" vagon | **Hned**, i v tahu, kdy ho hráč získal. Mimo tah jen reakce | S vagony se zachází jako s modrými kartami a ty působí hned (na rozdíl od zelených) |
| **R12** | Kdy se spouští Odškodnění | **Ve stejných bodech jako Henry Block** (rozhodnutí hráče vzít/odhodit) + Osobní a Vagon s uhlím. El Gringo, Vulture Sam a Divoká banda ne | Totožné znění spouštěče jako u Henryho, pro kterého to Albi FAQ už vyložilo |
| **R13** | Je Vlaková loupež / Revolver s nožem / Zavazadlový vůz „karta BANG!"? | **Ne** (Soukromý vagon, Slab, Zúčtování, Evan). Do limitu BANG! se počítají Loupež a Revolver, Zavazadlový ne. Doroty smí poručit Výhybku, Vlakovou loupež a Příští stanici. Plnou parou a Vodojem ne (efekt závisí na stavu vlaku, který poručený neovládá) | Dynamite Box to říká výslovně: Revolver s nožem a Vlaková loupež „nejsou karta BANG!", ale sdílí limit (Willy the Kid = bez limitu). Pravidla u Soukromého vagonu Revolver s nožem vyjímají taky |
| **R14** | Pořadí na konečné | příjezd → Manuelita → Shade → **šance vzít vagon** → Sgt. Blaze → efekt → restart | Všechno je „před efektem". Takhle hráč na tahu bere vagon až s kartami, které si Manuelita a Shade mezitím vyměnili, a Blaze rozhoduje až o konečném seznamu |
| **R15** | Ironhorse a Duch / Vagon duchů s nulou | **Přeskočí se** | „Nemůže získat ani ztratit žádné životy" |
| **R16** | Plnou parou vpřed – kdy volit | **Se zahráním** | Strana lokomotivy je vidět, volba nic neskrývá a odpadne fáze |
| **R17** | Jak se jmenuje predikát Vagonu duchů | **`hasDuchCard` zůstává**, bere i Vagon duchů | Přejmenování napříč Údolím stínů nic nepřinese |
| **R18** | Kam jdou vagony vyřazeného | **Pod balíček vagonů** (`Deck.discard` to udělá sám). Vulture Sam je bere do hry | Pravidla |
| **R19** | Mapa pod Opuštěným dolem | Kouká na **dobírací balíček** | Doslovně „vrchní 2 karty z balíčku". Důl mění jen to, odkud se líže |
| **R20** | Pokladna / Jimmy Texas a Expresní vůz | Přerušený tah **je konec tahu**, líznou si | „Na konci svého tahu" |
| **R21** | Výchozí stav okna „Vlak" (režim B) | Otevírá se **jen na vyžádání** (klik, tlačítko). Na konečné (šance vzít vagon) **samo**. V režimu A se místo okna ukáže platební lišta nad pásem | Ve vlastním tahu se většinou hraje jinak. Na konečné je to jediná otázka, kterou hra klade |
| **R22** | Kde žije nastavení „Stůl" | **Osobní, v localStorage** (`bangTableMode`), ne v nastavení místnosti | Mění jen zobrazení. Každý hráč může mít jiný monitor |
| **R23** | Výchozí hodnota | **PC: celý stůl (A), mobil: kompaktní (B)**; na mobilu jde A zapnout ručně | Uživatel chce „jako ve skutečnosti". Na telefonu je oddálená scéna drobná, takže tam je A jen na přání (rozhodl uživatel) |
| **R24** | Jak se v režimu A zmenšuje | **Celá scéna jedním poměrem** (vyšší jeviště), žádné zmenšování jednotlivých prvků | Platí dál všechny invarianty rozložení, měřítka animací i zoom. Mění se jediné číslo |
| **R25** | Co se v režimu A posune | **Soupeři s kotvou nad y 400 jako celek** (na mobilu celá kompaktní řada). Balíčky událostí High Noon + Fistful se řadí vedle sebe | Rovný řez stolem nejde (měřeno, §2.13 A). Posun po místech u stolu je jedno místo v kódu |
| **R26** | Platí režim A i pro Zlatou horečku bez vlaku | **Ano**, a staví se jako první (S0–S1) | Mechanismus je stejný a jde vyzkoušet hned, bez assetů vlaku |

### Uživatel

- *(Zrušeno 2026-12-25: konečná zase míchá všechno podle pravidel.)*
  **Konečná nemíchá všechny stanice a vagony, dobírá z vrchu balíčků** (2026-12-24,
  hlášení): projeté jdou lícem nahoru pod balíček, míchá se teprve, když balíček dojde.
- **Osobní vůz: „od libovolného hráče", tedy i od sebe** (2026-12-22, pro V3): platí
  český art, hráč si smí vzít i vlastní kartu ve hře (§4).
- **Stanice se v kódu jmenují svými vlastními jmény, ne cenou** (2026-12-22): klíč
  i soubor artu je jméno stanice (`boom_town` …, §2.1), cena je pole `cost`.
- **Assety leží ve složkách, které zvolil uživatel** (§11): hrací karty
  `assets/card_art/velka_vlakova_loupez/`, vagony / lokomotiva / stanice
  `assets/velka_vlakova_loupez_cards/{carriages,trains,stations}/`, značka
  `assets/card_marks/velka_vlakova_loupez.webp`. Klíč rozšíření v kódu zůstává
  `vlakova_loupez`.

---

## 11. Assety od uživatele

Všechno **WebP** (`tools/webp.js --quality=70`). Dokud soubor chybí, kreslí se štítek
z dat (rám, jméno, text). U vagonů je to štítek **s kreslenou siluetou vagonu ve spodním
pruhu**, aby pás na stole fungoval i bez artu.

**Celé karty včetně textu** (vagony, stanice, lokomotiva nemají barvu ani hodnotu, takže
se na ně nic nepřekresluje):

| Co | Kam | Soubory |
|---|---|---|
| 16 vagonů | `assets/velka_vlakova_loupez_cards/carriages/` | `zavazadlovy_vuz`, `spaci_vuz`, `sluzebni_vuz`, `dobytcak`, `cirkusacky_vagon`, `vagon_s_uhlim`, `jidelni_vuz`, `expresni_vuz`, `vagon_duchu`, `vezensky_vagon`, `plosinovy_vuz`, `salonni_vuz`, `vyhlidkovy_vuz`, `postovni_vuz`, `osobni_vuz`, `soukromy_vagon` (jména souborů dorovnají česká jména karet) |
| lokomotiva | `assets/velka_vlakova_loupez_cards/trains/` | `ironhorse`, `leland` |
| 13 stanic | `assets/velka_vlakova_loupez_cards/stations/` | podle **jména**: `boom_town`, `callico`, `cripple_crack`, `silverado`, `deathwood`, `dodgeville`, `fort_woth`, `st_francis`, `oathman`, `santa_fe`, `tombrock`, `yooma`, `virginian_city` |
| rub vagonu | `assets/other_cards/vlakova_loupez/` | `vagon_back` |
| rub stanice | `assets/other_cards/vlakova_loupez/` | `stanice_back` |

**Hrací karty bez rohových značek** (barva a hodnota se kreslí jako u ostatních) →
`assets/card_art/velka_vlakova_loupez/`: `dragoon`, `pokladna`, `mapa`, `odskodneni`, `vyhybka`,
`vodojem`, `vlakova_loupez` (2 kusy, 1 art), `kaktus`, `k_zemi`, `nejhledanejsi`,
`revolver_s_nozem`, `pytel_penez`, `plnou_parou_vpred`, `pristi_stanice` (2 kusy, 1 art).

**Portréty postav** → `assets/characters/063.webp` … `070.webp` (Benny Brawler, Evan
Babbit, Jimmy Texas, Manuelita, Sancho, Sgt. Blaze, Shade O'Connor, Zippy Roy).

**Volitelně:** značka rozšíření `assets/card_marks/velka_vlakova_loupez.webp` (malá
lokomotiva v pravém horním rohu hracích karet).

**Stav dodávky (V3, 2026-12-22):** hotové všechny hrací karty, značka, lokomotiva (obě
strany), 8 portrétů, všech 16 vagonů (Poštovní vůz leží jako `postovni_vagon`) a všech
13 stanic. Dodaná je i prázdná stanice `stations/empty_station.webp` (cedule bez nápisu)
– zatím se nikde nepoužívá. Ve V4 přibyly ruby `other_cards/velka_vlakova_loupez/carriage_back`
a `station_back` (jména souborů zvolil uživatel). Od V6 je dodávka celá. Co by chybělo, má v `cards.vlakova_loupez.json` `art: null` a peče se jako štítek
(`buildGtrTextures`, view/train.js); po dodání souboru se jen doplní `art`. PNG se
převádí `node tools/webp.js --quality=70 --replace`.

Vlak na artu karet leží zhruba v 57–83 % výšky (Ironhorse, vagony), tomu odpovídá
`GTR_TRAIN_CROP` v core/layout.js.

**Na čem pás na stole závisí:** ořez `GTR_TRAIN_CROP` předpokládá, že vlak je ve stejném
spodním pruhu na všech kartách vagonů i lokomotivy. Na oficiálních kartách dV to platí
(vlak zhruba ve 62–88 % výšky karty). Po dodání artu se obdélník doladí na jednom místě.
