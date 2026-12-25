// logic/highNoon.js — mixin GameState: rozšíření High Noon (balíček událostí).
// Šerif na začátku svého tahu (počínaje DRUHÝM kolem) odkryje horní kartu balíčku
// událostí; její efekt platí celé kolo, dokud ji nepřekryje další. Pravé poledne je
// vespod balíčku, takže přijde poslední a platí až do konce hry.
// Připojuje se na GameState.prototype. Viz „Mixin pattern" v CLAUDE.md.
(function () {

// Karta, kterou šerif dá při přípravě vespod balíčku → líže se jako poslední.
const LAST_EVENT_KEY = 'PRAVE_POLEDNE';

const HighNoonMixin = {
    // ── Příprava balíčku (setupGame / setupDebugGame / setupNextGame) ──────────
    // Bez zapnutého rozšíření zůstane balíček prázdný a `hasEvent` vrací vždy false,
    // takže všechny háky v pravidlech jsou no-op.
    _setupEventDeck(options = {}) {
        this.eventDeck = [];
        this.eventPile = [];
        this.activeEvent = null;
        this._sheriffTurns = 0;
        this._beginTurnStep = 0;
        this._eventEntering = null;
        this.daltonsQueue = null;
        this.pendingHandcuffs = null;
        this.pendingNewIdentity = null;
        // Navazující hra přebírá hráče z předchozí – Kocovina, duch ani Želízka po nich
        // nesmí zůstat (druhou postavu rozdá až _dealSecondIdentities po výběru postav).
        (this.players || []).forEach(p => { p._noAbility = false; p._ghost = false; p._handcuffsSuit = null; });
        const on = options.expansions && options.expansions.high_noon;
        if (!on || !Array.isArray(this.highNoonCardData)) return;
        if (this._singleEventDeckOn(options)) { this._setupSingleEventDeck(options); return; }

        // Karty z přibaleného rozšíření (Nová identita, Želízka) jen na vyžádání.
        const pool = this.highNoonCardData
            .filter(c => !c.extra || this._hnExtraOn(options))
            .map(c => ({ id: c.id, key: c.key, name: c.name, art: c.art, text: c.text || null }));
        const last = pool.filter(c => c.key === LAST_EVENT_KEY);
        const rest = pool.filter(c => c.key !== LAST_EVENT_KEY);
        this.deck.shuffleArray(rest);
        // Líže se přes pop() z konce pole → Pravé poledne musí ležet na indexu 0.
        this.eventDeck = last.concat(rest);
        this.logEvent('system', { msg: `High Noon: balíček událostí (${this.eventDeck.length} karet)` });
    },

    // „Události ve dvou balíčcích" (pokročilé možnosti) vypnuté: High Noon a Fistful se hrají
    // podle pravidel z JEDNOHO balíčku. Chybějící volba = dva balíčky (výchozí).
    _singleEventDeckOn(options) {
        const o = options || {}, e = o.expansions || {};
        return !!e.high_noon && !!e.fistful && o.twoEventDecks === false &&
               Array.isArray(this.highNoonCardData) && Array.isArray(this.fistfulCardData);
    },

    // Společný balíček: všechny karty obou rozšíření se zamíchají, vezme se 12 a vespod
    // přijde jedna ze závěrečných (Pravé poledne / Fistful of Cards, náhodně). Leží
    // v `eventDeck`, karta z Fistfulu si nese `ff: true` (obrázek, `_ffEntering`).
    _setupSingleEventDeck(options) {
        const card = (c, ff) => ({ id: c.id, key: c.key, name: c.name, art: c.art, text: c.text || null, ...(ff ? { ff: true } : {}) });
        const pool = this.highNoonCardData.filter(c => !c.extra || this._hnExtraOn(options)).map(c => card(c, false))
            .concat(this.fistfulCardData.map(c => card(c, true)));
        const LAST = [LAST_EVENT_KEY, 'FISTFUL_OF_CARDS'];
        const last = pool.filter(c => LAST.includes(c.key));
        const rest = pool.filter(c => !LAST.includes(c.key));
        this.deck.shuffleArray(last);
        this.deck.shuffleArray(rest);
        this.eventDeck = last.slice(0, 1).concat(rest.slice(0, 12));
        this.logEvent('system', { msg: `High Noon + Fistful: jeden balíček událostí (${this.eventDeck.length} karet)` });
    },

    // Patří do balíčku i dvě přibalené karty (Nová identita, Želízka)? Obě jsou původem
    // z A Fistful of Cards, takže se zapnutým Fistfulem se do hry přidávají samy –
    // zaškrtávátko v „Pokročilých možnostech" je jen pro hru se samotným High Noonem
    // (klient ho pak vůbec nekreslí, viz view/menu.js).
    _hnExtraOn(options) {
        const o = options || {};
        return !!o.highNoonExtra || !!(o.expansions && o.expansions.fistful);
    },

    // Je právě aktivní tahle událost? Jediný dotaz, kterým se ptají všechna pravidla.
    // Ptá se VŠECH TŘÍ balíčků (High Noon, Fistful of Cards, Divoký západ) – hrají se
    // současně a klíče karet jsou napříč nimi unikátní, takže se volající nemusí starat,
    // ze kterého karta je. Klientské zrcadlo: `eventActive` v core/highNoon.js.
    hasEvent(key) {
        return (!!this.activeEvent && this.activeEvent.key === key) ||
               (!!this.activeFistful && this.activeFistful.key === key) ||
               (!!this.activeWws && this.activeWws.key === key);
    },

    // Požehnání / Prokletí: po celé kolo se VŠECHNY karty počítají jako srdcové / pikové.
    // Mění se jen barva, hodnota zůstává (Dynamit potřebuje ♠ 2–9, takže při Prokletí
    // vybuchne na každé kartě s hodnotou 2–9). Jediný zdroj pravdy pro barvu karty –
    // pravidla se na `card.suit` nikde neptají napřímo. Klientské zrcadlo:
    // core/highNoon.js `effSuit`, vizuální překreslení marek: buildCardTextures v game.js.
    _effSuit(card) {
        if (!card) return null;
        if (this.hasEvent('POZEHNANI')) return Suits.HEARTS;
        if (this.hasEvent('PROKLETI')) return Suits.SPADES;
        return card.suit;
    },

    // ── Start tahu ────────────────────────────────────────────────────────────
    // Volá se z nextTurn() a z obou míst v logic/setup.js, kudy jde PRVNÍ tah hry.
    // Vrací true, když se čeká na rozhodnutí hráče – volající pak NESMÍ pokračovat
    // do handleStartOfTurnChecks(), o to se postará _resumeBeginTurn().
    //
    // Kroky jsou očíslované (`_beginTurnStep`), aby se dalo kdykoli pauznout a vrátit
    // se přesně sem: 0 = návrat Mrtvého muže (Fistful), 1 = návrat vyřazeného hráče
    // pod Hřbitovem (Divoký západ), 2 = odkrytí událostí (obou balíčků), 3 = změna
    // platnosti schopností (Kocovina) + okamžité líznutí Suzy, 4 = posun vlaku (Velká
    // vlaková loupež), 5 = okamžitý efekt karty High Noon, 6 = okamžitý efekt karty
    // Fistful, 7 = tah Ducha (Údolí stínů), 8 = Pravé poledne, 9 = zásahy od Fistful of
    // Cards, 10 = Nová identita, 11 = Pokrevní bratři (Fistful), 12 = výměna postav
    // Greygoryho Decka, 13 = Miláček Valentýn (oba Divoký západ).
    _beginTurn() {
        this._beginTurnStep = 0;
        // Želízka (High Noon) platí přesně jeden tah. Barvu je nutné zahodit hned na
        // začátku – ne až ve fázi lízání: kontroly na Dynamit/Vězení (a s nimi záchrana
        // Pivem) běží dřív a jely by ještě podle barvy z MINULÉHO tahu tohohle hráče.
        const cp = this.getCurrentPlayer();
        if (cp) cp._handcuffsSuit = null;
        // A Fistful of Cards – Právo západu: vynucená karta platí jen pro tah, ve kterém
        // se lízla. Zahodit ji je nutné hned tady (ne až ve fázi lízání) – kontroly na
        // Dynamit/Vězení a s nimi i „Ukončit tah" běží dřív.
        if (cp) cp._lawCardId = null;
        // A Fistful of Cards – Opuštěný důl platí přesně jeden tah a rozhodne se až ve
        // fázi lízání (_startMineTurn). Zahodit ho je nutné tady: fáze 3 předchozího tahu
        // už proběhla a kontroly na Dynamit/Vězení pod důl nespadají.
        this._mineTurn = false;
        // Divoký západ – Lee Van Kliff: paměť poslední hnědé karty patří jednomu tahu.
        // Sedí tady, protože tímhle krokovačem jde i Vendetin tah navíc (Fistful).
        this._lastBrown = null;
        // Divoký západ – Lady Růže z Texasu: vyměnit místo jde jednou za tah. Sedí tady
        // ze stejného důvodu jako `_lastBrown`: tudy jde i Vendetin tah navíc, a ten je
        // taky tah.
        this._roseUsedThisTurn = false;
        // …a kdo se tahu dožil, přestává být „čerstvě přeskočený" – od téhle chvíle se
        // s ním zase smí měnit místo (viz `_roseSkip` a `roseSwapOffer`).
        if (cp) cp._roseSkippedLast = false;
        return this._runBeginTurn();
    },

    // Kdo v tomhle kole otáčí kartu události. Normálně první hráč (šerif; ve hře pro 3
    // pomocník) – jenže ve hře pro 3 může být vyřazený a hra běží dál, takže by se
    // události přestaly odkrývat NAPOŘÁD a poslední karta by platila do konce hry.
    // (V ostatních počtech to nastat nemůže: smrt šerifa hru ukončí.) Kartu pak otáčí
    // první ŽIJÍCÍ hráč za ním v pořadí tahů – duch (Město duchů) se nepočítá, ten
    // v kole jen na svůj tah nakoukne.
    _eventFlipperIdx() {
        const list = this.players || [];
        const n = list.length;
        if (!n) return -1;
        const from = this._firstPlayerIndex();
        if (staysInPlay(list[from])) return from;   // Duch (Údolí stínů) ano – hraje natrvalo
        const step = this._turnStep();
        for (let k = 1; k < n; k++) {
            const i = (from + k * step) % n;
            if (staysInPlay(list[i])) return i;
        }
        return -1;
    },

    _resumeBeginTurn() {
        if (this._runBeginTurn()) return;
        this.handleStartOfTurnChecks();
    },

    _runBeginTurn() {
        // Pořadí vyhodnocení: nejdřív High Noon, pak Fistful of Cards (viz logic/fistful.js).
        // Okamžité efekty obou karet jsou proto DVA kroky – když si ten první vyžádá
        // rozhodnutí hráče (Daltonové), musí se druhý spustit až po jeho dokončení.
        // Mrtvý muž (Fistful) je krok 0 schválně: vyřazený hráč musí být zpátky ve hře
        // dřív, než se odkryje nová událost a než na něj dopadne Pravé poledne nebo
        // Fistful of Cards. Zásahy od Fistful of Cards jsou naopak až za Pravým polednem.
        // Pokrevní bratři jsou schválně POSLEDNÍ krok, tedy pořád ještě PŘED kontrolami
        // na Dynamit/Vězení: „na začátku svého tahu, PŘED lízáním" – a sejmutí na Dynamit
        // i Vězení už k fázi lízání patří. Život tak stihne darovat i ten, koho vzápětí
        // vyhodí do vzduchu dynamit nebo komu vězení tah vezme.
        // Divoký západ – Miláček Valentýn je schválně ÚPLNĚ POSLEDNÍ, ale pořád ještě
        // před kontrolami na Dynamit/Vězení: je to „na začátku svého tahu" a hráč má do
        // sejmutí jít s novou rukou (mohl si vyměnit Pivo, kterým se před dynamitem
        // zachrání). Viz _startValentine (logic/wildWest.js).
        // Divoký západ – Hřbitov je krok 0b, hned ZA Mrtvým mužem: vyřazený hráč musí být
        // zpátky ve hře dřív, než na něj cokoli dopadne, a Mrtvý muž má přednost (vrací
        // se s 2 životy a 2 kartami, což je striktně lepší, a je jednorázový).
        // Divoký západ – Greygory Deck si dvojici postav vyměňuje TĚSNĚ PŘED Valentýnem:
        // je to „na začátku svého tahu", ale schopnosti, které si tím pořídí, mají platit
        // na celý tah – tedy i na výměnu ruky Valentýnem a na kontroly Dynamit/Vězení
        // (Lucky Duke!), které přijdou hned za krokovačem.
        // Velká vlaková loupež – posun vlaku na začátku šerifova tahu je HNED ZA platností
        // schopností (R2 plánu): „na začátku tahu Šerifa" je stejná chvíle jako odkrytí
        // události, Kocovina tak platí i pro postavy, které na posun reagují, a vlak
        // (hodiny kola) jede, i když šerif vzápětí ve Vězení tah ztratí.
        const steps = [this._deadManReturn, this._boneOrchardReturn,
                       this._flipEvent, this._applyAbilitiesOnEnter,
                       this._gtrSheriffAdvance,
                       this._applyEventOnEnter,
                       this._applyFfEventOnEnter, this._vosGhostTurnStep,
                       this._noonDamage, this._fistfulHits,
                       this._newIdentityOffer, this._startBloodBrothers,
                       this._greygoryOffer, this._startValentine];
        while (this._beginTurnStep < steps.length) {
            const step = steps[this._beginTurnStep++];
            if (step.call(this)) return true;
        }
        return false;
    },

    // Odkrytí nové události. Jen na tahu prvního hráče a až od jeho DRUHÉHO tahu
    // („počínaje druhým kolem"). Prvním hráčem je šerif; ve hře pro 3 (Město duchů) šerif
    // není, takže kolo počítá tah pomocníka (_firstPlayerIndex). Animaci odkrytí dohraje
    // server podle `_pendingHighNoonReveal` (vyzvedne ji hák před broadcastem, server/anim.js).
    _flipEvent() {
        const p = this.getCurrentPlayer();
        if (!p || this.currentPlayerIndex !== this._eventFlipperIdx()) return false;
        // Fistful – Vendeta: na tahu navíc se nová událost NEodkrývá (R6). Musí to být
        // ještě před počítadlem kol, jinak by tah navíc jedno kolo „spotřeboval".
        if (this._extraTurn) return false;
        this._sheriffTurns = (this._sheriffTurns || 0) + 1;
        if (this._sheriffTurns < 2) return false;

        if (this.eventDeck && this.eventDeck.length) {
            this.activeEvent = this.eventDeck.pop();
            // Odkryté karty zůstávají ležet na sobě (nová překryje předchozí) – klient z nich
            // kreslí hromádku lícem nahoru. `activeEvent` je vrchní karta hromádky.
            this.eventPile.push(this.activeEvent);
            this._eventEntering = this.activeEvent.key;
            if (this.activeEvent.ff) this._ffEntering = this.activeEvent.key;   // společný balíček
            this._pendingHighNoonReveal = Object.assign({}, this.activeEvent,
                { deck: 'hn', remaining: this.eventDeck.length });
            this.logEvent('event', { card: this.activeEvent.name, left: this.eventDeck.length });
        }
        // Balíček Fistful of Cards se otáčí ve stejný okamžik, hned za High Noonem – i když
        // High Noon už došel (proto se sem nesmí vracet dřív). Viz logic/fistful.js.
        this._flipFistfulEvent();
        return false;
    },

    // Platnost schopností postav se mění v OKAMŽIKU výměny karty události, tedy dřív,
    // než cokoli z nové dvojice karet začne působit. Vlastní krok startu tahu právě
    // proto: až za ním jdou efekty obou karet (Daltonové, Ruská ruleta…).
    //
    // Kocovina: po celé kolo neplatí žádné schopnosti postav. Příznak čte
    // effectiveCharacter (core/distance.js), kterým prochází VŠECHNY kontroly
    // schopností v pravidlech i v klientských zrcadlech. Přepisuje se při každé
    // výměně události – jinak by kocovina zůstala viset i po jejím překrytí.
    //
    // Suzy Lafayette: „jakmile nemá v ruce karty, hned si jednu lízne." Skončila-li
    // právě Kocovina, dostala schopnost zpátky s prázdnou rukou → líže si TEĎ, ne až
    // po efektu odkrytých karet: do Daltonů i do Ruské rulety tak nastupuje s kartou.
    // `_eventEntering` se tu schválně NENULUJE – čte ho ještě _applyEventOnEnter.
    _applyAbilitiesOnEnter() {
        const key = this._eventEntering;
        if (!key) return false;
        (this.players || []).forEach(p => { p._noAbility = key === 'KOCOVINA'; });

        (this.players || []).forEach(p => this.checkSuzyLafayette(p));
        // Frontu pročisti PŘED tím, než se podle její délky rozhoduješ (viz CLAUDE.md).
        this._pruneSuzyQueue();
        if (this.specialActionQueue.length > 0) {
            this._continueAfterQueue('BEGIN_TURN');
            this._processSpecialQueue();
            return true;
        }
        return false;
    },

    // Efekty, které se vyhodnotí JEDNOU při příchodu karty do hry.
    _applyEventOnEnter() {
        const key = this._eventEntering;
        this._eventEntering = null;
        if (!key) return false;

        if (key === 'DALTONOVE') return this._startDaltons();

        if (key === 'DOKTOR') {
            // Hráč (hráči) s nejmenším aktuálním počtem životů si 1 život obnoví.
            const alive = this.players.filter(p => p.health > 0);
            if (alive.length) {
                const min = Math.min(...alive.map(p => p.health));
                alive.forEach(p => { if (p.health === min) this._heal(p, 1); });
                this.logEvent('event', { card: 'Doktor', heal: alive.filter(p => p.health === min + 1).map(p => p.name) });
            }
        }
        return false;
    },

    // ── Daltonové: každý odhodí jednu svou modrou kartu ───────────────────────
    // Pořadí od šerifa po směru hodinových ručiček – i při Zlaté horečce, protože
    // efekty karet jdou vždy po směru (FAQ H3). Ve hře pro 3 (Město duchů) šerif není,
    // takže se začíná u pomocníka (_firstPlayerIndex). Vybírá se stejnou cestou jako
    // u Rvačky (pendingSelection / SELECTING_TARGET_CARD), jen attacker === target: hráč
    // sahá na SVŮJ stůl. Klik klienta, bot i guard tím fungují beze změny.
    _startDaltons() {
        const n = this.players.length;
        const from = this._firstPlayerIndex();
        const order = [];
        for (let k = 0; k < n; k++) {
            const idx = (from + k) % n;
            // Duch (Údolí stínů) ve hře je – a odhozením karty Duch odchází (R10).
            if (staysInPlay(this.players[idx])) order.push(idx);
        }
        this.daltonsQueue = order;
        this.logEvent('event', { card: 'Daltonové', order: order.map(i => this.players[i].name) });
        return this._advanceDaltons();
    },

    // Kolik modrých karet má hráč vyloženo. Co se počítá, říká daltonsCardOk
    // (core/cardRules.js). Vězení i Dynamit ano (FAQ H4); zelené, oranžové a vagony ne.
    _daltonsBlueCount(p) {
        if (!p) return 0;
        return [p.weapon, ...(p.board || [])].filter(daltonsCardOk).length;
    },

    // Postaví výběr pro dalšího hráče ve frontě (hráče bez modré karty přeskočí).
    // Vrací true, když se čeká na jeho klik.
    _advanceDaltons() {
        while (this.daltonsQueue && this.daltonsQueue.length > 0) {
            const idx = this.daltonsQueue.shift();
            const p = this.players[idx];
            if (staysInPlay(p) && this._daltonsBlueCount(p) > 0) {
                this.pendingSelection = {
                    attackerIdx: idx,
                    targetIdx: idx,
                    sourceCardType: CardType.CAT_BALOU,
                    ignoreDistance: true,
                    isDaltons: true,
                };
                this.phase = "SELECTING_TARGET_CARD";
                return true;
            }
        }
        this.daltonsQueue = null;
        return false;
    },

    // Po odhození: na řadu jde další hráč, po posledním se dokončí start tahu.
    _resumeDaltons() {
        if (this._advanceDaltons()) return;
        this.pendingSelection = null;
        // Odhoz mohl do fronty přidat odloženou akci (Suzy Lafayette s prázdnou rukou).
        // Ta musí doběhnout dřív, než se rozjede zbytek startu tahu (Pravé poledne,
        // kontroly na Dynamit/Vězení) – stejně jako po zásahu od Pravého poledne.
        this._pruneSuzyQueue();   // stejný důvod jako u dynamitu (viz logic/combat.js)
        if (this.specialActionQueue.length > 0) {
            this.phase = "PLAY";
            this._continueAfterQueue('BEGIN_TURN');
            this._processSpecialQueue();
            return;
        }
        this._resumeBeginTurn();
    },

    // ── Město duchů: konec tahu ducha ─────────────────────────────────────────
    // Duch se na konci SVÉHO tahu vrací mezi vyřazené. Ruku má v tu chvíli prázdnou
    // (limit karet = počet životů = 0, FAQ H8) – co mu zbylo na stole, sebere Vulture Sam,
    // jinak to padá do odhozu. Greg Digger a Herb Hunter se spustí stejně jako při běžném
    // vyřazení (FAQ X4). Volá se z nextTurn PŘED posunem tahu; vrací true, když se tah
    // teď posunout NESMÍ (běží fronta odložených akcí, nebo je po hře).
    _teardownGhost() {
        const idx = this.currentPlayerIndex;
        const g = this.players[idx];
        if (!g || !g._ghost) return false;
        g._ghost = false;
        // Velká vlaková loupež – duch si během tahu vyložil Vagon duchů: ve hře zůstává
        // natrvalo jako Duch (isVosGhost) – karty mu zůstanou, mezi vyřazené se nevrací.
        if (hasDuchCard(g) && !this._boardDead()) {
            g.health = 0;
            g._vosWasGhost = true;
            return false;
        }
        // Co si duch během tahu naléčil, tu končí. Normálně to shodí už tryEndTurn (ještě
        // před limitem karet), tady je to pojistka pro každou jinou cestu ke konci tahu –
        // vyřazený hráč musí mít nulu, jinak by ho `health > 0` počítalo za živého.
        g.health = 0;
        // Ozbrojení a nebezpeční: žetony z postavy do zásoby (R14).
        this._adLeavePlay(idx);

        const weapon = (g.weapon && g.weapon.id !== -1) ? [g.weapon] : [];
        const leftCount = g.hand.length + g.board.length + weapon.length;
        // Pořadí Vulture Samů = po směru od odcházejícího (viz handlePlayerDeath).
        const vultures = [];
        for (let step = 1; step <= this.players.length; step++) {
            const i = (idx + step) % this.players.length;
            const p = this.players[i];
            if (i === idx || !p || !isInPlay(p)) continue;   // duch sbírá taky (viz handlePlayerDeath)
            if (hasAbility(p, "Vulture Sam")) vultures.push(i);
        }

        if (vultures.length > 1 && leftCount > 0) {
            // Víc Samů → karty se dělí po jedné (stejná cesta jako u smrti), jen se na
            // konci nedohrává odhalení role: duch ji má odkrytou od svého vyřazení.
            this.pendingVultureSplit = { deadIdx: idx, pickers: vultures, next: 0, isGhost: true };
            this.specialActionQueue.push({ type: 'VULTURE_SPLIT' });
        } else {
            if (vultures.length === 1) {
                const vulture = this.players[vultures[0]];
                // Přesun k Samovi musí být vidět stejně jako odhoz – dřív se karty jen
                // objevily v novém stavu v jeho ruce a ze stolu ducha zmizely bez animace.
                // `toIdx` přepne flushGhostLeave (server/anim.js) z odhozu na let k Samovi.
                if (leftCount > 0) {
                    this._ghostLeaveAnim = {
                        playerIdx: idx, toIdx: vultures[0],
                        blue: g.board.map(c => ({ id: c.id })),
                        weapon: weapon.length ? { id: weapon[0].id } : null,
                        hand: g.hand.map(c => ({ id: c.id })),
                    };
                }
                // Velká vlaková loupež: vagony jde Sam vyložit před sebe (_gtrTake).
                [...g.hand, ...g.board, ...weapon].forEach(c => this._gtrTake(vulture, c));
                this.checkSuzyLafayette(vulture);
            } else if (leftCount > 0) {
                // Odhoz je vidět: klient přehraje stejnou animaci jako u šerifovy ztráty
                // karet (karty po jedné do odhozu, bez poklesu životů a bez role).
                this._ghostLeaveAnim = {
                    playerIdx: idx,
                    blue: g.board.map(c => ({ id: c.id })),
                    weapon: weapon.length ? { id: weapon[0].id } : null,
                    hand: g.hand.map(c => ({ id: c.id })),
                };
                this.deck.discard(...g.hand, ...g.board, ...weapon);
            }
            g.hand = [];
            g.board = [];
            g.weapon = { id: -1, name: "Colt .45", type: CardType.WEAPON, props: { range: 1 } };
        }
        // Zlatá horečka: co si duch za svůj tah koupil, leží před ním jako před každým
        // hráčem – a odchodem ze hry jde pod balíček vybavení stejně jako při vyřazení
        // (Vulture Sam ho nedostává). Bez toho by zůstalo ležet před mrtvým napořád.
        this._gearDropAll(idx, { leaveAnim: true });
        this._loseNuggets(idx);

        this.players.forEach((p, i) => {
            if (i === idx || p.health <= 0) return;
            if (hasAbility(p, "Greg Digger")) {
                const before = p.health;
                p.health = Math.min(p.health + 2, p.maxHealth);
                if (p.health > before) this._logHeal(p, before, { card: 'Greg Digger' });
            }
            if (hasAbility(p, "Herb Hunter")) {
                this.specialActionQueue.push({ type: 'KILL_REWARD', playerIdx: i, cardsNeeded: 2 });
            }
        });

        this.logEvent('event', { card: 'Město duchů', who: g.name, msg: 'odchází ze hry' });
        // Duch se do teď počítal za živého (FAQ H7). Jeho odchodem může padnout
        // rozhodnutí, které do teď blokoval (poslední bandita/odpadlík byl on).
        this.checkWinCondition();
        if (this.winner) return true;

        this._pruneSuzyQueue();   // stejný důvod jako u dynamitu (viz logic/combat.js)
        if (this.specialActionQueue.length > 0) {
            this.phase = "PLAY";
            this._continueAfterQueue('NEXT_TURN');
            this._processSpecialQueue();
            return true;
        }
        return false;
    },

    // ── Zlatá horečka: hraje se proti směru hodinových ručiček ────────────────
    // Krok pro nextTurn (logic.js). Jediné místo, kde se směr obrací – posun dynamitu,
    // pořadí v hokynářství, hromadné útoky, Rvačka i Daltonové zůstávají po směru (FAQ H3).
    _turnStep() {
        return this.hasEvent('ZLATA_HORECKA') ? this.players.length - 1 : 1;
    },

    // ── Pravé poledne: ztráta 1 života na začátku tahu ────────────────────────
    // Hráč musí kliknout na životy (stejně jako u dynamitu) – zásah je tak vidět.
    // Na posledním životě smí místo toho zahrát Pivo (beerLastLifeSave / sidLastLifeSave).
    _noonDamage() {
        if (!this.hasEvent('PRAVE_POLEDNE')) return false;
        const p = this.getCurrentPlayer();
        if (!p || p.health <= 0) return false;
        this.pendingNoonDamage = { playerIdx: this.currentPlayerIndex };
        this.phase = "NOON_DAMAGE";
        return true;
    },

    takeNoonHit(playerIdx) {
        if (this.phase !== "NOON_DAMAGE") return;
        const pnd = this.pendingNoonDamage;
        if (!pnd || pnd.playerIdx !== playerIdx) return;
        // Údolí stínů – Obětavý skok (F8, R9): ztrátě života smí zabránit jiný hráč
        // (hráč na tahu je oběť, takže zachránce je vždycky někdo jiný).
        const _save = this._vosSaveGate(playerIdx, 'NOON');
        if (_save === 'WAIT') return;
        this.pendingNoonDamage = null;
        // Fáze musí být PLAY dřív, než zásah padne: handlePlayerDeath z ní pozná, že
        // umřel hráč na tahu, a nastaví _autoEndTurnPending (server posune tah).
        this.phase = "PLAY";
        if (_save !== 'SAVED') {
            this.handleDamage(playerIdx, null);
            if (this.winner) return;
            // Smrt → tah posune server. (Vagon duchů: zůstal ve hře jako Duch, tah jde dál.)
            if (!isInPlay(this.players[playerIdx])) return;
        }

        // Zranění mohlo do fronty přidat odloženou akci (Bart Cassidy si líže za zásah).
        // Ta musí doběhnout dřív, než se rozjedou kontroly na Dynamit/Vězení.
        this._pruneSuzyQueue();   // stejný důvod jako u dynamitu (viz logic/combat.js)
        if (this.specialActionQueue.length > 0) {
            this._continueAfterQueue('BEGIN_TURN');
            this._processSpecialQueue();
            return;
        }
        this._resumeBeginTurn();
    },

    // ── Nová identita (přibalená karta z A Fistful of Cards) ──────────────────
    // Každý hráč má od začátku hry druhou postavu lícem dolů. Na začátku svého tahu
    // si ji smí vzít místo současné a klesnout na 2 životy; odložená postava se vymění
    // (příště se smí vrátit zpátky). Karty se rozdají až PO výběru postav – nevybrané
    // se totiž vracejí do balíčku, jinak by jich pro 7 hráčů bez Dodge City nezbylo dost.
    _dealSecondIdentities() {
        const o = this.options || {};
        if (!this._hnExtraOn(o) || !(o.expansions && o.expansions.high_noon)) return;
        // Odložená identita = ta z dvojice, kterou si hráč na začátku hry NEvybral.
        // Kde žádná volba nebyla – náhodné přiřazení (singleChar), debug hra (nabídka
        // je celý pool) nebo přeživší z minulé hry – se sáhne do zbytku balíčku postav.
        const taken = new Set(this.players.map(p => p.character).filter(Boolean));
        this.players.forEach(p => {
            const ch = Array.isArray(p.charChoices) ? p.charChoices : [];
            const rejected = ch.length === 2 ? ch.find(c => c && c !== p.character) : null;
            p._secondChar = (rejected && !taken.has(rejected)) ? rejected : null;
            if (p._secondChar) taken.add(p._secondChar);
        });
        const pool = this._characterPool(o).filter(c => !taken.has(c));
        this.deck.shuffleArray(pool);
        this.players.forEach(p => { if (!p._secondChar) p._secondChar = pool.pop() || null; });
        this.logEvent('system', { msg: `Nová identita: rozdány druhé postavy (${this.players.map(p => p._secondChar).join(', ')})` });
    },

    // Krok startu tahu: nabídka výměny. Vrací true → čeká se na rozhodnutí hráče.
    _newIdentityOffer() {
        if (!this.hasEvent('NOVA_IDENTITA')) return false;
        const p = this.getCurrentPlayer();
        // Duch (Údolí stínů) by „klesl na 2 životy", tedy život získal – nesmí.
        if (!p || !isInPlay(p) || isVosGhost(p) || !p._secondChar) return false;
        this.pendingNewIdentity = { playerIdx: this.currentPlayerIndex, character: p._secondChar };
        this.phase = "NEW_IDENTITY";
        return true;
    },

    resolveNewIdentity(playerIdx, take) {
        if (this.phase !== "NEW_IDENTITY" || !this.pendingNewIdentity) return false;
        if (this.pendingNewIdentity.playerIdx !== playerIdx) return false;
        const p = this.players[playerIdx];
        this.pendingNewIdentity = null;
        if (take && p && p._secondChar) {
            const from = p.character;
            const to = p._secondChar;
            p.character = to;
            p._secondChar = from;          // stará postava se stane tou odloženou
            p._copiedCharacter = null;     // s postavou padá i kopie Very Custer
            const { base, max } = healthForCharacter(to, p.role);
            p.maxHealth = max;
            p._baseHealth = base;
            p.health = Math.min(2, max);   // „a klesne na 2 životy"
            this.logEvent('event', { card: 'Nová identita', who: p.name, from, to });
        }
        this.phase = "PLAY";
        this._resumeBeginTurn();
        return true;
    },

    // ── Želízka (přibalená karta z A Fistful of Cards) ────────────────────────
    // Po fázi lízání si hráč na tahu zvolí barvu a v tomto tahu smí hrát jen karty
    // té barvy. Volá se z _finishDraw (logic/draw.js); vrací true → čeká se na volbu.
    _startHandcuffs() {
        if (!this.hasEvent('ZELIZKA')) return false;
        const p = this.getCurrentPlayer();
        if (!p || !isInPlay(p)) return false;
        this.pendingHandcuffs = { playerIdx: this.currentPlayerIndex };
        this.phase = "HANDCUFFS_SUIT";
        return true;
    },

    chooseHandcuffsSuit(playerIdx, suit) {
        if (this.phase !== "HANDCUFFS_SUIT" || !this.pendingHandcuffs) return false;
        if (this.pendingHandcuffs.playerIdx !== playerIdx) return false;
        const all = [Suits.HEARTS, Suits.DIAMONDS, Suits.CLUBS, Suits.SPADES];
        if (!all.includes(suit)) return false;
        const p = this.players[playerIdx];
        // Fistful – Právo západu: drží-li hráč vynucenou kartu, která by ve své barvě šla
        // zahrát, je volba jediná – jinou barvou by si povinnost zrušil. Stejný helper
        // má klient (nabídne jen tu barvu) i bot, jinak by server volbu tiše odmítal.
        const must = lawHandcuffsSuit(this, p, playerIdx);
        if (must && suit !== must) return false;
        p._handcuffsSuit = suit;
        this.pendingHandcuffs = null;
        this.phase = "PLAY";
        this.logEvent('event', { card: 'Želízka', who: p.name, suit });
        // Údolí stínů: odložený výstřel (Evelyn) počká, až se zeptá i Ranč.
        this._vosHolding(() => this._processSpecialQueue());
        // Fistful – Ranč se ptá až za Želízky (viz _finishDraw v logic/draw.js).
        if (this.phase === "PLAY") this._startRanch();
        if (this.phase === "PLAY") this._drainVosShots();
        return true;
    },

    // Smí hráč TUHLE kartu teď zahrát? Želízka omezují jen hráče na tahu – včetně karet
    // zahraných jako reakce v jeho VLASTNÍM tahu (stejný výklad jako u Kazatele, FAQ H2).
    // Týká se to VÝHRADNĚ karet hraných z RUKY: co už leží na stole, je ve hře, takže
    // aktivace zelené karty ani zelené Vedle! ze stolu barvou omezené nejsou (volající
    // se proto ptá jen u karet z ruky – tenhle helper to sám nepozná).
    // Barvu bere přes _effSuit, takže se to skládá s Požehnáním/Prokletím (i když se ty
    // s Želízky nikdy nepotkají – platná událost je vždy jen jedna).
    _suitBlocked(playerIdx, card) {
        if (!this.hasEvent('ZELIZKA') || !card) return false;
        if (playerIdx !== this.currentPlayerIndex) return false;
        const p = this.players[playerIdx];
        if (!p || !p._handcuffsSuit) return false;
        return this._effSuit(card) !== p._handcuffsSuit;
    },

    // ── Sdílené dotazy pravidel ───────────────────────────────────────────────
    // Kolik karet Bang! smí hráč zahrát za tah (Přestřelka = 2).
    _bangLimit() {
        return this.hasEvent('PRESTRELKA') ? 2 : 1;
    },

    // Kazatel: hráč nesmí ve SVÉM tahu zahrát kartu Bang! – včetně Vedle! v roli Bang!
    // u Calamity Janet (FAQ H5) a Bang! jako reakce v duelu ve vlastním tahu (FAQ H2).
    // Karty s bang-EFEKTEM (Úder, Nůž, Derringer, Springfield…) to neomezuje – nejsou
    // to karty Bang!.
    _bangBlocked(playerIdx) {
        return this.hasEvent('KAZATEL') && playerIdx === this.currentPlayerIndex;
    },

    // Reverend: po celé kolo nejde zahrát Pivo (Saloon ano – není to karta Pivo, FAQ H1).
    _beerBlocked() {
        return this.hasEvent('REVEREND');
    },
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = HighNoonMixin;
} else {
    Object.assign(GameState.prototype, HighNoonMixin);
}
})();
