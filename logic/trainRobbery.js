// logic/trainRobbery.js — mixin GameState: rozšíření Velká vlaková loupež (The Great Train
// Robbery). Připojuje se na GameState.prototype (browser: <script> po logic.js; Node:
// require z logic.js). Globály v těle (gtrOn, gtrLocoSideFor, GTR_TRAIN_CARS, Card,
// CardType…) poskytuje core/trainRobbery.js a logic/entities.js (browser <script> dříve /
// Node shim v logic.js).
//
// Plán: docs/vlakova-loupez-plan.md. Rozšíření přidává SDÍLENÝ OBJEKT UPROSTŘED STOLU,
// KTERÝ SE HÝBE: řada stanic (tolik, kolik je hráčů) a pod ní vlak – lokomotiva + 3 vagony.
// Na začátku každého šerifova tahu se posune o stanici doprava; když přejede poslední
// stanici (konečná), lokomotiva vyhodnotí svůj efekt, trať se zamíchá a vlak jede znovu
// s lokomotivou otočenou na druhou stranu.
//
// Fáze V0 (kostra): stav vlaku, příprava, posun na začátku šerifova tahu a konečná JEN
// S RESTARTEM (efekt lokomotivy přijde ve V2).
// Fáze V1 (braní): akce gtr_take (platba stanice, posun zdarma, limit), doplňování vlaku,
// „vagon nikdy do ruky" (_gtrTake + pojistka _gtrNormalize), trvalé vagony (Plošinový
// a Vyhlídkový vůz v core/distance.js, Soukromý a Vězeňský vagon přes gtrPrivateShield /
// gtrPrisonerShield, Jídelní vůz tady).
// Fáze V2 (konečná): krokovač konečné (`pendingGtrEotl`) – šance vzít vagon, efekt
// lokomotivy (Ironhorse = BANG! na každého, Leland = Hokynářství), odložená výhra
// a restart; karty Příští stanice, Plnou parou vpřed a Vodojem.
//
// ── Stav (§2.4) ─────────────────────────────────────────────────────────────────
//   gtrStationCount  – délka řady (R4: počet hráčů při startu, nemění se)
//   gtrStations      – odkryté stanice zleva doprava: { key, name, cost } (key = JMÉNO)
//   gtrStationPile   – zbytek stanic lícem dolů (pořadí tajné → redakce)
//   gtrTrain         – { pos, cars, loco }: lokomotiva pod stanicí `pos` (pos === N =
//                      za poslední stanicí), `cars[0]` hned za ní; dvojice se počítá
//                      (gtrCarStation / gtrPairedCar v core/trainRobbery.js)
//   deck.railcars    – balíček vagonů lícem dolů, sahá se na něj jen přes Deck
//   _gtrRounds       – kolikrát už vlak dojel na konečnou (log, kronika)
//   pendingGtrEotl   – rozjetá konečná { step, times, done, ret, playerIdx, chance, cause }
//                      (§2.9); `_gtrIronhorse` = { queue } zbývající cíle Ironhorse;
//                      `_gtrDeferWin` = výhra se vyhodnotí až po efektu lokomotivy (R5)
(function () {
const TrainRobberyMixin = {
    _gtrOn() {
        return gtrOn(this);
    },

    // ── Příprava (setupGame / setupDebugGame / setupNextGame) ───────────────────
    // Bez zapnutého rozšíření zůstane stav prázdný (`gtrTrain === null`) a všechny háky
    // v pravidlech jsou no-op. Navazující hra staví vlak znovu od nuly.
    _setupTrain(options = {}, playerCount = 0) {
        this.gtrStationCount = 0;
        this.gtrStations = [];
        this.gtrStationPile = [];
        this.gtrTrain = null;
        this._gtrRounds = 0;
        if (this.deck) this.deck.railcars = [];
        this._gtrAnim = null;
        this._gtrEotlDeferred = null;
        this.pendingGtrEotl = null;
        this._gtrIronhorse = null;
        this._gtrDeferWin = false;
        this.pendingGtrCattle = null;
        this.pendingGtrMail = null;
        this.pendingGtrLounge = null;
        this.pendingGtrGhost = null;
        this._gtrCircus = null;
        this._gtrExpressIdx = null;
        this._gtrExpressDone = false;
        const on =options.expansions && options.expansions.vlakova_loupez;
        const data = this.gtrData;
        if (!on || !data || !Array.isArray(data.stations) || !Array.isArray(data.railcars)) return;

        // „Otoč tolik stanic, kolik je hráčů." Balíček stanic drží jen to, co pravidla
        // potřebují: klíč (= jméno, identita i soubor artu), české jméno a cenu.
        this.gtrStationCount = Math.max(1, Math.min(playerCount || 0, data.stations.length));
        this.gtrStationPile = this.deck.shuffleArray(
            data.stations.map(s => ({ key: s.key, name: s.name, cost: s.cost })));
        this._gtrDealStations();

        // Balíček vagonů: každý vagon je karta (leží před hráči jako modrá karta).
        this.deck.railcars = data.railcars.map(c => this._gtrMakeRailcar(c));
        this.deck.shuffleArray(this.deck.railcars);

        // Strana lokomotivy sejmutím (české pravidlo, R1): ♣/♠ → Ironhorse, jinak Leland.
        // Sejmutá karta jde do odhozu jako každé sejmutí. Na startu hry žádná událost
        // neplatí, ale barva jde stejně přes _effSuit (jediný zdroj barvy karty).
        const cut = this.deck.draw({ toDiscard: true });
        const loco = gtrLocoSideFor(cut ? this._effSuit(cut) : null);
        if (cut) this.deck.discard(cut);

        // „Lokomotivu polož pod první (levou) stanici, 3 náhodné vagony vlevo od ní."
        this.gtrTrain = { pos: 0, cars: [], loco };
        this._gtrAttachDeck();
        this._gtrRefill();
        this.logEvent('gtr', {
            act: 'setup', loco, cut: cut ? `${cut.name} ${cut.value}${cut.suit}` : null,
            stations: this.gtrStations.map(s => s.name),
            cars: this.gtrTrain.cars.map(c => c.name),
        });
    },

    // Vagon jako karta. Stejná konverze jako `Deck.initializeStandardDeck` (typ přes
    // CardType, metadata rozšíření pro render); vagon nemá barvu ani hodnotu.
    _gtrMakeRailcar(c) {
        const card = new Card(c.id, c.name, CardType[c.type] || c.type, null, null, c.props || {});
        card.effect = (c.props && c.props.effect) || null;
        card.art = c.art || null;
        card.exp = c.exp || null;
        card.border = c.border || null;
        return card;
    },

    // Nová řada stanic z balíčku stanic (vrch = začátek pole). Projeté stanice leží dole
    // lícem nahoru (`_gtrFaceUp`, vzor balíčku vagonů): jakmile na ně přijde řada, zbytek
    // balíčku se zamíchá a dorozdá se z něj. Vrací, kolikátá stanice byla první po
    // zamíchání (null = nemíchalo se).
    _gtrDealStations() {
        const pile = this.gtrStationPile;
        const row = [];
        let shuffled = null;
        while (row.length < this.gtrStationCount && pile.length) {
            if (pile[0]._gtrFaceUp) {
                pile.forEach(s => { delete s._gtrFaceUp; });
                this.deck.shuffleArray(pile);
                shuffled = row.length;
            }
            row.push(pile.shift());
        }
        this.gtrStations = row;
        return shuffled;
    },

    // Hák balíčku vagonů: vrácený vagon hned doplní vlak (R6 – „jakmile budou nějaké
    // vagony znovu k dispozici, začněte je připojovat"). Nevýčtové pole, do JSON nejde.
    _gtrAttachDeck() {
        if (!this.deck) return;
        Object.defineProperty(this.deck, '_onRailcar', {
            value: () => this._gtrRefill(), enumerable: false, writable: true, configurable: true,
        });
    },

    // Doplnění vlaku na 3 vagony z balíčku vagonů. „Jakmile budou nějaké vagony znovu
    // k dispozici, začněte je připojovat k jedoucímu vlaku, dokud jich nebude plný
    // počet" (R6) – nový vagon přibude na KONEC vlaku.
    // Vrací, kolikátý přidaný vagon přišel jako první po zamíchání balíčku (null = nemíchalo
    // se) – animace podle toho míchání ukáže. Během restartu (`_gtrNoRefill`) čeká.
    _gtrRefill() {
        const t = this.gtrTrain;
        if (!t || !this.deck || this._gtrNoRefill) return null;
        const had = t.cars.length;
        let shuffled = null;
        while (t.cars.length < GTR_TRAIN_CARS) {
            const pile = this.deck.railcars;
            if (pile.length && pile[pile.length - 1]._gtrFaceUp) shuffled = t.cars.length - had;
            const car = this.deck.drawRailcar();
            if (!car) break;
            t.cars.push(car);
        }
        return shuffled;
    },

    // ── Posun vlaku: jediná cesta (§2.7) ────────────────────────────────────────
    // Všechno, co hýbe vlakem (šerif na začátku tahu, posun zdarma, Příští stanice,
    // Plnou parou vpřed, ve V6 Zippy Roy), jde přes tuhle metodu.
    // `ctx = { cause, ret, times }`. Vrací true, když konečná čeká na rozhodnutí hráče
    // (šance vzít vagon, obrana proti Ironhorse, výběr v Hokynářství) – volající pak
    // nepokračuje; konečná se po doběhnutí vrátí sama podle `ctx.ret` (§2.9).
    // `ctx.deferEotl` (posun zdarma uvnitř braní vagonu): konečná se jen poznamená
    // (`_gtrEotlDeferred`) a spustí ji braní, až hráč vagon vezme.
    _gtrAdvance(steps = 1, ctx = {}) {
        const t = this.gtrTrain;
        if (!t || steps <= 0) return false;
        const from = t.pos;
        t.pos = Math.min(t.pos + steps, this.gtrStationCount);
        this.logEvent('gtr', { act: 'advance', from, to: t.pos, cause: ctx.cause || null });
        this._gtrAnimPush({ type: 'gtr_advance', from, to: t.pos, n: this.gtrStationCount });
        if (t.pos >= this.gtrStationCount) {
            if (ctx.deferEotl) { this._gtrEotlDeferred = { cause: ctx.cause || null }; return false; }
            return this._gtrStartEotl(ctx);
        }
        // Shade O'Connor reaguje na posun mimo svůj tah – frontou, až doběhne efekt, který
        // vlak posunul (na konečné až v kroku `arrive` krokovače konečné).
        this._gtrShadeQueue();
        return false;
    },

    // Shade O'Connor (V6b): „Kdykoli se vlak posune vpřed mimo tvůj tah, můžeš odhodit
    // 1 kartu z ruky a dobrat si 1 kartu." Do fronty odložených akcí (GTR_SHADE) jde jen,
    // kdo reagovat může (je ve hře a má kartu v ruce – vzor R4 Údolí stínů); hráč na tahu
    // ne. Vrací true, když někoho zařadil.
    _gtrShadeQueue() {
        const n = this.players.length;
        let any = false;
        for (let k = 1; k < n; k++) {
            const i = (this.currentPlayerIndex + k) % n;
            const a = { type: 'GTR_SHADE', playerIdx: i };
            if (!this._gtrShadeValid(a)) continue;
            this.specialActionQueue.push(a);
            any = true;
        }
        return any;
    },

    // Má položka GTR_SHADE pořád smysl? (Pročištění fronty, _pruneSuzyQueue.)
    _gtrShadeValid(a) {
        const q = this.players[a.playerIdx];
        return !!q && isInPlay(q) && a.playerIdx !== this.currentPlayerIndex &&
               hasAbility(q, "Shade O'Connor") && (q.hand || []).length > 0;
    },

    // Z fronty: Shade se rozhoduje (fáze GTR_SHADE, akce gtr_shade { cardId | null }).
    _gtrShadeStart(action) {
        this.pendingGtrShade = { playerIdx: action.playerIdx };
        this.phase = 'GTR_SHADE';
        return true;
    },

    // Akce gtr_shade: odhodí kartu z ruky a lízne si 1 (jednotně – UHYB_DRAW s štítkem
    // na začátek fronty), nebo nechá být (cardId null).
    gtrShade(playerIdx, cardId) {
        if (!gtrShadeOk(this, playerIdx, cardId)) return false;
        const p = this.players[playerIdx];
        this.pendingGtrShade = null;
        if (cardId != null) {
            const hi = p.hand.findIndex(c => c && c.id === cardId);
            const card = p.hand.splice(hi, 1)[0];
            this.deck.discard(card);
            this._gtrAnimPush({ type: 'hand_to_discard', fromPlayerIdx: playerIdx, cardId: card.id });
            this.specialActionQueue.unshift({ type: 'UHYB_DRAW', playerIdx, label: "Shade O'Connor" });
            this.logEvent('special', { who: p.name, card: "Shade O'Connor", msg: `vlak se posunul – odhazuje ${card.name} a líže si kartu` });
        }
        this._resumeAfterSpecial();
        return true;
    },

    // Animace zapisují pravidla, posílá je hák před broadcastem (flushGtrAnim,
    // server/anim.js) – posun i braní nastávají v různých akcích (start tahu, gtr_take).
    _gtrAnimPush(a) {
        if (!this._gtrAnim) this._gtrAnim = [];
        this._gtrAnim.push(a);
        // Bez broadcastu (testy, zátěž) se dávka nikdy neodešle – ať neroste donekonečna.
        if (this._gtrAnim.length > 40) this._gtrAnim.shift();
    },

    // Krok krokovače startu tahu (`_runBeginTurn`, logic/highNoon.js), hned ZA platností
    // schopností (R2): „Na začátku každého tahu Šerifa se lokomotiva posune o jednu
    // stanici doprava." Platí už pro PRVNÍ tah šerifa. Šerifa určuje `_eventFlipperIdx`
    // (šerif vyřazen ve hře pro 3 → první další v pořadí). Na tahu navíc (Vendeta,
    // Zlatá horečka, Expresní vůz) se vlak neposouvá (R3) – je to hodiny kola, ne tahu.
    _gtrSheriffAdvance() {
        if (!this.gtrTrain) return false;
        if (this.currentPlayerIndex !== this._eventFlipperIdx()) return false;
        if (this._extraTurn) return false;
        if (this._gtrAdvance(1, { cause: 'sheriff', ret: 'BEGIN_TURN' })) return true;
        // Shade O'Connor reaguje hned (fronta), start tahu pokračuje po ní.
        this._pruneSuzyQueue();
        if (!this.specialActionQueue.some(a => a.type === 'GTR_SHADE')) return false;
        this._continueAfterQueue('BEGIN_TURN');
        if (this._processSpecialQueue()) return true;
        this._cancelAfterQueue('BEGIN_TURN');
        return false;
    },

    // ── Braní vagonu (§2.8) ─────────────────────────────────────────────────────
    // Akce gtr_take { carIdx, pay, advance, placeOn } je JEDNA a atomická: posun zdarma
    // a vzetí jdou v jedné zprávě, takže nevznikne stav „posunul a nezaplatil" (kdo
    // posune, MUSÍ vzít) a jiný posouvající efekt se mezi ně nevloží. Všechno se ověří
    // PŘED první změnou (gtrTakeOk / gtrPayOk / gtrPlaceTargets – tytéž dotazy má klient
    // i bot). Vrací true, když vagon vzal.
    // `opts.mode`: 'pay' (běžné braní), 'water' (Vodojem – libovolný vagon zdarma, bez
    // posunu a mimo limit; volá ho jen playCard), 'sancho' (Sancho – libovolný vagon
    // zdarma, posun smí, do limitu se počítá, 1× za tah). Na konečné (fáze GTR_EOTL_TAKE)
    // jde o šanci vzít vagon: platí se jako obvykle a pak pokračuje krokovač konečné.
    takeRailcar(playerIdx, opts = {}) {
        const carIdx = opts.carIdx;
        const water = opts.mode === 'water';
        const sancho = opts.mode === 'sancho';
        const free = water || sancho;
        const eotl = !water && gtrEotlTakePhase(this, playerIdx);
        const advance = !water && !eotl && !!opts.advance;
        if (water ? !gtrWaterOk(this, playerIdx, carIdx)
            : sancho ? !gtrSanchoOk(this, playerIdx, carIdx, advance)
            : !gtrTakeOk(this, playerIdx, carIdx, advance)) return false;
        const t = this.gtrTrain;
        const p = this.players[playerIdx];
        const car = t.cars[carIdx];
        const stIdx = free ? -1 : gtrTakeStation(this, carIdx, advance);
        const st = free ? null : this.gtrStations[stIdx];
        const pay = Array.isArray(opts.pay) ? opts.pay : [];
        if (!free && !gtrPayOk(this, playerIdx, st.cost, pay)) return false;
        const placeOn = car.placeAny && Number.isInteger(opts.placeOn) ? opts.placeOn : playerIdx;
        if (!gtrPlaceTargets(this, playerIdx, car).includes(placeOn)) return false;

        // 1. Posun zdarma (konečnou spustí až vzetí vagonu).
        if (advance) {
            p._gtrFreeAdvTurn = this.turnId;
            this._gtrAdvance(1, { cause: 'free', by: playerIdx, deferEotl: true });
        }
        // 2. Platba. Henry Block ani Odškodnění se nespouští – platí si hráč sám.
        const paid = free ? { names: [] } : this._gtrPay(playerIdx, st.cost, pay);
        if (sancho) p._gtrSanchoTurn = this.turnId;
        // 3. Vagon z vlaku, vagony za ním se dosunou a konec vlaku se doplní.
        const ci = t.cars.indexOf(car);
        if (ci !== -1) t.cars.splice(ci, 1);
        const before = new Set(t.cars.map(c => c.id));
        const refillShuffle = this._gtrRefill();
        const refill = t.cars.filter(c => !before.has(c.id)).map(c => c.id);
        // 4. Vyložení a započtení do limitu (Vodojem se nepočítá).
        const target = this.players[placeOn];
        this._gtrPlaceCar(placeOn, car);
        if (!water) {
            const prev = gtrTakesThisTurn(this, p);
            p._gtrTakes = { turn: this.turnId, n: prev + 1 };
        }
        this.logEvent('gtr', { act: 'take', who: p.name, wi: playerIdx, card: car.name,
                               ...(water ? { water: true } : sancho ? { sancho: true }
                                   : { station: st.name, cost: st.cost, paid: paid.names }),
                               ...(placeOn !== playerIdx ? { to: target.name, ti: placeOn } : {}),
                               ...(advance ? { advance: true } : {}),
                               ...(eotl ? { eotl: true } : {}) });
        this._gtrAnimPush({ type: 'gtr_take', playerIdx, toIdx: placeOn, carId: car.id, carIdx,
                            stationIdx: stIdx, refill, refillShuffle, boardIdx: 1 + target.board.length - 1 });
        // Suzy Lafayette zaplatila poslední kartou z ruky → lízne si až teď („nejdřív
        // doběhne efekt"); Bart Cassidy za Tombrock taky z fronty.
        this.checkSuzyLafayette(p);
        // 5a. Šance na konečné využitá → krokovač konečné pokračuje (fronta napřed).
        // Benny Brawler si jich smí na konečné vzít víc – šance se nabídne znovu.
        if (eotl) {
            if (gtrTakeLimitOk(this, playerIdx)) this.pendingGtrEotl.step = 'chance';
            this._gtrEotlQueueThen();
            return true;
        }
        // 5b. Posun zdarma dojel na konečnou → teď (šance vzít vagon už byla).
        if (this._gtrEotlDeferred) {
            const d = this._gtrEotlDeferred;
            this._gtrEotlDeferred = null;
            if (this._gtrStartEotl({ cause: d.cause, ret: 'PLAY' })) return true;
        }
        if (water) return true;   // Vodojem: frontu dobere playCard
        this._processSpecialQueue();
        return true;
    },

    // Zaplatí cenu stanice (ověřenou gtrPayOk). Karty jdou do odhozu přes Deck (vagon sám
    // pod balíček vagonů), Tombrock bere 1 život mimo handleDamage (není to zranění:
    // žádný valoun, odměna ani Obětavý skok, R9) – Bart Cassidy si ale lízne.
    _gtrPay(playerIdx, cost, payIds) {
        const p = this.players[playerIdx];
        const names = [];
        if (cost === 'LIFE') {
            p.health -= 1;
            names.push('1 život');
            this._afterLifeLost(playerIdx, { attackerIdx: null, last: false });
            if (hasAbility(p, 'Bart Cassidy')) this.specialActionQueue.push({ type: 'BART_DRAW', playerIdx });
            return { names };
        }
        payIds.forEach(id => {
            let card = null;
            const hi = p.hand.findIndex(c => c && c.id === id);
            if (hi !== -1) {
                card = p.hand.splice(hi, 1)[0];
                this._gtrAnimPush({ type: 'hand_to_discard', fromPlayerIdx: playerIdx, cardId: card.id });
            } else if (p.weapon && p.weapon.id === id) {
                card = p.weapon;
                p.weapon = { id: -1, name: "Colt .45", type: CardType.WEAPON, props: { range: 1 } };
                this._gtrAnimPush({ type: 'board_to_discard', fromPlayerIdx: playerIdx, cardId: card.id, boardIdx: 0 });
            } else {
                const bi = p.board.findIndex(c => c && c.id === id);
                if (bi === -1) return;
                card = p.board.splice(bi, 1)[0];
                this._gtrAnimPush({ type: 'board_to_discard', fromPlayerIdx: playerIdx, cardId: card.id, boardIdx: 1 + bi });
            }
            names.push(card.name);
            this.deck.discard(card);
        });
        return { names };
    },

    // ── „Vagon nikdy do ruky" (§2.5) ────────────────────────────────────────────
    // Každá cesta, kudy karta ze stolu jde k jinému hráči (Panika, Pat Brennan, Vulture
    // Sam), volá tohle místo `hand.push`: vagon se vyloží před nového majitele, ostatní
    // karty jdou do ruky. Vagon duchů šerif mít nesmí: „musíte ho vyložit před jiného
    // hráče" (podklad §11) – počká ve frontě odložených akcí (GTR_GHOST_GIVE), ať
    // nejdřív doběhne efekt, kterým ho šerif získal. Vrací, kam karta skončila:
    // 'hand' | 'board' | 'give'.
    _gtrTake(p, card) {
        if (!card || !p) return null;
        if (!card.railcar) { p.hand.push(card); return 'hand'; }
        if (card.notSheriff && p.role === 'Sheriff') {
            this.specialActionQueue.push({ type: 'GTR_GHOST_GIVE', playerIdx: this.players.indexOf(p), card });
            return 'give';
        }
        this._gtrPlaceCar(this.players.indexOf(p), card);
        return 'board';
    },

    // Vyložení vagonu před hráče `i` – jediná cesta pro braní, Salonní vůz, předání
    // Vagonu duchů i krádež. Vagon duchů před VYŘAZENÉHO ho vrací do hry s nulou životů
    // (podklad §11: „zůstává ve hře (nebo se do ní vrací)"): odvozený stav (isVosGhost)
    // platí hned, příznak `_vosWasGhost` je jen pro úklid po odchodu (_vosGhostSettle).
    _gtrPlaceCar(i, car) {
        const q = this.players[i];
        if (!q || !car) return;
        q.board.push(car);
        if (car.effect !== 'GTR_GHOST_CAR' || !isVosGhost(q) || q._vosWasGhost) return;
        q._vosWasGhost = true;
        this.logEvent('event', { card: car.name, who: q.name, msg: 'vrací se do hry s nulou životů' });
    },

    // ── Vagon duchů (V4, plán §2.11) ────────────────────────────────────────────
    // „Pokud máš být vyřazen, zůstáváš místo toho ve hře, ale nemůžeš získat ani
    // ztratit žádné životy." Pravidlo je Duch z Údolí stínů (hasDuchCard bere i Vagon
    // duchů), tady je jen chvíle, kdy se z živého držitele Duch stane: volá to
    // handlePlayerDeath hned za Teren Killem. Vyřazení se neděje vůbec – žádná odměna,
    // Vulture Sam, odhalení role ani pokuta šerifovi. Laso (Fistful) a Belle Star v jejím
    // tahu vagonu efekt berou (karty ve hře nemají efekt) → hráč vypadá normálně.
    _gtrGhostCarSave(idx) {
        const p = this.players[idx];
        if (!p || !(p.board || []).some(c => c && c.effect === 'GTR_GHOST_CAR')) return false;
        if (this._boardDead()) return false;
        const cur = this.players[this.currentPlayerIndex];
        if (idx !== this.currentPlayerIndex && cur && hasAbility(cur, 'Belle Star')) return false;
        p.health = 0;
        p._vosWasGhost = true;
        this.logEvent('event', { card: 'Vagon duchů', who: p.name, msg: 'místo vyřazení zůstává ve hře s nulou životů' });
        return true;
    },

    // Z fronty odložených akcí: šerif vybírá, komu Vagon duchů vyloží. Jediná možnost
    // → bez otázky; žádná (nemělo by nastat – vyřazený hráč bere taky) → pod balíček
    // vagonů. Vrací true, když se čeká na volbu.
    _gtrGhostGiveStart(action) {
        const card = action.card;
        this.pendingGtrGhost = { playerIdx: action.playerIdx, card };
        this.phase = 'GTR_GHOST_GIVE';
        const ok = this.players.map((q, i) => i).filter(i => gtrGhostGiveOk(this, action.playerIdx, i));
        if (ok.length === 1) { this.gtrGhostGive(action.playerIdx, ok[0]); return true; }
        if (ok.length) return true;
        this.pendingGtrGhost = null;
        this.phase = this.interruptedPhase || 'PLAY';
        this.deck.discard(card);
        return false;
    },

    // Akce gtr_ghost_give { toIdx }.
    gtrGhostGive(playerIdx, toIdx) {
        if (!gtrGhostGiveOk(this, playerIdx, toIdx)) return false;
        const { card } = this.pendingGtrGhost;
        this.pendingGtrGhost = null;
        const q = this.players[toIdx];
        this._gtrPlaceCar(toIdx, card);
        this._gtrAnimPush({ type: 'gtr_deal', carId: card.id, toIdx, fromIdx: playerIdx, boardIdx: q.board.length });
        this.logEvent('gtr', { act: 'ghost_give', who: this.players[playerIdx].name, wi: playerIdx,
                               card: card.name, to: q.name, ti: toIdx });
        this._resumeAfterSpecial();
        return true;
    },

    // Pojistka před broadcastem (vzor _vosGhostSettle): vagon, který přesto skončil
    // v ruce, se vyloží před majitele, a vlak se doplní. Je to záchranná síť pro cestu,
    // na kterou se zapomnělo – zátěž (test/gtr.load.test.js) hlídá, že nikdy nezabere.
    _gtrNormalize() {
        if (!this.gtrTrain) return;
        this.players.forEach(p => {
            if (!(p.hand || []).some(c => c && c.railcar)) return;
            const cars = p.hand.filter(c => c && c.railcar);
            p.hand = p.hand.filter(c => !(c && c.railcar));
            cars.forEach(c => this._gtrTake(p, c));
            this.logEvent('error', { scope: '_gtrNormalize', msg: `vagon v ruce hráče ${p.name}` });
        });
        this._gtrRefill();
    },

    // ── Sgt. Blaze (V6d) ────────────────────────────────────────────────────────
    // „Pokud zahraješ kartu nebo použiješ efekt, jež cílí na více hráčů, můžeš jednoho
    // hráče z jejich působnosti vyjmout." Volba jde se zahráním (`exempt` v play_card /
    // play_special / activate_green_card → gtrBlazePick) a na konečné ve fázi GTR_BLAZE.
    // Drží ji `_gtrBlazeIdx`, dokud si ji nevezme PRVNÍ hromadný efekt (`_blazeTake` –
    // jediný vstup, ptá se ho každý; strukturální test v test/gtr.chars.test.js je
    // vyjmenuje). Platí jen v tahu Blaze (efekty, které hraje / spouští on).
    gtrBlazePick(idx) {
        this._gtrBlazeIdx = gtrBlazePickOk(this, this.currentPlayerIndex, idx) ? idx : null;
    },

    // Vezmi volbu Sgt. Blaze pro hromadný efekt, který právě začíná: sedadlo, které se
    // vyjme, nebo null. Volba se tím spotřebuje. `good` = efekt je prospěšný (Salon,
    // Hokynářství i od Lelanda) – vyjmout z něj někoho je nepřátelské, ze škodlivého
    // přátelské. Událost nese sedadla, ledger chování ji čte (server/ledger.js).
    _blazeTake(good = false) {
        const b = this._gtrBlazeIdx;
        this._gtrBlazeIdx = null;
        if (b == null || !gtrBlazePickOk(this, this.currentPlayerIndex, b)) return null;
        this.logEvent('special', { who: this.players[this.currentPlayerIndex].name, card: 'Sgt. Blaze',
                                   wi: this.currentPlayerIndex, ti: b, good: !!good,
                                   target: this.players[b].name, msg: 'vyjímá z hromadného efektu' });
        return b;
    },

    // Akce gtr_blaze { exempt } (fáze GTR_BLAZE na konečné ve tahu Blaze): koho efekt
    // lokomotivy mine (null = nikoho). Platí pro oba průchody Plnou parou vpřed.
    gtrBlaze(playerIdx, exempt) {
        const e = this.pendingGtrEotl;
        if (!e || this.phase !== 'GTR_BLAZE' || e.playerIdx !== playerIdx) return false;
        e.exempt = Number.isInteger(exempt) && gtrBlazePickOk(this, playerIdx, exempt) ? exempt : null;
        this.phase = 'PLAY';
        this._gtrResumeEotl();
        return true;
    },

    // ── Jídelní vůz (§4, trvalé vagony) ─────────────────────────────────────────
    // „Na začátku svého tahu sejmi: ♥ = získáváš 1 život." Sejmutí jde po Dynamitu,
    // Vězení, Chřestýši a Bombě (všechny končí ve startDrawPhase) a proběhne i tehdy,
    // když Vězení tah vezme (`then: 'skip'` – tah posune až výsledek). Jednou za tah.
    // Vrací true, když sejmutí založil (volající pak nepokračuje).
    _gtrDiningGate(playerIdx, then) {
        const p = this.players[playerIdx];
        if (!p || !this.gtrTrain || p._gtrDiningTurn === this.turnId) return false;
        if (!gtrCarOn(this, playerIdx, 'GTR_DINING')) return false;
        // Duch (Údolí stínů) ani stín život získat nemůže – není proč snímat.
        if (isVosGhost(p) || p._shadow) return false;
        p._gtrDiningTurn = this.turnId;
        this.pendingCheckDraw = { active: true, playerIdx, reason: 'GTR_DINING', gtrThen: then,
                                  dynamiteIdx: null, jailIdx: null };
        this.phase = 'CHECK_DRAW';
        return true;
    },

    // Výsledek sejmutí Jídelního vozu (volá _applyCheckResult s platnou barvou).
    _gtrDiningResult(check, hearts) {
        const p = this.players[check.playerIdx];
        if (hearts && p && canHeal(p)) this._heal(p, 1);
        if (check.gtrThen === 'skip') { this.nextTurn(); return; }
        this.startDrawPhase();
    },

    // ── Konečná (§2.9) ──────────────────────────────────────────────────────────
    // Krokovač (R14): příjezd → Manuelita → Shade O'Connor → šance vzít vagon → Sgt. Blaze
    // → efekt lokomotivy × times → restart → návrat.
    // `ctx.ret` = kam se po konečné vrátit: 'BEGIN_TURN' (krokovač startu tahu – šerifův
    // posun) nebo 'PLAY' (karta / braní ve fázi 2). `ctx.times` = kolikrát proběhne efekt
    // lokomotivy (Plnou parou vpřed: 0 nebo 2). Vrací true, když se čeká na hráče.
    _gtrStartEotl(ctx = {}) {
        this._gtrRounds = (this._gtrRounds || 0) + 1;
        const times = Number.isInteger(ctx.times) ? ctx.times : 1;
        this.logEvent('gtr', { act: 'eotl', loco: this.gtrTrain.loco, round: this._gtrRounds,
                               cause: ctx.cause || null, ...(times !== 1 ? { times } : {}) });
        this.pendingGtrEotl = {
            step: 'arrive', times, done: 0, ret: ctx.ret || 'PLAY',
            playerIdx: this.currentPlayerIndex, cause: ctx.cause || null,
            // Posun zdarma uvnitř braní: vagon už si vzal, šance proběhla (§2.9 d) – leda že
            // mu limit další dovolí (Benny Brawler).
            chance: ctx.cause !== 'free' || gtrTakeLimitOk(this, this.currentPlayerIndex),
        };
        return this._gtrRunEotl();
    },

    // Jede krokovačem, dokud se nečeká na hráče (true) nebo dokud nedojede (false –
    // `pendingGtrEotl` je pryč a výhra vyhodnocená).
    _gtrRunEotl() {
        const e = this.pendingGtrEotl;
        while (e && this.pendingGtrEotl === e) {
            if (e.step === 'arrive') {
                e.step = 'chance';
                if (this._gtrArrive()) return true;
            } else if (e.step === 'chance') {
                e.step = 'blaze';
                if (e.chance && gtrEotlChanceOk(this, e.playerIdx)) {
                    this.phase = 'GTR_EOTL_TAKE';
                    return true;
                }
            } else if (e.step === 'blaze') {
                // Sgt. Blaze: „funguje i na efekt lokomotivy, pokud vlak dorazí na konečnou
                // ve vašem tahu" – rozhoduje až o konečném seznamu (R14).
                e.step = 'effect';
                const cur = this.players[e.playerIdx];
                if (e.times > 0 && e.playerIdx === this.currentPlayerIndex && isInPlay(cur) &&
                    hasAbility(cur, 'Sgt. Blaze')) {
                    this.phase = 'GTR_BLAZE';
                    return true;
                }
            } else if (e.step === 'effect') {
                if (e.done >= e.times) { e.step = 'restart'; continue; }
                e.done++;
                this._gtrBlazeIdx = e.exempt ?? null;
                // R5: „všichni zabiti naráz → Bandité" – výhra počká na konec efektu.
                this._gtrDeferWin = true;
                if (this._gtrLocoEffect()) return true;
            } else if (e.step === 'restart') {
                this._gtrRestart();
                e.step = 'end';
            } else {
                this.pendingGtrEotl = null;
                if (this._gtrDeferWin) {
                    this._gtrDeferWin = false;
                    this.checkWinCondition();
                }
                return false;
            }
        }
        return false;
    },

    // Kroky konečné b a c (V6): Manuelita – „Pokaždé, když vlak dorazí na konečnou, dober
    // si 2 karty", ještě před efektem lokomotivy (podklad §10). Kdykoli, i mimo svůj tah
    // a i dvakrát v jednom tahu. Pak Shade O'Connor („odhoďte a doberte si 1 kartu, než
    // dojde k vyhodnocení efektu lokomotivy"). Líže se jednotně (fronta UHYB_DRAW → klik
    // na balíček) a krokovač pokračuje po frontě (`GTR_EOTL`). Vrací true, když se čeká.
    _gtrArrive() {
        const n = this.players.length;
        let any = false;
        for (let k = 0; k < n; k++) {
            const i = (this.currentPlayerIndex + k) % n;
            const q = this.players[i];
            if (!q || !isInPlay(q) || !hasAbility(q, 'Manuelita')) continue;
            for (let d = 0; d < 2; d++) this.specialActionQueue.push({ type: 'UHYB_DRAW', playerIdx: i, label: 'Manuelita' });
            this.logEvent('special', { who: q.name, card: 'Manuelita', msg: 'vlak dorazil na konečnou – líže si 2 karty' });
            any = true;
        }
        if (this._gtrShadeQueue()) any = true;
        if (!any) return false;
        this.phase = 'PLAY';
        this._continueAfterQueue('GTR_EOTL');
        if (this._processSpecialQueue()) return true;
        this._cancelAfterQueue('GTR_EOTL');
        return false;
    },

    // Evan Babbit (akce gtr_evan { cardId, toIdx }, V6c): odhodí z ruky kartu barvy karty
    // BANG! a výstřel se rozjede znovu na hráče ve vzdálenosti 1 – od TÉHOŽ střelce
    // (odměna, El Gringo, Slab: 2× Vedle!) a se stejným kontextem výstřelu. Nový cíl se
    // brání normálně (Barel, i on může být Evan); Soukromý vagon ho nechrání (pravidla
    // – hlídá se jen v playBang).
    gtrEvan(playerIdx, cardId, toIdx) {
        if (!gtrEvanOk(this, playerIdx, cardId, toIdx)) return false;
        const p = this.players[playerIdx];
        const pr = this.pendingResponse;
        const hi = p.hand.findIndex(c => c && c.id === cardId);
        const card = p.hand.splice(hi, 1)[0];
        this.deck.discard(card);
        this._gtrAnimPush({ type: 'hand_to_discard', fromPlayerIdx: playerIdx, cardId: card.id });
        this.logEvent('special', { who: p.name, card: 'Evan Babbit', target: this.players[toIdx].name,
                                   msg: `odklání ${pr.sourceCardName || 'BANG!'} (odhazuje ${card.name})` });
        this.logEvent('shot_end', { who: p.name, wi: playerIdx, outcome: 'unik', note: 'Evan Babbit' });
        this.pendingResponse = null;
        this.checkSuzyLafayette(p);
        // Apache Kid (i Kalumet): barvu má pořád PŮVODNÍ karta – kárový BANG! ho mine.
        if (this._apacheImmune(toIdx, this._effSuit(pr.vos.gtrBang), pr.originatorIdx)) {
            this.logEvent('shot_end', { who: this.players[toIdx].name, wi: toIdx, outcome: 'zruseno', note: 'Apache Kid' });
            this._adShotEnd();
            this.phase = 'PLAY';
            this._processSpecialQueue();
            return true;
        }
        this._beginBangResolution(pr.originatorIdx, toIdx, pr.bangEffect, pr.sourceCardName, pr.ricochet, null, pr.vos);
        return true;
    },

    // Zippy Roy (akce gtr_zippy): „Jednou za svůj tah můžeš posunout vlak o 1 stanici."
    // Jen posun – vagon tím nezíská. Dojede-li vlak na konečnou, vyhodnotí se hned
    // (i se šancí vzít vagon) a vrátí se do fáze 2.
    gtrZippy(playerIdx) {
        if (!gtrZippyOk(this, playerIdx)) return false;
        const p = this.players[playerIdx];
        p._gtrZippyTurn = this.turnId;
        this.logEvent('special', { who: p.name, card: 'Zippy Roy', msg: 'posouvá vlak' });
        if (this._gtrAdvance(1, { cause: 'zippy', by: playerIdx, ret: 'PLAY' })) return true;
        this._processSpecialQueue();
        return true;
    },

    // Efekt lokomotivy (jeden průchod). Vrací true, když se čeká na hráče.
    _gtrLocoEffect() {
        const loco = this.gtrTrain.loco;
        const cur = this.currentPlayerIndex;
        this.logEvent('gtr', { act: 'loco', loco, who: this.players[cur]?.name });
        if (loco === 'IRONHORSE') {
            // „Na konečné se každý hráč stává cílem efektu BANG!" – od hráče na tahu po
            // směru, i on sám. Útok bez útočníka (jako Fistful of Cards): žádná odměna,
            // El Gringo nekrade, valoun nikomu, Slab ani Belle Star se nechytnou.
            // Sgt. Blaze ve svém tahu smí jednoho vyjmout (fáze GTR_BLAZE).
            const n = this.players.length;
            const ex = this._blazeTake();
            this._gtrIronhorse = { queue: Array.from({ length: n }, (_, k) => (cur + k) % n).filter(i => i !== ex) };
            return this._gtrIronhorseNext();
        }
        // Leland: „Na konečné vyhodnoťte efekt Hokynářství." Vybírá se od hráče na tahu;
        // po posledním výběru se vrací sem (`_storeDone`). Prázdné hromádky = nic.
        this.openStore();
        if (this.phase !== 'STORE') return false;
        this._storeOnDone = 'GTR_EOTL';
        return true;
    },

    // Další cíl Ironhorse. Přeskočí, kdo mezitím vypadl, a Ducha (Údolí stínů – „nemůže
    // získat ani ztratit žádné životy", R15). Vrací true, když se rozběhl výstřel.
    _gtrIronhorseNext() {
        const a = this._gtrIronhorse;
        while (a && a.queue.length) {
            const t = a.queue.shift();
            const tp = this.players[t];
            if (!isInPlay(tp) || isVosGhost(tp)) continue;
            this._beginBangResolution(null, t, false, 'Ironhorse');
            return true;
        }
        this._gtrIronhorse = null;
        return false;
    },

    // Jeden výstřel Ironhorse doběhl (uhnul / schytal / zachránil ho Barel nebo Pivo).
    // Volá se z `_afterFistfulHit` – ze všech míst, kde se obyčejný BANG! uzavírá. Vrací
    // true, když si pokračování vzala na starost tahle cesta.
    _gtrAfterHit() {
        // Vlaková loupež: výstřel za jednu kartu doběhl → cíl rozhoduje o další.
        if (this._gtrRobbery && this._gtrRobbery.shooting) {
            this._gtrRobbery.shooting = false;
            this._gtrRobberyQueueThen();
            return true;
        }
        if (!this._gtrIronhorse || !this.pendingGtrEotl) return false;
        this._gtrEotlQueueThen();
        return true;
    },

    // Fronta odložených akcí (Bart Cassidy za ztracený život, Suzy s prázdnou rukou)
    // doběhne dřív, než konečná pokračuje – pokračování drží `_continueAfterQueue`.
    // Frontu pročisti DŘÍV, než se podle její délky rozhoduješ (CLAUDE.md).
    _gtrEotlQueueThen() {
        this.phase = 'PLAY';
        this._pruneSuzyQueue();
        if (this.specialActionQueue.length > 0) {
            this._continueAfterQueue('GTR_EOTL');
            this._processSpecialQueue();
            return;
        }
        this._gtrResumeEotl();
    },

    // Pokračování konečné (AFTER_QUEUE 'GTR_EOTL', šance vzatá / vzdaná, Hokynářství
    // dobrané, výstřel Ironhorse doběhl).
    _gtrResumeEotl() {
        const e = this.pendingGtrEotl;
        if (!e) return;
        if (this.winner) { this.pendingGtrEotl = null; this._gtrIronhorse = null; return; }
        if (this._gtrIronhorse && this._gtrIronhorseNext()) return;
        if (this._gtrRunEotl()) return;
        this._gtrEotlReturn(e.ret);
    },

    // Konečná doběhla uvnitř akce, která na ni čekala → návrat podle `ret`.
    _gtrEotlReturn(ret) {
        if (this.winner) return;
        this.phase = 'PLAY';
        this._pruneSuzyQueue();
        // Hráč na tahu padl na Ironhorse: konečná doběhla celá (ostatní cíle, restart)
        // a teprve teď se posune tah – po frontě (odměny, Vulture Sam), vzor _fistfulHits.
        if (!isInPlay(this.players[this.currentPlayerIndex])) {
            if (!this.players.some(p => isInPlay(p))) return;
            if (this.specialActionQueue.length) {
                this._continueAfterQueue('NEXT_TURN');
                this._processSpecialQueue();
            } else this.nextTurn();
            return;
        }
        if (ret === 'BEGIN_TURN') {
            if (this.specialActionQueue.length) {
                this._continueAfterQueue('BEGIN_TURN');
                this._processSpecialQueue();
            } else this._resumeBeginTurn();
            return;
        }
        this._processSpecialQueue();
    },

    // Šance na konečné vzdaná (akce gtr_eotl_pass).
    gtrEotlPass(playerIdx) {
        if (!gtrEotlTakePhase(this, playerIdx)) return false;
        this.logEvent('gtr', { act: 'eotl_pass', who: this.players[playerIdx]?.name });
        this.phase = 'PLAY';
        this._gtrResumeEotl();
        return true;
    },

    // ── Karty, které hýbou vlakem (V2) ──────────────────────────────────────────
    // Příští stanice: „Lízni si 1 kartu. Posuň vlak o 1 stanici vpřed." Líže se jednotně
    // (fáze DRAW, klik na balíček) a vlak se posune až po líznutí (`gtrNextStop`
    // čte _finishDraw) – karta se líže před případnou konečnou.
    _gtrPlayNextStop() {
        if (!this.gtrTrain) return false;
        this._setDrawPhase({ active: true, playerIdx: this.currentPlayerIndex, cardsNeeded: 1, cardsDrawn: 0,
                             options: ['deck'], isStartOfTurn: false, gtrNextStop: true });
        this.phase = 'DRAW';
        return true;
    },

    // Plnou parou vpřed: „Posuň vlak na konečnou. Rozhodni se, zda efekt lokomotivy vůbec
    // neproběhne nebo naopak proběhne dvakrát." Volba jde se zahráním (R16). Karta se
    // odhodí PŘED konečnou (ta může chtít obranu z ruky), proto ji efekt odhazuje sám
    // a vrací false (vzor _vosPlayRound).
    _gtrPlayFullSteam(cardIndex, choice) {
        const t = this.gtrTrain;
        if (!t) return false;
        const idx = this.currentPlayerIndex;
        const p = this.players[idx];
        const card = p.hand.splice(cardIndex, 1)[0];
        this.deck.discard(card);
        this._trackCard(idx, card.type);
        this._markBrownPlayed(idx, card);
        this._gtrFullSteamGo(idx, choice);
        return false;
    },

    // Efekt bez karty (i kopie Pytlem peněz).
    _gtrFullSteamGo(idx, choice) {
        const times = gtrFullSteamTimes(choice);
        this.logEvent('gtr', { act: 'full_steam', who: this.players[idx].name, wi: idx, times });
        this._gtrAdvance(Math.max(1, this.gtrStationCount - this.gtrTrain.pos), { cause: 'full_steam', times, ret: 'PLAY' });
    },

    // Vodojem: libovolný vagon zdarma (`opts.gtrCar`, u Plošinového vozu / Vagonu duchů
    // `opts.placeOn`). Neplatná volba kartu odmítne (zůstane v ruce).
    _gtrPlayWater(opts = {}) {
        return this.takeRailcar(this.currentPlayerIndex, { mode: 'water', carIdx: opts.gtrCar, placeOn: opts.placeOn });
    },

    // ── Hrací karty (V5) ────────────────────────────────────────────────────────
    // Revolver s nožem: „Počítá se do limitu 1 karty BANG! za tah. Sejmi: J, Q, K nebo
    // A = vezmi si Revolver s nožem zpět do ruky." Míří se jako BANG! (play_bang, dostřel
    // zbraně) a brání se proti němu jako proti BANG!, kartou BANG! ale není (R13):
    // Soukromý vagon, Slab the Killer (2× Vedle!) ani Kazatel se ho netýkají – proto jde
    // do resolution jako bang-efekt (`isEffect`), jen limit čerpá. Sejmutí proběhne až
    // po vyhodnocení výstřelu (`_gtrKnife` → `_gtrShotEnd` na konci obrany).
    _gtrPlayKnife(attackerIdx, targetIdx, cardIdx) {
        if (this.phase !== 'PLAY' || attackerIdx !== this.currentPlayerIndex) return;
        const a = this.players[attackerIdx];
        const card = a && a.hand[cardIdx];
        if (!card || card.effect !== 'GTR_KNIFE_REVOLVER') return;
        if (!gtrKnifeTargetOk(this, attackerIdx, targetIdx)) return;
        if (this._suitBlocked(attackerIdx, card)) return;                       // High Noon – Želízka
        if (this._lawLocked(attackerIdx, card, { asBang: true })) return;       // Fistful – Právo západu
        if (!bangLimitFree(this, a)) return;
        a.bangsPlayedThisTurn++;
        a.stats.bangsFired++;
        this._trackCard(attackerIdx, card.type);
        this._markBrownPlayed(attackerIdx, card);
        const target = this.players[targetIdx];
        this.logEvent('bang', { who: a.name, wi: attackerIdx, target: target.name, ti: targetIdx, card: card.name });
        this.deck.discard(a.hand.splice(cardIdx, 1)[0]);
        this.checkSuzyLafayette(a);
        this._gtrKnifeShot(attackerIdx, targetIdx, card);
    },

    // Výstřel Revolverem bez placení (i kopie Pytlem peněz – vrací se pak Pytel).
    _gtrKnifeShot(attackerIdx, targetIdx, card) {
        const target = this.players[targetIdx];
        this.currentAttacker = attackerIdx;
        this._gtrKnife = { ownerIdx: attackerIdx, cardId: card.id };
        // Ms. Abigail (hnědá J–A) – Revolver je 5♦, ale ptá se jednotně.
        const vos = this._adAbbyVos({ gtrCardId: card.id }, card);
        if (this._apacheImmune(targetIdx, this._effSuit(card), attackerIdx)) {
            this.logEvent('shot_end', { who: target.name, wi: targetIdx, outcome: 'zruseno', note: 'Apache Kid' });
            this._adShotEnd();
            this.phase = 'PLAY';
            this._processSpecialQueue();
            return;
        }
        this._beginBangResolution(attackerIdx, targetIdx, true, card.name, null, null, vos);
        this._processSpecialQueue();
    },

    // Konec obrany (z _adShotEnd – trychtýř všech konců výstřelu, i u každého cíle
    // Kulometu). K zemi! (`_gtrEvaded`) bere kartu, proti které obránce uhnul, hned –
    // synchronně, ne frontou: položka fronty, která nic nerozeběhne, by rozbila
    // pokračování po frontě (CLAUDE.md). Revolver s nožem ale nejdřív sejme (pravidla:
    // K zemi! ho bere jen tehdy, když se majiteli nevrátí) – sejmutí jde do fronty PŘED
    // ostatní (unshift), takže Suzy Lafayette, která Revolverem zahrála poslední kartu,
    // se posuzuje až po něm. Obránce s K zemi! si sejmutí nese (`evadedIdx`).
    _gtrShotEnd() {
        const k = this._gtrKnife;
        const ev = this._gtrEvaded;
        this._gtrKnife = null;
        this._gtrEvaded = null;
        const evSeat = ev && (!k || ev.cardId === k.cardId) ? ev.playerIdx : null;
        if (k) {
            const a = { type: 'GTR_KNIFE', playerIdx: k.ownerIdx, cardId: k.cardId,
                        ...(evSeat != null ? { evadedIdx: evSeat } : {}) };
            if (this._gtrCheckValid(a)) { this.specialActionQueue.unshift(a); return; }
            // Majitel mezitím odešel ze hry: Revolver se vrátit nemůže → K zemi! ho bere.
            if (evSeat != null) this._gtrEvadedTake(evSeat, k.cardId);
            return;
        }
        if (ev) this._gtrEvadedTake(ev.playerIdx, ev.cardId);
    },

    // K zemi!: výstřel si nese kartu, kterou ho někdo zahrál (`vos.gtrCardId`). Bez vlaku nic.
    _gtrCardVos(vos, card) {
        return this.gtrTrain && card && card.id != null ? { ...(vos || {}), gtrCardId: card.id } : vos;
    },

    // Obrana Kaktusem / K zemi! (handleResponse, karta už je v odhozu). Kaktus sejme
    // frontou, až obrana doběhne („nejdřív doběhne efekt"). K zemi! si poznamená kartu,
    // proti které hráč uhnul – jen když ji někdo doopravdy zahrál: BANG! a bang-efekty
    // z ruky (`vos.gtrCardId`) a Kulomet (`_massAttackCardId` – vezme ho první, kdo
    // K zemi! zahraje). Ironhorse, Fistful of Cards ani výstřel Henryho Blocka kartu nemají.
    _gtrDefenseCard(playerIdx, card) {
        if (!card) return;
        if (card.type === CardType.GTR_CACTUS) {
            const a = { type: 'GTR_CACTUS', playerIdx };
            if (this._gtrCheckValid(a)) this.specialActionQueue.push(a);
            return;
        }
        if (card.type !== CardType.GTR_EVADED) return;
        const pr = this.pendingResponse;
        if (!pr) return;
        const id = pr.sourceCard === CardType.GATLING ? this._massAttackCardId : (pr.vos && pr.vos.gtrCardId);
        if (id == null) return;
        this._gtrEvaded = { playerIdx, cardId: id };
    },

    // Má sejmutí z fronty smysl? (Kaktus: hráč ve hře a smí se léčit; Revolver s nožem:
    // majitel ve hře a karta pořád v odhozu.) Ptá se _pruneSuzyQueue – po pročištění
    // fronta drží jen to, co _processSpecialQueue opravdu rozeběhne.
    _gtrCheckValid(a) {
        const p = this.players[a.playerIdx];
        if (!p || !isInPlay(p)) return false;
        if (a.type === 'GTR_CACTUS') return canHeal(p) && !isVosGhost(p);
        return this.deck.discardPile.some(c => c && c.id === a.cardId);
    },

    // Z fronty: sejmutí Kaktusu / Revolveru s nožem (vzor TEREN_CHECK – CHECK_DRAW →
    // CHECKING → _applyCheckResult, takže se veze Lucky Duke, John Pain i cinematika).
    _gtrCheckStart(action) {
        this.pendingCheckDraw = { active: true, playerIdx: action.playerIdx, dynamiteIdx: null, jailIdx: null,
                                  reason: action.type,
                                  ...(action.cardId != null ? { gtrCard: { id: action.cardId, evadedIdx: action.evadedIdx ?? null } } : {}) };
        this.phase = 'CHECK_DRAW';
    },

    // Výsledek sejmutí (volá _applyCheckResult): Kaktus ♥♦ = +1 život, Revolver s nožem
    // J–A = zpátky do ruky (jinak si ho vezme obránce s K zemi!). Pak se fronta dobírá.
    _gtrCheckResult(check) {
        const p = this.players[check.playerIdx];
        if (check.reason === 'GTR_CACTUS') {
            if (p && gtrCactusHeals(this, check.card) && canHeal(p)) this._heal(p, 1);
        } else if (check.reason === 'GTR_KNIFE' && check.gtrCard) {
            const g = check.gtrCard;
            if (p && isInPlay(p) && gtrKnifeBack(check.card)) {
                const card = this.deck.takeFromDiscard(g.id);
                if (card) {
                    p.hand.push(card);
                    this._gtrAnimPush({ type: 'discard_to_hand', toPlayerIdx: check.playerIdx, cardId: card.id });
                    this.logEvent('special', { who: p.name, card: card.name, msg: 'vrací se do ruky' });
                }
            } else if (g.evadedIdx != null) {
                this._gtrEvadedTake(g.evadedIdx, g.id);
            }
        }
        // Fáze CHECKING se jako „přerušená" pamatovat nesmí (vzor Julie Cutter).
        this.phase = this.interruptedPhase || 'PLAY';
        this._resumeAfterSpecial();
    },

    // K zemi!: karta, proti které hráč uhnul, z odhozu do ruky (když tam ještě je –
    // Kulomet už mohl vzít někdo jiný).
    _gtrEvadedTake(playerIdx, cardId) {
        const p = this.players[playerIdx];
        if (!p || !isInPlay(p)) return;
        const card = this.deck.takeFromDiscard(cardId) || this.deck.takeRailcar(cardId);
        if (!card) return;
        // Zavazadlový vůz leží po výstřelu pod balíčkem vagonů: vagon do ruky nesmí, takže
        // se rovnou vyloží před obránce.
        const where = this._gtrTake(p, card);
        if (where === 'hand') this._gtrAnimPush({ type: 'discard_to_hand', toPlayerIdx: playerIdx, cardId: card.id });
        else if (where === 'board') this._gtrAnimPush({ type: 'gtr_deal', carId: card.id, toIdx: playerIdx, boardIdx: p.board.length });
        this.logEvent('special', { who: p.name, card: 'K zemi!', msg: `bere si ${card.name}`, taken: card.name });
    },

    // Výhybka (akce gtr_switch). Ověří se celá výměna dřív, než karta opustí ruku
    // (Želízka, Právo západu, Soudce jako u ostatních hnědých karet). Je to hnědá karta
    // na jediný cíl: okno úniku (Útěk, Mick Defender) a Ms. Abigail. Bere-li kartu
    // Henrymu Blockovi, Henry nejdřív vystřelí (`_henrySuspend`, kind GTR_SWITCH).
    gtrPlaySwitch(idx, cardIdx, mineId, ti, theirsId) {
        if (this.phase !== 'PLAY' || idx !== this.currentPlayerIndex) return false;
        const p = this.players[idx];
        const card = p && p.hand[cardIdx];
        // (I Pytel peněz, který Výhybku kopíruje.)
        const bagged = !!card && card.type === CardType.GTR_MONEY_BAG && gtrBagSpec(this)?.effect === 'GTR_SWITCH';
        if (!card || (card.type !== CardType.GTR_SWITCH && !bagged)) return false;
        if (this._suitBlocked(idx, card) || this._lawLocked(idx, card) || this._judgeBlocks(card)) return false;
        if (!gtrSwitchOk(this, idx, mineId, ti, theirsId)) return false;
        p.hand.splice(cardIdx, 1);
        this.deck.discard(card);
        this._trackCard(idx, card.type);
        this._markBrownPlayed(idx, card);
        this.logEvent('special', { who: p.name, card: card.name, target: this.players[ti].name,
                                   ...(bagged ? { msg: 'kopíruje Výhybka' } : {}) });
        this.checkSuzyLafayette(p);
        if (this._apacheImmune(ti, this._effSuit(card), idx)) { this._processSpecialQueue(); return true; }
        this._gtrSwitch = { byIdx: idx, targetIdx: ti, mineId, theirsId };
        if (this._vosEvadeGate(idx, ti, card.name, { kind: 'GTR_SWITCH' }, card)) return true;
        this._gtrSwitchGo();
        return true;
    },

    // Henry Block, pak výměna. Vrací true, když se čeká na Henryho výstřel.
    _gtrSwitchGo() {
        const s = this._gtrSwitch;
        if (!s) { this.phase = 'PLAY'; this._processSpecialQueue(); return false; }
        if (this._henrySuspend(s.targetIdx, s.byIdx, { kind: 'GTR_SWITCH', sw: s })) return true;
        this._gtrSwitchDo();
        return false;
    },

    // Provede výměnu (po úniku i Henryho výstřelu se znovu ověří – stoly se mezitím
    // mohly změnit; neplatná výměna propadá). Odškodnění: cíli kartu VZAL jiný hráč.
    _gtrSwitchDo(sw) {
        const s = sw || this._gtrSwitch;
        this._gtrSwitch = null;
        this.phase = 'PLAY';
        if (!s || this.winner) { this._processSpecialQueue(); return; }
        const { byIdx: idx, targetIdx: ti, mineId, theirsId } = s;
        if (!gtrSwitchOk(this, idx, mineId, ti, theirsId)) {
            this.logEvent('special', { who: this.players[idx]?.name, card: 'Výhybka', msg: 'výměna propadla' });
            this._processSpecialQueue();
            return;
        }
        const me = this.players[idx], t = this.players[ti];
        const mine = this._gtrSwitchTake(me, mineId);
        const theirs = this._gtrSwitchTake(t, theirsId);
        const slotMe = this._gtrSwitchPut(idx, theirs);
        const slotT = this._gtrSwitchPut(ti, mine);
        this._gtrAnimPush({ type: 'gtr_deal', carId: theirs.id, fromIdx: ti, toIdx: idx, boardIdx: slotMe });
        this._gtrAnimPush({ type: 'gtr_deal', carId: mine.id, fromIdx: idx, toIdx: ti, boardIdx: slotT });
        this.logEvent('gtr', { act: 'switch', who: me.name, wi: idx, to: t.name, ti, card: mine.name, got: theirs.name });
        this._gtrRefund(ti, idx, theirs);
        // Vagon duchů / Duch odešel od hráče s nulou životů → vyřazení (Údolí stínů).
        if (this._vosGhostSettle()) return;
        this._processSpecialQueue();
    },

    // Vyndá kartu ze slotu zbraně nebo ze stolu.
    _gtrSwitchTake(p, id) {
        if (p.weapon && p.weapon.id === id) {
            const c = p.weapon;
            p.weapon = { id: -1, name: "Colt .45", type: CardType.WEAPON, props: { range: 1 } };
            return c;
        }
        const bi = p.board.findIndex(c => c && c.id === id);
        return bi === -1 ? null : p.board.splice(bi, 1)[0];
    },

    // Vloží kartu: zbraň do slotu (stará do odhozu), ostatní na stůl (vagon přes
    // `_gtrPlaceCar` – Vagon duchů vrací do hry). Vrací vizuální slot (0 = zbraň).
    _gtrSwitchPut(i, c) {
        const p = this.players[i];
        if (c.type === CardType.WEAPON) {
            if (p.weapon && p.weapon.id !== -1) this.deck.discard(p.weapon);
            p.weapon = c;
            return 0;
        }
        if (c.railcar) this._gtrPlaceCar(i, c);
        else p.board.push(c);
        return p.board.length;
    },

    // Mapa (brána ve startDrawPhase, po sejmutí a Jídelním voze, před schopnostmi): líznou
    // se vrchní 2 karty (Deck.draw – míchání uprostřed řeší sám) a čekají v
    // `pendingGtrMap`, dokud se majitel nerozhodne. Pod Opuštěným dolem se kouká na
    // dobírací balíček (R19). Jednou za tah (`_gtrMapTurn`).
    _gtrMapGate() {
        const idx = this.currentPlayerIndex;
        const p = this.players[idx];
        if (!p || p._gtrMapTurn === this.turnId || !gtrMapOn(this, idx)) return false;
        p._gtrMapTurn = this.turnId;
        const cards = [];
        for (let k = 0; k < 2; k++) { const c = this.deck.draw(); if (c) cards.push(c); }
        if (!cards.length) return false;
        this.pendingGtrMap = { playerIdx: idx, cards };
        this.phase = 'GTR_MAP';
        return true;
    },

    // Akce gtr_map: jednu z karet odhodí (nebo nic), zbytek se vrátí navrch v původním
    // pořadí a lízání pokračuje (startDrawPhase – brána podruhé neprojde).
    gtrMapChoose(playerIdx, discardId) {
        if (!gtrMapOk(this, playerIdx, discardId)) return false;
        const m = this.pendingGtrMap;
        this.pendingGtrMap = null;
        const keep = m.cards.filter(c => c.id !== discardId);
        const gone = m.cards.find(c => c.id === discardId);
        for (let k = keep.length - 1; k >= 0; k--) this.deck.returnToTop(keep[k]);
        if (gone) this.deck.discard(gone);
        this.logEvent('gtr', { act: 'map', who: this.players[playerIdx].name, wi: playerIdx,
                               card: gone ? gone.name : null });
        this.phase = 'DRAW';
        this.startDrawPhase();
        return true;
    },

    // Odškodnění: hráči `victimIdx` vzal / donutil odhodit kartu `card` jiný hráč →
    // líznutí 1 frontou odložených akcí (až doběhne efekt, „nejdřív doběhne efekt").
    // Volá se z míst, kde kartu bere nebo odhazuje HRÁČ SVÝM ROZHODNUTÍM (výběr karty –
    // Panika, Cat Balou, Rvačka, Ragtime, Osobní a Zavazadlový vůz, Vagon s uhlím; Pat
    // Brennan, Jesse Jones; vynucený odhoz vybavení; El Gringo, Cirkusácký vagon, Brokovnice,
    // Youl Grinner, Flint Westwood – karta mluví o jakémkoli „vezme / donutí odhodit").
    // Ne Vlaková loupež (pravidla) ani Divoká banda – tam si cíl vybírá mezi kartou a životem.
    _gtrRefund(victimIdx, byIdx, card) {
        if (!this.gtrTrain || victimIdx === byIdx || byIdx == null) return false;
        if (!card || card.effect === 'GTR_REFUND') return false;
        if (!gtrRefundOn(this, victimIdx)) return false;
        const p = this.players[victimIdx];
        this.specialActionQueue.push({ type: 'UHYB_DRAW', playerIdx: victimIdx, label: 'Odškodnění' });
        this.logEvent('special', { who: p.name, card: 'Odškodnění', msg: 'za ztracenou kartu si lízne' });
        return true;
    },

    // Nejhledanější: „Každý hráč sejme: ♠ = ztrácí 1 život." Od hráče na tahu po směru,
    // každý ve hře (Duch, duch Města duchů ani stín život ztratit nemůžou – přeskočí se).
    // Ztrátu života nikdo nezpůsobil (R7, jako Dynamit): klikaný zásah bez útočníka,
    // takže bez odměny, pokuty šerifovi i valounu. Výhra se vyhodnotí až po posledním
    // (R5 – `_gtrDeferWin`). Karta se odhodí hned (efekt jede přes víc fází), proto
    // vrací false (vzor _vosPlayRound). Sgt. Blaze (V6) smí jednoho vyjmout.
    _gtrPlayWanted(cardIndex) {
        const idx = this.currentPlayerIndex;
        const p = this.players[idx];
        const card = p.hand.splice(cardIndex, 1)[0];
        this.deck.discard(card);
        this._trackCard(idx, card.type);
        this._markBrownPlayed(idx, card);
        this.logEvent('special', { who: p.name, card: card.name, msg: 'každý hráč sejme – ♠ = ztrácí 1 život' });
        this.checkSuzyLafayette(p);
        this._gtrWantedStart(idx);
        return false;
    },

    // Efekt Nejhledanějšího bez karty (i opakování Lee Van Kliffem a kopie Pytlem peněz).
    _gtrWantedStart(idx) {
        const n = this.players.length;
        const ex = this._blazeTake();   // Sgt. Blaze: jednoho vyjme
        this._gtrWanted = { byIdx: idx, queue: Array.from({ length: n }, (_, k) => (idx + k) % n).filter(i => i !== ex) };
        this._gtrDeferWin = true;
        this._gtrWantedNext();
    },

    // Další hráč, který sejme (nebo konec efektu). Vrací true, když se čeká na sejmutí.
    _gtrWantedNext() {
        const w = this._gtrWanted;
        while (w && w.queue.length) {
            const i = w.queue.shift();
            const q = this.players[i];
            if (!isInPlay(q) || isVosGhost(q) || q._ghost || q._shadow) continue;
            this.pendingCheckDraw = { active: true, playerIdx: i, dynamiteIdx: null, jailIdx: null, reason: 'GTR_WANTED' };
            this.phase = 'CHECK_DRAW';
            return true;
        }
        this._gtrWanted = null;
        this._gtrDeferWin = false;
        this.checkWinCondition();
        if (this.winner) return false;
        this.phase = 'PLAY';
        this._pruneSuzyQueue();
        // Padl hráč na tahu: efekt doběhl celý, teprve teď se posune tah (po frontě –
        // odměny, Vulture Sam), vzor _gtrEotlReturn.
        if (!isInPlay(this.players[this.currentPlayerIndex])) {
            if (!this.players.some(q => isInPlay(q))) return false;
            if (this.specialActionQueue.length) {
                this._continueAfterQueue('NEXT_TURN');
                this._processSpecialQueue();
            } else this.nextTurn();
            return false;
        }
        this._processSpecialQueue();
        return false;
    },

    // Výsledek sejmutí Nejhledanějšího: ♠ = klikaný zásah (Obětavý skok, Bart Cassidy,
    // smrt – takeDynamiteHit, pokračování `GTR_WANTED`), jinak další hráč.
    _gtrWantedResult(check, spades) {
        if (spades && this._gtrWanted) {
            this.pendingDynamiteDamage = { playerIdx: check.playerIdx, hitsLeft: 1, source: 'GTR_WANTED', resume: 'GTR_WANTED' };
            this.phase = 'DYNAMITE_DAMAGE';
            return;
        }
        this.phase = 'PLAY';
        this._gtrWantedNext();
    },

    // Pokračování po zásahu / frontě (AFTER_QUEUE 'GTR_WANTED').
    _gtrWantedResume() {
        if (this.winner) { this._gtrWanted = null; return; }
        this.phase = 'PLAY';
        this._gtrWantedNext();
    },

    // Vlaková loupež (play_special). Ověří se všechno dřív, než karta opustí ruku: cíl,
    // limit karet BANG! (počítá se do něj, R13), Želízka a Právo západu (playSpecialCard).
    // Apache Kid je imunní vůči kárové kartě (4♦). Cíl se jí smí vyhnout (Útěk, Mick
    // Defender – hnědá karta na jediný cíl) a Ms. Abigail ji smí ignorovat (J♣).
    _gtrPlayRobbery(attIdx, tarIdx, cardIdx) {
        if (this.phase !== 'PLAY' || attIdx !== this.currentPlayerIndex) return;
        const a = this.players[attIdx];
        const card = a && a.hand[cardIdx];
        if (!card || !gtrRobberyTargetOk(this, attIdx, tarIdx) || !bangLimitFree(this, a)) return;
        a.hand.splice(cardIdx, 1);
        this.deck.discard(card);
        a.bangsPlayedThisTurn++;
        this._trackCard(attIdx, card.type);
        this._markBrownPlayed(attIdx, card);
        const t = this.players[tarIdx];
        this.logEvent('special', { who: a.name, card: card.name, target: t.name });
        this.checkSuzyLafayette(a);
        this._gtrRobberyStart(attIdx, tarIdx, card);
    },

    // Efekt Vlakové loupeže (i opakování / kopie: `src` = { suit, name, value } původní
    // karty, `id` jen u skutečně zahrané). Apache Kid, okno úniku, pak rozhodování cíle.
    _gtrRobberyStart(attIdx, tarIdx, src) {
        if (!gtrRobberyTargetOk(this, attIdx, tarIdx)) { this.phase = 'PLAY'; this._processSpecialQueue(); return; }
        if (this._apacheImmune(tarIdx, this._effSuit(src), attIdx)) { this.phase = 'PLAY'; this._processSpecialQueue(); return; }
        this._gtrRobbery = { byIdx: attIdx, targetIdx: tarIdx, cardId: src.id != null ? src.id : null, done: [], shooting: false };
        if (this._vosEvadeGate(attIdx, tarIdx, src.name || 'Vlaková loupež', { kind: 'GTR_ROBBERY' }, src)) return;
        this._gtrRobberyNext();
    },

    // Pytel peněz (play_card bez cíle / play_special s cílem): zkopíruje efekt vrchní
    // hnědé karty odhozu (gtrBagSpec). Deskriptor se čte PŘED odhozem Pytle (jinak by
    // navrchu ležel on sám). Kopie výstřelu / Vlakové loupeže čerpá limit karet BANG!.
    // Apache Kid a Ms. Abigail se řídí Pytlem (Q♣) – to je zahraná karta.
    // `opts` = volba kopírované karty: Vodojem (gtrCar, placeOn), Plnou parou vpřed (fullSteam).
    // Kopie Výhybky jde vlastní akcí (gtrPlaySwitch).
    _gtrPlayBag(cardIdx, targetIdx, opts = {}) {
        const idx = this.currentPlayerIndex;
        const p = this.players[idx];
        const card = p && p.hand[cardIdx];
        if (this.phase !== 'PLAY' || !card || card.type !== CardType.GTR_MONEY_BAG) return false;
        if (!gtrBagOk(this, p, idx)) return false;
        const spec = gtrBagSpec(this);
        if (spec.aim && !gtrBagTargetOk(this, p, idx, targetIdx)) return false;
        if (spec.effect === 'GTR_SWITCH') return false;
        if (spec.effect === 'GTR_WATER') {
            if (!Number.isInteger(opts.gtrCar) || !gtrWaterOk(this, idx, opts.gtrCar)) return false;
            const car = this.gtrTrain.cars[opts.gtrCar];
            const on = car.placeAny && Number.isInteger(opts.placeOn) ? opts.placeOn : idx;
            if (!gtrPlaceTargets(this, idx, car).includes(on)) return false;
        }
        p.hand.splice(cardIdx, 1);
        this.deck.discard(card);
        this._trackCard(idx, card.type);
        this._markBrownPlayed(idx, card);
        if (gtrBagCountsBang(spec)) p.bangsPlayedThisTurn++;
        if (spec.effect === 'BANG' || spec.effect === 'BANG_EFFECT') p.stats.bangsFired++;
        this.logEvent('special', { who: p.name, card: card.name, msg: 'kopíruje ' + spec.name,
                                   target: spec.aim && targetIdx != null ? this.players[targetIdx]?.name : null });
        // Suzy: jako u Lee Van Kliffa – fáze lízání / hokynářství si karty rozdají samy.
        if (!['STORE', 'STAGECOACH', 'WELLS_FARGO', 'AD_CARAVAN'].includes(spec.effect)) this.checkSuzyLafayette(p);
        if (spec.effect === 'GTR_WATER') { this._gtrPlayWater(opts); return false; }
        this.currentAttacker = idx;
        this._repeatBrownEffect(idx, { ...spec, suit: card.suit, value: card.value, name: card.name,
                                       gtrCardId: card.id, fullSteam: opts.fullSteam },
                                spec.aim ? targetIdx : null);
        return false;
    },

    // Další rozhodnutí cíle – nebo konec loupeže (cíl odešel ze hry / nemá o čem
    // rozhodovat). Vrací true, když se čeká na cíl.
    _gtrRobberyNext() {
        const r = this._gtrRobbery;
        if (!r) { this.phase = 'PLAY'; this._processSpecialQueue(); return false; }
        const t = this.players[r.targetIdx];
        const by = this.players[r.byIdx];
        if (t && isInPlay(t) && by && isInPlay(by) && gtrRobberyCards(t, r.done).length) {
            this.pendingGtrRobbery = { playerIdx: r.targetIdx, byIdx: r.byIdx, done: r.done.slice() };
            this.phase = 'GTR_ROBBERY';
            return true;
        }
        this._gtrRobbery = null;
        this.pendingGtrRobbery = null;
        this.phase = 'PLAY';
        this._processSpecialQueue();
        return false;
    },

    // Akce gtr_robbery { cardId, bang }: cíl kartu odhodí (vagon pod balíček vagonů),
    // nebo ji nechá a stane se cílem efektu BANG! – ten jde normálně (Vedle!, Barel,
    // Pivo), střelcem je hráč, který loupež zahrál (odměna, El Gringo, valoun). Kartou
    // BANG! to není: Slab the Killer chce jedno Vedle!. Odškodnění se nespouští (pravidla).
    gtrRobberyChoose(playerIdx, cardId, bang) {
        if (!gtrRobberyOk(this, playerIdx, cardId)) return false;
        const r = this._gtrRobbery;
        if (!r) return false;
        r.done.push(cardId);
        this.pendingGtrRobbery = null;
        const t = this.players[playerIdx];
        const card = gtrRobberyCards(t).find(c => c.id === cardId);
        this.logEvent('gtr', { act: 'robbery', who: t.name, wi: playerIdx, card: card.name, bang: !!bang,
                               by: this.players[r.byIdx]?.name });
        if (!bang) {
            this._gtrPay(playerIdx, null, [cardId]);
            this.phase = 'PLAY';
            this._gtrRobberyQueueThen();
            return true;
        }
        r.shooting = true;
        this.currentAttacker = r.byIdx;
        this.phase = 'PLAY';
        this._beginBangResolution(r.byIdx, playerIdx, true, 'Vlaková loupež', null, null, { gtrCardId: r.cardId });
        this._processSpecialQueue();
        return true;
    },

    // Fronta (Bart Cassidy, Suzy) doběhne dřív než další rozhodnutí. Pročistit PŘED
    // rozhodováním podle délky (CLAUDE.md).
    _gtrRobberyQueueThen() {
        this.phase = 'PLAY';
        this._pruneSuzyQueue();
        if (this.specialActionQueue.length > 0) {
            this._continueAfterQueue('GTR_ROBBERY');
            this._processSpecialQueue();
            return;
        }
        this._gtrRobberyNext();
    },

    // Pokračování po frontě (AFTER_QUEUE 'GTR_ROBBERY').
    _gtrRobberyResume() {
        if (this.winner) { this._gtrRobbery = null; return; }
        this._gtrRobberyNext();
    },

    // Brána v nextTurn (konec tahu, i přeskočeného Vězením a ukončeného Expresním vozem,
    // R20): Pokladna a Jimmy Texas – „Na konci svého tahu si dober 1 kartu." Líže se jednotně (fronta
    // UHYB_DRAW → klik na balíček) a tah se posune, až fronta doběhne. Jednou za tah.
    _gtrEndDraws() {
        if (!this.gtrTrain) return false;
        const idx = this.currentPlayerIndex;
        const p = this.players[idx];
        if (!p || !isInPlay(p) || p._gtrEndDrawTurn === this.turnId || this.winner) return false;
        const src = gtrEndDrawSources(this, idx);   // Pokladna, Jimmy Texas
        if (!src.length) return false;
        p._gtrEndDrawTurn = this.turnId;
        src.forEach(label => {
            this.specialActionQueue.push({ type: 'UHYB_DRAW', playerIdx: idx, label });
            this.logEvent('special', { who: p.name, card: label, msg: 'na konci tahu si líže kartu' });
        });
        this._continueAfterQueue('NEXT_TURN');
        if (this._processSpecialQueue()) return true;
        // Nic se nerozeběhlo (nemělo by nastat) → tah se posune hned.
        this._cancelAfterQueue('NEXT_TURN');
        return false;
    },

    // ── Použití vagonů „odhoď" (V3, §2.10) ──────────────────────────────────────
    // Jde stejnou cestou jako zelené karty (activateGreenCard → sem): vagon se odhodí
    // (pod balíček vagonů – Deck.discard to udělá sám a vlak se hned doplní) a spustí
    // efekt. Ověřuje gtrUseOk (tentýž dotaz má klient i bot). Vrací true, když se použil.
    gtrUseCar(playerIdx, cardId, target = null) {
        const p = this.players[playerIdx];
        if (!p) return false;
        const bi = p.board.findIndex(c => c && c.id === cardId);
        if (bi === -1) return false;
        const car = p.board[bi];
        const eff = car.effect;
        const needT = eff === 'GTR_BAGGAGE' || eff === 'GTR_SLEEPER' || eff === 'GTR_PASSENGER' ||
            (eff === 'GTR_COAL' && gtrCoalTargets(this, car.id).length > 0);
        const t = needT ? target : null;
        if (needT && !(t && Number.isInteger(t.targetIdx))) return false;
        if (!gtrUseOk(this, playerIdx, car, t)) return false;
        // Fistful – Právo západu: dokud drží vynucenou kartu, nesmí nic jiného – a to, co
        // vagon přinese do ruky, by mohlo povinnost zrušit.
        if (this._lawForced(playerIdx) || this._lawLocked(playerIdx, null, { draws: gtrUseDraws(car) })) return false;
        const mode = eff === 'GTR_BAGGAGE' ? (t.gtr || 'bang') : null;
        // Cíl na VLASTNÍM stole: odhozením vagonu se posunou indexy → cíl podle ID.
        const selfPickId = (t && t.targetIdx === playerIdx && t.area === 'board')
            ? (p.board[t.boardIdx] || {}).id : null;

        // 1. Spací vůz platí jinou modrou kartou (zbraň / stůl).
        if (eff === 'GTR_SLEEPER') {
            p._gtrSleeperTurn = this.turnId;
            this._gtrDiscardOwn(playerIdx, t.gtrPay);
        }
        // 2. Vagon „odhoď" pod balíček vagonů (Deck.discard ho přesměruje, vlak se doplní).
        // Spací vůz je trvalý – odhazuje se jiná karta.
        if (eff !== 'GTR_SLEEPER') {
            p.board.splice(p.board.indexOf(car), 1);
            this.deck.discard(car);
        }
        this.logEvent('gtr', { act: 'use', who: p.name, wi: playerIdx, card: car.name,
                               ...(mode ? { mode } : {}),
                               ...(t && t.targetIdx != null ? { target: this.players[t.targetIdx]?.name, ti: t.targetIdx } : {}) });
        const pickBoard = selfPickId != null ? p.board.findIndex(c => c.id === selfPickId)
                                                : (t ? t.boardIdx : null);

        // 3. Efekt.
        if ((eff === 'GTR_BAGGAGE' && mode === 'bang') || eff === 'GTR_SLEEPER') {
            // „Toto se považuje za použití karty BANG!" (Zavazadlový) / „…jako BANG!
            // navíc" (Spací). Do limitu se nepočítá; Slab the Killer chce 2× Vedle!.
            // Kartou BANG! to ale není (Soukromý vagon se ptá jen playBang, R13).
            p.stats.bangsFired++;
            this.currentAttacker = playerIdx;
            this.checkSuzyLafayette(p);   // Spací vůz smí zaplatit poslední kartou z ruky
            this._beginBangResolution(playerIdx, t.targetIdx, false, car.name, null, null,
                                      eff === 'GTR_BAGGAGE' ? this._gtrCardVos(null, car) : null);
            this._processSpecialQueue();
            return true;
        }
        if (eff === 'GTR_BAGGAGE' || eff === 'GTR_PASSENGER') {
            // Zavazadlový vůz jako Panika (vzdálenost 1) / Cat Balou: je to použití té
            // karty, takže se jí cíl smí vyhnout (Útěk, Mick). Osobní vůz je vagon –
            // okno úniku se neotevře (R10) a vzdálenost se nepočítá.
            const steal = eff === 'GTR_PASSENGER' || mode === 'panic';
            this.checkSuzyLafayette(p);
            this._enterTargetSelection({
                attackerIdx: playerIdx, targetIdx: t.targetIdx,
                sourceCardType: steal ? CardType.PANIC : CardType.CAT_BALOU,
                ...(mode === 'panic' ? {} : { ignoreDistance: true }),
            }, { ...(eff === 'GTR_BAGGAGE' ? { evade: car.name } : {}),
                 pick: { area: t.area, boardIdx: pickBoard } });
            return true;
        }
        if (eff === 'GTR_COAL') {
            // „Dober si 1 kartu a odhoď 1 kartu vagonu vyloženou před libovolným hráčem."
            // Líznutí jednotně frontou (UHYB_DRAW), odhoz výběrem karty (jen vagon).
            this.specialActionQueue.push({ type: 'UHYB_DRAW', playerIdx });
            if (t) {
                this._enterTargetSelection({
                    attackerIdx: playerIdx, targetIdx: t.targetIdx, sourceCardType: CardType.CAT_BALOU,
                    ignoreDistance: true, gtrRailOnly: true,
                }, { pick: { area: 'board', boardIdx: pickBoard } });
                return true;
            }
            this.phase = 'PLAY';
            this._processSpecialQueue();
            return true;
        }
        if (eff === 'GTR_CATTLE') return this._gtrCattleStart(playerIdx);
        if (eff === 'GTR_CIRCUS') return this._gtrCircusStart(playerIdx);
        if (eff === 'GTR_EXPRESS') return this._gtrExpressStart(playerIdx);
        if (eff === 'GTR_LOUNGE') return this._gtrLoungeStart(playerIdx);
        if (eff === 'GTR_MAIL') return this._gtrMailStart(playerIdx);
        this.phase = 'PLAY';
        this._processSpecialQueue();
        return true;
    },

    // Odhodí vlastní kartu ve hře podle ID (zbraň nebo stůl) – platba Spacího / Služebního
    // vozu. Vrací kartu, nebo null.
    _gtrDiscardOwn(playerIdx, cardId) {
        const p = this.players[playerIdx];
        let card = null;
        if (p.weapon && p.weapon.id === cardId && cardId !== -1) {
            card = p.weapon;
            p.weapon = { id: -1, name: "Colt .45", type: CardType.WEAPON, props: { range: 1 } };
            this._gtrAnimPush({ type: 'board_to_discard', fromPlayerIdx: playerIdx, cardId: card.id, boardIdx: 0 });
        } else {
            const bi = p.board.findIndex(c => c && c.id === cardId);
            const hi = bi === -1 ? p.hand.findIndex(c => c && c.id === cardId) : -1;
            if (hi !== -1) {   // modrá z ruky
                card = p.hand.splice(hi, 1)[0];
                this._gtrAnimPush({ type: 'hand_to_discard', fromPlayerIdx: playerIdx, cardId: card.id });
                this.deck.discard(card);
                return card;
            }
            if (bi === -1) return null;
            card = p.board.splice(bi, 1)[0];
            this._gtrAnimPush({ type: 'board_to_discard', fromPlayerIdx: playerIdx, cardId: card.id, boardIdx: 1 + bi });
        }
        this.deck.discard(card);
        return card;
    },

    // Obrana vagonem doběhla (handleResponse): Spací vůz je jednou za tah, log.
    _gtrReacted(playerIdx, card, via) {
        const p = this.players[playerIdx];
        const viaCar = via != null ? (p.board.find(c => c && c.id === via) || null) : card;
        if (viaCar && viaCar.effect === 'GTR_SLEEPER') p._gtrSleeperTurn = this.turnId;
        this.logEvent('gtr', { act: 'react', who: p.name, wi: playerIdx, card: card.name,
                               ...(viaCar && viaCar !== card ? { via: viaCar.name } : {}) });
    },

    // ── Dobytčák ──────────────────────────────────────────────────────────────
    _gtrCattleStart(playerIdx) {
        const ids = this.deck.discardTopN(3).map(c => c.id);
        if (!ids.length) { this.phase = 'PLAY'; this._processSpecialQueue(); return true; }
        this.pendingGtrCattle = { playerIdx, cards: ids };
        this.phase = 'GTR_CATTLE';
        return true;
    },

    // Akce gtr_cattle { cardId }: vybraná karta z odhozu do ruky.
    gtrCattlePick(playerIdx, cardId) {
        if (!gtrCattlePhase(this, playerIdx)) return false;
        const pc = this.pendingGtrCattle;
        if (!pc.cards.includes(cardId)) return false;
        const card = this.deck.takeFromDiscard(cardId);
        if (!card) return false;
        const p = this.players[playerIdx];
        p.hand.push(card);
        this.pendingGtrCattle = null;
        this.logEvent('gtr', { act: 'cattle', who: p.name, wi: playerIdx, card: card.name });
        this._gtrAnimPush({ type: 'discard_to_hand', toPlayerIdx: playerIdx, cardId: card.id });
        this.phase = 'PLAY';
        this._processSpecialQueue();
        return true;
    },

    // ── Cirkusácký vagon ────────────────────────────────────────────────────────
    // „Všichni ostatní hráči musí odhodit 1 kartu, kterou mají před sebou ve hře." Po
    // směru od souseda vlevo, každý si kartu vybírá SÁM (výběr jako u Daltonů: attacker
    // = target). Kdo kartu ve hře nemá, přeskočí se. Henry Block se nespouští (odhazuje
    // majitel sám), Odškodnění ano („donutí tě odhodit").
    _gtrCircusStart(playerIdx) {
        const n = this.players.length;
        const ex = this._blazeTake();   // Sgt. Blaze: jednoho vyjme
        const queue = [];
        for (let k = 1; k < n; k++) if ((playerIdx + k) % n !== ex) queue.push((playerIdx + k) % n);
        this._gtrCircus = { byIdx: playerIdx, queue };
        this._gtrCircusNext();
        return true;
    },

    _gtrCircusNext() {
        const c = this._gtrCircus;
        while (c && c.queue.length) {
            const i = c.queue.shift();
            const v = this.players[i];
            if (!isInPlay(v)) continue;
            const hasInPlay = (v.weapon && v.weapon.id !== -1) || (v.board || []).length > 0;
            if (!hasInPlay) continue;
            this.pendingSelection = { attackerIdx: i, targetIdx: i, sourceCardType: CardType.CAT_BALOU,
                                      ignoreDistance: true, isGtrCircus: true };
            this.phase = 'SELECTING_TARGET_CARD';
            return true;
        }
        this._gtrCircus = null;
        this.pendingSelection = null;
        this.phase = 'PLAY';
        this._processSpecialQueue();
        return false;
    },

    // ── Expresní vůz ────────────────────────────────────────────────────────────
    // „Tvůj tah okamžitě končí. Odhoď všechny karty z ruky a poté odehraj další svůj
    // tah." Konec tahu jde obvyklou cestou (tryEndTurn → nextTurn: Zuzana, Vendeta…)
    // a tah navíc dá brána `_gtrExpressCheck` v nextTurn (vzor Vendety: bez posunu vlaku
    // a odkrytí události, R3).
    _gtrExpressStart(playerIdx) {
        const p = this.players[playerIdx];
        const hand = p.hand.splice(0);
        hand.forEach(c => this._gtrAnimPush({ type: 'hand_to_discard', fromPlayerIdx: playerIdx, cardId: c.id }));
        this.deck.discard(...hand);
        p.stats.cardsDiscarded += hand.length;
        this._gtrExpressIdx = playerIdx;
        this.logEvent('gtr', { act: 'express', who: p.name, wi: playerIdx, discarded: hand.length });
        this.phase = 'PLAY';
        // Suzy Lafayette: „jakmile nemá v ruce karty, lízne si" – platí i tady, takže další
        // tah začíná s jednou kartou. Tah se ukončí, až si lízne.
        this.checkSuzyLafayette(p);
        this._pruneSuzyQueue();
        if (this.specialActionQueue.length) {
            this._continueAfterQueue('GTR_EXPRESS');
            this._processSpecialQueue();
        } else this._gtrExpressEnd();
        return true;
    },

    // Konec tahu Expresním vozem (AFTER_QUEUE 'GTR_EXPRESS').
    _gtrExpressEnd() {
        this.phase = 'PLAY';
        this.tryEndTurn();
    },

    // Brána v nextTurn (za Vendetou, Zlatou horečkou a Donem Bellem): tah navíc.
    _gtrExpressCheck() {
        const i = this._gtrExpressIdx;
        if (i == null) return false;
        this._gtrExpressIdx = null;
        if (this.winner || i !== this.currentPlayerIndex || !isInPlay(this.players[i])) return false;
        this._gtrExpressDone = true;
        this._vendettaExtraTurn('Expresní vůz');
        return true;
    },

    // ── Salonní vůz ─────────────────────────────────────────────────────────────
    // „Dober si 2 karty vagonů (z balíčku, ne z vlaku). Jednu vylož před sebe a druhou
    // před jiného hráče." Do limitu braní se nepočítá. Dokud hráč nerozhodne, leží
    // vagony v `pendingGtrLounge.cars` (veřejné – stejně jdou lícem na stůl).
    _gtrLoungeStart(playerIdx) {
        const cars = [];
        for (let k = 0; k < 2; k++) { const c = this.deck.drawRailcar(); if (c) cars.push(c); }
        if (!cars.length) { this.phase = 'PLAY'; this._processSpecialQueue(); return true; }
        this.pendingGtrLounge = { playerIdx, cars };
        this.phase = 'GTR_LOUNGE';
        // Jediný vagon, který si hráč smí nechat → bez otázky.
        const me = this.players[playerIdx];
        if (cars.length === 1 && !(cars[0].notSheriff && me.role === 'Sheriff')) {
            this.gtrLoungePick(playerIdx, cars[0].id, null);
        }
        return true;
    },

    // Akce gtr_lounge { keepId, toIdx }.
    gtrLoungePick(playerIdx, keepId, toIdx) {
        if (!gtrLoungeOk(this, playerIdx, keepId, toIdx)) return false;
        const cars = this.pendingGtrLounge.cars;
        this.pendingGtrLounge = null;
        const p = this.players[playerIdx];
        const place = (car, i) => {
            const q = this.players[i];
            this._gtrPlaceCar(i, car);
            this._gtrAnimPush({ type: 'gtr_deal', carId: car.id, toIdx: i, boardIdx: q.board.length });
        };
        const keep = cars.find(c => c.id === keepId) || null;
        if (keep) place(keep, playerIdx);
        cars.filter(c => c !== keep).forEach(c => place(c, toIdx));
        this.logEvent('gtr', { act: 'lounge', who: p.name, wi: playerIdx, keep: keep ? keep.name : null,
                               ...(cars.length > (keep ? 1 : 0) ? { to: this.players[toIdx]?.name, ti: toIdx,
                                   gave: cars.filter(c => c !== keep).map(c => c.name) } : {}) });
        this.phase = 'PLAY';
        this._processSpecialQueue();
        return true;
    },

    // ── Poštovní vůz ────────────────────────────────────────────────────────────
    // „Dober si 3 karty a 1 z nich dej hráči podle své volby." Líže se jednotně (fáze
    // DRAW, `gtrMail` – ID karet v ruce před lízáním), pak fáze GTR_MAIL.
    _gtrMailStart(playerIdx) {
        const p = this.players[playerIdx];
        this._setDrawPhase({ active: true, playerIdx, cardsNeeded: 3, cardsDrawn: 0, options: ['deck'],
                             isStartOfTurn: false, gtrMail: { before: p.hand.map(c => c.id) } });
        this.phase = 'DRAW';
        return true;
    },

    // Z _finishDraw: líznuté karty → výběr, komu kterou dát. Vrací true, když se čeká.
    _gtrMailAfterDraw(playerIdx, mail) {
        const p = this.players[playerIdx];
        if (!p || !isInPlay(p)) return false;
        const before = new Set((mail && mail.before) || []);
        const drawn = p.hand.filter(c => c && !before.has(c.id)).map(c => c.id);
        if (!drawn.length || !this.players.some((q, i) => i !== playerIdx && isInPlay(q))) return false;
        this.pendingGtrMail = { playerIdx, cards: drawn };
        this.phase = 'GTR_MAIL';
        return true;
    },

    // Akce gtr_mail { cardId, toIdx }.
    gtrMailGive(playerIdx, cardId, toIdx) {
        if (!gtrMailOk(this, playerIdx, cardId, toIdx)) return false;
        const p = this.players[playerIdx];
        const hi = p.hand.findIndex(c => c && c.id === cardId);
        const card = p.hand.splice(hi, 1)[0];
        this.players[toIdx].hand.push(card);
        this.pendingGtrMail = null;
        this.logEvent('gtr', { act: 'mail', who: p.name, wi: playerIdx, to: this.players[toIdx].name, ti: toIdx });
        this._gtrAnimPush({ type: 'gtr_mail', fromIdx: playerIdx, toIdx, cardId: card.id, fromSlot: hi });
        this.checkSuzyLafayette(p);
        this.phase = 'PLAY';
        this._finishDrawTail(false, null);
        return true;
    },

    // Projeté stanice jdou pod balíček stanic a vagony z vlaku pod balíček vagonů, nová řada
    // i nový vlak se rozdají z vrchu. Zamíchá se, až když balíček dojde (rozhodl uživatel,
    // hlášení 121 – pravidla míchají pokaždé všechno). Lokomotiva se otočí na druhou stranu.
    _gtrRestart() {
        const t = this.gtrTrain;
        if (!t) return;
        this.gtrStations.forEach(s => { s._gtrFaceUp = true; this.gtrStationPile.push(s); });
        const stShuffle = this._gtrDealStations();
        // Hák balíčku vagonů by jinak vagony, které tam teprve dáváme, hned bral zpátky.
        this._gtrNoRefill = true;
        t.cars.forEach(c => this.deck.railcarToBottom(c));
        t.cars = [];
        delete this._gtrNoRefill;
        t.pos = 0;
        t.loco = gtrOtherSide(t.loco);
        const carShuffle = this._gtrRefill();
        this._gtrAnimPush({ type: 'gtr_restart', loco: t.loco, n: this.gtrStationCount, stShuffle, carShuffle,
                            stations: this.gtrStations.map(st => st.key), cars: t.cars.map(c => c.id) });
        this.logEvent('gtr', {
            act: 'restart', loco: t.loco,
            stations: this.gtrStations.map(s => s.name),
            cars: t.cars.map(c => c.name),
        });
    },
};

if (typeof module !== 'undefined' && module.exports) module.exports = TrainRobberyMixin;
else Object.assign(GameState.prototype, TrainRobberyMixin);
})();
