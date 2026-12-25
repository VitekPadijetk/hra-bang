// logic/combat.js — mixin GameState: zranění, smrt hráče, Sid Ketchum záchrana,
// dynamitové zásahy. Připojuje se na GameState.prototype. Viz „Mixin pattern" v CLAUDE.md.
(function () {
const CombatMixin = {
    // `opts.killerIdx` = kdo zabil, když to NENÍ hráč na tahu (Údolí stínů: výstřel zpět
    // Opětovné palby, Evelyn, Dvojitá rána). Bez něj se za zabijáka bere hráč na tahu
    // (handlePlayerDeath) – u Duelu se tím vědomě nic nemění (plán §2.5).
    handleDamage(targetIdx, attackerIdx = null, opts = null) {
        let target = this.players[targetIdx];
        if (!target) return;
        if (target.health <= 0) {
            // Duch (Město duchů) na nule: zásah ho míjí. Kronika: výstřel dopadl, ale bez
            // ztráty života (jinak by zůstal bez výsledku).
            this.logEvent('shot_end', { who: target.name, wi: targetIdx, outcome: 'zasah', note: 'bez ztráty života' });
            return;
        }

        target.health--;
        target.stats.damageTaken++;
        if (attackerIdx !== null && attackerIdx !== targetIdx) {
            this.players[attackerIdx].stats.damageDealt++;
        }

        const attName = attackerIdx !== null ? this.players[attackerIdx]?.name : null;
        this.logEvent('damage', { who: target.name, wi: targetIdx, hp: `${target.health + 1}→${target.health}`,
                                  by: attName, bi: attackerIdx });

        // Zlatá horečka: valoun za KAŽDÉ způsobené zranění – jedna karta, která zraní víc
        // hráčů, jich přinese víc (Kulomet v 5 hráčích a třech zásazích = 3 valouny).
        // Tohle je JEDINÉ místo, kde valoun útočníkovi přibývá: hromadné útoky (Kulomet,
        // Indiáni), Duel i obyčejný Bang! sem chodí jednou za oběť. Co jde mimo, mimo
        // patří – u dynamitu, událostí a vlastní pokuty nikdo nikomu nic *nezpůsobil*.
        if (attackerIdx !== null && attackerIdx !== targetIdx) this._gainNugget(attackerIdx);
        // …a REAKCE OBĚTI (Boty, Talisman, Simeon Picos) jde přes společný trychtýř,
        // protože platí i pro zdroje mimo handleDamage (R5, logic/goldRush.js).
        this._afterLifeLost(targetIdx, { attackerIdx, last: target.health <= 0 });

        if (target.health <= 0) {
            target.health = 0;
            // High Noon – Město duchů: duch během svého tahu umřít nemůže. Zásah mu život
            // sebere (klidně i ten, který si naléčil), ale srazí ho jen na nulu – tam už
            // ho další zásahy míjejí (early return nahoře). Schopnosti za ztrátu života
            // (Bart Cassidy, El Gringo) se pod tím spustí normálně.
            if (!target._ghost) {
                // Velká vlaková loupež – Ironhorse střílí bez útočníka: vyřazení nikdo
                // nezpůsobil (žádná odměna za banditu ani pokuta šerifovi), ne hráč na tahu.
                const killer = opts && opts.killerIdx != null ? opts.killerIdx
                    : (attackerIdx === null && this._gtrIronhorse) ? null : undefined;
                this.handlePlayerDeath(targetIdx, killer);
                // Vagon duchů: hráč zůstal ve hře (Duch) – život přišel, takže schopnosti
                // za zásah (Bart Cassidy, El Gringo) běží dál jako u přežitého zásahu.
                if (!isVosGhost(target)) return;
            }
        }

        this._afterHit(targetIdx, attackerIdx, !!(opts && opts.aim));
    },

    // Schopnosti OBĚTI za zásah, který přežila (Bart Cassidy, El Gringo, Julie Cutter) –
    // společné pro obyčejný zásah a pro poslední život zachráněný Pivem (_lastLifeHit).
    // `aim` = jeden ze zásahů Dvojité rány (Julie snímá až po posledním, _vosAimTail).
    _afterHit(targetIdx, attackerIdx, aim = false) {
        const target = this.players[targetIdx];
        if (hasAbility(target, "Bart Cassidy")) {
            this.specialActionQueue.push({ type: 'BART_DRAW', playerIdx: targetIdx });
        }
        if (hasAbility(target, "El Gringo") && attackerIdx !== null && attackerIdx !== targetIdx) {
            const attacker = this.players[attackerIdx];
            if (attacker && isInPlay(attacker) && attacker.hand.length > 0) {   // i Duchovi
                this.specialActionQueue.push({ type: 'EL_GRINGO_STEAL', playerIdx: targetIdx, attackerIdx });
            }
        }
        // Ozbrojení a nebezpeční – Julie Cutter: zásah od jiného hráče přežila → sejmutí
        // (frontou, jedno za událost – viz _adJulieQueue v logic/armed.js).
        this._adJulieQueue(targetIdx, attackerIdx, aim);
    },

    // Zásah na POSLEDNÍ život, který hráč zachránil Pivem / Sidem / Batohem: život ztratil
    // a hned si ho doplnil. „If Bart Cassidy plays immediately a Beer card, saving himself,
    // he will be able to draw the card due to the lost life point" (FAQ Q17) – takže se na
    // něj váže všechno, co na jiný ztracený život: valoun útočníka, Simeon Picos, Bart,
    // El Gringo i Julie Cutter. Boty a Talisman ne (`last`: „neúčinkují při ztrátě
    // posledního života"). `attackerIdx` null = dynamit, Pravé poledne, pokuta.
    _lastLifeHit(playerIdx, attackerIdx = null, aim = false) {
        const p = this.players[playerIdx];
        p.stats.damageTaken++;
        if (attackerIdx !== null && attackerIdx !== playerIdx) {
            this.players[attackerIdx].stats.damageDealt++;
            this._gainNugget(attackerIdx);
        }
        this._afterLifeLost(playerIdx, { attackerIdx, last: true });
        this._afterHit(playerIdx, attackerIdx, aim);
    },

    sidSaveDiscard(playerIdx, cardIdx) {
        if (this.phase !== "SID_SAVE" || !this.pendingSidSave) return;
        if (this.pendingSidSave.playerIdx !== playerIdx) return;
        const p = this.players[playerIdx];
        if (!p || !p.hand[cardIdx]) return;

        this.deck.discard(p.hand.splice(cardIdx, 1)[0]);

        if (!this.pendingSidSave.firstDiscarded) {
            this.pendingSidSave.firstDiscarded = true;
            return;
        }

        p.health = 1;
        this.logEvent('special', { who: p.name, card: 'Sid Ketchum (záchrana 2 kartami)' });
        this.pendingSidSave = null;
        this._resumeAfterSpecial();
    },

    handlePlayerDeath(deadIdx, explicitKillerIdx = undefined) {
        // Divoký západ – Teren Kill: „pokaždé, když by měl být vyřazen, sejme kartu".
        // Vyřazení se tím POZASTAVÍ (hráč se drží na 1 životě a rozjede se sejmutí);
        // sem se vrátí, jen když padl pik. Viz _terenKillCheck (logic/wildWest.js).
        if (this._terenKillCheck(deadIdx, explicitKillerIdx)) return;
        // Velká vlaková loupež – Vagon duchů: místo vyřazení zůstává ve hře s nulou
        // životů (stane se Duchem, isVosGhost). Volající to poznají podle isVosGhost.
        if (this._gtrGhostCarSave(deadIdx)) return;
        const deadPlayer = this.players[deadIdx];
        const killerIdx = explicitKillerIdx === undefined ? actingIdx(this) : explicitKillerIdx;
        const killer = killerIdx !== null ? this.players[killerIdx] : null;

        this._deathAnimPlayerIdx = deadIdx;
        // Ozbrojení a nebezpeční: žetony z postavy do zásoby (R14).
        this._adLeavePlay(deadIdx);

        // A Fistful of Cards – Mrtvý muž: kdo padl jako PRVNÍ (ten se ve svém tahu vrací).
        // Zapisuje se nezávisle na zapnutém rozšíření – je to laciné a `_roleRevealed`
        // zároveň řeší redakci: jednou odhalená role zůstane veřejná i po návratu do hry
        // (`health <= 0` už tehdy neplatí, viz redactState v server/rooms.js).
        if (this._firstDeadIdx === null || this._firstDeadIdx === undefined) this._firstDeadIdx = deadIdx;
        deadPlayer._roleRevealed = true;

        // Snapshot karet PŘED přesunem (animace odhozu/krádeže – Návrh 2): modré karty
        // (player.board, pořadí nejstarší→nejnovější), zbraň (jen skutečná, ne Colt),
        // a ruka. Identity jsou po odhození/sebrání veřejné → posílají se všem.
        // Zlatá horečka: vybavení (veřejné, leží lícem vzhůru) letí pod balíček vybavení,
        // ne do odhozu ani k Vulture Samovi – viz _gearDropAll níž.
        this._deathAnimData = this._deathAnimData || {};
        this._deathAnimData[deadIdx] = {
            blue: deadPlayer.board.map(c => ({ id: c.id })),
            weapon: (deadPlayer.weapon && deadPlayer.weapon.id !== -1) ? { id: deadPlayer.weapon.id } : null,
            hand: deadPlayer.hand.map(c => ({ id: c.id })),
            gear: this._gearAnimList(deadPlayer.gear),
        };

        // Vulture Samů může být u stolu víc – prakticky Vulture Sam + Vera Custer, která
        // jeho schopnost zrovna kopíruje. Pořadí = po směru hodinových ručiček od mrtvého
        // (první za ním si vybírá první kartu), viz _startVultureSplit v logic/characters.js.
        const vultures = [];
        for (let step = 1; step <= this.players.length; step++) {
            const i = (deadIdx + step) % this.players.length;
            const p = this.players[i];
            if (i === deadIdx || !p || !isInPlay(p)) continue;   // duch (Město duchů) sbírá taky
            if (hasAbility(p, "Vulture Sam")) vultures.push(i);
        }

        // Skutečná zbraň (ne výchozí Colt) jde do hry stejně jako modré/ruka – buď ji sebere
        // Vulture Sam, nebo padne do odhozu. Dřív se ztrácela (jen se resetovala na Colt).
        const deadWeapon = (deadPlayer.weapon && deadPlayer.weapon.id !== -1) ? [deadPlayer.weapon] : [];
        const deadCardCount = deadPlayer.hand.length + deadPlayer.board.length + deadWeapon.length;

        if (vultures.length > 1 && deadCardCount > 0) {
            // Dva a víc Samů → karty se DĚLÍ: střídavě si berou po jedné (jako Panika –
            // z ruky náhodně, ze stolu konkrétní kartu), dokud karty nedojdou. Hra se do
            // té doby pozastaví; karty zůstávají u mrtvého, aby bylo z čeho vybírat.
            // Fronta: VULTURE_SPLIT je před odměnou za banditu (ta se přidává níž).
            this.pendingVultureSplit = { deadIdx, pickers: vultures, next: 0 };
            this.specialActionQueue.push({ type: 'VULTURE_SPLIT' });
        } else {
            if (vultures.length === 1) {
                const vulture = this.players[vultures[0]];
                // Velká vlaková loupež: vagony mrtvého jde Sam vyložit před sebe (_gtrTake).
                [...deadPlayer.hand, ...deadPlayer.board, ...deadWeapon].forEach(c => this._gtrTake(vulture, c));
                this.checkSuzyLafayette(vulture);
            } else {
                this.deck.discard(...deadPlayer.hand, ...deadPlayer.board, ...deadWeapon);
            }

            deadPlayer.hand = [];
            deadPlayer.board = [];
            deadPlayer.weapon = { id: -1, name: "Colt .45", type: CardType.WEAPON, props: { range: 1 } };
        }

        // Zlatá horečka – Wanted: „Kdo toho hráče vyřadí, lízne si 2 karty a vezme si
        // 1 valoun." Číst se to musí TEĎ, dřív než _gearDropAll vybavení mrtvého uklidí;
        // odměna se pak vyplácí níž, mezi odměnou za banditu a pokutou šerifa (viz tam).
        // `_gearOn` v sobě nese Laso i Belle Star (R10) – vypnuté Wanted neodměňuje.
        const wantedBounty = this._gearOn(deadPlayer, 'ZH_WANTED');

        // Zlatá horečka: koupené vybavení jde na spodek balíčku vybavení lícem vzhůru
        // a Vulture Sam ho NEZÍSKÁVÁ. Že se do jeho hrsti nemá jak dostat, plyne z toho,
        // že `player.gear` je vlastní pole vedle `board` (rozhodnutí R3) – tady se jen
        // uklidí, ať karty nezůstanou viset u vyřazeného hráče. Viz logic/goldRush.js.
        this._gearDropAll(deadIdx);
        this._loseNuggets(deadIdx);

        // Dodge City – reakce na vyřazení JINÉ postavy (nezáleží, kdo zabil):
        // Greg Digger +2 životy (do maxima), Herb Hunter lízne 2 karty (kill-reward fronta).
        // Herb je ve frontě PŘED odměnou za banditu: schopnost postavy se vyhodnotí dřív
        // než odměna za roli (a u zabijáka-Herba se tak jeho 2 karty nesmíchají s 3 kartami).
        // Platí i duchovi na jeho tahu (Město duchů – schopnosti mu fungují, FAQ Q09) a stínu.
        // Duch (Údolí stínů) schopnost má, jen se léčit nemůže: Herb Hunter líže, Greg ne.
        this.players.forEach((p, idx) => {
            if (idx === deadIdx || !isInPlay(p)) return;
            if (hasAbility(p, "Greg Digger") && canHeal(p)) {
                const before = p.health;
                p.health = Math.min(p.health + 2, p.maxHealth);
                if (p.health > before) this._logHeal(p, before, { card: 'Greg Digger' });
            }
            if (hasAbility(p, "Herb Hunter")) {
                this.specialActionQueue.push({ type: 'KILL_REWARD', playerIdx: idx, cardsNeeded: 2 });
            }
        });

        // Hra pro 3 (Město duchů): 3 karty dostane každý, kdo někoho vyřadil, bez ohledu na
        // role. Kdo vyřadil SVÉHO určeného nepřítele (TARGET_3P), hru tím vyhrál – zabije-li
        // ho někdo jiný (nebo dynamit, tedy nikdo), novým cílem obou zbylých je zůstat
        // naživu jako poslední, což řeší samo evaluateWinner3p.
        if (this.mode3p) {
            if (killerIdx !== null && killerIdx !== deadIdx) {
                this.specialActionQueue.push({ type: 'KILL_REWARD', playerIdx: killerIdx, cardsNeeded: 3 });
                // Divoký západ (karta vespod): cíle v kruhu přestávají platit, vyhrává
                // poslední živý – nárok se tedy nezískává (viz core/winCondition.js).
                if (killer && TARGET_3P[killer.role] === deadPlayer.role
                    && !this.hasEvent('DIVOKY_ZAPAD')) this._winClaim3p = killerIdx;
            }
        }
        else if (deadPlayer.role === "Outlaw" && killerIdx !== null && killerIdx !== deadIdx) {
            this.specialActionQueue.push({ type: 'KILL_REWARD', playerIdx: killerIdx, cardsNeeded: 3 });
        }

        // Pokuta za zabití vlastního pomocníka. Ve hře pro 3 šerif není, takže tahle větev
        // tam nikdy nespustí (podmínka na roli Sheriff se nesplní). Podmínka se počítá
        // zvlášť, protože ji potřebuje i Wanted hned pod ní.
        const sheriffPenalty = deadPlayer.role === "Deputy" && killer && killer.role === "Sheriff";

        // Zlatá horečka – Wanted: odměna se PŘIČÍTÁ k odměně za banditu (2 + 3 karty,
        // 1 + 1 valoun), proto stojí až za ní. A stojí PŘED pokutou šerifa, protože
        // „nejprve si vezme 2 karty a teprve pak odhodí celou ruku" (viz _gearWantedReward).
        if (wantedBounty && killerIdx !== null && killerIdx !== deadIdx) {
            this._gearWantedReward(killerIdx, { loseHand: sheriffPenalty });
        }

        if (sheriffPenalty) {
            // Je-li šerif jedním z dělících se Vulture Samů, „first Vulture Sam gets all the
            // cards, then he discards all of his cards" (FAQ Q18) → pokuta až po dělení
            // (_finishVultureSplit).
            const vs = this.pendingVultureSplit;
            if (vs && vs.deadIdx === deadIdx && vs.pickers.includes(killerIdx)) vs.penalty = { playerIdx: killerIdx };
            else this._sheriffPenalty(killerIdx);
        }

        const killerName = killerIdx !== null ? this.players[killerIdx]?.name : 'dynamit';
        let deathReward = null;
        if (this.mode3p) {
            if (killerIdx !== null && killerIdx !== deadIdx) deathReward = `${killerName} +3 karty`;
            if (this._winClaim3p !== null) deathReward += ' a vyhrává (vlastní cíl)';
        }
        // Odměnu za banditu dostává jen zabiják, který není on sám (a není to dynamit) –
        // stejná podmínka jako u fronty KILL_REWARD výš, jinak by log sliboval karty mrtvému.
        else if (deadPlayer.role === "Outlaw" && killerIdx !== null && killerIdx !== deadIdx) deathReward = `${killerName} +3 karty`;
        else if (deadPlayer.role === "Deputy" && this.players[killerIdx]?.role === "Sheriff") deathReward = `Šerif ${killerName} ztrácí všechny karty`;
        this.logEvent('death', { who: deadPlayer.name, wi: deadIdx, role: deadPlayer.role, killer: killerName,
                                 bi: killerIdx, reward: deathReward });

        this.checkWinCondition();

        // Divoký západ – Zuřivá Doroty: po dobu vypůjčeného sedadla NENÍ
        // `currentPlayerIndex` hráč na tahu, ale poručený. Tah končí jen tehdy, když
        // umřel ten, komu tah patří (`_turnOwner`, logic/wildWest.js) – jinak by se
        // smrtí poručeného tah ukončil za nevinného a smrt poroučejícího by naopak
        // zůstala bez posunu.
        if (!this.winner && deadIdx === this._turnOwner() &&
            (this.phase === "PLAY" || this.phase === "DRAW")) {
            this._autoEndTurnPending = true;
            this._deadPlayerIdx = deadIdx;
        }
    },

    // Šerif zabil pomocníka: odhodí ruku, karty před sebou, zbraň i vybavení Zlaté horečky
    // (její FAQ Q04). Suzy Lafayette si za prázdnou ruku lízne.
    _sheriffPenalty(killerIdx) {
        const killer = this.players[killerIdx];
        const killerWeapon = (killer.weapon && killer.weapon.id !== -1) ? [killer.weapon] : [];
        const gear = this._gearAnimList(killer.gear);
        // Snapshot PŘED přesunem: klient odhodí šerifovy karty stejnou animací jako
        // při smrti (po jedné do odhozu), jen bez poklesu životů a bez odhalení role –
        // a Colt .45 mu zůstává. Emituje server/anim.js (emitDeathAnim).
        if (killer.hand.length || killer.board.length || killerWeapon.length || gear.length) {
            this._sheriffPenaltyAnim = {
                playerIdx: killerIdx,
                blue: killer.board.map(c => ({ id: c.id })),
                weapon: killerWeapon.length ? { id: killerWeapon[0].id } : null,
                hand: killer.hand.map(c => ({ id: c.id })),
                gear,
            };
        }
        this.deck.discard(...killer.hand, ...killer.board, ...killerWeapon);
        killer.hand = []; killer.board = [];
        killer.weapon = new Card(-1, "Colt .45", CardType.WEAPON, null, null, { range: 1 });
        this._gearDropAll(killerIdx);
        this.checkSuzyLafayette(killer);
    },

    // Obrana skončila smrtí HRÁČE NA TAHU – prohrál Duel, který sám zahrál, nebo ho zabil
    // výstřel mimo pořadí (Údolí stínů: Opětovná palba, Dvojitá rána na sebe). Smrt přišla
    // ve fázi RESPOND / DYNAMITE_DAMAGE, takže ji handlePlayerDeath tahu nepřipsal
    // (_autoEndTurnPending se nastavuje jen ve fázi PLAY/DRAW) a mrtvý by zůstal na tahu
    // – dorovná se to tady. Vrací true, když si posun tahu vzala tahle cesta (volající
    // pak už nesahá na frontu ani na fázi).
    _turnOwnerGone() {
        if (this.winner) return true;
        const o = this._turnOwner();
        if (isInPlay(this.players[o])) return false;
        if (this._vosShots) this._vosShots.length = 0;
        this.phase = "PLAY";
        this.targetPlayer = null;
        this.currentAttacker = null;
        this._pruneSuzyQueue();
        if (this.specialActionQueue.length) {
            // Odměna za vyřazení (bandita, Herb Hunter, Vulture Sam…) musí doběhnout dřív,
            // než začne další hráč – stejně jako u smrti na dynamit.
            this._continueAfterQueue('NEXT_TURN');
            this._processSpecialQueue();
        } else {
            this._autoEndTurnPending = true;
            this._deadPlayerIdx = o;
        }
        return true;
    },

    // ── DYNAMIT: hráč klikne na životy (1 hit z 3) ────────────────────────────
    // Kam se pokračuje, až jsou klikané zásahy dobrané (`pendingDynamiteDamage.resume`).
    // Mluví stejným slovníkem jako pokračování po frontě (AFTER_QUEUE, logic/characters.js):
    //   CHECKS     – dynamit/Chřestýš/Bomba vybuchly uprostřed kontrol na začátku tahu →
    //                kontrola Vězení a fáze lízání.
    //   BEGIN_TURN – Ruská ruleta (Fistful) přišla z krokovače startu tahu (krok 3), takže
    //                se vrací do NĚJ – jen dokud hráč na tahu žije (ruleta může vyřadit
    //                kohokoli u stolu), jinak CHECKS.
    //   NEXT_TURN  – Madam Zuzana (Divoký západ): penalizace přišla z KONCE tahu, vrací se
    //                do něj – rovnou na Vendetu, která je hned za ní.
    //   GAG        – Roubík: pokuta PŘERUŠILA rozehranou fázi, vrací se přesně do ní
    //                (`_gagResume`) a rovnou zkusí nasadit další pokutu.
    // Navíc dva návraty, které patří jen klikaným zásahům:
    //   RESPOND_TAIL – Dvojitá rána (Údolí stínů): zásahy patří obraně proti BANG!u, takže
    //                se dohrává její konec (fronta, další výstřel) – frontu bere sám.
    //   QUEUE      – Bomba (Ozbrojení) vybuchla uprostřed tahu z fronty odložených akcí ve
    //                fázi PLAY, takže se tam vrací.
    // `afterQueue: true` = až se dobere fronta odložených akcí (`_continueAfterQueue`).
    // Klikané zásahy zrušené záchranou (Pivo, Sid, Batoh – logic/response.js): zbývají-li
    // další, doběhne nejdřív fronta (líznutí Barta, Molly…) a hra se přes interruptedPhase
    // vrátí do DYNAMITE_DAMAGE; jinak se po frontě pokračuje podle `resume`.
    _damageClickSaved(pdd) {
        if (pdd.hitsLeft > 0) { this._processSpecialQueue(); return; }
        this.pendingDynamiteDamage = null;
        // Dvojitá rána: konec obrany si frontu bere sám (viz _vosSavedClick).
        if (pdd.resume === 'RESPOND_TAIL') { this._vosAimTail(); return; }
        this._pruneSuzyQueue();
        if (this.specialActionQueue.length > 0) {
            this._afterDamageClicks(pdd.resume, true);
            this._processSpecialQueue();
        } else {
            this._afterDamageClicks(pdd.resume, false);
        }
    },

    _afterDamageClicks(resume, afterQueue) {
        if (resume === 'RESPOND_TAIL') { this._vosAimTail(); return; }
        // Bomba: fáze se obnoví hned (ne přes interruptedPhase – tu mohlo přepsat líznutí
        // Barta Cassidyho mezi zásahy na DYNAMITE_DAMAGE); s `afterQueue` frontu dobere volající.
        if (resume === 'QUEUE') {
            const back = this.interruptedPhase && this.interruptedPhase !== 'DYNAMITE_DAMAGE'
                ? this.interruptedPhase : 'PLAY';
            this.phase = back;
            this.interruptedPhase = null;
            if (!afterQueue) this._resumeAfterSpecial();
            return;
        }
        const kind = (resume === 'BEGIN_TURN' && !isInPlay(this.getCurrentPlayer())) ? 'CHECKS' : (resume || 'CHECKS');
        if (afterQueue) { this._continueAfterQueue(kind); return; }
        this._runAfterQueue(kind);
    },

    takeDynamiteHit(playerIdx) {
        if (this.phase !== "DYNAMITE_DAMAGE") return;
        const pdd = this.pendingDynamiteDamage;
        if (!pdd || pdd.playerIdx !== playerIdx) return;
        // Údolí stínů – Obětavý skok (F8, R9): každý klikaný zásah je jeden život, kterému
        // smí jiný hráč mimo svůj tah zabránit. Rozhodnutí sem vrátí `_vosSaveContinue`.
        const _save = this._vosSaveGate(playerIdx, 'CLICK');
        if (_save === 'WAIT') return;
        if (_save === 'SAVED') { this._vosSavedClick(); return; }
        // Údolí stínů – zásah S ÚTOČNÍKEM (Dvojitá rána): jde přes handleDamage, takže se
        // veze valoun, El Gringo, Bart Cassidy, Teren Kill i zabiják (R8).
        if (pdd.attackerIdx != null) { this._vosAimClick(playerIdx); return; }
        // Kam se po dobrání zásahů pokračuje – sebrat PŘED vynulováním pendingu.
        const resume = pdd.resume;

        const p = this.players[playerIdx];
        p.health--;
        p.stats.damageTaken++;
        this.logEvent('dynamite', { who: p.name, hp: p.health, hitsLeft: pdd.hitsLeft - 1 });
        // Zlatá horečka: klikaný zásah (dynamit, Madam Zuzana, Roubík) jde mimo
        // handleDamage – útočník žádný není, takže valoun nikomu nepatří, ale reakce
        // oběti (Boty, Talisman, Simeon Picos) platí i tady (R5, logic/goldRush.js).
        this._afterLifeLost(playerIdx, { attackerIdx: null, last: p.health <= 0 });

        if (p.health <= 0) {
            p.health = 0;
            this.pendingDynamiteDamage = null;
            this.handlePlayerDeath(playerIdx, null);
            if (this.winner) return;
            // Velká vlaková loupež – Vagon duchů: hráč zůstal ve hře jako Duch. Zbylé
            // zásahy propadají (život ztratit nemůže) a pokračuje se jako po přežitých
            // zásazích níž (Bart Cassidy si lízne, hitsLeft → 0, kontroly / start tahu).
            if (isVosGhost(p)) {
                this.pendingDynamiteDamage = pdd;
                pdd.hitsLeft = 1;
            } else {
                // Smrt na dynamit může do fronty přidat odložené akce (Herb Hunter: lízni 2 za
                // vyřazení). Ty se MUSÍ dobrat DŘÍV, než se posune tah – jinak by začal hrát další
                // hráč (a líznul si na svůj dynamit) s Herbovou odměnou pořád ve frontě a hra by
                // uvázla. Tah proto posuneme až po vyprázdnění fronty (viz _continueAfterQueue('NEXT_TURN')).
                // Frontu je nutné nejdřív pročistit: _pruneSuzyQueue z ní vyhodí líznutí, které
                // už neplatí (Suzy Lafayette mezitím karty dostala / je mimo hru). Bez toho by
                // `length > 0` prošlo, _processSpecialQueue by nic nerozeběhlo a hra by uvázla
                // ve fázi, ve které zrovna je – u dynamitu s prázdným pendingDynamiteDamage,
                // takže by na ni ani nešlo kliknout (pendingActor = null).
                // Fistful – Ruská ruleta: zásahy mohly vyřadit KOHOKOLI u stolu (kolečko běží
                // na začátku tahu hráče na tahu). Když hráč na tahu žije dál, jeho start tahu
                // musí pokračovat – posunout tah by ho o něj připravilo.
                const _rouletteResume = resume === 'BEGIN_TURN' && isInPlay(this.getCurrentPlayer());
                // Divoký západ – Roubík: pokuta přerušila cizí fázi, takže se po smrti
                // pokutovaného posouvat tah NESMÍ – vrací se tam, odkud pokuta přerušila.
                // (Umřel-li hráč na tahu, ukončí tah `_autoEndTurnPending` jako vždy.)
                const _gagResume = resume === 'GAG';
                this._pruneSuzyQueue();
                // Divoký západ – Teren Kill: vyřazení se pozastavilo na sejmutí, hráč je
                // pořád ve hře. Zbytek zásahů propadá (FAQ Q12: snímá se JEDNOU – pending
                // je vynulovaný o pár řádků výš), ale tah pokračuje tam, kam by ho poslaly
                // dobrané zásahy, ne posunem na dalšího hráče.
                if (this.pendingTerenKill) {
                    this._afterDamageClicks(resume, true);
                    this._processSpecialQueue();
                    return;
                }
                // Ozbrojení a nebezpeční – výbuch Bomby uprostřed tahu (Rez, Frankie Canton):
                // tah se neposouvá, vrací se do PLAY. Umřel-li hráč na tahu (Frankie si vzal
                // poslední žeton z vlastní Bomby), tah dorovná _turnOwnerGone.
                if (resume === 'QUEUE') {
                    this._afterDamageClicks(resume, true);
                    if (this._turnOwnerGone()) return;
                    this._resumeAfterSpecial();
                    return;
                }
                // Velká vlaková loupež – Nejhledanější: sejmutí jede dál po stole (i když
                // padl hráč na tahu – tah posune konec efektu, výhra se vyhodnotí po něm).
                if (resume === 'GTR_WANTED') {
                    if (this.specialActionQueue.length > 0) {
                        this._continueAfterQueue('GTR_WANTED');
                        this._processSpecialQueue();
                    } else this._gtrWantedResume();
                    return;
                }
                if (this.specialActionQueue.length > 0) {
                    if (_rouletteResume) this._continueAfterQueue('BEGIN_TURN');
                    else if (_gagResume) this._continueAfterQueue('GAG');
                    else this._continueAfterQueue('NEXT_TURN');
                    this._processSpecialQueue();
                } else if (_rouletteResume) {
                    this._resumeBeginTurn();
                } else if (_gagResume) {
                    this._gagResume();
                } else {
                    this.nextTurn();
                }
                return;
            }
        }

        pdd.hitsLeft--;

        // Bart Cassidy si líže za KAŽDÝ ztracený život – dynamit nevyjímaje. Zásahy se tu
        // klikají po jednom, takže líznutí přibude ke každému z nich (a Bart smí zahrát
        // Pivo z karty, kterou si zrovna líznul). Nejde to přes handleDamage: ten by
        // spustil i cizí reakce (El Gringo), jenže u dynamitu žádný útočník není. Do fronty
        // se dává jen za PŘEŽITÝ zásah – stejně jako v handleDamage (smrt řeší větev výš).
        if (hasAbility(p, "Bart Cassidy")) {
            this.specialActionQueue.push({ type: 'BART_DRAW', playerIdx });
        }

        if (pdd.hitsLeft <= 0) {
            this.pendingDynamiteDamage = null;
            // Frontu je nutné dobrat DŘÍV než kontrolu Vězení a fázi lízání:
            // _processSpecialQueue během aktivního lízání záměrně nic nepouští, takže by
            // Bartova líznutí zůstala viset až za jeho vlastní fází lízání.
            this._pruneSuzyQueue();   // viz komentář u smrti na dynamit výš
            if (this.specialActionQueue.length > 0) {
                this._afterDamageClicks(resume, true);
                this._processSpecialQueue();
            } else {
                this._afterDamageClicks(resume, false);
            }
            return;
        }
        // Zbývají další zásahy: po případném líznutí se přes interruptedPhase vrátíme
        // do DYNAMITE_DAMAGE a hráč klikne znovu.
        this._processSpecialQueue();
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = CombatMixin;
} else {
    Object.assign(GameState.prototype, CombatMixin);
}
})();
