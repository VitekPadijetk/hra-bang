const { test } = require('node:test');
const assert = require('node:assert/strict');
const { GameState } = require('../logic.js');
const installRoomService = require('../server/rooms.js');

// ── Minimalistický mock socket.io ──────────────────────────────────────────────
function mkIo() {
    const sockets = new Map();        // socketId -> fakeSocket
    const emits = [];                 // záznam všech emitů pro asserty
    const io = {
        sockets: { sockets },
        emit(ev, payload) { emits.push({ scope: 'io', ev, payload }); },
        to(roomKey) {
            return { emit(ev, payload) { emits.push({ scope: 'to:' + roomKey, ev, payload }); } };
        },
        _emits: emits,
    };
    function addSocket(id) {
        const s = {
            id,
            joined: [], left: [], rooms: new Set([id]),   // rooms = jako reálný socket.io
            emit(ev, payload) { emits.push({ scope: 'socket:' + id, ev, payload }); },
            join(r) { s.joined.push(r); s.rooms.add(r); },
            leave(r) { s.left.push(r); s.rooms.delete(r); },
        };
        sockets.set(id, s);
        return s;
    }
    return { io, addSocket, emits };
}

function setup() {
    const { io, addSocket, emits } = mkIo();
    const ctx = { io, cardData: [], GameState };
    installRoomService(ctx);
    return { ctx, io, addSocket, emits };
}

test('makeRoom vytvoří místnost s lídrem a uloží ji do rooms', () => {
    const { ctx, addSocket } = setup();
    addSocket('s1');
    const room = ctx.makeRoom('Stůl', 4, 's1', 'Alice', { singleChar: true });
    assert.equal(room.maxPlayers, 4);
    assert.equal(room.phase, 'lobby');
    assert.equal(room.players.length, 1);
    assert.equal(room.players[0].name, 'Alice');
    assert.equal(room.options.singleChar, true);
    assert.ok(room.gameState instanceof GameState);
    assert.equal(ctx.rooms.size, 1);
    assert.equal(ctx.rooms.get(room.id), room);
});

test('getLobbyList vrací jen lobby/next_lobby místnosti', () => {
    const { ctx, addSocket } = setup();
    addSocket('s1'); addSocket('s2');
    const a = ctx.makeRoom('A', 4, 's1', 'Alice', {});
    const b = ctx.makeRoom('B', 4, 's2', 'Bob', {});
    b.phase = 'playing';
    const list = ctx.getLobbyList();
    assert.equal(list.length, 1);
    assert.equal(list[0].name, 'A');
    assert.equal(list[0].playerCount, 1);
});

test('getGameList vrací běžící hry bez vítěze', () => {
    const { ctx, addSocket } = setup();
    addSocket('s1'); addSocket('s2');
    const a = ctx.makeRoom('A', 4, 's1', 'Alice', {}); a.phase = 'playing';
    const b = ctx.makeRoom('B', 4, 's2', 'Bob', {}); b.phase = 'playing'; b.gameState.winner = 'Zákon vyhrál!';
    const list = ctx.getGameList();
    assert.equal(list.length, 1);
    assert.equal(list[0].name, 'A');
});

test('položka seznamu nese lídra, navazující hru a zapnutá rozšíření', () => {
    const { ctx, addSocket } = setup();
    addSocket('s1'); addSocket('s2');
    const a = ctx.makeRoom('A', 4, 's1', 'Alice', { expansions: { dodge_city: true, high_noon: false, fistful: true } });
    a.players.push({ socketId: 's2', playerIdx: 1, name: 'Bob' });
    const [it] = ctx.getLobbyList();
    assert.equal(it.leader, 'Alice');
    assert.equal(it.next, false);
    assert.deepEqual(it.expansions, ['dodge_city', 'fistful']);
    assert.equal(it.botGame, false);
    assert.deepEqual(it.players, ['Alice', 'Bob']);

    a.leaderSocketId = 's2';
    a.phase = 'next_lobby';
    const [it2] = ctx.getLobbyList();
    assert.equal(it2.leader, 'Bob');
    assert.equal(it2.next, true);
});

