// server/anim.js — animační a auto-tah helpery: emit card_animation/reshuffle_anim,
// smrt (Vulture Sam vs odhoz), automatické ukončení tahu po smrti, reshuffle broadcast.
// Factory installAnimService(ctx): bere { io, broadcastRoomDelayed } z ctx. Bez listenu.
const { deathSequenceMs, penaltyDiscardMs, deathFallMs, deathRevealMs } = require('../core/deathAnim.js');
const { hnRevealMs } = require('../core/highNoonAnim.js');
const { mineLandMs, ranchDiscardMs } = require('../core/fistfulAnim.js');
const { sacaFlipMs, sacaStealExtraMs, helenaRevealMs, roleShuffleMs, rolePeekMs,
        seatSwapMs, greygoryDealMs } = require('../core/wwsAnim.js');
const { vosAnimMs } = require('../core/vosAnim.js');
const { adAnimMs } = require('../core/armedAnim.js');
const { gtrAnimMs } = require('../core/trainAnim.js');
const { gearAcquireMs, gearReleaseMs, nuggetsMs } = require('../core/goldRushAnim.js');
const { gearHeldCard } = require('../core/goldRush.js');
const { eventActive } = require('../core/highNoon.js');
const { hasAbility, isInPlay } = require('../core/distance.js');

// Délka jedné animace ragtime_steal – MUSÍ sedět s ANIM_MS v net/handlers.js (o tuhle
// dobu drží klientská fronta stav a o stejnou se musí podržet boti).
const RAGTIME_MS = 360;

