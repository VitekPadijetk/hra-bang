// logic/characters.js — mixin GameState: speciální schopnosti postav a jejich
// fronta (Suzy Lafayette, Bart Cassidy, El Gringo, Sid Ketchum, Lucky Duke).
// `_processSpecialQueue`/`_resumeAfterSpecial` řídí frontu odložených schopností.
// Připojuje se na GameState.prototype. Viz „Mixin pattern" v CLAUDE.md.
(function () {
// Odložená líznutí po 1 kartě, která se při souběhu slévají do jedné fáze lízání
// (viz _processSpecialQueue). Hodnota = čím se líže, pro popisek čekání (core/pending.js).
const QUEUED_DRAW_LABEL = {
    BART_DRAW: 'Bart Cassidy',
    GEAR_BOOTS_DRAW: 'Boty',
    YTO_DRAW: 'Madam Yto',
    UHYB_DRAW: 'Úhyb',
};
// POKRAČOVÁNÍ PO FRONTĚ: kam se hra vrátí, až se dobere fronta odložených akcí. Drží ho
// jeden slot `_afterQueue` (null = nic, pak `_resumeAfterSpecial` obnoví přerušenou fázi).
// `rank` = priorita, kdyby se dvě pokračování srazila (nikdy se to nestalo – viz
// `_continueAfterQueue`); `method` = čím se pokračuje. Pojem viz GLOSSARY.md.
const AFTER_QUEUE = {
    // Fronta po smrti (dynamit, Herb Hunter, Vulture Sam, odchod ducha…) je dobraná →
    // teprve teď posuň tah.
    NEXT_TURN:  { rank: 0, method: 'nextTurn' },
    // Start tahu přerušilo něco, co přidalo do fronty líznutí (Pravé poledne, Pokrevní
    // bratři, Daltonové, Mrtvý muž, Ruská ruleta, zásah Fistfulu) → dokonči start tahu.
    BEGIN_TURN: { rank: 1, method: '_resumeBeginTurn' },
    // Youl Grinner: dávající si prázdnou rukou vysloužil líznutí (Suzy) → další v kolečku.
    GRINNER:    { rank: 2, method: '_advanceGrinner' },
    // Ruská ruleta: odhoz probudil Suzy / Molly Stark → další hráč v kolečku (Suzy do něj
    // nastupuje zase s kartou v ruce).
    ROULETTE:   { rank: 3, method: '_continueRoulette' },
    // Roubík: zásah za promluvení přidal líznutí (Bart Cassidy) → zpět do přerušené fáze.
    GAG:        { rank: 4, method: '_gagResume' },
    // Výbuch dynamitu: Bartova líznutí za ztracené životy jsou dobraná → kontrola Vězení
    // a fáze lízání.
    CHECKS:     { rank: 5, method: 'handleStartOfTurnChecks' },
    // Velká vlaková loupež – konečná: výstřel Ironhorse / šance vzít vagon přidaly do
    // fronty líznutí (Bart Cassidy, Suzy) → další krok krokovače konečné.
    GTR_EOTL:   { rank: 6, method: '_gtrResumeEotl' },
    // Velká vlaková loupež – Nejhledanější: zásah za ♠ přidal líznutí (Bart Cassidy) →
    // sejme další hráč. Vlaková loupež: výstřel doběhl → cíl rozhoduje o další kartě.
    GTR_WANTED:  { rank: 7, method: '_gtrWantedResume' },
    GTR_ROBBERY: { rank: 8, method: '_gtrRobberyResume' },
    // Expresní vůz: Suzy Lafayette s odhozenou rukou si lízne → teprve teď tah končí.
    GTR_EXPRESS: { rank: 9, method: '_gtrExpressEnd' },
};
const CharactersMixin = {
    checkSuzyLafayette(player) {
        if (player && hasAbility(player, "Suzy Lafayette") && player.hand.length === 0 && isInPlay(player)) {
            const playerIdx = this.players.findIndex(p => p === player);
            const alreadyInQueue = this.specialActionQueue.some(a => a.type === 'SUZY_DRAW' && a.playerIdx === playerIdx);
            const alreadyPending = this.pendingSuzyDraw && this.pendingSuzyDraw.playerIdx === playerIdx;
            if (playerIdx !== -1 && !alreadyInQueue && !alreadyPending) {
                this.specialActionQueue.push({ type: 'SUZY_DRAW', playerIdx: playerIdx });
            }
            return true;
        }
        return false;
    },

    suzyLafayetteDraw(playerIdx) {
        if (this.phase !== "SUZY_DRAW" || !this.pendingSuzyDraw) return;
        if (this.pendingSuzyDraw.playerIdx !== playerIdx) return;
        // Došlé OBĚ hromádky → draw() vrací null a do ruky by se dostala „karta", která
        // není karta (pravidla i klient by na ní spadly). Schopnost pak prostě nic nedá.
        const c = this.deck.draw();
        if (c) this.players[playerIdx].hand.push(c);
        this.pendingSuzyDraw = null;
        this._resumeAfterSpecial();
    },

    // ── Uncle Will (A Fistful of Cards) ─────────────────────────────────────────
    // „Jednou za svůj tah smí zahrát libovolnou kartu z ruky jako Hokynářství."
    // Karta se odhodí a z balíčku se rozdá každému ve hře, přesně jako po zahrání
    // opravdového Hokynářství (openStore). Soudce (Fistful) to neomezuje – nic se
    // nevykládá před hráče; Želízka (High Noon) ano, karta jde z ruky.
    //
    // Co schopnost pustí a čím se smí zaplatit, rozhodují sdílené predikáty
    // `willOffer`/`willPayOk` (core/playability.js) – týmiž se ptá klientské zvýraznění
    // i bot, takže se výčet nemůže rozejít (bug 68: Želízka odmítla kartu jiné barvy,
    // klik ale UI zamkl a hra zůstala stát).
    useUncleWill(playerIdx, cardIdx) {
        if (this.phase !== "PLAY" || playerIdx !== this.currentPlayerIndex) return false;
        const p = this.players[playerIdx];
        if (!p || !willOffer(this, p, playerIdx)) return false;
        const card = p.hand[cardIdx];
        if (!willPayOk(this, p, playerIdx, card)) return false;
        p._willUsedTurn = this.turnId;
        this.deck.discard(p.hand.splice(cardIdx, 1)[0]);
        this._trackCard(playerIdx, CardType.STORE);
        this.logEvent('special', { who: p.name, card: 'Uncle Will – hokynářství', taken: card.name });
        this.openStore();
        return true;
    },

    // ── Johnny Kisch (A Fistful of Cards) ───────────────────────────────────────
    // „Kdykoli vyloží kartu do hry, všechny ostatní vyložené karty se stejným jménem
    // se odhodí." Platí to u všech hráčů (i u něj samotného) a na výzbroj stejně jako
    // na modré/zelené karty. Volá se ze všech tří cest, kudy karta jde na stůl:
    // playBoardCard, větev WEAPON v playCard a Vězení v playSpecialCard (logic/play.js).
    //
    // `justPlayed` = právě položená karta, která se odhodit NESMÍ. Odhozený Dynamit
    // nevybuchne a odhozené Vězení hráče osvobodí – obojí je záměr (karta prostě
    // opouští hru). Animaci dohraje server podle `_johnnyPurgeAnim` (server/anim.js).
    _johnnyKischPurge(ownerIdx, cardName, justPlayed) {
        const owner = this.players[ownerIdx];
        if (!owner || !hasAbility(owner, "Johnny Kisch") || !cardName) return;
        const removed = [];
        this.players.forEach((p, i) => {
            if (p.weapon && p.weapon.id !== -1 && p.weapon.name === cardName && p.weapon !== justPlayed) {
                removed.push({ playerIdx: i, boardIdx: 0, cardId: p.weapon.id });
                this.deck.discard(p.weapon);
                p.weapon = { id: -1, name: "Colt .45", type: CardType.WEAPON, props: { range: 1 } };
            }
            for (let k = (p.board || []).length - 1; k >= 0; k--) {
                const c = p.board[k];
                if (c.name !== cardName || c === justPlayed) continue;
                // Vizuální slot: 0 = výzbroj, 1+k = k-tá karta na stole (stejná konvence
                // jako u Rvačky/Paniky – klient podle ní najde, odkud karta letí).
                removed.push({ playerIdx: i, boardIdx: 1 + k, cardId: c.id });
                p.board.splice(k, 1);
                this.deck.discard(c);
            }
        });
        if (!removed.length) return;
        this._johnnyPurgeAnim = (this._johnnyPurgeAnim || []).concat(removed);
        this.logEvent('special', { who: owner.name, card: 'Johnny Kisch', taken: cardName, count: removed.length });
    },

    // ── Claus "The Saint" (A Fistful of Cards) ──────────────────────────────────
    // Odkryté karty leží v řadě uprostřed stolu (viz startClausDraw v logic/draw.js)
    // a rozdělují se klikáním: nejdřív si Claus vezme `keep` karet pro sebe, pak dá po
    // jedné každému dalšímu hráči ve frontě (po směru od sebe).
    //
    // Kdo je zrovna na řadě, drží `clausState.toIdx` – přímo ve stavu, aby si to klient
    // (zvýrazněná postava příjemce) ani bot nemuseli dopočítávat. `null` = rozděleno.
    _clausAdvance() {
        const cs = this.clausState;
        if (!cs) return;
        cs.toIdx = cs.taken < cs.keep ? this.currentPlayerIndex
                 : (cs.queue.length ? cs.queue[0] : null);
    },

    // Klik na jednu z odkrytých karet: putuje tomu, kdo je právě na řadě (cs.toIdx).
    clausPick(revealIdx) {
        if (this.phase !== "CLAUS_GIVE" || !this.clausState) return false;
        const cs = this.clausState;
        const card = cs.revealed[revealIdx];
        if (!card || cs.picked.includes(revealIdx)) return false;
        const to = this.players[cs.toIdx];
        if (!to) return false;
        cs.picked.push(revealIdx);
        to.hand.push(card);
        if (cs.toIdx === this.currentPlayerIndex) {
            cs.taken++;
            // Fistful – Právo západu: vynucená je druhá karta, kterou si Claus NECHÁ
            // (rozdané se nepočítají – do jeho ruky nikdy nedošly), a to v pořadí
            // BALÍČKU, ne v pořadí klikání (FAQ Q12). Rozhodne se proto až po jeho
            // posledním výběru: `picked` má na začátku právě ty jeho.
            if (cs.taken >= cs.keep) this._lawMarkFromRow(to, cs.revealed, cs.picked.slice(0, cs.keep));
        } else {
            cs.queue.shift();
            this.logEvent('special', { who: this.getCurrentPlayer().name,
                                       card: 'Claus the Saint – dává kartu', target: to.name });
        }
        this._clausAdvance();
        if (cs.toIdx !== null) return true;
        // Rozděleno – fáze lízání končí klasickou cestou (fronta odložených akcí,
        // volba barvy pro Želízka).
        this.clausState = null;
        this._finishDraw();
        return true;
    },

    // ── Pravidlo „nejdřív doběhne efekt zahrané karty" ──────────────────────────
    // FAQ: „Musíte počkat na dokončení efektu naposledy zahrané karty, než budete moci
    // použít speciální schopnost své postavy nebo zahrát další kartu." U Suzy Lafayette
    // se proto prázdná ruka posuzuje AŽ POTOM: líznutí z Úhybu/Bible i ukradená karta
    // (Panika/Ragtime) jsou pořád součást té zahrané karty – po nich prázdnou ruku nemá
    // a schopnost se vůbec nespustí. Naopak schopnost platí DŘÍV než odměna za banditu
    // a než krádež El Gringa (ten jí tedy sebere právě líznutou kartu – přímo v pravidlech).

    // Vyhoď z fronty líznutí, které mezitím přestalo platit (karty už dostala / je mimo hru).
    _pruneSuzyQueue() {
        // Divoký západ – John Pain: sejmutá karta se mu do ruky přesune teprve tady,
        // tedy až doběhl efekt, kvůli kterému se snímalo (poznámka na kartě). Je to
        // zároveň jediné místo, kde se to smí stát: kdo se rozhoduje podle DÉLKY fronty
        // (viz „Pokračování po frontě" v CLAUDE.md), musí po pročištění dostat frontu,
        // ve které je jen to, co _processSpecialQueue opravdu rozeběhne.
        this._drainJohnPain();
        for (let i = this.specialActionQueue.length - 1; i >= 0; i--) {
            const a = this.specialActionQueue[i];
            // Zlatá horečka – Boty: líznutí za ztracený život. Hráč mezitím mohl ze hry
            // odejít (Teren Kill, zásah dobraný až za frontou) a fáze BOOTS_DRAW čeká na
            // KLIK jeho majitele – u mrtvého by na ni nikdo neklikl a hra by uvázla.
            if (a.type === 'GEAR_BOOTS_DRAW') {
                if (!isInPlay(this.players[a.playerIdx])) this.specialActionQueue.splice(i, 1);
                continue;
            }
            // Zlatá horečka – Madam Yto: líznutí za cizí Pivo. Ze stejného důvodu jako
            // Boty: fáze YTO_DRAW čeká na klik své majitelky, a ta mezitím mohla odejít
            // ze hry (Pivo se hraje i uprostřed útoku, který ji vyřadil).
            if (a.type === 'YTO_DRAW') {
                if (!isInPlay(this.players[a.playerIdx])) this.specialActionQueue.splice(i, 1);
                continue;
            }
            // Údolí stínů – Brokovnice: zasažený odhazuje kartu „pokud nějakou má". Zásah ho
            // mohl vyřadit (pak mu karty uklidila smrt) a ruku mohl vyprázdnit i jiný
            // efekt – fáze SHOTGUN_DISCARD by pak čekala na klik, který nikdo neudělá.
            if (a.type === 'SHOTGUN_DISCARD') {
                const t = this.players[a.playerIdx];
                if (!isInPlay(t) || !t.hand.length) this.specialActionQueue.splice(i, 1);
                continue;
            }
            // Údolí stínů – Limonádový Jim: nabídka čeká na jeho rozhodnutí. Mezitím mohl
            // odejít ze hry, doléčit se (Pivo zahrál on sám jako záchranu, Saloon…) nebo
            // přijít o karty – pak by nabídka neměla smysl a čekala by zbytečně.
            if (a.type === 'LEMONADE_OFFER') {
                if (!lemonadeEligible(this.players[a.playerIdx])) this.specialActionQueue.splice(i, 1);
                continue;
            }
            // Ozbrojení a nebezpeční – rozmístění žetonů: fáze AD_PLACE čeká na klik hráče,
            // takže se zakládá, jen když je kam žeton dát (hráč je ve hře, má kartu nebo
            // postavu pod stropem a v zásobě něco je). Jinak by nebylo na co kliknout.
            if (a.type === 'AD_PLACE') {
                if (adPlaceTargets(this, a.playerIdx).length === 0) this.specialActionQueue.splice(i, 1);
                continue;
            }
            // Ozbrojení a nebezpeční – zásahy výbuchu Bomby: fáze čeká na klik oběti, ta
            // mezitím mohla odejít ze hry (jiný zásah z téže akce).
            // Velká vlaková loupež – sejmutí Kaktusu (+1 život) a Revolveru s nožem (zpět do
            // ruky): bez smyslu, když hráč odešel ze hry, je na plných životech (Kaktus) nebo
            // Revolver už v odhozu neleží – CHECK_DRAW by čekalo na zbytečný klik.
            if (a.type === 'GTR_CACTUS' || a.type === 'GTR_KNIFE') {
                if (!this._gtrCheckValid(a)) this.specialActionQueue.splice(i, 1);
                continue;
            }
            // …a Shade O'Connor: reagovat jde jen s kartou v ruce a mimo svůj tah.
            if (a.type === 'GTR_SHADE') {
                if (!this._gtrShadeValid(a)) this.specialActionQueue.splice(i, 1);
                continue;
            }
            if (a.type === 'AD_BOMB_BLAST') {
                const t = this.players[a.playerIdx];
                if (!isInPlay(t) || isVosGhost(t)) this.specialActionQueue.splice(i, 1);
                continue;
            }
            // Ozbrojení a nebezpeční – sejmutí Julie Cutter: fáze CHECK_DRAW čeká na její
            // klik a výstřel míří na útočníka. Odešel-li kdokoli z nich ze hry (nebo Julie
            // přišla o schopnost – Nová identita), nemá se proč snímat.
            // Ozbrojení a nebezpeční – okno Al Preachera: čeká na jeho rozhodnutí, takže se
            // otevře, jen když pořád platí (je ve hře se schopností, má z čeho zaplatit 2 ⛁
            // – mezitím mohl žetony utratit – a je co líznout).
            if (a.type === 'AD_AL_OFFER') {
                if (!adAlOk(this, a.playerIdx, a.fromIdx) || !this._adCanDraw()) this.specialActionQueue.splice(i, 1);
                continue;
            }
            if (a.type === 'AD_JULIE_CHECK') {
                const j = this.players[a.playerIdx];
                if (!isInPlay(j) || !isInPlay(this.players[a.attackerIdx]) || !hasAbility(j, 'Julie Cutter')) {
                    this.specialActionQueue.splice(i, 1);
                }
                continue;
            }
            if (a.type !== 'SUZY_DRAW') continue;
            const p = this.players[a.playerIdx];
            if (!p || !isInPlay(p) || p.hand.length > 0) this.specialActionQueue.splice(i, 1);
        }
    },

    // Vrací `true`, když se z fronty něco rozeběhlo (nebo běží lízání) – tedy když hra
    // pokračuje sama a volající nemá sahat na fázi. `false` = fronta nic nespustila.
    _processSpecialQueue() {
        // Údolí stínů – kolečko voleb (Divoká banda, Tornádo, Poker) je jeden efekt: dokud
        // nevolil poslední, nic z fronty se nespouští (Suzy Lafayette si lízne až po
        // přesunu karet). Kolečko si frontu zavolá samo, až doběhne. `true` = hra pokračuje
        // sama, volající nemá sahat na fázi.
        if (this.pendingVosRound) return true;
        // Údolí stínů – okno úniku (Útěk / Mick Defender): efekt zahrané karty ještě
        // nedoběhl, takže fronta stojí taky. vosEvade si ji zavolá samo.
        if (this.pendingEvade) return true;
        // Údolí stínů – okno záchrany (Obětavý skok, F8): zásah se ještě nevyhodnotil
        // a vosSave si ho po rozhodnutí dohraje samo. Volba odměny je taky rozdělaná.
        if (this.pendingSave || this.pendingSaveReward) return true;
        // Ozbrojení a nebezpeční – okno Al Preachera je samo položka fronty: dokud
        // nerozhodl, nic dalšího se nespouští (adAl si frontu zavolá samo).
        if (this.pendingAdAl) return true;
        // Velká vlaková loupež – konečná čeká, jestli si hráč na tahu vezme vagon: fronta
        // počká (krokovač konečné si ji dobere sám, _gtrEotlQueueThen / _gtrEotlReturn).
        if (this.pendingGtrEotl && (this.phase === 'GTR_EOTL_TAKE' || this.phase === 'GTR_BLAZE')) return true;
        this._pruneSuzyQueue();
        // Údolí stínů – Henry Block (F7): výstřel na zloděje doběhl, takže se dokončí
        // pozastavená akce (krádež / odhoz). Je to pořád efekt zahrané karty, proto jde
        // PŘED frontu – schopnosti, které výstřel spustil (Bart Cassidy, El Gringo), počkají.
        if (this._vosSuspended && this._henryResume()) return true;
        // Údolí stínů – Duch: efekt doběhl a fronta je prázdná, takže je klid uklidit po
        // Duchovi, kterému karta Duch zmizela ze stolu (_vosGhostSettle). Odešel-li hráč
        // na tahu, tah se tím posunul – volající na fázi sahat nesmí.
        if (this.specialActionQueue.length === 0 && this._vosGhostSettle()) return true;
        // Divoký západ – Roubík: odložená pokuta za promluvení do chatu se nasazuje na
        // nejbližším místě, kde smí přerušit, a tohle je ono (_drainGag si to ověřuje
        // sám). Nasadí-li se, čeká hra na klik – vrací se `true`, aby volající na fázi
        // nesahal, přesně jako když se z fronty rozeběhne schopnost.
        if (this.specialActionQueue.length === 0 && this._drainGag()) return true;
        // Údolí stínů – fronta výstřelů (Opětovná palba, Roztříštěná kulka, Evelyn):
        // efekt doběhl a fronta je prázdná, takže je řada na odloženém výstřelu.
        if (this.specialActionQueue.length === 0 && this._drainVosShots()) return true;
        if (this.specialActionQueue.length === 0) return false;

        // Neber další akci z fronty, když právě běží líznutí (běžné, Dostavník/Wells Fargo
        // i kill-reward). Jinak by se rozpracovaný drawPhaseState přepsal a hra uvázla ve
        // fázi DRAW s active=false (typicky 2 kill-rewardy z jedné smrti u hromadného útoku:
        // Herb Hunter + odměna za banditu). Po dokončení líznutí frontu dobere _resumeAfterSpecial
        // / _finishDraw (ty aktivní draw nastaví na false PŘED voláním, takže tenhle guard pustí).
        if (this.phase === "DRAW" && this.drawPhaseState?.active) return true;

        // (Fáze, které samy patří frontě, se jako „přerušená" nepamatují – po jejich konci
        // by se hra vrátila do fáze, na kterou už nic nečeká. Říká to descriptor fáze:
        // `queueOwned` v registru fází, core/phases.js.)
        if (!phaseDescriptor(this.phase)?.queueOwned) {
            this.interruptedPhase = this.phase;
        }

        const action = this.specialActionQueue.shift();
        // Víc líznutí po jedné kartě za sebou pro téhož hráče (Bart Cassidy za každý
        // život z dynamitu, Bart + Boty za jeden zásah, Madam Yto za víc Piv, Úhyb…)
        // se slévá do JEDNÉ fáze lízání na N karet – jde naklikat rychle za sebou jako
        // fáze 1, místo „klik, čekej na stav, klik". Bere se jen souvislý úsek ze
        // začátku fronty, takže se pořadí vůči ostatním akcím nemění. Suzy Lafayette
        // se neslévá: prázdná ruka se posuzuje až PO ostatních líznutích (_pruneSuzyQueue).
        // Fáze končí cestou kill-rewardu (_finishDraw → návrat do přerušené fáze).
        // Štítek líznutí je `label` položky (Pokladna, Jimmy Texas, Manuelita…), jinak
        // podle druhu.
        if (QUEUED_DRAW_LABEL[action.type]) {
            const kinds = [action];
            while (this.specialActionQueue.length && QUEUED_DRAW_LABEL[this.specialActionQueue[0].type]
                   && this.specialActionQueue[0].playerIdx === action.playerIdx) {
                kinds.push(this.specialActionQueue.shift());
            }
            if (kinds.length > 1) {
                this._setDrawPhase({
                    active: true, playerIdx: action.playerIdx,
                    cardsNeeded: kinds.length, cardsDrawn: 0,
                    options: ['deck'], isStartOfTurn: false,
                    isKillReward: true,
                    queuedDraw: [...new Set(kinds.map(a => a.label || QUEUED_DRAW_LABEL[a.type]))],
                });
                this.phase = "DRAW";
                return true;
            }
        }
        if (action.type === 'BART_DRAW') {
            this.pendingBartDraw = { playerIdx: action.playerIdx };
            this.phase = "BART_DRAW";
        } else if (action.type === 'GEAR_BOOTS_DRAW') {
            // Zlatá horečka – Boty: líznutí za ztracený život. Vlastní fáze (ne
            // recyklovaný BART_DRAW), aby log i klientské zvýraznění řekly příčinu.
            this.pendingBootsDraw = { playerIdx: action.playerIdx };
            this.phase = "BOOTS_DRAW";
        } else if (action.type === 'YTO_DRAW') {
            // Zlatá horečka – Madam Yto: líznutí za zahrané Pivo. Vlastní fáze ze stejného
            // důvodu jako u Bot – ať log i klientské zvýraznění řeknou správnou příčinu.
            this.pendingYtoDraw = { playerIdx: action.playerIdx };
            this.phase = "YTO_DRAW";
        } else if (action.type === 'EL_GRINGO_STEAL') {
            this.pendingElGringoSteal = { playerIdx: action.playerIdx, attackerIdx: action.attackerIdx };
            this.phase = "EL_GRINGO_STEAL";
        } else if (action.type === 'SUZY_DRAW') {
            this.pendingSuzyDraw = { playerIdx: action.playerIdx };
            this.phase = "SUZY_DRAW";
        } else if (action.type === 'UHYB_DRAW') {
            // `label` = čím se líže, když to není Úhyb (Pokladna – Velká vlaková loupež).
            this.pendingUhybDraw = { playerIdx: action.playerIdx, ...(action.label ? { label: action.label } : {}) };
            this.phase = "UHYB_DRAW";
        } else if (action.type === 'TEREN_CHECK') {
            // Divoký západ – Teren Kill: sejmutí na vyřazení. Jde stejnou cestou jako
            // Vendeta (CHECK_DRAW → CHECKING → _applyCheckResult), takže se zdarma veze
            // Lucky Duke, John Pain, klientská cinematika i větev bota.
            this.pendingCheckDraw = {
                active: true, playerIdx: action.playerIdx,
                dynamiteIdx: null, jailIdx: null, reason: 'TEREN_KILL'
            };
            this.phase = "CHECK_DRAW";
        } else if (action.type === 'SHOTGUN_DISCARD') {
            // Údolí stínů – Brokovnice: zasažený odhodí kartu dle své volby (logic/valley.js).
            this.pendingShotgun = { playerIdx: action.playerIdx, attackerIdx: action.attackerIdx,
                                   ...(action.label ? { label: action.label } : {}) };
            this.phase = "SHOTGUN_DISCARD";
        } else if (action.type === 'LEMONADE_OFFER') {
            // Údolí stínů – Limonádový Jim: odhodí kartu za +1 život, nebo odmítne
            // (lemonadeChoice, logic/valley.js).
            this.pendingLemonade = { playerIdx: action.playerIdx, beerByIdx: action.beerByIdx };
            this.phase = "LEMONADE_OFFER";
        } else if (action.type === 'AD_PLACE') {
            // Ozbrojení a nebezpeční: rozmístění žetonů (modrá karta, Nabíjení). Že je kam,
            // zaručilo pročištění fronty výš (_pruneSuzyQueue).
            this._adStartPlace(action.playerIdx, action.n, action.reason);
        } else if (action.type === 'AD_BOMB_BLAST') {
            // Ozbrojení a nebezpeční – Bomba vybuchla cizí rukou (Rez, Frankie Canton):
            // 2 klikané zásahy bez útočníka, pak zpátky do PLAY (resume 'QUEUE').
            this.pendingDynamiteDamage = { playerIdx: action.playerIdx, hitsLeft: AD_BOMB_DAMAGE,
                                           source: 'AD_BOMB', resume: 'QUEUE' };
            this.phase = "DYNAMITE_DAMAGE";
        } else if (action.type === 'AD_AL_OFFER') {
            // Ozbrojení a nebezpeční – Al Preacher: zaplatí 2 ⛁ a lízne, nebo ne (adAl,
            // logic/armed.js). Že může, zaručilo pročištění fronty výš.
            this.pendingAdAl = { playerIdx: action.playerIdx, fromIdx: action.fromIdx, cardName: action.cardName };
            this.phase = "AD_AL_OFFER";
        } else if (action.type === 'AD_JULIE_CHECK') {
            // Ozbrojení a nebezpeční – Julie Cutter: sejmutí za zranění (vzor TEREN_CHECK).
            this.pendingCheckDraw = {
                active: true, playerIdx: action.playerIdx,
                dynamiteIdx: null, jailIdx: null, reason: 'AD_JULIE',
                adJulie: { attackerIdx: action.attackerIdx },
            };
            this.phase = "CHECK_DRAW";
        } else if (action.type === 'GTR_GHOST_GIVE') {
            // Velká vlaková loupež – šerif získal Vagon duchů, vyloží ho před jiného hráče.
            if (!this._gtrGhostGiveStart(action)) return this._processSpecialQueue();
        } else if (action.type === 'GTR_SHADE') {
            // Velká vlaková loupež – Shade O'Connor: vlak se posunul mimo jeho tah.
            this._gtrShadeStart(action);
        } else if (action.type === 'GTR_CACTUS' || action.type === 'GTR_KNIFE') {
            // Velká vlaková loupež – sejmutí Kaktusu / Revolveru s nožem (vzor TEREN_CHECK;
            // že má smysl, zaručilo pročištění fronty výš).
            this._gtrCheckStart(action);
        } else if (action.type === 'VULTURE_SPLIT') {
            this._nextVultureSplitPick();
        } else if (action.type === 'KILL_REWARD') {
            this._setDrawPhase({
                active: true, playerIdx: action.playerIdx,
                cardsNeeded: action.cardsNeeded, cardsDrawn: 0,
                options: ['deck'], isStartOfTurn: false,
                isKillReward: true,
                // Popisek čekání („Odměna – líže 1 kartu"), když líznutí nese důvod.
                ...(action.label ? { queuedDraw: [action.label] } : {})
            });
            this.phase = "DRAW";
        }
        return true;
    },

    // ── Pokračování po frontě ─────────────────────────────────────────────────
    // Slot `_afterQueue` se nastavuje, ptá se a ruší JEN přes tyhle metody.
    _continueAfterQueue(kind) {
        if (!AFTER_QUEUE[kind]) { console.error(`_continueAfterQueue: neznámé pokračování '${kind}'`); return; }
        const cur = this._afterQueue;
        if (cur && cur !== kind) {
            // Dvě pokračování naráz se nikdy nesešla (zátěž botů hlídá `_afterQueueClash`).
            // Kdyby přece: výjimka by shodila celý server, takže vyhraje důležitější
            // a srážka se zapíše.
            this._afterQueueClash = (this._afterQueueClash || 0) + 1;
            console.error(`pokračování po frontě: srážka ${cur} × ${kind}`);
            if (AFTER_QUEUE[kind].rank >= AFTER_QUEUE[cur].rank) return;
        }
        this._afterQueue = kind;
    },

    // Čeká něco na dobrání fronty? (Pak se do hry nesmí vkládat nic dalšího.)
    _afterQueuePending() {
        return !!this._afterQueue;
    },

    // Zruší naplánované pokračování, je-li některého z daných druhů (Teren Kill: hráč na
    // tahu je vyřazený, start tahu se mu nedotáčí).
    _cancelAfterQueue(...kinds) {
        if (kinds.includes(this._afterQueue)) this._afterQueue = null;
    },

    // Pokračuj daným druhem hned (bez čekání na frontu) – klikané zásahy (logic/combat.js).
    _runAfterQueue(kind) {
        this[AFTER_QUEUE[kind].method]();
    },

    _resumeAfterSpecial() {
        // Řídí se tím, jestli se z fronty něco rozeběhlo – ne její délkou: _pruneSuzyQueue
        // z ní může všechno vyházet (Suzy si mezitím kartu vzala z Úhybu) a hra by pak
        // zůstala viset ve fázi právě dokončené schopnosti (UHYB_DRAW) bez obnovení fáze.
        if (this._processSpecialQueue()) {
            return;
        } else if (this._afterQueue) {
            // Fronta je dobraná → pokračuj tam, kam si to volající naplánoval (AFTER_QUEUE).
            const kind = this._afterQueue;
            this._afterQueue = null;
            this.interruptedPhase = null;
            if (!this.winner) this._runAfterQueue(kind);
        } else {
            this.phase = this.interruptedPhase || "PLAY";
            this.interruptedPhase = null;
            // Divoký západ – Zuřivá Doroty: efekt poručené karty doběhl včetně fronty,
            // takže se vypůjčené sedadlo vrací jeho majiteli (viz `_dorothySettle`).
            this._dorothySettle();
            // Údolí stínů – Henry Block: akce čekala, až fronta rozhodne o zlodějově
            // vyřazení (Teren Kill) – výš se _processSpecialQueue ptal ještě ve fázi
            // právě dokončené schopnosti, teprve teď je zase PLAY.
            if (this._vosSuspended && this._henryResume()) return;
            // Údolí stínů – Duch: úklid po odchodu (viz _processSpecialQueue).
            if (this._vosGhostSettle()) return;
            // Divoký západ – Roubík: fáze je obnovená a nic neběží, takže je teprve TEĎ
            // místo na odloženou pokutu (výš se _processSpecialQueue ptal ještě ve fázi
            // právě dokončené schopnosti). Nasadí se klikaný zásah a hra čeká na klik.
            // Údolí stínů: totéž platí pro odložený výstřel (fronta výstřelů).
            if (!this.gagFlush()) this._drainVosShots();
        }
    },

    // ── Dělení karet mezi víc Vulture Samů ──────────────────────────────────────
    // Nastane, když má schopnost Vulture Sama zároveň víc hráčů (Vulture Sam + Vera
    // Custer, která ho kopíruje). Pravidlo: karty mrtvého si rozdělí – první si bere
    // ten, kdo je za mrtvým první po směru hodinových ručiček, pak druhý, a tak dál,
    // dokud karty nedojdou. Každý výběr je „stylem Panika": z ruky náhodná karta,
    // ze stolu konkrétní. Technicky se recykluje pendingSelection / SELECTING_TARGET_CARD,
    // takže klik klienta, bot i guard fungují beze změny (viz resolveCardSelection).

    // Kolik karet mrtvému ještě zbývá k rozebrání.
    _vultureSplitLeft() {
        const vs = this.pendingVultureSplit;
        const d = vs ? this.players[vs.deadIdx] : null;
        if (!d) return 0;
        return d.hand.length + d.board.length + ((d.weapon && d.weapon.id !== -1) ? 1 : 0);
    },

    // Připraví výběr pro Sama, který je na řadě. Když už není co brát (nebo nezbyl
    // žádný živý Sam), dělení skončí.
    _nextVultureSplitPick() {
        const vs = this.pendingVultureSplit;
        if (!vs) { this._resumeAfterSpecial(); return; }
        if (this._vultureSplitLeft() <= 0) { this._finishVultureSplit(); return; }
        let tries = 0;
        while (tries < vs.pickers.length && !isInPlay(this.players[vs.pickers[vs.next]])) {
            vs.next = (vs.next + 1) % vs.pickers.length;
            tries++;
        }
        if (tries >= vs.pickers.length) { this._finishVultureSplit(); return; }
        this.pendingSelection = {
            attackerIdx: vs.pickers[vs.next],
            targetIdx: vs.deadIdx,
            sourceCardType: CardType.PANIC,
            ignoreDistance: true,
            isVultureSplit: true
        };
        this.phase = "SELECTING_TARGET_CARD";
    },

    // Po každém vzetí karty: na řadu jde další Sam (nebo dělení skončí).
    _advanceVultureSplit() {
        const vs = this.pendingVultureSplit;
        if (!vs) { this._resumeAfterSpecial(); return; }
        vs.next = (vs.next + 1) % vs.pickers.length;
        this._nextVultureSplitPick();
    },

    // Konec dělení: cokoli by u mrtvého zbylo (nemělo by nic) padá do odhozu, jeho
    // místo se uklidí jako u běžné smrti a hra pokračuje frontou (odměna za banditu…).
    // _pendingDeathReveal říká serveru, že teď má dohrát cinematiku vyřazení (odhalení role).
    _finishVultureSplit() {
        const vs = this.pendingVultureSplit;
        this.pendingVultureSplit = null;
        this.pendingSelection = null;
        if (vs) {
            const d = this.players[vs.deadIdx];
            if (d) {
                const w = (d.weapon && d.weapon.id !== -1) ? [d.weapon] : [];
                this.deck.discard(...d.hand, ...d.board, ...w);
                d.hand = [];
                d.board = [];
                d.weapon = { id: -1, name: "Colt .45", type: CardType.WEAPON, props: { range: 1 } };
            }
            // High Noon – Město duchů: duch při odchodu ze hry roli neodhaluje (zná ji
            // celý stůl už od jeho vyřazení), takže se dohrávka cinematiky nespouští.
            if (!vs.isGhost) this._pendingDeathReveal = vs.deadIdx;
            // Šerif (jeden ze Samů) zabil pomocníka: karty dostal, teď přijde o všechny.
            if (vs.penalty) this._sheriffPenalty(vs.penalty.playerIdx);
        }
        // Obnov fázi PŘED resume: `_processSpecialQueue` si při vytažení další odložené
        // akce (typicky odměny za banditu) uloží AKTUÁLNÍ fázi jako `interruptedPhase` a
        // po dobrání se do ní vrátí. Bez tohohle by si zapamatoval přechodné
        // "SELECTING_TARGET_CARD" – jenže `pendingSelection` je už null, takže by hra
        // po líznutí 3 karet uvázla ve fázi, kde na nikoho nečeká (nešlo by hrát dál).
        this.phase = this.interruptedPhase || "PLAY";
        this._resumeAfterSpecial();
    },

    bartCassidyDraw(playerIdx) {
        if (this.phase !== "BART_DRAW" || !this.pendingBartDraw) return;
        if (this.pendingBartDraw.playerIdx !== playerIdx) return;
        const c = this.deck.draw();   // null = došly obě hromádky, viz suzyLafayetteDraw
        if (c) this.players[playerIdx].hand.push(c);
        this.pendingBartDraw = null;
        this._resumeAfterSpecial();
    },

    // Zlatá horečka – Boty: „Pokaždé, když ztratíš 1 život, lízni si 1 kartu z balíčku."
    // Klikací líznutí ve vlastní fázi, přesně jako Bart Cassidy (kdo má obojí, líže dvakrát).
    bootsDraw(playerIdx) {
        if (this.phase !== "BOOTS_DRAW" || !this.pendingBootsDraw) return;
        if (this.pendingBootsDraw.playerIdx !== playerIdx) return;
        const c = this.deck.draw();   // null = došly obě hromádky, viz suzyLafayetteDraw
        if (c) this.players[playerIdx].hand.push(c);
        this.pendingBootsDraw = null;
        this._resumeAfterSpecial();
    },

    // ── Trychtýř na KARTU Pivo ───────────────────────────────────────────────
    // Volají ho všechny tři cesty, kudy se karta Pivo hraje: `playCard` (léčení),
    // `beerLastLifeSave` (záchrana posledního života – RESPOND, dynamit, Pravé poledne)
    // a `beerForNugget` (Pivo za valoun, Zlatá horečka). Nikdo jiný – Saloon, Whisky,
    // Poslední pivo ani Láhev zahraná jako Pivo kartou Pivo nejsou. Volá se až ve
    // chvíli, kdy je jisté, že se Pivo doopravdy zahrálo, a reakce jdou frontou
    // odložených akcí („nejdřív doběhne efekt zahrané karty").
    _onBeerCardPlayed(playerIdx) {
        this._madamYtoOnBeer(playerIdx);   // Zlatá horečka – líznutí (i za vlastní Pivo)
        this._lemonadeOnBeer(playerIdx);   // Údolí stínů – Limonádový Jim (jen za cizí)
    },

    // Zlatá horečka – Madam Yto: „Pokaždé, když je zahráno Pivo, lízne si 1 kartu."
    // Totéž klikací líznutí; kdo Pivo zahrál, je jedno (i ona sama).
    madamYtoDraw(playerIdx) {
        if (this.phase !== "YTO_DRAW" || !this.pendingYtoDraw) return;
        if (this.pendingYtoDraw.playerIdx !== playerIdx) return;
        const c = this.deck.draw();   // null = došly obě hromádky, viz suzyLafayetteDraw
        if (c) this.players[playerIdx].hand.push(c);
        this.pendingYtoDraw = null;
        this._resumeAfterSpecial();
    },

    // Úhyb: majitel si po uhnutí lízne 1 kartu kliknutím na balíček (fronta UHYB_DRAW).
    uhybDraw(playerIdx) {
        if (this.phase !== "UHYB_DRAW" || !this.pendingUhybDraw) return;
        if (this.pendingUhybDraw.playerIdx !== playerIdx) return;
        const dc = this.deck.draw();
        if (dc) this.players[playerIdx].hand.push(dc);
        this.pendingUhybDraw = null;
        this._resumeAfterSpecial();
    },

    elGringoSteal(playerIdx) {
        if (this.phase !== "EL_GRINGO_STEAL" || !this.pendingElGringoSteal) return;
        if (this.pendingElGringoSteal.playerIdx !== playerIdx) return;
        const el = this.players[playerIdx];
        const attacker = this.players[this.pendingElGringoSteal.attackerIdx];
        if (attacker && attacker.hand.length > 0) {
            const randomIdx = Math.floor(Math.random() * attacker.hand.length);
            const stolen = attacker.hand.splice(randomIdx, 1)[0];
            el.hand.push(stolen);
            this._gtrRefund(this.pendingElGringoSteal.attackerIdx, playerIdx, stolen);   // Odškodnění
            this.checkSuzyLafayette(attacker);
        }
        this.pendingElGringoSteal = null;
        this._resumeAfterSpecial();
    },

    sidKetchumDiscardOne(playerIdx, cardIdx) {
        const p = this.players[playerIdx];
        if (!p || !hasAbility(p, "Sid Ketchum")) return;
        // Mrtvý se neléčí – jinak by se dvěma kartami „obživl". Duch (Město duchů) ve hře
        // je, takže se léčit smí (na konci svého tahu o to stejně přijde).
        if (!canHeal(p)) return;
        if (!p.hand[cardIdx]) return;

        const card = p.hand.splice(cardIdx, 1)[0];
        this.deck.discard(card);
        this.checkSuzyLafayette(p);

        if (!this.sidKetchumPending) {
            this.sidKetchumPending = { playerIdx };
        } else if (this.sidKetchumPending.playerIdx === playerIdx) {
            this._heal(p, 1);
            this.sidKetchumPending = null;
        }
    },

    // Kolik karet se u sejmutí odkryje, než si hráč vybere výsledek. 1 = klasické
    // sejmutí (nevybírá se vůbec). Dva zdroje výběru se SČÍTAJÍ (rozhodnutí R8):
    //   • Lucky Duke – „otočí 2 karty a vybere si, která platí",
    //   • Zlatá horečka, Podkova – „pokaždé, když otáčíš, odkryj o kartu navíc".
    // Obojí naráz = 3 karty. Je to jediné místo, kde se to počítá: ptá se jím všech
    // PĚT cest, kudy se snímá (Dynamit, Vězení, Vendeta/Teren Kill, Barel/Jourdonnais
    // a `resolveCheck`) – kdyby se rozešly, jedna z nich by Podkovu tiše ignorovala.
    _checkRevealCount(player) {
        let n = 1;
        if (hasAbility(player, "Lucky Duke")) n += 1;
        if (this._gearOn(player, 'ZH_PODKOVA')) n += 1;
        return n;
    },

    // Fáze LUCKY_DUKE se jmenuje po postavě, ale jede po ní i Podkova – rozhoduje
    // `_checkRevealCount`, ne konkrétní schopnost.
    startLuckyDukeCheck(checkContext) {
        const p = this.players[checkContext.playerIdx];
        const want = this._checkRevealCount(p);
        const deckBefore = this.deck._drawPile.length;
        const hadEnough = deckBefore >= want;
        // Zamíchalo se už PŘED odkrýváním (jiné líznutí v téže akci)? Pak to míchání
        // nepatří řadě a nesmí ho spolknout _revealAnim – jde starou cestou.
        const shuffledBefore = !!this.deck._reshuffleOccurred;
        const cards = [];
        for (let i = 0; i < want; i++) {
            const c = this.deck.draw({ toDiscard: true });
            if (c) cards.push(c);
        }
        // Došly OBĚ hromádky – nemá se z čeho vybírat. (Míň karet, než chtěl, je
        // legální stav: vybírá se z toho, co zbylo.)
        if (!cards.length) return;
        // Balíček došel uprostřed odkrývání (bug 71): stejně jako u Kita Carlsona si
        // rozdání řady i míchání uprostřed přehraje klient (první karta → míchání →
        // druhá), stav odejde hned. Dřív celý stav čekal na míchání a obě karty se
        // objevily až po něm.
        let anim = null;
        if (!shuffledBefore) {
            anim = this._revealAnim(deckBefore, cards.length);
        } else if (!hadEnough) {
            this.deck._reshuffleWasProactive = false;
        }
        this.luckyDukeState = {
            cards,
            anim,
            // Čím výběr vznikl – jen popisek pro UI („Lucky Duke – vybírá kartu"
            // × „Podkova – vybírá kartu"). Pravidlově je to jedna a tatáž cesta.
            via: hasAbility(p, "Lucky Duke") ? 'Lucky Duke' : 'Podkova',
            checkContext
        };
        this.phase = "LUCKY_DUKE";
    },

    luckyDukePick(cardIdx) {
        if (this.phase !== "LUCKY_DUKE") return;
        const ld = this.luckyDukeState;
        const chosen = ld.cards[cardIdx];
        if (!chosen) return;
        // Pořadí v odhozu kopíruje animaci: NEvybrané odletí hned, vybraná až po
        // klasickém sejmutí uprostřed obrazovky – leží tedy navrchu (viz
        // playLuckyDukeResult v game.js, kde se z vrchu odhozu i pozná).
        // S Podkovou jsou nevybrané dvě, proto průchod polem, ne `1 - cardIdx`.
        ld.cards.forEach((c, i) => { if (i !== cardIdx) this.deck.discard(c); });
        this.deck.discard(chosen);
        // Divoký západ – John Pain bere OBĚ Lucky Dukeovy karty (Sciarra Q22), a to
        // v pořadí SNÍMÁNÍ (ld.cards), ne v pořadí odhozu.
        ld.cards.forEach(c => this._johnPainQueueCard(c, ld.checkContext?.playerIdx ?? 0));
        this.currentCheck = { ...ld.checkContext, card: chosen, active: false };
        this.luckyDukeState = null;
        this.phase = "CHECKING";
        // Ozbrojení a nebezpeční – Stepní běžec: okno „zopakovat sejmutí?" (logic/armed.js).
        if (this._adRedrawGate(this.currentCheck)) return;
        this._applyCheckResult(this.currentCheck);
    },

    useSidKetchum(playerIdx, cardIndices) {
        let p = this.players[playerIdx];
        if (!p || !hasAbility(p, "Sid Ketchum")) return;
        if (!canHeal(p)) return;   // duch (Město duchů) se léčit smí
        if (cardIndices.length !== 2) return;
        cardIndices.sort((a, b) => b - a);
        if (new Set(cardIndices).size !== 2) return;
        // Fistful – Právo západu: vynucenou kartu schopnost odhodit nesmí, a doléčený
        // život může vypnout vynucené Pivo/Salon – proto { discards: 2, heal: 1 }.
        // Mimo svůj tah nic z toho neplatí (vynucená karta se vyhodnocuje jen ve fázi
        // PLAY jejího majitele).
        if (cardIndices.some(i => this._lawProtected(playerIdx, p.hand[i]))) return;
        if (this._lawLocked(playerIdx, null, { discards: 2, heal: 1 })) return;
        this.deck.discard(p.hand.splice(cardIndices[0], 1)[0]);
        this.deck.discard(p.hand.splice(cardIndices[1], 1)[0]);
        this._heal(p, 1);
        this.checkSuzyLafayette(p);
    },

    // ── Dodge City: aktivní schopnosti (styl Sid Ketchum) ───────────────────────
    // Chuck Wengam: ztrať 1 život → lízni 2 (opakovatelné, ne poslední život).
    useChuckWengam(playerIdx) {
        if (this.phase !== "PLAY" || this.currentPlayerIndex !== playerIdx) return false;
        // Fistful – Právo západu: schopnost žádnou kartu neodhazuje (ztráta života + dvě
        // líznuté), takže vynucenou kartu vypnout nemůže – projde skoro vždycky.
        if (this._lawLocked(playerIdx, null, { draws: 2, heal: -1 })) return false;
        const p = this.players[playerIdx];
        if (!p || !hasAbility(p, "Chuck Wengam") || p.health <= 1) return false;
        p.health--;
        // Zlatá horečka: dobrovolná ztráta života jde mimo handleDamage, ale reakce
        // oběti (Boty, Talisman, Simeon Picos) na ni platí taky (R5, logic/goldRush.js).
        // `last` je vždy false – schopnost na poslední život nejde (podmínka výš).
        this._afterLifeLost(playerIdx, { attackerIdx: null, last: false });
        this.specialActionQueue.push({ type: 'KILL_REWARD', playerIdx, cardsNeeded: 2 });
        this._processSpecialQueue();
        return true;
    },

    // José Delgado: odhoď modrou kartu z ruky → lízni 2 (max 2×/tah).
    useJoseDelgado(playerIdx, cardIdx) {
        if (this.phase !== "PLAY" || this.currentPlayerIndex !== playerIdx) return false;
        const p = this.players[playerIdx];
        if (!p || !hasAbility(p, "José Delgado")) return false;
        if ((p._joseUses || 0) >= 2) return false;
        // Fistful – Právo západu: vynucenou modrou kartu schopnost odhodit nesmí; jinak
        // ruka o jednu zhubne a o dvě povyroste, takže vynucené kartě nic nehrozí.
        if (this._lawProtected(playerIdx, p.hand[cardIdx])) return false;
        if (this._lawLocked(playerIdx, null, { discards: 1, draws: 2 })) return false;
        // Modrá = i Vězení (viz isBlueCard v core/cardRules.js) – to, že se vykládá před
        // soupeře, z něj modrou kartu dělat nepřestává.
        if (!isBlueCard(p.hand[cardIdx])) return false;
        this.deck.discard(p.hand.splice(cardIdx, 1)[0]);
        p._joseUses = (p._joseUses || 0) + 1;
        this.checkSuzyLafayette(p);
        this.specialActionQueue.push({ type: 'KILL_REWARD', playerIdx, cardsNeeded: 2 });
        this._processSpecialQueue();
        return true;
    },

    // Doc Holyday: 1×/tah odhoď 2 karty z ruky → bang-efekt na cíl v dostřelu zbraně.
    useDocHolyday(playerIdx, cardIndices, targetIdx) {
        if (this.phase !== "PLAY" || this.currentPlayerIndex !== playerIdx) return false;
        const p = this.players[playerIdx];
        if (!p || !hasAbility(p, "Doc Holyday") || p._docUsed) return false;
        if (!Array.isArray(cardIndices) || cardIndices.length !== 2 || new Set(cardIndices).size !== 2) return false;
        if (!p.hand[cardIndices[0]] || !p.hand[cardIndices[1]]) return false;
        // Fistful – Právo západu: vynucenou kartu schopnost odhodit nesmí. Jeho bang je
        // efekt, takže limit karet Bang! nečerpá – vynucenému Bang! nepřekáží.
        if (cardIndices.some(i => this._lawProtected(playerIdx, p.hand[i]))) return false;
        if (this._lawLocked(playerIdx, null, { discards: 2 })) return false;
        const target = this.players[targetIdx];
        if (!target || target.health <= 0 || targetIdx === playerIdx) return false;
        // Fistful – Laso: zbraň na stole nemá efekt → dostřel 1 jako s Coltem.
        const reach = this._boardDead() ? 1 : (p.weapon?.range || p.weapon?.props?.range || 1);
        if (this.getDistance(playerIdx, targetIdx, { noBell: true }) > reach) return false;

        // Apache Kid: Docovy odhozené karty jsou „zahrané jiným hráčem" → jsou-li OBĚ kárové,
        // je vůči nim imunní (bang bez efektu). Suity zjistíme před odhozením.
        const bothDiamonds = this._effSuit(p.hand[cardIndices[0]]) === Suits.DIAMONDS &&
                             this._effSuit(p.hand[cardIndices[1]]) === Suits.DIAMONDS;

        const idxs = [...cardIndices].sort((a, b) => b - a);
        this.deck.discard(p.hand.splice(idxs[0], 1)[0]);
        this.deck.discard(p.hand.splice(idxs[1], 1)[0]);
        p._docUsed = true;
        this.checkSuzyLafayette(p);

        if (bothDiamonds && hasAbility(target, "Apache Kid")) {
            this.phase = "PLAY";
            this._processSpecialQueue();
            return true;
        }

        p.stats.bangsFired++;
        this.currentAttacker = playerIdx;
        // isEffect = true (bez limitu/Slaba). Údolí stínů: je to schopnost, ne karta –
        // Útěk ji nezruší (`noEscape`, escapeRespondOk v core/valley.js).
        this._beginBangResolution(playerIdx, targetIdx, true, null, null, null,
                                  this._vosOn() ? { noEscape: true } : null);
        this._processSpecialQueue();
        return true;
    },

    // ── Vera Custer (Dodge City) ────────────────────────────────────────────────
    // Volí si žijící postavu, jejíž schopnost převezme (effectiveCharacter pak vrací kopii).
    // Volba padne TĚSNĚ PŘED fází lízání (po checku na Dynamit/Vězení – viz startDrawPhase)
    // a kopie platí přesně jedno kolo: do stejného bodu jejího příštího tahu. Nekopíruje
    // sama sebe (jen jedna Vera).
    _veraCopyChoices() {
        const me = this.currentPlayerIndex;
        const out = [];
        this.players.forEach((p, i) => {
            if (i === me || !staysInPlay(p) || !p.character) return;   // Duch si schopnost nechává (dV)
            if (p.character === "Vera Custer") return;
            if (!out.includes(p.character)) out.push(p.character);
        });
        return out;
    },

    veraCopyCharacter(playerIdx, charName) {
        if (this.phase !== "VERA_COPY" || !this.pendingVeraCopy) return false;
        if (this.pendingVeraCopy.playerIdx !== playerIdx) return false;
        const player = this.players[playerIdx];
        if (!player || player.character !== "Vera Custer") return false;
        if (!this.pendingVeraCopy.choices.includes(charName)) return false;

        player._copiedCharacter = charName;
        player._veraCopiedTurn = this.turnId;
        // Divoký západ – Greygory Deck: kopíruje se schopnost, a ta zní „lízni si dvě
        // postavy". Vera si je proto líže hned tady (R10) – nabídka „nechat / vyměnit"
        // ze startu tahu se jí nikdy nedává, ta patří tomu, kdo Greygoryho doopravdy
        // hraje. Krok startu tahu už je navíc dávno za námi (volba kopie padá až za
        // kontrolami na Dynamit/Vězení). Rekurze nehrozí: dvojice se líže jen ze
        // 16 postav základní hry (FAQ Q30) a žádná z nich schopnosti nerozdává.
        if (charName === "Greygory Deck") this._greygoryDraw(playerIdx);
        this.pendingVeraCopy = null;
        // Zpátky do fáze lízání – tentokrát už s převzatou schopností (Kit Carlson,
        // Jesse Jones, Pixie Pete…); guard `_veraCopiedTurn === turnId` znovu neptá.
        this.startDrawPhase();
        return true;
    },

    // Kopie vyprší přesně v bodě, kde by si Vera volila novou (těsně před fází lízání).
    // Když se tam hra nedostane (Vězení jí sebralo tah), zůstane pro tohle kolo bez kopie.
    _veraExpireCopy(playerIdx) {
        const p = this.players[playerIdx];
        if (!p || p.character !== "Vera Custer") return;
        p._copiedCharacter = null;
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = CharactersMixin;
} else {
    Object.assign(GameState.prototype, CharactersMixin);
}
})();
