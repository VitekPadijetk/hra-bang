// Kronika – fáze K3: server (server/chronicle.js). Sběr přes sdílený sink, přírůstek
// v room_update, celá kronika pro nový socket / diváka / chronicle_sync, přemapování
// sedadel (Lady Růže) a hra botů. Plán docs/kronika-plan.md §3.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { GameState } = require('../logic.js');
const { mkGame, give, CardType } = require('./_helpers.js');
const { buildCtx, pumpToWinner, cardData } = require('./_botHarness.js');
const installRoomService = require('../server/rooms.js');

before(() => { console.log = () => {}; });

function mkIo() {
    const sockets = new Map();
    const emits = [];
    const io = {
        sockets: { sockets },
        emit(ev, payload) { emits.push({ scope: 'io', ev, payload }); },
        to(key) { return { emit(ev, payload) { emits.push({ scope: 'to:' + key, ev, payload }); } }; },
    };
    function addSocket(id) {
        const handlers = {};
        const s = {
            id, rooms: new Set([id]), handlers,
            emit(ev, payload) { emits.push({ scope: 'socket:' + id, ev, payload }); },
            join(r) { s.rooms.add(r); }, leave(r) { s.rooms.delete(r); },
            on(ev, fn) { handlers[ev] = fn; },
        };
        sockets.set(id, s);
        return s;
    }
    return { io, addSocket, emits };
}

// Místnost se dvěma hráči (Anna šerif, Bob bandita) a napojeným sinkem.
function setup() {
    const { io, addSocket, emits } = mkIo();
    const ctx = { io, cardData: [], GameState };
    installRoomService(ctx);
    addSocket('sA'); addSocket('sB');
    const room = ctx.makeRoom('Stůl', 2, 'sA', 'Anna', {});
    room.players.push({ socketId: 'sB', playerIdx: 1, name: 'Bob' });
    const g = mkGame([{ name: 'Anna', role: 'Sheriff' }, { name: 'Bob', role: 'Outlaw' }]);
    room.gameState = g;
    room.phase = 'playing';
    ctx.attachRuleSink(room, g);
    const updates = (sid) => emits.filter(e => e.scope === 'socket:' + sid && e.ev === 'room_update')
        .map(e => e.payload.chronicle);
    const spect = () => emits.filter(e => e.scope === 'to:' + room.id + '_spectators').map(e => e.payload.chronicle);
    return { ctx, io, addSocket, emits, room, g, updates, spect };
}

const bangAt = (g, from, to) => g.playBang(from, to, give(g, from, CardType.BANG));

test('attachRuleSink: událost jde do serverového logu i do kroniky', () => {
    const { ctx, room, g } = setup();
    const logged = [];
    ctx.glog.rule = (r, e) => logged.push(e.ev);
    bangAt(g, 0, 1);
    assert.ok(logged.includes('bang'));
    const shots = room.chronicle.entries.filter(e => e.kind === 'shot');
    assert.equal(shots.length, 1);
    assert.equal(shots[0].actor, 0);
    assert.equal(shots[0].target, 1);
    assert.equal(shots[0].seq, room.chronicle.entries.indexOf(shots[0]));
});

test('přírůstek: první broadcast = celá kronika, další jen nové záznamy', () => {
    const { ctx, room, g, updates, spect } = setup();
    bangAt(g, 0, 1);
    ctx.broadcastRoom(room);
    const [first] = updates('sA');
    assert.equal(first.full, true);               // socket zatím neměl základ
    assert.equal(first.entries.length, first.seq);
    assert.deepEqual(first.names, ['Anna', 'Bob']);
    assert.deepEqual(first.seats, [0, 1]);
    // Divák dostává přírůstek kanálem (základ mu dal handler spectate).
    assert.equal(spect()[0].from, 0);

    const n0 = first.seq;
    g.handleResponse(1, null);                     // Bob se neubrání → zásah
    ctx.broadcastRoom(room);
    const second = updates('sA')[1];
    assert.equal(second.full, undefined);
    assert.equal(second.from, n0);
    assert.equal(second.seq, room.chronicle.entries.length);
    assert.ok(second.entries.some(e => e.kind === 'damage'));
    // Výstřel odešel v minulém přírůstku bez výsledku → teď jde jako patch.
    const patch = second.patches.find(p => p.kind === 'shot');
    assert.ok(patch, 'patch výstřelu');
    assert.equal(patch.outcome, 'zasah');
    // Prázdný broadcast = prázdný přírůstek, žádné opakované patche.
    ctx.broadcastRoom(room);
    const third = updates('sA')[2];
    assert.deepEqual(third.entries, []);
    assert.deepEqual(third.patches, []);
    assert.equal(third.from, second.seq);
});

