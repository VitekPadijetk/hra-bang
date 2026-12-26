// net/handlers.js — příchozí socket.io eventy ze serveru (intro sekvence,
// room_update se stavem hry, lobby/menu zprávy). Vytaženo z game.js byte-přesně.
// Registruje se přes socket.on(...) při načtení; callbacky běží až v čase eventu,
// kdy jsou načtené všechny moduly. Mutuje sdílený klientský stav (state, myIndex,
// roomState, selectedState – deklarované v game.js) a volá renderUI / intro / menu
// funkce cross-file. Načítá se PO game.js (kvůli `socket`) i view/*.

// ── PREZENTAČNÍ FRONTA ────────────────────────────────────────────────────────
// `card_animation` a `room_update` se NEpřehrávají hned při doručení, ale projdou
// frontou (core/animQueue.js): animace jedou jedna po druhé a stav se aplikuje až
// doběhne to, co mu předcházelo. Bez ní se na pomalé lince oba eventy slijí do
// jednoho okamžiku a karta „už je v odhozu", zatímco ještě letí. Podrobně viz
// hlavička core/animQueue.js.
const _animQ = createAnimQueue({
    // Opuštěný důl (Fistful) prodlužuje odhoz nad limit karet o výdrž lícem nahoru
    // a překlopení na rub (letí na dobírací balíček). Odhazovaných karet může být
    // za sebou víc, takže by je pevný práh 1400 ms vyhodnotil jako zaostávání
    // a zahodil – tedy právě ty animace, kvůli kterým důl je. Práh proto s dolem
    // povyroste přesně o to, oč jsou lety delší.
    maxLagMs: () => 1400 + 2 * mineLandMs(mineOn()),
    onDrop: (n) => clog('warn', `animační fronta zaostala – přeskočeno ${n} animací`),
});

// ── LOG ZPRÁV A ODEZVA SERVERU (debug obrazovka S16) ─────────────────────────
// Kruhový buffer posledních zpráv na socketu. Bez něj se u hlášené chyby („zaseklo se
// to") nedá z prohlížeče zjistit vůbec nic – serverový log (server/gamelog.js) vidí jen
// svou stranu. Payloady se NEUKLÁDAJÍ (room_update má stovky kilobajtů), jen jméno
// eventu a krátká poznámka. Ping a client_log se vynechávají, jinak by log zaplavily.
const SOCKET_LOG_MAX = 40;
const SOCKET_LOG_SKIP = new Set(['client_ping', 'client_pong', 'client_log']);

function _logSocket(dir, event, note) {
    if (SOCKET_LOG_SKIP.has(event)) return;
    App.socketLog.unshift({ t: Date.now(), dir, event, note });
    if (App.socketLog.length > SOCKET_LOG_MAX) App.socketLog.length = SOCKET_LOG_MAX;
}

// Poznámka = to, co se o zprávě dá říct jednou krátkou větou (bez cizích dat v logu).
function _socketNote(event, arg) {
    if (Array.isArray(arg)) return `${arg.length} položek`;
    if (event === 'room_update') return roomState ? `fáze ${roomState.roomPhase}` : '';
    if (typeof arg === 'string') return arg.slice(0, 60);
    if (arg && typeof arg === 'object') return Object.keys(arg).slice(0, 4).join(', ');
    return '';
}

socket.onAny((event, arg) => _logSocket('in', event, _socketNote(event, arg)));
socket.onAnyOutgoing((event, arg) => _logSocket('out', event, _socketNote(event, arg)));

// Odezva serveru: prázdná ozvěna vlastního razítka (server/handlers.lobby.js). Měří ji
// jen otevřená debug obrazovka – interval se sám ukončí, jakmile z ní hráč odejde.
socket.on('client_pong', (t) => {
    App.pingMs = Date.now() - t;
    if (menuDomScreen() === 'debug') renderUI();
});

function startPingLoop() {
    socket.emit('client_ping', Date.now());
    const id = setInterval(() => {
        if (menuDomScreen() !== 'debug') { clearInterval(id); return; }
        socket.emit('client_ping', Date.now());
    }, 2000);
}

// ── VÝPADEK SPOJENÍ (G2) ─────────────────────────────────────────────────────
// Socket.IO se připojuje znovu sám; tohle jen ukáže, co se děje. Krátký výpadek se
// přežije bez okna (GRACE), jinak by na horší lince problikávalo při každém škytnutí.
const CONN_LOST_GRACE_MS = 900;
let _connTimer = 0;

socket.on('disconnect', (reason) => {
    if (reason === 'io client disconnect') return;   // odpojili jsme se sami
    clearTimeout(_connTimer);
    _connTimer = setTimeout(() => showConnLost(0), CONN_LOST_GRACE_MS);
});
socket.io.on('reconnect_attempt', (n) => { if (App.conn) showConnLost(n); });

// ── INTRO SOCKET HANDLERY ─────────────────────────────────────────────────────

socket.on('intro_phase', (data) => {
    if (!gameScene) return;
    // Doběhlé intro ze hry, kterou už nesledujeme (event nenese roomId, ale bez místnosti
    // a s aktivním filtrem může jít jen odtud) – jinak by se zbytky cinematiky zdědily.
    if (App.ignoreRoomId && !roomState) return;
    const sub = data.sub;
    App.myIntroIndex = data.myIndex;

    if (sub === 'init') {
        App.introDoneToken++;          // zruš odložený úklid spritů z minulého intra
        App.introRoleOkSent = false;
        App.introExpected = false;
        App.discardBorderShown = false;   // ohraničení odhozu se příště plynule objeví
        _introState = {
            sub: 'init',
            playerCount: data.playerCount,
            // Navazující hra posílá skutečné počty (balíček postav je bez postav
            // přeživších); klasická hra je neposílá → výchozí hodnoty jako dosud.
            roleCount: data.roleCount ?? data.playerCount,
            charCount: data.charCount ?? data.playerCount * 2,
            deckCount: data.deckCount ?? 80,
            nextGame: !!data.nextGame,
            survivors: data.survivors || [],
            placedForIdx: [],        // seaty, které už mají postavu na stole (přeživší)
            myNamePlaced: false,     // moje jmenovka už je v placedCards
            keepShown: false,        // „nechám si postavu?" už se spustilo
            myKeepReady: false,      // moje postava doletěla doprostřed → ukaž tlačítka
            myKeepDecided: null,     // 'keep' | 'reject'
            rolesStarted: false,     // začalo míchání rolí (konec fáze rozhodování)
            charPhaseStarted: false, // začala fáze postav (gate pro fallback z room_update)
            myRole: null,
            myCharChoices: null,
            myCharSelected: null,
            myCharPreselect: null,   // postava jen předvybraná (čeká na Potvrdit)
            allCharsChosen: false,
            placedCards: [],     // karty uz umistene na stole (role, lives, char)
            myCharShowUI: false, // zobrazit vyber postav az po animaci letu
            charFlipStarted: false,   // překlápěcí reveal postav už spuštěn
            charChoicesRevealed: false, // postavy se dotočily lícem → klikatelné
            charAnimDone: false, // post-vyberu animace dokoncena
            showRoleReveal: false, // zobrazit velkou kartu role (hned po doletu moji karty)
            roleFlipStarted: false,   // překlápěcí reveal role už spuštěn
            roleRevealReady: false,   // role se dotočila lícem → ukaž statickou kartu + OK
            myHandCards: null,   // ID mojich karet pro zobrazeni licem pri rozdavani
            shuffleAnimDone: false, // michaci animace dobehla -> ukaz staticky balicek
            deckMoving: false,   // zaverecny presun balicku na herni pozici (skryj staticky)
            coltShown: false,    // Colt .45 fade-in u me uz probehl
            // Rozšíření High Noon: balíček událostí (0 = rozšíření se nehraje). Leží na
            // stole od začátku intra, míchá se až ve své fázi (shuffle_highnoon).
            hnCount: data.hnCount || 0,   // kolik karet hromádka právě ukazuje
            hnTotal: data.hnCount || 0,   // plný počet karet balíčku událostí
            hnAsideTex: null,    // odložené Pravé poledne lícem nahoru
            hnMoving: false,     // závěrečný přesun hromádky na herní pozici
            // Totéž pro druhý balíček událostí (A Fistful of Cards) – stejné beaty,
            // jen na druhé straně stolu a s odloženou kartou Fistful of Cards.
            ffCount: data.ffCount || 0,
            ffTotal: data.ffCount || 0,
            ffAsideTex: null,
            ffMoving: false,
            // A do třetice Divoký západ – stejné beaty, o krok dál doleva.
            wwsCount: data.wwsCount || 0,
            wwsTotal: data.wwsCount || 0,
            wwsAsideTex: null,
            wwsMoving: false,
            // Zlatá horečka: balíček vybavení. Nemá odloženou kartu, jen se zamíchá
            // (shuffle_gear) a na konci sjede na svou herní pozici.
            gearCount: data.gearCount || 0,
            gearMoving: false,
            gearRow: [],         // rozdaná nabídka obchodu (jen celý stůl, view/shop.js)
            // Velká vlaková loupež: balíček stanic a balíček vagonů (shuffle_gtr_st /
            // shuffle_gtr_cars). Kde leží, říká introGtrDeckPos (view/train.js).
            gtrStCount: data.gtrStCount || 0,
            gtrCarCount: data.gtrCarCount || 0,
            gtrMoving: false,
            gtrLay: null,        // rozdaná trať a vlak (playIntroGtrLayout, view/train.js)
        };
        // Navazující hra: přeživší mají svou postavu na stole hned (s tolika životy,
        // kolik jim zbylo z minulé hry) – ještě bez šerifovy hvězdy, role se teprve rozdají.
        if (_introState.nextGame) _introPlaceSurvivors();
        renderUI();
        return;
    }

    if (!_introState) return;
    // Pokud jsem už roli potvrdil (klikl OK dřív, než dorazil await_role_ok),
    // neshazuj stav zpět na await_role_ok – nech 'waiting_for_others_role'.
    if (sub === 'await_role_ok' && App.introRoleOkSent) return;
    _introState.sub = sub;

    // ── Navazující hra: rozhodnutí přeživších o postavě ──────────────────────
    if (sub === 'nextgame_keep') {
        _startKeepReveal();
        return;
    }

    if (sub === 'keep_result') {
        const myIdx = (typeof myIndex === 'number') ? myIndex : App.myIntroIndex;
        // Vlastní rozhodnutí je odanimované už z kliknutí (žádná prodleva na server).
        if (data.playerIdx !== myIdx) _introKeepAnimateOther(data.playerIdx, data.keep);
        return;
    }

    if (sub === 'sheriff_reveal') {
        _introSheriffReveal(data.playerIdx);
        return;
    }

    if (sub === 'shuffle_roles') {
        _introState.roleCount = data.roleCount;
        _introState.rolesStarted = true;
        _introState.shuffleAnimDone = false;
        _clearIntroSprites();
        if (gameScene) {
            _animateIntroShuffle(
                INTRO_ROLE_DECK.x, INTRO_ROLE_DECK.y,
                'role_card_back', 0.30,
                data.roleCount, false, // tiltDeck=false pro role
                null,
                () => { if (_introState) { _introState.shuffleAnimDone = true; renderUI(); } }
            );
        }
        renderUI();
    }

    else if (sub === 'deal_roles') {
        _introState.dealRoleOrder = data.order;
        renderUI();
    }

    else if (sub === 'role_card_fly') {
        const toIdx = data.toPlayerIdx;
        const myIdx = data.myIndex ?? myIndex;
        const isMine = toIdx === myIdx;
        // Moje karta role se nerozdává malá na sedačku – přiletí rovnou jako reveal
        // (letí z balíčku, překlopí se a zvětší doprostřed), spouští se v intro_role.
        // Hra pro 3 (Město duchů): server posílá roli i v broadcastu, protože leží lícem
        // nahoru – cizí karta se proto za letu překlopí a ZŮSTANE ležet na stole svého
        // hráče (placedCards), přesně na slotu, kde ji pak kreslí deska.
        if (!isMine && data.role) {
            _introPlacePublicRole(toIdx, data.role);
        } else if (!isMine) {
            // Karta se cestou natočí do orientace hráče a hned pokračuje ZA okraj
            // jeviště (bere si ji do ruky) – dřív se bez otočení rozplynula na sedačce.
            _introDealRoleAway(toIdx, myIdx, _introState.playerCount);
        }
        _introState.roleCount = Math.max(0, _introState.roleCount - 1);
        renderUI();
    }

    else if (sub === 'await_role_ok') {
        _introState.sub = 'await_role_ok';
        // Pojistka: kdyby reveal nespustil dolet karty (např. pozdní intro_role),
        // spusť překlápěcí reveal teď (guard uvnitř zabrání dvojímu spuštění).
        _startRoleRevealFlip();
        renderUI();
    }

    else if (sub === 'shuffle_chars') {
        _introState.charCount = data.charCount;
        _introState.roleCount = 0;
        _introState.charPhaseStarted = true;
        _introState.shuffleAnimDone = false;
        _clearIntroSprites();
        if (gameScene) {
            _animateIntroShuffle(
                INTRO_CHAR_DECK.x, INTRO_CHAR_DECK.y,
                'lives', 0.30,
                data.charCount, true, // tiltDeck=true pro postavy
                null,
                () => { if (_introState) { _introState.shuffleAnimDone = true; renderUI(); } }
            );
        }
        renderUI();
    }

    else if (sub === 'deal_chars') {
        _introState.dealCharOrder = data.order;
        renderUI();
    }

    else if (sub === 'char_cards_fly') {
        const toIdx = data.toPlayerIdx;
        const myIdx = data.myIndex ?? myIndex;
        const isMine = toIdx === myIdx;
        // Moje karty postav se nerozdávají malé na sedačku – přiletí rovnou jako výběr
        // (letí z balíčku, překlopí se a zvětší na výběrové pozice), spouští se v intro_chars.
        if (!isMine) {
            const toPos = _getIntroPlayerPos(toIdx, myIdx, _introState.playerCount);
            _introAnimCard(INTRO_CHAR_DECK.x, INTRO_CHAR_DECK.y, toPos.x, toPos.y, 'lives', 380);
            setTimeout(() => {
                _introAnimCard(INTRO_CHAR_DECK.x, INTRO_CHAR_DECK.y, toPos.x, toPos.y, 'lives', 380);
            }, INTRO_CHAR_DEAL_GAP);
        }
        _introState.charCount = Math.max(0, _introState.charCount - 2);
        renderUI();
        // Poslednímu hráči je rozdáno → nerozdaný zbytek balíčku postav odletí ze stolu
        // (ne až si všichni vyberou). Čeká se na dolet poslední dvojice: moje karty letí
        // nejdél (překlopení 560 ms + rozestup mezi levou a pravou).
        const _dealOrder = _introState.dealCharOrder || [];
        if (_dealOrder.length && data.step === _dealOrder.length - 1) {
            setTimeout(() => _introFlyAwayCharDeck(), INTRO_CHAR_DEAL_GAP + 560 + 140);
        }
    }

    else if (sub === 'chars_slide_in') {
        _introState.sub = 'chars_slide_in';
        _introState.allCharsChosen = true;
        _introState.myCharChoices = null;
        _introState.myCharSelected = null;
        _introState.myCharPreselect = null;
        // Pojistka: zbytek balíčku postav už normálně odletěl po rozdání poslední
        // dvojice (char_cards_fly). Když se ten beat ztratil, odletí aspoň teď –
        // s prázdným balíčkem (8 hráčů bez rozšíření) je to jen renderUI().
        _introFlyAwayCharDeck();
        // Slide-in bloku lives+char pro ostatni hrace
        if (gameScene && state && state.players) {
            state.players.forEach((p, idx) => {
                if (idx === myIndex || !p.character) return;
                // Navazující hra: přeživší, který si postavu nechal, ji na stole už má
                // (položila ji intro init / animace rozhodnutí) → nesmí přiletět znovu.
                if (_introState.placedForIdx && _introState.placedForIdx.includes(idx)) return;
                const health   = p.health || 4;
                const charData = gameScene.cache.json.get('characters_data');
                const charInfo = charData && charData.find(c => c.name === p.character);
                const charTex  = charInfo && gameScene.textures.exists('char_' + charInfo.id)
                    ? 'char_' + charInfo.id : 'placeholder';

                // Pozice bloku (životy/postava/jmenovka/hvězda) + vektor „ze zákulisí".
                const slot = _introOppSlots(idx, health);
                const { angle, scale: oppScale,
                        livesX: livesEndX, livesY: livesEndY,
                        lives2X, lives2Y,
                        charX: charEndX, charY: charEndY,
                        nameX: NAME_X, nameY: NAME_Y, nameStyle: OPP_NAME_STYLE,
                        dx, dy } = slot;

                const delay = idx * 80;
                const dur   = 520;

                // Lives karta
                const livesSp = gameScene.add.image(livesEndX + dx, livesEndY + dy, 'lives')
                    .setScale(oppScale).setAngle(angle).setDepth(62);
                if (gameScene.introSprites) gameScene.introSprites.add(livesSp);
                gameScene.tweens.add({
                    targets: livesSp, x: livesEndX, y: livesEndY,
                    delay, duration: dur, ease: 'Power2.easeOut',
                    onComplete: () => {
                        if (livesSp?.active) livesSp.destroy();
                        // Ulož jako trvalou kartu, ať po doletu nezmizí
                        if (_introState) _introState.placedCards.push(
                            { tex: 'lives', x: livesEndX, y: livesEndY, scale: oppScale, angle, depth: 21,
                              key: 'lives:' + idx, rl: { kind: 'oppLives', idx, hp: health } }
                        );
                        renderUI();
                    }
                });

                // Druhá karta dráhy životů (postavy nad 5 životů – Divoký západ) přilétá
                // stejným vektorem jako první; dráha se tím chová jako jeden celek.
                if (lives2X != null) {
                    const lives2Sp = gameScene.add.image(lives2X + dx, lives2Y + dy, 'lives')
                        .setScale(oppScale).setAngle(angle).setDepth(62);
                    if (gameScene.introSprites) gameScene.introSprites.add(lives2Sp);
                    gameScene.tweens.add({
                        targets: lives2Sp, x: lives2X, y: lives2Y,
                        delay, duration: dur, ease: 'Power2.easeOut',
                        onComplete: () => {
                            if (lives2Sp?.active) lives2Sp.destroy();
                            if (_introState) _introState.placedCards.push(
                                { tex: 'lives', x: lives2X, y: lives2Y, scale: oppScale, angle, depth: 21,
                                  key: 'lives2:' + idx, rl: { kind: 'oppLives2', idx, hp: health } }
                            );
                            renderUI();
                        }
                    });
                }

                // Char karta
                const charSp = gameScene.add.image(charEndX + dx, charEndY + dy, charTex)
                    .setScale(oppScale).setAngle(angle).setDepth(63);
                if (gameScene.introSprites) gameScene.introSprites.add(charSp);
                gameScene.tweens.add({
                    targets: charSp, x: charEndX, y: charEndY,
                    delay, duration: dur, ease: 'Power2.easeOut',
                    onComplete: () => {
                        if (charSp?.active) charSp.destroy();
                        // Ulož jako trvalou kartu + jmenovku, ať po doletu nezmizí.
                        if (_introState) {
                            _introState.placedCards.push(
                                { tex: charTex, x: charEndX, y: charEndY, scale: oppScale, angle, depth: 23,
                                  key: 'char:' + idx, rl: { kind: 'oppChar', idx, hp: health } }
                            );
                            _introState.placedCards.push(
                                { text: p.name, x: NAME_X, y: NAME_Y, style: OPP_NAME_STYLE, depth: 50,
                                  key: 'name:' + idx, rl: { kind: 'oppName', idx, hp: health } }
                            );
                        }
                        renderUI();
                    }
                });

                // Šerifova hvězda přiletí SPOLU s postavou (stejný vektor ze zákulisí) a
                // usadí se nad kartou postavy – přesně jako v herním renderu (drawOpponents).
                // Bez toho odznak naskočil až po startu hry. Offsety dle strany zrcadlí board.js.
                if (p.role === 'Sheriff') {
                    const starScale = slot.starScale;
                    const starEndX = slot.starX, starEndY = slot.starY;
                    const starSp = gameScene.add.image(starEndX + dx, starEndY + dy, 'sheriff_star')
                        .setScale(starScale).setAngle(angle).setDepth(64);
                    if (gameScene.introSprites) gameScene.introSprites.add(starSp);
                    gameScene.tweens.add({
                        targets: starSp, x: starEndX, y: starEndY,
                        delay, duration: dur, ease: 'Power2.easeOut',
                        onComplete: () => {
                            if (starSp?.active) starSp.destroy();
                            if (_introState) _introState.placedCards.push(
                                { tex: 'sheriff_star', x: starEndX, y: starEndY, scale: starScale, angle, depth: 24,
                                  key: 'star:' + idx, rl: { kind: 'oppStar', idx, hp: health } }
                            );
                            renderUI();
                        }
                    });
                }
            });

            // Vlastní jmenovka – PŘESNĚ jako drawMyArea: (roleX=850, myBaseY+145=1115),
            // styl 20px / bg 0.6 / padding {7,4}, origin(0.5, 0).
            // (V navazující hře ji přeživší dostal už při rozložení desky – myNamePlaced.)
            if (_introState && myIndex !== null && state.players[myIndex]?.character
                && !_introState.myNamePlaced) {
                _introState.myNamePlaced = true;
                _introState.placedCards.push({
                    text: state.players[myIndex].name,
                    x: MY_ROLE_X(), y: MY_ROLE_Y() + currentLayout().myNameOffY, depth: 50,
                    key: 'name:' + myIndex, rl: { kind: 'myName' },
                    style: { fontSize: '20px', color: '#cccccc',
                        backgroundColor: 'rgba(0,0,0,0.6)', padding: { x: 7, y: 4 } },
                });
                renderUI();
            }
        }
    }

    // Od téhle chvíle se balíčky míchají NARÁZ (hrací, vybavení i události – server/intro.js),
    // takže každé míchání nese vlastní příznak v `shufflingDecks` (view/intro.js) a jen to
    // první (hrací balíček) uklízí sprity předchozí fáze. Půlky se rozestupují míň
    // (INTRO_CUT_SIDE_BY_SIDE), aby se sousední balíčky (rozteč 160 px) nepřekrývaly.
    else if (sub === 'shuffle_deck') {
        _introState.deckCount = data.deckCount;
        _introState.charCount = 0;
        _clearIntroSprites();
        _introShuffleDeck('shuffle_deck', INTRO_PLAY_DECK, 'card_back', data.deckCount);
        renderUI();
    }

    // Zlatá horečka: balíček vybavení se zamíchá hned za hracími kartami. Jediný beat –
    // kartu „vespod" nemá. Na celém stole se míchá na svém místě v pásu a pak se z něj
    // rozdá nabídka obchodu; na kompaktním obchod na stole neleží (otevírá se oknem).
    else if (sub === 'shuffle_gear') {
        _introState.gearCount = data.gearCount || 0;
        _introShuffleDeck('shuffle_gear', introGearDeckPos(), 'zh_back', Math.max(1, data.gearCount || 0),
            () => playIntroGearRow(data.row || []));
        renderUI();
    }

    // Velká vlaková loupež: balíček stanic, po něm balíček vagonů (server/intro.js
    // gtrDeckBeats) – na celém stole rovnou na svých místech v pásu.
    else if (sub === 'shuffle_gtr_st' || sub === 'shuffle_gtr_cars') {
        const st = sub === 'shuffle_gtr_st';
        const P = introGtrDeckPos();
        const n = st ? (data.gtrStCount || 0) : (data.gtrCarCount || 0);
        if (st) _introState.gtrStCount = n; else _introState.gtrCarCount = n;
        _introShuffleDeck(sub, st ? P.st : P.cars, st ? GTR_ST_BACK : GTR_CAR_BACK, Math.max(1, n));
        renderUI();
    }

    // …a souběžně s rozdáváním rukou se z nich rozdá trať a vlak.
    else if (sub === 'gtr_layout') {
        playIntroGtrLayout(data);
    }

    // Rozšíření High Noon / A Fistful of Cards / Divoký západ, 1. beat: balíček leží
    // kompletní a šerif z něj sejme vrchní kartu (Pravé poledne / Fistful of Cards /
    // Divoký západ). Ta jen kousek přelétne vedle, otočí se lícem nahoru a zůstane ležet
    // ve stejné velikosti jako balíčky, ať je vidět, která karta se míchat nebude.
    // Všechny tři balíčky mají STEJNÉ beaty a jedou souběžně (server/intro.js) – `which`
    // říká, o který jde, zbytek popisuje introEventCfg (view/intro.js).
    else if (sub === 'highnoon_top' || sub === 'fistful_top' || sub === 'wws_top') {
        const which = sub === 'fistful_top' ? 'ff' : sub === 'wws_top' ? 'wws' : 'hn';
        const C = introEventCfg(which);
        const count = data.wwsCount ?? data.ffCount ?? data.hnCount ?? 0;
        const LC = data.lastFf ? introEventCfg('ff') : C;   // společný balíček událostí
        const cards = gameScene?.cache.json.get(LC.json) || [];
        const last = cards.find(c => c.key === LC.lastKey);
        const tex = last ? LC.pre + last.art : null;
        _introState[which + 'Total'] = count;
        if (!gameScene || !tex) {
            _introState[which + 'Count'] = Math.max(0, count - 1);
            _introState[which + 'AsideTex'] = tex;
            renderUI();
        } else {
            // Karta z balíčku odchází HNED se startem letu (jinak by rub zůstal ležet pod ní).
            _introState[which + 'Count'] = Math.max(0, count - 1);
            renderUI();
            _introAnimCardFlip(C.deck.x, C.deck.y, C.aside.x, C.aside.y,
                C.back, tex, 620,
                () => { if (_introState) { _introState[which + 'AsideTex'] = tex; renderUI(); } },
                0, 0.30);
        }
    }

    // 2. beat: šerif zamíchá zbytek balíčku událostí odděleně od hracích karet. Odložená
    // karta leží po celou dobu vedle (aby bylo vidět, že se nemíchá).
    else if (sub === 'shuffle_highnoon' || sub === 'shuffle_fistful' || sub === 'shuffle_wws') {
        const which = sub === 'shuffle_fistful' ? 'ff' : sub === 'shuffle_wws' ? 'wws' : 'hn';
        const C = introEventCfg(which);
        const count = data.wwsCount ?? data.ffCount ?? data.hnCount ?? 0;
        _introState[which + 'Count'] = 0;        // hromádku zastupuje míchací animace
        _introState[which + 'Total'] = count;
        _introShuffleDeck(sub, C.deck, C.back, Math.max(1, count - 1),   // bez odložené karty
            () => { _introState[which + 'Count'] = Math.max(0, (_introState[which + 'Total'] || 1) - 1); });
        renderUI();
    }

    // 3. beat: odložená karta se překlopí na rub a sjede pod zamíchanou hromádku (bude se
    // líznout jako poslední). Od téhle chvíle má balíček plný počet karet.
    else if (sub === 'highnoon_bottom' || sub === 'fistful_bottom' || sub === 'wws_bottom') {
        const which = sub === 'fistful_bottom' ? 'ff' : sub === 'wws_bottom' ? 'wws' : 'hn';
        const C = introEventCfg(which);
        const tex = _introState?.[which + 'AsideTex'];
        _introState[which + 'AsideTex'] = null;
        const _hnBottomDone = () => {
            if (!_introState) return;
            _introState[which + 'Count'] = _introState[which + 'Total'] || 0;
            renderUI();
        };
        if (gameScene && tex) {
            // Karta patří na SPODEK balíčku (líže se jako poslední), takže se ve dvou
            // krocích: 1) překlopí se na rub a doletí POD hromádku, 2) zespodu se do ní
            // zasune s hloubkou POD statickými vrstvami. Bez druhého kroku dosedala
            // rovnou na místo balíčku s depth 800 (tj. nad hromádkou) a vypadalo to,
            // že ji šerif dává navrch.
            // Doletí ÚPLNĚ pod balíček – karta je 150 px vysoká (0,30 × 500), takže se
            // s hromádkou nesmí krýt ani horním okrajem, jinak to vypadá, že ji šerif
            // dává doprostřed. Teprve odtud se do balíčku zespodu zasune.
            const underY = C.deck.y + 500 * 0.30 + 24;
            _introAnimCardFlip(C.aside.x, C.aside.y, C.deck.x, underY,
                tex, C.back, 560,
                () => {
                    if (!gameScene) { _hnBottomDone(); return; }
                    const hnTex = gameScene.textures.exists(C.back) ? C.back : 'card_back';
                    // depth 5 = pod statickou hromádkou (_drawIntroStack kreslí od depth 10).
                    const sp = gameScene.add.image(C.deck.x, underY, hnTex)
                        .setScale(0.30).setDepth(5);
                    if (gameScene.introSprites) gameScene.introSprites.add(sp);
                    gameScene.tweens.add({
                        targets: sp, y: C.deck.y + 1.5, duration: 540, ease: 'Cubic.easeInOut',
                        onComplete: () => { if (sp.active) sp.destroy(); _hnBottomDone(); }
                    });
                },
                0, 0.30);   // odložená karta už je ve velikosti balíčku – žádné zmenšování
        } else if (_introState) {
            _introState[which + 'Count'] = _introState[which + 'Total'] || 0;
        }
        renderUI();
    }

    else if (sub === 'deal_cards') {
        _introState.dealCardOrder = data.order;
        renderUI();
    }

    else if (sub === 'deal_cards_to') {
        const toIdx = data.toPlayerIdx;
        const myIdx = data.myIndex ?? myIndex;
        const isLast = data.isLast === true;

        // Když dostávám karty já, nech vizuálně fade-in objevit Colt .45 (výchozí
        // zbraň) na své herní pozici – aby tam plynule navázal reálný render.
        if (toIdx === myIdx && _introState && !_introState.coltShown
            && gameScene && gameScene.textures.exists('colt_.45')) {
            _introState.coltShown = true;
            // Shodné s herním renderem (drawMyArea): první slot stolu = roleX − boardCardW.
            const _cp = _introColtPos();
            const coltScale = _cp.scale;
            const coltX = _cp.x;   // 723
            const coltY = _cp.y;   // 970
            const colt = gameScene.add.image(coltX, coltY, 'colt_.45')
                .setScale(coltScale).setAlpha(0).setDepth(24);
            if (gameScene.introSprites) gameScene.introSprites.add(colt);
            gameScene.tweens.add({
                targets: colt, alpha: 1, duration: 500, ease: 'Power2',
                onComplete: () => {
                    if (colt?.active) colt.destroy();
                    if (_introState) _introState.placedCards.push(
                        { tex: 'colt_.45', x: coltX, y: coltY, scale: coltScale, depth: 24,
                          key: 'colt', rl: { kind: 'colt' } }
                    );
                    renderUI();
                }
            });
        }

        for (let i = 0; i < data.count; i++) {
            setTimeout(() => {
                if (!_introState) return;
                // Karta letí přesně tam, kde bude v reálné hře, a tam zůstane.
                const rest = _introDealRestPos(toIdx, myIdx, _introState.playerCount, i, data.count);
                // Moje karty letí rubem a na dolet se PŘEKLOPÍ na líc (vidím co mám,
                // ve správném pořadí); ostatním zůstávají rubem (tajná ruka).
                const place = (tex) => () => {
                    if (_introState) _introState.placedCards.push(
                        { tex, x: rest.x, y: rest.y, scale: rest.scale, angle: rest.angle, depth: 24,
                          rl: { kind: 'hand', idx: toIdx, slot: i, count: data.count } }
                    );
                    renderUI();
                };
                // Karta vzlétá ve velikosti balíčku a za letu doroste/zmenší se na
                // velikost ruky příjemce (na mobilu je moje ruka větší a vějíř soupeře
                // menší než balíček – bez toho karta „poskočila" hned na startu).
                const dealFrom = currentLayout().scaleDeck;
                if (toIdx === myIdx) {
                    const cid = _introState.myHandCards?.[i];
                    const faceTex = (cid !== undefined && gameScene.textures.exists('card_' + cid))
                        ? 'card_' + cid : 'card_back';
                    _introAnimCardFlip(INTRO_PLAY_DECK.x, INTRO_PLAY_DECK.y, rest.x, rest.y,
                        'card_back', faceTex, 320, place(faceTex), rest.angle, rest.scale,
                        { startScale: dealFrom, endScale: rest.scale });
                } else {
                    _introAnimCard(INTRO_PLAY_DECK.x, INTRO_PLAY_DECK.y, rest.x, rest.y,
                        'card_back', 320, place('card_back'), rest.angle, rest.scale, dealFrom);
                }
                _introState.deckCount = Math.max(0, (_introState?.deckCount ?? 0) - 1);
                renderUI();
                if (isLast && i === data.count - 1) {
                    setTimeout(() => {
                        if (!gameScene || !_introState) return;
                        // Přesuň CELÝ balíček (stejná velikost 0.30) na herní pozici.
                        // Statický intro balíček schováme (deckMoving) a nahradíme
                        // pohyblivým stackem, který na herní pozici PARKUJE až do 'done'
                        // (nedestruujeme ho → žádné prázdné místo). INTRO_PLAY_DECK i
                        // herní balíček mají y=540, takže jde jen o vodorovný posun.
                        _introState.deckMoving = true;
                        const _deckN = _introState.deckCount || 0;
                        const layers = shuffleLayers(_deckN);
                        const pxPerCard = INTRO_PILE_PX;   // tenčí hromádka jako herní/intro balíček
                        // Vrch se počítá ze SKUTEČNÉHO počtu (jako drawDrawPiles) – jinak
                        // by balíček s rozšířeními (>80 karet) po přechodu do hry poskočil.
                        const topY = _introStackTopY(INTRO_PLAY_DECK.y, _deckN);
                        const movers = [];
                        for (let k = layers - 1; k >= 0; k--) {
                            // Nejvyšší karta (k=0) navrchu – shodně se statickým balíčkem.
                            const img = gameScene.add.image(
                                INTRO_PLAY_DECK.x, topY + k * pxPerCard, 'card_back')
                                .setScale(0.30).setDepth(100 + (layers - 1 - k));
                            if (gameScene.introSprites) gameScene.introSprites.add(img);
                            movers.push(img);
                        }
                        // Balíčky událostí (High Noon, Fistful of Cards, Divoký západ) jedou
                        // na své herní pozice zároveň s hracím balíčkem. Při obou zapnutých rozšířeních
                        // se srovnají nad sebe, takže se mění i y (eventSlot v game.js).
                        // `on` se bere z intro počtů: stav hry ještě žádné karty nemá.
                        const _evOn = { hn: (_introState.hnCount || 0) > 0,
                                        ff: (_introState.ffCount || 0) > 0,
                                        wws: (_introState.wwsCount || 0) > 0 };
                        // Balíček vybavení (Zlatá horečka) jede stejně, jen má vlastní slot.
                        const slotFor = (which) => {
                            if (which !== 'gear') return eventSlot(which, _evOn);
                            const g = gearDeckSlot();
                            return { deckX: g.x, y: g.y };
                        };
                        const evMovers = (which, from, count, texKey) => {
                            const n = count || 0;
                            const layers = n > 0 ? shuffleLayers(n) : 0;
                            const slot = layers > 0 ? slotFor(which) : null;
                            if (!slot) return;
                            _introState[which + 'Moving'] = true;
                            const topY = _introStackTopY(from.y, n);
                            const tex = gameScene.textures.exists(texKey) ? texKey : 'card_back';
                            const sprites = [];
                            for (let k = layers - 1; k >= 0; k--) {
                                const img = gameScene.add.image(from.x, topY + k * pxPerCard, tex)
                                    .setScale(0.30).setDepth(100 + (layers - 1 - k));
                                if (gameScene.introSprites) gameScene.introSprites.add(img);
                                sprites.push(img);
                            }
                            // y relativně: každá vrstva hromádky má vlastní výšku.
                            gameScene.tweens.add({
                                targets: sprites, x: slot.deckX, y: `+=${slot.y - from.y}`,
                                duration: 600, ease: 'Power2.easeInOut'
                            });
                        };
                        evMovers('hn', INTRO_HN_DECK, _introState.hnCount, 'hn_back');
                        evMovers('ff', INTRO_FF_DECK, _introState.ffCount, 'ff_back');
                        evMovers('wws', INTRO_WWS_DECK, _introState.wwsCount, 'wws_back');
                        // Na celém stole už balíček vybavení na svém místě leží.
                        if (!currentLayout().shopBand)
                            evMovers('gear', INTRO_GEAR_DECK, _introState.gearCount, 'zh_back');
                        _introGtrDecksAway();
                        renderUI(); // skryje statický intro balíček
                        gameScene.tweens.add({
                            targets: movers, x: DECK_X,
                            duration: 600, ease: 'Power2.easeInOut'
                        });
                    }, 350);
                }
            }, i * (data.gap ?? 200));
        }
    }

    else if (sub === 'done') {
        // Deska se vykreslí až s room_update, který jde frontou animací – kdyby se
        // zaparkované intro sprity (balíčky na herní pozici) uklidily hned, byla by
        // mezi tím na jejich místě díra a přechod do hry viditelně blikl. Leží přesně
        // tam, kam je kreslí deska, takže se o pár set ms navíc nic nepozná.
        _introState = null;
        const _tok = ++App.introDoneToken;
        setTimeout(() => { if (App.introDoneToken === _tok) _clearIntroSprites(); }, 600);
    }
});

