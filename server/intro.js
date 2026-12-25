// server/intro.js — serverová intro sekvence (míchání + rozdávání rolí, postav,
// balíčku) přes timeouty emitující 'intro_phase'/'intro_role'/'intro_chars'.
// Factory installIntroService(ctx): bere { io, broadcastRoom } z ctx a vystaví
// emit*/runIntroSequence/introStart*Phase zpět na ctx. Bez listenu.
const { firstPlayerIndex } = require('../core/roles.js');
// Délka míchací animace na klientu (view/intro.js _animateIntroShuffle). Sdílený
// vzorec – bez něj se rozdávání rozjelo dřív, než míchání doběhlo (8 hráčů = 16 karet).
const { shuffleDurationMs, shuffleSettleMs } = require('../core/shuffleAnim.js');
const { gtrLayoutTimes } = require('../core/trainAnim.js');
// Rezerva na síť a dojezd posledního tweenu, než se rozjede další beat.
const SHUFFLE_PAD_MS = 350;

module.exports = function installIntroService(ctx) {
    const { io, broadcastRoom } = ctx;

    // Do rozpuštěné místnosti se už nic neposílá (closeRoom v server/rooms.js). `roomAlive`
    // chybí jen testům, které si intro službu instalují samostatně (bez rooms).
    const roomAlive = (room) => typeof ctx.roomAlive !== 'function' || ctx.roomAlive(room);

    // Emituje intro_phase všem hráčům v místnosti.
    // Celá sekvence je řetěz timeoutů, které se nedají odvolat – když se místnost mezitím
    // rozpustí (lídr ukončil hru), musí se zbytek cinematiky zahodit tady. Bez toho by
    // hráčům chodily intro fáze zrušené hry a klient by je z menu vrátil zpátky do ní.
    function emitIntro(room, data) {
        if (!roomAlive(room)) return;
        room.players.forEach(rp => {
            const s = io.sockets.sockets.get(rp.socketId);
            if (s) s.emit('intro_phase', { ...data, myIndex: rp.playerIdx });
        });
        io.to(room.id + '_spectators').emit('intro_phase', { ...data, myIndex: null });
        // Hook pro driver botů: intro nejede přes broadcastRoom, takže boti potřebují
        // probudit i po intro fázích (potvrzení role během 'await_role_ok').
        if (typeof ctx.afterIntroEmit === 'function') ctx.afterIntroEmit(room, data);
    }

    // Emituje intro_role pouze konkrétnímu hráči (soukromé)
    function emitIntroRole(room, playerIdx, roleStr) {
        if (!roomAlive(room)) return;
        const rp = room.players[playerIdx];
        if (!rp) return;
        const s = io.sockets.sockets.get(rp.socketId);
        if (s) s.emit('intro_role', { playerIdx, role: roleStr });
    }

    // Emituje intro_chars (2 karty postav) pouze konkrétnímu hráči
    function emitIntroChars(room, playerIdx, charChoices) {
        if (!roomAlive(room)) return;
        const rp = room.players[playerIdx];
        if (!rp) return;
        const s = io.sockets.sockets.get(rp.socketId);
        if (s) s.emit('intro_chars', { playerIdx, charChoices });
    }

    // ── Navazující hra ──────────────────────────────────────────────────────
    // Úvod navazující hry: na stole leží tři balíčky jako na startu klasické hry,
    // přeživší mají svou postavu (s tolika životy, kolik jim zbylo) a rozhodují se,
    // jestli si ji nechají. Teprve pak jede klasické rozdání rolí a postav.
    //
    // room._introKeepers = seaty, které si postavu nechaly. Snapshot se dělá TEĎ,
    // ne až v char fázi: boti si postavu (charChoices) vybírají hned po broadcastu,
    // takže „kdo nemá postavu" by v char fázi už nesedělo.
    function runNextGameIntro(room) {
        const gs = room.gameState;
        const n = room.players.length;
        room._introKeepers = new Set();

        const survivors = gs.players
            .map((p, idx) => ({ p, idx }))
            .filter(({ p }) => p._awaitingKeepChoice)
            .map(({ p, idx }) => ({ idx, char: p._survivorChar, health: p._survivorHealth ?? p.health ?? 4 }));

        emitIntro(room, {
            sub: 'init', playerCount: n, nextGame: true,
            roleCount: n,
            // Na stole leží celý balíček postav bez těch, které si drží přeživší.
            // (Fallback na „dvě na hráče" pro stavy bez poolu – testy s fake GameState.)
            charCount: Math.max((n - survivors.length) * 2, charPoolCount(gs) - survivors.length),
            deckCount: gs.deck.cards.length,
            hnCount: gs.eventDeck?.length || 0,
            ffCount: gs.ffDeck?.length || 0,
            wwsCount: gs.wwsDeck?.length || 0,
            gearCount: gearIntroCount(gs),
            ...gtrIntroCounts(gs),
            survivors,
        });

        ctx.glog.system(`[INTRO] Navazující hra, přeživších: ${survivors.length}/${n}`);

        if (!survivors.length) { runIntroSequence(room); return; }

        room._keepPhase = true;
        // Chvíli ať hráč vidí rozloženou desku, teprve pak vyletí jeho postava.
        setTimeout(() => emitIntro(room, { sub: 'nextgame_keep' }), 1000);
    }

    // Volá handlers.nextgame.js po každém rozhodnutí přeživšího: rozešle animaci
    // a jakmile jsou rozhodnutí všichni, spustí klasické rozdávání rolí.
    function introKeepResult(room, playerIdx, keep) {
        if (!room._keepPhase) return;
        if (keep) (room._introKeepers = room._introKeepers || new Set()).add(playerIdx);
        emitIntro(room, { sub: 'keep_result', playerIdx, keep });
        if (room.gameState.players.some(p => p._awaitingKeepChoice)) return;
        room._keepPhase = false;
        // Nech doletět animaci posledního rozhodnutí (otočení/posun karty), pak role.
        setTimeout(() => runIntroSequence(room), 1600);
    }

    // Uzavření fáze rolí. Volá se, jakmile roli potvrdili všichni (intro_role_ok
    // v handlers.nextgame.js), ale ROZDAT se ještě musí stačit: potvrzení od botů přijde
    // dřív, než karty rolí doletí. Dokud rozdávání běží, uzavření se jen zapamatuje
    // (_introRolesPending) a dotáhne ho timeout waitAfterDeal v runIntroSequence.
    function closeRolePhase(room) {
        if (room._introRolesDone) return;
        if (!room._introDealDone) { room._introRolesPending = true; return; }
        room._introRolesPending = false;
        room._introRoleConfirmed = null;
        room._introRolesDone = true;   // fáze rolí uzavřena (viz await_role_ok výše)
        room._introActive = true;
        introAfterRoles(room);
    }

    // Po potvrzení rolí všemi hráči. V navazující hře může být šerifem hráč, který už
    // postavu na stole má – tomu se teď přidá 1 život a fade-inem hvězda; v klasické
    // hře nemá postavu nikdo, takže se rovnou pokračuje char fází (chování beze změny).
    function introAfterRoles(room) {
        const gs = room.gameState;
        const sheriffIdx = gs.players.findIndex(p => p.role === 'Sheriff');
        // Pozor na „má postavu" jako podmínku: boti si ji vybírají hned po startu, takže
        // ji šerif má i v klasické hře. Rozhoduje jen to, jestli si ji NECHAL z minulé hry.
        const sheriffKeeps = sheriffIdx !== -1 && !!room._introKeepers?.has(sheriffIdx);
        if (!sheriffKeeps) {
            setTimeout(() => introStartCharPhase(room), 700);
            return;
        }
        setTimeout(() => {
            emitIntro(room, { sub: 'sheriff_reveal', playerIdx: sheriffIdx });
            setTimeout(() => introStartCharPhase(room), 1200);
        }, 700);
    }

    // Spustí intro sekvenci míchání + rozdávání rolí
    function runIntroSequence(room) {
        const gs = room.gameState;
        const n = room.players.length;
        const sheriffIdx = gs.players.findIndex(p => p.role === 'Sheriff');
        const roleStartIdx = Math.floor(Math.random() * n);
        const roleOrder = Array.from({ length: n }, (_, k) => (roleStartIdx + k) % n);
        const roleCount = n;

        ctx.glog.system(`[INTRO] Start, players: ${n}, sheriffIdx: ${sheriffIdx}`);
        room._introRolesDone = false;
        room._introDealDone = false;      // dorozdáno? (viz closeRolePhase)
        room._introRolesPending = false;  // potvrzeno všemi, ale ještě se rozdává

        // Fáze 1: míchání rolí
        emitIntro(room, { sub: 'shuffle_roles', roleCount });

        const roleShuffleDelay = shuffleDurationMs(roleCount) + SHUFFLE_PAD_MS;
        setTimeout(() => {
            // Fáze 2: rozdávání rolí
            emitIntro(room, { sub: 'deal_roles', order: roleOrder });

            // Set vytvoříme HNED na začátku rozdávání, aby hráč mohl roli potvrdit
            // už v momentě, kdy mu karta přiletí (nečeká se na rozdání všem).
            room._introRoleConfirmed = new Set();

            roleOrder.forEach((pidx, step) => {
                setTimeout(() => {
                    const role = gs.players[pidx]?.role;
                    if (!role) return;
                    // Hra pro 3 (Město duchů): role leží lícem nahoru, takže smí jít
                    // i do BROADCASTU – karta se pak každému překlopí přímo na stole.
                    // U ostatních počtů je role tajná a chodí jen soukromě (emitIntroRole).
                    emitIntro(room, gs.mode3p
                        ? { sub: 'role_card_fly', toPlayerIdx: pidx, step, role }
                        : { sub: 'role_card_fly', toPlayerIdx: pidx, step });
                    emitIntroRole(room, pidx, role);
                }, step * 500);
            });

            const waitAfterDeal = roleOrder.length * 500 + 600;
            setTimeout(() => {
                // Teď teprve je rozdáno. Boti roli potvrzují hned, jak Set vznikne
                // (tick po intro emitu), takže u stolu jen botů bylo „potvrzeno všemi“
                // dřív, než první karta role vůbec vzlétla – a míchání postav se rozjelo
                // přes rozdávání rolí. Uzavření fáze proto čeká tady (closeRolePhase).
                room._introDealDone = true;
                if (room._introRolesPending) { closeRolePhase(room); return; }
                // Roli už potvrdili všichni – Set se NESMÍ obnovit ani poslat
                // await_role_ok, jinak by se potvrzování rozjelo podruhé a s ním
                // celá fáze postav.
                if (room._introRolesDone) return;
                // Set už existuje (vytvořen výše) – jen fallback label pro klienty,
                // kterým by se reveal náhodou nezobrazil dřív. NEPŘEPISOVAT Set!
                if (!room._introRoleConfirmed) room._introRoleConfirmed = new Set();
                emitIntro(room, { sub: 'await_role_ok' });
            }, waitAfterDeal);

        }, roleShuffleDelay);
    }

    // Kolik postav je vůbec k dispozici (základ 16, s Dodge City 31). Míchá se CELÝ
    // balíček postav, ne jen tolik karet, kolik se rozdá – zbytek pak jako celek odletí
    // ze stolu (view/intro.js _introFlyAwayCharDeck).
    function charPoolCount(gs) {
        try { return gs._characterPool(gs.options || {}).length || 0; } catch (e) { return 0; }
    }

    function introStartCharPhase(room) {
        const gs = room.gameState;
        const n = room.players.length;
        // Od šerifa doprava; ve hře pro 3 (Město duchů) šerif není, tak od pomocníka.
        const sheriffIdx = firstPlayerIndex(gs.players);
        // Přeživší, kteří si postavu nechali, se přeskočí
        // (v klasické hře je _introKeepers prázdné → pořadí i počet beze změny).
        const keepers = room._introKeepers || new Set();
        const charOrder = Array.from({ length: n }, (_, k) => (sheriffIdx + k) % n)
            .filter(idx => !keepers.has(idx));
        // Míchá se celý balíček postav (bez těch, které si přeživší nechali). Rozdají se
        // z něj dvě na hráče; při 8 hráčích bez rozšíření vyjde přesně 16 a nezbude nic.
        const charCount = Math.max(charOrder.length * 2, charPoolCount(gs) - keepers.size);

        ctx.glog.system(`[INTRO] Char phase (${charOrder.length}/${n} hráčů vybírá)`);

        // Nikdo nevybírá (všichni si postavu nechali) → rovnou balíček.
        if (!charOrder.length) {
            room._introActive = false;
            if (gs.phase !== 'CHARACTER_SELECT') room.phase = 'playing';
            broadcastRoom(room);
            setTimeout(() => introStartDeckPhase(room), 200);
            return;
        }

        emitIntro(room, { sub: 'shuffle_chars', charCount });

        const charShuffleDelay = shuffleDurationMs(charCount) + SHUFFLE_PAD_MS;
        setTimeout(() => {
            emitIntro(room, { sub: 'deal_chars', order: charOrder });

            charOrder.forEach((pidx, step) => {
                setTimeout(() => {
                    emitIntro(room, { sub: 'char_cards_fly', toPlayerIdx: pidx, step });
                    emitIntroChars(room, pidx, gs.players[pidx]?.charChoices || []);
                }, step * 500);
            });

            const waitAfterDeal = charOrder.length * 500 + 600;
            setTimeout(() => {
                // Nejdriv posli broadcast (CHARACTER_SELECT) az po intro_chars eventech
                broadcastRoom(room); // phase=CHARACTER_SELECT
                // Nikdo už nevybírá (typicky boti, kteří postavu zvolili dřív, než intro
                // došlo k char fázi) → žádné select_character už nepřijde, na balíček
                // musí navázat sekvence sama, jinak by intro uvázlo.
                if (room._introActive && gs.phase !== 'CHARACTER_SELECT') {
                    room._introActive = false;
                    room.phase = 'playing';
                    setTimeout(() => introStartDeckPhase(room), 200);
                }
            }, waitAfterDeal + 100);

        }, charShuffleDelay);
    }

    // Intro beaty rozšíření High Noon (viz view/intro.js): z kompletního balíčku vyletí
    // vrchní karta a ukáže se (Pravé poledne), pak se zbytek zamíchá vedle ní (~4,0 s pro
    // N=12) a nakonec se odložená karta zasune zespodu pod hromádku.
    const HN_TOP_MS = 2100;      // let 620 ms + výdrž, ať si ji stůl přečte
    const HN_BOTTOM_MS = 1500;   // překlopení + dolet POD balíček + zasunutí zespodu
    // Pravé poledne leží odložené vedle, míchá se zbytek (hnCount − 1).
    const hnShuffleMs = (hnCount) => shuffleDurationMs(Math.max(1, hnCount - 1)) + SHUFFLE_PAD_MS;

    // Rozšíření A Fistful of Cards a Divoký západ mají úplně stejnou choreografii jako
    // High Noon, jen jiné místo na stole a jinou odkládanou kartu (Fistful of Cards /
    // Divoký západ místo Pravého poledne).
    // Všechny balíčky (hrací, vybavení i tři balíčky událostí) se míchají NARÁZ – za sebou
    // to při všech rozšířeních trvalo přes 20 s. Klient to unese, protože si každé míchání
    // drží vlastní příznak (`shufflingDecks`, view/intro.js renderIntroScene) a míchání
    // za hracím balíčkem po sobě sprity neuklízí (`keep`, _animateIntroShuffle).
    const EVENT_DECK_SUB = { ff: 'fistful', wws: 'wws', hn: 'highnoon' };
    function eventDeckBeats(room, deck, count, at) {
        if (!count) return 0;
        const name = EVENT_DECK_SUB[deck] || 'highnoon';
        const payload = deck === 'ff' ? { ffCount: count }
                      : deck === 'wws' ? { wwsCount: count }
                      // (Společný balíček událostí: vespod může jít i karta Fistful of Cards.)
                      : { hnCount: count, ...(room.gameState?.eventDeck?.[0]?.ff ? { lastFf: true } : {}) };
        setTimeout(() => emitIntro(room, { sub: `${name}_top`, ...payload }), at);
        setTimeout(() => emitIntro(room, { sub: `shuffle_${name}`, ...payload }), at + HN_TOP_MS);
        setTimeout(() => emitIntro(room, { sub: `${name}_bottom` }), at + HN_TOP_MS + hnShuffleMs(count));
        return HN_TOP_MS + hnShuffleMs(count) + HN_BOTTOM_MS;
    }

    // Zlatá horečka: balíček vybavení se jen zamíchá – jediný beat. Kartu „vespod" nemá
    // a nabídka obchodu (`row`, veřejná) se z něj rozdá jen na celém stole (view/shop.js);
    // na kompaktním se otevírá oknem (view/screens.js).
    // Počet je ten, který pak ukazuje deska (drawGearPile: balíček + odhozené pod ním),
    // aby hromádka při přechodu do hry neposkočila.
    const gearIntroCount = (gs) => (gs.gearDeck?.length || 0) + (gs.gearPile?.length || 0);
    function gearDeckBeat(room, count, at) {
        if (!count) return 0;
        const row = (room.gameState?.gearRow || []).map(c => (c ? { id: c.id, effect: c.effect } : null));
        setTimeout(() => emitIntro(room, { sub: 'shuffle_gear', gearCount: count, row }), at);
        return shuffleDurationMs(count) + SHUFFLE_PAD_MS;
    }

    // Velká vlaková loupež: balíček stanic a balíček vagonů se zamíchají CELÉ (s tím,
    // co se z nich pak rozdá na trať a do vlaku, gtrLayoutBeat). Na celém
    // stole se míchají rovnou na svých místech v pásu, kde se o třetinu překrývají,
    // proto vagony až za stanicemi (jakmile se stanice složí). Bez rozšíření 0.
    function gtrIntroCounts(gs) {
        if (!gs.gtrTrain) return { gtrStCount: 0, gtrCarCount: 0 };
        return { gtrStCount: (gs.gtrStationPile?.length || 0) + (gs.gtrStations?.length || 0),
                 gtrCarCount: (gs.deck?.railcars?.length || 0) + (gs.gtrTrain.cars?.length || 0) };
    }
    function gtrDeckBeats(room, c, at) {
        if (!c.gtrStCount || !c.gtrCarCount) return 0;
        const carsAt = at + shuffleSettleMs(c.gtrStCount);
        setTimeout(() => emitIntro(room, { sub: 'shuffle_gtr_st', gtrStCount: c.gtrStCount }), at);
        setTimeout(() => emitIntro(room, { sub: 'shuffle_gtr_cars', gtrCarCount: c.gtrCarCount }), carsAt);
        return carsAt - at + shuffleDurationMs(c.gtrCarCount) + SHUFFLE_PAD_MS;
    }

    // Rozdání trati a vlaku z obou balíčků – souběžně s rozdáváním rukou, ať intro
    // neprodlouží. Vlak se rozdá na start; první posun šerifova tahu (pravidla ho udělala
    // už s výběrem poslední postavy) přehraje flushGtrAnim (server/anim.js) až po intru.
    // Vrací délku. Všechno z toho leží lícem nahoru, takže je to veřejné.
    function gtrLayoutBeat(room) {
        const gs = room.gameState, t = gs.gtrTrain;
        if (!t || !gs.gtrStations?.length) return 0;
        const stations = gs.gtrStations.map(s => s.key), cars = (t.cars || []).map(c => c.id);
        emitIntro(room, { sub: 'gtr_layout', stations, loco: t.loco, cars });
        return gtrLayoutTimes(stations.length, cars.length).total;
    }

    // Rozdávání počátečních rukou: odstup mezi kartami jednomu hráči a pauza před dalším.
    // Klient rozestup karet bere z payloadu (`gap`), aby se s časováním serveru nerozešel.
    const DEAL_GAP_MS = 130;
    const DEAL_PLAYER_PAUSE_MS = 150;

    function introStartDeckPhase(room) {
        const gs = room.gameState;
        const n = room.players.length;
        const sheriffIdx = firstPlayerIndex(gs.players);
        const cardOrder = Array.from({ length: n }, (_, k) => (sheriffIdx + k) % n);
        // Plný balíček PŘED rozdáním počátečních rukou. selectCharacter() už ruce
        // rozdal (gs.deck.cards.length je tedy zmenšený) → přičteme rozdané karty zpět,
        // aby balíček rozdávání vizuálně začínal plný (80 karet ve standardní hře).
        const dealtTotal = gs.players.reduce((s, p) => s + (p.hand?.length || 0), 0);
        const deckCount = gs.deck.cards.length + dealtTotal;

        ctx.glog.system(`[INTRO] Deck phase, full deck: ${deckCount} (dealt back: ${dealtTotal})`);

        // Kratky delay pred chars_slide_in aby clients dostali CHARACTER_SELECT room_update
        const slideInStart = 200;
        setTimeout(() => emitIntro(room, { sub: 'chars_slide_in' }), slideInStart);

        // Slide-in postav/životů z okrajů běží na klientu ~ (n-1)*80 + 520 ms.
        // shuffle_deck volá _clearIntroSprites() → musí přijít AŽ PO dokončení slide-inu,
        // jinak by se ještě letící karty zničily a probliklo by to (postavy zmizí).
        const slideInDur = (n - 1) * 80 + 520 + 350; // + buffer na síť/handoff do placedCards
        setTimeout(() => {
            // Hrací balíček jde PRVNÍ: jeho míchání na klientu uklidí sprity slide-inu,
            // ostatní beaty téhož okamžiku si je už nechávají (viz EVENT_DECK_SUB výš).
            // Socket.io drží pořadí zpráv, takže dorazí i v tomhle pořadí.
            emitIntro(room, { sub: 'shuffle_deck', deckCount });

            // Ostatní balíčky se míchají SOUČASNĚ s hracím (každý na svém místě stolu).
            // Balíček vybavení (Zlatá horečka) má jediný beat; balíčky událostí (High Noon,
            // Fistful of Cards, Divoký západ) trojici: šerif sejme vrchní kartu (ukáže se
            // vedle), zbytek zamíchá a odloženou kartu dá vespod. Bez rozšíření je počet 0
            // a beaty se úplně přeskočí. Rozdávat se začne, až doběhne to nejdelší.
            const hnCount = gs.eventDeck?.length || 0;
            const ffCount = gs.ffDeck?.length || 0;
            const wwsCount = gs.wwsDeck?.length || 0;
            const deckShuffleDelay = Math.max(
                shuffleDurationMs(deckCount) + SHUFFLE_PAD_MS,
                gearDeckBeat(room, gearIntroCount(gs), 0),
                gtrDeckBeats(room, gtrIntroCounts(gs), 0),
                eventDeckBeats(room, 'hn', hnCount, 0),
                eventDeckBeats(room, 'ff', ffCount, 0),
                eventDeckBeats(room, 'wws', wwsCount, 0));
            setTimeout(() => {
                emitIntro(room, { sub: 'deal_cards', order: cardOrder });
                const layoutMs = gtrLayoutBeat(room);

                let t = 0;
                cardOrder.forEach((pidx, orderIdx) => {
                    // Počet karet = počáteční ruka dle životů (_baseHealth = 3 nebo 4).
                    // Big Spencer (Divoký západ) je jediná výjimka – 9 životů, 5 karet –
                    // a nese si ji v _startCards (logic/setup.js).
                    const cnt = gs.players[pidx]?._startCards ?? gs.players[pidx]?._baseHealth ?? gs.players[pidx]?.maxHealth ?? 4;
                    const isLast = orderIdx === cardOrder.length - 1;
                    setTimeout(() => {
                        // POŘADÍ: nejdřív soukromě pošli danému hráči ID jeho karet, AŽ POTÉ
                        // broadcast deal_cards_to. Socket.io drží pořadí zpráv na spojení,
                        // takže klient zpracuje myHandCards dřív, než naplánuje let první
                        // karty (jinak by se 1. karta krátce ukázala rubem).
                        const handIds = (gs.players[pidx]?.hand || []).slice(0, cnt).map(c => c.id);
                        const rp = room.players[pidx];
                        const ps = rp && io.sockets.sockets.get(rp.socketId);
                        if (ps) ps.emit('intro_my_cards', { cards: handIds });
                        emitIntro(room, { sub: 'deal_cards_to', toPlayerIdx: pidx, count: cnt, isLast, gap: DEAL_GAP_MS });
                    }, t);
                    t += cnt * DEAL_GAP_MS + DEAL_PLAYER_PAUSE_MS;
                });

                // done až po doletu všech karet + animaci přesunu balíčku na herní pozici
                const doneDelay = Math.max(t + 1100, layoutMs + 200);
                setTimeout(() => {
                    // Konec intra: od teď smí boti hrát herní akce (sundej gate).
                    room._introPlaying = false;
                    emitIntro(room, { sub: 'done' });
                    broadcastRoom(room); // phase=DRAW
                }, doneDelay);
            }, deckShuffleDelay);
        }, slideInStart + slideInDur);
    }

    Object.assign(ctx, {
        emitIntro, emitIntroRole, emitIntroChars,
        runIntroSequence, introStartCharPhase, introStartDeckPhase,
        runNextGameIntro, introKeepResult, introAfterRoles, closeRolePhase,
    });
    return ctx;
};
