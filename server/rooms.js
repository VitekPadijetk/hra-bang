// server/rooms.js — správa místností: registry (`rooms` Map), lobby/game list,
// broadcast stavu, leave/disband. Factory installRoomService(ctx): dostane
// { io, cardData, GameState }, vlastní `rooms` Map + roomCounter a nainstaluje
// room helpery zpět na ctx. Bez server.listen → testovatelné s fake io.
const { eventActive } = require('../core/highNoon.js');

module.exports = function installRoomService(ctx) {
    const { io, cardData, dodgeCityCardData, vosCardData, GameState } = ctx;
    const { vosReadyCards } = require('../core/valley.js');
    const { adDebugCards } = require('../core/armed.js');

    // Rooms se instaluje jako první v každém ctx. V produkci gamelog (server/gamelog.js)
    // hned potom přepíše ctx.glog reálným loggerem; v testech (fake io bez gamelogu) tu
    // zůstane no-op, takže lifecycle/bots/handlery mohou volat ctx.glog.* bez guardů.
    if (!ctx.glog) ctx.glog = {
        openGame() {}, closeGame() {}, action() {}, reject() {}, rule() {}, snapshot() {},
        system() {}, error() {}, clientLog() {}, actorLabel: () => '',
    };

    // Kronika (veřejný herní log, server/chronicle.js) – broadcast z ní bere přírůstek
    // a swapRoomSeats ji přemapovává, takže patří ke každému ctx s místnostmi.
    require('./chronicle.js')(ctx);

    const rooms = new Map();
    let roomCounter = 1;

    function genId() { return `game${roomCounter++}`; }

    function makeRoom(name, maxPlayers, leaderSocketId, leaderName, options = {}, leaderToken = null) {
        const id = genId();
        const room = {
            id, name, maxPlayers,
            phase: 'lobby',
            leaderSocketId,
            players: [{ socketId: leaderSocketId, playerIdx: 0, name: leaderName, ready: false, wantsNext: null, token: leaderToken }],
            gameState: new GameState(),
            survivorKeepVotes: {},
            options: options,          // noAdvancedCards, singleChar, rotatingSheriff
            lastSheriffName: null,     // pro rotující šerif
            _pendingEmit: null,
        };
        rooms.set(id, room);
        return room;
    }

    // ── Redakce stavu pro jednoho příjemce ──────────────────────────────────────
    // GameState se serializuje celý (nikde není toJSON), takže bez tohohle kroku vidí
    // KAŽDÝ hráč v konzoli role všech, jejich ruce i pořadí balíčku – klient to jen
    // nekreslí. Ořízneme to na to, co daný příjemce vidět má.
    //
    // Veřejné zůstává: šerifova role (zná ji celý stůl), role vyřazených (odhalí se při
    // smrti), odhoz, vyložené karty, zbraně, životy a postavy. `charChoices` se nechává –
    // pendingActor (core/pending.js) podle jejich počtu pozná fázi výběru postav i na
    // klientovi, a nabídka se stejně odhalí volbou.
    //
    // Skrytá karta drží tvar, který klient už zná z optimistického lízání (game.js) a
    // který core/playability.js i core/selection.js umí odmítnout.
    const HIDDEN_CARD = { id: null, _placeholder: true };

    function redactState(gs, viewerIdx, revealAll) {
        // Debug hra: jeden socket ovládá všechna místa, redakce by ji rozbila.
        // Po konci hry jsou role veřejné (výherní obrazovka i statistiky je ukazují).
        if (!gs || gs.isDebug || gs.winner || revealAll) return gs;

        // Divoký západ – Sacagaway: „Všichni hráči hrají s odhalenými kartami v ruce
        // (vyjma svých rolí)." Jediná událost, která sahá do redakce: ruce se nenahrazují
        // placeholdery, VŠECHNO ostatní se skrývá dál (role, pořadí obou balíčků,
        // Clausova odkrytá řada). Platí i pro diváka běžné hry – karta říká
        // „všichni hráči", je to veřejná informace u stolu.
        // Z ruky se přesto pořád bere NÁHODNĚ (FAQ Q17) – pravidla se nemění ani o řádek,
        // odkrytá ruka mění jen to, co je vidět.
        const handsOpen = eventActive(gs, 'SACAGAWAY');
        // Divoký západ – Zuřivá Doroty: „nemá-li poručený hráč jmenovanou kartu, musí
        // ukázat ruku." Je to vedle Sacagaway JEDINÁ další výjimka z redakce, a na rozdíl
        // od ní dočasná a jednomu hráči: zhasne ji server po `dorothyRevealMs()`
        // (server/handlers.characters.js). Skryté zůstává všechno ostatní – role i balíčky.
        const revealIdx = gs._dorothyReveal ? gs._dorothyReveal.playerIdx : null;
        const players = (gs.players || []).map((p, i) => {
            if (i === viewerIdx) return p;
            // Jediným vodítkem je `_roleRevealed` – NE `health <= 0`. Nastaví se při
            // vyřazení (logic/combat.js) a drží roli veřejnou i po návratu do hry: duch
            // (Město duchů) má na svůj tah životy nad nulou, Mrtvý muž (Fistful) se vrací
            // natrvalo. Zpátky na tajnou ji přepne jedině přerozdání rolí – Hřbitov
            // a Helena Zontero (Divoký západ, logic/wildWest.js `_reshuffleRoles`).
            // Kdyby se redakce ptala i na `health <= 0`, role přerozdaná mezi VYŘAZENÝMI
            // hráči by utekla klientovi hned prvním broadcastem po zamíchání.
            // Hra pro 3 (Město duchů): všechny tři role leží od začátku lícem nahoru.
            const roleVisible = gs.mode3p || p.role === 'Sheriff' || !!p._roleRevealed;
            // A Fistful of Cards – Právo západu: vynucená karta se ukáže VEŘEJNĚ hned při
            // líznutí (cinematika law_reveal, viz server/handlers.game.js) a pak leží v ruce
            // jako každá jiná – rubem nahoru. Ve stavu proto zůstat nesmí ani její ID:
            // ruka je samý placeholder, takže by z něj sice nikdo nic nevyčetl, ale
            // ostatní ho k ničemu nepotřebují (klient ho čte jen u sebe).
            return {
                ...p,
                role: roleVisible ? p.role : null,
                hand: (handsOpen || i === revealIdx) ? p.hand : (p.hand || []).map(() => HIDDEN_CARD),
                _lawCardId: null,
                // `_secondChar` (Nová identita) je VEŘEJNÁ – oficiální FAQ High Noonu Q11;
                // klient ji ukazuje vedle zvětšené postavy (_zoomSecondChar, game.js).
            };
        });
        // Z balíčku klient čte jen délku (výška hromádky). Pořadí = příští líznutí.
        const deck = gs.deck
            ? { ...gs.deck, cards: (gs.deck.cards || []).map(() => HIDDEN_CARD),
                // Velká vlaková loupež: balíček vagonů leží lícem dolů, pořadí = příští vagon.
                railcars: (gs.deck.railcars || []).map(() => HIDDEN_CARD) }
            : gs.deck;
        // Totéž platí pro balíčky událostí (High Noon, Fistful of Cards, Divoký západ):
        // klient z nich kreslí jen výšku hromádky, pořadí je pořadí příštích kol. Odkryté
        // karty (eventPile / ffPile / wwsPile) jsou naopak veřejné a zůstávají.
        const hideAll = (arr) => (arr || []).map(() => HIDDEN_CARD);
        // Claus "The Saint" (Fistful): odkrytou řadu vidí jen on – ostatním z ní zbývá
        // počet karet (kreslí se rubem) a `picked` (které sloty jsou už rozdané).
        const clausState = (gs.clausState && viewerIdx !== gs.currentPlayerIndex)
            ? { ...gs.clausState, revealed: hideAll(gs.clausState.revealed) }
            : gs.clausState;
        // Zlatá horečka – Dutch Will: `pendingDutchDiscard.cardIds` jsou ID karet, které
        // si PRÁVĚ LÍZL a drží je v ruce. Klient má `cards.json`, takže z ID pozná kartu
        // přesně – ostatním se proto seznam schová (stejný důvod jako `_lawCardId` výš).
        // Kdo na koho se čeká, zůstává veřejné (pendingActor, štítek „čeká se na…").
        const dutch = (gs.pendingDutchDiscard && gs.pendingDutchDiscard.playerIdx !== viewerIdx)
            ? { ...gs.pendingDutchDiscard, cardIds: [] }
            : gs.pendingDutchDiscard;
        // Zlatá horečka: `gearDeck` je čtvrtá hromádka, jejíž POŘADÍ je tajné – je to
        // příští nabídka obchodu. Zbytek rozšíření je naopak veřejný a zůstává tak, jak
        // je: `gearRow` (obchod leží lícem vzhůru), `gearPile` (odhozené lícem vzhůru)
        // i `player.gear` / `player.nuggets` („pokládejte viditelně před sebe").
        // Karta ve fázi GEAR_MODE (Josh McCloud) je naopak VEŘEJNÁ – leží lícem vzhůru
        // pod balíčkem vybavení, takže `pendingGearMode` se neořezává.
        // Údolí stínů – kolečko voleb (Tornádo, Poker): co si kdo vybral, vidí do odhalení
        // jen on sám (Tornádo „všichni najednou", Poker lícem dolů). Že už volil, zůstává
        // veřejné (položka v `picks` s prázdným seznamem). Vyložené karty Pokeru (`pool`)
        // jsou po odhalení veřejné. Pod Sacagaway se ruce ukazují, volby ne – volba není ruka.
        const vosRound = gs.pendingVosRound
            ? { ...gs.pendingVosRound,
                picks: (gs.pendingVosRound.picks || []).map(pk =>
                    pk.playerIdx === viewerIdx ? pk : { playerIdx: pk.playerIdx, cardIds: [] }) }
            : gs.pendingVosRound;
        // Údolí stínů – okno záchrany (Obětavý skok): KDO kartu drží a smí zachránit, vidí
        // jen on sám (R4) – ostatní poznají jen to, že se čeká. Totéž `declined` (kdo už
        // odmítl – i ten ji drží). Pod Sacagaway je to vidět z odkrytých rukou tak jako tak.
        const save = (gs.pendingSave && gs.pendingSave.saverIdx !== viewerIdx)
            ? { ...gs.pendingSave, saverIdx: null, declined: [] }
            : gs.pendingSave;
        // Údolí stínů – Henry Block: zapsaný pohyb karty (`_henryAnim`) nese i ID karty
        // ukradené z ruky. Posílá ho jen hák před broadcastem (flushHenryMove, server/anim.js),
        // který ho hned vynuluje – tady je to jen pojistka, kdyby se stav odesílal bez něj.
        // Totéž odměna Obětavého skoku z ruky (`_vosSaveAnim`, flushSaveTake).
        return { ...gs, players, deck, clausState, pendingDutchDiscard: dutch, pendingVosRound: vosRound,
                 pendingSave: save,
                 eventDeck: hideAll(gs.eventDeck), ffDeck: hideAll(gs.ffDeck),
                 wwsDeck: hideAll(gs.wwsDeck), gearDeck: hideAll(gs.gearDeck), _henryAnim: null,
                 // Velká vlaková loupež: balíček stanic (lícem dolů) má tajné POŘADÍ – je to
                 // příští řada po konečné. Obsah veřejný je (13 stanic mínus odkryté), klient
                 // ale potřebuje jen počet. Řada stanic a vlak (`gtrStations`, `gtrTrain`)
                 // jsou veřejné. Balíček vagonů (`deck.railcars`) skrývá blok `deck` výš.
                 gtrStationPile: hideAll(gs.gtrStationPile),
                 // Poštovní vůz: ID líznutých karet (leží v ruce) zná jen ten, kdo je líznul.
                 pendingGtrMail: (gs.pendingGtrMail && gs.pendingGtrMail.playerIdx !== viewerIdx && !revealAll)
                     ? { ...gs.pendingGtrMail, cards: gs.pendingGtrMail.cards.map(() => null) } : gs.pendingGtrMail,
                 // Mapa: vrchní karty balíčku vidí jen majitel (pořadí balíčku je tajné
                 // i pod Sacagaway – ta odkrývá ruce, ne balíček).
                 pendingGtrMap: (gs.pendingGtrMap && gs.pendingGtrMap.playerIdx !== viewerIdx)
                     ? { ...gs.pendingGtrMap, cards: gs.pendingGtrMap.cards.map(() => null) } : gs.pendingGtrMap,
                 _vosSaveAnim: null };
    }

    // Katalogy karet (data z cards*.json, ze kterých se staví balíčky) visí na GameState, ale
    // klient je má z vlastních souborů a ze stavu je nečte. Bez vynechání by s KAŽDÝM
    // broadcastem cestovalo ~42 KB navíc. Nový katalog na gs musí přibýt i sem (hlídá test).
    const CATALOG_KEYS = ['cardData', 'dodgeCityCardData', 'highNoonCardData', 'fistfulCardData',
                          'wwsCardData', 'gearCardData', 'vosCardData', 'adCardData', 'gtrData'];

    function roomPayload(room, viewerIdx = null, revealAll = false) {
        const gs = room.gameState;
        // V debugu posíláme klientovi i seznam karet (pro galerii / dávání karet) –
        // včetně karet rozšíření, ať jdou testovat i bez zapnutého balíčku rozšíření.
        const base = gs.isDebug
            ? Object.assign(Object.create(Object.getPrototypeOf(gs)), gs,
                // Údolí stínů jen hotové druhy – karta bez efektu by v ruce jen překážela.
                // Ozbrojení a nebezpeční: hotové druhy + Nebezpečné karty, které už jde
                // vyložit (žetony na stole), i když jejich efekt ještě nefunguje (fáze A0).
                { _cardData: cardData.concat(dodgeCityCardData || [], vosReadyCards(vosCardData),
                                             adDebugCards(ctx.adCardData)) })
            : { ...redactState(gs, viewerIdx, revealAll) };   // kopie – redakce umí vrátit i živé gs
        for (const k of CATALOG_KEYS) delete base[k];
        return {
            roomId: room.id, roomName: room.name, roomPhase: room.phase,
            leaderSocketId: room.leaderSocketId, maxPlayers: room.maxPlayers,
            // Stav hráče místnosti jde všem (kdo je bot, kdo je odpojený, kdo chce hrát další
            // hru – `wantsNext`, S12/S13). Kromě tokenu: podle něj se po výpadku vrací na
            // místo (rejoin), takže kdo by ho znal, převzal by cizí místo, jakmile se odpojí.
            players: room.players.map(({ token, ...p }) => p),
            // Nastavení místnosti (rozšíření…) chodí už z lobby: klient podle něj dotahuje
            // art rozšíření, který se v preloadu nestahuje. gs.options existuje až po setupu.
            options: room.options || {},
            // Čeká se, až budou mít všichni v cache art zapnutého rozšíření (lobby o tom
            // dá vědět, ať se leader nediví, že se po kliknutí na START nic neděje).
            assetsWaiting: !!room.assetsWaiting,
            // Pauza (bug 76) – klient podle ní ukazuje lištu „Hra je pozastavená".
            paused: room.paused || null,
            gameState: base,
        };
    }

    // ── Konec místnosti ─────────────────────────────────────────────────────────
    // Rozpuštění NENÍ jen `rooms.delete`: intro sekvence (server/intro.js), odložený
    // broadcast, tick botů a čekání na assety jsou naplánované
    // timeouty, které si drží referenci na `room` a emitují do socketů dál. Po pouhém
    // smazání z registru tak hráči, kteří jsou už zpátky v menu, dostávali `intro_phase`
    // / `room_update` zrušené hry a klient je z menu překlopil zpátky do ní – „jsem ve
    // hře a zároveň nejsem" (viz cancel_game). closeRoom proto všechno naplánované zruší
    // a označí místnost za mrtvou; emit cesty se ptají přes roomAlive().
    function closeRoom(room) {
        if (!room) return;
        room._closed = true;
        if (room._pendingEmit) { clearTimeout(room._pendingEmit); room._pendingEmit = null; }
        if (room._botTick) { clearTimeout(room._botTick); room._botTick = null; }
        if (room._assetWaitTimer) { clearTimeout(room._assetWaitTimer); room._assetWaitTimer = null; }
        if (room._rolePeekCap) { clearTimeout(room._rolePeekCap); room._rolePeekCap = null; }
        room._rolePeekConfirm = null;
        room._assetWaitCb = null;
        room.assetsWaiting = false;
        room._introPlaying = false;
        room._keepPhase = false;
        // Fake sockety botů patřily téhle hře – bez úklidu by v registru zůstaly navždy.
        if (ctx.botSockets) room.players.forEach(p => { if (p.isBot) ctx.botSockets.delete(p.socketId); });
        ctx.glog.closeGame(room);
        rooms.delete(room.id);
    }

    // Divoký západ – Lady Růže z Texasu: hráči si vyměnili sedadla. Sedadlo je index do
    // `gs.players` a `room.players` drží PŘESNĚ stejné pořadí (`playerIdx === pozice`,
    // viz leaveRoom) – tudy chodí `myIndex` do každého klienta. Prohození ve stavu proto
    // musí mít protějšek tady, jinak by oba hráči po výměně viděli desku očima toho
    // druhého (a guard by jim zahazoval akce).
    //
    // Vedle toho žije na `room` ještě dvojí stav klíčovaný sedadlem: ledger chování
    // (server/ledger.js) a snímek pro hlášky botů. Snímek se nepřemapovává, ale ZAHAZUJE –
    // diff proti němu by po výměně vypadal jako by oba hráči naráz utrpěli zásah a boti
    // by prohlásili hlášku o něčem, co se nestalo. `survivorKeepVotes` se netýká:
    // výměna jde jen ve fázi PLAY, hlasování o postavách běží až po konci hry.
    function swapRoomSeats(room, i, j) {
        if (!room || i === j) return;
        const list = room.players || [];
        if (!list[i] || !list[j]) return;
        const tmp = list[i];
        list[i] = list[j];
        list[j] = tmp;
        list.forEach((p, k) => { p.playerIdx = k; });
        ctx.swapLedgerSeats?.(room, i, j);
        ctx.swapChronicleSeats(room, i, j);
        room._quipSnap = null;
        if (room._quipTurn) {
            const t = room._quipTurn[i];
            room._quipTurn[i] = room._quipTurn[j];
            room._quipTurn[j] = t;
        }
    }

    // Smí se do místnosti ještě emitovat? (viz closeRoom)
    function roomAlive(room) { return !!room && !room._closed && rooms.has(room.id); }

    function broadcastRoom(room) {
        // Rozpuštěná místnost: doběhlý timeout (intro, odložený broadcast, odpočet) už
        // nesmí nikomu poslat stav – adresáti jsou dávno v menu.
        if (!roomAlive(room)) return;
        // Hook PŘED odesláním stavu: pravidla mohla nachystat animaci, která musí dojet
        // dřív, než se stav aplikuje (odkrytí karty High Noon – server/anim.js). Fronta
        // animací na klientu drží pořadí příjmu, takže stačí emitovat před stavem.
        if (typeof ctx.beforeBroadcast === 'function') ctx.beforeBroadcast(room);
        // Kronika: přírůstek od posledního broadcastu (jen tudy – K6, pořadí vůči animacím).
        // Socket bez návaznosti (rejoin, nový hráč) dostane celou kroniku.
        const chron = ctx.chronicleFrame(room);
        room.players.forEach(p => {
            const s = io.sockets.sockets.get(p.socketId);
            if (s) {
                const idx = p.playerIdx;
                s.emit('room_update', { ...roomPayload(room, idx), myIndex: idx,
                                        chronicle: chron ? chron.forSocket(p.socketId) : null });
            }
        });
        // Divák nesedí u stolu, takže vidí jen veřejné informace – jinak by si stačilo
        // otevřít hru ve druhé záložce jako divák a číst spoluhráčům karty. Výjimka je
        // hra jen botů: není komu podvádět a smysl sledování je vidět, co boti drží.
        io.to(room.id + '_spectators').emit('room_update',
            { ...roomPayload(room, null, !!room.options?.botGame), myIndex: null,
              chronicle: chron ? chron.delta : null });
        // Výhra hru vyřadí ze seznamu běžících (getGameList), fáze místnosti se ale nemění,
        // takže by se o tom seznam „Sledovat" i počítadlo v menu dozvěděly až při změně
        // jiné místnosti. Jednou za hru (nová hra = nový gameState).
        const gs = room.gameState;
        if (gs && gs.winner && room._winListed !== gs) {
            room._winListed = gs;
            io.emit('game_list', getGameList());
        }
        // Egress: kompaktní snapshot stavu do logu hry (dedup uvnitř – delayed broadcast nezdvojí).
        ctx.glog.snapshot(room);
        // Hook pro driver botů: po každém ustálení stavu se může probudit bot (server/bots.js).
        if (typeof ctx.afterBroadcast === 'function') ctx.afterBroadcast(room);
    }

    function broadcastRoomDelayed(room, ms = 400) {
        if (!roomAlive(room)) return;
        if (room._pendingEmit) clearTimeout(room._pendingEmit);
        room._pendingEmit = setTimeout(() => {
            room._pendingEmit = null;
            broadcastRoom(room);
        }, ms);
    }

    // Spolu se seznamem čekajících her jde i seznam běžících: hlavní menu z nich ukazuje
    // živé počty ("2 hry čekají na hráče" / "1 hra právě běží", view/menuDom.js).
    function broadcastLobbyList() {
        io.emit('lobby_list', getLobbyList());
        io.emit('game_list', getGameList());
    }

    // Položka seznamu her (S6 Připojit se, S10 Sledovat – view/menuDom.js). Kromě počtů nese
    // to, co hráč potřebuje vědět, NEŽ klikne: kdo hru vede, jestli je navazující a jaká
    // rozšíření se hrají (klíče z options.expansions – popisky zná klient, MENU_EXPANSIONS).
    // Hra botů lídra mezi hráči nemá (tvůrce jen kouká), proto `botGame`.
    function listItem(r) {
        const leader = r.players.find(p => p.socketId === r.leaderSocketId);
        const exps = (r.options && r.options.expansions) || {};
        return {
            id: r.id, name: r.name, maxPlayers: r.maxPlayers,
            playerCount: r.players.length,
            players: r.players.map(p => p.name),
            leader: leader ? leader.name : null,
            next: r.phase === 'next_lobby' || (r.gameNo || 0) > 1,
            expansions: Object.keys(exps).filter(k => exps[k]),
            botGame: !!(r.options && r.options.botGame),
        };
    }

    function getLobbyList() {
        return Array.from(rooms.values())
            .filter(r => r.phase === 'lobby' || r.phase === 'next_lobby')
            .map(listItem);
    }

    function getGameList() {
        return Array.from(rooms.values())
            .filter(r => (r.phase === 'playing' || r.phase === 'char_select') && !r.gameState.winner)
            .map(listItem);
    }

    function findRoomBySocket(socketId) {
        for (const r of rooms.values()) {
            if (r.players.some(p => p.socketId === socketId)) return r;
        }
        return null;
    }

    // Odhlášení diváka ze VŠECH sledovaných kanálů. Divák není v room.players, takže
    // ho leaveRoom ani disconnect-větev nevyhodí – dokud sedí v '<roomId>_spectators',
    // chodí mu dál room_update/card_animation/intro_phase a klient se z menu překlopí
    // zpátky do sledované hry (a při vlastní hře by se mu stavy dvou her praly).
    // Vrací true, pokud nějaký kanál opustil.
    function leaveSpectate(socket) {
        // Reálný socket.io zná svoje kanály (Set) – z toho odejdeme i z kanálů už
        // smazaných místností. Fake sockety (boti/testy) `rooms` nemají → projdeme registr.
        const joined = socket.rooms instanceof Set
            ? [...socket.rooms]
            : Array.from(rooms.keys()).map(id => id + '_spectators');
        let left = false;
        for (const ch of joined) {
            if (typeof ch !== 'string' || !ch.endsWith('_spectators')) continue;
            socket.leave(ch);
            left = true;
        }
        return left;
    }

    function leaveRoom(socket, room) {
        // Debug hra běží celá na jednom socketu (všechny „seaty" mají stejné socketId).
        // Když debug okno odejde, nemá smysl hru držet (nic se v ní už neděje, jen by
        // svítila jako sledovatelná) → zruš ji celou.
        if (room.gameState?.isDebug) {
            closeRoom(room);
            socket.leave(room.id);
            socket.emit('go_to_menu');
            broadcastLobbyList();
            return;
        }
        const idx = room.players.findIndex(p => p.socketId === socket.id);
        if (idx === -1) return;
        const wasLeader = room.leaderSocketId === socket.id;
        room.players.splice(idx, 1);
        room.players.forEach((p, i) => { p.playerIdx = i; });
        socket.leave(room.id);
        socket.emit('go_to_menu');

        if (room.players.length === 0) {
            closeRoom(room);
            broadcastLobbyList();
            return;
        }

        // Pokud leader odchází z probíhající hry (i z obrazovky konce hry, S12/S13), ostatní
        // dostanou kicked obrazovku – další hru bez něj nemá kdo zahájit.
        if (wasLeader && (room.phase === 'playing' || room.phase === 'char_select')) {
            room.players.forEach(p => {
                const s = io.sockets.sockets.get(p.socketId);
                if (s) { s.leave(room.id); s.emit('kicked_from_game', 'Game leader opustil hru.'); }
            });
            io.to(room.id + '_spectators').emit('kicked_from_game', 'Game leader opustil hru.');
            closeRoom(room);
            broadcastLobbyList();
            return;
        }

        // Lídr musí být člověk: bot hru nezahájí, takže by místnost jen visela v seznamu
        // her („zakládá Bot 1") a nikdo by ji nespustil. Bez lidí se rozpouští celá.
        const humans = room.players.filter(p => !p.isBot);
        if (humans.length === 0) {
            closeRoom(room);
            broadcastLobbyList();
            return;
        }
        if (wasLeader) {
            room.leaderSocketId = humans[0].socketId;
            ctx.glog.system(`Nový lídr: ${humans[0].name}`);
        }
        broadcastRoom(room);
        broadcastLobbyList();
    }

    function disbandRoom(room, reason) {
        room.players.forEach(p => {
            const s = io.sockets.sockets.get(p.socketId);
            if (s) {
                s.leave(room.id);
                if (reason) {
                    s.emit('kicked_from_game', reason);
                } else {
                    s.emit('go_to_menu');
                }
            }
        });
        // Divák sedí ve vlastním kanálu (není v room.players), takže se o konci jinak
        // nedozví. Bez `reason` je to řízený odchod toho, kdo hru sledoval (hra jen botů) –
        // ten dostane 'go_to_menu' od svého handleru a hlášku by mu jen přebilo.
        if (reason) io.to(room.id + '_spectators').emit('kicked_from_game', reason);
        closeRoom(room);
        broadcastLobbyList();
    }

    // Jedna zpráva do chatu místnosti (hráči + diváci). Kromě lidského `chat_message`
    // ji používají i hlášky botů (server/bots.js) – ti reálný socket nemají, takže by
    // jinak neměli kudy promluvit. Divoký západ – Roubík se ptá až volajícího: zpráva
    // odejde vždycky, pokutu za ni řeší handler.
    function emitChat(room, name, text) {
        if (!roomAlive(room)) return null;
        const msg = { name, text: String(text).slice(0, 300), ts: Date.now() };
        ctx.glog.system(`[chat ${room.name}] ${name}: ${msg.text}`);
        room.players.forEach(rp => {
            const s = io.sockets.sockets.get(rp.socketId);
            if (s) s.emit('chat_message', msg);
        });
        io.to(room.id + '_spectators').emit('chat_message', msg);
        return msg;
    }

    Object.assign(ctx, {
        rooms, genId, makeRoom, roomPayload, broadcastRoom, broadcastRoomDelayed,
        broadcastLobbyList, getLobbyList, getGameList, findRoomBySocket,
        leaveRoom, leaveSpectate, disbandRoom, closeRoom, roomAlive, emitChat,
        swapRoomSeats,
    });
    return ctx;
};