socket.on('intro_role', (data) => {
    if (!_introState) return;
    _introState.myRole = data.role;
    // Karta role letí z balíčku, překlopí se a zvětší doprostřed (reveal).
    _startRoleRevealFlip();
    renderUI();
});

// Soukromá ID mojich karet – přijde s rozdáváním, ať je vidím lícem ve správném pořadí
socket.on('intro_my_cards', (data) => {
    if (!_introState) return;
    _introState.myHandCards = data.cards || [];
});

socket.on('intro_chars', (data) => {
    if (!_introState) return;
    // Ulozit karty hned, ale UI zobrazit az kdyz dolet i druha karta.
    // Rozdavaji se 2 karty: prvni let 380ms, druha s odstupem 200ms (+380ms let)
    // => konec animace v case 580ms. 620ms dava maly buffer.
    _introState.myCharChoices = data.charChoices;
    // Karty postav letí z balíčku, překlopí se a zvětší na výběrové pozice (reveal);
    // klikací jsou až po doletu (charChoicesRevealed). Během letu běží normální scéna.
    _startCharChoicesFlip();
    renderUI();
});



// ── CINEMATIKA VYŘAZENÍ HRÁČE ─────────────────────────────────────────────────
// Celý sled a jeho časování je v core/deathAnim.js (sdílené se serverem, který o tu
// dobu pozdrží boty – nikdo nesmí hrát „přes" odhalení role).
// Pozice odletu zachytíme HNED na začátku: stav je v tu chvíli ještě „živý"
// (card_animation dorazí před room_update a fronta animací ho drží až do konce
// sekvence), takže karty odlétají přesně z míst, kde ležely. Pořadí odhozu: modré od
// nejnovější po nejstarší, zbraň jako poslední modrá (jen Colt → rozplyne se na
// místě), pak karty z ruky od nejvyššího slotu.
const _DEATH_STAGGER = DEATH_ANIM.staggerMs;

// Úhel a velikost, pod kterými jsou karty daného hráče vykreslené (viz drawOpponents):
// já/spodní 0°/0.36, vlevo 90°, nahoře 180°, vpravo −90°; soupeři 0.27. Aby odhoz při
// smrti letěl a dosedal stejně jako běžný odhoz (z orientace hráče do 0°, na velikost 0.3).
function _renderSideAngle(playerIdx) {
    const view = myIndex === null ? 0 : myIndex;
    if (playerIdx === view) return 0;
    const total = state.players.length;
    const diff = (playerIdx - view + total) % total;
    const side = getOpponentAnchors(total)[diff - 1]?.side;
    return side === 'left' ? 90 : side === 'right' ? -90 : side === 'top' ? 180 : 0;
}
function _renderSideScale(playerIdx) {
    const L = currentLayout();
    // Divák: spodního hráče kreslí drawSpectatorPlayer menší (specScale) než vlastní
    // zónu hráče u stolu – karta by jinak dosedla velká a pak skočila (bug 77).
    if (myIndex === null && playerIdx === 0) return L.specScale;
    return (playerIdx === (myIndex === null ? 0 : myIndex))
        ? L.scaleMe : oppScale(L, (state?.players?.length || 2) - 1);
}
// Karta v RUCE daného hráče. Na desktopu vychází stejně jako _renderSideScale (vějíř
// má měřítko vyložených karet), u kompaktní řady soupeřů na mobilu je vějíř menší.
function _renderHandScale(playerIdx) {
    const L = currentLayout();
    if (myIndex === null && playerIdx === 0) return L.specScale;   // divák – viz _renderSideScale
    return handCardScale(L, (state?.players?.length || 2) - 1,
        playerIdx === (myIndex === null ? 0 : myIndex));
}

function _deathCardSeq(pid, blue, weapon, hand, gear = []) {
    const hasW = !!weapon;
    const seq = [];
    // Zlatá horečka: vybavení leží na KONCI pásu (za modrými a dvojicí Greygoryho), takže
    // odchází první – odzadu jako modré. Neletí do odhozu, ale pod balíček vybavení
    // (_flyGearUnderDeck). Skrývá se vlastním klíčem, ID vybavení s hracími kartami nesdílí.
    for (let g = gear.length - 1; g >= 0; g--) {
        seq.push({ kind: 'gear', id: gear[g].id, effect: gear[g].effect, hideKey: 'gear:' + gear[g].id,
                   from: getGearCardPos(pid, g) });
    }
    // Slot 0 na MÉM stole drží zbraň, a když žádnou nemám, výchozí Colt .45 (drawMyArea);
    // soupeři Colt nekreslí, takže bez zbraně jim modré začínají hned na slotu 0.
    const _selfView = pid === (myIndex === null ? 0 : myIndex);
    const _blueBase = (_selfView || hasW) ? 1 : 0;
    for (let k = blue.length - 1; k >= 0; k--) {
        seq.push({ kind: 'blue', id: blue[k].id, from: getBoardCardPos(pid, _blueBase + k) });
    }
    if (hasW) seq.push({ kind: 'weapon', id: weapon.id, from: getBoardCardPos(pid, 0) });
    else      seq.push({ kind: 'colt',   id: null,      from: getBoardCardPos(pid, 0) });
    for (let h = hand.length - 1; h >= 0; h--) {
        seq.push({ kind: 'hand', id: hand[h].id, slot: h, from: getHandSlotPos(pid, h, hand.length) });
    }
    return seq;
}

// Karta se ve chvíli, kdy ji zvedne animace, přestane u hráče kreslit – ale její
// místo zůstane obsazené, takže se ruka ani stůl pod ní nepřeskládají. Modré/zbraň
// se skrývají podle ID (stejná cesta jako u Paniky/Cat Balou), karty z ruky podle
// SLOTU (ruby soupeřů žádné ID nemají). Colt .45 nemá ID → vlastní klíč '_colt'.
function _deathHideSource(pid, it) {
    if (it.kind === 'gear') {
        App.stealHideIds.add(it.hideKey);
    } else if (it.kind === 'hand') {
        (App.deathHandHide[pid] || (App.deathHandHide[pid] = new Set())).add(it.slot);
    } else if (it.kind === 'colt') {
        // Colt .45 kreslí jen drawMyArea, tedy VÝHRADNĚ na mém místě. `stealHideIds` je
        // společná pro celou desku, takže při smrti soupeře bez zbraně schovávala MŮJ
        // Colt (na pár vteřin zmizel, než cinematiku uklidil _deathSeqCleanup).
        if (myIndex !== null && pid === myIndex) App.stealHideIds.add('_colt');
    } else if (it.id != null) {
        App.stealHideIds.add(it.id);
    }
}

// Po dojezdu cinematiky ukliď všechno, čím jsme si drželi „mezistav" umírajícího
// hráče. Od téhle chvíle ho kreslí normální stav (mrtvý, s odhalenou rolí).
function _deathSeqCleanup(pid, seq) {
    delete App.deathSeq[pid];
    delete App.deathHandHide[pid];
    App.stealHideIds.delete('_colt');
    seq.forEach(it => { if (it.id != null) App.stealHideIds.delete(it.hideKey || it.id); });
    if (gameScene) renderUI();
}

function _fadeOutColt(pos) {
    if (!gameScene) return;
    const spr = gameScene.add.image(pos.x, pos.y, 'colt_.45').setScale(0.4).setDepth(800).setAlpha(0.97);
    gameScene.tweens.add({ targets: spr, alpha: 0, duration: 400, ease: 'Quad.easeIn',
        onComplete: () => { if (spr.active) spr.destroy(); } });
}

// Jeden let do odhozu: já vidím vše lícem, modré vidí lícem všichni (bez otáčení),
// karty z ruky se ostatním za letu odhalí (rub→líc).
function _deathFlyToDiscard(it, o) {
    const { isMine, ang, discard } = o;
    const sc = it.kind === 'hand' ? o.scHand : o.sc;   // z vějíře ruky vs. ze stolu
    // Kartu na vrcholu odhozu odkryj AŽ když už opravdu je ve stavu odhozu, a letící
    // sprite do té chvíle drž na místě (holdUntil) – jinak po jeho zániku problikne
    // předchozí vrchní karta, než dorazí room_update (dřív se odkrývalo dávkově pozdě).
    const reveal = () => { if (it.id != null) { App.deathDiscardHideIds.delete(it.id); if (gameScene) renderUI(); } };
    // Velká vlaková loupež: vagon do odhozu nejde, zasune se rovnou pod balíček vagonů.
    if (gtrIsRailcarId(it.id)) { gtrFlyUnder(it.id, it.from, { ang, sc }, reveal); return; }
    const hold = () => (state?.deck?.discardPile || []).some(c => c.id === it.id);
    // Sacagaway (Divoký západ): ruka vyřazeného byla odkrytá, takže se karty do odhozu
    // jen srovnají – odhalovat není co.
    if (isMine || it.kind !== 'hand' || handsOpen()) {
        // Znám líc (moje karty / veřejné modré+zbraň) → jen letí do odhozu,
        // z orientace hráče do 0° a z velikosti na stole (0.36/0.27) na 0.3.
        // exactAngle: karta letí LÍCEM nahoru, takže 0° ≠ 180° – u protějšího hráče by ji
        // nearestCardAngle „srovnal" na 180° (rotace by se vůbec nespustila) a modré karty
        // (typicky Vězení) by dosedly do odhozu vzhůru nohama.
        animateCard(it.from.x, it.from.y, discard.x, discard.y, getCardTex(it.id), 380, reveal,
            { startAngle: ang, endAngle: 0, exactAngle: true, startScale: sc, endScale: 0.3, holdUntil: hold });
    } else {
        // Cizí karta z ruky se za letu odhalí (rub→líc) – stejně jako běžný odhoz z ruky.
        animateCardFlip(it.from.x, it.from.y, discard.x, discard.y, 'card_back', getCardTex(it.id),
            { flip: true, startAngle: ang, endAngle: 0, startScale: sc, endScale: 0.3, duration: 400, onComplete: reveal, holdUntil: hold });
    }
}

// ── Zlatá horečka: karta vybavení odchází pod balíček vybavení ───────────────
// „…se odhodí na spodek balíčku vybavení lícem vzhůru." Z hromádky je na stole vidět jen
// rub (drawGearPile), takže karta doletí lícem nahoru k balíčku ze strany, odkud jde,
// a zasune se POD něj. „Pod" dělá dočasný kryt: kopie vrchního rubu nad letící kartou,
// na pixel tam, kde leží skutečný (ten je v hloubce 0, letící karta v 800).
// Délka (GEAR_ANIM v core/goldRushAnim.js) se vejde do rozestupu cinematiky vyřazení –
// vybavení v ní letí jako první, takže nic nepřečnívá. Týmž pohybem odchází pod balíček
// i použitá hnědá karta po nákupu (playGearAcquire).
function _gearPileTopY(slot) {
    // Vrchní rub hromádky leží o kousek výš než střed slotu (drawGearPile, 0.25 px/kartu).
    const left = (state?.gearDeck?.length || 0) + (state?.gearPile?.length || 0);
    return slot.y - (Math.max(1, Math.min(left, 40)) - 1) * 0.25 / 2;
}
function _gearFaceTex(effect) {
    return gameScene && gameScene.textures.exists('zh_' + effect) ? 'zh_' + effect : gearBackTex();
}
function _flyGearUnderDeck(it, o, onDone) {
    const slot = gearDeckSlot();
    _flyUnderPile(_gearFaceTex(it.effect), it.from,
        { x: slot.x, y: _gearPileTopY(slot), scale: slot.scale, back: gearBackTex() },
        { ...o, flyMs: GEAR_ANIM.underFlyMs, slideMs: GEAR_ANIM.underSlideMs }, onDone);
}
// Společný pohyb „karta pod balíček" (vybavení i vagony, view/train.js gtrFlyUnder):
// `pile` = { x, y, scale, back } – vrch hromádky a její rub (null = hromádka není
// nakreslená, karta v ní jen zmizí). `o` = { ang, sc, flyMs, slideMs, holdUntil }.
function _flyUnderPile(tex, src, pile, o, onDone) {
    const done = () => { if (onDone) onDone(); };
    if (!gameScene) { done(); return; }
    const end = pile.scale, topY = pile.y;
    const dx = src.x - pile.x, dy = src.y - topY;
    const len = Math.hypot(dx, dy) || 1;
    const reach = 500 * end * 0.85;
    const near = { x: pile.x + dx / len * reach, y: topY + dy / len * reach };
    const startAngle = o.ang || 0;
    const spr = gameScene.add.image(src.x, src.y, tex)
        .setScale(o.sc || end).setAngle(startAngle).setDepth(800).setAlpha(0.97);
    gameScene.tweens.add({
        targets: spr, x: near.x, y: near.y, scaleX: end, scaleY: end,
        angle: nearestAngle360(startAngle, 0), duration: o.flyMs, ease: 'Power2',
        onComplete: () => {
            if (!spr.active || !gameScene) { done(); return; }
            const cover = pile.back ? gameScene.add.image(pile.x, topY, pile.back).setScale(end).setDepth(801) : null;
            gameScene.tweens.add({
                targets: spr, x: pile.x, y: topY, duration: o.slideMs, ease: 'Sine.easeInOut',
                onComplete: () => holdThenFinish(spr, o.holdUntil, () => {
                    if (spr.active) spr.destroy();
                    if (cover && cover.active) cover.destroy();
                    done();
                }),
            });
        },
    });
}

// Smrt s Vulture Samem → karty letí do JEHO ruky (ne do odhozu). Otáčení rub/líc
// podle toho, kdo kartu uvidí v jeho ruce lícem (jen Sam) vs rubem (ostatní):
//  modré – Sam lícem (bez otáčení), já i ostatní líc→rub; karty z ruky – Sam rub→líc,
//  já líc→rub, ostatní zůstávají rubem. Sam má nové karty v ruce zhratované
//  (pendingDrawIds), dokud nedoletí; sprite pak ještě leží na jeho ruce, dokud kartu
//  nepotvrdí stav (ten dorazí až po celé cinematice odhalení role – holdTries).
//
// Každá karta míří na SVŮJ finální slot v Samově vějíři (ne všechny na jeden bod jako
// dřív) – karty se tak u něj vrší jedna po druhé, jak odlétají, místo aby se celý balík
// „objevil naráz" až s příchodem stavu. Zároveň se cestou dotočí z orientace mrtvého do
// orientace Samova místa (u protějšího hráče o 180°) a přeškáluje z jeho velikosti karet
// na Samovu – bez toho karty dosedaly placaté a v cizí velikosti.
// `n` = pořadí PŘENÁŠENÉ karty (Colt .45 se nepřenáší, ten se rozplyne na místě).
function _deathFlyToVulture(it, o, n) {
    const { pid, isMine, isVulture, vid, baseLen, incoming, ang, sc, scHand, holdTries } = o;
    const fc = getCardTex(it.id);
    const endAngle = _renderSideAngle(vid);
    // Velká vlaková loupež: vagon nejde Samovi do ruky, ale rovnou před něj (_gtrTake).
    if (gtrIsRailcarId(it.id)) {
        const at = getBoardCardPos(vid, 1 + (state?.players?.[vid]?.board?.length || 0) + (o.railN = (o.railN || 0) + 1) - 1);
        animateCard(it.from.x, it.from.y, at.x, at.y, fc, 420, null,
            { startAngle: ang, endAngle, exactAngle: true, startScale: sc, endScale: _renderSideScale(vid),
              holdUntil: () => (state?.players?.[vid]?.board || []).some(c => c.id === it.id), holdTries });
        return;
    }
    // Divák kreslí spodního hráče v měřítku specScale – to už _renderHandScale ví (bug 77).
    const endScale = _renderHandScale(vid);
    const startScale = it.kind === 'hand' ? scHand : sc;   // z vějíře ruky vs. ze stolu
    const to = getHandSlotPos(vid, baseLen + n, baseLen + incoming);
    // Karta se u Sama odkryje PŘESNĚ při dosednutí spritu: v jeho ruce už leží (nastavil ji
    // _vultureStageIncoming), jen byla schovaná – Samovi přes pendingDrawIds, ostatním přes
    // oppHandHideCount. Vějíř je proto od začátku rozložený na finální počet.
    const done = () => {
        if (it.id == null) return;
        if (isVulture) App.pendingDrawIds.delete(it.id);
        else if (App.oppHandHideCount) App.oppHandHideCount[vid] = Math.max(0, (App.oppHandHideCount[vid] || 1) - 1);
        renderUI();
    };
    // Sam pozná svou kartu podle ID; ostatní vidí jen rub, takže jim stačí, že Samovi
    // v ruce přibyl odpovídající počet karet (délka ruky je veřejná).
    const hold = isVulture
        ? () => (state?.players?.[vid]?.hand || []).some(c => c.id === it.id)
        : () => (state?.players?.[vid]?.hand?.length || 0) >= baseLen + n + 1;
    const geo = { startAngle: ang, endAngle, startScale, endScale, duration: 420, holdUntil: hold, holdTries };
    // O překlopení rozhoduje JEN to, co vidím na obou koncích letu: karty ze stolu a
    // výzbroje jsou veřejné vždycky, ruka mrtvého i Samova podle redakce (Sacagaway,
    // debug hra, divák hry jen botů → odkryté). Bez toho karta dolétla jako rub do ruky,
    // kterou deska kreslí lícem, a s příchodem stavu se „insta" překlopila.
    const srcFace = it.kind !== 'hand' || isMine || handFaceUp(pid);
    const dstFace = handFaceUp(vid);
    if (srcFace && dstFace) {
        animateCard(it.from.x, it.from.y, to.x, to.y, fc, 420, done, { ...geo, exactAngle: true });
    } else if (!srcFace && dstFace) {
        animateCardFlip(it.from.x, it.from.y, to.x, to.y, 'card_back', fc, { ...geo, flip: true, onComplete: done });
    } else if (srcFace && !dstFace) {
        animateCardFlip(it.from.x, it.from.y, to.x, to.y, 'card_back', fc, { ...geo, flip: true, reverse: true, onComplete: done });
    } else {
        // Cizí rub → cizí rub: jen doletí a dotočí se do Samovy orientace (exactAngle,
        // ať se u protějšího hráče opravdu otočí a nesrovná se na 0°).
        animateCard(it.from.x, it.from.y, to.x, to.y, 'card_back', 420, done, { ...geo, exactAngle: true });
    }
}

// Sam si karty vyřazeného BERE: vlož mu je do ruky hned na začátku cinematiky, ale drž je
// skryté, dokud k němu jedna po druhé nedoletí. Bez toho mířily letící karty na sloty
// FINÁLNÍHO vějíře, zatímco se ruka pořád kreslila po starém (o karty kratší) – dosedly
// tak namačkané na sebe (vypadaly „nějak divně malé") a do pořádného vějíře se srovnaly
// až s příchodem stavu na konci cinematiky.
function _vultureStageIncoming(pid, flyCtx, seq) {
    const vid = flyCtx.vid;
    const hand = state?.players?.[vid]?.hand;
    const dead = state?.players?.[pid];
    // Skutečné objekty karet (ne jen ID) – po odkrytí je ruka normálně vykreslí.
    const cardOf = (id) => dead?.hand?.find(c => c.id === id) || dead?.board?.find(c => c.id === id)
                        || (dead?.weapon?.id === id ? dead.weapon : null) || { id };
    // PŘESNĚ v tom pořadí, v jakém je Samovi do ruky přidávají pravidla (handlePlayerDeath
    // v logic/combat.js): ruka mrtvého, pak jeho stůl, nakonec zbraň. `seq` je pořadí LETU
    // (modré odzadu → zbraň → ruka odzadu), což je něco jiného. Kdyby se stagovalo podle
    // něj, po doletu by se ruka srovnala do jiného pořadí, než v jakém dorazí stav –
    // a Samovi by se na konci cinematiky (přesně když dosedá karta role) karty ve vějíři
    // viditelně přeházely.
    const rev = (k) => seq.filter(it => it.kind === k).reverse();
    const inOrder = [...rev('hand'), ...rev('blue'), ...seq.filter(it => it.kind === 'weapon')];
    // Do CIZÍ (skryté) ruky se stage-uje placeholder bez ID – přesně to, co pošle redakce
    // (HIDDEN_CARD v server/rooms.js). Se skutečnou kartou by ji deska nakreslila lícem
    // (drawHandCard kreslí líc podle ID), takže by Samovi karty po dosednutí ležely
    // odkryté a s příchodem stavu na konci cinematiky by se „insta" překlopily na rub.
    const faceUp = handFaceUp(vid);
    flyCtx.slotOf = {};
    let staged = 0;
    inOrder.forEach(it => {
        if (it.id == null || gtrIsRailcarId(it.id)) return;   // vagon jde na stůl, ne do ruky
        flyCtx.slotOf[it.id] = staged;
        if (flyCtx.isVulture) App.pendingDrawIds.add(it.id);
        if (!hand || hand.some(c => c.id === it.id)) return;
        hand.push(faceUp ? cardOf(it.id) : { id: null, _placeholder: true });
        staged++;
    });
    if (!flyCtx.isVulture && staged) {
        App.oppHandHideCount = App.oppHandHideCount || {};
        App.oppHandHideCount[vid] = (App.oppHandHideCount[vid] || 0) + staged;
    }
}

// ── Odhalení role uprostřed obrazovky ────────────────────────────────────────
// Rubová karta role vyletí zpoza okraje stolu u mrtvého hráče doprostřed jako VELKÁ
// karta (stejná velikost jako reveal role v intru), chvíli je vidět rubem, překlopí
// se (= odhalení, co to bylo za hráče), zůstane všem na očích a nakonec se zmenší
// a odletí na své místo vedle mrtvého. Sprite žije MIMO cardsSprites (přežije
// překreslení desky) a nad všemi kartami. Textury rolí bere z RoleImages (game.js).

// Odkud karta vyletí: zpoza okraje jeviště u mrtvého hráče (tedy mimo viditelnou
// plochu i při širším poměru stran), ať je vidět, že přichází od NĚJ.
function _deathRoleStartPos(pid) {
    const view = myIndex === null ? 0 : myIndex;
    const total = state?.players?.length || 0;
    const anchor = pid === view ? null : getOpponentAnchors(total)[((pid - view + total) % total) - 1];
    if (!anchor) return { x: 960, y: stageBottom() + 320 };   // spodní hráč (já / divákova nula)
    if (anchor.side === 'left')  return { x: stageLeft() - 280, y: anchor.y };
    if (anchor.side === 'right') return { x: stageRight() + 280, y: anchor.y };
    return { x: anchor.x, y: stageTop() - 320 };               // 'top'
}

// Velikost, ve které karta role u hráče leží.
function _deathRoleEndScale(pid) {
    return _renderSideScale(pid);   // divákova nula = specScale (bug 77)
}

// `role` chodí v datech animace, ne ze stavu: stav se aplikuje až ZA celou cinematikou
// (fronta animací), takže tady je vyřazený hráč ještě „živý" a jeho roli server ve stavu
// schovává (redactState v server/rooms.js). Fallback na stav drží starší cesty a debug hru.
function _deathRoleReveal(pid, onDone, role) {
    const player = state?.players?.[pid];
    if (!gameScene || !player) { if (onDone) onDone(); return; }
    const D = DEATH_ANIM;
    const BIG = 0.80, CX = 960, CY = 480;
    const from = _deathRoleStartPos(pid);
    const startAngle = _renderSideAngle(pid);
    const faceTex = RoleImages[role || player.role] || 'role_001';
    const spr = gameScene.add.image(from.x, from.y, 'role_card_back')
        .setScale(oppScale(currentLayout(), (state?.players?.length || 2) - 1))
        .setAngle(startAngle).setDepth(900).setAlpha(0.97);
    const finish = () => { if (spr.active) spr.destroy(); if (onDone) onDone(); };

    // 1) nálet doprostřed: cestou se zvětší a dotočí do čitelné polohy. Otáčení bez
    //    180° symetrie (nearestAngle360) – od horního hráče se musí opravdu otočit.
    gameScene.tweens.add({ targets: spr, x: CX, y: CY, duration: D.flyMs, ease: 'Power2' });
    gameScene.tweens.add({ targets: spr, scaleX: BIG, scaleY: BIG, duration: D.flyMs, ease: 'Power2' });
    if (startAngle !== 0) {
        gameScene.tweens.add({ targets: spr, angle: nearestAngle360(startAngle, 0), duration: D.flyMs, ease: 'Power2' });
    }

    // 2) rub chvíli drží, pak překlopení rub→líc (scaleX na nulu, výměna textury, zpět).
    gameScene.time.delayedCall(D.flyMs + D.holdBackMs, () => {
        if (!spr.active) return;
        gameScene.tweens.add({
            targets: spr, scaleX: 0, duration: D.flipMs / 2, ease: 'Sine.easeIn',
            onComplete: () => {
                if (!spr.active) return;
                spr.setTexture(faceTex);
                gameScene.tweens.add({ targets: spr, scaleX: BIG, duration: D.flipMs / 2, ease: 'Sine.easeOut' });
            }
        });
    });

    // 3) odhalená role zůstane všem na očích, pak se zmenší a odletí na své místo.
    gameScene.time.delayedCall(D.flyMs + D.holdBackMs + D.flipMs + D.holdFaceMs, () => {
        if (!spr.active) { if (onDone) onDone(); return; }
        const to = getDeadRoleCardPos(pid);
        const end = _deathRoleEndScale(pid);
        gameScene.tweens.add({ targets: spr, x: to.x, y: to.y, duration: D.toSlotMs, ease: 'Power2', onComplete: finish });
        gameScene.tweens.add({ targets: spr, scaleX: end, scaleY: end, duration: D.toSlotMs, ease: 'Power2' });
        if (startAngle !== 0) {
            gameScene.tweens.add({ targets: spr, angle: nearestAngle360(0, startAngle), duration: D.toSlotMs, ease: 'Power2' });
        }
    });
}

// ── Celá cinematika vyřazení (sled a časování viz core/deathAnim.js) ─────────
function playDeathSequence(data) {
    const isVulture = data.type === 'vulture_sam_steal';
    const pid = isVulture ? data.fromPlayerIdx : data.playerIdx;
    const p = state?.players?.[pid];
    if (!gameScene || !p) return;
    const isMine = pid === myIndex;   // umírám já → odhalení role nevidím, jen čekám

    // Pozice/orientace zachyť TEĎ, dokud je stav ještě „živý" (viz komentář výše).
    const seq = _deathCardSeq(pid, data.blue || [], data.weapon || null, data.hand || [], data.gear || []);
    // Šerifovu roli zná celý stůl od začátku → neodhaluje se. Sekvence končí odhozením
    // karet (pak už jen doběhne hra). Ve hře pro 3 (Město duchů) leží lícem nahoru role
    // všech, takže se neodhaluje nikdo. Server počítá stejně (server/anim.js).
    const skipReveal = !!state?.mode3p || (data.role || p.role) === 'Sheriff';
    const T = deathAnimTimeline(seq.length, skipReveal);
    // Vulture Sam: karty míří na FINÁLNÍ sloty jeho vějíře, takže potřebujeme, kolik jich
    // v ruce má teď (baseLen) a kolik jich přiletí (incoming – Colt .45 se nepřenáší).
    const flyCtx = isVulture
        ? { pid, isMine, isVulture: data.toPlayerIdx === myIndex, vid: data.toPlayerIdx,
            ang: _renderSideAngle(pid), sc: _renderSideScale(pid), scHand: _renderHandScale(pid),
            baseLen: state?.players?.[data.toPlayerIdx]?.hand?.length ?? 0,
            incoming: seq.filter(s => s.kind !== 'colt' && s.kind !== 'gear' && !gtrIsRailcarId(s.id)).length,
            holdTries: Math.ceil(T.total / 16) }
        : { isMine, ang: _renderSideAngle(pid), sc: _renderSideScale(pid),
            scHand: _renderHandScale(pid), discard: discardTopPos() };

    // Po celou sekvenci nikdo nehraje: klik je zamčený, nový stav čeká ve frontě
    // animací a boti stojí na serveru (room._deathBlockUntil).
    App.blockInput = true;
    App.deathSeq[pid] = 'dying';
    App.deathHandHide[pid] = new Set();
    if (isVulture) _vultureStageIncoming(pid, flyCtx, seq);
    else seq.forEach(it => { if (it.id != null && it.kind !== 'gear') App.deathDiscardHideIds.add(it.id); });

    // 1) Postava klesne po kartě životů na nulu – stejný posun jako u každého zásahu.
    App.healthAnims[pid] = { fromHealth: Math.max(1, p.health) };
    p.health = 0;
    renderUI();

    // 2) Po pauze odlétají karty jedna po druhé a KAŽDÁ u hráče zmizí ve chvíli, kdy
    //    ji zvedne animace (ne až všechny naráz s novým stavem).
    // `moved` = pořadí PŘENÁŠENÉ karty (Colt .45 se nepřenáší) → slot v Samově vějíři.
    let moved = 0;
    seq.forEach((it, k) => {
        // U Sama je slot ve vějíři daný POŘADÍM VE STAVU (flyCtx.slotOf), ne pořadím letu –
        // jinak by se ruka po příchodu stavu přeskládala (viz _vultureStageIncoming).
        const myMoved = (it.kind === 'colt' || it.kind === 'gear' || gtrIsRailcarId(it.id)) ? -1
                      : (isVulture ? (flyCtx.slotOf?.[it.id] ?? moved++) : moved++);
        setTimeout(() => {
            if (!gameScene) return;
            App.deathSeq[pid] = 'discarding';
            _deathHideSource(pid, it);
            renderUI();
            if (it.kind === 'colt') { if (isMine) _fadeOutColt(it.from); return; }
            // Vybavení Vulture Sam nezískává – i u něj jde pod balíček vybavení.
            if (it.kind === 'gear') { _flyGearUnderDeck(it, flyCtx); return; }
            if (isVulture) _deathFlyToVulture(it, flyCtx, myMoved);
            else _deathFlyToDiscard(it, flyCtx);
        }, T.cards + k * _DEATH_STAGGER);
    });

    // 3) Ruka i stůl jsou prázdné → postava doklouže vedle místa pro kartu role.
    //    Slot je rezervovaný, ale karta v něm ještě není (letí doprostřed obrazovky).
    setTimeout(() => {
        const dp = state?.players?.[pid];
        if (!gameScene || !dp) return;
        dp.hand = [];
        dp.board = [];
        dp.gear = [];
        dp.weapon = { id: -1, name: 'Colt .45', type: 'Zbraň', props: { range: 1 } };
        // Roli zapiš do stavu UŽ TEĎ (chodí v datech animace – ve stavu je do konce
        // cinematiky schovaná, viz redactState). Karta role se v téhle fázi ještě nekreslí
        // (letí doprostřed obrazovky), ale ve chvíli, kdy dosedne na svůj slot, ji deska
        // musí umět nakreslit správně. Bez toho tam do příchodu stavu (o pár set ms
        // později) svítil fallback – tedy bandita, ať měl mrtvý roli jakoukoli.
        if (data.role) dp.role = data.role;
        App.deathSeq[pid] = 'settled';
        delete App.deathHandHide[pid];
        renderUI();
    }, T.settle);

    // 4) Odhalení role všem ostatním (kdo umřel, ten jen čeká). U šerifa odpadá.
    if (!skipReveal) {
        setTimeout(() => {
            if (isMine) return;
            _deathRoleReveal(pid, () => _deathSeqCleanup(pid, seq), data.role);
        }, T.fly);
    }

    // Pojistka: ať se stane cokoli (scéna zmizí, tween se ztratí), po dojezdu sekvence
    // musí být deska zase v normálním stavu – nic skrytého, nic rozanimovaného.
    setTimeout(() => {
        seq.forEach(it => {
            if (it.id == null) return;
            App.deathDiscardHideIds.delete(it.id);
            App.pendingDrawIds.delete(it.id);
        });
        // Karty nastagované Samovi (viz _vultureStageIncoming) musí být odkryté i tehdy,
        // když se některá animace ztratila – jinak by mu ruka zůstala „o karty kratší".
        if (isVulture && !flyCtx.isVulture && App.oppHandHideCount) App.oppHandHideCount[flyCtx.vid] = 0;
        _deathSeqCleanup(pid, seq);
    }, T.total + 150);
}

// ── Dělení karet mezi víc Vulture Samů ───────────────────────────────────────
// Karty mrtvého si rozeberou Samové (Vulture Sam + Vera Custer, která ho kopíruje),
// takže cinematika vyřazení se rozpadne na dva kusy:
//   1) 'vulture_split_death' – postava klesne na nulu, ale KARTY ZŮSTANOU ležet
//      (rozebírají se pak po jedné, každá vlastní animací ragtime_steal),
//   2) 'player_death_reveal' – po rozdělení se místo uklidí a odhalí se role.
function playVultureSplitDeath(data) {
    const pid = data.playerIdx;
    const p = state?.players?.[pid];
    if (!gameScene || !p) return;
    App.blockInput = true;
    App.vultureSplitIdx = pid;      // jeho karty se kreslí dál, karta role ještě ne
    App.deathSeq[pid] = 'dying';
    App.healthAnims[pid] = { fromHealth: Math.max(1, p.health) };
    p.health = 0;
    renderUI();
    // Po poklesu na nulu fázi smrti zase pusť – dál už se jen vybírá (a vybírat může
    // i tenhle klient), takže deska nesmí zůstat zamčená cinematikou.
    setTimeout(() => {
        if (App.deathSeq[pid] === 'dying') delete App.deathSeq[pid];
        if (gameScene) renderUI();
    }, DEATH_ANIM.healthMs + DEATH_ANIM.pauseMs);
}