test('běžící navazující hra je v seznamu označená, hra botů nemá lídra mezi hráči', () => {
    const { ctx, addSocket } = setup();
    addSocket('s1'); addSocket('w');
    const a = ctx.makeRoom('A', 4, 's1', 'Alice', {}); a.phase = 'playing'; a.gameNo = 2;
    const b = ctx.makeRoom('Boti', 3, 'w', 'Pozorovatel', { botGame: true }); b.phase = 'playing';
    b.players = [{ socketId: 'bot:1', playerIdx: 0, name: '🤖 Bot 1', isBot: true }];
    const [ga, gb] = ctx.getGameList();
    assert.equal(ga.next, true);
    assert.equal(ga.leader, 'Alice');
    assert.equal(gb.botGame, true);
    assert.equal(gb.leader, null);
    assert.deepEqual(gb.expansions, []);
});

test('výhra rozešle game_list všem – jednou za hru', () => {
    const { ctx, addSocket, emits } = setup();
    addSocket('s1');
    const a = ctx.makeRoom('A', 4, 's1', 'Alice', {}); a.phase = 'playing';
    const lists = () => emits.filter(e => e.scope === 'io' && e.ev === 'game_list');
    ctx.broadcastRoom(a);
    assert.equal(lists().length, 0);
    a.gameState.winner = 'Zákon vyhrál!';
    ctx.broadcastRoom(a);
    ctx.broadcastRoom(a);
    assert.equal(lists().length, 1);
    assert.deepEqual(lists()[0].payload, []);
    // Navazující hra = nový gameState → její výhra se ohlásí znovu.
    a.gameState = new GameState();
    a.gameState.winner = 'Bandité vyhráli!';
    ctx.broadcastRoom(a);
    assert.equal(lists().length, 2);
});

test('findRoomBySocket najde místnost podle socketId hráče', () => {
    const { ctx, addSocket } = setup();
    addSocket('s1');
    const room = ctx.makeRoom('A', 4, 's1', 'Alice', {});
    assert.equal(ctx.findRoomBySocket('s1'), room);
    assert.equal(ctx.findRoomBySocket('neznámý'), null);
});

test('broadcastRoom pošle room_update všem hráčům i divákům', () => {
    const { ctx, addSocket, emits } = setup();
    addSocket('s1');
    const room = ctx.makeRoom('A', 4, 's1', 'Alice', {});
    ctx.broadcastRoom(room);
    const toPlayer = emits.filter(e => e.scope === 'socket:s1' && e.ev === 'room_update');
    const toSpec = emits.filter(e => e.scope === 'to:' + room.id + '_spectators' && e.ev === 'room_update');
    assert.equal(toPlayer.length, 1);
    assert.equal(toPlayer[0].payload.myIndex, 0);
    assert.equal(toSpec.length, 1);
    assert.equal(toSpec[0].payload.myIndex, null);
});

test('leaveRoom odebere posledního hráče a smaže místnost', () => {
    const { ctx, addSocket } = setup();
    const s1 = addSocket('s1');
    const room = ctx.makeRoom('A', 4, 's1', 'Alice', {});
    ctx.leaveRoom(s1, room);
    assert.equal(ctx.rooms.size, 0);
    assert.ok(s1.left.includes(room.id));
});

test('leaveSpectate opustí kanály diváka, ale ne vlastní místnost', () => {
    const { ctx, addSocket } = setup();
    const s = addSocket('s1');
    const room = ctx.makeRoom('A', 4, 's1', 'Alice', {});
    s.join(room.id);                       // hráč
    s.join('game9_spectators');            // a zároveň divák jinde
    assert.equal(ctx.leaveSpectate(s), true);
    assert.deepEqual(s.left, ['game9_spectators']);
    assert.ok(s.rooms.has(room.id), 'vlastní místnost zůstává');
});

test('leaveSpectate bez sledované hry nic nedělá', () => {
    const { ctx, addSocket } = setup();
    const s = addSocket('s1');
    s.join(ctx.makeRoom('A', 4, 's1', 'Alice', {}).id);
    assert.equal(ctx.leaveSpectate(s), false);
    assert.deepEqual(s.left, []);
});

