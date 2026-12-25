// server/handlers.game.js — socket handlery herních akcí (lízání, hraní karet,
// reakce, odhoz, Kit Carlson/Lucky Duke/Barel výběry, Sid/dynamit/pivo záchrany,
// hokynářství). registerGameHandlers(socket, ctx, withRoom) – těla byte-identická.
const { niResultMs } = require('../core/highNoonAnim.js');
const { peyoteRevealMs, lawRevealMs, ranchDiscardMs } = require('../core/fistfulAnim.js');
const { rumRevealMs } = require('../core/goldRushAnim.js');
const { gearHeldCard } = require('../core/goldRush.js');
const { isBlueCard } = require('../core/cardRules.js');
const { pendingActor } = require('../core/pending.js');
const { adArmOk, adUpgradeOk, adCheckVerdict } = require('../core/armed.js');
const { AD_ANIM } = require('../core/armedAnim.js');

// Odešla karta z ruky, tedy PROŠLA pravidly? Pravidla (logic/*) odmítnutou akci mlčky
// ignorují – karta prostě zůstane v ruce. Animace se proto emitují AŽ podle výsledku:
// dřív odletěly bez ohledu na to, jestli se akce povedla, takže se karta u odmítnutého
// tahu (Právo západu, Želízka, Soudce, Kazatel…) mihla do odhozu a s příštím stavem se
// vrátila zpátky do ruky (bug 26). Hledá se podle ID, ne podle délky ruky – schopnosti
// (Suzy Lafayette) můžou ve stejném okamžiku kartu přidat.
function cardLeftHand(player, card) {
    if (!card) return false;
    return !(player?.hand || []).some(c => c && c.id === card.id);
}
// Ozbrojení a nebezpeční: snímek Nebezpečných karet ve hře (kde leží), ať jde po akci
// poznat, která se platbou vyčerpala a odešla do odhozu (`_adDeplete`). Animace je
// obyčejný let ze stolu do odhozu (board_to_discard; `boardIdx` 0 = zbraň).
function adSnapshot(gs) {
    const out = [];
    (gs?.players || []).forEach((p, playerIdx) => {
        if (!p) return;
        if (p.weapon && p.weapon.id !== -1 && p.weapon.dangerous) out.push({ playerIdx, cardId: p.weapon.id, boardIdx: 0 });
        (p.board || []).forEach((c, k) => { if (c && c.dangerous) out.push({ playerIdx, cardId: c.id, boardIdx: 1 + k }); });
    });
    return out;
}
function adDepleted(gs, before) {
    const now = new Set(adSnapshot(gs).map(x => x.cardId));
    return before.filter(x => !now.has(x.cardId));
}