// Konec dělení: ruka i stůl mrtvého jsou prázdné, postava doklouže k místu pro kartu
// role a role se odhalí (u šerifa se přeskakuje – zná ji celý stůl).
function playDeathRoleReveal(data) {
    const pid = data.playerIdx;
    const p = state?.players?.[pid];
    App.vultureSplitIdx = null;
    if (!gameScene || !p) return;
    const skipReveal = !!state?.mode3p || (data.role || p.role) === 'Sheriff';
    const isMine = pid === myIndex;   // umírám já → odhalení role nevidím, jen čekám
    App.blockInput = true;
    p.hand = [];
    p.board = [];
    p.gear = [];
    p.weapon = { id: -1, name: 'Colt .45', type: 'Zbraň', props: { range: 1 } };
    if (data.role) p.role = data.role;   // viz playDeathSequence: karta role musí dosednout se SPRÁVNOU rolí
    App.deathSeq[pid] = 'settled';
    delete App.deathHandHide[pid];
    renderUI();
    const done = () => { delete App.deathSeq[pid]; if (gameScene) renderUI(); };
    setTimeout(() => {
        if (skipReveal || isMine) { done(); return; }
        _deathRoleReveal(pid, done, data.role);
    }, DEATH_ANIM.settleMs);
}

// ── Šerif zabil pomocníka: přijde o všechny karty ────────────────────────────
// Vizuálně TOTÉŽ odhazování jako při vyřazení (karty odlétají po jedné do odhozu a
// u hráče mizí ve chvíli, kdy je zvedne animace), ale hráč žije dál: žádný pokles
// životů, žádné odhalení role – a Colt .45 mu zůstává (ze sekvence ho vyhodíme).
// Časování drží core/deathAnim.js (penaltyDiscardMs), server o tu dobu čeká s boty.
function playSheriffPenaltyDiscard(data) {
    const pid = data.playerIdx;
    const p = state?.players?.[pid];
    if (!gameScene || !p) return;
    const seq = _deathCardSeq(pid, data.blue || [], data.weapon || null, data.hand || [], data.gear || [])
        .filter(it => it.kind !== 'colt');
    if (!seq.length) return;
    const flyCtx = { isMine: pid === myIndex, ang: _renderSideAngle(pid),
                     sc: _renderSideScale(pid), scHand: _renderHandScale(pid), discard: discardTopPos() };

    App.blockInput = true;
    App.deathHandHide[pid] = new Set();
    seq.forEach(it => { if (it.id != null && it.kind !== 'gear') App.deathDiscardHideIds.add(it.id); });
    renderUI();

    seq.forEach((it, k) => {
        setTimeout(() => {
            if (!gameScene) return;
            _deathHideSource(pid, it);
            renderUI();
            // Zlatá horečka: vybavení odchodem ducha / stínu jde pod balíček vybavení.
            if (it.kind === 'gear') _flyGearUnderDeck(it, flyCtx);
            else _deathFlyToDiscard(it, flyCtx);
        }, DEATH_ANIM.pauseMs + k * _DEATH_STAGGER);
    });

    // Pojistka po dojezdu: nic skrytého, nic rozanimovaného. Uklidit se ale smí až
    // s PŘÍCHODEM STAVU – ten kartu teprve odebere ze stolu/ruky. U šerifovy pokuty
    // dorazí hned za animací, u ducha (Město duchů) za ní stojí ve frontě ještě odkrytí
    // karty High Noon (~7 s): kdyby se pojistka spustila natvrdo po animaci, odložené
    // karty by se na tu dobu vrátily na stůl a zmizely by až během odkrývání události.
    const cleanup = () => {
        delete App.deathHandHide[pid];
        seq.forEach(it => {
            if (it.id == null) return;
            App.deathDiscardHideIds.delete(it.id);
            App.stealHideIds.delete(it.hideKey || it.id);
        });
        if (gameScene) renderUI();
    };
    let waits = 0;
    const armCleanup = (ms) => setTimeout(() => {
        if (animQueueBusy() && ++waits < 80) { armCleanup(200); return; }
        cleanup();
    }, ms);
    armCleanup(penaltyDiscardMs(seq.length) + 150);
}

// ── High Noon (přibalené) – Nová identita ────────────────────────────────────
// Odložená postava leží lícem dolů PŘÍMO jako karta životů (rub karty postavy =
// počítadlo životů) – žádná druhá karta se nekreslí. Na začátku tahu tahle karta
// vyletí doprostřed, překlopí se a hráč se rozhodne
// (tlačítka kreslí view/screens.js). Časování drží core/highNoonAnim.js, aby server
// věděl, jak dlouho držet boty.
// Místo mé karty životů čte profil rozložení (na mobilu je jinde než na desktopu);
// funkce, ne konstanty – profil se ustaví až v applyStage.
function NI_MY_X()     { return currentLayout().livesX; }    // 1050
function NI_MY_Y()     { return currentLayout().myBaseY; }   // 970
function NI_MY_SCALE() { return currentLayout().scaleMe; }   // 0.36
const NI_BIG = 0.80;
const NI_CX = 960, NI_CY = 420;

function _niCharTex(charName) {
    const charData = gameScene && gameScene.cache.json.get('characters_data');
    const info = charData && charData.find(c => c.name === charName);
    return (info && gameScene.textures.exists('char_' + info.id)) ? 'char_' + info.id : 'placeholder';
}

// Kde leží karta postavy u mě: posunutá po nábojnicích podle počtu životů (drawMyArea).
function _niMyCharY(health) {
    const bulletH = (500 * NI_MY_SCALE() * 0.93) / 5;
    return NI_MY_Y() - bulletH * Math.max(0, health);
}

function startNewIdentityReveal(charName) {
    if (!gameScene) return;
    App.niReveal = { ready: false, decided: false };
    App.niHideSecond = true;   // karta životů zrovna letí → na svém místě se nekreslí
    renderUI();
    const D = NI_ANIM;
    const spr = gameScene.add.image(NI_MY_X(), NI_MY_Y(), 'lives')
        .setScale(NI_MY_SCALE()).setDepth(900);
    gameScene.tweens.add({ targets: spr, x: NI_CX, y: NI_CY, duration: D.moveMs, ease: 'Power2' });
    gameScene.tweens.add({
        targets: spr, scaleX: NI_BIG, scaleY: NI_BIG, duration: D.moveMs, ease: 'Power2',
        onComplete: () => {
            if (!spr.active) return;
            // Překlopení rub → líc (scaleX na nulu, výměna textury, zpět).
            gameScene.tweens.add({
                targets: spr, scaleX: 0, duration: D.flipMs / 2, ease: 'Sine.easeIn',
                onComplete: () => {
                    if (!spr.active) return;
                    spr.setTexture(_niCharTex(charName));
                    gameScene.tweens.add({
                        targets: spr, scaleX: NI_BIG, duration: D.flipMs / 2, ease: 'Sine.easeOut',
                        onComplete: () => {
                            if (spr.active) spr.destroy();
                            if (App.niReveal) { App.niReveal.ready = true; renderUI(); }
                        }
                    });
                }
            });
        }
    });
}

// Dojezd rozhodnutí. Vidí ho jen ten, kdo se rozhodoval – ostatním se změna projeví
// novým stavem (portrét + posun karty životů řeší runHealthSlide ve view/board.js).
function playNewIdentityResult(data) {
    if (!gameScene || data.playerIdx !== myIndex || myIndex === null) return;
    const D = NI_ANIM;
    const done = () => {
        App.niHideSecond = false; App.niHideChar = false; App.niReveal = null;
        if (gameScene) renderUI();
    };

    if (!data.take) {
        // NE: karta se překlopí zpátky na rub a sjede pod kartu životů.
        const spr = gameScene.add.image(NI_CX, NI_CY, _niCharTex(data.to)).setScale(NI_BIG).setDepth(900);
        gameScene.tweens.add({
            targets: spr, scaleX: 0, duration: D.flipMs / 2, ease: 'Sine.easeIn',
            onComplete: () => {
                if (!spr.active) return;
                spr.setTexture('lives');
                gameScene.tweens.add({
                    targets: spr, scaleX: NI_BIG, duration: D.flipMs / 2, ease: 'Sine.easeOut',
                    onComplete: () => {
                        gameScene.tweens.add({
                            targets: spr, x: NI_MY_X(), y: NI_MY_Y(),
                            scaleX: NI_MY_SCALE(), scaleY: NI_MY_SCALE(),
                            duration: D.moveMs, ease: 'Power2',
                            onComplete: () => { if (spr.active) spr.destroy(); done(); }
                        });
                    }
                });
            }
        });
        return;
    }

    // ANO – dvě fáze za sebou, ať je vidět, že si karty vyměnily role:
    //   1) STARÁ postava se na svém místě překlopí na rub (rub karty postavy = karta
    //      životů) a sjede na slot odložené identity,
    //   2) teprve pak NOVÁ postava sjede ze středu na místo postavy, rovnou na výšku
    //      dvou životů (na kolik hráč výměnou klesl).
    // Nová postava čeká celou 1. fázi zvětšená uprostřed – overlay s tlačítky zmizel
    // hned po kliknutí, takže by tam jinak nebylo nic.
    const bigSpr = gameScene.add.image(NI_CX, NI_CY, _niCharTex(data.to)).setScale(NI_BIG).setDepth(900);
    const flyNewIn = () => {
        if (!gameScene || !bigSpr.active) { done(); return; }
        gameScene.tweens.add({
            targets: bigSpr, x: NI_MY_X(), y: _niMyCharY(2),
            scaleX: NI_MY_SCALE(), scaleY: NI_MY_SCALE(),
            duration: D.moveMs, ease: 'Power2',
            // Sprite drž na cíli, dokud STAV nemá novou postavu (stejně jako holdUntil
            // u letových animací). Bez toho se po doletu sundá App.niHideChar dřív, než
            // dorazí room_update, a na místě postavy problikne ještě ta STARÁ.
            onComplete: () => holdThenFinish(bigSpr,
                () => state?.players?.[myIndex]?.character === data.to,
                () => { if (bigSpr.active) bigSpr.destroy(); done(); })
        });
    };

    const oldY = _niMyCharY(state?.players?.[myIndex]?.health ?? 0);
    App.niHideChar = true;   // starou postavu od teď kreslí jen tenhle sprite
    renderUI();
    const oldSpr = gameScene.add.image(NI_MY_X(), oldY, _niCharTex(data.from))
        .setScale(NI_MY_SCALE()).setDepth(880);
    gameScene.tweens.add({
        targets: oldSpr, scaleX: 0, duration: D.flipMs / 2, ease: 'Sine.easeIn',
        onComplete: () => {
            if (!oldSpr.active) { flyNewIn(); return; }
            oldSpr.setTexture('lives');
            gameScene.tweens.add({
                targets: oldSpr, scaleX: NI_MY_SCALE(), duration: D.flipMs / 2, ease: 'Sine.easeOut',
                onComplete: () => {
                    if (!oldSpr.active) { flyNewIn(); return; }
                    gameScene.tweens.add({
                        targets: oldSpr, y: NI_MY_Y(), duration: D.moveMs, ease: 'Power2',
                        // Karta dosedla na slot odložené identity = přesně tam, kde renderer
                        // kreslí kartu životů. Odkryj ji HNED (a teprve pak sundej sprite),
                        // ať tam po dobu letu nové postavy nezůstane díra.
                        onComplete: () => {
                            App.niHideSecond = false;
                            if (gameScene) renderUI();
                            if (oldSpr.active) oldSpr.destroy();
                            flyNewIn();
                        }
                    });
                }
            });
        }
    });
}

// Odkud má vyletět karta, kterou hraju/odhazuju JÁ: z konkrétního slotu v mé ruce
// (ID karty je v ruce ještě před doletem room_update, který ji odebere), ne z obecné
// kotvy ruky. U soupeřů je ruka skrytý vějíř → necháváme obecnou kotvu (getPlayerHandPos).
// Karta hraná z ruky (Panika/Cat Balou) se odebere z ruky útočníka AŽ ve chvíli,
// kdy ji zvedá animace (ne dřív) – aby z ruky nezmizela před začátkem animace. Platí
// pro všechny diváky: do room_update mají kartu ve stavu, tady ji odeberou „za letu".
function _liftCardFromHand(playerIdx, cardId) {
    // Zaregistruj kartu jako „letící z ruky" – room_update ji do doletu animace nevrátí
    // zpět (server ji může dočasně vrátit do ruky a znovu rozeslat, viz handFlyHideIds).
    // Po ustálení stavu (delší než nejdelší play animace + broadcast) registraci zruš –
    // aby se stejná karta mohla později do ruky legálně vrátit (Sid Ketchum: discard_to_hand).
    if (cardId != null) {
        App.handFlyHideIds.add(cardId);
        setTimeout(() => App.handFlyHideIds.delete(cardId), 1500);
    }
    const h = state?.players?.[playerIdx]?.hand;
    if (!h) return;
    const k = h.findIndex(c => c.id === cardId);
    if (k !== -1) { h.splice(k, 1); if (gameScene) renderUI(); }
    // Cizí ruka chodí ve stavu zakrytá (redactState v server/rooms.js), takže se karta
    // podle ID najít nedá – vějíř soupeře je stejně jen rub, kde na slotu nezáleží.
    // Bez tohohle by zůstal do příchodu stavu o kartu širší a pak by cuknul.
    else if (playerIdx !== myIndex && h.length && h.every(c => c._placeholder)) {
        h.splice(h.length - 1, 1);
        if (gameScene) renderUI();
    }
}

// Karta braná z RUKY cíle (Panika/Cat Balou/Ragtime/Krytý vůz/dělení mezi Vulture Samy):
// server posílá `stolenIndex` = slot ve vějíři, ze kterého karta odešla (bere se náhodná).
// Vrací { pos, slot } – odkud karta vzlétne a který slot z ruky odebrat, aby se vějíř
// přeskládal hned a správně (u MOJÍ ruky je vidět, která karta zmizela). Bez indexu
// (starší server) padáme na poslední kartu a obecnou kotvu ruky jako dřív.
function _stolenHandSlot(playerIdx, stolenIndex) {
    const hand = state?.players?.[playerIdx]?.hand;
    const len = hand?.length ?? 0;
    if (!len) return { pos: getPlayerHandPos(playerIdx), slot: -1 };
    const known = stolenIndex != null && stolenIndex >= 0 && stolenIndex < len;
    const slot = known ? stolenIndex : len - 1;
    return { pos: getHandSlotPos(playerIdx, slot, len), slot };
}

// Odeber ukradenou/odhozenou kartu z ruky cíle se startem letu (ne až s room_update).
function _removeStolenFromHand(playerIdx, slot) {
    const hand = state?.players?.[playerIdx]?.hand;
    if (!hand?.length) return;
    hand.splice(slot >= 0 && slot < hand.length ? slot : hand.length - 1, 1);
    renderUI();
}

function getMyPlayedCardPos(playerIdx, cardId) {
    if (playerIdx === myIndex && myIndex !== null && cardId != null) {
        // Pozici slotu zachycenou při kliknutí (před optimistickým odebráním z ruky)
        // upřednostni a spotřebuj (jednorázově), jinak zkus dohledat v aktuální ruce.
        const stashed = App.playedCardFromPos[cardId];
        if (stashed) { delete App.playedCardFromPos[cardId]; return stashed; }
    }
    // Ruku vidím lícem (moje, Sacagaway, divák hry botů) → karta odlétá ze svého slotu,
    // ne ze středu vějíře (bug 77).
    if (cardId != null) {
        const hand = state?.players?.[playerIdx]?.hand || [];
        const idx = hand.findIndex(c => c && c.id === cardId);
        if (idx !== -1) return getHandSlotPos(playerIdx, idx, hand.length);
    }
    return getPlayerHandPos(playerIdx);
}

// Karta ze stolu cíle právě odlétá (Panika/Cat Balou/Ragtime): skryj ji po dobu letu.
// Když jde o MOU zbraň (area 'weapon'), sundej ji rovnou z mého stavu, ať se na jejím
// místě HNED objeví výchozí Colt .45 – jinak slot zůstane prázdný, než dorazí room_update
// (= krátké probliknutí). Colt slot je jen v mém renderu (drawMyArea), proto stačí pro mě.
function _hideStolenBoardCard(data) {
    if (data.stolenCardId == null) return;
    App.stealHideIds.add(data.stolenCardId);
    if (data.area === 'weapon' && data.targetIdx === myIndex && myIndex !== null) {
        const me = state?.players?.[myIndex];
        if (me?.weapon && me.weapon.id === data.stolenCardId) me.weapon = { id: -1 };
    }
    renderUI();
}

// ── Divoký západ – Sacagaway: odkryté ruce ───────────────────────────────────
// „Všichni hráči hrají s odhalenými kartami v ruce." Redakce stavu pod ní ruce pouští
// (redactState v server/rooms.js), takže se karta na cestě Z ruky ani DO ruky nikde
// nepřeklápí – letí lícem celou dobu. Ptají se tím všechny lety, jejichž JEDINÝM
// důvodem k překlopení byla skrytá ruka; překlopení z jiného důvodu (karta z rubem
// otočené hromádky, zamíchaná ruka oběti – viz gesto níž) zůstává.
function handsOpen() { return eventActive(state, 'SACAGAWAY'); }
// Uvidím karty v ruce hráče `idx` LÍCEM? Neptej se jen na Sacagaway – ruce chodí odkryté
// i v debug hře (jeden socket ovládá všechna místa) a divákovi hry jen botů (redakce je
// v obou případech vypnutá, viz redactState v server/rooms.js). Rozhodují proto DATA:
// deska kreslí kartu lícem právě tehdy, když má ve stavu ID (drawHandCard ve view/board.js).
// Prázdná ruka nic neprozradí → fallback na zapnuté výjimky.
function handFaceUp(idx) {
    if (myIndex !== null && idx === myIndex) return true;
    if (handsOpen() || state?.isDebug) return true;
    const hand = state?.players?.[idx]?.hand;
    return !!(hand && hand.some(c => c && c.id != null));
}
// Musí se karta odlétající z ruky hráče `idx` ostatním teprve odhalit (rub→líc)?
function revealFromHand(idx) { return !handFaceUp(idx); }
// A naopak: musí se veřejná karta mizící do ruky hráče `idx` schovat (líc→rub)?
function hideIntoHand(idx) { return !handFaceUp(idx); }

// Přetočení karty NA MÍSTĚ (scaleY přes nulu, tedy po ose karty – u soupeře na boku
// se sklopí správným směrem i pod úhlem 90°). Sprite po dotočení ZŮSTÁVÁ ležet: gesto
// s ním ještě hýbe a uklidí si ho samo.
function _sacaFlipInPlace(spr, toTex, ms, delayMs = 0) {
    if (!gameScene || !spr) return;
    const sy = spr.scaleY;
    gameScene.tweens.add({
        targets: spr, scaleY: 0, duration: ms / 2, delay: delayMs, ease: 'Sine.easeIn',
        onComplete: () => {
            if (!spr.active) return;
            spr.setTexture(toTex);
            gameScene.tweens.add({ targets: spr, scaleY: sy, duration: ms / 2, ease: 'Sine.easeOut' });
        },
    });
}

// Vějíř hráče `idx` jako samostatné sprity (board.js ho po dobu cinematiky nekreslí).
// `ids` = ID karet ve slotech, `faceUp` = se kterou stranou sprity vzniknou.
function _sacaFanSprites(idx, ids, faceUp) {
    App.sacaHandHide.add(idx);
    const angle = _renderSideAngle(idx);
    const scl = _renderHandScale(idx);
    const out = ids.map((id, slot) => {
        const pos = getHandSlotPos(idx, slot, ids.length);
        const spr = gameScene.add.image(pos.x, pos.y, faceUp ? getCardTex(id) : 'card_back')
            .setDepth(700).setAngle(angle).setScale(scl);
        spr._sacaSlot = pos;
        return spr;
    });
    renderUI();
    return out;
}

// Úklid vějíře z cinematiky: sprity pryč, ruku zase kreslí board.js.
function _sacaFanRelease(idx, sprites) {
    sprites.forEach(spr => { if (spr && spr.active) spr.destroy(); });
    App.sacaHandHide.delete(idx);
    renderUI();
}

// Počkej, až bude `pred` platit (nebo dojde trpělivost), a teprve pak proveď `done`.
// Pojistka proti zaseknutému vějíři: po `capMs` se pustí tak jako tak – ruka bez spritů
// a se `sacaHandHide` by byla neviditelná.
function _sacaHoldThen(pred, done, startMs) {
    const t0 = Date.now();
    const capMs = 6000;
    const tick = () => {
        if (!gameScene) { done(); return; }
        if (pred() || Date.now() - t0 > capMs) { done(); return; }
        setTimeout(tick, 60);
    };
    setTimeout(tick, Math.max(0, startMs || 0));
}

// ── Vlna přetáčení při příchodu / odchodu Sacagaway ──────────────────────────
// Ruce se nesmí přepnout z rubů na líce v jednom snímku – vějíře se přetočí plynule,
// karta po kartě, a vlna obejde stůl po směru od mého levého ramene (stejné pořadí jako
// kotvy soupeřů). Vlastní ruku nepřetáčím: tu vidím lícem tak jako tak.
// Na PŘÍCHODU nese payload i ID karet – stav je v tu chvíli ještě ten starý (redigovaný),
// takže by klient bez nich neměl co překlopit lícem nahoru.
function playSacaFlip(data) {
    if (!gameScene || !state) return;
    const open = !!data.open;
    const view = myIndex === null ? 0 : myIndex;
    const total = state.players?.length || 1;
    const D = SACA_FLIP;
    // Přetáčí se všechny CIZÍ ruce – u diváka tedy i spodní hráč (bug 77).
    const hands = (data.hands || [])
        .filter(h => h && h.playerIdx !== myIndex)
        .sort((a, b) => ((a.playerIdx - view + total) % total) - ((b.playerIdx - view + total) % total));
    hands.forEach((h, order) => {
        const idx = h.playerIdx;
        const ids = open ? (h.cardIds || [])
                         : (state.players?.[idx]?.hand || []).map(c => c && c.id);
        if (!ids.length || ids.some(id => id == null)) return;
        const sprites = _sacaFanSprites(idx, ids, !open);
        sprites.forEach((spr, slot) => {
            _sacaFlipInPlace(spr, open ? getCardTex(ids[slot]) : 'card_back', D.flipMs,
                             D.preMs + order * D.handStaggerMs + slot * D.cardStaggerMs);
        });
        // Sprity drží, dokud pod nimi nedosedne odpovídající STAV (ruka s ID / samé
        // placeholdery). Stav chodí až za celou vlnou (fronta animací), takže bez držení
        // by po zániku spritů ruka na okamžik probliknula v původní podobě.
        const settled = () => {
            const hand = state?.players?.[idx]?.hand || [];
            return open ? hand.some(c => c && c.id != null)
                        : hand.every(c => c && c._placeholder);
        };
        _sacaHoldThen(settled, () => _sacaFanRelease(idx, sprites),
                      D.preMs + order * D.handStaggerMs + ids.length * D.cardStaggerMs + D.flipMs);
    });
}

// ── Krádež z odkryté ruky: fyzický postup z FAQ Q17 ──────────────────────────
// Odkrytá ruka nemění nic na tom, JAK se z ní bere – pořád náhodně. Oběť ruku otočí
// lícem dolů, zamíchá, teprve pak se z ní vezme karta a ruka se zase odhalí. Bez toho
// by hráč, který soupeři vidí do ruky a stejně si nemůže vybrat, měl pocit chyby UI.
//
// Gesto obaluje BEZE ZMĚNY existující animaci krádeže: po dobu jejího běhu leží vějíř
// rubem nahoru (App.sacaHandDown), takže se lety chovají přesně jako bez Sacagaway.
// Vlastní ruky se netýká – tu vidím lícem tak jako tak a vybírat se z ní nedalo nikdy.
// `departMs` = za jak dlouho od startu krádeže karta vějíř opustí (u Paniky/Cat Balou
// se k oběti nejdřív musí doletět, u Ragtime/Jesseho odlétá hned).
// Vrací true, když gesto řízení převzalo (krádež spustí odloženě).
function _sacaStealGesture(victimIdx) {
    const hand = state?.players?.[victimIdx]?.hand || [];
    return handsOpen() && victimIdx !== myIndex && hand.length > 0 &&
           hand.every(c => c && c.id != null);
}

function _sacaHandGesture(victimIdx, departMs, run) {
    const hand = state?.players?.[victimIdx]?.hand || [];
    const ids = hand.map(c => c.id);
    if (!_sacaStealGesture(victimIdx)) { run(); return false; }
    const D = SACA_STEAL;
    const n = ids.length;
    const downEnd = D.downMs + (n - 1) * D.cardStaggerMs;
    const centre = getPlayerHandPos(victimIdx);
    const sprites = _sacaFanSprites(victimIdx, ids, true);
    sprites.forEach((spr, slot) => _sacaFlipInPlace(spr, 'card_back', D.downMs, slot * D.cardStaggerMs));
    // Sesbírání na hromádku → krátké zamíchání → rozprostření zpátky do vějíře.
    setTimeout(() => {
        sprites.forEach(spr => {
            if (!spr.active) return;
            gameScene.tweens.add({ targets: spr, x: centre.x, y: centre.y,
                                   duration: D.gatherMs, ease: 'Cubic.easeInOut' });
        });
    }, downEnd);
    setTimeout(() => {
        sprites.forEach(spr => {
            if (!spr.active || !spr._sacaSlot) return;
            gameScene.tweens.add({ targets: spr, x: spr._sacaSlot.x, y: spr._sacaSlot.y,
                                   duration: D.spreadMs, ease: 'Cubic.easeInOut' });
        });
    }, downEnd + D.gatherMs + D.holdMs);
    // Konec gesta: sprity pryč, ruka se kreslí zase staticky – ale RUBEM (sacaHandDown),
    // dokud krádež nedoběhne. Teprve pak se zbytek vějíře přetočí zpátky lícem nahoru.
    setTimeout(() => {
        App.sacaHandDown.add(victimIdx);
        _sacaFanRelease(victimIdx, sprites);
        run();
        setTimeout(() => _sacaHandUp(victimIdx), Math.max(0, departMs));
    }, sacaStealPreMs(n));
    return true;
}

// Zbytek ruky se po krádeži přetočí zpátky lícem nahoru (krok 4 z FAQ Q17).
function _sacaHandUp(victimIdx) {
    App.sacaHandDown.delete(victimIdx);
    if (!gameScene || !state) { renderUI(); return; }
    // Ukradená karta už je z ruky pryč (klient ji odebral se startem letu), takže se
    // překlápí přesně to, co v ruce zbylo. Kdyby ruka mezitím ve stavu zmizela (odkrytí
    // skončilo, hráč vypadl), gesto se prostě přeskočí a ruku kreslí zase board.js.
    const hand = state.players?.[victimIdx]?.hand || [];
    const ids = hand.map(c => c && c.id).filter(id => id != null);
    if (!handsOpen() || !ids.length || ids.length !== hand.length) { renderUI(); return; }
    const D = SACA_STEAL;
    const sprites = _sacaFanSprites(victimIdx, ids, false);
    sprites.forEach((spr, slot) => _sacaFlipInPlace(spr, getCardTex(ids[slot]), D.upMs, slot * D.cardStaggerMs));
    _sacaHoldThen(() => true, () => _sacaFanRelease(victimIdx, sprites),
                  D.upMs + (ids.length - 1) * D.cardStaggerMs);
}

// ── Divoký západ – Hřbitov / Helena Zontero: přerozdání rolí ────────────────
// Cinematika má dvě půlky (obě jdou frontou animací, obě jsou `essential`):
//   • roles_reshuffle = VEŘEJNÁ. Karty rolí, které leží na stole (vyřazení hráči pod
//     Hřbitovem, ve hře pro 3 všichni), odletí ze svých slotů doprostřed, cestou se
//     přetočí lícem dolů, nad hromádkou se přehraje stávající riffle (core/shuffleAnim.js)
//     a karty se rozdají zpátky – rubem nahoru, protože role je od té chvíle zase tajná.
//   • role_peek = SOUKROMÁ. „Každý hráč se podívá na svou novou roli."
// Časování drží core/wwsAnim.js, aby o stejnou dobu podržel boty i server.
const ROLE_PILE_PX = 3;                       // překryv vrstev hromádky rolí
function ROLE_CX() { return (stageLeft() + stageRight()) / 2; }
function ROLE_CY() { return 470; }
const ROLE_PILE_SCALE = 0.34;
// Jak dlouho po dojezdu cinematiky se ještě čeká na nový stav, než se sprity uklidí
// natvrdo. Stav chodí ZA celou dvojicí animací (roles_reshuffle + role_peek), takže
// pojistka musí být delší než soukromá půlka – jinak by se spustila dřív než commit
// a stará odkrytá role by problikla přesně tak, jak se to opravuje.
const ROLE_CLEANUP_CAP_MS = 12000;
// Nouzové potvrzení nové role za hráče, který od stolu odešel. Musí být kratší než
// serverová pojistka (ROLE_PEEK_CAP_MS v server/anim.js), ať hru rozjede klik
// (nebo tenhle časovač) a ne až server sám za sebe.
const ROLE_PEEK_AUTO_MS = 25000;

// Kde karta role u daného hráče leží (slot 0 jeho skupiny) a pod jakým úhlem/měřítkem.
function _roleSlotView(pid) {
    return { pos: getDeadRoleCardPos(pid), angle: _renderSideAngle(pid), scale: _renderSideScale(pid) };
}

// Odkud karta role hráče `pid` startuje a kam se po zamíchání vrátí – Z POHLEDU TOHOHLE
// klienta. Tři případy, a jenom ten první a druhý mají na desce co skrývat:
//   • moje vlastní karta role  – leží v mé zóně (drawMyArea), vidím ji vždycky,
//   • karta role na stole      – vyřazený hráč pod Hřbitovem, ve hře pro 3 každý,
//   • nikde                    – živý soupeř v běžné hře: jeho roli nevidí nikdo, takže
//     karta přiletí zpoza okraje jeviště u jeho místa (týž bod, ze kterého přilétá
//     odhalení role při vyřazení) a stejnou cestou zase odletí.
function _roleCardHome(pid, tableSet) {
    if (myIndex !== null && pid === myIndex) {
        const L = currentLayout();
        return { onTable: true, pos: { x: L.livesX + L.roleOffX, y: L.myBaseY },
                 angle: 0, scale: L.scaleMe };
    }
    if (tableSet.has(pid)) return { onTable: true, ..._roleSlotView(pid) };
    return { onTable: false, pos: _deathRoleStartPos(pid),
             angle: _renderSideAngle(pid), scale: _deathRoleEndScale(pid) };
}

// Překlopení spritu na místě (líc→rub nebo naopak) uvnitř probíhajícího letu.
function _roleFlipTo(spr, tex, ms, delayMs, endScaleX) {
    gameScene.tweens.add({
        targets: spr, scaleX: 0, duration: ms / 2, delay: delayMs || 0, ease: 'Sine.easeIn',
        onComplete: () => {
            if (!spr.active) return;
            spr.setTexture(tex);
            gameScene.tweens.add({ targets: spr, scaleX: endScaleX, duration: ms / 2, ease: 'Sine.easeOut' });
        }
    });
}

function playRolesReshuffle(data) {
    if (!gameScene || !state) return;
    const idxs = (data.playerIdxs || []).filter(i => state.players && state.players[i]);
    if (!idxs.length) return;
    const D = ROLE_SHUFFLE;
    const n = idxs.length;
    const cx = ROLE_CX(), cy = ROLE_CY();
    const topY = cy - (n - 1) * ROLE_PILE_PX / 2;
    // Které karty na desce doopravdy LEŽÍ (a musí se tedy po dobu letu přestat kreslit).
    // Zbytek jsou role živých soupeřů v běžné hře – ty nikde vidět nejsou a přiletí
    // zpoza okraje jeviště, takže není co skrývat.
    const tableSet = new Set(data.visible || idxs);
    const homes = idxs.map(pid => _roleCardHome(pid, tableSet));
    // Po dobu letu se karta ve slotu na stole NEkreslí (slot ale zůstává rezervovaný,
    // takže se půdorys skupiny nemění) – viz drawOpponents / drawMyArea ve view/board.js.
    App.roleShuffleHide = new Set(idxs.filter((pid, k) => homes[k].onTable));
    renderUI();

    // 1) sesbírání: každá karta letí ze svého místa na svou vrstvu hromádky. Ta, kterou
    //    tenhle klient vidí, startuje LÍCEM a cestou se přetočí na rub (stav je pořád ten
    //    starý, takže líc = STARÁ role); ta, kterou nevidí, přilétá rovnou rubem.
    const sprites = idxs.map((pid, k) => {
        const v = homes[k];
        const faceTex = v.onTable ? (RoleImages[state.players[pid].role] || null) : null;
        const spr = gameScene.add.image(v.pos.x, v.pos.y, faceTex || 'role_card_back')
            .setScale(v.scale).setAngle(v.angle).setDepth(830 + (n - 1 - k));
        const gather = { targets: spr, x: cx, y: topY + k * ROLE_PILE_PX,
                         scaleY: ROLE_PILE_SCALE, duration: D.gatherMs, ease: 'Cubic.easeInOut' };
        // scaleX si u překlápěné karty řídí _roleFlipTo (jde přes nulu); u nepřeklápěné
        // se musí zmenšit spolu se scaleY, jinak by se hromádka nesložila.
        if (!faceTex) gather.scaleX = ROLE_PILE_SCALE;
        gameScene.tweens.add(gather);
        if (v.angle !== 0) {
            gameScene.tweens.add({ targets: spr, angle: nearestAngle360(v.angle, 0),
                                   duration: D.gatherMs, ease: 'Cubic.easeInOut' });
        }
        if (faceTex) _roleFlipTo(spr, 'role_card_back', D.gatherMs, 0, ROLE_PILE_SCALE);
        return spr;
    });

    // 2) riffle nad hromádkou – týž vzorec jako míchání balíčků (jen kratší, viz
    //    roleShuffleOpts), takže se choreografie nerozejdou.
    const opts = roleShuffleOpts();
    const perCard = shufflePerCard(n, opts);
    const half = shuffleCutHalf(n, opts);
    const order = shuffleRiffleOrder(n, opts);
    const cutX = 325 * ROLE_PILE_SCALE * 0.6;
    const shuffleStart = D.gatherMs + D.holdMs;
    if (n >= 2) {
        gameScene.time.delayedCall(shuffleStart + SHUFFLE_ANIM.preMs, () => {
            sprites.forEach((spr, i) => {
                if (!spr.active) return;
                const isTop = i < half;
                gameScene.tweens.add({ targets: spr, x: cx + (isTop ? cutX : -cutX),
                                       duration: SHUFFLE_ANIM.cutMs, ease: 'Cubic.easeInOut' });
            });
        });
        const riffleStart = shuffleStart + SHUFFLE_ANIM.preMs + SHUFFLE_ANIM.cutMs + SHUFFLE_ANIM.gapMs;
        order.forEach((i, j) => {
            const spr = sprites[i];
            const slot = n - 1 - j;               // 0 = vrch hotové hromádky
            gameScene.time.delayedCall(riffleStart + j * perCard, () => {
                if (!spr.active) return;
                spr.setDepth(830 + n + j);
                gameScene.tweens.add({ targets: spr, x: cx, y: topY + slot * ROLE_PILE_PX,
                                       duration: SHUFFLE_ANIM.cardMs, ease: 'Cubic.easeIn',
                                       onComplete: () => { if (spr.active) spr.setDepth(830 + j); } });
            });
        });
    }

    // 3) rozdání zpátky. Karta, která po zamíchání leží na m-té vrstvě, jde na m-tý slot –
    //    hromádka je promíchaná, takže je i rozdávání „náhodné" (všechny jsou rubem
    //    nahoru, takže z něj stejně nikdo nic nevyčte).
    const dealStart = shuffleStart + shuffleDurationMs(n, opts);
    const newOrder = order.slice().reverse();     // shora dolů po zamíchání
    newOrder.forEach((sprIdx, m) => {
        const spr = sprites[sprIdx];
        const v = homes[m];
        gameScene.time.delayedCall(dealStart, () => {
            if (!spr.active) return;
            gameScene.tweens.add({ targets: spr, x: v.pos.x, y: v.pos.y,
                                   scaleX: v.scale, scaleY: v.scale,
                                   duration: D.dealMs, ease: 'Cubic.easeInOut',
                                   // Karta, která na desce neleží, odlétá za okraj jeviště –
                                   // tam se rovnou zahodí (na desce ji nic nevystřídá).
                                   onComplete: () => { if (!v.onTable && spr.active) spr.destroy(); } });
            if (v.angle !== 0) {
                gameScene.tweens.add({ targets: spr, angle: nearestAngle360(0, v.angle),
                                       duration: D.dealMs, ease: 'Cubic.easeInOut' });
            }
        });
    });

    // 4) úklid: sprity pryč a sloty se kreslí zase staticky (rubem – role je tajná).
    // Uklízí se AŽ NA DOSEDNUTÍ NOVÉHO STAVU, ne na konec animace. Pod sprity totiž leží
    // pořád ten starý – a v něm je role vyřazených hráčů ještě ODKRYTÁ (`_roleRevealed`
    // shodí až přerozdání, viz redactState v server/rooms.js). Původní `delayedCall` na
    // konec cinematiky se se commitem stavu trefoval do stejného okamžiku, takže na pár
    // snímků problikla stará odhalená role a teprve pak naskočil rub. Pojistka časem
    // zůstává: kdyby stav nedorazil (odchod ze hry), sprity by tu jinak zůstaly ležet.
    let cleaned = false;
    const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        sprites.forEach(spr => { if (spr && spr.active) spr.destroy(); });
        App.roleShuffleHide = new Set();
        renderUI();
    };
    onNextState(cleanup);
    gameScene.time.delayedCall(dealStart + D.dealMs + D.tailMs + ROLE_CLEANUP_CAP_MS, cleanup);
}