test('leaveRoom přepíše lídra při odchodu lídra (zůstávají hráči)', () => {
    const { ctx, addSocket } = setup();
    const s1 = addSocket('s1'); addSocket('s2');
    const room = ctx.makeRoom('A', 4, 's1', 'Alice', {});
    room.players.push({ socketId: 's2', playerIdx: 1, name: 'Bob', ready: false, wantsNext: null });
    ctx.leaveRoom(s1, room);
    assert.equal(ctx.rooms.size, 1);
    assert.equal(room.players.length, 1);
    assert.equal(room.leaderSocketId, 's2');
    assert.equal(room.players[0].playerIdx, 0);
});

test('leaveRoom: lídrem se po odchodu stane první ČLOVĚK, ne bot', () => {
    const { ctx, addSocket } = setup();
    const s1 = addSocket('s1'); addSocket('s2');
    const room = ctx.makeRoom('A', 5, 's1', 'Alice', {});
    room.players.push({ socketId: 'bot:1', playerIdx: 1, name: '🤖 Bot 1', isBot: true });
    room.players.push({ socketId: 's2', playerIdx: 2, name: 'Bob' });
    ctx.leaveRoom(s1, room);
    assert.equal(room.leaderSocketId, 's2');
    assert.equal(ctx.getLobbyList()[0].leader, 'Bob');
});

test('leaveRoom: když u stolu zbydou jen boti, místnost se rozpustí', () => {
    const { ctx, addSocket, emits } = setup();
    const s1 = addSocket('s1');
    const room = ctx.makeRoom('A', 4, 's1', 'Alice', {});
    room.players.push({ socketId: 'bot:1', playerIdx: 1, name: '🤖 Bot 1', isBot: true });
    ctx.leaveRoom(s1, room);
    assert.equal(ctx.rooms.size, 0);
    const last = emits.filter(e => e.ev === 'lobby_list').pop();
    assert.deepEqual(last.payload, []);
});

// ── Redakce stavu (skryté informace) ───────────────────────────────────────────
// GameState se serializuje celý, takže bez redakce vidí každý hráč v konzoli role
// všech, jejich ruce i pořadí balíčku. Tyhle testy hlídají, co komu smí odejít.

function mkPlaying(ctx, opts = {}) {
    const room = ctx.makeRoom('A', 4, 's1', 'Alice', opts);
    room.players.push({ socketId: 's2', playerIdx: 1, name: 'Bob', ready: false, wantsNext: null });
    room.players.push({ socketId: 's3', playerIdx: 2, name: 'Cyril', ready: false, wantsNext: null });
    const gs = room.gameState;
    gs.players = [
        { name: 'Alice', role: 'Outlaw',   health: 3, hand: [{ id: 1, name: 'Bang!' }, { id: 2, name: 'Pivo' }] },
        { name: 'Bob',   role: 'Sheriff',  health: 5, hand: [{ id: 3, name: 'Vedle!' }] },
        { name: 'Cyril', role: 'Renegade', health: 4, hand: [{ id: 4, name: 'Barel' }, { id: 5, name: 'Duel' }] },
    ];
    gs.deck = { cards: [{ id: 6, name: 'Dynamit' }, { id: 7, name: 'Mustang' }], discardPile: [{ id: 8, name: 'Saloon' }] };
    return room;
}

function payloadFor(emits, socketId) {
    const e = emits.filter(x => x.scope === 'socket:' + socketId && x.ev === 'room_update').pop();
    return e && e.payload.gameState;
}

test('redakce: hráč vidí svoji roli a šerifovu, ostatní ne', () => {
    const { ctx, addSocket, emits } = setup();
    ['s1', 's2', 's3'].forEach(addSocket);
    const room = mkPlaying(ctx);
    ctx.broadcastRoom(room);
    const gsA = payloadFor(emits, 's1');   // Alice = index 0
    assert.equal(gsA.players[0].role, 'Outlaw', 'svoji roli vidí');
    assert.equal(gsA.players[1].role, 'Sheriff', 'šerif je veřejný');
    assert.equal(gsA.players[2].role, null, 'roli soupeře nevidí');
});

