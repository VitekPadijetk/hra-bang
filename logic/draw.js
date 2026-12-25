// logic/draw.js — mixin GameState: fáze lízání (běžná + Kit Carlson + Black Jack).
// Připojuje se na GameState.prototype. Viz „Mixin pattern" v CLAUDE.md.
(function () {

// Kit Carlson odkrývá vždy tolik karet – nezávisle na tom, kolik si jich nechá
// (Žízeň 1, jinak 2). Zrcadlí to i klient (panel + pohled ostatních).
const KIT_REVEAL = 3;

const DrawMixin = {
    startDrawPhase() {
        // Velká vlaková loupež – Jídelní vůz: sejmutí na začátku tahu, PO Dynamitu, Vězení,
        // Chřestýši a Bombě (ty všechny končí sem). Jednou za tah (`_gtrDiningTurn`).
        if (this._gtrDiningGate(this.currentPlayerIndex, 'draw')) return;
        // Divoký západ – John Pain: kontroly na Dynamit/Vězení doběhly, sejmutá karta
        // tedy smí do ruky (pojistka pro větve, které frontu odložených akcí neberou).
        this._drainJohnPain();
        // Velká vlaková loupež – Mapa: po sejmutí a před schopnostmi, jednou za tah.
        if (this._gtrMapGate && this._gtrMapGate()) return;
        // Divoký západ – Youl Grinner: „než si začne líznout, musí mu každý hráč, který
        // má v ruce víc karet než on, dát jednu kartu" (FAQ Q26). Musí to být ÚPLNĚ
        // první krok – Peyote, Kit Carlson i Black Jack si fázi lízání přebírají celou.
        // Až kolečko doběhne, zavolá _advanceGrinner startDrawPhase znovu; podruhé už
        // schopnost neprojde (_grinnerTurn), takže nic pod tímhle řádkem neběží dvakrát.
        // Kopie Very Custer z minulého tahu ale vyprší ještě předtím (níž si volí novou), jinak
        // by starou schopnost Youla Grinnera použila i na začátku dalšího tahu.
        const _vera = this.getCurrentPlayer();
        if (_vera.character === "Vera Custer" && _vera._veraCopiedTurn !== this.turnId) {
            _vera._copiedCharacter = null;
            _vera._greygoryChars = null;
        }
        if (this._startGrinner()) return;
        const player = this.getCurrentPlayer();
        player.bangsPlayedThisTurn = 0;
        player._joseUses = 0;      // Dodge City: José Delgado max 2×/tah
        player._docUsed = false;   // Dodge City: Doc Holyday 1×/tah

        // Vera Custer (Dodge City): postavu ke kopírování si volí TĚSNĚ PŘED fází lízání,
        // tedy AŽ PO kontrolních líznutích na Dynamit/Vězení. Kopie z minulého tahu tady
        // vyprší (drží přesně jedno kolo – od tohoto bodu do stejného bodu příštího tahu),
        // proto se `_copiedCharacter` nuluje ještě před volbou. Volba 1×/tah: po ní se sem
        // vrátíme s `_veraCopiedTurn === turnId` a lízání se rozjede s převzatou schopností.
        if (player.character === "Vera Custer" && player._veraCopiedTurn !== this.turnId) {
            player._copiedCharacter = null;
            // Divoký západ – Greygory Deck: s kopií vyprší i dvojice postav, kterou si
            // Vera lízla, když ho kopírovala (platila přesně to jedno kolo). Skutečnému
            // Greygorymu dvojice mezi tahy ZŮSTÁVÁ – tady se maže jen Veře.
            player._greygoryChars = null;
            const choices = player._noAbility ? [] : this._veraCopyChoices();
            if (choices.length > 0) {
                this.pendingVeraCopy = { playerIdx: this.currentPlayerIndex, choices };
                this.phase = "VERA_COPY";
                return;
            }
            // Nikdo ke kopírování → bez kopie. Totéž při Kocovině (High Noon): schopnosti
            // neplatí, takže Vera novou postavu nekopíruje a stará kopie tady vypršela (FAQ X6).
            player._veraCopiedTurn = this.turnId;
        }

        // A Fistful of Cards – Peyote: nahrazuje celou fázi lízání a přebíjí i postavy,
        // které si ji upravují (R8). Až ZA volbou Very Custer – kopírovanou postavu si
        // volí na tenhle tah, i když se v něm nakonec nelíže z balíčku.
        if (this.startPeyote()) return;

        // A Fistful of Cards – Opuštěný důl: rozhodne se JEDNOU za tah, jestli se ve
        // fázi 1 líže z odhozu (a na jejím konci odhazuje lícem dolů na balíček).
        // Musí to být PŘED větvemi postav – ptá se ho už _getDrawOptions (Pedro Ramirez)
        // i každé líznutí. Viz _startMineTurn v logic/fistful.js.
        this._startMineTurn();

        // Zlatá horečka – Dutch Will: „lízne si 2 karty, 1 odhodí a vezme si 1 valoun."
        // Odhazuje jednu z PRÁVĚ LÍZNUTÝCH, takže si fáze 1 musí zapamatovat, jak ruka
        // vypadala předtím. Sem, a ne k volajícím: pod tímhle řádkem se lízání větví na
        // Kita Carlsona, Clause i běžnou cestu a snímek musí platit pro všechny.
        this._dutchSnapshot(this.currentPlayerIndex);

        if (hasAbility(player, "Kit Carlson")) {
            this.startKitCarlsonDraw();
            return;
        }

        if (hasAbility(player, "Claus the Saint")) {
            this.startClausDraw();
            return;
        }

        const cardsNeeded = this._drawCountFor(player);

        this._setDrawPhase({ active: true, playerIdx: this.currentPlayerIndex, cardsNeeded, cardsDrawn: 0, options: this._getDrawOptions(player), isStartOfTurn: true });
        this.phase = "DRAW";
    },

    // Kolik karet si hráč líže ve fázi 1. JEDINÉ místo, které o tom rozhoduje – čte ho
    // i Kit Carlson (kolik odkryje a nechá si) a Black Jack (základ pro bonus za červenou).
    //   Dodge City: Pixie Pete 3, Bill Noface 1 + 1 za každé zranění
    //   High Noon:  Město duchů 3 (základ), Žízeň −1, Příjezd vlaku +1
    // Oficiální FAQ (Dodge City i High Noon, Q14): duch Pixie Pete líže 3 – obojí říká
    // „lízni si 3", nesčítá se to –, duch Bill Noface 5 (vlastní vzorec s 0 životy).
    _drawCountFor(player) {
        let n = player._ghost ? 3 : 2;
        if (hasAbility(player, "Pixie Pete")) n = 3;
        else if (hasAbility(player, "Bill Noface")) n = 1 + (player.maxHealth - player.health);
        if (this.hasEvent('ZIZEN')) n -= 1;
        if (this.hasEvent('PRIJEZD_VLAKU')) n += 1;
        // Zlatá horečka – Krumpáč: „Ve fázi 1 svého tahu si lízni o kartu navíc."
        // Patří sem, a ne k volajícím: Kit Carlson i Black Jack si z téhle funkce berou
        // základ, takže Krumpáč platí i jim (Kit si nechá o kartu víc, Black Jack líže
        // o kartu víc). Fáze lízání mimo začátek tahu (Dostavník, Union Pacific, odměna
        // za banditu) sem nechodí vůbec.
        if (this._gearOn(player, 'ZH_KRUMPAC')) n += 1;
        return Math.max(1, n);
    },

    // A Fistful of Cards – Pálenka: hráč smí vynechat celou fázi lízání a získat za to
    // 1 život. Volba se nabízí u KAŽDÉHO lízání na začátku tahu, tedy i u postav s vlastní
    // fází (Kit Carlson, Claus) – rozhodují se dřív, než se cokoli odkryje. `options` je
    // jediný zdroj pravdy: Jesse/Pedro si je po první kartě sami ořežou na ['deck'],
    // klient podle nich kreslí tlačítko a bot se ptá úplně stejně.
    // S PLNÝMI ŽIVOTY se nenabízí vůbec: hráč by se vzdal celé fáze lízání za nic
    // (léčit se není kam) – tlačítko by šlo zmáčknout jen omylem.
    _drawOptionsBase(player) {
        const healable = !!player && canHeal(player);
        return (this.hasEvent('PALENKA') && healable) ? ['deck', 'liquor'] : ['deck'];
    },

    _getDrawOptions(player) {
        const opts = this._drawOptionsBase(player);
        if (hasAbility(player, "Jesse Jones")) opts.push('opponent_hand');
        // Opuštěný důl (Fistful): odhoz JE dobírací balíček, takže by Pedro bral tutéž
        // kartu jako „z balíčku" – volba nic nepřidává a jen by obešla trychtýř draw()
        // (a s ním vypnutí dolu, až odhoz dojde).
        // Pod Opuštěným dolem se ve fázi 1 líže z odhozu tak jako tak, takže by Pedrova
        // volba brala tutéž kartu – nenabízí se.
        if (hasAbility(player, "Pedro Ramirez") && !this._mineTurn) opts.push('discard');
        // Dodge City: Pat Brennan smí místo lízání vzít 1 kartu ze stolu libovolného hráče.
        if (hasAbility(player, "Pat Brennan")) opts.push('board');
        // Údolí stínů – Evelyn Shebang: o kartu méně → BANG! na vzdálenost 1. Nabízí se jen,
        // když je na koho (evelynTargets); kdo ho zvolí, rozhoduje evelynOffer.
        if (this._vosOn() && hasAbility(player, "Evelyn Shebang") &&
            evelynTargets(this, this.players.indexOf(player)).length) opts.push('evelyn');
        return opts;
    },

    drawCard(source, sourceIdx = null, area = null, cardIdx = null) {
        if (this.phase !== "DRAW" || !this.drawPhaseState.active) return;

        const ds = this.drawPhaseState;
        const player = this.players[ds.playerIdx];

        // Údolí stínů – Evelyn Shebang: místo jedné karty výstřel (`sourceIdx` = cíl).
        if (source === 'evelyn') { this.evelynShoot(sourceIdx); return; }

        // A Fistful of Cards – Pálenka: místo celé fáze lízání si hráč vezme 1 život.
        // Rozhoduje se místo PRVNÍ karty (později už ne) a fáze tím končí klasickou cestou
        // (_finishDraw → fronta odložených akcí, volba barvy pro Želízka). Léčit se smí i duch
        // (Město duchů) – hlídá to _heal přes isInPlay.
        if (source === 'liquor') {
            if (!(ds.options || []).includes('liquor') || ds.cardsDrawn > 0) return;
            // `options` je snímek z okamžiku, kdy fáze začala – ověř i teď, že je pořád
            // co léčit (jinak by hráč zahodil celou fázi lízání za nulu).
            if (!this._drawOptionsBase(player).includes('liquor')) return;
            const healed = this._heal(player, 1);
            this.logEvent('event', { card: 'Pálenka', who: player.name, msg: `vynechal lízání (+${healed} život)` });
            this._finishDraw();
            return;
        }

        // Dodge City: Pat Brennan – místo lízání vezmi 1 kartu ze stolu (výzbroj/modrá/zelená)
        // libovolného hráče do ruky; tím jeho fáze lízání končí (bere jen tuto jednu kartu).
        if (source === 'board' && hasAbility(player, "Pat Brennan") && ds.cardsDrawn === 0) {
            const target = this.players[sourceIdx];
            if (!target || !isInPlay(target)) return;   // i Duchovi (Údolí stínů)
            // Údolí stínů – Henry Block (F7): Pat si bere kartu ležící před Henrym → nejdřív
            // je cílem BANG! a kartu dostane, jen když výstřel přežije (_henryResume).
            const hc = area === 'weapon' ? (target.weapon && target.weapon.id !== -1 ? target.weapon : null)
                     : area === 'board' ? (target.board || [])[cardIdx] : null;
            if (hc && this._henrySuspend(sourceIdx, ds.playerIdx, {
                    kind: 'DRAW', drawId: ds.drawId, source, sourceIdx, area, cardIdx, cardId: hc.id })) {
                ds.active = false;
                return;
            }
            let card = null;
            if (area === 'weapon') {
                if (target.weapon && target.weapon.id !== -1) {
                    card = target.weapon;
                    target.weapon = { id: -1, name: "Colt .45", type: CardType.WEAPON, props: { range: 1 } };
                }
            } else if (area === 'board') {
                if (target.board && cardIdx >= 0 && target.board[cardIdx]) card = target.board.splice(cardIdx, 1)[0];
            }
            if (!card) return;
            if (this._henryPass) this._henryMovedId = card.id;   // Henry Block – animace
            this._gtrRefund(sourceIdx, ds.playerIdx, card);      // Velká vlaková loupež – Odškodnění
            if (card.green) delete card._playedTurn;   // v ruce už není „položená tento tah"
            // Velká vlaková loupež: vagon jde před Pata, ne do ruky (`_gtrTake`).
            this._gtrTake(player, card);
            this.logEvent('draw', { who: player.name, source: 'board', cards: [card.name] });
            player.stats.cardsDrawn++;
            ds.cardsDrawn++;
            this._finishDraw();
            return;
        }

        if (source === 'opponent_hand' && hasAbility(player, "Jesse Jones") && ds.cardsDrawn === 0) {
            const opponent = this.players[sourceIdx];
            if (!opponent || !isInPlay(opponent) || opponent.hand.length === 0) return;
            // Údolí stínů – Henry Block (F7): Jesse si bere kartu z Henryho ruky → nejdřív je
            // cílem BANG!. Kterou kartu dostane, se losuje až po výstřelu (_henryResume).
            if (this._henrySuspend(sourceIdx, ds.playerIdx, {
                    kind: 'DRAW', drawId: ds.drawId, source, sourceIdx, area: 'hand', cardIdx: null, cardId: null })) {
                ds.active = false;
                return;
            }
            const randomIdx = Math.floor(Math.random() * opponent.hand.length);
            const stolen = opponent.hand.splice(randomIdx, 1)[0];
            if (this._henryPass) this._henryMovedId = stolen.id;   // Henry Block – animace
            this._gtrRefund(sourceIdx, ds.playerIdx, stolen);      // Velká vlaková loupež – Odškodnění
            player.hand.push(stolen);
            this.logEvent('draw', { who: player.name, source: 'opponent_hand', cards: [stolen.name] });
            player.stats.cardsDrawn++;
            ds.cardsDrawn++;
            ds.options = ['deck'];
            // Okradený mohl přijít o poslední kartu → Suzy Lafayette si líže HNED, ještě
            // než si Jesse vezme druhou kartu z balíčku (pořadí: Jesse 1. karta z ruky →
            // Suzy → Jesse 2. karta). Běžnou frontu tady nejde použít: _processSpecialQueue
            // během aktivního lízání záměrně nic nepouští (jinak by kill-reward přepsal
            // drawPhaseState), tak si SUZY_DRAW z fronty vyzvedneme sami. drawPhaseState
            // zůstává aktivní a interruptedPhase="DRAW" vrátí Jesseho po Suzyině líznutí
            // přesně sem (viz _resumeAfterSpecial).
            if (this.checkSuzyLafayette(opponent) && ds.cardsDrawn < ds.cardsNeeded) {
                const qi = this.specialActionQueue.findIndex(a => a.type === 'SUZY_DRAW' && a.playerIdx === sourceIdx);
                if (qi !== -1) {
                    this.specialActionQueue.splice(qi, 1);
                    this.interruptedPhase = "DRAW";
                    this.pendingSuzyDraw = { playerIdx: sourceIdx };
                    this.phase = "SUZY_DRAW";
                    return;
                }
            }
        }
        else if (source === 'discard' && hasAbility(player, "Pedro Ramirez") && ds.cardsDrawn === 0) {
            if (this.deck.discardPile.length === 0) return;
            const card = this.deck.discardPile.pop();
            player.hand.push(card);
            this.logEvent('draw', { who: player.name, source: 'discard', cards: [card.name] });
            player.stats.cardsDrawn++;
            ds.cardsDrawn++;
            ds.options = ['deck'];
        }
        else if (source === 'deck') {
            // Kolik karet měla hromádka PŘED líznutím – potřebují to odkryté řady
            // (Kit Carlson / Claus), viz _revealAnim. Pod Opuštěným dolem (Fistful) se
            // ve fázi 1 líže z odhozu, takže se počítá on.
            const mineBefore = this._mineTurn && ds.isStartOfTurn ? this.deck.discardPile.length : 0;
            const deckBefore = mineBefore + this.deck._drawPile.length;
            const card = this._mineDrawCard(ds);
            // `draw()` vrátí null jedině tehdy, když jsou prázdné OBĚ hromádky (dobírací
            // i odhoz – míchání se o to pokusilo a nemělo z čeho). Do toho stavu se hra
            // dostane, když všechny karty skončí v rukou hráčů: pod Městem duchů (High
            // Noon) odcházejí duchové každé kolo a Herb Hunter si za každý odchod líže
            // dvě karty. Tichý `return` tady znamenal, že fáze DRAW neskončí NIKDY –
            // klik na balíček nic neudělá a tah nejde ukončit (u bota nekonečný tick,
            // u člověka zamrzlá hra). Není-li co líznout, fáze prostě končí tím, co se
            // stihlo nalízat. Stejná past a stejné řešení jako u Opuštěného dolu
            // (`_mineDrawCard`, logic/fistful.js).
            if (!card) { this._finishDraw(); return; }

            this.drawPhaseState.options = ['deck'];

            if (hasAbility(player, "Kit Carlson") && ds.isKitCarlson) {
                // Odkrývá VŽDY 3 karty (to je jeho schopnost) – mění se jen kolik si z nich
                // nechá: běžně 2, se Žízní 1. Příjezd vlaku počet odkrytých nezvyšuje: nechá
                // si 2 a kartu navíc si pak lízne klasicky z balíčku (ds.kitExtra, viz
                // kitCarlsonPick).
                const rest = [];
                for (let i = 0; i < KIT_REVEAL - 1; i++) rest.push(this._mineDrawCard(ds));
                const revealed = [card, ...rest].filter(Boolean);
                this.kitCarlsonState = {
                    revealed,
                    picked: [],
                    pendingAdd: [],
                    // Nikdy si nesmí nechat víc, než kolik karet se povedlo odkrýt
                    // (došlý balíček) – jinak by výběr nešel dokončit. A o kolik si už
                    // vzal odjinud (Greygory: Kit + Jesse/Pedro), o tolik si nechá míň.
                    needed: Math.min(Math.max(1, (ds.kitNeeded || 2) - ds.cardsDrawn), revealed.length),
                    extra: ds.kitExtra || 0,
                    // Rozdání řady (a případné míchání uprostřed) si řídí klient – viz _revealAnim.
                    anim: this._revealAnim(deckBefore, revealed.length, mineBefore),
                };
                this.drawPhaseState.active = false;
                this.phase = "KIT_CARLSON";
                return;
            }

            // Claus "The Saint": celá fáze se odkryje NAJEDNOU (jedním klikem na balíček)
            // do řady uprostřed stolu – přesně jako u Kita Carlsona, jen karet může být až
            // devět a vidí je jen on (ostatním leží rubem, viz redactState). Rozdělí je pak
            // klikáním: nejdřív si vezme svoje, pak po jedné ostatním (fáze CLAUS_GIVE).
            if (ds.isClaus && hasAbility(player, "Claus the Saint")) {
                const order = (ds.clausOrder || []).filter(i => isInPlay(this.players[i]));
                const total = (ds.clausKeep || 2) + order.length;
                const revealed = [card];
                for (let i = 1; i < total; i++) {
                    const c = this._mineDrawCard(ds);
                    if (c) revealed.push(c);
                }
                // Došlý balíček: co si nechává má přednost, teprve zbytek se rozdává –
                // jinak by na poslední hráče ve frontě nezbylo a výběr by nešel dokončit.
                const keep = Math.min(ds.clausKeep || 2, revealed.length);
                const queue = order.slice(0, Math.max(0, revealed.length - keep));
                ds.cardsDrawn = 1;
                player.stats.cardsDrawn += keep;
                this.logEvent('draw', { who: player.name, source: 'deck (Claus)', cards: revealed.map(c => c.name) });
                this.drawPhaseState.active = false;
                // Rozdání řady (a případné míchání uprostřed) si řídí klient – viz _revealAnim.
                this.clausState = { revealed, picked: [], keep, taken: 0, queue,
                                    toIdx: this.currentPlayerIndex,
                                    anim: this._revealAnim(deckBefore, revealed.length, mineBefore) };
                this.phase = "CLAUS_GIVE";
                return;
            }

            if (hasAbility(player, "Black Jack") && ds.cardsDrawn === 1 && ds.isStartOfTurn
                && !ds.blackJackWaitingForThird && !ds.noBlackJack) {
                ds.blackJackCard = card;
                ds.blackJackMine = mineBefore > 0;   // Opuštěný důl: klient ví, odkud letí
                this.phase = "BLACK_JACK_CHECK";
                return;
            }

            player.hand.push(card);
            this.logEvent('draw', { who: player.name, source: 'deck', cards: [card.name] });
            player.stats.cardsDrawn++;
            ds.cardsDrawn++;
            // Fistful – Právo západu: druhá karta fáze lízání je odkrytá a musí se zahrát.
            if (ds.isStartOfTurn) this._lawMark(player, card, ds.cardsDrawn);

            // Bonusová karta za červenou je doražená – dál rozhoduje běžné počítadlo
            // (s Příjezdem vlaku je základ 3, takže po bonusu ještě jedna zbývá).
            if (ds.blackJackWaitingForThird) ds.blackJackWaitingForThird = false;
        }
        else { return; }

        if (ds.cardsDrawn >= ds.cardsNeeded) {
            this._finishDraw();
        }
    },

    // Odkrytá řada (Kit Carlson / Claus) se rozdává stejnou cestou jako hokynářství:
    // karty letí z balíčku po jedné a když během odkrývání DOJDE, odkryje se nejdřív to,
    // co v balíčku bylo, pak se zamíchá (hra čeká) a teprve pak dorazí zbytek.
    // `deckBefore` = velikost balíčku před první odkrytou kartou, `dealt` = kolik se jich
    // nakonec podařilo odkrýt (míň jen tehdy, když došel i odhoz).
    //   'none'      – karet byl dostatek, nemíchá se,
    //   'proactive' – balíček se vyprázdnil poslední odkrytou kartou → míchá se až po
    //                 rozdání, paralelně s výběrem,
    //   'blocking'  – došel dřív → rozdá se `dealtBefore`, zamíchá se, dorozdá se zbytek.
    // Míchání si přebírá klientská cinematika, takže se legacy reshuffle_anim (a s ním
    // i zdržení broadcastu v handleReshuffleAndBroadcast) potlačí – přesně jako v openStore.
    // `mineBefore` = Opuštěný důl (Fistful): tolik karet leželo v odhozu, ze kterého se líže
    // napřed; `mineN` říká klientovi, kolik prvních karet řady letí odtamtud.
    _revealAnim(deckBefore, dealt, mineBefore = 0) {
        const before = Math.max(0, deckBefore | 0);
        const n = Math.max(0, dealt | 0);
        const shuffleCount = this.deck._reshuffleOccurred ? (this.deck._reshuffleCount || 0) : 0;
        // 'blocking'/'proactive' POPISUJÍ MÍCHÁNÍ – bez něj musí být 'none', jinak klient
        // přehraje míchací cinematiku, která se nikdy nestala.
        const mode = !shuffleCount ? 'none'
                   : (before < n ? 'blocking' : (before === n ? 'proactive' : 'none'));
        this.deck._reshuffleOccurred = false;
        this.deck._reshuffleCount = 0;
        this.deck._reshuffleWasProactive = false;
        return { dealtBefore: Math.min(before, n), mode, shuffleCount, total: n,
                 origCount: Math.max(0, before - mineBefore), mineN: Math.min(mineBefore, n) };
    },

    _finishDraw() {
        const isKillReward = this.drawPhaseState.isKillReward;
        const wasStartOfTurn = this.drawPhaseState.isStartOfTurn;
        const isValentine = this.drawPhaseState.isValentine;
        // Divoký západ: Dostavník / Wells Fargo otáčí kartu událostí až po lízání
        // (viz playCard). Kdo si líznul, je v `playerIdx` – Zuřivá Doroty umí lízání
        // poručit, a to i sedadlu, které na tahu není.
        const wwsFlip = this.drawPhaseState.wwsFlip ? this.drawPhaseState.playerIdx : null;
        // Velká vlaková loupež – Příští stanice: vlak se posune až po líznutí.
        const gtrNextStop = !!this.drawPhaseState.gtrNextStop;
        // …a Poštovní vůz: po líznutí 3 karet se jedna z nich dává (fáze GTR_MAIL).
        const gtrMail = this.drawPhaseState.gtrMail || null;
        this.drawPhaseState.active = false;
        if (isValentine) {
            // Divoký západ – Miláček Valentýn: výměna ruky je KROK STARTU TAHU, ne fáze 1.
            // Pokračuje se tedy krokovačem (_resumeBeginTurn), za kterým teprve přijdou
            // kontroly na Dynamit/Vězení a skutečná fáze lízání. Fáze se obnovuje PŘED
            // pokračováním ze stejného důvodu jako u kill-rewardu: aby si přechodné "DRAW"
            // nikdo neuložil jako interruptedPhase.
            this.phase = "PLAY";
            this._resumeBeginTurn();
        } else if (isKillReward) {
            // Obnov fázi PŘED resume: jinak by další odložený special ve frontě
            // (typicky Suzy Lafayette s prázdnou rukou) zachytil přechodné "DRAW"
            // jako interruptedPhase a po doběhnutí by hra uvázla v DRAW bez
            // aktivního drawPhaseState. Vrátíme se tam, odkud kill-reward přerušil.
            this.phase = this.interruptedPhase || "PLAY";
            this._resumeAfterSpecial();
        } else {
            this.phase = "PLAY";
            // Zlatá horečka – Dutch Will: odhoz jedné z právě líznutých karet je pořád
            // FÁZE 1, takže se ptá DŘÍV než Želízka a Ranč. Až doklikne, pokračuje se
            // TÍMTÉŽ ocasem (dutchWillDiscard → _finishDrawTail), aby se cesty nerozešly.
            if (wasStartOfTurn && this._startDutchWill(this.drawPhaseState.playerIdx)) return;
            // Konečná, která čeká na hráče, si frontu dobere sama (_gtrEotlReturn).
            if (gtrNextStop && this._gtrAdvance(1, { cause: 'next_stop', ret: 'PLAY' })) return;
            if (gtrMail && this._gtrMailAfterDraw(this.drawPhaseState.playerIdx, gtrMail)) return;
            this._finishDrawTail(wasStartOfTurn, wwsFlip);
        }
    },

    // Ocas fáze lízání: odkrytí karty Divokého západu (Dostavník / Wells Fargo), fronta
    // odložených akcí a na konci fáze 1 ještě Želízka s Rančem. Je vytažený zvlášť, aby
    // se do něj dalo vrátit poté, co ho přeruší Dutch Will (Zlatá horečka).
    _finishDrawTail(wasStartOfTurn, wwsFlip) {
        if (wwsFlip !== null && wwsFlip !== undefined) this._flipWwsEvent(wwsFlip);
        // Údolí stínů – výstřel Evelyn Shebang (fronta výstřelů) se odpálí až ZA Želízky
        // a Rančem: oba se ptají „je fáze PLAY?", a rozeběhlý výstřel by je přeskočil.
        this._vosHolding(() => this._processSpecialQueue());
        // High Noon – Želízka: po fázi lízání si hráč na tahu volí barvu. Ptáme se až
        // po frontě odložených akcí (na konci lízání bývá prázdná); kdyby si ji fronta
        // vzala, zůstane hráč pro tenhle tah bez omezení – nikdy ne zaseknutý.
        // Fistful – Ranč (výměna karet) jde AŽ ZA Želízky, takže když se čeká na barvu,
        // pustí ho na řadu chooseHandcuffsSuit (logic/highNoon.js).
        if (wasStartOfTurn && this.phase === "PLAY" && !this._startHandcuffs()) this._startRanch();
        if (this.phase === "PLAY") this._drainVosShots();
    },

    // Claus "The Saint" (A Fistful of Cards): ve fázi 1 si lízne o kartu víc, než je
    // hráčů ve hře, pak dá po jedné kartě každému ostatnímu a zbytek si nechá.
    // Kolik si NECHÁ, řídí _drawCountFor (Žízeň 1, Příjezd vlaku 3, duch 3) – stejná
    // dohoda jako u Kita Carlsona. Počet rozdaných je dán počtem spoluhráčů ve hře,
    // takže si celkem lízne `rozdané + ponechané` (u čtyř hráčů a bez událostí 5).
    // Odkrývá se to všechno naráz jedním klikem na balíček (cardsNeeded: 1) – při osmi
    // hráčích by jinak klikal devětkrát a řada by se plnila po jedné kartě.
    startClausDraw() {
        const player = this.getCurrentPlayer();
        player.bangsPlayedThisTurn = 0;
        const keep = this._drawCountFor(player);
        const n = this.players.length;
        const order = [];
        for (let k = 1; k < n; k++) {
            const i = (this.currentPlayerIndex + k) % n;
            if (isInPlay(this.players[i])) order.push(i);
        }
        this._setDrawPhase({
            active: true,
            playerIdx: this.currentPlayerIndex,
            cardsNeeded: 1,
            cardsDrawn: 0,
            options: this._drawOptionsBase(player),
            // Pořád je to lízání na začátku tahu – Želízka (High Noon) se ptají až za ním.
            isStartOfTurn: true,
            isClaus: true,
            clausKeep: keep,
            clausOrder: order,
        });
        this.phase = "DRAW";
    },

    startKitCarlsonDraw() {
        const player = this.getCurrentPlayer();
        player.bangsPlayedThisTurn = 0;
        // Odkryté karty jsou vždy 3 (schopnost); mění se jen kolik si jich nechá.
        // Žízeň (líže 1) → nechá si 1; Příjezd vlaku (líže 3) → nechá si 2 z odkrytých
        // a zbylou kartu si po výběru lízne klasicky z balíčku (kitExtra).
        const total = this._drawCountFor(player);
        const keep = Math.min(total, KIT_REVEAL - 1);
        // Divoký západ – Greygory Deck může mít Kita naráz s Jesse Jonesem nebo Pedrem
        // Ramirezem; podle FAQ Q31 se ty schopnosti KOMBINUJÍ: první kartu si vezme
        // z cizí ruky / z odhozu a teprve tu druhou z odkryté řady. Fáze pak potřebuje
        // víc než jeden klik (`cardsNeeded` = celý počet) a v nabídce i ty zdroje; kolik
        // si z řady nechá, se dopočítá až u odkrývání (`kitNeeded − cardsDrawn`).
        // Bez těch zdrojů (obyčejný Kit Carlson) zůstává všechno na pixel jako dřív.
        const kitOpts = this._getDrawOptions(player);
        const kitAlt = kitOpts.some(o => o === 'opponent_hand' || o === 'discard' || o === 'board');
        this._setDrawPhase({
            active: true,
            playerIdx: this.currentPlayerIndex,
            cardsNeeded: kitAlt ? total : 1,
            cardsDrawn: 0,
            options: kitAlt ? kitOpts : this._drawOptionsBase(player),
            isKitCarlson: true,
            // I Kitovo odkrývání JE fáze lízání na začátku tahu – bez tohoto příznaku by
            // _finishDraw přeskočil volbu barvy pro Želízka (High Noon) a Kit by jako
            // jediná postava hrál bez omezení.
            isStartOfTurn: true,
            kitNeeded: keep,            // kolik si nechá z odkrytých
            kitExtra: total - keep      // kolik si po výběru dolízne z balíčku
        });
        this.phase = "DRAW";
    },

    kitCarlsonPick(cardIdx) {
        if (this.phase !== "KIT_CARLSON") return;
        const kc = this.kitCarlsonState;
        if (cardIdx < 0 || cardIdx >= kc.revealed.length) return;
        if (kc.pendingAdd.includes(cardIdx)) return;

        const player = this.getCurrentPlayer();
        const card = kc.revealed[cardIdx];
        // Vybraná karta jde do ruky HNED po každém výběru (klient ji rovnou odanimuje),
        // ne až po druhém. pickedIds drží veřejně ID už vybraných (panel je skryje).
        if (!kc.pickedIds) kc.pickedIds = [];
        kc.pickedIds.push(card.id);
        kc.pendingAdd.push(cardIdx);
        player.hand.push(card);
        this.logEvent('draw', { who: player.name, source: 'Kit Carlson', cards: [card.name] });

        if (kc.pendingAdd.length >= (kc.needed || 2)) {
            // Fistful – Právo západu: vynucená je druhá karta v pořadí BALÍČKU, ne v pořadí
            // klikání (FAQ Q12) – rozhodne se proto až tady, po posledním výběru.
            this._lawMarkFromRow(player, kc.revealed, kc.pendingAdd);
            const pickedSet = new Set(kc.pendingAdd);
            // Nevybrané zpátky na balíček ve STEJNÉM pořadí, v jakém ležely (FAQ H6):
            // draw() bere z konce pole, takže se vrací odzadu (poslední odkrytá jde dolů).
            for (let i = kc.revealed.length - 1; i >= 0; i--) {
                if (pickedSet.has(i)) continue;
                // Pod Opuštěným dolem (Fistful) se karta vrací na tu hromádku, ze které přišla
                // (prvních `mineN` z odhozu, zbytek z balíčku).
                if (i < ((kc.anim && kc.anim.mineN) || 0)) this.deck.returnToDiscardTop(kc.revealed[i]);
                else this.deck.returnToTop(kc.revealed[i]);
            }
            const extra = kc.extra || 0;
            this.kitCarlsonState = null;
            // Divoký západ – Greygory Deck: Kit Carlson + Black Jack (FAQ Q31, příklad 3).
            // Druhá karta fáze lízání se ukazuje celému stolu i tehdy, když nepřišla
            // z balíčku, ale z Kitovy odkryté řady – a při červené si za ni hráč lízne
            // jednu navíc. Která z ponechaných je „ta druhá", se počítá od karet, které
            // už si vzal odjinud (Jesse/Pedro), ne od pořadí klikání do řady.
            const bjPos = 2 - (this.drawPhaseState.cardsDrawn || 0);
            const bjCard = (hasAbility(player, "Black Jack") && this.drawPhaseState.isStartOfTurn
                            && bjPos >= 1 && bjPos <= kc.pendingAdd.length)
                ? kc.revealed[kc.pendingAdd[bjPos - 1]] : null;
            if (bjCard) {
                this.drawPhaseState.blackJackCard = bjCard;
                this.drawPhaseState.blackJackFromRow = true;
                this.drawPhaseState.kitExtra = extra;
                this.phase = "BLACK_JACK_CHECK";
                return;
            }
            if (extra > 0) {
                // Příjezd vlaku (High Noon): karta nad rámec schopnosti se líže úplně
                // klasicky z balíčku, až po výběru (klik na balíček jako u kohokoli jiného).
                this._setDrawPhase({
                    active: true,
                    playerIdx: this.currentPlayerIndex,
                    cardsNeeded: extra,
                    cardsDrawn: 0,
                    options: ['deck'],
                    // Pořád je to lízání na začátku tahu (jen jeho ocásek) – Želízka se
                    // ptají až za ním, viz _finishDraw.
                    isStartOfTurn: true,
                    // …ale „druhá karta" fáze lízání je dávno pryč (byla v Kitově řadě),
                    // takže se Black Jack (Greygory Deck) na kartách ocásku už neptá.
                    noBlackJack: true
                });
                this.phase = "DRAW";
                return;
            }
            // Konec lízání jde JEDNÍM místem (_finishDraw) – tam se dobere fronta
            // odložených akcí a zeptají se Želízka.
            this._finishDraw();
        }
    },

    resolveBlackJack(wantThird) {
        if (this.phase !== "BLACK_JACK_CHECK") return;
        const ds = this.drawPhaseState;
        const card = ds.blackJackCard;
        // Barva, která platí (Požehnání = vše červené, Prokletí = vše černé).
        const suit = this._effSuit(card);
        const isRed = suit === Suits.HEARTS || suit === Suits.DIAMONDS;
        const player = this.players[ds.playerIdx];
        // Karta z Kitovy odkryté řady (Greygory Deck: Kit + Black Jack) už v ruce JE
        // a Právo západu si ji označilo přes _lawMarkFromRow – tady se jen ukázala.
        // Zbývá dolíznout, co Kitovi zbývalo (Příjezd vlaku) plus bonus za červenou.
        if (ds.blackJackFromRow) {
            ds.blackJackCard = null;
            ds.blackJackFromRow = false;
            this.logEvent('event', { card: 'Black Jack', who: player.name,
                                     msg: `druhá karta ${card.name} (${suit})${isRed ? ' → líže si navíc' : ''}` });
            const rest = (ds.kitExtra || 0) + (isRed ? 1 : 0);
            if (rest > 0) {
                this._setDrawPhase({
                    active: true,
                    playerIdx: ds.playerIdx,
                    cardsNeeded: rest,
                    cardsDrawn: 0,
                    options: ['deck'],
                    isStartOfTurn: true,
                    noBlackJack: true
                });
                this.phase = "DRAW";
                return;
            }
            this._finishDraw();
            return;
        }
        player.hand.push(card);
        this.logEvent('draw', { who: player.name, source: 'deck (Black Jack)', cards: [card.name] });
        player.stats.cardsDrawn++;
        ds.cardsDrawn++;
        // Fistful – Právo západu: Black Jackova druhá karta je odkrytá tak jako tak.
        this._lawMark(player, card, ds.cardsDrawn);
        ds.blackJackCard = null;

        if (isRed) {
            // Za červenou druhou kartu si líže JEDNU navíc nad svůj základ (běžně 2 → 3,
            // s Příjezdem vlaku 3 → 4). Se Žízní se druhá karta vůbec nelíže, takže se
            // sem nedostane.
            this.drawPhaseState.cardsNeeded = ds.cardsNeeded + 1;
            this.drawPhaseState.blackJackWaitingForThird = true;
            this.phase = "DRAW";
            return;
        }
        // Černá druhá karta = žádný bonus, ale fáze lízání tím nutně nekončí: s Příjezdem
        // vlaku (High Noon) zbývá ještě karta za událost a líže se až teď, na konci.
        if (ds.cardsDrawn < ds.cardsNeeded) {
            this.phase = "DRAW";
            return;
        }
        this._finishDraw();
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = DrawMixin;
} else {
    Object.assign(GameState.prototype, DrawMixin);
}
})();
