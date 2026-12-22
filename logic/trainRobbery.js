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
// S RESTARTEM (efekt lokomotivy přijde ve V2, braní vagonů ve V1).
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
    _gtrAdvance(steps = 1, ctx = {}) {
        const t = this.gtrTrain;
        if (!t || steps <= 0) return false;
        const from = t.pos;
        t.pos = Math.min(t.pos + steps, this.gtrStationCount);
        this.logEvent('gtr', { act: 'advance', from, to: t.pos, cause: ctx.cause || null });
        if (t.pos >= this.gtrStationCount) return this._gtrStartEotl(ctx);
        return false;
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