// Hra pro 3 (Město duchů): všechny tři role leží lícem nahoru, redakce je tedy neschovává.
test('redakce: ve hře pro 3 jsou role veřejné', () => {
    const { ctx, addSocket, emits } = setup();
    ['s1', 's2', 's3'].forEach(addSocket);
    const room = mkPlaying(ctx);
    room.gameState.mode3p = true;
    room.gameState.players = [
        { name: 'Alice', role: 'Deputy',   health: 4, hand: [{ id: 1, name: 'Bang!' }] },
        { name: 'Bob',   role: 'Outlaw',   health: 4, hand: [{ id: 3, name: 'Vedle!' }] },
        { name: 'Cyril', role: 'Renegade', health: 4, hand: [{ id: 4, name: 'Barel' }] },
    ];
    ctx.broadcastRoom(room);
    const gsA = payloadFor(emits, 's1');
    assert.deepEqual(gsA.players.map(p => p.role), ['Deputy', 'Outlaw', 'Renegade']);
    // ruce zůstávají skryté i tak – odkryté jsou jen role
    assert.equal(gsA.players[1].hand[0].name, undefined);
    assert.equal(gsA.players[1].hand[0]._placeholder, true);
});

test('redakce: ruce soupeřů jsou zástupné karty se správným počtem', () => {
    const { ctx, addSocket, emits } = setup();
    ['s1', 's2', 's3'].forEach(addSocket);
    const room = mkPlaying(ctx);
    ctx.broadcastRoom(room);
    const gsA = payloadFor(emits, 's1');
    assert.deepEqual(gsA.players[0].hand.map(c => c.name), ['Bang!', 'Pivo'], 'svoji ruku vidí celou');
    assert.equal(gsA.players[2].hand.length, 2, 'počet karet soupeře zůstává');
    assert.ok(gsA.players[2].hand.every(c => c._placeholder && c.id === null), 'ale bez identity');
});

// A Fistful of Cards – Právo západu: vynucená karta se ukáže veřejně už při líznutí
// (cinematika law_reveal), v ruce pak leží rubem nahoru jako každá jiná – ve stavu
// ostatních po ní nesmí zbýt ani ID.
test('redakce: vynucená karta Práva západu leží v cizí ruce zakrytá', () => {
    const { ctx, addSocket, emits } = setup();
    ['s1', 's2', 's3'].forEach(addSocket);
    const room = mkPlaying(ctx);
    room.gameState.currentPlayerIndex = 2;
    room.gameState.players[2]._lawCardId = 5;      // Duel v ruce Cyrila
    ctx.broadcastRoom(room);
    const gsA = payloadFor(emits, 's1');
    assert.equal(gsA.players[2].hand.length, 2, 'počet karet se nemění');
    assert.ok(gsA.players[2].hand.every(c => c._placeholder), 'celá ruka zůstává tajná');
    assert.equal(gsA.players[2]._lawCardId, null, 'ani ID vynucené karty ven nejde');
    // Majitel ji ve své ruce vidí normálně.
    assert.equal(payloadFor(emits, 's3').players[2].hand[1].name, 'Duel');
    assert.equal(payloadFor(emits, 's3').players[2]._lawCardId, 5);
});

// Zlatá horečka – Dutch Will: seznam právě líznutých karet je stejně citlivý jako ID
// vynucené karty výš. Klient má cards.json, takže by z ID poznal kartu přesně.
test('redakce: které karty Dutch Will líznul, vidí jen on', () => {
    const { ctx, addSocket, emits } = setup();
    ['s1', 's2', 's3'].forEach(addSocket);
    const room = mkPlaying(ctx);
    room.gameState.phase = 'DUTCH_DISCARD';
    room.gameState.pendingDutchDiscard = { playerIdx: 2, cardIds: [5, 6] };
    ctx.broadcastRoom(room);
    assert.deepEqual(payloadFor(emits, 's1').pendingDutchDiscard,
                     { playerIdx: 2, cardIds: [] }, 'cizím zbude jen to, na koho se čeká');
    assert.deepEqual(payloadFor(emits, 's3').pendingDutchDiscard.cardIds, [5, 6]);
});

