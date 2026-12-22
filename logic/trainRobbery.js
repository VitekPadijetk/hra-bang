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
        const on = options.expansions && options.expansions.vlakova_loupez;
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

    // Nová řada stanic z balíčku stanic (zbytek zůstává lícem dolů).
    _gtrDealStations() {
        this.gtrStations = this.gtrStationPile.splice(0, this.gtrStationCount);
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
    _gtrRefill() {
        const t = this.gtrTrain;
        if (!t || !this.deck) return;
        while (t.cars.length < GTR_TRAIN_CARS) {
            const car = this.deck.drawRailcar();
            if (!car) break;
            t.cars.push(car);
        }
    },

    // ── Posun vlaku: jediná cesta (§2.7) ────────────────────────────────────────
    // Všechno, co hýbe vlakem (šerif na začátku tahu, ve V1 posun zdarma, ve V2 Příští
    // stanice a Plnou parou vpřed, ve V6 Zippy Roy), jde přes tuhle metodu.
    // `ctx = { cause }`. Vrací true, když se čeká na rozhodnutí hráče (konečná ve V2+);
    // ve V0 konečná proběhne celá synchronně, takže vrací vždy false.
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
        return false;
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
        return this._gtrAdvance(1, { cause: 'sheriff' });
    },

    // ── Braní vagonu (§2.8) ─────────────────────────────────────────────────────
    // Akce gtr_take { carIdx, pay, advance, placeOn } je JEDNA a atomická: posun zdarma
    // a vzetí jdou v jedné zprávě, takže nevznikne stav „posunul a nezaplatil" (kdo
    // posune, MUSÍ vzít) a jiný posouvající efekt se mezi ně nevloží. Všechno se ověří
    // PŘED první změnou (gtrTakeOk / gtrPayOk / gtrPlaceTargets – tytéž dotazy má klient
    // i bot). Vrací true, když vagon vzal.
    takeRailcar(playerIdx, opts = {}) {
        const carIdx = opts.carIdx;
        const advance = !!opts.advance;
        if (!gtrTakeOk(this, playerIdx, carIdx, advance)) return false;
        const t = this.gtrTrain;
        const p = this.players[playerIdx];
        const car = t.cars[carIdx];
        const stIdx = gtrTakeStation(this, carIdx, advance);
        const st = this.gtrStations[stIdx];
        const pay = Array.isArray(opts.pay) ? opts.pay : [];
        if (!gtrPayOk(this, playerIdx, st.cost, pay)) return false;
        const placeOn = car.placeAny && Number.isInteger(opts.placeOn) ? opts.placeOn : playerIdx;
        if (!gtrPlaceTargets(this, playerIdx, car).includes(placeOn)) return false;

        // 1. Posun zdarma (konečnou spustí až vzetí vagonu).
        if (advance) {
            p._gtrFreeAdvTurn = this.turnId;
            this._gtrAdvance(1, { cause: 'free', by: playerIdx, deferEotl: true });
        }
        // 2. Platba. Henry Block ani Odškodnění se nespouští – platí si hráč sám.
        const paid = this._gtrPay(playerIdx, st.cost, pay);
        // 3. Vagon z vlaku, vagony za ním se dosunou a konec vlaku se doplní.
        const ci = t.cars.indexOf(car);
        if (ci !== -1) t.cars.splice(ci, 1);
        const before = new Set(t.cars.map(c => c.id));
        this._gtrRefill();
        const refill = t.cars.filter(c => !before.has(c.id)).map(c => c.id);
        // 4. Vyložení a započtení do limitu.
        const target = this.players[placeOn];
        target.board.push(car);
        const prev = gtrTakesThisTurn(this, p);
        p._gtrTakes = { turn: this.turnId, n: prev + 1 };
        this.logEvent('gtr', { act: 'take', who: p.name, wi: playerIdx, card: car.name,
                               station: st.name, cost: st.cost, paid: paid.names,
                               ...(placeOn !== playerIdx ? { to: target.name, ti: placeOn } : {}),
                               ...(advance ? { advance: true } : {}) });
        this._gtrAnimPush({ type: 'gtr_take', playerIdx, toIdx: placeOn, carId: car.id, carIdx,
                            stationIdx: stIdx, refill, boardIdx: 1 + target.board.length - 1 });
        // 5. Posun zdarma dojel na konečnou → teď (V1: jen restart).
        if (this._gtrEotlDeferred) {
            const d = this._gtrEotlDeferred;
            this._gtrEotlDeferred = null;
            this._gtrStartEotl({ cause: d.cause });
        }
        // Suzy Lafayette zaplatila poslední kartou z ruky → lízne si až teď („nejdřív
        // doběhne efekt"); Bart Cassidy za Tombrock taky z fronty.
        this.checkSuzyLafayette(p);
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
    // karty jdou do ruky. Vagon duchů šerif dostat nesmí – ve V1 jde pod balíček vagonů
    // (předání jinému hráči, fáze GTR_GHOST_GIVE, přijde s Vagonem duchů ve V4).
    // Vrací, kam karta skončila: 'hand' | 'board' | 'deck'.
    _gtrTake(p, card) {
        if (!card || !p) return null;
        if (!card.railcar) { p.hand.push(card); return 'hand'; }
        if (card.notSheriff && p.role === 'Sheriff') { this.deck.discard(card); return 'deck'; }
        p.board.push(card);
        return 'board';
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
    // V0: jen restart. Krokovač konečné (Manuelita, Shade O'Connor, šance vzít vagon,
    // Sgt. Blaze, efekt lokomotivy) přijde ve V2; restart je jeho poslední krok.
    _gtrStartEotl(ctx = {}) {
        this._gtrRounds = (this._gtrRounds || 0) + 1;
        this.logEvent('gtr', { act: 'eotl', loco: this.gtrTrain.loco, round: this._gtrRounds, cause: ctx.cause || null });
        this._gtrRestart();
        return false;
    },

    // „Zamíchejte všechny karty stanic (ve hře i v balíčku) a vytvořte novou řadu stanic.
    // Stejně tak zamíchejte všechny karty vagonů (z vlaku i z balíčku) a sestavte nový
    // vlak. Kartu lokomotivy otočte na druhou stranu."
    _gtrRestart() {
        const t = this.gtrTrain;
        if (!t) return;
        this.gtrStationPile = this.deck.shuffleArray(this.gtrStationPile.concat(this.gtrStations));
        this._gtrDealStations();
        this.deck.reshuffleRailcars(t.cars);
        t.cars = [];
        t.pos = 0;
        t.loco = gtrOtherSide(t.loco);
        this._gtrRefill();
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
