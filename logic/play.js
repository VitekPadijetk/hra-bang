// logic/play.js — mixin GameState: hraní karet (playCard router, Bang!, speciální
// karty, modré karty, barel-check, výběr cílové karty, hromadné útoky).
// Připojuje se na GameState.prototype. Viz „Mixin pattern" v CLAUDE.md.
(function () {
const PlayMixin = {
    playCard(cardIndex, opts = {}) {
        if (this.phase !== "PLAY") return;
        const player = this.getCurrentPlayer();
        const card = player.hand[cardIndex];
        if (!card) return;

        // Karty „odhoď další kartu" (Springfield/Tequila/Whisky/Ragtime/Rvačka) se
        // NEhrají přes play_card – hráč nejdřív zvolí cíl (viz startDiscardExtra),
        // proto sem discardExtra karta nechodí; případný omyl je bezpečný no-op.
        if (card.discardExtra) return;

        // High Noon – Želízka: v tomhle tahu jen karty zvolené barvy.
        if (this._suitBlocked(this.currentPlayerIndex, card)) return;
        // Fistful – Právo západu: vynucená karta musí ven jako první (viz _lawLocked).
        if (this._lawLocked(this.currentPlayerIndex, card)) return;
        // Fistful – Soudce: nic se nesmí vyložit před hráče (výzbroj, modré, zelené).
        if (this._judgeBlocks(card)) return;
        // Ozbrojení a nebezpeční – vylepšení hnědé karty (Kolona, Malý doušek): počet
        // vylepšení i platba (`opts.up`, `opts.pay`) jdou s akcí a ověří se PŘED efektem
        // (adUpgradeOk – tentýž dotaz má klient i bot). Odmítnutá akce nic nezaplatí.
        // Zuřivá Doroty a Lee Van Kliff hrají bez opts, tedy bez vylepšení (R13).
        const adUp = opts.up || 0;
        if ((adUp || (opts.pay && opts.pay.length)) &&
            !adUpgradeOk(this, this.currentPlayerIndex, card, adUp, opts.pay)) return;

        this.logEvent('play', { who: player.name, card: card.name, ...(adUp ? { up: adUp } : {}) });

        // Zelené karty (Dodge City) se vykládají na stůl jako modré – aktivují se až
        // příští tah ze stolu (viz activateGreenCard). Nelze mít 2 stejného jména (D7).
        if (card.green) {
            const before = player.board.length;
            this.playBoardCard(player, cardIndex);
            if (player.board.length > before) this._trackCard(this.currentPlayerIndex, card.type);
            this.checkSuzyLafayette(player);
            this._processSpecialQueue();
            return;
        }

        // Ozbrojení a nebezpeční: Nebezpečná karta se vykládá jako modrá a dostane 3 žetony
        // nabití ze zásoby. Bez 3 žetonů v zásobě (nebo podruhé téhož jména) zahrát nejde
        // – stejný predikát (adArmOk) má klient i bot. Zbraně jdou běžnou větví WEAPON níž.
        if (isDangerousCard(card)) {
            if (!adArmOk(this, player, card)) return;
            if (card.type !== CardType.WEAPON) {
                this.playBoardCard(player, cardIndex);
                this._adArm(card);
                this._trackCard(this.currentPlayerIndex, card.type);
                this.checkSuzyLafayette(player);
                this._processSpecialQueue();
                return;
            }
        }

        const cardEffects = {
            [CardType.BEER]: () => {
                // High Noon – Reverend: po celé kolo nejde zahrát Pivo (Saloon ano, FAQ H1).
                if (this._beerBlocked()) return false;
                // Jsou-li ve hře jen dva hráči, Pivo nemá žádný efekt. Doteď to server
                // hlídal jen u záchrany posledního života (beerLastLifeSave), takže v
                // koncovce 1v1 se z ruky pořád léčilo. Klient to nenabízel (cardPlayability),
                // ale pravidlo patří sem – Saloon i ostatní léčení platí dál.
                // Duch (Město duchů) se počítá za hráče ve hře – s ním jsou u stolu tři.
                if (inPlayCount(this.players) <= 2) return false;
                // Tequila Joe (Dodge City): karta Pivo mu dá +2 (jiné léčení jen +1).
                // Přes _heal, který ohlídá i to, že mrtvého léčit nejde (duch při Městě
                // duchů ale ano) – jinak se Pivo vůbec nezahraje.
                const gain = hasAbility(player, "Tequila Joe") ? 2 : 1;
                if (this._heal(player, gain) <= 0) return false;
                // Reakce na KARTU Pivo (Madam Yto, Limonádový Jim – trychtýř
                // _onBeerCardPlayed). Až TEĎ, kdy je jisté, že se Pivo doopravdy
                // zahrálo (vrátí-li efekt false, karta zůstává v ruce).
                this._onBeerCardPlayed(this.currentPlayerIndex);
                return true;
            },
            // Údolí stínů – Poslední pivo: +1 život ve svém tahu, a to i ve dvou hráčích
            // („Lze hrát i ve hře 2 posledních hráčů"). Není to karta Pivo: Reverend, Madam
            // Yto ani Tequila Joe (+2) se ho netýkají. Mimo tah se jako záchrana nehraje –
            // tahle cesta je jen ve fázi PLAY hráče na tahu.
            [CardType.LAST_CALL]: () => this._heal(player, 1) > 0,
            // Údolí stínů – Divoká banda, Tornádo, Poker: kolečko voleb všech hráčů
            // (logic/valley.js). Kartu si odhodí samy, ještě než se začne vybírat.
            [CardType.BANDIDOS]: () => this._vosPlayRound(cardIndex, 'BANDIDOS'),
            [CardType.TORNADO]:  () => this._vosPlayRound(cardIndex, 'TORNADO'),
            [CardType.POKER]:    () => this._vosPlayRound(cardIndex, 'POKER'),
            [CardType.SALOON]: () => {
                // Léčí každého VE HŘE – při Městě duchů (High Noon) tedy i ducha, který si
                // zrovna odbývá svůj tah (isInPlay, ne health > 0).
                // Velká vlaková loupež – Sgt. Blaze smí jednoho vyjmout (_blazeTake).
                const anyDamaged = this.players.some(p => canHeal(p));
                if (!anyDamaged) return false;
                const ex = this._blazeTake(true);
                this.players.forEach((p, i) => { if (i !== ex) this._heal(p, 1); });
                return true;
            },
            // Divoký západ (Wild West Show): jediný spouštěč nové události toho balíčku
            // je Dostavník / Wells Fargo. Karta se odkrývá až ZA lízáním – hráč si nejdřív
            // vezme svoje 2/3 karty a teprve pak se čte, co se ve městě semlelo, takže mu
            // nová událost nezmění to, co si právě líznul (`wwsFlip` čte _finishDraw).
            // Krytý vůz (Dodge City) má vlastní CardType, takže se sem nedostane (FAQ Q16).
            [CardType.STAGECOACH]: () => {
                this._setDrawPhase({ active: true, playerIdx: this.currentPlayerIndex, cardsNeeded: 2, cardsDrawn: 0, options: ['deck'], isStartOfTurn: false, wwsFlip: true });
                this.phase = "DRAW";
                return true;
            },
            [CardType.WELLS_FARGO]: () => {
                this._setDrawPhase({ active: true, playerIdx: this.currentPlayerIndex, cardsNeeded: 3, cardsDrawn: 0, options: ['deck'], isStartOfTurn: false, wwsFlip: true });
                this.phase = "DRAW";
                return true;
            },
            [CardType.WEAPON]: () => {
                if (player.weapon.id !== -1) {
                    this.deck.discard(player.weapon);
                    player.stats.weaponsCycled++;
                }
                player.weapon = player.hand.splice(cardIndex, 1)[0];
                // Ozbrojení a nebezpeční: Nebezpečná zbraň dostane 3 žetony (stará zbraň už
                // odešla, takže se její žetony do zásoby počítají zpátky dřív).
                if (isDangerousCard(player.weapon)) this._adArm(player.weapon);
                // …modrá zbraň naopak dobije 1 žeton (fronta – až doběhne efekt karty).
                this._adQueueBlue(this.currentPlayerIndex, player.weapon);
                // Johnny Kisch (Fistful): stejnojmenné zbraně u ostatních jdou do odhozu.
                this._johnnyKischPurge(this.currentPlayerIndex, player.weapon.name, player.weapon);
                // Orazítkuj tah položení (stejně jako u zelených karet). Pravidla to
                // neomezuje – slouží botovi, aby si v jednom tahu nepřevykládal víc
                // zbraní za sebou a lepší si nechal „v zásobě" (core/botPolicy.js).
                player.weapon._playedTurn = this.turnId;
                return false;
            },
            [CardType.EQUIPMENT]: () => this.playBoardCard(player, cardIndex),
            [CardType.BARREL]: () => this.playBoardCard(player, cardIndex),
            [CardType.DYNAMITE]: () => this.playBoardCard(player, cardIndex),
            [CardType.INDIANS]: () => { this._massAttackSuit = this._effSuit(card); this._massAttackName = card.name; this._advanceMassAttack(this.currentPlayerIndex, this.currentPlayerIndex, CardType.INDIANS, true); return true; },
            [CardType.GATLING]: () => { this._massAttackCardId = card.id; this._massAttackSuit = this._effSuit(card); this._massAttackName = card.name; this._advanceMassAttack(this.currentPlayerIndex, this.currentPlayerIndex, CardType.GATLING, true); return true; },
            [CardType.STORE]: () => { this.openStore(); return true; },
            // Ozbrojení a nebezpeční – hnědé karty bez cíle (logic/armed.js). Vylepšení se
            // platí až tady, kdy je jisté, že karta projde (Doušek na plném životě ne).
            [CardType.AD_RELOAD]: () => this._adBrownEffect(this.currentPlayerIndex, card.type),
            [CardType.AD_CARAVAN]: () => {
                if (adUp) this._adPay(this.currentPlayerIndex, opts.pay);
                return this._adBrownEffect(this.currentPlayerIndex, card.type, adUp);
            },
            [CardType.AD_NIP]: () => {
                if (!canHeal(player)) return false;
                if (adUp) this._adPay(this.currentPlayerIndex, opts.pay);
                return this._adBrownEffect(this.currentPlayerIndex, card.type, adUp);
            },
            // Rez: žetony ostatních na postavu (nehratelný, když nikdo jiný nic nemá).
            [CardType.AD_RUST]: () => this._adBrownEffect(this.currentPlayerIndex, card.type),
            // Velká vlaková loupež – karty, které hýbou vlakem (logic/trainRobbery.js).
            [CardType.GTR_NEXT_STOP]: () => this._gtrPlayNextStop(),
            [CardType.GTR_FULL_STEAM]: () => this._gtrPlayFullSteam(cardIndex, opts.fullSteam),
            [CardType.GTR_WATER_TOWER]: () => this._gtrPlayWater(opts),
            // Modré hrací karty (Pokladna) se vykládají před sebe.
            [CardType.GTR_STRONGBOX]: () => this.playBoardCard(player, cardIndex),
            [CardType.GTR_MAP]: () => this.playBoardCard(player, cardIndex),
            [CardType.GTR_REFUND]: () => this.playBoardCard(player, cardIndex),
            // Nejhledanější: každý ve hře sejme, ♠ = −1 život (kartu odhodí efekt sám).
            [CardType.GTR_MOST_WANTED]: () => this._gtrPlayWanted(cardIndex),
            // Pytel peněz bez cíle (kopie hnědé karty bez cíle; kartu odhodí efekt sám).
            [CardType.GTR_MONEY_BAG]: () => this._gtrPlayBag(cardIndex, null, opts),
        };

        const effect = cardEffects[card.type];
        if (effect) {
            const boardBefore = player.board.length;
            const weaponBefore = player.weapon.id;
            const shouldDiscard = effect();
            if (shouldDiscard === false) {
                // Karta nebyla sehrána – NEBO se vyložila na stůl (modrá karta, zbraň),
                // což do odhozu nevede, ale zahrání to je: Madam Zuzaně (Divoký západ)
                // se počítá každá karta, která opustila ruku. Poznají se podle toho, že
                // po efektu přibyla na stole / vyměnila se zbraň.
                if (player.board.length > boardBefore || player.weapon.id !== weaponBefore) {
                    this._trackCard(this.currentPlayerIndex, card.type);
                }
            } else {
                this._trackCard(this.currentPlayerIndex, card.type);
                // Divoký západ – Lee Van Kliff: paměť poslední hnědé karty.
                this._markBrownPlayed(this.currentPlayerIndex, card);
            }
            if (shouldDiscard) {
                this.deck.discard(player.hand.splice(cardIndex, 1)[0]);
            }
            if (this.phase !== "STORE" && this.phase !== "DRAW") {
                this.checkSuzyLafayette(player);
            }
        }
        this._processSpecialQueue();
    },

    // `aimCardId` = Údolí stínů – Dvojitá rána zahraná SPOLU s touhle kartou BANG!
    // (zásah pak stojí 2 životy). Neplatná Dvojitá rána odmítne celé zahrání – klient ani
    // bot ji bez aimOk neposílají, takže by šlo jen o opožděný klik.
    // `adOpts` = Ozbrojení a nebezpeční: `{ adWeapon, up, pay, extra }` – zaplacený
    // zvláštní efekt Nebezpečné zbraně (jen ke kartě BANG!, adWeaponSpecialOk), vylepšení
    // Křesadlovky/Rychlopalby a další cíle Rychlopalby (`extra`, jeden za vylepšení).
    // Všechno se ověří dřív, než se cokoli změní; platí se až těsně před efektem.
    // `adOpts.band` = hráč zapnul Bandalír (bug V): po dobu zahrání zvedá limit karet
    // BANG! (příznak `_adBandArm`, viz adBandolierExtra) a za BANG! nad limit se z něj
    // zaplatí žeton. Příznak se uklidí v každém případě – ve stavu nikdy nezůstane.
    playBang(attackerIdx, targetIdx, cardIdx, aimCardId = null, adOpts = null) {
        const p = this.players[attackerIdx];
        // Velká vlaková loupež – Revolver s nožem se míří jako BANG!, ale kartou BANG! není
        // (R13): vlastní cesta (logic/trainRobbery.js), Bandalír ani Dvojitá rána k němu.
        const _kc = p && p.hand[cardIdx];
        if (_kc && _kc.effect === 'GTR_KNIFE_REVOLVER') return this._gtrPlayKnife(attackerIdx, targetIdx, cardIdx);
        const arm = !!(adOpts && adOpts.band && p);
        if (arm) p._adBandArm = this.turnId;
        try { return this._playBangRun(attackerIdx, targetIdx, cardIdx, aimCardId, adOpts); }
        finally { if (arm) delete p._adBandArm; }
    },

    _playBangRun(attackerIdx, targetIdx, cardIdx, aimCardId = null, adOpts = null) {
        const attacker = this.players[attackerIdx];
        const target = this.players[targetIdx];
        const card = attacker?.hand[cardIdx];
        if (!attacker || !target || !card) return;
        // Cílem je každý VE HŘE – duch (Město duchů) v ní na svůj tah je, takže se na něj
        // střílet dá (jen umřít nemůže, viz handleDamage). Dostřel i klikatelnost cíle ho
        // pouštějí (computeCanHit/isInPlay), takže bez tohohle server Bang! tiše zahodil.
        if (!isInPlay(target)) return;
        // Údolí stínů – na Ducha se nestřílí (život ztratit nemůže, viz computeCanHit).
        if (isVosGhost(target)) return;
        if (this._suitBlocked(attackerIdx, card)) return;   // High Noon – Želízka
        // Fistful – Právo západu: vynucená karta musí ven jako první (viz _lawLocked).
        // `asBang` = tenhle výstřel čerpá limit karet Bang!, i když karta sama kartou
        // Bang! není (Zúčtování z Divokého západu) – jinak by šlo povinnost obejít tím,
        // že hráč limit vyplýtvá jinou kartou zahranou „jako Bang!".
        if (this._lawLocked(attackerIdx, card, { asBang: !card.bangEffect })) return;
        // Co se vůbec smí zahrát jako karta Bang! (Calamity Janet, Zúčtování z Divokého
        // západu) drží playsAsBang – tímtéž predikátem se ptá klient i bot. Karty
        // s bang-EFEKTEM (Úder, Springfield, Derringer, zelené) kartami Bang! nejsou,
        // míří se ale stejně, takže jdou mimo něj.
        // Údolí stínů – Lemat: ve svém tahu libovolná karta (kromě Vedle!) jako BANG!.
        // Stává se tím KARTOU BANG! (R5), takže jde stejnou cestou jako pravý BANG! – do
        // limitu, pod Kazatelem zakázaná (lematBangOk to hlídá sám, i limit).
        const viaLemat = !card.bangEffect && !playsAsBang(this, attacker, card) &&
                         lematBangOk(this, attacker, attackerIdx, card);
        if (!card.bangEffect && !playsAsBang(this, attacker, card) && !viaLemat) return;
        // Velká vlaková loupež – Soukromý vagon: s prázdnou rukou nesmí být cílem KARTY
        // BANG! (pravá, Calamity, Zúčtování, Lemat). Bang-efekty (Úder…) kartou BANG! nejsou.
        if (!card.bangEffect && gtrPrivateShield(this, attackerIdx, targetIdx)) return;

        // Údolí stínů – Dvojitá rána: jde jen ke KARTĚ BANG! (R5) ve vlastním tahu. Ptá se
        // tím samým predikátem jako klient a bot (aimOk) – a TEĎ, dokud limit karet BANG!
        // ještě nezapočítal tuhle kartu (Lemat se na něj ptá).
        let aimCard = null;
        if (aimCardId != null) {
            aimCard = attacker.hand.find(c => c && c.id === aimCardId) || null;
            if (!aimOk(this, attacker, attackerIdx, card, aimCard)) return;
        }

        // Ozbrojení a nebezpeční – ověření placených voleb (tytéž predikáty má klient i bot).
        // TEĎ, dokud limit karet BANG! ještě nezapočítal tuhle kartu (isBangCardPlay se na
        // něj u Lematu ptá) a dokud Bandalír nic nezaplatil.
        const ao = adOpts || {};
        const adWeapon = !!ao.adWeapon;
        if (adWeapon && !adWeaponSpecialOk(this, attackerIdx, card)) return;
        const adUp = ao.up || 0;
        if ((adUp || (ao.pay && ao.pay.length)) && !adUpgradeOk(this, attackerIdx, card, adUp, ao.pay)) return;
        const adExtra = Array.isArray(ao.extra) ? ao.extra : [];
        if (card.type === CardType.AD_QUICK_SHOT) {
            if (adExtra.length !== adUp || !adQuickExtraOk(this, attackerIdx, targetIdx, adExtra)) return;
            if (adExtra.length && targetIdx === attackerIdx) return;   // na sebe jen jeden výstřel
        } else if (adExtra.length) return;

        // Karta s bang-efektem (Úder, …): NEpočítá se do limitu 1 Bang!/tah a Slabův
        // bonus (2× Vedle!) na ni neplatí. Jinak je to běžný útok (Barel, Vedle! funguje).
        const isEffect = !!card.bangEffect;
        const isWilly = hasAbility(attacker, "Willy the Kid");
        // Fistful – Laso: zbraň je karta na stole, takže Volcanic nedovolí Bang! bez limitu.
        const hasVolcanic = !this._boardDead() && attacker.weapon && attacker.weapon.name.includes("Volcanic");

        // High Noon – Kazatel: ve svém tahu nesmí hráč zahrát kartu Bang! (ani Willy,
        // ani s Volcanicem, ani Calamity Janet s kartou Vedle! – FAQ H5). Karty
        // s bang-efektem (Úder, Nůž…) to neomezuje, nejsou to karty Bang!; pod Zúčtováním
        // (Divoký západ) je naopak zakázaná i karta, která je Bang! jen „jako by"
        // (kartou Bang! je tam každá) – rozhoduje o tom preacherBlocks.
        if (!isEffect && preacherBlocks(this, attacker, attackerIdx, card)) return;

        // Ozbrojení a nebezpeční – Bandalír zvedá limit o 1 (adBandolierExtra, tentýž
        // vzorec jako bangLimitFree) a za BANG! nad limit se z něj zaplatí 1 žeton.
        // Velká vlaková loupež – Dragoon: 1 karta BANG! navíc (gtrDragoonExtra).
        const _bangBase = this._bangLimit() + gtrDragoonExtra(this, attacker);
        if (!isEffect && !isWilly && !hasVolcanic &&
            attacker.bangsPlayedThisTurn >= _bangBase + adBandolierExtra(this, attacker)) {
            return;
        }
        if (!isEffect && !isWilly && !hasVolcanic) this._adBandolierPay(attacker, _bangBase);

        // Údolí stínů (R5): je to KARTA BANG!? Ptá se na to Odměna a Brokovnice až při
        // zásahu, kdy karta leží v odhozu – proto se to zjistí TEĎ (před započtením do
        // limitu, na který se lematBangOk ptá) a útok si to nese v `vos` až do zásahu.
        const _bangCardPlay = isBangCardPlay(this, attacker, attackerIdx, card);
        let vos = (this._vosOn() && _bangCardPlay)
            ? { bangCard: true, shotgun: shotgunActive(this, attacker), ...(aimCard ? { aim: true } : {}) } : null;
        // Ozbrojení a nebezpeční: zaplať zvolené (efekt zbraně, vylepšení) a přidej klíče
        // kontextu výstřelu (logic/armed.js, _adShotStart). Big Fifty vypne cíli schopnost
        // i karty už TEĎ – Apache Kid tak kárový BANG! schytá.
        const _adCtx = this._adShotStart(attackerIdx, card,
            { weapon: adWeapon, up: adUp, pay: ao.pay, bangCard: _bangCardPlay, targetIdx });
        if (_adCtx) vos = { ...(vos || {}), ..._adCtx };
        // Velká vlaková loupež – K zemi!: obránce si vezme kartu, proti které uhnul.
        // Evan Babbit: KARTU BANG! (R13 – ne bang-efekt) smí odklonit kartou stejné barvy,
        // proto si výstřel nese i kartu samotnou (gtrEvanOk, core/trainRobbery.js).
        if (this.gtrTrain) vos = { ...(vos || {}), gtrCardId: card.id,
            ...(_bangCardPlay ? { gtrBang: { id: card.id, name: card.name, type: card.type, suit: card.suit, value: card.value } } : {}) };
        // Ms. Abigail: hnědou kartu J–A smí v obraně ignorovat (adAbigailRespondOk).
        vos = this._adAbbyVos(vos, card);

        if (!isEffect) attacker.bangsPlayedThisTurn++;
        attacker.stats.bangsFired++;
        this._trackCard(attackerIdx, card?.type || 'Bang!');
        // Divoký západ – Lee Van Kliff: paměť poslední hnědé karty (i karty, která je
        // kartou Bang! jen pod Zúčtováním / u Calamity Janet, a bang-efektu Úderu).
        this._markBrownPlayed(attackerIdx, card, { asBang: true });
        this.logEvent('bang', { who: attacker.name, wi: attackerIdx, target: target.name, ti: targetIdx,
                                card: card.name, ...(aimCard ? { aim: aimCard.name } : {}) });
        this.deck.discard(attacker.hand.splice(cardIdx, 1)[0]);
        // Dvojitá rána jde do odhozu hned za kartou BANG! (zahrané jsou obě, do limitu se
        // počítá jen BANG! – Madam Zuzaně ale obě, jsou to dvě zahrané karty).
        if (aimCard) {
            const ai = attacker.hand.findIndex(c => c && c.id === aimCard.id);
            if (ai !== -1) this.deck.discard(attacker.hand.splice(ai, 1)[0]);
            this._trackCard(attackerIdx, CardType.AIM);
        }
        // Ozbrojení a nebezpeční – Thunderer: karta BANG! se hned vrací do ruky (R19).
        this._adThunderReturn();
        // Rychlopalba: každý další cíl je samostatný výstřel z fronty výstřelů (vzor
        // druhého cíle Roztříštěné kulky) – odpálí se, až první doběhne. Víc cílů = výstřel
        // nemíří na jediného, takže se mu Útěkem vyhnout nejde.
        if (adExtra.length) {
            adExtra.forEach(t => this._vosQueueShot(attackerIdx, t, 'AD_QUICK', card.name, true, { id: card.id }));
            vos = { ...(vos || {}), noEscape: true };
        }
        this.currentAttacker = attackerIdx;
        this.checkSuzyLafayette(attacker);

        // Apache Kid: kárový Bang!/bang-efekt na něj nemá efekt (Bang! se „zahrál" naprázdno).
        if (this._apacheImmune(targetIdx, this._effSuit(card), attackerIdx)) {
            this.logEvent('shot_end', { who: target.name, wi: targetIdx, outcome: 'zruseno', note: 'Apache Kid' });
            this._adShotEnd();   // Ozbrojení – Big Fifty: výstřel se neodehrál
            this.phase = "PLAY";
            this._processSpecialQueue();
            return;
        }

        // Karta, která sama kartou Bang! není a letí jako Bang! (Zúčtování, Calamity Janet,
        // Lemat): cíl musí ze štítku poznat, proč se brání proti Saloonu (bug 84). Jméno je
        // jen na zobrazení a do logu – žádné pravidlo se na sourceCardName neptá.
        const shownName = (!isEffect && card.type !== CardType.BANG) ? `${card.name} jako BANG!` : card.name;

        // Údolí stínů – Colorado Bill: „Když zahraješ kartu BANG!, sejmi." Sejmutí jde
        // PŘED obranou (i před Barelem) – rozhoduje, jestli se dá vůbec bránit. Karta
        // BANG! je to podle R5 (`vos.bangCard`), takže bang-efekty ani Kulomet sem nejdou.
        // (`vos` dnes nesou i výstřely Ozbrojení – Křesadlovka – proto výslovně bangCard.)
        if (vos && vos.bangCard && hasAbility(attacker, "Colorado Bill")) {
            this._startColorado(attackerIdx, targetIdx, isEffect, shownName, vos);
            this._processSpecialQueue();
            return;
        }

        this._beginBangResolution(attackerIdx, targetIdx, isEffect, shownName, null, null, vos);
        this._processSpecialQueue();
    },

    // Barel-check + fáze RESPOND pro Bang!/bang-efekt. Sdílí playBang i Springfield
    // (bang-efekt „any" po odhození další karty). isEffect = bez limitu/Slaba.
    // `sourceName` = SKUTEČNÁ karta, která útok spustila (Úder/Nůž/Derringer/Springfield…);
    // pravidla se dál řídí `sourceCard` (typ efektu), jméno je jen pro UI/log.
    // `ricochet` = { targetIdx, area, cardId } u Odražené střely (Fistful): vyhodnocení
    // je úplně stejné jako u Bang! (R3), jen ve chvíli „hráč neuhnul" se místo zásahu
    // zničí zasažená karta. Protahuje se proto celým řetězem až do pendingResponse.
    // `missesNeeded` = kolik karet Vedle! si útok žádá, když to neurčuje útočník
    // (Odstřelovač z Fistfulu = 2). null → spočítá se ze Slaba the Killer jako vždycky.
    // Protahuje se stejně jako `ricochet`, protože barelový check ho potřebuje na OBOU
    // stranách: při ♥ se za jednu kartu Vedle! počítá sám barel, jinak platí celé číslo.
    // `vos` = kontext Údolí stínů ({ bangCard, shotgun } – Odměna a Brokovnice se ptají až
    // při zásahu). Protahuje se stejně jako `ricochet`; bez rozšíření se do stavu nepíše.
    _beginBangResolution(attackerIdx, targetIdx, isEffect = false, sourceName = null, ricochet = null, missesNeeded = null, vos = null) {
        // Kronika: výstřel, který se neohlásil sám (bang-efekty, Odstřelovač, LVK…).
        this._chronEnsureShot(attackerIdx, targetIdx, sourceName);
        const attacker = this.players[attackerIdx];
        const target = this.players[targetIdx];
        const needed = missesNeeded ||
            ((!isEffect && hasAbility(attacker, "Slab the Killer")) ? 2 : 1);

        let barrelChecksLeft = 0;
        let barrelReason = "BARREL";

        // Belle Star útočí (nebo je ve hře Laso) → Barel jako karta na stole neplatí;
        // Jourdonnaisova vrozená schopnost (ne karta) zůstává.
        // Ozbrojení a nebezpeční – Big Fifty: karty cíle (i Barel) po dobu výstřelu neplatí.
        const hasBarrelCard = !this._boardDead() && !this._belleIgnoresBoard(attackerIdx) && !adMuted(target) &&
                              target.board.some(c => c.type === CardType.BARREL);

        if (hasAbility(target, "Jourdonnais") && hasBarrelCard) {
            barrelChecksLeft = 2;
            barrelReason = "JOURDONNAIS";
        } else if (hasAbility(target, "Jourdonnais")) {
            barrelChecksLeft = 1;
            barrelReason = "JOURDONNAIS";
        } else if (hasBarrelCard) {
            barrelChecksLeft = 1;
            barrelReason = "BARREL";
        }

        // Údolí stínů – Colorado Bill sejmul piky: BANG! nejde zrušit, takže se na Barel
        // (ani Jourdonnaise) vůbec nesnímá – rovnou RESPOND, kde zbývá jen schytat zásah
        // nebo zachránit poslední život (viz vosUnavoidable, core/valley.js).
        if (vos && vos.unavoidable) barrelChecksLeft = 0;

        if (barrelChecksLeft > 0) {
            this.pendingBarrelCheck = {
                active: true,
                targetIdx,
                attackerIdx,
                checksLeft: barrelChecksLeft,
                reason: barrelReason,
                sourceCard: CardType.BANG,
                sourceCardName: sourceName || CardType.BANG,
                bangEffect: isEffect,
                ricochet,
                missesNeeded: needed,
                ...(vos ? { vos } : {})
            };
            this.missesPlayed = 0;
            this.phase = "BARREL_DRAW";
        } else {
            this.pendingResponse = {
                active: true,
                originatorIdx: attackerIdx,
                targetIdx: targetIdx,
                requiredCard: CardType.MISSED,
                sourceCard: CardType.BANG,
                sourceCardName: sourceName || CardType.BANG,
                bangEffect: isEffect,
                ricochet,
                responded: [],
                ...(vos ? { vos } : {})
            };
            this.phase = "RESPOND";
            this.missesRequired = needed;
            this.missesPlayed = 0;
            this.currentAttacker = attackerIdx;
        }
    },

    // `adOpts` = Ozbrojení a nebezpeční: `{ up, pay, extra }` – vylepšení Šípu (další cíle
    // `extra`, jeden za vylepšení) a Squaw (karta do ruky). Ověří se dřív, než karta
    // opustí ruku; platí se až těsně před efektem. Zuřivá Doroty a LVK hrají bez nich.
    playSpecialCard(attIdx, tarIdx, cardIdx, adOpts = null) {
        if (this.currentPlayerIndex !== attIdx) return;
        const attacker = this.players[attIdx];
        if (!attacker || !attacker.hand[cardIdx]) return;

        if (this._suitBlocked(attIdx, attacker.hand[cardIdx])) return;   // High Noon – Želízka
        // Fistful – Právo západu: vynucená karta musí ven jako první (viz _lawLocked).
        if (this._lawLocked(attIdx, attacker.hand[cardIdx])) return;
        // Fistful – Soudce: Vězení se vykládá před hráče (ostatní speciálky ne).
        if (this._judgeBlocks(attacker.hand[cardIdx])) return;

        const cardType = attacker.hand[cardIdx].type;
        // Velká vlaková loupež – Vlaková loupež: vlastní cesta (logic/trainRobbery.js).
        if (cardType === CardType.GTR_TRAIN_ROBBERY) return this._gtrPlayRobbery(attIdx, tarIdx, cardIdx);
        // …a Pytel peněz s cílem (kopie cílené hnědé karty).
        if (cardType === CardType.GTR_MONEY_BAG) { this._gtrPlayBag(cardIdx, tarIdx); return; }

        if (cardType !== CardType.GATLING && cardType !== CardType.INDIANS) {
            if (tarIdx === null || !this.players[tarIdx]) return;
        }

        const target = tarIdx !== null ? this.players[tarIdx] : null;
        // Údolí stínů – Duel s Duchem nemá smysl: prohrát (ztratit život) nemůže.
        if (cardType === CardType.DUEL && isVosGhost(target)) return;
        // Velká vlaková loupež – Vězeňský vagon: Duel zahraný jiným hráčem na něj nemá vliv.
        if (cardType === CardType.DUEL && gtrPrisonerShield(this, tarIdx, attIdx)) return;
        // Ozbrojení a nebezpeční – Šíp (na kohokoli, další cíle za vylepšení) a Squaw
        // (karta ve hře kohokoli, i vlastní). Cíle i platba se ověří PŘED zahráním (R18).
        const _adUp = (adOpts && adOpts.up) || 0;
        const _adPayArr = (adOpts && adOpts.pay) || [];
        if (cardType === CardType.AD_ARROW || cardType === CardType.AD_SQUAW) {
            const c0 = attacker.hand[cardIdx];
            if (!adUpgradeOk(this, attIdx, c0, _adUp, _adPayArr)) return;
            if (cardType === CardType.AD_ARROW) {
                const extra = (adOpts && adOpts.extra) || [];
                if (extra.length !== _adUp || !adArrowOk(this, attIdx, tarIdx, extra)) return;
            } else if (!adBoardTargets(this, attIdx).includes(tarIdx)) return;
        } else if (_adUp || _adPayArr.length) return;
        const card = attacker.hand.splice(cardIdx, 1)[0];

        if (card) this._trackCard(attIdx, card.type);
        // Divoký západ – Lee Van Kliff: paměť poslední hnědé karty (Vězení je modré,
        // takže se do ní nedostane).
        this._markBrownPlayed(attIdx, card);
        this.logEvent('special', { who: attacker.name, card: card.name, target: target ? target.name : null });

        if (card.type === CardType.JAIL) {
            const alreadyInJail = target.board.some(c => c.type === CardType.JAIL);
            if (target.role === "Sheriff" || alreadyInJail || !isInPlay(target)) {
                attacker.hand.splice(cardIdx, 0, card);
                this.checkSuzyLafayette(attacker);
                return;
            }
            // Apache Kid: kárové Vězení na něj nemá efekt (karta se odhodí naprázdno).
            if (this._apacheImmune(tarIdx, this._effSuit(card), attIdx)) {
                this.deck.discard(card);
                this.checkSuzyLafayette(attacker);
                this._processSpecialQueue();
                return;
            }
            // Vyložení (+ Johnny Kisch: odhodí všechna ostatní Vězení ve hře) jde přes
            // _placeOnTarget – Údolí stínů: cíl se smí vyhnout Útěkem / Mickem (F6).
            this._placeOnTarget(card, attIdx, tarIdx);
            return;
        }
        else if (card.type === CardType.RATTLESNAKE || card.type === CardType.BOUNTY || card.type === CardType.DUCH) {
            // Údolí stínů – Chřestýš / Odměna: „polož před libovolného hráče" (i sebe,
            // i šerifa), jen ne dvě karty stejného jména (vosPlaceTargetOk, core/valley.js).
            // Duch: před VYŘAZENÉHO hráče – tím se vrací do hry (isInPlay, core/distance.js).
            if (!vosPlaceTargetOk(this, tarIdx, card)) {
                attacker.hand.splice(cardIdx, 0, card);
                this.checkSuzyLafayette(attacker);
                return;
            }
            // Apache Kid: kárová karta na něj nemá efekt (pod Požehnáním/Prokletím
            // rozhoduje platná barva, jako u Vězení).
            if (this._apacheImmune(tarIdx, this._effSuit(card), attIdx)) {
                this.deck.discard(card);
                this.checkSuzyLafayette(attacker);
                this._processSpecialQueue();
                return;
            }
            // Vyložení, Duch (návrat do hry) i Johnny Kisch jdou přes _placeOnTarget
            // (logic/valley.js) – Chřestýši a Odměně se smí cíl vyhnout (F6).
            this._placeOnTarget(card, attIdx, tarIdx);
            return;
        }
        else if (card.type === CardType.AD_BOMB) {
            // Ozbrojení a nebezpeční – Bomba: „zahraj na libovolného hráče" (i sebe), se 3
            // žetony ze zásoby (adBombTargetOk, core/armed.js). Apache Kid: károvou Bombu
            // na něj zahrát nejde (karta se odhodí naprázdno, jako Vězení) – předat mu ji
            // ale jde, předání není zahrání. Vyložení a okno úniku jdou přes _placeOnTarget.
            if (!adBombTargetOk(this, attIdx, tarIdx)) {
                attacker.hand.splice(cardIdx, 0, card);
                this.checkSuzyLafayette(attacker);
                return;
            }
            if (this._apacheImmune(tarIdx, this._effSuit(card), attIdx)) {
                this.deck.discard(card);
                this.checkSuzyLafayette(attacker);
                this._processSpecialQueue();
                return;
            }
            this._placeOnTarget(card, attIdx, tarIdx);
            return;
        }
        else if (card.type === CardType.CAT_BALOU || card.type === CardType.PANIC) {
            this.deck.discard(card);
            // Apache Kid: kárová Panika!/Cat Balou na něj nemá efekt (žádný výběr karty).
            if (this._apacheImmune(tarIdx, this._effSuit(card), attIdx)) {
                this.checkSuzyLafayette(attacker);
                this._processSpecialQueue();
                return;
            }
            // Údolí stínů – cíl se smí vyhnout Útěkem / Mickem (F6, _enterTargetSelection).
            this._enterTargetSelection({
                attackerIdx: attIdx,
                targetIdx: tarIdx,
                sourceCardType: card.type,
            }, { evade: card.name, card });
            return;
        }
        else if (card.type === CardType.AD_ARROW) {
            // Šíp: platba vylepšení, pak obrana cíl po cíli (logic/armed.js).
            this.deck.discard(card);
            if (_adUp) this._adPay(attIdx, _adPayArr);
            this.checkSuzyLafayette(attacker);
            this._adArrowStart(attIdx, [tarIdx].concat((adOpts && adOpts.extra) || []), card);
            return;
        }
        else if (card.type === CardType.AD_SQUAW) {
            // Squaw: jako Bič z ruky; s vylepšením jde odhozená karta do ruky hráče.
            this.deck.discard(card);
            if (_adUp) this._adPay(attIdx, _adPayArr);
            // Apache Kid: kárová karta (Squaw je 3♦) na něj nemá efekt – jako Cat Balou.
            if (this._apacheImmune(tarIdx, this._effSuit(card), attIdx)) {
                this.checkSuzyLafayette(attacker);
                this._processSpecialQueue();
                return;
            }
            this._adBoardDiscard(attIdx, tarIdx, card.name, _adUp > 0);
            return;
        }
        else if (card.type === CardType.DUEL) {
            // Suzy Lafayette, které Duelem došly karty, si lízne AŽ PO duelu (FAQ Q22) –
            // hlídá to jeho konec (_respondAdvance / _advanceAfterLastLifeSave), tady jen
            // cesty, na kterých duel vůbec nezačne.
            this.deck.discard(card);
            // Apache Kid: kárový Duel (karta samotná ♦) na něj nemá efekt – odhodí se
            // naprázdno, žádná výměna Bang!. (Bang! zahrané JAKO reakce uvnitř duelu jsou
            // reakce, ne cílené karty, takže ty Apache zasáhnou bez ohledu na barvu.)
            // Zlatá horečka – Kalumet naopak v duelu neúčinkuje vůbec (dodatek), proto `duel`.
            if (this._apacheImmune(tarIdx, this._effSuit(card), attIdx, { duel: true })) {
                this.checkSuzyLafayette(attacker);
                this._processSpecialQueue();
                return;
            }
            // Údolí stínů – duelu se smí cíl vyhnout jen PŘED začátkem (F6, _startDuel).
            if (this._startDuel({
                active: true,
                originatorIdx: attIdx,
                targetIdx: tarIdx,
                initialTargetIdx: tarIdx,
                requiredCard: CardType.BANG,
                sourceCard: CardType.DUEL,
                responded: []
            }, true, card)) return;
            this._processSpecialQueue();
            return;
        }
        else if (card.type === CardType.GATLING || card.type === CardType.INDIANS) {
            this.deck.discard(card);
            this.checkSuzyLafayette(attacker);
            this.missesRequired = 1;
            this.missesPlayed = 0;
            this._massAttackSuit = this._effSuit(card);   // Apache Kid: kárový hromadný útok ho míjí
            this._massAttackName = card.name;   // UI: skutečná karta (Houfnice ≠ Kulomet)
            if (this._advanceMassAttack(attIdx, attIdx, card.type)) this._processSpecialQueue();
            return;
        }
        this._processSpecialQueue();
    },

    triggerBarrelDraw() {
        if (this.phase !== "BARREL_DRAW" || !this.pendingBarrelCheck?.active) return;
        const pbc = this.pendingBarrelCheck;
        this.pendingBarrelCheck = null;
        this.startBarrelCheck(pbc.targetIdx, pbc.attackerIdx, pbc.checksLeft, pbc.reason, pbc.sourceCard, pbc.bangEffect, pbc.sourceCardName, pbc.ricochet, pbc.missesNeeded, pbc.roulette, pbc.vos || null);
    },

    // Vyloží kartu (modrou i zelenou) na stůl. Nelze mít 2 karty stejného jména (D7).
    // Zelené karty se navíc orazí kolem tahu položení (`_playedTurn`) – nelze je aktivovat
    // ve stejném tahu (viz activateGreenCard).
    playBoardCard(player, cardIndex) {
        const card = player.hand[cardIndex];
        if (player.board.some(c => c.name === card.name)) {
            return false;
        }
        if (card.green) card._playedTurn = this.turnId;
        const placed = player.hand.splice(cardIndex, 1)[0];
        player.board.push(placed);
        // Johnny Kisch (Fistful): stejnojmenné karty vyložené kdekoli u stolu se odhodí.
        this._johnnyKischPurge(this.players.indexOf(player), placed.name, placed);
        // Ozbrojení a nebezpeční: zahraná modrá karta = 1 žeton (zelená ani oranžová ne).
        this._adQueueBlue(this.players.indexOf(player), placed);
        return false;
    },

    // `roulette` = sejmutí místo odhozu karty Vedle! v Ruské ruletě (Fistful, FAQ Q13).
    startBarrelCheck(targetIdx, attackerIdx, checksLeft, reason = "BARREL", sourceCard = null, bangEffect = false, sourceCardName = null, ricochet = null, missesNeeded = null, roulette = false, vos = null) {
        const target = this.players[targetIdx];
        const vosCtx = vos ? { vos } : {};

        if (this._checkRevealCount(target) > 1) {
            const checkContext = { reason, playerIdx: targetIdx, attackerIdx, checksLeft, boardIdx: null, active: false, sourceCard, sourceCardName, bangEffect, ricochet, missesNeeded, roulette, ...vosCtx };
            this.startLuckyDukeCheck(checkContext);
            return;
        }

        const checkCard = this.deck.draw({ toDiscard: true });
        this.deck.discard(checkCard);
        // Divoký západ – John Pain: ohlášený taker letí do cinematiky sejmutí (viz
        // _johnPainQueueCard) – odkrytá karta pak jde rovnou k němu, ne přes odhoz.
        const takerIdx = this._johnPainQueueCard(checkCard, targetIdx, { reveal: true });
        this.phase = "CHECKING";
        this.currentCheck = { active: true, reason, playerIdx: targetIdx, attackerIdx, card: checkCard, checksLeft, sourceCard, sourceCardName, bangEffect, ricochet, missesNeeded, roulette, johnPainIdx: takerIdx, ...vosCtx };
    },

    resolveCardSelection(attackerIdx, targetCardArea, targetCardIdx) {
        const sel = this.pendingSelection;
        if (!sel || sel.attackerIdx !== attackerIdx) return;

        // Ragtime/Rvačka (ignoreDistance) krade/odhazuje bez ohledu na vzdálenost.
        if (sel.sourceCardType === CardType.PANIC && sel.attackerIdx !== sel.targetIdx && !sel.ignoreDistance) {
            const dist = this.getDistance(sel.attackerIdx, sel.targetIdx);
            if (dist > 1) { return; }
        }
        // Ragtime (ignoreDistance) na VLASTNÍ stůl: z vlastní ruky se nekrade. Stejné
        // pravidlo jako ve startDiscardExtra, kde se cíl volí předem – tady se cílová
        // karta vybírá až po zahrání (Lee Van Kliff opakuje efekt, ne aktivaci).
        if (sel.ignoreDistance && sel.attackerIdx === sel.targetIdx && targetCardArea === 'hand') return;
        // Ozbrojení a nebezpeční – Bič a Squaw: „má vliv pouze na karty ve hře".
        if (sel.adNoHand && targetCardArea === 'hand') return;
        // Velká vlaková loupež – Cirkusácký vagon odhazuje kartu ve hře (ne z ruky), Vagon
        // s uhlím jen vagon.
        if (sel.isGtrCircus && targetCardArea === 'hand') return;
        if (sel.gtrRailOnly && !(targetCardArea === 'board' &&
            (this.players[sel.targetIdx]?.board || [])[targetCardIdx]?.railcar)) return;

        const attacker = this.players[sel.attackerIdx];
        const target = this.players[sel.targetIdx];

        // High Noon – Daltonové: hráč odhazuje MODROU kartu ze SVÉHO stolu. Z ruky se
        // nebere a zelené, oranžové ani vagony se nepočítají (daltonsCardOk). Neplatný klik radši ignoruj,
        // ať se výběr neposune na dalšího hráče, aniž by tenhle něco odhodil.
        if (sel.isDaltons) {
            const _dc = targetCardArea === 'weapon' ? target.weapon
                : targetCardArea === 'board' ? target.board[targetCardIdx] : null;
            if (!daltonsCardOk(_dc)) return;
        }

        // Údolí stínů – Henry Block (F7): kdo mu kartu bere nebo odhazuje, je NEJDŘÍV cílem
        // BANG!. Akce se pozastaví a dokončí ji _henryResume (logic/valley.js), až výstřel
        // doběhne – a jen když zloděj přežil. Daltonové (odhazuje sám Henry) a dělení mezi
        // Vulture Samy (Henry je mrtvý) se to netýká. Bez karty, kterou by šlo vzít, se
        // nestřílí. Rvačka spouští Henryho jednou za jeho kartu – každý cíl je vlastní výběr.
        if (!sel.isDaltons && !sel.isVultureSplit && !sel.isGtrCircus) {
            const tc = targetCardArea === 'hand' ? (target.hand.length ? target.hand[0] : null)
                     : targetCardArea === 'weapon' ? (target.weapon && target.weapon.id !== -1 ? target.weapon : null)
                     : (target.board[targetCardIdx] || null);
            if (tc && this._henrySuspend(sel.targetIdx, sel.attackerIdx, {
                    kind: 'SELECTION', sel, area: targetCardArea, cardIdx: targetCardIdx,
                    cardId: targetCardArea === 'hand' ? null : tc.id })) {
                this.pendingSelection = null;
                return;
            }
        }

        let cardToMove = null;

        if (targetCardArea === 'hand') {
            const randomIndex = Math.floor(Math.random() * target.hand.length);
            cardToMove = target.hand.splice(randomIndex, 1)[0];
        }
        else if (targetCardArea === 'weapon') {
            // Colt .45 je jen výchozí dostřel, ne karta – vzít ani odhodit se nedá.
            if (target.weapon && target.weapon.id !== -1) {
                cardToMove = target.weapon;
                target.weapon = { id: -1, name: "Colt .45", type: CardType.WEAPON, props: { range: 1 } };
            }
        }
        else if (targetCardIdx >= 0 && target.board[targetCardIdx]) {
            // (-1 = karta, kterou šlo vzít, mezitím zmizela – Henry Block, viz _henryCardPos)
            cardToMove = target.board.splice(targetCardIdx, 1)[0];
        }
        // Henry Block: kterou kartu dokončená akce vzala (animace, _henryMoveAnim).
        if (this._henryPass && cardToMove) this._henryMovedId = cardToMove.id;

        // Velká vlaková loupež – Odškodnění: kartu bere / odhazuje jiný hráč, nebo k tomu
        // majitele donutí (Cirkusácký vagon – vybírá si ji sám, ale nutí ho ten, kdo vagon
        // použil). Daltonové jsou událost, dělení mezi Vulture Samy bere mrtvému.
        if (cardToMove && !sel.isDaltons && !sel.isVultureSplit) {
            this._gtrRefund(sel.targetIdx, sel.isGtrCircus ? this._gtrCircus?.byIdx : sel.attackerIdx, cardToMove);
        }
        if (cardToMove) {
            if (sel.sourceCardType === CardType.PANIC) {
                // Velká vlaková loupež: ukradený vagon jde před zloděje, ne do ruky.
                this._gtrTake(attacker, cardToMove);
            } else {
                this.deck.discard(cardToMove);
            }
        }

        const srcType = sel.sourceCardType === 'Panika!' ? 'krade' : 'zahazuje';
        this.logEvent('special', { who: attacker.name, card: `${srcType} kartu`, target: target.name, area: targetCardArea, taken: cardToMove?.name });

        const wasBrawl = sel.isBrawl;
        const wasVultureSplit = sel.isVultureSplit;
        const wasDaltons = sel.isDaltons;
        const wasCircus = sel.isGtrCircus;
        // Dělení karet mezi Samy: klik do oblasti, kde už nic neleží, nic nepřesune –
        // výběr proto nech běžet dál (jinak by se dělení zacyklilo na kartách, které
        // nikdo nemůže vzít, protože tam nejsou).
        if (wasVultureSplit && !cardToMove) return;
        this.pendingSelection = null;
        this.checkSuzyLafayette(attacker);
        this.checkSuzyLafayette(target);
        if (wasVultureSplit) {
            // Dělení karet mrtvého mezi víc Vulture Samů: na řadu jde druhý Sam,
            // dokud karty nedojdou (viz logic/characters.js).
            this._advanceVultureSplit();
        } else if (wasBrawl) {
            // Rvačka: pokračuj dalším cílem ve frontě (každý ostatní odhodí 1 kartu).
            this._advanceBrawl();
        } else if (wasCircus) {
            // Velká vlaková loupež – Cirkusácký vagon: další hráč po směru.
            this._gtrCircusNext();
        } else if (wasDaltons) {
            // High Noon – Daltonové: na řadu jde další hráč, po posledním se dokončí
            // start tahu (viz logic/highNoon.js).
            this._resumeDaltons();
        } else {
            this.phase = "PLAY";
            this._processSpecialQueue();
        }
    },

    // `start` = první volání útoku (zahrání karty): Sgt. Blaze si tu bere volbu, koho
    // vyjmout (`_massAttackSkip`, platí do konce útoku).
    // Vrací `true`, když útok pokračuje (odpovídá další cíl), a `false`, když doběhl – to už
    // si frontu odložených akcí pustil SÁM. Volající ji proto smí spustit jen po `true`:
    // druhé spuštění by přepsalo fázi, kterou to první právě založilo (Limonádový Jim
    // přišel o nabídku, když si po něm líznul Bart Cassidy).
    _advanceMassAttack(currentPlayerIdx, originatorIdx, sourceCard, start = false) {
        // Ozbrojení a nebezpeční – Šíp jede po cestě Indiánů, jen se svým seznamem cílů.
        if (sourceCard === CardType.INDIANS && this._adArrow) return this._adArrowNext(originatorIdx);
        if (start) this._massAttackSkip = this._blazeTake();
        let nextTarget = (currentPlayerIdx + 1) % this.players.length;
        let loopCount = 0;

        // Přeskoč hráče mimo hru (duch při Městě duchů zůstává cílem) i Apache Kida,
        // když je hromadný útok kárový (imunita vůči ♦).
        while (
            nextTarget !== originatorIdx &&
            (!isInPlay(this.players[nextTarget]) || isVosGhost(this.players[nextTarget]) ||
             nextTarget === this._massAttackSkip ||
             this._apacheImmune(nextTarget, this._massAttackSuit, originatorIdx) ||
             // Velká vlaková loupež – Vězeňský vagon: Indiáni zahraní jiným ho míjí.
             (sourceCard === CardType.INDIANS && gtrPrisonerShield(this, nextTarget, originatorIdx))) &&
            loopCount < this.players.length
        ) {
            nextTarget = (nextTarget + 1) % this.players.length;
            loopCount++;
        }

        if (nextTarget === originatorIdx || loopCount >= this.players.length) {
            this._massAttackCardId = null;   // K zemi! (Velká vlaková loupež): Kulomet doběhl
            this._massAttackSkip = null;     // Sgt. Blaze: vyjmutí platilo jen pro tenhle útok
            this._chronShotDone();
            this.pendingResponse.active = false;
            this.phase = "PLAY";
            this._processSpecialQueue();
            return false;
        }

        const target = this.players[nextTarget];
        let barrelChecksLeft = 0;
        let barrelReason = "BARREL";

        if (sourceCard === CardType.GATLING) {
            // Belle Star útočí (originator) / Laso → Barel neplatí; Jourdonnaisova vrozená ano.
            const hasBarrelCard = !this._boardDead() && !this._belleIgnoresBoard(originatorIdx) &&
                                  target.board.some(c => c.type === CardType.BARREL);
            if (hasAbility(target, "Jourdonnais") && hasBarrelCard) {
                barrelChecksLeft = 2;
                barrelReason = "JOURDONNAIS";
            } else if (hasAbility(target, "Jourdonnais")) {
                barrelChecksLeft = 1;
                barrelReason = "JOURDONNAIS";
            } else if (hasBarrelCard) {
                barrelChecksLeft = 1;
                barrelReason = "BARREL";
            }
        }

        // UI: skutečně zahraná karta (Houfnice se chová jako Kulomet, ale jmenuje se jinak).
        const sourceName = this._massAttackName || sourceCard;
        // Kronika: každý cíl hromadného útoku je samostatný výstřel (vlastní výsledek).
        this._chronEnsureShot(originatorIdx, nextTarget, sourceName, null, true);

        if (barrelChecksLeft > 0) {
            this.pendingBarrelCheck = {
                active: true, targetIdx: nextTarget, attackerIdx: originatorIdx,
                checksLeft: barrelChecksLeft, reason: barrelReason, sourceCard: sourceCard,
                sourceCardName: sourceName
            };
            this.phase = "BARREL_DRAW";
        } else {
            this.pendingResponse = {
                active: true, originatorIdx: originatorIdx, targetIdx: nextTarget,
                requiredCard: sourceCard === CardType.GATLING ? CardType.MISSED : CardType.BANG,
                sourceCard: sourceCard, sourceCardName: sourceName, responded: []
            };
            // Hromadný útok (Kulomet/Indiáni): vždy jen 1 vedle/bang na cíl – Slabův
            // bonus (2 vedle) platí jen na obyčejný Bang, ne na Kulomet.
            this.missesRequired = 1;
            this.missesPlayed = 0;
            this.phase = "RESPOND";
        }
        return true;
    },

    // `missesNeeded` = explicitní počet karet Vedle! (Odstřelovač 2, zbytek po úspěšném
    // barelu 1). null → spočítá se ze Slaba the Killer.
    waitForMissed(targetIdx, attackerIdx, sourceCard = CardType.BANG, bangEffect = false, sourceCardName = null, ricochet = null, missesNeeded = null, vos = null) {
        const attacker = this.players[attackerIdx];
        this.pendingResponse = {
            active: true,
            originatorIdx: attackerIdx,
            targetIdx: targetIdx,
            requiredCard: CardType.MISSED,
            sourceCard: sourceCard,
            sourceCardName: sourceCardName || sourceCard,
            bangEffect: bangEffect,
            ricochet,
            responded: [],
            ...(vos ? { vos } : {})
        };
        if (!this.missesPlayed || this.missesPlayed === 0) {
            // Bang-efekt: Slabův bonus (2× Vedle!) neplatí → vždy 1.
            this.missesRequired = missesNeeded ||
                ((!bangEffect && hasAbility(attacker, "Slab the Killer") && sourceCard !== CardType.GATLING) ? 2 : 1);
            this.missesPlayed = 0;
        }
        this.phase = "RESPOND";
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = PlayMixin;
} else {
    Object.assign(GameState.prototype, PlayMixin);
}
})();