// ── Divoký západ – Greygory Deck: líznutí nové dvojice postav ───────────
// „Na začátku svého tahu si smí líznout 2 postavy náhodně." Líže se ze skutečného
// balíčku postav (jen ty, jejichž karta je zrovna volná), takže cinematika ukazuje
// přesně to, co se děje u stolu:
//   1. shora přiletí balíček volných karet postav a složí se doprostřed stolu,
//   2. stávající dvojice se do něj vrátí – cestou se přetočí na rub (rub karty
//      postavy JE karta životů, viz intro),
//   3. balíček se zamíchá stávajícím riffle (core/shuffleAnim.js, jen svižnějším),
//   4. z vrchu vypadne nová dvojice a cestou na místo u portrétu se odkryje,
//   5. zbytek balíčku odletí zase nahoru.
// Časování drží core/wwsAnim.js, aby o stejnou dobu podržel boty i server.
const GREY_PILE_PX = 3;                       // překryv vrstev balíčku postav
const GREY_PILE_SCALE = 0.30;                 // stejné měřítko jako hromádky v intru
function GREY_CX() { return (stageLeft() + stageRight()) / 2; }
function GREY_CY() { return 470; }
// Kdyby stav nedorazil (odchod ze hry), sprity by tu jinak zůstaly ležet.
const GREY_CLEANUP_CAP_MS = 12000;

function playGreygoryDeal(data) {
    if (!gameScene || !state) return;
    const pid = data.playerIdx;
    if (!state.players || !state.players[pid]) return;
    const D = GREYGORY_DEAL;
    const opts = greygoryShuffleOpts();
    const old = data.old || [];
    const next = data.next || [];
    const n = shuffleLayers(Math.max(1, data.poolSize || next.length || 1), opts);
    const cx = GREY_CX(), cy = GREY_CY();
    const topY = cy - (n - 1) * GREY_PILE_PX / 2;
    const layerY = (k) => topY + k * GREY_PILE_PX;

    // Po dobu letu se dvojice u portrétu nekreslí – ve stavu je pořád ta stará (nový
    // dorazí až za celou cinematikou), takže by ležela dvakrát.
    App.greygoryHide.add(pid);
    renderUI();

    // 1) balíček volných karet přiletí shora. Kolik jich přiletí: všechny až na tu
    //    dvojici, která se do něj teprve vrátí (v poolu je už započítaná).
    const fromY = stageTop() - 400;
    const sprites = new Array(n);
    const incoming = Math.max(0, n - old.length);
    for (let k = 0; k < incoming; k++) {
        const layer = old.length + k;
        const spr = gameScene.add.image(cx, fromY, 'lives')
            .setScale(GREY_PILE_SCALE).setDepth(830 + (n - 1 - layer));
        gameScene.tweens.add({ targets: spr, y: layerY(layer), duration: D.inMs,
                               delay: k * 6, ease: 'Cubic.easeOut' });
        sprites[layer] = spr;
    }

    // 2) stávající dvojice se vrátí do balíčku a cestou se přetočí na rub.
    old.forEach((name, k) => {
        const from = getGreygoryCardPos(pid, k, old.length);
        const spr = gameScene.add.image(from.x, from.y, _niCharTex(name))
            .setScale(from.scale || GREY_PILE_SCALE).setAngle(from.angle || 0)
            .setDepth(830 + (n - 1 - k));
        sprites[k] = spr;
        gameScene.time.delayedCall(D.inMs, () => {
            if (!spr.active) return;
            gameScene.tweens.add({ targets: spr, x: cx, y: layerY(k), scaleY: GREY_PILE_SCALE,
                                   duration: D.gatherMs, ease: 'Cubic.easeInOut' });
            if (from.angle) {
                gameScene.tweens.add({ targets: spr, angle: nearestAngle360(from.angle, 0),
                                       duration: D.gatherMs, ease: 'Cubic.easeInOut' });
            }
            _roleFlipTo(spr, 'lives', D.gatherMs, 0, GREY_PILE_SCALE);
        });
    });

    // 3) riffle nad hromádkou – týž vzorec jako každé jiné míchání, jen svižnější.
    const shuffleStart = D.inMs + (old.length ? D.gatherMs : 0) + D.holdMs;
    const perCard = shufflePerCard(n, opts);
    const half = shuffleCutHalf(n, opts);
    const order = shuffleRiffleOrder(n, opts);
    const cutX = 325 * GREY_PILE_SCALE * 0.6;
    if (n >= 2) {
        gameScene.time.delayedCall(shuffleStart + opts.preMs, () => {
            sprites.forEach((spr, i) => {
                if (!spr || !spr.active) return;
                gameScene.tweens.add({ targets: spr, x: cx + (i < half ? cutX : -cutX),
                                       duration: opts.cutMs, ease: 'Cubic.easeInOut' });
            });
        });
        const riffleStart = shuffleStart + opts.preMs + opts.cutMs + opts.gapMs;
        order.forEach((i, j) => {
            const spr = sprites[i];
            const slot = n - 1 - j;               // 0 = vrch hotové hromádky
            gameScene.time.delayedCall(riffleStart + j * perCard, () => {
                if (!spr || !spr.active) return;
                spr.setDepth(830 + n + j);
                gameScene.tweens.add({ targets: spr, x: cx, y: layerY(slot),
                                       duration: SHUFFLE_ANIM.cardMs, ease: 'Cubic.easeIn',
                                       onComplete: () => { if (spr.active) spr.setDepth(830 + j); } });
            });
        });
    }

    // 4) z vrchu zamíchané hromádky vypadne nová dvojice a cestou se odkryje. Pořadí
    //    po zamíchání je shora dolů `order` pozpátku – vrchní dvě karty jsou tedy ty
    //    nové (hromádka je promíchaná, takže je jedno, které sprity to jsou).
    const dealStart = shuffleStart + (n >= 2 ? shuffleDurationMs(n, opts) : D.holdMs);
    const afterShuffle = order.slice().reverse();
    const dealt = [];
    next.forEach((name, k) => {
        const spr = sprites[afterShuffle[k] != null ? afterShuffle[k] : k];
        if (!spr) return;
        dealt.push(spr);
        const to = getGreygoryCardPos(pid, k, next.length);
        gameScene.time.delayedCall(dealStart, () => {
            if (!spr.active) return;
            spr.setDepth(870 + k);
            gameScene.tweens.add({ targets: spr, x: to.x, y: to.y, scaleY: to.scale,
                                   duration: D.dealMs, ease: 'Cubic.easeInOut' });
            if (to.angle) {
                gameScene.tweens.add({ targets: spr, angle: nearestAngle360(0, to.angle),
                                       duration: D.dealMs, ease: 'Cubic.easeInOut' });
            }
            _roleFlipTo(spr, _niCharTex(name), D.dealMs, 0, to.scale);
        });
    });

    // 5) zbytek balíčku odletí zase nahoru.
    gameScene.time.delayedCall(dealStart + D.dealMs, () => {
        sprites.forEach(spr => {
            if (!spr || !spr.active || dealt.includes(spr)) return;
            gameScene.tweens.add({ targets: spr, y: fromY, duration: D.outMs, ease: 'Cubic.easeIn',
                                   onComplete: () => { if (spr.active) spr.destroy(); } });
        });
    });

    // 6) úklid AŽ NA DOSEDNUTÍ NOVÉHO STAVU (ne na konec animace): pod sprity leží
    //    pořád ta STARÁ dvojice, takže by na pár snímků problikla zpátky.
    let cleaned = false;
    const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        sprites.forEach(spr => { if (spr && spr.active) spr.destroy(); });
        App.greygoryHide.delete(pid);
        renderUI();
    };
    onNextState(cleanup);
    gameScene.time.delayedCall(dealStart + D.dealMs + D.outMs + D.tailMs + GREY_CLEANUP_CAP_MS, cleanup);
}

// „Každý hráč se podívá na svou novou roli." Event chodí všem se STEJNÝM `playerIdxs`
// (aby fronta držela stav stejně dlouho u všech), ale `role` v něm má jen ten, komu
// nahlédnutí patří – ostatním přijde null a nepřehrají nic. Roli nese payload, ne stav:
// nový stav dorazí až ZA celou cinematikou, takže by ve `state` byla pořád ta stará.
function playRolePeek(data) {
    if (!gameScene || !state || !data.role) return;
    const view = myIndex === null ? 0 : myIndex;
    if (!(data.playerIdxs || []).includes(view)) return;
    const D = ROLE_PEEK;
    const from = _deathRoleStartPos(view);
    const cx = ROLE_CX(), cy = ROLE_CY();
    const BIG = 0.80;
    const faceTex = RoleImages[data.role] || 'role_card_back';
    // Clona přes celé jeviště: karta se čte přes celou desku a klik pod ni nesmí projít
    // (rozdané role se POTVRZUJÍ, do té doby se nehraje). Zároveň je to jediné, co pod
    // kartou drží pozornost – hra se pod ní nehne, dokud nepotvrdí všichni.
    const cover = stageCoverSize();
    const veil = gameScene.add.rectangle(stageCX(), stageCY(), cover.w, cover.h, 0x000000, 0.55)
        .setDepth(898).setInteractive();
    const spr = gameScene.add.image(from.x, from.y, 'role_card_back')
        .setScale(ROLE_PILE_SCALE).setDepth(900);
    gameScene.tweens.add({ targets: spr, x: cx, y: cy, scaleX: BIG, scaleY: BIG,
                           duration: D.flyMs, ease: 'Power2' });
    gameScene.time.delayedCall(D.flyMs, () => { if (spr.active) _roleFlipTo(spr, faceTex, D.flipMs, 0, BIG); });

    // „Každý hráč se podívá na svou novou roli." Potvrzuje se stejně jako rozdání rolí
    // na začátku hry (intro_role_ok, view/intro.js) – tlačítkem OK, ne časovačem: do té
    // doby hra stojí (server drží boty, viz startRolePeekConfirm v server/anim.js).
    // Pojistka časem je nutná: hráč může odejít od stolu, a hra by na něj čekala navždy.
    let done = false;
    let okBtn = null;
    const confirm = () => {
        if (done) return;
        done = true;
        if (okBtn && okBtn.active) okBtn.destroy();
        socket.emit('role_peek_ok');
        if (!spr.active) { if (veil.active) veil.destroy(); return; }
        _roleFlipTo(spr, 'role_card_back', D.backMs, 0, BIG);
        gameScene.time.delayedCall(D.backMs, () => {
            if (veil.active) veil.destroy();
            if (!spr.active) return;
            gameScene.tweens.add({ targets: spr, x: from.x, y: from.y,
                                   scaleX: ROLE_PILE_SCALE, scaleY: ROLE_PILE_SCALE,
                                   duration: D.outMs, ease: 'Power2',
                                   onComplete: () => { if (spr.active) spr.destroy(); } });
        });
    };
    gameScene.time.delayedCall(D.flyMs + D.flipMs, () => {
        if (done || !spr.active) return;
        okBtn = gameScene.add.text(cx, cy + 300, 'OK',
            { fontFamily: THEME.fontUI, fontSize: '32px', fontStyle: 'bold', color: '#ffffff',
              backgroundColor: '#2f5f2f', padding: { x: 34, y: 14 } })
            .setOrigin(0.5).setDepth(901).setInteractive({ useHandCursor: true });
        okBtn.on('pointerover', () => okBtn.setBackgroundColor('#3f7f3f'));
        okBtn.on('pointerout',  () => okBtn.setBackgroundColor('#2f5f2f'));
        okBtn.on('pointerup', confirm);
    });
    gameScene.time.delayedCall(D.flyMs + D.flipMs + ROLE_PEEK_AUTO_MS, confirm);
}

// ── Divoký západ – Lady Růže z Texasu: výměna sedadel ────────────────────────
// „Během svého tahu si může každý hráč vyměnit místo s hráčem po své pravici a ten
//  tak přeskočí svůj nejbližší tah."
//
// Sedadlo je v celém projektu index do `players`, takže výměna přeskládá stůl naráz.
// Bez cinematiky by to byl skok, který nejde přečíst; nový stav proto dorazí, teprve
// až dojede (fronta animací ho drží, viz `seatSwapMs`). Dvě podoby (bug 75):
//   • měním se JÁ (nebo se mnou) – deska se kreslí z mého pohledu, takže já zůstávám
//     dole a o jedno místo se posune CELÝ okruh soupeřů; partner výměny přejde z jedné
//     strany na druhou obloukem „za mými zády".
//   • mění se dva jiní (i pro diváka) – jejich portréty si přeletí po protilehlých
//     obloucích na místo toho druhého.
// Kdo se stěhuje, tomu karty, ruka i karta životů na začátku zmizí (`App.seatSwapHide`,
// čte drawOpponents / drawSpectatorPlayer) – letí jen portrét. Vše se znovu objeví
// s novým stavem už na novém místě; sprity portrétů do té doby drží cíl
// (`_seatSwapRelease` v _applyRoomUpdate).
//
// Cache klíčované indexem se přitom ZAHAZUJÍ, ne přemapovávají: staví se od nuly při
// každém renderu desky, kdežto klouzání karet (`cardSlides`) by po výměně táhlo karty
// přes půl stolu k novému majiteli.
function playSeatSwap(data) {
    if (!gameScene || !state) return;
    const a = data.fromIdx, b = data.toIdx;
    const pa = state.players && state.players[a];
    const pb = state.players && state.players[b];
    if (!pa || !pb || a === b) return;
    _seatSwapRelease(false);

    App.healthAnims = {};
    App.veraPortraits = [];
    App.attackPulse = [];
    App.vultureSplitIdx = null;
    if (typeof resetBoardSlides === 'function') resetBoardSlides();

    const D = SEAT_SWAP;
    const total = state.players.length;
    const view = myIndex === null ? 0 : myIndex;
    const mine = myIndex !== null && (a === myIndex || b === myIndex);
    // Kdo kam: [hráč, staré sedadlo, nové sedadlo]. Nový pohled = moje NOVÉ sedadlo.
    const moves = [];
    let newView = view;
    if (mine) {
        const partner = a === myIndex ? b : a;
        newView = partner;
        for (let j = 0; j < total; j++) {
            if (j === myIndex) continue;
            moves.push({ p: state.players[j], from: j, to: j === partner ? myIndex : j, partner: j === partner });
        }
    } else {
        moves.push({ p: pa, from: a, to: b }, { p: pb, from: b, to: a });
    }
    App.seatSwapHide = new Set(moves.map(m => m.from));
    App.seatSwapSprites = [];
    renderUI();

    const center = { x: 960, y: 540 };
    moves.forEach((m, k) => {
        const from = getSeatPortraitPos(m.p, m.from, view);
        const to = getSeatPortraitPos(m.p, m.to, newView);
        const tex = _niCharTex(m.p.character);
        const spr = gameScene.add.image(from.x, from.y, tex).setScale(from.scale)
                              .setAngle(from.angle).setDepth(880 + k);
        App.seatSwapSprites.push(spr);
        // Řídicí bod kvadratické Bézierovy křivky.
        let cx, cy;
        if (m.partner) {
            // Z jedné strany na druhou „za mými zády" – oblouk pod spodním okrajem.
            cx = (from.x + to.x) / 2;
            cy = stageBottom() + 120;
        } else if (mine) {
            // Posun okruhu o jedno místo: mírně vyklenutý ven od středu stolu.
            const mx = (from.x + to.x) / 2, my = (from.y + to.y) / 2;
            cx = mx + (mx - center.x) * 0.25;
            cy = my + (my - center.y) * 0.25;
        } else {
            // Dva jiní: protilehlé oblouky, ať si nejdou hlavou proti sobě.
            const sign = k === 0 ? 1 : -1;
            cx = (from.x + to.x) / 2 - (to.y - from.y) * D.lift * sign;
            cy = (from.y + to.y) / 2 + (to.x - from.x) * D.lift * sign;
        }
        const aim = nearestAngle360(from.angle, to.angle);
        const proxy = { t: 0 };
        gameScene.tweens.add({
            targets: proxy, t: 1, duration: D.flyMs, delay: D.preMs, ease: 'Cubic.easeInOut',
            onUpdate: () => {
                if (!spr.active) return;
                const t = proxy.t, u = 1 - t;
                spr.x = u * u * from.x + 2 * u * t * cx + t * t * to.x;
                spr.y = u * u * from.y + 2 * u * t * cy + t * t * to.y;
                // Nad stolem portrét povyroste (jen ten, kdo opravdu mění místo – posun
                // okruhu je jen změna pohledu) a před dosednutím se srovná do měřítka
                // CÍLOVÉHO sedadla (na mobilu se soupeři a spodní místo liší).
                const grow = (mine && !m.partner) ? 1 : 1 + (D.grow - 1) * Math.sin(Math.PI * t);
                spr.setScale((from.scale + (to.scale - from.scale) * t) * grow);
                spr.setAngle(from.angle + (aim - from.angle) * t);
            },
        });
    });
    // Pojistka: kdyby stav nedorazil (odpojení), nenech stůl napořád bez soupeřů.
    App.seatSwapTimer = gameScene.time.delayedCall(seatSwapMs() + 4000, () => _seatSwapRelease());
}

// Konec cinematiky výměny míst: pryč s portréty, deska zase kreslí všechna sedadla.
function _seatSwapRelease(rerender = true) {
    if (App.seatSwapTimer) { App.seatSwapTimer.remove(false); App.seatSwapTimer = null; }
    (App.seatSwapSprites || []).forEach(spr => { if (spr && spr.active) spr.destroy(); });
    App.seatSwapSprites = [];
    if (App.seatSwapHide) { App.seatSwapHide = null; if (rerender && gameScene) renderUI(); }
}