// Údolí stínů – Tornádo / Poker: volby se nikam nepřesouvají, dokud nevolili všichni,
// a do té doby je vidí jen jejich vlastník („všichni najednou", karta lícem dolů).
test('redakce: co si kdo vybral v kolečku Tornáda/Pokeru, vidí jen on', () => {
    const { ctx, addSocket, emits } = setup();
    ['s1', 's2', 's3'].forEach(addSocket);
    const room = mkPlaying(ctx);
    room.gameState.phase = 'POKER_PICK';
    room.gameState.pendingVosRound = { kind: 'POKER', byIdx: 0, queue: [2], playerIdx: 2,
                                       picks: [{ playerIdx: 1, cardIds: [7] }] };
    ctx.broadcastRoom(room);
    assert.deepEqual(payloadFor(emits, 's1').pendingVosRound.picks,
                     [{ playerIdx: 1, cardIds: [] }], 'cizím zbude jen to, že už volil');
    assert.deepEqual(payloadFor(emits, 's3').pendingVosRound.picks, [{ playerIdx: 1, cardIds: [] }]);
    assert.deepEqual(payloadFor(emits, 's2').pendingVosRound.picks[0].cardIds, [7]);
    assert.deepEqual(room.gameState.pendingVosRound.picks[0].cardIds, [7], 'skutečný stav se nezměnil');
});

test('redakce: z balíčku zbude jen počet, odhoz zůstává veřejný', () => {
    const { ctx, addSocket, emits } = setup();
    ['s1', 's2', 's3'].forEach(addSocket);
    const room = mkPlaying(ctx);
    ctx.broadcastRoom(room);
    const gsA = payloadFor(emits, 's1');
    assert.equal(gsA.deck.cards.length, 2, 'výška hromádky sedí');
    assert.ok(gsA.deck.cards.every(c => c._placeholder), 'příští líznutí nejsou vidět');
    assert.deepEqual(gsA.deck.discardPile.map(c => c.name), ['Saloon'], 'odhoz je veřejný');
    assert.equal(room.gameState.deck.cards[0].name, 'Dynamit', 'skutečný stav se nezměnil');
});

// A Fistful of Cards – Opuštěný důl: `_mineTurn` je JEDINÉ, podle čeho klient pozná, že
// se v tomhle tahu líže z odhozu (minePhase1Pos, klikatelná hromádka ve fázi 1). Redakce
// ho tedy musí propustit – a redakce dolu zároveň sedí sama od sebe: dobírací balíček
// zůstává skrytý a `discardPile` (odkud se ve fázi 1 líže) veřejný, což je přesně pointa
// karty.
test('redakce: aktivní Opuštěný důl (_mineTurn) se ke klientovi dostane', () => {
    const { ctx, addSocket, emits } = setup();
    ['s1', 's2', 's3'].forEach(addSocket);
    const room = mkPlaying(ctx);
    room.gameState._mineTurn = true;
    ctx.broadcastRoom(room);
    const gsA = payloadFor(emits, 's1');
    assert.equal(gsA._mineTurn, true);
    assert.ok(gsA.deck.cards.every(c => c._placeholder), 'dobírací balíček zůstává skrytý');
    assert.deepEqual(gsA.deck.discardPile.map(c => c.name), ['Saloon'], 'odkud se líže, je veřejné');
});

// Claus "The Saint" (Fistful): odkrytou řadu uprostřed stolu vidí lícem jen on –
// ostatním z ní smí zbýt jen počet karet a to, které sloty jsou už rozdané.
test('redakce: Clausovu odkrytou řadu vidí jen on', () => {
    const { ctx, addSocket, emits } = setup();
    ['s1', 's2', 's3'].forEach(addSocket);
    const room = mkPlaying(ctx);
    room.gameState.currentPlayerIndex = 1;   // Claus = Bob (s2)
    room.gameState.clausState = {
        revealed: [{ id: 11, name: 'Bang!' }, { id: 12, name: 'Pivo' }, { id: 13, name: 'Vedle!' }],
        picked: [0], keep: 2, taken: 1, queue: [2, 0], toIdx: 1,
    };
    ctx.broadcastRoom(room);
    const gsB = payloadFor(emits, 's2');
    assert.deepEqual(gsB.clausState.revealed.map(c => c.name), ['Bang!', 'Pivo', 'Vedle!'], 'Claus vidí líce');
    const gsA = payloadFor(emits, 's1');
    assert.equal(gsA.clausState.revealed.length, 3, 'ostatním zbývá počet karet');
    assert.ok(gsA.clausState.revealed.every(c => c._placeholder && c.id === null), 'ale bez identity');
    assert.deepEqual(gsA.clausState.picked, [0], 'rozdané sloty jsou veřejné');
    assert.equal(gsA.clausState.toIdx, 1, 'komu se vybírá je veřejné (svítí mu postava)');
    assert.equal(room.gameState.clausState.revealed[0].name, 'Bang!', 'skutečný stav se nezměnil');
});