module.exports = function registerGameHandlers(socket, ctx, withRoom) {
    const { emitAnim, emitAnimPrivate, emitDeathAnim, emitPendingDeathReveal, handleAutoEndTurn,
            handleReshuffleAndBroadcast, broadcastRoom, broadcastRoomDelayed } = ctx;
    // Registrace přes guard „čí je tah" (server/guard.js) – zahodí opožděný/duplicitní
    // klik od hráče, na kterého hra nečeká. Bez guardu v ctx (testy s holým ctx) padne
    // zpět na obyčejné socket.on.
    const on = ctx.guardedOn?.(socket) || socket.on.bind(socket);

    on('draw_card', (data) => {
        withRoom((room, p, gs) => {
            const ds = gs.drawPhaseState;
            const playerIdx = ds?.playerIdx;
            // Údolí stínů – Evelyn Shebang: místo karty výstřel. Nic neletí; výstřel čeká ve
            // frontě a odpálí se po fázi lízání (stav ho nese jako RESPOND).
            if (data?.source === 'evelyn') {
                const before = !!ds?.evelynUsed;
                gs.drawCard('evelyn', data.sourceIdx);
                if (!before && gs.drawPhaseState?.evelynUsed && data.sourceIdx !== playerIdx) {
                    ctx.recordBehavior?.(room, { actorIdx: playerIdx, targetIdx: data.sourceIdx, kind: 'hostile' });
                }
                broadcastRoom(room);
                return;
            }
            const isKitCarlson = ds?.isKitCarlson;
            // Claus (Fistful) odkrývá celou řadu naráz a rozdává ji z ní – žádná
            // deck→ruka animace, řadu si klient nakreslí z přechodu fáze (jako u Kita).
            const isClaus = ds?.isClaus;
            const animateDraw = playerIdx !== undefined && playerIdx !== null && !isKitCarlson && !isClaus;
            // Pálenka (Fistful) je zdroj 'liquor' – žádná karta neletí, jen +1 život.
            const isDeckDraw = data.source === 'deck';
            if (animateDraw && data.source === 'discard') {
                const topCard = gs.deck.discardPile[gs.deck.discardPile.length - 1];
                emitAnim(room, { type: 'pedro_draw', playerIdx, cardId: topCard?.id });
            }
            // Dodge City: Pat Brennan bere kartu ze stolu – přichystej animaci (cíl → ruka)
            // z ID/pozice PŘED odebráním; karta je veřejná (leží na stole).
            let patAnim = null;
            if (data.source === 'board' && gs.players[data.sourceIdx]) {
                const tgt = gs.players[data.sourceIdx];
                let stolenId = null, visIdx = null;
                if (data.area === 'weapon') { stolenId = tgt.weapon?.id ?? null; visIdx = 0; }
                else if (data.area === 'board') {
                    visIdx = 1 + (data.cardIdx ?? 0);
                    stolenId = tgt.board?.[data.cardIdx]?.id ?? null;
                }
                if (stolenId != null) patAnim = { type: 'ragtime_steal', attackerIdx: playerIdx, targetIdx: data.sourceIdx, area: data.area, boardIdx: visIdx, stolenCardId: stolenId };
            }
            // Před líznutím z ruky si pamatuj pořadí karet cíle – po odebrání dopočítáme
            // INDEX, ze kterého karta zmizela (Jesse bere náhodnou), ať klient odanimuje
            // správný slot (dřív odebíral poslední → viditelné přeskládání a špatná pozice).
            const victimBefore = (data.source === 'opponent_hand' && gs.players[data.sourceIdx])
                ? gs.players[data.sourceIdx].hand.map(c => c.id) : null;
            // Opuštěný důl (Fistful): z odhozu se líže jen ve FÁZI 1 (viz _mineDrawCard).
            // Zapamatuj si to PŘED líznutím – karta už z hromádky odešla.
            const mineBefore = !!gs._mineTurn && !!ds?.isStartOfTurn && gs.deck.discardPile.length > 0;
            const phaseBefore = gs.phase, drawnBefore = ds?.cardsDrawn ?? -1;
            const handBefore = gs.players[playerIdx]?.hand.length ?? -1;
            gs.drawCard(data.source, data.sourceIdx, data.area, data.cardIdx);
            // Údolí stínů – Henry Block: Jesse / Pat sahají na Henryho kartu → nejdřív
            // výstřel (stav ho nese jako RESPOND), karta se pohne až po něm a její animaci
            // pošle hák před broadcastem (flushHenryMove v server/anim.js). Teď neletí nic.
            if (gs._vosSuspended) { broadcastRoom(room); return; }
            // Klik navíc na balíček (pomalá linka: klient ještě nemá stav, kde už dolízal)
            // – logika ho zahodila, takže se nic nelízlo ani nezměnila fáze. NEANIMUJ nic:
            // jinak by poslední karta z ruky „znovu přiletěla" z balíčku. Jen sesynchronizuj.
            if (gs.phase === phaseBefore && (gs.drawPhaseState?.cardsDrawn ?? -1) === drawnBefore
                && (gs.players[playerIdx]?.hand.length ?? -1) === handBefore) {
                broadcastRoom(room);
                return;
            }
            // Pálenka (Fistful): nic neletí, jen se hráči zvedl život – pošli stav hned.
            if (data.source === 'liquor') {
                broadcastRoom(room);
                return;
            }
            // Pat Brennan – emituj animaci jen když karta opravdu přešla do jeho ruky.
            if (patAnim && gs.players[playerIdx]?.hand.some(c => c.id === patAnim.stolenCardId)) {
                emitAnim(room, patAnim);
                // Animace letu je 360ms; broadcast musí dorazit TĚSNĚ před dosednutím (ne až
                // po něm), jinak karta po zániku sprite na chvíli zmizí, než ji přidá nový stav
                // (animace „nenavazovala"). Karta se v ruce do dosednutí drží skrytá (staging).
                broadcastRoomDelayed(room, 330);
                return;
            }
            if (animateDraw && data.source === 'opponent_hand') {
                // Ukradená karta je teď poslední v ruce Jesseho – majitel ji vidí (reveal
                // flip rub→líc za letu), ostatní jen rub. stolenIndex posíláme VŠEM (u diváků
                // jen rub, identitu karty to neprozradí; cíl svou ruku vidí, takže mu to sedí).
                const hand = gs.players[playerIdx].hand;
                const stolenId = hand[hand.length - 1]?.id;
                const stolenIndex = victimBefore ? victimBefore.indexOf(stolenId) : -1;
                emitAnimPrivate(room, playerIdx,
                    { type: 'jesse_jones_draw', playerIdx, fromPlayerIdx: data.sourceIdx, cardId: stolenId, stolenIndex },
                    { type: 'jesse_jones_draw', playerIdx, fromPlayerIdx: data.sourceIdx, stolenIndex });
            }
            if (gs.phase === 'BLACK_JACK_CHECK') {
                // Black Jack 2. karta: ŽÁDNÁ deck→ruka animace – klient spustí reveal
                // z přechodu fáze (BLACK_JACK_CHECK) a po revealu se sám vyhodnotí.
                handleReshuffleAndBroadcast(room, gs, 0);
                return;
            }
            if (animateDraw && isDeckDraw) {
                // Líznutí z balíčku: majitel uvidí reveal (flip rub→líc skutečné karty,
                // kterou si bere), ostatní jen rub. Líznutá karta je teď poslední v ruce.
                const hand = gs.players[playerIdx].hand;
                const drawn = hand[hand.length - 1];
                const drawnId = drawn?.id;
                // Fistful – Právo západu: tuhle kartu musí hráč zahrát, takže se místo
                // běžného líznutí ukáže CELÉMU STOLU (nálet doprostřed, překlopení, výdrž,
                // pak do ruky). V ruce už je zase tajná – proto ji redakce nepouští.
                if (drawn && gs.players[playerIdx]._lawCardId === drawnId) {
                    emitAnim(room, { type: 'law_reveal', playerIdx, card: drawn });
                    room._revealBlockUntil = Math.max(room._revealBlockUntil || 0, Date.now() + lawRevealMs());
                } else if (mineBefore) {
                    // Opuštěný důl: ve fázi 1 se líže z ODHOZU, kde karta ležela lícem
                    // nahoru – celý stůl ji viděl dopředu (to je pointa karty), takže se
                    // posílá veřejně. Klient ji díky tomu u soupeře přetočí za letu na rub,
                    // místo aby mu z veřejné hromádky odletěl rub neznámé karty.
                    emitAnim(room, { type: 'draw', playerIdx, cardId: drawnId, fromDiscard: true });
                } else {
                    // Divoký západ: poslední karta Dostavníku / Wells Farga otáčí kartu
                    // události, takže hned za líznutím jde do fronty cinematika odkrytí
                    // (4,6 s) a stav čeká až za ní – karta by se majiteli objevila v ruce
                    // teprve po ní (bug 67). Pošleme mu proto i DATA líznuté karty a klient
                    // si ji položí do ruky rovnou se startem letu (staging jako u karty,
                    // která ve stavu už je); stav ji za cinematikou jen potvrdí. Jde to jen
                    // MAJITELI (emitAnimPrivate), ostatním pořád letí jen rub.
                    // Posílají se VŠECHNY karty líznuté v téhle fázi, ne jen poslední (bug 70):
                    // stav po předchozím líznutí odchází s odkladem 350 ms, takže při rychlém
                    // dvojkliku odejde až po tomhle líznutí – tedy taky až za cinematikou.
                    // Klient by pak měl v ruce jen poslední kartu, předchozí by mu chyběla
                    // a obě by mířily na stejný slot. Co už ve stavu má, přeskočí.
                    const revealPending = !!(gs._pendingWwsReveal || gs._pendingHighNoonReveal ||
                                             gs._pendingFistfulReveal);
                    const stageCards = revealPending && drawnBefore >= 0
                        ? hand.slice(-Math.min(hand.length, drawnBefore + 1)) : undefined;
                    // Ostatní karty neznají, ale stav jim za cinematikou dorazí stejně pozdě –
                    // soupeři by se líznutá karta v ruce objevila až po odkrytí karty události.
                    // Pošleme jim proto aspoň, kolik karet má po líznutí v ruce (délka ruky je
                    // veřejná) a klient mu po dosednutí doplní placeholdery.
                    const stageHandLen = revealPending ? hand.length : undefined;
                    emitAnimPrivate(room, playerIdx,
                        { type: 'draw', playerIdx, cardId: drawnId, stageCards, stageHandLen },
                        { type: 'draw', playerIdx, stageHandLen });
                }
            }
            if (isKitCarlson || isClaus) {
                // Odkrytou řadu (a případné míchání uprostřed ní) si přehrává klient –
                // _revealAnim potlačil legacy reshuffle_anim, takže stav odejde hned
                // a boti se o tu dobu podrží stejně jako v hokynářství.
                const st = isKitCarlson ? gs.kitCarlsonState : gs.clausState;
                const t = ctx.revealCinematicMs?.(st?.anim, st?.revealed?.length || 0,
                                                  isKitCarlson ? 'kit' : 'claus');
                if (t) {
                    room._revealBlockUntil = Math.max(room._revealBlockUntil || 0, Date.now() + t.pickReady);
                    if (t.shuffleEnd > 0) {
                        room._reshuffleBlockUntil = Math.max(room._reshuffleBlockUntil || 0,
                                                             Date.now() + t.shuffleEnd);
                    }
                }
                handleReshuffleAndBroadcast(room, gs, 0);
            } else if (gs.deck._reshuffleOccurred) {
                handleReshuffleAndBroadcast(room, gs, 400);
            } else {
                // Flat 350ms pro kazdou kartu zvlast - nezavisle na poradi
                // (350ms < 380ms animace, takze karta bude v state kdyz timer vybehne)
                setTimeout(() => broadcastRoom(room), 350);
            }
        });
    });

    // Payload je index karty, nebo { index, up, pay } – Ozbrojení a nebezpeční: vylepšení
    // hnědé karty (Kolona, Malý doušek) a odkud se platí (adresy žetonů).
    on('play_card', (d) => {
        withRoom((room, p, gs) => {
            const i = (d && typeof d === 'object') ? d.index : d;
            const adOpts = (d && typeof d === 'object') ? { up: d.up || 0, pay: Array.isArray(d.pay) ? d.pay : [] } : {};
            // Velká vlaková loupež – Sgt. Blaze: koho vyjme z hromadného efektu karty.
            gs.gtrBlazePick?.(d && typeof d === 'object' ? d.exempt : null);
            // Velká vlaková loupež: Plnou parou vpřed (volba efektu lokomotivy) a Vodojem
            // (který vagon, komu ho vyložit) jdou se zahráním.
            if (d && typeof d === 'object') {
                if (d.fullSteam === 'double' || d.fullSteam === 'cancel') adOpts.fullSteam = d.fullSteam;
                if (Number.isInteger(d.gtrCar)) adOpts.gtrCar = d.gtrCar;
                if (Number.isInteger(d.placeOn)) adOpts.placeOn = d.placeOn;
            }
            const player = gs.getCurrentPlayer();
            const card = player?.hand[i];
            // Neplatné vylepšení / platba: pravidla kartu odmítnou, takže nic neanimuj.
            if (card && (adOpts.up || (adOpts.pay && adOpts.pay.length)) &&
                !adUpgradeOk(gs, gs.currentPlayerIndex, card, adOpts.up, adOpts.pay)) {
                broadcastRoom(room);
                return;
            }
            // Ozbrojení a nebezpeční: Nebezpečná karta, kterou vyložit nejde (málo žetonů
            // v zásobě, Bomba před fází A4), se neanimuje vůbec – playCard ji odmítne.
            const adRefused = !!card?.dangerous && !adArmOk(gs, player, card);
            // Zelené karty (Dodge City) i Nebezpečné karty se vykládají na stůl jako modré.
            if (adRefused) {
                // nic – karta zůstává v ruce
            } else if (isBlueCard(card) || card?.green || card?.dangerous) {
                const boardIdx = card.type === 'Zbraň' ? 0 : 1 + player.board.length;
                emitAnim(room, { type: 'hand_to_board', playerIdx: gs.currentPlayerIndex, cardId: card?.id, boardIdx });
                const isWeaponSwap = card.type === 'Zbraň' && player.weapon && player.weapon.id !== -1;
                if (isWeaponSwap) {
                    const oldWeaponId = player.weapon.id;
                    gs.playCard(i);
                    // Po gs.playCard() je stará zbraň už v discardPile (logic ji tam přidal).
                    // Dočasně ji vyjmeme aby se nezobrazila v odhozu dřív než animace doletí.
                    const removedWeapon = gs.deck.takeFromDiscard(oldWeaponId);
                    // Animace: nová zbraň letí ruka→stůl (380ms), stará stůl→odhoz (420ms start, 380ms trvání → konec ~800ms)
                    setTimeout(() => {
                        emitAnim(room, { type: 'board_to_discard', fromPlayerIdx: gs.currentPlayerIndex, cardId: oldWeaponId, boardIdx: 0 });
                    }, 420);
                    // Broadcast za 390ms: nová zbraň je v ruce, stará JEŠTĚ není v odhozu
                    broadcastRoomDelayed(room, 390);
                    // Za 820ms: vrátíme starou zbraň do odhozu a broadcastujeme finální stav
                    setTimeout(() => {
                        if (removedWeapon) gs.deck.discard(removedWeapon);
                        broadcastRoom(room);
                    }, 820);
                    return;
                }
            } else if (!card?.discardExtra) {
                // Karta „odhoď další kartu" zůstává v ruce, dokud hráč nevybere druhou
                // kartu (fáze DISCARD_ANOTHER) – teď ji tedy do odhozu neodanimujeme.
                emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: gs.currentPlayerIndex, cardId: card?.id });
            }
            const _adBefore = adSnapshot(gs);
            gs.playCard(i, adOpts);
            // Platba za vylepšení mohla vyčerpat Nebezpečnou kartu (odejde do odhozu).
            adDepleted(gs, _adBefore).forEach(x => emitAnim(room, { type: 'board_to_discard',
                fromPlayerIdx: x.playerIdx, cardId: x.cardId, boardIdx: x.boardIdx }));
            // Hokynářství: míchání si přebírá klientská cinematika (openStore potlačil
            // legacy reshuffle_anim), takže tady jen zapamatuj, KDY dojede. U proaktivního
            // režimu se během něj smí brát, ale po posledním výběru na něj hra počká.
            if (gs.phase === 'STORE') {
                const t = ctx.storeCinematicMs?.(gs);
                room._storeShuffleUntil = t?.shuffleEnd > 0 ? Date.now() + t.shuffleEnd : 0;
            }
            handleReshuffleAndBroadcast(room, gs);
        });
    });

    on('play_bang', (d) => {
        withRoom((room, p, gs) => {
            const attacker = gs.players[d.attackerIdx];
            const card = attacker?.hand[d.cardIdx];
            // Animace se emituje AŽ podle výsledku: pravidla můžou kartu mlčky odmítnout
            // (Právo západu, Želízka, Kazatel, vyčerpaný limit Bang!) a dřív odletěla do
            // odhozu tak jako tak – s dalším stavem se pak vrátila do ruky, což vypadalo
            // jako bliknutí (bug 26). Pořadí vůči klientovi se nemění: emit je pořád před
            // broadcastem, takže animace dorazí dřív než stav.
            // Údolí stínů – Dvojitá rána jde do odhozu hned za kartou BANG! (aimCardId).
            const aimCard = d.aimCardId != null ? attacker?.hand.find(c => c && c.id === d.aimCardId) : null;
            const _adBefore = adSnapshot(gs);
            // Ozbrojení a nebezpeční: efekt zbraně, vylepšení a další cíle Rychlopalby.
            const adOpts = { adWeapon: !!d.adWeapon, up: d.up || 0, band: !!d.band,
                             pay: Array.isArray(d.pay) ? d.pay : [], extra: Array.isArray(d.extra) ? d.extra : [] };
            gs.playBang(d.attackerIdx, d.targetIdx, d.cardIdx, d.aimCardId ?? null, adOpts);
            // Bandalír / zbraň / zdroj vylepšení zaplacený posledním žetonem odejde do odhozu.
            adDepleted(gs, _adBefore).forEach(x => emitAnim(room, { type: 'board_to_discard',
                fromPlayerIdx: x.playerIdx, cardId: x.cardId, boardIdx: x.boardIdx }));
            if (cardLeftHand(attacker, card)) {
                emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: d.attackerIdx, cardId: card?.id });
            }
            // Thunderer: karta BANG! odletí do odhozu a hned se vrátí do ruky.
            const _th = gs._adThunderDone;
            gs._adThunderDone = null;
            if (_th) {
                emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: _th.playerIdx, cardId: _th.cardId });
                emitAnim(room, { type: 'discard_to_hand', toPlayerIdx: _th.playerIdx, cardId: _th.cardId });
            }
            adOpts.extra.forEach(t => {
                if (t !== d.attackerIdx) ctx.recordBehavior?.(room, { actorIdx: d.attackerIdx, targetIdx: t, kind: 'hostile' });
            });
            if (aimCard && cardLeftHand(attacker, aimCard)) {
                emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: d.attackerIdx, cardId: aimCard.id });
            }
            if (d.targetIdx !== d.attackerIdx) ctx.recordBehavior?.(room, { actorIdx: d.attackerIdx, targetIdx: d.targetIdx, kind: 'hostile' });
            broadcastRoomDelayed(room);
        });
    });

    on('play_special', (d) => {
        withRoom((room, p, gs) => {
            gs.gtrBlazePick?.(d && d.exempt);   // Sgt. Blaze (Šíp s víc cíli)
            const atk = gs.players[d.attackerIdx];
            const tar = d.targetIdx !== null ? gs.players[d.targetIdx] : null;
            const card = atk?.hand[d.cardIdx];
            const isPanicCB = card?.type === 'Panika!' || card?.type === 'Cat Balou';
            // Slot Vězení se počítá PŘED zahráním (po něm už karta na stole leží).
            const jailBoardIdx = 1 + (tar?.board?.length || 0);
            // Ozbrojení a nebezpeční – vylepšení Šípu (další cíle) a Squaw (karta do ruky).
            const _adBefore = adSnapshot(gs);
            const adOpts = (d.up || (Array.isArray(d.pay) && d.pay.length) || (Array.isArray(d.extra) && d.extra.length))
                ? { up: d.up || 0, pay: Array.isArray(d.pay) ? d.pay : [], extra: Array.isArray(d.extra) ? d.extra : [] }
                : null;
            gs.playSpecialCard(d.attackerIdx, d.targetIdx, d.cardIdx, adOpts);
            // Zdroj vylepšení zaplacený posledním žetonem odejde do odhozu.
            adDepleted(gs, _adBefore).forEach(x => emitAnim(room, { type: 'board_to_discard',
                fromPlayerIdx: x.playerIdx, cardId: x.cardId, boardIdx: x.boardIdx }));
            // Odmítla-li pravidla kartu (Právo západu, Želízka, Soudce…), zůstala v ruce
            // a nesmí se animovat nic – dřív odletěla dřív, než se o ní rozhodlo, a
            // s dalším stavem se vrátila (bug 26).
            if (!cardLeftHand(atk, card)) { broadcastRoomDelayed(room); return; }
            if (isPanicCB) {
                room._pendingPanicCard = { type: card.type === 'Panika!' ? 'panic_sequence' : 'catbalou_sequence',
                    attackerIdx: d.attackerIdx, targetIdx: d.targetIdx, cardId: card?.id };
            } else if (card?.type === 'Vězení' || card?.type === 'Chřestýš' || card?.type === 'Odměna' || card?.type === 'Duch' || card?.type === 'Bomba') {
                // Údolí stínů: Chřestýš, Odměna a Duch letí před cíl stejně jako Vězení.
                // Ozbrojení a nebezpeční: Bomba taky.
                emitAnim(room, { type: 'jail_sequence', attackerIdx: d.attackerIdx, targetIdx: d.targetIdx, cardId: card?.id, boardIdx: jailBoardIdx });
            } else {
                emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: d.attackerIdx, cardId: card?.id });
            }
            // Cílené hostilní karty (Vězení/Panika/Cat Balou/Duel) → ledger chování (dedukce rolí).
            if (d.targetIdx != null && ['Vězení', 'Panika!', 'Cat Balou', 'Duel', 'Vlaková loupež'].includes(card?.type)) {
                ctx.recordBehavior?.(room, { actorIdx: d.attackerIdx, targetIdx: d.targetIdx, kind: 'hostile' });
            }
            // Údolí stínů: Chřestýš a Odměna před CIZÍHO hráče jsou nepřátelské (před sebe ne).
            if (d.targetIdx != null && d.targetIdx !== d.attackerIdx && ['Chřestýš', 'Odměna', 'Bomba'].includes(card?.type)) {
                ctx.recordBehavior?.(room, { actorIdx: d.attackerIdx, targetIdx: d.targetIdx, kind: 'hostile' });
            }
            // Ozbrojení a nebezpeční: Šíp na všechny cíle, Squaw na cizího hráče.
            if (card?.type === 'Šíp') {
                [d.targetIdx].concat(adOpts?.extra || []).forEach(t => {
                    if (t != null && t !== d.attackerIdx) ctx.recordBehavior?.(room, { actorIdx: d.attackerIdx, targetIdx: t, kind: 'hostile' });
                });
            }
            if (card?.type === 'Squaw' && d.targetIdx != null && d.targetIdx !== d.attackerIdx) {
                ctx.recordBehavior?.(room, { actorIdx: d.attackerIdx, targetIdx: d.targetIdx, kind: 'hostile' });
            }
            // Údolí stínů: Duch vrací vyřazeného do hry – to je pomoc (jeho roli zná celý stůl).
            if (d.targetIdx != null && card?.type === 'Duch') {
                ctx.recordBehavior?.(room, { actorIdx: d.attackerIdx, targetIdx: d.targetIdx, kind: 'support' });
            }
            // Panika/Cat Balou nemusí vždy nastartovat výběr karty (Apache Kid je imunní
            // vůči ♦ → karta se odhodí naprázdno). Držení karty v ruce dělej JEN když
            // opravdu běží výběr (SELECTING_TARGET_CARD), jinak zůstane _pendingPanicCard
            // viset a bot by kartu zahrál znovu a znovu (stall).
            if (isPanicCB && gs.phase !== 'SELECTING_TARGET_CARD') {
                delete room._pendingPanicCard;
                emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: d.attackerIdx, cardId: card?.id });
            }
            if (isPanicCB && room._pendingPanicCard) {
                // playSpecialCard kartu odhodil hned, ale animaci (panic/catbalou) emitujeme
                // až ve select_target_card. Kartu podržíme mimo odhoz, ať se u diváků neobjeví
                // dřív, než ji tam animace doveze (re-add po doletu). NAVÍC ji dočasně vrať do
                // RUKY útočníka na původní index – ať v jeho vějíři zůstane vidět, dokud ji
                // nezvedne animace. Jinak (typicky u BOTA) zmizí hned na tomto broadcastu a
                // panika přiletí až po dalším ticku bota → viditelná mezera „karta zmizela,
                // pak nic, pak přiletí". Klient ji z ruky odebere přesně se startem animace
                // (_liftCardFromHand), server ji vyndá v select_target_card níže.
                const heldCard = gs.deck.takeFromDiscard(card.id);
                if (heldCard) atk.hand.splice(Math.min(d.cardIdx, atk.hand.length), 0, heldCard);
                room._pendingPanicCard.held = heldCard ? [heldCard] : [];
                room._pendingPanicCard.heldInHand = !!heldCard;
            }
            broadcastRoomDelayed(room);
        });
    });

    on('select_target_card', (d) => {
        withRoom((room, p, gs) => {
            const pending = room._pendingPanicCard;
            if (pending) {
                const target = gs.players[pending.targetIdx ?? p.playerIdx];
                let boardIdx = null;
                if (d.area === 'weapon') {
                    boardIdx = 0;
                } else if (d.area === 'board') {
                    // Vizuální slot v jednotné konvenci „slot 0 = zbraň" (klient si ji u
                    // soupeřů bez zbraně sám posune – viz getBoardPos v net/handlers.js).
                    boardIdx = 1 + (d.cardIdx ?? 0);
                }
                // Veřejné ID ukradené karty (z ruky je skryté). Výzbroj/stůl čteme
                // PŘED resolvem, dokud je karta ještě u cíle.
                let stolenCardId = pending.cardId;
                if (d.area === 'hand') stolenCardId = null;
                else if (d.area === 'weapon') stolenCardId = target?.weapon?.id ?? null;
                else if (d.area === 'board') stolenCardId = target?.board?.[d.cardIdx]?.id ?? null;
                const isPanic = pending.type === 'panic_sequence';
                const attackerIdx = pending.attackerIdx;
                const held = pending.held || [];
                // Z ruky se bere NÁHODNÁ karta – zapamatuj si pořadí ruky cíle PŘED resolvem,
                // ať pak dopočítáš, ze kterého slotu vějíře karta odešla (stolenIndex). Klient
                // podle něj odebere správnou kartu (u vlastní ruky je to vidět!) a rozehraje
                // let z jejího místa – stejně jako Jesse Jones.
                const victimHandBefore = (d.area === 'hand' && target) ? target.hand.map(c => c.id) : null;
                // Velká vlaková loupež: ukradený vagon jde na stůl zloděje (toBoard), zničený
                // pod balíček vagonů – v odhozu tedy navrchu NENÍ.
                const stolenIsRail = d.area === 'board' && !!target?.board?.[d.cardIdx]?.railcar;
                delete room._pendingPanicCard;
                // Paniku/CB jsme na play_special dočasně vrátili do ruky útočníka (ať v ní
                // zůstane vidět, než ji zvedne animace). Teď, když animaci pouštíme, ji z ruky
                // zase vyndej – do odhozu se vrátí až po doletu (viz held/animEnd níže).
                if (pending.heldInHand && held[0]) {
                    const atkH = gs.players[attackerIdx].hand;
                    const hi = atkH.findIndex(c => c.id === held[0].id);
                    if (hi !== -1) atkH.splice(hi, 1);
                }
                gs.resolveCardSelection(d.attackerIdx, d.area, d.cardIdx);
                // Údolí stínů – Henry Block: krádež / odhoz čeká, až Henryho výstřel doběhne
                // (karta se pohne až po něm, animaci pošle flushHenryMove). Zahraná Panika /
                // Cat Balou ale odešla už teď – doletí rovnou do odhozu.
                if (gs._vosSuspended) {
                    held.forEach(c => gs.deck.discard(c));
                    emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: attackerIdx, cardId: held[0]?.id ?? pending.cardId });
                    broadcastRoomDelayed(room, 420);
                    return;
                }
                // Cat Balou z ruky: odhozená karta je teď navrchu odhozu = VEŘEJNÁ, takže
                // pošli její skutečné ID – ať se za letu odhalí (rub→líc) a natočí do odhozu
                // (u soupeře naproti se dřív posílal jen rub → karta se ani neotočila, ani
                // nepřetočila). Panika z ruky zůstává skrytá (míří do ruky útočníka).
                if (!isPanic && d.area === 'hand') {
                    stolenCardId = gs.deck.discardTop()?.id ?? null;
                }
                // Slot ve vějíři cíle (jen z ruky). Posílá se VŠEM – identitu karty to
                // neprozradí (ostatní vidí pořád jen rub), ale ruka se přeskládá správně.
                const handSlotOf = (id) => {
                    const i = victimHandBefore ? victimHandBefore.indexOf(id) : -1;
                    return i === -1 ? null : i;
                };
                if (isPanic && d.area === 'hand') {
                    // Panika z ruky: útočník si vzal kartu do ruky a zná ji (poslední
                    // v ruce), ostatní vidí jen rub.
                    const atkHand = gs.players[attackerIdx].hand;
                    const ownerStolenId = atkHand[atkHand.length - 1]?.id;
                    const stolenIndex = handSlotOf(ownerStolenId);
                    emitAnimPrivate(room, attackerIdx,
                        { ...pending, area: d.area, boardIdx, stolenIndex, stolenCardId: ownerStolenId },
                        { ...pending, area: d.area, boardIdx, stolenIndex, stolenCardId: null });
                } else {
                    const atkBoard = gs.players[attackerIdx]?.board || [];
                    const toBoard = isPanic && stolenIsRail && atkBoard.some(c => c.id === stolenCardId);
                    emitAnim(room, { ...pending, area: d.area, boardIdx, stolenCardId,
                                     stolenIndex: d.area === 'hand' ? handSlotOf(stolenCardId) : null,
                                     ...(toBoard ? { toBoard: true, toBoardIdx: atkBoard.length } : {}) });
                }
                // Cat Balou: ukradená karta právě skončila navrchu odhozu – taky ji
                // podržíme, ať se u diváků neobjeví dřív, než ji tam doveze animace.
                if (!isPanic && !stolenIsRail) {
                    const top = gs.deck.discardTop();
                    if (top) { gs.deck.takeFromDiscard(top.id); held.push(top); }
                }
                // Stav rozešli AŽ po doletu vícedílné animace (panic ~600, catbalou ~670 ms):
                // ukradená karta se pak objeví v ruce útočníka přesně když tam dosedne (ne hned
                // na broadcastu = „moc brzo"), cíl už kartu vizuálně ztratil (klient) a podržené
                // karty (panika/CB + u CB zničená) naskočí v odhozu včas. Do té doby žádný
                // broadcast – dřív šel hned na 400 ms a karta se objevila předčasně.
                const animEndMs = pending.type === 'catbalou_sequence' ? 670 : 600;
                setTimeout(() => {
                    held.forEach(c => gs.deck.discard(c));
                    broadcastRoom(room);
                }, animEndMs);
                return;
            }
            // Rvačka (isBrawl): karta cíle letí do odhozu. U výzbroje/stolu čteme ID + vizuální
            // slot PŘED resolvem; z ruky (náhodná) až po resolvu (skončí navrchu odhozu).
            const sel = gs.pendingSelection;
            // Daltonové (High Noon) letí do odhozu úplně stejně jako Rvačka – jen si kartu
            // vybírá její vlastník sám (attacker === target) a nikdy to není karta z ruky.
            // Velká vlaková loupež – Cirkusácký vagon: odhazuje majitel sám, jako u Daltonů.
            const isBrawl = sel?.isBrawl || sel?.isDaltons || sel?.isGtrCircus;
            const victimIdx = sel?.targetIdx;
            const victim = gs.players[victimIdx];
            // Dělení karet mrtvého mezi víc Vulture Samů: vzatá karta letí od mrtvého do
            // ruky Sama (stejná animace jako Ragtime). ID ze stolu/výzbroje čteme PŘED
            // resolvem, z ruky až po něm (je to skrytá karta – majitel ji uvidí, ostatní rub).
            const isVultureSplit = sel?.isVultureSplit;
            // Panika!/Cat Balou BEZ karty, která by letěla (panic_sequence): efekt zopakovaný
            // Lee Van Kliffem, nebo zahraný Láhví / Komplicem (Zlatá horečka). Letí tedy jen
            // to, co se opravdu hýbe – ukradená karta k útočníkovi (stejně jako u dělení
            // mezi Vulture Samy), zničená do odhozu (stejně jako u Rvačky).
            const isPlainSel = !!sel && !sel.isBrawl && !sel.isDaltons && !sel.isGtrCircus && !isVultureSplit;
            const isPlainSteal = isPlainSel && sel.sourceCardType === 'Panika!';
            const isPlainDiscard = isPlainSel && sel.sourceCardType === 'Cat Balou';
            let vsCardId = null, vsVisBoardIdx = null;
            if ((isVultureSplit || isPlainSteal) && victim) {
                if (d.area === 'weapon') { vsCardId = victim.weapon?.id ?? null; vsVisBoardIdx = 0; }
                else if (d.area === 'board') {
                    vsVisBoardIdx = 1 + (d.cardIdx ?? 0);
                    vsCardId = victim.board?.[d.cardIdx]?.id ?? null;
                }
            }
            // Pořadí ruky oběti PŘED resolvem → slot náhodně vzaté karty (viz stolenIndex výše).
            const victimHandIds = (d.area === 'hand' && victim) ? victim.hand.map(c => c.id) : null;
            const handSlotOf = (id) => {
                const i = victimHandIds ? victimHandIds.indexOf(id) : -1;
                return i === -1 ? null : i;
            };
            let brawlBoardId = null, brawlVisBoardIdx = null;
            if ((isBrawl || isPlainDiscard) && victim) {
                if (d.area === 'weapon') { brawlBoardId = victim.weapon?.id ?? null; brawlVisBoardIdx = 0; }
                else if (d.area === 'board') {
                    brawlVisBoardIdx = 1 + (d.cardIdx ?? 0);
                    brawlBoardId = victim.board?.[d.cardIdx]?.id ?? null;
                }
            }
            gs.resolveCardSelection(d.attackerIdx, d.area, d.cardIdx);
            // Údolí stínů – Henry Block: výběr padl na jeho kartu → nejdřív výstřel, karta se
            // pohne až po něm (animaci pošle flushHenryMove v server/anim.js).
            if (gs._vosSuspended) { broadcastRoom(room); return; }
            // Obyčejný výběr, který pravidla odmítla (Panika mimo dosah…), nechá výběr
            // viset – pak se nic neanimuje. Z ruky se navíc nemuselo mít co vzít.
            const plainDone = isPlainSel && gs.pendingSelection !== sel &&
                (d.area !== 'hand' || (victim?.hand?.length ?? 0) < (victimHandIds?.length ?? 0));
            if (isPlainSteal && plainDone && victimIdx != null) {
                const atkIdx = d.attackerIdx;
                const base = { type: 'ragtime_steal', attackerIdx: atkIdx, targetIdx: victimIdx,
                               area: d.area, boardIdx: vsVisBoardIdx };
                if (d.area === 'hand') {
                    const atkHand = gs.players[atkIdx].hand;
                    const ownerId = atkHand[atkHand.length - 1]?.id ?? null;
                    const stolenIndex = handSlotOf(ownerId);
                    emitAnimPrivate(room, atkIdx, { ...base, stolenIndex, stolenCardId: ownerId },
                                                  { ...base, stolenIndex, stolenCardId: null });
                } else if (vsCardId != null) {
                    emitAnim(room, { ...base, stolenCardId: vsCardId });
                }
                broadcastRoomDelayed(room, 420);
                return;
            }
            if (isPlainDiscard && plainDone && victimIdx != null) {
                if (d.area === 'hand') {
                    const top = gs.deck.discardTop();
                    if (top) emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: victimIdx, cardId: top.id });
                } else if (brawlBoardId != null) {
                    emitAnim(room, { type: 'board_to_discard', fromPlayerIdx: victimIdx, cardId: brawlBoardId, boardIdx: brawlVisBoardIdx });
                }
                broadcastRoomDelayed(room, 420);
                return;
            }
            if (isVultureSplit && victimIdx != null) {
                const atkIdx = d.attackerIdx;
                const base = { type: 'ragtime_steal', attackerIdx: atkIdx, targetIdx: victimIdx,
                               area: d.area, boardIdx: vsVisBoardIdx };
                if (d.area === 'hand') {
                    // Z ruky mrtvého jde náhodná karta – Sam ji zná (poslední v jeho ruce),
                    // ostatní vidí jen rub. stolenIndex = slot, ze kterého karta odešla.
                    const atkHand = gs.players[atkIdx].hand;
                    const ownerId = atkHand[atkHand.length - 1]?.id ?? null;
                    const stolenIndex = handSlotOf(ownerId);
                    emitAnimPrivate(room, atkIdx, { ...base, stolenIndex, stolenCardId: ownerId },
                                                  { ...base, stolenIndex, stolenCardId: null });
                } else {
                    emitAnim(room, { ...base, stolenCardId: vsCardId });
                }
                // Poslední karta rozdělena → dohraj cinematiku vyřazení (odhalení role).
                emitPendingDeathReveal?.(room, gs);
                broadcastRoomDelayed(room, 420);
                return;
            }
            if (isBrawl && victimIdx != null) {
                if (d.area === 'hand') {
                    // Odhozená karta je navrchu odhozu (veřejná) → klient si její slot v ruce
                    // najde podle ID sám (hand_to_discard, getMyPlayedCardPos).
                    const top = gs.deck.discardTop();
                    if (top) emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: victimIdx, cardId: top.id });
                } else if (brawlBoardId != null) {
                    emitAnim(room, { type: 'board_to_discard', fromPlayerIdx: victimIdx, cardId: brawlBoardId, boardIdx: brawlVisBoardIdx });
                }
                broadcastRoomDelayed(room, 420);
                return;
            }
            broadcastRoomDelayed(room);
        });
    });

    on('respond_to_card', (d) => {
        withRoom((room, p, gs) => {
            if (d.cardIndex !== null || d.boardCardId != null) {
                const respPlayer = gs.players[d.playerIdx];
                if (d.boardCardId != null) {
                    // Zelená Vedle!-karta ze stolu (Železný plát/Stetson/Sombrero/Bible).
                    // (Velká vlaková loupež: i zbraň, kterou odhazuje Služební / Spací vůz.)
                    const bi = respPlayer?.board.findIndex(c => c.id === d.boardCardId) ?? -1;
                    const isWeap = bi === -1 && respPlayer?.weapon?.id === d.boardCardId;
                    const visBoardIdx = isWeap ? 0 : 1 + (bi >= 0 ? bi : 0);
                    // (…a modrá karta z ruky, kterou se platí Služební / Spací vůz.)
                    if (bi === -1 && !isWeap && (respPlayer?.hand || []).some(c => c && c.id === d.boardCardId)) {
                        emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: d.playerIdx, cardId: d.boardCardId });
                    } else emitAnim(room, { type: 'board_to_discard', fromPlayerIdx: d.playerIdx, cardId: d.boardCardId, boardIdx: visBoardIdx });
                } else {
                    const card = respPlayer?.hand[d.cardIndex];
                    emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: d.playerIdx, cardId: card?.id });
                    // Údolí stínů – Opětovná palba: výstřel zpět na střelce je nepřátelský.
                    const orig = gs.pendingResponse?.originatorIdx;
                    if (card?.type === 'Opětovná palba' && orig != null && orig !== d.playerIdx) {
                        ctx.recordBehavior?.(room, { actorIdx: d.playerIdx, targetIdx: orig, kind: 'hostile' });
                    }
                }
                // Ozbrojení a nebezpeční – vylepšení Skrč se! (karta zpátky do ruky).
                const _adR = (d.up || (Array.isArray(d.pay) && d.pay.length))
                    ? { up: d.up || 0, pay: Array.isArray(d.pay) ? d.pay : [] } : null;
                const _adBeforeR = adSnapshot(gs);
                gs.handleResponse(d.playerIdx, d.cardIndex, d.boardCardId ?? null, _adR,
                                  Number.isInteger(d.gtrVia) ? d.gtrVia : null);
                adDepleted(gs, _adBeforeR).forEach(x => emitAnim(room, { type: 'board_to_discard',
                    fromPlayerIdx: x.playerIdx, cardId: x.cardId, boardIdx: x.boardIdx }));
                // Fistful – Odražená střela: obrana kartou střelu odrazí, takže tudy
                // nikdy nic nepřijde. Emit je tu jen proto, aby event nezůstal viset
                // (druhá větev níž ho potřebuje).
                if (gs.lastAnimEvent) { emitAnim(room, gs.lastAnimEvent); gs.lastAnimEvent = null; }
                // Úhyb / Bible líznutí NEřešíme tady – handleResponse zařadí UHYB_DRAW do fronty,
                // hráč si pak klikne na balíček (viz handler 'uhyb_draw').
                if (gs.players[d.playerIdx]?.health <= 0) {
                    emitDeathAnim(room, gs, d.playerIdx);
                }
                handleAutoEndTurn(room, gs);
                handleReshuffleAndBroadcast(room, gs);
            } else {
                const targetPlayer = gs.players[d.playerIdx];
                const beerBefore = targetPlayer?.hand?.filter(c => c.type === 'Pivo').map(c => c.id) || [];

                gs.handleResponse(d.playerIdx, d.cardIndex);

                if (gs.players[d.playerIdx]?.health <= 0) {
                    emitDeathAnim(room, gs, d.playerIdx);
                }
                handleAutoEndTurn(room, gs);

                // Rozehraná Vedle! (proti Slabovi to první ze dvou) zůstávají v odhozu –
                // hráči se nevracejí, takže tu není co animovat (viz logic/response.js).
                let hasAnimations = false;

                // Fistful – Odražená střela: hráč se neubránil → zasažená karta letí ze
                // stolu do odhozu (board_to_discard přes lastAnimEvent, jako u dynamitu).
                if (gs.lastAnimEvent) {
                    hasAnimations = true;
                    emitAnim(room, gs.lastAnimEvent);
                    gs.lastAnimEvent = null;
                }

                const beerAfter = targetPlayer?.hand?.filter(c => c.type === 'Pivo').map(c => c.id) || [];
                const usedBeerIds = beerBefore.filter(id => !beerAfter.includes(id));
                if (usedBeerIds.length > 0) {
                    hasAnimations = true;
                    usedBeerIds.forEach(cardId => {
                        emitAnim(room, { type: 'beer_auto_save', fromPlayerIdx: d.playerIdx, cardId });
                    });
                }

                if (hasAnimations) {
                    broadcastRoomDelayed(room, 420);
                } else {
                    broadcastRoom(room);
                }
            }
        });
    });

    // ── Dodge City: aktivace zelené karty ze stolu ──────────────────────────────
    on('activate_green_card', (d) => {
        withRoom((room, p, gs) => {
            gs.gtrBlazePick?.(d && d.exempt);   // Sgt. Blaze (Cirkusácký vagon)
            const playerIdx = d.playerIdx ?? gs.currentPlayerIndex;
            const player = gs.players[playerIdx];
            const bi = player?.board.findIndex(c => c.id === d.cardId) ?? -1;
            if (bi === -1) { broadcastRoom(room); return; }
            const card = player.board[bi];
            const greenVisIdx = 1 + bi;
            // Velká vlaková loupež: vagon „odhoď" napodobuje Krytý vůz / Kankán (Osobní vůz,
            // Zavazadlový jako Panika / Cat Balou, Vagon s uhlím) – stejné animace.
            const isRail = !!card.railcar;
            const eff = isRail ? gtrGreenActivate(card, d.target || null) : card.activate;
            const isSteal = eff === 'steal_any', isDiscard = eff === 'discard_any';
            const target = d.target || null;

            // Krádež/odhoz: veřejné ID cílové karty (výzbroj/stůl) čteme PŘED aktivací.
            let victimPublicId = null, victimVisIdx = null;
            if ((isSteal || isDiscard) && target) {
                const victim = gs.players[target.targetIdx];
                if (target.area === 'weapon') { victimPublicId = victim?.weapon?.id ?? null; victimVisIdx = 0; }
                else if (target.area === 'board') {
                    victimVisIdx = 1 + (target.boardIdx ?? 0);
                    victimPublicId = victim?.board?.[target.boardIdx]?.id ?? null;
                }
            }

            // Zelená karta letí ze stolu do odhozu. Krytý vůz/Kankán ale mají celou sekvenci
            // jako Panika/Cat Balou (nálet na cílovou kartu → teprve pak do odhozu), takže se
            // u nich animace emituje až PO aktivaci – viz větve isSteal/isDiscard níž. Když
            // efekt neproběhne (Apache Kid je imunní vůči ♦), doplní se tam prostý odlet.
            const useSeq = (isSteal || isDiscard) && !!target;
            const emitGreenToDiscard = () => emitAnim(room,
                { type: 'board_to_discard', fromPlayerIdx: playerIdx, cardId: card.id, boardIdx: greenVisIdx });
            // Vagon: odlet až podle výsledku (Spací vůz je trvalý, odmítnuté použití nic).
            if (!useSeq && !isRail) emitGreenToDiscard();
            // Stav před aktivací: podle toho poznáme, jestli se efekt vůbec provedl (Apache Kid
            // je imunní vůči károvému Krytému vozu/Kankánu → karta se odhodí naprázdno, nic se
            // nevezme/neodhodí → nesmí se pak přehrát animace brané/odhozené karty).
            const stealHandBefore = gs.players[playerIdx].hand.length;
            const stealBoardBefore = gs.players[playerIdx].board.length;
            const discardBefore = gs.deck._discardPile.length;
            // Vagon: zda cílová karta zmizela, se pozná u cíle (vagon do odhozu nejde).
            const vCount = (pl) => pl ? pl.hand.length + (pl.board || []).length + (pl.weapon && pl.weapon.id !== -1 ? 1 : 0) : 0;
            const victimCountBefore = (useSeq && target) ? vCount(gs.players[target.targetIdx]) : 0;
            const victimIsRail = !!(useSeq && target && target.area === 'board' &&
                gs.players[target.targetIdx]?.board?.[target.boardIdx]?.railcar);
            // Krádež/odhoz z ruky (Krytý vůz/Kankán): pořadí ruky oběti PŘED aktivací → slot
            // vzaté karty (klient podle něj zvedne SPRÁVNOU kartu z vějíře).
            const victimHandIds = (useSeq && target?.area === 'hand')
                ? (gs.players[target.targetIdx]?.hand || []).map(c => c.id) : null;
            gs.activateGreenCard(playerIdx, d.cardId, target);
            if (isRail) {
                const stillThere = gs.players[playerIdx].board.some(c => c.id === card.id);
                if (stillThere && card.effect !== 'GTR_SLEEPER') { broadcastRoom(room); return; }
                if (!useSeq && !stillThere) emitGreenToDiscard();
            }
            // Cílená zelená karta (bang-efekt / krádež / odhoz) → ledger chování (dedukce rolí).
            // Střelba/odhoz na sebe se do ledgeru nepočítá (není to nepřátelský akt).
            if (target && target.targetIdx != null && target.targetIdx !== playerIdx) {
                ctx.recordBehavior?.(room, { actorIdx: playerIdx, targetIdx: target.targetIdx, kind: 'hostile' });
            }

            // Zelenou kartu (a u Kankánu i zničenou kartu cíle) podrž mimo odhoz, dokud ji
            // tam animace nedoveze – jinak by se u všech objevila v odhozu dřív, než doletí.
            // Po doletu se odhodí ve stejném pořadí, v jakém tam přistály (zelená, pak cílová).
            const runSeq = (holdIds, ms) => {
                const held = [];
                for (const id of holdIds) { const c = gs.deck.takeFromDiscard(id); if (c) held.push(c); }
                setTimeout(() => { held.forEach(c => gs.deck.discard(c)); broadcastRoom(room); }, ms);
            };
            if (isSteal && useSeq && victimIsRail) {
                // Ukradený vagon (vagonem i Krytým vozem): jde na stůl zloděje (toBoard),
                // nikdy do ruky.
                const atkBoard = gs.players[playerIdx].board;
                if (!atkBoard.some(c => c.id === victimPublicId)) { emitGreenToDiscard(); broadcastRoomDelayed(room, 500); return; }
                emitAnim(room, { type: 'panic_sequence', attackerIdx: playerIdx, targetIdx: target.targetIdx,
                                 cardId: card.id, fromBoardIdx: greenVisIdx, area: target.area,
                                 boardIdx: victimVisIdx, stolenCardId: victimPublicId, stolenIndex: null,
                                 toBoard: true, toBoardIdx: atkBoard.length });
                if (isRail) broadcastRoomDelayed(room, 620);
                else runSeq([card.id], 620);   // Krytý vůz jde do odhozu až s doletem
                return;
            }
            if (isSteal) {
                const atkHand = gs.players[playerIdx].hand;
                if (!useSeq || atkHand.length <= stealHandBefore) {   // nic neukradeno (Apache) → jen odlet zelené
                    if (useSeq) emitGreenToDiscard();
                    broadcastRoomDelayed(room, 500);
                    return;
                }
                const ownerStolenId = atkHand[atkHand.length - 1]?.id;
                const vsi = victimHandIds ? victimHandIds.indexOf(ownerStolenId) : -1;
                const anim = { type: 'panic_sequence', attackerIdx: playerIdx, targetIdx: target.targetIdx,
                               cardId: card.id, fromBoardIdx: greenVisIdx, area: target.area,
                               boardIdx: victimVisIdx, stolenIndex: vsi === -1 ? null : vsi };
                emitAnimPrivate(room, playerIdx,
                    { ...anim, stolenCardId: target.area === 'hand' ? ownerStolenId : victimPublicId },
                    { ...anim, stolenCardId: target.area === 'hand' ? null : victimPublicId });
                runSeq([card.id], 600);
                return;
            }
            if (isDiscard) {
                // > discardBefore + 1 = kromě zelené karty se odhodila i cílová (efekt proběhl).
                const selfT = target && target.targetIdx === playerIdx;
                const hit = isRail
                    ? (victimCountBefore - vCount(gs.players[target.targetIdx])) >= (selfT ? 2 : 1)
                    : gs.deck._discardPile.length > discardBefore + 1;
                if (!useSeq || !hit) {
                    if (useSeq) emitGreenToDiscard();
                    broadcastRoomDelayed(room, 500);
                    return;
                }
                // Zničená karta leží navrchu odhozu = je veřejná (i ta z ruky), takže se za
                // letu smí odhalit rub→líc přesně jako u Cat Balou.
                const top = victimIsRail ? null : gs.deck.discardTop();
                const stolenCardId = target.area === 'hand' ? (top?.id ?? null) : victimPublicId;
                const vsi = victimHandIds && top ? victimHandIds.indexOf(top.id) : -1;
                emitAnim(room, { type: 'catbalou_sequence', attackerIdx: playerIdx, targetIdx: target.targetIdx,
                                 cardId: card.id, fromBoardIdx: greenVisIdx, area: target.area,
                                 boardIdx: victimVisIdx, stolenCardId,
                                 stolenIndex: vsi === -1 ? null : vsi });
                runSeq([card.id, top?.id].filter(id => id != null), 670);
                return;
            }
            // Bang-efekt / Houfnice / Čutora / Pony express: zbytek řeší nový stav (RESPOND/DRAW/PLAY).
            handleReshuffleAndBroadcast(room, gs);
        });
    });

    // ── Dodge City: „odhoď další kartu" (cíl → cena → efekt) ────────────────────
    // 1) Hráč zvolil hlavní kartu + cíl → přejdeme na výběr ceny (DISCARD_ANOTHER).
    on('discard_extra_choose', (d) => {
        withRoom((room, p, gs) => {
            gs.gtrBlazePick?.(d && d.exempt);   // Velká vlaková loupež – Sgt. Blaze (Rvačka)
            // Ledger chování: Springfield/Ragtime na cíl = hostilní, Tequila na jiného = podpora.
            const eff = gs.players[gs.currentPlayerIndex]?.hand[d.cardIdx]?.discardExtra;
            if (d.targetIdx != null && d.targetIdx !== gs.currentPlayerIndex) {
                if (eff === 'bang_any' || eff === 'steal_any') {
                    ctx.recordBehavior?.(room, { actorIdx: gs.currentPlayerIndex, targetIdx: d.targetIdx, kind: 'hostile' });
                } else if (eff === 'heal_any') {
                    ctx.recordBehavior?.(room, { actorIdx: gs.currentPlayerIndex, targetIdx: d.targetIdx, kind: 'support' });
                }
            }
            gs.startDiscardExtra(d.cardIdx, { targetIdx: d.targetIdx, area: d.area, boardIdx: d.boardIdx });
            broadcastRoom(room);
        });
    });

    // 2) Hráč vybral „další kartu" (cenu) → obě karty do odhozu (další, pak hlavní) + efekt.
    on('discard_another_card', (d) => {
        withRoom((room, p, gs) => {
            const pending = gs.pendingDiscardAnother;
            if (!pending) { broadcastRoom(room); return; }
            const attackerIdx = pending.playerIdx;
            const player = gs.players[attackerIdx];
            const mainCard = player?.hand.find(c => c.id === pending.mainCardId);
            const extraCard = player?.hand[d.extraCardIdx];
            const extraId = (extraCard && extraCard.id !== mainCard?.id) ? extraCard.id : null;
            // Do odhozu jde nejdřív odhozená („další") karta, pak hlavní karta.
            if (extraId) emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: attackerIdx, cardId: extraId });
            if (mainCard) emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: attackerIdx, cardId: mainCard.id });

            // Ragtime: navíc animace ukradené karty (cíl → ruka útočníka). Veřejné ID karty
            // z výzbroje/stolu čteme PŘED resolvem; z ruky je skryté (jen útočník ho uvidí).
            if (pending.effect === 'steal_any' && pending.target) {
                const { targetIdx, area, boardIdx } = pending.target;
                const victim = gs.players[targetIdx];
                let publicStolenId = null, visBoardIdx = null;
                if (area === 'weapon') { publicStolenId = victim?.weapon?.id ?? null; visBoardIdx = 0; }
                else if (area === 'board') {
                    visBoardIdx = 1 + (boardIdx ?? 0);
                    publicStolenId = victim?.board?.[boardIdx]?.id ?? null;
                }
                // Pořadí ruky oběti PŘED resolvem → slot náhodně vzaté karty (stolenIndex).
                const victimHandIds = (area === 'hand' && victim) ? victim.hand.map(c => c.id) : null;
                gs.discardAnotherCard(attackerIdx, d.extraCardIdx);
                // Údolí stínů – cíl se rozmýšlí, jestli se vyhne (Útěk / Mick Defender):
                // nic se zatím neukradlo, animaci krádeže pošle až vos_evade.
                if (gs.phase === 'EVADE_OFFER') { broadcastRoomDelayed(room, 500); return; }
                // Údolí stínů – Henry Block: krádež čeká na jeho výstřel (flushHenryMove).
                if (gs._vosSuspended) { broadcastRoomDelayed(room, 500); return; }
                // Ukradená karta je teď poslední v ruce útočníka (z ruky ji zná jen on).
                const atkHand = gs.players[attackerIdx].hand;
                const ownerStolenId = atkHand[atkHand.length - 1]?.id;
                const vsi = victimHandIds ? victimHandIds.indexOf(ownerStolenId) : -1;
                const anim = { type: 'ragtime_steal', attackerIdx, targetIdx, area, boardIdx: visBoardIdx,
                               stolenIndex: vsi === -1 ? null : vsi };
                emitAnimPrivate(room, attackerIdx,
                    { ...anim, stolenCardId: area === 'hand' ? ownerStolenId : publicStolenId },
                    { ...anim, stolenCardId: area === 'hand' ? null : publicStolenId });
                broadcastRoomDelayed(room, 500);
                return;
            }

            gs.discardAnotherCard(attackerIdx, d.extraCardIdx);
            handleReshuffleAndBroadcast(room, gs);
        });
    });

    // ── A Fistful of Cards – Odstřelovač: 2 karty Bang! naráz ───────────────────
    // Krok 1: hráč zvolil první kartu Bang! a cíl → přejde se na výběr té druhé (ceny)
    // úplně stejnou cestou jako u „odhoď další kartu" (fáze DISCARD_ANOTHER), takže
    // druhý krok obslouží už existující handler `discard_another_card`.
    on('sniper_choose', (d) => {
        withRoom((room, p, gs) => {
            gs.startSniper(d.cardIdx, d.targetIdx);
            if (gs.phase === 'DISCARD_ANOTHER' && d.targetIdx !== gs.currentPlayerIndex) {
                ctx.recordBehavior?.(room, { actorIdx: gs.currentPlayerIndex, targetIdx: d.targetIdx, kind: 'hostile' });
            }
            broadcastRoom(room);
        });
    });

    // ── Údolí stínů – Roztříštěná kulka: BANG! na dva cíle ──────────────────────
    // První cíl se brání hned, druhý výstřel čeká ve frontě výstřelů a odpálí se, až
    // první doběhne (logic/valley.js). Obě střely jsou nepřátelské (ledger).
    on('play_fanning', (d) => {
        withRoom((room, p, gs) => {
            const attackerIdx = gs.currentPlayerIndex;
            const attacker = gs.players[attackerIdx];
            const card = attacker?.hand[d?.cardIdx];
            const ok = gs.playFanning(attackerIdx, d?.cardIdx, d?.firstIdx, d?.secondIdx ?? null);
            if (ok && cardLeftHand(attacker, card)) {
                emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: attackerIdx, cardId: card?.id });
                [d.firstIdx, d.secondIdx].forEach(t => {
                    if (t != null && t !== attackerIdx) ctx.recordBehavior?.(room, { actorIdx: attackerIdx, targetIdx: t, kind: 'hostile' });
                });
            }
            broadcastRoomDelayed(room);
        });
    });

    // ── A Fistful of Cards – Odražená střela: Bang! na vyloženou kartu ──────────
    // Karta Bang! letí z ruky na cílovou kartu a odtud do odhozu; jestli cílová karta
    // přežije, se rozhodne až ve fázi RESPOND (obrana kartou Vedle!).
    on('play_ricochet', (d) => {
        withRoom((room, p, gs) => {
            const attacker = gs.players[d.attackerIdx];
            const card = attacker?.hand[d.cardIdx];
            const before = gs.phase;
            const target = gs.players[d.targetIdx];
            const visBoardIdx = d.area === 'weapon' ? 0 : 1 + (target?.board || []).findIndex(c => c && c.id === d.cardId);
            gs.playRicochet(d.attackerIdx, d.targetIdx, d.area, d.cardId, d.cardIdx);
            // Neplatný pokus (tichý no-op v pravidlech) – nic se nezahrálo, neanimuj.
            if (gs.phase === before && attacker?.hand.some(c => c && c.id === card?.id)) {
                broadcastRoom(room);
                return;
            }
            emitAnim(room, { type: 'ricochet_shot', attackerIdx: d.attackerIdx, targetIdx: d.targetIdx,
                             cardId: card?.id, targetCardId: d.cardId, boardIdx: visBoardIdx });
            ctx.recordBehavior?.(room, { actorIdx: d.attackerIdx, targetIdx: d.targetIdx, kind: 'hostile' });
            broadcastRoomDelayed(room);
        });
    });

    // Zrušení „odhoď další kartu" – hráč si to rozmyslel (klik na hlavní kartu / Zrušit).
    on('cancel_discard_another', () => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingDiscardAnother?.playerIdx;
            if (idx == null) { broadcastRoom(room); return; }
            gs.cancelDiscardAnother(idx);
            broadcastRoom(room);
        });
    });

    on('end_turn', () => {
        withRoom((room, p, gs) => {
            gs.tryEndTurn();
            broadcastRoom(room);
        });
    });

    on('discard_card', (i) => {
        withRoom((room, p, gs) => {
            const discardingIdx = gs.currentPlayerIndex;
            const player = gs.players[discardingIdx];
            const card = player?.hand[i];
            // Divoký západ – Gary Looter: karta neletí do odhozu, ale do jeho ruky.
            // Kdo ji zahodil, si ji vybral sám, takže se pod Sacagaway NEHRAJE gesto
            // se zamícháním ruky (FAQ Q17 je o NÁHODNÉ krádeži) – nese to `chosen`.
            // Líc vidí Gary i odhazující, ostatním letí rub.
            const looter = card ? gs._garyLooterFor(discardingIdx) : null;
            const looterIdx = looter ? gs.players.indexOf(looter) : -1;
            if (looterIdx !== -1) {
                const base = { type: 'ragtime_steal', attackerIdx: looterIdx, targetIdx: discardingIdx,
                               area: 'hand', boardIdx: null, stolenIndex: i, chosen: true };
                emitAnimPrivate(room, [looterIdx, discardingIdx],
                                { ...base, stolenCardId: card.id }, { ...base, stolenCardId: null });
            } else {
                // Fistful – Opuštěný důl: odhoz nad limit karet je FÁZE 3, takže pod dolem
                // letí lícem dolů na DOBÍRACÍ balíček. `toDeck` je jediné, podle čeho to
                // klient (cíl letu i doběh s překlopením) a držení botů poznají.
                emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: discardingIdx,
                                 cardId: card?.id, toDeck: !!gs._mineTurn });
            }
            gs.discardCard(i);
            if (gs.phase !== 'DISCARD') {
                broadcastRoomDelayed(room, 420);
            } else {
                broadcastRoom(room);
            }
        });
    });

    const handleKitCarlson = (index) => {
        withRoom((room, p, gs) => {
            const kitIdx = gs.currentPlayerIndex;
            const revealed = (gs.kitCarlsonState?.revealed || []).slice();
            const lawBefore = gs.players[kitIdx]?._lawCardId ?? null;
            gs.kitCarlsonPick(index);
            // Fistful – Právo západu: vynucená je druhá karta, kterou si Kit nechá,
            // a to v pořadí BALÍČKU (FAQ Q12) – nemusí to tedy být ta, na kterou právě
            // klikl. Slot se proto hledá v odkryté řadě podle ID, ne podle `index`.
            // Ukáže se celému stolu (z řady doprostřed a pak do ruky); klient si podle
            // toho odpustí vlastní let do ruky, viz startLawReveal a _kitLawPick.
            const lawId = gs.players[kitIdx]?._lawCardId ?? null;
            const lawSlot = (lawId != null && lawId !== lawBefore)
                ? revealed.findIndex(c => c && c.id === lawId) : -1;
            if (lawSlot !== -1) {
                emitAnim(room, { type: 'law_reveal', playerIdx: kitIdx,
                                 card: revealed[lawSlot], from: 'kit', slot: lawSlot });
                room._revealBlockUntil = Math.max(room._revealBlockUntil || 0, Date.now() + lawRevealMs());
            }
            broadcastRoom(room);
        });
    };
    on('kit_carlson_pick', handleKitCarlson);
    on('kit_carlson_select', (data) => handleKitCarlson(data?.index ?? data));

    const handleLuckyDuke = (index) => {
        withRoom((room, p, gs) => {
            // Obě odkryté karty odletí do odhozu VYBRANOU napřed (logika ji tam vloží
            // první). Posíláme to jako vlastní animaci, aby si ji fronta na klientu
            // zařadila PŘED výsledek checku (vězení/dynamit) – jinak by výsledná karta
            // dosedla na hromádku dřív než ty dvě, přes které se pak přehrály.
            const ld = gs.luckyDukeState;
            const chosenId = ld?.cards?.[index]?.id ?? null;
            // Nevybraných je s Podkovou (Zlatá horečka) víc než jedna – posílá se proto
            // seznam, ne `1 - index`. Klient si je stejně bere z vlastního panelu.
            const otherIds = (ld?.cards || []).filter((_, i) => i !== index).map(c => c.id);
            gs.luckyDukePick(index);
            if (chosenId !== null) {
                // Stepní běžec (bug 99): otevřelo-li se okno „zopakovat sejmutí?", vybraná
                // karta zůstane uprostřed, dokud majitel nerozhodne (sjede s check_park_release).
                const park = gs.phase === 'AD_REDRAW_OFFER';
                emitAnim(room, { type: 'lucky_duke_result', chosenId, otherIds, park });
                // Vybraná karta se ještě „sejme" uprostřed obrazovky – stejná cinematika
                // (a stejně dlouhá) jako u běžného checku. Boti po tu dobu nehrají, jinak
                // by hráli přes ni: klient do jejího konce drží stav ve frontě.
                room._revealBlockUntil = Math.max(room._revealBlockUntil || 0,
                    Date.now() + (typeof ctx.checkRevealMs === 'number' ? ctx.checkRevealMs : 3850));
            }
            if (gs.lastAnimEvent) {
                emitAnim(room, gs.lastAnimEvent);
                gs.lastAnimEvent = null;
            }
            handleAutoEndTurn(room, gs);
            if (gs._deathAnimPlayerIdx !== undefined && gs._deathAnimPlayerIdx !== null) {
                emitDeathAnim(room, gs, gs._deathAnimPlayerIdx);
                gs._deathAnimPlayerIdx = null;
            }
            handleReshuffleAndBroadcast(room, gs, 0);
        });
    };
    on('lucky_duke_pick', handleLuckyDuke);
    on('lucky_duke_choose', (data) => handleLuckyDuke(data?.cardIndex ?? data));

    const handleBarrelDraw = () => {
        withRoom((room, p, gs) => {
            gs.triggerBarrelDraw();
            handleReshuffleAndBroadcast(room, gs, 0);
        });
    };
    on('trigger_barrel_draw', handleBarrelDraw);
    on('draw_from_barrel', handleBarrelDraw);

    on('sid_ketchum_discard_both', (d) => {
        withRoom((room, p, gs) => {
            const player = gs.players[d.playerIdx];
            if (!player || player.health <= 0) return;

            // Záchrana při posledním životě (RESPOND, DYNAMITE_DAMAGE nebo Pravé poledne)
            if (player.health === 1 &&
                (gs.phase === "RESPOND" || gs.phase === "DYNAMITE_DAMAGE" || gs.phase === "NOON_DAMAGE")) {
                const indices = [d.cardIdx1, d.cardIdx2].sort((a, b) => b - a);
                indices.forEach(idx => {
                    const card = player.hand[idx];
                    if (card) emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: d.playerIdx, cardId: card.id });
                });
                const ok = gs.sidLastLifeSave(d.playerIdx, d.cardIdx1, d.cardIdx2);
                if (ok) {
                    handleAutoEndTurn(room, gs);
                    handleReshuffleAndBroadcast(room, gs, 420);
                }
                return;
            }

            // Standardní Sid léčení (+1 HP)
            const indices = [d.cardIdx1, d.cardIdx2].sort((a, b) => b - a);
            indices.forEach(idx => {
                const card = player.hand[idx];
                if (card) {
                    emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: d.playerIdx, cardId: card.id });
                    gs.deck.discard(player.hand.splice(idx, 1)[0]);
                }
            });
            if (player.health < player.maxHealth) {
                player.health++;
                player.stats.sidSaves = (player.stats.sidSaves || 0) + 1;
            }
            gs.sidKetchumPending = null;
            handleReshuffleAndBroadcast(room, gs, 420);
        });
    });

    on('take_dynamite_hit', () => {
        withRoom((room, p, gs) => {
            // Používáme playerIdx ze stavu – bezpečné v debug i normálním módu
            const dynPlayerIdx = gs.pendingDynamiteDamage?.playerIdx;
            if (dynPlayerIdx === undefined || dynPlayerIdx === null) return;
            gs.takeDynamiteHit(dynPlayerIdx);
            if (gs.lastAnimEvent) {
                emitAnim(room, gs.lastAnimEvent);
                gs.lastAnimEvent = null;
            }
            if (gs._deathAnimPlayerIdx !== undefined && gs._deathAnimPlayerIdx !== null) {
                emitDeathAnim(room, gs, gs._deathAnimPlayerIdx);
                gs._deathAnimPlayerIdx = null;
            }
            handleAutoEndTurn(room, gs);
            broadcastRoom(room);
        });
    });

    // High Noon – Pravé poledne: hráč klikl na životy (ztráta 1 života na začátku tahu).
    on('take_noon_hit', () => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingNoonDamage?.playerIdx;
            if (idx === undefined || idx === null) return;
            gs.takeNoonHit(idx);
            if (gs._deathAnimPlayerIdx !== undefined && gs._deathAnimPlayerIdx !== null) {
                emitDeathAnim(room, gs, gs._deathAnimPlayerIdx);
                gs._deathAnimPlayerIdx = null;
            }
            handleAutoEndTurn(room, gs);
            broadcastRoom(room);
        });
    });

    // A Fistful of Cards – Peyote: hráč tipnul barvu vrchní karty balíčku. Odkrytí vidí
    // celý stůl (zkrácené sejmutí uprostřed obrazovky), pak karta letí do ruky nebo do
    // odhozu. Stav jde ven hned – zdržení si vezme fronta animací na klientu; server
    // o stejnou dobu drží jen boty.
    on('peyote_guess', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingPeyote?.playerIdx;
            if (idx === undefined || idx === null) return;
            const res = gs.peyoteGuess(idx, !!(d && d.red));
            if (!res) { broadcastRoom(room); return; }
            emitAnim(room, { type: 'peyote_reveal', playerIdx: idx, card: res.card, red: res.red, hit: res.hit });
            room._revealBlockUntil = Math.max(room._revealBlockUntil || 0, Date.now() + peyoteRevealMs());
            broadcastRoom(room);
        });
    });

    // A Fistful of Cards – Ranč: hráč po lízání odhodil N karet. Odhoz proběhne naráz,
    // ale karty odlétají do odhozu PO JEDNÉ (zleva doprava, jak leží ve vějíři) a celá
    // dávka jde jako JEDNA animace `ranch_discard` – fronta na klientu (core/animQueue.js)
    // ji tak nemůže zahodit kvůli zaostávání (N samostatných odhozů jí od páté karty
    // přeleze maxLagMs a zbytek se sesypal naráz) a stav (fáze lízání) dorazí až za
    // poslední dosedlou kartou. Náhradní karty si pak hráč líže sám klikáním na balíček
    // (nová fáze DRAW, viz ranchExchange v logic/fistful.js).
    on('ranch_exchange', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingRanch?.playerIdx;
            if (idx === undefined || idx === null) return;
            const res = gs.ranchExchange(idx, (d && d.cardIds) || []);
            if (!res) { broadcastRoom(room); return; }
            if (res.discarded.length) {
                emitAnim(room, { type: 'ranch_discard', playerIdx: idx, cardIds: res.discarded.map(c => c.id) });
                // Boti o tu dobu nehrají – jinak by hráli „přes" odhazování.
                room._revealBlockUntil = Math.max(room._revealBlockUntil || 0,
                                                  Date.now() + ranchDiscardMs(res.discarded.length));
            }
            broadcastRoom(room);
        });
    });

    // A Fistful of Cards – Pokrevní bratři: hráč se na začátku tahu rozhodl, jestli
    // někomu daruje 1 život (`targetIdx: null` = „Ne, děkuji"). Přesun životů je vidět
    // rovnou ze stavu, animace k tomu žádná není.
    on('blood_brothers', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingBlood?.playerIdx;
            if (idx === undefined || idx === null) return;
            const target = (d && d.targetIdx !== undefined) ? d.targetIdx : null;
            gs.resolveBloodBrothers(idx, target);
            broadcastRoom(room);
        });
    });

    // A Fistful of Cards – Ruská ruleta: hráč odhodil kartu Vedle! (z ruky, nebo zelenou
    // ze stolu). Odhod je povinný a kolečko běží dokola, dokud někdo nemůže – ten pak
    // schytá 2 zásahy existující klikací cestou dynamitu (fáze DYNAMITE_DAMAGE).
    on('roulette_discard', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingRoulette?.playerIdx;
            if (idx === undefined || idx === null) return;
            const res = gs.rouletteDiscard(idx, { cardId: d && d.cardId, fromBoard: !!(d && d.fromBoard),
                                                   gtrVia: d && Number.isInteger(d.gtrVia) ? d.gtrVia : null });
            if (!res) { broadcastRoom(room); return; }
            if (res.fromBoard) {
                emitAnim(room, { type: 'board_to_discard', fromPlayerIdx: idx, cardId: res.card.id, boardIdx: res.boardIdx });
            } else {
                emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: idx, cardId: res.card.id });
            }
            broadcastRoom(room);
        });
    });

    // Divoký západ – Miláček Valentýn: hráč na tahu odhazuje ruku po jedné kartě
    // (klikáním, ne automatikou). Fáze skončí sama s poslední kartou a přejde do
    // lízání náhrad – klient i bot jedou stejnou cestou jako u Ruské rulety.
    // Údolí stínů – výběr karet z ruky: Brokovnice (zasažený odhodí kartu dle své volby)
    // a kolečko voleb F4 (Divoká banda odhazuje, Tornádo a Poker si karty jen označí –
    // přesunou se, až volil poslední; animaci pak pošle hák flushVosAnim v server/anim.js).
    // Aktér se čte ze stavu; `playerIdx` v payloadu hlídá guard proti opožděnému kliku.
    on('vos_pick', (d) => {
        withRoom((room, p, gs) => {
            // Kolečko voleb vybírají všichni naráz – za koho se vybírá, nese payload
            // (guard ověřil, že to místo patří odesílateli a že se na něj ještě čeká).
            const idx = gs.pendingVosRound ? (d && d.playerIdx != null ? d.playerIdx : p?.playerIdx)
                                           : gs.pendingShotgun?.playerIdx;
            if (idx === undefined || idx === null) return;
            if (!gs.pendingVosRound && d && d.playerIdx != null && d.playerIdx !== idx) return;
            const res = gs.vosPick(idx, d && d.cardIds);
            if (!res) { broadcastRoom(room); return; }
            if (res.card) emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: idx, cardId: res.card.id });
            // Divoká banda odhazuje po řadě – jedna volba může pustit odhoz víc hráčů.
            (res.discarded || []).forEach(x => {
                emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: x.playerIdx, cardId: x.card.id });
            });
            handleReshuffleAndBroadcast(room, gs);
        });
    });

    // Údolí stínů – Poker: hráč si z vyložených karet bere až 2 (`cardIds`, i prázdné),
    // zbytek jde do odhozu. Animaci (poker_take) pošle hák flushVosAnim.
    on('vos_poker_take', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingVosRound?.playerIdx;
            if (idx === undefined || idx === null) return;
            if (d && d.playerIdx != null && d.playerIdx !== idx) return;
            const res = gs.vosPokerTake(idx, (d && d.cardIds) || []);
            if (!res) { broadcastRoom(room); return; }
            handleReshuffleAndBroadcast(room, gs);
        });
    });

    // Údolí stínů – Limonádový Jim: za cizí Pivo odhodí kartu za +1 život (`cardId`),
    // nebo nabídku odmítne (`cardId: null`). Aktér se čte ze stavu; `playerIdx`
    // v payloadu hlídá guard proti opožděnému kliku (víc Jimů přes Veru Custer).
    on('vos_lemonade', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingLemonade?.playerIdx;
            if (idx === undefined || idx === null) return;
            if (d && d.playerIdx != null && d.playerIdx !== idx) return;
            const res = gs.lemonadeChoice(idx, d ? (d.cardId ?? null) : null);
            if (!res) { broadcastRoom(room); return; }
            if (res.card) emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: idx, cardId: res.card.id });
            handleReshuffleAndBroadcast(room, gs);
        });
    });

    // Údolí stínů – okno úniku (Útěk / Mick Defender): cíl karty na jediného hráče se
    // efektu vyhne (`cardId` = Útěk nebo Mickova karta Vedle!), nebo ho nechá proběhnout
    // (`cardId: null`). Aktér se čte ze stavu; `playerIdx` hlídá guard proti opožděnému
    // kliku. Vyložená karta (Vězení, Chřestýš, Odměna) při úniku odletí ze stolu do
    // odhozu. Ragtime / Krytý vůz / Kankán mají oblast zvolenou předem, takže se po
    // odmítnutí rovnou vyřeší – a animace krádeže / odhozu se pošle tady.
    on('vos_evade', (d) => {
        withRoom((room, p, gs) => {
            const pe = gs.pendingEvade;
            const idx = pe?.targetIdx;
            if (idx === undefined || idx === null) return;
            if (d && d.playerIdx != null && d.playerIdx !== idx) return;
            const cardId = d ? (d.cardId ?? null) : null;
            const victim = gs.players[idx];
            const pick = (cardId == null && pe.resume?.kind === 'SELECTION') ? pe.resume.pick : null;
            const pre = pick ? {
                area: pick.area,
                steal: pe.resume.sel.sourceCardType === 'Panika!',
                atkIdx: pe.resume.sel.attackerIdx,
                handIds: victim.hand.map(c => c.id),
                id: pick.area === 'weapon' ? (victim.weapon?.id ?? null)
                  : pick.area === 'board' ? (victim.board?.[pick.boardIdx]?.id ?? null) : null,
                vis: pick.area === 'weapon' ? 0 : pick.area === 'board' ? 1 + (pick.boardIdx ?? 0) : null,
                discardLen: gs.deck._discardPile.length,
            } : null;
            const res = gs.vosEvade(idx, cardId);
            if (!res) { broadcastRoom(room); return; }
            if (res.card) emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: idx, cardId: res.card.id });
            if (res.placed) {
                emitAnim(room, { type: 'board_to_discard', fromPlayerIdx: idx, cardId: res.placed.card.id,
                                 boardIdx: 1 + res.placed.boardIdx });
            }
            if (pre && pre.steal) {
                const atkHand = gs.players[pre.atkIdx]?.hand || [];
                const base = { type: 'ragtime_steal', attackerIdx: pre.atkIdx, targetIdx: idx,
                               area: pre.area, boardIdx: pre.vis };
                if (pre.area === 'hand' && victim.hand.length < pre.handIds.length) {
                    const ownerId = atkHand[atkHand.length - 1]?.id ?? null;
                    const si = pre.handIds.indexOf(ownerId);
                    emitAnimPrivate(room, pre.atkIdx, { ...base, stolenIndex: si === -1 ? null : si, stolenCardId: ownerId },
                                                      { ...base, stolenIndex: si === -1 ? null : si, stolenCardId: null });
                } else if (pre.id != null && atkHand.some(c => c && c.id === pre.id)) {
                    emitAnim(room, { ...base, stolenCardId: pre.id });
                }
            } else if (pre && gs.deck._discardPile.length > pre.discardLen) {
                if (pre.area === 'hand') {
                    const top = gs.deck.discardTop();
                    if (top) emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: idx, cardId: top.id });
                } else if (pre.id != null) {
                    emitAnim(room, { type: 'board_to_discard', fromPlayerIdx: idx, cardId: pre.id, boardIdx: pre.vis });
                }
            }
            handleReshuffleAndBroadcast(room, gs);
        });
    });

    // Údolí stínů – okno záchrany (Obětavý skok): zachránce zabrání oběti ztratit život
    // (`use: true`), nebo ne. Aktér se čte ze stavu; `playerIdx` hlídá guard proti
    // opožděnému kliku. Zahraná karta letí do odhozu – od té chvíle je veřejné, kdo
    // zachraňoval (do té doby to věděl jen on, redactState). Zásah se pak dohraje cestou,
    // ze které přišel (obrana, klikaný zásah, Pravé poledne).
    on('vos_save', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingSave?.saverIdx;
            if (idx === undefined || idx === null) return;
            if (d && d.playerIdx != null && d.playerIdx !== idx) return;
            const victimIdx = gs.pendingSave.victimIdx;
            const res = gs.vosSave(idx, !!(d && d.use));
            if (!res) { broadcastRoom(room); return; }
            if (res.card) {
                emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: idx, cardId: res.card.id });
                // Ledger chování: záchrana je pomoc (bot z ní odvozuje spojence).
                ctx.recordBehavior?.(room, { actorIdx: idx, targetIdx: victimIdx, kind: 'support' });
            }
            // Nezachránil-li nikdo, zásah se dohrál právě TADY (a ne v respond_to_card /
            // take_dynamite_hit / take_noon_hit, odkud přišel) – takže tady musí proběhnout
            // i to, co ty handlery dělají po zásahu: animace vyřazení a konec tahu hráče,
            // který na svém tahu umřel (jinak by mrtvý zůstal na tahu ve fázi PLAY).
            if (gs.lastAnimEvent) { emitAnim(room, gs.lastAnimEvent); gs.lastAnimEvent = null; }
            if (gs._deathAnimPlayerIdx !== undefined && gs._deathAnimPlayerIdx !== null) {
                emitDeathAnim(room, gs, gs._deathAnimPlayerIdx);
                gs._deathAnimPlayerIdx = null;
            }
            handleAutoEndTurn(room, gs);
            handleReshuffleAndBroadcast(room, gs);
        });
    });

    // …a odměna za záchranu: `from: 'hand'` = 2 náhodné karty z ruky zachráněného
    // (animaci krádeže pošle hák flushSaveTake v server/anim.js – karty se u Henryho
    // Blocka berou až po jeho výstřelu), `from: 'deck'` = 2 karty z balíčku klikáním.
    on('vos_save_reward', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingSaveReward?.saverIdx;
            if (idx === undefined || idx === null) return;
            if (d && d.playerIdx != null && d.playerIdx !== idx) return;
            const res = gs.vosSaveReward(idx, d && d.from);
            if (!res) { broadcastRoom(room); return; }
            handleReshuffleAndBroadcast(room, gs);
        });
    });

    on('valentine_discard', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingValentine?.playerIdx;
            if (idx === undefined || idx === null) return;
            const res = gs.valentineDiscard(idx, d && d.cardId);
            if (!res) { broadcastRoom(room); return; }
            emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: idx, cardId: res.card.id });
            broadcastRoom(room);
        });
    });

    // Divoký západ – Youl Grinner: hráč, který má víc karet než on, mu jednu dává
    // (před jeho fází lízání). Kartu si vybírá sám, takže se pod Sacagaway nehraje
    // gesto se zamícháním ruky (`chosen`) – líc vidí dárce i Youl, ostatním letí rub.
    on('grinner_give', (d) => {
        withRoom((room, p, gs) => {
            const pg = gs.pendingGrinner;
            const idx = pg?.queue?.[0];
            const toIdx = pg?.grinnerIdx;
            if (idx === undefined || idx === null) return;
            const handIdxBefore = (gs.players[idx]?.hand || []).findIndex(c => c && c.id === (d && d.cardId));
            const res = gs.grinnerGive(idx, d && d.cardId);
            if (!res) { broadcastRoom(room); return; }
            const base = { type: 'ragtime_steal', attackerIdx: toIdx, targetIdx: idx,
                           area: 'hand', boardIdx: null, stolenIndex: handIdxBefore, chosen: true };
            emitAnimPrivate(room, [toIdx, idx],
                            { ...base, stolenCardId: res.card.id }, { ...base, stolenCardId: null });
            broadcastRoom(room);
        });
    });

    // High Noon (přibalené) – Želízka: hráč po lízání zvolil barvu pro tenhle tah.
    on('handcuffs_suit', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingHandcuffs?.playerIdx;
            if (idx === undefined || idx === null) return;
            gs.chooseHandcuffsSuit(idx, d && d.suit);
            broadcastRoom(room);
        });
    });

    // High Noon (přibalené) – Nová identita: hráč se na začátku tahu rozhodl, jestli si
    // vezme druhou (odloženou) postavu. Výsledek jde všem jako animace (výměna karet
    // postavy, u odmítnutí návrat rubem dolů) a boti o tu dobu nehrají.
    on('new_identity_choose', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingNewIdentity?.playerIdx;
            if (idx === undefined || idx === null) return;
            const take = !!(d && d.take);
            const from = gs.players[idx]?.character;
            const to = gs.pendingNewIdentity?.character;
            if (!gs.resolveNewIdentity(idx, take)) return;
            emitAnim(room, { type: 'new_identity_result', playerIdx: idx, take, from, to });
            // Stav jde ven hned – zdržení si vezme fronta animací na klientu
            // (core/animQueue.js); server o stejnou dobu drží jen boty.
            room._niBlockUntil = Math.max(room._niBlockUntil || 0, Date.now() + niResultMs(take));
            broadcastRoom(room);
        });
    });

    // Divoký západ – Greygory Deck: na začátku tahu si nechá dvojici postav, nebo si
    // lízne novou. Schopnost je veřejná, takže se nic neredaguje – stav dorazí sám.
    on('greygory_choice', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingGreygory?.playerIdx;
            if (idx === undefined || idx === null) return;
            if (!gs.resolveGreygory(idx, !!(d && d.swap))) return;
            broadcastRoom(room);
        });
    });

    // Pivo zruší ztrátu života od Pravého poledne (obdoba beer_dynamite_save).
    on('beer_noon_save', (d) => {
        withRoom((room, p, gs) => {
            const player = gs.players[d.playerIdx];
            const card = player?.hand[d.cardIdx];
            if (card) emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: d.playerIdx, cardId: card.id });
            const ok = gs.beerLastLifeSave(d.playerIdx, d.cardIdx);
            if (ok) {
                broadcastRoomDelayed(room, 380);
            } else {
                broadcastRoom(room); // fallback
            }
        });
    });

    on('respond_with_beer', (d) => {
        withRoom((room, p, gs) => {
            const player = gs.players[d.playerIdx];
            const card = player?.hand[d.cardIdx];
            if (card) emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: d.playerIdx, cardId: card.id });
            const ok = gs.beerLastLifeSave(d.playerIdx, d.cardIdx);
            if (ok) {
                handleAutoEndTurn(room, gs);
                broadcastRoomDelayed(room, 380);
            } else {
                broadcastRoom(room); // fallback – zajistí obnovení stavu i při selhání
            }
        });
    });

    on('beer_dynamite_save', (d) => {
        withRoom((room, p, gs) => {
            const player = gs.players[d.playerIdx];
            const card = player?.hand[d.cardIdx];
            if (card) emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: d.playerIdx, cardId: card.id });
            const ok = gs.beerLastLifeSave(d.playerIdx, d.cardIdx);
            if (ok) {
                broadcastRoomDelayed(room, 380);
            } else {
                broadcastRoom(room); // fallback
            }
        });
    });

    on('sid_ketchum_cancel', (d) => {
        withRoom((room, p, gs) => {
            if (!gs.sidKetchumPending || gs.sidKetchumPending.playerIdx !== d.playerIdx) return;
            const lastDiscard = gs.deck.discardTop();
            if (lastDiscard) {
                gs.deck.takeFromDiscard(lastDiscard.id);
                gs.players[d.playerIdx].hand.push(lastDiscard);
                emitAnim(room, { type: 'discard_to_hand', toPlayerIdx: d.playerIdx, cardId: lastDiscard.id });
            }
            gs.sidKetchumPending = null;
            broadcastRoomDelayed(room, 420);
        });
    });

    on('sid_save_discard', (d) => {
        withRoom((room, p, gs) => { gs.sidSaveDiscard(d.playerIdx, d.cardIdx); broadcastRoom(room); });
    });

    on('store_pick', (d) => {
        withRoom((room, p, gs) => {
            // Identita + pozice PŘED odebráním (karta letí ze slotu do ruky hráče).
            const pickerIdx = gs.storePickerIndex;
            const card = gs.storeCards?.[d.cardIdx];
            const cardId = card?.id;
            gs.pickFromStore(d.cardIdx);
            if (cardId !== undefined && cardId !== null) {
                emitAnim(room, { type: 'store_pick', pickerIdx, cardIdx: d.cardIdx, cardId });
            }
            // Poslední karta = konec hokynářství. Když ještě běží míchání ve zvednuté
            // poloze (proaktivní režim – hráči si brali rychleji, než stihlo doběhnout),
            // hra na jeho dokončení počká: klient si zamkne UI (endStoreCinematic),
            // boti čekají přes _reshuffleBlockUntil (stejně jako u klasického domíchání).
            // Po něm ještě balíčky sjedou dolů – na to boti čekají přes _storeBlockUntil
            // (počítá se z _storeShuffleUntil, proto PŘED jeho vynulováním).
            if (gs.phase !== 'STORE' && ctx.storeCloseUntil) {
                room._storeBlockUntil = ctx.storeCloseUntil(room);
            }
            if (gs.phase !== 'STORE' && room._storeShuffleUntil) {
                room._reshuffleBlockUntil = Math.max(room._reshuffleBlockUntil || 0, room._storeShuffleUntil);
                room._storeShuffleUntil = 0;
            }
            // Zpoždění, ať se karta v ruce / zmizení ze slotu neobjeví dřív, než dolétne.
            broadcastRoomDelayed(room, 400);
        });
    });
    // ── Zlatá horečka: obchod ────────────────────────────────────────────────
    // Nákup NENÍ fáze (rozhodnutí R6) – je to akce ve fázi PLAY, kolikrát chce hráč.
    // Pravidla vrátí koupenou kartu, nebo null (nákup neprošel); animace se proto emituje
    // AŽ podle výsledku, stejně jako u karet z ruky (viz cardLeftHand výš).
    on('gear_buy', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.currentPlayerIndex;
            const rowIdx = d && d.rowIdx;
            // `mode` = jak se zahraje Láhev / Komplic (Panika!/Pivo/BANG!, Hokynářství/
            // Duel/Cat Balou); u ostatních karet se ignoruje.
            gs._gearRumReveal = null;
            const bought = gs.gearBuy(idx, rowIdx, { mode: d && d.mode });
            // Karta vyletí z balíčku vybavení na místo před hráčem (hnědá pak pod
            // balíček) – PŘED cinematikou efektu (Rum), ať jde v pořadí, jak se to stalo.
            if (bought) ctx.emitGearAcquire?.(room, gs, idx, bought, Number(rowIdx));
            // Rum: otočené karty se ukážou celému stolu (jsou veřejné – leží v odhozu).
            // Stav dorazí až za cinematikou (fronta animací), boti o stejnou dobu počkají.
            const rum = gs._gearRumReveal;
            gs._gearRumReveal = null;
            if (bought && rum && rum.cards.length) {
                emitAnim(room, rum);
                room._revealBlockUntil = Math.max(room._revealBlockUntil || 0,
                                                  Date.now() + rumRevealMs(rum.cards.length, rum.shuffle));
            }
            // Komplic jako Hokynářství: rozdává stejně jako karta, takže i čekání na
            // dojezd míchací cinematiky je stejné jako u play_card.
            if (gs.phase === 'STORE') {
                const t = ctx.storeCinematicMs?.(gs);
                room._storeShuffleUntil = t?.shuffleEnd > 0 ? Date.now() + t.shuffleEnd : 0;
            }
            // Rum sejme až 6 karet a Hokynářství rozdává – obojí může domíchat balíček.
            handleReshuffleAndBroadcast(room, gs);
        });
    });

    // Vybavení s volbou cíle: Panák (komu život patří), cílené režimy Láhve / Komplice
    // (na koho BANG!, Panika!, Duel, Cat Balou) a Wanted (před koho karta půjde). Ledger
    // chování (dedukce rolí botů) se plní stejně jako u skutečných karet – režim i Wanted
    // jsou nepřátelské (odměna vypsaná na cizí hlavu), Panák přátelský.
    on('gear_target', (d) => {
        withRoom((room, p, gs) => {
            const pg = gs.pendingGearTarget;
            const idx = pg?.playerIdx;
            if (idx === undefined || idx === null) return;
            const targetIdx = d && d.targetIdx;
            const wanted = pg.card || null;   // Wanted: karta teprve teď dosedne před cíl
            const held = gearHeldCard(gs);    // hnědá čekající na cíl – teď pod balíček
            const ok = gs.resolveGearTarget(idx, targetIdx);
            if (ok && wanted) ctx.emitGearAcquire?.(room, gs, idx, wanted);
            if (ok) ctx.emitGearRelease?.(room, gs, held, idx);
            if (ok && targetIdx != null && targetIdx !== idx) {
                ctx.recordBehavior?.(room, { actorIdx: idx, targetIdx,
                                             kind: (pg.mode || pg.card) ? 'hostile' : 'support' });
            }
            broadcastRoom(room);
        });
    });

    // Donucení jiného hráče odhodit vybavení (cena karty + 1). Vlastník se nebrání,
    // takže je to jeden atomický krok – žádná fáze RESPOND.
    on('gear_force_discard', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.currentPlayerIndex;
            const targetIdx = d && d.targetIdx, gearIdx = d && d.gearIdx;
            gs.gearForceDiscard(idx, targetIdx, gearIdx);
            broadcastRoom(room);
        });
    });

    // Pivo za valoun: „místo doplnění života si vezmi 1 valoun." Karta odchází do
    // BĚŽNÉHO odhozu (je to hrací karta, ne vybavení), takže letí stejnou animací
    // jako každá jiná zahraná karta z ruky.
    on('beer_for_nugget', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.currentPlayerIndex;
            const cardIdx = d && d.cardIdx;
            const card = gs.beerForNugget(idx, cardIdx);
            if (!card) { broadcastRoom(room); return; }
            emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: idx, cardId: card.id });
            broadcastRoom(room);
        });
    });

    // Rýžovací mísa: zaplať 1 valoun a lízni si kartu (až 2× za tah). Pravidla otevřou
    // běžnou fázi lízání, takže karta přiletí až klikem na balíček (draw_card výš) –
    // žádná vlastní animace.
    on('gear_pan', () => {
        withRoom((room, p, gs) => {
            gs.gearPanUse(gs.currentPlayerIndex);
            broadcastRoom(room);
        });
    });

    // Batoh: zaplať 2 valouny a doplň si 1 život. Ve svém tahu (PLAY), jinak jako
    // záchrana posledního života – pak je aktérem ten, na koho hra čeká (obránce, oběť
    // dynamitu / Pravého poledne), ne hráč na tahu. Karta nikam neletí, stav stačí.
    on('gear_rucksack', () => {
        withRoom((room, p, gs) => {
            const idx = gs.phase === 'PLAY' ? gs.currentPlayerIndex : pendingActor(gs)?.idx;
            if (idx === undefined || idx === null) return;
            const saving = gs.phase !== 'PLAY';
            if (!gs.gearRucksackUse(idx)) { broadcastRoom(room); return; }
            // Záchrana v cizím útoku může dokončit tah, ve kterém zatím visela smrt
            // (stejně jako respond_with_beer / sid_ketchum_discard_both).
            if (saving) handleAutoEndTurn(room, gs);
            broadcastRoom(room);
        });
    });

    // ── Ozbrojení a nebezpeční: žetony nabití ────────────────────────────────
    // Rozmístění (fáze AD_PLACE): klik na vlastní Nebezpečnou kartu nebo postavu položí
    // 1 žeton ze zásoby (`cardId: null` = postava). Aktér se čte ze stavu.
    on('ad_place', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingAdPlace?.playerIdx;
            if (idx === undefined || idx === null) return;
            gs.adPlace(idx, d && d.seat, d ? (d.cardId ?? null) : null);
            broadcastRoom(room);
        });
    });
    // …„nechat v zásobě": zbytek žetonů hráč nerozmístí. Může tím skončit tah (odhoz
    // nad limit byl poslední krok).
    on('ad_place_done', () => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingAdPlace?.playerIdx;
            if (idx === undefined || idx === null) return;
            gs.adPlaceDone(idx);
            broadcastRoom(room);
        });
    });
    // Použití vlastní Nebezpečné karty ve fázi PLAY (Eso v rukávu, Bečka piva, Zvonice).
    // Cena jde z té karty; vyčerpaná karta odletí do odhozu.
    // Paklíč a Bič nesou cíl (`targetIdx`): Paklíč vezme náhodnou kartu z ruky hned (pokud
    // se cíl nevyhýbá a Henry Block nestřílí), Bič otevře výběr karty ve hře cíle.
    on('ad_use', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.currentPlayerIndex;
            const before = adSnapshot(gs);
            const tIdx = d && Number.isInteger(d.targetIdx) ? d.targetIdx : null;
            const usedCard = (gs.players[idx]?.board || []).find(c => c && c.id === (d && d.cardId));
            const victim = tIdx != null ? gs.players[tIdx] : null;
            const victimHandBefore = victim ? victim.hand.map(c => c.id) : null;
            if (!gs.adUse(idx, d && d.cardId, tIdx)) { broadcastRoom(room); return; }
            const gone = adDepleted(gs, before);
            gone.forEach(x => emitAnim(room, { type: 'board_to_discard', fromPlayerIdx: x.playerIdx,
                                               cardId: x.cardId, boardIdx: x.boardIdx }));
            if (tIdx != null && tIdx !== idx) ctx.recordBehavior?.(room, { actorIdx: idx, targetIdx: tIdx, kind: 'hostile' });
            // Paklíč: krádež z ruky proběhla hned (oblast byla daná předem) – stejná
            // animace jako Ragtime, se slotem ve vějíři (stolenIndex).
            if (usedCard?.type === 'Paklíč' && gs.phase !== 'EVADE_OFFER' && !gs._vosSuspended &&
                victim && victim.hand.length < victimHandBefore.length) {
                const atkHand = gs.players[idx].hand;
                const ownerId = atkHand[atkHand.length - 1]?.id ?? null;
                const si = victimHandBefore.indexOf(ownerId);
                const base = { type: 'ragtime_steal', attackerIdx: idx, targetIdx: tIdx, area: 'hand', boardIdx: null,
                               stolenIndex: si === -1 ? null : si };
                emitAnimPrivate(room, idx, { ...base, stolenCardId: ownerId }, { ...base, stolenCardId: null });
                broadcastRoomDelayed(room, 420);
                return;
            }
            if (gone.length) broadcastRoomDelayed(room, 420); else broadcastRoom(room);
        });
    });

    // Velká vlaková loupež – braní vagonu (plán §2.8): jedna atomická akce s platbou,
    // posunem zdarma a cílem vyložení (Plošinový vůz / Vagon duchů „na kohokoli").
    // Animace (jízda, platba, let vagonu) pošle hák flushGtrAnim před stavem.
    on('gtr_take', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.currentPlayerIndex;
            const carIdx = d && Number.isInteger(d.carIdx) ? d.carIdx : -1;
            const car = gs.gtrTrain?.cars?.[carIdx] || null;
            const placeOn = d && Number.isInteger(d.placeOn) ? d.placeOn : null;
            const ok = gs.takeRailcar(idx, { carIdx, advance: !!(d && d.advance),
                                             mode: d && d.mode === 'sancho' ? 'sancho' : 'pay',
                                             pay: d && Array.isArray(d.pay) ? d.pay : [],
                                             placeOn: placeOn ?? undefined });
            // Ledger chování: Plošinový vůz na X = nepřátelské, Vagon duchů na X = přátelské.
            if (ok && car && placeOn != null && placeOn !== idx) {
                const kind = car.effect === 'GTR_LUMBER' ? 'hostile' : car.effect === 'GTR_GHOST_CAR' ? 'support' : null;
                if (kind) ctx.recordBehavior?.(room, { actorIdx: idx, targetIdx: placeOn, kind });
            }
            // Šance na konečné vzatá → krokovač pokračuje, Leland otevře Hokynářství.
            if (gs.phase === 'STORE') {
                const t = ctx.storeCinematicMs?.(gs);
                room._storeShuffleUntil = t?.shuffleEnd > 0 ? Date.now() + t.shuffleEnd : 0;
            }
            handleReshuffleAndBroadcast(room, gs);
        });
    });
    // Shade O'Connor (V6b): odhodí kartu z ruky a lízne si (nebo nechá být). Animaci
    // odhozu zapíšou pravidla do `_gtrAnim`.
    on('gtr_shade', (d) => {
        withRoom((room, p, gs) => {
            const s = gs.pendingGtrShade;
            if (!s) return;
            gs.gtrShade(s.playerIdx, d && d.cardId != null ? d.cardId : null);
            handleReshuffleAndBroadcast(room, gs);
        });
    });
    // Sgt. Blaze (V6d): na konečné ve svém tahu vybírá, koho efekt lokomotivy mine.
    on('gtr_blaze', (d) => {
        withRoom((room, p, gs) => {
            gs.gtrBlaze(gs.currentPlayerIndex, d && Number.isInteger(d.exempt) ? d.exempt : null);
            if (gs.phase === 'STORE') {
                const t = ctx.storeCinematicMs?.(gs);
                room._storeShuffleUntil = t?.shuffleEnd > 0 ? Date.now() + t.shuffleEnd : 0;
            }
            handleReshuffleAndBroadcast(room, gs);
        });
    });
    // Evan Babbit (V6c): odkloní kartu BANG! na hráče ve vzdálenosti 1 (odhodí kartu
    // stejné barvy). Aktér je cíl výstřelu (guard přes pendingActor).
    on('gtr_evan', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingResponse?.targetIdx;
            if (idx == null) return;
            const toIdx = d && Number.isInteger(d.toIdx) ? d.toIdx : null;
            // Ledger chování: odklonit výstřel na X je nepřátelské vůči X.
            if (gs.gtrEvan(idx, d && d.cardId != null ? d.cardId : null, toIdx)) {
                ctx.recordBehavior?.(room, { actorIdx: idx, targetIdx: toIdx, kind: 'hostile' });
            }
            handleAutoEndTurn(room, gs);
            handleReshuffleAndBroadcast(room, gs);
        });
    });
    // Zippy Roy (V6): posun vlaku o stanici, 1× za tah. Dojede-li na konečnou, krokovač
    // konečné běží hned (šance vzít vagon, Ironhorse, Leland – Hokynářství).
    on('gtr_zippy', () => {
        withRoom((room, p, gs) => {
            gs.gtrZippy(gs.currentPlayerIndex);
            if (gs.phase === 'STORE') {
                const t = ctx.storeCinematicMs?.(gs);
                room._storeShuffleUntil = t?.shuffleEnd > 0 ? Date.now() + t.shuffleEnd : 0;
            }
            handleReshuffleAndBroadcast(room, gs);
        });
    });
    // Konečná: hráč na tahu se vzdal šance vzít vagon (fáze GTR_EOTL_TAKE) – krokovač
    // konečné pokračuje efektem lokomotivy (Ironhorse / Leland) a restartem.
    on('gtr_eotl_pass', () => {
        withRoom((room, p, gs) => {
            gs.gtrEotlPass(gs.currentPlayerIndex);
            if (gs.phase === 'STORE') {
                const t = ctx.storeCinematicMs?.(gs);
                room._storeShuffleUntil = t?.shuffleEnd > 0 ? Date.now() + t.shuffleEnd : 0;
            }
            handleReshuffleAndBroadcast(room, gs);
        });
    });

    // Velká vlaková loupež (V3) – fáze vagonů. Animace (karta z odhozu, rozdání vagonů,
    // předání karty) zapíšou pravidla do `_gtrAnim`, pošle je hák před stavem.
    // Dobytčák: 1 ze 3 vrchních karet odhozu do ruky.
    on('gtr_cattle', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingGtrCattle?.playerIdx;
            if (idx == null) return;
            gs.gtrCattlePick(idx, d && d.cardId);
            handleReshuffleAndBroadcast(room, gs);
        });
    });
    // Výhybka: vyměň svou kartu ve hře za cizí (obě vybrané v okně „Výhybka").
    on('gtr_switch', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.currentPlayerIndex;
            const me = gs.players[idx];
            const card = me?.hand?.[d && d.cardIdx];
            if (!d || !card) return;
            // Ledger chování: dát cíli škodlivou kartu (Vězení, Dynamit, Chřestýš, Odměna,
            // Plošinový vůz) nebo mu vzít užitečnou je nepřátelské; vzít mu škodlivou za
            // neškodnou přátelské. Karty se čtou PŘED výměnou.
            const inPlay = (pl, id) => pl && ((pl.weapon && pl.weapon.id === id) ? pl.weapon : (pl.board || []).find(c => c && c.id === id));
            const harmful = (c) => !!c && (['Vězení', 'Dynamit', 'Chřestýš', 'Odměna'].includes(c.type) || c.effect === 'GTR_LUMBER');
            const mine = inPlay(me, d.mineId), theirs = inPlay(gs.players[d.targetIdx], d.theirsId);
            if (gs.gtrPlaySwitch(idx, d.cardIdx, d.mineId, d.targetIdx, d.theirsId) && mine && theirs) {
                const kind = harmful(theirs) && !harmful(mine) ? 'support' : 'hostile';
                ctx.recordBehavior?.(room, { actorIdx: idx, targetIdx: d.targetIdx, kind });
            }
            if (cardLeftHand(me, card)) {
                emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: idx, cardId: card.id });
            }
            handleReshuffleAndBroadcast(room, gs);
        });
    });
    // Mapa: majitel jednu z vrchních karet odhodí (nebo nic) a lízání pokračuje.
    on('gtr_map', (d) => {
        withRoom((room, p, gs) => {
            const m = gs.pendingGtrMap;
            if (!m) return;
            gs.gtrMapChoose(m.playerIdx, d && d.discardId != null ? d.discardId : null);
            handleReshuffleAndBroadcast(room, gs);
        });
    });
    // Vlaková loupež: cíl kartu ve hře odhodí, nebo za ni schytá efekt BANG!.
    on('gtr_robbery', (d) => {
        withRoom((room, p, gs) => {
            const r = gs.pendingGtrRobbery;
            if (!r) return;
            gs.gtrRobberyChoose(r.playerIdx, d && d.cardId, !!(d && d.bang));
            handleReshuffleAndBroadcast(room, gs);
        });
    });
        // Poštovní vůz: komu dát kterou z líznutých karet.
    on('gtr_mail', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingGtrMail?.playerIdx;
            if (idx == null) return;
            const to = d && Number.isInteger(d.toIdx) ? d.toIdx : null;
            if (gs.gtrMailGive(idx, d && d.cardId, to) && to != null) {
                ctx.recordBehavior?.(room, { actorIdx: idx, targetIdx: to, kind: 'support' });
            }
            handleReshuffleAndBroadcast(room, gs);
        });
    });
    // Salonní vůz: který vagon si hráč nechá a komu dá druhý.
    on('gtr_lounge', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingGtrLounge?.playerIdx;
            if (idx == null) return;
            const to = d && Number.isInteger(d.toIdx) ? d.toIdx : null;
            const give = (gs.pendingGtrLounge.cars || []).find(c => c.id !== (d && d.keepId));
            if (gs.gtrLoungePick(idx, d && d.keepId, to) && give && to != null) {
                const kind = give.effect === 'GTR_LUMBER' ? 'hostile' : 'support';
                ctx.recordBehavior?.(room, { actorIdx: idx, targetIdx: to, kind });
            }
            handleReshuffleAndBroadcast(room, gs);
        });
    });

    // Vagon duchů u šerifa: komu ho vyloží (pomoc = přátelské chování v ledgeru).
    on('gtr_ghost_give', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingGtrGhost?.playerIdx;
            if (idx == null) return;
            const to = d && Number.isInteger(d.toIdx) ? d.toIdx : null;
            if (gs.gtrGhostGive(idx, to)) ctx.recordBehavior?.(room, { actorIdx: idx, targetIdx: to, kind: 'support' });
            handleReshuffleAndBroadcast(room, gs);
        });
    });

    // Bedna: obránce zaplatí 2 žetony z Bedny a výstřel ruší jako Vedle! (v RESPOND
    // i ještě před snímáním na Barel). Vyčerpaná Bedna odletí do odhozu.
    on('ad_crate', () => {
        withRoom((room, p, gs) => {
            const idx = gs.phase === 'ROULETTE_DISCARD' ? gs.pendingRoulette?.playerIdx
                : gs.phase === 'BARREL_DRAW' ? gs.pendingBarrelCheck?.targetIdx : gs.pendingResponse?.targetIdx;
            if (idx === undefined || idx === null) return;
            const before = adSnapshot(gs);
            if (!gs.adCrate(idx)) { broadcastRoom(room); return; }
            const gone = adDepleted(gs, before);
            gone.forEach(x => emitAnim(room, { type: 'board_to_discard', fromPlayerIdx: x.playerIdx,
                                               cardId: x.cardId, boardIdx: x.boardIdx }));
            handleAutoEndTurn(room, gs);
            if (gone.length) broadcastRoomDelayed(room, 420); else handleReshuffleAndBroadcast(room, gs);
        });
    });
    // Mexicali Kid: zaplatí 2 žetony (`pay` – adresy zdrojů) a vystřelí na cíl v dostřelu.
    on('ad_mexicali', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.currentPlayerIndex;
            const before = adSnapshot(gs);
            if (!gs.adMexicali(idx, d && d.targetIdx, d && Array.isArray(d.pay) ? d.pay : [])) { broadcastRoom(room); return; }
            adDepleted(gs, before).forEach(x => emitAnim(room, { type: 'board_to_discard', fromPlayerIdx: x.playerIdx,
                                                                 cardId: x.cardId, boardIdx: x.boardIdx }));
            if (d.targetIdx !== idx) ctx.recordBehavior?.(room, { actorIdx: idx, targetIdx: d.targetIdx, kind: 'hostile' });
            broadcastRoomDelayed(room);
        });
    });

    // Bass Greeves: odhodí kartu z ruky a pak (fáze AD_PLACE) dá 2 žetony na jedno místo.
    on('ad_bass', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.currentPlayerIndex;
            const card = gs.adBass(idx, d && d.cardId);
            if (card) emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: idx, cardId: card.id });
            broadcastRoom(room);
        });
    });
    // Frankie Canton: 1 žeton z Nebezpečné karty ve hře / cizí postavy (`seat`, `cardId`)
    // na sebe. Karta vyčerpaná posledním žetonem odletí do odhozu.
    on('ad_frankie', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.currentPlayerIndex;
            const before = adSnapshot(gs);
            if (!gs.adFrankie(idx, d && d.seat, d ? (d.cardId ?? null) : null)) { broadcastRoom(room); return; }
            const gone = adDepleted(gs, before);
            gone.forEach(x => emitAnim(room, { type: 'board_to_discard', fromPlayerIdx: x.playerIdx,
                                               cardId: x.cardId, boardIdx: x.boardIdx }));
            if (d.seat !== idx) ctx.recordBehavior?.(room, { actorIdx: idx, targetIdx: d.seat, kind: 'hostile' });
            if (gone.length) broadcastRoomDelayed(room, 420); else broadcastRoom(room);
        });
    });
    // Bomba: majitel po červeném sejmutí vybral, komu ji pošle (fáze AD_BOMB_PASS).
    // Let karty jako předání Dynamitu (dynamite_pass přes lastAnimEvent). Poslat Bombu
    // někomu je nepřátelské (ledger chování).
    on('ad_bomb_pass', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingAdBombPass?.playerIdx;
            if (idx === undefined || idx === null) return;
            const tIdx = d && Number.isInteger(d.targetIdx) ? d.targetIdx : null;
            if (!gs.adBombPass(idx, tIdx)) { broadcastRoom(room); return; }
            if (gs.lastAnimEvent) { emitAnim(room, gs.lastAnimEvent); gs.lastAnimEvent = null; }
            ctx.recordBehavior?.(room, { actorIdx: idx, targetIdx: tIdx, kind: 'hostile' });
            handleReshuffleAndBroadcast(room, gs);
        });
    });
    // Stepní běžec: majitel karty rozhodl, jestli se právě provedené sejmutí zopakuje
    // (fáze AD_REDRAW_OFFER). „Nechat" = výsledek se použije – stejné dohrávky jako
    // resolve_check (let karty ze stolu, smrt, konec tahu). „Zopakovat" = 1 ⛁ pryč
    // (poslední žeton → karta letí do odhozu) a nové sejmutí; jeho cinematiku si klient
    // spustí sám přechodem do CHECKING (resp. LUCKY_DUKE). Ledger chování: zopakovat
    // CIZÍ sejmutí, které dopadlo pro snímajícího dobře = nepřátelské, špatně = pomoc.
    on('ad_redraw', (d) => {
        withRoom((room, p, gs) => {
            const pr = gs.pendingAdRedraw;
            if (!pr) return;
            const redo = !!(d && d.redo);
            const verdict = redo ? adCheckVerdict(gs, gs.currentCheck) : null;
            const parkedId = gs.currentCheck?.card?.id ?? null;
            const _adBefore = adSnapshot(gs);
            if (!gs.adRedraw(pr.ownerIdx, redo)) { broadcastRoom(room); return; }
            // Sejmutá karta čekala zvětšená uprostřed (bug 99) – teď sjede do odhozu, a to
            // PRVNÍ: platba žetonem, výsledek sejmutí i nové sejmutí jdou až za ní (klient
            // je drží ve frontě, boti o stejnou dobu – room._checkParkUntil v server/bots.js).
            if (parkedId != null) {
                emitAnim(room, { type: 'check_park_release', cardId: parkedId });
                room._checkParkUntil = Date.now() + AD_ANIM.parkReleaseMs;
            }
            adDepleted(gs, _adBefore).forEach(x => emitAnim(room, { type: 'board_to_discard',
                fromPlayerIdx: x.playerIdx, cardId: x.cardId, boardIdx: x.boardIdx }));
            if (verdict && pr.checkerIdx !== pr.ownerIdx) {
                ctx.recordBehavior?.(room, { actorIdx: pr.ownerIdx, targetIdx: pr.checkerIdx,
                                             kind: verdict.good ? 'hostile' : 'support' });
            }
            if (gs.lastAnimEvent) {
                emitAnim(room, gs.lastAnimEvent);
                gs.lastAnimEvent = null;
            }
            handleAutoEndTurn(room, gs);
            if (gs._deathAnimPlayerIdx !== undefined && gs._deathAnimPlayerIdx !== null) {
                emitDeathAnim(room, gs, gs._deathAnimPlayerIdx);
                gs._deathAnimPlayerIdx = null;
            }
            handleReshuffleAndBroadcast(room, gs, 0);
        });
    });
    // Al Preacher: zaplatí 2 ⛁ (`pay` z platební lišty) a lízne si 1 kartu – líznutí
    // je běžná fáze lízání (klik na balíček), nebo nechce (`pay` prázdné). Karta vyčerpaná
    // platbou letí do odhozu.
    on('ad_al', (d) => {
        withRoom((room, p, gs) => {
            const pa = gs.pendingAdAl;
            if (!pa) return;
            const before = adSnapshot(gs);
            const pay = d && Array.isArray(d.pay) ? d.pay : [];
            if (!gs.adAl(pa.playerIdx, pay)) { broadcastRoom(room); return; }
            adDepleted(gs, before).forEach(x => emitAnim(room, { type: 'board_to_discard',
                fromPlayerIdx: x.playerIdx, cardId: x.cardId, boardIdx: x.boardIdx }));
            handleReshuffleAndBroadcast(room, gs);
        });
    });
    // Ms. Abigail: ignoruje hnědou kartu J–A, jejímž je jediným cílem – v okně úniku
    // (vyložená karta letí ze stolu do odhozu) nebo v obraně proti výstřelu. Aktérem
    // je cíl (pendingEvade / pendingResponse), guard to ověřil přes pendingActor.
    on('ad_abigail', () => {
        withRoom((room, p, gs) => {
            const idx = gs.phase === 'EVADE_OFFER' ? gs.pendingEvade?.targetIdx
                      : gs.phase === 'RESPOND' ? gs.pendingResponse?.targetIdx : null;
            if (idx === undefined || idx === null) return;
            const res = gs.adAbigail(idx);
            if (!res) { broadcastRoom(room); return; }
            if (res.placed) {
                emitAnim(room, { type: 'board_to_discard', fromPlayerIdx: idx, cardId: res.placed.card.id,
                                 boardIdx: 1 + res.placed.boardIdx });
            }
            handleAutoEndTurn(room, gs);
            handleReshuffleAndBroadcast(room, gs);
        });
    });
    // Red Ringo: až 2 žetony z postavy na své karty (fáze AD_PLACE s `from: 'CHAR'`).
    on('ad_ringo', () => {
        withRoom((room, p, gs) => {
            gs.adRingo(gs.currentPlayerIndex);
            broadcastRoom(room);
        });
    });

    // ── Zlatá horečka: postavy rozšíření (fáze 6) ────────────────────────────
    // Zuřivá Doroty ani nic jiného je poručit nemůže – jsou to schopnosti, ne karty.

    // Dutch Will: odhoz jedné z právě líznutých karet (pořád fáze 1). Karta letí do
    // odhozu úplně stejnou animací jako každý jiný odhoz z ruky; `stolenIndex` netřeba,
    // kartu si vybral její majitel a klient si slot najde podle ID.
    on('dutch_discard', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingDutchDiscard?.playerIdx;
            if (idx === undefined || idx === null) return;
            const res = gs.dutchWillDiscard(idx, d && d.cardId);
            if (!res) { broadcastRoom(room); return; }
            emitAnim(room, { type: 'hand_to_discard', fromPlayerIdx: idx, cardId: res.card.id });
            broadcastRoom(room);
        });
    });

    // Josh McCloud si lízl Láhev / Komplice a teď volí, jak ji zahraje. Cílené režimy
    // pokračují fází GEAR_TARGET (gear_target výš), Hokynářství může domíchat balíček.
    on('gear_mode', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.pendingGearMode?.playerIdx;
            if (idx === undefined || idx === null) return;
            // Karta ležela u Joshe, dokud nevybral; cílený režim ji drží dál (GEAR_TARGET).
            const held = gearHeldCard(gs);
            if (gs.chooseGearMode(idx, d && d.mode)) ctx.emitGearRelease?.(room, gs, held, idx);
            if (gs.phase === 'STORE') {
                const t = ctx.storeCinematicMs?.(gs);
                room._storeShuffleUntil = t?.shuffleEnd > 0 ? Date.now() + t.shuffleEnd : 0;
            }
            handleReshuffleAndBroadcast(room, gs);
        });
    });

    // Jacky Murieta: 2 valouny za výstřel na cíl v dostřelu. Nehraje k tomu žádnou kartu,
    // takže nikam nic neletí – stav stačí.
    on('jacky_murieta', (d) => {
        withRoom((room, p, gs) => {
            const idx = gs.currentPlayerIndex;
            const targetIdx = d && d.targetIdx;
            if (!gs.useJackyMurieta(idx, targetIdx)) { broadcastRoom(room); return; }
            ctx.recordBehavior?.(room, { actorIdx: idx, targetIdx, kind: 'hostile' });
            broadcastRoomDelayed(room);
        });
    });

    // Josh McCloud: 2 valouny za vrchní kartu balíčku vybavení. Letí stejně jako
    // koupená karta (gear_acquire) – i on ji bere z vršku balíčku.
    on('josh_mccloud', () => {
        withRoom((room, p, gs) => {
            gs._gearRumReveal = null;
            const joshIdx = gs.currentPlayerIndex;
            const drawn = gs.useJoshMcCloud(joshIdx);
            if (drawn) ctx.emitGearAcquire?.(room, gs, joshIdx, drawn);
            // Lízl Rum: otočené karty se ukážou celému stolu (jsou veřejné) – stejně
            // jako při nákupu, viz gear_buy.
            const rum = gs._gearRumReveal;
            gs._gearRumReveal = null;
            if (rum && rum.cards.length) {
                emitAnim(room, rum);
                room._revealBlockUntil = Math.max(room._revealBlockUntil || 0,
                                                  Date.now() + rumRevealMs(rum.cards.length, rum.shuffle));
            }
            if (gs.phase === 'STORE') {
                const t = ctx.storeCinematicMs?.(gs);
                room._storeShuffleUntil = t?.shuffleEnd > 0 ? Date.now() + t.shuffleEnd : 0;
            }
            handleReshuffleAndBroadcast(room, gs);
        });
    });

    // Raddie Snake: valoun za kartu (až 2× za tah). Pravidla otevřou běžnou fázi lízání,
    // takže karta přiletí až klikem na balíček (draw_card výš) – jako u Rýžovací mísy.
    on('raddie_snake', () => {
        withRoom((room, p, gs) => {
            gs.useRaddieSnake(gs.currentPlayerIndex);
            broadcastRoom(room);
        });
    });
};