function _playCardAnim(data) {
    if (!gameScene || !state) return;   // divák (myIndex === null) animace také vidí
    const deck    = deckTopPos();      // vrch balíčku (odkud karta vzlétá / kam dosedá)
    const discard = discardTopPos();   // vrch odhozu (ne základna) – ať karty dosednou na hromádku
    // Karta, která z odhozu STARTUJE, vzlétá z místa, kde hromádka právě je – `discard` je
    // cíl a během zvedání/spouštění balíčků (Hokynářství) míří tam, kam hromádka jede.
    const discardSrc = _rightPilePos();

    // Server posílá vizuální slot v jednotné konvenci „slot 0 = zbraň": 0 = výzbroj,
    // 1+k = k-tá karta na stole. Přesně tak kreslím SVŮJ stůl (na slotu 0 je zbraň, a
    // když žádnou nemám, výchozí Colt .45 – viz drawMyArea). Soupeři Colt nezobrazují,
    // takže bez zbraně jim jeden slot ubývá → index posuň o 1 dolů. Bez toho letěla
    // krádež/odhoz z cizího stolu (a Krytý vůz/Kankán na vlastní stůl) o kartu vedle.
    const getBoardPos = (playerIdx, boardIdx = 0) => {
        const view = myIndex === null ? 0 : myIndex;
        const p = state?.players?.[playerIdx];
        const hasWeapon = !!(p?.weapon && p.weapon.id !== -1);
        const idx = (playerIdx !== view && !hasWeapon && boardIdx > 0) ? boardIdx - 1 : boardIdx;
        return getBoardCardPos(playerIdx, idx);
    };

    // Úhel, pod kterým jsou renderované karty daného hráče (viz drawOpponents):
    // já/spodní 0°, vlevo 90°, nahoře 180°, vpravo −90°. Stranu bereme ze stejného
    // zdroje jako renderer (kotvy soupeřů), ne z kvadrantové heuristiky.
    const sideAngle = (playerIdx) => {
        const view = myIndex === null ? 0 : myIndex;
        if (playerIdx === view) return 0;
        const total = state.players.length;
        const diff = (playerIdx - view + total) % total;
        const side = getOpponentAnchors(total)[diff - 1]?.side;
        return side === 'left' ? 90 : side === 'right' ? -90 : side === 'top' ? 180 : 0;
    };
    // Velikost karet na boardu daného hráče: já scaleMe, soupeři scaleOpp (u kompaktní
    // řady na mobilu se dopočítává ze šířky sloupce, proto přes oppScale).
    // area 'hand' = karta leží ve vějíři ruky (u kompaktní řady menší než na stole).
    const sideScale = (playerIdx, area) => (area === 'hand')
        ? _renderHandScale(playerIdx) : _renderSideScale(playerIdx);
    // Velikost karty ležící na balíčku / v odhozu – odtud karty vzlétají a sem dosedají.
    const pileScale = () => currentLayout().scaleDeck;

    // holdUntil predikáty pro letové animace: karta je už ve stavu odhozu / na boardu daného
    // hráče. Letící sprite se drží na cíli, dokud to neplatí (jinak po doletu problikne stará
    // karta na cíli, než dorazí room_update s tou novou).
    const inDiscard = (id) => (state?.deck?.discardPile || []).some(c => c.id === id);
    const onBoardOf = (playerIdx, id) => {
        const p = state?.players?.[playerIdx];
        return !!p && ((p.board || []).some(c => c.id === id) || p.weapon?.id === id);
    };

    switch (data.type) {
        // Lucky Duke si vybral: vybraná karta letí do odhozu první, nevybraná za ní.
        // Teprve pak jde ve frontě výsledek checku (vězení/dynamit) – tak, jak karty
        // ve skutečnosti leží na hromádce odhozu.
        case 'lucky_duke_result':
            playLuckyDukeResult(data.chosenId, !!data.park);
            break;
        // Ozbrojení a nebezpeční – Stepní běžec rozhodnut: sejmutá karta zaparkovaná
        // uprostřed (parkCheckCard v game.js) sjede do odhozu. Fronta za ní drží výsledek
        // sejmutí i nové sejmutí (bug 99). Bez zaparkované karty (pozdní připojení,
        // zahozená animace) nic – trvá ale stejně u všech, ať se fronty nerozejdou.
        case 'check_park_release':
            releaseCheckPark(data.cardId);
            break;
        // Rozšíření High Noon: šerif odkrývá kartu události. Rub z balíčku vyletí
        // doprostřed obrazovky, zvětší se, překlopí na líc, chvíli tam vydrží (ať ji
        // všichni přečtou) a pak dosedne zmenšený na místo platné karty vedle balíčku.
        // Na cílovém místě pak parkuje, dokud ji stav nemá na hromádce odkrytých.
        case 'high_noon_reveal': {
            const A = HN_ANIM;
            const BIG = 0.8, CX = 960, CY = 540;
            // Stejná cinematika pro všechny tři balíčky událostí – liší se jen místem na
            // stole a prefixem textur (data.deck: 'hn' | 'ff' | 'wws', viz server/anim.js).
            const which = (data.deck === 'ff' || data.deck === 'wws') ? data.deck : 'hn';
            const prefix = eventTexPrefix(which);
            const slot = eventSlot(which);
            const faceTex = eventTexPrefix(which, data) + data.art;
            const backKey = prefix + 'back';
            const backTex = gameScene.textures.exists(backKey) ? backKey : 'card_back';
            // Kartu odkrývá šerif na začátku svého tahu; stav s ním na tahu dorazí až po
            // celé cinematice (fronta), takže hráče na tahu přepneme rovnou teď – jinak
            // po celou dobu odkrývání svítí ten předchozí.
            if (data.playerIdx !== undefined && state) {
                // Přeskočil-li se tah na JINÉHO hráče, je všechno, na co čekal ten
                // předchozí, hotové – jen to k nám ještě nedorazilo (stav čeká ve frontě
                // za cinematikou). Fáze se proto srovná na PLAY nového hráče na tahu:
                //   • jinak by `pendingActor` pořád ukazoval na předchozího hráče a ten
                //     by po celou cinematiku svítil oranžově „čeká se na něj" (odhoz nad
                //     limit, zásah Madam Zuzany / Roubíku, sejmutí Vendety…),
                //   • a novému hráči na tahu by ruka zůstala šedá (isPlayTurn se ptá na
                //     fázi), takže by se karty rozsvítily až po dojezdu cinematiky.
                // Karta Divokého západu se otáčí UPROSTŘED tahu (zahraný Dostavník/Wells
                // Fargo), tam se tah neposunul a čekající rozhodnutí platí dál – proto se
                // fáze srovnává jen při skutečné změně hráče na tahu.
                if (data.playerIdx !== state.currentPlayerIndex) state.phase = 'PLAY';
                state.currentPlayerIndex = data.playerIdx;
                App.blockInput = true;
            }
            if (!gameScene.textures.exists(faceTex) || !slot) { renderUI(); break; }   // art se ještě nedotáhl
            // Balíček událostí musí ubýt HNED se startem animace (karta z něj odchází),
            // ne až se stavem na konci – u poslední karty (Pravé poledne / Fistful of Cards)
            // by jinak zůstal ležet prázdný „poslední rub" po celou cinematiku. Uklidí se
            // po dojezdu.
            if (data.remaining !== undefined) {
                if (which === 'ff') App.ffDeckLeft = data.remaining;
                else if (which === 'wws') App.wwsDeckLeft = data.remaining;
                else App.hnDeckLeft = data.remaining;
            }
            renderUI();

            const spr = gameScene.add.image(slot.deckX, slot.y, backTex)
                .setScale(0.3).setDepth(880);

            // preMs: karta chvíli jen leží (je vidět, kdo je na tahu), teprve pak vyletí.
            gameScene.tweens.add({ targets: spr, x: CX, y: CY, delay: A.preMs, duration: A.flyMs, ease: 'Power2' });
            gameScene.tweens.add({ targets: spr, scaleX: BIG, scaleY: BIG, delay: A.preMs, duration: A.flyMs, ease: 'Power2' });

            gameScene.time.delayedCall(A.preMs + A.flyMs + A.holdBackMs, () => {
                if (!spr.active) return;
                gameScene.tweens.add({
                    targets: spr, scaleX: 0, duration: A.flipMs / 2, ease: 'Sine.easeIn',
                    onComplete: () => {
                        if (!spr.active) return;
                        spr.setTexture(faceTex);
                        gameScene.tweens.add({ targets: spr, scaleX: BIG, duration: A.flipMs / 2, ease: 'Sine.easeOut' });
                    }
                });
            });

            // Požehnání / Prokletí přebarvují všechny karty ve hře – marky na texturách
            // card_<id> se proto přepečou. Děje se to hned po překlopení, uvnitř výdrže
            // karty uprostřed obrazovky: nic jiného se v tu chvíli neanimuje (boti jsou
            // blokovaní, stav čeká ve frontě), takže případné škubnutí není vidět.
            // Jen pro balíček High Noon: odkrytí karty Fistfulu s přebarvením nic nedělá
            // a volání s null by právě platné Požehnání/Prokletí zrušilo.
            if (which === 'hn') {
                gameScene.time.delayedCall(A.preMs + A.flyMs + A.holdBackMs + A.flipMs + 120, () => {
                    applySuitOverride(gameScene, suitOverrideForEvent(data.key));
                });
            }

            gameScene.time.delayedCall(A.preMs + A.flyMs + A.holdBackMs + A.flipMs + A.holdFaceMs, () => {
                if (!spr.active) return;
                // Zvednutí při hokynářství se mohlo mezitím změnit → spočítat slot znovu.
                const to = eventSlot(which) || slot;
                gameScene.tweens.add({
                    targets: spr, x: to.activeX, y: to.y, scaleX: 0.3, scaleY: 0.3,
                    duration: A.toSlotMs, ease: 'Power2',
                    // Karta na cílovém místě PARKUJE, dokud ji stav nemá na hromádce –
                    // stav dorazí až po dojezdu animace (fronta), takže bez parkování by
                    // na okamžik zmizela úplně.
                    onComplete: () => holdThenFinish(spr,
                        () => (which === 'ff' ? state?.activeFistful?.id
                             : which === 'wws' ? state?.activeWws?.id
                             : state?.activeEvent?.id) === data.id,
                        () => {
                            if (spr.active) spr.destroy();
                            if (which === 'ff') App.ffDeckLeft = null;
                            else if (which === 'wws') App.wwsDeckLeft = null;
                            else App.hnDeckLeft = null;
                            renderUI();
                        })
                });
            });
            break;
        }
        case 'draw': {
            // Opuštěný důl (Fistful): ve FÁZI 1 se líže z ODHOZU, kde karta leží lícem
            // nahoru. Musí z něj proto zmizet hned se startem letu (jinak tam viditelně
            // leží celý let) a nikde se nepřeklápí rub→líc – server ji v tom případě
            // posílá VŠEM, protože ji celý stůl viděl dopředu. Že to byla fáze 1, říká
            // `fromDiscard` od serveru; sám klient by to z (opožděného) stavu nepoznal.
            const _fromDiscard = !!data.fromDiscard;
            const mineDone = mineTakeFromPile(_fromDiscard ? data.cardId : null);
            const _mineFace = _fromDiscard && data.cardId != null;
            // Divoký západ: za posledním líznutím Dostavníku / Wells Farga jde do fronty
            // cinematika odkrytí karty události (4,6 s) a stav čeká až za ní – karta by se
            // tak v ruce objevila teprve po ní (bug 67). Server proto majiteli poslal i její
            // DATA (stageCard) a my ji do ruky položíme rovnou: vějíř se hned rozestoupí na
            // finální počet, letící karta míří na svůj skutečný slot (gatedSlotPos) a po
            // dosednutí se odkryje. Stav ji za cinematikou jen potvrdí (je to plný snímek,
            // takže se nic rozejít nemůže) a `holdUntil` v animateDrawToMyHand je tím rovnou
            // splněné – sprite tedy na cíli neparkuje přes celou cinematiku.
            // Server posílá VŠECHNY karty líznuté v téhle fázi (bug 70): při rychlém
            // dvojkliku nemáme ve stavu ani tu předchozí – stav po ní odešel až po tomhle
            // líznutí, tedy taky za cinematikou. Bez ní by obě karty mířily na stejný slot
            // a sprite předchozí by tu poslední překryl. Co už ve stavu je, přeskočíme.
            const _stageHand = data.stageCards && myIndex !== null && data.playerIdx === myIndex
                ? state.players?.[myIndex]?.hand : null;
            if (_stageHand) {
                let _staged = false;
                data.stageCards.forEach(sc => {
                    if (sc && !_stageHand.some(c => c.id === sc.id)) { _stageHand.push(sc); _staged = true; }
                });
                if (_staged) registerCardTexAliases(state);
            }
            // Majitel: reveal flip do finálního slotu + staging (objeví se po dosednutí).
            // Pod dolem bez překlápění (faceUp) – karta z odhozu už lícem nahoru je.
            const _src = _fromDiscard ? discardSrc : deck;
            if (!animateDrawToMyHand(data.playerIdx, data.cardId, _src.x, _src.y,
                                     _mineFace ? { faceUp: true, onComplete: mineDone } : {})) {
                // Soupeřova karta zůstává skrytá (rub), míří do jeho vějíře ruky – a dotočí
                // se z orientace balíčku (0°) do orientace jeho ruky (bok = ±90°, protější = 180°).
                // Rychlá líznutí za sebou: než dorazí room_update, posílají se na STEJNÝ slot
                // a překrývají se ve stejné hloubce (blikání/špatné vrstvy). Držíme proto počet
                // právě letících líznutí u daného soupeře – každé další míří o slot dál a má
                // vyšší depth (pozdější karta navrch).
                const pIdx = data.playerIdx;
                App.oppDrawPending = App.oppDrawPending || {};
                const pending = App.oppDrawPending[pIdx] || 0;
                App.oppDrawPending[pIdx] = pending + 1;
                const oldLen = state.players?.[pIdx]?.hand?.length ?? 0;
                const slot = oldLen + pending;
                const target = getHandSlotPos(pIdx, slot, slot + 1);
                // exactAngle: u hráče PŘÍMO NAPROTI (nahoře, 180°) by se rotace bez něj
                // srovnala na 0° (symetrie rubu) → karta letí „placatě" a dosedne v MOJÍ
                // orientaci místo jeho vějíře (pak by po room_update přeskočila na 180°).
                // Se 180° se viditelně dotočí do jeho orientace, jako rozdání přes stůl.
                // startScale/endScale: karta vzlétne ve velikosti balíčku a za letu se
                // zmenší na velikost vějíře v soupeřově ruce (na mobilu je jeho vějíř
                // výrazně menší než balíček – bez toho karta dosedla a teprve pak skočila).
                // Totéž jako staging majitele výš, jen pro CIZÍ ruku: za posledním líznutím
                // Dostavníku / Wells Farga čeká stav až za cinematikou karty události, takže
                // by se soupeři karta v ruce objevila teprve po ní. Server proto poslal, kolik
                // karet má po líznutí v ruce (`stageHandLen`), a my mu je PŘI DOSEDNUTÍ
                // doplníme. Do skryté ruky jde placeholder bez ID (to pošle i redakce), do
                // odkryté (Sacagaway, debug, divák hry botů – tam přišla varianta majitele
                // i se `stageCards`) skutečné karty, jinak by se s příchodem stavu přetočily.
                const stageOpp = () => {
                    const h = state?.players?.[pIdx]?.hand;
                    if (!h) return;
                    let staged = false;
                    if (data.stageCards && handFaceUp(pIdx)) {
                        data.stageCards.forEach(sc => {
                            if (sc && !h.some(c => c.id === sc.id)) { h.push(sc); staged = true; }
                        });
                        if (staged) registerCardTexAliases(state);
                    }
                    while (h.length < (data.stageHandLen || 0)) { h.push({ id: null, _placeholder: true }); staged = true; }
                    if (staged) renderUI();
                };
                const oppDone = () => {
                    App.oppDrawPending[pIdx] = Math.max(0, (App.oppDrawPending[pIdx] || 1) - 1);
                    stageOpp();
                    mineDone();
                };
                if (_mineFace) {
                    // Důl: soupeř bere VEŘEJNOU vrchní kartu odhozu (líc) do SKRYTÉ ruky,
                    // takže se za letu musí přetočit lícem→rub (reverse) – stejně jako
                    // u Pedra Ramireze. Bez toho by z hromádky, na které karta viditelně
                    // ležela lícem nahoru, odletěl rub a přetočení by nebylo vidět vůbec.
                    animateCardFlip(_src.x, _src.y, target.x, target.y, 'card_back', getCardTex(data.cardId),
                        { flip: hideIntoHand(pIdx), reverse: true, startAngle: 0, endAngle: sideAngle(pIdx),
                          startScale: pileScale(), endScale: sideScale(pIdx, 'hand'),
                          duration: 380, onComplete: oppDone,
                          // Drž, dokud karta z odhozu opravdu nezmizí ve stavu – jinak by ji
                          // opožděný broadcast po zhasnutí brány na okamžik vrátil na hromádku.
                          holdUntil: () => !inDiscard(data.cardId) });
                } else if (!hideIntoHand(pIdx) && data.cardId != null) {
                    // Sacagaway (Divoký západ): ruka soupeře je odkrytá, takže se líznutá
                    // karta za letu odhalí (rub→líc) a dosedne lícem nahoru – jinak by
                    // dosedl rub a s příchodem stavu by přeskočil na líc. ID sem posílá
                    // server (emitAnimPrivate jde pod Sacagaway veřejně, viz server/anim.js).
                    animateCardFlip(_src.x, _src.y, target.x, target.y, 'card_back', getCardTex(data.cardId),
                        { flip: true, startAngle: 0, endAngle: sideAngle(pIdx),
                          startScale: pileScale(), endScale: sideScale(pIdx, 'hand'),
                          duration: 380, onComplete: oppDone });
                } else {
                    animateCard(_src.x, _src.y, target.x, target.y, 'card_back', 380, oppDone,
                        { startAngle: 0, endAngle: sideAngle(pIdx), exactAngle: true, depth: 800 + pending,
                          startScale: pileScale(), endScale: sideScale(pIdx, 'hand') });
                }
            }
            break;
        }
        case 'discard':
        case 'hand_to_discard': {
            const fromIdx = data.fromPlayerIdx ?? data.playerIdx;
            const from = getMyPlayedCardPos(fromIdx, data.cardId);
            const faceTex = getCardTex(data.cardId);
            // Fistful – Opuštěný důl: odhoz nad limit karet (FÁZE 3) jde lícem dolů na
            // DOBÍRACÍ balíček. Říká to server (`toDeck`), ne klientský dohad – jen on ví,
            // jestli se důl v tomhle tahu vůbec uplatnil. Všechny ostatní odhozy (zahrané
            // karty, obrana, Ruská ruleta, schopnosti) letí do odhozu jako vždycky.
            const toDeck = !!data.toDeck;
            const dest = toDeck ? deckTopPos() : discard;
            // Kartu odeber z ruky odesílatele TEĎ, se startem animace (pozici `from` už máme) –
            // ať zmizí z ruky přesně když karta vzlétne (dřív mizela pozdě, až po doletu, když
            // dorazil room_update). Platí pro soupeře i pro mě.
            _liftCardFromHand(fromIdx, data.cardId);
            // V odhozu kartu skryj, dokud nedoletí – jinak naskočí navrch dřív, než dorazí.
            App.discardAnimHideId = data.cardId;
            renderUI();
            const done = () => { if (App.discardAnimHideId === data.cardId) { App.discardAnimHideId = null; renderUI(); } };
            // Vlastník kartu zná (líc); ostatní ji měli v ruce skrytou → překlopení rub→líc.
            // Karta se přitom dotočí z orientace ruky odesílatele (bok = ±90°, protější = 180°)
            // do orientace odhozu (0°); flip se „prostorově" složí po hraně dané tou orientací.
            // startScale = velikost karty v ruce odesílatele (soupeř 0.27, já 0.36), ať karta
            // nevzlétne o kus větší než ostatní karty v ruce.
            // Sacagaway (Divoký západ): ruka je odkrytá, karta tedy nemá co odhalovat.
            const isMine = !revealFromHand(fromIdx);
            animateCardFlip(from.x, from.y, dest.x, dest.y, 'card_back', faceTex,
                { flip: !isMine, startScale: sideScale(fromIdx, 'hand'), endScale: 0.3, duration: 380, onComplete: done,
                  startAngle: sideAngle(fromIdx), endAngle: 0,
                  holdUntil: toDeck ? null : () => inDiscard(data.cardId),
                  ...(toDeck ? { mineLand: true } : {}) });
            break;
        }
        // A Fistful of Cards – Ranč: hráč mění N karet naráz. Karty odlétají do odhozu
        // PO JEDNÉ (stagger), ale celá dávka je JEDNA položka fronty – fronta ji proto
        // nemůže rozpadnout ani zahodit kvůli zaostávání a stav (fáze lízání) dorazí až
        // za poslední dosedlou kartou. Vlastní let je totožný s `hand_to_discard`.
        case 'ranch_discard': {
            const ids = (data.cardIds || []).filter(id => id != null);
            ids.forEach((cardId, k) => {
                setTimeout(() => {
                    if (!gameScene) return;
                    // Pozici čti až TEĎ: předchozí karty už z vějíře odešly a ruka se
                    // přeskládala, takže slot z okamžiku přijetí animace by byl vedle.
                    const from = getMyPlayedCardPos(data.playerIdx, cardId);
                    _liftCardFromHand(data.playerIdx, cardId);
                    App.discardAnimHideId = cardId;
                    renderUI();
                    const done = () => { if (App.discardAnimHideId === cardId) { App.discardAnimHideId = null; renderUI(); } };
                    animateCardFlip(from.x, from.y, discard.x, discard.y, 'card_back', getCardTex(cardId),
                        { flip: revealFromHand(data.playerIdx), duration: RANCH_ANIM.cardMs, onComplete: done,
                          startScale: sideScale(data.playerIdx, 'hand'), endScale: pileScale(),
                          startAngle: sideAngle(data.playerIdx), endAngle: 0,
                          holdUntil: () => inDiscard(cardId) });
                }, k * RANCH_ANIM.staggerMs);
            });
            break;
        }
        case 'hand_to_board': {
            const boardIdx = data.boardIdx ?? 0;
            const from = getMyPlayedCardPos(data.playerIdx, data.cardId);
            // Cíl počítej, jako by karta na boardu UŽ byla – jinak je skupina o kartu užší
            // a karta dosedne vedle (obzvlášť u protějšího hráče), než ji tam room_update
            // přidá a skupina se rozšíří. Phantom jen pro výpočet pozice (hned sundáme).
            const destBoard = state?.players?.[data.playerIdx]?.board;
            let to;
            if (destBoard && boardIdx > 0) {
                destBoard.push({ _phantom: true });
                to = getBoardPos(data.playerIdx, boardIdx);
                destBoard.pop();
            } else {
                to = getBoardPos(data.playerIdx, boardIdx);
            }
            // Kartu odeber z ruky hráče se startem animace (pozici `from` už máme) – ať zmizí
            // z ruky, když vzlétne, ne pozdě po doletu room_update.
            _liftCardFromHand(data.playerIdx, data.cardId);
            const ang = sideAngle(data.playerIdx);
            const sc = sideScale(data.playerIdx);
            const scFrom = sideScale(data.playerIdx, 'hand');   // vzlétá z vějíře ruky
            const hold = () => onBoardOf(data.playerIdx, data.cardId);
            // Sacagaway: cizí ruka je odkrytá, takže se karta na stůl jen přesune (bez odhalení).
            if (!revealFromHand(data.playerIdx)) {
                // Svou modrou/zbraň znám → jen letí na board (bez odhalování), ve VELIKOSTI
                // karty na mém boardu (0.36, ne malý default). holdUntil brání probliknutí.
                animateCardFlip(from.x, from.y, to.x, to.y, 'card_back', getCardTex(data.cardId),
                    { flip: false, startAngle: ang, endAngle: ang, startScale: scFrom, endScale: sc, duration: 400, holdUntil: hold });
            } else {
                // Cizí modrá/zbraň se ostatním teprve odhalí (rub→líc) a usadí v orientaci
                // vykládajícího hráče (bok = ±90°, protější = 180°) → flip s rotací i po hraně.
                animateCardFlip(from.x, from.y, to.x, to.y, 'card_back', getCardTex(data.cardId),
                    { flip: true, startAngle: ang, endAngle: ang, startScale: scFrom, endScale: sc, duration: 400, holdUntil: hold });
            }
            break;
        }
        case 'panic_sequence': {
            // Divoký západ – Sacagaway: z odkryté ruky se pořád bere NÁHODNĚ (FAQ Q17),
            // takže si ji oběť nejdřív otočí lícem dolů a zamíchá. Celá sekvence se o to
            // gesto odloží a přehraje se pak beze změny – vějíř už je rubem nahoru.
            if (data.area === 'hand' && !data._sacaDone && _sacaStealGesture(data.targetIdx)) {
                // 380 = 320 (noha k oběti) + rezerva: kartu z vějíře odebírá až `afterReach`,
                // tedy onComplete tweenu – bez rezervy by se přetáčení zpátky nahoru trefilo
                // do okamžiku, kdy tam ukradená karta ještě je, a problikla by dvakrát.
                _sacaHandGesture(data.targetIdx, 380, () => _playCardAnim({ ...data, _sacaDone: true }));
                break;
            }
            // `fromBoardIdx` = zdrojová karta neleží v ruce, ale na STOLE útočníka: zelený
            // Krytý vůz (Dodge City) se aktivuje ze stolu, ale sekvence je jinak stejná
            // jako u Paniky (nálet na cílovou kartu → karta do odhozu, ukradená k útočníkovi).
            const fromBoard = data.fromBoardIdx != null;
            const atk = fromBoard ? getBoardPos(data.attackerIdx, data.fromBoardIdx)
                                  : getMyPlayedCardPos(data.attackerIdx, data.cardId);
            const isBoard = data.area !== 'hand';
            // Z ruky: přesný slot vějíře (stolenIndex), ne obecná kotva ruky.
            const handSrc = isBoard ? null : _stolenHandSlot(data.targetIdx, data.stolenIndex);
            const from = isBoard
                ? getBoardPos(data.targetIdx, data.boardIdx ?? 1)
                : handSrc.pos;
            const panicTex = getCardTex(data.cardId);
            const atkAngle = sideAngle(data.attackerIdx);
            const tgtAngle = sideAngle(data.targetIdx);
            // Karta na stole je veřejná (líc), takže se za letu neodhaluje ani u soupeřů.
            const isMyPanic = fromBoard || !revealFromHand(data.attackerIdx);
            const revealStolen = () => { if (data.stolenCardId) { App.stealHideIds.delete(data.stolenCardId); renderUI(); } };
            // Paniku odeber z ruky útočníka teprve TEĎ, když ji zvedá animace (atk se už
            // spočítal z její pozice) – ať z ruky nezmizí dřív, než začne letět. Zelenou
            // kartu ze stolu místo toho jen skryj (stav ji odtud sundá až po doletu).
            if (fromBoard) { App.stealHideIds.add(data.cardId); renderUI(); }
            else _liftCardFromHand(data.attackerIdx, data.cardId);
            // Velká vlaková loupež: vagon (Osobní / Zavazadlový vůz) nejde do odhozu, ale pod
            // balíček vagonů – a ukradený vagon letí na STŮL zloděje (toBoard), ne do ruky.
            const srcRail = fromBoard && typeof gtrIsRailcarId === 'function' && gtrIsRailcarId(data.cardId);
            const afterReach = () => {
                // Panika letí dál do odhozu a srovná se do 0°. exactAngle: leží LÍCEM nahoru,
                // takže 0° ≠ 180° – u cíle naproti by ji nearestCardAngle nechal ležet vzhůru
                // nohama (a v odhozu by pak po room_update „přeskočila" do správné orientace).
                const srcDone = fromBoard ? () => { App.stealHideIds.delete(data.cardId); renderUI(); } : null;
                if (srcRail) gtrFlyUnder(data.cardId, from, { ang: tgtAngle, sc: 0.3 }, srcDone);
                else animateCard(from.x, from.y, discard.x, discard.y, panicTex, 250, srcDone,
                    { startAngle: tgtAngle, endAngle: 0, exactAngle: true, startScale: 0.3, endScale: 0.3,
                      holdUntil: () => inDiscard(data.cardId) });
                if (data.toBoard && data.stolenCardId != null) {
                    _hideStolenBoardCard(data);
                    App.stealHideIds.add(data.stolenCardId);
                    const toB = getBoardPos(data.attackerIdx, data.toBoardIdx ?? 1);
                    animateCard(from.x, from.y, toB.x, toB.y, getCardTex(data.stolenCardId), 320, revealStolen,
                        { startAngle: tgtAngle, endAngle: atkAngle, exactAngle: true,
                          startScale: sideScale(data.targetIdx), endScale: sideScale(data.attackerIdx) });
                    return;
                }
                // Ukradenou kartu z výzbroje/stolu skryj AŽ TEĎ, když se odlepuje (jinak
                // by z boardu zmizela hned a teprve po doletu paniky vylétla z prázdna).
                if (isBoard && data.stolenCardId) _hideStolenBoardCard(data);
                // Panika z RUKY: kartu (rub) uber cíli TEĎ, když se odlepuje k útočníkovi
                // – ať ji nedrží déle, než letí (dřív mizela až s room_update = viditelně
                // pozdě) a ať zmizí SPRÁVNÁ karta (slot ze stolenIndex, ne poslední).
                else _removeStolenFromHand(data.targetIdx, handSrc.slot);
                // Ukradená karta zpět k útočníkovi: majitel ji vidí (z ruky skrytě →
                // flip, z výzbroje/stolu lícem → jen růst) + staging do slotu. Cíl letu =
                // KONCOVÝ slot ruky útočníka (ne střed vějíře). Dotočí se z orientace cíle
                // (bok ±90°, protější 180°) do mojí orientace ruky (0°).
                if (!animateDrawToMyHand(data.attackerIdx, data.stolenCardId, from.x, from.y,
                        { duration: 320, faceUp: isBoard, onComplete: revealStolen, startAngle: tgtAngle,
                          startScale: sideScale(data.targetIdx, isBoard ? 'board' : 'hand') })) {
                    const dLen = state?.players?.[data.attackerIdx]?.hand?.length ?? 0;
                    const toAtk = getHandSlotPos(data.attackerIdx, dLen, dLen + 1);
                    if (isBoard && data.stolenCardId) {
                        // Viditelná karta ze stolu mizí do SKRYTÉ ruky jiného hráče → pro
                        // ostatní se za letu překlopí lícem→rub (jako u Ragtime), zmenší se
                        // na velikost jeho ruky a dotočí do jeho orientace.
                        // Sacagaway: ruka útočníka je odkrytá → karta se neschovává, jen doletí.
                        animateCardFlip(from.x, from.y, toAtk.x, toAtk.y, 'card_back', getCardTex(data.stolenCardId),
                            { flip: hideIntoHand(data.attackerIdx), reverse: true, startAngle: tgtAngle, endAngle: atkAngle,
                              startScale: sideScale(data.targetIdx), endScale: sideScale(data.attackerIdx, 'hand'),
                              duration: 320, onComplete: revealStolen });
                    } else {
                        // Skrytá karta z ruky do ruky: jen rub. exactAngle – mezi hráči
                        // naproti (180°) by se rotace jinak zrušila a karta letí „placatě".
                        animateCard(from.x, from.y, toAtk.x, toAtk.y, 'card_back', 320, revealStolen,
                            { startAngle: tgtAngle, endAngle: atkAngle, exactAngle: true, scale: sideScale(data.attackerIdx, 'hand') });
                    }
                }
            };
            // 1. leg: svoji paniku znám (líc rovnou); cizí (botí) se za letu odhalí (rub→líc).
            // Otočí se z orientace útočníka do orientace cíle (exactAngle – líc nahoru, viz
            // výše; flip varianta níž se točí přesně vždy, tady je to potřeba doplnit ručně,
            // ať na kartu v obou případech navazuje 2. leg ze stejného úhlu).
            if (isMyPanic) {
                animateCard(atk.x, atk.y, from.x, from.y, panicTex, 320, afterReach,
                    { startAngle: atkAngle, endAngle: tgtAngle, exactAngle: true,
                      startScale: fromBoard ? sideScale(data.attackerIdx) : 0.3, endScale: 0.3 });
            } else {
                animateCardFlip(atk.x, atk.y, from.x, from.y, 'card_back', panicTex,
                    { flip: true, startAngle: atkAngle, endAngle: tgtAngle, startScale: 0.3, endScale: 0.3, duration: 320, onComplete: afterReach });
            }
            break;
        }
        case 'catbalou_sequence': {
            // Sacagaway: viz panic_sequence – ruka oběti se nejdřív otočí a zamíchá.
            if (data.area === 'hand' && !data._sacaDone && _sacaStealGesture(data.targetIdx)) {
                _sacaHandGesture(data.targetIdx, 380, () => _playCardAnim({ ...data, _sacaDone: true }));
                break;
            }
            // `fromBoardIdx` = zdrojová karta leží na STOLE útočníka (zelený Kankán se
            // aktivuje ze stolu); zbytek sekvence je stejný jako u Cat Balou.
            const fromBoard = data.fromBoardIdx != null;
            const atk = fromBoard ? getBoardPos(data.attackerIdx, data.fromBoardIdx)
                                  : getMyPlayedCardPos(data.attackerIdx, data.cardId);
            const isBoard = data.area !== 'hand';
            // Z ruky: přesný slot vějíře (stolenIndex), ne obecná kotva ruky.
            const handSrc = isBoard ? null : _stolenHandSlot(data.targetIdx, data.stolenIndex);
            const from = isBoard
                ? getBoardPos(data.targetIdx, data.boardIdx ?? 1)
                : handSrc.pos;
            const cbTex = getCardTex(data.cardId);
            const stolenTex = data.stolenCardId ? getCardTex(data.stolenCardId) : 'card_back';
            const atkAngle = sideAngle(data.attackerIdx);
            const tgtAngle = sideAngle(data.targetIdx);
            // Karta na stole je veřejná (líc), takže se za letu neodhaluje ani u soupeřů.
            const isMyCB = fromBoard || !revealFromHand(data.attackerIdx);
            const revealStolen = () => { if (data.stolenCardId) { App.stealHideIds.delete(data.stolenCardId); renderUI(); } };
            // Cat Balou odeber z ruky útočníka teprve TEĎ, když ji zvedá animace (atk se
            // už spočítal z její pozice) – ať z ruky nezmizí dřív, než začne letět. Zelenou
            // kartu ze stolu místo toho jen skryj (stav ji odtud sundá až po doletu).
            if (fromBoard) { App.stealHideIds.add(data.cardId); renderUI(); }
            else _liftCardFromHand(data.attackerIdx, data.cardId);
            // Velká vlaková loupež: vagon (Zavazadlový vůz, Vagon s uhlím) jde pod balíček vagonů.
            const srcRail = fromBoard && typeof gtrIsRailcarId === 'function' && gtrIsRailcarId(data.cardId);
            const afterReach = () => {
                // Cat Balou letí dál do odhozu a srovná se do 0° (exactAngle – líc nahoru,
                // u cíle naproti by jinak dosedla vzhůru nohama; viz panic_sequence).
                const srcDone = fromBoard ? () => { App.stealHideIds.delete(data.cardId); renderUI(); } : null;
                if (srcRail) gtrFlyUnder(data.cardId, from, { ang: tgtAngle, sc: 0.3 }, srcDone);
                else animateCard(from.x, from.y, discard.x, discard.y, cbTex, 250, srcDone,
                    { startAngle: tgtAngle, endAngle: 0, exactAngle: true, startScale: 0.3, endScale: 0.3,
                      holdUntil: () => inDiscard(data.cardId) });
                // Zničenou kartu z výzbroje/stolu skryj AŽ TEĎ, když se odlepuje.
                if (isBoard && data.stolenCardId) _hideStolenBoardCard(data);
                // Cat Balou z RUKY: kartu uber cíli TEĎ, když letí do odhozu – ať ji nedrží
                // déle, než letí, a ať zmizí SPRÁVNÁ karta (slot ze stolenIndex).
                else _removeStolenFromHand(data.targetIdx, handSrc.slot);
                // Odhozená (zničená) karta letí z cíle do odhozu a srovná se do 0°. Z RUKY
                // byla skrytá (rub) → za letu se přetočí na líc (reveal); z výzbroje/stolu
                // už byla lícem nahoru → jen srovnání bez překlopení.
                // Velká vlaková loupež: zničený vagon nejde do odhozu, ale pod balíček vagonů.
                const toRail = isBoard && typeof gtrIsRailcarId === 'function' && gtrIsRailcarId(data.stolenCardId);
                if (toRail) { gtrFlyUnder(data.stolenCardId, from, { ang: tgtAngle, sc: sideScale(data.targetIdx) }, revealStolen); return; }
                animateCardFlip(from.x, from.y, discard.x, discard.y, 'card_back', stolenTex,
                    { flip: !isBoard, startAngle: tgtAngle, endAngle: 0, startScale: 0.3, endScale: 0.3,
                      duration: 320, onComplete: revealStolen,
                      holdUntil: data.stolenCardId ? () => inDiscard(data.stolenCardId) : undefined,
                      });
            };
            // 1. leg: svou CB znám (líc); cizí (botí) se za letu odhalí (rub→líc). Otočí se
            // z orientace útočníka do orientace cíle.
            if (isMyCB) {
                animateCard(atk.x, atk.y, from.x, from.y, cbTex, 320, afterReach,
                    { startAngle: atkAngle, endAngle: tgtAngle, exactAngle: true,
                      startScale: fromBoard ? sideScale(data.attackerIdx) : 0.3, endScale: 0.3 });
            } else {
                animateCardFlip(atk.x, atk.y, from.x, from.y, 'card_back', cbTex,
                    { flip: true, startAngle: atkAngle, endAngle: tgtAngle, startScale: 0.3, endScale: 0.3, duration: 320, onComplete: afterReach });
            }
            break;
        }
        // A Fistful of Cards – Odražená střela: karta Bang! letí z ruky útočníka na
        // zasaženou vyloženou kartu a odtud rovnou do odhozu. Se zasaženou kartou se
        // tady NEhýbe – jestli přežije, se rozhodne až ve fázi RESPOND (její případný
        // odlet přijde zvlášť jako board_to_discard).
        case 'ricochet_shot': {
            const atk = getMyPlayedCardPos(data.attackerIdx, data.cardId);
            const to = getBoardPos(data.targetIdx, data.boardIdx ?? 0);
            const rcTex = getCardTex(data.cardId);
            const atkAngle = sideAngle(data.attackerIdx);
            const tgtAngle = sideAngle(data.targetIdx);
            const isMyShot = !revealFromHand(data.attackerIdx);
            // Kartu odeber z ruky útočníka teprve TEĎ, když ji zvedá animace (pozici
            // `atk` už máme) – ať z ruky nezmizí dřív, než začne letět.
            _liftCardFromHand(data.attackerIdx, data.cardId);
            const afterHit = () => {
                // Do odhozu se srovná do 0° (exactAngle – letí lícem nahoru, u cíle
                // naproti by jinak dosedla vzhůru nohama; viz catbalou_sequence).
                animateCard(to.x, to.y, discard.x, discard.y, rcTex, 250, null,
                    { startAngle: tgtAngle, endAngle: 0, exactAngle: true,
                      startScale: sideScale(data.targetIdx), endScale: pileScale(),
                      holdUntil: () => inDiscard(data.cardId) });
            };
            // 1. leg: svůj Bang! znám (líc); cizí se za letu odhalí (rub→líc).
            if (isMyShot) {
                animateCard(atk.x, atk.y, to.x, to.y, rcTex, 320, afterHit,
                    { startAngle: atkAngle, endAngle: tgtAngle, exactAngle: true,
                      startScale: sideScale(data.attackerIdx, 'hand'), endScale: sideScale(data.targetIdx) });
            } else {
                animateCardFlip(atk.x, atk.y, to.x, to.y, 'card_back', rcTex,
                    { flip: true, startAngle: atkAngle, endAngle: tgtAngle,
                      startScale: sideScale(data.attackerIdx, 'hand'), endScale: sideScale(data.targetIdx),
                      duration: 320, onComplete: afterHit });
            }
            break;
        }
        case 'jesse_jones_draw': {
            // Sacagaway: viz panic_sequence – Jesse Jones i El Gringo berou z ruky náhodně.
            // Jesse kartu z vějíře odebere hned se startem letu (přetočení zpátky tedy může
            // začít rovnou); u El Gringa ji ze stavu sundá až příchozí room_update, takže se
            // čeká na dolet (jinak by se v přetočeném vějíři objevila i ta právě letící).
            if (!data._sacaDone && _sacaStealGesture(data.fromPlayerIdx)) {
                _sacaHandGesture(data.fromPlayerIdx, data.isElGringo ? 420 : 0,
                                 () => _playCardAnim({ ...data, _sacaDone: true }));
                break;
            }
            const victim = state?.players?.[data.fromPlayerIdx];
            const vLen = victim?.hand?.length ?? 0;
            // Slot, ze kterého karta odchází: server posílá skutečný index (Jesse bere
            // náhodnou), jinak (starší el gringo) padáme na poslední kartu.
            const hasIdx = data.stolenIndex != null && data.stolenIndex >= 0 && data.stolenIndex < vLen;
            const slotIdx = hasIdx ? data.stolenIndex : Math.max(0, vLen - 1);
            const stolenCard = victim?.hand?.[slotIdx] || null;
            const from = victim ? getHandSlotPos(data.fromPlayerIdx, slotIdx, Math.max(1, vLen))
                                : getPlayerHandPos(data.fromPlayerIdx);
            const fromAngle = sideAngle(data.fromPlayerIdx);
            const drawerAngle = sideAngle(data.playerIdx);
            // Kartu uber z ruky cíle TEĎ (se startem animace) na SPRÁVNÉM indexu – ruka se
            // přeskládá hned, ne až po doletu room_update (dřív mizela poslední → přeskoky).
            if (!data.isElGringo && victim && vLen > 0) {
                victim.hand.splice(slotIdx, 1); renderUI();
            }
            // Majitel (Jesse) vidí ukradenou kartu (reveal flip) + staging do svého slotu.
            // Karta se navíc dotočí z orientace okradeného (bok ±90°, protější 180°) do mojí
            // orientace ruky (0°) – dřív jen překlápěla, ale netočila (ležela „na boku").
            if (!animateDrawToMyHand(data.playerIdx, data.cardId, from.x, from.y,
                    { duration: 380, startAngle: fromAngle, startScale: sideScale(data.fromPlayerIdx, 'hand') })) {
                const dLen = state?.players?.[data.playerIdx]?.hand?.length ?? 0;
                const to = getHandSlotPos(data.playerIdx, dLen, dLen + 1);   // koncový slot ruky Jesseho
                if (data.fromPlayerIdx === myIndex && stolenCard) {
                    // Jsem cíl a kartu znám → schová se (líc→rub) a otočí do orientace Jesseho.
                    animateCardFlip(from.x, from.y, to.x, to.y, 'card_back', getCardTex(stolenCard.id),
                        { flip: hideIntoHand(data.playerIdx), reverse: true, startAngle: fromAngle, endAngle: drawerAngle,
                          startScale: sideScale(data.fromPlayerIdx, 'hand'), endScale: sideScale(data.playerIdx, 'hand'), duration: 380 });
                } else {
                    // Jiný divák: jen rub, otočí se z orientace cíle do orientace Jesseho.
                    // exactAngle: cíl a Jesse přímo naproti (180° od sebe) by se bez něj
                    // srovnali na 0° a karta by letěla placatě – takhle se dotočí naplno.
                    animateCard(from.x, from.y, to.x, to.y, 'card_back', 380, null,
                        { startAngle: fromAngle, endAngle: drawerAngle, exactAngle: true, scale: sideScale(data.playerIdx, 'hand') });
                }
            }
            break;
        }
        case 'pedro_draw': {
            // Vrchní kartu odhozu skryj HNED se startem animace (jinak v odhozu zůstane
            // viditelná po celou dobu letu a zmizí až po něm), po doletu brána zhasne.
            App.discardFlyHideIds.add(data.cardId);
            renderUI();
            const pedroDone = () => { App.discardFlyHideIds.delete(data.cardId); renderUI(); };
            // Karta z odhozu (lícem nahoru) → bez otáčení, jen dolet + růst + staging.
            if (!animateDrawToMyHand(data.playerIdx, data.cardId, discardSrc.x, discardSrc.y, { faceUp: true, duration: 380, onComplete: pedroDone })) {
                // Soupeř bere veřejnou vrchní kartu odhozu (líc) do SKRYTÉ ruky → za letu
                // se musí přetočit lícem→rub (reverse), stejně jako krádež ze stolu u Ragtime.
                // Dřív doletěla pořád lícem nahoru a „přetočení" nebylo vidět vůbec. Zároveň
                // se dotočí do jeho orientace (bok ±90°, protější 180°) a zmenší na velikost
                // karet v jeho ruce; míří na KONCOVÝ slot vějíře, ne na obecnou kotvu.
                const dLen = state?.players?.[data.playerIdx]?.hand?.length ?? 0;
                const to = getHandSlotPos(data.playerIdx, dLen, dLen + 1);
                animateCardFlip(discardSrc.x, discardSrc.y, to.x, to.y, 'card_back', getCardTex(data.cardId),
                    { flip: hideIntoHand(data.playerIdx), reverse: true, startAngle: 0, endAngle: sideAngle(data.playerIdx),
                      startScale: 0.3, endScale: sideScale(data.playerIdx, 'hand'), duration: 380, onComplete: pedroDone });
            }
            break;
        }
        case 'claus_pick': {
            // Claus (Fistful) vybral kartu z odkryté řady pro toho, kdo je na řadě.
            // Slot zhasne HNED se startem letu (stav dorazí až po něm), karta doletí
            // do ruky příjemce. Líc znají jen Claus a příjemce (cardId), ostatní rub.
            const src = clausSlotPos(data.slot);
            const sc = (App.clausPanel && App.clausPanel.scale) || 0.3;
            // Úhel, pod kterým karta v řadě LEŽÍ: Clausovi rovně uprostřed stolu, ostatním
            // pod úhlem jeho sedadla (řada jim parkuje u něj – viz clausPanelLayout).
            const srcAngle = (App.clausPanel && App.clausPanel.angle) || 0;
            App.clausTakenSlots = App.clausTakenSlots || new Set();
            App.clausTakenSlots.add(data.slot);
            renderUI();
            // Sobě: karta letí na SVŮJ slot ve vějíři (staging jako u líznutí).
            if (animateDrawToMyHand(data.toIdx, data.cardId, src.x, src.y,
                    { faceUp: true, duration: 420, startScale: sc, startAngle: srcAngle })) break;
            const dLen = state?.players?.[data.toIdx]?.hand?.length ?? 0;
            const to = getHandSlotPos(data.toIdx, dLen, dLen + 1);
            const endScale = sideScale(data.toIdx, 'hand');
            if (data.cardId != null) {
                // Claus svou kartu zná → vidí ji odletět lícem a cestou se schovat.
                animateCardFlip(src.x, src.y, to.x, to.y, 'card_back', getCardTex(data.cardId),
                    { flip: hideIntoHand(data.toIdx), reverse: true, startAngle: srcAngle, endAngle: sideAngle(data.toIdx),
                      startScale: sc, endScale, duration: 420 });
            } else {
                // exactAngle: příjemce naproti (180°) by se bez něj srovnal na 0°.
                animateCard(src.x, src.y, to.x, to.y, 'card_back', 420, null,
                    { startAngle: srcAngle, endAngle: sideAngle(data.toIdx), exactAngle: true,
                      startScale: sc, endScale });
            }
            break;
        }
        case 'discard_to_hand': {
            // Karta se vrací z odhozu do ruky (Sid Ketchum – zrušené léčení).
            // U mě letí na svůj SKUTEČNÝ slot (staging přes pendingDrawIds, jako líznutí),
            // ne na fixní kotvu ruky – proto animateDrawToMyHand (líc nahoru, bez otáčení).
            // Opuštěného dolu se to netýká: zahrané ani odhozené karty ve fázi 2 na
            // dobírací balíček nechodí, takže se karta vrací z odhozu lícem nahoru.
            if (data.toPlayerIdx === myIndex &&
                animateDrawToMyHand(data.toPlayerIdx, data.cardId, discardSrc.x, discardSrc.y, { faceUp: true, duration: 400 })) {
                break;
            }
            // Cíl = KONCOVÝ slot jeho vějíře (ne střed ruky) a karta se cestou dotočí
            // z orientace odhozu (0°) do orientace jeho místa (bok ±90°, protější 180°) –
            // jinak dosedla do bočního vějíře „naležato". exactAngle: u protějšího hráče
            // by nearestCardAngle rotaci o 180° zrušil.
            const _jpLen = state?.players?.[data.toPlayerIdx]?.hand?.length ?? 0;
            const handPos = getHandSlotPos(data.toPlayerIdx, _jpLen, _jpLen + 1);
            const _jpAngle = sideAngle(data.toPlayerIdx);
            // Z odhozu je karta veřejná; do skryté ruky se za letu překlopí na rub.
            if (hideIntoHand(data.toPlayerIdx)) {
                animateCardFlip(discardSrc.x, discardSrc.y, handPos.x, handPos.y, 'card_back', getCardTex(data.cardId),
                    { flip: true, reverse: true, startAngle: 0, endAngle: _jpAngle,
                      startScale: pileScale(), endScale: sideScale(data.toPlayerIdx, 'hand'), duration: 400 });
            } else {
                animateCard(discardSrc.x, discardSrc.y, handPos.x, handPos.y, getCardTex(data.cardId), 400, null,
                    { startAngle: 0, endAngle: _jpAngle, exactAngle: true,
                      startScale: pileScale(), endScale: sideScale(data.toPlayerIdx, 'hand') });
            }
            break;
        }
        case 'ragtime_steal': {
            // Sacagaway: viz panic_sequence. Karta odlétá hned (žádná noha k cíli), takže
            // se vějíř přetáčí zpátky lícem nahoru rovnou se startem letu.
            // `chosen` = kartu vybral její majitel (Gary Looter bere odhoz nad limit) –
            // ruka se nemíchá, gesto z FAQ Q17 se tedy nehraje.
            if (data.area === 'hand' && !data.chosen && !data._sacaDone && _sacaStealGesture(data.targetIdx)) {
                _sacaHandGesture(data.targetIdx, 0, () => _playCardAnim({ ...data, _sacaDone: true }));
                break;
            }
            // Ragtime: ukradená karta letí od cíle (ruka/výzbroj/stůl) do ruky útočníka.
            // (Samotná Ragtime i „další" karta letí do odhozu přes hand_to_discard.)
            // Odpovídá druhé části paniky (afterReach) – bez první nohy (nic k cíli neletí).
            const isBoard = data.area !== 'hand';
            // Z MOJÍ ruky se ptej na ID, ne na slot: kartu, kterou jsem si vybral sám
            // (Divoký západ – Gary Looter bere můj odhoz nad limit, Youl Grinner dostává
            // vybranou kartu), z ruky odebral už klik (optimisticRemoveCard). Slot ve
            // vějíři tím přestal platit – let by vyšel z cizí pozice a `_removeStolenFromHand`
            // by mi z ruky sebral SOUSEDNÍ kartu, dokud nedorazí stav.
            const byId = !isBoard && data.stolenCardId != null &&
                         myIndex !== null && data.targetIdx === myIndex;
            // Z ruky: přesný slot vějíře (stolenIndex), ne obecná kotva ruky.
            const handSrc = (isBoard || byId) ? null : _stolenHandSlot(data.targetIdx, data.stolenIndex);
            const from = isBoard
                ? getBoardPos(data.targetIdx, data.boardIdx ?? 1)
                : (byId ? getMyPlayedCardPos(data.targetIdx, data.stolenCardId) : handSrc.pos);
            const tgtAngle = sideAngle(data.targetIdx);
            const atkAngle = sideAngle(data.attackerIdx);
            const revealStolen = () => { if (data.stolenCardId) { App.stealHideIds.delete(data.stolenCardId); renderUI(); } };
            // Kartu z výzbroje/stolu skryj (letí), z ruky uber cíli tu SPRÁVNOU (stolenIndex).
            if (isBoard && data.stolenCardId) _hideStolenBoardCard(data);
            else if (byId) _liftCardFromHand(data.targetIdx, data.stolenCardId);
            else _removeStolenFromHand(data.targetIdx, handSrc.slot);
            if (!animateDrawToMyHand(data.attackerIdx, data.stolenCardId, from.x, from.y,
                    { duration: 360, faceUp: isBoard, onComplete: revealStolen, startAngle: tgtAngle,
                      startScale: sideScale(data.targetIdx, isBoard ? 'board' : 'hand') })) {
                const dLen = state?.players?.[data.attackerIdx]?.hand?.length ?? 0;
                const toAtk = getHandSlotPos(data.attackerIdx, dLen, dLen + 1);
                if (isBoard && data.stolenCardId) {
                    // Viditelná karta ze stolu (Pat Brennan / Ragtime) mizí do SKRYTÉ ruky
                    // jiného hráče → pro ostatní se za letu překlopí lícem→rub (reverse),
                    // zamíří na správný slot a dotočí se z orientace cíle do orientace útočníka.
                    animateCardFlip(from.x, from.y, toAtk.x, toAtk.y, 'card_back', getCardTex(data.stolenCardId),
                        { flip: hideIntoHand(data.attackerIdx), reverse: true, startAngle: tgtAngle, endAngle: atkAngle,
                          startScale: sideScale(data.targetIdx), endScale: sideScale(data.attackerIdx, 'hand'),
                          duration: 360, onComplete: revealStolen });
                } else if (data.stolenCardId != null && hideIntoHand(data.attackerIdx)) {
                    // Líc karty znám (byla moje / ruce jsou odkryté), ale mizí do SKRYTÉ
                    // ruky → za letu se překlopí líc→rub. Tohle je cesta Garyho Lootera
                    // z pohledu odhazujícího: bez překlopení karta dolétla lícem a v ruce
                    // Garyho pak ležel rub (a měnila i velikost, ne jen pozici).
                    animateCardFlip(from.x, from.y, toAtk.x, toAtk.y, 'card_back', getCardTex(data.stolenCardId),
                        { flip: true, reverse: true, startAngle: tgtAngle, endAngle: atkAngle,
                          startScale: sideScale(data.targetIdx, 'hand'), endScale: sideScale(data.attackerIdx, 'hand'),
                          duration: 360, onComplete: revealStolen });
                } else {
                    // Skrytá karta z ruky do ruky: jen rub. exactAngle – mezi hráči naproti
                    // (180°) by se rotace jinak zrušila a karta by letěla „placatě".
                    const stolenTex = data.stolenCardId ? getCardTex(data.stolenCardId) : 'card_back';
                    animateCard(from.x, from.y, toAtk.x, toAtk.y, stolenTex, 360, revealStolen,
                        { startAngle: tgtAngle, endAngle: atkAngle, exactAngle: true,
                          startScale: sideScale(data.targetIdx, 'hand'), endScale: sideScale(data.attackerIdx, 'hand') });
                }
            }
            break;
        }
        // Divoký západ – Lady Růže z Texasu: dva hráči si vyměnili sedadla.
        case 'wws_seat_swap':
            playSeatSwap(data);
            break;
        // Divoký západ – Sacagaway: karta přišla (ruce se odkryjí) nebo ji vystřídala
        // jiná (ruce se zase zakryjí) – vlna přetáčení vějířů obejde stůl.
        case 'saca_flip':
            playSacaFlip(data);
            break;
        // Divoky zapad - Helena Zontero: sejmuti, ktere rozhoduje o prerozdani roli.
        case 'helena_reveal':
            startDeckCardReveal(data.card, null, HELENA_ANIM, { pulse: true, toDiscard: true });
            break;
        // Divoky zapad - Hrbitov / Helena Zontero: prerozdani roli (verejna / soukroma pulka).
        case 'roles_reshuffle':
            playRolesReshuffle(data);
            break;
        case 'role_peek':
            playRolePeek(data);
            break;
        // Divoky zapad - Greygory Deck: lizeni nove dvojice postav.
        case 'greygory_deal':
            playGreygoryDeal(data);
            break;
        case 'player_death_discard':
        case 'vulture_sam_steal':
            playDeathSequence(data);
            break;
        case 'sheriff_penalty_discard':
            playSheriffPenaltyDiscard(data);
            break;
        case 'new_identity_result':
            playNewIdentityResult(data);
            break;
        case 'vulture_split_death':
            playVultureSplitDeath(data);
            break;
        case 'player_death_reveal':
            playDeathRoleReveal(data);
            break;
        case 'beer_auto_save': {
            const from = getMyPlayedCardPos(data.fromPlayerIdx, data.cardId);
            const beerCard = state?.players?.[data.fromPlayerIdx]?.hand?.find?.(c => c.id === data.cardId);
            const fromX = from.x, fromY = from.y;
            if (data.fromPlayerIdx === myIndex && beerCard && state?.players?.[myIndex]) {
                const bi = state.players[myIndex].hand.findIndex(c => c.id === data.cardId);
                if (bi !== -1) state.players[myIndex].hand.splice(bi, 1);
                renderUI();
            }
            animateCard(fromX, fromY, discard.x, discard.y, getCardTex(data.cardId), 380, null,
                { startScale: sideScale(data.fromPlayerIdx, 'hand'), endScale: pileScale() });
            break;
        }
        case 'beer_blocked': {
            const from = getPlayerHandPos(data.fromPlayerIdx);
            const tex = getCardTex(data.cardId);
            animateCard(from.x, from.y, from.x, from.y - 100, tex, 200);
            setTimeout(() => {
                if (gameScene) animateCard(from.x, from.y - 100, from.x, from.y, tex, 200);
            }, 210);
            break;
        }
        case 'jail_sequence': {
            const jailIdx = data.boardIdx ?? 1;
            const atk = getMyPlayedCardPos(data.attackerIdx, data.cardId);
            // Cíl = slot na boardu CÍLE. Karta tam ve stavu ještě není → phantom pro šířku
            // skupiny, ať dosedne přesně tam, kam ji board.js po broadcastu vykreslí.
            const destBoard = state?.players?.[data.targetIdx]?.board;
            let to;
            if (destBoard && jailIdx > 0) {
                destBoard.push({ _phantom: true });
                to = getBoardPos(data.targetIdx, jailIdx);
                destBoard.pop();
            } else {
                to = getBoardPos(data.targetIdx, jailIdx);
            }
            // Vězení odeber z ruky útočníka se startem animace (pozici `atk` už máme).
            _liftCardFromHand(data.attackerIdx, data.cardId);
            const atkAngle = sideAngle(data.attackerIdx);
            const tgtAngle = sideAngle(data.targetIdx);
            // Sacagaway (Divoký západ): ruka útočníka je odkrytá → není co odhalovat.
            const isMine = !revealFromHand(data.attackerIdx);
            const hold = () => onBoardOf(data.targetIdx, data.cardId);
            // Letí z ruky útočníka na board CÍLE: útočník kartu zná (líc, bez flipu), ostatní
            // ji měli u útočníka skrytou → flip rub→líc. Otočí se z orientace útočníka do
            // orientace cíle a přeškáluje z velikosti ruky útočníka na velikost boardu cíle.
            animateCardFlip(atk.x, atk.y, to.x, to.y, 'card_back', getCardTex(data.cardId),
                { flip: !isMine, startAngle: atkAngle, endAngle: tgtAngle,
                  startScale: sideScale(data.attackerIdx, 'hand'), endScale: sideScale(data.targetIdx),
                  duration: 400, holdUntil: hold });
            break;
        }
        case 'dynamite_pass': {
            const from = getBoardPos(data.fromIdx, data.fromBoardIdx ?? 1);
            // Cíl ještě nemá dynamit ve stavu (přijde až s broadcastem) → spočítej cílovou
            // pozici, jako by tam dynamit už byl, jinak je skupina vycentrovaná o kartu míň
            // a karta dosedne o kousek vedle. Phantom přidáme jen pro výpočet a hned sundáme.
            const destP = state.players?.[data.toIdx];
            let to;
            if (destP?.board) {
                destP.board.push({ _phantom: true });
                to = getBoardPos(data.toIdx, data.toBoardIdx ?? 1);
                destP.board.pop();
            } else {
                to = getBoardPos(data.toIdx, data.toBoardIdx ?? 1);
            }
            // Po dobu letu dynamit na boardu skryj (broadcast ho tam přidá hned, jinak by
            // byl vidět dvakrát) a po doletu odkryj.
            App.stealHideIds.add(data.cardId);
            renderUI();
            // Dynamit se během letu dotočí do orientace cílového hráče (bok = 90°) a přeškáluje
            // z velikosti boardu PŮVODNÍHO majitele na velikost karty na cílovém boardu.
            // startScale musí být sideScale(fromIdx), ne pevná konstanta – na kompaktním
            // profilu (a u soupeřů obecně) leží karty menší, takže dynamit se se startem
            // letu viditelně nafoukl a teprve za letu se srovnal.
            // holdUntil: sprite drž na cíli, dokud dynamit reálně neleží na stole nového
            // majitele (room_update). Bez toho se po dojezdu letu odkryje dřív, než stav
            // dorazí, a dynamit na okamžik problikne zpátky na PŮVODNÍM místě.
            animateCard(from.x, from.y, to.x, to.y, getCardTex(data.cardId), 500, () => {
                App.stealHideIds.delete(data.cardId); renderUI();
            }, { startAngle: sideAngle(data.fromIdx), endAngle: sideAngle(data.toIdx),
                 exactAngle: true,   // naproti (0°→180°) se musí opravdu otočit, ne srovnat na 0
                 startScale: sideScale(data.fromIdx), endScale: sideScale(data.toIdx),
                 holdUntil: () => onBoardOf(data.toIdx, data.cardId) });
            break;
        }
        case 'dynamite_explode': {
            const from = getBoardPos(data.playerIdx, data.boardIdx ?? 1);
            App.discardAnimHideId = data.cardId;   // v odhozu skryj, dokud nedoletí
            renderUI();
            // Z boardu hráče (klidně otočeného o 90°) do odhozu, kde leží rovně (0°), se
            // zmenšením. exactAngle jako u board_to_discard: karta leží LÍCEM nahoru, takže
            // u protějšího hráče (180°) se musí opravdu otočit – bez toho by nearestCardAngle
            // rotaci zrušil a dynamit by dosedl vzhůru nohama.
            animateCard(from.x, from.y, discard.x, discard.y, getCardTex(data.cardId), 350, () => {
                if (App.discardAnimHideId === data.cardId) { App.discardAnimHideId = null; renderUI(); }
            }, { startAngle: sideAngle(data.playerIdx), endAngle: 0, exactAngle: true,
                 startScale: sideScale(data.playerIdx), endScale: pileScale(),
                 });
            break;
        }
        case 'board_to_discard': {
            const from = getBoardPos(data.fromPlayerIdx, data.boardIdx ?? 0);
            // Velká vlaková loupež: vagon ze stolu (platba stanice, Cat Balou…) jde pod
            // balíček vagonů, ne do odhozu – letí na rub balíčku na pásu vlaku.
            if (typeof gtrIsRailcarId === 'function' && gtrIsRailcarId(data.cardId)) {
                App.stealHideIds.add(data.cardId);
                renderUI();
                gtrFlyUnder(data.cardId, from,
                    { ang: sideAngle(data.fromPlayerIdx), sc: sideScale(data.fromPlayerIdx),
                      holdUntil: () => !onBoardOf(data.fromPlayerIdx, data.cardId) },
                    () => { App.stealHideIds.delete(data.cardId); renderUI(); });
                break;
            }
            App.discardAnimHideId = data.cardId;   // v odhozu skryj, dokud nedoletí
            App.stealHideIds.add(data.cardId);     // skryj i ZDROJ na stole HNED se startem letu,
            renderUI();                            // ne až s (opožděným) room_update na konci (Rvačka ap.)
            // Z boardu hráče (klidně otočeného o ±90°/180°) do odhozu, kde leží rovně (0°),
            // se zmenšením z velikosti jeho boardu na velikost odhozu (vězení/výměna zbraně).
            // exactAngle: karta na stole leží LÍCEM nahoru, takže 0° ≠ 180° (u protějšího hráče
            // se musí viditelně otočit o 180°, ne se „srovnat" na 180° díky symetrii → jinak
            // dosedne do odhozu vzhůru nohama). Bez exactAngle by nearestCardAngle rotaci zrušil.
            // holdUntil: sprite drž na cíli, dokud karta reálně nedosedne do odhozu (room_update),
            // aby zdroj nezablikal zpět mezi koncem letu (380 ms) a opožděným broadcastem (~420 ms).
            animateCard(from.x, from.y, discard.x, discard.y, getCardTex(data.cardId), 380, () => {
                App.stealHideIds.delete(data.cardId);
                if (App.discardAnimHideId === data.cardId) App.discardAnimHideId = null;
                renderUI();
            }, { startAngle: sideAngle(data.fromPlayerIdx), endAngle: 0, exactAngle: true,
                 startScale: sideScale(data.fromPlayerIdx), endScale: 0.3,
                 holdUntil: () => inDiscard(data.cardId) });
            break;
        }
        // Velká vlaková loupež: jízda vlaku a braní vagonu (view/train.js).
        case 'gtr_advance':
            playGtrAdvance(data);
            break;
        case 'gtr_take':
            playGtrTake(data, { getBoardPos, sideAngle, sideScale, onBoardOf });
            break;
        case 'gtr_restart':
            playGtrRestart(data);
            break;
        // Velká vlaková loupež (V3) – Salonní vůz: vagon z balíčku vagonů na stůl hráče.
        case 'gtr_deal':
            playGtrDeal(data, { getBoardPos, sideAngle, sideScale });
            break;
        // …a Poštovní vůz: karta z ruky dárce do ruky obdarovaného – stejný let jako
        // Ragtime (líc vidí jen ti dva, `cardId` mají jen oni). Kartu vybral majitel.
        case 'gtr_mail':
            _playCardAnim({ type: 'ragtime_steal', attackerIdx: data.toIdx, targetIdx: data.fromIdx,
                            area: 'hand', boardIdx: null, stolenIndex: data.fromSlot,
                            stolenCardId: data.cardId ?? null, chosen: true });
            break;
        case 'duel_exchange':
            animateCard(getPlayerHandPos(data.fromPlayerIdx).x, getPlayerHandPos(data.fromPlayerIdx).y,
                        discard.x, discard.y, 'card_back', 280, null,
                        { startScale: sideScale(data.fromPlayerIdx, 'hand'), endScale: pileScale() });
            break;
        // A Fistful of Cards – Peyote: hráč tipnul barvu vrchní karty, teď se odkryje.
        case 'peyote_reveal':
            startPeyoteReveal(data);
            break;
        case 'law_reveal':
            startLawReveal(data);
            break;
        // Zlatá horečka – Rum: otočené karty v řadě uprostřed stolu, pak do odhozu.
        case 'gear_rum':
            playGearRum(data);
            break;
        // Zlatá horečka – koupená (nebo Joshem líznutá) karta vyletí z balíčku vybavení.
        case 'gear_acquire':
            playGearAcquire(data);
            break;
        // …a hnědá, která čekala na volbu, se s ní zasune pod balíček (bug Z).
        case 'gear_release':
            releaseGearHeld(data.card?.id, data);
            break;
        // Ozbrojení a nebezpeční – lety kostiček žetonů nabití (bug X).
        case 'ad_tokens':
            playAdTokens(data, { getBoardPos, sideAngle, sideScale });
            break;
        // Zlatá horečka – valouny letí mezi společnou zásobou a hráčem.
        case 'nuggets':
            playNuggets(data);
            break;
        // Údolí stínů – kolečko voleb (core/vosAnim.js).
        case 'tornado_pass':
            playTornadoPass(data, { sideAngle, sideScale });
            break;
        case 'poker_reveal':
            playPokerReveal(data, { sideAngle, sideScale, pileScale });
            break;
        case 'poker_take':
            playPokerTake(data, { sideAngle, sideScale, pileScale });
            break;
        case 'store_pick': {
            // Karta letí ze slotu hokynářství do ruky hráče. Já: lícem do mého slotu
            // (staging). Jiný: líc→rub do jeho ruky (mizí mu do skryté ruky).
            const count = (state?.storeCards || []).length;
            const slot = getStoreSlotPos(data.cardIdx, count, App.storePileLiftY || 0);
            App.storeDealIds.add(data.cardId);   // skryj kartu ve slotu po dobu letu
            renderUI();
            const cleanup = () => { App.storeDealIds.delete(data.cardId); };
            // Odkrytí slotu drž, dokud karta ze stavu hokynářství SKUTEČNĚ nezmizí
            // (broadcast chodí opožděně, ~400 ms). Bez toho se po doletu do ruky pustí
            // gate dřív, než dorazí nový stav, a karta na okamžik problikne zpět ve slotu.
            const gone = () => !(state?.storeCards || []).some(c => c && c.id === data.cardId);
            if (data.pickerIdx === myIndex) {
                if (!animateDrawToMyHand(data.pickerIdx, data.cardId, slot.x, slot.y,
                        { faceUp: true, duration: 420, onComplete: cleanup, holdUntil: gone })) {
                    const to = getPlayerHandPos(data.pickerIdx);
                    animateCard(slot.x, slot.y, to.x, to.y, getCardTex(data.cardId), 420, cleanup,
                        { holdUntil: gone, startScale: pileScale(), endScale: sideScale(data.pickerIdx, 'hand') });
                }
            } else {
                // Cíl = KONCOVÝ slot ruky bereného hráče (ne střed vějíře). Karta se cestou
                // ze slotu (0°) dotočí do jeho orientace (bok ±90°, protější 180°) a schová (líc→rub).
                const dLen = state?.players?.[data.pickerIdx]?.hand?.length ?? 0;
                const to = getHandSlotPos(data.pickerIdx, dLen, dLen + 1);
                animateCardFlip(slot.x, slot.y, to.x, to.y, 'card_back', getCardTex(data.cardId),
                    { flip: hideIntoHand(data.pickerIdx), reverse: true, startScale: 0.32, endScale: sideScale(data.pickerIdx, 'hand'),
                      duration: 420, onComplete: cleanup, holdUntil: gone,
                      startAngle: 0, endAngle: sideAngle(data.pickerIdx) });
            }
            break;
        }
    }
}

