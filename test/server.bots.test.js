// Testy služby botů (server/bots.js): fake socket, createBot/removeBot a driver
// (runBotTickOnce). Sestavíme ctx s fake io a no-op broadcasty (boti čtou gs přímo,
// broadcasty jsou jen vizuál) → driver lze pumpovat synchronně bez timerů.
const { test, before, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { GameState } = require('../logic.js');
const { mkGame } = require('./_helpers.js');
const { pendingActor } = require('../core/botPolicy.js');

const registerLobbyHandlers = require('../server/handlers.lobby.js');

const cardData = JSON.parse(fs.readFileSync(__dirname + '/../cards.json', 'utf8'));
const highNoonCardData = JSON.parse(fs.readFileSync(__dirname + '/../cards.high_noon.json', 'utf8'));

before(() => { console.log = () => {}; console.warn = () => {}; });

// Reálný (ne-bot) socket pro lobby handlery: zachytává emity, umí _fire.
function mkRealSocket(id) {
    const handlers = {}; const emits = [];
    return {
        id, emits,
        on(ev, cb) { (handlers[ev] = handlers[ev] || []).push(cb); },
        emit(ev, p) { emits.push({ ev, payload: p }); },
        join() {}, leave() {}, to() { return { emit() {} }; },
        _fire(ev, p) { (handlers[ev] || []).forEach(cb => cb(p)); },
    };
}

// buildCtx a pumpToWinner (synchronní dohrání hry jen botů) jsou v test/_botHarness.js –
// sdílí je i zátěž (test/bots.*.load.test.js, test/vos.load.test.js…).
const { buildCtx, pumpToWinner } = require('./_botHarness.js');

// ── createBot / removeBot ─────────────────────────────────────────────────────
test('createBot přidá bot hráče a fake socket', () => {
    const ctx = buildCtx();
    const room = { id: 'g1', players: [], gameState: new GameState(), maxPlayers: 4 };
    ctx.rooms.set('g1', room);
    const p = ctx.createBot(room);
    assert.equal(room.players.length, 1);
    assert.equal(p.isBot, true);
    assert.equal(p.playerIdx, 0);
    const sock = ctx.botSockets.get(p.socketId);
    assert.ok(sock && typeof sock._fire === 'function');
});

test('removeBot odebere bota a přečísluje indexy', () => {
    const ctx = buildCtx();
    const room = { id: 'g1', players: [], gameState: new GameState(), maxPlayers: 4 };
    ctx.rooms.set('g1', room);
    const a = ctx.createBot(room);
    const b = ctx.createBot(room);
    assert.equal(ctx.removeBot(room, a.socketId), true);
    assert.equal(room.players.length, 1);
    assert.equal(room.players[0].socketId, b.socketId);
    assert.equal(room.players[0].playerIdx, 0);
    assert.equal(ctx.botSockets.has(a.socketId), false);
});

// ── Reconnect: bot-takeover + rejoin ──────────────────────────────────────────
test('botControl převezme odpojeného člověka, botRelease ho uvolní', () => {
    const ctx = buildCtx();
    const room = { id: 'g1', players: [], gameState: new GameState(), maxPlayers: 4, leaderSocketId: 'human1' };
    ctx.rooms.set('g1', room);
    const p = { socketId: 'human1', playerIdx: 0, name: 'Alice', token: 'tok-a' };
    room.players.push(p);

    ctx.botControl(room, p);
    assert.equal(p.botControlled, true);
    assert.ok(ctx.botSockets.get('human1'));        // fake socket navázán na jeho socketId
    assert.equal(ctx.hasBots(room), true);          // driver teď místnost obsluhuje

    ctx.botRelease(room, p);
    assert.equal(p.botControlled, false);
    assert.equal(ctx.botSockets.get('human1'), undefined);
});

test('rejoin přepojí odpojené místo na nový socket podle tokenu', () => {
    const ctx = buildCtx();
    const room = { id: 'g1', phase: 'playing', players: [], gameState: new GameState(), maxPlayers: 4, leaderSocketId: 'old1' };
    ctx.rooms.set('g1', room);
    const p = { socketId: 'old1', playerIdx: 0, name: 'Alice', token: 'tok-a', disconnected: true };
    room.players.push(p);
    ctx.botControl(room, p);   // stav po odpojení během hry

    const newSock = mkRealSocket('new1');
    registerLobbyHandlers(newSock, ctx, () => {});
    newSock._fire('rejoin', { roomId: 'g1', token: 'tok-a' });

    assert.equal(p.socketId, 'new1');               // místo přepojeno na nový socket
    assert.equal(p.disconnected, false);
    assert.equal(p.botControlled, false);
    assert.equal(room.leaderSocketId, 'new1');      // lídr přepojen
    assert.equal(ctx.botSockets.get('old1'), undefined);  // dočasný bot zrušen
    const rj = newSock.emits.find(e => e.ev === 'room_joined');
    assert.ok(rj && rj.payload.myIndex === 0);
});

test('rejoin se špatným/cizím tokenem vrátí rejoin_failed', () => {
    const ctx = buildCtx();
    const room = { id: 'g1', phase: 'playing', leaderSocketId: 'old1', maxPlayers: 4,
        players: [{ socketId: 'old1', playerIdx: 0, name: 'A', token: 'tok-a', disconnected: true }],
        gameState: new GameState() };
    ctx.rooms.set('g1', room);
    const s = mkRealSocket('x');
    registerLobbyHandlers(s, ctx, () => {});
    s._fire('rejoin', { roomId: 'g1', token: 'nope' });
    assert.ok(s.emits.find(e => e.ev === 'rejoin_failed'));
    assert.equal(s.emits.find(e => e.ev === 'room_joined'), undefined);
});

test('createBot dává botům westernová jména s prefixem 🤖, bez duplicit; po vyčerpání čísluje', () => {
    const { BOT_NAMES } = require('../server/bots.js');
    const { clampName } = require('../core/menuModel.js');
    for (const n of BOT_NAMES) assert.equal(clampName(`🤖 ${n}`), `🤖 ${n}`, `jméno „${n}" je moc dlouhé`);
    assert.equal(new Set(BOT_NAMES).size, BOT_NAMES.length);

    const ctx = buildCtx();
    // Člověk se jmenuje jako jeden z botů – bot to jméno dostat nesmí.
    const room = { id: 'g1', players: [{ socketId: 'H', playerIdx: 0, name: `🤖 ${BOT_NAMES[0]}` }], gameState: new GameState(), maxPlayers: 99 };
    ctx.rooms.set('g1', room);
    const bots = BOT_NAMES.slice(1).map(() => ctx.createBot(room));
    const names = bots.map(b => b.name);
    assert.equal(new Set(names).size, names.length);
    for (const n of names) assert.ok(n.startsWith('🤖 ') && BOT_NAMES.includes(n.slice(3)), n);

    // Seznam vyčerpán → číslování; uvolněné jméno se znovu použije.
    assert.equal(ctx.createBot(room).name, '🤖 Bot 1');
    ctx.removeBot(room, bots[0].socketId);
    assert.equal(ctx.createBot(room).name, bots[0].name);
});

test('po konci hry se bot sám přihlásí do další hry (next_join)', () => {
    const ctx = buildCtx();
    const gs = mkGame([{ role: 'Sheriff' }, { role: 'Outlaw' }, { role: 'Renegade' }], { phase: 'PLAY' });
    gs.winner = 'Zákon vyhrál!';
    const room = { id: 'g1', phase: 'playing', players: [], gameState: gs, maxPlayers: 3 };
    ctx.rooms.set('g1', room);
    gs.players.forEach(p => ctx.createBot(room, p.name));
    ctx.runBotTickOnce(room);
    assert.ok(room.players.every(p => p.wantsNext === true), 'všichni boti jsou přihlášení');
});

// V lobby další hry leží v gameState pořád stará vyhraná hra – bot přidaný lídrem tam
// nemá co potvrzovat (přihlašuje se jen na obrazovce konce hry).
test('v lobby další hry se bot nepřihlašuje', () => {
    const ctx = buildCtx();
    const gs = mkGame([{ role: 'Sheriff' }, { role: 'Outlaw' }, { role: 'Renegade' }], { phase: 'PLAY' });
    gs.winner = 'Zákon vyhrál!';
    const room = { id: 'g1', phase: 'next_lobby', players: [], gameState: gs, maxPlayers: 3 };
    ctx.rooms.set('g1', room);
    ctx.createBot(room);
    ctx.runBotTickOnce(room);
    assert.equal(room.players[0].wantsNext, null);
});

// ── Driver: runBotTickOnce ─────────────────────────────────────────────────────
test('runBotTickOnce: na tahu člověka nic neudělá', () => {
    const ctx = buildCtx();
    const gs = mkGame([{ role: 'Sheriff' }, { role: 'Outlaw' }, { role: 'Renegade' }], { phase: 'PLAY', current: 0 });
    const room = { id: 'g1', players: [], gameState: gs, maxPlayers: 3 };
    ctx.rooms.set('g1', room);
    // hráč 0 = člověk, 1 a 2 boti
    room.players.push({ socketId: 'H', playerIdx: 0, name: 'Človíček' });
    ctx.createBot(room); ctx.createBot(room);
    ctx.runBotTickOnce(room);
    assert.equal(gs.currentPlayerIndex, 0); // beze změny – čeká se na člověka
});

test('runBotTickOnce: bot s prázdnou rukou ve fázi PLAY ukončí tah', () => {
    const ctx = buildCtx();
    const gs = mkGame([{ role: 'Outlaw' }, { role: 'Sheriff' }, { role: 'Renegade' }], { phase: 'PLAY', current: 0 });
    const room = { id: 'g1', players: [], gameState: gs, maxPlayers: 3 };
    ctx.rooms.set('g1', room);
    gs.players.forEach((p, i) => ctx.createBot(room, p.name));
    ctx.runBotTickOnce(room);
    assert.equal(gs.currentPlayerIndex, 1); // tah předán dál
});

// ── Integrace: hra jen botů doběhne k vítězi ───────────────────────────────────
test('hra 4 botů doběhne k vítězi bez zaseknutí', () => {
    const ctx = buildCtx();
    const gs = new GameState();
    gs.cardData = cardData;
    const room = { id: 'g4', players: [], gameState: gs, maxPlayers: 4, options: {} };
    ctx.rooms.set('g4', room);
    gs.setupGame(4, ['B0', 'B1', 'B2', 'B3'], {});
    gs.autoSelectAllCharacters();           // rozdá karty + spustí 1. tah
    gs.players.forEach((p, i) => ctx.createBot(room, p.name));

    let guard = 0;
    while (!gs.winner && guard++ < 8000) {
        const pa = pendingActor(gs);
        if (!pa) { assert.fail(`pendingActor=null, ale není vítěz (phase=${gs.phase}, guard=${guard})`); }
        if (!room.players[pa.idx]?.isBot) { assert.fail(`čeká se na ne-bota idx=${pa.idx}`); }
        ctx.runBotTickOnce(room);
    }
    assert.ok(gs.winner, `hra doběhla (guard=${guard}, phase=${gs.phase})`);
});

// ── B3: hra jen botů přes lobby (create_bot_game) ──────────────────────────────
test('create_bot_game vytvoří hru N botů a diváka', () => {
    const ctx = buildCtx();
    const sock = mkRealSocket('W');
    registerLobbyHandlers(sock, ctx, () => {});
    sock._fire('create_bot_game', { count: 5 });

    const room = [...ctx.rooms.values()].find(r => r.options?.botGame);
    assert.ok(room, 'botí místnost vznikla');
    assert.equal(room.players.length, 5);
    assert.ok(room.players.every(p => p.isBot));
    assert.equal(room._watcherSocketId, 'W');
    // divák dostal room_update s myIndex null
    assert.ok(sock.emits.some(e => e.ev === 'room_update' && e.payload.myIndex === null));
});

// Počet botů se ořezává na povolený rozsah 3–8 (3 a 8 přidává Město duchů). Bez ořezu
// by pro počet mimo tabulku vrátilo rolesForPlayerCount prázdné pole a role by byly
// undefined.
test('create_bot_game ořeže počet botů na 3–8', () => {
    for (const [asked, want] of [[99, 8], [1, 3], [8, 8], [3, 3], [undefined, 4]]) {
        const ctx = buildCtx();
        const sock = mkRealSocket('W' + asked);
        registerLobbyHandlers(sock, ctx, () => {});
        sock._fire('create_bot_game', { count: asked });
        const room = [...ctx.rooms.values()].find(r => r.options?.botGame);
        assert.equal(room.maxPlayers, want, `count ${asked} → ${want}`);
        assert.equal(room.players.length, want);
    }
});

test('create_bot_game: bot select-char doběhne k vítězi a go_to_menu rozpustí místnost', () => {
    const ctx = buildCtx();
    const sock = mkRealSocket('W');
    registerLobbyHandlers(sock, ctx, () => {});
    sock._fire('create_bot_game', { count: 4 });
    const room = [...ctx.rooms.values()].find(r => r.options?.botGame);

    const guard = pumpToWinner(ctx, room);
    assert.ok(room.gameState.winner, `doběhlo (guard=${guard}, phase=${room.gameState.phase})`);

    const botIds = room.players.map(p => p.socketId);
    sock._fire('go_to_menu');
    assert.equal(ctx.rooms.has(room.id), false, 'místnost rozpuštěna');
    assert.ok(botIds.every(id => !ctx.botSockets.has(id)), 'fake sockety botů uklizeny');
});

// Zátěž „hra jen botů" je po tématech ve vlastních souborech test/*.load.test.js.

test('afterBroadcast naplánuje bot tick (auto-loop wiring)', () => {
    const ctx = buildCtx();
    ctx.botThinkTime = 1000;
    const room = { id: 'gx', players: [], gameState: new GameState(), maxPlayers: 4 };
    ctx.rooms.set('gx', room);
    ctx.createBot(room);
    ctx.afterBroadcast(room);
    assert.ok(room._botTick, 'tick byl naplánován');
    clearTimeout(room._botTick); room._botTick = null;
});

// ── Intro gate: bot nehraje herní akce během intra, výběr postav ano ───────────
test('scheduleBotTick: během intra herní akce počká, výběr postav běží', () => {
    const ctx = buildCtx();
    ctx.botThinkTime = 5;
    const gs = mkGame([{ role: 'Sheriff' }], { phase: 'PLAY', current: 0 });
    const room = { id: 'gi', players: [], gameState: gs, maxPlayers: 4 };
    ctx.rooms.set('gi', room);
    ctx.createBot(room, gs.players[0].name);  // bot na idx 0, na tahu

    // (1) Herní akce (PLAY) během intra → nic se nenaplánuje (počká na 'done')
    room._introPlaying = true;
    ctx.scheduleBotTick(room);
    assert.ok(!room._botTick, 'herní akce během intra se neplánuje');

    // (2) Výběr postavy během intra běží i tak
    gs.phase = 'CHARACTER_SELECT';
    gs.players[0].character = null;
    gs.players[0].charChoices = ['Bart Cassidy'];
    ctx.scheduleBotTick(room);
    assert.ok(room._botTick, 'výběr postavy běží i během intra');
    clearTimeout(room._botTick); room._botTick = null;
});

// ── Divoký západ – přerozdané role: hra čeká, až každý svou novou roli potvrdí ─
// Vzor je intro gate výš. Bot potvrzuje sám (jinak by hra čekala sama na sebe),
// člověk klikem na OK (role_peek_ok, server/handlers.characters.js).
test('scheduleBotTick: potvrzení přerozdané role drží hru, bot ho vyřídí sám', () => {
    const ctx = buildCtx();
    ctx.botThinkTime = 5;
    const gs = mkGame([{ role: 'Sheriff' }, { role: 'Outlaw' }], { phase: 'PLAY', current: 0 });
    const room = { id: 'rp1', players: [], gameState: gs, maxPlayers: 4 };
    ctx.rooms.set('rp1', room);
    ctx.createBot(room, gs.players[0].name);
    ctx.createBot(room, gs.players[1].name);

    // (1) Bez čekajícího potvrzení se hraje normálně.
    ctx.scheduleBotTick(room);
    assert.ok(room._botTick, 'bez potvrzování hra běží');
    clearTimeout(room._botTick); room._botTick = null;

    // (2) Čeká se na potvrzení SEATU BEZ BOTA → herní akce se neplánuje vůbec.
    room._rolePeekConfirm = new Set([5]);
    ctx.scheduleBotTick(room);
    assert.ok(!room._botTick, 'dokud nepotvrdí lidé, bot nehraje');

    // (3) Čeká-li se na bota, tick projde – runBotTickOnce ho vyřídí dřív než tah.
    room._rolePeekConfirm = new Set([0, 1]);
    ctx.scheduleBotTick(room);
    assert.ok(room._botTick, 'potvrzení bota projde i přes gate');
    clearTimeout(room._botTick); room._botTick = null;

    // (4) A doopravdy ho odešle – po ticku je čekání prázdné a hra se rozjede.
    ctx.runBotTickOnce(room);
    assert.equal(room._rolePeekConfirm, null, 'boti potvrdili, gate padl');
    clearTimeout(room._botTick); room._botTick = null;
});

// ── Startup settle: delší pauza jen u PRVNÍ herní akce po startu ───────────────
test('scheduleBotTick: startup settle se spotřebuje až u první herní akce', () => {
    const ctx = buildCtx();
    ctx.botThinkTime = 5;
    ctx.botStartupSettle = 9999;
    const gs = mkGame([{ role: 'Sheriff' }], { phase: 'CHARACTER_SELECT', current: 0 });
    gs.players[0].character = null;
    gs.players[0].charChoices = ['Bart Cassidy'];
    const room = { id: 'gs1', players: [], gameState: gs, maxPlayers: 4 };
    ctx.rooms.set('gs1', room);
    ctx.createBot(room, gs.players[0].name);
    room._botStartupSettle = true;

    // Výběr postavy settle NESPOTŘEBUJE (není to herní akce)
    ctx.scheduleBotTick(room);
    assert.equal(room._botStartupSettle, true, 'výběr postavy settle nespotřebuje');
    clearTimeout(room._botTick); room._botTick = null;

    // První herní akce (PLAY) settle spotřebuje
    gs.phase = 'PLAY';
    gs.players[0].character = 'Bart Cassidy';
    ctx.scheduleBotTick(room);
    assert.equal(room._botStartupSettle, false, 'první herní akce settle spotřebuje');
    clearTimeout(room._botTick); room._botTick = null;
});

// ── Intro gate: potvrzení role musí projít, i když je fáze už herní ────────────
// Boti si postavu vybírají hned po startu, takže než se rozdají role, je fáze často
// už DRAW. Bez výjimky by se tick zahodil, boti by roli nikdy nepotvrdili a intro
// by uvázlo napořád na await_role_ok.
test('scheduleBotTick: potvrzení role během intra projde i při herní fázi', () => {
    const ctx = buildCtx();
    ctx.botThinkTime = 5;
    const gs = mkGame([{ role: 'Sheriff' }], { phase: 'DRAW', current: 0 });
    gs.drawPhaseState = { active: true, playerIdx: 0, cardsDrawn: 0 };
    const room = { id: 'gi1', players: [], gameState: gs, maxPlayers: 4 };
    ctx.rooms.set('gi1', room);
    ctx.createBot(room, gs.players[0].name);
    room._introPlaying = true;

    // (1) Bez čekajícího potvrzení se herní akce během intra neplánuje
    ctx.scheduleBotTick(room);
    assert.ok(!room._botTick, 'herní akce během intra se neplánuje');

    // (2) S čekajícím potvrzením role tick projde (runBotTickOnce ho vyřídí první)
    room._introRoleConfirmed = new Set();
    ctx.scheduleBotTick(room);
    assert.ok(room._botTick, 'potvrzení role projde i přes intro gate');
    clearTimeout(room._botTick); room._botTick = null;

    // (3) Jakmile bot potvrdil, gate zase platí
    room._introRoleConfirmed = new Set([0]);
    ctx.scheduleBotTick(room);
    assert.ok(!room._botTick, 'po potvrzení se herní akce zase odloží');
});

test('přibalené karty: každý hráč dostane druhou postavu, a jinou než hraje', () => {
    const ctx = buildCtx();
    const gs = new GameState();
    gs.cardData = cardData;
    gs.highNoonCardData = highNoonCardData;
    const opts = { expansions: { high_noon: true }, highNoonExtra: true };
    const room = { id: 'ni1', players: [], gameState: gs, maxPlayers: 4, options: opts };
    ctx.rooms.set(room.id, room);
    gs.setupGame(4, ['B0', 'B1', 'B2', 'B3'], opts);
    gs.players.forEach(p => ctx.createBot(room, p.name));
    // Postavy si boti vyberou v prvních ticích; pak už musí být druhé identity rozdané.
    for (let i = 0; i < 40 && gs.players.some(p => !p.character); i++) ctx.runBotTickOnce(room);
    assert.ok(gs.players.every(p => p.character), 'všichni mají postavu');
    const second = gs.players.map(p => p._secondChar);
    assert.ok(second.every(Boolean), 'všichni mají odloženou druhou postavu');
    assert.equal(new Set(second).size, 4, 'druhé postavy se neopakují');
    gs.players.forEach(p => assert.notEqual(p._secondChar, p.character));
});
