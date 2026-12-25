// logic/dodgeCity.js — mixin GameState: mechanika rozšíření Dodge City „odhoď další
// kartu" (Springfield/Tequila/Whisky/Ragtime/Rvačka). Připojuje se na GameState.prototype
// (browser: <script> po logic.js; Node: require z logic.js). Globály (CardType) dodá logic.js.
//
// POŘADÍ AKCE (shodné pro všechny): hráč vybere hlavní kartu → zvolí CÍL (balíček u
// Whisky/Rvačky, postavu u Tequily/Springfieldu, kartu soupeře u Ragtime) → hlavní karta
// se „zmenší" (fáze DISCARD_ANOTHER) → hráč klikne na jinou svou kartu (cenu) → teprve pak
// se spustí efekt. Do odhozu jde nejdřív odhozená („další") karta, pak hlavní karta.
(function () {
const DodgeCityMixin = {
    // Hráč zahrál kartu s `discardExtra` a rovnou zvolil cíl efektu. Uložíme cíl a
    // přejdeme na výběr „další karty" (ceny). `target` = { targetIdx, area, boardIdx }
    // podle efektu; u heal_self_2/brawl je null (cíl je implicitní / všichni).
    startDiscardExtra(cardIndex, target) {
        if (this.phase !== "PLAY") return;
        const player = this.getCurrentPlayer();
        const card = player.hand[cardIndex];
        if (!card || !card.discardExtra) return;
        if (this._suitBlocked(this.currentPlayerIndex, card)) return;   // High Noon – Želízka
        // Fistful – Právo západu: zamčené je jen to, po čem by vynucená karta přestala
        // jít zahrát – „odhoď další kartu" stojí ještě jednu kartu z ruky, což _lawLocked
        // podle discardExtra započítá samo. Vynucenou kartou se zaplatit nedá (viz
        // _lawProtected v discardAnotherCard), takže se povinnosti zbavit nejde.
        if (this._lawLocked(this.currentPlayerIndex, card)) return;
        // Není čím zaplatit „další kartu"? Vynucená karta (Právo západu) se nepočítá –
        // tou se zaplatit nedá (viz _lawProtected v discardAnotherCard).
        if (!player.hand.some(c => c && c.id !== card.id &&
            !this._lawProtected(this.currentPlayerIndex, c))) return;
        const effect = card.discardExtra;
        const pIdx = this.currentPlayerIndex;

        // Validace zvoleného cíle podle efektu (neplatný cíl → nic se nestane).
        if (effect === 'heal_any') {
            // Tequila léčí kohokoli VE HŘE – duch (Město duchů) v ní na svůj tah je.
            const t = this.players[target?.targetIdx];
            if (!isInPlay(t)) return;
        } else if (effect === 'bang_any') {
            const t = this.players[target?.targetIdx];
            if (!t || t.health <= 0 || target.targetIdx === pIdx) return;
        } else if (effect === 'steal_any') {
            const t = this.players[target?.targetIdx];
            if (!t || !isInPlay(t) || !this._hasAnyCard(t) || !target.area) return;
            // Na sebe (Ragtime na vlastní stůl) lze cílit jen kartu na stole (zbraň/modrá),
            // z vlastní ruky brát nelze.
            if (target.targetIdx === pIdx && target.area === 'hand') return;
        }

        this.pendingDiscardAnother = {
            playerIdx: pIdx,
            mainCardId: card.id,
            effect,
            target: target || null,
        };
        this.phase = "DISCARD_ANOTHER";
    },

    // Hráč si to rozmyslel: hlavní karta ještě NEBYLA odhozena (leží v ruce), takže
    // stačí zrušit rozehraný stav a vrátit se do fáze hraní.
    cancelDiscardAnother(playerIdx) {
        const pending = this.pendingDiscardAnother;
        if (!pending || pending.playerIdx !== playerIdx) return;
        if (this.phase !== "DISCARD_ANOTHER") return;
        this.pendingDiscardAnother = null;
        this.phase = "PLAY";
    },

    // Hráč vybral „další kartu" (cenu) – odhodíme ji i hlavní kartu a spustíme efekt.
    // Do odhozu jde NEJPRVE odhozená („další") karta, pak hlavní karta (dle pravidel).
    discardAnotherCard(playerIdx, extraCardIdx) {
        const pending = this.pendingDiscardAnother;
        if (!pending || pending.playerIdx !== playerIdx) return;
        const player = this.players[playerIdx];
        if (!player) return;
        const mainIdx = player.hand.findIndex(c => c.id === pending.mainCardId);
        if (mainIdx === -1) return;
        if (extraCardIdx === mainIdx || !player.hand[extraCardIdx]) return;
        // Fistful – Právo západu: vynucenou kartou zaplatit nelze – odhazuje se, nehraje,
        // takže by se jí hráč povinnosti zbavil. Klient ani bot ji nenabídnou.
        if (this._lawProtected(playerIdx, player.hand[extraCardIdx])) return;
        // Fistful – Odstřelovač: „cenou" musí být DRUHÁ karta Bang! (u Calamity Janet
        // i Vedle!). Neplatný klik radši ignoruj, ať se hráči nespotřebuje karta, kterou
        // platit nesmí – klient ani bot jinou nenabídnou (viz bangCardFromHand).
        if (pending.effect === 'sniper' && !this._sniperPayValid(playerIdx, player.hand[extraCardIdx])) return;

        const { effect, target } = pending;
        this._trackCard(playerIdx, player.hand[mainIdx].type);

        // Nejdřív vyjmi „další" (odhozenou) kartu, pak hlavní (indexy se posunou → hledej znovu).
        const extraCard = player.hand.splice(extraCardIdx, 1)[0];
        const mainIdx2 = player.hand.findIndex(c => c.id === pending.mainCardId);
        const mainCard = mainIdx2 !== -1 ? player.hand.splice(mainIdx2, 1)[0] : null;
        this.deck.discard(extraCard);           // 1) odhozená karta
        if (mainCard) this.deck.discard(mainCard); // 2) hraná karta navrch
        // Divoký západ – Lee Van Kliff: paměť poslední hnědé karty. Opakuje se EFEKT,
        // takže se cena („další karta") podruhé neplatí (Sciarra Q29); u Odstřelovače
        // (Fistful) si paměť bere i barvu druhé karty Bang! kvůli Apache Kidovi.
        this._markBrownPlayed(playerIdx, mainCard, { deEffect: effect, extraSuit: extraCard?.suit });

        this.pendingDiscardAnother = null;
        this.checkSuzyLafayette(player);
        this._dispatchDiscardExtraEffect(playerIdx, effect, target, mainCard?.name, { main: mainCard, extra: extraCard });
    },

    // `mainName` = jméno hrané karty (Springfield/Tequila/…) – jen pro UI popisky.
    // `cards` = obě právě odhozené karty; potřebuje je jen Odstřelovač (Fistful), který
    // se skládá ze dvou karet Bang! a musí u nich znát barvu (Apache Kid).
    _dispatchDiscardExtraEffect(playerIdx, effect, target, mainName = null, cards = {}) {
        const player = this.players[playerIdx];
        if (effect === 'heal_self_2') {
            // Whisky: +2 sobě (do maxima). Přes _heal: mrtvý se neléčí, duch (Město duchů) ano.
            this._heal(player, 2);
            this.phase = "PLAY";
            this._processSpecialQueue();
        } else if (effect === 'heal_any') {
            // Tequila: +1 zvolenému hráči. Je to efekt „vyléčit život", ne Pivo → i
            // Tequila Joe dostane jen +1 jako kdokoli jiný.
            const t = this.players[target?.targetIdx];
            this._heal(t, 1);
            this.phase = "PLAY";
            this._processSpecialQueue();
        } else if (effect === 'bang_any') {
            // Springfield: bang-efekt na zvoleného hráče (bez omezení vzdálenosti/limitu).
            const targetIdx = target?.targetIdx;
            const t = this.players[targetIdx];
            if (!t || t.health <= 0 || targetIdx === playerIdx) {
                this.phase = "PLAY";
                this._processSpecialQueue();
                return;
            }
            this.players[playerIdx].stats.bangsFired++;
            this.currentAttacker = playerIdx;
            // Ms. Abigail: Springfield J–A smí ignorovat (vos.adAbby, logic/armed.js).
            this._beginBangResolution(playerIdx, targetIdx, true, mainName, null, null,
                                      this._adAbbyVos(this._gtrCardVos(null, cards.main), cards.main)); // isEffect = true
            this._processSpecialQueue();
        } else if (effect === 'steal_any') {
            // Ragtime: ukradni konkrétní kartu zvoleného hráče (Panika bez vzdálenosti).
            // Cíl karty už znám z target → vyřeš rovnou přes společnou resolveCardSelection.
            const targetIdx = target?.targetIdx;
            const t = this.players[targetIdx];
            if (!t || !isInPlay(t) || !this._hasAnyCard(t) || (targetIdx === playerIdx && target.area === 'hand')) {
                this.phase = "PLAY";
                this._processSpecialQueue();
                return;
            }
            // Údolí stínů – cíl se smí vyhnout Útěkem / Mickem (F6); oblast je zvolená
            // předem, takže se po odmítnutí rovnou vyřeší (`pick`).
            this._enterTargetSelection(
                { attackerIdx: playerIdx, targetIdx, sourceCardType: CardType.PANIC, ignoreDistance: true },
                { evade: mainName || 'Ragtime', pick: { area: target.area, boardIdx: target.boardIdx },
                  card: cards.main || null });
        } else if (effect === 'sniper') {
            // Fistful – Odstřelovač: obě karty Bang! jsou zaplacené → útok, který jde
            // odrazit jen dvěma kartami Vedle! (viz _sniperAttack v logic/fistful.js).
            this._sniperAttack(playerIdx, target?.targetIdx, cards.main, cards.extra);
        } else if (effect === 'brawl') {
            // Rvačka: teprve teď (po zaplacení) si hráč vybírá po směru komu a co zahodí.
            this._startBrawl(playerIdx);
        } else {
            this.phase = "PLAY";
            this._processSpecialQueue();
        }
    },

    // Rvačka: každý ostatní živý hráč s kartou odhodí 1 kartu, kterou vybere útočník.
    // Pořadí po směru hodinových ručiček počínaje hráčem po levici útočníka (idx+1).
    _startBrawl(attackerIdx) {
        this.brawlAttackerIdx = attackerIdx;
        const n = this.players.length;
        const order = [];
        const ex = this._blazeTake();   // Velká vlaková loupež – Sgt. Blaze: jednoho vyjme
        for (let k = 1; k < n; k++) {
            const idx = (attackerIdx + k) % n;
            if (idx === ex) continue;
            if (isInPlay(this.players[idx]) && this._hasAnyCard(this.players[idx])) order.push(idx);
        }
        this.brawlQueue = order;
        this._advanceBrawl();
    },

    _advanceBrawl() {
        while (this.brawlQueue && this.brawlQueue.length > 0) {
            const targetIdx = this.brawlQueue.shift();
            const t = this.players[targetIdx];
            if (isInPlay(t) && this._hasAnyCard(t)) {
                this.pendingSelection = {
                    attackerIdx: this.brawlAttackerIdx,
                    targetIdx,
                    sourceCardType: CardType.CAT_BALOU,
                    ignoreDistance: true,
                    isBrawl: true,
                };
                this.phase = "SELECTING_TARGET_CARD";
                return;
            }
        }
        // Fronta prázdná → konec Rvačky.
        this.brawlQueue = null;
        this.brawlAttackerIdx = null;
        this.phase = "PLAY";
        this._processSpecialQueue();
    },

    _hasAnyCard(p) {
        return p.hand.length > 0 ||
            (p.weapon && p.weapon.id !== -1) ||
            (p.board && p.board.length > 0);
    },

    // ── Zelené karty: aktivace ze stolu ve svém tahu ────────────────────────────
    // Vedle!-zelené (activate 'miss') se ve svém tahu NEaktivují – jen jako reakce
    // (viz handleResponse s boardCardId). Ostatní se odhodí a spustí efekt.
    activateGreenCard(playerIdx, cardId, target) {
        if (this.phase !== "PLAY") return;
        if (this.currentPlayerIndex !== playerIdx) return;
        const player = this.players[playerIdx];
        if (!player) return;
        const idx = player.board.findIndex(c => c.id === cardId);
        if (idx === -1) return;
        const card = player.board[idx];
        // Velká vlaková loupež: vagon „odhoď" jde stejnou cestou (klik na kartu na stole,
        // míření, výběr karty soupeře) – pravidla má vlastní (logic/trainRobbery.js).
        if (card.railcar) { this.gtrUseCar(playerIdx, cardId, target); return; }
        if (!card.green) return;
        if (card._playedTurn === this.turnId) return;   // nelze ve stejném tahu, kdy byla položena
        if (card.activate === 'miss') return;            // Vedle!-zelené jen jako reakce
        // Fistful – Právo západu: aktivace ze stolu se ruky netýká a bang-efekt zelené
        // limit karet Bang! nečerpá – vadit může jen to, co si hráč doléčí (Čutora) nebo
        // co mu do ruky přibude (Pony express, Krytý vůz, Derringer).
        if (this._lawLocked(playerIdx, null, {
            heal: card.activate === 'heal_self' ? 1 : 0,
            draws: (card.activate === 'draw_3' ? 3 : 0) +
                   (card.activate === 'steal_any' ? 1 : 0) + (card.draw || 0),
        })) return;
        if (this._boardDead()) return;                   // Fistful – Laso: karta na stole nemá efekt
        // High Noon – Želízka omezují jen karty hrané Z RUKY. Zelená karta už leží
        // ve hře (byla zahraná dřív), takže se její aktivace barvou neomezuje.

        const discardAndTrack = () => {
            player.board.splice(idx, 1);
            this.deck.discard(card);
            // Madam Zuzana (Divoký západ): aktivace ZE STOLU není zahrání karty – zelená
            // karta se zahrála už tehdy, když se vykládala z ruky (viz _trackCard).
            this._trackCard(playerIdx, card.type, { fromBoard: true });
        };

        // Bang-efekt zelené (Pepperbox/Puška na bizony/Nůž/Derringer/Houfnice).
        if (card.bangEffect) {
            if (card.range === 'mass') {                 // Houfnice = útok na všechny ostatní (Kulomet)
                discardAndTrack();
                this.currentAttacker = playerIdx;
                this.missesRequired = 1; this.missesPlayed = 0;
                this._massAttackSuit = this._effSuit(card);   // Apache Kid: kárová Houfnice ho míjí
                this._massAttackName = card.name;        // UI: ohrožuje tě Houfnice, ne Kulomet
                this._massAttackCardId = card.id;        // K zemi! si Houfnici smí vzít
                this._advanceMassAttack(playerIdx, playerIdx, CardType.GATLING, true);
                this._processSpecialQueue();
                return;
            }
            const targetIdx = target?.targetIdx;
            const t = this.players[targetIdx];
            let reach;
            if (card.range === 'any') reach = Infinity;
            else if (typeof card.range === 'number') reach = card.range;
            else reach = this._boardDead() ? 1 : (player.weapon?.range || player.weapon?.props?.range || 1);   // 'weapon' = dostřel zbraně
            // Pravidla umožňují vystřelit i sám na sebe (nelogické, ale legální) → na sebe
            // neplatí kontrola vzdálenosti. Na cizí cíl standardní dostřel.
            if (!t || t.health <= 0) return;
            if (targetIdx !== playerIdx && computeDistance(this, playerIdx, targetIdx) > reach) return;
            // Apache Kid: kárová bang-efekt zelená ho míjí (karta se přesto odhodí).
            if (this._apacheImmune(targetIdx, this._effSuit(card), playerIdx)) {
                discardAndTrack();
                this.phase = "PLAY";
                this._processSpecialQueue();
                return;
            }
            discardAndTrack();
            if (card.draw) { for (let k = 0; k < card.draw; k++) this.specialActionQueue.push({ type: 'UHYB_DRAW', playerIdx }); }
            player.stats.bangsFired++;
            this.currentAttacker = playerIdx;
            this._beginBangResolution(playerIdx, targetIdx, true, card.name, null, null,
                                      this._gtrCardVos(null, card)); // isEffect = true
            this._processSpecialQueue();
            return;
        }

        const eff = card.activate;
        if (eff === 'heal_self') {                       // Čutora – +1 sobě (efekt, ne Pivo)
            // Na plných životech (a mimo hru) se karta neaktivuje – neměla by co udělat.
            // Duch (Město duchů) ve hře je, takže se jím vyléčit může.
            if (!canHeal(player)) return;
            discardAndTrack();
            this._heal(player, 1);
            this.checkSuzyLafayette(player);
            this.phase = "PLAY";
            this._processSpecialQueue();
            return;
        }
        if (eff === 'draw_3') {                          // Pony express – lízni 3 (Wells Fargo)
            discardAndTrack();
            this.checkSuzyLafayette(player);
            this._setDrawPhase({ active: true, playerIdx, cardsNeeded: 3, cardsDrawn: 0, options: ['deck'], isStartOfTurn: false });
            this.phase = "DRAW";
            return;
        }
        if (eff === 'steal_any' || eff === 'discard_any') {   // Krytý vůz / Kankán – bez vzdálenosti
            const targetIdx = target?.targetIdx;
            const t = this.players[targetIdx];
            // Cílit lze i na sebe (vlastní karty na stole) – pravidla to umožňují.
            if (!t || !isInPlay(t) || !this._hasAnyCard(t) || !target?.area) return;
            // Na sebe: odhození zelené karty posune indexy mého stolu → cíl zapamatuj podle
            // ID a po odhození dopočítej znovu. Na samotnou aktivovanou kartu cílit nelze.
            let selfBoardId = null;
            if (targetIdx === playerIdx && target.area === 'board') {
                selfBoardId = t.board?.[target.boardIdx]?.id ?? null;
                if (selfBoardId == null || selfBoardId === card.id) return;
            }
            // Apache Kid: kárový Krytý vůz (9♦) ho míjí – karta se aktivuje naprázdno.
            if (this._apacheImmune(targetIdx, this._effSuit(card), playerIdx)) {
                discardAndTrack();
                this.checkSuzyLafayette(player);
                this.phase = "PLAY";
                this._processSpecialQueue();
                return;
            }
            discardAndTrack();
            this.checkSuzyLafayette(player);
            const boardIdx = selfBoardId != null ? t.board.findIndex(c => c.id === selfBoardId) : target.boardIdx;
            // Údolí stínů – cíl se smí vyhnout Útěkem / Mickem (F6); na sebe se nevyhýbá.
            this._enterTargetSelection({
                attackerIdx: playerIdx, targetIdx,
                sourceCardType: eff === 'steal_any' ? CardType.PANIC : CardType.CAT_BALOU,
                ignoreDistance: true,
            }, { evade: card.name, pick: { area: target.area, boardIdx } });
            return;
        }
    },
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = DodgeCityMixin;
} else {
    Object.assign(GameState.prototype, DodgeCityMixin);
}
})();
