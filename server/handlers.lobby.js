// server/handlers.lobby.js — socket handlery pro lobby/místnosti, spectate, chat,
// odpojení. registerLobbyHandlers(socket, ctx, withRoom) – těla byte-identická
// s původním io.on('connection'); helpery se berou z ctx.
const { pendingActor } = require('../core/pending.js');
module.exports = function registerLobbyHandlers(socket, ctx, withRoom) {
    const { rooms, makeRoom, roomPayload, broadcastRoom, broadcastLobbyList,
            findRoomBySocket, leaveRoom, leaveSpectate, disbandRoom, closeRoom, getGameList, startGame, io,
            createBot, removeBot, botSockets, botControl, botRelease } = ctx;

    // Povolený počet hráčů: 3 až 8 (3 a 8 přidává rozšíření Město duchů). Pro počet
    // mimo tabulku vrací rolesForPlayerCount prázdné pole – hra by se rozjela s
    // role === undefined a checkWinCondition by hned vyhlásil „Bandité vyhráli".
    // Klient nabízí jen povolené počty, ale socketem sem může přijít cokoli.
    const MIN_PLAYERS = 3, MAX_PLAYERS = 8;
    function clampPlayerCount(n) {
        const v = Math.floor(Number(n));
        if (!Number.isFinite(v)) return 4;
        return Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, v));
    }

    // Hra jen botů: tvůrce je pouze divák (není mezi players). Po jeho odchodu
    // nemá smysl pokračovat → rozpustíme místnost a uklidíme fake sockety botů.
    function disbandBotGameWatchedBy(socketId) {
        for (const [, r] of rooms) {
            if (r._watcherSocketId !== socketId) continue;
            disbandRoom(r);   // closeRoom uvnitř zruší tick botů i jejich fake sockety
            return true;
        }
        return false;
    }

    // ── LOBBY / ROOM MANAGEMENT ─────────────────────────────────────────────
    socket.on('create_room', ({ name, maxPlayers, playerName, options, token }) => {
        const existing = findRoomBySocket(socket.id);
        if (existing) return;
        leaveSpectate(socket);   // hráč nesmí zůstat divákem jinde (stavy dvou her by se praly)
        // Počet hráčů MUSÍ projít ořezem: pro počet mimo tabulku vrátí rolesForPlayerCount
        // prázdné pole a hra by se rozjela s role === undefined (a hned vyhlásila vítěze).
        const room = makeRoom(name, clampPlayerCount(maxPlayers), socket.id, playerName, options || {}, token || null);
        socket.join(room.id);
        socket.emit('room_joined', { roomId: room.id, myIndex: 0 });
        broadcastRoom(room);
        broadcastLobbyList();
        ctx.glog.system(`${playerName} vytvořil místnost "${name}" (${maxPlayers}P)`, { options });
    });

    // join_error nese { title, hint }: nadpis hlášky (G3) a větu, co s tím – klient ji
    // ukazuje i v liště akcí na S7, kde zůstane až do dalšího pokusu.
    const joinError = (hint) => socket.emit('join_error', { title: 'Do hry se nepodařilo připojit', hint });

    socket.on('join_room', ({ roomId, playerName, token }) => {
        const room = rooms.get(roomId);
        if (!room || (room.phase !== 'lobby' && room.phase !== 'next_lobby')) {
            return joinError('Hra už není dostupná — nejspíš mezitím začala, nebo ji zakladatel zrušil.');
        }
        if (room.players.length >= room.maxPlayers) {
            return joinError('Stůl se mezitím zaplnil. Vyber si ze seznamu jinou hru.');
        }
        if (room.players.some(p => p.name === playerName)) {
            return joinError(`U stolu už sedí hráč se jménem »${playerName}«. Zvol si jiné jméno.`);
        }
        for (const [, r] of rooms) {
            if (r.players.some(p => p.name === playerName && p.socketId !== socket.id && !p.disconnected)) {
                return joinError(`Jméno »${playerName}« právě používá jiný hráč na serveru. Zvol si jiné.`);
            }
        }
        leaveSpectate(socket);   // hráč nesmí zůstat divákem jinde (stavy dvou her by se praly)
        const idx = room.players.length;
        room.players.push({ socketId: socket.id, playerIdx: idx, name: playerName, ready: false, wantsNext: null, wasOriginalSurvivor: false, token: token || null });
        socket.join(room.id);
        socket.emit('room_joined', { roomId, myIndex: idx });
        broadcastRoom(room);
        broadcastLobbyList();
        ctx.glog.system(`${playerName} se připojil do "${room.name}"`);
    });

    socket.on('leave_room', () => {
        const room = findRoomBySocket(socket.id);
        if (!room) return;
        leaveRoom(socket, room);
    });

    // ── RECONNECT ─────────────────────────────────────────────────────────────
    // Návrat hráče, který se během hry odpojil (drží se v room.players jako
    // disconnected, dočasně za něj hraje bot). Identita je token (přežije F5/výpadek),
    // ne socket.id (ten je po reconnectu nový).
    socket.on('rejoin', ({ roomId, token }) => {
        const room = rooms.get(roomId);
        if (!room || !token) return socket.emit('rejoin_failed');
        const p = room.players.find(pl => pl.token === token && pl.disconnected);
        if (!p) return socket.emit('rejoin_failed');
        leaveSpectate(socket);               // návrat na svoje místo → přestaň být divákem jinde
        botRelease(room, p);                 // zruš dočasného bota (před přepojením socketu)
        const oldId = p.socketId;
        p.socketId = socket.id;              // přepoj místo na nový reálný socket
        p.disconnected = false;
        if (room.leaderSocketId === oldId) room.leaderSocketId = socket.id;
        socket.join(room.id);
        socket.emit('room_joined', { roomId, myIndex: p.playerIdx });
        broadcastRoom(room);
        broadcastLobbyList();
        ctx.glog.system(`${p.name} se vrátil do "${room.name}"`);
    });

    // ── BOTI (počítačoví hráči) ───────────────────────────────────────────────
    socket.on('add_bot', () => {
        const room = findRoomBySocket(socket.id);
        if (!room || room.leaderSocketId !== socket.id) return;
        if (room.phase !== 'lobby' && room.phase !== 'next_lobby') return;
        if (room.players.length >= room.maxPlayers) return;
        createBot(room);
        broadcastRoom(room);
        broadcastLobbyList();
    });

    socket.on('remove_bot', ({ socketId } = {}) => {
        const room = findRoomBySocket(socket.id);
        if (!room || room.leaderSocketId !== socket.id) return;
        if (room.phase !== 'lobby' && room.phase !== 'next_lobby') return;
        // Bez socketId odeber posledního bota.
        const target = socketId || [...room.players].reverse().find(p => p.isBot)?.socketId;
        if (target && removeBot(room, target)) {
            broadcastRoom(room);
            broadcastLobbyList();
        }
    });

    socket.on('start_game', () => {
        const room = findRoomBySocket(socket.id);
        if (!room || room.leaderSocketId !== socket.id) return;
        // Druhý klik během čekání na assety: fáze je pořád 'lobby', takže by se bez
        // téhle podmínky přepsal `_assetWaitCb` a zůstal viset druhý timer – hra by
        // se po vypršení limitu nastartovala DVAKRÁT.
        if (room.phase !== 'lobby' || room.assetsWaiting) return;
        // Hra startuje jen s plným stolem (lobby tlačítko zamyká taky, ale klik mohl
        // odejít těsně předtím, než někdo místnost opustil) – stejně jako check_start_next.
        if (room.players.length < room.maxPlayers) return;
        // Se zapnutým rozšířením se počká, až budou mít všichni jeho klíčové textury
        // (art se stahuje líně) – jinak by prvním hráčům problikly placeholdery.
        ctx.whenAssetsReady(room, () => {
            // Pořadí u stolu se losuje AŽ TEĎ, těsně před startem. Kdyby se přeházelo
            // hned po kliknutí, hráči by během čekání na assety viděli, jak se jim
            // seznam v lobby přeskládal pod rukama – pořadí patří až do hry.
            const leader = room.players.find(p => p.socketId === room.leaderSocketId);
            const rest = room.players.filter(p => p.socketId !== room.leaderSocketId);
            for (let i = rest.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [rest[i], rest[j]] = [rest[j], rest[i]];
            }
            room.players = [leader, ...rest].filter(Boolean);
            room.players.forEach((p, i) => { p.playerIdx = i; });
            startGame(room);
            // Zapamatuji prvního hráče první hry pro rotaci (ve hře pro 3 je to pomocník)
            if (room.options?.rotatingSheriff) {
                const firstPlayer = room.gameState.players[room.gameState._firstPlayerIndex()];
                if (firstPlayer) room.lastSheriffName = firstPlayer.name;
            }
            ctx.glog.system(`"${room.name}" startuje – pořadí: ${room.players.map(p => p.name).join(', ')}`);
        });
    });

    // Klient hlásí, že má v cache klíčové textury daného rozšíření (art se stahuje líně).
    // Podle toho se pouští start hry – viz whenAssetsReady v server/lifecycle.js.
    socket.on('expansion_ready', (d) => {
        const room = findRoomBySocket(socket.id) ||
            [...rooms.values()].find(r => r.leaderSocketId === socket.id);
        if (room) ctx.noteAssetsReady(room, socket.id, d && d.exp);
    });

    socket.on('cancel_game', () => {
        const room = findRoomBySocket(socket.id);
        if (!room || room.leaderSocketId !== socket.id) return;
        // Leader dostane go_to_menu, ostatní kicked_from_game
        const leaderSocket = socket;
        room.players.forEach(p => {
            const s = io.sockets.sockets.get(p.socketId);
            if (!s) return;
            s.leave(room.id);
            if (p.socketId === leaderSocket.id) return; // leader zpracujeme zvlášť
            s.emit('kicked_from_game', 'Game leader ukončil hru.');
        });
        io.to(room.id + '_spectators').emit('kicked_from_game', 'Game leader ukončil hru.');
        // POZOR: nestačí rooms.delete – intro sekvence, odložený broadcast i tick botů
        // jsou naplánované timeouty a emitovaly by dál (lídr by se z menu překlopil zpátky
        // do zrušené hry). Všechno zruší closeRoom (server/rooms.js).
        closeRoom(room);
        broadcastLobbyList();
        leaderSocket.emit('go_to_menu');
    });

    // ── SPECTATE ────────────────────────────────────────────────────────────
    socket.on('get_game_list', () => {
        socket.emit('game_list', getGameList());
    });

    socket.on('spectate', ({ roomId }) => {
        const room = rooms.get(roomId);
        if (!room || (room.phase !== 'playing' && room.phase !== 'char_select')) return;
        leaveSpectate(socket);   // přepnutí mezi hrami: ať nekouká do dvou najednou
        socket.join(roomId + '_spectators');
        // Divák vidí jen veřejné informace (viz redactState v server/rooms.js).
        // Nový divák: celá (už odeslaná) kronika, dál mu chodí přírůstky kanálem diváků.
        socket.emit('room_update',
            { ...roomPayload(room, null, !!room.options?.botGame), myIndex: null,
              chronicle: ctx.chronicleFull(room) });
    });

    // Konec sledování. Bez odhlášení z kanálu by divákovi chodily další room_update
    // a klient by ho z menu vracel zpátky do sledované hry.
    socket.on('leave_spectate', () => {
        if (disbandBotGameWatchedBy(socket.id)) { leaveSpectate(socket); socket.emit('go_to_menu'); return; }
        leaveSpectate(socket);
        socket.emit('spectate_left');
    });

    // Spustí hru složenou jen z botů a tvůrce do ní rovnou nechá koukat (spectate).
    socket.on('create_bot_game', ({ count, options } = {}) => {
        if (findRoomBySocket(socket.id)) return;                 // už hraje jako hráč
        for (const [, r] of rooms) if (r._watcherSocketId === socket.id) return; // už kouká
        const n = clampPlayerCount(count);
        const room = makeRoom('🤖 Hra botů', n, socket.id, '🤖 Pozorovatel', { ...(options || {}), botGame: true });
        room.players = [];                  // hra je jen botů – žádný člověk mezi hráči
        room._watcherSocketId = socket.id;  // tvůrce = divák
        for (let i = 0; i < n; i++) createBot(room);
        leaveSpectate(socket);              // ať nekouká zároveň do jiné hry
        socket.join(room.id + '_spectators');
        startGame(room);                    // botGame → přeskočí intro (lifecycle)
        // Hra jen botů: divák vidí všechno, není komu podvádět.
        socket.emit('room_update', { ...roomPayload(room, null, true), myIndex: null,
                                     chronicle: ctx.chronicleFull(room) });
        broadcastLobbyList();
        ctx.glog.system(`Spuštěna hra ${n} botů (divák ${socket.id})`);
    });

    socket.on('go_to_menu', () => {
        if (disbandBotGameWatchedBy(socket.id)) { leaveSpectate(socket); socket.emit('go_to_menu'); return; }
        leaveSpectate(socket);   // i hráč mohl předtím někde koukat – ať mu to menu nepřebíjí
        const room = findRoomBySocket(socket.id);
        if (room) leaveRoom(socket, room);
        socket.emit('go_to_menu');
    });

    socket.on('chat_message', ({ text }) => {
        const room = findRoomBySocket(socket.id);
        if (!room) return;
        // Debug hra: jeden socket ovládá VŠECHNA místa, takže `find` podle socketId vrací
        // pořád první sedadlo – do chatu psal věčně Debug1 a Roubík pokutoval jeho.
        // Kdo právě mluví, se pozná stejně jako u guardu: podle toho, na koho hra čeká
        // (a když na nikoho, podle hráče na tahu).
        const gs = room.gameState;
        const p = gs?.isDebug
            ? room.players[pendingActor(gs)?.idx ?? gs.currentPlayerIndex] || room.players[0]
            : room.players.find(pl => pl.socketId === socket.id);
        // Divoký západ – Roubík: dokud má hráč nezaplacenou pokutu za promluvení, zpráva
        // neprojde vůbec. Bez toho by devíti zprávami za sebou naskládal devět zásahů
        // a zabil se dřív, než by na první stihl kliknout.
        if (p && room.gameState?.gagBlocked?.(p.playerIdx)) return;
        const name = p?.name || 'Divák';
        ctx.emitChat(room, name, text);
        // Kdo promluví, ztrácí 1 život. Zpráva projde normálně (karta mluvení zakazuje
        // pod pokutou, ne úplně) a nic se nepotvrzuje. Divák není hráč, takže ho
        // promluvení nestojí nic.
        // Během pauzy (bug 76) se mluví zadarmo – pauza je od toho, aby se dalo domluvit,
        // a klikaný zásah by stejně nešel odklikat (guard drží všechny herní akce).
        if (p && !room.paused) ctx.applyGagPenalty?.(room, p.playerIdx);
    });

    // Odezva serveru pro debug obrazovku (S16): klient posílá vlastní razítko a měří,
    // za jak dlouho se mu vrátí. Se stavem hry to nemá co dělat, proto je to prázdná ozvěna.
    socket.on('client_ping', (t) => socket.emit('client_pong', t));

    // ── DISCONNECT ───────────────────────────────────────────────────────────
    socket.on('disconnect', () => {
        ctx.glog.system(`socket odpojen: ${socket.id}`);
        if (disbandBotGameWatchedBy(socket.id)) return;
        const room = findRoomBySocket(socket.id);
        if (room) {
            // Debug hra žije jen dokud je otevřené debug okno – po jeho zavření ji smaž
            // (jinak by zůstala viset jako sledovatelná hra, kde se už nic neděje).
            if (room.gameState?.isDebug) {
                disbandRoom(room);
                return;
            }
            if (room.phase === 'lobby' || room.phase === 'next_lobby') {
                leaveRoom(socket, room);
            } else {
                const p = room.players.find(pl => pl.socketId === socket.id);
                if (p) {
                    p.disconnected = true;
                    botControl(room, p);   // dokud je pryč, hraje za něj bot (hra nezamrzne)
                    broadcastRoom(room);
                }
            }
        }
    });
};