test('výsledek doplněný před odesláním jde rovnou v záznamu, ne jako patch', () => {
    const { ctx, room, g, updates } = setup();
    ctx.broadcastRoom(room);                       // základ
    bangAt(g, 0, 1);
    g.handleResponse(1, null);
    ctx.broadcastRoom(room);
    const d = updates('sA')[1];
    assert.equal(d.entries.find(e => e.kind === 'shot').outcome, 'zasah');
    assert.deepEqual(d.patches, []);
});

test('odeslaný záznam je kopie – pozdější patch nezmění, co už odešlo', () => {
    const { ctx, room, g, updates } = setup();
    ctx.broadcastRoom(room);
    bangAt(g, 0, 1);
    ctx.broadcastRoom(room);
    const sent = updates('sA')[1].entries.find(e => e.kind === 'shot');
    g.handleResponse(1, null);
    assert.equal(sent.outcome, undefined);
});

test('rejoin s novým socketem dostane celou kroniku, ostatní přírůstek', () => {
    const { ctx, room, g, addSocket, updates } = setup();
    bangAt(g, 0, 1);
    ctx.broadcastRoom(room);
    g.handleResponse(1, null);
    addSocket('sB2');
    room.players[1].socketId = 'sB2';             // rejoin přepojí místo na nový socket
    ctx.broadcastRoom(room);
    const full = updates('sB2')[0];
    assert.equal(full.full, true);
    assert.equal(full.entries.length, room.chronicle.entries.length);
    assert.equal(full.entries.find(e => e.kind === 'shot').outcome, 'zasah');
    assert.equal(updates('sA')[1].full, undefined);
});

test('celá kronika nese jen už odeslané záznamy (nepředběhne animaci)', () => {
    const { ctx, room, g } = setup();
    ctx.broadcastRoom(room);
    const sentBefore = room.chronicle.sent;
    bangAt(g, 0, 1);                               // ještě neodešlo broadcastem
    const full = ctx.chronicleFull(room);
    assert.equal(full.seq, sentBefore);
    assert.equal(full.entries.length, sentBefore);
});

test('divák: handler spectate pošle celou kroniku, pak navazují přírůstky', () => {
    const { ctx, room, g, addSocket, emits, spect } = setup();
    bangAt(g, 0, 1);
    ctx.broadcastRoom(room);
    const sock = addSocket('sV');
    require('../server/handlers.lobby.js')(sock, ctx, () => {});
    sock.handlers.spectate({ roomId: room.id });
    const base = emits.filter(e => e.scope === 'socket:sV' && e.ev === 'room_update')[0].payload.chronicle;
    assert.equal(base.full, true);
    g.handleResponse(1, null);
    ctx.broadcastRoom(room);
    const next = spect().at(-1);
    assert.equal(next.from, base.seq);             // navazuje bez díry
});

test('chronicle_sync: hráč i divák dostanou chronicle_full', () => {
    const { ctx, room, g, addSocket, emits } = setup();
    bangAt(g, 0, 1);
    ctx.broadcastRoom(room);
    const sA = ctx.io.sockets.sockets.get('sA');
    ctx.registerChronicleSocket(sA);
    sA.handlers.chronicle_sync();
    const v = addSocket('sV');
    v.join(room.id + '_spectators');
    ctx.registerChronicleSocket(v);
    v.handlers.chronicle_sync();
    const fulls = emits.filter(e => e.ev === 'chronicle_full');
    assert.deepEqual(fulls.map(e => e.scope), ['socket:sA', 'socket:sV']);
    assert.equal(fulls[0].payload.entries.length, room.chronicle.sent);
    // Cizí socket (ani hráč, ani divák) nedostane nic.
    const x = addSocket('sX');
    ctx.registerChronicleSocket(x);
    x.handlers.chronicle_sync();
    assert.equal(emits.filter(e => e.ev === 'chronicle_full').length, 2);
});