// ── Peyote (Fistful): odkrytí karty, na jejíž barvu hráč tipoval ────────────
// Zkrácené SEJMUTÍ (startCheckReveal v game.js): rub z balíčku doprostřed obrazovky, cestou
// překlopení a zvětšení, výdrž s pulzující markou – a pak podle výsledku do RUKY (uhodl,
// jako druhá karta Black Jacka) nebo do ODHOZU (netrefil, fáze lízání tím končí).
// Karta je veřejná – všichni vidí líc – a do ruky se schová (líc→rub) až za letu, stejně
// jako u Black Jacka. Časování je sdílené se serverem (core/fistfulAnim.js).
function startPeyoteReveal(data) {
    // `printedSuit`: Peyote se schválně vyhodnocuje proti VYTIŠTĚNÉ barvě (jinak by pod
    // Požehnáním/Prokletím sedl každý tip), takže vytištěnou barvu musí ukazovat CELÁ
    // cinematika – překlopení z balíčku, výdrž s pulzující markou i let do ruky/odhozu
    // (kartě se pro to upeče vlastní textura, viz printedSuitTex). Přebarvení na
    // srdce/piky se na ní projeví až tam, kde dosedne, tedy až ji převezme stav.
    // Tip je veřejný: ostatní hráči jinak nepoznají, jestli karta sedla náhodou, nebo
    // jestli hráč barvu znal (Odstřelovač u balíčku, spočítané karty…). Popisek visí nad
    // kartou po celou dobu odkrývání a zhasne s ní, když vyrazí do ruky/odhozu.
    startDeckCardReveal(data.card, data.playerIdx, PEYOTE_ANIM,
                        { pulse: true, printedSuit: true, toDiscard: !data.hit,
                          caption: 'TIP: ' + (data.red ? '♥ ♦ ČERVENÁ' : '♠ ♣ ČERNÁ'),
                          captionColor: data.red ? THEME.color.danger : THEME.color.text });
}

// A Fistful of Cards – Právo západu: vynucená karta se ukáže celému stolu (BEZ pulzující
// marky – nezkoumá se hodnota ani barva) a pak jde do ruky, kde je zase tajná. Časování
// je sdílené se serverem (core/fistfulAnim.js).
//
// `data.from` říká, ODKUD karta vzlétá: chybí = z balíčku (běžné lízání), 'claus' /'kit'
// = z odkryté řady, kterou si postava rozděluje. U Clause leží řada uprostřed stolu
// stejně pro všechny; u Kita ji vidí jen on (ostatním parkují ruby u jeho místa), takže
// se u nich spotřebuje jedna parkující karta – jinak by ji `finishKitCarlsonSpectator`
// poslal do ruky ještě jednou.
function startLawReveal(data) {
    const opts = { pulse: false };
    if (data.from === 'claus') {
        opts.from = clausSlotPos(data.slot);
        opts.fromScale = (App.clausPanel && App.clausPanel.scale) || 0.3;
        // Ostatním řada leží u Clausova místa, tedy na boku nastojato – karta se za letu
        // doprostřed narovná (Claus sám má řadu rovně, takže je to u něj no-op).
        opts.fromAngle = (App.clausPanel && App.clausPanel.angle) || 0;
        App.clausTakenSlots = App.clausTakenSlots || new Set();
        App.clausTakenSlots.add(data.slot);
        renderUI();   // slot v řadě zhasne se startem letu (stav dorazí až za ním)
    } else if (data.from === 'kit') {
        if (data.playerIdx === myIndex && myIndex !== null) {
            opts.from = { x: 960 - 260 + (data.slot || 0) * 260, y: 480 };
            opts.fromScale = 0.6;
        } else {
            const parked = (App.kitSpecParked || []).shift();
            if (parked) {
                opts.from = { x: parked.x, y: parked.y };
                opts.fromScale = 0.3;
                opts.fromAngle = parked.angle || 0;
                if (parked.sprite?.active) parked.sprite.destroy();
                App.kitSpecPicksDone = (App.kitSpecPicksDone || 0) + 1;
            }
        }
    }
    startDeckCardReveal(data.card, data.playerIdx, LAW_ANIM, opts);
}

// ── Zlatá horečka – Rum: „Otoč! 4 karty: doplň si 1 život za každou různou barvu." ──
// Otočené karty (4, s Lucky Dukem / Podkovou víc) vyletí z balíčku po jedné do řady
// uprostřed stolu, cestou se překlopí, chvíli leží s popiskem výsledku a pak po jedné
// odletí do odhozu. Časování je sdílené se serverem (core/goldRushAnim.js).
// Stav (karty v odhozu, doléčené životy) dorazí až za cinematikou – fronta animací ho
// drží. Sprity v odhozu proto zaniknou přesně na jeho příchodu (onNextState), ne podle
// toho, jestli karta v odhozu je: kartu, kterou si vzal John Pain, tam stav mít nebude.
// ── Zlatá horečka: koupená karta vyletí z balíčku vybavení ───────────────────
// Na stole je z obchodu vidět jen rub balíčku (nabídka je v překryvném okně), takže
// koupená karta – i ta, kterou si lízl Josh McCloud – vyletí z něj, cestou se překlopí
// rub→líc a dosedne na místo před hráčem: na konec jeho pásu vybavení, u Wanted před
// vybraný cíl. Objeví se tam až s příchodem stavu (letící sprite na něj počká).
// Hnědá karta (`to: 'under'`) se hned použije: chvíli leží u kupujícího a pak se
// zasune pod balíček – stejně jako vybavení vyřazeného. Časování: core/goldRushAnim.js.
// Na celém stole nabídka leží na stole, takže koupená karta (`rowIdx`) vyletí lícem
// nahoru ze svého slotu a z rubu ho hned doplní nová (playGearRefill, view/shop.js).
// Wanted tam čeká na cíl u kupujícího (`to: 'aim'`) a k cíli letí od něj; na kompaktním
// stole se `aim` nepřehrává.
function playGearAcquire(data) {
    if (!gameScene || !state) return;
    const card = data.card || {};
    const under = data.to === 'under';
    const toIdx = under ? data.playerIdx : data.toIdx;
    const shopSlot = currentLayout().shopBand?.row[data.rowIdx] || null;
    if (data.to === 'aim' && !shopSlot) return;
    if (!state.players?.[toIdx]) return;
    const pile = gearDeckSlot();
    const fromY = _gearPileTopY(pile);
    const k = !under && data.slot != null ? data.slot : (state.players[toIdx].gear || []).length;
    const dest = getGearCardPos(toIdx, k);
    const ang = _renderSideAngle(toIdx), sc = _renderSideScale(toIdx);
    const tex = _gearFaceTex(card.effect);
    const geo = { flip: true, startAngle: 0, endAngle: ang, startScale: pile.scale,
                  endScale: sc, duration: GEAR_ANIM.buyMs };
    // Odkud karta letí: ze slotu obchodu nebo od kupujícího, kde čekala na cíl (lícem
    // nahoru), jinak z rubu balíčku s překlopením.
    let src = null;
    if (shopSlot) src = { x: shopSlot.x, y: shopSlot.y, ang: 0, sc: pile.scale };
    else if (data.to === 'gear' && App.gearHeld && App.gearHeld.cardId === card.id) {
        const h = App.gearHeld;
        src = { x: h.pos.x, y: h.pos.y, ang: h.ang, sc: h.sc };
        releaseGearHeld(card.id, null, true);
    }
    const fly = (o) => {
        if (!src) { animateCardFlip(pile.x, fromY, dest.x, dest.y, gearBackTex(), tex, o); return; }
        animateCard(src.x, src.y, dest.x, dest.y, tex, o.duration, o.onComplete || null,
            { startAngle: src.ang, endAngle: ang, exactAngle: true, startScale: src.sc, endScale: sc,
              holdUntil: o.holdUntil });
    };
    if (shopSlot) playGearRefill(data);
    // Hnědá, která čeká na volbu (cíl Panáku / režimu, způsob u Joshe): dosedne a leží
    // u hráče, dokud nevybere – viz holdGearCard.
    if (data.to === 'hold' || data.to === 'aim') {
        fly({
            ...geo,
            onComplete: () => holdGearCard(card, data.playerIdx, dest, nearestAngle360(0, ang), sc),
        });
        return;
    }
    if (!under) {
        fly({
            ...geo,
            holdUntil: () => (state?.players?.[toIdx]?.gear || []).some(c => c.id === card.id),
        });
        return;
    }
    // Hnědá: po dosednutí ji drží statický sprite (letící zaniká hned v onComplete),
    // pak odjede pod balíček.
    fly({
        ...geo,
        onComplete: () => {
            if (!gameScene) return;
            const still = gameScene.add.image(dest.x, dest.y, tex).setScale(sc)
                .setAngle(nearestAngle360(0, ang)).setDepth(800).setAlpha(0.97);
            gameScene.time.delayedCall(GEAR_ANIM.showMs, () => {
                if (still.active) still.destroy();
                _flyGearUnderDeck({ effect: card.effect, from: dest }, { ang: nearestAngle360(0, ang), sc });
            });
        },
    });
}

// ── Zlatá horečka: hnědá karta čeká u hráče na volbu (bug Z) ─────────────────
// Koupená (nebo Joshem líznutá) hnědá karta, u které se ještě vybírá cíl nebo způsob,
// leží na místě před hráčem, dokud nevybere – „visí v ruce" – a pod balíček se zasune
// až se zahráním (`gear_release`). Statický sprite nepatří desce (ta se překresluje
// s každým stavem), drží ho App.gearHeld. Pojistkou je hlídání stavu stejně jako
// u parkCheckCard: kdyby se uvolnění ztratilo, karta odjede, jakmile ji stav přestane
// držet (gearHeldCard) a fronta už nic nedrží – během letu ještě stav kartu držet
// nemusí, proto ta fronta.
function holdGearCard(card, playerIdx, pos, ang, sc) {
    if (!gameScene) return;
    releaseGearHeld(null, null, true);
    const sprite = gameScene.add.image(pos.x, pos.y, _gearFaceTex(card.effect)).setScale(sc)
        .setAngle(ang).setDepth(800).setAlpha(0.97);
    const held = { cardId: card.id, effect: card.effect, playerIdx, sprite, pos, ang, sc };
    App.gearHeld = held;
    const poll = () => {
        if (App.gearHeld !== held || !gameScene) return;
        const busy = (typeof animQueueBusy === 'function') && animQueueBusy();
        // (Wanted nedrží gearHeldCard, ale `pendingGearTarget.card`.)
        const waiting = gearHeldCard(state) || state?.pendingGearTarget?.card;
        if (!busy && waiting?.id !== card.id) { releaseGearHeld(card.id); return; }
        gameScene.time.delayedCall(120, poll);
    };
    gameScene.time.delayedCall(120, poll);
}
// `cardId` = uvolni jen tuhle kartu (null = kteroukoli). Bez držené karty (třeba po
// znovupřipojení) letí karta z místa před hráčem podle animace. `silent` = jen uklidit.
function releaseGearHeld(cardId, data, silent) {
    const held = App.gearHeld;
    if (held && (cardId == null || held.cardId === cardId)) {
        App.gearHeld = null;
        if (held.sprite?.active) held.sprite.destroy();
        if (!silent) _flyGearUnderDeck({ effect: held.effect, from: held.pos }, { ang: held.ang, sc: held.sc });
        return;
    }
    if (silent || !data || !gameScene || !state?.players?.[data.playerIdx]) return;
    const idx = data.playerIdx;
    const pos = getGearCardPos(idx, (state.players[idx].gear || []).length);
    _flyGearUnderDeck({ effect: data.card?.effect, from: pos },
                      { ang: nearestAngle360(0, _renderSideAngle(idx)), sc: _renderSideScale(idx) });
}

function playGearRum(data) {
    if (!gameScene || !state) return;
    const D = RUM_ANIM;
    const cards = data.cards || [];
    const n = cards.length;
    if (!n) return;
    const pileSc = currentLayout().scaleDeck;   // velikost karty v balíčku i v odhozu
    const sprites = [];
    let stateIn = false;
    // Balíček došel uprostřed otáčení (`data.shuffle`, viz _gearRum): míchání si
    // přehrává tahle cinematika – nejdřív se otočí, co v balíčku bylo, pak se zamíchá
    // a teprve pak se otočí zbytek (u 'proactive' se míchá, zatímco řada leží). Stav
    // dorazí až za celou cinematikou, takže balíček kreslíme podle vlastního počtu
    // (App.dealDeckCount) a hromádku po dobu míchání schováme (revealShuffling).
    const sh = data.shuffle;
    const shuffles = !!(sh && (sh.mode === 'blocking' || sh.mode === 'proactive'));
    if (shuffles) { App.dealDeckCount = state?.deck?.cards?.length ?? 0; renderUI(); }
    onNextState(() => {
        stateIn = true;
        if (shuffles) { App.dealDeckCount = null; App.revealShuffling = false; }
    });

    cards.forEach((c, i) => {
        const x = rumSlotX(i, n), y = D.rowY;
        gameScene.time.delayedCall(rumFlipAtMs(i, n, sh), () => {
            if (!gameScene) return;
            const from = deckTopPos();
            if (shuffles && App.dealDeckCount !== null) {
                App.dealDeckCount = Math.max(0, App.dealDeckCount - 1);
                renderUI();   // hromádka o kartu nižší
            }
            const spr = gameScene.add.image(from.x, from.y, 'card_back')
                .setScale(pileSc).setDepth(820 + i).setAlpha(0.98);
            sprites[i] = spr;
            gameScene.tweens.add({ targets: spr, x, y, scaleY: D.scale, duration: D.flyMs, ease: 'Cubic.easeOut' });
            // Překlopení rub→líc za letu (stejně jako u sejmutí, startCheckReveal).
            gameScene.tweens.add({ targets: spr, scaleX: 0, duration: D.flyMs / 2, ease: 'Sine.easeIn',
                onComplete: () => {
                    if (!spr.active) return;
                    spr.setTexture(getCardTex(c.id));
                    gameScene.tweens.add({ targets: spr, scaleX: D.scale, duration: D.flyMs / 2, ease: 'Sine.easeOut' });
                } });
        });
    });

    if (shuffles) {
        gameScene.time.delayedCall(rumShuffleAtMs(n, sh), () => {
            if (!gameScene || stateIn) return;
            // Do balíčku se zamíchá CELÝ odhoz (sejmutí si vrchní kartu nenechává,
            // viz Deck.draw s toDiscard) – sbírá se lícem nahoru, ať je přetočení vidět.
            const faceIds = (state?.deck?.discardPile || []).map(c => c.id);
            if (state?.deck) state.deck.discardPile = [];
            App.revealShuffling = true;
            renderUI();
            playReshuffleCinematic(sh.shuffleCount || 20, { faceIds, depthBase: 5, onDone: () => {
                App.revealShuffling = false;
                if (!stateIn) App.dealDeckCount = sh.shuffleCount || 0;
                if (gameScene) renderUI();
            } });
        });
    }

    // Popisek výsledku visí od chvíle, kdy dosedne poslední karta, do odletu řady.
    const landStart = rumLandStartMs(n, sh);
    const lastLand = rumFlipAtMs(n - 1, n, sh) + D.flyMs;
    const barvy = data.suits === 1 ? 'barva' : (data.suits >= 2 && data.suits <= 4 ? 'barvy' : 'barev');
    const who = state.players?.[data.playerIdx]?.name || '';
    const label = `🥃 Rum${who ? ' – ' + who : ''}: ${data.suits} ${barvy} → +${data.healed || 0} ❤`;
    gameScene.time.delayedCall(lastLand, () => {
        if (!gameScene) return;
        const cap = gameScene.add.text(960, D.rowY - 500 * D.scale / 2 - 34, label,
            { fontFamily: THEME.fontUI, fontSize: '28px', fontStyle: 'bold', color: THEME.color.gold,
              backgroundColor: 'rgba(0,0,0,0.75)', padding: { x: 16, y: 6 } })
            .setOrigin(0.5).setDepth(830);
        gameScene.time.delayedCall(landStart - lastLand, () => { if (cap.active) cap.destroy(); });
    });

    // Odlet do odhozu v pořadí otáčení – poslední otočená dosedne navrch, jako ve stavu.
    cards.forEach((c, i) => {
        gameScene.time.delayedCall(landStart + i * D.landStaggerMs, () => {
            const spr = sprites[i];
            if (!gameScene || !spr?.active) return;
            const to = discardTopPos();
            spr.setDepth(REVEAL_PILE_DEPTH + i);
            gameScene.tweens.add({ targets: spr, x: to.x, y: to.y, scaleX: pileSc, scaleY: pileSc,
                duration: D.landMs, ease: 'Cubic.easeIn',
                onComplete: () => holdThenFinish(spr, () => stateIn, () => { if (spr.active) spr.destroy(); }) });
        });
    });
}

