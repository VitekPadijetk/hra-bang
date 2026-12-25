// logic/response.js — mixin GameState: reakce na útok (Vedle!/Bang! u duelu),
// záchrana posledního života Pivem/Sidem, postup po reakci. handleResponse je
// hlavní vyhodnocení RESPOND fáze. Připojuje se na GameState.prototype. Viz CLAUDE.md.
(function () {
const ResponseMixin = {
    // ── PIVO jako záchrana při posledním životě (RESPOND nebo DYNAMITE_DAMAGE) ──
    beerLastLifeSave(playerIdx, cardIdx) {
        const p = this.players[playerIdx];
        if (!p || p.health !== 1) return false;
        const card = p.hand[cardIdx];
        if (!card || card.type !== CardType.BEER) return false;
        const aliveCount = inPlayCount(this.players);   // duch (Město duchů) se počítá
        if (aliveCount <= 2) return false;
        if (this._beerBlocked()) return false;   // High Noon – Reverend: Pivo se hrát nedá
        if (this._suitBlocked(playerIdx, card)) return false;   // High Noon – Želízka

        // Tequila Joe (Dodge City): Pivo mu dá 2 životy i při záchraně před vyřazením.
        // Jeden život vždy zaplatí zásah, který ho měl vyřadit; přebytek se použije dál
        // (u dynamitu na další zásah, jinak jako skutečné vyléčení).
        const gain = hasAbility(p, "Tequila Joe") ? 2 : 1;

        // Validace fáze PŘED odhozením karty – jinak by se pivo ztratilo i při návratu false.
        if (this.phase === "DYNAMITE_DAMAGE") {
            const pdd = this.pendingDynamiteDamage;
            if (!pdd || pdd.playerIdx !== playerIdx) return false;

            this.deck.discard(p.hand.splice(cardIdx, 1)[0]);
            this._logLastLifeSave(playerIdx, card.name);
            this.checkSuzyLafayette(p);
            // Reakce na KARTU Pivo (Madam Yto, Limonádový Jim – _onBeerCardPlayed).
            // Do fronty se musí dostat DŘÍV, než ji některá z cest níž dobere.
            this._onBeerCardPlayed(playerIdx);
            // Molly Stark: Pivo mimo její tah (Dvojitá rána, Ruská ruleta) je zahraná karta.
            this._mollyPlayedOutOfTurn(playerIdx, false);

            // Dynamit je tu rozložený na 3 zásahy po 1 (klikání), pravidla ho berou jako
            // -3 najednou. Aby to vyšlo stejně, Joeův druhý život zruší i další zásah
            // (2 HP + pivo → přežije za jedno pivo), a když už žádný nezbývá, léčí.
            // Každý zrušený zásah byl ztracený život (_lastLifeHit).
            const savedHit = () => {
                pdd.hitsLeft--;
                this._lastLifeHit(playerIdx, pdd.attackerIdx ?? null, pdd.source === 'AIM');
            };
            savedHit();
            let extra = gain - 1;
            while (extra > 0 && pdd.hitsLeft > 0) { savedHit(); extra--; }
            if (extra > 0) p.health = Math.min(p.health + extra, p.maxHealth);

            this._damageClickSaved(pdd);
            return true;
        }

        // High Noon – Pravé poledne: Pivo zruší ztrátu života na začátku tahu. Hráč
        // zůstává na 1 HP a tah pokračuje tam, kde ho start tahu přerušil.
        if (this.phase === "NOON_DAMAGE") {
            const pnd = this.pendingNoonDamage;
            if (!pnd || pnd.playerIdx !== playerIdx) return false;

            this.deck.discard(p.hand.splice(cardIdx, 1)[0]);
            this._logLastLifeSave(playerIdx, card.name);
            this.checkSuzyLafayette(p);
            // Reakce na KARTU Pivo (Madam Yto, Limonádový Jim – _onBeerCardPlayed).
            // Do fronty se musí dostat DŘÍV, než ji některá z cest níž dobere.
            this._onBeerCardPlayed(playerIdx);
            if (gain > 1) p.health = Math.min(p.health + gain - 1, p.maxHealth);

            this._noonSaved(playerIdx);
            return true;
        }

        if (this.phase === "RESPOND") {
            const pr = this.pendingResponse;
            if (!pr?.active || pr.targetIdx !== playerIdx) return false;
            // Fistful – Odražená střela neohrožuje život, ale kartu na stole. Pivo (ani
            // Sid) ji zachránit nemůže – jinak by šlo za jedno Pivo ubránit cokoli.
            if (pr.ricochet) return false;

            this.deck.discard(p.hand.splice(cardIdx, 1)[0]);
            this._logLastLifeSave(playerIdx, card.name);
            // Molly Stark: Pivo zahrané mimo její tah je taky „zahraná karta z ruky",
            // takže si za něj lízne. V Duelu se náhrada odloží až na jeho konec (stejně
            // jako u Bang!) – zachráněný Duel končí hned v _advanceAfterLastLifeSave,
            // kde se odložené náhrady uvolní.
            this._mollyPlayedOutOfTurn(playerIdx, pr.sourceCard === CardType.DUEL);
            this.checkSuzyLafayette(p);
            // Reakce na KARTU Pivo (Madam Yto, Limonádový Jim – _onBeerCardPlayed).
            // Do fronty se musí dostat DŘÍV, než ji některá z cest níž dobere.
            this._onBeerCardPlayed(playerIdx);

            // Zásah se nikdy neaplikuje (hráč zůstává na 1 HP) → přebytek je čisté léčení.
            if (gain > 1) p.health = Math.min(p.health + gain - 1, p.maxHealth);

            this._advanceAfterLastLifeSave(playerIdx);
            return true;
        }

        return false;
    },

    // Pravé poledne zachráněné Pivem / Sidem / Batohem: hráč zůstává na 1 životě, fronta
    // (líznutí Barta Cassidyho, Suzy Lafayette…) doběhne před kontrolami – jako takeNoonHit.
    _noonSaved(playerIdx) {
        this.pendingNoonDamage = null;
        this.phase = "PLAY";
        this._lastLifeHit(playerIdx, null);
        this._pruneSuzyQueue();
        if (this.specialActionQueue.length > 0) {
            this._continueAfterQueue('BEGIN_TURN');
            this._processSpecialQueue();
            return;
        }
        this._resumeBeginTurn();
    },

    // Kronika: záchrana posledního života (životy se nehýbou – zásah a záchrana se ruší).
    _logLastLifeSave(playerIdx, card) {
        this.logEvent('heal', { who: this.players[playerIdx]?.name, wi: playerIdx, card,
                                msg: 'záchrana posledního života' });
    },

    // ── SID KETCHUM záchrana při posledním životě ──────────────────────────────
    sidLastLifeSave(playerIdx, cardIdx1, cardIdx2) {
        const p = this.players[playerIdx];
        if (!p || p.health !== 1 || !hasAbility(p, "Sid Ketchum")) return false;
        // Ve dvou hráčích platí taky: „nemá efekt" se týká jen KARTY Pivo (FAQ Q25, Q26).
        if (p.hand.length < 2) return false;
        // Fistful – Odražená střela ohrožuje kartu na stole, ne život (viz beerLastLifeSave).
        if (this.phase === "RESPOND" && this.pendingResponse?.ricochet) return false;

        const indices = [cardIdx1, cardIdx2].sort((a, b) => b - a);
        if (indices[0] >= p.hand.length || indices[1] < 0 || indices[0] === indices[1]) return false;
        indices.forEach(idx => {
            if (p.hand[idx]) this.deck.discard(p.hand.splice(idx, 1)[0]);
        });
        this._logLastLifeSave(playerIdx, 'Sid Ketchum');
        this.checkSuzyLafayette(p);

        if (this.phase === "DYNAMITE_DAMAGE") {
            const pdd = this.pendingDynamiteDamage;
            if (!pdd || pdd.playerIdx !== playerIdx) return false;
            pdd.hitsLeft--;
            this._lastLifeHit(playerIdx, pdd.attackerIdx ?? null, pdd.source === 'AIM');
            this._damageClickSaved(pdd);
            return true;
        }

        // High Noon – Pravé poledne (viz beerLastLifeSave).
        if (this.phase === "NOON_DAMAGE") {
            const pnd = this.pendingNoonDamage;
            if (!pnd || pnd.playerIdx !== playerIdx) return false;
            this._noonSaved(playerIdx);
            return true;
        }

        if (this.phase === "RESPOND") {
            this._advanceAfterLastLifeSave(playerIdx);
            return true;
        }

        return false;
    },

    // ── BATOH (Zlatá horečka) jako záchrana při posledním životě ───────────────
    // „Zaplať 2 valouny a doplň si 1 život" + dodatek „může se použít i mimo tah
    // vlastníka, pokud ztrácí poslední život". Je to TŘETÍ záchrana vedle Piva a Sida,
    // takže jde přes tytéž tři fáze a totéž rozcestí `_advanceAfterLastLifeSave` –
    // jinak by se pořadí nabídek rozešlo. Batoh ale NENÍ Pivo: limit „ve dvou hráčích
    // Pivo nemá efekt", Kazatel ani Želízka se ho netýkají. Neodhazuje se žádná karta,
    // takže se nebudí ani Suzy Lafayette, ani Molly Stark.
    rucksackLastLifeSave(playerIdx) {
        const p = this.players[playerIdx];
        if (!p || p.health !== 1 || !this._goldRushOn() || !this._rucksackReady(p)) return false;
        const pay = () => {
            this._payNuggets(playerIdx, 2);
            this.logEvent('gear', { act: 'rucksack_save', who: p.name, phase: this.phase });
        };

        // Dynamit je rozložený na klikané zásahy po 1 – Batoh zruší jeden z nich
        // (stejně jako Pivo). Na 1 životě a se třemi zásahy je potřeba záchran víc.
        if (this.phase === "DYNAMITE_DAMAGE") {
            const pdd = this.pendingDynamiteDamage;
            if (!pdd || pdd.playerIdx !== playerIdx) return false;
            pay();
            pdd.hitsLeft--;
            this._lastLifeHit(playerIdx, pdd.attackerIdx ?? null, pdd.source === 'AIM');
            this._damageClickSaved(pdd);
            return true;
        }

        // High Noon – Pravé poledne (viz beerLastLifeSave).
        if (this.phase === "NOON_DAMAGE") {
            const pnd = this.pendingNoonDamage;
            if (!pnd || pnd.playerIdx !== playerIdx) return false;
            pay();
            this._noonSaved(playerIdx);
            return true;
        }

        if (this.phase === "RESPOND") {
            const pr = this.pendingResponse;
            // Fistful – Odražená střela ohrožuje kartu na stole, ne život (viz beerLastLifeSave).
            if (!pr?.active || pr.targetIdx !== playerIdx || pr.ricochet) return false;
            pay();
            this._advanceAfterLastLifeSave(playerIdx);
            return true;
        }

        return false;
    },

    // ── Pokračuj v RESPOND po záchraně (Pivo, Sid nebo Batoh) ─────────────────
    _advanceAfterLastLifeSave(playerIdx) {
        const pr = this.pendingResponse;
        if (!pr) return;
        // Kronika: zásah to byl – poslední život jen vrátila záchrana.
        this.logEvent('shot_end', { who: this.players[playerIdx]?.name, wi: playerIdx, outcome: 'zasah',
                                    note: 'zachránil poslední život' });
        pr.active = false;
        pr.responded.push(playerIdx);
        this._adDuckBack(pr);   // Skrč se! s vylepšením zpátky do ruky (druhé Vedle! nepřišlo)
        const _duel = pr.sourceCard === CardType.DUEL;
        const _mass = pr.sourceCard === CardType.GATLING || pr.sourceCard === CardType.INDIANS;
        const _aim = !_duel && !_mass && !!(pr.vos && pr.vos.aim);
        // Zásah to byl – záchrana jen vrátila život. Následky zásahu (Odměna, Brokovnice,
        // Bart Cassidy, valoun…) se posuzují, DOKUD výstřel trvá: Big Fifty cíl umlčuje
        // až do jeho konce, takže ani Odměna před ním neplatí.
        if (!_duel && !_mass) this._vosOnBangHit(pr);
        this._lastLifeHit(playerIdx, pr.originatorIdx ?? null, _aim);
        if (!_aim) this._adShotEnd();   // Ozbrojení – Big Fifty: výstřel doběhl

        if (_duel) {
            // Pivo/Sid zachránilo život – duel končí (target přežil)
            const originator = this.players[pr.originatorIdx];
            const initialTarget = this.players[pr.initialTargetIdx];
            if (originator) this.checkSuzyLafayette(originator);
            if (initialTarget) this.checkSuzyLafayette(initialTarget);
            this.phase = "PLAY";
            this._releaseMollyDeferred();   // Duel skončil → uvolni Mollyiny odložené náhrady
            this._processSpecialQueue();
        } else if (_mass) {
            this._advanceMassAttack(playerIdx, pr.originatorIdx, pr.sourceCard);
            this._processSpecialQueue();
        } else {
            // Dvojitá rána: záchrana zrušila JEDEN ze dvou ztracených životů – druhý se
            // kliká (a na posledním životě se proti němu zase smí zachraňovat). Líznutí za
            // první zásah i za záchranné Pivo doběhnou hned.
            if (_aim) {
                this._startAimHits(playerIdx, pr.originatorIdx, 1);
                this._processSpecialQueue();
                return;
            }
            this.phase = "PLAY";
            // Fistful of Cards: běží-li série zásahů, pošli hned další (viz logic/fistful.js).
            if (!this._afterFistfulHit()) this._processSpecialQueue();
            this.targetPlayer = null;
            this.currentAttacker = null;
        }
    },

    // ── Molly Stark (Dodge City): mimo svůj tah lízne 1 za každou dobrovolně zahranou/
    // odhozenou kartu. Během Duelu se náhrady odloží až do konce Duelu. ────────────
    _mollyPlayedOutOfTurn(playerIdx, isDuel) {
        const p = this.players[playerIdx];
        if (!p || !hasAbility(p, "Molly Stark")) return;
        if (this.currentPlayerIndex === playerIdx) return;   // jen mimo její tah
        if (isDuel) {
            this._mollyDeferred = (this._mollyDeferred || 0) + 1;
            this._mollyDeferredIdx = playerIdx;
        } else {
            this.specialActionQueue.push({ type: 'KILL_REWARD', playerIdx, cardsNeeded: 1 });
        }
    },

    _releaseMollyDeferred() {
        if (this._mollyDeferred && this._mollyDeferredIdx != null) {
            for (let k = 0; k < this._mollyDeferred; k++) {
                this.specialActionQueue.push({ type: 'KILL_REWARD', playerIdx: this._mollyDeferredIdx, cardsNeeded: 1 });
            }
        }
        this._mollyDeferred = 0;
        this._mollyDeferredIdx = null;
    },

    // `adOpts` = Ozbrojení a nebezpeční – vylepšení Skrč se! ({ up, pay }): karta se po
    // zrušení výstřelu vrátí do ruky. Platí se mimo tah (pravidla to nebrání).
    // `gtrVia` = Velká vlaková loupež: vagon, jehož efektem se odhazuje karta `boardCardId`
    // (Služební vůz jako Vedle!, Spací vůz jako BANG!). Zavazadlový vůz odhazuje sám sebe
    // (stačí `boardCardId`). Co smí, říká gtrReactOptions (core/trainRobbery.js).
    handleResponse(playerIdx, cardIdx, boardCardId = null, adOpts = null, gtrVia = null) {
        if (this.phase !== "RESPOND") return;
        if (!this.pendingResponse || !this.pendingResponse.active || this.pendingResponse.targetIdx !== playerIdx) return;

        const player = this.players[playerIdx];
        let respondedWithCard = false;

        if (cardIdx === null && boardCardId == null) {
            // Údolí stínů – Obětavý skok (F8, R9): oběť bere zásah → jiný hráč mimo svůj
            // tah jí smí zabránit ztratit život. Okno se otevře jen se zachráncem; jeho
            // rozhodnutí sem vrátí `_vosSaveContinue` (stejné volání, rozhodnutí už známé).
            // Odražená střela život neohrožuje a Dvojitá rána se zachraňuje až po
            // jednotlivých klikaných zásazích (takeDynamiteHit).
            const _vosPr0 = this.pendingResponse;
            const _save = (_vosPr0.ricochet || (_vosPr0.vos && _vosPr0.vos.aim))
                ? 'PASS' : this._vosSaveGate(playerIdx, 'RESPOND');
            if (_save === 'WAIT') return;
            // Rozehraná Vedle! (proti Slabovi to první ze dvou) se hráči NEVRACÍ – zahráním
            // se spotřebovala a zůstává v odhozu, i když druhé Vedle! nepřišlo. Hráč prostě
            // schytá zásah. Odměna za Úhyb (UHYB_DRAW ve frontě) proto platí dál: karta byla
            // zahraná. Vezme si ji ale jen ten, kdo zásah přežil (viz níž).
            // (Skrč se! s vylepšením se vrací i tak – vylepšení je zaplacené.)
            this._adDuckBack(this.pendingResponse);
            if (this.pendingResponse.partialMisses?.length > 0) {
                this.pendingResponse.partialMisses = [];
                this.missesPlayed = 0;
            }
            if (_save !== 'SAVED' && (this.pendingResponse.sourceCard === CardType.BANG ||
                this.pendingResponse.sourceCard === CardType.GATLING ||
                this.pendingResponse.sourceCard === CardType.INDIANS)) {
                const orig = this.players[this.pendingResponse.originatorIdx];
                if (orig) {
                    orig.stats.bangsHit++;
                }
            }
            if (_save === 'SAVED') {
                this.logEvent('shot_end', { who: player.name, wi: playerIdx, outcome: 'zachranen' });
                // Údolí stínů – Obětavý skok: ztrátě života někdo zabránil. Zásahem to
                // tedy nebylo – žádná Odměna, Brokovnice, Bart Cassidy, El Gringo ani
                // valoun; obrana jinak končí úplně stejně (konec Duelu, další cíl
                // Kulometu, série Fistfulu).
            } else if (this.pendingResponse.ricochet) {
                this.logEvent('shot_end', { who: player.name, wi: playerIdx, outcome: 'zasah', note: 'karta zničena' });
                // Fistful – Odražená střela: hráč neuhnul → místo zásahu se zničí zasažená
                // karta na jeho stole (životy se nehýbou, takže se nic z toho, co na zásah
                // navazuje, nespouští – ani Bart Cassidy, ani El Gringo, ani smrt).
                // Údolí stínů – Henry Block: zničená karta ležela před ním → střelec je
                // cílem BANG! (frontou výstřelů, až obrana doběhne – _henryRicochet).
                if (this._ricochetDestroy(this.pendingResponse.ricochet)) {
                    this._henryRicochet(this.pendingResponse.ricochet.targetIdx, this.pendingResponse.originatorIdx);
                }
            } else {
                // Údolí stínů – zásah KARTOU BANG!: Brokovnice a Odměna jdou do fronty
                // PŘED zraněním, tedy před Barta Cassidyho a El Gringa (pořadí dV:
                // Brokovnice → Odměna → El Gringo) a dřív, než smrt uklidí stůl oběti.
                this._vosOnBangHit(this.pendingResponse);
                // Údolí stínů – Dvojitá rána: zasažený ztrácí DVA životy, každý zvlášť
                // klikaný (R8) – Pivo, Bart Cassidy, El Gringo i valouny tak platí na
                // každý život, jako u dynamitu. Konec obrany dohraje _vosAimTail.
                const _vosPr = this.pendingResponse;
                if (_vosPr.vos && _vosPr.vos.aim) {
                    _vosPr.responded.push(playerIdx);
                    this._startAimHits(playerIdx, _vosPr.originatorIdx, 2);
                    return;
                }
                // Výstřel mimo pořadí (Opětovná palba, Roztříštěná kulka, Evelyn): zabil
                // střelec, ne hráč na tahu (plán §2.5).
                this.handleDamage(playerIdx, _vosPr.originatorIdx,
                    (_vosPr.vos && _vosPr.vos.shot) ? { killerIdx: _vosPr.originatorIdx } : null);

                // Zásah hráče vyřadil → líznutí za Úhyb už nemá kdo vybrat (stejná podmínka
                // jako u Suzy v _pruneSuzyQueue). Duch (Město duchů) hraje s 0 životy, ale
                // ve hře je, takže si lízne.
                if (!isInPlay(this.players[playerIdx])) {
                    for (let i = this.specialActionQueue.length - 1; i >= 0; i--) {
                        const a = this.specialActionQueue[i];
                        if (a.type === 'UHYB_DRAW' && a.playerIdx === playerIdx) this.specialActionQueue.splice(i, 1);
                    }
                }

                if (this.winner) {
                    this.pendingResponse.active = false;
                    return;
                }
            }

            this.pendingResponse.responded.push(playerIdx);
            respondedWithCard = false;
        } else {
            // Karta obrany může přijít z ruky (cardIdx) NEBO ze stolu jako zelená
            // Vedle!-karta (boardCardId: Železný plát/Stetson/Sombrero/Bible).
            const fromBoard = boardCardId != null;
            // Velká vlaková loupež: obrana vagonem (i zbraní, kterou Služební / Spací vůz
            // odhazuje – zbraň je modrá karta).
            const gtrReact = fromBoard && !!this.gtrTrain && (gtrVia != null ||
                player.board.some(c => c && c.id === boardCardId && c.railcar));
            const gtrWeapon = gtrReact && !!player.weapon && player.weapon.id === boardCardId && boardCardId !== -1;
            // Služební / Spací vůz smí odhodit i modrou kartu z RUKY (`boardCardId` je její ID).
            const inHandAt = gtrReact && !gtrWeapon ? player.hand.findIndex(c => c && c.id === boardCardId) : -1;
            const sourceArr = fromBoard && inHandAt === -1 ? player.board : player.hand;
            const sourceIdx = gtrWeapon ? -1 : inHandAt !== -1 ? inHandAt
                : (fromBoard ? player.board.findIndex(c => c.id === boardCardId) : cardIdx);
            const card = gtrWeapon ? player.weapon : sourceArr[sourceIdx];
            if (!card) return;

            // Údolí stínů – Útěk proti bang-EFEKTU na jediný cíl (Úder, Tomahawk,
            // Springfield…): „vyhneš se efektu" – celému, takže na počtu karet Vedle!
            // nezáleží a Opětovná palba se nespouští (nic se neodrazilo, uhnul jsi).
            // Co se za takový útok počítá, říká escapeRespondOk (core/valley.js).
            if (!fromBoard && escapeRespondOk(this, playerIdx, card)) {
                const esc = sourceArr.splice(sourceIdx, 1)[0];
                this.deck.discard(esc);
                this.logEvent('special', { who: player.name, card: esc.name,
                                           msg: `vyhýbá se: ${this.pendingResponse.sourceCardName || 'BANG!'}` });
                this.logEvent('shot_end', { who: player.name, wi: playerIdx, outcome: 'unik' });
                // Molly Stark: dobrovolně zahraná karta mimo tah (R13).
                this._mollyPlayedOutOfTurn(playerIdx, false);
                this.pendingResponse.partialMisses = [];
                this.missesPlayed = 0;
                this.missesRequired = 1;
                this.checkSuzyLafayette(player);
                this.pendingResponse.responded.push(playerIdx);
                respondedWithCard = true;
                // Ozbrojení a nebezpeční: Útěk zrušil výstřel (R17) – Křesadlovka zpátky.
                this._adShotCanceled(this.pendingResponse);
            } else {

                let isValid = false;
                if (gtrReact) {
                    isValid = gtrReactOk(this, playerIdx, boardCardId, gtrVia);
                } else if (fromBoard) {
                    // Zelená Vedle!-karta se počítá jako Vedle! (jen proti požadavku „Vedle!").
                    // Belle Star útočí → cizí karty na stole (i zelené) na jejím tahu neplatí.
                    isValid = card.green && card.activate === 'miss' &&
                            this.pendingResponse.requiredCard === CardType.MISSED &&
                            !this._boardDead() &&   // Fistful – Laso: karty na stole nemají efekt
                            !adMuted(player) &&     // Ozbrojení – Big Fifty vypnul karty cíle
                            !this._belleIgnoresBoard(this.pendingResponse.originatorIdx);
                } else if (this.pendingResponse.requiredCard === CardType.MISSED) {
                    // Co se počítá za Vedle! (Úhyb, Elena Fuente, Calamity Janet i Zúčtování
                    // z Divokého západu) drží jediný predikát v core/playability.js – klient
                    // i bot se ptají stejně, takže se výčet nemůže rozejít.
                    isValid = playsAsMissed(this, player, card);
                } else if (this.pendingResponse.requiredCard === CardType.BANG) {
                    isValid = playsAsBang(this, player, card);
                    // High Noon – Kazatel: kartu Bang! nesmí hráč zahrát ani jako reakci
                    // v duelu, když je zrovna ON na tahu (FAQ H2). Duel pak automaticky
                    // prohrává, protože nemá čím odpovědět. Pod Zúčtováním (Divoký západ) je
                    // kartou Bang! každá karta, takže se duel na svém tahu prohrává vždycky.
                    if (isValid && preacherBlocks(this, player, playerIdx, card)) isValid = false;
                }

                // High Noon – Želízka: hráč na tahu smí i jako reakci zahrát jen kartu
                // zvolené barvy (stejný výklad jako u Kazatele, FAQ H2). Platí to ale jen na
                // karty Z RUKY – zelená Vedle!-karta už leží ve hře a barvou se neomezuje.
                if (isValid && !fromBoard && this._suitBlocked(playerIdx, card)) isValid = false;

                // Údolí stínů – Colorado Bill sejmul piky: tenhle BANG! nejde zrušit žádnou
                // kartou (z ruky ani zelenou ze stolu). Zbývá schytat zásah, nebo zachránit
                // poslední život – to jde jinými cestami (beerLastLifeSave, Sid, Batoh).
                if (isValid && vosUnavoidable(this)) isValid = false;

                if (!isValid) return;

                // Ozbrojení a nebezpeční – vylepšení Skrč se! (jediné: karta zpátky do ruky).
                // Ověří se dřív, než karta opustí ruku; odmítnutá platba nic nezaplatí.
                const _adUp = (!fromBoard && adOpts && adOpts.up) || 0;
                if (_adUp || (adOpts && adOpts.pay && adOpts.pay.length)) {
                    if (fromBoard || card.type !== CardType.AD_DUCK ||
                        !adUpgradeOk(this, playerIdx, card, _adUp, adOpts.pay)) return;
                    this._adPay(playerIdx, adOpts.pay);
                    if (!this.pendingResponse.adDuck) this.pendingResponse.adDuck = [];
                    this.pendingResponse.adDuck.push({ playerIdx, cardId: card.id });
                }

                let playedCard;
                if (gtrWeapon) {
                    playedCard = player.weapon;
                    player.weapon = { id: -1, name: "Colt .45", type: CardType.WEAPON, props: { range: 1 } };
                } else {
                    playedCard = sourceArr.splice(sourceIdx, 1)[0];
                }
                if (gtrReact) this._gtrReacted(playerIdx, playedCard, gtrVia);
                respondedWithCard = true;
                if (playedCard.type === CardType.AD_DUCK) {
                    this.logEvent('special', { who: player.name, card: playedCard.name,
                                               msg: _adUp ? 'účinkuje jako Vedle! (s vylepšením)' : 'účinkuje jako Vedle!' });
                }

                // Úhyb (a zelené karty s draw): kromě uhnutí si majitel lízne kartu/y.
                // Konzistentně s Bartem/Suzy to NEděláme automaticky – zařadíme líznutí do
                // fronty (UHYB_DRAW) a hráč si pak klikne na balíček (viz _processSpecialQueue).
                if (playedCard.draw) {
                    for (let k = 0; k < playedCard.draw; k++) {
                        this.specialActionQueue.push({ type: 'UHYB_DRAW', playerIdx });
                    }
                }
                // Velká vlaková loupež – Kaktus (sejmi ♥♦ = +1 život) a K zemi! (vezmi si
                // kartu, proti které jsi uhnul): efekt navíc frontou, až obrana doběhne.
                if (this.gtrTrain) this._gtrDefenseCard(playerIdx, playedCard);

                if (this.pendingResponse.requiredCard === CardType.MISSED && this.pendingResponse.sourceCard !== CardType.DUEL) {
                    if (!this.pendingResponse.partialMisses) this.pendingResponse.partialMisses = [];
                    this.pendingResponse.partialMisses.push({ card: playedCard, playerIdx });
                    this.deck.discard(playedCard);
                    this.missesPlayed = (this.missesPlayed || 0) + 1;
                    this._mollyPlayedOutOfTurn(playerIdx, false);   // Molly: lízne za každé Vedle! mimo tah
                    const required = this.missesRequired || 1;
                    // Kronika: obrana (Úhyb má vlastní výsledek kvůli líznutí).
                    this.logEvent('respond', { who: player.name, wi: playerIdx, card: playedCard.name,
                        outcome: playedCard.type === CardType.UHYB ? 'uhyb' : 'vedle',
                        ...(this.missesPlayed < required ? { partial: true } : {}) });
                    if (this.missesPlayed < required) {
                        // Suzy Lafayette: „jakmile nemá v ruce karty, hned si jednu lízne" –
                        // platí i UPROSTŘED obrany. Proti Slabovi (2× Vedle!) jí zahráním
                        // posledního Vedle! došly karty, takže si musí líznout hned; jinak by
                        // druhé Vedle! nemohla dolíznout a schytala by zásah bez schopnosti.
                        // Fáze se přes interruptedPhase vrátí zpátky do RESPOND.
                        if (this.checkSuzyLafayette(player)) this._processSpecialQueue();
                        return;
                    }
                    // Údolí stínů – Opětovná palba: obrana je dokončená a byla v ní Opětovná
                    // palba → střelec je terčem efektu BANG!. Proti Slabovi je potřeba ještě
                    // jedno Vedle!, proto se to posuzuje až TEĎ (samotná nestačí, dV).
                    this._vosBackfireCheck(this.pendingResponse, playerIdx);
                    // Ozbrojení a nebezpeční: výstřel je zrušený (Buntline, Bloody Mary,
                    // Křesadlovka, Skrč se! zpátky do ruky) – plán §2.10.
                    this._adShotCanceled(this.pendingResponse);
                    this.pendingResponse.partialMisses = [];
                    this.missesPlayed = 0;
                    this.missesRequired = 1;
                    this.checkSuzyLafayette(player);
                } else {
                    // Kronika: BANG! v Duelu (výměna, rozhodne zranění) / proti Indiánům.
                    this.logEvent('respond', { who: player.name, wi: playerIdx, card: playedCard.name,
                        ...(this.pendingResponse.sourceCard === CardType.DUEL ? { duel: true } : { outcome: 'ubranil' }) });
                    this.deck.discard(playedCard);
                    if (this.pendingResponse.sourceCard !== CardType.DUEL) {
                        this.checkSuzyLafayette(player);
                    }
                    // Molly: Bang! v Duelu mimo její tah → náhrada odložena do konce Duelu.
                    this._mollyPlayedOutOfTurn(playerIdx, this.pendingResponse.sourceCard === CardType.DUEL);
                }

                this.pendingResponse.responded.push(playerIdx);
            }   // konec větve „obyčejná karta obrany" (Útěk má vlastní, viz výš)
        }

        this._respondAdvance(playerIdx, respondedWithCard);
    },

    // Konec obrany – kam hra pokračuje (Duel, další cíl Kulometu/Indiánů, jinak PLAY).
    // Vytaženo z handleResponse byte-přesně, ať ho sdílí i Bedna (logic/armed.js).
    _respondAdvance(playerIdx, respondedWithCard) {
        // Ozbrojení a nebezpeční – Big Fifty: výstřel doběhl, cíli se vrací schopnost.
        this._adShotEnd();
        // Kronika: výstřel doběhl (výměna v Duelu ještě ne).
        if (!(this.pendingResponse.sourceCard === CardType.DUEL && respondedWithCard)) this._chronShotDone();
        if (this.pendingResponse.sourceCard === CardType.DUEL) {
            if (respondedWithCard) {
                if (playerIdx === this.pendingResponse.originatorIdx) {
                    this.pendingResponse.targetIdx = this.pendingResponse.initialTargetIdx;
                } else {
                    this.pendingResponse.targetIdx = this.pendingResponse.originatorIdx;
                }
                this.pendingResponse.responded = [];
            } else {
                const originator = this.players[this.pendingResponse.originatorIdx];
                const initialTarget = this.players[this.pendingResponse.initialTargetIdx];
                if (originator) this.checkSuzyLafayette(originator);
                if (initialTarget) this.checkSuzyLafayette(initialTarget);
                this.pendingResponse.active = false;
                this.phase = "PLAY";
                this._releaseMollyDeferred();   // Duel skončil → uvolni Mollyiny odložené náhrady
                // Duel prohrál ten, kdo ho zahrál, a umřel → tah skončil (bez tohohle
                // zůstal mrtvý na tahu ve fázi PLAY a mohl dál hrát karty).
                if (this._turnOwnerGone()) return;
                this._processSpecialQueue();
            }
        }
        else if (this.pendingResponse.sourceCard === CardType.GATLING || this.pendingResponse.sourceCard === CardType.INDIANS) {
            this._advanceMassAttack(playerIdx, this.pendingResponse.originatorIdx, this.pendingResponse.sourceCard);
            this._processSpecialQueue();
        }
        else {
            this.pendingResponse.active = false;
            this.phase = "PLAY";
            // Výstřel mohl zabít HRÁČE NA TAHU: výstřel mimo pořadí z Údolí stínů (Opětovná
            // palba, Henry Block…), ale i jeho vlastní Bang! – pod Právem západu (Fistful)
            // musí vynucený Bang! bez jiného cíle poslat na sebe. Smrt přišla ve fázi RESPOND,
            // takže ji handlePlayerDeath tahu nepřipsal a mrtvý by zůstal na tahu ve fázi PLAY.
            // Série zásahů Fistful of Cards běží ve startu tahu a smrt si řeší krokovač sám.
            // Totéž platí pro Ironhorse (Velká vlaková loupež) – konečná doběhne celá.
            if (!this.pendingFistful && !this._gtrIronhorse && this._turnOwnerGone()) return;
            // Fistful of Cards: běží-li série zásahů, pošli hned další (viz logic/fistful.js).
            if (!this._afterFistfulHit()) this._processSpecialQueue();
            this.targetPlayer = null;
            this.currentAttacker = null;
        }
    }
};

if (typeof module !== 'undefined' && module.exports) {
    module.exports = ResponseMixin;
} else {
    Object.assign(GameState.prototype, ResponseMixin);
}
})();