test('Lady Růže: pid zůstává hráči i po výměně sedadel', () => {
    const { ctx, room, g, updates } = setup();
    bangAt(g, 0, 1);                               // Anna (pid 0) → Bob (pid 1)
    g.handleResponse(1, null);
    // Výměna místa: ve stavu i v místnosti (jako handler lady_rose).
    [g.players[0], g.players[1]] = [g.players[1], g.players[0]];
    ctx.swapRoomSeats(room, 0, 1);
    g.currentPlayerIndex = 0;                      // na tahu je teď Bob (sedadlo 0)
    g.phase = 'PLAY';
    bangAt(g, 0, 1);                               // Bob (sedadlo 0) → Anna (sedadlo 1)
    const shots = room.chronicle.entries.filter(e => e.kind === 'shot');
    assert.deepEqual(shots.map(s => [s.actor, s.target]), [[0, 1], [1, 0]]);
    ctx.broadcastRoom(room);
    const d = updates('sB')[0];
    assert.deepEqual(d.names, ['Anna', 'Bob']);    // pid → jméno
    assert.deepEqual(d.seats, [1, 0]);             // pid → aktuální sedadlo
});

test('události starého stavu (předchozí hra) se do nové kroniky nepíšou', () => {
    const { ctx, room, g } = setup();
    const g2 = mkGame([{ name: 'Anna', role: 'Sheriff' }, { name: 'Bob', role: 'Outlaw' }]);
    room.gameState = g2;
    ctx.attachRuleSink(room, g2);
    const gid2 = room.chronicle.gid;
    ctx.chronicleRecord(room, g, { ev: 'bang', who: 'Anna', wi: 0, target: 'Bob', ti: 1, card: 'BANG!' });
    assert.equal(room.chronicle.entries.length, 0);
    assert.equal(room.chronicle.gid, gid2);
});

test('kolo se počítá průchodem šerifem, záznam nese hráče na tahu', () => {
    const { room, g } = setup();
    g.logEvent('turn', { who: 'Anna', wi: 0 });
    g.logEvent('turn', { who: 'Bob', wi: 1 });
    bangAt(g, 1, 0);
    g.logEvent('turn', { who: 'Anna', wi: 0 });
    const es = room.chronicle.entries;
    assert.deepEqual(es.filter(e => e.kind === 'turn').map(e => e.round), [1, 1, 2]);
    const shot = es.find(e => e.kind === 'shot');
    assert.equal(shot.owner, 1);
    assert.equal(shot.round, 1);
});

test('strop záznamů: po něm se nic nepřipisuje, výsledky se doplňují dál', () => {
    const { room, g } = setup();
    const { CHRONICLE_MAX } = require('../server/chronicle.js');
    bangAt(g, 0, 1);
    const c = room.chronicle;
    while (c.entries.length < CHRONICLE_MAX) c.entries.push({ seq: c.entries.length, kind: 'play' });
    g.handleResponse(1, null);
    assert.equal(c.entries.length, CHRONICLE_MAX);
    assert.equal(c.truncated, true);
    assert.equal(c.entries.find(e => e.kind === 'shot').outcome, 'zasah');
});

test('hra botů přes startGame: kronika se plní a každý výstřel má pid hráčů', () => {
    const ctx = buildCtx();
    const room = ctx.makeRoom('🤖', 5, 'w', 'w', { botGame: true });
    room.players = [];
    for (let i = 0; i < 5; i++) ctx.createBot(room);
    ctx.startGame(room);
    assert.ok(room.chronicle, 'startGame otevře kroniku');
    pumpToWinner(ctx, room);
    const es = room.chronicle.entries;
    assert.ok(es.length > 20, `kronika má záznamy (${es.length})`);
    const shots = es.filter(e => e.kind === 'shot');
    assert.ok(shots.length > 0);
    for (const s of shots) {
        assert.ok(s.actor == null || (s.actor >= 0 && s.actor < 5), JSON.stringify(s));
        assert.ok(s.target >= 0 && s.target < 5, JSON.stringify(s));
    }
    es.forEach((e, i) => assert.equal(e.seq, i));
    // Žádná role mimo záznam smrti (redakce z core/chronicle.js platí i tady).
    assert.ok(es.every(e => e.kind === 'death' || e.role == null));
    void cardData;
});