// ── Ozbrojení a nebezpeční – lety kostiček žetonů (bug X, core/armedAnim.js) ────
// Server pošle dávku `ad_tokens` (flushAdAnim) těsně před stavem, takže pod animací
// leží ještě STARÝ stav: kostička vzlétne z místa, kde ji render naposledy kreslil
// (App.adSpots z drawAdCubes / drawAdLoadsLabel), a na zdroji hned zmizí (App.adTokOut).
// Do zásoby dosedne a přičte se k počítadlu (App.adTokIn.S), na kartě/postavě zůstane
// ležet jako vlastní sprite, dokud nedorazí stav – ten ji pak kreslí sám. Vyčerpané
// karty odletí do odhozu (board_to_discard) až po poslední kostičce.

// Commit stavu: všechno, co lety kostiček držely, padá – stav už kreslí pravdu.
function _adTokReset() {
    App.adTokGen++;
    (App.adTokSprites || []).forEach(sp => {
        try { gameScene?.tweens?.killTweensOf(sp); sp.destroy(); } catch (e) { /* scéna pryč */ }
    });
    App.adTokSprites = [];
    App.adTokOut = {};
    App.adTokIn = {};
    _nugReset();
}

// ── Zlatá horečka – lety valounů (core/goldRushAnim.js) ─────────────────────
// Stejný princip jako kostičky žetonů: dávka `nuggets` přijde těsně před stavem, pod
// animací leží starý stav a hromádky ho opravují o App.nugOut / App.nugIn (nuggetCount
// ve view/board.js). Zásoba uprostřed je jen ozdoba, její počet se nemění. S commitem
// stavu všechno padá – generaci (adTokGen) sdílí s žetony.
function _nugReset() {
    (App.nugSprites || []).forEach(sp => {
        try { gameScene?.tweens?.killTweensOf(sp); sp.destroy(); } catch (e) { /* scéna pryč */ }
    });
    App.nugSprites = [];
    App.nugOut = {};
    App.nugIn = {};
}

// Kde leží (nebo přistane) k-tý valoun hráče; hromádku kreslí a pamatuje si ji deska.
function _nugPlace(seat, k) {
    const spot = App.nugSpots[seat];
    if (spot) return nuggetSpotPlace(spot, k);
    const p = getSeatPortraitPos(state.players[seat], seat, myIndex === null ? 0 : myIndex);
    return { x: p.x, y: p.y, size: 18, rot: 0 };
}

function playNuggets(data) {
    if (!gameScene || !state || !gameScene.textures.exists('nugget')) return;
    const gen = App.adTokGen;
    const flights = data.flights || [];
    flights.forEach((f, i) => {
        gameScene.time.delayedCall(nuggetDelay(i, flights.length), () => {
            if (gen !== App.adTokGen || !gameScene || !state?.players?.[f.seat]) return;
            const sup = nuggetSupplySlot(currentLayout(), adOn(state));
            const pile = { x: sup.x, y: sup.y - (App.storePileLiftY || 0) - sup.maxH * 0.6, size: sup.size, rot: 0 };
            const have = nuggetCount(f.seat);
            const pay = f.dir === 'pay';
            // Víc valounů letí za sebou – každý další míří na další místo hromádky.
            const inAir = App.nugSprites.filter(s => s._nugTo === f.seat).length;
            const p0 = pay ? _nugPlace(f.seat, Math.max(0, have - 1)) : pile;
            const p1 = pay ? pile : _nugPlace(f.seat, have + inAir);
            if (pay) { App.nugOut[f.seat] = (App.nugOut[f.seat] || 0) + 1; renderUI(); }
            const w = gameScene.textures.get('nugget').getSourceImage().width;
            const spr = gameScene.add.image(p0.x, p0.y, 'nugget').setScale(p0.size / w)
                .setAngle(p0.rot).setDepth(950);
            if (!pay) spr._nugTo = f.seat;
            App.nugSprites.push(spr);
            gameScene.tweens.add({ targets: spr, x: p1.x, y: p1.y, scale: p1.size / w, angle: p1.rot,
                duration: NUGGET_ANIM.flyMs, ease: 'Sine.easeInOut',
                onComplete: () => {
                    if (spr.active) spr.destroy();
                    if (gen !== App.adTokGen) return;
                    App.nugSprites = App.nugSprites.filter(x => x !== spr);
                    if (pay) return;
                    App.nugIn[f.seat] = (App.nugIn[f.seat] || 0) + 1;
                    renderUI();
                } });
        });
    });
}

function _adTokKey(addr) {
    return !addr ? 'S' : (addr.cardId != null ? 'k' + addr.cardId : 'c' + addr.seat);
}

// Kolik kostiček na místě `addr` právě vidím (stav pod animací minus to, co odletělo).
function _adTokShown(addr) {
    if (!addr) return 0;
    const p = state?.players?.[addr.seat];
    if (!p) return 0;
    let loads = 0;
    if (addr.cardId == null) loads = p.adLoads || 0;
    else {
        const c = p.weapon?.id === addr.cardId ? p.weapon : (p.board || []).find(x => x.id === addr.cardId);
        loads = (c && c.adLoads) || 0;
    }
    return Math.max(0, loads - (App.adTokOut[_adTokKey(addr)] || 0));
}

// Kde leží k-tá kostička místa `addr` → { x, y, scale, angle }.
function _adTokPlace(addr, k, h) {
    if (!addr) {
        const slot = adSupplySlot(currentLayout(), goldRushOn(state));
        const s = slot.cube;
        return { x: slot.x, y: slot.y + slot.pyramidBottom - s * 0.62, scale: s / AD_CUBE_W, angle: 0 };
    }
    const key = _adTokKey(addr);
    const view = myIndex === null ? 0 : myIndex;
    const p = state?.players?.[addr.seat];
    if (addr.cardId == null) {
        if (App.adSpots[key]) return adCubePlace(App.adSpots[key], k);
        const pp = getSeatPortraitPos(p, addr.seat, view);
        return adCubePlace({ x: pp.x, y: pp.y, label: true }, k);
    }
    const there = !!p && (p.weapon?.id === addr.cardId || (p.board || []).some(c => c.id === addr.cardId));
    if (there && App.adSpots[key]) return adCubePlace(App.adSpots[key], k);
    // Karta pod animací ještě neleží (právě vyložená Nebezpečná karta – hand_to_board ji
    // drží jako letící sprite): místo spočítej jako hand_to_board, s phantomem v pásu.
    const slot = addr.slot ?? 0;
    const board = p?.board;
    let pos;
    if (!there && board && slot > 0) {
        board.push({ _phantom: true });
        pos = h.getBoardPos(addr.seat, slot);
        board.pop();
    } else {
        pos = h.getBoardPos(addr.seat, slot);
    }
    const sc = h.sideScale(addr.seat), ang = h.sideAngle(addr.seat);
    return adCubePlace({ x: pos.x, y: pos.y, w: 325 * sc, h: 500 * sc, rot: ang * Math.PI / 180, angle: ang,
                         compact: addr.seat !== view && currentLayout().oppMode === 'compact' }, k);
}

function playAdTokens(data, h) {
    if (!gameScene || !state) return;
    const gen = App.adTokGen;
    const cubes = gameScene.textures.exists('ad_cube');
    let end = 0;
    (data.flights || []).forEach(f => {
        const ms = AD_ANIM.flyMs[f.kind] || AD_ANIM.flyMs.move;
        end = Math.max(end, (f.delay || 0) + ms);
        if (!cubes) return;
        gameScene.time.delayedCall(f.delay || 0, () => {
            if (gen !== App.adTokGen || !gameScene || !state) return;
            const fromKey = _adTokKey(f.from), toKey = _adTokKey(f.to);
            const p0 = _adTokPlace(f.from, _adTokShown(f.from) - 1, h);
            const p1 = _adTokPlace(f.to, _adTokShown(f.to) + (f.to ? (App.adTokIn[toKey] || 0) : 0), h);
            App.adTokOut[fromKey] = (App.adTokOut[fromKey] || 0) + 1;
            if (f.to) App.adTokIn[toKey] = (App.adTokIn[toKey] || 0) + 1;   // místo pro další kostičku
            renderUI();
            // Startuje ve velikosti zdroje, dosedá ve velikosti cíle (CLAUDE.md).
            const cube = gameScene.add.image(p0.x, p0.y, 'ad_cube').setScale(p0.scale)
                .setAngle(p0.angle).setDepth(950);
            App.adTokSprites.push(cube);
            gameScene.tweens.add({ targets: cube, x: p1.x, y: p1.y, scale: p1.scale, angle: p1.angle,
                duration: ms, ease: 'Sine.easeInOut',
                onComplete: () => {
                    if (gen !== App.adTokGen) { if (cube.active) cube.destroy(); return; }
                    if (f.to) return;   // na kartě/postavě leží, dokud nedorazí stav
                    App.adTokIn.S = (App.adTokIn.S || 0) + 1;
                    App.adTokSprites = App.adTokSprites.filter(x => x !== cube);
                    cube.destroy();
                    renderUI();
                } });
        });
    });
    // Vyčerpané karty až po posledním žetonu (hlášení 2026-11-27T15-53-18-892Z).
    (data.depleted || []).forEach((d, i) => {
        gameScene.time.delayedCall(end + i * AD_ANIM.departStaggerMs, () => {
            if (gen !== App.adTokGen || !gameScene || !state) return;
            const p = state.players?.[d.playerIdx];
            if (!p) return;
            let boardIdx = null;
            if (p.weapon?.id === d.cardId) boardIdx = 0;
            else {
                const j = (p.board || []).findIndex(c => c.id === d.cardId);
                if (j !== -1) boardIdx = 1 + j;
            }
            if (boardIdx == null) return;
            _playCardAnim({ type: 'board_to_discard', fromPlayerIdx: d.playerIdx, cardId: d.cardId, boardIdx });
        });
    });
}

// ── Údolí stínů – kolečko voleb (core/vosAnim.js) ─────────────────────────────
// Karta, která z ruky odchází: u mě podle ID, u ostatních (ruka je rubem) poslední
// slot. Pod Sacagaway jsou cizí ruce odkryté – tam se taky hledá podle ID.
function _vosTakeFromHand(playerIdx, cardId) {
    const p = state?.players?.[playerIdx];
    if (!p || !p.hand) return;
    const i = cardId != null ? p.hand.findIndex(c => c && c.id === cardId) : -1;
    if (i !== -1) p.hand.splice(i, 1);
    else if (playerIdx !== myIndex && p.hand.length) p.hand.pop();
}

// Tornádo: karty letí z každé ruky k sousedovi po levici, všechny naráz. Které karty dávám
// já, vím z vlastního stavu (`picks`, redakce mi je nechává) nebo z toho, co jsem právě
// odeslal (byl jsem poslední, takže stav s mou volbou nedorazil). Ostatní letí rubem.
// Nové karty se v rukou objeví až se stavem (fronta animací ho drží do konce letu).
function playTornadoPass(data, h) {
    if (!gameScene || !state) return;
    const T = VOS_ANIM.tornado;
    const myPick = (state.pendingVosRound?.picks || []).find(pk => pk.playerIdx === myIndex);
    const mine = new Set([...(myPick?.cardIds || []), ...(App.vosSentIds || [])]);
    App.vosSentIds = [];
    (data.moves || []).forEach(m => {
        const from = getPlayerHandPos(m.fromIdx), to = getPlayerHandPos(m.toIdx);
        const fp = state.players[m.fromIdx];
        const faces = m.fromIdx === myIndex ? (fp?.hand || []).filter(c => mine.has(c.id)).slice(0, m.count).map(c => c.id) : [];
        for (let k = 0; k < m.count; k++) {
            _vosTakeFromHand(m.fromIdx, faces[k] ?? null);
            const tex = faces[k] != null ? getCardTex(faces[k]) : 'card_back';
            animateCard(from.x, from.y, to.x, to.y, tex, T.flyMs, null, {
                delay: k * T.staggerMs,
                startAngle: h.sideAngle(m.fromIdx), endAngle: h.sideAngle(m.toIdx),
                startScale: h.sideScale(m.fromIdx, 'hand'), endScale: h.sideScale(m.toIdx, 'hand'),
            });
        }
    });
    renderUI();
}

// Poker: vyložené karty vyletí z rukou do řady uprostřed stolu (cestou se otočí) a leží.
// Bez Esa zůstanou – od příchodu stavu je kreslí deska (fáze POKER_TAKE, řada ve
// view/board.js) na stejných místech. S Esem se žádný nápis neukazuje: první Eso (`aceIdx`)
// se zvětší a zabliká na něm hodnota (pulseCheckMark – stejná marka jako u sejmutí),
// pak všechno odletí do odhozu. Časování je sdílené se serverem (core/vosAnim.js).
function playPokerReveal(data, h) {
    if (!gameScene || !state) return;
    const P = VOS_ANIM.poker;
    const GL = currentLayout();
    const G = pokerRow(GL);   // výška řady, velikost karet a rozteč (profil rozložení)
    const cards = data.cards || [];
    const n = cards.length;
    if (!n) return;
    App.vosSentIds = [];
    const sprites = [];
    let stateIn = false;
    let pulse = null;
    const stopPulse = () => {
        if (!pulse) return;
        if (pulse.tween) pulse.tween.remove();
        pulse.marks.forEach(m => { if (m?.active) m.destroy(); });
        pulse = null;
    };
    onNextState(() => {
        stateIn = true;
        stopPulse();
        // Bez Esa leží karty dál – teď už je kreslí deska ze stavu.
        if (!data.ace) sprites.forEach(s => { if (s?.active) s.destroy(); });
    });
    cards.forEach((c, i) => {
        gameScene.time.delayedCall(i * P.staggerMs, () => {
            if (!gameScene) return;
            const from = getPlayerHandPos(c.fromIdx);
            _vosTakeFromHand(c.fromIdx, c.id);
            renderUI();
            const spr = gameScene.add.image(from.x, from.y, 'card_back')
                .setScale(h.sideScale(c.fromIdx, 'hand')).setAngle(h.sideAngle(c.fromIdx))
                .setDepth(820 + i).setAlpha(0.98);
            sprites[i] = spr;
            if (stateIn && !data.ace) { spr.destroy(); return; }
            gameScene.tweens.add({ targets: spr, x: pokerSlotX(GL, i, n), y: G.y, angle: 0,
                                   scaleY: G.scale, duration: P.flyMs, ease: 'Cubic.easeOut' });
            gameScene.tweens.add({ targets: spr, scaleX: 0, duration: P.flyMs / 2, ease: 'Sine.easeIn',
                onComplete: () => {
                    if (!spr.active) return;
                    spr.setTexture(getCardTex(c.id));
                    gameScene.tweens.add({ targets: spr, scaleX: G.scale, duration: P.flyMs / 2, ease: 'Sine.easeOut' });
                } });
        });
    });
    if (!data.ace) return;
    const shownAt = (n - 1) * P.staggerMs + P.flyMs;
    const ai = data.aceIdx >= 0 ? data.aceIdx : cards.findIndex(c => c.value === 'A');
    const big = G.scale * P.aceScale;
    // Eso: zvětšit (navrch řady) a pak nechat blikat hodnotu.
    gameScene.time.delayedCall(shownAt, () => {
        const spr = sprites[ai];
        if (!gameScene || !spr?.active) return;
        spr.setDepth(840);
        gameScene.tweens.add({ targets: spr, scaleX: big, scaleY: big, duration: P.aceGrowMs, ease: 'Back.easeOut',
            onComplete: () => {
                if (!spr.active || stateIn) return;
                pulse = pulseCheckMark(spr.x, spr.y, big, cards[ai], { printedSuit: true });
                // Navrch zvětšeného Esa: záplata (marks[0], když je) pod pulzující marky.
                if (pulse) pulse.marks.forEach((m, k) => m.setDepth(pulse.marks.length === 3 && k === 0 ? 840.5 : 841));
            } });
    });
    const flyAt = shownAt + P.aceGrowMs + P.holdMs + P.aceHoldMs;
    gameScene.time.delayedCall(flyAt, stopPulse);
    cards.forEach((c, i) => {
        gameScene.time.delayedCall(flyAt + i * P.landStaggerMs, () => {
            const spr = sprites[i];
            if (!gameScene || !spr?.active) return;
            const to = discardTopPos();
            gameScene.tweens.add({ targets: spr, x: to.x, y: to.y, scaleX: h.pileScale(), scaleY: h.pileScale(),
                duration: P.landMs, ease: 'Cubic.easeIn',
                onComplete: () => holdThenFinish(spr, () => stateIn, () => { if (spr.active) spr.destroy(); }) });
        });
    });
}

// Poker – výběr z řady: vybrané karty letí do ruky hráče, zbytek do odhozu. Řada
// přestane být kreslená deskou hned (App.vosPoolHide), sprity ji převezmou.
function playPokerTake(data, h) {
    if (!gameScene || !state) return;
    const P = VOS_ANIM.poker;
    const GL = currentLayout();
    const G = pokerRow(GL);
    const pool = state.pendingVosRound?.pool || [];
    const n = pool.length;
    if (!n) return;
    App.vosPoolHide = true;
    App.vosTakeSel.clear();
    let stateIn = false;
    onNextState(() => { stateIn = true; App.vosPoolHide = false; });
    renderUI();
    const taken = data.taken || [];
    // Kdo vybíral, měl vybrané karty na desce zvednuté – ať let nezačne o kus níž.
    const lifted = data.playerIdx === myIndex;
    pool.forEach((e, i) => {
        const take = taken.includes(e.card.id);
        const to = take ? getPlayerHandPos(data.playerIdx) : discardTopPos();
        const fromY = G.y - (take && lifted ? G.lift : 0);
        animateCard(pokerSlotX(GL, i, n), fromY, to.x, to.y, getCardTex(e.card.id), P.landMs, null, {
            delay: i * P.landStaggerMs,
            startScale: G.scale,
            endScale: take ? h.sideScale(data.playerIdx, 'hand') : h.pileScale(),
            startAngle: 0, endAngle: take ? h.sideAngle(data.playerIdx) : 0, exactAngle: !take,
            holdUntil: () => stateIn,
        });
    });
}

// Společné tělo obou (a předloha je 2. karta Black Jacka): karta vyletí z balíčku
// doprostřed obrazovky, cestou se překlopí a zvětší, chvíli drží – a pak letí do RUKY
// (ostatním se za letu překlopí zpět na rub) nebo do ODHOZU (`toDiscard`).
function startDeckCardReveal(card, playerIdx, D, opts = {}) {
    if (!gameScene || !state || !card) return;
    // `opts.printedSuit` (Peyote): karta ukazuje VYTIŠTĚNOU barvu po CELOU dobu cinematiky –
    // od odkrytí z balíčku přes výdrž uprostřed až po dolet do ruky/odhozu. Přebarvení
    // (Požehnání/Prokletí) se na ní projeví až tam, kde dosedne, tedy až ji převezme stav.
    const faceTex = opts.printedSuit ? printedSuitTex(card) : getCardTex(card.id);
    const isOwner = playerIdx === myIndex && myIndex !== null;
    const from = opts.from || deckTopPos();
    const pScale = currentLayout().scaleDeck;   // velikost karty na hromádce (odhoz)
    const startScale = opts.fromScale ?? pScale;
    // Karta může vzlétat z místa, kde LEŽÍ otočená (odkrytá řada u soupeřova sedadla) –
    // pak se cestou doprostřed narovná. Z balíčku je to vždycky 0 → tween nevznikne.
    const startAngle = opts.fromAngle || 0;
    let pulse = null;
    // `opts.caption` = popisek nad odkrývanou kartou. Uklízí ho `stopPulse`, takže zhasne
    // přesně ve chvíli, kdy karta vyráží ze středu pryč (stejně jako pulzující marka).
    let caption = null;
    const stopPulse = () => {
        if (caption) { caption.destroy(); caption = null; }
        if (!pulse) return;
        if (pulse.tween) pulse.tween.remove();
        pulse.marks.forEach(m => m.destroy());
        pulse = null;
    };
    const sprite = gameScene.add.image(from.x, from.y, 'card_back')
        .setScale(startScale).setAngle(startAngle).setDepth(820).setAlpha(0.98);
    if (opts.caption) {
        caption = gameScene.add.text(REVEAL_CX, REVEAL_CY - (CARD_TEX_H * REVEAL_BIG) / 2 - 30,
            opts.caption, {
                fontFamily: THEME.fontUI, fontSize: '30px', fontStyle: 'bold',
                color: opts.captionColor || THEME.color.text,
                stroke: '#000000', strokeThickness: 5,
                shadow: { offsetX: 0, offsetY: 2, color: '#000', blur: 6, fill: true },
            }).setOrigin(0.5).setDepth(831);
    }
    // 1) balíček → střed: posun + růst + flip rub→líc
    const halfFlip = Math.round(D.flyMs / 2);
    gameScene.tweens.add({ targets: sprite, x: REVEAL_CX, y: REVEAL_CY, duration: D.flyMs, ease: 'Cubic.easeOut' });
    if (startAngle) gameScene.tweens.add({ targets: sprite, angle: 0, duration: D.flyMs, ease: 'Cubic.easeOut' });
    gameScene.tweens.add({ targets: sprite, scaleY: REVEAL_BIG, duration: D.flyMs, ease: 'Cubic.easeOut' });
    gameScene.tweens.add({ targets: sprite, scaleX: 0, duration: halfFlip, ease: 'Sine.easeIn',
        onComplete: () => { if (!sprite.active) return; sprite.setTexture(faceTex);
            gameScene.tweens.add({ targets: sprite, scaleX: REVEAL_BIG, duration: halfFlip, ease: 'Sine.easeOut',
                onComplete: () => { if (sprite.active && opts.pulse) {
                    pulse = pulseCheckMark(REVEAL_CX, REVEAL_CY, REVEAL_BIG, card,
                                           { printedSuit: !!opts.printedSuit });
                } } }); } });

    const flyDelay = D.flyMs + D.holdMs;
    // 2a) NETREFIL – karta sjede do odhozu (a fáze lízání končí).
    if (opts.toDiscard) {
        const to = discardTopPos();
        gameScene.tweens.add({ targets: sprite, x: to.x, y: to.y, scaleX: pScale, scaleY: pScale,
            delay: flyDelay, duration: D.landMs, ease: 'Cubic.easeIn',
            // Se začátkem sestupu jde karta z „reveal“ vrstvy do vrstvy hromádky – co přiletí
            // po ní (odhoz na konci tahu) musí dosednout NAD ni. Stejně jako u sejmutí.
            onStart: () => { stopPulse(); sprite.setDepth(REVEAL_PILE_DEPTH); },
            onComplete: () => holdThenFinish(sprite,
                () => (state?.deck?.discardPile || []).some(c => c.id === card.id),
                () => { stopPulse(); if (sprite.active) sprite.destroy(); }) });
        return;
    }
    // 2b) UHODL – karta letí do ruky hráče.
    const hand = state.players[playerIdx]?.hand ?? [];
    const target = getHandSlotPos(playerIdx, hand.length, hand.length + 1);
    const endScale = _renderHandScale(playerIdx);
    // Míří karta do SKRYTÉ ruky? Ptá se teď, dokud v ruce není – vložená skutečná karta by
    // handFaceUp přepnula. Pod Sacagaway, v debug hře i u diváka hry jen botů leží ruce
    // odkryté, takže tam karta dosedá lícem (stejně jako 2. karta Black Jacka, bug 37).
    const hide = !isOwner && hideIntoHand(playerIdx);
    if (isOwner) App.pendingDrawIds.add(card.id);   // skryj v ruce do doletu (staging)
    gameScene.tweens.add({ targets: sprite, x: target.x, y: target.y, scaleY: endScale,
        delay: flyDelay, duration: D.landMs, ease: 'Cubic.easeIn',
        // Marka leží na PEVNÉ pozici uprostřed obrazovky (nedrží se karty), takže musí
        // zhasnout přesně se startem letu – jinak by zůstala viset ve vzduchu.
        onStart: () => stopPulse(),
        onComplete: () => { if (sprite.active) sprite.destroy();
            if (isOwner) App.pendingDrawIds.delete(card.id);
            // Karta se objeví PŘESNĚ při dosednutí: pokud stav ještě nedorazil, vlož ji do
            // ruky optimisticky (další room_update ji stejně přepíše, žádný duplikát).
            // Do skryté ruky ale patří placeholder BEZ ID (to pošle i redakce) – skutečnou
            // kartu deska nakreslí lícem, takže by se po dosednutí hned odkryla a překlopení
            // za letu vypadalo, že se nekonalo (bug 81).
            const h = state?.players?.[playerIdx]?.hand;
            if (h && !h.some(c => c.id === card.id)) h.push(hide ? { id: null, _placeholder: true } : card);
            renderUI(); } });
    if (isOwner) {
        gameScene.tweens.add({ targets: sprite, scaleX: endScale, delay: flyDelay, duration: D.landMs, ease: 'Cubic.easeIn' });
    } else {
        // Ostatní: karta míří do vějíře ruky soupeře → za letu se dotočí do jeho orientace
        // (bok = ±90°, protější = 180°) a překlopí zpět na rub – jen když míří do skryté ruky.
        const seatAngle = _kitSpecAngleFor(playerIdx);
        if (seatAngle) gameScene.tweens.add({ targets: sprite, angle: seatAngle, delay: flyDelay, duration: D.landMs, ease: 'Cubic.easeIn' });
        if (hide) {
            const halfLand = Math.round(D.landMs / 2);
            gameScene.tweens.add({ targets: sprite, scaleX: 0, delay: flyDelay, duration: halfLand, ease: 'Sine.easeIn',
                onComplete: () => { if (!sprite.active) return; sprite.setTexture('card_back');
                    gameScene.tweens.add({ targets: sprite, scaleX: endScale, duration: halfLand, ease: 'Sine.easeOut' }); } });
        } else {
            gameScene.tweens.add({ targets: sprite, scaleX: endScale, delay: flyDelay, duration: D.landMs, ease: 'Cubic.easeIn' });
        }
    }
}

// Jak dlouho která animace vizuálně trvá (ms) – o tuhle dobu fronta počká, než pustí
// další položku (další animaci nebo aplikaci stavu). MUSÍ sedět s `duration` použitým
// v _playCardAnim; když se změní délka letu, srovnej i tady, jinak vznikne mezera nebo
// překryv. Nesedící číslo frontu nikdy nezasekne – jen posune pacing.
// Míchání jednoho balíčku ve fázi balíčků intra (hrací, vybavení, události). Jedou NARÁZ,
// proto si každé drží vlastní příznak `shufflingDecks[sub]` (dokud platí, statickou
// hromádku zastupuje animace – renderIntroScene) a po sobě nic neuklízí (`keep`).
// `onSettled` = co se má stát se stavem intra, až hromádka dosedne.
// Velká vlaková loupež, konec intra na kompaktním stole: balíčky stanic a vagonů leží
// v řadě intro balíčků, kde je deska nekreslí – vagony sjedou na balíček vagonů pásu /
// jízdního řádu a zmizí (deska je tam nakreslí sama), stanice zmizí na místě. Na celém
// stole leží už na herních místech, takže se nic nehýbe.
function _introGtrDecksAway() {
    const s = _introState;
    if (!s || !gameScene || !(s.gtrStCount > 0 && s.gtrCarCount > 0)) return;
    const P = introGtrDeckPos();
    if (P.band) return;
    s.gtrMoving = true;
    const to = gtrRailDeckPos();
    const mk = (pos, tex, n) => {
        const layers = shuffleLayers(n), topY = _introStackTopY(pos.y, n), out = [];
        for (let k = layers - 1; k >= 0; k--) {
            const img = gameScene.add.image(pos.x, topY + k * INTRO_PILE_PX, tex)
                .setScale(pos.scale).setDepth(100 + (layers - 1 - k));
            if (gameScene.introSprites) gameScene.introSprites.add(img);
            out.push(img);
        }
        return out;
    };
    gameScene.tweens.add({ targets: mk(P.st, GTR_ST_BACK, s.gtrStCount), alpha: 0, duration: 500 });
    gameScene.tweens.add({ targets: mk(P.cars, GTR_CAR_BACK, s.gtrCarCount),
        x: to.x, y: to.y, scaleX: to.scale, scaleY: to.scale, alpha: 0,
        duration: 600, ease: 'Power2.easeInOut' });
}

// `pos.scale` = velikost balíčku (výchozí 0,30 jako ostatní intro balíčky).
function _introShuffleDeck(sub, pos, tex, n, onSettled) {
    if (!_introState) return;
    _introState.shufflingDecks = _introState.shufflingDecks || {};
    _introState.shufflingDecks[sub] = true;
    const settled = () => {
        if (!_introState) return;
        if (_introState.shufflingDecks) _introState.shufflingDecks[sub] = false;
        if (onSettled) onSettled();
        renderUI();
    };
    if (!gameScene) { settled(); return; }
    _animateIntroShuffle(pos.x, pos.y, tex, pos.scale || 0.30, n, true, null, settled,
        { keep: true, cutFrac: INTRO_CUT_SIDE_BY_SIDE });
}

const ANIM_MS = {
    // Líznutí frontu ZÁMĚRNĚ nedrží (0). Kartu, která ještě letí, drží v ruce skrytou
    // vlastní staging (App.pendingDrawIds + holdUntil v animateDrawToMyHand), takže stav
    // smí dorazit kdykoli – neobjeví se dřív, než dosedne. Kdyby líznutí frontu drželo,
    // při rychlém druhém kliknutí by se stav první karty zařadil až za animaci té druhé:
    // ruka by se přeskládala naráz až po dolíznutí všeho místo postupně a první karta by
    // do té doby visela na svém slotu. Zároveň tím smí dvě líznutí letět souběžně, což je
    // u opakovaných kliknutí přirozené (rozteč letících karet řeší retargetDrawAnims).
    draw:              0,
    discard:           380,
    hand_to_discard:   380,
    hand_to_board:     400,
    jesse_jones_draw:  380,
    pedro_draw:        380,
    discard_to_hand:   400,
    ragtime_steal:     360,
    claus_pick:        420,
    beer_auto_save:    380,
    beer_blocked:      410,   // nahoru 200 + pauza 210 + zpět 200
    jail_sequence:     400,
    dynamite_pass:     500,
    dynamite_explode:  350,
    board_to_discard:  380,
    duel_exchange:     280,
    store_pick:        420,
    panic_sequence:    640,   // 320 k cíli + 320 s ukradenou kartou zpět
    catbalou_sequence: 640,   // 320 k cíli + 320 se zničenou kartou do odhozu
    ricochet_shot:     570,   // 320 na zasaženou kartu + 250 do odhozu
    // Nevybraná odletí hned (400), vybraná mezitím jede klasické sejmutí uprostřed
    // obrazovky: 450 nálet + 3000 výdrž s pulzem + 400 sestup do odhozu (= CHECK_REVEAL_MS).
    lucky_duke_result: 3850,
};

