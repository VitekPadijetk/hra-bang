// server/lifecycle.js — start hry a další hry: setup GameState, rotující šerif,
// přeskočení intra pro debug/singleChar/přeživší, spuštění intro sekvence.
// Factory installLifecycle(ctx): bere { cardData, GameState, broadcastRoom,
// broadcastLobbyList, emitIntro, runIntroSequence } z ctx. Bez listenu.
module.exports = function installLifecycle(ctx) {
    const { cardData, dodgeCityCardData, highNoonCardData, fistfulCardData, wwsCardData, gearCardData, vosCardData, adCardData, gtrData, GameState, broadcastRoom, broadcastLobbyList, emitIntro, runIntroSequence } = ctx;
    // Sink událostí (serverový log + kronika). Instaluje ho rooms.js; ctx bez místností
    // (testy lifecycle) si ho doinstaluje tady.
    if (!ctx.attachRuleSink) require('./chronicle.js')(ctx);

    // ── Čekání na assety rozšíření ──────────────────────────────────────────
    // Art rozšíření se stahuje líně (game.js loadExpansionAssets), takže hráč, který
    // se připojil na poslední chvíli, ho ještě nemusí mít v cache. Klient hlásí
    // `expansion_ready`, jakmile má klíčové textury (rub balíčku a Pravé poledne);
    // start hry na ně počká, ať nikomu neproblikne balíček z placeholderu. Po vypršení
    // limitu se hra spustí i tak – radši placeholder než zaseknuté lobby.
    const ASSET_WAIT_MS = 12000;

    function enabledExpansions(room) {
        const exps = (room.options && room.options.expansions) || {};
        return Object.keys(exps).filter(k => exps[k]);
    }

    // Kdo musí mít assety: lidští hráči (boti nekreslí) + leader (u hry botů je to divák).
    function assetWaiters(room) {
        const ids = room.players.filter(p => !p.isBot).map(p => p.socketId);
        if (room.leaderSocketId && !ids.includes(room.leaderSocketId)) ids.push(room.leaderSocketId);
        return ids;
    }

    function assetsReady(room) {
        const need = enabledExpansions(room);
        if (!need.length) return true;
        const ready = room._assetsReady || {};
        return assetWaiters(room).every(sid => need.every(exp => ready[sid] && ready[sid].has(exp)));
    }

    function finishAssetWait(room) {
        if (room._assetWaitTimer) { clearTimeout(room._assetWaitTimer); room._assetWaitTimer = null; }
        const cb = room._assetWaitCb;
        room._assetWaitCb = null;
        room.assetsWaiting = false;
        if (cb) cb();
    }

    function whenAssetsReady(room, cb) {
        if (assetsReady(room)) { cb(); return; }
        room._assetWaitCb = cb;
        room.assetsWaiting = true;
        ctx.glog.system(`"${room.name}" čeká na assety rozšíření (${enabledExpansions(room).join(', ')})`);
        broadcastRoom(room);
        room._assetWaitTimer = setTimeout(() => {
            ctx.glog.system(`"${room.name}" – čekání na assety vypršelo, startuje se`);
            finishAssetWait(room);
        }, ASSET_WAIT_MS);
    }

    // Volá handler `expansion_ready` (server/handlers.lobby.js).
    function noteAssetsReady(room, socketId, exp) {
        if (!room || !socketId || !exp) return;
        const m = room._assetsReady = room._assetsReady || {};
        (m[socketId] = m[socketId] || new Set()).add(exp);
        if (room._assetWaitCb && assetsReady(room)) finishAssetWait(room);
    }

    function startGame(room) {
        room.paused = null;   // pauza (bug 76) nepřechází do nové hry
        const gs = room.gameState;
        gs.cardData = cardData;
        gs.dodgeCityCardData = dodgeCityCardData;
        gs.highNoonCardData = highNoonCardData;
        gs.fistfulCardData = fistfulCardData;
        gs.wwsCardData = wwsCardData;
        gs.vosCardData = vosCardData;
        gs.adCardData = adCardData;
        gs.gtrData = gtrData;
        gs.gearCardData = gearCardData;
        // Log hry otevři a napoj sink JEŠTĚ PŘED setupem, ať se zachytí i výběr rolí/postav.
        ctx.glog.openGame(room);
        ctx.attachRuleSink(room, gs);   // serverový log + kronika (server/chronicle.js)
        const names = room.players.map(p => p.name);
        gs.setupGame(room.maxPlayers, names, room.options || {});
        gs.logEvent('gamestart', {
            players: gs.players.map(p => ({ n: p.name, role: p.role, ch: p.character || null, hp: p.health })),
            opts: room.options || {},
            deck: gs.deck.cards.map(c => c.name),
        });
        ctx.initLedger?.(room);   // nová hra → čistý ledger chování (dedukce rolí boty)
        room.gameNo = (room.gameNo || 0) + 1;   // seznam her: 2. a další = „navazující hra“
        room.phase = 'char_select';
        // Boti po startu hry chvíli počkají; intro flag řídí, kdy smí začít hrát (viz server/bots.js).
        room._botStartupSettle = true;
        room._introPlaying = false;
        room._introKeepers = null;   // klasická hra: postavu si nikdo „nenechává"
        room._keepPhase = false;
        room._keepSettled = false;   // tempo botů u „nechám si postavu?" (server/bots.js)
        broadcastLobbyList();
        // debug, singleChar nebo hra jen botů: preskocime intro
        if (gs.isDebug || room.options?.singleChar || room.options?.botGame) {
            if (room.options?.singleChar) {
                gs.autoSelectAllCharacters();
                if (gs.phase !== 'CHARACTER_SELECT') room.phase = 'playing';
            }
            broadcastRoom(room);
            return;
        }
        // broadcastRoom posle room_update s roomPhase='char_select' -> klient prerenderuje z lobby na intro
        broadcastRoom(room);
        // Intro běží: boti nehrají herní akce (líznutí/karty) dokud nepřijde 'done' (intro.js).
        room._introPlaying = true;
        // intro_phase 'init' musi prijet AZ PO room_update (jinak roomPhase stale 'lobby')
        setTimeout(() => {
            // hnCount: balíček událostí (High Noon) leží na stole od začátku intra.
            // charCount: na stole leží CELÝ balíček postav (základ 16, s Dodge City 31) –
            // zamíchá se celý a nerozdaný zbytek pak odletí (view/intro.js).
            let _charCount = room.players.length * 2;
            try { _charCount = gs._characterPool(gs.options || {}).length || _charCount; } catch (e) {}
            emitIntro(room, { sub: 'init', playerCount: room.players.length,
                              charCount: _charCount,
                              hnCount: gs.eventDeck?.length || 0,
                              ffCount: gs.ffDeck?.length || 0,
                              wwsCount: gs.wwsDeck?.length || 0,
                              // Zlatá horečka: balíček vybavení (bez obchodu – ten leží v okně).
                              gearCount: (gs.gearDeck?.length || 0) + (gs.gearPile?.length || 0),
                              // Velká vlaková loupež: celé balíčky stanic a vagonů (jako
                              // gtrIntroCounts v server/intro.js – beaty shuffle_gtr_*).
                              gtrStCount: gs.gtrTrain ? (gs.gtrStationPile?.length || 0) + (gs.gtrStations?.length || 0) : 0,
                              gtrCarCount: gs.gtrTrain ? (gs.deck?.railcars?.length || 0) + (gs.gtrTrain.cars?.length || 0) : 0 });
            runIntroSequence(room);
        }, 50);
    }

    function startNextGame(room) {
        room.paused = null;
        const gs = room.gameState;
        const playerNames = room.players.map(p => p.name);
        const prevSurvivorChars = {};
        const prevSurvivorHealth = {};
        room.players.forEach((rp, i) => {
            if (!rp.wasOriginalSurvivor) return;
            const gsPlayer = gs.players.find(p => p.name === rp.name);
            // High Noon – Město duchů: duch je „ve hře" (isInPlay) jen po dobu svého tahu,
            // pořád je to ale VYŘAZENÝ hráč. Skončí-li hra zrovna v jeho tahu, přeživší
            // není a postavu si do navazující hry nenechává – i kdyby si během tahu
            // naléčil životy (Pivo, Čutora), takže samo `health > 0` nestačí.
            if (gsPlayer && gsPlayer.health > 0 && !gsPlayer._ghost) {
                prevSurvivorChars[i] = gsPlayer.character;
                prevSurvivorHealth[i] = gsPlayer.health;
            }
        });

        // Rotující šerif: najdeme jméno hráče napravo od současného šerifa
        let nextSheriffName = null;
        if (room.options?.rotatingSheriff) {
            const currentSheriffName = room.lastSheriffName;
            if (currentSheriffName) {
                const names = room.players.map(p => p.name);
                const sheriffIdx = names.indexOf(currentSheriffName);
                if (sheriffIdx !== -1) {
                    // Posouvá se DOPRAVA (tedy na hráče s vyšším indexem, konec → začátek)
                    const nextIdx = (sheriffIdx + 1) % names.length;
                    nextSheriffName = names[nextIdx];
                    ctx.glog.system(`Rotující šerif: ${currentSheriffName} → ${nextSheriffName}`);
                }
            }
            // Zapamatujeme si budoucího šerifa pro příští rotaci
            room.lastSheriffName = nextSheriffName || null;
        }

        room.gameState = new GameState();
        room.gameState.cardData = cardData;
        room.gameState.dodgeCityCardData = dodgeCityCardData;
        room.gameState.highNoonCardData = highNoonCardData;
        room.gameState.fistfulCardData = fistfulCardData;
        room.gameState.wwsCardData = wwsCardData;
        room.gameState.vosCardData = vosCardData;
        room.gameState.adCardData = adCardData;
        room.gameState.gtrData = gtrData;
        room.gameState.gearCardData = gearCardData;
        // Nová hra ve stejné místnosti → nový log (openGame zavře předchozí) + sink před setupem.
        ctx.glog.openGame(room);
        ctx.attachRuleSink(room, room.gameState);   // serverový log + kronika
        room.gameState.setupNextGame(playerNames, prevSurvivorChars, room.options || {}, nextSheriffName, prevSurvivorHealth);
        room.gameState.logEvent('gamestart', {
            players: room.gameState.players.map(p => ({ n: p.name, role: p.role, ch: p.character || null, hp: p.health })),
            opts: room.options || {},
            deck: room.gameState.deck.cards.map(c => c.name),
        });
        ctx.initLedger?.(room);   // další hra → čistý ledger chování
        room.survivorKeepVotes = {};
        room.players.forEach(p => { p.wantsNext = null; p.wasOriginalSurvivor = false; });
        room.gameNo = (room.gameNo || 0) + 1;
        room.phase = 'char_select';
        // Místnost odchází ze seznamu S6 (lobby další hry) a hra přibývá do S10.
        broadcastLobbyList();
        // Boti po startu hry chvíli počkají; intro flag řídí, kdy smí začít hrát (viz server/bots.js).
        room._botStartupSettle = true;
        room._introPlaying = false;
        room._keepSettled = false;   // tempo botů u „nechám si postavu?" (server/bots.js)

        // singleChar: přeskočíme výběr pro hráče bez survivora
        if (room.options?.singleChar) {
            room.gameState.autoSelectAllCharacters();
            if (room.gameState.phase !== 'CHARACTER_SELECT') room.phase = 'playing';
        }

        // Zapamatuji prvního hráče pro příští rotaci (pokud rotující šerif zapnut). Ve hře
        // pro 3 (Město duchů) šerif není, rotuje se pomocník – proto _firstPlayerIndex.
        if (room.options?.rotatingSheriff) {
            const firstPlayer = room.gameState.players[room.gameState._firstPlayerIndex()];
            if (firstPlayer) room.lastSheriffName = firstPlayer.name;
        }

        // debug/singleChar/botGame: intro se přeskakuje (klasická obrazovka výběru).
        if (room.gameState.isDebug || room.options?.singleChar || room.options?.botGame) {
            broadcastRoom(room);
            return;
        }
        broadcastRoom(room);
        // Intro běží: boti nehrají herní akce (líznutí/karty) dokud nepřijde 'done' (intro.js).
        room._introPlaying = true;
        // Navazující hra má vlastní úvod: balíčky na stole, přeživší s postavami,
        // rozhodnutí „nechám si ji?" a teprve pak klasické rozdání rolí (viz intro.js).
        setTimeout(() => ctx.runNextGameIntro(room), 50);
    }

    Object.assign(ctx, { startGame, startNextGame, whenAssetsReady, noteAssetsReady });
    return ctx;
};