test('redakce: role vyřazeného hráče je veřejná', () => {
    const { ctx, addSocket, emits } = setup();
    ['s1', 's2', 's3'].forEach(addSocket);
    const room = mkPlaying(ctx);
    room.gameState.players[2].health = 0;
    // Veřejnou ji dělá `_roleRevealed` (nastaví ho handlePlayerDeath), ne nula životů.
    room.gameState.players[2]._roleRevealed = true;
    ctx.broadcastRoom(room);
    assert.equal(payloadFor(emits, 's1').players[2].role, 'Renegade');
});

// Divoký západ – Hřbitov / Helena Zontero: přerozdáním se role zase stane TAJNOU.
// Redakce se proto ptá výhradně `_roleRevealed` – kdyby propouštěla i `health <= 0`,
// utekla by nová role vyřazeného hráče klientovi hned prvním broadcastem po zamíchání.
test('redakce: po přerozdání rolí je role vyřazeného hráče zase tajná', () => {
    const { ctx, addSocket, emits } = setup();
    ['s1', 's2', 's3'].forEach(addSocket);
    const room = mkPlaying(ctx);
    room.gameState.players[2].health = 0;
    room.gameState.players[2]._roleRevealed = false;
    ctx.broadcastRoom(room);
    assert.equal(payloadFor(emits, 's1').players[2].role, null);
});

test('redakce: po konci hry jsou role všech veřejné', () => {
    const { ctx, addSocket, emits } = setup();
    ['s1', 's2', 's3'].forEach(addSocket);
    const room = mkPlaying(ctx);
    room.gameState.winner = 'Bandité vyhráli!';
    ctx.broadcastRoom(room);
    const gsA = payloadFor(emits, 's1');
    assert.equal(gsA.players[2].role, 'Renegade', 'výherní obrazovka a statistiky role ukazují');
});

test('redakce: debug hra se neredaguje (jeden socket ovládá všechna místa)', () => {
    const { ctx, addSocket, emits } = setup();
    ['s1', 's2', 's3'].forEach(addSocket);
    const room = mkPlaying(ctx);
    room.gameState.isDebug = true;
    ctx.broadcastRoom(room);
    assert.equal(payloadFor(emits, 's1').players[2].role, 'Renegade');
});

test('redakce: divák vidí jen veřejné, u hry jen botů vidí všechno', () => {
    const { ctx, addSocket, emits } = setup();
    ['s1', 's2', 's3'].forEach(addSocket);
    const room = mkPlaying(ctx);
    ctx.broadcastRoom(room);
    const spec = emits.filter(e => e.scope === 'to:' + room.id + '_spectators' && e.ev === 'room_update').pop();
    assert.equal(spec.payload.gameState.players[2].role, null, 'druhá záložka jako divák neprozradí karty');
    assert.ok(spec.payload.gameState.players[0].hand.every(c => c._placeholder));

    const botRoom = mkPlaying(ctx, { botGame: true });
    ctx.broadcastRoom(botRoom);
    const specBot = emits.filter(e => e.scope === 'to:' + botRoom.id + '_spectators' && e.ev === 'room_update').pop();
    assert.equal(specBot.payload.gameState.players[2].role, 'Renegade', 'není komu podvádět');
});

// Katalogy karet (cards*.json) visí na GameState kvůli stavbě balíčků. Klient je ze stavu
// nečte, a přitom dělaly ~42 KB z každého room_update. Seznam se bere z lifecycle.js, takže
// nový katalog, na který se v roomPayload zapomene, shodí tenhle test.
test('payload: katalogy karet se klientovi neposílají (ani po výhře, v debugu a divákovi)', () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'server', 'lifecycle.js'), 'utf8');
    const keys = [...new Set([...src.matchAll(/gs\.(\w*[dD]ata) = \1;/g)].map(m => m[1]))];
    assert.ok(keys.length >= 9, 'katalogy v lifecycle.js se našly');
    for (const mode of ['normal', 'winner', 'debug']) {
        const { ctx, addSocket, emits } = setup();
        ['s1', 's2', 's3'].forEach(addSocket);
        const room = mkPlaying(ctx);
        const gs = room.gameState;
        keys.forEach(k => { gs[k] = [{ id: 1, name: 'KATALOG' }]; });
        if (mode === 'winner') gs.winner = 'Bandité vyhráli!';
        if (mode === 'debug') gs.isDebug = true;
        ctx.broadcastRoom(room);
        const spec = emits.filter(e => e.scope === 'to:' + room.id + '_spectators' && e.ev === 'room_update').pop();
        for (const p of [payloadFor(emits, 's1'), spec.payload.gameState]) {
            assert.deepEqual(keys.filter(k => k in p), [], mode);
            assert.ok(p.players.length, 'zbytek stavu zůstal');
        }
        assert.ok(keys.every(k => Array.isArray(gs[k])), 'skutečný stav katalogy má dál');
    }
});