function _animDurationMs(data) {
    // Lucky Duke před oknem Stepního běžce: vybraná karta uprostřed zůstane (bug 99),
    // sestup do odhozu jde až s check_park_release – fronta drží jen nálet a výdrž.
    if (data.type === 'lucky_duke_result' && data.park) return LD_TO_CENTER_MS + LD_HOLD_MS;
    // …a sestup zaparkované karty do odhozu po rozhodnutí (core/armedAnim.js).
    if (data.type === 'check_park_release') return AD_ANIM.parkReleaseMs;
    // Smrt: celá cinematika vyřazení (pokles na nulu → odhoz karet → odhalení role).
    // Počet položek odhozu = modré + zbraň/Colt (vždy jedna) + ruka + vybavení (Zlatá
    // horečka), viz _deathCardSeq; stejný vzorec počítá server (server/anim.js), aby
    // o tu dobu podržel boty.
    if (data.type === 'player_death_discard' || data.type === 'vulture_sam_steal') {
        const dIdx = data.type === 'vulture_sam_steal' ? data.fromPlayerIdx : data.playerIdx;
        const skipReveal = !!state?.mode3p || (data.role || state?.players?.[dIdx]?.role) === 'Sheriff';
        return deathSequenceMs((data.blue?.length || 0) + 1 + (data.hand?.length || 0) + (data.gear?.length || 0), skipReveal);
    }
    // Šerifova ztráta karet za zabití pomocníka (bez Coltu → bez „+1" jako u smrti).
    // Stejnou animací odchází duch / stín (i s vybavením).
    if (data.type === 'sheriff_penalty_discard') {
        return penaltyDiscardMs((data.blue?.length || 0) + (data.weapon ? 1 : 0) + (data.hand?.length || 0)
            + (data.gear?.length || 0));
    }
    // High Noon: odkrytí karty události (let doprostřed → překlopení → výdrž → na stůl).
    if (data.type === 'high_noon_reveal') return hnRevealMs();
    // High Noon (přibalené): dojezd Nové identity (výměna postavy / návrat karty).
    if (data.type === 'new_identity_result') return niResultMs(data.take);
    // Fistful – Peyote: odkrytí karty, na jejíž barvu hráč tipoval (střed → ruka/odhoz).
    if (data.type === 'peyote_reveal') return peyoteRevealMs();
    // Fistful – Právo západu: vynucená karta se ukáže celému stolu (střed → ruka).
    if (data.type === 'law_reveal') return lawRevealMs();
    // Fistful – Ranč: celá vyměňovaná dávka je jedna položka fronty (karty po jedné).
    if (data.type === 'ranch_discard') return ranchDiscardMs((data.cardIds || []).length);
    // Zlatá horečka – Rum: řada otočených karet uprostřed stolu, pak do odhozu.
    if (data.type === 'gear_rum') return rumRevealMs((data.cards || []).length, data.shuffle);
    // Zlatá horečka – koupená karta z balíčku vybavení (hnědá pak ještě pod balíček).
    // Wanted čekající na cíl (`aim`) letí jen na celém stole.
    if (data.type === 'gear_acquire') return data.to === 'aim' && !currentLayout().shopBand ? 0 : gearAcquireMs(data.to);
    if (data.type === 'gear_release') return gearReleaseMs();
    // Údolí stínů – Tornádo (předání karet), Poker (odhalení vyložených karet, výběr).
    // Stejný vzorec drží boty na serveru (flushVosAnim v server/anim.js).
    if (data.type === 'tornado_pass' || data.type === 'poker_reveal' || data.type === 'poker_take') {
        return vosAnimMs(data);
    }
    // Ozbrojení a nebezpeční – lety kostiček (stejný vzorec drží boty, flushAdAnim).
    if (data.type === 'ad_tokens') return adTokensMs(data);
    // Zlatá horečka – lety valounů (boty drží flushNuggetAnim).
    if (data.type === 'nuggets') return nuggetsMs(data);
    // Velká vlaková loupež – jízda vlaku a braní vagonu (core/trainAnim.js; boty drží
    // stejný vzorec, flushGtrAnim v server/anim.js).
    // Kompaktní stůl má kratší restart (bez kroků se stanicemi) – boti čekají na ten delší.
    if (data.type === 'gtr_restart') return gtrRestartMs(data, !!currentLayout().gtrBand);
    if (data.type === 'gtr_advance' || data.type === 'gtr_take' ||
        data.type === 'gtr_deal' || data.type === 'gtr_mail') return gtrAnimMs(data);
    // Divoký západ – Helena Zontero a obě půlky přerozdání rolí (Hřbitov i Helena).
    // `role_peek` trvá stejně u všech, i u těch, kdo si ho nepřehrají (role: null) –
    // jinak by se fronty klientů rozešly a stav by u každého dorazil jindy.
    if (data.type === 'helena_reveal') return helenaRevealMs();
    if (data.type === 'roles_reshuffle') return roleShuffleMs((data.playerIdxs || []).length);
    if (data.type === 'role_peek') return rolePeekMs();
    // Divoký západ – Greygory Deck: balíček postav přiletí, zamíchá se a rozdá dvojici.
    if (data.type === 'greygory_deal') return greygoryDealMs(data.poolSize, (data.old || []).length);
    // Divoký západ – Lady Růže z Texasu: výměna sedadel přeskládá půlku stolu naráz,
    // takže stav smí dorazit, teprve až oba portréty doletí na místo toho druhého.
    if (data.type === 'wws_seat_swap') return seatSwapMs();
    // Smrt rozdělená na dva kusy kvůli dělení karet mezi víc Vulture Samů.
    if (data.type === 'vulture_split_death') return deathFallMs();
    if (data.type === 'player_death_reveal') {
        return deathRevealMs(!!state?.mode3p || state?.players?.[data.playerIdx]?.role === 'Sheriff');
    }
    // Divoký západ – Sacagaway: vlna přetáčení všech cizích vějířů (příchod / odchod
    // karty). Stav s odkrytými / zakrytými rukama smí dorazit, teprve až doběhne.
    if (data.type === 'saca_flip') {
        return sacaFlipMs((data.hands || []).map(h => h.cardIds ? h.cardIds.length : (h.count || 0)));
    }
    // Divoký západ – Sacagaway: krádež z odkryté ruky se prodlouží o gesto z FAQ Q17
    // (ruka lícem dolů → zamíchání → náhodná karta → ruka zase lícem nahoru). Vzorec
    // MUSÍ sedět se serverem (holdForSacaSteal v server/anim.js), který o stejnou dobu
    // drží boty. `n` = počet karet v ruce oběti PŘED krádeží – stav krádeže dorazí až
    // za animací, takže je ve state pořád ten před ní.
    const _sacaVictim = data.type === 'jesse_jones_draw' ? data.fromPlayerIdx
                      : (data.area === 'hand' ? data.targetIdx : null);
    let _sacaExtra = 0;
    if (_sacaVictim != null && _sacaStealGesture(_sacaVictim) &&
        ['panic_sequence', 'catbalou_sequence', 'ragtime_steal', 'jesse_jones_draw'].includes(data.type)) {
        _sacaExtra = sacaStealExtraMs(state?.players?.[_sacaVictim]?.hand?.length || 0);
    }
    // A Fistful of Cards – Opuštěný důl: odhoz nad limit karet (FÁZE 3) letí lícem
    // nahoru na dobírací balíček, chvíli tam leží a teprve pak se překlopí na rub.
    // Stav se o tu dobu musí zdržet, jinak by hromádka přeskočila dřív, než se karta
    // otočí. Pozná se to podle `toDeck`, které posílá server – jiné odhozy důl nemění.
    return (ANIM_MS[data.type] ?? 400) + mineLandMs(!!data.toDeck) + _sacaExtra;
}

socket.on('card_animation', (data) => {
    // Mimo scénu/hru není co přehrát – nezařazuj, ať fronta nedrží následující stav.
    if (!gameScene || !state || !data) return;
    // Cinematika vyřazení je `essential`: nikdy se nesmí zahodit kvůli zaostávání
    // fronty. Nechává za sebou lokálně upravený stav (skryté karty, mezifáze) a bez
    // dojezdu by ho nikdo neuklidil – navíc na ni čeká i server (drží boty).
    // Odkrytí karty High Noon je taky `essential`: na její dojezd čeká i server (drží
    // boty) a bez ní by hromádka odkrytých karet přeskočila rovnou na novou kartu.
    const essential = data.type === 'player_death_discard' || data.type === 'vulture_sam_steal' ||
                      data.type === 'sheriff_penalty_discard' ||
                      data.type === 'vulture_split_death' || data.type === 'player_death_reveal' ||
                      data.type === 'high_noon_reveal' || data.type === 'new_identity_result' ||
                      data.type === 'ranch_discard' || data.type === 'saca_flip' ||
                      data.type === 'roles_reshuffle' || data.type === 'role_peek' ||
                      data.type === 'wws_seat_swap' || data.type === 'greygory_deal';
    _animQ.pushAnim(() => _playCardAnim(data), _animDurationMs(data), { essential });
});

// Úklid, který musí proběhnout PŘESNĚ na dosednutí následujícího stavu – ne o poll
// dřív a ne o poll později. Potřebuje to cinematika, po které se deska kreslí jinak,
// než jak vypadal stav pod ní (přerozdání rolí: pod sprity leží ještě STARÁ odkrytá
// role, takže by ji zánik spritů na okamžik odhalil). Fronta animací drží stav za
// cinematikou, takže stačí navěsit se na jeho commit; volá se ve stejném ticku hned
// za `_applyRoomUpdate`, tedy bez jediného snímku mezi tím.
const _afterStateOnce = [];
function onNextState(fn) { _afterStateOnce.push(fn); }
function _drainAfterState() {
    const due = _afterStateOnce.splice(0, _afterStateOnce.length);
    due.forEach(fn => { try { fn(); } catch (e) { /* úklid nesmí shodit aplikaci stavu */ } });
}

socket.on('room_update', (payload) => {
    if (!payload) return;
    // Lety kostiček žetonů (bug X) drží jen do commitu – pak kreslí pravdu stav.
    _animQ.pushState(() => { _adTokReset(); _applyRoomUpdate(payload); _drainAfterState(); });
});

// Čeká ve frontě ještě něco (další animace nebo neaplikovaný stav)? Používá
// holdThenFinish (game.js): letící sprite se nesmí vzdát držení na cíli, dokud stav,
// který ho má vystřídat, teprve stojí ve frontě. Typicky vězení odletí do odhozu a hned
// za ním jde dlouhá cinematika odkrytí karty High Noon – bez tohohle by sprite po ~720 ms
// zanikl a vězení by se na desce „vrátilo" zpátky, než konečně dorazí stav.
function animQueueBusy() {
    return _animQ.size() > 0;
}

// ── ANIMACE MÍCHÁNÍ BALÍČKU ─────────────────────────────────────────────────
// Míchání frontou NEjde: server u něj sám odkládá broadcast o 5,7 s (delší než
// cinematika), u proaktivního míchání naopak stav schválně nečeká a hra běží dál.
socket.on('reshuffle_anim', ({ cardCount, proactive, topCardId }) => {
    // `!state` = nejsme v žádné hře (doběhlá zpráva z právě opuštěného sledování) –
    // jinak by se karty rozjely přes menu.
    if (!gameScene || !state) return;

    App.reshuffleAnimating = true;
    App.blockInput = true;
    App.reshuffleIsProactive = proactive === true;

    // Karty, které se do balíčku vracejí – odspodu nahoru, jak leží v odhozu. Cinematika
    // je posbírá LÍCEM NAHORU (odhoz je lícem nahoru) a přetočí celou hromádku najednou;
    // bez nich by se sbíraly rubem a přetočení by nebylo poznat. Musí se sejmout DŘÍV,
    // než se odhoz ořízne na vrchní kartu.
    let faceIds = null;
    if (state?.deck) {
        let topCard = null;
        if (topCardId !== null && topCardId !== undefined) {
            topCard = state.deck.discardPile.find(c => c.id === topCardId) || { id: topCardId };
        } else if (state.deck.discardPile.length > 0) {
            topCard = state.deck.discardPile[state.deck.discardPile.length - 1];
        }
        faceIds = state.deck.discardPile
            .filter(c => !topCard || c.id !== topCard.id)
            .map(c => c.id);
        state.deck.discardPile = topCard ? [topCard] : [];
    }
    renderUI();

    // Samotná cinematika je sdílená s hokynářstvím (game.js playReshuffleCinematic),
    // aby to bylo v obou případech vizuálně i délkou totéž míchání. onDone odemkne UI
    // u proaktivního zamíchání, kde broadcast dorazil hned na začátku animace.
    playReshuffleCinematic(cardCount, {
        faceIds,
        onDone: () => {
            if (App.reshuffleIsProactive) {
                App.blockInput = false;
                App.reshuffleIsProactive = false;
                if (gameScene) renderUI();
            }
        }
    });
});

// getPlayerHandPos a getBoardCardPos jsou v positions.js

// ── NOVÉ MULTI-GAME SOCKET HANDLERY ──────────────────────────────────────────

socket.on('room_joined', ({ roomId, myIndex: idx }) => {
    myIndex = idx;
    App.ignoreRoomId = null;   // vlastní hra – filtr diváckých zbytků už nemá co blokovat
    App.spectating = false;
    App.debugViewAs = null;
    _rejoinDone = true;        // jsme v místnosti → auto-rejoin už neřeš
    saveBangSession(roomId);   // umožní automatický návrat po F5/výpadku
    clog('info', 'Jsem hráč ' + idx + ' v room ' + roomId);
});

// ── Auto-rejoin do rozehrané hry ─────────────────────────────────────────────
// Server drží naše místo podle tokenu (ne socket.id, ten je po reconnectu/F5 nový).
// Pošleme 'rejoin', kdykoli máme uloženou session. Emit funguje i před navázáním
// spojení – socket.io ho zabufferuje a odešle po connectu (proto kryje i úplně
// první „studené" načtení okna, kde by se 'connect' listener jinak nemusel chytit).
let _rejoinTries = 0;
let _rejoinDone = false;
function attemptRejoin() {
    if (_rejoinDone) return;
    const sess = loadBangSession();
    if (!sess || !sess.roomId) return;
    // obnov jméno po F5 – jméno, pod kterým sedím u stolu, přebíjí uložené bangName
    if (sess.name) playerName = sess.name;
    socket.emit('rejoin', { roomId: sess.roomId, token: bangToken });
}
socket.on('connect', () => {
    clearTimeout(_connTimer);
    hideConnLost();   // G2: výpadek skončil
    _rejoinDone = false; _rejoinTries = 0; _animQ.reset(); attemptRejoin();
});

// ── Nasazení nové verze za běhu ──────────────────────────────────────────────
// Server posílá otisk svého kódu po každém připojení (server/version.js). Ten první
// je verze, se kterou se načetla tahle stránka; přijde-li po reconnectu jiný, nahrál
// se mezitím na server nový kód. Prohlížeč pak běží na starém JS a rozehraná hra je
// po restartu serveru stejně pryč – ukaž výzvu k načtení stránky, ať hráč nehádá,
// proč ho to „vyhodilo do menu". Restart beze změny kódu otisk nemění, takže z pádu
// serveru se hláška neobjeví.
let _serverBuild = null;
socket.on('server_version', (build) => {
    if (!build) return;
    App.serverBuild = build;   // dlaždice „Otisk serveru" na debug obrazovce (S16)
    if (_serverBuild === null) { _serverBuild = build; clog('info', 'server build ' + build); return; }
    if (_serverBuild === build) return;
    clog('warn', 'nová verze serveru: ' + _serverBuild + ' → ' + build);
    _serverBuild = build;
    showUpdateBanner();
});

// Server naše místo (zatím) nedrží. Po zavření a rychlém otevření nového okna může
// server zpracovat náš 'rejoin' DŘÍV než disconnect starého socketu (hráč ještě není
// 'disconnected'). Pár× to proto zopakuj; teprve pak to vzdej (session pryč + menu).
socket.on('rejoin_failed', () => {
    if (_rejoinDone) return;
    if (++_rejoinTries <= 6) { setTimeout(attemptRejoin, 500); return; }
    clearBangSession();
    showToast('Návrat do hry se nepovedl', 'Hra už neběží, nebo tvoje místo mezitím zabral někdo jiný.');
    if (!roomState) return;
    roomState = null; state = null; myIndex = null; _myNextGameVote = null; App.startPressed = false;
    App.menuScreen = 'main';
    if (gameScene) renderUI();
});

attemptRejoin();   // pokus hned při načtení (buffered – odejde po connectu)

// ── Akci zahodil server (server/guard.js) ────────────────────────────────────
// Hra na nás v tu chvíli nečekala – typicky opožděný/dvojitý klik na pomalé lince
// (např. „Ukončit tah" poslaný dvakrát, než dorazil nový stav). Nový stav kvůli
// zahozené akci NEPŘIJDE, takže si UI musíme odemknout sami, ať tlačítka nezůstanou
// mrtvá; správný stav dorazí běžným broadcastem.
socket.on('action_rejected', (info) => {
    // Výjimka: běží-li cinematika vyřazení, UI zůstane zamčené až do jejího konce
    // (jinak by ji odemkl právě ten zahozený dvojklik, který smrt spustil).
    if (Object.keys(App.deathSeq).length === 0) App.blockInput = false;
    // Pauza (bug 76): klik nic neudělal, tak ať je vidět proč.
    if (info?.paused) showToast('Hra je pozastavená', 'Pokračovat může jen game leader.');
    clog('warn', 'akce zahozena serverem: ' + (info?.event || '?'), { reason: info?.reason });
    if (gameScene) renderUI();
});

function _applyRoomUpdate(payload) {
    // Doběhlý update ze hry, kterou už nesledujeme (viz stopSpectating). Bez tohohle
    // filtru by nás pár set milisekund po kliku na „Opustit sledování" hodil zpátky do hry.
    if (App.ignoreRoomId && payload.roomId === App.ignoreRoomId) return;
    // Art rozšíření se nestahuje v preloadu – dotáhne se, jakmile se o zapnutém rozšíření
    // dozvíme. `payload.options` chodí už z lobby (dřív než hra začne), `gameState.options`
    // je záloha pro stavy, kde options u místnosti nejsou. Debug ukazuje karty všech.
    ensureExpansionAssetsFor(payload.options || payload.gameState?.options);
    if (payload.gameState?.isDebug) ensureAllExpansionAssets();
    const _prevPhase = roomState?.gameState?.phase;   // fáze před tímto updatem (pro reveal trigger)
    const _prevCurrentPlayer = roomState?.gameState?.currentPlayerIndex;  // kdo byl na tahu (Kit Carlson exit)
    // Životy před tímto updatem (pro posun postavy při zásahu/vyléčení – Návrh 1).
    const _prevHealths = (roomState?.gameState?.players && _prevPhase && _prevPhase !== 'CHARACTER_SELECT')
        ? roomState.gameState.players.map(pp => pp.health) : null;
    if (payload.gameState?.phase === 'CHARACTER_SELECT' &&
        roomState?.gameState?.phase !== 'CHARACTER_SELECT') {
        App.debugSelectFor = null;
    }
    // Pokud roomPhase prechazi z lobby -> char_select, intro brzy dorazi.
    // Navazující hra startuje z 'next_lobby' (S9), nebo rovnou z konce hry (S13, plný
    // stůl) – i tam se čeká na intro, jinak by na 50 ms probliklo staré okno výběru postavy.
    // Režimy, kde server intro přeskakuje (lifecycle.js), musí zůstat bez flagu –
    // jinak by klient čekal na cinematiku, která nikdy nepřijde.
    const _introSkipped = !!(payload.gameState?.isDebug
        || payload.gameState?.options?.singleChar || payload.gameState?.options?.botGame);
    if (payload.roomPhase === 'char_select' && !_introActive() && !_introSkipped &&
        (['lobby', 'next_lobby'].includes(roomState?.roomPhase) || !!roomState?.gameState?.winner)) {
        App.introExpected = true;
    }
    // Jakmile intro dorazilo, zrus flag
    if (_introActive()) App.introExpected = false;
    if (!payload.gameState?.winner && roomState?.gameState?.winner) _myNextGameVote = null;
    // Zámek tlačítka „Zahájit hru" (view/menuDom.js) platí jen do odchodu z lobby – jakmile
    // se místnost pohne dál (hra běží / nová sestava), tlačítko je zase klikatelné. Uvolní ho
    // i neplný stůl: když někdo odešel těsně před klikem, server start zahodil a tlačítko
    // by jinak zůstalo navždy na „ZAHAJUJI…". Na konci hry (S13 – „Zahájit další hru")
    // ho uvolní kterýkoli další stav: start buď proběhl (fáze se změnila), nebo neprošel.
    if (payload.roomPhase !== 'lobby' && payload.roomPhase !== 'next_lobby') App.startPressed = false;
    else if (!payload.assetsWaiting && (payload.players || []).length < payload.maxPlayers) App.startPressed = false;
    roomState = payload;
    state = payload.gameState;
    // Lady Růže: nový stav = sedadla už jsou prohozená, portréty cinematiky můžou zmizet.
    if (App.seatSwapHide) _seatSwapRelease(false);   // překreslí se níž s novým stavem
    registerCardTexAliases(state);   // creative karty: id -> id upečené textury
    // Karty právě odlétající z ruky (hraná/odhazovaná, panika/CB) drž mimo ruce, dokud
    // animace běží – server je mohl dočasně vrátit do ruky a znovu rozeslat, jinak by
    // naskočily zpět doprostřed letu a přepočítaly rozteč (ukradená karta by mířila vedle).
    if (App.handFlyHideIds.size && state?.players) {
        state.players.forEach(pp => {
            if (pp?.hand?.length) pp.hand = pp.hand.filter(c => !App.handFlyHideIds.has(c.id));
        });
    }
    // Pojistka: na začátku (nové) hry zahoď případné uvíznuté staging-ID, aby se
    // omylem neskryla karta se stejným ID v dalším balíčku.
    if (state?.phase === 'CHARACTER_SELECT' || state?.phase === undefined) { App.pendingDrawIds.clear(); App.cardTexAlias = {}; App.drawAnims = []; App.discardAnimHideId = null; App.healthAnims = {}; App.deathDiscardHideIds.clear(); App.deathSeq = {}; App.deathHandHide = {}; App.vultureSplitIdx = null; App.stealHideIds.clear(); App.handFlyHideIds.clear(); App.sacaHandHide.clear(); App.sacaHandDown.clear(); App.storePileLiftY = 0; App.dealDeckCount = null; App.storeDealIds = new Set(); App.storeLocked = false; App.storeShuffleEndAt = 0; App.storeShuffling = false; App.storeShuffleBlock = false; App.revealShuffling = false; App.revealShuffleRunning = false; App.revealLocked = false; App.kitDealIds.clear(); App.kitRevealCards = null; App.kitPicked = []; App.luckyDealIds.clear(); App.luckyRevealCards = null; App.discardFlyHideIds.clear(); App.pedroDrawLock = false; App.playedCardFromPos = {}; App.hnDeckLeft = null; App.ffDeckLeft = null; App.wwsDeckLeft = null; _clearKitSpecSprites(); }

    // Zásah / vyléčení: posuň postavu po kartě životů o reálnou změnu životů. Smrt má
    // vlastní cinematiku (core/deathAnim.js), proto se vyžaduje NOVÝ stav > 0; opačný
    // směr (z nuly zpátky do hry) se ale animovat MÁ – Mrtvý muž (Fistful) se vrací se
    // dvěma životy a duch (Město duchů) se smí během svého tahu doléčit, takže postava
    // v obou případech vyjede od paty karty životů nahoru.
    if (_prevHealths && state?.players && !state.winner) {
        state.players.forEach((pp, i) => {
            const oldH = _prevHealths[i];
            if (typeof oldH === 'number' && pp.health > 0 && pp.health !== oldH) {
                App.healthAnims[i] = { fromHealth: oldH };
            }
        });
    }
    const _prevViewIdx = myIndex;
    if (state?.isDebug) {
        // Debug hra: jeden socket sedí na VŠECH místech, takže mu broadcastRoom pošle
        // room_update za každé z nich – pokaždé s jiným myIndex. Bez ukotvení se deska
        // při jednom broadcastu několikrát otočí (a s ní přeskládají všechny karty).
        // Drž se proto vybraného sedadla; dokud si žádné nevybral, platí to první.
        if (App.debugViewAs === undefined || App.debugViewAs === null) App.debugViewAs = payload.myIndex ?? 0;
        myIndex = App.debugViewAs;
    } else {
        myIndex = payload.myIndex ?? null;
        App.debugViewAs = null;
    }
    // Změna sedadla, ze kterého se deska kreslí: celý stůl se otočí, ale klouzání karet
    // (reflowCard) si drží domovské pozice z minulého pohledu – každá cizí karta by tedy
    // „přeletěla" přes stůl na nové místo. Domovské pozice proto zahoď.
    if (_prevViewIdx !== myIndex && typeof resetBoardSlides === 'function') resetBoardSlides();
    App.spectating = (myIndex === null);
    // Kronika (chronicle.js): přírůstek jde s tímhle stavem, tedy až za frontou animací.
    if (typeof applyChronicle === 'function') applyChronicle(payload.chronicle);

    // Fistful – Ranč: označené karty patří jedné fázi, s odchodem z ní se zahodí (jinak by
    // se starý výběr nabalil na příští Ranč, kde už ta ID nikdo nemá).
    if (state?.phase !== 'RANCH' && App.ranchSel.size) App.ranchSel.clear();
    // Údolí stínů – kolečko voleb: výběr patří jedné volbě. Zahodí se, jakmile na řadě
    // nejsem já (volba odešla, kolečko se posunulo) – jinak by se nabalil na příští.
    const _vosMine = (state?.pendingVosRound?.waiting || []).includes(myIndex);
    if (!_vosMine && App.vosSel.size) App.vosSel.clear();
    if (state?.phase !== 'POKER_TAKE' && App.vosTakeSel.size) App.vosTakeSel.clear();

    // Sejmutí / Black Jack reveal: spustí se JEDNOU při přechodu do fáze. Animaci
    // vidí všichni; vyhodnocení (resolve) automaticky odpálí ten, na koho se čeká,
    // po skončení revealu (náhrada za tlačítka [VYHODNOTIT]/[POKRAČOVAT]). U botů
    // řeší časování scheduleBotTick (server/bots.js).
    if (state?.phase === 'CHECKING' && _prevPhase !== 'CHECKING' && state.currentCheck?.active) {
        startCheckReveal(state.currentCheck);
        if (state.currentCheck.playerIdx === myIndex && myIndex !== null) {
            setTimeout(() => {
                if (state?.phase === 'CHECKING' && state.currentCheck?.active) socket.emit('resolve_check');
            }, CHECK_REVEAL_MS);
        }
    }
    if (state?.phase === 'BLACK_JACK_CHECK' && _prevPhase !== 'BLACK_JACK_CHECK' && state.drawPhaseState?.blackJackCard) {
        startBlackJackReveal(state.drawPhaseState);
        if (state.drawPhaseState.playerIdx === myIndex && myIndex !== null) {
            setTimeout(() => {
                if (state?.phase === 'BLACK_JACK_CHECK') socket.emit('resolve_black_jack', true);
            }, CHECK_REVEAL_MS);
        }
    }

    // Hokynářství: vstup do STORE → cinematika (zvednutí balíčků, rozdání, míchání);
    // odchod z STORE → balíčky zpět. Spustí se JEDNOU při přechodu fáze.
    if (state?.phase === 'STORE' && _prevPhase !== 'STORE') {
        if (typeof startStoreCinematic === 'function') startStoreCinematic();
    } else if (_prevPhase === 'STORE' && state?.phase !== 'STORE') {
        if (typeof endStoreCinematic === 'function') endStoreCinematic();
    }

    // Kit Carlson: vstup → rozdej 3 karty z balíčku do panelu (jen Kit hráč vidí);
    // odchod → vybrané letí do ruky, nevybraná zpět do balíčku (ostatním 2 ruby do ruky).
    if (state?.phase === 'KIT_CARLSON' && _prevPhase !== 'KIT_CARLSON') {
        if (state.currentPlayerIndex === myIndex) {
            if (typeof startKitCarlsonDeal === 'function') startKitCarlsonDeal();
        } else if (typeof startKitCarlsonDealSpectator === 'function') {
            // Ostatní (i divák): 3 rubové karty přiletí k Němu a zaparkují u středu.
            startKitCarlsonDealSpectator();
        }
    } else if (state?.phase === 'KIT_CARLSON' && _prevPhase === 'KIT_CARLSON') {
        // Mezivýběr (1. karta) – jen pro ostatní: jedna parkující karta letí do ruky Kita.
        if (state.currentPlayerIndex !== myIndex && typeof advanceKitCarlsonSpectator === 'function') advanceKitCarlsonSpectator();
    } else if (_prevPhase === 'KIT_CARLSON' && state?.phase !== 'KIT_CARLSON') {
        // Vybrané karty už odletěly do ruky při kliknutí; tady doletí jen NEvybraná do
        // balíčku (jen pro Kit hráče – ostatním rostla ruka průběžně, bez animace).
        if (_prevCurrentPlayer === myIndex) {
            if (typeof playKitCarlsonResult === 'function') playKitCarlsonResult();
        } else if (typeof finishKitCarlsonSpectator === 'function') {
            finishKitCarlsonSpectator();
        }
    }

    // Claus "The Saint" (Fistful): vstup do fáze → odkrytá řada přiletí z balíčku
    // doprostřed stolu (Claus lícem, ostatní rubem); odchod → úklid geometrie.
    if (state?.phase === 'CLAUS_GIVE' && _prevPhase !== 'CLAUS_GIVE') {
        if (typeof startClausDeal === 'function') startClausDeal();
    } else if (_prevPhase === 'CLAUS_GIVE' && state?.phase !== 'CLAUS_GIVE') {
        if (typeof endClausDeal === 'function') endClausDeal();
    }

    // Lucky Duke: vstup → rozdej 2 karty z balíčku do panelu (vidí všichni);
    // odchod → obě karty letí do odhozu (výsledek checku animuje server zvlášť).
    if (state?.phase === 'LUCKY_DUKE' && _prevPhase !== 'LUCKY_DUKE') {
        if (typeof startLuckyDukeDeal === 'function') startLuckyDukeDeal();
    } else if (_prevPhase === 'LUCKY_DUKE' && state?.phase !== 'LUCKY_DUKE') {
        if (typeof playLuckyDukeResult === 'function') playLuckyDukeResult();
    }

    // High Noon (přibalené) – Nová identita: vstup do fáze spustí nálet odložené karty
    // doprostřed (jen u toho, kdo se rozhoduje); odchod uklidí stav cinematiky.
    if (state?.phase === 'NEW_IDENTITY' && _prevPhase !== 'NEW_IDENTITY') {
        if (state.pendingNewIdentity?.playerIdx === myIndex && myIndex !== null) {
            startNewIdentityReveal(state.pendingNewIdentity.character);
        }
    } else if (_prevPhase === 'NEW_IDENTITY' && state?.phase !== 'NEW_IDENTITY') {
        App.niReveal = null;
        App.niHideSecond = false;
        App.niHideChar = false;
    }

    if (state?._cardData && !App.allCardsData) App.allCardsData = state._cardData;
    // Naklikaná, ale ještě nepotvrzená líznutí (core/drawCounter.js – včetně resetu při
    // změně vlastníka fáze lízání, tj. u řetězu kill-rewardů: odměna za banditu → Herb Hunter).
    Object.assign(App, nextDrawCounters(App, state?.phase, state?.drawPhaseState));
    // Pedro Ramirez: server potvrdil stav → odemkni odhoz pro případné další tahy.
    App.pedroDrawLock = false;
    // Jesse Jones: totéž pro krádež z ruky soupeře (zámek drží jen do potvrzení stavu).
    App.jesseStealLock = false;

    // Intro + CHARACTER_SELECT: pokud intro_chars jeste nedorazil, pouzij state jako fallback
    // Navazující hra broadcastuje stav i BĚHEM rozhodování přeživších (charChoices už
    // v něm jsou) – tam se výběr postav spustit nesmí, teprve až začne char fáze.
    if (_introActive() && state?.phase === 'CHARACTER_SELECT' &&
        (!_introState.nextGame || _introState.charPhaseStarted) &&
        !_introState.myCharChoices && state.players?.[myIndex]?.charChoices?.length) {
        _introState.myCharChoices = state.players[myIndex].charChoices;
        // Pojistka: kdyby intro_chars (a tím i reveal-let) nedorazil, spusť ho teď.
        if (!_introState.charFlipStarted && typeof _startCharChoicesFlip === 'function') _startCharChoicesFlip();
    }
    // Intro + CHARACTER_SELECT: aktualizuj allCharsChosen pokud vsichni uz maji postavu
    if (_introActive() && state?.phase === 'CHARACTER_SELECT' && state.players) {
        const pending = state.players.filter(p => p.health > 0 && !p.character).length;
        if (pending === 0 && !_introState.allCharsChosen) {
            // server jeste neposlal chars_slide_in - neresime, jen zobrazujeme cekani
        }
    }

    if (selectedState.sidKetchum !== undefined &&
        state?.pendingResponse?.active &&
        state.pendingResponse.targetIdx === myIndex) {
        selectedState.sidKetchum = undefined;
    }

    // Resetuj Sid staged mode pokud fáze již není RESPOND nebo DYNAMITE_DAMAGE
    if (selectedState.sidKetchum !== undefined &&
        state?.phase !== "RESPOND" && state?.phase !== "DYNAMITE_DAMAGE") {
        selectedState.sidKetchum = undefined;
    }

    // Míchání drží UI zamčené i po doručení stavu (klasické proaktivní domíchání i
    // dojezd míchání v hokynářství) – to odemkne až konec cinematiky, ne broadcast.
    if (App.reshuffleAnimating) {
        App.reshuffleAnimating = false;
        if (!App.reshuffleIsProactive && !App.storeShuffleBlock) {
            App.blockInput = false;
        }
    } else {
        if (!App.reshuffleIsProactive && !App.storeShuffleBlock) {
            App.blockInput = false;
        }
    }

    // Požehnání/Prokletí – pojistka k přepečení karet v cinematice odkrytí (viz
    // high_noon_reveal). Sem se dostane divák, který přišel doprostřed hry, i konec hry
    // (activeEvent zmizí → karty zpátky do vytištěných barev). Idempotentní: když platná
    // barva sedí, neudělá nic, takže se běžný update nezdrží.
    if (gameScene) applySuitOverride(gameScene, suitOverrideForEvent(state?.activeEvent?.key));

    if (gameScene) renderUI();
}

socket.on('lobby_list', (list) => {
    App.lobbyList = list || [];
    const focused = document.activeElement;
    if (gameScene && focused?.tagName !== 'INPUT') renderUI();
});

socket.on('taken_names', (list) => {
    App.allTakenNames = list || [];
    const focused = document.activeElement;
    // Detail hry (S7, view/menuDom.js) podle nich hlásí obsazené jméno – překresluje se taky.
    if (gameScene && focused?.tagName !== 'INPUT') renderUI();
});

socket.on('game_list', (list) => {
    App.gameList = list || [];
    const focused = document.activeElement;
    // Server ho rozesílá spolu s lobby_list všem – u stolu se kvůli němu nepřekresluje.
    if (gameScene && !roomState && focused?.tagName !== 'INPUT') renderUI();
});

// ── KONEC SLEDOVÁNÍ HRY ──────────────────────────────────────────────────────
// Divák sedí v serverovém kanálu '<roomId>_spectators' a chodí mu odtud room_update,
// animace i intro. Klik na „Opustit sledování" proto musí serveru poslat
// 'leave_spectate' (jinak nás první další broadcast vrátí z menu do hry) a než
// odhlášení doběhne, ignorujeme zprávy té místnosti i lokálně.
function stopSpectating(roomId) {
    App.ignoreRoomId = roomId || roomState?.roomId || null;
    _resetIntro();        // odchod během intra → zahoď zbytky cinematiky
    _animQ.reset();       // rozdělaná fronta patří opuštěné hře
    roomState = null; state = null; myIndex = null; _myNextGameVote = null; App.startPressed = false;
    App.spectating = false;
    App.blockInput = false;
    App.menuScreen = 'spectate_list';
    App.spectateListFetched = false;   // seznam her se načte znovu (mohl se změnit)
    if (gameScene) renderUI();
}

// Server potvrdil odhlášení z kanálu. Pořadí zpráv na jednom socketu je zaručené,
// takže starší updaty té místnosti už dorazily → filtr může jít pryč.
socket.on('spectate_left', () => { App.ignoreRoomId = null; });

// Odchod z místnosti do menu. `ignoreRoomId` se nastaví na opuštěnou hru (ne na null):
// server sice po rozpuštění místnosti nic dalšího neposílá (closeRoom v server/rooms.js),
// ale zprávy odeslané těsně předtím můžou ještě dorazit – bez filtru by nás vrátily z menu
// zpátky do hry (a člověk by v ní byl „napůl": deska se kreslí, ale hra už neexistuje).
// Filtr shodí `room_joined` (vstup do jakékoli místnosti) i klik na sledování ve view/menu.js.
function _leaveToMenu(screen) {
    App.ignoreRoomId = roomState?.roomId || null;
    clearBangSession();   // záměrný odchod → po F5 se nevracet do hry
    _resetIntro();        // odchod během intra → zahoď zbytky cinematiky (jinak se zdědí do další hry)
    _animQ.reset();       // rozdělaná fronta patří opuštěné hře – nic z ní už nedocommitovat
    roomState = null; state = null; myIndex = null; _myNextGameVote = null; App.startPressed = false;
    App.spectating = false;
    App.blockInput = false;   // zámek patřil akci v opuštěné hře
    App.menuScreen = screen;
    if (gameScene) renderUI();
}

socket.on('go_to_menu', () => {
    _leaveToMenu('main');
});

socket.on('kicked_from_game', (msg) => {
    App.kickedMsg = msg || 'Game leader ukončil hru.';
    App.kickedSpectator = !!App.spectating;   // _leaveToMenu příznak sledování shodí
    _leaveToMenu('kicked');
});

socket.on('notify', (msg) => {
    clog('warn', 'Notify: ' + msg);
    App.notifyMsg = msg;
    if (gameScene) renderUI();
});

// Server posílá { title, hint } (server/handlers.lobby.js). Věta „co s tím" zůstane
// v liště akcí na S7 až do dalšího pokusu; hláška (G3) se ukazuje jen tehdy, když hráč
// na S7 není – jinak by tutéž informaci říkala dvakrát.
socket.on('join_error', (err) => {
    const v = joinErrorView(err);
    App.joinError = v.hint || v.title;
    if (menuDomScreen() !== 'join_room') showToast(v.title, v.hint);
    if (gameScene) renderUI();
});
