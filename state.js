const App = {
    menuScreen: 'main',
    lobbyList: [],
    gameList: [],
    blockInput: false,
    // Rozměr herního jeviště v design px (core/layout.js computeStage) – dopočítá ho
    // game.js applyStage podle skutečného poměru stran displeje, aby se využily i pruhy
    // po stranách. Dokud není spočítané, čte se základní 16:9 (currentStage()).
    stage: null,
    // Profil rozložení desky: 'desktop' | 'mobile' (core/layout.js). Jméno + samotný
    // profil; čte je currentLayout(), ze kterého kreslí view/board.js i positions.js.
    uiProfile: null,
    layout: null,
    reshuffleAnimating: false,
    reshuffleIsProactive: false,
    pendingDrawCount: 0,
    lastConfirmedDrawn: 0,
    // Vlastník fáze lízání, ke které pendingDrawCount/lastConfirmedDrawn patří. Když se
    // změní (DRAW → DRAW jiného hráče, řetěz kill-rewardů), počítadlo se musí vynulovat.
    lastDrawOwner: null,
    // ID té fáze lízání (drawPhaseState.drawId ze serveru). Řetěz kill-rewardů běží
    // i pro TÉHOŽ hráče (Herb Hunter 2 + odměna za banditu 3), takže samotný vlastník
    // předěl nepozná – viz core/drawCounter.js.
    lastDrawId: null,
    spectating: false,
    // Místnost, jejíž zprávy už nás nezajímají (právě jsme přestali sledovat její hru).
    // Odhlášení z kanálu diváků na serveru je asynchronní, takže updaty odeslané těsně
    // předtím ještě dorazí – bez tohohle filtru by nás z menu vrátily zpátky do hry.
    ignoreRoomId: null,
    allCardsData: null,
    allTakenNames: [],
    selectedLobby: null,
    joinError: null,
    notifyMsg: null,
    kickedMsg: null,
    // ── Celoplošné vrstvy (S0/S1/G1–G3, view/menuDom.js) ──────────────────────
    // Žijí mimo obrazovky menu i mimo Phaser – musí být vidět v menu i uprostřed hry.
    boot: null,        // S0 načítání: { pct, missing } (null = scéna je sestavená)
    rotate: false,     // S1: telefon na výšku
    banner: false,     // G1: na server se nahrála nová verze
    conn: null,        // G2: ztracené spojení, { attempt }
    toast: null,       // G3: chybová hláška, { title, hint } (sama zmizí)
    // Herní menu ☰ (view/gameMenu.js): null | 'main' | 'report'; koncept a stav hlášení chyby.
    gameMenu: null,
    bugDraft: '',
    bugSending: false,
    bugSent: false,
    bugError: null,
    // Debug obrazovka (S16): odezva serveru, otisk běžícího kódu a kruhový log zpráv
    // ze socketu (net/handlers.js). Bez debug obrazovky je nikdo nečte.
    pingMs: null,
    serverBuild: null,
    socketLog: [],
    // Debug hra: rozšíření pod klíči MENU_EXPANSIONS (na camelCase pro server je přeloží
    // debugStartPayload). Starší App.debug<Rozšíření> patří Phaserové obrazovce (fáze 8).
    debugExpansions: null,
    debugPlayerCount: 4,
    // Vyhodilo mě to ze sledování (ne od stolu) – S15 pak nabízí jinou hru ke sledování.
    kickedSpectator: false,
    // Otevřené statistiky hry (S14) přes konec hry; zavírají se samy s výsledkem (menuDomScreen).
    statsOpen: false,
    // Účast v další hře (S13) místo konce hry (S12). Otevře se sama, jakmile server potvrdí
    // přihlášení (nextWasIn = byl jsem přihlášený při minulém renderu) – viz menuDomScreen.
    nextOpen: false,
    nextWasIn: false,
    // Lídr zmáčkl „Zahájit hru" (S8/S9) nebo „Zahájit další hru" (S13) – zamkne tlačítko,
    // než dorazí odpověď serveru (start může chvíli čekat na assety rozšíření).
    startPressed: false,
    introRoleOkSent: false,
    introExpected: false,
    myIntroIndex: null,
    debugViewAs: null,
    debugSelectFor: null,
    debugRoles: [],
    debugDodgeCity: false,
    debugHighNoon: false,
    debugHighNoonExtra: false,
    debugFistful: false,
    debugDivokyZapad: false,
    debugZlataHorecka: false,
    // High Noon (přibalené) – Nová identita: stav cinematiky nabídky (net/handlers.js).
    // { ready, decided } – ready = karta doletěla doprostřed a je překlopená lícem nahoru.
    niReveal: null,
    niHideSecond: false,   // odložená karta zrovna letí → nekreslit ji u životů
    niHideChar: false,     // stará postava se zrovna překlápí na rub → nekreslit ji na jejím místě
    chatMessages: [],
    chatOpen: false,
    chatUnread: 0,
    createGameName: null,
    createGameNameOwner: null,
    createPlayerCount: null,
    createOptions: { noAdvancedCards: false, singleChar: false, rotatingSheriff: false, highNoonExtra: false, shadowGunslingers: false, expansions: emptyExpansions() },
    botGameCount: 4,
    // ID karet, které právě letí do MOJÍ ruky (animace líznutí/krádeže). Dokud je
    // karta tady, board.js ji v ruce nevykreslí – slot je rezervovaný a karta se
    // objeví až po dosednutí své animace (rychlé líznutí po sobě → postupně).
    pendingDrawIds: new Set(),
    // Karta rozdaná v creative módu má vlastní unikátní id (aby nekolidovala s kopií
    // v balíčku), ale grafiku má upečenou pod původním id z cards.json. Tady je mapa
    // id -> texId, kterou plní registerCardTexAliases z každého stavu.
    cardTexAlias: {},
    // Aktivní letící líznutí ({ cardId, slotIndex, sprite }) – při novém líznutí se
    // jejich cíle přepočítají na aktuální rozteč ruky (retargetDrawAnims), aby karta
    // dosedla přesně tam, kam ji board.js vykreslí (jinak posun při přerozprostření).
    drawAnims: [],
    // Počet právě letících líznutí u jednotlivých soupeřů (playerIdx -> count) – rychlá
    // líznutí za sebou tak míří na postupné sloty a mají rostoucí depth (správné vrstvy).
    oppDrawPending: {},
    // Vera Custer: portréty, které v update() cyklicky přepínají mezi kopírovanou
    // postavou (blikající zvýraznění, ~8 s) a vlastní Verou (bez zvýraznění, ~2 s).
    // Naplňuje renderGameBoard, čte scene.update(). Prvky: { sprite, selfTex, copyTex }.
    veraPortraits: [],
    // Lady Růže z Texasu (bug 75): sedadla, jejichž hráč právě mění místo – deska je
    // nekreslí, letí jen portréty (playSeatSwap). null = nic se nestěhuje.
    seatSwapHide: null,
    seatSwapSprites: [],
    seatSwapTimer: null,
    // Postava útočníka, který u jediného cíle vyžaduje víc než jedno Vedle!
    // (Slab the Killer) – v update() bliká. Naplňuje renderGameBoard (view/board.js).
    attackPulse: [],
    // Přesná pozice rezervovaného slotu gated karty z board.js (cardId -> {x,y}).
    // Letící líznutí se na ni zaměřuje – board.js je autorita, žádný odhad slotu.
    gatedSlotPos: {},
    // ID karty, kterou právě animujeme do odhozu (dynamit bum / vězení). Dokud je
    // nastavené, board.js ji navrchu odhozu nevykreslí – objeví se až po animaci.
    discardAnimHideId: null,
    // Colt .45 na mém stole: kreslí se právě teď? + kdy začal jeho fade-in (0 = nefaduje).
    // Slouží k plynulému objevení Coltu na místě sebrané/zničené zbraně (view/board.js).
    // null = deska se ještě nekreslila (Colt se pak neobjevuje fade-inem, viz board.js)
    coltVisible: null,
    coltFadeStart: 0,
    // Druhá karta dráhy životů (postavy nad 5 životů): kolik karet bylo naposledy vidět
    // a odkdy se to mění – karta se plynule objeví při 6 životech a zmizí při 5
    // (view/board.js drawExtraLivesCards). Klíč = 'mylives' / 'olives<idx>_'.
    livesFade: {},
    // Poslední použité zmenšení MÉHO bloku životů (Big Spencer se nad 7 životů nevejde
    // pod balíčky). null = deska se ještě nekreslila → blok naskočí bez animace.
    myLivesFit: null,
    // Rozsvícení postavy hráče na tahu se plynule nafaduje; drží se čas změny tahu.
    lastCurrentIdx: null,
    turnTintStart: 0,
    // Odložený úklid intro spritů po 'done' (net/handlers.js) – token proti tomu, aby
    // vyprchal do už rozjetého NOVÉHO intra.
    introDoneToken: 0,
    // Posun postavy po kartě životů při zásahu/vyléčení (playerIdx -> { fromHealth,
    // sprite }). board.js rozjede plovoucí postavu ze staré pozice na novou.
    healthAnims: {},
    // ID karet právě odlétajících do odhozu při smrti hráče (Návrh 2). board.js je
    // navrchu odhozu skryje, dokud nedoletí – objeví se postupně, jak dosedají.
    deathDiscardHideIds: new Set(),
    // Cinematika vyřazení hráče (core/deathAnim.js): playerIdx -> fáze.
    //   'dying'      – postava klesá na 0 životů, karty ještě leží na místě
    //   'discarding' – karty odlétají (u zdroje mizí postupně, viz deathHandHide)
    //   'settled'    – ruka i stůl jsou pryč, místo pro kartu role je rezervované,
    //                  ale karta se NEkreslí (letí zrovna doprostřed obrazovky)
    // Dokud je hráč v některé fázi, board.js podle toho kreslí jeho místo; po dojezdu
    // se záznam smaže a karta role se objeví staticky.
    deathSeq: {},
    // Které SLOTY ruky vyřazeného hráče už odletěly (playerIdx -> Set slotů). Slot
    // zůstává prázdný (vějíř se nepřeskládá), karta se prostě přestane kreslit.
    deathHandHide: {},
    // Dělení karet mrtvého mezi VÍC Vulture Samů: index vyřazeného hráče, jehož karty
    // zatím leží na stole a Samové si je střídavě rozebírají. Po tu dobu se jeho místo
    // kreslí pořád s kartami (a bez karty role) – ta se odhalí až po rozdělení.
    vultureSplitIdx: null,
    // ID karet právě ukradených z výzbroje/stolu hráče (Panika/Cat Balou). board.js
    // je na boardu/výzbroji NEvykreslí, dokud plovoucí animace nedoletí – jinak by
    // byla karta po dobu letu vidět dvakrát (reálná i letící).
    stealHideIds: new Set(),
    // Divoký západ – Sacagaway (core/wwsAnim.js): vějíře, které si právě drží cinematika.
    //   sacaHandHide – board.js ruku VŮBEC nekreslí, sprity si dělá animace sama
    //                  (vlna přetáčení při příchodu/odchodu karty).
    //   sacaHandDown – ruka je odkrytá, ale oběť si ji pro krádež otočila lícem dolů
    //                  a zamíchala (FAQ Q17) → kreslí se rubem, dokud krádež nedoběhne.
    // Klíč = reálný index hráče (u diváka je spodní hráč 0, viz drawSpectatorPlayer).
    sacaHandHide: new Set(),
    sacaHandDown: new Set(),
    // Divoký západ – Hřbitov / Helena Zontero (core/wwsAnim.js): seaty, jejichž karta
    // role zrovna letí doprostřed stolu na zamíchání. Slot na stole zůstává rezervovaný
    // (půdorys se nemění), ale karta se v něm nekreslí – přesně jako ve fázi 'settled'
    // cinematiky vyřazení. Klíč = reálný index hráče.
    roleShuffleHide: new Set(),
    // Divoký západ – Greygory Deck (core/wwsAnim.js): seaty, jejichž dvojice líznutých
    // postav zrovna letí do balíčku a zpátky. Po dobu cinematiky se u portrétu nekreslí
    // (kreslí ji animace), jinak by ležela dvakrát – ve stavu je pořád ta stará.
    greygoryHide: new Set(),
    // Nabídka „nechat dvojici, nebo líznout novou?" (renderGreygoryOverlay): zvětšené
    // karty vyrostou ze svých míst u portrétu a po volbě se tam zase smrští.
    //   active  – nabídka je na obrazovce → originály u portrétu se nekreslí
    //   grown   – růst už proběhl (další renderUI kreslí karty rovnou velké)
    //   decided – hráč klikl, běží smrštění zpátky
    greyOffer: { active: false, grown: false, decided: false },
    // Zlatá horečka: je otevřené okno obchodu? Nabídka se na desku nevešla, takže se
    // otevírá klikem na rub balíčku vybavení (renderGearShopOverlay, view/screens.js).
    // Zavírá se sama, jakmile fáze opustí PLAY – jinak by okno spolklo klik ve chvíli,
    // kdy hráč musí něco rozhodnout (výběr cíle, obrana, lízání).
    gearShop: false,
    // Obchod na celém stole (view/shop.js): ID nabídky, kterou má hráč vybranou (pod
    // obchodem jsou k ní tlačítka), a právě vyměňované sloty nabídky – { [rowIdx]:
    // { oldId, card } }: koupená karta už odlétá, ale stav s novou ještě nedorazil.
    gearPick: null,
    gearRowSwap: {},
    // Velká vlaková loupež: otevřené okno „Vlak" (renderGtrTrainOverlay, view/train.js) –
    // rozpracované braní vagonu { carIdx, advance, pay: [cardId…] }, nebo null. Okno je jen
    // v kompaktním režimu a jen k výběru vagonu – platí se na stole (gtrTableRole).
    // Otevírá se klikem na pás vlaku; zavírá se jako obchod, jakmile fáze opustí PLAY.
    gtrTrain: null,
    // Jízda vlaku a let vagonu (playGtrAdvance / playGtrTake): dočasné sprity vlaku drží
    // vlak na nové poloze, dokud nedorazí stav (pás vlak mezitím nekreslí).
    gtrRide: null,
    // ID karet právě odlétajících z RUKY vlastníka (hraná/odhazovaná karta, panika/CB).
    // Server ji může dočasně vrátit do ruky a znovu rozeslat (aby zůstala vidět, než ji
    // zvedne animace) → room_update by ji jinak vrátil zpět doprostřed letu a přepočítal
    // rozteč ruky (ukradená karta pak mířila o slot vedle). Dokud animace běží, room_update
    // tyto karty z rukou odstraní. Vyčistí se na začátku (nové) hry.
    handFlyHideIds: new Set(),
    // Kit Carlson / Lucky Duke cinematika: karty se rozdávají z balíčku do panelu
    // (kitDealIds/luckyDealIds = ještě nedoletělé, board.js je v panelu skryje),
    // kitRevealCards/luckyRevealCards = pozice slotů pro následné lety, kitPicked =
    // ID karet, které si Kit vybral (zbylá letí zpět do balíčku). discardFlyHideIds =
    // karty letící do odhozu (Lucky), board.js je v odhozu skryje do doletu.
    kitDealIds: new Set(),
    kitRevealCards: null,
    kitPicked: [],
    luckyDealIds: new Set(),
    luckyRevealCards: null,
    discardFlyHideIds: new Set(),
    // Ozbrojení a nebezpeční – Stepní běžec: sejmutá karta zaparkovaná uprostřed, dokud
    // majitel karty nerozhodne ({ cardId, fly }, viz parkCheckCard v game.js).
    checkPark: null,
    // Zlatá horečka – hnědá karta čekající u hráče na volbu (holdGearCard, net/handlers.js).
    gearHeld: null,
    // Claus "The Saint" (Fistful): odkrytá řada uprostřed stolu. clausPanel = geometrie
    // řady (clausPanelLayout – měřítko podle počtu karet), clausDealSlots = sloty, jejichž
    // karta ještě letí z balíčku, clausTakenSlots = sloty, ze kterých karta právě odlétá
    // k příjemci (mizí se startem letu, ne až s příchozím stavem). Klíčem je INDEX slotu,
    // ne ID karty – ostatní hráči řadu vidí jen rubem (redactState), takže žádná ID nemají.
    clausPanel: null,
    clausDealSlots: new Set(),
    clausTakenSlots: new Set(),
    // Fistful – Ranč: ID karet z ruky, které mám označené k výměně (druhý klik odznačí).
    // Čistě klientský výběr: server dostane až seznam v `ranch_exchange`. Vyprazdňuje se
    // s odchodem z fáze RANCH (net/handlers.js).
    ranchSel: new Set(),
    // Údolí stínů – kolečko voleb (Divoká banda, Tornádo, Poker): karty označené v ruce
    // (odesílá je tlačítko, net/handlers.js výběr zahodí, když na řadě nejsem já),
    // naposled odeslaná volba (animace Tornáda podle ní pozná moje karty), výběr
    // z vyložených karet Pokeru a „řadu kreslí animace, ne deska" (poker_take).
    vosSel: new Set(),
    vosSentIds: [],
    vosTakeSel: new Set(),
    vosPoolHide: false,
    // High Noon / Fistful of Cards / Divoký západ: po dobu cinematiky odkrytí karty
    // události kreslíme balíček událostí podle animace, ne podle stavu (ten dorazí až po
    // ní) – karta z balíčku odchází hned se startem letu. null = kresli podle stavu
    // (drawEventPile).
    hnDeckLeft: null,
    ffDeckLeft: null,
    wwsDeckLeft: null,
    // Hokynářství na stole: balíčky se zvednou (storePileLiftY), karty se rozdají do
    // řady pod nimi (storeDealIds = ještě nedoletělé sloty, gated), výběr může být
    // dočasně zamčený (storeLocked, případ nedostatku) a u proaktivního míchání čeká
    // návrat balíčků na dokončení míchání (storeShuffleEndAt = timestamp konce).
    // storeShuffling = běží míchací cinematika ve zvednuté poloze (balíček se po tu dobu
    // nekreslí, stejně jako u klasického domíchání); storeShuffleBlock = hráči byli
    // rychlejší než míchání a hra na jeho dokončení čeká se zamčeným UI (blockInput,
    // který room_update kvůli tomuhle flagu nesmí předčasně odemknout).
    // dealDeckCount = kolik karet má PO DOBU rozdávání ukazovat dobírací balíček
    // (hokynářství i odkrytá řada Kita Carlsona / Clause – viz dealRevealRow).
    // Stav už v okamžiku otevření hokynářství obsahuje zamíchaný (velký) balíček, takže
    // by hromádka skočila z „4 karet" na sto ještě než se z ní vůbec začne rozdávat.
    // Držíme proto vlastní počet, který ubývá s každou odlétající kartou (a na nule
    // hromádka zmizí – přesně s poslední rozdanou kartou). null = kresli podle stavu.
    storePileLiftY: 0,
    storePileLiftTo: null,   // cíl rozjetého zvedání/spouštění (animatePileLift), jinak null
    dealDeckCount: null,
    storeDealIds: new Set(),
    storeLocked: false,
    storeShuffleEndAt: 0,
    storeShuffling: false,
    storeShuffleBlock: false,
    // Odkrytá řada (Kit Carlson / Claus): revealShuffling = uprostřed rozdávání běží
    // míchací cinematika (balíček se po tu dobu nekreslí, jako u hokynářství);
    // revealLocked = řada se ještě rozdává, takže z ní zatím nejde vybírat. Stav
    // s fází dorazí hned (míchání si řídí klient), takže bez zámku by šlo kliknout
    // na kartu, která ještě letí – stejná dohoda jako storeLocked u hokynářství.
    revealShuffling: false,
    // revealShuffleRunning = míchací cinematika odkryté řady PRÁVĚ běží. V režimu
    // 'proactive' (balíček došel poslední odkrytou kartou) se míchá paralelně
    // s výběrem, takže úklid po výběru (playKitCarlsonResult/endClausDeal/…) nesmí
    // revealShuffling shodit – jinak by se doprostřed míchání vrátil plný balíček.
    revealShuffleRunning: false,
    revealLocked: false,
    discardBorderShown: false,
    // Pedro Ramirez: po kliknutí na odhoz (vzít první kartu z odhozu) zamkni odhoz,
    // ať se během letové animace nedá klikat znovu (jinak by se odpálilo víc animací).
    // Ruší se v room_update, jakmile server potvrdí líznutí.
    pedroDrawLock: false,
    // Jesse Jones: totéž pro klik na ruku soupeře (vzít první kartu z cizí ruky). Balíček
    // přitom zůstává klikatelný – Jesse hned nato líže druhou kartu z něj.
    jesseStealLock: false,
    // Když hraju/odhazuju kartu já, zachytíme PŘED optimistickým odebráním z ruky
    // přesnou pozici jejího slotu (cardId -> {x,y}). Letová animace z ní vyjde, ať
    // karta letí z místa, kde reálně ležela, ne z obecné kotvy ruky. Čte se jednou.
    playedCardFromPos: {},
    // Kit Carlson – co vidí OSTATNÍ (ne Kit): 3 rubové karty přiletí k Němu a parkují
    // mezi ním a středem; při výběru odlétají do ruky, nevybraná do balíčku.
    kitSpecParked: [],
    kitSpecPicksDone: 0,
    kitSpecNeeded: 2,       // kolik si Kit nechá (Žízeň = 1) – snímek ze startu rozdávání
    createAdvanced: false,
    joinListFetched: false,
    joinRoomNamesFetched: false,
    spectateListFetched: false,
    // Plynulé přeskládání ruky/stolu (reflow slide): když karta odejde/přijde, ostatní
    // karty nemají skočit na nové místo, ale doklouzat. cardHome = poslední vykreslená
    // cílová pozice karty (klíč -> {x,y}); cardSlides = běžící plovoucí klouzání (klíč ->
    // { sprite, tween, tx, ty }), sprite žije MIMO cardsSprites, aby přežil re-render
    // (stejný idiom jako healthAnims/runHealthSlide). _cardSeen = klíče vykreslené v
    // aktuálním renderu → po renderu se nepoužité klíče proberou (viz pruneCardSlides).
    cardHome: {},
    cardSlides: {},
    _cardSeen: new Set(),
    // Kreslil PŘEDCHOZÍ render herní desku? Klouzání navazuje jen na předchozí render
    // desky; když se mezi tím ukazovalo intro/výběr postav/menu/vítěz, jsou pozice v
    // cardHome z JINÉ hry a musí se zahodit (viz resetBoardSlides v view/board.js).
    boardShown: false,
    // Ozbrojení a nebezpeční – lety kostiček žetonů (bug X, playAdTokens v net/handlers.js).
    // Platí jen do příštího commitu stavu (_adTokReset), pak už stav kreslí pravdu.
    adSpots: {},        // kde render naposledy kreslil žetony: 'k'+cardId / 'c'+seat → geometrie
    adTokOut: {},       // kolik kostiček z daného místa už odletělo (render je nekreslí); 'S' = zásoba
    adTokIn: {},        // kolik jich doletělo do zásoby (počítadlo zásoby je přičte)
    adTokSprites: [],   // letící / doletěné kostičky (zaniknou s commitem stavu)
    // Zlatá horečka – lety valounů (playNuggets): kolik jich hráči už odletělo / přiletělo
    // (sedadlo → počet) a kde naposledy ležela jeho hromádka. Platí do commitu stavu.
    nugOut: {},
    nugIn: {},
    nugSpots: {},
    nugSprites: [],
    adTokGen: 0,        // generace – zpožděný start letu ze staré dávky se po commitu nespustí
};