// ── Rozpuštění místnosti (closeRoom) ───────────────────────────────────────────
// Intro sekvence, odložený broadcast i tick botů jsou naplánované timeouty, které si
// drží referenci na `room`. Po pouhém rooms.delete běžely dál a emitovaly hráčům, kteří
// jsou už v menu – klient je pak z menu překlopil zpátky do zrušené hry.

test('closeRoom: po rozpuštění už broadcastRoom nic neemituje', () => {
    const { ctx, addSocket, emits } = setup();
    ['s1', 's2', 's3'].forEach(addSocket);
    const room = mkPlaying(ctx);
    ctx.closeRoom(room);
    assert.equal(ctx.rooms.size, 0);
    assert.equal(ctx.roomAlive(room), false);
    ctx.broadcastRoom(room);
    ctx.broadcastRoomDelayed(room, 1);
    assert.equal(emits.filter(e => e.ev === 'room_update').length, 0);
});

test('closeRoom zruší naplánovaný odložený broadcast', async () => {
    const { ctx, addSocket, emits } = setup();
    ['s1', 's2', 's3'].forEach(addSocket);
    const room = mkPlaying(ctx);
    ctx.broadcastRoomDelayed(room, 5);
    ctx.closeRoom(room);
    await new Promise(r => setTimeout(r, 30));
    assert.equal(emits.filter(e => e.ev === 'room_update').length, 0);
    assert.equal(room._pendingEmit, null);
});

test('closeRoom umlčí i intro sekvenci (emitIntro rozpuštěné místnosti)', () => {
    const { ctx, addSocket, emits } = setup();
    ['s1', 's2', 's3'].forEach(addSocket);
    const room = mkPlaying(ctx);
    require('../server/intro.js')(ctx);
    ctx.emitIntro(room, { sub: 'shuffle_roles', roleCount: 3 });
    assert.ok(emits.some(e => e.ev === 'intro_phase'), 'živá místnost intro dostane');
    emits.length = 0;
    ctx.closeRoom(room);
    ctx.emitIntro(room, { sub: 'deal_roles', order: [0, 1, 2] });
    ctx.emitIntroRole(room, 0, 'Outlaw');
    ctx.emitIntroChars(room, 0, []);
    assert.equal(emits.length, 0, 'doběhlé timeouty už nikomu nic neposílají');
});

// ── Redakce stavu: balíčky událostí ─────────────────────────────────────────
// Z balíčku (pořadí příštích karet) klient čte jen výšku hromádky, takže musí přijít
// vyprázdněný. Odkryté karty jsou naopak veřejné a zůstávají tak, jak jsou – včetně
// třetího balíčku (Divoký západ), který se otáčí uprostřed cizího tahu.
test('redakce skryje pořadí všech tří balíčků událostí, odkryté karty nechá', () => {
    const { ctx, addSocket } = setup();
    addSocket('s1');
    const room = ctx.makeRoom('Stůl', 2, 's1', 'Alice', {});
    const gs = room.gameState;
    gs.players = [];
    const mk = (id) => ({ id, key: 'K' + id, name: 'N' + id, art: 'a' + id });
    gs.eventDeck = [mk(301), mk(302)];
    gs.ffDeck = [mk(401)];
    gs.wwsDeck = [mk(501), mk(502), mk(503)];
    gs.wwsPile = [mk(509)];
    gs.activeWws = gs.wwsPile[0];

    const st = ctx.roomPayload(room, 0).gameState;
    assert.equal(st.wwsDeck.length, 3, 'výška hromádky zůstává');
    st.wwsDeck.forEach(c => assert.equal(c.name, undefined, 'karta v balíčku je zakrytá'));
    st.eventDeck.forEach(c => assert.equal(c.name, undefined));
    st.ffDeck.forEach(c => assert.equal(c.name, undefined));
    assert.equal(st.wwsPile[0].name, 'N509', 'odkrytá karta je veřejná');
    assert.equal(st.activeWws.key, 'K509', 'a platná taky');
});