module.exports = function installAnimService(ctx) {
    const { io, broadcastRoomDelayed } = ctx;

    // Do rozpuštěné místnosti se už nic neposílá (closeRoom v server/rooms.js). `roomAlive`
    // chybí jen testům, které si anim službu instalují samostatně (bez rooms) – tam se
    // nefiltruje nic.
    const roomAlive = (room) => typeof ctx.roomAlive !== 'function' || ctx.roomAlive(room);

    // Divoký západ – Sacagaway: hrají všichni s odkrytými kartami v ruce (viz redactState
    // v server/rooms.js). Zrcadlí se tím i animace – co je ve stavu veřejné, nesmí letět
    // jako rub.
    const handsOpen = (room) => eventActive(room && room.gameState, 'SACAGAWAY');

    // A Fistful of Cards – Opuštěný důl: odhoz nad limit karet (FÁZE 3) letí lícem
    // nahoru na dobírací balíček, chvíli tam leží a teprve pak se překlopí na rub.
    // Pozná se to podle `toDeck` v datech animace – přesně jako na klientu
    // (_animDurationMs v net/handlers.js), takže se držení nemůže rozejít s tím,
    // jak dlouho animace opravdu trvá. Ostatní odhozy důl nemění.
    // Podrž boty po dobu doběhu, jinak by hráli „přes" něj a klientská fronta animací
    // by zaostala natolik, že by je zahodila – tedy právě to, kvůli čemu důl je.
    function holdForMineLand(room, data) {
        if (!room || !data || !data.toDeck) return;
        room._mineBlockUntil = Math.max(room._mineBlockUntil || 0, Date.now() + mineLandMs(true));
    }

    // Divoký západ – Sacagaway: krádež z odkryté ruky se pod ní hraje jako u stolu
    // (FAQ Q17) – ruka se přetočí lícem dolů, zamíchá, teprve pak z ní karta odletí
    // a zbytek se zase odhalí. Klient si tu cinematiku přehraje sám (core/wwsAnim.js);
    // tady se o stejnou dobu podrží boti, jinak by hráli „přes" ni.
    const HAND_STEAL_ANIMS = new Set(['panic_sequence', 'catbalou_sequence', 'ragtime_steal']);
    function holdForSacaSteal(room, data) {
        if (!data || !handsOpen(room)) return;
        // `chosen` = kartu vybral její majitel (Gary Looter bere odhoz nad limit), takže
        // se ruka nemíchá a gesto z FAQ Q17 se nehraje – to je jen o NÁHODNÉ krádeži.
        const isSteal = !data.chosen &&
                        (data.type === 'jesse_jones_draw' ||
                        (HAND_STEAL_ANIMS.has(data.type) && data.area === 'hand'));
        if (!isSteal) return;
        // Karta už je z ruky vyndaná (emituje se po resolvu) → před krádeží jich tam byla
        // o jednu víc. Vějíř oběti je u Jesseho/El Gringa `fromPlayerIdx`, jinak `targetIdx`.
        const victimIdx = data.type === 'jesse_jones_draw' ? data.fromPlayerIdx : data.targetIdx;
        const left = room.gameState?.players?.[victimIdx]?.hand?.length ?? 0;
        room._wwsBlockUntil = Math.max(room._wwsBlockUntil || 0,
                                       Date.now() + sacaStealExtraMs(left + 1));
    }

    // Divoký západ – Lady Růže z Texasu: dokud oba portréty přelétají na sedadlo toho
    // druhého, drží klient stav ve frontě – boti se o stejnou dobu zastaví, jinak by
    // hráli „přes" cinematiku a hra by se pod ní posunula dál.
    function holdForSeatSwap(room, data) {
        if (!data || data.type !== 'wws_seat_swap') return;
        room._wwsBlockUntil = Math.max(room._wwsBlockUntil || 0, Date.now() + seatSwapMs());
    }

    function emitAnim(room, data) {
        if (!roomAlive(room)) return;
        holdForMineLand(room, data);
        holdForSacaSteal(room, data);
        holdForSeatSwap(room, data);
        // V DEBUG hře sdílí jeden socket VÍC hráčů (room.players mají stejný socketId) –
        // dedup přes seen, jinak by tentýž socket dostal animaci N× (= N překrývajících se letů).
        const seen = new Set();
        room.players.forEach(rp => {
            if (seen.has(rp.socketId)) return;
            seen.add(rp.socketId);
            const s = io.sockets.sockets.get(rp.socketId);
            if (s) s.emit('card_animation', data);
        });
        io.to(room.id + '_spectators').emit('card_animation', data);
    }

    // Animace, kde majitel karty vidí jiný payload než ostatní (reveal vlastní
    // líznuté karty): majiteli `ownerData` (s cardId pro flip rub→líc), ostatním
    // hráčům i divákům `othersData` (jen rub, identita karty zůstává skrytá).
    // ownerPlayerIdx smí být i POLE seatů (Claus rozdává kartu: líc vidí obdarovaný
    // i dárce, ostatní rub).
    // Divoký západ – Sacagaway: ruce leží lícem nahoru, takže karta, která do některé
    // z nich přiletí, je vzápětí veřejná – soukromý payload by ostatním nechal doletět
    // rub a ten by pak s příchozím stavem přeskočil na líc. Pod Sacagaway se proto
    // `ownerData` pošle rovnou všem.
    // VÝJIMKA – krádež z ruky: FAQ Q17 nařizuje ruku otočit lícem dolů a ZAMÍCHAT, teprve
    // pak se z ní vezme náhodná karta. V tu chvíli identitu opravdu nikdo nezná (klient
    // to i přehrává, viz core/wwsAnim.js), takže tyhle animace zůstávají soukromé.
    const SHUFFLED_HAND_ANIMS = new Set(['panic_sequence', 'ragtime_steal']);
    function fromShuffledHand(d) {
        if (!d) return false;
        if (d.chosen) return false;                          // Gary Looter: kartu vybral majitel
        if (d.type === 'jesse_jones_draw') return true;      // Jesse Jones i El Gringo
        return SHUFFLED_HAND_ANIMS.has(d.type) && d.area === 'hand';
    }

    function emitAnimPrivate(room, ownerPlayerIdx, ownerData, othersData) {
        if (!roomAlive(room)) return;
        if (handsOpen(room) && !fromShuffledHand(ownerData)) { emitAnim(room, ownerData); return; }
        holdForSacaSteal(room, ownerData);
        // Divák hry jen botů vidí všechny ruce lícem (redakce je pro něj vypnutá, viz
        // broadcastRoom v server/rooms.js) – s rubovou variantou by mu karta doletěla
        // rubem a s příchodem stavu přeskočila na líc, místo aby se za letu přetočila (bug 77).
        const specData = room.options?.botGame ? ownerData : othersData;
        if (Array.isArray(ownerPlayerIdx)) {
            const owners = new Set(ownerPlayerIdx);
            const seenIds = new Set();
            room.players.forEach(rp => {
                if (!owners.has(rp.playerIdx) || seenIds.has(rp.socketId)) return;
                seenIds.add(rp.socketId);
                const s = io.sockets.sockets.get(rp.socketId);
                if (s) s.emit('card_animation', ownerData);
            });
            room.players.forEach(rp => {
                if (seenIds.has(rp.socketId)) return;
                seenIds.add(rp.socketId);
                const s = io.sockets.sockets.get(rp.socketId);
                if (s) s.emit('card_animation', othersData);
            });
            io.to(room.id + '_spectators').emit('card_animation', specData);
            return;
        }
        const ownerSocketId = room.players.find(rp => rp.playerIdx === ownerPlayerIdx)?.socketId;
        // Majitelovu socketu pošli reveal payload jako PRVNÍ a označ ho za vyřízený –
        // v DEBUG hře sdílí jeden socket víc hráčů, takže by ho jinak „ostatní" varianta
        // přepsala (a hráč by viděl líznutí letět k soupeři místo do vlastní ruky).
        const seen = new Set();
        if (ownerSocketId) {
            const os = io.sockets.sockets.get(ownerSocketId);
            if (os) os.emit('card_animation', ownerData);
            seen.add(ownerSocketId);
        }
        room.players.forEach(rp => {
            if (seen.has(rp.socketId)) return;
            seen.add(rp.socketId);
            const s = io.sockets.sockets.get(rp.socketId);
            if (s) s.emit('card_animation', othersData);
        });
        io.to(room.id + '_spectators').emit('card_animation', specData);
    }

    // Šerif zabil pomocníka → přijde o všechny karty. Odhozová animace jde ve frontě
    // hned za cinematikou vyřazení (klient ji přehraje až po ní); dělí-li se šerif o karty
    // s druhým Vulture Samem, až po dělení (emitPendingDeathReveal).
    function emitSheriffPenalty(room, gs) {
        const pen = gs._sheriffPenaltyAnim;
        if (!pen) return;
        gs._sheriffPenaltyAnim = null;
        emitAnim(room, { type: 'sheriff_penalty_discard', ...pen });
        room._deathBlockUntil += penaltyDiscardMs(
            (pen.blue?.length || 0) + (pen.weapon ? 1 : 0) + (pen.hand?.length || 0) + (pen.gear?.length || 0));
    }

    function emitDeathAnim(room, gs, deadIdx) {
        // Idempotentní: data se nastaví jednou v handlePlayerDeath a po emitu smažou.
        // Druhé volání pro stejnou smrt (např. explicitní emit + handleAutoEndTurn při
        // úmrtí hráče na vlastním tahu – duel) by jinak poslalo prázdný odhoz, který na
        // klientovi spustí falešný fade-out Coltu .45. Bez dat tedy nic neemitujeme.
        const info = gs._deathAnimData?.[deadIdx];
        if (!info) return;
        const blue = info.blue || [], weapon = info.weapon || null, hand = info.hand || [];
        // Zlatá horečka: vybavení mrtvého jde pod balíček vybavení (_gearDropAll), ne do
        // odhozu ani k Vulture Samovi – v sekvenci letí jako první (leží na konci pásu).
        const gear = info.gear || [];
        // Karty si dělí VÍC Vulture Samů → zůstávají ležet na stole a rozeberou se po
        // jedné (každá vlastní animací). Teď se přehraje jen pokles na nulu; úklid místa
        // a odhalení role dojedou po rozdělení (emitPendingDeathReveal).
        if (gs.pendingVultureSplit?.deadIdx === deadIdx) {
            emitAnim(room, { type: 'vulture_split_death', playerIdx: deadIdx });
            room._deathBlockUntil = Math.max(room._deathBlockUntil || 0, Date.now() + deathFallMs());
            // Vybavení se nedělí (Samové ho nezískávají) – odejde pod balíček vybavení hned
            // po poklesu na nulu, stejnou animací jako odchod ducha (jen vybavení).
            if (gear.length) {
                emitAnim(room, { type: 'sheriff_penalty_discard', playerIdx: deadIdx,
                                 blue: [], weapon: null, hand: [], gear });
                room._deathBlockUntil += penaltyDiscardMs(gear.length);
            }
            emitSheriffPenalty(room, gs);
            if (gs._deathAnimData) delete gs._deathAnimData[deadIdx];
            return;
        }
        // Stejné dotazy jako pravidla (handlePlayerDeath v logic/combat.js): schopnost může
        // mít i Vera Custer (hasAbility) a sbírat smí i duch Města duchů, který má
        // nula životů, ale ve hře je (isInPlay). Bez toho se karty ve stavu přesunuly Samovi,
        // ale animace je poslala do odhozu.
        const vultureIdx = gs.players.findIndex(
            (p, idx) => idx !== deadIdx && p && isInPlay(p) && hasAbility(p, "Vulture Sam")
        );
        // Role jde s animací, ne ze stavu: stav se na klientu aplikuje až ZA cinematikou
        // (fronta animací), takže v tu chvíli je vyřazený hráč pro klienta ještě živý
        // a jeho roli redactState schovává. Odhalením role se stává veřejnou, takže ji
        // sem posíláme právem.
        const deadRole = gs.players[deadIdx]?.role || null;
        if (vultureIdx !== -1) {
            emitAnim(room, { type: 'vulture_sam_steal', fromPlayerIdx: deadIdx, toPlayerIdx: vultureIdx, blue, weapon, hand, gear, role: deadRole });
        } else {
            emitAnim(room, { type: 'player_death_discard', playerIdx: deadIdx, blue, weapon, hand, gear, role: deadRole });
        }
        // Klient hraje celou cinematiku vyřazení (pokles na nulu → odhoz karet po jedné →
        // odhalení role uprostřed obrazovky) a stav si do jejího konce drží ve frontě.
        // Boti o tu dobu nesmí hrát, jinak by hráli „přes" ni – viz scheduleBotTick.
        // Počet položek odhozu musí sedět s _deathCardSeq: modré + zbraň/Colt (vždy
        // jedna) + ruka + vybavení.
        // Šerif svou roli neodhaluje (zná ji celý stůl) → jeho sekvence končí odhozením
        // karet a je o odhalovací část kratší (core/deathAnim.js, klient počítá stejně).
        // Ve hře pro 3 (Město duchů) jsou lícem nahoru role všech, takže se neodhaluje nikdo.
        const skipReveal = !!gs.mode3p || gs.players[deadIdx]?.role === 'Sheriff';
        room._deathBlockUntil = Math.max(room._deathBlockUntil || 0,
            Date.now() + deathSequenceMs(blue.length + 1 + hand.length + gear.length, skipReveal));
        emitSheriffPenalty(room, gs);
        if (gs._deathAnimData) delete gs._deathAnimData[deadIdx];
    }

    // Dělení karet mezi víc Vulture Samů skončilo (logic: _finishVultureSplit nastavilo
    // _pendingDeathReveal) → dohraj zbytek cinematiky vyřazení: úklid místa + odhalení role.
    function emitPendingDeathReveal(room, gs) {
        const di = gs._pendingDeathReveal;
        if (di === null || di === undefined) return;
        gs._pendingDeathReveal = null;
        // Role s animací – ve stavu je do konce cinematiky schovaná (viz emitDeathAnim).
        emitAnim(room, { type: 'player_death_reveal', playerIdx: di, role: gs.players[di]?.role || null });
        room._deathBlockUntil = Math.max(room._deathBlockUntil || 0,
            Date.now() + deathRevealMs(!!gs.mode3p || gs.players[di]?.role === 'Sheriff'));
        emitSheriffPenalty(room, gs);
    }

    function handleAutoEndTurn(room, gs) {
        if (gs._autoEndTurnPending && !gs.winner) {
            const deadIdx = gs._deadPlayerIdx;
            gs._autoEndTurnPending = false;
            gs._deadPlayerIdx = undefined;
            gs._deathAnimPlayerIdx = null;
            if (deadIdx !== undefined) {
                emitDeathAnim(room, gs, deadIdx);
            }
            // Běží dělení karet mezi víc Vulture Samů (nebo cokoli dalšího ve frontě, co
            // smrt spustila)? Tah se posune až po jeho dobrání – jinak by nový hráč začal
            // hrát „přes" rozdělané rozhodnutí a hra by ve fázi výběru uvázla.
            if (gs.pendingVultureSplit) { gs._continueAfterQueue('NEXT_TURN'); return; }
            gs.nextTurn?.();
        }
    }

    // ── Hokynářství: časování klientské cinematiky ───────────────────────────────
    // Zvednutí balíčků → rozdání karet do řady → (případné) míchání ve zvednuté poloze.
    // Míchání je TOTÉŽ jako klasické domíchání balíčku (game.js playReshuffleCinematic),
    // takže trvá stejně dlouho (RESHUFFLE_ANIM_MS). Tempo MUSÍ zrcadlit game.js
    // (STORE_LIFT/STORE_DEAL_STAGGER/STORE_DEAL_MS).
    // Vrací offsety od otevření hokynářství (ms):
    //   pickReady  – kdy smí padnout PRVNÍ výběr (u 'blocking' až po dorozdání),
    //   shuffleEnd – kdy je míchání hotové (0 = nemíchá se).
    // 'proactive' = v balíčku bylo přesně tolik karet, kolik se rozdává: míchá se
    // paralelně s výběrem (brát se smí hned), ale hra na jeho konec počká.
    const STORE_LIFT_MS = 340, STORE_STAGGER_MS = 190, STORE_DEAL_MS = 460,
          STORE_SHUFFLE_MS = 5700, STORE_BUF_MS = 250;
    function storeCinematicMs(gs) {
        const N = (gs?.storeCards || []).filter(c => c).length;
        const sa = gs?.storeAnim || {};
        const dealMs = n => n > 0 ? (n - 1) * STORE_STAGGER_MS + STORE_DEAL_MS : 0;
        if (sa.mode === 'blocking') {
            const k = Math.min(sa.dealtBefore || 0, N);
            const shuffleEnd = STORE_LIFT_MS + dealMs(k) + STORE_SHUFFLE_MS;
            return { pickReady: shuffleEnd + dealMs(N - k) + STORE_BUF_MS, shuffleEnd };
        }
        const pickReady = STORE_LIFT_MS + dealMs(N) + STORE_BUF_MS;
        const shuffleEnd = sa.mode === 'proactive'
            ? STORE_LIFT_MS + dealMs(N) + STORE_SHUFFLE_MS : 0;
        return { pickReady, shuffleEnd };
    }

    // Konec hokynářství: balíčky na klientu sjíždějí zpátky dolů (animatePileLift(0)
    // v endStoreCinematic, game.js) – až po doletu poslední vybrané karty (store_pick)
    // a po případném dojetí míchání ve zvednuté poloze (`room._storeShuffleUntil`).
    // Vrací, DOKDY bot nehraje: karta, kterou by zahrál do odhozu, by jinak letěla
    // k hromádce, která jí za letu ujede dolů (hlášení 2026-10-24T07-27-12-596Z_game1).
    const STORE_PICK_MS = 420;   // = ANIM_MS.store_pick v net/handlers.js
    function storeCloseUntil(room) {
        const lowerAt = Math.max(Date.now() + STORE_PICK_MS, room?._storeShuffleUntil || 0);
        return lowerAt + STORE_LIFT_MS + STORE_BUF_MS;
    }

    // ── Odkrytá řada (Kit Carlson / Claus): časování klientské cinematiky ────────
    // Karty letí z balíčku do řady po jedné (stagger) a když balíček během odkrývání
    // dojde, přeruší je míchání – přesně jako v hokynářství (viz storeCinematicMs).
    // Tempo MUSÍ zrcadlit game.js (startKitCarlsonDeal / startClausDeal).
    //   pickReady  – kdy smí padnout PRVNÍ výběr (u 'blocking' až po dorozdání),
    //   shuffleEnd – kdy je míchání hotové (0 = nemíchá se).
    const REVEAL_TEMPO = {
        kit:   { start: 0,   stagger: 160, fly: 420 },
        claus: { start: 100, stagger: 110, fly: 420 },
    };
    function revealCinematicMs(anim, n, kind) {
        const t = REVEAL_TEMPO[kind] || REVEAL_TEMPO.kit;
        const a = anim || {};
        const total = Math.max(0, n || 0);
        const dealMs = c => c > 0 ? (c - 1) * t.stagger + t.fly : 0;
        if (a.mode === 'blocking') {
            const k = Math.min(a.dealtBefore || 0, total);
            const shuffleEnd = t.start + dealMs(k) + STORE_SHUFFLE_MS;
            return { pickReady: shuffleEnd + dealMs(total - k) + STORE_BUF_MS, shuffleEnd };
        }
        const pickReady = t.start + dealMs(total) + STORE_BUF_MS;
        const shuffleEnd = a.mode === 'proactive'
            ? t.start + dealMs(total) + STORE_SHUFFLE_MS : 0;
        return { pickReady, shuffleEnd };
    }

    function handleReshuffleAndBroadcast(room, gs, baseDelay = 400) {
        if (gs.deck._reshuffleOccurred) {
            const count = gs.deck._reshuffleCount || 20;
            const isProactive = gs.deck._reshuffleWasProactive === true;
            const topCardId = gs.deck.discardTop()
                ? gs.deck.discardTop().id
                : null;
            gs.deck._reshuffleOccurred = false;
            gs.deck._reshuffleCount = 0;
            gs.deck._reshuffleWasProactive = false;
            // Klientská míchací cinematika běží ~5,5 s (viz reshuffle_anim). Boti na ni musí
            // počkat, i když je zamíchání proaktivní (broadcast odejde hned) – jinak by hráli
            // „přes" animaci. scheduleBotTick tento čas respektuje (viz server/bots.js).
            room._reshuffleBlockUntil = Date.now() + 5700;
            const seen = new Set();
            room.players.forEach(rp => {
                if (seen.has(rp.socketId)) return;   // debug: jeden socket = víc hráčů
                seen.add(rp.socketId);
                const s = io.sockets.sockets.get(rp.socketId);
                if (s) s.emit('reshuffle_anim', { cardCount: count, proactive: isProactive, topCardId });
            });
            io.to(room.id + '_spectators').emit('reshuffle_anim', { cardCount: count, proactive: isProactive, topCardId });
            if (isProactive) {
                broadcastRoomDelayed(room, baseDelay);
            } else {
                broadcastRoomDelayed(room, 5700);
            }
        } else {
            broadcastRoomDelayed(room, baseDelay);
        }
    }

    // ── High Noon: odkrytí karty události ────────────────────────────────────
    // Pravidla jen označí, že se odkryla nová karta (gs._pendingHighNoonReveal); emit
    // řeší tenhle hook volaný z broadcastRoom PŘED odesláním stavu. Důvod: nextTurn()
    // se volá z pěti různých cest (end_turn, odhoz, vězení, smrt na dynamit, auto-tah),
    // ale všechny končí broadcastem – jeden hook je pokryje všechny.
    // Hrají-li se obě rozšíření, odkryjí se v jednom okamžiku DVĚ karty (nejdřív High Noon,
    // pak Fistful of Cards). Emitují se za sebou – fronta animací na klientu je přehraje
    // v pořadí a boti se podrží o obě cinematiky.
    // Divoký západ (`_pendingWwsReveal`) jde touž cestou, jen ho neodkrývá začátek tahu,
    // ale zahraný Dostavník / Wells Fargo – proto si s sebou nese vlastní `playerIdx`
    // (kartu otáčí ten, kdo ji zahrál, ne nutně hráč, kterého by měl klient rozsvítit).
    function flushHighNoonReveal(room) {
        const gs = room.gameState;
        if (!gs) return;
        const pending = [gs._pendingHighNoonReveal, gs._pendingFistfulReveal,
                         gs._pendingWwsReveal].filter(Boolean);
        if (!pending.length) return;
        gs._pendingHighNoonReveal = null;
        gs._pendingFistfulReveal = null;
        gs._pendingWwsReveal = null;
        pending.forEach(ev => {
            emitAnim(room, {
                type: 'high_noon_reveal',
                // deck: ze kterého balíčku karta vzlétá a kam dosedne ('hn' | 'ff').
                deck: ev.deck || 'hn',
                ...(ev.ff ? { ff: true } : {}),   // společný balíček: karta je z Fistfulu
                id: ev.id, key: ev.key, name: ev.name, art: ev.art, remaining: ev.remaining,
                // Kartu odkrývá šerif na začátku SVÉHO tahu, jenže stav (s novým hráčem na
                // tahu) dorazí až po celé cinematice – klient by po celou dobu ukazoval jako
                // hráče na tahu toho předchozího. Posíláme ho tedy s animací.
                playerIdx: ev.playerIdx ?? gs.currentPlayerIndex,
            });
        });
        // Boti po tu dobu nehrají – klient drží stav ve frontě a divák by jinak koukal
        // na odkrytou kartu, zatímco se hra pod ní posouvá dál.
        room._hnBlockUntil = Math.max(room._hnBlockUntil || 0,
                                      Date.now() + pending.length * hnRevealMs());
    }

    // ── Divoký západ – Sacagaway: přetočení všech vějířů ─────────────────────
    // Karta odkrývá (a její nástupce zase zakrývá) ruce všech hráčů. Pravidla se tím
    // nemění o řádek – mění se REDAKCE stavu (server/rooms.js), takže by ruce jinak
    // skočily z rubů na líce v jednom snímku. Emituje se HNED ZA odkrytím karty události
    // (flushHighNoonReveal), takže fronta animací na klientu přehraje nejdřív kartu
    // a teprve pak vlnu přetáčení; stav (s odkrytými / zakrytými
    // rukama) dorazí až za ní.
    //
    // Na PŘÍCHODU nese payload i ID karet v rukou: klient je v tu chvíli ještě nemá
    // (stav je pořád ten starý, redigovaný) a bez nich by neměl co překlopit lícem nahoru.
    // Na ODCHODU stačí počty – líce klient pořád vidí ve svém stavu.
    function flushSacaFlip(room) {
        const gs = room.gameState;
        const pend = gs && gs._pendingSacaFlip;
        if (!pend) return;
        gs._pendingSacaFlip = null;
        const hands = (gs.players || []).map((p, playerIdx) => (
            pend.open ? { playerIdx, cardIds: (p.hand || []).map(c => c.id) }
                      : { playerIdx, count: (p.hand || []).length }
        ));
        emitAnim(room, { type: 'saca_flip', open: !!pend.open, hands });
        // Boti po dobu přetáčení nehrají – klient drží stav ve frontě a hra by se pod
        // vlnou posunula dál (stejný důvod jako u odkrytí karty události).
        room._wwsBlockUntil = Math.max(room._wwsBlockUntil || 0,
            Date.now() + sacaFlipMs(hands.map(h => h.cardIds ? h.cardIds.length : h.count)));
    }

    // ── Divoký západ – Hřbitov / Helena Zontero: přerozdání rolí ─────────────
    // Pravidla jen označí, co se stalo (gs._helenaAnim / gs._roleShuffleAnim); emit řeší
    // tenhle hák, protože obě karty se spouštějí z úplně jiných míst (Helena uprostřed
    // cizí fáze 2 při zahrání Dostavníku, Hřbitov v krokovači startu tahu) a jediné, co
    // mají společné, je následující broadcast.
    //
    // Pořadí je pořadí v čase:
    //   1. helena_reveal   – sejmutí, které o přerozdání teprve rozhoduje,
    //   2. roles_reshuffle – VEŘEJNÁ půlka: karty rolí, které leží na stole (vyřazení
    //                        hráči pod Hřbitovem, ve hře pro 3 všichni), se sesbírají
    //                        doprostřed, zamíchají a rozdají zpátky rubem nahoru,
    //   3. role_peek       – SOUKROMÁ půlka: „každý hráč se podívá na svou novou roli".
    //                        Jde jedním veřejným eventem se seznamem seatů; každý klient
    //                        si přehraje jen tu svou (stejně jako new_identity_result),
    //                        takže z animace nejde odečíst ani to, kdo se dívá.
    //
    // Tady se taky RESETUJE ledger chování: dedukce „střílel na šerifa, tedy bandita"
    // se přerozdáním stala nepravdou a bot by cílil podle staré mapy. Ledger žije na
    // `room` (mimo broadcastovaný stav), takže si pravidla umí říct jen příznakem.
    // „Každý hráč se podívá na svou novou roli." Payload musí být PRO KAŽDÝ SOCKET JINÝ
    // (roli v něm má jen její majitel), takže na to nestačí ani emitAnim, ani
    // emitAnimPrivate. `playerIdxs` je naopak u všech stejné – fronta animací na klientu
    // podle něj drží stav stejně dlouho, i u toho, kdo si nepřehraje nic (role: null),
    // takže se klienti nerozejdou. Divák nevidí žádnou roli.
    // Roli nese animace, ne stav: nový stav dorazí až ZA cinematikou, takže by si klient
    // ve `state` přečetl pořád tu starou.
    function emitRolePeek(room, peek) {
        if (!roomAlive(room)) return;
        const gs = room.gameState;
        const base = { type: 'role_peek', playerIdxs: peek };
        const seen = new Set();
        room.players.forEach(rp => {
            if (seen.has(rp.socketId)) return;
            seen.add(rp.socketId);
            const s = io.sockets.sockets.get(rp.socketId);
            if (!s) return;
            const mine = peek.includes(rp.playerIdx) ? (gs.players[rp.playerIdx] || {}).role : null;
            s.emit('card_animation', { ...base, role: mine || null });
        });
        io.to(room.id + '_spectators').emit('card_animation', { ...base, role: null });
    }

    // ── Potvrzení nové role („všichni to potvrdí") ───────────────────────────
    // Přerozdané role se rozdávají jako na začátku hry, a stejně jako tam se ROZDÁNÍ
    // POTVRZUJE: každý hráč si svou novou roli prohlédne a klikne OK. Dokud se nesejdou
    // všechna potvrzení, hra se nehne – boti čekají (gate ve scheduleBotTick, server/bots.js)
    // a lidem leží karta přes celou desku (playRolePeek v net/handlers.js).
    //
    // Vzor je `room._introRoleConfirmed` z intra, včetně toho, že boti potvrzují sami
    // (runBotTickOnce). Navíc je tu tvrdá pojistka časem: odpojený hráč s kartou na
    // obrazovce by jinak zasekl hru napořád.
    const ROLE_PEEK_CAP_MS = 30000;

    function startRolePeekConfirm(room, peek) {
        const seats = new Set((peek || []).filter(
            i => (room.players || []).some(rp => rp.playerIdx === i)));
        if (!seats.size) return;
        room._rolePeekConfirm = seats;
        if (room._rolePeekCap) clearTimeout(room._rolePeekCap);
        room._rolePeekCap = setTimeout(() => {
            room._rolePeekCap = null;
            if (!roomAlive(room) || !room._rolePeekConfirm) return;
            room._rolePeekConfirm = null;
            ctx.scheduleBotTick?.(room);
        }, rolePeekMs() + ROLE_PEEK_CAP_MS);
    }

    // Jeden hráč (nebo bot) potvrdil svou novou roli. Poslední potvrzení hru rozjede.
    function confirmRolePeek(room, playerIdx) {
        const wait = room && room._rolePeekConfirm;
        if (!wait || !wait.has(playerIdx)) return;
        wait.delete(playerIdx);
        if (wait.size) return;
        room._rolePeekConfirm = null;
        if (room._rolePeekCap) { clearTimeout(room._rolePeekCap); room._rolePeekCap = null; }
        ctx.scheduleBotTick?.(room);
    }

    function flushWwsRoles(room) {
        const gs = room.gameState;
        if (!gs) return;
        let holdMs = 0;
        if (gs._helenaAnim) {
            const ha = gs._helenaAnim;
            gs._helenaAnim = null;
            emitAnim(room, { type: 'helena_reveal', card: ha.card, red: !!ha.red });
            holdMs += helenaRevealMs();
        }
        if (gs._ledgerResetPending) {
            gs._ledgerResetPending = false;
            if (typeof ctx.initLedger === 'function') ctx.initLedger(room);
        }
        const rs = gs._roleShuffleAnim;
        if (rs) {
            gs._roleShuffleAnim = null;
            // Veřejná půlka se hraje za VŠECHNY seaty, jejichž role se míchá – ne jen za
            // ty, jejichž karta role leží na stole. Helena Zontero v běžné hře nemá na
            // stole ani jednu, takže se dřív neukázalo vůbec nic a role se prostě tiše
            // prohodily (bug 61). `visible` říká klientovi jen to, které karty odněkud
            // startují a někam dosednou; ostatní přiletí zpoza okraje jeviště a zase tam
            // odletí.
            const all = rs.all || rs.visible || [];
            const visible = rs.visible || [];
            if (all.length) {
                emitAnim(room, { type: 'roles_reshuffle', playerIdxs: all, visible });
                holdMs += roleShuffleMs(all.length);
            }
            const peek = rs.peek || [];
            if (peek.length) {
                emitRolePeek(room, peek);
                holdMs += rolePeekMs();
                // „Každý hráč se podívá na svou novou roli." Rozdání se – jako na začátku
                // hry – POTVRZUJE: dokud všichni neklikli OK, hra se nehne (boti čekají,
                // viz scheduleBotTick v server/bots.js). Pojistka časem je nutná, jinak by
                // hru zasekl jediný hráč, který se odpojil s kartou na obrazovce.
                startRolePeekConfirm(room, peek);
            }
        }
        // Boti po tu dobu nehrají – klient drží stav ve frontě a hra by se pod
        // cinematikou posunula dál (stejný důvod jako u odkrytí karty události).
        if (holdMs) room._wwsBlockUntil = Math.max(room._wwsBlockUntil || 0, Date.now() + holdMs);
    }

    // ── Divoký západ – Greygory Deck: líznutí nové dvojice postav ───────────
    // Shora přiletí balíček volných karet postav, stávající dvojice se do něj vrátí,
    // zamíchá se a vypadne z něj nová. Payload zapisují pravidla (`_greygoryDraw`,
    // logic/wildWest.js), tady se vyzvedne, pošle a o dobu cinematiky se podrží boti –
    // klient totiž drží stav ve frontě a hra by se pod ní posunula dál.
    function flushGreygory(room) {
        const gs = room.gameState;
        const ga = gs && gs._greygoryAnim;
        if (!ga) return;
        gs._greygoryAnim = null;
        emitAnim(room, { type: 'greygory_deal', playerIdx: ga.playerIdx,
                         poolSize: ga.poolSize, old: ga.old, next: ga.next });
        room._wwsBlockUntil = Math.max(room._wwsBlockUntil || 0,
                                       Date.now() + greygoryDealMs(ga.poolSize, ga.old.length));
    }

    // ── Město duchů: duch odchází ze hry a odkládá, co mu zbylo na stole ─────
    // Vizuálně TOTÉŽ jako šerifova ztráta karet za pomocníka (karty po jedné do odhozu,
    // bez poklesu životů a bez odhalení role) – duch svou roli odhalil už při vyřazení.
    // Sebral-li je Vulture Sam (`toIdx`), letí místo do odhozu po jedné do jeho ruky –
    // stejnou animací jako Ragtime. Dřív se v tomhle případě neemitovalo nic a karty
    // ze stolu ducha prostě zmizely a naskočily Samovi v ruce s novým stavem.
    function flushGhostLeave(room) {
        const gs = room.gameState;
        const gl = gs && gs._ghostLeaveAnim;
        if (!gl) return;
        gs._ghostLeaveAnim = null;
        // Zlatá horečka: vybavení (`gl.gear`, _gearLeaveAnim) jde pod balíček vybavení –
        // v odhozové animaci letí jako první, k Vulture Samovi nikdy.
        const gear = gl.gear || [];
        if (gl.toIdx == null) {
            emitAnim(room, { type: 'sheriff_penalty_discard', ...gl });
            room._deathBlockUntil = Math.max(room._deathBlockUntil || 0, Date.now() + penaltyDiscardMs(
                (gl.blue?.length || 0) + (gl.weapon ? 1 : 0) + (gl.hand?.length || 0) + gear.length));
            return;
        }
        if (gear.length) {
            emitAnim(room, { type: 'sheriff_penalty_discard', playerIdx: gl.playerIdx,
                             blue: [], weapon: null, hand: [], gear });
            room._deathBlockUntil = Math.max(room._deathBlockUntil || 0,
                Date.now() + penaltyDiscardMs(gear.length));
        }
        // Pořadí jako v cinematice vyřazení (_deathCardSeq na klientu): modré odzadu,
        // pak zbraň, pak ruka. Vizuální slot je v jednotné konvenci „slot 0 = zbraň".
        // Ruka odzadu: klient kartu z vějíře odebere hned (stolenIndex), takže by se
        // při postupu odpředu posunuly indexy zbylých karet.
        const steps = [];
        const blue = gl.blue || [], hand = gl.hand || [];
        for (let k = blue.length - 1; k >= 0; k--) steps.push({ area: 'board', boardIdx: 1 + k, id: blue[k].id });
        if (gl.weapon) steps.push({ area: 'weapon', boardIdx: 0, id: gl.weapon.id });
        for (let h = hand.length - 1; h >= 0; h--) steps.push({ area: 'hand', boardIdx: null, id: hand[h].id, handIdx: h });
        steps.forEach(st => {
            const base = { type: 'ragtime_steal', attackerIdx: gl.toIdx, targetIdx: gl.playerIdx,
                           area: st.area, boardIdx: st.boardIdx,
                           stolenIndex: st.area === 'hand' ? st.handIdx : null };
            // Karta z ruky je skrytá – líc uvidí jen Sam, ostatním letí rub.
            if (st.area === 'hand') {
                emitAnimPrivate(room, gl.toIdx, { ...base, stolenCardId: st.id }, { ...base, stolenCardId: null });
            } else {
                emitAnim(room, { ...base, stolenCardId: st.id });
            }
        });
        room._deathBlockUntil = Math.max(room._deathBlockUntil || 0, Date.now() + steps.length * RAGTIME_MS
            + (gear.length ? penaltyDiscardMs(gear.length) : 0));
    }

    // ── Zlatá horečka: koupená karta vyletí z balíčku vybavení ────────────────
    // Nákup (gear_buy), líznutí Joshe McClouda i vyložení Wanted na cíl (gear_target).
    // Kam karta doletí, se pozná až z výsledku pravidel: leží-li před někým, letí
    // tam ('gear'); jinak se použila (hnědá) nebo ji Josh odhodil (černá, kterou už má)
    // a jde pod balíček ('under'). Wanted, který teprve čeká na cíl (GEAR_TARGET),
    // nikde neleží – poletí až s výběrem cíle. Emituje se HNED po akci, ať let předběhne
    // cinematiky efektu karty (Rum, Hokynářství).
    // Hnědá karta, která ještě čeká na volbu (cíl / způsob – gearHeldCard), dosedne
    // ('hold') a zůstane ležet u hráče; pod balíček ji pošle až emitGearRelease (bug Z).
    // `rowIdx` = slot obchodu, ze kterého se koupilo (jen gear_buy): na celém stole karta
    // letí z něj a hned se doplní (`refill`). Wanted čekající na cíl se pak pošle jako
    // 'aim' – kompaktní stůl ho nepřehrává, na celém si karta lehne ke kupujícímu.
    function emitGearAcquire(room, gs, playerIdx, card, rowIdx = null) {
        if (!card || !gs) return;
        const aiming = gs.pendingGearTarget?.card?.id === card.id;
        if (aiming && rowIdx == null) return;
        const owner = (gs.players || []).findIndex(p => (p?.gear || []).some(c => c.id === card.id));
        const held = gearHeldCard(gs)?.id === card.id;
        const to = aiming ? 'aim' : (owner !== -1 ? 'gear' : (held ? 'hold' : 'under'));
        const next = rowIdx == null ? null : gs.gearRow?.[rowIdx];
        emitAnim(room, {
            type: 'gear_acquire', playerIdx, to,
            card: { id: card.id, effect: card.effect },
            toIdx: owner === -1 ? playerIdx : owner,
            slot: owner === -1 ? null : gs.players[owner].gear.findIndex(c => c.id === card.id),
            ...(rowIdx == null ? {} : { rowIdx, refill: next ? { id: next.id, effect: next.effect } : null }),
        });
        room._revealBlockUntil = Math.max(room._revealBlockUntil || 0, Date.now() + gearAcquireMs(to));
    }

    // Držená hnědá karta (viz výš) se s volbou zahrála – teprve teď se zasune pod balíček.
    // `before` = gearHeldCard(gs) PŘED akcí; když pořád čeká (GEAR_MODE → cílený režim
    // přejde do GEAR_TARGET s touž kartou), neletí nic. Emituje se hned po akci, PŘED
    // cinematikami efektu (Hokynářství, Panika…), ať jdou v pořadí, jak se to stalo.
    function emitGearRelease(room, gs, before, playerIdx) {
        if (!before || !gs) return;
        if (gearHeldCard(gs)?.id === before.id) return;
        emitAnim(room, { type: 'gear_release', playerIdx,
                         card: { id: before.id, effect: before.effect } });
        room._revealBlockUntil = Math.max(room._revealBlockUntil || 0, Date.now() + gearReleaseMs());
    }

    // ── Johnny Kisch: stejnojmenné karty odcházejí ze stolu do odhozu ────────
    // Pravidla jen označí, co se odhodilo (gs._johnnyPurgeAnim); emit řeší tenhle hák,
    // protože karta může na stůl přijít třemi cestami (zbraň, modrá/zelená, Vězení).
    // Emituje se PŘED odesláním stavu, takže klient ještě má karty na starých místech.
    function flushJohnnyPurge(room) {
        const gs = room.gameState;
        const list = gs && gs._johnnyPurgeAnim;
        if (!list || !list.length) return;
        gs._johnnyPurgeAnim = null;
        list.forEach(it => {
            emitAnim(room, { type: 'board_to_discard', fromPlayerIdx: it.playerIdx,
                             cardId: it.cardId, boardIdx: it.boardIdx });
        });
    }

    // ── Divoký západ – John Pain: sejmutá karta odchází z odhozu do jeho ruky ─
    // Pravidla jen označí, co si vzal (gs._johnPainAnim) – přesun se děje až ve chvíli,
    // kdy doběhl efekt, kvůli kterému se snímalo, a ta chvíle je uvnitř pravidel
    // (_drainJohnPain), ne u jedné konkrétní socket akce. Karta je v odhozu veřejná,
    // takže letí stejnou animací jako vracení karty Sidu Ketchumovi.
    function flushJohnPain(room) {
        const gs = room.gameState;
        const list = gs && gs._johnPainAnim;
        if (!list || !list.length) return;
        gs._johnPainAnim = null;
        list.forEach(it => {
            emitAnim(room, { type: 'discard_to_hand', toPlayerIdx: it.toPlayerIdx, cardId: it.cardId });
        });
    }

    // ── Divoký západ – Roubík: promluvení stojí 1 život ─────────────────────────
    // Pravidla si pokutu zapíšou (gs.gagSpeak) a `gagFlush` zkusí rovnou nasadit klikaný
    // zásah – hráč si ho pak ubere sám (a smí se zachránit Pivem). Když to zrovna nejde
    // (běží jiný klikaný zásah, fronta odložených akcí, lízání), počká pokuta na nejbližší
    // takové místo. Broadcast je potřeba v OBOU případech: buď je vidět čekající zásah,
    // nebo aspoň to, že má mluvčí zablokovaný chat (`gagBlocked`).
    function applyGagPenalty(room, playerIdx) {
        const gs = room && room.gameState;
        if (!gs || typeof gs.gagSpeak !== 'function') return false;
        if (!gs.gagSpeak(playerIdx)) return false;   // Roubík neplatí / mluvčí není ve hře
        gs.gagFlush();
        handleReshuffleAndBroadcast(room, gs, 0);
        return true;
    }

    // Divoký západ – Zuřivá Doroty: pojistka na vrácení vypůjčeného sedadla. Vrací ho
    // sice `_dorothyPlay` sám (ve `finally`), ale hák před broadcastem je jediný bod,
    // kterým projde každá změna stavu, než ji uvidí klient i bot – takže tady se pozná,
    // kdyby ho někdy nějaká cesta půjčila déle. `_dorothySettle` si klid ověřuje sám
    // (viz logic/wildWest.js).
    function flushDorothy(room) {
        room.gameState?._dorothySettle?.();
    }

    // ── Lucky Duke / Podkova: rozdání odkrytých karet (a míchání uprostřed) ──────
    // Sejmutí se spouští z mnoha akcí (balíček, barel, Vendeta…), takže se boti drží
    // tady, jednou za odkrytí – stejně jako u Kita Carlsona v handlers.game.js.
    function flushLuckyDeal(room) {
        const gs = room.gameState;
        const ld = gs && gs.phase === 'LUCKY_DUKE' ? gs.luckyDukeState : null;
        if (!ld || !ld.anim || room._luckyDealSeen === ld) return;
        room._luckyDealSeen = ld;
        const t = revealCinematicMs(ld.anim, (ld.cards || []).length, 'kit');
        // Zopakované sejmutí (Stepní běžec, bug 99): rozdání u klientů začne až po sestupu
        // staré karty do odhozu (check_park_release ve frontě před stavem).
        const t0 = Date.now() + Math.max(0, (room._checkParkUntil || 0) - Date.now());
        room._revealBlockUntil = Math.max(room._revealBlockUntil || 0, t0 + t.pickReady);
        if (t.shuffleEnd > 0) {
            room._reshuffleBlockUntil = Math.max(room._reshuffleBlockUntil || 0, t0 + t.shuffleEnd);
        }
    }

    // ── Údolí stínů – kolečko voleb (Divoká banda, Tornádo, Poker) ────────────
    // Kolečko může doběhnout z víc akcí (vos_pick, vos_poker_take, play_card, Lee Van
    // Kliff, Zuřivá Doroty), proto si pravidla animaci jen zapíšou (`_vosAnim`) a tady se
    // pošle těsně před stavem – klient ji přehraje a stav podrží ve frontě. Boti počkají
    // stejně dlouho (core/vosAnim.js).
    function flushVosAnim(room) {
        const gs = room.gameState;
        const list = gs && gs._vosAnim;
        if (!list || !list.length) return;
        gs._vosAnim = null;
        let hold = 0;
        list.forEach(a => { emitAnim(room, a); hold += vosAnimMs(a); });
        if (hold) room._vosBlockUntil = Math.max(room._vosBlockUntil || 0, Date.now() + hold);
    }

    // ── Ozbrojení a nebezpeční – lety kostiček a karta z odhozu zpátky do ruky ──
    // Žetony se mění skoro v každé akci (rozmístění, platba, Rez, Frankie, odchod ze hry)
    // a zrušení výstřelu (Křesadlovka, Skrč se! s vylepšením) nastává v různých akcích
    // (obrana, Barel, Bedna) – pravidla si animace jen zapíšou (`_adAnim`) a tady se
    // pošlou těsně před stavem. Boti počkají, než doběhnou (core/armedAnim.js).
    function flushAdAnim(room) {
        const gs = room.gameState;
        const list = gs && gs._adAnim;
        if (!list || !list.length) return;
        gs._adAnim = null;
        let hold = 0;
        list.forEach(a => {
            if (a.type === 'ad_tokens' && !a.flights.length && !a.depleted.length) return;
            emitAnim(room, a);
            hold += adAnimMs(a);
        });
        if (hold) room._vosBlockUntil = Math.max(room._vosBlockUntil || 0, Date.now() + hold);
    }

    // ── Zlatá horečka – lety valounů mezi zásobou a hráči ─────────────────────
    // Zisk i platba nastávají v desítkách různých akcí, takže si je pravidla jen zapíšou
    // (`_zhAnim`, logic/goldRush.js) a tady se pošlou těsně před stavem.
    function flushNuggetAnim(room) {
        const gs = room.gameState;
        const a = gs && gs._zhAnim;
        if (!a) return;
        gs._zhAnim = null;
        if (!a.flights.length) return;
        emitAnim(room, a);
        room._vosBlockUntil = Math.max(room._vosBlockUntil || 0, Date.now() + nuggetsMs(a));
    }

    // ── Velká vlaková loupež – jízda vlaku, braní vagonu a platba stanice ───────
    // Vlak se posouvá na začátku šerifova tahu (krokovač startu tahu, uvnitř cizí akce)
    // i posunem zdarma uvnitř gtr_take – pravidla si animace jen zapíšou (`_gtrAnim`)
    // a tady se pošlou těsně před stavem. Boti počkají (core/trainAnim.js).
    function flushGtrAnim(room) {
        const gs = room.gameState;
        const list = gs && gs._gtrAnim;
        if (!list || !list.length) return;
        // Během intra vlak na stole ještě neleží: první posun šerifova tahu počká na
        // broadcast po `done` (jinak by jízda běžela přes scénu intra).
        if (room._introPlaying) return;
        gs._gtrAnim = null;
        let hold = 0;
        list.forEach(a => {
            const ms = gtrAnimMs(a);
            if (a.type === 'gtr_advance' && !ms) return;   // posun o nula sloupců
            // Poštovní vůz: kartu z ruky do ruky vidí jen dárce a obdarovaný.
            if (a.type === 'gtr_mail') {
                emitAnimPrivate(room, [a.fromIdx, a.toIdx], a, { ...a, cardId: null });
                hold += ms;
                return;
            }
            emitAnim(room, a);
            hold += ms;
        });
        if (hold) room._vosBlockUntil = Math.max(room._vosBlockUntil || 0, Date.now() + hold);
    }

    // ── Údolí stínů – Henry Block: karta se pohne až po jeho výstřelu ──────────
    // Krádež / odhoz Henryho karty se pozastaví (logic/valley.js, _henrySuspend) a dokončí
    // se uvnitř CIZÍ socket akce – té, která výstřel ukončila (obrana, barel, záchrana
    // Pivem…). Pravidla si proto pohyb jen zapíšou (`_henryAnim`) a tady se pošle těsně
    // před stavem stejnými animacemi, jaké by poslal handler bez Henryho: krádež jako
    // Ragtime (z ruky líc vidí jen zloděj), Jesse Jones jako Jesse Jones, odhoz do odhozu.
    function flushHenryMove(room) {
        const gs = room.gameState;
        const a = gs && gs._henryAnim;
        if (!a) return;
        gs._henryAnim = null;
        if (a.mode === 'jesse') {
            const base = { type: 'jesse_jones_draw', playerIdx: a.thiefIdx, fromPlayerIdx: a.henryIdx,
                           stolenIndex: a.stolenIndex };
            emitAnimPrivate(room, a.thiefIdx, { ...base, cardId: a.cardId }, base);
        } else if (a.mode === 'steal') {
            const base = { type: 'ragtime_steal', attackerIdx: a.thiefIdx, targetIdx: a.henryIdx,
                           area: a.area, boardIdx: a.boardIdx, stolenIndex: a.stolenIndex };
            if (a.area === 'hand') {
                emitAnimPrivate(room, a.thiefIdx, { ...base, stolenCardId: a.cardId }, { ...base, stolenCardId: null });
            } else {
                emitAnim(room, { ...base, stolenCardId: a.cardId });
            }
        } else if (a.area === 'hand') {
            // Odhozená karta leží navrchu odhozu = je veřejná (jako u Cat Balou z ruky).
            emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: a.henryIdx, cardId: a.cardId });
        } else {
            emitAnim(room, { type: 'board_to_discard', fromPlayerIdx: a.henryIdx, cardId: a.cardId, boardIdx: a.boardIdx });
        }
        // Boti počkají, až karta doletí – klient do té doby drží stav ve frontě.
        room._vosBlockUntil = Math.max(room._vosBlockUntil || 0, Date.now() + RAGTIME_MS + 60);
    }

    // ── Údolí stínů – Obětavý skok: odměna „2 karty z ruky zachráněného" ─────────
    // Karty se berou buď v handleru vos_save_reward, nebo až po výstřelu Henryho Blocka
    // uvnitř cizí akce (obrana, barel…), proto si je pravidla jen zapíšou (`_vosSaveAnim`)
    // a pošlou se tady. Bere se NÁHODNĚ (DB), takže jako krádež z ruky: líc vidí jen
    // zachránce, ostatním letí rub (pod Sacagaway s gestem zamíchané ruky – bez `chosen`).
    // Pořadí emitů = pořadí braní: klient si kartu z vějíře odebírá podle `stolenIndex`.
    function flushSaveTake(room) {
        const gs = room.gameState;
        const a = gs && gs._vosSaveAnim;
        if (!a) return;
        gs._vosSaveAnim = null;
        (a.taken || []).forEach(({ id, slot }) => {
            const base = { type: 'ragtime_steal', attackerIdx: a.saverIdx, targetIdx: a.victimIdx,
                           area: 'hand', boardIdx: null, stolenIndex: slot };
            emitAnimPrivate(room, a.saverIdx, { ...base, stolenCardId: id }, { ...base, stolenCardId: null });
        });
        const n = (a.taken || []).length;
        if (n) room._vosBlockUntil = Math.max(room._vosBlockUntil || 0, Date.now() + n * RAGTIME_MS + 60);
    }

    // Hák před odesláním stavu (viz broadcastRoom v server/rooms.js). Pořadí = pořadí
    // v čase: duch odejde na konci svého tahu, teprve pak může šerif odkrýt novou událost
    // a teprve za ní (poslední krok startu tahu) může přijít Miláček Valentýn.
    function beforeBroadcast(room) {
        ctx.flushBotQuips?.(room);
        flushDorothy(room);
        // Údolí stínů – Henry Block: pojistka pozastavené akce (výstřel doběhl cestou,
        // která frontu odložených akcí nebere). Před frontou výstřelů – je to pořád
        // efekt zahrané karty – a před flushHenryMove, který pohyb karty pošle.
        room?.gameState?._henryResume?.();
        flushHenryMove(room);
        // Údolí stínů – Obětavý skok: karty z ruky zachráněného (i po výstřelu Henryho).
        flushSaveTake(room);
        // Údolí stínů – pojistka fronty výstřelů: kdyby se hra vrátila do fáze PLAY
        // cestou, která frontu odložených akcí nebere, odpálí se odložený výstřel (Opětovná
        // palba, Roztříštěná kulka, Evelyn) tady – jinak by čekal až na konec tahu.
        room?.gameState?._drainVosShots?.();
        // Údolí stínů – Duch: pojistka úklidu po odchodu (karta Duch zmizela ze stolu
        // cestou, která frontu odložených akcí nebere). Před flushGhostLeave – ten
        // animaci odchodu pošle.
        room?.gameState?._vosGhostSettle?.();
        flushGhostLeave(room);
        flushJohnnyPurge(room);
        flushHighNoonReveal(room);
        flushSacaFlip(room);
        flushWwsRoles(room);
        flushGreygory(room);
        flushJohnPain(room);
        flushLuckyDeal(room);
        flushVosAnim(room);
        flushAdAnim(room);
        flushNuggetAnim(room);
        // Velká vlaková loupež: pojistka „vagon nikdy do ruky" (a doplnění vlaku), pak
        // animace jízdy a braní.
        room?.gameState?._gtrNormalize?.();
        flushGtrAnim(room);
    }

    Object.assign(ctx, { emitAnim, emitAnimPrivate, emitDeathAnim, emitPendingDeathReveal, emitGearAcquire, emitGearRelease,
                         handleAutoEndTurn, handleReshuffleAndBroadcast, storeCinematicMs,
                         storeCloseUntil, applyGagPenalty,
                         revealCinematicMs, confirmRolePeek,
                         beforeBroadcast });
    return ctx;
};