// ── Redakce stavu: Divoký západ – Sacagaway ─────────────────────────────────
// „Všichni hráči hrají s odhalenými kartami v ruce (vyjma svých rolí)." Jediná událost,
// která sahá do redakce. Ruce projdou; role, pořadí balíčků a
// Clausova řada se skrývají dál. Pravidla se tím nemění o řádek (FAQ Q17: z ruky se
// pořád bere náhodně) – mění se jen to, co je vidět.
test('Sacagaway: ruce soupeřů projdou redakcí, role ne', () => {
    const { ctx, addSocket, emits } = setup();
    ['s1', 's2', 's3'].forEach(addSocket);
    const room = mkPlaying(ctx);
    room.gameState.activeWws = { id: 507, key: 'SACAGAWAY', name: 'Sacagaway' };
    ctx.broadcastRoom(room);
    const gsA = payloadFor(emits, 's1');
    assert.deepEqual(gsA.players[2].hand.map(c => c.name), ['Barel', 'Duel'], 'ruku soupeře vidí celou');
    assert.equal(gsA.players[2].hand[0]._placeholder, undefined);
    assert.equal(gsA.players[2].role, null, 'roli soupeře pořád nevidí');
    gsA.deck.cards.forEach(c => assert.equal(c.name, undefined, 'pořadí balíčku zůstává skryté'));
});

test('Nová identita: odložená druhá postava je veřejná (FAQ High Noonu Q11), role ne', () => {
    const { ctx, addSocket, emits } = setup();
    ['s1', 's2', 's3'].forEach(addSocket);
    const room = mkPlaying(ctx);
    room.gameState.players[2]._secondChar = 'Rose Doolan';
    ctx.broadcastRoom(room);
    const gsA = payloadFor(emits, 's1');
    assert.equal(gsA.players[2]._secondChar, 'Rose Doolan');
    assert.equal(gsA.players[2].role, null);
});

test('Sacagaway: odkryté ruce vidí i divák', () => {
    const { ctx, addSocket, emits } = setup();
    ['s1', 's2', 's3'].forEach(addSocket);
    const room = mkPlaying(ctx);
    room.gameState.activeWws = { id: 507, key: 'SACAGAWAY', name: 'Sacagaway' };
    const st = ctx.roomPayload(room, null).gameState;
    assert.deepEqual(st.players[1].hand.map(c => c.name), ['Vedle!']);
    assert.equal(st.players[2].role, null, 'role zůstává skrytá i divákovi');
    assert.ok(emits);
});

test('Sacagaway: bez ní se redakce nemění, a s další kartou události se ruce zase skryjí', () => {
    const { ctx, addSocket, emits } = setup();
    ['s1', 's2', 's3'].forEach(addSocket);
    const room = mkPlaying(ctx);
    // jiná karta téhož balíčku → ruce skryté
    room.gameState.activeWws = { id: 503, key: 'MADAM_ZUZANA', name: 'Madam Zuzana' };
    ctx.broadcastRoom(room);
    let gsA = payloadFor(emits, 's1');
    assert.equal(gsA.players[2].hand[0]._placeholder, true);
    // Sacagaway → odkryto
    room.gameState.activeWws = { id: 507, key: 'SACAGAWAY', name: 'Sacagaway' };
    ctx.broadcastRoom(room);
    gsA = payloadFor(emits, 's1');
    assert.equal(gsA.players[2].hand[0].name, 'Barel');
    // vystřídá ji další karta → ruce se zase skryjí
    room.gameState.activeWws = { id: 501, key: 'HRBITOV', name: 'Hřbitov' };
    ctx.broadcastRoom(room);
    gsA = payloadFor(emits, 's1');
    assert.equal(gsA.players[2].hand[0]._placeholder, true);
});
